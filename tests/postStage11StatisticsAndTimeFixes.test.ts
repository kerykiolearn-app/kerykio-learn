import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';

const storageMap = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => (storageMap.has(key) ? storageMap.get(key)! : null),
  setItem: (key: string, val: string) => {
    storageMap.set(key, String(val));
  },
  removeItem: (key: string) => {
    storageMap.delete(key);
  },
  clear: () => {
    storageMap.clear();
  }
};
(globalThis as any).sessionStorage = (globalThis as any).localStorage;
(globalThis as any).window = globalThis;
(globalThis as any).document = {
  visibilityState: 'visible',
  addEventListener: () => {},
  removeEventListener: () => {}
};
(globalThis as any).addEventListener = () => {};
(globalThis as any).removeEventListener = () => {};
(globalThis as any).dispatchEvent = () => true;
(globalThis as any).CustomEvent = class CustomEvent {
  type: string;
  detail: any;
  constructor(type: string, opts?: any) {
    this.type = type;
    this.detail = opts?.detail;
  }
};

const { buildFlashcardTimelineEntries, buildActivityLogEntries } = await import(
  '../src/utils/statisticsRange.ts'
);
const { studyTimerService } = await import('../src/services/studyTimerService.ts');
const { statisticsService } = await import('../src/services/statisticsService.ts');
const { activityService } = await import('../src/services/activityService.ts');

const readSrc = (relPath: string) =>
  fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');

describe('Post-Stage-11 Regression Fixes: Exact Navigation & True Real-Time Seconds', () => {
  beforeEach(() => {
    storageMap.clear();
    studyTimerService.reset();
    statisticsService.reset();
    activityService.reset();
  });

  it('Bug 1: buildFlashcardTimelineEntries resolves exact deck by deckId, cardId, deckTitle, and subject without colliding with newer top decks', () => {
    const categories = [
      { id: 'cat-mat', name: 'Matematyka', topics: ['Trygonometria'], icon: '📐', color: '#818cf8' },
      { id: 'cat-bio', name: 'Biologia', topics: ['Komórka'], icon: '🧬', color: '#34d399' },
      { id: 'cat-pol', name: 'Język polski', topics: ['Komórka'], icon: '📚', color: '#f472b6' }
    ];

    // Tablica talii w kolejności jak w ecosystemService (najnowsze na początku indeksu 0)
    const decks = [
      {
        id: 'deck-newest-top',
        title: 'Trygonometria - Wzory redukcyjne',
        categoryId: 'cat-mat',
        topicId: 'Trygonometria',
        cards: [{ id: 'c-new', front: 'sin(90-x)', back: 'cos(x)', topic: 'Trygonometria', categoryId: 'cat-mat' }],
        createdAt: '2026-11-10T10:00:00Z'
      },
      {
        id: 'deck-older-bottom',
        title: 'Trygonometria - Podstawy',
        categoryId: 'cat-mat',
        topicId: 'Trygonometria',
        cards: [{ id: 'c-old', front: 'sin^2+cos^2', back: '1', topic: 'Trygonometria', categoryId: 'cat-mat' }],
        createdAt: '2026-11-01T10:00:00Z'
      },
      {
        id: 'deck-pol-komorka',
        title: 'Wiersz o komórce',
        categoryId: 'cat-pol',
        topicId: 'Komórka',
        cards: [{ id: 'c-pol', front: 'A', back: 'B', topic: 'Komórka', categoryId: 'cat-pol' }],
        createdAt: '2026-11-09T10:00:00Z'
      },
      {
        id: 'deck-bio-komorka',
        title: 'Budowa komórki',
        categoryId: 'cat-bio',
        topicId: 'Komórka',
        cards: [{ id: 'c-bio', front: 'Mitochondrium', back: 'ATP', topic: 'Komórka', categoryId: 'cat-bio' }],
        createdAt: '2026-11-05T10:00:00Z'
      }
    ] as any[];

    const events = [
      {
        id: 'ev-by-title',
        type: 'flashcard' as const,
        timestamp: '2026-11-14T12:00:00.000Z',
        durationMinutes: 1.5,
        durationSeconds: 90,
        subject: 'Matematyka',
        topic: 'Trygonometria',
        details: { deckTitle: 'Trygonometria - Podstawy', isSessionSummary: true }
      },
      {
        id: 'ev-by-card',
        type: 'flashcard' as const,
        timestamp: '2026-11-14T11:00:00.000Z',
        durationMinutes: 0,
        durationSeconds: 0,
        subject: 'Matematyka',
        topic: 'Trygonometria',
        details: { cardId: 'c-old', mastered: true }
      },
      {
        id: 'ev-by-subject-scope',
        type: 'flashcard' as const,
        timestamp: '2026-11-14T10:00:00.000Z',
        durationMinutes: 1,
        durationSeconds: 60,
        subject: 'Biologia',
        topic: 'Komórka',
        details: { mastered: true }
      }
    ];

    const entries = buildFlashcardTimelineEntries(events as any, decks, categories as any, 'Europe/Warsaw');
    assert.equal(entries[0].deckId, 'deck-older-bottom');
    assert.equal(entries[0].deckTitle, 'Trygonometria - Podstawy');
    assert.equal(entries[1].deckId, 'deck-older-bottom');
    assert.equal(entries[1].cardId, 'c-old');
    assert.equal(entries[2].deckId, 'deck-bio-komorka');
  });

  it('Bug 2: buildActivityLogEntries preserves distinct conversationId, tutorSessionId, quizId, and deck targets per row', () => {
    const decks = [
      {
        id: 'deck-top',
        title: 'Nowa talia',
        categoryId: 'cat-1',
        topicId: 'Fizyka',
        cards: [],
        createdAt: '2026-11-10T10:00:00Z'
      },
      {
        id: 'deck-target',
        title: 'Fizyka jądrowa',
        categoryId: 'cat-1',
        topicId: 'Fizyka',
        cards: [{ id: 'card-77', front: 'Alfa', back: 'He', topic: 'Fizyka', categoryId: 'cat-1' }],
        createdAt: '2026-11-01T10:00:00Z'
      }
    ] as any[];

    const events = [
      {
        id: 'ev-chat-1',
        type: 'chat' as const,
        timestamp: '2026-11-14T15:00:00.000Z',
        durationMinutes: 0.5,
        durationSeconds: 30,
        subject: 'Chemia',
        topic: 'Wiązania jonowe',
        details: { convId: 'conv-chem-2' }
      },
      {
        id: 'ev-chat-2',
        type: 'chat' as const,
        timestamp: '2026-11-14T14:00:00.000Z',
        durationMinutes: 0.75,
        durationSeconds: 45,
        subject: 'Matematyka',
        topic: 'Całki oznaczone',
        details: { convId: 'conv-math-1' }
      },
      {
        id: 'ev-tutor-1',
        type: 'tutor' as const,
        timestamp: '2026-11-14T13:00:00.000Z',
        durationMinutes: 2,
        durationSeconds: 120,
        subject: 'Biologia',
        topic: 'Genetyka',
        linkedTutorSessionId: 'tutor-session-99'
      },
      {
        id: 'ev-quiz-1',
        type: 'quiz' as const,
        timestamp: '2026-11-14T12:00:00.000Z',
        durationMinutes: 1.25,
        durationSeconds: 75,
        score: 85,
        subject: 'Historia',
        topic: 'XX wiek',
        details: { quizId: 'quiz-hist-42' }
      },
      {
        id: 'ev-flash-1',
        type: 'flashcard' as const,
        timestamp: '2026-11-14T11:00:00.000Z',
        durationMinutes: 1,
        durationSeconds: 60,
        subject: 'Fizyka',
        topic: 'Fizyka',
        details: { cardId: 'card-77', deckTitle: 'Fizyka jądrowa', isSessionSummary: true }
      }
    ];

    const log = buildActivityLogEntries(events as any, { decks, timeZone: 'Europe/Warsaw' });
    assert.deepEqual(log[0].navTarget, {
      kind: 'tab',
      tab: 'chat',
      conversationId: 'conv-chem-2',
      topicHint: 'Wiązania jonowe',
      timestamp: '2026-11-14T15:00:00.000Z'
    });
    assert.deepEqual(log[1].navTarget, {
      kind: 'tab',
      tab: 'chat',
      conversationId: 'conv-math-1',
      topicHint: 'Całki oznaczone',
      timestamp: '2026-11-14T14:00:00.000Z'
    });
    assert.deepEqual(log[2].navTarget, {
      kind: 'tab',
      tab: 'tutor',
      conversationId: 'tutor-session-99',
      topicHint: 'Genetyka',
      timestamp: '2026-11-14T13:00:00.000Z'
    });
    assert.deepEqual(log[3].navTarget, {
      kind: 'section',
      section: 'quizy',
      quizId: 'quiz-hist-42'
    });
    assert.deepEqual(log[4].navTarget, {
      kind: 'section',
      section: 'fiszki',
      deckId: 'deck-target',
      cardId: 'card-77',
      deckTitle: 'Fizyka jądrowa'
    });
  });

  it('Bug 3: Real-time chat timer records exact 30s without hardcoded 20s/message or 60s floors', () => {
    // 1. Wysłanie wiadomości edukacyjnej w czacie z durationSeconds: 0 nie tworzy fałszywych 20s ani 60s w statisticsService
    activityService.recordActivity({
      type: 'CHAT_MESSAGE_SENT',
      durationMinutes: 0,
      durationSeconds: 0,
      subject: 'Matematyka',
      topic: 'Równania kwadratowe',
      source: 'chat',
      details: { isEducational: true, convId: 'conv-real-30s' }
    });
    assert.equal(
      statisticsService.getEvents().filter((e) => e.type === 'chat').length,
      0,
      'CHAT_MESSAGE_SENT with 0s must not fabricate synthetic chat time in statisticsService'
    );

    // 2. Stoper studyTimerService dla modułu chat liczy dokładne 30 realnych sekund i przekazuje convId
    studyTimerService.startSession({
      sessionId: 'chat-conv-real-30s',
      module: 'chat',
      convId: 'conv-real-30s',
      subject: 'Matematyka',
      topic: 'Równania kwadratowe',
      nowMs: 1_000_000
    });
    for (let s = 1; s <= 30; s++) {
      studyTimerService.tick(1_000_000 + s * 1000);
    }
    const elapsed = studyTimerService.stopSession();
    assert.equal(elapsed, 30);

    const chatStats = statisticsService.getEvents().filter((e) => e.type === 'chat');
    assert.equal(chatStats.length, 1);
    assert.equal(chatStats[0].durationSeconds, 30);
    assert.equal(chatStats[0].durationMinutes, 0.5);
    assert.equal(chatStats[0].details?.convId, 'conv-real-30s');
  });

  it('Bug 1-3 Source Contracts: Keyed Interactive Players, handleNavigateToTab, zero 20s chat hack, zero 60s chart floor', () => {
    const appSrc = readSrc('src/App.tsx');
    const learningSrc = readSrc('src/components/learning/LearningView.tsx');
    const chartSrc = readSrc('src/components/statistics/HourlyActivityLineChart.tsx');
    const tutorSrc = readSrc('src/components/tutor/TutorView.tsx');

    assert.ok(
      appSrc.includes('const handleNavigateToTab'),
      'App must expose handleNavigateToTab for exact conversation deep-linking'
    );
    assert.ok(
      !appSrc.includes('durationSeconds: 20'),
      'App must not hardcode fake 20s durationSeconds on CHAT_MESSAGE_SENT'
    );
    assert.ok(
      appSrc.includes("module: 'chat'"),
      'App must track active chat time via real-time studyTimerService stopwatch'
    );
    assert.ok(
      learningSrc.includes("key={activeStudyDeckId || activeStudyTitle || 'flashcard-player'}"),
      'InteractiveFlashcardPlayer must have a key tied to activeStudyDeckId to prevent stale state reuse'
    );
    assert.ok(
      learningSrc.includes('key={activePlayingQuizId}'),
      'InteractiveQuizPlayer must have a key tied to activePlayingQuizId'
    );
    assert.ok(
      !chartSrc.includes('Math.max(60,'),
      'HourlyActivityLineChart must not clamp sub-minute (<60s) peaks to 60s'
    );
    assert.ok(
      !tutorSrc.includes('const durationMins = Math.max(1,'),
      'TutorView must preserve exact sub-minute durationMinutes without 1-minute floor'
    );
  });

  it('OnboardingModal applies real Gaussian blur to background shell and translucent frosted backdrop across all views', () => {
    const onboardingSrc = readSrc('src/components/profile/OnboardingModal.tsx');
    const appSrc = readSrc('src/App.tsx');
    const cssSrc = readSrc('src/index.css');
    const occurrences = onboardingSrc.split('onboarding-strong-backdrop').length - 1;
    assert.equal(
      occurrences,
      3,
      'OnboardingModal must render dedicated .onboarding-strong-backdrop layer on loading, choice, and wizard screens'
    );
    assert.ok(
      appSrc.includes('onboarding-background-blur'),
      'App.tsx must apply .onboarding-background-blur to the Sidebar + main shell when onboarding is open'
    );
    assert.ok(
      cssSrc.includes('.onboarding-background-blur') && cssSrc.includes('filter: blur(22px)'),
      'index.css must define .onboarding-background-blur with real CSS Gaussian blur'
    );
    assert.ok(
      cssSrc.includes('.onboarding-strong-backdrop') && cssSrc.includes('0.36'),
      'index.css must keep .onboarding-strong-backdrop translucent so the blurred background shapes shine through'
    );
  });

  it('ChatView textarea and keyboard-nav-enhanced do not paint rectangular indigo outline inside rounded chat capsule', () => {
    const cssSrc = readSrc('src/index.css');
    const chatSrc = readSrc('src/components/chat/ChatView.tsx');
    assert.ok(
      !cssSrc.includes('html.keyboard-nav-enhanced textarea:focus-visible') &&
        !cssSrc.includes('html.keyboard-nav-enhanced input:focus-visible'),
      'index.css must not force !important rectangular outlines on text inputs or textareas under html.keyboard-nav-enhanced'
    );
    assert.ok(
      chatSrc.includes('focus:outline-none focus-visible:outline-none focus:ring-0'),
      'ChatView composer textarea must suppress inner focus outlines inside its rounded capsule'
    );
  });
});
