import crypto from 'crypto';
import net from 'net';
import { detectSensitiveMemoryContent } from '../utils/longTermMemoryEngine.ts';

const SENSITIVE_KEY_PATTERN =
  /^(token|sessionToken|recoveryKey|recoveryKeyHash|recoveryKeySalt|claimSecret|pairingToken|pairingUrl|password|passwordHash|salt|authorization|cookie|set-cookie|x-guest-session-id)$/i;

function normalizeHostname(raw: string): string {
  const trimmed = String(raw || '').trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.startsWith('[')) {
    const endIdx = trimmed.indexOf(']');
    if (endIdx !== -1) {
      return trimmed.slice(1, endIdx);
    }
  }
  const firstColon = trimmed.indexOf(':');
  const lastColon = trimmed.lastIndexOf(':');
  // Bare IPv6 address (contains multiple colons) has no trailing :port when unbracketed
  if (firstColon !== -1 && firstColon !== lastColon) {
    return trimmed;
  }
  return firstColon !== -1 ? trimmed.slice(0, firstColon) : trimmed;
}

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = normalizeHostname(hostname);
  if (!host) return false;
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0' || host.endsWith('.local')) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4Match) return false;
  const [a, b, c, d] = ipv4Match.slice(1).map((part) => Number(part));
  if ([a, b, c, d].some((oct) => Number.isNaN(oct) || oct < 0 || oct > 255)) {
    return false;
  }
  if (a === 10 || a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

export function isAllowedRequestOrigin(originHeader?: string | null, hostHeader?: string | null): boolean {
  if (!originHeader || typeof originHeader !== 'string') {
    return false;
  }
  const trimmed = originHeader.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const originHost = normalizeHostname(parsed.hostname);
    const requestHost = normalizeHostname(String(hostHeader || ''));
    if (requestHost && originHost && originHost === requestHost) {
      return true;
    }
    return isPrivateOrLocalHostname(originHost);
  } catch {
    return false;
  }
}

export function isRequestHttps(req: any): boolean {
  if (req?.socket?.encrypted === true) {
    return true;
  }
  const forwarded = String(req?.headers?.['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return forwarded === 'https';
}

export function applySecurityAndCorsHeaders(
  req: any,
  res: any,
  cleanPath: string
): { originPresent: boolean; originAllowed: boolean; isHttps: boolean } {
  const rawOrigin = typeof req?.headers?.origin === 'string' ? req.headers.origin.trim() : '';
  const originPresent = rawOrigin.length > 0;
  const forwardedHost = String(req?.headers?.['x-forwarded-host'] || '').split(',')[0].trim();
  const originAllowed = originPresent
    ? isAllowedRequestOrigin(rawOrigin, forwardedHost || req?.headers?.host)
    : true;
  const isHttps = isRequestHttps(req);

  res.setHeader('Vary', 'Origin');
  if (originPresent && originAllowed) {
    res.setHeader('Access-Control-Allow-Origin', rawOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, PUT, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Kerykio-Transient, X-Guest-Session-Id, X-Kerykio-Device-Id, X-Kerykio-Device-Name, Sec-CH-UA-Model, Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version'
  );
  res.setHeader('Accept-CH', 'Sec-CH-UA-Model, Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

  const isStreamEndpoint = cleanPath === '/api/user/sync/stream' || cleanPath.endsWith('/user/sync/stream');
  const isAvatarGetEndpoint = cleanPath.startsWith('/api/user/avatar/') && req?.method === 'GET';
  if (
    !isStreamEndpoint &&
    !isAvatarGetEndpoint &&
    (cleanPath.startsWith('/api/auth') ||
      cleanPath.startsWith('/api/user') ||
      cleanPath.startsWith('/api/memory') ||
      cleanPath.startsWith('/api/conversations') ||
      cleanPath.startsWith('/api/profile') ||
      cleanPath.startsWith('/api/preferences') ||
      cleanPath.startsWith('/api/personalization') ||
      cleanPath.startsWith('/api/learning') ||
      cleanPath.startsWith('/api/activity') ||
      cleanPath.startsWith('/api/account') ||
      cleanPath.startsWith('/api/privacy'))
  ) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }

  return { originPresent, originAllowed, isHttps };
}

/**
 * Resolves a persistence scope key for feedback, quotas, and shared items without
 * ever storing plaintext session Bearer tokens or raw guest IDs on disk.
 */
export function resolveSafeCallerScope(
  authenticatedUserId: string | null | undefined,
  req: any
): string {
  if (authenticatedUserId && String(authenticatedUserId).trim()) {
    return `user:${String(authenticatedUserId).trim()}`;
  }
  const rawGuest = typeof req?.headers?.['x-guest-session-id'] === 'string'
    ? req.headers['x-guest-session-id'].trim()
    : '';
  if (rawGuest) {
    const digest = crypto.createHash('sha256').update(rawGuest).digest('hex').slice(0, 24);
    return `guest_${digest}`;
  }
  const rawDevice = typeof req?.headers?.['x-kerykio-device-id'] === 'string'
    ? req.headers['x-kerykio-device-id'].trim()
    : '';
  if (rawDevice) {
    const digest = crypto.createHash('sha256').update(rawDevice).digest('hex').slice(0, 24);
    return `guest_dev_${digest}`;
  }
  const rawAuth = typeof req?.headers?.authorization === 'string'
    ? req.headers.authorization.trim()
    : '';
  if (rawAuth) {
    const digest = crypto.createHash('sha256').update(rawAuth).digest('hex').slice(0, 24);
    return `token_${digest}`;
  }
  return 'anonymous';
}

export function constantTimeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(String(a || '')).digest();
  const hashB = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function sanitizeTextForLog(input: string): string {
  return String(input || '')
    .replace(/(pair=)[^\s&#"']+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/\b(kqp|kqc|krec|klk|ksk)_[A-Za-z0-9_-]{6,}/gi, '$1_[REDACTED]');
}

export function redactSensitiveData<T>(value: T, depth = 0): T {
  if (depth > 8 || value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return sanitizeTextForLog(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out as T;
  }
  return value;
}

const FORBIDDEN_PROFILE_KEYS = new Set([
  'password',
  'passwordHash',
  'salt',
  'recoveryKey',
  'recoveryKeyHash',
  'recoveryKeySalt',
  'token',
  'sessionToken',
  'claimSecret',
  'role',
  'isAdmin'
]);

/**
 * Detects attempts by a client to spoof a frontend User ID via headers (`X-Kerykio-User-Id`,
 * `X-User-Id`, `X-Account-Id`) or body identity fields (`userId`, `accountId`, `ownerUserId`)
 * that do not match the server-verified authenticated session.
 */
export function detectCrossUserSpoofingAttempt(params: {
  authenticatedUserId: string | null;
  headers?: Record<string, any>;
  body?: any;
  checkBodyUserId?: boolean;
  resolveCanonicalUserId: (id?: string | null) => string | null;
}): {
  spoofed: boolean;
  reason?: 'unauthenticated_header_spoof' | 'cross_user_header_mismatch' | 'cross_user_body_mismatch';
  claimedId?: string;
} {
  const headers = params.headers || {};
  const headerClaimRaw =
    headers['x-kerykio-user-id'] ??
    headers['x-user-id'] ??
    headers['x-account-id'];
  const headerClaim = typeof headerClaimRaw === 'string' ? headerClaimRaw.trim() : '';

  if (headerClaim) {
    if (!params.authenticatedUserId) {
      return {
        spoofed: true,
        reason: 'unauthenticated_header_spoof',
        claimedId: headerClaim.slice(0, 64)
      };
    }
    const resolvedClaim = params.resolveCanonicalUserId(headerClaim) || headerClaim;
    if (resolvedClaim !== params.authenticatedUserId) {
      return {
        spoofed: true,
        reason: 'cross_user_header_mismatch',
        claimedId: headerClaim.slice(0, 64)
      };
    }
  }

  if (params.checkBodyUserId !== false && params.body && typeof params.body === 'object' && !Array.isArray(params.body)) {
    const bodyObj = params.body as Record<string, any>;
    const rawClaims = [
      bodyObj.accountId,
      bodyObj.ownerUserId,
      bodyObj.userId
    ];
    for (const raw of rawClaims) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const cleanClaim = raw.trim();
      if (cleanClaim === 'guest') continue;
      if (!params.authenticatedUserId) {
        const resolvedExisting = params.resolveCanonicalUserId(cleanClaim);
        if (resolvedExisting) {
          return {
            spoofed: true,
            reason: 'unauthenticated_header_spoof',
            claimedId: cleanClaim.slice(0, 64)
          };
        }
        continue;
      }
      const resolvedClaim = params.resolveCanonicalUserId(cleanClaim);
      if (resolvedClaim && resolvedClaim !== params.authenticatedUserId) {
        return {
          spoofed: true,
          reason: 'cross_user_body_mismatch',
          claimedId: cleanClaim.slice(0, 64)
        };
      }
    }
  }

  return { spoofed: false };
}

/**
 * Validates and sanitizes an incoming user profile payload, stripping forbidden security keys
 * and blocking sensitive PII (PESEL, payment cards, passwords, API keys, phone numbers, addresses).
 */
export function validateAndSanitizeProfileInput(rawProfile: any): {
  valid: boolean;
  status?: number;
  code?: string;
  error?: string;
  sanitized?: Record<string, any>;
} {
  if (!rawProfile || typeof rawProfile !== 'object' || Array.isArray(rawProfile)) {
    return {
      valid: false,
      status: 400,
      code: 'INVALID_PROFILE_OBJECT',
      error: 'Nieprawidłowe dane profilu'
    };
  }

  if (rawProfile.preferredName !== undefined && typeof rawProfile.preferredName !== 'string') {
    return {
      valid: false,
      status: 400,
      code: 'INVALID_NAME_TYPE',
      error: 'Nieprawidłowy format imienia'
    };
  }

  const trimmedName = typeof rawProfile.preferredName === 'string' ? rawProfile.preferredName.trim() : '';
  if (trimmedName.length > 80) {
    return {
      valid: false,
      status: 400,
      code: 'NAME_TOO_LONG',
      error: 'Imię lub pseudonim nie może przekraczać 80 znaków.'
    };
  }

  if (rawProfile.age !== undefined && rawProfile.age !== null && rawProfile.age !== '') {
    const ageNum = Number(rawProfile.age);
    if (Number.isNaN(ageNum) || ageNum < 4 || ageNum > 120) {
      return {
        valid: false,
        status: 400,
        code: 'INVALID_AGE_RANGE',
        error: 'Wiek musi być liczbą z zakresu 4 - 120 lat'
      };
    }
  }

  if (rawProfile.interests !== undefined && !Array.isArray(rawProfile.interests)) {
    return {
      valid: false,
      status: 400,
      code: 'INVALID_INTERESTS_TYPE',
      error: 'Zainteresowania muszą być listą'
    };
  }

  const textFieldsToInspect: string[] = [
    trimmedName,
    typeof rawProfile.schoolField === 'string' ? rawProfile.schoolField : '',
    typeof rawProfile.schoolGrade === 'string' ? rawProfile.schoolGrade : '',
    typeof rawProfile.learningGoal === 'string' ? rawProfile.learningGoal : '',
    typeof rawProfile.learningGoalDetails === 'string' ? rawProfile.learningGoalDetails : '',
    ...(Array.isArray(rawProfile.interests) ? rawProfile.interests.map((x: any) => String(x || '')) : []),
    ...(Array.isArray(rawProfile.customInterests) ? rawProfile.customInterests.map((x: any) => String(x || '')) : []),
    ...(Array.isArray(rawProfile.goals) ? rawProfile.goals.map((x: any) => String(x || '')) : []),
    ...(Array.isArray(rawProfile.learningGoals) ? rawProfile.learningGoals.map((x: any) => String(x || '')) : []),
    ...(Array.isArray(rawProfile.subjects) ? rawProfile.subjects.map((x: any) => String(x || '')) : [])
  ];

  for (const fieldText of textFieldsToInspect) {
    const clean = fieldText.trim();
    if (!clean) continue;
    if (detectSensitiveMemoryContent(clean).sensitive) {
      return {
        valid: false,
        status: 422,
        code: 'SENSITIVE_PROFILE_DATA_REJECTED',
        error: 'Ze względów prywatności profil nie może zawierać wrażliwych danych osobowych (PESEL, adres, telefon, karty, hasła, klucze API).'
      };
    }
  }

  const sanitized: Record<string, any> = {};
  for (const [k, v] of Object.entries(rawProfile)) {
    if (FORBIDDEN_PROFILE_KEYS.has(k)) continue;
    sanitized[k] = v;
  }

  sanitized.preferredName = trimmedName;
  sanitized.interests = Array.isArray(rawProfile.interests)
    ? rawProfile.interests
        .map((i: any) => String(i || '').trim().slice(0, 120))
        .filter(Boolean)
        .slice(0, 30)
    : [];
  if (Array.isArray(rawProfile.customInterests)) {
    sanitized.customInterests = rawProfile.customInterests
      .map((i: any) => String(i || '').trim().slice(0, 120))
      .filter(Boolean)
      .slice(0, 30);
  }
  if (Array.isArray(rawProfile.subjects)) {
    sanitized.subjects = rawProfile.subjects
      .map((s: any) => String(s || '').trim().slice(0, 120))
      .filter(Boolean)
      .slice(0, 30);
  }
  if (Array.isArray(rawProfile.goals)) {
    sanitized.goals = rawProfile.goals
      .map((g: any) => String(g || '').trim().slice(0, 160))
      .filter(Boolean)
      .slice(0, 30);
  }

  return { valid: true, sanitized };
}

function normalizeRawIpToken(raw: string): string {
  let clean = String(raw || '').trim();
  if (!clean) return '';
  // Strip IPv6 brackets and optional :port on [::1]:1234
  if (clean.startsWith('[')) {
    const endIdx = clean.indexOf(']');
    if (endIdx !== -1) {
      clean = clean.slice(1, endIdx);
    }
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(clean)) {
    clean = clean.slice(0, clean.indexOf(':'));
  }
  // Unwrap IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
  if (/^::ffff:\d{1,3}(?:\.\d{1,3}){3}$/i.test(clean)) {
    clean = clean.slice(7);
  }
  return net.isIP(clean) !== 0 ? clean : '';
}

/**
 * Resolves the client IP safely for rate limiting.
 * Only trusts X-Forwarded-For when the immediate socket peer is a local/private reverse proxy
 * AND the runtime explicitly runs behind a trusted proxy (Render / production / KERYKIO_TRUST_PROXY=true).
 * Never use the returned IP as an authentication identity.
 */
export function resolveTrustedClientIp(
  req: { headers?: Record<string, any>; socket?: { remoteAddress?: string } } | undefined,
  env: NodeJS.ProcessEnv = process.env
): string {
  const rawSocket = String(req?.socket?.remoteAddress || '').trim();
  const socketIp = normalizeRawIpToken(rawSocket) || rawSocket || 'local';

  const trustProxy =
    env.RENDER === 'true' ||
    Boolean(env.RENDER_SERVICE_ID || env.RENDER_EXTERNAL_URL) ||
    env.NODE_ENV === 'production' ||
    env.KERYKIO_TRUST_PROXY === 'true';

  if (!trustProxy || (socketIp !== 'local' && !isPrivateOrLocalHostname(socketIp))) {
    return socketIp;
  }

  const rawXff = req?.headers?.['x-forwarded-for'];
  const xffStr = Array.isArray(rawXff)
    ? rawXff.join(',')
    : typeof rawXff === 'string'
    ? rawXff
    : '';

  if (xffStr.trim()) {
    const parsedIps = xffStr
      .split(',')
      .map((part) => normalizeRawIpToken(part))
      .filter(Boolean);

    if (parsedIps.length > 0) {
      // Rightmost non-private IP is the true client before Render/CDN proxy hops,
      // preventing leftmost XFF spoofing by clients.
      for (let i = parsedIps.length - 1; i >= 0; i -= 1) {
        if (!isPrivateOrLocalHostname(parsedIps[i])) {
          return parsedIps[i];
        }
      }
      return parsedIps[0];
    }
  }

  const singleHeaderCandidates = [
    req?.headers?.['cf-connecting-ip'],
    req?.headers?.['true-client-ip'],
    req?.headers?.['x-real-ip']
  ];
  for (const h of singleHeaderCandidates) {
    if (typeof h === 'string') {
      const normalized = normalizeRawIpToken(h);
      if (normalized) return normalized;
    }
  }

  return socketIp;
}


