import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const settingsSource = fs.readFileSync(path.join(rootDir, 'src/components/settings/SettingsView.tsx'), 'utf8');
const indexCssSource = fs.readFileSync(path.join(rootDir, 'src/index.css'), 'utf8');

const accessibilityStart = settingsSource.indexOf("activeSection === 'accessibility'");
const accessibilitySection = settingsSource.slice(accessibilityStart, settingsSource.indexOf('settingsStatusNotice', accessibilityStart));

test('Settings Accessibility (Stage 10): 1. Honest WCAG 2.2 AA compliance statements without overstated AAA or 7:1 claims', () => {
  assert.ok(accessibilitySection.includes('WCAG 2.2'), 'Should reference WCAG 2.2');
  assert.ok(accessibilitySection.includes('AA'), 'Should accurately describe WCAG 2.2 AA level');
  assert.ok(!accessibilitySection.includes('AAA'), 'Must not claim unverified WCAG AAA certification');
  assert.ok(!accessibilitySection.includes('7:1'), 'Must not claim unverified 7:1 AAA contrast ratio');
});

test('Settings Accessibility (Stage 10): 2. Pure Polish motion toggle labels without "Deleted Motion" phrasing', () => {
  assert.ok(accessibilitySection.includes('>Wyłącz animacje<'), 'Should display clean Polish label "Wyłącz animacje"');
  assert.ok(!accessibilitySection.includes('Deleted Motion'), 'Must not display broken English phrase "Deleted Motion"');
  assert.ok(
    accessibilitySection.includes('role="switch"') && accessibilitySection.includes('aria-checked='),
    'Accessibility toggles should expose switch role and aria-checked state'
  );
  assert.ok(
    indexCssSource.includes('.deleted-motion') && indexCssSource.includes('.reduced-motion'),
    'CSS should support both reduced-motion and full animation disabling (.deleted-motion)'
  );
});

test('Settings Accessibility (Stage 10): 3. AI Gateway status reflects real states instead of false green fallback', () => {
  assert.ok(
    accessibilitySection.includes("apiStatus.status === 'online'") &&
      accessibilitySection.includes("apiStatus.status === 'ok'"),
    'Gateway status check must recognize both "online" (from /api/health) and "ok"'
  );
  assert.ok(accessibilitySection.includes('Trwa łączenie'), 'Should render connecting state for checking');
  assert.ok(accessibilitySection.includes('Brak połączenia'), 'Should render disconnected state on failure/offline');
  assert.ok(accessibilitySection.includes('Aktywna ('), 'Should render active model state when online with key');
  assert.ok(accessibilitySection.includes('Połączono ('), 'Should render connected state when online without key');
  assert.ok(
    !accessibilitySection.includes(": 'Połączono'"),
    'Must not fall back to fake "Połączono" when gateway check fails'
  );
});
