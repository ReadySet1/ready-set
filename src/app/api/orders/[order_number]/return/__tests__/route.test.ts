/**
 * Tests for the return-to-dispatch route (issue #508 escape hatch + the
 * helpdesk-approval flow).
 *
 * AuthZ matrix under test:
 * - assigned DRIVER, pre-pickup -> 202 PENDING_APPROVAL (a DeliveryReturnRequest
 *   row is created; the assignment is NOT unwound). Idempotent on repeat.
 * - assigned DRIVER, post-pickup -> 409 POST_PICKUP
 * - DRIVER without a dispatch on the order -> the same 404 body as a missing
 *   order, decided before any branch that depends on the order's state
 *   (cancelled, terminal, post-pickup).
 * - ADMIN / SUPER_ADMIN / HELPDESK -> 200 immediate return in any non-terminal
 *   state (unchanged pre-approval behavior); no dispatch rows -> 409 NOT_ASSIGNED.
 * - terminal order -> 409; bad reason -> 400
 *
 * The privileged unwind runs in one transaction: mirror tombstone (CANCELLED +
 * deletedAt), dispatch delete, order back to ACTIVE with driverStatus null, and
 * a RETURNED_TO_DISPATCH history row for non-partner catering orders only.
 * Push notifications fire after the response: RETURN_REQUESTED for a new driver
 * request, FAILED for a privileged unwind.
 *
 * GET returns the caller's PENDING request for the order (drivers see only
 * their own) so the driver UI can render the "Return requested" state, plus
 * the most recent REJECTED request resolved in the last 24h (`lastRejected`)
 * so the UI can tell the driver dispatch declined the return (QA gap
 * 2026-09-21: the rejection only reached the driver as a push).
 */

jest.mock('@/utils/prismaDB', () => ({
  prisma: {
    $transaction: jest.fn(),
    profile: { findUnique: jest.fn() },
    cateringRequest: { findFirst: jest.fn() },
    onDemand: { findFirst: jest.fn() },
    dispatch: { findFirst: jest.fn() },
    deliveryReturnRequest: { findFirst: jest.fn() },
  },
}));
jest.mock('@/utils/supabase/server');
jest.mock('@/lib/services/partner-registry', () => ({
  getPartnerByOrderNumber: jest.fn(),
}));
jest.mock('@/services/notifications/delivery-status', () => ({
  sendDispatchStatusNotification: jest.fn(),
}));
jest.mock('@/lib/api/after-response', () => ({
  // Run the deferred work inline so tests can assert on the notification call.
  runAfterResponse: jest.fn((_label: string, work: () => Promise<unknown>) => {
    void work().catch(() => {});
  }),
}));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }));

import { NextRequest } from 'next/server';
import { prisma } from '@/utils/prismaDB';
import { createClient } from '@/utils/supabase/server';
import { getPartnerByOrderNumber } from '@/lib/services/partner-registry';
import { sendDispatchStatusNotification } from '@/services/notifications/delivery-status';

const mockedPrisma = prisma as any;
const mockedCreateClient = jest.mocked(createClient);
const mockedGetPartner = getPartnerByOrderNumber as jest.Mock;
const mockedNotify = sendDispatchStatusNotification as jest.Mock;

// Transaction client with its own spies so in-tx writes are assertable.
const makeTx = () => ({
  cateringRequest: { findFirst: jest.fn(), update: jest.fn() },
  onDemand: { findFirst: jest.fn(), update: jest.fn() },
  dispatch: { findFirst: jest.fn(), findMany: jest.fn(), deleteMany: jest.fn() },
  delivery: { updateMany: jest.fn() },
  orderStatusHistory: { create: jest.fn() },
  deliveryReturnRequest: { findFirst: jest.fn(), create: jest.fn() },
});
let tx: ReturnType<typeof makeTx>;

const DRIVER_ID = 'driver-profile-1';
const ORDER_ID = 'order-123';
const REQUEST_ID = 'return-request-1';
const ORDER_NOT_FOUND_BODY = { success: false, error: 'Order not found' };

type DispatchRow = { id: string; driverId: string | null };

// Answers dispatch.findFirst only when the query filters by the driver AND by
// this order's link column, so the tests break if either filter is dropped.
const ownDispatchLookup =
  (rows: DispatchRow[], orderType: 'catering' | 'on_demand') =>
  async ({ where }: { where: Record<string, unknown> }) => {
    const linkKey = orderType === 'catering' ? 'cateringRequestId' : 'onDemandId';
    if (where?.[linkKey] !== ORDER_ID) return null;
    const row = rows.find((d) => d.driverId === where.driverId);
    return row ? { id: row.id } : null;
  };

const createPostRequest = (
  orderNumber = 'CAT-001',
  body: Record<string, unknown> | null = { reason: 'CANNOT_MAKE_PICKUP' },
) => {
  const req = new NextRequest(
    `http://localhost:3000/api/orders/${orderNumber}/return`,
    { method: 'POST' },
  );
  (req as any).json = jest.fn().mockResolvedValue(body ?? {});
  return req;
};

const createGetRequest = (orderNumber = 'CAT-001') =>
  new NextRequest(`http://localhost:3000/api/orders/${orderNumber}/return`, {
    method: 'GET',
  });

interface SetupOpts {
  role?: string;
  user?: { id: string } | null;
  orderType?: 'catering' | 'on_demand';
  orderStatus?: string;
  driverStatus?: string | null;
  dispatches?: DispatchRow[];
  /** Dispatch rows seen inside the transaction; defaults to `dispatches`. */
  txDispatches?: DispatchRow[];
  partner?: unknown;
  existingPending?: Record<string, unknown> | null;
}

const setupMocks = (opts: SetupOpts = {}) => {
  const role = opts.role ?? 'DRIVER';
  const user = opts.user === undefined ? { id: DRIVER_ID } : opts.user;
  const orderType = opts.orderType ?? 'catering';
  const dispatches = opts.dispatches ?? [{ id: 'dispatch-1', driverId: DRIVER_ID }];
  const txDispatches = opts.txDispatches ?? dispatches;
  const order = {
    id: ORDER_ID,
    orderNumber: 'CAT-001',
    status: opts.orderStatus ?? 'ASSIGNED',
    driverStatus: opts.driverStatus === undefined ? 'ASSIGNED' : opts.driverStatus,
    userId: 'client-1',
  };

  mockedCreateClient.mockResolvedValue({
    auth: {
      getUser: jest.fn().mockResolvedValue({ data: { user }, error: null }),
    },
  } as any);

  (mockedPrisma.profile.findUnique as jest.Mock).mockResolvedValue(
    user ? { id: user.id, type: role } : null,
  );
  (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(
    orderType === 'catering'
      ? { id: ORDER_ID, orderNumber: 'CAT-001', status: order.status }
      : null,
  );
  (mockedPrisma.onDemand.findFirst as jest.Mock).mockResolvedValue(
    orderType === 'on_demand'
      ? { id: ORDER_ID, orderNumber: 'OD-001', status: order.status }
      : null,
  );
  (mockedPrisma.deliveryReturnRequest.findFirst as jest.Mock).mockResolvedValue(null);
  (mockedPrisma.dispatch.findFirst as jest.Mock).mockImplementation(
    ownDispatchLookup(dispatches, orderType),
  );

  tx = makeTx();
  tx.cateringRequest.findFirst.mockResolvedValue(orderType === 'catering' ? order : null);
  tx.onDemand.findFirst.mockResolvedValue(
    orderType === 'on_demand' ? { ...order, orderNumber: 'OD-001' } : null,
  );
  tx.dispatch.findFirst.mockImplementation(ownDispatchLookup(txDispatches, orderType));
  tx.dispatch.findMany.mockResolvedValue(txDispatches);
  tx.delivery.updateMany.mockResolvedValue({ count: 1 });
  tx.dispatch.deleteMany.mockResolvedValue({ count: 1 });
  tx.cateringRequest.update.mockResolvedValue(order);
  tx.onDemand.update.mockResolvedValue(order);
  tx.orderStatusHistory.create.mockResolvedValue({ id: 'hist-1' });
  tx.deliveryReturnRequest.findFirst.mockResolvedValue(opts.existingPending ?? null);
  tx.deliveryReturnRequest.create.mockImplementation(async ({ data }: any) => ({
    id: REQUEST_ID,
    status: 'PENDING',
    requestedAt: new Date(),
    ...data,
  }));

  (mockedPrisma.$transaction as jest.Mock).mockImplementation(
    async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
  );

  mockedGetPartner.mockResolvedValue(opts.partner ?? null);
  mockedNotify.mockResolvedValue({ success: true });
};

const importRoute = async () => import('../route');
const params = (order_number: string) => ({ params: Promise.resolve({ order_number }) });

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('return-to-dispatch POST', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    setupMocks({ user: null });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));
    expect(res.status).toBe(401);
  });

  it('treats a soft-deleted profile like an unknown caller (404, nothing filed)', async () => {
    // A filter-less findUnique would still return the tombstoned row; the
    // route must ask for `deletedAt: null` so the row is invisible.
    (mockedPrisma.profile.findUnique as jest.Mock).mockImplementation(
      async (args: { where: { id: string; deletedAt?: null } }) =>
        args.where.deletedAt === null
          ? null
          : { id: DRIVER_ID, type: 'DRIVER', deletedAt: new Date('2026-09-01T00:00:00Z') },
    );
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, error: 'User profile not found' });
    expect(mockedPrisma.profile.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: DRIVER_ID, deletedAt: null } }),
    );
    expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns 403 for a non-privileged role', async () => {
    setupMocks({ role: 'CLIENT' });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));
    expect(res.status).toBe(403);
  });

  it('returns 404 when the order does not exist', async () => {
    setupMocks();
    (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
    (mockedPrisma.onDemand.findFirst as jest.Mock).mockResolvedValue(null);
    const { POST } = await importRoute();
    const res = await POST(createPostRequest('NOPE'), params('NOPE'));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(ORDER_NOT_FOUND_BODY);
  });

  it('returns 400 for an unknown reason', async () => {
    const { POST } = await importRoute();
    const res = await POST(
      createPostRequest('CAT-001', { reason: 'FELT_LIKE_IT' }),
      params('CAT-001'),
    );
    expect(res.status).toBe(400);
    expect(mockedPrisma.$transaction as jest.Mock).not.toHaveBeenCalled();
  });

  it('returns 400 when details exceed 500 characters', async () => {
    const { POST } = await importRoute();
    const res = await POST(
      createPostRequest('CAT-001', { reason: 'OTHER', details: 'x'.repeat(501) }),
      params('CAT-001'),
    );
    expect(res.status).toBe(400);
    expect(mockedPrisma.$transaction as jest.Mock).not.toHaveBeenCalled();
  });

  it('files a PENDING request (202) for the assigned driver instead of unwinding', async () => {
    setupMocks({ driverStatus: 'EN_ROUTE_TO_VENDOR', orderStatus: 'IN_PROGRESS' });
    const { POST } = await importRoute();
    const res = await POST(
      createPostRequest('CAT-001', { reason: 'VEHICLE_ISSUE', details: 'Flat tire' }),
      params('CAT-001'),
    );

    expect(res.status).toBe(202);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.status).toBe('PENDING_APPROVAL');
    expect(data.requestId).toBe(REQUEST_ID);
    expect(data.alreadyPending).toBe(false);

    // The request row carries the driver, order, and durable reason.
    expect(tx.deliveryReturnRequest.create).toHaveBeenCalledWith({
      data: {
        orderType: 'catering',
        orderId: ORDER_ID,
        orderNumber: 'CAT-001',
        driverId: DRIVER_ID,
        reason: 'VEHICLE_ISSUE',
        details: 'Flat tire',
      },
    });

    // NOTHING is unwound until dispatch approves.
    expect(tx.delivery.updateMany).not.toHaveBeenCalled();
    expect(tx.dispatch.deleteMany).not.toHaveBeenCalled();
    expect(tx.cateringRequest.update).not.toHaveBeenCalled();
    expect(tx.orderStatusHistory.create).not.toHaveBeenCalled();

    // Dispatch gets the action-required "return requested" push.
    await flush();
    expect(mockedNotify).toHaveBeenCalledWith({
      status: 'RETURN_REQUESTED',
      dispatchId: 'dispatch-1',
      orderId: ORDER_ID,
      recipientType: 'ADMIN',
    });
  });

  it('is idempotent: a second driver request returns the existing PENDING row', async () => {
    const existing = {
      id: 'existing-request',
      status: 'PENDING',
      orderNumber: 'CAT-001',
      requestedAt: new Date(),
    };
    setupMocks({ existingPending: existing });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));

    expect(res.status).toBe(202);
    const data = await res.json();
    expect(data.requestId).toBe('existing-request');
    expect(data.alreadyPending).toBe(true);
    expect(tx.deliveryReturnRequest.create).not.toHaveBeenCalled();
    // No duplicate push for an idempotent repeat.
    await flush();
    expect(mockedNotify).not.toHaveBeenCalled();
  });

  it('returns 409 POST_PICKUP for the assigned driver after pickup', async () => {
    setupMocks({ driverStatus: 'PICKED_UP', orderStatus: 'IN_PROGRESS' });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));

    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.code).toBe('POST_PICKUP');
    expect(tx.deliveryReturnRequest.create).not.toHaveBeenCalled();
    expect(tx.delivery.updateMany).not.toHaveBeenCalled();
    expect(tx.dispatch.deleteMany).not.toHaveBeenCalled();
    expect(mockedNotify).not.toHaveBeenCalled();
  });

  it('answers a driver dispatched to someone else exactly like a missing order', async () => {
    setupMocks({ dispatches: [{ id: 'dispatch-1', driverId: 'someone-else' }] });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(ORDER_NOT_FOUND_BODY);
    expect(mockedPrisma.dispatch.findFirst).toHaveBeenCalledWith({
      where: { driverId: DRIVER_ID, cateringRequestId: ORDER_ID },
      select: { id: true },
    });
    expect(tx.deliveryReturnRequest.create).not.toHaveBeenCalled();
    expect(tx.dispatch.deleteMany).not.toHaveBeenCalled();
  });

  it('answers a driver like a missing order when the order has no dispatch rows', async () => {
    setupMocks({ dispatches: [] });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(ORDER_NOT_FOUND_BODY);
    expect(tx.deliveryReturnRequest.create).not.toHaveBeenCalled();
  });

  it('answers like a missing order when the dispatch moves to another driver before the request is filed', async () => {
    setupMocks({ txDispatches: [{ id: 'dispatch-2', driverId: 'someone-else' }] });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(ORDER_NOT_FOUND_BODY);
    expect(tx.dispatch.findFirst).toHaveBeenCalledWith({
      where: { driverId: DRIVER_ID, cateringRequestId: ORDER_ID },
      select: { id: true },
    });
    expect(tx.deliveryReturnRequest.create).not.toHaveBeenCalled();
  });

  it('lets an ADMIN return immediately (no approval step) and unwinds the assignment', async () => {
    setupMocks({ role: 'ADMIN', driverStatus: 'EN_ROUTE_TO_VENDOR', orderStatus: 'IN_PROGRESS' });
    const { POST } = await importRoute();
    const res = await POST(
      createPostRequest('CAT-001', { reason: 'VEHICLE_ISSUE', details: 'Flat tire' }),
      params('CAT-001'),
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.status).toBe('ACTIVE');

    // No request row for privileged callers.
    expect(tx.deliveryReturnRequest.create).not.toHaveBeenCalled();

    // Mirror tombstone: CANCELLED + deletedAt (SSE feed filters live rows) + reason.
    expect(tx.delivery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ orderNumber: 'CAT-001', deletedAt: null }),
        data: expect.objectContaining({
          status: 'CANCELLED',
          cancelledAt: expect.any(Date),
          deletedAt: expect.any(Date),
          deliveryNotes: expect.stringContaining('VEHICLE_ISSUE'),
        }),
      }),
    );
    expect(tx.delivery.updateMany.mock.calls[0][0].data.deliveryNotes).toContain('Flat tire');

    // Dispatch rows removed (feed, guard, and admin map are dispatch-keyed).
    expect(tx.dispatch.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ cateringRequestId: ORDER_ID }) }),
    );

    // Order back in the assignable pool.
    expect(tx.cateringRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: ORDER_ID },
        data: expect.objectContaining({ status: 'ACTIVE', driverStatus: null }),
      }),
    );

    // Non-partner catering order gets an audit history row.
    expect(tx.orderStatusHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          cateringRequestId: ORDER_ID,
          partnerStatus: 'RETURNED_TO_DISPATCH',
          changedBy: DRIVER_ID,
        }),
      }),
    );

    // Admin push fired after the response with the pre-delete dispatch id.
    await flush();
    expect(mockedNotify).toHaveBeenCalledWith({
      status: 'FAILED',
      dispatchId: 'dispatch-1',
      orderId: ORDER_ID,
      recipientType: 'ADMIN',
    });
  });

  it('lets an ADMIN force a return after pickup', async () => {
    setupMocks({ role: 'ADMIN', driverStatus: 'PICKED_UP', orderStatus: 'IN_PROGRESS' });
    const { POST } = await importRoute();
    const res = await POST(
      createPostRequest('CAT-001', { reason: 'ADMIN_UNASSIGNED' }),
      params('CAT-001'),
    );

    expect(res.status).toBe(200);
    expect(tx.dispatch.deleteMany).toHaveBeenCalled();
    expect(tx.cateringRequest.update).toHaveBeenCalled();
  });

  it('treats HELPDESK as privileged (mirrors the orders PATCH)', async () => {
    setupMocks({ role: 'HELPDESK', driverStatus: 'PICKED_UP', orderStatus: 'IN_PROGRESS' });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));
    expect(res.status).toBe(200);
  });

  it('returns 409 for a terminal order, even for an admin', async () => {
    setupMocks({ role: 'ADMIN', orderStatus: 'COMPLETED', driverStatus: 'COMPLETED' });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));

    expect(res.status).toBe(409);
    expect(tx.dispatch.deleteMany).not.toHaveBeenCalled();
  });

  it('returns 409 for a terminal order on the driver request path too', async () => {
    setupMocks({ orderStatus: 'COMPLETED', driverStatus: 'COMPLETED' });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));

    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.code).toBe('TERMINAL');
    expect(tx.deliveryReturnRequest.create).not.toHaveBeenCalled();
  });

  it('answers a driver without a dispatch on a terminal order like a missing order', async () => {
    setupMocks({
      orderStatus: 'COMPLETED',
      driverStatus: 'COMPLETED',
      dispatches: [{ id: 'dispatch-1', driverId: 'someone-else' }],
    });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual(ORDER_NOT_FOUND_BODY);
    expect(tx.deliveryReturnRequest.create).not.toHaveBeenCalled();
  });

  // 2026-08-21 drive finding #8: a driver stuck on a cancelled order must
  // never be told "already cancelled and cannot be returned". Returning a
  // cancelled order is a no-op success that also clears any stale
  // driver-side rows so the end-shift guard lets go.
  describe('cancelled order (finding #8)', () => {
    it('driver path: responds success/no-op and clears stale driver rows', async () => {
      setupMocks({ orderStatus: 'CANCELLED', driverStatus: 'ASSIGNED' });
      const { POST } = await importRoute();
      const res = await POST(createPostRequest(), params('CAT-001'));

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.status).toBe('CANCELLED');
      expect(data.noop).toBe(true);
      expect(data.orderNumber).toBe('CAT-001');
      expect(mockedPrisma.dispatch.findFirst).toHaveBeenCalledWith({
        where: { driverId: DRIVER_ID, cateringRequestId: ORDER_ID },
        select: { id: true },
      });

      // Stale mirror + dispatch rows are cleared; the order itself is left
      // CANCELLED (never put back in the pool).
      expect(tx.delivery.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ orderNumber: 'CAT-001', deletedAt: null }),
          data: expect.objectContaining({ status: 'CANCELLED' }),
        }),
      );
      expect(tx.dispatch.deleteMany).toHaveBeenCalledWith({
        where: { cateringRequestId: ORDER_ID },
      });
      expect(tx.cateringRequest.update).not.toHaveBeenCalled();
      expect(tx.deliveryReturnRequest.create).not.toHaveBeenCalled();
      expect(mockedNotify).not.toHaveBeenCalled();
    });

    it('answers a driver without a dispatch like a missing order and clears nothing', async () => {
      setupMocks({
        orderStatus: 'CANCELLED',
        driverStatus: 'ASSIGNED',
        dispatches: [{ id: 'dispatch-1', driverId: 'someone-else' }],
      });
      const { POST } = await importRoute();
      const res = await POST(createPostRequest(), params('CAT-001'));

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual(ORDER_NOT_FOUND_BODY);
      expect(mockedPrisma.$transaction).not.toHaveBeenCalled();
      expect(tx.delivery.updateMany).not.toHaveBeenCalled();
      expect(tx.dispatch.deleteMany).not.toHaveBeenCalled();
    });

    it('privileged path: responds success/no-op instead of 409', async () => {
      setupMocks({ role: 'ADMIN', orderStatus: 'CANCELLED', driverStatus: null });
      const { POST } = await importRoute();
      const res = await POST(createPostRequest(), params('CAT-001'));

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.noop).toBe(true);
      expect(mockedPrisma.dispatch.findFirst).not.toHaveBeenCalled();
      expect(tx.cateringRequest.update).not.toHaveBeenCalled();
      expect(tx.orderStatusHistory.create).not.toHaveBeenCalled();
    });

    it('on-demand: clears the on-demand dispatch rows', async () => {
      setupMocks({ orderType: 'on_demand', orderStatus: 'CANCELLED', driverStatus: 'ASSIGNED' });
      const { POST } = await importRoute();
      const res = await POST(createPostRequest('OD-001'), params('OD-001'));

      expect(res.status).toBe(200);
      expect(tx.dispatch.deleteMany).toHaveBeenCalledWith({
        where: { onDemandId: ORDER_ID },
      });
      expect(tx.onDemand.update).not.toHaveBeenCalled();
    });
  });

  it('returns 409 NOT_ASSIGNED for an admin when no dispatch rows exist', async () => {
    setupMocks({ role: 'ADMIN', dispatches: [] });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));

    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.code).toBe('NOT_ASSIGNED');
  });

  it('skips the history row for partner orders (no partner webhook surface)', async () => {
    setupMocks({ role: 'ADMIN', partner: { id: 'partner-1', orderPrefix: 'CAT-' } });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest(), params('CAT-001'));

    expect(res.status).toBe(200);
    expect(tx.orderStatusHistory.create).not.toHaveBeenCalled();
  });

  it('handles on-demand orders without a history row (no FK to on_demand)', async () => {
    setupMocks({ role: 'ADMIN', orderType: 'on_demand' });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest('OD-001'), params('OD-001'));

    expect(res.status).toBe(200);
    expect(tx.onDemand.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: ORDER_ID },
        data: expect.objectContaining({ status: 'ACTIVE', driverStatus: null }),
      }),
    );
    expect(tx.dispatch.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ onDemandId: ORDER_ID }) }),
    );
    expect(tx.orderStatusHistory.create).not.toHaveBeenCalled();
  });

  it('files an on-demand request with the right orderType for a driver', async () => {
    setupMocks({ orderType: 'on_demand' });
    const { POST } = await importRoute();
    const res = await POST(createPostRequest('OD-001'), params('OD-001'));

    expect(res.status).toBe(202);
    expect(tx.deliveryReturnRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ orderType: 'on_demand', orderNumber: 'OD-001' }),
      }),
    );
  });

  it('resolves the user from the Authorization header when cookies are stale', async () => {
    const getUser = jest.fn(async (token?: string) =>
      token === 'tok-123'
        ? { data: { user: { id: DRIVER_ID } }, error: null }
        : { data: { user: null }, error: { message: 'no cookie session' } },
    );
    mockedCreateClient.mockResolvedValue({ auth: { getUser } } as any);

    const req = new NextRequest('http://localhost:3000/api/orders/CAT-001/return', {
      method: 'POST',
      headers: { authorization: 'Bearer tok-123' },
    });
    (req as any).json = jest.fn().mockResolvedValue({ reason: 'CANNOT_MAKE_PICKUP' });

    const { POST } = await importRoute();
    const res = await POST(req, params('CAT-001'));

    // Driver path now files a request (202) — auth still resolved via Bearer.
    expect(res.status).toBe(202);
    expect(getUser).toHaveBeenCalledWith('tok-123');
  });
});

describe('return-to-dispatch GET (pending request lookup)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    setupMocks({ user: null });
    const { GET } = await importRoute();
    const res = await GET(createGetRequest(), params('CAT-001'));
    expect(res.status).toBe(401);
  });

  it("returns the driver's own PENDING request", async () => {
    const pending = {
      id: REQUEST_ID,
      status: 'PENDING',
      reason: 'VEHICLE_ISSUE',
      details: null,
      requestedAt: new Date('2026-08-14T10:00:00Z'),
    };
    (mockedPrisma.deliveryReturnRequest.findFirst as jest.Mock).mockResolvedValue(pending);

    const { GET } = await importRoute();
    const res = await GET(createGetRequest(), params('CAT-001'));

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.request.id).toBe(REQUEST_ID);
    // Drivers are scoped to their own request.
    expect(mockedPrisma.deliveryReturnRequest.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'PENDING',
          driverId: DRIVER_ID,
        }),
      }),
    );
  });

  it('returns null when nothing is pending', async () => {
    const { GET } = await importRoute();
    const res = await GET(createGetRequest(), params('CAT-001'));

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.request).toBeNull();
  });

  it('does not scope by driver for privileged callers', async () => {
    setupMocks({ role: 'HELPDESK' });
    const { GET } = await importRoute();
    await GET(createGetRequest(), params('CAT-001'));

    const where = (mockedPrisma.deliveryReturnRequest.findFirst as jest.Mock).mock
      .calls[0][0].where;
    expect(where.driverId).toBeUndefined();
  });
});

describe('return-to-dispatch GET (recent rejection lookup)', () => {
  const NOW = new Date('2026-09-21T12:00:00Z');
  const rejectedRow = {
    id: 'return-request-rejected',
    status: 'REJECTED',
    reason: 'VEHICLE_ISSUE',
    details: 'Flat tire',
    requestedAt: new Date('2026-09-21T10:00:00Z'),
    resolvedAt: new Date('2026-09-21T10:30:00Z'),
    resolutionNotes: 'Too close to pickup — please continue.',
  };
  const pendingRow = {
    id: REQUEST_ID,
    status: 'PENDING',
    reason: 'VEHICLE_ISSUE',
    details: null,
    requestedAt: new Date('2026-09-21T11:00:00Z'),
    resolvedAt: null,
    resolutionNotes: null,
  };

  /** findFirst runs once for PENDING and once for REJECTED — route by status. */
  const installFindFirst = (opts: { pending?: unknown; rejected?: unknown }) => {
    (mockedPrisma.deliveryReturnRequest.findFirst as jest.Mock).mockImplementation(
      async (args: { where: { status?: string } }) =>
        args.where.status === 'PENDING' ? opts.pending ?? null : opts.rejected ?? null,
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(NOW);
    setupMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('surfaces the most recent REJECTED request (last 24h) when nothing is pending', async () => {
    installFindFirst({ pending: null, rejected: rejectedRow });

    const { GET } = await importRoute();
    const res = await GET(createGetRequest(), params('CAT-001'));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.request).toBeNull();
    expect(body.lastRejected).toEqual({
      id: 'return-request-rejected',
      status: 'REJECTED',
      reason: 'VEHICLE_ISSUE',
      details: 'Flat tire',
      // NextResponse.json() under Jest hands back the Date instances unserialized.
      requestedAt: rejectedRow.requestedAt,
      resolvedAt: rejectedRow.resolvedAt,
      resolutionNotes: 'Too close to pickup — please continue.',
    });

    // Driver-scoped, REJECTED, resolved within the 24h window, newest first.
    expect(mockedPrisma.deliveryReturnRequest.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          orderNumber: { equals: 'CAT-001', mode: 'insensitive' },
          status: 'REJECTED',
          driverId: DRIVER_ID,
          resolvedAt: { gte: new Date('2026-09-20T12:00:00Z') },
        }),
        orderBy: { resolvedAt: 'desc' },
      }),
    );
  });

  it('treats a soft-deleted profile like an unknown caller (404, no lookups)', async () => {
    // A filter-less findUnique would still return the tombstoned row; the
    // route must ask for `deletedAt: null` so the row is invisible.
    (mockedPrisma.profile.findUnique as jest.Mock).mockImplementation(
      async (args: { where: { id: string; deletedAt?: null } }) =>
        args.where.deletedAt === null
          ? null
          : { id: DRIVER_ID, type: 'DRIVER', deletedAt: new Date('2026-09-01T00:00:00Z') },
    );
    installFindFirst({ pending: null, rejected: rejectedRow });

    const { GET } = await importRoute();
    const res = await GET(createGetRequest(), params('CAT-001'));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, error: 'User profile not found' });
    expect(mockedPrisma.profile.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: DRIVER_ID, deletedAt: null } }),
    );
    expect(mockedPrisma.deliveryReturnRequest.findFirst).not.toHaveBeenCalled();
  });

  it('returns lastRejected: null when no recent rejection exists', async () => {
    installFindFirst({ pending: null, rejected: null });

    const { GET } = await importRoute();
    const res = await GET(createGetRequest(), params('CAT-001'));

    expect(await res.json()).toEqual({ success: true, request: null, lastRejected: null });
  });

  it('keeps returning the PENDING request alongside lastRejected', async () => {
    installFindFirst({ pending: pendingRow, rejected: rejectedRow });

    const { GET } = await importRoute();
    const res = await GET(createGetRequest(), params('CAT-001'));
    const body = await res.json();

    expect(body.request).toEqual(expect.objectContaining({ id: REQUEST_ID, status: 'PENDING' }));
    expect(body.lastRejected).toEqual(
      expect.objectContaining({ id: 'return-request-rejected', status: 'REJECTED' }),
    );
  });

  it('does not scope the rejection lookup by driver for privileged callers', async () => {
    setupMocks({ role: 'HELPDESK' });
    installFindFirst({ pending: null, rejected: rejectedRow });

    const { GET } = await importRoute();
    const res = await GET(createGetRequest(), params('CAT-001'));

    expect((await res.json()).lastRejected?.id).toBe('return-request-rejected');
    for (const call of (mockedPrisma.deliveryReturnRequest.findFirst as jest.Mock).mock.calls) {
      expect(call[0].where).not.toHaveProperty('driverId');
    }
  });
});
