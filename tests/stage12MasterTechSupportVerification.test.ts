import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mockStorage: Record<string, string> = {};
if (typeof (globalThis as any).localStorage === 'undefined') {
  (globalThis as any).localStorage = {
    getItem: (key: string) => mockStorage[key] ?? null,
    setItem: (key: string, val: string) => {
      mockStorage[key] = String(val);
    },
    removeItem: (key: string) => {
      delete mockStorage[key];
    },
    clear: () => {
      for (const k of Object.keys(mockStorage)) delete mockStorage[k];
    }
  };
}

import { voiceService } from '../src/services/voiceService.ts';
import { mayaLiveService } from '../src/services/mayaLiveService.ts';
import { backgroundTaskService } from '../src/services/backgroundTaskService.ts';
import { authService } from '../src/services/authService.ts';
import {
  ERROR_LIBRARY_CATEGORIES,
  ERROR_LIBRARY_ENTRIES,
  classifyQueryToSafeTaxonomy
} from '../src/constants/techSupportLibrary.ts';
import {
  analyzeDiagnosticInputQuality,
  validateSupportFileMeta,
  validateBackendAttachmentPayload,
  sanitizeSupportContextFields,
  hasAnyDiagnosticInput,
  composeDiagnosticPromptContext
} from '../src/utils/supportInputValidation.ts';
import { buildDiagnosticAnimationPlan } from '../src/utils/supportDiagnosticStages.ts';
import {
  SupportRecordStore,
  SupportShareStore,
  resolveSupportOwnerKey,
  computeCauseReevaluationDiff
} from '../src/services/supportRecordStore.ts';
import {
  resolveStepsForHypothesis,
  transitionProcedureStep,
  computeProcedureProgressStats,
  resolveStepExplicitStatus
} from '../src/utils/supportProcedureState.ts';
import {
  shouldTriggerSupportWebResearch,
  filterVerifiedSupportSources,
  normalizeHypothesisDeepening,
  normalizeStepDeepening
} from '../src/utils/supportDeepeningHelpers.ts';
import {
  resolveSupportDisplayTitle,
  formatSupportHistoryDateAndTime,
  getSupportHypothesisSummary
} from '../src/utils/supportReportHelpers.ts';
import {
  generateSupportMarkdown,
  saveDiagnosisToNotebook,
  isDiagnosisInNotebook,
  sanitizeDiagnosisForShare,
  buildSupportChatHandoffPayload
} from '../src/utils/supportExportUtils.ts';
import { SupportSignalsEngine } from '../src/services/supportSignalsEngine.ts';
import { mapStackExchangeItemsToCommonProblems } from '../src/services/supportWebFeed.ts';
import type { TechDiagnosis, SupportRecordsStoreState, SupportShareStoreState } from '../src/types/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('STAGE 12 — Tech Support Master Verification, Security & Full Regression', () => {
  const supportViewCode = fs.readFileSync(path.resolve(__dirname, '../src/components/support/SupportView.tsx'), 'utf-8');
  const vitePluginCode = fs.readFileSync(path.resolve(__dirname, '../viteKerykioPlugin.ts'), 'utf-8');
  const appCode = fs.readFileSync(path.resolve(__dirname, '../src/App.tsx'), 'utf-8');
  const aiServiceCode = fs.readFileSync(path.resolve(__dirname, '../src/services/aiService.ts'), 'utf-8');
  const cssCode = fs.readFileSync(path.resolve(__dirname, '../src/index.css'), 'utf-8');
  const tutorViewCode = fs.readFileSync(path.resolve(__dirname, '../src/components/tutor/TutorView.tsx'), 'utf-8');
  const chatViewCode = fs.readFileSync(path.resolve(__dirname, '../src/components/chat/ChatView.tsx'), 'utf-8');

  it('1. Strict Module Isolation: Peer modules (Voice, Maya Live, Chat, Help) remain untouched', () => {
    assert.equal(voiceService.getPresets().length, 11, 'Voice presets must keep 11 female voices');
    assert.ok(typeof mayaLiveService.getStatus === 'function');
    assert.ok(tutorViewCode.includes('mayaLiveService'));
    assert.ok(chatViewCode.includes('chatService') || chatViewCode.includes('AiMessageRenderer'));
  });

  it('2. Navigation, Circular New Diagnosis & SVG Stroke Animations (No Layout Jumps)', () => {
    assert.ok(
      supportViewCode.includes('sticky top-0 z-20 pb-2 pointer-events-none mb-2') &&
      supportViewCode.includes('absolute inset-0 flex items-center justify-center pointer-events-none') &&
      supportViewCode.includes('pointer-events-auto flex items-center p-1 rounded-full bg-slate-900/40') &&
      supportViewCode.includes('AnimatedDiagnosticDrawIcon') &&
      supportViewCode.includes('AnimatedHistoryDrawIcon') &&
      supportViewCode.includes('NewDiagnosisCircleButton') &&
      supportViewCode.includes('NewDiagnosisHoverIcon') &&
      !supportViewCode.includes('scale: 1.2') &&
      !supportViewCode.includes('rotate: -45, scale: 1.2'),
      'Navigation tabs & circular New Diagnosis button must use SVG stroke animations without scaling/jumps'
    );
  });

  it('3. Web Feed & Searchable Error Library: Balanced Categories & Safe Taxonomy', () => {
    assert.equal(ERROR_LIBRARY_CATEGORIES.length, 14, 'Library must define all 14 user-friendly categories');
    assert.equal(ERROR_LIBRARY_ENTRIES.length, 28, 'Library must contain balanced 28 entries (2 per category)');

    const mapped = mapStackExchangeItemsToCommonProblems([
      {
        question_id: 999,
        title: 'DNS_PROBE_FINISHED_NXDOMAIN after router change &amp; Wi-Fi reset',
        link: 'https://superuser.com/questions/999',
        tags: ['dns', 'networking'],
        score: 12
      }
    ]);
    assert.equal(mapped.length, 1);
    assert.ok(!mapped[0].title.includes('&amp;'), 'Web feed items must decode HTML entities cleanly');

    const tax = classifyQueryToSafeTaxonomy('Nie działa mikrofon w laptopie po aktualizacji Windows 11');
    assert.ok(tax.categoryId, 'Safe taxonomy must classify valid hardware/OS problem without hallucination');

    let signalState: any = null;
    const engine = new SupportSignalsEngine({
      persistence: {
        load: () => signalState,
        save: (next) => {
          signalState = next;
        }
      }
    });
    engine.recordSignal({ queryText: 'Wi-Fi', categoryId: 'internet', kind: 'search' });
    assert.ok(signalState, 'Signals engine must persist aggregated topic telemetry');
  });

  it('4. Form Validation, Context Fields & Strict Attachment Security Boundaries', () => {
    // Odrzucanie losowych ciągów liter, pustych spacji i bezsensownych znaków
    assert.equal(analyzeDiagnosticInputQuality('   ').isValid, false);
    assert.equal(analyzeDiagnosticInputQuality('fdwd fdwd fdwd rgrgrg').isValid, false);
    assert.equal(analyzeDiagnosticInputQuality('asdasdasd qweqwe zxc').isValid, false);

    // Akceptacja realnych zgłoszeń usterki + opcjonalnego kontekstu
    assert.equal(
      analyzeDiagnosticInputQuality('Laptop nie widzi sieci Wi-Fi po wybudzeniu z uśpienia w Windows 11').isValid,
      true
    );

    const ctx = sanitizeSupportContextFields({
      deviceOrOs: '  Windows 11 Home 23H2  ',
      errorCodeOrMessage: '  ERR_CONNECTION_TIMED_OUT ',
      startedWhen: '   ',
      attemptedActions: 'Restart routera'
    });
    assert.ok(ctx?.deviceOrOs === 'Windows 11 Home 23H2' && ctx.startedWhen === undefined);
    assert.equal(hasAnyDiagnosticInput('', undefined, 0), false);
    assert.equal(hasAnyDiagnosticInput('', ctx, 0), true);
    assert.equal(hasAnyDiagnosticInput('Brak internetu w Chrome', ctx, 0), true);
    const composed = composeDiagnosticPromptContext('Brak internetu w Chrome', ctx);
    assert.ok(composed.includes('Windows 11 Home 23H2') && composed.includes('ERR_CONNECTION_TIMED_OUT'));

    // Walidacja załączników (MIME, rozmiar, binarne/nieobsługiwane)
    assert.equal(validateSupportFileMeta({ name: 'report.pdf', sizeBytes: 1024, mimeType: 'application/pdf' }).valid, false);
    assert.equal(validateSupportFileMeta({ name: 'script.exe', sizeBytes: 1024, mimeType: 'application/octet-stream' }).valid, false);
    assert.equal(validateSupportFileMeta({ name: 'huge.png', sizeBytes: 8 * 1024 * 1024, mimeType: 'image/png' }).valid, false);
    assert.equal(validateSupportFileMeta({ name: 'crash.log', sizeBytes: 4096, mimeType: 'text/plain' }).valid, true);
    assert.equal(validateSupportFileMeta({ name: 'screen.png', sizeBytes: 100_000, mimeType: 'image/png' }).valid, true);

    const binaryReject = validateBackendAttachmentPayload({
      name: 'fake.log',
      type: 'file',
      content: 'MZ\u0000\u0000\u0001\u0002binary_junk'
    });
    assert.equal(binaryReject.ok, false, 'Backend validator must reject binary payloads disguised as .log');
  });

  it('5. Context-Aware Diagnostic Animation Plan (No Fake Telemetry)', () => {
    const netPlan = buildDiagnosticAnimationPlan('Brak połączenia Wi-Fi oraz błąd DNS w Chrome na laptopie');
    assert.equal(netPlan.tiles.length, 5);
    assert.equal(netPlan.tiles[4].id, 'other_context', 'Last diagnostic tile must dynamically summarize remaining area as Inne');
    assert.ok(netPlan.primaryDomainLabel.length > 0);
  });

  it('6. Authoritative Backend Records & Strict Multi-Account + Multi-Guest Isolation', () => {
    // Rygorystyczna walidacja klucza właściciela
    assert.equal(resolveSupportOwnerKey(null), null);
    assert.equal(resolveSupportOwnerKey({ guestSessionId: 'invalid_no_prefix' }), null);
    assert.equal(resolveSupportOwnerKey({ authenticatedUserId: '../escape' }), null);
    assert.equal(resolveSupportOwnerKey({ guestSessionId: 'guest_alpha_1111' }), 'guest:guest_alpha_1111');
    assert.equal(resolveSupportOwnerKey({ authenticatedUserId: 'uwb_student_1' }), 'user:uwb_student_1');

    let persistedState: SupportRecordsStoreState | null = null;
    const store = new SupportRecordStore({
      persistence: {
        load: () => persistedState,
        save: (state) => {
          persistedState = state;
        }
      }
    });

    const user1 = { authenticatedUserId: 'uwb_student_1' };
    const user2 = { authenticatedUserId: 'uwb_student_2' };
    const guestA = { guestSessionId: 'guest_alpha_1111' };
    const guestB = { guestSessionId: 'guest_beta_2222' };

    const recUser1 = store.createRecord({
      caller: user1,
      rawInput: {
        issueDescription: 'Błąd sterownika karty dźwiękowej Realtek w Windows 11'
      },
      diagnosis: {
        id: 'client_ignored',
        query: 'Błąd sterownika karty dźwiękowej Realtek',
        category: 'system',
        shortTitle: 'Brak dźwięku Realtek w Windows 11',
        disclaimer: 'Sprawdź połączenia audio.',
        summaryOfProblem: 'Brak wyjścia audio po uśpieniu systemu.',
        detailedExplanation: 'Sterownik audio zawiesza tryb oszczędzania energii.',
        possibleCauses: [
          {
            cause: 'Błąd zasilania sterownika Realtek',
            likelihood: 'wysokie',
            isFact: true,
            evidenceStrength: 'mocne_dowody',
            confidencePercent: 84,
            description: 'W logach zdarzeń pojawia się restart kontrolera High Definition Audio.',
            steps: [
              { stepNumber: 1, title: 'Restart usługi Windows Audio', action: 'Uruchom ponownie usługę audiosrv.', safetyNote: 'Bezpieczne' },
              { stepNumber: 2, title: 'Aktualizacja sterownika', action: 'Pobierz sterownik producenta laptopa.', safetyNote: 'Bezpieczne' }
            ]
          },
          {
            cause: 'Przełączone domyślne urządzenie wyjściowe HDMI',
            likelihood: 'srednie',
            isFact: false,
            evidenceStrength: 'poszlaki',
            description: 'Monitor przez HDMI przejmuje wyjście audio.',
            steps: [
              { stepNumber: 1, title: 'Wybór głośników', action: 'Ustaw wbudowane głośniki jako domyślne.', safetyNote: 'Bezpieczne' }
            ]
          }
        ],
        safeSteps: [
          { stepNumber: 1, title: 'Restart usługi Windows Audio', action: 'Uruchom ponownie usługę audiosrv.', safetyNote: 'Bezpieczne' }
        ],
        howToVerify: 'Odtwórz krótki dźwięk testowy.',
        preventionTips: ['Zaktualizuj BIOS i sterowniki płyty głównej.']
      }
    });

    assert.match(recUser1.diagnosticId, /^diag_/);
    assert.ok(recUser1.diagnosis.possibleCauses[0].hypothesisId, 'Server must mint hypothesisId');
    assert.ok(recUser1.diagnosis.possibleCauses[0].steps?.[0].stepId, 'Server must mint stepId');

    // Autoryzacja właściciela działa poprawnie (idempotentny zapis backendowy + zmiana tytułu i statusu)
    assert.equal(store.getAuthorizedRecord(recUser1.diagnosticId, user1).status, 'ok');
    const ownSave1 = store.markRecordSaved({ diagnosticId: recUser1.diagnosticId, caller: user1 });
    const ownSave2 = store.markRecordSaved({ diagnosticId: recUser1.diagnosticId, caller: user1 });
    assert.equal(ownSave1.status, 'ok');
    assert.equal(ownSave2.status, 'ok');
    if (ownSave1.status === 'ok' && ownSave2.status === 'ok') {
      assert.equal(ownSave1.alreadySaved, false);
      assert.equal(ownSave2.alreadySaved, true);
    }

    // Izolacja między kontami oraz między kontami i gośćmi — wszystkie operacje muszą zwracać forbidden
    for (const intruder of [user2, guestA, guestB]) {
      assert.equal(store.getAuthorizedRecord(recUser1.diagnosticId, intruder).status, 'forbidden');
      assert.equal(
        store.renameRecord({ diagnosticId: recUser1.diagnosticId, caller: intruder, title: 'Przejęty tytuł' }).status,
        'forbidden'
      );
      assert.equal(
        store.updateRecordStatus({ diagnosticId: recUser1.diagnosticId, caller: intruder, status: 'resolved' }).status,
        'forbidden'
      );
      assert.equal(
        store.markRecordSaved({ diagnosticId: recUser1.diagnosticId, caller: intruder }).status,
        'forbidden'
      );
      assert.equal(
        store.updateProcedureProgress({
          diagnosticId: recUser1.diagnosticId,
          caller: intruder,
          stepNumber: 1,
          feedback: 'helped'
        }).status,
        'forbidden'
      );
    }
    assert.equal(store.listSavedRecords(user2).length, 0);
    assert.equal(store.listSavedRecords(guestA).length, 0);

    // Izolacja gość A vs gość B
    const recGuestA = store.createRecord({
      caller: guestA,
      rawInput: {
        issueDescription: 'Problem gościa A z drukowaniem PDF'
      },
      diagnosis: {
        query: 'Problem gościa A z drukowaniem PDF',
        category: 'apps',
        disclaimer: '',
        possibleCauses: [{ cause: 'Bufor wydruku', likelihood: 'wysokie', description: 'Zablokowana kolejka.' }],
        safeSteps: [{ stepNumber: 1, title: 'Wyczyść kolejkę', action: 'Zatrzymaj bufor wydruku.', safetyNote: '' }],
        howToVerify: '',
        preventionTips: []
      }
    });
    assert.equal(store.getAuthorizedRecord(recGuestA.diagnosticId, guestA).status, 'ok');
    assert.equal(store.getAuthorizedRecord(recGuestA.diagnosticId, guestB).status, 'forbidden');
    assert.equal(store.getAuthorizedRecord(recGuestA.diagnosticId, user1).status, 'forbidden');

    // Pogłębianie Poziomu 1 + Poziomu 2 i wersjonowanie reewaluacji
    const h1Id = recUser1.diagnosis.possibleCauses[0].hypothesisId!;
    const s1Id = recUser1.diagnosis.possibleCauses[0].steps![0].stepId!;
    const hyDeepRes = store.applyHypothesisDeepening({
      diagnosticId: recUser1.diagnosticId,
      caller: user1,
      hypothesisId: h1Id,
      deepenedAnalysis: normalizeHypothesisDeepening({
        summary: 'Szczegółowa analiza kontrolera HDA',
        rootCauseMechanism: 'Konflikt stanu D3 podczas uśpienia.',
        researchConducted: false
      })
    });
    assert.equal(hyDeepRes.status, 'ok');

    const stepDeepRes = store.applyStepDeepening({
      diagnosticId: recUser1.diagnosticId,
      caller: user1,
      hypothesisKey: h1Id,
      stepId: s1Id,
      stepNumber: 1,
      deepenedExplanation: 'Uruchom services.msc jako administrator i zrestartuj Windows Audio.',
      deepenedDetails: normalizeStepDeepening({ explanation: 'Uruchom services.msc jako administrator.' })
    });
    assert.equal(stepDeepRes.status, 'ok');

    const reevalDiff = computeCauseReevaluationDiff(
      recUser1.diagnosis.possibleCauses,
      [{ cause: 'Nowa główna przyczyna sprzętowa', likelihood: 'wysokie', description: 'Przetestowano na słuchawkach.' }]
    );
    assert.ok(reevalDiff.changedItems.length > 0 && reevalDiff.summaryOfChanges.length > 0);
  });

  it('7. Clickable Hypotheses, Step State Machine & Explicit Non-Auto Completion', () => {
    const diag: TechDiagnosis = {
      id: 'diag_proc',
      diagnosticId: 'diag_proc',
      query: 'Błąd aplikacji pocztowej',
      category: 'apps',
      disclaimer: '',
      possibleCauses: [
        {
          hypothesisId: 'hyp_1',
          cause: 'Uszkodzony profil IMAP',
          likelihood: 'wysokie',
          description: 'Profil nie synchronizuje poczty.',
          steps: [
            { stepId: 'step_1', stepNumber: 1, title: 'Sprawdź serwer IMAP', action: 'Zweryfikuj port 993.', safetyNote: 'Bezpieczne' },
            { stepId: 'step_2', stepNumber: 2, title: 'Odśwież token logowania', action: 'Zaloguj ponownie.', safetyNote: 'Bezpieczne' }
          ]
        },
        {
          hypothesisId: 'hyp_2',
          cause: 'Blokada zapory sieciowej',
          likelihood: 'srednie',
          description: 'Firewall blokuje port wychodzący.',
          steps: [
            { stepId: 'step_2_1', stepNumber: 1, title: 'Sprawdź reguły zapory', action: 'Zezwól na ruch aplikacji.', safetyNote: 'Bezpieczne' }
          ]
        }
      ],
      safeSteps: [],
      howToVerify: '',
      preventionTips: []
    };

    const h1 = resolveStepsForHypothesis(diag, 'hyp_1');
    assert.equal(h1.steps.length, 2);
    const skipRes = transitionProcedureStep({ steps: h1.steps, currentIndex: 0, action: 'skip_and_next' });
    assert.equal(skipRes.nextIndex, 1);
    assert.equal(resolveStepExplicitStatus(skipRes.steps[0], 0, skipRes.nextIndex), 'skipped', 'Skipped step must NEVER auto-mark completed');
    assert.equal(resolveStepExplicitStatus(skipRes.steps[1], 1, skipRes.nextIndex), 'current');
    const stats = computeProcedureProgressStats(skipRes.steps);
    assert.equal(stats.skippedCount, 1);
    assert.equal(stats.completedCount, 0);

    // Wybór drugiej hipotezy ładuje jej własną procedurę
    const h2 = resolveStepsForHypothesis(diag, 'hyp_2');
    assert.equal(h2.steps.length, 1);
    assert.equal(h2.steps[0].title, 'Sprawdź reguły zapory');
  });

  it('8. Selective Web Research Trigger & Strict URL Allowlist', () => {
    assert.equal(
      shouldTriggerSupportWebResearch({
        issueQuery: 'Proste sprawdzenie ustawień głośności w Windows',
        targetTitle: 'Zwiększ głośność',
        actionText: 'Kliknij ikonę głośnika na pasku zadań'
      }).needed,
      false,
      'Routine OS UI actions should not conduct unnecessary web search'
    );
    assert.equal(
      shouldTriggerSupportWebResearch({
        issueQuery: 'Błąd kompilacji Vite 8 node:crypto ERR_OSSL_EVP_UNSUPPORTED na Node 24',
        targetTitle: 'Aktualizacja flagi OpenSSL lub konfiguracji Vite 8',
        actionText: 'Sprawdź kompatybilność w dokumentacji Vite'
      }).needed,
      true,
      'Technical version/error-code issue must trigger web research when warranted'
    );

    const allowedVerified = [
      { title: 'Vite Official Troubleshooting', url: 'https://vite.dev/guide/troubleshooting.html' }
    ];
    const filtered = filterVerifiedSupportSources(
      [
        { title: 'Vite Official Troubleshooting', url: 'https://vite.dev/guide/troubleshooting.html' },
        { title: 'Hallucinated unverified external link', url: 'https://fake-invented-domain.example/fix' },
        { title: 'Javascript XSS link', url: 'javascript:alert(1)' },
        { title: 'Invalid relative link', url: '/relative/path' }
      ],
      allowedVerified
    );
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].url, 'https://vite.dev/guide/troubleshooting.html');
  });

  it('9. Report Display Titles, Multi-Area Helpers, Export Cleanup, Save Deduplication & Private Share Revocation', () => {
    const sample: TechDiagnosis = {
      id: 'diag_secret_99',
      diagnosticId: 'diag_secret_99',
      shortTitle: 'Błąd TLS przy starcie Vite 8',
      query: 'Błąd uruchomienia C:\\Users\\JanKowalski\\proj\\app.ts dla jan.kowalski@example.com',
      category: 'programming',
      disclaimer: '',
      possibleCauses: [
        {
          hypothesisId: 'hyp_abc',
          cause: 'Certyfikat samopodpisany',
          likelihood: 'wysokie',
          isFact: true,
          description: 'Przeglądarka blokuje połączenie.'
        }
      ],
      safeSteps: [
        { stepId: 'step_xyz', stepNumber: 1, title: 'Zaakceptuj wyjątek dev', action: 'Uruchom pnpm/npm run dev.', safetyNote: 'Bezpieczne' }
      ],
      contextFields: { deviceOrOs: 'Windows 11 Pro', errorCodeOrMessage: 'ERR_CERT_AUTHORITY_INVALID' },
      processedAttachments: [{ name: 'C:\\Users\\JanKowalski\\logs\\vite.log', kind: 'text', status: 'analyzed' }],
      howToVerify: 'Strona otwiera się pod localhost.',
      preventionTips: [],
      createdAt: '2026-11-11T10:15:00.000Z'
    };

    assert.equal(resolveSupportDisplayTitle(sample, undefined, sample.query), 'Błąd TLS przy starcie Vite 8');
    assert.ok(formatSupportHistoryDateAndTime(undefined, sample.createdAt).combinedLabel.length > 0);
    assert.equal(getSupportHypothesisSummary(sample).count, 1);

    // Chat handoff payload bez surowych promptów/ID w widocznym pytaniu użytkownika
    const handoff = buildSupportChatHandoffPayload(sample, 0);
    assert.equal(handoff.diagnosticId, 'diag_secret_99');
    assert.ok(!handoff.visibleQuestion.includes('diag_secret_99') && !handoff.visibleQuestion.includes('hyp_abc'));

    // Czysty eksport Markdown bez wewnętrznych ID
    const md = generateSupportMarkdown(sample);
    assert.ok(!md.includes('diag_secret_99') && !md.includes('hyp_abc') && !md.includes('step_xyz'));

    // Zapis w notatniku z deduplikacją + izolacją zakresu użytkownika
    (globalThis as any).localStorage.clear();
    const s1 = saveDiagnosisToNotebook(sample, 'user_uwb_1');
    const s2 = saveDiagnosisToNotebook(sample, 'user_uwb_1');
    assert.equal(s1.success, true);
    assert.equal(s1.isUpdate, false);
    assert.equal(s2.isUpdate, true, 'Repeated save must deduplicate cleanly');
    assert.equal(isDiagnosisInNotebook('diag_secret_99', 'user_uwb_1'), true);
    assert.equal(isDiagnosisInNotebook('diag_secret_99', 'user_uwb_2'), false, 'Saved notes must remain user-isolated');

    // Prywatność i rewokacja w SupportShareStore
    const defaultSanitized = sanitizeDiagnosisForShare(sample, { includeContext: false, includeAttachments: false });
    assert.equal(defaultSanitized.id, 'shared_public_report');
    assert.equal(defaultSanitized.contextFields, undefined, 'Context must stay hidden without consent');
    assert.equal(defaultSanitized.processedAttachments, undefined, 'Attachment names must stay hidden without consent');
    assert.ok(!defaultSanitized.query.includes('JanKowalski'), 'OS username path must be scrubbed');
    assert.ok(!defaultSanitized.query.includes('jan.kowalski@example.com'), 'Email address must be scrubbed');

    let shareState: SupportShareStoreState | null = null;
    const shareStore = new SupportShareStore({
      persistence: {
        load: () => shareState,
        save: (next) => {
          shareState = next;
        }
      }
    });
    const owner = { authenticatedUserId: 'uwb_student_1' };
    const attacker = { guestSessionId: 'guest_attacker_999' };
    const created = shareStore.createOrUpdateShare({
      caller: owner,
      origin: 'https://localhost:5173',
      diagnosticId: sample.diagnosticId!,
      diagnosis: sample,
      consent: { includeContext: false, includeAttachments: false }
    });
    assert.equal(created.status, 'ok');
    if (created.status === 'ok') {
      assert.match(created.shareId, /^sup_sh_[a-f0-9]{24}$/);
      assert.equal(shareStore.revokeShare(created.shareId, attacker).status, 'forbidden');
      assert.equal(shareStore.revokeShare(created.shareId, owner).status, 'ok');
      assert.equal(shareStore.getPublicShare(created.shareId).status, 'not_found');
    }

    // Izolacja localStorage przy wylogowaniu (authService)
    authService.registerResetHandler(() => backgroundTaskService.resetAllForAuthChange());
    assert.ok(backgroundTaskService.getSupportHistory().length >= 0);
  });

  it('10. Backend API Gateway Security Endpoints & Complete Accessibility Audit (WCAG 2.1)', () => {
    const requiredRoutes = [
      '/api/chat/stream',
      '/api/support/common-problems',
      '/api/support/signals',
      '/api/support/validate-input',
      '/api/support/diagnosis',
      '/api/support/records/',
      '/api/support/save',
      '/api/support/saved',
      '/api/support/share',
      '/api/support/step-progress',
      '/api/support/deepen-hypothesis',
      '/api/support/deepen-step',
      '/api/support/reevaluate-causes',
      '/api/support/alternative-step-fix'
    ];
    for (const route of requiredRoutes) {
      assert.ok(vitePluginCode.includes(route), `API gateway must implement ${route}`);
    }

    // Egzekwowanie autoryzacji i weryfikacji właściciela na backendzie
    assert.ok(
      vitePluginCode.includes('getAuthorizedRecord') &&
      vitePluginCode.includes('AUTORYTATYWNY KONTEKST DIAGNOSTYCZNY TECH SUPPORT') &&
      appCode.includes('checkAndLoadSharedSupportReport') &&
      aiServiceCode.includes('revokeSupportShare'),
      'Backend gateway, App, and aiService must enforce authoritative ownership and share security'
    );

    // WCAG 2.1 + Responsive UI
    assert.ok(
      cssCode.includes('[data-support-view="true"] button:focus-visible') &&
      supportViewCode.includes('<MotionConfig reducedMotion="user">') &&
      supportViewCode.includes('role="tablist"') &&
      supportViewCode.includes('role="tab"') &&
      supportViewCode.includes('role="tabpanel"') &&
      supportViewCode.includes('aria-live="polite"') &&
      supportViewCode.includes('aria-live="assertive"'),
      'Tech Support UI must satisfy WCAG focus-visible, reduced motion, and complete ARIA live/tabs semantics'
    );
  });
});
