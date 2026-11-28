import type { UserAccount, AuthState } from '../types/index.ts';
import { isValidCanonicalAccountId, normalizeRecoveryKey, normalizeUserId } from '../utils/userIdentity.ts';
import { listLocalStorageKeys, safeSetLocalStorageItem } from '../utils/storageQuota.ts';
import { resolveClientDeviceIdentity } from '../utils/deviceIdentityClient.ts';

export const TOKEN_KEY = 'kerykio_learn_auth_token_v3';
export const CURRENT_ACCOUNT_KEY = 'kerykio_learn_account_v3';
export const DEVICE_ID_KEY = 'kerykio_learn_device_id_v1';
const SESSION_COOKIE_MAX_AGE_SECONDS = 2592000; // 30 dni

function persistClientSessionCookieMarker(): void {
  if (typeof document === 'undefined') return;
  try {
    const expires = new Date(Date.now() + SESSION_COOKIE_MAX_AGE_SECONDS * 1000).toUTCString();
    const isHttps = typeof window !== 'undefined' && window.location?.protocol === 'https:';
    const secureFlag = isHttps ? '; Secure' : '';
    document.cookie = `kerykio_token=1; path=/; max-age=${SESSION_COOKIE_MAX_AGE_SECONDS}; expires=${expires}; SameSite=Lax${secureFlag}`;
  } catch {}
}

function clearClientSessionCookieMarker(): void {
  if (typeof document === 'undefined') return;
  try {
    const isHttps = typeof window !== 'undefined' && window.location?.protocol === 'https:';
    const secureFlag = isHttps ? '; Secure' : '';
    document.cookie = `kerykio_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; SameSite=Lax${secureFlag}`;
    if (secureFlag) {
      document.cookie = 'kerykio_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; SameSite=Lax';
    }
  } catch {}
}

export type AuthListener = (account: UserAccount | null) => void;
export type AuthStateListener = (state: AuthState) => void;

export interface ActivateUidResult {
  success: boolean;
  account?: UserAccount;
  recoveryKey?: string;
  isNewAccount?: boolean;
  conflict?: boolean;
  error?: string;
}

export type QrPairingStatusType =
  | 'pending'
  | 'awaiting_approval'
  | 'approved'
  | 'consumed'
  | 'cancelled'
  | 'rejected'
  | 'expired';

export interface QrPairingSessionInfo {
  pairingId: string;
  pairingToken: string;
  pairingUrl: string;
  expiresAt: number;
  ttlSeconds: number;
}

export interface QrPairingOwnerStatus {
  pairingId: string;
  status: QrPairingStatusType;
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

export interface ConnectedDeviceSession {
  deviceId: string;
  deviceName: string;
  deviceType: 'desktop' | 'tablet' | 'mobile' | 'unknown';
  createdAt: string;
  lastSeenAt: string;
  expiresAt: number;
  isCurrent: boolean;
  customName?: boolean;
}

export interface QrPairingClaimResult {
  pairingId: string;
  claimSecret: string;
  status: QrPairingStatusType;
  initiatorDeviceName: string;
  candidateDeviceName?: string;
  candidateDeviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
  expiresAt: number;
}

export function migrateGuestScopedStorageToUser(targetUserId: string): void {
  if (!targetUserId || typeof localStorage === 'undefined') return;
  const keys = listLocalStorageKeys();
  if (keys.length === 0) return;

  const pendingEntries: Array<{ key: string; targetKey: string; val: string }> = [];
  for (const key of keys) {
    if (!key.startsWith('kerykio_guest_')) continue;
    const suffix = key.slice('kerykio_guest_'.length);
    if (!suffix || suffix === 'session_scope_v1') continue;
    const targetKey = `kerykio_user_${targetUserId}_${suffix}`;
    try {
      const val = localStorage.getItem(key);
      if (val === null) continue;
      const existing = localStorage.getItem(targetKey);
      if (existing === null) {
        pendingEntries.push({ key, targetKey, val });
      } else if (key !== targetKey && val.length > 50_000) {
        // Duplikat >50 KB jest już bezpiecznie zapisany w przestrzeni użytkownika — zwolnij kopię gościa,
        // aby nie przekroczyć limitu 5 MB przeglądarki przy kolejnych kluczach.
        try {
          localStorage.removeItem(key);
        } catch {}
      }
    } catch {}
  }

  // Migruj od najmniejszych (profil, postęp, pamięć, kategorie, fiszki, quizy, rozmowy, cele),
  // a każdy klucz izoluj osobnym try/catch, aby błąd jednego nie przerwał reszty.
  pendingEntries.sort((a, b) => a.val.length - b.val.length);

  for (const entry of pendingEntries) {
    try {
      const copied = safeSetLocalStorageItem(entry.targetKey, entry.val, targetUserId);
      if (copied && entry.val.length > 50_000 && localStorage.getItem(entry.targetKey) === entry.val) {
        try {
          localStorage.removeItem(entry.key);
        } catch {}
      }
    } catch (err) {
      console.warn('[AuthService] Nie udało się zmigrować klucza gościa:', entry.key, err);
    }
  }
}

async function fetchWithTransientRetry(
  input: RequestInfo | URL,
  init: RequestInit,
  retries = 2
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (init.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      return await fetch(input, init);
    } catch (err: any) {
      if (err?.name === 'AbortError' || init.signal?.aborted) {
        throw err;
      }
      lastErr = err;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
  }
  const msg = String((lastErr as any)?.message || '');
  if (/failed to fetch|networkerror|load failed/i.test(msg)) {
    throw new Error('Chwilowa przerwa połączenia z serwerem — spróbuj ponownie za moment.');
  }
  throw lastErr;
}

async function safeParseJsonResponse(res: Response): Promise<any> {
  if (typeof (res as any).text !== 'function' && typeof (res as any).json === 'function') {
    try {
      return await res.json();
    } catch {
      return { success: Boolean(res.ok) };
    }
  }
  const rawText = await res.text();
  if (!rawText || !rawText.trim()) {
    return {
      success: false,
      error:
        res.status === 404
          ? 'Endpoint backendu nie odpowiedział (404). Odśwież lub zrestartuj serwer aplikacji.'
          : `Serwer zwrócił pustą odpowiedź (HTTP ${res.status}).`
    };
  }
  try {
    return JSON.parse(rawText);
  } catch {
    return {
      success: false,
      error: `Serwer zwrócił nieprawidłową odpowiedź (HTTP ${res.status}).`
    };
  }
}

class AuthService {
  private token: string | null = null;
  private deviceId: string | null = null;
  private currentAccount: UserAccount | null = null;
  private authState: AuthState = 'UNAUTHENTICATED';
  private listeners: Set<AuthListener> = new Set();
  private stateListeners: Set<AuthStateListener> = new Set();
  private resetHandlers: Set<() => void> = new Set();
  private beforeDeleteHandlers: Set<() => void> = new Set();
  private lastIssuedRecoveryKey: string | null = null;
  private lastSessionError: string | null = null;
  private bootstrapRestorePromise: Promise<UserAccount | null> | null = null;

  public registerResetHandler(handler: () => void): () => void {
    this.resetHandlers.add(handler);
    return () => this.resetHandlers.delete(handler);
  }

  public registerBeforeDeleteHandler(handler: () => void): () => void {
    this.beforeDeleteHandlers.add(handler);
    return () => this.beforeDeleteHandlers.delete(handler);
  }

  constructor() {
    this.init();
  }

  private init() {
    let storage: Storage | undefined;
    try {
      storage = typeof globalThis !== 'undefined' ? (globalThis as any).localStorage : undefined;
    } catch {
      return;
    }
    if (!storage || typeof storage.getItem !== 'function') return;

    const hasCookies = typeof document !== 'undefined' && typeof document.cookie === 'string';
    const hasKerykioCookie = Boolean(hasCookies && /(?:^|;\s*)kerykio_token=([^;]+)/.test(document.cookie));

    // Pobierz token sesji i identyfikator urządzenia z localStorage (ciasteczko serwerowe kerykio_session jest HttpOnly)
    const storedToken = storage.getItem(TOKEN_KEY);
    const storedDeviceId = storage.getItem(DEVICE_ID_KEY);
    const savedAccount = storage.getItem(CURRENT_ACCOUNT_KEY);
    let parsedAccount: UserAccount | null = null;
    if (savedAccount) {
      try {
        parsedAccount = JSON.parse(savedAccount);
      } catch {}
    }

    // Jeśli użytkownik wyczyścił ciasteczka w przeglądarce, a w localStorage pozostały dane zalogowanego konta:
    // Bezwzględnie czyścimy stan sesji, unieważniamy stare konto i przywracamy czystego Gościa.
    const invalidatedByCookieClear = Boolean(hasCookies && !hasKerykioCookie && parsedAccount && !parsedAccount.isGuest);
    if (invalidatedByCookieClear) {
      try {
        storage.removeItem(TOKEN_KEY);
        storage.removeItem(CURRENT_ACCOUNT_KEY);
        storage.removeItem(DEVICE_ID_KEY);
      } catch {}
      parsedAccount = null;
      this.token = null;
      this.deviceId = null;
    } else {
      this.token = storedToken;
      this.deviceId = storedDeviceId || parsedAccount?.deviceId || null;
    }

    if (!parsedAccount) {
      this.currentAccount = {
        id: 'guest-' + Date.now(),
        isGuest: true,
        name: 'Gość',
        createdAt: new Date().toISOString()
      };
      if (!invalidatedByCookieClear) {
        try {
          storage.setItem(CURRENT_ACCOUNT_KEY, JSON.stringify(this.currentAccount));
        } catch {}
      }
      this.authState = 'UNAUTHENTICATED';
    } else {
      this.currentAccount = parsedAccount;
      this.authState = this.currentAccount.isGuest ? 'UNAUTHENTICATED' : 'AUTHENTICATED';
    }

    // Jeśli posiadamy ważną lokalną sesję konta, zweryfikuj tożsamość na backendzie
    if (!invalidatedByCookieClear && parsedAccount && !parsedAccount.isGuest && typeof fetch === 'function') {
      persistClientSessionCookieMarker();
      this.authState = 'AUTHENTICATING';
      this.fetchCurrentUser().catch(() => {});
    } else if (
      (invalidatedByCookieClear || !parsedAccount || parsedAccount.isGuest) &&
      typeof window !== 'undefined' &&
      typeof fetch === 'function'
    ) {
      // Jeśli przeglądarka mobilna usunęła localStorage/marker JS, ale ciasteczko HttpOnly kerykio_session przetrwało — odzyskaj sesję z serwera
      this.tryRestoreServerCookieSession().catch(() => {});
    }
  }

  public subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener);
    listener(this.currentAccount);
    return () => this.listeners.delete(listener);
  }

  public subscribeAuthState(listener: AuthStateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.authState);
    return () => this.stateListeners.delete(listener);
  }

  private setAuthState(state: AuthState) {
    this.authState = state;
    this.stateListeners.forEach((fn) => {
      try {
        fn(state);
      } catch (e) {
        console.error('Błąd listenera authState:', e);
      }
    });
  }

  private notify() {
    this.listeners.forEach((fn) => fn(this.currentAccount));
  }

  public getToken(): string | null {
    return this.token;
  }

  public getDeviceId(): string | null {
    if (this.deviceId) return this.deviceId;
    try {
      const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(DEVICE_ID_KEY) : null;
      if (stored) {
        this.deviceId = stored;
        return stored;
      }
    } catch {}
    return this.currentAccount?.deviceId || null;
  }

  public getAuthHeaders(extraHeaders?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { ...(extraHeaders || {}) };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    const devId = this.getDeviceId();
    if (devId) {
      headers['X-Kerykio-Device-Id'] = devId;
    }
    return headers;
  }

  public getLastSessionError(): string | null {
    return this.lastSessionError;
  }

  public clearLastSessionError(): void {
    this.lastSessionError = null;
  }

  public getAuthState(): AuthState {
    return this.authState;
  }

  public getCurrentAccount(): UserAccount {
    return (
      this.currentAccount || {
        id: 'guest',
        isGuest: true,
        name: 'Gość',
        createdAt: new Date().toISOString()
      }
    );
  }

  public isAuthenticated(): boolean {
    return !!this.token && !this.currentAccount?.isGuest && this.authState === 'AUTHENTICATED';
  }

  /**
   * Rejestracja użytkownika (#username + hasło)
   * Wspiera elastycznie format (#username, password, name?) oraz legacy (name, email, password).
   */
  public async register(
    usernameOrName: string,
    passwordOrEmail: string,
    nameOrPassword?: string
  ): Promise<UserAccount> {
    this.setAuthState('AUTHENTICATING');
    try {
      let username: string;
      let password: string;
      let name: string | undefined;
      let email: string | undefined;

      if (nameOrPassword !== undefined) {
        if (passwordOrEmail.includes('@')) {
          // Legacy podpis: register(name, email, password)
          name = usernameOrName;
          email = passwordOrEmail;
          username = usernameOrName.startsWith('#') ? usernameOrName : `#${usernameOrName.toLowerCase().replace(/\s+/g, '')}`;
          password = nameOrPassword;
        } else {
          // Nowy podpis: register(username, password, name)
          username = usernameOrName;
          password = passwordOrEmail;
          name = nameOrPassword;
        }
      } else {
        username = usernameOrName;
        password = passwordOrEmail;
        name = usernameOrName.replace(/^#/, '');
      }

      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          password,
          name: name || username.replace(/^#/, ''),
          email
        })
      });

      const data: any = await res.json();
      if (!res.ok) {
        this.setAuthState('AUTH_ERROR');
        throw new Error(data.error || 'Nie udało się zarejestrować konta.');
      }

      this.token = data.token;
      if (this.token) {
        try {
          localStorage.setItem(TOKEN_KEY, this.token);
          if (data.deviceId) localStorage.setItem(DEVICE_ID_KEY, data.deviceId);
        } catch {}
        persistClientSessionCookieMarker();
      }

      const registeredAccount: UserAccount = {
        id: data.user.id,
        uniqueStudentId: data.user.uniqueStudentId,
        deviceId: data.deviceId || data.user.deviceId,
        hasRecoveryKey: Boolean(data.user.hasRecoveryKey),
        isGuest: false,
        name: data.user.name,
        username: data.user.username,
        email: data.user.email,
        isEmailVerified: true,
        createdAt: data.user.createdAt
      };

      this.currentAccount = registeredAccount;
      localStorage.setItem(CURRENT_ACCOUNT_KEY, JSON.stringify(registeredAccount));
      this.setAuthState('AUTHENTICATED');
      this.resetHandlers.forEach((handler) => {
        try {
          handler();
        } catch (e) {
          console.error('Błąd przeładowania serwisu po rejestracji:', e);
        }
      });
      this.notify();

      return registeredAccount;
    } catch (err) {
      this.setAuthState('AUTH_ERROR');
      throw err;
    }
  }

  /**
   * Logowanie z identyfikatorem (#username) i hasłem
   */
  public async login(username: string, password: string): Promise<UserAccount> {
    this.setAuthState('AUTHENTICATING');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          password,
          email: username.includes('@') ? username : undefined
        })
      });

      const data: any = await res.json();
      if (!res.ok) {
        this.setAuthState('AUTH_ERROR');
        throw new Error(data.error || 'Nie udało się zalogować.');
      }

      this.token = data.token;
      if (this.token) {
        try {
          localStorage.setItem(TOKEN_KEY, this.token);
          if (data.deviceId) localStorage.setItem(DEVICE_ID_KEY, data.deviceId);
        } catch {}
        persistClientSessionCookieMarker();
      }

      const loggedAccount: UserAccount = {
        id: data.user.id,
        uniqueStudentId: data.user.uniqueStudentId,
        deviceId: data.deviceId || data.user.deviceId,
        hasRecoveryKey: Boolean(data.user.hasRecoveryKey),
        isGuest: false,
        name: data.user.name,
        username: data.user.username,
        email: data.user.email,
        isEmailVerified: data.user.isEmailVerified,
        createdAt: data.user.createdAt,
        lastLoginAt: data.user.lastLoginAt
      };

      this.currentAccount = loggedAccount;
      localStorage.setItem(CURRENT_ACCOUNT_KEY, JSON.stringify(loggedAccount));
      this.setAuthState('AUTHENTICATED');
      this.resetHandlers.forEach((handler) => {
        try {
          handler();
        } catch (e) {
          console.error('Błąd przeładowania serwisu po logowaniu:', e);
        }
      });
      this.notify();

      return loggedAccount;
    } catch (err) {
      this.setAuthState('AUTH_ERROR');
      throw err;
    }
  }

  /**
   * Próba odzyskania trwałej sesji konta na podstawie serwerowego ciasteczka HttpOnly (kerykio_session)
   */
  public async tryRestoreServerCookieSession(): Promise<UserAccount | null> {
    if (typeof window === 'undefined' || typeof fetch !== 'function') {
      this.setAuthState('UNAUTHENTICATED');
      return null;
    }
    if (this.bootstrapRestorePromise) {
      return this.bootstrapRestorePromise;
    }

    this.bootstrapRestorePromise = (async () => {
      try {
        const deviceIdentity = await resolveClientDeviceIdentity().catch(() => null);
        const headers: Record<string, string> = {};
        if (deviceIdentity?.deviceName) {
          headers['X-Kerykio-Device-Name'] = encodeURIComponent(deviceIdentity.deviceName);
        }
        const devId = this.getDeviceId();
        if (devId) {
          headers['X-Kerykio-Device-Id'] = devId;
        }
        const res = await fetch('/api/auth/bootstrap', {
          credentials: 'include',
          headers
        });
        if (!res.ok) {
          if (!this.currentAccount || this.currentAccount.isGuest) {
            this.setAuthState('UNAUTHENTICATED');
          }
          return null;
        }
        const data: any = await res.json();
        if (!data?.authenticated || !data?.token || !data?.user) {
          if (!this.currentAccount || this.currentAccount.isGuest) {
            this.setAuthState('UNAUTHENTICATED');
          }
          return null;
        }
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.removeItem('kerykio_learn_skipped_onboarding');
            localStorage.setItem('kerykio_session_mode', 'personalized');
          }
        } catch {}
        return this.applyAuthorizedAccountSession({
          token: data.token,
          deviceId: data.deviceId,
          user: data.user
        });
      } catch {
        if (!this.currentAccount || this.currentAccount.isGuest) {
          this.setAuthState('UNAUTHENTICATED');
        }
        return null;
      } finally {
        this.bootstrapRestorePromise = null;
      }
    })();

    return this.bootstrapRestorePromise;
  }

  /**
   * Sprawdzenie tożsamości z tokena backendu (Bearer lub ciasteczko HttpOnly)
   */
  public async fetchCurrentUser(): Promise<UserAccount | null> {
    if (!this.token && (!this.currentAccount || this.currentAccount.isGuest)) {
      if (typeof window !== 'undefined' && typeof fetch === 'function') {
        return this.tryRestoreServerCookieSession();
      }
      this.setAuthState('UNAUTHENTICATED');
      return null;
    }

    try {
      const deviceIdentity = await resolveClientDeviceIdentity().catch(() => null);
      const extraHeaders: Record<string, string> = {};
      if (deviceIdentity?.deviceName) {
        extraHeaders['X-Kerykio-Device-Name'] = encodeURIComponent(deviceIdentity.deviceName);
      }
      const res = await fetch('/api/auth/me', {
        credentials: 'include',
        headers: this.getAuthHeaders(extraHeaders)
      });

      if (res.status === 401 || res.status === 403) {
        // Token lub sesja urządzenia wygasła albo została unieważniona na serwerze
        let reason = 'Sesja wygasła lub została unieważniona.';
        try {
          const errPayload: any = await res.json();
          if (errPayload?.code === 'SESSION_REVOKED') {
            reason = 'Dostęp dla tego urządzenia został odwołany z innego urządzenia.';
          } else if (errPayload?.code === 'SESSION_EXPIRED') {
            reason = 'Sesja tego urządzenia wygasła. Połącz je ponownie.';
          } else if (errPayload?.error) {
            reason = String(errPayload.error);
          }
        } catch {}
        this.lastSessionError = reason;
        await this.logout({ preserveSessionError: true });
        return null;
      }

      if (!res.ok) {
        if (this.currentAccount && !this.currentAccount.isGuest) {
          this.setAuthState('AUTHENTICATED');
        }
        return this.currentAccount;
      }

      const data: any = await res.json();
      if (data.user) {
        this.lastSessionError = null;
        if (data.user.deviceId) {
          this.deviceId = data.user.deviceId;
        }
        this.currentAccount = {
          id: data.user.id,
          uniqueStudentId: data.user.uniqueStudentId,
          deviceId: data.user.deviceId || this.deviceId || undefined,
          hasRecoveryKey: Boolean(data.user.hasRecoveryKey),
          isGuest: false,
          name: data.user.name,
          username: data.user.username,
          email: data.user.email,
          phoneNumber: data.user.phoneNumber,
          avatarUrl: data.user.avatarUrl,
          isEmailVerified: data.user.isEmailVerified,
          createdAt: data.user.createdAt,
          lastLoginAt: data.user.lastLoginAt,
          accountRole: data.user.accountRole,
          isJudgeDemo: Boolean(data.user.isJudgeDemo || data.user.accountRole === 'judge'),
          productTutorial: data.user.productTutorial
        };
        try {
          localStorage.setItem(CURRENT_ACCOUNT_KEY, JSON.stringify(this.currentAccount));
          if (this.deviceId) localStorage.setItem(DEVICE_ID_KEY, this.deviceId);
        } catch {}
        persistClientSessionCookieMarker();
        this.setAuthState('AUTHENTICATED');
        this.notify();
        return this.currentAccount;
      }
    } catch {
      // Offline fallback: zachowaj lokalną sesję jeśli konto nie było gościem
      if (this.currentAccount && !this.currentAccount.isGuest) {
        this.setAuthState('AUTHENTICATED');
      }
    }

    return this.currentAccount;
  }

  /**
   * Lekki odczyt stanu kanonicznej sesji konta i rewizji magazynu na serwerze.
   */
  public async getSessionOverview(): Promise<{
    authenticated: boolean;
    accountId?: string;
    uniqueStudentId?: string;
    deviceId?: string;
    revision?: number;
    updatedAt?: string;
    isPersonalized?: boolean;
    code?: string;
  } | null> {
    if (typeof fetch !== 'function') return null;
    try {
      const res = await fetch('/api/auth/session', {
        credentials: 'include',
        headers: this.getAuthHeaders()
      });
      const data: any = await res.json().catch(() => null);
      if (res.status === 401 || res.status === 403) {
        if (this.currentAccount && !this.currentAccount.isGuest) {
          this.lastSessionError =
            data?.code === 'SESSION_REVOKED'
              ? 'Dostęp dla tego urządzenia został odwołany z innego urządzenia.'
              : data?.code === 'SESSION_EXPIRED'
              ? 'Sesja tego urządzenia wygasła. Połącz je ponownie.'
              : data?.error || 'Sesja wygasła.';
          await this.logout();
        }
        return data || { authenticated: false, code: 'NO_SESSION' };
      }
      if (!res.ok) return null;
      return data;
    } catch {
      return null;
    }
  }

  public getLastIssuedRecoveryKey(): string | null {
    return this.lastIssuedRecoveryKey;
  }

  public clearLastIssuedRecoveryKey(): void {
    this.lastIssuedRecoveryKey = null;
  }

  /**
   * Bezhasłowa aktywacja istniejącego lub nowo utworzonego User ID (KL-UID-...)
   * bez nadpisywania już istniejącego kanonicznego ID konta (w tym legacy usr_*).
   */
  public async activateUserIdSession(params: {
    userId?: string;
    preferredName?: string;
    avatarUrl?: string;
    createdAt?: string;
    profile?: Record<string, any>;
    preserveLocalState?: boolean;
    migrateGuestData?: boolean;
  }): Promise<ActivateUidResult> {
    if (typeof fetch !== 'function') {
      return { success: false, error: 'Fetch API unavailable' };
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    try {
      const requestedUid = params.userId ? normalizeUserId(params.userId) : undefined;
      const existingDeviceId = this.getDeviceId();
      const detectedDevice = await resolveClientDeviceIdentity().catch(() => null);
      if (detectedDevice?.deviceName) {
        headers['X-Kerykio-Device-Name'] = encodeURIComponent(detectedDevice.deviceName);
      }
      const legacyCreatedAt =
        params.createdAt ||
        (typeof params.profile?.createdAt === 'string' && params.profile.createdAt) ||
        (typeof params.profile?.updatedAt === 'string' && params.profile.updatedAt) ||
        undefined;
      let guestTutorialPayload: Record<string, any> | undefined;
      try {
        if (!requestedUid && typeof localStorage !== 'undefined') {
          const rawTut = localStorage.getItem('kerykio_tutorial_state_guest_v1');
          if (rawTut) {
            const parsedTut = JSON.parse(rawTut);
            if (parsedTut?.status === 'completed' || parsedTut?.status === 'in_progress') {
              guestTutorialPayload = parsedTut;
            }
          }
        }
      } catch {}
      const res = await fetchWithTransientRetry('/api/auth/activate-uid', {
        method: 'POST',
        credentials: 'include',
        headers: this.getAuthHeaders(headers),
        body: JSON.stringify({
          userId: requestedUid,
          preferredName: params.preferredName,
          avatarUrl: params.avatarUrl,
          createdAt: legacyCreatedAt,
          deviceId: existingDeviceId || undefined,
          deviceName: detectedDevice?.deviceName,
          deviceType: detectedDevice?.deviceType,
          profile: params.profile,
          productTutorial: guestTutorialPayload
        })
      });

      const data: any = await safeParseJsonResponse(res);
      if (!res.ok || !data.success || !data.user) {
        return {
          success: false,
          conflict: res.status === 409,
          error: data.error || 'Nie udało się aktywować identyfikatora User ID.'
        };
      }

      this.lastSessionError = null;
      if (data.token) {
        this.token = data.token;
        try {
          localStorage.setItem(TOKEN_KEY, data.token);
        } catch {}
        persistClientSessionCookieMarker();
      }
      if (data.deviceId) {
        this.deviceId = data.deviceId;
        try {
          localStorage.setItem(DEVICE_ID_KEY, data.deviceId);
        } catch {}
      }
      if (data.recoveryKey) {
        this.lastIssuedRecoveryKey = data.recoveryKey;
      }

      const previousId = this.currentAccount?.id || '';
      if (params.migrateGuestData && data.user?.id) {
        migrateGuestScopedStorageToUser(data.user.id);
      }

      const activatedAccount: UserAccount = {
        id: data.user.id,
        uniqueStudentId: data.user.uniqueStudentId,
        deviceId: data.deviceId || data.user.deviceId,
        hasRecoveryKey: Boolean(data.user.hasRecoveryKey),
        isGuest: false,
        name: data.user.name,
        username: data.user.username,
        email: data.user.email,
        phoneNumber: data.user.phoneNumber,
        avatarUrl: data.user.avatarUrl,
        isEmailVerified: Boolean(data.user.isEmailVerified),
        createdAt: data.user.createdAt,
        lastLoginAt: data.user.lastLoginAt
      };

      this.currentAccount = activatedAccount;
      try {
        localStorage.setItem(CURRENT_ACCOUNT_KEY, JSON.stringify(activatedAccount));
      } catch {}
      this.setAuthState('AUTHENTICATED');

      const switchedAccount = previousId && !previousId.startsWith('guest-') && previousId !== activatedAccount.id;
      if (switchedAccount && !params.preserveLocalState) {
        this.resetHandlers.forEach((handler) => {
          try {
            handler();
          } catch (e) {
            console.error('Błąd przeładowania serwisu po aktywacji User ID:', e);
          }
        });
      }

      this.notify();
      return {
        success: true,
        account: activatedAccount,
        recoveryKey: data.recoveryKey,
        isNewAccount: Boolean(data.isNewAccount)
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Błąd połączenia podczas aktywacji User ID.'
      };
    }
  }

  private applyAuthorizedAccountSession(data: { token: string; deviceId?: string; user: any }): UserAccount {
    this.lastSessionError = null;
    this.token = data.token;
    if (data.deviceId) {
      this.deviceId = data.deviceId;
    }
    try {
      localStorage.setItem(TOKEN_KEY, data.token);
      if (data.deviceId) localStorage.setItem(DEVICE_ID_KEY, data.deviceId);
    } catch {}
    persistClientSessionCookieMarker();

    const restoredAccount: UserAccount = {
      id: data.user.id,
      uniqueStudentId: data.user.uniqueStudentId,
      deviceId: data.deviceId || data.user.deviceId,
      hasRecoveryKey: Boolean(data.user.hasRecoveryKey),
      isGuest: false,
      name: data.user.name,
      username: data.user.username,
      email: data.user.email,
      phoneNumber: data.user.phoneNumber,
      avatarUrl: data.user.avatarUrl,
      isEmailVerified: Boolean(data.user.isEmailVerified),
      createdAt: data.user.createdAt,
      lastLoginAt: data.user.lastLoginAt,
      accountRole: data.user.accountRole,
      isJudgeDemo: Boolean(data.user.isJudgeDemo || data.user.accountRole === 'judge'),
      productTutorial: data.user.productTutorial
    };

    this.currentAccount = restoredAccount;
    try {
      localStorage.setItem(CURRENT_ACCOUNT_KEY, JSON.stringify(restoredAccount));
    } catch {}
    this.setAuthState('AUTHENTICATED');
    this.resetHandlers.forEach((handler) => {
      try {
        handler();
      } catch (e) {
        console.error('Błąd przeładowania serwisu po połączeniu konta:', e);
      }
    });
    this.notify();
    return restoredAccount;
  }

  /**
   * Przywrócenie istniejącego konta po User ID i Kluczu Odzyskiwania (bez hasła).
   */
  public async restoreWithRecoveryKey(
    userId: string,
    recoveryKey: string,
    options?: {
      signal?: AbortSignal;
      deviceName?: string;
      deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
    }
  ): Promise<UserAccount> {
    const cleanUid = normalizeUserId(userId);
    const cleanKey = normalizeRecoveryKey(recoveryKey);
    if (!isValidCanonicalAccountId(cleanUid) || !cleanKey) {
      throw new Error('Podaj poprawny identyfikator User ID oraz Klucz Odzyskiwania.');
    }

    const previousAuthState = this.authState;
    this.setAuthState('AUTHENTICATING');
    try {
      const existingDeviceId = this.getDeviceId();
      const detectedDevice =
        options?.deviceName && options?.deviceType
          ? null
          : await resolveClientDeviceIdentity().catch(() => null);
      const resolvedDeviceName = options?.deviceName || detectedDevice?.deviceName;
      const resolvedDeviceType = options?.deviceType || detectedDevice?.deviceType;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (resolvedDeviceName) {
        headers['X-Kerykio-Device-Name'] = encodeURIComponent(resolvedDeviceName);
      }
      const res = await fetchWithTransientRetry('/api/auth/restore-uid', {
        method: 'POST',
        credentials: 'include',
        signal: options?.signal,
        headers: this.getAuthHeaders(headers),
        body: JSON.stringify({
          userId: cleanUid,
          recoveryKey: cleanKey,
          deviceId: existingDeviceId || undefined,
          deviceName: resolvedDeviceName,
          deviceType: resolvedDeviceType
        })
      });

      const data: any = await safeParseJsonResponse(res);
      if (!res.ok || !data.success || !data.user || !data.token) {
        this.setAuthState('AUTH_ERROR');
        const err: any = new Error(data.error || 'Nie udało się połączyć z kontem.');
        err.status = res.status;
        if (data?.code) err.code = data.code;
        throw err;
      }

      return this.applyAuthorizedAccountSession(data);
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        this.setAuthState(previousAuthState);
        throw err;
      }
      this.setAuthState('AUTH_ERROR');
      throw err;
    }
  }

  /**
   * Tworzy jednorazową, krótkotrwałą sesję parowania QR na autoryzowanym urządzeniu.
   */
  public async createQrPairingSession(deviceName?: string): Promise<QrPairingSessionInfo> {
    if (!this.token || this.currentAccount?.isGuest) {
      throw new Error('Wymagana autoryzowana sesja do wygenerowania kodu QR.');
    }
    const detectedDevice = deviceName ? null : await resolveClientDeviceIdentity().catch(() => null);
    const resolvedName = deviceName || detectedDevice?.deviceName;
    const extraHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (resolvedName) {
      extraHeaders['X-Kerykio-Device-Name'] = encodeURIComponent(resolvedName);
    }
    const res = await fetchWithTransientRetry('/api/auth/pairing/create', {
      method: 'POST',
      credentials: 'include',
      headers: this.getAuthHeaders(extraHeaders),
      body: JSON.stringify({ deviceName: resolvedName })
    });
    const data: any = await safeParseJsonResponse(res);
    if (!res.ok || !data.success || !data.pairingToken) {
      const err: any = new Error(data.error || 'Nie udało się wygenerować kodu parowania QR.');
      err.status = res.status;
      if (data?.code) err.code = data.code;
      throw err;
    }
    return {
      pairingId: data.pairingId,
      pairingToken: data.pairingToken,
      pairingUrl: data.pairingUrl,
      expiresAt: data.expiresAt,
      ttlSeconds: data.ttlSeconds
    };
  }

  public async getQrPairingStatus(pairingId: string): Promise<QrPairingOwnerStatus> {
    const res = await fetchWithTransientRetry(`/api/auth/pairing/${encodeURIComponent(pairingId)}/status`, {
      method: 'GET',
      credentials: 'include',
      headers: this.getAuthHeaders()
    });
    const data: any = await safeParseJsonResponse(res);
    if (!res.ok || !data.success || !data.pairing) {
      const err: any = new Error(data.error || 'Nie udało się sprawdzić statusu parowania.');
      err.status = res.status;
      if (data?.code) err.code = data.code;
      throw err;
    }
    return data.pairing;
  }

  public async approveQrPairingSession(pairingId: string): Promise<QrPairingOwnerStatus> {
    const res = await fetchWithTransientRetry(`/api/auth/pairing/${encodeURIComponent(pairingId)}/approve`, {
      method: 'POST',
      credentials: 'include',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: '{}'
    });
    const data: any = await safeParseJsonResponse(res);
    if (!res.ok || !data.success || !data.pairing) {
      const err: any = new Error(data.error || 'Nie udało się zatwierdzić urządzenia.');
      err.status = res.status;
      if (data?.code) err.code = data.code;
      throw err;
    }
    return data.pairing;
  }

  public async rejectQrPairingSession(pairingId: string): Promise<QrPairingOwnerStatus> {
    const res = await fetchWithTransientRetry(`/api/auth/pairing/${encodeURIComponent(pairingId)}/reject`, {
      method: 'POST',
      credentials: 'include',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: '{}'
    });
    const data: any = await safeParseJsonResponse(res);
    if (!res.ok || !data.success || !data.pairing) {
      const err: any = new Error(data.error || 'Nie udało się odrzucić urządzenia.');
      err.status = res.status;
      if (data?.code) err.code = data.code;
      throw err;
    }
    return data.pairing;
  }

  public async cancelQrPairingSession(pairingId: string, claimSecret?: string): Promise<void> {
    await fetchWithTransientRetry(`/api/auth/pairing/${encodeURIComponent(pairingId)}/cancel`, {
      method: 'POST',
      credentials: 'include',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ claimSecret })
    });
  }

  public async claimQrPairing(
    pairingTokenOrUrl: string,
    options?: {
      signal?: AbortSignal;
      deviceName?: string;
      deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
    }
  ): Promise<QrPairingClaimResult> {
    const existingDeviceId = this.getDeviceId();
    const detectedDevice =
      options?.deviceName && options?.deviceType
        ? null
        : await resolveClientDeviceIdentity().catch(() => null);
    const resolvedDeviceName = options?.deviceName || detectedDevice?.deviceName;
    const resolvedDeviceType = options?.deviceType || detectedDevice?.deviceType;
    const extraHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (resolvedDeviceName) {
      extraHeaders['X-Kerykio-Device-Name'] = encodeURIComponent(resolvedDeviceName);
    }
    const res = await fetchWithTransientRetry('/api/auth/pairing/claim', {
      method: 'POST',
      credentials: 'include',
      signal: options?.signal,
      headers: this.getAuthHeaders(extraHeaders),
      body: JSON.stringify({
        pairingToken: pairingTokenOrUrl,
        deviceId: existingDeviceId || undefined,
        deviceName: resolvedDeviceName,
        deviceType: resolvedDeviceType
      })
    });
    const data: any = await safeParseJsonResponse(res);
    if (!res.ok || !data.success || !data.pairingId || !data.claimSecret) {
      const err: any = new Error(data.error || 'Nieprawidłowy lub nieaktywny kod QR.');
      err.status = res.status;
      if (data?.code) err.code = data.code;
      throw err;
    }
    return {
      pairingId: data.pairingId,
      claimSecret: data.claimSecret,
      status: data.status,
      initiatorDeviceName: data.initiatorDeviceName,
      candidateDeviceName: data.candidateDeviceName,
      candidateDeviceType: data.candidateDeviceType,
      expiresAt: data.expiresAt
    };
  }

  public async exchangeQrPairing(
    pairingId: string,
    claimSecret: string,
    options?: {
      signal?: AbortSignal;
      deviceName?: string;
      deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
    }
  ): Promise<
    | { approved: false; status: 'awaiting_approval'; expiresAt: number }
    | { approved: true; status: 'consumed'; account: UserAccount }
  > {
    const existingDeviceId = this.getDeviceId();
    const detectedDevice =
      options?.deviceName && options?.deviceType
        ? null
        : await resolveClientDeviceIdentity().catch(() => null);
    const resolvedDeviceName = options?.deviceName || detectedDevice?.deviceName;
    const resolvedDeviceType = options?.deviceType || detectedDevice?.deviceType;
    const extraHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (resolvedDeviceName) {
      extraHeaders['X-Kerykio-Device-Name'] = encodeURIComponent(resolvedDeviceName);
    }
    const res = await fetchWithTransientRetry('/api/auth/pairing/exchange', {
      method: 'POST',
      credentials: 'include',
      signal: options?.signal,
      headers: this.getAuthHeaders(extraHeaders),
      body: JSON.stringify({
        pairingId,
        claimSecret,
        deviceId: existingDeviceId || undefined,
        deviceName: resolvedDeviceName,
        deviceType: resolvedDeviceType
      })
    });
    const data: any = await safeParseJsonResponse(res);
    if (res.status === 202 && data.success && data.status === 'awaiting_approval') {
      return {
        approved: false,
        status: 'awaiting_approval',
        expiresAt: data.expiresAt
      };
    }
    if (!res.ok || !data.success || !data.user || !data.token) {
      const err: any = new Error(data.error || 'Nie udało się zakończyć parowania QR.');
      err.status = res.status;
      if (data?.code) err.code = data.code;
      if (data?.status) err.pairingStatus = data.status;
      throw err;
    }

    const account = this.applyAuthorizedAccountSession(data);
    return {
      approved: true,
      status: 'consumed',
      account
    };
  }

  /**
   * Rotacja Klucza Odzyskiwania dla aktualnie autoryzowanego konta.
   */
  public async rotateRecoveryKey(): Promise<string> {
    if (!this.token || this.currentAccount?.isGuest) {
      throw new Error('Musisz posiadać aktywną sesję konta.');
    }
    const res = await fetchWithTransientRetry('/api/auth/recovery-key/rotate', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.token}`
      }
    });
    const data: any = await safeParseJsonResponse(res);
    if (!res.ok || !data.success || !data.recoveryKey) {
      throw new Error(data.error || 'Nie udało się odnowić klucza odzyskiwania.');
    }
    this.lastIssuedRecoveryKey = data.recoveryKey;
    if (this.currentAccount) {
      this.currentAccount = { ...this.currentAccount, hasRecoveryKey: true };
      try {
        safeSetLocalStorageItem(CURRENT_ACCOUNT_KEY, JSON.stringify(this.currentAccount));
      } catch {}
      this.notify();
    }
    return data.recoveryKey;
  }

  /**
   * [STAGE 9] Pobiera listę aktywnych urządzeń (sesji) przypisanych do konta.
   */
  public async listConnectedDevices(): Promise<ConnectedDeviceSession[]> {
    if (!this.token || this.currentAccount?.isGuest) {
      return [];
    }
    const deviceIdentity = await resolveClientDeviceIdentity().catch(() => null);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`
    };
    if (deviceIdentity?.deviceName) {
      headers['X-Kerykio-Device-Name'] = encodeURIComponent(deviceIdentity.deviceName);
    }
    const res = await fetchWithTransientRetry('/api/auth/devices', {
      method: 'GET',
      credentials: 'include',
      headers
    });
    if (res.status === 401 || res.status === 403) {
      await this.fetchCurrentUser();
      throw new Error(this.lastSessionError || 'Sesja tego urządzenia wygasła lub została odwołana.');
    }
    const data: any = await safeParseJsonResponse(res);
    if (!res.ok || !data.success || !Array.isArray(data.devices)) {
      throw new Error(data.error || 'Nie udało się pobrać listy podłączonych urządzeń.');
    }
    return data.devices as ConnectedDeviceSession[];
  }

  /**
   * Ustawia własną, czytelną nazwę wybranego urządzenia przypisanego do konta.
   */
  public async renameDeviceSession(deviceId: string, deviceName: string): Promise<ConnectedDeviceSession[]> {
    if (!this.token || this.currentAccount?.isGuest) {
      throw new Error('Musisz posiadać aktywną sesję konta.');
    }
    const cleanName = String(deviceName || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (cleanName.length < 2) {
      throw new Error('Nazwa urządzenia musi mieć co najmniej 2 znaki.');
    }
    const res = await fetchWithTransientRetry(`/api/auth/devices/${encodeURIComponent(deviceId)}/rename`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.token}`
      },
      body: JSON.stringify({ deviceName: cleanName })
    });
    if (res.status === 401 || res.status === 403) {
      await this.fetchCurrentUser();
      throw new Error(this.lastSessionError || 'Sesja wygasła lub została odwołana.');
    }
    const data: any = await safeParseJsonResponse(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Nie udało się zmienić nazwy urządzenia.');
    }
    return Array.isArray(data.devices) ? (data.devices as ConnectedDeviceSession[]) : [];
  }

  /**
   * [STAGE 9] Odłącza pojedyncze inne urządzenie od konta i zwraca zaktualizowaną listę sesji.
   */
  public async revokeDeviceSession(deviceId: string): Promise<ConnectedDeviceSession[]> {
    if (!this.token || this.currentAccount?.isGuest) {
      throw new Error('Musisz posiadać aktywną sesję konta.');
    }
    const res = await fetchWithTransientRetry(`/api/auth/devices/${encodeURIComponent(deviceId)}/revoke`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.token}`
      }
    });
    if (res.status === 401 || res.status === 403) {
      await this.fetchCurrentUser();
      throw new Error(this.lastSessionError || 'Sesja wygasła lub została odwołana.');
    }
    const data: any = await safeParseJsonResponse(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Nie udało się odłączyć urządzenia.');
    }
    return Array.isArray(data.devices) ? (data.devices as ConnectedDeviceSession[]) : [];
  }

  /**
   * [STAGE 9] Wylogowuje wszystkie pozostałe urządzenia poza bieżącą sesją.
   */
  public async revokeOtherDeviceSessions(): Promise<{ revokedCount: number; devices: ConnectedDeviceSession[] }> {
    if (!this.token || this.currentAccount?.isGuest) {
      throw new Error('Musisz posiadać aktywną sesję konta.');
    }
    const res = await fetchWithTransientRetry('/api/auth/devices/revoke-others', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.token}`
      }
    });
    if (res.status === 401 || res.status === 403) {
      await this.fetchCurrentUser();
      throw new Error(this.lastSessionError || 'Sesja wygasła lub została odwołana.');
    }
    const data: any = await safeParseJsonResponse(res);
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Nie udało się wylogować pozostałych urządzeń.');
    }
    return {
      revokedCount: Number(data.revokedCount || 0),
      devices: Array.isArray(data.devices) ? (data.devices as ConnectedDeviceSession[]) : []
    };
  }

  /**
   * Aktualizacja danych konta (imię, e-mail, telefon)
   */
  public async updateAccount(data: { name?: string; email?: string; phoneNumber?: string }): Promise<UserAccount> {
    if (!this.token || (this.currentAccount && this.currentAccount.isGuest)) {
      // Dla gościa zaktualizuj lokalne konto
      if (this.currentAccount) {
        this.currentAccount = {
          ...this.currentAccount,
          name: data.name !== undefined ? data.name : this.currentAccount.name,
          phoneNumber: data.phoneNumber !== undefined ? data.phoneNumber : this.currentAccount.phoneNumber
        };
        localStorage.setItem(CURRENT_ACCOUNT_KEY, JSON.stringify(this.currentAccount));
        this.notify();
        return this.currentAccount;
      }
      throw new Error('Musisz być zalogowany, aby edytować dane konta.');
    }

    const res = await fetch('/api/auth/account', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.token}`
      },
      body: JSON.stringify(data)
    });

    const resData: any = await res.json();
    if (!res.ok) {
      throw new Error(resData.error || 'Nie udało się zaktualizować danych konta.');
    }

    const updated: UserAccount = {
      id: resData.user.id,
      isGuest: false,
      name: resData.user.name,
      username: resData.user.username,
      email: resData.user.email,
      phoneNumber: resData.user.phoneNumber,
      avatarUrl: resData.user.avatarUrl,
      isEmailVerified: resData.user.isEmailVerified,
      createdAt: resData.user.createdAt,
      lastLoginAt: resData.user.lastLoginAt
    };

    this.currentAccount = updated;
    localStorage.setItem(CURRENT_ACCOUNT_KEY, JSON.stringify(updated));
    this.notify();
    return updated;
  }

  /**
   * Synchronizuje lokalnie status samouczka powiązany z aktualnym kontem.
   */
  public syncLocalProductTutorial(tutorial: UserAccount['productTutorial']): void {
    if (!this.currentAccount || !tutorial) return;
    this.currentAccount = {
      ...this.currentAccount,
      productTutorial: tutorial
    };
    try {
      localStorage.setItem(CURRENT_ACCOUNT_KEY, JSON.stringify(this.currentAccount));
    } catch {}
    this.notify();
  }

  /**
   * Synchronizuje wyłącznie URL avatara w bieżącym koncie (bez zmiany User ID ani sesji)
   */
  public syncAvatarUrl(avatarUrl?: string): void {
    if (!this.currentAccount) return;
    if (this.currentAccount.avatarUrl === avatarUrl) return;
    this.currentAccount = {
      ...this.currentAccount,
      avatarUrl
    };
    try {
      localStorage.setItem(CURRENT_ACCOUNT_KEY, JSON.stringify(this.currentAccount));
    } catch {}
    this.notify();
  }

  /**
   * Sprawdza dostępność funkcji jednoklikowego konta demonstracyjnego dla sędziego.
   */
  public async fetchJudgeDemoAvailability(): Promise<boolean> {
    if (typeof fetch !== 'function') return false;
    try {
      const res = await fetch('/api/auth/judge-demo/status', {
        method: 'GET',
        credentials: 'include'
      });
      if (!res.ok) return false;
      const data: any = await res.json().catch(() => null);
      return Boolean(data?.success && data?.enabled);
    } catch {
      return false;
    }
  }

  /**
   * Tworzy nowe, w pełni odizolowane konto dla sędziego (1 kliknięcie) i otwiera sesję.
   */
  public async createJudgeDemoAccount(options?: {
    requestId?: string;
    signal?: AbortSignal;
    onBeforeSessionCommit?: (payload: { user: any; accountData?: Record<string, any> }) => void;
  }): Promise<{ account: UserAccount; accountData?: Record<string, any> }> {
    if (typeof fetch !== 'function') {
      throw new Error('Środowisko nie obsługuje żądań sieciowych.');
    }

    const detectedDevice = await resolveClientDeviceIdentity().catch(() => null);
    const extraHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (detectedDevice?.deviceName) {
      extraHeaders['X-Kerykio-Device-Name'] = encodeURIComponent(detectedDevice.deviceName);
    }

    const existingDeviceId = this.getDeviceId();
    const res = await fetchWithTransientRetry('/api/auth/judge-demo', {
      method: 'POST',
      credentials: 'include',
      signal: options?.signal,
      headers: this.getAuthHeaders(extraHeaders),
      body: JSON.stringify({
        requestId: options?.requestId,
        deviceId: existingDeviceId || undefined,
        deviceName: detectedDevice?.deviceName,
        deviceType: detectedDevice?.deviceType
      })
    });

    const data: any = await safeParseJsonResponse(res);
    if (!res.ok || !data?.success || !data?.user || !data?.token) {
      const err: any = new Error(
        data?.error || 'Nie udało się utworzyć konta demonstracyjnego dla sędziego.'
      );
      err.status = res.status;
      if (data?.code) err.code = data.code;
      throw err;
    }

    options?.onBeforeSessionCommit?.({
      user: data.user,
      accountData: data.accountData
    });

    const account = this.applyAuthorizedAccountSession({
      token: data.token,
      deviceId: data.deviceId,
      user: data.user
    });

    return {
      account,
      accountData: data.accountData
    };
  }

  /**
   * Wylogowanie
   */
  public async logout(options?: { preserveSessionError?: boolean }): Promise<void> {
    if (!options?.preserveSessionError) {
      this.lastSessionError = null;
    }
    if (typeof fetch === 'function') {
      try {
        const headers: Record<string, string> = {};
        if (this.token) headers.Authorization = `Bearer ${this.token}`;
        await fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'include',
          headers
        });
      } catch {}
    }

    this.token = null;
    this.deviceId = null;
    this.lastIssuedRecoveryKey = null;
    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(DEVICE_ID_KEY);
    } catch {}

    clearClientSessionCookieMarker();

    const guestAccount: UserAccount = {
      id: 'guest-' + Date.now(),
      isGuest: true,
      name: 'Gość',
      createdAt: new Date().toISOString()
    };

    this.currentAccount = guestAccount;
    localStorage.setItem(CURRENT_ACCOUNT_KEY, JSON.stringify(guestAccount));
    this.setAuthState('UNAUTHENTICATED');

    // Zresetuj wszystkie podłączone serwisy (dane, profil, pamięć, statystyki)
    this.resetHandlers.forEach((handler) => {
      try {
        handler();
      } catch (e) {
        console.error('Błąd resetowania serwisu:', e);
      }
    });

    this.notify();
  }

  /**
   * Całkowite i nieodwracalne usunięcie konta oraz wszystkich danych
   */
  public async deleteAccount(): Promise<void> {
    let deletedAccountId = this.currentAccount?.id || '';
    let deletedStudentId = this.currentAccount?.uniqueStudentId || '';
    const isGuestAccount = Boolean(!this.currentAccount || this.currentAccount.isGuest);

    if (!deletedAccountId || isGuestAccount) {
      try {
        const raw = localStorage.getItem(CURRENT_ACCOUNT_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.id && !parsed.isGuest) {
            deletedAccountId = parsed.id;
            deletedStudentId = parsed.uniqueStudentId || deletedStudentId;
          }
        }
      } catch {}
    }

    // Zatrzymaj aktywną synchronizację w tle przed wywołaniem usuwania konta na serwerze
    this.beforeDeleteHandlers.forEach((handler) => {
      try {
        handler();
      } catch (e) {
        console.error('Błąd przygotowania do usunięcia konta:', e);
      }
    });

    const hasServerAccount = Boolean(this.token || !isGuestAccount || (deletedAccountId && !deletedAccountId.startsWith('guest-')));
    if (hasServerAccount && typeof fetch === 'function') {
      const res = await fetchWithTransientRetry(
        '/api/auth/account',
        {
          method: 'DELETE',
          credentials: 'include',
          headers: this.getAuthHeaders({ 'Content-Type': 'application/json' })
        },
        1
      );
      const payload = await safeParseJsonResponse(res);
      if (!res.ok || payload?.success === false) {
        throw new Error(
          payload?.error || `Nie udało się trwale usunąć konta na serwerze (HTTP ${res.status}).`
        );
      }
      if (payload?.deletedAccountId && typeof payload.deletedAccountId === 'string') {
        deletedAccountId = payload.deletedAccountId;
      }
    }

    this.token = null;
    this.deviceId = null;
    this.lastIssuedRecoveryKey = null;
    this.lastSessionError = null;

    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(DEVICE_ID_KEY);
      localStorage.removeItem(CURRENT_ACCOUNT_KEY);
      localStorage.removeItem('kerykio_learn_skipped_onboarding');
    } catch {}

    clearClientSessionCookieMarker();

    try {
      const candidateIds = Array.from(new Set([deletedAccountId, deletedStudentId].filter((id) => Boolean(id && !id.startsWith('guest-')))));
      const allKeys: string[] = [];
      if (typeof localStorage.length === 'number') {
        for (let i = 0; i < localStorage.length; i++) {
          const k = typeof localStorage.key === 'function' ? localStorage.key(i) : null;
          if (k) allKeys.push(k);
        }
      }
      Object.keys(localStorage).forEach((k) => {
        if (!allKeys.includes(k)) allKeys.push(k);
      });

      allKeys.forEach((k) => {
        if (!k.startsWith('kerykio_') && !k.startsWith('kerykiolearn_')) return;
        // Nie usuwaj kluczy należących do innych kont użytkowników na tym samym urządzeniu
        if (k.startsWith('kerykio_user_')) {
          if (candidateIds.some((id) => k.startsWith(`kerykio_user_${id}_`))) {
            localStorage.removeItem(k);
          }
          return;
        }
        if (k === 'kerykio_guest_quota_session_id' || k.startsWith('kerykio_guest_')) {
          localStorage.removeItem(k);
          return;
        }
        if (deletedAccountId && k.includes('usr_') && !candidateIds.some((id) => k.includes(id))) {
          return;
        }
        localStorage.removeItem(k);
      });
    } catch {}

    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.clear();
      }
    } catch {}

    try {
      if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames.map((name) => caches.delete(name)));
      }
    } catch {}

    const guestAccount: UserAccount = {
      id: 'guest-' + Date.now(),
      isGuest: true,
      name: 'Gość',
      createdAt: new Date().toISOString()
    };

    this.currentAccount = guestAccount;
    this.setAuthState('UNAUTHENTICATED');

    this.resetHandlers.forEach((handler) => {
      try {
        handler();
      } catch (e) {
        console.error('Błąd resetowania serwisu:', e);
      }
    });

    this.notify();

    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(
          new CustomEvent('kerykio-account-deleted', {
            detail: { deletedAccountId }
          })
        );
      } catch {}
    }
  }

  /**
   * Żądanie zresetowania hasła
   */
  public async requestPasswordReset(email: string): Promise<string> {
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const data: any = await res.json();
    if (!res.ok) throw new Error(data.error || 'Nie udało się wysłać kodu.');
    return data.message;
  }

  /**
   * Wykonanie resetu hasła z kodem
   */
  public async resetPassword(email: string, code: string, newPassword: string): Promise<string> {
    const res = await fetch('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code, newPassword })
    });
    const data: any = await res.json();
    if (!res.ok) throw new Error(data.error || 'Błąd resetowania hasła.');
    return data.message;
  }
}

export const authService = new AuthService();
