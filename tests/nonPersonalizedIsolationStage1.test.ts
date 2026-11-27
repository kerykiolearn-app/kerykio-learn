import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function createMockStorage() {
  const store: Record<string, string> = {};
  return {
    store,
    get length() {
      return Object.keys(store).length;
    },
    key: (i: number) => Object.keys(store)[i] ?? null,
    getItem: (k: string) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = String(v);
    },
    removeItem: (k: string) => {
      delete store[k];
    },
    clear: () => {
      Object.keys(store).forEach((k) => delete store[k]);
    }
  };
}

function setupBrowserMocks() {
  const local = createMockStorage();
  const session = createMockStorage();
  (globalThis as any).localStorage = local;
  (globalThis as any).sessionStorage = session;
  (globalThis as any).document = { cookie: '' };
  (globalThis as any).window = {
    localStorage: local,
    sessionStorage: session,
    addEventListener: () => {},
    removeEventListener: () => {},
    navigator: { onLine: true }
  };
  return { local, session };
}

test('Stage 1: Strict Session Isolation in Non-Personalized Mode', async (t) => {
  const { local, session } = setupBrowserMocks();

  const {
    setSessionMode,
    isNonPersonalizedMode,
    canPersistUserData,
    resetNonPersonalizedSessionData,
    scrubNonPersonalizedStorage
  } = await import('../src/services/modeIsolation.ts');
  const { activityService } = await import('../src/services/activityService.ts');
  const { statisticsService } = await import('../src/services/statisticsService.ts');
  const { studyTimerService } = await import('../src/services/studyTimerService.ts');
  const { memoryService } = await import('../src/services/memoryService.ts');
  const { learningPlanService } = await import('../src/services/learningPlanService.ts');
  const { goalService } = await import('../src/services/goalService.ts');
  const { ecosystemService } = await import('../src/services/ecosystemService.ts');
  const { backgroundTaskService } = await import('../src/services/backgroundTaskService.ts');
  const { tutorService } = await import('../src/services/tutorService.ts');
  const { preferencesService } = await import('../src/services/preferencesService.ts');
  const { notificationService } = await import('../src/services/notificationService.ts');
  const { profileService, DEFAULT_USER_PROFILE } = await import('../src/services/profileService.ts');

  await t.test('1. Non-Personalized Mode blocks persistent writes across all core services', async () => {
    local.clear();
    session.clear();
    local.setItem('kerykio_learn_skipped_onboarding', 'true');
    setSessionMode('non_personalized');

    assert.equal(isNonPersonalizedMode(), true);
    assert.equal(canPersistUserData(), false);

    // Próby zapisu w trybie bez personalizacji
    activityService.recordActivity({ type: 'chat', subject: 'Matematyka', topic: 'Całki', durationSeconds: 120 });
    statisticsService.recordEvent({ type: 'quiz', subject: 'Fizyka', score: 90, durationSeconds: 95 });
    studyTimerService.startSession({
      source: 'chat',
      module: 'chat',
      activityType: 'chat',
      subject: 'Matematyka',
      nowMs: Date.now()
    });
    studyTimerService.stopSession();

    memoryService.addMemory('Lubię krótkie przykłady', 'manual', 'styl');
    memoryService.recordMistake('Matematyka', 'Pochodne', 'Pominięty minus', 'Korekta');
    goalService.createGoal({ title: 'Opanować trygonometrię', targetDate: '2026-12-31' });
    learningPlanService.savePlan({
      id: 'temp_plan_1',
      title: 'Tymczasowy plan',
      subject: 'Biologia',
      educationLevel: 'Liceum',
      steps: [{ id: 's1', title: 'Komórka', completed: false }],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    } as any);
    ecosystemService.createCategory('Tymczasowa kategoria');
    ecosystemService.createDeck({
      title: 'Tymczasowa talia',
      categoryName: 'Ogólne',
      cards: [{ front: 'Pytanie', back: 'Odpowiedź' }]
    });
    backgroundTaskService.addHelpHistory({
      id: 'help_temp_1',
      assistanceId: 'asst_temp_1',
      title: 'Tymczasowa pomoc',
      query: 'Jak rozwiązać równanie?',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      steps: [],
      cards: [],
      completed: false
    } as any);
    backgroundTaskService.addSupportHistory({
      id: 'sup_temp_1',
      diagnosticId: 'diag_temp_1',
      shortTitle: 'Błąd tymczasowy',
      query: 'Nie działa mikrofon',
      createdAt: new Date().toISOString(),
      status: 'open',
      hypotheses: []
    } as any);
    tutorService.addMessage('user', 'Cześć Maya');
    tutorService.archiveSessionToHistory();
    preferencesService.updatePreferences({ responseLengthMode: 'manual', responseLengthValue: 'concise' });
    notificationService.notify({ title: 'Test', body: 'Tymczasowe', type: 'daily_reminder' });
    notificationService.checkDailyReminder({ enabled: true, dailyStudyReminder: true, reminderTime: '00:00' } as any, 0);
    await profileService.saveProfile({
      ...DEFAULT_USER_PROFILE,
      preferredName: 'Tymczasowy Gość',
      schoolField: 'Informatyka',
      isPersonalized: false,
      onboardingCompleted: false
    });

    // ZERO kluczy persystencji aktywności/historii/statystyk/pamięci/celów/planów/fiszek w localStorage i sessionStorage
    const persistedKeys = Object.keys(local.store);
    const forbiddenPrefixes = [
      'kerykio_guest_conversations',
      'kerykio_guest_progress',
      'kerykio_guest_activity_events',
      'kerykio_guest_stats_events',
      'kerykio_guest_memories',
      'kerykio_guest_mistakes',
      'kerykio_guest_goals',
      'kerykio_guest_learning_plans',
      'kerykio_guest_categories',
      'kerykio_guest_decks',
      'kerykio_guest_quizzes',
      'kerykio_guest_tutor',
      'kerykio_help_history',
      'kerykio_support_history',
      'kerykio_guest_profile',
      'kerykio_user_preferences',
      'kerykio_notifications'
    ];
    for (const prefix of forbiddenPrefixes) {
      assert.equal(
        persistedKeys.some((k) => k.startsWith(prefix)),
        false,
        `Forbidden persistent key written in Non-Personalized Mode: ${prefix}`
      );
    }
    assert.equal(Object.keys(session.store).length, 0, 'sessionStorage must remain completely empty');
    assert.equal(activityService.getEvents().length, 0);
    assert.equal(statisticsService.getEvents().length, 0);
    assert.equal(memoryService.getMemories().length, 0);
    assert.equal(goalService.getGoals().length, 0);
    assert.equal(backgroundTaskService.getHelpHistory().length, 0);
    assert.equal(backgroundTaskService.getSupportHistory().length, 0);
  });

  await t.test('2. Clean transition to Personalized Mode leaves zero temp contamination and restores normal persistence', async () => {
    // Wyzwolenie resetu jak przy przejściu z trybu bez personalizacji do tworzenia profilu w OnboardingModal
    resetNonPersonalizedSessionData();
    local.removeItem('kerykio_learn_skipped_onboarding');
    setSessionMode('personalized');
    assert.equal(isNonPersonalizedMode(), false);

    // Symulacja osieroconego wpisu tymczasowego i czyszczenia scrubNonPersonalizedStorage
    local.setItem('kerykio_guest_conversations_v4', '[{"id":"leak"}]');
    local.setItem('kerykio_ui_theme_v1', '"dark"');
    scrubNonPersonalizedStorage();
    assert.equal(local.getItem('kerykio_guest_conversations_v4'), null);
    assert.equal(local.getItem('kerykio_ui_theme_v1'), '"dark"');

    // Przeładuj serwisy dla czystego konta spersonalizowanego — ZERO danych tymczasowych przed zapisem
    activityService.reloadForUser();
    statisticsService.reloadForUser();
    memoryService.reset();
    learningPlanService.reset();

    assert.equal(activityService.getEvents().length, 0);
    assert.equal(statisticsService.getEvents().length, 0);
    assert.equal(memoryService.getMemories().length, 0);

    // Oficjalny zapis profilu spersonalizowanego nadaje uniqueStudentId i przywraca normalną persystencję
    const saveRes = await profileService.saveProfile({
      ...DEFAULT_USER_PROFILE,
      preferredName: 'Jan Kowalski',
      schoolField: 'Matematyczno-fizyczny',
      interests: ['Fizyka'],
      onboardingCompleted: true,
      isPersonalized: true
    });
    assert.equal(saveRes.success, true);
    assert.ok(saveRes.data?.uniqueStudentId && saveRes.data.uniqueStudentId.length > 0);
    assert.equal(isNonPersonalizedMode(), false);

    // W trybie spersonalizowanym statystyki i cele działają normalnie i zapisują się trwale
    const ev = statisticsService.recordEvent({ type: 'quiz', subject: 'Fizyka', score: 100, durationSeconds: 60 });
    assert.ok(ev && ev.id);
    assert.equal(statisticsService.getEvents().length, 1);
    assert.ok(Object.keys(local.store).some((k) => k.startsWith('kerykio_guest_stats_events')));
  });

  await t.test('3. Source contracts verify Chat AI RAM-only isolation, transient AI headers & server non-persistence', () => {
    const root = process.cwd();
    const appSrc = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
    const aiSrc = fs.readFileSync(path.join(root, 'src', 'services', 'aiService.ts'), 'utf8');
    const learningSrc = fs.readFileSync(path.join(root, 'src', 'components', 'learning', 'LearningView.tsx'), 'utf8');
    const onboardingSrc = fs.readFileSync(path.join(root, 'src', 'components', 'profile', 'OnboardingModal.tsx'), 'utf8');
    const vitePluginSrc = fs.readFileSync(path.join(root, 'viteKerykioPlugin.ts'), 'utf8');
    const serverPySrc = fs.readFileSync(path.join(root, 'backend', 'server.py'), 'utf8');

    // Chat AI in-memory state + brak historii / licznika dla trybu bez personalizacji
    assert.ok(appSrc.includes('ephemeralConversation'), 'App must isolate temporary chat in ephemeralConversation');
    assert.ok(appSrc.includes('isPersonalizedSession ? conversations : []'), 'Sidebar/History must receive [] conversations when unpersonalized');

    // LearningView blokuje sessionStorage w trybie bez personalizacji
    assert.ok(learningSrc.includes('isNonPersonalizedMode()'), 'LearningView must guard sessionStorage writes with isNonPersonalizedMode()');

    // OnboardingModal resetuje sesję przed przejściem do personalizacji
    assert.ok(onboardingSrc.includes('resetNonPersonalizedSessionData()'), 'OnboardingModal must wipe temporary state before starting personalization');

    // aiService wysyła nagłówek X-Kerykio-Transient i ukrywa userProfile
    assert.ok(aiSrc.includes("'X-Kerykio-Transient'"), 'aiService must attach X-Kerykio-Transient header in non-personalized mode');

    // viteKerykioPlugin & server.py respektują tryb transient
    assert.ok(vitePluginSrc.includes('isTransientHeader'), 'viteKerykioPlugin must enforce transient isolation');
    assert.ok(serverPySrc.includes('transient: Optional[bool] = False'), 'server.py must accept transient flag');
    assert.ok(serverPySrc.includes('if req.transient else'), 'server.py must strip userProfile in transient mode');
  });
});
