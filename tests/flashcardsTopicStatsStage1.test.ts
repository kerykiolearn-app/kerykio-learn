import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  ecosystemService,
  computeFlashcardReviewStats
} from '../src/services/ecosystemService.ts';
import type { TrackedFlashcardItem } from '../src/types/index.ts';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, val: string) {
      store.set(key, String(val));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    get length() {
      return store.size;
    }
  };
}

describe('STAGE 1 — Flashcard Topic Statistics (Mastered & To Review)', () => {
  beforeEach(() => {
    const ls = createMemoryStorage();
    (globalThis as any).localStorage = ls;
    (globalThis as any).window = { localStorage: ls, dispatchEvent: () => true };
    ecosystemService.reset();
    ecosystemService.reloadForUser();
  });

  it('1.1 computeFlashcardReviewStats distinguishes total vs mastered vs toReview and deduplicates IDs', () => {
    const cards: TrackedFlashcardItem[] = [
      { id: 'c1', front: 'Q1', back: 'A1', status: 'mastered', reviewCount: 1, wrongCount: 0 },
      { id: 'c2', front: 'Q2', back: 'A2', status: 'learning', reviewCount: 1, wrongCount: 1 },
      { id: 'c3', front: 'Q3', back: 'A3', status: 'new', reviewCount: 0, wrongCount: 0 },
      // Duplikat ID 'c1' nie może być policzony dwukrotnie
      { id: 'c1', front: 'Q1', back: 'A1', status: 'mastered', reviewCount: 1, wrongCount: 0 }
    ];

    const stats = computeFlashcardReviewStats(cards);
    assert.strictEqual(stats.total, 3);
    assert.strictEqual(stats.mastered, 1);
    assert.strictEqual(stats.toReview, 2, 'Both new and learning cards belong to Do powtórki');
    assert.strictEqual(stats.learning, 1);
    assert.strictEqual(stats.unseen, 1);
    assert.strictEqual(stats.progressPercent, 33);
  });

  it('1.2 getTopicStats updates cleanly on review changes, deletions, moves, and persists to localStorage', () => {
    const deck = ecosystemService.createDeck({
      title: 'Biologia Komórki',
      categoryName: 'Biologia',
      topicName: 'Organella',
      cards: [
        { front: 'Mitochondrium', back: 'ATP' },
        { front: 'Rybosom', back: 'Białka' },
        { front: 'Lizosom', back: 'Trawienie' },
        { front: 'Aparat Golgiego', back: 'Sortowanie' }
      ]
    });

    const cat = ecosystemService.getCategories().find((c) => c.name === 'Biologia');
    assert.ok(cat, 'Category Biologia should exist');

    // Stan początkowy: 0 mastered, 4 toReview (nowe karty są do powtórki)
    let stats = ecosystemService.getTopicStats(cat!.id, 'Organella');
    assert.strictEqual(stats.total, 4);
    assert.strictEqual(stats.mastered, 0);
    assert.strictEqual(stats.toReview, 4);

    // Oznaczenie 2 kart jako opanowane, 1 jako do powtórki
    ecosystemService.updateCardReview(deck.cards[0].id, true);
    ecosystemService.updateCardReview(deck.cards[1].id, true);
    ecosystemService.updateCardReview(deck.cards[2].id, false);

    stats = ecosystemService.getTopicStats(cat!.id, 'Organella');
    assert.strictEqual(stats.total, 4);
    assert.strictEqual(stats.mastered, 2);
    assert.strictEqual(stats.toReview, 2);
    assert.strictEqual(stats.progressPercent, 50);

    // Zmiana statusu pierwszej opanowanej karty z powrotem na "Do powtórki"
    ecosystemService.updateCardReview(deck.cards[0].id, false);
    stats = ecosystemService.getTopicStats(cat!.id, 'Organella');
    assert.strictEqual(stats.mastered, 1);
    assert.strictEqual(stats.toReview, 3);

    // Usunięcie karty — usunięta karta nie może być liczona ani w total, ani w toReview
    ecosystemService.deleteCard(deck.cards[3].id);
    stats = ecosystemService.getTopicStats(cat!.id, 'Organella');
    assert.strictEqual(stats.total, 3);
    assert.strictEqual(stats.mastered, 1);
    assert.strictEqual(stats.toReview, 2);

    // Przeniesienie karty do innego tematu aktualizuje oba liczniki bez duplikatów
    ecosystemService.createTopic(cat!.id, 'Transport błonowy');
    ecosystemService.moveCard(deck.cards[2].id, cat!.id, 'Transport błonowy');

    const organellaAfterMove = ecosystemService.getTopicStats(cat!.id, 'Organella');
    const transportStats = ecosystemService.getTopicStats(cat!.id, 'Transport błonowy');
    assert.strictEqual(organellaAfterMove.total, 2);
    assert.strictEqual(organellaAfterMove.mastered, 1);
    assert.strictEqual(organellaAfterMove.toReview, 1);
    assert.strictEqual(transportStats.total, 1);
    assert.strictEqual(transportStats.mastered, 0);
    assert.strictEqual(transportStats.toReview, 1);

    // Symulacja odświeżenia / ponownego odczytu stanu z localStorage
    const decksStorageKey = ecosystemService.getStorageKey('decks');
    const savedDecksJson = (globalThis as any).localStorage.getItem(decksStorageKey);
    assert.ok(savedDecksJson, `Decks must persist in localStorage under ${decksStorageKey}`);

    ecosystemService.reloadForUser();
    const statsAfterReload = ecosystemService.getTopicStats(cat!.id, 'Organella');
    assert.strictEqual(statsAfterReload.total, 2);
    assert.strictEqual(statsAfterReload.mastered, 1);
    assert.strictEqual(statsAfterReload.toReview, 1);
  });

  it('1.3 LearningView topic cards render both Mastered and To Review counters directly', () => {
    const code = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    assert.ok(
      code.includes('Opanowane: {topicStats.mastered}'),
      'Topic card must render Mastered counter'
    );
    assert.ok(
      code.includes('Do powtórki: {topicStats.toReview}'),
      'Topic card must render To Review counter directly in topic list'
    );
    assert.ok(
      code.includes('const deckStats = computeFlashcardReviewStats(deck.cards || []);'),
      'All Decks tab must use unified deduplicated stats (including new + learning in To Review)'
    );
  });
});
