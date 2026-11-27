import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FluidMotionController,
  initFluidMotionEngine,
  destroyFluidMotionEngine,
  shouldSuspendFluidMotion,
} from '../src/utils/fluidMotionEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function createHarness(options: { initialClasses?: string[]; reducedMedia?: boolean } = {}) {
  const htmlClasses = new Set<string>(options.initialClasses ?? []);
  const docAddCalls = new Map<string, number>();
  const docRemoveCalls = new Map<string, number>();
  const docListeners = new Map<string, Function>();
  const winAddCalls = new Map<string, number>();
  const winRemoveCalls = new Map<string, number>();
  const winListeners = new Map<string, Function>();
  const mediaListeners = new Set<Function>();
  let observerCallback: (() => void) | null = null;
  let observerObserved = false;
  let observerDisconnected = false;
  let rafCount = 0;
  let cancelCount = 0;
  let nextRafId = 1;
  let visState: DocumentVisibilityState = 'visible';
  let pulseLayerRemoved = false;

  const docObj: any = {
    get visibilityState() {
      return visState;
    },
    documentElement: {
      classList: { contains: (c: string) => htmlClasses.has(c) },
    },
    body: {
      children: [] as any[],
      appendChild: (node: any) => {
        docObj.body.children.push(node);
      },
    },
    getElementById: (id: string) =>
      id === 'fm-pulse-layer' ? docObj.body.children.find((n: any) => n.id === id) ?? null : null,
    createElement: () => {
      const node: any = {
        id: '',
        className: '',
        isConnected: true,
        style: { setProperty: () => {}, opacity: '' },
        setAttribute: () => {},
        appendChild: () => {},
        remove: () => {
          if (node.id === 'fm-pulse-layer') {
            pulseLayerRemoved = true;
            docObj.body.children = docObj.body.children.filter((n: any) => n !== node);
          }
        },
      };
      return node;
    },
    addEventListener: (evt: string, fn: Function) => {
      docListeners.set(evt, fn);
      docAddCalls.set(evt, (docAddCalls.get(evt) ?? 0) + 1);
    },
    removeEventListener: (evt: string, fn: Function) => {
      docRemoveCalls.set(evt, (docRemoveCalls.get(evt) ?? 0) + 1);
      if (docListeners.get(evt) === fn) docListeners.delete(evt);
    },
  };

  let reducedMatches = Boolean(options.reducedMedia);
  const mediaQuery: any = {
    get matches() {
      return reducedMatches;
    },
    addEventListener: (_evt: string, fn: Function) => mediaListeners.add(fn),
    removeEventListener: (_evt: string, fn: Function) => mediaListeners.delete(fn),
  };

  const winObj: any = {
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    matchMedia: () => mediaQuery,
    addEventListener: (evt: string, fn: Function) => {
      winListeners.set(evt, fn);
      winAddCalls.set(evt, (winAddCalls.get(evt) ?? 0) + 1);
    },
    removeEventListener: (evt: string, fn: Function) => {
      winRemoveCalls.set(evt, (winRemoveCalls.get(evt) ?? 0) + 1);
      if (winListeners.get(evt) === fn) winListeners.delete(evt);
    },
  };

  class MockMutationObserver {
    constructor(cb: () => void) {
      observerCallback = cb;
    }
    observe() {
      observerObserved = true;
    }
    disconnect() {
      observerDisconnected = true;
    }
  }

  const makeButton = (id = 'btn') => {
    const styles = new Map<string, string>();
    const attrs = new Map<string, string>();
    let connected = true;
    const btn: any = {
      tagName: 'BUTTON',
      id,
      className: 'rounded-full liquid-glass-button',
      disabled: false,
      get isConnected() {
        return connected;
      },
      setConnected(v: boolean) {
        connected = v;
      },
      style: {
        setProperty: (k: string, v: string) => styles.set(k, v),
        getPropertyValue: (k: string) => styles.get(k) ?? '',
        removeProperty: (k: string) => styles.delete(k),
      },
      classList: { contains: () => false },
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
      matches: (sel: string) => sel.includes('button'),
      closest: (sel: string) => (sel.includes('button') ? btn : null),
      getBoundingClientRect: () => ({ left: 20, top: 20, width: 180, height: 44 }),
      _styles: styles,
      _attrs: attrs,
    };
    return btn;
  };

  const install = () => {
    (globalThis as any).document = docObj;
    (globalThis as any).window = winObj;
    (globalThis as any).MutationObserver = MockMutationObserver;
    (globalThis as any).requestAnimationFrame = () => {
      rafCount += 1;
      return nextRafId++;
    };
    (globalThis as any).cancelAnimationFrame = () => {
      cancelCount += 1;
    };
  };

  return {
    htmlClasses,
    docAddCalls,
    docRemoveCalls,
    winAddCalls,
    winRemoveCalls,
    docListeners,
    mediaListeners,
    setReducedMatches: (v: boolean) => {
      reducedMatches = v;
    },
    setVisibilityState: (v: DocumentVisibilityState) => {
      visState = v;
    },
    triggerObserver: () => observerCallback?.(),
    getStats: () => ({
      rafCount,
      cancelCount,
      observerObserved,
      observerDisconnected,
      mediaListenerCount: mediaListeners.size,
      pulseLayerRemoved,
    }),
    makeButton,
    install,
  };
}

describe('Stage 11 — Accessibility, Performance & Listener Cleanup', () => {
  it('1. Suspends DOM writes and rAF completely in reduced-motion, deleted-motion, theme-high-contrast and prefers-reduced-motion', () => {
    const prevDoc = (globalThis as any).document;
    const prevWin = (globalThis as any).window;
    const prevMo = (globalThis as any).MutationObserver;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancel = (globalThis as any).cancelAnimationFrame;

    for (const cfg of [
      { initialClasses: ['reduced-motion'] },
      { initialClasses: ['deleted-motion'] },
      { initialClasses: ['theme-high-contrast'] },
      { reducedMedia: true },
    ]) {
      const h = createHarness(cfg);
      h.install();
      const controller = new FluidMotionController();
      controller.init();
      try {
        assert.equal(shouldSuspendFluidMotion(), true);
        const btn = h.makeButton();
        const move = h.docListeners.get('pointermove')!;
        const down = h.docListeners.get('pointerdown')!;
        const keydown = h.docListeners.get('keydown')!;

        move({ pointerType: 'mouse', pointerId: 1, clientX: 50, clientY: 30, target: btn });
        move({ pointerType: 'mouse', pointerId: 1, clientX: 120, clientY: 40, target: btn });
        down({ pointerType: 'mouse', clientX: 120, clientY: 40, target: btn });
        keydown({ key: 'Enter', repeat: false, target: btn });
        controller.triggerPulse(btn, 120, 40);

        assert.equal(btn._styles.size, 0, 'Suspended engine must not mutate element inline CSS variables');
        assert.equal(btn._attrs.has('data-fluid-active'), false);
        assert.equal(controller.getActiveCount(), 0);
        assert.equal(controller.getActivePulseCount(), 0);
        assert.equal(h.getStats().rafCount, 0, 'Suspended engine must schedule zero rAF frames');
      } finally {
        controller.destroy();
      }
    }

    (globalThis as any).document = prevDoc;
    (globalThis as any).window = prevWin;
    (globalThis as any).MutationObserver = prevMo;
    (globalThis as any).requestAnimationFrame = prevRaf;
    (globalThis as any).cancelAnimationFrame = prevCancel;
  });

  it('2. Reactively clears active hover, press, glow variables, rAF and pulses on preference mutation, matchMedia change and hidden tab', () => {
    const prevDoc = (globalThis as any).document;
    const prevWin = (globalThis as any).window;
    const prevMo = (globalThis as any).MutationObserver;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancel = (globalThis as any).cancelAnimationFrame;

    const h = createHarness();
    h.install();
    const controller = new FluidMotionController();
    controller.init();

    try {
      const down = h.docListeners.get('pointerdown')!;
      const activateAndVerify = (id: string) => {
        const target = h.makeButton(id);
        down({ pointerType: 'mouse', clientX: 140, clientY: 35, target });
        assert.equal(target._attrs.get('data-fluid-active'), 'true');
        assert.ok(target._styles.get('--fm-lx'));
        assert.ok(target._styles.get('--fm-icon-lx'));
        assert.equal(controller.getActiveCount(), 1);
        assert.equal(controller.getActivePulseCount(), 1);
        return target;
      };

      // (a) Live class toggle: theme-high-contrast via MutationObserver
      const btnA = activateAndVerify('active-a');
      h.htmlClasses.add('theme-high-contrast');
      h.triggerObserver();
      assert.equal(btnA._attrs.has('data-fluid-active'), false);
      assert.equal(btnA._styles.has('--fm-lx'), false);
      assert.equal(btnA._styles.has('--fm-icon-lx'), false);
      assert.equal(controller.getActiveCount(), 0);
      assert.equal(controller.getActivePulseCount(), 0);
      assert.ok(h.getStats().cancelCount >= 1);

      // (b) matchMedia prefers-reduced-motion live change
      h.htmlClasses.delete('theme-high-contrast');
      const btnB = activateAndVerify('active-b');
      h.setReducedMatches(true);
      for (const fn of h.mediaListeners) {
        fn({ matches: true });
      }
      assert.equal(btnB._attrs.has('data-fluid-active'), false);
      assert.equal(controller.getActiveCount(), 0);
      assert.equal(controller.getActivePulseCount(), 0);

      // (c) Tab hidden (visibilitychange)
      h.setReducedMatches(false);
      const btnC = activateAndVerify('active-c');
      h.setVisibilityState('hidden');
      h.docListeners.get('visibilitychange')!();
      assert.equal(btnC._attrs.has('data-fluid-active'), false);
      assert.equal(controller.getActiveCount(), 0);
      assert.equal(controller.getActivePulseCount(), 0);
    } finally {
      controller.destroy();
      (globalThis as any).document = prevDoc;
      (globalThis as any).window = prevWin;
      (globalThis as any).MutationObserver = prevMo;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancel;
    }
  });

  it('3. Guarantees 1:1 listener/observer cleanup on destroy() and enforces MAX_TRACKED_SURFACES bound', () => {
    const prevDoc = (globalThis as any).document;
    const prevWin = (globalThis as any).window;
    const prevMo = (globalThis as any).MutationObserver;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancel = (globalThis as any).cancelAnimationFrame;

    const h = createHarness();
    h.install();
    const controller = new FluidMotionController();
    controller.init();

    try {
      const move = h.docListeners.get('pointermove')!;
      // Feed 40 distinct buttons (> MAX_TRACKED_SURFACES = 32), disconnecting older ones
      const buttons = [];
      for (let i = 0; i < 40; i += 1) {
        const b = h.makeButton(`b-${i}`);
        buttons.push(b);
        move({ pointerType: 'mouse', pointerId: 1, clientX: 60 + (i % 5), clientY: 30, target: b });
        if (i < 35) {
          b.setConnected(false);
        }
      }
      assert.ok(controller.getActiveCount() <= 32, `Active state map must remain bounded (${controller.getActiveCount()})`);

      controller.destroy();

      assert.equal(h.getStats().observerObserved, true);
      assert.equal(h.getStats().observerDisconnected, true, 'MutationObserver must disconnect on destroy');
      assert.equal(h.getStats().mediaListenerCount, 0, 'matchMedia listener must detach cleanly on destroy');

      for (const [evt, addN] of h.docAddCalls.entries()) {
        assert.equal(h.docRemoveCalls.get(evt), addN, `document listener '${evt}' must match add/remove 1:1`);
      }
      for (const [evt, addN] of h.winAddCalls.entries()) {
        assert.equal(h.winRemoveCalls.get(evt), addN, `window listener '${evt}' must match add/remove 1:1`);
      }

      // initFluidMotionEngine returns disposable cleanup fn cleanly
      const dispose = initFluidMotionEngine();
      assert.equal(typeof dispose, 'function');
      dispose();
      destroyFluidMotionEngine();
    } finally {
      controller.destroy();
      (globalThis as any).document = prevDoc;
      (globalThis as any).window = prevWin;
      (globalThis as any).MutationObserver = prevMo;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancel;
    }
  });

  it('4. index.css and main.tsx enforce full variable resets, High Contrast + base :focus-visible outlines, and HMR disposal', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf-8');
    const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.tsx'), 'utf-8');

    assert.ok(css.includes('html.theme-high-contrast [data-fluid-active="true"]'));
    assert.ok(css.includes('--fm-icon-lx: 0px !important;'));
    assert.ok(css.includes('translate: none !important;'));
    assert.ok(css.includes('html.theme-light:not(.theme-high-contrast) :where('));
    assert.ok(css.includes('outline: 2px solid #4f46e5;'));
    assert.ok(css.includes('html:not(.theme-light).theme-high-contrast [role="tab"]:focus-visible'));
    assert.ok(css.includes('.theme-light.theme-high-contrast [role="combobox"]:focus-visible'));

    assert.ok(mainSrc.includes('initFluidMotionEngine();'));
    assert.ok(mainSrc.includes('import.meta.hot.dispose'));
  });
});
