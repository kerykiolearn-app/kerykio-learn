import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Settings Visual Foundation & Typography (Stage 1)', () => {
  const cssPath = path.resolve(process.cwd(), 'src/index.css');
  const settingsViewPath = path.resolve(process.cwd(), 'src/components/settings/SettingsView.tsx');

  it('1. CSS foundation defines stationary Liquid Glass card tokens with transform: none !important', () => {
    assert.ok(fs.existsSync(cssPath), 'src/index.css must exist');
    const css = fs.readFileSync(cssPath, 'utf-8');

    assert.ok(css.includes('.settings-section-card'), 'src/index.css must define .settings-section-card');
    assert.ok(css.includes('.settings-section-card:hover'), 'src/index.css must define hover state for .settings-section-card');
    assert.ok(
      css.includes('transform: none !important;'),
      '.settings-section-card or .settings-row-tile must enforce transform: none !important to keep parent containers stationary'
    );
    assert.ok(css.includes('.settings-row-tile'), 'src/index.css must define .settings-row-tile');
    assert.ok(css.includes('.settings-capsule-btn'), 'src/index.css must define .settings-capsule-btn');
    assert.ok(css.includes('.settings-capsule-pill'), 'src/index.css must define .settings-capsule-pill');
    assert.ok(css.includes('.settings-switch-peer'), 'src/index.css must define .settings-switch-peer');
    assert.ok(css.includes('.settings-switch-track'), 'src/index.css must define .settings-switch-track');
    assert.ok(css.includes('.settings-typography'), 'src/index.css must define .settings-typography');
  });

  it('2. Typography and antialiasing optimizations are configured on body and typography tokens', () => {
    const css = fs.readFileSync(cssPath, 'utf-8');

    assert.ok(
      css.includes('-moz-osx-font-smoothing: grayscale'),
      'body must include -moz-osx-font-smoothing: grayscale for crisp Linux/Firefox and Mac font rendering'
    );
    assert.ok(
      css.includes('text-rendering: optimizeLegibility'),
      'body must include text-rendering: optimizeLegibility for crisp DirectWrite typography'
    );
    assert.ok(
      css.includes('.settings-typography'),
      '.settings-typography must be defined for Settings text rendering'
    );
  });

  it('3. SettingsView parent cards use settings-section-card and remain stationary (no hover:-translate)', () => {
    assert.ok(fs.existsSync(settingsViewPath), 'SettingsView.tsx must exist');
    const settingsCode = fs.readFileSync(settingsViewPath, 'utf-8');

    // Root container must have settings-typography
    assert.ok(
      settingsCode.includes('settings-typography'),
      'SettingsView root container must include settings-typography class'
    );

    // Count occurrences of settings-section-card
    const cardMatches = settingsCode.match(/settings-section-card/g) || [];
    assert.ok(
      cardMatches.length >= 15,
      `Expected at least 15 parent cards with settings-section-card, found ${cardMatches.length}`
    );

    // Ensure none of the settings-section-card elements have hover:-translate-y
    const lines = settingsCode.split('\n');
    lines.forEach((line, index) => {
      if (line.includes('settings-section-card')) {
        assert.ok(
          !line.includes('hover:-translate-y-0.5') && !line.includes('hover:-translate-y-1'),
          `Line ${index + 1} has settings-section-card combined with hover translate: ${line.trim()}`
        );
      }
    });
  });

  it('4. SettingsView row elements use settings-row-tile and capsule buttons for interactive elements', () => {
    const settingsCode = fs.readFileSync(settingsViewPath, 'utf-8');

    const rowTileMatches = settingsCode.match(/settings-row-tile/g) || [];
    assert.ok(
      rowTileMatches.length >= 20,
      `Expected at least 20 rows with settings-row-tile, found ${rowTileMatches.length}`
    );

    const capsuleBtnMatches = settingsCode.match(/settings-capsule-btn/g) || [];
    assert.ok(
      capsuleBtnMatches.length >= 8,
      `Expected at least 8 capsule buttons with settings-capsule-btn, found ${capsuleBtnMatches.length}`
    );

    assert.ok(
      !settingsCode.includes('<main className="h-full min-h-0 rounded-3xl liquid-glass'),
      'SettingsView main content must render seamlessly on the page without an outer floating card wrapper'
    );
    assert.ok(
      settingsCode.includes('absolute top-0 inset-x-0 z-30 pointer-events-none'),
      'SettingsView top navigation bar must be genuinely floating (absolute top-0, pointer-events-none) so scrolled content passes beneath it'
    );
  });
});
