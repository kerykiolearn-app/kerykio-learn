import type { UserAccount, UserProfile } from '../types/index.ts';
import { authService, type QrPairingClaimResult } from './authService.ts';
import { profileService } from './profileService.ts';
import { userCloudSyncService } from './userCloudSyncService.ts';
import {
  resetNonPersonalizedSessionData,
  setSessionMode
} from './modeIsolation.ts';
import {
  isValidCanonicalAccountId,
  normalizeRecoveryKey,
  normalizeUserId
} from '../utils/userIdentity.ts';

export type ExistingAccountConnectStatus =
  | 'idle'
  | 'connecting'
  | 'awaiting_approval'
  | 'success'
  | 'error'
  | 'expired'
  | 'cancelled';

export interface ExistingAccountConnectResult {
  account: UserAccount;
  profile: UserProfile;
}

let activeAccountConnectionCount = 0;

/**
 * Informuje koordynator aplikacji, czy aktualnie trwa łączenie konta
 * (klucz odzyskiwania lub kod QR), aby nie przerywać procesu przed hydracją.
 */
export function isAccountConnectionInProgress(): boolean {
  return activeAccountConnectionCount > 0;
}

export interface ConnectBaseDeps {
  loadProfile: () => Promise<UserProfile>;
  setLocalProfile?: (profile: UserProfile) => void;
  hydrateFromBackend: (userId: string, options?: { force?: boolean }) => Promise<void>;
  resetGuestData: () => void;
  activatePersonalizedMode: () => void;
  clearSkippedOnboardingFlag: () => void;
}

export interface ConnectWithRecoveryDeps extends ConnectBaseDeps {
  restoreWithRecoveryKey: (
    userId: string,
    recoveryKey: string,
    options?: {
      signal?: AbortSignal;
      deviceName?: string;
      deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
    }
  ) => Promise<UserAccount>;
}

export interface ConnectWithQrDeps extends ConnectBaseDeps {
  claimQrPairing: (
    pairingTokenOrUrl: string,
    options?: {
      signal?: AbortSignal;
      deviceName?: string;
      deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
    }
  ) => Promise<QrPairingClaimResult>;
  exchangeQrPairing: (
    pairingId: string,
    claimSecret: string,
    options?: {
      signal?: AbortSignal;
      deviceName?: string;
      deviceType?: 'desktop' | 'tablet' | 'mobile' | 'unknown';
    }
  ) => Promise<
    | { approved: false; status: 'awaiting_approval'; expiresAt: number }
    | { approved: true; status: 'consumed'; account: UserAccount }
  >;
  cancelQrPairingSession: (pairingId: string, claimSecret?: string) => Promise<void>;
  pollIntervalMs?: number;
}

const sharedBaseDeps: ConnectBaseDeps = {
  loadProfile: () => profileService.loadProfile(),
  setLocalProfile: (profile) => profileService.setLocalProfile(profile),
  hydrateFromBackend: (userId, options) => userCloudSyncService.hydrateFromBackend(userId, options),
  resetGuestData: () => resetNonPersonalizedSessionData(),
  activatePersonalizedMode: () => setSessionMode('personalized'),
  clearSkippedOnboardingFlag: () => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('kerykio_learn_skipped_onboarding');
      }
    } catch {}
  }
};

const defaultRecoveryDeps: ConnectWithRecoveryDeps = {
  ...sharedBaseDeps,
  restoreWithRecoveryKey: (uid, key, options) => authService.restoreWithRecoveryKey(uid, key, options)
};

const defaultQrDeps: ConnectWithQrDeps = {
  ...sharedBaseDeps,
  claimQrPairing: (token, options) => authService.claimQrPairing(token, options),
  exchangeQrPairing: (id, secret, options) => authService.exchangeQrPairing(id, secret, options),
  cancelQrPairingSession: (id, secret) => authService.cancelQrPairingSession(id, secret),
  pollIntervalMs: 1400
};

function detectClientDeviceType(): 'desktop' | 'tablet' | 'mobile' | 'unknown' {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = navigator.userAgent || '';
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua)) return 'tablet';
  if (/Mobile|Android|iPhone|iPod/i.test(ua)) return 'mobile';
  return 'desktop';
}

const CLIENT_PAIRING_TOKEN_REGEX = /^kqp_[a-f0-9]{32,96}$/i;

export function extractClientPairingToken(rawInput?: string | null): string {
  if (!rawInput || typeof rawInput !== 'string') return '';
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  if (CLIENT_PAIRING_TOKEN_REGEX.test(trimmed)) return trimmed;

  try {
    const parsed = new URL(trimmed, 'http://localhost');
    const q = parsed.searchParams.get('pair');
    if (q && CLIENT_PAIRING_TOKEN_REGEX.test(q.trim())) return q.trim();
    if (parsed.hash) {
      const h = new URLSearchParams(parsed.hash.replace(/^#/, '')).get('pair');
      if (h && CLIENT_PAIRING_TOKEN_REGEX.test(h.trim())) return h.trim();
    }
  } catch {}

  const match = trimmed.match(/\bkqp_[a-f0-9]{32,96}\b/i);
  return match ? match[0] : '';
}

export function validateExistingAccountRecoveryInput(userId: string, recoveryKey: string): {
  valid: boolean;
  normalizedUserId: string;
  normalizedRecoveryKey: string;
  error?: string;
} {
  const normalizedUserId = normalizeUserId(userId);
  const normalizedRecoveryKey = normalizeRecoveryKey(recoveryKey);

  if (!normalizedUserId || !isValidCanonicalAccountId(normalizedUserId)) {
    return {
      valid: false,
      normalizedUserId,
      normalizedRecoveryKey,
      error: 'Podaj poprawny identyfikator User ID (np. KL-UID-XXXX-XXXX).'
    };
  }

  if (!normalizedRecoveryKey) {
    return {
      valid: false,
      normalizedUserId,
      normalizedRecoveryKey,
      error: 'Samo ID nie wystarcza do logowania. Wpisz Klucz Odzyskiwania konta.'
    };
  }

  return {
    valid: true,
    normalizedUserId,
    normalizedRecoveryKey
  };
}

/**
 * Wspólna finalizacja po potwierdzonej autoryzacji z backendu:
 * dopiero teraz czyścimy tymczasowy tryb gościa i pobieramy kanoniczne dane konta.
 */
async function finalizeConnectedAccount(
  account: UserAccount,
  deps: ConnectBaseDeps
): Promise<ExistingAccountConnectResult> {
  deps.resetGuestData();
  deps.clearSkippedOnboardingFlag();
  deps.activatePersonalizedMode();

  const canonicalId = account.uniqueStudentId || account.id;
  // Wstępna aktywacja spersonalizowanego profilu jeszcze przed pobraniem danych z backendu,
  // aby żaden listener (App, userCloudSyncService, widoki) nie cofnął sesji do trybu non_personalized.
  const currentBeforeHydrate = profileService.getProfile();
  deps.setLocalProfile?.({
    ...currentBeforeHydrate,
    id: canonicalId,
    uniqueStudentId: account.uniqueStudentId || currentBeforeHydrate.uniqueStudentId || canonicalId,
    preferredName: currentBeforeHydrate.preferredName || account.name || 'Uczeń',
    onboardingCompleted: true,
    isPersonalized: true,
    isGuest: false
  });

  const [loadedProfile] = await Promise.all([
    deps.loadProfile(),
    deps.hydrateFromBackend(account.id, { force: true })
  ]);

  const hydratedAfterSync = profileService.getProfile();
  const baseProfile =
    hydratedAfterSync &&
    (hydratedAfterSync.preferredName || (hydratedAfterSync.subjects && hydratedAfterSync.subjects.length > 0))
      ? hydratedAfterSync
      : loadedProfile;

  const canonicalProfile: UserProfile = {
    ...baseProfile,
    id: canonicalId,
    uniqueStudentId: account.uniqueStudentId || baseProfile.uniqueStudentId || canonicalId,
    preferredName: baseProfile.preferredName || loadedProfile.preferredName || account.name || 'Uczeń',
    onboardingCompleted: true,
    isPersonalized: true,
    isGuest: false
  };

  deps.setLocalProfile?.(canonicalProfile);

  return {
    account,
    profile: canonicalProfile
  };
}

/**
 * Łączy bieżące urządzenie z istniejącym kontem po weryfikacji backendowej
 * (User ID + Klucz Odzyskiwania), czyści tymczasowy tryb bez personalizacji
 * i pobiera kanoniczny profil oraz zsynchronizowane dane bez nadpisywania serwera.
 */
export async function connectExistingAccountWithRecoveryKey(
  params: {
    userId: string;
    recoveryKey: string;
    signal?: AbortSignal;
    deviceName?: string;
  },
  deps: ConnectWithRecoveryDeps = defaultRecoveryDeps
): Promise<ExistingAccountConnectResult> {
  const validation = validateExistingAccountRecoveryInput(params.userId, params.recoveryKey);
  if (!validation.valid) {
    const err: any = new Error(validation.error);
    err.status = 400;
    throw err;
  }

  activeAccountConnectionCount += 1;
  try {
    const account = await deps.restoreWithRecoveryKey(
      validation.normalizedUserId,
      validation.normalizedRecoveryKey,
      {
        signal: params.signal,
        deviceName: params.deviceName,
        deviceType: detectClientDeviceType()
      }
    );

    return await finalizeConnectedAccount(account, deps);
  } finally {
    activeAccountConnectionCount = Math.max(0, activeAccountConnectionCount - 1);
  }
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err: any = new Error('Anulowano');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err: any = new Error('Anulowano');
      err.name = 'AbortError';
      reject(err);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Łączy nowe urządzenie przez kod/link parowania QR z oczekiwaniem na jawne
 * zatwierdzenie na pierwszym urządzeniu oraz natychmiastową hydracją konta.
 */
export async function connectExistingAccountWithQrPairing(
  params: {
    pairingTokenOrUrl: string;
    signal?: AbortSignal;
    deviceName?: string;
    onAwaitingApproval?: (info: QrPairingClaimResult) => void;
  },
  deps: ConnectWithQrDeps = defaultQrDeps
): Promise<ExistingAccountConnectResult> {
  const token = extractClientPairingToken(params.pairingTokenOrUrl);
  if (!token) {
    const err: any = new Error('Wklej prawidłowy link lub token parowania QR (kqp_...).');
    err.status = 400;
    err.code = 'PAIRING_INVALID';
    throw err;
  }

  const deviceType = detectClientDeviceType();
  activeAccountConnectionCount += 1;
  let claim: QrPairingClaimResult | null = null;
  try {
    claim = await deps.claimQrPairing(token, {
      signal: params.signal,
      deviceName: params.deviceName,
      deviceType
    });

    params.onAwaitingApproval?.(claim);

    const pollInterval = deps.pollIntervalMs ?? 1400;
    while (true) {
      if (params.signal?.aborted) {
        const abortErr: any = new Error('Anulowano parowanie.');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      const exchanged = await deps.exchangeQrPairing(claim.pairingId, claim.claimSecret, {
        signal: params.signal,
        deviceName: params.deviceName,
        deviceType
      });

      if (exchanged.approved) {
        return await finalizeConnectedAccount(exchanged.account, deps);
      }

      await waitWithAbort(pollInterval, params.signal);
    }
  } catch (err: any) {
    if (claim && (err?.name === 'AbortError' || params.signal?.aborted)) {
      void deps.cancelQrPairingSession(claim.pairingId, claim.claimSecret).catch(() => {});
    }
    throw err;
  } finally {
    activeAccountConnectionCount = Math.max(0, activeAccountConnectionCount - 1);
  }
}

/**
 * Tworzy i natychmiastowo aktywuje odizolowane konto dla sędziego (1 kliknięcie),
 * zasilając lokalne moduły pełnym spójnym zestawem danych przykładowych.
 */
export async function connectJudgeDemoAccount(options?: {
  requestId?: string;
  signal?: AbortSignal;
}): Promise<ExistingAccountConnectResult> {
  const stageUserStorageBeforeNotify = (payload: { user: any; accountData?: Record<string, any> }) => {
    resetNonPersonalizedSessionData();
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('kerykio_learn_skipped_onboarding');
        const uid = String(payload.user?.id || '').trim();
        if (uid && payload.accountData) {
          if (payload.accountData.profile && typeof payload.accountData.profile === 'object') {
            localStorage.setItem(
              `kerykio_user_${uid}_profile_v4`,
              JSON.stringify(payload.accountData.profile)
            );
          }
          if (Array.isArray(payload.accountData.conversations)) {
            localStorage.setItem(
              `kerykio_user_${uid}_conversations_v4`,
              JSON.stringify(payload.accountData.conversations)
            );
          }
          if (payload.accountData.progress && typeof payload.accountData.progress === 'object') {
            localStorage.setItem(
              `kerykio_user_${uid}_progress_v4`,
              JSON.stringify(payload.accountData.progress)
            );
          }
        }
      }
    } catch {}
    setSessionMode('personalized');
  };

  const created = await authService.createJudgeDemoAccount({
    ...options,
    onBeforeSessionCommit: stageUserStorageBeforeNotify
  });
  const { account, accountData } = created;

  const canonicalId = account.uniqueStudentId || account.id;
  const rawProfile =
    accountData?.profile && typeof accountData.profile === 'object' ? accountData.profile : {};

  const canonicalProfile: UserProfile = {
    ...profileService.getProfile(),
    ...rawProfile,
    id: canonicalId,
    uniqueStudentId: account.uniqueStudentId || rawProfile.uniqueStudentId || canonicalId,
    preferredName: rawProfile.preferredName || account.name || 'Sędzia',
    onboardingCompleted: true,
    isPersonalized: true,
    isGuest: false
  };

  profileService.setLocalProfile(canonicalProfile);

  if (accountData && typeof accountData === 'object') {
    userCloudSyncService.hydrateFromDirectSnapshot(account.id, {
      ...accountData,
      profile: canonicalProfile
    });
  } else {
    await userCloudSyncService.hydrateFromBackend(account.id, { force: true });
  }

  return {
    account,
    profile: canonicalProfile
  };
}
