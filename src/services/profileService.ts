import type { UserProfile } from '../types/index.ts';
import { networkService } from './networkService.ts';
import { authService } from './authService.ts';
import { isProfilePersonalized, setSessionMode, syncSessionModeFromProfile } from './modeIsolation.ts';
import {
  generateUniqueStudentId,
  isValidStudentUserId,
  normalizeUserId
} from '../utils/userIdentity.ts';
import { mergeAccountProfiles } from '../utils/accountSyncMerge.ts';
import { safeSetLocalStorageItem } from '../utils/storageQuota.ts';

export { generateUniqueStudentId };
export const STORAGE_PROFILE_KEY = 'kerykio_learn_profile_v3';

export const DEFAULT_USER_PROFILE: UserProfile = {
  uniqueStudentId: '',
  preferredName: '',
  ageGroup: 'teen',
  educationLevel: 'auto',
  schoolField: '',
  schoolGrade: '',
  programSubjects: [],
  interestedSubjects: [],
  mainSubject: '',
  additionalSubjects: [],
  customSubjects: [],
  subjects: [],
  currentLearningPriority: '',
  avatarUrl: undefined,
  phoneNumber: '',
  interests: [],
  customInterests: [],
  currentSkills: 'intermediate',
  goals: [],
  explanationPreference: 'auto',
  responseLength: 'auto',
  responseLengthMode: 'automatic',
  responseLengthValue: 'balanced',
  examplesCount: 'auto',
  examplesCountMode: 'automatic',
  exampleCountMode: 'automatic',
  examplesCountValue: 'moderate',
  detailLevel: 'auto',
  detailLevelMode: 'automatic',
  analysisDepthMode: 'automatic',
  detailLevelValue: 'detailed',
  learningPace: 'auto',
  learningPaceMode: 'automatic',
  learningPaceValue: 'standard',
  learningPreferences: {
    responseLength: { mode: 'automatic', value: 'balanced' },
    analysisDepth: { mode: 'automatic', value: 'detailed' },
    exampleCount: { mode: 'automatic', value: 'moderate' },
    learningPace: { mode: 'automatic', value: 'standard' }
  },
  voicePresetId: 'female-01',
  language: 'pl',
  avatarId: 'avatar-1',
  onboardingCompleted: false,
  isPersonalized: false,
  mayaConfigured: false
};

type ProfileListener = (profile: UserProfile) => void;

class ProfileService {
  private currentProfile: UserProfile = DEFAULT_USER_PROFILE;
  private lastSavedProfile: UserProfile = DEFAULT_USER_PROFILE;
  private listeners: Set<ProfileListener> = new Set();
  private isInitialized = false;
  private isActivatingIdentity = false;
  private applyingRemoteProfile = false;
  private sessionEnsureInFlight: Promise<{
    authenticated: boolean;
    conflict?: boolean;
    error?: string;
  }> | null = null;

  public isApplyingRemoteProfile(): boolean {
    return this.applyingRemoteProfile;
  }

  private notifyRemoteProfileApplied(): void {
    this.applyingRemoteProfile = true;
    try {
      this.notify();
    } finally {
      this.applyingRemoteProfile = false;
    }
  }

  constructor() {
    this.initFromStorage();
    authService.registerResetHandler(() => {
      this.reset();
    });
    authService.subscribe((acc) => {
      if (this.isActivatingIdentity) {
        return;
      }
      if (acc && !acc.isGuest && acc.id) {
        this.reloadForUser(acc.id);
        this.loadProfile().catch(() => {});
      } else {
        this.reloadForUser();
      }
    });
  }

  public getStorageKey(): string {
    if (typeof window === 'undefined' && typeof localStorage === 'undefined') return 'kerykio_guest_profile_v4';
    try {
      const acc = authService.getCurrentAccount();
      if (acc && !acc.isGuest && acc.id) {
        return `kerykio_user_${acc.id}_profile_v4`;
      }
      const savedAccount = localStorage.getItem('kerykio_learn_account_v3');
      if (savedAccount) {
        const parsed = JSON.parse(savedAccount);
        if (parsed && !parsed.isGuest && parsed.id) {
          return `kerykio_user_${parsed.id}_profile_v4`;
        }
      }
    } catch {}
    return 'kerykio_guest_profile_v4';
  }

  private initFromStorage() {
    if (typeof window === 'undefined') return;
    try {
      const skipped = localStorage.getItem('kerykio_learn_skipped_onboarding') === 'true';
      const key = this.getStorageKey();
      // Izolacja uzytkownikw: Nigdy nie czytaj wspldzielonego STORAGE_PROFILE_KEY
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        this.currentProfile = { ...DEFAULT_USER_PROFILE, ...parsed };
        if (skipped && !isProfilePersonalized(this.currentProfile)) {
          this.currentProfile = { ...DEFAULT_USER_PROFILE, isPersonalized: false, onboardingCompleted: false };
        }
        this.lastSavedProfile = JSON.parse(JSON.stringify(this.currentProfile));
      } else {
        this.currentProfile = { ...DEFAULT_USER_PROFILE };
        this.lastSavedProfile = JSON.parse(JSON.stringify(DEFAULT_USER_PROFILE));
      }
      if (skipped || saved || typeof document !== 'undefined') {
        syncSessionModeFromProfile(this.currentProfile);
      }
    } catch (e) {
      console.warn('Nie udało się wczytać profilu ze storage:', e);
    }
  }

  public getProfile(): UserProfile {
    return { ...this.currentProfile };
  }

  public getLastSavedProfile(): UserProfile {
    return { ...this.lastSavedProfile };
  }

  public subscribe(listener: ProfileListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    const copy = this.getProfile();
    this.listeners.forEach((listener) => {
      try {
        listener(copy);
      } catch (err) {
        console.error('Błąd listenera profilu:', err);
      }
    });
  }

  /**
   * Sprawdza, czy w formularzu istnieją niezapisane zmiany w stosunku do ostatnio zapisanego profilu
   */
  public hasUnsavedChanges(formProfile: Partial<UserProfile>): boolean {
    const saved = this.lastSavedProfile;

    if (formProfile.preferredName !== undefined && (formProfile.preferredName || '').trim() !== (saved.preferredName || '').trim()) return true;
    if (formProfile.age !== undefined && formProfile.age !== saved.age) return true;
    if (formProfile.ageGroup !== undefined && formProfile.ageGroup !== saved.ageGroup) return true;
    if (formProfile.educationLevel !== undefined && formProfile.educationLevel !== saved.educationLevel) return true;
    if (formProfile.schoolField !== undefined && (formProfile.schoolField || '').trim() !== (saved.schoolField || '').trim()) return true;
    if (formProfile.schoolGrade !== undefined && (formProfile.schoolGrade || '').trim() !== (saved.schoolGrade || '').trim()) return true;
    if (formProfile.mainSubject !== undefined && (formProfile.mainSubject || '').trim() !== (saved.mainSubject || '').trim()) return true;
    if (formProfile.phoneNumber !== undefined && (formProfile.phoneNumber || '').trim() !== (saved.phoneNumber || '').trim()) return true;
    if (formProfile.avatarUrl !== undefined && formProfile.avatarUrl !== saved.avatarUrl) return true;
    if (formProfile.currentLearningPriority !== undefined && (formProfile.currentLearningPriority || '').trim() !== (saved.currentLearningPriority || '').trim()) return true;
    if (formProfile.currentSkills !== undefined && formProfile.currentSkills !== saved.currentSkills) return true;
    if (formProfile.explanationPreference !== undefined && formProfile.explanationPreference !== saved.explanationPreference) return true;

    // Preferencje nauki (tryb i wartosc)
    if (formProfile.responseLength !== undefined && formProfile.responseLength !== saved.responseLength) return true;
    if (formProfile.responseLengthMode !== undefined && formProfile.responseLengthMode !== saved.responseLengthMode) return true;
    if (formProfile.responseLengthValue !== undefined && formProfile.responseLengthValue !== saved.responseLengthValue) return true;

    if (formProfile.examplesCount !== undefined && formProfile.examplesCount !== saved.examplesCount) return true;
    if (formProfile.examplesCountMode !== undefined && formProfile.examplesCountMode !== saved.examplesCountMode) return true;
    if (formProfile.examplesCountValue !== undefined && formProfile.examplesCountValue !== saved.examplesCountValue) return true;

    if (formProfile.detailLevel !== undefined && formProfile.detailLevel !== saved.detailLevel) return true;
    if (formProfile.detailLevelMode !== undefined && formProfile.detailLevelMode !== saved.detailLevelMode) return true;
    if (formProfile.detailLevelValue !== undefined && formProfile.detailLevelValue !== saved.detailLevelValue) return true;

    if (formProfile.learningPace !== undefined && formProfile.learningPace !== saved.learningPace) return true;
    if (formProfile.learningPaceMode !== undefined && formProfile.learningPaceMode !== saved.learningPaceMode) return true;
    if (formProfile.learningPaceValue !== undefined && formProfile.learningPaceValue !== saved.learningPaceValue) return true;

    // Porównanie tablic (interests, subjects, additionalSubjects, customSubjects, goals)
    if (formProfile.interests !== undefined) {
      const a = [...formProfile.interests].sort().join('|');
      const b = [...(saved.interests || [])].sort().join('|');
      if (a !== b) return true;
    }

    if (formProfile.customInterests !== undefined) {
      const a = [...formProfile.customInterests].sort().join('|');
      const b = [...(saved.customInterests || [])].sort().join('|');
      if (a !== b) return true;
    }

    if (formProfile.subjects !== undefined) {
      const a = [...formProfile.subjects].sort().join('|');
      const b = [...(saved.subjects || [])].sort().join('|');
      if (a !== b) return true;
    }

    if (formProfile.additionalSubjects !== undefined) {
      const a = [...formProfile.additionalSubjects].sort().join('|');
      const b = [...(saved.additionalSubjects || [])].sort().join('|');
      if (a !== b) return true;
    }

    if (formProfile.programSubjects !== undefined) {
      const a = [...formProfile.programSubjects].sort().join('|');
      const b = [...(saved.programSubjects || [])].sort().join('|');
      if (a !== b) return true;
    }

    if (formProfile.interestedSubjects !== undefined) {
      const a = [...formProfile.interestedSubjects].sort().join('|');
      const b = [...(saved.interestedSubjects || [])].sort().join('|');
      if (a !== b) return true;
    }

    if (formProfile.customSubjects !== undefined) {
      const a = [...formProfile.customSubjects].sort().join('|');
      const b = [...(saved.customSubjects || [])].sort().join('|');
      if (a !== b) return true;
    }

    if (formProfile.addressForm !== undefined && formProfile.addressForm !== saved.addressForm) return true;
    if (formProfile.gender !== undefined && formProfile.gender !== saved.gender) return true;

    if (formProfile.goals !== undefined) {
      const a = [...formProfile.goals].sort().join('|');
      const b = [...(saved.goals || [])].sort().join('|');
      if (a !== b) return true;
    }

    if (formProfile.customGoals !== undefined) {
      const a = [...formProfile.customGoals].sort().join('|');
      const b = [...(saved.customGoals || [])].sort().join('|');
      if (a !== b) return true;
    }

    if (formProfile.leadingSubjects !== undefined) {
      const a = [...formProfile.leadingSubjects].sort().join('|');
      const b = [...(saved.leadingSubjects || [])].sort().join('|');
      if (a !== b) return true;
    }

    if (formProfile.voicePresetId !== undefined && formProfile.voicePresetId !== saved.voicePresetId) return true;

    return false;
  }

  /**
   * Walidacja poprawności danych profilu na frontendzie
   */
  public validateProfile(data: Partial<UserProfile>): { valid: boolean; error?: string } {
    if (data.preferredName !== undefined) {
      const trimmed = data.preferredName.trim();
      if (trimmed.length > 50) {
        return { valid: false, error: 'Imię może mieć maksymalnie 50 znaków' };
      }
    }

    if (data.age !== undefined && data.age !== null) {
      const num = Number(data.age);
      if (isNaN(num) || num < 4 || num > 120) {
        return { valid: false, error: 'Wiek musi być liczbą z przedziału od 4 do 120 lat' };
      }
    }

    if (data.schoolField !== undefined && data.schoolField.length > 100) {
      return { valid: false, error: 'Nazwa szkoły lub profilu może mieć maksymalnie 100 znaków' };
    }

    if (data.schoolGrade !== undefined && data.schoolGrade.length > 50) {
      return { valid: false, error: 'Klasa lub rok nauki może mieć maksymalnie 50 znaków' };
    }

    return { valid: true };
  }

  /**
   * Pobranie profilu z backendu i synchronizacja z pamięcią lokalną
   */
  public async loadProfile(): Promise<UserProfile> {
    if (typeof window === 'undefined') return this.getProfile();
    const token = authService.getToken();
    const acc = authService.getCurrentAccount();

    // Gość bez sesji nie odpytuje serwera o żaden profil — odczytuje wyłącznie swój lokalny profil
    if (!token && (!acc || acc.isGuest)) {
      const guestKey = this.getStorageKey();
      const saved = localStorage.getItem(guestKey);
      if (saved) {
        try {
          this.currentProfile = { ...DEFAULT_USER_PROFILE, ...JSON.parse(saved) };
          this.lastSavedProfile = JSON.parse(JSON.stringify(this.currentProfile));
        } catch {}
      }
      this.isInitialized = true;
      return this.getProfile();
    }

    if (!networkService.isOnline()) {
      return this.getProfile();
    }

    try {
      const headers: Record<string, string> = {};
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch('/api/profile', {
        credentials: 'include',
        headers
      });

      if (res.ok) {
        const json = await res.json();
        if (json.success && json.profile && !json.isGuest) {
          this.currentProfile = { ...DEFAULT_USER_PROFILE, ...json.profile };
          this.lastSavedProfile = JSON.parse(JSON.stringify(this.currentProfile));
          syncSessionModeFromProfile(this.currentProfile);
          safeSetLocalStorageItem(this.getStorageKey(), JSON.stringify(this.currentProfile));
          this.notifyRemoteProfileApplied();
          this.isInitialized = true;
          return this.getProfile();
        }
      }
    } catch (err) {
      console.warn('Backend /api/profile fetch error, using local profile:', err);
    }

    this.isInitialized = true;
    return this.getProfile();
  }

  /**
   * Upewnia się, że spersonalizowany profil (w tym starszy profil lokalny sprzed etapu kont backendowych)
   * posiada aktywną sesję na backendzie bez nadpisywania lub zmiany istniejącego User ID.
   */
  public async ensureBackendSession(): Promise<{
    authenticated: boolean;
    conflict?: boolean;
    error?: string;
  }> {
    if (authService.isAuthenticated() && authService.getToken()) {
      return { authenticated: true };
    }
    const restoredFromCookie = await authService.tryRestoreServerCookieSession().catch(() => null);
    if (restoredFromCookie && !restoredFromCookie.isGuest && authService.isAuthenticated()) {
      return { authenticated: true };
    }
    if (!isProfilePersonalized(this.currentProfile)) {
      return { authenticated: false, error: 'Tryb bez personalizacji nie posiada konta.' };
    }
    if (typeof fetch !== 'function' || !networkService.isOnline()) {
      return { authenticated: false, error: 'Brak połączenia z serwerem Kerykio Learn.' };
    }
    if (this.sessionEnsureInFlight) {
      return this.sessionEnsureInFlight;
    }

    const run = async (): Promise<{ authenticated: boolean; conflict?: boolean; error?: string }> => {
      const normalized = normalizeUserId(this.currentProfile.uniqueStudentId || this.currentProfile.id);
      const validUid = normalized && isValidStudentUserId(normalized) ? normalized : generateUniqueStudentId();
      const hadGuestAccount = Boolean(authService.getCurrentAccount().isGuest);
      const stagedProfile: UserProfile = {
        ...DEFAULT_USER_PROFILE,
        ...this.currentProfile,
        uniqueStudentId: validUid,
        id: this.currentProfile.id || validUid
      };

      this.isActivatingIdentity = true;
      try {
        const legacyCreatedAt =
          (typeof (stagedProfile as any).createdAt === 'string' && (stagedProfile as any).createdAt) ||
          (typeof (stagedProfile as any).updatedAt === 'string' && (stagedProfile as any).updatedAt) ||
          undefined;
        const activation = await authService.activateUserIdSession({
          userId: validUid,
          preferredName: stagedProfile.preferredName,
          avatarUrl:
            typeof stagedProfile.avatarUrl === 'string' && stagedProfile.avatarUrl.startsWith('/api/')
              ? stagedProfile.avatarUrl
              : undefined,
          createdAt: legacyCreatedAt,
          profile: {
            ...stagedProfile,
            ...(legacyCreatedAt ? { createdAt: legacyCreatedAt } : {})
          },
          preserveLocalState: true,
          migrateGuestData: hadGuestAccount
        });

        if (activation.conflict) {
          return {
            authenticated: false,
            conflict: true,
            error:
              activation.error ||
              'To User ID jest już chronione na serwerze. Połącz to urządzenie przez „Mam już konto”.'
          };
        }

        if (!activation.success || !activation.account) {
          return {
            authenticated: false,
            error: activation.error || 'Nie udało się nawiązać autoryzowanej sesji konta.'
          };
        }

        const resolvedUid = activation.account.uniqueStudentId || stagedProfile.uniqueStudentId;
        const syncedProfile: UserProfile = {
          ...stagedProfile,
          uniqueStudentId: resolvedUid,
          id: activation.account.id || stagedProfile.id
        };
        this.currentProfile = syncedProfile;
        this.lastSavedProfile = JSON.parse(JSON.stringify(syncedProfile));
        if (typeof localStorage !== 'undefined') {
          try {
            localStorage.setItem(this.getStorageKey(), JSON.stringify(syncedProfile));
          } catch {}
        }
        this.notify();
        return { authenticated: true };
      } catch (err: any) {
        return {
          authenticated: false,
          error: err?.message || 'Błąd nawiązywania sesji konta.'
        };
      } finally {
        this.isActivatingIdentity = false;
      }
    };

    this.sessionEnsureInFlight = run().finally(() => {
      this.sessionEnsureInFlight = null;
    });
    return this.sessionEnsureInFlight;
  }

  /**
   * Zapis profilu do backendu i bazy danych
   */
  public async saveProfile(updated: UserProfile): Promise<{ success: boolean; data?: UserProfile; error?: string }> {
    // Spójność formy gramatycznej (addressForm autorytatywne)
    if (updated.addressForm) {
      updated.gender = updated.addressForm;
    } else if (updated.gender) {
      updated.addressForm = updated.gender;
    }

    // Spójność przedmiotów wiodących
    if (Array.isArray(updated.subjects) && updated.subjects.length > 0) {
      if (!Array.isArray(updated.leadingSubjects) || updated.leadingSubjects.length === 0) {
        updated.leadingSubjects = updated.mainSubject ? [updated.mainSubject] : [updated.subjects[0]];
      }
    }

    const skippedFlag = typeof window !== 'undefined' ? localStorage.getItem('kerykio_learn_skipped_onboarding') === 'true' : false;
    const acc = authService.getCurrentAccount();
    const isSignedInNonGuest = Boolean(acc && !acc.isGuest && authService.getToken());
    const personalizedTarget = isProfilePersonalized(updated);
    const isBlockedByNonPersonalized =
      (!personalizedTarget && !isSignedInNonGuest) ||
      (skippedFlag && !personalizedTarget);
    if (isBlockedByNonPersonalized) {
      const nonPersProfile: UserProfile = {
        ...DEFAULT_USER_PROFILE,
        ...updated,
        onboardingCompleted: false,
        isPersonalized: false
      };
      this.currentProfile = nonPersProfile;
      this.lastSavedProfile = JSON.parse(JSON.stringify(nonPersProfile));
      syncSessionModeFromProfile(nonPersProfile);
      this.notify();
      return { success: true, data: nonPersProfile };
    }

    // Natychmiastowe włączenie trybu spersonalizowanego i oczyszczenie flagi pominięcia przed trwałym zapisem
    if (isSignedInNonGuest) {
      setSessionMode('personalized');
    } else {
      syncSessionModeFromProfile(updated);
    }
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('kerykio_learn_skipped_onboarding');
      } catch {}
    }

    // Trwały, niezmienialny identyfikator ucznia (ID tworzone po spersonalizowaniu profilu lub Tutora)
    const existingStudentId = normalizeUserId(this.currentProfile.uniqueStudentId || updated.uniqueStudentId);
    if (existingStudentId && isValidStudentUserId(existingStudentId)) {
      updated.uniqueStudentId = existingStudentId;
    } else if (updated.isPersonalized || updated.onboardingCompleted || updated.mayaConfigured) {
      updated.uniqueStudentId = generateUniqueStudentId();
    }
    if (!updated.id && updated.uniqueStudentId) {
      updated.id = updated.uniqueStudentId;
    }

    // 1. Walidacja danych
    const validation = this.validateProfile(updated);
    if (!validation.valid) {
      return { success: false, error: validation.error };
    }

    // 1A. Aktywuj / powiąż kanoniczne konto User ID na backendzie (bez zmiany istniejącego id jeśli już zalogowany)
    let activeToken = authService.getToken() || (typeof window !== 'undefined' ? localStorage.getItem('kerykio_learn_auth_token_v3') : null);
    if (updated.uniqueStudentId && typeof fetch === 'function' && networkService.isOnline()) {
      const currentAcc = authService.getCurrentAccount();
      const shouldActivateOrLink =
        !activeToken ||
        currentAcc.isGuest ||
        !currentAcc.uniqueStudentId;

      if (shouldActivateOrLink) {
        const guestPrefBackup =
          typeof window !== 'undefined' && currentAcc.isGuest
            ? localStorage.getItem('kerykio_guest_preferences_v4')
            : null;

        const previousProfile = { ...this.currentProfile };
        const stagedProfile = { ...DEFAULT_USER_PROFILE, ...updated };
        this.currentProfile = stagedProfile;
        this.isActivatingIdentity = true;
        try {
          const activation = await authService.activateUserIdSession({
            userId: updated.uniqueStudentId,
            preferredName: updated.preferredName,
            avatarUrl: typeof updated.avatarUrl === 'string' && updated.avatarUrl.startsWith('/api/') ? updated.avatarUrl : undefined,
            profile: updated,
            preserveLocalState: true,
            migrateGuestData: Boolean(currentAcc.isGuest && isProfilePersonalized(previousProfile))
          });

          if (activation.conflict) {
            this.currentProfile = previousProfile;
            return {
              success: false,
              error: activation.error || 'To User ID należy już do istniejącego konta. Użyj opcji „Mam już konto”.'
            };
          }

          if (activation.success && activation.account) {
            activeToken = authService.getToken();
            if (activation.account.uniqueStudentId) {
              updated.uniqueStudentId = activation.account.uniqueStudentId;
            }
            if (typeof window !== 'undefined') {
              localStorage.setItem(this.getStorageKey(), JSON.stringify({ ...stagedProfile, ...updated }));
              if (guestPrefBackup) {
                const targetPrefKey = `kerykio_user_${activation.account.id}_preferences_v4`;
                if (!localStorage.getItem(targetPrefKey)) {
                  try {
                    localStorage.setItem(targetPrefKey, guestPrefBackup);
                  } catch {}
                }
              }
            }
          }
        } finally {
          this.isActivatingIdentity = false;
        }
      }
    }

    const token = activeToken;

    // Jeżeli nie ma jeszcze sesji backendowej (np. praca offline lub środowisko testowe bez serwera), zapisujemy lokalnie
    if (!token) {
      const savedProfile = { ...DEFAULT_USER_PROFILE, ...updated, updatedAt: new Date().toISOString() };
      this.currentProfile = savedProfile;
      this.lastSavedProfile = JSON.parse(JSON.stringify(savedProfile));
      if (typeof window !== 'undefined') {
        localStorage.setItem(this.getStorageKey(), JSON.stringify(savedProfile));
      }
      this.notify();
      return { success: true, data: savedProfile };
    }

    // 2. Weryfikacja połączenia sieciowego dla zalogowanego konta
    if (!networkService.isOnline()) {
      return { success: false, error: 'Brak połączenia z internetem. Kerykio Learn wymaga aktywnej sieci do trwałego zapisu.' };
    }

    // 3. Wysłanie requestu do backendu
    try {
      const res = await fetch('/api/profile', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ profile: updated })
      });

      if (!res.ok) {
        let errMessage = `Błąd serwera (${res.status})`;
        try {
          const errData = await res.json();
          if (errData && errData.error) errMessage = errData.error;
        } catch {}
        return { success: false, error: errMessage };
      }

      const resData = await res.json();
      if (!resData.success) {
        return { success: false, error: resData.error || 'Zapis profilu został odrzucony przez serwer' };
      }

      // 4. Aktualizujemy stan i pamięć lokalną zalogowanego konta
      const savedProfile = { ...DEFAULT_USER_PROFILE, ...resData.profile };
      this.currentProfile = savedProfile;
      this.lastSavedProfile = JSON.parse(JSON.stringify(savedProfile));

      if (typeof window !== 'undefined') {
        localStorage.setItem(this.getStorageKey(), JSON.stringify(savedProfile));
      }

      this.notify();
      return { success: true, data: savedProfile };
    } catch (err: any) {
      console.error('Błąd zapisu profilu:', err);
      return { success: false, error: err.message || 'Wystąpił problem z połączeniem z serwerem' };
    }
  }

  /**
   * Aktualizuje profil częściowo (patch) i trwale zapisuje
   */
  public async updateProfile(patch: Partial<UserProfile>): Promise<{ success: boolean; data?: UserProfile; error?: string }> {
    const current = this.getProfile();
    const merged: UserProfile = {
      ...current,
      ...patch,
      learningPreferences: patch.learningPreferences
        ? { ...(current.learningPreferences || DEFAULT_USER_PROFILE.learningPreferences!), ...patch.learningPreferences }
        : current.learningPreferences,
      tutorSettings: patch.tutorSettings
        ? { ...(current.tutorSettings || DEFAULT_USER_PROFILE.tutorSettings!), ...patch.tutorSettings }
        : current.tutorSettings
    };
    return this.saveProfile(merged);
  }

  /**
   * Przesłanie zdjęcia avatara użytkownika (JPG/PNG/WEBP <= 5MB)
   * Dla zalogowanego użytkownika wysyła na backend, dla gościa przechowuje bezpiecznie w storage.
   */
  public async uploadAvatar(file: File): Promise<{ success: boolean; avatarUrl?: string; error?: string }> {
    const validMimes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validMimes.includes(file.type)) {
      return { success: false, error: 'Dozwolone są wyłącznie pliki graficzne w formatach JPG, PNG lub WEBP.' };
    }

    const MAX_SIZE = 5 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      return { success: false, error: 'Rozmiar zdjęcia nie może przekraczać 5 MB.' };
    }

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('Błąd odczytu pliku obrazu.'));
      reader.readAsDataURL(file);
    });

    return this.uploadAvatarDataUrl(dataUrl, file.type);
  }

  /**
   * Zapis gotowego wykadrowanego obrazu (Data URL JPG/PNG/WEBP) z zachowaniem potoku serwera i gościa.
   */
  public async uploadAvatarDataUrl(
    dataUrl: string,
    mimeType: string = 'image/png'
  ): Promise<{ success: boolean; avatarUrl?: string; error?: string }> {
    const match = typeof dataUrl === 'string'
      ? dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/)
      : null;
    if (!match) {
      return { success: false, error: 'Dozwolone są wyłącznie obrazy w formatach JPG, PNG lub WEBP.' };
    }

    const resolvedMime = mimeType || match[1];
    const approxBytes = Math.ceil((match[2].length * 3) / 4);
    const MAX_SIZE = 5 * 1024 * 1024;
    if (approxBytes > MAX_SIZE) {
      return { success: false, error: 'Rozmiar wykadrowanego zdjęcia nie może przekraczać 5 MB.' };
    }

    const token = authService.getToken();

    if (token) {
      try {
        const res = await fetch('/api/user/avatar', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ dataUrl, mimeType: resolvedMime })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          return { success: false, error: data.error || 'Nie udało się zapisać avatara na serwerze.' };
        }
        const newUrl = data.avatarUrl || dataUrl;
        this.currentProfile.avatarUrl = newUrl;
        this.lastSavedProfile.avatarUrl = newUrl;
        if (typeof window !== 'undefined') {
          localStorage.setItem(this.getStorageKey(), JSON.stringify(this.currentProfile));
        }
        authService.syncAvatarUrl(newUrl);
        this.notify();
        return { success: true, avatarUrl: newUrl };
      } catch (err: any) {
        console.warn('Fallback avatara do trybu offline:', err);
      }
    }

    // Tryb gościa / offline fallback
    this.currentProfile.avatarUrl = dataUrl;
    this.lastSavedProfile.avatarUrl = dataUrl;
    if (typeof window !== 'undefined') {
      localStorage.setItem(this.getStorageKey(), JSON.stringify(this.currentProfile));
    }
    authService.syncAvatarUrl(dataUrl);
    this.notify();
    return { success: true, avatarUrl: dataUrl };
  }

  /**
   * Usunięcie avatara użytkownika
   */
  public async removeAvatar(): Promise<{ success: boolean; error?: string }> {
    const token = authService.getToken();
    if (token || !authService.getCurrentAccount()?.isGuest) {
      try {
        await fetch('/api/user/avatar', {
          method: 'DELETE',
          credentials: 'include',
          headers: authService.getAuthHeaders()
        });
      } catch {}
    }
    delete this.currentProfile.avatarUrl;
    delete this.lastSavedProfile.avatarUrl;
    if (typeof window !== 'undefined') {
      localStorage.setItem(this.getStorageKey(), JSON.stringify(this.currentProfile));
    }
    authService.syncAvatarUrl(undefined);
    this.notify();
    return { success: true };
  }

  /**
   * Scala zdalny profil konta ze stanem lokalnym bez nadpisywania User ID.
   */
  public mergeRemoteProfile(
    remoteProfile: Record<string, any> | null | undefined,
    options?: { preferServerOnConflict?: boolean }
  ): boolean {
    if (!remoteProfile || typeof remoteProfile !== 'object') return false;
    const acc = authService.getCurrentAccount();
    if (!acc || acc.isGuest) return false;

    const mergedRaw = mergeAccountProfiles(remoteProfile, this.currentProfile, {
      preferIncoming: options?.preferServerOnConflict
    });
    if (!mergedRaw) return false;

    const merged: UserProfile = {
      ...DEFAULT_USER_PROFILE,
      ...mergedRaw
    };
    const before = JSON.stringify(this.currentProfile);
    const after = JSON.stringify(merged);
    if (before === after) return false;

    this.currentProfile = merged;
    this.lastSavedProfile = JSON.parse(after);
    syncSessionModeFromProfile(this.currentProfile);

    if (typeof localStorage !== 'undefined') {
      try {
        safeSetLocalStorageItem(this.getStorageKey(), after);
      } catch {}
    }
    if (this.currentProfile.avatarUrl !== acc.avatarUrl) {
      authService.syncAvatarUrl(this.currentProfile.avatarUrl);
    }
    this.notifyRemoteProfileApplied();
    return true;
  }

  /**
   * Lokalna aktualizacja stanu w pamięci podręcznej (np. przy onboardingu lub parowaniu QR)
   */
  public setLocalProfile(profile: UserProfile) {
    this.currentProfile = { ...profile };
    this.lastSavedProfile = JSON.parse(JSON.stringify(this.currentProfile));
    syncSessionModeFromProfile(this.currentProfile);
    if (typeof window !== 'undefined' || typeof localStorage !== 'undefined') {
      safeSetLocalStorageItem(this.getStorageKey(), JSON.stringify(this.currentProfile));
    }
    this.notify();
  }

  /**
   * Pełny reset stanu do wartości domyślnych (np. przy wylogowaniu)
   */
  public reset() {
    this.currentProfile = JSON.parse(JSON.stringify(DEFAULT_USER_PROFILE));
    this.lastSavedProfile = JSON.parse(JSON.stringify(DEFAULT_USER_PROFILE));
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('kerykio_guest_profile_v4');
        localStorage.removeItem(STORAGE_PROFILE_KEY);
      } catch {}
    }
    this.notify();
  }

  /**
   * Przełączenie profilu na profil konkretnego użytkownika po zalogowaniu
   */
  public reloadForUser(userId?: string) {
    if (typeof window === 'undefined' && typeof localStorage === 'undefined') return;
    const acc = authService.getCurrentAccount();
    const resolvedUserId = userId || (acc && !acc.isGuest && acc.id ? acc.id : undefined);
    const key = resolvedUserId ? `kerykio_user_${resolvedUserId}_profile_v4` : this.getStorageKey();
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(key);
    } catch {}
    if (saved) {
      try {
        const parsed = { ...DEFAULT_USER_PROFILE, ...JSON.parse(saved) };
        if (resolvedUserId && !isProfilePersonalized(parsed)) {
          parsed.isPersonalized = true;
          parsed.onboardingCompleted = true;
          parsed.isGuest = false;
          if (!parsed.id) parsed.id = resolvedUserId;
          if (!parsed.uniqueStudentId) parsed.uniqueStudentId = resolvedUserId;
        }
        this.currentProfile = parsed;
        this.lastSavedProfile = JSON.parse(JSON.stringify(this.currentProfile));
      } catch {
        this.currentProfile = JSON.parse(JSON.stringify(DEFAULT_USER_PROFILE));
        this.lastSavedProfile = JSON.parse(JSON.stringify(DEFAULT_USER_PROFILE));
      }
    } else if (resolvedUserId) {
      // Świeżo połączone / przywrócone konto (np. przez kod QR na nowym telefonie):
      // zanim nadejdzie zdalny profil z /api/profile i /api/user-data, utrzymaj aktywny tryb konta zamiast trybu bez personalizacji.
      const canonicalId = (acc && !acc.isGuest && acc.uniqueStudentId) || resolvedUserId;
      this.currentProfile = {
        ...JSON.parse(JSON.stringify(DEFAULT_USER_PROFILE)),
        id: canonicalId,
        uniqueStudentId: canonicalId,
        preferredName: (acc && !acc.isGuest && acc.name) || 'Uczeń',
        onboardingCompleted: true,
        isPersonalized: true,
        isGuest: false
      };
      this.lastSavedProfile = JSON.parse(JSON.stringify(this.currentProfile));
    } else {
      this.currentProfile = JSON.parse(JSON.stringify(DEFAULT_USER_PROFILE));
      this.lastSavedProfile = JSON.parse(JSON.stringify(DEFAULT_USER_PROFILE));
    }
    syncSessionModeFromProfile(this.currentProfile);
    this.notify();
  }
}

export const profileService = new ProfileService();
