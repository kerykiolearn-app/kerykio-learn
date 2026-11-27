import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Mock window & localStorage for Node test runner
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

import {
  buildUnifiedHistoryFeed,
  filterUnifiedHistoryItems,
  mergeSupportHistorySources,
  parseHistoryTimestampMs
} from '../src/utils/unifiedHistory.ts';
import { backgroundTaskService } from '../src/services/backgroundTaskService.ts';
import { SupportRecordStore } from '../src/services/supportRecordStore.ts';
import type { Conversation, StepByStepGuide, TechDiagnosis } from '../src/types/index.ts';

test('Unified History — STAGE 4: Normalizes and aggregates all 4 modules without duplicating records', () => {
  const conversations: Conversation[] = [
    {
      id: 'chat-101',
      userId: 'user-a',
      type: 'chat',
      title: 'Całki oznaczone',
      createdAt: '12.11.2026, 09:30',
      updatedAt: '2026-11-12T09:45:00.000Z',
      messages: [
        { id: 'm1', sender: 'user', text: 'Wyjaśnij całkę Riemanna.', timestamp: '09:30' },
        { id: 'm2', sender: 'assistant', text: 'Całka Riemanna sumuje pola prostokątów pod wykresem.', timestamp: '09:31' }
      ]
    },
    {
      id: 'tutor-202',
      userId: 'user-a',
      type: 'tutor',
      title: 'Powtórka z algebry liniowej',
      createdAt: '12.11.2026, 10:15',
      updatedAt: '2026-11-12T10:35:00.000Z',
      detectedSubject: 'Matematyka',
      detectedTopic: 'Macierze i wyznaczniki',
      metadata: { durationMinutes: 18, conversationEngineLabel: 'Kerykio Voice' },
      messages: [
        { id: 'tm1', sender: 'user', text: 'Pomóż z metodą Gaussa.', timestamp: '10:15' }
      ]
    }
  ];

  const helpGuide: StepByStepGuide = {
    id: 'guide-303',
    assistanceId: 'asst_303',
    userId: 'user-a',
    title: 'Wniosek o stypendium rektora',
    category: 'procedury',
    description: 'Kompletna procedura złożenia wniosku w USOSweb.',
    simplifiedExplanation: 'Przygotuj zaświadczenia i zatwierdź formularz w USOS.',
    createdAt: '2026-11-12T11:00:00.000Z',
    completedSteps: [0, 1],
    skippedSteps: [],
    steps: [
      { stepNumber: 1, title: 'Zaloguj się do USOS', instructions: 'Wejdź do panelu stypendialnego.', isCompleted: true },
      { stepNumber: 2, title: 'Dodaj osiągnięcia', instructions: 'Załącz skany dokumentów.', isCompleted: true },
      { stepNumber: 3, title: 'Wyślij formularz', instructions: 'Podpisz elektronicznie wniosek.' }
    ]
  };

  const supportDiag: TechDiagnosis = {
    id: 'diag_404',
    diagnosticId: 'diag_404',
    userId: 'user-a',
    shortTitle: 'Brak połączenia Wi-Fi po uśpieniu Windows 11',
    status: 'in_progress',
    query: 'Po wybudzeniu laptopa karta Wi-Fi nie widzi żadnych sieci.',
    category: 'internet',
    disclaimer: 'Zweryfikuj ustawienia zasilania karty.',
    contextFields: { deviceOrOs: 'Windows 11 24H2' },
    createdAt: '2026-11-12T12:15:00.000Z',
    updatedAt: '2026-11-12T12:20:00.000Z',
    possibleCauses: [
      {
        hypothesisId: 'hyp_1',
        cause: 'Agresywne oszczędzanie energii karty sieciowej',
        likelihood: 'wysokie',
        description: 'Sterownik nie wybudza modułu radiowego.',
        isFact: true
      },
      {
        hypothesisId: 'hyp_2',
        cause: 'Przestarzały sterownik Intel AX211',
        likelihood: 'srednie',
        description: 'Wymaga aktualizacji sterownika.'
      }
    ],
    safeSteps: [
      { stepNumber: 1, action: 'Odznacz wyłączanie karty dla oszczędzania energii', safetyNote: 'Bezpieczne ustawienie.' }
    ],
    howToVerify: 'Uśpij komputer na 2 minuty i sprawdź automatyczne połączenie.',
    preventionTips: ['Aktualizuj sterowniki Wi-Fi']
  };

  const feed = buildUnifiedHistoryFeed({
    conversations,
    helpHistory: [
      {
        id: 'guide-303',
        assistanceId: 'asst_303',
        timestamp: '12.11, 11:00',
        query: 'Jak złożyć wniosek o stypendium rektora na uczelni?',
        category: 'procedury',
        completed: false,
        guide: helpGuide
      }
    ],
    supportHistory: [
      {
        id: 'diag_404',
        title: supportDiag.shortTitle,
        timestamp: '12.11, 12:15',
        createdAt: supportDiag.createdAt,
        updatedAt: supportDiag.updatedAt,
        query: supportDiag.query,
        status: 'in_progress',
        completed: false,
        diagnosis: supportDiag
      }
    ],
    // Same record also returned by /api/support/saved -> must NOT duplicate!
    savedServerDiagnoses: [{ ...supportDiag, savedAt: '2026-11-12T12:25:00.000Z' }],
    currentOwnerId: 'user-a'
  });

  assert.equal(feed.counts.all, 4, 'Must aggregate 4 unique items without duplicate support record');
  assert.equal(feed.counts.chat, 1);
  assert.equal(feed.counts.tutor, 1);
  assert.equal(feed.counts.help, 1);
  assert.equal(feed.counts.support, 1);

  // Ordered newest first: support (12:20) -> help (11:00) -> tutor (10:35) -> chat (09:45)
  assert.deepEqual(
    feed.items.map((i) => i.module),
    ['support', 'help', 'tutor', 'chat']
  );

  const supportEntry = feed.items[0];
  assert.equal(supportEntry.recordId, 'diag_404');
  assert.equal(supportEntry.metadata.supportDeviceOrOs, 'Windows 11 24H2');
  assert.equal(supportEntry.metadata.supportStatusLabel, 'W trakcie naprawy');
  assert.ok(supportEntry.metadata.supportHypothesesSummary?.includes('2 hipotezy'));

  const helpEntry = feed.items[1];
  assert.equal(helpEntry.recordId, 'guide-303');
  assert.equal(helpEntry.canonicalId, 'asst_303');
  assert.equal(helpEntry.metadata.helpCategory, 'Procedury i wnioski');
  assert.equal(helpEntry.metadata.helpStatusLabel, 'W trakcie (2/3)');

  const bySupportFilter = filterUnifiedHistoryItems(feed.items, 'support', '');
  assert.equal(bySupportFilter.length, 1);
  assert.equal(bySupportFilter[0].uid, 'support:diag_404');

  const bySearchAcrossModules = filterUnifiedHistoryItems(feed.items, 'all', 'USOSweb');
  assert.equal(bySearchAcrossModules.length, 1);
  assert.equal(bySearchAcrossModules[0].module, 'help');
});

test('Unified History — STAGE 4: Strict owner isolation across users, guest & SupportRecordStore deletions', () => {
  const foreignConv: Conversation = {
    id: 'chat-foreign',
    userId: 'user-b',
    type: 'chat',
    title: 'Prywatny wątek usera B',
    createdAt: '12.11.2026, 08:00',
    updatedAt: '2026-11-12T08:00:00.000Z',
    messages: []
  };
  const ownedConv: Conversation = {
    id: 'chat-owned',
    userId: 'user-a',
    type: 'chat',
    title: 'Mój wątek usera A',
    createdAt: '12.11.2026, 09:00',
    updatedAt: '2026-11-12T09:00:00.000Z',
    messages: []
  };

  const feedForA = buildUnifiedHistoryFeed({
    conversations: [foreignConv, ownedConv],
    helpHistory: [],
    supportHistory: [],
    currentOwnerId: 'user-a'
  });
  assert.equal(feedForA.counts.all, 1);
  assert.equal(feedForA.items[0].recordId, 'chat-owned');

  const feedForGuest = buildUnifiedHistoryFeed({
    conversations: [foreignConv, ownedConv],
    helpHistory: [],
    supportHistory: [],
    currentOwnerId: 'guest'
  });
  assert.equal(feedForGuest.counts.all, 0, 'Guest must never see signed-in users records');

  // Backend SupportRecordStore deletion authorization check (403 for wrong owner)
  const store = new SupportRecordStore();
  const createdA = store.createRecord({
    caller: { authenticatedUserId: 'user-a' },
    diagnosticId: 'diag_sec_1',
    rawInput: { issueDescription: 'Błąd BSOD przy uruchamianiu gry', attachmentNames: [] },
    diagnosis: {
      id: 'diag_sec_1',
      query: 'Błąd BSOD przy uruchamianiu gry',
      category: 'komputer',
      disclaimer: 'Test',
      possibleCauses: [{ cause: 'Sterownik GPU', likelihood: 'wysokie', description: 'Awaria nvlddmkm.sys' }],
      safeSteps: [{ stepNumber: 1, action: 'Sprawdź dziennik zdarzeń', safetyNote: 'Bezpieczne' }],
      howToVerify: 'Uruchom test ponownie',
      preventionTips: []
    }
  });
  assert.equal(createdA.diagnosticId, 'diag_sec_1');

  const deniedDelete = store.deleteAuthorizedRecord('diag_sec_1', { authenticatedUserId: 'user-b' });
  assert.equal(deniedDelete.status, 'forbidden');

  const deniedClear = store.clearAuthorizedRecords({ authenticatedUserId: 'user-b' });
  assert.equal(deniedClear.status, 'ok');
  if (deniedClear.status === 'ok') {
    assert.equal(deniedClear.deletedCount, 0, 'Clearing by user B must delete 0 records belonging to user A');
  }

  const allowedDelete = store.deleteAuthorizedRecord('diag_sec_1', { authenticatedUserId: 'user-a' });
  assert.equal(allowedDelete.status, 'ok');

  assert.ok(parseHistoryTimestampMs('2026-11-12T10:00:00.000Z') > 0);
  assert.ok(parseHistoryTimestampMs('12.11, 14:30') > 0);
  assert.equal(mergeSupportHistorySources([], [], 'user-a').length, 0);
});

test('Unified History — STAGE 4: Source contracts for open navigation, backgroundTaskService & Delete All scope', () => {
  assert.equal(typeof backgroundTaskService.openHelpHistoryGuide, 'function');
  assert.equal(typeof backgroundTaskService.openSupportHistoryDiagnosis, 'function');

  const fullHistorySrc = fs.readFileSync(path.resolve('src/components/history/FullHistoryView.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  const pluginSrc = fs.readFileSync(path.resolve('viteKerykioPlugin.ts'), 'utf8');

  assert.ok(fullHistorySrc.includes('buildUnifiedHistoryFeed'));
  assert.ok(fullHistorySrc.includes('Wsparcie techniczne'));
  assert.ok(fullHistorySrc.includes('Pomoc'));
  assert.ok(fullHistorySrc.includes('onOpenHelpHistory'));
  assert.ok(fullHistorySrc.includes('onOpenSupportHistory'));

  assert.ok(appSrc.includes('handleClearAllUnifiedHistory'));
  assert.ok(appSrc.includes('handleOpenHelpHistory'));
  assert.ok(appSrc.includes('handleOpenSupportHistory'));

  assert.ok(pluginSrc.includes("cleanPath === '/api/support/records' && req.method === 'DELETE'"));
  assert.ok(pluginSrc.includes("cleanPath.startsWith('/api/support/records/') && req.method === 'DELETE'"));
});

test('Unified History — STAGE 5: FloatingCapsuleNav module filters matching Learning Menu style & animations', () => {
  const fullHistorySrc = fs.readFileSync(path.resolve('src/components/history/FullHistoryView.tsx'), 'utf8');
  const floatingNavSrc = fs.readFileSync(path.resolve('src/components/common/FloatingCapsuleNav.tsx'), 'utf8');

  // All 5 filters present in structured config
  assert.ok(fullHistorySrc.includes('HISTORY_FILTER_LABELS'));
  assert.ok(fullHistorySrc.includes("all: 'Wszystkie'"));
  assert.ok(fullHistorySrc.includes("chat: 'Czat AI'"));
  assert.ok(fullHistorySrc.includes("tutor: 'Tutor Maya'"));
  assert.ok(fullHistorySrc.includes("help: 'Pomoc'"));
  assert.ok(fullHistorySrc.includes("support: 'Wsparcie techniczne'"));

  // Reuses FloatingCapsuleNav inside isolated LayoutGroup + hover icon animations matching LearningView
  assert.ok(fullHistorySrc.includes('<LayoutGroup id="history-filter-nav">'));
  assert.ok(fullHistorySrc.includes('<FloatingCapsuleNav<HistoryFilterId>'));
  assert.ok(fullHistorySrc.includes('history-module-capsule-nav-pill'));
  assert.ok(fullHistorySrc.includes('AnimatedTutorMayaIcon'));

  // Floating overlay header (no shrink-0 block clipping scrolled cards underneath) + full-height scroll main
  assert.ok(fullHistorySrc.includes('<header className="absolute top-0 left-0 right-0 z-30'));
  assert.ok(!fullHistorySrc.includes('<header className="shrink-0'));
  assert.ok(fullHistorySrc.includes('className="h-full w-full overflow-y-auto'));

  // Search magnifier hover animation & high-perf card grid without 75-node Framer layout thrash
  assert.ok(fullHistorySrc.includes('isSearchHovered'));
  assert.ok(fullHistorySrc.includes('history-card-surface'));

  // Accessible tablist/tab semantics + keyboard navigation inside FloatingCapsuleNav & tabpanel
  assert.ok(floatingNavSrc.includes('role="tablist"'));
  assert.ok(floatingNavSrc.includes('role="tab"'));
  assert.ok(floatingNavSrc.includes("e.key === 'ArrowRight'"));
  assert.ok(fullHistorySrc.includes('role="tabpanel"'));
  assert.ok(fullHistorySrc.includes('controlsId="unified-history-tabpanel"'));

  // No heavy gradients or neon outer glows in FullHistoryView filters
  assert.ok(!fullHistorySrc.includes('shadow-[0_0_14px_rgba('));
  assert.ok(!fullHistorySrc.includes('from-indigo-500/30 to-purple-500/30'));
});

test('Unified History — STAGE 6: Clickable expandable cards with stationary header, inner tile scroll & borderless bottom controls', () => {
  const fullHistorySrc = fs.readFileSync(path.resolve('src/components/history/FullHistoryView.tsx'), 'utf8');

  // Podgląd button removed; full card is clickable & keyboard accessible
  assert.ok(!fullHistorySrc.includes('<span>Podgląd</span>'));
  assert.ok(!fullHistorySrc.includes('Rozwiń podgląd'));
  assert.ok(fullHistorySrc.includes('toggleCardExpanded'));
  assert.ok(fullHistorySrc.includes('aria-expanded={isExpanded}'));

  // Grounded equal-height cards with items-stretch grid, slim borderless header, and bounded scrollable tiles fading smoothly
  assert.ok(fullHistorySrc.includes('md:grid-cols-2 gap-3.5 items-stretch'));
  assert.ok(fullHistorySrc.includes('h-full rounded-3xl'));
  assert.ok(fullHistorySrc.includes('relative mt-auto'));
  assert.ok(!fullHistorySrc.includes('sticky top-[104px]'));
  assert.ok(!fullHistorySrc.includes('history-card-header-frosted'));
  assert.ok(fullHistorySrc.includes('max-h-[270px] sm:max-h-[300px] overflow-y-auto'));
  assert.ok(fullHistorySrc.includes('history-card-scroll-mask'));

  // Bottom counter + Otwórz float transparently without background bar or border
  assert.ok(fullHistorySrc.includes('bg-transparent border-0 shadow-none'));
  assert.ok(!fullHistorySrc.includes('border-t border-white/10 mt-3'));

  // Compact expanded search bar & always-present close X button when expanded
  assert.ok(fullHistorySrc.includes('sm:w-[216px]'));
  assert.ok(fullHistorySrc.includes('handleCloseSearch'));
  assert.ok(fullHistorySrc.includes('aria-label="Zamknij wyszukiwanie"'));
});

test('Unified History — STAGE 7: Icon-only Open action without permanent text & discreet floating bottom metadata', () => {
  const fullHistorySrc = fs.readFileSync(path.resolve('src/components/history/FullHistoryView.tsx'), 'utf8');

  // Icon-only ArrowUpRight Open action without static "Otwórz" span label, zero background/border
  assert.ok(!fullHistorySrc.includes('<span>Otwórz</span>'));
  assert.ok(fullHistorySrc.includes('<ArrowUpRight'));
  assert.ok(fullHistorySrc.includes('aria-label={`Otwórz: ${item.title}`}'));
  assert.ok(fullHistorySrc.includes('w-7 h-7 rounded-full bg-transparent border-0 shadow-none'));

  // Discreet single-line bottom metadata floating without wrapping over scrolling tiles
  assert.ok(fullHistorySrc.includes('whitespace-nowrap'));
  assert.ok(fullHistorySrc.includes('pointer-events-none'));
});

test('Unified History — STAGE 8: MotionConfig, prefersReducedMotion, keyboard focus & mobile overflow safeguards', () => {
  const fullHistorySrc = fs.readFileSync(path.resolve('src/components/history/FullHistoryView.tsx'), 'utf8');
  const animatedIconsSrc = fs.readFileSync(path.resolve('src/components/common/AnimatedNavIcons.tsx'), 'utf8');

  // Reduced motion compliance in FullHistoryView & AnimatedTrashIcon
  assert.ok(fullHistorySrc.includes('<MotionConfig reducedMotion="user">'));
  assert.ok(fullHistorySrc.includes('prefersReducedMotion'));
  assert.ok(fullHistorySrc.includes('motion-reduce:transition-none'));
  assert.ok(animatedIconsSrc.includes('prefersReducedMotion') && animatedIconsSrc.includes('motion-reduce:transform-none'));

  // Search focus return on Escape, accessible modal & mobile horizontal overflow guard
  assert.ok(fullHistorySrc.includes('searchButtonRef.current?.focus()'));
  assert.ok(fullHistorySrc.includes('aria-describedby="full-history-delete-desc"'));
  assert.ok(fullHistorySrc.includes('overflow-y-auto overflow-x-hidden'));
});
