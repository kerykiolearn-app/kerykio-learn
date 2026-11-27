import type {
  RepairStepStatus,
  SupportContextFields,
  TechDiagnosis,
  TechDiagnosisCause,
  TechDiagnosisCauseReevaluation,
  TechDiagnosisStep,
  TechHypothesisDeepening,
  TechStepDeepening
} from '../types/index.ts';
import {
  EVIDENCE_STRENGTH_LABELS,
  normalizeEvidenceStrength
} from '../utils/supportInputValidation.ts';
import {
  applyProcedureTransitionToDiagnosis,
  resolveStepExplicitStatus,
  type ProcedureStepAction
} from '../utils/supportProcedureState.ts';
import {
  normalizeHypothesisDeepening,
  normalizeStepDeepening
} from '../utils/supportDeepeningHelpers.ts';
import {
  sanitizeDiagnosisForShare,
  type SupportSharePrivacyConsent
} from '../utils/supportExportUtils.ts';

export { EVIDENCE_STRENGTH_LABELS, normalizeEvidenceStrength };

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface SupportCallerIdentity {
  authenticatedUserId?: string | null;
  guestSessionId?: string | null;
}

export interface StoredSupportRecordRawInput {
  issueDescription: string;
  contextFields?: SupportContextFields;
  attachmentNames: string[];
  logExcerpts?: string[];
}

export interface StoredSupportRecord {
  diagnosticId: string;
  ownerKey: string;
  ownerUserId?: string;
  diagnosis: TechDiagnosis;
  rawInput: StoredSupportRecordRawInput;
  version: number;
  savedAt?: string;
  activeShareId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredSupportShareEntry {
  shareId: string;
  ownerKey: string;
  diagnosticId?: string;
  includeContext: boolean;
  includeAttachments: boolean;
  report: ReturnType<typeof sanitizeDiagnosisForShare>;
  createdAt: string;
  updatedAt: string;
}

export interface SupportShareStoreState {
  version: number;
  shares: Record<string, StoredSupportShareEntry>;
}

export function mintShareToken(): string {
  return `sup_sh_${randomHex(12)}`;
}

export interface SupportRecordsStoreState {
  version: number;
  records: Record<string, StoredSupportRecord>;
}

export function mintDiagnosticId(): string {
  return `diag_${Date.now().toString(36)}_${randomHex(6)}`;
}

export function mintHypothesisId(index = 0): string {
  return `hyp_${index + 1}_${randomHex(4)}`;
}

export function mintStepId(index = 0): string {
  return `step_${index + 1}_${randomHex(4)}`;
}

export function resolveSupportOwnerKey(caller?: SupportCallerIdentity | null): string | null {
  if (!caller) return null;
  const authUid = typeof caller.authenticatedUserId === 'string' ? caller.authenticatedUserId.trim() : '';
  if (authUid && /^[a-zA-Z0-9_-]{3,128}$/.test(authUid)) {
    return `user:${authUid}`;
  }
  const guestId = typeof caller.guestSessionId === 'string' ? caller.guestSessionId.trim() : '';
  if (guestId && /^guest_[a-zA-Z0-9_-]{4,80}$/.test(guestId)) {
    return `guest:${guestId}`;
  }
  return null;
}

function normalizeStringList(raw: unknown, maxItems = 4, maxLen = 280): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const items = raw
    .map((entry) => (typeof entry === 'string' ? entry.trim().slice(0, maxLen) : ''))
    .filter(Boolean)
    .slice(0, maxItems);
  return items.length > 0 ? items : undefined;
}

function normalizeLikelihood(raw: unknown): 'wysokie' | 'srednie' | 'niskie' {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (val === 'wysokie' || val === 'high') return 'wysokie';
  if (val === 'niskie' || val === 'low') return 'niskie';
  return 'srednie';
}

export function normalizeTechCauses(
  rawCauses: unknown,
  existingCauses: TechDiagnosisCause[] = []
): TechDiagnosisCause[] {
  if (!Array.isArray(rawCauses)) return [];

  const existingByTitle = new Map<string, TechDiagnosisCause>();
  for (const prev of existingCauses) {
    if (prev?.cause) {
      existingByTitle.set(prev.cause.trim().toLowerCase(), prev);
    }
  }

  return rawCauses
    .filter((c) => c && typeof c === 'object' && typeof (c as any).cause === 'string' && (c as any).cause.trim())
    .slice(0, 6)
    .map((raw: any, idx: number) => {
      const title = String(raw.cause).trim().slice(0, 220);
      const matchedPrev = existingByTitle.get(title.toLowerCase());
      const likelihood = normalizeLikelihood(raw.likelihood);
      const isFact = Boolean(raw.isFact);
      const evidenceStrength = normalizeEvidenceStrength({
        evidenceStrength: raw.evidenceStrength,
        isFact,
        likelihood
      });
      const supportingEvidence = normalizeStringList(raw.supportingEvidence, 4, 240);
      const missingInfoForCause = normalizeStringList(raw.missingInfoForCause, 3, 220);
      const uncertaintyNote =
        typeof raw.uncertaintyNote === 'string' && raw.uncertaintyNote.trim()
          ? raw.uncertaintyNote.trim().slice(0, 320)
          : undefined;

      const rawConfidence =
        typeof raw.confidencePercent === 'number' && Number.isFinite(raw.confidencePercent)
          ? Math.max(5, Math.min(100, Math.round(raw.confidencePercent)))
          : undefined;

      const hypothesisId =
        typeof raw.hypothesisId === 'string' && /^hyp_[a-zA-Z0-9_-]{3,64}$/.test(raw.hypothesisId)
          ? raw.hypothesisId
          : matchedPrev?.hypothesisId || mintHypothesisId(idx);

      const dedicatedSteps = normalizeTechSteps(raw.steps, matchedPrev?.steps || [], hypothesisId);
      const requiredTools = normalizeStringList(raw.requiredTools, 6, 120);
      const hypothesisWarnings = normalizeStringList(raw.hypothesisWarnings, 4, 280);
      const escalationCriteria =
        typeof raw.escalationCriteria === 'string' && raw.escalationCriteria.trim()
          ? raw.escalationCriteria.trim().slice(0, 360)
          : undefined;

      const normalized: TechDiagnosisCause = {
        hypothesisId,
        cause: title,
        likelihood,
        description:
          typeof raw.description === 'string' && raw.description.trim()
            ? raw.description.trim().slice(0, 1200)
            : 'Wymaga weryfikacji na podstawie objawów i kolejnych obserwacji.',
        isFact,
        evidenceStrength
      };

      if (supportingEvidence) normalized.supportingEvidence = supportingEvidence;
      if (uncertaintyNote) normalized.uncertaintyNote = uncertaintyNote;
      if (missingInfoForCause) normalized.missingInfoForCause = missingInfoForCause;
      if (rawConfidence !== undefined) normalized.confidencePercent = rawConfidence;
      if (dedicatedSteps.length > 0) normalized.steps = dedicatedSteps;
      if (requiredTools) normalized.requiredTools = requiredTools;
      if (hypothesisWarnings) normalized.hypothesisWarnings = hypothesisWarnings;
      if (escalationCriteria) normalized.escalationCriteria = escalationCriteria;
      const deepenedAnalysis = normalizeHypothesisDeepening(
        raw.deepenedAnalysis || matchedPrev?.deepenedAnalysis,
        (raw.deepenedAnalysis || matchedPrev?.deepenedAnalysis)?.sources || []
      );
      if (deepenedAnalysis) {
        normalized.deepenedAnalysis = { ...deepenedAnalysis, hypothesisId };
      }

      return normalized;
    });
}

const VALID_STEP_STATUSES = new Set<RepairStepStatus>([
  'not_started',
  'current',
  'completed',
  'skipped',
  'failed'
]);

export function normalizeTechSteps(
  rawSteps: unknown,
  existingSteps: TechDiagnosisStep[] = [],
  hypothesisId?: string
): TechDiagnosisStep[] {
  if (!Array.isArray(rawSteps)) return [];

  const filtered = rawSteps.filter(
    (s) => s && typeof s === 'object' && (typeof (s as any).action === 'string' || typeof (s as any).title === 'string')
  );

  const hasExplicitStatus = filtered.some(
    (s: any) => typeof s?.status === 'string' && VALID_STEP_STATUSES.has(s.status as RepairStepStatus)
  );

  return filtered.map((raw: any, idx: number) => {
    const prev = existingSteps[idx];
    const stepNumber = typeof raw.stepNumber === 'number' && raw.stepNumber > 0 ? Math.floor(raw.stepNumber) : idx + 1;
    const stepId =
      typeof raw.stepId === 'string' && /^step_[a-zA-Z0-9_-]{3,64}$/.test(raw.stepId)
        ? raw.stepId
        : prev?.stepId || mintStepId(idx);

    const toolsNeeded = normalizeStringList(raw.toolsNeeded, 5, 120);
    const warningNote =
      typeof raw.warningNote === 'string' && raw.warningNote.trim()
        ? raw.warningNote.trim().slice(0, 320)
        : undefined;
    const serviceEscalation =
      typeof raw.serviceEscalation === 'string' && raw.serviceEscalation.trim()
        ? raw.serviceEscalation.trim().slice(0, 320)
        : undefined;

    let explicitStatus: RepairStepStatus;
    if (typeof raw.status === 'string' && VALID_STEP_STATUSES.has(raw.status as RepairStepStatus)) {
      explicitStatus = raw.status as RepairStepStatus;
    } else if (raw.feedback === 'helped') {
      explicitStatus = 'completed';
    } else if (raw.feedback === 'failed') {
      explicitStatus = 'failed';
    } else if (!hasExplicitStatus && idx === 0) {
      explicitStatus = 'current';
    } else {
      explicitStatus = prev?.status || 'not_started';
    }

    const normalized: TechDiagnosisStep = {
      ...raw,
      stepId,
      hypothesisId:
        typeof raw.hypothesisId === 'string' && raw.hypothesisId.trim()
          ? raw.hypothesisId.trim()
          : hypothesisId || prev?.hypothesisId,
      stepNumber,
      status: explicitStatus,
      action: typeof raw.action === 'string' ? raw.action : String(raw.title || ''),
      safetyNote:
        typeof raw.safetyNote === 'string' && raw.safetyNote.trim()
          ? raw.safetyNote.trim()
          : 'Procedura bezpieczna i nieinwazyjna.'
    };

    if (toolsNeeded) normalized.toolsNeeded = toolsNeeded;
    if (warningNote) normalized.warningNote = warningNote;
    if (serviceEscalation) normalized.serviceEscalation = serviceEscalation;
    const rawDeepDetails = raw.deepenedDetails || prev?.deepenedDetails;
    const normalizedStepDetails = normalizeStepDeepening(rawDeepDetails, rawDeepDetails?.sources || []);
    if (normalizedStepDetails) {
      normalized.deepenedDetails = { ...normalizedStepDetails, stepId };
    }
    if (typeof raw.deepenedExplanation === 'string' && raw.deepenedExplanation.trim()) {
      normalized.deepenedExplanation = raw.deepenedExplanation.trim().slice(0, 5000);
    } else if (prev?.deepenedExplanation) {
      normalized.deepenedExplanation = prev.deepenedExplanation;
    }

    return normalized;
  });
}

export function normalizeTechDiagnosisForPersistence(
  raw: any,
  options?: {
    canonicalDiagnosticId?: string;
    ownerUserId?: string;
    existingDiagnosis?: TechDiagnosis;
    fallbackQuery?: string;
  }
): TechDiagnosis {
  const diagnosticId = options?.canonicalDiagnosticId || options?.existingDiagnosis?.diagnosticId || mintDiagnosticId();
  const existing = options?.existingDiagnosis;
  const causes = normalizeTechCauses(raw?.possibleCauses, existing?.possibleCauses || []);
  const primaryCauseSteps = causes.find((c) => Array.isArray(c.steps) && c.steps.length > 0)?.steps;
  const rawSteps =
    Array.isArray(raw?.safeSteps) && raw.safeSteps.length > 0
      ? raw.safeSteps
      : primaryCauseSteps || [];
  const steps = normalizeTechSteps(rawSteps, existing?.safeSteps || [], causes[0]?.hypothesisId);

  const selectedHypothesisId =
    (typeof raw?.selectedHypothesisId === 'string' && raw.selectedHypothesisId.trim()) ||
    existing?.selectedHypothesisId ||
    causes[0]?.hypothesisId;

  const activeProcedureStepIndex =
    raw?.activeProcedureStepIndex && typeof raw.activeProcedureStepIndex === 'object'
      ? raw.activeProcedureStepIndex
      : existing?.activeProcedureStepIndex || (selectedHypothesisId ? { [selectedHypothesisId]: 0 } : {});

  const validDiagStatus =
    raw?.status === 'resolved' || raw?.status === 'in_progress' || raw?.status === 'diagnosed'
      ? raw.status
      : existing?.status || 'diagnosed';

  const normalized: TechDiagnosis = {
    ...raw,
    id: diagnosticId,
    diagnosticId,
    userId: options?.ownerUserId || existing?.userId || raw?.userId,
    version: typeof raw?.version === 'number' ? raw.version : existing?.version || 1,
    createdAt: raw?.createdAt || existing?.createdAt || new Date().toISOString(),
    updatedAt: raw?.updatedAt || existing?.updatedAt,
    shortTitle:
      (typeof raw?.shortTitle === 'string' && raw.shortTitle.trim() ? raw.shortTitle.trim().slice(0, 120) : undefined) ||
      existing?.shortTitle,
    status: validDiagStatus,
    query: (typeof raw?.query === 'string' && raw.query.trim()) || existing?.query || options?.fallbackQuery || 'Diagnoza techniczna',
    category: (typeof raw?.category === 'string' && raw.category.trim()) || existing?.category || 'ogólne',
    disclaimer:
      (typeof raw?.disclaimer === 'string' && raw.disclaimer.trim()) ||
      'Wszystkie zalecane kroki opierają się na przekazanych objawach i są bezpieczne dla Twoich danych.',
    possibleCauses: causes,
    safeSteps: steps,
    selectedHypothesisId,
    activeProcedureStepIndex,
    howToVerify:
      (typeof raw?.howToVerify === 'string' && raw.howToVerify.trim()) ||
      'Sprawdź, czy pierwotny objaw przestał występować po wykonaniu zaleceń.',
    preventionTips: normalizeStringList(raw?.preventionTips, 6, 300) || []
  };

  if (typeof raw?.evidenceOverview === 'string' && raw.evidenceOverview.trim()) {
    normalized.evidenceOverview = raw.evidenceOverview.trim().slice(0, 600);
  }
  if (typeof raw?.uncertaintySummary === 'string' && raw.uncertaintySummary.trim()) {
    normalized.uncertaintySummary = raw.uncertaintySummary.trim().slice(0, 600);
  }
  if (typeof raw?.escalationGuidance === 'string' && raw.escalationGuidance.trim()) {
    normalized.escalationGuidance = raw.escalationGuidance.trim().slice(0, 400);
  }
  const missingQuestions = normalizeStringList(raw?.missingInfoQuestions, 4, 240);
  if (missingQuestions) {
    normalized.missingInfoQuestions = missingQuestions;
  }

  return normalized;
}

/**
 * Oblicza czytelne różnice (diff) pomiędzy poprzednią a nową listą przyczyn podczas ponownej weryfikacji.
 */
export function computeCauseReevaluationDiff(
  previousCauses: TechDiagnosisCause[],
  nextCauses: TechDiagnosisCause[]
): { summaryOfChanges: string; changedItems: string[] } {
  const prevMap = new Map<string, TechDiagnosisCause>();
  for (const c of previousCauses) {
    prevMap.set(c.cause.trim().toLowerCase(), c);
  }
  const nextMap = new Map<string, TechDiagnosisCause>();
  for (const c of nextCauses) {
    nextMap.set(c.cause.trim().toLowerCase(), c);
  }

  const changedItems: string[] = [];

  for (const next of nextCauses) {
    const key = next.cause.trim().toLowerCase();
    const prev = prevMap.get(key);
    if (!prev) {
      changedItems.push(`Dodano nową hipotezę: „${next.cause}” (${EVIDENCE_STRENGTH_LABELS[normalizeEvidenceStrength(next)]}).`);
      continue;
    }
    const prevIsFact = Boolean(prev.isFact);
    const nextIsFact = Boolean(next.isFact);
    if (prevIsFact !== nextIsFact) {
      changedItems.push(
        nextIsFact
          ? `Potwierdzono dowodami: „${next.cause}” (Hipoteza → Fakt z dowodów).`
          : `Obniżono status pewności: „${next.cause}” (Fakt → Hipoteza wymagająca dowodu).`
      );
    }
    const prevStrength = normalizeEvidenceStrength(prev);
    const nextStrength = normalizeEvidenceStrength(next);
    if (prevStrength !== nextStrength) {
      changedItems.push(
        `Zmieniono siłę dowodów dla „${next.cause}”: ${EVIDENCE_STRENGTH_LABELS[prevStrength]} → ${EVIDENCE_STRENGTH_LABELS[nextStrength]}.`
      );
    } else if (prev.likelihood !== next.likelihood) {
      changedItems.push(
        `Skorygowano priorytet „${next.cause}”: ${prev.likelihood} → ${next.likelihood}.`
      );
    }
  }

  for (const prev of previousCauses) {
    const key = prev.cause.trim().toLowerCase();
    if (!nextMap.has(key)) {
      changedItems.push(`Wykluczono lub zastąpiono wcześniejszą przyczynę: „${prev.cause}”.`);
    }
  }

  const summaryOfChanges =
    changedItems.length > 0
      ? `Wykryto ${changedItems.length} ${changedItems.length === 1 ? 'zmianę' : changedItems.length < 5 ? 'zmiany' : 'zmian'} względem poprzedniej wersji diagnozy.`
      : 'Ponowna weryfikacja utrzymała dotychczasową listę przyczyn oraz ich klasyfikację bez zmian.';

  return { summaryOfChanges, changedItems };
}

export class SupportRecordStore {
  private state: SupportRecordsStoreState;
  private persistence?: {
    load: () => SupportRecordsStoreState | null;
    save: (state: SupportRecordsStoreState) => void;
  };
  private maxRecords: number;

  constructor(options?: {
    persistence?: {
      load: () => SupportRecordsStoreState | null;
      save: (state: SupportRecordsStoreState) => void;
    };
    maxRecords?: number;
  }) {
    this.persistence = options?.persistence;
    this.maxRecords = options?.maxRecords ?? 500;
    const loaded = this.persistence?.load();
    if (loaded && loaded.records && typeof loaded.records === 'object') {
      this.state = {
        version: typeof loaded.version === 'number' ? loaded.version : 1,
        records: loaded.records
      };
    } else {
      this.state = { version: 1, records: {} };
    }
  }

  private persist(): void {
    try {
      this.persistence?.save(this.state);
    } catch {}
  }

  private pruneIfNeeded(): void {
    const entries = Object.values(this.state.records);
    if (entries.length <= this.maxRecords) return;
    entries.sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime());
    const toRemove = entries.length - this.maxRecords;
    for (let i = 0; i < toRemove; i++) {
      delete this.state.records[entries[i].diagnosticId];
    }
  }

  public createRecord(params: {
    caller: SupportCallerIdentity;
    diagnosis: any;
    rawInput: StoredSupportRecordRawInput;
    diagnosticId?: string;
  }): StoredSupportRecord {
    const resolvedOwner = resolveSupportOwnerKey(params.caller);
    const ownerKey = resolvedOwner || `ephemeral:${randomHex(8)}`;
    const canonicalDiagnosticId = params.diagnosticId || mintDiagnosticId();
    const nowIso = new Date().toISOString();

    const normalizedDiagnosis = normalizeTechDiagnosisForPersistence(params.diagnosis, {
      canonicalDiagnosticId,
      ownerUserId: params.caller.authenticatedUserId || undefined,
      fallbackQuery: params.rawInput.issueDescription
    });

    const record: StoredSupportRecord = {
      diagnosticId: canonicalDiagnosticId,
      ownerKey,
      ownerUserId: params.caller.authenticatedUserId || undefined,
      diagnosis: normalizedDiagnosis,
      rawInput: {
        issueDescription: params.rawInput.issueDescription,
        contextFields: params.rawInput.contextFields,
        attachmentNames: params.rawInput.attachmentNames,
        logExcerpts: params.rawInput.logExcerpts
      },
      version: normalizedDiagnosis.version || 1,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    this.state.records[canonicalDiagnosticId] = record;
    this.pruneIfNeeded();
    this.persist();

    return JSON.parse(JSON.stringify(record));
  }

  public getAuthorizedRecord(
    diagnosticId: string,
    caller: SupportCallerIdentity
  ): { status: 'ok'; record: StoredSupportRecord } | { status: 'not_found' } | { status: 'forbidden' } {
    const id = typeof diagnosticId === 'string' ? diagnosticId.trim() : '';
    if (!id) return { status: 'not_found' };
    const existing = this.state.records[id];
    if (!existing) return { status: 'not_found' };

    const callerOwner = resolveSupportOwnerKey(caller);
    if (!callerOwner || existing.ownerKey !== callerOwner) {
      return { status: 'forbidden' };
    }

    return {
      status: 'ok',
      record: JSON.parse(JSON.stringify(existing))
    };
  }

  public applyCauseReevaluation(params: {
    diagnosticId: string;
    caller: SupportCallerIdentity;
    userNotes: string;
    aiResult: {
      updatedCauses: any[];
      summaryOfProblem?: string;
      notes?: string;
      uncertaintySummary?: string;
      evidenceOverview?: string;
    };
  }):
    | { status: 'ok'; record: StoredSupportRecord; reevaluation: TechDiagnosisCauseReevaluation }
    | { status: 'not_found' }
    | { status: 'forbidden' } {
    const id = typeof params.diagnosticId === 'string' ? params.diagnosticId.trim() : '';
    const existing = this.state.records[id];
    if (!existing) return { status: 'not_found' };

    const callerOwner = resolveSupportOwnerKey(params.caller);
    if (!callerOwner || existing.ownerKey !== callerOwner) {
      return { status: 'forbidden' };
    }

    const previousCauses = existing.diagnosis.possibleCauses || [];
    const normalizedUpdated = normalizeTechCauses(params.aiResult.updatedCauses, previousCauses);
    const nextVersion = (existing.version || 1) + 1;
    const { summaryOfChanges, changedItems } = computeCauseReevaluationDiff(previousCauses, normalizedUpdated);

    const reevaluationEntry: TechDiagnosisCauseReevaluation = {
      version: nextVersion,
      timestamp: new Date().toISOString(),
      notes:
        (typeof params.aiResult.notes === 'string' && params.aiResult.notes.trim()) ||
        (params.userNotes
          ? `Ponowna weryfikacja przyczyn z uwzględnieniem informacji: „${params.userNotes}”.`
          : 'Wykonano ponowną analizę przyczyn źródłowych z AI.'),
      summaryOfChanges,
      changedItems,
      updatedCauses: normalizedUpdated
    };

    const nextDiagnosis: TechDiagnosis = {
      ...existing.diagnosis,
      version: nextVersion,
      summaryOfProblem:
        (typeof params.aiResult.summaryOfProblem === 'string' && params.aiResult.summaryOfProblem.trim()) ||
        existing.diagnosis.summaryOfProblem,
      uncertaintySummary:
        (typeof params.aiResult.uncertaintySummary === 'string' && params.aiResult.uncertaintySummary.trim()) ||
        existing.diagnosis.uncertaintySummary,
      evidenceOverview:
        (typeof params.aiResult.evidenceOverview === 'string' && params.aiResult.evidenceOverview.trim()) ||
        existing.diagnosis.evidenceOverview,
      possibleCauses: normalizedUpdated.length > 0 ? normalizedUpdated : previousCauses,
      causeReevaluations: [...(existing.diagnosis.causeReevaluations || []), reevaluationEntry]
    };

    existing.diagnosis = nextDiagnosis;
    existing.version = nextVersion;
    existing.updatedAt = new Date().toISOString();
    this.persist();

    return {
      status: 'ok',
      record: JSON.parse(JSON.stringify(existing)),
      reevaluation: JSON.parse(JSON.stringify(reevaluationEntry))
    };
  }

  /**
   * Utrwala wybór hipotezy, jawne statusy kroków (not_started / current / completed / skipped / failed)
   * oraz indeks aktywnego kroku w trybie one-step-at-a-time po stronie serwera.
   */
  public updateProcedureProgress(params: {
    diagnosticId: string;
    caller: SupportCallerIdentity;
    selectedHypothesisId?: string;
    activeProcedureStepIndex?: Record<string, number>;
    action?: ProcedureStepAction;
    hypothesisKey?: string;
    targetIndex?: number;
    stepId?: string;
    stepNumber?: number;
    status?: RepairStepStatus;
    feedback?: 'helped' | 'failed' | null;
    feedbackNote?: string;
    alternativeProposal?: string;
  }):
    | { status: 'ok'; record: StoredSupportRecord }
    | { status: 'not_found' }
    | { status: 'forbidden' } {
    const id = typeof params.diagnosticId === 'string' ? params.diagnosticId.trim() : '';
    const existing = this.state.records[id];
    if (!existing) return { status: 'not_found' };

    const callerOwner = resolveSupportOwnerKey(params.caller);
    if (!callerOwner || existing.ownerKey !== callerOwner) {
      return { status: 'forbidden' };
    }

    let nextDiag: TechDiagnosis = JSON.parse(JSON.stringify(existing.diagnosis));

    if (params.selectedHypothesisId && typeof params.selectedHypothesisId === 'string') {
      nextDiag.selectedHypothesisId = params.selectedHypothesisId.trim();
    }

    if (params.activeProcedureStepIndex && typeof params.activeProcedureStepIndex === 'object') {
      nextDiag.activeProcedureStepIndex = {
        ...(nextDiag.activeProcedureStepIndex || {}),
        ...params.activeProcedureStepIndex
      };
    }

    if (params.action) {
      nextDiag = applyProcedureTransitionToDiagnosis(nextDiag, params.action, {
        hypothesisKey: params.hypothesisKey || nextDiag.selectedHypothesisId,
        targetIndex: params.targetIndex
      });
    }

    if (params.status || params.feedback !== undefined || params.feedbackNote !== undefined || params.alternativeProposal !== undefined) {
      const targetHyKey = params.hypothesisKey || nextDiag.selectedHypothesisId;
      const patchStep = (s: TechDiagnosisStep): TechDiagnosisStep => {
        const matchesId = params.stepId && s.stepId === params.stepId;
        const matchesNum = typeof params.stepNumber === 'number' && s.stepNumber === params.stepNumber;
        if (!matchesId && !matchesNum) return s;

        const nextStatus = params.status
          ? (VALID_STEP_STATUSES.has(params.status) ? params.status : resolveStepExplicitStatus(s))
          : params.feedback === 'helped'
            ? 'completed'
            : params.feedback === 'failed'
              ? 'failed'
              : s.status;

        return {
          ...s,
          status: nextStatus,
          feedback: params.feedback !== undefined ? params.feedback : s.feedback,
          feedbackNote: params.feedbackNote !== undefined ? params.feedbackNote : s.feedbackNote,
          alternativeProposal:
            params.alternativeProposal !== undefined ? params.alternativeProposal : s.alternativeProposal
        };
      };

      if (Array.isArray(nextDiag.possibleCauses)) {
        nextDiag.possibleCauses = nextDiag.possibleCauses.map((c, idx) => {
          const cKey = c.hypothesisId || `cause_${idx}`;
          if (!targetHyKey || cKey === targetHyKey) {
            return Array.isArray(c.steps) ? { ...c, steps: c.steps.map(patchStep) } : c;
          }
          return c;
        });
      }
      if (Array.isArray(nextDiag.safeSteps)) {
        nextDiag.safeSteps = nextDiag.safeSteps.map(patchStep);
      }
    }

    existing.diagnosis = nextDiag;
    existing.updatedAt = new Date().toISOString();
    this.persist();

    return {
      status: 'ok',
      record: JSON.parse(JSON.stringify(existing))
    };
  }

  /**
   * Utrwala pogłębioną analizę hipotezy źródłowej (Stage 7 — Poziom 1) w autorytatywnym zapisie.
   */
  public applyHypothesisDeepening(params: {
    diagnosticId: string;
    caller: SupportCallerIdentity;
    hypothesisId?: string;
    hypothesisKey?: string;
    hypothesisTitle?: string;
    deepenedAnalysis: TechHypothesisDeepening;
  }):
    | { status: 'ok'; record: StoredSupportRecord; hypothesisId: string; hypothesisKey: string }
    | { status: 'not_found' }
    | { status: 'hypothesis_not_found' }
    | { status: 'forbidden' } {
    const id = typeof params.diagnosticId === 'string' ? params.diagnosticId.trim() : '';
    const existing = this.state.records[id];
    if (!existing) return { status: 'not_found' };

    const callerOwner = resolveSupportOwnerKey(params.caller);
    if (!callerOwner || existing.ownerKey !== callerOwner) {
      return { status: 'forbidden' };
    }

    const causes = existing.diagnosis.possibleCauses || [];
    const targetIdx = causes.findIndex((c, idx) => {
      const key = c.hypothesisId || `cause_${idx}`;
      if (params.hypothesisId && c.hypothesisId === params.hypothesisId) return true;
      if (params.hypothesisKey && key === params.hypothesisKey) return true;
      if (
        params.hypothesisTitle &&
        c.cause.trim().toLowerCase() === params.hypothesisTitle.trim().toLowerCase()
      ) {
        return true;
      }
      return false;
    });

    if (targetIdx < 0) {
      return { status: 'hypothesis_not_found' };
    }

    const targetCause = causes[targetIdx];
    const resolvedHyKey = targetCause.hypothesisId || `cause_${targetIdx}`;
    const resolvedHyId = targetCause.hypothesisId || resolvedHyKey;

    const savedAnalysis: TechHypothesisDeepening = {
      ...params.deepenedAnalysis,
      hypothesisId: resolvedHyId,
      updatedAt: params.deepenedAnalysis.updatedAt || new Date().toISOString()
    };

    const nextDiag: TechDiagnosis = JSON.parse(JSON.stringify(existing.diagnosis));
    nextDiag.possibleCauses[targetIdx] = {
      ...nextDiag.possibleCauses[targetIdx],
      deepenedAnalysis: savedAnalysis
    };

    existing.diagnosis = nextDiag;
    existing.updatedAt = new Date().toISOString();
    this.persist();

    return {
      status: 'ok',
      record: JSON.parse(JSON.stringify(existing)),
      hypothesisId: resolvedHyId,
      hypothesisKey: resolvedHyKey
    };
  }

  /**
   * Utrwala pogłębioną analizę konkretnego kroku naprawczego (Stage 7 — Poziom 2) w autorytatywnym zapisie.
   */
  public applyStepDeepening(params: {
    diagnosticId: string;
    caller: SupportCallerIdentity;
    hypothesisKey?: string;
    stepId?: string;
    stepNumber?: number;
    deepenedExplanation: string;
    deepenedDetails?: TechStepDeepening;
  }):
    | { status: 'ok'; record: StoredSupportRecord }
    | { status: 'not_found' }
    | { status: 'forbidden' } {
    const id = typeof params.diagnosticId === 'string' ? params.diagnosticId.trim() : '';
    const existing = this.state.records[id];
    if (!existing) return { status: 'not_found' };

    const callerOwner = resolveSupportOwnerKey(params.caller);
    if (!callerOwner || existing.ownerKey !== callerOwner) {
      return { status: 'forbidden' };
    }

    const nextDiag: TechDiagnosis = JSON.parse(JSON.stringify(existing.diagnosis));
    const patchStep = (s: TechDiagnosisStep): TechDiagnosisStep => {
      const matchesId = Boolean(params.stepId && s.stepId === params.stepId);
      const matchesNum = !params.stepId && typeof params.stepNumber === 'number' && s.stepNumber === params.stepNumber;
      const fallbackNumMatch =
        Boolean(params.stepId) &&
        !s.stepId &&
        typeof params.stepNumber === 'number' &&
        s.stepNumber === params.stepNumber;
      if (!matchesId && !matchesNum && !fallbackNumMatch) return s;

      return {
        ...s,
        deepenedExplanation: params.deepenedExplanation,
        deepenedDetails: params.deepenedDetails
          ? {
              ...params.deepenedDetails,
              stepId: s.stepId || params.deepenedDetails.stepId
            }
          : s.deepenedDetails
      };
    };

    if (Array.isArray(nextDiag.possibleCauses)) {
      nextDiag.possibleCauses = nextDiag.possibleCauses.map((c, idx) => {
        const cKey = c.hypothesisId || `cause_${idx}`;
        if (!params.hypothesisKey || cKey === params.hypothesisKey || params.stepId) {
          return Array.isArray(c.steps) ? { ...c, steps: c.steps.map(patchStep) } : c;
        }
        return c;
      });
    }
    if (Array.isArray(nextDiag.safeSteps)) {
      nextDiag.safeSteps = nextDiag.safeSteps.map(patchStep);
    }

    existing.diagnosis = nextDiag;
    existing.updatedAt = new Date().toISOString();
    existing.diagnosis.updatedAt = existing.updatedAt;
    this.persist();

    return {
      status: 'ok',
      record: JSON.parse(JSON.stringify(existing))
    };
  }

  /**
   * Zmienia krótki edytowalny tytuł diagnozy w autorytatywnym zapisie (Stage 8).
   */
  public renameRecord(params: {
    diagnosticId: string;
    caller: SupportCallerIdentity;
    title: string;
  }):
    | { status: 'ok'; record: StoredSupportRecord; shortTitle: string }
    | { status: 'not_found' }
    | { status: 'forbidden' }
    | { status: 'invalid' } {
    const id = typeof params.diagnosticId === 'string' ? params.diagnosticId.trim() : '';
    const cleanTitle = typeof params.title === 'string' ? params.title.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
    if (!cleanTitle) return { status: 'invalid' };
    const existing = this.state.records[id];
    if (!existing) return { status: 'not_found' };

    const callerOwner = resolveSupportOwnerKey(params.caller);
    if (!callerOwner || existing.ownerKey !== callerOwner) {
      return { status: 'forbidden' };
    }

    const nowIso = new Date().toISOString();
    existing.diagnosis = {
      ...existing.diagnosis,
      shortTitle: cleanTitle,
      updatedAt: nowIso
    };
    existing.updatedAt = nowIso;
    this.persist();

    return {
      status: 'ok',
      record: JSON.parse(JSON.stringify(existing)),
      shortTitle: cleanTitle
    };
  }

  /**
   * Aktualizuje status cyklu życia diagnozy (diagnosed | in_progress | resolved) (Stage 8).
   */
  public updateRecordStatus(params: {
    diagnosticId: string;
    caller: SupportCallerIdentity;
    status: 'diagnosed' | 'in_progress' | 'resolved';
  }):
    | { status: 'ok'; record: StoredSupportRecord }
    | { status: 'not_found' }
    | { status: 'forbidden' }
    | { status: 'invalid' } {
    const id = typeof params.diagnosticId === 'string' ? params.diagnosticId.trim() : '';
    if (params.status !== 'diagnosed' && params.status !== 'in_progress' && params.status !== 'resolved') {
      return { status: 'invalid' };
    }
    const existing = this.state.records[id];
    if (!existing) return { status: 'not_found' };

    const callerOwner = resolveSupportOwnerKey(params.caller);
    if (!callerOwner || existing.ownerKey !== callerOwner) {
      return { status: 'forbidden' };
    }

    const nowIso = new Date().toISOString();
    existing.diagnosis = {
      ...existing.diagnosis,
      status: params.status,
      updatedAt: nowIso
    };
    existing.updatedAt = nowIso;
    this.persist();

    return {
      status: 'ok',
      record: JSON.parse(JSON.stringify(existing))
    };
  }

  /**
   * Idempotentny zapis diagnozy użytkownika na serwerze z deduplikacją po diagnosticId (Stage 9).
   */
  public markRecordSaved(params: {
    diagnosticId: string;
    caller: SupportCallerIdentity;
  }):
    | { status: 'ok'; alreadySaved: boolean; savedAt: string; record: StoredSupportRecord }
    | { status: 'not_found' }
    | { status: 'forbidden' } {
    const id = typeof params.diagnosticId === 'string' ? params.diagnosticId.trim() : '';
    const existing = this.state.records[id];
    if (!existing) return { status: 'not_found' };

    const callerOwner = resolveSupportOwnerKey(params.caller);
    if (!callerOwner || existing.ownerKey !== callerOwner) {
      return { status: 'forbidden' };
    }

    const alreadySaved = Boolean(existing.savedAt || existing.diagnosis?.savedAt);
    const savedAt = existing.savedAt || existing.diagnosis?.savedAt || new Date().toISOString();
    existing.savedAt = savedAt;
    existing.diagnosis = {
      ...existing.diagnosis,
      savedAt
    };
    existing.updatedAt = new Date().toISOString();
    this.persist();

    return {
      status: 'ok',
      alreadySaved,
      savedAt,
      record: JSON.parse(JSON.stringify(existing))
    };
  }

  /**
   * Lista zapisanych raportów przypisanych ściśle do aktualnego właściciela (Stage 9).
   */
  public listSavedRecords(caller: SupportCallerIdentity): StoredSupportRecord[] {
    const callerOwner = resolveSupportOwnerKey(caller);
    if (!callerOwner) return [];
    return Object.values(this.state.records)
      .filter((r) => r.ownerKey === callerOwner && Boolean(r.savedAt || r.diagnosis?.savedAt))
      .sort((a, b) => (b.savedAt || b.updatedAt).localeCompare(a.savedAt || a.updatedAt))
      .map((r) => JSON.parse(JSON.stringify(r)));
  }

  /**
   * Lists prior technical support records belonging strictly to the verified caller,
   * ordered from newest to oldest, with optional limit and current-diagnosis exclusion.
   */
  public listAuthorizedRecords(
    caller: SupportCallerIdentity,
    options?: { limit?: number; excludeDiagnosticId?: string }
  ): StoredSupportRecord[] {
    const callerOwner = resolveSupportOwnerKey(caller);
    if (!callerOwner) return [];
    const maxLimit = Math.max(1, Math.min(20, Number(options?.limit) || 5));
    const excludeId = typeof options?.excludeDiagnosticId === 'string' ? options.excludeDiagnosticId.trim() : '';
    return Object.values(this.state.records)
      .filter((r) => r.ownerKey === callerOwner && (!excludeId || r.diagnosticId !== excludeId))
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))
      .slice(0, maxLimit)
      .map((r) => JSON.parse(JSON.stringify(r)));
  }

  /**
   * Bezpieczne usunięcie pojedynczego rekordu diagnozy po ścisłej weryfikacji właściciela.
   */
  public deleteAuthorizedRecord(
    diagnosticId: string,
    caller: SupportCallerIdentity
  ): { status: 'ok'; diagnosticId: string } | { status: 'not_found' } | { status: 'forbidden' } {
    const id = typeof diagnosticId === 'string' ? diagnosticId.trim() : '';
    const existing = this.state.records[id];
    if (!existing) return { status: 'not_found' };

    const callerOwner = resolveSupportOwnerKey(caller);
    if (!callerOwner || existing.ownerKey !== callerOwner) {
      return { status: 'forbidden' };
    }

    delete this.state.records[id];
    this.persist();
    return { status: 'ok', diagnosticId: id };
  }

  /**
   * Bezpieczne usunięcie wyłącznie własnych rekordów diagnozy aktualnego użytkownika/sesji.
   */
  public clearAuthorizedRecords(
    caller: SupportCallerIdentity
  ): { status: 'ok'; deletedCount: number } | { status: 'unauthorized' } {
    const callerOwner = resolveSupportOwnerKey(caller);
    if (!callerOwner) return { status: 'unauthorized' };

    let deletedCount = 0;
    for (const [id, rec] of Object.entries(this.state.records)) {
      if (rec.ownerKey === callerOwner) {
        delete this.state.records[id];
        deletedCount++;
      }
    }
    if (deletedCount > 0) {
      this.persist();
    }
    return { status: 'ok', deletedCount };
  }
}

export interface SupportSharePersistenceAdapter {
  load(): SupportShareStoreState | null;
  save(state: SupportShareStoreState): void;
}

/**
 * Bezpieczny magazyn publicznych linków udostępniania raportów Tech Support (Stage 9):
 * - Losowe tokeny sup_sh_<24 hex> (96 bitów entropii)
 * - Domyślna redakcja prywatnych danych, kontekstu oraz nazw załączników bez zgody użytkownika
 * - Ścisła weryfikacja właściciela i natychmiastowe cofanie dostępu (DELETE)
 */
export class SupportShareStore {
  private state: SupportShareStoreState;
  private persistence?: SupportSharePersistenceAdapter;

  constructor(options?: { persistence?: SupportSharePersistenceAdapter }) {
    this.persistence = options?.persistence;
    const loaded = this.persistence?.load();
    if (loaded && loaded.shares && typeof loaded.shares === 'object') {
      this.state = {
        version: typeof loaded.version === 'number' ? loaded.version : 1,
        shares: { ...loaded.shares }
      };
    } else {
      this.state = { version: 1, shares: {} };
    }
  }

  private persist(): void {
    this.persistence?.save(this.state);
  }

  public createOrUpdateShare(params: {
    caller: SupportCallerIdentity;
    diagnosticId?: string;
    diagnosis: TechDiagnosis;
    consent?: SupportSharePrivacyConsent;
  }):
    | { status: 'ok'; shareId: string; entry: StoredSupportShareEntry }
    | { status: 'unauthorized' } {
    const ownerKey = resolveSupportOwnerKey(params.caller);
    if (!ownerKey) {
      return { status: 'unauthorized' };
    }

    const cleanDiagId = typeof params.diagnosticId === 'string' && params.diagnosticId.trim()
      ? params.diagnosticId.trim()
      : undefined;
    const nowIso = new Date().toISOString();

    const existingActive = cleanDiagId
      ? Object.values(this.state.shares).find(
          (s) => s.ownerKey === ownerKey && s.diagnosticId === cleanDiagId
        )
      : undefined;

    const shareId = existingActive?.shareId || mintShareToken();
    const includeContext = Boolean(params.consent?.includeContext);
    const includeAttachments = Boolean(params.consent?.includeAttachments);
    const sanitizedReport = sanitizeDiagnosisForShare(params.diagnosis, {
      includeContext,
      includeAttachments
    });

    const entry: StoredSupportShareEntry = {
      shareId,
      ownerKey,
      diagnosticId: cleanDiagId,
      includeContext,
      includeAttachments,
      report: sanitizedReport,
      createdAt: existingActive?.createdAt || nowIso,
      updatedAt: nowIso
    };

    this.state.shares[shareId] = entry;
    this.persist();

    return {
      status: 'ok',
      shareId,
      entry: JSON.parse(JSON.stringify(entry))
    };
  }

  public getPublicShare(shareId: string): {
    status: 'ok';
    shareId: string;
    report: ReturnType<typeof sanitizeDiagnosisForShare>;
    createdAt: string;
  } | { status: 'not_found' } {
    const id = typeof shareId === 'string' ? shareId.trim() : '';
    if (!id) return { status: 'not_found' };
    const found = this.state.shares[id];
    if (!found) return { status: 'not_found' };

    return {
      status: 'ok',
      shareId: found.shareId,
      report: JSON.parse(JSON.stringify(found.report)),
      createdAt: found.createdAt
    };
  }

  public getOwnedActiveShareByDiagnosticId(
    diagnosticId: string,
    caller: SupportCallerIdentity
  ): StoredSupportShareEntry | null {
    const ownerKey = resolveSupportOwnerKey(caller);
    const cleanDiagId = typeof diagnosticId === 'string' ? diagnosticId.trim() : '';
    if (!ownerKey || !cleanDiagId) return null;
    const found = Object.values(this.state.shares).find(
      (s) => s.ownerKey === ownerKey && s.diagnosticId === cleanDiagId
    );
    return found ? JSON.parse(JSON.stringify(found)) : null;
  }

  public revokeShare(
    shareId: string,
    caller: SupportCallerIdentity
  ): { status: 'ok'; shareId: string } | { status: 'not_found' } | { status: 'forbidden' } {
    const id = typeof shareId === 'string' ? shareId.trim() : '';
    const found = this.state.shares[id];
    if (!found) return { status: 'not_found' };

    const callerOwner = resolveSupportOwnerKey(caller);
    if (!callerOwner || found.ownerKey !== callerOwner) {
      return { status: 'forbidden' };
    }

    delete this.state.shares[id];
    this.persist();
    return { status: 'ok', shareId: id };
  }
}
