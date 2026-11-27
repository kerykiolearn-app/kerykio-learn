import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MajaCharacterController,
  type MajaPresentationMode,
} from '../src/utils/majaCharacterController.ts';
import { MajaEyeAndMicroExpressionEngine } from '../src/utils/majaEyeAndMicroExpressionEngine.ts';

const ROOT = process.cwd();

test('Stage 7: Blinking uses non-periodic variable intervals instead of fixed mechanical timing', () => {
  const engine = new MajaEyeAndMicroExpressionEngine();
  const baseExpr = {
    mouthSmile: 0,
    mouthFrown: 0,
    mouthDimple: 0,
    browInnerUp: 0.025,
    browOuterUp: 0,
    browDown: 0,
    eyeSquint: 0.01,
    eyeWide: 0,
    cheekSquint: 0,
    noseSneer: 0,
  };

  const blinkStarts: number[] = [];
  let wasBlinking = false;

  // 45 seconds at 30 Hz
  for (let i = 0; i < 1350; i += 1) {
    const t = i / 30;
    const out = engine.update(1 / 30, {
      state: 'Idle',
      emotion: 'neutral',
      rawLeftEyePitch: 0,
      rawLeftEyeYaw: 0,
      rawRightEyePitch: 0,
      rawRightEyeYaw: 0,
      headPitch: 0,
      headYaw: 0,
      audioEnergy: 0,
      hasAudibleSpeech: false,
      motionScale: 1,
      baseExpression: baseExpr,
    });
    assert.ok(out.blink >= 0 && out.blink <= 1);
    const isBlinking = out.blink > 0.25;
    if (isBlinking && !wasBlinking) {
      blinkStarts.push(t);
    }
    wasBlinking = isBlinking;
  }

  assert.ok(blinkStarts.length >= 6, `Expected natural blink frequency over 45s, got ${blinkStarts.length}`);
  const intervals: number[] = [];
  for (let i = 1; i < blinkStarts.length; i += 1) {
    intervals.push(Number((blinkStarts[i] - blinkStarts[i - 1]).toFixed(2)));
  }
  const minInterval = Math.min(...intervals);
  const maxInterval = Math.max(...intervals);
  assert.ok(
    maxInterval - minInterval >= 1.0,
    `Blinking intervals must vary naturally (not periodic), got [${intervals.join(', ')}]`
  );
});

test('Stage 7: Smooth eye gaze transitions, fixation micro-drift, and delicate ARKit eyelid follow', () => {
  const engine = new MajaEyeAndMicroExpressionEngine();
  const baseExpr = {
    mouthSmile: 0,
    mouthFrown: 0,
    mouthDimple: 0,
    browInnerUp: 0.03,
    browOuterUp: 0,
    browDown: 0,
    eyeSquint: 0.01,
    eyeWide: 0,
    cheekSquint: 0,
    noseSneer: 0,
  };

  const steadyYaws: number[] = [];
  for (let i = 0; i < 60; i += 1) {
    const out = engine.update(1 / 30, {
      state: 'Listening',
      emotion: 'warm',
      rawLeftEyePitch: 0,
      rawLeftEyeYaw: 0,
      rawRightEyePitch: 0,
      rawRightEyeYaw: 0,
      headPitch: 0,
      headYaw: 0,
      audioEnergy: 0,
      hasAudibleSpeech: false,
      motionScale: 1,
      baseExpression: baseExpr,
    });
    steadyYaws.push(out.leftEyeYaw);
  }
  assert.ok(
    Math.max(...steadyYaws) - Math.min(...steadyYaws) > 0.003,
    'Eye gaze must not remain frozen motionless even during direct eye contact'
  );

  // Abrupt step in target gaze must smooth out without sudden snap-jump
  const prevYaw = steadyYaws[steadyYaws.length - 1];
  const stepOut = engine.update(1 / 30, {
    state: 'Listening',
    emotion: 'curious',
    rawLeftEyePitch: 0.08,
    rawLeftEyeYaw: 0.14,
    rawRightEyePitch: 0.08,
    rawRightEyeYaw: 0.14,
    headPitch: 0,
    headYaw: 0,
    audioEnergy: 0,
    hasAudibleSpeech: false,
    motionScale: 1,
    baseExpression: baseExpr,
  });
  const firstFrameJump = Math.abs(stepOut.leftEyeYaw - prevYaw);
  assert.ok(
    firstFrameJump > 0.005 && firstFrameJump < 0.05,
    `Gaze transition must be smooth rather than abrupt jump, got delta=${firstFrameJump}`
  );

  // Settle toward downward/leftward gaze -> verify restrained ARKit eyelid follow
  let settled = stepOut;
  for (let i = 0; i < 30; i += 1) {
    settled = engine.update(1 / 30, {
      state: 'Listening',
      emotion: 'curious',
      rawLeftEyePitch: 0.09,
      rawLeftEyeYaw: 0.14,
      rawRightEyePitch: 0.09,
      rawRightEyeYaw: 0.14,
      headPitch: 0,
      headYaw: 0,
      audioEnergy: 0,
      hasAudibleSpeech: false,
      motionScale: 1,
      baseExpression: baseExpr,
    });
  }
  assert.ok(settled.eyeLidFollow.lookOutLeft > 0.04 && settled.eyeLidFollow.lookOutLeft <= 0.22);
  assert.ok(settled.eyeLidFollow.lookInRight > 0.04 && settled.eyeLidFollow.lookInRight <= 0.22);
  assert.ok(settled.eyeLidFollow.lookDownLeft > 0.04 && settled.eyeLidFollow.lookDownLeft <= 0.25);
});

test('Stage 7: Subtle eyebrow micro-expressions and safe anatomical limits hold across all 3 presentation modes', () => {
  const modes: MajaPresentationMode[] = ['silhouette1', 'silhouette2', 'headOnly'];

  for (const mode of modes) {
    const ctrl = new MajaCharacterController(mode);
    const browLs: number[] = [];
    const browRs: number[] = [];
    const blinks: number[] = [];

    for (let i = 0; i < 360; i += 1) {
      const f = ctrl.update(1 / 30, {
        tutorState: i < 180 ? 'listening' : 'speaking',
        hasAudibleSpeech: i >= 180,
        audioEnergy: i >= 180 ? 0.48 : 0,
        speechText: i >= 180 ? 'Zobaczmy jak układają się te wartości na osi.' : '',
        isUserDragging: false,
        isReturningFromDrag: false,
        motionScale: 1,
      });

      assert.ok(f.eyeLidFollow, `${mode} must expose eyelid gaze-follow targets`);
      assert.ok((f.browOuterUpLeft ?? 0) <= 0.28);
      assert.ok((f.browOuterUpRight ?? 0) <= 0.28);
      assert.ok(f.expression.browInnerUp <= 0.36);
      assert.ok(f.expression.eyeSquint <= 0.24);
      assert.ok(Math.abs(f.leftEyePitch) <= 0.14 && Math.abs(f.leftEyeYaw) <= 0.18);

      browLs.push(f.browOuterUpLeft ?? 0);
      browRs.push(f.browOuterUpRight ?? 0);
      blinks.push(f.blink);
    }

    assert.ok(Math.max(...blinks) > 0.4, `${mode} must blink cleanly`);
    assert.ok(Math.max(...browLs) - Math.min(...browLs) > 0.008, `${mode} expected subtle brow micro-life`);
    ctrl.dispose();
  }
});

test('Stage 7: TutorAvatar3D drives existing ARKit eyeLook* eyelid follow and brow asymmetry without modifying geometry', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/tutor/TutorAvatar3D.tsx'), 'utf8');
  for (const morph of [
    'eyeLookUpLeft',
    'eyeLookDownLeft',
    'eyeLookInLeft',
    'eyeLookOutLeft',
    'browOuterUpLeft',
    'browOuterUpRight',
  ]) {
    assert.ok(src.includes(`'${morph}'`), `TutorAvatar3D must apply existing GLB morph ${morph}`);
  }
});
