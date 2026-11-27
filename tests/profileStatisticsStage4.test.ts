import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, beforeEach } from 'node:test';
import { statisticsService, registerStatisticsEcosystem } from '../src/services/statisticsService.ts';
import { activityService } from '../src/services/activityService.ts';
import { ecosystemService } from '../src/services/ecosystemService.ts';
import { formatLocalDateKey, shiftLocalDateKey, getUserTimeZone } from '../src/utils/statisticsRange.ts';

const store: Record<string, string> = {};
const mockStorage = {
  getItem: (k: string) => (k in store ? store[k] : null),
  setItem: (k: string, v: string) => {
    store[k] = String(v);
  },
  removeItem: (k: string) => {
    delete store[k];
  },
  clear: () => {
    for (const k of Object.keys(store)) delete store[k];
  }
};
(globalThis as any).localStorage = mockStorage;
(globalThis as any).window = { localStorage: mockStorage };

function ensureMockStorage() {
  mockStorage.clear();
}

describe('Stage 4: Statistics Overview, Average Session Duration & Metric Definitions', () => {
  beforeEach(() => {
    ensureMockStorage();
    statisticsService.reset();
    ecosystemService.reset();
    activityService.reset();
    registerStatisticsEcosystem(ecosystemService);
  });

  it('1. Keeps Number of Sessions, Total Learning Time and Average Session Duration separate without counting 0s flashcard clicks', () => {
    // 1 Tutor session (10 min = 600s)
    statisticsService.recordEvent({
      type: 'tutor',
      durationSeconds: 600,
      subject: 'Informatyka',
      topic: 'Algorytmy',
      details: { sessionId: 'tut-stage4-1' }
    });

    // 1 Quiz session (5 min = 300s)
    statisticsService.recordEvent({
      type: 'quiz',
      durationSeconds: 300,
      score: 90,
      subject: 'Matematyka',
      topic: 'Pochodne',
      details: { quizId: 'quiz-stage4-1' }
    });

    // 196 individual 0s card clicks via activityService + 1 Flashcard summary session (5 min = 300s)
    for (let i = 0; i < 196; i++) {
      activityService.recordActivity({
        type: 'FLASHCARD_REVIEWED',
        durationSeconds: 0,
        subject: 'Angielski',
        topic: 'Słówka',
        details: { cardId: `card-${i}`, mastered: i < 100 }
      });
    }

    activityService.recordActivity({
      type: 'FLASHCARD_SESSION_COMPLETED',
      durationSeconds: 300,
      subject: 'Angielski',
      topic: 'Słówka',
      details: { sessionId: 'fc-stage4-1', totalCards: 196, cardsReviewed: 196, masteredCount: 100 }
    });

    const stats = statisticsService.getStatistics();

    // 3 real sessions (tutor + quiz + flashcard summary), NOT 199!
    assert.strictEqual(stats.totalSessionsCount, 3);
    assert.strictEqual(stats.totalStudySeconds, 1200);
    assert.strictEqual(stats.totalStudyMinutes, 20);

    // Average session duration = 1200 / 3 = 400s (6m 40s, 7 min), never collapsed to 0 min
    assert.strictEqual(stats.averageSessionDurationSeconds, 400);
    assert.strictEqual(stats.averageSessionDurationMinutes, 7);

    // Flashcard counts and review time preserved separately
    assert.strictEqual(stats.flashcardsReviewedCount, 196);
    assert.strictEqual(stats.flashcardsTotalSeconds, 300);
    assert.strictEqual(stats.flashcardsTotalMinutes, 5);

    // Tutor counts and time preserved separately
    assert.strictEqual(stats.tutorSessionsCount, 1);
    assert.strictEqual(stats.tutorTotalSeconds, 600);
    assert.strictEqual(stats.tutorTotalMinutes, 10);
  });

  it('2. Excludes interrupted 0s events and avoids double-counting activities nested inside a Tutor session', () => {
    statisticsService.recordEvent({
      type: 'tutor',
      durationSeconds: 900,
      subject: 'Fizyka',
      details: { sessionId: 'tut-parent-1' }
    });

    // Nested quiz and nested flashcard session inside Tutor session
    statisticsService.recordEvent({
      type: 'quiz',
      durationSeconds: 240,
      score: 80,
      linkedTutorSessionId: 'tut-parent-1',
      details: { quizId: 'nested-quiz-1' }
    });

    statisticsService.recordEvent({
      type: 'flashcard',
      durationSeconds: 180,
      linkedTutorSessionId: 'tut-parent-1',
      details: { isSessionSummary: true, sessionId: 'nested-fc-1', count: 5 }
    });

    // Interrupted/incomplete 0s Tutor event must not inflate session count or drag average down
    statisticsService.recordEvent({
      type: 'tutor',
      durationSeconds: 0,
      details: { sessionId: 'tut-aborted-0', interrupted: true }
    });

    const stats = statisticsService.getStatistics();
    assert.strictEqual(stats.totalStudySeconds, 900);
    assert.strictEqual(stats.totalSessionsCount, 1);
    assert.strictEqual(stats.averageSessionDurationSeconds, 900);
    assert.strictEqual(stats.tutorSessionsCount, 1);
    assert.strictEqual(stats.completedQuizzesCount, 1);
    assert.strictEqual(stats.flashcardsTotalSeconds, 180);
  });

  it('3. Computes quiz attempts, completion rate, and average score when data exists and omits completion rate when empty', () => {
    const emptyStats = statisticsService.getStatistics();
    assert.strictEqual(emptyStats.quizAttemptsCount, 0);
    assert.strictEqual(emptyStats.quizCompletionRate, undefined);

    const completedQuiz = ecosystemService.createQuiz({
      title: 'Quiz ukończony',
      subject: 'Biologia',
      topic: 'Komórka',
      questions: [
        { id: 'q1', question: 'Q1', options: ['A', 'B'], correctIndex: 0, userAnswerIndex: 0, isCorrect: true, explanation: 'OK' }
      ]
    });
    ecosystemService.completeQuiz(completedQuiz.id);

    // Second quiz remains active (uncompleted attempt)
    ecosystemService.createQuiz({
      title: 'Quiz przerwany',
      subject: 'Biologia',
      topic: 'Mitosis',
      questions: [
        { id: 'q2', question: 'Q2', options: ['A', 'B'], correctIndex: 1 }
      ]
    });

    const stats = statisticsService.getStatistics();
    assert.strictEqual(stats.quizAttemptsCount, 2);
    assert.strictEqual(stats.completedQuizzesCount, 1);
    assert.strictEqual(stats.quizCompletionRate, 50);
    assert.strictEqual(stats.quizzesAverageScore, 100);
  });

  it('4. Computes activity trend vs preceding equal-length range (or null if prior period empty) and weekly consistency in local IANA timezone', () => {
    const timeZone = getUserTimeZone();
    const todayKey = formatLocalDateKey(new Date(), timeZone);
    const prevKey = shiftLocalDateKey(todayKey, -7);

    const storageKey = statisticsService.getStorageKey();
    (globalThis as any).localStorage.setItem(
      storageKey,
      JSON.stringify([
        {
          id: 'ev-cur',
          timestamp: `${todayKey}T12:00:00.000Z`,
          type: 'tutor',
          durationSeconds: 600,
          durationMinutes: 10,
          details: { sessionId: 'cur-1' }
        },
        {
          id: 'ev-prev',
          timestamp: `${prevKey}T12:00:00.000Z`,
          type: 'tutor',
          durationSeconds: 400,
          durationMinutes: 6.67,
          details: { sessionId: 'prev-1' }
        }
      ])
    );

    statisticsService.reloadForUser();

    const range7 = { startDate: shiftLocalDateKey(todayKey, -6), endDate: todayKey };
    const rangedStats = statisticsService.getStatisticsForRange(range7);

    assert.strictEqual(rangedStats.totalStudySeconds, 600);
    assert.strictEqual(rangedStats.previousPeriodStudySeconds, 400);
    assert.strictEqual(rangedStats.activityTrendPercent, 50);
    assert.ok((rangedStats.weeklyConsistencyDays ?? 0) >= 1);
    assert.ok((rangedStats.weeklyConsistencyPercent ?? 0) > 0);

    // When prior period has 0s of study time, trend must be null (no fabricated %)
    const emptyPriorRange = { startDate: prevKey, endDate: prevKey };
    const prevStats = statisticsService.getStatisticsForRange(emptyPriorRange);
    assert.strictEqual(prevStats.previousPeriodStudySeconds, 0);
    assert.strictEqual(prevStats.activityTrendPercent, null);
  });

  it('5. Renders Stage 4 Overview labels (Średni czas sesji) in StatisticsDashboard without generic Średnia sesja', () => {
    const dashboardPath = path.resolve(process.cwd(), 'src/components/statistics/StatisticsDashboard.tsx');
    const content = fs.readFileSync(dashboardPath, 'utf8');

    const requiredLabels = [
      'Łączny czas nauki',
      'Trend aktywności',
      'Liczba sesji nauki',
      'Średni czas sesji',
      'Podejścia do quizów',
      'Ukończenie quizów',
      'Średni wynik quizów',
      'Przejrzane fiszki',
      'Czas powtórek fiszek',
      'Sesje z Tutorem AI',
      'Czas nauki z Tutorem',
      'Systematyczność tygodniowa'
    ];

    for (const label of requiredLabels) {
      assert.ok(content.includes(label), `StatisticsDashboard should include "${label}"`);
    }

    assert.strictEqual(
      /\bŚrednia sesja\b/.test(content),
      false,
      'Generic "Średnia sesja" label must be replaced with "Średni czas sesji"'
    );
  });
});
