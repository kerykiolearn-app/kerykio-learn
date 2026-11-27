import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import { AdaptiveLearningEngine } from '../src/server/adaptiveLearningEngine.ts';
import { UserPersonalizationBrain } from '../src/server/personalizationBrain.ts';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';
import { SupportRecordStore } from '../src/services/supportRecordStore.ts';
import { kerykioApiPlugin, summarizeSupportRecordsForPrompt } from '../viteKerykioPlugin.ts';

function createTempStage4Env() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage4-ai-'));
  const authDir = path.join(root, 'auth');
  const usersDir = path.join(root, 'users');
  const supportFile = path.join(root, 'support-records.json');
  const identityStore = new AccountIdentityStore({ authDir, usersDir });
  const accountStore = new CanonicalAccountStore({ identityStore });
  const adaptiveEngine = new AdaptiveLearningEngine({ accountStore });
  const brain = new UserPersonalizationBrain({ accountStore });
  const supportStore = new SupportRecordStore({ filePath: supportFile });
  return { root, identityStore, accountStore, adaptiveEngine, brain, supportStore };
}

function createFakeMiddlewareInvoke() {
  const plugin = kerykioApiPlugin() as any;
  return (
    method: string,
    url: string,
    headers: Record<string, string> = {},
    body?: any
  ) =>
    new Promise<{ statusCode: number; body: any }>((resolve) => {
      let raw = '';
      const req: any = {
        method,
        url,
        headers: { host: 'localhost:5173', ...headers },
        socket: { remoteAddress: '127.0.0.1' },
        body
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

describe('STAGE 4 — Dynamic Personalization for Every AI Request', () => {
  it('4.1 Chat AI & Standard Tutor AI assemble latest canonical profile, proficiency, memories, goals & scoped conversationId with strict user isolation', async () => {
    const { root, identityStore, accountStore, adaptiveEngine, brain } = createTempStage4Env();
    try {
      const userA = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Karolina',
        deviceId: 'dev_karolina_11112222'
      }).user!.id;

      const userB = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Piotr',
        deviceId: 'dev_piotr_33334444'
      }).user!.id;

      accountStore.saveAccountData(userA, {
        profile: {
          preferredName: 'Karolina',
          gender: 'female',
          addressForm: 'female',
          educationLevel: 'secondary_lo',
          schoolGrade: 'Klasa 3 LO',
          schoolField: 'Mat-Fiz',
          mainSubject: 'Fizyka',
          currentLearningPriority: 'Dynamika Newtona',
          isPersonalized: true,
          onboardingCompleted: true,
          responseLength: 'concise',
          tutorSettings: {
            teachingStyle: 'calm_teacher',
            errorCorrectionMethod: 'gentle_hint',
            voiceId: 'iCzRDxXsrROcDYzWimM9'
          }
        },
        learningPreferences: {
          responseLength: 'concise',
          explanationMethod: 'analogies',
          difficultyLevel: 'medium'
        },
        goals: [
          {
            id: 'goal-phy-1',
            title: 'Rozwiązać arkusz z dynamiki przed kartkówką',
            subject: 'Fizyka',
            completed: false,
            priority: 'high',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          } as any
        ],
        conversations: [
          {
            id: 'conv-phy-1',
            title: 'Zasady dynamiki',
            messages: [
              { id: 'm1', sender: 'user', text: 'Wyjaśnij drugą zasadę dynamiki Newtona.', timestamp: '2026-11-18T10:00:00Z' },
              { id: 'm2', sender: 'assistant', text: 'Druga zasada wiąże siłę wypadkową z masą i przyspieszeniem.', timestamp: '2026-11-18T10:00:05Z' }
            ]
          } as any,
          {
            id: 'conv-other',
            title: 'Historia Polski',
            messages: [
              { id: 'm3', sender: 'user', text: 'Opowiedz o Bitwie pod Grunwaldem.', timestamp: '2026-11-17T09:00:00Z' }
            ]
          } as any
        ]
      });
      accountStore.saveUserMemory(userA, {
        enabled: true,
        memories: [
          {
            id: 'mem-karolina-1',
            content: 'Uczę się fizyki najlepiej na przykładach ze sportu i rowerów',
            category: 'learning_style',
            importance: 'high',
            createdAt: new Date().toISOString()
          }
        ]
      });

      await adaptiveEngine.recordEvents(userA, [
        { eventId: 'kar-1', type: 'quiz_completed', subject: 'Fizyka', topic: 'Dynamika', scorePercent: 84, difficulty: 'medium' },
        { eventId: 'kar-2', type: 'quiz_completed', subject: 'Fizyka', topic: 'Kinematyka', scorePercent: 86, difficulty: 'medium' },
        { eventId: 'kar-3', type: 'quiz_completed', subject: 'Fizyka', topic: 'Praca i energia', scorePercent: 88, difficulty: 'hard' }
      ]);

      accountStore.saveAccountData(userB, {
        profile: {
          preferredName: 'Piotr',
          educationLevel: 'primary_7_8',
          mainSubject: 'Biologia',
          isPersonalized: true,
          onboardingCompleted: true,
          responseLength: 'comprehensive'
        }
      });
      accountStore.saveUserMemory(userB, {
        enabled: true,
        memories: [
          {
            id: 'mem-piotr-1',
            content: 'Piotr przygotowuje się z biologii komórkowej',
            category: 'education',
            importance: 'high',
            createdAt: new Date().toISOString()
          }
        ]
      });

      const chatCtxA = brain.assembleContextForRequest({
        authenticatedUserId: userA,
        module: 'chat',
        subject: 'Fizyka',
        query: 'Jak zastosować F=ma przy jeździe na rowerze pod górę?',
        conversationId: 'conv-phy-1'
      });
      const tutorCtxA = brain.assembleContextForRequest({
        authenticatedUserId: userA,
        module: 'tutor',
        subject: 'Fizyka',
        query: 'Wyjaśnij siłę tarcia krok po kroku'
      });

      assert.equal(chatCtxA.source, 'canonical_account');
      assert.equal(chatCtxA.relevantConversationMessages.length, 2);
      assert.ok(chatCtxA.relevantConversationMessages.every((m) => !m.text.includes('Grunwaldem')));

      const chatPromptA = PersonalizationEngine.buildSystemPrompt(chatCtxA.engineOptions);
      const tutorPromptA = PersonalizationEngine.buildSystemPrompt(tutorCtxA.engineOptions);

      assert.ok(chatPromptA.includes('Karolina'));
      assert.ok(chatPromptA.includes('przykładach ze sportu i rowerów'));
      assert.ok(chatPromptA.includes('Rozwiązać arkusz z dynamiki przed kartkówką'));
      assert.ok(chatPromptA.includes('zwięzła i bezpośrednia'));
      assert.equal(chatPromptA.includes('Piotr'), false);
      assert.equal(chatPromptA.includes('biologii komórkowej'), false);
      assert.equal(chatPromptA.includes(userA), false);

      assert.ok(tutorPromptA.includes('Fizyka'));
      assert.ok(tutorPromptA.includes('proficient') || tutorPromptA.includes('advanced'));
      assert.ok(tutorPromptA.includes('Cierpliwy nauczyciel') && tutorPromptA.includes('Delikatna wskazówka'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('4.2 Maya Language Practice Tutor handles known CEFR continuation vs unknown CEFR diagnostic assessment without exposing raw memories in safe summary', async () => {
    const { root, identityStore, accountStore, adaptiveEngine, brain } = createTempStage4Env();
    try {
      const uid = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Zofia',
        deviceId: 'dev_zofia_11112222'
      }).user!.id;

      accountStore.saveAccountData(uid, {
        profile: {
          preferredName: 'Zofia',
          educationLevel: 'secondary_lo',
          language: 'pl',
          isPersonalized: true,
          onboardingCompleted: true,
          tutorSettings: {
            errorCorrectionMethod: 'gentle_end_summary',
            pronunciationGoal: 'Brytyjski akcent i intonacja pytań'
          }
        },
        goals: [
          {
            id: 'goal-de',
            title: 'Swobodne mówienie po niemiecku na poziomie B2 w podróży',
            subject: 'Język niemiecki',
            completed: false,
            priority: 'medium',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          } as any
        ]
      });
      accountStore.saveUserMemory(uid, {
        enabled: true,
        memories: [
          {
            id: 'mem-de-pron',
            content: 'W języku niemieckim skupiam się na wymowie przegłosów i szyku zdania podrzędnego',
            category: 'goals',
            importance: 'high',
            createdAt: new Date().toISOString()
          }
        ]
      });

      await adaptiveEngine.recordEvents(uid, [
        {
          eventId: 'de-1',
          type: 'language_practice_completed',
          language: 'German',
          estimatedCefr: 'B1',
          fluencyScore: 78,
          vocabularyIntroduced: ['obwohl', 'allerdings', 'der Alltag'],
          recurringMistakes: ['szyk czasownika po weil'],
          correctionStyle: 'gentle_hint'
        },
        {
          eventId: 'de-2',
          type: 'language_practice_completed',
          language: 'German',
          estimatedCefr: 'B1',
          fluencyScore: 81,
          vocabularyIntroduced: ['deswegen', 'beantragen'],
          recurringMistakes: ['rodzajnik das vs die przy der Begriff'],
          correctionStyle: 'gentle_hint'
        }
      ]);

      // Case 1: Known German CEFR (B1, confidence 'estimated'/'demonstrated' with 2 sessions)
      const knownCtx = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        module: 'language_practice',
        subject: 'Język niemiecki'
      });
      const lpKnown = brain.buildLanguagePracticeContext(knownCtx, { targetLanguage: 'niemiecki' });
      const lpKnownBlock = brain.buildLanguagePracticePromptBlock(lpKnown);

      assert.equal(lpKnown.isPersonalized, true);
      assert.equal(lpKnown.targetLanguage, 'German');
      assert.equal(lpKnown.knownCefrLevel, 'B1');
      assert.equal(lpKnown.requiresAssessment, false);
      assert.equal(lpKnown.previousSessionsCompleted, 2);
      assert.ok(lpKnown.vocabularyIntroduced.includes('obwohl'));
      assert.ok(lpKnown.recurringMistakes.includes('szyk czasownika po weil'));
      assert.ok(lpKnown.pronunciationGoals.some((g) => g.includes('Brytyjski') || g.includes('wymow')));
      assert.ok(lpKnownBlock.includes('bezpośrednio na poziomie B1'));
      assert.ok(lpKnownBlock.includes('NIE pytaj ponownie'));
      assert.ok(lpKnownBlock.includes('gentle_hint'));

      const safeSummary = brain.buildSafeContextSummary(knownCtx) as any;
      assert.equal(safeSummary.languagePracticeStatus?.targetLanguage, 'German');
      assert.equal(safeSummary.languagePracticeStatus?.knownCefrLevel, 'B1');
      assert.equal(JSON.stringify(safeSummary).includes('przegłosów i szyku'), false);

      // Case 2: Unknown language (Spanish — never practiced) -> triggers diagnostic assessment
      const lpUnknown = brain.buildLanguagePracticeContext(knownCtx, { targetLanguage: 'Spanish' });
      const lpUnknownBlock = brain.buildLanguagePracticePromptBlock(lpUnknown);
      assert.equal(lpUnknown.targetLanguage, 'Spanish');
      assert.equal(lpUnknown.knownCefrLevel, 'unknown');
      assert.equal(lpUnknown.requiresAssessment, true);
      assert.ok(lpUnknownBlock.includes('ocenę diagnostyczną'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('4.3 AI Quiz & Flashcard blocks adapt to education level, subject proficiency, mistakes, struggling topics, desired difficulty & goals, while staying empty in transient mode', async () => {
    const { root, identityStore, accountStore, adaptiveEngine, brain } = createTempStage4Env();
    try {
      const uid = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Bartek',
        deviceId: 'dev_bartek_11112222'
      }).user!.id;

      accountStore.saveAccountData(uid, {
        profile: {
          preferredName: 'Bartek',
          educationLevel: 'secondary_lo',
          schoolGrade: 'Klasa 2 LO',
          schoolField: 'Ekonomiczny',
          isPersonalized: true,
          onboardingCompleted: true
        },
        learningPreferences: {
          difficultyLevel: 'medium'
        },
        mistakes: [
          {
            id: 'mist-math-1',
            subject: 'Matematyka',
            topic: 'Funkcja kwadratowa',
            mistakeDescription: 'Mylenie znaku wierzchołka p = -b / 2a',
            frequency: 3,
            resolved: false
          } as any
        ],
        goals: [
          {
            id: 'goal-math-1',
            title: 'Zdać sprawdzian z funkcji kwadratowej na 85%+',
            subject: 'Matematyka',
            completed: false,
            priority: 'high',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          } as any
        ]
      });

      await adaptiveEngine.recordEvents(uid, [
        {
          eventId: 'fc-forget-1',
          type: 'flashcard_forgotten',
          subject: 'Matematyka',
          topic: 'Wyróżnik delta i postać kanoniczna',
          previouslyMastered: true
        },
        {
          eventId: 'quiz-math-1',
          type: 'quiz_completed',
          subject: 'Matematyka',
          topic: 'Funkcja kwadratowa',
          scorePercent: 54,
          difficulty: 'medium'
        }
      ]);

      const quizCtx = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        module: 'quiz',
        subject: 'Matematyka',
        topic: 'Funkcja kwadratowa',
        query: 'Postać kanoniczna'
      });
      const quizBlock = brain.buildQuizPersonalizationBlock(quizCtx, {
        subject: 'Matematyka',
        topic: 'Funkcja kwadratowa',
        desiredDifficulty: 'trudny'
      });

      assert.ok(quizBlock.includes('Klasa 2 LO'));
      assert.ok(quizBlock.includes('Ekonomiczny'));
      assert.ok(quizBlock.includes('Matematyka'));
      assert.ok(quizBlock.includes('Mylenie znaku wierzchołka'));
      assert.ok(quizBlock.includes('Zdać sprawdzian z funkcji kwadratowej'));
      assert.ok(quizBlock.includes('trudny'));

      const fcCtx = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        module: 'flashcards',
        subject: 'Matematyka',
        topic: 'Funkcja kwadratowa'
      });
      const fcBlock = brain.buildFlashcardPersonalizationBlock(fcCtx, {
        subject: 'Matematyka',
        topic: 'Funkcja kwadratowa',
        desiredDifficulty: 'standardowy'
      });
      assert.ok(fcBlock.includes('Matematyka'));
      assert.ok(fcBlock.includes('Mylenie znaku wierzchołka'));

      const transientQuizCtx = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        isTransient: true,
        module: 'quiz',
        subject: 'Matematyka',
        topic: 'Funkcja kwadratowa'
      });
      assert.equal(brain.buildQuizPersonalizationBlock(transientQuizCtx, { subject: 'Matematyka' }), '');
      assert.equal(brain.buildFlashcardPersonalizationBlock(transientQuizCtx, { subject: 'Matematyka' }), '');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('4.4 Tech Support enforces strict privacy (blocks school/educational memories, even tricky substrings) while supplying communication preferences and user-isolated prior troubleshooting history', async () => {
    const { root, identityStore, accountStore, brain, supportStore } = createTempStage4Env();
    try {
      const uidA = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Alicja',
        deviceId: 'dev_alicja_11112222'
      }).user!.id;
      const uidB = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Tomek',
        deviceId: 'dev_tomek_33334444'
      }).user!.id;

      accountStore.saveAccountData(uidA, {
        profile: {
          preferredName: 'Alicja',
          gender: 'female',
          addressForm: 'female',
          educationLevel: 'secondary_lo',
          schoolField: 'Biol-Chem',
          mainSubject: 'Biologia',
          isPersonalized: true,
          onboardingCompleted: true,
          responseLength: 'concise'
        },
        learningPreferences: {
          responseLength: 'concise',
          explanationMethod: 'step_by_step'
        },
        mistakes: [
          {
            id: 'edu-m1',
            subject: 'Matematyka',
            topic: 'Równania kwadratowe',
            mistakeDescription: 'BŁĄD SZKOLNY Z RÓWNAŃ NIE DO TECH SUPPORT',
            frequency: 2,
            resolved: false
          } as any
        ]
      });

      // School memories including tricky keywords ("błąd" and "system słoneczny") MUST be blocked from support
      accountStore.saveUserMemory(uidA, {
        enabled: true,
        memories: [
          {
            id: 'mem-school-1',
            content: 'Często robię błąd znaku w równaniach kwadratowych na lekcji matematyki',
            category: 'mistake_pattern',
            importance: 'high',
            createdAt: new Date().toISOString()
          },
          {
            id: 'mem-school-2',
            content: 'Uczę się o układzie i systemie słonecznym na geografię w klasie 1',
            category: 'knowledge',
            importance: 'medium',
            createdAt: new Date().toISOString()
          },
          {
            id: 'mem-tech-1',
            content: 'Korzystam z laptopa Windows 11 i przeglądarki Chrome',
            category: 'communication',
            importance: 'high',
            createdAt: new Date().toISOString()
          }
        ]
      });

      // Create authorized prior support issues for Alicja and Tomek
      const recA1 = supportStore.createRecord({
        caller: { authenticatedUserId: uidA },
        rawInput: {
          issueDescription: 'Brak dźwięku z mikrofonu po aktualizacji sterownika Realtek',
          contextFields: { deviceOrOs: 'Windows 11 23H2' }
        },
        diagnosis: {
          shortTitle: 'Brak mikrofonu po aktualizacji Windows',
          summaryOfProblem: 'Sterownik audio Realtek wymaga resetu uprawnień prywatności.',
          possibleCauses: [
            {
              cause: 'Zablokowany dostęp do mikrofonu',
              likelihood: 'wysokie',
              description: 'Prywatność Windows blokuje mikrofon w przeglądarce Chrome.',
              steps: [
                {
                  stepNumber: 1,
                  title: 'Sprawdź uprawnienia Chrome',
                  location: 'Ustawienia Windows',
                  action: 'Włącz dostęp aplikacji do mikrofonu',
                  status: 'failed',
                  feedbackNote: 'Suwak był już włączony, problem nie ustąpił'
                }
              ]
            }
          ]
        }
      });
      supportStore.markRecordSaved({ diagnosticId: recA1.diagnosticId, caller: { authenticatedUserId: uidA } });

      supportStore.createRecord({
        caller: { authenticatedUserId: uidB },
        rawInput: { issueDescription: 'Błąd BlueScreen SYSTEM_THREAD Tomek', contextFields: { deviceOrOs: 'Windows 10' } },
        diagnosis: { shortTitle: 'BSOD Tomek', summaryOfProblem: 'Prywatna awaria Tomka' }
      });

      const supportCtx = brain.assembleContextForRequest({
        authenticatedUserId: uidA,
        module: 'support',
        query: 'Mikrofon przestał działać na spotkaniu online'
      });

      assert.equal(supportCtx.relevantMistakes.length, 0);
      assert.equal(supportCtx.relevantSubjectProficiency.length, 0);
      assert.equal(supportCtx.relevantMemories.length, 1);
      assert.ok(supportCtx.relevantMemories[0].content.includes('Windows 11'));

      const priorA = supportStore.listAuthorizedRecords({ authenticatedUserId: uidA }, { limit: 4 });
      assert.equal(priorA.length, 1);
      assert.equal(priorA[0].diagnosticId, recA1.diagnosticId);

      const supportBlock = brain.buildSupportPersonalizationBlock(
        supportCtx,
        summarizeSupportRecordsForPrompt(priorA)
      );

      assert.ok(supportBlock.includes('żeńska forma'));
      assert.ok(supportBlock.includes('Windows 11'));
      assert.ok(supportBlock.includes('Brak mikrofonu po aktualizacji Windows'));
      assert.ok(supportBlock.includes('Suwak był już włączony'));

      // STRICT PRIVACY CHECKS: ZERO school or cross-user leaks
      assert.equal(supportBlock.includes('Biol-Chem'), false);
      assert.equal(supportBlock.includes('Biologia'), false);
      assert.equal(supportBlock.includes('BŁĄD SZKOLNY'), false);
      assert.equal(supportBlock.includes('równaniach kwadratowych'), false);
      assert.equal(supportBlock.includes('słonecznym'), false);
      assert.equal(supportBlock.includes('BSOD Tomek'), false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('4.5 Help & Learning Plan builders adapt to query type, proficiency, mistakes, goals & study schedule', async () => {
    const { root, identityStore, accountStore, adaptiveEngine, brain } = createTempStage4Env();
    try {
      const uid = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Ewa',
        deviceId: 'dev_ewa_11112222'
      }).user!.id;

      accountStore.saveAccountData(uid, {
        profile: {
          preferredName: 'Ewa',
          educationLevel: 'higher',
          schoolField: 'Informatyka',
          isPersonalized: true,
          onboardingCompleted: true
        },
        learningPreferences: {
          responseLength: 'concise',
          explanationMethod: 'step_by_step'
        },
        goals: [
          {
            id: 'g-algo',
            title: 'Zaliczyć egzamin z algorytmów grafowych',
            subject: 'Informatyka',
            completed: false,
            priority: 'high',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          } as any
        ]
      });
      accountStore.saveUserMemory(uid, {
        enabled: true,
        memories: [
          {
            id: 'mem-ewa-1',
            content: 'Preferuję konkretne kroki i pseudokod zamiast długich wstępów',
            category: 'preference',
            importance: 'high',
            createdAt: new Date().toISOString()
          }
        ]
      });

      await adaptiveEngine.recordEvents(uid, [
        { eventId: 'inf-1', type: 'quiz_completed', subject: 'Informatyka', topic: 'Dijkstra', scorePercent: 72, difficulty: 'medium' }
      ]);

      const helpCtx = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        module: 'help',
        subject: 'Informatyka',
        query: 'Jak działa algorytm Dijkstry?'
      });
      const eduHelpBlock = brain.buildHelpPersonalizationBlock(helpCtx, { isEducationalQuery: true });
      const procHelpBlock = brain.buildHelpPersonalizationBlock(helpCtx, { isEducationalQuery: false });

      assert.ok(eduHelpBlock.includes('Informatyka'));
      assert.ok(eduHelpBlock.includes('pseudokod'));
      assert.equal(procHelpBlock.includes('Powiązana biegłość'), false);
      assert.ok(procHelpBlock.includes('pseudokod'));

      const planCtx = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        module: 'learning_plan',
        subject: 'Informatyka',
        topic: 'Grafy'
      });
      const planBlock = brain.buildLearningPlanPersonalizationBlock(planCtx, { subject: 'Informatyka', topic: 'Grafy' });
      assert.ok(planBlock.includes('Zaliczyć egzamin z algorytmów grafowych'));
      assert.ok(planBlock.includes('Informatyka'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('4.6 Frontend aiService & App.tsx forward auth headers, credentials, transient flags & conversationId; backend endpoints invoke personalizationBrain', () => {
    const aiSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/aiService.ts'), 'utf8');
    const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
    const pluginSrc = fs.readFileSync(path.join(process.cwd(), 'viteKerykioPlugin.ts'), 'utf8');

    // streamTutor fixed to send getRequestHeaders(), credentials: 'include', nonPersonalized/transient isolation & conversationId
    const tutorFnStart = aiSrc.indexOf('public async streamTutor(');
    const tutorFnEnd = aiSrc.indexOf('public async generateLearningMaterial(');
    assert.ok(tutorFnStart > 0 && tutorFnEnd > tutorFnStart);
    const tutorFn = aiSrc.slice(tutorFnStart, tutorFnEnd);
    assert.ok(tutorFn.includes('headers: this.getRequestHeaders()'));
    assert.ok(tutorFn.includes("credentials: 'include'"));
    assert.ok(tutorFn.includes('isNonPersonalizedMode()'));
    assert.ok(tutorFn.includes('conversationId: options.conversationId'));
    assert.ok(tutorFn.includes('transient: nonPersonalized'));

    // postJsonWithTimeout, analyzeVision, generateLearningMaterial, generateGoalProposal also send getRequestHeaders() & credentials
    assert.equal(aiSrc.includes("headers: { 'Content-Type': 'application/json' }"), false, 'No raw unauthenticated JSON-only headers should remain in aiService fetch calls');
    assert.ok(appSrc.includes('conversationId: targetConvId'));
    assert.ok(appSrc.includes('conversationId: convId'));

    // Backend wires Stage 4 brain context across remaining modules and Gemini hiddenInstruction
    for (const marker of [
      "qBrainCtx = userPersonalizationBrain.assembleContextForRequest",
      "evalBrainCtx = userPersonalizationBrain.assembleContextForRequest",
      "visionBrainCtx = userPersonalizationBrain.assembleContextForRequest",
      "openEvalBrainCtx = userPersonalizationBrain.assembleContextForRequest",
      "matBrainCtx = userPersonalizationBrain.assembleContextForRequest",
      "refineBrainCtx = userPersonalizationBrain.assembleContextForRequest",
      "deepenBrainCtx = userPersonalizationBrain.assembleContextForRequest",
      "goalBrainCtx = userPersonalizationBrain.assembleContextForRequest",
      "buildLanguagePracticePromptBlock",
      "supportRecordStore.listAuthorizedRecords",
      "buildSupportPersonalizationBlock",
      "recordEvaluationOutcomeSafe",
      "const extraHidden = body.hiddenInstruction"
    ]) {
      assert.ok(pluginSrc.includes(marker), `Expected Stage 4 marker in viteKerykioPlugin.ts: ${marker}`);
    }
  });

  it('4.7 HTTP endpoints return sanitized personalization summary and enforce transient mode without leaking raw memories', async () => {
    const invoke = createFakeMiddlewareInvoke();
    const resTransient = await invoke(
      'GET',
      '/api/personalization/context?module=language_practice&subject=German',
      { 'x-kerykio-transient': '1' }
    );
    assert.equal(resTransient.statusCode, 403);
    assert.equal(resTransient.body?.success, false);

    const resUnauth = await invoke('GET', '/api/personalization/context?module=chat');
    assert.equal(resUnauth.statusCode, 401);
    assert.equal(resUnauth.body?.success, false);

    const { root, identityStore, accountStore, brain } = createTempStage4Env();
    try {
      const uid = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Ola',
        deviceId: 'dev_ola_11112222'
      }).user!.id;
      accountStore.saveAccountData(uid, {
        profile: { preferredName: 'Ola', isPersonalized: true, onboardingCompleted: true }
      });
      accountStore.saveUserMemory(uid, {
        enabled: true,
        memories: [
          {
            id: 'mem-ola-secret',
            content: 'Uczę się języka niemieckiego do matury ustnej',
            category: 'goals',
            importance: 'high',
            createdAt: new Date().toISOString()
          }
        ]
      });

      const transientSummaryCtx = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        isTransient: true,
        module: 'language_practice',
        subject: 'German'
      });
      const safeTransient = brain.buildSafeContextSummary(transientSummaryCtx) as any;
      assert.equal(safeTransient.isPersonalized, false);
      assert.equal(safeTransient.languagePracticeStatus?.requiresAssessment, true);
      assert.equal(safeTransient.languagePracticeStatus?.knownCefrLevel, 'unknown');
      assert.equal(JSON.stringify(safeTransient).includes('matury ustnej'), false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
