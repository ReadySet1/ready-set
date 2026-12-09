/**
 * Partner order fields (Partner Order API contract v0.5) shared by the
 * server routes and the admin / driver views. Client-safe: no server imports.
 */

/** FileUpload.category of our stored copy of a partner's manifest PDF. */
export const PARTNER_MANIFEST_CATEGORY = 'partner-manifest';

/**
 * Signed URL of the stored copy of the order's current manifest link, from
 * the `/api/orders/{orderNumber}/files` response. The route marks each copy
 * with `isCurrentManifest`; a copy of an older link (left after a failed
 * replace) is never returned.
 */
export function currentManifestFileUrl(files: readonly unknown[]): string | null {
  for (const file of files) {
    if (typeof file !== 'object' || file === null) continue;
    const { category, isCurrentManifest, fileUrl } = file as Record<string, unknown>;
    if (
      category === PARTNER_MANIFEST_CATEGORY &&
      isCurrentManifest === true &&
      typeof fileUrl === 'string' &&
      fileUrl.length > 0
    ) {
      return fileUrl;
    }
  }
  return null;
}

/**
 * One manifest line, as stored in `catering_requests.partner_items`. A type
 * alias, not an interface, so it stays assignable to Prisma's Json input.
 */
export type PartnerOrderItem = {
  quantity: number;
  name: string;
};

/**
 * Read `partner_items` (a Json column) defensively: keeps only well-formed
 * lines and returns an empty list for anything else.
 */
export function parsePartnerItems(value: unknown): PartnerOrderItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((line) => {
    if (!line || typeof line !== 'object') return [];
    const { quantity, name } = line as { quantity?: unknown; name?: unknown };
    if (typeof quantity !== 'number' || !Number.isFinite(quantity)) return [];
    if (typeof name !== 'string' || name.trim().length === 0) return [];
    return [{ quantity, name }];
  });
}

/** Phone number for reading: (415) 555-0199 for US numbers, as sent otherwise. */
export function formatPhoneForDisplay(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (national.length !== 10) return phone.trim();
  return `(${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`;
}

/**
 * `sms:` link that opens a text to the check-in number with the code filled
 * in. Only digits go in the link, plus a leading + for international numbers.
 */
export function checkInSmsHref(phone: string, code: string): string {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, '');
  return `sms:${trimmed.startsWith('+') ? '+' : ''}${digits}?body=${encodeURIComponent(code)}`;
}
