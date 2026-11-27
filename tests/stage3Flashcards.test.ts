import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { ecosystemService } from '../src/services/ecosystemService.ts';
import type { SavedFlashcardSession, FlashcardDeck } from '../src/types/index.ts';

describe('STAGE 3 — Flashcards: Progress, Persistence and Animations Suite', () => {

  it('3.1 Flashcard hover behavior: No physical lift or upward scale on flashcard cards', () => {
    const playerCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/flashcards/InteractiveFlashcardPlayer.tsx'),
      'utf8'
    );
    const learningViewCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    // W InteractiveFlashcardPlayer karta nie może mieć hover:-translate-y ani hover:scale
    assert.strictEqual(
      playerCode.includes('hover:-translate-y-1 hover:scale-[1.01]'),
      false,
      'InteractiveFlashcardPlayer should not have hover:-translate-y or hover:scale on flashcard'
    );

    // W sekcji Wszystkie Talie kafelki talii nie powinny podskakiwać na hover
    assert.strictEqual(
      learningViewCode.includes('hover:-translate-y-1.5 hover:scale-[1.01]'),
      false,
      'LearningView deck cards should not have hover:-translate-y or hover:scale'
    );
  });

  it('3.2 Correct progress in All Decks: 100% reached and deep cloning in ecosystemService', () => {
    // Utwórz testową talię w ecosystemService
    const testDeck = ecosystemService.createDeck({
      title: 'Talia Testowa Stage 3',
      categoryName: 'Biologia Test',
      topicName: 'Komórka',
      cards: [
        { front: 'Mitochondrium', back: 'Centrum energetyczne komórki' },
        { front: 'Rybosomy', back: 'Synteza białek' }
      ]
    });

    assert.ok(testDeck && testDeck.id, 'Test deck should be created');
    assert.strictEqual(testDeck.cards.length, 2);

    // Sprawdź stan początkowy - 0% opanowania
    let decks = ecosystemService.getDecks();
    let current = decks.find((d) => d.id === testDeck.id);
    assert.ok(current);
    let masteredCount = current.cards.filter((c) => c.status === 'mastered').length;
    assert.strictEqual(masteredCount, 0);

    // Oznacz pierwszą kartę jako mastered
    ecosystemService.updateCardReview(testDeck.cards[0].id, true);
    decks = ecosystemService.getDecks();
    current = decks.find((d) => d.id === testDeck.id);
    assert.ok(current);
    masteredCount = current.cards.filter((c) => c.status === 'mastered').length;
    assert.strictEqual(masteredCount, 1);
    let percent = Math.round((masteredCount / current.cards.length) * 100);
    assert.strictEqual(percent, 50);

    // Oznacz drugą kartę jako mastered -> 100% opanowania
    ecosystemService.updateCardReview(testDeck.cards[1].id, true);
    decks = ecosystemService.getDecks();
    current = decks.find((d) => d.id === testDeck.id);
    assert.ok(current);
    masteredCount = current.cards.filter((c) => c.status === 'mastered').length;
    assert.strictEqual(masteredCount, 2);
    percent = Math.round((masteredCount / current.cards.length) * 100);
    assert.strictEqual(percent, 100, 'All cards mastered must yield 100% progress');

    // Deep copy check: modyfikacja zewnętrznego obiektu nie psuje stanu wewnętrznego serwisu
    current.cards[0].status = 'new';
    const freshDecks = ecosystemService.getDecks();
    const freshCurrent = freshDecks.find((d) => d.id === testDeck.id);
    assert.strictEqual(freshCurrent?.cards[0].status, 'mastered', 'getDecks must return fresh clones');

    // Sprzątanie po teście
    ecosystemService.deleteDeck(testDeck.id);
  });

  it('3.3 Smooth review-card animations: Container overflow-hidden and zero confetti on flashcard review', () => {
    const playerCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/flashcards/InteractiveFlashcardPlayer.tsx'),
      'utf8'
    );

    // Kontener musi mieć overflow-hidden, by zapobiec wychodzeniu karty poza kontener
    assert.ok(
      playerCode.includes('overflow-hidden rounded-3xl py-1 sm:py-2'),
      'Flashcard container must have overflow-hidden to prevent bleeding during slide'
    );

    // Brak wywołania confetti w handleMastered
    const masteredSection = playerCode.slice(playerCode.indexOf('handleMastered'), playerCode.indexOf('handleRepeat'));
    assert.strictEqual(
      masteredSection.includes('triggerSuccessConfetti'),
      false,
      'Ordinary flashcard review must not trigger confetti'
    );
  });

  it('3.4 Preserve review progress when closing: Active session persistence lifecycle', () => {
    const testSession: SavedFlashcardSession = {
      sessionId: 'deck_stage3_test_deck',
      deckId: 'stage3_test_deck',
      title: 'Sesja sprawdzająca trwałość',
      totalCardsCount: 10,
      remainingCardIds: ['fc-4', 'fc-5', 'fc-6'],
      masteredIds: ['fc-1', 'fc-2'],
      repeatIds: ['fc-3'],
      currentIndex: 1,
      isCompleted: false,
      savedAt: new Date().toISOString()
    };

    // Zapis sesji w serwisie
    ecosystemService.saveActiveSession(testSession);

    // Pobranie zapisanej sesji
    const retrieved = ecosystemService.getActiveSession('deck_stage3_test_deck');
    assert.ok(retrieved, 'Saved session must be retrievable');
    assert.strictEqual(retrieved.sessionId, testSession.sessionId);
    assert.strictEqual(retrieved.totalCardsCount, 10);
    assert.deepStrictEqual(retrieved.remainingCardIds, ['fc-4', 'fc-5', 'fc-6']);
    assert.deepStrictEqual(retrieved.masteredIds, ['fc-1', 'fc-2']);
    assert.deepStrictEqual(retrieved.repeatIds, ['fc-3']);
    assert.strictEqual(retrieved.currentIndex, 1);

    // Wyczyszczenie sesji po ukończeniu
    ecosystemService.clearActiveSession('deck_stage3_test_deck');
    const cleared = ecosystemService.getActiveSession('deck_stage3_test_deck');
    assert.strictEqual(cleared, null, 'Active session must be null after clearing');
  });

  it('3.5 Button arrangement: Coherent grouping of AI set, Add card and Goal in Flashcards', () => {
    const learningViewCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    // Sprawdź, czy przyciski akcji są zgrupowane w horyzontalnym kontenerze
    assert.ok(
      learningViewCode.includes('flex flex-wrap items-center gap-2 sm:gap-2.5'),
      'Action buttons must use responsive horizontal wrapping without vertical stacking'
    );
    assert.ok(
      learningViewCode.includes('Nowy zestaw AI') &&
      learningViewCode.includes('Dodaj fiszkę') &&
      learningViewCode.includes('Utwórz cel'),
      'Action buttons must include AI set, Add card and Create goal'
    );
  });

  it('3.6 Review Queue & 3.8 Mastered-card animation: Trash removal confirmation and single smooth transition', () => {
    const learningViewCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    // Potwierdzenie usunięcia z kolejki powtórek
    assert.ok(
      learningViewCode.includes('confirmRemoveFromQueue') &&
      learningViewCode.includes('Usunąć z kolejki powtórek?'),
      'Review queue must ask for confirmation when removing an item'
    );

    // Rysujący się okrągły checkmark przy opanowywaniu
    assert.ok(
      learningViewCode.includes('AnimatedCircularCheckmark') &&
      learningViewCode.includes('handleCardMarkMastered'),
      'Review queue items must support marking as mastered with circular checkmark'
    );

    // Płynne przejście animacji bez confetti i bez szarpania (lot ku menu Opanowane)
    assert.ok(
      learningViewCode.includes('opacity: 0') &&
      (learningViewCode.includes('duration: 0.52') || learningViewCode.includes('duration: 0.65') || learningViewCode.includes('duration: 0.32')),
      'Resolving animation must be a smooth transition'
    );
  });

  it('3.7 Unpinned sub-navigation in Postępy i Błędy & Flight +1 animation to Opanowane', () => {
    const learningViewCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    // Kapsułka w sekcji postępów jest odpięta (statyczna bez sticky top-14 z-20)
    assert.strictEqual(
      learningViewCode.includes('sticky top-14 z-20'),
      false,
      'Subnav capsule in Postępy i Błędy must not be sticky'
    );
    assert.ok(
      learningViewCode.includes('learning-postepy-subnav-pill') &&
      learningViewCode.includes('borderless={false}'),
      'Subnav capsule in Postępy i Błędy must use capsule overlay FloatingCapsuleNav like Flashcards'
    );

    // Animacja lotu kafelka ku zakładce Opanowane oraz nieobcięte pojawienie się +1
    assert.ok(
      learningViewCode.includes('resolveTargetOffset') &&
      learningViewCode.includes('showMasteredPlusOne') &&
      learningViewCode.includes('masteredTabCoords') &&
      learningViewCode.includes('capsule-tab-opanowane'),
      'LearningView must calculate flight vector towards capsule-tab-opanowane and trigger unclipped +1'
    );
  });
});
