import type { CanonicalAccountStore, AccountCollectionName } from './canonicalAccountStore.ts';
import type {
  AdaptiveLearningEngine,
  AdaptiveLearningSummarySnapshot,
  LearningEventReceipt,
  PersistedLanguageProficiency,
  PersistedSubjectProficiency
} from './adaptiveLearningEngine.ts';
import { stripDeviceLocalSettings } from '../utils/accountSyncMerge.ts';
import {
  categorizeMemoryFact,
  detectSensitiveMemoryContent,
  parseExplicitMemoryIntent
} from '../utils/longTermMemoryEngine.ts';
import type { MemoryCandidate, UserMemoryCategory, UserMemoryItem } from '../types/index.ts';

export const PREFERENCE_PROFILE_BRIDGE_KEYS = [
  'responseLength',
  'responseLengthMode',
  'responseLengthValue',
  'detailLevel',
  'detailLevelMode',
  'analysisDepthMode',
  'detailLevelValue',
  'examplesCount',
  'examplesCountMode',
  'exampleCountMode',
  'examplesCountValue',
  'learningPace',
  'learningPaceMode',
  'learningPaceValue',
  'learningPreferences'
] as const;

const PREF_WRAPPER_KEYS = new Set([
  'type',
  'eventId',
  'timestamp',
  'deviceId',
  'transient',
  'subject',
  'topic',
  'conversationId',
  'source'
]);

const MAX_PROCESSED_EVENT_IDS = 2000;

export function buildSyncedPreferencesAndProfilePatch(
  currentAcc: any,
  incomingPrefsRaw: Record<string, any>,
  options?: { nowIso?: string }
): { nextLearningPreferences: Record<string, any>; nextProfile: Record<string, any> | null } {
  const sanitized = stripDeviceLocalSettings(incomingPrefsRaw) || {};
  const existingPrefs =
    currentAcc?.learningPreferences && typeof currentAcc.learningPreferences === 'object'
      ? currentAcc.learningPreferences
      : {};
  const nextLearningPreferences: Record<string, any> = {
    ...existingPrefs,
    ...sanitized,
    updatedAt: options?.nowIso || new Date().toISOString()
  };

  if (!currentAcc?.profile || typeof currentAcc.profile !== 'object') {
    return { nextLearningPreferences, nextProfile: null };
  }

  const nextProfile: Record<string, any> = { ...currentAcc.profile };
  for (const k of PREFERENCE_PROFILE_BRIDGE_KEYS) {
    if (nextLearningPreferences[k] !== undefined) {
      nextProfile[k] = nextLearningPreferences[k];
    }
  }
  if (typeof nextLearningPreferences.explanationMethod === 'string' && nextLearningPreferences.explanationMethod) {
    nextProfile.explanationPreference = nextLearningPreferences.explanationMethod;
  }
  return { nextLearningPreferences, nextProfile };
}

function stablePrefsWithoutTimestamp(prefs: Record<string, any> | null | undefined): Record<string, any> {
  if (!prefs || typeof prefs !== 'object') return {};
  const clone: Record<string, any> = {};
  for (const key of Object.keys(prefs).sort()) {
    if (key === 'updatedAt') continue;
    clone[key] = prefs[key];
  }
  return clone;
}

function arePreferenceStatesEqual(
  prevPrefs: Record<string, any> | null | undefined,
  nextPrefs: Record<string, any>
): boolean {
  try {
    return JSON.stringify(stablePrefsWithoutTimestamp(prevPrefs)) === JSON.stringify(stablePrefsWithoutTimestamp(nextPrefs));
  } catch {
    return false;
  }
}

export type SupportedActivityEventType =
  | 'preference_changed'
  | 'preferences_updated'
  | 'quiz_completed'
  | 'repeated_errors_detected'
  | 'repeated_difficulty_detected'
  | 'flashcard_mastered'
  | 'flashcard_forgotten'
  | 'tutor_session_completed'
  | 'stable_preference_detected'
  | 'memory_candidate_detected'
  | 'explicit_memory_requested'
  | 'conversation_completed'
  | 'language_practice_completed'
  | 'goal_completed'
  | 'topic_practised';

export type ActivityEventReceipt = LearningEventReceipt;

export interface ActivityEventProcessResult {
  confirmed: boolean;
  persisted: boolean;
  appliedCount: number;
  deduplicatedCount: number;
  rejectedCount: number;
  revision: number;
  receipts: ActivityEventReceipt[];
  adaptiveLearning: AdaptiveLearningSummarySnapshot;
  subjectProficiency: Record<string, PersistedSubjectProficiency>;
  languageProficiency: Record<string, PersistedLanguageProficiency>;
  createdMemories: UserMemoryItem[];
  stagedCandidates: MemoryCandidate[];
  updatedPreferences: Record<string, any> | null;
}

function normStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function deriveDeterministicEventId(raw: Record<string, any>, type: string): string {
  const explicitId = normStr(raw.eventId).slice(0, 128);
  if (explicitId) return explicitId;

  if (type === 'quiz_completed') {
    const qid = normStr(raw.quizId || raw.quiz?.id);
    if (qid) return `quiz_completed:${qid}`;
  } else if (type === 'tutor_session_completed') {
    const sid = normStr(raw.sessionId || raw.conversationId);
    if (sid) return `tutor_completed:${sid}`;
  } else if (type === 'language_practice_completed') {
    const sid = normStr(raw.sessionId || raw.conversationId);
    if (sid) return `language_practice_completed:${sid}`;
  } else if (type === 'goal_completed') {
    const gid = normStr(raw.goalId);
    if (gid) return `goal_completed:${gid}`;
  } else if (type === 'conversation_completed') {
    const cid = normStr(raw.conversationId || raw.conversation?.id);
    const msgCount = Array.isArray(raw.messages)
      ? raw.messages.length
      : Array.isArray(raw.conversation?.messages)
      ? raw.conversation.messages.length
      : 0;
    if (cid) return msgCount > 0 ? `conv_completed:${cid}:${msgCount}` : `conv_completed:${cid}`;
  }

  return `${type}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
}

function upsertMistakeIntoList(
  mistakes: any[],
  entry: {
    subject: string;
    topic: string;
    mistakeDescription: string;
    correction?: string;
    deltaFrequency?: number;
    lastOccurred: string;
    source: 'quiz' | 'chat' | 'tutor' | 'flashcards' | 'manual';
    quizId?: string;
    conversationId?: string;
    flashcardId?: string;
  }
): boolean {
  const normSubj = entry.subject.trim().toLowerCase();
  const normTopic = entry.topic.trim().toLowerCase();
  const normDesc = entry.mistakeDescription.trim().toLowerCase();
  const existingIdx = mistakes.findIndex(
    (m: any) =>
      m &&
      String(m.subject || '').trim().toLowerCase() === normSubj &&
      String(m.topic || '').trim().toLowerCase() === normTopic &&
      String(m.mistakeDescription || '').trim().toLowerCase() === normDesc
  );

  const delta = Math.max(1, Math.floor(entry.deltaFrequency || 1));
  if (existingIdx >= 0) {
    const prev = mistakes[existingIdx];
    mistakes[existingIdx] = {
      ...prev,
      frequency: (Number(prev.frequency) || 1) + delta,
      lastOccurred: entry.lastOccurred,
      resolved: false,
      ...(entry.correction ? { correction: entry.correction } : {}),
      ...(entry.quizId ? { quizId: entry.quizId } : {}),
      ...(entry.conversationId ? { conversationId: entry.conversationId } : {}),
      ...(entry.flashcardId ? { flashcardId: entry.flashcardId } : {})
    };
    return true;
  }

  mistakes.unshift({
    id: `mis-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    subject: entry.subject,
    topic: entry.topic,
    mistakeDescription: entry.mistakeDescription,
    correction: entry.correction || `Powtórz zagadnienie: ${entry.topic}`,
    frequency: delta,
    lastOccurred: entry.lastOccurred,
    resolved: false,
    source: entry.source,
    ...(entry.quizId ? { quizId: entry.quizId } : {}),
    ...(entry.conversationId ? { conversationId: entry.conversationId } : {}),
    ...(entry.flashcardId ? { flashcardId: entry.flashcardId } : {})
  });
  return true;
}

/**
 * Unified, idempotent backend processor for all Stage 9 user activity events
 * across preferences, quizzes, mistakes, flashcards, tutor/language sessions,
 * conversations, goals, and explicit/inferred AI memory.
 *
 * Guarantees:
 * - Strict canonical User ID scoping (`CanonicalAccountStore`)
 * - Rejection of transient / non-personalized mode writes
 * - Deadlock-free locking: releases `CanonicalAccountStore.runExclusive` before calling `AdaptiveLearningEngine.recordEvents`
 * - Per-event receipts + idempotency ledger (`processedEventIds`, up to 2,000 IDs)
 * - Zero duplicate writes or revision bumps when retries arrive unchanged
 */
export class ActivityEventProcessor {
  private readonly accountStore: CanonicalAccountStore;
  private readonly adaptiveLearningEngine: AdaptiveLearningEngine;

  constructor(options: {
    accountStore: CanonicalAccountStore;
    adaptiveLearningEngine: AdaptiveLearningEngine;
  }) {
    this.accountStore = options.accountStore;
    this.adaptiveLearningEngine = options.adaptiveLearningEngine;
  }

  public async processEvents(
    userId: string,
    rawEvents: unknown[],
    meta?: { deviceId?: string | null; nowIso?: string; transient?: boolean }
  ): Promise<ActivityEventProcessResult> {
    if (meta?.transient) {
      throw new Error('Tryb bez personalizacji nie utrwala zdarzeń aktywności.');
    }

    const canonicalUserId = this.accountStore.resolveCanonicalUserIdOrThrow(userId);
    const nowIso = meta?.nowIso || new Date().toISOString();
    const deviceId = meta?.deviceId || undefined;
    const inputs = Array.isArray(rawEvents) ? rawEvents : [];

    const receipts: Array<ActivityEventReceipt | null> = new Array(inputs.length).fill(null);
    const learningForwardQueue: Array<{ index: number; payload: Record<string, any> }> = [];
    const createdMemories: UserMemoryItem[] = [];
    const stagedCandidates: MemoryCandidate[] = [];
    let updatedPreferences: Record<string, any> | null = null;

    interface DeferredMemoryOrConvAction {
      index: number;
      kind: 'memory_candidate' | 'memory_explicit' | 'conversation';
      eventId: string;
      eventTs: string;
      raw: Record<string, any>;
    }
    const deferredActions: DeferredMemoryOrConvAction[] = [];

    let phaseAPersisted = false;
    let phaseARevision = 0;

    await this.accountStore.runExclusive(canonicalUserId, () => {
      const account = this.accountStore.loadAccountData(canonicalUserId);
      phaseARevision = account.revision;

      const seenEventIds = new Set<string>([
        ...(Array.isArray(account.processedEventIds)
          ? account.processedEventIds.map((id) => String(id || '').trim()).filter(Boolean)
          : []),
        ...(Array.isArray(account.learningEvents)
          ? account.learningEvents.map((e: any) => String(e?.eventId || '').trim()).filter(Boolean)
          : [])
      ]);

      let nextPrefs = account.learningPreferences ? { ...account.learningPreferences } : null;
      let nextProfile = account.profile ? { ...account.profile } : null;
      const nextQuizzes = Array.isArray(account.quizzes) ? [...account.quizzes] : [];
      const nextMistakes = Array.isArray(account.mistakes) ? [...account.mistakes] : [];
      const nextFlashcards = Array.isArray(account.flashcards)
        ? account.flashcards.map((item: any) => (item && typeof item === 'object' ? { ...item } : item))
        : [];
      const nextGoals = Array.isArray(account.goals)
        ? account.goals.map((g: any) => (g && typeof g === 'object' ? { ...g } : g))
        : [];

      const touchedCollections = new Set<AccountCollectionName>();
      const nonLearningIdsToMark: string[] = [];

      for (let idx = 0; idx < inputs.length; idx++) {
        const raw = inputs[idx];
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          receipts[idx] = { type: 'unknown', status: 'rejected', reason: 'invalid_event_object' };
          continue;
        }
        const obj = raw as Record<string, any>;
        const rawType = normStr(obj.type);
        if (!rawType) {
          receipts[idx] = { type: 'unknown', status: 'rejected', reason: 'missing_event_type' };
          continue;
        }

        const explicitId = normStr(obj.eventId).slice(0, 128);
        const eventId = deriveDeterministicEventId(obj, rawType);
        const eventTs = normStr(obj.timestamp) || nowIso;

        if (eventId && seenEventIds.has(eventId)) {
          receipts[idx] = { eventId, type: rawType, status: 'deduplicated', reason: 'already_processed' };
          continue;
        }

        // 1. User changes response/personalization preference
        if (rawType === 'preference_changed' || rawType === 'preferences_updated') {
          let candidatePrefs: Record<string, any> = {};
          if (obj.preferences && typeof obj.preferences === 'object' && !Array.isArray(obj.preferences)) {
            candidatePrefs = { ...obj.preferences };
          } else {
            for (const [k, v] of Object.entries(obj)) {
              if (!PREF_WRAPPER_KEYS.has(k) && v !== undefined) {
                candidatePrefs[k] = v;
              }
            }
          }
          const sanitized = stripDeviceLocalSettings(candidatePrefs) || {};
          if (Object.keys(sanitized).length === 0) {
            receipts[idx] = {
              ...(explicitId ? { eventId: explicitId } : {}),
              type: rawType,
              status: 'rejected',
              reason: 'empty_preferences_payload'
            };
            continue;
          }

          const patched = buildSyncedPreferencesAndProfilePatch(
            { learningPreferences: nextPrefs, profile: nextProfile },
            sanitized,
            { nowIso: eventTs }
          );

          const prefsEqual = arePreferenceStatesEqual(nextPrefs, patched.nextLearningPreferences);
          let profileBridgeChanged = false;
          if (patched.nextProfile && nextProfile) {
            for (const k of PREFERENCE_PROFILE_BRIDGE_KEYS) {
              if (JSON.stringify(patched.nextProfile[k]) !== JSON.stringify(nextProfile[k])) {
                profileBridgeChanged = true;
                break;
              }
            }
            if (patched.nextProfile.explanationPreference !== nextProfile.explanationPreference) {
              profileBridgeChanged = true;
            }
          }

          if (prefsEqual && !profileBridgeChanged) {
            receipts[idx] = {
              eventId,
              type: rawType,
              status: 'deduplicated',
              reason: 'preferences_unchanged'
            };
            continue;
          }

          nextPrefs = patched.nextLearningPreferences;
          updatedPreferences = nextPrefs;
          touchedCollections.add('learningPreferences');
          if (patched.nextProfile) {
            nextProfile = patched.nextProfile;
            touchedCollections.add('profile');
          }
          seenEventIds.add(eventId);
          nonLearningIdsToMark.push(eventId);
          receipts[idx] = { eventId, type: rawType, status: 'applied' };
          continue;
        }

        // 2. Quiz completed -> quiz record + mistake upserts + AdaptiveLearningEngine
        if (rawType === 'quiz_completed') {
          const quizId = normStr(obj.quizId || obj.quiz?.id);
          const subject = normStr(obj.subject || obj.quiz?.subject) || 'Wiedza ogólna';
          const topic = normStr(obj.topic || obj.quiz?.topic) || subject;
          const scorePercent =
            typeof obj.scorePercent === 'number' && Number.isFinite(obj.scorePercent)
              ? Math.max(0, Math.min(100, Math.round(obj.scorePercent)))
              : typeof obj.correctCount === 'number' && typeof obj.totalQuestions === 'number' && obj.totalQuestions > 0
              ? Math.max(0, Math.min(100, Math.round((obj.correctCount / obj.totalQuestions) * 100)))
              : undefined;

          if (quizId) {
            const existingIdx = nextQuizzes.findIndex((q: any) => q && String(q.id || '').trim() === quizId);
            const incomingQuiz = obj.quiz && typeof obj.quiz === 'object' ? obj.quiz : {};
            const baseQuiz = existingIdx >= 0 ? nextQuizzes[existingIdx] : {};
            const updatedQuiz = {
              ...baseQuiz,
              ...incomingQuiz,
              id: quizId,
              title: normStr(incomingQuiz.title || obj.title || baseQuiz.title) || `Quiz: ${topic}`,
              subject,
              topic,
              status: 'completed',
              ...(typeof scorePercent === 'number' ? { score: scorePercent, scorePercentage: scorePercent } : {}),
              completedAt: normStr(obj.completedAt) || eventTs,
              createdAt: baseQuiz.createdAt || incomingQuiz.createdAt || eventTs,
              ...(Array.isArray(obj.weakConcepts) ? { weakConcepts: obj.weakConcepts } : {}),
              ...(Array.isArray(obj.strongConcepts) ? { strongConcepts: obj.strongConcepts } : {})
            };
            if (existingIdx >= 0) {
              nextQuizzes[existingIdx] = updatedQuiz;
            } else {
              nextQuizzes.unshift(updatedQuiz);
            }
            touchedCollections.add('quizzes');
          }

          if (Array.isArray(obj.mistakes) && obj.mistakes.length > 0) {
            for (const m of obj.mistakes) {
              if (!m || typeof m !== 'object') continue;
              const desc = normStr(m.mistakeDescription || m.question || m.description);
              const mTopic = normStr(m.topic) || topic;
              if (!desc) continue;
              upsertMistakeIntoList(nextMistakes, {
                subject: normStr(m.subject) || subject,
                topic: mTopic,
                mistakeDescription: desc,
                correction: normStr(m.correction),
                deltaFrequency: Number(m.frequency) || 1,
                lastOccurred: eventTs,
                source: 'quiz',
                ...(quizId ? { quizId } : {})
              });
              touchedCollections.add('mistakes');
            }
          } else if (Array.isArray(obj.wrongConcepts) && obj.wrongConcepts.length > 0) {
            for (const concept of obj.wrongConcepts) {
              const cleanConcept = normStr(concept);
              if (!cleanConcept) continue;
              upsertMistakeIntoList(nextMistakes, {
                subject,
                topic: cleanConcept,
                mistakeDescription: `Trudność w quizie (${cleanConcept})`,
                deltaFrequency: 1,
                lastOccurred: eventTs,
                source: 'quiz',
                ...(quizId ? { quizId } : {})
              });
              touchedCollections.add('mistakes');
            }
          }

          seenEventIds.add(eventId);
          learningForwardQueue.push({ index: idx, payload: { ...obj, type: 'quiz_completed', eventId, timestamp: eventTs } });
          continue;
        }

        // 3. Repeated errors detected -> mistakes upsert + AdaptiveLearningEngine
        if (rawType === 'repeated_errors_detected' || rawType === 'repeated_difficulty_detected') {
          const subject = normStr(obj.subject) || 'Wiedza ogólna';
          const topic = normStr(obj.topic) || normStr(obj.concepts?.[0]) || 'Zagadnienie';
          const delta = Math.max(1, Number(obj.mistakeCount || obj.wrongCount || obj.errorCount || 1) || 1);
          const desc =
            normStr(obj.mistakeDescription) ||
            (Array.isArray(obj.concepts) && obj.concepts.length > 0
              ? `Powtarzające się błędy: ${obj.concepts.slice(0, 3).join(', ')}`
              : `Powtarzające się trudności: ${topic}`);

          upsertMistakeIntoList(nextMistakes, {
            subject,
            topic,
            mistakeDescription: desc,
            correction: normStr(obj.correction),
            deltaFrequency: delta,
            lastOccurred: eventTs,
            source: obj.source === 'tutor' ? 'tutor' : obj.source === 'flashcards' ? 'flashcards' : obj.source === 'quiz' ? 'quiz' : 'chat',
            ...(normStr(obj.quizId) ? { quizId: normStr(obj.quizId) } : {}),
            ...(normStr(obj.conversationId) ? { conversationId: normStr(obj.conversationId) } : {})
          });
          touchedCollections.add('mistakes');

          seenEventIds.add(eventId);
          learningForwardQueue.push({
            index: idx,
            payload: {
              ...obj,
              type: 'repeated_difficulty_detected',
              eventId,
              subject,
              topic,
              mistakeCount: delta,
              timestamp: eventTs
            }
          });
          continue;
        }

        // 4. Flashcard mastered / forgotten -> update deck/card state + AdaptiveLearningEngine
        if (rawType === 'flashcard_mastered' || rawType === 'flashcard_forgotten') {
          const cardId = normStr(obj.cardId);
          if (cardId) {
            let cardUpdated = false;
            for (let dIdx = 0; dIdx < nextFlashcards.length; dIdx++) {
              const entry = nextFlashcards[dIdx];
              if (entry && Array.isArray(entry.cards)) {
                const cIdx = entry.cards.findIndex((c: any) => c && String(c.id || '').trim() === cardId);
                if (cIdx >= 0) {
                  const updatedCards = [...entry.cards];
                  const prevCard = updatedCards[cIdx];
                  updatedCards[cIdx] = {
                    ...prevCard,
                    status: rawType === 'flashcard_mastered' ? 'mastered' : 'learning',
                    reviewCount: (Number(prevCard.reviewCount) || 0) + 1,
                    ...(rawType === 'flashcard_forgotten'
                      ? { wrongCount: (Number(prevCard.wrongCount) || 0) + 1 }
                      : {}),
                    lastReviewed: eventTs
                  };
                  nextFlashcards[dIdx] = { ...entry, cards: updatedCards };
                  cardUpdated = true;
                  break;
                }
              } else if (entry && String(entry.id || '').trim() === cardId) {
                nextFlashcards[dIdx] = {
                  ...entry,
                  status: rawType === 'flashcard_mastered' ? 'mastered' : 'learning',
                  reviewCount: (Number(entry.reviewCount) || 0) + 1,
                  ...(rawType === 'flashcard_forgotten'
                    ? { wrongCount: (Number(entry.wrongCount) || 0) + 1 }
                    : {}),
                  lastReviewed: eventTs
                };
                cardUpdated = true;
                break;
              }
            }
            if (cardUpdated) {
              touchedCollections.add('flashcards');
            }
          }

          seenEventIds.add(eventId);
          learningForwardQueue.push({
            index: idx,
            payload: { ...obj, type: rawType, eventId, timestamp: eventTs }
          });
          continue;
        }

        // 5. Tutor session completed (may carry conversation snapshot + adaptive learning outcome)
        if (rawType === 'tutor_session_completed') {
          if (
            (Array.isArray(obj.messages) && obj.messages.length > 0) ||
            (obj.conversation && typeof obj.conversation === 'object') ||
            obj.userMessage ||
            obj.assistantMessage
          ) {
            deferredActions.push({
              index: idx,
              kind: 'conversation',
              eventId,
              eventTs,
              raw: {
                ...obj,
                conversationId: normStr(obj.conversationId || obj.sessionId || obj.conversation?.id)
              }
            });
          }
          seenEventIds.add(eventId);
          learningForwardQueue.push({
            index: idx,
            payload: { ...obj, type: 'tutor_session_completed', eventId, timestamp: eventTs }
          });
          continue;
        }

        // 6. Useful stable preference detected -> memory or pending candidate
        if (rawType === 'stable_preference_detected' || rawType === 'memory_candidate_detected') {
          seenEventIds.add(eventId);
          deferredActions.push({
            index: idx,
            kind: 'memory_candidate',
            eventId,
            eventTs,
            raw: obj
          });
          continue;
        }

        // 7. User explicitly requests memory -> save memory
        if (rawType === 'explicit_memory_requested') {
          seenEventIds.add(eventId);
          deferredActions.push({
            index: idx,
            kind: 'memory_explicit',
            eventId,
            eventTs,
            raw: obj
          });
          continue;
        }

        // 8. Conversation completed -> persist conversation snapshot / exchange
        if (rawType === 'conversation_completed') {
          seenEventIds.add(eventId);
          deferredActions.push({
            index: idx,
            kind: 'conversation',
            eventId,
            eventTs,
            raw: obj
          });
          continue;
        }

        // 9. Language practice completed -> optional transcript save + AdaptiveLearningEngine
        if (rawType === 'language_practice_completed') {
          if (
            (Array.isArray(obj.messages) && obj.messages.length > 0) ||
            (obj.conversation && typeof obj.conversation === 'object') ||
            obj.userMessage ||
            obj.assistantMessage
          ) {
            deferredActions.push({
              index: idx,
              kind: 'conversation',
              eventId,
              eventTs,
              raw: {
                ...obj,
                agentMode: 'MAYA_LANGUAGE_PRACTICE',
                conversationId: normStr(obj.conversationId || obj.sessionId || obj.conversation?.id)
              }
            });
          }
          seenEventIds.add(eventId);
          learningForwardQueue.push({
            index: idx,
            payload: { ...obj, type: 'language_practice_completed', eventId, timestamp: eventTs }
          });
          continue;
        }

        // 10. Goal completed -> mark goal completed + AdaptiveLearningEngine
        if (rawType === 'goal_completed') {
          const goalId = normStr(obj.goalId);
          if (goalId) {
            const gIdx = nextGoals.findIndex((g: any) => g && String(g.id || '').trim() === goalId);
            if (gIdx >= 0 && (!nextGoals[gIdx].completed || Number(nextGoals[gIdx].progressPercent) < 100)) {
              nextGoals[gIdx] = {
                ...nextGoals[gIdx],
                completed: true,
                progressPercent: 100,
                updatedAt: eventTs
              };
              touchedCollections.add('goals');
            }
          }
          seenEventIds.add(eventId);
          learningForwardQueue.push({
            index: idx,
            payload: { ...obj, type: 'goal_completed', eventId, timestamp: eventTs }
          });
          continue;
        }

        // 11. Other supported adaptive learning event (`topic_practised`)
        if (rawType === 'topic_practised') {
          seenEventIds.add(eventId);
          learningForwardQueue.push({
            index: idx,
            payload: { ...obj, type: 'topic_practised', eventId, timestamp: eventTs }
          });
          continue;
        }

        receipts[idx] = {
          ...(explicitId ? { eventId: explicitId } : {}),
          type: rawType,
          status: 'rejected',
          reason: `unsupported_event_type:${rawType}`
        };
      }

      // Flush direct collection edits (preferences, quizzes, mistakes, flashcards, goals) BEFORE memory/conversation sub-calls
      if (touchedCollections.size > 0) {
        const nextProcessedIds =
          nonLearningIdsToMark.length > 0
            ? Array.from(new Set([...(account.processedEventIds || []), ...nonLearningIdsToMark])).slice(
                -MAX_PROCESSED_EVENT_IDS
              )
            : account.processedEventIds;

        const savedDirect = this.accountStore.saveAccountData(
          canonicalUserId,
          {
            ...account,
            ...(nextPrefs !== null ? { learningPreferences: nextPrefs } : {}),
            ...(nextProfile !== null ? { profile: nextProfile } : {}),
            quizzes: nextQuizzes,
            mistakes: nextMistakes,
            flashcards: nextFlashcards,
            goals: nextGoals,
            ...(nextProcessedIds ? { processedEventIds: nextProcessedIds } : {})
          },
          {
            deviceId,
            nowIso,
            touchedCollections: Array.from(touchedCollections)
          }
        );
        phaseAPersisted = true;
        phaseARevision = savedDirect.revision;
        nonLearningIdsToMark.length = 0;
      }

      // Execute deferred memory and conversation operations (each loads fresh disk state & writes atomically)
      for (const action of deferredActions) {
        const { index, kind, eventId, eventTs, raw } = action;
        const rawType = normStr(raw.type);

        if (kind === 'memory_candidate') {
          const textInput = normStr(raw.text);
          const factInput = normStr(raw.fact || raw.content);
          const origin = raw.origin === 'tutor' ? 'tutor' : 'chat';

          if (!textInput && !factInput) {
            receipts[index] = { eventId, type: rawType, status: 'rejected', reason: 'empty_memory_candidate' };
            continue;
          }

          if (detectSensitiveMemoryContent(factInput || textInput).sensitive) {
            receipts[index] = { eventId, type: rawType, status: 'rejected', reason: 'sensitive_pii' };
            continue;
          }

          if (factInput) {
            const cat = (normStr(raw.category) || categorizeMemoryFact(factInput)) as UserMemoryCategory;
            const confidence =
              typeof raw.confidence === 'number' && Number.isFinite(raw.confidence) ? raw.confidence : 0.88;
            const forceConfirmation = raw.requiresConfirmation === true || confidence < 0.85;
            const unified = this.accountStore.loadUnifiedMemories(canonicalUserId);

            if (!unified.enabled) {
              receipts[index] = { eventId, type: rawType, status: 'rejected', reason: 'memory_disabled' };
              continue;
            }

            if (forceConfirmation || unified.autoSaveEnabled === false) {
              const cand: MemoryCandidate = {
                id: `cand-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                content: factInput,
                category: cat,
                kind: 'learning_preference',
                disposition: 'needs_confirmation',
                source: 'auto_extracted',
                importance: raw.importance || 'medium',
                origin,
                confidence,
                requiresConfirmation: true,
                createdAt: eventTs
              };
              const staged = this.accountStore.addPendingMemoryCandidate(canonicalUserId, cand, { deviceId });
              if (staged.added) {
                stagedCandidates.push(cand);
                nonLearningIdsToMark.push(eventId);
                phaseAPersisted = true;
                receipts[index] = { eventId, type: rawType, status: 'applied' };
              } else {
                receipts[index] = { eventId, type: rawType, status: 'deduplicated', reason: 'already_present' };
              }
            } else {
              const res = this.accountStore.upsertMemory(
                canonicalUserId,
                {
                  content: factInput,
                  category: cat,
                  source: 'auto_extracted',
                  importance: raw.importance || 'medium',
                  origin,
                  confidence
                },
                { deviceId, allowProfileOverride: false }
              );
              if (res.rejectedReason === 'sensitive_pii') {
                receipts[index] = { eventId, type: rawType, status: 'rejected', reason: 'sensitive_pii' };
              } else if (res.action === 'pending_confirmation' && res.candidate) {
                stagedCandidates.push(res.candidate);
                nonLearningIdsToMark.push(eventId);
                phaseAPersisted = true;
                phaseARevision = res.revision;
                receipts[index] = { eventId, type: rawType, status: 'applied' };
              } else if (res.action === 'created' || res.action === 'updated') {
                if (res.item) createdMemories.push(res.item);
                nonLearningIdsToMark.push(eventId);
                phaseAPersisted = true;
                phaseARevision = res.revision;
                receipts[index] = { eventId, type: rawType, status: 'applied' };
              } else {
                receipts[index] = { eventId, type: rawType, status: 'deduplicated', reason: 'memory_unchanged' };
              }
            }
          } else {
            const evalRes = this.accountStore.evaluateConversationTurnForMemory(canonicalUserId, textInput, {
              origin,
              module: normStr(raw.module) || undefined,
              deviceId
            });
            createdMemories.push(...evalRes.savedItems);
            stagedCandidates.push(...evalRes.stagedCandidates);

            if (evalRes.rejectedReasons.length > 0 && evalRes.savedItems.length === 0 && evalRes.stagedCandidates.length === 0) {
              receipts[index] = {
                eventId,
                type: rawType,
                status: 'rejected',
                reason: evalRes.rejectedReasons[0]
              };
            } else if (evalRes.savedItems.length > 0 || evalRes.stagedCandidates.length > 0) {
              nonLearningIdsToMark.push(eventId);
              phaseAPersisted = true;
              phaseARevision = this.accountStore.loadAccountData(canonicalUserId).revision;
              receipts[index] = { eventId, type: rawType, status: 'applied' };
            } else {
              receipts[index] = { eventId, type: rawType, status: 'deduplicated', reason: 'no_new_candidate' };
            }
          }
          continue;
        }

        if (kind === 'memory_explicit') {
          const directFact = normStr(raw.fact || raw.content);
          const textInput = normStr(raw.text);
          const rawCombined = directFact || textInput;
          if (!rawCombined) {
            receipts[index] = { eventId, type: rawType, status: 'rejected', reason: 'empty_memory_content' };
            continue;
          }
          if (detectSensitiveMemoryContent(rawCombined).sensitive) {
            receipts[index] = { eventId, type: rawType, status: 'rejected', reason: 'sensitive_pii' };
            continue;
          }

          let finalContent = directFact;
          let finalCategory = (normStr(raw.category) || '') as UserMemoryCategory | '';

          if (!finalContent && textInput) {
            const parsed = parseExplicitMemoryIntent(textInput);
            if (parsed?.cleanedFact) {
              finalContent = parsed.cleanedFact;
              if (!finalCategory) finalCategory = parsed.category;
            } else {
              finalContent = textInput;
            }
          }
          if (!finalCategory) {
            finalCategory = categorizeMemoryFact(finalContent);
          }

          const res = this.accountStore.upsertMemory(
            canonicalUserId,
            {
              content: finalContent,
              category: finalCategory,
              source: 'user_specified',
              importance: raw.importance || 'high',
              origin: raw.origin === 'tutor' ? 'tutor' : raw.origin === 'chat' ? 'chat' : 'manual',
              confidence: 1.0
            },
            { deviceId, allowProfileOverride: true }
          );

          if (res.rejectedReason === 'sensitive_pii') {
            receipts[index] = { eventId, type: rawType, status: 'rejected', reason: 'sensitive_pii' };
          } else if (res.action === 'created' || res.action === 'updated') {
            if (res.item) createdMemories.push(res.item);
            nonLearningIdsToMark.push(eventId);
            phaseAPersisted = true;
            phaseARevision = res.revision;
            receipts[index] = { eventId, type: rawType, status: 'applied' };
          } else {
            receipts[index] = { eventId, type: rawType, status: 'deduplicated', reason: 'memory_unchanged' };
          }
          continue;
        }

        if (kind === 'conversation') {
          const convObj = raw.conversation && typeof raw.conversation === 'object' ? raw.conversation : null;
          const convId = normStr(raw.conversationId || convObj?.id);
          const rawMessages = Array.isArray(raw.messages)
            ? raw.messages
            : Array.isArray(convObj?.messages)
            ? convObj.messages
            : null;
          let savedConv = false;

          if (convId && rawMessages && rawMessages.length > 0) {
            const snap = convObj
              ? { ...convObj, id: convId }
              : {
                  id: convId,
                  type:
                    raw.conversationType === 'tutor' ||
                    rawType === 'tutor_session_completed' ||
                    rawType === 'language_practice_completed'
                      ? 'tutor'
                      : 'chat',
                  title: normStr(raw.title) || undefined,
                  detectedSubject: normStr(raw.subject) || undefined,
                  detectedTopic: normStr(raw.topic) || undefined,
                  messages: rawMessages,
                  createdAt: raw.createdAt || rawMessages[0]?.timestamp || eventTs,
                  updatedAt: raw.updatedAt || eventTs,
                  metadata: {
                    ...(raw.agentMode ? { agentMode: raw.agentMode } : {}),
                    ...(raw.rollingSummary ? { rollingSummary: raw.rollingSummary } : {}),
                    isCompleted: true
                  }
                };
            const snapRes = this.accountStore.syncConversationSnapshot(canonicalUserId, snap, { deviceId });
            if (snapRes.saved) {
              savedConv = true;
              phaseARevision = snapRes.revision;
            }
          } else if (convId && (raw.userMessage || raw.assistantMessage)) {
            const exRes = this.accountStore.upsertConversationExchange(
              canonicalUserId,
              {
                conversationId: convId,
                type:
                  raw.conversationType === 'tutor' ||
                  rawType === 'tutor_session_completed' ||
                  rawType === 'language_practice_completed'
                    ? 'tutor'
                    : 'chat',
                title: normStr(raw.title) || undefined,
                detectedSubject: normStr(raw.subject) || undefined,
                detectedTopic: normStr(raw.topic) || undefined,
                agentMode: normStr(raw.agentMode) || undefined,
                userMessage: raw.userMessage,
                assistantMessage: raw.assistantMessage,
                isCompleted: true
              },
              { deviceId }
            );
            if (exRes.saved) {
              savedConv = true;
              phaseARevision = exRes.revision;
            }
          }

          if (convId && raw.rollingSummary && typeof raw.rollingSummary === 'object') {
            const sumRes = this.accountStore.saveConversationRollingSummary(
              canonicalUserId,
              convId,
              raw.rollingSummary,
              { deviceId }
            );
            if (sumRes.updated) {
              savedConv = true;
              phaseARevision = sumRes.revision;
            }
          }

          // For tutor/language sessions, receipt is completed in Phase B when learning event commits;
          // for pure `conversation_completed`, finalize receipt here.
          if (rawType === 'conversation_completed') {
            if (savedConv) {
              nonLearningIdsToMark.push(eventId);
              phaseAPersisted = true;
              receipts[index] = { eventId, type: rawType, status: 'applied' };
            } else {
              receipts[index] = {
                eventId,
                type: rawType,
                status: 'rejected',
                reason: 'missing_conversation_id_or_messages'
              };
            }
          } else if (savedConv) {
            phaseAPersisted = true;
          }
        }
      }

      // Persist non-learning processedEventIds ledger if any were applied
      if (nonLearningIdsToMark.length > 0) {
        const latestAcc = this.accountStore.loadAccountData(canonicalUserId);
        const existingSet = new Set(Array.isArray(latestAcc.processedEventIds) ? latestAcc.processedEventIds : []);
        const newOnly = nonLearningIdsToMark.filter((id) => !existingSet.has(id));
        if (newOnly.length > 0) {
          const mergedIds = Array.from(new Set([...Array.from(existingSet), ...newOnly])).slice(
            -MAX_PROCESSED_EVENT_IDS
          );
          const savedLedger = this.accountStore.mutateAccountData(
            canonicalUserId,
            (curr) => ({
              ...curr,
              processedEventIds: mergedIds
            }),
            { deviceId, nowIso, touchedCollections: ['progress'] }
          );
          phaseARevision = savedLedger.revision;
          phaseAPersisted = true;
        }
      }
    });

    // Phase B: Run AdaptiveLearningEngine OUTSIDE CanonicalAccountStore.runExclusive (no deadlock)
    let phaseBPersisted = false;
    let finalRevision = phaseARevision;
    let subjectProficiency: Record<string, PersistedSubjectProficiency> = {};
    let languageProficiency: Record<string, PersistedLanguageProficiency> = {};

    if (learningForwardQueue.length > 0) {
      const phaseB = await this.adaptiveLearningEngine.recordEvents(
        canonicalUserId,
        learningForwardQueue.map((item) => item.payload),
        { deviceId, nowIso }
      );
      phaseBPersisted = phaseB.persisted;
      finalRevision = Math.max(finalRevision, phaseB.revision);
      subjectProficiency = phaseB.subjectProficiency;
      languageProficiency = phaseB.languageProficiency;

      for (let i = 0; i < learningForwardQueue.length; i++) {
        const targetIndex = learningForwardQueue[i].index;
        const origRaw = inputs[targetIndex] as Record<string, any> | undefined;
        const origType = normStr(origRaw?.type) || phaseB.receipts[i]?.type || 'unknown';
        receipts[targetIndex] = {
          ...(phaseB.receipts[i]?.eventId ? { eventId: phaseB.receipts[i].eventId } : {}),
          type: origType,
          status: phaseB.receipts[i]?.status || 'rejected',
          ...(phaseB.receipts[i]?.reason ? { reason: phaseB.receipts[i].reason } : {})
        };
      }
    } else {
      const profileSnapshot = this.adaptiveLearningEngine.getProficiencyProfile(canonicalUserId);
      finalRevision = Math.max(finalRevision, profileSnapshot.revision);
      subjectProficiency = profileSnapshot.subjectProficiency;
      languageProficiency = profileSnapshot.languageProficiency;
    }

    const finalReceipts = receipts.filter((r): r is ActivityEventReceipt => Boolean(r));
    const appliedCount = finalReceipts.filter((r) => r.status === 'applied').length;
    const deduplicatedCount = finalReceipts.filter((r) => r.status === 'deduplicated').length;
    const rejectedCount = finalReceipts.filter((r) => r.status === 'rejected').length;

    return {
      confirmed: rejectedCount === 0 || appliedCount > 0 || deduplicatedCount > 0,
      persisted: phaseAPersisted || phaseBPersisted,
      appliedCount,
      deduplicatedCount,
      rejectedCount,
      revision: finalRevision,
      receipts: finalReceipts,
      adaptiveLearning: {
        subjectProficiency,
        languageProficiency
      },
      subjectProficiency,
      languageProficiency,
      createdMemories,
      stagedCandidates,
      updatedPreferences
    };
  }
}
