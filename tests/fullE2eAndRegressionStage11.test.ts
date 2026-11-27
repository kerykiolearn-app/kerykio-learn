import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

// Mock środowiska przeglądarkowego dla usług klienta
const mockStorage: Record<string, string> = {};
(globalThis as any).window = {
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => true,
  isSecureContext: true,
  navigator: { onLine: true },
  location: { host: 'localhost:5173', protocol: 'https:', hostname: 'localhost' }
};
if (typeof (globalThis as any).CustomEvent === 'undefined') {
  (globalThis as any).CustomEvent = class CustomEvent {
    type: string;
    detail: any;
    constructor(type: string, init?: { detail?: any }) {
      this.type = type;
      this.detail = init?.detail;
    }
  };
}
(globalThis as any).localStorage = {
  get length() {
    return Object.keys(mockStorage).length;
  },
  key: (i: number) => Object.keys(mockStorage)[i] ?? null,
  getItem: (k: string) => mockStorage[k] ?? null,
  setItem: (k: string, v: string) => {
    mockStorage[k] = String(v);
  },
  removeItem: (k: string) => {
    delete mockStorage[k];
  },
  clear: () => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
  }
};

const {
  kerykioApiPlugin,
  deduplicateConversationHistory,
  buildKerykioLearnLiveFallbackResponse
} = await import('../viteKerykioPlugin.ts');
const { tutorService } = await import('../src/services/tutorService.ts');
const { setSessionMode } = await import('../src/services/modeIsolation.ts');
const { buildUnifiedHistoryFeed } = await import('../src/utils/unifiedHistory.ts');
const { resolveTutorSessionIdentity } = await import('../src/utils/tutorSessionIdentity.ts');
const { isTranscriptEchoOfMaya } = await import('../src/services/voiceService.ts');
const { createLipSyncState, computeLipSyncMorphTargets } = await import('../src/utils/tutor3dLipSync.ts');

async function startPluginHttpServer(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  let middleware: ((req: any, res: any, next: () => void) => void) | null = null;
  const plugin = kerykioApiPlugin();
  (plugin as any).configureServer({
    middlewares: {
      use: (fn: any) => {
        middleware = fn;
      }
    }
  });
  assert.ok(middleware, 'Middleware kerykioApiPlugin powinien zostać zarejestrowany');

  const server = http.createServer((req, res) => {
    middleware!(req, res, () => {
      res.statusCode = 404;
      res.end('Not found');
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      })
  };
}

test('STAGE 11 — Full E2E & Cross-Stage Regression Suite (Stages 1–10)', async (t) => {
  await t.test('1. E2E HTTP backend: przełączanie trybu Language Practice, blokada silnika 409, walidacja i reset do Standard Maya', async () => {
    const srv = await startPluginHttpServer();
    const userHeader = { 'Content-Type': 'application/json', 'x-guest-session-id': 'guest_e2e_stage11_user' };

    try {
      // 1a. Reset początkowy na STANDARD_MAYA
      const initModeRes = await fetch(`${srv.baseUrl}/api/tutor/maya/mode`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({ agentMode: 'STANDARD_MAYA' })
      });
      assert.strictEqual(initModeRes.status, 200);
      const initModeJson = await initModeRes.json();
      assert.strictEqual(initModeJson.agentMode, 'STANDARD_MAYA');
      assert.strictEqual(initModeJson.engineLocked, false);

      // 1b. Włączenie MAYA_LANGUAGE_PRACTICE blokuje zmianę silnika (409)
      const lpRes = await fetch(`${srv.baseUrl}/api/tutor/maya/mode`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({ agentMode: 'MAYA_LANGUAGE_PRACTICE', previousEngine: 'kerykio' })
      });
      assert.strictEqual(lpRes.status, 200);
      const lpJson = await lpRes.json();
      assert.strictEqual(lpJson.agentMode, 'MAYA_LANGUAGE_PRACTICE');
      assert.strictEqual(lpJson.agentDisplayName, 'Maya Language Practice Tutor');
      assert.strictEqual(lpJson.engineLocked, true);
      assert.strictEqual(lpJson.preservedStandardEngine, 'kerykio');

      const blockedEngineRes = await fetch(`${srv.baseUrl}/api/tutor/engine`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({ engine: 'elevenlabs', explicitEngineChange: true })
      });
      assert.strictEqual(blockedEngineRes.status, 409);
      const blockedJson = await blockedEngineRes.json();
      assert.strictEqual(blockedJson.error, 'ENGINE_LOCKED_IN_LANGUAGE_PRACTICE');

      // 1c. Niepoprawny agentMode na /api/tutor/maya/session zwraca 400
      const spoofedSessionRes = await fetch(`${srv.baseUrl}/api/tutor/maya/session`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({ agentMode: 'SPOOFED_AGENT_MODE' })
      });
      assert.strictEqual(spoofedSessionRes.status, 400);
      const spoofedJson = await spoofedSessionRes.json();
      assert.strictEqual(spoofedJson.error, 'INVALID_AGENT_MODE');

      // 1d. Próba uruchomienia standardowej sesji w trakcie aktywnego trybu Language Practice jest odrzucana (409)
      const mismatchSessionRes = await fetch(`${srv.baseUrl}/api/tutor/maya/session`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({ agentMode: 'STANDARD_MAYA' })
      });
      assert.strictEqual(mismatchSessionRes.status, 409);

      // 1e. Przywrócenie STANDARD_MAYA zwalnia blokadę i pozwala na ponowną zmianę silnika
      const restoreRes = await fetch(`${srv.baseUrl}/api/tutor/maya/mode`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({ agentMode: 'STANDARD_MAYA' })
      });
      assert.strictEqual(restoreRes.status, 200);

      const allowedEngineRes = await fetch(`${srv.baseUrl}/api/tutor/engine`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({ engine: 'elevenlabs', explicitEngineChange: true })
      });
      assert.strictEqual(allowedEngineRes.status, 200);
    } finally {
      await srv.close();
    }
  });

  await t.test('2. E2E Lip-Sync 3D + KerykioLearn Live (echo, naturalna rozmowa, anty-powtórzenia)', () => {
    // 2a. Echo powitania UI odrzucane, prawdziwe przywitanie zachowane
    assert.strictEqual(
      isTranscriptEchoOfMaya('Cześć, Kacper! Jak się masz? O czym chciałbyś dzisiaj porozmawiać?', [
        'Cześć, Kacper! Jak się masz? O czym chciałbyś dzisiaj porozmawiać lub co wytłumaczyć?'
      ]),
      true
    );
    assert.strictEqual(
      isTranscriptEchoOfMaya('Cześć Maya', [
        'Cześć, Kacper! Jak się masz? O czym chciałbyś dzisiaj porozmawiać lub co wytłumaczyć?'
      ]),
      false
    );

    const greetingReply = buildKerykioLearnLiveFallbackResponse('Cześć, Maja', {
      userProfile: { preferredName: 'Kacper' }
    });
    assert.ok(greetingReply && greetingReply.length > 5);

    const mixedHelpReply = buildKerykioLearnLiveFallbackResponse(
      'Cześć, czy możesz mi coś wytłumaczyć?',
      { userProfile: { preferredName: 'Kacper' } }
    );
    assert.ok(mixedHelpReply && mixedHelpReply.includes('Kacper'));

    const deduped = deduplicateConversationHistory(
      [
        { sender: 'assistant', text: 'Cześć! O czym porozmawiamy?' },
        { sender: 'assistant', text: 'Cześć! O czym porozmawiamy?' },
        { sender: 'user', text: 'Pomóż mi z pochodnymi' }
      ],
      'Pomóż mi z pochodnymi'
    );
    assert.strictEqual(deduped.length, 1);

    // 2b. Lip-sync 3D poprawnie domyka wargi na bilabialnych i nie dopuszcza do nienaturalnego nakładania dolnej wargi
    const lipState = createLipSyncState();
    let bilabialFrame: any;
    for (let i = 0; i < 12; i++) {
      bilabialFrame = computeLipSyncMorphTargets(
        {
          dt: 0.016,
          nowMs: 100 + i * 16,
          speakingActive: true,
          tutorState: 'speaking',
          rawVol: 0.55,
          bands: { rms: 0.55, low: 0.5, mid: 0.2, high: 0.1 },
          spokenPhrase: 'mama',
          phraseUpdatedAtMs: 50,
          playbackProgress: 0.0
        },
        lipState
      );
    }
    assert.strictEqual(bilabialFrame.viseme, 'BILABIAL');
    assert.ok(bilabialFrame.targets.jawOpen < 0.06);
    assert.ok(
      bilabialFrame.targets.mouthClose <= bilabialFrame.targets.jawOpen * 1.05 + 0.08,
      'Domknięcie warg nigdy nie może unosić dolnej wargi nad górną przy zamkniętej szczęce'
    );
    assert.ok(bilabialFrame.targets.mouthPress >= 0.1 && bilabialFrame.targets.mouthPress <= 0.22);

    // Pauza/cisza w pełni zwalnia rozwarcie ust
    let releaseFrame: any;
    for (let i = 0; i < 40; i++) {
      releaseFrame = computeLipSyncMorphTargets(
        {
          dt: 0.02,
          nowMs: 300 + i * 20,
          speakingActive: false,
          tutorState: 'listening',
          rawVol: 0,
          bands: { rms: 0, low: 0, mid: 0, high: 0 },
          spokenPhrase: '',
          phraseUpdatedAtMs: 50,
          playbackProgress: 1
        },
        lipState
      );
    }
    assert.ok(releaseFrame.targets.jawOpen < 0.02, 'Usta powinny naturalnie opaść po zakończeniu wypowiedzi');
  });

  await t.test('3. E2E Historia, tożsamość sesji i bezpieczeństwo przeładowania w jednym przepływie', () => {
    (globalThis as any).localStorage.clear();
    setSessionMode('PERSONALIZED');
    tutorService.reset();

    // 3a. Sesja standardowej Mayi zapisana przed przełączeniem
    const stdId = tutorService.startLiveSession('', 'Matematyka', false, 'STANDARD_MAYA');
    tutorService.addMessage('user', 'Cześć Maya, wyjaśnij logarytmy');
    tutorService.addMessage('tutor', 'Chętnie! Logarytm to odwrotność potęgowania.');
    tutorService.handleAutoExpireSession();

    // 3b. Sesja Maya Language Practice Tutor przerwana np. przez odświeżenie strony
    const lpId = tutorService.startLiveSession('', '', false, 'MAYA_LANGUAGE_PRACTICE');
    tutorService.addMessage('user', 'Good morning! Can we practice travel vocabulary?');
    tutorService.addMessage('tutor', 'Of course! Where are you planning to travel?');

    const activeSnapshot = tutorService.getSession();
    mockStorage['kerykio_guest_tutor_session_v5'] = JSON.stringify({
      ...activeSnapshot,
      pausedAt: Date.now() - 2_000
    });

    // Symulacja odświeżenia strony
    tutorService.reloadForUser();
    const afterReload = tutorService.getSession();
    assert.strictEqual(afterReload.agentMode, 'STANDARD_MAYA');
    assert.strictEqual(afterReload.tutorIdentity, 'Maya');

    const storedConversations = JSON.parse(mockStorage['kerykio_guest_conversations_v4'] || '[]');
    assert.strictEqual(storedConversations.length, 2);

    const feed = buildUnifiedHistoryFeed({
      conversations: storedConversations,
      helpHistory: [],
      supportHistory: []
    });

    const stdItem = feed.items.find((i) => i.recordId === stdId);
    const lpItem = feed.items.find((i) => i.recordId === lpId);
    assert.ok(stdItem && lpItem);

    assert.strictEqual(stdItem.metadata.tutorIdentity, 'Maya');
    assert.strictEqual(stdItem.metadata.agentMode, 'STANDARD_MAYA');
    assert.strictEqual(lpItem.metadata.tutorIdentity, 'Maya Language Practice Tutor');
    assert.strictEqual(lpItem.metadata.agentMode, 'MAYA_LANGUAGE_PRACTICE');

    // Bezpośrednia kontrola resolveTutorSessionIdentity na obiektach z historii
    assert.strictEqual(resolveTutorSessionIdentity(storedConversations.find((c: any) => c.id === stdId)).tutorIdentity, 'Maya');
    assert.strictEqual(resolveTutorSessionIdentity(storedConversations.find((c: any) => c.id === lpId)).tutorIdentity, 'Maya Language Practice Tutor');

    tutorService.reset();
  });

  await t.test('4. Bezpieczeństwo tajnych kluczy: brak agent_6401m6h42zgze17ammyt3fw0g28j i kluczy API w src/', () => {
    const srcRoot = path.join(process.cwd(), 'src');
    const stack = [srcRoot];
    while (stack.length > 0) {
      const dir = stack.pop()!;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
          const text = fs.readFileSync(full, 'utf8');
          assert.strictEqual(
            text.includes('agent_6401m6h42zgze17ammyt3fw0g28j'),
            false,
            `Zakaz wycieku ID agenta Language Practice w ${full}`
          );
          assert.strictEqual(
            /xi-api-key|sk_live_|sk-[A-Za-z0-9]{30,}/.test(text),
            false,
            `Brak twardo zakodowanych kluczy API w ${full}`
          );
        }
      }
    }
  });
});
