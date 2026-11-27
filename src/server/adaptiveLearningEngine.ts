import type { CanonicalAccountStore } from './canonicalAccountStore.ts';

export type LearningEventType =
  | 'quiz_completed'
  | 'topic_practised'
  | 'flashcard_mastered'
  | 'flashcard_forgotten'
  | 'repeated_difficulty_detected'
  | 'goal_completed'
  | 'tutor_session_completed'
  | 'language_practice_completed';

export type ProficiencyConfidence = 'insufficient' | 'estimated' | 'demonstrated';
export type ProficiencyLevel = 'beginner' | 'developing' | 'proficient' | 'advanced';
export type ProficiencyTrend = 'insufficient' | 'improving' | 'stable' | 'declining';
export type CefrLevel = 'unknown' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export interface LearningEventInput {
  eventId?: string;
  type: LearningEventType;
  timestamp?: string;
  subject?: string;
  topic?: string;
  language?: string;
  scorePercent?: number;
  correctCount?: number;
  totalQuestions?: number;
  difficulty?: string;
  cardId?: string;
  previouslyMastered?: boolean;
  wrongCount?: number;
  reviewCount?: number;
  mistakeCount?: number;
  concepts?: string[];
  goalId?: string;
  goalTitle?: string;
  sessionId?: string;
  durationMinutes?: number;
  demonstratedUnderstanding?: boolean;
  estimatedCefr?: CefrLevel;
  fluencyScore?: number;
  vocabularyIntroduced?: string[];
  recurringMistakes?: string[];
  correctionStyle?: string;
  quizId?: string;
}

export interface TopicProficiencySummary {
  topic: string;
  level: ProficiencyLevel;
  confidence: ProficiencyConfidence;
  attempts: number;
  averageScore: number;
  recentScores: number[];
  masteredFlashcards: number;
  forgottenCount: number;
  mistakeCount: number;
  needsPractice: boolean;
  lastActivityAt: string;
}

export interface PersistedSubjectProficiency {
  subject: string;
  estimatedLevel: ProficiencyLevel;
  proficiencyScore: number;
  confidence: ProficiencyConfidence;
  trend: ProficiencyTrend;
  consistencyScore: number;
  quizAttempts: number;
  quizAverageScore: number;
  recentQuizScores: number[];
  questionCorrectCount: number;
  questionTotalCount: number;
  correctAnswerRate: number;
  masteredFlashcards: number;
  forgottenMasteredFlashcards: number;
  totalFlashcards: number;
  reviewFrequencyCount: number;
  unresolvedMistakes: number;
  tutorSessionsCount: number;
  demonstratedUnderstandingCount: number;
  difficultyCompleted: { easy: number; medium: number; hard: number };
  topics: Record<string, TopicProficiencySummary>;
  strugglingTopics: string[];
  areasRequiringPractice: string[];
  needsPractice: boolean;
  updatedAt: string;
}

export interface PersistedLanguageProficiency {
  language: string;
  cefrLevel: CefrLevel;
  pendingCefrCandidate?: CefrLevel;
  pendingCefrCount?: number;
  confidence: ProficiencyConfidence;
  sessionsCompleted: number;
  recentFluencyScores: number[];
  vocabularyIntroduced: string[];
  recurringMistakes: string[];
  correctionStyle?: string;
  needsPractice: boolean;
  updatedAt: string;
}

export interface CommittedLearningEventMeta {
  eventId: string;
  type: LearningEventType;
  subject?: string;
  topic?: string;
  language?: string;
  timestamp: string;
}

export interface LearningEventReceipt {
  eventId?: string;
  type: string;
  status: 'applied' | 'deduplicated' | 'rejected';
  reason?: string;
}

export interface AdaptiveLearningSummarySnapshot {
  subjectProficiency: Record<string, PersistedSubjectProficiency>;
  languageProficiency: Record<string, PersistedLanguageProficiency>;
}

export interface RecordEventsResult {
  confirmed: boolean;
  persisted: boolean;
  appliedCount: number;
  deduplicatedCount: number;
  rejectedCount: number;
  revision: number;
  subjectProficiency: Record<string, PersistedSubjectProficiency>;
  languageProficiency: Record<string, PersistedLanguageProficiency>;
  adaptiveLearning: AdaptiveLearningSummarySnapshot;
  receipts: LearningEventReceipt[];
}

const VALID_EVENT_TYPES = new Set<LearningEventType>([
  'quiz_completed',
  'topic_practised',
  'flashcard_mastered',
  'flashcard_forgotten',
  'repeated_difficulty_detected',
  'goal_completed',
  'tutor_session_completed',
  'language_practice_completed'
]);

const VALID_CEFR = new Set<CefrLevel>(['unknown', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']);

const MAX_COMMITTED_EVENTS = 200;
const MAX_PROCESSED_EVENT_IDS = 2000;

function clamp(num: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, num));
}

function normalizeStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function resolveDifficultyWeight(diff?: string): number {
  const lower = normalizeStr(diff).toLowerCase();
  if (lower === 'easy' || lower === 'łatwy' || lower === 'basic') return 0.88;
  if (lower === 'hard' || lower === 'advanced' || lower === 'trudny' || lower === 'olympiad') return 1.12;
  return 1.0;
}

function findRecordByCaseInsensitiveKey<T>(map: Record<string, T>, name: string): { key: string; record: T } | null {
  const target = name.trim().toLowerCase();
  for (const [k, v] of Object.entries(map)) {
    if (k.trim().toLowerCase() === target) {
      return { key: k, record: v };
    }
  }
  return null;
}

function computeConsistencyAndTrend(scores: number[]): {
  consistencyScore: number;
  trend: ProficiencyTrend;
  blendedQuizScore: number;
  historicalAverage: number;
} {
  if (scores.length === 0) {
    return { consistencyScore: 50, trend: 'insufficient', blendedQuizScore: 0, historicalAverage: 0 };
  }
  const historicalAverage = scores.reduce((a, b) => a + b, 0) / scores.length;
  const recentWindow = scores.slice(-3);
  const recentAverage = recentWindow.reduce((a, b) => a + b, 0) / recentWindow.length;
  const blendedQuizScore = scores.length >= 2 ? historicalAverage * 0.6 + recentAverage * 0.4 : historicalAverage;

  if (scores.length < 2) {
    return {
      consistencyScore: 50,
      trend: 'insufficient',
      blendedQuizScore,
      historicalAverage
    };
  }

  const meanAbsDev = scores.reduce((sum, s) => sum + Math.abs(s - historicalAverage), 0) / scores.length;
  const consistencyScore = Math.round(clamp(100 - meanAbsDev * 2.2, 10, 100));

  let trend: ProficiencyTrend = 'insufficient';
  if (scores.length >= 4) {
    const prevSlice = scores.slice(0, -2);
    const lastTwo = scores.slice(-2);
    const prevAvg = prevSlice.reduce((a, b) => a + b, 0) / prevSlice.length;
    const lastAvg = lastTwo.reduce((a, b) => a + b, 0) / lastTwo.length;
    if (lastAvg - prevAvg >= 8) trend = 'improving';
    else if (lastAvg - prevAvg <= -8) trend = 'declining';
    else trend = 'stable';
  } else {
    trend = 'stable';
  }

  return { consistencyScore, trend, blendedQuizScore, historicalAverage };
}

function createEmptySubjectProficiency(subject: string, nowIso: string): PersistedSubjectProficiency {
  return {
    subject,
    estimatedLevel: 'developing',
    proficiencyScore: 50,
    confidence: 'insufficient',
    trend: 'insufficient',
    consistencyScore: 50,
    quizAttempts: 0,
    quizAverageScore: 0,
    recentQuizScores: [],
    questionCorrectCount: 0,
    questionTotalCount: 0,
    correctAnswerRate: 0,
    masteredFlashcards: 0,
    forgottenMasteredFlashcards: 0,
    totalFlashcards: 0,
    reviewFrequencyCount: 0,
    unresolvedMistakes: 0,
    tutorSessionsCount: 0,
    demonstratedUnderstandingCount: 0,
    difficultyCompleted: { easy: 0, medium: 0, hard: 0 },
    topics: {},
    strugglingTopics: [],
    areasRequiringPractice: [],
    needsPractice: false,
    updatedAt: nowIso
  };
}

function createEmptyTopicSummary(topic: string, nowIso: string): TopicProficiencySummary {
  return {
    topic,
    level: 'developing',
    confidence: 'insufficient',
    attempts: 0,
    averageScore: 0,
    recentScores: [],
    masteredFlashcards: 0,
    forgottenCount: 0,
    mistakeCount: 0,
    needsPractice: false,
    lastActivityAt: nowIso
  };
}

function createEmptyLanguageProficiency(language: string, nowIso: string): PersistedLanguageProficiency {
  return {
    language,
    cefrLevel: 'unknown',
    confidence: 'insufficient',
    sessionsCompleted: 0,
    recentFluencyScores: [],
    vocabularyIntroduced: [],
    recurringMistakes: [],
    needsPractice: false,
    updatedAt: nowIso
  };
}

/**
 * Validates and normalizes an incoming learning event; returns null if malformed.
 */
export function validateLearningEvent(raw: unknown): LearningEventInput | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, any>;
  if (typeof obj.type !== 'string' || !VALID_EVENT_TYPES.has(obj.type as LearningEventType)) {
    return null;
  }

  const ts = normalizeStr(obj.timestamp) || new Date().toISOString();
  const subject = normalizeStr(obj.subject).slice(0, 80) || undefined;
  const topic = normalizeStr(obj.topic).slice(0, 120) || undefined;
  const language = normalizeStr(obj.language).slice(0, 60) || undefined;
  const cleanId = normalizeStr(obj.eventId).slice(0, 128);
  const quizId = normalizeStr(obj.quizId).slice(0, 128) || undefined;

  let generatedId = cleanId;
  if (!generatedId) {
    if (obj.type === 'quiz_completed' && quizId) {
      generatedId = `quiz_completed:${quizId}`;
    } else if (obj.type === 'tutor_session_completed' && normalizeStr(obj.sessionId)) {
      generatedId = `tutor_completed:${normalizeStr(obj.sessionId)}`;
    } else if (obj.type === 'language_practice_completed' && normalizeStr(obj.sessionId)) {
      generatedId = `language_practice_completed:${normalizeStr(obj.sessionId)}`;
    } else if (obj.type === 'goal_completed' && normalizeStr(obj.goalId)) {
      generatedId = `goal_completed:${normalizeStr(obj.goalId)}`;
    } else {
      generatedId = `${obj.type}:${subject || 'gen'}:${topic || 'gen'}:${Date.now()}:${Math.random()
        .toString(36)
        .slice(2, 7)}`;
    }
  }

  const out: LearningEventInput = {
    eventId: generatedId,
    type: obj.type as LearningEventType,
    timestamp: ts,
    ...(subject ? { subject } : {}),
    ...(topic ? { topic } : {}),
    ...(language ? { language } : {}),
    ...(quizId ? { quizId } : {})
  };

  if (typeof obj.scorePercent === 'number' && Number.isFinite(obj.scorePercent)) {
    out.scorePercent = clamp(Math.round(obj.scorePercent), 0, 100);
  }
  if (typeof obj.correctCount === 'number' && Number.isFinite(obj.correctCount) && obj.correctCount >= 0) {
    out.correctCount = Math.floor(obj.correctCount);
  }
  if (typeof obj.totalQuestions === 'number' && Number.isFinite(obj.totalQuestions) && obj.totalQuestions > 0) {
    out.totalQuestions = Math.floor(obj.totalQuestions);
  }
  if (typeof obj.difficulty === 'string' && obj.difficulty.trim()) {
    out.difficulty = obj.difficulty.trim().slice(0, 32);
  }
  if (typeof obj.cardId === 'string' && obj.cardId.trim()) {
    out.cardId = obj.cardId.trim().slice(0, 128);
  }
  if (typeof obj.previouslyMastered === 'boolean') {
    out.previouslyMastered = obj.previouslyMastered;
  }
  if (typeof obj.wrongCount === 'number' && Number.isFinite(obj.wrongCount) && obj.wrongCount >= 0) {
    out.wrongCount = Math.floor(obj.wrongCount);
  }
  if (typeof obj.reviewCount === 'number' && Number.isFinite(obj.reviewCount) && obj.reviewCount >= 0) {
    out.reviewCount = Math.floor(obj.reviewCount);
  }
  if (typeof obj.mistakeCount === 'number' && Number.isFinite(obj.mistakeCount) && obj.mistakeCount >= 0) {
    out.mistakeCount = Math.floor(obj.mistakeCount);
  }
  if (Array.isArray(obj.concepts)) {
    out.concepts = obj.concepts
      .map((c: any) => normalizeStr(c).slice(0, 80))
      .filter(Boolean)
      .slice(0, 12);
  }
  if (typeof obj.goalId === 'string' && obj.goalId.trim()) {
    out.goalId = obj.goalId.trim().slice(0, 128);
  }
  if (typeof obj.goalTitle === 'string' && obj.goalTitle.trim()) {
    out.goalTitle = obj.goalTitle.trim().slice(0, 160);
  }
  if (typeof obj.sessionId === 'string' && obj.sessionId.trim()) {
    out.sessionId = obj.sessionId.trim().slice(0, 128);
  }
  if (typeof obj.durationMinutes === 'number' && Number.isFinite(obj.durationMinutes) && obj.durationMinutes >= 0) {
    out.durationMinutes = Math.round(obj.durationMinutes);
  }
  if (typeof obj.demonstratedUnderstanding === 'boolean') {
    out.demonstratedUnderstanding = obj.demonstratedUnderstanding;
  }
  if (typeof obj.estimatedCefr === 'string' && VALID_CEFR.has(obj.estimatedCefr.trim().toUpperCase() as CefrLevel)) {
    out.estimatedCefr = obj.estimatedCefr.trim().toUpperCase() as CefrLevel;
  }
  if (typeof obj.fluencyScore === 'number' && Number.isFinite(obj.fluencyScore)) {
    out.fluencyScore = clamp(Math.round(obj.fluencyScore), 0, 100);
  }
  if (Array.isArray(obj.vocabularyIntroduced)) {
    out.vocabularyIntroduced = obj.vocabularyIntroduced
      .map((v: any) => normalizeStr(v).slice(0, 80))
      .filter(Boolean)
      .slice(0, 40);
  }
  if (Array.isArray(obj.recurringMistakes)) {
    out.recurringMistakes = obj.recurringMistakes
      .map((m: any) => normalizeStr(m).slice(0, 140))
      .filter(Boolean)
      .slice(0, 20);
  }
  if (typeof obj.correctionStyle === 'string' && obj.correctionStyle.trim()) {
    out.correctionStyle = obj.correctionStyle.trim().slice(0, 60);
  }

  return out;
}

/**
 * Recomputes conservative multi-signal proficiency, confidence tier, consistency, trend,
 * and practice areas for one subject record.
 */
export function recomputeSubjectProficiency(
  rec: PersistedSubjectProficiency,
  nowIso: string
): PersistedSubjectProficiency {
  const { consistencyScore, trend, blendedQuizScore, historicalAverage } = computeConsistencyAndTrend(
    rec.recentQuizScores
  );
  const quizAvg = rec.quizAttempts > 0 ? Math.round(historicalAverage) : rec.quizAverageScore;
  const questionRate =
    rec.questionTotalCount > 0
      ? Math.round((rec.questionCorrectCount / rec.questionTotalCount) * 100)
      : quizAvg;

  const difficultyTotal =
    rec.difficultyCompleted.easy + rec.difficultyCompleted.medium + rec.difficultyCompleted.hard;
  const difficultyFactor =
    difficultyTotal > 0
      ? (rec.difficultyCompleted.easy * 0.9 +
          rec.difficultyCompleted.medium * 1.0 +
          rec.difficultyCompleted.hard * 1.1) /
        difficultyTotal
      : 1.0;

  const fcDenom = rec.masteredFlashcards + rec.forgottenMasteredFlashcards;
  const flashcardStrength =
    fcDenom > 0 ? clamp((rec.masteredFlashcards / fcDenom) * 100, 0, 100) : null;

  let confidence: ProficiencyConfidence = 'insufficient';
  if (
    rec.quizAttempts >= 3 ||
    (rec.quizAttempts >= 2 && rec.masteredFlashcards >= 5) ||
    (rec.quizAttempts >= 2 && rec.tutorSessionsCount >= 2 && rec.demonstratedUnderstandingCount >= 2)
  ) {
    confidence = 'demonstrated';
  } else if (
    rec.quizAttempts >= 1 ||
    rec.reviewFrequencyCount >= 2 ||
    rec.masteredFlashcards >= 2 ||
    rec.tutorSessionsCount >= 1 ||
    rec.unresolvedMistakes >= 1
  ) {
    confidence = 'estimated';
  }

  let baseScore = 50;
  if (rec.quizAttempts > 0 && flashcardStrength !== null) {
    baseScore = blendedQuizScore * 0.72 + flashcardStrength * 0.28;
  } else if (rec.quizAttempts > 0) {
    baseScore = rec.questionTotalCount > 0 ? blendedQuizScore * 0.75 + questionRate * 0.25 : blendedQuizScore;
  } else if (flashcardStrength !== null) {
    baseScore = flashcardStrength;
  } else if (rec.demonstratedUnderstandingCount > 0) {
    baseScore = 65 + Math.min(12, rec.demonstratedUnderstandingCount * 4);
  }

  const weightedScore = clamp(baseScore * difficultyFactor, 0, 100);
  const mistakePenalty = Math.min(26, rec.unresolvedMistakes * 6);
  const forgottenPenalty = Math.min(18, rec.forgottenMasteredFlashcards * 6);
  const struggleSet = new Set<string>();
  const practiceSet = new Set<string>();

  const nextTopics: Record<string, TopicProficiencySummary> = {};
  for (const [tKey, rawTopic] of Object.entries(rec.topics || {})) {
    const t = { ...rawTopic };
    const tStats = computeConsistencyAndTrend(t.recentScores || []);
    const tAvg = t.attempts > 0 ? Math.round(tStats.historicalAverage) : t.averageScore;
    let tConf: ProficiencyConfidence = 'insufficient';
    if (t.attempts >= 3 || (t.attempts >= 2 && t.masteredFlashcards >= 4)) {
      tConf = 'demonstrated';
    } else if (t.attempts >= 1 || t.masteredFlashcards >= 1 || t.mistakeCount >= 1 || t.forgottenCount >= 1) {
      tConf = 'estimated';
    }

    const topicNeedsPractice =
      t.forgottenCount > 0 || t.mistakeCount >= 2 || (t.attempts > 0 && tAvg < 65);

    let tLevel: ProficiencyLevel = 'developing';
    if (tConf !== 'insufficient') {
      if (tConf === 'demonstrated' && tAvg >= 85 && t.mistakeCount <= 1 && t.forgottenCount === 0) {
        tLevel = 'advanced';
      } else if ((tAvg >= 72 || (t.attempts === 0 && t.masteredFlashcards >= 4)) && !topicNeedsPractice) {
        tLevel = 'proficient';
      } else if ((t.attempts > 0 && tAvg < 52) || t.mistakeCount >= 3) {
        tLevel = 'beginner';
      }
    }

    if (topicNeedsPractice) {
      practiceSet.add(t.topic);
      if ((t.attempts > 0 && tAvg < 60) || t.mistakeCount >= 2) {
        struggleSet.add(t.topic);
      }
    }

    nextTopics[tKey] = {
      ...t,
      averageScore: tAvg,
      confidence: tConf,
      level: tLevel,
      needsPractice: topicNeedsPractice
    };
  }

  for (const st of rec.strugglingTopics || []) {
    if (st) {
      struggleSet.add(st);
      practiceSet.add(st);
    }
  }

  const finalScore = Math.round(clamp(weightedScore - mistakePenalty - forgottenPenalty, 0, 100));

  let estimatedLevel: ProficiencyLevel = 'developing';
  if (confidence !== 'insufficient') {
    if (
      confidence === 'demonstrated' &&
      finalScore >= 85 &&
      rec.unresolvedMistakes <= 1 &&
      consistencyScore >= 65 &&
      struggleSet.size === 0
    ) {
      estimatedLevel = 'advanced';
    } else if (finalScore >= 72 && struggleSet.size === 0 && practiceSet.size <= 1) {
      estimatedLevel = 'proficient';
    } else if (finalScore < 50 || (rec.unresolvedMistakes >= 3 && finalScore < 62)) {
      estimatedLevel = 'beginner';
    } else {
      estimatedLevel = 'developing';
    }
  }

  const needsPractice =
    struggleSet.size > 0 ||
    practiceSet.size > 0 ||
    rec.unresolvedMistakes >= 2 ||
    rec.forgottenMasteredFlashcards > 0 ||
    (rec.quizAttempts > 0 && quizAvg < 65);

  return {
    ...rec,
    estimatedLevel,
    proficiencyScore: confidence === 'insufficient' ? 0 : finalScore,
    confidence,
    trend,
    consistencyScore,
    quizAverageScore: quizAvg,
    correctAnswerRate: questionRate,
    topics: nextTopics,
    strugglingTopics: Array.from(struggleSet),
    areasRequiringPractice: Array.from(practiceSet),
    needsPractice,
    updatedAt: nowIso
  };
}

/**
 * Event-driven, idempotent backend engine that maintains multi-domain proficiency
 * (per subject, per topic, and language CEFR) inside `CanonicalAccountStore`.
 */
export class AdaptiveLearningEngine {
  private readonly accountStore: CanonicalAccountStore;

  constructor(options: { accountStore: CanonicalAccountStore }) {
    this.accountStore = options.accountStore;
  }

  /**
   * Persists a batch of learning events idempotently inside `CanonicalAccountStore.runExclusive`.
   * Avoids unnecessary database writes when all events were already recorded or rejected.
   */
  public async recordEvents(
    userId: string,
    rawEvents: unknown[],
    meta?: { deviceId?: string; nowIso?: string }
  ): Promise<RecordEventsResult> {
    const canonicalUserId = this.accountStore.resolveCanonicalUserIdOrThrow(userId);
    const nowIso = meta?.nowIso || new Date().toISOString();

    return this.accountStore.runExclusive(canonicalUserId, () => {
      const account = this.accountStore.loadAccountData(canonicalUserId);
      const existingEvents: CommittedLearningEventMeta[] = Array.isArray(account.learningEvents)
        ? [...account.learningEvents]
        : [];
      const existingProcessedIds: string[] = Array.isArray(account.processedEventIds)
        ? [...account.processedEventIds]
        : [];
      const seenEventIds = new Set<string>([
        ...existingEvents.map((e) => String(e?.eventId || '').trim()).filter(Boolean),
        ...existingProcessedIds.map((id) => String(id || '').trim()).filter(Boolean)
      ]);

      const subjectProficiency: Record<string, PersistedSubjectProficiency> =
        account.subjectProficiency && typeof account.subjectProficiency === 'object'
          ? JSON.parse(JSON.stringify(account.subjectProficiency))
          : {};
      const languageProficiency: Record<string, PersistedLanguageProficiency> =
        account.languageProficiency && typeof account.languageProficiency === 'object'
          ? JSON.parse(JSON.stringify(account.languageProficiency))
          : {};
      const difficultyMap: Record<string, any> =
        account.difficulty && typeof account.difficulty === 'object'
          ? JSON.parse(JSON.stringify(account.difficulty))
          : {};

      let appliedCount = 0;
      let deduplicatedCount = 0;
      let rejectedCount = 0;
      let difficultyTouched = false;
      const receipts: LearningEventReceipt[] = [];

      for (const raw of Array.isArray(rawEvents) ? rawEvents : []) {
        const rawObj = raw && typeof raw === 'object' ? (raw as Record<string, any>) : null;
        const rawType = typeof rawObj?.type === 'string' ? rawObj.type : 'unknown';
        const rawEventId = typeof rawObj?.eventId === 'string' && rawObj.eventId.trim() ? rawObj.eventId.trim() : undefined;
        const ev = validateLearningEvent(raw);
        if (!ev) {
          rejectedCount += 1;
          receipts.push({
            ...(rawEventId ? { eventId: rawEventId } : {}),
            type: rawType,
            status: 'rejected',
            reason: 'invalid_learning_event_payload'
          });
          continue;
        }
        if (ev.eventId && seenEventIds.has(ev.eventId)) {
          deduplicatedCount += 1;
          receipts.push({
            eventId: ev.eventId,
            type: ev.type,
            status: 'deduplicated',
            reason: 'already_processed'
          });
          continue;
        }

        const eventTs = ev.timestamp || nowIso;
        if (ev.type === 'language_practice_completed') {
          const langName = ev.language || ev.subject || 'Język obcy';
          const matchedLang = findRecordByCaseInsensitiveKey(languageProficiency, langName);
          const langKey = matchedLang ? matchedLang.key : langName;
          const langRec: PersistedLanguageProficiency = matchedLang
            ? matchedLang.record
            : createEmptyLanguageProficiency(langName, eventTs);

          langRec.sessionsCompleted += 1;
          if (typeof ev.fluencyScore === 'number') {
            langRec.recentFluencyScores = [...langRec.recentFluencyScores, ev.fluencyScore].slice(-10);
          }
          if (Array.isArray(ev.vocabularyIntroduced) && ev.vocabularyIntroduced.length > 0) {
            const vocabSet = new Set([...(langRec.vocabularyIntroduced || []), ...ev.vocabularyIntroduced]);
            langRec.vocabularyIntroduced = Array.from(vocabSet).slice(-200);
          }
          if (Array.isArray(ev.recurringMistakes) && ev.recurringMistakes.length > 0) {
            const misSet = new Set([...(langRec.recurringMistakes || []), ...ev.recurringMistakes]);
            langRec.recurringMistakes = Array.from(misSet).slice(-50);
          }
          if (ev.correctionStyle) {
            langRec.correctionStyle = ev.correctionStyle;
          }

          // Conservative CEFR stepping: require corroboration before changing established level
          if (ev.estimatedCefr && ev.estimatedCefr !== 'unknown') {
            if (langRec.cefrLevel === 'unknown') {
              langRec.cefrLevel = ev.estimatedCefr;
              langRec.pendingCefrCandidate = undefined;
              langRec.pendingCefrCount = 0;
            } else if (ev.estimatedCefr === langRec.cefrLevel) {
              langRec.pendingCefrCandidate = undefined;
              langRec.pendingCefrCount = 0;
            } else if (langRec.pendingCefrCandidate === ev.estimatedCefr) {
              langRec.pendingCefrCount = (langRec.pendingCefrCount || 1) + 1;
              if (langRec.pendingCefrCount >= 2) {
                langRec.cefrLevel = ev.estimatedCefr;
                langRec.pendingCefrCandidate = undefined;
                langRec.pendingCefrCount = 0;
              }
            } else {
              langRec.pendingCefrCandidate = ev.estimatedCefr;
              langRec.pendingCefrCount = 1;
            }
          }

          langRec.confidence =
            langRec.sessionsCompleted >= 3
              ? 'demonstrated'
              : langRec.sessionsCompleted >= 1
              ? 'estimated'
              : 'insufficient';
          langRec.needsPractice =
            (langRec.recurringMistakes?.length || 0) >= 2 ||
            (langRec.recentFluencyScores.length > 0 &&
              langRec.recentFluencyScores[langRec.recentFluencyScores.length - 1] < 65);
          langRec.updatedAt = eventTs;
          languageProficiency[langKey] = langRec;
        } else {
          const subjectName = ev.subject || 'Wiedza ogólna';
          const matchedSubj = findRecordByCaseInsensitiveKey(subjectProficiency, subjectName);
          const subjKey = matchedSubj ? matchedSubj.key : subjectName;
          const subjRec: PersistedSubjectProficiency = matchedSubj
            ? matchedSubj.record
            : createEmptySubjectProficiency(subjectName, eventTs);

          const topicName = ev.topic || '';
          let topicRec: TopicProficiencySummary | null = null;
          if (topicName) {
            const matchedTopic = findRecordByCaseInsensitiveKey(subjRec.topics, topicName);
            const topicKey = matchedTopic ? matchedTopic.key : topicName;
            topicRec = matchedTopic ? matchedTopic.record : createEmptyTopicSummary(topicName, eventTs);
            topicRec.lastActivityAt = eventTs;
            subjRec.topics[topicKey] = topicRec;
          }

          if (ev.type === 'quiz_completed') {
            const score = typeof ev.scorePercent === 'number' ? ev.scorePercent : 0;
            const weight = resolveDifficultyWeight(ev.difficulty);
            const effectiveWeightedScore = clamp(Math.round(score * (weight >= 1 ? 1 : 0.96)), 0, 100);
            subjRec.quizAttempts += 1;
            subjRec.recentQuizScores = [...subjRec.recentQuizScores, effectiveWeightedScore].slice(-10);

            if (typeof ev.totalQuestions === 'number' && typeof ev.correctCount === 'number') {
              subjRec.questionCorrectCount += Math.min(ev.correctCount, ev.totalQuestions);
              subjRec.questionTotalCount += ev.totalQuestions;
            }

            if (weight < 1) subjRec.difficultyCompleted.easy += 1;
            else if (weight > 1) subjRec.difficultyCompleted.hard += 1;
            else subjRec.difficultyCompleted.medium += 1;

            if (topicRec) {
              topicRec.attempts += 1;
              topicRec.recentScores = [...topicRec.recentScores, score].slice(-8);
            }
          } else if (ev.type === 'topic_practised') {
            subjRec.reviewFrequencyCount += 1;
            if (ev.demonstratedUnderstanding) {
              subjRec.demonstratedUnderstandingCount += 1;
            }
            if (typeof ev.scorePercent === 'number' && topicRec) {
              topicRec.attempts += 1;
              topicRec.recentScores = [...topicRec.recentScores, ev.scorePercent].slice(-8);
            }
          } else if (ev.type === 'flashcard_mastered') {
            subjRec.masteredFlashcards += 1;
            subjRec.totalFlashcards = Math.max(subjRec.totalFlashcards, subjRec.masteredFlashcards);
            subjRec.reviewFrequencyCount += 1;
            if (topicRec) {
              topicRec.masteredFlashcards += 1;
            }
          } else if (ev.type === 'flashcard_forgotten') {
            subjRec.reviewFrequencyCount += 1;
            if (ev.previouslyMastered) {
              subjRec.forgottenMasteredFlashcards += 1;
              subjRec.masteredFlashcards = Math.max(0, subjRec.masteredFlashcards - 1);
            }
            if (topicRec) {
              topicRec.forgottenCount += 1;
              if (ev.previouslyMastered) {
                topicRec.masteredFlashcards = Math.max(0, topicRec.masteredFlashcards - 1);
              }
            }
          } else if (ev.type === 'repeated_difficulty_detected') {
            const delta = Math.max(1, ev.mistakeCount || 1);
            subjRec.unresolvedMistakes += delta;
            if (topicRec) {
              topicRec.mistakeCount += delta;
            }
            if (topicName) {
              const diffKey = `${subjectName.trim().toLowerCase()}:::${topicName.trim().toLowerCase()}`;
              const prevDiff = difficultyMap[diffKey] || {
                subject: subjectName,
                topic: topicName,
                mistakeCount: 0,
                explanationRequestsCount: 0,
                quizAttemptsCount: 0,
                quizAverageScore: 100,
                flashcardStrugglesCount: 0,
                isStruggling: false,
                currentDifficultyModifier: 'standard',
                lastActivityDate: eventTs,
                specificConceptsStruggled: []
              };
              prevDiff.mistakeCount += delta;
              prevDiff.isStruggling = true;
              prevDiff.currentDifficultyModifier = 'easier';
              prevDiff.lastActivityDate = eventTs;
              if (Array.isArray(ev.concepts)) {
                prevDiff.specificConceptsStruggled = Array.from(
                  new Set([...(prevDiff.specificConceptsStruggled || []), ...ev.concepts])
                ).slice(-6);
              }
              difficultyMap[diffKey] = prevDiff;
              difficultyTouched = true;
            }
          } else if (ev.type === 'tutor_session_completed') {
            subjRec.tutorSessionsCount += 1;
            if (ev.demonstratedUnderstanding) {
              subjRec.demonstratedUnderstandingCount += 1;
            }
          } else if (ev.type === 'goal_completed') {
            subjRec.demonstratedUnderstandingCount += 1;
          }

          subjectProficiency[subjKey] = recomputeSubjectProficiency(subjRec, eventTs);
        }

        if (ev.eventId) {
          seenEventIds.add(ev.eventId);
          existingProcessedIds.push(ev.eventId);
          existingEvents.push({
            eventId: ev.eventId,
            type: ev.type,
            ...(ev.subject ? { subject: ev.subject } : {}),
            ...(ev.topic ? { topic: ev.topic } : {}),
            ...(ev.language ? { language: ev.language } : {}),
            timestamp: eventTs
          });
        }
        receipts.push({
          ...(ev.eventId ? { eventId: ev.eventId } : {}),
          type: ev.type,
          status: 'applied'
        });
        appliedCount += 1;
      }

      const adaptiveLearning: AdaptiveLearningSummarySnapshot = {
        subjectProficiency,
        languageProficiency
      };

      if (appliedCount === 0) {
        return {
          confirmed: rejectedCount === 0 || deduplicatedCount > 0,
          persisted: false,
          appliedCount: 0,
          deduplicatedCount,
          rejectedCount,
          revision: account.revision,
          subjectProficiency,
          languageProficiency,
          adaptiveLearning,
          receipts
        };
      }

      const nextProcessedIds = Array.from(new Set(existingProcessedIds)).slice(-MAX_PROCESSED_EVENT_IDS);

      const saved = this.accountStore.saveAccountData(
        canonicalUserId,
        {
          ...account,
          subjectProficiency,
          languageProficiency,
          learningEvents: existingEvents.slice(-MAX_COMMITTED_EVENTS),
          processedEventIds: nextProcessedIds,
          ...(difficultyTouched ? { difficulty: difficultyMap } : {})
        },
        {
          deviceId: meta?.deviceId,
          nowIso,
          touchedCollections: difficultyTouched ? ['difficulty', 'progress'] : ['progress']
        }
      );

      return {
        confirmed: true,
        persisted: true,
        appliedCount,
        deduplicatedCount,
        rejectedCount,
        revision: saved.revision,
        subjectProficiency,
        languageProficiency,
        adaptiveLearning,
        receipts
      };
    });
  }

  /**
   * Returns current domain-separated subject and language CEFR proficiency for an authenticated user.
   */
  public getProficiencyProfile(userId: string): {
    accountId: string;
    revision: number;
    subjectProficiency: Record<string, PersistedSubjectProficiency>;
    languageProficiency: Record<string, PersistedLanguageProficiency>;
  } {
    const account = this.accountStore.loadAccountData(userId);
    const subjectProficiency: Record<string, PersistedSubjectProficiency> =
      account.subjectProficiency && typeof account.subjectProficiency === 'object'
        ? account.subjectProficiency
        : {};
    const languageProficiency: Record<string, PersistedLanguageProficiency> =
      account.languageProficiency && typeof account.languageProficiency === 'object'
        ? account.languageProficiency
        : {};

    return {
      accountId: account.accountId,
      revision: account.revision,
      subjectProficiency,
      languageProficiency
    };
  }
}
