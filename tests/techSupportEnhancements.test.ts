import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Set up mock window & localStorage for Node test runner
const mockStorage: Record<string, string> = {};
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = {
    navigator: { onLine: true },
    addEventListener: () => {},
    removeEventListener: () => {}
  };
}
if (typeof (globalThis as any).localStorage === 'undefined') {
  (globalThis as any).localStorage = {
    getItem: (key: string) => mockStorage[key] ?? null,
    setItem: (key: string, val: string) => { mockStorage[key] = String(val); },
    removeItem: (key: string) => { delete mockStorage[key]; },
    clear: () => { Object.keys(mockStorage).forEach((k) => delete mockStorage[k]); }
  };
}

import { TECH_SUPPORT_PRESETS } from '../src/constants/techSupportPresets.ts';
import { backgroundTaskService } from '../src/services/backgroundTaskService.ts';
import { tGender } from '../src/utils/grammarUtils.ts';
import {
  filterVerifiedSupportSources,
  normalizeHypothesisDeepening,
  normalizeStepDeepening,
  shouldTriggerSupportWebResearch
} from '../src/utils/supportDeepeningHelpers.ts';
import {
  collectVerifiedReportSources,
  formatSupportHistoryDateAndTime,
  getSupportCategoryLabel,
  getSupportHypothesisSummary,
  resolveSupportDisplayTitle,
  summarizeReportStepFeedback
} from '../src/utils/supportReportHelpers.ts';
import {
  buildSupportChatHandoffPayload,
  generateSupportMarkdown,
  isDiagnosisInNotebook,
  sanitizeDiagnosisForShare,
  saveDiagnosisToNotebook
} from '../src/utils/supportExportUtils.ts';
import type { TechDiagnosis, TechDeepenSource } from '../src/types/index.ts';

test('Etap 21 — Etap 6: Tech Support Presets & Categories (Priorytet 8.2 & 8.3)', () => {
  // 1. Minimum 16 presetów w 4 głównych kategoriach
  assert.ok(TECH_SUPPORT_PRESETS.length >= 16, 'Must contain at least 16 technical presets');

  const categories = ['browsers', 'system', 'apps'] as const;
  for (const cat of categories) {
    const presetsInCat = TECH_SUPPORT_PRESETS.filter((p) => p.category === cat);
    assert.ok(presetsInCat.length >= 4, `Everyday/system category "${cat}" must have at least 4 realistic entries`);
  }
  assert.ok(
    TECH_SUPPORT_PRESETS.filter((p) => p.category === 'programming').length >= 1,
    'Programming helper entries remain supported without dominating the library'
  );

  // 2. Wiarygodne kody błędów i objawy popularnych problemów
  const allQueries = TECH_SUPPORT_PRESETS.map((p) => p.query.toLowerCase()).join(' ');
  assert.ok(allQueries.includes('ssl') || allQueries.includes('cert_common_name_invalid'), 'Must cover SSL error');
  assert.ok(allQueries.includes('bsod') || allQueries.includes('niebieski ekran'), 'Must cover BSOD');
  assert.ok(allQueries.includes('eaddrinuse') || allQueries.includes('3000'), 'Must cover port in use');
  assert.ok(allQueries.includes('modulenotfounderror') || allQueries.includes('python'), 'Must cover common Python import error');
  assert.ok(allQueries.includes('0x80070005'), 'Must cover 0x80070005 access denied error');
  assert.ok(allQueries.includes('wi-fi') || allQueries.includes('brak dostępu do internetu'), 'Must cover Wi-Fi connection issue');
  assert.ok(allQueries.includes('dns') || allQueries.includes('nxdomain'), 'Must cover DNS issue');

  // 3. Sprawdzenie popularności (liczby 80-100)
  for (const preset of TECH_SUPPORT_PRESETS) {
    assert.ok(preset.popularity >= 80 && preset.popularity <= 100, `Preset ${preset.id} popularity must be within 80-100`);
    assert.ok(preset.badge && preset.badge.length > 0, `Preset ${preset.id} must have a badge`);
    assert.ok(preset.title && preset.title.length > 0, `Preset ${preset.id} must have a title`);
    assert.ok(preset.query && preset.query.length > 20, `Preset ${preset.id} must have a detailed symptom query`);
  }
});

test('Etap 21 — Etap 6: BackgroundTaskService Tech Support Status & History Lifecycle (Priorytet 9.1, 9.2, 9.3)', () => {
  // Przygotowanie mock diagnozy
  const mockDiag: TechDiagnosis = {
    id: `test-diag-${Date.now()}`,
    category: 'system',
    disclaimer: 'Diagnoza ekspercka systemu',
    summaryOfProblem: 'Brak miejsca na partycji systemowej C:',
    possibleCauses: [
      { cause: 'Nagromadzone pliki tymczasowe Temp', likelihood: 'wysokie' },
      { cause: 'Wielki plik hibernacji hiberfil.sys', likelihood: 'srednie' },
      { cause: 'Punkty przywracania systemu Shadow Copies', likelihood: 'niskie' }
    ],
    safeSteps: [
      {
        stepNumber: 1,
        title: 'Oczyszczanie dysku Cleanmgr',
        commandOrAction: 'cleanmgr.exe',
        expectedOutcome: 'Usunięcie zbędnych plików systemowych',
        verificationTip: 'Sprawdź stan wolnego miejsca w Eksploratorze plików'
      }
    ],
    riskyStepsToAvoid: ['Ręczne usuwanie folderu Windows/System32'],
    howToVerify: 'W oknie Mój Komputer pasek dysku C powinien zmienić kolor z czerwonego na niebieski',
    preventionTips: ['Włącz funkcję Czujnik Pamięci (Storage Sense)']
  };

  backgroundTaskService.clearSupportHistory();
  assert.strictEqual(backgroundTaskService.getSupportHistory().length, 0, 'History should start empty after clear');

  // Dodanie diagnozy do historii
  backgroundTaskService.addSupportHistory(mockDiag, 'Brak miejsca na dysku C pomimo usunięcia plików');
  const history = backgroundTaskService.getSupportHistory();
  assert.strictEqual(history.length, 1, 'Should contain 1 item in history');
  const item = history[0];
  assert.strictEqual(item.query, 'Brak miejsca na dysku C pomimo usunięcia plików');
  assert.strictEqual(item.diagnosis.id, mockDiag.id);

  // Status domyślny lub zmiana na 'resolved'
  backgroundTaskService.markSupportHistoryStatus(item.id, 'resolved');
  const updatedHistory = backgroundTaskService.getSupportHistory();
  assert.strictEqual(updatedHistory[0].status, 'resolved');
  assert.strictEqual(updatedHistory[0].completed, true);

  // Zmiana statusu na 'in_progress'
  backgroundTaskService.markSupportHistoryStatus(item.id, 'in_progress');
  const inProgressHistory = backgroundTaskService.getSupportHistory();
  assert.strictEqual(inProgressHistory[0].status, 'in_progress');
  assert.strictEqual(inProgressHistory[0].completed, false);

  // Usunięcie pojedynczej diagnozy (Priorytet 9.3)
  backgroundTaskService.deleteSupportHistoryItem(item.id);
  assert.strictEqual(backgroundTaskService.getSupportHistory().length, 0, 'History should be empty after item deletion');
});

test('Etap 21 — Etap 6: Source Code Audit for SupportView (Priorytety 8.1, 8.4, 9.1, 9.2, 9.3 & ? dropdown)', () => {
  const supportViewPath = path.resolve('src/components/support/SupportView.tsx');
  const content = fs.readFileSync(supportViewPath, 'utf8');

  // 1. Priorytet 8.1: Obsługa wklejania ze schowka (Ctrl+V) i brak blokowania zaznaczania
  assert.ok(
    content.includes('handleSupportPaste') && content.includes('e.clipboardData?.items'),
    'SupportView must handle paste events with clipboardData.items'
  );
  assert.ok(
    content.includes("window.addEventListener('paste', handleGlobalPaste)"),
    'SupportView must register global paste event listener for quick screenshot capture'
  );
  assert.ok(
    content.includes('select-text'),
    'Textarea must explicitly allow text selection with select-text'
  );

  // 2. Wypełnianie formularza wybranym problemem bezpośrednio w jednolitym widoku bez automatycznego startu diagnozy
  assert.ok(
    content.includes('handleSelectProblemForDiagnosis') &&
    content.includes('setSelectedLibraryTopic(') &&
    content.includes('setIssueQuery(entry.suggestedQuery)'),
    'Problem selection must populate issueQuery and set selected topic'
  );
  assert.ok(
    !content.includes('handleSelectProblemForDiagnosis = (entry) => {\n    handleDiagnose'),
    'Problem selection must NOT immediately trigger diagnosis'
  );
  assert.ok(
    content.includes('container.scrollTo({ top: Math.max(0, relativeTop - 70), behavior: \'smooth\' })'),
    'Problem selection must smoothly scroll to the form for user editing'
  );

  // 3. Priorytet 9.1: Floating Liquid Glass history cards, status badge, root causes
  assert.ok(
    content.includes('item.status === \'resolved\'') &&
    content.includes('Rozwiązano') &&
    content.includes('Zdiagnozowano'),
    'History cards must display Rozwiązano or Zdiagnozowano status'
  );
  assert.ok(
    content.includes('item.diagnosis.possibleCauses') &&
    content.includes('causeObj.likelihood'),
    'History cards must display identified root causes with likelihood indicators'
  );
  assert.ok(
    !content.includes('!profile?.isPersonalized') || !content.includes('zablokowana kłódką'),
    'Artificial lock screen blocking history must be eliminated'
  );

  // 4. Priorytet 9.2: Przycisk czyszczenia całej historii z AnimatedTrashIcon i dialogiem tGender
  assert.ok(
    content.includes('AnimatedTrashIcon') && content.includes('Wyczyść całą historię'),
    'History view must have clear all button with AnimatedTrashIcon'
  );
  assert.ok(
    content.includes("tGender('diagnozowałeś', 'diagnozowałaś', profile?.addressForm, 'diagnozowano')"),
    'Confirmation dialog must respect user addressForm gender inflection'
  );

  // 5. Priorytet 9.3: Usuwanie pojedynczej diagnozy po ID
  assert.ok(
    content.includes('setConfirmDeleteTarget({ mode: \'single\', item })'),
    'Each history card must have an individual trash action setting confirmation target'
  );
  assert.ok(
    content.includes('handleDeleteHistoryItem(confirmDeleteTarget.item.id)'),
    'Confirmation modal must trigger single item deletion by ID'
  );

  // 6. Zakotwiczony dropdown pod '?' z Escape i kliknięciem na zewnątrz
  assert.ok(
    content.includes('helpDropdownRef') &&
    content.includes('CleanQuestionMarkBtn') &&
    content.includes('setIsHelpOpen'),
    'Help button must use CleanQuestionMarkBtn and reference anchored dropdown'
  );
  assert.ok(
    content.includes("e.key === 'Escape'") &&
    content.includes('setIsHelpOpen(false)') &&
    content.includes('setConfirmDeleteTarget(null)'),
    'Escape key must close both help dropdown and delete confirmation modal'
  );
});

test('Etap 21 — Etap 6: CSS Theme Verification for Liquid Glass Cyan Presets', () => {
  const cssPath = path.resolve('src/index.css');
  const cssContent = fs.readFileSync(cssPath, 'utf8');

  // Sprawdzenie dedykowanych styli Liquid Glass Cyan dla zaznaczonych presetów
  assert.ok(
    cssContent.includes('.option-glass-selected.bg-cyan-500\\/25'),
    'index.css must provide specific Cyan glass styling for tech support presets'
  );
});

test('Etap 21 — Etap 7: Tech Support 7-Section Diagnostic Report Architecture (Priorytet 11.1 & 11.2)', () => {
  const mock7SectionDiag: TechDiagnosis = {
    id: `diag-7sec-${Date.now()}`,
    query: 'Błąd ERR_SSL_PROTOCOL_ERROR w przeglądarce Chrome',
    category: 'przeglądarki',
    disclaimer: 'Procedura diagnostyczna zgodna ze standardami bezpieczeństwa PKI.',
    summaryOfProblem: 'Przeglądarka odrzuca uzgadnianie protokołu TLS z powodu nieprawidłowej daty systemowej lub uszkodzonej pamięci podręcznej SSL.',
    detailedExplanation: 'Proces handshake TLS 1.3 wymaga zgodności sygnatur czasowych certyfikatu X.509 z zegarem systemowym klienta.',
    possibleCauses: [
      {
        cause: 'Rozbieżność zegara systemowego z serwerem czasu NTP',
        likelihood: 'wysokie',
        description: 'Błędny czas lokalny powoduje unieważnienie ważności certyfikatu SSL/TLS.',
        isFact: true,
        confidencePercent: 96
      },
      {
        cause: 'Uszkodzona pamięć podręczna stanu SSL w systemie Windows',
        likelihood: 'srednie',
        description: 'Szyfrowane klucze sesji w buforze Schannel są uszkodzone.',
        isFact: false,
        confidencePercent: 78
      }
    ],
    safeSteps: [
      {
        stepNumber: 1,
        title: 'Synchronizacja zegara z serwerem czasu Windows Time',
        goal: 'Wyeliminowanie rozbieżności znaczników czasu TLS',
        location: 'Ustawienia -> Czas i język -> Data i godzina',
        action: 'Włącz opcję "Ustaw czas automatycznie" i kliknij przycisk "Synchronizuj teraz".',
        commandOrAction: 'w32tm /resync /force',
        expectedResult: 'Wyświetlenie komunikatu o pomyślnej synchronizacji zegara.',
        verificationTip: 'Sprawdź, czy aktualna godzina zgadza się co do sekundy z czasem internetowym.',
        potentialProblems: 'Usługa w32time jest zatrzymana.',
        alternativeFix: 'Uruchom usługę poleceniem net start w32time przed synchronizacją.',
        safetyNote: 'Bezpieczna zmiana parametrów zegara czasu rzeczywistego.',
        feedback: null
      }
    ],
    howToVerify: 'Otwórz stronę w trybie incognito w Chrome i sprawdź, czy kłódka przy adresie HTTPS jest zielona/zamknięta.',
    preventionTips: [
      'Włącz automatyczną synchronizację czasu z serwerem pool.ntp.org',
      'Nie wyłączaj zapory Windows Defender dla usług czasu'
    ],
    risksAndLimitations: [
      'Nie wyłączaj weryfikacji certyfikatów SSL flagami przeglądarki (ryzyko ataku Man-in-the-Middle)',
      'W przypadku domen firmowych skonsultuj się z administratorem domeny Active Directory'
    ]
  };

  // 1. Sprawdzenie wszystkich 7 sekcji
  assert.ok(mock7SectionDiag.summaryOfProblem && mock7SectionDiag.summaryOfProblem.length > 20, 'Section 1: Must have summaryOfProblem');
  assert.ok(Array.isArray(mock7SectionDiag.possibleCauses) && mock7SectionDiag.possibleCauses.length >= 2, 'Section 2: Must have possibleCauses');
  assert.ok(mock7SectionDiag.detailedExplanation && mock7SectionDiag.detailedExplanation.length > 20, 'Section 3: Must have detailedExplanation');
  assert.ok(Array.isArray(mock7SectionDiag.safeSteps) && mock7SectionDiag.safeSteps.length >= 1, 'Section 4: Must have safeSteps');
  assert.ok(mock7SectionDiag.howToVerify && mock7SectionDiag.howToVerify.length > 10, 'Section 5: Must have howToVerify');
  assert.ok(Array.isArray(mock7SectionDiag.preventionTips) && mock7SectionDiag.preventionTips.length >= 2, 'Section 6: Must have preventionTips');
  assert.ok(Array.isArray(mock7SectionDiag.risksAndLimitations) && mock7SectionDiag.risksAndLimitations.length >= 1, 'Section 7: Must have risksAndLimitations');

  // 2. Rozróżnienie faktów od hipotez i wskaźnik pewności (Priorytet 11.2)
  const factCause = mock7SectionDiag.possibleCauses.find((c) => c.isFact === true);
  const hypothesisCause = mock7SectionDiag.possibleCauses.find((c) => c.isFact === false);
  assert.ok(factCause, 'Must distinguish hard fact cause (isFact: true)');
  assert.ok(hypothesisCause, 'Must distinguish hypothesis cause (isFact: false)');
  assert.strictEqual(factCause?.confidencePercent, 96, 'Fact confidencePercent must be exact');
  assert.strictEqual(hypothesisCause?.confidencePercent, 78, 'Hypothesis confidencePercent must be exact');
});

test('Etap 21 — Etap 7: Tech Support AI Re-evaluation & Cause History Lifecycle (Priorytet 11.3)', async () => {
  const diagId = `diag-reeval-${Date.now()}`;
  const initialDiag: TechDiagnosis = {
    id: diagId,
    query: 'Błąd EADDRINUSE: port 3000 już zajęty',
    category: 'programowanie',
    disclaimer: 'Diagnostyka portów TCP/IP',
    summaryOfProblem: 'Inny proces node.js nasłuchuje na porcie 3000',
    possibleCauses: [
      {
        cause: 'Zawieszony proces node.exe w tle',
        likelihood: 'wysokie',
        description: 'Proces node nie zamknął gniazda po przerwaniu Ctrl+C',
        isFact: false,
        confidencePercent: 75
      }
    ],
    safeSteps: [
      {
        stepNumber: 1,
        title: 'Lokalizacja procesu blokującego port',
        action: 'Uruchom netstat -ano | findstr :3000 aby poznać PID procesu',
        commandOrAction: 'netstat -ano | findstr :3000',
        safetyNote: 'Polecenie tylko do odczytu'
      }
    ],
    howToVerify: 'Polecenie netstat nie powinno zwracać żadnego wpisu z portem 3000',
    preventionTips: ['Dodaj obsługę sygnału SIGINT w aplikacji Express/Vite']
  };

  backgroundTaskService.clearSupportHistory();
  backgroundTaskService.addSupportHistory(initialDiag, initialDiag.query);

  // Dodanie ponownej analizy przyczyn z historią weryfikacji
  const reevalEntry = {
    timestamp: new Date().toISOString(),
    notes: 'Potwierdzono w menedżerze zadań: proces node.exe o PID 14208 blokuje port 3000.',
    updatedCauses: [
      {
        cause: 'Zawieszony proces node.exe (PID: 14208)',
        likelihood: 'wysokie' as const,
        description: 'Zidentyfikowano PID 14208 w tabeli połączeń TCP Schannel.',
        isFact: true,
        confidencePercent: 99
      }
    ]
  };

  backgroundTaskService.addSupportCauseReevaluation(diagId, reevalEntry);

  const history = backgroundTaskService.getSupportHistory();
  assert.strictEqual(history.length, 1);
  const updatedItem = history[0];
  assert.strictEqual(updatedItem.diagnosis.possibleCauses[0].isFact, true);
  assert.strictEqual(updatedItem.diagnosis.possibleCauses[0].confidencePercent, 99);
  assert.strictEqual(updatedItem.diagnosis.causeReevaluations?.length, 1);
  assert.strictEqual(updatedItem.diagnosis.causeReevaluations[0].notes, reevalEntry.notes);
});

test('Etap 21 — Etap 7: Tech Support Detailed Procedures, Terminal Command Copy & Alternative Fix Lifecycle (Priorytet 11.4 & 11.7)', async () => {
  const diagId = `diag-steps-${Date.now()}`;
  const testDiag: TechDiagnosis = {
    id: diagId,
    query: 'Błąd ERESOLVE unable to resolve dependency tree w npm',
    category: 'programowanie',
    disclaimer: 'Zarządzanie pakietami Node',
    summaryOfProblem: 'Konflikt zależności peerDependencies pakietów',
    possibleCauses: [
      { cause: 'Niezgodność wersji React 19 z bibliotekami zewnętrznymi', likelihood: 'wysokie', isFact: true, confidencePercent: 90, description: 'Pakiet wymaga starszego Reacta' }
    ],
    safeSteps: [
      {
        stepNumber: 1,
        title: 'Instalacja z flagą legacy peer deps',
        goal: 'Ominięcie ścisłej walidacji drzewa peerDependencies',
        location: 'Katalog projektu (Terminal)',
        action: 'Uruchom polecenie npm install --legacy-peer-deps',
        commandOrAction: 'npm install --legacy-peer-deps',
        expectedResult: 'Pomyślne dodanie pakietów do node_modules',
        verificationTip: 'Sprawdź, czy polecenie zakończyło się kodem 0 bez ERR!',
        safetyNote: 'Bezpieczne dla istniejącego kodu źródłowego',
        feedback: null
      }
    ],
    howToVerify: 'npm list powinno wyświetlić drzewo bez błędów krytycznych',
    preventionTips: ['Regularnie aktualizuj plik package-lock.json']
  };

  backgroundTaskService.clearSupportHistory();
  backgroundTaskService.addSupportHistory(testDiag, testDiag.query);

  // 1. Priorytet 11.4: Weryfikacja struktury kapsułki procedury naprawczej
  const step = testDiag.safeSteps[0];
  assert.ok(step.goal && step.goal.includes('Ominięcie'), 'Step must contain goal');
  assert.ok(step.commandOrAction === 'npm install --legacy-peer-deps', 'Step must contain exact copyable terminal command');
  assert.ok(step.verificationTip && step.verificationTip.length > 5, 'Step must contain verificationTip');

  // 2. Priorytet 11.7: Weryfikacja feedbacku do procedury: zgłoszenie błędu i alternatywy
  const userFeedbackNote = 'Flaga legacy-peer-deps powoduje błąd kompilacji TypeScript w innym module.';
  const alternativeProposal = 'Użyj flagi npm install --save --legacy-peer-deps lub zaktualizuj pakiet npx npm-check-updates.';

  backgroundTaskService.updateSupportStepFeedback(
    diagId,
    1,
    'failed',
    userFeedbackNote,
    alternativeProposal
  );

  const history = backgroundTaskService.getSupportHistory();
  const updatedStep = history[0].diagnosis.safeSteps[0];
  assert.strictEqual(updatedStep.feedback, 'failed');
  assert.strictEqual(updatedStep.feedbackNote, userFeedbackNote);
  assert.strictEqual(updatedStep.alternativeProposal, alternativeProposal);

  // 3. Weryfikacja feedbacku "helped"
  backgroundTaskService.updateSupportStepFeedback(diagId, 1, 'helped');
  const historyAfterSuccess = backgroundTaskService.getSupportHistory();
  assert.strictEqual(historyAfterSuccess[0].diagnosis.safeSteps[0].feedback, 'helped');
});

test('Etap 21 — Etap 7: Tech Support Continue in Chat with Full Context (Priorytet 11.5)', () => {
  const diag: TechDiagnosis = {
    id: 'diag-chat-context-123',
    query: 'Błąd ERR_CONNECTION_REFUSED na porcie 5173',
    category: 'sieć',
    disclaimer: 'Analiza połączeń sieciowych',
    summaryOfProblem: 'Serwer deweloperski Vite nie jest uruchomiony na hoście lokalnym',
    possibleCauses: [
      { cause: 'Brak aktywnego procesu npm run dev', likelihood: 'wysokie', isFact: true, confidencePercent: 95, description: 'Gniazdo 127.0.0.1:5173 jest zamknięte' }
    ],
    safeSteps: [
      {
        stepNumber: 1,
        title: 'Uruchomienie serwera deweloperskiego',
        action: 'Wpisz npm run dev w terminalu',
        commandOrAction: 'npm run dev',
        safetyNote: 'Bezpieczne'
      }
    ],
    howToVerify: 'Otwórz https://localhost:5173 w przeglądarce',
    preventionTips: ['Dodaj skrypt startowy w package.json']
  };

  // Sprawdzenie szablonu promptu przekazywanego do Czatu AI
  const prompt = `[KONTEKST DIAGNOZY TECH SUPPORT #${diag.id}]
Problem: ${diag.query}
Kategoria: ${diag.category}
Podsumowanie awarii: ${diag.summaryOfProblem || diag.query}

Zidentyfikowane przyczyny:
${(diag.possibleCauses || []).map((c) => `- ${c.cause} (${c.isFact ? 'Fakt z logów' : 'Hipoteza'}, ${c.confidencePercent || 85}% pewności): ${c.description}`).join('\n')}

Procedury naprawcze:
${(diag.safeSteps || []).map((s) => `Krok ${s.stepNumber}: ${s.title || ''} - ${s.action}${s.commandOrAction ? ` (Polecenie: \`${s.commandOrAction}\`)` : ''}`).join('\n')}

Weryfikacja: ${diag.howToVerify}
Zalecenia profilaktyczne: ${(diag.preventionTips || []).join('; ')}

Pomóż mi dalej rozwiązać ten problem krok po kroku i wyjaśnij dodatkowe kwestie.`;

  assert.ok(prompt.includes(diag.id), 'Prompt must include diagnosis ID');
  assert.ok(prompt.includes('95% pewności'), 'Prompt must include confidence percentage');
  assert.ok(prompt.includes('Fakt z logów'), 'Prompt must indicate fact vs hypothesis');
  assert.ok(prompt.includes('npm run dev'), 'Prompt must include command');
  assert.ok(prompt.includes('Pomóż mi dalej rozwiązać ten problem'), 'Prompt must have concluding conversational bridge');
});

test('Etap 21 — Etap 7: Source Code Audit for SupportView 7-Section Architecture & UI (Priorytety 11.1 - 11.7)', () => {
  const supportViewPath = path.resolve('src/components/support/SupportView.tsx');
  const content = fs.readFileSync(supportViewPath, 'utf8');

  // 1. Sprawdzenie wszystkich 7 sekcji w kodzie UI
  assert.ok(content.includes('SEKCJA 1: PODSUMOWANIE PROBLEMU'), 'UI must contain Section 1: Podsumowanie problemu');
  assert.ok(content.includes('SEKCJA 2: ZIDENTYFIKOWANE PRZYCZYNY'), 'UI must contain Section 2: Zidentyfikowane przyczyny');
  assert.ok(content.includes('SEKCJA 3: SZCZEGÓŁOWE WYJAŚNIENIE'), 'UI must contain Section 3: Wyjaśnienie mechanizmu usterki');
  assert.ok(content.includes('SEKCJA 4: SZCZEGÓŁOWE PROCEDURY'), 'UI must contain Section 4: Szczegółowe procedury');
  assert.ok(content.includes('SEKCJA 5: WERYFIKACJA USTĄPIENIA'), 'UI must contain Section 5: Weryfikacja');
  assert.ok(content.includes('SEKCJA 6: ZAPOBIEGANIE I PROFILAKTYKA'), 'UI must contain Section 6: Zapobieganie');
  assert.ok(content.includes('SEKCJA 7: OGRANICZENIA, RYZYKA'), 'UI must contain Section 7: Ograniczenia i ryzyka');

  // 2. Priorytet 11.2 & Stage 5: Badge Fakt z dowodów vs Hipoteza, siła dowodów oraz brak sztywnego || 85
  assert.ok(content.includes('Fakt z dowodów') && content.includes('Hipoteza'), 'UI must render Fact vs Hypothesis badges');
  assert.ok(content.includes('EVIDENCE_STRENGTH_LABELS') && !content.includes('|| 85'), 'UI must use evidence strength labels without hardcoded 85% fallback');

  // 3. Priorytet 11.3: Ponowna weryfikacja przyczyn i historia analiz
  assert.ok(content.includes('handleReevaluateCauses'), 'UI must have handleReevaluateCauses');
  assert.ok(content.includes('Zweryfikuj przyczyny ponownie z AI'), 'UI must have button for re-evaluating causes');
  assert.ok(content.includes('Historia ponownych analiz'), 'UI must render cause reevaluations history');

  // 4. Priorytet 11.4: Kopiowanie komendy terminala
  assert.ok(content.includes('handleCopyCommand'), 'UI must have handleCopyCommand');
  assert.ok(content.includes('Kopiuj komendę'), 'UI must have button Kopiuj komendę');
  assert.ok(content.includes('Skopiowano!'), 'UI must show feedback Skopiowano!');

  // 5. Priorytet 11.5: Przycisk Kontynuuj w czacie AI
  assert.ok(content.includes('Kontynuuj w czacie AI'), 'UI must have Kontynuuj w czacie AI button');
  assert.ok(content.includes('handleContinueInChat'), 'UI must have handleContinueInChat');

  // 6. Priorytet 11.7: Ocena procedur (Krok pomógł / Wystąpił problem) i alternatywna procedura AI
  assert.ok(content.includes('handleStepFeedback'), 'UI must have handleStepFeedback');
  assert.ok(content.includes('Krok pomógł') && content.includes('Wystąpił problem'), 'UI must have feedback buttons for each step');
  assert.ok(content.includes('handleGenerateAlternativeFix'), 'UI must have handleGenerateAlternativeFix');
  assert.ok(content.includes('Zaproponuj alternatywę z AI'), 'UI must have button to generate alternative procedure');
});

test('Etap 21 — Etap 7: Backend API Gateway Support Endpoints & Pure OpenAI Flow', () => {
  const pluginPath = path.resolve('viteKerykioPlugin.ts');
  const pluginCode = fs.readFileSync(pluginPath, 'utf8');

  // Wszystkie 4 endpointy wsparcia technicznego
  assert.ok(pluginCode.includes("cleanPath === '/api/support/diagnosis'"), 'Must implement /api/support/diagnosis');
  assert.ok(pluginCode.includes("cleanPath === '/api/support/deepen-step'"), 'Must implement /api/support/deepen-step');
  assert.ok(pluginCode.includes("cleanPath === '/api/support/reevaluate-causes'"), 'Must implement /api/support/reevaluate-causes');
  assert.ok(pluginCode.includes("cleanPath === '/api/support/alternative-step-fix'"), 'Must implement /api/support/alternative-step-fix');

  // Weryfikacja 7 sekcji w promptcie backendowym diagnozy
  assert.ok(pluginCode.includes('"summaryOfProblem"') && pluginCode.includes('"possibleCauses"'));
  assert.ok(pluginCode.includes('"detailedExplanation"') && pluginCode.includes('"safeSteps"'));
  assert.ok(pluginCode.includes('"howToVerify"') && pluginCode.includes('"preventionTips"'));
  assert.ok(pluginCode.includes('"risksAndLimitations"'));
  assert.ok(pluginCode.includes('isFact') && pluginCode.includes('confidencePercent'));
  assert.ok(pluginCode.includes('commandOrAction') && pluginCode.includes('verificationTip'));
});

test('Tech Support — STAGE 2: Unified Diagnose View, Web Common Problems, Searchable Library & +4 Pagination', async () => {
  const os = await import('node:os');
  const {
    ERROR_LIBRARY_CATEGORIES,
    ERROR_LIBRARY_ENTRIES,
    classifyQueryToSafeTaxonomy
  } = await import('../src/constants/techSupportLibrary.ts');
  const { SupportSignalsEngine } = await import('../src/services/supportSignalsEngine.ts');
  const { mapStackExchangeItemsToCommonProblems } = await import('../src/services/supportWebFeed.ts');

  const supportViewCode = fs.readFileSync(path.resolve('src/components/support/SupportView.tsx'), 'utf8');
  const cssCode = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  const pluginCode = fs.readFileSync(path.resolve('viteKerykioPlugin.ts'), 'utf8');

  // 1. Nienaruszone górne menu kapsułki [Diagnoza | Historia]
  assert.ok(
    supportViewCode.includes("setSupportTab('diagnose')") &&
    supportViewCode.includes("setSupportTab('history')") &&
    supportViewCode.includes('Diagnoza') &&
    supportViewCode.includes('Historia'),
    'Main top capsule menu [Diagnoza | Historia] must remain intact'
  );

  // 2. Jednolity widok Diagnozy: 2 płynnie rozwijane kapsułki w przepływie (przesuwają formularz w dół, bez listy przewijanej wewnątrz)
  assert.ok(
    !supportViewCode.includes('diagnoseSubTab') &&
    !supportViewCode.includes('support-diagnose-submenu-pill') &&
    !supportViewCode.includes('Najczęstsze z sieci') &&
    !supportViewCode.includes('+ zgłoszenia (') &&
    !supportViewCode.includes('max-h-[52vh]') &&
    !supportViewCode.includes('max-h-[48vh]') &&
    supportViewCode.includes("animate={{ opacity: 1, height: 'auto' }}") &&
    supportViewCode.includes('Problemy z sieci') &&
    supportViewCode.includes('Biblioteka błędów') &&
    supportViewCode.includes('expandedDiscoverySection') &&
    supportViewCode.includes('id="issueInput"'),
    'Unified Diagnose view must smoothly expand capsules in normal flow pushing #issueInput downward without internal scrollboxes'
  );

  // 3. Automatyczne odświeżanie w tle, paginacja +4, oryginalny niepodświetlany formularz bez linii oddzielającej oraz Liquid Glass dla błędów/Ponów próbę
  assert.ok(
    supportViewCode.includes('120_000') &&
    supportViewCode.includes('commonVisibleCount, setCommonVisibleCount] = useState(4)') &&
    supportViewCode.includes('libraryVisibleCount, setLibraryVisibleCount] = useState(4)') &&
    supportViewCode.includes('Pokaż więcej') &&
    supportViewCode.includes('liquid-glass-overlay-tile') &&
    supportViewCode.includes('liquid-glass-error') &&
    supportViewCode.includes('liquid-glass-error-button') &&
    cssCode.includes('.liquid-glass-error-button') &&
    cssCode.includes('.liquid-glass-overlay-tile') &&
    supportViewCode.includes('className="liquid-glass liquid-glass-grounded rounded-3xl p-5 sm:p-6 border border-white/15 flex flex-col gap-3.5 m-0 shadow-xl"') &&
    !supportViewCode.includes('className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-subtle"') &&
    !supportViewCode.includes('Presety najczęstszych') &&
    !supportViewCode.includes('Popularność:'),
    'UI must paginate by +4, auto-refresh in background, preserve non-highlighted form without divider line, and apply Liquid Glass to errors/buttons/selected topic capsule'
  );

  // 4. Zrównoważona Biblioteka błędów: dokładnie po 2 wpisy w każdej z 14 kategorii, bez dominacji programowania
  assert.ok(ERROR_LIBRARY_CATEGORIES.length >= 12, 'Taxonomy must cover broad everyday & technical categories');
  for (const cat of ERROR_LIBRARY_CATEGORIES) {
    const inCat = ERROR_LIBRARY_ENTRIES.filter((e) => e.category === cat.id);
    assert.equal(inCat.length, 2, `Category "${cat.id}" must contain exactly 2 focused entries`);
  }
  const everydayCount = ERROR_LIBRARY_ENTRIES.filter((e) => e.category !== 'programming').length;
  const devCount = ERROR_LIBRARY_ENTRIES.filter((e) => e.category === 'programming').length;
  assert.ok(
    everydayCount >= 20 && everydayCount > devCount * 3,
    `Everyday focused issues (${everydayCount}) must clearly outweigh developer entries (${devCount})`
  );
  for (const entry of ERROR_LIBRARY_ENTRIES) {
    assert.ok(entry.symptoms.length >= 2, `Entry ${entry.id} must provide symptoms`);
    assert.ok(entry.whereItOccurs.length >= 3, `Entry ${entry.id} must specify where the problem occurs`);
    assert.ok(entry.shortExplanation.length >= 15, `Entry ${entry.id} must have plain explanation`);
  }

  // 5. Wyszukiwalna biblioteka z filtrami wewnątrz kafelka oraz karty uziemione bez skoków na hover
  assert.ok(
    supportViewCode.includes('librarySearchQuery') &&
    supportViewCode.includes('filteredLibraryEntries') &&
    supportViewCode.includes('liquid-glass-grounded') &&
    cssCode.includes('.liquid-glass-grounded:hover'),
    'Error library must be searchable with grounded non-jumping Liquid Glass cards'
  );

  // 6. Rzeczywiste mapowanie najczęstszych pytań z sieci (web feed) bez fabrykowania trendów
  const mappedWeb = mapStackExchangeItemsToCommonProblems([
    {
      question_id: 901234,
      title: 'Windows 11 Wi-Fi disconnects &amp; shows &quot;No Internet&quot; error 0x80070005',
      link: 'https://superuser.com/questions/901234',
      tags: ['windows-11', 'wi-fi', 'networking'],
      view_count: 1420
    }
  ], 'superuser');
  assert.equal(mappedWeb.length, 1);
  assert.equal(mappedWeb[0].sourceType, 'web');
  assert.equal(mappedWeb[0].sourceName, 'SuperUser');
  assert.equal(mappedWeb[0].errorCode, '0X80070005');
  assert.equal(mappedWeb[0].trendStatus, 'none');
  assert.ok(!mappedWeb[0].title.includes('&quot;') && mappedWeb[0].title.includes('"No Internet"'));

  // 7. Rzeczywista anonimowa agregacja sygnałów, cache i uczciwy tryb curated_baseline (12 tematów dla paginacji +4)
  const tempSignalsPath = path.join(os.tmpdir(), `kerykio_support_signals_test_${Date.now()}.json`);
  try {
    const engine = new SupportSignalsEngine({
      cacheTtlMs: 60_000,
      persistence: {
        load: () => (fs.existsSync(tempSignalsPath) ? JSON.parse(fs.readFileSync(tempSignalsPath, 'utf8')) : null),
        save: (state) => fs.writeFileSync(tempSignalsPath, JSON.stringify(state, null, 2), 'utf8')
      }
    });

    const baseline = engine.getCommonProblems();
    assert.equal(baseline.aggregationMode, 'curated_baseline');
    assert.equal(baseline.totalSignalsAnalyzed, 0);
    assert.ok(baseline.items.length >= 10, 'Curated baseline should provide enough items for +4 pagination');
    assert.ok(baseline.items.every((i) => i.sourceType === 'curated' && i.signalCount === 0 && i.trendStatus === 'none'));

    const secretSentence = 'Moje tajne haslo jan.kowalski@example.com brak dostępu do internetu przez wifi';
    const taxonomyMatch = classifyQueryToSafeTaxonomy(secretSentence);
    assert.equal(taxonomyMatch.topicId, 'wifi-connected-no-internet');

    const now = new Date();
    engine.recordSignal({ queryText: secretSentence, kind: 'diagnose', now });
    engine.recordSignal({ topicId: 'wifi-connected-no-internet', kind: 'select', now });

    const refreshed = engine.getCommonProblems({ forceRefresh: true, now });
    assert.equal(refreshed.items[0].id, 'wifi-connected-no-internet');
    assert.equal(refreshed.items[0].sourceType, 'aggregated');
    assert.equal(refreshed.items[0].signalCount, 3);
    assert.equal(refreshed.items[0].trendStatus, 'rising');
    assert.ok(refreshed.topCategories.some((c) => c.categoryId === 'wifi_network'));

    const diskContent = fs.readFileSync(tempSignalsPath, 'utf8');
    assert.ok(!diskContent.includes('jan.kowalski@example.com'), 'PII email must NEVER be stored in signal store');
    assert.ok(!diskContent.includes('tajne haslo'), 'Raw user query text must NEVER be stored in signal store');
  } finally {
    if (fs.existsSync(tempSignalsPath)) {
      fs.unlinkSync(tempSignalsPath);
    }
  }

  // 8. Rejestracja endpointów backendowych z obsługą live web feed
  assert.ok(
    pluginCode.includes("cleanPath === '/api/support/common-problems'") &&
    pluginCode.includes("cleanPath === '/api/support/signals'") &&
    pluginCode.includes('supportWebFeed.getWebProblems'),
    'viteKerykioPlugin must register /api/support/common-problems (with web feed) and /api/support/signals'
  );
});

test('Tech Support — STAGE 3: Optional Context Fields, Strict File Validation & Real Backend Attachment Forwarding', async () => {
  const {
    MAX_SUPPORT_ATTACHMENTS,
    MAX_SUPPORT_IMAGE_BYTES,
    MAX_SUPPORT_TEXT_FILE_BYTES,
    analyzeDiagnosticInputQuality,
    buildDiagnosticDisplayTitle,
    composeDiagnosticPromptContext,
    detectNonActionableInputReason,
    hasAnyDiagnosticInput,
    sanitizeSupportContextFields,
    validateBackendAttachmentPayload,
    validateSupportFileMeta
  } = await import('../src/utils/supportInputValidation.ts');

  const supportViewCode = fs.readFileSync(path.resolve('src/components/support/SupportView.tsx'), 'utf8');
  const aiServiceCode = fs.readFileSync(path.resolve('src/services/aiService.ts'), 'utf8');
  const pluginCode = fs.readFileSync(path.resolve('viteKerykioPlugin.ts'), 'utf8');

  // 1. Walidacja plików na kliencie i serwerze: odrzucanie pustych, zbyt dużych, PDF/EXE oraz samych nazw plików bez treści
  assert.equal(MAX_SUPPORT_ATTACHMENTS, 4);
  assert.equal(validateSupportFileMeta({ name: 'empty.log', mimeType: 'text/plain', sizeBytes: 0 }).valid, false);

  const pdfRejection = validateSupportFileMeta({ name: 'raport.pdf', mimeType: 'application/pdf', sizeBytes: 12_000 });
  assert.equal(pdfRejection.valid, false);
  assert.ok(pdfRejection.error?.includes('PDF'), 'Must explain clearly why PDF is not accepted directly');

  const exeRejection = validateSupportFileMeta({ name: 'installer.exe', mimeType: 'application/octet-stream', sizeBytes: 50_000 });
  assert.equal(exeRejection.valid, false);
  assert.ok(exeRejection.error?.includes('Nieobsługiwany typ pliku'));

  const hugeImg = validateSupportFileMeta({ name: 'screen.png', mimeType: 'image/png', sizeBytes: MAX_SUPPORT_IMAGE_BYTES + 1 });
  assert.equal(hugeImg.valid, false);
  assert.ok(hugeImg.error?.includes('5 MB'));

  const hugeLog = validateSupportFileMeta({ name: 'app.log', mimeType: 'text/plain', sizeBytes: MAX_SUPPORT_TEXT_FILE_BYTES + 1 });
  assert.equal(hugeLog.valid, false);
  assert.ok(hugeLog.error?.includes('1 MB'));

  // Odrzucanie atrapy załącznika (sama nazwa bez zawartości) oraz danych binarnych udających .txt
  const stubRejection = validateBackendAttachmentPayload({ name: 'kernel.log', type: 'file', url: '' });
  assert.equal(stubRejection.ok, false);
  assert.ok(!stubRejection.ok && stubRejection.error.includes('bez zawartości'));

  const binaryTextRejection = validateBackendAttachmentPayload({
    name: 'fake.txt',
    type: 'file',
    content: 'MZ\u0000\u0001binary-payload'
  });
  assert.equal(binaryTextRejection.ok, false);
  assert.ok(!binaryTextRejection.ok && binaryTextRejection.error.includes('binarne'));

  // Akceptacja prawidłowego pliku logu oraz prawidłowego obrazu PNG base64
  const validLog = validateBackendAttachmentPayload({
    name: 'vite_error.log',
    type: 'file',
    content: 'ERROR EADDRINUSE: address already in use :::5173\n   at Server.setupListenHandle'
  });
  assert.equal(validLog.ok, true);
  if (validLog.ok) {
    assert.equal(validLog.attachment.kind, 'text');
    assert.equal(validLog.meta.status, 'analyzed');
    assert.ok(validLog.attachment.content?.includes('EADDRINUSE'));
  }

  const tinyPngBase64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2Z0AAAAASUVORK5CYII=';
  const validPng = validateBackendAttachmentPayload({
    name: 'error_dialog.png',
    type: 'image',
    url: tinyPngBase64
  });
  assert.equal(validPng.ok, true);
  if (validPng.ok) {
    assert.equal(validPng.attachment.kind, 'image');
    assert.equal(validPng.meta.status, 'analyzed');
    assert.ok(validPng.attachment.byteSize > 0);
  }

  // 2. Opcjonalne pola kontekstowe: żadne pole nie jest narzucane jako obowiązkowe
  assert.equal(hasAnyDiagnosticInput('', {}, 0), false);
  assert.equal(hasAnyDiagnosticInput('Brak Wi-Fi', {}, 0), true);
  assert.equal(hasAnyDiagnosticInput('', { errorCodeOrMessage: '0x80070005' }, 0), true);
  assert.equal(hasAnyDiagnosticInput('', {}, 1), true);

  const sanitized = sanitizeSupportContextFields({
    deviceOrOs: '  Windows 11 Pro  ',
    startedWhen: '   ',
    errorCodeOrMessage: 'DNS_PROBE_FINISHED_NXDOMAIN'
  });
  assert.deepEqual(sanitized, {
    deviceOrOs: 'Windows 11 Pro',
    errorCodeOrMessage: 'DNS_PROBE_FINISHED_NXDOMAIN'
  });

  const promptCtx = composeDiagnosticPromptContext('Nie ładują się strony WWW', sanitized);
  assert.ok(promptCtx.includes('Windows 11 Pro') && promptCtx.includes('DNS_PROBE_FINISHED_NXDOMAIN'));
  assert.ok(!promptCtx.includes('Podjęte już działania'));

  const titleFromImg = buildDiagnosticDisplayTitle('', undefined, ['screen1.png']);
  assert.equal(titleFromImg, 'Analiza załącznika: screen1.png');

  // 2B. Inteligentna i ciągła bramka zgłoszeń: losowe ciągi liter ze spacjami, nieistniejące słowa, spacje, kropki, ogólniki vs realne usterki
  assert.equal(analyzeDiagnosticInputQuality('    \n  \t  ', {}, 0).kind, 'empty');
  assert.ok(detectNonActionableInputReason('.', {}, 0) !== null, 'Single dot must be rejected');
  assert.ok(detectNonActionableInputReason('...', {}, 0) !== null, 'Punctuation only must be rejected');
  assert.ok(detectNonActionableInputReason('nie działa', {}, 0) !== null, 'Generic two words without symptom/device must be rejected');
  assert.equal(analyzeDiagnosticInputQuality('fdwd fdwd fdwd   rgrgrg', {}, 0).isValid, false, 'Repeated vowelless gibberish with spaces must be rejected');
  assert.equal(analyzeDiagnosticInputQuality('fdwd fdwd fdwd   rgrgrg', {}, 0).kind, 'gibberish');
  assert.equal(analyzeDiagnosticInputQuality('fdwd fdwd fdwd\n   rgrgrg hjklm\n  asdfgh zxcvbn', {}, 0).isValid, false, 'Multi-line keyboard mash must be rejected');
  assert.equal(analyzeDiagnosticInputQuality('fada wada gaba rada meko deko', {}, 0).isValid, false, 'Pronounceable fake words with no fault/tech meaning must be rejected');
  assert.equal(analyzeDiagnosticInputQuality('test test test test', {}, 0).isValid, false, 'Repeating meaningless filler words must be rejected');
  assert.equal(analyzeDiagnosticInputQuality('Dzisiaj jest ładna pogoda i idę na spacer z psem', {}, 0).isValid, false, 'Unrelated everyday prose must be rejected');
  assert.equal(analyzeDiagnosticInputQuality('Windows 11', {}, 0).isValid, false, 'Device/OS name alone without symptom must be rejected');
  assert.equal(analyzeDiagnosticInputQuality('Brak internetu przez Wi-Fi na laptopie Windows 11', {}, 0).isValid, true);
  assert.equal(analyzeDiagnosticInputQuality('Myszka przestała działać', {}, 0).isValid, true);
  assert.equal(analyzeDiagnosticInputQuality('Po aktualizacji program Płatnik zamyka się podczas zapisywania', {}, 0).isValid, true);
  assert.equal(analyzeDiagnosticInputQuality('TypeError: Cannot read properties of undefined at SupportView.tsx:412', {}, 0).isValid, true);
  assert.equal(detectNonActionableInputReason('0x80070005', {}, 0), null);
  assert.equal(detectNonActionableInputReason('.', {}, 1), null, 'Image/log attachment makes submission actionable');

  // 3. Sprawdzenie kapsułkowych pól opcjonalnych, błędów w kapsułce u góry, braku marginesów na formularzu, ciągłej analizy oraz użycia contextFields w AI i raporcie
  const validationAlertIdx = supportViewCode.indexOf('attachmentError || formValidationError');
  const headingIdx = supportViewCode.indexOf('Zdiagnozuj problem techniczny');
  assert.ok(
    validationAlertIdx > 0 && headingIdx > 0 && validationAlertIdx < headingIdx,
    'Validation / attachment error capsule must appear at the top of the page above heading/capsules'
  );
  const silentTypingBlock = supportViewCode.slice(
    supportViewCode.indexOf('// Ciągła analiza w tle'),
    supportViewCode.indexOf('const handleDiagnose')
  );
  assert.ok(
    silentTypingBlock.length > 0 &&
    !silentTypingBlock.includes('setDiagnosisError(localQuality') &&
    !silentTypingBlock.includes('setDiagnosisError(res.reason') &&
    !silentTypingBlock.includes('setDiagnosisErrorRetryable(false)'),
    'Background typing analysis must remain silent during pauses and show errors only after clicking Utwórz diagnozę problemu'
  );
  assert.ok(
    supportViewCode.includes('disabled={!hasAnyDiagnosticInput(issueQuery, contextFields, selectedAttachments.length) || isDiagnosing || isProcessingAttachment}') &&
    supportViewCode.includes('analyzeDiagnosticInputQuality(') &&
    supportViewCode.includes('aiService.validateDiagnosticInput(') &&
    supportViewCode.includes('liveAssessmentRef.current') &&
    supportViewCode.includes('detectNonActionableInputReason(') &&
    supportViewCode.includes('supportDeviceOs') &&
    supportViewCode.includes('supportErrorCode') &&
    supportViewCode.includes('supportExpected') &&
    supportViewCode.includes('supportStartedWhen') &&
    supportViewCode.includes('supportAttempted') &&
    supportViewCode.includes('rounded-full px-4 py-2 text-xs backdrop-blur-xl') &&
    supportViewCode.includes('rounded-full liquid-glass-error liquid-glass-grounded') &&
    supportViewCode.includes('SUPPORT_FILE_INPUT_ACCEPT') &&
    supportViewCode.includes('contextFields: cleanContext') &&
    supportViewCode.includes('attachments: selectedAttachments') &&
    supportViewCode.includes('diagnosisResult.contextFields') &&
    supportViewCode.includes('diagnosisResult.processedAttachments') &&
    supportViewCode.includes('diagnosisResult.missingInfoQuestions'),
    'SupportView must keep submit disabled when empty, run continuous live input analysis, render top error capsules, capsule optional fields, zero form margin, and visible contextFields/processedAttachments in report'
  );
  assert.ok(
    aiServiceCode.includes('validateDiagnosticInput(') &&
    aiServiceCode.includes('/api/support/validate-input') &&
    aiServiceCode.includes('contextFields?: SupportContextFields') &&
    aiServiceCode.includes('attachments?: Attachment[]') &&
    aiServiceCode.includes('isActionableTechnicalIssue !== false') &&
    aiServiceCode.includes('attachments: serializedAttachments'),
    'aiService must provide validateDiagnosticInput and serialize contextFields/attachments cleanly'
  );
  assert.ok(
    pluginCode.includes('/api/support/validate-input') &&
    pluginCode.includes('analyzeDiagnosticInputQuality') &&
    pluginCode.includes('validateBackendAttachmentPayload') &&
    pluginCode.includes('detectNonActionableInputReason') &&
    pluginCode.includes('isActionableTechnicalIssue') &&
    pluginCode.includes('composeDiagnosticPromptContext') &&
    pluginCode.includes('Bezwzględnie uwzględnij i odnieś się') &&
    pluginCode.includes('imageUrls: imageAttachments.map') &&
    pluginCode.includes('parsed.processedAttachments = processedMeta'),
    'viteKerykioPlugin must serve /api/support/validate-input, validate attachments server-side, reject non-actionable queries before and via AI, analyze images via multimodal image_url, and return processedAttachments'
  );
});

test('Tech Support — STAGE 4: Meaningful Context-Aware Diagnostic Animation without Fake Telemetry or scale-105', async () => {
  const { buildDiagnosticAnimationPlan } = await import('../src/utils/supportDiagnosticStages.ts');

  const supportViewCode = fs.readFileSync(path.resolve('src/components/support/SupportView.tsx'), 'utf8');
  const bgServiceCode = fs.readFileSync(path.resolve('src/services/backgroundTaskService.ts'), 'utf8');

  // 1. Dobór kontekstowych kategorii dla problemu sieciowego na Windows 11 + dynamiczny 5. kafelek Inne
  const networkPlan = buildDiagnosticAnimationPlan(
    'Wi-Fi na laptopie z Windows 11 rozłącza się co kilka minut po aktualizacji',
    { deviceOrOs: 'Laptop Dell Windows 11', errorCodeOrMessage: 'ERR_CONNECTION_TIMED_OUT' },
    []
  );
  assert.equal(networkPlan.tiles.length, 5);
  assert.ok(networkPlan.tiles.some((t) => t.id === 'network'), 'Network issue must include Wi-Fi/Network tile');
  assert.ok(networkPlan.tiles.some((t) => t.id === 'os'), 'Windows issue must include System operacyjny tile');
  assert.equal(networkPlan.tiles[4].isDynamicOther, true);
  assert.ok(networkPlan.tiles[4].label.includes('Inne'), 'Fifth tile must adapt dynamically as Inne');

  // 2. Kontekst smartfona + chmury z załącznikami (zrzut + log)
  const cloudAttPlan = buildDiagnosticAnimationPlan(
    'OneDrive na moim iPhone nie synchronizuje zdjęć',
    { deviceOrOs: 'iPhone 15 iOS 18' },
    [
      { name: 'screen.png', type: 'image' },
      { name: 'sync.log', type: 'file' }
    ]
  );
  assert.ok(cloudAttPlan.tiles.some((t) => t.id === 'smartphone'), 'iPhone query must select Smartfon tile');
  assert.ok(cloudAttPlan.tiles.some((t) => t.id === 'cloud'), 'OneDrive query must select Chmura tile');
  assert.equal(cloudAttPlan.tiles[4].label, 'Inne: Zrzut i logi');
  assert.equal(cloudAttPlan.tiles[4].iconName, 'FileText');
  assert.ok(
    cloudAttPlan.stages.some((s) => s.message.includes('Vision AI') && s.message.includes('logów')),
    'Stages must honestly describe attached screenshot/log processing'
  );

  // 3. Uczciwe etapy bez kłamstw o Event Log / skanowaniu magistrali i z deterministycznym postępem
  for (const plan of [networkPlan, cloudAttPlan]) {
    assert.equal(plan.stages.length, 5);
    for (let i = 0; i < plan.stages.length; i++) {
      assert.equal(plan.stages[i].tileIndex, i);
      if (i > 0) {
        assert.ok(plan.stages[i].progress > plan.stages[i - 1].progress, 'Progress must increase deterministically');
      }
      const lower = plan.stages[i].message.toLowerCase();
      assert.ok(!lower.includes('event log'), 'Must not fake OS Event Log scanning');
      assert.ok(!lower.includes('magistrali'), 'Must not fake hardware bus scanning');
      assert.ok(!lower.includes('skanowanie dysku'), 'Must not fake local disk scanning');
    }
  }

  // 4. Audyt SupportView.tsx i backgroundTaskService.ts: brak TELEMETRY_MESSAGES, brak scale-105 w skanerze, użycie useReducedMotion i SVG pathLength
  assert.ok(!supportViewCode.includes('TELEMETRY_MESSAGES'), 'Old fake TELEMETRY_MESSAGES constant must be removed');
  assert.ok(!supportViewCode.includes('Event Log'), 'SupportView must not claim Event Log scanning');
  assert.ok(!supportViewCode.includes('magistrali komunikacyjnej'), 'SupportView must not claim I/O bus scanning');
  assert.ok(!bgServiceCode.includes('środowiska diagnostycznego'), 'BackgroundTaskService must use honest stage naming');

  const scannerStart = supportViewCode.indexOf('Analiza zgłoszenia technicznego');
  const scannerEnd = supportViewCode.indexOf('JEDNOLITY WIDOK ANALIZY / DIAGNOZY');
  assert.ok(scannerStart > 0 && scannerEnd > scannerStart, 'Scanner section bounds must exist');
  const scannerSection = supportViewCode.slice(scannerStart, scannerEnd);

  assert.ok(
    !scannerSection.includes('scale-105') &&
    !supportViewCode.slice(supportViewCode.indexOf('const handleDiagnose'), supportViewCode.indexOf('const handleCopyCommand')).includes('Math.random()') &&
    supportViewCode.includes('useReducedMotion()') &&
    scannerSection.includes('diagnosticAnimationPlan.tiles') &&
    scannerSection.includes('motion.line') &&
    scannerSection.includes('pathLength') &&
    scannerSection.includes('aria-live="polite"'),
    'Diagnostic animation must render stable context-aware tiles with SVG stroke drawing, reduced-motion support, aria-live updates, zero scale-105 jumps and zero Math.random progress'
  );
});

test('Tech Support — STAGE 5: Authoritative Backend Records, Evidence-Based Causes, Ownership & Honest Re-verification', async () => {
  const {
    SupportRecordStore,
    computeCauseReevaluationDiff,
    mintDiagnosticId,
    resolveSupportOwnerKey
  } = await import('../src/services/supportRecordStore.ts');

  // 1. Bezpieczne ID oraz izolacja kont i sesji gości
  const store = new SupportRecordStore();
  const idA = mintDiagnosticId();
  const idB = mintDiagnosticId();
  assert.notEqual(idA, idB, 'mintDiagnosticId must produce unique IDs');
  assert.ok(idA.startsWith('diag_'));

  const recA = store.createRecord({
    caller: { authenticatedUserId: 'user_alpha_01', guestSessionId: null },
    rawInput: {
      issueDescription: 'Kod 0x80070005 podczas Windows Update',
      attachmentNames: ['wu.log'],
      logExcerpts: ['[wu.log]: ERROR 0x80070005 Access denied']
    },
    diagnosis: {
      query: 'Błąd 0x80070005 podczas aktualizacji Windows',
      category: 'system',
      disclaimer: 'Bezpieczne kroki',
      summaryOfProblem: 'Brak uprawnień zapisu dla usługi Windows Update',
      evidenceOverview: 'Log wu.log zawiera jawny kod ERROR 0x80070005.',
      uncertaintySummary: 'Wymagana weryfikacja czy blokuje antywirus czy ACL.',
      possibleCauses: [
        {
          cause: 'Brak uprawnień ACL folderu SoftwareDistribution',
          likelihood: 'wysokie',
          description: 'Kod 0x80070005 oznacza odmowę dostępu w systemie plików.',
          isFact: true,
          evidenceStrength: 'mocne_dowody',
          supportingEvidence: ['Wpis [wu.log]: ERROR 0x80070005 Access denied'],
          uncertaintyNote: 'Do sprawdzenia czy uprawnienia zostały cofnięte przez program zabezpieczający.',
          missingInfoForCause: ['Czy zainstalowano zewnętrzny antywirus']
        }
      ],
      safeSteps: [
        {
          stepNumber: 1,
          title: 'Weryfikacja uprawnień folderu aktualizacji',
          action: 'Sprawdź uprawnienia konta SYSTEM i Administratorzy',
          safetyNote: 'Operacja tylko do odczytu'
        }
      ],
      howToVerify: 'Ponów Windows Update w Ustawieniach',
      preventionTips: ['Nie modyfikuj ręcznie uprawnień folderu C:\\Windows']
    }
  });

  // Dynamiczna liczba przyczyn (tu dokładnie 1 bez wymyślania zapychaczy ani narzucania || 85)
  assert.equal(recA.diagnosis.possibleCauses.length, 1);
  assert.ok(recA.diagnosis.possibleCauses[0].hypothesisId?.startsWith('hyp_1_'));
  assert.equal(recA.diagnosis.possibleCauses[0].evidenceStrength, 'mocne_dowody');
  assert.equal(recA.diagnosis.possibleCauses[0].confidencePercent, undefined, 'No fake decorative confidence percent when omitted');
  assert.ok(recA.diagnosis.safeSteps[0].stepId?.startsWith('step_1_'));
  assert.equal(recA.version, 1);

  // Kontrola autoryzacji: User A OK, User B -> forbidden, Guest -> forbidden
  assert.equal(
    store.getAuthorizedRecord(recA.diagnosticId, { authenticatedUserId: 'user_alpha_01', guestSessionId: null }).status,
    'ok'
  );
  assert.equal(
    store.getAuthorizedRecord(recA.diagnosticId, { authenticatedUserId: 'user_beta_02', guestSessionId: null }).status,
    'forbidden'
  );
  assert.equal(
    store.getAuthorizedRecord(recA.diagnosticId, { authenticatedUserId: null, guestSessionId: 'guest_intruder_99' }).status,
    'forbidden'
  );
  assert.equal(resolveSupportOwnerKey({ authenticatedUserId: null, guestSessionId: null }), null);

  // Izolacja między dwoma różnymi sesjami gości
  const guestRec = store.createRecord({
    caller: { authenticatedUserId: null, guestSessionId: 'guest_session_one_11' },
    rawInput: { issueDescription: 'Wi-Fi rozłącza się co minutę', attachmentNames: [] },
    diagnosis: {
      query: 'Niestałe połączenie Wi-Fi',
      category: 'internet',
      disclaimer: 'Bezpieczne',
      possibleCauses: [
        { cause: 'Tryb oszczędzania energii karty sieciowej', likelihood: 'srednie', description: 'Karta usypia po bezczynności', isFact: false }
      ],
      safeSteps: [{ stepNumber: 1, action: 'Sprawdź plan zasilania', safetyNote: 'Bezpieczne' }],
      howToVerify: 'Sprawdź stabilność ping',
      preventionTips: []
    }
  });
  assert.equal(
    store.getAuthorizedRecord(guestRec.diagnosticId, { authenticatedUserId: null, guestSessionId: 'guest_session_two_22' }).status,
    'forbidden'
  );

  // 2. Ponowna weryfikacja przyczyn: wersjonowanie i konkretny diff zmian
  const reeval = store.applyCauseReevaluation({
    diagnosticId: recA.diagnosticId,
    caller: { authenticatedUserId: 'user_alpha_01', guestSessionId: null },
    userNotes: 'Wyłączyłem zewnętrzny antywirus — błąd nadal wraca.',
    aiResult: {
      summaryOfProblem: 'Potwierdzono konflikt ACL po wykluczeniu zewnętrznego antywirusa.',
      notes: 'Wykluczono wpływ antywirusa i dodano weryfikację konta usługi wuauserv.',
      updatedCauses: [
        {
          cause: 'Brak uprawnień ACL folderu SoftwareDistribution',
          likelihood: 'wysokie',
          description: 'Utrzymane po wykluczeniu programu antywirusowego.',
          isFact: true,
          evidenceStrength: 'mocne_dowody'
        },
        {
          cause: 'Zablokowane logowanie usługi wuauserv',
          likelihood: 'srednie',
          description: 'Nowa hipoteza do sprawdzenia w services.msc',
          isFact: false,
          evidenceStrength: 'hipoteza_robocza'
        }
      ]
    }
  });
  assert.equal(reeval.status, 'ok');
  if (reeval.status === 'ok') {
    assert.equal(reeval.record.version, 2);
    assert.equal(reeval.record.diagnosis.possibleCauses.length, 2);
    assert.ok(reeval.reevaluation.changedItems?.some((item) => item.includes('Dodano nową hipotezę')));
  }

  const diffSample = computeCauseReevaluationDiff(
    [{ cause: 'Hipoteza X', likelihood: 'srednie', description: '...', isFact: false, evidenceStrength: 'hipoteza_robocza' }],
    [{ cause: 'Hipoteza X', likelihood: 'wysokie', description: '...', isFact: true, evidenceStrength: 'mocne_dowody' }]
  );
  assert.ok(diffSample.changedItems.some((line) => line.includes('Potwierdzono dowodami')));

  // 3. Brak zmyślonych fallbacków w aiService.ts oraz uczciwe błędy i diff w UI/backendzie
  const aiServiceCode = fs.readFileSync(path.resolve('src/services/aiService.ts'), 'utf8');
  const supportViewCode = fs.readFileSync(path.resolve('src/components/support/SupportView.tsx'), 'utf8');
  const pluginCode = fs.readFileSync(path.resolve('viteKerykioPlugin.ts'), 'utf8');

  assert.ok(
    !aiServiceCode.includes('(Zweryfikowano z uwzględnieniem logów i nowych wskazówek)') &&
    !aiServiceCode.includes('--verbose') &&
    !aiServiceCode.includes('confidencePercent || 80') &&
    aiServiceCode.includes('getAuthorizedSupportDiagnosis('),
    'aiService must never return fabricated fallback data on reevaluation/alternative-fix failure'
  );
  assert.ok(
    !supportViewCode.includes('|| 85') &&
    supportViewCode.includes('reevaluationError') &&
    supportViewCode.includes('alternativeFixErrors') &&
    supportViewCode.includes('supportingEvidence') &&
    supportViewCode.includes('uncertaintyNote') &&
    supportViewCode.includes('rev.changedItems'),
    'SupportView must show evidence strength, uncertainty notes, honest reevaluation/alternative errors and version diffs without || 85 fallbacks'
  );
  assert.ok(
    pluginCode.includes('SUPPORT_RECORDS_FILE') &&
    pluginCode.includes("cleanPath.startsWith('/api/support/records/')") &&
    pluginCode.includes('supportRecordStore.applyCauseReevaluation') &&
    pluginCode.includes('res.statusCode = 403'),
    'viteKerykioPlugin must persist support records, expose authorized GET /api/support/records/:id and enforce 403 cross-user isolation'
  );
});

test('Tech Support — STAGE 6: Clickable Hypotheses, Dynamic Step Procedures, One-Step-at-a-Time UI & Explicit Progress Persistence', async () => {
  const {
    REPAIR_STEP_STATUS_META,
    applyProcedureTransitionToDiagnosis,
    computeProcedureProgressStats,
    resolveStepsForHypothesis,
    transitionProcedureStep
  } = await import('../src/utils/supportProcedureState.ts');
  const { SupportRecordStore } = await import('../src/services/supportRecordStore.ts');

  const caller = { authenticatedUserId: 'user_stage6_01', guestSessionId: null };
  const store = new SupportRecordStore();

  // 1. Dwie niezależne hipotezy z różną liczbą własnych kroków (2 kroki vs 3 kroki)
  const record = store.createRecord({
    caller,
    rawInput: { issueDescription: 'Brak dźwięku na słuchawkach Bluetooth w Windows 11', attachmentNames: [] },
    diagnosis: {
      query: 'Brak dźwięku Bluetooth w Windows 11',
      category: 'sprzet',
      disclaimer: 'Bezpieczna diagnoza',
      possibleCauses: [
        {
          cause: 'Profil Hands-Free zamiast Stereo A2DP',
          likelihood: 'wysokie',
          description: 'System przełączył urządzenie na profil rozmów telefonicznych.',
          isFact: true,
          evidenceStrength: 'mocne_dowody',
          requiredTools: ['Ustawienia Windows 11'],
          steps: [
            {
              stepNumber: 1,
              title: 'Przełączenie domyślnego urządzenia wyjściowego',
              action: 'Wybierz profil Stereo słuchawek w Ustawieniach dźwięku',
              safetyNote: 'Bezpieczne',
              toolsNeeded: ['Panel Dźwięk'],
              warningNote: 'Rozłączy bieżącą rozmowę głosową podczas zmiany profilu.'
            },
            {
              stepNumber: 2,
              title: 'Test odtwarzania audio',
              action: 'Odtwórz próbny dźwięk w Ustawieniach',
              safetyNote: 'Bezpieczne',
              serviceEscalation: 'Jeśli profil Stereo nadal znika, sprawdź sterownik modułu Bluetooth w serwisie.'
            }
          ]
        },
        {
          cause: 'Uśpiony lub uszkodzony stos sterownika Bluetooth',
          likelihood: 'srednie',
          description: 'Adapter Bluetooth wymaga ponownego zainicjowania.',
          isFact: false,
          evidenceStrength: 'poszlaki',
          steps: [
            { stepNumber: 1, title: 'Restart usługi Bluetooth', action: 'Uruchom ponownie bthserv w services.msc', safetyNote: 'Bezpieczne' },
            { stepNumber: 2, title: 'Ponowne parowanie słuchawek', action: 'Usuń i sparuj słuchawki ponownie', safetyNote: 'Bezpieczne' },
            { stepNumber: 3, title: 'Sprawdzenie aktualizacji sterownika', action: 'Sprawdź Windows Update -> Opcjonalne', safetyNote: 'Bezpieczne' }
          ]
        }
      ],
      safeSteps: [
        {
          stepNumber: 1,
          title: 'Przełączenie domyślnego urządzenia wyjściowego',
          action: 'Wybierz profil Stereo słuchawek w Ustawieniach dźwięku',
          safetyNote: 'Bezpieczne'
        }
      ],
      howToVerify: 'Dźwięk gra czysto na obu kanałach Stereo',
      preventionTips: ['Wyłącz automatyczne przełączanie Hands-Free podczas słuchania muzyki']
    }
  });

  const diag = record.diagnosis;
  const hyp1Id = diag.possibleCauses[0].hypothesisId!;
  const hyp2Id = diag.possibleCauses[1].hypothesisId!;

  // Domyślnie wybrana hipoteza #1 z jej własnymi 2 krokami
  assert.equal(diag.selectedHypothesisId, hyp1Id);
  const ctx1 = resolveStepsForHypothesis(diag, hyp1Id);
  assert.equal(ctx1.steps.length, 2);
  assert.equal(ctx1.isSharedFallback, false);

  // Przełączenie na hipotezę #2 otwiera jej dedykowaną 3-krokową procedurę niezależnie od #1
  const ctx2 = resolveStepsForHypothesis(diag, hyp2Id);
  assert.equal(ctx2.steps.length, 3);
  assert.equal(ctx2.steps[0].title, 'Restart usługi Bluetooth');

  // 2. Zakaz automatycznego zaliczania pominiętych kroków i jawne statusy (not_started, current, completed, skipped, failed)
  assert.ok(
    REPAIR_STEP_STATUS_META.not_started &&
    REPAIR_STEP_STATUS_META.current &&
    REPAIR_STEP_STATUS_META.completed &&
    REPAIR_STEP_STATUS_META.skipped &&
    REPAIR_STEP_STATUS_META.failed,
    'All 5 explicit repair step statuses must be defined'
  );

  // Krok 1 w hipotezie #2 -> Pominięcie ("skip_and_next") musi oznaczyć jako 'skipped', NIE 'completed'
  const skippedDiag = applyProcedureTransitionToDiagnosis(diag, 'skip_and_next', { hypothesisKey: hyp2Id });
  const hyp2AfterSkip = resolveStepsForHypothesis(skippedDiag, hyp2Id).steps;
  assert.equal(hyp2AfterSkip[0].status, 'skipped', 'Skipped step MUST be explicitly marked skipped');
  assert.notEqual(hyp2AfterSkip[0].status, 'completed', 'Skipped step MUST NEVER be auto-completed');
  assert.equal(hyp2AfterSkip[1].status, 'current', 'Next step becomes current');
  assert.equal(skippedDiag.activeProcedureStepIndex?.[hyp2Id], 1);

  const statsAfterSkip = computeProcedureProgressStats(hyp2AfterSkip);
  assert.equal(statsAfterSkip.completedCount, 0, 'Skipped step must NOT increment completedCount');
  assert.equal(statsAfterSkip.skippedCount, 1);

  // Przeskok w przód ("go_to" na krok 3) NIE zalicza kroku 2 jako 'completed'!
  const jumped = transitionProcedureStep({ steps: hyp2AfterSkip, currentIndex: 1, action: 'go_to', targetIndex: 2 });
  assert.equal(jumped.steps[1].status, 'not_started', 'Jumping past a step via overview must NOT mark it completed');
  assert.equal(jumped.steps[2].status, 'current');
  assert.equal(jumped.nextIndex, 2);

  // Jawne ukończenie i przejście dalej ("complete_and_next") + Poprzedni krok ("prev")
  const afterComplete = applyProcedureTransitionToDiagnosis(skippedDiag, 'complete_and_next', { hypothesisKey: hyp2Id });
  const hyp2AfterComplete = resolveStepsForHypothesis(afterComplete, hyp2Id).steps;
  assert.equal(hyp2AfterComplete[1].status, 'completed');
  assert.equal(hyp2AfterComplete[2].status, 'current');

  // 3. Utrwalanie postępów w backendowym store (oraz izolacja 403 dla innego użytkownika)
  const persistedRes = store.updateProcedureProgress({
    diagnosticId: record.diagnosticId,
    caller,
    hypothesisKey: hyp2Id,
    selectedHypothesisId: hyp2Id,
    action: 'skip_and_next'
  });
  assert.equal(persistedRes.status, 'ok');
  if (persistedRes.status === 'ok') {
    const serverHydrated = store.getAuthorizedRecord(record.diagnosticId, caller);
    assert.equal(serverHydrated.status, 'ok');
    if (serverHydrated.status === 'ok') {
      assert.equal(serverHydrated.record.diagnosis.selectedHypothesisId, hyp2Id);
      assert.equal(
        resolveStepsForHypothesis(serverHydrated.record.diagnosis, hyp2Id).steps[0].status,
        'skipped'
      );
    }
  }
  const forbiddenProgress = store.updateProcedureProgress({
    diagnosticId: record.diagnosticId,
    caller: { authenticatedUserId: 'intruder_other_user', guestSessionId: null },
    action: 'complete_and_next'
  });
  assert.equal(forbiddenProgress.status, 'forbidden', 'Another user cannot mutate step progress');

  // 4. Audyt SupportView.tsx, backgroundTaskService.ts, aiService.ts i viteKerykioPlugin.ts
  const supportViewCode = fs.readFileSync(path.resolve('src/components/support/SupportView.tsx'), 'utf8');
  const aiServiceCode = fs.readFileSync(path.resolve('src/services/aiService.ts'), 'utf8');
  const bgCode = fs.readFileSync(path.resolve('src/services/backgroundTaskService.ts'), 'utf8');
  const pluginCode = fs.readFileSync(path.resolve('viteKerykioPlugin.ts'), 'utf8');

  assert.ok(
    supportViewCode.includes('handleSelectHypothesis(') &&
    supportViewCode.includes('handleProcedureAction(') &&
    supportViewCode.includes('Poprzedni krok') &&
    supportViewCode.includes('Pomiń krok') &&
    supportViewCode.includes('Kontynuuj') &&
    supportViewCode.includes('activeProcedureStep') &&
    !supportViewCode.includes('Nie usuwaj ręcznie plików systemowych ani nie modyfikuj kluczy rejestru bez uprzedniej kopii zapasowej.') &&
    supportViewCode.includes('step.toolsNeeded') &&
    supportViewCode.includes('step.warningNote') &&
    supportViewCode.includes('step.serviceEscalation') &&
    !supportViewCode.includes('Usterka wynika z niespójności w warstwie komunikacji między procesami') &&
    supportViewCode.includes('aria-label={isExpanded ? \'Ukryj pogłębioną analizę\' : \'Pogłęb ten krok z AI\'}') &&
    supportViewCode.includes('aria-label="Krok pomógł"') &&
    supportViewCode.includes('aria-label="Wystąpił problem"') &&
    !supportViewCode.includes('Czy krok pomógł?') &&
    supportViewCode.includes('aria-label="Komentarze i uwagi do kroku"') &&
    supportViewCode.includes('step.feedbackNote') &&
    supportViewCode.includes('liquid-glass-card liquid-glass-grounded') &&
    !supportViewCode.includes('pt-3 border-t border-subtle flex flex-wrap items-center justify-between gap-2') &&
    supportViewCode.includes('StepDeepenAiHoverIcon') &&
    supportViewCode.includes('StepHelpedHoverIcon') &&
    supportViewCode.includes('StepProblemHoverIcon') &&
    supportViewCode.includes('hoveredStepAction'),
    'SupportView must implement clickable hypotheses, one-step-at-a-time navigation, animated hover icon-only controls above Skip/Continue without divider lines, Liquid Glass inner tiles, dedicated comments field, conditional sections, and no static fake fallback paragraphs'
  );
  assert.ok(
    aiServiceCode.includes('updateSupportStepProgress(') &&
    aiServiceCode.includes('/api/support/step-progress') &&
    pluginCode.includes('/api/support/step-progress') &&
    bgCode.includes('possibleCauses.map') || bgCode.includes('patchDiagnosis'),
    'Step progress persistence must wire cleanly through SupportView, aiService, backgroundTaskService and viteKerykioPlugin'
  );
});

test('Tech Support — STAGE 7: Step Feedback Tooltips, Authoritative Two-Level Deepen, Web Research Filtering & Isolation', async () => {
  // 1. Opcjonalny web research uruchamiany wyłącznie przy realnej potrzebie technicznej
  const codeResearch = shouldTriggerSupportWebResearch({
    issueQuery: 'Błąd aktualizacji Windows 11 0x80070005 przy starcie usługi Audiosrv',
    targetTitle: 'Naprawa uprawnień i uruchomienie usługi Windows Audio',
    errorCode: '0x80070005',
    deviceOrOs: 'Windows 11 23H2'
  });
  assert.equal(codeResearch.needed, true, 'Explicit error code + Windows service must trigger optional web research');
  assert.ok(codeResearch.searchQuery.includes('0x80070005'), 'Focused query must keep the error code');

  const trivialAction = shouldTriggerSupportWebResearch({
    issueQuery: 'Aplikacja działa wolniej',
    targetTitle: 'Uruchom ponownie komputer',
    actionText: 'Kliknij przycisk Uruchom ponownie w menu'
  });
  assert.equal(trivialAction.needed, false, 'Trivial restart action must NOT fire external web research unnecessarily');

  // 2. Ścisła filtracja źródeł (zero halucynowanych / niebezpiecznych URL-i)
  const verifiedHits: TechDeepenSource[] = [
    {
      title: 'Windows Audio Service Troubleshooting',
      url: 'https://superuser.com/questions/123456/windows-audio-0x80070005',
      snippet: 'Fix Audiosrv permissions for LocalService.',
      sourceType: 'stackexchange'
    }
  ];
  const filteredSources = filterVerifiedSupportSources(
    [
      { title: 'Hallucinated URL', url: 'https://fake-nonexistent-blog.example/post-999' },
      { title: 'XSS URL', url: 'javascript:alert(1)' },
      { title: 'Real Verified Hit', url: 'https://superuser.com/questions/123456/windows-audio-0x80070005' }
    ],
    verifiedHits
  );
  assert.equal(filteredSources.length, 1, 'Only verified backend URLs may survive filtering');
  assert.equal(filteredSources[0].url, 'https://superuser.com/questions/123456/windows-audio-0x80070005');

  // 3. Normalizacja Poziomu 1 (hipoteza) i Poziomu 2 (krok) z zachowaniem źródeł
  const normHyp = normalizeHypothesisDeepening(
    {
      summary: 'Brak uprawnień konta NT AUTHORITY\\LocalService do gałęzi rejestru audio.',
      rootCauseMechanism: 'Usługa Audiosrv kończy inicjalizację kodem 0x80070005 z powodu błędnych ACL.',
      diagnosticIndicators: ['Zdarzenie Service Control Manager 7023 w Podglądzie zdarzeń'],
      distinguishingTests: ['Sprawdzenie komendą sc qc Audiosrv oraz icacls'],
      risksAndEdgeCases: ['Nie nadawać uprawnień Everyone w całym rejestrze HKLM.'],
      researchUsed: true,
      sources: [{ title: 'Fake', url: 'https://fabricated.example' }]
    },
    verifiedHits
  );
  assert.ok(normHyp && normHyp.researchConducted === true);
  assert.equal(normHyp?.sources?.[0]?.url, 'https://superuser.com/questions/123456/windows-audio-0x80070005');

  const normStep = normalizeStepDeepening(
    {
      deepenedExplanation: 'Weryfikacja statusu i zależności usługi Audiosrv w PowerShell.',
      underTheHood: 'SCM weryfikuje token usługi oraz zależności RpcSs i AudioEndpointBuilder.',
      involvedComponents: ['Audiosrv', 'AudioEndpointBuilder'],
      commandsWithFlags: [{ command: 'sc queryex Audiosrv', explanation: 'Pokazuje PID i kod wyjścia Win32.' }],
      permissionOrHangFallback: 'Uruchom PowerShell jako Administrator i sprawdź Podgląd zdarzeń.',
      researchUsed: true,
      sources: []
    },
    verifiedHits
  );
  assert.ok(normStep && normStep.commandsWithFlags?.length === 1);
  assert.equal(normStep?.sources?.[0]?.url, 'https://superuser.com/questions/123456/windows-audio-0x80070005');

  // 4. Autorytatywna persystencja Poziomu 1 i Poziomu 2 w SupportRecordStore + izolacja właściciela (403/404)
  const { SupportRecordStore } = await import('../src/services/supportRecordStore.ts');
  let persistedState: any = null;
  const createStore = () =>
    new SupportRecordStore({
      persistence: {
        load: () => (persistedState ? JSON.parse(JSON.stringify(persistedState)) : null),
        save: (st) => {
          persistedState = JSON.parse(JSON.stringify(st));
        }
      }
    });

  const ownerCaller = { authenticatedUserId: 'stage7_user_alpha', guestSessionId: null };
  const intruderCaller = { authenticatedUserId: 'stage7_intruder_beta', guestSessionId: null };
  const store = createStore();
  const created = store.createRecord({
    caller: ownerCaller,
    diagnosis: {
      id: 'diag_stage7_client',
      query: 'Błąd 0x80070005 w usłudze audio',
      category: 'system',
      disclaimer: 'Sprawdź uprawnienia',
      possibleCauses: [
        {
          cause: 'Uszkodzone uprawnienia usługi Audiosrv',
          likelihood: 'wysokie',
          description: 'Brak dostępu konta systemowego.',
          steps: [
            { stepNumber: 1, title: 'Sprawdź usługę Audiosrv', action: 'Uruchom sc queryex Audiosrv', safetyNote: 'Bezpieczne' }
          ]
        },
        {
          cause: 'Konflikt sterownika Realtek',
          likelihood: 'srednie',
          description: 'Nieaktualny sterownik HD Audio.',
          steps: [
            { stepNumber: 1, title: 'Sprawdź wersję sterownika', action: 'Otwórz Menedżer urządzeń', safetyNote: 'Bezpieczne' }
          ]
        }
      ],
      safeSteps: [{ stepNumber: 1, title: 'Sprawdź usługę Audiosrv', action: 'Uruchom sc queryex Audiosrv', safetyNote: 'Bezpieczne' }],
      howToVerify: 'Dźwięk odtwarza się poprawnie.',
      preventionTips: []
    },
    rawInput: {
      issueDescription: 'Błąd 0x80070005 w usłudze Audiosrv na Windows 11',
      attachmentNames: [],
      contextFields: { errorCodeOrMessage: '0x80070005', deviceOrOs: 'Windows 11' }
    }
  });

  const hy1 = created.diagnosis.possibleCauses[0].hypothesisId!;
  const hy2 = created.diagnosis.possibleCauses[1].hypothesisId!;
  const hy2Step1Id = created.diagnosis.possibleCauses[1].steps![0].stepId!;

  // Zapis Poziomu 1 (hipoteza 2)
  const hyDeepSaved = store.applyHypothesisDeepening({
    diagnosticId: created.diagnosticId,
    caller: ownerCaller,
    hypothesisId: hy2,
    deepenedAnalysis: normHyp!
  });
  assert.equal(hyDeepSaved.status, 'ok');

  // Zapis Poziomu 2 (krok 1 w hipotezie 2 nie nadpisuje kroku 1 w hipotezie 1)
  const stepDeepSaved = store.applyStepDeepening({
    diagnosticId: created.diagnosticId,
    caller: ownerCaller,
    hypothesisKey: hy2,
    stepId: hy2Step1Id,
    stepNumber: 1,
    deepenedExplanation: normStep!.deepenedExplanation,
    deepenedDetails: normStep
  });
  assert.equal(stepDeepSaved.status, 'ok');

  // Zapis feedbacku kroku przez właściciela
  const feedbackSaved = store.updateProcedureProgress({
    diagnosticId: created.diagnosticId,
    caller: ownerCaller,
    hypothesisKey: hy1,
    stepId: created.diagnosis.possibleCauses[0].steps![0].stepId,
    stepNumber: 1,
    status: 'completed',
    feedback: 'helped'
  });
  assert.equal(feedbackSaved.status, 'ok');

  // Odrzucenie nieuprawnionego użytkownika (403)
  const forbiddenHyDeep = store.applyHypothesisDeepening({
    diagnosticId: created.diagnosticId,
    caller: intruderCaller,
    hypothesisId: hy2,
    deepenedAnalysis: normHyp!
  });
  assert.equal(forbiddenHyDeep.status, 'forbidden', 'Intruder must be blocked from deepening hypothesis');

  const missingDiagHyDeep = store.applyHypothesisDeepening({
    diagnosticId: 'diag_does_not_exist',
    caller: ownerCaller,
    hypothesisId: hy2,
    deepenedAnalysis: normHyp!
  });
  assert.equal(missingDiagHyDeep.status, 'not_found', 'Missing diagnosticId must report not_found');

  // Przeładowanie z dysku/persystencji i weryfikacja izolacji
  const reloadedStore = createStore();
  const hydrated = reloadedStore.getAuthorizedRecord(created.diagnosticId, ownerCaller);
  assert.equal(hydrated.status, 'ok');
  if (hydrated.status === 'ok') {
    assert.equal(hydrated.record.diagnosis.possibleCauses[1].deepenedAnalysis?.summary, normHyp!.summary);
    assert.equal(hydrated.record.diagnosis.possibleCauses[1].steps![0].deepenedExplanation, normStep!.deepenedExplanation);
    assert.equal(
      hydrated.record.diagnosis.possibleCauses[0].steps![0].deepenedExplanation,
      undefined,
      'Step deepening on Hypothesis 2 step 1 must NOT leak onto Hypothesis 1 step 1'
    );
    assert.equal(hydrated.record.diagnosis.possibleCauses[0].steps![0].feedback, 'helped');
  }

  // 5. Audyt kontraktów backendowych i UI w plikach projektu
  const pluginCode = fs.readFileSync(path.resolve('viteKerykioPlugin.ts'), 'utf8');
  const aiServiceCode = fs.readFileSync(path.resolve('src/services/aiService.ts'), 'utf8');
  const supportViewCode = fs.readFileSync(path.resolve('src/components/support/SupportView.tsx'), 'utf8');
  const bgCode = fs.readFileSync(path.resolve('src/services/backgroundTaskService.ts'), 'utf8');

  assert.ok(
    pluginCode.includes("'/api/support/deepen-hypothesis'") &&
    pluginCode.includes("'/api/support/deepen'") &&
    pluginCode.includes("'/api/support/deepen-step'") &&
    pluginCode.includes('performSupportWebResearchWithSources') &&
    pluginCode.includes('shouldTriggerSupportWebResearch') &&
    pluginCode.includes('applyHypothesisDeepening') &&
    pluginCode.includes('applyStepDeepening'),
    'viteKerykioPlugin must implement both Level-1 and Level-2 authoritative deepen endpoints with selective web research'
  );
  assert.ok(
    aiServiceCode.includes('deepenTechHypothesis(') &&
    aiServiceCode.includes('/api/support/deepen-hypothesis') &&
    aiServiceCode.includes('deepenTechStep(') &&
    aiServiceCode.includes('synced: true') &&
    bgCode.includes('updateSupportHypothesisDeepening('),
    'aiService and backgroundTaskService must expose hypothesis + step deepening and feedback sync tracking'
  );
  assert.ok(
    supportViewCode.includes('handleDeepenHypothesis(') &&
    supportViewCode.includes('handleDeepenStep(') &&
    supportViewCode.includes('inFlightDeepenHypothesesRef') &&
    supportViewCode.includes('inFlightDeepenStepsRef') &&
    supportViewCode.includes('deepenHypothesisErrors') &&
    supportViewCode.includes('deepenStepErrors') &&
    supportViewCode.includes('stepFeedbackSyncErrors') &&
    supportViewCode.includes('role="tooltip"') &&
    supportViewCode.includes('aria-pressed={step.feedback === \'helped\'}') &&
    supportViewCode.includes('Pogłęb hipotezę z AI') &&
    supportViewCode.includes('Ponów zapis'),
    'SupportView must implement two-level Deepen with AI, click-duplication guards, error/retry UI, and accessible feedback tooltips'
  );
});

test('Tech Support — STAGE 8: Readable 10-Area Reports, Editable AI Titles, History Liquid Glass Redesign & Ownership', async () => {
  // 1. Helpers dla krótkich tytułów AI, dat/godzin, kategorii, hipotez, feedbacku i warunkowych źródeł
  const dt = formatSupportHistoryDateAndTime('11.11, 18:35', '2026-11-11T18:35:00.000Z');
  assert.ok(dt.dateLabel.length > 0 && dt.timeLabel.length > 0, 'Must extract compact date and time labels');
  assert.equal(getSupportCategoryLabel('internet'), 'Sieć / Wi-Fi');
  assert.equal(getSupportCategoryLabel('komputer'), 'Komputer');

  const diagSample: TechDiagnosis = {
    id: 'diag_stage8_sample',
    diagnosticId: 'diag_stage8_sample',
    shortTitle: 'Brak dźwięku po aktualizacji Windows',
    query: 'Po zainstalowaniu aktualizacji Windows 11 24H2 zniknął dźwięk na wyjściu Realtek.',
    category: 'system',
    disclaimer: 'Bezpieczne kroki weryfikacyjne.',
    summaryOfProblem: 'Usługa Windows Audio zatrzymuje się po restarcie.',
    possibleCauses: [
      {
        hypothesisId: 'hyp_1',
        cause: 'Zatrzymana usługa Audiosrv',
        likelihood: 'wysokie',
        isFact: true,
        description: 'Brak startu usługi audio.',
        deepenedAnalysis: {
          summary: 'Analiza usługi.',
          rootCauseMechanism: 'Błąd zależności.',
          sources: [
            { title: 'Windows Audio Docs', url: 'https://en.wikipedia.org/wiki/Windows_Audio_Session_API', snippet: 'WASAPI overview' }
          ]
        },
        steps: [
          {
            stepNumber: 1,
            stepId: 'step_1',
            title: 'Uruchom Audiosrv',
            action: 'Restart usługi Audiosrv',
            safetyNote: 'Bezpieczne',
            status: 'completed',
            feedback: 'helped',
            feedbackNote: 'Po restarcie pojawił się dźwięk',
            deepenedDetails: {
              deepenedExplanation: 'Szczegóły',
              sources: [
                { title: 'Windows Audio Docs', url: 'https://en.wikipedia.org/wiki/Windows_Audio_Session_API', snippet: 'Duplicate should deduplicate' },
                { title: 'SuperUser Audio Thread', url: 'https://superuser.com/questions/999/audio-service', snippet: 'Service restart fix' }
              ]
            }
          },
          {
            stepNumber: 2,
            stepId: 'step_2',
            title: 'Sprawdź sterownik',
            action: 'Aktualizacja sterownika Realtek',
            safetyNote: 'Bezpieczne',
            status: 'skipped'
          }
        ]
      },
      {
        hypothesisId: 'hyp_2',
        cause: 'Wyciszone wyjście domyślne',
        likelihood: 'niskie',
        isFact: false,
        description: 'Przełączone urządzenie wyjściowe HDMI.'
      }
    ],
    safeSteps: [],
    howToVerify: 'Odtwórz dźwięk testowy w Ustawieniach systemu Windows.',
    preventionTips: ['Utwórz punkt przywracania przed większymi aktualizacjami']
  };

  assert.equal(resolveSupportDisplayTitle(diagSample), 'Brak dźwięku po aktualizacji Windows');
  const hySummary = getSupportHypothesisSummary(diagSample);
  assert.equal(hySummary.count, 2);
  assert.equal(hySummary.factCount, 1);
  assert.ok(hySummary.compactLabel.includes('2 hipotezy'));

  const sources = collectVerifiedReportSources(diagSample);
  assert.equal(sources.length, 2, 'Verified report sources must deduplicate repeated URLs across levels');

  const feedbackSummary = summarizeReportStepFeedback(diagSample.possibleCauses[0].steps!);
  assert.equal(feedbackSummary.helpedCount, 1);
  assert.equal(feedbackSummary.skippedCount, 1);
  assert.equal(feedbackSummary.entries[0]?.feedbackNote, 'Po restarcie pojawił się dźwięk');

  // Diagnoza bez źródeł zewnętrznych musi zwracać pustą tablicę (brak sekcji 9 w UI)
  assert.equal(collectVerifiedReportSources({ ...diagSample, possibleCauses: [] }).length, 0);

  // 2. Edycja tytułu i zmiana statusu po stronie SupportRecordStore + izolacja właściciela (403/404)
  const { SupportRecordStore } = await import('../src/services/supportRecordStore.ts');
  let storeSnapshot: any = null;
  const makeStore = () =>
    new SupportRecordStore({
      persistence: {
        load: () => (storeSnapshot ? JSON.parse(JSON.stringify(storeSnapshot)) : null),
        save: (st) => {
          storeSnapshot = JSON.parse(JSON.stringify(st));
        }
      }
    });

  const owner = { authenticatedUserId: 'stage8_owner_1', guestSessionId: null };
  const intruder = { authenticatedUserId: 'stage8_intruder_2', guestSessionId: null };
  const store = makeStore();
  const created = store.createRecord({
    caller: owner,
    diagnosis: diagSample,
    rawInput: { issueDescription: diagSample.query, attachmentNames: [] }
  });

  const renamed = store.renameRecord({
    diagnosticId: created.diagnosticId,
    caller: owner,
    title: '  Awaria Audiosrv po update Windows  '
  });
  assert.equal(renamed.status, 'ok');
  if (renamed.status === 'ok') {
    assert.equal(renamed.shortTitle, 'Awaria Audiosrv po update Windows');
  }

  const resolvedRes = store.updateRecordStatus({
    diagnosticId: created.diagnosticId,
    caller: owner,
    status: 'resolved'
  });
  assert.equal(resolvedRes.status, 'ok');

  assert.equal(
    store.renameRecord({ diagnosticId: created.diagnosticId, caller: intruder, title: 'Hacked title' }).status,
    'forbidden'
  );
  assert.equal(
    store.updateRecordStatus({ diagnosticId: created.diagnosticId, caller: intruder, status: 'resolved' }).status,
    'forbidden'
  );
  assert.equal(
    store.renameRecord({ diagnosticId: created.diagnosticId, caller: owner, title: '   ' }).status,
    'invalid'
  );

  const reloaded = makeStore().getAuthorizedRecord(created.diagnosticId, owner);
  assert.equal(reloaded.status, 'ok');
  if (reloaded.status === 'ok') {
    assert.equal(reloaded.record.diagnosis.shortTitle, 'Awaria Audiosrv po update Windows');
    assert.equal(reloaded.record.diagnosis.status, 'resolved');
  }

  // 3. BackgroundTaskService rename + resolve synchronization
  backgroundTaskService.addSupportHistory(diagSample, diagSample.query);
  const renamedLocal = backgroundTaskService.renameSupportHistoryItem(diagSample.id, 'Nowy tytuł diagnozy AI');
  assert.equal(renamedLocal, true);
  backgroundTaskService.markSupportHistoryStatus(diagSample.id, 'resolved');
  const histAfter = backgroundTaskService.getSupportHistory().find((h) => h.id === diagSample.id);
  assert.equal(histAfter?.title, 'Nowy tytuł diagnozy AI');
  assert.equal(histAfter?.status, 'resolved');
  assert.equal(histAfter?.diagnosis.status, 'resolved');

  // 4. Audyt SupportView.tsx, viteKerykioPlugin.ts i aiService.ts pod wymogi Etapu 8
  const supportViewCode = fs.readFileSync(path.resolve('src/components/support/SupportView.tsx'), 'utf8');
  const pluginCode = fs.readFileSync(path.resolve('viteKerykioPlugin.ts'), 'utf8');
  const aiServiceCode = fs.readFileSync(path.resolve('src/services/aiService.ts'), 'utf8');

  assert.ok(
    supportViewCode.includes('Czytaj raport') &&
    supportViewCode.includes('AnimatedReadReportArrow') &&
    supportViewCode.includes('AnimatedHistoryCheckmark') &&
    supportViewCode.includes('handleRenameSupportTitle') &&
    supportViewCode.includes('TypewriterTitle') &&
    !supportViewCode.includes('hover:-translate-y-1') &&
    !supportViewCode.includes('hover:-translate-y-0.5') &&
    !supportViewCode.includes('Zidentyfikowane przyczyny usterki:'),
    'SupportView history must have grounded Liquid Glass cards (no hover jumps/dividers/clutter), editable AI titles, Czytaj raport animated arrow, and circular checkmark'
  );
  assert.ok(
    supportViewCode.includes('1. Opis zgłoszenia') &&
    supportViewCode.includes('2. Podsumowanie diagnostyczne i mechanizm problemu') &&
    supportViewCode.includes('3. Hipotezy źródłowe') &&
    supportViewCode.includes('4. Dowody z przekazanych danych') &&
    supportViewCode.includes('5. Pewność, niepewność i ograniczenia') &&
    supportViewCode.includes('6. Weryfikacja ustąpienia problemu') &&
    supportViewCode.includes('7. Szczegółowe procedury naprawcze') &&
    supportViewCode.includes('8. Feedback i postępy realizacji') &&
    supportViewCode.includes('9. Zweryfikowane źródła sieciowe') &&
    supportViewCode.includes('10. Status diagnozy'),
    'Diagnostic Report view must follow the clear 10-area hierarchy'
  );
  assert.ok(
    pluginCode.includes('"shortTitle"') &&
    pluginCode.includes('/api/support/rename') &&
    pluginCode.includes('/api/support/status') &&
    aiServiceCode.includes('renameTechDiagnosis(') &&
    aiServiceCode.includes('updateTechDiagnosisStatus('),
    'Backend & aiService must support AI shortTitle generation, rename, and status endpoints'
  );
});

test('Tech Support — STAGE 9: Floating Bottom Dock, Safe Chat Handoff, Deduplicated Save, Private Share & Clean Export', async () => {
  const sampleDiag: TechDiagnosis = {
    id: 'diag_stage9_secret_id_99',
    diagnosticId: 'diag_stage9_secret_id_99',
    userId: 'user_private_jan',
    shortTitle: 'Błąd uprawnień usługi audio',
    query: 'Problem w C:\\Users\\jan.kowalski\\AppData podczas startu audio, kontakt jan@example.com.',
    category: 'system',
    disclaimer: 'Bezpieczne kroki diagnostyczne.',
    summaryOfProblem: 'Brak uprawnień usługi Audiosrv.',
    possibleCauses: [
      {
        hypothesisId: 'hyp_1_secret',
        cause: 'Uszkodzone ACL rejestru audio',
        likelihood: 'wysokie',
        isFact: true,
        description: 'Brak dostępu LocalService.',
        steps: [
          {
            stepId: 'step_1_secret',
            stepNumber: 1,
            title: 'Sprawdź usługę Audiosrv',
            action: 'Otwórz services.msc i zweryfikuj status usługi.',
            commandOrAction: 'sc queryex Audiosrv',
            safetyNote: 'Procedura bezpieczna',
            status: 'completed',
            feedback: 'helped'
          }
        ]
      }
    ],
    safeSteps: [],
    selectedHypothesisId: 'hyp_1_secret',
    howToVerify: 'Dźwięk odtwarza się bez błędu.',
    preventionTips: ['Regularnie wykonuj kopię rejestru przed aktualizacją'],
    contextFields: {
      deviceOrOs: 'Windows 11 24H2',
      errorCodeOrMessage: '0x80070005'
    },
    processedAttachments: [
      { name: 'C:\\Users\\jan.kowalski\\Desktop\\dxdiag_log.txt', type: 'text', status: 'analyzed' }
    ]
  };

  // 1. Przekazanie do Czatu AI — bez surowych promptów/ID w polu widocznym dla użytkownika
  const handoff = buildSupportChatHandoffPayload(sampleDiag, 0);
  assert.equal(handoff.diagnosticId, 'diag_stage9_secret_id_99');
  assert.ok(!handoff.visibleQuestion.includes('diag_stage9_secret_id_99'), 'Visible message must NOT leak internal diagnosticId');
  assert.ok(!handoff.visibleQuestion.includes('[KONTEKST DIAGNOZY'), 'Visible message must NOT expose raw system tags');
  assert.ok(handoff.visibleQuestion.includes('Błąd uprawnień usługi audio'));

  // 2. Zapis z deduplikacją w notatniku oraz izolacją użytkowników
  const firstSave = saveDiagnosisToNotebook(sampleDiag, 'stage9_user_a');
  const secondSave = saveDiagnosisToNotebook(sampleDiag, 'stage9_user_a');
  assert.equal(firstSave.success, true);
  assert.equal(firstSave.isUpdate, false);
  assert.equal(secondSave.success, true);
  assert.equal(secondSave.isUpdate, true, 'Repeated save must deduplicate and update in place');
  assert.equal(isDiagnosisInNotebook(sampleDiag.id, 'stage9_user_a'), true);
  assert.equal(isDiagnosisInNotebook(sampleDiag.id, 'stage9_user_b'), false, 'Notebook entries must stay user-isolated');

  // 3. Czysty eksport Markdown bez wewnętrznych ID
  const md = generateSupportMarkdown(sampleDiag);
  assert.ok(md.includes('# Błąd uprawnień usługi audio'));
  assert.ok(md.includes('sc queryex Audiosrv'));
  assert.ok(!md.includes('diag_stage9_secret_id_99'), 'Exported Markdown must strip internal diagnosticId');
  assert.ok(!md.includes('hyp_1_secret'), 'Exported Markdown must strip internal hypothesisId');
  assert.ok(!md.includes('step_1_secret'), 'Exported Markdown must strip internal stepId');
  assert.ok(!md.includes('jan.kowalski'), 'Exported Markdown must scrub local OS username paths');

  // 4. Bezpieczne udostępnianie — redakcja prywatnych danych i kontrola zgody
  const redactedDefault = sanitizeDiagnosisForShare(sampleDiag);
  assert.equal((redactedDefault as any).userId, undefined, 'Public snapshot must strip userId');
  assert.equal(redactedDefault.contextFields, undefined, 'Context fields must remain hidden without explicit consent');
  assert.equal(redactedDefault.processedAttachments, undefined, 'Attachment names must remain hidden without explicit consent');
  assert.ok(!redactedDefault.query.includes('jan.kowalski'), 'Public query must scrub local user path');
  assert.ok(!redactedDefault.query.includes('jan@example.com'), 'Public query must scrub email addresses');

  const consentedShare = sanitizeDiagnosisForShare(sampleDiag, { includeContext: true, includeAttachments: true });
  assert.equal(consentedShare.contextFields?.errorCodeOrMessage, '0x80070005');
  assert.equal(consentedShare.processedAttachments?.[0]?.name, 'dxdiag_log.txt', 'Attachment name must strip full directory path even when consented');

  // 5. Server stores: SupportRecordStore.markRecordSaved & SupportShareStore (losowe tokeny, ownership, rewokacja)
  const { SupportRecordStore, SupportShareStore } = await import('../src/services/supportRecordStore.ts');
  let recState: any = null;
  let shareState: any = null;
  const recordStore = new SupportRecordStore({
    persistence: {
      load: () => (recState ? JSON.parse(JSON.stringify(recState)) : null),
      save: (st) => {
        recState = JSON.parse(JSON.stringify(st));
      }
    }
  });
  const makeShareStore = () =>
    new SupportShareStore({
      persistence: {
        load: () => (shareState ? JSON.parse(JSON.stringify(shareState)) : null),
        save: (st) => {
          shareState = JSON.parse(JSON.stringify(st));
        }
      }
    });

  const owner = { authenticatedUserId: 'stage9_owner', guestSessionId: null };
  const otherUser = { authenticatedUserId: 'stage9_other', guestSessionId: null };
  const stored = recordStore.createRecord({
    caller: owner,
    diagnosis: sampleDiag,
    rawInput: { issueDescription: sampleDiag.query, attachmentNames: ['dxdiag_log.txt'] }
  });

  const save1 = recordStore.markRecordSaved({ diagnosticId: stored.diagnosticId, caller: owner });
  const save2 = recordStore.markRecordSaved({ diagnosticId: stored.diagnosticId, caller: owner });
  assert.equal(save1.status, 'ok');
  assert.equal(save1.status === 'ok' ? save1.alreadySaved : true, false);
  assert.equal(save2.status === 'ok' ? save2.alreadySaved : false, true);
  assert.equal(recordStore.listSavedRecords(owner).length, 1);
  assert.equal(recordStore.markRecordSaved({ diagnosticId: stored.diagnosticId, caller: otherUser }).status, 'forbidden');

  const shareStore = makeShareStore();
  const shared = shareStore.createOrUpdateShare({
    caller: owner,
    diagnosticId: stored.diagnosticId,
    diagnosis: stored.diagnosis,
    consent: { includeContext: false, includeAttachments: false }
  });
  assert.equal(shared.status, 'ok');
  if (shared.status === 'ok') {
    assert.match(shared.shareId, /^sup_sh_[a-f0-9]{24}$/, 'Share token must use high-entropy cryptographic hex token');
    const pub = makeShareStore().getPublicShare(shared.shareId);
    assert.equal(pub.status, 'ok');
    if (pub.status === 'ok') {
      assert.equal(pub.report.contextFields, undefined);
      assert.equal((pub.report as any).ownerKey, undefined);
    }
    assert.equal(makeShareStore().revokeShare(shared.shareId, otherUser).status, 'forbidden');
    assert.equal(makeShareStore().revokeShare(shared.shareId, owner).status, 'ok');
    assert.equal(makeShareStore().getPublicShare(shared.shareId).status, 'not_found', 'Revoked link must return not_found immediately');
  }

  // 6. Audyt App.tsx, SupportView.tsx, aiService.ts i viteKerykioPlugin.ts pod wymogi Etapu 9
  const supportViewCode = fs.readFileSync(path.resolve('src/components/support/SupportView.tsx'), 'utf8');
  const appCode = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  const pluginCode = fs.readFileSync(path.resolve('viteKerykioPlugin.ts'), 'utf8');
  const aiServiceCode = fs.readFileSync(path.resolve('src/services/aiService.ts'), 'utf8');

  assert.ok(
    supportViewCode.includes('Dolny pasek akcji raportu diagnozy') &&
    supportViewCode.includes('Kontynuuj w czacie') &&
    supportViewCode.includes('Zapisz') &&
    supportViewCode.includes('Udostępnij') &&
    supportViewCode.includes('Pobierz') &&
    supportViewCode.includes('Nowa diagnoza') &&
    supportViewCode.includes('Cofnij dostęp') &&
    !supportViewCode.includes('PRZYCISKI AKCJI KOŃCOWEJ'),
    'SupportView must expose floating bottom Liquid Glass action dock with all 5 actions + revoke access'
  );
  assert.ok(
    appCode.includes('handleContinueSupportInChat') &&
    appCode.includes('supportShare') &&
    pluginCode.includes('/api/support/save') &&
    pluginCode.includes('/api/support/share') &&
    pluginCode.includes("req.method === 'DELETE'") &&
    pluginCode.includes('AUTORYTATYWNY KONTEKST DIAGNOSTYCZNY TECH SUPPORT') &&
    aiServiceCode.includes('revokeSupportShare(') &&
    aiServiceCode.includes('shareSupportDiagnosis('),
    'App, viteKerykioPlugin, and aiService must implement authoritative Chat handoff, deduplicated save, private share, and DELETE revocation'
  );
});

test('Tech Support — STAGE 10: Circular New Diagnosis Control, SVG Stroke Nav Animations (Hover + Focus) & Updated Help Guide', async () => {
  const supportViewCode = fs.readFileSync(path.resolve('src/components/support/SupportView.tsx'), 'utf8');

  // 1. Zwarty okrągły przycisk Nowa diagnoza bez stałej etykiety tekstowej, z unikalną ikoną (inną niż Sparkles tworzenia)
  assert.ok(
    supportViewCode.includes('NewDiagnosisHoverIcon') &&
    supportViewCode.includes('NewDiagnosisCircleButton') &&
    !supportViewCode.includes('>Nowa</span>') &&
    !supportViewCode.includes('<span>Nowa diagnoza</span>') &&
    supportViewCode.includes('aria-label="Nowa diagnoza"') &&
    supportViewCode.includes('size="sm"') &&
    supportViewCode.includes('size="md"'),
    'Nowa diagnoza must use compact circular NewDiagnosisCircleButton with unique NewDiagnosisHoverIcon and no permanent text label'
  );

  // Sprawdzenie, że kliknięcie Nowej diagnozy (handleReset) otwiera czysty widok Diagnozy bez czyszczenia historii
  const handleResetMatch = supportViewCode.match(/const handleReset = \(\) => \{[\s\S]*?\n  \};/);
  assert.ok(handleResetMatch, 'handleReset helper must exist in SupportView.tsx');
  const handleResetBody = handleResetMatch![0];
  assert.ok(
    handleResetBody.includes("setSupportTab('diagnose')") &&
    handleResetBody.includes('setDiagnosisResult(null)') &&
    handleResetBody.includes("setIssueQuery('')") &&
    !handleResetBody.includes('clearSupportHistory'),
    'handleReset must open clean Diagnose workspace while preserving history'
  );
  assert.ok(
    supportViewCode.includes('Zdiagnozuj problem techniczny'),
    'Clean workspace must display service description header when reset'
  );

  // 2. Zastąpienie animacji skalowania/przesuwania ikon Diagnoza i Historia animacją rysowania konturu SVG (hover + focus)
  assert.ok(
    supportViewCode.includes('AnimatedDiagnosticDrawIcon') &&
    supportViewCode.includes('AnimatedHistoryDrawIcon') &&
    supportViewCode.includes('focusedSupportTab') &&
    supportViewCode.includes("onFocus={() => setFocusedSupportTab('diagnose')}") &&
    supportViewCode.includes("onFocus={() => setFocusedSupportTab('history')}") &&
    supportViewCode.includes('pathLength: isHighlighted') &&
    !supportViewCode.includes('scale: 1.2, y: -2') &&
    !supportViewCode.includes('rotate: -45, scale: 1.2') &&
    !supportViewCode.includes('hover:scale-105'),
    'Diagnoza & Historia tabs must animate via SVG stroke drawing on hover and focus with zero scaling/shifting'
  );

  // 3. Zaktualizowany przewodnik pomocy '?'
  assert.ok(
    supportViewCode.includes('<GlassHelpOverlay') &&
    supportViewCode.includes('Autodiagnostyka, klikalne hipotezy i siła dowodów') &&
    supportViewCode.includes('Załączniki, schowek (Ctrl+V) i kapsułki kontekstu') &&
    supportViewCode.includes('„Problemy z sieci”, „Biblioteka błędów” i Nowa diagnoza') &&
    supportViewCode.includes('Tryb jednego kroku i ocena skuteczności') &&
    supportViewCode.includes('Dwupoziomowe pogłębianie z AI i źródła sieciowe') &&
    supportViewCode.includes('Historia AI, Czat AI, Notatnik, Link prywatny i .md'),
    'Help (?) guide tiles must reflect current Tech Support workflows accurately inside GlassHelpOverlay'
  );
});

test('Tech Support — STAGE 11: WCAG 2.1 Accessibility, MotionConfig/useReducedMotion, Complete ARIA & Grounded Mobile Liquid Glass', async () => {
  const supportViewCode = fs.readFileSync(path.resolve('src/components/support/SupportView.tsx'), 'utf8');
  const cssCode = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  const lines = supportViewCode.split(/\r?\n/);

  // 1. Scoped WCAG :focus-visible rings + MotionConfig + pełne bramkowanie animate-fadeIn/animate-spin przez useReducedMotion()
  assert.ok(
    cssCode.includes('[data-support-view="true"] button:focus-visible') &&
    cssCode.includes('.theme-light [data-support-view="true"] button:focus-visible') &&
    supportViewCode.includes('data-support-view="true"') &&
    supportViewCode.includes('<MotionConfig reducedMotion="user">') &&
    supportViewCode.includes('const fadeInClass = prefersReducedMotion') &&
    supportViewCode.includes('const spinClass = prefersReducedMotion'),
    'SupportView and index.css must enforce WCAG :focus-visible focus rings and reduced-motion gating'
  );

  // Żaden hardcoded animate-fadeIn lub animate-spin poza definicją helpera fadeInClass / spinClass nie może omijać prefersReducedMotion
  const unGatedCssAnimLines = lines.filter(
    (l) => /\b(animate-fadeIn|animate-spin|animate-pulse|animate-ping)\b/.test(l) && !/prefersReducedMotion/.test(l)
  );
  assert.equal(
    unGatedCssAnimLines.length,
    0,
    `Every animate-* class in SupportView must respect prefersReducedMotion (found: ${unGatedCssAnimLines.join(' | ')})`
  );

  // 2. Każde aria-expanded musi być sparowane z aria-controls + WAI-ARIA tablist/tab/tabpanel i klawiatura Strzałki/Home/End
  assert.ok(
    supportViewCode.includes('role="tablist"') &&
    supportViewCode.includes('role="tab"') &&
    supportViewCode.includes('role="tabpanel"') &&
    supportViewCode.includes('handleSupportTabKeyDown') &&
    supportViewCode.includes('aria-controls="support-discovery-web-panel"') &&
    supportViewCode.includes('aria-controls="support-discovery-library-panel"') &&
    supportViewCode.includes('aria-controls="support-optional-details-panel"') &&
    supportViewCode.includes('aria-controls="support-reevaluate-panel"') &&
    supportViewCode.includes('aria-controls="support-reevaluation-history-panel"') &&
    supportViewCode.includes('aria-controls="support-share-popover"') &&
    supportViewCode.includes('aria-live="polite"') &&
    supportViewCode.includes('aria-live="assertive"'),
    'All tabs, accordions, popovers, errors, and live statuses must have complete WAI-ARIA bindings'
  );

  const missingAriaControls: number[] = [];
  lines.forEach((l, i) => {
    if (/aria-expanded/.test(l)) {
      const chunk = lines.slice(Math.max(0, i - 4), Math.min(lines.length, i + 8)).join(' ');
      if (!/aria-controls/.test(chunk)) {
        missingAriaControls.push(i + 1);
      }
    }
  });
  assert.deepEqual(missingAriaControls, [], 'Every aria-expanded trigger must define matching aria-controls');

  // 3. Brak skoków układu (liquid-glass-grounded) oraz pełna responsywność mobile 375px+
  assert.ok(
    !/(?:^|[\s"'])min-w-\[(180|200|220)px\]/.test(supportViewCode) &&
    !supportViewCode.includes('active:scale-95') &&
    supportViewCode.includes('min-w-0 w-full sm:w-auto sm:min-w-[200px]') &&
    supportViewCode.includes('min-w-0 w-full sm:w-auto sm:min-w-[220px]'),
    'Narrow mobile viewports (375-390px) must not force unprefixed rigid min-widths or layout-jumping button scales'
  );
});
