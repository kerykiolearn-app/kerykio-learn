import type {
  TechDeepenSource,
  TechDiagnosis,
  TechDiagnosisCause,
  TechDiagnosisStep
} from '../types/index.ts';

/**
 * Pure (Node + browser safe) helpers for Stage 8:
 * - Short AI & editable diagnostic titles
 * - Compact history metadata pills (date, time, category, status, hypotheses)
 * - Structured 10-area report aggregations (evidence, feedback, conditional sources)
 */

const CATEGORY_LABEL_MAP: Record<string, string> = {
  komputer: 'Komputer',
  pc: 'Komputer',
  desktop: 'Komputer',
  laptop: 'Laptop / PC',
  telefon: 'Smartfon / Mobile',
  smartfon: 'Smartfon / Mobile',
  mobile: 'Smartfon / Mobile',
  internet: 'Sieć / Wi-Fi',
  siec: 'Sieć / Wi-Fi',
  sieć: 'Sieć / Wi-Fi',
  network: 'Sieć / Wi-Fi',
  wifi: 'Sieć / Wi-Fi',
  aplikacja: 'Aplikacja',
  apps: 'Aplikacja',
  app: 'Aplikacja',
  przegladarka: 'Przeglądarka',
  przeglądarka: 'Przeglądarka',
  browsers: 'Przeglądarka',
  sprzet: 'Sprzęt / Peryferia',
  sprzęt: 'Sprzęt / Peryferia',
  hardware: 'Sprzęt / Peryferia',
  system: 'System operacyjny',
  os: 'System operacyjny',
  konto: 'Konto / Dostęp',
  ogolne: 'Ogólne IT',
  ogólne: 'Ogólne IT'
};

export function getSupportCategoryLabel(category?: string): string {
  const clean = String(category || '').trim();
  if (!clean) return 'Ogólne IT';
  const mapped = CATEGORY_LABEL_MAP[clean.toLowerCase()];
  if (mapped) return mapped;
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function buildShortTitleFallback(text?: string, maxLen = 58): string {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/^Zgłoszenie:\s*/i, '')
    .trim();
  if (!clean) return 'Diagnoza techniczna';
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > 24 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}

export function resolveSupportDisplayTitle(
  diagnosis?: Partial<TechDiagnosis> | null,
  customHistoryTitle?: string,
  fallbackQuery?: string
): string {
  const manualOrHistoryTitle = typeof customHistoryTitle === 'string' ? customHistoryTitle.trim() : '';
  if (manualOrHistoryTitle) return manualOrHistoryTitle.slice(0, 120);

  const aiShortTitle = typeof diagnosis?.shortTitle === 'string' ? diagnosis.shortTitle.trim() : '';
  if (aiShortTitle) return aiShortTitle.slice(0, 120);

  const causeFallback =
    Array.isArray(diagnosis?.possibleCauses) && diagnosis!.possibleCauses.length > 0
      ? diagnosis!.possibleCauses[0].cause
      : '';

  return buildShortTitleFallback(diagnosis?.query || fallbackQuery || causeFallback);
}

export function formatSupportHistoryDateAndTime(
  legacyTimestamp?: string,
  isoCreatedAt?: string
): { dateLabel: string; timeLabel: string; combinedLabel: string } {
  const isoCandidate = typeof isoCreatedAt === 'string' ? isoCreatedAt.trim() : '';
  if (isoCandidate) {
    const dt = new Date(isoCandidate);
    if (!Number.isNaN(dt.getTime())) {
      const dateLabel = dt.toLocaleDateString('pl-PL', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
      });
      const timeLabel = dt.toLocaleTimeString('pl-PL', {
        hour: '2-digit',
        minute: '2-digit'
      });
      return { dateLabel, timeLabel, combinedLabel: `${dateLabel} • ${timeLabel}` };
    }
  }

  const rawLegacy = String(legacyTimestamp || '').trim();
  if (rawLegacy) {
    const match = rawLegacy.match(/^(.+?)[,\s]+(\d{1,2}:\d{2}(?::\d{2})?)$/);
    if (match) {
      return {
        dateLabel: match[1].replace(/[,\s]+$/, ''),
        timeLabel: match[2],
        combinedLabel: `${match[1].replace(/[,\s]+$/, '')} • ${match[2]}`
      };
    }
    return { dateLabel: rawLegacy, timeLabel: '', combinedLabel: rawLegacy };
  }

  return { dateLabel: 'Dzisiaj', timeLabel: '', combinedLabel: 'Dzisiaj' };
}

export function getSupportHypothesisSummary(diagnosis: Partial<TechDiagnosis> | null | undefined): {
  count: number;
  factCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  highestLikelihood: 'wysokie' | 'srednie' | 'niskie' | null;
  activeCause: TechDiagnosisCause | null;
  compactLabel: string;
} {
  const causes = Array.isArray(diagnosis?.possibleCauses) ? diagnosis!.possibleCauses : [];
  if (causes.length === 0) {
    return {
      count: 0,
      factCount: 0,
      highCount: 0,
      mediumCount: 0,
      lowCount: 0,
      highestLikelihood: null,
      activeCause: null,
      compactLabel: 'Hipotezy: 0'
    };
  }

  let factCount = 0;
  let highCount = 0;
  let mediumCount = 0;
  let lowCount = 0;
  for (const c of causes) {
    if (c.isFact) factCount += 1;
    if (c.likelihood === 'wysokie') highCount += 1;
    else if (c.likelihood === 'srednie') mediumCount += 1;
    else lowCount += 1;
  }

  const selectedId = diagnosis?.selectedHypothesisId;
  const activeCause =
    causes.find((c, idx) => (c.hypothesisId || `cause_${idx}`) === selectedId) || causes[0];
  const highestLikelihood: 'wysokie' | 'srednie' | 'niskie' =
    highCount > 0 ? 'wysokie' : mediumCount > 0 ? 'srednie' : 'niskie';

  const noun = causes.length === 1 ? 'hipoteza' : causes.length < 5 ? 'hipotezy' : 'hipotez';
  const suffix =
    factCount > 0
      ? `${factCount} z dowodów`
      : highCount > 0
        ? `${highCount} wysokie`
        : highestLikelihood === 'srednie'
          ? 'średnie prawd.'
          : 'robocza';

  return {
    count: causes.length,
    factCount,
    highCount,
    mediumCount,
    lowCount,
    highestLikelihood,
    activeCause,
    compactLabel: `${causes.length} ${noun} • ${suffix}`
  };
}

function normalizeSourceUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Collects ONLY real verified URLs across report-level sources, Level-1 hypothesis deepenings, and Level-2 step deepenings.
 */
export function collectVerifiedReportSources(diagnosis: Partial<TechDiagnosis> | null | undefined): Array<
  TechDeepenSource & { originLabel?: string }
> {
  if (!diagnosis) return [];
  const collected: Array<TechDeepenSource & { originLabel?: string }> = [];
  const seen = new Set<string>();

  const pushAll = (list: TechDeepenSource[] | undefined, originLabel: string) => {
    if (!Array.isArray(list)) return;
    for (const src of list) {
      const href = normalizeSourceUrl(src?.url);
      if (!href || seen.has(href)) continue;
      seen.add(href);
      collected.push({
        title: String(src.title || href).trim(),
        url: href,
        snippet: src.snippet ? String(src.snippet).trim() : undefined,
        sourceType: src.sourceType,
        originLabel
      });
    }
  };

  pushAll(diagnosis.sources, 'Analiza diagnostyczna');

  (diagnosis.possibleCauses || []).forEach((c, cIdx) => {
    if (c.deepenedAnalysis?.sources?.length) {
      pushAll(c.deepenedAnalysis.sources, `Hipoteza ${cIdx + 1}: ${c.cause}`);
    }
    (c.steps || []).forEach((s) => {
      if (s.deepenedDetails?.sources?.length) {
        pushAll(s.deepenedDetails.sources, `Krok ${s.stepNumber}: ${s.title || s.action.slice(0, 40)}`);
      }
    });
  });

  (diagnosis.safeSteps || []).forEach((s) => {
    if (s.deepenedDetails?.sources?.length) {
      pushAll(s.deepenedDetails.sources, `Krok ${s.stepNumber}: ${s.title || s.action.slice(0, 40)}`);
    }
  });

  return collected;
}

export function summarizeReportStepFeedback(
  steps: TechDiagnosisStep[] = []
): {
  totalSteps: number;
  helpedCount: number;
  failedCount: number;
  completedCount: number;
  skippedCount: number;
  entries: Array<{
    stepId?: string;
    stepNumber: number;
    title: string;
    feedback: 'helped' | 'failed';
    feedbackNote?: string;
    alternativeProposal?: string;
  }>;
} {
  let helpedCount = 0;
  let failedCount = 0;
  let completedCount = 0;
  let skippedCount = 0;
  const entries: Array<{
    stepId?: string;
    stepNumber: number;
    title: string;
    feedback: 'helped' | 'failed';
    feedbackNote?: string;
    alternativeProposal?: string;
  }> = [];

  for (const s of steps) {
    if (s.status === 'completed') completedCount += 1;
    if (s.status === 'skipped') skippedCount += 1;
    if (s.feedback === 'helped') {
      helpedCount += 1;
      entries.push({
        stepId: s.stepId,
        stepNumber: s.stepNumber,
        title: s.title || `Krok ${s.stepNumber}`,
        feedback: 'helped',
        feedbackNote: s.feedbackNote,
        alternativeProposal: s.alternativeProposal
      });
    } else if (s.feedback === 'failed') {
      failedCount += 1;
      entries.push({
        stepId: s.stepId,
        stepNumber: s.stepNumber,
        title: s.title || `Krok ${s.stepNumber}`,
        feedback: 'failed',
        feedbackNote: s.feedbackNote,
        alternativeProposal: s.alternativeProposal
      });
    }
  }

  return {
    totalSteps: steps.length,
    helpedCount,
    failedCount,
    completedCount,
    skippedCount,
    entries
  };
}
