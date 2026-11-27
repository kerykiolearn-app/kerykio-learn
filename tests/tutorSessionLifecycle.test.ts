import test from 'node:test';
import assert from 'node:assert/strict';

// Set up mock window & localStorage for Node test runner
const mockStorage: Record<string, string> = {};
(globalThis as any).window = {
  addEventListener: () => {},
  removeEventListener: () => {},
  navigator: { onLine: true },
  location: { host: 'localhost:5173', protocol: 'https:', hostname: 'localhost' }
};
(globalThis as any).localStorage = {
  get length() { return Object.keys(mockStorage).length; },
  key: (i: number) => Object.keys(mockStorage)[i] ?? null,
  getItem: (k: string) => mockStorage[k] ?? null,
  setItem: (k: string, v: string) => { mockStorage[k] = String(v); },
  removeItem: (k: string) => { delete mockStorage[k]; },
  clear: () => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
  }
};

const { tutorService } = await import('../src/services/tutorService.ts');

test('Tutor Session Lifecycle: 1-minute buffer + 10-minute background retention', () => {
  tutorService.reset();
  const sessionId = tutorService.startLiveSession('Trygonometria', 'Matematyka', true);

  // Initial state: not paused
  assert.equal(tutorService.isPaused(), false);
  assert.equal(tutorService.getSession().sessionId, sessionId);

  // If no user messages yet, pausing does not lock empty session
  tutorService.pauseSession();
  assert.equal(tutorService.isPaused(), false, 'Session without user messages should not enter grace pause');

  // User adds message
  tutorService.addMessage('user', 'Wyjaśnij mi twierdzenie sinusów');
  tutorService.addMessage('tutor', 'Twierdzenie sinusów mówi o proporcjach boków do sinusów kątów...');

  // User pauses session (says goodbye, turns off mic, or navigates away)
  tutorService.pauseSession();
  assert.equal(tutorService.isPaused(), true);
  assert.ok(tutorService.getPausedAt()! > 0);
  assert.ok(tutorService.getGraceEndsAt()! > tutorService.getPausedAt()!);

  const session = tutorService.getSession();
  assert.equal(session.messages.length, 2);
  assert.equal(session.messages[0].text, 'Wyjaśnij mi twierdzenie sinusów');

  // Re-activating microphone cancels the countdown
  tutorService.resumeSession();
  assert.equal(tutorService.isPaused(), false);
  assert.equal(tutorService.getPausedAt(), null);
  assert.equal(tutorService.getGraceEndsAt(), null);

  // Context remains completely preserved
  assert.equal(tutorService.getSession().messages.length, 2);
  assert.equal(tutorService.getSession().sessionId, sessionId);

  // Ending session manually archives immediately
  tutorService.endLiveSession();
  assert.equal(tutorService.getSession().messages.length, 0);
  assert.notEqual(tutorService.getSession().sessionId, sessionId);
});
