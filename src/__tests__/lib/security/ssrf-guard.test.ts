// src/__tests__/lib/security/ssrf-guard.test.ts

import {
  checkOutboundUrl,
  assertSafeOutboundUrl,
  isPrivateAddress,
} from '@/lib/security/ssrf-guard';

describe('checkOutboundUrl', () => {
  const ORIGINAL_ENV = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = ORIGINAL_ENV;
  });

  describe('public hostnames', () => {
    it('allows public https URLs', () => {
      expect(checkOutboundUrl('https://api.catervalley.com/webhook')).toEqual({ ok: true });
      expect(checkOutboundUrl('https://api.catercow.com/v1/webhooks/readyset')).toEqual({
        ok: true,
      });
    });

    it('allows http URLs in non-production', () => {
      process.env.NODE_ENV = 'development';
      expect(checkOutboundUrl('http://api.example.com/webhook')).toEqual({ ok: true });
    });
  });

  describe('blocked literals', () => {
    it.each(['localhost', '127.0.0.1', '0.0.0.0', '::1'])('rejects %s', (host) => {
      const result = checkOutboundUrl(`https://${host.includes(':') ? `[${host}]` : host}/x`);
      expect(result.ok).toBe(false);
    });

    it('rejects metadata.google.internal (cloud SSRF target)', () => {
      const result = checkOutboundUrl('http://metadata.google.internal/computeMetadata/v1/');
      expect(result.ok).toBe(false);
    });
  });

  describe('private IPv4 ranges', () => {
    it.each([
      '10.0.0.1',
      '10.255.255.255',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.0.1',
      '192.168.1.1',
      '169.254.169.254', // AWS metadata
      '100.64.0.1', // CGNAT
    ])('rejects %s', (host) => {
      expect(checkOutboundUrl(`https://${host}/`).ok).toBe(false);
    });

    it('does NOT reject public addresses inside boundary octets', () => {
      expect(checkOutboundUrl('https://172.15.0.1/').ok).toBe(true);
      expect(checkOutboundUrl('https://172.32.0.1/').ok).toBe(true);
      expect(checkOutboundUrl('https://192.169.0.1/').ok).toBe(true);
    });
  });

  describe('IPv4-mapped and -compatible IPv6', () => {
    it.each([
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      '::ffff:192.168.1.1',
      '::ffff:169.254.169.254',
    ])('rejects IPv4-mapped IPv6 to private space: %s', (host) => {
      const result = checkOutboundUrl(`http://[${host}]/`);
      expect(result.ok).toBe(false);
    });

    it('rejects IPv4-compatible IPv6 to loopback', () => {
      expect(checkOutboundUrl('http://[::127.0.0.1]/').ok).toBe(false);
    });
  });

  describe('production https enforcement', () => {
    it('rejects http URLs in production', () => {
      process.env.NODE_ENV = 'production';
      const result = checkOutboundUrl('http://api.example.com/webhook');
      expect(result.ok).toBe(false);
      expect(result.reason).toMatch(/HTTPS required/i);
    });

    it('allows https URLs in production', () => {
      process.env.NODE_ENV = 'production';
      expect(checkOutboundUrl('https://api.catervalley.com/webhook').ok).toBe(true);
    });

    it('option requireHttps overrides env', () => {
      process.env.NODE_ENV = 'development';
      const result = checkOutboundUrl('http://api.example.com/webhook', { requireHttps: true });
      expect(result.ok).toBe(false);
    });
  });

  describe('protocol filtering', () => {
    it.each(['file:///etc/passwd', 'gopher://x.com', 'ftp://x.com'])(
      'rejects non-http protocol: %s',
      (url) => {
        expect(checkOutboundUrl(url).ok).toBe(false);
      }
    );
  });

  it('rejects malformed URLs', () => {
    expect(checkOutboundUrl('not a url').ok).toBe(false);
    expect(checkOutboundUrl('').ok).toBe(false);
  });

  describe('assertSafeOutboundUrl', () => {
    it('throws on rejection', () => {
      expect(() => assertSafeOutboundUrl('http://localhost:8080/')).toThrow(/SSRF/i);
    });

    it('does not throw on safe URLs', () => {
      expect(() => assertSafeOutboundUrl('https://api.catervalley.com/')).not.toThrow();
    });
  });
});

describe('isPrivateAddress (resolved DNS answers)', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.0.10', '169.254.169.254', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1'])(
    'flags %s as private',
    (ip) => {
      expect(isPrivateAddress(ip)).toBe(true);
    },
  );

  it.each(['8.8.8.8', '172.32.0.1', '2606:4700:4700::1111'])('treats %s as public', (ip) => {
    expect(isPrivateAddress(ip)).toBe(false);
  });
});

describe('reserved and special-purpose ranges', () => {
  it.each([
    ['192.0.0.0/24 (IETF protocol assignments)', '192.0.0.8'],
    ['198.18.0.0/15 (benchmarking)', '198.18.0.1'],
    ['198.18.0.0/15 upper half', '198.19.255.254'],
    ['224.0.0.0/4 (multicast)', '224.0.0.1'],
    ['multicast upper end', '239.255.255.250'],
    ['240.0.0.0/4 (reserved)', '240.0.0.1'],
    ['broadcast', '255.255.255.255'],
  ])('blocks IPv4 %s', (_label, ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
    expect(checkOutboundUrl(`https://${ip}/`).ok).toBe(false);
  });

  it.each(['192.0.1.1', '198.17.255.255', '198.20.0.1', '223.255.255.254'])(
    'keeps the neighbouring public IPv4 %s open',
    (ip) => {
      expect(isPrivateAddress(ip)).toBe(false);
    },
  );

  it.each([
    ['fe80::/10 start', 'fe80::1'],
    ['fe80::/10 beyond the fe80: prefix', 'fe90::1'],
    ['fe80::/10 end', 'febf:ffff::1'],
    ['fec0::/10 (site-local)', 'fec0::1'],
    ['fec0::/10 end', 'feff::1'],
    ['64:ff9b::/96 (NAT64)', '64:ff9b::808:808'],
    ['64:ff9b:1::/48 (local-use NAT64, RFC 8215)', '64:ff9b:1::a00:1'],
    ['64:ff9b:1::/48 end', '64:ff9b:1:ffff:ffff:ffff:ffff:ffff'],
    ['2001::/32 (Teredo)', '2001:0:4136:e378:8000:63bf:3fff:fdd2'],
    ['2001::/32 start', '2001::'],
    ['2002::/16 embedding 10.0.0.1', '2002:a00:1::1'],
    ['2002::/16 embedding 127.0.0.1', '2002:7f00:1::'],
    ['ff00::/8 (multicast)', 'ff02::1'],
    ['ff00::/8 start', 'ff00::'],
  ])('blocks IPv6 %s', (_label, ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
    expect(checkOutboundUrl(`https://[${ip}]/`).ok).toBe(false);
  });

  it.each(['2002:808:808::1', '2001:4860:4860::8888', '2001:200::1', 'fe7f::1'])(
    'keeps the public IPv6 %s open',
    (ip) => {
      expect(isPrivateAddress(ip)).toBe(false);
    },
  );

  it('does not mistake a hostname that starts with fc/fd/fe for an IPv6 address', () => {
    expect(checkOutboundUrl('https://fcbarcelona.com/').ok).toBe(true);
    expect(checkOutboundUrl('https://fd-files.example.com/').ok).toBe(true);
  });
});
