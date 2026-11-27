import type {
  DayActivitySummary,
  FlashcardCategory,
  FlashcardDeck,
  LearningActivityEvent,
  QuizItem,
  StoredLearningPlan,
  TrackedFlashcardItem,
  UserMistakeItem
} from '../types/index.ts';
import {
  applyDeletionsToTombstones,
  mergeAccountProfiles,
  mergeAccountProgress,
  mergeCollectionById,
  mergeConversations,
  mergeDifficultyRecords,
  mergeFlashcardCategories,
  mergeFlashcardDecks,
  mergeHelpHistory,
  mergeLearningPreferences,
  mergeMistakes,
  mergeNotifications,
  mergeQuizzes,
  mergeSupportHistory,
  mergeTutorSession,
  mergeUniqueStrings,
  resolveDeletedIdsForCollection,
  stripDeviceLocalSettings,
  type AccountTombstoneEntry,
  type SyncConflictRecord
} from './accountSyncMerge.ts';

export type DateRangePreset = '7d' | '14d' | '30d' | '90d' | '180d' | 'custom';

export interface CustomDateRange {
  startDate: string;
  endDate: string;
}

export interface ResolvedDateRange {
  preset: DateRangePreset;
  startDate: string;
  endDate: string;
  daysCount: number;
  label: string;
}

export interface SelectedDayDetails {
  dateKey: string;
  hasActivity: boolean;
  totalSeconds: number;
  totalMinutes: number;
  quizzesCount: number;
  repeatedQuizzesCount: number;
  quizTimeSeconds: number;
  quizAverageScore: number | null;
  quizPassRate: number | null;
  quizMistakesCount: number;
  flashcardsCount: number;
  flashcardTimeSeconds: number;
  hasFlashcardTime: boolean;
  flashcardMistakesToMasterCount: number;
  totalMistakesCount: number;
  resolvedMistakesCount: number;
  tutorSessionsCount: number;
  tutorTimeSeconds: number;
  exercisesCount: number;
  chatCount: number;
  otherPlansCount: number;
  otherActivityCount: number;
  otherActivityLabel: string;
}

export interface SelectedDayContext {
  quizzes?: QuizItem[];
  cards?: TrackedFlashcardItem[];
  mistakes?: UserMistakeItem[];
  allEvents?: LearningActivityEvent[];
  timeZone?: string;
}

export const DATE_RANGE_PRESETS: ReadonlyArray<{ id: Exclude<DateRangePreset, 'custom'>; days: number; label: string; shortLabel: string }> = [
  { id: '7d', days: 7, label: 'Ostatnie 7 dni', shortLabel: '7 dni' },
  { id: '14d', days: 14, label: 'Ostatnie 14 dni', shortLabel: '14 dni' },
  { id: '30d', days: 30, label: 'Ostatnie 30 dni', shortLabel: '30 dni' },
  { id: '90d', days: 90, label: 'Ostatnie 90 dni', shortLabel: '90 dni' },
  { id: '180d', days: 180, label: 'Ostatnie 180 dni', shortLabel: '180 dni' }
];

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_KEY_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
const HOUR_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
const WEEKDAY_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
const PL_DATE_SHORT_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
const PL_TIME_SHORT_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
const PL_DATETIME_SHORT_FORMATTERS = new Map<string, Intl.DateTimeFormat>();
const LOCAL_DATE_KEY_CACHE = new Map<string, string>();
const HOUR_CACHE = new Map<string, number>();
const WEEKDAY_CACHE = new Map<string, number>();
const MAX_TZ_CACHE_SIZE = 4096;

function formatPlShortDate(date: Date, timeZone: string): string {
  try {
    let formatter = PL_DATE_SHORT_FORMATTERS.get(timeZone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat('pl-PL', {
        timeZone,
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
      PL_DATE_SHORT_FORMATTERS.set(timeZone, formatter);
    }
    return formatter.format(date);
  } catch {
    return date.toLocaleDateString('pl-PL', { day: '2-digit', month: 'short', year: 'numeric' });
  }
}

function formatPlShortTime(date: Date, timeZone: string): string {
  try {
    let formatter = PL_TIME_SHORT_FORMATTERS.get(timeZone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat('pl-PL', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit'
      });
      PL_TIME_SHORT_FORMATTERS.set(timeZone, formatter);
    }
    return formatter.format(date);
  } catch {
    return date.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  }
}

function formatPlShortDateTime(date: Date, timeZone: string): string {
  try {
    let formatter = PL_DATETIME_SHORT_FORMATTERS.get(timeZone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat('pl-PL', {
        timeZone,
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
      PL_DATETIME_SHORT_FORMATTERS.set(timeZone, formatter);
    }
    return formatter.format(date);
  } catch {
    return date.toLocaleString('pl-PL', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }
}

const WEEKDAY_MAP: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7
};

function setBoundedCache<V>(cache: Map<string, V>, key: string, value: V): void {
  if (cache.size >= MAX_TZ_CACHE_SIZE) {
    cache.clear();
  }
  cache.set(key, value);
}

/** Zwraca lokalną strefę czasową IANA użytkownika. */
export function getUserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Formatuje obiekt Date jako lokalny klucz kalendarzowy YYYY-MM-DD w zadanej lub lokalnej strefie IANA. */
export function formatLocalDateKey(date: Date, timeZone: string = getUserTimeZone()): string {
  const ts = date.getTime();
  if (!Number.isNaN(ts)) {
    const cacheKey = `${timeZone}|${ts}`;
    const cached = LOCAL_DATE_KEY_CACHE.get(cacheKey);
    if (cached) return cached;
    try {
      let formatter = DATE_KEY_FORMATTERS.get(timeZone);
      if (!formatter) {
        formatter = new Intl.DateTimeFormat('en-CA', {
          timeZone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        });
        DATE_KEY_FORMATTERS.set(timeZone, formatter);
      }
      const formatted = formatter.format(date);
      if (DATE_KEY_PATTERN.test(formatted)) {
        setBoundedCache(LOCAL_DATE_KEY_CACHE, cacheKey, formatted);
        return formatted;
      }
    } catch {}
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Parsuje klucz YYYY-MM-DD do bezpiecznej lokalnej daty w południe (bez przesunięć UTC/DST). */
export function parseLocalDateKey(dateKey: string): Date {
  if (!DATE_KEY_PATTERN.test(dateKey)) {
    return new Date();
  }
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

/** Przesuwa klucz daty YYYY-MM-DD o zadaną liczbę dni kalendarzowych. */
export function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Liczy dni kalendarzowe włącznie pomiędzy dwiema datami YYYY-MM-DD. */
export function countDaysInclusive(startDate: string, endDate: string): number {
  if (!isValidCustomDateRange(startDate, endDate)) return 0;
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.round((endUtc - startUtc) / (24 * 3600 * 1000)) + 1;
}

/** Zwraca godzinę (0-23) w zadanej strefie czasowej IANA. */
export function getHourInTimeZone(date: Date, timeZone: string = getUserTimeZone()): number {
  const ts = date.getTime();
  if (!Number.isNaN(ts)) {
    const cacheKey = `${timeZone}|${ts}`;
    const cached = HOUR_CACHE.get(cacheKey);
    if (cached !== undefined) return cached;
    try {
      let formatter = HOUR_FORMATTERS.get(timeZone);
      if (!formatter) {
        formatter = new Intl.DateTimeFormat('en-US', {
          timeZone,
          hour: 'numeric',
          hour12: false
        });
        HOUR_FORMATTERS.set(timeZone, formatter);
      }
      const parts = formatter.formatToParts(date);
      const hourPart = parts.find((p) => p.type === 'hour');
      const result = hourPart ? parseInt(hourPart.value, 10) % 24 : date.getHours();
      setBoundedCache(HOUR_CACHE, cacheKey, result);
      return result;
    } catch {
      return date.getHours();
    }
  }
  return date.getHours();
}

/** Zwraca dzień tygodnia (1 = Pon, 7 = Ndz) w zadanej strefie czasowej IANA. */
export function getDayOfWeekInTimeZone(date: Date, timeZone: string = getUserTimeZone()): number {
  const ts = date.getTime();
  if (!Number.isNaN(ts)) {
    const cacheKey = `${timeZone}|${ts}`;
    const cached = WEEKDAY_CACHE.get(cacheKey);
    if (cached !== undefined) return cached;
    try {
      let formatter = WEEKDAY_FORMATTERS.get(timeZone);
      if (!formatter) {
        formatter = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' });
        WEEKDAY_FORMATTERS.set(timeZone, formatter);
      }
      const dayStr = formatter.format(date);
      const result = WEEKDAY_MAP[dayStr] || 1;
      setBoundedCache(WEEKDAY_CACHE, cacheKey, result);
      return result;
    } catch {
      const d = date.getDay();
      return d === 0 ? 7 : d;
    }
  }
  const d = date.getDay();
  return d === 0 ? 7 : d;
}

/** Sprawdza czy daty tworzą prawidłowy zakres własny (start <= end). */
export function isValidCustomDateRange(startDate?: string | null, endDate?: string | null): boolean {
  if (!startDate || !endDate) return false;
  if (!DATE_KEY_PATTERN.test(startDate) || !DATE_KEY_PATTERN.test(endDate)) return false;
  return startDate <= endDate;
}

/** Formatuje datę YYYY-MM-DD do krótkiego zapisu dd.mm (lub dd.mm.rrrr). */
export function formatShortDatePl(dateKey: string, includeYear: boolean = false): string {
  if (!DATE_KEY_PATTERN.test(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-');
  return includeYear ? `${d}.${m}.${y}` : `${d}.${m}`;
}

/** Wylicza granice aktywnego zakresu dat (YYYY-MM-DD włącznie) oraz etykietę. */
export function getDateRangeBounds(
  preset: DateRangePreset,
  customRange?: CustomDateRange | null,
  now: Date = new Date(),
  timeZone: string = getUserTimeZone()
): ResolvedDateRange {
  const todayKey = formatLocalDateKey(now, timeZone);

  if (preset === 'custom' && customRange && isValidCustomDateRange(customRange.startDate, customRange.endDate)) {
    const daysCount = countDaysInclusive(customRange.startDate, customRange.endDate);
    const sameYear = customRange.startDate.slice(0, 4) === customRange.endDate.slice(0, 4);
    const label = `${formatShortDatePl(customRange.startDate, !sameYear)} – ${formatShortDatePl(customRange.endDate, !sameYear)}`;
    return {
      preset: 'custom',
      startDate: customRange.startDate,
      endDate: customRange.endDate,
      daysCount,
      label
    };
  }

  const fallbackPreset = preset === 'custom' ? '30d' : preset;
  const presetMeta = DATE_RANGE_PRESETS.find((p) => p.id === fallbackPreset) || DATE_RANGE_PRESETS[2];
  const startDate = shiftLocalDateKey(todayKey, -(presetMeta.days - 1));

  return {
    preset: presetMeta.id,
    startDate,
    endDate: todayKey,
    daysCount: presetMeta.days,
    label: presetMeta.label
  };
}

/** Sprawdza czy klucz YYYY-MM-DD mieści się w zakresie dat włącznie. */
export function isDateKeyInRange(dateKey: string, startDate: string, endDate: string): boolean {
  if (!DATE_KEY_PATTERN.test(dateKey)) return false;
  return dateKey >= startDate && dateKey <= endDate;
}

/** Sprawdza czy znacznik czasu ISO mieści się w zadanym lokalnym zakresie dat YYYY-MM-DD. */
export function isTimestampInDateRange(
  timestamp: string | undefined | null,
  startDate: string,
  endDate: string,
  timeZone: string = getUserTimeZone()
): boolean {
  if (!timestamp) return false;
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return false;
  const dateKey = formatLocalDateKey(parsed, timeZone);
  return isDateKeyInRange(dateKey, startDate, endDate);
}

/** Określa, czy w danym dniu zapisano jakąkolwiek realną aktywność edukacyjną. */
export function hasDayRecordedActivity(summary?: DayActivitySummary | null): boolean {
  if (!summary) return false;
  return Boolean(
    (summary.totalSeconds || 0) > 0 ||
      summary.totalMinutes > 0 ||
      summary.quizzesCount > 0 ||
      summary.flashcardsCount > 0 ||
      summary.tutorSessionsCount > 0 ||
      summary.exercisesCount > 0 ||
      (summary.chatCount || 0) > 0 ||
      (summary.events && summary.events.length > 0)
  );
}

/** Buduje szczegółowe podsumowanie wybranego dnia (z zachowaniem zerowych metryk bez ukrywania). */
export function buildSelectedDayDetails(
  summary: DayActivitySummary | undefined,
  dateKey: string,
  context: SelectedDayContext = {}
): SelectedDayDetails {
  const timeZone = context.timeZone || getUserTimeZone();
  const events = summary?.events || [];
  let flashcardTimeSeconds = 0;
  let tutorTimeSeconds = 0;
  let quizTimeSeconds = 0;
  let otherPlansCount = 0;

  let quizScoreSum = 0;
  let quizScoreCount = 0;
  let quizPassCount = 0;
  let quizMistakesFromEvents = 0;
  let flashcardWrongEventsCount = 0;

  const isSameDay = (iso?: string): boolean => {
    if (!iso) return false;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return false;
    return formatLocalDateKey(d, timeZone) === dateKey;
  };

  for (const ev of events) {
    const evSecs =
      ev.durationSeconds !== undefined
        ? Math.max(0, Math.round(ev.durationSeconds))
        : Math.max(0, Math.round((ev.durationMinutes || 0) * 60));

    if (ev.type === 'flashcard') {
      flashcardTimeSeconds += evSecs;
      if (!ev.details?.isSessionSummary && ev.details?.mastered === false) {
        flashcardWrongEventsCount += 1;
      }
    } else if (ev.type === 'tutor') {
      tutorTimeSeconds += evSecs;
    } else if (ev.type === 'quiz') {
      quizTimeSeconds += evSecs;
      if (typeof ev.score === 'number') {
        quizScoreSum += ev.score;
        quizScoreCount += 1;
        if (ev.score >= 70) {
          quizPassCount += 1;
        }
      }
      if (
        typeof ev.details?.totalQuestions === 'number' &&
        typeof ev.details?.correctAnswers === 'number'
      ) {
        quizMistakesFromEvents += Math.max(
          0,
          ev.details.totalQuestions - ev.details.correctAnswers
        );
      }
    } else if (ev.type === 'plan') {
      otherPlansCount += 1;
    }
  }

  // Ukończone quizy z ecosystemService w wybranym dniu (do powtórek quizów, błędów oraz fallbacku wyników)
  const allQuizzes = context.quizzes || [];
  const dayQuizzes = allQuizzes.filter(
    (q) => q.status === 'completed' && isSameDay(q.completedAt || q.createdAt)
  );

  if (quizScoreCount === 0 && dayQuizzes.length > 0) {
    for (const q of dayQuizzes) {
      if (typeof q.score === 'number') {
        quizScoreSum += q.score;
        quizScoreCount += 1;
        if (q.score >= 70) {
          quizPassCount += 1;
        }
      }
    }
  }

  let quizMistakesFromItems = 0;
  for (const q of dayQuizzes) {
    if (Array.isArray(q.questions) && q.questions.length > 0) {
      quizMistakesFromItems += q.questions.filter((item) => item.isCorrect === false).length;
    }
  }

  // Powtórzone quizy: jawny tryb powtórki błędów lub ponowne podejście do tego samego tematu/quizu
  const seenKeysBefore = new Set<string>();
  const sortedPriorQuizzes = [...allQuizzes]
    .filter((q) => q.status === 'completed')
    .sort((a, b) =>
      (a.completedAt || a.createdAt || '').localeCompare(b.completedAt || b.createdAt || '')
    );

  const quizTopicKey = (subject?: string, topic?: string) =>
    `${(subject || '').trim().toLowerCase()}::${(topic || '').trim().toLowerCase()}`;

  for (const q of sortedPriorQuizzes) {
    const qIso = q.completedAt || q.createdAt;
    if (!qIso) continue;
    const parsed = new Date(qIso);
    if (Number.isNaN(parsed.getTime())) continue;
    const qDay = formatLocalDateKey(parsed, timeZone);
    if (qDay < dateKey) {
      seenKeysBefore.add(quizTopicKey(q.subject, q.topic));
    }
  }

  const sortedAllQuizEvents = (context.allEvents || [])
    .filter((ev) => ev.type === 'quiz')
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  for (const ev of sortedAllQuizEvents) {
    const evDate = new Date(ev.timestamp);
    if (Number.isNaN(evDate.getTime())) continue;
    if (formatLocalDateKey(evDate, timeZone) < dateKey) {
      seenKeysBefore.add(quizTopicKey(ev.subject, ev.topic));
    }
  }

  const repeatedIdsOrEvents = new Set<string>();
  const daySeenWithinDay = new Set<string>();

  for (const q of dayQuizzes) {
    const key = quizTopicKey(q.subject, q.topic);
    if (q.reviewMistakesOnly || seenKeysBefore.has(key) || (key !== '::' && daySeenWithinDay.has(key))) {
      repeatedIdsOrEvents.add(`q:${q.id}`);
    }
    if (key !== '::') daySeenWithinDay.add(key);
  }

  if (dayQuizzes.length === 0) {
    for (const ev of events.filter((e) => e.type === 'quiz')) {
      const key = quizTopicKey(ev.subject, ev.topic);
      if (
        ev.details?.reviewMistakesOnly ||
        seenKeysBefore.has(key) ||
        (key !== '::' && daySeenWithinDay.has(key))
      ) {
        repeatedIdsOrEvents.add(`ev:${ev.id}`);
      }
      if (key !== '::') daySeenWithinDay.add(key);
    }
  }

  // Błędy w pamięci długoterminowej (memoryService) dla wybranego dnia
  const mistakes = context.mistakes || [];
  const mistakesOnDay = mistakes.filter((m) => isSameDay(m.lastOccurred));
  const resolvedMistakesOnDay = mistakes.filter((m) => m.resolved && isSameDay(m.resolvedAt));
  const quizMistakesInMemory = mistakesOnDay.filter((m) => m.source === 'quiz').length;
  const flashcardUnresolvedMistakesOnDay = mistakesOnDay.filter(
    (m) => m.source === 'flashcards' && !m.resolved
  ).length;

  // Fiszki oznaczone jako wymagające opanowania po przeglądzie w wybranym dniu
  const unmasteredWrongCardsOnDay = (context.cards || []).filter(
    (card) => card.status !== 'mastered' && (card.wrongCount || 0) > 0 && isSameDay(card.lastReviewed)
  ).length;

  const quizMistakesCount = Math.max(quizMistakesFromEvents, quizMistakesFromItems, quizMistakesInMemory);
  const flashcardMistakesToMasterCount = Math.max(
    flashcardUnresolvedMistakesOnDay,
    unmasteredWrongCardsOnDay,
    unmasteredWrongCardsOnDay === 0 && flashcardUnresolvedMistakesOnDay === 0 ? flashcardWrongEventsCount : 0
  );
  const totalMistakesCount = Math.max(
    mistakesOnDay.length,
    quizMistakesCount + flashcardMistakesToMasterCount
  );
  const resolvedMistakesCount = resolvedMistakesOnDay.length;

  const totalSeconds =
    summary?.totalSeconds !== undefined
      ? Math.max(0, Math.round(summary.totalSeconds))
      : Math.max(0, Math.round((summary?.totalMinutes || 0) * 60));
  const totalMinutes = summary?.totalMinutes ?? Math.round(totalSeconds / 60);
  const quizzesCount = summary?.quizzesCount || dayQuizzes.length || 0;
  const flashcardsCount = summary?.flashcardsCount || 0;
  const tutorSessionsCount = summary?.tutorSessionsCount || 0;
  const exercisesCount = summary?.exercisesCount || 0;
  const chatCount = summary?.chatCount || 0;
  const otherActivityCount = exercisesCount + chatCount + otherPlansCount;

  const otherParts: string[] = [];
  if (chatCount > 0) otherParts.push(`${chatCount} czat`);
  if (exercisesCount > 0) otherParts.push(`${exercisesCount} ćw.`);
  if (otherPlansCount > 0) otherParts.push(`${otherPlansCount} plan`);

  const quizAverageScore = quizScoreCount > 0 ? Math.round(quizScoreSum / quizScoreCount) : null;
  const quizPassRate = quizScoreCount > 0 ? Math.round((quizPassCount / quizScoreCount) * 100) : null;

  return {
    dateKey,
    hasActivity: hasDayRecordedActivity(summary) || dayQuizzes.length > 0,
    totalSeconds,
    totalMinutes,
    quizzesCount,
    repeatedQuizzesCount: repeatedIdsOrEvents.size,
    quizTimeSeconds,
    quizAverageScore,
    quizPassRate,
    quizMistakesCount,
    flashcardsCount,
    flashcardTimeSeconds,
    hasFlashcardTime: flashcardTimeSeconds > 0,
    flashcardMistakesToMasterCount,
    totalMistakesCount,
    resolvedMistakesCount,
    tutorSessionsCount,
    tutorTimeSeconds,
    exercisesCount,
    chatCount,
    otherPlansCount,
    otherActivityCount,
    otherActivityLabel: otherParts.length > 0 ? otherParts.join(' • ') : '0'
  };
}

export interface FlashcardTimelineEntry {
  id: string;
  timestamp: string;
  dateLabel: string;
  timeLabel: string;
  deckId?: string;
  cardId?: string;
  deckTitle?: string;
  deckLabel: string;
  subjectLabel: string;
  isSessionSummary: boolean;
  durationSeconds: number;
  hasDuration: boolean;
  reviewTypeLabel: string;
  isMastered: boolean;
  cardsReviewed?: number;
  masteredCount?: number;
  isTutorLive: boolean;
}

function buildFlashcardLookupIndices(
  decks: FlashcardDeck[],
  categories: FlashcardCategory[]
) {
  const categoryNameById = new Map<string, string>();
  categories.forEach((cat) => {
    if (cat?.id && cat?.name) {
      categoryNameById.set(cat.id, cat.name);
    }
  });

  const deckById = new Map<string, FlashcardDeck>();
  const deckByCardId = new Map<string, FlashcardDeck>();
  const decksByTitleLower = new Map<string, FlashcardDeck[]>();
  const decksByTopicLower = new Map<string, FlashcardDeck[]>();
  const cardDecksByTopicLower = new Map<string, FlashcardDeck[]>();

  decks.forEach((deck) => {
    if (!deck?.id) return;
    deckById.set(deck.id, deck);

    const titleKey = deck.title?.trim().toLowerCase();
    if (titleKey) {
      const list = decksByTitleLower.get(titleKey);
      if (list) list.push(deck);
      else decksByTitleLower.set(titleKey, [deck]);
    }

    const topicKey = deck.topicId?.trim().toLowerCase();
    if (topicKey) {
      const list = decksByTopicLower.get(topicKey);
      if (list) list.push(deck);
      else decksByTopicLower.set(topicKey, [deck]);
    }

    const seenCardTopics = new Set<string>();
    (deck.cards || []).forEach((card) => {
      if (card?.id && !deckByCardId.has(card.id)) {
        deckByCardId.set(card.id, deck);
      }
      const ct = card?.topic?.trim().toLowerCase();
      if (ct && !seenCardTopics.has(ct)) {
        seenCardTopics.add(ct);
        const list = cardDecksByTopicLower.get(ct);
        if (list) list.push(deck);
        else cardDecksByTopicLower.set(ct, [deck]);
      }
    });
  });

  return {
    categoryNameById,
    deckById,
    deckByCardId,
    decksByTitleLower,
    decksByTopicLower,
    cardDecksByTopicLower
  };
}

function resolveFlashcardDeckForEvent(
  ev: LearningActivityEvent,
  categoryNameById: Map<string, string>,
  deckById: Map<string, FlashcardDeck>,
  deckByCardId: Map<string, FlashcardDeck>,
  decksByTitleLower: Map<string, FlashcardDeck[]>,
  decksByTopicLower: Map<string, FlashcardDeck[]>,
  cardDecksByTopicLower: Map<string, FlashcardDeck[]>
): FlashcardDeck | undefined {
  const explicitDeckId = typeof ev.details?.deckId === 'string' ? ev.details.deckId : undefined;
  if (explicitDeckId && deckById.has(explicitDeckId)) {
    return deckById.get(explicitDeckId);
  }

  const cardId = typeof ev.details?.cardId === 'string' ? ev.details.cardId : undefined;
  if (cardId && deckByCardId.has(cardId)) {
    return deckByCardId.get(cardId);
  }

  const rawSubject = typeof ev.subject === 'string' ? ev.subject.trim().toLowerCase() : '';
  const resolvedEvSubject = rawSubject
    ? (categoryNameById.get(ev.subject!) || ev.subject!).trim().toLowerCase()
    : '';

  const deckMatchesSubject = (deck: FlashcardDeck): boolean => {
    if (!resolvedEvSubject) return true;
    const deckCatId = deck.categoryId?.trim().toLowerCase() || '';
    const deckCatName = deck.categoryId ? (categoryNameById.get(deck.categoryId) || '').trim().toLowerCase() : '';
    return deckCatId === rawSubject || deckCatId === resolvedEvSubject || deckCatName === resolvedEvSubject;
  };

  const explicitDeckTitle =
    typeof ev.details?.deckTitle === 'string' ? ev.details.deckTitle.trim().toLowerCase() : '';
  if (explicitDeckTitle) {
    const byTitle = decksByTitleLower.get(explicitDeckTitle);
    if (byTitle && byTitle.length > 0) {
      return byTitle.find(deckMatchesSubject) || byTitle[0];
    }
  }

  const normalizedTopic = typeof ev.topic === 'string' ? ev.topic.trim().toLowerCase() : '';
  if (normalizedTopic) {
    const titleMatches = decksByTitleLower.get(normalizedTopic);
    if (titleMatches && titleMatches.length > 0) {
      return titleMatches.find(deckMatchesSubject) || titleMatches[0];
    }
    const topicMatches = decksByTopicLower.get(normalizedTopic);
    if (topicMatches && topicMatches.length > 0) {
      const scoped = topicMatches.find(deckMatchesSubject);
      if (scoped) return scoped;
    }
    const cardTopicMatches = cardDecksByTopicLower.get(normalizedTopic);
    if (cardTopicMatches && cardTopicMatches.length > 0) {
      const scoped = cardTopicMatches.find(deckMatchesSubject);
      if (scoped) return scoped;
    }
    if (topicMatches && topicMatches.length > 0) return topicMatches[0];
    if (cardTopicMatches && cardTopicMatches.length > 0) return cardTopicMatches[0];
  }

  return undefined;
}

/** Buduje zweryfikowane wpisy osi czasu powtórek fiszek z rozwiązaniem talii, przedmiotu, czasu i typu powtórki w strefie IANA. */
export function buildFlashcardTimelineEntries(
  events: LearningActivityEvent[],
  decks: FlashcardDeck[] = [],
  categories: FlashcardCategory[] = [],
  timeZone: string = getUserTimeZone()
): FlashcardTimelineEntry[] {
  const {
    categoryNameById,
    deckById,
    deckByCardId,
    decksByTitleLower,
    decksByTopicLower,
    cardDecksByTopicLower
  } = buildFlashcardLookupIndices(decks, categories);

  return events
    .filter((ev) => ev.type === 'flashcard')
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .map((ev) => {
      const explicitDeckId = typeof ev.details?.deckId === 'string' ? ev.details.deckId : undefined;
      const cardId = typeof ev.details?.cardId === 'string' ? ev.details.cardId : undefined;
      const explicitDeckTitle =
        typeof ev.details?.deckTitle === 'string' && ev.details.deckTitle.trim()
          ? ev.details.deckTitle.trim()
          : undefined;
      const matchedDeck = resolveFlashcardDeckForEvent(
        ev,
        categoryNameById,
        deckById,
        deckByCardId,
        decksByTitleLower,
        decksByTopicLower,
        cardDecksByTopicLower
      );

      const rawSubject = ev.subject || matchedDeck?.categoryId;
      const resolvedSubject =
        (rawSubject && categoryNameById.get(rawSubject)) ||
        (rawSubject && !/^cat-\d+/i.test(rawSubject) ? rawSubject : undefined) ||
        'Fiszki';

      const deckLabel =
        matchedDeck?.title ||
        (typeof ev.details?.deckTitle === 'string' && ev.details.deckTitle.trim()) ||
        ev.topic ||
        resolvedSubject ||
        'Fiszki pojęciowe';

      const evDate = new Date(ev.timestamp);
      const validDate = !Number.isNaN(evDate.getTime());
      const dateLabel = validDate ? formatPlShortDate(evDate, timeZone) : '—';
      const timeLabel = validDate ? formatPlShortTime(evDate, timeZone) : '—';

      const isSessionSummary = Boolean(ev.details?.isSessionSummary);
      const rawSecs =
        ev.durationSeconds !== undefined
          ? Math.max(0, Math.round(ev.durationSeconds))
          : Math.max(0, Math.round((ev.durationMinutes || 0) * 60));
      const hasDuration = rawSecs > 0;

      const isMastered = Boolean(ev.details?.mastered);
      const cardsReviewed =
        typeof ev.details?.cardsReviewed === 'number'
          ? ev.details.cardsReviewed
          : typeof ev.details?.count === 'number'
          ? ev.details.count
          : undefined;
      const masteredCount =
        typeof ev.details?.masteredCount === 'number' ? ev.details.masteredCount : undefined;

      let reviewTypeLabel: string;
      if (isSessionSummary) {
        if (cardsReviewed !== undefined && masteredCount !== undefined && cardsReviewed > 0) {
          reviewTypeLabel =
            masteredCount === cardsReviewed
              ? `Sesja fiszek • Opanowano (${masteredCount}/${cardsReviewed})`
              : `Sesja fiszek • Powtórzono ${cardsReviewed} (${masteredCount} opanow.)`;
        } else {
          reviewTypeLabel = 'Sesja fiszek';
        }
      } else {
        reviewTypeLabel = isMastered ? 'Powtórka • Opanowano' : 'Powtórka • Do utrwalenia';
      }

      return {
        id: ev.id,
        timestamp: ev.timestamp,
        dateLabel,
        timeLabel,
        deckId: matchedDeck?.id || explicitDeckId,
        cardId,
        deckTitle: matchedDeck?.title || explicitDeckTitle,
        deckLabel,
        subjectLabel: resolvedSubject,
        isSessionSummary,
        durationSeconds: rawSecs,
        hasDuration,
        reviewTypeLabel,
        isMastered,
        cardsReviewed,
        masteredCount,
        isTutorLive: Boolean(ev.linkedTutorSessionId)
      };
    });
}

export interface ModuleStudyTimeBreakdown {
  tutorSeconds: number;
  quizSeconds: number;
  flashcardsSeconds: number;
  chatSeconds: number;
  otherSeconds: number;
  totalSeconds: number;
  longestSessionSeconds: number;
  authenticSessionsCount: number;
}

/**
 * Oblicza realny rozkład czasu nauki według modułów oraz najdłuższą pojedynczą sesję
 * z zachowaniem ochrony przed podwójnym liczeniem zdarzeń zagnieżdżonych w sesji Tutora.
 */
export function buildStudyTimeBreakdown(events: LearningActivityEvent[]): ModuleStudyTimeBreakdown {
  let tutorSeconds = 0;
  let quizSeconds = 0;
  let flashcardsSeconds = 0;
  let chatSeconds = 0;
  let otherSeconds = 0;
  let longestSessionSeconds = 0;
  let authenticSessionsCount = 0;

  for (const ev of events) {
    const secs = Math.max(
      0,
      ev.durationSeconds !== undefined
        ? Math.round(ev.durationSeconds)
        : Math.round((ev.durationMinutes || 0) * 60)
    );
    const isNestedInsideTutor = ev.type !== 'tutor' && Boolean(ev.linkedTutorSessionId);
    const isPerCardClick =
      ev.type === 'flashcard' && !ev.details?.isSessionSummary && (secs <= 0 || Boolean(ev.details?.cardId));
    const isInterruptedEmpty = Boolean(ev.details?.interrupted) && secs <= 0;

    if (!isNestedInsideTutor && secs > 0) {
      if (ev.type === 'tutor') tutorSeconds += secs;
      else if (ev.type === 'quiz') quizSeconds += secs;
      else if (ev.type === 'flashcard') flashcardsSeconds += secs;
      else if (ev.type === 'chat') chatSeconds += secs;
      else otherSeconds += secs;
    }

    if (!isNestedInsideTutor && !isPerCardClick && !isInterruptedEmpty && secs > 0) {
      authenticSessionsCount += 1;
      if (secs > longestSessionSeconds) {
        longestSessionSeconds = secs;
      }
    }
  }

  return {
    tutorSeconds,
    quizSeconds,
    flashcardsSeconds,
    chatSeconds,
    otherSeconds,
    totalSeconds: tutorSeconds + quizSeconds + flashcardsSeconds + chatSeconds + otherSeconds,
    longestSessionSeconds,
    authenticSessionsCount
  };
}

export interface StudyPlanTimeComparisonItem {
  id: string;
  title: string;
  subject: string;
  topic: string;
  status: 'active' | 'completed';
  deadlineDate: string;
  lastStudiedAt?: string;
  createdAt: string;
  totalStepsCount: number;
  completedStepsCount: number;
  stepProgressPercent: number;
  plannedTotalMinutes: number;
  completedPlannedMinutes: number;
  actualSeconds: number;
  linkedSessionsCount: number;
  linkedQuizzesCount: number;
  timeAdherencePercent: number | null;
  deltaVsCompletedPlanSeconds: number | null;
}

export interface StudyPlanTimeComparisonSummary {
  plans: StudyPlanTimeComparisonItem[];
  totalPlansCount: number;
  activePlansCount: number;
  completedPlansCount: number;
  totalStepsCount: number;
  completedStepsCount: number;
  totalPlannedMinutes: number;
  completedPlannedMinutes: number;
  totalActualPlanSeconds: number;
}

const isPlanEffectivelyCompleted = (plan: StoredLearningPlan): boolean => {
  if (plan.status === 'completed') return true;
  if (Array.isArray(plan.milestones) && plan.milestones.length > 0 && (plan.completedSteps?.length || 0) >= plan.milestones.length) {
    return true;
  }
  return false;
};

/**
 * Porównuje planowany czas planów nauki (oraz ukończonych etapów) z rzeczywistym
 * czasem zmierzonym przez zdarzenia powiązane z danym planem nauki.
 */
export function buildStudyPlanTimeComparison(
  plans: StoredLearningPlan[],
  events: LearningActivityEvent[]
): StudyPlanTimeComparisonSummary {
  const items: StudyPlanTimeComparisonItem[] = (plans || []).map((plan) => {
    const milestones = Array.isArray(plan.milestones) ? plan.milestones : [];
    const completedSet = new Set<number>(Array.isArray(plan.completedSteps) ? plan.completedSteps : []);

    const milestonePlannedSum = milestones.reduce(
      (acc, m) => acc + Math.max(0, Number(m.estimatedMinutes) || 0),
      0
    );
    const plannedTotalMinutes =
      milestonePlannedSum > 0 ? milestonePlannedSum : Math.max(0, Number(plan.totalEstimatedMinutes) || 0);

    const completedPlannedMinutes = milestones.reduce((acc, m) => {
      if (completedSet.has(m.stepNumber)) {
        return acc + Math.max(0, Number(m.estimatedMinutes) || 0);
      }
      return acc;
    }, 0);

    let actualSeconds = 0;
    let linkedSessionsCount = 0;
    let linkedQuizzesCount = 0;

    for (const ev of events) {
      const eventPlanId = ev.details?.planId || ev.details?.linkedPlanStep?.planId;
      const matchesPlanId = Boolean(eventPlanId && eventPlanId === plan.id);
      const matchesLinkedQuiz = Boolean(plan.linkedQuizId && ev.details?.quizId && ev.details.quizId === plan.linkedQuizId);

      if (!matchesPlanId && !matchesLinkedQuiz) continue;

      const secs = Math.max(
        0,
        ev.durationSeconds !== undefined
          ? Math.round(ev.durationSeconds)
          : Math.round((ev.durationMinutes || 0) * 60)
      );
      const isInterruptedEmpty = Boolean(ev.details?.interrupted) && secs <= 0;
      if (isInterruptedEmpty) continue;

      if (secs > 0) {
        actualSeconds += secs;
        linkedSessionsCount += 1;
      }
      if (ev.type === 'quiz') {
        linkedQuizzesCount += 1;
      }
    }

    const totalStepsCount = milestones.length;
    const completedStepsCount = totalStepsCount > 0
      ? Math.min(totalStepsCount, completedSet.size)
      : completedSet.size;
    const stepProgressPercent = totalStepsCount > 0
      ? Math.min(100, Math.round((completedStepsCount / totalStepsCount) * 100))
      : plan.progressPercent || 0;

    const plannedSeconds = plannedTotalMinutes * 60;
    const completedPlannedSeconds = completedPlannedMinutes * 60;
    const timeAdherencePercent =
      actualSeconds > 0 && plannedSeconds > 0 ? Math.round((actualSeconds / plannedSeconds) * 100) : null;
    const deltaVsCompletedPlanSeconds =
      actualSeconds > 0 && completedPlannedSeconds > 0 ? actualSeconds - completedPlannedSeconds : null;

    return {
      id: plan.id,
      title: plan.title || plan.topic,
      subject: plan.subject || 'Ogólny',
      topic: plan.topic,
      status: isPlanEffectivelyCompleted(plan) ? 'completed' : 'active',
      deadlineDate: plan.deadlineDate,
      lastStudiedAt: plan.lastStudiedAt,
      createdAt: plan.createdAt,
      totalStepsCount,
      completedStepsCount,
      stepProgressPercent,
      plannedTotalMinutes,
      completedPlannedMinutes,
      actualSeconds,
      linkedSessionsCount,
      linkedQuizzesCount,
      timeAdherencePercent,
      deltaVsCompletedPlanSeconds
    };
  });

  items.sort((a, b) => {
    const tA = new Date(a.lastStudiedAt || a.createdAt || 0).getTime();
    const tB = new Date(b.lastStudiedAt || b.createdAt || 0).getTime();
    return tB - tA;
  });

  const activePlansCount = items.filter((p) => p.status === 'active').length;
  const completedPlansCount = items.filter((p) => p.status === 'completed').length;
  const totalStepsCount = items.reduce((acc, p) => acc + p.totalStepsCount, 0);
  const completedStepsCount = items.reduce((acc, p) => acc + p.completedStepsCount, 0);
  const totalPlannedMinutes = items.reduce((acc, p) => acc + p.plannedTotalMinutes, 0);
  const completedPlannedMinutes = items.reduce((acc, p) => acc + p.completedPlannedMinutes, 0);
  const totalActualPlanSeconds = items.reduce((acc, p) => acc + p.actualSeconds, 0);

  return {
    plans: items,
    totalPlansCount: items.length,
    activePlansCount,
    completedPlansCount,
    totalStepsCount,
    completedStepsCount,
    totalPlannedMinutes,
    completedPlannedMinutes,
    totalActualPlanSeconds
  };
}

export interface ActivityLogEntry {
  id: string;
  type: LearningActivityEvent['type'];
  timestamp: string;
  whatLabel: string;
  whenLabel: string;
  topicLabel: string;
  historyDetail: string;
  categoryLabel: string;
  whereLabel: string;
  durationSeconds: number;
  isNestedInsideTutor: boolean;
  actionLabel: string;
  navTarget:
    | {
        kind: 'section';
        section: 'quizy' | 'fiszki' | 'nauka';
        deckId?: string;
        cardId?: string;
        deckTitle?: string;
        quizId?: string;
        planId?: string;
      }
    | {
        kind: 'tab';
        tab: 'tutor' | 'chat';
        conversationId?: string;
        topicHint?: string;
        timestamp?: string;
      };
}

/**
 * Buduje pełne, ustrukturyzowane wpisy Dziennika zdarzeń i aktywności
 * zawierające typ ("Co to jest"), datę i godzinę w lokalnej strefie IANA ("Kiedy"),
 * temat/historię, kategorię/przedmiot, miejsce wystąpienia ("Gdzie to było")
 * oraz docelowy przycisk przekierowania.
 */
export function buildActivityLogEntries(
  events: LearningActivityEvent[],
  options: {
    decks?: FlashcardDeck[];
    categories?: FlashcardCategory[];
    plans?: StoredLearningPlan[];
    timeZone?: string;
  } = {}
): ActivityLogEntry[] {
  const tz = options.timeZone || getUserTimeZone();
  const decks = options.decks || [];
  const categories = options.categories || [];
  const plans = options.plans || [];
  const {
    categoryNameById,
    deckById,
    deckByCardId,
    decksByTitleLower,
    decksByTopicLower,
    cardDecksByTopicLower
  } = buildFlashcardLookupIndices(decks, categories);

  const planById = new Map<string, StoredLearningPlan>();
  for (const p of plans) {
    if (p?.id) planById.set(p.id, p);
  }

  const sorted = [...(events || [])]
    .filter((ev) => ev && ev.timestamp && !Number.isNaN(new Date(ev.timestamp).getTime()))
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return sorted.map((ev) => {
    const durationSeconds = Math.max(
      0,
      ev.durationSeconds !== undefined
        ? Math.round(ev.durationSeconds)
        : Math.round((ev.durationMinutes || 0) * 60)
    );
    const whenLabel = formatPlShortDateTime(new Date(ev.timestamp), tz);
    const isNestedInsideTutor = ev.type !== 'tutor' && Boolean(ev.linkedTutorSessionId);
    const linkedPlanId = ev.details?.planId || ev.details?.linkedPlanStep?.planId;
    const matchedPlan = linkedPlanId ? planById.get(linkedPlanId) : undefined;
    const matchedDeck =
      ev.type === 'flashcard'
        ? resolveFlashcardDeckForEvent(
            ev,
            categoryNameById,
            deckById,
            deckByCardId,
            decksByTitleLower,
            decksByTopicLower,
            cardDecksByTopicLower
          )
        : ev.details?.deckId
        ? deckById.get(ev.details.deckId)
        : undefined;

    let whatLabel = 'Aktywność edukacyjna';
    let whereLabel = 'Aplikacja Kerykio';
    let topicLabel = ev.topic || ev.subject || 'Nauka własna';
    let historyDetail = '';
    let categoryLabel = ev.subject || 'Ogólny';
    let actionLabel = 'Otwórz Naukę →';
    let navTarget: ActivityLogEntry['navTarget'] = {
      kind: 'section',
      section: 'nauka',
      planId: linkedPlanId
    };

    if (ev.type === 'quiz') {
      const quizId = typeof ev.details?.quizId === 'string' ? ev.details.quizId : undefined;
      whatLabel = ev.details?.reviewMistakesOnly ? 'Quiz powtórkowy błędów' : 'Quiz';
      whereLabel = isNestedInsideTutor
        ? 'Tutor Maya AI → Quiz z rozmowy'
        : matchedPlan
        ? `Nauka → Plan: ${matchedPlan.title || matchedPlan.topic}`
        : 'Moduł Nauka → Quizy';
      const scoreStr = ev.score !== undefined ? `Wynik: ${ev.score}%` : 'Podejście rozpoczęte';
      const qCount =
        typeof ev.details?.totalQuestions === 'number' && typeof ev.details?.correctAnswers === 'number'
          ? ` (${ev.details.correctAnswers}/${ev.details.totalQuestions} poprawnych)`
          : '';
      historyDetail = `${scoreStr}${qCount}`;
      actionLabel = quizId ? 'Otwórz quiz →' : 'Otwórz quizy →';
      navTarget = { kind: 'section', section: 'quizy', quizId };
    } else if (ev.type === 'flashcard') {
      const isSummary = Boolean(ev.details?.isSessionSummary);
      const explicitDeckId = typeof ev.details?.deckId === 'string' ? ev.details.deckId : undefined;
      const cardId = typeof ev.details?.cardId === 'string' ? ev.details.cardId : undefined;
      const explicitDeckTitle =
        typeof ev.details?.deckTitle === 'string' && ev.details.deckTitle.trim()
          ? ev.details.deckTitle.trim()
          : undefined;
      const resolvedDeckId = matchedDeck?.id || explicitDeckId;
      whatLabel = isSummary ? 'Sesja fiszek' : 'Powtórka fiszki';
      whereLabel = isNestedInsideTutor
        ? 'Tutor Maya AI → Fiszki z rozmowy'
        : matchedDeck
        ? `Nauka → Fiszki (${matchedDeck.title})`
        : 'Moduł Nauka → Fiszki';
      topicLabel = matchedDeck?.title || explicitDeckTitle || ev.topic || 'Talia fiszek';
      if (isSummary) {
        const reviewed = typeof ev.details?.cardsReviewed === 'number' ? ev.details.cardsReviewed : undefined;
        const mastered = typeof ev.details?.masteredCount === 'number' ? ev.details.masteredCount : undefined;
        historyDetail =
          reviewed !== undefined
            ? `Powtórzono ${reviewed} kart${mastered !== undefined ? ` • Opanowano: ${mastered}` : ''}`
            : 'Zakończona sesja powtórkowa';
      } else {
        historyDetail = ev.details?.mastered ? 'Status: Opanowano' : 'Status: Do utrwalenia';
      }
      categoryLabel = ev.subject || matchedDeck?.topicId || 'Fiszki';
      actionLabel = resolvedDeckId || cardId || explicitDeckTitle ? 'Otwórz talię →' : 'Otwórz fiszki →';
      navTarget = {
        kind: 'section',
        section: 'fiszki',
        deckId: resolvedDeckId,
        cardId,
        deckTitle: matchedDeck?.title || explicitDeckTitle
      };
    } else if (ev.type === 'tutor') {
      const tutorConvId =
        typeof ev.linkedTutorSessionId === 'string' && ev.linkedTutorSessionId
          ? ev.linkedTutorSessionId
          : typeof ev.details?.sessionId === 'string' && ev.details.sessionId
          ? ev.details.sessionId
          : undefined;
      whatLabel = 'Sesja z Tutorem Maya AI';
      whereLabel = 'Moduł Tutor Maya (rozmowa na żywo)';
      historyDetail = ev.details?.summary || ev.details?.messageCount
        ? `Wiadomości / tury: ${ev.details.messageCount}`
        : 'Rozmowa głosowa / edukacyjna z Tutorem';
      actionLabel = tutorConvId ? 'Otwórz sesję →' : 'Otwórz Tutora →';
      navTarget = {
        kind: 'tab',
        tab: 'tutor',
        conversationId: tutorConvId,
        topicHint: ev.topic || ev.subject,
        timestamp: ev.timestamp
      };
    } else if (ev.type === 'chat') {
      const chatConvId =
        typeof ev.details?.convId === 'string' && ev.details.convId
          ? ev.details.convId
          : typeof ev.details?.conversationId === 'string' && ev.details.conversationId
          ? ev.details.conversationId
          : undefined;
      whatLabel = 'Czat edukacyjny AI';
      whereLabel = matchedPlan
        ? `Czat AI → Plan: ${matchedPlan.title || matchedPlan.topic}`
        : 'Moduł Czat AI';
      historyDetail = ev.details?.summary || 'Konwersacja edukacyjna w czacie';
      actionLabel = 'Otwórz Czat AI →';
      navTarget = {
        kind: 'tab',
        tab: 'chat',
        conversationId: chatConvId,
        topicHint: ev.topic || ev.subject,
        timestamp: ev.timestamp
      };
    } else {
      whatLabel = ev.type === 'exercise' ? 'Ćwiczenie / Materiał' : `Aktywność: ${ev.type}`;
      whereLabel = matchedPlan
        ? `Nauka → Plan: ${matchedPlan.title || matchedPlan.topic}`
        : 'Moduł Nauka';
      historyDetail = matchedPlan
        ? `Powiązano z planem nauki${ev.details?.planStepNumber ? ` (Etap ${ev.details.planStepNumber})` : ''}`
        : 'Aktywność w module Nauka';
      actionLabel = matchedPlan ? 'Otwórz plan →' : 'Otwórz Naukę →';
      navTarget = { kind: 'section', section: 'nauka', planId: linkedPlanId };
    }

    return {
      id: ev.id,
      type: ev.type,
      timestamp: ev.timestamp,
      whatLabel,
      whenLabel,
      topicLabel,
      historyDetail,
      categoryLabel,
      whereLabel,
      durationSeconds,
      isNestedInsideTutor,
      actionLabel,
      navTarget
    };
  });
}

/**
 * Scala, deduplikuje i weryfikuje zdarzenia statystyk z pamięci lokalnej oraz backendu.
 * Odrzuca uszkodzone rekordy i zabezpiecza przed duplikacją sesji oraz ujemnym czasem.
 */
export function mergeVerifiedActivityEvents(
  localEvents: LearningActivityEvent[],
  remoteEvents: LearningActivityEvent[],
  limit: number = 2000
): LearningActivityEvent[] {
  const combined = [...(remoteEvents || []), ...(localEvents || [])];
  const seenIds = new Set<string>();
  const seenTutorSessions = new Set<string>();
  const seenQuizIds = new Set<string>();
  const seenFlashcardSessions = new Set<string>();
  const seenLiveSessions = new Set<string>();
  const verified: LearningActivityEvent[] = [];

  const maxAllowedFutureMs = Date.now() + 5 * 60 * 1000;

  // Sortujemy od najnowszych (a przy równym czasie preferujemy zdarzenie finalne i dłuższe)
  combined.sort((a, b) => {
    const tA = a?.timestamp ? new Date(a.timestamp).getTime() : 0;
    const tB = b?.timestamp ? new Date(b.timestamp).getTime() : 0;
    if (tB !== tA) return tB - tA;
    const finA = a?.details?.isFinal ? 1 : 0;
    const finB = b?.details?.isFinal ? 1 : 0;
    if (finB !== finA) return finB - finA;
    return (Number(b?.durationSeconds) || 0) - (Number(a?.durationSeconds) || 0);
  });

  for (const raw of combined) {
    if (!raw || typeof raw !== 'object' || !raw.type || !raw.timestamp) continue;
    const ms = new Date(raw.timestamp).getTime();
    if (Number.isNaN(ms) || ms > maxAllowedFutureMs) continue;

    if (raw.id && seenIds.has(raw.id)) continue;

    const secsRaw =
      raw.durationSeconds !== undefined
        ? Number(raw.durationSeconds)
        : Math.round((Number(raw.durationMinutes) || 0) * 60);
    if (!Number.isFinite(secsRaw) || secsRaw < 0) continue;

    let clampedSecs = Math.round(secsRaw);
    const sessionId = raw.linkedTutorSessionId || raw.details?.sessionId;
    const quizId = raw.details?.quizId;
    const liveSessionId = raw.details?.liveSessionId;

    if (liveSessionId) {
      const liveKey = `${raw.type}:${liveSessionId}`;
      if (seenLiveSessions.has(liveKey)) continue;
      seenLiveSessions.add(liveKey);
    }

    if (raw.type === 'tutor' && sessionId) {
      if (seenTutorSessions.has(sessionId)) continue;
      seenTutorSessions.add(sessionId);
      clampedSecs = Math.min(clampedSecs, 5400);
    } else if (raw.type === 'quiz' && quizId) {
      if (seenQuizIds.has(quizId)) continue;
      seenQuizIds.add(quizId);
      clampedSecs = Math.min(clampedSecs, 1800);
    } else if (raw.type === 'flashcard' && raw.details?.isSessionSummary && raw.details?.sessionId) {
      if (seenFlashcardSessions.has(raw.details.sessionId)) continue;
      seenFlashcardSessions.add(raw.details.sessionId);
      clampedSecs = Math.min(clampedSecs, 3600);
    } else if (raw.type === 'chat') {
      clampedSecs = Math.min(clampedSecs, 300);
    } else if (raw.type === 'exercise') {
      clampedSecs = Math.min(clampedSecs, 7200);
    }

    if (raw.id) seenIds.add(raw.id);

    verified.push({
      ...raw,
      id: raw.id || `ev-sync-${ms}-${verified.length}`,
      durationSeconds: clampedSecs,
      durationMinutes: Number((clampedSecs / 60).toFixed(2))
    });

    if (verified.length >= limit) break;
  }

  return verified;
}

/**
 * Scala plany nauki z pamięci lokalnej oraz backendu, zachowując najbardziej aktualną wersję.
 */
export function mergeLearningPlans(
  localPlans: StoredLearningPlan[],
  remotePlans: StoredLearningPlan[],
  options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean }
): StoredLearningPlan[] {
  const deletedSet = new Set<string>();
  if (options?.deletedIds) {
    for (const id of options.deletedIds) {
      if (id) deletedSet.add(String(id));
    }
  }
  const byId = new Map<string, StoredLearningPlan>();
  for (const plan of [...(remotePlans || []), ...(localPlans || [])]) {
    if (!plan || !plan.id || deletedSet.has(plan.id)) continue;
    const existing = byId.get(plan.id);
    if (!existing) {
      byId.set(plan.id, plan);
      continue;
    }
    const mergedSteps = Array.from(
      new Set<number>([...(existing.completedSteps || []), ...(plan.completedSteps || [])])
    );
    const totalMilestones = (plan.milestones?.length || existing.milestones?.length || 0);
    const existingTs = new Date(existing.updatedAt || existing.lastStudiedAt || existing.createdAt || 0).getTime();
    const nextTs = new Date(plan.updatedAt || plan.lastStudiedAt || plan.createdAt || 0).getTime();
    const keepExisting = Boolean(options?.preferServerOnConflict) || existingTs > nextTs;
    const winner = keepExisting ? existing : plan;
    const loser = keepExisting ? plan : existing;
    byId.set(plan.id, {
      ...loser,
      ...winner,
      completedSteps: mergedSteps,
      progressPercent:
        totalMilestones > 0
          ? Math.min(100, Math.round((mergedSteps.length / totalMilestones) * 100))
          : winner.progressPercent,
      status:
        totalMilestones > 0 && mergedSteps.length >= totalMilestones
          ? 'completed'
          : winner.status
    });
  }
  return Array.from(byId.values()).sort((a, b) => {
    const tA = new Date(a.updatedAt || a.lastStudiedAt || a.createdAt || 0).getTime();
    const tB = new Date(b.updatedAt || b.lastStudiedAt || b.createdAt || 0).getTime();
    return tB - tA;
  });
}

export interface HourlyDayBucket {
  hour: number;
  label: string;
  seconds: number;
  minutes: number;
  activitiesCount: number;
  activitySummary: string;
  modules: {
    quiz: number;
    flashcard: number;
    tutor: number;
    chat: number;
    other: number;
  };
}

export interface HourlyDaySeries {
  dateKey: string;
  totalSeconds: number;
  totalActivitiesCount: number;
  peakHour: number | null;
  peakSeconds: number;
  buckets: HourlyDayBucket[];
}

/**
 * Buduje 24-godzinny szereg czasowy aktywności dla konkretnego dnia w lokalnej strefie IANA
 * na potrzeby interaktywnego wykresu liniowego 24h (Etap 8).
 */
export function buildHourlyDaySeries(
  events: LearningActivityEvent[],
  dateKey: string,
  timeZone?: string
): HourlyDaySeries {
  const tz = timeZone || getUserTimeZone();
  const buckets: HourlyDayBucket[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    seconds: 0,
    minutes: 0,
    activitiesCount: 0,
    activitySummary: 'Brak aktywności',
    modules: { quiz: 0, flashcard: 0, tutor: 0, chat: 0, other: 0 }
  }));

  for (const ev of events || []) {
    if (!ev || !ev.timestamp) continue;
    const evDate = new Date(ev.timestamp);
    if (Number.isNaN(evDate.getTime())) continue;
    if (formatLocalDateKey(evDate, tz) !== dateKey) continue;

    const secs = Math.max(
      0,
      ev.durationSeconds !== undefined
        ? Math.round(ev.durationSeconds)
        : Math.round((ev.durationMinutes || 0) * 60)
    );
    const isInterruptedEmpty = Boolean(ev.details?.interrupted) && secs <= 0;
    if (isInterruptedEmpty) continue;

    const hour = Math.max(0, Math.min(23, getHourInTimeZone(evDate, tz)));
    const bucket = buckets[hour];
    const isNestedInsideTutor = ev.type !== 'tutor' && Boolean(ev.linkedTutorSessionId);
    if (!isNestedInsideTutor) {
      bucket.seconds += secs;
    }

    const isPerCardClick =
      ev.type === 'flashcard' && !ev.details?.isSessionSummary && (secs <= 0 || Boolean(ev.details?.cardId));
    if (!isPerCardClick) {
      bucket.activitiesCount += 1;
    }

    if (ev.type === 'quiz') bucket.modules.quiz += 1;
    else if (ev.type === 'flashcard') bucket.modules.flashcard += 1;
    else if (ev.type === 'tutor') bucket.modules.tutor += 1;
    else if (ev.type === 'chat') bucket.modules.chat += 1;
    else bucket.modules.other += 1;
  }

  let totalSeconds = 0;
  let totalActivitiesCount = 0;
  let peakHour: number | null = null;
  let peakSeconds = 0;

  for (const bucket of buckets) {
    bucket.minutes = Number((bucket.seconds / 60).toFixed(1));
    totalSeconds += bucket.seconds;
    totalActivitiesCount += bucket.activitiesCount;
    if (bucket.seconds > peakSeconds) {
      peakSeconds = bucket.seconds;
      peakHour = bucket.hour;
    }

    const activeLabels: string[] = [];
    if (bucket.modules.tutor > 0) activeLabels.push(`Tutor Maya (${bucket.modules.tutor})`);
    if (bucket.modules.quiz > 0) activeLabels.push(`Quizy (${bucket.modules.quiz})`);
    if (bucket.modules.flashcard > 0) activeLabels.push(`Fiszki (${bucket.modules.flashcard})`);
    if (bucket.modules.chat > 0) activeLabels.push(`Czat (${bucket.modules.chat})`);
    if (bucket.modules.other > 0) activeLabels.push(`Nauka (${bucket.modules.other})`);
    bucket.activitySummary = activeLabels.length > 0 ? activeLabels.join(' • ') : 'Brak aktywności';
  }

  return {
    dateKey,
    totalSeconds,
    totalActivitiesCount,
    peakHour,
    peakSeconds,
    buckets
  };
}

export interface SyncableActivityRecord {
  id: string;
  type: string;
  timestamp: string;
  durationMinutes?: number;
  durationSeconds?: number;
  subject?: string;
  topic?: string;
  score?: number;
  source?: string;
  linkedTutorSessionId?: string;
  details?: Record<string, any>;
}

/**
 * Scala i deduplikuje zdarzenia z dziennika ActivityService (lokalne + chmura),
 * zachowując najnowszą i najpełniejszą wersję checkpointów oraz sesji bez zmiany ID konta.
 */
export function mergeVerifiedActivityEngineEvents<T extends SyncableActivityRecord>(
  localEvents: T[],
  remoteEvents: T[],
  limit: number = 3000
): T[] {
  const combined = [...(remoteEvents || []), ...(localEvents || [])];
  const seenIds = new Set<string>();
  const seenLiveSessions = new Set<string>();
  const seenTutorSessions = new Set<string>();
  const seenQuizCompleted = new Set<string>();
  const seenFlashcardCompleted = new Set<string>();
  const verified: T[] = [];

  const maxAllowedFutureMs = Date.now() + 5 * 60 * 1000;

  combined.sort((a, b) => {
    const tA = a?.timestamp ? new Date(a.timestamp).getTime() : 0;
    const tB = b?.timestamp ? new Date(b.timestamp).getTime() : 0;
    if (tB !== tA) return tB - tA;
    const finA = a?.details?.isFinal ? 1 : 0;
    const finB = b?.details?.isFinal ? 1 : 0;
    if (finB !== finA) return finB - finA;
    return (Number(b?.durationSeconds) || 0) - (Number(a?.durationSeconds) || 0);
  });

  for (const raw of combined) {
    if (!raw || typeof raw !== 'object' || !raw.type || !raw.timestamp) continue;
    const ms = new Date(raw.timestamp).getTime();
    if (Number.isNaN(ms) || ms > maxAllowedFutureMs) continue;

    if (raw.id && seenIds.has(raw.id)) continue;

    const liveSessionId = raw.details?.liveSessionId;
    if (liveSessionId) {
      const liveKey = `${raw.type}:${liveSessionId}`;
      if (seenLiveSessions.has(liveKey)) continue;
      seenLiveSessions.add(liveKey);
    }

    const tutorSessionId = raw.linkedTutorSessionId || raw.details?.sessionId;
    if (raw.type === 'TUTOR_SESSION_COMPLETED' && tutorSessionId) {
      if (seenTutorSessions.has(tutorSessionId)) continue;
      seenTutorSessions.add(tutorSessionId);
    } else if (raw.type === 'QUIZ_COMPLETED' && raw.details?.quizId) {
      if (seenQuizCompleted.has(raw.details.quizId)) continue;
      seenQuizCompleted.add(raw.details.quizId);
    } else if (raw.type === 'FLASHCARD_SESSION_COMPLETED' && raw.details?.sessionId) {
      if (seenFlashcardCompleted.has(raw.details.sessionId)) continue;
      seenFlashcardCompleted.add(raw.details.sessionId);
    }

    if (raw.id) seenIds.add(raw.id);

    verified.push({
      ...raw,
      id: raw.id || `act-sync-${ms}-${verified.length}`
    });

    if (verified.length >= limit) break;
  }

  return verified;
}

/**
 * Scala payload synchronizacji użytkownika po stronie backendu bez naruszania User ID
 * oraz z ochroną przed utratą zdalnych zdarzeń przy pustym kliencie.
 */
export function mergeUserCloudSyncPayload(
  currentUserId: string,
  existing: Record<string, any> | undefined | null,
  body: Record<string, any> | undefined | null,
  nowIso: string = new Date().toISOString(),
  options?: {
    deviceId?: string;
    nextRevision?: number;
    outConflicts?: SyncConflictRecord[];
  }
): Record<string, any> {
  const safeExisting = existing && typeof existing === 'object' ? existing : {};
  const safeBody = body && typeof body === 'object' ? { ...body } : {};

  const incomingDeletions: Record<string, string[]> =
    safeBody.deletions && typeof safeBody.deletions === 'object' && !Array.isArray(safeBody.deletions)
      ? safeBody.deletions
      : {};
  const clientBaseRev = Math.max(0, Number(safeBody.baseRevision || 0));
  const clientBaseColRevs: Record<string, number> =
    safeBody.baseCollectionRevisions &&
    typeof safeBody.baseCollectionRevisions === 'object' &&
    !Array.isArray(safeBody.baseCollectionRevisions)
      ? safeBody.baseCollectionRevisions
      : {};
  const existingColRevs: Record<string, number> =
    safeExisting.collectionRevisions && typeof safeExisting.collectionRevisions === 'object'
      ? safeExisting.collectionRevisions
      : {};

  // Ochrona tożsamości konta i metadanych synchronizacji przed nadpisaniem przez klienta
  delete safeBody.id;
  delete safeBody.accountId;
  delete safeBody.userId;
  delete safeBody.uniqueStudentId;
  delete safeBody.email;
  delete safeBody.role;
  delete safeBody.schemaVersion;
  delete safeBody.revision;
  delete safeBody.baseRevision;
  delete safeBody.baseCollectionRevisions;
  delete safeBody.collectionRevisions;
  delete safeBody.deletions;
  delete safeBody.mutationId;
  delete safeBody.tombstones;
  delete safeBody.appliedMutations;

  const targetRevision =
    typeof options?.nextRevision === 'number' && options.nextRevision > 0
      ? options.nextRevision
      : Math.max(1, Number(safeExisting.revision || 0)) + 1;

  const nextTombstones = applyDeletionsToTombstones(
    safeExisting.tombstones as Record<string, AccountTombstoneEntry[]> | undefined,
    incomingDeletions,
    targetRevision,
    nowIso,
    options?.deviceId
  );

  const has = (k: string) => Object.prototype.hasOwnProperty.call(safeBody, k);
  const hasDeletion = (k: string) => Array.isArray(incomingDeletions[k]) && incomingDeletions[k].length > 0;

  const getColBaseRev = (col: string): number => {
    const val = clientBaseColRevs[col];
    return typeof val === 'number' && Number.isFinite(val) ? Math.max(0, val) : clientBaseRev;
  };
  const isConcurrentConflict = (col: string): boolean => {
    const serverColRev = Number(existingColRevs[col] || 0);
    if (serverColRev <= 0) return false;
    const baseColRev = getColBaseRev(col);
    const conflict = baseColRev < serverColRev;
    if (conflict && (has(col) || hasDeletion(col)) && Array.isArray(options?.outConflicts)) {
      options.outConflicts.push({
        collection: col,
        strategy: 'server_revision_reconciled',
        serverCollectionRev: serverColRev,
        clientBaseColRev: baseColRev
      });
    }
    return conflict;
  };

  const deletedFor = (
    col: string,
    incomingItems: any[] | undefined | null,
    getId?: (item: any) => string,
    getTs?: (item: any) => number
  ): Set<string> =>
    resolveDeletedIdsForCollection(
      incomingItems,
      nextTombstones[col],
      getColBaseRev(col),
      incomingDeletions[col],
      getId,
      getTs
    );

  const existingStats = Array.isArray(safeExisting.statisticsEvents) ? safeExisting.statisticsEvents : [];
  const incomingStats = Array.isArray(safeBody.statisticsEvents) ? safeBody.statisticsEvents : [];
  const statsDeleted = deletedFor('statisticsEvents', incomingStats);
  const verifiedStatsEvents = mergeVerifiedActivityEvents(
    incomingStats.filter((e: any) => !e?.id || !statsDeleted.has(String(e.id))),
    existingStats.filter((e: any) => !e?.id || !statsDeleted.has(String(e.id))),
    2000
  );

  const existingActivity = Array.isArray(safeExisting.activity) ? safeExisting.activity : [];
  const incomingActivity = Array.isArray(safeBody.activity) ? safeBody.activity : [];
  const activityDeleted = deletedFor('activity', incomingActivity);
  const verifiedActivity = mergeVerifiedActivityEngineEvents(
    incomingActivity.filter((e: any) => !e?.id || !activityDeleted.has(String(e.id))),
    existingActivity.filter((e: any) => !e?.id || !activityDeleted.has(String(e.id))),
    3000
  );

  const existingPlans = Array.isArray(safeExisting.learningPlans) ? safeExisting.learningPlans : [];
  const incomingPlans = Array.isArray(safeBody.learningPlans) ? safeBody.learningPlans : [];
  const plansConflict = isConcurrentConflict('learningPlans');
  const plansDeleted = deletedFor('learningPlans', incomingPlans);
  const verifiedPlans = mergeLearningPlans(incomingPlans, existingPlans, {
    deletedIds: plansDeleted,
    preferServerOnConflict: plansConflict
  });

  const merged: Record<string, any> = {
    ...safeExisting,
    ...stripDeviceLocalSettings(safeBody),
    userId: currentUserId,
    statisticsEvents: verifiedStatsEvents,
    activity: verifiedActivity,
    learningPlans: verifiedPlans,
    tombstones: nextTombstones
  };

  if (safeExisting.subjectProficiency && !has('subjectProficiency')) {
    merged.subjectProficiency = safeExisting.subjectProficiency;
  }
  if (safeExisting.languageProficiency && !has('languageProficiency')) {
    merged.languageProficiency = safeExisting.languageProficiency;
  }
  if (Array.isArray(safeExisting.learningEvents) && !has('learningEvents')) {
    merged.learningEvents = safeExisting.learningEvents;
  }

  if (has('profile')) {
    merged.profile = mergeAccountProfiles(safeBody.profile, safeExisting.profile, {
      preferServerOnConflict: isConcurrentConflict('profile')
    });
  }
  if (has('conversations') || hasDeletion('conversations')) {
    const incomingConvs = has('conversations') ? safeBody.conversations : [];
    merged.conversations = mergeConversations(incomingConvs, safeExisting.conversations, {
      deletedIds: deletedFor('conversations', incomingConvs),
      preferServerOnConflict: isConcurrentConflict('conversations')
    });
  }
  if (has('flashcardCategories') || hasDeletion('flashcardCategories')) {
    const incomingCats = has('flashcardCategories') ? safeBody.flashcardCategories : [];
    merged.flashcardCategories = mergeFlashcardCategories(incomingCats, safeExisting.flashcardCategories, {
      deletedIds: deletedFor('flashcardCategories', incomingCats),
      preferServerOnConflict: isConcurrentConflict('flashcardCategories')
    });
  }
  if (has('flashcards') || hasDeletion('flashcards')) {
    const incomingDecks = has('flashcards') ? safeBody.flashcards : [];
    merged.flashcards = mergeFlashcardDecks(incomingDecks, safeExisting.flashcards, {
      deletedIds: deletedFor('flashcards', incomingDecks),
      preferServerOnConflict: isConcurrentConflict('flashcards')
    });
  }
  if (has('quizzes') || hasDeletion('quizzes')) {
    const incomingQuizzes = has('quizzes') ? safeBody.quizzes : [];
    merged.quizzes = mergeQuizzes(incomingQuizzes, safeExisting.quizzes, {
      deletedIds: deletedFor('quizzes', incomingQuizzes),
      preferServerOnConflict: isConcurrentConflict('quizzes')
    });
  }
  if (has('goals') || hasDeletion('goals')) {
    const incomingGoals = has('goals') ? safeBody.goals : [];
    merged.goals = mergeCollectionById(incomingGoals, safeExisting.goals, {
      deletedIds: deletedFor('goals', incomingGoals),
      preferServerOnConflict: isConcurrentConflict('goals')
    });
  }
  if (has('progress')) {
    merged.progress = mergeAccountProgress(safeBody.progress, safeExisting.progress);
  }
  if (has('mistakes') || hasDeletion('mistakes')) {
    const incomingMistakes = has('mistakes') ? safeBody.mistakes : [];
    merged.mistakes = mergeMistakes(incomingMistakes, safeExisting.mistakes, {
      deletedIds: deletedFor('mistakes', incomingMistakes),
      preferServerOnConflict: isConcurrentConflict('mistakes')
    });
  }
  if (has('memories') || hasDeletion('memories')) {
    const incomingMemories = has('memories') ? safeBody.memories : [];
    merged.memories = mergeCollectionById(incomingMemories, safeExisting.memories, {
      deletedIds: deletedFor('memories', incomingMemories),
      preferServerOnConflict: isConcurrentConflict('memories')
    });
  }
  if (has('memorySettings') && safeBody.memorySettings && typeof safeBody.memorySettings === 'object') {
    const conflict = isConcurrentConflict('memorySettings');
    merged.memorySettings = conflict && safeExisting.memorySettings
      ? { ...safeExisting.memorySettings }
      : {
          enabled:
            safeBody.memorySettings.enabled !== undefined
              ? Boolean(safeBody.memorySettings.enabled)
              : safeExisting.memorySettings?.enabled !== false,
          autoSaveEnabled:
            safeBody.memorySettings.autoSaveEnabled !== undefined
              ? Boolean(safeBody.memorySettings.autoSaveEnabled)
              : safeExisting.memorySettings?.autoSaveEnabled !== false
        };
  }
  if (has('learningPreferences')) {
    merged.learningPreferences = mergeLearningPreferences(
      safeBody.learningPreferences,
      safeExisting.learningPreferences,
      { preferServerOnConflict: isConcurrentConflict('learningPreferences') }
    );
  }
  if (has('customSubjects') || hasDeletion('customSubjects')) {
    const incomingSubj = has('customSubjects') ? safeBody.customSubjects : [];
    const subjConflict = isConcurrentConflict('customSubjects');
    const deletedSubj = resolveDeletedIdsForCollection(
      (Array.isArray(incomingSubj) ? incomingSubj : []).map((s: any) => ({ id: String(s || '').trim().toLowerCase() })),
      nextTombstones.customSubjects,
      getColBaseRev('customSubjects'),
      (incomingDeletions.customSubjects || []).map((s) => String(s || '').trim().toLowerCase())
    );
    merged.customSubjects = mergeUniqueStrings(incomingSubj, safeExisting.customSubjects, deletedSubj);
    if (subjConflict && has('customSubjects') && Array.isArray(safeExisting.customSubjects)) {
      // Usuń także usunięte tematy ze zbioru wynikowego
      merged.customSubjects = merged.customSubjects.filter((s: string) => !deletedSubj.has(s.toLowerCase()));
    }
  }
  if (has('difficulty')) {
    merged.difficulty = mergeDifficultyRecords(safeBody.difficulty, safeExisting.difficulty);
  }
  if (has('tutorSession')) {
    merged.tutorSession = mergeTutorSession(safeBody.tutorSession, safeExisting.tutorSession, {
      preferServerOnConflict: isConcurrentConflict('tutorSession')
    });
  }
  if (has('helpHistory') || hasDeletion('helpHistory')) {
    const incomingHelp = has('helpHistory') ? safeBody.helpHistory : [];
    merged.helpHistory = mergeHelpHistory(incomingHelp, safeExisting.helpHistory, {
      deletedIds: deletedFor('helpHistory', incomingHelp, (i) => String(i?.id || i?.assistanceId || i?.guide?.id || '')),
      preferServerOnConflict: isConcurrentConflict('helpHistory')
    });
  }
  if (has('supportRecords') || hasDeletion('supportRecords')) {
    const incomingSup = has('supportRecords') ? safeBody.supportRecords : [];
    merged.supportRecords = mergeSupportHistory(incomingSup, safeExisting.supportRecords, {
      deletedIds: deletedFor('supportRecords', incomingSup, (i) => String(i?.id || i?.diagnosis?.id || i?.diagnosticId || '')),
      preferServerOnConflict: isConcurrentConflict('supportRecords')
    });
  }
  if (has('notifications') || hasDeletion('notifications')) {
    const incomingNotif = has('notifications') ? safeBody.notifications : [];
    merged.notifications = mergeNotifications(incomingNotif, safeExisting.notifications, {
      deletedIds: deletedFor('notifications', incomingNotif),
      preferServerOnConflict: isConcurrentConflict('notifications')
    });
  }

  const totalVerifiedSeconds = verifiedStatsEvents.reduce((sum: number, ev: any) => {
    const isNested = ev.type !== 'tutor' && Boolean(ev.linkedTutorSessionId);
    return sum + (isNested ? 0 : Math.max(0, Number(ev.durationSeconds) || 0));
  }, 0);

  merged.serverVerifiedStats = {
    verifiedEventsCount: verifiedStatsEvents.length,
    totalVerifiedSeconds,
    plansCount: verifiedPlans.length,
    verifiedAt: nowIso
  };
  merged.lastSyncedAt = nowIso;

  return merged;
}
