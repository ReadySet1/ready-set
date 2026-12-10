/**
 * SSRF guard for outbound HTTP requests.
 *
 * Blocks loopback, link-local, RFC1918 private ranges, and (in production)
 * non-https URLs. Use before any fetch whose URL comes from configuration
 * the application doesn't fully control (env vars, DB-backed partner
 * registry, etc.) so a misconfigured row can't pivot into internal services.
 *
 * This is a hostname/IP-literal check. It does NOT resolve DNS — a hostname
 * that resolves to a private IP at request time will pass; pair with a
 * resolving check at the network layer if that threat model matters.
 */

const PRIVATE_LITERAL_BLOCKLIST = new Set<string>([
  '0.0.0.0',
  '127.0.0.1',
  '::1',
  '::',
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
]);

function isPrivateIPv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  if (parts.some((p) => !/^\d{1,3}$/.test(p))) return false;
  const octets = parts.map((p) => Number(p));
  if (octets.some((o) => o > 255)) return false;
  const [a, b, c] = octets as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local, cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol assignments
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved + broadcast
  return false;
}

/**
 * Parse an IPv6 literal (no brackets, optional dotted IPv4 tail) into its
 * eight 16-bit groups. Returns null for anything that is not an IPv6 address,
 * hostnames included.
 */
function parseIPv6(host: string): number[] | null {
  let text = host.toLowerCase();
  if (!text.includes(':')) return null;
  const zone = text.indexOf('%');
  if (zone !== -1) text = text.slice(0, zone);

  // A dotted IPv4 tail (::ffff:1.2.3.4) becomes two hex groups.
  const dotted = text.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted) {
    const octets = dotted[2]!.split('.').map(Number);
    if (octets.some((o) => o > 255)) return null;
    const [a, b, c, d] = octets as [number, number, number, number];
    text = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }

  const halves = text.split('::');
  if (halves.length > 2) return null;
  const toGroups = (part: string) => (part === '' ? [] : part.split(':'));
  const head = toGroups(halves[0]!);
  const tail = halves.length === 2 ? toGroups(halves[1]!) : [];
  if (halves.length === 1 && head.length !== 8) return null;
  if (halves.length === 2 && head.length + tail.length > 7) return null;

  const fill = new Array<string>(8 - head.length - tail.length).fill('0');
  const groups = [...head, ...(halves.length === 2 ? fill : []), ...tail];
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => parseInt(g, 16));
}

/** Dotted IPv4 from two 16-bit groups. */
function ipv4FromGroups(hi: number, lo: number): string {
  return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
}

function isPrivateIPv6(host: string): boolean {
  const g = parseIPv6(host.replace(/^\[|\]$/g, ''));
  if (!g) return false;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = g as [
    number, number, number, number, number, number, number, number,
  ];

  // ::/96 — unspecified, loopback and the deprecated IPv4-compatible form.
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
    if (h6 === 0 && (h7 === 0 || h7 === 1)) return true;
    return isPrivateIPv4(ipv4FromGroups(h6, h7));
  }
  // ::ffff:0:0/96 — IPv4-mapped. The WHATWG URL parser normalizes
  // [::ffff:127.0.0.1] to [::ffff:7f00:1], so both forms land here.
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
    return isPrivateIPv4(ipv4FromGroups(h6, h7));
  }
  if (h0 === 0x64 && h1 === 0xff9b && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
    return true; // 64:ff9b::/96 NAT64: reaches IPv4 space through a translator
  }
  if (h0 === 0x64 && h1 === 0xff9b && h2 === 1) return true; // 64:ff9b:1::/48 local-use NAT64 (RFC 8215)
  if (h0 === 0x2001 && h1 === 0) return true; // 2001::/32 Teredo tunnels to an embedded IPv4
  if (h0 === 0x2002) return isPrivateIPv4(ipv4FromGroups(h1, h2)); // 6to4 embeds an IPv4
  if ((h0 & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((h0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((h0 & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (deprecated)
  if ((h0 & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

/**
 * True when a bare IP address (as returned by a DNS lookup) points into
 * loopback, link-local, private or otherwise non-public space. Pair with
 * `checkOutboundUrl` when the hostname itself must be resolved first.
 */
export function isPrivateAddress(ip: string): boolean {
  const host = ip.trim().toLowerCase();
  if (PRIVATE_LITERAL_BLOCKLIST.has(host)) return true;
  if (host.includes(':')) return isPrivateIPv6(host);
  return isPrivateIPv4(host);
}

export interface SsrfGuardOptions {
  requireHttps?: boolean;
}

export interface SsrfCheckResult {
  ok: boolean;
  reason?: string;
}

export function checkOutboundUrl(
  rawUrl: string,
  opts: SsrfGuardOptions = {}
): SsrfCheckResult {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Invalid URL' };
  }

  const requireHttps = opts.requireHttps ?? process.env.NODE_ENV === 'production';

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: `Protocol not allowed: ${parsed.protocol}` };
  }

  if (requireHttps && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'HTTPS required in production' };
  }

  const host = parsed.hostname.toLowerCase();

  if (PRIVATE_LITERAL_BLOCKLIST.has(host)) {
    return { ok: false, reason: `Blocked host: ${host}` };
  }

  if (isPrivateIPv4(host)) {
    return { ok: false, reason: `Private IPv4 address: ${host}` };
  }

  if (isPrivateIPv6(host)) {
    return { ok: false, reason: `Private IPv6 address: ${host}` };
  }

  return { ok: true };
}

/**
 * Throws if the URL fails the SSRF check. Convenience wrapper for callers
 * that want to fail fast.
 */
export function assertSafeOutboundUrl(rawUrl: string, opts?: SsrfGuardOptions): void {
  const result = checkOutboundUrl(rawUrl, opts);
  if (!result.ok) {
    throw new Error(`Outbound URL rejected by SSRF guard: ${result.reason}`);
  }
}
