import type { TechDiagnosis, TechDiagnosisStep } from '../types/index.ts';
import { canPersistUserData, isNonPersonalizedMode } from '../services/modeIsolation.ts';
import {
  collectVerifiedReportSources,
  formatSupportHistoryDateAndTime,
  getSupportCategoryLabel,
  resolveSupportDisplayTitle,
  summarizeReportStepFeedback
} from './supportReportHelpers.ts';

export interface SavedNotebookSupportNote {
  id: string;
  diagnosticId: string;
  title: string;
  category: string;
  content: string;
  createdAt: string;
  updatedAt?: string;
  source: 'tech_support';
}

export interface SupportSharePrivacyConsent {
  includeContext?: boolean;
  includeAttachments?: boolean;
}

const INTERNAL_ID_PATTERNS: RegExp[] = [
  /\bdiag_[a-z0-9_-]{4,}\b/gi,
  /\bhyp_[a-z0-9_-]{4,}\b/gi,
  /\bstep_[a-z0-9_-]{4,}\b/gi,
  /\bsup_sh_[a-z0-9_-]{4,}\b/gi,
  /\bguest_[a-z0-9_-]{4,}\b/gi
];

function scrubPrivateTokensAndPaths(text: string): string {
  if (!text) return '';
  let out = String(text);
  for (const rx of INTERNAL_ID_PATTERNS) {
    out = out.replace(rx, '').trim();
  }
  // Redact local OS user profile paths & personal email addresses in shared public snapshots
  out = out.replace(/[A-Za-z]:\\Users\\[^\\\s]+/g, 'C:\\Users\\[użytkownik]');
  out = out.replace(/\/(?:Users|home)\/[^/\s]+/g, '/home/[użytkownik]');
  out = out.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[ukryty-email]');
  return out.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Generates a clean, human-readable Markdown export of the diagnostic report with ZERO internal IDs or system tags.
 */
export function generateSupportMarkdown(diagnosis: TechDiagnosis): string {
  if (!diagnosis) return '';
  const title = resolveSupportDisplayTitle(diagnosis, undefined, diagnosis.query);
  const { combinedLabel } = formatSupportHistoryDateAndTime(undefined, diagnosis.createdAt);
  const categoryLabel = getSupportCategoryLabel(diagnosis.category);
  const sources = collectVerifiedReportSources(diagnosis);
  const activeSteps =
    diagnosis.possibleCauses?.find((c, idx) => (c.hypothesisId || `cause_${idx}`) === diagnosis.selectedHypothesisId)
      ?.steps || diagnosis.safeSteps || [];
  const feedbackSummary = summarizeReportStepFeedback(activeSteps);

  const lines: string[] = [];
  lines.push(`# ${scrubPrivateTokensAndPaths(title)}`);
  lines.push('');
  const statusText = diagnosis.status === 'resolved' ? 'Rozwiązano' : 'W trakcie diagnostyki / naprawy';
  lines.push(`> **Obszar:** ${categoryLabel} | **Status:** ${statusText} | **Data:** ${combinedLabel}`);
  lines.push('');

  lines.push('## 1. Opis zgłoszenia');
  lines.push(scrubPrivateTokensAndPaths(diagnosis.query || title));
  if (diagnosis.contextFields) {
    const ctxItems: string[] = [];
    if (diagnosis.contextFields.deviceOrOs) ctxItems.push(`- **Sprzęt / system:** ${scrubPrivateTokensAndPaths(diagnosis.contextFields.deviceOrOs)}`);
    if (diagnosis.contextFields.errorCodeOrMessage) ctxItems.push(`- **Kod błędu:** \`${scrubPrivateTokensAndPaths(diagnosis.contextFields.errorCodeOrMessage)}\``);
    if (diagnosis.contextFields.startedWhen) ctxItems.push(`- **Początek problemu:** ${scrubPrivateTokensAndPaths(diagnosis.contextFields.startedWhen)}`);
    if (diagnosis.contextFields.expectedBehavior) ctxItems.push(`- **Oczekiwane działanie:** ${scrubPrivateTokensAndPaths(diagnosis.contextFields.expectedBehavior)}`);
    if (diagnosis.contextFields.attemptedActions) ctxItems.push(`- **Dotychczasowe próby:** ${scrubPrivateTokensAndPaths(diagnosis.contextFields.attemptedActions)}`);
    if (ctxItems.length > 0) {
      lines.push('');
      lines.push(...ctxItems);
    }
  }
  lines.push('');

  lines.push('## 2. Podsumowanie diagnostyczne i mechanizm');
  if (diagnosis.summaryOfProblem) {
    lines.push(scrubPrivateTokensAndPaths(diagnosis.summaryOfProblem));
    lines.push('');
  }
  if (diagnosis.detailedExplanation) {
    lines.push(scrubPrivateTokensAndPaths(diagnosis.detailedExplanation));
    lines.push('');
  }

  if (Array.isArray(diagnosis.possibleCauses) && diagnosis.possibleCauses.length > 0) {
    lines.push('## 3. Hipotezy źródłowe');
    lines.push('');
    diagnosis.possibleCauses.forEach((cause, idx) => {
      const tag = cause.isFact ? 'Fakt z dowodów' : 'Hipoteza';
      lines.push(`### ${idx + 1}. ${scrubPrivateTokensAndPaths(cause.cause)} (${tag}, priorytet: ${cause.likelihood})`);
      lines.push(scrubPrivateTokensAndPaths(cause.description));
      if (cause.deepenedAnalysis?.summary) {
        lines.push('');
        lines.push(`> **Pogłębiona analiza AI:** ${scrubPrivateTokensAndPaths(cause.deepenedAnalysis.summary)}`);
      }
      lines.push('');
    });
  }

  const evidenceCauses = (diagnosis.possibleCauses || []).filter((c) => c.supportingEvidence && c.supportingEvidence.length > 0);
  if (diagnosis.evidenceOverview || evidenceCauses.length > 0) {
    lines.push('## 4. Dowody z przekazanych danych');
    if (diagnosis.evidenceOverview) {
      lines.push(scrubPrivateTokensAndPaths(diagnosis.evidenceOverview));
    }
    evidenceCauses.forEach((c) => {
      lines.push(`- **${scrubPrivateTokensAndPaths(c.cause)}:** ${c.supportingEvidence!.map(scrubPrivateTokensAndPaths).join('; ')}`);
    });
    lines.push('');
  }

  if (
    diagnosis.uncertaintySummary ||
    (diagnosis.missingInfoQuestions && diagnosis.missingInfoQuestions.length > 0) ||
    (diagnosis.risksAndLimitations && diagnosis.risksAndLimitations.length > 0) ||
    diagnosis.escalationGuidance
  ) {
    lines.push('## 5. Pewność, niepewność i ograniczenia');
    if (diagnosis.uncertaintySummary) lines.push(scrubPrivateTokensAndPaths(diagnosis.uncertaintySummary));
    if (diagnosis.missingInfoQuestions?.length) {
      lines.push('- **Warto doprecyzować:** ' + diagnosis.missingInfoQuestions.map(scrubPrivateTokensAndPaths).join('; '));
    }
    if (diagnosis.risksAndLimitations?.length) {
      diagnosis.risksAndLimitations.forEach((r) => lines.push(`- **Ryzyko:** ${scrubPrivateTokensAndPaths(r)}`));
    }
    if (diagnosis.escalationGuidance) {
      lines.push(`- **Kiedy zgłosić do serwisu:** ${scrubPrivateTokensAndPaths(diagnosis.escalationGuidance)}`);
    }
    lines.push('');
  }

  lines.push('## 6. Weryfikacja ustąpienia problemu');
  lines.push(scrubPrivateTokensAndPaths(diagnosis.howToVerify));
  lines.push('');

  if (activeSteps.length > 0) {
    lines.push('## 7. Procedury naprawcze krok po kroku');
    lines.push('');
    activeSteps.forEach((step) => {
      lines.push(`### Krok ${step.stepNumber}: ${scrubPrivateTokensAndPaths(step.title || `Krok ${step.stepNumber}`)}`);
      if (step.goal) lines.push(`- **Cel:** ${scrubPrivateTokensAndPaths(step.goal)}`);
      if (step.location) lines.push(`- **Lokalizacja:** ${scrubPrivateTokensAndPaths(step.location)}`);
      lines.push(`- **Akcja:** ${scrubPrivateTokensAndPaths(step.action)}`);
      if (step.commandOrAction) lines.push(`- **Polecenie:** \`${scrubPrivateTokensAndPaths(step.commandOrAction)}\``);
      if (step.expectedResult) lines.push(`- **Oczekiwany rezultat:** ${scrubPrivateTokensAndPaths(step.expectedResult)}`);
      if (step.verificationTip) lines.push(`- **Weryfikacja:** ${scrubPrivateTokensAndPaths(step.verificationTip)}`);
      if (step.deepenedExplanation) {
        lines.push('');
        lines.push(`> **Analiza ekspercka AI:** ${scrubPrivateTokensAndPaths(step.deepenedExplanation)}`);
      }
      lines.push('');
    });
  }

  if (Array.isArray(diagnosis.preventionTips) && diagnosis.preventionTips.length > 0) {
    lines.push('### Profilaktyka');
    diagnosis.preventionTips.forEach((tip) => lines.push(`- ${scrubPrivateTokensAndPaths(tip)}`));
    lines.push('');
  }

  lines.push('## 8. Postępy i feedback');
  lines.push(
    `Ukończono ${feedbackSummary.completedCount} z ${feedbackSummary.totalSteps} kroków (pomocnych: ${feedbackSummary.helpedCount}, zgłoszone trudności: ${feedbackSummary.failedCount}, pominiętych: ${feedbackSummary.skippedCount}).`
  );
  feedbackSummary.entries.forEach((e) => {
    lines.push(
      `- Krok ${e.stepNumber} (${scrubPrivateTokensAndPaths(e.title)}): ${e.feedback === 'helped' ? 'pomógł' : 'wystąpił problem'}${
        e.feedbackNote ? ` — ${scrubPrivateTokensAndPaths(e.feedbackNote)}` : ''
      }`
    );
  });
  lines.push('');

  if (sources.length > 0) {
    lines.push('## 9. Zweryfikowane źródła sieciowe');
    sources.forEach((s) => {
      lines.push(`- [${scrubPrivateTokensAndPaths(s.title)}](${s.url})`);
    });
    lines.push('');
  }

  lines.push('---');
  lines.push('*Raport techniczny wygenerowany w Kerykio Learn — Diagnoza Tech Support*');
  return lines.join('\n');
}

export function downloadSupportReportAsMarkdown(diagnosis: TechDiagnosis): void {
  if (typeof window === 'undefined' || !diagnosis) return;
  const markdown = generateSupportMarkdown(diagnosis);
  const title = resolveSupportDisplayTitle(diagnosis, undefined, diagnosis.query);
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const slug = (title || 'raport-diagnostyczny')
    .toLowerCase()
    .replace(/[^a-z0-9ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  a.download = `diagnoza-${slug || 'kerykio'}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Deduplicated notebook save isolated per user/guest account.
 */
export function saveDiagnosisToNotebook(
  diagnosis: TechDiagnosis,
  userScope: string
): { success: boolean; isUpdate: boolean; noteId: string } {
  if (!canPersistUserData() || isNonPersonalizedMode()) {
    return { success: false, isUpdate: false, noteId: '' };
  }
  if (typeof window === 'undefined' && typeof (globalThis as any).localStorage === 'undefined') {
    return { success: false, isUpdate: false, noteId: '' };
  }
  const canonicalId = (diagnosis.diagnosticId || diagnosis.id || '').trim() || Date.now().toString(36);
  const scope = userScope && userScope !== 'guest' ? `user_${userScope}` : 'guest';
  const storageKey = `kerykio_${scope}_notebook_notes`;
  const noteId = `sup_note_${canonicalId}`;

  try {
    const existingRaw = (globalThis as any).localStorage.getItem(storageKey);
    const existingNotes: Array<Record<string, any>> = existingRaw ? JSON.parse(existingRaw) : [];
    const existingIdx = existingNotes.findIndex(
      (n) =>
        n.id === noteId ||
        (n.source === 'tech_support' &&
          (n.diagnosticId === canonicalId || n.diagnosticId === diagnosis.id || n.diagnosticId === diagnosis.diagnosticId))
    );

    const nowIso = new Date().toISOString();
    const noteItem: SavedNotebookSupportNote = {
      id: noteId,
      diagnosticId: canonicalId,
      title: resolveSupportDisplayTitle(diagnosis, undefined, diagnosis.query),
      category: diagnosis.category || 'ogólne',
      content: generateSupportMarkdown(diagnosis),
      createdAt: existingIdx >= 0 && existingNotes[existingIdx]?.createdAt ? existingNotes[existingIdx].createdAt : nowIso,
      updatedAt: nowIso,
      source: 'tech_support'
    };

    let isUpdate = false;
    if (existingIdx >= 0) {
      existingNotes[existingIdx] = noteItem;
      isUpdate = true;
    } else {
      existingNotes.unshift(noteItem);
    }

    (globalThis as any).localStorage.setItem(storageKey, JSON.stringify(existingNotes));
    return { success: true, isUpdate, noteId };
  } catch {
    return { success: false, isUpdate: false, noteId };
  }
}

export function isDiagnosisInNotebook(diagIdOrCanonicalId: string, userScope: string): boolean {
  if (!diagIdOrCanonicalId || !canPersistUserData() || isNonPersonalizedMode()) return false;
  if (typeof window === 'undefined' && typeof (globalThis as any).localStorage === 'undefined') return false;
  const scope = userScope && userScope !== 'guest' ? `user_${userScope}` : 'guest';
  const storageKey = `kerykio_${scope}_notebook_notes`;
  try {
    const raw = (globalThis as any).localStorage.getItem(storageKey);
    if (!raw) return false;
    const notes: Array<Record<string, any>> = JSON.parse(raw);
    const cleanId = diagIdOrCanonicalId.replace(/^sup_note_/, '');
    return notes.some(
      (n) =>
        n.id === `sup_note_${cleanId}` ||
        (n.source === 'tech_support' && n.diagnosticId === cleanId)
    );
  } catch {
    return false;
  }
}

/**
 * Produces a strictly privacy-safe public snapshot of a TechDiagnosis:
 * - Never leaks userId, internal IDs, raw attachments, log dumps, or profile info.
 * - Redacts optional contextFields & attachment filenames unless explicitly consented.
 */
export function sanitizeDiagnosisForShare(
  diagnosis: TechDiagnosis,
  consent: SupportSharePrivacyConsent = {}
): TechDiagnosis & { shareMeta?: { includesContext: boolean; includesAttachmentNames: boolean } } {
  const includeContext = Boolean(consent.includeContext);
  const includeAttachments = Boolean(consent.includeAttachments);

  const sanitizeStep = (s: TechDiagnosisStep): TechDiagnosisStep => ({
    stepNumber: s.stepNumber,
    status: s.status,
    title: s.title ? scrubPrivateTokensAndPaths(s.title) : undefined,
    goal: s.goal ? scrubPrivateTokensAndPaths(s.goal) : undefined,
    location: s.location ? scrubPrivateTokensAndPaths(s.location) : undefined,
    action: scrubPrivateTokensAndPaths(s.action),
    commandOrAction: s.commandOrAction ? scrubPrivateTokensAndPaths(s.commandOrAction) : undefined,
    expectedResult: s.expectedResult ? scrubPrivateTokensAndPaths(s.expectedResult) : undefined,
    potentialProblems: s.potentialProblems ? scrubPrivateTokensAndPaths(s.potentialProblems) : undefined,
    alternativeFix: s.alternativeFix ? scrubPrivateTokensAndPaths(s.alternativeFix) : undefined,
    safetyNote: scrubPrivateTokensAndPaths(s.safetyNote),
    verificationTip: s.verificationTip ? scrubPrivateTokensAndPaths(s.verificationTip) : undefined,
    toolsNeeded: Array.isArray(s.toolsNeeded) ? s.toolsNeeded.map(scrubPrivateTokensAndPaths) : undefined,
    warningNote: s.warningNote ? scrubPrivateTokensAndPaths(s.warningNote) : undefined,
    serviceEscalation: s.serviceEscalation ? scrubPrivateTokensAndPaths(s.serviceEscalation) : undefined,
    deepenedExplanation: s.deepenedExplanation ? scrubPrivateTokensAndPaths(s.deepenedExplanation) : undefined,
    deepenedDetails: s.deepenedDetails
      ? {
          deepenedExplanation: scrubPrivateTokensAndPaths(s.deepenedDetails.deepenedExplanation),
          underTheHood: s.deepenedDetails.underTheHood ? scrubPrivateTokensAndPaths(s.deepenedDetails.underTheHood) : undefined,
          involvedComponents: s.deepenedDetails.involvedComponents?.map(scrubPrivateTokensAndPaths),
          commandsWithFlags: s.deepenedDetails.commandsWithFlags?.map((cf) => ({
            command: scrubPrivateTokensAndPaths(cf.command),
            explanation: scrubPrivateTokensAndPaths(cf.explanation)
          })),
          permissionOrHangFallback: s.deepenedDetails.permissionOrHangFallback
            ? scrubPrivateTokensAndPaths(s.deepenedDetails.permissionOrHangFallback)
            : undefined,
          researchConducted: s.deepenedDetails.researchConducted,
          sources: s.deepenedDetails.sources
        }
      : undefined,
    feedback: s.feedback ?? null,
    alternativeProposal: s.alternativeProposal ? scrubPrivateTokensAndPaths(s.alternativeProposal) : undefined
  });

  const cleanCauses = (diagnosis.possibleCauses || []).map((c, idx) => ({
    hypothesisId: `public_h_${idx + 1}`,
    cause: scrubPrivateTokensAndPaths(c.cause),
    likelihood: c.likelihood,
    description: scrubPrivateTokensAndPaths(c.description),
    isFact: c.isFact,
    evidenceStrength: c.evidenceStrength,
    supportingEvidence: Array.isArray(c.supportingEvidence)
      ? c.supportingEvidence.map(scrubPrivateTokensAndPaths)
      : undefined,
    uncertaintyNote: c.uncertaintyNote ? scrubPrivateTokensAndPaths(c.uncertaintyNote) : undefined,
    missingInfoForCause: Array.isArray(c.missingInfoForCause)
      ? c.missingInfoForCause.map(scrubPrivateTokensAndPaths)
      : undefined,
    confidencePercent: c.confidencePercent,
    requiredTools: Array.isArray(c.requiredTools) ? c.requiredTools.map(scrubPrivateTokensAndPaths) : undefined,
    hypothesisWarnings: Array.isArray(c.hypothesisWarnings)
      ? c.hypothesisWarnings.map(scrubPrivateTokensAndPaths)
      : undefined,
    escalationCriteria: c.escalationCriteria ? scrubPrivateTokensAndPaths(c.escalationCriteria) : undefined,
    deepenedAnalysis: c.deepenedAnalysis
      ? {
          summary: scrubPrivateTokensAndPaths(c.deepenedAnalysis.summary),
          rootCauseMechanism: scrubPrivateTokensAndPaths(c.deepenedAnalysis.rootCauseMechanism),
          diagnosticIndicators: c.deepenedAnalysis.diagnosticIndicators?.map(scrubPrivateTokensAndPaths),
          distinguishingTests: c.deepenedAnalysis.distinguishingTests?.map(scrubPrivateTokensAndPaths),
          risksAndEdgeCases: c.deepenedAnalysis.risksAndEdgeCases?.map(scrubPrivateTokensAndPaths),
          researchConducted: c.deepenedAnalysis.researchConducted,
          sources: c.deepenedAnalysis.sources
        }
      : undefined,
    steps: Array.isArray(c.steps) ? c.steps.map(sanitizeStep) : undefined
  }));

  const shortTitle = resolveSupportDisplayTitle(diagnosis, undefined, diagnosis.query);

  const sanitized: TechDiagnosis & { shareMeta?: { includesContext: boolean; includesAttachmentNames: boolean } } = {
    id: 'shared_public_report',
    shortTitle: scrubPrivateTokensAndPaths(shortTitle),
    version: diagnosis.version || 1,
    createdAt: diagnosis.createdAt,
    status: diagnosis.status || 'diagnosed',
    query: scrubPrivateTokensAndPaths(diagnosis.query || shortTitle),
    category: diagnosis.category,
    disclaimer: scrubPrivateTokensAndPaths(diagnosis.disclaimer),
    summaryOfProblem: diagnosis.summaryOfProblem ? scrubPrivateTokensAndPaths(diagnosis.summaryOfProblem) : undefined,
    evidenceOverview: diagnosis.evidenceOverview ? scrubPrivateTokensAndPaths(diagnosis.evidenceOverview) : undefined,
    uncertaintySummary: diagnosis.uncertaintySummary ? scrubPrivateTokensAndPaths(diagnosis.uncertaintySummary) : undefined,
    detailedExplanation: diagnosis.detailedExplanation
      ? scrubPrivateTokensAndPaths(diagnosis.detailedExplanation)
      : undefined,
    possibleCauses: cleanCauses,
    safeSteps: (diagnosis.safeSteps || []).map(sanitizeStep),
    selectedHypothesisId: 'public_h_1',
    howToVerify: scrubPrivateTokensAndPaths(diagnosis.howToVerify),
    preventionTips: (diagnosis.preventionTips || []).map(scrubPrivateTokensAndPaths),
    risksAndLimitations: Array.isArray(diagnosis.risksAndLimitations)
      ? diagnosis.risksAndLimitations.map(scrubPrivateTokensAndPaths)
      : undefined,
    escalationGuidance: diagnosis.escalationGuidance ? scrubPrivateTokensAndPaths(diagnosis.escalationGuidance) : undefined,
    sources: Array.isArray(diagnosis.sources) ? diagnosis.sources : undefined,
    missingInfoQuestions: Array.isArray(diagnosis.missingInfoQuestions)
      ? diagnosis.missingInfoQuestions.map(scrubPrivateTokensAndPaths)
      : undefined,
    shareMeta: {
      includesContext: includeContext,
      includesAttachmentNames: includeAttachments
    }
  };

  if (includeContext && diagnosis.contextFields) {
    sanitized.contextFields = {
      deviceOrOs: diagnosis.contextFields.deviceOrOs
        ? scrubPrivateTokensAndPaths(diagnosis.contextFields.deviceOrOs)
        : undefined,
      errorCodeOrMessage: diagnosis.contextFields.errorCodeOrMessage
        ? scrubPrivateTokensAndPaths(diagnosis.contextFields.errorCodeOrMessage)
        : undefined,
      startedWhen: diagnosis.contextFields.startedWhen
        ? scrubPrivateTokensAndPaths(diagnosis.contextFields.startedWhen)
        : undefined,
      expectedBehavior: diagnosis.contextFields.expectedBehavior
        ? scrubPrivateTokensAndPaths(diagnosis.contextFields.expectedBehavior)
        : undefined,
      attemptedActions: diagnosis.contextFields.attemptedActions
        ? scrubPrivateTokensAndPaths(diagnosis.contextFields.attemptedActions)
        : undefined
    };
  }

  if (includeAttachments && Array.isArray(diagnosis.processedAttachments)) {
    sanitized.processedAttachments = diagnosis.processedAttachments
      .filter((att) => att.status === 'analyzed')
      .map((att) => ({
        name: scrubPrivateTokensAndPaths(att.name).replace(/^.*[/\\]/, ''),
        kind: att.kind === 'image' ? 'image' : 'text',
        status: att.status
      }));
  }

  return sanitized;
}

/**
 * Builds clean visible user prompt & safe diagnosticId reference for Chat AI handoff
 * without exposing raw prompts or internal system metadata in the visible message box.
 */
export function buildSupportChatHandoffPayload(
  diagnosis: TechDiagnosis,
  activeStepIndex = 0
): {
  diagnosticId: string;
  shortTitle: string;
  visibleQuestion: string;
  conversationTitleHint: string;
  hiddenFallbackInstruction: string;
} {
  const canonicalId = (diagnosis.diagnosticId || diagnosis.id || '').trim();
  const shortTitle = resolveSupportDisplayTitle(diagnosis, undefined, diagnosis.query);
  const steps =
    diagnosis.possibleCauses?.find((c, idx) => (c.hypothesisId || `cause_${idx}`) === diagnosis.selectedHypothesisId)
      ?.steps || diagnosis.safeSteps || [];
  const totalSteps = steps.length;
  const activeStep = steps[activeStepIndex] || steps[0];

  const visibleQuestion = activeStep
    ? `Chcę kontynuować diagnostykę problemu „${shortTitle}” (obecnie na kroku ${activeStep.stepNumber} z ${Math.max(totalSteps, 1)}: ${
        activeStep.title || activeStep.action.slice(0, 48)
      }). Pomóż mi przejść dalej.`
    : `Chcę kontynuować pracę nad diagnozą „${shortTitle}” i omówić kolejne bezpieczne kroki naprawy.`;

  const hiddenFallbackInstruction = [
    `KONTEKST DIAGNOZY TECH SUPPORT: „${shortTitle}”`,
    `Opis problemu: ${diagnosis.query}`,
    diagnosis.summaryOfProblem ? `Podsumowanie: ${diagnosis.summaryOfProblem}` : '',
    diagnosis.possibleCauses?.length
      ? `Hipotezy źródłowe:\n${diagnosis.possibleCauses
          .map((c) => `- ${c.cause} (${c.likelihood}): ${c.description}`)
          .join('\n')}`
      : '',
    steps.length
      ? `Procedura krok po kroku:\n${steps
          .map((s) => `Krok ${s.stepNumber} (${s.status || 'not_started'}): ${s.title || ''} — ${s.action}`)
          .join('\n')}`
      : '',
    diagnosis.howToVerify ? `Weryfikacja: ${diagnosis.howToVerify}` : ''
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    diagnosticId: canonicalId,
    shortTitle,
    visibleQuestion,
    conversationTitleHint: `Diagnoza: ${shortTitle.slice(0, 32)}`,
    hiddenFallbackInstruction
  };
}
