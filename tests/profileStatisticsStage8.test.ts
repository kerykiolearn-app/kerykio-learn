import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildHourlyDaySeries,
  formatLocalDateKey,
  getUserTimeZone,
  shiftLocalDateKey
} from '../src/utils/statisticsRange.ts';
import { statisticsService } from '../src/services/statisticsService.ts';
import type { LearningActivityEvent } from '../src/types/index.ts';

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
(globalThis as any).sessionStorage = mockStorage;
(globalThis as any).window = globalThis;
(globalThis as any).CustomEvent = class CustomEvent {
  type: string;
  detail: any;
  constructor(type: string, opts?: any) {
    this.type = type;
    this.detail = opts?.detail;
  }
};
if (typeof (globalThis as any).dispatchEvent !== 'function') {
  (globalThis as any).dispatchEvent = () => true;
}
if (typeof (globalThis as any).addEventListener !== 'function') {
  (globalThis as any).addEventListener = () => {};
}
if (typeof (globalThis as any).removeEventListener !== 'function') {
  (globalThis as any).removeEventListener = () => {};
}

describe('Profile Statistics Stage 8 — Learning Habits & 24h Hourly Line Chart', () => {
  beforeEach(() => {
    mockStorage.clear();
    statisticsService.reset();
  });

  it('1. buildHourlyDaySeries computes 24h buckets in IANA timezone, deduplicates nested tutor events, and skips interrupted empty events', () => {
    // 2026-11-12T13:30:00Z == 14:30 CET in Europe/Warsaw (UTC+1 in November)
    const events: LearningActivityEvent[] = [
      {
        id: 'ev-tutor-14',
        type: 'tutor',
        timestamp: '2026-11-12T13:30:00.000Z',
        durationMinutes: 10,
        durationSeconds: 600,
        subject: 'Fizyka',
        details: { tutorSessionId: 'tut-1' }
      },
      {
        id: 'ev-nested-quiz-14',
        type: 'quiz',
        timestamp: '2026-11-12T13:35:00.000Z',
        durationMinutes: 3,
        durationSeconds: 180,
        score: 90,
        linkedTutorSessionId: 'tut-1'
      },
      {
        id: 'ev-quiz-20',
        type: 'quiz',
        timestamp: '2026-11-12T19:15:00.000Z', // 20:15 Europe/Warsaw
        durationMinutes: 5,
        durationSeconds: 300,
        score: 85
      },
      {
        id: 'ev-interrupted-09',
        type: 'flashcard',
        timestamp: '2026-11-12T08:10:00.000Z',
        durationMinutes: 0,
        durationSeconds: 0,
        details: { interrupted: true }
      },
      {
        id: 'ev-other-day',
        type: 'tutor',
        timestamp: '2026-11-11T13:30:00.000Z',
        durationMinutes: 20,
        durationSeconds: 1200
      }
    ];

    const series = buildHourlyDaySeries(events, '2026-11-12', 'Europe/Warsaw');
    assert.strictEqual(series.buckets.length, 24);
    assert.strictEqual(series.totalSeconds, 900); // 600 + 300 (nested 180 excluded)
    assert.strictEqual(series.peakHour, 14);
    assert.strictEqual(series.peakSeconds, 600);
    assert.strictEqual(series.buckets[14].seconds, 600);
    assert.strictEqual(series.buckets[14].minutes, 10);
    assert.ok(series.buckets[14].activitySummary.includes('Tutor Maya'));
    assert.ok(series.buckets[14].activitySummary.includes('Quizy'));
    assert.strictEqual(series.buckets[20].seconds, 300);
    assert.strictEqual(series.buckets[9].activitiesCount, 0);
    assert.strictEqual(series.buckets[9].seconds, 0);

    const emptySeries = buildHourlyDaySeries(events, '2026-11-10', 'Europe/Warsaw');
    assert.strictEqual(emptySeries.totalSeconds, 0);
    assert.strictEqual(emptySeries.peakHour, null);
  });

  it('2. Preserves short sessions (<30s) in peakStudyDay/bestCalendarDate and separates weekly consistency from past-month weekdays', () => {
    const tz = getUserTimeZone();
    const today = new Date();
    const todayKey = formatLocalDateKey(today, tz);
    // Shift 21 days ago (strictly outside current calendar week, inside 30d window)
    const threeWeeksAgoKey = shiftLocalDateKey(todayKey, -21);

    const oldEv = statisticsService.recordEvent({
      type: 'tutor',
      durationSeconds: 20,
      subject: 'Biologia',
      topic: 'Krótka powtórka'
    });
    oldEv.timestamp = `${threeWeeksAgoKey}T12:00:00.000Z`;

    const rangeStats = statisticsService.getStatisticsForRange({
      startDate: shiftLocalDateKey(todayKey, -29),
      endDate: todayKey
    });

    assert.strictEqual(rangeStats.bestStudyDaySeconds, 20);
    assert.ok(rangeStats.peakStudyDay, 'Short 20s session must still yield a valid peakStudyDay');
    assert.strictEqual(rangeStats.bestCalendarDate, threeWeeksAgoKey);
    assert.strictEqual(rangeStats.bestCalendarDateSeconds, 20);
    // Because the event was 21 days ago, current calendar week consistency must be 0
    assert.strictEqual(rangeStats.weeklyConsistencyDays, 0);
  });

  it('3. Computes quizFrequencyPerWeek, distinct passedQuizzesCount, flashcardsFrequencyPerWeek, and chat seconds accurately', () => {
    const tz = getUserTimeZone();
    const todayKey = formatLocalDateKey(new Date(), tz);
    const yesterdayKey = shiftLocalDateKey(todayKey, -1);

    // 1 passed quiz (85%), 1 failed quiz (50%)
    const q1 = statisticsService.recordEvent({
      type: 'quiz',
      durationSeconds: 180,
      score: 85,
      details: { quizId: 'q-pass' }
    });
    q1.timestamp = `${todayKey}T10:00:00.000Z`;

    const q2 = statisticsService.recordEvent({
      type: 'quiz',
      durationSeconds: 120,
      score: 50,
      details: { quizId: 'q-fail' }
    });
    q2.timestamp = `${yesterdayKey}T10:00:00.000Z`;

    // Flashcard session summary (15 cards reviewed, 1 session) + 7 individual card clicks
    const fcSum = statisticsService.recordEvent({
      type: 'flashcard',
      durationSeconds: 240,
      details: { isSessionSummary: true, cardsReviewed: 15, masteredCount: 5 }
    });
    fcSum.timestamp = `${todayKey}T11:00:00.000Z`;

    for (let i = 0; i < 7; i++) {
      const cEv = statisticsService.recordEvent({
        type: 'flashcard',
        durationSeconds: 0,
        details: { cardId: `card-${i}`, mastered: i < 3 }
      });
      cEv.timestamp = `${todayKey}T11:05:00.000Z`;
    }

    const chatEv = statisticsService.recordEvent({
      type: 'chat',
      durationSeconds: 45
    });
    chatEv.timestamp = `${todayKey}T12:00:00.000Z`;

    // 7-day range => rangeWeeks = 1.0
    const stats7d = statisticsService.getStatisticsForRange({
      startDate: shiftLocalDateKey(todayKey, -6),
      endDate: todayKey
    });

    assert.strictEqual(stats7d.completedQuizzesCount, 2);
    assert.strictEqual(stats7d.passedQuizzesCount, 1);
    assert.strictEqual(stats7d.quizFrequencyPerWeek, 2);
    assert.strictEqual(stats7d.flashcardsReviewedCount, 7);
    assert.strictEqual(stats7d.flashcardSessionsCount, 1);
    assert.strictEqual(stats7d.flashcardsFrequencyPerWeek, 7);
    assert.strictEqual(stats7d.educationalChatSeconds, 45);
  });

  it('4. HourlyActivityLineChart and StatisticsDashboard Tab 7 use SVG line chart, day navigation without future dates, and fixed habit metrics', () => {
    const dashboardSource = fs.readFileSync(
      path.join(process.cwd(), 'src/components/statistics/StatisticsDashboard.tsx'),
      'utf8'
    );
    const chartSource = fs.readFileSync(
      path.join(process.cwd(), 'src/components/statistics/HourlyActivityLineChart.tsx'),
      'utf8'
    );

    const start = dashboardSource.indexOf("{statsSubTab === 'habits' && (() => {");
    assert.ok(start !== -1, 'Habits tab section should exist');
    const habitsSection = dashboardSource.slice(start);

    // Must not use the old bar chart or broken dayOfWeekDistribution consistency counter
    assert.equal(
      habitsSection.includes('Object.values(statistics.dayOfWeekDistribution || {}).filter((m) => m > 0).length'),
      false,
      'Weekly consistency in habits tab must not read 30-day dayOfWeekDistribution'
    );
    assert.equal(
      habitsSection.includes('statistics.tutorSessionsCount + statistics.completedQuizzesCount'),
      false,
      'Total sessions in habits tab must use authoritative statistics.totalSessionsCount'
    );
    assert.equal(
      habitsSection.includes('bg-slate-800/80 rounded-t-sm h-24'),
      false,
      'Old static bar chart markup must be replaced by HourlyActivityLineChart'
    );

    assert.ok(habitsSection.includes('<HourlyActivityLineChart'));
    assert.ok(habitsSection.includes('statistics.weeklyConsistencyDays'));
    assert.ok(habitsSection.includes('Najlepszy dzień'));
    assert.ok(habitsSection.includes('Częstotliwość quizów'));
    assert.ok(habitsSection.includes('quizFrequencyPerWeek'));
    assert.ok(habitsSection.includes('passedQuizzesCount'));
    assert.ok(habitsSection.includes('Częstotliwość fiszek'));
    assert.ok(habitsSection.includes('flashcardsFrequencyPerWeek'));
    assert.ok(habitsSection.includes('if (nextKey <= todayDateKey)'));

    // Line chart component checks
    assert.ok(chartSource.includes('buildMonotoneLinePath'));
    assert.ok(chartSource.includes('<svg'));
    assert.ok(chartSource.includes('<path'));
    assert.ok(chartSource.includes('Poprzedni dzień'));
    assert.ok(chartSource.includes('Następny dzień'));
    assert.ok(chartSource.includes('disabled={isNextDisabled}'));
    assert.ok(chartSource.includes('selectedDate >= todayKey'));
    assert.ok(chartSource.includes('role="status"'));
    assert.ok(chartSource.includes('activitiesCount'));
  });
});
