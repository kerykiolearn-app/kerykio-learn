import test from 'node:test';
import assert from 'node:assert/strict';
import { MajaCharacterController } from '../src/utils/majaCharacterController.ts';
import { MajaFullBodyBrain } from '../src/utils/majaFullBodyBrain.ts';

test('Stage 4: Silhouette 2 stands calmly in one place without walking, marching, or floor sliding', () => {
  const controller = new MajaCharacterController('silhouette2');

  let kneeDiffSignChanges = 0;
  let prevDiffSign = 0;
  let maxKneeBend = 0;
  let minKneeBend = 99;
  let maxThighPitch = 0;
  let maxBodyYaw = 0;

  // Simulate 30 seconds across Idle, Listening, Thinking, and Speaking
  for (let i = 0; i < 900; i += 1) {
    const tutorState =
      i < 300 ? 'idle' : i < 480 ? 'listening' : i < 600 ? 'thinking' : 'speaking';
    const frame = controller.update(1 / 30, {
      tutorState,
      hasAudibleSpeech: tutorState === 'speaking',
      audioEnergy: tutorState === 'speaking' ? 0.52 : 0,
      speechText: tutorState === 'speaking' ? 'Spójrzmy krok po kroku na to zadanie.' : '',
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });

    const fb = frame.fullBody;
    assert.ok(fb, 'silhouette2 must expose fullBody transform');
    assert.equal(fb.stageX, 0, 'No X walking/floor sliding');
    assert.equal(fb.stageZ, 0, 'No Z walking/floor sliding');

    maxBodyYaw = Math.max(maxBodyYaw, Math.abs(fb.bodyYaw));
    maxKneeBend = Math.max(maxKneeBend, fb.leftLeg.kneeBend, fb.rightLeg.kneeBend);
    minKneeBend = Math.min(minKneeBend, fb.leftLeg.kneeBend, fb.rightLeg.kneeBend);
    maxThighPitch = Math.max(
      maxThighPitch,
      Math.abs(fb.leftLeg.thighPitch),
      Math.abs(fb.rightLeg.thighPitch)
    );

    const diff = fb.leftLeg.kneeBend - fb.rightLeg.kneeBend;
    const sign = Math.abs(diff) > 0.008 ? (diff > 0 ? 1 : -1) : 0;
    if (sign !== 0 && prevDiffSign !== 0 && sign !== prevDiffSign) {
      kneeDiffSignChanges += 1;
    }
    if (sign !== 0) prevDiffSign = sign;
  }

  assert.ok(maxBodyYaw <= 0.16, `Character must remain oriented toward user, got bodyYaw=${maxBodyYaw}`);
  assert.ok(
    minKneeBend >= 0.015 && maxKneeBend <= 0.22,
    `Knee bends must remain natural standing range without marching, got [${minKneeBend}, ${maxKneeBend}]`
  );
  assert.ok(maxThighPitch <= 0.14, `Thigh swing too large (looks like walking): ${maxThighPitch}`);
  // Over 30s, true marching alternates 30–50+ times; occasional standing shifts cross <= 8 times
  assert.ok(
    kneeDiffSignChanges <= 8,
    `Too many alternating leg weight reversals (${kneeDiffSignChanges}) — risks looking like marching in place`
  );

  controller.dispose();
});

test('Stage 4: Silhouette 2 balances hip lateral shift with spinal counter-roll and subtle occasional foot ease', () => {
  const brain = new MajaFullBodyBrain();

  const hipXSamples: number[] = [];
  const spineRollSamples: number[] = [];
  let toeReleaseCount = 0;

  for (let i = 0; i < 600; i += 1) {
    const frame = brain.update(0.05, {
      tutorState: 'idle',
      hasAudibleSpeech: false,
      audioEnergy: 0,
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });
    hipXSamples.push(frame.hipX);
    spineRollSamples.push(frame.spineRoll);
    if (frame.leftLeg.toePitch < -0.01 || frame.rightLeg.toePitch < -0.01) {
      toeReleaseCount += 1;
    }

    // Verify natural biomechanics: pelvis roll and spine roll oppose cleanly to keep shoulders level
    if (Math.abs(frame.hipRoll) > 0.01) {
      assert.ok(
        Math.sign(frame.hipRoll) !== Math.sign(frame.spineRoll) || Math.abs(frame.spineRoll) < 0.03,
        'Spine roll should counter-balance pelvis drop during weight shifts'
      );
    }
  }

  const hipSpread = Math.max(...hipXSamples) - Math.min(...hipXSamples);
  const spineRollSpread = Math.max(...spineRollSamples) - Math.min(...spineRollSamples);

  assert.ok(hipSpread > 0.018 && hipSpread < 0.08, `Expected subtle natural hip weight shifts, got ${hipSpread}`);
  assert.ok(spineRollSpread > 0.01, `Expected counterbalancing torso roll, got ${spineRollSpread}`);
  // Occasional ease (present but far below continuous marching)
  assert.ok(toeReleaseCount > 5 && toeReleaseCount < 250, `Expected occasional (not constant) foot ease, got ${toeReleaseCount}/600 frames`);

  brain.dispose();
});
