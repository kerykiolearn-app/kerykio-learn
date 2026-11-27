import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FluidMotionController,
  classifyFluidSurface,
  isElementExcludedFromFluidMotion,
} from '../src/utils/fluidMotionEngine.ts';
import { soundEffects, type SoundEffectType } from '../src/utils/soundEffects.ts';
import {
  NavigationHistoryCoordinator,
  type NavigationHistoryAdapter,
  type NavigationRouteSnapshot,
  NAV_MARKER,
  VALID_NAV_TABS,
} from '../src/services/navigationHistory.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function createDomRegressionHarness() {
  const htmlClasses = new Set<string>();
  const docListeners = new Map<string, { fn: Function; options: any }>();
  const winListeners = new Map<string, { fn: Function; options: any }>();
  const rafQueue: Array<(ts: number) => void> = [];
  let nextRafId = 1;

  const rootDocElement: any = {
    scrollHeight: 1800,
    clientHeight: 844,
    scrollWidth: 390,
    clientWidth: 390,
    classList: { contains: (c: string) => htmlClasses.has(c) },
  };

  const makeMockNode = (tagName = 'DIV', id = '', className = '') => {
    const styles = new Map<string, string>();
    const attrs = new Map<string, string>();
    const children: any[] = [];
    const node: any = {
      tagName,
      id,
      className,
      disabled: false,
      isConnected: true,
      parentElement: null,
      children,
      style: {
        setProperty: (k: string, v: string) => styles.set(k, v),
        getPropertyValue: (k: string) => styles.get(k) ?? '',
        removeProperty: (k: string) => styles.delete(k),
        cssText: '',
        opacity: '',
      },
      classList: {
        contains: (cls: string) => className.split(/\s+/).includes(cls),
      },
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
      matches: (sel: string) => {
        if (tagName === 'BUTTON' && sel.includes('button')) return true;
        return false;
      },
      closest: (sel: string) => (tagName === 'BUTTON' && sel.includes('button') ? node : null),
      appendChild: (child: any) => {
        child.parentElement = node;
        children.push(child);
        return child;
      },
      remove: () => {
        if (node.parentElement && Array.isArray(node.parentElement.children)) {
          node.parentElement.children = node.parentElement.children.filter((n: any) => n !== node);
        }
      },
      getBoundingClientRect: () => ({ left: 24, top: 180, width: 220, height: 44 }),
      _styles: styles,
      _attrs: attrs,
    };
    return node;
  };

  const body = makeMockNode('BODY', '', '');
  const docObj: any = {
    visibilityState: 'visible',
    documentElement: rootDocElement,
    scrollingElement: rootDocElement,
    body,
    getElementById: (id: string) => body.children.find((n: any) => n.id === id) ?? null,
    createElement: (tag: string) => makeMockNode(tag.toUpperCase()),
    addEventListener: (evt: string, fn: Function, options?: any) => {
      docListeners.set(evt, { fn, options });
    },
    removeEventListener: (evt: string, fn: Function) => {
      if (docListeners.get(evt)?.fn === fn) docListeners.delete(evt);
    },
  };

  const winObj: any = {
    innerWidth: 390,
    innerHeight: 844,
    devicePixelRatio: 2,
    getComputedStyle: () => ({
      overflowY: 'visible',
      overflowX: 'visible',
      borderTopLeftRadius: '9999px',
      borderTopRightRadius: '9999px',
      borderBottomRightRadius: '9999px',
      borderBottomLeftRadius: '9999px',
    }),
    matchMedia: () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
    addEventListener: (evt: string, fn: Function, options?: any) => {
      winListeners.set(evt, { fn, options });
    },
    removeEventListener: (evt: string, fn: Function) => {
      if (winListeners.get(evt)?.fn === fn) winListeners.delete(evt);
    },
  };

  class MockMutationObserver {
    observe() {}
    disconnect() {}
  }

  return {
    body,
    docListeners,
    winListeners,
    makeButton: (id = 'btn', cls = 'rounded-full liquid-glass-button') =>
      makeMockNode('BUTTON', id, cls),
    makeNode: makeMockNode,
    flushFrames: (steps: number, startTs = 1000) => {
      let ts = startTs;
      for (let i = 0; i < steps && rafQueue.length > 0; i += 1) {
        ts += 16.67;
        const cb = rafQueue.shift()!;
        cb(ts);
      }
    },
    install: () => {
      (globalThis as any).document = docObj;
      (globalThis as any).window = winObj;
      (globalThis as any).MutationObserver = MockMutationObserver;
      (globalThis as any).requestAnimationFrame = (cb: (ts: number) => void) => {
        rafQueue.push(cb);
        return nextRafId++;
      };
      (globalThis as any).cancelAnimationFrame = () => {
        rafQueue.length = 0;
      };
    },
  };
}

function createMockAudioEnv() {
  const oscs: any[] = [];
  const gains: any[] = [];

  const makeParam = (initial = 0) => ({
    value: initial,
    ops: [] as Array<{ op: string; value: number; time: number }>,
    setValueAtTime(v: number, t: number) {
      this.value = v;
      this.ops.push({ op: 'setValueAtTime', value: v, time: t });
    },
    linearRampToValueAtTime(v: number, t: number) {
      this.value = v;
      this.ops.push({ op: 'linearRampToValueAtTime', value: v, time: t });
    },
    exponentialRampToValueAtTime(v: number, t: number) {
      this.value = v;
      this.ops.push({ op: 'exponentialRampToValueAtTime', value: v, time: t });
    },
    setTargetAtTime(v: number, t: number) {
      this.value = v;
      this.ops.push({ op: 'setTargetAtTime', value: v, time: t });
    },
  });

  class MockAudioContext {
    currentTime = 1;
    sampleRate = 48000;
    state: AudioContextState = 'running';
    destination = { id: 'dest' };
    resume() {
      return Promise.resolve();
    }
    createGain() {
      const node = {
        gain: makeParam(1),
        connect() {},
        disconnect() {},
      };
      gains.push(node);
      return node;
    }
    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: makeParam(350),
        Q: makeParam(1),
        connect() {},
        disconnect() {},
      };
    }
    createOscillator() {
      const node = {
        type: 'sine',
        frequency: makeParam(440),
        onended: null as null | (() => void),
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
      oscs.push(node);
      return node;
    }
    createDynamicsCompressor() {
      return {
        threshold: makeParam(-24),
        knee: makeParam(30),
        ratio: makeParam(12),
        attack: makeParam(0.003),
        release: makeParam(0.25),
        connect() {},
      };
    }
    createBuffer(_channels: number, length: number) {
      const data = new Float32Array(length);
      return { length, getChannelData: () => data };
    }
    createBufferSource() {
      return {
        buffer: null as any,
        onended: null as null | (() => void),
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    }
  }

  return { MockAudioContext, oscs, gains };
}

function createMemoryHistoryEnv(initialHash = '#chat') {
  const entries: Array<{ state: NavigationRouteSnapshot | null; url: string }> = [
    { state: null, url: initialHash },
  ];
  let index = 0;

  const adapter: NavigationHistoryAdapter = {
    getState: () => entries[index]?.state ?? null,
    getHash: () => entries[index]?.url ?? '',
    getSearch: () => '',
    getPathname: () => '/',
    pushState: (state, url) => {
      entries.splice(index + 1);
      entries.push({ state: structuredClone(state), url });
      index = entries.length - 1;
    },
    replaceState: (state, url) => {
      entries[index] = { state: structuredClone(state), url };
    },
    back: () => {
      if (index > 0) {
        index -= 1;
        coordinator.handlePopState(entries[index].state);
      }
    },
    forward: () => {
      if (index < entries.length - 1) {
        index += 1;
        coordinator.handlePopState(entries[index].state);
      }
    },
  };

  const coordinator = new NavigationHistoryCoordinator(adapter);
  return { coordinator, entries, getIndex: () => index, getLength: () => entries.length };
}

describe('Stage 12 — Full Functional Regression (Interactions, Scroll, Audio & Browser History)', () => {
  it('1. Interactions & Click/Pulse non-interference: passive listeners never block events and pulse layer is non-interactive', () => {
    const prevDoc = (globalThis as any).document;
    const prevWin = (globalThis as any).window;
    const prevMo = (globalThis as any).MutationObserver;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancel = (globalThis as any).cancelAnimationFrame;

    const h = createDomRegressionHarness();
    h.install();
    const controller = new FluidMotionController();
    controller.init();

    try {
      // Every document and window listener registered by FluidMotionController must be passive
      for (const [evt, rec] of h.docListeners.entries()) {
        assert.equal(rec.options?.passive, true, `document.${evt} listener must stay passive`);
      }
      for (const [evt, rec] of h.winListeners.entries()) {
        assert.equal(rec.options?.passive, true, `window.${evt} listener must stay passive`);
      }

      let blockedCount = 0;
      const trackEvent = <T extends Record<string, unknown>>(payload: T) => ({
        ...payload,
        preventDefault: () => {
          blockedCount += 1;
        },
        stopPropagation: () => {
          blockedCount += 1;
        },
      });

      const btn = h.makeButton('action-btn');
      h.docListeners.get('pointermove')!.fn(
        trackEvent({ pointerType: 'mouse', pointerId: 1, clientX: 60, clientY: 195, target: btn })
      );
      h.docListeners.get('pointerdown')!.fn(
        trackEvent({ pointerType: 'mouse', clientX: 80, clientY: 198, target: btn })
      );
      h.winListeners.get('pointerup')!.fn(trackEvent({ pointerType: 'mouse' }));
      h.docListeners.get('keydown')!.fn(trackEvent({ key: 'Enter', repeat: false, target: btn }));
      h.docListeners.get('touchstart')!.fn(
        trackEvent({ touches: [{ clientX: 100, clientY: 200 }], target: btn })
      );
      h.docListeners.get('touchmove')!.fn(
        trackEvent({ touches: [{ clientX: 102, clientY: 204 }], target: btn })
      );
      h.docListeners.get('scroll')!.fn(trackEvent({}));
      h.winListeners.get('touchend')!.fn(trackEvent({ type: 'touchend' }));

      assert.equal(blockedCount, 0, 'FluidMotionController must never call preventDefault or stopPropagation');

      const layer = h.body.children.find((n: any) => n.id === 'fm-pulse-layer');
      assert.ok(layer, 'Expanding Light Pulse portal layer must mount on interaction');
      assert.equal(layer._attrs.get('aria-hidden'), 'true');
      assert.ok(layer.children.length >= 1, 'Keyboard/pointer trigger should spawn a pulse wave');

      // Exclusions: typing inputs, canvas, tooltips, centered modals, pulse layer
      for (const tag of ['INPUT', 'TEXTAREA', 'SELECT', 'CANVAS']) {
        assert.equal(isElementExcludedFromFluidMotion(h.makeNode(tag)), true, `${tag} must be excluded`);
      }
      const tooltipEl = h.makeNode('DIV', 'tip', '');
      tooltipEl.setAttribute('role', 'tooltip');
      assert.equal(isElementExcludedFromFluidMotion(tooltipEl), true, 'Tooltips must be excluded');
      const centeredModal = h.makeNode('DIV', 'modal', 'fixed left-1/2 -translate-x-1/2');
      assert.equal(isElementExcludedFromFluidMotion(centeredModal), true, 'Centered transform overlays must be excluded');
      const pulseWave = h.makeNode('DIV', '', 'fm-pulse-wave');
      assert.equal(classifyFluidSurface(pulseWave), null, 'Pulse waves must never classify as interactive motion surfaces');

      const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
      assert.match(css, /\.fm-pulse-layer\s*\{[\s\S]*?pointer-events:\s*none;/);
      assert.match(css, /\.fm-pulse-wave\s*\{[\s\S]*?pointer-events:\s*none;/);
    } finally {
      controller.destroy();
      (globalThis as any).document = prevDoc;
      (globalThis as any).window = prevWin;
      (globalThis as any).MutationObserver = prevMo;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancel;
    }
  });

  it('2. Scroll & Touch coexistence: vertical swipe releases touch follow cleanly and preserves momentum & scroll history contracts', () => {
    const prevDoc = (globalThis as any).document;
    const prevWin = (globalThis as any).window;
    const prevMo = (globalThis as any).MutationObserver;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancel = (globalThis as any).cancelAnimationFrame;

    const h = createDomRegressionHarness();
    h.install();
    const controller = new FluidMotionController();
    controller.init();

    try {
      assert.equal(h.docListeners.get('touchstart')?.options?.passive, true);
      assert.equal(h.docListeners.get('touchmove')?.options?.passive, true);

      const cardBtn = h.makeButton('scroll-card');
      h.docListeners.get('touchstart')!.fn({
        touches: [{ clientX: 140, clientY: 200 }],
        target: cardBtn,
      });
      assert.equal(cardBtn._attrs.get('data-fluid-active'), 'true');

      // Drag past scroll-intent threshold (>26px vertically on scrollable document)
      h.docListeners.get('touchmove')!.fn({
        touches: [{ clientX: 140, clientY: 248 }],
        target: cardBtn,
      });
      // Advance frames so spring-back reaches rest and releases element completely
      h.flushFrames(120);

      assert.equal(
        cardBtn._attrs.has('data-fluid-active'),
        false,
        'Touch motion must yield and release active state cleanly during scroll gesture'
      );
      assert.equal(cardBtn._styles.get('--fm-tx') ?? '', '');
      assert.equal(cardBtn._styles.get('--fm-ty') ?? '', '');

      const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.tsx'), 'utf8');
      assert.match(mainSrc, /initSmoothMomentumScroll\(\);/);
      assert.match(mainSrc, /initFluidMotionEngine\(\);/);
      assert.match(mainSrc, /import\.meta\.hot/);

      const scrollSrc = fs.readFileSync(path.join(ROOT, 'src/utils/smoothMomentumScroll.ts'), 'utf8');
      assert.match(scrollSrc, /export function canElementScroll\(/);
      assert.match(scrollSrc, /export function findScrollableContainer\(/);
      assert.match(scrollSrc, /export function stopElementScroll\(/);
      assert.match(scrollSrc, /export function syncElementScroll\(/);
      assert.match(scrollSrc, /window\.addEventListener\('touchstart',\s*handleInteractionInterruption,\s*\{\s*passive:\s*true\s*\}\)/);

      const scrollHistorySrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useScrollHistoryRestoration.ts'), 'utf8');
      assert.match(scrollHistorySrc, /navigationHistory\.saveScrollPosition\(/);
      assert.match(scrollHistorySrc, /navigationHistory\.getScrollPosition\(/);
    } finally {
      controller.destroy();
      (globalThis as any).document = prevDoc;
      (globalThis as any).window = prevWin;
      (globalThis as any).MutationObserver = prevMo;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancel;
    }
  });

  it('3. UI Audio & SoundEffects regression: 100% default volume, toggleable sound, alias deduplication & 23 cues', () => {
    const prevWin = (globalThis as any).window;
    const prevAudioCtx = (globalThis as any).AudioContext;
    const audioEnv = createMockAudioEnv();
    (globalThis as any).window = { AudioContext: audioEnv.MockAudioContext };
    (globalThis as any).AudioContext = audioEnv.MockAudioContext;

    try {
      soundEffects.setEnabled(true);
      soundEffects.setVolume(1.0);
      soundEffects.resetCooldownsForTest();
      assert.equal(soundEffects.getVolume(), 1.0);
      assert.equal(soundEffects.isEnabled(), true);

      // Mute toggle suppresses synthesis completely
      soundEffects.setEnabled(false);
      soundEffects.playClick();
      assert.equal(audioEnv.oscs.length, 0);

      // Re-enable and verify rapid click burst & aliases deduplicate
      soundEffects.setEnabled(true);
      soundEffects.resetCooldownsForTest();
      soundEffects.playClick();
      const singleClickOscs = audioEnv.oscs.length;
      assert.ok(singleClickOscs >= 1 && singleClickOscs <= 2, 'First click produces 1 fundamental + optional sub oscillator');
      for (let i = 0; i < 4; i += 1) {
        soundEffects.playClick();
      }
      assert.equal(
        audioEnv.oscs.length,
        singleClickOscs,
        'Rapid repeated clicks within cooldown must not spawn extra tones'
      );

      soundEffects.resetCooldownsForTest();
      const beforeAlias = audioEnv.oscs.length;
      soundEffects.play('generationComplete');
      const afterFirst = audioEnv.oscs.length;
      soundEffects.play('stageComplete');
      assert.equal(audioEnv.oscs.length, afterFirst, 'stageComplete alias must share cooldown with generationComplete');
      assert.ok(afterFirst > beforeAlias);

      const allTypes: SoundEffectType[] = [
        'click',
        'cardFlip',
        'menuOpen',
        'menuClose',
        'generationComplete',
        'goalCreated',
        'quizCompleted',
        'sessionCompleted',
        'messageSent',
        'newChat',
        'popupOpen',
        'popupClose',
        'processStart',
        'notification',
        'notificationSwish',
        'quizCorrect',
        'quizIncorrect',
        'flashcardMastered',
        'tutorListening',
        'nav',
        'pop',
        'stageComplete',
        'stageProgress',
      ];
      for (const cue of allTypes) {
        soundEffects.resetCooldownsForTest();
        assert.doesNotThrow(() => soundEffects.play(cue));
      }

      // Click-free zero tail ramp must be scheduled across envelopes
      const zeroRamps = audioEnv.gains.filter((g) =>
        g.gain.ops.some((op: any) => op.op === 'linearRampToValueAtTime' && op.value === 0)
      );
      assert.ok(zeroRamps.length >= 15, 'Soft envelopes must ramp cleanly to 0 before stopping');
    } finally {
      soundEffects.setEnabled(true);
      soundEffects.setVolume(1.0);
      soundEffects.resetCooldownsForTest();
      (globalThis as any).window = prevWin;
      (globalThis as any).AudioContext = prevAudioCtx;
    }
  });

  it('4. Browser History, Overlays & Mode Isolation regression', () => {
    assert.deepEqual([...VALID_NAV_TABS], [
      'chat',
      'tutor',
      'tutor_history',
      'learning',
      'help',
      'support',
      'profile',
      'settings',
      'history',
    ]);

    const env = createMemoryHistoryEnv('#chat');
    const { coordinator } = env;

    const init = coordinator.initFromLocation({ fallbackTab: 'chat' });
    assert.equal(init.appMarker, NAV_MARKER);
    assert.equal(init.tab, 'chat');

    coordinator.pushView({ tab: 'learning', subRoute: 'fiszki' });
    coordinator.saveScrollPosition(coordinator.getCurrentSnapshot().entryId, 340);
    coordinator.pushView({ tab: 'settings', subRoute: 'appearance' });
    coordinator.openOverlay('share_modal');
    assert.equal(coordinator.getCurrentSnapshot().overlay, 'share_modal');

    // Close overlay restores underlying view cleanly
    assert.equal(coordinator.closeOverlay('share_modal'), true);
    assert.equal(coordinator.getCurrentSnapshot().tab, 'settings');
    assert.equal(coordinator.getCurrentSnapshot().overlay, null);

    // Back -> Forward restores exact snapshot & saved scroll position
    coordinator.navigateBackOrFallback(() => {});
    const backSnap = coordinator.getCurrentSnapshot();
    assert.equal(backSnap.tab, 'learning');
    assert.equal(backSnap.subRoute, 'fiszki');
    assert.equal(coordinator.getScrollPosition(backSnap.entryId), 340);

    coordinator.navigateForward();
    assert.equal(coordinator.getCurrentSnapshot().tab, 'settings');
    assert.equal(coordinator.getCurrentSnapshot().subRoute, 'appearance');

    // Core overlay history & tutor mode isolation contracts intact
    const overlayHookSrc = fs.readFileSync(path.join(ROOT, 'src/hooks/useOverlayHistorySync.ts'), 'utf8');
    assert.match(overlayHookSrc, /navigationHistory\.openOverlay\(/);
    assert.match(overlayHookSrc, /navigationHistory\.closeOverlay\(/);

    const modeIsolationSrc = fs.readFileSync(path.join(ROOT, 'src/services/modeIsolation.ts'), 'utf8');
    assert.match(modeIsolationSrc, /canPersistUserData/);
  });

  it('5. Cross-Stage Global Fluid Motion integrity (Stages 1–11 CSS, engine and entrypoint invariants)', () => {
    const engineSrc = fs.readFileSync(path.join(ROOT, 'src/utils/fluidMotionEngine.ts'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
    const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.tsx'), 'utf8');

    // Engine invariants across Stages 1–11
    for (const sym of [
      'quantizeFluidOffset',
      'snapSettledOffsetForDpr',
      'shouldSuspendFluidMotion',
      'MAX_TRACKED_SURFACES',
      'resetAllMotionState',
      'applySurfaceLightVariables',
      'translate-x-1/2',
      'translate-y-1/2',
    ]) {
      assert.ok(engineSrc.includes(sym), `fluidMotionEngine.ts must preserve ${sym}`);
    }

    // CSS crispness, pulse, High Contrast, and reduced/deleted motion invariants
    for (const token of [
      'scale: none;',
      'will-change: auto;',
      'shape-rendering: geometricPrecision;',
      '.fm-pulse-layer',
      '.fm-pulse-wave',
      'html.reduced-motion',
      'html.deleted-motion',
      'html.theme-high-contrast',
      '@media (prefers-reduced-motion: reduce)',
      ':focus-visible',
    ]) {
      assert.ok(cssSrc.includes(token), `src/index.css must preserve ${token}`);
    }

    assert.ok(mainSrc.includes('initFluidMotionEngine();'));
  });
});
