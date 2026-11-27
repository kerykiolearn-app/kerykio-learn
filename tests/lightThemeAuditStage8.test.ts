import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const indexCss = fs.readFileSync(path.join(rootDir, 'src/index.css'), 'utf8');

test('Stage 8: Light Theme remaps pale pastel 100/200/300/400 text classes to high-contrast dark tones', () => {
  const requiredPastels = [
    '[class*="text-rose-200"]',
    '[class*="text-indigo-200"]',
    '[class*="text-purple-200"]',
    '[class*="text-emerald-200"]',
    '[class*="text-amber-200"]',
    '[class*="text-cyan-200"]',
    '[class*="text-sky-200"]',
    '[class*="text-blue-200"]',
    '[class*="text-teal-200"]',
  ];

  for (const selector of requiredPastels) {
    assert.ok(
      indexCss.includes(selector),
      `Light Theme CSS must remap ${selector} to dark legible tone`
    );
  }
});

test('Stage 8: White-text protection appears AFTER pastel text remapping and covers translucent accent buttons', () => {
  const pastelIdx = indexCss.indexOf('[class*="text-rose-200"]');
  const accentIdx = indexCss.indexOf('.theme-light:not(.theme-high-contrast) .bg-indigo-600\\/75');
  assert.ok(pastelIdx !== -1 && accentIdx !== -1, 'Both pastel and accent white-text rules must exist');
  assert.ok(
    accentIdx > pastelIdx,
    'White-text protection must appear AFTER pastel text rules in CSS cascade so buttons keep crisp #ffffff text'
  );

  for (const token of [
    '.theme-light:not(.theme-high-contrast) .bg-indigo-600\\/75',
    '.theme-light:not(.theme-high-contrast) .bg-indigo-600\\/70',
    '.theme-light:not(.theme-high-contrast) .bg-indigo-600\\/50',
    '.theme-light:not(.theme-high-contrast) .option-selected-saturated *',
    '.theme-light:not(.theme-high-contrast) .bg-indigo-600\\/75 *',
    '.theme-light:not(.theme-high-contrast) .bg-indigo-600\\/70 *',
    '.theme-light:not(.theme-high-contrast) .bg-indigo-600\\/50 *',
  ]) {
    assert.ok(indexCss.includes(token), `Missing white-text guard selector: ${token}`);
  }
});

test('Stage 8: Light Theme modal scrim uses bright frosted daylight glass instead of muddy dark slate', () => {
  assert.ok(
    indexCss.includes('.theme-light:not(.theme-high-contrast) .fixed.inset-0[class*="bg-slate-950/"]') &&
      indexCss.includes('rgba(226, 232, 240, 0.56)'),
    'Light Theme modal backdrop scrim must use light frosted slate tint'
  );
  assert.ok(
    indexCss.includes('.theme-light:not(.theme-high-contrast) .fixed.inset-0 [class*="bg-slate-900/"]'),
    'Modal inner glass cards should use crisp bright daylight surface'
  );
});
