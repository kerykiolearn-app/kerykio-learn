import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyFluidSurface,
  isElementExcludedFromFluidMotion,
} from '../src/utils/fluidMotionEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function makeMockEl(opts: {
  tagName?: string;
  id?: string;
  className?: any;
  attrs?: Record<string, string>;
  classes?: string[];
  closestFn?: (sel: string) => any;
  matchesFn?: (sel: string) => boolean;
  containsFn?: (other: any) => boolean;
  parentElement?: any;
}) {
  return {
    tagName: opts.tagName ?? 'DIV',
    id: opts.id ?? '',
    className: opts.className !== undefined ? opts.className : (opts.classes ?? []).join(' '),
    parentElement: opts.parentElement ?? null,
    classList: { contains: (c: string) => (opts.classes ?? []).includes(c) },
    getAttribute: (k: string) => opts.attrs?.[k] ?? null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 280, height: 64 }),
    closest: opts.closestFn ?? (() => null),
    matches: opts.matchesFn ?? (() => false),
    contains: opts.containsFn ?? (() => false),
  } as unknown as HTMLElement;
}

describe('Stage 10 — Full Component, Dynamic AI Block & Overlay Fluid Coverage', () => {
  it('1. classifyFluidSurface supports [role=combobox], [role=treeitem], [role=status], [role=listbox] and AI [data-fluid-tier=card]', () => {
    const prevWin = (globalThis as any).window;
    (globalThis as any).window = { innerWidth: 1440, innerHeight: 900 };
    try {
      const combobox = makeMockEl({
        tagName: 'DIV',
        attrs: { role: 'combobox' },
        closestFn: (sel) => (sel.includes('[role="combobox"]') ? combobox : null),
      });
      const comboMatch = classifyFluidSurface(combobox);
      assert.equal(comboMatch?.tier, 'control');
      assert.equal(comboMatch?.surface, combobox);

      const treeitem = makeMockEl({
        tagName: 'DIV',
        attrs: { role: 'treeitem' },
        closestFn: (sel) => (sel.includes('[role="treeitem"]') ? treeitem : null),
      });
      assert.equal(classifyFluidSurface(treeitem)?.tier, 'control');

      const toast = makeMockEl({
        tagName: 'DIV',
        attrs: { role: 'status' },
        closestFn: (sel) => (sel.includes('[role="status"]') ? toast : null),
      });
      assert.equal(classifyFluidSurface(toast)?.tier, 'card');

      const listbox = makeMockEl({
        tagName: 'UL',
        attrs: { role: 'listbox' },
        closestFn: (sel) => (sel.includes('[role="listbox"]') ? listbox : null),
      });
      assert.equal(classifyFluidSurface(listbox)?.tier, 'section');

      const aiCard = makeMockEl({
        tagName: 'DIV',
        attrs: { 'data-fluid-tier': 'card' },
        closestFn: (sel) => (sel.includes('[data-fluid-tier]') ? aiCard : null),
      });
      const aiMatch = classifyFluidSurface(aiCard);
      assert.equal(aiMatch?.tier, 'card');
      assert.equal(aiMatch?.surface, aiCard);
    } finally {
      (globalThis as any).window = prevWin;
    }
  });

  it('2. isElementExcludedFromFluidMotion excludes centered translate-x-1/2 overlays safely without breaking non-string className', () => {
    const prevWin = (globalThis as any).window;
    (globalThis as any).window = { innerWidth: 1440, innerHeight: 900 };
    try {
      const centeredBanner = makeMockEl({
        attrs: { role: 'alert' },
        classes: ['fixed', 'top-4', 'left-1/2', '-translate-x-1/2', 'smoked-liquid-glass'],
      });
      assert.equal(isElementExcludedFromFluidMotion(centeredBanner), true);

      const centeredArbitrary = makeMockEl({
        classes: ['fixed', 'translate-y-[-50%]'],
      });
      assert.equal(isElementExcludedFromFluidMotion(centeredArbitrary), true);

      // SVG elements can expose non-string className (SVGAnimatedString) — must never throw
      const svgLike = makeMockEl({
        tagName: 'svg',
        className: { baseVal: 'w-4 h-4' },
      });
      assert.equal(isElementExcludedFromFluidMotion(svgLike), false);
    } finally {
      (globalThis as any).window = prevWin;
    }
  });

  it('3. Shared nav, history, dynamic AI blocks, global overlays, ChatView & LearningView uphold Stage 10 coverage contracts', () => {
    const navSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/common/FloatingCapsuleNav.tsx'),
      'utf-8'
    );
    const fullHistorySrc = fs.readFileSync(
      path.join(ROOT, 'src/components/history/FullHistoryView.tsx'),
      'utf-8'
    );
    const imgSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/chat/EducationalImageBlock.tsx'),
      'utf-8'
    );
    const fileSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/chat/EducationalFileBlock.tsx'),
      'utf-8'
    );
    const chartSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/chat/InteractiveChartBlock.tsx'),
      'utf-8'
    );
    const aiRendererSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/chat/AiMessageRenderer.tsx'),
      'utf-8'
    );
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf-8');
    const chatSrc = fs.readFileSync(path.join(ROOT, 'src/components/chat/ChatView.tsx'), 'utf-8');
    const learningSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/learning/LearningView.tsx'),
      'utf-8'
    );

    assert.ok(navSrc.includes("data-fluid-tier={!borderless ? 'section' : undefined}"));
    assert.ok(fullHistorySrc.includes("data-fluid-tier={isExpanded ? 'section' : 'card'}"));
    assert.ok(imgSrc.includes('data-fluid-tier="card"') && imgSrc.includes('data-fluid-tier="section"'));
    assert.ok(fileSrc.includes('data-fluid-tier="card"'));
    assert.equal(fileSrc.includes('active:scale-95'), false);
    assert.ok(chartSrc.includes('data-fluid-motion="off"') && chartSrc.includes('data-fluid-tier="section"'));
    assert.ok(
      aiRendererSrc.includes("data-fluid-tier={isEditing ? undefined : 'card'}") &&
        aiRendererSrc.includes("data-fluid-motion={isEditing ? 'off' : undefined}")
    );
    assert.equal(aiRendererSrc.includes('active:scale-95'), false);
    assert.ok(appSrc.includes('data-fluid-tier="card"'));

    // Removed conflicting Framer scales in ChatView & LearningView while keeping thumb stamp feedback intact
    assert.equal(chatSrc.includes('whileHover={{ scale: 1.08 }}'), false);
    assert.equal(chatSrc.includes('whileHover={{ scale: 1.05 }}'), false);
    assert.equal(chatSrc.includes('whileHover={{ scale: 1.04 }}'), false);
    assert.ok(chatSrc.includes('whileHover={isStampedUp ? undefined : { scale: 1.12 }}'));
    assert.equal(learningSrc.includes('whileHover={{ scale: 1.04 }}'), false);
  });

  it('4. index.css integrates Stage 10 interactive roles cleanly into directional motion and surface sheen', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf-8');
    for (const roleSel of ['[role="combobox"]', '[role="treeitem"]', '[role="status"]', '[role="listbox"]']) {
      assert.ok(css.includes(roleSel), `index.css must include ${roleSel} in Fluid Motion selectors`);
    }
    assert.ok(
      css.includes('[role="alert"]'),
      'index.css must include [role="alert"] in directional translate rule'
    );
    assert.ok(
      css.includes(':not([class*="bg-gradient-"]):not(.liquid-water-glass):not(.timeline-event-capsule):not(.liquid-glass-error)'),
      'Stage 7/10 gradient exclusion contract must remain verbatim'
    );
  });
});
