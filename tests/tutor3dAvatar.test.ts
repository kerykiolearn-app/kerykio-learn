import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  TUTOR_3D_BONE_NAMES,
  TUTOR_3D_CACHE_NAME,
  TUTOR_3D_HIDDEN_MESH_NAMES,
  TUTOR_3D_MODEL_URL,
  TUTOR_3D_MORPH_MESHES,
  TUTOR_3D_PORTRAIT_CAMERA,
} from '../src/utils/tutor3dModelConfig.ts';
import { MajaBehaviorController } from '../src/utils/majaBehaviorController.ts';

describe('Tutor AI — 3D Avatar Mode (Stages 1–5)', () => {
  const root = process.cwd();
  const modelPath = path.resolve(root, 'public/models/maya-tutor.glb');
  const avatarPath = path.resolve(root, 'src/components/tutor/TutorAvatar.tsx');
  const avatar3dPath = path.resolve(root, 'src/components/tutor/TutorAvatar3D.tsx');
  const tutorViewPath = path.resolve(root, 'src/components/tutor/TutorView.tsx');
  const loaderPath = path.resolve(root, 'src/services/tutor3dModelLoader.ts');
  const typesPath = path.resolve(root, 'src/types/index.ts');

  it('1. Source GLB model is present in public/models/maya-tutor.glb as valid glTF 2.0 binary', () => {
    assert.ok(fs.existsSync(modelPath), 'public/models/maya-tutor.glb must exist');
    const fd = fs.openSync(modelPath, 'r');
    try {
      const header = Buffer.alloc(12);
      fs.readSync(fd, header, 0, 12, 0);
      assert.equal(header.toString('ascii', 0, 4), 'glTF', 'GLB must start with glTF magic header');
      assert.equal(header.readUInt32LE(4), 2, 'GLB version must be 2');
      assert.ok(header.readUInt32LE(8) > 1_000_000, 'GLB must contain full character asset');
    } finally {
      fs.closeSync(fd);
    }
  });

  it('2. Portrait config defines non-destructive framing, hidden lower meshes, bones, and morph meshes', () => {
    assert.equal(TUTOR_3D_MODEL_URL, '/models/maya-tutor.glb');
    assert.equal(TUTOR_3D_CACHE_NAME, 'kerykio-3d-models-v1');
    assert.equal(TUTOR_3D_PORTRAIT_CAMERA.fov, 29);
    assert.deepEqual(TUTOR_3D_PORTRAIT_CAMERA.position, [0, 1.24, 2.04]);
    assert.deepEqual(TUTOR_3D_PORTRAIT_CAMERA.target, [0, 1.22, 0]);
    assert.deepEqual([...TUTOR_3D_HIDDEN_MESH_NAMES], ['outfit_bottom', 'outfit_shoes']);
    assert.equal(TUTOR_3D_BONE_NAMES.head, 'Head');
    assert.equal(TUTOR_3D_BONE_NAMES.leftArm, 'LeftArm');
    assert.equal(TUTOR_3D_BONE_NAMES.leftForeArm, 'LeftForeArm');
    assert.equal(TUTOR_3D_BONE_NAMES.rightArm, 'RightArm');
    assert.equal(TUTOR_3D_BONE_NAMES.rightForeArm, 'RightForeArm');
    assert.equal(TUTOR_3D_MORPH_MESHES.head, 'AvatarHead');
    assert.equal(TUTOR_3D_MORPH_MESHES.eyelashes, 'AvatarEyelashes');
    assert.equal(TUTOR_3D_MORPH_MESHES.teethLower, 'AvatarTeethLower');
  });

  it('3. On-demand loader stays unbuffered at startup and uses Cache Storage + streaming progress', () => {
    const loaderCode = fs.readFileSync(loaderPath, 'utf-8');
    assert.ok(loaderCode.includes('const inMemoryGlbBuffers = new Map<string, ArrayBuffer>();'), '2D users must not pre-buffer 3D model on startup');
    assert.ok(loaderCode.includes('caches.open(TUTOR_3D_CACHE_NAME)'), 'Loader must use Cache Storage');
    assert.ok(loaderCode.includes('response.body.getReader()'), 'Loader must stream download progress');
    assert.ok(loaderCode.includes('mesh.frustumCulled = false'), 'Loader must disable frustum culling for head turns');
  });

  it('4. Types and TutorView expose 2D/3D, 3D framing (head/body) and body variant (1/2) capsules, buffering modal, and overlay status in 3D', () => {
    const typesCode = fs.readFileSync(typesPath, 'utf-8');
    assert.ok(typesCode.includes("avatarMode?: '2d' | '3d'"), 'TutorAppearance must include avatarMode');
    assert.ok(typesCode.includes("avatar3dFraming?: 'body' | 'head'"), 'TutorAppearance must include avatar3dFraming');
    assert.ok(typesCode.includes('avatar3dBodyVariant?: 1 | 2'), 'TutorAppearance must include avatar3dBodyVariant');

    const viewCode = fs.readFileSync(tutorViewPath, 'utf-8');
    assert.ok(!viewCode.includes('Avatar Appearance'), 'TutorView must not show Avatar Appearance pill');
    assert.ok(!viewCode.includes("id: 'voice'"), 'TutorView must not show Tempo i ekspresja tile');
    assert.ok(viewCode.includes('handleSelectAvatarMode') && viewCode.includes('handleSelectAvatar3dFraming'), 'TutorView must wire 2D/3D and 3D framing handlers');
    assert.ok(viewCode.includes('handleSelectAvatar3dBodyVariant'), 'TutorView must wire 3D body variant 1/2 handler');
    assert.ok(viewCode.includes('avatar-3d-framing'), 'TutorView must render 3D head/body framing capsule');
    assert.ok(viewCode.includes('avatar-3d-body-variant'), 'TutorView must render 3D body variant 1/2 capsule');
    assert.ok(viewCode.includes('isBuffering3dModel'), 'TutorView must manage 3D buffering popup state');
    assert.ok(viewCode.includes('onFallbackTo2D'), 'TutorView must wire 2D fallback handler');
    assert.ok(
      viewCode.includes("settings.tutorAppearance?.avatarMode === '3d'") && viewCode.includes('absolute bottom-1'),
      'Status pill and teleprompter must render as an overlay in 3D mode'
    );
  });

  it('5. TutorAvatar isolates 2D hooks (no Rules-of-Hooks crash on 2D <-> 3D switch) and lazy-loads 3D', () => {
    const avatarCode = fs.readFileSync(avatarPath, 'utf-8');
    assert.ok(avatarCode.includes("lazy(() =>\n  import('./TutorAvatar3D')"), 'TutorAvatar must lazy-load TutorAvatar3D');
    assert.ok(avatarCode.includes('const TutorAvatar2D:'), '2D avatar hooks must be isolated in TutorAvatar2D');
    assert.ok(avatarCode.includes('AnimatePresence mode="wait"'), '2D/3D transition must use AnimatePresence mode="wait"');
    const mainBody = avatarCode.split('const TutorAvatar2D:')[0];
    assert.ok(!mainBody.includes('setIsBlinking'), 'TutorAvatar wrapper must not declare 2D-only hooks conditionally');
  });

  it('6. TutorAvatar3D implements RoomEnvironment, bind-pose waist mask, interactive 3D drag + 3s return, Polish lip-sync, and full WebGL cleanup', () => {
    const code = fs.readFileSync(avatar3dPath, 'utf-8');
    const behaviorCode = fs.readFileSync(path.resolve(root, 'src/utils/majaBehaviorController.ts'), 'utf-8');
    const voiceCode = fs.readFileSync(path.resolve(root, 'src/services/voiceService.ts'), 'utf-8');

    assert.ok(code.includes('RoomEnvironment'), 'Must use RoomEnvironment for faithful glTF look');
    assert.ok(code.includes('THREE.NeutralToneMapping'), 'Must use NeutralToneMapping to preserve original face/hair colors');
    assert.ok(code.includes('aimBoneWorld'), 'Must align arms in world space to avoid T-pose');
    assert.ok(!code.includes('clippingPlanes'), 'Original materials and geometry must not be sliced with clippingPlanes');
    assert.ok(code.includes('vTutorRestY < 0.91'), 'Must use non-destructive bind-pose waist mask on AvatarBody');

    // Stage 3: Interactive 3D rotation & 3s auto-return
    assert.ok(code.includes('pivotGroup') && code.includes('RETURN_DELAY_MS = 3000'), 'Must pivot around upper body and return after 3s');
    assert.ok(code.includes('pointerdown') && code.includes('pointermove') && code.includes('pointerup'), 'Must support pointer drag for desktop & mobile');
    assert.ok(code.includes('cursor-grab') && code.includes('touch-none select-none'), 'Must provide grab cursor and prevent accidental scroll/selection');

    // Stage 4: Polish-aware lip-sync & prioritized non-repetitive animation controller
    assert.ok(voiceCode.includes('subscribeAudioBands'), 'voiceService must expose frequency bands from existing AnalyserNode');
    assert.ok(code.includes('subscribeAudioBands') && code.includes('subscribeSpokenPhrase'), 'TutorAvatar3D must synchronize with audio bands and spoken phrases');
    assert.ok(code.includes('hasAudibleSpeech') && code.includes('mouthRollLower') && code.includes('mouthPressLeft'), 'Must support Polish visemes and close mouth during pauses');
    const charCode = fs.readFileSync(path.resolve(root, 'src/utils/majaCharacterController.ts'), 'utf-8');
    assert.ok(
      (code.includes('MajaCharacterController') && charCode.includes('MajaBehaviorController')) &&
      behaviorCode.includes('nextHeadCueAt') &&
      behaviorCode.includes('nextEyeCueAt') &&
      behaviorCode.includes('nextGestureAt'),
      'Must use varied, non-repetitive head/eye/gesture scheduling via MajaCharacterController -> MajaBehaviorController'
    );

    // Stage 5: Accessibility & WebGL resource cleanup
    assert.ok(code.includes('useMotionPreferences'), 'Must respect deletedMotion and reducedMotion');
    assert.ok(code.includes('disposeObjectTree(loadedRoot)') && code.includes('renderer.dispose()'), 'Must dispose Three.js geometry/materials/renderer on unmount');
    assert.ok(code.includes('envRenderTarget?.dispose()') && code.includes('pmremGenerator?.dispose()'), 'Must dispose PMREM environment resources on unmount');
  });

  it('7. MajaBehaviorController activates immediately in Idle and coordinates all 7 behavioral states + pause/resume', () => {
    const ctrl = new MajaBehaviorController();
    assert.equal(ctrl.getState(), 'Idle');

    // Simulate 3 seconds of silent Idle immediately upon entering Tutor AI
    let maxHeadMove = 0;
    let maxEyeMove = 0;
    let maxBreath = 0;
    for (let i = 0; i < 90; i++) {
      const pose = ctrl.update(1 / 30, {
        tutorState: 'idle',
        hasAudibleSpeech: false,
        audioEnergy: 0,
        isUserDragging: false,
        isReturningFromDrag: false,
        motionScale: 1,
      });
      maxHeadMove = Math.max(maxHeadMove, Math.abs(pose.headYaw) + Math.abs(pose.headPitch));
      maxEyeMove = Math.max(maxEyeMove, Math.abs(pose.leftEyeYaw) + Math.abs(pose.leftEyePitch));
      maxBreath = Math.max(maxBreath, Math.abs(pose.breathChest));
    }
    assert.ok(maxHeadMove > 0.02, 'Head must move naturally in silent Idle');
    assert.ok(maxEyeMove > 0.02, 'Eyes must perform natural gaze shifts in silent Idle');
    assert.ok(maxBreath > 0.005, 'Breathing must be active in silent Idle');

    // Verify state transitions
    const listening = ctrl.update(0.03, {
      tutorState: 'listening',
      hasAudibleSpeech: false,
      audioEnergy: 0,
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });
    assert.equal(listening.state, 'Listening');

    const speaking = ctrl.update(0.03, {
      tutorState: 'speaking',
      hasAudibleSpeech: true,
      audioEnergy: 0.65,
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });
    assert.equal(speaking.state, 'Speaking');

    const dragging = ctrl.update(0.03, {
      tutorState: 'idle',
      hasAudibleSpeech: false,
      audioEnergy: 0,
      isUserDragging: true,
      isReturningFromDrag: false,
      motionScale: 1,
    });
    assert.equal(dragging.state, 'UserInteraction');

    // Pause freezes pose progression; resume restores it
    ctrl.pause();
    const paused1 = ctrl.update(0.03, {
      tutorState: 'idle',
      hasAudibleSpeech: false,
      audioEnergy: 0,
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });
    const pausedYaw = paused1.headYaw;
    const paused2 = ctrl.update(0.03, {
      tutorState: 'idle',
      hasAudibleSpeech: false,
      audioEnergy: 0,
      isUserDragging: false,
      isReturningFromDrag: false,
      motionScale: 1,
    });
    assert.equal(paused2.headYaw, pausedYaw, 'Pose must freeze while paused');
    ctrl.resume();
    ctrl.dispose();
  });

  it('8. TutorAvatar3D uses character-space arm/forearm/twist/wrist rigging and calibrates all 30 finger joints', () => {
    const code = fs.readFileSync(avatar3dPath, 'utf-8');
    assert.ok(code.includes('applyCharacterBoneOffset'), 'Must use character-space arm rigging to avoid local-Euler shoulder skew');
    assert.ok(code.includes('calibrateFingerChain') && code.includes('applyFingerChainCurl'), 'Must calibrate and curl all 30 finger joints anatomically');
    assert.ok(code.includes('leftForeArm1') && code.includes('rightForeArm2'), 'Must drive forearm twist helper bones');
    assert.ok(code.includes('visibilitychange'), 'Must pause/resume behavior controller on document visibilitychange');
  });

  it('9. TutorAvatar 2D palette matches Maya 3D (dirty blonde hair, sky-blue eyes, olive skin, sculpted lips)', () => {
    const avatarCode = fs.readFileSync(avatarPath, 'utf-8');
    assert.ok(avatarCode.includes('#7cc4fa') && avatarCode.includes('#3b82f6'), '2D Maya must have sky-blue eyes');
    assert.ok(avatarCode.includes('#dfd1b8') && avatarCode.includes('#ab9779'), '2D Maya must have dirty blonde hair');
    assert.ok(avatarCode.includes('#cc966b') && avatarCode.includes('#c95663'), '2D Maya must have warm olive skin and full lips');
  });

  it('10. MajaFullBodyBrain drives full-body locomotion, leg articulation, idle autonomy, and contextual speech gestures for Variant 2', async () => {
    const { MajaFullBodyBrain, classifySpeechIntent } = await import('../src/utils/majaFullBodyBrain.ts');
    assert.equal(classifySpeechIntent('Cześć! Miło Cię widzieć.', 'speaking'), 'greeting');
    assert.equal(classifySpeechIntent('Jak myślisz, dlaczego tak się dzieje?', 'speaking'), 'question');
    assert.equal(classifySpeechIntent('Brawo! Świetnie Ci poszło.', 'speaking'), 'encouraging');
    assert.equal(classifySpeechIntent('Po pierwsze zobacz ten przykład.', 'speaking'), 'explaining');

    const brain = new MajaFullBodyBrain();
    let maxStageMove = 0;
    let maxAbsYaw = 0;
    let minHipX = 1;
    let maxHipX = -1;
    let maxKneeBend = 0;
    let minKneeBend = 99;
    let maxAnkleArticulation = 0;
    let minToePitch = 1;

    // Simulate 35 seconds of grounded standing idle life (weight shifts, subtle knee/ankle compensation — NO walking/marching/dance)
    for (let i = 0; i < 700; i++) {
      const frame = brain.update(0.05, {
        tutorState: 'idle',
        hasAudibleSpeech: false,
        audioEnergy: 0,
        isUserDragging: false,
        isReturningFromDrag: false,
        motionScale: 1,
      });
      assert.notEqual(frame.currentBehavior, 'playfulDance', 'Dance animation must be removed');
      maxStageMove = Math.max(maxStageMove, Math.abs(frame.stageX), Math.abs(frame.stageZ));
      maxAbsYaw = Math.max(maxAbsYaw, Math.abs(frame.bodyYaw));
      minHipX = Math.min(minHipX, frame.hipX);
      maxHipX = Math.max(maxHipX, frame.hipX);
      maxKneeBend = Math.max(maxKneeBend, frame.leftLeg.kneeBend, frame.rightLeg.kneeBend);
      minKneeBend = Math.min(minKneeBend, frame.leftLeg.kneeBend, frame.rightLeg.kneeBend);
      maxAnkleArticulation = Math.max(
        maxAnkleArticulation,
        Math.abs(frame.leftLeg.anklePitch),
        Math.abs(frame.rightLeg.anklePitch)
      );
      minToePitch = Math.min(minToePitch, frame.leftLeg.toePitch, frame.rightLeg.toePitch);
    }

    assert.equal(maxStageMove, 0, 'Silhouette 2 must stand in one place with zero floor sliding');
    assert.ok(maxAbsYaw <= 0.2, `Silhouette 2 must stay facing user calmly, got maxAbsYaw=${maxAbsYaw}`);
    assert.ok(maxHipX - minHipX > 0.015, 'Should shift weight subtly between legs while standing');
    assert.ok(maxKneeBend >= 0.05 && maxKneeBend <= 0.25 && minKneeBend >= 0.01, `Knee bend must remain natural standing unlock, got [${minKneeBend}, ${maxKneeBend}]`);
    assert.ok(maxAnkleArticulation > 0.025 && minToePitch < 0, 'Ankle & toe joints must gently compensate during standing weight ease');

    // Simulate speaking gestures while standing grounded in place
    let speakingStageMove = 0;
    let maxArmFwd = 0;

    for (let i = 0; i < 120; i++) {
      const frame = brain.update(0.05, {
        tutorState: 'speaking',
        hasAudibleSpeech: true,
        audioEnergy: 0.65,
        speechText: 'Po pierwsze zobacz jak działa ten wzór!',
        isUserDragging: false,
        isReturningFromDrag: false,
        motionScale: 1,
      });
      speakingStageMove = Math.max(speakingStageMove, Math.abs(frame.stageX), Math.abs(frame.stageZ));
      maxArmFwd = Math.max(maxArmFwd, frame.rightArm.armForward, frame.leftArm.armForward);
    }
    assert.equal(speakingStageMove, 0, 'Silhouette 2 must remain grounded in place while speaking');
    assert.ok(maxArmFwd > 0.08, `Silhouette 2 should gesture naturally with upper body while standing, got maxArmFwd=${maxArmFwd}`);
    brain.dispose();
  });
});
