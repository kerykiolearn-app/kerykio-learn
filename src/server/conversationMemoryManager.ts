export interface ConversationTurn {
  role: 'user' | 'assistant';
  text: string;
  timestamp?: string;
}

export interface ConversationRollingSummary {
  conversationId?: string;
  summarizedCount: number;
  totalMessages: number;
  currentTopic?: string;
  currentObjective?: string;
  keyFactsAndDecisions: string[];
  explanationsAlreadyGiven: string[];
  mistakesCorrected: string[];
  inConversationPreferences: string[];
  questionsAlreadyAsked: string[];
  unresolvedQuestions: string[];
  summaryText: string;
  updatedAt: string;
}

export interface ShortTermConversationState {
  activeTopic?: string;
  activeObjective?: string;
  inConversationPreferences: string[];
  questionsAlreadyAsked: string[];
  mistakesCorrected: string[];
  unresolvedQuestions: string[];
}

export interface ManagedConversationWindow {
  conversationId?: string;
  source: 'canonical' | 'client' | 'merged' | 'none';
  restoredAcrossSession: boolean;
  totalMessages: number;
  recentMessages: ConversationTurn[];
  summarizedOlderCount: number;
  rollingSummary: ConversationRollingSummary | null;
  shortTermState: ShortTermConversationState;
  promptDirectiveBlock: string;
}

export interface ConversationMetaInput {
  title?: string;
  detectedSubject?: string;
  detectedTopic?: string;
  existingSummary?: ConversationRollingSummary | null;
}

const GENERIC_CONVERSATION_TITLES = new Set([
  'nowa rozmowa',
  'nowy czat',
  'new chat',
  'rozmowa',
  'chat',
  'rozmowa z tutorem maya',
  'sesja z tutorem',
  'tutor maya'
]);

const TOPIC_TAG_RE = /\[TOPIC:\s*([^\]]+)\]/i;

const OBJECTIVE_PATTERNS: RegExp[] = [
  /(?:chcę|chce|chciałbym|chcialbym|chciałabym|chcialabym|muszę|musze|potrzebuję|potrzebuje)\s+(?:zrozumieć|zrozumiec|nauczyć\s+się|nauczyc\s+sie|opanować|opanowac|powtórzyć|powtorzyc|rozwiązać|rozwiazac)\s+([^.!?\n]{4,110})/i,
  /(?:naucz\s+mnie|wyjaśnij\s+mi|wyjasnij\s+mi|pomóż\s+mi\s+z|pomoz\s+mi\s+z|przygotowuję\s+się\s+do|przygotowuje\s+sie\s+do|pracujemy\s+nad)\s+([^.!?\n]{4,110})/i,
  /(?:^|\b)(?:cel|zadanie|tema?t)\s*:\s*([^.!?\n]{4,110})/i,
  /(?:want\s+to\s+learn|help\s+me\s+with|preparing\s+for)\s+([^.!?\n]{4,110})/i
];

const IN_CONVERSATION_PREFERENCE_RE =
  /(?:^|[^a-ząćęłńóśźż0-9_])(krócej|krocej|zwięźlej|zwiezlej|krótko|krotko|szczegółowiej|szczegolowiej|dłużej|dluzej|bez\s+wzorów|bez\s+wzorow|prościej|prosciej|prostszym\s+językiem|na\s+przykładach|na\s+przykladach|z\s+przykładami|krok\s+po\s+kroku|wolniej|szybciej|po\s+angielsku|po\s+polsku|po\s+niemiecku|po\s+hiszpańsku|nie\s+używaj|nie\s+pisz|pisz\s+w\s+punktach|shorter|simpler|step\s+by\s+step|in\s+english)(?=$|[^a-ząćęłńóśźż0-9_])/i;

const MISTAKE_CORRECTION_RE =
  /(?:^|[^a-ząćęłńóśźż0-9_])(błąd|blad|błędnie|blednie|poprawnie|powinno\s+być|powinno\s+byc|zamiast|uwaga\s+na\s+znak|uważaj\s+na|uwazaj\s+na|pomylił|pomylil|nie\s+tak|korekta|uważaj,\s+bo|actually|instead\s+of|correction|careful\s+with)(?=$|[^a-ząćęłńóśźż0-9_])/i;

const DECISION_OR_FACT_RE =
  /(?:^|[^a-ząćęłńóśźż0-9_])(wynik\s+to|ostatecznie|ustaliliśmy|ustalilismy|zaczynamy\s+od|zaczniemy\s+od|wybrał[ea]?m|odpowiedź\s+to|odpowiedz\s+to|podsumowując|podsumowujac|zapamiętaj\s+że|kluczowa\s+zasada|wzór\s+to|therefore|the\s+answer\s+is|we\s+agreed)(?=$|[^a-ząćęłńóśźż0-9_])/i;

const DEFERRED_UNRESOLVED_RE =
  /(?:^|[^a-ząćęłńóśźż0-9_])(wrócimy\s+do|wrocimy\s+do|jeszcze\s+nie\s+wyjaśniliśmy|jeszcze\s+nie\s+wyjasnilismy|zostało\s+jeszcze|zostalo\s+jeszcze|potem\s+sprawdzimy|na\s+później|na\s+pozniej|do\s+dokończenia|unresolved|still\s+need|come\s+back\s+to)(?=$|[^a-ząćęłńóśźż0-9_])/i;

const PURE_GREETING_RE =
  /^(cześć|czesc|hej|hejka|siema|witaj|dzień\s+dobry|dzien\s+dobry|hello|hi|tak|nie|ok|okej|rozumiem|jasne|dzięki|dzieki|super)[.!?\s]*$/i;

function normalizeWhitespace(val: unknown): string {
  return typeof val === 'string'
    ? val
        .replace(/<!--\s*PLAN_TAG:[\s\S]*?-->/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
}

function clampText(text: string, maxLen: number): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, Math.max(0, maxLen - 1)).trimEnd() + '…';
}

function pushUnique(target: string[], candidate: string, maxItems: number, maxLen = 150): void {
  const clean = clampText(candidate.replace(/\s+/g, ' ').trim(), maxLen);
  if (!clean || clean.length < 3) return;
  const norm = clean.toLowerCase();
  if (target.some((t) => t.toLowerCase() === norm)) return;
  if (target.length < maxItems) {
    target.push(clean);
  }
}

function extractMatchingSentence(text: string, pattern: RegExp, maxLen = 155): string {
  const noTag = text.replace(/\[TOPIC:[^\]]+\]/gi, '').trim();
  const sentences = noTag.split(/(?<=[.!?])\s+/).filter(Boolean);
  const matching = sentences.filter((s) => pattern.test(s));
  const picked = matching.length > 0 ? matching.join(' ') : noTag;
  return clampText(picked, maxLen);
}

function firstMeaningfulSentence(text: string, maxLen = 155): string {
  const noTag = text.replace(/\[TOPIC:[^\]]+\]/gi, '').trim();
  const sentences = noTag.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length >= 12);
  const picked = sentences[0] || noTag;
  return clampText(picked, maxLen);
}

/**
 * Normalizes raw client or canonical conversation turns, removes PLAN_TAG markers,
 * collapses consecutive duplicates, and trims an accidental trailing duplicate of currentUserMessage.
 */
export function normalizeConversationTurns(
  raw: unknown,
  currentUserMessage?: string
): ConversationTurn[] {
  if (!Array.isArray(raw)) return [];
  const out: ConversationTurn[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rawSender = String(
      (item as any).sender ?? (item as any).speaker ?? (item as any).role ?? ''
    )
      .trim()
      .toLowerCase();
    const role: 'user' | 'assistant' = rawSender === 'user' ? 'user' : 'assistant';
    const text = normalizeWhitespace(
      (item as any).text ?? (item as any).content ?? (item as any).aiPromptOverride
    );
    if (!text) continue;
    const ts = typeof (item as any).timestamp === 'string' ? (item as any).timestamp.trim() : '';
    const prev = out[out.length - 1];
    if (prev && prev.role === role && prev.text === text) {
      continue;
    }
    out.push({ role, text, ...(ts ? { timestamp: ts } : {}) });
  }

  const cleanCurrent = normalizeWhitespace(currentUserMessage);
  if (
    cleanCurrent &&
    out.length > 0 &&
    out[out.length - 1].role === 'user' &&
    out[out.length - 1].text === cleanCurrent
  ) {
    out.pop();
  }

  return out;
}

/**
 * Merges canonical server history with trailing unsynced client turns using tail-overlap alignment,
 * preserving valid repeated short replies (e.g., "tak", "rozumiem") later in the conversation.
 */
export function mergeCanonicalAndClientTurns(
  canonicalTurns: ConversationTurn[],
  clientTurns: ConversationTurn[]
): {
  messages: ConversationTurn[];
  source: 'canonical' | 'client' | 'merged' | 'none';
  restoredAcrossSession: boolean;
} {
  if (canonicalTurns.length === 0 && clientTurns.length === 0) {
    return { messages: [], source: 'none', restoredAcrossSession: false };
  }
  if (canonicalTurns.length === 0) {
    return { messages: [...clientTurns], source: 'client', restoredAcrossSession: false };
  }
  if (clientTurns.length === 0) {
    return { messages: [...canonicalTurns], source: 'canonical', restoredAcrossSession: true };
  }

  const restoredAcrossSession = canonicalTurns.length > clientTurns.length;

  // Find longest suffix of canonicalTurns that matches a prefix of clientTurns
  const maxCheck = Math.min(canonicalTurns.length, clientTurns.length);
  let overlapLen = 0;

  for (let len = maxCheck; len >= 1; len--) {
    const canStart = canonicalTurns.length - len;
    let allMatch = true;
    for (let i = 0; i < len; i++) {
      if (
        canonicalTurns[canStart + i].role !== clientTurns[i].role ||
        canonicalTurns[canStart + i].text !== clientTurns[i].text
      ) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) {
      overlapLen = len;
      break;
    }
  }

  if (overlapLen > 0) {
    const trailing = clientTurns.slice(overlapLen);
    if (trailing.length === 0) {
      return {
        messages: [...canonicalTurns],
        source: 'canonical',
        restoredAcrossSession
      };
    }
    return {
      messages: [...canonicalTurns, ...trailing],
      source: 'merged',
      restoredAcrossSession
    };
  }

  // Fallback: align by the latest canonical turn occurring in clientTurns (in case client truncated mid-history)
  const lastCan = canonicalTurns[canonicalTurns.length - 1];
  let matchIdx = -1;
  for (let i = clientTurns.length - 1; i >= 0; i--) {
    if (clientTurns[i].role === lastCan.role && clientTurns[i].text === lastCan.text) {
      matchIdx = i;
      break;
    }
  }

  if (matchIdx >= 0) {
    const trailing = clientTurns.slice(matchIdx + 1);
    if (trailing.length === 0) {
      return {
        messages: [...canonicalTurns],
        source: 'canonical',
        restoredAcrossSession
      };
    }
    return {
      messages: [...canonicalTurns, ...trailing],
      source: 'merged',
      restoredAcrossSession
    };
  }

  // Also handle the case where client turns are an exact contiguous slice inside canonicalTurns
  if (clientTurns.length <= canonicalTurns.length) {
    const firstClient = clientTurns[0];
    for (let start = 0; start <= canonicalTurns.length - clientTurns.length; start++) {
      if (
        canonicalTurns[start].role === firstClient.role &&
        canonicalTurns[start].text === firstClient.text
      ) {
        let exact = true;
        for (let k = 1; k < clientTurns.length; k++) {
          if (
            canonicalTurns[start + k].role !== clientTurns[k].role ||
            canonicalTurns[start + k].text !== clientTurns[k].text
          ) {
            exact = false;
            break;
          }
        }
        if (exact) {
          return {
            messages: [...canonicalTurns],
            source: 'canonical',
            restoredAcrossSession
          };
        }
      }
    }
  }

  return {
    messages: [...canonicalTurns, ...clientTurns],
    source: 'merged',
    restoredAcrossSession
  };
}

/**
 * Extracts active short-term conversational signals (topic, objective, in-chat preferences,
 * questions already asked, corrected mistakes, explanations given, key facts, unresolved questions).
 */
export function extractConversationalSignals(
  turns: ConversationTurn[],
  meta?: ConversationMetaInput
): {
  activeTopic?: string;
  activeObjective?: string;
  keyFactsAndDecisions: string[];
  explanationsAlreadyGiven: string[];
  mistakesCorrected: string[];
  inConversationPreferences: string[];
  questionsAlreadyAsked: string[];
  unresolvedQuestions: string[];
} {
  let activeTopic: string | undefined;
  let activeObjective: string | undefined;

  if (meta?.detectedTopic && !GENERIC_CONVERSATION_TITLES.has(meta.detectedTopic.trim().toLowerCase())) {
    activeTopic = clampText(
      meta.detectedSubject &&
        meta.detectedSubject.trim().toLowerCase() !== meta.detectedTopic.trim().toLowerCase()
        ? `${meta.detectedSubject.trim()} — ${meta.detectedTopic.trim()}`
        : meta.detectedTopic.trim(),
      110
    );
  } else if (meta?.detectedSubject && meta.detectedSubject.trim().toLowerCase() !== 'wiedza ogólna') {
    activeTopic = clampText(meta.detectedSubject.trim(), 90);
  } else if (meta?.title && !GENERIC_CONVERSATION_TITLES.has(meta.title.trim().toLowerCase())) {
    activeTopic = clampText(meta.title.trim(), 90);
  }

  const keyFactsAndDecisions: string[] = [];
  const explanationsAlreadyGiven: string[] = [];
  const mistakesCorrected: string[] = [];
  const inConversationPreferences: string[] = [];
  const questionsAlreadyAsked: string[] = [];
  const unresolvedQuestions: string[] = [];

  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i];
    const clean = turn.text;
    const topicMatch = clean.match(TOPIC_TAG_RE);
    if (topicMatch && topicMatch[1]) {
      activeTopic = clampText(topicMatch[1].trim(), 110);
    }

    if (turn.role === 'user') {
      for (const objRe of OBJECTIVE_PATTERNS) {
        const m = clean.match(objRe);
        if (m && m[1]) {
          activeObjective = clampText(m[1].trim(), 120);
          break;
        }
      }

      if (IN_CONVERSATION_PREFERENCE_RE.test(clean)) {
        pushUnique(
          inConversationPreferences,
          extractMatchingSentence(clean, IN_CONVERSATION_PREFERENCE_RE, 155),
          5,
          160
        );
      }

      if (DECISION_OR_FACT_RE.test(clean)) {
        pushUnique(
          keyFactsAndDecisions,
          `Uczeń: ${extractMatchingSentence(clean, DECISION_OR_FACT_RE, 145)}`,
          5,
          155
        );
      }

      if (DEFERRED_UNRESOLVED_RE.test(clean)) {
        pushUnique(unresolvedQuestions, clean, 4, 140);
      }

      if (clean.includes('?')) {
        const hasSubstantiveAnswerAfter = turns
          .slice(i + 1)
          .some((later) => later.role === 'assistant' && later.text.length > 45);
        if (!hasSubstantiveAnswerAfter) {
          pushUnique(unresolvedQuestions, clean, 4, 140);
        }
      }
    } else {
      // Assistant turn signals
      const noTopicTag = clean.replace(TOPIC_TAG_RE, '').trim();

      if (MISTAKE_CORRECTION_RE.test(noTopicTag)) {
        pushUnique(
          mistakesCorrected,
          extractMatchingSentence(noTopicTag, MISTAKE_CORRECTION_RE, 155),
          4,
          160
        );
      }

      if (DECISION_OR_FACT_RE.test(noTopicTag)) {
        pushUnique(
          keyFactsAndDecisions,
          extractMatchingSentence(noTopicTag, DECISION_OR_FACT_RE, 155),
          5,
          160
        );
      }

      if (DEFERRED_UNRESOLVED_RE.test(noTopicTag)) {
        pushUnique(unresolvedQuestions, firstMeaningfulSentence(noTopicTag, 140), 4, 145);
      }

      if (noTopicTag.length > 75 && !PURE_GREETING_RE.test(noTopicTag)) {
        pushUnique(explanationsAlreadyGiven, firstMeaningfulSentence(noTopicTag, 145), 5, 150);
      }

      const questionMatches = noTopicTag.match(/[^.!?\n]{8,140}\?/g) || [];
      for (const qm of questionMatches) {
        const trimmedQ = qm.trim();
        if (!/^(w czym mogę|w czym ci|jak mogę|czym się|co dzisiaj)\b/i.test(trimmedQ)) {
          pushUnique(questionsAlreadyAsked, trimmedQ, 5, 135);
        }
      }
    }
  }

  return {
    activeTopic,
    activeObjective,
    keyFactsAndDecisions,
    explanationsAlreadyGiven,
    mistakesCorrected,
    inConversationPreferences,
    questionsAlreadyAsked,
    unresolvedQuestions
  };
}

/**
 * Generates or reuses a deterministic rolling summary of older conversation turns
 * outside the verbatim active window.
 */
export function buildRollingSummary(
  olderTurns: ConversationTurn[],
  opts: {
    conversationId?: string;
    totalMessages: number;
    meta?: ConversationMetaInput;
    existingSummary?: ConversationRollingSummary | null;
  }
): ConversationRollingSummary {
  const existing = opts.existingSummary || null;
  if (existing && existing.summarizedCount === olderTurns.length && existing.summaryText) {
    return {
      ...existing,
      totalMessages: opts.totalMessages
    };
  }

  const extracted = extractConversationalSignals(olderTurns, opts.meta);

  const keyFactsAndDecisions = [...extracted.keyFactsAndDecisions];
  const explanationsAlreadyGiven = [...extracted.explanationsAlreadyGiven];
  const mistakesCorrected = [...extracted.mistakesCorrected];
  const inConversationPreferences = [...extracted.inConversationPreferences];
  const questionsAlreadyAsked = [...extracted.questionsAlreadyAsked];
  const unresolvedQuestions = [...extracted.unresolvedQuestions];

  if (existing) {
    for (const item of existing.keyFactsAndDecisions || []) pushUnique(keyFactsAndDecisions, item, 6, 150);
    for (const item of existing.explanationsAlreadyGiven || []) pushUnique(explanationsAlreadyGiven, item, 5, 150);
    for (const item of existing.mistakesCorrected || []) pushUnique(mistakesCorrected, item, 5, 150);
    for (const item of existing.inConversationPreferences || []) pushUnique(inConversationPreferences, item, 5, 130);
    for (const item of existing.questionsAlreadyAsked || []) pushUnique(questionsAlreadyAsked, item, 5, 135);
  }

  const parts: string[] = [];
  if (extracted.activeTopic) parts.push(`Temat: ${extracted.activeTopic}`);
  if (extracted.activeObjective) parts.push(`Cel rozmowy: ${extracted.activeObjective}`);
  if (keyFactsAndDecisions.length > 0) {
    parts.push(`Fakty i ustalenia: ${keyFactsAndDecisions.slice(0, 4).join(' | ')}`);
  }
  if (explanationsAlreadyGiven.length > 0) {
    parts.push(`Wyjaśnione wcześniej: ${explanationsAlreadyGiven.slice(0, 4).join(' | ')}`);
  }
  if (mistakesCorrected.length > 0) {
    parts.push(`Skorygowane błędy: ${mistakesCorrected.slice(0, 3).join(' | ')}`);
  }
  if (inConversationPreferences.length > 0) {
    parts.push(`Preferencje wyrażone w rozmowie: ${inConversationPreferences.slice(0, 4).join(' | ')}`);
  }
  if (unresolvedQuestions.length > 0) {
    parts.push(`Nierozwiązane pytania/wątki: ${unresolvedQuestions.slice(0, 3).join(' | ')}`);
  }

  if (parts.length === 0 && olderTurns.length > 0) {
    const firstUser = olderTurns.find((t) => t.role === 'user')?.text;
    const lastAssistant = [...olderTurns].reverse().find((t) => t.role === 'assistant')?.text;
    if (firstUser) parts.push(`Początek wątku: ${clampText(firstUser, 140)}`);
    if (lastAssistant) parts.push(`Ostatnie wcześniejsze wyjaśnienie: ${clampText(lastAssistant, 160)}`);
  }

  const summaryText = clampText(parts.join('\n'), 900);

  return {
    ...(opts.conversationId ? { conversationId: opts.conversationId } : {}),
    summarizedCount: olderTurns.length,
    totalMessages: opts.totalMessages,
    ...(extracted.activeTopic || existing?.currentTopic
      ? { currentTopic: extracted.activeTopic || existing?.currentTopic }
      : {}),
    ...(extracted.activeObjective || existing?.currentObjective
      ? { currentObjective: extracted.activeObjective || existing?.currentObjective }
      : {}),
    keyFactsAndDecisions,
    explanationsAlreadyGiven,
    mistakesCorrected,
    inConversationPreferences,
    questionsAlreadyAsked,
    unresolvedQuestions,
    summaryText,
    updatedAt: new Date().toISOString()
  };
}

/**
 * Manages the active conversation window: merges canonical & client turns cleanly,
 * keeps a bounded recent verbatim window, rolls older messages into a structured summary,
 * extracts active short-term state, and generates anti-repetition/continuity directives.
 */
export function buildManagedConversationWindow(params: {
  conversationId?: string;
  module: string;
  canonicalTurns: ConversationTurn[];
  clientTurns: ConversationTurn[];
  currentUserMessage?: string;
  conversationMeta?: ConversationMetaInput;
  maxRecentTurns?: number;
  maxRecentChars?: number;
}): ManagedConversationWindow {
  const isVoiceOrTutor = params.module === 'tutor' || params.module === 'language_practice';
  const maxRecentTurns = params.maxRecentTurns ?? (isVoiceOrTutor ? 10 : 12);
  const maxRecentChars = params.maxRecentChars ?? (isVoiceOrTutor ? 5500 : 7500);

  const merged = mergeCanonicalAndClientTurns(params.canonicalTurns, params.clientTurns);
  const allTurns = [...merged.messages];
  const cleanCurrent = normalizeWhitespace(params.currentUserMessage);
  if (
    cleanCurrent &&
    allTurns.length > 0 &&
    allTurns[allTurns.length - 1].role === 'user' &&
    normalizeWhitespace(allTurns[allTurns.length - 1].text) === cleanCurrent
  ) {
    allTurns.pop();
  }
  const totalMessages = allTurns.length;

  if (totalMessages === 0) {
    const existing = params.conversationMeta?.existingSummary || null;
    const emptyState: ShortTermConversationState = {
      ...(existing?.currentTopic ? { activeTopic: existing.currentTopic } : {}),
      ...(existing?.currentObjective ? { activeObjective: existing.currentObjective } : {}),
      inConversationPreferences: existing?.inConversationPreferences || [],
      questionsAlreadyAsked: existing?.questionsAlreadyAsked || [],
      mistakesCorrected: existing?.mistakesCorrected || [],
      unresolvedQuestions: existing?.unresolvedQuestions || []
    };
    return {
      conversationId: params.conversationId,
      source: merged.source,
      restoredAcrossSession: false,
      totalMessages: 0,
      recentMessages: [],
      summarizedOlderCount: existing?.summarizedCount || 0,
      rollingSummary: existing,
      shortTermState: emptyState,
      promptDirectiveBlock: existing?.summaryText
        ? `STRESZCZENIE WCZEŚNIEJSZEJ CZĘŚCI ROZMOWY (${existing.summarizedCount} starszych wiadomości):\n${existing.summaryText}`
        : ''
    };
  }

  // Select recent verbatim window walking backwards within turn & character budget
  const selectedReversed: ConversationTurn[] = [];
  let accumulatedChars = 0;
  for (let i = allTurns.length - 1; i >= 0; i--) {
    if (selectedReversed.length >= maxRecentTurns) break;
    const turn = allTurns[i];
    const clampedText = clampText(turn.text, 2400);
    const nextChars = accumulatedChars + clampedText.length;
    if (selectedReversed.length >= 4 && nextChars > maxRecentChars) {
      break;
    }
    selectedReversed.push({
      ...turn,
      text: clampedText
    });
    accumulatedChars = nextChars;
  }

  const recentMessages = selectedReversed.reverse();
  const splitIdx = allTurns.length - recentMessages.length;
  const olderTurns = splitIdx > 0 ? allTurns.slice(0, splitIdx) : [];

  const rollingSummary =
    olderTurns.length > 0
      ? buildRollingSummary(olderTurns, {
          conversationId: params.conversationId,
          totalMessages,
          meta: params.conversationMeta,
          existingSummary: params.conversationMeta?.existingSummary || null
        })
      : params.conversationMeta?.existingSummary || null;

  const fullSignals = extractConversationalSignals(allTurns, params.conversationMeta);

  // Merge unresolved questions carefully so recent assistant answers supersede older unresolved flags
  const recentSubstantiveAnswerExists = recentMessages
    .slice(-2)
    .some((m) => m.role === 'assistant' && m.text.length > 45);
  const shortTermUnresolved = recentSubstantiveAnswerExists
    ? fullSignals.unresolvedQuestions.filter((q) => {
        const lastIdx = allTurns.map((t) => t.text).lastIndexOf(q);
        return lastIdx < 0 || !allTurns.slice(lastIdx + 1).some((l) => l.role === 'assistant' && l.text.length > 45);
      })
    : fullSignals.unresolvedQuestions;

  const shortTermState: ShortTermConversationState = {
    ...(fullSignals.activeTopic ? { activeTopic: fullSignals.activeTopic } : {}),
    ...(fullSignals.activeObjective ? { activeObjective: fullSignals.activeObjective } : {}),
    inConversationPreferences: fullSignals.inConversationPreferences.slice(-5),
    questionsAlreadyAsked: fullSignals.questionsAlreadyAsked.slice(-5),
    mistakesCorrected: fullSignals.mistakesCorrected.slice(-4),
    unresolvedQuestions: shortTermUnresolved.slice(-4)
  };

  const directiveParts: string[] = [];

  if (merged.restoredAcrossSession) {
    directiveParts.push(
      'KONTYNUACJA ZAPISANEJ ROZMOWY: Użytkownik wrócił do istniejącej konwersacji — kontynuuj płynnie od dotychczasowych ustaleń i ostatniego wątku; nie witaj się jak w nowej rozmowie i nie zaczynaj tematu od zera.'
    );
  }

  if (rollingSummary && rollingSummary.summaryText) {
    directiveParts.push(
      `STRESZCZENIE WCZEŚNIEJSZEJ CZĘŚCI ROZMOWY (${rollingSummary.summarizedCount} starszych wiadomości):\n${rollingSummary.summaryText}`
    );
  }

  const stateLines: string[] = [];
  if (shortTermState.activeTopic) {
    stateLines.push(`- Bieżący temat rozmowy: ${shortTermState.activeTopic}`);
  }
  if (shortTermState.activeObjective) {
    stateLines.push(`- Bieżący cel / zadanie w tej rozmowie: ${shortTermState.activeObjective}`);
  }
  if (shortTermState.inConversationPreferences.length > 0) {
    stateLines.push(
      `- Preferencje komunikacji zgłoszone w tej rozmowie (bezwzględnie respektuj w tej konwersacji): ${shortTermState.inConversationPreferences.join(' | ')}`
    );
  }
  if (shortTermState.mistakesCorrected.length > 0) {
    stateLines.push(`- Błędy już skorygowane w tej rozmowie: ${shortTermState.mistakesCorrected.join(' | ')}`);
  }
  if (shortTermState.questionsAlreadyAsked.length > 0) {
    stateLines.push(
      `- Pytania zadane już użytkownikowi (NIE pytaj o to samo ponownie): ${shortTermState.questionsAlreadyAsked.join(' | ')}`
    );
  }
  if (shortTermState.unresolvedQuestions.length > 0) {
    stateLines.push(`- Otwarte / nierozwiązane wątki: ${shortTermState.unresolvedQuestions.join(' | ')}`);
  }
  if (fullSignals.explanationsAlreadyGiven.length > 0 && recentMessages.length > 0) {
    stateLines.push(
      `- Zagadnienia już wyjaśnione w tej sesji (nie powtarzaj bez prośby): ${fullSignals.explanationsAlreadyGiven.slice(-3).join(' | ')}`
    );
  }

  if (stateLines.length > 0) {
    directiveParts.push(`BIEŻĄCY STAN KONWERSACJI (PAMIĘĆ KRÓTKOTERMINOWA):\n${stateLines.join('\n')}`);
  }

  directiveParts.push(
    [
      'ZASADY CIĄGŁOŚCI I SPÓJNOŚCI ROZMOWY:',
      '- Nie powtarzaj pytań, które już padły, ani wyjaśnień, które zostały już udzielone (chyba że użytkownik wprost poprosi o powtórkę).',
      '- Utrzymuj ciągłość bieżącego tematu i celu zadania bez gubienia wątku po wielu wymianach.',
      '- Nie zaprzeczaj swoim wcześniejszym odpowiedziom bez wyraźnego wyjaśnienia korekty.',
      '- Respektuj preferencje wyrażone przez użytkownika w trakcie tej rozmowy.'
    ].join('\n')
  );

  return {
    conversationId: params.conversationId,
    source: merged.source,
    restoredAcrossSession: merged.restoredAcrossSession,
    totalMessages,
    recentMessages,
    summarizedOlderCount: olderTurns.length,
    rollingSummary,
    shortTermState,
    promptDirectiveBlock: directiveParts.join('\n\n')
  };
}

export const ConversationMemoryManager = {
  normalizeConversationTurns,
  mergeCanonicalAndClientTurns,
  extractConversationalSignals,
  buildRollingSummary,
  buildManagedConversationWindow
};
