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
import { difficultyService } from '../src/services/difficultyService.ts';
import { subjectService } from '../src/services/subjectService.ts';
import { getSessionMode, setSessionMode } from '../src/services/modeIsolation.ts';
import { mergeUserCloudSyncPayload } from '../src/utils/statisticsRange.ts';
import { kerykioApiPlugin } from '../viteKerykioPlugin.ts';

function createTempAdaptiveEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage3-adaptive-'));
  const authDir = path.join(root, 'auth');
  const usersDir = path.join(root, 'users');
  const identityStore = new AccountIdentityStore({ authDir, usersDir });
  const accountStore = new CanonicalAccountStore({ identityStore });
  const engine = new AdaptiveLearningEngine({ accountStore });
  const brain = new UserPersonalizationBrain({ accountStore });
  return { root, identityStore, accountStore, engine, brain };
}

describe('STAGE 3 — Adaptive Learning Intelligence (Domain Separation, Evidence Tiers & Event Updates)', () => {
  it('3.1 Separates proficiency across subjects (Math vs English vs German CEFR) instead of one universal score', async () => {
    const { root, identityStore, accountStore, engine, brain } = createTempAdaptiveEnv();
    try {
      const acc = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Maks',
        deviceId: 'dev_1111222233334444'
      });
      const uid = acc.user!.id;

      accountStore.saveAccountData(uid, {
        profile: {
          preferredName: 'Maks',
          educationLevel: 'secondary_lo',
          isPersonalized: true,
          onboardingCompleted: true
        }
      });

      const res = await engine.recordEvents(uid, [
        // English: strong consistent evidence -> demonstrated advanced
        { eventId: 'e-1', type: 'quiz_completed', subject: 'Język angielski', topic: 'Academic Writing', scorePercent: 90, correctCount: 9, totalQuestions: 10, difficulty: 'hard' },
        { eventId: 'e-2', type: 'quiz_completed', subject: 'Język angielski', topic: 'Reading', scorePercent: 94, correctCount: 15, totalQuestions: 16, difficulty: 'hard' },
        { eventId: 'e-3', type: 'quiz_completed', subject: 'Język angielski', topic: 'Use of English', scorePercent: 92, correctCount: 11, totalQuestions: 12, difficulty: 'hard' },
        // Math: weak evidence + repeated errors -> beginner & needsPractice
        { eventId: 'm-1', type: 'quiz_completed', subject: 'Matematyka', topic: 'Trygonometria', scorePercent: 42, correctCount: 2, totalQuestions: 5, difficulty: 'medium' },
        { eventId: 'm-2', type: 'repeated_difficulty_detected', subject: 'Matematyka', topic: 'Trygonometria', mistakeCount: 3, concepts: ['tożsamości trygonometryczne'] },
        // German Language Practice CEFR proficiency
        { eventId: 'de-1', type: 'language_practice_completed', language: 'German', estimatedCefr: 'B1', fluencyScore: 76, vocabularyIntroduced: ['der Alltag', 'obwohl'], recurringMistakes: ['szyk zdania po weil'], correctionStyle: 'gentle_hint' }
      ]);

      assert.equal(res.persisted, true);
      assert.equal(res.appliedCount, 6);

      const eng = res.subjectProficiency['Język angielski'];
      const math = res.subjectProficiency['Matematyka'];
      const german = res.languageProficiency['German'];

      assert.ok(eng && math && german);
      assert.equal(eng.confidence, 'demonstrated');
      assert.equal(eng.estimatedLevel, 'advanced');
      assert.equal(eng.needsPractice, false);

      assert.equal(math.confidence, 'estimated');
      assert.equal(math.estimatedLevel, 'beginner');
      assert.equal(math.needsPractice, true);
      assert.ok(math.areasRequiringPractice.includes('Trygonometria'));

      assert.equal(german.cefrLevel, 'B1');
      assert.equal(german.confidence, 'estimated');
      assert.deepEqual(german.vocabularyIntroduced, ['der Alltag', 'obwohl']);

      // UserPersonalizationBrain & PersonalizationEngine receive rich domain proficiency
      const ctx = brain.assembleContextForRequest({
        authenticatedUserId: uid,
        module: 'chat',
        subject: 'Matematyka',
        query: 'Wyjaśnij funkcje trygonometryczne'
      });
      const prompt = PersonalizationEngine.buildSystemPrompt(ctx.engineOptions);
      assert.ok(prompt.includes('Matematyka: poziom beginner'));
      assert.ok(prompt.includes('Język angielski: poziom advanced'));
      assert.ok(prompt.includes('do powtórki: Trygonometria'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('3.2 Prevents single-quiz overreaction and requires corroborating evidence for progression & decline', async () => {
    const { root, identityStore, accountStore, engine } = createTempAdaptiveEnv();
    try {
      const acc = identityStore.activateOrLinkUserId({ authenticatedUserId: null, preferredName: 'Lena' });
      const uid = acc.user!.id;
      accountStore.saveAccountData(uid, { profile: { preferredName: 'Lena', isPersonalized: true, onboardingCompleted: true } });

      // Single 100% easy quiz MUST stay 'estimated' and NOT jump to 'advanced'
      const single = await engine.recordEvents(uid, [
        { eventId: 'bio-1', type: 'quiz_completed', subject: 'Biologia', topic: 'Komórka', scorePercent: 100, difficulty: 'easy', correctCount: 5, totalQuestions: 5 }
      ]);
      const bioAfterOne = single.subjectProficiency['Biologia'];
      assert.equal(bioAfterOne.confidence, 'estimated');
      assert.notEqual(bioAfterOne.estimatedLevel, 'advanced');

      // Build up solid demonstrated history (3 more high scores)
      const builtUp = await engine.recordEvents(uid, [
        { eventId: 'bio-2', type: 'quiz_completed', subject: 'Biologia', topic: 'Genetyka', scorePercent: 92, difficulty: 'medium', correctCount: 11, totalQuestions: 12 },
        { eventId: 'bio-3', type: 'quiz_completed', subject: 'Biologia', topic: 'Metabolizm', scorePercent: 95, difficulty: 'hard', correctCount: 19, totalQuestions: 20 }
      ]);
      assert.equal(builtUp.subjectProficiency['Biologia'].confidence, 'demonstrated');
      assert.equal(builtUp.subjectProficiency['Biologia'].estimatedLevel, 'advanced');

      // ONE bad quiz (30%) should NOT crash established learner down to 'beginner'
      const afterSlip = await engine.recordEvents(uid, [
        { eventId: 'bio-4', type: 'quiz_completed', subject: 'Biologia', topic: 'Ekologia', scorePercent: 30, difficulty: 'hard', correctCount: 3, totalQuestions: 10 }
      ]);
      const bioAfterSlip = afterSlip.subjectProficiency['Biologia'];
      assert.notEqual(bioAfterSlip.estimatedLevel, 'beginner');
      assert.ok(bioAfterSlip.proficiencyScore >= 60, `Expected gentle moderation, got ${bioAfterSlip.proficiencyScore}`);
      assert.ok(bioAfterSlip.areasRequiringPractice.includes('Ekologia'));
      assert.equal(bioAfterSlip.trend, 'declining');

      // Conservative CEFR stepping: 1 conflicting session creates pending candidate without immediate jump
      await engine.recordEvents(uid, [
        { eventId: 'lang-1', type: 'language_practice_completed', language: 'English', estimatedCefr: 'B1', fluencyScore: 72 },
        { eventId: 'lang-2', type: 'language_practice_completed', language: 'English', estimatedCefr: 'B2', fluencyScore: 84 }
      ]);
      let profileAfterOneUp = engine.getProficiencyProfile(uid);
      assert.equal(profileAfterOneUp.languageProficiency['English'].cefrLevel, 'B1');

      await engine.recordEvents(uid, [
        { eventId: 'lang-3', type: 'language_practice_completed', language: 'English', estimatedCefr: 'B2', fluencyScore: 86 }
      ]);
      profileAfterOneUp = engine.getProficiencyProfile(uid);
      assert.equal(profileAfterOneUp.languageProficiency['English'].cefrLevel, 'B2');
      assert.equal(profileAfterOneUp.languageProficiency['English'].confidence, 'demonstrated');

      // DifficultyService.recordTopicMastery must NOT jump straight to 'harder' on 1 call
      difficultyService.reset();
      difficultyService.recordQuizMistake('Fizyka', 'Optyka');
      difficultyService.recordTopicMastery('Fizyka', 'Optyka');
      const diffRec = difficultyService.getTopicDifficulty('Fizyka', 'Optyka');
      assert.equal(diffRec?.currentDifficultyModifier, 'standard');
      difficultyService.reset();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('3.3 Handles flashcard_mastered, forgotten-after-mastery, idempotent event deduplication & zero unnecessary writes', async () => {
    const { root, identityStore, accountStore, engine } = createTempAdaptiveEnv();
    try {
      const acc = identityStore.activateOrLinkUserId({ authenticatedUserId: null, preferredName: 'Tomek' });
      const uid = acc.user!.id;
      accountStore.saveAccountData(uid, { profile: { preferredName: 'Tomek', isPersonalized: true, onboardingCompleted: true } });

      const r1 = await engine.recordEvents(uid, [
        { eventId: 'fc-1-m', type: 'flashcard_mastered', subject: 'Historia', topic: 'Dwudziestolecie', cardId: 'c1' },
        { eventId: 'fc-2-m', type: 'flashcard_mastered', subject: 'Historia', topic: 'Dwudziestolecie', cardId: 'c2' },
        { eventId: 'tut-1', type: 'tutor_session_completed', subject: 'Historia', topic: 'Dwudziestolecie', sessionId: 's1', demonstratedUnderstanding: true, durationMinutes: 15 }
      ]);
      assert.equal(r1.persisted, true);
      assert.equal(r1.subjectProficiency['Historia'].masteredFlashcards, 2);

      // Re-sending identical eventIds MUST be idempotent and perform ZERO database writes
      const revBeforeDup = r1.revision;
      const rDup = await engine.recordEvents(uid, [
        { eventId: 'fc-1-m', type: 'flashcard_mastered', subject: 'Historia', topic: 'Dwudziestolecie', cardId: 'c1' },
        { eventId: 'tut-1', type: 'tutor_session_completed', subject: 'Historia', topic: 'Dwudziestolecie', sessionId: 's1', demonstratedUnderstanding: true }
      ]);
      assert.equal(rDup.persisted, false);
      assert.equal(rDup.appliedCount, 0);
      assert.equal(rDup.deduplicatedCount, 2);
      assert.equal(rDup.revision, revBeforeDup);

      // Previously mastered flashcard forgotten -> decrements mastered count & flags topic for review
      const rForgot = await engine.recordEvents(uid, [
        { eventId: 'fc-1-f', type: 'flashcard_forgotten', subject: 'Historia', topic: 'Dwudziestolecie', cardId: 'c1', previouslyMastered: true }
      ]);
      assert.equal(rForgot.persisted, true);
      const hist = rForgot.subjectProficiency['Historia'];
      assert.equal(hist.masteredFlashcards, 1);
      assert.equal(hist.forgottenMasteredFlashcards, 1);
      assert.equal(hist.needsPractice, true);
      assert.ok(hist.areasRequiringPractice.includes('Dwudziestolecie'));

      // Partial client /api/user/sync preserves server-computed proficiency
      const currentAcc = accountStore.loadAccountData(uid);
      const synced = mergeUserCloudSyncPayload(uid, currentAcc, { profile: { preferredName: 'Tomek K.' } }, new Date().toISOString());
      assert.ok(synced.subjectProficiency?.['Historia']);
      assert.equal(synced.subjectProficiency?.['Historia'].forgottenMasteredFlashcards, 1);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('3.4 Enforces Non-Personalized Mode isolation in difficultyService & subjectService and secures backend learning endpoints', async () => {
    const prevMode = getSessionMode();
    try {
      setSessionMode('non_personalized');
      difficultyService.reset();
      difficultyService.recordQuizScore('Chemia', 'Stechiometria', 90);
      difficultyService.recordQuizMistake('Chemia', 'Stechiometria', 'Mol');
      difficultyService.recordTopicMastery('Chemia', 'Stechiometria');
      assert.equal(difficultyService.getAllRecords().length, 0);

      const added = subjectService.addCustomSubject('Kwantowa Chemia Testowa');
      assert.equal(added, false);
      assert.equal(subjectService.getCustomSubjects().length, 0);
    } finally {
      setSessionMode(prevMode);
    }

    const plugin = kerykioApiPlugin() as any;
    const invoke = (method: string, url: string, headers: Record<string, string> = {}) =>
      new Promise<{ statusCode: number; body: any }>((resolve) => {
        let raw = '';
        const req: any = { method, url, headers: { host: 'localhost:5173', ...headers }, socket: { remoteAddress: '127.0.0.1' } };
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

    assert.equal((await invoke('GET', '/api/learning/proficiency')).statusCode, 401);
    assert.equal((await invoke('GET', '/api/learning/proficiency', { 'x-kerykio-transient': '1' })).statusCode, 403);
    assert.equal((await invoke('POST', '/api/learning/events')).statusCode, 401);
    assert.equal((await invoke('POST', '/api/learning/events', { 'x-kerykio-transient': '1' })).statusCode, 403);
  });
});
