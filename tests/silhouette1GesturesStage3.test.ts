import test from 'node:test';
import assert from 'node:assert/strict';
import { MajaCharacterController } from '../src/utils/majaCharacterController.ts';

test('Stage 3: Silhouette 1 produces varied, non-looping contextual upper-body gestures across speech prompts', () => {
  const controller = new MajaCharacterController('silhouette1');

  const prompts = [
    'Po pierwsze zauważ ten krok w równaniu.',
    'Z drugiej strony porównajmy oba przypadki.',
    'Świetnie, bardzo dobrze! Spróbujmy razem.',
    'Dlaczego ta funkcja rośnie w tym przedziale?',
  ];

  const snapshots: Array<{ rBend: number; lBend: number; rWrist: number; indexCurl: number; thumbCurl: number }> = [];
  let maxArmOut = 0;
  let maxShoulderLift = 0;
  let maxWristPitch = 0;
  let spineShiftSpread = 0;
  let minSpineYaw = 1;
  let maxSpineYaw = -1;

  for (let p = 0; p < prompts.length; p += 1) {
    const prompt = prompts[p];
    for (let i = 0; i < 110; i += 1) {
      const frame = controller.update(0.03, {
        tutorState: 'speaking',
        hasAudibleSpeech: true,
        audioEnergy: 0.45 + 0.25 * Math.sin(i * 0.19 + p),
        speechText: prompt,
        isUserDragging: false,
        isReturningFromDrag: false,
        motionScale: 1,
      });

      assert.ok(frame.leftArm && frame.rightArm);
      maxArmOut = Math.max(maxArmOut, Math.abs(frame.leftArm.armOut), Math.abs(frame.rightArm.armOut));
      maxShoulderLift = Math.max(
        maxShoulderLift,
        Math.abs(frame.leftArm.shoulderLift),
        Math.abs(frame.rightArm.shoulderLift)
      );
      maxWristPitch = Math.max(
        maxWristPitch,
        Math.abs(frame.leftArm.wristPitch),
        Math.abs(frame.rightArm.wristPitch)
      );
      minSpineYaw = Math.min(minSpineYaw, frame.spineYaw);
      maxSpineYaw = Math.max(maxSpineYaw, frame.spineYaw);

      if (i === 55) {
        snapshots.push({
          rBend: Number(frame.rightArm.foreArmBend.toFixed(3)),
          lBend: Number(frame.leftArm.foreArmBend.toFixed(3)),
          rWrist: Number(frame.rightArm.wristPitch.toFixed(3)),
          indexCurl: Number(frame.rightArm.fingers.index.toFixed(3)),
          thumbCurl: Number(frame.rightArm.fingers.thumb.toFixed(3)),
        });
      }
    }
  }

  spineShiftSpread = maxSpineYaw - minSpineYaw;

  // Varied finger articulation (e.g. enumerative index vs open palm vs rest poise)
  const uniqueFingerConfigs = new Set(snapshots.map((s) => `${s.indexCurl}:${s.thumbCurl}`));
  assert.ok(uniqueFingerConfigs.size >= 2, `Expected varied finger poses across prompts, got ${snapshots.length}`);
  const uniqueArmPoses = new Set(snapshots.map((s) => `${s.rBend}:${s.lBend}`));
  assert.ok(uniqueArmPoses.size >= 2, 'Expected non-identical upper-body gestures across different prompts');

  // Restrained, non-theatrical joint bounds
  assert.ok(maxArmOut > 0.005 && maxArmOut <= 0.12, `armOut out of conversational range: ${maxArmOut}`);
  assert.ok(maxShoulderLift <= 0.04, `shoulderLift too theatrical: ${maxShoulderLift}`);
  assert.ok(maxWristPitch <= 0.2, `wristPitch too extreme: ${maxWristPitch}`);
  assert.ok(spineShiftSpread > 0.01, 'Upper body posture should subtly follow speech delivery');

  controller.dispose();
});

test('Stage 3: Silhouette 1 stays subtly alive while waiting (Idle & Listening) without speaking', () => {
  const controller = new MajaCharacterController('silhouette1');

  const wristValues: number[] = [];
  const headRolls: number[] = [];
  let minForeArm = 99;
  let maxForeArm = -99;

  // Simulate 16 seconds of silent waiting across Idle and Listening
  for (let i = 0; i < 480; i += 1) {
    const state = i < 240 ? 'idle' : 'listening';
    const frame = controller.update(1 / 30, {
      tutorState: state,
      hasAudibleSpeech: false,
      audioEnergy: 0,
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });
    assert.ok(frame.rightArm && frame.leftArm);
    wristValues.push(frame.rightArm.wristPitch);
    headRolls.push(frame.headRoll);
    minForeArm = Math.min(minForeArm, frame.rightArm.foreArmBend);
    maxForeArm = Math.max(maxForeArm, frame.rightArm.foreArmBend);
  }

  const foreArmRange = maxForeArm - minForeArm;
  const wristRange = Math.max(...wristValues) - Math.min(...wristValues);
  const headTiltRange = Math.max(...headRolls) - Math.min(...headRolls);

  assert.ok(foreArmRange > 0.02, `Expected subtle waiting arm/posture adjustments, got ${foreArmRange}`);
  assert.ok(wristRange > 0.01, `Expected subtle wrist micro-adjustments while waiting, got ${wristRange}`);
  assert.ok(headTiltRange > 0.02, `Expected subtle natural head tilts while waiting, got ${headTiltRange}`);

  controller.dispose();
});

test('Stage 3: Conversation start orients head and gaze toward the user while allowing brief glances', () => {
  const controller = new MajaCharacterController('silhouette1');

  // Let Idle run for 4 seconds so head/gaze may drift naturally
  for (let i = 0; i < 120; i += 1) {
    controller.update(1 / 30, {
      tutorState: 'idle',
      hasAudibleSpeech: false,
      audioEnergy: 0,
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });
  }

  // Transition to active conversation (Listening) -> orient toward user
  let settledYaw = 1;
  let settledEyeYaw = 1;
  const listeningEyeYaws: number[] = [];

  for (let i = 0; i < 180; i += 1) {
    const frame = controller.update(1 / 30, {
      tutorState: 'listening',
      hasAudibleSpeech: false,
      audioEnergy: 0,
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });
    if (i === 35) {
      settledYaw = Math.abs(frame.headYaw);
      settledEyeYaw = Math.abs(frame.leftEyeYaw);
    }
    listeningEyeYaws.push(frame.leftEyeYaw);
  }

  assert.ok(settledYaw < 0.06, `Head should re-orient toward user on conversation start, got yaw=${settledYaw}`);
  assert.ok(settledEyeYaw < 0.05, `Eyes should orient toward user on conversation start, got eyeYaw=${settledEyeYaw}`);

  // Majority of active listening frames should hold near user eye contact rather than staring away
  const centeredRatio =
    listeningEyeYaws.filter((y) => Math.abs(y) < 0.06).length / listeningEyeYaws.length;
  assert.ok(centeredRatio >= 0.55, `Expected predominantly attentive eye contact (>=0.55), got ${centeredRatio}`);

  controller.dispose();
});
