import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { soundEffects } from '../src/utils/soundEffects.ts';

describe('STAGE 4 — Flashcard Animation, Transition Lock & Sound Repair', () => {
  beforeEach(() => {
    soundEffects.resetCooldownsForTest();
  });

  it('4.1 SoundEffectsService deduplicates rapid duplicate flashcardMastered triggers', () => {
    let masteredTriggerCount = 0;
    const origMethod = soundEffects.playFlashcardMastered.bind(soundEffects);
    (soundEffects as any).playFlashcardMastered = () => {
      masteredTriggerCount += 1;
    };

    try {
      soundEffects.setEnabled(true);
      soundEffects.play('flashcardMastered');
      soundEffects.play('flashcardMastered');
      soundEffects.play('flashcardMastered');
      assert.strictEqual(
        masteredTriggerCount,
        1,
        'Duplicate flashcardMastered calls within cooldown must play only once'
      );

      soundEffects.resetCooldownsForTest();
      soundEffects.play('flashcardMastered');
      assert.strictEqual(
        masteredTriggerCount,
        2,
        'After cooldown reset, flashcardMastered should play normally once'
      );
    } finally {
      (soundEffects as any).playFlashcardMastered = origMethod;
    }
  });

  it('4.2 InteractiveFlashcardPlayer uses continuous popLayout motion, ref guard, reduced-motion support, and no setTimeout(380)', () => {
    const code = fs.readFileSync(
      path.join(process.cwd(), 'src/components/flashcards/InteractiveFlashcardPlayer.tsx'),
      'utf8'
    );

    assert.strictEqual(
      code.includes('mode="wait"'),
      false,
      'Player must not use mode="wait" which creates a two-step pause between exiting and entering cards'
    );
    assert.strictEqual(
      code.includes('setTimeout(\n      () => {\n        setIsAnimating(false);\n      }, 380') ||
        code.includes('}, 380);'),
      false,
      'Player must not rely on the legacy 380ms fixed timeout unlock'
    );
    assert.ok(
      code.includes('mode="popLayout"') && code.includes('onExitComplete={completeCardTransition}'),
      'Player must use continuous popLayout motion synchronized via onExitComplete'
    );
    assert.ok(
      code.includes('isTransitioningRef.current') && code.includes('commitCardAction'),
      'Player must guard against duplicate clicks synchronously via isTransitioningRef in commitCardAction'
    );
    assert.ok(
      code.includes('useReducedMotion') && code.includes('useMotionPreferences'),
      'Player must respect reduced-motion accessibility preferences'
    );
    assert.ok(
      code.includes('data-flashcard-player="active"'),
      'Active flashcard player must expose data attribute so global listeners avoid duplicate sound playback'
    );
  });

  it('4.3 LearningView suppresses duplicate flashcardMastered sounds from mistake auto-resolve & resolve flight', () => {
    const code = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    assert.ok(
      code.includes('[data-flashcard-player="active"]'),
      'handleAutoResolved must avoid replaying flashcardMastered while InteractiveFlashcardPlayer is active'
    );
    assert.ok(
      code.includes('handleResolveMistake(id, true)'),
      'startResolvingAnimation must suppress duplicate sound when completing resolution'
    );
    assert.ok(
      code.includes('rounded-full smoked-liquid-glass') && code.includes('actionFeedbackToast.message'),
      'In-app actionFeedbackToast notifications (e.g. auto-resolved mastery) must use Liquid Glass capsules'
    );
  });

  it('4.4 App global notification toast uses Liquid Glass capsule geometry', () => {
    const appCode = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
    assert.ok(
      appCode.includes('rounded-full smoked-liquid-glass') && appCode.includes('{activeToast.title}'),
      'Global activeToast notification must use Liquid Glass capsule styling'
    );
  });
});
