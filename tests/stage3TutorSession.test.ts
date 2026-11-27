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
const { voiceService } = await import('../src/services/voiceService.ts');

test('STAGE 3 — Tutor Maya Session Lifecycle, Resumption & 10-Minute Retention', async (t) => {
  await t.test('1. Fresh Session vs Resumable Session detection (Rozdział 7)', () => {
    tutorService.reset();

    // 1.1 Początkowy stan: nowa sesja bez wiadomości użytkownika nie jest wznawialna
    assert.strictEqual(tutorService.isResumableSession(), false, 'Pusta sesja nie powinna być wznawialna');

    // 1.2 Sesja tylko z powitaniem Mayi (brak wiadomości ucznia) nadal NIE jest wznawialna
    const sessId = tutorService.startLiveSession('Matematyka', 'Fizyka', false);
    tutorService.addMessage('tutor', 'Cześć! O czym porozmawiamy?');
    assert.strictEqual(tutorService.isResumableSession(), false, 'Sesja tylko z powitaniem nie blokuje nowego powitania');

    // 1.3 Dopiero po rzeczywistej wypowiedzi ucznia sesja staje się aktywnym dialogiem do wznowienia
    tutorService.addMessage('user', 'Wyjaśnij mi pojęcie wektora');
    assert.strictEqual(tutorService.isResumableSession(), true, 'Sesja z wypowiedzią ucznia jest wznawialna');
  });

  await t.test('2. 10-minute Grace Period & Session Suspension (Rozdział 8)', () => {
    tutorService.reset();
    tutorService.startLiveSession('Informatyka', 'Programowanie', true);
    tutorService.addMessage('user', 'Czym jest rekurencja?');
    tutorService.addMessage('tutor', 'Rekurencja to technika, w której funkcja wywołuje samą siebie...');

    // Użytkownik wychodzi z Tutora (nawigacja do Czatu lub Nauki)
    tutorService.pauseSession();
    assert.strictEqual(tutorService.isPaused(), true, 'Sesja powinna zostać oznaczona jako wstrzymana');
    assert.ok(tutorService.getPausedAt()! > 0, 'Powinien być zapisany znacznik czasu wstrzymania');

    // W oknie 10 minut sesja jest wznawialna
    assert.strictEqual(tutorService.isResumableSession(), true, 'Sesja w oknie 10 min jest wznawialna');

    // Wznowienie sesji usuwa flagę pauzy
    tutorService.resumeSession();
    assert.strictEqual(tutorService.isPaused(), false, 'Wznowienie powinno usunąć pauzę');
    assert.strictEqual(tutorService.getPausedAt(), null, 'Wznowienie powinno wyczyścić pausedAt');
  });

  await t.test('3. Session Expiration after 10 minutes (Rozdział 8)', () => {
    tutorService.reset();
    tutorService.startLiveSession('Chemia', 'Chemia organiczna', true);
    tutorService.addMessage('user', 'Co to są węglowodory?');
    tutorService.addMessage('tutor', 'Węglowodory to związki węgla i wodoru...');

    tutorService.pauseSession();

    // Symulacja upływu 10 minut i 1 sekundy (601 000 ms)
    const oldPausedAt = Date.now() - (10 * 60 * 1000 + 1000);
    const rawSession = tutorService.getSession();
    rawSession.pausedAt = oldPausedAt;
    (tutorService as any).session = rawSession;

    // Po 10 minutach sesja jest przeterminowana i nie powinna być wznawialna
    assert.strictEqual(tutorService.isResumableSession(), false, 'Sesja starsza niż 10 min musi być uznana za wygasłą');
  });

  await t.test('4. Explicit Session Termination (Rozdział 7 & 8)', () => {
    tutorService.reset();
    const oldId = tutorService.startLiveSession('Biologia', 'Genetyka', true);
    tutorService.addMessage('user', 'Wyjaśnij mitozę');
    tutorService.addMessage('tutor', 'Mitoza to proces podziału komórki...');

    // Użytkownik klika "Zakończ sesję"
    const archived = tutorService.endLiveSession();
    assert.strictEqual(archived.sessionId, oldId);

    // Po jawnym zakończeniu sesja nie jest wznawialna — kolejne wejście zaczyna nową sesję
    assert.strictEqual(tutorService.isResumableSession(), false, 'Zakończona sesja nie może być wznawialna');
    assert.notStrictEqual(tutorService.getSession().sessionId, oldId, 'Nowa sesja musi mieć nowe unikalne ID');
    assert.strictEqual(tutorService.getSession().messages.length, 0, 'Nowa sesja ma pustą listę wiadomości');
  });

  await t.test('5. VoiceService Background Suspension & Pause/Resume Preservation', () => {
    voiceService.clearQueue();

    // Symulacja kolejki mowy
    voiceService.enqueueSentence('Pierwsze zdanie wyjaśnienia.');
    voiceService.enqueueSentence('Drugie zdanie wyjaśnienia.');

    // Zawieszenie w tle (nawigacja do innego widoku)
    voiceService.suspendForBackground();
    assert.strictEqual(voiceService.getIsPaused(), true, 'Mowa powinna zostać wstrzymana');
    assert.strictEqual(voiceService.getIsListening(), false, 'Mikrofon nie powinien nasłuchiwać w tle');

    // Kolejka wypowiedzi NIE została wyzerowana
    assert.ok(voiceService.hasPausedSpeech(), 'Stan zapauzowanej mowy powinien być zapamiętany');

    voiceService.clearQueue();
  });
});
