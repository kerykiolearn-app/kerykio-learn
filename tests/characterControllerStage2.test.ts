import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MajaCharacterController,
  resolveCharacterState,
  type MajaBehaviorState,
  type MajaCharacterInput,
  type MajaPresentationMode,
} from '../src/utils/majaCharacterController.ts';
import {
  computeLipSyncMorphTargets,
  createLipSyncState,
} from '../src/utils/tutor3dLipSync.ts';

const ROOT = process.cwd();

const makeInput = (overrides: Partial<MajaCharacterInput> = {}): MajaCharacterInput => ({
  tutorState: 'idle',
  hasAudibleSpeech: false,
  audioEnergy: 0,
  speechText: '',
  isUserDragging: false,
  isReturningFromDrag: false,
  motionScale: 1,
  ...overrides,
});

test('Stage 2: resolveCharacterState covers all 7 centralized character states cleanly', () => {
  const checks: Array<{ expected: MajaBehaviorState; input: MajaCharacterInput; hold?: boolean }> = [
    { expected: 'Idle', input: makeInput({ tutorState: 'idle' }) },
    { expected: 'Listening', input: makeInput({ tutorState: 'listening' }) },
    { expected: 'Listening', input: makeInput({ tutorState: 'connected' }) },
    { expected: 'Thinking', input: makeInput({ tutorState: 'thinking' }) },
    { expected: 'Thinking', input: makeInput({ tutorState: 'processing' }) },
    { expected: 'Speaking', input: makeInput({ tutorState: 'speaking', hasAudibleSpeech: true, audioEnergy: 0.45 }) },
    { expected: 'Speaking', input: makeInput({ tutorState: 'listening', hasAudibleSpeech: true, audioEnergy: 0.35 }) },
    { expected: 'Reacting', input: makeInput({ tutorState: 'happy' }) },
    { expected: 'Reacting', input: makeInput({ tutorState: 'confused' }) },
    { expected: 'Reacting', input: makeInput({ tutorState: 'interrupted' }) },
    { expected: 'ReturningToNeutral', input: makeInput({ isReturningFromDrag: true }) },
    { expected: 'ReturningToNeutral', input: makeInput({ tutorState: 'idle' }), hold: true },
    { expected: 'UserInteraction', input: makeInput({ isUserDragging: true, tutorState: 'speaking' }) },
  ];

  for (const item of checks) {
    assert.equal(resolveCharacterState(item.input, Boolean(item.hold)), item.expected);
  }
});

test('Stage 2: smooth state transitions and blend progression across all 7 states', () => {
  const controller = new MajaCharacterController('silhouette1');

  // Start in Idle
  let frame = controller.update(0.016, makeInput({ tutorState: 'idle' }));
  assert.equal(frame.state, 'Idle');
  assert.equal(frame.stateBlend, 1);

  // Transition to Listening -> stateBlend starts low and blends smoothly to 1
  frame = controller.update(0.016, makeInput({ tutorState: 'listening' }));
  assert.equal(frame.state, 'Listening');
  assert.equal(frame.previousState, 'Idle');
  assert.ok(frame.stateBlend > 0 && frame.stateBlend < 0.2, `Expected partial blend after 16ms, got ${frame.stateBlend}`);

  for (let i = 0; i < 30; i += 1) {
    frame = controller.update(0.016, makeInput({ tutorState: 'listening' }));
  }
  assert.equal(frame.stateBlend, 1);

  // Thinking -> Speaking -> Reacting -> UserInteraction -> ReturningToNeutral -> Idle
  frame = controller.update(0.016, makeInput({ tutorState: 'thinking' }));
  assert.equal(frame.state, 'Thinking');

  frame = controller.update(0.016, makeInput({ tutorState: 'speaking', hasAudibleSpeech: true, audioEnergy: 0.4 }));
  assert.equal(frame.state, 'Speaking');

  frame = controller.update(0.016, makeInput({ tutorState: 'happy' }));
  assert.equal(frame.state, 'Reacting');

  frame = controller.update(0.016, makeInput({ isUserDragging: true }));
  assert.equal(frame.state, 'UserInteraction');

  // Releasing drag triggers automatic ReturningToNeutral hold
  frame = controller.update(0.016, makeInput({ isUserDragging: false, tutorState: 'idle' }));
  assert.equal(frame.state, 'ReturningToNeutral');

  // After hold expires (>0.55s), returns smoothly to Idle
  for (let i = 0; i < 40; i += 1) {
    frame = controller.update(0.016, makeInput({ tutorState: 'idle' }));
  }
  assert.equal(frame.state, 'Idle');

  controller.dispose();
});

test('Stage 2: all 3 presentation modes enforce strict body-layer isolation and pause/resume/dispose', () => {
  const modes: MajaPresentationMode[] = ['silhouette1', 'silhouette2', 'headOnly'];

  for (const mode of modes) {
    const controller = new MajaCharacterController(mode);
    assert.equal(controller.getPresentationMode(), mode);

    const frame = controller.update(0.016, makeInput({ tutorState: 'speaking', hasAudibleSpeech: true, audioEnergy: 0.5 }));
    assert.equal(frame.presentationMode, mode);
    assert.equal(frame.state, 'Speaking');
    assert.ok(Number.isFinite(frame.headPitch) && Number.isFinite(frame.headYaw));
    assert.ok(Number.isFinite(frame.expression.browInnerUp));

    if (mode === 'silhouette1') {
      assert.ok(frame.leftArm && frame.rightArm, 'silhouette1 must drive arms');
      assert.equal(frame.fullBody, undefined, 'silhouette1 must not emit fullBody locomotion');
    } else if (mode === 'silhouette2') {
      assert.ok(frame.leftArm && frame.rightArm, 'silhouette2 must drive arms');
      assert.ok(frame.fullBody && frame.fullBody.leftLeg && frame.fullBody.rightLeg, 'silhouette2 must emit fullBody & legs');
    } else {
      assert.equal(frame.leftArm, undefined, 'headOnly must not emit upper-body arm targets');
      assert.equal(frame.rightArm, undefined, 'headOnly must not emit upper-body arm targets');
      assert.equal(frame.fullBody, undefined, 'headOnly must not emit fullBody transforms');
    }

    // Pause freezes output without advancing state
    controller.pause();
    assert.equal(controller.isPaused(), true);
    const frozen = controller.update(0.05, makeInput({ tutorState: 'thinking' }));
    assert.equal(frozen.state, 'Speaking', 'Paused controller must not mutate state');

    // Resume allows updates again
    controller.resume();
    assert.equal(controller.isPaused(), false);
    const resumed = controller.update(0.016, makeInput({ tutorState: 'thinking' }));
    assert.equal(resumed.state, 'Thinking');

    controller.dispose();
    assert.equal(controller.isPaused(), true);
  }
});

test('Stage 2: Priority 1 speech lip-sync operates independently without override from character controller', () => {
  const controller = new MajaCharacterController('silhouette1');
  const lipState = createLipSyncState();

  const lipFrame = computeLipSyncMorphTargets(
    {
      dt: 0.016,
      nowMs: 1200,
      speakingActive: true,
      tutorState: 'speaking',
      rawVol: 0.48,
      bands: { rms: 0.48, low: 0.35, mid: 0.46, high: 0.25 },
      spokenPhrase: 'Mama ma mapę',
      phraseUpdatedAtMs: 1000,
      playbackProgress: 0.05,
      smileBoost: 0,
    },
    lipState
  );
  const pose = controller.update(
    0.016,
    makeInput({
      tutorState: 'speaking',
      hasAudibleSpeech: lipFrame.hasAudibleSpeech,
      audioEnergy: 0.48,
      speechText: 'Mama ma mapę',
    })
  );

  // Controller outputs expression & posture without touching jawOpen/mouthClose/viseme keys
  assert.equal('jawOpen' in pose.expression, false);
  assert.equal('mouthClose' in pose.expression, false);
  assert.equal('mouthPucker' in pose.expression, false);
  assert.ok(lipFrame.hasAudibleSpeech);
  assert.ok(lipFrame.targets.jawOpen >= 0 && lipFrame.targets.mouthClose >= 0);

  controller.dispose();
});

test('Stage 2: TutorAvatar3D wires centralized MajaCharacterController for all 3 presentation modes', () => {
  const avatarSrc = fs.readFileSync(path.join(ROOT, 'src/components/tutor/TutorAvatar3D.tsx'), 'utf8');

  assert.match(avatarSrc, /from '\.\.\/\.\.\/utils\/majaCharacterController'/);
  assert.match(avatarSrc, /new MajaCharacterController\(presentationMode\)/);
  assert.match(avatarSrc, /framing === 'head'\s*\?\s*'headOnly'\s*:\s*isFullBody\s*\?\s*'silhouette2'\s*:\s*'silhouette1'/s);
  assert.match(avatarSrc, /if \(pose\.leftArm\) \{\s*applyArmPose\('left', pose\.leftArm, pose\.breathShoulder\);/s);
  assert.match(avatarSrc, /if \(pose\.rightArm\) \{\s*applyArmPose\('right', pose\.rightArm, pose\.breathShoulder\);/s);
  assert.match(avatarSrc, /characterController\?\.pause\(\)/);
  assert.match(avatarSrc, /characterController\?\.resume\(\)/);
  assert.match(avatarSrc, /characterController\?\.dispose\(\)/);
  assert.equal(avatarSrc.includes('new MajaBehaviorController('), false);
  assert.equal(avatarSrc.includes('new MajaFullBodyBrain('), false);
});
