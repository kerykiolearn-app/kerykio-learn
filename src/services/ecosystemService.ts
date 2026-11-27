import type {
  TrackedFlashcardItem,
  FlashcardDeck,
  FlashcardCategory,
  QuizItem,
  QuizQuestionItem,
  QuizSettings,
  SavedFlashcardSession
} from '../types/index.ts';
import { memoryService } from './memoryService.ts';
import { difficultyService } from './difficultyService.ts';
import { networkService } from './networkService.ts';
import { authService } from './authService.ts';
import {
  canPersistUserData,
  isNonPersonalizedMode,
  registerNonPersonalizedResetHandler
} from './modeIsolation.ts';
import {
  mergeFlashcardCategories,
  mergeFlashcardDecks,
  mergeQuizzes
} from '../utils/accountSyncMerge.ts';
import { safeSetLocalStorageItem } from '../utils/storageQuota.ts';

const STORAGE_CATEGORIES_V4 = 'kerykio_learn_categories_v4';
const STORAGE_DECKS_V4 = 'kerykio_learn_decks_v4';
const STORAGE_QUIZZES_V4 = 'kerykio_learn_quizzes_v4';

type Listener = () => void;

export interface FlashcardReviewStats {
  total: number;
  mastered: number;
  toReview: number;
  learning: number;
  unseen: number;
  progressPercent: number;
}

/**
 * Oblicza statystyki fiszek (Opanowane / Do powtórki) na podstawie unikalnych ID kart.
 */
export function computeFlashcardReviewStats(cards: TrackedFlashcardItem[]): FlashcardReviewStats {
  const uniqueMap = new Map<string, TrackedFlashcardItem>();
  (cards || []).forEach((card, index) => {
    if (!card) return;
    const key = card.id || `__idx_${index}`;
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, card);
    }
  });

  const unique = Array.from(uniqueMap.values());
  const total = unique.length;
  const mastered = unique.filter((c) => c.status === 'mastered').length;
  const learning = unique.filter((c) => c.status === 'learning').length;
  const unseen = unique.filter((c) => c.status !== 'mastered' && c.status !== 'learning').length;
  const toReview = total - mastered;
  const progressPercent = total > 0 ? Math.round((mastered / total) * 100) : 0;

  return { total, mastered, toReview, learning, unseen, progressPercent };
}

export interface QuizScoreStats {
  questionCount: number;
  answeredCount: number;
  correctCount: number;
  incorrectCount: number;
  maxPoints: number;
  earnedPoints: number;
  percentage: number;
}

/**
 * Zwraca precyzyjny zestaw statystyk punktowych quizu, eliminując błędy zliczania (Stage 4.4)
 */
export function getQuizScoreStats(quiz: QuizItem): QuizScoreStats {
  const questions = quiz.questions || [];
  const questionCount = questions.length;
  let correctCount = 0;
  let incorrectCount = 0;
  let answeredCount = 0;
  let maxPoints = 0;
  let earnedPoints = 0;

  for (const q of questions) {
    const qPoints = typeof q.points === 'number' && q.points > 0 ? q.points : 1;
    maxPoints += qPoints;
    if (
      q.userAnswerIndex !== undefined ||
      q.userMultipleAnswers !== undefined ||
      (typeof q.userOpenAnswer === 'string' && q.userOpenAnswer.trim().length > 0) ||
      (quiz.answers && quiz.answers[q.id] !== undefined)
    ) {
      answeredCount++;
    }
    if (q.isCorrect === true) {
      correctCount++;
      earnedPoints += qPoints;
    } else if (q.isCorrect === false) {
      incorrectCount++;
    }
  }

  if (typeof quiz.earnedPoints === 'number' && typeof quiz.maxPoints === 'number' && quiz.maxPoints > 0) {
    earnedPoints = quiz.earnedPoints;
    maxPoints = quiz.maxPoints;
  } else if (maxPoints === 0 && questionCount > 0) {
    maxPoints = questionCount;
    if (quiz.status === 'completed' && correctCount === 0 && (quiz.score || 0) > 0) {
      earnedPoints = Math.round(((quiz.score || 0) / 100) * maxPoints);
      correctCount = earnedPoints;
    }
  }

  const safeMax = Math.max(1, maxPoints || questionCount || 1);
  const percentage = Math.min(100, Math.max(0, Math.round((earnedPoints / safeMax) * 100)));

  return {
    questionCount,
    answeredCount,
    correctCount,
    incorrectCount,
    maxPoints: maxPoints || questionCount,
    earnedPoints,
    percentage
  };
}

export interface LearningEventOutboxEntry {
  eventId: string;
  event: Record<string, any>;
  queuedAt: string;
  attempts: number;
  lastAttemptAt?: string;
}

export interface LearningEventReportResult {
  eventId?: string;
  queued: boolean;
  confirmed: boolean;
  persisted?: boolean;
  remainingPendingCount: number;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && (globalThis as any).localStorage) {
      return (globalThis as any).localStorage;
    }
  } catch {}
  return null;
}

class EcosystemService {
  private categories: FlashcardCategory[] = [];
  private decks: FlashcardDeck[] = [];
  private quizzes: QuizItem[] = [];
  private activeSessions: Map<string, SavedFlashcardSession> = new Map();
  private listeners: Set<Listener> = new Set();
  private isLoaded: boolean = false;
  private confirmedEventIds: Set<string> = new Set();
  private outboxRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private outboxFlushPromise: Promise<{ confirmed: boolean; flushedCount: number; remainingCount: number }> | null = null;

  constructor() {
    this.init();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', () => {
        void this.flushPendingLearningEvents();
      });
    }
    registerNonPersonalizedResetHandler(() => {
      this.categories = [];
      this.decks = [];
      this.quizzes = [];
      this.activeSessions.clear();
      this.confirmedEventIds.clear();
      this.clearOutboxRetryTimer();
      this.listeners.forEach((fn) => {
        try { fn(); } catch {}
      });
    });
    authService.registerResetHandler(() => {
      this.reset();
    });
    authService.subscribe((account) => {
      this.reloadForUser(account && !account.isGuest ? account.id : undefined);
      if (account && !account.isGuest && this.getPendingLearningEvents(account.id).length > 0) {
        void this.flushPendingLearningEvents();
      }
    });
  }

  public getStorageKey(type: 'categories' | 'decks' | 'quizzes'): string {
    try {
      const acc = authService.getCurrentAccount();
      if (acc && !acc.isGuest && acc.id) {
        return `kerykio_user_${acc.id}_${type}_v5`;
      }
    } catch {}
    return `kerykio_guest_${type}_v5`;
  }

  private init() {
    this.reloadForUser();
  }

  public reloadForUser(userId?: string) {
    if (typeof window === 'undefined') return;
    if (isNonPersonalizedMode()) {
      this.categories = [];
      this.decks = [];
      this.quizzes = [];
      this.activeSessions.clear();
      this.listeners.forEach((fn) => {
        try { fn(); } catch {}
      });
      return;
    }

    try {
      const keyCats = userId ? `kerykio_user_${userId}_categories_v5` : this.getStorageKey('categories');
      const savedCats = localStorage.getItem(keyCats);
      if (savedCats) {
        this.categories = JSON.parse(savedCats);
      } else {
        const legacy = localStorage.getItem(STORAGE_CATEGORIES_V4);
        if (legacy && (!userId || keyCats === 'kerykio_guest_categories_v5')) {
          this.categories = JSON.parse(legacy);
        } else {
          this.categories = [];
        }
      }
    } catch {
      this.categories = [];
    }

    try {
      const keyDecks = userId ? `kerykio_user_${userId}_decks_v5` : this.getStorageKey('decks');
      const savedDecks = localStorage.getItem(keyDecks);
      if (savedDecks) {
        this.decks = JSON.parse(savedDecks);
      } else {
        const legacy = localStorage.getItem(STORAGE_DECKS_V4);
        if (legacy && (!userId || keyDecks === 'kerykio_guest_decks_v5')) {
          this.decks = JSON.parse(legacy);
        } else {
          this.decks = [];
        }
      }
    } catch {
      this.decks = [];
    }

    try {
      const keyQuizzes = userId ? `kerykio_user_${userId}_quizzes_v5` : this.getStorageKey('quizzes');
      const savedQuizzes = localStorage.getItem(keyQuizzes);
      if (savedQuizzes) {
        this.quizzes = JSON.parse(savedQuizzes);
      } else {
        const legacy = localStorage.getItem(STORAGE_QUIZZES_V4);
        if (legacy && (!userId || keyQuizzes === 'kerykio_guest_quizzes_v5')) {
          this.quizzes = JSON.parse(legacy);
        } else {
          this.quizzes = [];
        }
      }
    } catch {
      this.quizzes = [];
    }

    this.isLoaded = true;
    this.listeners.forEach((fn) => {
      try { fn(); } catch {}
    });
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.saveAll();
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch (e) {
        console.error('Ecosystem listener error:', e);
      }
    });
  }

  private saveAll() {
    if (typeof window === 'undefined' || !canPersistUserData()) return;
    try {
      safeSetLocalStorageItem(this.getStorageKey('categories'), JSON.stringify(this.categories));
      safeSetLocalStorageItem(this.getStorageKey('decks'), JSON.stringify(this.decks));
      safeSetLocalStorageItem(this.getStorageKey('quizzes'), JSON.stringify(this.quizzes));
    } catch (e) {
      console.warn('Storage save error in EcosystemService:', e);
    }
  }

  private getOutboxStorageKey(userId?: string): string | null {
    const uid = userId || authService.getCurrentAccount()?.id;
    const acc = authService.getCurrentAccount();
    if (!uid || (acc && acc.isGuest)) return null;
    return `kerykio_user_${uid}_learning_events_outbox_v1`;
  }

  private loadOutbox(userId?: string): LearningEventOutboxEntry[] {
    const key = this.getOutboxStorageKey(userId);
    const storage = getSafeStorage();
    if (!key || !storage) return [];
    try {
      const raw = storage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private saveOutbox(entries: LearningEventOutboxEntry[], userId?: string): void {
    const key = this.getOutboxStorageKey(userId);
    const storage = getSafeStorage();
    if (!key || !storage) return;
    try {
      if (entries.length === 0) {
        storage.removeItem(key);
      } else {
        safeSetLocalStorageItem(key, JSON.stringify(entries.slice(-300)));
      }
    } catch {}
  }

  private clearOutboxRetryTimer(): void {
    if (this.outboxRetryTimer !== null) {
      clearTimeout(this.outboxRetryTimer);
      this.outboxRetryTimer = null;
    }
  }

  private scheduleOutboxRetry(attemptCount: number): void {
    if (typeof setTimeout !== 'function' || this.outboxRetryTimer !== null) return;
    const delayMs = Math.min(60_000, 1000 * Math.pow(2, Math.min(attemptCount, 5)));
    this.outboxRetryTimer = setTimeout(() => {
      this.outboxRetryTimer = null;
      void this.flushPendingLearningEvents();
    }, delayMs);
  }

  public getPendingLearningEvents(userId?: string): LearningEventOutboxEntry[] {
    if (isNonPersonalizedMode()) return [];
    return this.loadOutbox(userId);
  }

  public isEventConfirmedByBackend(eventId: string): boolean {
    return this.confirmedEventIds.has(eventId);
  }

  public async reportLearningEvent(event: Record<string, any>): Promise<LearningEventReportResult> {
    if (isNonPersonalizedMode() || !canPersistUserData()) {
      return { queued: false, confirmed: false, remainingPendingCount: 0 };
    }
    const acc = authService.getCurrentAccount();
    const token = authService.getToken();
    if (!acc || acc.isGuest || (!token && !acc.id)) {
      return { queued: false, confirmed: false, remainingPendingCount: 0 };
    }

    const eventId =
      typeof event?.eventId === 'string' && event.eventId.trim()
        ? event.eventId.trim()
        : `evt_${String(event?.type || 'activity')}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    if (this.confirmedEventIds.has(eventId)) {
      return {
        eventId,
        queued: false,
        confirmed: true,
        persisted: false,
        remainingPendingCount: this.loadOutbox(acc.id).length
      };
    }

    const normalizedEvent = { ...event, eventId };
    const outbox = this.loadOutbox(acc.id);
    if (!outbox.some((entry) => entry.eventId === eventId)) {
      outbox.push({
        eventId,
        event: normalizedEvent,
        queuedAt: new Date().toISOString(),
        attempts: 0
      });
      this.saveOutbox(outbox, acc.id);
    }

    const flushRes = await this.flushPendingLearningEvents();
    return {
      eventId,
      queued: !this.confirmedEventIds.has(eventId),
      confirmed: this.confirmedEventIds.has(eventId),
      persisted: flushRes.confirmed && this.confirmedEventIds.has(eventId),
      remainingPendingCount: flushRes.remainingCount
    };
  }

  public async flushPendingLearningEvents(): Promise<{
    confirmed: boolean;
    flushedCount: number;
    remainingCount: number;
  }> {
    if (isNonPersonalizedMode() || !canPersistUserData()) {
      return { confirmed: false, flushedCount: 0, remainingCount: 0 };
    }
    const acc = authService.getCurrentAccount();
    const token = authService.getToken();
    if (!acc || acc.isGuest || (!token && !acc.id)) {
      return { confirmed: false, flushedCount: 0, remainingCount: 0 };
    }
    if (this.outboxFlushPromise) {
      return this.outboxFlushPromise;
    }

    this.outboxFlushPromise = (async () => {
      this.clearOutboxRetryTimer();
      const pending = this.loadOutbox(acc.id);
      if (pending.length === 0) {
        return { confirmed: true, flushedCount: 0, remainingCount: 0 };
      }
      if (typeof fetch !== 'function' || !networkService.isOnline()) {
        const maxAttempts = Math.max(1, ...pending.map((p) => p.attempts));
        this.scheduleOutboxRetry(maxAttempts);
        return { confirmed: false, flushedCount: 0, remainingCount: pending.length };
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (acc.deviceId) headers['X-Kerykio-Device-Id'] = acc.deviceId;

      try {
        const res = await fetch('/api/learning/events', {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({ events: pending.map((entry) => entry.event) })
        });

        let data: any = null;
        try {
          data = await res.json();
        } catch {}

        if (res.status === 401 || res.status === 403) {
          return { confirmed: false, flushedCount: 0, remainingCount: pending.length };
        }

        if (res.ok && data?.confirmed === true) {
          const receipts: Array<{ eventId?: string; status?: string }> = Array.isArray(data.receipts)
            ? data.receipts
            : [];
          const receiptById = new Map<string, string>();
          for (const r of receipts) {
            if (r?.eventId && r?.status) {
              receiptById.set(r.eventId, r.status);
            }
          }

          let flushedCount = 0;
          const remaining: LearningEventOutboxEntry[] = [];
          for (let i = 0; i < pending.length; i++) {
            const entry = pending[i];
            const status = receiptById.get(entry.eventId) || receipts[i]?.status;
            if (status === 'applied' || status === 'deduplicated' || receipts.length === 0) {
              this.confirmedEventIds.add(entry.eventId);
              flushedCount += 1;
            } else if (status === 'rejected') {
              // Nie powtarzaj w nieskończoność nieprawidłowych zdarzeń
            } else {
              remaining.push({
                ...entry,
                attempts: entry.attempts + 1,
                lastAttemptAt: new Date().toISOString()
              });
            }
          }

          this.saveOutbox(remaining, acc.id);
          if (remaining.length > 0) {
            this.scheduleOutboxRetry(Math.max(1, ...remaining.map((r) => r.attempts)));
          }
          return {
            confirmed: remaining.length === 0 && flushedCount > 0,
            flushedCount,
            remainingCount: remaining.length
          };
        }

        const nextPending = pending.map((entry) => ({
          ...entry,
          attempts: entry.attempts + 1,
          lastAttemptAt: new Date().toISOString()
        }));
        this.saveOutbox(nextPending, acc.id);
        this.scheduleOutboxRetry(Math.max(1, ...nextPending.map((r) => r.attempts)));
        return { confirmed: false, flushedCount: 0, remainingCount: nextPending.length };
      } catch {
        const nextPending = pending.map((entry) => ({
          ...entry,
          attempts: entry.attempts + 1,
          lastAttemptAt: new Date().toISOString()
        }));
        this.saveOutbox(nextPending, acc.id);
        this.scheduleOutboxRetry(Math.max(1, ...nextPending.map((r) => r.attempts)));
        return { confirmed: false, flushedCount: 0, remainingCount: nextPending.length };
      }
    })();

    try {
      return await this.outboxFlushPromise;
    } finally {
      this.outboxFlushPromise = null;
    }
  }

  private emitLearningEvent(event: Record<string, any>): void {
    void this.reportLearningEvent(event);
  }

  // ========================================================
  // KATEGORIE I TEMATY (HIERARCHIA FISZEK)
  // ========================================================

  public getCategories(): FlashcardCategory[] {
    return [...this.categories];
  }

  public createCategory(name: string): FlashcardCategory {
    const cleanName = name.trim();
    if (!cleanName) throw new Error('Nazwa kategorii nie może być pusta');

    const existing = this.categories.find(
      (c) => c.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (existing) return existing;

    const newCat: FlashcardCategory = {
      id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      topics: []
    };
    this.categories.push(newCat);
    this.notify();
    return newCat;
  }

  public renameCategory(categoryId: string, newName: string) {
    const clean = newName.trim();
    if (!clean) return;
    const cat = this.categories.find((c) => c.id === categoryId);
    if (cat) {
      cat.name = clean;
      this.notify();
    }
  }

  public deleteCategory(categoryId: string) {
    this.categories = this.categories.filter((c) => c.id !== categoryId);
    // Usuń także powiązane talie lub przenieś
    this.decks = this.decks.filter((d) => d.categoryId !== categoryId);
    this.notify();
  }

  public createTopic(categoryId: string, topicName: string): boolean {
    const clean = topicName.trim();
    if (!clean) return false;
    const cat = this.categories.find((c) => c.id === categoryId);
    if (!cat) return false;

    if (!cat.topics.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      cat.topics.push(clean);
      this.notify();
      return true;
    }
    return false;
  }

  public renameTopic(categoryId: string, oldName: string, newName: string) {
    const clean = newName.trim();
    if (!clean) return;
    const cat = this.categories.find((c) => c.id === categoryId);
    if (!cat) return;

    cat.topics = cat.topics.map((t) => (t === oldName ? clean : t));
    // Zaktualizuj karty w taliach
    this.decks.forEach((deck) => {
      if (deck.categoryId === categoryId) {
        if (deck.topicId === oldName) deck.topicId = clean;
        deck.cards.forEach((card) => {
          if (card.topic === oldName) card.topic = clean;
        });
      }
    });
    this.notify();
  }

  public deleteTopic(categoryId: string, topicName: string) {
    const cat = this.categories.find((c) => c.id === categoryId);
    if (!cat) return;

    cat.topics = cat.topics.filter((t) => t !== topicName);
    // Karty z tego tematu stają się "bez tematu"
    this.decks.forEach((deck) => {
      if (deck.categoryId === categoryId && deck.topicId === topicName) {
        deck.topicId = undefined;
        deck.cards.forEach((card) => {
          if (card.topic === topicName) card.topic = undefined;
        });
      }
    });
    this.notify();
  }

  // ========================================================
  // FISZKI I TALIE (DECKS & CARDS)
  // ========================================================

  public getDecks(): FlashcardDeck[] {
    return this.decks.map((d) => ({
      ...d,
      cards: d.cards.map((c) => ({ ...c }))
    }));
  }

  public getDeck(deckId: string): FlashcardDeck | undefined {
    const found = this.decks.find((d) => d.id === deckId);
    if (!found) return undefined;
    return {
      ...found,
      cards: found.cards.map((c) => ({ ...c }))
    };
  }

  public getAllCards(): TrackedFlashcardItem[] {
    const all: TrackedFlashcardItem[] = [];
    this.decks.forEach((d) => all.push(...d.cards.map((c) => ({ ...c }))));
    return all;
  }

  public getCardsByCategory(categoryId: string): TrackedFlashcardItem[] {
    const unique = new Map<string, TrackedFlashcardItem>();
    this.decks.forEach((d) => {
      d.cards.forEach((c) => {
        const cardCatId = c.categoryId || d.categoryId;
        if (cardCatId === categoryId && !unique.has(c.id)) {
          unique.set(c.id, { ...c });
        }
      });
    });
    return Array.from(unique.values());
  }

  public getCardsByTopic(categoryId: string, topicName?: string): TrackedFlashcardItem[] {
    const unique = new Map<string, TrackedFlashcardItem>();
    this.decks.forEach((d) => {
      d.cards.forEach((c) => {
        const cardCatId = c.categoryId || d.categoryId;
        if (cardCatId !== categoryId) return;
        const resolvedTopic = c.topicId ?? c.topic ?? d.topicId;
        const matchesTopic = topicName ? resolvedTopic === topicName : !resolvedTopic;
        if (matchesTopic && !unique.has(c.id)) {
          unique.set(c.id, { ...c });
        }
      });
    });
    return Array.from(unique.values());
  }

  public getCategoryStats(categoryId: string): FlashcardReviewStats {
    return computeFlashcardReviewStats(this.getCardsByCategory(categoryId));
  }

  public getTopicStats(categoryId: string, topicName?: string): FlashcardReviewStats {
    return computeFlashcardReviewStats(this.getCardsByTopic(categoryId, topicName));
  }

  // ========================================================
  // TRWAŁOŚĆ SESJI NAUKI FISZEK (STAGE 3 — PERSISTENCE)
  // ========================================================

  public getActiveSession(sessionId: string): SavedFlashcardSession | null {
    if (this.activeSessions && this.activeSessions.has(sessionId)) {
      const mem = this.activeSessions.get(sessionId)!;
      if (!mem.isCompleted && mem.remainingCardIds && mem.remainingCardIds.length > 0) {
        return { ...mem };
      }
    }

    if (typeof localStorage === 'undefined') return null;
    try {
      const scope = this.getStorageKey('decks').replace(/_decks_v\d+/, '');
      const key = `kerykio_session_fc_${scope}_${sessionId}`;
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SavedFlashcardSession;
      if (parsed.isCompleted || !parsed.remainingCardIds || parsed.remainingCardIds.length === 0) {
        return null;
      }
      if (!this.activeSessions) this.activeSessions = new Map();
      this.activeSessions.set(sessionId, parsed);
      return parsed;
    } catch {
      return null;
    }
  }

  public saveActiveSession(session: SavedFlashcardSession): void {
    if (!this.activeSessions) this.activeSessions = new Map();
    if (session.isCompleted || !session.remainingCardIds || session.remainingCardIds.length === 0) {
      this.activeSessions.delete(session.sessionId);
    } else {
      this.activeSessions.set(session.sessionId, { ...session });
    }

    if (typeof localStorage === 'undefined') return;
    try {
      const scope = this.getStorageKey('decks').replace(/_decks_v\d+/, '');
      const key = `kerykio_session_fc_${scope}_${session.sessionId}`;
      if (session.isCompleted || !session.remainingCardIds || session.remainingCardIds.length === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(session));
      }
    } catch (e) {
      console.warn('Failed to save flashcard session:', e);
    }
  }

  public clearActiveSession(sessionId: string): void {
    if (this.activeSessions) {
      this.activeSessions.delete(sessionId);
    }
    if (typeof localStorage === 'undefined') return;
    try {
      const scope = this.getStorageKey('decks').replace(/_decks_v\d+/, '');
      const key = `kerykio_session_fc_${scope}_${sessionId}`;
      localStorage.removeItem(key);
    } catch {}
  }

  /**
   * Tworzy nową interaktywną talię fiszek i zapisuje ją w wybranej kategorii i temacie
   */
  public createDeck(params: {
    title: string;
    categoryName: string;
    topicName?: string;
    cards: Array<{ front: string; back: string; explanation?: string }>;
    source?: string;
    linkedTutorSessionId?: string;
    goalId?: string;
  }): FlashcardDeck {
    const { title, categoryName, topicName, cards, source = 'czat_i_nauka', linkedTutorSessionId, goalId } = params;

    // 1. Zapewnij istnienie kategorii
    let cat = this.categories.find(
      (c) => c.name.toLowerCase() === categoryName.trim().toLowerCase()
    );
    if (!cat) {
      cat = this.createCategory(categoryName.trim());
    }

    // 2. Zapewnij istnienie tematu, jeśli podano
    if (topicName && topicName.trim()) {
      const cleanTopic = topicName.trim();
      if (!cat.topics.some((t) => t.toLowerCase() === cleanTopic.toLowerCase())) {
        cat.topics.push(cleanTopic);
      }
    }

    const deckId = `deck-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newCards: TrackedFlashcardItem[] = cards.map((c, idx) => ({
      id: `fc-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      deckId,
      categoryId: cat!.id,
      topicId: topicName?.trim() || undefined,
      topic: topicName?.trim() || undefined,
      goalId: goalId || undefined,
      front: c.front.trim(),
      back: c.back.trim(),
      explanation: c.explanation?.trim() || undefined,
      source,
      status: 'new',
      reviewCount: 0,
      wrongCount: 0,
      lastReviewed: undefined
    }));

    const newDeck: FlashcardDeck = {
      id: deckId,
      title: title.trim(),
      categoryId: cat.id,
      topicId: topicName?.trim() || undefined,
      goalId: goalId || undefined,
      source,
      linkedTutorSessionId,
      cards: newCards,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    this.decks.unshift(newDeck);
    this.notify();
    return newDeck;
  }

  public deleteDeck(deckId: string): void {
    this.decks = this.decks.filter((d) => d.id !== deckId);
    this.notify();
  }

  /**
   * Zmienia status fiszki (np. "Umiem" -> 'mastered', "Do powtórki" -> 'learning')
   */
  public updateCardReview(cardId: string, mastered: boolean): TrackedFlashcardItem | undefined {
    for (const deck of this.decks) {
      const card = deck.cards.find((c) => c.id === cardId);
      if (card) {
        const wasMastered = card.status === 'mastered';
        const resolvedCategoryName =
          this.categories.find((c) => c.id === (card.categoryId || deck.categoryId))?.name || 'Fiszki';
        const resolvedTopicName = card.topic || deck.topicId || deck.title || 'Ogólny';

        card.reviewCount += 1;
        card.lastReviewed = new Date().toISOString();
        if (mastered) {
          card.status = 'mastered';
          card.wrongCount = 0;
          difficultyService.recordTopicMastery(resolvedCategoryName, resolvedTopicName);
        } else {
          card.status = 'learning';
          card.wrongCount += 1;
          difficultyService.recordFlashcardForgotten(resolvedCategoryName, resolvedTopicName, wasMastered);
          // Zarejestruj potrzebę powtórki w pamięci
          if (card.topic) {
            memoryService.recordMistake(
              'Fiszki',
              card.topic,
              `Fiszka do powtórki: ${card.front}`,
              card.back,
              'flashcards'
            );
          }
        }
        deck.updatedAt = new Date().toISOString();
        this.notify();
        this.emitLearningEvent({
          eventId: `fc:${card.id}:${card.reviewCount}:${mastered ? 'm' : 'f'}`,
          type: mastered ? 'flashcard_mastered' : 'flashcard_forgotten',
          subject: resolvedCategoryName,
          topic: resolvedTopicName,
          cardId: card.id,
          previouslyMastered: wasMastered,
          reviewCount: card.reviewCount,
          wrongCount: card.wrongCount
        });
        return card;
      }
    }
    return undefined;
  }

  public deleteCard(cardId: string) {
    for (const deck of this.decks) {
      const initialLen = deck.cards.length;
      deck.cards = deck.cards.filter((c) => c.id !== cardId);
      if (deck.cards.length !== initialLen) {
        deck.updatedAt = new Date().toISOString();
        this.notify();
        break;
      }
    }
  }

  public moveCard(cardId: string, targetCategoryId: string, targetTopicName?: string) {
    for (const deck of this.decks) {
      const card = deck.cards.find((c) => c.id === cardId);
      if (card) {
        card.categoryId = targetCategoryId;
        card.topicId = targetTopicName;
        card.topic = targetTopicName;
        deck.updatedAt = new Date().toISOString();
        this.notify();
        break;
      }
    }
  }

  // ========================================================
  // QUIZY (PRAWDZIWE OBIEKTY QUIZOWE)
  // ========================================================

  public getQuizzes(): QuizItem[] {
    return [...this.quizzes];
  }

  public getQuiz(quizId: string): QuizItem | undefined {
    return this.quizzes.find((q) => q.id === quizId);
  }

  public getActiveQuizzes(): QuizItem[] {
    return this.quizzes.filter((q) => q.status === 'active' || q.status === 'paused');
  }

  public getCompletedQuizzes(): QuizItem[] {
    return this.quizzes.filter((q) => q.status === 'completed');
  }

  public getQuizCategories(): string[] {
    const fromQuizzes = this.quizzes.map((q) => q.subject).filter(Boolean);
    const fromCategories = this.categories.map((c) => c.name).filter(Boolean);
    return Array.from(new Set([...fromQuizzes, ...fromCategories]));
  }

  public getQuizTopics(subjectName: string): string[] {
    const cleanSub = subjectName.trim().toLowerCase();
    const fromQuizzes = this.quizzes
      .filter((q) => (q.subject || '').trim().toLowerCase() === cleanSub)
      .map((q) => q.topic)
      .filter(Boolean);
    const cat = this.categories.find((c) => c.name.trim().toLowerCase() === cleanSub);
    const fromCat = (cat?.topics || []).map((t: any) => typeof t === 'string' ? t : t?.name || '').filter(Boolean);
    return Array.from(new Set([...fromQuizzes, ...fromCat]));
  }

  public deleteQuiz(quizId: string): void {
    this.quizzes = this.quizzes.filter((q) => q.id !== quizId);
    this.notify();
  }

  public deleteQuizCategory(categoryName: string): void {
    const clean = categoryName.trim().toLowerCase();
    this.quizzes = this.quizzes.filter((q) => (q.subject || '').trim().toLowerCase() !== clean);
    this.categories = this.categories.filter((c) => c.name.trim().toLowerCase() !== clean);
    this.notify();
  }

  public deleteQuizTopic(subjectName: string, topicName: string): void {
    const cleanSub = subjectName.trim().toLowerCase();
    const cleanTopic = topicName.trim().toLowerCase();
    this.quizzes = this.quizzes.filter((q) => {
      const qSub = (q.subject || '').trim().toLowerCase();
      const qTopic = (q.topic || '').trim().toLowerCase();
      return !(qSub === cleanSub && qTopic === cleanTopic);
    });
    const cat = this.categories.find((c) => c.name.trim().toLowerCase() === cleanSub);
    if (cat) {
      cat.topics = cat.topics.filter((t: any) => {
        const tName = typeof t === 'string' ? t : t?.name || '';
        return tName.trim().toLowerCase() !== cleanTopic;
      });
    }
    this.notify();
  }

  public createQuizTopic(subjectName: string, topicName: string): boolean {
    const cleanSub = subjectName.trim();
    const cleanTopic = topicName.trim();
    if (!cleanSub || !cleanTopic) return false;
    const cat = this.createCategory(cleanSub);
    const existing = cat.topics.some(
      (t: any) => (typeof t === 'string' ? t : t?.name || '').toLowerCase() === cleanTopic.toLowerCase()
    );
    if (!existing) {
      cat.topics.push(cleanTopic);
      this.notify();
      return true;
    }
    return false;
  }

  /**
   * Tworzy pełnoprawny obiekt Quizu
   */
  public createQuiz(params: {
    title: string;
    summary?: string;
    subject?: string;
    topic: string;
    settings?: QuizSettings;
    questions: QuizQuestionItem[];
    linkedTutorSessionId?: string;
    linkedPlanStep?: { planId: string; stepNumber: number };
  }): QuizItem {
    const { title, summary, subject = 'Wiedza ogólna', topic, settings, questions, linkedTutorSessionId, linkedPlanStep } = params;

    const safeSettings: QuizSettings = settings || {
      source: 'topic',
      difficulty: 'medium',
      questionType: 'single_choice',
      timeLimitSeconds: 60,
      questionCount: questions?.length || 5
    };

    const questionsList = questions || [];
    const maxPoints = questionsList.reduce((sum, q) => sum + (typeof q.points === 'number' && q.points > 0 ? q.points : 1), 0);

    const newQuiz: QuizItem = {
      id: `quiz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim() || `Quiz: ${topic}`,
      summary: summary?.trim() || undefined,
      subject: subject.trim(),
      topic: topic.trim(),
      source: safeSettings.source,
      settings: safeSettings,
      questions: questionsList,
      difficulty: safeSettings.difficulty,
      timeLimit: safeSettings.timeLimitSeconds,
      currentQuestionIndex: 0,
      answers: {},
      score: 0,
      earnedPoints: 0,
      maxPoints: maxPoints || questionsList.length,
      scorePercentage: 0,
      status: 'active',
      timeRemaining: safeSettings.timeLimitSeconds > 0 ? safeSettings.timeLimitSeconds : undefined,
      linkedTutorSessionId,
      goalId: safeSettings.goalId,
      linkedPlanStep: linkedPlanStep || safeSettings.linkedPlanStep,
      createdAt: new Date().toISOString()
    };

    this.quizzes.unshift(newQuiz);
    this.notify();
    return newQuiz;
  }

  /**
   * Zapisuje odpowiedź na pytanie i sprawdza poprawność
   */
  public answerQuestion(
    quizId: string,
    questionIndex: number,
    optionIndex: number
  ): { isCorrect: boolean; quiz: QuizItem } {
    const quiz = this.getQuiz(quizId);
    if (!quiz) throw new Error('Quiz nie istnieje');

    const question = quiz.questions[questionIndex];
    if (!question) throw new Error('Pytanie nie istnieje');

    const isCorrect = question.correctIndex === optionIndex;
    question.userAnswerIndex = optionIndex;
    question.isCorrect = isCorrect;
    quiz.answers[question.id] = optionIndex;

    // Adaptacyjna trudność: przy błędzie dodajemy informację o błędzie
    if (!isCorrect) {
      memoryService.recordMistake(
        quiz.subject,
        quiz.topic,
        `Błędna odpowiedź w pytaniu: ${question.question}`,
        question.explanation,
        'quiz'
      );
    }

    this.notify();
    return { isCorrect, quiz };
  }

  /**
   * Zapisuje odpowiedź wielokrotnego wyboru (multiple_select)
   */
  public submitMultipleChoiceAnswer(
    quizId: string,
    questionIndex: number,
    selectedIndices: number[]
  ): { isCorrect: boolean; quiz: QuizItem } {
    const quiz = this.getQuiz(quizId);
    if (!quiz) throw new Error('Quiz nie istnieje');

    const question = quiz.questions[questionIndex];
    if (!question) throw new Error('Pytanie nie istnieje');

    const cleanSelected = Array.from(new Set(selectedIndices)).sort((a, b) => a - b);
    const expected = Array.from(
      new Set(
        Array.isArray(question.multipleCorrectIndices) && question.multipleCorrectIndices.length > 0
          ? question.multipleCorrectIndices
          : [question.correctIndex]
      )
    ).sort((a, b) => a - b);

    const isCorrect =
      cleanSelected.length === expected.length &&
      cleanSelected.every((val, idx) => val === expected[idx]);

    question.userMultipleAnswers = cleanSelected;
    question.isCorrect = isCorrect;
    quiz.answers[question.id] = cleanSelected[0] ?? -1;
    quiz.earnedPoints = quiz.questions.reduce(
      (sum, q) => sum + (q.isCorrect === true ? (typeof q.points === 'number' && q.points > 0 ? q.points : 1) : 0),
      0
    );

    if (!isCorrect) {
      memoryService.recordMistake(
        quiz.subject,
        quiz.topic,
        `Błędna odpowiedź wielokrotna w pytaniu: ${question.question}`,
        question.explanation,
        'quiz'
      );
    }

    this.notify();
    return { isCorrect, quiz };
  }

  /**
   * Zapisuje wynik ewaluacji odpowiedzi otwartej (open_ended)
   */
  public submitOpenAnswer(
    quizId: string,
    questionIndex: number,
    userOpenAnswer: string,
    isCorrect: boolean,
    feedback?: string
  ): { isCorrect: boolean; quiz: QuizItem } {
    const quiz = this.getQuiz(quizId);
    if (!quiz) throw new Error('Quiz nie istnieje');

    const question = quiz.questions[questionIndex];
    if (!question) throw new Error('Pytanie nie istnieje');

    question.userOpenAnswer = userOpenAnswer.trim();
    question.isCorrect = isCorrect;
    question.openEvaluationFeedback = feedback;
    quiz.answers[question.id] = isCorrect ? 1 : 0;
    quiz.earnedPoints = quiz.questions.reduce(
      (sum, q) => sum + (q.isCorrect === true ? (typeof q.points === 'number' && q.points > 0 ? q.points : 1) : 0),
      0
    );

    if (!isCorrect) {
      memoryService.recordMistake(
        quiz.subject,
        quiz.topic,
        `Błędna odpowiedź otwarta w pytaniu: ${question.question}`,
        feedback || question.explanation,
        'quiz'
      );
    }

    this.notify();
    return { isCorrect, quiz };
  }

  /**
   * Resetuje odpowiedź na bieżące pytanie, umożliwiając ponowne podejście
   */
  public resetQuestionAnswer(quizId: string, questionIndex: number): QuizItem | null {
    const quiz = this.getQuiz(quizId);
    if (!quiz) return null;
    const question = quiz.questions[questionIndex];
    if (!question) return null;
    question.userAnswerIndex = undefined;
    question.userMultipleAnswers = undefined;
    question.userOpenAnswer = undefined;
    question.openEvaluationFeedback = undefined;
    question.isCorrect = undefined;
    delete quiz.answers[question.id];
    this.notify();
    return quiz;
  }

  /**
   * Przejście do kolejnego pytania
   */
  public advanceQuestion(quizId: string): QuizItem {
    const quiz = this.getQuiz(quizId);
    if (!quiz) throw new Error('Quiz nie istnieje');

    if (quiz.currentQuestionIndex < quiz.questions.length - 1) {
      quiz.currentQuestionIndex += 1;
    } else {
      this.completeQuiz(quizId);
    }
    this.notify();
    return quiz;
  }

  /**
   * Pauza quizu (zapisuje stan pozostałego czasu)
   */
  public pauseQuiz(quizId: string, timeRemainingSeconds?: number) {
    const quiz = this.getQuiz(quizId);
    if (!quiz || quiz.status === 'completed') return;

    quiz.status = 'paused';
    if (timeRemainingSeconds !== undefined) {
      quiz.timeRemaining = timeRemainingSeconds;
    }
    this.notify();
  }

  /**
   * Wznowienie zatrzymanego quizu
   */
  public resumeQuiz(quizId: string): QuizItem | undefined {
    const quiz = this.getQuiz(quizId);
    if (!quiz) return undefined;
    quiz.status = 'active';
    this.notify();
    return quiz;
  }

  /**
   * Zakończenie quizu i podsumowanie
   */
  public completeQuiz(quizId: string): QuizItem {
    const quiz = this.getQuiz(quizId);
    if (!quiz) throw new Error('Quiz nie istnieje');

    let correctCount = 0;
    let earnedPoints = 0;
    let maxPoints = 0;

    quiz.questions.forEach((q) => {
      const qPoints = typeof q.points === 'number' && q.points > 0 ? q.points : 1;
      maxPoints += qPoints;
      if (q.isCorrect === true) {
        correctCount++;
        earnedPoints += qPoints;
      }
    });

    const safeMax = Math.max(1, maxPoints || quiz.questions.length || 1);
    const scorePct = Math.min(100, Math.max(0, Math.round((earnedPoints / safeMax) * 100)));

    quiz.score = scorePct;
    quiz.earnedPoints = earnedPoints;
    quiz.maxPoints = maxPoints || quiz.questions.length;
    quiz.scorePercentage = scorePct;
    quiz.status = 'completed';
    quiz.completedAt = new Date().toISOString();

    // Wnioski: mocne i słabe strony (Stage 4.5)
    // Słabe zagadnienia zalecane do powtórki bazują WYŁĄCZNIE na faktycznie błędnych odpowiedziach
    const weak: string[] = [];
    const strong: string[] = [];
    quiz.questions.forEach((q) => {
      const label = q.subtopic || (q.question.length > 40 ? q.question.slice(0, 40) + '...' : q.question);
      if (q.isCorrect === true) {
        if (!strong.includes(label)) strong.push(label);
      } else if (q.isCorrect === false) {
        if (!weak.includes(label)) weak.push(label);
      }
    });

    // Jeśli uczeń odpowiedział bezbłędnie (100% poprawnych) -> słabe pojęcia są bezwzględnie puste
    if (correctCount === quiz.questions.length) {
      weak.length = 0;
    }

    quiz.strongConcepts = strong;
    quiz.weakConcepts = weak;

    difficultyService.recordQuizScore(quiz.subject, quiz.topic, scorePct);
    this.notify();
    this.emitLearningEvent({
      eventId: `quiz_completed:${quiz.id}`,
      type: 'quiz_completed',
      quizId: quiz.id,
      subject: quiz.subject,
      topic: quiz.topic,
      difficulty: quiz.difficulty || quiz.settings?.difficulty || 'medium',
      scorePercent: scorePct,
      correctCount,
      totalQuestions: quiz.questions.length,
      concepts: weak
    });
    return quiz;
  }

  /**
   * Zmienia nazwę quizu i utrwala ją (Stage 4.2)
   */
  public updateQuizTitle(quizId: string, newTitle: string): QuizItem | null {
    const quiz = this.getQuiz(quizId);
    if (!quiz) return null;
    const clean = newTitle.trim();
    if (clean) {
      quiz.title = clean;
      this.notify();
    }
    return quiz;
  }

  /**
   * Tworzy nowy quiz tylko z pytań, w których popełniono błąd
   */
  public createMistakesReviewQuiz(quizId: string): QuizItem | null {
    const original = this.getQuiz(quizId);
    if (!original) return null;

    const wrongQuestions = original.questions
      .filter((q) => q.isCorrect === false)
      .map((q, idx) => ({
        ...q,
        id: `q-review-${Date.now()}-${idx}`,
        userAnswerIndex: undefined,
        isCorrect: undefined
      }));

    if (wrongQuestions.length === 0) return null;

    return this.createQuiz({
      title: `Powtórka błędów: ${original.title}`,
      summary: `Powtórka ${wrongQuestions.length} pytań, w których popełniono błąd w quizie: ${original.title}.`,
      subject: original.subject,
      topic: original.topic,
      settings: {
        ...original.settings,
        questionCount: wrongQuestions.length,
        source: 'mistakes'
      },
      questions: wrongQuestions
    });
  }

  /**
   * Tworzy fiszki z błędnych odpowiedzi quizu i natychmiast zapisuje je w ekosystemie fiszek
   */
  public createFlashcardsFromQuizMistakes(
    quizId: string,
    categoryName?: string,
    topicName?: string
  ): FlashcardDeck | null {
    const quiz = this.getQuiz(quizId);
    if (!quiz) return null;

    const wrongQuestions = quiz.questions.filter((q) => q.isCorrect === false);
    if (wrongQuestions.length === 0) return null;

    const cards = wrongQuestions.map((q) => {
      const correctOption = q.options[q.correctIndex] || 'Poprawna odpowiedź';
      return {
        front: q.question,
        back: `${correctOption}\n\n💡 Wyjaśnienie: ${q.explanation}`,
        explanation: q.explanation
      };
    });

    const targetCategory = categoryName || quiz.subject || 'Quizy i Błędy';
    const targetTopic = topicName || quiz.topic || 'Powtórka';

    return this.createDeck({
      title: `Błędy z quizu: ${quiz.title}`,
      categoryName: targetCategory,
      topicName: targetTopic,
      cards
    });
  }

  public mergeRemoteEcosystem(
    payload: {
      flashcardCategories?: FlashcardCategory[];
      flashcards?: FlashcardDeck[];
      quizzes?: QuizItem[];
    },
    options?: {
      deletedCategoryIds?: Iterable<string>;
      deletedDeckIds?: Iterable<string>;
      deletedQuizIds?: Iterable<string>;
      preferServerOnConflict?: boolean;
    }
  ): boolean {
    if (isNonPersonalizedMode()) return false;
    let changed = false;

    if (Array.isArray(payload.flashcardCategories) || options?.deletedCategoryIds) {
      const nextCats = mergeFlashcardCategories(
        payload.flashcardCategories || [],
        this.categories,
        {
          deletedIds: options?.deletedCategoryIds,
          preferIncoming: options?.preferServerOnConflict
        }
      ) as FlashcardCategory[];
      if (JSON.stringify(nextCats) !== JSON.stringify(this.categories)) {
        this.categories = nextCats;
        changed = true;
      }
    }

    if (Array.isArray(payload.flashcards) || options?.deletedDeckIds) {
      const nextDecks = mergeFlashcardDecks(payload.flashcards || [], this.decks, {
        deletedIds: options?.deletedDeckIds,
        preferIncoming: options?.preferServerOnConflict
      }) as FlashcardDeck[];
      if (JSON.stringify(nextDecks) !== JSON.stringify(this.decks)) {
        this.decks = nextDecks;
        changed = true;
      }
    }

    if (Array.isArray(payload.quizzes) || options?.deletedQuizIds) {
      const nextQuizzes = mergeQuizzes(payload.quizzes || [], this.quizzes, {
        deletedIds: options?.deletedQuizIds,
        preferIncoming: options?.preferServerOnConflict
      }) as QuizItem[];
      if (JSON.stringify(nextQuizzes) !== JSON.stringify(this.quizzes)) {
        this.quizzes = nextQuizzes;
        changed = true;
      }
    }

    if (changed) {
      this.saveAll();
      this.listeners.forEach((fn) => {
        try { fn(); } catch {}
      });
    }
    return changed;
  }

  public reset() {
    this.categories = [];
    this.decks = [];
    this.quizzes = [];
    this.confirmedEventIds.clear();
    this.clearOutboxRetryTimer();
    const storage = getSafeStorage();
    if (storage) {
      try {
        storage.removeItem('kerykio_guest_categories_v5');
        storage.removeItem('kerykio_guest_decks_v5');
        storage.removeItem('kerykio_guest_quizzes_v5');
        storage.removeItem(STORAGE_CATEGORIES_V4);
        storage.removeItem(STORAGE_DECKS_V4);
        storage.removeItem(STORAGE_QUIZZES_V4);
      } catch {}
    }
    this.listeners.forEach((fn) => {
      try { fn(); } catch {}
    });
  }
}

export const ecosystemService = new EcosystemService();

// Rejestracja w goalService do automatycznego obliczania postępów celów
import('./goalService.ts').then(({ registerGoalEcosystem }) => {
  registerGoalEcosystem(ecosystemService);
}).catch(() => {});

// Rejestracja w statisticsService (Stage 6 - Single Source of Truth)
import('./statisticsService.ts').then(({ registerStatisticsEcosystem }) => {
  registerStatisticsEcosystem(ecosystemService);
}).catch(() => {});
