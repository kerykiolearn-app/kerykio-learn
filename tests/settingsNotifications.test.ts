import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const settingsViewPath = path.join(rootDir, 'src', 'components', 'settings', 'SettingsView.tsx');
const notificationServicePath = path.join(rootDir, 'src', 'services', 'notificationService.ts');
const settingsViewSource = fs.readFileSync(settingsViewPath, 'utf8');
const notificationServiceSource = fs.readFileSync(notificationServicePath, 'utf8');

const notifStart = settingsViewSource.indexOf("activeSection === 'notifications'");
const appearanceStart = settingsViewSource.indexOf("activeSection === 'appearance'");
assert.ok(notifStart !== -1 && appearanceStart > notifStart);
const notifSection = settingsViewSource.slice(notifStart, appearanceStart);

test('Settings Notifications (Stage 6): 1. Browser notifications show honest permission states and hide Test when denied', () => {
  assert.ok(
    notifSection.includes('isGranted') &&
      notifSection.includes('isDenied') &&
      notifSection.includes('isUnsupported'),
    'Browser notifications should distinguish granted, denied, default, and unsupported states'
  );
  assert.ok(
    notifSection.includes('{isGranted && (') && notifSection.includes('Przetestuj'),
    'Test notification button should only be shown when permission is granted'
  );
});

test('Settings Notifications (Stage 6): 2. Checkboxes use circular Liquid Glass controls with screen-reader support', () => {
  assert.ok(
    notifSection.includes('aria-label="Przypomnienie o codziennej nauce"') &&
      notifSection.includes('aria-label="Przypomnienia o terminach celów"') &&
      notifSection.includes('w-6 h-6 rounded-full border flex items-center justify-center'),
    'Reminder checkboxes should be circular Liquid Glass controls with accessible labels'
  );
});

test('Settings Notifications (Stage 6): 3. Sound FX switch has active fill, removes test buttons, and uses 1% volume slider with 1s preview', () => {
  assert.ok(
    notifSection.includes('settings-switch-peer') && notifSection.includes('settings-switch-track'),
    'Sound FX switch should use settings-switch-peer and settings-switch-track'
  );
  assert.ok(
    !notifSection.includes('Test dźwięku swish') && !notifSection.includes('Test ukończenia etapu'),
    'Test Sounds and Test Stage Completion buttons should be removed'
  );
  assert.ok(
    notifSection.includes('step="0.01"') &&
      notifSection.includes('soundPreviewTimerRef') &&
      notifSection.includes('onPointerUp'),
    'Volume slider should use 1% increments (step="0.01") and immediate preview on stop/release'
  );
});

test('Settings Notifications (Stage 6): 4. Liquid Glass time picker and learning days without green dot', () => {
  assert.ok(
    notifSection.includes('isTimePickerOpen') &&
      notifSection.includes('aria-label="Wybierz preferowaną godzinę nauki"') &&
      !notifSection.includes('type="time"'),
    'Time picker should use Liquid Glass capsule trigger and smooth expanded selection instead of abrupt native input'
  );
  assert.ok(
    notificationServiceSource.includes('settings.reminderTime'),
    'notificationService.checkDailyReminder should consume reminderTime'
  );
  assert.ok(
    !notifSection.includes('bg-emerald-400 inline-block animate-pulse'),
    'Unnecessary green dot on learning days per week should be removed'
  );
});

test('Stage 8 — App lifecycle wiring & hour-boundary reminder window in notificationService', () => {
  const appSource = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
  assert.ok(
    appSource.includes('notificationService.checkDailyReminder(settings.notificationSettings, stats.todayMinutes)'),
    'App.tsx must invoke notificationService.checkDailyReminder on the notification lifecycle interval'
  );
  assert.ok(
    notificationServiceSource.includes('const currentTotalMin = currentHour * 60 + currentMin;') &&
      notificationServiceSource.includes('diff <= 15 || diff >= 24 * 60 - 15'),
    'checkDailyReminder should compare minute-of-day across hour and midnight boundaries'
  );
});
