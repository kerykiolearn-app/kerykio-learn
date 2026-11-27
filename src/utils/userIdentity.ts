export const STUDENT_ID_PREFIX = 'KL-UID-';
export const STUDENT_ID_ALPHABET = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const RECOVERY_KEY_PREFIX = 'KREC-';

const LEGACY_STUDENT_ID_REGEX = /^KL-UID-[0-9A-Z]{6}$/;
const HIGH_ENTROPY_STUDENT_ID_REGEX = /^KL-UID-[0-9A-HJ-NP-Z]{4}-[0-9A-HJ-NP-Z]{4}$/;
const FLEXIBLE_STUDENT_ID_REGEX = /^KL-UID-(?:[0-9A-Z]{4}-[0-9A-Z]{4}|[0-9A-Z]{6,16})$/;
const LEGACY_BACKEND_ACCOUNT_ID_REGEX = /^usr_[a-zA-Z0-9_-]{4,64}$/;

const RESERVED_INVALID_STUDENT_IDS = new Set([
  'KL-UID-ONLINE',
  'KL-UID-GUEST',
  'KL-UID-NONE',
  'KL-UID-DEMO'
]);

/**
 * Generates an unbiased random string from the given alphabet using Web Crypto / CSPRNG.
 */
export function generateSecureAlphabetCode(length: number, alphabet: string = STUDENT_ID_ALPHABET): string {
  if (length <= 0) return '';
  const cryptoObj = typeof globalThis !== 'undefined' ? (globalThis.crypto as Crypto | undefined) : undefined;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Cryptographic random generator (crypto.getRandomValues) is required for identity generation.');
  }

  const maxUnbiased = Math.floor(256 / alphabet.length) * alphabet.length;
  const buf = new Uint8Array(Math.max(length * 2, 16));
  let result = '';

  while (result.length < length) {
    cryptoObj.getRandomValues(buf);
    for (let i = 0; i < buf.length && result.length < length; i++) {
      const byte = buf[i];
      if (byte < maxUnbiased) {
        result += alphabet.charAt(byte % alphabet.length);
      }
    }
  }

  return result;
}

/**
 * Generates a high-entropy cryptographic Student User ID (KL-UID-XXXX-XXXX)
 * preserving the KL-UID- prefix while providing ~40 bits of unbiased entropy.
 */
export function generateUniqueStudentId(): string {
  const part1 = generateSecureAlphabetCode(4, STUDENT_ID_ALPHABET);
  const part2 = generateSecureAlphabetCode(4, STUDENT_ID_ALPHABET);
  return `${STUDENT_ID_PREFIX}${part1}-${part2}`;
}

/**
 * Generates a high-entropy Recovery Key (KREC-XXXX-XXXX-XXXX-XXXX, ~80 bits of entropy)
 * used as an alternative authentication factor alongside QR pairing when restoring an account.
 */
export function generateRecoveryKey(): string {
  const segments = [
    generateSecureAlphabetCode(4, STUDENT_ID_ALPHABET),
    generateSecureAlphabetCode(4, STUDENT_ID_ALPHABET),
    generateSecureAlphabetCode(4, STUDENT_ID_ALPHABET),
    generateSecureAlphabetCode(4, STUDENT_ID_ALPHABET)
  ];
  return `${RECOVERY_KEY_PREFIX}${segments.join('-')}`;
}

/**
 * Normalizes a Student User ID or legacy backend account ID without mutating existing valid IDs.
 */
export function normalizeUserId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.toUpperCase().startsWith(STUDENT_ID_PREFIX)) {
    return trimmed.toUpperCase().replace(/\s+/g, '');
  }
  return trimmed;
}

/**
 * Normalizes a Recovery Key for comparison (case-insensitive, hyphen-insensitive body with canonical KREC-XXXX-XXXX-XXXX-XXXX format).
 */
export function normalizeRecoveryKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const upper = raw.trim().toUpperCase().replace(/[^0-9A-Z]/g, '');
  const body = upper.startsWith('KREC') ? upper.slice(4) : upper;
  if (body.length < 12 || body.length > 32) return '';
  const groups = body.match(/.{1,4}/g) || [];
  return `${RECOVERY_KEY_PREFIX}${groups.join('-')}`;
}

/**
 * Validates that a string is a legitimate Student User ID (supports legacy KL-UID-XXXXXX and new KL-UID-XXXX-XXXX).
 */
export function isValidStudentUserId(raw: unknown): boolean {
  const normalized = normalizeUserId(raw);
  if (!normalized || RESERVED_INVALID_STUDENT_IDS.has(normalized)) return false;
  return (
    LEGACY_STUDENT_ID_REGEX.test(normalized) ||
    HIGH_ENTROPY_STUDENT_ID_REGEX.test(normalized) ||
    FLEXIBLE_STUDENT_ID_REGEX.test(normalized)
  );
}

/**
 * Validates any canonical backend account ID (Student User ID or preserved legacy usr_* ID).
 * Blocks guest IDs, placeholders, and path-traversal characters.
 */
export function isValidCanonicalAccountId(raw: unknown): boolean {
  const normalized = normalizeUserId(raw);
  if (!normalized) return false;
  if (normalized.includes('..') || normalized.includes('/') || normalized.includes('\\') || normalized.includes('\0')) {
    return false;
  }
  if (normalized.toLowerCase().startsWith('guest')) return false;
  return isValidStudentUserId(normalized) || LEGACY_BACKEND_ACCOUNT_ID_REGEX.test(normalized);
}
