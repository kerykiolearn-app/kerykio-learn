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

import { authService } from '../src/services/authService.ts';
import { subjectService } from '../src/services/subjectService.ts';
import { backgroundTaskService } from '../src/services/backgroundTaskService.ts';
import { TECH_SUPPORT_PRESETS } from '../src/constants/techSupportPresets.ts';
import { tGender } from '../src/utils/grammarUtils.ts';
import type { UserProfile, TechDiagnosis } from '../src/types/index.ts';

// -----------------------------------------------------------------------------
// PRIORYTET 13: Floating Liquid Glass, Tokens & Reduced Motion
// -----------------------------------------------------------------------------
test('Etap 21 — Priorytet 13: Design System, Floating Liquid Glass & prefers-reduced-motion', () => {
  const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');

  // 1. Sprawdzenie tokenów Liquid Glass
  assert.ok(css.includes('--glass-blur: 24px'), 'Must define glass blur token');
  assert.ok(css.includes('--glass-saturate'), 'Must define glass saturation token');
  assert.ok(css.includes('--glass-surface-base'), 'Must define glass surface base token');
  assert.ok(css.includes('--apple-ease'), 'Must define Apple cubic bezier curve token');

  // 2. Obsługa redukcji ruchu (prefers-reduced-motion)
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'), 'Must declare prefers-reduced-motion media query');
  assert.ok(css.includes('animation-duration: 0.01ms !important'), 'Reduced motion must collapse animation durations');
  assert.ok(css.includes('transition-duration: 0.01ms !important'), 'Reduced motion must collapse transition durations');

  // 3. Klasy Liquid Glass i Amber Selected dla pytań
  assert.ok(css.includes('.smoked-liquid-glass') || css.includes('.liquid-glass'), 'Must define Liquid Glass classes');
  assert.ok(css.includes('option-glass-selected'), 'Must define option-glass-selected token for clear active state');
});

// -----------------------------------------------------------------------------
// PRIORYTET 14: Responsywność (360px - 1920px) i Bezpieczne Marginesy
// -----------------------------------------------------------------------------
test('Etap 21 — Priorytet 14: Responsive Layout Architecture & Dropdown Overflow Safeguards', () => {
  // Sprawdzenie, czy dropdowny pomocy we wszystkich 4 widokach posiadają zabezpieczenia przed wyjściem poza ekran
  const chatView = fs.readFileSync(path.resolve(process.cwd(), 'src/components/chat/ChatView.tsx'), 'utf8');
  const tutorView = fs.readFileSync(path.resolve(process.cwd(), 'src/components/tutor/TutorView.tsx'), 'utf8');
  const helpView = fs.readFileSync(path.resolve(process.cwd(), 'src/components/help/HelpView.tsx'), 'utf8');
  const supportView = fs.readFileSync(path.resolve(process.cwd(), 'src/components/support/SupportView.tsx'), 'utf8');

  assert.ok(chatView.includes('w-[calc(100vw-28px)]'), 'ChatView help dropdown must have responsive viewport width limit');
  assert.ok(tutorView.includes('w-[calc(100vw-28px)]'), 'TutorView help dropdown must have responsive viewport width limit');
  assert.ok(helpView.includes('max-w-[calc(100vw-2rem)]'), 'HelpView help dropdown must have responsive viewport width limit');
  assert.ok(supportView.includes('max-w-[calc(100vw-2rem)]'), 'SupportView help dropdown must have responsive viewport width limit');

  // Safe area insets w CSS
  const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
  assert.ok(css.includes('env(safe-area-inset-top'), 'Body must respect iOS/Android safe area top');
  assert.ok(css.includes('env(safe-area-inset-bottom'), 'Body must respect iOS/Android safe area bottom');
});

// -----------------------------------------------------------------------------
// PRIORYTET 15: Bezpieczeństwo i Izolacja Danych
// -----------------------------------------------------------------------------
test('Etap 21 — Priorytet 15: Multi-User Data Isolation & Tech Support Diagnosis Integrity', () => {
  // Symulacja izolacji per konto użytkownika
  const user1 = 'usr_student_alpha';
  const user2 = 'usr_student_beta';

  // 1. Zaloguj User 1
  (authService as any).currentAccount = { id: user1, name: 'Alpha', email: 'alpha@test.local', isGuest: false };

  const diag1: TechDiagnosis = {
    id: 'diag-user1-001',
    timestamp: new Date().toISOString(),
    query: 'Błąd EADDRINUSE na porcie 3000',
    category: 'programming',
    title: 'Port 3000 zajęty',
    summaryOfProblem: 'Inny proces Node.js nasłuchuje na porcie 3000',
    description: 'Aplikacja nie może się uruchomić.',
    possibleCauses: [
      {
        title: 'Aktywny proces Node.js',
        description: 'Nieubity poprzedni proces deweloperski',
        probability: 'high',
        isFact: true,
        confidencePercent: 95
      }
    ],
    detailedExplanation: 'Gniazdo TCP nie zostało zwolnione.',
    steps: [
      {
        stepNumber: 1,
        title: 'Zidentyfikuj proces',
        goal: 'Zlokalizuj PID procesu',
        location: 'Terminal PowerShell',
        action: 'Uruchom Get-Process lub netstat',
        commandOrAction: 'Get-Process -Id (Get-NetTCPConnection -LocalPort 3000).OwningProcess',
        expectedResult: 'Wyświetlenie nazwy procesu i PID',
        verificationTip: 'Sprawdź kolumnę Id',
        potentialProblems: 'Wymagane uprawnienia administratora',
        alternativeFix: 'Zmień port w vite.config.ts na 5174',
        safetyNote: 'Upewnij się, że nie zabijasz procesu systemowego',
        feedback: null
      }
    ],
    howToVerify: 'Uruchom ponownie npm run dev',
    preventionTips: ['Dodaj kill-port przed startem skryptu deweloperskiego'],
    risksAndLimitations: ['Zabicie procesu może utracić niezapisany stan']
  };

  backgroundTaskService.addSupportHistory(diag1, diag1.query);
  const user1History = backgroundTaskService.getSupportHistory();
  assert.strictEqual(user1History.length, 1, 'User 1 must have 1 diagnosis in history');
  assert.strictEqual(user1History[0].diagnosis.id, 'diag-user1-001');

  // 2. Przełącz na User 2
  (authService as any).currentAccount = { id: user2, name: 'Beta', email: 'beta@test.local', isGuest: false };
  const user2History = backgroundTaskService.getSupportHistory();
  assert.strictEqual(user2History.length, 0, 'User 2 must have 0 diagnoses — zero data leakage between accounts');

  // 3. Wróć do User 1 i usuń diagnozę
  (authService as any).currentAccount = { id: user1, name: 'Alpha', email: 'alpha@test.local', isGuest: false };
  backgroundTaskService.deleteSupportHistoryItem('diag-user1-001');
  assert.strictEqual(backgroundTaskService.getSupportHistory().length, 0, 'User 1 history must be empty after deletion');
});

// -----------------------------------------------------------------------------
// PRIORYTET 16 — SEKCJA A: Testy Menu i Nawigacji
// -----------------------------------------------------------------------------
test('Etap 21 — Priorytet 16A: Menu, Nawigacja i Rozdzielenie Stanu Historii', () => {
  const sidebar = fs.readFileSync(path.resolve(process.cwd(), 'src/components/layout/Sidebar.tsx'), 'utf8');

  // 1. Rozdzielenie stanu aktywnej zakładki: isChatActive = activeTab === 'chat' && !activeConversationId
  assert.ok(sidebar.includes("isChatActive = activeTab === 'chat' && !activeConversationId"), 'Must decouple Chat active state from history conversation selection');

  // 2. Natychmiastowe rozpoczęcie nowego czatu z poziomu Historii bez race conditions
  assert.ok(sidebar.includes('isStartingNewChatRef'), 'Must use isStartingNewChatRef to prevent race conditions when clicking new chat');

  // 3. Widoczny stan aktywny Ustawień z glowing icon
  assert.ok(sidebar.includes("case 'settings': return 'text-indigo-300 drop-shadow-[0_0_8px_rgba(129,140,248,0.5)]'"), 'Settings active state must have glowing drop-shadow');

  // 4. Profil w zwiniętym menu bez tła kapsułki
  assert.ok(sidebar.includes('w-10 h-10 rounded-full flex items-center justify-center'), 'Profile avatar in collapsed sidebar must use centered rounded-full slot');

  // 5. Centrowanie 40x40 ikon w zwiniętym menu
  assert.ok(sidebar.includes('w-10 h-10 flex items-center justify-center shrink-0'), 'All 8 menu slots must use uniform w-10 h-10 shrink-0 centered containers');
});

// -----------------------------------------------------------------------------
// PRIORYTET 16 — SEKCJA B: Testy Pomocy (? Dropdowns)
// -----------------------------------------------------------------------------
test('Etap 21 — Priorytet 16B: Zakotwiczone Pływające Listy Pomocy pod znakiem zapytania', () => {
  const chatView = fs.readFileSync(path.resolve(process.cwd(), 'src/components/chat/ChatView.tsx'), 'utf8');
  const tutorView = fs.readFileSync(path.resolve(process.cwd(), 'src/components/tutor/TutorView.tsx'), 'utf8');
  const helpView = fs.readFileSync(path.resolve(process.cwd(), 'src/components/help/HelpView.tsx'), 'utf8');
  const supportView = fs.readFileSync(path.resolve(process.cwd(), 'src/components/support/SupportView.tsx'), 'utf8');

  // Click-outside listener w każdym module
  assert.ok(chatView.includes('helpDropdownRef.current.contains(e.target as Node)'), 'ChatView must handle click-outside');
  assert.ok(tutorView.includes('tutorHelpDropdownRef.current.contains(e.target as Node)'), 'TutorView must handle click-outside');
  assert.ok(helpView.includes('helpDropdownRef.current.contains(e.target as Node)'), 'HelpView must handle click-outside');
  assert.ok(supportView.includes('helpDropdownRef.current.contains(e.target as Node)'), 'SupportView must handle click-outside');

  // Escape key listener w każdym module
  assert.ok(chatView.includes("e.key === 'Escape'"), 'ChatView must close on Escape');
  assert.ok(tutorView.includes("e.key === 'Escape'"), 'TutorView must close on Escape');
  assert.ok(helpView.includes("e.key === 'Escape'"), 'HelpView must close on Escape');
  assert.ok(supportView.includes("e.key === 'Escape'"), 'SupportView must close on Escape');

  // Merytoryka sekcji pomocy
  assert.ok(chatView.includes('KaTeX') || chatView.includes('LaTeX'), 'ChatView help must cover LaTeX KaTeX math formula rendering');
  assert.ok(tutorView.toLowerCase().includes('sokratyczn'), 'TutorView help must explain Socratic dialogue');
  assert.ok(tutorView.includes('Barge-in') || tutorView.includes('wchodzenie w słowo'), 'TutorView help must explain Voice Barge-in');
  assert.ok(helpView.includes('procedury') || helpView.includes('krok po kroku'), 'HelpView help must explain step-by-step procedures');
  assert.ok(supportView.includes('wykluczanie fałszywych tropów') || supportView.includes('Autodiagnostyka'), 'SupportView help must explain diagnostic verification');
});

// -----------------------------------------------------------------------------
// PRIORYTET 16 — SEKCJA C: Testy Planu Nauki
// -----------------------------------------------------------------------------
test('Etap 21 — Priorytet 16C: Przedmioty podstawy programowej, Autocomplete & Race Condition Guards', () => {
  // 1. Dostępność polskich przedmiotów z podstawy programowej
  const profileHighSchool: UserProfile = {
    id: 'user-lo-1',
    name: 'Kamil',
    educationLevel: 'szkoła ponadpodstawowa (liceum / technikum)',
    schoolGrade: 'Klasa 3 — Liceum / Technikum',
    interests: ['programowanie', 'historia']
  };

  const subjects = subjectService.getSubjectsForProfile(profileHighSchool);
  const subjectNames = subjects.map((s) => s.name);

  assert.ok(subjectNames.includes('Informatyka'), 'Must include Informatyka');
  assert.ok(subjectNames.includes('Biznes i zarządzanie'), 'Must include Biznes i zarządzanie');
  assert.ok(subjectNames.includes('Edukacja dla bezpieczeństwa (EDB)'), 'Must include EDB');
  assert.ok(subjectNames.includes('Historia i teraźniejszość (HiT)'), 'Must include HiT');

  // 2. Kaskadowe czyszczenie i ochrona przed race conditions
  const learningView = fs.readFileSync(path.resolve(process.cwd(), 'src/components/learning/LearningView.tsx'), 'utf8');
  assert.ok(learningView.includes('topicsReqSeqRef'), 'Must use topicsReqSeqRef to cancel stale async AI suggestions');
  assert.ok(learningView.includes('scopeReqSeqRef'), 'Must use scopeReqSeqRef to cancel stale scope suggestions');
  assert.ok(learningView.includes('handleDiagnosticSubjectChange'), 'Must implement cascading subject cleanup');
});

// -----------------------------------------------------------------------------
// PRIORYTET 16 — SEKCJA D: Testy Asystenta Pomocy
// -----------------------------------------------------------------------------
test('Etap 21 — Priorytet 16D: Wzajemne Wykluczanie Kategorii i Obszaru, Zaznaczanie Pytań & Animated Trash', () => {
  const helpView = fs.readFileSync(path.resolve(process.cwd(), 'src/components/help/HelpView.tsx'), 'utf8');

  // 1. Ścisłe wzajemne wykluczanie wyboru kategorii i obszaru profilu
  assert.ok(helpView.includes('setSelectedProfileArea(null)'), 'Selecting standard category must clear selectedProfileArea');
  assert.ok(helpView.includes("setSelectedCategory('')"), 'Selecting profile area must clear selectedCategory');

  // 2. Bursztynowe podświetlenie Liquid Glass i ikona Check dla zaznaczonego pytania
  assert.ok(helpView.includes('option-glass-selected bg-amber-500/25 border-amber-400/70'), 'Selected question must apply amber liquid glass style');
  assert.ok(helpView.includes('<Check className="w-3.5 h-3.5 text-amber-300'), 'Selected question must show Check icon');

  // 3. Odznaczenie pytania ponownym kliknięciem czyści pole tekstowe
  assert.ok(helpView.includes("setProblemDescription('')"), 'Toggling off selected question tile must clear the problemDescription input');

  // 4. Modal usuwania historii z AnimatedTrashIcon i gramatyką profilu
  assert.ok(helpView.includes('AnimatedTrashIcon'), 'Must render AnimatedTrashIcon on clear history action');
  assert.ok(helpView.includes('tGender'), 'Must use tGender for dynamic gender-specific confirmation copy');

  // Sprawdzenie formy neutralnej i odmiany tGender
  assert.strictEqual(tGender('usunąć', 'usunąć', 'female', 'usunąć'), 'usunąć');
  assert.strictEqual(tGender('pewien', 'pewna', 'male', 'pewni'), 'pewien');
  assert.strictEqual(tGender('pewien', 'pewna', 'female', 'pewni'), 'pewna');
  assert.strictEqual(tGender('pewien', 'pewna', 'neutral', 'pewni'), 'pewni');
});

// -----------------------------------------------------------------------------
// PRIORYTET 16 — SEKCJA E: Testy Tech Support
// -----------------------------------------------------------------------------
test('Etap 21 — Priorytet 16E: Tech Support 16 Presetów, Schowek Ctrl+V, 7 Sekcji Raportu i Przejście do Czatu', () => {
  // 1. Presety
  assert.ok(TECH_SUPPORT_PRESETS.length >= 16, 'Must feature at least 16 technical presets');

  // 2. Obsługa wklejania w SupportView
  const supportView = fs.readFileSync(path.resolve(process.cwd(), 'src/components/support/SupportView.tsx'), 'utf8');
  assert.ok(supportView.includes('handleGlobalPaste') || supportView.includes('onPaste='), 'Must handle pasting text/logs/images from clipboard');

  // 3. 7 sekcji raportu
  assert.ok(supportView.toLowerCase().includes('podsumowanie problemu') || supportView.includes('summaryOfProblem'), 'Must render section 1: Podsumowanie problemu');
  assert.ok(supportView.includes('Zidentyfikowane przyczyny źródłowe'), 'Must render section 2: Zidentyfikowane przyczyny');
  assert.ok(supportView.includes('Szczegółowe wyjaśnienie mechanizmu usterki'), 'Must render section 3: Wyjaśnienie mechanizmu');
  assert.ok(supportView.includes('Szczegółowe procedury naprawcze'), 'Must render section 4: Procedury naprawcze');
  assert.ok(supportView.includes('howToVerify') || supportView.includes('Sposób sprawdzenia czy problem ustąpił'), 'Must render section 5: Sposób weryfikacji');
  assert.ok(supportView.includes('preventionTips') || supportView.toLowerCase().includes('zapobieganie i profilaktyka'), 'Must render section 6: Zapobieganie');
  assert.ok(supportView.includes('risksAndLimitations') || supportView.toLowerCase().includes('ograniczenia, ryzyka'), 'Must render section 7: Ograniczenia i ryzyka');

  // 4. Kopiowanie komendy terminala
  assert.ok(supportView.includes('Kopiuj komendę'), 'Procedure card must have copy command button');
  assert.ok(supportView.includes('Skopiowano!'), 'Procedure card must give visual feedback on copy');

  // 5. Przycisk "Kontynuuj w czacie AI"
  assert.ok(supportView.includes('Kontynuuj w czacie AI'), 'Must render Kontynuuj w czacie AI button');
  assert.ok(supportView.includes('onContinueInChat'), 'Must trigger onContinueInChat callback with rich diagnosis prompt');

  // 6. Feedback procedury (Krok pomógł / Wystąpił problem)
  assert.ok(supportView.includes('Krok pomógł'), 'Must support positive step feedback');
  assert.ok(supportView.includes('Wystąpił problem'), 'Must support error feedback triggering AI alternative');
});

// -----------------------------------------------------------------------------
// PRIORYTET 16 — SEKCJA F: Testy Załączników Czatu AI & Błąd 413
// -----------------------------------------------------------------------------
test('Etap 21 — Priorytet 16F: Stabilność Załączników Czatu AI, Brak Unmountu i Obsługa 413', () => {
  const app = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const chatView = fs.readFileSync(path.resolve(process.cwd(), 'src/components/chat/ChatView.tsx'), 'utf8');
  const vitePlugin = fs.readFileSync(path.resolve(process.cwd(), 'viteKerykioPlugin.ts'), 'utf8');

  // 1. ViewErrorBoundary wokół ChatView
  assert.ok(app.includes('ViewErrorBoundary'), 'ChatView in App.tsx must be protected by ViewErrorBoundary');

  // 2. Bezpieczny zapis do localStorage z obsługą limitu pamięci
  assert.ok(app.includes('sanitizeAtt'), 'App.tsx must sanitize attachments before writing to localStorage');
  assert.ok(app.includes('QuotaExceededError'), 'App.tsx must catch and handle QuotaExceededError');

  // 3. Optymalizacja obrazów na Canvasie do 2048px JPEG
  assert.ok(chatView.includes('optimizeImageAttachment'), 'ChatView must implement optimizeImageAttachment');
  assert.ok(chatView.includes('2048'), 'optimizeImageAttachment must scale images down to 2048px maximum bound');

  // 4. Zwiększony limit w gatewayu API do 30MB
  assert.ok(vitePlugin.includes('30 * 1024 * 1024'), 'Vite gateway must permit up to 30MB JSON payload');

  // 5. Obsługa błędu 413 bez fałszywego 500
  assert.ok(vitePlugin.includes('413'), 'Vite gateway must return proper 413 status on oversized payloads');
});

// -----------------------------------------------------------------------------
// PRIORYTET 16 — SEKCJA G: Zgodność Techniczna & Regresja
// -----------------------------------------------------------------------------
test('Etap 21 — Priorytet 16G: Techniczne Środowisko i Czysty Stan Projektu', () => {
  // Sprawdzenie, czy kluczowe pliki źródłowe istnieją i nie są puste
  const requiredFiles = [
    'src/App.tsx',
    'src/components/chat/ChatView.tsx',
    'src/components/tutor/TutorView.tsx',
    'src/components/learning/LearningView.tsx',
    'src/components/help/HelpView.tsx',
    'src/components/support/SupportView.tsx',
    'src/components/layout/Sidebar.tsx',
    'src/services/aiService.ts',
    'src/services/backgroundTaskService.ts',
    'src/services/subjectService.ts',
    'src/utils/grammarUtils.ts',
    'viteKerykioPlugin.ts',
    'docs/ETAP_21_MASTER_TASK.md'
  ];

  for (const f of requiredFiles) {
    const fullPath = path.resolve(process.cwd(), f);
    assert.ok(fs.existsSync(fullPath), `Required file ${f} must exist`);
    const stat = fs.statSync(fullPath);
    assert.ok(stat.size > 100, `Required file ${f} must not be empty`);
  }
});

// -----------------------------------------------------------------------------
// CHAT SHARING: Pełna obsługa udostępniania i wczytywania czatu z linku
// -----------------------------------------------------------------------------
test('Etap 21 — Chat Sharing: Endpointy API, brak pustego czatu i ochrona linku URL', () => {
  const app = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const modal = fs.readFileSync(path.resolve(process.cwd(), 'src/components/chat/ShareChatModal.tsx'), 'utf8');
  const vitePlugin = fs.readFileSync(path.resolve(process.cwd(), 'viteKerykioPlugin.ts'), 'utf8');

  // 1. Endpointy API w viteKerykioPlugin
  assert.ok(vitePlugin.includes("cleanPath === '/api/chat/share'"), 'Must implement POST /api/chat/share');
  assert.ok(vitePlugin.includes("cleanPath.startsWith('/api/chat/share')"), 'Must implement GET /api/chat/share/:shareId');
  assert.ok(vitePlugin.includes('SHARED_CHATS_FILE'), 'Must define SHARED_CHATS_FILE storage path');

  // 2. Ochrona przed nadpisywaniem URL przy pierwszym renderze w App.tsx
  assert.ok(app.includes('isSharedChatUrl'), 'App.tsx must protect shared chat URL from being wiped on mount');

  // 3. Obsługa parametrów zapytania (search) i hasha w App.tsx
  assert.ok(app.includes('searchParams.get(\'shared-chat\')'), 'App.tsx must support query search shared-chat parameter');
  assert.ok(app.includes('hash.split(\'shared-chat=\')'), 'App.tsx must support hash shared-chat parameter');

  // 4. Fallback do localStorage w ShareChatModal i App.tsx
  assert.ok(modal.includes('kerykio_shared_chat_'), 'ShareChatModal must cache shared chats in localStorage');
  assert.ok(app.includes('kerykio_shared_chat_'), 'App.tsx must check local cache fallback for shared chats');

  // 5. Weryfikacja bazy backend_data/shared_chats.json
  const sharedChatsFile = path.resolve(process.cwd(), 'backend_data/shared_chats.json');
  assert.ok(fs.existsSync(sharedChatsFile), 'shared_chats.json must exist');
  const content = JSON.parse(fs.readFileSync(sharedChatsFile, 'utf8'));
  assert.ok(typeof content === 'object', 'shared_chats.json must contain JSON object');
});
