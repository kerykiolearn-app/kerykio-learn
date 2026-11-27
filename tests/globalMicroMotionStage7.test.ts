import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyFluidSurface,
  computeCoordinatedChildMultiplier,
  computeSpecularRimOffset,
  FluidMotionController,
  stepFluidVectorState,
  type FluidSurfaceState,
} from '../src/utils/fluidMotionEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

describe('Stage 7 — Global Micro-Motion & Living Interface', () => {
  it('1. computeSpecularRimOffset maps interaction point to bounded signed length vectors without negative zero', () => {
    const center = computeSpecularRimOffset(50, 50);
    assert.equal(center.lx, 0);
    assert.equal(center.ly, 0);
    assert.equal(Object.is(center.lx, -0), false);
    assert.equal(Object.is(center.ly, -0), false);

    const topLeft = computeSpecularRimOffset(0, 0);
    assert.equal(topLeft.lx, -4.5);
    assert.equal(topLeft.ly, -4.5);

    const bottomRight = computeSpecularRimOffset(100, 100);
    assert.equal(bottomRight.lx, 4.5);
    assert.equal(bottomRight.ly, 4.5);

    const clamped = computeSpecularRimOffset(-200, 400, 3);
    assert.equal(clamped.lx, -3);
    assert.equal(clamped.ly, 3);
  });

  it('2. FluidMotionController writes --fm-lx/--fm-ly rim vectors during active state and cleans up on destroy', () => {
    const prevDoc = (globalThis as any).document;
    const prevWin = (globalThis as any).window;
    const styleMap = new Map<string, string>();
    const attrs = new Map<string, string>();
    const listeners = new Map<string, Function>();

    const btn: any = {
      tagName: 'BUTTON',
      id: '',
      isConnected: true,
      disabled: false,
      style: {
        setProperty: (k: string, v: string) => styleMap.set(k, v),
        getPropertyValue: (k: string) => styleMap.get(k) ?? '',
        removeProperty: (k: string) => styleMap.delete(k),
      },
      classList: { contains: () => false },
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
      matches: (sel: string) => sel.includes('button'),
      closest: (sel: string) => (sel.includes('button') ? btn : null),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 50 }),
    };

    const html: any = { classList: { contains: () => false } };
    const createdNode = (): any => ({
      id: '',
      className: '',
      isConnected: true,
      style: { setProperty: () => {}, opacity: '' },
      setAttribute: () => {},
      appendChild: () => {},
      remove: () => {},
    });
    (globalThis as any).document = {
      documentElement: html,
      body: { children: [], appendChild: () => {} },
      getElementById: () => null,
      createElement: () => createdNode(),
      addEventListener: (evt: string, fn: Function) => listeners.set(evt, fn),
      removeEventListener: (evt: string) => listeners.delete(evt),
    };
    (globalThis as any).window = {
      innerWidth: 1440,
      innerHeight: 900,
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    const controller = new FluidMotionController();
    controller.init();
    try {
      const pointerDown = listeners.get('pointerdown');
      assert.ok(pointerDown, 'pointerdown listener must be attached');
      pointerDown({
        pointerType: 'mouse',
        clientX: 180,
        clientY: 25,
        target: btn,
      });

      assert.equal(styleMap.get('--fm-gx'), '90%');
      assert.equal(styleMap.get('--fm-gy'), '50%');
      assert.equal(styleMap.get('--fm-lx'), '3.6px');
      assert.equal(styleMap.get('--fm-ly'), '0px');
      assert.equal(styleMap.get('--fm-icon-lx'), '3.6px');
      assert.equal(styleMap.get('--fm-icon-ly'), '0px');
      assert.equal(attrs.get('data-fluid-active'), 'true');

      controller.destroy();
      assert.equal(styleMap.has('--fm-lx'), false, '--fm-lx must be removed cleanly on destroy');
      assert.equal(styleMap.has('--fm-ly'), false, '--fm-ly must be removed cleanly on destroy');
      assert.equal(styleMap.has('--fm-icon-lx'), false, '--fm-icon-lx must be removed cleanly on destroy');
      assert.equal(styleMap.has('--fm-icon-ly'), false, '--fm-icon-ly must be removed cleanly on destroy');
    } finally {
      (globalThis as any).document = prevDoc;
      (globalThis as any).window = prevWin;
    }
  });

  it('3. index.css wires non-inheriting --fm-lx/--fm-ly, live glass sheen, switch spring, coordinated icon parallax and crisp fmFadeIn', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf-8');

    assert.ok(
      /@property --fm-lx[\s\S]*inherits:\s*false;/.test(css) &&
        /@property --fm-ly[\s\S]*inherits:\s*false;/.test(css),
      '@property --fm-lx and --fm-ly must disable inheritance to isolate child elements'
    );
    assert.ok(css.includes('--fm-ease-spring:'), 'Switch/state spring curve token must be declared');
    assert.ok(
      css.includes('html:not(.theme-high-contrast) [data-fluid-active="true"]'),
      'Active grazing specular rim highlight must preserve High Contrast mode'
    );
    assert.ok(
      css.includes(':not([class*="bg-gradient-"]):not(.liquid-water-glass):not(.timeline-event-capsule):not(.liquid-glass-error)'),
      'Live surface sheen must never clobber explicit gradient buttons or status banners'
    );
    assert.ok(
      css.includes('> svg:not(.animate-spin):not(.animate-pulse):not([class*="translate-"]):not([data-fluid-icon="off"])'),
      'Coordinated icon parallax must skip spinners, pulsing indicators and custom icon translators'
    );
    assert.ok(css.includes('.settings-switch-track::after'), 'Toggle switch thumb spring timing must exist');
    assert.ok(css.includes('@keyframes fmFadeIn'), 'Sharp GPU fadeIn keyframe must exist');
    assert.ok(css.includes('html.reduced-motion .animate-fadeIn'), 'Reduced motion must disable animate-fadeIn');
    assert.ok(css.includes('html.deleted-motion .animate-fadeIn'), 'Deleted motion must disable animate-fadeIn');
  });

  it('4. stepFluidVectorState maintains buoyant rest anchor while hovered and settles to exact zero on exit', () => {
    const hoveredState: FluidSurfaceState = {
      tier: 'control',
      inputMode: 'desktop',
      currentX: 0,
      currentY: 0,
      targetX: 2.2,
      targetY: -1.4,
      restX: 0.9,
      restY: -0.6,
      glow: 0,
      targetGlow: 1,
      active: true,
      pressed: false,
      lastGxPct: 70,
      lastGyPct: 30,
      dirty: true,
    };

    let activeStep = { settled: false, removeState: false as boolean | undefined };
    for (let i = 0; i < 90; i += 1) {
      activeStep = stepFluidVectorState(hoveredState, 16.6667);
      if (activeStep.settled) break;
    }
    assert.equal(activeStep.settled, true);
    assert.equal(activeStep.removeState, false);
    assert.equal(hoveredState.currentX, 0.9, 'Hovered element must hold buoyant restX anchor while cursor rests inside');
    assert.equal(hoveredState.currentY, -0.6, 'Hovered element must hold buoyant restY anchor while cursor rests inside');
    assert.equal(hoveredState.glow, 1);

    hoveredState.active = false;
    hoveredState.restX = 0;
    hoveredState.restY = 0;
    let exitStep = { settled: false, removeState: false as boolean | undefined };
    for (let i = 0; i < 120; i += 1) {
      exitStep = stepFluidVectorState(hoveredState, 16.6667);
      if (exitStep.settled && exitStep.removeState) break;
    }
    assert.equal(exitStep.settled, true);
    assert.equal(exitStep.removeState, true);
    assert.equal(hoveredState.currentX, 0);
    assert.equal(hoveredState.currentY, 0);
    assert.equal(hoveredState.glow, 0);
  });

  it('5. computeCoordinatedChildMultiplier and classifyFluidSurface support expanded section containers and transcript bubbles', () => {
    assert.equal(computeCoordinatedChildMultiplier(false), 1);
    assert.equal(computeCoordinatedChildMultiplier(true, 'card'), 0.55);
    assert.equal(computeCoordinatedChildMultiplier(true, 'section'), 0.8);

    const prevWin = (globalThis as any).window;
    (globalThis as any).window = { innerWidth: 1440, innerHeight: 900 };
    try {
      const makeEl = (opts: {
        tagName?: string;
        attrs?: Record<string, string>;
        classes?: string[];
        closestFn?: (sel: string) => any;
        matchesFn?: (sel: string) => boolean;
        containsFn?: (other: any) => boolean;
        parentElement?: any;
      }) => ({
        tagName: opts.tagName ?? 'DIV',
        style: {},
        parentElement: opts.parentElement ?? null,
        classList: { contains: (c: string) => (opts.classes ?? []).includes(c) },
        getAttribute: (k: string) => opts.attrs?.[k] ?? null,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 120 }),
        closest: opts.closestFn ?? (() => null),
        matches: opts.matchesFn ?? (() => false),
        contains: opts.containsFn ?? ((_other: any) => false),
      });

      const section: any = makeEl({
        attrs: { 'data-fluid-tier': 'section' },
        matchesFn: (sel) => sel.includes('[data-fluid-tier="section"]'),
      });
      const bubble: any = makeEl({
        classes: ['chat-bubble-assistant'],
        parentElement: section,
        closestFn: (sel) => {
          if (sel.includes('[data-fluid-tier]')) return section;
          if (sel.includes('.chat-bubble-assistant')) return bubble;
          return null;
        },
      });
      section.closest = (sel: string) => (sel.includes('section') ? section : null);
      section.contains = (other: any) => other === section || other === bubble;

      const match = classifyFluidSurface(bubble);
      assert.ok(match, 'Bubble inside expanded section must be classified directly');
      assert.equal(match?.surface, bubble);
      assert.equal(match?.tier, 'card');
      assert.equal(match?.parentCard, section);
    } finally {
      (globalThis as any).window = prevWin;
    }
  });

  it('6. index.css and TutorHistoryView cover unselected buttons, tabs, chat bubbles and liquid-water-glass without scale jank', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf-8');
    const historySrc = fs.readFileSync(
      path.join(ROOT, 'src/components/tutor/TutorHistoryView.tsx'),
      'utf-8'
    );

    assert.ok(css.includes('.chat-bubble-user,') && css.includes('.chat-bubble-assistant,'), 'Stage 7 sheen must cover chat transcript bubbles');
    assert.ok(
      css.includes('button,') && css.includes('[role="button"],') && css.includes('[role="tab"],'),
      'Stage 7 sheen must cover unselected buttons, role=button and role=tab elements'
    );
    assert.ok(
      css.includes('html:not(.theme-high-contrast) .liquid-water-glass[data-fluid-active="true"]') &&
        css.includes('html.theme-light:not(.theme-high-contrast) .liquid-water-glass[data-fluid-active="true"]'),
      'Layered radial + linear gradient sheen must cover .liquid-water-glass in both Dark and Light modes'
    );
    assert.equal(
      historySrc.includes('hover:scale-[1.01]'),
      false,
      'TutorHistoryView header capsule must not use hover:scale-[1.01] over Fluid Motion'
    );
  });
});
