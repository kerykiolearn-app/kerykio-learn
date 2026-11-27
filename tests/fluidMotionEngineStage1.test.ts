import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FLUID_MOTION_TOKENS,
  clampFluid,
  quantizeFluidOffset,
  clampRadialVector,
  computeDirectionalResponse,
  computeNormalizedInteractionPoint,
  stepFluidVectorState,
  isFluidMotionDisabledByPreferences,
  isElementExcludedFromFluidMotion,
  classifyFluidSurface,
  getFluidSurfaceProps,
  FluidMotionController,
  type FluidSurfaceState,
} from '../src/utils/fluidMotionEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Stage 1 — Centralized Global Fluid Motion Engine', () => {
  it('1. Defines complete shared tokens across all tiers, timings, easings, smoothing and lighting', () => {
    for (const tier of ['control', 'card', 'section', 'nested', 'icon'] as const) {
      const cfg = FLUID_MOTION_TOKENS.tiers[tier];
      assert.ok(cfg.maxDisplacementPx > 0 && cfg.maxDisplacementPx <= 7);
      assert.ok(cfg.desktopSensitivity > 0 && cfg.touchSensitivity > 0);
      assert.ok(cfg.nestedTransfer > 0 && cfg.nestedTransfer <= 1);
    }
    assert.ok(FLUID_MOTION_TOKENS.timings.hoverInMs > 0);
    assert.ok(FLUID_MOTION_TOKENS.timings.settleOutMs >= FLUID_MOTION_TOKENS.timings.hoverInMs);
    assert.ok(FLUID_MOTION_TOKENS.timings.pulseMs >= 300);
    assert.ok(FLUID_MOTION_TOKENS.easings.fluidIn.startsWith('cubic-bezier'));
    assert.ok(FLUID_MOTION_TOKENS.smoothing.epsilonPx > 0 && FLUID_MOTION_TOKENS.smoothing.epsilonPx < 0.2);
    assert.ok(FLUID_MOTION_TOKENS.lighting.glowRadiusPx > 80);
  });

  it('2. Computes opposite directional movement on desktop and aligned movement on mobile touch', () => {
    // Desktop: pointer left-to-right (deltaX > 0) -> moves left (x < 0)
    const desktopRight = computeDirectionalResponse({
      deltaX: 10,
      deltaY: -6,
      inputMode: 'desktop',
      tier: 'control',
    });
    assert.ok(desktopRight.x < 0, 'Desktop rightward pointer should shift element left');
    assert.ok(desktopRight.y > 0, 'Desktop upward pointer should shift element down');

    // Touch: finger moves upward and right -> element follows upward and right
    const touchFollow = computeDirectionalResponse({
      deltaX: 8,
      deltaY: -8,
      inputMode: 'touch',
      tier: 'card',
    });
    assert.ok(touchFollow.x > 0, 'Touch rightward movement should shift element right');
    assert.ok(touchFollow.y < 0, 'Touch upward movement should shift element up');

    // Radial clamping bounds extreme deltas safely
    const extreme = computeDirectionalResponse({
      deltaX: 900,
      deltaY: -900,
      inputMode: 'desktop',
      tier: 'section',
    });
    const maxAllowed = FLUID_MOTION_TOKENS.tiers.section.maxDisplacementPx;
    assert.ok(Math.hypot(extreme.x, extreme.y) <= maxAllowed + 1e-6);
  });

  it('3. Steps LERP interpolation cleanly and settles back to exact neutral (0, 0)', () => {
    const state: FluidSurfaceState = {
      currentX: 2.2,
      currentY: -1.4,
      targetX: 2.5,
      targetY: -1.5,
      gxPct: 40,
      gyPct: 60,
      glow: 0.9,
      targetGlow: 1,
      active: false,
      pressed: false,
      tier: 'control',
    };

    let settled = false;
    for (let i = 0; i < 60; i++) {
      const res = stepFluidVectorState(state, 16.667);
      if (res.settled) {
        settled = true;
        break;
      }
    }
    assert.equal(settled, true, 'Inactive state must settle and stop rAF within ~1s');
    assert.equal(state.currentX, 0);
    assert.equal(state.currentY, 0);
    assert.equal(state.glow, 0);
  });

  it('4. Quantizes offsets cleanly and computes bounded interaction coordinates', () => {
    assert.equal(quantizeFluidOffset(-0.0001), 0);
    assert.equal(quantizeFluidOffset(1.37), 1.35);
    assert.equal(clampFluid(Number.NaN, -5, 5), -5);
    assert.deepEqual(clampRadialVector(3, 4, 2.5), { x: 1.5, y: 2 });

    const pt = computeNormalizedInteractionPoint(150, 50, {
      left: 100,
      top: 0,
      width: 200,
      height: 100,
    });
    assert.deepEqual(pt, { gxPct: 25, gyPct: 50 });
  });

  it('5. Respects accessibility motion flags, exclusions, and parent/child tier helpers', () => {
    const fakeHtmlDisabled = {
      classList: { contains: (c: string) => c === 'reduced-motion' },
    } as unknown as HTMLElement;
    const fakeHtmlDeleted = {
      classList: { contains: (c: string) => c === 'deleted-motion' },
    } as unknown as HTMLElement;
    const fakeHtmlNormal = {
      classList: { contains: () => false },
    } as unknown as HTMLElement;

    assert.equal(isFluidMotionDisabledByPreferences(fakeHtmlDisabled), true);
    assert.equal(isFluidMotionDisabledByPreferences(fakeHtmlDeleted), true);
    assert.equal(isFluidMotionDisabledByPreferences(fakeHtmlNormal), false);

    assert.deepEqual(getFluidSurfaceProps('card', false), { 'data-fluid-tier': 'card' });
    assert.deepEqual(getFluidSurfaceProps('card', true), { 'data-fluid-motion': 'off' });

    const controller = new FluidMotionController();
    assert.equal(controller.isRunning(), false);
    assert.equal(controller.getActiveCount(), 0);
    assert.equal(classifyFluidSurface(null), null);

    const makeEl = (tagName: string, attrs: Record<string, string> = {}, extra: Record<string, unknown> = {}) =>
      ({
        tagName,
        id: '',
        isContentEditable: false,
        disabled: false,
        classList: { contains: () => false },
        getAttribute: (k: string) => attrs[k] ?? null,
        ...extra,
      }) as unknown as HTMLElement;

    assert.equal(isElementExcludedFromFluidMotion(makeEl('INPUT')), true);
    assert.equal(isElementExcludedFromFluidMotion(makeEl('CANVAS')), true);
    assert.equal(isElementExcludedFromFluidMotion(makeEl('DIV', { 'data-fluid-motion': 'off' })), true);
    assert.equal(isElementExcludedFromFluidMotion(makeEl('DIV', { 'data-fluid-drag': 'true' })), true);
    assert.equal(isElementExcludedFromFluidMotion(makeEl('BUTTON', {}, { disabled: true })), true);
    assert.equal(isElementExcludedFromFluidMotion(makeEl('BUTTON', { 'aria-disabled': 'true' })), true);
    assert.equal(isElementExcludedFromFluidMotion(makeEl('BUTTON')), false);
  });

  it('6. Wires Stage 1 tokens and bootstrap initialization cleanly in index.css and main.tsx', () => {
    const indexCss = fs.readFileSync(path.resolve(__dirname, '../src/index.css'), 'utf-8');
    const mainTsx = fs.readFileSync(path.resolve(__dirname, '../src/main.tsx'), 'utf-8');

    assert.ok(indexCss.includes('--fm-duration-in: 160ms;'));
    assert.ok(indexCss.includes('--fm-ease-settle: cubic-bezier(0.16, 1, 0.3, 1);'));
    assert.ok(indexCss.includes('.fluid-surface-motion'));
    assert.ok(indexCss.includes('translate: var(--fm-tx, 0px) var(--fm-ty, 0px);'));
    assert.ok(indexCss.includes('html.reduced-motion [data-fluid-tier]'));
    assert.ok(mainTsx.includes("import { initFluidMotionEngine } from './utils/fluidMotionEngine.ts'"));
    assert.ok(mainTsx.includes('initFluidMotionEngine();'));
  });
});
