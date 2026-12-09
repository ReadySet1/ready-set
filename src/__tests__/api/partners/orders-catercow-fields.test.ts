// src/__tests__/api/partners/orders-catercow-fields.test.ts
//
// The six optional order fields CaterCow sends on draft and update
// (contract v0.5): pickupTime, pickupLocation.instructions,
// dropOffLocation.unit, driverCheckIn, items, manifestUrl.

import { Prisma } from '@prisma/client';
import { POST as draftPOST } from '@/app/api/partners/orders/draft/route';
import { POST as updatePOST } from '@/app/api/partners/orders/update/route';
import { prisma } from '@/lib/db/prisma';
import * as pricingService from '@/lib/services/pricingService';
import * as pricingHelper from '@/app/api/cater-valley/_lib/pricing-helper';
import { syncPartnerManifest } from '@/lib/services/partner-manifest';
import { runAfterResponse } from '@/lib/api/after-response';
import { expectSuccessResponse, expectErrorResponse } from '@/__tests__/helpers/api-test-helpers';

jest.mock('@/lib/db/prisma', () => {
  const mockPrisma: any = {
    profile: { upsert: jest.fn() },
    address: { findFirst: jest.fn(), create: jest.fn() },
    cateringRequest: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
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

jest.mock('@/lib/utils/timezone', () => ({
  localTimeToUtc: jest.fn((date: string, time: string) => `${date}T${time}:00.000Z`),
}));

jest.mock('@/lib/services/partner-manifest', () => ({
  syncPartnerManifest: jest.fn(async () => ({ status: 'stored', fileId: 'file-1' })),
}));

jest.mock('@/lib/api/after-response', () => ({
  runAfterResponse: jest.fn((_label: string, work: () => Promise<unknown>) => {
    void work();
  }),
}));

jest.mock('@/lib/services/partner-registry', () => ({
  authenticatePartner: jest.fn(async (req: Request) => {
    if (req.headers.get('partner') === 'catercow' && req.headers.get('x-api-key') === 'cc-test-key') {
      return {
        ok: true,
        partner: {
          id: 'partner-cc-id',
          slug: 'catercow',
          displayName: 'CaterCow',
          orderPrefix: 'CC-',
          webhookUrl: null,
          webhookSecret: null,
          rateLimitPerMin: 1000,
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

const ORDER_ID = '123e4567-e89b-12d3-a456-426614174000';
const MANIFEST_URL = 'https://files.catercow.com/manifests/362704.pdf';

const baseOrder = {
  orderCode: '362704',
  deliveryDate: '2026-12-10',
  deliveryTime: '11:30',
  totalItem: 25,
  priceTotal: 480,
  pickupLocation: {
    name: 'Tacolicious',
    address: '1 Ferry Building',
    city: 'San Francisco',
    state: 'CA',
    zip: '94111',
  },
  dropOffLocation: {
    name: 'Acme HQ',
    address: '500 Howard St',
    city: 'San Francisco',
    state: 'CA',
    zip: '94105',
    instructions: 'Lobby desk',
    recipient: { name: 'Jane Doe', phone: '4155550100' },
  },
};

const withNewFields = {
  ...baseOrder,
  pickupTime: '10:15',
  pickupLocation: { ...baseOrder.pickupLocation, instructions: "Right next to Peet's Coffee" },
  dropOffLocation: { ...baseOrder.dropOffLocation, unit: 'Floor 3' },
  driverCheckIn: { code: 'CC-4821', phone: '4155550199' },
  items: [
    { quantity: 2, name: 'Carnitas tray' },
    { quantity: 1, name: 'Chips & salsa' },
  ],
  manifestUrl: MANIFEST_URL,
};

function partnerRequest(path: 'draft' | 'update', body: unknown): any {
  return new Request(`http://localhost:3000/api/partners/orders/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', partner: 'catercow', 'x-api-key': 'cc-test-key' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  (pricingService.isDeliveryTimeAvailable as jest.Mock).mockReturnValue(true);
  (pricingService.calculatePickupTime as jest.Mock).mockReturnValue('2026-12-10T10:45:00.000Z');
  (pricingHelper.calculateCaterValleyPricing as jest.Mock).mockResolvedValue({
    distance: 1.8,
    usedFallbackDistance: false,
    numberOfBridges: 0,
    pricingResult: { deliveryFee: 62.5, deliveryCost: 62.5, totalMileagePay: 0, dailyDriveDiscount: 0, bridgeToll: 0 },
  });
  (prisma.profile.upsert as jest.Mock).mockResolvedValue({ id: 'cc-system-user', email: 'system@catercow.com' });
  (prisma.address.findFirst as jest.Mock).mockResolvedValue(null);
  (prisma.address.create as jest.Mock)
    .mockResolvedValueOnce({ id: 'cc-pickup-addr' })
    .mockResolvedValueOnce({ id: 'cc-delivery-addr' });
  (prisma.cateringRequest.findUnique as jest.Mock).mockResolvedValue(null);
  (prisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
  (prisma.cateringRequest.create as jest.Mock).mockResolvedValue({ id: ORDER_ID, orderNumber: 'CC-362704' });
  (prisma.cateringRequest.update as jest.Mock).mockResolvedValue({ id: ORDER_ID, orderNumber: 'CC-362704' });
});

describe('draft with the new optional fields', () => {
  it('stores every field and answers with the agreed pickup time', async () => {
    const response = await draftPOST(partnerRequest('draft', withNewFields));
    const data = await expectSuccessResponse(response, 201);

    expect(data.estimatedPickupTime).toBe('2026-12-10T10:15:00.000Z');
    expect(pricingService.calculatePickupTime).not.toHaveBeenCalled();

    const created = (prisma.cateringRequest.create as jest.Mock).mock.calls[0][0].data;
    expect(created.pickupDateTime).toEqual(new Date('2026-12-10T10:15:00.000Z'));
    expect(created.arrivalDateTime).toEqual(new Date('2026-12-10T11:30:00.000Z'));
    expect(created.pickupNotes).toBe("CaterCow Order - Pickup from: Tacolicious\nRight next to Peet's Coffee");
    expect(created.driverCheckInCode).toBe('CC-4821');
    expect(created.driverCheckInPhone).toBe('4155550199');
    expect(created.partnerItems).toEqual(withNewFields.items);
    expect(created.manifestUrl).toBe(MANIFEST_URL);

    // The unit goes on the drop-off address row (street2), not the pickup.
    const addressCreates = (prisma.address.create as jest.Mock).mock.calls.map((c) => c[0].data);
    expect(addressCreates).toEqual([
      expect.objectContaining({ street1: '1 Ferry Building', street2: null }),
      expect.objectContaining({ street1: '500 Howard St', street2: 'Floor 3' }),
    ]);
  });

  it('fetches the manifest after the response, never inline', async () => {
    await draftPOST(partnerRequest('draft', withNewFields));

    expect(runAfterResponse).toHaveBeenCalledWith('partner-manifest', expect.any(Function));
    expect(syncPartnerManifest).toHaveBeenCalledWith({
      orderId: ORDER_ID,
      sourceUrl: MANIFEST_URL,
    });
  });

  it('keeps today\'s behavior for a request without the new fields', async () => {
    const response = await draftPOST(partnerRequest('draft', baseOrder));
    const data = await expectSuccessResponse(response, 201);

    expect(data.estimatedPickupTime).toBe('2026-12-10T10:45:00.000Z');
    const created = (prisma.cateringRequest.create as jest.Mock).mock.calls[0][0].data;
    expect(created.pickupDateTime).toEqual(new Date('2026-12-10T10:45:00.000Z'));
    expect(created.pickupNotes).toBe('CaterCow Order - Pickup from: Tacolicious');
    expect(created.driverCheckInCode).toBeNull();
    expect(created.driverCheckInPhone).toBeNull();
    expect(created.manifestUrl).toBeNull();
    expect(created).not.toHaveProperty('partnerItems');
    expect(syncPartnerManifest).not.toHaveBeenCalled();
  });

  it('rejects a pickup time that is not before the delivery time (422)', async () => {
    const response = await draftPOST(partnerRequest('draft', { ...withNewFields, pickupTime: '11:30' }));
    await expectErrorResponse(response, 422, /pickupTime/);
    expect(prisma.cateringRequest.create).not.toHaveBeenCalled();
  });

  it('rejects a non-https manifestUrl (400)', async () => {
    const response = await draftPOST(
      partnerRequest('draft', { ...withNewFields, manifestUrl: 'http://files.catercow.com/m.pdf' }),
    );
    await expectErrorResponse(response, 400, /Validation failed/);
    expect(prisma.cateringRequest.create).not.toHaveBeenCalled();
  });
});

describe('update with the new optional fields (full replace)', () => {
  const existingOrder = {
    id: ORDER_ID,
    orderNumber: 'CC-362704',
    status: 'ACTIVE',
    deletedAt: null,
    manifestUrl: MANIFEST_URL,
    user: { email: 'system@catercow.com' },
    statusHistory: [],
  };

  beforeEach(() => {
    (prisma.cateringRequest.findUnique as jest.Mock).mockResolvedValue(existingOrder);
  });

  it('stores every field and answers with the agreed pickup time', async () => {
    const response = await updatePOST(partnerRequest('update', { id: ORDER_ID, ...withNewFields }));
    const data = await expectSuccessResponse(response, 200);

    expect(data.estimatedPickupTime).toBe('2026-12-10T10:15:00.000Z');
    const updated = (prisma.cateringRequest.update as jest.Mock).mock.calls[0][0].data;
    expect(updated.pickupDateTime).toEqual(new Date('2026-12-10T10:15:00.000Z'));
    expect(updated.pickupNotes).toContain("Right next to Peet's Coffee");
    expect(updated.driverCheckInCode).toBe('CC-4821');
    expect(updated.partnerItems).toEqual(withNewFields.items);
    expect(updated.manifestUrl).toBe(MANIFEST_URL);
  });

  it('clears fields the update leaves out and falls back to the default pickup time', async () => {
    const response = await updatePOST(partnerRequest('update', { id: ORDER_ID, ...baseOrder }));
    const data = await expectSuccessResponse(response, 200);

    expect(data.estimatedPickupTime).toBe('2026-12-10T10:45:00.000Z');
    const updated = (prisma.cateringRequest.update as jest.Mock).mock.calls[0][0].data;
    expect(updated.pickupDateTime).toEqual(new Date('2026-12-10T10:45:00.000Z'));
    expect(updated.pickupNotes).toBe('CaterCow Order - Pickup from: Tacolicious');
    expect(updated.driverCheckInCode).toBeNull();
    expect(updated.driverCheckInPhone).toBeNull();
    expect(updated.partnerItems).toBe(Prisma.DbNull);
  });

  it('keeps the stored manifest when the update leaves manifestUrl out', async () => {
    await updatePOST(partnerRequest('update', { id: ORDER_ID, ...baseOrder }));

    const updated = (prisma.cateringRequest.update as jest.Mock).mock.calls[0][0].data;
    expect(updated).not.toHaveProperty('manifestUrl');
    expect(syncPartnerManifest).not.toHaveBeenCalled();
  });

  it('asks for a copy of the unchanged manifest URL (a no-op when stored, a retry when not)', async () => {
    await updatePOST(partnerRequest('update', { id: ORDER_ID, ...withNewFields }));

    expect(syncPartnerManifest).toHaveBeenCalledWith({
      orderId: ORDER_ID,
      sourceUrl: MANIFEST_URL,
    });
  });

  it('asks for a copy of the new manifest URL when it changes', async () => {
    const newUrl = 'https://files.catercow.com/manifests/362704-v2.pdf';
    await updatePOST(partnerRequest('update', { id: ORDER_ID, ...withNewFields, manifestUrl: newUrl }));

    const updated = (prisma.cateringRequest.update as jest.Mock).mock.calls[0][0].data;
    expect(updated.manifestUrl).toBe(newUrl);
    expect(syncPartnerManifest).toHaveBeenCalledWith({
      orderId: ORDER_ID,
      sourceUrl: newUrl,
    });
  });

  it('rejects a pickup time after the delivery time (422)', async () => {
    const response = await updatePOST(
      partnerRequest('update', { id: ORDER_ID, ...withNewFields, pickupTime: '12:00' }),
    );
    await expectErrorResponse(response, 422, /pickupTime/);
    expect(prisma.cateringRequest.update).not.toHaveBeenCalled();
  });
});
