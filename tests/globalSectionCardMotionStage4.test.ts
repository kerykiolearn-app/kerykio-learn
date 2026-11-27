import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeCoordinatedChildMultiplier,
  classifyFluidSurface,
  isElementExcludedFromFluidMotion,
} from '../src/utils/fluidMotionEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Stage 4 — Global Section, Card and Nested Content Animations', () => {
  const indexCss = fs.readFileSync(path.resolve(__dirname, '../src/index.css'), 'utf-8');
  const engineSrc = fs.readFileSync(
    path.resolve(__dirname, '../src/utils/fluidMotionEngine.ts'),
    'utf-8'
  );

  it('1. Registers --fm-* custom properties with inherits: false to prevent nested transform compounding', () => {
    for (const prop of ['--fm-tx', '--fm-ty', '--fm-gx', '--fm-gy', '--fm-glow']) {
      const idx = indexCss.indexOf(`@property ${prop}`);
      assert.ok(idx >= 0, `CSS @property ${prop} must be declared`);
      const block = indexCss.slice(idx, idx + 120);
      assert.ok(block.includes('inherits: false;'), `@property ${prop} must set inherits: false`);
    }
  });

  it('2. Extends global directional Fluid Motion to all sections, cards, menus, dialogs, tiles and AI panels', () => {
    for (const selector of [
      'section,',
      'article,',
      '.settings-section-card,',
      '.settings-row-tile,',
      '.liquid-glass,',
      '.plus-menu-liquid-glass,',
      '.liquid-glass-error,',
      '[role="menu"],',
      '[role="dialog"]:not(.dialog-floating-container),',
      '.floating-glass:not(.dialog-floating-container),',
      '.chat-bubble-assistant,',
      '.timeline-event-capsule,',
    ]) {
      assert.ok(indexCss.includes(selector), `Global Stage 4 CSS selector missing: ${selector}`);
    }
    assert.ok(engineSrc.includes("'[data-fluid-tier=\"card\"]") && engineSrc.includes('.liquid-glass'));
    assert.ok(engineSrc.includes("'[data-fluid-tier=\"section\"], section, .settings-section-card"));
  });

  it('3. Coordinates nested children cleanly without chaotic drift or viewport shell shift', () => {
    assert.equal(computeCoordinatedChildMultiplier(true), 0.55);
    assert.equal(computeCoordinatedChildMultiplier(false), 1);

    const makeEl = (tagName: string, attrs: Record<string, string> = {}, extra: Record<string, unknown> = {}) =>
      ({
        tagName,
        id: '',
        isContentEditable: false,
        disabled: false,
        classList: { contains: (cls: string) => cls === 'dialog-floating-container' && extra.floatingContainer === true },
        getAttribute: (k: string) => attrs[k] ?? null,
        hasAttribute: (k: string) => k in attrs,
        closest: () => null,
        matches: () => false,
        getBoundingClientRect: () => ({ width: 320, height: 140, left: 0, top: 0 }),
        ...extra,
      }) as unknown as HTMLElement;

    // Decorative badge span climbs cleanly to outer interactive card rather than detaching
    const outerCard = makeEl('ARTICLE', {}, {
      closest: (sel: string) => (sel.includes('article') ? outerCard : null),
    });
    const innerBadgeSpan = makeEl('SPAN', {}, {
      parentElement: outerCard,
      closest: (sel: string) => {
        if (sel.includes('[data-fluid-motion="off"]')) return null;
        if (sel.includes('[data-fluid-tier]') && !sel.includes('article')) return null;
        if (sel.includes('button, a,')) return null;
        if (sel.includes('article')) return outerCard;
        return null;
      },
    });
    assert.equal(classifyFluidSurface(innerBadgeSpan)?.surface, outerCard);

    // Verify dialog-floating-container shell exclusion
    assert.equal(
      isElementExcludedFromFluidMotion(makeEl('DIV', {}, { floatingContainer: true })),
      true
    );

    const directCard = makeEl('ARTICLE', {}, {
      closest: (sel: string) => {
        if (sel.includes('[data-fluid-motion="off"]')) return null;
        if (sel.includes('[data-fluid-tier]')) return null;
        if (sel.includes('button,')) return null;
        if (sel.includes('article')) return directCard;
        return null;
      },
    });
    const match = classifyFluidSurface(directCard);
    assert.ok(match !== null && match.tier === 'card' && match.surface === directCard);
  });

  it('4. Replaces legacy hover:-translate-y-0.5 on card containers in ProfileCompletionModal and TutorView', () => {
    const profileCompSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/profile/ProfileCompletionModal.tsx'),
      'utf-8'
    );
    const tutorViewSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/components/tutor/TutorView.tsx'),
      'utf-8'
    );

    assert.ok(profileCompSrc.includes('data-fluid-tier="card"\n              className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-2xl bg-slate-950/50 border border-slate-800/80 hover:border-indigo-500/40 backdrop-blur-[20px] transition-colors gap-3.5"') || profileCompSrc.includes('data-fluid-tier="card"\r\n              className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-2xl bg-slate-950/50 border border-slate-800/80 hover:border-indigo-500/40 backdrop-blur-[20px] transition-colors gap-3.5"'));
    assert.ok(tutorViewSrc.includes('data-fluid-tier="card"'));
  });
});
