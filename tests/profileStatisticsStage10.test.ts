import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function readText(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Stage 10.1: ProfileView parent <section> cards are grounded without hover:-translate-y-* lift', () => {
  const profileSrc = readText('src/components/profile/ProfileView.tsx');
  const sectionOpeningTags = profileSrc.match(/<section\b[^>]*>/g) ?? [];
  assert.ok(sectionOpeningTags.length >= 6, 'Expected multiple parent <section> cards in ProfileView.tsx');

  for (const tag of sectionOpeningTags) {
    assert.ok(
      !tag.includes('hover:-translate-y-'),
      `Parent <section> should not lift on hover: ${tag}`
    );
    assert.ok(
      tag.includes('liquid-glass-grounded'),
      `Parent <section> should carry liquid-glass-grounded: ${tag}`
    );
  }

  // Non-interactive selected-subject container spans should stay grounded and not carry hover lift
  const selectedSpanTags = profileSrc.match(/<span\b[^>]*smoked-liquid-glass[^>]*>/g) ?? [];
  assert.ok(selectedSpanTags.length >= 2, 'Expected grounded smoked-liquid-glass <span> badges');
  for (const badge of selectedSpanTags) {
    assert.ok(!badge.includes('hover:-translate-y-'), 'Non-interactive <span> badge should not lift');
    assert.ok(badge.includes('liquid-glass-grounded'), 'Non-interactive <span> badge should be grounded');
  }
});

test('Stage 10.2: Age input uses custom Liquid Glass stepper controls and suppresses native number spin arrows', () => {
  const profileSrc = readText('src/components/profile/ProfileView.tsx');
  const cssSrc = readText('src/index.css');

  assert.ok(profileSrc.includes('handleStepAge'), 'ProfileView should define handleStepAge handler');
  assert.ok(profileSrc.includes('handleAgeInputChange'), 'ProfileView should define handleAgeInputChange handler');
  assert.ok(profileSrc.includes('id="profile-age-input"'), 'Age input should have id="profile-age-input"');
  assert.ok(profileSrc.includes('liquid-number-input'), 'Age input should apply liquid-number-input class');
  assert.ok(profileSrc.includes('aria-label="Zmniejsz wiek"'), 'Decrement button should have Polish aria-label');
  assert.ok(profileSrc.includes('aria-label="Zwiększ wiek"'), 'Increment button should have Polish aria-label');
  assert.ok(profileSrc.includes('Minus'), 'Decrement button should render Minus icon');
  assert.ok(profileSrc.includes('Plus'), 'Increment button should render Plus icon');

  assert.ok(
    cssSrc.includes('input[type="number"].liquid-number-input') &&
      cssSrc.includes('appearance: textfield') &&
      cssSrc.includes('::-webkit-inner-spin-button') &&
      cssSrc.includes('::-webkit-outer-spin-button'),
    'src/index.css should hide native browser number input spin buttons for .liquid-number-input'
  );
});

test('Stage 10.3: MotionConfig reducedMotion, CSS reduced-motion rules, z-index layering, and grounded statistics containers', () => {
  const profileSrc = readText('src/components/profile/ProfileView.tsx');
  const statsSrc = readText('src/components/statistics/StatisticsDashboard.tsx');
  const modalSrc = readText('src/components/statistics/CustomDateRangeModal.tsx');
  const cssSrc = readText('src/index.css');

  // Reduced motion support
  assert.ok(profileSrc.includes('<MotionConfig reducedMotion="user">'), 'ProfileView should wrap content in MotionConfig reducedMotion="user"');
  assert.ok(statsSrc.includes('<MotionConfig reducedMotion="user">'), 'StatisticsDashboard should wrap content in MotionConfig reducedMotion="user"');
  assert.ok(
    cssSrc.includes('@media (prefers-reduced-motion: reduce)') &&
      cssSrc.includes('html.reduced-motion') &&
      cssSrc.includes('transform: none !important;'),
    'src/index.css should disable transforms under prefers-reduced-motion and html.reduced-motion'
  );

  // Z-index & overlay stacking in ProfileView
  assert.ok(profileSrc.includes('z-[80]'), 'Avatar crop modal should sit above all profile HUDs at z-[80]');
  assert.ok(profileSrc.includes('z-[70]'), 'Toast notification should sit at z-[70]');
  assert.ok(profileSrc.includes('z-[60]'), 'Floating unsaved indicator should sit at z-[60]');
  assert.ok(profileSrc.includes('sticky top-0 z-30') && profileSrc.includes('pointer-events-none'), 'Sticky header wrapper should use z-30 and pointer-events-none');

  // Grounded containers across StatisticsDashboard and CustomDateRangeModal
  assert.ok(!statsSrc.includes('hover:-translate-y-'), 'StatisticsDashboard should not use hover:-translate-y-');
  assert.ok(statsSrc.includes('liquid-glass-grounded'), 'StatisticsDashboard should ground parent/static containers');
  assert.ok(modalSrc.includes('liquid-glass-grounded'), 'CustomDateRangeModal card should use liquid-glass-grounded');
});
