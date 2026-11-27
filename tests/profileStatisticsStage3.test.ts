import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, beforeEach } from 'node:test';
import {
  buildSelectedDayDetails,
  formatLocalDateKey,
  getDateRangeBounds,
  hasDayRecordedActivity,
  isValidCustomDateRange,
  parseLocalDateKey,
  shiftLocalDateKey
} from '../src/utils/statisticsRange.ts';
import type { DayActivitySummary } from '../src/types/index.ts';

function setupMockStorage() {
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
  return store;
}

describe('Stage 3: Global Date Range, Calendar Timezone & Selected-Day Details', () => {
  beforeEach(() => {
    setupMockStorage();
  });

  it('1. Resolves 7d/14d/30d/90d/180d and custom ranges accurately in local IANA timezone without UTC off-by-one', () => {
    // Moment tuż po północy w Warszawie (2026-11-14 00:30 CET = 2026-11-13 23:30 UTC)
    const afterMidnightWarsaw = new Date('2026-11-13T23:30:00.000Z');
    const localKey = formatLocalDateKey(afterMidnightWarsaw, 'Europe/Warsaw');
    assert.strictEqual(localKey, '2026-11-14');

    const r7 = getDateRangeBounds('7d', null, afterMidnightWarsaw, 'Europe/Warsaw');
    assert.strictEqual(r7.endDate, '2026-11-14');
    assert.strictEqual(r7.startDate, '2026-11-08');
    assert.strictEqual(r7.daysCount, 7);

    const r14 = getDateRangeBounds('14d', null, afterMidnightWarsaw, 'Europe/Warsaw');
    assert.strictEqual(r14.startDate, '2026-11-01');
    assert.strictEqual(r14.daysCount, 14);

    const r30 = getDateRangeBounds('30d', null, afterMidnightWarsaw, 'Europe/Warsaw');
    assert.strictEqual(r30.startDate, '2026-10-16');
    assert.strictEqual(r30.daysCount, 30);

    const r90 = getDateRangeBounds('90d', null, afterMidnightWarsaw, 'Europe/Warsaw');
    assert.strictEqual(r90.daysCount, 90);
    assert.strictEqual(r90.startDate, shiftLocalDateKey('2026-11-14', -89));

    const r180 = getDateRangeBounds('180d', null, afterMidnightWarsaw, 'Europe/Warsaw');
    assert.strictEqual(r180.daysCount, 180);
    assert.strictEqual(r180.startDate, shiftLocalDateKey('2026-11-14', -179));

    const customValid = getDateRangeBounds(
      'custom',
      { startDate: '2026-11-01', endDate: '2026-11-10' },
      afterMidnightWarsaw,
      'Europe/Warsaw'
    );
    assert.strictEqual(customValid.preset, 'custom');
    assert.strictEqual(customValid.daysCount, 10);
    assert.strictEqual(customValid.label, '01.11 – 10.11');

    // Walidacja nieprawidłowych zakresów (end < start)
    assert.strictEqual(isValidCustomDateRange('2026-11-10', '2026-11-01'), false);
    assert.strictEqual(isValidCustomDateRange('2026-11-05', '2026-11-05'), true);
    assert.strictEqual(isValidCustomDateRange('', '2026-11-05'), false);

    // Bezpieczne parsowanie daty lokalnej
    const parsed = parseLocalDateKey('2026-11-14');
    assert.strictEqual(parsed.getFullYear(), 2026);
    assert.strictEqual(parsed.getMonth(), 10);
    assert.strictEqual(parsed.getDate(), 14);
  });

  it('2. Never flags empty days as active and detects short (<1m) real learning sessions', () => {
    assert.strictEqual(hasDayRecordedActivity(undefined), false);

    const emptySummary: DayActivitySummary = {
      date: '2026-11-10',
      totalMinutes: 0,
      totalSeconds: 0,
      quizzesCount: 0,
      flashcardsCount: 0,
      tutorSessionsCount: 0,
      exercisesCount: 0,
      chatCount: 0,
      events: []
    };
    assert.strictEqual(hasDayRecordedActivity(emptySummary), false);

    const shortFlashcardDay: DayActivitySummary = {
      ...emptySummary,
      totalMinutes: 0,
      totalSeconds: 25,
      flashcardsCount: 2,
      events: [
        {
          id: 'ev-short',
          type: 'flashcard',
          timestamp: '2026-11-10T10:00:00.000Z',
          durationMinutes: 0.42,
          durationSeconds: 25
        }
      ]
    };
    assert.strictEqual(hasDayRecordedActivity(shortFlashcardDay), true);
  });

  it('3. Builds full selected-day metrics including zeros on empty days and exact module breakdowns', () => {
    const emptyDetails = buildSelectedDayDetails(undefined, '2026-11-09');
    assert.strictEqual(emptyDetails.hasActivity, false);
    assert.strictEqual(emptyDetails.totalSeconds, 0);
    assert.strictEqual(emptyDetails.quizzesCount, 0);
    assert.strictEqual(emptyDetails.repeatedQuizzesCount, 0);
    assert.strictEqual(emptyDetails.quizTimeSeconds, 0);
    assert.strictEqual(emptyDetails.quizAverageScore, null);
    assert.strictEqual(emptyDetails.quizPassRate, null);
    assert.strictEqual(emptyDetails.quizMistakesCount, 0);
    assert.strictEqual(emptyDetails.flashcardsCount, 0);
    assert.strictEqual(emptyDetails.flashcardTimeSeconds, 0);
    assert.strictEqual(emptyDetails.flashcardMistakesToMasterCount, 0);
    assert.strictEqual(emptyDetails.totalMistakesCount, 0);
    assert.strictEqual(emptyDetails.resolvedMistakesCount, 0);
    assert.strictEqual(emptyDetails.tutorSessionsCount, 0);
    assert.strictEqual(emptyDetails.tutorTimeSeconds, 0);
    assert.strictEqual(emptyDetails.otherActivityCount, 0);
    assert.strictEqual(emptyDetails.otherActivityLabel, '0');

    const activeSummary: DayActivitySummary = {
      date: '2026-11-14',
      totalMinutes: 25,
      totalSeconds: 1500,
      quizzesCount: 2,
      flashcardsCount: 14,
      tutorSessionsCount: 1,
      exercisesCount: 1,
      chatCount: 3,
      events: [
        {
          id: 'fc-1',
          type: 'flashcard',
          timestamp: '2026-11-14T10:00:00.000Z',
          durationMinutes: 6,
          durationSeconds: 360
        },
        {
          id: 'tut-1',
          type: 'tutor',
          timestamp: '2026-11-14T11:00:00.000Z',
          durationMinutes: 15,
          durationSeconds: 900
        },
        {
          id: 'q-1',
          type: 'quiz',
          timestamp: '2026-11-14T12:00:00.000Z',
          durationMinutes: 4,
          durationSeconds: 240,
          subject: 'Matematyka',
          topic: 'Logarytmy',
          score: 85,
          details: { totalQuestions: 10, correctAnswers: 8 }
        },
        {
          id: 'q-2',
          type: 'quiz',
          timestamp: '2026-11-14T13:00:00.000Z',
          durationMinutes: 3,
          durationSeconds: 180,
          subject: 'Matematyka',
          topic: 'Logarytmy',
          score: 55,
          details: { totalQuestions: 10, correctAnswers: 5, reviewMistakesOnly: true }
        }
      ]
    };

    const details = buildSelectedDayDetails(activeSummary, '2026-11-14', {
      timeZone: 'Europe/Warsaw',
      mistakes: [
        {
          id: 'm-1',
          subject: 'Matematyka',
          topic: 'Logarytmy',
          mistakeDescription: 'Błąd 1',
          correction: 'Poprawka',
          frequency: 1,
          lastOccurred: '2026-11-14T12:05:00.000Z',
          resolved: false,
          source: 'quiz'
        },
        {
          id: 'm-2',
          subject: 'Fiszki',
          topic: 'Daty',
          mistakeDescription: 'Trudność z datą',
          correction: '1410',
          frequency: 1,
          lastOccurred: '2026-11-14T10:10:00.000Z',
          resolved: false,
          source: 'flashcards'
        },
        {
          id: 'm-3',
          subject: 'Fiszki',
          topic: 'Daty',
          mistakeDescription: 'Opanowane',
          correction: '1918',
          frequency: 1,
          lastOccurred: '2026-11-10T10:10:00.000Z',
          resolved: true,
          resolvedAt: '2026-11-14T14:00:00.000Z',
          source: 'flashcards'
        }
      ]
    });
    assert.strictEqual(details.hasActivity, true);
    assert.strictEqual(details.totalSeconds, 1500);
    assert.strictEqual(details.quizzesCount, 2);
    assert.strictEqual(details.repeatedQuizzesCount, 1);
    assert.strictEqual(details.quizTimeSeconds, 420);
    assert.strictEqual(details.quizAverageScore, 70);
    assert.strictEqual(details.quizPassRate, 50);
    assert.strictEqual(details.quizMistakesCount, 7);
    assert.strictEqual(details.flashcardsCount, 14);
    assert.strictEqual(details.hasFlashcardTime, true);
    assert.strictEqual(details.flashcardTimeSeconds, 360);
    assert.strictEqual(details.flashcardMistakesToMasterCount, 1);
    assert.strictEqual(details.totalMistakesCount, 8);
    assert.strictEqual(details.resolvedMistakesCount, 1);
    assert.strictEqual(details.tutorSessionsCount, 1);
    assert.strictEqual(details.tutorTimeSeconds, 900);
    assert.strictEqual(details.otherActivityCount, 4);
    assert.strictEqual(details.otherActivityLabel, '3 czat • 1 ćw.');
  });

  it('4. Filters statisticsService events and metrics accurately per selected global date range', async () => {
    const { statisticsService } = await import('../src/services/statisticsService.ts');
    statisticsService.clearAll();

    const todayKey = formatLocalDateKey(new Date());
    const daysAgo10 = shiftLocalDateKey(todayKey, -10);
    const daysAgo45 = shiftLocalDateKey(todayKey, -45);

    const eToday = statisticsService.recordEvent({
      type: 'tutor',
      durationSeconds: 600,
      subject: 'Informatyka',
      topic: 'Algorytmy'
    });
    eToday.timestamp = `${todayKey}T10:00:00.000Z`;

    const e10 = statisticsService.recordEvent({
      type: 'quiz',
      durationSeconds: 300,
      subject: 'Matematyka',
      topic: 'Funkcje',
      score: 90
    });
    e10.timestamp = `${daysAgo10}T12:00:00.000Z`;

    const e45 = statisticsService.recordEvent({
      type: 'flashcard',
      durationSeconds: 240,
      subject: 'Historia',
      topic: 'Daty',
      details: { count: 8, mastered: 6 }
    });
    e45.timestamp = `${daysAgo45}T14:00:00.000Z`;

    const stats7 = statisticsService.getStatisticsForRange({
      startDate: shiftLocalDateKey(todayKey, -6),
      endDate: todayKey
    });
    assert.strictEqual(stats7.totalStudyMinutes, 10);
    assert.strictEqual(stats7.tutorSessionsCount, 1);
    assert.strictEqual(stats7.completedQuizzesCount, 0);
    assert.strictEqual(stats7.flashcardsReviewedCount, 0);

    const stats30 = statisticsService.getStatisticsForRange({
      startDate: shiftLocalDateKey(todayKey, -29),
      endDate: todayKey
    });
    assert.strictEqual(stats30.totalStudyMinutes, 15);
    assert.strictEqual(stats30.tutorSessionsCount, 1);
    assert.strictEqual(stats30.completedQuizzesCount, 1);
    assert.strictEqual(stats30.quizzesAverageScore, 90);

    const stats90 = statisticsService.getStatisticsForRange({
      startDate: shiftLocalDateKey(todayKey, -89),
      endDate: todayKey
    });
    assert.strictEqual(stats90.totalStudyMinutes, 19);
    assert.strictEqual(stats90.flashcardsReviewedCount, 8);
    assert.strictEqual(stats90.activeDaysCount, 3);
  });

  it('5. Verifies StatisticsDashboard and CustomDateRangeModal UI structure and timezone fixes', () => {
    const dashSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/statistics/StatisticsDashboard.tsx'),
      'utf8'
    );
    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/statistics/CustomDateRangeModal.tsx'),
      'utf8'
    );
    const learningSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    assert.ok(
      learningSrc.includes("subSection === 'statystyki' ? 'max-w-none' : 'max-w-3xl mx-auto'"),
      'LearningView must not restrict StatisticsDashboard width to max-w-3xl'
    );

    assert.strictEqual(
      dashSrc.includes(".toISOString().split('T')[0]"),
      false,
      'StatisticsDashboard must not use UTC toISOString().split for calendar dates'
    );
    assert.ok(
      dashSrc.includes('aria-label="Globalny zakres dat statystyk"') &&
        dashSrc.includes('CustomDateRangeModal') &&
        dashSrc.includes('buildSelectedDayDetails') &&
        dashSrc.includes('hasDayRecordedActivity'),
      'StatisticsDashboard must integrate global date range selector, custom range modal and day details helpers'
    );
    assert.ok(
      dashSrc.includes('Brak aktywności w tym dniu') &&
        dashSrc.includes('Łączny czas nauki w dniu') &&
        dashSrc.includes('Sesje z Tutorem') &&
        dashSrc.includes('Czas nauki z Tutorem') &&
        dashSrc.includes('Ukończone quizy') &&
        dashSrc.includes('Powtórzone quizy') &&
        dashSrc.includes('Czas ukończenia quizów') &&
        dashSrc.includes('Błędy w quizach') &&
        dashSrc.includes('Średni wynik') &&
        dashSrc.includes('Średnia zdawalność quizów') &&
        dashSrc.includes('Powtórzone fiszki') &&
        dashSrc.includes('Czas powtórzeń') &&
        dashSrc.includes('Błędy w fiszkach do opanowania') &&
        dashSrc.includes('Błędy ogółem') &&
        dashSrc.includes('Poprawione błędy') &&
        dashSrc.includes('Inne aktywności'),
      'Selected-day details must render all required Liquid Glass metric capsules even when zero'
    );
    assert.ok(
      modalSrc.includes('isValidCustomDateRange') &&
        modalSrc.includes('isBeforeStartDisabled') &&
        modalSrc.includes('Data końcowa nie może być wcześniejsza niż data początkowa'),
      'CustomDateRangeModal must prevent invalid ranges where endDate < startDate'
    );
  });
});
