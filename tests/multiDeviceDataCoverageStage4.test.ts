import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import { AccountSyncBroker } from '../src/server/accountSyncBroker.ts';
import { mergeUserCloudSyncPayload } from '../src/utils/statisticsRange.ts';
import {
  mergeAccountProfiles,
  mergeAccountProgress,
  mergeConversations,
  mergeFlashcardDecks,
  mergeLearningPreferences,
  mergeQuizzes,
  mergeTutorSession,
  stripDeviceLocalSettings
} from '../src/utils/accountSyncMerge.ts';
import { generateUniqueStudentId } from '../src/utils/userIdentity.ts';

function createTempServerEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage4-'));
  const authDir = path.join(root, 'auth');
  const usersDir = path.join(root, 'users');
  const identityStore = new AccountIdentityStore({ authDir, usersDir });
  const broker = new AccountSyncBroker();
  const accountStore = new CanonicalAccountStore({
    identityStore,
    onAccountCommit: (event) => broker.publishAccountChange(event)
  });
  return { root, identityStore, accountStore, broker };
}

function installBrowserTestShims() {
  const store = new Map<string, string>();
  const localStorageShim = {
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    }
  };

  const windowListeners = new Map<string, Set<Function>>();
  const windowShim = {
    location: { origin: 'http://localhost:5173', hostname: 'localhost' },
    addEventListener(type: string, fn: Function) {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: Function) {
      windowListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev: any) {
      for (const fn of Array.from(windowListeners.get(ev?.type) || [])) {
        fn(ev);
      }
      return true;
    }
  };

  const documentListeners = new Map<string, Set<Function>>();
  const documentShim = {
    cookie: '',
    visibilityState: 'visible',
    addEventListener(type: string, fn: Function) {
      if (!documentListeners.has(type)) documentListeners.set(type, new Set());
      documentListeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: Function) {
      documentListeners.get(type)?.delete(fn);
    }
  };

  const navigatorState = { onLine: true };

  class MockEventSource {
    public static instances: MockEventSource[] = [];
    public readyState = 1;
    public closed = false;
    private listeners = new Map<string, Set<Function>>();
    public onerror: ((ev?: any) => void) | null = null;
    public onopen: ((ev?: any) => void) | null = null;

    public url: string;
    public init?: { withCredentials?: boolean };

    constructor(url: string, init?: { withCredentials?: boolean }) {
      this.url = url;
      this.init = init;
      MockEventSource.instances.push(this);
    }

    public addEventListener(type: string, fn: Function) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)!.add(fn);
    }

    public removeEventListener(type: string, fn: Function) {
      this.listeners.get(type)?.delete(fn);
    }

    public close() {
      this.readyState = 2;
      this.closed = true;
    }
  }

  Object.defineProperty(globalThis, 'localStorage', { value: localStorageShim, configurable: true });
  Object.defineProperty(globalThis, 'window', { value: windowShim, configurable: true });
  Object.defineProperty(globalThis, 'document', { value: documentShim, configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: navigatorState, configurable: true });
  Object.defineProperty(globalThis, 'EventSource', { value: MockEventSource, configurable: true });

  return { store, windowShim, MockEventSource };
}

test('Stage 4 Backend & Merge — Complete account data coverage & device-local appearance isolation', async (t) => {
  await t.test('CanonicalAccountStore stores & preserves all Stage 4 collections without touching device-local settings', () => {
    const { root, identityStore, accountStore } = createTempServerEnv();
    try {
      const uid = generateUniqueStudentId();
      const created = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        userId: uid,
        preferredName: 'Zofia',
        deviceId: 'dev_desktop_stage4'
      });
      assert.equal(created.success, true);
      const accountId = created.user!.id;

      const patchPayload = mergeUserCloudSyncPayload(
        accountId,
        {},
        {
          profile: {
            preferredName: 'Zofia',
            educationLevel: 'Liceum',
            subjects: ['Biologia', 'Chemia'],
            interests: ['Genetyka'],
            isPersonalized: true,
            onboardingCompleted: true,
            updatedAt: '2026-11-15T10:00:00.000Z'
          },
          conversations: [
            {
              id: 'conv-1',
              title: 'Powtórka z genetyki',
              messages: [{ id: 'm1', sender: 'user', text: 'Wyjaśnij replikację DNA', timestamp: '2026-11-15T10:01:00.000Z' }],
              createdAt: '2026-11-15T10:01:00.000Z',
              updatedAt: '2026-11-15T10:01:30.000Z'
            }
          ],
          flashcardCategories: [{ id: 'cat-bio', name: 'Biologia', topics: ['Genetyka'] }],
          flashcards: [{ id: 'deck-dna', title: 'DNA i RNA', cards: [{ id: 'c1', front: 'ATP', back: 'Nośnik energii', reps: 2 }] }],
          quizzes: [{ id: 'quiz-gen', title: 'Quiz genetyka', subject: 'Biologia', status: 'completed', score: 90 }],
          goals: [{ id: 'goal-matura', title: 'Matura z biologii 90%', subject: 'Biologia', progressPercent: 45 }],
          progress: { xp: 420, level: 5, streakDays: 6, lastActiveDate: '2026-11-15', completedSessions: 9 },
          mistakes: [{ id: 'err-1', subject: 'Chemia', topic: 'Mol', description: 'Błędne przeliczenie stężenia' }],
          memories: [{ id: 'mem-1', content: 'Preferuje przykłady wizualne', category: 'preference', updatedAt: 1700000000000 }],
          memorySettings: { enabled: true, autoExtract: true },
          learningPreferences: {
            preferredExplanationStyle: 'step_by_step',
            learningPriorityMode: 'weak_spots',
            // Pola lokalne urządzenia — muszą zostać wycięte
            theme: 'light',
            contrast: 'high',
            fontSize: 'large',
            reducedMotion: true,
            deletedMotion: true,
            screenReaderAnnouncements: true,
            backendUrl: 'https://malicious.invalid'
          },
          customSubjects: ['Biotechnologia medyczna'],
          difficulty: { 'Biologia::Genetyka': { masteryScore: 78, consecutiveCorrect: 3 } },
          tutorSession: { sessionId: 'tut-1', subject: 'Biologia', topic: 'Mitoza', messages: [{ id: 'tm1', text: 'Start' }] },
          helpHistory: [{ id: 'help-1', title: 'Rozwiązywanie zadań z genetyki' }],
          supportRecords: [{ diagnosticId: 'diag-1', title: 'Reset połączenia mikrofonu', resolved: true }],
          notifications: [{ id: 'notif-1', title: 'Świetna passa!', read: false }],
          learningPlans: [{ id: 'plan-1', title: 'Plan 14 dni' }]
        }
      );

      assert.equal((patchPayload.learningPreferences as any)?.theme, undefined);
      assert.equal((patchPayload.learningPreferences as any)?.contrast, undefined);
      assert.equal((patchPayload.learningPreferences as any)?.fontSize, undefined);
      assert.equal((patchPayload.learningPreferences as any)?.backendUrl, undefined);
      assert.equal(patchPayload.learningPreferences?.preferredExplanationStyle, 'step_by_step');

      const committed = accountStore.patchAccountData(accountId, patchPayload as any, {
        deviceId: 'dev_desktop_stage4',
        touchedCollections: Object.keys(patchPayload)
      });
      assert.equal(committed.revision, 1);

      // Późniejszy częściowy zapis z telefonu (np. nowa fiszka) nie może nadpisać ani usunąć innych kolekcji
      const partialCommit = accountStore.patchAccountData(
        accountId,
        {
          flashcards: [
            { id: 'deck-dna', title: 'DNA i RNA', cards: [{ id: 'c1', front: 'ATP', back: 'Nośnik energii', reps: 2 }] },
            { id: 'deck-phone', title: 'Fiszki z telefonu', cards: [{ id: 'c2', front: 'mRNA', back: 'Matryca' }] }
          ]
        } as any,
        {
          deviceId: 'dev_phone_stage4',
          touchedCollections: ['flashcards']
        }
      );
      assert.equal(partialCommit.revision, 2);

      const loaded = accountStore.loadAccountData(accountId)!;
      assert.equal(loaded.flashcards.length, 2);
      assert.equal((loaded.flashcardCategories || []).length, 1);
      assert.equal(loaded.quizzes.length, 1);
      assert.equal((loaded.goals || []).length, 1);
      assert.equal(loaded.conversations.length, 1);
      assert.equal((loaded.mistakes || []).length, 1);
      assert.equal((loaded.memories || []).length, 1);
      assert.deepEqual(loaded.customSubjects, ['Biotechnologia medyczna']);
      assert.equal((loaded.difficulty as any)['Biologia::Genetyka'].masteryScore, 78);
      assert.equal((loaded.tutorSession as any).sessionId, 'tut-1');
      assert.equal(loaded.helpHistory.length, 1);
      assert.equal(loaded.supportRecords.length, 1);
      assert.equal((loaded.notifications || []).length, 1);
      assert.equal(loaded.progress.xp, 420);
      assert.equal((loaded.learningPreferences as any)?.theme, undefined);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await t.test('Deterministic collection mergers combine multi-device edits without losing items or leaking theme', () => {
    const convs = mergeConversations(
      [{ id: 'c1', messages: [{ id: 'm2', text: 'Odpowiedź z telefonu', timestamp: '2026-11-15T10:02:00Z' }], updatedAt: '2026-11-15T10:02:00Z' }],
      [{ id: 'c1', messages: [{ id: 'm1', text: 'Pytanie z PC', timestamp: '2026-11-15T10:01:00Z' }], updatedAt: '2026-11-15T10:01:00Z' }]
    );
    assert.equal(convs.length, 1);
    assert.equal(convs[0].messages.length, 2);

    const decks = mergeFlashcardDecks(
      [{ id: 'd1', cards: [{ id: 'k1', front: 'A', back: 'B', reps: 4, lastReviewed: '2026-11-15T10:05:00Z' }, { id: 'k2', front: 'C', back: 'D', reps: 1 }] }],
      [{ id: 'd1', cards: [{ id: 'k1', front: 'A', back: 'B', reps: 1, lastReviewed: '2026-11-15T10:00:00Z' }] }]
    );
    assert.equal(decks[0].cards.length, 2);
    assert.equal(decks[0].cards.find((c: any) => c.id === 'k1').reps, 4);

    const quizzes = mergeQuizzes(
      [{ id: 'q1', status: 'in_progress', answers: { a: 0 }, updatedAt: '2026-11-15T10:05:00Z' }],
      [{ id: 'q1', status: 'completed', score: 100, completedAt: '2026-11-15T10:04:00Z' }]
    );
    assert.equal(quizzes[0].status, 'completed');
    assert.equal(quizzes[0].score, 100);

    const progress = mergeAccountProgress(
      { xp: 320, level: 4, streakDays: 3, lastActiveDate: '2026-11-15', completedSessions: 5 },
      { xp: 280, level: 3, streakDays: 5, lastActiveDate: '2026-11-14', completedSessions: 7 }
    );
    assert.equal(progress?.xp, 320);
    assert.equal(progress?.streakDays, 5);
    assert.equal(progress?.completedSessions, 7);

    const profile = mergeAccountProfiles(
      { preferredName: 'Ala', uniqueStudentId: '', subjects: ['Fizyka'], updatedAt: '2026-11-15T10:05:00Z' },
      { preferredName: 'Ala', uniqueStudentId: 'KL-STABLE-001', subjects: ['Matematyka'], updatedAt: '2026-11-15T10:00:00Z' }
    );
    assert.equal(profile?.uniqueStudentId, 'KL-STABLE-001');
    assert.deepEqual(profile?.subjects, ['Matematyka', 'Fizyka']);

    const tutor = mergeTutorSession(
      { sessionId: 's1', messages: [{ id: 't2', text: '2', timestamp: 2000 }], startTime: 1000 },
      { sessionId: 's1', messages: [{ id: 't1', text: '1', timestamp: 1000 }], startTime: 1000 }
    );
    assert.equal(tutor?.messages.length, 2);

    assert.equal(stripDeviceLocalSettings({ theme: 'dark', contrast: 'high', aiPace: 'fast' })?.theme, undefined);
    assert.equal(stripDeviceLocalSettings({ theme: 'dark', aiPace: 'fast' })?.aiPace, 'fast');
    const prefs = mergeLearningPreferences(
      { preferredExplanationStyle: 'socratic', theme: 'light', fontSize: 'huge' },
      { preferredExplanationStyle: 'simple', tone: 'concise' }
    );
    assert.equal(prefs?.preferredExplanationStyle, 'socratic');
    assert.equal(prefs?.tone, 'concise');
    assert.equal((prefs as any)?.theme, undefined);
    assert.equal((prefs as any)?.fontSize, undefined);
  });
});

test('Stage 4 Client Adapters — Shared sync covers all domain modules, migrates local data & isolates theme', async () => {
  installBrowserTestShims();

  let serverRevision = 1;
  let serverState: Record<string, any> = {
    accountId: 'usr_stage4_client',
    uniqueStudentId: 'KL-UID-STG4-0001',
    profile: {
      preferredName: 'Oliwia',
      educationLevel: 'Studia',
      isPersonalized: true,
      onboardingCompleted: true,
      updatedAt: '2026-11-15T10:00:00.000Z'
    },
    flashcardCategories: [],
    flashcards: [],
    quizzes: [],
    goals: [],
    mistakes: [],
    memories: [],
    memorySettings: { enabled: true },
    learningPreferences: { preferredExplanationStyle: 'step_by_step' },
    customSubjects: [],
    difficulty: {},
    tutorSession: null,
    helpHistory: [],
    supportRecords: [],
    notifications: [],
    learningPlans: [],
    activity: [],
    statisticsEvents: []
  };

  const postedPayloads: Array<Record<string, any>> = [];

  (globalThis as any).fetch = async (input: string, init?: RequestInit) => {
    const url = String(input);
    const method = String(init?.method || 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;

    if (url.startsWith('/api/auth/activate-uid')) {
      return new Response(
        JSON.stringify({
          success: true,
          isNewAccount: false,
          token: 'tok_stage4_test',
          deviceId: 'dev_stage4_pc',
          user: {
            id: 'usr_stage4_client',
            uniqueStudentId: 'KL-UID-STG4-0001',
            deviceId: 'dev_stage4_pc',
            name: 'Oliwia'
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('/api/user/sync') && method === 'GET') {
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            ...serverState,
            revision: serverRevision,
            updatedAt: new Date().toISOString()
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('/api/user/sync') && method === 'POST') {
      serverRevision += 1;
      postedPayloads.push(body || {});
      serverState = mergeUserCloudSyncPayload('usr_stage4_client', serverState, body || {});
      return new Response(
        JSON.stringify({
          success: true,
          revision: serverRevision,
          updatedAt: new Date().toISOString(),
          data: {
            ...serverState,
            revision: serverRevision
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('/api/profile') && method === 'POST') {
      const savedProf = {
        ...(body?.profile || {}),
        updatedAt: new Date().toISOString()
      };
      return new Response(JSON.stringify({ success: true, profile: savedProf }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    return new Response(JSON.stringify({ success: true }), { status: 200 });
  };

  const { authService } = await import('../src/services/authService.ts');
  const { userCloudSyncService } = await import('../src/services/userCloudSyncService.ts');
  const { ensureAccountSyncAdaptersRegistered } = await import('../src/services/accountSyncAdapters.ts');
  const { ecosystemService } = await import('../src/services/ecosystemService.ts');
  const { goalService } = await import('../src/services/goalService.ts');
  const { memoryService } = await import('../src/services/memoryService.ts');
  const { subjectService } = await import('../src/services/subjectService.ts');
  const { preferencesService } = await import('../src/services/preferencesService.ts');
  const { backgroundTaskService } = await import('../src/services/backgroundTaskService.ts');
  const { notificationService } = await import('../src/services/notificationService.ts');
  const { difficultyService } = await import('../src/services/difficultyService.ts');
  const { tutorService } = await import('../src/services/tutorService.ts');
  const { profileService } = await import('../src/services/profileService.ts');
  const { setSessionMode } = await import('../src/services/modeIsolation.ts');

  setSessionMode('personalized');
  const activated = await authService.activateUserIdSession({ userId: 'KL-UID-STG4-0001' });
  assert.equal(activated.success, true);

  // Zasymuluj istniejące dane lokalne sprzed pierwszej synchronizacji z chmurą (migracja bez utraty danych)
  subjectService.addCustomSubject('Neurobiologia');

  const cleanupAdapters = ensureAccountSyncAdaptersRegistered();
  userCloudSyncService.init();

  try {
    // 1. Początkowa hydracja wykrywa pustą kolekcję `customSubjects` po stronie serwera i migruje dane lokalne w górę
    await userCloudSyncService.hydrateFromBackend('usr_stage4_client', { force: true });
    await new Promise((r) => setTimeout(r, 40));
    await userCloudSyncService.flushSync({ keepalive: true });
    assert.ok(serverState.customSubjects.includes('Neurobiologia'), 'Local customSubjects should migrate cleanly to empty backend');

    // 2. Edycje w wielu modułach trafiają automatycznie przez wspólny `userCloudSyncService`
    const deck = ecosystemService.createDeck({
      title: 'Synapsy',
      categoryName: 'Biologia',
      topicName: 'Układ nerwowy',
      cards: [{ front: 'Akson', back: 'Wypustka przewodząca impuls' }]
    });
    const quiz = ecosystemService.createQuiz({
      title: 'Układ nerwowy — quiz',
      subject: 'Biologia',
      topic: 'Układ nerwowy',
      questions: [{ id: 'q1', question: 'Czym jest mielina?', options: ['Osłonką', 'Enzymem'], correctIndex: 0, explanation: '' }]
    });
    const goal = goalService.createGoal({
      title: 'Opanować układ nerwowy',
      subject: 'Biologia',
      topics: ['Układ nerwowy']
    });
    const mistake = memoryService.recordMistake(
      'Biologia',
      'Synapsy',
      'Pomylenie neuroprzekaźnika',
      'Acetylocholina przekazuje impuls',
      'quiz'
    );
    const profSave = await profileService.saveProfile({ ...profileService.getProfile(), preferredName: 'Oliwia Nowak' });
    assert.equal(profSave.success, true);

    await userCloudSyncService.flushSync({ keepalive: true });

    assert.ok(serverState.flashcards.some((d: any) => d.id === deck.id), 'Flashcard deck synced to canonical server state');
    assert.ok(serverState.quizzes.some((q: any) => q.id === quiz.id), 'Quiz synced to canonical server state');
    assert.ok(serverState.goals.some((g: any) => g.id === goal.id), 'Goal synced to canonical server state');
    assert.ok(serverState.mistakes.some((m: any) => m.id === mistake.id), 'Mistake synced to canonical server state');
    assert.equal(serverState.profile.preferredName, 'Oliwia Nowak');

    // 3. Zmiany z innego urządzenia (serwer rev++) automatycznie aktualizują wszystkie serwisy bez nawigacji
    serverRevision += 1;
    serverState = {
      ...serverState,
      memories: [{ id: 'mem-remote-1', content: 'Uczy się najlepiej wieczorem', category: 'habit', createdAt: Date.now(), updatedAt: Date.now() }],
      helpHistory: [
        {
          id: 'help-remote-1',
          assistanceId: 'asst-remote-1',
          timestamp: new Date().toISOString(),
          query: 'Pomoc z kinematyki',
          category: 'Fizyka',
          completed: true,
          guide: {
            id: 'help-remote-1',
            assistanceId: 'asst-remote-1',
            title: 'Pomoc z kinematyki',
            subject: 'Fizyka',
            topic: 'Ruch',
            steps: [],
            createdAt: new Date().toISOString()
          }
        }
      ],
      supportRecords: [
        {
          id: 'diag-remote-1',
          diagnosticId: 'diag-remote-1',
          timestamp: new Date().toISOString(),
          diagnosis: {
            id: 'diag-remote-1',
            title: 'Kalibracja audio',
            query: 'Kalibracja audio',
            resolved: true,
            createdAt: new Date().toISOString()
          }
        }
      ],
      notifications: [{ id: 'notif-remote-1', title: 'Nowy cel osiągnięty', message: 'Brawo!', timestamp: new Date().toISOString(), read: false, type: 'achievement' }],
      customSubjects: ['Neurobiologia', 'Astrofizyka'],
      difficulty: { 'Fizyka::Kinematyka': { subject: 'Fizyka', topic: 'Kinematyka', level: 'hard', masteryScore: 84, updatedAt: new Date().toISOString() } },
      tutorSession: {
        sessionId: 'tut-remote-1',
        subject: 'Fizyka',
        topic: 'Kinematyka',
        difficulty: 'intermediate',
        isActive: false,
        isPaused: true,
        startTime: Date.now(),
        pausedAt: Date.now(),
        messages: [{ id: 'tm-r1', sender: 'tutor', text: 'Powrót na drugim urządzeniu', timestamp: Date.now() }]
      },
      learningPreferences: {
        preferredExplanationStyle: 'socratic',
        theme: 'light' // Próba przemycenia motywu z chmury nie może przejść
      }
    };

    const prevPostCount = postedPayloads.length;
    await userCloudSyncService.hydrateFromBackend('usr_stage4_client', { force: true });

    assert.ok(memoryService.getAllMemoriesForSync().some((m) => m.id === 'mem-remote-1'));
    assert.ok(backgroundTaskService.getHelpHistory().some((h) => h.id === 'help-remote-1'));
    assert.ok(backgroundTaskService.getSupportHistory().some((s) => s.diagnosticId === 'diag-remote-1'));
    assert.ok(notificationService.getInAppNotifications().some((n) => n.id === 'notif-remote-1'));
    assert.ok(subjectService.getCustomSubjects().includes('Astrofizyka'));
    assert.equal((difficultyService.getRecordsMap() as any)['Fizyka::Kinematyka']?.masteryScore, 84);
    assert.equal(tutorService.getSession()?.sessionId, 'tut-remote-1');
    assert.equal((preferencesService.getSyncablePreferences() as any).preferredExplanationStyle, 'socratic');
    assert.equal((preferencesService.getSyncablePreferences() as any).theme, undefined);

    // Pobieranie zdalnych zmian NIE może oznaczać kolekcji jako dirty ani wywoływać pętli odsyłania
    await new Promise((r) => setTimeout(r, 80));
    const statusAfterPull = userCloudSyncService.getStatus();
    assert.equal(statusAfterPull.pendingCount, 0, 'applyRemote must not re-dirty any adapter collection');
    assert.deepEqual(statusAfterPull.pendingCollections, []);
    assert.equal(postedPayloads.length, prevPostCount, 'applyRemote must not trigger a sync loop back to server');

    // 4. Tryb bez personalizacji pozostaje całkowicie odizolowany
    setSessionMode('non_personalized');
    const postCountBeforeNonPersonalized = postedPayloads.length;
    userCloudSyncService.markDirty('flashcards');
    await userCloudSyncService.flushSync({ keepalive: true });
    assert.equal(postedPayloads.length, postCountBeforeNonPersonalized, 'Non-personalized mode must not send cloud updates');
  } finally {
    userCloudSyncService.destroy();
    cleanupAdapters();
  }
});
