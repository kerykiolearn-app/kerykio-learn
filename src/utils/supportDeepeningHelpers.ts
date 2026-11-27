import type {
  TechDeepenSource,
  TechDiagnosisCause,
  TechDiagnosisStep,
  TechHypothesisDeepening,
  TechStepDeepening
} from '../types/index.ts';

/**
 * Pure (Node + browser safe) helpers for Stage 7 Two-Level Tech Support Deepening:
 * - Deciding when optional real web research is genuinely justified
 * - Strictly validating/filtering returned external sources against verified search hits
 * - Normalizing structured Level-1 (hypothesis) and Level-2 (step) deepening records
 */

const TRIVIAL_ACTION_PATTERNS: RegExp[] = [
  /^(uruchom|uruchom ponownie|zrestartuj|zapisz|otw[oó]rz|zamknij|od[śs]wie[żz]|sprawd[źz] kabel)\b/i
];

const FACTUAL_RESEARCH_SIGNAL_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\b0x[0-9a-f]{4,10}\b/i,
    reason: 'Konkretny kod błędu szesnastkowego wymagający weryfikacji dokumentacji'
  },
  {
    pattern: /\b(ERR_[A-Z0-9_]{3,}|STATUS_[A-Z0-9_]{3,}|CRITICAL_PROCESS_DIED|IRQL_NOT_LESS_OR_EQUAL|INACCESSIBLE_BOOT_DEVICE|SYSTEM_THREAD_EXCEPTION|KERNEL_DATA_INPAGE_ERROR|WHEA_UNCORRECTABLE_ERROR|ENOSPC|ECONNREFUSED|EACCES|EPERM|ETIMEDOUT|SQLITE_[A-Z_]+|CVE-\d{4}-\d{4,})\b/i,
    reason: 'Systemowy lub sieciowy kod wyjątku wymagający sprawdzenia zewnętrznej specyfikacji'
  },
  {
    pattern: /\bHTTP\s*(4\d\d|5\d\d)\b|\bb[łl][aą]d\s*(401|403|404|413|429|500|502|503|504|10\d{2}|8\d{3})\b/i,
    reason: 'Kod statusu protokołu lub komunikacji wymagający weryfikacji'
  },
  {
    pattern: /\b(HKEY_LOCAL_MACHINE|HKEY_CURRENT_USER|HKLM|HKCU|systemctl|journalctl|w32tm|w32time|Audiosrv|netsh|dism|sfc\s+\/scannow|chkdsk|bcdedit|diskpart|modprobe|iptables|nftables|nvme|pcie|tpm\s*2\.0|secure boot|uefi)\b/i,
    reason: 'Polecenie systemowe, klucz rejestru lub moduł jądra wymagający dokładnych flag/procedur'
  },
  {
    pattern: /\b(sterownik|driver|firmware|bios|mikrokod|kernel|wersja\s+\d+\.\d+|build\s+\d{4,}|windows\s*(10|11|server)|macos\s*[a-z]*\s*\d*|ubuntu\s*\d+|android\s*\d+|ios\s*\d+)\b/i,
    reason: 'Zależność od wersji systemu, sterownika lub oprogramowania układowego'
  }
];

function cleanSearchTokens(input: string): string {
  return String(input || '')
    .replace(/[`"'(){}[\]<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function shouldTriggerSupportWebResearch(params: {
  issueQuery?: string;
  targetTitle?: string;
  targetDescription?: string;
  errorCode?: string;
  deviceOrOs?: string;
  uncertaintyNote?: string;
  actionText?: string;
  commandOrAction?: string;
}): { needed: boolean; searchQuery: string; reason?: string } {
  const combined = cleanSearchTokens(
    [
      params.errorCode,
      params.targetTitle,
      params.issueQuery,
      params.commandOrAction,
      params.targetDescription,
      params.actionText,
      params.deviceOrOs,
      params.uncertaintyNote
    ]
      .filter(Boolean)
      .join(' ')
  );

  if (combined.length < 8) {
    return { needed: false, searchQuery: '' };
  }

  const shortTitle = cleanSearchTokens(params.targetTitle || '');
  const shortAction = cleanSearchTokens(params.actionText || '');
  const isPurelyTrivialStep =
    !params.errorCode &&
    !params.commandOrAction &&
    !params.uncertaintyNote &&
    TRIVIAL_ACTION_PATTERNS.some((rx) => rx.test(shortTitle || shortAction)) &&
    combined.length < 75;

  if (isPurelyTrivialStep) {
    return { needed: false, searchQuery: '' };
  }

  for (const signal of FACTUAL_RESEARCH_SIGNAL_PATTERNS) {
    if (signal.pattern.test(combined)) {
      const codeMatch = combined.match(/\b(0x[0-9a-f]{4,10}|ERR_[A-Z0-9_]{3,}|CVE-\d{4}-\d{4,})\b/i);
      const focusedParts = [
        cleanSearchTokens(params.errorCode || codeMatch?.[0] || ''),
        cleanSearchTokens(params.targetTitle || ''),
        cleanSearchTokens(params.deviceOrOs || ''),
        cleanSearchTokens(params.issueQuery || '').slice(0, 60)
      ].filter(Boolean);

      const searchQuery = cleanSearchTokens(focusedParts.join(' ')).slice(0, 110);
      return {
        needed: searchQuery.length >= 6,
        searchQuery,
        reason: signal.reason
      };
    }
  }

  return { needed: false, searchQuery: '' };
}

function normalizeHttpUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Strips any unverified / fabricated URLs so ONLY sources genuinely returned by the backend search service survive.
 */
export function filterVerifiedSupportSources(
  rawSources: unknown,
  allowedVerifiedSources: TechDeepenSource[] = []
): TechDeepenSource[] {
  const verifiedMap = new Map<string, TechDeepenSource>();
  for (const item of allowedVerifiedSources) {
    const href = normalizeHttpUrl(item?.url);
    if (!href) continue;
    verifiedMap.set(href, {
      title: String(item.title || href).trim().slice(0, 140),
      url: href,
      snippet: item.snippet ? String(item.snippet).trim().slice(0, 260) : undefined,
      sourceType: item.sourceType
    });
  }

  if (verifiedMap.size === 0) {
    return [];
  }

  const chosen: TechDeepenSource[] = [];
  const seen = new Set<string>();

  if (Array.isArray(rawSources)) {
    for (const candidate of rawSources) {
      const href = normalizeHttpUrl((candidate as any)?.url);
      if (!href || !verifiedMap.has(href) || seen.has(href)) continue;
      const verified = verifiedMap.get(href)!;
      seen.add(href);
      chosen.push(verified);
      if (chosen.length >= 5) break;
    }
  }

  // If the AI omitted citations array despite verified facts being retrieved and used, expose the fetched backend hits truthfully.
  if (chosen.length === 0) {
    for (const verified of verifiedMap.values()) {
      if (seen.has(verified.url)) continue;
      seen.add(verified.url);
      chosen.push(verified);
      if (chosen.length >= 4) break;
    }
  }

  return chosen;
}

function normalizeStringArray(raw: unknown, maxItems = 6, maxLen = 280): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .map((item) => (typeof item === 'string' ? item.trim().slice(0, maxLen) : ''))
    .filter(Boolean)
    .slice(0, maxItems);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function normalizeHypothesisDeepening(
  raw: any,
  allowedSources: TechDeepenSource[] = []
): TechHypothesisDeepening | undefined {
  if (!raw || typeof raw !== 'object') return undefined;

  const summary = typeof raw.summary === 'string' ? raw.summary.trim().slice(0, 1400) : '';
  const mechanism =
    typeof raw.rootCauseMechanism === 'string' ? raw.rootCauseMechanism.trim().slice(0, 2600) : '';
  if (!summary && !mechanism) return undefined;

  const sources = filterVerifiedSupportSources(raw.sources, allowedSources);
  const researchConducted = Boolean((raw.researchConducted || raw.researchUsed) && sources.length > 0) || sources.length > 0;

  return {
    ...(typeof raw.hypothesisId === 'string' && raw.hypothesisId.trim()
      ? { hypothesisId: raw.hypothesisId.trim() }
      : {}),
    summary: summary || mechanism.slice(0, 320),
    rootCauseMechanism: mechanism || summary,
    diagnosticIndicators: normalizeStringArray(raw.diagnosticIndicators, 6, 260),
    distinguishingTests: normalizeStringArray(raw.distinguishingTests, 5, 280),
    risksAndEdgeCases: normalizeStringArray(raw.risksAndEdgeCases, 5, 260),
    researchConducted,
    sources: sources.length > 0 ? sources : undefined,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt : new Date().toISOString()
  };
}

export function normalizeStepDeepening(
  raw: any,
  allowedSources: TechDeepenSource[] = []
): TechStepDeepening | undefined {
  if (!raw || typeof raw !== 'object') return undefined;

  const deepenedExplanation =
    typeof raw.deepenedExplanation === 'string' ? raw.deepenedExplanation.trim().slice(0, 5000) : '';
  const underTheHood = typeof raw.underTheHood === 'string' ? raw.underTheHood.trim().slice(0, 2000) : '';
  if (!deepenedExplanation && !underTheHood) return undefined;

  const commandsWithFlags = Array.isArray(raw.commandsWithFlags)
    ? raw.commandsWithFlags
        .filter((c: any) => c && typeof c === 'object' && typeof c.command === 'string' && c.command.trim())
        .map((c: any) => ({
          command: c.command.trim().slice(0, 300),
          explanation: typeof c.explanation === 'string' ? c.explanation.trim().slice(0, 420) : ''
        }))
        .slice(0, 5)
    : undefined;

  const sources = filterVerifiedSupportSources(raw.sources, allowedSources);
  const researchConducted = Boolean((raw.researchConducted || raw.researchUsed) && sources.length > 0) || sources.length > 0;

  return {
    ...(typeof raw.stepId === 'string' && raw.stepId.trim() ? { stepId: raw.stepId.trim() } : {}),
    deepenedExplanation: deepenedExplanation || underTheHood,
    underTheHood: underTheHood || undefined,
    involvedComponents: normalizeStringArray(raw.involvedComponents, 6, 180),
    commandsWithFlags: commandsWithFlags && commandsWithFlags.length > 0 ? commandsWithFlags : undefined,
    permissionOrHangFallback:
      typeof raw.permissionOrHangFallback === 'string' && raw.permissionOrHangFallback.trim()
        ? raw.permissionOrHangFallback.trim().slice(0, 1200)
        : undefined,
    researchConducted,
    sources: sources.length > 0 ? sources : undefined,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt : new Date().toISOString()
  };
}

export function getHypothesisDeepenKey(
  diagId: string,
  cause: Pick<TechDiagnosisCause, 'hypothesisId' | 'cause'>,
  index = 0
): string {
  const hyPart = cause?.hypothesisId || `cause_${index}`;
  return `${diagId}__hyp__${hyPart}`;
}

export function getStepDeepenKeyForStep(
  diagId: string,
  step: Pick<TechDiagnosisStep, 'stepId' | 'stepNumber'>
): string {
  return step.stepId ? `${diagId}_${step.stepId}` : `${diagId}_step_${step.stepNumber}`;
}
