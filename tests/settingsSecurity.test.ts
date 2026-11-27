import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const settingsViewPath = path.join(rootDir, 'src', 'components', 'settings', 'SettingsView.tsx');
const settingsViewSource = fs.readFileSync(settingsViewPath, 'utf8');

test('Settings Security & Privacy (Stage 5): 1. Removes obsolete PBKDF2 and raw filesystem path from Security UI', () => {
  const securityStart = settingsViewSource.indexOf("activeSection === 'security'");
  const notificationsStart = settingsViewSource.indexOf("activeSection === 'notifications'");
  assert.ok(securityStart !== -1 && notificationsStart > securityStart);
  const securitySection = settingsViewSource.slice(securityStart, notificationsStart);

  assert.ok(
    !securitySection.includes('PBKDF2'),
    'Obsolete PBKDF2 password hashing description should be removed from Security UI'
  );
  assert.ok(
    !securitySection.includes('backend_data/users'),
    'Internal filesystem path backend_data/users should not be exposed in Security UI'
  );
});

test('Settings Security & Privacy (Stage 5): 2. Accurately describes passwordless User ID identity and local/server isolation', () => {
  const securityStart = settingsViewSource.indexOf("activeSection === 'security'");
  const notificationsStart = settingsViewSource.indexOf("activeSection === 'notifications'");
  const securitySection = settingsViewSource.slice(securityStart, notificationsStart);

  assert.ok(
    securitySection.includes('Bezhasłowa tożsamość (User ID)') &&
      securitySection.includes('Mam już konto'),
    'Security UI should describe the passwordless User ID identity model and account restore option'
  );
  assert.ok(
    securitySection.includes('Izolacja i synchronizacja konta') &&
      securitySection.includes('Bearer'),
    'Security UI should describe local and backend isolation with Bearer token'
  );
});

test('Settings Security & Privacy (Stage 5): 3. All 4 data management actions preserve handlers and state honest scopes', () => {
  const securityStart = settingsViewSource.indexOf("activeSection === 'security'");
  const notificationsStart = settingsViewSource.indexOf("activeSection === 'notifications'");
  const securitySection = settingsViewSource.slice(securityStart, notificationsStart);

  assert.ok(securitySection.includes('onClick={handleClearCache}'));
  assert.ok(securitySection.includes('onClick={handleClearLocalData}'));
  assert.ok(securitySection.includes('onClick={handleClearCloudData}'));
  assert.ok(securitySection.includes('onClick={handleMasterResetApp}'));

  assert.ok(
    settingsViewSource.includes('Cache Storage w przeglądarce') &&
      settingsViewSource.includes('Dane zsynchronizowane na serwerze nie zostaną usunięte') &&
      settingsViewSource.includes('/api/user/data/clear'),
    'Data deletion handlers should accurately describe their real local vs server scope'
  );
});
