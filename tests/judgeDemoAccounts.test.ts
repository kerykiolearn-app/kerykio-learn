import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { generateJudgeDemoBundle } from '../src/server/judgeDemoGenerator.ts';

test('generateJudgeDemoBundle creates 5 distinct, grammatically & mathematically consistent personas', () => {
  const seenKeys = new Set<string>();
  const now = new Date('2026-11-23T18:00:00.000Z');

  for (let i = 0; i < 5; i++) {
    const uid = `KL-UID-TEST000${i}`;
    const bundle = generateJudgeDemoBundle({ userId: uid, now, personaIndex: i });
    seenKeys.add(bundle.personaKey);

    assert.equal(bundle.profile.id, uid);
    assert.equal(bundle.profile.uniqueStudentId, uid);
    assert.equal(bundle.profile.gender, bundle.gender);
    assert.equal(bundle.profile.addressForm, bundle.gender);
    assert.equal(bundle.profile.onboardingCompleted, true);
    assert.equal(bundle.profile.isPersonalized, true);
    assert.equal(bundle.profile.isGuest, false);

    // Wiek spójny z poziomem edukacji
    if (bundle.profile.educationLevel === 'primary_7_8') {
      assert.ok((bundle.profile.age || 0) >= 13 && (bundle.profile.age || 0) <= 15);
    } else if (bundle.profile.educationLevel === 'higher') {
      assert.ok((bundle.profile.age || 0) >= 19 && (bundle.profile.age || 0) <= 25);
    } else {
      assert.ok((bundle.profile.age || 0) >= 16 && (bundle.profile.age || 0) <= 20);
    }

    // Spójność matematyczna planów nauki
    for (const plan of bundle.accountRecord.learningPlans) {
      const expectedPct = Math.round((plan.completedSteps.length / plan.milestones.length) * 100);
      assert.equal(plan.progressPercent, expectedPct);
    }

    // Spójność quizów
    const completedQuizzes = bundle.accountRecord.quizzes.filter((q: any) => q.status === 'completed');
    assert.ok(completedQuizzes.length >= 1);
    for (const quiz of completedQuizzes) {
      const actualCorrect = quiz.questions.filter((q: any) => q.isCorrect === true).length;
      assert.equal(quiz.earnedPoints, actualCorrect);
      assert.equal(quiz.maxPoints, quiz.questions.length);
      const expectedPct = Math.round((actualCorrect / quiz.questions.length) * 100);
      assert.equal(quiz.scorePercentage, expectedPct);
      assert.equal(quiz.score, expectedPct);
    }

    // Spójność fiszek (różne stany: mastered, learning, new)
    const allCards = bundle.accountRecord.flashcards.flatMap((d: any) => d.cards);
    assert.ok(allCards.some((c: any) => c.status === 'mastered'));
    assert.ok(allCards.some((c: any) => c.status === 'learning'));
    assert.ok(allCards.some((c: any) => c.status === 'new'));

    // Spójność statystyk czasowych i progresu
    const events = bundle.accountRecord.statisticsEvents;
    assert.ok(events.length >= 8);
    for (const ev of events) {
      assert.equal(ev.durationSeconds, ev.durationMinutes * 60);
      assert.ok(Date.parse(ev.timestamp) <= now.getTime());
    }

    assert.equal(bundle.accountRecord.progress.completedSessions, events.length);
    assert.equal(bundle.accountRecord.progress.quizzesTaken, completedQuizzes.length);
    assert.ok(bundle.memories.length >= 4);
    assert.ok(bundle.accountRecord.conversations.some((c: any) => c.type === 'chat'));
    assert.ok(bundle.accountRecord.conversations.some((c: any) => c.type === 'tutor'));
    assert.ok(bundle.accountRecord.helpHistory.length >= 1);
    assert.ok(bundle.accountRecord.supportRecords.length >= 1);
  }

  assert.equal(seenKeys.size, 5);
});

test('AccountIdentityStore.createJudgeDemoAccount isolates judge accounts with role judge & fresh tutorial', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-judge-test-'));
  try {
    const authDir = path.join(tmpDir, 'auth');
    const usersDir = path.join(tmpDir, 'users');
    fs.mkdirSync(authDir, { recursive: true });
    fs.mkdirSync(usersDir, { recursive: true });

    const store = new AccountIdentityStore({ authDir, usersDir });
    const judge1 = store.createJudgeDemoAccount({
      preferredName: 'Kacper',
      deviceId: 'dev_111111111111',
      userAgent: 'Mozilla/5.0'
    });
    const judge2 = store.createJudgeDemoAccount({
      preferredName: 'Wiktoria',
      deviceId: 'dev_222222222222',
      userAgent: 'Mozilla/5.0'
    });

    assert.notEqual(judge1.user.id, judge2.user.id);
    assert.notEqual(judge1.token, judge2.token);
    assert.ok(judge1.user.id.startsWith('KL-UID-'));
    assert.equal(judge1.user.accountRole, 'judge');
    assert.equal(judge1.user.isJudgeDemo, true);
    assert.equal(judge1.user.productTutorial?.status, 'not_started');

    const resolved1 = store.resolveSession(judge1.token);
    const resolved2 = store.resolveSession(judge2.token);
    assert.equal(resolved1?.userId, judge1.user.id);
    assert.equal(resolved2?.userId, judge2.user.id);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
