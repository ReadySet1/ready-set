// src/app/api/orders/[order_number]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { prisma } from "@/utils/prismaDB";
import { deriveAddressTimezone } from "@/lib/utils/address-timezone";
import { Prisma } from "@prisma/client";
import { sendDispatchStatusNotification } from "@/services/notifications/delivery-status";
import { notifyDriverOrderCancelled } from "@/services/notifications/driver-cancellation";
import { DriverStatus } from "@/types/user";
import type { DeliveryStatusUpdatedPayload } from "@/lib/realtime/schemas";
import { broadcastDeliveryStatus } from "@/lib/realtime/server-broadcast";

import { CateringRequestGetPayload, OnDemandGetPayload } from '@/types/prisma';
import {
  cateringUpdateSchema,
  CATERING_PAIR_MESSAGE,
  leavesCateringPairEmpty,
  onDemandUpdateSchema,
  addressUpdateSchema,
  isTerminalStatus,
  detectSignificantChanges,
  hasSignificantChanges,
  type AddressUpdate,
  type FieldChange,
} from './schemas';
import {
  canTransitionDriver,
  canTransitionOrder,
  deriveOrderStatusFromDriver,
} from '@/lib/state-machine/transition';
import type { OrderStatus } from '@/lib/state-machine/transition';
import {
  recordAndDispatchLifecycleEvent,
  DRIVER_STATUS_TO_PARTNER_LIFECYCLE,
} from '@/lib/services/partnerWebhookService';
import { runAfterResponse } from '@/lib/api/after-response';
import { settle, unwrap } from '@/utils/settle';
import { canReadOrder } from '@/lib/orders/order-read-access';
import { withAuth } from '@/lib/auth-middleware';
import {
  resolveOpenShiftIdForDriver,
  resolveOpenShiftIdForUser,
} from '@/services/tracking/active-shift';
import { requiresActiveShift } from '@/lib/state-machine/driver-state';
import {
  RECIPIENT_REQUIRED_CODE,
  RECIPIENT_REQUIRED_MESSAGE,
  hasRecipientConfirmation,
  hasUploadInCategory,
  requiredPhotoForTransition,
} from '@/lib/driver/stage-photos';
import {
  recordDriverStatusTransition,
  shouldRecordDriverHistory,
} from '@/lib/services/order-status-history';
import {
  parseClientLocation,
  resolveStatusHistoryLocation,
  statusHistoryDriverProfileId,
  type StatusHistoryPoint,
} from '@/lib/services/status-history-location';
import {
  POST_PICKUP_DRIVER_STATUSES,
  voidPendingReturnRequests,
} from '@/lib/services/return-requests';

// Map DriverStatus to dispatch notification status
const DRIVER_STATUS_TO_DISPATCH_STATUS: Record<string, string> = {
  [DriverStatus.EN_ROUTE_TO_VENDOR]: 'EN_ROUTE_TO_PICKUP',
  [DriverStatus.ARRIVED_AT_VENDOR]: 'ARRIVED_AT_PICKUP',
  [DriverStatus.PICKED_UP]: 'PICKUP_COMPLETE', // Legacy - kept for backwards compatibility
  [DriverStatus.EN_ROUTE_TO_CLIENT]: 'EN_ROUTE_TO_DELIVERY',
  [DriverStatus.ARRIVED_TO_CLIENT]: 'ARRIVED_AT_DELIVERY',
  [DriverStatus.COMPLETED]: 'DELIVERY_COMPLETE',
};

// Driver→Order status mapping is owned by the state machine; see
// src/lib/state-machine/driver-state.ts (deriveOrderStatusFromDriver).

// Terminal `deliveries` mirror statuses — the cancel cascade leaves these alone.
const TERMINAL_DELIVERY_STATUSES = ['COMPLETED', 'CANCELLED', 'DELIVERED'] as const;

// Statuses that should trigger customer notifications
const CUSTOMER_NOTIFICATION_STATUSES = [
  DriverStatus.EN_ROUTE_TO_VENDOR,
  DriverStatus.ARRIVED_AT_VENDOR,
  DriverStatus.EN_ROUTE_TO_CLIENT,
  DriverStatus.ARRIVED_TO_CLIENT,
  DriverStatus.COMPLETED,
];

// Statuses that should trigger admin notifications
const ADMIN_NOTIFICATION_STATUSES = [
  DriverStatus.COMPLETED,
];

// Roles that can edit orders
const ORDER_EDIT_ROLES = ['ADMIN', 'SUPER_ADMIN', 'HELPDESK'];

// Map DriverStatus to the corresponding Delivery model timestamp field
function getDeliveryTimestampField(status: string): string | null {
  const map: Record<string, string> = {
    [DriverStatus.ASSIGNED]: 'assignedAt',
    [DriverStatus.EN_ROUTE_TO_VENDOR]: 'enRouteToVendorAt',
    [DriverStatus.ARRIVED_AT_VENDOR]: 'arrivedAtVendorAt',
    [DriverStatus.PICKED_UP]: 'pickedUpAt',
    [DriverStatus.EN_ROUTE_TO_CLIENT]: 'enRouteAt',
    [DriverStatus.ARRIVED_TO_CLIENT]: 'arrivedAtClientAt',
    [DriverStatus.COMPLETED]: 'deliveredAt',
  };
  return map[status] ?? null;
}

type CateringRequest = CateringRequestGetPayload<{
  include: {
    user: { select: { name: true; email: true } };
    pickupAddress: true;
    deliveryAddress: true;
    dispatches: {
      include: {
        driver: {
          select: {
            id: true;
            name: true;
            email: true;
            contactNumber: true;
          };
        };
      };
    };
    fileUploads: true;
  };
}>;

type OnDemandOrder = OnDemandGetPayload<{
  include: {
    user: { select: { name: true; email: true } };
    pickupAddress: true;
    deliveryAddress: true;
    dispatches: {
      include: {
        driver: {
          select: {
            id: true;
            name: true;
            email: true;
            contactNumber: true;
          };
        };
      };
    };
    fileUploads: true;
  };
}>;

type Order = 
  | (CateringRequest & { order_type: "catering" })
  | (OnDemandOrder & { order_type: "on_demand" });

function serializeOrder(data: any): any {
  // Helper function to convert dates to ISO strings (preserves timezone info)
  const toISOString = (date: string | Date | null) => {
    if (!date) return null;
    const d = date instanceof Date ? date : new Date(date);
    return isNaN(d.getTime()) ? null : d.toISOString();
  };

  // Create a copy of the data with ISO date strings
  // ISO strings are correctly parsed by clients in any timezone
  const formattedData = {
    ...data,
    pickupDateTime: toISOString(data.pickupDateTime),
    arrivalDateTime: toISOString(data.arrivalDateTime),
    completeDateTime: toISOString(data.completeDateTime),
    createdAt: toISOString(data.createdAt),
    updatedAt: toISOString(data.updatedAt)
  };

  // Convert any BigInt values to strings
  return JSON.parse(JSON.stringify(formattedData, (_, value) =>
    typeof value === "bigint" ? value.toString() : value
  ));
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ order_number: string }> }
) {
  try {
    // Await params before accessing its properties
    const resolvedParams = await params;

    // Bearer token when an Authorization header is sent (native wrapper apps);
    // the cookie session is used only when no header is sent, so a rejected
    // token is a 401 with no cookie retry. withAuth also resolves the caller's
    // role: 403 when the user has no profile role.
    const auth = await withAuth(request);
    if (!auth.success) {
      return auth.response!;
    }
    const { user } = auth.context;

    // Extract order_number from params and decode it properly
    const { order_number: encodedOrderNumber } = resolvedParams;
    const order_number = decodeURIComponent(encodedOrderNumber);

    let order: Order | null = null;

    // Try to find catering request using case-insensitive search and check soft delete
    const cateringRequest = await prisma.cateringRequest.findFirst({
      where: { 
        orderNumber: {
          equals: order_number,
          mode: 'insensitive'
        },
        deletedAt: null // Add soft delete check
      },
      include: {
        user: { select: { name: true, email: true } },
        pickupAddress: true,
        deliveryAddress: true,
        dispatches: {
          include: {
            driver: {
              select: {
                id: true,
                name: true,
                email: true,
                contactNumber: true,
              },
            },
          },
        },
        fileUploads: true,
      },
    });

    // Read from the Prisma results: the hand-written Order type omits dispatches.
    let assignedDriverIds: Array<string | undefined> = [];

    if (cateringRequest) {
      order = { ...cateringRequest, order_type: "catering" };
      assignedDriverIds = cateringRequest.dispatches.map((d) => d.driver?.id);
    } else {
      // If not found, try to find on-demand order using case-insensitive search and check soft delete
      const onDemandOrder = await prisma.onDemand.findFirst({
        where: { 
          orderNumber: {
            equals: order_number,
            mode: 'insensitive'
          },
          // Assuming onDemand table also has a deletedAt field for soft deletes
          // If not, this line might need adjustment based on your schema
          deletedAt: null // Add soft delete check 
        },
        include: {
          user: { select: { name: true, email: true } },
          pickupAddress: true,
          deliveryAddress: true,
          dispatches: {
            include: {
              driver: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  contactNumber: true,
                },
              },
            },
          },
          fileUploads: true,
        },
      });

      if (onDemandOrder) {
        order = { ...onDemandOrder, order_type: "on_demand" };
        assignedDriverIds = onDemandOrder.dispatches.map((d) => d.driver?.id);
      }
    }

    if (order) {
      // Staff, owner or assigned driver only. Others get the same 404 as a
      // missing order so order numbers can't be probed.
      const mayRead = canReadOrder({
        callerId: user.id,
        callerType: user.type,
        orderUserId: order.userId,
        assignedDriverIds,
      });
      if (!mayRead) {
        return NextResponse.json({ message: "Order not found" }, { status: 404 });
      }

      const serializedOrder = serializeOrder(order);

      // Enrich with delivery stage timestamps from the Delivery tracking model
      try {
        const delivery = await prisma.delivery.findFirst({
          where: {
            orderNumber: { equals: order.orderNumber, mode: 'insensitive' },
          },
          select: {
            assignedAt: true,
            enRouteToVendorAt: true,
            arrivedAtVendorAt: true,
            pickedUpAt: true,
            enRouteAt: true,
            arrivedAtClientAt: true,
            deliveredAt: true,
            deliveryReceivedBy: true,
          },
        });

        if (delivery) {
          const toISO = (d: Date | null) => d?.toISOString() ?? null;
          serializedOrder.deliveryTimestamps = {
            assignedAt: toISO(delivery.assignedAt),
            enRouteToVendorAt: toISO(delivery.enRouteToVendorAt),
            arrivedAtVendorAt: toISO(delivery.arrivedAtVendorAt),
            pickedUpAt: toISO(delivery.pickedUpAt),
            enRouteAt: toISO(delivery.enRouteAt),
            arrivedAtClientAt: toISO(delivery.arrivedAtClientAt),
            deliveredAt: toISO(delivery.deliveredAt),
          };
          // Completion recipient (signature-refused fallback) for the
          // completed-order views.
          serializedOrder.deliveryReceivedBy = delivery.deliveryReceivedBy ?? null;
        }
      } catch (deliveryError) {
        console.warn('Failed to fetch delivery timestamps:', deliveryError);
      }

      return NextResponse.json(serializedOrder);
    }

    return NextResponse.json({ message: "Order not found" }, { status: 404 });
  } catch (error) {
    console.error("Error fetching order:", error);
    return NextResponse.json(
      { message: "Error fetching order", error: (error as Error).message },
      { status: 500 },
    );
  }
}

// Helper function to create or update an address
async function upsertAddress(
  addressData: AddressUpdate,
  existingAddressId?: string
): Promise<string> {
  const { id, ...addressFields } = addressData;
  // The zone follows the ZIP; recompute whenever the ZIP is part of the write.
  const timezone =
    addressFields.zip !== undefined ? deriveAddressTimezone({ zip: addressFields.zip }) : undefined;
  const data = timezone === undefined ? addressFields : { ...addressFields, timezone };

  // If we have an existing address ID, update it
  if (existingAddressId) {
    await prisma.address.update({
      where: { id: existingAddressId },
      data,
    });
    return existingAddressId;
  }

  // Otherwise, create a new address
  const newAddress = await prisma.address.create({
    data,
  });
  return newAddress.id;
}

// Helper function to check if this is just a status update (legacy behavior)
function isStatusOnlyUpdate(body: Record<string, unknown>): boolean {
  const statusFields = ['status', 'driverStatus'];
  const providedFields = Object.keys(body).filter(key => body[key] !== undefined);
  return providedFields.every(field => statusFields.includes(field));
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ order_number: string }> }
) {
  try {
    // Await params before accessing its properties
    const resolvedParams = await params;

    // Initialize Supabase client
    const supabase = await createClient();

    // Get user session from Supabase
    const { data: { user } } = await supabase.auth.getUser();

    // Check if user is authenticated
    if (!user || !user.id) {
      console.error("Unauthorized access attempt to order PATCH API");
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Extract order_number from params and decode it properly
    const { order_number: encodedOrderNumber } = resolvedParams;
    const order_number = decodeURIComponent(encodedOrderNumber);

    const body = await request.json();
    const { status, driverStatus, location: rawClientLocation, ...updateFields } = body;

    // Check if any update data is provided
    const hasStatusUpdate = status || driverStatus;
    const hasFieldUpdates = Object.keys(updateFields).length > 0;

    if (!hasStatusUpdate && !hasFieldUpdates) {
      return NextResponse.json(
        { message: "No update data provided" },
        { status: 400 },
      );
    }

    // Find the order first to determine its type and check status.
    // The catering lookup, the on-demand lookup and the caller's role lookup
    // are independent, so they are issued together (one round trip instead of
    // up to three — the database is ~150 ms from the app server). Catering
    // still wins when both tables match. The role lookup's error is checked
    // before the missing-order 404; its role is used after it. A soft-deleted
    // profile matches no row, so its caller is treated as having no profile.
    let existingOrder: Order | null = null;
    let orderType: 'catering' | 'on_demand' = 'catering';

    const callerProfileLookup = settle(
      (async () =>
        supabase
          .from('profiles')
          .select('type')
          .eq('id', user.id)
          .is('deletedAt', null)
          .single())()
    );

    const cateringLookup = prisma.cateringRequest.findFirst({
      where: {
        orderNumber: { equals: order_number, mode: 'insensitive' },
        deletedAt: null,
      },
      include: {
        user: { select: { name: true, email: true } },
        pickupAddress: true,
        deliveryAddress: true,
        dispatches: {
          include: {
            driver: {
              select: { id: true, name: true, email: true, contactNumber: true },
            },
          },
        },
        fileUploads: true,
      },
    });

    const onDemandLookup = prisma.onDemand.findFirst({
      where: {
        orderNumber: { equals: order_number, mode: 'insensitive' },
        deletedAt: null,
      },
      include: {
        user: { select: { name: true, email: true } },
        pickupAddress: true,
        deliveryAddress: true,
        dispatches: {
          include: {
            driver: {
              select: { id: true, name: true, email: true, contactNumber: true },
            },
          },
        },
        fileUploads: true,
      },
    });

    // The on-demand result is only consulted when catering found nothing, so
    // its failure must not fail a request the catering order already answers
    // (the sequential version never ran that query in that case).
    const [cateringRequest, onDemandResult] = await Promise.all([
      cateringLookup,
      settle(onDemandLookup),
    ]);
    const onDemandOrder = cateringRequest ? null : unwrap(onDemandResult);

    if (cateringRequest) {
      existingOrder = { ...cateringRequest, order_type: "catering" };
      orderType = 'catering';
    } else if (onDemandOrder) {
      existingOrder = { ...onDemandOrder, order_type: "on_demand" };
      orderType = 'on_demand';
    }

    // A failed role lookup (anything but "no row") is a server error, checked
    // before the missing-order 404 so the answer doesn't depend on whether the
    // order exists. Folding it into the deny path would show a real admin a
    // false "Order not found".
    const { data: readerProfile, error: readerProfileError } = unwrap(await callerProfileLookup);
    if (readerProfileError && readerProfileError.code !== 'PGRST116') {
      console.error("Caller profile lookup failed on order PATCH:", readerProfileError);
      return NextResponse.json({ message: "Internal server error" }, { status: 500 });
    }

    if (!existingOrder) {
      return NextResponse.json({ message: "Order not found" }, { status: 404 });
    }

    // A caller who cannot read the order gets the same 404 as a missing order,
    // with or without a profile role, so order numbers can't be probed. Callers
    // who can read it fall through to the edit and status checks below.
    const mayRead = canReadOrder({
      callerId: user.id,
      callerType: readerProfile?.type,
      orderUserId: existingOrder.userId,
      assignedDriverIds: (cateringRequest ?? onDemandOrder)!.dispatches.map((d) => d.driver?.id),
    });
    if (!mayRead) {
      return NextResponse.json({ message: "Order not found" }, { status: 404 });
    }

    // AuthZ for status-changing updates (OWASP A01 / IDOR): a DRIVER may only
    // change the status of an order assigned to THEM via Dispatch. Dispatch.driver
    // references Profile, whose id equals the auth user id. Admins/helpdesk are
    // exempt (they manage all orders). This guards BOTH `driverStatus` and a
    // status-only PATCH (`{ status }`) — the driver client sends the latter on
    // completion, and without this any caller who can read the order (e.g. its
    // owner) could drive its status (the role check below only runs for field
    // updates).
    let callerIsPrivileged = false;
    if (driverStatus || status) {
      const { data: callerProfile } = unwrap(await callerProfileLookup);
      const callerType = callerProfile?.type?.toUpperCase();
      const privileged =
        callerType === 'ADMIN' ||
        callerType === 'SUPER_ADMIN' ||
        callerType === 'HELPDESK';
      callerIsPrivileged = privileged;

      if (!privileged) {
        const dispatches = (existingOrder as any).dispatches;
        // Check ALL dispatch rows, not just [0]: dispatch ordering isn't
        // guaranteed and an order can (rarely) carry more than one row, so a
        // [0]-only check could 403 the genuinely-assigned driver.
        const isAssignedDriver =
          Array.isArray(dispatches) &&
          dispatches.some((d: any) => d?.driver?.id === user.id);
        if (!isAssignedDriver) {
          return NextResponse.json(
            { message: "You are not assigned to this delivery" },
            { status: 403 },
          );
        }
      }
    }

    // For full field updates (not just status), check permissions and terminal status
    if (hasFieldUpdates) {
      // User profile (role), fetched together with the order above
      const { data: profile } = unwrap(await callerProfileLookup);

      if (!profile?.type || !ORDER_EDIT_ROLES.includes(profile.type)) {
        return NextResponse.json(
          { message: "Insufficient permissions to edit orders" },
          { status: 403 }
        );
      }

      // Check if order is in a terminal status
      if (isTerminalStatus(existingOrder.status)) {
        return NextResponse.json(
          { message: `Cannot edit order with status: ${existingOrder.status}. Orders that are completed, delivered, or cancelled cannot be modified.` },
          { status: 400 }
        );
      }
    }

    // Validate update fields based on order type
    let validatedFields: Record<string, unknown> = {};
    if (hasFieldUpdates) {
      const schema = orderType === 'catering' ? cateringUpdateSchema : onDemandUpdateSchema;
      const result = schema.safeParse(updateFields);

      if (!result.success) {
        return NextResponse.json(
          { message: "Validation error", errors: result.error.flatten() },
          { status: 400 }
        );
      }
      validatedFields = result.data as Record<string, unknown>;

      if (orderType === 'catering' && leavesCateringPairEmpty(existingOrder as any, validatedFields)) {
        return NextResponse.json({ message: CATERING_PAIR_MESSAGE }, { status: 400 });
      }
    }

    // Build the update data
    const updateData: Record<string, unknown> = {};

    // Validate transitions via the centralized state machine; reject illegal
    // transitions with 422. Source of truth: src/lib/state-machine/.
    const currentStatus = ((existingOrder as any).status as OrderStatus | null) ?? null;
    let currentDriverStatus = ((existingOrder as any).driverStatus as DriverStatus | null) ?? null;

    // Legacy fix: if driverStatus is null but a driver has been assigned via
    // Dispatch, treat the current status as ASSIGNED so subsequent transitions
    // (e.g. EN_ROUTE_TO_VENDOR) are valid.
    if (currentDriverStatus === null) {
      const dispatches = (existingOrder as any).dispatches;
      const hasAssignedDriver =
        Array.isArray(dispatches) && dispatches.length > 0 && dispatches[0]?.driver;
      if (hasAssignedDriver) {
        currentDriverStatus = DriverStatus.ASSIGNED;
      }
    }

    // The forward-only driver graph binds DRIVERS; admin/helpdesk may move
    // driverStatus freely — the repair path for an accidentally-started
    // delivery (Jul-3 walk) is resetting it back to ASSIGNED.
    if (
      driverStatus &&
      driverStatus !== currentDriverStatus &&
      !callerIsPrivileged &&
      !canTransitionDriver(currentDriverStatus, driverStatus as DriverStatus)
    ) {
      return NextResponse.json(
        {
          message: `Cannot transition driverStatus from ${currentDriverStatus ?? 'NO_STATUS'} to ${driverStatus}`,
        },
        { status: 422 },
      );
    }
    // Deliveries-mirror attribution (driver row + open shift of the DISPATCHED
    // driver) depends only on the order, so it is resolved now and runs
    // concurrently with the shift gate and pickup check below; it is consumed
    // only once those have passed.
    const mirrorTimestampField = driverStatus ? getDeliveryTimestampField(driverStatus) : null;
    const mirrorAttribution = mirrorTimestampField
      ? settle(
          (async () => {
            const dispatchDriverProfileId = (existingOrder as any).dispatches?.[0]?.driver?.id as
              | string
              | undefined;
            let deliveryDriverId: string | null = null;
            if (dispatchDriverProfileId) {
              const driverRecord = await prisma.driver.findFirst({
                where: { profileId: dispatchDriverProfileId },
                select: { id: true },
              });
              deliveryDriverId = driverRecord?.id ?? null;
            }
            // Stamp the driver's OPEN (active or paused) shift on the mirror so the
            // delivery-count trigger can attribute the delivery to the shift.
            // driver_shifts.driver_id references drivers.id (same as
            // deliveries.driver_id), NOT the dispatch's profile id.
            const deliveryShiftId = await resolveOpenShiftIdForDriver(deliveryDriverId);
            return { driverId: deliveryDriverId, shiftId: deliveryShiftId };
          })()
        )
      : null;

    // A driver must be on an open shift (active or paused: a break keeps GPS
    // flowing) to work a delivery. Without one no GPS is recorded and dispatch
    // never sees the delivery moving (reproduced in the field 2026-09-02).
    // Admin/helpdesk repairs are exempt, and so are
    // non-movement transitions (re-affirming ASSIGNED, cancel/return flows).
    // The client mirrors this gate; this is the authoritative check.
    if (
      driverStatus &&
      driverStatus !== currentDriverStatus &&
      !callerIsPrivileged &&
      requiresActiveShift(driverStatus)
    ) {
      const callerShiftId = await resolveOpenShiftIdForUser(user.id);
      if (!callerShiftId) {
        return NextResponse.json(
          {
            error: 'SHIFT_REQUIRED',
            message: 'Start your shift before working a delivery.',
          },
          { status: 422 },
        );
      }
    }
    // Stage photos are mandatory (2026-06-01 decision, reaffirmed 06-22): the
    // photo of the order at the vendor before PICKED_UP and the photo of the
    // setup before COMPLETED. The capture sheets are client-side, so this is
    // the authoritative check: the FileUpload row must already exist on the
    // order (loaded with it above). Checked ahead of the pickup confirmation
    // so the client opens the photo sheet first. Admin/helpdesk are exempt so
    // they can repair stuck orders.
    if (driverStatus && driverStatus !== currentDriverStatus && !callerIsPrivileged) {
      const requiredPhoto = requiredPhotoForTransition(driverStatus as DriverStatus);
      if (
        requiredPhoto &&
        !hasUploadInCategory((existingOrder as any).fileUploads, requiredPhoto.category)
      ) {
        return NextResponse.json(
          {
            error: requiredPhoto.code,
            code: requiredPhoto.code,
            message: requiredPhoto.message,
          },
          { status: 422 },
        );
      }
    }
    // Pickup confirmation is mandatory (2026-07-09 policy: receiver NAME is the
    // required artifact, signature optional — supersedes the 2026-06-22
    // signature-only mandate), and the sheet is client-side — so back it up
    // here: a driver cannot mark PICKED_UP until a receiver name is recorded on
    // the deliveries row OR a pickup_signature upload exists. Admin/helpdesk
    // are exempt so they can repair stuck orders.
    if (
      driverStatus === DriverStatus.PICKED_UP &&
      currentDriverStatus !== DriverStatus.PICKED_UP &&
      !callerIsPrivileged
    ) {
      const [pickupSignature, deliveryRow] = await Promise.all([
        prisma.fileUpload.findFirst({
          where: {
            category: 'pickup_signature',
            ...(orderType === 'catering'
              ? { cateringRequestId: (existingOrder as any).id }
              : { onDemandId: (existingOrder as any).id }),
          },
          select: { id: true },
        }),
        prisma.delivery.findUnique({
          where: { orderNumber: (existingOrder as any).orderNumber },
          select: { pickupReceivedBy: true },
        }),
      ]);
      const hasReceiverName = !!deliveryRow?.pickupReceivedBy?.trim();
      if (!pickupSignature && !hasReceiverName) {
        return NextResponse.json(
          {
            message:
              'Record who handed over the order (name) or capture a signature before marking picked up',
            code: 'PICKUP_CONFIRMATION_REQUIRED',
          },
          { status: 422 },
        );
      }
    }

    // Recipient confirmation at completion (Gary, 2026-06-01 / 06-22): the
    // setup photo (checked above) AND the recipient's signature or — when they
    // refuse to sign — their name. Written by POST .../recipient; checked after
    // the photo so the client opens the photo sheet first. Admin/helpdesk are
    // exempt so they can repair stuck orders.
    if (
      driverStatus === DriverStatus.COMPLETED &&
      currentDriverStatus !== DriverStatus.COMPLETED &&
      !callerIsPrivileged
    ) {
      const files = (existingOrder as any).fileUploads;
      let confirmed = hasRecipientConfirmation({ files });
      if (!confirmed) {
        const deliveryRow = await prisma.delivery.findUnique({
          where: { orderNumber: (existingOrder as any).orderNumber },
          select: { deliveryReceivedBy: true, deliverySignatureUrl: true },
        });
        confirmed = hasRecipientConfirmation({
          files,
          deliveryReceivedBy: deliveryRow?.deliveryReceivedBy,
          deliverySignatureUrl: deliveryRow?.deliverySignatureUrl,
        });
      }
      if (!confirmed) {
        return NextResponse.json(
          {
            error: RECIPIENT_REQUIRED_CODE,
            code: RECIPIENT_REQUIRED_CODE,
            message: RECIPIENT_REQUIRED_MESSAGE,
          },
          { status: 422 },
        );
      }
    }

    if (
      status &&
      status !== currentStatus &&
      !callerIsPrivileged &&
      !canTransitionOrder(currentStatus, status as OrderStatus)
    ) {
      return NextResponse.json(
        {
          message: `Cannot transition status from ${currentStatus ?? 'NO_STATUS'} to ${status}`,
        },
        { status: 422 },
      );
    }

    // Add status updates if provided
    if (status) updateData.status = status;
    if (driverStatus) {
      updateData.driverStatus = driverStatus;

      // Automatically sync order status based on driver status transitions.
      // Source of truth: src/lib/state-machine/driver-state.ts (DRIVER_TO_ORDER).
      const mappedOrderStatus = deriveOrderStatusFromDriver(driverStatus as DriverStatus);
      if (mappedOrderStatus && !status) {
        // Only auto-update order status if not explicitly provided
        updateData.status = mappedOrderStatus;
      }
    }

    // Stamp the completion time when the order reaches a terminal state. The
    // driver feed treats "active" as `completeDateTime IS NULL`, so without this
    // a finished delivery keeps showing as active (the "2 active" walk-test bug),
    // and the daily archiving job (src/jobs/dataArchiving.ts) selects terminal
    // orders by `completeDateTime < cutoff` — a cancelled order without one can
    // never be archived (old-orders audit, JOURNAL 2026-09-14).
    // Covers the driverStatus=COMPLETED transition and the explicit
    // status=COMPLETED / status=CANCELLED PATCH. Idempotent: only set if not
    // already set.
    const reachesTerminalState =
      driverStatus === DriverStatus.COMPLETED ||
      updateData.status === 'COMPLETED' ||
      updateData.status === 'CANCELLED';
    if (reachesTerminalState && !(existingOrder as any).completeDateTime) {
      updateData.completeDateTime = new Date();
    }

    // Handle field updates
    if (hasFieldUpdates) {
      // Handle address updates separately
      const { pickupAddress, deliveryAddress, pickupAddressId, deliveryAddressId, ...otherFields } = validatedFields;

      // Add other fields to update data
      for (const [key, value] of Object.entries(otherFields)) {
        if (value !== undefined) {
          updateData[key] = value;
        }
      }

      // Handle pickup address update
      if (pickupAddress) {
        const existingPickupId = (existingOrder as any).pickupAddressId;
        const newPickupId = await upsertAddress(pickupAddress as AddressUpdate, existingPickupId);
        if (newPickupId !== existingPickupId) {
          updateData.pickupAddressId = newPickupId;
        }
      } else if (pickupAddressId) {
        updateData.pickupAddressId = pickupAddressId;
      }

      // Handle delivery address update
      if (deliveryAddress) {
        const existingDeliveryId = (existingOrder as any).deliveryAddressId;
        const newDeliveryId = await upsertAddress(deliveryAddress as AddressUpdate, existingDeliveryId);
        if (newDeliveryId !== existingDeliveryId) {
          updateData.deliveryAddressId = newDeliveryId;
        }
      } else if (deliveryAddressId) {
        updateData.deliveryAddressId = deliveryAddressId;
      }
    }

    // Detect significant changes for notification
    let changes: FieldChange[] = [];
    if (hasFieldUpdates) {
      changes = detectSignificantChanges(existingOrder as unknown as Record<string, unknown>, validatedFields);
    }

    // Track the timestamp we're setting so we can include it in the response
    // even if the DB read-back fails.
    let justSetTimestamp: { field: string; value: Date } | null = null;

    // Pre-resolve the deliveries-mirror write so the order update and the mirror
    // upsert can run in ONE transaction (below). Atomicity matters: the mirror
    // write used to be a swallowed try/catch AFTER the order update, so a
    // transient failure could leave a COMPLETED order with a stale non-terminal
    // `deliveries.status` — which the end-shift guard counts as active, a
    // permanent shift-end deadlock. Dispatch.driver references Profile, but
    // Delivery.driverId references the Driver model, so resolve the driver-row id
    // here (from existingOrder — the update never changes dispatch).
    const dbOrderNumber = (existingOrder as any).orderNumber as string;
    let mirror:
      | {
          field: string;
          now: Date;
          driverId: string | null;
          shiftId: string | null;
          deliveryAddress: string;
        }
      | null = null;
    if (mirrorTimestampField && mirrorAttribution) {
      const now = new Date();
      // Resolved concurrently with the checks above (see mirrorAttribution).
      const { driverId: deliveryDriverId, shiftId: deliveryShiftId } = unwrap(
        await mirrorAttribution
      );
      mirror = {
        field: mirrorTimestampField,
        now,
        driverId: deliveryDriverId,
        shiftId: deliveryShiftId,
        deliveryAddress: (existingOrder as any).deliveryAddress?.street1 ?? '',
      };
      justSetTimestamp = { field: mirrorTimestampField, value: now };
    }

    // Driver-transition audit row (order_status_history). The partner gate
    // runs here, before the transaction; the insert runs after it commits.
    // Only real changes are recorded, never a re-affirmed status.
    const recordHistory =
      !!driverStatus &&
      driverStatus !== currentDriverStatus &&
      (await shouldRecordDriverHistory(orderType, dbOrderNumber));

    // Where the driver was for this transition: their latest fresh
    // driver_locations point, else the client-sent point, else null. Started
    // now so the lookup overlaps the status transaction; it never rejects.
    // Feeds the internal history row and the partner lifecycle row, so it is
    // skipped when neither will be written. A non-privileged caller was
    // verified as assigned above, so their own identity is used; staff get the
    // newest dispatch (the include has no orderBy).
    // Partner lifecycle events fire on a real change only: a re-sent status
    // (client retry, double tap) must not emit the same event twice.
    const writesPartnerLifecycle =
      !!driverStatus &&
      driverStatus !== currentDriverStatus &&
      !!DRIVER_STATUS_TO_PARTNER_LIFECYCLE[
        driverStatus as keyof typeof DRIVER_STATUS_TO_PARTNER_LIFECYCLE
      ];
    const historyLocation: Promise<StatusHistoryPoint | null> =
      recordHistory || writesPartnerLifecycle
        ? resolveStatusHistoryLocation({
            driverProfileId: statusHistoryDriverProfileId({
              callerId: user.id,
              callerIsStaff: callerIsPrivileged,
              dispatches: (existingOrder as any).dispatches,
            }),
            clientLocation: parseClientLocation(rawClientLocation),
          })
        : Promise.resolve(null);

    // Perform the order update + deliveries-mirror upsert atomically. If the
    // mirror upsert throws, the whole transaction rolls back (a retryable 500 via
    // the outer catch) instead of silently stranding a terminal order.
    let updatedOrder: Order | null = null;
    // Captured before the transaction: the cancel cascade below deletes the
    // order's dispatches, so after commit `updatedOrder.dispatches` is empty
    // and the driver who must be told about the cancellation is gone.
    const cancelledDriver: { id: string; name?: string | null; contactNumber?: string | null } | null =
      (existingOrder as any).dispatches?.[0]?.driver ?? null;
    const updatedRaw: any = await prisma.$transaction(async (tx) => {
      let updated: any;
      if (orderType === 'catering') {
        updated = await tx.cateringRequest.update({
          where: { orderNumber: order_number },
          data: updateData as any,
          include: {
            user: { select: { name: true, email: true } },
            pickupAddress: true,
            deliveryAddress: true,
            dispatches: {
              include: {
                driver: { select: { id: true, name: true, email: true, contactNumber: true } },
              },
            },
            fileUploads: true,
          },
        });
      } else {
        updated = await tx.onDemand.update({
          where: { orderNumber: order_number },
          data: updateData as any,
          include: {
            user: { select: { name: true, email: true } },
            pickupAddress: true,
            deliveryAddress: true,
            dispatches: {
              include: {
                driver: { select: { id: true, name: true, email: true, contactNumber: true } },
              },
            },
            fileUploads: true,
          },
        });
      }

      // Cancel cascade (2026-08-21 drive finding #8): an admin cancel used to
      // leave the driver-side rows alive — `dispatches` kept, `deliveries`
      // mirror still ASSIGNED — so the end-shift guard deadlocked the driver.
      // Same transaction: drop the dispatch rows and close the live mirror
      // rows. The order row itself keeps driverStatus as-is (the enum has no
      // CANCELLED value); every consumer checks `status` first.
      if (updateData.status === 'CANCELLED') {
        await tx.dispatch.deleteMany({
          where:
            orderType === 'catering'
              ? { cateringRequestId: updated.id }
              : { onDemandId: updated.id },
        });
        await tx.delivery.updateMany({
          where: {
            orderNumber: dbOrderNumber,
            deletedAt: null,
            status: { notIn: [...TERMINAL_DELIVERY_STATUSES] },
          },
          data: { status: 'CANCELLED', cancelledAt: new Date() },
        });
      }

      if (mirror) {
        await tx.delivery.upsert({
          where: { orderNumber: dbOrderNumber },
          // Sync status on every transition (not just create) — and driver_id when
          // known, so a reassigned order's mirror stays attributed to the current
          // driver — so the admin `deliveries` mirror doesn't drift.
          update: {
            [mirror.field]: mirror.now,
            status: driverStatus,
            ...(mirror.driverId ? { driverId: mirror.driverId } : {}),
            // Only stamp the shift when resolved — never clear an existing
            // linkage on a later transition where the shift already ended.
            ...(mirror.shiftId ? { shiftId: mirror.shiftId } : {}),
          },
          create: {
            orderNumber: dbOrderNumber,
            deliveryAddress: mirror.deliveryAddress,
            driverId: mirror.driverId,
            shiftId: mirror.shiftId,
            status: driverStatus,
            [mirror.field]: mirror.now,
          },
        });
      }

      return updated;
    });
    updatedOrder = { ...updatedRaw, order_type: orderType } as Order;

    // Written after commit with one INSERT on the global client, awaited but
    // never thrown: a failed audit write is logged and the transition stands
    // (the row can then be missing — accepted trade-off, see the helper).
    if (recordHistory) {
      await recordDriverStatusTransition({
        cateringRequestId: (updatedRaw as any).id,
        driverStatus: driverStatus as DriverStatus,
        partnerStatus: String((updatedRaw as any).status),
        changedBy: user.id,
        location: await historyLocation,
      });
    }

    // Advancing to PICKED_UP (or beyond) means the driver kept working the
    // delivery, so any PENDING return request no longer applies — auto-void
    // it server-side. Non-fatal: the status update already committed.
    // Runs concurrently with the timestamp read-back below and is awaited
    // before the response goes out.
    const voidReturnRequests =
      driverStatus && POST_PICKUP_DRIVER_STATUSES.includes(String(driverStatus))
        ? settle(voidPendingReturnRequests((updatedRaw as any).id))
        : null;
    const finishVoidReturnRequests = async () => {
      if (!voidReturnRequests) return;
      const voided = await voidReturnRequests;
      if (!voided.ok) {
        console.warn('Failed to auto-void pending return requests:', voided.error);
      }
    };

    if (updatedOrder) {
      // Dispatch cancelled an order that had a driver: tell the driver on both
      // channels (SMS + in-app realtime alert) so they stop working it
      // (2026-08-22 product decision). Both legs are deferred past the
      // response and never fail the PATCH.
      if (updateData.status === 'CANCELLED' && cancelledDriver) {
        const cancelledOrderNumber: string = (updatedOrder as any).orderNumber ?? order_number;
        const cancelledOrderId: string = (updatedOrder as any).id;

        runAfterResponse('Failed to SMS driver about cancellation:', () =>
          notifyDriverOrderCancelled({
            driverProfileId: cancelledDriver.id,
            driverName: cancelledDriver.name,
            phone: cancelledDriver.contactNumber,
            orderNumber: cancelledOrderNumber,
            orderType,
          }),
        );

        const cancelPayload: DeliveryStatusUpdatedPayload = {
          orderId: cancelledOrderId,
          orderNumber: cancelledOrderNumber,
          orderType,
          driverId: cancelledDriver.id,
          status: 'CANCELLED',
          previousStatus: (existingOrder as any)?.driverStatus || undefined,
          driverName: cancelledDriver.name || undefined,
          timestamp: new Date().toISOString(),
        };
        runAfterResponse('Failed to broadcast order cancellation to driver:', () =>
          broadcastDeliveryStatus(cancelPayload),
        );
      }

      // Tell the owning partner (e.g. CaterCow) the order is cancelled. Only on
      // the actual transition, so re-sending CANCELLED never emits twice.
      // Partner orders are catering rows; the helper no-ops for anything that
      // isn't a registry partner order and never throws.
      if (
        updateData.status === 'CANCELLED' &&
        currentStatus !== 'CANCELLED' &&
        orderType === 'catering'
      ) {
        const cancelledOrderId: string = (updatedOrder as any).id;
        const cancelledOrderNumber: string = (updatedOrder as any).orderNumber ?? order_number;
        runAfterResponse('Failed to dispatch partner cancellation webhook:', () =>
          recordAndDispatchLifecycleEvent({
            orderId: cancelledOrderId,
            orderNumber: cancelledOrderNumber,
            partnerStatus: 'CANCELLED',
            driverStatus: null,
            changedBy: user.id,
          }),
        );
      }

      // Send notifications for driver status updates (non-blocking)
      if (driverStatus) {
        const dispatchStatus = DRIVER_STATUS_TO_DISPATCH_STATUS[driverStatus];
        const dispatch = (updatedOrder as any).dispatches?.[0];

        if (dispatchStatus && dispatch) {
          const orderId = (updatedOrder as any).id;
          const dispatchId = dispatch.id;

          // Send customer notification for relevant statuses
          if (CUSTOMER_NOTIFICATION_STATUSES.includes(driverStatus as DriverStatus)) {
            runAfterResponse('Failed to send customer notification:', () =>
              sendDispatchStatusNotification({
                status: dispatchStatus,
                dispatchId,
                orderId,
                recipientType: 'CUSTOMER',
              }),
            );
          }

          // Send admin notification for relevant statuses
          if (ADMIN_NOTIFICATION_STATUSES.includes(driverStatus as DriverStatus)) {
            runAfterResponse('Failed to send admin notification:', () =>
              sendDispatchStatusNotification({
                status: dispatchStatus,
                dispatchId,
                orderId,
                recipientType: 'ADMIN',
              }),
            );
          }
        }

        // Broadcast real-time delivery status update (non-blocking)
        // This allows helpdesk, vendor, and client users to see status changes instantly
        const broadcastDriverStatusUpdate = async () => {
          const dispatch = (updatedOrder as any).dispatches?.[0];
          const driverId = dispatch?.driver?.id;
          const driverName = dispatch?.driver?.name;

          if (!driverId) {
            console.warn('No driver assigned, skipping delivery status broadcast');
            return;
          }

          const payload: DeliveryStatusUpdatedPayload = {
            orderId: (updatedOrder as any).id,
            orderNumber: (updatedOrder as any).orderNumber,
            orderType: orderType,
            driverId: driverId,
            status: driverStatus as DeliveryStatusUpdatedPayload['status'],
            previousStatus: (existingOrder as any)?.driverStatus || undefined,
            driverName: driverName || undefined,
            timestamp: new Date().toISOString(),
          };

          await broadcastDeliveryStatus(payload);
        };

        // Deferred past the response with after() (via runAfterResponse) so the
        // broadcast isn't dropped when Vercel freezes the function — previously a
        // bare dangling promise, so live-tracking updates were lost ~half the time.
        runAfterResponse('Failed to broadcast delivery status update:', broadcastDriverStatusUpdate);

        // Registry-driven partner status webhook (e.g. CaterCow). The driver
        // app advances order status through THIS route, so the outbound
        // lifecycle callback (ASSIGNED → PICKED_UP → ON_THE_WAY → ARRIVED →
        // DELIVERED) must be emitted here. recordAndDispatchLifecycleEvent
        // records to order_status_history then POSTs an HMAC-signed webhook;
        // it self-guards against legacy carriers (CaterValley/ezCater own their
        // outbound path) and non-partner orders, never throws, and no-ops when
        // the partner has no webhook URL/secret configured. Deferred via
        // runAfterResponse so the post-response work survives the Vercel freeze.
        const partnerLifecycle =
          DRIVER_STATUS_TO_PARTNER_LIFECYCLE[
            driverStatus as keyof typeof DRIVER_STATUS_TO_PARTNER_LIFECYCLE
          ];
        if (partnerLifecycle && writesPartnerLifecycle) {
          const driverProfile = (updatedOrder as any).dispatches?.[0]?.driver;
          const driver =
            driverProfile?.name && driverProfile?.contactNumber
              ? { name: driverProfile.name, phone: driverProfile.contactNumber }
              : undefined;
          runAfterResponse('Failed to dispatch partner lifecycle webhook:', async () => {
            const point = await historyLocation;
            await recordAndDispatchLifecycleEvent({
              orderId: (updatedOrder as any).id,
              orderNumber: (updatedOrder as any).orderNumber,
              partnerStatus: partnerLifecycle,
              driverStatus,
              changedBy: user.id ?? driverProfile?.id ?? null,
              driver,
              // Contract: ON_THE_WAY carries the driver's position when we
              // know it (fresh server GPS point, else the client-sent one).
              location: partnerLifecycle === 'ON_THE_WAY' ? point ?? undefined : undefined,
              historyLocation: point,
            });
          });
        }
      }

      // Send customer notification for significant field changes (non-blocking)
      if (hasFieldUpdates && hasSignificantChanges(changes)) {
        const customerEmail = (updatedOrder as any).user?.email;
        const customerName = (updatedOrder as any).user?.name || 'Customer';

        if (customerEmail) {
          runAfterResponse('Failed to send order update notification:', async () => {
            // Import dynamically to avoid circular dependencies.
            const { sendOrderUpdateNotification } = await import(
              '@/services/notifications/order-update'
            );
            await sendOrderUpdateNotification({
              order: updatedOrder as any,
              changes,
              customerEmail,
              customerName,
            });
          });
        }
      }

      const serializedOrder = serializeOrder(updatedOrder);

      // Enrich with latest delivery timestamps so the frontend stays in sync
      try {
        const delivery = await prisma.delivery.findFirst({
          where: { orderNumber: { equals: (updatedOrder as any).orderNumber, mode: 'insensitive' } },
          select: {
            assignedAt: true,
            enRouteToVendorAt: true,
            arrivedAtVendorAt: true,
            pickedUpAt: true,
            enRouteAt: true,
            arrivedAtClientAt: true,
            deliveredAt: true,
            deliveryReceivedBy: true,
          },
        });
        if (delivery) {
          const toISO = (d: Date | null) => d?.toISOString() ?? null;
          serializedOrder.deliveryTimestamps = {
            assignedAt: toISO(delivery.assignedAt),
            enRouteToVendorAt: toISO(delivery.enRouteToVendorAt),
            arrivedAtVendorAt: toISO(delivery.arrivedAtVendorAt),
            pickedUpAt: toISO(delivery.pickedUpAt),
            enRouteAt: toISO(delivery.enRouteAt),
            arrivedAtClientAt: toISO(delivery.arrivedAtClientAt),
            deliveredAt: toISO(delivery.deliveredAt),
          };
          // Completion recipient (signature-refused fallback) for the
          // completed-order views.
          serializedOrder.deliveryReceivedBy = delivery.deliveryReceivedBy ?? null;
        }
      } catch (deliveryErr) {
        console.warn('Failed to fetch delivery timestamps after update:', deliveryErr);
      }

      // Guarantee the just-set timestamp is present in the response even if
      // the Delivery record could not be read back (e.g. DB permission issue).
      if (justSetTimestamp) {
        if (!serializedOrder.deliveryTimestamps) {
          serializedOrder.deliveryTimestamps = {};
        }
        if (!serializedOrder.deliveryTimestamps[justSetTimestamp.field]) {
          serializedOrder.deliveryTimestamps[justSetTimestamp.field] = justSetTimestamp.value.toISOString();
        }
      }

      await finishVoidReturnRequests();
      return NextResponse.json(serializedOrder);
    }

    await finishVoidReturnRequests();
    return NextResponse.json({ message: "Order not found" }, { status: 404 });
  } catch (error) {
    console.error("Error updating order:", error);
    return NextResponse.json(
      { message: "Error updating order", error: (error as Error).message },
      { status: 500 },
    );
  }
}