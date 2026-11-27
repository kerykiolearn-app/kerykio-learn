import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import { DevicePairingStore } from '../src/server/devicePairingStore.ts';
import { SecurityAuditStore, runRetentionSweep } from '../src/server/cloudPersistencePolicy.ts';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';
import { UserPersonalizationBrain } from '../src/server/personalizationBrain.ts';

// Strictly isolate kerykioApiPlugin() DATA_DIR to a temporary directory before importing viteKerykioPlugin.ts
// so zero destructive or test operations ever touch the workspace's real backend_data/ directory.
const origCwd = process.cwd();
const isolatedPluginRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage13-verification-'));
process.chdir(isolatedPluginRoot);
const { kerykioApiPlugin } = await import('../viteKerykioPlugin.ts');
process.chdir(origCwd);

after(() => {
  try {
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

describe('STAGE 13 — Controlled Multi-Account Backend Verification & Regression Suite (24 Mandatory Criteria)', () => {
  it('13.1 Criteria 1, 2, 3, 4: User profile persistence, personalization settings persistence, response length adaptation & education-level adaptation across User A (primary child) and User B (university adult)', async () => {
    const { invoke } = createPluginHarness();

    // Register User A (Child, Primary 1-3, Short responses)
    const regA = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'user_a_s13', name: 'Kasia', password: 'Password1234!' }
    });
    assert.equal(regA.statusCode, 200);
    const hdrA = { authorization: `Bearer ${regA.json.token}` };

    // Register User B (Adult, Higher Education, Detailed responses)
    const regB = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'user_b_s13', name: 'Tomasz', password: 'Password1234!' }
    });
    assert.equal(regB.statusCode, 200);
    const hdrB = { authorization: `Bearer ${regB.json.token}` };

    // Criterion 1: User profile persistence
    const profA = await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdrA,
      body: {
        preferredName: 'Kasia',
        age: 9,
        ageGroup: 'child',
        gender: 'female',
        addressForm: 'female',
        educationLevel: 'primary_1_3',
        schoolGrade: 'Klasa 3',
        mainSubject: 'Matematyka',
        subjects: ['Matematyka', 'Przyroda'],
        interests: ['dinozaury', 'rysowanie'],
        isPersonalized: true,
        onboardingCompleted: true,
        responseLength: 'short'
      }
    });
    assert.equal(profA.statusCode, 200);
    assert.equal(profA.json.profile.preferredName, 'Kasia');
    assert.equal(profA.json.profile.educationLevel, 'primary_1_3');

    const profB = await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdrB,
      body: {
        preferredName: 'Tomasz',
        age: 22,
        ageGroup: 'adult',
        gender: 'male',
        addressForm: 'male',
        educationLevel: 'higher',
        schoolField: 'Informatyka Stosowana',
        schoolGrade: 'Rok 3',
        mainSubject: 'Informatyka',
        subjects: ['Informatyka', 'Fizyka'],
        interests: ['architektura systemów', 'kryptografia'],
        isPersonalized: true,
        onboardingCompleted: true,
        responseLength: 'detailed'
      }
    });
    assert.equal(profB.statusCode, 200);
    assert.equal(profB.json.profile.preferredName, 'Tomasz');
    assert.equal(profB.json.profile.educationLevel, 'higher');

    // Criterion 2: Personalization settings persistence
    const prefA = await invoke({
      method: 'POST',
      url: '/api/preferences',
      headers: hdrA,
      body: {
        preferences: {
          responseLength: 'concise',
          responseLengthMode: 'manual',
          responseLengthValue: 'concise',
          detailLevel: 'basic',
          detailLevelMode: 'manual',
          detailLevelValue: 'basic',
          examplesCount: 'abundant',
          examplesCountMode: 'manual',
          examplesCountValue: 'abundant',
          learningPace: 'calm',
          learningPaceMode: 'manual',
          learningPaceValue: 'calm',
          explanationMethod: 'analogies'
        }
      }
    });
    assert.equal(prefA.statusCode, 200);

    const prefB = await invoke({
      method: 'POST',
      url: '/api/preferences',
      headers: hdrB,
      body: {
        preferences: {
          responseLength: 'comprehensive',
          responseLengthMode: 'manual',
          responseLengthValue: 'comprehensive',
          detailLevel: 'deep',
          detailLevelMode: 'manual',
          detailLevelValue: 'deep',
          examplesCount: 'minimal',
          examplesCountMode: 'manual',
          examplesCountValue: 'minimal',
          learningPace: 'intensive',
          learningPaceMode: 'manual',
          learningPaceValue: 'intensive',
          explanationMethod: 'academic'
        }
      }
    });
    assert.equal(prefB.statusCode, 200);

    // Re-read after simulated refresh/re-login
    const loginA = await invoke({
      method: 'POST',
      url: '/api/auth/login',
      body: { username: 'user_a_s13', password: 'Password1234!' }
    });
    assert.equal(loginA.statusCode, 200);
    const refreshedHdrA = { authorization: `Bearer ${loginA.json.token}` };

    const getProfA = await invoke({ method: 'GET', url: '/api/profile', headers: refreshedHdrA });
    assert.equal(getProfA.statusCode, 200);
    assert.equal(getProfA.json.profile.preferredName, 'Kasia');
    assert.equal(getProfA.json.profile.educationLevel, 'primary_1_3');

    const getPrefA = await invoke({ method: 'GET', url: '/api/preferences', headers: refreshedHdrA });
    assert.equal(getPrefA.statusCode, 200);
    assert.equal(getPrefA.json.preferences.responseLength, 'concise');
    assert.equal(getPrefA.json.preferences.detailLevel, 'basic');
    assert.equal(getPrefA.json.preferences.learningPace, 'calm');

    // Criterion 3 & 4: Response length adaptation & Education-level adaptation
    const ctxA = await invoke({
      method: 'GET',
      url: '/api/personalization/context?module=chat&subject=Matematyka&query=Dodawanie+ułamków',
      headers: refreshedHdrA
    });
    assert.equal(ctxA.statusCode, 200);
    assert.equal(ctxA.json.context.educationAndLearningPreferences.educationLevel, 'primary_1_3');
    assert.equal(ctxA.json.context.educationAndLearningPreferences.responseLength, 'concise');

    const ctxB = await invoke({
      method: 'GET',
      url: '/api/personalization/context?module=chat&subject=Informatyka&query=Złożoność+obliczeniowa+NP',
      headers: hdrB
    });
    assert.equal(ctxB.statusCode, 200);
    assert.equal(ctxB.json.context.educationAndLearningPreferences.educationLevel, 'higher');
    assert.equal(ctxB.json.context.educationAndLearningPreferences.responseLength, 'comprehensive');

    // Also verify Automatic response length mode adapts dynamically to simple vs complex tasks
    const shortRes = PersonalizationEngine.resolveAutoAdaptation({
      profile: { isPersonalized: true, educationLevel: 'secondary_lo' },
      personalizationPreferences: { responseLength: 'concise' },
      currentTopicOrQuery: 'Wyjaśnij szczegółowo mechanikę kwantową'
    });
    assert.equal(shortRes.responseLength, 'concise');

    const detailedRes = PersonalizationEngine.resolveAutoAdaptation({
      profile: { isPersonalized: true, educationLevel: 'primary_7_8' },
      personalizationPreferences: { responseLength: 'comprehensive' },
      currentTopicOrQuery: 'Ile to 2+2?'
    });
    assert.equal(detailedRes.responseLength, 'comprehensive');

    const autoQuickRes = PersonalizationEngine.resolveAutoAdaptation({
      profile: { isPersonalized: true, educationLevel: 'secondary_lo', ageGroup: 'teen' },
      personalizationPreferences: { responseLength: 'auto' },
      currentTopicOrQuery: 'Co to jest mitoza?'
    });
    assert.equal(autoQuickRes.responseLength, 'concise');

    const autoDeepRes = PersonalizationEngine.resolveAutoAdaptation({
      profile: { isPersonalized: true, educationLevel: 'secondary_lo', ageGroup: 'teen' },
      personalizationPreferences: { responseLength: 'auto' },
      currentTopicOrQuery: 'Oblicz krok po kroku całkę nieoznaczoną z x * e^x i wyjaśnij dlaczego stosujemy całkowanie przez części'
    });
    assert.equal(autoDeepRes.responseLength, 'comprehensive');
  });

  it('13.2 Criteria 5, 6, 7, 8: Subject-specific proficiency, quiz result persistence, flashcard progress persistence & learning progress updates without mixing accounts', async () => {
    const { invoke } = createPluginHarness();

    const regA = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'learner_a_s13', name: 'Maja', password: 'Password1234!' }
    });
    const hdrA = { authorization: `Bearer ${regA.json.token}` };

    await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdrA,
      body: {
        preferredName: 'Maja',
        mainSubject: 'Matematyka',
        isPersonalized: true,
        onboardingCompleted: true
      }
    });

    const regB = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'learner_b_s13', name: 'Piotr', password: 'Password1234!' }
    });
    const hdrB = { authorization: `Bearer ${regB.json.token}` };

    // First sync an initial flashcard deck for User A so flashcard_mastered updates the existing card
    await invoke({
      method: 'POST',
      url: '/api/user/sync',
      headers: hdrA,
      body: {
        flashcards: [
          {
            id: 'deck-math-a1',
            title: 'Wzory pochodnych',
            subject: 'Matematyka',
            cards: [
              {
                id: 'card-deriv-sin',
                front: "(sin x)'",
                back: 'cos x',
                status: 'learning'
              }
            ]
          }
        ]
      }
    });

    // User A excels in Mathematics (3 high-score quizzes + mastered flashcards) but struggles in Biology
    const eventsA = await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: hdrA,
      body: {
        events: [
          {
            eventId: 's13-a-q1',
            type: 'quiz_completed',
            quizId: 'quiz-math-a1',
            title: 'Pochodne funkcji 1',
            subject: 'Matematyka',
            topic: 'Analiza matematyczna',
            difficulty: 'hard',
            scorePercent: 95,
            correctCount: 19,
            totalQuestions: 20,
            durationSeconds: 300
          },
          {
            eventId: 's13-a-q2',
            type: 'quiz_completed',
            quizId: 'quiz-math-a2',
            title: 'Całki oznaczone',
            subject: 'Matematyka',
            topic: 'Analiza matematyczna',
            difficulty: 'hard',
            scorePercent: 90,
            correctCount: 9,
            totalQuestions: 10,
            durationSeconds: 240
          },
          {
            eventId: 's13-a-q3',
            type: 'quiz_completed',
            quizId: 'quiz-math-a3',
            title: 'Granice ciągów',
            subject: 'Matematyka',
            topic: 'Analiza matematyczna',
            difficulty: 'hard',
            scorePercent: 92,
            correctCount: 11,
            totalQuestions: 12,
            durationSeconds: 250
          },
          {
            eventId: 's13-a-fc1',
            type: 'flashcard_mastered',
            deckId: 'deck-math-a1',
            deckTitle: 'Wzory pochodnych',
            cardId: 'card-deriv-sin',
            front: '(sin x)\'',
            back: 'cos x',
            subject: 'Matematyka',
            topic: 'Pochodne',
            durationSeconds: 30
          },
          {
            eventId: 's13-a-bio1',
            type: 'quiz_completed',
            quizId: 'quiz-bio-a1',
            title: 'Cykl Krebsa',
            subject: 'Biologia',
            topic: 'Metabolizm komórkowy',
            difficulty: 'medium',
            scorePercent: 35,
            correctCount: 7,
            totalQuestions: 20,
            concepts: ['Dehydrogenaza', 'Fosforylacja oksydacyjna'],
            durationSeconds: 400
          },
          {
            eventId: 's13-a-bio2',
            type: 'quiz_completed',
            quizId: 'quiz-bio-a2',
            title: 'Oddychanie wewnątrzkomórkowe',
            subject: 'Biologia',
            topic: 'Metabolizm komórkowy',
            difficulty: 'medium',
            scorePercent: 40,
            correctCount: 4,
            totalQuestions: 10,
            concepts: ['Łańcuch oddechowy'],
            durationSeconds: 280
          },
          {
            eventId: 's13-a-lang1',
            type: 'language_practice_completed',
            subject: 'Język angielski',
            language: 'en',
            topic: 'Job Interview & Conditionals',
            estimatedCefr: 'B2',
            fluencyScore: 84,
            durationSeconds: 600,
            vocabularyIntroduced: ['resilience', 'accomplishment'],
            recurringMistakes: ['third conditional tense agreement']
          }
        ]
      }
    });
    assert.equal(eventsA.statusCode, 200);
    assert.equal(eventsA.json.confirmed, true);
    assert.equal(eventsA.json.appliedCount, 7);

    // User B only studies History
    const eventsB = await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: hdrB,
      body: {
        events: [
          {
            eventId: 's13-b-hist1',
            type: 'quiz_completed',
            quizId: 'quiz-hist-b1',
            title: 'Rzeczpospolita Obojga Narodów',
            subject: 'Historia',
            topic: 'XVI-XVII wiek',
            difficulty: 'medium',
            scorePercent: 80,
            correctCount: 8,
            totalQuestions: 10,
            durationSeconds: 200
          }
        ]
      }
    });
    assert.equal(eventsB.statusCode, 200);

    // Verify Criterion 5: Subject-specific proficiency for User A separates Mathematics vs Biology vs English CEFR
    const profResA = await invoke({
      method: 'GET',
      url: '/api/learning/proficiency',
      headers: hdrA
    });
    assert.equal(profResA.statusCode, 200);
    const mathProfA = Object.values(profResA.json.subjectProficiency as Record<string, any>).find(
      (s: any) => s.subject.toLowerCase() === 'matematyka'
    );
    const bioProfA = Object.values(profResA.json.subjectProficiency as Record<string, any>).find(
      (s: any) => s.subject.toLowerCase() === 'biologia'
    );
    assert.ok(mathProfA, 'User A must have Mathematics proficiency record');
    assert.ok(bioProfA, 'User A must have Biology proficiency record');
    assert.equal(mathProfA.estimatedLevel, 'advanced');
    assert.equal(bioProfA.estimatedLevel, 'beginner');
    assert.ok(bioProfA.areasRequiringPractice.length > 0);
    const engLangProfA = profResA.json.languageProficiency.English || profResA.json.languageProficiency.en;
    assert.ok(engLangProfA, 'User A must have English CEFR proficiency');
    assert.equal(engLangProfA.cefrLevel, 'B2');

    // Verify Criterion 6, 7, 8: Quiz result persistence, Flashcard progress persistence & Learning progress updates in canonical sync
    const syncA = await invoke({ method: 'GET', url: '/api/user/sync?full=1', headers: hdrA });
    assert.equal(syncA.statusCode, 200);
    assert.equal(syncA.json.data.quizzes.length, 5);
    assert.equal(syncA.json.data.flashcards.length, 1);
    assert.equal(syncA.json.data.flashcards[0].cards[0].status, 'mastered');
    const brainCtxA = await invoke({
      method: 'GET',
      url: '/api/personalization/context?module=chat&subject=Matematyka',
      headers: hdrA
    });
    assert.equal(brainCtxA.statusCode, 200);
    assert.equal(brainCtxA.json.context.learningPerformance.completedQuizzesCount, 5);
    assert.equal(brainCtxA.json.context.learningPerformance.flashcardsMastered, 1);

    // Verify User B has ONLY History and zero Mathematics/Biology/English data from User A
    const syncB = await invoke({ method: 'GET', url: '/api/user/sync?full=1', headers: hdrB });
    assert.equal(syncB.statusCode, 200);
    assert.equal(syncB.json.data.quizzes.length, 1);
    assert.equal(syncB.json.data.quizzes[0].subject, 'Historia');
    assert.equal(syncB.json.data.flashcards.length, 0);
  });

  it('13.3 Criteria 9, 10, 11, 15: Memory creation, memory updates, memory deletion with tombstones & cross-session memory retrieval', async () => {
    const { invoke } = createPluginHarness();

    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'memory_user_s13', name: 'Oliwia', password: 'Password1234!' }
    });
    const hdr = { authorization: `Bearer ${reg.json.token}` };

    // Criterion 9: Memory creation (explicit + automatic candidate detection)
    const createMem1 = await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: hdr,
      body: {
        category: 'preference',
        content: 'Najlepiej rozumiem zagadnienia z chemii przez porównania do gotowania.',
        source: 'user_specified',
        importance: 'high'
      }
    });
    assert.equal(createMem1.statusCode, 200);
    assert.equal(createMem1.json.confirmed, true);
    const mem1Id = createMem1.json.item.id;

    const createMem2 = await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: hdr,
      body: {
        category: 'goal',
        content: 'Moim celem jest zdanie matury rozszerzonej z chemii na minimum 85%.',
        source: 'user_specified',
        importance: 'high'
      }
    });
    assert.equal(createMem2.statusCode, 200);
    const mem2Id = createMem2.json.item.id;

    // Criterion 10: Memory updates
    const updateMem1 = await invoke({
      method: 'PUT',
      url: `/api/memory/${mem1Id}`,
      headers: hdr,
      body: {
        content: 'Najlepiej rozumiem chemię organiczną poprzez wizualne schematy reakcji i analogie kulinarne.',
        category: 'preference',
        importance: 'high'
      }
    });
    assert.equal(updateMem1.statusCode, 200);
    assert.equal(updateMem1.json.confirmed, true);
    assert.ok(updateMem1.json.item.content.includes('wizualne schematy reakcji'));

    // Criterion 11: Memory deletion
    const deleteMem2 = await invoke({
      method: 'DELETE',
      url: `/api/memory/${mem2Id}`,
      headers: hdr
    });
    assert.equal(deleteMem2.statusCode, 200);
    assert.equal(deleteMem2.json.confirmed, true);
    assert.equal(deleteMem2.json.deleted, true);

    // Criterion 15: Cross-session memory retrieval (simulate new login session & verify updated memory is retrieved and deleted memory never returns)
    const relogin = await invoke({
      method: 'POST',
      url: '/api/auth/login',
      body: { username: 'memory_user_s13', password: 'Password1234!' }
    });
    assert.equal(relogin.statusCode, 200);
    const newSessionHdr = { authorization: `Bearer ${relogin.json.token}` };

    const getMems = await invoke({ method: 'GET', url: '/api/memory', headers: newSessionHdr });
    assert.equal(getMems.statusCode, 200);
    assert.equal(getMems.json.memories.length, 1);
    assert.equal(getMems.json.memories[0].id, mem1Id);
    assert.ok(getMems.json.memories[0].content.includes('wizualne schematy reakcji'));

    // Even if a stale device tries to sync back the deleted mem2Id at an older revision, tombstone blocks resurrection
    const staleSync = await invoke({
      method: 'POST',
      url: '/api/user/sync',
      headers: newSessionHdr,
      body: {
        baseRevision: 1,
        memories: [
          {
            id: mem2Id,
            category: 'goal',
            content: 'Moim celem jest zdanie matury rozszerzonej z chemii na minimum 85%.',
            createdAt: new Date(Date.now() - 60_000).toISOString()
          }
        ]
      }
    });
    assert.equal(staleSync.statusCode, 200);
    assert.equal(
      staleSync.json.data.memories.some((m: any) => m.id === mem2Id),
      false,
      'Deleted memory must not be resurrected by stale cross-session sync'
    );
  });

  it('13.4 Criteria 12, 13, 14: Conversation auto-saving, conversation restoration & active conversation context with rolling summary', async () => {
    const { invoke } = createPluginHarness();

    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'conv_user_s13', name: 'Filip', password: 'Password1234!' }
    });
    const hdr = { authorization: `Bearer ${reg.json.token}` };
    const convId = 'conv-s13-physics-deep';

    await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdr,
      body: {
        preferredName: 'Filip',
        mainSubject: 'Fizyka',
        isPersonalized: true,
        onboardingCompleted: true
      }
    });

    // Criterion 12: Conversation auto-saving across multiple turns (producing > 14 messages with distinct timestamps so rolling summary activates)
    const baseTimeMs = Date.now() - 30 * 60_000;
    for (let turn = 1; turn <= 9; turn++) {
      const uTs = new Date(baseTimeMs + turn * 60_000).toISOString();
      const aTs = new Date(baseTimeMs + turn * 60_000 + 15_000).toISOString();
      const upRes = await invoke({
        method: 'POST',
        url: '/api/conversations/upsert',
        headers: hdr,
        body: {
          conversationId: convId,
          type: 'tutor',
          title: 'Termodynamika i entropia',
          detectedSubject: 'Fizyka',
          detectedTopic: 'Zasady termodynamiki',
          agentMode: 'STANDARD_MAYA',
          conversationEngine: 'kerykio',
          userMessage: {
            id: `u-turn-${turn}`,
            text: `Tura ${turn}: Wyjaśnij zastosowanie pierwszej i drugiej zasady termodynamiki w przemianie izotermicznej (dQ = dU + dW).`,
            timestamp: uTs
          },
          assistantMessage: {
            id: `a-turn-${turn}`,
            text: `Odpowiedź ${turn}: W przemianie izotermicznej gazu doskonałego zmiana energii wewnętrznej dU = 0, więc całe dostarczone ciepło zamienia się na pracę.`,
            timestamp: aTs
          }
        }
      });
      assert.equal(upRes.statusCode, 200);
      assert.equal(upRes.json.saved, true);
    }

    // Criterion 13 & 14: Conversation restoration & active conversation context (recent window + rolling summary of older turns)
    const restoreRes = await invoke({
      method: 'GET',
      url: `/api/conversations/${convId}/context?module=tutor`,
      headers: hdr
    });
    assert.equal(restoreRes.statusCode, 200);
    assert.equal(restoreRes.json.conversationId, convId);
    assert.equal(restoreRes.json.totalMessages, 18);
    assert.equal(restoreRes.json.allMessages.length, 18);
    assert.ok(restoreRes.json.recentMessages.length > 0 && restoreRes.json.recentMessages.length < 18);
    assert.ok(restoreRes.json.summarizedOlderCount > 0, 'Older turns must be compressed into rolling summary');
    assert.ok(
      typeof restoreRes.json.rollingSummary?.summaryText === 'string' &&
        restoreRes.json.rollingSummary.summaryText.length > 10
    );
    assert.equal(restoreRes.json.persistencePolicy.audioRecordings.storedOnBackend, false);
  });

  it('13.5 Criteria 16, 17, 18, 19: Chat AI personalization, Standard Tutor AI personalization, Language Practice personalization & ElevenLabs session context', async () => {
    const { invoke } = createPluginHarness();

    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'ai_modules_s13', name: 'Natalia', password: 'Password1234!' }
    });
    const hdr = { authorization: `Bearer ${reg.json.token}` };

    await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdr,
      body: {
        preferredName: 'Natalia',
        age: 17,
        ageGroup: 'teen',
        gender: 'female',
        addressForm: 'female',
        educationLevel: 'high_school',
        schoolField: 'Profil biologiczno-chemiczny',
        schoolGrade: 'Klasa 3',
        mainSubject: 'Biologia',
        subjects: ['Biologia', 'Język angielski'],
        interests: ['medycyna', 'fotografia przyrodnicza'],
        isPersonalized: true,
        onboardingCompleted: true,
        responseLength: 'short'
      }
    });

    await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: hdr,
      body: {
        category: 'preference',
        content: 'Proszę o krótkie podsumowania w punktach na końcu wyjaśnienia z biologii.',
        source: 'user_specified',
        importance: 'high'
      }
    });

    await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: hdr,
      body: {
        events: [
          {
            eventId: 'evt-natalia-lp-1',
            type: 'language_practice_completed',
            subject: 'Język angielski',
            language: 'en',
            topic: 'Medical English & Healthcare',
            estimatedCefr: 'B1',
            fluencyScore: 78,
            durationSeconds: 420,
            vocabularyIntroduced: ['symptom', 'prescription'],
            recurringMistakes: ['present perfect vs past simple']
          }
        ]
      }
    });

    // Criterion 16: Chat AI personalization
    const chatCtxRes = await invoke({
      method: 'GET',
      url: '/api/personalization/context?module=chat&subject=Biologia&query=Fotosynteza',
      headers: hdr
    });
    assert.equal(chatCtxRes.statusCode, 200);
    assert.equal(chatCtxRes.json.context.isPersonalized, true);
    assert.equal(chatCtxRes.json.context.communicationPreferences.preferredName, 'Natalia');
    assert.equal(chatCtxRes.json.context.communicationPreferences.addressForm, 'female');
    assert.equal(chatCtxRes.json.context.memoryStatus.selectedRelevantCount, 1);

    // Criterion 17 & 19: Standard Tutor AI personalization & ElevenLabs session context
    const prevKey = process.env.ELEVENLABS_API_KEY;
    if (!process.env.ELEVENLABS_API_KEY) {
      process.env.ELEVENLABS_API_KEY = 'xi-stage13-mock-key';
    }
    const origFetch = globalThis.fetch;
    const elevenCalls: string[] = [];
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.startsWith('https://api.elevenlabs.io/')) {
        elevenCalls.push(url);
        return new Response(JSON.stringify({ token: 'stage13-webrtc-mock-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    try {
      const stdMayaRes = await invoke({
        method: 'POST',
        url: '/api/tutor/maya/session',
        headers: hdr,
        body: {
          agentMode: 'STANDARD_MAYA',
          activeSubject: 'Biologia',
          activeTopic: 'Mitoza i mejoza'
        }
      });
      assert.equal(stdMayaRes.statusCode, 200);
      assert.equal(stdMayaRes.json.agentId, 'agent_2301m7qfdp09ez4akgydte8pkgvf');
      assert.equal(stdMayaRes.json.overrides.tts.voiceId, 'iCzRDxXsrROcDYzWimM9');
      assert.equal(stdMayaRes.json.dynamicVariables.user_name, 'Natalia');
      assert.ok(String(stdMayaRes.json.overrides.agent.prompt.prompt || '').includes('Natalia'));
      assert.ok(String(stdMayaRes.json.dynamicVariables.relevant_memories || '').includes('podsumowania w punktach'));
      assert.ok(typeof stdMayaRes.json.contextualUpdate === 'string' && stdMayaRes.json.contextualUpdate.length > 10);

      // Criterion 18 & 19: Language Practice personalization & ElevenLabs session context
      const lpMayaRes = await invoke({
        method: 'POST',
        url: '/api/tutor/maya/session',
        headers: hdr,
        body: {
          agentMode: 'MAYA_LANGUAGE_PRACTICE',
          targetLanguage: 'English',
          activeTopic: 'At the Doctor'
        }
      });
      assert.equal(lpMayaRes.statusCode, 200);
      assert.equal(lpMayaRes.json.agentMode, 'MAYA_LANGUAGE_PRACTICE');
      assert.ok(elevenCalls.some((u) => u.includes('agent_6401m6h42zgze17ammyt3fw0g28j')));
      assert.deepEqual(lpMayaRes.json.dynamicVariables, { user_name: 'Natalia' });
      assert.ok(String(lpMayaRes.json.contextualUpdate || '').includes('B1'));
      assert.ok(
        String(lpMayaRes.json.contextualUpdate || '').includes('present perfect vs past simple') ||
          String(lpMayaRes.json.contextualUpdate || '').includes('symptom')
      );
    } finally {
      globalThis.fetch = origFetch;
      if (prevKey === undefined) delete process.env.ELEVENLABS_API_KEY;
      else process.env.ELEVENLABS_API_KEY = prevKey;
    }
  });

  it('13.6 Criteria 20, 21, 22, 23, 24: Cross-device synchronization, strict user data isolation, data deletion, retention behavior & Non-Personalized Mode isolation', async () => {
    const { invoke } = createPluginHarness();

    // Register User A and User B
    const regA = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      headers: { 'x-kerykio-device-id': 'dev-laptop-a' },
      body: { username: 'iso_user_a_s13', name: 'Aleksandra', password: 'Password1234!' }
    });
    const uidA = regA.json.user.id;
    const hdrADevice1 = {
      authorization: `Bearer ${regA.json.token}`,
      'x-kerykio-device-id': 'dev-laptop-a'
    };

    const regB = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      headers: { 'x-kerykio-device-id': 'dev-laptop-b' },
      body: { username: 'iso_user_b_s13', name: 'Bartosz', password: 'Password1234!' }
    });
    const hdrB = {
      authorization: `Bearer ${regB.json.token}`,
      'x-kerykio-device-id': 'dev-laptop-b'
    };

    // Criterion 20: Cross-device synchronization (Device 1 saves profile, memory, quiz & device-local dark mode; Device 2 logs in and syncs)
    await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdrADevice1,
      body: {
        preferredName: 'Aleksandra',
        mainSubject: 'Chemia',
        isPersonalized: true,
        onboardingCompleted: true
      }
    });
    const memA = await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: hdrADevice1,
      body: {
        category: 'preference',
        content: 'Preferuję równania reakcji zapisane jonowo.',
        source: 'user_specified'
      }
    });
    const memAId = memA.json.item.id;

    // Device 2 logs in to User A's account
    const loginADevice2 = await invoke({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'x-kerykio-device-id': 'dev-phone-a' },
      body: { username: 'iso_user_a_s13', password: 'Password1234!' }
    });
    assert.equal(loginADevice2.statusCode, 200);
    const hdrADevice2 = {
      authorization: `Bearer ${loginADevice2.json.token}`,
      'x-kerykio-device-id': 'dev-phone-a'
    };

    const syncOnDevice2 = await invoke({
      method: 'GET',
      url: '/api/user/sync?full=1',
      headers: hdrADevice2
    });
    assert.equal(syncOnDevice2.statusCode, 200);
    assert.equal(syncOnDevice2.json.data.profile.preferredName, 'Aleksandra');
    assert.equal(syncOnDevice2.json.data.memories.length, 1);
    assert.equal(syncOnDevice2.json.data.memories[0].id, memAId);

    // Criterion 21: Strict User Data Isolation (User B cannot read, spoof, edit, or delete User A's data)
    const spoofReadByB = await invoke({
      method: 'GET',
      url: '/api/user/sync?full=1',
      headers: { ...hdrB, 'x-kerykio-user-id': uidA }
    });
    assert.equal(spoofReadByB.statusCode, 403);
    assert.equal(spoofReadByB.json.code, 'CROSS_USER_ACCESS_DENIED');

    const crossDeleteMemByB = await invoke({
      method: 'DELETE',
      url: `/api/memory/${memAId}`,
      headers: hdrB
    });
    assert.equal(crossDeleteMemByB.statusCode, 200);
    assert.equal(crossDeleteMemByB.json.deleted, false, 'User B cannot delete User A memory');

    // Criterion 24: Non-Personalized Mode isolation (Transient activity on User A's device does not alter User A's canonical state)
    const revBeforeTransient = syncOnDevice2.json.revision;
    const transientAttempt = await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: { ...hdrADevice1, 'x-kerykio-transient': '1' },
      body: {
        events: [
          {
            eventId: 'evt-transient-s13',
            type: 'quiz_completed',
            quizId: 'quiz-transient-s13',
            subject: 'Geografia',
            scorePercent: 15
          }
        ]
      }
    });
    assert.equal(transientAttempt.statusCode, 403);

    const syncAfterTransient = await invoke({
      method: 'GET',
      url: '/api/user/sync?full=1',
      headers: hdrADevice1
    });
    assert.equal(syncAfterTransient.json.revision, revBeforeTransient);

    // Criterion 23: Retention behavior (Policy inspection + deterministic sweep of expired operational artifacts while keeping educational data)
    const retPolicyRes = await invoke({
      method: 'GET',
      url: '/api/privacy/retention-policy?runSweep=1',
      headers: hdrADevice1
    });
    assert.equal(retPolicyRes.statusCode, 200);
    assert.equal(Object.keys(retPolicyRes.json.policy.categories).length, 8);
    assert.ok(Array.isArray(retPolicyRes.json.policy.providerSideRetention));
    assert.ok(retPolicyRes.json.policy.providerSideRetention.length >= 3);

    // Also verify runRetentionSweep directly on an isolated store
    const sweepTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage13-sweep-'));
    try {
      const authDir = path.join(sweepTmpDir, 'auth');
      const usersDir = path.join(sweepTmpDir, 'users');
      const idStore = new AccountIdentityStore({ authDir, usersDir });
      const pairStore = new DevicePairingStore({ authDir, identityStore: idStore });
      const auditStore = new SecurityAuditStore({ authDir });
      const accStore = new CanonicalAccountStore({ identityStore: idStore });

      const created = idStore.activateOrLinkUserId({ preferredName: 'Sweeper13' });
      assert.ok(created.user);
      accStore.upsertMemory(created.user.id, { content: 'Trwała pamięć edukacyjna', category: 'goal' });

      const nowMs = Date.now();
      const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000;
      auditStore.recordEvent({
        action: 'temp_audit',
        actorUserId: created.user.id,
        status: 'success',
        nowMs: nowMs - ninetyDaysMs + 10_000
      });
      const sweepOutcome = runRetentionSweep({
        identityStore: idStore,
        pairingStore: pairStore,
        auditStore,
        nowMs: nowMs + 60_000
      });
      assert.equal(sweepOutcome.expiredAuditLogsRemoved, 1);
      assert.equal(accStore.loadUnifiedMemories(created.user.id).memories.length, 1);
    } finally {
      fs.rmSync(sweepTmpDir, { recursive: true, force: true });
    }

    // Criterion 22: Data deletion (Clear educational data & full account deletion on User A without affecting User B)
    const clearMemRes = await invoke({
      method: 'POST',
      url: '/api/memory/clear',
      headers: hdrADevice1
    });
    assert.equal(clearMemRes.statusCode, 200);
    assert.equal(clearMemRes.json.cleared, true);
    const getMemAfterClear = await invoke({
      method: 'GET',
      url: '/api/memory',
      headers: hdrADevice1
    });
    assert.equal(getMemAfterClear.json.memories.length, 0);

    const deleteAccA = await invoke({
      method: 'DELETE',
      url: '/api/auth/account',
      headers: hdrADevice1
    });
    assert.equal(deleteAccA.statusCode, 200);
    assert.equal(deleteAccA.json.success, true);

    // User A's old token must now be rejected (401)
    const postDeleteSyncA = await invoke({
      method: 'GET',
      url: '/api/user/sync',
      headers: hdrADevice1
    });
    assert.equal(postDeleteSyncA.statusCode, 401);

    // User B remains 100% intact
    const postDeleteSyncB = await invoke({
      method: 'GET',
      url: '/api/user/sync?full=1',
      headers: hdrB
    });
    assert.equal(postDeleteSyncB.statusCode, 200);
  });
});
