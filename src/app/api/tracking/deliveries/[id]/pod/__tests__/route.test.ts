/**
 * Coverage for /api/tracking/deliveries/[id]/pod.
 *
 * - Soft delete: every read and write against `deliveries` excludes
 *   soft-deleted rows (`deleted_at IS NULL`); a deleted delivery 404s on
 *   upload, fetch and delete, and the UPDATEs never touch a deleted row.
 * - Caller rules: GET is limited to drivers and staff; a driver may only
 *   upload or read a delivery they own, and any other delivery is answered
 *   exactly like a missing one (same status, same body).
 * - Failures: a 500 carries only a fixed message, never the internal error.
 */

jest.mock('@/lib/auth-middleware', () => ({ withAuth: jest.fn() }));
jest.mock('@/lib/auth/driver-ownership', () => ({ userOwnsDriver: jest.fn() }));
jest.mock('@/utils/supabase/storage', () => ({
  uploadPODImage: jest.fn(),
  deletePODImage: jest.fn(),
}));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }));

import { NextRequest } from 'next/server';
import { withAuth } from '@/lib/auth-middleware';
import { userOwnsDriver } from '@/lib/auth/driver-ownership';
import { prisma } from '@/utils/prismaDB';
import { uploadPODImage, deletePODImage } from '@/utils/supabase/storage';
import { POST, GET, DELETE } from '../route';

const mockedPrisma = jest.mocked(prisma);
const queryRaw = mockedPrisma.$queryRawUnsafe as jest.Mock;
const executeRaw = mockedPrisma.$executeRawUnsafe as jest.Mock;

const DELIVERY_ID = '11111111-1111-1111-1111-111111111111';
const PHOTO_URL = 'https://cdn.example.com/storage/v1/object/public/delivery-proofs/pod/1.jpg';
const params = { params: Promise.resolve({ id: DELIVERY_ID }) };
const url = `http://localhost:3000/api/tracking/deliveries/${DELIVERY_ID}/pod`;

const asAdmin = () =>
  (withAuth as jest.Mock).mockResolvedValue({
    success: true,
    context: { user: { id: 'admin-1', type: 'ADMIN' } },
  });

const DRIVER_USER_ID = 'driver-user-1';
const asDriver = () =>
  (withAuth as jest.Mock).mockResolvedValue({
    success: true,
    context: { user: { id: DRIVER_USER_ID, type: 'DRIVER' } },
  });

const NOT_FOUND = { success: false, error: 'Delivery not found' };

// A driver who does not own the delivery: assigned to someone else, or unassigned.
const nonOwnedDeliveries: [string, string | null][] = [
  ['assigned to another driver', 'driver-2'],
  ['with no driver assigned', null],
];

// The delivery row still exists; only the soft-delete filter can exclude it.
const rowUnlessFiltered = (row: Record<string, unknown>) =>
  queryRaw.mockImplementation((sql: string) =>
    Promise.resolve(sql.includes('deleted_at IS NULL') ? [] : [row])
  );

const postRequest = () => {
  const req = new NextRequest(url, { method: 'POST' });
  (req as any).formData = jest.fn().mockResolvedValue({
    get: (k: string) =>
      k === 'file' ? ({ name: 'pod.jpg', type: 'image/jpeg', size: 1024 } as unknown as File) : null,
  });
  return req;
};

const deliveryUpdate = () =>
  executeRaw.mock.calls.find(
    ([sql]: [string]) => typeof sql === 'string' && /UPDATE deliveries/.test(sql)
  );

describe('/api/tracking/deliveries/[id]/pod', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    asAdmin();
    executeRaw.mockResolvedValue(1);
    (uploadPODImage as jest.Mock).mockResolvedValue({ url: PHOTO_URL, path: 'pod/1.jpg' });
    (deletePODImage as jest.Mock).mockResolvedValue({});
  });

  describe('POST', () => {
    it('returns 404 for a soft-deleted delivery and uploads nothing', async () => {
      rowUnlessFiltered({ id: DELIVERY_ID, driver_id: 'driver-1' });

      const res = await POST(postRequest(), params);

      expect(res.status).toBe(404);
      expect(queryRaw.mock.calls[0][0]).toMatch(/WHERE d\.id = \$1::uuid\s+AND d\.deleted_at IS NULL/);
      expect(uploadPODImage).not.toHaveBeenCalled();
      expect(deliveryUpdate()).toBeUndefined();
    });

    it('scopes the photo UPDATE to live deliveries', async () => {
      queryRaw.mockResolvedValue([{ id: DELIVERY_ID, driver_id: 'driver-1' }]);

      const res = await POST(postRequest(), params);

      expect(res.status).toBe(200);
      expect(deliveryUpdate()?.[0]).toMatch(/WHERE id = \$1::uuid\s+AND deleted_at IS NULL/);
    });

    it('returns 404 and removes the uploaded object when the UPDATE matches no row', async () => {
      queryRaw.mockResolvedValue([{ id: DELIVERY_ID, driver_id: 'driver-1' }]);
      executeRaw.mockResolvedValue(0);

      const res = await POST(postRequest(), params);

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ success: false, error: 'Delivery not found' });
      expect(deletePODImage).toHaveBeenCalledWith('pod/1.jpg');
    });

    it('still returns 404 when the orphan cleanup fails', async () => {
      queryRaw.mockResolvedValue([{ id: DELIVERY_ID, driver_id: 'driver-1' }]);
      executeRaw.mockResolvedValue(0);
      (deletePODImage as jest.Mock).mockResolvedValue({ error: 'storage down' });

      const res = await POST(postRequest(), params);

      expect(res.status).toBe(404);
    });

    it.each(nonOwnedDeliveries)(
      'answers a driver uploading to a delivery %s exactly like a missing delivery',
      async (_label, driverId) => {
        asDriver();
        queryRaw.mockResolvedValue([{ id: DELIVERY_ID, driver_id: driverId }]);
        (userOwnsDriver as jest.Mock).mockResolvedValue(false);

        const res = await POST(postRequest(), params);

        expect(res.status).toBe(404);
        expect(await res.json()).toEqual(NOT_FOUND);
        expect(userOwnsDriver).toHaveBeenCalledWith(driverId, DRIVER_USER_ID);
        expect(uploadPODImage).not.toHaveBeenCalled();
        expect(deliveryUpdate()).toBeUndefined();
      }
    );

    it('lets a driver upload to a delivery they own', async () => {
      asDriver();
      queryRaw.mockResolvedValue([{ id: DELIVERY_ID, driver_id: 'driver-1' }]);
      (userOwnsDriver as jest.Mock).mockResolvedValue(true);

      const res = await POST(postRequest(), params);

      expect(res.status).toBe(200);
      expect(userOwnsDriver).toHaveBeenCalledWith('driver-1', DRIVER_USER_ID);
    });

    it('returns only a fixed message when the lookup fails', async () => {
      queryRaw.mockRejectedValue(new Error('connection reset'));

      const res = await POST(postRequest(), params);

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        success: false,
        error: 'Failed to upload proof of delivery',
      });
    });

    it('returns only a fixed message when the storage upload fails', async () => {
      queryRaw.mockResolvedValue([{ id: DELIVERY_ID, driver_id: 'driver-1' }]);
      (uploadPODImage as jest.Mock).mockResolvedValue({ url: '', error: 'bucket policy violation' });

      const res = await POST(postRequest(), params);

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        success: false,
        error: 'Failed to upload proof of delivery',
      });
      expect(deliveryUpdate()).toBeUndefined();
    });
  });

  describe('GET', () => {
    it('returns 404 for a soft-deleted delivery', async () => {
      rowUnlessFiltered({ id: DELIVERY_ID, delivery_photo_url: PHOTO_URL, driver_id: 'driver-1' });

      const res = await GET(new NextRequest(url), params);

      expect(res.status).toBe(404);
      expect(queryRaw.mock.calls[0][0]).toMatch(/WHERE d\.id = \$1::uuid\s+AND d\.deleted_at IS NULL/);
    });

    it('is limited to drivers and staff', async () => {
      queryRaw.mockResolvedValue([{ id: DELIVERY_ID, delivery_photo_url: PHOTO_URL, driver_id: 'driver-1' }]);

      await GET(new NextRequest(url), params);

      expect(withAuth).toHaveBeenCalledWith(expect.anything(), {
        allowedRoles: ['DRIVER', 'ADMIN', 'SUPER_ADMIN', 'HELPDESK'],
        requireAuth: true,
      });
    });

    it.each(nonOwnedDeliveries)(
      'answers a driver reading a delivery %s exactly like a missing delivery',
      async (_label, driverId) => {
        asDriver();
        queryRaw.mockResolvedValue([{ id: DELIVERY_ID, delivery_photo_url: PHOTO_URL, driver_id: driverId }]);
        (userOwnsDriver as jest.Mock).mockResolvedValue(false);

        const res = await GET(new NextRequest(url), params);

        expect(res.status).toBe(404);
        expect(await res.json()).toEqual(NOT_FOUND);
        expect(userOwnsDriver).toHaveBeenCalledWith(driverId, DRIVER_USER_ID);
      }
    );

    it('lets a driver read a delivery they own', async () => {
      asDriver();
      queryRaw.mockResolvedValue([{ id: DELIVERY_ID, delivery_photo_url: PHOTO_URL, driver_id: 'driver-1' }]);
      (userOwnsDriver as jest.Mock).mockResolvedValue(true);

      const res = await GET(new NextRequest(url), params);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ success: true, hasPhoto: true, url: PHOTO_URL });
      expect(userOwnsDriver).toHaveBeenCalledWith('driver-1', DRIVER_USER_ID);
    });

    it('lets staff read any delivery without an ownership check', async () => {
      queryRaw.mockResolvedValue([{ id: DELIVERY_ID, delivery_photo_url: PHOTO_URL, driver_id: 'driver-1' }]);

      const res = await GET(new NextRequest(url), params);

      expect(res.status).toBe(200);
      expect(userOwnsDriver).not.toHaveBeenCalled();
    });

    it('returns only a fixed message when the lookup fails', async () => {
      queryRaw.mockRejectedValue(new Error('connection reset'));

      const res = await GET(new NextRequest(url), params);

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        success: false,
        error: 'Failed to fetch proof of delivery',
      });
    });
  });

  describe('DELETE', () => {
    it('returns 404 for a soft-deleted delivery and deletes nothing', async () => {
      rowUnlessFiltered({ delivery_photo_url: PHOTO_URL });

      const res = await DELETE(new NextRequest(url, { method: 'DELETE' }), params);

      expect(res.status).toBe(404);
      expect(queryRaw.mock.calls[0][0]).toMatch(/WHERE id = \$1::uuid\s+AND deleted_at IS NULL/);
      expect(deletePODImage).not.toHaveBeenCalled();
      expect(deliveryUpdate()).toBeUndefined();
    });

    it('scopes the clearing UPDATE to live deliveries', async () => {
      queryRaw.mockResolvedValue([{ delivery_photo_url: PHOTO_URL }]);

      const res = await DELETE(new NextRequest(url, { method: 'DELETE' }), params);

      expect(res.status).toBe(200);
      expect(deliveryUpdate()?.[0]).toMatch(/WHERE id = \$1::uuid\s+AND deleted_at IS NULL/);
    });

    it('returns 404 when the clearing UPDATE matches no row', async () => {
      queryRaw.mockResolvedValue([{ delivery_photo_url: PHOTO_URL }]);
      executeRaw.mockResolvedValue(0);

      const res = await DELETE(new NextRequest(url, { method: 'DELETE' }), params);

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ success: false, error: 'Delivery not found' });
    });

    it('returns only a fixed message when the lookup fails', async () => {
      queryRaw.mockRejectedValue(new Error('connection reset'));

      const res = await DELETE(new NextRequest(url, { method: 'DELETE' }), params);

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        success: false,
        error: 'Failed to delete proof of delivery',
      });
    });
  });
});
