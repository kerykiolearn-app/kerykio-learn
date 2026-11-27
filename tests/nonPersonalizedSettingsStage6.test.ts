import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Stage 6: Settings Availability Restoration & Layering Isolation', async (t) => {
  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  const settingsSrc = fs.readFileSync(path.join(root, 'src', 'components', 'settings', 'SettingsView.tsx'), 'utf8');

  await t.test('1. App.tsx passes isPersonalized={isPersonalizedSession} to SettingsView and avoids persisting settings in Non-Personalized Mode', () => {
    const idx = appSrc.indexOf('<SettingsView');
    assert.ok(idx !== -1, 'App.tsx must render <SettingsView');
    const snippet = appSrc.slice(idx, idx + 420);
    assert.ok(snippet.includes('isPersonalized={isPersonalizedSession}'), 'SettingsView must receive isPersonalizedSession');
    assert.ok(
      appSrc.includes('if (typeof window === \'undefined\' || !isPersonalizedSession) return;\n    try {\n      localStorage.setItem(getSettingsStorageKey(account)'),
      'App.tsx must guard localStorage persistence for settings behind isPersonalizedSession'
    );
  });

  await t.test('2. SettingsView opens directly on unlocked appearance section in Non-Personalized Mode and computes isLockedByMode centrally', () => {
    assert.ok(
      settingsSrc.includes("const LOCKED_SECTIONS: SettingsSection[] = ['personalization', 'memory', 'security', 'notifications'];") &&
        settingsSrc.includes('const isLockedByMode = isPersonalized === false || !isProfilePersonalized(profile) || isNonPersonalizedMode();') &&
        settingsSrc.includes("isLockedByMode ? 'appearance' : 'personalization'"),
      'SettingsView must open on unlocked appearance section when locked by mode and preserve personalization in Personalized Mode'
    );
    assert.ok(
      settingsSrc.includes('badge: isLockedByMode ? undefined : `${memories.length}`'),
      'Memory badge count must be hidden in capsule navigation when locked by mode'
    );
  });

  await t.test('3. Top FloatingCapsuleNav & close button stay clickable above main (z-30 > z-10) without blocking overlay', () => {
    assert.ok(
      settingsSrc.includes('<div className="absolute top-0 inset-x-0 z-30 pointer-events-none px-3 sm:px-6 pt-3 sm:pt-4">'),
      'Floating top navigation header must keep z-30 positioning'
    );
    assert.ok(
      settingsSrc.includes('<main className="flex-1 w-full h-full min-h-0 overflow-y-auto px-3 sm:px-6 pt-20 sm:pt-24 pb-12 relative z-10">'),
      'Scrollable main content must sit on z-10 beneath the z-30 floating header'
    );
    assert.ok(
      !settingsSrc.includes('<div className="absolute inset-0 z-30 flex flex-col items-center justify-center'),
      'Full-viewport z-30 blocking overlay must be removed so FloatingCapsuleNav and close button are never blocked'
    );
    assert.ok(
      settingsSrc.includes('isCurrentSectionLocked ? (') && settingsSrc.includes('<PersonalizationLockCard'),
      'Locked sections must render centered PersonalizationLockCard instead of blurred DOM forms'
    );
  });

  await t.test('4. Fabricated fallback data (Piotr, IT, Klasa 3, 17 lat, 7 paź 2026) is removed and appearance/accessibility remain active', () => {
    for (const fakeToken of ["'Piotr'", "'Klasa 3'", "'17 lat'", "'7 paź 2026'"]) {
      assert.ok(!settingsSrc.includes(fakeToken), `SettingsView must not contain fabricated fallback ${fakeToken}`);
    }
    assert.ok(
      settingsSrc.includes("activeSection === 'appearance'") && settingsSrc.includes("activeSection === 'accessibility'"),
      'Appearance and Accessibility sections must remain unlocked and functional'
    );
    assert.ok(
      settingsSrc.includes("const handleSaveAccount = async (e: React.FormEvent) => {\n    e.preventDefault();\n    if (isLockedByMode) return;") &&
        settingsSrc.includes("const handleUpdateTutor = (patch: Partial<TutorSettings>) => {\n    if (isLockedByMode) return;") &&
        settingsSrc.includes("const handleUpdatePersonalization = (patch: Partial<PersonalizationPreferences>) => {\n    if (isLockedByMode) return;"),
      'Profile/tutor/personalization/account mutation handlers must guard against writes when locked'
    );
  });
});
