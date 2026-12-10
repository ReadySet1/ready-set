import { Prisma } from '@prisma/client';
// src/__tests__/api/cater-valley/orders-update.test.ts

import { POST } from '@/app/api/cater-valley/orders/update/route';
import { prisma } from '@/lib/db/prisma';
import { syncPartnerManifest } from '@/lib/services/partner-manifest';
import * as pricingService from '@/lib/services/pricingService';
import * as pricingHelper from '@/app/api/cater-valley/_lib/pricing-helper';
import { expectSuccessResponse, expectErrorResponse } from '@/__tests__/helpers/api-test-helpers';

// Mock dependencies. `$transaction` invokes the callback with the same
// mock client so `tx.foo.bar()` calls inside the route hit the same
// jest.fn instances as bare `prisma.foo.bar()` calls.
jest.mock('@/lib/db/prisma', () => {
  const mockPrisma: any = {
    address: { findFirst: jest.fn(), create: jest.fn() },
    cateringRequest: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  };
  mockPrisma.$transaction = jest.fn((callback: (tx: any) => unknown) => callback(mockPrisma));
  return { prisma: mockPrisma };
});

jest.mock('@/lib/services/pricingService', () => ({
  calculatePickupTime: jest.fn(),
  isDeliveryTimeAvailable: jest.fn(),
}));

jest.mock('@/app/api/cater-valley/_lib/pricing-helper', () => ({
  calculateCaterValleyPricing: jest.fn(),
}));

jest.mock('@/lib/services/partner-manifest', () => ({
  syncPartnerManifest: jest.fn(async () => ({ status: 'stored', fileId: 'file-1' })),
}));

jest.mock('@/lib/utils/timezone', () => ({
  localTimeToUtc: jest.fn((date: string, time: string) => `${date}T${time}:00Z`),
}));

jest.mock('@/lib/services/partner-registry', () => ({
  authenticatePartner: jest.fn(async (req: Request) => {
    const slug = req.headers.get('partner');
    const apiKey = req.headers.get('x-api-key');
    if (!slug) return { ok: false, reason: 'missing_partner_header' };
    if (!apiKey) return { ok: false, reason: 'missing_api_key' };
    if (slug === 'catervalley' && apiKey === 'test-api-key') {
      return {
        ok: true,
        partner: {
          id: 'partner-cv-id',
          slug: 'catervalley',
          displayName: 'CaterValley',
          orderPrefix: 'CV-',
          webhookUrl: null,
          webhookSecret: null,
          rateLimitPerMin: 100,
          isActive: true,
        },
      };
    }
    return { ok: false, reason: 'invalid_key' };
  }),
  getPartnerBySlug: jest.fn(),
  computeApiKeyHash: jest.fn((k: string) => `hash:${k}`),
  _resetPartnerCacheForTests: jest.fn(),
}));

describe('POST /api/cater-valley/orders/update - Update Order', () => {
  const validUpdateData = {
    id: '123e4567-e89b-12d3-a456-426614174000',
    orderCode: 'TEST-001',
    deliveryDate: '2025-10-25',
    deliveryTime: '14:00',
    totalItem: 60,
    priceTotal: 850.00,
    pickupLocation: {
      name: 'Test Restaurant',
      address: '123 Pickup St',
      city: 'San Francisco',
      state: 'CA',
    },
    dropOffLocation: {
      name: 'Test Office',
      address: '456 Delivery Ave',
      city: 'San Francisco',
      state: 'CA',
      recipient: { name: 'John Doe', phone: '415-555-0200' },
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.CATERVALLEY_API_KEY = 'test-api-key';

    (pricingService.isDeliveryTimeAvailable as jest.Mock).mockReturnValue(true);
    (pricingService.calculatePickupTime as jest.Mock).mockReturnValue('2025-10-25T13:15:00Z');

    // Mock the new pricing helper (replaces calculateDeliveryPrice)
    (pricingHelper.calculateCaterValleyPricing as jest.Mock).mockResolvedValue({
      distance: 5.2,
      usedFallbackDistance: false,
      numberOfBridges: 0,
      pricingResult: {
        deliveryFee: 75.00,
        deliveryCost: 75.00,
        totalMileagePay: 0,
        dailyDriveDiscount: 0,
        bridgeToll: 0,
      },
    });

    (prisma.address.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.address.create as jest.Mock)
      .mockResolvedValueOnce({ id: 'pickup-addr-1' })
      .mockResolvedValueOnce({ id: 'delivery-addr-1' });

    (prisma.cateringRequest.findUnique as jest.Mock).mockResolvedValue({
      id: validUpdateData.id,
      orderNumber: 'CV-TEST-001',
      status: 'ACTIVE',
      user: { email: 'system@catervalley.com' },
      pickupAddress: {},
      deliveryAddress: {},
    });

    (prisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.cateringRequest.update as jest.Mock).mockResolvedValue({
      id: validUpdateData.id,
      orderNumber: 'CV-TEST-001',
      pickupAddress: {},
      deliveryAddress: {},
      user: {},
    });
  });

  afterEach(() => {
    delete process.env.CATERVALLEY_API_KEY;
  });

  describe('✅ Successful Update', () => {
    it('should update order successfully', async () => {
      const request = new Request('http://localhost:3000/api/cater-valley/orders/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': 'test-api-key',
          'partner': 'catervalley',
        },
        body: JSON.stringify(validUpdateData),
      });

      const response = await POST(request);
      const data = await expectSuccessResponse(response, 200);

      expect(data.status).toBe('SUCCESS');
      expect(data.id).toBe(validUpdateData.id);
      expect(data.deliveryPrice).toBe(75.00);
      expect(data.totalPrice).toBe(925.00);
    });

    it('should recalculate pricing on update', async () => {
      const request = new Request('http://localhost:3000/api/cater-valley/orders/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': 'test-api-key',
          'partner': 'catervalley',
        },
        body: JSON.stringify(validUpdateData),
      });

      await POST(request);

      expect(pricingHelper.calculateCaterValleyPricing).toHaveBeenCalledWith({
        orderCode: 'TEST-001',
        pickupLocation: validUpdateData.pickupLocation,
        dropOffLocation: validUpdateData.dropOffLocation,
        totalItem: 60,
        priceTotal: 850.00,
        feature: 'catervalley_webhook_update',
      });
    });
  });

  describe('🔐 Authentication', () => {
    it('should reject without proper authentication', async () => {
      const request = new Request('http://localhost:3000/api/cater-valley/orders/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validUpdateData),
      });

      const response = await POST(request);
      await expectErrorResponse(response, 401, /Unauthorized/i);
    });
  });

  describe('❌ Validation Errors', () => {
    it('should reject invalid UUID', async () => {
      const request = new Request('http://localhost:3000/api/cater-valley/orders/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': 'test-api-key',
          'partner': 'catervalley',
        },
        body: JSON.stringify({ ...validUpdateData, id: 'not-a-uuid' }),
      });

      const response = await POST(request);
      await expectErrorResponse(response, 400, /Validation failed/i);
    });

    it('should reject missing fields', async () => {
      const invalidData = { ...validUpdateData };
      delete (invalidData as any).orderCode;

      const request = new Request('http://localhost:3000/api/cater-valley/orders/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': 'test-api-key',
          'partner': 'catervalley',
        },
        body: JSON.stringify(invalidData),
      });

      const response = await POST(request);
      await expectErrorResponse(response, 400, /Validation failed/i);
    });
  });

  describe('❌ Business Logic Errors', () => {
    it('should reject non-existent order', async () => {
      (prisma.cateringRequest.findUnique as jest.Mock).mockResolvedValue(null);

      const request = new Request('http://localhost:3000/api/cater-valley/orders/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': 'test-api-key',
          'partner': 'catervalley',
        },
        body: JSON.stringify(validUpdateData),
      });

      const response = await POST(request);
      await expectErrorResponse(response, 404, /Order not found/i);
    });

    it('should reject non-CaterValley orders', async () => {
      (prisma.cateringRequest.findUnique as jest.Mock).mockResolvedValue({
        id: validUpdateData.id,
        orderNumber: 'REG-001',
        status: 'ACTIVE',
        user: { email: 'regular@user.com' },
      });

      const request = new Request('http://localhost:3000/api/cater-valley/orders/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': 'test-api-key',
          'partner': 'catervalley',
        },
        body: JSON.stringify(validUpdateData),
      });

      const response = await POST(request);
      await expectErrorResponse(response, 403, /cannot be updated via the partner API/i);
    });

    it('should reject orders in non-updatable status', async () => {
      (prisma.cateringRequest.findUnique as jest.Mock).mockResolvedValue({
        id: validUpdateData.id,
        orderNumber: 'CV-TEST-001',
        status: 'COMPLETED',
        user: { email: 'system@catervalley.com' },
      });

      const request = new Request('http://localhost:3000/api/cater-valley/orders/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': 'test-api-key',
          'partner': 'catervalley',
        },
        body: JSON.stringify(validUpdateData),
      });

      const response = await POST(request);
      await expectErrorResponse(response, 422, /cannot be updated in current status/i);
    });

    /**
     * Serve the order with only the history rows the route's include asks
     * for, the way the database would (where + take).
     */
    const orderWithHistory = (
      rows: Array<{ id: string; partnerStatus: string }>,
      status = 'ACTIVE',
    ) => {
      (prisma.cateringRequest.findUnique as jest.Mock).mockImplementation(async (args: any) => {
        const probe = args?.include?.statusHistory;
        const wanted = probe?.where?.partnerStatus;
        const matching = rows.filter((r) => !wanted || r.partnerStatus === wanted);
        return {
          id: validUpdateData.id,
          orderNumber: 'CV-TEST-001',
          status,
          user: { email: 'system@catervalley.com' },
          pickupAddress: {},
          deliveryAddress: {},
          statusHistory: probe ? matching.slice(0, probe.take ?? matching.length) : undefined,
        };
      });
    };
    const updateRequest = () =>
      new Request('http://localhost:3000/api/cater-valley/orders/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': 'test-api-key',
          'partner': 'catervalley',
        },
        body: JSON.stringify(validUpdateData),
      });

    it('still updates a draft that ops assigned a driver to before the partner confirmed', async () => {
      // assignDriver moves the draft to ASSIGNED and writes an ASSIGNED
      // history row; the partner has not confirmed yet.
      orderWithHistory([{ id: 'hist-a', partnerStatus: 'ASSIGNED' }], 'ASSIGNED');

      const response = await POST(updateRequest());

      expect(response.status).toBe(200);
      expect(prisma.cateringRequest.update).toHaveBeenCalled();
    });

    it('rejects an assigned order the partner already confirmed', async () => {
      orderWithHistory(
        [
          { id: 'hist-a', partnerStatus: 'ASSIGNED' },
          { id: 'hist-c', partnerStatus: 'CONFIRMED' },
        ],
        'ASSIGNED',
      );

      const response = await POST(updateRequest());

      await expectErrorResponse(response, 422, /already been confirmed/i);
      expect(prisma.cateringRequest.update).not.toHaveBeenCalled();
    });

    it('rejects a confirmed order that return-to-dispatch put back to ACTIVE', async () => {
      orderWithHistory([
        { id: 'hist-a', partnerStatus: 'ASSIGNED' },
        { id: 'hist-c', partnerStatus: 'CONFIRMED' },
      ]);

      const response = await POST(updateRequest());

      await expectErrorResponse(response, 422, /already been confirmed/i);
      expect(prisma.cateringRequest.update).not.toHaveBeenCalled();
    });

    it('probes the history for a CONFIRMED row only', async () => {
      await POST(updateRequest());
      expect(prisma.cateringRequest.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          include: expect.objectContaining({
            statusHistory: { where: { partnerStatus: 'CONFIRMED' }, select: { id: true }, take: 1 },
          }),
        }),
      );
    });

    it('should reject unavailable delivery time', async () => {
      (pricingService.isDeliveryTimeAvailable as jest.Mock).mockReturnValue(false);

      const request = new Request('http://localhost:3000/api/cater-valley/orders/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': 'test-api-key',
          'partner': 'catervalley',
        },
        body: JSON.stringify(validUpdateData),
      });

      const response = await POST(request);
      await expectErrorResponse(response, 422, /Delivery time is not available/i);
    });

    it('should reject duplicate order code', async () => {
      // Update to a different order code that already exists
      const updateWithNewCode = {
        ...validUpdateData,
        orderCode: 'NEW-ORDER-CODE', // Different from the existing order's CV-TEST-001
      };

      // Mock that another order already has this code
      (prisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue({
        id: 'different-id',
        orderNumber: 'CV-NEW-ORDER-CODE',
      });

      const request = new Request('http://localhost:3000/api/cater-valley/orders/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': 'test-api-key',
          'partner': 'catervalley',
        },
        body: JSON.stringify(updateWithNewCode),
      });

      const response = await POST(request);
      await expectErrorResponse(response, 409, /already exists/i);
    });
  });

  describe('CaterValley ignores the CaterCow-only fields (contract v0.5)', () => {
    it('accepts its legacy items/pickupTime payload unchanged: no items stored, pickup = delivery − 45', async () => {
      const body = {
        ...validUpdateData,
        pickupTime: '13:00',
        pickupLocation: { ...validUpdateData.pickupLocation, instructions: 'Back door' },
        dropOffLocation: { ...validUpdateData.dropOffLocation, unit: 'Suite 9' },
        driverCheckIn: { code: 'X', phone: 'none' },
        items: [{ name: 'Napkins', quantity: 0, price: 0 }],
        manifestUrl: 'http://catervalley.example/manifest.pdf',
      };
      const request = new Request('http://localhost:3000/api/cater-valley/orders/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': 'test-api-key', partner: 'catervalley' },
        body: JSON.stringify(body),
      });

      const response = await POST(request);
      const data = await expectSuccessResponse(response, 200);

      expect(data.estimatedPickupTime).toBe('2025-10-25T13:15:00Z');
      expect(pricingService.calculatePickupTime).toHaveBeenCalledWith('2025-10-25', '14:00');
      const saved = (prisma.cateringRequest.update as jest.Mock).mock.calls[0][0].data;
      expect(saved.pickupDateTime).toEqual(new Date('2025-10-25T13:15:00Z'));
      expect(saved.partnerItems).toBe(Prisma.DbNull);
      expect(saved.driverCheckInCode).toBeNull();
      expect(saved.pickupNotes).toBe('CaterValley Order - Pickup from: Test Restaurant');
      const streets2 = (prisma.address.create as jest.Mock).mock.calls.map((c) => c[0].data.street2);
      expect(streets2).toEqual([null, null]);
      expect(syncPartnerManifest).not.toHaveBeenCalled();
    });
  });
});
