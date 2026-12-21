/**
 * Partner manifest PDFs (contract v0.5, `manifestUrl`).
 *
 * The partner sends a long-lived https link to the order's manifest. We
 * download it after the API response and keep our own copy as a FileUpload
 * row (category 'partner-manifest') in the default `fileUploader` bucket, so
 * it shows up in the order's file list for dispatch and the assigned driver.
 *
 * Each copy's storage path carries a key derived from the link it came from
 * (`manifest-<urlKey>-<ts>.pdf`), so a sync can tell a copy of the order's
 * current link from a copy of an older one. A sync makes sure exactly one
 * copy of the current link exists; copies of other links (or legacy copies
 * without a key) are stale and removed once the current copy is stored.
 *
 * A failed download never fails the order: the link stays on the order
 * (`manifest_url`), and the next update or the confirm retries it.
 *
 * Outbound safety, since the URL comes from a partner request:
 *   - https only, no credentials in the URL, SSRF guard on every hop
 *   - optional host allowlist (PARTNER_MANIFEST_ALLOWED_HOSTS) on every hop
 *   - DNS is checked on the connection itself: the socket's lookup rejects
 *     the host when any answer is a private address, so a host cannot
 *     answer differently between a check and the connect (rebinding)
 *   - redirects followed by hand, at most 3, each one re-checked
 *   - one 15 s budget for DNS, connect and body; 10 MB cap while streaming
 *   - Content-Type application/pdf, application/octet-stream or none, and
 *     the body must start with `%PDF-`
 */

import { createHash } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import { prisma } from '@/lib/db/prisma';
import { checkOutboundUrl, isPrivateAddress } from '@/lib/security/ssrf-guard';
import { STORAGE_BUCKETS } from '@/utils/file-service';
import { createAdminClient } from '@/utils/supabase/server';
import { PARTNER_MANIFEST_CATEGORY } from '@/types/partner-order';

export const MANIFEST_MAX_BYTES = 10 * 1024 * 1024;
export const MANIFEST_TIMEOUT_MS = 15_000;
export const MANIFEST_MAX_REDIRECTS = 3;

const PDF_SIGNATURE = Buffer.from('%PDF-');
const ACCEPTED_CONTENT_TYPES = new Set(['application/pdf', 'application/octet-stream', '']);

/** The parts of an http.IncomingMessage the download reads. */
export interface ManifestResponse extends AsyncIterable<Buffer | Uint8Array | string> {
  statusCode?: number;
  headers: Record<string, string | string[] | undefined>;
  destroy(error?: Error): unknown;
}

export interface ManifestRequestOptions {
  headers: Record<string, string>;
  /** Pinned lookup: resolves and vets the host on the actual connection. */
  lookup: LookupFunction;
  signal: AbortSignal;
}

/** Opens one GET and resolves with the response head; the body is streamed. */
export type ManifestRequest = (url: URL, options: ManifestRequestOptions) => Promise<ManifestResponse>;

export type ManifestResolver = (
  hostname: string,
) => Promise<ReadonlyArray<{ address: string; family: number }>>;

export interface ManifestDeps {
  request?: ManifestRequest;
  resolve?: ManifestResolver;
  /** Overrides PARTNER_MANIFEST_ALLOWED_HOSTS. Empty = no allowlist. */
  allowedHosts?: string[];
  timeoutMs?: number;
}

export type ManifestDownload = { ok: true; bytes: Buffer } | { ok: false; reason: string };

export type ManifestSyncResult =
  | { status: 'stored'; fileId: string }
  | { status: 'skipped'; reason: 'order-not-found' | 'superseded' | 'already-stored' }
  | { status: 'failed'; reason: string };

/** Parse PARTNER_MANIFEST_ALLOWED_HOSTS (comma-separated host names). */
export function parseAllowedManifestHosts(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host.length > 0);
}

/** First 16 hex characters of sha256(link): names which link a stored copy came from. */
export function manifestUrlKey(sourceUrl: string): string {
  return createHash('sha256').update(sourceUrl).digest('hex').slice(0, 16);
}

/** Link key of a stored copy, or null for a legacy path without one. */
function copyKey(filePath: string | null): string | null {
  return filePath?.match(/\/manifest-([0-9a-f]{16})-\d+\.pdf$/)?.[1] ?? null;
}

/**
 * True when the stored copy at `filePath` was downloaded from `sourceUrl`.
 * Readers use it to treat only a copy of the order's current link as the
 * manifest: after a failed replace, the copy of the old link is still stored.
 */
export function isCopyOfLink(filePath: string | null, sourceUrl: string | null): boolean {
  if (!sourceUrl) return false;
  const key = copyKey(filePath);
  return key !== null && key === manifestUrlKey(sourceUrl);
}

// ---------------------------------------------------------------------
// Download
// ---------------------------------------------------------------------

const defaultResolve: ManifestResolver = (hostname) =>
  dnsLookup(hostname, { all: true, verbatim: true });

const httpsRequest: ManifestRequest = (url, { headers, lookup, signal }) =>
  new Promise((resolve, reject) => {
    // agent: false — a fresh connection per hop, never a pooled socket
    // that was opened for another address.
    const req = https.request(url, { method: 'GET', headers, lookup, signal, agent: false }, resolve);
    req.on('error', reject);
    req.end();
  });

/**
 * A socket `lookup` that resolves the host and fails the connection when any
 * answer is a private address. Handles both callback shapes Node uses: one
 * address, or every address when called with `{ all: true }` (Node 20's
 * autoSelectFamily).
 */
export function createPinnedLookup(resolve: ManifestResolver): LookupFunction {
  const lookup = (
    hostname: string,
    options: unknown,
    callback: (err: NodeJS.ErrnoException | null, address?: unknown, family?: number) => void,
  ): void => {
    const opts = (typeof options === 'object' && options !== null ? options : {}) as {
      all?: boolean;
      family?: number | string;
    };
    const rawFamily = typeof options === 'number' ? options : opts.family;
    const family = rawFamily === 'IPv4' ? 4 : rawFamily === 'IPv6' ? 6 : rawFamily;

    resolve(hostname)
      .then((answers) => {
        if (answers.some((answer) => isPrivateAddress(answer.address))) {
          throw new Error(`Host ${hostname} resolves to a private address`);
        }
        const usable =
          family === 4 || family === 6 ? answers.filter((a) => a.family === family) : [...answers];
        const first = usable[0];
        if (!first) throw new Error(`DNS lookup returned no usable address for ${hostname}`);
        if (opts.all) {
          callback(null, usable.map((a) => ({ address: a.address, family: a.family })));
        } else {
          callback(null, first.address, first.family);
        }
      })
      .catch((error: unknown) => {
        const err = (error instanceof Error ? error : new Error(String(error))) as NodeJS.ErrnoException;
        callback(err, opts.all ? [] : '', 0);
      });
  };
  return lookup as unknown as LookupFunction;
}

function hostAllowed(host: string, allowedHosts: string[]): boolean {
  if (allowedHosts.length === 0) return true;
  return allowedHosts.some((entry) => host === entry || host.endsWith(`.${entry}`));
}

/** Checks every hop runs before connecting; DNS is vetted later, on the socket. */
function checkHop(url: URL, allowedHosts: string[]): string | null {
  const guard = checkOutboundUrl(url.toString(), { requireHttps: true });
  if (!guard.ok) return guard.reason ?? 'URL rejected';
  if (url.username || url.password) return 'URL must not carry credentials';
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostAllowed(host, allowedHosts)) return `Host not in the manifest allowlist: ${host}`;
  return null;
}

function header(res: ManifestResponse, name: string): string {
  const value = res.headers[name];
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

/** Reads the body, or returns null as soon as it passes the size cap. */
async function readCapped(res: ManifestResponse): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of res) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MANIFEST_MAX_BYTES) return null;
    chunks.push(buf);
  }
  return Buffer.concat(chunks, total);
}

async function fetchWithRedirects(
  sourceUrl: string,
  ctx: { request: ManifestRequest; lookup: LookupFunction; allowedHosts: string[]; signal: AbortSignal },
): Promise<ManifestDownload> {
  let url: URL;
  try {
    url = new URL(sourceUrl);
  } catch {
    return { ok: false, reason: 'Invalid manifest URL' };
  }

  for (let hop = 0; hop <= MANIFEST_MAX_REDIRECTS; hop++) {
    const rejection = checkHop(url, ctx.allowedHosts);
    if (rejection) return { ok: false, reason: rejection };

    const res = await ctx.request(url, {
      headers: { Accept: 'application/pdf, application/octet-stream;q=0.9' },
      lookup: ctx.lookup,
      signal: ctx.signal,
    });

    try {
      if (ctx.signal.aborted) return { ok: false, reason: 'Manifest download aborted' };
      const status = res.statusCode ?? 0;

      if (status >= 300 && status < 400) {
        const location = header(res, 'location');
        if (!location) return { ok: false, reason: `Redirect ${status} without a Location` };
        url = new URL(location, url);
        continue;
      }
      if (status < 200 || status >= 300) {
        return { ok: false, reason: `Manifest download answered HTTP ${status}` };
      }

      const contentType = header(res, 'content-type').split(';')[0]!.trim().toLowerCase();
      if (!ACCEPTED_CONTENT_TYPES.has(contentType)) {
        return { ok: false, reason: `Unexpected content type: ${contentType}` };
      }

      const declared = Number(header(res, 'content-length'));
      if (Number.isFinite(declared) && declared > MANIFEST_MAX_BYTES) {
        return { ok: false, reason: `Manifest too large: ${declared} bytes` };
      }

      const bytes = await readCapped(res);
      if (!bytes) return { ok: false, reason: `Manifest too large: over ${MANIFEST_MAX_BYTES} bytes` };
      if (!bytes.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE)) {
        return { ok: false, reason: 'Downloaded file is not a PDF' };
      }
      return { ok: true, bytes };
    } finally {
      // Close the response on every path: redirects, rejections, success.
      res.destroy();
    }
  }
  return { ok: false, reason: `Too many redirects (more than ${MANIFEST_MAX_REDIRECTS})` };
}

/** Download a manifest PDF with the checks listed at the top of this file. Never throws. */
export async function downloadManifestPdf(
  sourceUrl: string,
  deps: ManifestDeps = {},
): Promise<ManifestDownload> {
  const timeoutMs = deps.timeoutMs ?? MANIFEST_TIMEOUT_MS;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  // One budget for DNS + connect + body. The race returns even when a stage
  // ignores the abort signal (a DNS lookup that never answers).
  const deadline = new Promise<ManifestDownload>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ ok: false, reason: `Manifest download timed out after ${timeoutMs} ms` });
    }, timeoutMs);
  });

  const work = fetchWithRedirects(sourceUrl, {
    request: deps.request ?? httpsRequest,
    lookup: createPinnedLookup(deps.resolve ?? defaultResolve),
    allowedHosts:
      deps.allowedHosts ?? parseAllowedManifestHosts(process.env.PARTNER_MANIFEST_ALLOWED_HOSTS),
    signal: controller.signal,
  }).catch(
    (error: unknown): ManifestDownload => ({
      ok: false,
      reason: `Manifest download failed: ${errorMessage(error)}`,
    }),
  );

  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------
// Stored copy
// ---------------------------------------------------------------------

type ManifestStorage = {
  upload(
    path: string,
    body: Buffer,
    options: { contentType: string; upsert: boolean },
  ): Promise<{ error: { message: string } | null }>;
  remove(paths: string[]): Promise<{ error: { message: string } | null }>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
};

async function manifestStorage(): Promise<ManifestStorage> {
  return (await createAdminClient()).storage.from(STORAGE_BUCKETS.DEFAULT) as unknown as ManifestStorage;
}

function readLiveOrder(orderId: string) {
  return prisma.cateringRequest.findFirst({
    where: { id: orderId, deletedAt: null },
    select: { id: true, userId: true, orderNumber: true, manifestUrl: true },
  });
}

function listCopies(orderId: string) {
  return prisma.fileUpload.findMany({
    where: { cateringRequestId: orderId, category: PARTNER_MANIFEST_CATEGORY },
    select: { id: true, filePath: true, uploadedAt: true },
  });
}

async function removeObjects(orderId: string, storage: ManifestStorage, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  try {
    const { error } = await storage.remove(paths);
    if (error) console.warn(`[partner-manifest] order ${orderId}: storage objects not removed: ${error.message}`);
  } catch (error) {
    console.warn(`[partner-manifest] order ${orderId}: storage objects not removed: ${errorMessage(error)}`);
  }
}

/**
 * Converge the order on one copy of its current link: read the order and its
 * copies fresh, keep the newest copy of the current link (uploadedAt desc,
 * then id desc, so concurrent syncs pick the same keeper), and delete every
 * other copy — rows first, then storage objects. Returns the keeper's id.
 */
async function pruneCopies(orderId: string, storage: ManifestStorage | null): Promise<string | null> {
  const order = await readLiveOrder(orderId);
  if (!order?.manifestUrl) return null; // deleted order or no link: leave files alone
  const currentKey = manifestUrlKey(order.manifestUrl);

  const copies = await listCopies(orderId);
  const keeper =
    copies
      .filter((copy) => copyKey(copy.filePath) === currentKey)
      .sort(
        (a, b) =>
          b.uploadedAt.getTime() - a.uploadedAt.getTime() || (b.id > a.id ? 1 : b.id < a.id ? -1 : 0),
      )[0] ?? null;
  const stale = copies.filter((copy) => copy.id !== keeper?.id);
  if (stale.length === 0) return keeper?.id ?? null;

  await prisma.fileUpload.deleteMany({ where: { id: { in: stale.map((copy) => copy.id) } } });
  const paths = stale.map((copy) => copy.filePath).filter((p): p is string => Boolean(p));
  await removeObjects(orderId, storage ?? (await manifestStorage()), paths);
  return keeper?.id ?? null;
}

/**
 * Make sure the order holds one stored copy of `sourceUrl`, its current
 * manifest link. Skips when the order is gone (soft-deleted), when a later
 * update already changed the link, or when a copy of this link is stored.
 * Never throws: failures are logged and returned, and the order keeps its
 * link for the next retry.
 */
export async function syncPartnerManifest(
  params: { orderId: string; sourceUrl: string },
  deps: ManifestDeps = {},
): Promise<ManifestSyncResult> {
  const { orderId, sourceUrl } = params;
  const urlKey = manifestUrlKey(sourceUrl);
  try {
    const order = await readLiveOrder(orderId);
    if (!order) return { status: 'skipped', reason: 'order-not-found' };
    if (order.manifestUrl !== sourceUrl) return { status: 'skipped', reason: 'superseded' };

    const copies = await listCopies(orderId);
    if (copies.some((copy) => copyKey(copy.filePath) === urlKey)) {
      return { status: 'skipped', reason: 'already-stored' };
    }

    const download = await downloadManifestPdf(sourceUrl, deps);
    if (!download.ok) return logFailure(orderId, download.reason);

    const storage = await manifestStorage();
    const filePath = `catering/${orderId}/manifest-${urlKey}-${Date.now()}.pdf`;
    const { error: uploadError } = await storage.upload(filePath, download.bytes, {
      contentType: 'application/pdf',
      upsert: false,
    });
    if (uploadError) return logFailure(orderId, `Storage upload failed: ${uploadError.message}`);

    // The link may have changed while we downloaded; that copy is no longer wanted.
    const current = await readLiveOrder(orderId);
    if (current?.manifestUrl !== sourceUrl) {
      await removeObjects(orderId, storage, [filePath]);
      return { status: 'skipped', reason: 'superseded' };
    }

    let fileId: string;
    try {
      const {
        data: { publicUrl },
      } = storage.getPublicUrl(filePath);
      const file = await prisma.fileUpload.create({
        data: {
          userId: order.userId,
          cateringRequestId: orderId,
          category: PARTNER_MANIFEST_CATEGORY,
          fileName: `${order.orderNumber}-manifest.pdf`,
          fileType: 'application/pdf',
          fileSize: download.bytes.byteLength,
          fileUrl: publicUrl,
          filePath,
        },
      });
      fileId = file.id;
    } catch (error) {
      await removeObjects(orderId, storage, [filePath]);
      return logFailure(orderId, `Manifest row not written: ${errorMessage(error)}`);
    }

    const keeperId = await pruneCopies(orderId, storage);
    if (keeperId) return { status: 'stored', fileId: keeperId };
    return { status: 'skipped', reason: 'superseded' };
  } catch (error) {
    return logFailure(orderId, errorMessage(error));
  }
}

function logFailure(orderId: string, reason: string): ManifestSyncResult {
  console.error(`[partner-manifest] order ${orderId}: manifest not stored: ${reason}`);
  return { status: 'failed', reason };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
