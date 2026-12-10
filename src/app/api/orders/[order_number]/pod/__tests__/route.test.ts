/**
 * Regression tests for the POD (proof-of-delivery) POST route.
 *
 * Headline fix: after creating the FileUpload, the route mirrors the photo URL
 * onto the standalone `deliveries` row via a raw UPDATE so the admin tracking
 * map + POD gallery (which read delivery_photo_url) stay in sync. The mirror is
 * non-fatal — a failing UPDATE must not fail the upload.
 */

jest.mock('@/utils/prismaDB');
jest.mock('@/utils/supabase/server');
jest.mock('@/utils/supabase/storage', () => ({
  uploadPODImage: jest.fn(),
  deletePODImage: jest.fn(),
}));
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }));

import { NextRequest } from 'next/server';
import { prisma } from '@/utils/prismaDB';
import { createClient } from '@/utils/supabase/server';
import { uploadPODImage } from '@/utils/supabase/storage';
import * as Sentry from '@sentry/nextjs';

const mockedPrisma = jest.mocked(prisma);
const mockedCreateClient = jest.mocked(createClient);
const mockedUpload = uploadPODImage as jest.Mock;
const mockedSentry = Sentry as unknown as { captureException: jest.Mock };

const PHOTO_URL = 'https://cdn.example.com/pod/photo.jpg';

const makeFile = (size = 1024) =>
  ({ name: 'pod.jpg', type: 'image/jpeg', size } as unknown as File);

const createPostRequest = (orderNumber = 'CAT-001', file: File | null = makeFile()) => {
  const req = new NextRequest(`http://localhost:3000/api/orders/${orderNumber}/pod`, {
    method: 'POST',
  });
  (req as any).formData = jest.fn().mockResolvedValue({
    get: (k: string) => (k === 'file' ? file : null),
  });
  return req;
};

const setupMocks = (opts: { role?: string } = {}) => {
  const role = opts.role ?? 'ADMIN';

  mockedCreateClient.mockResolvedValue({
    auth: {
      getUser: jest.fn().mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null }),
    },
  } as any);

  (mockedPrisma.profile.findUnique as jest.Mock).mockResolvedValue({ id: 'user-1', type: role });
  (mockedPrisma.profile.findFirst as jest.Mock).mockResolvedValue({ id: 'user-1', type: role });
  (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue({
    id: 'order-123',
    orderNumber: 'CAT-001',
    dispatches: [],
  });
  (mockedPrisma.onDemand.findFirst as jest.Mock).mockResolvedValue(null);
  (mockedPrisma.dispatch.findFirst as jest.Mock).mockResolvedValue({ id: 'dispatch-1' });
  (mockedPrisma.fileUpload.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });
  (mockedPrisma.fileUpload.create as jest.Mock).mockResolvedValue({ id: 'file-1' });
  (mockedPrisma.fileUpload.count as jest.Mock).mockResolvedValue(0);
  (mockedPrisma.$executeRawUnsafe as jest.Mock).mockResolvedValue(1);

  mockedUpload.mockResolvedValue({ url: PHOTO_URL, path: 'pod/photo.jpg', error: null });
};

const importRoute = async () => import('../route');

describe('POD POST — deliveries mirror regression', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
  });

  it('mirrors the photo URL onto the deliveries row (case-insensitive, soft-delete aware)', async () => {
    const { POST } = await importRoute();

    const res = await POST(createPostRequest('CAT-001'), {
      params: Promise.resolve({ order_number: 'CAT-001' }),
    });

    expect(res.status).toBe(200);
    expect(mockedPrisma.$executeRawUnsafe as jest.Mock).toHaveBeenCalledTimes(1);
    const [sql, urlArg, orderArg] = (mockedPrisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
    expect(sql).toContain('UPDATE deliveries');
    expect(sql).toContain('delivery_photo_url');
    expect(sql).toContain('LOWER(order_number) = LOWER($2)');
    expect(sql).toContain('deleted_at IS NULL');
    // Bound params: the uploaded URL and the order number.
    expect(urlArg).toBe(PHOTO_URL);
    expect(orderArg).toBe('CAT-001');
  });

  it('still succeeds when the deliveries mirror UPDATE throws (non-fatal)', async () => {
    setupMocks();
    (mockedPrisma.$executeRawUnsafe as jest.Mock).mockRejectedValue(new Error('no deliveries row'));
    const { POST } = await importRoute();

    const res = await POST(createPostRequest('CAT-001'), {
      params: Promise.resolve({ order_number: 'CAT-001' }),
    });

    // The FileUpload is the source of truth — the mirror failure is swallowed.
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.url).toBe(PHOTO_URL);
    // Failure is reported to Sentry, not surfaced to the client.
    expect(mockedSentry.captureException).toHaveBeenCalled();
  });

  describe('upload size gate (4MB boundary)', () => {
    // Field bug 2026-08-11: client compression is best-effort, so a phone photo
    // "compressed to about 2MB" straddled the old exact 2MB cap. The server cap
    // is now 4MB (safe under Vercel's ~4.5MB body limit) as the suspenders to
    // the client's tighter compression belt.
    const FOUR_MB = 4 * 1024 * 1024;

    it('accepts a file just under the 4MB cap', async () => {
      const { POST } = await importRoute();

      const res = await POST(createPostRequest('CAT-001', makeFile(FOUR_MB - 1)), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(res.status).toBe(200);
      expect(mockedUpload).toHaveBeenCalled();
    });

    it('rejects a file over the 4MB cap without touching storage', async () => {
      const { POST } = await importRoute();

      const res = await POST(createPostRequest('CAT-001', makeFile(FOUR_MB + 1)), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.success).toBe(false);
      expect(data.error).toContain('4MB');
      expect(mockedUpload).not.toHaveBeenCalled();
    });
  });

  describe('Bearer token identity (stale-cookie transport)', () => {
    // 2026-08 field failure: iOS Safari let the auth cookies go stale while
    // the JS session stayed valid — the route must accept the Bearer token
    // even when cookie auth resolves no user.
    const bearerOnlyGetUser = () =>
      jest.fn(async (token?: string) =>
        token === 'tok-123'
          ? { data: { user: { id: 'user-1' } }, error: null }
          : { data: { user: null }, error: { message: 'no cookie session' } },
      );

    it('POST resolves the user from the Authorization header when cookies are stale', async () => {
      const getUser = bearerOnlyGetUser();
      mockedCreateClient.mockResolvedValue({ auth: { getUser } } as any);

      const req = new NextRequest('http://localhost:3000/api/orders/CAT-001/pod', {
        method: 'POST',
        headers: { authorization: 'Bearer tok-123' },
      });
      (req as any).formData = jest.fn().mockResolvedValue({
        get: (k: string) => (k === 'file' ? makeFile() : null),
      });

      const { POST } = await importRoute();
      const res = await POST(req, { params: Promise.resolve({ order_number: 'CAT-001' }) });

      expect(res.status).toBe(200);
      expect(getUser).toHaveBeenCalledWith('tok-123');
    });

    it('GET resolves the user from the Authorization header when cookies are stale', async () => {
      const getUser = bearerOnlyGetUser();
      mockedCreateClient.mockResolvedValue({ auth: { getUser } } as any);
      (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue({
        id: 'order-123',
        orderNumber: 'CAT-001',
        fileUploads: [],
        dispatches: [],
      });

      const req = new NextRequest('http://localhost:3000/api/orders/CAT-001/pod', {
        method: 'GET',
        headers: { authorization: 'Bearer tok-123' },
      });

      const { GET } = await importRoute();
      const res = await GET(req, { params: Promise.resolve({ order_number: 'CAT-001' }) });

      expect(res.status).toBe(200);
      expect(getUser).toHaveBeenCalledWith('tok-123');
    });

    it('POST still authenticates via cookies when no Authorization header is sent', async () => {
      const { POST } = await importRoute();
      const res = await POST(createPostRequest('CAT-001'), {
        params: Promise.resolve({ order_number: 'CAT-001' }),
      });
      expect(res.status).toBe(200);
    });
  });

  it('does not run the mirror when the upload itself fails', async () => {
    setupMocks();
    mockedUpload.mockResolvedValue({ url: null, path: null, error: 'storage down' });
    const { POST } = await importRoute();

    const res = await POST(createPostRequest('CAT-001'), {
      params: Promise.resolve({ order_number: 'CAT-001' }),
    });

    expect(res.status).toBe(500);
    expect(mockedPrisma.$executeRawUnsafe as jest.Mock).not.toHaveBeenCalled();
  });
});

describe('POD POST — up to 3 photos per order (delivery-finalize-multi-photo)', () => {
  const ctx = { params: Promise.resolve({ order_number: 'CAT-001' }) };

  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks({ role: 'DRIVER' });
  });

  it('appends the photo instead of replacing the ones already on the order', async () => {
    (mockedPrisma.fileUpload.count as jest.Mock).mockResolvedValue(1);
    const { POST } = await importRoute();

    const res = await POST(createPostRequest('CAT-001'), ctx);

    expect(res.status).toBe(200);
    expect(mockedPrisma.fileUpload.deleteMany).not.toHaveBeenCalled();
    expect(mockedPrisma.fileUpload.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          category: 'proof_of_delivery',
          cateringRequestId: 'order-123',
        }),
      }),
    );
    const data = await res.json();
    expect(data.photoCount).toBe(2);
    expect(data.maxPhotos).toBe(3);
  });

  it('accepts the third photo', async () => {
    (mockedPrisma.fileUpload.count as jest.Mock).mockResolvedValue(2);
    const { POST } = await importRoute();

    const res = await POST(createPostRequest('CAT-001'), ctx);

    expect(res.status).toBe(200);
    expect(mockedPrisma.fileUpload.create).toHaveBeenCalledTimes(1);
  });

  it('rejects a 4th photo with 409 POD_PHOTO_LIMIT before touching storage', async () => {
    (mockedPrisma.fileUpload.count as jest.Mock).mockResolvedValue(3);
    const { POST } = await importRoute();

    const res = await POST(createPostRequest('CAT-001'), ctx);

    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data).toEqual(
      expect.objectContaining({ success: false, code: 'POD_PHOTO_LIMIT', maxPhotos: 3 }),
    );
    expect(data.error).toMatch(/3 photos/);
    expect(mockedUpload).not.toHaveBeenCalled();
    expect(mockedPrisma.fileUpload.create).not.toHaveBeenCalled();
  });

  it('counts only this order\'s proof-of-delivery photos', async () => {
    (mockedPrisma.fileUpload.count as jest.Mock).mockResolvedValue(0);
    const { POST } = await importRoute();

    await POST(createPostRequest('CAT-001'), ctx);

    expect(mockedPrisma.fileUpload.count).toHaveBeenCalledWith({
      where: { category: 'proof_of_delivery', cateringRequestId: 'order-123' },
    });
  });

  it('re-checks the cap under a row lock and discards the stored file when a concurrent upload won the last slot', async () => {
    // Pre-check sees 2 (room for one) but a parallel request lands first, so
    // the locked re-count inside the transaction sees 3.
    (mockedPrisma.fileUpload.count as jest.Mock)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(3);
    const { deletePODImage } = jest.requireMock('@/utils/supabase/storage');
    (deletePODImage as jest.Mock).mockResolvedValue({ error: null });
    const { POST } = await importRoute();

    const res = await POST(createPostRequest('CAT-001'), ctx);

    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('POD_PHOTO_LIMIT');
    expect(mockedPrisma.$queryRawUnsafe).toHaveBeenCalledWith(
      expect.stringContaining('FOR UPDATE'),
      'order-123',
    );
    expect(mockedPrisma.fileUpload.create).not.toHaveBeenCalled();
    expect(deletePODImage).toHaveBeenCalledWith('pod/photo.jpg');
  });

  it('applies the cap to admins too (the 3-photo limit is a data invariant)', async () => {
    setupMocks({ role: 'ADMIN' });
    (mockedPrisma.fileUpload.count as jest.Mock).mockResolvedValue(3);
    const { POST } = await importRoute();

    const res = await POST(createPostRequest('CAT-001'), ctx);

    expect(res.status).toBe(409);
  });
});

describe('POD POST — caller checks', () => {
  const postPod = async () => {
    const { POST } = await importRoute();
    return POST(createPostRequest('CAT-001'), {
      params: Promise.resolve({ order_number: 'CAT-001' }),
    });
  };

  const expectNothingStored = () => {
    expect(mockedUpload).not.toHaveBeenCalled();
    expect(mockedPrisma.fileUpload.create).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks({ role: 'DRIVER' });
  });

  it('looks up only an active profile', async () => {
    await postPod();

    expect(mockedPrisma.profile.findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1', deletedAt: null },
      select: { id: true, type: true },
    });
  });

  it('answers 404 to a soft-deleted profile without looking up the order or storing anything', async () => {
    const deletedDriver = { id: 'user-1', type: 'DRIVER', deletedAt: new Date('2026-11-01T00:00:00Z') };
    (mockedPrisma.profile.findUnique as jest.Mock).mockImplementation(
      async ({ where }: { where?: { deletedAt?: unknown } }) =>
        where && 'deletedAt' in where && where.deletedAt === null ? null : deletedDriver,
    );

    const res = await postPod();

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, error: 'User profile not found' });
    expect(mockedPrisma.cateringRequest.findFirst).not.toHaveBeenCalled();
    expect(mockedPrisma.onDemand.findFirst).not.toHaveBeenCalled();
    expectNothingStored();
  });

  it('answers a driver without a dispatch exactly like a missing order', async () => {
    (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
    const missingOrder = await postPod();
    expect(missingOrder.status).toBe(404);

    jest.clearAllMocks();
    setupMocks({ role: 'DRIVER' });
    (mockedPrisma.dispatch.findFirst as jest.Mock).mockResolvedValue(null);
    const noDispatch = await postPod();

    expect(noDispatch.status).toBe(missingOrder.status);
    expect(await noDispatch.json()).toEqual(await missingOrder.json());
    expectNothingStored();
  });

  it('lets a driver with a dispatch on the order upload', async () => {
    const res = await postPod();

    expect(res.status).toBe(200);
    expect(mockedPrisma.dispatch.findFirst).toHaveBeenCalledWith({
      where: { driverId: 'user-1', cateringRequestId: 'order-123' },
    });
    expect(mockedUpload).toHaveBeenCalled();
    expect(mockedPrisma.fileUpload.create).toHaveBeenCalled();
  });

  it('lets an admin upload without a dispatch on the order', async () => {
    setupMocks({ role: 'ADMIN' });
    (mockedPrisma.dispatch.findFirst as jest.Mock).mockResolvedValue(null);

    const res = await postPod();

    expect(res.status).toBe(200);
    expect(mockedPrisma.dispatch.findFirst).not.toHaveBeenCalled();
    expect(mockedUpload).toHaveBeenCalled();
    expect(mockedPrisma.fileUpload.create).toHaveBeenCalled();
  });
});

describe('POD GET — returns every photo on the order', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks({ role: 'DRIVER' });
  });

  it('lists all proof-of-delivery photos oldest first', async () => {
    // The caller (user-1, DRIVER) must be the assigned driver to read the POD.
    (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue({
      id: 'order-123',
      orderNumber: 'CAT-001',
      dispatches: [{ driverId: 'user-1' }],
      fileUploads: [
        { id: 'f1', fileUrl: 'https://cdn/1.jpg', uploadedAt: new Date('2026-10-16T10:00:00Z') },
        { id: 'f2', fileUrl: 'https://cdn/2.jpg', uploadedAt: new Date('2026-10-16T10:01:00Z') },
      ],
    });
    const { GET } = await importRoute();

    const res = await GET(
      new NextRequest('http://localhost:3000/api/orders/CAT-001/pod', { method: 'GET' }),
      { params: Promise.resolve({ order_number: 'CAT-001' }) },
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.hasPhoto).toBe(true);
    expect(data.url).toBe('https://cdn/1.jpg');
    expect(data.photos.map((p: { url: string }) => p.url)).toEqual([
      'https://cdn/1.jpg',
      'https://cdn/2.jpg',
    ]);
    const findArgs = (mockedPrisma.cateringRequest.findFirst as jest.Mock).mock.calls[0][0];
    expect(findArgs.include.fileUploads).toEqual(
      expect.objectContaining({ orderBy: { uploadedAt: 'asc' }, take: 3 }),
    );
  });
});

describe('POD GET — authorization', () => {
  // Caller is always user-1 (setupMocks); the order is owned by client-owner
  // and assigned to driver-456 unless a test says otherwise.
  const mockOrder = (overrides: Record<string, unknown> = {}) =>
    (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue({
      id: 'order-123',
      orderNumber: 'CAT-001',
      userId: 'client-owner',
      dispatches: [{ driverId: 'driver-456' }],
      fileUploads: [
        { id: 'f1', fileUrl: 'https://cdn/1.jpg', uploadedAt: new Date('2026-10-16T10:00:00Z') },
      ],
      ...overrides,
    });

  const getPod = async () => {
    const { GET } = await importRoute();
    return GET(
      new NextRequest('http://localhost:3000/api/orders/CAT-001/pod', { method: 'GET' }),
      { params: Promise.resolve({ order_number: 'CAT-001' }) },
    );
  };

  const expectHidden = async (res: Response) => {
    expect(res.status).toBe(404);
    const data = await res.json();
    expect(data).toEqual({ success: false, error: 'Order not found' });
    expect(data).not.toHaveProperty('hasPhoto');
    expect(data).not.toHaveProperty('photos');
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns 404 without POD data to a client who does not own the order', async () => {
    setupMocks({ role: 'CLIENT' });
    mockOrder();
    await expectHidden(await getPod());
  });

  it('returns 404 to a driver with no dispatch on the order', async () => {
    setupMocks({ role: 'DRIVER' });
    mockOrder();
    await expectHidden(await getPod());
  });

  it('returns 200 to the order owner', async () => {
    setupMocks({ role: 'CLIENT' });
    mockOrder({ userId: 'user-1' });
    const res = await getPod();
    expect(res.status).toBe(200);
    expect((await res.json()).hasPhoto).toBe(true);
  });

  it('returns 200 to the assigned driver', async () => {
    setupMocks({ role: 'DRIVER' });
    mockOrder({ dispatches: [{ driverId: 'driver-456' }, { driverId: 'user-1' }] });
    const res = await getPod();
    expect(res.status).toBe(200);
    expect((await res.json()).hasPhoto).toBe(true);
  });

  it('returns 200 to the driver assigned to an on-demand order', async () => {
    setupMocks({ role: 'DRIVER' });
    (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
    (mockedPrisma.onDemand.findFirst as jest.Mock).mockResolvedValue({
      id: 'od-123',
      orderNumber: 'CAT-001',
      userId: 'client-owner',
      dispatches: [{ driverId: 'user-1' }],
      fileUploads: [
        { id: 'f1', fileUrl: 'https://cdn/1.jpg', uploadedAt: new Date('2026-10-16T10:00:00Z') },
      ],
    });
    const res = await getPod();
    expect(res.status).toBe(200);
    expect((await res.json()).hasPhoto).toBe(true);
    expect(mockedPrisma.onDemand.findFirst).toHaveBeenCalled();
  });

  it('returns 200 to ADMIN on an order they neither own nor drive', async () => {
    setupMocks({ role: 'ADMIN' });
    mockOrder();
    const res = await getPod();
    expect(res.status).toBe(200);
    expect((await res.json()).hasPhoto).toBe(true);
  });

  it('returns 404 to a soft-deleted staff profile that neither owns nor drives the order', async () => {
    setupMocks({ role: 'ADMIN' });
    // The ADMIN profile is soft-deleted: a lookup filtering deletedAt finds no row.
    const deletedAdmin = { id: 'user-1', type: 'ADMIN', deletedAt: new Date('2026-11-01T00:00:00Z') };
    (mockedPrisma.profile.findUnique as jest.Mock).mockResolvedValue(deletedAdmin);
    (mockedPrisma.profile.findFirst as jest.Mock).mockImplementation(
      async ({ where }: { where?: { deletedAt?: unknown } }) =>
        where && 'deletedAt' in where && where.deletedAt === null ? null : deletedAdmin,
    );
    mockOrder();
    await expectHidden(await getPod());
  });

  it('returns 404 without POD data to a client who does not own the on-demand order', async () => {
    setupMocks({ role: 'CLIENT' });
    (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
    (mockedPrisma.onDemand.findFirst as jest.Mock).mockResolvedValue({
      id: 'od-123',
      orderNumber: 'CAT-001',
      userId: 'client-owner',
      dispatches: [{ driverId: 'driver-456' }],
      fileUploads: [
        { id: 'f1', fileUrl: 'https://cdn/1.jpg', uploadedAt: new Date('2026-10-16T10:00:00Z') },
      ],
    });
    await expectHidden(await getPod());
    expect(mockedPrisma.onDemand.findFirst).toHaveBeenCalled();
  });

  describe('caller without an active profile', () => {
    const expectOrderNotQueried = () => {
      expect(mockedPrisma.cateringRequest.findFirst).not.toHaveBeenCalled();
      expect(mockedPrisma.onDemand.findFirst).not.toHaveBeenCalled();
    };

    it('returns 404 to the order owner without looking up the order', async () => {
      setupMocks({ role: 'CLIENT' });
      (mockedPrisma.profile.findFirst as jest.Mock).mockResolvedValue(null);
      mockOrder({ userId: 'user-1' });
      await expectHidden(await getPod());
      expectOrderNotQueried();
    });

    it('returns 404 to the assigned driver without looking up the order', async () => {
      setupMocks({ role: 'DRIVER' });
      (mockedPrisma.profile.findFirst as jest.Mock).mockResolvedValue(null);
      mockOrder({ dispatches: [{ driverId: 'user-1' }] });
      await expectHidden(await getPod());
      expectOrderNotQueried();
    });

    it('answers with the same status and body as a missing order', async () => {
      setupMocks({ role: 'CLIENT' });
      (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
      const missingOrder = await getPod();

      setupMocks({ role: 'CLIENT' });
      (mockedPrisma.profile.findFirst as jest.Mock).mockResolvedValue(null);
      mockOrder({ userId: 'user-1' });
      const noProfile = await getPod();

      expect(noProfile.status).toBe(missingOrder.status);
      expect(await noProfile.json()).toEqual(await missingOrder.json());
    });
  });

  it('returns 401 without a session and does not look up the order', async () => {
    setupMocks({ role: 'ADMIN' });
    mockedCreateClient.mockResolvedValue({
      auth: { getUser: jest.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    } as any);
    mockOrder();

    const res = await getPod();

    expect(res.status).toBe(401);
    expect(mockedPrisma.cateringRequest.findFirst).not.toHaveBeenCalled();
    expect(mockedPrisma.onDemand.findFirst).not.toHaveBeenCalled();
  });

  it('looks up only an active caller profile', async () => {
    setupMocks({ role: 'ADMIN' });
    mockOrder();

    await getPod();

    expect(mockedPrisma.profile.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'user-1', deletedAt: null } }),
    );
  });
});

describe('POD GET — request transport', () => {
  // A Bearer token is used when one is sent; the cookie session otherwise.
  // A rejected token is a 401 with no cookie retry.
  const transportGetUser = (cookieUser: { id: string } | null = { id: 'user-1' }) =>
    jest.fn(async (token?: string) => {
      if (token === undefined) {
        return cookieUser
          ? { data: { user: cookieUser }, error: null }
          : { data: { user: null }, error: { message: 'no session' } };
      }
      return token === 'good-token'
        ? { data: { user: { id: 'user-1' } }, error: null }
        : { data: { user: null }, error: { message: 'invalid token' } };
    });

  const getPodWith = async (headers: Record<string, string> = {}) => {
    const { GET } = await importRoute();
    return GET(
      new NextRequest('http://localhost:3000/api/orders/CAT-001/pod', { method: 'GET', headers }),
      { params: Promise.resolve({ order_number: 'CAT-001' }) },
    );
  };

  const useGetUser = (getUser: jest.Mock) =>
    mockedCreateClient.mockResolvedValue({ auth: { getUser } } as any);

  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks({ role: 'ADMIN' });
    (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue({
      id: 'order-123',
      orderNumber: 'CAT-001',
      userId: 'client-owner',
      dispatches: [],
      fileUploads: [],
    });
  });

  it('answers 401 to a rejected Bearer token without trying the cookie session', async () => {
    const getUser = transportGetUser();
    useGetUser(getUser);

    const res = await getPodWith({ authorization: 'Bearer bad-token' });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ success: false, error: 'Unauthorized' });
    expect(getUser).not.toHaveBeenCalledWith();
    expect(mockedPrisma.profile.findFirst).not.toHaveBeenCalled();
    expect(mockedPrisma.cateringRequest.findFirst).not.toHaveBeenCalled();
    expect(mockedPrisma.onDemand.findFirst).not.toHaveBeenCalled();
  });

  it('accepts a valid Bearer token when the cookie session has expired', async () => {
    const getUser = transportGetUser(null);
    useGetUser(getUser);

    const res = await getPodWith({ authorization: 'Bearer good-token' });

    expect(res.status).toBe(200);
    expect(getUser).toHaveBeenCalledWith('good-token');
  });

  it('uses the cookie session when no Authorization header is sent', async () => {
    const getUser = transportGetUser();
    useGetUser(getUser);

    const res = await getPodWith();

    expect(res.status).toBe(200);
    expect(getUser).toHaveBeenCalledWith();
  });

  it('uses the cookie session when the Authorization header is not a Bearer token', async () => {
    const getUser = transportGetUser();
    useGetUser(getUser);

    const res = await getPodWith({ authorization: 'Basic abc' });

    expect(res.status).toBe(200);
    expect(getUser).toHaveBeenCalledTimes(1);
    expect(getUser).toHaveBeenCalledWith();
  });
});

describe('POD DELETE — one specific photo by file id (admin)', () => {
  const pods = [
    { id: 'f3', fileUrl: 'https://cdn/3.jpg', filePath: 'p/3.jpg', uploadedAt: new Date('2026-10-16T10:02:00Z') },
    { id: 'f2', fileUrl: 'https://cdn/2.jpg', filePath: 'p/2.jpg', uploadedAt: new Date('2026-10-16T10:01:00Z') },
    { id: 'f1', fileUrl: 'https://cdn/1.jpg', filePath: 'p/1.jpg', uploadedAt: new Date('2026-10-16T10:00:00Z') },
  ];

  const deleteRequest = (query = '') =>
    new NextRequest(`http://localhost:3000/api/orders/CAT-001/pod${query}`, { method: 'DELETE' });
  const ctx = () => ({ params: Promise.resolve({ order_number: 'CAT-001' }) });

  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks({ role: 'ADMIN' });
    (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue({
      id: 'order-123',
      orderNumber: 'CAT-001',
      fileUploads: pods,
    });
    (mockedPrisma.fileUpload.delete as jest.Mock).mockResolvedValue({});
    const { deletePODImage } = jest.requireMock('@/utils/supabase/storage');
    (deletePODImage as jest.Mock).mockResolvedValue({ success: true });
  });

  it('deletes exactly the photo named by fileUploadId', async () => {
    const { DELETE } = await importRoute();

    const res = await DELETE(deleteRequest('?fileUploadId=f2'), ctx());

    expect(res.status).toBe(200);
    expect(mockedPrisma.fileUpload.delete).toHaveBeenCalledWith({ where: { id: 'f2' } });
    const { deletePODImage } = jest.requireMock('@/utils/supabase/storage');
    expect(deletePODImage).toHaveBeenCalledWith('p/2.jpg');
    const data = await res.json();
    expect(data.deletedFileUploadId).toBe('f2');
    expect(data.remainingPhotos).toBe(2);
  });

  it('without an id keeps the old behaviour: removes the most recent photo', async () => {
    const { DELETE } = await importRoute();

    const res = await DELETE(deleteRequest(), ctx());

    expect(res.status).toBe(200);
    expect(mockedPrisma.fileUpload.delete).toHaveBeenCalledWith({ where: { id: 'f3' } });
    const findArgs = (mockedPrisma.cateringRequest.findFirst as jest.Mock).mock.calls[0][0];
    expect(findArgs.include.fileUploads).toEqual(
      expect.objectContaining({
        where: { category: 'proof_of_delivery' },
        orderBy: { uploadedAt: 'desc' },
      }),
    );
  });

  it('404s an id that is not a proof-of-delivery photo of this order', async () => {
    const { DELETE } = await importRoute();

    const res = await DELETE(deleteRequest('?fileUploadId=someone-elses'), ctx());

    expect(res.status).toBe(404);
    expect(mockedPrisma.fileUpload.delete).not.toHaveBeenCalled();
  });

  it('re-points the deliveries mirror at the newest remaining photo', async () => {
    const { DELETE } = await importRoute();

    await DELETE(deleteRequest('?fileUploadId=f3'), ctx());

    const [sql, urlArg, orderArg] = (mockedPrisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
    expect(sql).toContain('UPDATE deliveries');
    expect(sql).toContain('delivery_photo_url = $1');
    expect(urlArg).toBe('https://cdn/2.jpg');
    expect(orderArg).toBe('CAT-001');
  });

  it('may remove the last remaining photo (existing behaviour) and clears the mirror', async () => {
    (mockedPrisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue({
      id: 'order-123',
      orderNumber: 'CAT-001',
      fileUploads: [pods[2]],
    });
    const { DELETE } = await importRoute();

    const res = await DELETE(deleteRequest('?fileUploadId=f1'), ctx());

    expect(res.status).toBe(200);
    expect((await res.json()).remainingPhotos).toBe(0);
    const [, urlArg] = (mockedPrisma.$executeRawUnsafe as jest.Mock).mock.calls[0];
    expect(urlArg).toBeNull();
  });

  it('still refuses non-admins', async () => {
    setupMocks({ role: 'DRIVER' });
    const { DELETE } = await importRoute();

    const res = await DELETE(deleteRequest('?fileUploadId=f2'), ctx());

    expect(res.status).toBe(403);
    expect(mockedPrisma.fileUpload.delete).not.toHaveBeenCalled();
  });

  it('looks up only an active caller profile', async () => {
    const { DELETE } = await importRoute();

    await DELETE(deleteRequest('?fileUploadId=f2'), ctx());

    expect(mockedPrisma.profile.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'user-1', deletedAt: null } }),
    );
  });

  it('refuses a soft-deleted admin profile and deletes nothing', async () => {
    // The admin row exists only for a lookup that ignores deletedAt.
    const deletedAdmin = { id: 'user-1', type: 'ADMIN', deletedAt: new Date('2026-11-01T00:00:00Z') };
    (mockedPrisma.profile.findUnique as jest.Mock).mockResolvedValue(deletedAdmin);
    (mockedPrisma.profile.findFirst as jest.Mock).mockImplementation(
      async ({ where }: { where?: { deletedAt?: unknown } }) =>
        where && 'deletedAt' in where && where.deletedAt === null ? null : deletedAdmin,
    );
    const { DELETE } = await importRoute();

    const res = await DELETE(deleteRequest('?fileUploadId=f2'), ctx());

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ success: false, error: 'Access denied' });
    expect(mockedPrisma.fileUpload.delete).not.toHaveBeenCalled();
    const { deletePODImage } = jest.requireMock('@/utils/supabase/storage');
    expect(deletePODImage).not.toHaveBeenCalled();
  });
});
