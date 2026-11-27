import test from 'node:test';
import assert from 'node:assert/strict';

// Set up mock window & localStorage for Node test runner
const mockStorage: Record<string, string> = {};
(globalThis as any).window = {
  addEventListener: () => {},
  removeEventListener: () => {},
  navigator: { onLine: true }
};
(globalThis as any).localStorage = {
  get length() { return Object.keys(mockStorage).length; },
  key: (i: number) => Object.keys(mockStorage)[i] ?? null,
  getItem: (k: string) => mockStorage[k] ?? null,
  setItem: (k: string, v: string) => { mockStorage[k] = String(v); },
  removeItem: (k: string) => { delete mockStorage[k]; },
  clear: () => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
  }
};

const { preferencesService } = await import('../src/services/preferencesService.ts');
const { authService } = await import('../src/services/authService.ts');
const { profileService } = await import('../src/services/profileService.ts');
const { statisticsService } = await import('../src/services/statisticsService.ts');
const { goalService } = await import('../src/services/goalService.ts');
const { activityService } = await import('../src/services/activityService.ts');
const { memoryService } = await import('../src/services/memoryService.ts');
const { tutorService } = await import('../src/services/tutorService.ts');
const { ecosystemService } = await import('../src/services/ecosystemService.ts');

test('Bug 8 Fix: Personalization parameters decoupling', () => {
  preferencesService.reset();
  const initial = preferencesService.getPreferences();

  assert.equal(initial.responseLength, 'auto');
  assert.equal(initial.detailLevel, 'auto');
  assert.equal(initial.examplesCount, 'auto');
  assert.equal(initial.learningPace, 'auto');

  // Updating only detailLevel must NEVER touch responseLength or examplesCount
  preferencesService.updatePreferences({ detailLevel: 'deep' });
  const updated1 = preferencesService.getPreferences();

  assert.equal(updated1.detailLevel, 'deep');
  assert.equal(updated1.responseLength, 'auto', 'responseLength must not be overwritten or set to default/undefined');
  assert.equal(updated1.examplesCount, 'auto', 'examplesCount must not be overwritten');
  assert.equal(updated1.learningPace, 'auto', 'learningPace must not be overwritten');

  // Updating responseLength to concise must preserve detailLevel
  preferencesService.updatePreferences({ responseLength: 'concise' });
  const updated2 = preferencesService.getPreferences();

  assert.equal(updated2.responseLength, 'concise');
  assert.equal(updated2.detailLevel, 'deep', 'detailLevel must remain deep');
  assert.equal(updated2.examplesCount, 'auto');
  assert.equal(updated2.learningPace, 'auto');
});

test('User isolation: Storage keys scope by user account vs guest', () => {
  // Guest state
  assert.equal(profileService.getStorageKey(), 'kerykio_guest_profile_v4');
  assert.equal(statisticsService.getStorageKey(), 'kerykio_guest_stats_events_v3');
  assert.equal(goalService.getStorageKey(), 'kerykio_guest_goals_v4');
  assert.equal(activityService.getStorageKey(), 'kerykio_guest_activities_v4');
  assert.equal(memoryService.getStorageKey('memories'), 'kerykio_guest_memories_v3');
  assert.equal(tutorService.getStorageKey(), 'kerykio_guest_tutor_session_v5');
  assert.equal(ecosystemService.getStorageKey('decks'), 'kerykio_guest_decks_v5');

  // Simulate authenticated account in localStorage
  const testAccount = {
    id: 'user-xyz-987',
    isGuest: false,
    name: 'Jan Kowalski',
    createdAt: new Date().toISOString()
  };
  localStorage.setItem('kerykio_learn_account_v3', JSON.stringify(testAccount));

  // Scoped keys should reflect the authenticated user ID
  assert.equal(profileService.getStorageKey(), 'kerykio_user_user-xyz-987_profile_v4');
  // Also verify reloadForUser handles specific user IDs
  assert.ok(typeof statisticsService.reloadForUser === 'function');
  assert.ok(typeof goalService.reloadForUser === 'function');
  assert.ok(typeof activityService.reloadForUser === 'function');
  assert.ok(typeof tutorService.reloadForUser === 'function');
  assert.ok(typeof ecosystemService.reloadForUser === 'function');
});

test('AuthService reset handlers wipe in-memory state on logout', async () => {
  let customResetCalled = false;
  authService.registerResetHandler(() => {
    customResetCalled = true;
  });

  await authService.logout();

  assert.equal(customResetCalled, true, 'Reset handlers must be called on logout');
  const account = authService.getCurrentAccount();
  assert.ok(account?.isGuest, 'After logout, account must be a fresh guest');
  assert.equal(authService.isAuthenticated(), false);
});

test('True Automatic Mode: Mode vs Value separation and independent parameter updates', () => {
  preferencesService.reset();

  // 1. Domyślny stan to tryb automatyczny
  const initial = preferencesService.getPreferences();
  assert.equal(initial.responseLengthMode, 'automatic');
  assert.equal(initial.detailLevelMode, 'automatic');
  assert.equal(initial.examplesCountMode, 'automatic');
  assert.equal(initial.learningPaceMode, 'automatic');

  // 2. Ręczna zmiana jednego parametru nie wpływa na pozostałe
  preferencesService.updatePreferences({
    responseLengthMode: 'manual',
    responseLength: 'comprehensive',
    responseLengthValue: 'comprehensive'
  });

  const step1 = preferencesService.getPreferences();
  assert.equal(step1.responseLengthMode, 'manual');
  assert.equal(step1.responseLength, 'comprehensive');
  assert.equal(step1.detailLevelMode, 'automatic', 'detailLevelMode must remain automatic');
  assert.equal(step1.examplesCountMode, 'automatic', 'examplesCountMode must remain automatic');
  assert.equal(step1.learningPaceMode, 'automatic', 'learningPaceMode must remain automatic');

  // 3. Przełączenie z powrotem na automatyczny zachowuje zapamiętaną wartość ręczną
  preferencesService.updatePreferences({
    responseLengthMode: 'automatic'
  });

  const step2 = preferencesService.getPreferences();
  assert.equal(step2.responseLengthMode, 'automatic');
  assert.equal(step2.responseLengthValue, 'comprehensive', 'Previous manual value must be preserved');

  // 4. Każdy z 4 parametrów jest w 100% niezależny
  preferencesService.updatePreferences({
    detailLevelMode: 'manual',
    detailLevel: 'deep',
    learningPaceMode: 'manual',
    learningPace: 'intensive'
  });

  const step3 = preferencesService.getPreferences();
  assert.equal(step3.responseLengthMode, 'automatic');
  assert.equal(step3.detailLevelMode, 'manual');
  assert.equal(step3.detailLevel, 'deep');
  assert.equal(step3.learningPaceMode, 'manual');
  assert.equal(step3.learningPace, 'intensive');
  assert.equal(step3.examplesCountMode, 'automatic');
});

test('Dynamic Adaptation: Automatycznie nie oznacza na sztywno "średnie"', () => {
  preferencesService.reset();

  // Trudny temat lub niska skuteczność -> dynamiczne dopasowanie do głębszej analizy i spokojnego tempa
  const hardContext = preferencesService.resolveAdaptivePreferences({
    recentQuizAccuracy: 25,
    topicDifficulty: 'hard',
    hasRecentErrors: true
  });

  assert.equal(hardContext.detailLevel, 'deep');
  assert.equal(hardContext.examplesCount, 'abundant');
  assert.equal(hardContext.learningPace, 'calm');

  // Szybkie powtórki / wysoka skuteczność -> zwięzłe odpowiedzi i intensywne tempo
  const fastContext = preferencesService.resolveAdaptivePreferences({
    recentQuizAccuracy: 95,
    topicDifficulty: 'easy',
    hasRecentErrors: false,
    sessionDurationMinutes: 5
  });

  assert.equal(fastContext.responseLength, 'concise');
  assert.equal(fastContext.learningPace, 'intensive');
});

test('Cookie clearing isolation: Usunięcie cookies unieważnia stare konto i przywraca czystego Gościa', async () => {
  // Symulacja środowiska z obsługą cookies w przeglądarce
  (globalThis as any).document = {
    cookie: '' // brak ciasteczka kerykio_token (np. wyczyszczone przez użytkownika w devtools)
  };

  // Umieść stare dane w localStorage
  localStorage.setItem('kerykio_learn_account_v3', JSON.stringify({
    id: 'stale-user-999',
    name: 'Stary Użytkownik',
    isGuest: false
  }));
  localStorage.setItem('kerykio_learn_auth_token_v3', 'stale-token-xyz');

  // Wywołaj inicjalizację z authService
  (authService as any).init();

  const current = authService.getCurrentAccount();
  assert.equal(current.isGuest, true, 'Konto musi zostać zresetowane do Gościa po wyczyszczeniu ciasteczek');
  assert.notEqual(current.id, 'stale-user-999', 'ID nie może być starym ID użytkownika');
  assert.equal(authService.getToken(), null, 'Token musi zostać usunięty');
  assert.equal(localStorage.getItem('kerykio_learn_auth_token_v3'), null, 'Token w storage musi zostać usunięty');
  assert.equal(localStorage.getItem('kerykio_learn_account_v3'), null, 'Konto w storage musi zostać wyczyszczone');
});

test('Account deletion: deleteAccount wipes user tokens, triggers reset handlers and restores Guest', async () => {
  let resetTriggered = false;
  authService.registerResetHandler(() => {
    resetTriggered = true;
  });

  // Ustawienie zalogowanego stanu
  localStorage.setItem('kerykio_learn_auth_token_v3', 'test-token-to-delete');
  localStorage.setItem('kerykio_learn_account_v3', JSON.stringify({
    id: 'user-to-delete-123',
    name: 'Użytkownik Testowy',
    isGuest: false
  }));
  localStorage.setItem('kerykio_user_user-to-delete-123_profile_v4', JSON.stringify({
    preferredName: 'Użytkownik Testowy'
  }));

  // Global fetch mock dla DELETE /api/auth/account
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async (url: string, opts: any) => {
    if (url === '/api/auth/account' && opts?.method === 'DELETE') {
      return {
        ok: true,
        json: async () => ({ success: true, message: 'Usunięto' })
      };
    }
    return { ok: true, json: async () => ({}) };
  };

  try {
    await authService.deleteAccount();

    assert.equal(resetTriggered, true, 'deleteAccount must trigger reset handlers');
    assert.equal(authService.getToken(), null, 'deleteAccount must clear session token');
    const acc = authService.getCurrentAccount();
    assert.equal(acc.isGuest, true, 'deleteAccount must restore guest account');
    assert.notEqual(acc.id, 'user-to-delete-123', 'Guest id must not match deleted user id');
    assert.equal(localStorage.getItem('kerykio_learn_auth_token_v3'), null, 'Token key in localStorage must be cleared');
    assert.equal(localStorage.getItem('kerykio_user_user-to-delete-123_profile_v4'), null, 'User scoped profile in localStorage must be purged');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

