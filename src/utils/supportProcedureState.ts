import type {
  RepairStepStatus,
  TechDiagnosis,
  TechDiagnosisCause,
  TechDiagnosisStep
} from '../types/index.ts';

export type ProcedureStepAction =
  | 'complete_and_next'
  | 'skip_and_next'
  | 'prev'
  | 'go_to'
  | 'mark_completed'
  | 'mark_skipped'
  | 'mark_failed';

export interface RepairStepStatusMeta {
  label: string;
  shortLabel: string;
  pillClass: string;
}

export const REPAIR_STEP_STATUS_META: Record<RepairStepStatus, RepairStepStatusMeta> = {
  not_started: {
    label: 'Nie rozpoczęto',
    shortLabel: 'Oczekuje',
    pillClass: 'bg-white/[0.05] text-slate-300 border-white/15'
  },
  current: {
    label: 'Aktualny krok',
    shortLabel: 'Aktualny',
    pillClass: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50'
  },
  completed: {
    label: 'Ukończony',
    shortLabel: 'Ukończony',
    pillClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45'
  },
  skipped: {
    label: 'Pominięty',
    shortLabel: 'Pominięty',
    pillClass: 'bg-amber-500/15 text-amber-200 border-amber-400/35 border-dashed'
  },
  failed: {
    label: 'Zgłoszono problem',
    shortLabel: 'Problem',
    pillClass: 'bg-rose-500/20 text-rose-200 border-rose-400/45'
  }
};

export function getCauseProcedureKey(cause?: TechDiagnosisCause | null, index = 0): string {
  if (cause?.hypothesisId && cause.hypothesisId.trim()) {
    return cause.hypothesisId.trim();
  }
  return `cause_${index}`;
}

export function resolveActiveHypothesisKey(diagnosis?: TechDiagnosis | null): string {
  if (!diagnosis || !Array.isArray(diagnosis.possibleCauses) || diagnosis.possibleCauses.length === 0) {
    return 'default';
  }
  if (diagnosis.selectedHypothesisId) {
    const idx = diagnosis.possibleCauses.findIndex(
      (c, i) => getCauseProcedureKey(c, i) === diagnosis.selectedHypothesisId
    );
    if (idx >= 0) {
      return getCauseProcedureKey(diagnosis.possibleCauses[idx], idx);
    }
  }
  return getCauseProcedureKey(diagnosis.possibleCauses[0], 0);
}

export function resolveStepExplicitStatus(
  step: Partial<TechDiagnosisStep>,
  isFocused = false
): RepairStepStatus {
  if (step.status === 'completed') return 'completed';
  if (step.status === 'skipped') return 'skipped';
  if (step.status === 'failed') return 'failed';
  if (step.feedback === 'helped') return 'completed';
  if (step.feedback === 'failed') return 'failed';
  if (step.status === 'current' || isFocused) return 'current';
  return 'not_started';
}

export function resolveStepsForHypothesis(
  diagnosis: TechDiagnosis,
  hypothesisKey?: string
): {
  hypothesisKey: string;
  cause: TechDiagnosisCause | null;
  steps: TechDiagnosisStep[];
  isSharedFallback: boolean;
} {
  const causes = Array.isArray(diagnosis.possibleCauses) ? diagnosis.possibleCauses : [];
  const targetKey = hypothesisKey || resolveActiveHypothesisKey(diagnosis);

  let matchedIdx = causes.findIndex((c, i) => getCauseProcedureKey(c, i) === targetKey);
  if (matchedIdx < 0 && causes.length > 0) {
    matchedIdx = 0;
  }
  const cause = matchedIdx >= 0 ? causes[matchedIdx] : null;
  const resolvedKey = cause ? getCauseProcedureKey(cause, matchedIdx) : 'default';

  if (cause && Array.isArray(cause.steps) && cause.steps.length > 0) {
    return {
      hypothesisKey: resolvedKey,
      cause,
      steps: cause.steps,
      isSharedFallback: false
    };
  }

  const allSafeSteps = Array.isArray(diagnosis.safeSteps) ? diagnosis.safeSteps : [];
  const taggedForCause = cause?.hypothesisId
    ? allSafeSteps.filter((s) => s.hypothesisId === cause.hypothesisId)
    : [];

  if (taggedForCause.length > 0) {
    return {
      hypothesisKey: resolvedKey,
      cause,
      steps: taggedForCause,
      isSharedFallback: false
    };
  }

  return {
    hypothesisKey: resolvedKey,
    cause,
    steps: allSafeSteps,
    isSharedFallback: causes.length > 1
  };
}

/**
 * Czyste przejście kroku w procedurze (one-step-at-a-time).
 * Gwarantuje, że pominięcie lub przeskok w przód NIGDY nie oznacza kroku jako ukończony ('completed').
 */
export function transitionProcedureStep(params: {
  steps: TechDiagnosisStep[];
  currentIndex: number;
  action: ProcedureStepAction;
  targetIndex?: number;
}): { steps: TechDiagnosisStep[]; nextIndex: number } {
  const rawSteps = Array.isArray(params.steps) ? params.steps : [];
  if (rawSteps.length === 0) {
    return { steps: [], nextIndex: 0 };
  }

  const maxIdx = rawSteps.length - 1;
  const curIdx = Math.max(0, Math.min(maxIdx, Math.floor(params.currentIndex || 0)));
  const updated = rawSteps.map((s) => ({ ...s }));

  const activateTarget = (idx: number) => {
    const s = updated[idx];
    if (!s) return;
    if (s.status !== 'completed' && s.status !== 'skipped' && s.status !== 'failed') {
      s.status = 'current';
    }
  };

  let nextIdx = curIdx;

  switch (params.action) {
    case 'complete_and_next': {
      updated[curIdx] = {
        ...updated[curIdx],
        status: 'completed',
        feedback: updated[curIdx].feedback || 'helped'
      };
      nextIdx = Math.min(maxIdx, curIdx + 1);
      if (nextIdx !== curIdx) {
        activateTarget(nextIdx);
      }
      break;
    }

    case 'skip_and_next': {
      // Krok pominięty jawnie dostaje status 'skipped' — NIGDY 'completed'!
      updated[curIdx] = {
        ...updated[curIdx],
        status: 'skipped'
      };
      nextIdx = Math.min(maxIdx, curIdx + 1);
      if (nextIdx !== curIdx) {
        activateTarget(nextIdx);
      }
      break;
    }

    case 'prev': {
      if (updated[curIdx].status === 'current') {
        updated[curIdx] = { ...updated[curIdx], status: 'not_started' };
      }
      nextIdx = Math.max(0, curIdx - 1);
      activateTarget(nextIdx);
      break;
    }

    case 'go_to': {
      const target = Math.max(0, Math.min(maxIdx, Math.floor(params.targetIndex ?? curIdx)));
      if (target !== curIdx && updated[curIdx].status === 'current') {
        // Opuszczenie aktualnego kroku przez przeskok NIE zalicza go jako ukończonego!
        updated[curIdx] = { ...updated[curIdx], status: 'not_started' };
      }
      nextIdx = target;
      activateTarget(nextIdx);
      break;
    }

    case 'mark_completed': {
      const target = Math.max(0, Math.min(maxIdx, Math.floor(params.targetIndex ?? curIdx)));
      updated[target] = {
        ...updated[target],
        status: 'completed',
        feedback: 'helped'
      };
      nextIdx = target;
      break;
    }

    case 'mark_skipped': {
      const target = Math.max(0, Math.min(maxIdx, Math.floor(params.targetIndex ?? curIdx)));
      updated[target] = {
        ...updated[target],
        status: 'skipped'
      };
      nextIdx = target;
      break;
    }

    case 'mark_failed': {
      const target = Math.max(0, Math.min(maxIdx, Math.floor(params.targetIndex ?? curIdx)));
      updated[target] = {
        ...updated[target],
        status: 'failed',
        feedback: 'failed'
      };
      nextIdx = target;
      break;
    }
  }

  return { steps: updated, nextIndex: nextIdx };
}

export function applyProcedureTransitionToDiagnosis(
  diagnosis: TechDiagnosis,
  action: ProcedureStepAction,
  options?: { hypothesisKey?: string; targetIndex?: number }
): TechDiagnosis {
  const { hypothesisKey, cause, steps, isSharedFallback } = resolveStepsForHypothesis(
    diagnosis,
    options?.hypothesisKey
  );
  const currentIndex = diagnosis.activeProcedureStepIndex?.[hypothesisKey] ?? 0;
  const { steps: nextSteps, nextIndex } = transitionProcedureStep({
    steps,
    currentIndex,
    action,
    targetIndex: options?.targetIndex
  });

  const nextCauses = (diagnosis.possibleCauses || []).map((c, idx) => {
    const key = getCauseProcedureKey(c, idx);
    if (!isSharedFallback && key === hypothesisKey && Array.isArray(c.steps) && c.steps.length > 0) {
      return { ...c, steps: nextSteps };
    }
    return c;
  });

  const updatedById = new Map<string, TechDiagnosisStep>();
  for (const s of nextSteps) {
    if (s.stepId) updatedById.set(s.stepId, s);
  }

  const nextSafeSteps =
    isSharedFallback || !cause || !Array.isArray(cause.steps) || cause.steps.length === 0
      ? nextSteps
      : (diagnosis.safeSteps || []).map((s) => (s.stepId && updatedById.has(s.stepId) ? updatedById.get(s.stepId)! : s));

  return {
    ...diagnosis,
    selectedHypothesisId: hypothesisKey,
    activeProcedureStepIndex: {
      ...(diagnosis.activeProcedureStepIndex || {}),
      [hypothesisKey]: nextIndex
    },
    possibleCauses: nextCauses,
    safeSteps: nextSafeSteps
  };
}

export function computeProcedureProgressStats(steps: TechDiagnosisStep[] = []): {
  total: number;
  completedCount: number;
  skippedCount: number;
  failedCount: number;
  notStartedCount: number;
} {
  let completedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let notStartedCount = 0;

  for (let i = 0; i < steps.length; i++) {
    const st = resolveStepExplicitStatus(steps[i], false);
    if (st === 'completed') completedCount++;
    else if (st === 'skipped') skippedCount++;
    else if (st === 'failed') failedCount++;
    else notStartedCount++;
  }

  return {
    total: steps.length,
    completedCount,
    skippedCount,
    failedCount,
    notStartedCount
  };
}
