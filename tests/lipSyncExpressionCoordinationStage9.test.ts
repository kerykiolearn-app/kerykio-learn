import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MajaCharacterController,
  type MajaPresentationMode,
} from '../src/utils/majaCharacterController.ts';
import {
  computeLipSyncMorphTargets,
  coordinateLipSyncWithExpression,
  createLipSyncState,
} from '../src/utils/tutor3dLipSync.ts';

const ROOT = process.cwd();

test('Stage 9: Lip-sync operates cleanly alongside emotion, blinks, and posture across all 3 modes', () => {
  const modes: MajaPresentationMode[] = ['silhouette1', 'silhouette2', 'headOnly'];
  const phrase = 'Brawo! Mama mówi o tym wzorze.';

  for (const mode of modes) {
    const controller = new MajaCharacterController(mode);
    const lipState = createLipSyncState();

    let sawBilabial = false;
    let sawRounded = false;
    let sawOpen = false;
    let maxRestSmile = 0;

    for (let f = 0; f < 90; f += 1) {
      const progress = f / 89;
      const inPause = f >= 75;
      const bands = inPause
        ? { rms: 0, low: 0, mid: 0, high: 0 }
        : { rms: 0.55, low: 0.42, mid: 0.52, high: 0.25 };

      const lipFrame = computeLipSyncMorphTargets(
        {
          dt: 1 / 30,
          nowMs: f * 33,
          speakingActive: !inPause,
          tutorState: inPause ? 'idle' : 'speaking',
          rawVol: bands.rms,
          bands,
          spokenPhrase: inPause ? '' : phrase,
          phraseUpdatedAtMs: 0,
          playbackProgress: inPause ? undefined : progress,
          smileBoost: 0,
        },
        lipState
      );

      const pose = controller.update(1 / 30, {
        tutorState: inPause ? 'idle' : 'speaking',
        hasAudibleSpeech: lipFrame.hasAudibleSpeech,
        audioEnergy: bands.rms,
        speechText: inPause ? '' : phrase,
        isUserDragging: false,
        isReturningFromDrag: false,
        motionScale: 1,
      });

      const coord = coordinateLipSyncWithExpression(lipFrame, pose.expression, pose.emotion, bands.rms);

      if (lipFrame.viseme === 'BILABIAL') {
        sawBilabial = true;
        assert.ok(coord.mouthSmile <= 0.08, `${mode}: smile must attenuate on bilabial closure`);
        assert.equal(coord.mouthDimple, 0);
        assert.equal(coord.mouthFrown, 0);
      } else if (lipFrame.viseme === 'ROUNDED_VOWEL') {
        sawRounded = true;
        assert.ok(coord.mouthSmile <= 0.08, `${mode}: smile must attenuate on rounded o/u vowel`);
      } else if (lipFrame.viseme === 'OPEN_VOWEL') {
        sawOpen = true;
        assert.ok(lipFrame.targets.jawOpen > 0.08);
      }

      if (inPause && pose.emotion === 'neutral') {
        maxRestSmile = Math.max(maxRestSmile, coord.mouthSmile);
      }
      assert.ok(coord.browInnerUp <= 0.45 && coord.cheekSquint <= 0.2);
    }

    assert.ok(sawBilabial && sawRounded && sawOpen, `${mode}: expected all viseme families during multi-phoneme phrase`);
    assert.ok(maxRestSmile <= 0.06, `${mode}: resting neutral pause must not keep forced grin (${maxRestSmile})`);
    controller.dispose();
  }
});

test('Stage 9: Serious emotional explanations suppress speech-residual smiling without dulling jaw/viseme articulation', () => {
  const controller = new MajaCharacterController('silhouette1');
  const lipState = createLipSyncState();
  const seriousText = 'Uwaga, w tym wzorze znajduje się poważny błąd obliczeniowy.';

  let maxJawOpen = 0;
  let maxSeriousSmile = 0;

  for (let f = 0; f < 45; f += 1) {
    const lipFrame = computeLipSyncMorphTargets(
      {
        dt: 1 / 30,
        nowMs: f * 33,
        speakingActive: true,
        tutorState: 'speaking',
        rawVol: 0.62,
        bands: { rms: 0.62, low: 0.48, mid: 0.65, high: 0.2 },
        spokenPhrase: seriousText,
        phraseUpdatedAtMs: 0,
        playbackProgress: f / 44,
        smileBoost: 0,
      },
      lipState
    );

    const pose = controller.update(1 / 30, {
      tutorState: 'speaking',
      hasAudibleSpeech: lipFrame.hasAudibleSpeech,
      audioEnergy: 0.62,
      speechText: seriousText,
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });

    const coord = coordinateLipSyncWithExpression(lipFrame, pose.expression, pose.emotion, 0.62);
    maxJawOpen = Math.max(maxJawOpen, lipFrame.targets.jawOpen);
    maxSeriousSmile = Math.max(maxSeriousSmile, coord.mouthSmile);
  }

  assert.ok(maxJawOpen > 0.14, 'Serious speech must keep clear jaw articulation');
  assert.equal(maxSeriousSmile, 0, 'Serious explanations must never inject mouthSmile');
  controller.dispose();
});

test('Stage 9: TutorAvatar3D uses coordinateLipSyncWithExpression inside Priority 1/expression pipeline', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/tutor/TutorAvatar3D.tsx'), 'utf8');
  assert.ok(src.includes('coordinateLipSyncWithExpression(lipFrame, expr, pose.emotion, rawVol)'));
  assert.ok(src.includes('coordinated.mouthSmile'));
  assert.ok(src.includes('coordinated.cheekSquint'));
});
