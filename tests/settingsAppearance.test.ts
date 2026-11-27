import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const settingsViewPath = path.join(rootDir, 'src', 'components', 'settings', 'SettingsView.tsx');
const indexCssPath = path.join(rootDir, 'src', 'index.css');
const settingsViewSource = fs.readFileSync(settingsViewPath, 'utf8');
const indexCssSource = fs.readFileSync(indexCssPath, 'utf8');

const appStart = settingsViewSource.indexOf("activeSection === 'appearance'");
const a11yStart = settingsViewSource.indexOf("activeSection === 'accessibility'");
assert.ok(appStart !== -1 && a11yStart > appStart);
const appearanceSection = settingsViewSource.slice(appStart, a11yStart);

test('Settings Appearance (Stage 7): 1. Theme and font size use capsule Liquid Glass controls and remove WCAG AAA claim on toggle', () => {
  assert.ok(
    appearanceSection.includes('Ciemny (Deep Space)') &&
      appearanceSection.includes('Jasny') &&
      appearanceSection.includes('Systemowy') &&
      appearanceSection.includes('settings-capsule-pill'),
    'Theme options should use Liquid Glass capsule controls'
  );
  assert.ok(
    appearanceSection.includes('Mała') &&
      appearanceSection.includes('Średnia') &&
      appearanceSection.includes('Duża'),
    'Font size options should all be preserved'
  );
  assert.ok(
    !appearanceSection.includes('WCAG AAA'),
    'Contrast toggle must not claim WCAG AAA compliance'
  );
});

test('Settings Appearance (Stage 7): 2. High contrast preserves outline icons (no forced fill on *)', () => {
  assert.ok(
    !indexCssSource.includes('fill: #000000 !important') &&
      !indexCssSource.includes('fill: #facc15 !important') &&
      !indexCssSource.includes('fill: #ffffff !important'),
    'High contrast wildcard rules must not force solid fill on outline icons'
  );
  assert.ok(
    indexCssSource.includes('.theme-high-contrast svg[fill="none"]'),
    'Outline SVGs (including question-mark circles) must preserve fill: none in high contrast'
  );
});

test('Settings Appearance (Stage 7): 3. Light theme preserves readable white text on active saturated capsules and clear focus/disabled states', () => {
  assert.ok(
    indexCssSource.includes('.theme-light:not(.theme-high-contrast) .option-selected-saturated *') &&
      indexCssSource.includes('.theme-light button:disabled') &&
      indexCssSource.includes('.theme-light:not(.theme-high-contrast) button:focus-visible'),
    'Light theme should protect active capsule text contrast, disabled opacity, and focus-visible outlines'
  );
});

test('Settings Appearance (Stage 9): 4. Live system theme listener, font-size classes, and outline-icon High Contrast verification', () => {
  const appSource = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
  const themeUtilsSource = fs.readFileSync(path.join(rootDir, 'src/utils/themeUtils.ts'), 'utf8');

  assert.ok(
    appSource.includes("settings.theme === 'auto'") &&
      appSource.includes("mql.addEventListener('change', handleSystemThemeChange)"),
    'App.tsx must listen for live prefers-color-scheme changes when theme is auto (Systemowy)'
  );
  assert.ok(
    themeUtilsSource.includes("root.classList.add('theme-light')") &&
      themeUtilsSource.includes("root.classList.add('dark')"),
    'applyThemeWithTransitionFreeze must atomically toggle theme-light and dark classes'
  );
  assert.ok(
    indexCssSource.includes('html.font-size-small') &&
      indexCssSource.includes('html.font-size-standard') &&
      indexCssSource.includes('html.font-size-large'),
    'index.css must define small, standard, and large font-size scales'
  );
  assert.ok(
    !/\.theme-high-contrast[^}]*fill:\s*(?:#[0-9a-fA-F]+|currentColor)\s*!important/.test(indexCssSource),
    'High contrast CSS must never force opaque fill on outline SVG icons'
  );
});
