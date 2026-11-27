import type { CanonicalAccountRecord, CanonicalAccountStore } from './canonicalAccountStore.ts';
import {
  ConversationMemoryManager,
  type ConversationMetaInput,
  type ConversationRollingSummary,
  type ManagedConversationWindow
} from './conversationMemoryManager.ts';
import type { PersonalizationContextOptions } from '../services/personalizationEngine.ts';
import { detectSensitiveMemoryContent } from '../utils/longTermMemoryEngine.ts';
import type {
  LearningGoal,
  PersonalizationPreferences,
  ResponseStyle,
  TutorSettings,
  UserMemoryItem,
  UserMistakeItem,
  UserProfile,
  UserProgress,
  UserStatistics,
  EducationLevel
} from '../types/index.ts';

export type BrainAiModule =
  | 'chat'
  | 'tutor'
  | 'language_practice'
  | 'quiz'
  | 'flashcards'
  | 'learning_plan'
  | 'help'
  | 'support';

export interface SubjectProficiencySnapshot {
  subject: string;
  estimatedLevel: 'beginner' | 'developing' | 'proficient' | 'advanced';
  confidence: 'insufficient' | 'estimated' | 'demonstrated';
  proficiencyScore?: number;
  trend?: 'insufficient' | 'improving' | 'stable' | 'declining' | string;
  consistencyScore?: number;
  correctAnswerRate?: number;
  quizAttempts: number;
  quizAverageScore: number;
  masteredFlashcards: number;
  totalFlashcards: number;
  unresolvedMistakes: number;
  strugglingTopics: string[];
  areasRequiringPractice?: string[];
  needsPractice: boolean;
}

export interface LanguageProficiencySnapshot {
  language: string;
  cefrLevel: 'unknown' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
  confidence: 'insufficient' | 'estimated' | 'demonstrated';
  vocabularyIntroduced: string[];
  recurringMistakes: string[];
  correctionStyle?: string;
  sessionsCompleted: number;
  needsPractice?: boolean;
}

export interface LanguagePracticeContextPayload {
  isPersonalized: boolean;
  targetLanguage: string | null;
  knownCefrLevel: 'unknown' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
  confidence: 'insufficient' | 'estimated' | 'demonstrated';
  requiresAssessment: boolean;
  languageGoals: string[];
  previousSessionsCompleted: number;
  vocabularyIntroduced: string[];
  recurringMistakes: string[];
  pronunciationGoals: string[];
  preferredCorrectionStyle: string;
  verifiedKnownFacts: string[];
  assessmentDirective: string;
  relevantMemories: string[];
}

export interface SupportPriorIssueSummary {
  diagnosticId: string;
  title: string;
  deviceOrOs?: string;
  status?: string;
  saved?: boolean;
  summary?: string;
  failedStepNote?: string;
  updatedAt?: string;
}

export interface BrainStrugglingTopic {
  subject?: string;
  topic: string;
  mistakeCount: number;
  concepts: string[];
}

export interface UnifiedUserPersonalizationRecord {
  profile: Partial<UserProfile>;
  educationAndLearningPreferences: {
    educationLevel: EducationLevel;
    schoolGrade: string;
    schoolField: string;
    subjects: string[];
    favouriteSubjects: string[];
    learningGoals: string[];
    currentLearningPriority: string;
    explanationMethod: string;
    responseLengthMode: string;
    responseLengthValue: string;
    responseLength: string;
    detailLevel: string;
    examplesCount: string;
    learningPace: string;
    difficultyLevel: string;
    studySchedule: Record<string, any> | null;
  };
  learningPerformance: {
    completedQuizzesCount: number;
    quizzesAverageScore: number;
    recentQuizResults: Array<{
      id: string;
      subject: string;
      topic: string;
      score: number;
      completedAt?: string;
    }>;
    flashcardsTotal: number;
    flashcardsMastered: number;
    flashcardsToReview: number;
    flashcardMasteryRate: number;
    totalStudyMinutes: number;
    activeDaysCount: number;
    unresolvedMistakes: UserMistakeItem[];
    activeGoals: LearningGoal[];
    urgentGoals: LearningGoal[];
    strugglingTopics: BrainStrugglingTopic[];
  };
  subjectProficiency: Record<string, SubjectProficiencySnapshot>;
  languageProficiency: Record<string, LanguageProficiencySnapshot>;
  communicationPreferences: {
    preferredName: string;
    addressForm: 'male' | 'female';
    language: string;
    responseLength: string;
    detailLevel: string;
    explanationMethod: string;
    tutorSettings: Partial<TutorSettings>;
  };
  longTermMemories: {
    enabled: boolean;
    items: UserMemoryItem[];
  };
  conversationHistory: {
    conversationId?: string;
    messages: Array<{ role: 'user' | 'assistant'; text: string; timestamp?: string }>;
    totalAvailable: number;
    source: 'canonical' | 'client' | 'merged' | 'none';
    recentWindowCount?: number;
    summarizedOlderCount?: number;
    hasRollingSummary?: boolean;
    restoredAcrossSession?: boolean;
    activeTopic?: string;
  };
  currentSessionContext: {
    module: BrainAiModule;
    subject?: string;
    topic?: string;
    query?: string;
    conversationId?: string;
    agentMode?: string;
    recentConfusion?: boolean;
    masteryDetected?: boolean;
    mistakeContext?: any;
    activeQuizContext?: PersonalizationContextOptions['activeQuizContext'];
    activeFlashcardContext?: PersonalizationContextOptions['activeFlashcardContext'];
  };
}

export interface BrainClientFallback {
  userProfile?: any;
  personalizationPreferences?: any;
  tutorSettings?: any;
  memories?: any[];
  mistakes?: any[];
  goals?: any[];
  progress?: any;
  history?: any[];
  style?: ResponseStyle;
  educationLevel?: EducationLevel;
  activeQuizContext?: PersonalizationContextOptions['activeQuizContext'];
  activeFlashcardContext?: PersonalizationContextOptions['activeFlashcardContext'];
  mistakeContext?: any;
  recentConfusion?: boolean;
  masteryDetected?: boolean;
}

export interface BrainContextRequest {
  authenticatedUserId: string | null;
  isTransient?: boolean;
  module: BrainAiModule;
  query?: string;
  subject?: string;
  topic?: string;
  conversationId?: string;
  agentMode?: string;
  clientFallback?: BrainClientFallback;
}

export interface AssembledAiContext {
  source: 'canonical_account' | 'guest_request' | 'non_personalized';
  authenticatedUserId: string | null;
  accountRevision: number | null;
  isPersonalized: boolean;
  module: BrainAiModule;
  record: UnifiedUserPersonalizationRecord;
  relevantMemories: UserMemoryItem[];
  relevantMistakes: UserMistakeItem[];
  relevantStrugglingTopics: BrainStrugglingTopic[];
  relevantSubjectProficiency: SubjectProficiencySnapshot[];
  relevantConversationMessages: Array<{ role: 'user' | 'assistant'; text: string; timestamp?: string }>;
  conversationWindow: ManagedConversationWindow;
  engineOptions: PersonalizationContextOptions;
}

const SENSITIVE_MEMORY_PATTERNS: RegExp[] = [
  /kl-rec-[a-z0-9-]{6,}/i,
  /\brec-[a-z0-9]{4,}-[a-z0-9-]{4,}/i,
  /\bsk-[a-z0-9_-]{16,}/i,
  /\bAIza[0-9A-Za-z_-]{20,}/,
  /\bBearer\s+[A-Za-z0-9._-]{16,}/i,
  /(?:moje\s+hasło\s+to|hasło\s*:|my\s+password\s+is|password\s*:)/i,
  /\b\d{11}\b/,
  /\b(?:\d[ -]*?){13,19}\b/
];

const TECH_SUPPORT_MEMORY_HINTS =
  /windows|macos|linux|ubuntu|android|\bios\b|iphone|ipad|macbook|laptop|komputer|przeglądark|chrome|firefox|safari|edge|mikrofon|słuchawk|bluetooth|wi-?fi|router|sterownik|klawiatura|mysz|ekran|drukark|zwięzł|krótkie odpowiedzi|szczegółowe odpowiedzi/i;

const EXPLICIT_DEVICE_OR_TECH_HINTS =
  /\b(windows|macos|linux|ubuntu|android|ios|iphone|ipad|macbook|laptop|komputer|chrome|firefox|safari|edge|mikrofon|wi-?fi|router)\b/i;

const EDUCATIONAL_MEMORY_BLOCK_HINTS =
  /matematyk|równan|funkcj|całk|pochodn|trygonometri|biologi|fotosyntez|histori|chemi|fizyk|układ słoneczn|system słoneczn|gramatyk|angielsk|niemieck|hiszpańsk|francusk|szkoł|klasa\s*\d|matur|sprawdzian|egzamin|kartkówk|lekcj|fiszki|quiz|zadanie domowe/i;

const SUPPORT_BLOCKED_CATEGORIES = new Set([
  'education',
  'knowledge',
  'difficulty',
  'mistake_pattern',
  'goals',
  'learning_style'
]);

const LANGUAGE_MEMORY_HINTS =
  /język|language|angielsk|english|niemieck|german|hiszpańsk|spanish|francusk|french|włosk|italian|cefr|\b[abc][12]\b|słówk|vocabulary|gramatyk|grammar|wymow|pronunciation|akcent|mówien|błąd|correction|tłumacz/i;

const LANGUAGE_ALIAS_MAP: Record<string, string> = {
  en: 'English',
  eng: 'English',
  english: 'English',
  angielski: 'English',
  angielskiego: 'English',
  'język angielski': 'English',
  de: 'German',
  ger: 'German',
  deu: 'German',
  german: 'German',
  niemiecki: 'German',
  niemieckiego: 'German',
  'język niemiecki': 'German',
  es: 'Spanish',
  spa: 'Spanish',
  spanish: 'Spanish',
  hiszpański: 'Spanish',
  hiszpanski: 'Spanish',
  hiszpańskiego: 'Spanish',
  'język hiszpański': 'Spanish',
  fr: 'French',
  fra: 'French',
  french: 'French',
  francuski: 'French',
  francuskiego: 'French',
  'język francuski': 'French',
  it: 'Italian',
  ita: 'Italian',
  italian: 'Italian',
  włoski: 'Italian',
  wloski: 'Italian',
  włoskiego: 'Italian',
  'język włoski': 'Italian'
};

const PRONUNCIATION_MEMORY_HINTS = /wymow|pronunciation|akcent|accent|fonetyk|phonetic|intonacj/i;

const ACADEMIC_DOMAIN_PATTERNS: Array<{ domain: string; regex: RegExp }> = [
  {
    domain: 'math',
    regex: /\b(matematyk|algebr|geometri|trygonometri|całk|calk|pochodn|logarytm|równani|rownani|funkcj|parabol|macierz|ułamk|ulamk|wielomian)\w*/i
  },
  {
    domain: 'biology',
    regex: /\b(biologi|fotosyntez|komórk|komork|mitochondri|rybosom|genetyk|dna\b|rna\b|ewolucj|ekologi|anatomi|cytologi)\w*/i
  },
  {
    domain: 'chemistry',
    regex: /\b(chemi|redoks|wiązan|wiazan|kowalencyjn|elektroujemn|stechiometri|kwas\w*|zasad\w*|mol\b|pierwiastk)\w*/i
  },
  {
    domain: 'physics',
    regex: /\b(fizyk|dynamik|kinematyk|termodynamik|elektromagnetyzm|optyk|grawitacj|pęd\b|ped\b)\w*/i
  },
  {
    domain: 'history',
    regex: /\b(histori|oświeceni|oswieceni|średniowiecz|sredniowiecz|starożyt|starozyt|wojn\w*\s+światow|powstani)\w*/i
  },
  {
    domain: 'geography',
    regex: /\b(geografi|klimat|kartografi|tektonik|litosfer|hydrosfer|atmosfer)\w*/i
  },
  {
    domain: 'informatics',
    regex: /\b(informatyk|programowani|algorytm|graf\w*|python|javascript|typescript|struktur\w*\s+danych|baz\w*\s+danych|sql\b|pseudokod)\w*/i
  },
  {
    domain: 'polish',
    regex: /\b(język\w*\s+polski|jezyk\w*\s+polski|lektur\w*|romantyzm|pozytywizm|młoda\s+polska|rozprawk)\w*/i
  },
  {
    domain: 'english',
    regex: /\b(angielsk|english|present\s+perfect|past\s+simple|phrasal\s+verb|angielszczyzn)\w*/i
  },
  {
    domain: 'german',
    regex: /\b(niemieck|german|deutsch|perfekt\b|präteritum|konjunktiv)\w*/i
  },
  {
    domain: 'spanish',
    regex: /\b(hiszpańsk|hiszpansk|spanish|español|subjuntivo)\w*/i
  },
  {
    domain: 'french',
    regex: /\b(francusk|french|français)\w*/i
  },
  {
    domain: 'italian',
    regex: /\b(włosk|wlosk|italian|italiano)\w*/i
  }
];

const LANGUAGE_ACADEMIC_DOMAINS = new Set(['english', 'german', 'spanish', 'french', 'italian']);

export function detectAcademicSubjectDomain(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  for (const entry of ACADEMIC_DOMAIN_PATTERNS) {
    if (entry.regex.test(text)) {
      return entry.domain;
    }
  }
  return null;
}

function resolveCanonicalLanguageName(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (LANGUAGE_ALIAS_MAP[lower]) return LANGUAGE_ALIAS_MAP[lower];
  for (const [alias, canonical] of Object.entries(LANGUAGE_ALIAS_MAP)) {
    if (alias.length >= 4 && lower.includes(alias)) return canonical;
  }
  return trimmed;
}

function isEducationalMemoryDisallowedInSupport(mem: UserMemoryItem): boolean {
  if (!mem) return true;
  if (mem.category && SUPPORT_BLOCKED_CATEGORIES.has(String(mem.category).toLowerCase())) {
    return true;
  }
  if (EDUCATIONAL_MEMORY_BLOCK_HINTS.test(mem.content) && !EXPLICIT_DEVICE_OR_TECH_HINTS.test(mem.content)) {
    return true;
  }
  return false;
}

/**
 * Checks whether a text contains sensitive secrets, recovery keys, or identifying numbers
 * that must never be stored as AI memory or sent to external model providers.
 */
export function containsSensitiveMemoryData(text: string): boolean {
  if (typeof text !== 'string' || !text.trim()) return false;
  return SENSITIVE_MEMORY_PATTERNS.some((pattern) => pattern.test(text)) || detectSensitiveMemoryContent(text).sensitive;
}

function normalizeStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function uniqueStrings(lists: Array<unknown>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const s = normalizeStr(raw);
      if (s && !seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    }
  }
  return out;
}

function extractSearchTokens(...inputs: Array<string | undefined>): string[] {
  const joined = inputs
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .join(' ')
    .toLowerCase();
  const rawTokens = joined.split(/[^a-ząćęłńóśźż0-9]+/i).filter((t) => t.length >= 3);
  return Array.from(new Set(rawTokens));
}

function isGoalUrgentServer(goal: LearningGoal): boolean {
  if (!goal || goal.completed) return false;
  if (goal.priority === 'high') return true;
  if (!goal.targetDate) return false;
  const targetMs = Date.parse(goal.targetDate);
  if (!Number.isFinite(targetMs)) return false;
  const diffDays = (targetMs - Date.now()) / 86_400_000;
  return diffDays <= 7;
}

function resolveAccountPersonalizationFlag(
  profile: Record<string, any> | null | undefined,
  fallbackProfile?: Record<string, any> | null
): boolean {
  if (profile && typeof profile === 'object') {
    if (profile.isPersonalized === false) return false;
    if (profile.isPersonalized === true || profile.onboardingCompleted === true) return true;
    const name = normalizeStr(profile.preferredName).toLowerCase();
    if (name && name !== 'uczeń' && name !== 'uczen') return true;
    if (normalizeStr(profile.mainSubject) || normalizeStr(profile.schoolField)) return true;
  }
  if (!profile && fallbackProfile && typeof fallbackProfile === 'object') {
    if (fallbackProfile.isPersonalized === false) return false;
    if (fallbackProfile.isPersonalized === true || fallbackProfile.onboardingCompleted === true) return true;
  }
  return Boolean(profile);
}

function createEmptyStatistics(): UserStatistics {
  return {
    totalStudyMinutes: 0,
    todayMinutes: 0,
    thisWeekMinutes: 0,
    thisMonthMinutes: 0,
    completedQuizzesCount: 0,
    totalQuizzesTaken: 0,
    quizzesAverageScore: 0,
    flashcardsReviewedCount: 0,
    flashcardsMasteredCount: 0,
    tutorSessionsCount: 0,
    tutorTotalMinutes: 0,
    completedExercisesCount: 0,
    activeDaysCount: 0,
    dayOfWeekDistribution: {},
    hourlyDistribution: {},
    averageSessionDurationMinutes: 0
  };
}

/**
 * Central backend assembly service ("Personalization Brain") that builds an isolated,
 * task-relevant, server-verified personalization context for every authenticated user
 * directly from `CanonicalAccountStore`.
 */
export class UserPersonalizationBrain {
  private readonly accountStore: CanonicalAccountStore;

  constructor(options: { accountStore: CanonicalAccountStore }) {
    this.accountStore = options.accountStore;
  }

  /**
   * Filters and ranks long-term AI memories according to task domain and privacy rules.
   */
  public selectRelevantMemories(
    memories: UserMemoryItem[],
    ctx: { module: BrainAiModule; subject?: string; topic?: string; query?: string }
  ): UserMemoryItem[] {
    const safeMemories = (Array.isArray(memories) ? memories : []).filter(
      (m) => m && typeof m.content === 'string' && m.content.trim().length > 0 && !containsSensitiveMemoryData(m.content)
    );
    if (safeMemories.length === 0) return [];

    const tokens = extractSearchTokens(ctx.subject, ctx.topic, ctx.query);

    if (ctx.module === 'support') {
      return safeMemories
        .filter((m) => {
          if (isEducationalMemoryDisallowedInSupport(m)) return false;
          return m.category === 'communication' || TECH_SUPPORT_MEMORY_HINTS.test(m.content);
        })
        .slice(0, 3);
    }

    const targetDomain =
      detectAcademicSubjectDomain(ctx.subject) ||
      detectAcademicSubjectDomain(ctx.topic) ||
      detectAcademicSubjectDomain(ctx.query);

    const domainFilteredMemories = safeMemories.filter((mem) => {
      const lower = mem.content.toLowerCase();
      const hasTokenOverlap = tokens.some((token) => lower.includes(token));
      const memDomain = detectAcademicSubjectDomain(mem.content);

      if (ctx.module === 'language_practice' && memDomain && !LANGUAGE_ACADEMIC_DOMAINS.has(memDomain) && !hasTokenOverlap) {
        return false;
      }
      if (targetDomain && memDomain && memDomain !== targetDomain && !hasTokenOverlap) {
        return false;
      }
      return true;
    });

    if (domainFilteredMemories.length === 0) return [];

    const scored = domainFilteredMemories.map((mem, idx) => {
      const lower = mem.content.toLowerCase();
      let score = 0;
      const memDomain = detectAcademicSubjectDomain(mem.content);
      if (targetDomain && memDomain === targetDomain) {
        score += 4;
      }

      if (mem.importance === 'high') score += 3;
      else if (mem.importance === 'medium') score += 1.5;
      else score += 0.5;

      for (const token of tokens) {
        if (lower.includes(token)) score += 4;
      }

      if (ctx.module === 'help') {
        if (mem.category === 'preference' || mem.category === 'learning_style' || mem.category === 'communication') {
          score += 3;
        }
      } else if (ctx.module === 'language_practice') {
        if (LANGUAGE_MEMORY_HINTS.test(lower)) score += 5;
        if (mem.category === 'learning_style' || mem.category === 'mistake_pattern' || mem.category === 'goals') {
          score += 2;
        }
      } else if (ctx.module === 'quiz' || ctx.module === 'flashcards' || ctx.module === 'learning_plan') {
        if (mem.category === 'difficulty' || mem.category === 'mistake_pattern' || mem.category === 'goals') {
          score += 2.5;
        } else if (mem.category === 'learning_style' || mem.category === 'education') {
          score += 1.5;
        }
      } else {
        if (mem.category === 'preference' || mem.category === 'learning_style') score += 2.5;
        else if (mem.category === 'goals' || mem.category === 'difficulty' || mem.category === 'mistake_pattern') score += 2;
        else if (mem.category === 'education' || mem.category === 'knowledge') score += 1.5;
        else score += 1;
      }

      return { mem, score, idx };
    });

    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));

    const limit =
      ctx.module === 'help'
        ? 5
        : ctx.module === 'language_practice' || ctx.module === 'quiz' || ctx.module === 'flashcards' || ctx.module === 'learning_plan'
        ? 6
        : 8;

    return scored.slice(0, limit).map((s) => s.mem);
  }

  /**
   * Computes factual learning performance and conservative, multi-signal subject proficiency
   * (with explicit confidence tiers) from canonical account collections.
   */
  public deriveLearningPerformanceAndProficiency(account: CanonicalAccountRecord): {
    performance: UnifiedUserPersonalizationRecord['learningPerformance'];
    statistics: UserStatistics;
    subjectProficiency: Record<string, SubjectProficiencySnapshot>;
    languageProficiency: Record<string, LanguageProficiencySnapshot>;
  } {
    const quizzes = Array.isArray(account.quizzes) ? account.quizzes : [];
    const flashcards = Array.isArray(account.flashcards) ? account.flashcards : [];
    const categories = Array.isArray(account.flashcardCategories) ? account.flashcardCategories : [];
    const mistakes = (Array.isArray(account.mistakes) ? account.mistakes : []).filter((m) => m && !m.resolved);
    const goals = Array.isArray(account.goals) ? account.goals : [];
    const difficultyMap = account.difficulty && typeof account.difficulty === 'object' ? account.difficulty : {};

    const categoryNameById = new Map<string, string>();
    for (const cat of categories) {
      if (cat && cat.id && cat.name) {
        categoryNameById.set(String(cat.id), String(cat.name).trim());
      }
    }

    const completedQuizzes = quizzes.filter((q) => q && (q.status === 'completed' || typeof q.score === 'number'));
    const completedQuizzesCountFromList = completedQuizzes.length;
    const quizzesAvgFromList =
      completedQuizzesCountFromList > 0
        ? Math.round(
            completedQuizzes.reduce((acc, q) => acc + (typeof q.score === 'number' ? q.score : 0), 0) /
              completedQuizzesCountFromList
          )
        : 0;

    // Flatten flashcards whether stored directly or grouped in decks
    const flatCards: any[] = [];
    for (const item of flashcards) {
      if (!item || typeof item !== 'object') continue;
      if (Array.isArray(item.cards)) {
        for (const c of item.cards) {
          if (c && typeof c === 'object') {
            flatCards.push({
              ...c,
              category: c.category || item.subject || item.category || categoryNameById.get(String(c.categoryId || item.categoryId || ''))
            });
          }
        }
      } else {
        flatCards.push({
          ...item,
          category: item.category || categoryNameById.get(String(item.categoryId || ''))
        });
      }
    }

    const flashcardsTotal = flatCards.length;
    const flashcardsMastered = flatCards.filter((c) => c.status === 'mastered').length;
    const flashcardsToReview = Math.max(0, flashcardsTotal - flashcardsMastered);
    const flashcardMasteryRate = flashcardsTotal > 0 ? Math.round((flashcardsMastered / flashcardsTotal) * 100) : 0;

    const storedStats: UserStatistics = {
      ...createEmptyStatistics(),
      ...(account.statistics && typeof account.statistics === 'object' ? account.statistics : {})
    };

    const effectiveStats: UserStatistics = {
      ...storedStats,
      completedQuizzesCount: Math.max(storedStats.completedQuizzesCount || 0, completedQuizzesCountFromList),
      totalQuizzesTaken: Math.max(storedStats.totalQuizzesTaken || 0, quizzes.length),
      quizzesAverageScore:
        completedQuizzesCountFromList > 0
          ? quizzesAvgFromList
          : storedStats.quizzesAverageScore || 0,
      flashcardsMasteredCount: Math.max(storedStats.flashcardsMasteredCount || 0, flashcardsMastered),
      flashcardsReviewedCount: Math.max(
        storedStats.flashcardsReviewedCount || 0,
        flatCards.filter((c) => (c.reviewCount || 0) > 0 || c.status === 'mastered').length
      )
    };

    const strugglingTopics: BrainStrugglingTopic[] = Object.values(difficultyMap)
      .filter((r: any) => r && typeof r === 'object' && r.isStruggling)
      .map((r: any) => ({
        subject: normalizeStr(r.subject) || undefined,
        topic: normalizeStr(r.topic) || 'Zagadnienie',
        mistakeCount: Number(r.mistakeCount) || 0,
        concepts: Array.isArray(r.specificConceptsStruggled) ? r.specificConceptsStruggled : []
      }));

    // Build subject-keyed proficiency buckets from quizzes, flashcards, mistakes, difficulty & stored overrides
    const buckets = new Map<
      string,
      {
        subject: string;
        quizScores: number[];
        totalFlashcards: number;
        masteredFlashcards: number;
        unresolvedMistakes: number;
        strugglingTopics: Set<string>;
      }
    >();

    const ensureBucket = (rawSubject: string) => {
      const clean = normalizeStr(rawSubject) || 'Ogólne';
      const key = clean.toLowerCase();
      let existing = buckets.get(key);
      if (!existing) {
        existing = {
          subject: clean,
          quizScores: [],
          totalFlashcards: 0,
          masteredFlashcards: 0,
          unresolvedMistakes: 0,
          strugglingTopics: new Set<string>()
        };
        buckets.set(key, existing);
      }
      return existing;
    };

    for (const q of completedQuizzes) {
      const subj = normalizeStr(q.subject);
      if (!subj) continue;
      if (typeof q.score === 'number' && Number.isFinite(q.score)) {
        ensureBucket(subj).quizScores.push(q.score);
      }
    }

    for (const c of flatCards) {
      const subj = normalizeStr(c.category || c.subject);
      if (!subj) continue;
      const b = ensureBucket(subj);
      b.totalFlashcards += 1;
      if (c.status === 'mastered') b.masteredFlashcards += 1;
    }

    for (const m of mistakes) {
      const subj = normalizeStr(m.subject);
      if (!subj) continue;
      ensureBucket(subj).unresolvedMistakes += 1;
    }

    for (const st of strugglingTopics) {
      if (!st.subject) continue;
      ensureBucket(st.subject).strugglingTopics.add(st.topic);
    }

    const storedSubjectProficiency =
      account.subjectProficiency && typeof account.subjectProficiency === 'object' ? account.subjectProficiency : {};

    for (const [subjKey, stored] of Object.entries(storedSubjectProficiency)) {
      if (stored && typeof stored === 'object') {
        ensureBucket(normalizeStr((stored as any).subject) || subjKey);
      }
    }

    const subjectProficiency: Record<string, SubjectProficiencySnapshot> = {};
    for (const [, bucket] of buckets.entries()) {
      const quizAttempts = bucket.quizScores.length;
      const quizAverageScore =
        quizAttempts > 0
          ? Math.round(bucket.quizScores.reduce((a, b) => a + b, 0) / quizAttempts)
          : 0;
      const fcRate =
        bucket.totalFlashcards > 0 ? Math.round((bucket.masteredFlashcards / bucket.totalFlashcards) * 100) : 0;

      let confidence: SubjectProficiencySnapshot['confidence'] = 'insufficient';
      if (quizAttempts >= 3 || (quizAttempts >= 2 && bucket.totalFlashcards >= 5)) {
        confidence = 'demonstrated';
      } else if (quizAttempts >= 1 || bucket.totalFlashcards >= 3 || bucket.unresolvedMistakes >= 1) {
        confidence = 'estimated';
      }

      const compositeSignal =
        quizAttempts > 0 && bucket.totalFlashcards > 0
          ? quizAverageScore * 0.7 + fcRate * 0.3
          : quizAttempts > 0
          ? quizAverageScore
          : bucket.totalFlashcards > 0
          ? fcRate
          : 50;

      const penalty = Math.min(25, bucket.unresolvedMistakes * 7 + bucket.strugglingTopics.size * 5);
      const adjustedScore = Math.max(0, compositeSignal - penalty);

      let estimatedLevel: SubjectProficiencySnapshot['estimatedLevel'] = 'developing';
      if (confidence === 'insufficient') {
        estimatedLevel = 'developing';
      } else if (confidence === 'demonstrated' && adjustedScore >= 85 && bucket.unresolvedMistakes === 0) {
        estimatedLevel = 'advanced';
      } else if (adjustedScore >= 72) {
        estimatedLevel = 'proficient';
      } else if (adjustedScore < 52 || bucket.strugglingTopics.size > 0) {
        estimatedLevel = 'beginner';
      }

      const storedOverride =
        storedSubjectProficiency[bucket.subject] ||
        storedSubjectProficiency[bucket.subject.toLowerCase()] ||
        Object.values(storedSubjectProficiency).find(
          (v: any) => v && typeof v.subject === 'string' && v.subject.trim().toLowerCase() === bucket.subject.toLowerCase()
        );

      const useStoredEventProfile = Boolean(
        storedOverride &&
          typeof storedOverride === 'object' &&
          (typeof storedOverride.proficiencyScore === 'number' || storedOverride.confidence) &&
          ((storedOverride.quizAttempts || 0) >= quizAttempts ||
            (storedOverride.masteredFlashcards || 0) > bucket.masteredFlashcards ||
            confidence === 'insufficient')
      );

      const mergedStruggling = Array.from(
        new Set([
          ...Array.from(bucket.strugglingTopics),
          ...(Array.isArray(storedOverride?.strugglingTopics) ? storedOverride.strugglingTopics : [])
        ])
      );
      const mergedPracticeAreas = Array.from(
        new Set([
          ...mergedStruggling,
          ...(Array.isArray(storedOverride?.areasRequiringPractice) ? storedOverride.areasRequiringPractice : [])
        ])
      );

      subjectProficiency[bucket.subject] = useStoredEventProfile
        ? {
            subject: bucket.subject,
            estimatedLevel: storedOverride.estimatedLevel || estimatedLevel,
            confidence: storedOverride.confidence || confidence,
            proficiencyScore: storedOverride.proficiencyScore,
            trend: storedOverride.trend,
            consistencyScore: storedOverride.consistencyScore,
            correctAnswerRate: storedOverride.correctAnswerRate,
            quizAttempts: Math.max(quizAttempts, storedOverride.quizAttempts || 0),
            quizAverageScore: storedOverride.quizAttempts > 0 ? storedOverride.quizAverageScore : quizAverageScore,
            masteredFlashcards: Math.max(bucket.masteredFlashcards, storedOverride.masteredFlashcards || 0),
            totalFlashcards: Math.max(bucket.totalFlashcards, storedOverride.totalFlashcards || 0),
            unresolvedMistakes: Math.max(bucket.unresolvedMistakes, storedOverride.unresolvedMistakes || 0),
            strugglingTopics: mergedStruggling,
            areasRequiringPractice: mergedPracticeAreas,
            needsPractice:
              Boolean(storedOverride.needsPractice) ||
              mergedStruggling.length > 0 ||
              mergedPracticeAreas.length > 0 ||
              bucket.unresolvedMistakes >= 2
          }
        : {
            subject: bucket.subject,
            estimatedLevel:
              confidence === 'insufficient' && storedOverride?.estimatedLevel
                ? storedOverride.estimatedLevel
                : estimatedLevel,
            confidence,
            proficiencyScore: confidence === 'insufficient' ? 0 : Math.round(adjustedScore),
            trend: quizAttempts >= 4 ? 'stable' : 'insufficient',
            consistencyScore: 50,
            quizAttempts,
            quizAverageScore,
            masteredFlashcards: bucket.masteredFlashcards,
            totalFlashcards: bucket.totalFlashcards,
            unresolvedMistakes: bucket.unresolvedMistakes,
            strugglingTopics: mergedStruggling,
            areasRequiringPractice: mergedPracticeAreas,
            needsPractice:
              mergedStruggling.length > 0 ||
              bucket.unresolvedMistakes >= 2 ||
              (quizAttempts > 0 && quizAverageScore < 65)
          };
    }

    const languageProficiency: Record<string, LanguageProficiencySnapshot> =
      account.languageProficiency && typeof account.languageProficiency === 'object'
        ? { ...account.languageProficiency }
        : {};

    const recentQuizResults = completedQuizzes.slice(0, 6).map((q: any) => ({
      id: String(q.id || ''),
      subject: normalizeStr(q.subject) || 'Ogólne',
      topic: normalizeStr(q.topic) || normalizeStr(q.title) || 'Quiz',
      score: typeof q.score === 'number' ? q.score : 0,
      ...(q.completedAt || q.updatedAt ? { completedAt: q.completedAt || q.updatedAt } : {})
    }));

    const activeGoals = goals.filter((g) => g && !g.completed);
    const urgentGoals = activeGoals.filter((g) => isGoalUrgentServer(g));

    return {
      performance: {
        completedQuizzesCount: effectiveStats.completedQuizzesCount,
        quizzesAverageScore: effectiveStats.quizzesAverageScore,
        recentQuizResults,
        flashcardsTotal,
        flashcardsMastered,
        flashcardsToReview,
        flashcardMasteryRate,
        totalStudyMinutes: effectiveStats.totalStudyMinutes || 0,
        activeDaysCount: effectiveStats.activeDaysCount || 0,
        unresolvedMistakes: mistakes,
        activeGoals,
        urgentGoals,
        strugglingTopics
      },
      statistics: effectiveStats,
      subjectProficiency,
      languageProficiency
    };
  }

  /**
   * Selects conversation history strictly bounded to the active conversationId so unrelated
   * sessions are never mixed together, manages the sliding context window, and rolls older
   * turns into a persistent structured summary.
   */
  public selectRelevantConversationHistory(
    account: CanonicalAccountRecord | null,
    opts: { conversationId?: string; module: BrainAiModule; clientHistory?: unknown; currentUserMessage?: string }
  ): ManagedConversationWindow {
    const clientTurns = ConversationMemoryManager.normalizeConversationTurns(
      opts.clientHistory,
      opts.currentUserMessage
    );
    const cleanConvId = normalizeStr(opts.conversationId);

    if (!account || !cleanConvId) {
      return ConversationMemoryManager.buildManagedConversationWindow({
        conversationId: cleanConvId || undefined,
        module: opts.module,
        canonicalTurns: [],
        clientTurns,
        currentUserMessage: opts.currentUserMessage
      });
    }

    let canonicalRawMsgs: any[] = [];
    let conversationMeta: ConversationMetaInput = {};
    const convs = Array.isArray(account.conversations) ? account.conversations : [];
    const matchedConv = convs.find((c: any) => c && String(c.id || '').trim() === cleanConvId);

    if (matchedConv && Array.isArray(matchedConv.messages)) {
      canonicalRawMsgs = matchedConv.messages;
      conversationMeta = {
        title: typeof matchedConv.title === 'string' ? matchedConv.title : undefined,
        detectedSubject:
          typeof matchedConv.detectedSubject === 'string' ? matchedConv.detectedSubject : undefined,
        detectedTopic:
          typeof matchedConv.detectedTopic === 'string' ? matchedConv.detectedTopic : undefined,
        existingSummary:
          (matchedConv.metadata?.rollingSummary as ConversationRollingSummary | undefined) || null
      };
    } else if (
      (opts.module === 'tutor' || opts.module === 'language_practice') &&
      account.tutorSession &&
      String(account.tutorSession.sessionId || '').trim() === cleanConvId &&
      Array.isArray(account.tutorSession.messages)
    ) {
      canonicalRawMsgs = account.tutorSession.messages;
      conversationMeta = {
        detectedSubject:
          typeof account.tutorSession.detectedSubject === 'string'
            ? account.tutorSession.detectedSubject
            : undefined,
        detectedTopic:
          typeof account.tutorSession.detectedTopic === 'string'
            ? account.tutorSession.detectedTopic
            : undefined,
        existingSummary:
          (account.tutorSession.metadata?.rollingSummary as ConversationRollingSummary | undefined) || null
      };
    } else if (Array.isArray(account.history)) {
      const matchedHist = account.history.find(
        (h: any) => h && (String(h.id || '').trim() === cleanConvId || String(h.sessionId || '').trim() === cleanConvId)
      );
      if (matchedHist) {
        const rawHistMsgs = Array.isArray(matchedHist.messages)
          ? matchedHist.messages
          : Array.isArray(matchedHist.transcript)
          ? matchedHist.transcript
          : [];
        if (rawHistMsgs.length > 0) {
          canonicalRawMsgs = rawHistMsgs;
          conversationMeta = {
            title: typeof matchedHist.title === 'string' ? matchedHist.title : undefined,
            detectedSubject:
              typeof matchedHist.detectedSubject === 'string'
                ? matchedHist.detectedSubject
                : typeof matchedHist.subject === 'string'
                ? matchedHist.subject
                : undefined,
            detectedTopic:
              typeof matchedHist.detectedTopic === 'string'
                ? matchedHist.detectedTopic
                : typeof matchedHist.topic === 'string'
                ? matchedHist.topic
                : undefined,
            existingSummary:
              (matchedHist.metadata?.rollingSummary as ConversationRollingSummary | undefined) || null
          };
        }
      }
    }

    const canonicalTurns = ConversationMemoryManager.normalizeConversationTurns(
      canonicalRawMsgs,
      opts.currentUserMessage
    );

    return ConversationMemoryManager.buildManagedConversationWindow({
      conversationId: cleanConvId,
      module: opts.module,
      canonicalTurns,
      clientTurns,
      currentUserMessage: opts.currentUserMessage,
      conversationMeta
    });
  }

  /**
   * Assembles the authoritative, task-relevant personalization context for an AI request.
   * Server-verified `authenticatedUserId` is the sole authority for loading persisted user data.
   */
  public assembleContextForRequest(req: BrainContextRequest): AssembledAiContext {
    const clientFallback = req.clientFallback || {};

    if (req.isTransient) {
      return this.buildNonPersonalizedContext(req, 'non_personalized');
    }

    const canonicalUserId = req.authenticatedUserId
      ? this.accountStore.resolveCanonicalUserId(req.authenticatedUserId)
      : null;

    if (!canonicalUserId) {
      return this.buildGuestOrUnauthenticatedContext(req, clientFallback);
    }

    const account = this.accountStore.loadAccountData(canonicalUserId);
    const unifiedMemory = this.accountStore.loadUnifiedMemories(canonicalUserId);

    const serverProfile = account.profile && typeof account.profile === 'object' ? account.profile : {};
    const isPersonalized = resolveAccountPersonalizationFlag(serverProfile, clientFallback.userProfile);

    if (!isPersonalized) {
      return this.buildNonPersonalizedContext(req, 'non_personalized', canonicalUserId, account.revision);
    }

    const accountPrefs =
      account.learningPreferences && typeof account.learningPreferences === 'object'
        ? account.learningPreferences
        : {};
    const clientPrefs =
      clientFallback.personalizationPreferences && typeof clientFallback.personalizationPreferences === 'object'
        ? clientFallback.personalizationPreferences
        : {};

    // Canonical server profile wins for identity/saved account fields; client provides only missing optional hints
    const sanitizedClientProfile =
      clientFallback.userProfile && typeof clientFallback.userProfile === 'object'
        ? { ...clientFallback.userProfile }
        : {};
    delete sanitizedClientProfile.id;
    delete sanitizedClientProfile.uniqueStudentId;

    const mergedProfile: Partial<UserProfile> = {
      ...sanitizedClientProfile,
      ...serverProfile,
      id: canonicalUserId,
      uniqueStudentId: account.uniqueStudentId || serverProfile.uniqueStudentId || canonicalUserId
    };

    const mergedPersonalizationPrefs: Partial<PersonalizationPreferences> = {
      ...clientPrefs,
      ...accountPrefs,
      responseLength:
        accountPrefs.responseLength ??
        serverProfile.responseLength ??
        clientPrefs.responseLength ??
        'auto',
      detailLevel:
        accountPrefs.detailLevel ??
        serverProfile.detailLevel ??
        clientPrefs.detailLevel ??
        'auto',
      exampleQuantity:
        accountPrefs.examplesCount ??
        accountPrefs.exampleQuantity ??
        serverProfile.examplesCount ??
        clientPrefs.exampleQuantity ??
        'auto',
      learningPace:
        accountPrefs.learningPace ??
        serverProfile.learningPace ??
        clientPrefs.learningPace ??
        'auto',
      explanationMethod:
        accountPrefs.explanationMethod ??
        serverProfile.explanationPreference ??
        clientPrefs.explanationMethod ??
        'auto'
    };

    const mergedTutorSettings: Partial<TutorSettings> = {
      ...(clientFallback.tutorSettings && typeof clientFallback.tutorSettings === 'object'
        ? clientFallback.tutorSettings
        : {}),
      ...((account as any).settings?.tutorSettings && typeof (account as any).settings.tutorSettings === 'object'
        ? (account as any).settings.tutorSettings
        : {}),
      ...(account.profile?.tutorSettings && typeof account.profile.tutorSettings === 'object'
        ? account.profile.tutorSettings
        : {})
    };

    const { performance, statistics, subjectProficiency, languageProficiency } =
      this.deriveLearningPerformanceAndProficiency(account);

    const allSubjects = uniqueStrings([
      mergedProfile.programSubjects,
      mergedProfile.interestedSubjects,
      mergedProfile.mainSubject ? [mergedProfile.mainSubject] : [],
      mergedProfile.additionalSubjects,
      mergedProfile.customSubjects,
      mergedProfile.subjects,
      account.customSubjects
    ]);

    const favouriteSubjects = uniqueStrings([
      mergedProfile.interestedSubjects,
      mergedProfile.leadingSubjects
    ]);

    const learningGoalsText = uniqueStrings([
      mergedProfile.goals,
      mergedProfile.customGoals,
      performance.activeGoals.map((g) => g.title)
    ]);

    const memItems = unifiedMemory.enabled ? unifiedMemory.memories : [];
    const relevantMemories =
      unifiedMemory.enabled
        ? this.selectRelevantMemories(memItems, {
            module: req.module,
            subject: req.subject,
            topic: req.topic,
            query: req.query
          })
        : [];

    const taskTokens = extractSearchTokens(req.subject, req.topic, req.query);
    const relevantMistakes =
      req.module === 'support'
        ? []
        : this.filterRelevantMistakes(performance.unresolvedMistakes, req.subject, taskTokens);

    const relevantStrugglingTopics =
      req.module === 'support'
        ? []
        : this.filterRelevantStrugglingTopics(performance.strugglingTopics, req.subject, taskTokens);

    const relevantSubjectProficiency =
      req.module === 'support'
        ? []
        : this.selectRelevantSubjectProficiency(subjectProficiency, req.subject, mergedProfile.mainSubject);

    const convWindow = this.selectRelevantConversationHistory(account, {
      conversationId: req.conversationId,
      module: req.module,
      clientHistory: clientFallback.history,
      currentUserMessage: req.query
    });

    const addressForm: 'male' | 'female' =
      mergedProfile.addressForm || (mergedProfile.gender === 'female' ? 'female' : 'male');

    const record: UnifiedUserPersonalizationRecord = {
      profile: mergedProfile,
      educationAndLearningPreferences: {
        educationLevel: mergedProfile.educationLevel || 'auto',
        schoolGrade: normalizeStr(mergedProfile.schoolGrade),
        schoolField: normalizeStr(mergedProfile.schoolField),
        subjects: allSubjects,
        favouriteSubjects,
        learningGoals: learningGoalsText,
        currentLearningPriority: normalizeStr(mergedProfile.currentLearningPriority),
        explanationMethod: String(mergedPersonalizationPrefs.explanationMethod || 'auto'),
        responseLengthMode: String(
          accountPrefs.responseLengthMode || mergedProfile.responseLengthMode || 'automatic'
        ),
        responseLengthValue: String(
          accountPrefs.responseLengthValue || mergedProfile.responseLengthValue || 'balanced'
        ),
        responseLength: String(mergedPersonalizationPrefs.responseLength || 'auto'),
        detailLevel: String(mergedPersonalizationPrefs.detailLevel || 'auto'),
        examplesCount: String(mergedPersonalizationPrefs.exampleQuantity || 'auto'),
        learningPace: String(mergedPersonalizationPrefs.learningPace || 'auto'),
        difficultyLevel: String(mergedPersonalizationPrefs.difficultyLevel || 'auto'),
        studySchedule:
          accountPrefs.notifications && typeof accountPrefs.notifications === 'object'
            ? {
                preferredHoursStart: accountPrefs.notifications.preferredHoursStart,
                preferredHoursEnd: accountPrefs.notifications.preferredHoursEnd,
                studyDaysPerWeek: accountPrefs.notifications.studyDaysPerWeek
              }
            : null
      },
      learningPerformance: performance,
      subjectProficiency,
      languageProficiency,
      communicationPreferences: {
        preferredName: normalizeStr(mergedProfile.preferredName),
        addressForm,
        language: normalizeStr(mergedProfile.language) || 'pl',
        responseLength: String(mergedPersonalizationPrefs.responseLength || 'auto'),
        detailLevel: String(mergedPersonalizationPrefs.detailLevel || 'auto'),
        explanationMethod: String(mergedPersonalizationPrefs.explanationMethod || 'auto'),
        tutorSettings: mergedTutorSettings
      },
      longTermMemories: {
        enabled: unifiedMemory.enabled,
        items: memItems
      },
      conversationHistory: {
        conversationId: req.conversationId,
        messages: convWindow.recentMessages,
        totalAvailable: convWindow.totalMessages,
        source: convWindow.source,
        recentWindowCount: convWindow.recentMessages.length,
        summarizedOlderCount: convWindow.summarizedOlderCount,
        hasRollingSummary: Boolean(convWindow.rollingSummary?.summaryText),
        restoredAcrossSession: convWindow.restoredAcrossSession,
        ...(convWindow.shortTermState.activeTopic ? { activeTopic: convWindow.shortTermState.activeTopic } : {})
      },
      currentSessionContext: {
        module: req.module,
        subject: req.subject,
        topic: req.topic,
        query: req.query,
        conversationId: req.conversationId,
        agentMode: req.agentMode,
        recentConfusion: clientFallback.recentConfusion,
        masteryDetected: clientFallback.masteryDetected,
        mistakeContext: clientFallback.mistakeContext,
        activeQuizContext: clientFallback.activeQuizContext,
        activeFlashcardContext: clientFallback.activeFlashcardContext
      }
    };

    const engineMode =
      req.module === 'tutor' || req.module === 'language_practice'
        ? 'tutor'
        : req.module === 'support'
        ? 'support'
        : req.module === 'help'
        ? 'help'
        : req.module === 'learning_plan'
        ? 'learning'
        : 'chat';

    const engineOptions: PersonalizationContextOptions = {
      userId: canonicalUserId,
      includeStudentIdInPrompt: false,
      profile: mergedProfile,
      memories: relevantMemories,
      mistakes: relevantMistakes,
      goals: performance.activeGoals,
      progress: (account.progress as Partial<UserProgress>) || clientFallback.progress,
      statistics,
      strugglingTopics: relevantStrugglingTopics,
      subjectProficiency: relevantSubjectProficiency,
      flashcardSummary: {
        total: performance.flashcardsTotal,
        mastered: performance.flashcardsMastered,
        toReview: performance.flashcardsToReview,
        masteryRate: performance.flashcardMasteryRate
      },
      tutorSettings: mergedTutorSettings,
      personalizationPreferences: mergedPersonalizationPrefs,
      overrideStyle: clientFallback.style,
      overrideLevel: clientFallback.educationLevel,
      mode: engineMode,
      currentTopicOrQuery: [req.subject, req.topic, req.query].filter(Boolean).join(' ').trim() || undefined,
      recentConfusion: clientFallback.recentConfusion,
      masteryDetected: clientFallback.masteryDetected,
      activeQuizContext: clientFallback.activeQuizContext,
      activeFlashcardContext: clientFallback.activeFlashcardContext
    };

    return {
      source: 'canonical_account',
      authenticatedUserId: canonicalUserId,
      accountRevision: account.revision,
      isPersonalized: true,
      module: req.module,
      record,
      relevantMemories,
      relevantMistakes,
      relevantStrugglingTopics,
      relevantSubjectProficiency,
      relevantConversationMessages: convWindow.recentMessages,
      conversationWindow: convWindow,
      engineOptions
    };
  }

  private matchSubjectProficiency(
    ctx: AssembledAiContext,
    subject?: string,
    topic?: string
  ): SubjectProficiencySnapshot | undefined {
    const candidates = [
      ...ctx.relevantSubjectProficiency,
      ...Object.values(ctx.record.subjectProficiency)
    ];
    if (candidates.length === 0) return undefined;

    const targetLower = normalizeStr(subject).toLowerCase();
    const topicLower = normalizeStr(topic).toLowerCase();
    if (targetLower) {
      const exact = candidates.find((s) => s.subject.trim().toLowerCase() === targetLower);
      if (exact) return exact;
      const partial = candidates.find(
        (s) =>
          s.subject.trim().toLowerCase().includes(targetLower) ||
          targetLower.includes(s.subject.trim().toLowerCase())
      );
      if (partial) return partial;
    }
    if (topicLower) {
      const byTopic = candidates.find(
        (s) =>
          s.strugglingTopics.some((t) => t.toLowerCase().includes(topicLower) || topicLower.includes(t.toLowerCase())) ||
          (s.areasRequiringPractice || []).some((a) => a.toLowerCase().includes(topicLower) || topicLower.includes(a.toLowerCase()))
      );
      if (byTopic) return byTopic;
    }
    return ctx.relevantSubjectProficiency[0];
  }

  private formatEducationAndDifficultyHeader(ctx: AssembledAiContext, desiredDifficulty?: string): string[] {
    const edu = ctx.record.educationAndLearningPreferences;
    const lines: string[] = [];
    const levelDesc = [
      edu.educationLevel && edu.educationLevel !== 'auto' ? `poziom=${edu.educationLevel}` : '',
      edu.schoolGrade ? `klasa/rok=${edu.schoolGrade}` : '',
      edu.schoolField ? `kierunek/profil=${edu.schoolField}` : ''
    ]
      .filter(Boolean)
      .join(', ');
    if (levelDesc) {
      lines.push(`- Profil edukacyjny ucznia: ${levelDesc}.`);
    }
    if (edu.currentLearningPriority) {
      lines.push(`- Bieżący priorytet nauki: ${edu.currentLearningPriority}.`);
    }
    const effectiveDifficulty = normalizeStr(desiredDifficulty) || edu.difficultyLevel;
    if (effectiveDifficulty && effectiveDifficulty !== 'auto') {
      lines.push(`- Docelowy poziom trudności: ${effectiveDifficulty} (preferencja konta: ${edu.difficultyLevel || 'auto'}).`);
    }
    if (edu.explanationMethod && edu.explanationMethod !== 'auto') {
      lines.push(`- Preferowany styl wyjaśnień: ${edu.explanationMethod}.`);
    }
    return lines;
  }

  /**
   * Builds a compact, domain-relevant personalization block for AI Quiz generation & explanations.
   */
  public buildQuizPersonalizationBlock(
    ctx: AssembledAiContext,
    opts: { subject?: string; topic?: string; desiredDifficulty?: string } = {}
  ): string {
    if (!ctx.isPersonalized) return '';
    const lines = this.formatEducationAndDifficultyHeader(ctx, opts.desiredDifficulty);
    const subjSnap = this.matchSubjectProficiency(ctx, opts.subject, opts.topic);

    if (subjSnap) {
      const confNote =
        subjSnap.confidence === 'insufficient'
          ? 'pewność: wstępna/niska — dostosuj ostrożnie bez gwałtownego zawyżania poziomu'
          : `pewność: ${subjSnap.confidence}`;
      const scorePart = typeof subjSnap.proficiencyScore === 'number' ? `, wynik=${subjSnap.proficiencyScore}/100` : '';
      const trendPart = subjSnap.trend && subjSnap.trend !== 'insufficient' ? `, trend=${subjSnap.trend}` : '';
      lines.push(
        `- Szacowana biegłość w przedmiocie "${subjSnap.subject}": poziom=${subjSnap.estimatedLevel} (${confNote}${scorePart}${trendPart}, próby quizowe=${subjSnap.quizAttempts}, średnia=${subjSnap.quizAverageScore}%).`
      );
      const practice = uniqueStrings([subjSnap.areasRequiringPractice, subjSnap.strugglingTopics]).slice(0, 4);
      if (practice.length > 0) {
        lines.push(`- Obszary wymagające dodatkowej praktyki: ${practice.join('; ')}.`);
      }
    }

    if (ctx.relevantMistakes.length > 0) {
      const mistakesText = ctx.relevantMistakes
        .slice(0, 4)
        .map((m) => `${m.topic || m.subject || 'zagadnienie'}: ${m.mistakeDescription}`)
        .join(' | ');
      lines.push(`- Niedawne błędy ucznia do zaadresowania w pytaniach/wyjaśnieniach: ${mistakesText}.`);
    }

    if (ctx.relevantStrugglingTopics.length > 0) {
      const stText = ctx.relevantStrugglingTopics
        .slice(0, 4)
        .map((s) => `${s.topic} (błędy: ${s.mistakeCount})`)
        .join(', ');
      lines.push(`- Zagadnienia sprawiające trudność: ${stText}.`);
    }

    const subjLower = normalizeStr(opts.subject).toLowerCase();
    const matchingGoals = ctx.record.learningPerformance.activeGoals.filter(
      (g) => !subjLower || (g.subject || '').toLowerCase().includes(subjLower) || subjLower.includes((g.subject || '').toLowerCase())
    );
    const selectedGoals = (matchingGoals.length > 0 ? matchingGoals : ctx.record.learningPerformance.activeGoals).slice(0, 3);
    if (selectedGoals.length > 0) {
      lines.push(`- Aktywne cele nauki: ${selectedGoals.map((g) => g.title).join('; ')}.`);
    }

    if (ctx.relevantMemories.length > 0) {
      lines.push(
        `- Istotne fakty z pamięci AI: ${ctx.relevantMemories
          .slice(0, 4)
          .map((m) => m.content)
          .join(' | ')}.`
      );
    }

    return lines.length > 0 ? `KONTEKST PERSONALIZACJI UCZNIA (QUIZ):\n${lines.join('\n')}` : '';
  }

  /**
   * Builds a tailored personalization block for AI Flashcard generation.
   */
  public buildFlashcardPersonalizationBlock(
    ctx: AssembledAiContext,
    opts: { subject?: string; topic?: string; desiredDifficulty?: string } = {}
  ): string {
    if (!ctx.isPersonalized) return '';
    const lines = this.formatEducationAndDifficultyHeader(ctx, opts.desiredDifficulty);
    const subjSnap = this.matchSubjectProficiency(ctx, opts.subject, opts.topic);
    const perf = ctx.record.learningPerformance;

    if (subjSnap) {
      lines.push(
        `- Biegłość w przedmiocie "${subjSnap.subject}": ${subjSnap.estimatedLevel} (pewność=${subjSnap.confidence}, opanowane fiszki w tym przedmiocie=${subjSnap.masteredFlashcards}/${subjSnap.totalFlashcards}).`
      );
      const practice = uniqueStrings([subjSnap.areasRequiringPractice, subjSnap.strugglingTopics]).slice(0, 4);
      if (practice.length > 0) {
        lines.push(`- Słabsze / zapomniane obszary wymagające powtórki: ${practice.join('; ')}.`);
      }
    } else if (perf.flashcardsTotal > 0) {
      lines.push(
        `- Ogólny postęp fiszek: opanowane=${perf.flashcardsMastered}/${perf.flashcardsTotal}, do powtórki=${perf.flashcardsToReview}.`
      );
    }

    if (ctx.relevantMistakes.length > 0) {
      lines.push(
        `- Powtarzające się błędy do utrwalenia na fiszkach: ${ctx.relevantMistakes
          .slice(0, 4)
          .map((m) => `${m.topic || m.subject || 'pojęcie'} (${m.mistakeDescription})`)
          .join(' | ')}.`
      );
    }

    const activeGoals = perf.activeGoals.slice(0, 3);
    if (activeGoals.length > 0) {
      lines.push(`- Cele edukacyjne ucznia: ${activeGoals.map((g) => g.title).join('; ')}.`);
    }

    if (ctx.relevantMemories.length > 0) {
      lines.push(
        `- Istotne preferencje z pamięci AI: ${ctx.relevantMemories
          .slice(0, 4)
          .map((m) => m.content)
          .join(' | ')}.`
      );
    }

    return lines.length > 0 ? `KONTEKST PERSONALIZACJI UCZNIA (FISZKI):\n${lines.join('\n')}` : '';
  }

  /**
   * Assembles normalized Maya Language Practice Tutor context (target language, CEFR level,
   * vocabulary/mistakes, goals, correction style, and diagnostic assessment vs continuation directive).
   */
  public buildLanguagePracticeContext(
    ctx: AssembledAiContext,
    opts?: { targetLanguage?: string }
  ): LanguagePracticeContextPayload {
    const requestedLang = resolveCanonicalLanguageName(opts?.targetLanguage);
    const subjectLang = resolveCanonicalLanguageName(ctx.record.currentSessionContext.subject);
    const isKnownLanguageSubject = Boolean(
      subjectLang && Object.values(LANGUAGE_ALIAS_MAP).includes(subjectLang)
    );

    if (!ctx.isPersonalized) {
      return {
        isPersonalized: false,
        targetLanguage: requestedLang || (isKnownLanguageSubject ? subjectLang : null),
        knownCefrLevel: 'unknown',
        confidence: 'insufficient',
        requiresAssessment: true,
        languageGoals: [],
        previousSessionsCompleted: 0,
        vocabularyIntroduced: [],
        recurringMistakes: [],
        pronunciationGoals: [],
        preferredCorrectionStyle: 'automatic',
        verifiedKnownFacts: [],
        assessmentDirective:
          'Poziom CEFR użytkownika nie jest znany w trybie neutralnym — rozpocznij od krótkiej, naturalnej oceny diagnostycznej w rozmowie, zanim ustalisz stałą trudność.',
        relevantMemories: []
      };
    }

    const langMap = ctx.record.languageProficiency || {};
    const entries = Object.entries(langMap);

    let resolvedLang = requestedLang || (isKnownLanguageSubject ? subjectLang : null);
    let matchedSnap: LanguageProficiencySnapshot | undefined;

    if (resolvedLang) {
      const targetLower = resolvedLang.toLowerCase();
      for (const [k, snap] of entries) {
        const snapCanon = resolveCanonicalLanguageName(snap?.language || k);
        if (
          k.toLowerCase() === targetLower ||
          (snap?.language || '').toLowerCase() === targetLower ||
          (snapCanon || '').toLowerCase() === targetLower
        ) {
          matchedSnap = snap;
          resolvedLang = snapCanon || snap.language || resolvedLang;
          break;
        }
      }
    } else if (entries.length > 0) {
      const sorted = [...entries].sort(
        (a, b) => (b[1]?.sessionsCompleted || 0) - (a[1]?.sessionsCompleted || 0)
      );
      matchedSnap = sorted[0]?.[1];
      resolvedLang = resolveCanonicalLanguageName(matchedSnap?.language || sorted[0]?.[0]) || sorted[0]?.[0] || null;
    }

    // Never confuse UI language ('pl') with a foreign target language unless explicitly selected
    if (!resolvedLang && Array.isArray(ctx.record.educationAndLearningPreferences.subjects)) {
      for (const subj of ctx.record.educationAndLearningPreferences.subjects) {
        const cand = resolveCanonicalLanguageName(subj);
        if (cand && Object.values(LANGUAGE_ALIAS_MAP).includes(cand)) {
          resolvedLang = cand;
          break;
        }
      }
    }

    const knownCefrLevel: LanguagePracticeContextPayload['knownCefrLevel'] =
      matchedSnap?.cefrLevel && ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(matchedSnap.cefrLevel)
        ? matchedSnap.cefrLevel
        : 'unknown';
    const confidence: LanguagePracticeContextPayload['confidence'] = matchedSnap?.confidence || 'insufficient';
    const requiresAssessment = knownCefrLevel === 'unknown' || confidence === 'insufficient';

    const tutorSettings = (ctx.record.communicationPreferences.tutorSettings || {}) as Record<string, any>;
    const preferredCorrectionStyle =
      normalizeStr(matchedSnap?.correctionStyle) ||
      normalizeStr(tutorSettings.errorCorrectionMethod) ||
      normalizeStr(tutorSettings.errorCorrectionStyle) ||
      'automatic';

    const languageMemories = ctx.relevantMemories.filter(
      (m) =>
        LANGUAGE_MEMORY_HINTS.test(m.content) ||
        (resolvedLang ? m.content.toLowerCase().includes(resolvedLang.toLowerCase()) : false)
    );

    const languageGoals = uniqueStrings([
      ctx.record.learningPerformance.activeGoals
        .filter((g) => {
          const text = `${g.subject || ''} ${g.title} ${g.description || ''}`;
          return LANGUAGE_MEMORY_HINTS.test(text) || (resolvedLang ? text.toLowerCase().includes(resolvedLang.toLowerCase()) : false);
        })
        .map((g) => g.title),
      ctx.record.educationAndLearningPreferences.learningGoals.filter((g) => LANGUAGE_MEMORY_HINTS.test(g)),
      languageMemories.filter((m) => m.category === 'goals').map((m) => m.content)
    ]).slice(0, 5);

    const pronunciationGoals = uniqueStrings([
      typeof tutorSettings.pronunciationGoal === 'string' ? [tutorSettings.pronunciationGoal] : [],
      languageMemories.filter((m) => PRONUNCIATION_MEMORY_HINTS.test(m.content)).map((m) => m.content),
      languageGoals.filter((g) => PRONUNCIATION_MEMORY_HINTS.test(g))
    ]).slice(0, 4);

    const vocabularyIntroduced = uniqueStrings([matchedSnap?.vocabularyIntroduced]).slice(0, 15);
    const recurringMistakes = uniqueStrings([
      matchedSnap?.recurringMistakes,
      ctx.relevantMistakes
        .filter((m) => {
          const text = `${m.subject || ''} ${m.topic || ''} ${m.mistakeDescription || ''}`;
          return LANGUAGE_MEMORY_HINTS.test(text) || (resolvedLang ? text.toLowerCase().includes(resolvedLang.toLowerCase()) : false);
        })
        .map((m) => `${m.topic || 'błąd'}: ${m.mistakeDescription}`)
    ]).slice(0, 8);

    const verifiedKnownFacts: string[] = [];
    if (ctx.record.communicationPreferences.preferredName) {
      verifiedKnownFacts.push(`Imię ucznia: ${ctx.record.communicationPreferences.preferredName}`);
    }
    if (resolvedLang) {
      verifiedKnownFacts.push(`Język docelowy: ${resolvedLang}`);
    }
    if (knownCefrLevel !== 'unknown') {
      verifiedKnownFacts.push(`Znany poziom CEFR: ${knownCefrLevel} (pewność: ${confidence})`);
    }
    if (preferredCorrectionStyle && preferredCorrectionStyle !== 'automatic') {
      verifiedKnownFacts.push(`Preferowany styl poprawiania błędów: ${preferredCorrectionStyle}`);
    }
    if (matchedSnap && matchedSnap.sessionsCompleted > 0) {
      verifiedKnownFacts.push(`Ukończone wcześniej sesje językowe: ${matchedSnap.sessionsCompleted}`);
    }

    const assessmentDirective = requiresAssessment
      ? `Poziom CEFR dla ${resolvedLang || 'wybranego języka'} nie jest jeszcze w pełni zweryfikowany (${knownCefrLevel}, pewność: ${confidence}). Przeprowadź naturalną, krótką ocenę diagnostyczną (2–3 wymiany zdań o rosnącej trudności), aby oszacować rzeczywisty poziom CEFR zanim utrwalisz trudność. NIE pytaj ponownie o informacje już potwierdzone powyżej.`
      : `Znany poziom CEFR ucznia to ${knownCefrLevel} (pewność: ${confidence}). Rozpocznij konwersację i ćwiczenia bezpośrednio na poziomie ${knownCefrLevel}, NIE pytaj ponownie o poziom ani o już zweryfikowane dane ucznia, a w trakcie rozmowy dynamicznie dostosowuj poziom do bieżących odpowiedzi.`;

    return {
      isPersonalized: true,
      targetLanguage: resolvedLang,
      knownCefrLevel,
      confidence,
      requiresAssessment,
      languageGoals,
      previousSessionsCompleted: matchedSnap?.sessionsCompleted || 0,
      vocabularyIntroduced,
      recurringMistakes,
      pronunciationGoals,
      preferredCorrectionStyle,
      verifiedKnownFacts,
      assessmentDirective,
      relevantMemories: languageMemories.slice(0, 4).map((m) => m.content)
    };
  }

  /**
   * Renders a structured prompt directive block for Maya Language Practice Tutor.
   */
  public buildLanguagePracticePromptBlock(lp: LanguagePracticeContextPayload): string {
    const lines: string[] = [
      'KONTEKST MAYA LANGUAGE PRACTICE TUTOR:',
      `- Tryb oceny/poziomu: ${lp.assessmentDirective}`
    ];
    if (lp.targetLanguage) lines.push(`- Wybrany język docelowy: ${lp.targetLanguage}`);
    lines.push(`- Znany poziom CEFR: ${lp.knownCefrLevel} (pewność: ${lp.confidence})`);
    lines.push(`- Styl korygowania błędów: ${lp.preferredCorrectionStyle}`);
    if (lp.previousSessionsCompleted > 0) {
      lines.push(`- Liczba wcześniejszych sesji językowych: ${lp.previousSessionsCompleted}`);
    }
    if (lp.languageGoals.length > 0) {
      lines.push(`- Cele nauki języka: ${lp.languageGoals.join('; ')}`);
    }
    if (lp.vocabularyIntroduced.length > 0) {
      lines.push(`- Słownictwo już wprowadzone (utrwalaj i rozwijaj zamiast zaczynać od zera): ${lp.vocabularyIntroduced.join(', ')}`);
    }
    if (lp.recurringMistakes.length > 0) {
      lines.push(`- Powtarzające się błędy językowe ucznia: ${lp.recurringMistakes.join('; ')}`);
    }
    if (lp.pronunciationGoals.length > 0) {
      lines.push(`- Cele wymowy: ${lp.pronunciationGoals.join('; ')}`);
    }
    if (lp.verifiedKnownFacts.length > 0) {
      lines.push(`- FAKTY JUŻ ZNANE I ZWERYFIKOWANE (ZAKAZ ponownego wypytywania o te dane): ${lp.verifiedKnownFacts.join(' | ')}`);
    }
    if (lp.relevantMemories.length > 0) {
      lines.push(`- Istotna pamięć językowa: ${lp.relevantMemories.join(' | ')}`);
    }
    return lines.join('\n');
  }

  /**
   * Builds a strictly privacy-isolated Tech Support personalization block:
   * ONLY communication preferences, non-educational technical memories, and prior support history.
   */
  public buildSupportPersonalizationBlock(
    ctx: AssembledAiContext,
    priorIssues: SupportPriorIssueSummary[] = []
  ): string {
    const lines: string[] = [];

    if (ctx.isPersonalized) {
      const comm = ctx.record.communicationPreferences;
      const addressHint =
        comm.addressForm === 'female'
          ? 'żeńska forma zwrotu do użytkownika'
          : 'męska/neutralna forma zwrotu do użytkownika';
      lines.push(
        `- Preferencje komunikacji: język=${comm.language || 'pl'}, styl=${comm.explanationMethod || 'auto'}, długość=${comm.responseLength || 'auto'}, szczegółowość=${comm.detailLevel || 'auto'} (${addressHint}).`
      );

      const safeTechMemories = ctx.relevantMemories
        .filter((m) => !isEducationalMemoryDisallowedInSupport(m))
        .slice(0, 3);
      if (safeTechMemories.length > 0) {
        lines.push(
          `- Kontekst techniczny / komunikacyjny z pamięci użytkownika: ${safeTechMemories
            .map((m) => m.content)
            .join(' | ')}.`
        );
      }
    }

    if (Array.isArray(priorIssues) && priorIssues.length > 0) {
      const formattedIssues = priorIssues.slice(0, 4).map((issue) => {
        const meta = [
          issue.deviceOrOs ? `środowisko: ${issue.deviceOrOs}` : '',
          issue.status ? `status: ${issue.status}` : '',
          issue.saved ? 'zapisano w historii' : ''
        ]
          .filter(Boolean)
          .join(', ');
        const note = issue.failedStepNote
          ? ` — nieudany krok/uwaga: ${issue.failedStepNote}`
          : issue.summary
          ? ` — ${issue.summary}`
          : '';
        return `  * "${issue.title}"${meta ? ` (${meta})` : ''}${note}`;
      });
      lines.push(`- Wcześniej zgłoszone usterki i historia diagnostyki użytkownika:\n${formattedIssues.join('\n')}`);
    }

    return lines.length > 0
      ? `KONTEKST KOMUNIKACJI I HISTORII WSPARCIA TECHNICZNEGO:\n${lines.join('\n')}`
      : '';
  }

  /**
   * Builds personalization block for the Help Assistant (communication prefs, relevant profile & memories,
   * plus subject/mistake context strictly for educational Help queries).
   */
  public buildHelpPersonalizationBlock(
    ctx: AssembledAiContext,
    opts: { isEducationalQuery?: boolean } = {}
  ): string {
    if (!ctx.isPersonalized) return '';
    const lines = this.formatEducationAndDifficultyHeader(ctx);
    const comm = ctx.record.communicationPreferences;
    lines.push(
      `- Preferencje komunikacji: styl wyjaśnień=${comm.explanationMethod || 'auto'}, długość=${comm.responseLength || 'auto'}, szczegółowość=${comm.detailLevel || 'auto'}.`
    );

    if (opts.isEducationalQuery) {
      const subjSnap = this.matchSubjectProficiency(
        ctx,
        ctx.record.currentSessionContext.subject,
        ctx.record.currentSessionContext.query
      );
      if (subjSnap) {
        lines.push(
          `- Powiązana biegłość w przedmiocie "${subjSnap.subject}": ${subjSnap.estimatedLevel} (pewność=${subjSnap.confidence}).`
        );
      }
      if (ctx.relevantMistakes.length > 0) {
        lines.push(
          `- Powiązane błędy z nauki: ${ctx.relevantMistakes
            .slice(0, 3)
            .map((m) => m.mistakeDescription)
            .join(' | ')}.`
        );
      }
    }

    if (ctx.relevantMemories.length > 0) {
      lines.push(
        `- Istotne preferencje i kontekst z pamięci AI: ${ctx.relevantMemories
          .slice(0, 5)
          .map((m) => m.content)
          .join(' | ')}.`
      );
    }

    return `KONTEKST PERSONALIZACJI POMOCY KROK PO KROKU:\n${lines.join('\n')}`;
  }

  /**
   * Builds personalization block for Learning Plans, Learning Material & Goal Generation.
   */
  public buildLearningPlanPersonalizationBlock(
    ctx: AssembledAiContext,
    opts: { subject?: string; topic?: string } = {}
  ): string {
    if (!ctx.isPersonalized) return '';
    const lines = this.formatEducationAndDifficultyHeader(ctx);
    const subjSnap = this.matchSubjectProficiency(ctx, opts.subject, opts.topic);
    if (subjSnap) {
      lines.push(
        `- Dotychczasowa biegłość w przedmiocie "${subjSnap.subject}": ${subjSnap.estimatedLevel} (pewność=${subjSnap.confidence}, próby=${subjSnap.quizAttempts}, średnia=${subjSnap.quizAverageScore}%).`
      );
      const practice = uniqueStrings([subjSnap.areasRequiringPractice, subjSnap.strugglingTopics]).slice(0, 4);
      if (practice.length > 0) {
        lines.push(`- Tematy wymagające szczególnego wzmocnienia: ${practice.join('; ')}.`);
      }
    }
    if (ctx.relevantMistakes.length > 0) {
      lines.push(
        `- Powtarzające się błędy ucznia: ${ctx.relevantMistakes
          .slice(0, 4)
          .map((m) => `${m.topic || m.subject || 'zagadnienie'}: ${m.mistakeDescription}`)
          .join(' | ')}.`
      );
    }
    if (ctx.record.learningPerformance.activeGoals.length > 0) {
      lines.push(
        `- Aktywne cele ucznia: ${ctx.record.learningPerformance.activeGoals
          .slice(0, 4)
          .map((g) => g.title)
          .join('; ')}.`
      );
    }
    if (ctx.relevantMemories.length > 0) {
      lines.push(
        `- Istotna pamięć długoterminowa: ${ctx.relevantMemories
          .slice(0, 5)
          .map((m) => m.content)
          .join(' | ')}.`
      );
    }
    return lines.length > 0 ? `KONTEKST PERSONALIZACJI PLANU I CELU:\n${lines.join('\n')}` : '';
  }

  /**
   * Produces a sanitized JSON-safe inspection view for `/api/personalization/context`.
   * Excludes raw secrets, recovery keys, file paths, and verbatim personal memory strings.
   */
  public buildSafeContextSummary(ctx: AssembledAiContext) {
    const rec = ctx.record;
    const lpSummary =
      ctx.module === 'language_practice' ? this.buildLanguagePracticeContext(ctx) : null;
    return {
      source: ctx.source,
      isPersonalized: ctx.isPersonalized,
      accountRevision: ctx.accountRevision,
      module: ctx.module,
      educationAndLearningPreferences: {
        educationLevel: rec.educationAndLearningPreferences.educationLevel,
        schoolGrade: rec.educationAndLearningPreferences.schoolGrade,
        schoolField: rec.educationAndLearningPreferences.schoolField,
        subjectsCount: rec.educationAndLearningPreferences.subjects.length,
        subjects: rec.educationAndLearningPreferences.subjects,
        favouriteSubjects: rec.educationAndLearningPreferences.favouriteSubjects,
        responseLength: rec.educationAndLearningPreferences.responseLength,
        responseLengthMode: rec.educationAndLearningPreferences.responseLengthMode,
        detailLevel: rec.educationAndLearningPreferences.detailLevel,
        explanationMethod: rec.educationAndLearningPreferences.explanationMethod,
        learningPace: rec.educationAndLearningPreferences.learningPace
      },
      communicationPreferences: {
        preferredName: rec.communicationPreferences.preferredName,
        addressForm: rec.communicationPreferences.addressForm,
        language: rec.communicationPreferences.language,
        conversationEngine: rec.communicationPreferences.tutorSettings?.conversationEngine || 'kerykio'
      },
      learningPerformance: {
        completedQuizzesCount: rec.learningPerformance.completedQuizzesCount,
        quizzesAverageScore: rec.learningPerformance.quizzesAverageScore,
        flashcardsTotal: rec.learningPerformance.flashcardsTotal,
        flashcardsMastered: rec.learningPerformance.flashcardsMastered,
        flashcardsToReview: rec.learningPerformance.flashcardsToReview,
        totalStudyMinutes: rec.learningPerformance.totalStudyMinutes,
        activeDaysCount: rec.learningPerformance.activeDaysCount,
        unresolvedMistakesCount: rec.learningPerformance.unresolvedMistakes.length,
        activeGoalsCount: rec.learningPerformance.activeGoals.length,
        urgentGoalsCount: rec.learningPerformance.urgentGoals.length,
        strugglingTopicsCount: rec.learningPerformance.strugglingTopics.length
      },
      subjectProficiency: Object.values(rec.subjectProficiency),
      languageProficiency: Object.values(rec.languageProficiency),
      ...(lpSummary
        ? {
            languagePracticeStatus: {
              targetLanguage: lpSummary.targetLanguage,
              knownCefrLevel: lpSummary.knownCefrLevel,
              confidence: lpSummary.confidence,
              requiresAssessment: lpSummary.requiresAssessment,
              previousSessionsCompleted: lpSummary.previousSessionsCompleted,
              vocabularyCount: lpSummary.vocabularyIntroduced.length,
              recurringMistakesCount: lpSummary.recurringMistakes.length,
              preferredCorrectionStyle: lpSummary.preferredCorrectionStyle
            }
          }
        : {}),
      memoryStatus: {
        enabled: rec.longTermMemories.enabled,
        totalStoredCount: rec.longTermMemories.items.length,
        selectedRelevantCount: ctx.relevantMemories.length
      },
      conversationHistory: {
        conversationId: rec.conversationHistory.conversationId || null,
        totalMessages: rec.conversationHistory.totalAvailable,
        source: rec.conversationHistory.source,
        recentWindowCount: ctx.conversationWindow.recentMessages.length,
        summarizedOlderCount: ctx.conversationWindow.summarizedOlderCount,
        hasRollingSummary: Boolean(ctx.conversationWindow.rollingSummary?.summaryText),
        restoredAcrossSession: ctx.conversationWindow.restoredAcrossSession
      }
    };
  }

  private filterRelevantMistakes(
    mistakes: UserMistakeItem[],
    subject?: string,
    tokens: string[] = []
  ): UserMistakeItem[] {
    if (mistakes.length === 0) return [];
    const subjLower = normalizeStr(subject).toLowerCase();
    const targetDomain = detectAcademicSubjectDomain(subject);
    const safeMistakes = mistakes.filter((m) => {
      if (!m || containsSensitiveMemoryData(m.mistakeDescription || '') || containsSensitiveMemoryData(m.topic || '')) {
        return false;
      }
      if (targetDomain) {
        const mDomain = detectAcademicSubjectDomain(m.subject) || detectAcademicSubjectDomain(m.topic);
        const hay = `${m.subject || ''} ${m.topic || ''} ${m.mistakeDescription || ''}`.toLowerCase();
        const hasToken = tokens.some((t) => hay.includes(t));
        if (mDomain && mDomain !== targetDomain && !hasToken) {
          return false;
        }
      }
      return true;
    });
    if (safeMistakes.length === 0) return [];
    const scored = safeMistakes.map((m, idx) => {
      let score = 0;
      const mSubj = normalizeStr(m.subject).toLowerCase();
      const hay = `${m.subject || ''} ${m.topic || ''} ${m.mistakeDescription || ''}`.toLowerCase();
      if (subjLower && mSubj && (mSubj.includes(subjLower) || subjLower.includes(mSubj))) score += 4;
      for (const t of tokens) {
        if (hay.includes(t)) score += 3;
      }
      score += Math.min(2, Number(m.frequency) || 1);
      return { m, score, idx };
    });
    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));
    return scored.slice(0, 6).map((s) => s.m);
  }

  private filterRelevantStrugglingTopics(
    topics: BrainStrugglingTopic[],
    subject?: string,
    tokens: string[] = []
  ): BrainStrugglingTopic[] {
    if (topics.length === 0) return [];
    const subjLower = normalizeStr(subject).toLowerCase();
    const scored = topics.map((st, idx) => {
      let score = st.mistakeCount;
      const stSubj = normalizeStr(st.subject).toLowerCase();
      const hay = `${st.subject || ''} ${st.topic} ${(st.concepts || []).join(' ')}`.toLowerCase();
      if (subjLower && stSubj && (stSubj.includes(subjLower) || subjLower.includes(stSubj))) score += 5;
      for (const t of tokens) {
        if (hay.includes(t)) score += 3;
      }
      return { st, score, idx };
    });
    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));
    return scored.slice(0, 5).map((s) => s.st);
  }

  private selectRelevantSubjectProficiency(
    map: Record<string, SubjectProficiencySnapshot>,
    requestedSubject?: string,
    mainSubject?: string
  ): SubjectProficiencySnapshot[] {
    const all = Object.values(map);
    if (all.length === 0) return [];
    const reqLower = normalizeStr(requestedSubject).toLowerCase();
    const mainLower = normalizeStr(mainSubject).toLowerCase();
    const sorted = [...all].sort((a, b) => {
      const aMatch = reqLower && a.subject.toLowerCase().includes(reqLower) ? 10 : a.subject.toLowerCase() === mainLower ? 4 : 0;
      const bMatch = reqLower && b.subject.toLowerCase().includes(reqLower) ? 10 : b.subject.toLowerCase() === mainLower ? 4 : 0;
      if (bMatch !== aMatch) return bMatch - aMatch;
      return b.quizAttempts + b.totalFlashcards - (a.quizAttempts + a.totalFlashcards);
    });
    return sorted.slice(0, 5);
  }

  private buildGuestOrUnauthenticatedContext(
    req: BrainContextRequest,
    clientFallback: BrainClientFallback
  ): AssembledAiContext {
    const rawProfile =
      clientFallback.userProfile && typeof clientFallback.userProfile === 'object'
        ? { ...clientFallback.userProfile }
        : {};
    if (rawProfile.isPersonalized === false) {
      return this.buildNonPersonalizedContext(req, 'non_personalized');
    }
    delete rawProfile.uniqueStudentId;
    delete rawProfile.id;

    const mems = this.selectRelevantMemories(
      Array.isArray(clientFallback.memories) ? clientFallback.memories : [],
      { module: req.module, subject: req.subject, topic: req.topic, query: req.query }
    );
    const mistakes = (Array.isArray(clientFallback.mistakes) ? clientFallback.mistakes : []).filter(
      (m) => m && !m.resolved
    );
    const goals = Array.isArray(clientFallback.goals) ? clientFallback.goals : [];
    const guestConvWindow = this.selectRelevantConversationHistory(null, {
      conversationId: req.conversationId,
      module: req.module,
      clientHistory: clientFallback.history,
      currentUserMessage: req.query
    });

    const record: UnifiedUserPersonalizationRecord = {
      profile: rawProfile,
      educationAndLearningPreferences: {
        educationLevel: rawProfile.educationLevel || req.clientFallback?.educationLevel || 'auto',
        schoolGrade: normalizeStr(rawProfile.schoolGrade),
        schoolField: normalizeStr(rawProfile.schoolField),
        subjects: uniqueStrings([rawProfile.subjects, rawProfile.mainSubject ? [rawProfile.mainSubject] : []]),
        favouriteSubjects: uniqueStrings([rawProfile.interestedSubjects, rawProfile.leadingSubjects]),
        learningGoals: uniqueStrings([rawProfile.goals, goals.map((g: any) => g?.title)]),
        currentLearningPriority: normalizeStr(rawProfile.currentLearningPriority),
        explanationMethod: String(clientFallback.personalizationPreferences?.explanationMethod || 'auto'),
        responseLengthMode: String(rawProfile.responseLengthMode || 'automatic'),
        responseLengthValue: String(rawProfile.responseLengthValue || 'balanced'),
        responseLength: String(clientFallback.personalizationPreferences?.responseLength || rawProfile.responseLength || 'auto'),
        detailLevel: String(clientFallback.personalizationPreferences?.detailLevel || rawProfile.detailLevel || 'auto'),
        examplesCount: String(clientFallback.personalizationPreferences?.exampleQuantity || rawProfile.examplesCount || 'auto'),
        learningPace: String(clientFallback.personalizationPreferences?.learningPace || rawProfile.learningPace || 'auto'),
        difficultyLevel: String(clientFallback.personalizationPreferences?.difficultyLevel || 'auto'),
        studySchedule: null
      },
      learningPerformance: {
        completedQuizzesCount: 0,
        quizzesAverageScore: 0,
        recentQuizResults: [],
        flashcardsTotal: 0,
        flashcardsMastered: 0,
        flashcardsToReview: 0,
        flashcardMasteryRate: 0,
        totalStudyMinutes: 0,
        activeDaysCount: 0,
        unresolvedMistakes: mistakes,
        activeGoals: goals,
        urgentGoals: goals.filter((g) => isGoalUrgentServer(g)),
        strugglingTopics: []
      },
      subjectProficiency: {},
      languageProficiency: {},
      communicationPreferences: {
        preferredName: normalizeStr(rawProfile.preferredName),
        addressForm: rawProfile.addressForm || (rawProfile.gender === 'female' ? 'female' : 'male'),
        language: normalizeStr(rawProfile.language) || 'pl',
        responseLength: String(clientFallback.personalizationPreferences?.responseLength || 'auto'),
        detailLevel: String(clientFallback.personalizationPreferences?.detailLevel || 'auto'),
        explanationMethod: String(clientFallback.personalizationPreferences?.explanationMethod || 'auto'),
        tutorSettings: clientFallback.tutorSettings || {}
      },
      longTermMemories: {
        enabled: true,
        items: mems
      },
      conversationHistory: {
        conversationId: req.conversationId,
        messages: guestConvWindow.recentMessages,
        totalAvailable: guestConvWindow.totalMessages,
        source: guestConvWindow.source,
        recentWindowCount: guestConvWindow.recentMessages.length,
        summarizedOlderCount: guestConvWindow.summarizedOlderCount,
        hasRollingSummary: Boolean(guestConvWindow.rollingSummary?.summaryText),
        restoredAcrossSession: false
      },
      currentSessionContext: {
        module: req.module,
        subject: req.subject,
        topic: req.topic,
        query: req.query,
        conversationId: req.conversationId,
        agentMode: req.agentMode
      }
    };

    const engineMode =
      req.module === 'tutor' || req.module === 'language_practice'
        ? 'tutor'
        : req.module === 'support'
        ? 'support'
        : req.module === 'help'
        ? 'help'
        : req.module === 'learning_plan'
        ? 'learning'
        : 'chat';

    return {
      source: 'guest_request',
      authenticatedUserId: null,
      accountRevision: null,
      isPersonalized: true,
      module: req.module,
      record,
      relevantMemories: mems,
      relevantMistakes: mistakes.slice(0, 6),
      relevantStrugglingTopics: [],
      relevantSubjectProficiency: [],
      relevantConversationMessages: guestConvWindow.recentMessages,
      conversationWindow: guestConvWindow,
      engineOptions: {
        includeStudentIdInPrompt: false,
        profile: rawProfile,
        memories: mems,
        mistakes: mistakes.slice(0, 6),
        goals,
        progress: clientFallback.progress,
        strugglingTopics: [],
        tutorSettings: clientFallback.tutorSettings,
        personalizationPreferences: clientFallback.personalizationPreferences,
        overrideStyle: clientFallback.style,
        overrideLevel: clientFallback.educationLevel,
        mode: engineMode,
        recentConfusion: clientFallback.recentConfusion,
        masteryDetected: clientFallback.masteryDetected,
        activeQuizContext: clientFallback.activeQuizContext,
        activeFlashcardContext: clientFallback.activeFlashcardContext
      }
    };
  }

  private buildNonPersonalizedContext(
    req: BrainContextRequest,
    source: 'non_personalized',
    authenticatedUserId: string | null = null,
    accountRevision: number | null = null
  ): AssembledAiContext {
    const emptyProfile: Partial<UserProfile> = { isPersonalized: false };
    const npConvWindow = this.selectRelevantConversationHistory(null, {
      conversationId: req.conversationId,
      module: req.module,
      clientHistory: req.clientFallback?.history,
      currentUserMessage: req.query
    });
    const engineMode =
      req.module === 'tutor' || req.module === 'language_practice'
        ? 'tutor'
        : req.module === 'support'
        ? 'support'
        : req.module === 'help'
        ? 'help'
        : req.module === 'learning_plan'
        ? 'learning'
        : 'chat';

    return {
      source,
      authenticatedUserId,
      accountRevision,
      isPersonalized: false,
      module: req.module,
      record: {
        profile: emptyProfile,
        educationAndLearningPreferences: {
          educationLevel: 'auto',
          schoolGrade: '',
          schoolField: '',
          subjects: [],
          favouriteSubjects: [],
          learningGoals: [],
          currentLearningPriority: '',
          explanationMethod: 'auto',
          responseLengthMode: 'automatic',
          responseLengthValue: 'balanced',
          responseLength: 'auto',
          detailLevel: 'auto',
          examplesCount: 'auto',
          learningPace: 'auto',
          difficultyLevel: 'auto',
          studySchedule: null
        },
        learningPerformance: {
          completedQuizzesCount: 0,
          quizzesAverageScore: 0,
          recentQuizResults: [],
          flashcardsTotal: 0,
          flashcardsMastered: 0,
          flashcardsToReview: 0,
          flashcardMasteryRate: 0,
          totalStudyMinutes: 0,
          activeDaysCount: 0,
          unresolvedMistakes: [],
          activeGoals: [],
          urgentGoals: [],
          strugglingTopics: []
        },
        subjectProficiency: {},
        languageProficiency: {},
        communicationPreferences: {
          preferredName: '',
          addressForm: 'male',
          language: 'pl',
          responseLength: 'auto',
          detailLevel: 'auto',
          explanationMethod: 'auto',
          tutorSettings: {}
        },
        longTermMemories: { enabled: false, items: [] },
        conversationHistory: {
          conversationId: req.conversationId,
          messages: npConvWindow.recentMessages,
          totalAvailable: npConvWindow.totalMessages,
          source: npConvWindow.source,
          recentWindowCount: npConvWindow.recentMessages.length,
          summarizedOlderCount: npConvWindow.summarizedOlderCount,
          hasRollingSummary: Boolean(npConvWindow.rollingSummary?.summaryText),
          restoredAcrossSession: false
        },
        currentSessionContext: {
          module: req.module,
          subject: req.subject,
          topic: req.topic,
          query: req.query,
          conversationId: req.conversationId,
          agentMode: req.agentMode
        }
      },
      relevantMemories: [],
      relevantMistakes: [],
      relevantStrugglingTopics: [],
      relevantSubjectProficiency: [],
      relevantConversationMessages: npConvWindow.recentMessages,
      conversationWindow: npConvWindow,
      engineOptions: {
        includeStudentIdInPrompt: false,
        profile: emptyProfile,
        memories: [],
        mistakes: [],
        goals: [],
        statistics: createEmptyStatistics(),
        strugglingTopics: [],
        subjectProficiency: [],
        mode: engineMode,
        overrideStyle: req.clientFallback?.style,
        overrideLevel: req.clientFallback?.educationLevel,
        activeQuizContext: req.clientFallback?.activeQuizContext,
        activeFlashcardContext: req.clientFallback?.activeFlashcardContext
      }
    };
  }
}
