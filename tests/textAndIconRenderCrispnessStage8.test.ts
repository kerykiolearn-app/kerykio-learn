import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FluidMotionController,
  quantizeFluidOffset,
  snapSettledOffsetForDpr,
} from '../src/utils/fluidMotionEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

describe('Stage 8 — Text & Icon Rendering Crispness During Animation', () => {
  it('1. snapSettledOffsetForDpr aligns resting offsets cleanly to device pixel grid without negative zero', () => {
    assert.equal(snapSettledOffsetForDpr(Number.NaN, 1), 0);
    assert.equal(snapSettledOffsetForDpr(-0.0002, 1), 0);
    assert.equal(Object.is(snapSettledOffsetForDpr(-0.1, 1), -0), false);

    assert.equal(snapSettledOffsetForDpr(-1.37, 1), -1);
    assert.equal(snapSettledOffsetForDpr(1.62, 1), 2);
    assert.equal(snapSettledOffsetForDpr(-1.37, 2), -1.5);
    assert.equal(snapSettledOffsetForDpr(1.18, 1.25), 0.8);
    assert.equal(snapSettledOffsetForDpr(1.22, 1.25), 1.6);

    // Active-frame quantizer retains fine 0.05px step for smooth LERP
    assert.equal(quantizeFluidOffset(1.37), 1.35);
  });

  it('2. FluidMotionController snaps settled resting anchor offsets to DPR pixels while staying smooth in motion', () => {
    const prevDoc = (globalThis as any).document;
    const prevWin = (globalThis as any).window;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancelRaf = (globalThis as any).cancelAnimationFrame;

    const styleMap = new Map<string, string>();
    const attrs = new Map<string, string>();
    const listeners = new Map<string, Function>();
    let queuedFrame: FrameRequestCallback | null = null;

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
    (globalThis as any).document = {
      documentElement: html,
      body: { children: [], appendChild: () => {} },
      getElementById: () => null,
      createElement: () => ({
        id: '',
        className: '',
        isConnected: true,
        style: { setProperty: () => {}, opacity: '' },
        setAttribute: () => {},
        appendChild: () => {},
        remove: () => {},
      }),
      addEventListener: (evt: string, fn: Function) => listeners.set(evt, fn),
      removeEventListener: (evt: string) => listeners.delete(evt),
    };
    (globalThis as any).window = {
      innerWidth: 1440,
      innerHeight: 900,
      devicePixelRatio: 1,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    (globalThis as any).requestAnimationFrame = (cb: FrameRequestCallback) => {
      queuedFrame = cb;
      return 1;
    };
    (globalThis as any).cancelAnimationFrame = () => {
      queuedFrame = null;
    };

    const controller = new FluidMotionController();
    controller.init();
    try {
      const pointerMove = listeners.get('pointermove');
      assert.ok(pointerMove);
      pointerMove({ pointerType: 'mouse', pointerId: 1, clientX: 100, clientY: 25, target: btn });
      pointerMove({ pointerType: 'mouse', pointerId: 1, clientX: 175, clientY: 10, target: btn });

      let t = 16;
      for (let i = 0; i < 120 && queuedFrame; i += 1) {
        const cb = queuedFrame;
        queuedFrame = null;
        t += 16.6667;
        cb(t);
      }

      const settledTx = Number.parseFloat(styleMap.get('--fm-tx') ?? 'NaN');
      const settledTy = Number.parseFloat(styleMap.get('--fm-ty') ?? 'NaN');
      assert.ok(Number.isInteger(settledTx), `Settled --fm-tx (${settledTx}) should align to integer pixel on DPR=1`);
      assert.ok(Number.isInteger(settledTy), `Settled --fm-ty (${settledTy}) should align to integer pixel on DPR=1`);
    } finally {
      controller.destroy();
      (globalThis as any).document = prevDoc;
      (globalThis as any).window = prevWin;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancelRaf;
    }
  });

  it('3. index.css eliminates idle GPU layer blur, neutralizes hover scale distortion, and sharpens SVG icon rendering', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf-8');

    assert.equal(
      css.includes('will-change: transform, box-shadow;'),
      false,
      'Permanent will-change: transform on backdrop-filter glass surfaces causes text blur'
    );
    assert.ok(
      css.includes('[data-fluid-active="true"]:not([data-fluid-scale="keep"]):not([data-fluid-motion="off"]):not([data-fluid-drag="true"])') &&
        css.includes('scale: none;'),
      'Active fluid elements must disable subpixel scale distortion unless explicitly opted in'
    );
    assert.ok(
      css.includes('[class*="hover:scale-"]:not([data-fluid-scale="keep"])') &&
        css.includes('--tw-scale-x: 1;'),
      'Legacy Tailwind hover:scale-* on text controls and glass cards must be neutralized cleanly'
    );
    assert.ok(
      css.includes('shape-rendering: geometricPrecision;') &&
        css.includes('transform-box: fill-box;'),
      'UI SVG icons must use geometricPrecision and fill-box for crisp edges during parallax'
    );
  });
});
