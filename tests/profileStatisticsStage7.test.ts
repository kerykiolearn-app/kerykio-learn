import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildStudyTimeBreakdown,
  buildStudyPlanTimeComparison,
  buildActivityLogEntries,
  mergeVerifiedActivityEvents,
  mergeLearningPlans,
  formatLocalDateKey,
  getDayOfWeekInTimeZone,
  getUserTimeZone,
  shiftLocalDateKey
} from '../src/utils/statisticsRange.ts';
import { statisticsService } from '../src/services/statisticsService.ts';
import { progressService } from '../src/services/progressService.ts';
import { learningPlanService } from '../src/services/learningPlanService.ts';
import type { LearningActivityEvent, QuizItem, StoredLearningPlan } from '../src/types/index.ts';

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

describe('Profile Statistics Stage 7 — Learning Time & Plan Comparison', () => {
  beforeEach(() => {
    mockStorage.clear();
    statisticsService.reset();
    learningPlanService.reset();
  });

  it('1. Computes module time breakdown without double-counting nested Tutor activities and identifies longest authentic session', () => {
    const events: LearningActivityEvent[] = [
      {
        id: 'tut-1',
        type: 'tutor',
        timestamp: '2026-11-10T10:00:00.000Z',
        durationMinutes: 15,
        durationSeconds: 900,
        details: { sessionId: 'tut-1' }
      },
      {
        id: 'nested-q',
        type: 'quiz',
        timestamp: '2026-11-10T10:05:00.000Z',
        durationMinutes: 4,
        durationSeconds: 240,
        linkedTutorSessionId: 'tut-1',
        score: 80
      },
      {
        id: 'q-standalone',
        type: 'quiz',
        timestamp: '2026-11-10T12:00:00.000Z',
        durationMinutes: 6.5,
        durationSeconds: 390,
        score: 90
      },
      {
        id: 'fc-click',
        type: 'flashcard',
        timestamp: '2026-11-10T13:00:00.000Z',
        durationMinutes: 0,
        durationSeconds: 0,
        details: { cardId: 'c1', mastered: true }
      },
      {
        id: 'fc-session',
        type: 'flashcard',
        timestamp: '2026-11-10T13:05:00.000Z',
        durationMinutes: 2,
        durationSeconds: 120,
        details: { isSessionSummary: true, cardsReviewed: 10, masteredCount: 8 }
      },
      {
        id: 'chat-1',
        type: 'chat',
        timestamp: '2026-11-10T14:00:00.000Z',
        durationMinutes: 3,
        durationSeconds: 180
      },
      {
        id: 'ex-1',
        type: 'exercise',
        timestamp: '2026-11-10T15:00:00.000Z',
        durationMinutes: 1,
        durationSeconds: 45
      }
    ];

    const breakdown = buildStudyTimeBreakdown(events);
    assert.strictEqual(breakdown.tutorSeconds, 900);
    assert.strictEqual(breakdown.quizSeconds, 390);
    assert.strictEqual(breakdown.flashcardsSeconds, 120);
    assert.strictEqual(breakdown.chatSeconds, 180);
    assert.strictEqual(breakdown.otherSeconds, 45);
    assert.strictEqual(breakdown.totalSeconds, 1635);
    assert.strictEqual(breakdown.longestSessionSeconds, 900);
    assert.strictEqual(breakdown.authenticSessionsCount, 5);
  });

  it('2. Compares planned vs actual study plan time accurately using linked events without fabricating unmeasured minutes', () => {
    const plans: StoredLearningPlan[] = [
      {
        id: 'plan-math',
        title: 'Powtórka pochodnych',
        topic: 'Pochodne',
        subject: 'Matematyka',
        targetTimeline: '1 tydzień',
        diagnosticSummary: 'Podsumowanie',
        status: 'active',
        createdAt: '2026-11-08T10:00:00.000Z',
        deadlineDate: '2026-11-15',
        level: 'Średniozaawansowany',
        completedSteps: [1],
        progressPercent: 50,
        linkedQuizId: 'quiz-direct-1',
        milestones: [
          {
            stepNumber: 1,
            title: 'Definicja pochodnej',
            description: 'Podstawy',
            estimatedMinutes: 20,
            conceptsToMaster: [],
            practiceAction: ''
          },
          {
            stepNumber: 2,
            title: 'Ekstrema funkcji',
            description: 'Zastosowania',
            estimatedMinutes: 40,
            conceptsToMaster: [],
            practiceAction: ''
          }
        ]
      },
      {
        id: 'plan-empty',
        title: 'Historia XX wieku',
        topic: 'II WŚ',
        subject: 'Historia',
        targetTimeline: '3 dni',
        diagnosticSummary: 'Podsumowanie',
        status: 'active',
        createdAt: '2026-11-09T10:00:00.000Z',
        deadlineDate: '2026-11-12',
        level: 'Podstawowy',
        completedSteps: [],
        progressPercent: 0,
        milestones: [
          {
            stepNumber: 1,
            title: 'Przyczyny',
            description: 'Wstęp',
            estimatedMinutes: 30,
            conceptsToMaster: [],
            practiceAction: ''
          }
        ]
      }
    ];

    const events: LearningActivityEvent[] = [
      {
        id: 'ev-p1',
        type: 'quiz',
        timestamp: '2026-11-10T11:00:00.000Z',
        durationMinutes: 15,
        durationSeconds: 900,
        score: 85,
        details: { planId: 'plan-math', planStepNumber: 1, quizId: 'quiz-step-1' }
      },
      {
        id: 'ev-p2',
        type: 'quiz',
        timestamp: '2026-11-11T12:00:00.000Z',
        durationMinutes: 15,
        durationSeconds: 900,
        score: 90,
        details: { quizId: 'quiz-direct-1' }
      }
    ];

    const comparison = buildStudyPlanTimeComparison(plans, events);
    assert.strictEqual(comparison.totalPlansCount, 2);
    assert.strictEqual(comparison.activePlansCount, 2);
    assert.strictEqual(comparison.totalPlannedMinutes, 90);
    assert.strictEqual(comparison.completedPlannedMinutes, 20);
    assert.strictEqual(comparison.totalActualPlanSeconds, 1800);

    const mathPlan = comparison.plans.find((p) => p.id === 'plan-math');
    const emptyPlan = comparison.plans.find((p) => p.id === 'plan-empty');
    assert.ok(mathPlan && emptyPlan);
    assert.strictEqual(mathPlan.plannedTotalMinutes, 60);
    assert.strictEqual(mathPlan.completedPlannedMinutes, 20);
    assert.strictEqual(mathPlan.actualSeconds, 1800);
    assert.strictEqual(mathPlan.timeAdherencePercent, 50); // 1800s / 3600s
    assert.strictEqual(emptyPlan.actualSeconds, 0);
    assert.strictEqual(emptyPlan.timeAdherencePercent, null);
  });

  it('3. Persists linkedPlanStep planId in statistics event details via progressService.handleQuizCompleted', () => {
    const plan = learningPlanService.savePlan({
      topic: 'Optyka',
      subject: 'Fizyka',
      targetTimeline: '3 dni',
      diagnosticSummary: 'Diagnoza',
      milestones: [
        {
          stepNumber: 1,
          title: 'Załamanie światła',
          description: 'Prawo Snella',
          estimatedMinutes: 25,
          conceptsToMaster: [],
          practiceAction: ''
        }
      ]
    });

    const quiz: QuizItem = {
      id: 'quiz-plan-7',
      title: 'Quiz: Prawo Snella',
      subject: 'Fizyka',
      topic: 'Optyka',
      createdAt: new Date().toISOString(),
      status: 'completed',
      questions: [],
      currentQuestionIndex: 0,
      score: 90,
      source: 'learning',
      linkedPlanStep: { planId: plan.id, stepNumber: 1 }
    };

    progressService.handleQuizCompleted(quiz, 4, 240);

    const events = statisticsService.getEvents();
    const quizEv = events.find((e) => e.details?.quizId === 'quiz-plan-7');
    assert.ok(quizEv, 'Quiz event should be recorded');
    assert.strictEqual(quizEv.details?.planId, plan.id);
    assert.strictEqual(quizEv.details?.planStepNumber, 1);

    const stats = statisticsService.getStatistics();
    assert.strictEqual(stats.plannedStudyMinutesTotal, 25);
    assert.strictEqual(stats.actualPlanStudySecondsTotal, 240);
  });

  it('4. Computes exact calendar-anchored today, thisWeek (Mon..today) and thisMonth seconds plus range breakdown', () => {
    const tz = getUserTimeZone();
    const now = new Date();
    const todayKey = formatLocalDateKey(now, tz);
    const dow = getDayOfWeekInTimeZone(now, tz);
    const mondayKey = shiftLocalDateKey(todayKey, -(dow - 1));
    const oldKey = shiftLocalDateKey(todayKey, -45);

    const eToday = statisticsService.recordEvent({
      type: 'tutor',
      durationSeconds: 45,
      subject: 'Matematyka'
    });
    eToday.timestamp = now.toISOString();

    const eMonday = statisticsService.recordEvent({
      type: 'quiz',
      durationSeconds: 300,
      score: 80,
      subject: 'Matematyka',
      details: { quizId: 'q-mon' }
    });
    // Set to local noon on mondayKey via simple midday UTC fallback if same month/day
    const mondayDate = new Date(`${mondayKey}T12:00:00Z`);
    eMonday.timestamp = mondayDate.toISOString();

    const eOld = statisticsService.recordEvent({
      type: 'flashcard',
      durationSeconds: 600,
      details: { isSessionSummary: true, cardsReviewed: 20 }
    });
    eOld.timestamp = `${oldKey}T12:00:00Z`;

    // Query historical range excluding this week; thisWeekSeconds / todaySeconds remain calendar-accurate
    const histStats = statisticsService.getStatisticsForRange({
      startDate: shiftLocalDateKey(todayKey, -60),
      endDate: shiftLocalDateKey(todayKey, -30)
    });

    assert.strictEqual(histStats.totalStudySeconds, 600);
    assert.strictEqual(histStats.longestSessionSeconds, 600);
    assert.strictEqual(histStats.todaySeconds, 45);
    assert.strictEqual(histStats.thisWeekSeconds, 345);
    assert.ok((histStats.thisMonthSeconds ?? 0) >= 45);
    assert.strictEqual(histStats.studyTimeByModuleSeconds?.flashcards, 600);
  });

  it('5. StatisticsDashboard Tab 6 uses exact formatDuration, Liquid Glass plan capsules, full Activity Log, and non-fading TimelineItemRow lines', () => {
    const dashboardSource = fs.readFileSync(
      path.join(process.cwd(), 'src/components/statistics/StatisticsDashboard.tsx'),
      'utf8'
    );
    const start = dashboardSource.indexOf("{(statsSubTab === 'learning' || statsSubTab === 'study_time') && (() => {");
    const end = dashboardSource.indexOf("{statsSubTab === 'habits' && (", start);
    assert.ok(start !== -1 && end !== -1, 'Study time tab section should exist');
    const studySection = dashboardSource.slice(start, end);

    assert.equal(
      studySection.includes('overflow-y-auto'),
      false,
      'Study time tab must not contain internal overflow-y-auto scrollbar'
    );
    assert.equal(
      studySection.includes('|| 1 min'),
      false,
      'Study time tab must not fall back to || 1 min'
    );
    assert.equal(
      dashboardSource.includes('before:to-transparent'),
      false,
      'No timeline across StatisticsDashboard should fade out to transparent'
    );
    assert.equal(
      dashboardSource.includes('before:top-2'),
      false,
      'No timeline across StatisticsDashboard should protrude a stem above the first dot'
    );
    assert.ok(dashboardSource.includes('const TimelineItemRow:'));
    assert.ok(studySection.includes('Bieżący tydzień (Pon–dziś)'));
    assert.ok(studySection.includes('thisWeekSeconds'));
    assert.ok(studySection.includes('thisMonthSeconds'));
    assert.ok(studySection.includes('averageDailyStudySeconds'));
    assert.ok(studySection.includes('longestSessionSeconds'));
    assert.ok(studySection.includes('Rozkład czasu nauki według modułów'));
    assert.ok(studySection.includes('Porównanie planowanego i rzeczywistego czasu planu nauki'));
    assert.ok(studySection.includes('Otwórz Plany nauki →'));
    assert.ok(studySection.includes('Otwórz plan →'));
    assert.ok(studySection.includes('Plan łączny:'));
    assert.ok(studySection.includes('Ukończone etapy (plan):'));
    assert.ok(studySection.includes('Zmierzony czas:'));
    assert.ok(studySection.includes('Ukończone'));
    assert.ok(studySection.includes('W trakcie'));
    assert.ok(studySection.includes('rounded-full smoked-liquid-glass'));
    assert.ok(studySection.includes("handleOpenSection('nauka', { planId: plan.id })"));
    const cssSource = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
    assert.ok(studySection.includes('<TimelineStickyHeader'));
    assert.ok(studySection.includes('<ActivityLogCapsuleRow'));
    assert.ok(dashboardSource.includes('const ActivityLogCapsuleRow:'));
    assert.ok(dashboardSource.includes('flex items-center justify-center'));
    assert.ok(dashboardSource.includes('isFirst={idx === 0}'));
    assert.ok(dashboardSource.includes('timeline-event-capsule'));
    assert.ok(cssSource.includes('.timeline-event-capsule'));
    assert.ok(dashboardSource.includes('buildActivityLogEntries'));
    assert.ok(dashboardSource.includes('const TIMELINE_PAGE_SIZE = 10;'));
    assert.ok(dashboardSource.includes('const TimelineLoadMoreButton:'));
    assert.ok(dashboardSource.includes('Pokaż więcej'));
    assert.ok(dashboardSource.includes('<span>Zwiń</span>'));
    assert.ok(dashboardSource.includes('canCollapse'));
    assert.ok(dashboardSource.includes("getVisibleTimelineCount('flashcards')"));
    assert.ok(dashboardSource.includes("getVisibleTimelineCount('reviews')"));
    assert.ok(dashboardSource.includes("getVisibleTimelineCount('quizzes')"));
    assert.ok(dashboardSource.includes("getVisibleTimelineCount('tutor')"));
    assert.ok(studySection.includes("getVisibleTimelineCount('study_time')"));
    assert.ok(studySection.includes('<TimelineLoadMoreButton'));
    assert.ok(studySection.includes('handleCollapseTimeline'));
    assert.ok(studySection.includes('activityLogEntries'));
    assert.ok(studySection.includes('Dziennik zdarzeń i aktywności'));
    assert.equal(
      studySection.includes('.slice(0, 40)'),
      false,
      'Activity log must paginate incrementally by 10 entries instead of fixed 40-item truncation'
    );
  });

  it('6. buildActivityLogEntries populates co, kiedy, temat/historia, kategoria, gdzie and redirect targets in user timezone', () => {
    const plans: StoredLearningPlan[] = [
      {
        id: 'plan-bio',
        title: 'Genetyka molekularna',
        topic: 'DNA i RNA',
        subject: 'Biologia',
        targetTimeline: '5 dni',
        diagnosticSummary: 'OK',
        milestones: [
          {
            stepNumber: 1,
            title: 'Replikacja',
            description: 'Enzymy',
            estimatedMinutes: 30,
            conceptsToMaster: [],
            practiceAction: ''
          }
        ],
        completedSteps: [],
        createdAt: '2026-11-10T08:00:00.000Z',
        updatedAt: '2026-11-10T08:00:00.000Z'
      }
    ];
    const events: LearningActivityEvent[] = [
      {
        id: 'ev-log-quiz',
        type: 'quiz',
        timestamp: '2026-11-12T10:15:00.000Z',
        durationMinutes: 5,
        durationSeconds: 300,
        score: 80,
        subject: 'Biologia',
        topic: 'Replikacja DNA',
        details: { planId: 'plan-bio', quizId: 'q-1', correctAnswers: 4, totalQuestions: 5 }
      },
      {
        id: 'ev-log-tutor',
        type: 'tutor',
        timestamp: '2026-11-12T11:30:00.000Z',
        durationMinutes: 10,
        durationSeconds: 600,
        subject: 'Fizyka',
        topic: 'Termodynamika'
      }
    ];

    const entries = buildActivityLogEntries(events, {
      plans,
      timeZone: 'Europe/Warsaw'
    });
    assert.strictEqual(entries.length, 2);
    // Sorted descending by timestamp
    assert.strictEqual(entries[0].id, 'ev-log-tutor');
    assert.strictEqual(entries[0].navTarget.kind, 'tab');
    assert.strictEqual(entries[0].navTarget.tab, 'tutor');

    const quizEntry = entries[1];
    assert.strictEqual(quizEntry.whatLabel, 'Quiz');
    assert.ok(quizEntry.whenLabel.length > 0);
    assert.strictEqual(quizEntry.topicLabel, 'Replikacja DNA');
    assert.ok(quizEntry.historyDetail.includes('80%'));
    assert.strictEqual(quizEntry.categoryLabel, 'Biologia');
    assert.ok(quizEntry.whereLabel.includes('Genetyka molekularna'));
    assert.strictEqual(quizEntry.navTarget.kind, 'section');
    assert.strictEqual(quizEntry.navTarget.section, 'quizy');
  });

  it('7. mergeVerifiedActivityEvents & mergeLearningPlans deduplicate and sanitize invalid/future telemetry', () => {
    const nowMs = Date.now();
    const validTs = new Date(nowMs - 60_000).toISOString();
    const futureTs = new Date(nowMs + 3600_000).toISOString();

    const merged = mergeVerifiedActivityEvents(
      [
        { id: 'ev-1', type: 'quiz', timestamp: validTs, durationMinutes: 2, durationSeconds: 120 },
        { id: 'ev-bad-neg', type: 'quiz', timestamp: validTs, durationMinutes: -5, durationSeconds: -30 }
      ],
      [
        { id: 'ev-1', type: 'quiz', timestamp: validTs, durationMinutes: 3, durationSeconds: 180 },
        { id: 'ev-future', type: 'tutor', timestamp: futureTs, durationMinutes: 5, durationSeconds: 300 }
      ]
    );

    assert.strictEqual(merged.length, 1);
    assert.strictEqual(merged[0].id, 'ev-1');
    assert.strictEqual(merged[0].durationSeconds, 180);

    const plansMerged = mergeLearningPlans(
      [
        {
          id: 'p1',
          title: 'Plan v1',
          topic: 'A',
          subject: 'Math',
          targetTimeline: '3d',
          diagnosticSummary: '',
          milestones: [],
          completedSteps: [],
          createdAt: '2026-11-10T08:00:00.000Z',
          updatedAt: '2026-11-10T08:00:00.000Z'
        }
      ],
      [
        {
          id: 'p1',
          title: 'Plan v2',
          topic: 'A',
          subject: 'Math',
          targetTimeline: '3d',
          diagnosticSummary: '',
          milestones: [],
          completedSteps: [1],
          createdAt: '2026-11-10T08:00:00.000Z',
          updatedAt: '2026-11-11T08:00:00.000Z'
        }
      ]
    );
    assert.strictEqual(plansMerged.length, 1);
    assert.strictEqual(plansMerged[0].title, 'Plan v2');
  });

  it('8. Backend /api/user/sync verifies telemetry, cloud sync initializes in App.tsx, and LearningView opens target planId', () => {
    const pluginSource = fs.readFileSync(
      path.join(process.cwd(), 'viteKerykioPlugin.ts'),
      'utf8'
    );
    const appSource = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
    const learningSource = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    assert.ok(pluginSource.includes('statisticsEvents: []'));
    assert.ok(pluginSource.includes('learningPlans: []'));
    assert.ok(pluginSource.includes('serverVerifiedStats'));
    assert.ok(appSource.includes('userCloudSyncService.init()'));
    assert.ok(appSource.includes('learningTargetPlanId'));
    assert.ok(learningSource.includes('initialPlanId'));
    assert.ok(learningSource.includes('openLearningPlanById'));
  });
});
