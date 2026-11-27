import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  DEVICE_LOCAL_PREFERENCE_KEYS,
  extractDeviceLocalPreferences,
  mergeAccountProfiles,
  mergeLearningPreferences,
  stripDeviceLocalSettings
} from '../src/utils/accountSyncMerge.ts';
import { mergeUserCloudSyncPayload } from '../src/utils/statisticsRange.ts';

function setupStorageShim() {
  const store = new Map<string, string>();
  const storage = {
    get length() {
      return store.size;
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear()
  };
  (globalThis as any).localStorage = storage;
  (globalThis as any).window = (globalThis as any).window || {};
  return { store, storage };
}

test('Stage 10: stripDeviceLocalSettings i extractDeviceLocalPreferences separują ustawienia urządzenia od preferencji konta', () => {
  const sample = {
    theme: 'light',
    contrast: 'high',
    fontSize: 'large',
    reducedMotion: true,
    deletedMotion: false,
    screenReaderAnnouncements: true,
    screenReaderSpeech: true,
    keyboardNavigation: true,
    voiceSettings: { presetId: 'female-03', speed: 1.25, volume: 0.6 },
    autoSpeak: true,
    speakRate: 1.15,
    micDeviceId: 'mic_usb_01',
    speakerDeviceId: 'spk_bt_02',
    soundEffects: false,
    backendUrl: 'http://localhost:8000',
    responseLength: 'concise',
    detailLevel: 'deep',
    learningPace: 'intensive',
    notifications: {
      enabled: true,
      dailyStudy: true,
      reminderTime: '18:30',
      soundEffects: false
    },
    tutorSettings: {
      tutorName: 'Maya',
      soundEffects: false,
      voiceSettings: { speed: 1.3 }
    }
  };

  const syncable = stripDeviceLocalSettings(sample);
  assert.ok(syncable);
  for (const localKey of DEVICE_LOCAL_PREFERENCE_KEYS) {
    assert.equal((syncable as any)[localKey], undefined, `Klucz ${localKey} nie może wyciec do syncable`);
  }
  assert.equal(syncable!.responseLength, 'concise');
  assert.equal(syncable!.detailLevel, 'deep');
  assert.equal(syncable!.notifications.dailyStudy, true);
  assert.equal(syncable!.notifications.reminderTime, '18:30');
  assert.equal(syncable!.notifications.soundEffects, undefined, 'notifications.soundEffects jest lokalne');
  assert.equal(syncable!.tutorSettings.tutorName, 'Maya');
  assert.equal(syncable!.tutorSettings.soundEffects, undefined);
  assert.equal(syncable!.tutorSettings.voiceSettings, undefined);

  const extracted = extractDeviceLocalPreferences(sample);
  assert.equal(extracted.theme, 'light');
  assert.equal(extracted.contrast, 'high');
  assert.equal(extracted.fontSize, 'large');
  assert.equal(extracted.micDeviceId, 'mic_usb_01');
  assert.equal(extracted.responseLength, undefined);
  assert.equal(extracted.notifications, undefined);

  // mergeAccountProfiles również usuwa ewentualne przypadkowe klucze urządzenia
  const mergedProfile = mergeAccountProfiles(
    { preferredName: 'Kasia', theme: 'light', fontSize: 'large', updatedAt: '2026-11-15T12:00:00Z' },
    { preferredName: 'Kasia', contrast: 'high', updatedAt: '2026-11-15T11:00:00Z' }
  );
  assert.equal(mergedProfile?.preferredName, 'Kasia');
  assert.equal((mergedProfile as any)?.theme, undefined);
  assert.equal((mergedProfile as any)?.fontSize, undefined);
  assert.equal((mergedProfile as any)?.contrast, undefined);
});

test('Stage 10: Synchronizacja konta przez backend zachowuje niezależność wyglądu/głosu między urządzeniami', () => {
  const existingServer = {
    userId: 'KL-UID-DEV10',
    revision: 4,
    collectionRevisions: { learningPreferences: 3 },
    learningPreferences: {
      responseLength: 'balanced',
      notifications: { enabled: true, reminderTime: '17:00' }
    }
  };

  // Urządzenie Desktop wysyła zmianę stylu odpowiedzi z aktualną rewizją ORAZ próbuje przesłać motyw/głos/mikrofon
  const merged = mergeUserCloudSyncPayload('KL-UID-DEV10', existingServer, {
    revision: 5,
    baseRevision: 4,
    baseCollectionRevisions: { learningPreferences: 3 },
    learningPreferences: {
      responseLength: 'concise',
      theme: 'light',
      contrast: 'high',
      fontSize: 'large',
      reducedMotion: true,
      screenReaderSpeech: true,
      micDeviceId: 'mic-desktop-1',
      voiceSettings: { speed: 1.4, autoPlay: true },
      notifications: { enabled: true, reminderTime: '20:15', soundEffects: false }
    },
    theme: 'light',
    fontSize: 'large'
  });

  // Preferencje edukacyjne synchronizują się poprawnie
  assert.equal(merged.learningPreferences.responseLength, 'concise');
  assert.equal(merged.learningPreferences.notifications.reminderTime, '20:15');

  // Żadne ustawienie lokalne urządzenia nie trafia na poziom konta ani learningPreferences
  assert.equal((merged as any).theme, undefined);
  assert.equal((merged as any).fontSize, undefined);
  assert.equal(merged.learningPreferences.theme, undefined);
  assert.equal(merged.learningPreferences.contrast, undefined);
  assert.equal(merged.learningPreferences.fontSize, undefined);
  assert.equal(merged.learningPreferences.reducedMotion, undefined);
  assert.equal(merged.learningPreferences.screenReaderSpeech, undefined);
  assert.equal(merged.learningPreferences.micDeviceId, undefined);
  assert.equal(merged.learningPreferences.voiceSettings, undefined);
  assert.equal(merged.learningPreferences.notifications.soundEffects, undefined);

  // mergeLearningPreferences na drugim urządzeniu nie psuje czystości
  const normalizedForPhone = mergeLearningPreferences(merged.learningPreferences, {
    learningPace: 'calm',
    theme: 'dark'
  });
  assert.equal(normalizedForPhone?.responseLength, 'concise');
  assert.equal(normalizedForPhone?.learningPace, 'calm');
  assert.equal((normalizedForPhone as any)?.theme, undefined);
});

test('Stage 10: DevicePreferencesService izoluje zapisy, migruje z legacy settings_v4 i respektuje tryb bez personalizacji', async () => {
  const { store } = setupStorageShim();
  const { devicePreferencesService, DEVICE_LOCAL_PREFS_STORAGE_KEY } = await import(
    '../src/services/devicePreferencesService.ts'
  );
  const { setSessionMode } = await import('../src/services/modeIsolation.ts');

  setSessionMode('personalized');
  devicePreferencesService.clearInMemory();

  const acc = {
    id: 'KL-UID-DEV10',
    isGuest: false,
    name: 'Maja',
    createdAt: '2026-11-15T10:00:00Z'
  };
  const prof = {
    preferredName: 'Maja',
    isPersonalized: true,
    onboardingCompleted: true
  };

  // Symulacja migracji ze starszego klucza użytkownika na tym urządzeniu
  store.set(
    'kerykio_user_KL-UID-DEV10_settings_v4',
    JSON.stringify({
      theme: 'light',
      fontSize: 'large',
      contrast: 'high',
      educationLevel: 'high_school'
    })
  );

  const migrated = devicePreferencesService.loadForSession(acc as any, prof);
  assert.equal(migrated.theme, 'light');
  assert.equal(migrated.fontSize, 'large');
  assert.equal(migrated.contrast, 'high');
  assert.equal((migrated as any).educationLevel, undefined);
  assert.ok(store.has(DEVICE_LOCAL_PREFS_STORAGE_KEY));

  // Zmiana konta na inne w tym samym urządzeniu zachowuje wygląd urządzenia (light + large + high)
  const accountB = {
    id: 'KL-UID-OTHER2',
    isGuest: false,
    name: 'Jan',
    createdAt: '2026-11-15T10:00:00Z'
  };
  const mergedOnAccountB = devicePreferencesService.mergeDeviceLocalIntoSettings(
    {
      educationLevel: 'higher',
      responseStyle: 'detailed',
      theme: 'dark',
      fontSize: 'small',
      contrast: 'standard',
      backendUrl: '',
      autoSpeak: false,
      speakRate: 1
    },
    accountB as any,
    prof
  );
  assert.equal(mergedOnAccountB.theme, 'light');
  assert.equal(mergedOnAccountB.fontSize, 'large');
  assert.equal(mergedOnAccountB.contrast, 'high');
  assert.equal(mergedOnAccountB.educationLevel, 'higher');

  // Tryb Bez Personalizacji: brak zapisów ani odczytów z localStorage
  store.clear();
  setSessionMode('non_personalized');
  devicePreferencesService.saveFromSettings({ theme: 'light', contrast: 'high' }, null, {
    isPersonalized: false
  });
  assert.equal(store.has(DEVICE_LOCAL_PREFS_STORAGE_KEY), false);

  setSessionMode('personalized');
});

test('Stage 10: Kontrakty UI w SettingsView, App.tsx i voiceService dla ustawień lokalnych urządzenia', () => {
  const settingsSrc = readFileSync(resolve('src/components/settings/SettingsView.tsx'), 'utf-8');
  const appSrc = readFileSync(resolve('src/App.tsx'), 'utf-8');
  const voiceSrc = readFileSync(resolve('src/services/voiceService.ts'), 'utf-8');
  const adaptersSrc = readFileSync(resolve('src/services/accountSyncAdapters.ts'), 'utf-8');

  const localBadgeMatches = settingsSrc.match(/Tylko to urządzenie/g) || [];
  assert.ok(localBadgeMatches.length >= 3, 'Wygląd, Dostępność i FX powinny mieć oznaczenie „Tylko to urządzenie”');
  assert.ok(appSrc.includes('devicePreferencesService'));
  assert.ok(appSrc.includes('getAccountOnlySettings'));
  assert.ok(voiceSrc.includes('canPersistUserData'));
  assert.ok(!adaptersSrc.includes('kerykio_device_local_prefs_v1'));
});
