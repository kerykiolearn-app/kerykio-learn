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

function setupBrowserEnv() {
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

test('Stage 8 — Full End-to-End Non-Personalized Mode Isolation, Transition & Personalized Regression', async (t) => {
  const { local, session } = setupBrowserEnv();

  const modeMod = await import('../src/services/modeIsolation.ts');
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
  const { PersonalizationEngine, ProfileThematicResolver } = await import(
    '../src/services/personalizationEngine.ts'
  );

  await t.test('E2E-1: Temporary session in Non-Personalized Mode leaves zero persistent activity, history or metrics', async () => {
    local.clear();
    session.clear();
    local.setItem('kerykio_learn_skipped_onboarding', 'true');
    modeMod.setSessionMode('non_personalized');

    // Symulacja użycia wielu modułów podczas jednej tymczasowej sesji
    activityService.recordActivity({
      type: 'chat',
      subject: 'Biologia',
      topic: 'Mitoza i mejoza',
      durationSeconds: 320
    });
    statisticsService.recordEvent({
      type: 'quiz',
      subject: 'Biologia',
      score: 100,
      durationSeconds: 180
    });
    studyTimerService.startSession({
      source: 'chat',
      module: 'chat',
      activityType: 'chat',
      subject: 'Biologia',
      nowMs: Date.now()
    });
    studyTimerService.stopSession();
    memoryService.addMemory('Tylko tymczasowa notatka', 'manual', 'styl');
    memoryService.recordMistake('Biologia', 'Mitoza', 'Błędna kolejność faz', 'Poprawka');
    goalService.createGoal({ title: 'Tymczasowy cel', targetDate: '2027-01-15' });
    learningPlanService.savePlan({
      id: 'ephemeral_plan_e2e',
      title: 'Tymczasowy plan E2E',
      subject: 'Biologia',
      educationLevel: 'Liceum',
      steps: [{ id: 's1', title: 'Wstęp', completed: true }],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    } as any);
    ecosystemService.createCategory('Tymczasowe fiszki');
    ecosystemService.createDeck({
      title: 'Tymczasowa talia',
      categoryName: 'Tymczasowe fiszki',
      cards: [{ front: 'ATP', back: 'Nośnik energii' }]
    });
    tutorService.addMessage('user', 'Cześć');
    backgroundTaskService.addHelpHistory({
      id: 'ephemeral_help_e2e',
      assistanceId: 'asst_e2e',
      title: 'Jak skonfigurować Wi-Fi',
      query: 'Jak skonfigurować Wi-Fi',
      steps: [],
      cards: [],
      completed: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    } as any);
    backgroundTaskService.addSupportHistory({
      id: 'ephemeral_support_e2e',
      diagnosticId: 'diag_e2e',
      shortTitle: 'Brak dźwięku',
      query: 'Brak dźwięku',
      status: 'open',
      hypotheses: [],
      createdAt: new Date().toISOString()
    } as any);
    preferencesService.updatePreferences({ responseLengthMode: 'manual', responseLengthValue: 'concise' });
    notificationService.notify({ title: 'Test', body: 'Tymczasowe', type: 'daily_reminder' });
    notificationService.checkDailyReminder({ enabled: true, dailyStudyReminder: true, reminderTime: '00:00' } as any, 0);

    // Weryfikacja zerowego wycieku do storage oraz zerowych liczników
    const forbiddenPrefixes = [
      'kerykio_guest_conversations',
      'kerykio_guest_progress',
      'kerykio_guest_activity',
      'kerykio_guest_stats',
      'kerykio_guest_memories',
      'kerykio_guest_mistakes',
      'kerykio_guest_goals',
      'kerykio_guest_learning_plans',
      'kerykio_guest_decks',
      'kerykio_guest_quizzes',
      'kerykio_guest_tutor',
      'kerykio_help_history',
      'kerykio_support_history',
      'kerykio_learn_conversations',
      'kerykio_active_tutor_session'
    ];

    for (const k of Object.keys(local.store)) {
      for (const prefix of forbiddenPrefixes) {
        assert.ok(!k.startsWith(prefix), `Forbidden persistent key written in Non-Personalized Mode: ${k}`);
      }
    }
    assert.equal(Object.keys(session.store).length, 0, 'sessionStorage must stay completely empty');
    assert.equal(activityService.getEvents().length, 0);
    assert.equal(statisticsService.getEvents().length, 0);
    assert.equal(memoryService.getMemories().length, 0);
    assert.equal(goalService.getGoals().length, 0);
    assert.equal(learningPlanService.getPlans().length, 0);
    // Tymczasowa talia może istnieć wyłącznie w bieżącym stanie RAM i nie trafia do storage
    assert.equal(local.getItem('kerykio_guest_decks_v5'), null);
    assert.equal(backgroundTaskService.getHelpHistory().length, 0);
    assert.equal(backgroundTaskService.getSupportHistory().length, 0);
  });

  await t.test('E2E-2: Reload in Non-Personalized Mode cleanly re-initializes without restoring temporary state', () => {
    // Symulacja osieroconych kluczy sprzed ewentualnego przeładowania strony
    local.setItem('kerykio_guest_conversations_v4', JSON.stringify([{ id: 'leak', title: 'Wyciek' }]));
    session.setItem('kerykio_pending_chat_prompt', 'Tajne zapytanie');
    modeMod.setSessionMode('non_personalized');
    modeMod.resetNonPersonalizedSessionData();

    assert.equal(local.getItem('kerykio_guest_conversations_v4'), null);
    assert.equal(session.getItem('kerykio_pending_chat_prompt'), null);
    assert.equal(local.getItem('kerykio_learn_skipped_onboarding'), 'true');
  });

  await t.test('E2E-3: Transition from Non-Personalized to Personalized creates clean account with authentic User ID and zero contamination', async () => {
    modeMod.resetNonPersonalizedSessionData();
    local.removeItem('kerykio_learn_skipped_onboarding');

    const saveRes = await profileService.saveProfile({
      ...DEFAULT_USER_PROFILE,
      preferredName: 'Zofia',
      age: 18,
      schoolField: 'Biol-Chem',
      educationLevel: 'high_school',
      interests: ['biologia', 'chemia'],
      goals: ['Matura rozszerzona'],
      onboardingCompleted: true,
      isPersonalized: true
    });
    assert.equal(saveRes.success, true);
    const newProfile = saveRes.data!;
    modeMod.syncSessionModeFromProfile(newProfile);

    assert.equal(modeMod.isNonPersonalizedMode(), false);
    assert.equal(modeMod.canPersistUserData(), true);
    assert.match(newProfile.uniqueStudentId || '', /^KL-UID-/);
    assert.equal(newProfile.preferredName, 'Zofia');

    // Nowo spersonalizowane konto startuje czysto — zero danych z wcześniejszej sesji tymczasowej
    assert.equal(activityService.getEvents().length, 0);
    assert.equal(statisticsService.getEvents().length, 0);
    assert.equal(memoryService.getMemories().length, 0);
    assert.equal(goalService.getGoals().length, 0);
    assert.equal(learningPlanService.getPlans().length, 0);
    assert.equal(ecosystemService.getDecks().length, 0);
    assert.equal(backgroundTaskService.getHelpHistory().length, 0);
    assert.equal(backgroundTaskService.getSupportHistory().length, 0);

    // W trybie spersonalizowanym zapisy działają już normalnie
    activityService.recordActivity({
      type: 'chat',
      subject: 'Chemia',
      topic: 'Stechiometria',
      durationSeconds: 150
    });
    statisticsService.recordEvent({
      type: 'quiz',
      subject: 'Chemia',
      score: 88,
      durationSeconds: 120
    });
    goalService.createGoal({ title: 'Powtórzyć stechiometrię', targetDate: '2027-05-01' });

    assert.equal(activityService.getEvents().length, 1);
    assert.equal(statisticsService.getEvents().length, 1);
    assert.equal(goalService.getGoals().length, 1);
  });

  await t.test('E2E-4: PersonalizationEngine & ProfileThematicResolver strictly isolate profile traits vs Personalized Mode', () => {
    const richProfile = {
      ...DEFAULT_USER_PROFILE,
      preferredName: 'Marek',
      age: 19,
      schoolField: 'Informatyka stosowana',
      educationLevel: 'university',
      interests: ['algorytmy', 'AI'],
      customInterests: ['Robotyka'],
      goals: ['Egzamin z algorytmów'],
      isPersonalized: false,
      onboardingCompleted: false
    };

    modeMod.setSessionMode('non_personalized');
    const neutralPrompt = PersonalizationEngine.buildSystemPrompt({
      userId: 'usr_e2e',
      profile: richProfile,
      memories: [],
      goals: [],
      mistakes: [],
      mode: 'help'
    });
    assert.ok(!neutralPrompt.includes('Marek'));
    assert.ok(!neutralPrompt.includes('Informatyka stosowana'));
    assert.ok(!neutralPrompt.includes('Robotyka'));
    assert.equal(ProfileThematicResolver.deriveProfileThematicAreas(richProfile).length, 0);

    const personalizedProfile = {
      ...richProfile,
      isPersonalized: true,
      onboardingCompleted: true
    };
    modeMod.syncSessionModeFromProfile(personalizedProfile);
    const richPrompt = PersonalizationEngine.buildSystemPrompt({
      userId: 'usr_e2e',
      profile: personalizedProfile,
      memories: [],
      goals: [],
      mistakes: [],
      mode: 'help'
    });
    assert.ok(richPrompt.includes('Marek') && richPrompt.includes('Informatyka stosowana'));
    assert.ok(ProfileThematicResolver.deriveProfileThematicAreas(personalizedProfile).length > 0);
  });

  await t.test('E2E-5: App lifecycle & backend transient header guards maintain complete end-to-end separation', () => {
    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
    const pluginSrc = fs.readFileSync(path.join(process.cwd(), 'viteKerykioPlugin.ts'), 'utf8');

    assert.ok(appSrc.includes("const isPersonalizedSession = isProfilePersonalized(profile);"));
    assert.ok(appSrc.includes('const [ephemeralConversation, setEphemeralConversation]'));
    assert.ok(appSrc.includes("setSessionMode('personalized');"));
    assert.ok(appSrc.includes("setSessionMode('non_personalized');"));
    assert.ok(appSrc.includes('conversations={isPersonalizedSession ? conversations : []}'));
    assert.ok(pluginSrc.includes("const isTransientHeader = String(req.headers['x-kerykio-transient'] || '').trim() === '1';"));
    assert.ok(pluginSrc.includes('const currentUserId = isTransientHeader ? null : getUserIdFromRequest(req);'));
  });

  await t.test('E2E-6: Non-Personalized Mode always defaults to dark theme on load/reload and ignores stale guest light settings', () => {
    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
    assert.ok(appSrc.includes("theme: 'dark'") && appSrc.includes('DEFAULT_USER_SETTINGS'));
    assert.ok(
      appSrc.includes("if (!isProfilePersonalized(initialProf))") &&
        appSrc.includes("localStorage.removeItem('kerykio_guest_settings_v4')"),
      'App initializer must discard stale kerykio_guest_settings_v4 when not personalized and default to dark'
    );
    assert.ok(
      appSrc.includes('if (!isProfilePersonalized(currentProf))') &&
        appSrc.includes('setSettings(applyProfileToUserSettings({ ...DEFAULT_USER_SETTINGS }, currentProf))'),
      'Auth sync must reset settings to dark default when session is unpersonalized'
    );
    assert.ok(
      appSrc.includes('setSettings({ ...DEFAULT_USER_SETTINGS })'),
      'Skipping onboarding must reset temporary theme choice to dark default'
    );
  });
});
