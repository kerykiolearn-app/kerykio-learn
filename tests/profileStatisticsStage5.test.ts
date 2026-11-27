import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, beforeEach } from 'node:test';
import { buildFlashcardTimelineEntries } from '../src/utils/statisticsRange.ts';
import type { FlashcardCategory, FlashcardDeck, LearningActivityEvent } from '../src/types/index.ts';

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
}

describe('Stage 5: Flashcard Statistics, Review Timeline & Direct Deck Navigation', () => {
  beforeEach(() => {
    setupMockStorage();
  });

  it('1. Enriches flashcard timeline entries with IANA date/time, resolved deck/subject, session duration, and review type', () => {
    const categories: FlashcardCategory[] = [
      { id: 'cat-101', name: 'Biologia', topics: ['Metabolizm'] }
    ];
    const decks: FlashcardDeck[] = [
      {
        id: 'deck-bio-1',
        title: 'Oddychanie komórkowe',
        categoryId: 'cat-101',
        topicId: 'Metabolizm',
        createdAt: '2026-11-10T10:00:00.000Z',
        cards: [
          {
            id: 'card-atp-1',
            front: 'ATP',
            back: 'Nośnik energii',
            categoryId: 'cat-101',
            topic: 'Metabolizm',
            correctCount: 1,
            wrongCount: 0,
            consecutiveCorrect: 1,
            status: 'mastered',
            lastReviewed: '2026-11-10T10:00:00.000Z'
          }
        ]
      }
    ];

    const events: LearningActivityEvent[] = [
      {
        id: 'ev-fc-summary',
        // 23:30 UTC -> 00:30 next day in Europe/Warsaw (14 lis 2026)
        timestamp: '2026-11-13T23:30:00.000Z',
        type: 'flashcard',
        durationMinutes: 4.5,
        durationSeconds: 270,
        subject: 'cat-101',
        topic: 'Metabolizm',
        details: {
          isSessionSummary: true,
          deckId: 'deck-bio-1',
          deckTitle: 'Oddychanie komórkowe',
          cardsReviewed: 6,
          masteredCount: 5
        }
      },
      {
        id: 'ev-fc-legacy-card',
        timestamp: '2026-11-13T18:15:00.000Z',
        type: 'flashcard',
        durationMinutes: 0,
        durationSeconds: 0,
        subject: 'cat-101',
        linkedTutorSessionId: 'tut-live-9',
        details: {
          cardId: 'card-atp-1',
          mastered: true
        }
      }
    ];

    const entries = buildFlashcardTimelineEntries(events, decks, categories, 'Europe/Warsaw');
    assert.strictEqual(entries.length, 2);

    const [summary, legacyCard] = entries;
    assert.strictEqual(summary.id, 'ev-fc-summary');
    assert.strictEqual(summary.deckId, 'deck-bio-1');
    assert.strictEqual(summary.deckLabel, 'Oddychanie komórkowe');
    assert.strictEqual(summary.subjectLabel, 'Biologia');
    assert.ok(summary.dateLabel.includes('14'), `Expected Warsaw date 14, got ${summary.dateLabel}`);
    assert.strictEqual(summary.timeLabel, '00:30');
    assert.strictEqual(summary.durationSeconds, 270);
    assert.strictEqual(summary.hasDuration, true);
    assert.strictEqual(summary.reviewTypeLabel, 'Sesja fiszek • Powtórzono 6 (5 opanow.)');

    // Legacy event without explicit deckId resolves via cardId
    assert.strictEqual(legacyCard.deckId, 'deck-bio-1');
    assert.strictEqual(legacyCard.subjectLabel, 'Biologia');
    assert.strictEqual(legacyCard.hasDuration, false);
    assert.strictEqual(legacyCard.durationSeconds, 0);
    assert.strictEqual(legacyCard.reviewTypeLabel, 'Powtórka • Opanowano');
    assert.strictEqual(legacyCard.isTutorLive, true);
  });

  it('2. Persists deckId and deckTitle across FLASHCARD_REVIEWED and FLASHCARD_SESSION_COMPLETED in InteractiveFlashcardPlayer', () => {
    const playerPath = path.resolve(process.cwd(), 'src/components/flashcards/InteractiveFlashcardPlayer.tsx');
    const content = fs.readFileSync(playerPath, 'utf8');

    assert.ok(content.includes('deckId: resolvedDeckId'), 'FLASHCARD_SESSION_COMPLETED must save deckId');
    assert.ok(content.includes('deckTitle: resolvedDeckTitle'), 'FLASHCARD_SESSION_COMPLETED must save deckTitle');
    assert.ok(content.includes('deckId: currentDeck?.id || deckId'), 'FLASHCARD_REVIEWED must save deckId');
  });

  it('3. Wires ProfileView -> App -> LearningView deck navigation and uses transparent timeline without internal scrollbar', () => {
    const profileContent = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/profile/ProfileView.tsx'),
      'utf8'
    );
    const appContent = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const learningContent = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );
    const dashboardContent = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/statistics/StatisticsDashboard.tsx'),
      'utf8'
    );

    assert.ok(
      profileContent.includes('onNavigateToLearning(section, options?.deckId'),
      'ProfileView must forward StatisticsDashboard navigation with optional deckId'
    );
    assert.ok(
      appContent.includes('setLearningTargetDeckId(deckId || null)'),
      'App must track target deckId when navigating from Statistics to LearningView'
    );
    assert.ok(
      learningContent.includes('openFlashcardDeckById'),
      'LearningView must open specific flashcard deck when initialDeckId is provided'
    );

    // Isolate the Flashcard tab markup to verify no internal scrollbar exists in Flashcard timeline
    const fcStart = dashboardContent.indexOf("statsSubTab === 'flashcards'");
    const fcEnd = dashboardContent.indexOf("statsSubTab === 'reviews'");
    const fcSection = dashboardContent.slice(fcStart, fcEnd);

    assert.strictEqual(
      fcSection.includes('overflow-y-auto'),
      false,
      'Flashcard timeline must not trap entries inside an internal scrollbar'
    );
    assert.ok(fcSection.includes('Otwórz fiszki →'), 'Flashcard timeline must include Otwórz fiszki → button');
    assert.ok(fcSection.includes("handleOpenSection('fiszki')"), 'Header Otwórz fiszki → must open general flashcards categories view without jumping into an arbitrary deck');
    assert.ok(
      fcSection.includes('lg:top-1') || (fcSection.includes('<TimelineStickyHeader') && dashboardContent.includes('lg:top-1')),
      'Timeline sticky header in ProfileView must align inline with top nav menu'
    );
    assert.ok(fcSection.includes('Otwórz talię →'), 'Flashcard timeline rows must link to specific deck');
  });
});
