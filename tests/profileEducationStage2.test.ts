import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { UserProfile, UserSettings } from '../src/types/index.ts';
import {
  dedupeNormalizedList,
  resolveCanonicalTutorLists,
  syncProfileTutorSettings,
  applyProfileToUserSettings
} from '../src/utils/profileTutorSync.ts';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';
import { DEFAULT_USER_PROFILE, profileService } from '../src/services/profileService.ts';

function makeBaseSettings(): UserSettings {
  return {
    educationLevel: 'auto',
    responseStyle: 'auto',
    fontSize: 'standard',
    theme: 'dark',
    contrast: 'standard',
    reducedMotion: false,
    screenReaderAnnouncements: true,
    keyboardNavigation: true,
    backendUrl: '',
    autoSpeak: false,
    speakRate: 1.0,
    tutorSettings: {
      configured: true,
      tutorName: 'Maya',
      subject: 'Matematyka',
      subjects: ['Matematyka'],
      tutorProgramSubjects: ['Matematyka'],
      tutorInterestedSubjects: ['Fizyka'],
      leadingSubjects: ['Fizyka'],
      focusAreas: ['Rozwiązywanie zadań z matematyki'],
      developmentAreas: ['Rozwiązywanie zadań z matematyki'],
      learningGoals: ['Matura z matematyki'],
      learningGoal: 'Matura z matematyki',
      conversationEngine: 'kerykio',
      aboutUser: 'Lubię konkretne przykłady'
    }
  };
}

describe('Stage 2: Personal Information Capsules, Education Sync & Priority', () => {
  const originalLocalStorage = (globalThis as any).localStorage;
  const originalWindow = (globalThis as any).window;

  afterEach(() => {
    if (originalLocalStorage === undefined) delete (globalThis as any).localStorage;
    else (globalThis as any).localStorage = originalLocalStorage;

    if (originalWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = originalWindow;
  });

  it('deduplicates subjects, favorite areas and goals case-insensitively while preserving order', () => {
    assert.deepStrictEqual(
      dedupeNormalizedList([' Matematyka ', 'matematyka', '', '  ', 'Fizyka', 'fizyka ']),
      ['Matematyka', 'Fizyka']
    );
  });

  it('1. Preserves initial Personalization sync into Profile and Tutor AI settings', () => {
    const onboardedProfile: UserProfile = {
      ...DEFAULT_USER_PROFILE,
      preferredName: 'Piotr',
      addressForm: 'male',
      gender: 'male',
      educationLevel: 'secondary_tech',
      schoolField: 'IT',
      schoolGrade: 'Klasa 3',
      programSubjects: ['Matematyka', 'Informatyka / Programowanie'],
      interestedSubjects: ['Fizyka', 'Astronomia'],
      goals: ['Przygotowanie do egzaminu / matury'],
      onboardingCompleted: true,
      isPersonalized: true,
      tutorSettings: {
        tutorName: 'Maya',
        subjects: ['Matematyka', 'Informatyka / Programowanie'],
        tutorProgramSubjects: ['Matematyka', 'Informatyka / Programowanie'],
        tutorInterestedSubjects: ['Fizyka', 'Astronomia'],
        leadingSubjects: ['Fizyka', 'Astronomia']
      }
    };

    const syncedSettings = applyProfileToUserSettings(makeBaseSettings(), onboardedProfile);
    assert.strictEqual(syncedSettings.educationLevel, 'secondary_tech');
    assert.deepStrictEqual(syncedSettings.tutorSettings?.tutorProgramSubjects, [
      'Matematyka',
      'Informatyka / Programowanie'
    ]);
    assert.deepStrictEqual(syncedSettings.tutorSettings?.tutorInterestedSubjects, [
      'Fizyka',
      'Astronomia'
    ]);
    assert.deepStrictEqual(syncedSettings.tutorSettings?.learningGoals, [
      'Przygotowanie do egzaminu / matury'
    ]);
    // Preserves non-subject tutor fields such as focusAreas, aboutUser and engine
    assert.deepStrictEqual(syncedSettings.tutorSettings?.focusAreas, [
      'Rozwiązywanie zadań z matematyki'
    ]);
    assert.strictEqual(syncedSettings.tutorSettings?.aboutUser, 'Lubię konkretne przykłady');
    assert.strictEqual(syncedSettings.tutorSettings?.conversationEngine, 'kerykio');
  });

  it('2. Propagates newly added and removed curriculum/favorite subjects and areas after Personalization', () => {
    // Device A already ran TutorSettingsModal earlier, so settings.tutorSettings holds old values
    const staleDeviceSettings = makeBaseSettings();

    // User opens Profile -> Education, adds Statystyka & Psychologia, removes Matematyka & Fizyka
    const editedProfile = syncProfileTutorSettings(
      {
        ...DEFAULT_USER_PROFILE,
        preferredName: 'Piotr',
        educationLevel: 'secondary_tech',
        schoolField: 'IT',
        programSubjects: ['Informatyka / Programowanie', 'Statystyka', 'statystyka'],
        interestedSubjects: ['Astronomia', 'Psychologia'],
        goals: ['Nauka kodowania i algorytmów'],
        onboardingCompleted: true,
        isPersonalized: true
      },
      staleDeviceSettings.tutorSettings
    );

    const updatedSettings = applyProfileToUserSettings(staleDeviceSettings, editedProfile);

    assert.deepStrictEqual(updatedSettings.tutorSettings?.tutorProgramSubjects, [
      'Informatyka / Programowanie',
      'Statystyka'
    ]);
    assert.deepStrictEqual(updatedSettings.tutorSettings?.subjects, [
      'Informatyka / Programowanie',
      'Statystyka'
    ]);
    assert.deepStrictEqual(updatedSettings.tutorSettings?.tutorInterestedSubjects, [
      'Astronomia',
      'Psychologia'
    ]);
    assert.deepStrictEqual(updatedSettings.tutorSettings?.leadingSubjects, [
      'Astronomia',
      'Psychologia'
    ]);
    assert.strictEqual(updatedSettings.tutorSettings?.subject, 'Astronomia');
    assert.deepStrictEqual(updatedSettings.tutorSettings?.learningGoals, [
      'Nauka kodowania i algorytmów'
    ]);

    // Removing all entries in a list must not re-inject deleted stale entries
    const emptiedProfile = syncProfileTutorSettings(
      {
        ...editedProfile,
        programSubjects: [],
        interestedSubjects: ['Astronomia'],
        goals: []
      },
      updatedSettings.tutorSettings
    );
    const emptiedSettings = applyProfileToUserSettings(updatedSettings, emptiedProfile);
    assert.deepStrictEqual(emptiedSettings.tutorSettings?.tutorProgramSubjects, []);
    assert.deepStrictEqual(emptiedSettings.tutorSettings?.subjects, []);
    assert.deepStrictEqual(emptiedSettings.tutorSettings?.tutorInterestedSubjects, ['Astronomia']);
    assert.deepStrictEqual(emptiedSettings.tutorSettings?.learningGoals, []);

    const canonical = resolveCanonicalTutorLists(emptiedProfile, emptiedSettings.tutorSettings);
    assert.deepStrictEqual(canonical.programSubjects, []);
    assert.deepStrictEqual(canonical.interestedSubjects, ['Astronomia']);
    assert.deepStrictEqual(canonical.goals, []);
  });

  it('3. Persists Current Educational Priority and delivers it to Tutor AI prompts', async () => {
    const store: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => {
        store[k] = String(v);
      },
      removeItem: (k: string) => {
        delete store[k];
      },
      clear: () => {
        for (const k of Object.keys(store)) delete store[k];
      }
    };
    (globalThis as any).localStorage = mockStorage;
    (globalThis as any).window = { localStorage: mockStorage };

    const profileWithPriority: UserProfile = {
      ...DEFAULT_USER_PROFILE,
      preferredName: 'Piotr',
      educationLevel: 'secondary_tech',
      schoolField: 'IT',
      programSubjects: ['Matematyka', 'Informatyka'],
      interestedSubjects: ['Algorytmy'],
      goals: ['Przygotowanie do egzaminu / matury'],
      currentLearningPriority: 'Przygotowanie do egzaminu / matury',
      onboardingCompleted: true,
      isPersonalized: true
    };

    const saveRes = await profileService.saveProfile(profileWithPriority);
    assert.strictEqual(saveRes.success, true);

    const reloaded = await profileService.loadProfile();
    assert.strictEqual(reloaded.currentLearningPriority, 'Przygotowanie do egzaminu / matury');

    const tutorPrompt = PersonalizationEngine.buildSystemPrompt({
      mode: 'tutor',
      profile: reloaded,
      tutorSettings: reloaded.tutorSettings
    });
    assert.ok(
      tutorPrompt.includes('Przygotowanie do egzaminu / matury'),
      'Tutor AI prompt must include the selected Current Educational Priority'
    );
  });

  it('4. Verifies Liquid Glass capsule UI controls and shared sync hooks in ProfileView, App and TutorSettingsModal', () => {
    const profileSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/profile/ProfileView.tsx'),
      'utf8'
    );
    const appSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.tsx'),
      'utf8'
    );
    const tutorModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/tutor/TutorSettingsModal.tsx'),
      'utf8'
    );

    assert.ok(
      profileSrc.includes('aria-pressed={addressForm === \'male\'}') &&
        profileSrc.includes('aria-pressed={addressForm === \'female\'}'),
      'Grammatical form buttons must expose aria-pressed capsule controls'
    );
    assert.ok(
      profileSrc.includes('aria-label="Poziom szkoły i etap edukacji"') &&
        profileSrc.includes('px-5 py-2.5 rounded-full'),
      'Education level options must render as Liquid Glass capsules'
    );
    assert.ok(
      profileSrc.includes('setManualLearningPriority') &&
        profileSrc.includes('isPriorityEditorOpen') &&
        profileSrc.includes('<Pencil') &&
        profileSrc.includes('Automatycznie (Silnik AI)'),
      'Current Educational Priority card must default to collapsed view with a pencil toggle button for capsule selection'
    );
    assert.ok(
      appSrc.includes('applyProfileToUserSettings') &&
        appSrc.includes('handleProfileStateUpdate'),
      'App.tsx must synchronize UserSettings.tutorSettings whenever UserProfile changes or loads'
    );
    assert.ok(
      tutorModalSrc.includes('resolveCanonicalTutorLists') &&
        tutorModalSrc.includes('syncProfileTutorSettings'),
      'TutorSettingsModal.tsx must use shared canonical sync helpers'
    );
  });
});
