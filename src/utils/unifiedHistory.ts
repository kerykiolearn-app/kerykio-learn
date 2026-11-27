import type {
  Conversation,
  TechDiagnosis,
  UnifiedHistoryItem,
  UnifiedHistoryModule
} from '../types/index.ts';
import type {
  PersistentHelpHistoryItem,
  PersistentSupportHistoryItem
} from '../services/backgroundTaskService.ts';
import {
  formatSupportHistoryDateAndTime,
  getSupportCategoryLabel,
  resolveSupportDisplayTitle
} from './supportReportHelpers.ts';
import { resolveTutorSessionIdentity } from './tutorSessionIdentity.ts';

export interface UnifiedHistorySources {
  conversations: Conversation[];
  helpHistory: PersistentHelpHistoryItem[];
  supportHistory: PersistentSupportHistoryItem[];
  savedServerDiagnoses?: TechDiagnosis[];
  currentOwnerId?: string | null;
}

export interface UnifiedHistoryFeedResult {
  items: UnifiedHistoryItem[];
  counts: {
    all: number;
    chat: number;
    tutor: number;
    help: number;
    support: number;
  };
  mergedSupportItemsById: Record<string, PersistentSupportHistoryItem>;
}

const HELP_CATEGORY_LABELS: Record<string, string> = {
  telefon: 'Smartfon / Telefon',
  komputer: 'Komputer',
  internet: 'Internet i Wi-Fi',
  bezpieczenstwo: 'Bezpieczeństwo',
  nauka: 'Nauka i studia',
  technologia: 'Technologia',
  organizacja: 'Organizacja',
  procedury: 'Procedury i wnioski',
  zdrowie: 'Zdrowie',
  ogolne: 'Ogólne',
  inne: 'Inne'
};

export function normalizeHelpCategoryLabel(category?: string): string {
  const raw = String(category || '').trim();
  if (!raw) return 'Ogólne';
  const mapped = HELP_CATEGORY_LABELS[raw.toLowerCase()];
  if (mapped) return mapped;
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/**
 * Ścisła weryfikacja właściciela zapobiegająca mieszaniu wpisów między kontami / gościem.
 */
export function isHistoryOwnerAllowed(
  recordOwnerId: string | undefined | null,
  currentOwnerId?: string | null
): boolean {
  const expected = typeof currentOwnerId === 'string' ? currentOwnerId.trim() : '';
  if (!expected) return true;
  const owner = typeof recordOwnerId === 'string' ? recordOwnerId.trim() : '';
  if (!owner) return true;
  if (expected === 'guest' || expected.startsWith('guest')) {
    return owner === 'guest' || owner.startsWith('guest');
  }
  return owner === expected;
}

/**
 * Bezpieczne parsowanie znaczników czasu (ISO oraz polski format DD.MM[.YYYY], HH:MM).
 */
export function parseHistoryTimestampMs(...candidates: Array<string | undefined | null>): number {
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const text = raw.trim();
    if (!text) continue;

    // 1. Standard ISO / RFC date (odrzuć fałszywe trafienia krótkiego "DD.MM")
    if (/^\d{4}-\d{2}-\d{2}/.test(text) || text.includes('T') || text.includes('GMT')) {
      const parsed = Date.parse(text);
      if (!Number.isNaN(parsed)) return parsed;
    }

    // 2. Polski format DD.MM.YYYY[, HH:MM]
    const fullPl = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[,\s]+(\d{1,2}):(\d{2}))?/);
    if (fullPl) {
      const day = Number(fullPl[1]);
      const month = Number(fullPl[2]) - 1;
      const year = Number(fullPl[3]);
      const hour = fullPl[4] ? Number(fullPl[4]) : 0;
      const minute = fullPl[5] ? Number(fullPl[5]) : 0;
      const dt = new Date(year, month, day, hour, minute);
      if (!Number.isNaN(dt.getTime())) return dt.getTime();
    }

    // 3. Krótki format pl-PL DD.MM[, HH:MM]
    const shortPl = text.match(/^(\d{1,2})\.(\d{1,2})(?:[,\s]+(\d{1,2}):(\d{2}))?$/);
    if (shortPl) {
      const nowYear = new Date().getFullYear();
      const day = Number(shortPl[1]);
      const month = Number(shortPl[2]) - 1;
      const hour = shortPl[3] ? Number(shortPl[3]) : 0;
      const minute = shortPl[4] ? Number(shortPl[4]) : 0;
      const dt = new Date(nowYear, month, day, hour, minute);
      if (!Number.isNaN(dt.getTime())) return dt.getTime();
    }

    const fallback = Date.parse(text);
    if (!Number.isNaN(fallback)) return fallback;
  }
  return 0;
}

function buildConversationEntry(conv: Conversation): UnifiedHistoryItem {
  const isTutor = conv.type === 'tutor' || conv.id.startsWith('tutor-');
  const module: UnifiedHistoryModule = isTutor ? 'tutor' : 'chat';
  const messages = Array.isArray(conv.messages) ? conv.messages : [];
  const firstUserMsg = messages.find((m) => m.sender === 'user');
  const lastMsg = messages.length > 0 ? messages[messages.length - 1] : undefined;
  const hasAttachments = messages.some(
    (m) => Boolean(m.attachment) || (Array.isArray(m.attachments) && m.attachments.length > 0)
  );

  const subject = typeof conv.detectedSubject === 'string' && conv.detectedSubject.trim()
    ? conv.detectedSubject.trim()
    : undefined;
  const topic = typeof conv.detectedTopic === 'string' && conv.detectedTopic.trim()
    ? conv.detectedTopic.trim()
    : undefined;
  const durationMinutes =
    typeof conv.metadata?.durationMinutes === 'number' ? conv.metadata.durationMinutes : undefined;
  const engineLabel =
    typeof conv.metadata?.conversationEngineLabel === 'string'
      ? conv.metadata.conversationEngineLabel
      : undefined;
  const tutorIdentityInfo = isTutor ? resolveTutorSessionIdentity(conv) : undefined;

  const fallbackTitle = isTutor
    ? tutorIdentityInfo?.isLanguagePractice
      ? `Sesja z ${tutorIdentityInfo.tutorIdentity}`
      : 'Sesja z Tutorem Maya'
    : 'Rozmowa z AI';
  const title = (conv.title || '').trim() || fallbackTitle;
  const queryOrPreview =
    firstUserMsg?.text?.trim() ||
    (topic ? `Temat: ${topic}` : '') ||
    lastMsg?.text?.trim() ||
    'Brak wiadomości początkowej.';

  const msgTexts = messages
    .map((m) => m.text || '')
    .filter(Boolean)
    .join(' ');

  return {
    uid: `${module}:${conv.id}`,
    module,
    recordId: conv.id,
    ownerId: conv.userId,
    title,
    queryOrPreview,
    dateLabel: conv.createdAt || conv.updatedAt || 'Brak daty',
    timestampRaw: conv.updatedAt || conv.createdAt,
    sortTimestampMs: parseHistoryTimestampMs(conv.updatedAt, conv.createdAt),
    canRename: true,
    metadata: {
      messageCount: messages.length,
      lastMessagePreview: lastMsg?.text?.trim(),
      hasAttachments,
      subject,
      topic,
      durationMinutes,
      engineLabel,
      agentMode: tutorIdentityInfo?.agentMode,
      tutorIdentity: tutorIdentityInfo?.tutorIdentity
    },
    searchableText: [
      title,
      queryOrPreview,
      conv.createdAt,
      subject,
      topic,
      engineLabel,
      tutorIdentityInfo?.tutorIdentity,
      msgTexts
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
  };
}

function buildHelpEntry(item: PersistentHelpHistoryItem): UnifiedHistoryItem {
  const guide = item.guide;
  const steps = Array.isArray(guide?.steps) ? guide.steps : [];
  const totalSteps = steps.length;
  const completedCount = Array.isArray(guide?.completedSteps)
    ? guide.completedSteps.length
    : item.completed
      ? totalSteps
      : 0;
  const skippedCount = Array.isArray(guide?.skippedSteps) ? guide.skippedSteps.length : 0;
  const isCompleted = Boolean(item.completed || (totalSteps > 0 && completedCount >= totalSteps));
  const progressPercent =
    totalSteps > 0 ? Math.min(100, Math.round((completedCount / totalSteps) * 100)) : isCompleted ? 100 : 0;

  let helpStatusLabel = 'Nowy przewodnik';
  if (isCompleted) {
    helpStatusLabel = 'Ukończono';
  } else if (completedCount > 0 || skippedCount > 0) {
    helpStatusLabel = totalSteps > 0 ? `W trakcie (${completedCount}/${totalSteps})` : 'W trakcie';
  } else if (totalSteps > 0) {
    helpStatusLabel = `${totalSteps} ${totalSteps === 1 ? 'krok' : totalSteps < 5 ? 'kroki' : 'kroków'}`;
  }

  const helpCategory = normalizeHelpCategoryLabel(guide?.category || item.category);
  const title = (guide?.title || item.query || 'Przewodnik Pomocy').trim();
  const queryOrPreview =
    (item.query && item.query.trim()) ||
    (guide?.description && guide.description.trim()) ||
    (guide?.simplifiedExplanation && guide.simplifiedExplanation.trim()) ||
    title;

  const dateLabel =
    formatSupportHistoryDateAndTime(item.timestamp, guide?.createdAt).combinedLabel ||
    item.timestamp ||
    'Zapisano w Pomocy';

  const stepSearchText = steps.map((s) => `${s.title || ''} ${s.instructions || ''}`).join(' ');

  return {
    uid: `help:${item.id}`,
    module: 'help',
    recordId: item.id,
    canonicalId: item.assistanceId || guide?.assistanceId || guide?.id,
    ownerId: guide?.userId,
    title,
    queryOrPreview,
    dateLabel,
    timestampRaw: guide?.createdAt || item.timestamp,
    sortTimestampMs: parseHistoryTimestampMs(guide?.createdAt, item.timestamp),
    canRename: false,
    metadata: {
      helpCategory,
      helpCompletedSteps: completedCount,
      helpTotalSteps: totalSteps,
      helpSkippedSteps: skippedCount,
      helpProgressPercent: progressPercent,
      helpStatusLabel,
      isCompleted
    },
    searchableText: [
      title,
      queryOrPreview,
      guide?.description,
      guide?.simplifiedExplanation,
      helpCategory,
      helpStatusLabel,
      dateLabel,
      stepSearchText
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
  };
}

function buildSupportEntry(item: PersistentSupportHistoryItem): UnifiedHistoryItem {
  const diag = item.diagnosis;
  const canonicalId = diag?.diagnosticId || diag?.id || item.id;
  const title = resolveSupportDisplayTitle(diag, item.title, item.query);
  const queryOrPreview = (item.query || diag?.query || diag?.summaryOfProblem || title).trim();

  const rawStatus = item.status || diag?.status || (item.completed ? 'resolved' : 'diagnosed');
  const supportStatus: 'diagnosed' | 'in_progress' | 'resolved' =
    rawStatus === 'resolved' || item.completed
      ? 'resolved'
      : rawStatus === 'in_progress'
        ? 'in_progress'
        : 'diagnosed';

  const supportStatusLabel =
    supportStatus === 'resolved'
      ? 'Rozwiązano'
      : supportStatus === 'in_progress'
        ? 'W trakcie naprawy'
        : 'Zdiagnozowano';

  const causesList = Array.isArray(diag?.possibleCauses) ? diag.possibleCauses : [];
  const highCount = causesList.filter((c) => c.likelihood === 'wysokie').length;
  const confirmedFactsCount = causesList.filter((c) => Boolean(c.isFact)).length;

  let supportHypothesesSummary = 'Analiza wstępna';
  if (causesList.length > 0) {
    const noun =
      causesList.length === 1 ? 'hipoteza' : causesList.length < 5 ? 'hipotezy' : 'hipotez';
    if (confirmedFactsCount > 0) {
      supportHypothesesSummary = `${causesList.length} ${noun} • ${confirmedFactsCount} potwierdz.`;
    } else if (highCount > 0) {
      supportHypothesesSummary = `${causesList.length} ${noun} • ${highCount} wysokie`;
    } else {
      supportHypothesesSummary = `${causesList.length} ${noun}`;
    }
  }

  const supportCategory = getSupportCategoryLabel(diag?.category);
  const supportDeviceOrOs = diag?.contextFields?.deviceOrOs?.trim() || undefined;
  const { combinedLabel } = formatSupportHistoryDateAndTime(
    item.timestamp,
    item.createdAt || diag?.createdAt
  );
  const causesSearch = causesList.map((c) => `${c.cause || ''} ${c.description || ''}`).join(' ');

  return {
    uid: `support:${item.id}`,
    module: 'support',
    recordId: item.id,
    canonicalId,
    ownerId: diag?.userId,
    title,
    queryOrPreview,
    dateLabel: combinedLabel || item.timestamp || 'Zapisano we Wsparciu',
    timestampRaw: item.updatedAt || diag?.updatedAt || item.createdAt || diag?.createdAt || item.timestamp,
    sortTimestampMs: parseHistoryTimestampMs(
      item.updatedAt,
      diag?.updatedAt,
      item.createdAt,
      diag?.createdAt,
      item.timestamp
    ),
    canRename: true,
    metadata: {
      supportCategory,
      supportDeviceOrOs,
      supportStatus,
      supportStatusLabel,
      supportHypothesesCount: causesList.length,
      supportHighLikelihoodCount: highCount,
      supportConfirmedFactsCount: confirmedFactsCount,
      supportHypothesesSummary
    },
    searchableText: [
      title,
      queryOrPreview,
      supportCategory,
      supportDeviceOrOs,
      supportStatusLabel,
      supportHypothesesSummary,
      diag?.summaryOfProblem,
      combinedLabel,
      causesSearch
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
  };
}

/**
 * Scala lokalną historię Tech Support z autoryzowanymi zapisanymi raportami z serwera bez tworzenia duplikatów.
 */
export function mergeSupportHistorySources(
  localItems: PersistentSupportHistoryItem[],
  savedServerDiagnoses: TechDiagnosis[] = [],
  currentOwnerId?: string | null
): PersistentSupportHistoryItem[] {
  const result: PersistentSupportHistoryItem[] = [];
  const seenKeys = new Set<string>();

  const registerKeys = (item: PersistentSupportHistoryItem) => {
    seenKeys.add(item.id);
    if (item.diagnosis?.id) seenKeys.add(item.diagnosis.id);
    if (item.diagnosis?.diagnosticId) seenKeys.add(item.diagnosis.diagnosticId);
  };

  const serverById = new Map<string, TechDiagnosis>();
  for (const srv of savedServerDiagnoses) {
    if (!srv || !isHistoryOwnerAllowed(srv.userId, currentOwnerId)) continue;
    if (srv.diagnosticId) serverById.set(srv.diagnosticId, srv);
    if (srv.id) serverById.set(srv.id, srv);
  }

  for (const local of localItems) {
    if (!local?.diagnosis) continue;
    if (!isHistoryOwnerAllowed(local.diagnosis.userId, currentOwnerId)) continue;

    const srvMatch =
      (local.diagnosis.diagnosticId && serverById.get(local.diagnosis.diagnosticId)) ||
      (local.diagnosis.id && serverById.get(local.diagnosis.id)) ||
      serverById.get(local.id);

    const mergedDiagnosis: TechDiagnosis = srvMatch
      ? {
          ...local.diagnosis,
          ...srvMatch,
          shortTitle: local.title || srvMatch.shortTitle || local.diagnosis.shortTitle,
          status: srvMatch.status || local.status || local.diagnosis.status
        }
      : local.diagnosis;

    const mergedItem: PersistentSupportHistoryItem = {
      ...local,
      title: resolveSupportDisplayTitle(mergedDiagnosis, local.title, local.query),
      status: mergedDiagnosis.status || local.status,
      completed: mergedDiagnosis.status === 'resolved' || local.completed,
      updatedAt: mergedDiagnosis.updatedAt || local.updatedAt,
      diagnosis: mergedDiagnosis
    };

    registerKeys(mergedItem);
    result.push(mergedItem);
  }

  for (const srv of savedServerDiagnoses) {
    if (!srv || !isHistoryOwnerAllowed(srv.userId, currentOwnerId)) continue;
    const srvDiagId = srv.diagnosticId || srv.id;
    if (!srvDiagId || seenKeys.has(srvDiagId) || (srv.id && seenKeys.has(srv.id))) {
      continue;
    }
    const { combinedLabel } = formatSupportHistoryDateAndTime(undefined, srv.savedAt || srv.createdAt);
    const wrapped: PersistentSupportHistoryItem = {
      id: srvDiagId,
      title: resolveSupportDisplayTitle(srv, srv.shortTitle, srv.query),
      timestamp: combinedLabel,
      createdAt: srv.createdAt || srv.savedAt,
      updatedAt: srv.updatedAt || srv.savedAt,
      query: srv.query || srv.summaryOfProblem || 'Zapisany raport diagnostyczny',
      status: srv.status || 'diagnosed',
      completed: srv.status === 'resolved',
      diagnosis: {
        ...srv,
        id: srv.id || srvDiagId,
        diagnosticId: srv.diagnosticId || srvDiagId
      }
    };
    registerKeys(wrapped);
    result.push(wrapped);
  }

  return result;
}

/**
 * Wspólna warstwa odczytu i normalizacji historii ze wszystkich 4 modułów bez duplikowania bazowych rekordów.
 */
export function buildUnifiedHistoryFeed(sources: UnifiedHistorySources): UnifiedHistoryFeedResult {
  const owner = sources.currentOwnerId;
  const chatItems: UnifiedHistoryItem[] = [];
  const tutorItems: UnifiedHistoryItem[] = [];

  for (const conv of sources.conversations || []) {
    if (!conv || !isHistoryOwnerAllowed(conv.userId, owner)) continue;
    const entry = buildConversationEntry(conv);
    if (entry.module === 'tutor') {
      tutorItems.push(entry);
    } else {
      chatItems.push(entry);
    }
  }

  const helpItems: UnifiedHistoryItem[] = [];
  for (const item of sources.helpHistory || []) {
    if (!item?.guide || !isHistoryOwnerAllowed(item.guide.userId, owner)) continue;
    helpItems.push(buildHelpEntry(item));
  }

  const mergedSupport = mergeSupportHistorySources(
    sources.supportHistory || [],
    sources.savedServerDiagnoses || [],
    owner
  );
  const supportItems: UnifiedHistoryItem[] = [];
  const mergedSupportItemsById: Record<string, PersistentSupportHistoryItem> = {};
  for (const item of mergedSupport) {
    mergedSupportItemsById[item.id] = item;
    supportItems.push(buildSupportEntry(item));
  }

  const items = [...chatItems, ...tutorItems, ...helpItems, ...supportItems].sort((a, b) => {
    if (b.sortTimestampMs !== a.sortTimestampMs) {
      return b.sortTimestampMs - a.sortTimestampMs;
    }
    return a.uid.localeCompare(b.uid);
  });

  return {
    items,
    counts: {
      all: items.length,
      chat: chatItems.length,
      tutor: tutorItems.length,
      help: helpItems.length,
      support: supportItems.length
    },
    mergedSupportItemsById
  };
}

export function filterUnifiedHistoryItems(
  items: UnifiedHistoryItem[],
  filterModule: 'all' | UnifiedHistoryModule,
  searchQuery: string
): UnifiedHistoryItem[] {
  const moduleFiltered =
    filterModule === 'all' ? items : items.filter((item) => item.module === filterModule);

  const q = searchQuery.toLowerCase().trim();
  if (!q) return moduleFiltered;

  return moduleFiltered.filter((item) => item.searchableText.includes(q));
}
