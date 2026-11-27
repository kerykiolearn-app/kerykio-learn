import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const store: Record<string, string> = {};
let setItemCalls = 0;

const mockStorage = {
  getItem: (k: string) => (k in store ? store[k] : null),
  setItem: (k: string, v: string) => {
    setItemCalls += 1;
    store[k] = String(v);
  },
  removeItem: (k: string) => {
    delete store[k];
  },
  clear: () => {
    for (const k of Object.keys(store)) delete store[k];
  }
};

type DocListener = (...args: any[]) => void;
const docListeners: Record<string, Set<DocListener>> = {};
const winListeners: Record<string, Set<DocListener>> = {};

const mockDocument: any = {
  visibilityState: 'visible',
  addEventListener: (ev: string, fn: DocListener) => {
    if (!docListeners[ev]) docListeners[ev] = new Set();
    docListeners[ev].add(fn);
  },
  removeEventListener: (ev: string, fn: DocListener) => {
    docListeners[ev]?.delete(fn);
  },
  dispatchVisibility: (state: 'visible' | 'hidden') => {
    mockDocument.visibilityState = state;
    docListeners.visibilitychange?.forEach((fn) => fn());
  }
};

(globalThis as any).localStorage = mockStorage;
(globalThis as any).sessionStorage = mockStorage;
(globalThis as any).window = globalThis;
(globalThis as any).document = mockDocument;
(globalThis as any).CustomEvent = class CustomEvent {
  type: string;
  detail: any;
  constructor(type: string, opts?: any) {
    this.type = type;
    this.detail = opts?.detail;
  }
};
(globalThis as any).dispatchEvent = () => true;
(globalThis as any).addEventListener = (ev: string, fn: DocListener) => {
  if (!winListeners[ev]) winListeners[ev] = new Set();
  winListeners[ev].add(fn);
};
(globalThis as any).removeEventListener = (ev: string, fn: DocListener) => {
  winListeners[ev]?.delete(fn);
};

const {
  STUDY_CHECKPOINT_INTERVAL_SECONDS,
  STUDY_INACTIVITY_TIMEOUT_MS,
  formatStopwatchSeconds,
  studyTimerService
} = await import('../src/services/studyTimerService.ts');
const { statisticsService } = await import('../src/services/statisticsService.ts');
const { activityService } = await import('../src/services/activityService.ts');
const { mergeUserCloudSyncPayload } = await import('../src/utils/statisticsRange.ts');

describe('Stage 9 — Real-time Activity Tracking, Timers & Cloud Persistence', () => {
  beforeEach(() => {
    mockStorage.clear();
    setItemCalls = 0;
    mockDocument.visibilityState = 'visible';
    studyTimerService.reset();
    statisticsService.reset();
    activityService.reset();
  });

  afterEach(() => {
    studyTimerService.reset();
  });

  it('9.1 Stoper 1s: pauzuje na visibilitychange hidden, wznawia na visible oraz wykrywa bezczynność', () => {
    assert.strictEqual(STUDY_CHECKPOINT_INTERVAL_SECONDS, 30);
    assert.strictEqual(STUDY_INACTIVITY_TIMEOUT_MS, 10 * 60 * 1000);
    assert.strictEqual(formatStopwatchSeconds(0), '00:00');
    assert.strictEqual(formatStopwatchSeconds(75), '01:15');
    assert.strictEqual(formatStopwatchSeconds(3665), '01:01:05');

    const startMs = Date.now();
    studyTimerService.setConfigForTesting({ checkpointIntervalSeconds: 30, inactivityTimeoutMs: 5000 });
    studyTimerService.startSession({
      sessionId: 'sess-vis-1',
      module: 'learning',
      subject: 'Matematyka',
      topic: 'Całki oznaczone',
      nowMs: startMs
    });

    // 4 aktywne sekundy na widocznej karcie
    for (let s = 1; s <= 4; s += 1) {
      studyTimerService.tick(startMs + s * 1000);
    }
    assert.strictEqual(studyTimerService.getSnapshot()?.activeSeconds, 4);
    assert.strictEqual(studyTimerService.getSnapshot()?.isPaused, false);

    // Przełączenie karty w tło -> automatyczna pauza + brak naliczania w tle
    mockDocument.dispatchVisibility('hidden');
    assert.strictEqual(studyTimerService.getSnapshot()?.isPaused, true);
    assert.strictEqual(studyTimerService.getSnapshot()?.pauseReason, 'tab_hidden');

    studyTimerService.tick(startMs + 5000);
    studyTimerService.tick(startMs + 6000);
    assert.strictEqual(studyTimerService.getSnapshot()?.activeSeconds, 4, 'Czas nie może płynąć przy ukrytej karcie');

    // Powrót do karty -> automatyczne wznowienie
    mockDocument.dispatchVisibility('visible');
    assert.strictEqual(studyTimerService.getSnapshot()?.isPaused, false);
    assert.strictEqual(studyTimerService.getSnapshot()?.pauseReason, null);

    // Kolejna interakcja + przekroczenie progu bezczynności (5000ms w konfiguracji testowej)
    studyTimerService.recordInteraction(startMs + 10_000);
    studyTimerService.tick(startMs + 11_000);
    assert.strictEqual(studyTimerService.getSnapshot()?.activeSeconds, 5);

    studyTimerService.tick(startMs + 16_000); // >= 5000ms od ostatniej interakcji
    assert.strictEqual(studyTimerService.getSnapshot()?.isPaused, true);
    assert.strictEqual(studyTimerService.getSnapshot()?.pauseReason, 'inactivity');
    assert.strictEqual(studyTimerService.getSnapshot()?.activeSeconds, 5);

    // Ponowna interakcja wznawia stoper po bezczynności
    studyTimerService.recordInteraction(startMs + 17_000);
    assert.strictEqual(studyTimerService.getSnapshot()?.isPaused, false);
  });

  it('9.2 Bezpieczne checkpointy co 30s bez spamowania localStorage co 1s i bez duplikacji czasu', () => {
    const startMs = 1_700_001_000_000;
    studyTimerService.startSession({
      sessionId: 'sess-chk-1',
      module: 'learning',
      subject: 'Fizyka',
      topic: 'Elektromagnetyzm',
      planId: 'plan-phy-1',
      nowMs: startMs
    });

    const storageWritesBeforeTicks = setItemCalls;

    // 1..29 sekund: TYLKO subskrypcje w pamięci, ZERO zapisów localStorage i ZERO zdarzeń
    for (let s = 1; s <= 29; s += 1) {
      studyTimerService.tick(startMs + s * 1000);
    }
    assert.strictEqual(setItemCalls, storageWritesBeforeTicks, 'Przez pierwsze 29s stoper nie może zapisywać do localStorage co 1s');
    assert.strictEqual(statisticsService.getEvents().length, 0);

    // 30. sekunda: zapis checkpointu #1 (30s)
    studyTimerService.tick(startMs + 30 * 1000);
    assert.ok(setItemCalls > storageWritesBeforeTicks, 'Checkpoint w 30s powinien bezpiecznie utrwalić postęp');
    assert.strictEqual(statisticsService.getEvents().length, 1);
    assert.strictEqual(statisticsService.getStatistics().totalStudySeconds, 30);

    // Kolejne sekundy (31..59): nadal zero dodatkowego zapisu przed upływem kolejnych 30s
    const writesAfterFirstCheckpoint = setItemCalls;
    for (let s = 31; s <= 59; s += 1) {
      studyTimerService.tick(startMs + s * 1000);
    }
    assert.strictEqual(setItemCalls, writesAfterFirstCheckpoint);

    // 60. sekunda + 5 sekund (łącznie 65s) + zakończenie sesji -> NADPISUJE ten sam rekord (NIE 30+60+65!)
    for (let s = 60; s <= 65; s += 1) {
      studyTimerService.tick(startMs + s * 1000);
    }
    const stoppedSeconds = studyTimerService.stopSession();
    assert.strictEqual(stoppedSeconds, 65);

    const events = statisticsService.getEvents();
    assert.strictEqual(events.length, 1, 'Checkpointy i stop muszą scalać się w jedno zdarzenie sesji');
    assert.strictEqual(events[0].durationSeconds, 65);
    assert.strictEqual(statisticsService.getStatistics().totalStudySeconds, 65);
    assert.strictEqual(activityService.getEvents().length, 1);
    assert.strictEqual(activityService.getEvents()[0].durationSeconds, 65);
  });

  it('9.3 Sub-minutowe sesje Chat/Learning oraz Quiz checkpointy zachowują dokładny czas bez dublowania', () => {
    // 45-sekundowa sesja materiału edukacyjnego i quizowy checkpoint scalany z finalnym wynikiem
    activityService.recordActivity({
      type: 'LEARNING_MATERIAL_VIEWED',
      durationSeconds: 45,
      subject: 'Biologia',
      topic: 'Genetyka',
      source: 'learning',
      details: { liveSessionId: 'learn-submin-1' }
    });

    assert.strictEqual(statisticsService.getStatistics().totalStudySeconds, 45);

    // Checkpoint quizu po 30s, następnie finalizacja quizu po 72s
    statisticsService.recordEvent({
      type: 'quiz',
      durationSeconds: 30,
      subject: 'Biologia',
      topic: 'Genetyka',
      details: { quizId: 'quiz-99', liveSessionId: 'quiz-quiz-99', isCheckpoint: true, isFinal: false }
    });
    statisticsService.recordEvent({
      type: 'quiz',
      durationSeconds: 72,
      subject: 'Biologia',
      topic: 'Genetyka',
      score: 95,
      details: { quizId: 'quiz-99', liveSessionId: 'quiz-quiz-99', isFinal: true }
    });

    const events = statisticsService.getEvents();
    assert.strictEqual(events.length, 2, 'Powinny istnieć dokładnie 2 zdarzenia: materiał + quiz');
    assert.strictEqual(statisticsService.getStatistics().totalStudySeconds, 45 + 72);
    assert.strictEqual(statisticsService.getStatistics().quizzesAverageScore, 95);
  });

  it('9.4 Cloud sync merge zachowuje User ID i bezpiecznie scala zdalne i lokalne zdarzenia bez utraty danych', () => {
    const existingCloud = {
      userId: 'usr-fixed-123',
      statisticsEvents: [
        {
          id: 'ev-remote-1',
          type: 'tutor',
          timestamp: '2026-11-10T10:00:00.000Z',
          durationSeconds: 600,
          durationMinutes: 10,
          linkedTutorSessionId: 'tut-100',
          details: { sessionId: 'tut-100' }
        }
      ],
      activity: [
        {
          id: 'act-remote-1',
          type: 'TUTOR_SESSION_COMPLETED',
          timestamp: '2026-11-10T10:00:00.000Z',
          durationSeconds: 600,
          durationMinutes: 10,
          linkedTutorSessionId: 'tut-100',
          details: { sessionId: 'tut-100' }
        }
      ],
      learningPlans: [
        {
          id: 'plan-1',
          title: 'Plan z chmury',
          subject: 'Chemia',
          topic: 'Kwasy i zasady',
          completedSteps: [1],
          steps: [{ stepNumber: 1, title: 'Wstęp', estimatedMinutes: 20 }],
          createdAt: '2026-11-10T09:00:00.000Z',
          updatedAt: '2026-11-10T10:00:00.000Z'
        }
      ]
    };

    // Klient wysyła nowe zdarzenie lokalne + próbę nadpisania id/userId/email (musi zostać odrzucone)
    const incomingBody = {
      id: 'evil-new-id',
      userId: 'other-user-999',
      email: 'spoof@example.com',
      statisticsEvents: [
        {
          id: 'ev-local-cp-1',
          type: 'exercise',
          timestamp: '2026-11-14T12:00:00.000Z',
          durationSeconds: 30,
          durationMinutes: 0.5,
          details: { liveSessionId: 'live-learn-77', isFinal: false }
        },
        {
          id: 'ev-local-final-1',
          type: 'exercise',
          timestamp: '2026-11-14T12:01:00.000Z',
          durationSeconds: 90,
          durationMinutes: 1.5,
          details: { liveSessionId: 'live-learn-77', isFinal: true }
        }
      ],
      activity: [
        {
          id: 'act-local-1',
          type: 'LEARNING_MATERIAL_VIEWED',
          timestamp: '2026-11-14T12:01:00.000Z',
          durationSeconds: 90,
          details: { liveSessionId: 'live-learn-77', isFinal: true }
        }
      ],
      learningPlans: []
    };

    const merged = mergeUserCloudSyncPayload('usr-fixed-123', existingCloud, incomingBody, '2026-11-14T12:02:00.000Z');

    assert.strictEqual(merged.userId, 'usr-fixed-123', 'Synchronizacja nie może nigdy zmienić ID użytkownika');
    assert.strictEqual(merged.id, undefined, 'Pole id z body nie może nadpisać dokumentu użytkownika');
    assert.strictEqual(merged.email, undefined);
    assert.strictEqual(merged.learningPlans.length, 1, 'Pusta tablica planów z klienta nie może wymazać planu w chmurze');
    assert.strictEqual(merged.statisticsEvents.length, 2, 'Zdalny tutor + 1 scalona sesja live (90s zamiast 30+90s)');
    assert.strictEqual(merged.activity.length, 2);
    assert.strictEqual(merged.serverVerifiedStats.totalVerifiedSeconds, 690);
    assert.strictEqual(merged.serverVerifiedStats.plansCount, 1);

    // Weryfikacja braku regresji Stage 6 (brak setInterval w StatisticsDashboard.tsx i subskrypcja studyTimerService)
    const dashboardSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/statistics/StatisticsDashboard.tsx'),
      'utf8'
    );
    assert.strictEqual(dashboardSrc.includes('setInterval('), false);
    assert.ok(dashboardSrc.includes('studyTimerService.subscribe('));
  });
});
