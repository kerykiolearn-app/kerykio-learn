import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { atomicWriteJsonSync } from './atomicFileWrite.ts';
import {
  generateRecoveryKey,
  generateUniqueStudentId,
  isValidCanonicalAccountId,
  isValidStudentUserId,
  normalizeRecoveryKey,
  normalizeUserId
} from '../utils/userIdentity.ts';
import {
  detectBrowserAndOsLabel,
  extractModelFromUserAgentString,
  formatFriendlyDeviceModel
} from '../utils/deviceIdentityClient.ts';

export interface StoredProductTutorialState {
  status: 'not_started' | 'in_progress' | 'completed';
  currentStepId?: string;
  startedAt?: string;
  completedAt?: string;
  updatedAt: string;
  version: number;
}

export interface StoredAccountRecord {
  id: string;
  uniqueStudentId?: string;
  name: string;
  username?: string;
  email?: string;
  phoneNumber?: string;
  avatarUrl?: string;
  passwordHash?: string;
  salt?: string;
  recoveryKeyHash?: string;
  recoveryKeySalt?: string;
  recoveryKeyUpdatedAt?: string;
  isEmailVerified?: boolean;
  authType?: 'user_id' | 'legacy_password';
  accountRole?: 'standard' | 'judge';
  isJudgeDemo?: boolean;
  createdAt: string;
  lastLoginAt?: string;
  productTutorial?: StoredProductTutorialState;
}

export interface StoredDeviceSession {
  userId: string;
  deviceId: string;
  deviceName?: string;
  customName?: boolean;
  deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
  createdAt: string;
  lastSeenAt: string;
  expiresAt: number;
  revokedAt?: string;
  revokedReason?: string;
}

export interface PublicDeviceSession {
  deviceId: string;
  deviceName: string;
  customName?: boolean;
  deviceType: 'desktop' | 'tablet' | 'mobile' | 'unknown';
  createdAt: string;
  lastSeenAt: string;
  expiresAt: number;
  isCurrent: boolean;
}

export interface SessionInspection {
  valid: boolean;
  reason: 'valid' | 'missing' | 'invalid' | 'expired' | 'revoked' | 'unknown_user';
  userId?: string;
  session?: StoredDeviceSession;
  storageKey?: string;
}

export const SESSION_COOKIE_NAME = 'kerykio_session';
export const LEGACY_COOKIE_NAMES = ['cogni_token', 'kerykio_token'];
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const REVOKED_SESSION_TOMBSTONE_MS = 24 * 60 * 60 * 1000;
export const DEVICE_ID_REGEX = /^dev_[a-f0-9]{12,48}$/i;

export function isValidDeviceId(rawDeviceId?: string | null): boolean {
  if (!rawDeviceId || typeof rawDeviceId !== 'string') return false;
  return DEVICE_ID_REGEX.test(rawDeviceId.trim());
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function hashRecoverySecret(recoveryKey: string, salt: string): string {
  return crypto.pbkdf2Sync(recoveryKey, salt, 100_000, 32, 'sha512').toString('hex');
}

export function verifyRecoverySecret(candidateKey: string, expectedHash: string, salt: string): boolean {
  const normalized = normalizeRecoveryKey(candidateKey);
  if (!normalized || !expectedHash || !salt) return false;
  const candidateBuf = Buffer.from(hashRecoverySecret(normalized, salt), 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (candidateBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(candidateBuf, expectedBuf);
}

export function generateSessionToken(): string {
  return `kst_${crypto.randomBytes(32).toString('hex')}`;
}

export function generateDeviceId(): string {
  return `dev_${crypto.randomBytes(12).toString('hex')}`;
}

export function sanitizeUserAgentToDevice(
  userAgentRaw?: string,
  modelHintRaw?: string,
  platformHintRaw?: string,
  platformVersionHintRaw?: string
): {
  deviceName: string;
  deviceType: 'desktop' | 'tablet' | 'mobile' | 'unknown';
} {
  const ua = String(userAgentRaw || '').trim();
  const resolvedModel =
    formatFriendlyDeviceModel(modelHintRaw) || (ua ? extractModelFromUserAgentString(ua) : '');

  if (!ua) {
    return {
      deviceName: resolvedModel ? `Przeglądarka • ${resolvedModel}` : 'Przeglądarka internetowa',
      deviceType: 'unknown'
    };
  }

  return detectBrowserAndOsLabel(ua, resolvedModel, {
    platform: platformHintRaw,
    platformVersion: platformVersionHintRaw
  });
}

export class AccountIdentityStore {
  private readonly authDir: string;
  private readonly usersDir: string;
  private readonly rateLimits = new Map<string, RateLimitBucket>();

  constructor(options: { authDir: string; usersDir: string }) {
    this.authDir = path.resolve(options.authDir);
    this.usersDir = path.resolve(options.usersDir);
  }

  private readJson<T>(filePath: string, fallback: T): T {
    try {
      if (fs.existsSync(filePath)) {
        return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
      }
    } catch {}
    return fallback;
  }

  private writeJson(filePath: string, data: unknown) {
    atomicWriteJsonSync(filePath, data);
  }

  public getRateLimitsFilePath(): string {
    return path.resolve(this.authDir, 'rate_limits.json');
  }

  public getUsersFilePath(): string {
    return path.resolve(this.authDir, 'users.json');
  }

  public getSessionsFilePath(): string {
    return path.resolve(this.authDir, 'sessions.json');
  }

  public resolveSafeUserDir(userId: string): string | null {
    const normalized = normalizeUserId(userId);
    if (!isValidCanonicalAccountId(normalized)) return null;
    const candidate = path.resolve(this.usersDir, normalized);
    const relative = path.relative(this.usersDir, candidate);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      return null;
    }
    return candidate;
  }

  public loadUsers(): StoredAccountRecord[] {
    return this.readJson<StoredAccountRecord[]>(this.getUsersFilePath(), []);
  }

  public saveUsers(users: StoredAccountRecord[]) {
    this.writeJson(this.getUsersFilePath(), users);
  }

  public recordLastLogin(userId: string, nowIso = new Date().toISOString()): StoredAccountRecord | undefined {
    const users = this.loadUsers();
    const user = users.find((u) => u.id === userId);
    if (!user) return undefined;
    user.lastLoginAt = nowIso;
    this.saveUsers(users);
    return user;
  }

  public findUserByAnyIdentifier(identifier: string): StoredAccountRecord | undefined {
    const normalized = normalizeUserId(identifier);
    if (!normalized) return undefined;
    const users = this.loadUsers();
    return users.find(
      (u) =>
        u.id === normalized ||
        (u.uniqueStudentId && normalizeUserId(u.uniqueStudentId) === normalized)
    );
  }

  /**
   * Resolves any account alias (either primary `usr_*` / `KL-UID-*` or linked `uniqueStudentId`)
   * to ONE canonical account ID (`user.id`), preventing split storage directories.
   */
  public resolveCanonicalUserId(identifier?: string | null): string | null {
    const normalized = normalizeUserId(identifier);
    if (!normalized) return null;
    const existing = this.findUserByAnyIdentifier(normalized);
    if (existing && isValidCanonicalAccountId(existing.id)) {
      return existing.id;
    }
    return isValidCanonicalAccountId(normalized) ? normalized : null;
  }

  public resetRateLimits(): void {
    this.rateLimits.clear();
    try {
      const filePath = this.getRateLimitsFilePath();
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {}
  }

  public checkRateLimitDetailed(
    bucketKey: string,
    limit: number = 12,
    windowMs: number = 60_000
  ): { allowed: boolean; remaining: number; retryAfterSeconds: number; resetAt: number } {
    const now = Date.now();
    const persistSharedBucket = bucketKey.startsWith('rl_');
    const rateLimitsPath = this.getRateLimitsFilePath();

    if (persistSharedBucket && fs.existsSync(rateLimitsPath)) {
      const diskBuckets = this.readJson<Record<string, RateLimitBucket>>(rateLimitsPath, {});
      for (const [k, entry] of Object.entries(diskBuckets || {})) {
        if (!entry || typeof entry.resetAt !== 'number' || entry.resetAt <= now) continue;
        const mem = this.rateLimits.get(k);
        if (!mem || mem.resetAt <= now || entry.count > mem.count) {
          this.rateLimits.set(k, { count: entry.count, resetAt: entry.resetAt });
        }
      }
    }

    if (this.rateLimits.size > 1024) {
      for (const [k, entry] of this.rateLimits.entries()) {
        if (entry.resetAt <= now) {
          this.rateLimits.delete(k);
        }
      }
      // Hard cap against synthetic key flooding: evict oldest inserted entries if still at/above 4096
      while (this.rateLimits.size >= 4096) {
        const oldestKey = this.rateLimits.keys().next().value;
        if (!oldestKey) break;
        this.rateLimits.delete(oldestKey);
      }
    }

    const flushSharedBuckets = () => {
      if (!persistSharedBucket) return;
      try {
        const snapshot: Record<string, RateLimitBucket> = {};
        let written = 0;
        for (const [k, v] of this.rateLimits.entries()) {
          if (k.startsWith('rl_') && v.resetAt > now) {
            snapshot[k] = v;
            written += 1;
            if (written >= 1024) break;
          }
        }
        this.writeJson(rateLimitsPath, snapshot);
      } catch {}
    };

    const existing = this.rateLimits.get(bucketKey);
    if (!existing || existing.resetAt <= now) {
      const resetAt = now + windowMs;
      this.rateLimits.set(bucketKey, { count: 1, resetAt });
      flushSharedBuckets();
      return {
        allowed: true,
        remaining: Math.max(0, limit - 1),
        retryAfterSeconds: Math.max(1, Math.ceil(windowMs / 1000)),
        resetAt
      };
    }

    if (existing.count >= limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
        resetAt: existing.resetAt
      };
    }

    existing.count += 1;
    flushSharedBuckets();
    return {
      allowed: true,
      remaining: Math.max(0, limit - existing.count),
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      resetAt: existing.resetAt
    };
  }

  public checkRateLimit(bucketKey: string, limit: number = 12, windowMs: number = 60_000): boolean {
    return this.checkRateLimitDetailed(bucketKey, limit, windowMs).allowed;
  }

  public extractTokenFromHeaders(headers: Record<string, any> | undefined, cookies: Record<string, string>): string {
    const authHeader = String(headers?.authorization || headers?.Authorization || '');
    if (authHeader.startsWith('Bearer ')) {
      const bearer = authHeader.slice(7).trim();
      if (bearer && bearer !== '1') return bearer;
    }
    if (cookies[SESSION_COOKIE_NAME] && cookies[SESSION_COOKIE_NAME] !== '1') {
      return cookies[SESSION_COOKIE_NAME];
    }
    for (const legacyCookie of LEGACY_COOKIE_NAMES) {
      const val = cookies[legacyCookie];
      if (val && val !== '1') {
        return val;
      }
    }
    return '';
  }

  /**
   * Inspects a raw token cleanly without exposing internals, distinguishing missing, invalid,
   * expired, revoked, and valid device sessions.
   */
  public inspectSession(rawToken: string): SessionInspection {
    if (!rawToken) {
      return { valid: false, reason: 'missing' };
    }
    const sessions = this.readJson<Record<string, StoredDeviceSession>>(this.getSessionsFilePath(), {});
    const hashedKey = `sha256:${hashSessionToken(rawToken)}`;
    const now = Date.now();

    let storageKey = '';
    let session = sessions[hashedKey];
    if (session) {
      storageKey = hashedKey;
    } else if (sessions[rawToken]) {
      // Backwards-compatible read of pre-Stage-1 plaintext session key
      storageKey = rawToken;
      session = sessions[rawToken];
    }

    if (!session) {
      return { valid: false, reason: 'invalid' };
    }
    if (session.revokedAt) {
      return { valid: false, reason: 'revoked', userId: session.userId, session, storageKey };
    }
    if (session.expiresAt <= now) {
      return { valid: false, reason: 'expired', userId: session.userId, session, storageKey };
    }
    if (!isValidCanonicalAccountId(session.userId)) {
      return { valid: false, reason: 'unknown_user' };
    }

    return {
      valid: true,
      reason: 'valid',
      userId: session.userId,
      session,
      storageKey
    };
  }

  /**
   * Resolves a raw bearer/cookie token against hashed session entries (with legacy plaintext fallback),
   * updating `lastSeenAt` at most once per minute to avoid unnecessary disk churn.
   */
  public resolveSession(
    rawToken: string,
    options?: { touch?: boolean }
  ): { userId: string; session: StoredDeviceSession; storageKey: string } | null {
    const inspected = this.inspectSession(rawToken);
    if (!inspected.valid || !inspected.userId || !inspected.session || !inspected.storageKey) {
      return null;
    }

    if (options?.touch !== false) {
      const now = Date.now();
      const lastSeenMs = Date.parse(inspected.session.lastSeenAt || '') || 0;
      if (now - lastSeenMs >= 60_000) {
        const sessions = this.readJson<Record<string, StoredDeviceSession>>(this.getSessionsFilePath(), {});
        const stored = sessions[inspected.storageKey];
        if (stored && !stored.revokedAt && stored.expiresAt > now) {
          stored.lastSeenAt = new Date(now).toISOString();
          this.writeJson(this.getSessionsFilePath(), sessions);
          inspected.session = stored;
        }
      }
    }

    return { userId: inspected.userId, session: inspected.session, storageKey: inspected.storageKey };
  }

  /**
   * Lists sanitized active sessions for an account without ever exposing tokens or hashes.
   */
  public listActiveSessionsForUser(userId: string, currentRawToken?: string): PublicDeviceSession[] {
    const canonicalUserId = this.resolveCanonicalUserId(userId);
    if (!canonicalUserId) return [];

    const sessions = this.readJson<Record<string, StoredDeviceSession>>(this.getSessionsFilePath(), {});
    const currentHashKey = currentRawToken ? `sha256:${hashSessionToken(currentRawToken)}` : '';
    const now = Date.now();

    const active: PublicDeviceSession[] = [];
    for (const [storageKey, s] of Object.entries(sessions)) {
      if (!s || s.userId !== canonicalUserId || s.revokedAt || s.expiresAt <= now) {
        continue;
      }
      const isCurrent = Boolean(
        currentRawToken && (storageKey === currentHashKey || storageKey === currentRawToken)
      );
      active.push({
        deviceId: s.deviceId,
        deviceName: s.deviceName || 'Urządzenie Kerykio',
        customName: Boolean(s.customName),
        deviceType: s.deviceType || 'unknown',
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        expiresAt: s.expiresAt,
        isCurrent
      });
    }

    return active.sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
      return (Date.parse(b.lastSeenAt) || 0) - (Date.parse(a.lastSeenAt) || 0);
    });
  }

  /**
   * Issues a new session token for a device while storing ONLY its SHA-256 hash on disk.
   * Reuses a valid caller-supplied `deviceId` (and supersedes its prior active token)
   * so page reloads or re-links on the same browser keep a stable device entry.
   */
  public createDeviceSession(
    userId: string,
    options?: {
      deviceId?: string;
      deviceName?: string;
      deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
      userAgent?: string;
      modelHint?: string;
    }
  ): { token: string; deviceId: string; session: StoredDeviceSession } {
    if (!isValidCanonicalAccountId(userId)) {
      throw new Error('Nieprawidłowy kanoniczny identyfikator konta.');
    }
    const token = generateSessionToken();
    const tokenHashKey = `sha256:${hashSessionToken(token)}`;
    const deviceMeta = sanitizeUserAgentToDevice(options?.userAgent, options?.modelHint);
    const deviceId = isValidDeviceId(options?.deviceId)
      ? options!.deviceId!.trim()
      : generateDeviceId();
    const nowIso = new Date().toISOString();

    const sessions = this.readJson<Record<string, StoredDeviceSession>>(this.getSessionsFilePath(), {});
    let preservedCustomName: string | undefined;
    const now = Date.now();
    for (const [k, s] of Object.entries(sessions)) {
      if (!s || s.expiresAt <= now) {
        delete sessions[k];
        continue;
      }
      if (s.revokedAt) {
        const revokedMs = Date.parse(s.revokedAt) || 0;
        if (!revokedMs || now - revokedMs > REVOKED_SESSION_TOMBSTONE_MS) {
          delete sessions[k];
        }
        continue;
      }
      // Supersede prior active token belonging to the exact same (userId, deviceId)
      if (s.userId === userId && s.deviceId === deviceId) {
        if (s.customName && s.deviceName) {
          preservedCustomName = s.deviceName;
        }
        delete sessions[k];
      }
    }

    const cleanOptionName =
      typeof options?.deviceName === 'string' ? options.deviceName.trim().slice(0, 80) : '';
    const session: StoredDeviceSession = {
      userId,
      deviceId,
      deviceName: preservedCustomName || cleanOptionName || deviceMeta.deviceName,
      ...(preservedCustomName ? { customName: true } : {}),
      deviceType: options?.deviceType || deviceMeta.deviceType,
      createdAt: nowIso,
      lastSeenAt: nowIso,
      expiresAt: Date.now() + SESSION_TTL_MS
    };

    sessions[tokenHashKey] = session;
    this.writeJson(this.getSessionsFilePath(), sessions);

    return { token, deviceId, session };
  }

  public renameDeviceSessionForUser(
    userId: string,
    targetDeviceId: string,
    nextNameRaw: string
  ): { success: boolean; deviceName?: string; error?: string } {
    const canonicalUserId = this.resolveCanonicalUserId(userId);
    if (!canonicalUserId || !targetDeviceId) {
      return { success: false, error: 'Nieprawidłowe dane sesji urządzenia.' };
    }
    const cleanName = String(nextNameRaw || '')
      .replace(/[\r\n\t\0<>`]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    if (cleanName.length < 2) {
      return { success: false, error: 'Nazwa urządzenia musi mieć co najmniej 2 znaki.' };
    }

    const sessions = this.readJson<Record<string, StoredDeviceSession>>(this.getSessionsFilePath(), {});
    let updated = 0;
    for (const s of Object.values(sessions)) {
      if (s && s.userId === canonicalUserId && s.deviceId === targetDeviceId && !s.revokedAt) {
        s.deviceName = cleanName;
        s.customName = true;
        updated += 1;
      }
    }
    if (updated === 0) {
      return { success: false, error: 'Nie znaleziono aktywnej sesji dla tego urządzenia.' };
    }
    this.writeJson(this.getSessionsFilePath(), sessions);
    return { success: true, deviceName: cleanName };
  }

  public refreshSessionDeviceNameIfDefault(
    userId: string,
    targetDeviceId: string,
    candidateNameRaw?: string,
    candidateType?: 'desktop' | 'tablet' | 'mobile' | 'unknown'
  ): boolean {
    const canonicalUserId = this.resolveCanonicalUserId(userId);
    const cleanCandidate = String(candidateNameRaw || '')
      .replace(/[\r\n\t]+/g, ' ')
      .trim()
      .slice(0, 80);
    if (!canonicalUserId || !targetDeviceId || !cleanCandidate) return false;

    const sessions = this.readJson<Record<string, StoredDeviceSession>>(this.getSessionsFilePath(), {});
    let changed = false;
    for (const s of Object.values(sessions)) {
      if (!s || s.userId !== canonicalUserId || s.deviceId !== targetDeviceId || s.revokedAt) {
        continue;
      }
      if (s.customName) continue;
      // Aktualizuj gdy nowa nazwa niesie bogatsze szczegóły (model w nawiasie lub wersję systemu np. Windows 11)
      const hasOsVersionDetail = (label: string): boolean =>
        /\b(?:Windows\s+(?:11|10|8\.1|8|7|Vista|XP)|macOS\s+\d+|Android\s+\d+|ChromeOS\s+\d+|iOS\s+\d+|iPadOS\s+\d+)/i.test(
          label
        );
      const currentHasModel = /\(.+\)/.test(s.deviceName || '');
      const candidateHasModel = /\(.+\)/.test(cleanCandidate);
      const currentHasOsVersion = hasOsVersionDetail(s.deviceName || '');
      const candidateHasOsVersion = hasOsVersionDetail(cleanCandidate);
      const currentRichness = (currentHasModel ? 2 : 0) + (currentHasOsVersion ? 1 : 0);
      const candidateRichness = (candidateHasModel ? 2 : 0) + (candidateHasOsVersion ? 1 : 0);
      if (
        (candidateRichness > currentRichness ||
          (candidateHasModel && candidateRichness >= currentRichness)) &&
        s.deviceName !== cleanCandidate
      ) {
        s.deviceName = cleanCandidate;
        if (candidateType && candidateType !== 'unknown') {
          s.deviceType = candidateType;
        }
        changed = true;
      }
    }
    if (changed) {
      this.writeJson(this.getSessionsFilePath(), sessions);
    }
    return changed;
  }

  public revokeSessionByToken(rawToken: string): boolean {
    if (!rawToken) return false;
    const sessions = this.readJson<Record<string, StoredDeviceSession>>(this.getSessionsFilePath(), {});
    const hashedKey = `sha256:${hashSessionToken(rawToken)}`;
    let removed = false;
    if (sessions[hashedKey]) {
      delete sessions[hashedKey];
      removed = true;
    }
    if (sessions[rawToken]) {
      delete sessions[rawToken];
      removed = true;
    }
    if (removed) {
      this.writeJson(this.getSessionsFilePath(), sessions);
    }
    return removed;
  }

  public revokeDeviceSessionForUser(userId: string, targetDeviceId: string, reason = 'revoked_by_user'): number {
    const canonicalUserId = this.resolveCanonicalUserId(userId);
    if (!canonicalUserId || !targetDeviceId) return 0;
    const sessions = this.readJson<Record<string, StoredDeviceSession>>(this.getSessionsFilePath(), {});
    const nowIso = new Date().toISOString();
    let count = 0;

    for (const s of Object.values(sessions)) {
      if (s && s.userId === canonicalUserId && s.deviceId === targetDeviceId && !s.revokedAt) {
        s.revokedAt = nowIso;
        s.revokedReason = reason;
        count += 1;
      }
    }
    if (count > 0) {
      this.writeJson(this.getSessionsFilePath(), sessions);
    }
    return count;
  }

  public revokeOtherSessionsForUser(userId: string, currentRawToken: string, reason = 'revoked_other_devices'): number {
    const canonicalUserId = this.resolveCanonicalUserId(userId);
    if (!canonicalUserId) return 0;
    const currentHashKey = currentRawToken ? `sha256:${hashSessionToken(currentRawToken)}` : '';
    const sessions = this.readJson<Record<string, StoredDeviceSession>>(this.getSessionsFilePath(), {});
    const nowIso = new Date().toISOString();
    let count = 0;

    for (const [storageKey, s] of Object.entries(sessions)) {
      if (!s || s.userId !== canonicalUserId || s.revokedAt) continue;
      if (currentRawToken && (storageKey === currentHashKey || storageKey === currentRawToken)) {
        continue;
      }
      s.revokedAt = nowIso;
      s.revokedReason = reason;
      count += 1;
    }
    if (count > 0) {
      this.writeJson(this.getSessionsFilePath(), sessions);
    }
    return count;
  }

  public revokeAllSessionsForUser(userId: string): number {
    const normalized = this.resolveCanonicalUserId(userId) || normalizeUserId(userId);
    const sessions = this.readJson<Record<string, StoredDeviceSession>>(this.getSessionsFilePath(), {});
    let count = 0;
    for (const [k, s] of Object.entries(sessions)) {
      if (s && s.userId === normalized) {
        delete sessions[k];
        count += 1;
      }
    }
    if (count > 0) {
      this.writeJson(this.getSessionsFilePath(), sessions);
    }
    return count;
  }

  /**
   * Prunes expired active sessions (>30d) and revoked session tombstones older than 24h.
   */
  public sweepExpiredSessions(nowMs: number = Date.now()): {
    removedExpired: number;
    removedRevokedTombstones: number;
  } {
    const sessions = this.readJson<Record<string, StoredDeviceSession>>(this.getSessionsFilePath(), {});
    let removedExpired = 0;
    let removedRevokedTombstones = 0;

    for (const [key, s] of Object.entries(sessions)) {
      if (!s) {
        delete sessions[key];
        removedExpired += 1;
        continue;
      }
      if (s.revokedAt) {
        const revokedAtMs = Date.parse(s.revokedAt);
        if (Number.isFinite(revokedAtMs) && nowMs - revokedAtMs > REVOKED_SESSION_TOMBSTONE_MS) {
          delete sessions[key];
          removedRevokedTombstones += 1;
        }
        continue;
      }
      if (typeof s.expiresAt === 'number' && s.expiresAt <= nowMs) {
        delete sessions[key];
        removedExpired += 1;
      }
    }

    if (removedExpired > 0 || removedRevokedTombstones > 0) {
      this.writeJson(this.getSessionsFilePath(), sessions);
    }
    return { removedExpired, removedRevokedTombstones };
  }

  /**
   * Ensures a user record has a hashed recovery key, generating one only if missing.
   * Returns plaintext key ONLY when newly generated.
   */
  public ensureRecoveryKey(user: StoredAccountRecord): string | undefined {
    if (user.recoveryKeyHash && user.recoveryKeySalt) {
      return undefined;
    }
    const recoveryKey = generateRecoveryKey();
    const salt = crypto.randomBytes(16).toString('hex');
    user.recoveryKeySalt = salt;
    user.recoveryKeyHash = hashRecoverySecret(recoveryKey, salt);
    user.recoveryKeyUpdatedAt = new Date().toISOString();
    return recoveryKey;
  }

  public rotateRecoveryKey(userId: string): { success: boolean; recoveryKey?: string; error?: string } {
    const users = this.loadUsers();
    const user = users.find((u) => u.id === userId);
    if (!user) {
      return { success: false, error: 'Konto nie istnieje.' };
    }
    const recoveryKey = generateRecoveryKey();
    const salt = crypto.randomBytes(16).toString('hex');
    user.recoveryKeySalt = salt;
    user.recoveryKeyHash = hashRecoverySecret(recoveryKey, salt);
    user.recoveryKeyUpdatedAt = new Date().toISOString();
    this.saveUsers(users);
    return { success: true, recoveryKey };
  }

  /**
   * Links or activates a passwordless Student User ID (KL-UID-...) on the backend.
   * - Preserves existing legacy `usr_*` or existing `KL-UID-*` canonical IDs without regenerating them.
   * - NEVER lets an unauthenticated caller hijack an already registered `KL-UID-*` (returns 409).
   */
  public activateOrLinkUserId(params: {
    authenticatedUserId: string | null;
    requestedStudentId?: string;
    preferredName?: string;
    avatarUrl?: string;
    createdAt?: string;
    deviceId?: string;
    userAgent?: string;
    deviceName?: string;
    deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
    initialProfile?: Record<string, any> | null;
    onProvisionUserStorage?: (userId: string, preferredName: string, createdAt: string, initialProfile?: Record<string, any> | null) => void;
  }): {
    status: number;
    success: boolean;
    error?: string;
    code?: string;
    user?: StoredAccountRecord;
    token?: string;
    deviceId?: string;
    recoveryKey?: string;
    isNewAccount?: boolean;
  } {
    const users = this.loadUsers();
    const requestedNormalized = params.requestedStudentId ? normalizeUserId(params.requestedStudentId) : '';

    if (requestedNormalized && !isValidStudentUserId(requestedNormalized)) {
      return {
        status: 400,
        success: false,
        code: 'INVALID_USER_ID',
        error: 'Nieprawidłowy format identyfikatora User ID.'
      };
    }

    // 1. Caller already holds a valid authenticated session: preserve canonical account ID and idempotently link uniqueStudentId
    if (params.authenticatedUserId) {
      const authUser = users.find((u) => u.id === params.authenticatedUserId);
      if (!authUser) {
        return { status: 401, success: false, code: 'SESSION_INVALID', error: 'Konto sesji nie istnieje.' };
      }

      if (authUser.uniqueStudentId && isValidStudentUserId(authUser.uniqueStudentId)) {
        // Already bound to a valid student ID — preserve it unconditionally
      } else if (requestedNormalized) {
        const collision = users.find(
          (u) =>
            u.id !== authUser.id &&
            (u.id === requestedNormalized || normalizeUserId(u.uniqueStudentId) === requestedNormalized)
        );
        if (collision) {
          return {
            status: 409,
            success: false,
            code: 'USER_ID_CONFLICT',
            error: 'Ten identyfikator User ID jest już przypisany do innego konta.'
          };
        }
        authUser.uniqueStudentId = requestedNormalized;
      } else {
        authUser.uniqueStudentId = this.generateUnusedStudentId(users);
      }

      if (params.preferredName && params.preferredName.trim() && (!authUser.name || authUser.name === 'Uczeń')) {
        authUser.name = params.preferredName.trim().slice(0, 60);
      }
      if (params.avatarUrl && !authUser.avatarUrl) {
        authUser.avatarUrl = params.avatarUrl;
      }

      const newlyMintedRecoveryKey = this.ensureRecoveryKey(authUser);
      this.saveUsers(users);

      return {
        status: 200,
        success: true,
        user: authUser,
        recoveryKey: newlyMintedRecoveryKey,
        isNewAccount: false
      };
    }

    // 2. Unauthenticated caller activating a new passwordless User ID account
    const finalStudentId = requestedNormalized || this.generateUnusedStudentId(users);
    const existingOwner = users.find(
      (u) =>
        u.id === finalStudentId ||
        (u.uniqueStudentId && normalizeUserId(u.uniqueStudentId) === finalStudentId)
    );

    if (existingOwner) {
      // CRITICAL SECURITY BOUNDARY: Never mint a session for an already existing account without Recovery Key or QR pairing!
      return {
        status: 409,
        success: false,
        code: 'ACCOUNT_ALREADY_EXISTS',
        error: 'To konto User ID już istnieje. Użyj opcji „Mam już konto” z kluczem odzyskiwania lub kodem QR.'
      };
    }

    const nowIso = new Date().toISOString();
    const minValidCreatedMs = Date.UTC(2020, 0, 1);
    const nowMs = Date.now();
    const candidateDates = [
      params.createdAt,
      typeof params.initialProfile?.createdAt === 'string' ? params.initialProfile.createdAt : undefined,
      typeof params.initialProfile?.updatedAt === 'string' ? params.initialProfile.updatedAt : undefined
    ];
    let resolvedCreatedAt = nowIso;
    for (const candidate of candidateDates) {
      if (typeof candidate !== 'string' || !candidate.trim()) continue;
      const ms = Date.parse(candidate);
      if (Number.isFinite(ms) && ms >= minValidCreatedMs && ms <= nowMs + 60_000) {
        resolvedCreatedAt = new Date(ms).toISOString();
        break;
      }
    }
    const createdAt = resolvedCreatedAt;
    const displayName = (params.preferredName || '').trim().slice(0, 60) || 'Uczeń';
    const newUser: StoredAccountRecord = {
      id: finalStudentId,
      uniqueStudentId: finalStudentId,
      name: displayName,
      avatarUrl: params.avatarUrl,
      authType: 'user_id',
      isEmailVerified: true,
      createdAt,
      lastLoginAt: nowIso
    };

    const recoveryKey = this.ensureRecoveryKey(newUser);
    users.push(newUser);
    this.saveUsers(users);

    if (params.onProvisionUserStorage) {
      params.onProvisionUserStorage(newUser.id, displayName, createdAt, params.initialProfile);
    }

    const issued = this.createDeviceSession(newUser.id, {
      deviceId: params.deviceId,
      userAgent: params.userAgent,
      deviceName: params.deviceName,
      deviceType: params.deviceType
    });

    return {
      status: 200,
      success: true,
      user: newUser,
      token: issued.token,
      deviceId: issued.deviceId,
      recoveryKey,
      isNewAccount: true
    };
  }

  /**
   * Tworzy nowe, w pełni odizolowane konto demonstracyjne z rolą `judge`
   * dla sędziów konkursowych (unikalne KL-UID, klucz odzyskiwania i sesja urządzenia).
   */
  public createJudgeDemoAccount(params: {
    preferredName: string;
    deviceId?: string;
    userAgent?: string;
    deviceName?: string;
    deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
    createdAt?: string;
  }): {
    user: StoredAccountRecord;
    token: string;
    deviceId: string;
    recoveryKey: string;
  } {
    const users = this.loadUsers();
    const uid = this.generateUnusedStudentId(users);
    const nowIso = new Date().toISOString();
    const createdAt =
      params.createdAt && Number.isFinite(Date.parse(params.createdAt))
        ? new Date(Date.parse(params.createdAt)).toISOString()
        : nowIso;
    const displayName = (params.preferredName || '').trim().slice(0, 60) || 'Sędzia';

    const newUser: StoredAccountRecord = {
      id: uid,
      uniqueStudentId: uid,
      name: displayName,
      authType: 'user_id',
      accountRole: 'judge',
      isJudgeDemo: true,
      isEmailVerified: true,
      createdAt,
      lastLoginAt: nowIso,
      productTutorial: {
        status: 'not_started',
        updatedAt: nowIso,
        version: 1
      }
    };

    const recoveryKey = this.ensureRecoveryKey(newUser) || generateRecoveryKey();
    users.push(newUser);
    this.saveUsers(users);

    const issued = this.createDeviceSession(newUser.id, {
      deviceId: params.deviceId,
      userAgent: params.userAgent,
      deviceName: params.deviceName,
      deviceType: params.deviceType
    });

    return {
      user: newUser,
      token: issued.token,
      deviceId: issued.deviceId,
      recoveryKey
    };
  }

  /**
   * Restores an existing account using User ID (KL-UID-... or linked usr_*) + Recovery Key.
   */
  public restoreAccountWithRecoveryKey(params: {
    userId: string;
    recoveryKey: string;
    deviceId?: string;
    userAgent?: string;
    deviceName?: string;
    deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
  }): {
    status: number;
    success: boolean;
    error?: string;
    user?: StoredAccountRecord;
    token?: string;
    deviceId?: string;
  } {
    const cleanUid = normalizeUserId(params.userId);
    const cleanKey = normalizeRecoveryKey(params.recoveryKey);

    if (!isValidCanonicalAccountId(cleanUid) || !cleanKey) {
      return {
        status: 400,
        success: false,
        error: 'Podaj poprawny identyfikator User ID oraz Klucz Odzyskiwania.'
      };
    }

    const users = this.loadUsers();
    const user = users.find(
      (u) =>
        u.id === cleanUid ||
        (u.uniqueStudentId && normalizeUserId(u.uniqueStudentId) === cleanUid)
    );

    if (!user || !user.recoveryKeyHash || !user.recoveryKeySalt) {
      return {
        status: 401,
        success: false,
        error: 'Nieprawidłowy identyfikator User ID lub Klucz Odzyskiwania.'
      };
    }

    const ok = verifyRecoverySecret(cleanKey, user.recoveryKeyHash, user.recoveryKeySalt);
    if (!ok) {
      return {
        status: 401,
        success: false,
        error: 'Nieprawidłowy identyfikator User ID lub Klucz Odzyskiwania.'
      };
    }

    user.lastLoginAt = new Date().toISOString();
    this.saveUsers(users);

    const issued = this.createDeviceSession(user.id, {
      deviceId: params.deviceId,
      userAgent: params.userAgent,
      deviceName: params.deviceName,
      deviceType: params.deviceType
    });

    return {
      status: 200,
      success: true,
      user,
      token: issued.token,
      deviceId: issued.deviceId
    };
  }

  public getProductTutorialState(userId: string): StoredProductTutorialState {
    const user = this.findUserByAnyIdentifier(userId);
    if (user?.productTutorial && typeof user.productTutorial === 'object') {
      return user.productTutorial;
    }
    return {
      status: 'not_started',
      updatedAt: new Date().toISOString(),
      version: 1
    };
  }

  public updateProductTutorialState(
    userId: string,
    patch: Partial<StoredProductTutorialState>
  ): StoredProductTutorialState | undefined {
    const users = this.loadUsers();
    const user = users.find(
      (u) => u.id === userId || (u.uniqueStudentId && normalizeUserId(u.uniqueStudentId) === normalizeUserId(userId))
    );
    if (!user) return undefined;

    const nowIso = new Date().toISOString();
    const prev: StoredProductTutorialState = user.productTutorial || {
      status: 'not_started',
      updatedAt: nowIso,
      version: 1
    };

    // Monotonic status transition: once completed on the account, it stays completed permanently.
    const requestedStatus = patch.status;
    let nextStatus = prev.status;
    if (prev.status === 'completed') {
      nextStatus = 'completed';
    } else if (requestedStatus === 'completed') {
      nextStatus = 'completed';
    } else if (requestedStatus === 'in_progress') {
      nextStatus = 'in_progress';
    }

    const nextState: StoredProductTutorialState = {
      status: nextStatus,
      currentStepId:
        nextStatus === 'completed'
          ? undefined
          : typeof patch.currentStepId === 'string' && patch.currentStepId.trim()
          ? patch.currentStepId.trim().slice(0, 80)
          : prev.currentStepId,
      startedAt: prev.startedAt || patch.startedAt || (nextStatus !== 'not_started' ? nowIso : undefined),
      completedAt: prev.completedAt || (nextStatus === 'completed' ? patch.completedAt || nowIso : undefined),
      updatedAt: nowIso,
      version: 1
    };

    user.productTutorial = nextState;
    this.saveUsers(users);
    return nextState;
  }

  public toPublicUserPayload(user: StoredAccountRecord, deviceId?: string) {
    return {
      id: user.id,
      uniqueStudentId: user.uniqueStudentId || (isValidStudentUserId(user.id) ? user.id : undefined),
      deviceId,
      hasRecoveryKey: Boolean(user.recoveryKeyHash && user.recoveryKeySalt),
      name: user.name,
      username: user.username,
      email: user.email,
      phoneNumber: user.phoneNumber,
      avatarUrl: user.avatarUrl,
      isEmailVerified: Boolean(user.isEmailVerified),
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      accountRole: user.accountRole || 'standard',
      isJudgeDemo: Boolean(user.isJudgeDemo || user.accountRole === 'judge'),
      productTutorial: user.productTutorial
    };
  }

  private generateUnusedStudentId(existingUsers: StoredAccountRecord[]): string {
    for (let i = 0; i < 16; i++) {
      const candidate = generateUniqueStudentId();
      const collision = existingUsers.some(
        (u) => u.id === candidate || normalizeUserId(u.uniqueStudentId) === candidate
      );
      if (!collision) return candidate;
    }
    return generateUniqueStudentId();
  }
}
