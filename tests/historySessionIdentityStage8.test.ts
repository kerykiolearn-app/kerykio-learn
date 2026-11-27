import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Mock środowiska przeglądarkowego dla modułów korzystających z localStorage / window
const mockStorage: Record<string, string> = {};
(globalThis as any).window = {
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => true,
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
  TUTOR_DISPLAY_NAME_STANDARD,
  TUTOR_DISPLAY_NAME_LANGUAGE_PRACTICE,
  TUTOR_LANGUAGE_PRACTICE_SUFFIX,
  getTutorIdentityForMode,
  resolveTutorSessionIdentity,
  buildDefaultTutorSessionTitle
} = await import('../src/utils/tutorSessionIdentity.ts');
const { tutorService } = await import('../src/services/tutorService.ts');
const { setSessionMode } = await import('../src/services/modeIsolation.ts');
const { buildUnifiedHistoryFeed } = await import('../src/utils/unifiedHistory.ts');

const WORKSPACE_ROOT = process.cwd();

function readWorkspaceFile(relativePath: string): string {
  return fs.readFileSync(path.join(WORKSPACE_ROOT, relativePath), 'utf8');
}

test('Stage 8 — History and Session Identity: kanoniczne nazewnictwo i brak wnioskowania ze stanu flagi', async (t) => {
  await t.test('1. Kanoniczne nazwy i sufiks "Language Practice Tutor"', () => {
    assert.strictEqual(TUTOR_DISPLAY_NAME_STANDARD, 'Maya');
    assert.strictEqual(TUTOR_LANGUAGE_PRACTICE_SUFFIX, 'Language Practice Tutor');
    assert.strictEqual(TUTOR_DISPLAY_NAME_LANGUAGE_PRACTICE, 'Maya Language Practice Tutor');

    assert.strictEqual(getTutorIdentityForMode('STANDARD_MAYA'), 'Maya');
    assert.strictEqual(getTutorIdentityForMode('MAYA_LANGUAGE_PRACTICE'), 'Maya Language Practice Tutor');
    assert.strictEqual(getTutorIdentityForMode(undefined), 'Maya');
  });

  await t.test('2. Rozpoznawanie zapisanej tożsamości z historii oraz nienaruszalność starych wpisów', () => {
    const legacyConv: any = {
      id: 'tutor-sess-legacy-1',
      type: 'tutor',
      title: 'Matematyka: Całki',
      createdAt: '2026-10-10T10:00:00.000Z',
      updatedAt: '2026-10-10T10:15:00.000Z',
      messages: [
        { id: 'm1', sender: 'user', text: 'Wyjaśnij całki oznaczone', timestamp: '10:01' },
        { id: 'm2', sender: 'assistant', text: 'Całka oznaczona to pole pod wykresem.', timestamp: '10:01' }
      ]
    };
    const legacySnapshot = JSON.stringify(legacyConv);
    const legacyResolved = resolveTutorSessionIdentity(legacyConv);

    assert.strictEqual(legacyResolved.agentMode, 'STANDARD_MAYA');
    assert.strictEqual(legacyResolved.tutorIdentity, 'Maya');
    assert.strictEqual(legacyResolved.isLanguagePractice, false);
    assert.strictEqual(JSON.stringify(legacyConv), legacySnapshot, 'Istniejący wpis historii nie może być mutowany');

    const langPracticeConv = {
      id: 'conv-lang-1',
      type: 'tutor',
      title: 'Rozmowa z Maya Language Practice Tutor',
      metadata: {
        conversationEngine: 'elevenlabs',
        agentMode: 'MAYA_LANGUAGE_PRACTICE',
        tutorIdentity: 'Maya Language Practice Tutor'
      }
    };
    const standardConv = {
      id: 'tutor-sess-std-1',
      type: 'tutor',
      title: 'Biologia: Fotosynteza',
      metadata: {
        conversationEngine: 'kerykio',
        agentMode: 'STANDARD_MAYA',
        tutorIdentity: 'Maya'
      }
    };

    // Odczyt obu wpisów musi być deterministyczny i niezależny od jakiejkolwiek bieżącej flagi trybu
    assert.deepStrictEqual(resolveTutorSessionIdentity(langPracticeConv), {
      agentMode: 'MAYA_LANGUAGE_PRACTICE',
      tutorIdentity: 'Maya Language Practice Tutor',
      isLanguagePractice: true
    });
    assert.deepStrictEqual(resolveTutorSessionIdentity(standardConv), {
      agentMode: 'STANDARD_MAYA',
      tutorIdentity: 'Maya',
      isLanguagePractice: false
    });
  });

  await t.test('3. Tożsamość sesji zapisywana w momencie jej utworzenia w tutorService', () => {
    (globalThis as any).localStorage.clear();
    setSessionMode('PERSONALIZED');
    tutorService.reset();

    // Standardowa sesja Maya (pusta nazwa tematu zachowuje oryginalny tytuł standardowy)
    const stdId = tutorService.startLiveSession('', 'Matematyka', false, 'STANDARD_MAYA');
    assert.ok(stdId);
    const stdSess = tutorService.getSession();
    assert.strictEqual(stdSess.agentMode, 'STANDARD_MAYA');
    assert.strictEqual(stdSess.tutorIdentity, 'Maya');

    assert.strictEqual(
      buildDefaultTutorSessionTitle('STANDARD_MAYA', '18.11.2026'),
      'Rozmowa głosowa z Tutorem (18.11.2026)'
    );

    // Archiwizacja po dodaniu wypowiedzi ucznia
    tutorService.addMessage('user', 'Cześć Maya');
    tutorService.addMessage('tutor', 'Cześć! W czym pomóc?');
    tutorService.handleAutoExpireSession();

    const rawAfterStd = JSON.parse(mockStorage['kerykio_guest_conversations_v4'] || '[]');
    assert.strictEqual(rawAfterStd.length, 1);
    assert.strictEqual(rawAfterStd[0].metadata?.agentMode, 'STANDARD_MAYA');
    assert.strictEqual(rawAfterStd[0].metadata?.tutorIdentity, 'Maya');
    assert.strictEqual(rawAfterStd[0].tutorMetadata?.tutorIdentity, 'Maya');

    // Nowa sesja Maya Language Practice Tutor
    const lpId = tutorService.startLiveSession('', '', false, 'MAYA_LANGUAGE_PRACTICE');
    assert.ok(lpId);
    const lpSess = tutorService.getSession();
    assert.strictEqual(lpSess.agentMode, 'MAYA_LANGUAGE_PRACTICE');
    assert.strictEqual(lpSess.tutorIdentity, 'Maya Language Practice Tutor');

    assert.strictEqual(
      buildDefaultTutorSessionTitle('MAYA_LANGUAGE_PRACTICE', '18.11.2026'),
      'Rozmowa z Maya Language Practice Tutor (18.11.2026)'
    );

    tutorService.addMessage('user', 'Hello, let us practice speaking');
    tutorService.addMessage('tutor', 'Great! What topic would you like?');
    tutorService.handleAutoExpireSession();

    // Następnie wracamy do standardowego trybu i sprawdzamy, że obie zapisane sesje zachowały swoje pierwotne tożsamości
    tutorService.startLiveSession('', '', false, 'STANDARD_MAYA');
    const savedHistory = JSON.parse(mockStorage['kerykio_guest_conversations_v4'] || '[]');
    assert.strictEqual(savedHistory.length, 2);

    const archivedLp = savedHistory.find((c: any) => c.id === lpId);
    const archivedStd = savedHistory.find((c: any) => c.id === stdId);
    assert.ok(archivedLp);
    assert.ok(archivedStd);

    assert.strictEqual(archivedLp.metadata?.tutorIdentity, 'Maya Language Practice Tutor');
    assert.strictEqual(archivedLp.metadata?.agentMode, 'MAYA_LANGUAGE_PRACTICE');
    assert.match(archivedLp.title, /Maya Language Practice Tutor/);

    assert.strictEqual(archivedStd.metadata?.tutorIdentity, 'Maya');
    assert.strictEqual(archivedStd.metadata?.agentMode, 'STANDARD_MAYA');
    assert.match(archivedStd.title, /Rozmowa z Tutorem Maya/);

    tutorService.reset();
  });

  await t.test('4. UnifiedHistory poprawnie propaguje zapisaną tożsamość dla starych i nowych sesji', () => {
    const feed = buildUnifiedHistoryFeed({
      conversations: [
        {
          id: 'tutor-legacy-1',
          type: 'tutor',
          title: 'Fizyka: Prąd stały',
          createdAt: '2026-11-01T12:00:00.000Z',
          updatedAt: '2026-11-01T12:10:00.000Z',
          messages: [
            { id: 'u1', sender: 'user', text: 'Prawo Ohma', timestamp: '12:01' },
            { id: 'a1', sender: 'assistant', text: 'U = I * R', timestamp: '12:02' }
          ]
        },
        {
          id: 'el-conv-lang-99',
          type: 'tutor',
          title: 'Rozmowa z Maya Language Practice Tutor (18.11.2026)',
          createdAt: '2026-11-18T15:00:00.000Z',
          updatedAt: '2026-11-18T15:08:00.000Z',
          messages: [
            { id: 'u2', sender: 'user', text: 'Hi Maya', timestamp: '15:01' },
            { id: 'a2', sender: 'assistant', text: 'Hello! Ready to practice?', timestamp: '15:02' }
          ],
          metadata: {
            conversationEngine: 'elevenlabs',
            conversationEngineLabel: 'ElevenLabs Conversational AI',
            agentMode: 'MAYA_LANGUAGE_PRACTICE',
            tutorIdentity: 'Maya Language Practice Tutor'
          }
        }
      ],
      helpHistory: [],
      supportHistory: []
    });

    const legacyItem = feed.items.find((i) => i.recordId === 'tutor-legacy-1');
    const langItem = feed.items.find((i) => i.recordId === 'el-conv-lang-99');
    assert.ok(legacyItem);
    assert.ok(langItem);

    assert.strictEqual(legacyItem.metadata.tutorIdentity, 'Maya');
    assert.strictEqual(legacyItem.metadata.agentMode, 'STANDARD_MAYA');
    assert.strictEqual(legacyItem.title, 'Fizyka: Prąd stały');

    assert.strictEqual(langItem.metadata.tutorIdentity, 'Maya Language Practice Tutor');
    assert.strictEqual(langItem.metadata.agentMode, 'MAYA_LANGUAGE_PRACTICE');
    assert.ok(langItem.searchableText.includes('maya language practice tutor'));
  });

  await t.test('5. Integracja UI/App: TutorView zapisuje tożsamość przy tworzeniu sesji, a widoki historii nie wnioskują jej z bieżącej flagi', () => {
    const tutorViewSrc = readWorkspaceFile('src/components/tutor/TutorView.tsx');
    const appSrc = readWorkspaceFile('src/App.tsx');
    const tutorHistorySrc = readWorkspaceFile('src/components/tutor/TutorHistoryView.tsx');
    const fullHistorySrc = readWorkspaceFile('src/components/history/FullHistoryView.tsx');

    // TutorView zapisuje tryb tworzonej sesji w sessionAgentModeRef i przekazuje agentMode + tutorIdentity
    assert.match(tutorViewSrc, /sessionAgentModeRef\s*=\s*useRef<TutorAgentMode>/);
    assert.match(tutorViewSrc, /startLiveSession\([\s\S]*?'MAYA_LANGUAGE_PRACTICE'/);
    assert.match(tutorViewSrc, /agentMode:\s*sessionMode/);
    assert.match(tutorViewSrc, /tutorIdentity\b/);

    // App.tsx utrwala zapisaną tożsamość w metadata konwersacji wyłącznie z sessionData
    assert.match(appSrc, /resolveTutorSessionIdentity\(sessionData\)/);
    assert.match(appSrc, /agentMode:\s*resolvedAgentMode/);
    assert.match(appSrc, /tutorIdentity:\s*resolvedTutorIdentity/);

    // TutorHistoryView oraz FullHistoryView wyświetlają zapisaną tożsamość z zachowaniem nawigacji i etykiety standardowej
    assert.match(tutorHistorySrc, /resolveTutorSessionIdentity\(session\)/);
    assert.match(tutorHistorySrc, /data-tutor-identity=\{tutorIdentity\}/);
    assert.match(tutorHistorySrc, /\{isUser \? 'Ty:' : `\$\{tutorIdentity\}:`\}/);
    assert.match(tutorHistorySrc, /onSelectConversation\(session\.id\)/);

    assert.match(fullHistorySrc, /'Maya Language Practice Tutor'/);
    assert.match(fullHistorySrc, /'Tutor Maya'/);
    assert.match(fullHistorySrc, /item\.metadata\.tutorIdentity \|\| 'Maya'/);
  });
});
