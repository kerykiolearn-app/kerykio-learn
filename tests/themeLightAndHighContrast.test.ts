import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const indexCss = fs.readFileSync(path.join(rootDir, 'src/index.css'), 'utf8');
const logoTsx = fs.readFileSync(path.join(rootDir, 'src/components/common/KerykioLogo.tsx'), 'utf8');
const capsuleNavTsx = fs.readFileSync(path.join(rootDir, 'src/components/common/FloatingCapsuleNav.tsx'), 'utf8');

test('KerykioLogo does not hardcode dark:text-white overriding Light Mode', () => {
  assert.ok(!logoTsx.includes('dark:text-white'), 'KerykioLogo should not use media-query dark:text-white');
  assert.ok(indexCss.includes('.theme-light .dark\\:text-white'), 'index.css should also guard .dark:text-white in Light Mode');
});

test('FloatingCapsuleNav avoids clipped outer smoked-liquid-glass shadow on active pill', () => {
  const pillMatch = capsuleNavTsx.match(/className=\{`floating-capsule-active-pill[^`]+`\}/);
  assert.ok(pillMatch, 'floating-capsule-active-pill className should exist');
  assert.ok(!pillMatch[0].includes('smoked-liquid-glass'), 'active pill should not apply smoked-liquid-glass shadow inside overflow-x-auto');
  assert.ok(capsuleNavTsx.includes('px-1.5 py-1.5'), 'borderless nav should have symmetric padding to prevent shadow clipping');
});

test('Light Mode provides elevated contrast hierarchy, liquid-water-glass, chat formulas/code, and transparent textarea', () => {
  assert.ok(indexCss.includes('--bg-main: #eef2f7;'), 'Light mode --bg-main should be slightly gray (#eef2f7) for contrast');
  assert.ok(indexCss.includes('.theme-light:not(.theme-high-contrast) .liquid-water-glass'), 'Light mode must override .liquid-water-glass');
  assert.ok(indexCss.includes('.theme-light textarea.bg-transparent'), 'Transparent chat textarea must remain transparent without white inner box');
  assert.ok(indexCss.includes('.theme-light:not(.theme-high-contrast) .chat-bubble-assistant code'), 'Light mode must style assistant inline code');
  assert.ok(indexCss.includes('.theme-light:not(.theme-high-contrast) .chat-bubble-assistant span.font-serif'), 'Light mode must style inline formula pills');
  assert.ok(indexCss.includes('.theme-light:not(.theme-high-contrast) [class*="bg-white/["]'), 'Light mode must handle Tailwind bg-white/[...] utilities');
});

test('FloatingCapsuleNav active tab text & icons stay white on indigo pill in Light Mode without colliding with Sidebar', () => {
  assert.ok(indexCss.includes('.theme-light:not(.theme-high-contrast) nav[role="tablist"] [aria-selected="true"] svg'), 'Active capsule tab icons must stay white');
  assert.ok(indexCss.includes('.theme-light:not(.theme-high-contrast) nav:not([role="tablist"]) button[data-active="true"]'), 'Sidebar active style must exclude role=tablist');
});

test('High Contrast modes keep expanded div[data-active="true"] cards readable without turning solid white/black', () => {
  assert.ok(indexCss.includes('html:not(.theme-light).theme-high-contrast div[data-active="true"]'), 'Dark HC must style expanded div[data-active="true"] cards cleanly');
  assert.ok(indexCss.includes('.theme-light.theme-high-contrast div[data-active="true"]'), 'Light HC must style expanded div[data-active="true"] cards cleanly');
  assert.ok(!indexCss.includes('html:not(.theme-light).theme-high-contrast [data-active="true"]:not(:hover) *'), 'Dark HC must scope white-bg child color rule to buttons/links, not div containers');
});
