import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computePulseMaxRadiusPx,
  resolvePulseGeometry,
  isFluidHighContrastMode,
  FluidMotionController,
} from '../src/utils/fluidMotionEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function createMockElement(opts: {
  tagName?: string;
  rect?: Partial<DOMRect>;
  borderRadius?: string;
  tier?: string;
  disabled?: boolean;
  attrs?: Record<string, string>;
} = {}) {
  const attrs = new Map<string, string>(Object.entries(opts.attrs ?? {}));
  if (opts.tier) attrs.set('data-fluid-tier', opts.tier);
  const styleMap = new Map<string, string>();
  const children: any[] = [];
  let parent: any = null;
  const rect: DOMRect = {
    left: 100,
    top: 200,
    width: 160,
    height: 44,
    right: 260,
    bottom: 244,
    x: 100,
    y: 200,
    toJSON: () => ({}),
    ...(opts.rect ?? {}),
  };

  const el: any = {
    tagName: opts.tagName ?? 'BUTTON',
    id: '',
    className: '',
    isConnected: true,
    disabled: Boolean(opts.disabled),
    children,
    style: {
      borderRadius: opts.borderRadius ?? '9999px',
      opacity: '',
      width: '',
      height: '',
      left: '',
      top: '',
      transform: '',
      setProperty: (k: string, v: string) => styleMap.set(k, v),
      getPropertyValue: (k: string) => styleMap.get(k) ?? '',
      removeProperty: (k: string) => styleMap.delete(k),
    },
    setAttribute: (k: string, v: string) => attrs.set(k, v),
    getAttribute: (k: string) => attrs.get(k) ?? null,
    removeAttribute: (k: string) => attrs.delete(k),
    hasAttribute: (k: string) => attrs.has(k),
    getBoundingClientRect: () => rect,
    matches: (sel: string) => sel.includes('button') && (opts.tagName ?? 'BUTTON') === 'BUTTON',
    closest: () => null,
    appendChild: (child: any) => {
      child._parent = el;
      children.push(child);
      return child;
    },
    remove: () => {
      el.isConnected = false;
      if (parent && Array.isArray(parent.children)) {
        const idx = parent.children.indexOf(el);
        if (idx >= 0) parent.children.splice(idx, 1);
      }
      if (el._parent && Array.isArray(el._parent.children)) {
        const idx = el._parent.children.indexOf(el);
        if (idx >= 0) el._parent.children.splice(idx, 1);
      }
    },
    classList: {
      _set: new Set<string>(),
      add: (...c: string[]) => c.forEach((x) => el.classList._set.add(x)),
      contains: (c: string) => el.classList._set.has(c),
    },
  };
  return el;
}

describe('Stage 6 — Expanding Light Pulse Click Feedback', () => {
  it('1. computePulseMaxRadiusPx guarantees corner-to-corner coverage from any click origin', () => {
    const centeredSquare = computePulseMaxRadiusPx(40, 40, 50, 50);
    assert.ok(
      centeredSquare >= Math.hypot(20, 20),
      'Square center click radius must reach corners'
    );

    const pillLeftEdge = computePulseMaxRadiusPx(220, 44, 5, 50);
    const pillCenter = computePulseMaxRadiusPx(220, 44, 50, 50);
    assert.ok(
      pillLeftEdge > pillCenter,
      'Off-center click near left edge must expand farther to reach the opposite corner'
    );
    assert.ok(
      pillLeftEdge >= Math.hypot(209, 22),
      'Expanded radius must cover diagonal from 5% origin to opposite edge'
    );

    const degenerate = computePulseMaxRadiusPx(0, -10, -20, 500);
    assert.ok(Number.isFinite(degenerate) && degenerate >= 18);
  });

  it('2. resolvePulseGeometry preserves exact border radius, coords and keyboard center fallback', () => {
    const prevGCS = (globalThis as any).getComputedStyle;
    (globalThis as any).getComputedStyle = () => ({
      borderTopLeftRadius: '24px',
      borderTopRightRadius: '24px',
      borderBottomRightRadius: '8px',
      borderBottomLeftRadius: '8px',
    });
    try {
      const btn = createMockElement({
        rect: { left: 40, top: 80, width: 200, height: 60 },
        tier: 'card',
      });

      const pointerGeo = resolvePulseGeometry(btn, 60, 95);
      assert.equal(pointerGeo.originXPct, 10);
      assert.equal(pointerGeo.originYPct, 25);
      assert.equal(pointerGeo.borderRadius, '24px 24px 8px 8px');
      assert.equal(pointerGeo.tier, 'card');
      assert.equal(pointerGeo.diameterPx, pointerGeo.radiusPx * 2);

      const keyboardGeo = resolvePulseGeometry(btn);
      assert.equal(keyboardGeo.originXPct, 50);
      assert.equal(keyboardGeo.originYPct, 50);
    } finally {
      (globalThis as any).getComputedStyle = prevGCS;
    }
  });

  it('3. FluidMotionController spawns single non-blocking portal wave, supersedes rapid clicks, and cleans up cleanly', () => {
    const prevDoc = (globalThis as any).document;
    const prevWin = (globalThis as any).window;
    const prevPerf = (globalThis as any).performance;
    const prevGCS = (globalThis as any).getComputedStyle;

    let fakeNow = 1000;
    const body = createMockElement({ tagName: 'BODY' });
    const html = createMockElement({ tagName: 'HTML' });

    (globalThis as any).document = {
      documentElement: html,
      body,
      getElementById: (id: string) => body.children.find((c: any) => c.id === id) ?? null,
      createElement: (tag: string) => createMockElement({ tagName: tag.toUpperCase() }),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    (globalThis as any).window = {
      innerWidth: 1440,
      innerHeight: 900,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    (globalThis as any).performance = { now: () => fakeNow };
    (globalThis as any).getComputedStyle = () => ({
      borderTopLeftRadius: '9999px',
      borderTopRightRadius: '9999px',
      borderBottomRightRadius: '9999px',
      borderBottomLeftRadius: '9999px',
    });

    const controller = new FluidMotionController();
    try {
      const btn = createMockElement({ rect: { left: 100, top: 100, width: 140, height: 42 } });

      controller.triggerPulse(btn, 135, 121);
      assert.equal(controller.getActivePulseCount(), 1);
      const layer = body.children.find((c: any) => c.id === 'fm-pulse-layer');
      assert.ok(layer, 'Controller must mount external #fm-pulse-layer on document.body');
      assert.equal(layer.getAttribute('aria-hidden'), 'true');
      assert.equal(btn.children.length, 0, 'Pulse must NEVER mutate target React button children');
      assert.equal(layer.children.length, 1);
      assert.equal(layer.children[0].style.borderRadius, '9999px 9999px 9999px 9999px');
      assert.equal(layer.children[0].children[0].className, 'fm-pulse-orb');
      assert.equal(layer.children[0].children[1].className, 'fm-pulse-rim');

      // Cooldown blocks sub-frame double firing
      fakeNow += 20;
      controller.triggerPulse(btn, 140, 121);
      assert.equal(layer.children.length, 1);

      // Re-click after cooldown supersedes existing pulse cleanly (still max 1 per element)
      fakeNow += 120;
      controller.triggerPulse(btn, 180, 121);
      assert.equal(controller.getActivePulseCount(), 1);
      assert.equal(layer.children.length, 1, 'Re-clicking same element must supersede without stacking');

      // High Contrast & Deleted Motion completely suppress pulse emission
      html.classList.add('theme-high-contrast');
      assert.equal(isFluidHighContrastMode(html), true);
      fakeNow += 200;
      const otherBtn = createMockElement({ rect: { left: 300, top: 100, width: 120, height: 40 } });
      controller.triggerPulse(otherBtn, 320, 120);
      assert.equal(controller.getActivePulseCount(), 1, 'High contrast mode must block decorative pulses');

      controller.destroy();
    } finally {
      (controller as any).clearAllPulses?.();
      (globalThis as any).document = prevDoc;
      (globalThis as any).window = prevWin;
      (globalThis as any).performance = prevPerf;
      (globalThis as any).getComputedStyle = prevGCS;
    }
  });

  it('4. index.css defines non-blocking GPU pulse layer, light mode glass reflection and motion/contrast disables', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf-8');
    assert.ok(css.includes('.fm-pulse-layer'), 'Portal pulse layer CSS must exist');
    assert.ok(css.includes('--fm-duration-pulse: 580ms;'), 'Pulse duration token must stay tuned and synchronized');
    assert.ok(css.includes('--fm-ease-pulse:'), 'Dedicated gentle pulse easing curve must be defined');
    assert.ok(css.includes('pointer-events: none;'), 'Pulse overlay must never intercept input events');
    assert.ok(css.includes('@keyframes fmLightPulseExpand'), 'Expanding radial wave keyframe must exist');
    assert.ok(css.includes('@keyframes fmLightRimFade'), 'Expanding rim fade keyframe must exist');
    assert.ok(
      css.includes('.theme-light:not(.theme-high-contrast) .fm-pulse-orb'),
      'Light mode pulse must provide dedicated indigo-white specular tuning'
    );
    assert.ok(
      /html\.theme-high-contrast \.fm-pulse-layer[\s\S]*display:\s*none\s*!important/.test(css),
      'High Contrast and Reduced/Deleted motion modes must hide pulse layer cleanly'
    );
  });
});
