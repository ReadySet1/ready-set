// src/__tests__/api/orders/order-driver-location.test.ts

import { GET } from '@/app/api/orders/[order_number]/driver-location/route';
import { prisma } from '@/utils/prismaDB';
import { createClient } from '@/utils/supabase/server';
import { getUserRole } from '@/lib/auth';
import { UserType } from '@/types/prisma';
import {
  createGetRequest,
  expectSuccessResponse,
  expectUnauthorized,
} from '@/__tests__/helpers/api-test-helpers';

jest.mock('@/utils/prismaDB', () => ({
  prisma: {
    cateringRequest: { findFirst: jest.fn() },
    onDemand: { findFirst: jest.fn() },
    $queryRawUnsafe: jest.fn(),
  },
}));

jest.mock('@/utils/supabase/server', () => ({
  createClient: jest.fn(),
}));

// The route authenticates through the real `withAuth()` middleware; only the
// role lookup is mocked.
jest.mock('@/lib/auth', () => ({ getUserRole: jest.fn() }));

const mockGetUser = jest.fn();
const mockGetUserRole = getUserRole as jest.Mock;
const mockCateringFindFirst = prisma.cateringRequest.findFirst as jest.Mock;
const mockOnDemandFindFirst = prisma.onDemand.findFirst as jest.Mock;
const mockQueryRaw = prisma.$queryRawUnsafe as jest.Mock;

/** The body of a missing order; callers who cannot read an order get the same. */
const ORDER_NOT_FOUND = { error: 'Order not found or access denied' };

const LOCATION_ROW = {
  lat: 37.77,
  lng: -122.42,
  accuracy: 5,
  speed: 10,
  heading: 90,
  is_on_duty: true,
  last_location_update: new Date('2024-01-20T14:00:00Z'),
};

function signIn(id: string, role: string) {
  mockGetUser.mockResolvedValue({ data: { user: { id } }, error: null });
  mockGetUserRole.mockResolvedValue(role);
}

function signedOut() {
  mockGetUser.mockResolvedValue({
    data: { user: null },
    error: { message: 'Auth session missing!' },
  });
  mockGetUserRole.mockResolvedValue(null);
}

/** Dispatch driver ids are listed newest first, as the route loads them. */
function cateringOrder(userId: string, driverIds: (string | null)[]) {
  return {
    id: 'order-1',
    orderNumber: 'CATER-001',
    userId,
    dispatches: driverIds.map((driverId) => ({ driverId })),
  };
}

function callRoute(orderNumber = 'CATER-001') {
  const request = createGetRequest(
    `http://localhost:3000/api/orders/${orderNumber}/driver-location`,
  );
  return GET(request, { params: Promise.resolve({ order_number: orderNumber }) });
}

describe('GET /api/orders/[order_number]/driver-location', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    (createClient as jest.Mock).mockResolvedValue({ auth: { getUser: mockGetUser } });
    mockQueryRaw.mockResolvedValue([LOCATION_ROW]);
  });

  describe('callers who may read the order', () => {
    it('returns the location to an ADMIN', async () => {
      signIn('admin-1', UserType.ADMIN);
      mockCateringFindFirst.mockResolvedValue(cateringOrder('client-9', ['driver-1']));

      const data = await expectSuccessResponse(await callRoute(), 200);

      expect(data.driverLocation).toMatchObject({ lat: 37.77, lng: -122.42, isOnDuty: true });
    });

    it('returns the location to the order owner', async () => {
      signIn('client-1', UserType.CLIENT);
      mockCateringFindFirst.mockResolvedValue(cateringOrder('client-1', ['driver-1']));

      const data = await expectSuccessResponse(await callRoute(), 200);

      expect(data.driverLocation).toMatchObject({ lat: 37.77 });
    });

    it('returns the location to the driver on the latest dispatch', async () => {
      signIn('driver-1', UserType.DRIVER);
      mockCateringFindFirst.mockResolvedValue(cateringOrder('client-9', ['driver-1']));

      const data = await expectSuccessResponse(await callRoute(), 200);

      expect(data.driverLocation).toMatchObject({ lat: 37.77 });
      expect(mockQueryRaw).toHaveBeenCalledWith(expect.any(String), 'driver-1');
    });

    it('returns the location of an on-demand order to its owner', async () => {
      signIn('client-1', UserType.CLIENT);
      mockCateringFindFirst.mockResolvedValue(null);
      mockOnDemandFindFirst.mockResolvedValue({
        ...cateringOrder('client-1', ['driver-1']),
        orderNumber: 'OD-002',
      });

      const data = await expectSuccessResponse(await callRoute('OD-002'), 200);

      expect(data.driverLocation).toMatchObject({ lat: 37.77 });
    });
  });

  describe('callers who may not read the order', () => {
    const expectSameAsMissingOrder = async (response: Response) => {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual(ORDER_NOT_FOUND);
      expect(mockQueryRaw).not.toHaveBeenCalled();
    };

    it('returns the missing-order 404 to a client who does not own the order', async () => {
      signIn('client-1', UserType.CLIENT);
      mockCateringFindFirst.mockResolvedValue(cateringOrder('client-9', ['driver-1']));

      await expectSameAsMissingOrder(await callRoute());
    });

    it('returns the missing-order 404 to a driver with no dispatch on the order', async () => {
      signIn('driver-2', UserType.DRIVER);
      mockCateringFindFirst.mockResolvedValue(cateringOrder('client-9', ['driver-1']));

      await expectSameAsMissingOrder(await callRoute());
    });

    it('returns the missing-order 404 to a driver on an earlier dispatch', async () => {
      signIn('driver-old', UserType.DRIVER);
      mockCateringFindFirst.mockResolvedValue(
        cateringOrder('client-9', ['driver-new', 'driver-old']),
      );

      await expectSameAsMissingOrder(await callRoute());
    });

    it('returns the missing-order 404 when the order does not exist', async () => {
      signIn('admin-1', UserType.ADMIN);
      mockCateringFindFirst.mockResolvedValue(null);
      mockOnDemandFindFirst.mockResolvedValue(null);

      await expectSameAsMissingOrder(await callRoute('MISSING-1'));
    });

    it('returns 401 without a session and does not look up the order', async () => {
      signedOut();

      await expectUnauthorized(await callRoute());

      expect(mockCateringFindFirst).not.toHaveBeenCalled();
      expect(mockOnDemandFindFirst).not.toHaveBeenCalled();
    });
  });

  describe('latest dispatch without a driver', () => {
    const orderWithUnassignedLatest = () =>
      cateringOrder('client-1', [null, 'driver-old']);

    it.each([
      ['the order owner', 'client-1', UserType.CLIENT],
      ['an ADMIN', 'admin-1', UserType.ADMIN],
    ])('tells %s no driver is assigned', async (_label, id, role) => {
      signIn(id, role);
      mockCateringFindFirst.mockResolvedValue(orderWithUnassignedLatest());

      const data = await expectSuccessResponse(await callRoute(), 200);

      expect(data.driverLocation).toBeNull();
      expect(data.message).toBe('No driver assigned to this order');
      expect(mockQueryRaw).not.toHaveBeenCalled();
    });

    it('returns the missing-order 404 to a driver on an earlier dispatch', async () => {
      signIn('driver-old', UserType.DRIVER);
      mockCateringFindFirst.mockResolvedValue(orderWithUnassignedLatest());

      const response = await callRoute();

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual(ORDER_NOT_FOUND);
      expect(mockQueryRaw).not.toHaveBeenCalled();
    });
  });

  describe('location lookup', () => {
    beforeEach(() => {
      signIn('admin-1', UserType.ADMIN);
      mockCateringFindFirst.mockResolvedValue(cateringOrder('client-9', ['driver-1']));
    });

    it('falls back to the user_id lookup when no driver matches by profile_id', async () => {
      mockQueryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([LOCATION_ROW]);

      const data = await expectSuccessResponse(await callRoute(), 200);

      expect(data.driverLocation).toMatchObject({ lat: 37.77, lng: -122.42 });
      expect(mockQueryRaw).toHaveBeenCalledTimes(2);
      expect(mockQueryRaw).toHaveBeenNthCalledWith(1, expect.any(String), 'driver-1');
      expect(mockQueryRaw).toHaveBeenNthCalledWith(2, expect.any(String), 'driver-1');
    });

    it('returns a null location when neither lookup finds the driver', async () => {
      mockQueryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

      const data = await expectSuccessResponse(await callRoute(), 200);

      expect(data.driverLocation).toBeNull();
    });
  });

  describe('order lookup', () => {
    it('excludes deleted orders and loads only the latest dispatch', async () => {
      signIn('admin-1', UserType.ADMIN);
      mockCateringFindFirst.mockResolvedValue(null);
      mockOnDemandFindFirst.mockResolvedValue(null);

      await callRoute();

      for (const findFirst of [mockCateringFindFirst, mockOnDemandFindFirst]) {
        expect(findFirst).toHaveBeenCalledTimes(1);
        const [args] = findFirst.mock.calls[0];
        expect(args.where).toMatchObject({ orderNumber: 'CATER-001', deletedAt: null });
        expect(args.select.dispatches.orderBy).toEqual({ createdAt: 'desc' });
        expect(args.select.dispatches.take).toBe(1);
      }
    });
  });
});
