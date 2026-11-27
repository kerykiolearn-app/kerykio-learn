import type { UserAccount, UserProfile, UserSettings } from '../types/index.ts';
import { extractDeviceLocalPreferences, stripDeviceLocalSettings } from '../utils/accountSyncMerge.ts';
import {
  canPersistUserData,
  isNonPersonalizedMode,
  isProfilePersonalized,
  registerNonPersonalizedResetHandler
} from './modeIsolation.ts';
import { safeSetLocalStorageItem } from '../utils/storageQuota.ts';

export const DEVICE_LOCAL_PREFS_STORAGE_KEY = 'kerykio_device_local_prefs_v1';

class DevicePreferencesService {
  private inMemoryPrefs: Record<string, any> = {};

  constructor() {
    registerNonPersonalizedResetHandler(() => {
      this.inMemoryPrefs = {};
    });
  }

  private getStorage(): Storage | null {
    if (typeof globalThis === 'undefined') return null;
    try {
      return (globalThis as any).localStorage || null;
    } catch {
      return null;
    }
  }

  public loadForSession(
    account?: UserAccount | null,
    profile?: Partial<UserProfile> | null
  ): Partial<UserSettings> {
    if (isNonPersonalizedMode() || (profile && !isProfilePersonalized(profile))) {
      return { ...this.inMemoryPrefs } as Partial<UserSettings>;
    }

    const storage = this.getStorage();
    if (!storage) {
      return { ...this.inMemoryPrefs } as Partial<UserSettings>;
    }

    try {
      const rawDevice = storage.getItem(DEVICE_LOCAL_PREFS_STORAGE_KEY);
      if (rawDevice) {
        const parsed = JSON.parse(rawDevice);
        const clean = extractDeviceLocalPreferences(parsed);
        this.inMemoryPrefs = clean;
        return clean as Partial<UserSettings>;
      }

      // Jednorazowa bezstratna migracja lokalnych ustawień wyglądu/dostępności z dotychczasowego klucza sesji
      if (account && !account.isGuest && account.id) {
        const legacyKey = `kerykio_user_${account.id}_settings_v4`;
        const legacyRaw = storage.getItem(legacyKey);
        if (legacyRaw) {
          const parsedLegacy = JSON.parse(legacyRaw);
          const migrated = extractDeviceLocalPreferences(parsedLegacy);
          if (Object.keys(migrated).length > 0) {
            this.inMemoryPrefs = migrated;
            if (canPersistUserData()) {
              safeSetLocalStorageItem(DEVICE_LOCAL_PREFS_STORAGE_KEY, JSON.stringify(migrated), account.id);
            }
            return migrated as Partial<UserSettings>;
          }
        }
      }
    } catch {}

    return { ...this.inMemoryPrefs } as Partial<UserSettings>;
  }

  public saveFromSettings(
    settings: Partial<UserSettings>,
    account?: UserAccount | null,
    profile?: Partial<UserProfile> | null
  ): Partial<UserSettings> {
    const localPatch = extractDeviceLocalPreferences(settings);
    this.inMemoryPrefs = {
      ...this.inMemoryPrefs,
      ...localPatch
    };

    if (isNonPersonalizedMode() || !canPersistUserData() || (profile && !isProfilePersonalized(profile))) {
      return localPatch as Partial<UserSettings>;
    }

    const storage = this.getStorage();
    if (storage && Object.keys(this.inMemoryPrefs).length > 0) {
      const uid = account && !account.isGuest ? account.id : null;
      safeSetLocalStorageItem(
        DEVICE_LOCAL_PREFS_STORAGE_KEY,
        JSON.stringify(this.inMemoryPrefs),
        uid
      );
    }

    return localPatch as Partial<UserSettings>;
  }

  public mergeDeviceLocalIntoSettings(
    baseSettings: UserSettings,
    account?: UserAccount | null,
    profile?: Partial<UserProfile> | null
  ): UserSettings {
    const deviceOverlay = this.loadForSession(account, profile);
    return {
      ...baseSettings,
      ...deviceOverlay
    };
  }

  public getAccountOnlySettings(settings: Partial<UserSettings>): Record<string, any> {
    return stripDeviceLocalSettings(settings as any) || {};
  }

  public clearInMemory(): void {
    this.inMemoryPrefs = {};
  }
}

export const devicePreferencesService = new DevicePreferencesService();
