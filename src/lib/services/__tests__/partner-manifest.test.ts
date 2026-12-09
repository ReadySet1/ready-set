// Partner manifest download + storage. No real network, DNS or storage:
// the HTTPS transport and the DNS resolver are injected, Prisma and
// Supabase are mocked.

import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

const mockUpload = jest.fn();
const mockRemove = jest.fn();
const mockGetPublicUrl = jest.fn();
const mockStorageFrom = jest.fn(() => ({
  upload: mockUpload,
  remove: mockRemove,
  getPublicUrl: mockGetPublicUrl,
}));

jest.mock('@/utils/supabase/server', () => ({
  createAdminClient: jest.fn(async () => ({ storage: { from: mockStorageFrom } })),
}));

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    cateringRequest: { findFirst: jest.fn() },
    fileUpload: { findMany: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { PARTNER_MANIFEST_CATEGORY } from '@/types/partner-order';
import {
  createPinnedLookup,
  downloadManifestPdf,
  manifestUrlKey,
  parseAllowedManifestHosts,
  syncPartnerManifest,
  MANIFEST_MAX_BYTES,
  type ManifestDeps,
  type ManifestRequest,
  type ManifestResolver,
} from '../partner-manifest';

const PDF_BYTES = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
const SOURCE_URL = 'https://files.catercow.com/manifests/362704.pdf';
const ORDER_ID = '123e4567-e89b-12d3-a456-426614174000';

const keyOf = (url: string) => createHash('sha256').update(url).digest('hex').slice(0, 16);

type FakeResponse = Readable & { statusCode: number; headers: Record<string, string> };

function fakeResponse(
  opts: { status?: number; headers?: Record<string, string>; chunks?: Buffer[] } = {},
): FakeResponse {
  const res = Readable.from(opts.chunks ?? [PDF_BYTES]) as FakeResponse;
  res.statusCode = opts.status ?? 200;
  res.headers = opts.headers ?? { 'content-type': 'application/pdf' };
  jest.spyOn(res, 'destroy');
  return res;
}

/**
 * Fake HTTPS transport that behaves like node:https with our `lookup`: it
 * resolves the host through the pinned lookup before "connecting", and
 * fails the request when the lookup rejects the address.
 */
function transport(...responses: FakeResponse[]) {
  const queue = [...responses];
  return jest.fn<ReturnType<ManifestRequest>, Parameters<ManifestRequest>>(
    (url, options) =>
      new Promise((resolve, reject) => {
        options.lookup(url.hostname, { all: true }, (err) => {
          if (err) return reject(err);
          const next = queue.shift();
          if (!next) return reject(new Error('no more fake responses'));
          resolve(next);
        });
      }),
  );
}

const publicResolver: ManifestResolver = jest.fn(async () => [{ address: '93.184.216.34', family: 4 }]);

function deps(overrides: Partial<ManifestDeps> = {}): ManifestDeps {
  return {
    request: transport(fakeResponse()),
    resolve: publicResolver,
    allowedHosts: [],
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUpload.mockResolvedValue({ data: { path: 'x' }, error: null });
  mockRemove.mockResolvedValue({ data: [], error: null });
  mockGetPublicUrl.mockReturnValue({ data: { publicUrl: 'https://storage.example/manifest.pdf' } });
});

describe('parseAllowedManifestHosts', () => {
  it('splits, trims and lowercases the env value', () => {
    expect(parseAllowedManifestHosts(' Files.CaterCow.com, s3.amazonaws.com ,,')).toEqual([
      'files.catercow.com',
      's3.amazonaws.com',
    ]);
  });

  it('returns an empty list when unset', () => {
    expect(parseAllowedManifestHosts(undefined)).toEqual([]);
  });
});

describe('createPinnedLookup (runs on the real connection)', () => {
  it('answers the { all: true } callback shape with every address', (done) => {
    const lookup = createPinnedLookup(async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
    ]);
    lookup('files.catercow.com', { all: true }, (err, addresses) => {
      expect(err).toBeNull();
      expect(addresses).toEqual([
        { address: '93.184.216.34', family: 4 },
        { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
      ]);
      done();
    });
  });

  it('answers the single-address callback shape, honouring the requested family', (done) => {
    const lookup = createPinnedLookup(async () => [
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
      { address: '93.184.216.34', family: 4 },
    ]);
    lookup('files.catercow.com', { family: 4 }, (err, address, family) => {
      expect(err).toBeNull();
      expect(address).toBe('93.184.216.34');
      expect(family).toBe(4);
      done();
    });
  });

  it('fails the connection when any answer is private', (done) => {
    const lookup = createPinnedLookup(async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.7', family: 4 },
    ]);
    lookup('files.catercow.com', {}, (err) => {
      expect(err?.message).toMatch(/private/i);
      done();
    });
  });
});

describe('downloadManifestPdf', () => {
  it('returns the PDF bytes for a valid https PDF, sending no credentials', async () => {
    const request = transport(fakeResponse());
    const result = await downloadManifestPdf(SOURCE_URL, deps({ request }));

    expect(result).toEqual({ ok: true, bytes: PDF_BYTES });
    const [url, options] = request.mock.calls[0]!;
    expect(url.toString()).toBe(SOURCE_URL);
    expect(typeof options.lookup).toBe('function');
    const headerNames = Object.keys(options.headers).map((h) => h.toLowerCase());
    expect(headerNames).not.toContain('cookie');
    expect(headerNames).not.toContain('authorization');
  });

  it('rejects a plain http URL without connecting', async () => {
    const request = transport(fakeResponse());
    const result = await downloadManifestPdf('http://files.catercow.com/m.pdf', deps({ request }));
    expect(result.ok).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects a URL that carries credentials', async () => {
    const request = transport(fakeResponse());
    const result = await downloadManifestPdf('https://user:secret@files.catercow.com/m.pdf', deps({ request }));
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/credentials/i) });
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects a host whose address is private when the connection resolves it', async () => {
    const result = await downloadManifestPdf(
      SOURCE_URL,
      deps({ resolve: jest.fn(async () => [{ address: '10.0.0.5', family: 4 }]) }),
    );
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/private/i) });
  });

  it('rejects mixed public and private answers', async () => {
    const result = await downloadManifestPdf(
      SOURCE_URL,
      deps({
        resolve: jest.fn(async () => [
          { address: '93.184.216.34', family: 4 },
          { address: 'fd00::1', family: 6 },
        ]),
      }),
    );
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/private/i) });
  });

  it('enforces the host allowlist only when one is set', async () => {
    const blocked = await downloadManifestPdf(SOURCE_URL, deps({ allowedHosts: ['cdn.other.com'] }));
    expect(blocked).toEqual({ ok: false, reason: expect.stringMatching(/allow/i) });

    const exact = await downloadManifestPdf(SOURCE_URL, deps({ allowedHosts: ['files.catercow.com'] }));
    expect(exact.ok).toBe(true);

    const parent = await downloadManifestPdf(SOURCE_URL, deps({ allowedHosts: ['catercow.com'] }));
    expect(parent.ok).toBe(true);
  });

  it.each([
    ['application/pdf', { 'content-type': 'Application/PDF; name=m.pdf' }],
    ['application/octet-stream', { 'content-type': 'application/octet-stream' }],
    ['no content type', {}],
  ])('accepts %s when the body is a PDF', async (_label, headers) => {
    const result = await downloadManifestPdf(SOURCE_URL, deps({ request: transport(fakeResponse({ headers })) }));
    expect(result.ok).toBe(true);
  });

  it('rejects text/html and closes the response', async () => {
    const res = fakeResponse({ headers: { 'content-type': 'text/html; charset=utf-8' } });
    const result = await downloadManifestPdf(SOURCE_URL, deps({ request: transport(res) }));
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/content type/i) });
    expect(res.destroy).toHaveBeenCalled();
  });

  it('rejects an octet-stream body that is not a PDF', async () => {
    const res = fakeResponse({
      headers: { 'content-type': 'application/octet-stream' },
      chunks: [Buffer.from('PK\u0003\u0004zip')],
    });
    const result = await downloadManifestPdf(SOURCE_URL, deps({ request: transport(res) }));
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/not a PDF/i) });
  });

  it('rejects a declared Content-Length over the 10 MB cap and closes the response', async () => {
    const res = fakeResponse({
      headers: { 'content-type': 'application/pdf', 'content-length': String(MANIFEST_MAX_BYTES + 1) },
    });
    const result = await downloadManifestPdf(SOURCE_URL, deps({ request: transport(res) }));
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/too large/i) });
    expect(res.destroy).toHaveBeenCalled();
  });

  it('stops reading a streamed body once it passes the cap and closes the response', async () => {
    const big = Buffer.alloc(MANIFEST_MAX_BYTES);
    PDF_BYTES.copy(big);
    const res = fakeResponse({ chunks: [big, Buffer.alloc(10)] });
    const result = await downloadManifestPdf(SOURCE_URL, deps({ request: transport(res) }));
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/too large/i) });
    expect(res.destroy).toHaveBeenCalled();
  });

  it('rejects a non-2xx response and closes it', async () => {
    const res = fakeResponse({ status: 404 });
    const result = await downloadManifestPdf(SOURCE_URL, deps({ request: transport(res) }));
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/404/) });
    expect(res.destroy).toHaveBeenCalled();
  });

  it('returns a failure instead of throwing when the transport errors', async () => {
    const request = jest.fn(async () => {
      throw new Error('ECONNRESET');
    });
    const result = await downloadManifestPdf(SOURCE_URL, deps({ request }));
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/ECONNRESET/) });
  });

  it('follows a redirect, closes the redirect response and re-checks the new host', async () => {
    const redirect = fakeResponse({ status: 302, headers: { location: 'https://cdn.catercow.com/m.pdf' } });
    const request = transport(redirect, fakeResponse());
    const resolve = jest.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
    const result = await downloadManifestPdf(SOURCE_URL, deps({ request, resolve }));

    expect(result.ok).toBe(true);
    expect(redirect.destroy).toHaveBeenCalled();
    expect(request.mock.calls[1]![0].toString()).toBe('https://cdn.catercow.com/m.pdf');
    expect(resolve).toHaveBeenCalledWith('cdn.catercow.com');
  });

  it('rejects a redirect to a private IP literal without connecting again', async () => {
    const request = transport(
      fakeResponse({ status: 301, headers: { location: 'https://169.254.169.254/latest' } }),
    );
    const result = await downloadManifestPdf(SOURCE_URL, deps({ request }));
    expect(result.ok).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('rejects a redirect to a host that resolves to a private address', async () => {
    const request = transport(
      fakeResponse({ status: 302, headers: { location: 'https://internal.catercow.com/m.pdf' } }),
      fakeResponse(),
    );
    const resolve = jest.fn(async (host: string) =>
      host === 'internal.catercow.com'
        ? [{ address: '192.168.1.20', family: 4 }]
        : [{ address: '93.184.216.34', family: 4 }],
    );
    const result = await downloadManifestPdf(SOURCE_URL, deps({ request, resolve }));
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/private/i) });
  });

  it('gives up after 3 redirects', async () => {
    const hops = Array.from({ length: 4 }, () =>
      fakeResponse({ status: 302, headers: { location: 'https://files.catercow.com/again.pdf' } }),
    );
    const request = transport(...hops);
    const result = await downloadManifestPdf(SOURCE_URL, deps({ request }));
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/redirect/i) });
    expect(request).toHaveBeenCalledTimes(4);
  });

  it('with the real node:https transport, Node calls the pinned lookup and the private answer blocks the connect', async () => {
    // No packet leaves the machine: the resolver answers loopback, which the
    // pinned lookup rejects before the socket connects.
    const resolve = jest.fn(async () => [{ address: '127.0.0.1', family: 4 }]);
    const result = await downloadManifestPdf(SOURCE_URL, { resolve, allowedHosts: [], timeoutMs: 5_000 });

    expect(resolve).toHaveBeenCalledWith('files.catercow.com');
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/private/i) });
  });

  it('times out a DNS lookup that never answers, and aborts the request', async () => {
    const request = transport(fakeResponse());
    const result = await downloadManifestPdf(
      SOURCE_URL,
      deps({ request, resolve: () => new Promise(() => undefined), timeoutMs: 50 }),
    );
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/timed out/i) });
    expect(request.mock.calls[0]![1].signal.aborted).toBe(true);
  });
});

describe('syncPartnerManifest', () => {
  const order = { id: ORDER_ID, userId: 'cc-system-user', orderNumber: 'CC-362704', manifestUrl: SOURCE_URL };
  const copyPath = (url: string, ts: number) => `catering/${ORDER_ID}/manifest-${keyOf(url)}-${ts}.pdf`;

  beforeEach(() => {
    (prisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(order);
    (prisma.fileUpload.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.fileUpload.create as jest.Mock).mockResolvedValue({ id: 'file-new' });
    (prisma.fileUpload.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });
  });

  it('downloads, uploads under a path keyed by the link and attaches the copy', async () => {
    (prisma.fileUpload.findMany as jest.Mock)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'file-new', filePath: copyPath(SOURCE_URL, 1), uploadedAt: new Date() }]);

    const result = await syncPartnerManifest({ orderId: ORDER_ID, sourceUrl: SOURCE_URL }, deps());

    expect(result).toEqual({ status: 'stored', fileId: 'file-new' });
    expect(prisma.cateringRequest.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: ORDER_ID, deletedAt: null } }),
    );
    expect(mockStorageFrom).toHaveBeenCalledWith('fileUploader');
    const [path, bytes, options] = mockUpload.mock.calls[0];
    expect(path).toMatch(new RegExp(`^catering/${ORDER_ID}/manifest-${keyOf(SOURCE_URL)}-\\d+\\.pdf$`));
    expect(manifestUrlKey(SOURCE_URL)).toBe(keyOf(SOURCE_URL));
    expect(Buffer.from(bytes)).toEqual(PDF_BYTES);
    expect(options).toEqual(expect.objectContaining({ contentType: 'application/pdf', upsert: false }));
    expect(prisma.fileUpload.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        cateringRequestId: ORDER_ID,
        userId: 'cc-system-user',
        category: PARTNER_MANIFEST_CATEGORY,
        fileType: 'application/pdf',
        fileSize: PDF_BYTES.byteLength,
        fileName: 'CC-362704-manifest.pdf',
        filePath: path,
        fileUrl: 'https://storage.example/manifest.pdf',
      }),
    });
    expect(prisma.fileUpload.deleteMany).not.toHaveBeenCalled();
  });

  it('skips the download when a copy of the current link is already stored', async () => {
    (prisma.fileUpload.findMany as jest.Mock).mockResolvedValue([
      { id: 'file-cur', filePath: copyPath(SOURCE_URL, 1), uploadedAt: new Date() },
    ]);
    const d = deps();
    const result = await syncPartnerManifest({ orderId: ORDER_ID, sourceUrl: SOURCE_URL }, d);
    expect(result).toEqual({ status: 'skipped', reason: 'already-stored' });
    expect(d.request).not.toHaveBeenCalled();
  });

  it('replaces a copy of an older link: downloads the current one, then removes the old', async () => {
    const OLD_URL = 'https://files.catercow.com/manifests/362704-old.pdf';
    const oldCopy = { id: 'file-old', filePath: copyPath(OLD_URL, 1), uploadedAt: new Date('2026-12-01') };
    (prisma.fileUpload.findMany as jest.Mock)
      .mockResolvedValueOnce([oldCopy])
      .mockResolvedValueOnce([
        oldCopy,
        { id: 'file-new', filePath: copyPath(SOURCE_URL, 2), uploadedAt: new Date('2026-12-08') },
      ]);

    const result = await syncPartnerManifest({ orderId: ORDER_ID, sourceUrl: SOURCE_URL }, deps());

    expect(result).toEqual({ status: 'stored', fileId: 'file-new' });
    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(prisma.fileUpload.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['file-old'] } } });
    expect(mockRemove).toHaveBeenCalledWith([oldCopy.filePath]);
    const createOrder = (prisma.fileUpload.create as jest.Mock).mock.invocationCallOrder[0]!;
    const deleteOrder = (prisma.fileUpload.deleteMany as jest.Mock).mock.invocationCallOrder[0]!;
    const removeOrder = mockRemove.mock.invocationCallOrder[0]!;
    expect(createOrder).toBeLessThan(deleteOrder);
    expect(deleteOrder).toBeLessThan(removeOrder);
  });

  it('treats a legacy copy without a link key as stale', async () => {
    const legacy = { id: 'file-legacy', filePath: `catering/${ORDER_ID}/manifest-1700000000000.pdf`, uploadedAt: new Date() };
    (prisma.fileUpload.findMany as jest.Mock)
      .mockResolvedValueOnce([legacy])
      .mockResolvedValueOnce([legacy, { id: 'file-new', filePath: copyPath(SOURCE_URL, 2), uploadedAt: new Date() }]);

    const result = await syncPartnerManifest({ orderId: ORDER_ID, sourceUrl: SOURCE_URL }, deps());

    expect(result).toEqual({ status: 'stored', fileId: 'file-new' });
    expect(prisma.fileUpload.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['file-legacy'] } } });
  });

  it('keeps only the newest copy of the current link when two syncs overlapped', async () => {
    (prisma.fileUpload.findMany as jest.Mock)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'file-other', filePath: copyPath(SOURCE_URL, 1), uploadedAt: new Date('2026-12-08T10:00:00Z') },
        { id: 'file-new', filePath: copyPath(SOURCE_URL, 2), uploadedAt: new Date('2026-12-08T10:00:05Z') },
      ]);

    const result = await syncPartnerManifest({ orderId: ORDER_ID, sourceUrl: SOURCE_URL }, deps());

    expect(result).toEqual({ status: 'stored', fileId: 'file-new' });
    expect(prisma.fileUpload.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['file-other'] } } });
    expect(mockRemove).toHaveBeenCalledWith([copyPath(SOURCE_URL, 1)]);
  });

  it('breaks an uploadedAt tie by id, so concurrent syncs agree on the keeper', async () => {
    const at = new Date('2026-12-08T10:00:00Z');
    (prisma.fileUpload.findMany as jest.Mock)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'file-a', filePath: copyPath(SOURCE_URL, 1), uploadedAt: at },
        { id: 'file-b', filePath: copyPath(SOURCE_URL, 2), uploadedAt: at },
      ]);
    (prisma.fileUpload.create as jest.Mock).mockResolvedValue({ id: 'file-a' });

    const result = await syncPartnerManifest({ orderId: ORDER_ID, sourceUrl: SOURCE_URL }, deps());

    expect(result).toEqual({ status: 'stored', fileId: 'file-b' });
    expect(prisma.fileUpload.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['file-a'] } } });
  });

  it('drops the uploaded object, and writes no row, when the link changed during the download', async () => {
    (prisma.cateringRequest.findFirst as jest.Mock)
      .mockResolvedValueOnce(order)
      .mockResolvedValue({ ...order, manifestUrl: 'https://files.catercow.com/manifests/newer.pdf' });

    const result = await syncPartnerManifest({ orderId: ORDER_ID, sourceUrl: SOURCE_URL }, deps());

    expect(result).toEqual({ status: 'skipped', reason: 'superseded' });
    expect(prisma.fileUpload.create).not.toHaveBeenCalled();
    const uploadedPath = mockUpload.mock.calls[0][0];
    expect(mockRemove).toHaveBeenCalledWith([uploadedPath]);
  });

  it('drops the uploaded object when writing the row fails', async () => {
    (prisma.fileUpload.create as jest.Mock).mockRejectedValue(new Error('insert failed'));

    const result = await syncPartnerManifest({ orderId: ORDER_ID, sourceUrl: SOURCE_URL }, deps());

    expect(result).toEqual({ status: 'failed', reason: expect.stringMatching(/insert failed/) });
    const uploadedPath = mockUpload.mock.calls[0][0];
    expect(mockRemove).toHaveBeenCalledWith([uploadedPath]);
  });

  it('skips a soft-deleted or missing order', async () => {
    (prisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue(null);
    const d = deps();
    const result = await syncPartnerManifest({ orderId: ORDER_ID, sourceUrl: SOURCE_URL }, d);
    expect(result).toEqual({ status: 'skipped', reason: 'order-not-found' });
    expect(d.request).not.toHaveBeenCalled();
  });

  it('skips when a later update already changed the manifest URL', async () => {
    (prisma.cateringRequest.findFirst as jest.Mock).mockResolvedValue({
      ...order,
      manifestUrl: 'https://files.catercow.com/manifests/newer.pdf',
    });
    const d = deps();
    const result = await syncPartnerManifest({ orderId: ORDER_ID, sourceUrl: SOURCE_URL }, d);
    expect(result).toEqual({ status: 'skipped', reason: 'superseded' });
    expect(d.request).not.toHaveBeenCalled();
  });

  it('keeps the old copy and reports failure when the download fails', async () => {
    (prisma.fileUpload.findMany as jest.Mock).mockResolvedValue([
      { id: 'file-old', filePath: copyPath('https://files.catercow.com/old.pdf', 1), uploadedAt: new Date() },
    ]);
    const result = await syncPartnerManifest(
      { orderId: ORDER_ID, sourceUrl: SOURCE_URL },
      deps({ request: transport(fakeResponse({ status: 500 })) }),
    );

    expect(result.status).toBe('failed');
    expect(mockUpload).not.toHaveBeenCalled();
    expect(prisma.fileUpload.deleteMany).not.toHaveBeenCalled();
  });

  it('reports failure without writing a row when the storage upload fails', async () => {
    mockUpload.mockResolvedValue({ data: null, error: { message: 'bucket unavailable' } });
    const result = await syncPartnerManifest({ orderId: ORDER_ID, sourceUrl: SOURCE_URL }, deps());

    expect(result).toEqual({ status: 'failed', reason: expect.stringMatching(/bucket unavailable/) });
    expect(prisma.fileUpload.create).not.toHaveBeenCalled();
  });

  it('never throws, even when the database read fails', async () => {
    (prisma.cateringRequest.findFirst as jest.Mock).mockRejectedValue(new Error('db down'));
    await expect(
      syncPartnerManifest({ orderId: ORDER_ID, sourceUrl: SOURCE_URL }, deps()),
    ).resolves.toEqual({ status: 'failed', reason: expect.stringMatching(/db down/) });
  });
});
