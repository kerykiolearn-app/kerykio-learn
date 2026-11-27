import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import {
  ConversationMemoryManager,
  mergeCanonicalAndClientTurns,
  type ConversationTurn
} from '../src/server/conversationMemoryManager.ts';
import { UserPersonalizationBrain } from '../src/server/personalizationBrain.ts';
import { kerykioApiPlugin } from '../viteKerykioPlugin.ts';

function createTempStage5Env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage5-conv-'));
  const authDir = path.join(root, 'auth');
  const usersDir = path.join(root, 'users');
  const identityStore = new AccountIdentityStore({ authDir, usersDir });
  const accountStore = new CanonicalAccountStore({ identityStore });
  const brain = new UserPersonalizationBrain({ accountStore });
  return { root, identityStore, accountStore, brain };
}

function createFakeMiddlewareInvoke() {
  const plugin = kerykioApiPlugin() as any;
  return (method: string, url: string, headers: Record<string, string> = {}) =>
    new Promise<{ statusCode: number; body: any }>((resolve) => {
      let raw = '';
      const req: any = {
        method,
        url,
        headers: { host: 'localhost:5173', ...headers },
        socket: { remoteAddress: '127.0.0.1' }
      };
      const res: any = {
        statusCode: 200,
        setHeader() {},
        end(chunk?: any) {
          if (chunk) raw += String(chunk);
          try {
            resolve({ statusCode: res.statusCode, body: raw ? JSON.parse(raw) : null });
          } catch {
            resolve({ statusCode: res.statusCode, body: raw });
          }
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
}

describe('STAGE 5 — Dynamic Conversational Memory (Short-Term Window, Rolling Summary & Cross-Session Continuity)', () => {
  it('5.1 Short-term conversation memory tracks topic, objective, questions asked, corrections, mid-chat preferences, unresolved questions & preserves valid short repeated replies', () => {
    const turns: ConversationTurn[] = [
      {
        role: 'user',
        text: 'Chcę zrozumieć pochodne funkcji złożonej przed jutrzejszym sprawdzianem.'
      },
      {
        role: 'assistant',
        text: 'Jasne. Pochodna funkcji złożonej korzysta ze wzoru łańcuchowego f(g(x))\' = f\'(g(x)) * g\'(x), gdzie najpierw różniczkujemy funkcję zewnętrzną. Czy pamiętasz ile wynosi pochodna z sin(x)?'
      },
      { role: 'user', text: 'Tak' },
      { role: 'assistant', text: 'Świetnie, to ile wynosi pochodna z (2x+1)^3?' },
      { role: 'user', text: 'Może 3*(2x+1)^2? Ale pisz krócej i na przykładach.' },
      {
        role: 'assistant',
        text: 'Uwaga na błąd: pominąłeś mnożenie przez pochodną wnętrza (2x+1)\' = 2, więc poprawnie powinno być 6*(2x+1)^2.'
      },
      { role: 'user', text: 'Tak' },
      { role: 'user', text: 'A jak policzyć pochodną z ln(x^2 + 1) krok po kroku?' }
    ];

    const managed = ConversationMemoryManager.buildManagedConversationWindow({
      conversationId: 'conv-deriv-1',
      module: 'chat',
      canonicalTurns: turns.slice(0, 6),
      clientTurns: turns.slice(4), // overlapping tail [4,5] + trailing [6,7] with second "Tak"!
      currentUserMessage: 'A jak policzyć pochodną z ln(x^2 + 1) krok po kroku?',
      conversationMeta: {
        detectedSubject: 'Matematyka',
        detectedTopic: 'Pochodna funkcji złożonej'
      }
    });

    // Tail overlap preserves second "Tak" at index 6 while stripping current duplicate at index 7
    const mergedOnly = mergeCanonicalAndClientTurns(turns.slice(0, 6), turns.slice(4, 7));
    assert.equal(mergedOnly.messages.filter((m) => m.role === 'user' && m.text === 'Tak').length, 2);
    assert.equal(mergedOnly.source, 'merged');

    assert.equal(managed.totalMessages, 7);
    assert.ok(managed.shortTermState.activeTopic?.includes('Pochodna funkcji złożonej'));
    assert.ok(managed.shortTermState.activeObjective?.includes('pochodne funkcji złożonej'));
    assert.ok(managed.shortTermState.inConversationPreferences.some((p) => p.includes('krócej')));
    assert.ok(managed.shortTermState.mistakesCorrected.some((m) => m.includes('poprawnie powinno być 6*(2x+1)^2')));
    assert.ok(managed.shortTermState.questionsAlreadyAsked.some((q) => q.includes('sin(x)')));

    // Check anti-repetition and consistency directives in prompt block
    assert.ok(managed.promptDirectiveBlock.includes('NIE pytaj o to samo ponownie'));
    assert.ok(managed.promptDirectiveBlock.includes('Nie zaprzeczaj swoim wcześniejszym odpowiedziom'));
    assert.ok(managed.promptDirectiveBlock.includes('Preferencje komunikacji zgłoszone w tej rozmowie'));

    // Also test trailing unanswered user question populates unresolvedQuestions
    const unansweredWindow = ConversationMemoryManager.buildManagedConversationWindow({
      conversationId: 'conv-deriv-open',
      module: 'chat',
      canonicalTurns: [
        turns[0],
        turns[1],
        { role: 'user', text: 'Jeszcze nie wyjaśniliśmy jak obliczyć pochodną z e^(3x)?' }
      ],
      clientTurns: []
    });
    assert.ok(
      unansweredWindow.shortTermState.unresolvedQuestions.some((u) => u.includes('e^(3x)'))
    );
  });

  it('5.2 Long conversations manage bounded verbatim context windows, build deterministic rolling summaries preserving key facts & persist idempotently without unnecessary disk writes', () => {
    const { root, identityStore, accountStore, brain } = createTempStage5Env();
    try {
      const uid = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Michał',
        deviceId: 'dev_michal_11112222'
      }).user!.id;

      // Build a 26-turn conversation where crucial facts, preferences, mistakes & decisions happen in earlier turns (0..13)
      const longMessages: Array<{ sender: 'user' | 'assistant'; text: string; timestamp: string }> = [
        {
          sender: 'user',
          text: 'Chcę opanować równowagę kwasowo-zasadową z chemii do olimpiady. W tej rozmowie pisz bez wzorów skomplikowanych, najpierw intuicyjnie i krócej.',
          timestamp: '2026-11-18T10:00:00Z'
        },
        {
          sender: 'assistant',
          text: 'Rozpoczynamy od podstaw skali pH: niższe pH oznacza więcej jonów wodorowych H+, a woda ma pH 7. Czy wiesz jakie pH ma mocny kwas?',
          timestamp: '2026-11-18T10:00:05Z'
        },
        {
          sender: 'user',
          text: 'Może pH równe 9?',
          timestamp: '2026-11-18T10:00:20Z'
        },
        {
          sender: 'assistant',
          text: 'Uwaga na błąd: pH 9 oznacza roztwór zasadowy; poprawnie powinno być pH poniżej 7 (zwykle 0–3 dla mocnego kwasu). Ustaliliśmy, że zaczynamy od mocnych kwasów i zasad.',
          timestamp: '2026-11-18T10:00:25Z'
        }
      ];

      for (let i = 4; i < 26; i++) {
        const isUser = i % 2 === 0;
        longMessages.push({
          sender: isUser ? 'user' : 'assistant',
          text: isUser
            ? `Pytanie pomocnicze numer ${i} dotyczące dysocjacji słabego elektrolitu i stężenia molowego w zadaniu ${i}.`
            : `Szczegółowe wyjaśnienie etapu ${i} dla równowagi reakcji chemicznej i stałej dysocjacji Ka w przykładzie ${i}. Jest to ważna własność roztworu buforowego.`,
          timestamp: `2026-11-18T10:${String(i).padStart(2, '0')}:00Z`
        });
      }

      accountStore.saveAccountData(uid, {
        profile: {
          preferredName: 'Michał',
          educationLevel: 'secondary_lo',
          mainSubject: 'Chemia',
          isPersonalized: true,
          onboardingCompleted: true
        },
        conversations: [
          {
            id: 'conv-chem-long',
            title: 'Chemia — równowaga kwasowo-zasadowa',
            detectedSubject: 'Chemia',
            detectedTopic: 'pH i dysocjacja',
            messages: longMessages
          }
        ]
      });

      const ctx = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        module: 'chat',
        conversationId: 'conv-chem-long',
        query: 'To jak policzyć pH buforu octanowego?'
      });

      assert.equal(ctx.conversationWindow.totalMessages, 26);
      assert.equal(ctx.conversationWindow.recentMessages.length, 12);
      assert.equal(ctx.conversationWindow.summarizedOlderCount, 14);
      assert.ok(ctx.conversationWindow.rollingSummary);
      const summary = ctx.conversationWindow.rollingSummary!;
      assert.equal(summary.summarizedCount, 14);
      assert.ok(summary.inConversationPreferences.some((p) => p.includes('krócej')));
      assert.ok(summary.mistakesCorrected.some((m) => m.includes('roztwór zasadowy')));
      assert.ok(summary.keyFactsAndDecisions.some((f) => f.includes('zaczynamy od mocnych kwasów')));
      assert.ok(ctx.conversationWindow.promptDirectiveBlock.includes('STRESZCZENIE WCZEŚNIEJSZEJ CZĘŚCI ROZMOWY (14 starszych wiadomości)'));

      // Verify persistent storage of rolling summary is idempotent (no unnecessary disk writes / revision bump)
      const revBefore = accountStore.loadAccountData(uid).revision;
      const firstSave = accountStore.saveConversationRollingSummary(uid, 'conv-chem-long', summary);
      assert.equal(firstSave.updated, true);
      assert.equal(firstSave.revision, revBefore + 1);

      const secondSave = accountStore.saveConversationRollingSummary(uid, 'conv-chem-long', summary);
      assert.equal(secondSave.updated, false);
      assert.equal(secondSave.revision, revBefore + 1);

      const safeSummary = brain.buildSafeContextSummary(ctx);
      assert.equal(safeSummary.conversationHistory.totalMessages, 26);
      assert.equal(safeSummary.conversationHistory.recentWindowCount, 12);
      assert.equal(safeSummary.conversationHistory.summarizedOlderCount, 14);
      assert.equal(safeSummary.conversationHistory.hasRollingSummary, true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('5.3 Cross-session continuity restores saved conversation history & Tutor sessions across reconnects while strictly isolating conversation boundaries and accounts', () => {
    const { root, identityStore, accountStore, brain } = createTempStage5Env();
    try {
      const uidA = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Natalia',
        deviceId: 'dev_nat_pc_11112222'
      }).user!.id;
      const uidB = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Kamil',
        deviceId: 'dev_kamil_33334444'
      }).user!.id;

      accountStore.saveAccountData(uidA, {
        profile: {
          preferredName: 'Natalia',
          educationLevel: 'secondary_lo',
          isPersonalized: true,
          onboardingCompleted: true
        },
        conversations: [
          {
            id: 'conv-nat-math',
            title: 'Całki oznaczone',
            messages: [
              { sender: 'user', text: 'Jak interpretujemy całkę oznaczoną geometrycznie?' },
              { sender: 'assistant', text: 'Jako zorientowane pole powierzchni pod wykresem funkcji na zadanym przedziale [a, b].' }
            ]
          },
          {
            id: 'conv-nat-history',
            title: 'II Wojna Światowa',
            messages: [
              { sender: 'user', text: 'Kiedy wybuchła II wojna światowa?' },
              { sender: 'assistant', text: '1 września 1939 roku.' }
            ]
          }
        ],
        tutorSession: {
          sessionId: 'tutor-sess-nat-bio',
          detectedSubject: 'Biologia',
          detectedTopic: 'Mitoza vs Mejoza',
          messages: [
            { speaker: 'tutor', text: 'Cześć Natalia! Kontynuujemy podziały komórkowe.' },
            { speaker: 'user', text: 'Przypomnij ile powstaje komórek w mejozie.' },
            { speaker: 'tutor', text: 'W mejozie powstają 4 komórki haploidalne o zredukowanej liczbie chromosomów.' }
          ]
        },
        history: [
          {
            id: 'tutor-hist-archived',
            type: 'tutor',
            title: 'Fizyka: Optymalika',
            subject: 'Fizyka',
            topic: 'Prawo Snella',
            messages: [
              { sender: 'user', text: 'Co opisuje prawo Snella?' },
              { sender: 'assistant', text: 'Opisuje załamanie fali na granicy dwóch ośrodków o różnych współczynnikach załamania.' }
            ]
          }
        ]
      });

      accountStore.saveAccountData(uidB, {
        profile: { preferredName: 'Kamil', isPersonalized: true, onboardingCompleted: true },
        conversations: [
          {
            id: 'conv-nat-math', // Same ID on a different account MUST be strictly isolated!
            title: 'Sekretna rozmowa Kamila',
            messages: [{ sender: 'user', text: 'PRYWATNY SEKRET KAMILA' }]
          }
        ]
      });

      // Resuming Math conversation from another device / after reconnect with empty client history
      const resumedMath = brain.assembleContextForRequest({
        authenticatedUserId: uidA,
        module: 'chat',
        conversationId: 'conv-nat-math',
        query: 'A jak policzyć pole między dwiema krzywymi?'
      });

      assert.equal(resumedMath.conversationWindow.source, 'canonical');
      assert.equal(resumedMath.conversationWindow.restoredAcrossSession, true);
      assert.equal(resumedMath.relevantConversationMessages.length, 2);
      assert.ok(resumedMath.relevantConversationMessages[1].text.includes('pole powierzchni'));
      assert.ok(resumedMath.conversationWindow.promptDirectiveBlock.includes('KONTYNUACJA ZAPISANEJ ROZMOWY'));
      // Must NOT mix conv-nat-history or uidB's conversation!
      assert.equal(JSON.stringify(resumedMath.conversationWindow).includes('1939'), false);
      assert.equal(JSON.stringify(resumedMath.conversationWindow).includes('SEKRET KAMILA'), false);

      // Resuming Tutor session & archived history entry
      const resumedTutor = brain.assembleContextForRequest({
        authenticatedUserId: uidA,
        module: 'tutor',
        conversationId: 'tutor-sess-nat-bio',
        query: 'A jak jest w mitozie?'
      });
      assert.equal(resumedTutor.relevantConversationMessages.length, 3);
      assert.ok(resumedTutor.conversationWindow.shortTermState.activeTopic?.includes('Mitoza vs Mejoza'));

      const resumedArchivedTutor = brain.assembleContextForRequest({
        authenticatedUserId: uidA,
        module: 'tutor',
        conversationId: 'tutor-hist-archived',
        query: 'Podaj przykład z soczewką.'
      });
      assert.equal(resumedArchivedTutor.relevantConversationMessages.length, 2);
      assert.ok(resumedArchivedTutor.relevantConversationMessages[1].text.includes('załamanie fali'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('5.4 Distinguishes short-term in-conversation preferences from long-term user memories and honors transient isolation', () => {
    const { root, identityStore, accountStore, brain } = createTempStage5Env();
    try {
      const uid = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Oliwia',
        deviceId: 'dev_oliwia_11112222'
      }).user!.id;

      accountStore.saveAccountData(uid, {
        profile: {
          preferredName: 'Oliwia',
          educationLevel: 'secondary_lo',
          isPersonalized: true,
          onboardingCompleted: true
        },
        conversations: [
          {
            id: 'conv-eng-only',
            title: 'Rozmowa po angielsku',
            messages: [
              { sender: 'user', text: 'W tej rozmowie pisz wyłącznie po angielsku i krócej.' },
              { sender: 'assistant', text: 'Sure, we will continue in concise English.' }
            ]
          },
          {
            id: 'conv-bio-pl',
            title: 'Biologia komórki',
            messages: [
              { sender: 'user', text: 'Wyjaśnij budowę mitochondrium.' },
              { sender: 'assistant', text: 'Mitochondrium ma podwójną błonę i grzebienie.' }
            ]
          }
        ]
      });

      const engCtx = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        module: 'chat',
        conversationId: 'conv-eng-only',
        query: 'Explain ATP synthesis'
      });
      assert.ok(
        engCtx.conversationWindow.shortTermState.inConversationPreferences.some((p) =>
          p.toLowerCase().includes('krócej')
        )
      );

      // Conv 2 MUST NOT inherit Conv 1's in-conversation preference and long-term memories MUST remain untouched
      const bioCtx = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        module: 'chat',
        conversationId: 'conv-bio-pl',
        query: 'Co zachodzi na grzebieniach?'
      });
      assert.equal(bioCtx.conversationWindow.shortTermState.inConversationPreferences.length, 0);
      assert.equal(accountStore.loadUnifiedMemories(uid).memories.length, 0);

      // Transient mode NEVER reads saved canonical conversations
      const transientCtx = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        isTransient: true,
        module: 'chat',
        conversationId: 'conv-eng-only',
        query: 'Test'
      });
      assert.equal(transientCtx.isPersonalized, false);
      assert.equal(transientCtx.conversationWindow.totalMessages, 0);
      assert.equal(transientCtx.relevantConversationMessages.length, 0);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('5.5 Live /api/conversations/:id/context enforces auth & transient guards, and client/server code forwards managed window & rolling summaries', async () => {
    const invoke = createFakeMiddlewareInvoke();
    const unauthRes = await invoke('GET', '/api/conversations/conv-123/context');
    assert.equal(unauthRes.statusCode, 401);

    const transientRes = await invoke('GET', '/api/conversations/conv-123/context', {
      'x-kerykio-transient': '1'
    });
    assert.equal(transientRes.statusCode, 403);

    const aiSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/aiService.ts'), 'utf8');
    const mayaLiveSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/mayaLiveService.ts'), 'utf8');
    const tutorViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/tutor/TutorView.tsx'), 'utf8');
    const pluginSrc = fs.readFileSync(path.join(process.cwd(), 'viteKerykioPlugin.ts'), 'utf8');

    assert.ok(aiSrc.includes('history.slice(-20)'));
    assert.ok(mayaLiveSrc.includes('conversationId: tutorSession.sessionId'));
    assert.ok(mayaLiveSrc.includes('this.transcript.slice(0, -1).slice(-16)'));
    assert.ok(tutorViewSrc.includes('conversationId: sessionIdRef.current'));
    assert.ok(pluginSrc.includes('canonicalAccountStore.saveConversationRollingSummary'));
    assert.ok(pluginSrc.includes('brainCtx.conversationWindow?.promptDirectiveBlock'));
    assert.ok(pluginSrc.includes('deduplicateConversationHistory(body.history, body.message, 12)'));
  });
});
