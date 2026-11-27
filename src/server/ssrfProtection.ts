import dns from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';

export interface DnsResolvedAddress {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<DnsResolvedAddress[]>;

export interface SafeTransportResponse {
  statusCode: number;
  statusMessage?: string;
  headers: Record<string, string | string[] | undefined>;
  bodyChunks?: Array<Buffer | string>;
  body?: string;
}

export type SafeTransportFn = (params: {
  url: URL;
  pinnedAddress: DnsResolvedAddress;
  timeoutMs: number;
  maxBytes: number;
  headers: Record<string, string>;
}) => Promise<SafeTransportResponse>;

export type PublicUrlValidationResult =
  | {
      ok: true;
      url: URL;
      hostname: string;
      resolvedAddresses: DnsResolvedAddress[];
    }
  | {
      ok: false;
      code:
        | 'INVALID_URL'
        | 'UNSUPPORTED_PROTOCOL'
        | 'CREDENTIALS_NOT_ALLOWED'
        | 'PRIVATE_OR_LOCAL_TARGET'
        | 'ALTERNATIVE_IP_NOT_ALLOWED'
        | 'DNS_RESOLUTION_FAILED';
      error: string;
    };

export interface SafeWebpageFetchResult {
  success: boolean;
  url: string;
  html?: string;
  status?: number;
  statusText?: string;
  blocked?: boolean;
  code?: string;
  error?: string;
}

const RESERVED_LOCAL_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'instance-data',
  'kubernetes',
  'kubernetes.default',
  'kubernetes.default.svc'
]);

const ALLOWED_CONTENT_TYPES = [
  'text/html',
  'text/plain',
  'application/xhtml+xml',
  'application/xml',
  'text/xml'
];

function stripBracketsAndZone(rawIp: string): { ip: string; hasZone: boolean } {
  let clean = String(rawIp || '').trim();
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1);
  }
  const zoneIdx = clean.indexOf('%');
  if (zoneIdx !== -1) {
    return { ip: clean.slice(0, zoneIdx), hasZone: true };
  }
  return { ip: clean, hasZone: false };
}

function isNonPublicIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  // 0.0.0.0/8 ("This network")
  if (a === 0) return true;
  // 10.0.0.0/8 (Private RFC1918)
  if (a === 10) return true;
  // 100.64.0.0/10 (Carrier-Grade NAT RFC6598)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (Link-Local & Cloud Metadata 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (Private RFC1918)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF Protocol Assignments) & 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  // 192.88.99.0/24 (Deprecated 6to4 Relay Anycast)
  if (a === 192 && b === 88 && c === 99) return true;
  // 192.168.0.0/16 (Private RFC1918)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (Benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && c === 100) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 (Multicast) & 240.0.0.0/4 (Reserved / Broadcast 255.255.255.255)
  if (a >= 224) return true;
  return false;
}

function expandIpv6ToWords(ip: string): number[] | null {
  let working = ip.toLowerCase();
  const lastColon = working.lastIndexOf(':');
  if (working.includes('.')) {
    if (lastColon === -1) return null;
    const ipv4Part = working.slice(lastColon + 1);
    const octets = ipv4Part.split('.');
    if (octets.length !== 4 || octets.some((o) => !/^\d{1,3}$/.test(o))) {
      return null;
    }
    const nums = octets.map((o) => Number(o));
    if (nums.some((n) => n < 0 || n > 255)) return null;
    const hi = ((nums[0] << 8) | nums[1]).toString(16);
    const lo = ((nums[2] << 8) | nums[3]).toString(16);
    working = `${working.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const parts = working.split('::');
  if (parts.length > 2) return null;

  const parseGroups = (seg: string): number[] | null => {
    if (!seg) return [];
    const items = seg.split(':');
    const out: number[] = [];
    for (const item of items) {
      if (!/^[0-9a-f]{1,4}$/.test(item)) return null;
      out.push(parseInt(item, 16));
    }
    return out;
  };

  if (parts.length === 1) {
    const groups = parseGroups(parts[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const head = parseGroups(parts[0]);
  const tail = parseGroups(parts[1]);
  if (!head || !tail || head.length + tail.length > 8) {
    return null;
  }
  const zerosCount = 8 - (head.length + tail.length);
  return [...head, ...new Array<number>(zerosCount).fill(0), ...tail];
}

/**
 * Returns true if an IPv4 or IPv6 address belongs to loopback, private, link-local,
 * carrier-grade NAT, cloud metadata, multicast, reserved, or unparseable ranges.
 */
export function isNonPublicIpAddress(rawIp: string): boolean {
  const { ip, hasZone } = stripBracketsAndZone(rawIp);
  if (!ip || hasZone) return true;

  const ipVersion = net.isIP(ip);
  if (ipVersion === 0) return true;

  if (ipVersion === 4) {
    const octets = ip.split('.');
    if (octets.length !== 4) return true;
    return isNonPublicIpv4Octets(
      Number(octets[0]),
      Number(octets[1]),
      Number(octets[2]),
      Number(octets[3])
    );
  }

  const words = expandIpv6ToWords(ip);
  if (!words || words.length !== 8) return true;

  const allZero = words.every((w) => w === 0);
  if (allZero) return true; // ::

  // ::1 loopback
  if (words.slice(0, 7).every((w) => w === 0) && words[7] === 1) {
    return true;
  }

  // Embedded IPv4 checks:
  // 1) IPv4-mapped ::ffff:0:0/96
  // 2) IPv4-compatible ::/96
  // 3) NAT64 64:ff9b::/96 or 64:ff9b:1::/48
  const isV4Mapped =
    words.slice(0, 5).every((w) => w === 0) && words[5] === 0xffff;
  const isV4Compat = words.slice(0, 6).every((w) => w === 0);
  const isNat64 =
    (words[0] === 0x0064 && words[1] === 0xff9b && words[2] === 0 && words[3] === 0 && words[4] === 0 && words[5] === 0) ||
    (words[0] === 0x0064 && words[1] === 0xff9b && words[2] === 0x0001);

  if (isV4Mapped || isV4Compat || isNat64) {
    const a = (words[6] >> 8) & 0xff;
    const b = words[6] & 0xff;
    const c = (words[7] >> 8) & 0xff;
    const d = words[7] & 0xff;
    return isNonPublicIpv4Octets(a, b, c, d);
  }

  // Unique Local IPv6 (ULA): fc00::/7
  if ((words[0] & 0xfe00) === 0xfc00) return true;
  // Link-Local IPv6: fe80::/10
  if ((words[0] & 0xffc0) === 0xfe80) return true;
  // Site-Local deprecated: fec0::/10
  if ((words[0] & 0xffc0) === 0xfec0) return true;
  // Multicast: ff00::/8
  if ((words[0] & 0xff00) === 0xff00) return true;
  // Documentation 2001:db8::/32
  if (words[0] === 0x2001 && words[1] === 0x0db8) return true;
  // Teredo 2001::/32
  if (words[0] === 0x2001 && words[1] === 0x0000) return true;
  // Discard-only 100::/64
  if (words[0] === 0x0100 && words[1] === 0 && words[2] === 0 && words[3] === 0) return true;
  // 6to4 2002::/16 — check embedded IPv4 in words[1], words[2]
  if (words[0] === 0x2002) {
    const a = (words[1] >> 8) & 0xff;
    const b = words[1] & 0xff;
    const c = (words[2] >> 8) & 0xff;
    const d = words[2] & 0xff;
    if (isNonPublicIpv4Octets(a, b, c, d)) return true;
  }

  return false;
}

function isAlternativeOrAmbiguousIpHostname(hostname: string): boolean {
  const clean = hostname.toLowerCase();
  if (!clean) return true;

  // Reject pure integer (decimal/dword) or hex single-label hosts e.g. 2130706433, 0x7f000001
  if (/^(?:\d+|0x[0-9a-f]+|0[0-7]+)$/i.test(clean)) {
    return true;
  }

  // Reject dotted hostnames where all labels look numeric/hex/octal (e.g. 127.1, 0177.0.0.1, 0x7f.0.0.1)
  // unless it is a canonical strict decimal IPv4 already recognized by net.isIP(clean) === 4.
  const labels = clean.split('.').filter(Boolean);
  if (labels.length > 0 && labels.every((lbl) => /^(?:0x[0-9a-f]+|0[0-7]*|\d+)$/i.test(lbl))) {
    if (labels.length !== 4) return true;
    // Reject leading zeroes in any octet (octal ambiguity)
    if (labels.some((lbl) => lbl.length > 1 && lbl.startsWith('0')) || labels.some((lbl) => /^0x/i.test(lbl))) {
      return true;
    }
  }

  return false;
}

function isReservedInternalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (!lower) return true;
  if (RESERVED_LOCAL_HOSTNAMES.has(lower)) return true;
  if (
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.home.arpa') ||
    lower.endsWith('.localdomain')
  ) {
    return true;
  }
  return false;
}

export async function defaultDnsLookup(hostname: string): Promise<DnsResolvedAddress[]> {
  const records = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  return records.map((r) => ({ address: r.address, family: r.family }));
}

export async function validateAndResolvePublicUrl(
  rawUrl: string,
  options?: { dnsLookup?: DnsLookupFn }
): Promise<PublicUrlValidationResult> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.startsWith('//')) {
    return {
      ok: false,
      code: 'INVALID_URL',
      error: 'Nieprawidłowy format adresu URL.'
    };
  }

  // Reject explicit non-http(s) schemes early instead of prefixing https://
  let candidate = trimmed;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      ok: false,
      code: 'INVALID_URL',
      error: 'Nieprawidłowy adres URL.'
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      code: 'UNSUPPORTED_PROTOCOL',
      error: 'Dozwolone są wyłącznie adresy HTTP oraz HTTPS.'
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      code: 'CREDENTIALS_NOT_ALLOWED',
      error: 'Adres URL nie może zawierać osadzonych danych logowania.'
    };
  }

  const rawHostname = parsed.hostname.replace(/\.+$/, '').trim();
  const { ip: unbracketedHost, hasZone } = stripBracketsAndZone(rawHostname);
  if (!unbracketedHost || hasZone || /[\s%\\]/.test(unbracketedHost)) {
    return {
      ok: false,
      code: 'INVALID_URL',
      error: 'Nieprawidłowa nazwa hosta w adresie URL.'
    };
  }

  if (isReservedInternalHostname(unbracketedHost)) {
    return {
      ok: false,
      code: 'PRIVATE_OR_LOCAL_TARGET',
      error: 'Dostęp do adresów lokalnych lub wewnętrznych jest zablokowany.'
    };
  }

  if (isAlternativeOrAmbiguousIpHostname(unbracketedHost)) {
    return {
      ok: false,
      code: 'ALTERNATIVE_IP_NOT_ALLOWED',
      error: 'Alternatywny lub niejednoznaczny zapis adresu IP jest zablokowany.'
    };
  }

  const literalVersion = net.isIP(unbracketedHost);
  if (literalVersion !== 0) {
    if (isNonPublicIpAddress(unbracketedHost)) {
      return {
        ok: false,
        code: 'PRIVATE_OR_LOCAL_TARGET',
        error: 'Dostęp do prywatnych lub zarezerwowanych adresów IP jest zablokowany.'
      };
    }
    return {
      ok: true,
      url: parsed,
      hostname: unbracketedHost,
      resolvedAddresses: [{ address: unbracketedHost, family: literalVersion }]
    };
  }

  const lookupFn = options?.dnsLookup || defaultDnsLookup;
  let records: DnsResolvedAddress[] = [];
  try {
    records = await lookupFn(unbracketedHost);
  } catch {
    return {
      ok: false,
      code: 'DNS_RESOLUTION_FAILED',
      error: 'Nie udało się zweryfikować adresu docelowego (DNS).'
    };
  }

  if (!Array.isArray(records) || records.length === 0) {
    return {
      ok: false,
      code: 'DNS_RESOLUTION_FAILED',
      error: 'Nie udało się zweryfikować adresu docelowego (DNS).'
    };
  }

  for (const record of records) {
    if (!record?.address || isNonPublicIpAddress(record.address)) {
      return {
        ok: false,
        code: 'PRIVATE_OR_LOCAL_TARGET',
        error: 'Rozwiązany adres sieciowy wskazuje na sieć prywatną lub lokalną i został zablokowany.'
      };
    }
  }

  return {
    ok: true,
    url: parsed,
    hostname: unbracketedHost,
    resolvedAddresses: records
  };
}

function isAllowedWebContentType(rawContentType: string | undefined): boolean {
  if (!rawContentType) return true;
  const mediaType = rawContentType.split(';')[0].trim().toLowerCase();
  if (!mediaType) return true;
  return ALLOWED_CONTENT_TYPES.includes(mediaType);
}

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'pl,en-US;q=0.9,en;q=0.8'
};

async function performPinnedHttpRequest(params: {
  url: URL;
  pinnedAddress: DnsResolvedAddress;
  timeoutMs: number;
  maxBytes: number;
  headers: Record<string, string>;
}): Promise<SafeTransportResponse> {
  const { url, pinnedAddress, timeoutMs, maxBytes, headers } = params;
  const isHttps = url.protocol === 'https:';
  const transport = isHttps ? https : http;

  return new Promise<SafeTransportResponse>((resolve, reject) => {
    let settled = false;
    const finishErr = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port ? Number(url.port) : isHttps ? 443 : 80,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        headers: {
          ...headers,
          Host: url.host
        },
        timeout: timeoutMs,
        ...(isHttps ? { servername: url.hostname } : {}),
        // Pin DNS resolution to the pre-validated IP to eliminate TOCTOU / DNS rebinding
        lookup: ((_host: string, optsOrCb: any, maybeCb?: any) => {
          const cb = typeof optsOrCb === 'function' ? optsOrCb : maybeCb;
          if (typeof optsOrCb === 'object' && optsOrCb?.all) {
            cb(null, [{ address: pinnedAddress.address, family: pinnedAddress.family }]);
          } else {
            cb(null, pinnedAddress.address, pinnedAddress.family);
          }
        }) as any
      },
      (res) => {
        const statusCode = res.statusCode || 0;
        const statusMessage = res.statusMessage || '';
        const respHeaders: Record<string, string | string[] | undefined> = {};
        for (const [k, v] of Object.entries(res.headers || {})) {
          respHeaders[k.toLowerCase()] = v;
        }

        // Redirect responses should not stream body
        if (statusCode >= 300 && statusCode < 400 && respHeaders.location) {
          res.resume();
          if (!settled) {
            settled = true;
            resolve({ statusCode, statusMessage, headers: respHeaders, bodyChunks: [] });
          }
          return;
        }

        const contentLengthRaw = respHeaders['content-length'];
        const declaredLen =
          typeof contentLengthRaw === 'string' ? parseInt(contentLengthRaw, 10) : NaN;
        if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
          res.destroy();
          req.destroy();
          finishErr(new Error('RESPONSE_TOO_LARGE'));
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        res.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.byteLength;
          if (totalBytes > maxBytes) {
            res.destroy();
            req.destroy();
            finishErr(new Error('RESPONSE_TOO_LARGE'));
            return;
          }
          chunks.push(buf);
        });

        res.on('end', () => {
          if (!settled) {
            settled = true;
            resolve({ statusCode, statusMessage, headers: respHeaders, bodyChunks: chunks });
          }
        });

        res.on('error', (err) => {
          finishErr(err instanceof Error ? err : new Error('Transport error'));
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('REQUEST_TIMEOUT'));
    });

    req.on('error', (err) => {
      finishErr(err instanceof Error ? err : new Error('Request failed'));
    });

    req.end();
  });
}

/**
 * Fetches public HTML/text content with SSRF protections:
 * - Strict HTTP(S) protocol enforcement & anti-obfuscation host checks
 * - DNS pre-resolution and socket-level IP pinning (prevents DNS rebinding)
 * - Redirect validation on every hop (max 3 redirects, loop detection)
 * - 1 MB max body size and Content-Type allowlist
 */
export async function safeFetchWebpageHtml(
  rawUrl: string,
  options?: {
    maxRedirects?: number;
    timeoutMs?: number;
    maxBytes?: number;
    dnsLookup?: DnsLookupFn;
    transportRequest?: SafeTransportFn;
  }
): Promise<SafeWebpageFetchResult> {
  const maxRedirects = options?.maxRedirects ?? 3;
  const timeoutMs = options?.timeoutMs ?? 7000;
  const maxBytes = options?.maxBytes ?? 1_048_576; // 1 MB
  const transportFn = options?.transportRequest || performPinnedHttpRequest;

  let currentUrl = String(rawUrl || '').trim();
  const visited = new Set<string>();

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validation = await validateAndResolvePublicUrl(currentUrl, {
      dnsLookup: options?.dnsLookup
    });

    if (!validation.ok) {
      return {
        success: false,
        url: currentUrl,
        blocked: true,
        code: validation.code,
        error: validation.error
      };
    }

    const normalizedHref = validation.url.toString();
    if (visited.has(normalizedHref)) {
      return {
        success: false,
        url: normalizedHref,
        blocked: true,
        code: 'REDIRECT_LOOP',
        error: 'Wykryto pętlę przekierowań URL.'
      };
    }
    visited.add(normalizedHref);

    let resp: SafeTransportResponse;
    try {
      resp = await transportFn({
        url: validation.url,
        pinnedAddress: validation.resolvedAddresses[0],
        timeoutMs,
        maxBytes,
        headers: DEFAULT_HEADERS
      });
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg === 'RESPONSE_TOO_LARGE') {
        return {
          success: false,
          url: normalizedHref,
          blocked: true,
          code: 'RESPONSE_TOO_LARGE',
          error: 'Odpowiedź strony przekroczyła bezpieczny limit rozmiaru (1 MB).'
        };
      }
      if (msg === 'REQUEST_TIMEOUT') {
        return {
          success: false,
          url: normalizedHref,
          code: 'REQUEST_TIMEOUT',
          error: 'Przekroczono limit czasu połączenia ze stroną.'
        };
      }
      return {
        success: false,
        url: normalizedHref,
        code: 'NETWORK_ERROR',
        error: 'Nie udało się bezpiecznie połączyć ze wskazaną stroną WWW.'
      };
    }

    const status = resp.statusCode || 0;
    const rawLocation = resp.headers?.location;
    const location = Array.isArray(rawLocation) ? rawLocation[0] : rawLocation;

    if ([301, 302, 303, 307, 308].includes(status) && location) {
      if (hop >= maxRedirects) {
        return {
          success: false,
          url: normalizedHref,
          blocked: true,
          code: 'TOO_MANY_REDIRECTS',
          error: 'Przekroczono maksymalną liczbę przekierowań URL.'
        };
      }
      try {
        currentUrl = new URL(String(location).trim(), validation.url).toString();
      } catch {
        return {
          success: false,
          url: normalizedHref,
          blocked: true,
          code: 'INVALID_REDIRECT',
          error: 'Nieprawidłowy adres przekierowania URL.'
        };
      }
      continue;
    }

    if (status < 200 || status >= 300) {
      return {
        success: false,
        url: normalizedHref,
        status,
        statusText: resp.statusMessage || '',
        error: `Serwer zwrócił kod odpowiedzi HTTP ${status}`
      };
    }

    const rawCt = resp.headers?.['content-type'];
    const contentType = Array.isArray(rawCt) ? rawCt[0] : rawCt;
    if (!isAllowedWebContentType(contentType)) {
      return {
        success: false,
        url: normalizedHref,
        blocked: true,
        code: 'UNSUPPORTED_CONTENT_TYPE',
        error: 'Wskazany zasób nie jest dokumentem tekstowym lub stroną HTML.'
      };
    }

    let html = '';
    if (typeof resp.body === 'string') {
      if (Buffer.byteLength(resp.body, 'utf8') > maxBytes) {
        return {
          success: false,
          url: normalizedHref,
          blocked: true,
          code: 'RESPONSE_TOO_LARGE',
          error: 'Odpowiedź strony przekroczyła bezpieczny limit rozmiaru (1 MB).'
        };
      }
      html = resp.body;
    } else if (Array.isArray(resp.bodyChunks)) {
      const buffers = resp.bodyChunks.map((c) => (Buffer.isBuffer(c) ? c : Buffer.from(c)));
      const combined = Buffer.concat(buffers);
      if (combined.byteLength > maxBytes) {
        return {
          success: false,
          url: normalizedHref,
          blocked: true,
          code: 'RESPONSE_TOO_LARGE',
          error: 'Odpowiedź strony przekroczyła bezpieczny limit rozmiaru (1 MB).'
        };
      }
      html = combined.toString('utf8');
    }

    return {
      success: true,
      url: normalizedHref,
      status,
      statusText: resp.statusMessage || '',
      html
    };
  }

  return {
    success: false,
    url: currentUrl,
    blocked: true,
    code: 'TOO_MANY_REDIRECTS',
    error: 'Przekroczono maksymalną liczbę przekierowań URL.'
  };
}
