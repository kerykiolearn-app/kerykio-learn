import test from 'node:test';
import assert from 'node:assert/strict';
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

const { tutorService } = await import('../src/services/tutorService.ts');
const { mayaLiveService } = await import('../src/services/mayaLiveService.ts');
const { setSessionMode } = await import('../src/services/modeIsolation.ts');
const { TutorAgentModeStateStore } = await import('../viteKerykioPlugin.ts');

const WORKSPACE_ROOT = process.cwd();

function readWorkspaceFile(relativePath: string): string {
  return fs.readFileSync(path.join(WORKSPACE_ROOT, relativePath), 'utf8');
}

test('STAGE 9 — State Persistence, Reload Safety & Duplicate Connection Protection', async (t) => {
  await t.test('1. Page refresh (reloadForUser) nigdy nie wznawia trybu Language Practice i bezpiecznie archiwizuje przerwaną sesję', () => {
    (globalThis as any).localStorage.clear();
    setSessionMode('PERSONALIZED');
    tutorService.reset();

    // Symulacja sesji Maya Language Practice Tutor zapisanej w pamięci aktywnej przed odświeżeniem strony
    const staleLpSession = {
      sessionId: 'conv-lp-before-refresh',
      isLiveActive: true,
      startTime: Date.now() - 60_000,
      detectedSubject: '',
      detectedTopic: '',
      greetingSpoken: true,
      agentMode: 'MAYA_LANGUAGE_PRACTICE',
      tutorIdentity: 'Maya Language Practice Tutor',
      messages: [
        {
          id: 'm-user-1',
          speaker: 'user',
          text: 'Hello, I want to practice speaking.',
          timestamp: new Date(Date.now() - 30_000).toISOString()
        },
        {
          id: 'm-tutor-1',
          speaker: 'tutor',
          text: 'Sure! Let us talk about travel.',
          timestamp: new Date(Date.now() - 20_000).toISOString()
        }
      ],
      pausedAt: Date.now() - 5_000
    };

    mockStorage['kerykio_active_tutor_session'] = JSON.stringify(staleLpSession);
    mockStorage['kerykio_guest_tutor_session_v5'] = JSON.stringify(staleLpSession);

    // Po przeładowaniu strony reloadForUser() musi zresetować aktywny tryb do STANDARD_MAYA
    tutorService.reloadForUser();
    const afterReload = tutorService.getSession();

    assert.strictEqual(afterReload.agentMode, 'STANDARD_MAYA');
    assert.strictEqual(afterReload.tutorIdentity, 'Maya');
    assert.strictEqual(afterReload.messages.length, 0);
    assert.strictEqual(
      mockStorage['kerykio_guest_tutor_session_v5'],
      undefined,
      'Nieaktualna sesja Language Practice nie może pozostać w kluczu aktywnej sesji po odświeżeniu'
    );

    // Zapisana rozmowa powinna zostać bezpiecznie zarchiwizowana z oryginalną tożsamością Stage 8
    const history = JSON.parse(mockStorage['kerykio_guest_conversations_v4'] || '[]');
    assert.strictEqual(history.length, 1);
    assert.strictEqual(history[0].metadata?.agentMode, 'MAYA_LANGUAGE_PRACTICE');
    assert.strictEqual(history[0].metadata?.tutorIdentity, 'Maya Language Practice Tutor');

    // Standardowa sesja Maya poniżej 10 minut nadal bezpiecznie się wznawia
    const stdSession = {
      sessionId: 'tutor-std-resumable',
      isLiveActive: false,
      startTime: Date.now() - 45_000,
      detectedSubject: 'Fizyka',
      detectedTopic: 'Kinematyka',
      greetingSpoken: true,
      agentMode: 'STANDARD_MAYA',
      tutorIdentity: 'Maya',
      messages: [
        {
          id: 'u-std-1',
          speaker: 'user',
          text: 'Wytłumacz ruch jednostajny',
          timestamp: new Date(Date.now() - 15_000).toISOString()
        }
      ],
      pausedAt: Date.now() - 5_000
    };
    mockStorage['kerykio_guest_tutor_session_v5'] = JSON.stringify(stdSession);
    tutorService.reloadForUser();
    const resumedStd = tutorService.getSession();
    assert.strictEqual(resumedStd.sessionId, 'tutor-std-resumable');
    assert.strictEqual(resumedStd.agentMode, 'STANDARD_MAYA');

    tutorService.reset();
  });

  await t.test('2. MayaLiveService blokuje równoległe wywołania startSession i bezpiecznie anuluje start podczas endSession', async () => {
    await mayaLiveService.endSession();

    const originalNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    let queryCalls = 0;
    let resolvePerm!: (val: { state: string }) => void;

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: {
        onLine: true,
        mediaDevices: {
          getUserMedia: async () => ({ getTracks: () => [] })
        },
        permissions: {
          query: () => {
            queryCalls++;
            return new Promise((resolve) => {
              resolvePerm = resolve;
            });
          }
        }
      }
    });

    try {
      const dummyOptions: any = {
        profile: { name: 'Tester' },
        settings: { tutorSettings: { conversationEngine: 'kerykio' } }
      };

      // Pierwsze wywołanie zatrzymuje się na asynchronicznym sprawdzaniu uprawnień
      const firstPromise = mayaLiveService.startSession(dummyOptions);
      // Drugie kliknięcie w tej samej milisekundzie musi zostać natychmiast zatrzymane przed otwarciem drugiej sesji
      const secondPromise = mayaLiveService.startSession(dummyOptions);

      const secondResult = await secondPromise;
      assert.strictEqual(secondResult.success, true);
      assert.strictEqual(queryCalls, 1, 'Równoległe startSession nie może powielać inicjalizacji');

      // Anulowanie sesji w trakcie trwającego asynchronicznego łączenia
      const endPromise = mayaLiveService.endSession();
      resolvePerm({ state: 'granted' });

      const [firstResult] = await Promise.all([firstPromise, endPromise]);
      assert.strictEqual(
        firstResult.success,
        false,
        'Anulowane przez endSession połączenie nie może dokończyć startu w tle'
      );
      assert.strictEqual(mayaLiveService.getStatus(), 'idle');
    } finally {
      if (originalNavigatorDesc) {
        Object.defineProperty(globalThis, 'navigator', originalNavigatorDesc);
      }
      await mayaLiveService.endSession();
    }
  });

  await t.test('3. Backend TutorAgentModeStateStore zwalnia blokadę po resecie przy starcie/odświeżeniu', () => {
    const store = new TutorAgentModeStateStore();
    store.activateLanguagePractice('user:stage9-user', 'kerykio');
    assert.strictEqual(store.isLanguagePracticeActive('user:stage9-user'), true);

    const blocked = store.checkEngineChangeAllowed('user:stage9-user', 'elevenlabs', {
      explicitEngineChange: true
    });
    assert.strictEqual(blocked.ok, false);

    // Symulacja resetu trybu po odświeżeniu strony (POST /api/tutor/maya/mode STANDARD_MAYA)
    store.deactivateLanguagePractice('user:stage9-user');
    assert.strictEqual(store.isLanguagePracticeActive('user:stage9-user'), false);
    const unlocked = store.checkEngineChangeAllowed('user:stage9-user', 'elevenlabs', {
      explicitEngineChange: true
    });
    assert.strictEqual(unlocked.ok, true);
  });

  await t.test('4. Kontrakt źródeł: App.tsx i TutorView.tsx gwarantują brak zduplikowanych połączeń i reset po odświeżeniu', () => {
    const appSrc = readWorkspaceFile('src/App.tsx');
    const tutorViewSrc = readWorkspaceFile('src/components/tutor/TutorView.tsx');

    // App.tsx wymusza reset trybu na backendzie przy starcie/odświeżeniu niezależnie od otwartej zakładki
    assert.match(appSrc, /fetch\('\/api\/tutor\/maya\/mode'[\s\S]*?STANDARD_MAYA/);

    // TutorView utrzymuje stan początkowy STANDARD_MAYA i nie czyta flagi z localStorage
    assert.match(tutorViewSrc, /useState<TutorAgentMode>\('STANDARD_MAYA'\)/);
    assert.ok(
      !tutorViewSrc.includes('localStorage.getItem') ||
        !/localStorage\.getItem\([^)]*MAYA_LANGUAGE_PRACTICE|tutorAgentMode/i.test(tutorViewSrc),
      'Flaga trybu Language Practice nie może być odtwarzana z localStorage'
    );

    // TutorView zabezpiecza przełączanie trybu, start połączenia, anulowanie autoryzacji i pagehide/beforeunload
    assert.match(tutorViewSrc, /isSwitchingModeRef/);
    assert.match(tutorViewSrc, /isStartingConnectionRef/);
    assert.match(tutorViewSrc, /sessionAuthAbortRef/);
    assert.match(tutorViewSrc, /resetActiveVoiceConnections/);
    assert.match(tutorViewSrc, /addEventListener\('pagehide'/);
    assert.match(tutorViewSrc, /addEventListener\('beforeunload'/);
  });
});
