import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const readSrc = (relPath: string) => fs.readFileSync(path.join(rootDir, relPath), 'utf8');

describe('Kerykio Learn — Liquid Glass Regression Fix & Loading Visual Refinement', () => {
  it('Stage 1: LiquidGlassCombobox removes square arrow outline and browser scrollbar', () => {
    const selectTsx = readSrc('src/components/common/LiquidGlassSelect.tsx');
    const comboboxPart = selectTsx.slice(selectTsx.indexOf('export const LiquidGlassCombobox'));
    const css = readSrc('src/index.css');

    assert.match(comboboxPart, /className="liquid-glass-combobox-arrow[^"]*rounded-r-full/);
    assert.match(comboboxPart, /data-fluid-motion="off"\s+aria-label="Rozwiń listę przedmiotów"/);
    assert.match(comboboxPart, /data-fluid-tier="control"\s+className=\{`liquid-glass-select-trigger/);
    assert.match(comboboxPart, /className="overflow-y-auto overscroll-contain no-scrollbar space-y-0\.5"/);
    assert.doesNotMatch(comboboxPart, /formula-scroll space-y-0\.5 pr-0\.5/);
    assert.match(css, /\.liquid-glass-combobox-arrow,[\s\S]*?background:\s*transparent\s*!important/);
  });

  it('Stage 2: Preferred Learning Time picker restores original scroll block with individually animated option tiles', () => {
    const settingsTsx = readSrc('src/components/settings/SettingsView.tsx');
    const engineTs = readSrc('src/utils/fluidMotionEngine.ts');

    assert.match(settingsTsx, /className="time-picker-popover absolute right-0 mt-2 w-44 p-2\.5 rounded-3xl/);
    assert.match(settingsTsx, /className="time-picker-popover-col h-44 overflow-y-auto scroll-smooth space-y-1 no-scrollbar outline-none"/);
    assert.match(settingsTsx, /role="option"[\s\S]*?data-fluid-tier="control"/);
    assert.doesNotMatch(settingsTsx, /py-\[68px\]/);
    assert.match(engineTs, /:not\(\.time-picker-popover\)/);
    assert.match(engineTs, /:not\(\.time-picker-popover-col\)/);
  });

  it('Stage 3: Pointer-following glow is focused (64px) and free of Light Theme hollow purple ring', () => {
    const css = readSrc('src/index.css');

    assert.match(css, /--fm-glow-radius:\s*64px;/);
    assert.doesNotMatch(css, /rgba\(255,\s*255,\s*255,\s*calc\(0\.75\s*\*\s*var\(--fm-glow,\s*0\)\)\)/);
    assert.match(
      css,
      /html\.theme-light:not\(\.theme-high-contrast\)[\s\S]*?rgba\(79,\s*70,\s*229,\s*calc\(0\.085\s*\*\s*var\(--fm-glow,\s*0\)\)\)/
    );
  });

  it('Stage 4: Global switches route Fluid Motion to rounded track without rectangular label backing', () => {
    const engineTs = readSrc('src/utils/fluidMotionEngine.ts');
    const css = readSrc('src/index.css');

    assert.match(engineTs, /label:has\(input\[type="checkbox"\]:not\(\.settings-switch-peer\)\)/);
    assert.match(engineTs, /!el\.classList\.contains\('settings-switch-track'\)/);
    assert.match(engineTs, /origin\.closest<HTMLElement>\('label:has\(\.settings-switch-track\)'\)/);
    assert.match(css, /label:has\(input\[type="checkbox"\]:not\(\.settings-switch-peer\)\),/);
    assert.match(css, /\.settings-switch-peer:focus-visible \+ \.settings-switch-track/);
  });

  it('Additional Stage: Boot splash uses opaque theme background and Liquid Glass card without altering init logic', () => {
    const html = readSrc('index.html');
    const appTsx = readSrc('src/App.tsx');

    assert.match(html, /background-color:\s*#070b14;/);
    assert.match(html, /html\[data-boot-theme="light"\][\s\S]*?background-color:\s*#eef2f7;/);
    assert.match(html, /class="kerykio-boot-card"/);
    assert.match(appTsx, /if \(authState === 'AUTHENTICATING'\)/);
    assert.match(appTsx, /Wczytywanie profilu\.\.\./);
  });
});
