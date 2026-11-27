import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

describe('STAGE 3 — Flashcard Flip Visual Refinement & Internal Capsules', () => {
  it('3.1 InteractiveFlashcardPlayer removes full-card color highlight and keeps identical Liquid Glass surface on front & back', () => {
    const code = fs.readFileSync(
      path.join(process.cwd(), 'src/components/flashcards/InteractiveFlashcardPlayer.tsx'),
      'utf8'
    );

    assert.strictEqual(
      code.includes('bg-indigo-950/70'),
      false,
      'Flipped flashcard must NOT fill the entire card with strong indigo background'
    );
    assert.strictEqual(
      code.includes('rgba(79,70,229,0.28)'),
      false,
      'Flipped flashcard must NOT apply a heavy colored shadow highlight'
    );
    assert.strictEqual(
      code.includes('bg-indigo-900/25 border border-indigo-400/25 rounded-2xl'),
      false,
      'Internal explanation block must NOT use the old tinted rectangular highlight'
    );
    assert.ok(
      code.includes('rounded-full border shrink-0 bg-white/[0.06]'),
      'Side badge label should use subtle translucent capsule geometry'
    );
    assert.ok(
      code.includes('{isFlipped ? currentCard.back : currentCard.front}') &&
        code.includes('{currentCard.explanation}'),
      'Original flipped card content (back definition + explanation) must be preserved intact'
    );
    assert.ok(
      code.includes('setIsFlipped((prev) => !prev)'),
      'Card flip click interaction must remain intact'
    );
  });

  it('3.2 LearningView flashcard list cards preserve clear Front, Back, and Explanation blocks', () => {
    const code = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    assert.ok(
      code.includes('Pytanie / Pojęcie:') &&
        code.includes('{card.front}') &&
        code.includes('{card.back}') &&
        code.includes('{card.explanation}'),
      'Flashcard list cards must preserve Front, Back, and Explanation content'
    );
  });
});
