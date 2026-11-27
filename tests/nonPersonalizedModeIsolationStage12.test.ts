import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';

// Isolate dynamic kerykioApiPlugin() DATA_DIR to a temporary directory before importing viteKerykioPlugin.ts
const origCwd = process.cwd();
const isolatedPluginRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage12-nonpers-'));
process.chdir(isolatedPluginRoot);
const { kerykioApiPlugin } = await import('../viteKerykioPlugin.ts');
process.chdir(origCwd);

after(() => {
  try {
    fs.rmSync(isolatedPluginRoot, { recursive: true, force: true });
  } catch {}
});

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

function createPluginHarness() {
  const plugin = kerykioApiPlugin() as any;
  let middlewareFn: ((req: any, res: any, next: () => void) => void) | null = null;
  plugin.configureServer({
    middlewares: {
      use(fn: any) {
        middlewareFn = fn;
      }
    }
  });

  const invoke = (params: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: any;
  }) =>
    new Promise<{ statusCode: number; headers: Record<string, any>; raw: string; json: any }>((resolve) => {
      const normalizedHeaders: Record<string, any> = { host: 'localhost:5173' };
      for (const [k, v] of Object.entries(params.headers || {})) {
        normalizedHeaders[k.toLowerCase()] = v;
      }
      const req: any = new EventEmitter();
      req.method = params.method;
      req.url = params.url;
      req.headers = normalizedHeaders;
      req.socket = { remoteAddress: '127.0.0.1' };

      const rawBody =
        params.body === undefined
          ? ''
          : typeof params.body === 'string'
          ? params.body
          : JSON.stringify(params.body);

      const resHeaders: Record<string, any> = {};
      let rawOut = '';

      const res: any = {
        statusCode: 200,
        headersSent: false,
        writableEnded: false,
        setHeader(k: string, v: any) {
          resHeaders[String(k).toLowerCase()] = v;
        },
        getHeader(k: string) {
          return resHeaders[String(k).toLowerCase()];
        },
        writeHead(code: number, hdrs?: Record<string, any>) {
          res.statusCode = code;
          res.headersSent = true;
          if (hdrs) {
            for (const [k, v] of Object.entries(hdrs)) {
              resHeaders[String(k).toLowerCase()] = v;
            }
          }
        },
        write(chunk: any) {
          rawOut += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
          return true;
        },
        end(chunk?: any) {
          if (res.writableEnded) return;
          if (chunk !== undefined) {
            rawOut += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
          }
          res.writableEnded = true;
          let parsed: any = null;
          try {
            parsed = rawOut ? JSON.parse(rawOut) : null;
          } catch {}
          resolve({ statusCode: res.statusCode, headers: resHeaders, raw: rawOut, json: parsed });
        }
      };

      middlewareFn!(req, res, () => {
        resolve({ statusCode: 404, headers: resHeaders, raw: '', json: null });
      });

      setImmediate(() => {
        if (rawBody) {
          req.emit('data', Buffer.from(rawBody, 'utf8'));
        }
        req.emit('end');
      });
    });

  return { invoke };
}

describe('STAGE 12 — Non-Personalized Mode Isolation & Zero Persistent Contamination', () => {
  it('12.1 Prevents non-personalized activity (via X-Kerykio-Transient: 1 or body.transient: true) from contaminating any of the 7 persistent account categories', async () => {
    const { invoke } = createPluginHarness();

    // 1. Register & personalize User A with baseline state across all 7 categories
    const regA = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'user_a_stage12', name: 'Zofia', password: 'Password1234!' }
    });
    assert.equal(regA.statusCode, 200);
    const hdrA = { authorization: `Bearer ${regA.json.token}` };

    await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdrA,
      body: {
        preferredName: 'Zofia',
        age: 16,
        ageGroup: 'teen',
        educationLevel: 'high_school',
        mainSubject: 'Fizyka',
        subjects: ['Fizyka', 'Matematyka'],
        isPersonalized: true,
        onboardingCompleted: true,
        responseLength: 'short'
      }
    });

    await invoke({
      method: 'POST',
      url: '/api/preferences',
      headers: hdrA,
      body: {
        preferences: {
          responseLength: 'concise',
          responseLengthMode: 'manual',
          responseLengthValue: 'concise',
          detailLevel: 'detailed',
          detailLevelMode: 'manual',
          detailLevelValue: 'detailed'
        }
      }
    });

    const memBaseline = await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: hdrA,
      body: {
        category: 'preference',
        content: 'Uczę się fizyki do olimpiady z mechaniki klasycznej.',
        source: 'user_specified'
      }
    });
    assert.equal(memBaseline.statusCode, 200);
    const baselineMemId = memBaseline.json.item.id;

    await invoke({
      method: 'POST',
      url: '/api/conversations/upsert',
      headers: hdrA,
      body: {
        conversationId: 'conv-baseline-zofia',
        type: 'chat',
        title: 'Zasady dynamiki Newtona',
        detectedSubject: 'Fizyka',
        userMessage: { id: 'm1', role: 'user', content: 'Wyjaśnij drugą zasadę dynamiki.' },
        assistantMessage: { id: 'm2', role: 'assistant', content: 'Siła wypadkowa F = m * a.' }
      }
    });

    await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: hdrA,
      body: {
        events: [
          {
            eventId: 'evt-baseline-quiz-1',
            type: 'quiz_completed',
            quizId: 'quiz-baseline-1',
            title: 'Quiz z dynamiki',
            subject: 'Fizyka',
            topic: 'Dynamika',
            difficulty: 'medium',
            scorePercent: 90,
            correctCount: 9,
            totalQuestions: 10,
            durationSeconds: 180
          },
          {
            eventId: 'evt-baseline-fc-1',
            type: 'flashcard_reviewed',
            deckId: 'deck-baseline-1',
            deckTitle: 'Wzory z mechaniki',
            cardId: 'card-baseline-1',
            front: 'Wzór na pęd',
            back: 'p = m * v',
            subject: 'Fizyka',
            topic: 'Mechanika',
            mastered: true,
            durationSeconds: 45
          }
        ]
      }
    });

    // Capture full canonical snapshot before non-personalized activity
    const beforeSync = await invoke({
      method: 'GET',
      url: '/api/user/sync?full=1',
      headers: hdrA
    });
    assert.equal(beforeSync.statusCode, 200);
    const baselineRevision = beforeSync.json.revision;
    const baselineDataSnapshot = JSON.stringify({
      profile: beforeSync.json.data.profile,
      learningPreferences: beforeSync.json.data.learningPreferences,
      memories: beforeSync.json.data.memories,
      conversations: beforeSync.json.data.conversations,
      quizzes: beforeSync.json.data.quizzes,
      flashcards: beforeSync.json.data.flashcards,
      subjectProficiency: beforeSync.json.data.subjectProficiency,
      languageProficiency: beforeSync.json.data.languageProficiency,
      statistics: beforeSync.json.data.statistics,
      mistakes: beforeSync.json.data.mistakes
    });

    // 2. Attempt every persistence / sync / mutation operation while in Non-Personalized Mode
    //    both via header (`X-Kerykio-Transient: 1`) and via body (`transient: true`)
    const transientHeader = { ...hdrA, 'x-kerykio-transient': '1' };

    // (a) Persistent user memories
    const memAddHeader = await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: transientHeader,
      body: { content: 'Tymczasowy sekret z sesji bez personalizacji' }
    });
    assert.equal(memAddHeader.statusCode, 403);

    const memAddBody = await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: hdrA,
      body: { transient: true, content: 'Tymczasowy sekret przez body.transient' }
    });
    assert.equal(memAddBody.statusCode, 403);

    const memEditBody = await invoke({
      method: 'PUT',
      url: `/api/memory/${baselineMemId}`,
      headers: hdrA,
      body: { transient: true, content: 'Nadpisana pamięć Zofii' }
    });
    assert.equal(memEditBody.statusCode, 403);

    const memDeleteHeader = await invoke({
      method: 'DELETE',
      url: `/api/memory/${baselineMemId}`,
      headers: transientHeader
    });
    assert.equal(memDeleteHeader.statusCode, 403);

    const memClearHeader = await invoke({
      method: 'POST',
      url: '/api/memory/clear',
      headers: transientHeader
    });
    assert.equal(memClearHeader.statusCode, 403);

    const memEvalBody = await invoke({
      method: 'POST',
      url: '/api/memory/candidates/evaluate',
      headers: hdrA,
      body: { transient: true, text: 'Zapamiętaj, że lubię biologię molekularną' }
    });
    assert.equal(memEvalBody.statusCode, 403);

    const memToggleBody = await invoke({
      method: 'POST',
      url: '/api/memory/toggle',
      headers: hdrA,
      body: { transient: true, enabled: false }
    });
    assert.equal(memToggleBody.statusCode, 403);

    // (b) Learning progress, quiz history, flashcard mastery, and user statistics
    const actEventsHeader = await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: transientHeader,
      body: {
        events: [
          {
            eventId: 'evt-temp-contaminate-1',
            type: 'quiz_completed',
            quizId: 'quiz-temp-999',
            subject: 'Biologia',
            topic: 'Genetyka',
            scorePercent: 10,
            correctCount: 1,
            totalQuestions: 10
          }
        ]
      }
    });
    assert.equal(actEventsHeader.statusCode, 403);

    const learnEventsBody = await invoke({
      method: 'POST',
      url: '/api/learning/events',
      headers: hdrA,
      body: {
        transient: true,
        events: [
          {
            eventId: 'evt-temp-contaminate-2',
            type: 'flashcard_reviewed',
            deckId: 'deck-temp-999',
            cardId: 'card-temp-999',
            front: 'Tymczasowa fiszka',
            back: 'Odpowiedź',
            subject: 'Chemia',
            mastered: false
          }
        ]
      }
    });
    assert.equal(learnEventsBody.statusCode, 403);

    // (c) Saved conversations
    const convUpsertHeader = await invoke({
      method: 'POST',
      url: '/api/conversations/upsert',
      headers: transientHeader,
      body: {
        conversationId: 'conv-temp-leak',
        type: 'chat',
        title: 'Tymczasowa rozmowa',
        userMessage: { id: 'tm1', role: 'user', content: 'Pytanie tymczasowe' },
        assistantMessage: { id: 'tm2', role: 'assistant', content: 'Odpowiedź tymczasowa' }
      }
    });
    assert.equal(convUpsertHeader.statusCode, 403);

    const convUpsertBody = await invoke({
      method: 'POST',
      url: '/api/conversations/upsert',
      headers: hdrA,
      body: {
        transient: true,
        conversationId: 'conv-temp-leak-2',
        type: 'tutor',
        title: 'Tymczasowa sesja tutora'
      }
    });
    assert.equal(convUpsertBody.statusCode, 403);

    const convRenameBody = await invoke({
      method: 'POST',
      url: '/api/conversations/rename',
      headers: hdrA,
      body: {
        transient: true,
        conversationId: 'conv-baseline-zofia',
        newTitle: 'Zmieniony tytuł z trybu bez personalizacji'
      }
    });
    assert.equal(convRenameBody.statusCode, 403);

    const convDeleteHeader = await invoke({
      method: 'DELETE',
      url: '/api/conversations/conv-baseline-zofia',
      headers: transientHeader
    });
    assert.equal(convDeleteHeader.statusCode, 403);

    // (d) User personalization & profile
    const profPostHeader = await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: transientHeader,
      body: { preferredName: 'Anonim', mainSubject: 'Geografia' }
    });
    assert.equal(profPostHeader.statusCode, 403);

    const profPostBody = await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdrA,
      body: { transient: true, preferredName: 'Anonim', mainSubject: 'Geografia' }
    });
    assert.equal(profPostBody.statusCode, 403);

    const prefPostHeader = await invoke({
      method: 'POST',
      url: '/api/preferences',
      headers: transientHeader,
      body: { preferences: { responseLength: 'comprehensive' } }
    });
    assert.equal(prefPostHeader.statusCode, 403);

    const prefPostBody = await invoke({
      method: 'POST',
      url: '/api/preferences',
      headers: hdrA,
      body: { transient: true, preferences: { responseLength: 'comprehensive' } }
    });
    assert.equal(prefPostBody.statusCode, 403);

    // (e) Cloud sync & voice session finalization in transient mode
    const syncGetHeader = await invoke({
      method: 'GET',
      url: '/api/user/sync?full=1',
      headers: transientHeader
    });
    assert.equal(syncGetHeader.statusCode, 403);

    const syncPostBody = await invoke({
      method: 'POST',
      url: '/api/user/sync',
      headers: hdrA,
      body: {
        transient: true,
        quizzes: [{ id: 'quiz-injected', title: 'Wstrzyknięty quiz' }],
        flashcards: [{ id: 'deck-injected', title: 'Wstrzyknięta talia' }]
      }
    });
    assert.equal(syncPostBody.statusCode, 403);

    const mayaInitTransient = await invoke({
      method: 'POST',
      url: '/api/tutor/maya/session',
      headers: transientHeader,
      body: {
        transient: true,
        agentMode: 'STANDARD_MAYA',
        subject: 'Historia',
        topic: 'Starożytny Rzym'
      }
    });
    assert.equal(mayaInitTransient.statusCode, 200);
    // Verify transient voice session does NOT leak User A's name ("Zofia") or memories ("olimpiady z mechaniki")
    assert.equal(
      String(mayaInitTransient.json.systemPrompt || '').includes('Zofia'),
      false,
      'Transient voice session must not include authenticated user name'
    );
    assert.equal(
      String(mayaInitTransient.json.systemPrompt || '').includes('olimpiady z mechaniki'),
      false,
      'Transient voice session must not include authenticated user memories'
    );

    const mayaFinalizeTransient = await invoke({
      method: 'POST',
      url: '/api/tutor/maya/session/finalize',
      headers: hdrA,
      body: {
        transient: true,
        sessionId: 'tutor-transient-sess-1',
        subject: 'Historia',
        topic: 'Starożytny Rzym',
        durationSeconds: 300,
        transcript: [
          { role: 'user', content: 'Opowiedz o Juliuszu Cezarze i zapamiętaj że kocham historię.' },
          { role: 'assistant', content: 'Juliusz Cezar był rzymskim dyktatorem.' }
        ]
      }
    });
    assert.equal(mayaFinalizeTransient.statusCode, 403);
    assert.equal(mayaFinalizeTransient.json.success, false);

    // 3. Re-fetch User A's canonical snapshot and assert ZERO contamination across all 7 categories
    const afterSync = await invoke({
      method: 'GET',
      url: '/api/user/sync?full=1',
      headers: hdrA
    });
    assert.equal(afterSync.statusCode, 200);
    assert.equal(
      afterSync.json.revision,
      baselineRevision,
      'Canonical account revision must not increment during Non-Personalized Mode activity'
    );

    const afterDataSnapshot = JSON.stringify({
      profile: afterSync.json.data.profile,
      learningPreferences: afterSync.json.data.learningPreferences,
      memories: afterSync.json.data.memories,
      conversations: afterSync.json.data.conversations,
      quizzes: afterSync.json.data.quizzes,
      flashcards: afterSync.json.data.flashcards,
      subjectProficiency: afterSync.json.data.subjectProficiency,
      languageProficiency: afterSync.json.data.languageProficiency,
      statistics: afterSync.json.data.statistics,
      mistakes: afterSync.json.data.mistakes
    });
    assert.equal(
      afterDataSnapshot,
      baselineDataSnapshot,
      'All 7 persistent categories of User A must remain 100% identical after Non-Personalized Mode session'
    );
  });

  it('12.2 Isolates frontend services in Non-Personalized Mode without overwriting user-scoped localStorage, and restores Personalized Mode cleanly', async () => {
    const { local } = setupBrowserMocks();
    const {
      setSessionMode,
      isNonPersonalizedMode,
      canPersistUserData,
      resetNonPersonalizedSessionData
    } = await import('../src/services/modeIsolation.ts');
    const { preferencesService } = await import('../src/services/preferencesService.ts');
    const { memoryService } = await import('../src/services/memoryService.ts');
    const { ecosystemService } = await import('../src/services/ecosystemService.ts');
    const { statisticsService } = await import('../src/services/statisticsService.ts');
    const { profileService } = await import('../src/services/profileService.ts');

    const { authService } = await import('../src/services/authService.ts');
    // Simulate a logged-in user's persistent localStorage state before entering Non-Personalized Mode
    const userId = 'usr_stage12_local';
    (authService as any).currentAccount = {
      id: userId,
      uniqueStudentId: 'KL-ST12-LOC1',
      name: 'Kamil',
      isGuest: false
    };
    local.setItem(
      'kerykio_learn_account_v3',
      JSON.stringify({ id: userId, uniqueStudentId: 'KL-ST12-LOC1', name: 'Kamil', isGuest: false })
    );
    const savedUserProfileJson = JSON.stringify({
      id: userId,
      uniqueStudentId: 'KL-ST12-LOC1',
      preferredName: 'Kamil',
      mainSubject: 'Matematyka',
      responseLength: 'concise',
      responseLengthMode: 'manual',
      responseLengthValue: 'concise',
      isPersonalized: true,
      onboardingCompleted: true
    });
    const savedUserPrefsJson = JSON.stringify({
      responseLength: 'concise',
      responseLengthMode: 'manual',
      responseLengthValue: 'concise'
    });
    const savedUserMemoriesJson = JSON.stringify([
      {
        id: 'mem-kamil-1',
        category: 'goal',
        content: 'Przygotowuję się do matury rozszerzonej z matematyki.',
        createdAt: new Date().toISOString(),
        source: 'user_specified',
        importance: 'high'
      }
    ]);
    const savedUserQuizzesJson = JSON.stringify([
      {
        id: 'quiz-kamil-1',
        title: 'Wielomiany',
        subject: 'Matematyka',
        topic: 'Algebra',
        status: 'completed',
        score: 95,
        questions: []
      }
    ]);
    const savedUserDecksJson = JSON.stringify([
      {
        id: 'deck-kamil-1',
        title: 'Wzory skróconego mnożenia',
        categoryId: 'Matematyka',
        cards: [{ id: 'c1', front: '(a+b)^2', back: 'a^2 + 2ab + b^2', status: 'mastered' }]
      }
    ]);
    const savedUserStatsJson = JSON.stringify([
      {
        id: 'ev-kamil-1',
        type: 'quiz',
        subject: 'Matematyka',
        durationMinutes: 10,
        durationSeconds: 600,
        score: 95,
        timestamp: new Date().toISOString()
      }
    ]);

    local.setItem(`kerykio_user_${userId}_profile_v4`, savedUserProfileJson);
    local.setItem(`kerykio_user_${userId}_preferences_v4`, savedUserPrefsJson);
    local.setItem(`kerykio_user_${userId}_memories_v3`, savedUserMemoriesJson);
    local.setItem(`kerykio_user_${userId}_quizzes_v5`, savedUserQuizzesJson);
    local.setItem(`kerykio_user_${userId}_decks_v5`, savedUserDecksJson);
    local.setItem(`kerykio_user_${userId}_stats_events_v3`, savedUserStatsJson);

    // Switch to Non-Personalized Mode
    setSessionMode('non_personalized');
    assert.equal(isNonPersonalizedMode(), true);
    assert.equal(canPersistUserData(), false);

    // Perform mutations in Non-Personalized Mode across preferences, memory, quizzes, flashcards, stats
    await preferencesService.updatePreferences({
      responseLength: 'comprehensive',
      detailLevel: 'deep'
    });
    await memoryService.addMemory('preference', 'Tymczasowa notatka z trybu bez personalizacji');
    const reportRes = await ecosystemService.reportLearningEvent({
      type: 'quiz_completed',
      quizId: 'temp-q-1',
      subject: 'Historia',
      scorePercent: 20
    });
    assert.equal(reportRes.queued, false);
    assert.equal(reportRes.confirmed, false);

    ecosystemService.createDeck({
      title: 'Tymczasowe fiszki',
      categoryName: 'Historia',
      topicName: 'Średniowiecze',
      cards: [{ front: 'Bitwa pod Grunwaldem', back: '1410' }]
    });
    statisticsService.recordEvent({
      type: 'chat',
      subject: 'Historia',
      durationMinutes: 5,
      durationSeconds: 300
    });

    // Assert user-scoped persistent keys in localStorage were NOT overwritten or contaminated
    assert.equal(local.getItem(`kerykio_user_${userId}_profile_v4`), savedUserProfileJson);
    assert.equal(local.getItem(`kerykio_user_${userId}_preferences_v4`), savedUserPrefsJson);
    assert.equal(local.getItem(`kerykio_user_${userId}_memories_v3`), savedUserMemoriesJson);
    assert.equal(local.getItem(`kerykio_user_${userId}_quizzes_v5`), savedUserQuizzesJson);
    assert.equal(local.getItem(`kerykio_user_${userId}_decks_v5`), savedUserDecksJson);
    assert.equal(local.getItem(`kerykio_user_${userId}_stats_events_v3`), savedUserStatsJson);
    assert.equal(local.getItem(`kerykio_user_${userId}_learning_events_outbox_v1`), null);
    assert.equal(local.getItem(`kerykio_user_${userId}_memory_outbox_v1`), null);

    // Reset temporary session data and switch back to Personalized Mode
    resetNonPersonalizedSessionData();
    setSessionMode('personalized');
    assert.equal(isNonPersonalizedMode(), false);
    assert.equal(canPersistUserData(), true);

    memoryService.reloadLocalForUser();
    ecosystemService.reloadForUser(userId);
    statisticsService.reloadForUser(userId);
    preferencesService.reloadForUser();
    profileService.reloadForUser(userId);

    assert.equal(memoryService.getMemories().length, 1);
    assert.equal(memoryService.getMemories()[0].id, 'mem-kamil-1');
    assert.equal(ecosystemService.getQuizzes().length, 1);
    assert.equal(ecosystemService.getQuizzes()[0].id, 'quiz-kamil-1');
    assert.equal(ecosystemService.getDecks().length, 1);
    assert.equal(ecosystemService.getDecks()[0].id, 'deck-kamil-1');
  });

  it('12.3 Confirms Personalized Mode remains 100% functional after returning from Non-Personalized Mode', async () => {
    const { invoke } = createPluginHarness();

    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'user_return_pers12', name: 'Marek', password: 'Password1234!' }
    });
    const hdr = { authorization: `Bearer ${reg.json.token}` };

    // First do a transient request
    const transientAttempt = await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: { ...hdr, 'x-kerykio-transient': '1' },
      body: { content: 'Tymczasowy wpis odrzucony' }
    });
    assert.equal(transientAttempt.statusCode, 403);

    // Now perform Personalized Mode operations and verify they persist and increment revision
    const profRes = await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdr,
      body: {
        preferredName: 'Marek',
        mainSubject: 'Informatyka',
        isPersonalized: true,
        onboardingCompleted: true,
        responseLength: 'detailed'
      }
    });
    assert.equal(profRes.statusCode, 200);
    assert.equal(profRes.json.profile.preferredName, 'Marek');

    const memRes = await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: hdr,
      body: {
        category: 'goal',
        content: 'Chcę opanować algorytmy grafowe w Pythonie.',
        source: 'user_specified'
      }
    });
    assert.equal(memRes.statusCode, 200);
    assert.equal(memRes.json.confirmed, true);
    assert.equal(memRes.json.persisted, true);

    const actRes = await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: hdr,
      body: {
        events: [
          {
            eventId: 'evt-marek-pers-1',
            type: 'quiz_completed',
            quizId: 'quiz-marek-1',
            title: 'Algorytmy sortowania',
            subject: 'Informatyka',
            topic: 'Algorytmy',
            scorePercent: 100,
            correctCount: 8,
            totalQuestions: 8
          }
        ]
      }
    });
    assert.equal(actRes.statusCode, 200);
    assert.equal(actRes.json.confirmed, true);
    assert.equal(actRes.json.appliedCount, 1);

    const brainCtxRes = await invoke({
      method: 'GET',
      url: '/api/personalization/context?module=chat&subject=Informatyka&query=algorytmy',
      headers: hdr
    });
    assert.equal(brainCtxRes.statusCode, 200);
    assert.equal(brainCtxRes.json.context.isPersonalized, true);
    assert.equal(brainCtxRes.json.context.communicationPreferences.preferredName, 'Marek');
    assert.equal(brainCtxRes.json.context.educationAndLearningPreferences.responseLength, 'detailed');
    assert.equal(brainCtxRes.json.context.memoryStatus.totalStoredCount, 1);
    assert.equal(brainCtxRes.json.context.learningPerformance.completedQuizzesCount, 1);
  });
});
