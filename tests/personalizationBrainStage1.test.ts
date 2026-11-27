import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import {
  UserPersonalizationBrain,
  containsSensitiveMemoryData
} from '../src/server/personalizationBrain.ts';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';
import { kerykioApiPlugin } from '../viteKerykioPlugin.ts';

function createTempBrainEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-brain-stage1-'));
  const authDir = path.join(root, 'auth');
  const usersDir = path.join(root, 'users');
  const identityStore = new AccountIdentityStore({ authDir, usersDir });
  const accountStore = new CanonicalAccountStore({ identityStore });
  const brain = new UserPersonalizationBrain({ accountStore });
  return { root, identityStore, accountStore, brain };
}

describe('STAGE 1 — Centralized User Personalization Brain', () => {
  it('1.1 Assembles all 8 layers from canonical User ID storage and feeds server-side PersonalizationEngine without localStorage', () => {
    const { root, identityStore, accountStore, brain } = createTempBrainEnv();
    try {
      const accA = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Alicja',
        deviceId: 'dev_aaaa1111bbbb2222'
      });
      assert.equal(accA.success, true);
      const uidA = accA.user!.id;

      const futureDate = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);

      accountStore.saveAccountData(uidA, {
        profile: {
          preferredName: 'Alicja',
          educationLevel: 'secondary_lo',
          schoolField: 'Mat-Fiz-Ang',
          schoolGrade: 'Klasa 3',
          mainSubject: 'Matematyka',
          additionalSubjects: ['Język angielski'],
          interests: ['Astronomia'],
          goals: ['Matura rozszerzona z matematyki'],
          isPersonalized: true,
          onboardingCompleted: true,
          responseLength: 'concise',
          responseLengthMode: 'manual',
          responseLengthValue: 'concise',
          language: 'pl'
        },
        learningPreferences: {
          responseLength: 'concise',
          responseLengthMode: 'manual',
          responseLengthValue: 'concise',
          detailLevel: 'detailed',
          explanationMethod: 'step_by_step'
        },
        quizzes: [
          { id: 'q1', subject: 'Matematyka', topic: 'Całki', status: 'completed', score: 50 },
          { id: 'q2', subject: 'Matematyka', topic: 'Całki', status: 'completed', score: 55 },
          { id: 'q3', subject: 'Matematyka', topic: 'Pochodne', status: 'completed', score: 60 },
          { id: 'q4', subject: 'Język angielski', topic: 'Tenses', status: 'completed', score: 92 },
          { id: 'q5', subject: 'Język angielski', topic: 'Reading', status: 'completed', score: 90 },
          { id: 'q6', subject: 'Język angielski', topic: 'Grammar', status: 'completed', score: 94 }
        ],
        flashcards: [
          { id: 'fc1', category: 'Język angielski', status: 'mastered', front: 'a', back: 'b' },
          { id: 'fc2', category: 'Język angielski', status: 'mastered', front: 'a', back: 'b' },
          { id: 'fc3', category: 'Język angielski', status: 'mastered', front: 'a', back: 'b' },
          { id: 'fc4', category: 'Język angielski', status: 'mastered', front: 'a', back: 'b' },
          { id: 'fc5', category: 'Język angielski', status: 'mastered', front: 'a', back: 'b' },
          { id: 'fc6', category: 'Język angielski', status: 'mastered', front: 'a', back: 'b' },
          { id: 'fc7', category: 'Język angielski', status: 'mastered', front: 'a', back: 'b' },
          { id: 'fc8', category: 'Język angielski', status: 'learning', front: 'a', back: 'b' },
          { id: 'fc9', category: 'Matematyka', status: 'mastered', front: 'x', back: 'y' },
          { id: 'fc10', category: 'Matematyka', status: 'learning', front: 'x', back: 'y' },
          { id: 'fc11', category: 'Matematyka', status: 'learning', front: 'x', back: 'y' },
          { id: 'fc12', category: 'Matematyka', status: 'new', front: 'x', back: 'y' }
        ],
        difficulty: {
          'matematyka:::całki': {
            subject: 'Matematyka',
            topic: 'Całki',
            mistakeCount: 4,
            explanationRequestsCount: 2,
            quizAttemptsCount: 2,
            quizAverageScore: 52,
            flashcardStrugglesCount: 1,
            isStruggling: true,
            currentDifficultyModifier: 'easier',
            lastActivityDate: new Date().toISOString(),
            specificConceptsStruggled: ['całkowanie przez części']
          }
        },
        mistakes: [
          {
            id: 'mis-math-1',
            subject: 'Matematyka',
            topic: 'Całki',
            mistakeDescription: 'Pominięcie stałej C w całce nieoznaczonej',
            correction: 'Zawsze dopisuj + C',
            frequency: 3,
            lastOccurred: new Date().toISOString(),
            resolved: false
          }
        ],
        goals: [
          {
            id: 'goal-1',
            title: 'Powtórka z całek przed próbną maturą',
            targetDate: futureDate,
            category: 'Matura',
            subject: 'Matematyka',
            progressPercent: 40,
            completed: false,
            priority: 'high',
            createdAt: new Date().toISOString()
          }
        ],
        statistics: {
          totalStudyMinutes: 140,
          activeDaysCount: 6,
          completedQuizzesCount: 6,
          quizzesAverageScore: 74
        },
        conversations: [
          {
            id: 'conv-math-1',
            title: 'Całki',
            messages: [
              { sender: 'user', text: 'Wytłumacz całki przez części' },
              { sender: 'assistant', text: 'Oto zasada całkowania przez części.' }
            ]
          },
          {
            id: 'conv-history-2',
            title: 'Historia Polski',
            messages: [{ sender: 'user', text: 'Opowiedz o bitwie pod Grunwaldem' }]
          }
        ]
      });

      accountStore.saveUserMemory(uidA, {
        enabled: true,
        memories: [
          {
            id: 'mem-math',
            category: 'learning_style',
            content: 'Przy całkach woli najpierw zobaczyć schemat krokowy przed dowodem',
            createdAt: '2026-11-10',
            source: 'user_specified',
            importance: 'high'
          },
          {
            id: 'mem-english',
            category: 'education',
            content: 'Przygotowuje się do ustnego angielskiego C1',
            createdAt: '2026-11-10',
            source: 'user_specified',
            importance: 'low'
          }
        ]
      });

      const ctx = brain.assembleContextForRequest({
        authenticatedUserId: uidA,
        module: 'chat',
        subject: 'Matematyka',
        topic: 'Całki',
        query: 'Jak rozwiązać całkę przez części?',
        conversationId: 'conv-math-1',
        clientFallback: {
          // Stale/spoofed client overrides must NOT replace canonical identity or stored settings
          userProfile: {
            id: 'KL-UID-SPOOF-9999',
            uniqueStudentId: 'KL-UID-SPOOF-9999',
            preferredName: 'Oszust'
          },
          history: [
            { sender: 'user', text: 'Wytłumacz całki przez części' },
            { sender: 'assistant', text: 'Oto zasada całkowania przez części.' },
            { sender: 'user', text: 'A co ze stałą C?' }
          ]
        }
      });

      assert.equal(ctx.source, 'canonical_account');
      assert.equal(ctx.authenticatedUserId, uidA);
      assert.equal(ctx.isPersonalized, true);
      assert.equal(ctx.record.profile.preferredName, 'Alicja');
      assert.equal(ctx.record.profile.uniqueStudentId, accA.user!.uniqueStudentId || uidA);
      assert.equal(ctx.record.educationAndLearningPreferences.responseLength, 'concise');

      // Domain proficiency distinction: Math needs practice vs English is advanced
      const mathProf = ctx.record.subjectProficiency['Matematyka'];
      const engProf = ctx.record.subjectProficiency['Język angielski'];
      assert.ok(mathProf);
      assert.ok(engProf);
      assert.equal(mathProf.confidence, 'demonstrated');
      assert.equal(mathProf.needsPractice, true);
      assert.equal(engProf.confidence, 'demonstrated');
      assert.equal(engProf.estimatedLevel, 'advanced');
      assert.equal(engProf.needsPractice, false);

      // Strict conversation boundary: only conv-math-1 + newer unsynced turn, NEVER conv-history-2
      assert.equal(ctx.relevantConversationMessages.length, 3);
      assert.equal(
        ctx.relevantConversationMessages.some((m) => m.text.includes('Grunwaldem')),
        false
      );
      assert.equal(ctx.relevantConversationMessages[2].text, 'A co ze stałą C?');

      // Relevant memory ranking prioritizes Math memory first
      assert.equal(ctx.relevantMemories[0].id, 'mem-math');

      // PersonalizationEngine runs on server options with real stats, struggling topics, flashcards & proficiency,
      // and NEVER leaks KL-UID into the external LLM system prompt
      const prompt = PersonalizationEngine.buildSystemPrompt(ctx.engineOptions);
      assert.ok(prompt.includes('Alicja'));
      assert.ok(prompt.includes('zwięzła i bezpośrednia'));
      assert.ok(prompt.includes('Całki'));
      assert.ok(prompt.includes('całkowanie przez części'));
      assert.ok(prompt.includes('140 min nauki'));
      assert.ok(prompt.includes('Fiszki: opanowano 8/12'));
      assert.ok(prompt.includes('Biegłość przedmiotowa'));
      assert.equal(prompt.includes(uidA), false, 'KL-UID must not leak into external LLM prompt');
      assert.equal(prompt.includes('KL-UID-SPOOF-9999'), false);

      // Safe summary never exposes verbatim private memory content
      const safeSummary = brain.buildSafeContextSummary(ctx);
      assert.equal(safeSummary.memoryStatus.totalStoredCount, 2);
      assert.equal(JSON.stringify(safeSummary).includes('schemat krokowy'), false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('1.2 Isolates User A vs User B strictly even when client sends spoofed fields', () => {
    const { root, identityStore, accountStore, brain } = createTempBrainEnv();
    try {
      const accA = identityStore.activateOrLinkUserId({ authenticatedUserId: null, preferredName: 'Marek' });
      const accB = identityStore.activateOrLinkUserId({ authenticatedUserId: null, preferredName: 'Zosia' });
      const uidA = accA.user!.id;
      const uidB = accB.user!.id;

      accountStore.saveAccountData(uidA, {
        profile: { preferredName: 'Marek', schoolField: 'Fizyka', isPersonalized: true, onboardingCompleted: true }
      });
      accountStore.saveAccountData(uidB, {
        profile: { preferredName: 'Zosia', schoolField: 'Weterynaria', isPersonalized: true, onboardingCompleted: true }
      });
      accountStore.saveUserMemory(uidB, {
        enabled: true,
        memories: [{ id: 'mem-b', category: 'personal' as any, content: 'Tajny fakt Zosi', createdAt: '2026-11-11', source: 'user_specified', importance: 'high' }]
      });

      const ctxA = brain.assembleContextForRequest({
        authenticatedUserId: uidA,
        module: 'chat',
        clientFallback: {
          userProfile: { id: uidB, uniqueStudentId: uidB, preferredName: 'Zosia' }
        }
      });

      assert.equal(ctxA.authenticatedUserId, uidA);
      assert.equal(ctxA.record.profile.preferredName, 'Marek');
      assert.equal(ctxA.record.profile.schoolField, 'Fizyka');
      assert.equal(ctxA.relevantMemories.length, 0);
      assert.equal(JSON.stringify(ctxA).includes('Weterynaria'), false);
      assert.equal(JSON.stringify(ctxA).includes('Tajny fakt Zosi'), false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('1.3 Applies privacy filters (removes secrets & excludes school context from Tech Support) and enforces transient isolation', () => {
    const { root, identityStore, accountStore, brain } = createTempBrainEnv();
    try {
      const acc = identityStore.activateOrLinkUserId({ authenticatedUserId: null, preferredName: 'Kamil' });
      const uid = acc.user!.id;

      accountStore.saveAccountData(uid, {
        profile: { preferredName: 'Kamil', schoolField: 'Biologia', isPersonalized: true, onboardingCompleted: true },
        mistakes: [
          {
            id: 'm-bio',
            subject: 'Biologia',
            topic: 'Mitoza',
            mistakeDescription: 'Pomylone fazy',
            correction: 'Profaza -> metafaza',
            frequency: 2,
            lastOccurred: new Date().toISOString(),
            resolved: false
          }
        ]
      });

      accountStore.saveUserMemory(uid, {
        enabled: true,
        memories: [
          { id: 'm-safe-tech', category: 'communication', content: 'Korzysta z laptopa Windows 11 i preferuje krótkie komendy', createdAt: '2026-11-12', source: 'user_specified', importance: 'medium' },
          { id: 'm-school', category: 'education', content: 'Uczy się do olimpiady z biologii', createdAt: '2026-11-12', source: 'user_specified', importance: 'high' },
          { id: 'm-secret-1', category: 'basic_info', content: 'Mój klucz odzyskiwania to KL-REC-ABCD-EFGH-1234', createdAt: '2026-11-12', source: 'user_specified', importance: 'high' },
          { id: 'm-secret-2', category: 'basic_info', content: 'Mój token API to sk-test1234567890abcdefghij', createdAt: '2026-11-12', source: 'user_specified', importance: 'high' }
        ]
      });

      assert.equal(containsSensitiveMemoryData('Mój klucz KL-REC-1234-5678'), true);
      assert.equal(containsSensitiveMemoryData('Lubi analogie biologiczne'), false);

      const chatCtx = brain.assembleContextForRequest({ authenticatedUserId: uid, module: 'chat', query: 'Biologia' });
      assert.equal(chatCtx.relevantMemories.some((m) => m.id === 'm-secret-1' || m.id === 'm-secret-2'), false);
      assert.equal(chatCtx.relevantMemories.some((m) => m.id === 'm-school'), true);

      const supportCtx = brain.assembleContextForRequest({ authenticatedUserId: uid, module: 'support', query: 'Nie działa mikrofon na Windows' });
      assert.equal(supportCtx.relevantMemories.some((m) => m.id === 'm-safe-tech'), true);
      assert.equal(supportCtx.relevantMemories.some((m) => m.id === 'm-school'), false);
      assert.equal(supportCtx.relevantMistakes.length, 0);
      assert.equal(supportCtx.relevantSubjectProficiency.length, 0);

      // Transient request returns empty neutral context without reading/exposing canonical account data
      const transientCtx = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        isTransient: true,
        module: 'chat',
        query: 'Cześć'
      });
      assert.equal(transientCtx.source, 'non_personalized');
      assert.equal(transientCtx.isPersonalized, false);
      assert.equal(transientCtx.relevantMemories.length, 0);
      assert.equal(transientCtx.record.profile.preferredName, undefined);
      const neutralPrompt = PersonalizationEngine.buildSystemPrompt(transientCtx.engineOptions);
      assert.equal(neutralPrompt.includes('Kamil'), false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('1.4 Unifies memory.json with user_data.json.memories and prevents deleted-memory resurrection via tombstones', () => {
    const { root, identityStore, accountStore } = createTempBrainEnv();
    try {
      const acc = identityStore.activateOrLinkUserId({ authenticatedUserId: null, preferredName: 'Ola' });
      const uid = acc.user!.id;

      accountStore.saveAccountData(uid, {
        profile: { preferredName: 'Ola', isPersonalized: true, onboardingCompleted: true }
      });

      const mem1 = { id: 'mem-1', category: 'preference', content: 'Lubię krótkie przykłady', createdAt: '2026-11-12', source: 'user_specified', importance: 'high' };
      const mem2 = { id: 'mem-2', category: 'goals', content: 'Matura z chemii', createdAt: '2026-11-12', source: 'user_specified', importance: 'medium' };

      accountStore.saveUserMemory(uid, { enabled: true, memories: [mem1, mem2] });
      let accData = accountStore.loadAccountData(uid);
      assert.equal(accData.memories.length, 2);

      // Delete mem-1 via saveUserMemory -> must update user_data.json AND create tombstone for mem-1
      accountStore.saveUserMemory(uid, { enabled: false, memories: [mem2] });
      accData = accountStore.loadAccountData(uid);
      assert.equal(accData.memories.length, 1);
      assert.equal(accData.memorySettings.enabled, false);
      assert.ok((accData.tombstones?.memories || []).some((t) => t.id === 'mem-1'));

      const unified = accountStore.loadUnifiedMemories(uid);
      assert.equal(unified.enabled, false);
      assert.deepEqual(
        unified.memories.map((m) => m.id),
        ['mem-2']
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('1.5 Exposes GET /api/personalization/context with strict auth and transient rejection', async () => {
    const plugin = kerykioApiPlugin() as any;
    const invokeGet = (url: string, headers: Record<string, string> = {}) =>
      new Promise<{ statusCode: number; body: any }>((resolve) => {
        let raw = '';
        const req: any = { method: 'GET', url, headers: { host: 'localhost:5173', ...headers }, socket: { remoteAddress: '127.0.0.1' } };
        const res: any = {
          statusCode: 200,
          setHeader() {},
          end(chunk?: any) {
            if (chunk) raw += String(chunk);
            resolve({ statusCode: res.statusCode, body: raw ? JSON.parse(raw) : null });
          }
        };
        plugin.configureServer({
          middlewares: {
            use(fn: any) {
              fn(req, res, () => resolve({ statusCode: 404, body: null }));
            }
          }
        });
      });

    const unauth = await invokeGet('/api/personalization/context');
    assert.equal(unauth.statusCode, 401);

    const transient = await invokeGet('/api/personalization/context', { 'x-kerykio-transient': '1' });
    assert.equal(transient.statusCode, 403);
  });
});
