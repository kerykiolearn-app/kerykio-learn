import type {
  UserPreferences,
  ResponseLengthPreference,
  DetailLevelPreference,
  ExamplesCountPreference,
  LearningPacePreference,
  NotificationSettings,
  UserProfile,
  UserStatistics,
  LearningGoal,
  UserMistakeItem,
  PreferenceMode,
  ResponseLengthValue,
  DetailLevelValue,
  ExamplesCountValue,
  LearningPaceValue,
  UserLearningPreferences
} from '../types/index.ts';
import { networkService } from './networkService.ts';
import { profileService } from './profileService.ts';
import { statisticsService } from './statisticsService.ts';
import { goalService } from './goalService.ts';
import { authService } from './authService.ts';
import {
  canPersistUserData,
  isNonPersonalizedMode,
  registerNonPersonalizedResetHandler
} from './modeIsolation.ts';
import { mergeLearningPreferences, stripDeviceLocalSettings } from '../utils/accountSyncMerge.ts';

export const STORAGE_PREFERENCES_KEY = 'kerykio_user_preferences_v4';

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  enabled: true,
  learningReminders: true,
  dailyStudy: true,
  reviewsReminders: true,
  goalReminders: true,
  goalDeadlineApproaching: true,
  soundEffects: true,
  preferredHoursStart: '17:00',
  preferredHoursEnd: '19:00',
  studyDaysPerWeek: 5,
  streakReminders: true,
  reminderTime: '17:00'
};

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  responseLength: 'auto',
  responseLengthMode: 'automatic',
  responseLengthValue: 'balanced',

  detailLevel: 'auto',
  detailLevelMode: 'automatic',
  analysisDepthMode: 'automatic',
  detailLevelValue: 'detailed',

  examplesCount: 'auto',
  examplesCountMode: 'automatic',
  exampleCountMode: 'automatic',
  examplesCountValue: 'moderate',

  learningPace: 'auto',
  learningPaceMode: 'automatic',
  learningPaceValue: 'standard',

  learningPreferences: {
    responseLength: { mode: 'automatic', value: 'balanced' },
    analysisDepth: { mode: 'automatic', value: 'detailed' },
    exampleCount: { mode: 'automatic', value: 'moderate' },
    learningPace: { mode: 'automatic', value: 'standard' }
  },
  notifications: DEFAULT_NOTIFICATION_SETTINGS
};

type PreferencesListener = (preferences: UserPreferences) => void;

class PreferencesService {
  private currentPreferences: UserPreferences = { ...DEFAULT_USER_PREFERENCES };
  private listeners: Set<PreferencesListener> = new Set();
  private isInitialized = false;

  constructor() {
    this.initFromStorage();
    authService.registerResetHandler(() => {
      this.reset();
    });
    registerNonPersonalizedResetHandler(() => {
      this.currentPreferences = this.normalizePreferences({ ...DEFAULT_USER_PREFERENCES });
      this.notify();
    });
    authService.subscribe(() => {
      this.reloadForUser();
    });
  }

  public reloadForUser() {
    this.initFromStorage();
    this.notify();
  }

  public getStorageKey(): string {
    if (typeof window === 'undefined') return 'kerykio_guest_preferences_v4';
    try {
      const savedAccount = localStorage.getItem('kerykio_learn_account_v3');
      if (savedAccount) {
        const acc = JSON.parse(savedAccount);
        if (acc && !acc.isGuest && acc.id) {
          return `kerykio_user_${acc.id}_preferences_v4`;
        }
      }
    } catch {}
    return 'kerykio_guest_preferences_v4';
  }

  private initFromStorage() {
    if (typeof window === 'undefined') return;
    if (isNonPersonalizedMode() || !canPersistUserData()) {
      this.currentPreferences = this.normalizePreferences({ ...DEFAULT_USER_PREFERENCES });
      return;
    }
    try {
      const key = this.getStorageKey();
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        this.currentPreferences = this.normalizePreferences({
          ...DEFAULT_USER_PREFERENCES,
          ...parsed,
          notifications: {
            ...DEFAULT_NOTIFICATION_SETTINGS,
            ...(parsed.notifications || {})
          }
        });
      } else {
        // Migracja z profilu jeśli istniał
        const profile = profileService.getProfile();
        if (profile) {
          const rLength = this.mapProfileToResponseLength(profile.responseLength);
          const dLevel = this.mapProfileToDetailLevel(profile.detailLevel);
          const eCount = this.mapProfileToExamplesCount(profile.examplesCount);
          const lPace = this.mapProfileToLearningPace(profile.learningPace);

          const rMode: PreferenceMode = profile.responseLengthMode || (rLength === 'auto' ? 'automatic' : 'manual');
          const dMode: PreferenceMode = profile.detailLevelMode || profile.analysisDepthMode || (dLevel === 'auto' ? 'automatic' : 'manual');
          const eMode: PreferenceMode = profile.examplesCountMode || profile.exampleCountMode || (eCount === 'auto' ? 'automatic' : 'manual');
          const pMode: PreferenceMode = profile.learningPaceMode || (lPace === 'auto' ? 'automatic' : 'manual');

          const rVal: ResponseLengthValue = profile.responseLengthValue || (rLength !== 'auto' ? (rLength as ResponseLengthValue) : 'balanced');
          const dVal: DetailLevelValue = profile.detailLevelValue || (dLevel !== 'auto' ? (dLevel as DetailLevelValue) : 'detailed');
          const eVal: ExamplesCountValue = profile.examplesCountValue || (eCount !== 'auto' ? (eCount as ExamplesCountValue) : 'moderate');
          const pVal: LearningPaceValue = profile.learningPaceValue || (lPace !== 'auto' ? (lPace as LearningPaceValue) : 'standard');

          this.currentPreferences = {
            responseLength: rMode === 'automatic' ? 'auto' : rVal,
            responseLengthMode: rMode,
            responseLengthValue: rVal,

            detailLevel: dMode === 'automatic' ? 'auto' : dVal,
            detailLevelMode: dMode,
            analysisDepthMode: dMode,
            detailLevelValue: dVal,

            examplesCount: eMode === 'automatic' ? 'auto' : eVal,
            examplesCountMode: eMode,
            exampleCountMode: eMode,
            examplesCountValue: eVal,

            learningPace: pMode === 'automatic' ? 'auto' : pVal,
            learningPaceMode: pMode,
            learningPaceValue: pVal,

            learningPreferences: {
              responseLength: { mode: rMode, value: rVal },
              analysisDepth: { mode: dMode, value: dVal },
              exampleCount: { mode: eMode, value: eVal },
              learningPace: { mode: pMode, value: pVal }
            },
            notifications: { ...DEFAULT_NOTIFICATION_SETTINGS }
          };
        }
      }
    } catch (e) {
      console.warn('Nie udało się wczytać preferencji ze storage:', e);
    }
    this.isInitialized = true;
  }

  private normalizePreferences(prefs: UserPreferences): UserPreferences {
    const rMode: PreferenceMode = prefs.responseLengthMode || (prefs.responseLength === 'auto' ? 'automatic' : 'manual');
    const rVal: ResponseLengthValue = prefs.responseLengthValue || (prefs.responseLength !== 'auto' ? (this.mapProfileToResponseLength(prefs.responseLength) as ResponseLengthValue) : 'balanced');

    const dMode: PreferenceMode = prefs.detailLevelMode || prefs.analysisDepthMode || (prefs.detailLevel === 'auto' ? 'automatic' : 'manual');
    const dVal: DetailLevelValue = prefs.detailLevelValue || (prefs.detailLevel !== 'auto' ? (this.mapProfileToDetailLevel(prefs.detailLevel) as DetailLevelValue) : 'detailed');

    const eMode: PreferenceMode = prefs.examplesCountMode || prefs.exampleCountMode || (prefs.examplesCount === 'auto' ? 'automatic' : 'manual');
    const eVal: ExamplesCountValue = prefs.examplesCountValue || (prefs.examplesCount !== 'auto' ? (this.mapProfileToExamplesCount(prefs.examplesCount) as ExamplesCountValue) : 'moderate');

    const pMode: PreferenceMode = prefs.learningPaceMode || (prefs.learningPace === 'auto' ? 'automatic' : 'manual');
    const pVal: LearningPaceValue = prefs.learningPaceValue || (prefs.learningPace !== 'auto' ? (this.mapProfileToLearningPace(prefs.learningPace) as LearningPaceValue) : 'standard');

    return {
      ...prefs,
      responseLength: rMode === 'automatic' ? 'auto' : rVal,
      responseLengthMode: rMode,
      responseLengthValue: rVal,

      detailLevel: dMode === 'automatic' ? 'auto' : dVal,
      detailLevelMode: dMode,
      analysisDepthMode: dMode,
      detailLevelValue: dVal,

      examplesCount: eMode === 'automatic' ? 'auto' : eVal,
      examplesCountMode: eMode,
      exampleCountMode: eMode,
      examplesCountValue: eVal,

      learningPace: pMode === 'automatic' ? 'auto' : pVal,
      learningPaceMode: pMode,
      learningPaceValue: pVal,

      learningPreferences: {
        responseLength: { mode: rMode, value: rVal },
        analysisDepth: { mode: dMode, value: dVal },
        exampleCount: { mode: eMode, value: eVal },
        learningPace: { mode: pMode, value: pVal }
      }
    };
  }

  public getPreferences(): UserPreferences {
    return JSON.parse(JSON.stringify(this.currentPreferences));
  }

  public subscribe(listener: PreferencesListener): () => void {
    this.listeners.add(listener);
    listener(this.getPreferences());
    return () => this.listeners.delete(listener);
  }

  private notify() {
    const copy = this.getPreferences();
    this.listeners.forEach((listener) => {
      try {
        listener(copy);
      } catch (err) {
        console.error('Błąd listenera preferencji:', err);
      }
    });
  }

  public async setLearningPreferences(
    prefs: UserLearningPreferences
  ): Promise<{ success: boolean; data: UserPreferences; error?: string }> {
    return this.updatePreferences({
      learningPreferences: prefs,
      responseLengthMode: prefs.responseLength.mode,
      responseLengthValue: prefs.responseLength.value,
      analysisDepthMode: prefs.analysisDepth.mode,
      detailLevelMode: prefs.analysisDepth.mode,
      detailLevelValue: prefs.analysisDepth.value,
      exampleCountMode: prefs.exampleCount.mode,
      examplesCountMode: prefs.exampleCount.mode,
      examplesCountValue: prefs.exampleCount.value,
      learningPaceMode: prefs.learningPace.mode,
      learningPaceValue: prefs.learningPace.value
    });
  }

  /**
   * Zapis preferencji w stanie, localStorage oraz synchronizacja z profilem i backendem
   * Zapewnia absolutną niezależność każdego parametru i oddzielenie trybu od wartości.
   */
  public async updatePreferences(
    patch: Partial<UserPreferences>
  ): Promise<{ success: boolean; data: UserPreferences; error?: string }> {
    const prev = this.currentPreferences;
    const cleanPatch: Partial<UserPreferences> = {};

    // 1. Długość odpowiedzi
    if (patch.responseLengthMode !== undefined) {
      cleanPatch.responseLengthMode = patch.responseLengthMode;
      if (patch.responseLengthMode === 'automatic') {
        cleanPatch.responseLength = 'auto';
      } else {
        cleanPatch.responseLength = patch.responseLengthValue || prev.responseLengthValue || 'balanced';
      }
    }
    if (patch.responseLengthValue !== undefined) {
      cleanPatch.responseLengthValue = patch.responseLengthValue;
      if (cleanPatch.responseLengthMode === 'manual' || (!cleanPatch.responseLengthMode && prev.responseLengthMode === 'manual')) {
        cleanPatch.responseLength = patch.responseLengthValue;
      }
    }
    if (patch.responseLength !== undefined) {
      if (patch.responseLength === 'auto') {
        cleanPatch.responseLength = 'auto';
        cleanPatch.responseLengthMode = 'automatic';
      } else {
        const mapped = this.mapProfileToResponseLength(patch.responseLength) as ResponseLengthValue;
        cleanPatch.responseLength = mapped;
        cleanPatch.responseLengthMode = 'manual';
        cleanPatch.responseLengthValue = mapped;
      }
    }

    // 2. Poziom szczegółowości / Głębokość analizy
    const targetDetailMode = patch.detailLevelMode || patch.analysisDepthMode;
    if (targetDetailMode !== undefined) {
      cleanPatch.detailLevelMode = targetDetailMode;
      cleanPatch.analysisDepthMode = targetDetailMode;
      if (targetDetailMode === 'automatic') {
        cleanPatch.detailLevel = 'auto';
      } else {
        cleanPatch.detailLevel = patch.detailLevelValue || prev.detailLevelValue || 'detailed';
      }
    }
    if (patch.detailLevelValue !== undefined) {
      cleanPatch.detailLevelValue = patch.detailLevelValue;
      const isManual = cleanPatch.detailLevelMode === 'manual' || (!cleanPatch.detailLevelMode && prev.detailLevelMode === 'manual');
      if (isManual) {
        cleanPatch.detailLevel = patch.detailLevelValue;
      }
    }
    if (patch.detailLevel !== undefined) {
      if (patch.detailLevel === 'auto') {
        cleanPatch.detailLevel = 'auto';
        cleanPatch.detailLevelMode = 'automatic';
        cleanPatch.analysisDepthMode = 'automatic';
      } else {
        const mapped = this.mapProfileToDetailLevel(patch.detailLevel) as DetailLevelValue;
        cleanPatch.detailLevel = mapped;
        cleanPatch.detailLevelMode = 'manual';
        cleanPatch.analysisDepthMode = 'manual';
        cleanPatch.detailLevelValue = mapped;
      }
    }

    // 3. Liczba przykładów
    const targetExampleMode = patch.examplesCountMode || patch.exampleCountMode;
    if (targetExampleMode !== undefined) {
      cleanPatch.examplesCountMode = targetExampleMode;
      cleanPatch.exampleCountMode = targetExampleMode;
      if (targetExampleMode === 'automatic') {
        cleanPatch.examplesCount = 'auto';
      } else {
        cleanPatch.examplesCount = patch.examplesCountValue || prev.examplesCountValue || 'moderate';
      }
    }
    if (patch.examplesCountValue !== undefined) {
      cleanPatch.examplesCountValue = patch.examplesCountValue;
      const isManual = cleanPatch.examplesCountMode === 'manual' || (!cleanPatch.examplesCountMode && prev.examplesCountMode === 'manual');
      if (isManual) {
        cleanPatch.examplesCount = patch.examplesCountValue;
      }
    }
    if (patch.examplesCount !== undefined) {
      if (patch.examplesCount === 'auto') {
        cleanPatch.examplesCount = 'auto';
        cleanPatch.examplesCountMode = 'automatic';
        cleanPatch.exampleCountMode = 'automatic';
      } else {
        const mapped = this.mapProfileToExamplesCount(patch.examplesCount) as ExamplesCountValue;
        cleanPatch.examplesCount = mapped;
        cleanPatch.examplesCountMode = 'manual';
        cleanPatch.exampleCountMode = 'manual';
        cleanPatch.examplesCountValue = mapped;
      }
    }

    // 4. Tempo nauki
    if (patch.learningPaceMode !== undefined) {
      cleanPatch.learningPaceMode = patch.learningPaceMode;
      if (patch.learningPaceMode === 'automatic') {
        cleanPatch.learningPace = 'auto';
      } else {
        cleanPatch.learningPace = patch.learningPaceValue || prev.learningPaceValue || 'standard';
      }
    }
    if (patch.learningPaceValue !== undefined) {
      cleanPatch.learningPaceValue = patch.learningPaceValue;
      const isManual = cleanPatch.learningPaceMode === 'manual' || (!cleanPatch.learningPaceMode && prev.learningPaceMode === 'manual');
      if (isManual) {
        cleanPatch.learningPace = patch.learningPaceValue;
      }
    }
    if (patch.learningPace !== undefined) {
      if (patch.learningPace === 'auto') {
        cleanPatch.learningPace = 'auto';
        cleanPatch.learningPaceMode = 'automatic';
      } else {
        const mapped = this.mapProfileToLearningPace(patch.learningPace) as LearningPaceValue;
        cleanPatch.learningPace = mapped;
        cleanPatch.learningPaceMode = 'manual';
        cleanPatch.learningPaceValue = mapped;
      }
    }

    // 5. Powiadomienia
    if (patch.notifications !== undefined) {
      cleanPatch.notifications = { ...prev.notifications, ...patch.notifications };
    }

    const updated: UserPreferences = this.normalizePreferences({
      ...prev,
      ...cleanPatch
    });

    this.currentPreferences = updated;

    if (typeof window !== 'undefined' && canPersistUserData() && !isNonPersonalizedMode()) {
      try {
        localStorage.setItem(this.getStorageKey(), JSON.stringify(updated));
      } catch (e) {
        console.warn('Błąd zapisu preferencji do localStorage:', e);
      }
    }

    // Synchronizacja z profilem — aktualizujemy profil tylko dla zmienionych pól (z pominięciem trybu bez personalizacji)
    if (canPersistUserData() && !isNonPersonalizedMode()) {
      try {
        const profile = profileService.getProfile();
        const mappedProfile: Partial<UserProfile> = {};

        if (cleanPatch.responseLength !== undefined || cleanPatch.responseLengthMode !== undefined) {
          mappedProfile.responseLength = updated.responseLength as any;
          mappedProfile.responseLengthMode = updated.responseLengthMode;
          mappedProfile.responseLengthValue = updated.responseLengthValue;
        }
        if (cleanPatch.detailLevel !== undefined || cleanPatch.detailLevelMode !== undefined) {
          mappedProfile.detailLevel = updated.detailLevel as any;
          mappedProfile.detailLevelMode = updated.detailLevelMode;
          mappedProfile.analysisDepthMode = updated.analysisDepthMode;
          mappedProfile.detailLevelValue = updated.detailLevelValue;
        }
        if (cleanPatch.examplesCount !== undefined || cleanPatch.examplesCountMode !== undefined) {
          mappedProfile.examplesCount = updated.examplesCount as any;
          mappedProfile.examplesCountMode = updated.examplesCountMode;
          mappedProfile.exampleCountMode = updated.exampleCountMode;
          mappedProfile.examplesCountValue = updated.examplesCountValue;
        }
        if (cleanPatch.learningPace !== undefined || cleanPatch.learningPaceMode !== undefined) {
          mappedProfile.learningPace = updated.learningPace as any;
          mappedProfile.learningPaceMode = updated.learningPaceMode;
          mappedProfile.learningPaceValue = updated.learningPaceValue;
        }

        mappedProfile.learningPreferences = updated.learningPreferences;

        if (Object.keys(mappedProfile).length > 0 && profileService.hasUnsavedChanges({ ...profile, ...mappedProfile })) {
          await profileService.saveProfile({ ...profile, ...mappedProfile });
        }
      } catch (err) {
        console.warn('Błąd synchronizacji preferencji z profilem:', err);
      }
    }

    // Synchronizacja z backendem jeśli użytkownik jest zalogowany i online (tryb spersonalizowany)
    if (networkService.isOnline() && canPersistUserData() && !isNonPersonalizedMode()) {
      try {
        const acc = authService.getCurrentAccount();
        const token =
          authService.getToken() ||
          (typeof localStorage !== 'undefined' ? localStorage.getItem('kerykio_learn_auth_token_v3') : null);
        if (token || (acc && !acc.isGuest)) {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json'
          };
          if (token) {
            headers.Authorization = `Bearer ${token}`;
          }
          if (acc?.deviceId) {
            headers['X-Kerykio-Device-Id'] = acc.deviceId;
          }
          await fetch('/api/preferences', {
            method: 'POST',
            credentials: 'include',
            headers,
            body: JSON.stringify({ preferences: this.getSyncablePreferences() })
          });
        }
      } catch {
        // Cichy fallback lokalny przy braku sieci
      }
    }

    this.notify();
    return { success: true, data: this.getPreferences() };
  }

  /**
   * Adaptacyjne wyliczenie konkretnych wartości gdy użytkownik ma aktywny tryb "Automatycznie".
   * AI/system dobiera wartości na podstawie:
   * - profilu użytkownika (wiek, grupa wiekowa, etap kształcenia),
   * - trudności tematu / wykrytych problemów,
   * - wyników quizów i średniej celności,
   * - wcześniejszych nierozwiązanych błędów,
   * - pilności celów edukacyjnych,
   * - kontekstu rozmowy (zagubienie vs biegłość).
   */
  public resolveAdaptivePreferences(context?: {
    profile?: Partial<UserProfile>;
    statistics?: UserStatistics;
    goals?: LearningGoal[];
    mistakes?: UserMistakeItem[];
    recentConfusion?: boolean;
    masteryDetected?: boolean;
    recentQuizAccuracy?: number;
    topicDifficulty?: 'easy' | 'medium' | 'hard';
    hasRecentErrors?: boolean;
    sessionDurationMinutes?: number;
    userIntent?: 'quick_check' | 'deep_study' | 'general';
  }): {
    responseLength: 'concise' | 'balanced' | 'comprehensive';
    detailLevel: 'basic' | 'detailed' | 'deep';
    examplesCount: 'minimal' | 'moderate' | 'abundant';
    learningPace: 'calm' | 'standard' | 'intensive';
  } {
    const prefs = this.currentPreferences;
    const profile = context?.profile || profileService.getProfile();
    const stats: UserStatistics = context?.statistics || statisticsService.getStatistics();
    const goals: LearningGoal[] = context?.goals || goalService.getGoals();
    const mistakes: UserMistakeItem[] = context?.mistakes || [];

    const hasConfusion = Boolean(context?.recentConfusion) || Boolean(context?.hasRecentErrors);
    const hasMastery = Boolean(context?.masteryDetected);
    const isHigherEdu = profile.educationLevel === 'higher';
    const isChild = profile.ageGroup === 'child' || profile.educationLevel === 'primary_1_3';

    const hasUrgentGoal = goals.some((g) => {
      const urgency = goalService.getGoalUrgency(g);
      return urgency === 'urgent' || urgency === 'overdue';
    });

    const avgQuizScore = context?.recentQuizAccuracy !== undefined 
      ? context.recentQuizAccuracy 
      : (stats.quizzesAverageScore || 0);
    const hasLowQuizAccuracy = (context?.recentQuizAccuracy !== undefined && context.recentQuizAccuracy < 60) ||
      (stats.completedQuizzesCount >= 2 && avgQuizScore < 60);
    const hasHighQuizAccuracy = (context?.recentQuizAccuracy !== undefined && context.recentQuizAccuracy >= 85) ||
      (stats.completedQuizzesCount >= 3 && avgQuizScore >= 85);
    const unresolvedMistakesCount = mistakes.filter((m) => !m.resolved).length + (context?.hasRecentErrors ? 2 : 0);
    const isHardTopic = context?.topicDifficulty === 'hard';
    const isEasyTopic = context?.topicDifficulty === 'easy';

    // 1. Długość odpowiedzi
    let resolvedLength: ResponseLengthValue = 'balanced';
    const isAutoLength = prefs.responseLengthMode === 'automatic' || prefs.responseLength === 'auto';
    if (isAutoLength) {
      if (hasUrgentGoal || isChild || (hasHighQuizAccuracy && isEasyTopic)) {
        resolvedLength = 'concise';
      } else if (isHigherEdu || isHardTopic) {
        resolvedLength = 'comprehensive';
      } else {
        resolvedLength = 'balanced';
      }
    } else {
      resolvedLength = prefs.responseLengthValue || (this.mapProfileToResponseLength(prefs.responseLength) as ResponseLengthValue) || 'balanced';
    }

    // 2. Głębokość analizy
    let resolvedDetail: DetailLevelValue = 'detailed';
    const isAutoDetail = prefs.detailLevelMode === 'automatic' || prefs.analysisDepthMode === 'automatic' || prefs.detailLevel === 'auto';
    if (isAutoDetail) {
      if (isChild) {
        resolvedDetail = 'basic';
      } else if (isHigherEdu || hasMastery || hasHighQuizAccuracy || isHardTopic) {
        resolvedDetail = 'deep';
      } else {
        resolvedDetail = 'detailed';
      }
    } else {
      resolvedDetail = prefs.detailLevelValue || (this.mapProfileToDetailLevel(prefs.detailLevel) as DetailLevelValue) || 'detailed';
    }

    // 3. Liczba przykładów
    let resolvedExamples: ExamplesCountValue = 'moderate';
    const isAutoExamples = prefs.examplesCountMode === 'automatic' || prefs.exampleCountMode === 'automatic' || prefs.examplesCount === 'auto';
    if (isAutoExamples) {
      if (hasConfusion || hasLowQuizAccuracy || unresolvedMistakesCount > 2 || isHardTopic) {
        resolvedExamples = 'abundant';
      } else if (hasMastery || hasUrgentGoal || (hasHighQuizAccuracy && isEasyTopic)) {
        resolvedExamples = 'minimal';
      } else {
        resolvedExamples = 'moderate';
      }
    } else {
      resolvedExamples = prefs.examplesCountValue || (this.mapProfileToExamplesCount(prefs.examplesCount) as ExamplesCountValue) || 'moderate';
    }

    // 4. Tempo nauki
    let resolvedPace: LearningPaceValue = 'standard';
    const isAutoPace = prefs.learningPaceMode === 'automatic' || prefs.learningPace === 'auto';
    if (isAutoPace) {
      if (hasUrgentGoal || hasHighQuizAccuracy || isEasyTopic) {
        resolvedPace = 'intensive';
      } else if (hasConfusion || hasLowQuizAccuracy || isHardTopic) {
        resolvedPace = 'calm';
      } else {
        resolvedPace = 'standard';
      }
    } else {
      resolvedPace = prefs.learningPaceValue || (this.mapProfileToLearningPace(prefs.learningPace) as LearningPaceValue) || 'standard';
    }

    return {
      responseLength: resolvedLength,
      detailLevel: resolvedDetail,
      examplesCount: resolvedExamples,
      learningPace: resolvedPace
    };
  }

  // --- MAPERY MIĘDZY SYSTEMEM PREFERENCJI A PROFILEM ---
  public mapProfileToResponseLength(val?: string): ResponseLengthPreference {
    if (val === 'concise' || val === 'short') return 'concise';
    if (val === 'comprehensive' || val === 'long') return 'comprehensive';
    if (val === 'balanced' || val === 'medium') return 'balanced';
    return 'auto';
  }

  public mapResponseLengthToProfile(val: ResponseLengthPreference): 'concise' | 'balanced' | 'comprehensive' | 'auto' {
    if (val === 'short' || val === 'concise') return 'concise';
    if (val === 'long' || val === 'comprehensive') return 'comprehensive';
    if (val === 'auto') return 'auto';
    return 'balanced';
  }

  public mapProfileToDetailLevel(val?: string): DetailLevelPreference {
    if (val === 'basic' || val === 'high_level') return 'basic';
    if (val === 'deep' || val === 'very_detailed' || val === 'deep_technical') return 'deep';
    if (val === 'detailed' || val === 'balanced') return 'detailed';
    return 'auto';
  }

  public mapDetailLevelToProfile(val: DetailLevelPreference): 'basic' | 'detailed' | 'deep' | 'auto' {
    if (val === 'basic' || val === 'high_level') return 'basic';
    if (val === 'very_detailed' || val === 'deep' || val === 'deep_technical') return 'deep';
    if (val === 'auto') return 'auto';
    return 'detailed';
  }

  public mapProfileToExamplesCount(val?: string): ExamplesCountPreference {
    if (val === 'minimal' || val === 'few') return 'minimal';
    if (val === 'abundant' || val === 'many') return 'abundant';
    if (val === 'moderate') return 'moderate';
    return 'auto';
  }

  public mapExamplesCountToProfile(val: ExamplesCountPreference): 'minimal' | 'moderate' | 'abundant' | 'auto' {
    if (val === 'few' || val === 'minimal') return 'minimal';
    if (val === 'many' || val === 'abundant') return 'abundant';
    if (val === 'auto') return 'auto';
    return 'moderate';
  }

  public mapProfileToLearningPace(val?: string): LearningPacePreference {
    if (val === 'calm') return 'calm';
    if (val === 'intensive') return 'intensive';
    if (val === 'standard') return 'standard';
    return 'auto';
  }

  public mapLearningPaceToProfile(val: LearningPacePreference): 'calm' | 'standard' | 'intensive' | 'auto' {
    if (val === 'calm') return 'calm';
    if (val === 'intensive') return 'intensive';
    if (val === 'auto') return 'auto';
    return 'standard';
  }

  public getSyncablePreferences(): Record<string, any> {
    return stripDeviceLocalSettings(this.currentPreferences as any) || {};
  }

  public mergeRemotePreferences(
    remotePrefs: Record<string, any> | null | undefined,
    options?: { preferServerOnConflict?: boolean }
  ): boolean {
    if (isNonPersonalizedMode() || !remotePrefs || typeof remotePrefs !== 'object') return false;
    const mergedRaw = mergeLearningPreferences(remotePrefs, this.currentPreferences as any, {
      preferIncoming: options?.preferServerOnConflict
    });
    if (!mergedRaw) return false;
    const nextNormalized = this.normalizePreferences({
      ...DEFAULT_USER_PREFERENCES,
      ...mergedRaw,
      notifications: {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        ...(mergedRaw.notifications || {})
      }
    });
    if (JSON.stringify(nextNormalized) === JSON.stringify(this.currentPreferences)) {
      return false;
    }
    this.currentPreferences = nextNormalized;
    if (typeof window !== 'undefined' && canPersistUserData()) {
      try {
        localStorage.setItem(this.getStorageKey(), JSON.stringify(this.currentPreferences));
      } catch {}
    }
    this.notify();
    return true;
  }

  public reset() {
    this.currentPreferences = JSON.parse(JSON.stringify(DEFAULT_USER_PREFERENCES));
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(this.getStorageKey());
        localStorage.removeItem(STORAGE_PREFERENCES_KEY);
      } catch {}
    }
    this.notify();
  }
}

export const preferencesService = new PreferencesService();
