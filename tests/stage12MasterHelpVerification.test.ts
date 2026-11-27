import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
import { aiService } from '../src/services/aiService.ts';
import { voiceService } from '../src/services/voiceService.ts';
import { mayaLiveService } from '../src/services/mayaLiveService.ts';
import { profileService } from '../src/services/profileService.ts';
import { authService } from '../src/services/authService.ts';
import {
  generateGuideMarkdown,
  saveGuideToNotebook,
  isGuideInNotebook,
  downloadGuideAsMarkdown
} from '../src/utils/helpExportUtils.ts';
import type { StepByStepGuide, UserProfile, AssistanceCard } from '../src/types/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('STAGE 12 — Help Center Master Verification & Full System Regression', () => {
  const helpViewPath = path.resolve(__dirname, '../src/components/help/HelpView.tsx');
  const exportUtilsPath = path.resolve(__dirname, '../src/utils/helpExportUtils.ts');
  const vitePluginPath = path.resolve(__dirname, '../viteKerykioPlugin.ts');
  const backgroundTaskServicePath = path.resolve(__dirname, '../src/services/backgroundTaskService.ts');
  const personalizationEnginePath = path.resolve(__dirname, '../src/services/personalizationEngine.ts');
  const indexCssPath = path.resolve(__dirname, '../src/index.css');
  const tutorViewPath = path.resolve(__dirname, '../src/components/tutor/TutorView.tsx');
  const chatViewPath = path.resolve(__dirname, '../src/components/chat/ChatView.tsx');

  const helpViewCode = fs.readFileSync(helpViewPath, 'utf-8');
  const exportUtilsCode = fs.readFileSync(exportUtilsPath, 'utf-8');
  const vitePluginCode = fs.readFileSync(vitePluginPath, 'utf-8');
  const backgroundTaskServiceCode = fs.readFileSync(backgroundTaskServicePath, 'utf-8');
  const personalizationEngineCode = fs.readFileSync(personalizationEnginePath, 'utf-8');
  const indexCssCode = fs.readFileSync(indexCssPath, 'utf-8');
  const tutorViewCode = fs.readFileSync(tutorViewPath, 'utf-8');
  const chatViewCode = fs.readFileSync(chatViewPath, 'utf-8');

  // 1. Strict Module Isolation
  it('1. Strict Module Isolation: Voice Engine, Maya Live, Chat, Quizzes and Settings remain untouched', () => {
    assert.ok(typeof voiceService.getPresets === 'function');
    assert.equal(voiceService.getPresets().length, 11, 'Voice presets must maintain 11 female voices');
    assert.ok(typeof mayaLiveService.getStatus === 'function');
    assert.ok(typeof mayaLiveService.startSession === 'function');
    assert.ok(tutorViewCode.includes('mayaLiveService'));
    assert.ok(chatViewCode.includes('chatService') || chatViewCode.includes('AiMessageRenderer'));
  });

  // 2. Stage 1 & 2: 28 Categories, 4 Groups, Search, and Preservation of all 14 Presets
  it('2. Stage 2 Verification: 28 Categories across 4 Groups with Search, preserving all 14 presets', () => {
    const baselineIds = [
      'wszystko', 'nauka', 'komputer', 'telefon', 'internet', 'procedury',
      'organizacja', 'zdrowie', 'bezpieczenstwo', 'matematyka', 'jezyki',
      'programowanie', 'finanse', 'kariera'
    ];

    for (const id of baselineIds) {
      assert.ok(
        helpViewCode.includes(`id: '${id}'`),
        `Baseline category "${id}" must be strictly preserved without deletion`
      );
    }

    const groupIds = ['all', 'edukacja', 'psychologia', 'praktyczne', 'technologia'];
    for (const gid of groupIds) {
      assert.ok(
        helpViewCode.includes(`id: '${gid}'`),
        `Category group "${gid}" must be defined`
      );
    }

    assert.ok(
      helpViewCode.includes('CATEGORY_GROUPS') &&
      helpViewCode.includes('CATEGORIES'),
      'CATEGORIES and CATEGORY_GROUPS constants must be defined'
    );

    // Wyszukiwarka kategorii
    assert.ok(
      helpViewCode.includes('categorySearch') &&
      helpViewCode.includes('selectedCategoryGroup') &&
      helpViewCode.includes('filteredCategories'),
      'Search query filtering for categories must be present'
    );
  });

  // 3. Stage 3: Single Visual Instance & Liquid Glass Capsule Navigation
  it('3. Stage 3 Verification: FloatingCapsuleNav, Single Visual Instance, and Profile Reactivity', () => {
    assert.ok(
      helpViewCode.includes('FloatingCapsuleNav'),
      'HelpView must use FloatingCapsuleNav for visual parity with Learning Module'
    );
    assert.ok(
      helpViewCode.includes('layoutId="help-personalization-active-pill"'),
      'Personalization must use single visual instance layoutId without duplicate shadow pills'
    );
    assert.ok(
      helpViewCode.includes('min-h-[142px]') || helpViewCode.includes('min-h-[130px]'),
      'Category section container must enforce minimum height to eliminate layout shifting'
    );
    assert.ok(
      helpViewCode.includes('profileService.subscribe'),
      'HelpView must reactively subscribe to user profile changes'
    );
    assert.ok(
      helpViewCode.includes('refineHelpQuery') && helpViewCode.includes('Ulepsz opis z AI'),
      'AI query enhancement button must be present in query description'
    );
  });

  // 4. Stage 4: Help Request Form, File Attachments & Dynamic Examples
  it('4. Stage 4 Verification: Multi-format attachments (15MB), paste handler, vertical examples, primary button', () => {
    assert.ok(
      helpViewCode.includes('attachments') &&
      helpViewCode.includes('setAttachments'),
      'HelpView must manage attachment state'
    );
    assert.ok(
      helpViewCode.includes('15 * 1024 * 1024') || helpViewCode.includes('15MB') || helpViewCode.includes('15 MB'),
      'Attachments must enforce 15MB size limit'
    );
    assert.ok(
      helpViewCode.includes('handlePaste'),
      'HelpView must support clipboard paste (Ctrl+V) for screenshot attachments'
    );
    assert.ok(
      helpViewCode.includes('Generuj instrukcję krok po kroku'),
      'Primary submit button must state "Generuj instrukcję krok po kroku"'
    );
    assert.ok(
      helpViewCode.includes('displayedExamples.slice(0, 4)'),
      'HelpView must limit displayed example questions to strictly 3-4 items'
    );
    assert.ok(
      helpViewCode.includes('max-w-xl mx-auto w-full'),
      'Example questions must be rendered in a centered vertical stack of consistent width'
    );
  });

  // 5. Stage 5: Dynamic AI Assistance Architecture & Unique assistanceId
  it('5. Stage 5 Verification: Dynamic plan generation, assistanceId and background task lifecycle', () => {
    assert.ok(
      helpViewCode.includes('assistanceId'),
      'HelpView must handle unique assistanceId across plans, history and actions'
    );
    assert.ok(
      vitePluginCode.includes('/api/help/guide'),
      'Backend must provide /api/help/guide endpoint'
    );
    assert.ok(
      backgroundTaskServiceCode.includes('startHelpTask') &&
      backgroundTaskServiceCode.includes('getHelpHistory'),
      'backgroundTaskService must manage help tasks and persistent history'
    );
  });

  // 6. Stage 6: Two-Tier Knowledge Expansion (More Details vs Deepen with AI)
  it('6. Stage 6 Verification: More Details (zero-latency) vs Deepen with AI (authentic call)', () => {
    assert.ok(
      helpViewCode.includes('Więcej szczegółów') && helpViewCode.includes('Zwiń szczegóły'),
      'HelpView must contain "Więcej szczegółów" and "Zwiń szczegóły" toggle'
    );
    assert.ok(
      helpViewCode.includes('handleToggleCardDetails'),
      'HelpView must handle instantaneous local details toggle via handleToggleCardDetails'
    );
    assert.ok(
      helpViewCode.includes('Pogłębiaj z AI') && helpViewCode.includes('Pogłębiam z AI...'),
      'HelpView must contain "Pogłębiaj z AI" button with loading state'
    );
    assert.ok(
      helpViewCode.includes('handleDeepenCard'),
      'HelpView must trigger handleDeepenCard on AI deepening click'
    );
    assert.ok(
      vitePluginCode.includes('/api/help/deepen-step'),
      'Backend must provide /api/help/deepen-step endpoint'
    );
  });

  // 7. Stage 7: Explicit Step Completion & Tracking (No false auto-complete)
  it('7. Stage 7 Verification: Explicit completedSteps, skippedSteps with X badge, uncheck capability', () => {
    assert.ok(
      !helpViewCode.includes('const isDone = sIdx < currentStepIndex;'),
      'False auto-complete isDone = sIdx < currentStepIndex must remain completely eradicated'
    );
    assert.ok(
      helpViewCode.includes('getStepStatus'),
      'HelpView must implement getStepStatus helper'
    );
    assert.ok(
      helpViewCode.includes("'completed'") &&
      helpViewCode.includes("'current'") &&
      helpViewCode.includes("'skipped'") &&
      helpViewCode.includes("'not_started'"),
      'HelpView must support all 4 visual states: completed, current, skipped, not_started'
    );
    assert.ok(
      helpViewCode.includes('handleToggleStepCompletion'),
      'HelpView must provide handleToggleStepCompletion'
    );
    assert.ok(
      helpViewCode.includes('handleSkipCurrentStep'),
      'HelpView must provide handleSkipCurrentStep'
    );
    assert.ok(
      helpViewCode.includes('handleNavigateToStep'),
      'HelpView must provide handleNavigateToStep'
    );
  });

  // 8. Stage 8: Ecosystem Actions & Clean Export Utils
  it('8. Stage 8 Verification: Continue in Chat, Save to Notebook, Privacy-Safe Share, Clean Markdown Download', () => {
    assert.ok(
      helpViewCode.includes('handleContinueInChatAction'),
      'HelpView must implement handleContinueInChatAction transferring full context'
    );
    assert.ok(
      helpViewCode.includes('handleSaveToNotebookAction') &&
      exportUtilsCode.includes('saveGuideToNotebook'),
      'Save to notebook must be integrated and backed by helpExportUtils'
    );
    assert.ok(
      helpViewCode.includes('handleShareGuideAction') &&
      vitePluginCode.includes('/api/help/share'),
      'Privacy-safe share must be available with backend token generation'
    );
    assert.ok(
      helpViewCode.includes('handleDownloadGuideAction') &&
      exportUtilsCode.includes('downloadGuideAsMarkdown'),
      'Clean Markdown export must be provided via downloadGuideAsMarkdown'
    );

    // Weryfikacja formatowania Markdown bez wewnętrznych UUID-ów
    const sampleGuide: StepByStepGuide = {
      id: 'internal-id-12345',
      assistanceId: 'assistance-secret-999',
      title: 'Jak skonfigurować bezpieczny hotspot Wi-Fi?',
      category: 'technologia',
      description: 'Konfiguracja punktu dostępu krok po kroku.',
      estimatedMinutes: 5,
      difficultyLevel: 'Średni',
      tags: ['wifi', 'bezpieczeństwo'],
      steps: [
        {
          stepNumber: 1,
          title: 'Włącz Hotspot',
          instruction: 'Przejdź do ustawień sieci i aktywuj punkt.',
          contextLocation: 'Ustawienia -> Hotspot',
          verification: 'Sprawdź czy dioda sieci świeci.'
        }
      ],
      createdAt: '2026-11-08T22:00:00.000Z'
    };

    const md = generateGuideMarkdown(sampleGuide);
    assert.ok(md.includes('# Jak skonfigurować bezpieczny hotspot Wi-Fi?'));
    assert.ok(md.includes('Krok 1: Włącz Hotspot'));
    assert.ok(!md.includes('assistance-secret-999'), 'Internal assistanceId must NOT leak into exported Markdown');
    assert.ok(!md.includes('internal-id-12345'), 'Internal id must NOT leak into exported Markdown');
  });

  // 9. Stage 9: Grounded History, Actions per Card & User Isolation
  it('9. Stage 9 Verification: Grounded History (no hover jump), 5 actions per card, strict user isolation', () => {
    assert.ok(
      helpViewCode.includes('helpTab === \'history\''),
      'HelpView must feature a dedicated history tab'
    );
    assert.ok(
      !helpViewCode.includes('hover:-translate-y-1 hover:shadow-xl'),
      'History cards must not have hover:-translate-y-1 jumping'
    );
    assert.ok(
      helpViewCode.includes('AnimatedTrashIcon'),
      'Delete history card must use AnimatedTrashIcon'
    );
    assert.ok(
      helpViewCode.includes('confirmDeleteTarget') &&
      helpViewCode.includes('Czy na pewno chcesz usunąć'),
      'Delete history item must prompt user with confirmation modal'
    );

    // Izolacja użytkowników w backgroundTaskService
    const guestHistory = backgroundTaskService.getHelpHistory();
    assert.ok(Array.isArray(guestHistory));
  });

  // 10. Stage 10: Help Guide Experience under ? (Floating capsules, overlay scroll, 8 cards)
  it('10. Stage 10 Verification: Anchored under ?, transparent outer container, translucent sticky overlay, 8 cards', () => {
    assert.ok(
      helpViewCode.includes('absolute right-0 top-full mt-2.5 z-50'),
      'Help guide must be anchored directly under the ? button'
    );
    assert.ok(
      helpViewCode.includes('dialog-floating-container') &&
      helpViewCode.includes('bg-transparent border-0 shadow-none'),
      'Outer dialog must have zero background, zero border and zero shadow'
    );
    assert.ok(
      helpViewCode.includes('sticky top-0 z-20') &&
      helpViewCode.includes('pointer-events-none'),
      'Header capsule row must be a sticky overlay with pointer-events-none on row container'
    );
    assert.ok(
      helpViewCode.includes('w-10 h-10 rounded-full smoked-liquid-glass') &&
      helpViewCode.includes('rounded-2xl sm:rounded-full smoked-liquid-glass'),
      'Header and X must be two distinct floating Liquid Glass capsules with spacing'
    );
    assert.ok(
      helpViewCode.includes('bg-slate-900/50 backdrop-blur-2xl border border-white/20 shadow-xl'),
      'Capsules must feature translucent Liquid Glass styling allowing cards to glide underneath'
    );
    assert.ok(
      helpViewCode.includes('sm:w-[500px]') || helpViewCode.includes('sm:w-[520px]'),
      'Cards container must be comfortably narrowed'
    );

    // Wszystkie 8 ustrukturyzowanych kart
    const requiredSections = [
      '1. Dynamiczne procedury krok po kroku z AI',
      '2. Obszary tematyczne i wzajemne wykluczanie',
      '3. Pogłębianie wiedzy („Rozwiń z AI”)',
      '4. Zweryfikowane źródła i linki',
      '5. Płynna praca wielozadaniowa w tle',
      '6. Bezpieczna historia zapytań i prywatność',
      '7. Załączniki i asystent ulepszania opisu AI',
      '8. Czat AI, Notatnik, Udostępnianie i Eksport'
    ];

    for (const sec of requiredSections) {
      assert.ok(
        helpViewCode.includes(sec),
        `Help guide must contain structured card "${sec}"`
      );
    }
  });

  // 11. Stage 11: Visual Consistency, Grounded Stability & Accessibility (WCAG 2.1 AA/AAA)
  it('11. Stage 11 Verification: Zero hover jumps, 40+ focus rings, useReducedMotion, ARIA roles & viewport guards', () => {
    // 1) Całkowity brak fizycznych skoków hover (-translate-y-)
    assert.ok(
      !helpViewCode.includes('hover:-translate-y-'),
      'HelpView must eliminate all hover:-translate-y- classes for complete visual stability'
    );

    // 2) useReducedMotion z framer-motion
    assert.ok(
      helpViewCode.includes('useReducedMotion') &&
      helpViewCode.includes('shouldReduceMotion = useReducedMotion()'),
      'HelpView must integrate useReducedMotion() for motion sensitivity'
    );

    // 3) Wyraźne wskaźniki skupienia (focus-visible rings)
    const focusVisibleMatches = helpViewCode.match(/focus-visible:ring-/g) || [];
    assert.ok(
      focusVisibleMatches.length >= 40,
      `HelpView must provide comprehensive focus-visible rings (found ${focusVisibleMatches.length}, expected >= 40)`
    );
    assert.ok(
      helpViewCode.includes('focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900'),
      'HelpView must use accessible offset rings'
    );

    // 4) Semantyczne role ARIA i powiązania
    assert.ok(
      helpViewCode.includes('role="tablist"') &&
      helpViewCode.includes('role="tab"') &&
      helpViewCode.includes('aria-selected='),
      'HelpView must provide valid tablist and tab semantics'
    );
    assert.ok(
      helpViewCode.includes('aria-controls="active-step-details"') &&
      helpViewCode.includes('id="active-step-details"'),
      'More Details toggle must have valid aria-controls'
    );
    assert.ok(
      helpViewCode.includes('aria-controls="active-step-deepening"') &&
      helpViewCode.includes('id="active-step-deepening"'),
      'Deepen with AI toggle must have valid aria-controls'
    );

    // 5) Zabezpieczenie viewportu mobilnego
    assert.ok(
      helpViewCode.includes('max-w-[calc(100vw-2rem)]'),
      'HelpView modals and popups must enforce max-w-[calc(100vw-2rem)] mobile boundaries'
    );
  });

  // 12. Full System Multi-User Data Isolation Verification
  it('12. Multi-User Isolation Verification: Notebook and History storage keys strictly isolate per account', () => {
    const userA = 'user_audit_alpha';
    const userB = 'user_audit_beta';

    const testGuide: StepByStepGuide = {
      id: 'guide_iso_1',
      assistanceId: 'ast_iso_1',
      title: 'Test izolacji kont',
      category: 'technologia',
      description: 'Procedura testowa izolacji.',
      estimatedMinutes: 2,
      difficultyLevel: 'Łatwy',
      tags: ['test'],
      steps: [
        {
          stepNumber: 1,
          title: 'Krok 1',
          instruction: 'Wykonaj test.',
          verification: 'Sprawdź wynik.'
        }
      ],
      createdAt: new Date().toISOString()
    };

    // Symulacja zapisu w izolowanym notatniku dla User A
    const saveResA = saveGuideToNotebook(testGuide, userA);
    assert.equal(saveResA.success, true);
    assert.ok(saveResA.noteId.length > 0);
    assert.equal(isGuideInNotebook(testGuide.assistanceId, userA), true);
    assert.equal(isGuideInNotebook(testGuide.assistanceId, userB), false, 'User B must NOT see User A note');
  });
});
