import test from 'node:test';
import assert from 'node:assert/strict';
import { MajaCharacterController } from '../src/utils/majaCharacterController.ts';
import { MajaHeadOnlyController } from '../src/utils/majaHeadOnlyProfile.ts';

test('Stage 5: Head-only waiting behavior exhibits blinking, subtle eye shifts, small head cues, and micro-expressions without body/arm leaks', () => {
  const controller = new MajaCharacterController('headOnly');

  let maxBlink = 0;
  let maxHeadYaw = 0;
  let maxSpineYaw = 0;
  const eyeYaws: number[] = [];
  const headYaws: number[] = [];
  const browValues: number[] = [];

  for (let i = 0; i < 450; i += 1) {
    const frame = controller.update(1 / 30, {
      tutorState: 'idle',
      hasAudibleSpeech: false,
      audioEnergy: 0,
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });

    assert.equal(frame.leftArm, undefined);
    assert.equal(frame.rightArm, undefined);
    assert.equal(frame.fullBody, undefined);

    maxBlink = Math.max(maxBlink, frame.blink);
    maxHeadYaw = Math.max(maxHeadYaw, Math.abs(frame.headYaw));
    maxSpineYaw = Math.max(maxSpineYaw, Math.abs(frame.spineYaw));
    eyeYaws.push(frame.leftEyeYaw);
    headYaws.push(frame.headYaw);
    browValues.push(frame.expression.browInnerUp);
    assert.ok(frame.expression.mouthSmile <= 0.08, 'Waiting face must not grin continuously');
  }

  assert.ok(maxBlink > 0.4, 'Waiting head-only mode must blink naturally');
  assert.ok(maxHeadYaw <= 0.11, `Waiting head movement must stay small, got maxHeadYaw=${maxHeadYaw}`);
  assert.ok(maxSpineYaw <= 0.01, `Head-only mode must not inherit torso sway, got maxSpineYaw=${maxSpineYaw}`);
  assert.ok(Math.max(...eyeYaws) - Math.min(...eyeYaws) > 0.04, 'Expected subtle waiting gaze shifts');
  assert.ok(Math.max(...headYaws) - Math.min(...headYaws) > 0.015, 'Expected small occasional waiting head motion');
  assert.ok(Math.max(...browValues) - Math.min(...browValues) > 0.01, 'Expected subtle living micro-expressions while waiting');

  controller.dispose();
});

test('Stage 5: Conversation start stops waiting profile, centers eye contact, allows brief glances, and keeps subtle head tilts', () => {
  const profile = new MajaHeadOnlyController();

  // Idle waiting phase (4 seconds)
  for (let i = 0; i < 120; i += 1) {
    profile.update(1 / 30, 'Idle', {
      tutorState: 'idle',
      hasAudibleSpeech: false,
      audioEnergy: 0,
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });
  }
  assert.equal(profile.isWaitingBehaviorActive(), true);

  // Conversation begins -> Listening
  let maxHeadRoll = 0;
  let centeredHeadYaw = 1;
  let centeredEyeYaw = 1;
  const listeningEyeYaws: number[] = [];

  for (let i = 0; i < 240; i += 1) {
    const out = profile.update(1 / 30, 'Listening', {
      tutorState: 'listening',
      hasAudibleSpeech: false,
      audioEnergy: 0,
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });
    assert.equal(out.waitingBehaviorActive, false, 'Waiting behavior must deactivate smoothly when conversation begins');
    if (i === 35) {
      centeredHeadYaw = Math.abs(out.headYaw);
      centeredEyeYaw = Math.abs(out.leftEyeYaw);
    }
    maxHeadRoll = Math.max(maxHeadRoll, Math.abs(out.headRoll));
    listeningEyeYaws.push(out.leftEyeYaw);
  }

  assert.ok(centeredHeadYaw < 0.04, `Head should center toward user cleanly, got ${centeredHeadYaw}`);
  assert.ok(centeredEyeYaw < 0.04, `Eyes should center toward user cleanly, got ${centeredEyeYaw}`);
  assert.ok(maxHeadRoll > 0.015 && maxHeadRoll <= 0.095, `Expected subtle head tilt, got ${maxHeadRoll}`);

  const attentiveRatio =
    listeningEyeYaws.filter((y) => Math.abs(y) < 0.05).length / listeningEyeYaws.length;
  assert.ok(attentiveRatio >= 0.58, `Expected sustained natural eye contact with brief glances, got ${attentiveRatio}`);

  profile.dispose();
});

test('Stage 5: Head-only speech coordinates subtle expressions with spoken text without exaggerated head motion', () => {
  const controller = new MajaCharacterController('headOnly');

  let questionBrowOuter = 0;
  let maxSpeechHeadYaw = 0;
  for (let i = 0; i < 60; i += 1) {
    const f = controller.update(1 / 30, {
      tutorState: 'speaking',
      hasAudibleSpeech: true,
      audioEnergy: 0.5,
      speechText: 'Dlaczego ten wynik jest dodatni?',
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });
    questionBrowOuter = Math.max(questionBrowOuter, f.expression.browOuterUp);
    maxSpeechHeadYaw = Math.max(maxSpeechHeadYaw, Math.abs(f.headYaw));
  }

  let warmSmile = 0;
  for (let i = 0; i < 60; i += 1) {
    const f = controller.update(1 / 30, {
      tutorState: 'speaking',
      hasAudibleSpeech: true,
      audioEnergy: 0.45,
      speechText: 'Świetnie! Bardzo dobrze rozwiązałeś ten przykład.',
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });
    warmSmile = Math.max(warmSmile, f.expression.mouthSmile);
  }

  assert.ok(questionBrowOuter > 0.05, `Expected subtle brow raise on question, got ${questionBrowOuter}`);
  assert.ok(warmSmile > 0.08 && warmSmile <= 0.25, `Expected restrained warm smile on encouragement, got ${warmSmile}`);
  assert.ok(maxSpeechHeadYaw <= 0.095, `Head-only speech movement must stay subtle, got yaw=${maxSpeechHeadYaw}`);

  controller.dispose();
});
