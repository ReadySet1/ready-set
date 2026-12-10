/**
 * Partner Order API — Update endpoint.
 *
 * Modifies a draft order before confirmation. Same partner identity
 * resolution as /draft. The existing order's owner/prefix is checked
 * against the resolved partner so partner A can't update partner B's
 * orders even with valid credentials.
 *
 * Available at both `/api/cater-valley/orders/update` and
 * `/api/partners/orders/update`.
 */

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { isDeliveryTimeAvailable } from '@/lib/services/pricingService';
import { syncPartnerManifest } from '@/lib/services/partner-manifest';
import { runAfterResponse } from '@/lib/api/after-response';
import { enforcePartnerBodyPolicy, readJsonBody } from '@/lib/security/body-size-limit';
import { enforceRateLimit } from '@/lib/security/rate-limit';
import {
  readIdempotencyContext,
  replayCachedResponse,
  storeAndReturnResponse,
} from '@/lib/security/idempotency';
import {
  authenticatePartnerRequest,
  ensureAddress,
  buildOrderNumber,
  isOrderEditable,
  wasConfirmed,
  CONFIRMED_HISTORY_PROBE,
  CONFIRMED_ORDER_MESSAGE,
  isPartnerOrder,
  calculateCaterValleyPricing,
  UpdateOrderSchema,
  resolvePickupTime,
  buildPickupNotes,
  partnerOrderDetails,
  stripUnsupportedOrderFields,
  type PricingCalculationResult,
} from '@/app/api/cater-valley/_lib';

// Validation schema — shared with /draft (see _lib/order-schema.ts) plus the
// order id. An update is a full replace: optional fields it leaves out are
// cleared, except manifestUrl, whose stored copy is kept.

interface UpdateOrderResponse {
  id: string;
  deliveryPrice: number;
  totalPrice: number;
  estimatedPickupTime: string;
  status: 'SUCCESS' | 'ERROR';
  message?: string;
  breakdown?: {
    basePrice: number;
    mileageFee?: number;
    dailyDriveDiscount?: number;
    bridgeToll?: number;
    peakTimeMultiplier?: number;
  };
}

export async function POST(request: NextRequest) {
  try {
    // Content-Type (415 on /api/partners) + declared size, before auth.
    const sizeReject = enforcePartnerBodyPolicy(request);
    if (sizeReject) return sizeReject;

    const auth = await authenticatePartnerRequest(request);
    if (!auth.ok) return auth.response;
    const { partner } = auth;

    const rateLimitReject = await enforceRateLimit(partner.slug, 'orders.update', partner.rateLimitPerMin);
    if (rateLimitReject) return rateLimitReject;

    const idempotency = readIdempotencyContext(request, partner.slug);
    const replay = await replayCachedResponse(idempotency);
    if (replay) return replay;

    // Read with the size limit enforced on the bytes actually received
    // (a chunked body has no Content-Length to check up front).
    const read = await readJsonBody(request);
    if (!read.ok) return read.response;
    // Partners without the v0.5 order fields (CaterValley) keep their old
    // behavior: those inputs are dropped before validation.
    const requestBody = stripUnsupportedOrderFields(read.body, partner.slug);

    const validationResult = UpdateOrderSchema.safeParse(requestBody);
    if (!validationResult.success) {
      return NextResponse.json(
        {
          status: 'ERROR',
          message: 'Validation failed',
          details: validationResult.error.format(),
        },
        { status: 400 }
      );
    }

    const validatedData = validationResult.data;

    // 3. Check if order exists and belongs to the authenticated partner.
    //    Soft-deleted orders return 404 (rather than letting partner clients
    //    "resurrect" deleted orders by updating them).
    const existingOrder = await prisma.cateringRequest.findUnique({
      where: { id: validatedData.id },
      include: {
        user: true,
        pickupAddress: true,
        deliveryAddress: true,
        statusHistory: CONFIRMED_HISTORY_PROBE,
      },
    });

    if (!existingOrder || existingOrder.deletedAt) {
      return NextResponse.json(
        {
          status: 'ERROR',
          message: 'Order not found',
        },
        { status: 404 }
      );
    }

    // Verify this order belongs to the authenticated partner.
    if (!isPartnerOrder(existingOrder.orderNumber, existingOrder.user.email, partner)) {
      return NextResponse.json(
        {
          status: 'ERROR',
          message: 'This order cannot be updated via the partner API',
        },
        { status: 403 }
      );
    }

    if (!isOrderEditable(existingOrder.status)) {
      return NextResponse.json(
        {
          status: 'ERROR',
          message: `Order cannot be updated in current status: ${existingOrder.status}`,
        },
        { status: 422 }
      );
    }

    if (wasConfirmed(existingOrder)) {
      return NextResponse.json(
        { status: 'ERROR', message: CONFIRMED_ORDER_MESSAGE },
        { status: 422 }
      );
    }

    if (!isDeliveryTimeAvailable(validatedData.deliveryDate, validatedData.deliveryTime)) {
      return NextResponse.json(
        {
          status: 'ERROR',
          message:
            'Delivery time is not available - must be at least 2 hours in advance and within business hours (7 AM - 10 PM)',
        },
        { status: 422 }
      );
    }

    // Agreed pickup time (optional): must be earlier than the delivery.
    // Left out, the order goes back to the default of delivery − 45 min.
    const pickup = resolvePickupTime(
      validatedData.deliveryDate,
      validatedData.deliveryTime,
      validatedData.pickupTime
    );
    if (!pickup.ok) {
      return NextResponse.json({ status: 'ERROR', message: pickup.message }, { status: 422 });
    }
    const pickupTime = pickup.pickupTime;

    // 5. Fast-path duplicate check on rename (excluding current order and
    //    soft-deleted rows). The DB unique constraint at update time is
    //    the authoritative race-safe guard (handled in catch block below).
    const normalizedOrderNumber = buildOrderNumber(validatedData.orderCode, partner.orderPrefix);
    if (normalizedOrderNumber !== existingOrder.orderNumber) {
      const duplicateOrder = await prisma.cateringRequest.findFirst({
        where: {
          orderNumber: normalizedOrderNumber,
          id: { not: validatedData.id },
          deletedAt: null,
        },
        select: { id: true },
      });

      if (duplicateOrder) {
        return storeAndReturnResponse(idempotency, 409, {
          status: 'ERROR',
          message: `Order with code ${validatedData.orderCode} already exists`,
        });
      }
    }

    let distance: number;
    let usedFallbackDistance: boolean;
    let pricingResult: PricingCalculationResult['pricingResult'];

    try {
      const result = await calculateCaterValleyPricing({
        orderCode: validatedData.orderCode,
        pickupLocation: validatedData.pickupLocation,
        dropOffLocation: validatedData.dropOffLocation,
        totalItem: validatedData.totalItem,
        priceTotal: validatedData.priceTotal,
        feature: `${partner.slug}_webhook_update`,
      });

      distance = result.distance;
      usedFallbackDistance = result.usedFallbackDistance;
      pricingResult = result.pricingResult;
    } catch (error) {
      // Log server-side, never echo error.message across the partner trust boundary.
      // See PR #402 pre-landing review #13.
      console.error('[CaterValley update] Pricing calculation failed:', error);
      return NextResponse.json(
        {
          status: 'ERROR',
          message: 'Pricing calculation failed. Please verify pickup/delivery addresses and order details, then retry.',
        },
        { status: 422 }
      );
    }

    const { localTimeToUtc } = await import('@/lib/utils/timezone');
    const deliveryDateTime = new Date(
      localTimeToUtc(validatedData.deliveryDate, validatedData.deliveryTime)
    );
    const details = partnerOrderDetails(validatedData);
    const manifestUrl = validatedData.manifestUrl;

    let updatedOrder;
    try {
      updatedOrder = await prisma.$transaction(async (tx) => {
        const [pickupAddressRecord, deliveryAddressRecord] = await Promise.all([
          ensureAddress(validatedData.pickupLocation, tx),
          ensureAddress(validatedData.dropOffLocation, tx),
        ]);

        return tx.cateringRequest.update({
          where: { id: validatedData.id },
          data: {
            orderNumber: normalizedOrderNumber,
            pickupAddressId: pickupAddressRecord.id,
            deliveryAddressId: deliveryAddressRecord.id,
            headcount: validatedData.totalItem,
            orderTotal: validatedData.priceTotal,
            pickupDateTime: new Date(pickupTime),
            arrivalDateTime: deliveryDateTime,
            clientAttention: validatedData.dropOffLocation.recipient.name,
            pickupNotes: buildPickupNotes(partner.displayName, validatedData.pickupLocation),
            specialNotes: usedFallbackDistance
              ? `${validatedData.dropOffLocation.instructions || ''}\n[FALLBACK DISTANCE: ${distance}mi - Manual review needed]`.trim()
              : validatedData.dropOffLocation.instructions || '',
            deliveryCost: pricingResult.deliveryFee,
            deliveryDistance: distance,
            driverCheckInCode: details.driverCheckInCode,
            driverCheckInPhone: details.driverCheckInPhone,
            partnerItems: details.partnerItems ?? Prisma.DbNull,
            // Left out = keep the manifest we already hold.
            ...(manifestUrl ? { manifestUrl } : {}),
            updatedAt: new Date(),
          },
          include: {
            pickupAddress: true,
            deliveryAddress: true,
            user: true,
          },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return storeAndReturnResponse(idempotency, 409, {
          status: 'ERROR',
          message: `Order with code ${validatedData.orderCode} already exists`,
        });
      }
      throw error;
    }

    // Make sure we hold a copy of this link: a no-op when we already do, a
    // retry when an earlier download failed, a replacement when the link is
    // new. Runs after the response, never inline.
    if (manifestUrl) {
      const orderId = updatedOrder.id;
      runAfterResponse('partner-manifest', () =>
        syncPartnerManifest({ orderId, sourceUrl: manifestUrl })
      );
    }

    const response: UpdateOrderResponse = {
      id: updatedOrder.id,
      deliveryPrice: pricingResult.deliveryFee,
      totalPrice: validatedData.priceTotal + pricingResult.deliveryFee,
      estimatedPickupTime: pickupTime,
      status: 'SUCCESS',
      breakdown: {
        basePrice: pricingResult.deliveryCost,
        mileageFee: pricingResult.totalMileagePay,
        dailyDriveDiscount: pricingResult.dailyDriveDiscount,
      },
    };

    return storeAndReturnResponse(idempotency, 200, response);
  } catch (error) {
    console.error('Error updating partner order:', error);

    if (error instanceof Error) {
      if (error.message.includes('Unique constraint')) {
        return NextResponse.json(
          {
            status: 'ERROR',
            message: 'Order with this code already exists',
          },
          { status: 409 }
        );
      }

      if (error.message.includes('Record to update not found')) {
        return NextResponse.json(
          {
            status: 'ERROR',
            message: 'Order not found or has been deleted',
          },
          { status: 404 }
        );
      }
    }

    return NextResponse.json(
      {
        status: 'ERROR',
        message: 'Internal server error - failed to update order',
      },
      { status: 500 }
    );
  }
}
