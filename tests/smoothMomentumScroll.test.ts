import { test } from 'node:test';
import assert from 'node:assert/strict';

// Set up mock window and DOM environment for Node test runner
(globalThis as any).window = {
  getComputedStyle: (el: any) => el._computedStyle || { overflowY: 'visible', overflowX: 'visible' },
  matchMedia: () => ({ matches: false }),
  addEventListener: () => {},
  removeEventListener: () => {}
};
(globalThis as any).document = {
  documentElement: { clientHeight: 800, clientWidth: 1200, scrollHeight: 800, scrollWidth: 1200, scrollTop: 0, scrollLeft: 0 },
  body: { clientHeight: 800, clientWidth: 1200, scrollHeight: 800, scrollWidth: 1200, scrollTop: 0, scrollLeft: 0 },
  scrollingElement: null
};

const {
  canElementScroll,
  findScrollableContainer,
  normalizeWheelDelta,
  stopElementScroll,
  syncElementScroll
} = await import('../src/utils/smoothMomentumScroll.ts');

test('SmoothMomentumScroll — detects scrollable container correctly', () => {
  const container = {
    clientHeight: 400,
    clientWidth: 300,
    scrollHeight: 1000,
    scrollWidth: 300,
    scrollTop: 100,
    scrollLeft: 0,
    _computedStyle: { overflowY: 'auto', overflowX: 'hidden' },
    parentElement: null,
    style: {}
  } as any;

  // Can scroll down (deltaY > 0)
  assert.equal(canElementScroll(container, 50, 0), true);

  // Can scroll up (deltaY < 0)
  assert.equal(canElementScroll(container, -50, 0), true);

  // When at top (scrollTop = 0)
  container.scrollTop = 0;
  assert.equal(canElementScroll(container, -50, 0), false);
  assert.equal(canElementScroll(container, 50, 0), true);

  // When at bottom (scrollTop = scrollHeight - clientHeight)
  container.scrollTop = 600;
  assert.equal(canElementScroll(container, 50, 0), false);
  assert.equal(canElementScroll(container, -50, 0), true);
});

test('SmoothMomentumScroll — traverses DOM tree to find scrollable ancestor', () => {
  const outerContainer = {
    clientHeight: 600,
    clientWidth: 800,
    scrollHeight: 1500,
    scrollWidth: 800,
    scrollTop: 200,
    scrollLeft: 0,
    _computedStyle: { overflowY: 'auto', overflowX: 'hidden' },
    parentElement: null,
    style: {}
  } as any;

  const middleDiv = {
    clientHeight: 200,
    clientWidth: 200,
    scrollHeight: 200,
    scrollWidth: 200,
    scrollTop: 0,
    scrollLeft: 0,
    _computedStyle: { overflowY: 'visible', overflowX: 'visible' },
    parentElement: outerContainer,
    style: {}
  } as any;

  const innerButton = {
    clientHeight: 40,
    clientWidth: 100,
    scrollHeight: 40,
    scrollWidth: 100,
    scrollTop: 0,
    scrollLeft: 0,
    _computedStyle: { overflowY: 'visible', overflowX: 'visible' },
    parentElement: middleDiv,
    style: {}
  } as any;

  // Wheel on inner button finds outerContainer
  const found = findScrollableContainer(innerButton, 100, 0);
  assert.equal(found, outerContainer);
});

test('SmoothMomentumScroll — normalizes deltaMode correctly', () => {
  const container = { clientHeight: 500, clientWidth: 400 } as any;

  // deltaMode: 0 (pixels)
  const pixelEvent = { deltaY: 100, deltaX: 0, deltaMode: 0 } as any;
  const pixelNorm = normalizeWheelDelta(pixelEvent, container);
  assert.equal(pixelNorm.deltaY, 100);

  // deltaMode: 1 (lines)
  const lineEvent = { deltaY: 3, deltaX: 0, deltaMode: 1 } as any;
  const lineNorm = normalizeWheelDelta(lineEvent, container);
  assert.equal(lineNorm.deltaY, 3 * 36);

  // deltaMode: 2 (pages)
  const pageEvent = { deltaY: 1, deltaX: 0, deltaMode: 2 } as any;
  const pageNorm = normalizeWheelDelta(pageEvent, container);
  assert.equal(pageNorm.deltaY, 500);
});

test('SmoothMomentumScroll — stopElementScroll and syncElementScroll safely sync state', () => {
  const container = {
    clientHeight: 500,
    clientWidth: 400,
    scrollHeight: 2000,
    scrollWidth: 400,
    scrollTop: 1500,
    scrollLeft: 0,
    _computedStyle: { overflowY: 'auto', overflowX: 'hidden' },
    parentElement: null,
    style: {}
  } as any;

  // Should run without crashing and synchronize state
  stopElementScroll(container);
  syncElementScroll(container);
  assert.equal(container.scrollTop, 1500);
});
