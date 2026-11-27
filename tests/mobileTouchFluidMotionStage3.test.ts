import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeContinuousTouchFollow,
  detectActiveTouchScrollGesture,
  stepFluidVectorState,
  FLUID_MOTION_TOKENS,
  type FluidSurfaceState,
} from '../src/utils/fluidMotionEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Stage 3 — Mobile: Natural Touch-Responsive Movement', () => {
  it('1. Follows finger direction seamlessly across upward, downward, left and right movements', () => {
    const up = computeContinuousTouchFollow({
      totalDx: 0,
      totalDy: -10,
      deltaX: 0,
      deltaY: -4,
      tier: 'control',
    });
    assert.ok(up.y < 0 && up.x === 0, 'Finger moving upward must move element upward');

    const down = computeContinuousTouchFollow({
      totalDx: 0,
      totalDy: 10,
      deltaX: 0,
      deltaY: 4,
      tier: 'control',
    });
    assert.ok(down.y > 0 && down.x === 0, 'Finger moving downward must move element downward');

    const left = computeContinuousTouchFollow({
      totalDx: -10,
      totalDy: 0,
      deltaX: -4,
      deltaY: 0,
      tier: 'card',
    });
    assert.ok(left.x < 0 && left.y === 0, 'Finger moving left must move element left');

    const right = computeContinuousTouchFollow({
      totalDx: 10,
      totalDy: 0,
      deltaX: 4,
      deltaY: 0,
      tier: 'card',
    });
    assert.ok(right.x > 0 && right.y === 0, 'Finger moving right must move element right');

    const capped = computeContinuousTouchFollow({
      totalDx: 500,
      totalDy: 500,
      deltaX: 40,
      deltaY: 40,
      tier: 'card',
    });
    assert.ok(
      Math.hypot(capped.x, capped.y) <= FLUID_MOTION_TOKENS.tiers.card.maxDisplacementPx + 1e-6,
      'Continuous touch follow must stay clamped radially'
    );
  });

  it('2. Holds connected finger offset continuously during touch and springs back cleanly on release', () => {
    const touchState: FluidSurfaceState = {
      currentX: 2.0,
      currentY: 1.5,
      targetX: 2.5,
      targetY: 1.8,
      gxPct: 50,
      gyPct: 50,
      glow: 0.9,
      targetGlow: 1,
      active: true,
      pressed: true,
      tier: 'card',
      inputMode: 'touch',
    };

    stepFluidVectorState(touchState, 16.67);
    assert.equal(touchState.targetX, 2.5, 'Active touch must hold connected finger target without decaying away');
    assert.ok(touchState.currentX > 2.0, 'Current offset moves smoothly toward held finger position');

    touchState.active = false;
    touchState.pressed = false;
    let released = false;
    for (let i = 0; i < 90; i++) {
      const res = stepFluidVectorState(touchState, 16.67);
      if (res.removeState) {
        released = true;
        break;
      }
    }
    assert.equal(released, true, 'Touch release must return element cleanly to neutral (0, 0)');
  });

  it('3. Distinguishes active vertical/horizontal scroll and text selection without breaking native touch', () => {
    assert.equal(
      detectActiveTouchScrollGesture({
        totalDx: 2,
        totalDy: 20,
        canScrollX: false,
        canScrollY: true,
      }),
      true,
      'Vertical drag in scrollable view must hand off cleanly to native vertical scroll'
    );

    assert.equal(
      detectActiveTouchScrollGesture({
        totalDx: 22,
        totalDy: 3,
        canScrollX: true,
        canScrollY: false,
      }),
      true,
      'Horizontal drag in scrollable tabs/carousel must yield to native horizontal scroll'
    );

    assert.equal(
      detectActiveTouchScrollGesture({
        totalDx: 6,
        totalDy: 5,
        canScrollX: false,
        canScrollY: true,
      }),
      false,
      'Micro finger slide before scroll threshold remains tactile and responsive'
    );

    assert.equal(
      detectActiveTouchScrollGesture({
        totalDx: 4,
        totalDy: 4,
        canScrollX: false,
        canScrollY: false,
        isTextSelecting: true,
      }),
      true,
      'Active text selection must yield cleanly'
    );
  });

  it('4. Uses passive listeners only, protects sliders/drag/edges, and applies CSS translate outside @media (hover: hover)', () => {
    const engineSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/utils/fluidMotionEngine.ts'),
      'utf-8'
    );
    const indexCss = fs.readFileSync(path.resolve(__dirname, '../src/index.css'), 'utf-8');

    assert.equal(engineSrc.includes('preventDefault'), false, 'Engine must never block native scroll or gestures with preventDefault');
    assert.ok(engineSrc.includes(".touch-none"));
    assert.ok(engineSrc.includes('t.clientX <= 16 || t.clientX >= window.innerWidth - 16'));
    assert.ok(engineSrc.includes("document.addEventListener('scroll', onScrollDuringTouch, { passive: true, capture: true })"));

    const fluidTranslateIdx = indexCss.indexOf('/* Stage 2 + Stage 3');
    const nextHoverMediaIdx = indexCss.indexOf('@media (hover: hover)', fluidTranslateIdx);
    const prevBlockCloseIdx = indexCss.lastIndexOf('}', fluidTranslateIdx);
    assert.ok(fluidTranslateIdx > 0 && nextHoverMediaIdx > fluidTranslateIdx && prevBlockCloseIdx > 0, 'Global directional CSS translate rule must reside outside @media (hover: hover) so mobile touchscreens apply it');
  });
});
