import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeDirectionalResponse,
  stepFluidVectorState,
  FluidMotionController,
  type FluidSurfaceState,
} from '../src/utils/fluidMotionEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Stage 2 — Desktop: Directional Pointer-Responsive Movement', () => {
  it('1. Responds strictly opposite to pointer direction across all 4 cardinal directions', () => {
    const rightToLeft = computeDirectionalResponse({
      deltaX: -12,
      deltaY: 0,
      inputMode: 'desktop',
      tier: 'control',
    });
    assert.ok(rightToLeft.x > 0 && rightToLeft.y === 0, 'Pointer right-to-left must move element slightly right');

    const leftToRight = computeDirectionalResponse({
      deltaX: 12,
      deltaY: 0,
      inputMode: 'desktop',
      tier: 'control',
    });
    assert.ok(leftToRight.x < 0 && leftToRight.y === 0, 'Pointer left-to-right must move element slightly left');

    const bottomToTop = computeDirectionalResponse({
      deltaX: 0,
      deltaY: -12,
      inputMode: 'desktop',
      tier: 'card',
    });
    assert.ok(bottomToTop.y > 0 && bottomToTop.x === 0, 'Pointer bottom-to-top must move element slightly down');

    const topToBottom = computeDirectionalResponse({
      deltaX: 0,
      deltaY: 12,
      inputMode: 'desktop',
      tier: 'card',
    });
    assert.ok(topToBottom.y < 0 && topToBottom.x === 0, 'Pointer top-to-bottom must move element slightly up');
  });

  it('2. Attenuates initial entry impulse gently and pauses rAF when hovered stationary or neutral', () => {
    const firstEnter = computeDirectionalResponse({
      deltaX: 24,
      deltaY: 0,
      inputMode: 'desktop',
      tier: 'control',
      sensitivityMultiplier: 0.5,
    });
    const steadyMove = computeDirectionalResponse({
      deltaX: 24,
      deltaY: 0,
      inputMode: 'desktop',
      tier: 'control',
      sensitivityMultiplier: 1.0,
    });
    assert.ok(
      Math.abs(firstEnter.x) < Math.abs(steadyMove.x),
      'Initial entry delta should be smoother and gentler than steady motion'
    );

    const stationaryHovered: FluidSurfaceState = {
      currentX: 0.01,
      currentY: 0.01,
      targetX: 0.01,
      targetY: 0.01,
      gxPct: 50,
      gyPct: 50,
      glow: 1,
      targetGlow: 1,
      active: true,
      pressed: false,
      tier: 'card',
    };
    const resHovered = stepFluidVectorState(stationaryHovered, 16.67);
    assert.equal(resHovered.settled, true, 'Stationary hovered state must settle and pause rAF');
    assert.equal(resHovered.removeState, false, 'Hovered state stays tracked until pointer leaves');

    stationaryHovered.active = false;
    let exitedNeutral = false;
    for (let i = 0; i < 90; i++) {
      const r = stepFluidVectorState(stationaryHovered, 16.67);
      if (r.removeState) {
        exitedNeutral = true;
        break;
      }
    }
    assert.equal(exitedNeutral, true, 'Pointer exit must return cleanly to neutral and clear state');
  });

  it('3. Excludes tooltips cleanly while keeping FluidMotionController lifecycle sound', () => {
    const engineSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/utils/fluidMotionEngine.ts'),
      'utf-8'
    );
    assert.ok(engineSrc.includes("el.getAttribute('role') === 'tooltip'"));
    assert.ok(engineSrc.includes('entryFactor = (isEnteringPrimary ? 0.55 : 1)'));
    assert.ok(engineSrc.includes("window.addEventListener('blur', onWindowBlur"));
    assert.ok(new FluidMotionController().getActiveCount() === 0);
  });

  it('4. Replaces upward hover lift in src/index.css with desktop directional CSS translate composition', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../src/index.css'), 'utf-8');
    assert.ok(css.includes('--velvet-lift-y: 0px;'), 'Default upward hover lift token must be neutralized to 0px');
    assert.equal(css.includes('transform: translateY(var(--velvet-lift-y))'), false, 'Legacy translateY(velvet-lift-y) hover jumps must be removed');
    assert.equal(css.includes('transform: translateY(-1px)'), false, 'Legacy hardcoded translateY(-1px) hover lift must be removed');
    assert.ok(css.includes('[class*="hover:-translate-y"]:not([data-fluid-motion="off"]):not(:disabled):not([aria-disabled="true"]):hover'));
    assert.ok(css.includes('translate: var(--fm-tx, 0px) var(--fm-ty, 0px);'));
    assert.equal(css.includes('calc(var(--tw-translate-x, 0px) + var(--fm-tx, 0px))'), false, 'Must avoid Tailwind v4 unitless 0 calc() type error');
    assert.ok(css.includes('.liquid-glass-grounded:hover'), 'Contract class .liquid-glass-grounded:hover must remain preserved');
  });
});
