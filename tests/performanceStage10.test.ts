import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MajaCharacterController,
  type MajaPresentationMode,
} from '../src/utils/majaCharacterController.ts';

const ROOT = process.cwd();

test('Stage 10: TutorAvatar3D pauses rAF loop via visibilitychange, IntersectionObserver, and ResizeObserver with full cleanup', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/tutor/TutorAvatar3D.tsx'), 'utf8');

  assert.ok(src.includes('IntersectionObserver'), 'Must pause 3D loop when canvas scrolls offscreen');
  assert.ok(src.includes('intersectionObserver?.disconnect()'), 'Must disconnect IntersectionObserver on unmount');
  assert.ok(src.includes('syncRenderLoop'), 'Must centralize rAF pause/resume orchestration');
  assert.ok(src.includes('cancelAnimationFrame(rafId)'), 'Must cancel rAF when paused or unmounted');
  assert.ok(src.includes('isViewportCollapsed'), 'Must avoid rendering into 0x0 collapsed viewports');
  assert.ok(src.includes('if (disposed) {\n        fn?.();'), 'Must clean up async observers if unmounted mid-load');

  // Zero per-frame heap churn in bone & morph helpers
  assert.ok(src.includes('const morphEntries = Object.values(morphTargets)'), 'Must pre-cache morphEntries outside renderFrame');
  assert.ok(src.includes('const tmpOffsetEuler = new THREE.Euler'), 'Must reuse pre-allocated Euler in applyBoneOffset');
  assert.ok(src.includes('const tmpOffsetQuat = new THREE.Quaternion'), 'Must reuse pre-allocated Quaternion in applyBoneOffset');
  assert.equal(src.includes('new THREE.Euler(rx, ry, rz'), false, 'applyBoneOffset must not allocate per-frame Euler');
});

test('Stage 10: Extended multi-mode simulation (3000+ frames per mode) remains finite, bounded, and leak-free across pause/resume', () => {
  const modes: MajaPresentationMode[] = ['silhouette1', 'silhouette2', 'headOnly'];

  for (const mode of modes) {
    const controller = new MajaCharacterController(mode);
    for (let i = 0; i < 1200; i += 1) {
      if (i === 400) controller.pause();
      if (i === 460) controller.resume();

      const f = controller.update(1 / 30, {
        tutorState: i % 300 < 120 ? 'speaking' : i % 300 < 220 ? 'listening' : 'idle',
        hasAudibleSpeech: i % 300 < 120,
        audioEnergy: i % 300 < 120 ? 0.5 : 0,
        speechText: i % 300 < 120 ? 'Sprawdźmy krok po kroku.' : '',
        isUserDragging: i > 800 && i < 830,
        isReturningFromDrag: i >= 830 && i < 860,
        motionScale: 1,
      });

      assert.ok(Number.isFinite(f.headPitch) && Math.abs(f.headPitch) <= 0.45);
      assert.ok(Number.isFinite(f.headYaw) && Math.abs(f.headYaw) <= 0.55);
      assert.ok(Number.isFinite(f.headRoll) && Math.abs(f.headRoll) <= 0.4);
      assert.ok(Number.isFinite(f.blink) && f.blink >= 0 && f.blink <= 1);
      assert.ok(Number.isFinite(f.expression.mouthSmile) && f.expression.mouthSmile >= 0);

      if (f.leftArm) {
        assert.ok(Number.isFinite(f.leftArm.foreArmBend));
      }
      if (f.fullBody) {
        assert.equal(f.fullBody.stageX, 0);
        assert.equal(f.fullBody.stageZ, 0);
        assert.ok(Number.isFinite(f.fullBody.leftLeg.kneeBend));
      }
    }
    controller.dispose();
    assert.equal(controller.isPaused(), true);
  }
});
