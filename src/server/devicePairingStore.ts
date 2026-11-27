import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { atomicWriteJsonSync } from './atomicFileWrite.ts';
import {
  AccountIdentityStore,
  isValidDeviceId,
  sanitizeUserAgentToDevice,
  type StoredAccountRecord
} from './accountIdentityStore.ts';

export const PAIRING_TTL_MS = 3 * 60 * 1000; // 3 minuty na zeskanowanie i zatwierdzenie
export const PAIRING_TOMBSTONE_TTL_MS = 10 * 60 * 1000; // Zachowujemy zakończone wpisy 10 min do diagnostyki duplikatów/wygasłych skanów
export const MAX_ACTIVE_PAIRINGS_PER_USER = 3;

export const PAIRING_TOKEN_REGEX = /^kqp_[a-f0-9]{32,96}$/i;
export const PAIRING_ID_REGEX = /^qrp_[a-f0-9]{16,48}$/i;
export const CLAIM_SECRET_REGEX = /^kqc_[a-f0-9]{32,96}$/i;

export type DevicePairingStatus =
  | 'pending'
  | 'awaiting_approval'
  | 'approved'
  | 'consumed'
  | 'cancelled'
  | 'rejected'
  | 'expired';

export interface StoredPairingSession {
  pairingId: string;
  tokenHash: string;
  accountId: string;
  initiatorDeviceId: string;
  initiatorDeviceName: string;
  status: DevicePairingStatus;
  createdAt: string;
  expiresAt: number;
  claimedAt?: string;
  claimSecretHash?: string;
  candidateDeviceId?: string;
  candidateDeviceName?: string;
  candidateDeviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
  approvedAt?: string;
  rejectedAt?: string;
  cancelledAt?: string;
  consumedAt?: string;
  issuedDeviceId?: string;
}

export interface PublicOwnerPairingStatus {
  pairingId: string;
  status: DevicePairingStatus;
  createdAt: string;
  expiresAt: number;
  remainingMs: number;
  candidateDeviceName?: string;
  candidateDeviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
  claimedAt?: string;
  approvedAt?: string;
  consumedAt?: string;
  rejectedAt?: string;
  cancelledAt?: string;
}

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function extractPairingToken(rawInput?: string | null): string {
  if (!rawInput || typeof rawInput !== 'string') return '';
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  // Bezpośredni token kqp_...
  if (PAIRING_TOKEN_REGEX.test(trimmed)) {
    return trimmed;
  }

  // URL z parametrem ?pair=kqp_... lub #pair=kqp_...
  try {
    const parsed = new URL(trimmed, 'http://localhost');
    const queryToken = parsed.searchParams.get('pair');
    if (queryToken && PAIRING_TOKEN_REGEX.test(queryToken.trim())) {
      return queryToken.trim();
    }
    if (parsed.hash) {
      const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
      const hashToken = hashParams.get('pair');
      if (hashToken && PAIRING_TOKEN_REGEX.test(hashToken.trim())) {
        return hashToken.trim();
      }
    }
  } catch {}

  const inlineMatch = trimmed.match(/\bkqp_[a-f0-9]{32,96}\b/i);
  return inlineMatch ? inlineMatch[0] : trimmed;
}

function normalizeDeviceType(raw?: unknown): 'desktop' | 'tablet' | 'mobile' | 'unknown' | undefined {
  if (raw === 'desktop' || raw === 'tablet' || raw === 'mobile' || raw === 'unknown') {
    return raw;
  }
  return undefined;
}

/**
 * Kryptograficznie bezpieczny magazyn jednorazowych sesji parowania urządzeń kodem QR.
 *
 * Gwarancje bezpieczeństwa:
 * 1. Kod QR zawiera wyłącznie krótkotrwały, jednorazowy `pairingToken` (CSPRNG), nigdy surowego User ID, tokenu sesji ani kluczy API.
 * 2. Na dysku zapisywane są wyłącznie skróty SHA-256 (`tokenHash`, `claimSecretHash`).
 * 3. Skan QR blokuje powtórne użycie tokenu (`awaiting_approval` -> `409 PAIRING_ALREADY_USED` przy duplikacie skanu) i wiąże żądanie z sekretem `claimSecret`.
 * 4. Wydanie tokenu sesji wymaga jawnego zatwierdzenia na zalogowanym urządzeniu właściciela (`approvePairingSession`) i unieważnia sesję natychmiast po jednorazowym odbiorze (`consumed`).
 */
export class DevicePairingStore {
  private readonly filePath: string;
  private readonly identityStore: AccountIdentityStore;
  private readonly defaultTtlMs: number;
  private lockTail: Promise<void> = Promise.resolve();

  constructor(options: {
    authDir: string;
    identityStore: AccountIdentityStore;
    ttlMs?: number;
  }) {
    this.filePath = path.resolve(options.authDir, 'pairing-sessions.json');
    this.identityStore = options.identityStore;
    this.defaultTtlMs = typeof options.ttlMs === 'number' && options.ttlMs > 0 ? options.ttlMs : PAIRING_TTL_MS;
  }

  public async runExclusive<T>(task: () => Promise<T> | T): Promise<T> {
    const previous = this.lockTail;
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.lockTail = previous.then(() => current, () => current);

    await previous.catch(() => {});
    try {
      return await task();
    } finally {
      release();
    }
  }

  private loadAll(): Record<string, StoredPairingSession> {
    try {
      if (fs.existsSync(this.filePath)) {
        return JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as Record<string, StoredPairingSession>;
      }
    } catch {}
    return {};
  }

  private saveAll(records: Record<string, StoredPairingSession>): void {
    atomicWriteJsonSync(this.filePath, records);
  }

  private sweepExpiredAndStale(records: Record<string, StoredPairingSession>, now: number): boolean {
    let changed = false;
    for (const [id, rec] of Object.entries(records)) {
      if (!rec) {
        delete records[id];
        changed = true;
        continue;
      }
      if (
        (rec.status === 'pending' || rec.status === 'awaiting_approval' || rec.status === 'approved') &&
        rec.expiresAt <= now
      ) {
        rec.status = 'expired';
        changed = true;
      }
      const terminalAt =
        Math.max(
          Date.parse(rec.consumedAt || '') || 0,
          Date.parse(rec.cancelledAt || '') || 0,
          Date.parse(rec.rejectedAt || '') || 0,
          rec.status === 'expired' ? rec.expiresAt : 0
        ) || 0;
      if (
        (rec.status === 'consumed' ||
          rec.status === 'cancelled' ||
          rec.status === 'rejected' ||
          rec.status === 'expired') &&
        terminalAt > 0 &&
        now - terminalAt > PAIRING_TOMBSTONE_TTL_MS
      ) {
        delete records[id];
        changed = true;
      }
    }
    return changed;
  }

  private toOwnerStatus(rec: StoredPairingSession, now: number): PublicOwnerPairingStatus {
    return {
      pairingId: rec.pairingId,
      status: rec.status,
      createdAt: rec.createdAt,
      expiresAt: rec.expiresAt,
      remainingMs: Math.max(0, rec.expiresAt - now),
      candidateDeviceName: rec.candidateDeviceName,
      candidateDeviceType: rec.candidateDeviceType,
      claimedAt: rec.claimedAt,
      approvedAt: rec.approvedAt,
      consumedAt: rec.consumedAt,
      rejectedAt: rec.rejectedAt,
      cancelledAt: rec.cancelledAt
    };
  }

  public createPairingSession(params: {
    authenticatedUserId: string;
    initiatorDeviceId: string;
    initiatorDeviceName?: string;
    userAgent?: string;
    ttlMs?: number;
  }): {
    status: number;
    success: boolean;
    error?: string;
    code?: string;
    pairingId?: string;
    pairingToken?: string;
    expiresAt?: number;
    ttlSeconds?: number;
  } {
    const canonicalAccountId = this.identityStore.resolveCanonicalUserId(params.authenticatedUserId);
    if (!canonicalAccountId) {
      return { status: 401, success: false, code: 'UNAUTHORIZED', error: 'Wymagana autoryzowana sesja.' };
    }
    const owner = this.identityStore.findUserByAnyIdentifier(canonicalAccountId);
    if (!owner) {
      return { status: 404, success: false, code: 'ACCOUNT_NOT_FOUND', error: 'Konto nie istnieje.' };
    }

    const now = Date.now();
    const ttl = typeof params.ttlMs === 'number' && params.ttlMs > 0 ? params.ttlMs : this.defaultTtlMs;
    const records = this.loadAll();
    this.sweepExpiredAndStale(records, now);

    // Ograniczenie liczby równocześnie aktywnych sesji parowania dla konta — najstarsze oczekujące są anulowane
    const activeForAccount = Object.values(records)
      .filter(
        (r) =>
          r.accountId === owner.id &&
          (r.status === 'pending' || r.status === 'awaiting_approval' || r.status === 'approved')
      )
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

    while (activeForAccount.length >= MAX_ACTIVE_PAIRINGS_PER_USER) {
      const oldest = activeForAccount.shift();
      if (oldest) {
        oldest.status = 'cancelled';
        oldest.cancelledAt = new Date(now).toISOString();
      }
    }

    const pairingId = `qrp_${crypto.randomBytes(16).toString('hex')}`;
    const pairingToken = `kqp_${crypto.randomBytes(24).toString('hex')}`;
    const deviceFallback = sanitizeUserAgentToDevice(params.userAgent);
    const initiatorDeviceName = String(params.initiatorDeviceName || deviceFallback.deviceName || 'Urządzenie Kerykio')
      .trim()
      .slice(0, 80);

    records[pairingId] = {
      pairingId,
      tokenHash: sha256Hex(pairingToken),
      accountId: owner.id,
      initiatorDeviceId: params.initiatorDeviceId,
      initiatorDeviceName,
      status: 'pending',
      createdAt: new Date(now).toISOString(),
      expiresAt: now + ttl
    };

    this.saveAll(records);

    return {
      status: 201,
      success: true,
      pairingId,
      pairingToken,
      expiresAt: now + ttl,
      ttlSeconds: Math.round(ttl / 1000)
    };
  }

  public getPairingStatusForOwner(params: {
    authenticatedUserId: string;
    pairingId: string;
  }): {
    status: number;
    success: boolean;
    code?: string;
    error?: string;
    pairing?: PublicOwnerPairingStatus;
  } {
    const canonicalAccountId = this.identityStore.resolveCanonicalUserId(params.authenticatedUserId);
    if (!canonicalAccountId) {
      return { status: 401, success: false, code: 'UNAUTHORIZED', error: 'Wymagana autoryzowana sesja.' };
    }
    if (!PAIRING_ID_REGEX.test(String(params.pairingId || '').trim())) {
      return { status: 400, success: false, code: 'PAIRING_INVALID', error: 'Nieprawidłowy identyfikator sesji parowania.' };
    }

    const now = Date.now();
    const records = this.loadAll();
    const swept = this.sweepExpiredAndStale(records, now);
    const rec = records[params.pairingId.trim()];
    if (!rec || rec.accountId !== canonicalAccountId) {
      if (swept) this.saveAll(records);
      return { status: 404, success: false, code: 'PAIRING_NOT_FOUND', error: 'Nie znaleziono sesji parowania.' };
    }

    if (swept) {
      this.saveAll(records);
    }

    return {
      status: 200,
      success: true,
      pairing: this.toOwnerStatus(rec, now)
    };
  }

  public claimPairingToken(params: {
    pairingToken: string;
    requestedDeviceId?: string;
    userAgent?: string;
    deviceName?: string;
    deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
  }): {
    status: number;
    success: boolean;
    code?: string;
    error?: string;
    pairingId?: string;
    claimSecret?: string;
    pairingStatus?: DevicePairingStatus;
    initiatorDeviceName?: string;
    candidateDeviceName?: string;
    candidateDeviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
    expiresAt?: number;
  } {
    const cleanToken = extractPairingToken(params.pairingToken);
    if (!cleanToken || !PAIRING_TOKEN_REGEX.test(cleanToken)) {
      return {
        status: 400,
        success: false,
        code: 'PAIRING_INVALID',
        error: 'Nieprawidłowy format kodu parowania QR.'
      };
    }

    const now = Date.now();
    const records = this.loadAll();
    const swept = this.sweepExpiredAndStale(records, now);
    const candidateTokenHash = sha256Hex(cleanToken);

    let matched: StoredPairingSession | undefined;
    for (const rec of Object.values(records)) {
      if (rec && constantTimeHexEqual(rec.tokenHash, candidateTokenHash)) {
        matched = rec;
        break;
      }
    }

    if (!matched) {
      if (swept) this.saveAll(records);
      return {
        status: 401,
        success: false,
        code: 'PAIRING_INVALID',
        error: 'Nieprawidłowy lub nieaktywny kod parowania QR.'
      };
    }

    if (matched.status === 'expired' || matched.expiresAt <= now) {
      matched.status = 'expired';
      this.saveAll(records);
      return {
        status: 410,
        success: false,
        code: 'PAIRING_EXPIRED',
        error: 'Kod parowania QR wygasł. Wygeneruj nowy kod na pierwszym urządzeniu.'
      };
    }

    if (matched.status === 'cancelled') {
      if (swept) this.saveAll(records);
      return {
        status: 410,
        success: false,
        code: 'PAIRING_CANCELLED',
        error: 'Sesja parowania została anulowana.'
      };
    }

    if (matched.status === 'rejected') {
      if (swept) this.saveAll(records);
      return {
        status: 403,
        success: false,
        code: 'PAIRING_REJECTED',
        error: 'Parowanie zostało odrzucone przez właściciela konta.'
      };
    }

    if (matched.status !== 'pending') {
      if (swept) this.saveAll(records);
      return {
        status: 409,
        success: false,
        code: 'PAIRING_ALREADY_USED',
        error: 'Ten kod QR został już użyty lub zablokowany przez inną próbę parowania.'
      };
    }

    const uaParsed = sanitizeUserAgentToDevice(params.userAgent);
    const candidateDeviceName =
      typeof params.deviceName === 'string' && params.deviceName.trim()
        ? params.deviceName.trim().slice(0, 80)
        : uaParsed.deviceName;
    const candidateDeviceType = normalizeDeviceType(params.deviceType) || uaParsed.deviceType;
    const claimSecret = `kqc_${crypto.randomBytes(24).toString('hex')}`;

    matched.status = 'awaiting_approval';
    matched.claimedAt = new Date(now).toISOString();
    matched.claimSecretHash = sha256Hex(claimSecret);
    matched.candidateDeviceId = isValidDeviceId(params.requestedDeviceId)
      ? params.requestedDeviceId!.trim()
      : undefined;
    matched.candidateDeviceName = candidateDeviceName;
    matched.candidateDeviceType = candidateDeviceType;

    this.saveAll(records);

    return {
      status: 200,
      success: true,
      pairingId: matched.pairingId,
      claimSecret,
      pairingStatus: matched.status,
      initiatorDeviceName: matched.initiatorDeviceName,
      candidateDeviceName: matched.candidateDeviceName,
      candidateDeviceType: matched.candidateDeviceType,
      expiresAt: matched.expiresAt
    };
  }

  public approvePairingSession(params: {
    authenticatedUserId: string;
    pairingId: string;
  }): {
    status: number;
    success: boolean;
    code?: string;
    error?: string;
    pairing?: PublicOwnerPairingStatus;
  } {
    const canonicalAccountId = this.identityStore.resolveCanonicalUserId(params.authenticatedUserId);
    if (!canonicalAccountId) {
      return { status: 401, success: false, code: 'UNAUTHORIZED', error: 'Wymagana autoryzowana sesja.' };
    }
    if (!PAIRING_ID_REGEX.test(String(params.pairingId || '').trim())) {
      return { status: 400, success: false, code: 'PAIRING_INVALID', error: 'Nieprawidłowy identyfikator sesji parowania.' };
    }

    const now = Date.now();
    const records = this.loadAll();
    const swept = this.sweepExpiredAndStale(records, now);
    const rec = records[params.pairingId.trim()];

    if (!rec || rec.accountId !== canonicalAccountId) {
      if (swept) this.saveAll(records);
      return { status: 404, success: false, code: 'PAIRING_NOT_FOUND', error: 'Nie znaleziono sesji parowania.' };
    }

    if (rec.status === 'expired' || rec.expiresAt <= now) {
      rec.status = 'expired';
      this.saveAll(records);
      return { status: 410, success: false, code: 'PAIRING_EXPIRED', error: 'Sesja parowania wygasła.' };
    }

    if (rec.status === 'cancelled' || rec.status === 'rejected') {
      if (swept) this.saveAll(records);
      return {
        status: 409,
        success: false,
        code: rec.status === 'rejected' ? 'PAIRING_REJECTED' : 'PAIRING_CANCELLED',
        error: 'Sesja parowania nie jest już aktywna.'
      };
    }

    if (rec.status === 'pending') {
      if (swept) this.saveAll(records);
      return {
        status: 409,
        success: false,
        code: 'PAIRING_NOT_SCANNED',
        error: 'Kod QR nie został jeszcze zeskanowany przez nowe urządzenie.'
      };
    }

    if (rec.status === 'consumed' || rec.status === 'approved') {
      if (swept) this.saveAll(records);
      return {
        status: rec.status === 'approved' ? 200 : 409,
        success: rec.status === 'approved',
        code: rec.status === 'consumed' ? 'PAIRING_ALREADY_USED' : undefined,
        error: rec.status === 'consumed' ? 'Sesja parowania została już wykorzystana.' : undefined,
        pairing: this.toOwnerStatus(rec, now)
      };
    }

    rec.status = 'approved';
    rec.approvedAt = new Date(now).toISOString();
    this.saveAll(records);

    return {
      status: 200,
      success: true,
      pairing: this.toOwnerStatus(rec, now)
    };
  }

  public rejectPairingSession(params: {
    authenticatedUserId: string;
    pairingId: string;
  }): {
    status: number;
    success: boolean;
    code?: string;
    error?: string;
    pairing?: PublicOwnerPairingStatus;
  } {
    const canonicalAccountId = this.identityStore.resolveCanonicalUserId(params.authenticatedUserId);
    if (!canonicalAccountId) {
      return { status: 401, success: false, code: 'UNAUTHORIZED', error: 'Wymagana autoryzowana sesja.' };
    }
    if (!PAIRING_ID_REGEX.test(String(params.pairingId || '').trim())) {
      return { status: 400, success: false, code: 'PAIRING_INVALID', error: 'Nieprawidłowy identyfikator sesji parowania.' };
    }

    const now = Date.now();
    const records = this.loadAll();
    const swept = this.sweepExpiredAndStale(records, now);
    const rec = records[params.pairingId.trim()];

    if (!rec || rec.accountId !== canonicalAccountId) {
      if (swept) this.saveAll(records);
      return { status: 404, success: false, code: 'PAIRING_NOT_FOUND', error: 'Nie znaleziono sesji parowania.' };
    }

    if (rec.status === 'consumed') {
      if (swept) this.saveAll(records);
      return {
        status: 409,
        success: false,
        code: 'PAIRING_ALREADY_USED',
        error: 'Sesja została już wykorzystana. Możesz odwołać dostęp urządzenia z listy urządzeń.'
      };
    }

    rec.status = 'rejected';
    rec.rejectedAt = new Date(now).toISOString();
    this.saveAll(records);

    return {
      status: 200,
      success: true,
      pairing: this.toOwnerStatus(rec, now)
    };
  }

  public cancelPairingSession(params: {
    pairingId: string;
    authenticatedUserId?: string | null;
    claimSecret?: string;
  }): {
    status: number;
    success: boolean;
    code?: string;
    error?: string;
    pairingStatus?: DevicePairingStatus;
  } {
    const cleanId = String(params.pairingId || '').trim();
    if (!PAIRING_ID_REGEX.test(cleanId)) {
      return { status: 400, success: false, code: 'PAIRING_INVALID', error: 'Nieprawidłowy identyfikator sesji parowania.' };
    }

    const now = Date.now();
    const records = this.loadAll();
    const swept = this.sweepExpiredAndStale(records, now);
    const rec = records[cleanId];
    if (!rec) {
      if (swept) this.saveAll(records);
      return { status: 404, success: false, code: 'PAIRING_NOT_FOUND', error: 'Nie znaleziono sesji parowania.' };
    }

    const canonicalAccountId = params.authenticatedUserId
      ? this.identityStore.resolveCanonicalUserId(params.authenticatedUserId)
      : null;
    const isOwner = Boolean(canonicalAccountId && rec.accountId === canonicalAccountId);

    const cleanClaimSecret = String(params.claimSecret || '').trim();
    const isClaimer = Boolean(
      CLAIM_SECRET_REGEX.test(cleanClaimSecret) &&
        rec.claimSecretHash &&
        constantTimeHexEqual(sha256Hex(cleanClaimSecret), rec.claimSecretHash)
    );

    if (!isOwner && !isClaimer) {
      if (swept) this.saveAll(records);
      return { status: 403, success: false, code: 'FORBIDDEN', error: 'Brak uprawnień do anulowania tej sesji parowania.' };
    }

    if (rec.status === 'consumed') {
      if (swept) this.saveAll(records);
      return { status: 409, success: false, code: 'PAIRING_ALREADY_USED', error: 'Sesja parowania została już zakończona.' };
    }

    rec.status = 'cancelled';
    rec.cancelledAt = new Date(now).toISOString();
    this.saveAll(records);

    return {
      status: 200,
      success: true,
      pairingStatus: 'cancelled'
    };
  }

  public exchangeApprovedPairing(params: {
    pairingId: string;
    claimSecret: string;
    requestedDeviceId?: string;
    userAgent?: string;
    deviceName?: string;
    deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
  }): {
    status: number;
    success: boolean;
    code?: string;
    error?: string;
    pairingStatus?: DevicePairingStatus;
    expiresAt?: number;
    token?: string;
    deviceId?: string;
    user?: StoredAccountRecord;
  } {
    const cleanId = String(params.pairingId || '').trim();
    const cleanSecret = String(params.claimSecret || '').trim();
    if (!PAIRING_ID_REGEX.test(cleanId) || !CLAIM_SECRET_REGEX.test(cleanSecret)) {
      return {
        status: 400,
        success: false,
        code: 'PAIRING_INVALID',
        error: 'Nieprawidłowe dane sesji parowania.'
      };
    }

    const now = Date.now();
    const records = this.loadAll();
    const swept = this.sweepExpiredAndStale(records, now);
    const rec = records[cleanId];

    if (!rec || !rec.claimSecretHash || !constantTimeHexEqual(sha256Hex(cleanSecret), rec.claimSecretHash)) {
      if (swept) this.saveAll(records);
      return {
        status: 401,
        success: false,
        code: 'PAIRING_INVALID',
        error: 'Nieautoryzowane żądanie odbioru sesji parowania.'
      };
    }

    if (rec.status === 'consumed') {
      if (swept) this.saveAll(records);
      return {
        status: 409,
        success: false,
        code: 'PAIRING_ALREADY_USED',
        pairingStatus: 'consumed',
        error: 'Ten kod QR został już wykorzystany.'
      };
    }

    if (rec.status === 'rejected') {
      if (swept) this.saveAll(records);
      return {
        status: 403,
        success: false,
        code: 'PAIRING_REJECTED',
        pairingStatus: 'rejected',
        error: 'Połączenie zostało odrzucone na pierwszym urządzeniu.'
      };
    }

    if (rec.status === 'cancelled') {
      if (swept) this.saveAll(records);
      return {
        status: 410,
        success: false,
        code: 'PAIRING_CANCELLED',
        pairingStatus: 'cancelled',
        error: 'Parowanie zostało anulowane.'
      };
    }

    if (rec.status === 'expired' || rec.expiresAt <= now) {
      rec.status = 'expired';
      this.saveAll(records);
      return {
        status: 410,
        success: false,
        code: 'PAIRING_EXPIRED',
        pairingStatus: 'expired',
        error: 'Sesja parowania wygasła.'
      };
    }

    if (rec.status === 'awaiting_approval') {
      if (swept) this.saveAll(records);
      return {
        status: 202,
        success: true,
        pairingStatus: 'awaiting_approval',
        expiresAt: rec.expiresAt
      };
    }

    if (rec.status !== 'approved') {
      if (swept) this.saveAll(records);
      return {
        status: 409,
        success: false,
        code: 'PAIRING_ALREADY_USED',
        pairingStatus: rec.status,
        error: 'Sesja parowania nie jest gotowa do odbioru.'
      };
    }

    const owner = this.identityStore.findUserByAnyIdentifier(rec.accountId);
    if (!owner) {
      rec.status = 'cancelled';
      rec.cancelledAt = new Date(now).toISOString();
      this.saveAll(records);
      return {
        status: 404,
        success: false,
        code: 'ACCOUNT_NOT_FOUND',
        error: 'Konto docelowe nie istnieje.'
      };
    }

    const nowIso = new Date(now).toISOString();
    const validRequestedDevId = isValidDeviceId(params.requestedDeviceId)
      ? params.requestedDeviceId
      : rec.candidateDeviceId;

    const issued = this.identityStore.createDeviceSession(owner.id, {
      deviceId: validRequestedDevId,
      userAgent: params.userAgent,
      deviceName: params.deviceName || rec.candidateDeviceName,
      deviceType: normalizeDeviceType(params.deviceType) || rec.candidateDeviceType
    });
    const updatedOwner = this.identityStore.recordLastLogin(owner.id, nowIso) || owner;

    rec.status = 'consumed';
    rec.consumedAt = nowIso;
    rec.issuedDeviceId = issued.deviceId;
    this.saveAll(records);

    return {
      status: 200,
      success: true,
      pairingStatus: 'consumed',
      token: issued.token,
      deviceId: issued.deviceId,
      user: updatedOwner
    };
  }

  /**
   * Forces immediate expiration and tombstone cleanup of stale QR pairing sessions.
   */
  public sweepExpiredNow(nowMs: number = Date.now()): { swept: boolean; remainingCount: number } {
    const records = this.loadAll();
    const swept = this.sweepExpiredAndStale(records, nowMs);
    if (swept) {
      this.saveAll(records);
    }
    return { swept, remainingCount: Object.keys(records).length };
  }

  /**
   * Purges all QR pairing records associated with a deleted account.
   */
  public purgeAccountPairings(accountId: string): number {
    const cleanId = String(accountId || '').trim();
    if (!cleanId) return 0;
    const records = this.loadAll();
    let removed = 0;
    for (const [k, rec] of Object.entries(records)) {
      if (rec && rec.accountId === cleanId) {
        delete records[k];
        removed += 1;
      }
    }
    if (removed > 0) {
      this.saveAll(records);
    }
    return removed;
  }
}
