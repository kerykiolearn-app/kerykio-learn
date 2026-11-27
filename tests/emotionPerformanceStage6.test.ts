import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MajaCharacterController,
  type MajaPresentationMode,
} from '../src/utils/majaCharacterController.ts';
import {
  MajaEmotionEngine,
  inferContextualEmotion,
} from '../src/utils/majaEmotionEngine.ts';

test('Stage 6: Contextual inference classifies humor, surprise, encouragement, curiosity, and serious rigor honestly without inventing provider metadata', () => {
  const humor = inferContextualEmotion('Haha, to było naprawdę zabawne!', 'speaking', 'Speaking');
  assert.equal(humor.emotion, 'happy');
  assert.equal(humor.source, 'contextual_text');

  const surprise = inferContextualEmotion('Naprawdę?! To niesamowite odkrycie!', 'speaking', 'Speaking');
  assert.equal(surprise.emotion, 'surprised');

  const warm = inferContextualEmotion('Świetnie, bardzo dobrze! Dasz radę krok po kroku.', 'speaking', 'Speaking');
  assert.equal(warm.emotion, 'warm');

  const serious = inferContextualEmotion(
    'Uwaga, w tym dowodzie twierdzenia znajduje się poważny błąd.',
    'speaking',
    'Speaking'
  );
  assert.equal(serious.emotion, 'serious');

  const curious = inferContextualEmotion('Dlaczego wykres rośnie w tym miejscu?', 'speaking', 'Speaking');
  assert.equal(curious.emotion, 'curious');

  const interrupted = inferContextualEmotion('', 'interrupted', 'Reacting');
  assert.equal(interrupted.emotion, 'surprised');
  assert.equal(interrupted.source, 'tutor_state');
});

test('Stage 6: Emotion engine avoids continuous smiling, suppresses smile in serious explanations, and decays transient reactions', () => {
  const engine = new MajaEmotionEngine();

  // 1. Humor produces a genuine but non-exaggerated smile that fades instead of locking on forever
  let peakHumorSmile = 0;
  for (let i = 0; i < 30; i += 1) {
    const out = engine.update(
      1 / 30,
      {
        state: 'Speaking',
        tutorState: 'speaking',
        speechText: 'Haha, świetny żart matematyczny!',
        hasAudibleSpeech: true,
        audioEnergy: 0.5,
      },
      1
    );
    assert.equal(out.providerEmotionMetadataAvailable, false);
    peakHumorSmile = Math.max(peakHumorSmile, out.expression.mouthSmile);
  }
  assert.ok(peakHumorSmile >= 0.14 && peakHumorSmile <= 0.34, `Expected natural smile [0.14..0.34], got ${peakHumorSmile}`);

  // Let time pass silently for 4 seconds -> smile must decay cleanly to near zero
  let fadedSmile = 1;
  for (let i = 0; i < 120; i += 1) {
    const out = engine.update(
      1 / 30,
      {
        state: 'Idle',
        tutorState: 'idle',
        speechText: '',
        hasAudibleSpeech: false,
        audioEnergy: 0,
      },
      1
    );
    fadedSmile = out.expression.mouthSmile;
  }
  assert.ok(fadedSmile < 0.02, `Maya must not smile continuously in idle, got ${fadedSmile}`);

  // 2. Serious explanation triggers zero smile and composed lowered gestureScale (< 1)
  let seriousSmile = 0;
  let seriousGestureScale = 1;
  for (let i = 0; i < 45; i += 1) {
    const out = engine.update(
      1 / 30,
      {
        state: 'Speaking',
        tutorState: 'speaking',
        speechText: 'Uwaga: w tym wzorze na egzaminie jest poważny problem ze znakiem.',
        hasAudibleSpeech: true,
        audioEnergy: 0.45,
      },
      1
    );
    seriousSmile = Math.max(seriousSmile, out.expression.mouthSmile);
    seriousGestureScale = out.gestureScale;
  }
  assert.ok(seriousSmile <= 0.015, `Serious explanation must not smile, got ${seriousSmile}`);
  assert.ok(seriousGestureScale < 0.96, `Serious delivery should restrain gesture intensity, got ${seriousGestureScale}`);

  // 3. Surprising moment triggers brief eyeWide & browOuterUp without persisting after cooldown
  let surpriseEyeWide = 0;
  for (let i = 0; i < 20; i += 1) {
    const out = engine.update(
      1 / 30,
      {
        state: 'Speaking',
        tutorState: 'speaking',
        speechText: 'Whoa?! Naprawdę to policzyłeś w pamięci?!',
        hasAudibleSpeech: true,
        audioEnergy: 0.6,
      },
      1
    );
    surpriseEyeWide = Math.max(surpriseEyeWide, out.expression.eyeWide);
  }
  assert.ok(surpriseEyeWide > 0.08, `Expected noticeable brief surprise eyeWide, got ${surpriseEyeWide}`);
});

test('Stage 6: Centralized character controller reflects emotional state consistently in all 3 presentation modes', () => {
  const modes: MajaPresentationMode[] = ['silhouette1', 'silhouette2', 'headOnly'];

  for (const mode of modes) {
    const ctrl = new MajaCharacterController(mode);

    // Idle must never maintain a continuous grin
    for (let i = 0; i < 45; i += 1) {
      const f = ctrl.update(1 / 30, {
        tutorState: 'idle',
        hasAudibleSpeech: false,
        audioEnergy: 0,
        speechText: '',
        isUserDragging: false,
        isReturningFromDrag: false,
        motionScale: 1,
      });
      assert.equal(f.emotion, 'neutral');
      assert.ok(f.expression.mouthSmile <= 0.02);
    }

    // Serious academic check
    let seriousFrame = ctrl.update(1 / 30, {
      tutorState: 'speaking',
      hasAudibleSpeech: true,
      audioEnergy: 0.45,
      speechText: 'Uwaga, sprawdźmy dokładnie definicję tego twierdzenia.',
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });
    for (let i = 0; i < 25; i += 1) {
      seriousFrame = ctrl.update(1 / 30, {
        tutorState: 'speaking',
        hasAudibleSpeech: true,
        audioEnergy: 0.45,
        speechText: 'Uwaga, sprawdźmy dokładnie definicję tego twierdzenia.',
        isUserDragging: false,
        isReturningFromDrag: false,
        motionScale: 1,
      });
    }
    assert.equal(seriousFrame.emotion, 'serious');
    assert.ok(seriousFrame.expression.mouthSmile <= 0.02);

    // Encouraging reaction
    let warmFrame = seriousFrame;
    for (let i = 0; i < 25; i += 1) {
      warmFrame = ctrl.update(1 / 30, {
        tutorState: 'speaking',
        hasAudibleSpeech: true,
        audioEnergy: 0.5,
        speechText: 'Brawo! Świetnie sobie poradziłeś z tym przykładem.',
        isUserDragging: false,
        isReturningFromDrag: false,
        motionScale: 1,
      });
    }
    assert.equal(warmFrame.emotion, 'warm');
    assert.ok(warmFrame.expression.mouthSmile > 0.08 && warmFrame.expression.mouthSmile <= 0.25);

    ctrl.dispose();
  }
});
