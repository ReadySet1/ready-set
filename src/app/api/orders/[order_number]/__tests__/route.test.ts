/**
 * Integration tests for Orders API Route - Delivery Status Broadcast
 *
 * Tests that the PATCH endpoint correctly broadcasts delivery status updates
 * to the Supabase Realtime channel.
 *
 * Note: Due to Jest mock hoisting limitations, we use a setup file pattern
 * where the mocks are configured before each test.
 */

// Mock modules must be declared first (they get hoisted)
jest.mock('@/utils/prismaDB');
jest.mock('@/utils/supabase/server');
jest.mock('@/services/notifications/delivery-status', () => ({
  sendDispatchStatusNotification: jest.fn().mockResolvedValue(undefined),
}));
// Mock the partner webhook dispatcher so we can assert the orders PATCH wires
// it on driver-status transitions (the bug this guards: the #447 unification
// moved the driver flow onto this route and left the lifecycle emit orphaned
// on /api/catering-requests/[id]/status). The status map is hardcoded here to
// keep the route's `partnerLifecycle` lookup working without importing the real
// module's DB deps; its values are independently locked by
// src/__tests__/services/partnerWebhookService.test.ts.
jest.mock('@/lib/services/partnerWebhookService', () => ({
  recordAndDispatchLifecycleEvent: jest.fn().mockResolvedValue(undefined),
  DRIVER_STATUS_TO_PARTNER_LIFECYCLE: {
    ASSIGNED: 'ASSIGNED',
    EN_ROUTE_TO_VENDOR: null,
    ARRIVED_AT_VENDOR: null,
    PICKED_UP: 'PICKED_UP',
    EN_ROUTE_TO_CLIENT: 'ON_THE_WAY',
    ARRIVED_TO_CLIENT: 'ARRIVED',
    COMPLETED: 'DELIVERED',
  },
}));

// Shift lookups: the mirror stamp (per drivers.id) stays unattributed by
// default; the driver gate (per auth user) is controlled per test below.
// Both resolve an OPEN shift (active OR paused) — the route must never import
// an active-only variant, or a driver on break gets SHIFT_REQUIRED.
jest.mock('@/services/tracking/active-shift', () => ({
  resolveOpenShiftIdForDriver: jest.fn().mockResolvedValue(null),
  resolveOpenShiftIdForUser: jest.fn().mockResolvedValue(null),
}));

// Driver-transition audit trail. The partner gate is controlled per test
// (a test can opt into the real gate); the writer delegates to the real
// implementation so the single INSERT runs against the mocked global client.
jest.mock('@/lib/services/order-status-history', () => {
  const actual = jest.requireActual('@/lib/services/order-status-history');
  return {
    shouldRecordDriverHistory: jest.fn().mockResolvedValue(true),
    recordDriverStatusTransition: jest.fn((...args: unknown[]) =>
      actual.recordDriverStatusTransition(...args),
    ),
  };
});
// Position on the history row: the resolver (server point first, client point
// as fallback) is unit-tested on its own; here it is controlled per test.
jest.mock('@/lib/services/status-history-location', () => {
  const actual = jest.requireActual('@/lib/services/status-history-location');
  return {
    ...actual,
    resolveStatusHistoryLocation: jest.fn().mockResolvedValue(null),
  };
});
jest.mock('@/lib/logging/realtime-logger', () => ({
  realtimeLogger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));
// GET authenticates through the real `withAuth()` middleware, which resolves
// the role via `getUserRole()`; only the role lookup is mocked so the
// Bearer-first / cookie-fallback logic is exercised for real. PATCH does not
// call getUserRole.
jest.mock('@/lib/auth', () => ({ getUserRole: jest.fn() }));

import { NextRequest } from 'next/server';

// Import after mocks
import { prisma } from '@/utils/prismaDB';
import { createClient, createAdminClient } from '@/utils/supabase/server';
import { sendDispatchStatusNotification } from '@/services/notifications/delivery-status';
import { recordAndDispatchLifecycleEvent } from '@/lib/services/partnerWebhookService';
import { resolveOpenShiftIdForUser } from '@/services/tracking/active-shift';
import {
  recordDriverStatusTransition,
  shouldRecordDriverHistory,
} from '@/lib/services/order-status-history';
import { realtimeLogger } from '@/lib/logging/realtime-logger';
import { resolveStatusHistoryLocation } from '@/lib/services/status-history-location';
import { getUserRole } from '@/lib/auth';

// Get mocked versions
const mockedGetUserRole = jest.mocked(getUserRole);
const mockedResolveLocation = jest.mocked(resolveStatusHistoryLocation);
const mockedPrisma = jest.mocked(prisma);
const mockedCreateClient = jest.mocked(createClient);
const mockedCreateAdminClient = jest.mocked(createAdminClient);
const mockedSendDispatchStatusNotification = jest.mocked(sendDispatchStatusNotification);
const mockedRecordLifecycle = jest.mocked(recordAndDispatchLifecycleEvent);
const mockedResolveOpenShiftIdForUser = jest.mocked(resolveOpenShiftIdForUser);
const mockedShouldRecordHistory = jest.mocked(shouldRecordDriverHistory);
const mockedRecordHistory = jest.mocked(recordDriverStatusTransition);

// Track calls to channel methods
let channelSendCalls: any[] = [];
let channelSubscribeCalls: any[] = [];
let removeChannelCalls: any[] = [];

// Helper to create a mock order
const createMockOrder = (overrides = {}) => ({
  id: 'order-123',
  orderNumber: 'CAT-001',
  status: 'ACTIVE',
  driverStatus: 'ASSIGNED',
  user: { name: 'Test User', email: 'test@example.com' },
  pickupAddress: { id: 'addr-1', street1: '123 Main St', city: 'SF', state: 'CA', zip: '94102' },
  deliveryAddress: { id: 'addr-2', street1: '456 Oak Ave', city: 'SF', state: 'CA', zip: '94103' },
  dispatches: [
    {
      id: 'dispatch-1',
      driver: {
        id: 'driver-456',
        name: 'John Driver',
        email: 'driver@example.com',
        contactNumber: '555-1234',
      },
    },
  ],
  fileUploads: [],
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

// Helper to create NextRequest
const createPatchRequest = (body: object, orderNumber = 'CAT-001') => {
  return new NextRequest(`http://localhost:3000/api/orders/${orderNumber}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
};

// Setup mocks before importing route
const setupMocks = (orderOverrides = {}) => {
  // Reset tracking arrays
  channelSendCalls = [];
  channelSubscribeCalls = [];
  removeChannelCalls = [];

  const mockOrder = createMockOrder(orderOverrides);

  // Reset notification mock
  mockedSendDispatchStatusNotification.mockResolvedValue(undefined);

  // Mock Prisma
  (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(mockOrder);
  (mockedPrisma.cateringRequest.update as jest.Mock).mockResolvedValue(mockOrder);
  (mockedPrisma.onDemand.findFirst as jest.Mock).mockResolvedValue(null);

  // Mock createClient
  mockedCreateClient.mockResolvedValue({
    auth: {
      getUser: jest.fn().mockResolvedValue({
        data: { user: { id: 'test-user-id' } },
        error: null,
      }),
    },
    from: jest.fn().mockReturnValue({
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      is: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({
        data: { type: 'ADMIN' },
        error: null,
      }),
    }),
  } as any);

  // Mock createAdminClient with tracking
  const mockChannel = {
    send: jest.fn().mockImplementation((data) => {
      channelSendCalls.push(data);
      return Promise.resolve('ok');
    }),
    subscribe: jest.fn().mockImplementation((callback) => {
      channelSubscribeCalls.push(callback);
      // Simulate async subscription by calling callback immediately
      // This resolves the Promise wrapper in the route
      callback('SUBSCRIBED');
      return mockChannel; // Return self for chaining
    }),
  };

  mockedCreateAdminClient.mockResolvedValue({
    channel: jest.fn().mockReturnValue(mockChannel),
    removeChannel: jest.fn().mockImplementation(() => {
      removeChannelCalls.push(true);
      return Promise.resolve();
    }),
  } as any);
};

describe('Orders API Route - Delivery Status Broadcast', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
  });

  // Import route dynamically to ensure mocks are applied
  const importRoute = async () => {
    // Use require to get fresh import after mocks are setup
    const route = await import('../route');
    return route;
  };

  describe('PATCH with driverStatus', () => {
    it('should trigger broadcast when driverStatus is updated', async () => {
      // Realistic transition: ARRIVED_AT_VENDOR → EN_ROUTE_TO_CLIENT, with the
      // order already in IN_PROGRESS. The default fixture (ACTIVE + ASSIGNED)
      // would be rejected by the state machine.
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR' });
      const { PATCH } = await importRoute();

      const request = createPatchRequest({ driverStatus: 'EN_ROUTE_TO_CLIENT' });
      const params = Promise.resolve({ order_number: 'CAT-001' });

      await PATCH(request, { params });

      // Give time for async broadcast
      await new Promise((resolve) => setTimeout(resolve, 150));

      // Verify channel send was called
      expect(channelSendCalls.length).toBeGreaterThan(0);
      expect(channelSendCalls[0]).toMatchObject({
        type: 'broadcast',
        event: 'delivery:status:updated',
      });
    });

    it('should not trigger broadcast when driverStatus is not in request', async () => {
      const { PATCH } = await importRoute();

      const request = createPatchRequest({ status: 'IN_PROGRESS' });
      const params = Promise.resolve({ order_number: 'CAT-001' });

      await PATCH(request, { params });

      // Give time for any potential async broadcast
      await new Promise((resolve) => setTimeout(resolve, 150));

      // Channel send should not have been called for delivery status
      const deliveryStatusSends = channelSendCalls.filter(
        (call) => call.event === 'delivery:status:updated'
      );
      expect(deliveryStatusSends.length).toBe(0);
    });

    it('should not fail API request if broadcast fails', async () => {
      // Setup all required mocks first
      setupMocks();

      // Override with failing channel send
      const failingChannel = {
        send: jest.fn().mockRejectedValue(new Error('Broadcast failed')),
        subscribe: jest.fn().mockImplementation((callback) => {
          callback('SUBSCRIBED');
          return failingChannel;
        }),
      };

      mockedCreateAdminClient.mockResolvedValue({
        channel: jest.fn().mockReturnValue(failingChannel),
        removeChannel: jest.fn().mockResolvedValue(undefined),
      } as any);

      const { PATCH } = await importRoute();

      const request = createPatchRequest({ driverStatus: 'COMPLETED' });
      const params = Promise.resolve({ order_number: 'CAT-001' });

      const response = await PATCH(request, { params });

      // Give time for async broadcast to fail (but not affect response)
      await new Promise((resolve) => setTimeout(resolve, 150));

      // API should still return success
      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.orderNumber).toBe('CAT-001');
    });
  });

  describe('Partner lifecycle webhook (registry partners, e.g. CaterCow)', () => {
    it('dispatches the partner lifecycle event on a client-leg driver transition', async () => {
      // CC- order, ARRIVED_AT_VENDOR → EN_ROUTE_TO_CLIENT (maps to ON_THE_WAY).
      setupMocks({
        orderNumber: 'CC-12345',
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_AT_VENDOR',
      });
      const { PATCH } = await importRoute();

      const request = createPatchRequest({ driverStatus: 'EN_ROUTE_TO_CLIENT' }, 'CC-12345');
      const params = Promise.resolve({ order_number: 'CC-12345' });

      const response = await PATCH(request, { params });
      expect(response.status).toBe(200);

      expect(mockedRecordLifecycle).toHaveBeenCalledTimes(1);
      expect(mockedRecordLifecycle).toHaveBeenCalledWith(
        expect.objectContaining({
          orderNumber: 'CC-12345',
          partnerStatus: 'ON_THE_WAY',
          driverStatus: 'EN_ROUTE_TO_CLIENT',
          driver: { name: 'John Driver', phone: '555-1234' },
        }),
      );
    });

    it('does NOT dispatch on a vendor-leg transition (no partner-facing event)', async () => {
      // ASSIGNED → EN_ROUTE_TO_VENDOR maps to null — vendor-leg detail isn't
      // surfaced to partners, so no webhook should fire.
      setupMocks({ orderNumber: 'CC-12345', status: 'ACTIVE', driverStatus: 'ASSIGNED' });
      const { PATCH } = await importRoute();

      const request = createPatchRequest({ driverStatus: 'EN_ROUTE_TO_VENDOR' }, 'CC-12345');
      const params = Promise.resolve({ order_number: 'CC-12345' });

      await PATCH(request, { params });

      expect(mockedRecordLifecycle).not.toHaveBeenCalled();
    });

    it('does NOT dispatch on a status-only PATCH (no driverStatus)', async () => {
      setupMocks({ orderNumber: 'CC-12345', status: 'ACTIVE', driverStatus: 'ASSIGNED' });
      const { PATCH } = await importRoute();

      const request = createPatchRequest({ status: 'IN_PROGRESS' }, 'CC-12345');
      const params = Promise.resolve({ order_number: 'CC-12345' });

      await PATCH(request, { params });

      expect(mockedRecordLifecycle).not.toHaveBeenCalled();
    });

    it('does NOT dispatch again when the driver re-sends the status they already hold', async () => {
      setupMocks({
        orderNumber: 'CC-12345',
        status: 'IN_PROGRESS',
        driverStatus: 'EN_ROUTE_TO_CLIENT',
      });
      const { PATCH } = await importRoute();

      const response = await PATCH(
        createPatchRequest({ driverStatus: 'EN_ROUTE_TO_CLIENT' }, 'CC-12345'),
        { params: Promise.resolve({ order_number: 'CC-12345' }) },
      );
      await new Promise((r) => setTimeout(r, 0));

      expect(response.status).toBe(200);
      expect(mockedRecordLifecycle).not.toHaveBeenCalled();
    });

    it('dispatches CANCELLED when an admin cancels a catering order', async () => {
      setupMocks({ orderNumber: 'CC-12345', status: 'ASSIGNED', driverStatus: 'ASSIGNED' });
      const { PATCH } = await importRoute();

      const response = await PATCH(createPatchRequest({ status: 'CANCELLED' }, 'CC-12345'), {
        params: Promise.resolve({ order_number: 'CC-12345' }),
      });
      await new Promise((r) => setTimeout(r, 0));

      expect(response.status).toBe(200);
      expect(mockedRecordLifecycle).toHaveBeenCalledTimes(1);
      expect(mockedRecordLifecycle).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: 'order-123',
          orderNumber: 'CC-12345',
          partnerStatus: 'CANCELLED',
          driverStatus: null,
          changedBy: 'test-user-id',
        }),
      );
    });

    it('does NOT dispatch CANCELLED again for an order that is already cancelled', async () => {
      setupMocks({ orderNumber: 'CC-12345', status: 'CANCELLED', driverStatus: 'ASSIGNED' });
      const { PATCH } = await importRoute();

      await PATCH(createPatchRequest({ status: 'CANCELLED' }, 'CC-12345'), {
        params: Promise.resolve({ order_number: 'CC-12345' }),
      });
      await new Promise((r) => setTimeout(r, 0));

      expect(mockedRecordLifecycle).not.toHaveBeenCalled();
    });

    it('does NOT dispatch CANCELLED for an on-demand order (partner orders are catering)', async () => {
      setupMocks({ orderNumber: 'CC-12345', status: 'ASSIGNED', driverStatus: 'ASSIGNED' });
      (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
      (mockedPrisma.onDemand.findFirst as jest.Mock).mockResolvedValue(
        createMockOrder({ orderNumber: 'CC-12345', status: 'ASSIGNED' }),
      );
      (mockedPrisma.onDemand.update as jest.Mock).mockResolvedValue(
        createMockOrder({ orderNumber: 'CC-12345', status: 'CANCELLED' }),
      );
      const { PATCH } = await importRoute();

      await PATCH(createPatchRequest({ status: 'CANCELLED' }, 'CC-12345'), {
        params: Promise.resolve({ order_number: 'CC-12345' }),
      });
      await new Promise((r) => setTimeout(r, 0));

      expect(mockedRecordLifecycle).not.toHaveBeenCalled();
    });

    it('does not fail the driver request if the partner dispatch rejects', async () => {
      // Fire-and-forget: even a thrown dispatch must not break the PATCH.
      setupMocks({
        orderNumber: 'CC-12345',
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_TO_CLIENT',
      });
      mockedRecordLifecycle.mockRejectedValueOnce(new Error('partner down'));
      const { PATCH } = await importRoute();

      const request = createPatchRequest({ driverStatus: 'COMPLETED' }, 'CC-12345');
      const params = Promise.resolve({ order_number: 'CC-12345' });

      const response = await PATCH(request, { params });

      expect(response.status).toBe(200);
      expect(mockedRecordLifecycle).toHaveBeenCalledWith(
        expect.objectContaining({ partnerStatus: 'DELIVERED' }),
      );
    });
  });

  describe('Authorization', () => {
    it('should return 401 if user is not authenticated', async () => {
      mockedCreateClient.mockResolvedValue({
        auth: {
          getUser: jest.fn().mockResolvedValue({
            data: { user: null },
            error: new Error('Not authenticated'),
          }),
        },
        from: jest.fn(),
      } as any);

      const { PATCH } = await importRoute();

      const request = createPatchRequest({ driverStatus: 'EN_ROUTE_TO_CLIENT' });
      const params = Promise.resolve({ order_number: 'CAT-001' });

      const response = await PATCH(request, { params });

      expect(response.status).toBe(401);
    });

    it('should return 404 if order not found', async () => {
      (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
      (mockedPrisma.onDemand.findFirst as jest.Mock).mockResolvedValue(null);

      const { PATCH } = await importRoute();

      const request = createPatchRequest({ driverStatus: 'EN_ROUTE_TO_CLIENT' });
      const params = Promise.resolve({ order_number: 'NONEXISTENT' });

      const response = await PATCH(request, { params });

      expect(response.status).toBe(404);
    });
  });

  describe('Status-changing PATCH authorization (IDOR)', () => {
    // Helper to mock the supabase auth client for a given caller. `userId` is the
    // authenticated user; `type` is their profile.type (drives the privileged
    // check); the profiles select/eq/is/single chain mirrors how the route resolves
    // the caller's role (supabase.from('profiles').select('type').eq('id', user.id).is('deletedAt', null).single()).
    const mockCaller = (userId: string, type: string) => {
      mockedCreateClient.mockResolvedValue({
        auth: {
          getUser: jest.fn().mockResolvedValue({
            data: { user: { id: userId } },
            error: null,
          }),
        },
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnThis(),
          eq: jest.fn().mockReturnThis(),
          is: jest.fn().mockReturnThis(),
          single: jest.fn().mockResolvedValue({
            data: { type },
            error: null,
          }),
        }),
      } as any);
    };

    it('returns the missing-order 404 for a status-only PATCH from a driver not dispatched to the order', async () => {
      // Order is assigned to driver 'driver-456' via dispatch; the caller is a
      // different driver, who cannot read the order.
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_TO_CLIENT' });
      mockCaller('attacker-user-id', 'DRIVER');

      const { PATCH } = await importRoute();

      const request = createPatchRequest({ status: 'COMPLETED' });
      const params = Promise.resolve({ order_number: 'CAT-001' });

      const response = await PATCH(request, { params });

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ message: 'Order not found' });
      // The order must never be updated when authorization fails.
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
    });

    it('returns the missing-order 404 to a caller without a profile role who neither owns nor drives the order', async () => {
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_TO_CLIENT' });
      mockedCreateClient.mockResolvedValue({
        auth: {
          getUser: jest.fn().mockResolvedValue({
            data: { user: { id: 'no-role-user-id' } },
            error: null,
          }),
        },
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnThis(),
          eq: jest.fn().mockReturnThis(),
          is: jest.fn().mockReturnThis(),
          single: jest.fn().mockResolvedValue({
            data: null,
            error: { code: 'PGRST116', message: 'No rows' },
          }),
        }),
      } as any);

      const { PATCH } = await importRoute();

      const response = await PATCH(createPatchRequest({ status: 'COMPLETED' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ message: 'Order not found' });
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
    });

    it('answers a caller whose profile is soft-deleted the same as a caller without a profile', async () => {
      // The profiles chain behaves like the table: the soft-deleted ADMIN row is
      // returned unless the query filters on deletedAt, in which case no row matches.
      const mockProfilesTable = (userId: string) => {
        const filters: Array<[string, unknown]> = [];
        const chain = {
          select: jest.fn().mockReturnThis(),
          eq: jest.fn().mockReturnThis(),
          is: jest.fn((column: string, value: unknown) => {
            filters.push([column, value]);
            return chain;
          }),
          single: jest.fn(async () =>
            filters.some(([column, value]) => column === 'deletedAt' && value === null)
              ? { data: null, error: { code: 'PGRST116', message: 'No rows' } }
              : { data: { type: 'ADMIN', deletedAt: '2026-01-01T00:00:00Z' }, error: null }
          ),
        };
        mockedCreateClient.mockResolvedValue({
          auth: {
            getUser: jest.fn().mockResolvedValue({ data: { user: { id: userId } }, error: null }),
          },
          from: jest.fn().mockReturnValue(chain),
        } as any);
        return chain;
      };
      const mockNoProfile = (userId: string) => {
        mockedCreateClient.mockResolvedValue({
          auth: {
            getUser: jest.fn().mockResolvedValue({ data: { user: { id: userId } }, error: null }),
          },
          from: jest.fn().mockReturnValue({
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            is: jest.fn().mockReturnThis(),
            single: jest.fn().mockResolvedValue({
              data: null,
              error: { code: 'PGRST116', message: 'No rows' },
            }),
          }),
        } as any);
      };
      const { PATCH } = await importRoute();
      const patchAs = async () => {
        const response = await PATCH(createPatchRequest({ status: 'COMPLETED' }), {
          params: Promise.resolve({ order_number: 'CAT-001' }),
        });
        return { status: response.status, body: await response.json() };
      };

      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_TO_CLIENT' });
      mockNoProfile('no-profile-user-id');
      const withoutProfile = await patchAs();

      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_TO_CLIENT' });
      const profilesTable = mockProfilesTable('soft-deleted-user-id');
      const withSoftDeletedProfile = await patchAs();

      expect(profilesTable.is).toHaveBeenCalledWith('deletedAt', null);
      expect(withSoftDeletedProfile).toEqual(withoutProfile);
      expect(withSoftDeletedProfile).toEqual({ status: 404, body: { message: 'Order not found' } });
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
    });

    describe('when the caller profile lookup fails', () => {
      // A failed lookup (not "no row") must not be folded into the deny path,
      // and its 500 must not depend on whether the order exists.
      const mockProfileLookupError = () => {
        mockedCreateClient.mockResolvedValue({
          auth: {
            getUser: jest.fn().mockResolvedValue({
              data: { user: { id: 'admin-user-id' } },
              error: null,
            }),
          },
          from: jest.fn().mockReturnValue({
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            is: jest.fn().mockReturnThis(),
            single: jest.fn().mockResolvedValue({
              data: null,
              error: { code: '57014', message: 'canceling statement due to statement timeout' },
            }),
          }),
        } as any);
      };

      it('returns 500 for a missing order', async () => {
        (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
        (mockedPrisma.onDemand.findFirst as jest.Mock).mockResolvedValue(null);
        mockProfileLookupError();

        const { PATCH } = await importRoute();

        const response = await PATCH(createPatchRequest({ status: 'COMPLETED' }, 'NONEXISTENT'), {
          params: Promise.resolve({ order_number: 'NONEXISTENT' }),
        });

        expect(response.status).toBe(500);
      });

      it('returns 500 for an existing order and does not update it', async () => {
        setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_TO_CLIENT' });
        mockProfileLookupError();

        const { PATCH } = await importRoute();

        const response = await PATCH(createPatchRequest({ status: 'COMPLETED' }), {
          params: Promise.resolve({ order_number: 'CAT-001' }),
        });

        expect(response.status).toBe(500);
        expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
      });
    });

    it('returns 403 for a status-only PATCH from the order owner, who may read but is not the assigned driver', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_TO_CLIENT',
        userId: 'owner-user-id',
      });
      mockCaller('owner-user-id', 'CLIENT');

      const { PATCH } = await importRoute();

      const response = await PATCH(createPatchRequest({ status: 'COMPLETED' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(403);
      expect((await response.json()).message).toBe('You are not assigned to this delivery');
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
    });

    it('still allows the same status-only PATCH from a privileged (ADMIN) user', async () => {
      // Same body, same order — but an admin manages all orders, so the legit
      // completion path must keep working (proves the IDOR fix is not a blanket block).
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_TO_CLIENT' });
      mockCaller('some-admin-id', 'ADMIN');

      const { PATCH } = await importRoute();

      const request = createPatchRequest({ status: 'COMPLETED' });
      const params = Promise.resolve({ order_number: 'CAT-001' });

      const response = await PATCH(request, { params });

      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.orderNumber).toBe('CAT-001');
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
    });

    it('still allows the same status-only PATCH from the assigned driver', async () => {
      // The driver client sends { status: "COMPLETED" } on completion; the
      // assigned driver (dispatch.driver.id === caller user id) must be allowed.
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_TO_CLIENT' });
      mockCaller('driver-456', 'DRIVER');

      const { PATCH } = await importRoute();

      const request = createPatchRequest({ status: 'COMPLETED' });
      const params = Promise.resolve({ order_number: 'CAT-001' });

      const response = await PATCH(request, { params });

      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.orderNumber).toBe('CAT-001');
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
    });
  });

  describe('GET authorization', () => {
    // Cookie session: `getUser()` resolves the caller; withAuth reads the role
    // through the mocked getUserRole.
    const mockCaller = (userId: string, type: string | null) => {
      mockedCreateClient.mockResolvedValue({
        auth: {
          getUser: jest.fn().mockResolvedValue({
            data: { user: { id: userId } },
            error: null,
          }),
        },
      } as any);
      mockedGetUserRole.mockResolvedValue(type);
    };

    const getOrder = async (orderNumber = 'CAT-001', headers?: Record<string, string>) => {
      const { GET } = await importRoute();
      return GET(
        new NextRequest(`http://localhost:3000/api/orders/${orderNumber}`, { method: 'GET', headers }),
        { params: Promise.resolve({ order_number: orderNumber }) },
      );
    };

    // Owned by 'client-owner', assigned to 'driver-456' (createMockOrder dispatch).
    beforeEach(() => {
      setupMocks({ userId: 'client-owner' });
      (mockedPrisma.delivery.findFirst as jest.Mock).mockResolvedValue(null);
    });

    const expectHiddenOrder = async (response: Response) => {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ message: 'Order not found' });
      expect(mockedPrisma.delivery.findFirst).not.toHaveBeenCalled();
    };

    it('returns 404 without order data to a client who does not own the catering order', async () => {
      mockCaller('other-client', 'CLIENT');
      await expectHiddenOrder(await getOrder());
    });

    it('returns 404 without order data to a client who does not own the on-demand order', async () => {
      (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
      (mockedPrisma.onDemand.findFirst as jest.Mock).mockResolvedValue(
        createMockOrder({ orderNumber: 'OD-001', userId: 'client-owner' }),
      );
      mockCaller('other-client', 'CLIENT');
      await expectHiddenOrder(await getOrder('OD-001'));
    });

    it('returns 404 to a driver with no dispatch on the order', async () => {
      mockCaller('driver-999', 'DRIVER');
      await expectHiddenOrder(await getOrder());
    });

    it('returns 200 to the order owner', async () => {
      mockCaller('client-owner', 'CLIENT');
      const response = await getOrder();
      expect(response.status).toBe(200);
      expect((await response.json()).orderNumber).toBe('CAT-001');
    });

    it('returns 200 to the assigned driver', async () => {
      mockCaller('driver-456', 'DRIVER');
      const response = await getOrder();
      expect(response.status).toBe(200);
      expect((await response.json()).orderNumber).toBe('CAT-001');
    });

    it('returns 200 to the driver assigned to an on-demand order', async () => {
      (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
      (mockedPrisma.onDemand.findFirst as jest.Mock).mockResolvedValue(
        createMockOrder({ orderNumber: 'OD-001', userId: 'client-owner' }),
      );
      mockCaller('driver-456', 'DRIVER');
      const response = await getOrder('OD-001');
      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.orderNumber).toBe('OD-001');
      expect(data.order_type).toBe('on_demand');
    });

    it.each(['ADMIN', 'HELPDESK'])('returns 200 to %s staff', async (role) => {
      mockCaller('staff-user', role);
      const response = await getOrder();
      expect(response.status).toBe(200);
      expect((await response.json()).orderNumber).toBe('CAT-001');
    });

    it('returns 401 without a session', async () => {
      mockedCreateClient.mockResolvedValue({
        auth: {
          getUser: jest.fn().mockResolvedValue({ data: { user: null }, error: null }),
        },
        from: jest.fn(),
      } as any);
      const response = await getOrder();
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'Authentication required' });
      expect(mockedPrisma.cateringRequest.findFirst).not.toHaveBeenCalled();
    });

    it('returns 404 for an order that does not exist', async () => {
      (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
      (mockedPrisma.onDemand.findFirst as jest.Mock).mockResolvedValue(null);
      mockCaller('staff-user', 'ADMIN');
      const response = await getOrder('NONEXISTENT');
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ message: 'Order not found' });
    });

    it('returns 200 to the owner with only a Bearer token (no cookie session)', async () => {
      // Native wrapper apps send no cookie: a bare getUser() finds nothing and
      // only getUser(<token>) resolves.
      const getUser = jest.fn(async (token?: string) =>
        token === 'wrapper-token'
          ? { data: { user: { id: 'client-owner' } }, error: null }
          : { data: { user: null }, error: { message: 'Auth session missing!' } },
      );
      mockedCreateClient.mockResolvedValue({ auth: { getUser } } as any);
      mockedGetUserRole.mockResolvedValue('CLIENT');

      const response = await getOrder('CAT-001', { Authorization: 'Bearer wrapper-token' });

      expect(response.status).toBe(200);
      expect((await response.json()).orderNumber).toBe('CAT-001');
      expect(getUser).toHaveBeenCalledWith('wrapper-token');
    });

    it('returns 401 for a rejected Bearer token even when a cookie session exists', async () => {
      // withAuth reads the cookie only when no Authorization header is sent.
      const getUser = jest.fn(async (token?: string) =>
        token
          ? { data: { user: null }, error: { message: 'invalid JWT' } }
          : { data: { user: { id: 'client-owner' } }, error: null },
      );
      mockedCreateClient.mockResolvedValue({ auth: { getUser } } as any);
      mockedGetUserRole.mockResolvedValue('CLIENT');

      const response = await getOrder('CAT-001', { Authorization: 'Bearer expired-token' });

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'Authentication required' });
      expect(getUser).toHaveBeenCalledTimes(1);
      expect(getUser).toHaveBeenCalledWith('expired-token');
      expect(mockedPrisma.cateringRequest.findFirst).not.toHaveBeenCalled();
    });

    it('returns 403 before any order lookup when the caller has no role', async () => {
      // withAuth rejects an authenticated user whose profile role is missing.
      mockCaller('client-owner', null);
      const response = await getOrder();
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'User role not found' });
      expect(mockedPrisma.cateringRequest.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('Edge cases', () => {
    it('should handle order without assigned driver', async () => {
      setupMocks({ dispatches: [] });

      const { PATCH } = await importRoute();

      const request = createPatchRequest({ driverStatus: 'ASSIGNED' });
      const params = Promise.resolve({ order_number: 'CAT-001' });

      const response = await PATCH(request, { params });

      // API should still succeed
      expect(response.status).toBe(200);

      // Give time for async operations
      await new Promise((resolve) => setTimeout(resolve, 150));

      // Broadcast should not be sent without driver
      const deliveryStatusSends = channelSendCalls.filter(
        (call) => call.event === 'delivery:status:updated'
      );
      expect(deliveryStatusSends.length).toBe(0);
    });

    it('should return 400 when no update data provided', async () => {
      const { PATCH } = await importRoute();

      const request = createPatchRequest({});
      const params = Promise.resolve({ order_number: 'CAT-001' });

      const response = await PATCH(request, { params });

      expect(response.status).toBe(400);
    });
  });

  describe('Privileged driver-status repair (undo accidental start)', () => {
    const mockCaller = (userId: string, type: string) => {
      mockedCreateClient.mockResolvedValue({
        auth: {
          getUser: jest.fn().mockResolvedValue({
            data: { user: { id: userId } },
            error: null,
          }),
        },
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnThis(),
          eq: jest.fn().mockReturnThis(),
          is: jest.fn().mockReturnThis(),
          single: jest.fn().mockResolvedValue({
            data: { type },
            error: null,
          }),
        }),
      } as any);
    };

    it('lets HELPDESK move driverStatus backwards (PICKED_UP -> ASSIGNED) with the order status', async () => {
      // The Jul-3 walk: a driver accidentally started a delivery and nothing
      // could undo it — the forward-only graph 422'd even privileged callers.
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'PICKED_UP' });
      mockCaller('helpdesk-user', 'HELPDESK');

      const { PATCH } = await importRoute();
      const response = await PATCH(
        createPatchRequest({ driverStatus: 'ASSIGNED', status: 'ASSIGNED' }),
        { params: Promise.resolve({ order_number: 'CAT-001' }) },
      );

      expect(response.status).toBe(200);
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            driverStatus: 'ASSIGNED',
            status: 'ASSIGNED',
          }),
        }),
      );
    });

    it('still rejects a backward driverStatus move from the assigned driver (graph binds drivers)', async () => {
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'PICKED_UP' });
      mockCaller('driver-456', 'DRIVER');

      const { PATCH } = await importRoute();
      const response = await PATCH(
        createPatchRequest({ driverStatus: 'ASSIGNED' }),
        { params: Promise.resolve({ order_number: 'CAT-001' }) },
      );

      expect(response.status).toBe(422);
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
    });
  });

  describe('Pickup-signature enforcement on PICKED_UP', () => {
    // Same caller-mock shape as the IDOR block above: `userId` is the
    // authenticated user, `type` drives the privileged check.
    const mockCaller = (userId: string, type: string) => {
      mockedCreateClient.mockResolvedValue({
        auth: {
          getUser: jest.fn().mockResolvedValue({
            data: { user: { id: userId } },
            error: null,
          }),
        },
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnThis(),
          eq: jest.fn().mockReturnThis(),
          is: jest.fn().mockReturnThis(),
          single: jest.fn().mockResolvedValue({
            data: { type },
            error: null,
          }),
        }),
      } as any);
    };

    // The shift gate runs ahead of pickup confirmation: these fixtures model
    // a driver who is on shift so the confirmation rule is what gets exercised.
    beforeEach(() => {
      mockedResolveOpenShiftIdForUser.mockResolvedValue('shift-1');
    });

    it('rejects a driver PICKED_UP with 422 when neither a signature nor a receiver name exists', async () => {
      // The Jul-3 walk-test bug: the Live-Tracking tab advanced
      // ARRIVED_AT_VENDOR -> PICKED_UP without the signature sheet. The server
      // must be the backstop regardless of which client surface forgot the gate.
      // Since 2026-07-09 the gate accepts a receiver NAME or a signature.
      // The (separately mandatory) pickup photo is on file so this block
      // exercises the confirmation rule only.
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_AT_VENDOR',
        fileUploads: [{ category: 'pickup_photo' }],
      });
      mockCaller('driver-456', 'DRIVER');
      (mockedPrisma.fileUpload.findFirst as jest.Mock).mockResolvedValue(null);
      (mockedPrisma.delivery.findUnique as jest.Mock).mockResolvedValue(null);

      const { PATCH } = await importRoute();
      const response = await PATCH(createPatchRequest({ driverStatus: 'PICKED_UP' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(422);
      const data = await response.json();
      expect(data.code).toBe('PICKUP_CONFIRMATION_REQUIRED');
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
    });

    it('rejects a driver PICKED_UP when the recorded receiver name is whitespace-only', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_AT_VENDOR',
        fileUploads: [{ category: 'pickup_photo' }],
      });
      mockCaller('driver-456', 'DRIVER');
      (mockedPrisma.fileUpload.findFirst as jest.Mock).mockResolvedValue(null);
      (mockedPrisma.delivery.findUnique as jest.Mock).mockResolvedValue({
        pickupReceivedBy: '   ',
      });

      const { PATCH } = await importRoute();
      const response = await PATCH(createPatchRequest({ driverStatus: 'PICKED_UP' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(422);
      expect((await response.json()).code).toBe('PICKUP_CONFIRMATION_REQUIRED');
    });

    it('allows a driver PICKED_UP with a receiver name only (no signature upload)', async () => {
      // The pickup photo is a separate mandatory artifact (see the
      // 'Mandatory stage photos' block) — present here so only the
      // confirmation rule is exercised.
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_AT_VENDOR',
        fileUploads: [{ category: 'pickup_photo' }],
      });
      mockCaller('driver-456', 'DRIVER');
      (mockedPrisma.fileUpload.findFirst as jest.Mock).mockResolvedValue(null);
      (mockedPrisma.delivery.findUnique as jest.Mock).mockResolvedValue({
        pickupReceivedBy: 'Maria Lopez',
      });

      const { PATCH } = await importRoute();
      const response = await PATCH(createPatchRequest({ driverStatus: 'PICKED_UP' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(200);
      expect(mockedPrisma.delivery.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { orderNumber: 'CAT-001' },
          select: { pickupReceivedBy: true },
        }),
      );
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
    });

    it('allows a driver PICKED_UP once the pickup_signature upload exists', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_AT_VENDOR',
        fileUploads: [{ category: 'pickup_photo' }],
      });
      mockCaller('driver-456', 'DRIVER');
      (mockedPrisma.fileUpload.findFirst as jest.Mock).mockResolvedValue({ id: 'sig-1' });
      (mockedPrisma.delivery.findUnique as jest.Mock).mockResolvedValue(null);

      const { PATCH } = await importRoute();
      const response = await PATCH(createPatchRequest({ driverStatus: 'PICKED_UP' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(200);
      expect(mockedPrisma.fileUpload.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            category: 'pickup_signature',
            cateringRequestId: 'order-123',
          }),
        }),
      );
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
    });

    it('lets a privileged (HELPDESK) caller set PICKED_UP without a signature (data repair)', async () => {
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR' });
      mockCaller('helpdesk-user', 'HELPDESK');
      (mockedPrisma.fileUpload.findFirst as jest.Mock).mockResolvedValue(null);

      const { PATCH } = await importRoute();
      const response = await PATCH(createPatchRequest({ driverStatus: 'PICKED_UP' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(200);
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
    });
  });
  describe('Mandatory stage photos (Jun-1 / Jun-22 decision: photo at pickup + photo at completion)', () => {
    const mockCaller = (userId: string, type: string) => {
      mockedCreateClient.mockResolvedValue({
        auth: {
          getUser: jest.fn().mockResolvedValue({
            data: { user: { id: userId } },
            error: null,
          }),
        },
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnThis(),
          eq: jest.fn().mockReturnThis(),
          is: jest.fn().mockReturnThis(),
          single: jest.fn().mockResolvedValue({
            data: { type },
            error: null,
          }),
        }),
      } as any);
    };

    const patchStatus = async (driverStatus: string) => {
      const { PATCH } = await importRoute();
      return PATCH(createPatchRequest({ driverStatus }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });
    };

    beforeEach(() => {
      // On shift, so the photo rule is what gets exercised.
      mockedResolveOpenShiftIdForUser.mockResolvedValue('shift-1');
      // Pickup + recipient confirmations satisfied (names recorded) unless a
      // test says otherwise, so only the photo rule is exercised here.
      (mockedPrisma.fileUpload.findFirst as jest.Mock).mockResolvedValue(null);
      (mockedPrisma.delivery.findUnique as jest.Mock).mockResolvedValue({
        pickupReceivedBy: 'Maria Lopez',
        deliveryReceivedBy: 'Sam Carter',
        deliverySignatureUrl: null,
      });
    });

    it('rejects a driver PICKED_UP with 422 PICKUP_PHOTO_REQUIRED when no pickup photo is on file, even with the receiver name', async () => {
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR', fileUploads: [] });
      mockCaller('driver-456', 'DRIVER');

      const response = await patchStatus('PICKED_UP');

      expect(response.status).toBe(422);
      const body = await response.json();
      expect(body.error).toBe('PICKUP_PHOTO_REQUIRED');
      expect(body.code).toBe('PICKUP_PHOTO_REQUIRED');
      expect(body.message).toMatch(/photo of the order/i);
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
      expect(channelSendCalls).toHaveLength(0);
    });

    it('does not count a proof_of_delivery or pickup_signature upload as the pickup photo', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_AT_VENDOR',
        fileUploads: [{ category: 'proof_of_delivery' }, { category: 'pickup_signature' }],
      });
      mockCaller('driver-456', 'DRIVER');

      const response = await patchStatus('PICKED_UP');

      expect(response.status).toBe(422);
      expect((await response.json()).error).toBe('PICKUP_PHOTO_REQUIRED');
    });

    it('allows a driver PICKED_UP once a pickup_photo upload exists (case-insensitive category)', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_AT_VENDOR',
        fileUploads: [{ category: 'PICKUP_PHOTO' }],
      });
      mockCaller('driver-456', 'DRIVER');

      const response = await patchStatus('PICKED_UP');

      expect(response.status).toBe(200);
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
    });

    it('reports the missing photo before the missing pickup confirmation (the client opens the photo sheet first)', async () => {
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR', fileUploads: [] });
      mockCaller('driver-456', 'DRIVER');
      (mockedPrisma.delivery.findUnique as jest.Mock).mockResolvedValue(null);

      const response = await patchStatus('PICKED_UP');

      expect(response.status).toBe(422);
      expect((await response.json()).error).toBe('PICKUP_PHOTO_REQUIRED');
    });

    it('rejects a driver COMPLETED with 422 POD_REQUIRED when no proof_of_delivery photo is on file', async () => {
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_TO_CLIENT', fileUploads: [] });
      mockCaller('driver-456', 'DRIVER');

      const response = await patchStatus('COMPLETED');

      expect(response.status).toBe(422);
      const body = await response.json();
      expect(body.error).toBe('POD_REQUIRED');
      expect(body.code).toBe('POD_REQUIRED');
      expect(body.message).toMatch(/photo of the setup/i);
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
      expect(channelSendCalls).toHaveLength(0);
    });

    it('does not count the pickup photo as proof of delivery', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_TO_CLIENT',
        fileUploads: [{ category: 'pickup_photo' }],
      });
      mockCaller('driver-456', 'DRIVER');

      const response = await patchStatus('COMPLETED');

      expect(response.status).toBe(422);
      expect((await response.json()).error).toBe('POD_REQUIRED');
    });

    it('allows a driver COMPLETED once the proof_of_delivery upload exists', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_TO_CLIENT',
        fileUploads: [{ category: 'proof_of_delivery' }],
      });
      mockCaller('driver-456', 'DRIVER');

      const response = await patchStatus('COMPLETED');

      expect(response.status).toBe(200);
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
    });

    it('allows a driver COMPLETED with the full set of 3 proof_of_delivery photos (multi-photo POD)', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_TO_CLIENT',
        fileUploads: [
          { category: 'proof_of_delivery' },
          { category: 'proof_of_delivery' },
          { category: 'proof_of_delivery' },
        ],
      });
      mockCaller('driver-456', 'DRIVER');

      const response = await patchStatus('COMPLETED');

      expect(response.status).toBe(200);
    });

    it('does not re-check the photo when a driver re-affirms a status they already hold', async () => {
      setupMocks({ status: 'COMPLETED', driverStatus: 'COMPLETED', fileUploads: [] });
      mockCaller('driver-456', 'DRIVER');

      const response = await patchStatus('COMPLETED');

      expect(response.status).toBe(200);
    });

    it('lets a privileged (ADMIN) caller set COMPLETED without a photo (data repair)', async () => {
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_TO_CLIENT', fileUploads: [] });
      mockCaller('admin-user', 'ADMIN');

      const response = await patchStatus('COMPLETED');

      expect(response.status).toBe(200);
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
    });

    it('does not gate non-photo stages (EN_ROUTE_TO_CLIENT) on any upload', async () => {
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'PICKED_UP', fileUploads: [] });
      mockCaller('driver-456', 'DRIVER');

      const response = await patchStatus('EN_ROUTE_TO_CLIENT');

      expect(response.status).toBe(200);
    });
  });

  describe('Recipient confirmation at completion (Gary Jun-1/22: setup photo AND signature or recipient name)', () => {
    const mockCaller = (userId: string, type: string) => {
      mockedCreateClient.mockResolvedValue({
        auth: {
          getUser: jest.fn().mockResolvedValue({
            data: { user: { id: userId } },
            error: null,
          }),
        },
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnThis(),
          eq: jest.fn().mockReturnThis(),
          is: jest.fn().mockReturnThis(),
          single: jest.fn().mockResolvedValue({
            data: { type },
            error: null,
          }),
        }),
      } as any);
    };

    const complete = async () => {
      const { PATCH } = await importRoute();
      return PATCH(createPatchRequest({ driverStatus: 'COMPLETED' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });
    };

    const deliveryRow = (row: { deliveryReceivedBy?: string | null; deliverySignatureUrl?: string | null } | null) =>
      (mockedPrisma.delivery.findUnique as jest.Mock).mockResolvedValue(
        row ? { deliveryReceivedBy: null, deliverySignatureUrl: null, ...row } : null,
      );

    beforeEach(() => {
      mockedResolveOpenShiftIdForUser.mockResolvedValue('shift-1');
      deliveryRow(null);
    });

    it('rejects with 422 POD_REQUIRED when the photo is missing, even with a recipient name', async () => {
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_TO_CLIENT', fileUploads: [] });
      mockCaller('driver-456', 'DRIVER');
      deliveryRow({ deliveryReceivedBy: 'Sam Carter' });

      const response = await complete();

      expect(response.status).toBe(422);
      expect((await response.json()).error).toBe('POD_REQUIRED');
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
    });

    it('reports the missing photo first when both the photo and the recipient are missing', async () => {
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_TO_CLIENT', fileUploads: [] });
      mockCaller('driver-456', 'DRIVER');

      const response = await complete();

      expect(response.status).toBe(422);
      expect((await response.json()).error).toBe('POD_REQUIRED');
    });

    it('rejects with 422 RECIPIENT_REQUIRED when the photo is on file but there is no signature or name', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_TO_CLIENT',
        fileUploads: [{ category: 'proof_of_delivery' }],
      });
      mockCaller('driver-456', 'DRIVER');

      const response = await complete();

      expect(response.status).toBe(422);
      const body = await response.json();
      expect(body.error).toBe('RECIPIENT_REQUIRED');
      expect(body.code).toBe('RECIPIENT_REQUIRED');
      expect(body.message).toMatch(/signature|name/i);
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
      expect(channelSendCalls).toHaveLength(0);
    });

    it('treats a whitespace-only recipient name as missing', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_TO_CLIENT',
        fileUploads: [{ category: 'proof_of_delivery' }],
      });
      mockCaller('driver-456', 'DRIVER');
      deliveryRow({ deliveryReceivedBy: '   ' });

      const response = await complete();

      expect(response.status).toBe(422);
      expect((await response.json()).error).toBe('RECIPIENT_REQUIRED');
    });

    it('does not count the pickup signature or pickup receiver name as the recipient confirmation', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_TO_CLIENT',
        fileUploads: [{ category: 'proof_of_delivery' }, { category: 'pickup_signature' }],
      });
      mockCaller('driver-456', 'DRIVER');
      (mockedPrisma.delivery.findUnique as jest.Mock).mockResolvedValue({
        pickupReceivedBy: 'Maria Lopez',
        deliveryReceivedBy: null,
        deliverySignatureUrl: null,
      });

      const response = await complete();

      expect(response.status).toBe(422);
      expect((await response.json()).error).toBe('RECIPIENT_REQUIRED');
    });

    it('allows COMPLETED with the photo and the recipient name only (recipient refused to sign)', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_TO_CLIENT',
        fileUploads: [{ category: 'proof_of_delivery' }],
      });
      mockCaller('driver-456', 'DRIVER');
      deliveryRow({ deliveryReceivedBy: 'Sam Carter' });

      const response = await complete();

      expect(response.status).toBe(200);
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
      expect(mockedPrisma.delivery.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { orderNumber: 'CAT-001' },
          select: expect.objectContaining({ deliveryReceivedBy: true, deliverySignatureUrl: true }),
        }),
      );
    });

    it('allows COMPLETED with the photo and a delivery_signature upload only (no name)', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_TO_CLIENT',
        fileUploads: [{ category: 'proof_of_delivery' }, { category: 'DELIVERY_SIGNATURE' }],
      });
      mockCaller('driver-456', 'DRIVER');

      const response = await complete();

      expect(response.status).toBe(200);
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
    });

    it('allows COMPLETED with the photo and a mirrored delivery_signature_url only', async () => {
      setupMocks({
        status: 'IN_PROGRESS',
        driverStatus: 'ARRIVED_TO_CLIENT',
        fileUploads: [{ category: 'proof_of_delivery' }],
      });
      mockCaller('driver-456', 'DRIVER');
      deliveryRow({ deliverySignatureUrl: 'https://cdn.example.com/deliveries/sig.png' });

      const response = await complete();

      expect(response.status).toBe(200);
    });

    it.each(['ADMIN', 'HELPDESK'])(
      'lets a privileged (%s) caller set COMPLETED with no photo and no recipient (data repair)',
      async (role) => {
        setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_TO_CLIENT', fileUploads: [] });
        mockCaller('admin-user', role);

        const response = await complete();

        expect(response.status).toBe(200);
        expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
      },
    );
  });
  describe('Active-shift gate on driver movement statuses (2026-09-02 field bug)', () => {
    // Same caller-mock shape as the blocks above.
    const mockCaller = (userId: string, type: string) => {
      mockedCreateClient.mockResolvedValue({
        auth: {
          getUser: jest.fn().mockResolvedValue({
            data: { user: { id: userId } },
            error: null,
          }),
        },
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnThis(),
          eq: jest.fn().mockReturnThis(),
          is: jest.fn().mockReturnThis(),
          single: jest.fn().mockResolvedValue({
            data: { type },
            error: null,
          }),
        }),
      } as any);
    };

    beforeEach(() => {
      mockedResolveOpenShiftIdForUser.mockResolvedValue(null);
    });

    it('rejects a DRIVER entering a movement status with 422 SHIFT_REQUIRED when they have no active shift', async () => {
      setupMocks({ status: 'ASSIGNED', driverStatus: 'ASSIGNED' });
      mockCaller('driver-456', 'DRIVER');

      const { PATCH } = await importRoute();
      const response = await PATCH(createPatchRequest({ driverStatus: 'EN_ROUTE_TO_VENDOR' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(422);
      const body = await response.json();
      expect(body.error).toBe('SHIFT_REQUIRED');
      expect(body.message).toBe('Start your shift before working a delivery.');
      expect(mockedResolveOpenShiftIdForUser).toHaveBeenCalledWith('driver-456');
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
      expect(channelSendCalls).toHaveLength(0);
    });

    it('lets the assigned DRIVER advance once they have an active shift', async () => {
      setupMocks({ status: 'ASSIGNED', driverStatus: 'ASSIGNED' });
      mockCaller('driver-456', 'DRIVER');
      mockedResolveOpenShiftIdForUser.mockResolvedValue('shift-1');

      const { PATCH } = await importRoute();
      const response = await PATCH(createPatchRequest({ driverStatus: 'EN_ROUTE_TO_VENDOR' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(200);
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
    });

    it('lets the assigned DRIVER advance while their shift is PAUSED (on break, GPS still flowing)', async () => {
      setupMocks({ status: 'ASSIGNED', driverStatus: 'ASSIGNED' });
      mockCaller('driver-456', 'DRIVER');
      // The open-shift resolver returns the paused shift's id — same contract
      // as the client's isShiftActive, which is true for a paused shift.
      mockedResolveOpenShiftIdForUser.mockResolvedValue('shift-paused');

      const { PATCH } = await importRoute();
      const response = await PATCH(createPatchRequest({ driverStatus: 'EN_ROUTE_TO_VENDOR' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(200);
      expect(mockedResolveOpenShiftIdForUser).toHaveBeenCalledWith('driver-456');
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
    });

    it('never gates ADMIN repairs — privileged callers move driverStatus with no shift', async () => {
      setupMocks({ status: 'ASSIGNED', driverStatus: 'ASSIGNED' });
      mockCaller('admin-1', 'ADMIN');

      const { PATCH } = await importRoute();
      const response = await PATCH(createPatchRequest({ driverStatus: 'EN_ROUTE_TO_VENDOR' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(200);
      expect(mockedResolveOpenShiftIdForUser).not.toHaveBeenCalled();
    });

    it('does not gate a non-movement transition (acknowledging ASSIGNED) for a DRIVER with no shift', async () => {
      // Legacy row: driverStatus null but a dispatch exists — the route treats
      // it as ASSIGNED, and re-affirming ASSIGNED is not road work.
      setupMocks({ status: 'ASSIGNED', driverStatus: null });
      mockCaller('driver-456', 'DRIVER');

      const { PATCH } = await importRoute();
      const response = await PATCH(createPatchRequest({ driverStatus: 'ASSIGNED' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(200);
      expect(mockedResolveOpenShiftIdForUser).not.toHaveBeenCalled();
    });

    it('keeps the transition graph ahead of the gate — an illegal move is still the graph 422', async () => {
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'PICKED_UP' });
      mockCaller('driver-456', 'DRIVER');

      const { PATCH } = await importRoute();
      const response = await PATCH(createPatchRequest({ driverStatus: 'ASSIGNED' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(422);
      const body = await response.json();
      expect(body.error).toBeUndefined();
      expect(body.message).toMatch(/Cannot transition driverStatus/);
      expect(mockedResolveOpenShiftIdForUser).not.toHaveBeenCalled();
    });
  });

  describe('Driver status history (order_status_history)', () => {
    let historyCreate: jest.Mock;
    let events: string[];

    beforeEach(() => {
      events = [];
      mockedShouldRecordHistory.mockResolvedValue(true);
      historyCreate = jest.fn().mockImplementation(async () => {
        events.push('history-insert');
        return { id: 'h-1' };
      });
      (mockedPrisma as any).orderStatusHistory = { create: historyCreate };
      // Record when the status transaction commits (its callback resolves).
      (mockedPrisma.$transaction as jest.Mock).mockImplementation(async (fn: any) => {
        if (typeof fn !== 'function') return Promise.all(fn);
        const result = await fn(mockedPrisma);
        events.push('status-commit');
        return result;
      });
    });

    afterEach(() => {
      delete (mockedPrisma as any).orderStatusHistory;
      delete (mockedPrisma as any).apiPartner;
    });

    it('inserts the history row after the status transaction commits, with the right fields', async () => {
      setupMocks({ status: 'ASSIGNED', driverStatus: 'EN_ROUTE_TO_VENDOR' });
      (mockedPrisma.cateringRequest.update as jest.Mock).mockResolvedValue(
        createMockOrder({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR' }),
      );
      const { PATCH } = await importRoute();

      const response = await PATCH(createPatchRequest({ driverStatus: 'ARRIVED_AT_VENDOR' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(200);
      expect(mockedShouldRecordHistory).toHaveBeenCalledWith('catering', 'CAT-001');
      expect(events).toEqual(['status-commit', 'history-insert']);
      expect(historyCreate).toHaveBeenCalledTimes(1);
      expect(historyCreate).toHaveBeenCalledWith({
        data: {
          cateringRequestId: 'order-123',
          driverStatus: 'ARRIVED_AT_VENDOR',
          partnerStatus: 'IN_PROGRESS',
          changedBy: 'test-user-id',
          location: undefined,
          notes: 'driver:ARRIVED_AT_VENDOR',
        },
      });
    });

    it("records the dispatched driver's resolved position on the history row", async () => {
      mockedResolveLocation.mockResolvedValue({ lat: 37.7749, lng: -122.4194 });
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR' });
      (mockedPrisma.cateringRequest.update as jest.Mock).mockResolvedValue(
        createMockOrder({ status: 'IN_PROGRESS', driverStatus: 'PICKED_UP' }),
      );
      const { PATCH } = await importRoute();

      const response = await PATCH(
        createPatchRequest({ driverStatus: 'PICKED_UP', location: { lat: 37.1, lng: -122.1 } }),
        { params: Promise.resolve({ order_number: 'CAT-001' }) },
      );

      expect(response.status).toBe(200);
      // Resolved for the DISPATCHED driver (profile id), not the caller, with
      // the client point passed along only as the fallback.
      expect(mockedResolveLocation).toHaveBeenCalledWith({
        driverProfileId: 'driver-456',
        clientLocation: { lat: 37.1, lng: -122.1 },
      });
      expect(historyCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({ location: { lat: 37.7749, lng: -122.4194 } }),
      });
      // `location` is not an order field: it must never reach the order update.
      const updateArgs = (mockedPrisma.cateringRequest.update as jest.Mock).mock.calls[0][0];
      expect(updateArgs.data).not.toHaveProperty('location');
    });

    it('leaves location empty and still succeeds when no position is known', async () => {
      mockedResolveLocation.mockResolvedValue(null);
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR' });
      (mockedPrisma.cateringRequest.update as jest.Mock).mockResolvedValue(
        createMockOrder({ status: 'IN_PROGRESS', driverStatus: 'PICKED_UP' }),
      );
      const { PATCH } = await importRoute();

      const response = await PATCH(createPatchRequest({ driverStatus: 'PICKED_UP' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(200);
      expect(mockedResolveLocation).toHaveBeenCalledWith({
        driverProfileId: 'driver-456',
        clientLocation: null,
      });
      expect(historyCreate).toHaveBeenCalledTimes(1);
      expect(historyCreate.mock.calls[0][0].data.location).toBeUndefined();
    });

    it('passes the resolved position to the partner lifecycle history row', async () => {
      mockedResolveLocation.mockResolvedValue({ lat: 37.7749, lng: -122.4194 });
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR' });
      (mockedPrisma.cateringRequest.update as jest.Mock).mockResolvedValue(
        createMockOrder({ status: 'IN_PROGRESS', driverStatus: 'PICKED_UP' }),
      );
      const { PATCH } = await importRoute();

      await PATCH(createPatchRequest({ driverStatus: 'PICKED_UP' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });
      // runAfterResponse defers the lifecycle call; let it drain.
      await new Promise((r) => setTimeout(r, 0));

      expect(mockedRecordLifecycle).toHaveBeenCalledWith(
        expect.objectContaining({
          partnerStatus: 'PICKED_UP',
          historyLocation: { lat: 37.7749, lng: -122.4194 },
        }),
      );
    });

    it("sends the driver's resolved position as the ON_THE_WAY webhook location", async () => {
      mockedResolveLocation.mockResolvedValue({ lat: 37.7749, lng: -122.4194 });
      setupMocks({ orderNumber: 'CC-12345', status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR' });
      const { PATCH } = await importRoute();

      await PATCH(createPatchRequest({ driverStatus: 'EN_ROUTE_TO_CLIENT' }, 'CC-12345'), {
        params: Promise.resolve({ order_number: 'CC-12345' }),
      });
      await new Promise((r) => setTimeout(r, 0));

      expect(mockedRecordLifecycle).toHaveBeenCalledWith(
        expect.objectContaining({
          partnerStatus: 'ON_THE_WAY',
          location: { lat: 37.7749, lng: -122.4194 },
        }),
      );
    });

    it('omits the webhook location on ON_THE_WAY when no position is known', async () => {
      mockedResolveLocation.mockResolvedValue(null);
      setupMocks({ orderNumber: 'CC-12345', status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR' });
      const { PATCH } = await importRoute();

      await PATCH(createPatchRequest({ driverStatus: 'EN_ROUTE_TO_CLIENT' }, 'CC-12345'), {
        params: Promise.resolve({ order_number: 'CC-12345' }),
      });
      await new Promise((r) => setTimeout(r, 0));

      expect(mockedRecordLifecycle).toHaveBeenCalledTimes(1);
      expect(mockedRecordLifecycle.mock.calls[0]![0].location).toBeUndefined();
    });

    it('keeps the webhook location off non-ON_THE_WAY events', async () => {
      mockedResolveLocation.mockResolvedValue({ lat: 37.7749, lng: -122.4194 });
      setupMocks({ orderNumber: 'CC-12345', status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR' });
      const { PATCH } = await importRoute();

      await PATCH(createPatchRequest({ driverStatus: 'PICKED_UP' }, 'CC-12345'), {
        params: Promise.resolve({ order_number: 'CC-12345' }),
      });
      await new Promise((r) => setTimeout(r, 0));

      expect(mockedRecordLifecycle).toHaveBeenCalledTimes(1);
      expect(mockedRecordLifecycle.mock.calls[0]![0].location).toBeUndefined();
    });

    const mockHistoryCaller = (userId: string, type: string) => {
      mockedCreateClient.mockResolvedValue({
        auth: {
          getUser: jest.fn().mockResolvedValue({ data: { user: { id: userId } }, error: null }),
        },
        from: jest.fn().mockReturnValue({
          select: jest.fn().mockReturnThis(),
          eq: jest.fn().mockReturnThis(),
          is: jest.fn().mockReturnThis(),
          single: jest.fn().mockResolvedValue({ data: { type }, error: null }),
        }),
      } as any);
    };
    const twoDispatches = [
      // Deliberately newest LAST: the include has no orderBy.
      {
        id: 'dispatch-old',
        createdAt: new Date('2026-11-01T10:00:00Z'),
        driver: { id: 'driver-old', name: 'Old', email: 'o@x.com', contactNumber: '1' },
      },
      {
        id: 'dispatch-new',
        createdAt: new Date('2026-11-02T10:00:00Z'),
        driver: { id: 'driver-456', name: 'New', email: 'n@x.com', contactNumber: '2' },
      },
    ];

    it('a non-privileged caller: the position is looked up for the verified caller, not dispatches[0]', async () => {
      mockedResolveOpenShiftIdForUser.mockResolvedValue('shift-1');
      setupMocks({ status: 'ASSIGNED', driverStatus: 'ASSIGNED', dispatches: twoDispatches });
      mockHistoryCaller('driver-456', 'DRIVER');
      (mockedPrisma.cateringRequest.update as jest.Mock).mockResolvedValue(
        createMockOrder({ status: 'IN_PROGRESS', driverStatus: 'EN_ROUTE_TO_VENDOR' }),
      );
      const { PATCH } = await importRoute();

      const response = await PATCH(createPatchRequest({ driverStatus: 'EN_ROUTE_TO_VENDOR' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(200);
      expect(mockedResolveLocation).toHaveBeenCalledTimes(1);
      expect(mockedResolveLocation.mock.calls[0]![0].driverProfileId).toBe('driver-456');
    });

    it("staff: the newest dispatch's driver, whatever the row order", async () => {
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR', dispatches: twoDispatches });
      (mockedPrisma.cateringRequest.update as jest.Mock).mockResolvedValue(
        createMockOrder({ status: 'IN_PROGRESS', driverStatus: 'PICKED_UP' }),
      );
      const { PATCH } = await importRoute();

      await PATCH(createPatchRequest({ driverStatus: 'PICKED_UP' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(mockedResolveLocation.mock.calls[0]![0].driverProfileId).toBe('driver-456');
    });

    it('skips the lookup when no history row and no partner lifecycle event will be written', async () => {
      // A partner order (no internal row) moving to a status with no partner
      // lifecycle mapping: nothing would carry the position.
      mockedShouldRecordHistory.mockResolvedValue(false);
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'EN_ROUTE_TO_VENDOR' });
      (mockedPrisma.cateringRequest.update as jest.Mock).mockResolvedValue(
        createMockOrder({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR' }),
      );
      const { PATCH } = await importRoute();

      const response = await PATCH(createPatchRequest({ driverStatus: 'ARRIVED_AT_VENDOR' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(200);
      expect(mockedResolveLocation).not.toHaveBeenCalled();
    });

    it('still looks up the position for a partner lifecycle event without an internal row', async () => {
      mockedShouldRecordHistory.mockResolvedValue(false);
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR' });
      (mockedPrisma.cateringRequest.update as jest.Mock).mockResolvedValue(
        createMockOrder({ status: 'IN_PROGRESS', driverStatus: 'PICKED_UP' }),
      );
      const { PATCH } = await importRoute();

      await PATCH(createPatchRequest({ driverStatus: 'PICKED_UP' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(mockedResolveLocation).toHaveBeenCalledTimes(1);
    });

    it('logs an insert failure and still returns 200 with the updated order', async () => {
      historyCreate.mockRejectedValue(new Error('insert failed'));
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'ARRIVED_AT_VENDOR' });
      (mockedPrisma.cateringRequest.update as jest.Mock).mockResolvedValue(
        createMockOrder({ status: 'IN_PROGRESS', driverStatus: 'PICKED_UP' }),
      );
      const { PATCH } = await importRoute();

      const response = await PATCH(createPatchRequest({ driverStatus: 'PICKED_UP' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.orderNumber).toBe('CAT-001');
      expect(body.driverStatus).toBe('PICKED_UP');
      expect(historyCreate).toHaveBeenCalledTimes(1);
      expect(jest.mocked(realtimeLogger.error)).toHaveBeenCalledWith(
        expect.stringContaining('failed to record driver transition'),
        expect.anything(),
      );
    });

    it('does not insert when driverStatus is unchanged or absent', async () => {
      setupMocks({ status: 'IN_PROGRESS', driverStatus: 'PICKED_UP' });
      const { PATCH } = await importRoute();

      await PATCH(createPatchRequest({ driverStatus: 'PICKED_UP' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });
      await PATCH(createPatchRequest({ status: 'IN_PROGRESS' }), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(mockedRecordHistory).not.toHaveBeenCalled();
      expect(historyCreate).not.toHaveBeenCalled();
    });

    it('skips the row for a CaterValley (CV-) order via real partner detection', async () => {
      const actual = jest.requireActual('@/lib/services/order-status-history');
      mockedShouldRecordHistory.mockImplementation(actual.shouldRecordDriverHistory);
      (mockedPrisma as any).apiPartner = {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'p-cv',
            slug: 'catervalley',
            displayName: 'CaterValley',
            orderPrefix: 'CV-',
            webhookUrl: null,
            webhookSecret: null,
            rateLimitPerMin: 60,
            isActive: true,
          },
        ]),
      };
      setupMocks({ orderNumber: 'CV-12345', status: 'ACTIVE', driverStatus: 'ASSIGNED' });
      const { PATCH } = await importRoute();

      const response = await PATCH(
        createPatchRequest({ driverStatus: 'EN_ROUTE_TO_VENDOR' }, 'CV-12345'),
        { params: Promise.resolve({ order_number: 'CV-12345' }) },
      );

      expect(response.status).toBe(200);
      expect((mockedPrisma as any).apiPartner.findMany).toHaveBeenCalled();
      expect(mockedRecordHistory).not.toHaveBeenCalled();
      expect(historyCreate).not.toHaveBeenCalled();
    });
  });

  // #517 requires at least one of headcount / orderTotal when a catering order
  // is created; an edit must not be able to restore the forbidden state.
  describe('Catering edit keeps at least one of headcount / orderTotal', () => {
    const PAIR_MESSAGE = 'Provide at least one: Headcount or Order Total.';
    const params = () => Promise.resolve({ order_number: 'CAT-001' });

    it('rejects clearing both headcount and orderTotal in one PATCH', async () => {
      setupMocks({ headcount: 50, orderTotal: 250 });
      const { PATCH } = await importRoute();

      const response = await PATCH(
        createPatchRequest({ headcount: null, orderTotal: null }),
        { params: params() },
      );

      expect(response.status).toBe(400);
      expect((await response.json()).message).toBe(PAIR_MESSAGE);
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
    });

    it('rejects clearing headcount when the saved order has no orderTotal', async () => {
      setupMocks({ headcount: 50, orderTotal: null });
      const { PATCH } = await importRoute();

      const response = await PATCH(createPatchRequest({ headcount: null }), { params: params() });

      expect(response.status).toBe(400);
      expect((await response.json()).message).toBe(PAIR_MESSAGE);
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
    });

    it('treats a saved $0.00 orderTotal (the column default) as missing', async () => {
      setupMocks({ headcount: 50, orderTotal: 0 });
      const { PATCH } = await importRoute();

      const response = await PATCH(createPatchRequest({ headcount: null }), { params: params() });

      expect(response.status).toBe(400);
      expect((await response.json()).message).toBe(PAIR_MESSAGE);
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
    });

    it('rejects an orderTotal of 0, matching the create-time rule', async () => {
      setupMocks({ headcount: 50, orderTotal: 250 });
      const { PATCH } = await importRoute();

      const response = await PATCH(createPatchRequest({ orderTotal: 0 }), { params: params() });

      expect(response.status).toBe(400);
      expect(mockedPrisma.cateringRequest.update).not.toHaveBeenCalled();
    });

    it('allows clearing headcount while the order keeps an orderTotal', async () => {
      setupMocks({ headcount: 50, orderTotal: 250 });
      const { PATCH } = await importRoute();

      const response = await PATCH(createPatchRequest({ headcount: null }), { params: params() });

      expect(response.status).toBe(200);
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
    });

    it('does not block unrelated edits on a legacy order that already lacks both', async () => {
      // Pre-#517 rows can hold headcount NULL + orderTotal 0.00. Editing notes on
      // them must keep working; the rule only guards the pair when it changes.
      setupMocks({ headcount: null, orderTotal: 0 });
      const { PATCH } = await importRoute();

      const response = await PATCH(
        createPatchRequest({ specialNotes: 'Gate code 4411' }),
        { params: params() },
      );

      expect(response.status).toBe(200);
      expect(mockedPrisma.cateringRequest.update).toHaveBeenCalled();
    });
  });
});
