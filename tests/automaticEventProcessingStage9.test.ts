import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { authService } from '../src/services/authService.ts';
import { ecosystemService } from '../src/services/ecosystemService.ts';
import { memoryService } from '../src/services/memoryService.ts';
import { goalService } from '../src/services/goalService.ts';

// Isolate dynamic kerykioApiPlugin() DATA_DIR to a temporary directory before importing viteKerykioPlugin.ts
const origCwd = process.cwd();
const isolatedPluginRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage9-events-'));
process.chdir(isolatedPluginRoot);
const { kerykioApiPlugin } = await import('../viteKerykioPlugin.ts');
process.chdir(origCwd);

after(() => {
  try {
    ecosystemService.reset();
    memoryService.reset();
    goalService.reset();
    fs.rmSync(isolatedPluginRoot, { recursive: true, force: true });
  } catch {}
});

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

function createMemoryStorageShim() {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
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
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    }
  };
}

describe('STAGE 9 — Automatic Memory and Learning Event Processing', () => {
  it('9.1 Processes all 9 Stage 9 activity types + goal_completed into persistent backend state', async () => {
    const { invoke } = createPluginHarness();

    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'ola_stage9', name: 'Ola', password: 'Password1234!' }
    });
    assert.equal(reg.statusCode, 200);
    const uid = reg.json.user.id;
    const hdr = { authorization: `Bearer ${reg.json.token}` };

    const identityStore = new AccountIdentityStore({
      authDir: path.join(isolatedPluginRoot, 'backend_data', 'auth'),
      usersDir: path.join(isolatedPluginRoot, 'backend_data', 'users')
    });
    const accountStore = new CanonicalAccountStore({ identityStore });

    // Seed initial flashcard deck & goal to verify card/goal status updates
    accountStore.mutateAccountData(uid, (acc) => ({
      ...acc,
      flashcards: [
        {
          id: 'deck-bio-1',
          title: 'Biologia komórki',
          categoryId: 'cat-bio',
          cards: [
            { id: 'card-mito', front: 'Mitochondrium', back: 'Produkcja ATP', status: 'learning', reviewCount: 0, wrongCount: 0 },
            { id: 'card-ryb', front: 'Rybosom', back: 'Synteza białek', status: 'mastered', reviewCount: 2, wrongCount: 0 }
          ],
          createdAt: '2026-11-19T10:00:00Z'
        }
      ],
      goals: [
        {
          id: 'goal-matura-bio',
          title: 'Zdać maturę z biologii na 85%',
          category: 'Egzamin / Sprawdzian',
          subject: 'Biologia',
          progressPercent: 40,
          completed: false,
          createdAt: '2026-11-19T10:00:00Z'
        }
      ]
    }));

    const batchRes = await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: hdr,
      body: {
        events: [
          // 1. User changes response preference (also strips device-local darkMode/soundEffects)
          {
            eventId: 's9-pref-1',
            type: 'preference_changed',
            preferences: {
              responseLength: 'detailed',
              explanationMethod: 'step_by_step',
              soundEffects: false,
              theme: 'light'
            }
          },
          // 2. Quiz completed
          {
            eventId: 's9-quiz-1',
            type: 'quiz_completed',
            quizId: 'quiz-alg-9',
            title: 'Quiz: Funkcja kwadratowa',
            subject: 'Matematyka',
            topic: 'Funkcja kwadratowa',
            scorePercent: 55,
            correctCount: 5,
            totalQuestions: 9,
            difficulty: 'medium',
            wrongConcepts: ['Wyróżnik delta', 'Wierzchołek paraboli']
          },
          // 3. Repeated errors detected
          {
            eventId: 's9-err-1',
            type: 'repeated_errors_detected',
            subject: 'Matematyka',
            topic: 'Funkcja kwadratowa',
            mistakeCount: 2,
            concepts: ['Wyróżnik delta'],
            mistakeDescription: 'Błędny znak w p = -b / 2a'
          },
          // 4a. Flashcard mastered
          {
            eventId: 's9-fc-master-1',
            type: 'flashcard_mastered',
            subject: 'Biologia',
            topic: 'Cytologia',
            cardId: 'card-mito'
          },
          // 4b. Flashcard forgotten
          {
            eventId: 's9-fc-forget-1',
            type: 'flashcard_forgotten',
            subject: 'Biologia',
            topic: 'Cytologia',
            cardId: 'card-ryb',
            previouslyMastered: true
          },
          // 5. Tutor session completed
          {
            eventId: 's9-tutor-1',
            type: 'tutor_session_completed',
            sessionId: 'tutor-bio-9',
            subject: 'Biologia',
            topic: 'Fotosynteza',
            demonstratedUnderstanding: true,
            messages: [
              { id: 't-u1', sender: 'user', text: 'Wyjaśnij fazę jasną fotosyntezy', timestamp: '2026-11-19T11:00:00Z' },
              { id: 't-a1', sender: 'assistant', text: 'Faza jasna zachodzi w tylakoidach i wytwarza ATP oraz NADPH.', timestamp: '2026-11-19T11:00:05Z' }
            ]
          },
          // 6. Useful stable preference detected -> candidate/memory
          {
            eventId: 's9-cand-1',
            type: 'stable_preference_detected',
            fact: 'Najlepiej przyswaja zagadnienia przez porównania z życia codziennego',
            category: 'learning_style',
            confidence: 0.72,
            requiresConfirmation: true
          },
          // 7. User explicitly requests memory -> saved immediately
          {
            eventId: 's9-mem-explicit-1',
            type: 'explicit_memory_requested',
            text: 'Zapamiętaj, że przygotowuję się do olimpiady matematycznej'
          },
          // 8. Conversation completed
          {
            eventId: 's9-conv-1',
            type: 'conversation_completed',
            conversationId: 'conv-chem-9',
            title: 'Wiązania kowalencyjne',
            subject: 'Chemia',
            topic: 'Wiązania chemiczne',
            messages: [
              { id: 'c-u1', sender: 'user', text: 'Czym różni się wiązanie kowalencyjne spolaryzowane?', timestamp: '2026-11-19T12:00:00Z' },
              { id: 'c-a1', sender: 'assistant', text: 'Wspólna para elektronowa jest przesunięta w stronę pierwiastka bardziej elektroujemnego.', timestamp: '2026-11-19T12:00:05Z' }
            ],
            rollingSummary: {
              summarizedCount: 2,
              summaryText: 'Omówiono różnicę w elektroujemności wiązań kowalencyjnych.'
            }
          },
          // 9. Language practice completed
          {
            eventId: 's9-lang-1',
            type: 'language_practice_completed',
            sessionId: 'lang-en-9',
            language: 'English',
            estimatedCefr: 'B2',
            fluencyScore: 78,
            vocabularyIntroduced: ['nevertheless', 'ubiquitous'],
            recurringMistakes: ['present perfect vs past simple']
          },
          // Bonus: Goal completed
          {
            eventId: 's9-goal-1',
            type: 'goal_completed',
            goalId: 'goal-matura-bio',
            goalTitle: 'Zdać maturę z biologii na 85%',
            subject: 'Biologia'
          }
        ]
      }
    });

    assert.equal(batchRes.statusCode, 200);
    assert.equal(batchRes.json.confirmed, true);
    assert.equal(batchRes.json.persisted, true);
    assert.equal(batchRes.json.appliedCount, 11);
    assert.equal(batchRes.json.rejectedCount, 0);
    assert.equal(batchRes.json.receipts.length, 11);
    assert.ok(batchRes.json.receipts.every((r: any) => r.status === 'applied'));

    const acc = accountStore.loadAccountData(uid);

    // Verify 1. Preference synced & device-local keys stripped
    assert.equal(acc.learningPreferences?.responseLength, 'detailed');
    assert.equal(acc.learningPreferences?.explanationMethod, 'step_by_step');
    assert.equal((acc.learningPreferences as any)?.soundEffects, undefined);
    assert.equal((acc.learningPreferences as any)?.theme, undefined);

    // Verify 2. Quiz & quiz mistake stored
    const savedQuiz = acc.quizzes.find((q: any) => q.id === 'quiz-alg-9');
    assert.ok(savedQuiz);
    assert.equal(savedQuiz.status, 'completed');
    assert.equal(savedQuiz.score, 55);
    assert.ok(acc.mistakes.some((m: any) => m.topic === 'Wyróżnik delta' && m.quizId === 'quiz-alg-9'));

    // Verify 3. Repeated difficulty recorded in mistakes & adaptive difficulty
    const repeatedMistake = acc.mistakes.find((m: any) => m.mistakeDescription.includes('p = -b / 2a'));
    assert.ok(repeatedMistake);
    assert.equal(repeatedMistake.frequency, 2);
    assert.equal(acc.difficulty['matematyka:::funkcja kwadratowa']?.currentDifficultyModifier, 'easier');

    // Verify 4. Flashcards updated in deck & proficiency updated
    const deck = acc.flashcards.find((d: any) => d.id === 'deck-bio-1');
    assert.equal(deck.cards.find((c: any) => c.id === 'card-mito')?.status, 'mastered');
    assert.equal(deck.cards.find((c: any) => c.id === 'card-ryb')?.status, 'learning');
    assert.equal(acc.subjectProficiency?.Biologia?.masteredFlashcards, 0); // +1 mastered then -1 previouslyMastered forgotten

    // Verify 5. Tutor session conversation & proficiency saved
    assert.ok(acc.conversations.some((c: any) => c.id === 'tutor-bio-9'));
    assert.equal(acc.subjectProficiency?.Biologia?.tutorSessionsCount, 1);

    // Verify 6 & 7. Candidate staged & explicit memory saved
    const candidates = accountStore.listPendingMemoryCandidates(uid);
    assert.ok(candidates.some((c) => c.content.includes('porównania z życia codziennego')));
    const unifiedMem = accountStore.loadUnifiedMemories(uid);
    assert.ok(unifiedMem.memories.some((m) => m.content.includes('olimpiady matematycznej') && m.source === 'user_specified'));

    // Verify 8. Conversation & rolling summary persisted
    const savedConv = acc.conversations.find((c: any) => c.id === 'conv-chem-9');
    assert.ok(savedConv);
    assert.equal(savedConv.messages.length, 2);
    assert.equal(savedConv.metadata?.rollingSummary?.summarizedCount, 2);

    // Verify 9. Language practice progress updated
    assert.equal(acc.languageProficiency?.English?.cefrLevel, 'B2');
    assert.equal(acc.languageProficiency?.English?.sessionsCompleted, 1);
    assert.ok(acc.languageProficiency?.English?.vocabularyIntroduced.includes('ubiquitous'));

    // Verify 10. Goal completed
    const goal = acc.goals.find((g: any) => g.id === 'goal-matura-bio');
    assert.equal(goal?.completed, true);
    assert.equal(goal?.progressPercent, 100);
  });

  it('9.2 Guarantees strict idempotency: zero duplicate events/memories/quizzes and zero unnecessary writes on retries', async () => {
    const { invoke } = createPluginHarness();

    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'marek_idem9', name: 'Marek', password: 'Password1234!' }
    });
    const uid = reg.json.user.id;
    const hdr = { authorization: `Bearer ${reg.json.token}` };

    const batchPayload = {
      events: [
        {
          type: 'preference_changed',
          preferences: { responseLength: 'short', explanationMethod: 'examples' }
        },
        {
          type: 'quiz_completed',
          quizId: 'quiz-idempotent-1',
          subject: 'Fizyka',
          topic: 'Dynamika',
          scorePercent: 80,
          correctCount: 4,
          totalQuestions: 5
        },
        {
          type: 'explicit_memory_requested',
          eventId: 'exp-mem-idem-1',
          fact: 'Przygotowuje się do egzaminu z fizyki'
        },
        {
          type: 'language_practice_completed',
          sessionId: 'lang-de-1',
          language: 'German',
          estimatedCefr: 'B1',
          fluencyScore: 74
        }
      ]
    };

    const first = await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: hdr,
      body: batchPayload
    });
    assert.equal(first.statusCode, 200);
    assert.equal(first.json.appliedCount, 4);
    assert.equal(first.json.persisted, true);
    const revAfterFirst = first.json.revision;

    // Replay exact same payload 2 more times (simulating network retries, including pref without eventId!)
    const retry1 = await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: hdr,
      body: batchPayload
    });
    assert.equal(retry1.statusCode, 200);
    assert.equal(retry1.json.confirmed, true);
    assert.equal(retry1.json.persisted, false, 'Powtórzony batch nie może generować zbędnego zapisu na dysku');
    assert.equal(retry1.json.appliedCount, 0);
    assert.equal(retry1.json.deduplicatedCount, 4);
    assert.equal(retry1.json.revision, revAfterFirst);

    const retry2 = await invoke({
      method: 'POST',
      url: '/api/learning/events',
      headers: hdr,
      body: batchPayload
    });
    assert.equal(retry2.statusCode, 200);
    assert.equal(retry2.json.persisted, false);
    assert.equal(retry2.json.deduplicatedCount, 4);
    assert.equal(retry2.json.revision, revAfterFirst);

    const identityStore = new AccountIdentityStore({
      authDir: path.join(isolatedPluginRoot, 'backend_data', 'auth'),
      usersDir: path.join(isolatedPluginRoot, 'backend_data', 'users')
    });
    const accountStore = new CanonicalAccountStore({ identityStore });
    const acc = accountStore.loadAccountData(uid);

    assert.equal(acc.quizzes.filter((q: any) => q.id === 'quiz-idempotent-1').length, 1);
    assert.equal(acc.subjectProficiency?.Fizyka?.quizAttempts, 1);
    assert.equal(acc.languageProficiency?.German?.sessionsCompleted, 1);
    assert.equal(
      accountStore.loadUnifiedMemories(uid).memories.filter((m) => m.content.includes('egzaminu z fizyki')).length,
      1
    );
  });

  it('9.3 Frontend retry queue and strict backend confirmation prevent premature completion and recover on reconnect', async () => {
    const { invoke } = createPluginHarness();

    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'kasia_retry9', name: 'Kasia', password: 'Password1234!' }
    });
    const uid = reg.json.user.id;
    const token = reg.json.token;

    const origLocalStorage = (globalThis as any).localStorage;
    const origFetch = globalThis.fetch;
    const origGetCurrentAccount = authService.getCurrentAccount.bind(authService);
    const origGetToken = authService.getToken.bind(authService);

    const memStorage = createMemoryStorageShim();
    (globalThis as any).localStorage = memStorage;
    (authService as any).getCurrentAccount = () => ({
      id: uid,
      isGuest: false,
      name: 'Kasia',
      deviceId: 'dev-stage9-test',
      createdAt: '2026-11-19T10:00:00Z'
    });
    (authService as any).getToken = () => token;

    let failBackend = true;
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (failBackend) {
        return new Response(JSON.stringify({ error: 'Temporary outage' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      const res = await invoke({
        method: init?.method || 'GET',
        url,
        headers: init?.headers || {},
        body: init?.body ? JSON.parse(String(init.body)) : undefined
      });
      return new Response(res.raw || JSON.stringify(res.json), {
        status: res.statusCode,
        headers: { 'Content-Type': 'application/json' }
      });
    }) as typeof fetch;

    try {
      // 1. Learning event fails initially -> MUST NOT claim confirmed; stays queued in outbox
      const failedReport = await ecosystemService.reportLearningEvent({
        eventId: 'retry-quiz-99',
        type: 'quiz_completed',
        quizId: 'quiz-retry-99',
        subject: 'Historia',
        topic: 'Oświecenie',
        scorePercent: 90,
        correctCount: 9,
        totalQuestions: 10
      });
      assert.equal(failedReport.confirmed, false);
      assert.equal(ecosystemService.isEventConfirmedByBackend('retry-quiz-99'), false);
      assert.equal(ecosystemService.getPendingLearningEvents(uid).length, 1);

      // 2. Memory save fails initially -> confirmedByBackend MUST be false & queued for retry
      const pendingMem = await memoryService.addMemory(
        'goals',
        'Zdobyć 90% z historii na maturze',
        'user_specified',
        'high',
        'chat'
      );
      assert.equal(pendingMem.confirmedByBackend, false);
      assert.equal(memoryService.getPendingMemoryOutboxCount(uid), 1);

      // 3. Backend recovers -> flush drains queues and marks both confirmed
      failBackend = false;

      const flushedEvents = await ecosystemService.flushPendingLearningEvents();
      assert.equal(flushedEvents.confirmed, true);
      assert.equal(flushedEvents.flushedCount, 1);
      assert.equal(flushedEvents.remainingCount, 0);
      assert.equal(ecosystemService.isEventConfirmedByBackend('retry-quiz-99'), true);

      const flushedMemory = await memoryService.flushPendingMemoryOperations();
      assert.equal(flushedMemory.confirmed, true);
      assert.equal(flushedMemory.flushedCount, 1);
      assert.equal(flushedMemory.remainingCount, 0);
      assert.equal(memoryService.getPendingMemoryOutboxCount(uid), 0);

      // Local item is now marked confirmedByBackend: true
      const syncedLocalMem = memoryService
        .getMemories()
        .find((m) => m.content.includes('Zdobyć 90% z historii na maturze'));
      assert.equal(syncedLocalMem?.confirmedByBackend, true);

      // 4. Verify backend disk actually persisted both
      const identityStore = new AccountIdentityStore({
        authDir: path.join(isolatedPluginRoot, 'backend_data', 'auth'),
        usersDir: path.join(isolatedPluginRoot, 'backend_data', 'users')
      });
      const accountStore = new CanonicalAccountStore({ identityStore });
      const acc = accountStore.loadAccountData(uid);
      assert.ok(acc.quizzes.some((q: any) => q.id === 'quiz-retry-99'));
      assert.equal(acc.subjectProficiency?.Historia?.quizAttempts, 1);
      assert.ok(
        accountStore
          .loadUnifiedMemories(uid)
          .memories.some((m) => m.content.includes('Zdobyć 90% z historii na maturze'))
      );

      // 5. Sensitive PII rejected by backend (422) is NEVER marked confirmed or kept locally
      const rejectedPii = await memoryService.addMemory(
        'personal',
        'Mój numer PESEL to 99010112345',
        'user_specified',
        'high',
        'chat'
      );
      assert.equal(rejectedPii.confirmedByBackend, false);
      assert.equal(
        memoryService.getMemories().some((m) => m.content.includes('99010112345')),
        false
      );
    } finally {
      ecosystemService.reset();
      memoryService.reset();
      goalService.reset();
      (authService as any).getCurrentAccount = origGetCurrentAccount;
      (authService as any).getToken = origGetToken;
      globalThis.fetch = origFetch;
      (globalThis as any).localStorage = origLocalStorage;
    }
  });

  it('9.4 Rejects unauthenticated (401) and transient non-personalized mode (403) writes across event endpoints', async () => {
    const { invoke } = createPluginHarness();

    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'tomek_guard9', name: 'Tomek', password: 'Password1234!' }
    });
    const uid = reg.json.user.id;
    const hdr = { authorization: `Bearer ${reg.json.token}` };

    assert.equal(
      (
        await invoke({
          method: 'POST',
          url: '/api/activity/events',
          body: { event: { type: 'explicit_memory_requested', fact: 'Powinno się nie zapisać' } }
        })
      ).statusCode,
      401
    );

    assert.equal(
      (
        await invoke({
          method: 'POST',
          url: '/api/activity/events',
          headers: { ...hdr, 'x-kerykio-transient': '1' },
          body: { event: { type: 'explicit_memory_requested', fact: 'Tryb tymczasowy blokada' } }
        })
      ).statusCode,
      403
    );

    assert.equal(
      (
        await invoke({
          method: 'POST',
          url: '/api/learning/events',
          headers: hdr,
          body: { transient: true, event: { type: 'quiz_completed', quizId: 'trans-q', subject: 'Matematyka', scorePercent: 100 } }
        })
      ).statusCode,
      403
    );

    // Confirm zero contamination on account
    const identityStore = new AccountIdentityStore({
      authDir: path.join(isolatedPluginRoot, 'backend_data', 'auth'),
      usersDir: path.join(isolatedPluginRoot, 'backend_data', 'users')
    });
    const accountStore = new CanonicalAccountStore({ identityStore });
    assert.equal(accountStore.loadUnifiedMemories(uid).memories.length, 0);
    assert.equal(accountStore.loadAccountData(uid).quizzes.length, 0);
  });
});
