import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Settings Personalization & Profile Presentation (Stage 2)', () => {
  const settingsViewPath = path.resolve(process.cwd(), 'src/components/settings/SettingsView.tsx');
  const appPath = path.resolve(process.cwd(), 'src/App.tsx');

  it('1. SettingsView defines onNavigateToTutor prop and handleOpenTutor routing to Tutor AI', () => {
    assert.ok(fs.existsSync(settingsViewPath), 'SettingsView.tsx must exist');
    const settingsCode = fs.readFileSync(settingsViewPath, 'utf-8');

    assert.ok(
      settingsCode.includes('onNavigateToTutor?: () => void;'),
      'SettingsViewProps must declare onNavigateToTutor callback'
    );
    assert.ok(
      settingsCode.includes('const handleOpenTutor = () => {'),
      'SettingsView must implement handleOpenTutor handler'
    );
    assert.ok(
      settingsCode.includes('if (onNavigateToTutor) {') && settingsCode.includes('onNavigateToTutor();'),
      'handleOpenTutor must prioritize onNavigateToTutor over fallback onClose'
    );
  });

  it('2. App.tsx routes onNavigateToTutor to setActiveTab("tutor")', () => {
    assert.ok(fs.existsSync(appPath), 'App.tsx must exist');
    const appCode = fs.readFileSync(appPath, 'utf-8');

    assert.ok(
      appCode.includes("onNavigateToTutor={() => setActiveTab('tutor')}"),
      'App.tsx must bind onNavigateToTutor to setActiveTab("tutor") to fix the routing bug'
    );
  });

  it('3. Profile is rendered in a compact capsule bar with "Witam, [studentName]" and real creation date', () => {
    const settingsCode = fs.readFileSync(settingsViewPath, 'utf-8');

    assert.ok(
      settingsCode.includes('Witam, {studentName}'),
      'Profile bar must present greeting Witam, [studentName]'
    );
    assert.ok(
      settingsCode.includes('Utworzono:'),
      'Profile bar must display account creation label Utworzono:'
    );
    assert.ok(
      settingsCode.includes('creationDateText'),
      'Profile bar must format true account creation date from database/account record'
    );
  });

  it('4. Profile capsule presents field, class and age compactly in the capsule bar', () => {
    const settingsCode = fs.readFileSync(settingsViewPath, 'utf-8');

    assert.ok(
      settingsCode.includes('{fieldLabel}'),
      'Profile bar must display school field (e.g. IT) in a compact capsule tag'
    );
    assert.ok(
      settingsCode.includes('{gradeLabel}'),
      'Profile bar must display class/grade compactly'
    );
    assert.ok(
      settingsCode.includes('{ageLabel}'),
      'Profile bar must display age (e.g. 17 lat) compactly'
    );
  });

  it('5. Profile action control uses compact capsule-shaped Liquid Glass button and Tutor button routes correctly', () => {
    const settingsCode = fs.readFileSync(settingsViewPath, 'utf-8');

    assert.ok(
      settingsCode.includes('aria-label="Edytuj profil"'),
      'Profile must have Edytuj profil action control'
    );
    assert.ok(
      settingsCode.includes('settings-capsule-btn'),
      'Action button must use settings-capsule-btn'
    );

    // Ensure Tutor button calls handleOpenTutor
    assert.ok(
      settingsCode.includes('onClick={handleOpenTutor}'),
      'Tutor action buttons must invoke handleOpenTutor'
    );
  });
});
