import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

describe('STAGE 2 — Flashcard Category Capsules', () => {
  it('2.1 LearningView renders a Liquid Glass rounded-full category capsule group preserving category selection & names', () => {
    const code = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    assert.ok(
      code.includes('aria-label="Wybór kategorii fiszek"'),
      'Flashcards hierarchy should include an accessible category capsule group'
    );
    assert.ok(
      code.includes('aria-pressed={isSelected}') && code.includes('data-selected={isSelected}'),
      'Category capsules must expose explicit selected/unselected states'
    );
    assert.ok(
      code.includes('rounded-full') && code.includes('option-glass-selected') && code.includes('smoked-liquid-glass'),
      'Category capsules must use rounded-full pill geometry with Liquid Glass styling'
    );
    assert.ok(
      code.includes('setCurrentNavCategoryId(pill.id)') && code.includes('setCurrentNavTopicName(null)'),
      'Selecting a category capsule must preserve existing category/topic navigation behavior'
    );
    assert.ok(
      code.includes('<span>Kategoria</span>') &&
        code.includes('>Tematy<') &&
        code.includes('{currentCategory.name}') &&
        code.includes('Rozpocznij naukę ({catCards.length})'),
      'Level 2 category action bar must be a capsule labeled Kategoria -> Tematy (with total flashcards)'
    );
  });

  it('2.2 FlashcardConfigModal replaces <select> category dropdown with rounded-full Liquid Glass capsules', () => {
    const code = fs.readFileSync(
      path.join(process.cwd(), 'src/components/flashcards/FlashcardConfigModal.tsx'),
      'utf8'
    );

    assert.strictEqual(
      /<select[\s\S]*?selectedCategoryId/m.test(code),
      false,
      'FlashcardConfigModal should no longer use native <select> for category selection'
    );
    assert.ok(
      code.includes('aria-label="Wybór kategorii talii fiszek"') &&
        code.includes('setSelectedCategoryId(c.id)'),
      'FlashcardConfigModal should provide capsule category selection buttons bound to category IDs'
    );
    assert.ok(
      code.includes('capsuleClass(') && code.includes('rounded-full'),
      'FlashcardConfigModal category & topic buttons must use rounded-full capsule geometry'
    );
  });
});
