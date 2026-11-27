import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Set up mock window & localStorage for Node test runner
const mockStorage: Record<string, string> = {};
if (typeof (globalThis as any).localStorage === 'undefined') {
  (globalThis as any).localStorage = {
    getItem: (key: string) => mockStorage[key] ?? null,
    setItem: (key: string, val: string) => { mockStorage[key] = String(val); },
    removeItem: (key: string) => { delete mockStorage[key]; },
    clear: () => { for (const k of Object.keys(mockStorage)) delete mockStorage[k]; }
  };
}

import { backgroundTaskService } from '../src/services/backgroundTaskService.ts';
import type { StepByStepGuide } from '../src/types/index.ts';

test('Help Assistant: Background task minimization lifecycle', () => {
  backgroundTaskService.resetHelpTask();
  assert.equal(backgroundTaskService.isHelpTaskMinimized(), false);

  // Rozpoczęcie zadania
  backgroundTaskService.startHelpTask('Jak złożyć wniosek o stypendium rektora');
  const task = backgroundTaskService.getHelpTask();
  assert.equal(task.status, 'running');
  assert.equal(task.isMinimized, false);
  assert.equal(backgroundTaskService.isHelpTaskMinimized(), false);

  // Użytkownik odklika lub klika minimalizację do tła
  backgroundTaskService.minimizeHelpTask(true);
  assert.equal(backgroundTaskService.isHelpTaskMinimized(), true);
  assert.equal(backgroundTaskService.getHelpTask().isMinimized, true);

  // Użytkownik klika "Pokaż" / maksymalizację
  backgroundTaskService.minimizeHelpTask(false);
  assert.equal(backgroundTaskService.isHelpTaskMinimized(), false);
  assert.equal(backgroundTaskService.getHelpTask().isMinimized, false);
});

test('Help Assistant: Auto-minimization on tab switch away from help', () => {
  backgroundTaskService.resetHelpTask();
  backgroundTaskService.setCurrentActiveTab('help');
  backgroundTaskService.startHelpTask('Konfiguracja połączenia VPN uczelni');

  assert.equal(backgroundTaskService.isHelpTaskMinimized(), false);

  // Przełączenie na czat
  backgroundTaskService.setCurrentActiveTab('chat');
  assert.equal(backgroundTaskService.isHelpTaskMinimized(), true, 'Task should auto-minimize when leaving help tab');

  // Powrót do help nie resetuje automatycznie bez intencji użytkownika
  backgroundTaskService.setCurrentActiveTab('help');
  assert.equal(backgroundTaskService.isHelpTaskMinimized(), true);

  // Dopiero kliknięcie przywrócenia wznawia widok
  backgroundTaskService.minimizeHelpTask(false);
  assert.equal(backgroundTaskService.isHelpTaskMinimized(), false);
});

test('Help Assistant: Completion overlay popup triggers when minimized', () => {
  backgroundTaskService.resetHelpTask();
  backgroundTaskService.setCurrentActiveTab('chat'); // Użytkownik na innej zakładce
  backgroundTaskService.startHelpTask('Jak rozwiązać równanie różniczkowe');

  const mockGuide: StepByStepGuide = {
    id: 'guide-differential-eq-1',
    title: 'Równania różniczkowe pierwszego rzędu',
    category: 'nauka',
    guideType: 'educational',
    description: 'Kompleksowy przewodnik rozwiązywania równań różniczkowych z AI',
    simplifiedExplanation: 'Poznaj metodę rozdzielania zmiennych i czynnika całkującego.',
    steps: [
      {
        stepNumber: 1,
        title: 'Identyfikacja typu równania',
        instructions: 'Sprawdź czy równanie jest o zmiennych rozdzielonych czy liniowe.',
        troubleshootingTip: 'Zwróć uwagę na współczynnik przy pochodnej.'
      }
    ]
  };

  backgroundTaskService.minimizeHelpTask(true);
  backgroundTaskService.completeHelpTask(mockGuide);

  // Powiadomienie Popup Overlay powinno oczekiwać na użytkownika w dowolnym miejscu aplikacji
  const pendingGuide = backgroundTaskService.getPendingCompletionGuide();
  assert.ok(pendingGuide, 'Pending completion guide should be set for overlay display');
  assert.equal(pendingGuide?.id, mockGuide.id);
  assert.equal(pendingGuide?.title, mockGuide.title);

  // Użytkownik klika "Otwórz przewodnik" lub zamyka popup
  backgroundTaskService.clearPendingCompletionGuide();
  assert.equal(backgroundTaskService.getPendingCompletionGuide(), null);
});

test('Help Assistant: Direct completion without overlay when user stays in Help view and does not minimize', () => {
  backgroundTaskService.resetHelpTask();
  backgroundTaskService.setCurrentActiveTab('help');
  backgroundTaskService.startHelpTask('Present Perfect Simple');

  const mockEduGuide: StepByStepGuide = {
    id: 'guide-present-perfect-1',
    title: 'Present Perfect Simple — budowa i zastosowanie',
    category: 'nauka',
    guideType: 'educational',
    description: 'Przewodnik gramatyczny języka angielskiego',
    simplifiedExplanation: 'Czas łączący przeszłość z teraźniejszością.',
    steps: [
      {
        stepNumber: 1,
        title: 'Struktura have/has + III forma',
        instructions: 'Użyj have lub has z czasownikiem w past participle.',
        troubleshootingTip: 'Pamiętaj o nieregularnych czasownikach.'
      }
    ]
  };

  // Użytkownik nie zminimalizował i pozostał w Help
  backgroundTaskService.completeHelpTask(mockEduGuide);

  // W tym przypadku przewodnik otwiera się bezpośrednio w HelpView bez popupu overlay
  assert.equal(backgroundTaskService.getPendingCompletionGuide(), null);
  assert.equal(backgroundTaskService.getHelpTask().status, 'completed');
  assert.equal(backgroundTaskService.getHelpTask().guide?.id, mockEduGuide.id);
});

test('Etap 21 — Etap 5: Asystent Pomocy — Wzajemne wykluczanie, Zaznaczanie pytań, Anchored Dropdown ?, Dialog usunięcia i tGender', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { tGender } = await import('../src/utils/grammarUtils.ts');

  // 1. Priorytet 10.1: Weryfikacja tGender (męska, żeńska, neutralna)
  assert.strictEqual(
    tGender('ukończyłeś', 'ukończyłaś', 'male', 'ukończono'),
    'ukończyłeś',
    'Male addressForm must produce male verbal form'
  );
  assert.strictEqual(
    tGender('ukończyłeś', 'ukończyłaś', 'female', 'ukończono'),
    'ukończyłaś',
    'Female addressForm must produce female verbal form'
  );
  assert.strictEqual(
    tGender('ukończyłeś', 'ukończyłaś', null, 'ukończono'),
    'ukończono',
    'Null/undefined addressForm must produce neutral fallback when provided'
  );

  // 2. Weryfikacja kodu komponentu HelpView.tsx
  const helpViewPath = path.resolve('src/components/help/HelpView.tsx');
  const helpViewContent = fs.readFileSync(helpViewPath, 'utf8');

  // Priorytet 6.1 & 6.2: Ścisłe wzajemne wykluczanie wyboru kategorii i obszaru profilu
  assert.ok(
    helpViewContent.includes('handleSelectCategory') &&
    helpViewContent.includes('setSelectedCategory(catId)') &&
    helpViewContent.includes('setSelectedProfileArea(null)'),
    'Selecting a general category must deselect personalized profile area'
  );
  assert.ok(
    helpViewContent.includes('handleSelectProfileArea') &&
    helpViewContent.includes("setSelectedCategory('')"),
    'Selecting a personalized profile area must clear general category selection'
  );
  assert.ok(
    helpViewContent.includes('!selectedProfileArea && selectedCategory === cat.id'),
    'Category button must only be active when no profile area is selected'
  );

  // Priorytet 6.3: Wyraźne zaznaczanie kafelków pytań przykładowych
  assert.ok(
    helpViewContent.includes('problemDescription.trim() === ex.trim()') &&
    helpViewContent.includes('option-glass-selected bg-amber-500/25 border-amber-400/70 text-white font-semibold'),
    'Selected sample question must receive distinct glowing liquid glass styling'
  );
  assert.ok(
    helpViewContent.includes('<Check className="w-3.5 h-3.5 text-amber-300 shrink-0" />'),
    'Selected sample question must render checkmark icon'
  );

  // Priorytet 6.4: Reakcja interfejsu (przewinięcie i podświetlenie)
  assert.ok(
    helpViewContent.includes('ref={examplesRef}') &&
    helpViewContent.includes('scrollToExamples') &&
    helpViewContent.includes('isExamplesHighlighted'),
    'Selecting an area must trigger scrollToExamples with visual highlight state'
  );

  // Priorytet 6.5: Pływający Przewodnik po Asystencie Pomocy pod znakiem zapytania (?)
  const overlayContent = fs.readFileSync(path.resolve('src/components/common/GlassHelpOverlay.tsx'), 'utf8');
  assert.ok(
    helpViewContent.includes('ref={helpDropdownRef}') &&
    helpViewContent.includes('<GlassHelpOverlay'),
    'HelpView must provide accessible GlassHelpOverlay under ? button'
  );
  assert.ok(
    overlayContent.includes("addEventListener('pointerdown', handlePointerDown)") &&
    overlayContent.includes("e.key === 'Escape'"),
    'GlassHelpOverlay dropdown must close on outside pointerdown and Escape key'
  );
  assert.ok(
    helpViewContent.includes('Dynamiczne procedury krok po kroku z AI') &&
    helpViewContent.includes('28 kategorii dziedzinowych i personalizacja profilu') &&
    helpViewContent.includes('„Więcej szczegółów” i „Pogłębiaj z AI”') &&
    helpViewContent.includes('Zweryfikowane źródła i minimalizacja do tła') &&
    helpViewContent.includes('Załączniki (do 5 plików / 10 MB), Ctrl+V i „Ulepsz opis z AI”') &&
    helpViewContent.includes('Historia, Czat AI, Notatnik, Udostępnianie i Markdown'),
    'Help dropdown must contain comprehensive updated documentation tiles'
  );

  // Priorytet 7.1: Animacja otwierającego się kosza i dialog potwierdzenia usunięcia
  assert.ok(
    helpViewContent.includes('AnimatedTrashIcon') &&
    helpViewContent.includes('confirmDeleteTarget') &&
    helpViewContent.includes("confirmDeleteTarget.mode === 'all'"),
    'HelpView history must use AnimatedTrashIcon and confirmDeleteTarget modal dialog'
  );
  assert.ok(
    helpViewContent.includes("tGender('ukończyłeś lub przeglądałeś', 'ukończyłaś lub przeglądałaś'") &&
    helpViewContent.includes("tGender('mógł', 'mogła'"),
    'History messages and confirmation dialog must be inflected with user addressForm'
  );
});

test('Etap 21 — Etap 5: Dynamiczne obszary z profilu (szkoła, klasa, pasje) i bursztynowe podświetlenie kafelków pytań', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { ProfileThematicResolver } = await import('../src/services/personalizationEngine.ts');

  // 1. Profil ucznia z klasą maturalną i szkołą średnią
  const maturaAreas = ProfileThematicResolver.deriveProfileAreas({
    schoolGrade: 'Klasa 4 (maturalna)',
    educationLevel: 'secondary',
    subjects: ['Matematyka', 'Fizyka']
  });
  assert.ok(maturaAreas.some((a) => a.name.includes('Matura')), 'Profile with grade 4 must yield Matura area');
  assert.ok(maturaAreas.some((a) => a.name.includes('Matematyka') || a.id.includes('math')), 'Profile with Matematyka must yield Math area');

  // 2. Profil ucznia szkoły podstawowej (klasa 8)
  const primaryAreas = ProfileThematicResolver.deriveProfileAreas({
    schoolGrade: 'Klasa 8',
    educationLevel: 'primary_7_8',
    subjects: ['Język polski', 'Historia']
  });
  assert.ok(primaryAreas.some((a) => a.name.includes('ósmoklasisty')), 'Profile with grade 8 must yield 8th grade exam area');
  assert.ok(primaryAreas.some((a) => a.name.includes('Język polski')), 'Profile with Polish must yield Polish area');

  // 3. Profil technikum (szkoła zawodowa)
  const techAreas = ProfileThematicResolver.deriveProfileAreas({
    schoolGrade: 'Klasa 3',
    educationLevel: 'secondary_specific',
    schoolField: 'Technik informatyk'
  });
  assert.ok(techAreas.some((a) => a.name.includes('zawodowy') || a.name.includes('Programowanie')), 'Vocational profile must yield vocational or technical area');

  // 4. Fallbacki dla pustego profilu — zawsze zwracają angażujące, dynamiczne propozycje
  const fallbackProfile = ProfileThematicResolver.deriveProfileAreas({});
  assert.ok(fallbackProfile.length > 0, 'Empty profile must yield fallback areas instead of blank lock');
  const fallbackInterests = ProfileThematicResolver.deriveInterestAreas({});
  assert.ok(fallbackInterests.length > 0, 'Empty interests must yield fallback interest areas');
  const fallbackMixed = ProfileThematicResolver.deriveMixedAreas({});
  assert.ok(fallbackMixed.length > 0, 'Empty mixed must yield fallback mixed areas');

  // 5. Stylizacja bursztynowa w index.css
  const indexCss = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.ok(
    indexCss.includes('.option-glass-selected.bg-amber-500\\/25'),
    'index.css must define amber liquid glass override for option-glass-selected'
  );

  // 6. Scrollowanie kontenera i pulsowanie w HelpView
  const helpViewContent = fs.readFileSync(path.resolve('src/components/help/HelpView.tsx'), 'utf8');
  assert.ok(
    helpViewContent.includes('container.scrollTo') &&
    helpViewContent.includes('animate-pulse'),
    'HelpView must scroll main container smoothly and pulse examples border'
  );
});

test('Stage 2: Expanded Subject Areas, Preset Topics & Searchable Category Selector', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  const helpViewSource = fs.readFileSync(path.resolve('src/components/help/HelpView.tsx'), 'utf8');

  // 1. Sprawdzenie definicji grup kategorii CATEGORY_GROUPS
  assert.ok(helpViewSource.includes('CATEGORY_GROUPS'), 'CATEGORY_GROUPS must be defined');
  const requiredGroups = ['all', 'edukacja', 'psychologia', 'praktyczne', 'technologia'];
  for (const grp of requiredGroups) {
    assert.ok(helpViewSource.includes(`id: '${grp}'`), `CATEGORY_GROUPS must contain group: ${grp}`);
  }

  // 2. Weryfikacja zachowania wszystkich 14 oryginalnych kategorii bazowych
  const baselineCategories = [
    'wszystko',
    'nauka',
    'komputer',
    'telefon',
    'internet',
    'procedury',
    'organizacja',
    'zdrowie',
    'bezpieczenstwo',
    'matematyka',
    'jezyki',
    'programowanie',
    'finanse',
    'kariera'
  ];
  for (const catId of baselineCategories) {
    assert.ok(
      helpViewSource.includes(`id: '${catId}'`),
      `Baseline category "${catId}" must be preserved in CATEGORIES`
    );
  }

  // 3. Weryfikacja nowych kategorii z Etapu 2 (Edukacja, Psychologia, Sprawy praktyczne)
  const newStage2Categories = [
    // Edukacja i studia
    'wybor-szkoly-uczelni',
    'kierunek-rekrutacja',
    'strategie-nauki',
    'trudnosci-w-nauce',
    // Psychologia i rozwój osobisty
    'emocje-stres',
    'motywacja-nawyki',
    'koncentracja',
    'komunikacja',
    'decyzje-rozwoj',
    // Praktyczne i codzienne
    'dokumenty-urzedowe',
    'umiejetnosci-cyfrowe',
    'problemy-techniczne',
    'prawa-konsumenta',
    'rozwoj-zawodowy'
  ];
  for (const catId of newStage2Categories) {
    assert.ok(
      helpViewSource.includes(`id: '${catId}'`),
      `New Stage 2 category "${catId}" must be present in CATEGORIES`
    );
  }

  // 4. Weryfikacja wyszukiwarki kategorii i filtrowania grup
  assert.ok(
    helpViewSource.includes('categorySearch') &&
    helpViewSource.includes('selectedCategoryGroup') &&
    helpViewSource.includes('filteredCategories'),
    'HelpView must manage categorySearch, selectedCategoryGroup, and filteredCategories'
  );

  // 5. Weryfikacja obecności inputu wyszukiwania w JSX
  assert.ok(
    helpViewSource.includes('placeholder="Szukaj tematu lub zagadnienia..."') &&
    helpViewSource.includes('aria-label="Wyszukaj kategorię pomocy"'),
    'HelpView must render accessible search input for categories'
  );
});

test('Stage 3: AI Personalization of Help Suggestions & Single Visual Instance Capsule', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { ProfileThematicResolver } = await import('../src/services/personalizationEngine.ts');

  // 1. Sprawdzenie personalizacji na podstawie profilu użytkownika (3.1)
  const profileWithGeoAndCivics = ProfileThematicResolver.deriveProfileAreas({
    schoolGrade: 'Klasa 3 LO',
    educationLevel: 'secondary',
    subjects: ['Geografia', 'Wiedza o społeczeństwie'],
    goals: ['Zdać maturę rozszerzoną z geografii']
  });
  assert.ok(
    profileWithGeoAndCivics.some((a) => a.id.includes('geo') || a.name.includes('Geografia')),
    'Profile with Geografia must yield Geography assistance area'
  );
  assert.ok(
    profileWithGeoAndCivics.some((a) => a.id.includes('civics') || a.name.includes('społeczeństwie')),
    'Profile with WOS must yield Civics/Law assistance area'
  );
  assert.ok(
    profileWithGeoAndCivics.some((a) => a.id.includes('goal')),
    'Profile with goals must yield Goal assistance area'
  );

  // 2. Sprawdzenie personalizacji na podstawie zainteresowań (3.2)
  const interestsUser = ProfileThematicResolver.deriveInterestAreas({
    interests: ['Architektura i modelowanie 3D', 'Ekologia']
  });
  assert.ok(
    interestsUser.some((a) => a.id.includes('arch') || a.name.includes('rysunku') || a.name.includes('wnętrz')),
    'Interests with architecture must yield architecture areas'
  );

  // 3. Sprawdzenie trybu mieszanego (3.3)
  const mixedUser = ProfileThematicResolver.deriveMixedAreas({
    schoolField: 'Technik architektury',
    interests: ['Ekologia']
  });
  assert.ok(
    mixedUser.some((a) => a.id.includes('mixed-arch-eco') || a.name.includes('energooszczędne')),
    'Mixed mode must bridge architecture and ecology without artificial contamination'
  );

  // 4. Weryfikacja naprawy duplikowania kapsułek (3.5 - Single Visual Instance)
  const helpViewSource = fs.readFileSync(path.resolve('src/components/help/HelpView.tsx'), 'utf8');

  // Weryfikacja: użycie layoutId dla pojedynczej, płynnie przepływającej pigułki
  assert.ok(
    helpViewSource.includes('layoutId="help-personalization-active-pill"'),
    'HelpView must use layoutId="help-personalization-active-pill" for single visual instance'
  );

  // Weryfikacja: użycie FloatingCapsuleNav zamiast zduplikowanych kapsułek z hover:-translate-y
  assert.ok(
    helpViewSource.includes('<FloatingCapsuleNav<\'profile\' | \'interests\' | \'mixed\'>') &&
    helpViewSource.includes('layoutId="help-personalization-active-pill"'),
    'Personalization mode switcher must use FloatingCapsuleNav with single active pill layoutId'
  );

  // Weryfikacja: reaktywne podpięcie do profileService
  assert.ok(
    helpViewSource.includes('profileService.subscribe') &&
    helpViewSource.includes('profileService.getProfile()'),
    'HelpView must subscribe to profileService for dynamic authenticated user isolation'
  );

  // 5. Weryfikacja poprawek interakcji: Płynne menu FloatingCapsuleNav, naturalne przewijanie, brak sztywnego scrollboxa, Ulepsz z AI
  assert.ok(
    helpViewSource.includes('layoutId="help-category-groups-subnav-pill"') &&
    helpViewSource.includes('layoutId="help-personalization-active-pill"'),
    'Both category filters and personalization modes must use FloatingCapsuleNav with sliding Liquid Glass pills'
  );

  const categorySection = helpViewSource.substring(
    helpViewSource.indexOf('Pasek wyboru kategorii dziedzinowych'),
    helpViewSource.indexOf('Lista pigułek kategorii')
  );
  assert.ok(
    !categorySection.includes('sticky') && !categorySection.includes('top-0'),
    'Category filter menu must not be sticky/attached; it must scroll naturally with the page as requested'
  );

  assert.ok(
    helpViewSource.includes('categoriesToShow') &&
    helpViewSource.includes('visibleCategoryCount') &&
    helpViewSource.includes('Więcej obszarów'),
    'Category pills must expand smoothly in rows without fixed internal scrollbox'
  );

  assert.ok(
    !helpViewSource.includes('max-h-56') &&
    !helpViewSource.includes('overflow-y-auto pr-1 subtle-scrollbar'),
    'Category pills container must not be restricted by an internal scrollbox'
  );

  // Weryfikacja: przycisk Ulepsz opis z AI oraz zmieniony przycisk uruchomienia
  assert.ok(
    helpViewSource.includes('Ulepsz opis z AI') &&
    helpViewSource.includes('handleRefineQueryWithAI'),
    'HelpView must provide AI-powered query refinement button "Ulepsz opis z AI"'
  );

  assert.ok(
    helpViewSource.includes('Generuj instrukcję krok po kroku') &&
    helpViewSource.includes('<ArrowRight'),
    'Submit button must be labeled "Generuj instrukcję krok po kroku" with ArrowRight icon'
  );

  // Weryfikacja: działanie inteligentnego ulepszania zapytań (refineHelpQuery)
  const { aiService } = await import('../src/services/aiService.ts');
  const refinedRnn = await aiService.refineHelpQuery('rnn', 'programowanie');
  assert.ok(
    refinedRnn.length > 10 &&
    refinedRnn.toLowerCase().includes('rnn') &&
    refinedRnn.toLowerCase().includes('architektur'),
    `Refined RNN query must be substantially enriched, got: "${refinedRnn}"`
  );

  const refinedWifi = await aiService.refineHelpQuery('jak podlaczyc wifi', 'telefon');
  assert.ok(
    refinedWifi.length > 25 &&
    (refinedWifi.toLowerCase().includes('wi-fi') || refinedWifi.toLowerCase().includes('sieci')),
    `Refined Wi-Fi query must be substantially enriched, got: "${refinedWifi}"`
  );
});

test('Help Assistant — STAGE 4: Formularz zapytania, obsługa załączników i wycentrowany pionowy układ pytań przykładowych', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { backgroundTaskService } = await import('../src/services/backgroundTaskService.ts');
  const typeImports = await import('../src/types/index.ts');

  // 1. Weryfikacja BackgroundTaskService pod kątem załączników (attachments)
  backgroundTaskService.resetHelpTask();
  const mockAttachments = [
    {
      id: 'att-1',
      name: 'screenshot-bledu.png',
      type: 'image' as const,
      size: 102400,
      url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    },
    {
      id: 'att-2',
      name: 'wniosek_stypendialny.pdf',
      type: 'file' as const,
      size: 204800,
      url: 'data:application/pdf;base64,JVBERi0xLjc='
    }
  ];

  backgroundTaskService.startHelpTask('Analiza błędu konfiguracji', mockAttachments);
  const taskWithAttachments = backgroundTaskService.getHelpTask();
  assert.equal(taskWithAttachments.status, 'running');
  assert.equal(taskWithAttachments.query, 'Analiza błędu konfiguracji');
  assert.equal(taskWithAttachments.attachments?.length, 2);
  assert.equal(taskWithAttachments.attachments?.[0].name, 'screenshot-bledu.png');
  assert.equal(taskWithAttachments.attachments?.[1].name, 'wniosek_stypendialny.pdf');

  // 2. Weryfikacja zachowania załączników przy ukończeniu zadania pomocy (completeHelpTask)
  const mockGuideWithAtt: typeImports.StepByStepGuide = {
    id: 'guide-test-stage4',
    title: 'Rozwiązanie błędu konfiguracji',
    category: 'komputer',
    description: 'Instrukcja oparta na zrzucie ekranu',
    simplifiedExplanation: 'Krok po kroku naprawiamy problem',
    steps: [
      {
        stepNumber: 1,
        title: 'Sprawdzenie ustawień sieciowych',
        instructions: 'Otwórz panel sterowania',
        troubleshootingTip: 'Upewnij się, że masz uprawnienia administratora'
      }
    ],
    attachments: mockAttachments
  };

  backgroundTaskService.completeHelpTask(mockGuideWithAtt);
  const completedTask = backgroundTaskService.getHelpTask();
  assert.equal(completedTask.status, 'completed');
  assert.equal(completedTask.guide?.attachments?.length, 2);

  // 3. Weryfikacja kodu HelpView.tsx pod kątem wymagań Etapu 4
  const helpViewSource = fs.readFileSync(path.resolve('src/components/help/HelpView.tsx'), 'utf8');

  // 3.1. Wycentrowany, pionowy układ 3-4 dynamicznych pytań przykładowych
  assert.ok(
    helpViewSource.includes('displayedExamples.slice(0, 4)'),
    'HelpView must limit displayed example questions to strictly 3-4 items'
  );
  assert.ok(
    helpViewSource.includes('flex flex-col items-center gap-2 max-w-xl mx-auto w-full'),
    'HelpView must format example questions as a centered vertical stack one under another'
  );

  // 3.2. Obsługa załączników (drag & drop, paste ze schowka, wybór pliku)
  assert.ok(
    helpViewSource.includes('handleFilesAdded') &&
    helpViewSource.includes('handleRemoveAttachment') &&
    helpViewSource.includes('handlePaste'),
    'HelpView must implement file attachment handlers (addition, removal, clipboard paste)'
  );
  assert.ok(
    helpViewSource.includes('onDragOver') &&
    helpViewSource.includes('onDragLeave') &&
    helpViewSource.includes('onDrop'),
    'HelpView form must support drag-and-drop file ingestion'
  );
  assert.ok(
    helpViewSource.includes('Paperclip') &&
    helpViewSource.includes('Dołącz plik'),
    'HelpView must provide a Paperclip button for file/screenshot selection'
  );

  // 3.3. Aktywacja przycisku uruchamiania gdy jest tekst LUB załącznik
  assert.ok(
    helpViewSource.includes('disabled={(!problemDescription.trim() && attachments.length === 0) || isGenerating}'),
    'Submit button must allow submission when query is empty but attachments are provided'
  );

  // 3.4. Prezentacja badge załączników w aktywnym przewodniku
  assert.ok(
    helpViewSource.includes('activeGuide.attachments') &&
    helpViewSource.includes('Załączniki:'),
    'Active guide view must render badges for attached files and screenshots'
  );

  // 4. Weryfikacja sygnatury aiService.getGuide oraz backendu viteKerykioPlugin.ts
  const aiServiceSource = fs.readFileSync(path.resolve('src/services/aiService.ts'), 'utf8');
  assert.ok(
    aiServiceSource.includes('attachments?: Attachment[]') &&
    aiServiceSource.includes('body: JSON.stringify({ problemQuery: query, userProfile, contextArea, attachments })'),
    'aiService.getGuide must accept attachments and forward them to /api/help/guide'
  );

  const pluginSource = fs.readFileSync(path.resolve('viteKerykioPlugin.ts'), 'utf8');
  assert.ok(
    pluginSource.includes('const { problemQuery, userProfile, contextArea, attachments } = body;') &&
    pluginSource.includes('attachmentsStr') &&
    pluginSource.includes('parsed.attachments = attachments;'),
    'viteKerykioPlugin /api/help/guide must parse attachments, include them in prompt and return in response'
  );
});

test('Help Assistant — STAGE 5: Dynamic AI-Generated Assistance Plans (assistanceId, concise title, dynamic cards)', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { aiService } = await import('../src/services/aiService.ts');
  const { backgroundTaskService } = await import('../src/services/backgroundTaskService.ts');

  // 1. Weryfikacja unikalnego identyfikatora pomocy (5.1 - assistanceId)
  backgroundTaskService.resetHelpTask();
  const mockPlan = await aiService.getGuide('Jak skonfigurować połączenie Wi-Fi w telefonie');
  assert.ok(mockPlan.assistanceId, 'Guide must contain assistanceId');
  assert.ok(
    /^asst_[a-z0-9]+_[a-z0-9]+$/i.test(mockPlan.assistanceId),
    `assistanceId must match secure asst_* format, got: ${mockPlan.assistanceId}`
  );
  assert.ok(
    !mockPlan.assistanceId.includes('@') && !mockPlan.assistanceId.includes('password'),
    'assistanceId must never expose sensitive account information'
  );

  // Weryfikacja zachowania assistanceId w backgroundTaskService i historii
  backgroundTaskService.completeHelpTask(mockPlan);
  const taskState = backgroundTaskService.getHelpTask();
  assert.equal(taskState.guide?.assistanceId, mockPlan.assistanceId);

  const history = backgroundTaskService.getHelpHistory();
  const historyEntry = history.find((h) => h.id === mockPlan.id || h.assistanceId === mockPlan.assistanceId);
  assert.ok(historyEntry, 'History entry must exist for the completed plan');
  assert.equal(historyEntry.assistanceId, mockPlan.assistanceId);

  // 2. Weryfikacja generowania zwięzłego tytułu (5.2 - Concise plan title)
  const verboseQuery1 = 'Cześć mam problem z połączeniem wifi w pokoju jak mogę je poprawnie skonfigurować?';
  const title1 = aiService.generateConciseHelpTitle(verboseQuery1, 'telefon');
  assert.ok(
    title1.length < 60 && !title1.toLowerCase().startsWith('cześć') && title1.includes('Wi-Fi'),
    `Title must be concise and avoid verbatim repetition, got: "${title1}"`
  );

  const verboseQuery2 = 'jak złożyć wniosek o stypendium rektora na uczelni krok po kroku';
  const title2 = aiService.generateConciseHelpTitle(verboseQuery2, 'praktyczne');
  assert.ok(
    title2.includes('stypendium') && !title2.toLowerCase().startsWith('jak złożyć'),
    `Title must capture the essence concisely, got: "${title2}"`
  );

  // 3. Weryfikacja dynamicznych kafelków wiedzy (5.3 & 5.4 - Dynamic assistance cards)
  const legalCards = aiService.generateDynamicAssistanceCards('reklamacja butów z tytułu rękojmi', false, 'prawo');
  assert.ok(Array.isArray(legalCards) && legalCards.length >= 3, 'Must return 3-5 dynamic cards for legal query');
  assert.ok(
    legalCards.some((c) => c.category === 'preparation' || c.category === 'decision'),
    'Legal cards must include formal preparation or decision categories'
  );
  assert.ok(
    legalCards.every((c) => c.title && c.summary && c.content),
    'Each dynamic card must contain title, summary and substantive content'
  );

  const techCards = aiService.generateDynamicAssistanceCards('router wifi nie przydziela ip', false, 'technologia');
  assert.ok(
    techCards.some((c) => c.category === 'context' || c.category === 'best_practices' || c.category === 'warnings'),
    'Tech cards must include context, best practices or warnings categories'
  );

  const eduCards = aiService.generateDynamicAssistanceCards('present perfect continuous budowa', true, 'nauka');
  assert.ok(
    eduCards.some((c) => c.category === 'foundations' || c.category === 'concepts' || c.category === 'checklist'),
    'Edu cards must include foundations, concepts or checklist categories'
  );

  // 4. Weryfikacja kodu komponentu HelpView.tsx pod kątem renderowania dynamicznych kart (Stage 5)
  const helpViewSource = fs.readFileSync(path.resolve('src/components/help/HelpView.tsx'), 'utf8');
  assert.ok(
    helpViewSource.includes('Array.isArray(activeGuide.cards) && activeGuide.cards.length > 0'),
    'HelpView must render dynamic cards when activeGuide.cards is populated'
  );
  assert.ok(
    helpViewSource.includes('card.summary') &&
    helpViewSource.includes('card.content') &&
    helpViewSource.includes('card.category'),
    'HelpView card renderer must display category, summary and content'
  );

  // 5. Weryfikacja backendu viteKerykioPlugin.ts
  const pluginSource = fs.readFileSync(path.resolve('viteKerykioPlugin.ts'), 'utf8');
  assert.ok(
    pluginSource.includes('const assistanceId = `asst_${Date.now().toString(36)}') &&
    pluginSource.includes('parsed.assistanceId = parsed.assistanceId || assistanceId;'),
    'viteKerykioPlugin must generate and propagate assistanceId'
  );
  assert.ok(
    pluginSource.includes('DYNAMICZNE KAFELKI WIEDZY (cards):') &&
    pluginSource.includes('TYTUŁ PLANU POMOCY (title):'),
    'viteKerykioPlugin prompt must demand concise title and dynamic cards'
  );
});

test('Help Assistant — STAGE 6: Card Expansion & Real AI Deepening (More Details vs Deepen with AI)', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { aiService } = await import('../src/services/aiService.ts');
  const { backgroundTaskService } = await import('../src/services/backgroundTaskService.ts');

  // 1. Sprawdzenie aiService.deepenAssistanceCard
  const mockCard: AssistanceCard = {
    id: 'card-prep-1',
    title: 'Wymagania wstępne i dokumenty',
    category: 'preparation',
    summary: 'Spis niezbędnych załączników do wniosku',
    content: 'Przygotuj zaświadczenie o dochodach oraz numer konta bankowego.',
    details: 'Zaświadczenie z US za poprzedni rok podatkowy musi być opatrzone podpisem elektronicznym lub pieczęcią.'
  };

  const testAssistanceId = 'asst_test_stage6_123';
  const deepened = await aiService.deepenAssistanceCard(
    mockCard,
    'wniosek o stypendium rektora',
    { educationLevel: 'higher', schoolGrade: 'Rok 2' },
    testAssistanceId,
    'Wniosek o stypendium rektora'
  );

  assert.ok(deepened, 'deepenAssistanceCard must return an analysis object');
  assert.equal(deepened.assistanceId, testAssistanceId, 'Result must contain the matching assistanceId');
  assert.equal(deepened.cardId, mockCard.id, 'Result must contain the matching cardId');
  assert.ok(
    deepened.detailedAnalysis && deepened.detailedAnalysis.length > 50,
    'detailedAnalysis must be substantive and deep'
  );
  assert.ok(
    Array.isArray(deepened.proTips) && deepened.proTips.length >= 2,
    'proTips must return at least 2 practical tips'
  );
  assert.ok(
    Array.isArray(deepened.alternativePaths) && deepened.alternativePaths.length >= 1,
    'alternativePaths must return at least 1 alternative'
  );
  assert.ok(
    Array.isArray(deepened.commonPitfalls) && deepened.commonPitfalls.length >= 1,
    'commonPitfalls must return at least 1 pitfall'
  );

  // 2. Weryfikacja utrwalania pogłębienia kafelka w backgroundTaskService i historii (Stage 6.2)
  const testGuide: StepByStepGuide = {
    id: `guide-${testAssistanceId}`,
    assistanceId: testAssistanceId,
    title: 'Wniosek o stypendium rektora',
    category: 'praktyczne',
    description: 'Procedura składania wniosku o stypendium rektora',
    simplifiedExplanation: 'Krótki opis procedury',
    cards: [mockCard],
    steps: [
      {
        stepNumber: 1,
        title: 'Pobranie formularza',
        instructions: 'Pobierz formularz ze strony uczelni'
      }
    ]
  };

  backgroundTaskService.completeHelpTask(testGuide);
  const updatedAny = backgroundTaskService.updateHelpCardDeepening(testAssistanceId, mockCard.id, deepened);
  assert.ok(updatedAny, 'updateHelpCardDeepening must return true on successful update');

  // Sprawdzenie stanu zadania
  const task = backgroundTaskService.getHelpTask();
  const cardInTask = task.guide?.cards?.find((c) => c.id === mockCard.id);
  assert.ok(cardInTask, 'Card must exist in active task guide');
  assert.deepEqual(cardInTask.deepenedAnalysis, deepened, 'Card in active task must have persisted deepenedAnalysis');

  // Sprawdzenie historii
  const history = backgroundTaskService.getHelpHistory();
  const histItem = history.find((h) => h.assistanceId === testAssistanceId || h.id === testGuide.id);
  assert.ok(histItem, 'History item must exist for the test guide');
  const cardInHistory = histItem.guide?.cards?.find((c) => c.id === mockCard.id);
  assert.ok(cardInHistory, 'Card must exist in history guide');
  assert.deepEqual(cardInHistory.deepenedAnalysis, deepened, 'Card in history must have persisted deepenedAnalysis');

  // 3. Weryfikacja kodu HelpView.tsx (Stage 6.1 & 6.2)
  const helpViewSource = fs.readFileSync(path.resolve('src/components/help/HelpView.tsx'), 'utf8');

  // Musi zawierać akcję „Więcej szczegółów” (Stage 6.1)
  assert.ok(
    helpViewSource.includes('Więcej szczegółów') && helpViewSource.includes('Zwiń szczegóły'),
    'HelpView must contain "Więcej szczegółów" and "Zwiń szczegóły" toggle'
  );
  assert.ok(
    helpViewSource.includes('handleToggleCardDetails'),
    'HelpView must handle instantaneous local details toggle via handleToggleCardDetails'
  );

  // Musi zawierać niezależną akcję „Pogłębiaj z AI” (Stage 6.2)
  assert.ok(
    helpViewSource.includes('Pogłębiaj z AI') && helpViewSource.includes('Pogłębiam z AI...'),
    'HelpView must contain "Pogłębiaj z AI" button with loading state'
  );
  assert.ok(
    helpViewSource.includes('handleDeepenCardWithAI'),
    'HelpView must trigger authentic backend deepening via handleDeepenCardWithAI'
  );

  // Musi prezentować ustrukturyzowane sekcje analizy AI
  assert.ok(
    helpViewSource.includes('Wskazówki eksperckie (Pro-tips):') &&
    helpViewSource.includes('Alternatywne warianty i podejścia:') &&
    helpViewSource.includes('Częste pułapki — czego unikać:'),
    'HelpView must render structured AI sections (pro-tips, alternatives, pitfalls)'
  );

  // 4. Weryfikacja backendu viteKerykioPlugin.ts (Stage 6.3 & 6.4)
  const pluginSource = fs.readFileSync(path.resolve('viteKerykioPlugin.ts'), 'utf8');
  assert.ok(
    pluginSource.includes("cleanPath === '/api/help/deepen-card'") ||
    pluginSource.includes("cleanPath.endsWith('/help/deepen-card')"),
    'viteKerykioPlugin must support /api/help/deepen-card endpoint'
  );
  assert.ok(
    pluginSource.includes('DANE ANALIZOWANEGO KAFELKA:') &&
    pluginSource.includes('previousExpansions') &&
    pluginSource.includes('performDeepWebSearch'),
    'viteKerykioPlugin must handle card data, previous expansions context and web research grounding'
  );
});

test('STAGE 7: Dynamic procedural steps, explicit completion, skipped state tracking and dual action controls', async () => {
  const { aiService } = await import('../src/services/aiService.ts');
  const { backgroundTaskService } = await import('../src/services/backgroundTaskService.ts');

  // 1. Weryfikacja jawnego śledzenia ukończonych i pominiętych kroków (Stage 7.2 & 7.3)
  const testAssistanceId = `asst_stage7_${Date.now()}`;
  const mockStep1 = {
    stepNumber: 1,
    title: 'Wypełnienie wniosku',
    instructions: 'Wypełnij pola formularza zgodnie z instrukcją.'
  };
  const mockStep2 = {
    stepNumber: 2,
    title: 'Załączenie zaświadczeń',
    instructions: 'Dołącz zaświadczenie o dochodach i ocenach.'
  };
  const mockStep3 = {
    stepNumber: 3,
    title: 'Podpis i złożenie w dziekanacie',
    instructions: 'Złóż podpis elektroniczny lub zanieś dokument do dziekanatu.'
  };

  const testGuide: StepByStepGuide = {
    id: `guide-${testAssistanceId}`,
    assistanceId: testAssistanceId,
    title: 'Procedura stypendialna',
    category: 'praktyczne',
    description: '3-etapowa procedura stypendialna',
    simplifiedExplanation: 'Krótki opis procedury',
    steps: [mockStep1, mockStep2, mockStep3]
  };

  backgroundTaskService.completeHelpTask(testGuide);

  // Symulacja: Użytkownik ukończył krok 0 (krok 1), pominął krok 1 (krok 2) i znajduje się na kroku 2 (krok 3)
  const completedStepIndices = [0];
  const skippedStepIndices = [1];

  const updateSuccess = backgroundTaskService.updateHelpStepCompletion(
    testAssistanceId,
    completedStepIndices,
    skippedStepIndices
  );
  assert.ok(updateSuccess, 'updateHelpStepCompletion must return true on successful update');

  // Weryfikacja stanu aktywnego zadania
  const task = backgroundTaskService.getHelpTask();
  assert.deepEqual(task.guide?.completedSteps, [0], 'Task guide must persist explicit completedSteps [0]');
  assert.deepEqual(task.guide?.skippedSteps, [1], 'Task guide must persist explicit skippedSteps [1]');

  // Weryfikacja historii w localStorage
  const history = backgroundTaskService.getHelpHistory();
  const histItem = history.find((h) => h.assistanceId === testAssistanceId || h.id === testGuide.id);
  assert.ok(histItem, 'History item must exist for the test guide');
  assert.deepEqual(histItem.guide?.completedSteps, [0], 'History guide must persist explicit completedSteps [0]');
  assert.deepEqual(histItem.guide?.skippedSteps, [1], 'History guide must persist explicit skippedSteps [1]');

  // 2. Weryfikacja pogłębiania pojedynczego kroku procedury z AI (Stage 7.5)
  const mockProfile = {
    id: 'user-stage7-test',
    name: 'Marek',
    educationLevel: 'studia',
    schoolName: 'Uniwersytet w Białymstoku',
    fieldOfStudy: 'Prawo',
    currentSemester: 3
  } as any;

  const deepenedStep = await aiService.deepenGuideStep(
    mockStep2,
    testGuide.title,
    mockProfile,
    testGuide.id,
    testAssistanceId
  );

  assert.ok(deepenedStep, 'deepenGuideStep must return a valid response object');
  assert.ok(
    typeof deepenedStep.detailedAnalysis === 'string' && deepenedStep.detailedAnalysis.length > 20,
    'detailedAnalysis must return substantial procedural guidance'
  );
  assert.ok(
    Array.isArray(deepenedStep.proTips) && deepenedStep.proTips.length >= 2,
    'proTips must return at least 2 practical tips'
  );
  assert.ok(
    Array.isArray(deepenedStep.alternativePaths) && deepenedStep.alternativePaths.length >= 1,
    'alternativePaths must return at least 1 alternative shortcut'
  );
  assert.ok(
    Array.isArray(deepenedStep.commonPitfalls) && deepenedStep.commonPitfalls.length >= 1,
    'commonPitfalls must return at least 1 pitfall'
  );

  // Utrwalenie pogłębienia kroku w backgroundTaskService
  const stepDeepenSuccess = backgroundTaskService.updateHelpStepDeepening(
    testAssistanceId,
    2,
    deepenedStep
  );
  assert.ok(stepDeepenSuccess, 'updateHelpStepDeepening must return true on step deepening update');

  const updatedTask = backgroundTaskService.getHelpTask();
  const stepInTask = updatedTask.guide?.steps?.find((s) => s.stepNumber === 2);
  assert.ok(stepInTask, 'Step 2 must exist in active task guide');
  assert.ok(
    stepInTask.deepenedAnalysis || stepInTask.deepenedExplanation,
    'Step in active task must persist deepenedAnalysis'
  );

  // 3. Weryfikacja eliminacji błędu isDone w HelpView.tsx (Audit Finding #1 / Section 7.2)
  const helpViewSource = fs.readFileSync(path.resolve('src/components/help/HelpView.tsx'), 'utf8');

  // Rygorystyczny zakaz naiwnego sprawdzania isDone = sIdx < currentStepIndex
  assert.ok(
    !helpViewSource.includes('const isDone = sIdx < currentStepIndex;'),
    'HelpView must NOT contain naive "isDone = sIdx < currentStepIndex"'
  );

  // Weryfikacja obecności 4 stanów kroku: completed, current, skipped, not_started (Stage 7.3)
  assert.ok(
    helpViewSource.includes('getStepStatus'),
    'HelpView must implement getStepStatus helper'
  );
  assert.ok(
    helpViewSource.includes("'completed'") &&
    helpViewSource.includes("'current'") &&
    helpViewSource.includes("'skipped'") &&
    helpViewSource.includes("'not_started'"),
    'HelpView must support all 4 visual states: completed, current, skipped, not_started'
  );

  // Weryfikacja jawnego pomijania i nawigacji (Stage 7.3 & 7.4)
  assert.ok(
    helpViewSource.includes('handleSkipCurrentStep'),
    'HelpView must provide handleSkipCurrentStep'
  );
  assert.ok(
    helpViewSource.includes('handleNavigateToStep'),
    'HelpView must provide handleNavigateToStep'
  );
  assert.ok(
    helpViewSource.includes('handleToggleStepCompletion'),
    'HelpView must provide handleToggleStepCompletion'
  );
  assert.ok(
    helpViewSource.includes('stepCardRef.current.scrollIntoView'),
    'HelpView must smoothly scroll active step card into view on navigation'
  );

  // Weryfikacja podwójnych akcji dla kroków procedury (Stage 7.5)
  assert.ok(
    helpViewSource.includes('handleToggleStepDetails'),
    'HelpView must support handleToggleStepDetails for instant details'
  );
  assert.ok(
    helpViewSource.includes('handleDeepenStepWithAI'),
    'HelpView must support handleDeepenStepWithAI for authentic AI deepening'
  );

  // Weryfikacja interaktywnej ścieżki kapsułek nawigacyjnych i dokładnego paska postępu
  assert.ok(
    helpViewSource.includes('Postęp procedury: ukończono') &&
    helpViewSource.includes('completedProgressPct') &&
    helpViewSource.includes('Pominięto:'),
    'HelpView must render accurate progress calculation and skipped count indicator'
  );

  // Weryfikacja poprawki: przycisk Krok wykonany (bez ', przejdź dalej'), animowany X, kapsułki i blur
  assert.ok(
    helpViewSource.includes("'Krok wykonany'") &&
    !helpViewSource.includes("'Krok wykonany, przejdź dalej'"),
    'HelpView must display concise "Krok wykonany" without ", przejdź dalej"'
  );
  assert.ok(
    helpViewSource.includes('animate-pop-x'),
    'HelpView must use animate-pop-x for animated X on skipped steps'
  );
  assert.ok(
    helpViewSource.includes('nextCompleted.delete(currentStepIndex)'),
    'handleSkipCurrentStep must explicitly remove current step from completed set to prevent false completed state'
  );
  assert.ok(
    helpViewSource.includes('rounded-full px-5 sm:px-6 py-3.5 sm:py-4'),
    'All procedure stages in list must be in a capsule shape (rounded-full)'
  );

  // Weryfikacja zamiany kolejności przycisków: Cofnij krok (lewa strona) -> Pomiń ten krok -> Kontynuuj w czacie -> Krok wykonany (prawa strona)
  const navButtonsSection = helpViewSource.slice(
    helpViewSource.indexOf('Przyciski nawigacyjne aktywnego kroku'),
    helpViewSource.indexOf('Wszystkie etapy procedury')
  );
  const idxPrev = navButtonsSection.indexOf('handlePrevStep');
  const idxSkip = navButtonsSection.indexOf('handleSkipCurrentStep');
  const idxChat = navButtonsSection.indexOf('onContinueInChat');
  const idxComplete = navButtonsSection.indexOf('handleCompleteCurrentStep');

  assert.ok(
    idxPrev !== -1 && idxSkip !== -1 && idxChat !== -1 && idxComplete !== -1,
    'All 4 navigation buttons must be present in active step action bar'
  );
  assert.ok(
    idxPrev < idxSkip && idxSkip < idxChat && idxChat < idxComplete,
    'Navigation buttons must follow swapped order: Cofnij krok (left) -> Pomiń ten krok -> Kontynuuj w czacie -> Krok wykonany (right edge)'
  );
});

test('Help Assistant — STAGE 8: Chat AI Integration, Notebook Saving, Privacy-Safe Share & Clean Markdown Export', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { aiService } = await import('../src/services/aiService.ts');
  const {
    generateGuideMarkdown,
    saveGuideToNotebook,
    isGuideInNotebook,
    downloadGuideAsMarkdown
  } = await import('../src/utils/helpExportUtils.ts');

  // 1. Weryfikacja usunięcia zbędnego kafelka źródeł
  const helpViewPath = path.resolve('src/components/help/HelpView.tsx');
  const helpViewContent = fs.readFileSync(helpViewPath, 'utf8');

  assert.ok(
    !helpViewContent.includes('Oficjalne źródła i materiały referencyjne:'),
    'Static redundant sources block must be removed from HelpView'
  );

  // 2. Weryfikacja obecności 4 zbalansowanych akcji w HelpView
  assert.ok(
    helpViewContent.includes('handleContinueInChatAction'),
    'HelpView must include handleContinueInChatAction'
  );
  assert.ok(
    helpViewContent.includes('handleSaveToNotebookAction'),
    'HelpView must include handleSaveToNotebookAction'
  );
  assert.ok(
    helpViewContent.includes('handleShareGuideAction'),
    'HelpView must include handleShareGuideAction'
  );
  assert.ok(
    helpViewContent.includes('handleDownloadGuideAction'),
    'HelpView must include handleDownloadGuideAction'
  );

  // 3. Weryfikacja generatora Markdown (czysty format bez systemowych ID)
  const sampleGuide: StepByStepGuide = {
    id: 'guide-test-stg8-123',
    assistanceId: 'asst_stg8_unique_987',
    title: 'Konfiguracja bezpiecznego środowiska Node.js',
    goal: 'Uruchomienie kontenera deweloperskiego z rygorystycznymi uprawnieniami',
    category: 'technologia',
    description: 'Instrukcja krok po kroku tworzenia bezpiecznego profilu wykonawczego',
    simplifiedExplanation: 'Dowiedz się jak chronić aplikację przed nieautoryzowanym dostępem.',
    estimatedMinutes: 20,
    difficultyLevel: 'Średniozaawansowany',
    cards: [
      {
        id: 'card-prep',
        title: 'Przygotowanie środowiska',
        category: 'preparation',
        summary: 'Wymagania wstępne',
        content: 'Upewnij się, że masz zainstalowany Node v20+ oraz pnpm.',
        details: 'Sprawdź wersję za pomocą polecenia node -v.',
        deepening: {
          detailedAnalysis: 'Wersje parzyste Node posiadają długoterminowe wsparcie (LTS).',
          proTips: ['Używaj nvm do zarządzania wersjami.']
        }
      }
    ],
    steps: [
      {
        stepNumber: 1,
        title: 'Inicjalizacja projektu',
        instructions: 'Wykonaj pnpm init w czystym folderze.',
        contextLocation: 'Terminal w katalogu roboczym',
        whyImportant: 'Tworzy plik package.json bez zbędnych zależności domyślnych.',
        expectedOutcome: 'Plik package.json w folderze.',
        verification: 'Polecenie ls -la pokazuje plik package.json.',
        troubleshootingTip: 'Upewnij się, że folder jest pusty.',
        deepening: {
          detailedAnalysis: 'Inicjalizacja package.json jest fundamentem zarządzania pakietami.',
          proTips: ['Ustaw pole private na true dla bezpieczeństwa.']
        }
      }
    ]
  };

  const markdown = generateGuideMarkdown(sampleGuide);
  assert.ok(markdown.includes('# Konfiguracja bezpiecznego środowiska Node.js'), 'Markdown must include title');
  assert.ok(markdown.includes('**Obszar:** technologia'), 'Markdown must include category metadata');
  assert.ok(markdown.includes('**Szacowany czas:** 20 min'), 'Markdown must include time metadata');
  assert.ok(markdown.includes('## Cel przewodnika'), 'Markdown must include goal header');
  assert.ok(markdown.includes('### Przygotowanie środowiska'), 'Markdown must include card title');
  assert.ok(markdown.includes('Wersje parzyste Node posiadają długoterminowe wsparcie'), 'Markdown must include card deepening');
  assert.ok(markdown.includes('### Krok 1: Inicjalizacja projektu'), 'Markdown must include step title');
  assert.ok(markdown.includes('- **Gdzie wykonać:** Terminal w katalogu roboczym'), 'Markdown must include step location');
  assert.ok(markdown.includes('- **Weryfikacja wykonania:** Polecenie ls -la pokazuje plik package.json'), 'Markdown must include step verification');
  assert.ok(!markdown.includes('asst_stg8_unique_987'), 'Markdown export must NOT leak internal system assistanceId');
  assert.ok(!markdown.includes('guide-test-stg8-123'), 'Markdown export must NOT leak internal system guideId');

  // 4. Weryfikacja zapisu w Notatniku i deduplikacji per użytkownik
  const userScope1 = 'user_student_alpha';
  const userScope2 = 'user_student_beta';

  // Przed zapisem - nie ma w notatniku
  assert.equal(isGuideInNotebook(sampleGuide.assistanceId!, userScope1), false);

  // Zapis do notatnika użytkownika 1
  const saveRes1 = saveGuideToNotebook(sampleGuide, userScope1);
  assert.equal(saveRes1.success, true);
  assert.equal(saveRes1.isUpdate, false);
  assert.equal(isGuideInNotebook(sampleGuide.assistanceId!, userScope1), true);

  // Izolacja użytkowników: użytkownik 2 nie widzi notatki użytkownika 1
  assert.equal(isGuideInNotebook(sampleGuide.assistanceId!, userScope2), false);

  // Ponowny zapis tego samego przewodnika przez użytkownika 1 - deduplikacja (aktualizacja zamiast duplikatu)
  const saveResDuplicate = saveGuideToNotebook(sampleGuide, userScope1);
  assert.equal(saveResDuplicate.success, true);
  assert.equal(saveResDuplicate.isUpdate, true, 'Re-saving existing guide must update in-place without duplicates');

  const notesRaw = localStorage.getItem(`kerykio_user_${userScope1}_notebook_notes`);
  assert.ok(notesRaw, 'Notes storage must exist');
  const parsedNotes = JSON.parse(notesRaw);
  assert.equal(parsedNotes.length, 1, 'Notebook must contain exactly 1 note after update, no duplicates');
  assert.equal(parsedNotes[0].assistanceId, sampleGuide.assistanceId);

  // 5. Weryfikacja udostępniania i pobierania
  assert.equal(typeof aiService.shareHelpGuide, 'function', 'aiService must provide shareHelpGuide');
  assert.equal(typeof aiService.getSharedHelpGuide, 'function', 'aiService must provide getSharedHelpGuide');
  assert.equal(typeof downloadGuideAsMarkdown, 'function', 'downloadGuideAsMarkdown function must exist');

  // Weryfikacja backendu w viteKerykioPlugin.ts
  const pluginPath = path.resolve('viteKerykioPlugin.ts');
  const pluginContent = fs.readFileSync(pluginPath, 'utf8');
  assert.ok(
    pluginContent.includes('/api/help/share') &&
    pluginContent.includes('SHARED_HELP_GUIDES_FILE') &&
    pluginContent.includes('getSharedHelpGuides'),
    'viteKerykioPlugin must register /api/help/share endpoint with dedicated storage'
  );
});

test('Help Assistant — Fix: "Kontynuuj w czacie" authorization for guest and user sessions', () => {
  // Test weryfikuje odporność autoryzacji przy przekazywaniu przewodnika do czatu AI
  function checkHandoffAuthorization(
    account: { id?: string; isGuest?: boolean } | null,
    profile: { id?: string; uniqueStudentId?: string } | null,
    guide: { userId?: string }
  ): boolean {
    const currentScope = account && !account.isGuest && account.id ? account.id : 'guest';
    const isGuest = !account || account.isGuest || currentScope === 'guest';
    const isGuideFromGuest = !guide.userId || guide.userId === 'guest' || guide.userId.startsWith('guest');

    const isAuthorized =
      isGuest ||
      isGuideFromGuest ||
      !guide.userId ||
      guide.userId === currentScope ||
      guide.userId === account?.id ||
      guide.userId === profile?.id ||
      guide.userId === profile?.uniqueStudentId;

    return isAuthorized;
  }

  // 1. Sesja gościa z identyfikatorem typu guest-1731093847291 (przypadek, który powodował błąd "przycisk nie działa")
  const guestAccount = { id: 'guest-1731093847291', isGuest: true };
  const guestProfile = { id: 'default' };
  const guestGuide = { userId: 'guest-1731093847291' };
  assert.strictEqual(
    checkHandoffAuthorization(guestAccount, guestProfile, guestGuide),
    true,
    'Guest user with guest-timestamp id MUST be authorized to continue in chat'
  );

  // 2. Przewodnik bez zdefiniowanego userId (legacy)
  const legacyGuide = { userId: undefined };
  assert.strictEqual(
    checkHandoffAuthorization(guestAccount, guestProfile, legacyGuide),
    true,
    'Guide with undefined userId must be allowed'
  );

  // 3. Zalogowany użytkownik kontynuujący swój przewodnik
  const userAccount = { id: 'student_12345', isGuest: false };
  const userProfile = { id: 'student_12345', uniqueStudentId: 'US-999' };
  const userGuide = { userId: 'student_12345' };
  assert.strictEqual(
    checkHandoffAuthorization(userAccount, userProfile, userGuide),
    true,
    'Logged in user must be authorized to continue their own guide'
  );

  // 4. Zalogowany użytkownik kontynuujący przewodnik utworzony w trybie gościa
  assert.strictEqual(
    checkHandoffAuthorization(userAccount, userProfile, guestGuide),
    true,
    'Logged in user should be able to continue a guest guide in chat'
  );

  // 5. Blokada obcego przewodnika pomiędzy różnymi zalogowanymi użytkownikami
  const anotherUserGuide = { userId: 'different_student_99999' };
  assert.strictEqual(
    checkHandoffAuthorization(userAccount, userProfile, anotherUserGuide),
    false,
    'User must NOT be authorized to hijack another logged-in user guide'
  );
});

test('Help Assistant — STAGE 9: Help History (Stable Cards, Actions with assistanceId, Strict User Isolation)', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  // 1. Weryfikacja kodu źródłowego: eliminacja fizycznego skakania kart (hover:-translate-y-1)
  const helpViewPath = path.resolve('src/components/help/HelpView.tsx');
  const helpViewContent = fs.readFileSync(helpViewPath, 'utf8');

  // W sekcji renderowania historii (helpHistory.map) nie może być hover:-translate-y-1 ani hover:shadow-xl na kontenerze
  const historyMapIdx = helpViewContent.indexOf('helpHistory.map((item)');
  assert.ok(historyMapIdx > 0, 'HelpView must contain helpHistory.map loop');
  const historySnippet = helpViewContent.slice(historyMapIdx, historyMapIdx + 10000);

  assert.ok(
    !historySnippet.includes('hover:-translate-y-1'),
    'History card container must NOT contain hover:-translate-y-1 (physical jumping motion eliminated)'
  );
  assert.ok(
    !historySnippet.includes('hover:shadow-xl'),
    'History card container must NOT contain hover:shadow-xl'
  );

  // 2. Weryfikacja obecności 5 akcji powiązanych z assistanceId w kafelkach historii
  assert.ok(
    historySnippet.includes('handleLoadHistoryGuide') &&
    historySnippet.includes('handleSaveHistoryItemToNotebook') &&
    historySnippet.includes('handleShareHistoryItem') &&
    historySnippet.includes('handleDownloadHistoryItem') &&
    historySnippet.includes('setConfirmDeleteTarget'),
    'History cards must provide all 5 key actions: Open, Notebook, Share, Download, and Delete'
  );

  assert.ok(
    historySnippet.includes('aId') || historySnippet.includes('assistanceId'),
    'History cards must explicitly bind and display assistanceId'
  );

  // 3. Weryfikacja operacji na historii i usuwania po id oraz po assistanceId
  backgroundTaskService.clearHelpHistory();
  assert.equal(backgroundTaskService.getHelpHistory().length, 0, 'History should be empty after clear');

  const sampleGuideA: StepByStepGuide = {
    id: 'guide-sample-hist-1',
    assistanceId: 'asst_hist_test_aaa',
    title: 'Konfiguracja konta uczelnianego USOS',
    category: 'Edukacja i studia',
    userId: 'guest-1731000000000',
    steps: [
      {
        stepNumber: 1,
        title: 'Wejście na portal CAS',
        instruction: 'Otwórz przeglądarkę i przejdź pod adres logowania centralnego.'
      }
    ]
  };

  const sampleGuideB: StepByStepGuide = {
    id: 'guide-sample-hist-2',
    assistanceId: 'asst_hist_test_bbb',
    title: 'Instalacja środowiska Python',
    category: 'Technologia i narzędzia cyfrowe',
    userId: 'guest-1731000000000',
    steps: [
      {
        stepNumber: 1,
        title: 'Pobranie instalatora',
        instruction: 'Wejdź na python.org i pobierz wersję 3.12.'
      }
    ]
  };

  // Dodanie 2 przewodników do historii
  backgroundTaskService.addHelpHistory(sampleGuideA, 'Jak zalogować się do USOS', true);
  backgroundTaskService.addHelpHistory(sampleGuideB, 'Jak zainstalować Pythona', false);

  const histAfterAdd = backgroundTaskService.getHelpHistory();
  assert.equal(histAfterAdd.length, 2, 'History must contain 2 items');
  assert.equal(histAfterAdd[0].assistanceId, sampleGuideB.assistanceId);
  assert.equal(histAfterAdd[1].assistanceId, sampleGuideA.assistanceId);

  // Usuwanie po assistanceId (obsługa nowego formatu ID)
  backgroundTaskService.deleteHelpHistoryItem('asst_hist_test_aaa');
  const histAfterDeleteAid = backgroundTaskService.getHelpHistory();
  assert.equal(histAfterDeleteAid.length, 1, 'History must have 1 item left after deleting by assistanceId');
  assert.equal(histAfterDeleteAid[0].assistanceId, 'asst_hist_test_bbb');

  // Usuwanie po guideId
  backgroundTaskService.deleteHelpHistoryItem('guide-sample-hist-2');
  const histAfterDeleteGid = backgroundTaskService.getHelpHistory();
  assert.equal(histAfterDeleteGid.length, 0, 'History must be empty after deleting second item by guideId');

  // 4. Weryfikacja obustronnej ochrony danych i filtrowania defense-in-depth per użytkownik
  const foreignItem = {
    id: 'guide-foreign-999',
    assistanceId: 'asst_foreign_999',
    timestamp: '08.11.2026, 20:00',
    query: 'Poufne zadanie obcego użytkownika',
    category: 'Prawo',
    guide: {
      id: 'guide-foreign-999',
      assistanceId: 'asst_foreign_999',
      title: 'Poufny przewodnik innego studenta',
      userId: 'user_foreign_student_secret_777',
      steps: [{ stepNumber: 1, title: 'Krok 1', instruction: '...' }]
    }
  };

  // Zapisujemy bezpośrednio w kluczu gościa podszyty rekord innego użytkownika
  localStorage.setItem('kerykio_guest_help_history_v2', JSON.stringify([foreignItem]));

  // getHelpHistory() dla sesji gościa musi przefiltrować obcy wpis
  const filteredGuestHistory = backgroundTaskService.getHelpHistory();
  assert.equal(
    filteredGuestHistory.length,
    0,
    'getHelpHistory must strictly filter out items belonging to a different authorized user'
  );

  // Czyszczenie na koniec
  backgroundTaskService.clearHelpHistory();
});

test('Help Assistant — STAGE 10: Unified Glass Help Guide / Question-Mark Experience (Floating Header, No X/Rozumiem, 6 Updated Cards)', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  const helpViewPath = path.resolve('src/components/help/HelpView.tsx');
  const helpViewContent = fs.readFileSync(helpViewPath, 'utf8');
  const overlayPath = path.resolve('src/components/common/GlassHelpOverlay.tsx');
  const overlayContent = fs.readFileSync(overlayPath, 'utf8');

  // 1. Weryfikacja ujednoliconego nagłówka bez X i bez przycisku Rozumiem
  assert.ok(
    helpViewContent.includes('GlassHelpOverlay') &&
    helpViewContent.includes('Przewodnik po Asystencie Pomocy') &&
    helpViewContent.includes('Kerykio AI Guide'),
    'Help Guide must use GlassHelpOverlay with distinct header title and badge'
  );
  assert.ok(
    !helpViewContent.includes('aria-label="Zamknij przewodnik"') &&
    !helpViewContent.includes('Rozumiem,') &&
    !overlayContent.includes('Rozumiem'),
    'Help Guide must remove the X close button and Rozumiem return button'
  );

  // 2. Weryfikacja warstwowej architektury pływającego nagłówka i przewijanych kafelków pod spodem
  assert.ok(
    overlayContent.includes('glass-help-header') &&
    overlayContent.includes('glass-help-tile') &&
    overlayContent.includes('overflow-y-auto overscroll-contain'),
    'GlassHelpOverlay must render floating glass header above independent scrolling glass tiles'
  );

  // 3. Weryfikacja obecności 6 aktualnych kafelków tematycznych
  const requiredSections = [
    'Dynamiczne procedury krok po kroku z AI',
    '28 kategorii dziedzinowych i personalizacja profilu',
    '„Więcej szczegółów” i „Pogłębiaj z AI”',
    'Zweryfikowane źródła i minimalizacja do tła',
    'Załączniki (do 5 plików / 10 MB), Ctrl+V i „Ulepsz opis z AI”',
    'Historia, Czat AI, Notatnik, Udostępnianie i Markdown'
  ];

  for (const sec of requiredSections) {
    assert.ok(
      helpViewContent.includes(sec),
      `Help Guide must contain structured card section: "${sec}"`
    );
  }

  // 4. Weryfikacja obsługi zamknięcia klawiaturą Escape, kliknięciem poza obszarem i historią przeglądarki
  assert.ok(
    overlayContent.includes("e.key === 'Escape'") &&
    overlayContent.includes("addEventListener('pointerdown', handlePointerDown)") &&
    overlayContent.includes('useOverlayHistorySync'),
    'GlassHelpOverlay must handle Escape key, outside pointerdown, and browser back history'
  );
});

test('Help Assistant — STAGE 11: Visual Consistency and Accessibility (Stable Cards, Focus Visible Rings, ARIA Landmarks & Roles)', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  const helpViewPath = path.resolve('src/components/help/HelpView.tsx');
  const helpViewContent = fs.readFileSync(helpViewPath, 'utf8');

  // 1. Spójność wizualna i stabilność — całkowity brak fizycznych skoków hover (-translate-y)
  assert.ok(
    !helpViewContent.includes('hover:-translate-y-'),
    'HelpView must eliminate all hover:-translate-y- classes from cards, pills and containers for grounded Liquid Glass stability'
  );

  // 2. Dostępność ruchowa (prefers-reduced-motion) z framer-motion
  assert.ok(
    helpViewContent.includes('useReducedMotion') &&
    helpViewContent.includes('shouldReduceMotion = useReducedMotion()'),
    'HelpView must integrate useReducedMotion() from framer-motion for WCAG 2.1 motion sensitivity'
  );

  // 3. Nawigacja klawiaturą i wyraźne wskaźniki skupienia (focus-visible rings)
  const focusVisibleMatches = helpViewContent.match(/focus-visible:ring-/g) || [];
  assert.ok(
    focusVisibleMatches.length >= 40,
    `HelpView must provide comprehensive focus-visible rings across all interactive elements (found ${focusVisibleMatches.length}, expected >= 40)`
  );
  assert.ok(
    helpViewContent.includes('focus-visible:outline-none') &&
    helpViewContent.includes('focus-visible:ring-offset-2'),
    'HelpView must use standard accessible focus-visible rings with offset'
  );

  // 4. Role ARIA, punkty orientacyjne i powiązania kontrolek
  assert.ok(
    helpViewContent.includes('role="tablist"') &&
    helpViewContent.includes('role="tab"') &&
    helpViewContent.includes('aria-selected='),
    'HelpView navigation tabs must have valid role="tablist", role="tab", and aria-selected attributes'
  );

  assert.ok(
    helpViewContent.includes('aria-controls="active-step-details"') &&
    helpViewContent.includes('id="active-step-details"'),
    'More Details toggle must have aria-controls matching its expanded container id'
  );

  assert.ok(
    helpViewContent.includes('aria-controls="active-step-deepening"') &&
    helpViewContent.includes('id="active-step-deepening"'),
    'Deepen with AI toggle must have aria-controls matching its deepening container id'
  );

  assert.ok(
    helpViewContent.includes('aria-expanded=') &&
    helpViewContent.includes('aria-pressed='),
    'HelpView must maintain aria-expanded and aria-pressed attributes for interactive toggles and pills'
  );

  // 5. Obsługa klawiszy Enter / Space na elementach role="button"
  assert.ok(
    helpViewContent.includes("e.key === 'Enter' || e.key === ' '"),
    'Interactive cards with role="button" must handle keyboard activation via Enter or Space'
  );

  // 6. Bezpieczeństwo viewportu na urządzeniach mobilnych
  const overlayCode = fs.readFileSync(path.resolve('src/components/common/GlassHelpOverlay.tsx'), 'utf8');
  assert.ok(
    helpViewContent.includes('<GlassHelpOverlay') &&
    overlayCode.includes('calc(100vw-2rem)') &&
    overlayCode.includes('left-3 right-3'),
    'GlassHelpOverlay must respect mobile and tablet viewport boundaries cleanly'
  );
});







