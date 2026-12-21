/**
 * Partner Order API — Read endpoint.
 *
 * Returns the current status plus the recent partner-facing lifecycle
 * events for a single order, so a partner can resync after a missed
 * webhook callback. Same partner identity resolution and ownership check
 * as the write endpoints: partner A can't read partner B's orders even
 * with valid credentials.
 *
 * Available at both `/api/cater-valley/orders/{id}` and
 * `/api/partners/orders/{id}`.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db/prisma';
import { enforceRateLimit } from '@/lib/security/rate-limit';
import {
  authenticatePartnerRequest,
  isPartnerOrder,
  CONFIRMED_HISTORY_STATUS,
} from '@/app/api/cater-valley/_lib';
import { isCopyOfLink } from '@/lib/services/partner-manifest';
import { PARTNER_MANIFEST_CATEGORY } from '@/types/partner-order';

const HISTORY_LIMIT = 10;

const IdSchema = z.string().uuid('Invalid order ID format');

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticatePartnerRequest(request);
    if (!auth.ok) return auth.response;
    const { partner } = auth;

    const rateLimitReject = await enforceRateLimit(partner.slug, 'orders.get', partner.rateLimitPerMin);
    if (rateLimitReject) return rateLimitReject;

    const { id } = await context.params;
    const idResult = IdSchema.safeParse(id);
    if (!idResult.success) {
      return NextResponse.json(
        { status: 'ERROR', message: 'Invalid order ID format' },
        { status: 400 }
      );
    }

    const order = await prisma.cateringRequest.findUnique({
      where: { id: idResult.data },
      include: {
        user: true,
        statusHistory: {
          orderBy: { createdAt: 'desc' },
          take: HISTORY_LIMIT,
        },
        // Only whether a copy of the current link exists; the file itself
        // stays internal. Paths only: each one names the link it came from.
        fileUploads: {
          where: { category: PARTNER_MANIFEST_CATEGORY },
          select: { filePath: true },
        },
      },
    });

    // Soft-deleted orders read as not-found across the partner boundary.
    if (!order || order.deletedAt) {
      return NextResponse.json(
        { status: 'ERROR', message: 'Order not found' },
        { status: 404 }
      );
    }

    if (!isPartnerOrder(order.orderNumber, order.user.email, partner)) {
      return NextResponse.json(
        { status: 'ERROR', message: 'This order cannot be read via the partner API' },
        { status: 403 }
      );
    }

    const orderCode = order.orderNumber.startsWith(partner.orderPrefix)
      ? order.orderNumber.slice(partner.orderPrefix.length)
      : order.orderNumber;

    // The partner-facing lifecycle status is the latest recorded lifecycle
    // event (history is ordered newest-first). The CONFIRMED row marks the
    // partner's own confirm: it is listed in `events` but is not a lifecycle
    // status, so lifecycleStatus stays null until the order is dispatched.
    const lifecycleStatus =
      order.statusHistory.find((e) => e.partnerStatus !== CONFIRMED_HISTORY_STATUS)
        ?.partnerStatus ?? null;

    return NextResponse.json({
      status: 'SUCCESS',
      order: {
        id: order.id,
        orderCode,
        orderNumber: order.orderNumber,
        // Internal order state (ACTIVE = draft, CONFIRMED, CANCELLED, …).
        orderStatus: order.status,
        // Latest partner-facing lifecycle event, if any.
        lifecycleStatus,
        deliveryDate: order.arrivalDateTime?.toISOString() ?? null,
        // Pickup time we hold for the order (agreed pickupTime or the default).
        estimatedPickupTime: order.pickupDateTime?.toISOString() ?? null,
        // True once our copy of the partner's manifest PDF is stored.
        manifestStored:
          !!order.manifestUrl &&
          order.fileUploads.some((file) => isCopyOfLink(file.filePath, order.manifestUrl)),
        events: order.statusHistory.map((e) => ({
          status: e.partnerStatus,
          driverStatus: e.driverStatus,
          timestamp: e.createdAt.toISOString(),
          location: e.location ?? undefined,
          notes: e.notes ?? undefined,
        })),
      },
    });
  } catch (error) {
    console.error('Error reading partner order:', error);
    return NextResponse.json(
      { status: 'ERROR', message: 'Internal server error - failed to read order' },
      { status: 500 }
    );
  }
}
