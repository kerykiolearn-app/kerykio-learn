import type { LearningActivityEvent, DayActivitySummary, UserStatistics } from '../types/index.ts';
import { authService } from './authService.ts';
import { learningPlanService, isPlanCompleted } from './learningPlanService.ts';
import {
  getUserTimeZone,
  formatLocalDateKey,
  getHourInTimeZone,
  getDayOfWeekInTimeZone,
  shiftLocalDateKey,
  countDaysInclusive,
  isDateKeyInRange,
  isTimestampInDateRange,
  buildStudyTimeBreakdown,
  buildStudyPlanTimeComparison,
  mergeVerifiedActivityEvents
} from '../utils/statisticsRange.ts';
import {
  canPersistUserData,
  isNonPersonalizedMode,
  registerNonPersonalizedResetHandler
} from './modeIsolation.ts';
import { safeSetLocalStorageItem } from '../utils/storageQuota.ts';

let _ecosystemService: any = null;
let _ecoNotifyTimer: ReturnType<typeof setTimeout> | null = null;

export function registerStatisticsEcosystem(eco: any) {
  _ecosystemService = eco;
  statisticsService.invalidateCache();
  try {
    eco.subscribe(() => {
      statisticsService.invalidateCache();
      if (_ecoNotifyTimer !== null) {
        clearTimeout(_ecoNotifyTimer);
      }
      _ecoNotifyTimer = setTimeout(() => {
        _ecoNotifyTimer = null;
        statisticsService.notifyListeners();
      }, 0);
    });
  } catch {}
}

const STORAGE_EVENTS_KEY = 'kerykio_learn_stats_events_v2';

type StatsListener = (stats?: UserStatistics) => void;

class StatisticsService {
  private events: LearningActivityEvent[] = [];
  private listeners: Set<StatsListener> = new Set();
  private isLoaded = false;
  private loadedStorageKey: string | null = null;
  private activeOverrideKey: string | null = null;
  private cachedStats: UserStatistics | null = null;
  private cachedTimeMetrics: {
    today: number;
    week: number;
    month: number;
    total: number;
    todayMinutes: number;
    thisWeekMinutes: number;
    thisMonthMinutes: number;
    totalMinutes: number;
  } | null = null;
  private cachedDailySummaries: Record<string, DayActivitySummary> | null = null;
  private cachedRangeStats = new Map<string, UserStatistics>();
  private cachedRangeEvents = new Map<string, LearningActivityEvent[]>();

  constructor() {
    // Leniwe ładowanie z localStorage — dane są wczytywane i sanityzowane dopiero przy pierwszym użyciu lub subskrypcji
    registerNonPersonalizedResetHandler(() => {
      this.events = [];
      this.isLoaded = true;
      this.loadedStorageKey = '__non_personalized__';
      this.invalidateCache();
      this.notifyListeners();
    });
    authService.registerResetHandler(() => {
      this.reset();
    });
    authService.subscribe((account) => {
      this.reloadForUser(account && !account.isGuest ? account.id : undefined);
    });
    learningPlanService.subscribe(() => {
      this.invalidateCache();
      this.notifyListeners();
    });
  }

  public invalidateCache(): void {
    this.cachedStats = null;
    this.cachedTimeMetrics = null;
    this.cachedDailySummaries = null;
    this.cachedRangeStats.clear();
    this.cachedRangeEvents.clear();
  }

  public notifyListeners() {
    this.invalidateCache();
    if (this.listeners.size === 0) {
      return;
    }
    const currentStats = this.getStatistics();
    this.listeners.forEach((fn) => {
      try { fn(currentStats); } catch {}
    });
  }

  public getStorageKey(): string {
    try {
      const acc = authService.getCurrentAccount();
      if (acc && !acc.isGuest && acc.id) {
        return `kerykio_user_${acc.id}_stats_events_v3`;
      }
    } catch {}
    return 'kerykio_guest_stats_events_v3';
  }

  private ensureLoaded(explicitUserId?: string): void {
    if (isNonPersonalizedMode()) {
      this.events = [];
      this.isLoaded = true;
      this.loadedStorageKey = '__non_personalized__';
      return;
    }
    const storage = typeof globalThis !== 'undefined' ? (globalThis as any).localStorage : null;
    if (!storage) return;
    const key = explicitUserId
      ? `kerykio_user_${explicitUserId}_stats_events_v3`
      : (this.activeOverrideKey || this.getStorageKey());
    if (this.isLoaded && this.loadedStorageKey === key) {
      return;
    }
    try {
      const saved = storage.getItem(key);
      if (saved) {
        this.events = JSON.parse(saved);
      } else {
        const legacy = storage.getItem(STORAGE_EVENTS_KEY);
        if (legacy && (!explicitUserId && !this.activeOverrideKey || key === 'kerykio_guest_stats_events_v3')) {
          this.events = JSON.parse(legacy);
        } else {
          this.events = [];
        }
      }
    } catch (e) {
      console.warn('Błąd wczytywania zdarzeń statystyk:', e);
      this.events = [];
    }
    this.isLoaded = true;
    this.loadedStorageKey = key;
    this.sanitizeEvents();
  }

  public reloadForUser(userId?: string) {
    this.invalidateCache();
    this.events = [];
    this.isLoaded = false;
    this.loadedStorageKey = null;
    this.activeOverrideKey = userId ? `kerykio_user_${userId}_stats_events_v3` : null;
    if (isNonPersonalizedMode()) {
      this.events = [];
      this.isLoaded = true;
      this.loadedStorageKey = '__non_personalized__';
      this.notifyListeners();
      return;
    }
    if (userId !== undefined || this.listeners.size > 0) {
      this.ensureLoaded(userId);
      this.notifyListeners();
    }
  }

  /**
   * Czyszczenie i sanityzacja zdarzeń:
   * - Usuwa zduplikowane rekordy z tym samym sessionId (np. zapisywane wielokrotnie podczas jednej sesji Tutora)
   * - Koryguje nierealistyczne czasy (> 90 min na pojedynczą sesję Tutora, > 30 min na quiz)
   * - Zapewnia spójność i rzeczywiste czasy nauki
   */
  public sanitizeEvents(inputEvents?: LearningActivityEvent[]): LearningActivityEvent[] {
    const target = inputEvents || this.events;
    if (!target || target.length === 0) return [];

    const seenTutorSessions = new Set<string>();
    const seenQuizSessions = new Set<string>();
    const seenFlashcardSessions = new Set<string>();
    const seenLiveSessions = new Set<string>();
    const sanitized: LearningActivityEvent[] = [];
    let mutated = false;

    for (const ev of target) {
      if (!ev || (ev.timestamp && Number.isNaN(new Date(ev.timestamp).getTime()))) {
        mutated = true;
        continue;
      }
      const sessionId = ev.linkedTutorSessionId || ev.details?.sessionId || (ev as any).sessionId;
      const quizId = ev.details?.quizId || ev.details?.sessionId || (ev as any).sessionId;
      const liveSessionId = ev.details?.liveSessionId;

      if (liveSessionId) {
        const liveKey = `${ev.type}:${liveSessionId}`;
        if (seenLiveSessions.has(liveKey)) {
          mutated = true;
          continue;
        }
        seenLiveSessions.add(liveKey);
      }

      if (ev.type === 'tutor' && sessionId) {
        if (seenTutorSessions.has(sessionId)) {
          // Pomijamy zduplikowany rekord tej samej sesji tutora
          mutated = true;
          continue;
        }
        seenTutorSessions.add(sessionId);
        // Ograniczamy nierealistyczny czas pojedynczej sesji tutora do max 90 minut (5400s)
        const cappedSecs = Math.min(Math.max(0, ev.durationSeconds ?? Math.round((ev.durationMinutes || 0) * 60)), 5400);
        const cappedMins = Number((cappedSecs / 60).toFixed(2));
        if (ev.durationSeconds !== cappedSecs || ev.durationMinutes !== cappedMins) {
          mutated = true;
        }
        ev.durationSeconds = cappedSecs;
        ev.durationMinutes = cappedMins;
      } else if (ev.type === 'quiz' && quizId) {
        if (seenQuizSessions.has(quizId)) {
          mutated = true;
          continue;
        }
        seenQuizSessions.add(quizId);
        const cappedSecs = Math.min(Math.max(0, ev.durationSeconds ?? Math.round((ev.durationMinutes || 0) * 60)), 1800);
        const cappedMins = Number((cappedSecs / 60).toFixed(2));
        if (ev.durationSeconds !== cappedSecs || ev.durationMinutes !== cappedMins) {
          mutated = true;
        }
        ev.durationSeconds = cappedSecs;
        ev.durationMinutes = cappedMins;
      } else if (ev.type === 'flashcard' && ev.details?.isSessionSummary && ev.details?.sessionId) {
        if (seenFlashcardSessions.has(ev.details.sessionId)) {
          mutated = true;
          continue;
        }
        seenFlashcardSessions.add(ev.details.sessionId);
        const cappedSecs = Math.min(Math.max(0, ev.durationSeconds ?? Math.round((ev.durationMinutes || 0) * 60)), 3600);
        const cappedMins = Number((cappedSecs / 60).toFixed(2));
        if (ev.durationSeconds !== cappedSecs || ev.durationMinutes !== cappedMins) {
          mutated = true;
        }
        ev.durationSeconds = cappedSecs;
        ev.durationMinutes = cappedMins;
      } else if (ev.type === 'chat') {
        const cappedSecs = Math.min(Math.max(0, ev.durationSeconds ?? Math.round((ev.durationMinutes || 0) * 60)), 300);
        const cappedMins = Number((cappedSecs / 60).toFixed(2));
        if (ev.durationSeconds !== cappedSecs || ev.durationMinutes !== cappedMins) {
          mutated = true;
        }
        ev.durationSeconds = cappedSecs;
        ev.durationMinutes = cappedMins;
      } else if (ev.type === 'exercise') {
        const cappedSecs = Math.min(Math.max(0, ev.durationSeconds ?? Math.round((ev.durationMinutes || 0) * 60)), 7200);
        const cappedMins = Number((cappedSecs / 60).toFixed(2));
        if (ev.durationSeconds !== cappedSecs || ev.durationMinutes !== cappedMins) {
          mutated = true;
        }
        ev.durationSeconds = cappedSecs;
        ev.durationMinutes = cappedMins;
      }

      sanitized.push(ev);
    }

    if (!inputEvents) {
      this.events = sanitized;
      if (mutated) {
        this.invalidateCache();
        if (canPersistUserData()) {
          const storage = typeof globalThis !== 'undefined' ? (globalThis as any).localStorage : null;
          if (storage) {
            try {
              safeSetLocalStorageItem(this.getStorageKey(), JSON.stringify(this.events));
            } catch {}
          }
        }
      }
    }

    return sanitized;
  }

  public reset() {
    this.events = [];
    this.isLoaded = false;
    this.loadedStorageKey = null;
    this.activeOverrideKey = null;
    this.invalidateCache();
    const storage = typeof globalThis !== 'undefined' ? (globalThis as any).localStorage : null;
    if (storage) {
      try {
        storage.removeItem('kerykio_guest_stats_events_v3');
        storage.removeItem(STORAGE_EVENTS_KEY);
      } catch {}
    }
    this.notifyListeners();
  }

  public subscribe(listener: StatsListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.invalidateCache();
    if (canPersistUserData()) {
      const storage = typeof globalThis !== 'undefined' ? (globalThis as any).localStorage : null;
      if (storage) {
        try {
          safeSetLocalStorageItem(this.getStorageKey(), JSON.stringify(this.events));
        } catch (e) {
          console.warn('Błąd zapisu zdarzeń statystyk:', e);
        }
      }
    }
    this.notifyListeners();
  }

  public getTimeMetrics(): {
    today: number;
    week: number;
    month: number;
    total: number;
    todayMinutes: number;
    thisWeekMinutes: number;
    thisMonthMinutes: number;
    totalMinutes: number;
  } {
    this.ensureLoaded();
    if (this.cachedTimeMetrics) {
      return this.cachedTimeMetrics;
    }
    const stats = this.getStatistics();
    this.cachedTimeMetrics = {
      today: stats.todayMinutes,
      week: stats.thisWeekMinutes,
      month: stats.thisMonthMinutes,
      total: stats.totalStudyMinutes,
      todayMinutes: stats.todayMinutes,
      thisWeekMinutes: stats.thisWeekMinutes,
      thisMonthMinutes: stats.thisMonthMinutes,
      totalMinutes: stats.totalStudyMinutes
    };
    return this.cachedTimeMetrics;
  }

  /**
   * Zapis nowego zdarzenia aktywności z automatyczną deduplikacją po sessionId
   */
  public recordEvent(params: {
    type: LearningActivityEvent['type'];
    durationMinutes?: number;
    durationSeconds?: number;
    subject?: string;
    topic?: string;
    score?: number;
    source?: string;
    linkedTutorSessionId?: string;
    details?: Record<string, any>;
  }): LearningActivityEvent {
    let durSecs = 0;
    if (params.durationSeconds !== undefined) {
      durSecs = Math.max(0, Math.round(params.durationSeconds));
    } else if (params.durationMinutes !== undefined) {
      durSecs = Math.max(0, Math.round(params.durationMinutes * 60));
    }

    const durMins = params.durationMinutes !== undefined
      ? Math.max(0, Number(params.durationMinutes.toFixed(2)))
      : Number((durSecs / 60).toFixed(2));

    if (isNonPersonalizedMode()) {
      return {
        id: `temp-stat-${Date.now()}`,
        timestamp: new Date().toISOString(),
        type: params.type,
        durationMinutes: durMins,
        durationSeconds: durSecs,
        subject: params.subject?.trim(),
        topic: params.topic?.trim(),
        score: params.score !== undefined ? Math.round(params.score) : undefined,
        source: params.source,
        linkedTutorSessionId: params.linkedTutorSessionId,
        details: params.details
      };
    }

    this.ensureLoaded();

    const targetSessionId = params.linkedTutorSessionId || params.details?.sessionId;
    const liveSessionId = params.details?.liveSessionId;

    // Deduplikacja sesji Tutora: jeśli istnieje już zdarzenie dla tej sesji, aktualizujemy je
    if (params.type === 'tutor' && targetSessionId) {
      const existingIdx = this.events.findIndex(
        (e) => e.type === 'tutor' && (e.linkedTutorSessionId === targetSessionId || e.details?.sessionId === targetSessionId)
      );
      if (existingIdx >= 0) {
        const existing = this.events[existingIdx];
        const nextSecs = Math.max(existing.durationSeconds || 0, durSecs);
        existing.durationSeconds = nextSecs;
        existing.durationMinutes = Number((nextSecs / 60).toFixed(2));
        if (params.subject) existing.subject = params.subject.trim();
        if (params.topic) existing.topic = params.topic.trim();
        if (params.details) existing.details = { ...existing.details, ...params.details };
        this.notify();
        return existing;
      }
    }

    // Deduplikacja quizu z tym samym identyfikatorem
    const targetQuizId = params.details?.quizId;
    if (params.type === 'quiz' && targetQuizId) {
      const existingQuizIdx = this.events.findIndex(
        (e) => e.type === 'quiz' && e.details?.quizId === targetQuizId
      );
      if (existingQuizIdx >= 0) {
        const existing = this.events[existingQuizIdx];
        const nextSecs = Math.max(existing.durationSeconds || 0, durSecs);
        existing.durationSeconds = nextSecs;
        existing.durationMinutes = Number((nextSecs / 60).toFixed(2));
        if (params.score !== undefined) existing.score = Math.round(params.score);
        if (params.subject) existing.subject = params.subject.trim();
        if (params.topic) existing.topic = params.topic.trim();
        if (params.details) existing.details = { ...existing.details, ...params.details };
        this.notify();
        return existing;
      }
    }

    // Deduplikacja podsumowań sesji fiszek (checkpoint -> final)
    if (params.type === 'flashcard' && params.details?.isSessionSummary && params.details?.sessionId) {
      const existingFcIdx = this.events.findIndex(
        (e) =>
          e.type === 'flashcard' &&
          e.details?.isSessionSummary &&
          e.details?.sessionId === params.details?.sessionId
      );
      if (existingFcIdx >= 0) {
        const existing = this.events[existingFcIdx];
        const nextSecs = Math.max(existing.durationSeconds || 0, durSecs);
        existing.durationSeconds = nextSecs;
        existing.durationMinutes = Number((nextSecs / 60).toFixed(2));
        if (params.subject) existing.subject = params.subject.trim();
        if (params.topic) existing.topic = params.topic.trim();
        if (params.details) existing.details = { ...existing.details, ...params.details };
        this.notify();
        return existing;
      }
    }

    // Ogólna deduplikacja checkpointów bieżącej sesji nauki (np. Nauka / Czat / Plan)
    if (liveSessionId) {
      const existingLiveIdx = this.events.findIndex(
        (e) => e.type === params.type && e.details?.liveSessionId === liveSessionId
      );
      if (existingLiveIdx >= 0) {
        const existing = this.events[existingLiveIdx];
        const nextSecs = Math.max(existing.durationSeconds || 0, durSecs);
        existing.durationSeconds = nextSecs;
        existing.durationMinutes = Number((nextSecs / 60).toFixed(2));
        if (params.score !== undefined) existing.score = Math.round(params.score);
        if (params.subject) existing.subject = params.subject.trim();
        if (params.topic) existing.topic = params.topic.trim();
        if (params.details) existing.details = { ...existing.details, ...params.details };
        this.notify();
        return existing;
      }
    }

    const newEvent: LearningActivityEvent = {
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(), // Zawsze ISO UTC
      type: params.type,
      durationMinutes: durMins,
      durationSeconds: durSecs,
      subject: params.subject?.trim(),
      topic: params.topic?.trim(),
      score: params.score !== undefined ? Math.round(params.score) : undefined,
      source: params.source,
      linkedTutorSessionId: params.linkedTutorSessionId,
      details: params.details
    };

    this.events.unshift(newEvent);
    // Limit historii zdarzeń do 2000 najnowszych
    if (this.events.length > 2000) {
      this.events = this.events.slice(0, 2000);
    }
    this.notify();
    return newEvent;
  }

  public getEvents(): LearningActivityEvent[] {
    this.ensureLoaded();
    return [...this.events];
  }

  /**
   * Scala zdarzenia pobrane z backendu z lokalnymi (z pełną weryfikacją i deduplikacją).
   */
  public mergeRemoteEvents(remoteEvents: LearningActivityEvent[]): LearningActivityEvent[] {
    this.ensureLoaded();
    const merged = mergeVerifiedActivityEvents(this.events, remoteEvents, 2000);
    const changed =
      merged.length !== this.events.length ||
      merged.some((ev, i) => ev.id !== this.events[i]?.id || ev.durationSeconds !== this.events[i]?.durationSeconds);
    if (changed) {
      this.events = merged;
      this.notify();
    }
    return [...this.events];
  }

  /** Zwraca zdarzenia mieszczące się w opcjonalnym zakresie dat lokalnych YYYY-MM-DD (włącznie). */
  public getEventsForRange(range?: { startDate: string; endDate: string }): LearningActivityEvent[] {
    this.ensureLoaded();
    if (!range) return this.getEvents();
    const timeZone = getUserTimeZone();
    const cacheKey = `${range.startDate}|${range.endDate}|${timeZone}`;
    const cached = this.cachedRangeEvents.get(cacheKey);
    if (cached) {
      return [...cached];
    }
    const filtered = this.events.filter((ev) => {
      const evDate = new Date(ev.timestamp);
      if (Number.isNaN(evDate.getTime())) return false;
      const dateKey = formatLocalDateKey(evDate, timeZone);
      return isDateKeyInRange(dateKey, range.startDate, range.endDate);
    });
    this.cachedRangeEvents.set(cacheKey, filtered);
    return [...filtered];
  }

  /**
   * Zwraca pełne statystyki w opcjonalnym globalnym zakresie dat (YYYY-MM-DD włącznie).
   */
  public getStatisticsForRange(range?: { startDate: string; endDate: string }): UserStatistics {
    this.ensureLoaded();
    if (!range) {
      return this.getStatistics();
    }
    const cacheKey = `${range.startDate}|${range.endDate}|${getUserTimeZone()}`;
    const cached = this.cachedRangeStats.get(cacheKey);
    if (cached) {
      return cached;
    }
    const computed = this.computeStatistics(range);
    this.cachedRangeStats.set(cacheKey, computed);
    return computed;
  }

  /**
   * Obliczenie pełnych, prawdziwych statystyk użytkownika
   * z uwzględnieniem lokalnej strefy czasowej IANA, serii dni (streaks)
   * oraz ochrony przed podwójnym liczeniem czasu dla aktywności w trakcie sesji Tutora.
   */
  public getStatistics(): UserStatistics {
    this.ensureLoaded();
    if (this.cachedStats) {
      return this.cachedStats;
    }
    const statsResult = this.computeStatistics();
    this.cachedStats = statsResult;
    return statsResult;
  }

  private computeStatistics(range?: { startDate: string; endDate: string }): UserStatistics {
    const timeZone = getUserTimeZone();
    const now = new Date();
    const todayStr = formatLocalDateKey(now, timeZone);

    // Wczorajsza data w lokalnej strefie (do sprawdzania ciągłości serii)
    const yesterdayDate = new Date(now);
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterdayStr = formatLocalDateKey(yesterdayDate, timeZone);

    // Początek bieżącego tygodnia (poniedziałek) i miesiąca w lokalnej strefie IANA
    const currentDayOfWeek = getDayOfWeekInTimeZone(now, timeZone);
    const mondayDateKey = shiftLocalDateKey(todayStr, -(currentDayOfWeek - 1));
    const currentMonthPrefix = todayStr.slice(0, 7);

    const targetEvents = range ? this.getEventsForRange(range) : this.events;

    let totalStudySeconds = 0;
    let todaySeconds = 0;
    let thisWeekSeconds = 0;
    let thisMonthSeconds = 0;

    let completedQuizzesCount = 0;
    let passedQuizzesCount = 0;
    let totalQuizzesTaken = 0;
    let quizScoreSum = 0;

    let flashcardsReviewedCount = 0;
    let flashcardsMasteredCount = 0;
    let flashcardsTotalSeconds = 0;
    let flashcardSessionsCount = 0;

    let tutorSessionsCount = 0;
    let tutorTotalSeconds = 0;

    let completedExercisesCount = 0;
    let educationalChatMinutes = 0;
    let educationalChatSeconds = 0;
    let educationalChatSessionsCount = 0;

    let totalSessionsCount = 0;
    let sessionDurationSecondsSum = 0;

    const activeDaysSet = new Set<string>();
    const weeklyActiveDaysSet = new Set<string>();

    const dayOfWeekDistribution: Record<number, number> = {
      1: 0, // Poniedziałek
      2: 0, // Wtorek
      3: 0, // Środa
      4: 0, // Czwartek
      5: 0, // Piątek
      6: 0, // Sobota
      7: 0  // Niedziela
    };
    const dayOfWeekSeconds: Record<number, number> = {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
      6: 0,
      7: 0
    };
    const calendarDateSeconds: Record<string, number> = {};

    const hourlyDistribution: Record<number, number> = {};
    const hourlySeconds: Record<number, number> = {};
    for (let h = 0; h < 24; h++) {
      hourlyDistribution[h] = 0;
      hourlySeconds[h] = 0;
    }

    // Sprawdzenie systematyczności bieżącego tygodnia oraz sum dla Dziś / Tygodnia (Pon–dziś) / Miesiąca
    // zawsze względem pełnej historii w lokalnej strefie IANA (bez podwójnego liczenia sesji zagnieżdżonych)
    this.events.forEach((ev) => {
      const evDate = new Date(ev.timestamp);
      if (Number.isNaN(evDate.getTime())) return;
      const evDateStr = formatLocalDateKey(evDate, timeZone);
      const secs = Math.max(0, ev.durationSeconds !== undefined ? ev.durationSeconds : Math.round((ev.durationMinutes || 0) * 60));
      const isNestedInsideTutor = ev.type !== 'tutor' && Boolean(ev.linkedTutorSessionId);
      const isInterruptedEmpty = Boolean(ev.details?.interrupted) && secs <= 0;
      if (!isInterruptedEmpty && evDateStr >= mondayDateKey && evDateStr <= todayStr) {
        weeklyActiveDaysSet.add(evDateStr);
      }
      if (!isNestedInsideTutor) {
        if (evDateStr === todayStr) {
          todaySeconds += secs;
        }
        if (evDateStr >= mondayDateKey && evDateStr <= todayStr) {
          thisWeekSeconds += secs;
        }
        if (evDateStr.startsWith(currentMonthPrefix) && evDateStr <= todayStr) {
          thisMonthSeconds += secs;
        }
      }
    });

    targetEvents.forEach((ev) => {
      const evDate = new Date(ev.timestamp);
      if (Number.isNaN(evDate.getTime())) return;
      const evDateStr = formatLocalDateKey(evDate, timeZone);
      const secs = Math.max(
        0,
        ev.durationSeconds !== undefined
          ? ev.durationSeconds
          : Math.round((ev.durationMinutes || 0) * 60)
      );
      const mins = Number((secs / 60).toFixed(2));

      // Ochrona przed podwójnym liczeniem:
      // Jeśli quiz lub fiszki były uruchomione podczas sesji Tutora (mają linkedTutorSessionId),
      // ich czas jest już zawarty w czasie sesji Tutora, więc nie sumujemy ich minut do łącznego czasu nauki!
      const isNestedInsideTutor = ev.type !== 'tutor' && Boolean(ev.linkedTutorSessionId);
      const isPerCardClick = ev.type === 'flashcard' && !ev.details?.isSessionSummary && (secs <= 0 || Boolean(ev.details?.cardId));
      const isInterruptedEmpty = Boolean(ev.details?.interrupted) && secs <= 0;
      const isAuthenticSession = !isNestedInsideTutor && !isPerCardClick && !isInterruptedEmpty && secs > 0;

      if (!isNestedInsideTutor) {
        totalStudySeconds += secs;

        // Dni tygodnia (1 = Pon, 7 = Ndz) oraz dokładny dzień kalendarzowy w sekundach
        const d = getDayOfWeekInTimeZone(evDate, timeZone);
        dayOfWeekSeconds[d] = (dayOfWeekSeconds[d] || 0) + secs;
        calendarDateSeconds[evDateStr] = (calendarDateSeconds[evDateStr] || 0) + secs;

        // Godziny (0-23) w lokalnej strefie IANA
        const h = getHourInTimeZone(evDate, timeZone);
        hourlySeconds[h] = (hourlySeconds[h] || 0) + secs;
      }

      if (isAuthenticSession) {
        totalSessionsCount += 1;
        sessionDurationSecondsSum += secs;
      }

      if (!isInterruptedEmpty) {
        activeDaysSet.add(evDateStr);
      }

      // Metryki ilościowe poszczególnych aktywności
      if (ev.type === 'quiz') {
        if (!isInterruptedEmpty) {
          totalQuizzesTaken += 1;
          if (ev.score !== undefined) {
            completedQuizzesCount += 1;
            quizScoreSum += ev.score;
            if (ev.score >= 70) {
              passedQuizzesCount += 1;
            }
          }
        }
      } else if (ev.type === 'flashcard') {
        flashcardsTotalSeconds += secs;
        if (ev.details?.isSessionSummary && !isInterruptedEmpty) {
          flashcardSessionsCount += 1;
        } else if (!ev.details?.isSessionSummary) {
          const count = typeof ev.details?.count === 'number' ? ev.details.count : 1;
          flashcardsReviewedCount += count;
          if (ev.details?.mastered === true || (typeof ev.details?.mastered === 'number' && ev.details.mastered > 0)) {
            flashcardsMasteredCount += typeof ev.details.mastered === 'number' ? ev.details.mastered : 1;
          }
        }
      } else if (ev.type === 'tutor') {
        if (!isInterruptedEmpty) {
          tutorSessionsCount += 1;
          tutorTotalSeconds += secs;
        }
      } else if (ev.type === 'exercise') {
        completedExercisesCount += 1;
      } else if (ev.type === 'chat') {
        educationalChatSessionsCount += 1;
        educationalChatMinutes += mins;
        educationalChatSeconds += secs;
      }
    });

    // 1. Obliczenie prawdziwych serii dni (currentStreak i longestStreak)
    let currentStreak = 0;
    if (activeDaysSet.has(todayStr) || activeDaysSet.has(yesterdayStr)) {
      const checkDate = new Date(now);
      if (!activeDaysSet.has(todayStr)) {
        checkDate.setDate(checkDate.getDate() - 1);
      }
      while (true) {
        const checkStr = formatLocalDateKey(checkDate, timeZone);
        if (activeDaysSet.has(checkStr)) {
          currentStreak += 1;
          checkDate.setDate(checkDate.getDate() - 1);
        } else {
          break;
        }
      }
    }

    const sortedDates = Array.from(activeDaysSet).sort();
    let longestStreak = 0;
    let tempStreak = 0;
    let prevDate: Date | null = null;

    for (const dStr of sortedDates) {
      const [y, m, d] = dStr.split('-').map(Number);
      const curDate = new Date(y, m - 1, d);
      if (!prevDate) {
        tempStreak = 1;
      } else {
        const diffDays = Math.round((curDate.getTime() - prevDate.getTime()) / (1000 * 3600 * 24));
        if (diffDays === 1) {
          tempStreak += 1;
        } else if (diffDays > 1) {
          tempStreak = 1;
        }
      }
      prevDate = curDate;
      if (tempStreak > longestStreak) {
        longestStreak = tempStreak;
      }
    }
    if (currentStreak > longestStreak) {
      longestStreak = currentStreak;
    }

    // Dzień o największej aktywności (liczony w sekundach, więc krótkie sesje <30s nie przepadają)
    const dayNames: Record<number, string> = {
      1: 'Poniedziałek',
      2: 'Wtorek',
      3: 'Środa',
      4: 'Czwartek',
      5: 'Piątek',
      6: 'Sobota',
      7: 'Niedziela'
    };
    let peakDayNum = 1;
    let bestStudyDaySeconds = 0;
    Object.entries(dayOfWeekSeconds).forEach(([dayStr, secs]) => {
      const dNum = Number(dayStr);
      dayOfWeekDistribution[dNum] = Math.round(secs / 60);
      if (secs > bestStudyDaySeconds) {
        bestStudyDaySeconds = secs;
        peakDayNum = dNum;
      }
    });
    for (let h = 0; h < 24; h++) {
      hourlyDistribution[h] = Math.round((hourlySeconds[h] || 0) / 60);
    }
    const peakStudyDay = bestStudyDaySeconds > 0 ? dayNames[peakDayNum] : undefined;

    let bestCalendarDate: string | undefined;
    let bestCalendarDateSeconds = 0;
    Object.entries(calendarDateSeconds).forEach(([dKey, secs]) => {
      if (secs > bestCalendarDateSeconds || (secs === bestCalendarDateSeconds && bestCalendarDate && dKey > bestCalendarDate)) {
        bestCalendarDateSeconds = secs;
        bestCalendarDate = dKey;
      }
    });

    const totalStudyMinutes = Math.round(totalStudySeconds / 60);
    const todayMinutes = Math.round(todaySeconds / 60);
    const thisWeekMinutes = Math.round(thisWeekSeconds / 60);
    const thisMonthMinutes = Math.round(thisMonthSeconds / 60);

    // Szczytowe godziny nauki (peak study time)
    // Zgodnie z wymaganiem: jeśli danych jest za mało (< 3 sesje lub < 30 min łącznie) -> „Brak wystarczających danych”
    let peakStudyHourRange: string = 'Brak wystarczających danych';
    const totalSessions = totalSessionsCount;

    if (totalSessions >= 3 && totalStudyMinutes >= 30) {
      let morningSecs = 0;   // 6 - 12
      let afternoonSecs = 0; // 12 - 18
      let eveningSecs = 0;   // 18 - 23
      let nightSecs = 0;     // 23 - 6

      Object.entries(hourlySeconds).forEach(([hStr, secs]) => {
        const h = Number(hStr);
        if (h >= 6 && h < 12) morningSecs += secs;
        else if (h >= 12 && h < 18) afternoonSecs += secs;
        else if (h >= 18 && h < 23) eveningSecs += secs;
        else nightSecs += secs;
      });

      const maxHourSlot = Math.max(morningSecs, afternoonSecs, eveningSecs, nightSecs);
      if (maxHourSlot > 0) {
        if (maxHourSlot === eveningSecs) peakStudyHourRange = 'Wieczór (18:00 – 23:00)';
        else if (maxHourSlot === afternoonSecs) peakStudyHourRange = 'Popołudnie (12:00 – 18:00)';
        else if (maxHourSlot === morningSecs) peakStudyHourRange = 'Poranek (06:00 – 12:00)';
        else peakStudyHourRange = 'Noc (23:00 – 06:00)';
      }
    }

    // SINGLE SOURCE OF TRUTH (Stage 6):
    // 1. Authoritative flashcards mastered from ecosystemService
    if (_ecosystemService) {
      try {
        const allCards = _ecosystemService.getAllCards();
        if (allCards && allCards.length > 0) {
          if (range) {
            const rangedMastered = allCards.filter(
              (c: any) =>
                c.status === 'mastered' &&
                isTimestampInDateRange(c.lastReviewed, range.startDate, range.endDate, timeZone)
            );
            flashcardsMasteredCount = Math.max(flashcardsMasteredCount, rangedMastered.length);
          } else {
            flashcardsMasteredCount = allCards.filter((c: any) => c.status === 'mastered').length;
          }
        }
      } catch (e) {
        console.warn('Błąd pobierania kart z ekosystemu w StatisticsService:', e);
      }
    }

    // 2. Authoritative quizzes, attempts, completion rate and average score from ecosystemService
    let quizAttemptsCount = totalQuizzesTaken;
    let quizCompletionRate: number | undefined =
      totalQuizzesTaken > 0
        ? Math.min(100, Math.round((completedQuizzesCount / totalQuizzesTaken) * 100))
        : undefined;

    if (_ecosystemService) {
      try {
        const allQuizzes = typeof _ecosystemService.getQuizzes === 'function'
          ? _ecosystemService.getQuizzes()
          : _ecosystemService.getCompletedQuizzes();

        if (allQuizzes && allQuizzes.length > 0) {
          const matchedAllQuizzes = range
            ? allQuizzes.filter((q: any) =>
                isTimestampInDateRange(q.completedAt || q.createdAt, range.startDate, range.endDate, timeZone)
              )
            : allQuizzes;
          const matchedCompleted = matchedAllQuizzes.filter((q: any) => q.status === 'completed');

          if (matchedAllQuizzes.length > 0) {
            quizAttemptsCount = Math.max(matchedAllQuizzes.length, totalQuizzesTaken);
            completedQuizzesCount = matchedCompleted.length;
            quizScoreSum = matchedCompleted.reduce(
              (acc: number, q: any) => acc + (typeof q.score === 'number' ? q.score : 0),
              0
            );
            quizCompletionRate = Math.min(100, Math.round((completedQuizzesCount / quizAttemptsCount) * 100));
          }
        }
      } catch (e) {
        console.warn('Błąd pobierania quizów z ekosystemu w StatisticsService:', e);
      }
    }

    // 3. Authoritative study plans from learningPlanService
    let completedPlansCount = 0;
    let completedPlanStepsCount = 0;
    let activePlansCount = 0;
    let plannedStudyMinutesTotal = 0;
    let completedStepsPlannedMinutesTotal = 0;
    let actualPlanStudySecondsTotal = 0;
    try {
      const plans = learningPlanService.getPlans();
      const matchedPlans = range
        ? plans.filter((p) =>
            isTimestampInDateRange(p.lastStudiedAt || p.updatedAt || p.createdAt, range.startDate, range.endDate, timeZone)
          )
        : plans;
      completedPlansCount = matchedPlans.filter((p) => isPlanCompleted(p)).length;
      completedPlanStepsCount = matchedPlans.reduce((acc: number, p: any) => acc + (p.completedSteps?.length || 0), 0);
      const planSummary = buildStudyPlanTimeComparison(matchedPlans, targetEvents);
      activePlansCount = planSummary.activePlansCount;
      plannedStudyMinutesTotal = planSummary.totalPlannedMinutes;
      completedStepsPlannedMinutesTotal = planSummary.completedPlannedMinutes;
      actualPlanStudySecondsTotal = planSummary.totalActualPlanSeconds;
    } catch (e) {
      console.warn('Błąd pobierania planów nauki w StatisticsService:', e);
    }

    const studyBreakdown = buildStudyTimeBreakdown(targetEvents);
    const averageDailyStudySeconds = activeDaysSet.size > 0
      ? Math.round(totalStudySeconds / activeDaysSet.size)
      : 0;

    const quizzesAverageScore = completedQuizzesCount > 0
      ? Math.round(quizScoreSum / completedQuizzesCount)
      : 0;

    // Średni czas sesji liczony wyłącznie dla prawdziwych sesji (bez kliknięć pojedynczych fiszek i zdarzeń zagnieżdżonych)
    const averageSessionDurationSeconds = totalSessionsCount > 0
      ? Math.round(sessionDurationSecondsSum / totalSessionsCount)
      : 0;
    const averageSessionDurationMinutes = averageSessionDurationSeconds > 0
      ? Math.round(averageSessionDurationSeconds / 60)
      : 0;

    const tutorTotalMinutes = Math.round(tutorTotalSeconds / 60);
    const flashcardsTotalMinutes = Math.round(flashcardsTotalSeconds / 60);

    // Systematyczność tygodniowa (dni aktywne od poniedziałku do dziś w strefie IANA)
    const weeklyConsistencyTargetDays = Math.max(1, currentDayOfWeek);
    const weeklyConsistencyDays = Math.min(weeklyConsistencyTargetDays, weeklyActiveDaysSet.size);
    const weeklyConsistencyPercent = Math.round((weeklyConsistencyDays / weeklyConsistencyTargetDays) * 100);

    // Trend aktywności: porównanie aktywnego okna (lub ostatnich 7 dni) z bezpośrednio poprzedzającym oknem tej samej długości
    const sumNonNestedSeconds = (evs: LearningActivityEvent[]): number =>
      evs.reduce((acc, ev) => {
        if (ev.type !== 'tutor' && Boolean(ev.linkedTutorSessionId)) return acc;
        const s = Math.max(0, ev.durationSeconds !== undefined ? ev.durationSeconds : Math.round((ev.durationMinutes || 0) * 60));
        return acc + s;
      }, 0);

    let currentComparableSeconds = totalStudySeconds;
    let previousPeriodStudySeconds = 0;
    if (range) {
      const daysCount = countDaysInclusive(range.startDate, range.endDate);
      if (daysCount > 0) {
        const prevEnd = shiftLocalDateKey(range.startDate, -1);
        const prevStart = shiftLocalDateKey(range.startDate, -daysCount);
        previousPeriodStudySeconds = sumNonNestedSeconds(
          this.getEventsForRange({ startDate: prevStart, endDate: prevEnd })
        );
      }
    } else {
      const cur7Start = shiftLocalDateKey(todayStr, -6);
      const prev7End = shiftLocalDateKey(cur7Start, -1);
      const prev7Start = shiftLocalDateKey(cur7Start, -7);
      currentComparableSeconds = sumNonNestedSeconds(
        this.getEventsForRange({ startDate: cur7Start, endDate: todayStr })
      );
      previousPeriodStudySeconds = sumNonNestedSeconds(
        this.getEventsForRange({ startDate: prev7Start, endDate: prev7End })
      );
    }

    const activityTrendPercent = previousPeriodStudySeconds > 0
      ? Math.round(((currentComparableSeconds - previousPeriodStudySeconds) / previousPeriodStudySeconds) * 100)
      : null;

    const spanDaysForFreq = range
      ? Math.max(1, countDaysInclusive(range.startDate, range.endDate))
      : sortedDates.length > 0
      ? Math.max(1, countDaysInclusive(sortedDates[0], todayStr))
      : 7;
    const rangeWeeks = Math.max(1, spanDaysForFreq / 7);
    const quizFrequencyPerWeek = Number((completedQuizzesCount / rangeWeeks).toFixed(1));
    const flashcardsFrequencyPerWeek = Number((flashcardsReviewedCount / rangeWeeks).toFixed(1));

    return {
      totalStudyMinutes,
      totalStudySeconds,
      todayMinutes,
      todaySeconds,
      thisWeekMinutes,
      thisWeekSeconds,
      thisMonthMinutes,
      thisMonthSeconds,
      completedQuizzesCount,
      passedQuizzesCount,
      totalQuizzesTaken,
      quizzesAverageScore,
      quizAttemptsCount,
      quizCompletionRate,
      quizFrequencyPerWeek,
      flashcardsReviewedCount,
      flashcardsMasteredCount,
      flashcardSessionsCount,
      flashcardsFrequencyPerWeek,
      flashcardsTotalMinutes,
      flashcardsTotalSeconds,
      flashcardsAccuracy: flashcardsReviewedCount > 0
        ? Math.min(100, Math.round((flashcardsMasteredCount / flashcardsReviewedCount) * 100))
        : (flashcardsMasteredCount > 0 ? 100 : 0),
      tutorSessionsCount,
      tutorTotalMinutes,
      tutorTotalSeconds,
      completedExercisesCount,
      activeDaysCount: activeDaysSet.size,
      currentStreak,
      longestStreak,
      educationalChatMinutes,
      educationalChatSeconds,
      educationalChatSessionsCount,
      dayOfWeekDistribution,
      hourlyDistribution,
      peakStudyDay,
      bestStudyDaySeconds,
      bestCalendarDate,
      bestCalendarDateSeconds,
      peakStudyHourRange,
      averageSessionDurationMinutes,
      averageSessionDurationSeconds,
      totalSessionsCount,
      weeklyConsistencyDays,
      weeklyConsistencyTargetDays,
      weeklyConsistencyPercent,
      activityTrendPercent,
      previousPeriodStudySeconds,
      completedPlansCount,
      completedPlanStepsCount,
      activePlansCount,
      longestSessionSeconds: studyBreakdown.longestSessionSeconds,
      averageDailyStudySeconds,
      studyTimeByModuleSeconds: {
        tutor: studyBreakdown.tutorSeconds,
        quiz: studyBreakdown.quizSeconds,
        flashcards: studyBreakdown.flashcardsSeconds,
        chat: studyBreakdown.chatSeconds,
        other: studyBreakdown.otherSeconds
      },
      plannedStudyMinutesTotal,
      completedStepsPlannedMinutesTotal,
      actualPlanStudySecondsTotal
    };
  }

  /**
   * Formatowanie czasu nauki w naturalnym i precyzyjnym zapisie (np. "21m 50s", "45 min", "1h 15m")
   */
  public static formatDuration(secondsOrMinutes: { minutes?: number; seconds?: number } | number): string {
    let totalSecs = 0;
    if (typeof secondsOrMinutes === 'number') {
      totalSecs = Math.round(secondsOrMinutes * 60);
    } else if (secondsOrMinutes) {
      if (secondsOrMinutes.seconds !== undefined) {
        totalSecs = secondsOrMinutes.seconds;
      } else if (secondsOrMinutes.minutes !== undefined) {
        totalSecs = Math.round(secondsOrMinutes.minutes * 60);
      }
    }

    if (totalSecs <= 0) return '0 min';
    const hrs = Math.floor(totalSecs / 3600);
    const remSecs = totalSecs % 3600;
    const mins = Math.floor(remSecs / 60);
    const secs = remSecs % 60;

    if (hrs > 0) {
      return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
    }
    if (mins > 0) {
      return secs > 0 ? `${mins}m ${secs}s` : `${mins} min`;
    }
    return `${secs}s`;
  }

  public formatDuration(secondsOrMinutes: { minutes?: number; seconds?: number } | number): string {
    return StatisticsService.formatDuration(secondsOrMinutes);
  }

  /**
   * Zestawienie aktywności per dzień kalendarzowy (do kalendarza aktywności)
   * Przeliczone w lokalnej strefie czasowej IANA.
   */
  public getDailySummaries(): Record<string, DayActivitySummary> {
    this.ensureLoaded();
    if (this.cachedDailySummaries) {
      return this.cachedDailySummaries;
    }
    const timeZone = getUserTimeZone();
    const map: Record<string, DayActivitySummary> = {};

    this.events.forEach((ev) => {
      const evDate = new Date(ev.timestamp);
      const dateStr = formatLocalDateKey(evDate, timeZone);

      if (!map[dateStr]) {
        map[dateStr] = {
          date: dateStr,
          totalMinutes: 0,
          totalSeconds: 0,
          quizzesCount: 0,
          flashcardsCount: 0,
          tutorSessionsCount: 0,
          exercisesCount: 0,
          chatCount: 0,
          events: []
        };
      }

      const summary = map[dateStr];
      const evSecs = ev.durationSeconds !== undefined
        ? ev.durationSeconds
        : Math.round((ev.durationMinutes || 0) * 60);

      // Nie dublujemy czasu jeśli zadanie było zagnieżdżone w Tutorze
      if (!(ev.type !== 'tutor' && ev.linkedTutorSessionId)) {
        summary.totalSeconds = (summary.totalSeconds || 0) + evSecs;
        summary.totalMinutes = Math.round((summary.totalSeconds || 0) / 60);
      }
      summary.events.push(ev);

      if (ev.type === 'quiz') summary.quizzesCount += 1;
      else if (ev.type === 'flashcard') summary.flashcardsCount += (ev.details?.count || 1);
      else if (ev.type === 'tutor') summary.tutorSessionsCount += 1;
      else if (ev.type === 'exercise') summary.exercisesCount += 1;
      else if (ev.type === 'chat') summary.chatCount = (summary.chatCount || 0) + 1;
    });

    this.cachedDailySummaries = map;
    return map;
  }

  public getDaySummary(dateStr: string): DayActivitySummary {
    const summaries = this.getDailySummaries();
    return summaries[dateStr] || {
      date: dateStr,
      totalMinutes: 0,
      quizzesCount: 0,
      flashcardsCount: 0,
      tutorSessionsCount: 0,
      exercisesCount: 0,
      chatCount: 0,
      events: []
    };
  }

  public clearAll() {
    this.events = [];
    this.isLoaded = true;
    this.loadedStorageKey = this.getStorageKey();
    this.invalidateCache();
    this.notify();
  }
}

export const statisticsService = new StatisticsService();
