import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computePressDisplacement,
  stepFluidVectorState,
  FLUID_MOTION_TOKENS,
  type FluidSurfaceState,
} from '../src/utils/fluidMotionEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function walkTsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsxFiles(full));
    } else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

describe('Stage 5 — Global Button and Control Redesign', () => {
  it('1. computePressDisplacement produces bounded directional micro-yield without negative zero or upward lift', () => {
    const center = computePressDisplacement({ gxPct: 50, gyPct: 50, tier: 'control' });
    assert.equal(center.x, 0);
    assert.ok(center.y > 0 && center.y <= 1.5, 'Centered press must settle slightly downward within <= 1.5px');
    assert.equal(Object.is(center.x, -0), false);
    assert.equal(Object.is(center.y, -0), false);

    const leftTap = computePressDisplacement({ gxPct: 5, gyPct: 50, tier: 'control' });
    const rightTap = computePressDisplacement({ gxPct: 95, gyPct: 50, tier: 'control' });
    assert.ok(leftTap.x < 0, 'Tapping left edge leans control slightly left');
    assert.ok(rightTap.x > 0, 'Tapping right edge leans control slightly right');

    const extremeCorner = computePressDisplacement({ gxPct: 200, gyPct: 200, tier: 'control' });
    assert.ok(
      Math.hypot(extremeCorner.x, extremeCorner.y) <= FLUID_MOTION_TOKENS.tiers.control.pressDipPx + 0.001,
      'Extreme press coordinates must remain strictly clamped within pressDipPx'
    );

    const cardTap = computePressDisplacement({ gxPct: 100, gyPct: 100, tier: 'card' });
    assert.ok(
      Math.hypot(cardTap.x, cardTap.y) <= FLUID_MOTION_TOKENS.tiers.card.pressDipPx + 0.001,
      'Card tier press displacement respects card pressDipPx limit'
    );
  });

  it('2. stepFluidVectorState holds tactile press offset while held and smoothly releases to neutral', () => {
    const state: FluidSurfaceState = {
      currentX: 0,
      currentY: 0,
      targetX: 0.9,
      targetY: 0.6,
      gxPct: 80,
      gyPct: 60,
      glow: 0.4,
      targetGlow: 1,
      active: true,
      pressed: true,
      tier: 'control',
    };

    for (let i = 0; i < 6; i++) {
      stepFluidVectorState(state, 16.67);
    }
    assert.ok(state.currentX > 0.7 && state.currentY > 0.45, 'Held press reaches directional micro-offset rapidly');
    assert.equal(state.targetX, 0.9, 'Held press maintains target without decaying while button is pressed');

    state.pressed = false;
    state.active = false;
    let released = false;
    for (let i = 0; i < 80; i++) {
      const res = stepFluidVectorState(state, 16.67);
      if (res.removeState) {
        released = true;
        break;
      }
    }
    assert.equal(released, true, 'Released control smoothly returns to neutral (0, 0) and halts rAF');
  });

  it('3. fluidMotionEngine covers switches, checkboxes, radios, tabs, accordions and capsule controls', () => {
    const engineSource = fs.readFileSync(path.join(ROOT, 'src/utils/fluidMotionEngine.ts'), 'utf-8');
    for (const selector of [
      '[role="switch"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="tab"]',
      '[role="menuitem"]',
      '[role="option"]',
      'summary',
      'label:has(input[type="checkbox"])',
      '.settings-capsule-btn',
      '.settings-capsule-pill',
    ]) {
      assert.ok(engineSource.includes(selector), `CONTROL_SELECTOR must cover ${selector}`);
    }
  });

  it('4. index.css replaces blurry active scale(0.985) squash with crisp press luminance while preserving High Contrast & grounded states', () => {
    const rawCss = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf-8');
    const cssWithoutComments = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal(cssWithoutComments.includes('scale(0.985)'), false, 'Old scale(0.985) press squash must be removed');
    assert.equal(
      /\.settings-capsule-(btn|pill):active\s*\{[^}]*scale\(0\.98\)/.test(cssWithoutComments),
      false,
      'Capsule press rules must not apply blurry scale(0.98)'
    );
    assert.ok(cssWithoutComments.includes('--tw-scale-x: 1;'), 'Tailwind active:scale utilities must be neutralized smoothly');
    assert.ok(cssWithoutComments.includes('[data-fluid-pressed="true"]'), 'Control press luminance & specular rim styling must exist');
    assert.ok(cssWithoutComments.includes('filter: brightness(1.055);'), 'Dark glass control press must apply crisp luminance boost');
    assert.ok(cssWithoutComments.includes('filter: brightness(0.972);'), 'Light glass control press must apply subtle tactile contact filter');
    assert.ok(
      /html\.theme-high-contrast \[data-fluid-pressed="true"\]/.test(cssWithoutComments) &&
        cssWithoutComments.includes('filter: none !important;'),
      'High contrast mode must disable luminance filters during press to preserve WCAG AAA clarity'
    );
    assert.ok(cssWithoutComments.includes('.liquid-glass-grounded:hover'), 'Grounded hover contract must remain intact');
  });

  it('5. All components eliminate hover:-translate-y lift classes and button Framer y:-1 jumps without breaking contracts', () => {
    const componentFiles = walkTsxFiles(path.join(ROOT, 'src/components'));
    const liftMatches: string[] = [];
    for (const file of componentFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      if (/hover:-?translate-y-/.test(content) || /hover:translate-y-\[-/.test(content)) {
        // Group-hover inner icon cues like trash lid open are intentionally animated icons, not button/card container lifts.
        const lines = content.split(/\r?\n/);
        lines.forEach((line, idx) => {
          if (
            /(?<![-/])hover:-translate-y-/.test(line) ||
            /hover:translate-y-\[-/.test(line)
          ) {
            liftMatches.push(`${path.relative(ROOT, file)}:${idx + 1}: ${line.trim()}`);
          }
        });
      }
    }
    assert.deepEqual(
      liftMatches,
      [],
      `Expected zero container/button hover upward-lift classes across src/components, found:\n${liftMatches.join('\n')}`
    );

    const chatView = fs.readFileSync(path.join(ROOT, 'src/components/chat/ChatView.tsx'), 'utf-8');
    assert.equal(chatView.includes('whileHover={{ scale: 1.06, y: -1 }}'), false);
    assert.equal(chatView.includes('whileHover={{ scale: 1.03, y: -1 }}'), false);
    assert.ok(
      chatView.includes('whileHover={isStampedUp ? undefined : { scale: 1.12 }}'),
      'Thumb feedback stamp hover contract in ChatView must remain preserved'
    );

    const capsuleNav = fs.readFileSync(path.join(ROOT, 'src/components/common/FloatingCapsuleNav.tsx'), 'utf-8');
    assert.equal(capsuleNav.includes('whileTap={!limitMenuMotion ? { scale: 0.98 } : undefined}'), false);
    assert.ok(capsuleNav.includes('data-active={isActive}'), 'Capsule nav active state attribute must remain preserved');
  });
});
