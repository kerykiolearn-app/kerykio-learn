import type { UserProfile } from '../types/index.ts';

export type SessionMode = 'personalized' | 'non_personalized';

let explicitSessionMode: SessionMode | null = null;
const modeListeners = new Set<(mode: SessionMode) => void>();
const tempResetHandlers = new Set<() => void>();

export function isProfilePersonalized(profile?: Partial<UserProfile> | null): boolean {
  if (!profile) return false;
  if (profile.isPersonalized === true) return true;
  if (profile.isPersonalized === false) return false;
  return Boolean(profile.onboardingCompleted);
}

function readPersistedProfilePersonalizationFlag(): boolean | null {
  const storage = typeof globalThis !== 'undefined' ? (globalThis as any).localStorage : null;
  if (!storage) return null;

  try {
    const skipped = storage.getItem('kerykio_learn_skipped_onboarding') === 'true';
    let key = 'kerykio_guest_profile_v4';

    const rawAcc = storage.getItem('kerykio_learn_account_v3');
    if (rawAcc) {
      const acc = JSON.parse(rawAcc);
      if (acc && !acc.isGuest && acc.id) {
        key = `kerykio_user_${acc.id}_profile_v4`;
      }
    }

    const rawProfile = storage.getItem(key);
    if (rawProfile) {
      const parsed = JSON.parse(rawProfile);
      const personalized = isProfilePersonalized(parsed);
      if (skipped && !personalized) return false;
      return personalized;
    }

    if (skipped) return false;
  } catch {
    return null;
  }

  return null;
}

export function getSessionMode(): SessionMode {
  return isNonPersonalizedMode() ? 'non_personalized' : 'personalized';
}

export function isNonPersonalizedMode(): boolean {
  if (explicitSessionMode !== null) {
    return explicitSessionMode === 'non_personalized';
  }

  const persisted = readPersistedProfilePersonalizationFlag();
  if (persisted !== null) {
    return !persisted;
  }

  // W przeglądarce przed zakończeniem personalizacji nie zapisujemy jeszcze trwałych danych konta.
  // W środowiskach testowych Node/Vitest (bez DOM i bez jawnej konfiguracji) zachowujemy domyślną zgodność wsteczną.
  if (typeof document !== 'undefined') {
    return true;
  }

  return false;
}

export function canPersistUserData(): boolean {
  return !isNonPersonalizedMode();
}

/**
 * Zwraca true wyłącznie wtedy, gdy użytkownik wybrał jawny tryb bez personalizacji
 * (lub profil ma jawne `isPersonalized === false`).
 * Używane przez synchronizację chmurową, aby nowo sparowane urządzenie mogło pobrać
 * stan istniejącego konta przed zapisaniem lokalnego `profile_v4` w `localStorage`.
 */
export function isExplicitlyNonPersonalized(): boolean {
  if (explicitSessionMode === 'non_personalized') {
    return true;
  }
  const persisted = readPersistedProfilePersonalizationFlag();
  if (persisted === false) {
    return true;
  }
  try {
    const storage = typeof globalThis !== 'undefined' ? (globalThis as any).localStorage : null;
    if (storage?.getItem('kerykio_learn_skipped_onboarding') === 'true' && persisted !== true) {
      return true;
    }
  } catch {}
  return false;
}

export function setSessionMode(mode: SessionMode | null): void {
  explicitSessionMode = mode;
  if (mode !== null) {
    modeListeners.forEach((fn) => {
      try {
        fn(mode);
      } catch {}
    });
  }
}

export function syncSessionModeFromProfile(profile?: Partial<UserProfile> | null): SessionMode {
  const mode: SessionMode = isProfilePersonalized(profile) ? 'personalized' : 'non_personalized';
  setSessionMode(mode);
  return mode;
}

export function subscribeSessionMode(listener: (mode: SessionMode) => void): () => void {
  modeListeners.add(listener);
  return () => modeListeners.delete(listener);
}

export function registerNonPersonalizedResetHandler(handler: () => void): () => void {
  tempResetHandlers.add(handler);
  return () => {
    tempResetHandlers.delete(handler);
  };
}

/**
 * Usuwa z localStorage/sessionStorage wyłącznie tymczasowe lub osierocone dane sesyjne trybu bez personalizacji,
 * nie naruszając ustawień wyglądu/dostępności, flagi pominięcia onboardingu ani rekordów zalogowanych kont.
 */
export function scrubNonPersonalizedStorage(): void {
  const storage = typeof globalThis !== 'undefined' ? (globalThis as any).localStorage : null;
  if (storage) {
    const exactGuestKeys = [
      'kerykio_guest_conversations_v4',
      'kerykio_guest_progress_v4',
      'kerykio_guest_activity_events_v3',
      'kerykio_guest_stats_events_v3',
      'kerykio_guest_memories_v3',
      'kerykio_guest_mistakes_v3',
      'kerykio_guest_goals_v4',
      'kerykio_guest_learning_plans_v1',
      'kerykio_guest_categories_v5',
      'kerykio_guest_decks_v5',
      'kerykio_guest_quizzes_v5',
      'kerykio_guest_help_history_v2',
      'kerykio_guest_support_history_v2',
      'kerykio_guest_tutor_session_v5',
      'kerykio_guest_preferences_v4',
      'kerykio_guest_notifications_v3',
      'kerykio_guest_learning_events_outbox_v1',
      'kerykio_guest_memory_outbox_v1',
      'kerykio_guest_difficulty_v2',
      'kerykio_learn_conversations_v3',
      'kerykio_learn_activity_events_v2',
      'kerykio_learn_stats_events_v2',
      'kerykio_learn_memories_v2',
      'kerykio_learn_mistakes_v2',
      'kerykio_learn_goals_v2',
      'kerykio_learn_learning_plans_v1',
      'kerykio_learn_categories_v4',
      'kerykio_learn_decks_v4',
      'kerykio_learn_quizzes_v4',
      'kerykio_active_tutor_session_v4'
    ];

    for (const k of exactGuestKeys) {
      try {
        storage.removeItem(k);
      } catch {}
    }

    try {
      const dynamicKeysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key) continue;
        if (
          /^kerykio_guest_.*_(feedback_v1|notebook|saved)/.test(key) ||
          /^kerykio_help_notebook_guest/.test(key)
        ) {
          dynamicKeysToRemove.push(key);
        }
      }
      for (const dk of dynamicKeysToRemove) {
        storage.removeItem(dk);
      }
    } catch {}
  }

  const sessStorage = typeof globalThis !== 'undefined' ? (globalThis as any).sessionStorage : null;
  if (sessStorage) {
    const tempSessionKeys = [
      'kerykio_visited_learning_sections',
      'kerykio_focused_mistake',
      'kerykio_pending_chat_prompt',
      'kerykio_guest_sent_alerts_v3'
    ];
    for (const sk of tempSessionKeys) {
      try {
        sessStorage.removeItem(sk);
      } catch {}
    }
  }
}

export function resetNonPersonalizedSessionData(): void {
  tempResetHandlers.forEach((handler) => {
    try {
      handler();
    } catch {}
  });
  scrubNonPersonalizedStorage();
}
