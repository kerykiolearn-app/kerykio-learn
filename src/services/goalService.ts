import type { LearningGoal } from '../types/index.ts';
import { statisticsService } from './statisticsService.ts';
import { authService } from './authService.ts';
import { learningPlanService } from './learningPlanService.ts';
import {
  canPersistUserData,
  isNonPersonalizedMode,
  registerNonPersonalizedResetHandler
} from './modeIsolation.ts';
import { mergeCollectionById } from '../utils/accountSyncMerge.ts';
import { safeSetLocalStorageItem } from '../utils/storageQuota.ts';

let _ecosystemService: any = null;

export function registerGoalEcosystem(eco: any) {
  _ecosystemService = eco;
}

const STORAGE_GOALS_KEY = 'kerykio_learn_goals_v3';
const GOAL_LOCAL_STORAGE_SOFT_LIMIT = 250_000;

/**
 * Tworzy bezpieczną kopię celów do lokalnego cache `localStorage`, redukując
 * ciężkie załączniki Base64 (> 60 KB), aby nie wyczerpywać 5 MB limitu mobilnego
 * przy zachowaniu pełnych danych w pamięci i chmurze.
 */
export function sanitizeGoalsForLocalStorage(goals: LearningGoal[]): LearningGoal[] {
  return goals.map((goal) => {
    if (!Array.isArray(goal.attachments) || goal.attachments.length === 0) {
      return goal;
    }
    return {
      ...goal,
      attachments: goal.attachments.map((att) => {
        if (!att) return att;
        const rawUrl = typeof att.url === 'string' ? att.url : '';
        const rawContent = typeof att.content === 'string' ? att.content : '';
        const hasOversizedUrl = rawUrl.length > 60_000;
        const hasOversizedContent = rawContent.length > 15_000;
        if (!hasOversizedUrl && !hasOversizedContent) {
          return att;
        }
        return {
          ...att,
          url: hasOversizedUrl ? (att.type === 'image' ? '' : rawUrl.slice(0, 500)) : att.url,
          content: hasOversizedContent ? rawContent.slice(0, 15_000) : att.content
        };
      })
    };
  });
}

function persistGoalsToLocalStorage(key: string, goals: LearningGoal[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const rawJson = JSON.stringify(goals);
    if (rawJson.length <= GOAL_LOCAL_STORAGE_SOFT_LIMIT && safeSetLocalStorageItem(key, rawJson)) {
      return;
    }
    const sanitizedJson = JSON.stringify(sanitizeGoalsForLocalStorage(goals));
    safeSetLocalStorageItem(key, sanitizedJson);
  } catch (e) {
    console.warn('Błąd zapisu celów:', e);
  }
}

type GoalListener = (goals?: LearningGoal[]) => void;

class GoalService {
  private goals: LearningGoal[] = [];
  private listeners: Set<GoalListener> = new Set();

  constructor() {
    this.init();
    registerNonPersonalizedResetHandler(() => {
      this.goals = [];
      const currentGoals = this.getGoals();
      this.listeners.forEach((fn) => {
        try { fn(currentGoals); } catch {}
      });
    });
    authService.registerResetHandler(() => {
      this.reset();
    });
    authService.subscribe((account) => {
      this.reloadForUser(account && !account.isGuest ? account.id : undefined);
    });
    learningPlanService.subscribe(() => {
      this.recalculateAllGoalProgress();
    });
  }

  public getStorageKey(): string {
    try {
      const acc = authService.getCurrentAccount();
      if (acc && !acc.isGuest && acc.id) {
        return `kerykio_user_${acc.id}_goals_v4`;
      }
    } catch {}
    return 'kerykio_guest_goals_v4';
  }

  private init() {
    this.reloadForUser();
  }

  public reloadForUser(userId?: string) {
    if (isNonPersonalizedMode()) {
      this.goals = [];
      const currentGoals = this.getGoals();
      this.listeners.forEach((fn) => {
        try { fn(currentGoals); } catch {}
      });
      return;
    }
    const storage = typeof globalThis !== 'undefined' ? (globalThis as any).localStorage : null;
    if (!storage) return;
    try {
      const key = userId ? `kerykio_user_${userId}_goals_v4` : this.getStorageKey();
      const saved = storage.getItem(key);
      if (saved) {
        this.goals = JSON.parse(saved);
      } else {
        const legacy = storage.getItem(STORAGE_GOALS_KEY);
        if (legacy && (!userId || key === 'kerykio_guest_goals_v4')) {
          this.goals = JSON.parse(legacy);
        } else {
          this.goals = [];
        }
      }
    } catch (e) {
      console.warn('Błąd wczytywania celów:', e);
      this.goals = [];
    }
    this.recalculateAllGoalProgress();
    const currentGoals = this.getGoals();
    this.listeners.forEach((fn) => {
      try { fn(currentGoals); } catch {}
    });
  }

  public reset() {
    this.goals = [];
    const storage = typeof globalThis !== 'undefined' ? (globalThis as any).localStorage : null;
    if (storage) {
      try {
        storage.removeItem('kerykio_guest_goals_v4');
        storage.removeItem(STORAGE_GOALS_KEY);
      } catch {}
    }
    const currentGoals = this.getGoals();
    this.listeners.forEach((fn) => {
      try { fn(currentGoals); } catch {}
    });
  }

  public subscribe(listener: GoalListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    if (canPersistUserData()) {
      persistGoalsToLocalStorage(this.getStorageKey(), this.goals);
    }
    const currentGoals = this.getGoals();
    this.listeners.forEach((fn) => {
      try {
        fn(currentGoals);
      } catch (e) {
        console.error('Błąd listenera celów:', e);
      }
    });
  }

  public getGoals(): LearningGoal[] {
    if (isNonPersonalizedMode()) return [];
    return [...this.goals];
  }

  public getGoal(id: string): LearningGoal | undefined {
    return this.goals.find((g) => g.id === id);
  }

  public getGoalUrgency(goal: LearningGoal): 'normal' | 'upcoming' | 'urgent' | 'overdue' | 'none' {
    return this.getDeadlineStatus(goal.targetDate).status;
  }

  public isChatGoal(goal: LearningGoal): boolean {
    return (
      goal.source === 'chat' ||
      (typeof goal.description === 'string' && goal.description.includes('Automatycznie wykryto w czacie'))
    );
  }

  /**
   * Tworzenie nowego celu edukacyjnego
   */
  public createGoal(params: {
    title: string;
    category?: string;
    targetDate?: string;
    subject?: string;
    description?: string;
    topics?: string[];
    source?: LearningGoal['source'];
    notes?: string;
    attachments?: LearningGoal['attachments'];
    savedInNotebook?: boolean;
  }): LearningGoal {
    const cleanTitle = params.title.trim();
    if (!cleanTitle) throw new Error('Tytuł celu nie może być pusty');

    const newGoal: LearningGoal = {
      id: `goal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      category: params.category?.trim() || 'Egzamin / Sprawdzian',
      targetDate: params.targetDate?.trim() || undefined,
      subject: params.subject?.trim() || undefined,
      description: params.description?.trim() || undefined,
      topics: (params.topics || []).map((t) => t.trim()).filter(Boolean),
      progressPercent: 0,
      completed: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      source: params.source || 'manual',
      notes: params.notes?.trim() || undefined,
      attachments: params.attachments && params.attachments.length > 0 ? params.attachments : undefined,
      savedInNotebook: params.savedInNotebook || false
    };

    // Oblicz początkowy postęp na podstawie powiązanych danych
    if (isNonPersonalizedMode()) {
      return newGoal;
    }

    newGoal.progressPercent = this.calculateGoalProgress(newGoal);
    newGoal.completed = newGoal.progressPercent >= 100;

    this.goals.unshift(newGoal);
    this.notify();
    return newGoal;
  }

  private emitGoalCompletedIfTransitioned(goal: LearningGoal, wasCompleted: boolean): void {
    if (!wasCompleted && goal.completed && _ecosystemService?.reportLearningEvent) {
      void _ecosystemService.reportLearningEvent({
        eventId: `goal_completed:${goal.id}`,
        type: 'goal_completed',
        goalId: goal.id,
        goalTitle: goal.title,
        subject: goal.subject || goal.category
      });
    }
  }

  public updateGoal(id: string, updates: Partial<LearningGoal>) {
    if (isNonPersonalizedMode()) return;
    const goal = this.goals.find((g) => g.id === id);
    if (!goal) return;

    const wasCompleted = Boolean(goal.completed);
    Object.assign(goal, updates, { updatedAt: new Date().toISOString() });
    if (updates.progressPercent === undefined) {
      goal.progressPercent = this.calculateGoalProgress(goal);
    }
    if (updates.completed === undefined) {
      goal.completed = (goal.progressPercent || 0) >= 100;
    } else if (updates.completed) {
      goal.progressPercent = 100;
    }
    this.notify();
    this.emitGoalCompletedIfTransitioned(goal, wasCompleted);
  }

  public deleteGoal(id: string) {
    if (isNonPersonalizedMode()) return;
    this.goals = this.goals.filter((g) => g.id !== id);
    this.notify();
  }

  public addTopicToGoal(goalId: string, topicName: string): boolean {
    if (isNonPersonalizedMode()) return false;
    const clean = topicName.trim();
    if (!clean) return false;

    const goal = this.goals.find((g) => g.id === goalId);
    if (!goal) return false;

    if (!goal.topics) goal.topics = [];
    if (!goal.topics.some((t: string) => t.toLowerCase() === clean.toLowerCase())) {
      goal.topics.push(clean);
      goal.updatedAt = new Date().toISOString();
      const wasCompleted = Boolean(goal.completed);
      goal.progressPercent = this.calculateGoalProgress(goal);
      goal.completed = goal.progressPercent >= 100;
      this.notify();
      this.emitGoalCompletedIfTransitioned(goal, wasCompleted);
      return true;
    }
    return false;
  }

  public removeTopicFromGoal(goalId: string, topicName: string) {
    if (isNonPersonalizedMode()) return;
    const goal = this.goals.find((g) => g.id === goalId);
    if (!goal || !goal.topics) return;

    goal.topics = goal.topics.filter((t: string) => t.toLowerCase() !== topicName.toLowerCase());
    goal.updatedAt = new Date().toISOString();
    goal.progressPercent = this.calculateGoalProgress(goal);
    goal.completed = goal.progressPercent >= 100;
    this.notify();
  }

  /**
   * AUTOMATYCZNY ALGORYTM OBLICZANIA POSTĘPU CELU (STAGE 5.3)
   * Dynamicznie łączy:
   * 1. Ukończone quizy w tematach celu i ich wynik (waga bazowa 35%)
   * 2. Opanowane fiszki w tematach celu (waga bazowa 30%)
   * 3. Zrealizowane etapy powiązanych planów nauki (waga bazowa 25%)
   * 4. Pokrycie kluczowych zagadnień celu aktywnościami (waga bazowa 15%)
   * Gwarantuje determinizm, odporność na dzielenie przez zero i skalowanie do 100%.
   */
  public calculateGoalProgress(goal: LearningGoal): number {
    const topics = (goal.topics || []).map((t: string) => t.toLowerCase().trim()).filter(Boolean);
    const subject = (goal.subject || '').toLowerCase().trim();
    const title = (goal.title || '').toLowerCase().trim();

    const allQuizzes = _ecosystemService ? _ecosystemService.getQuizzes() : [];
    const allCards = _ecosystemService ? _ecosystemService.getAllCards() : [];
    const stats = statisticsService.getStatistics();
    const allPlans = learningPlanService ? learningPlanService.getPlans() : [];

    // 1. Filtruj quizy powiązane z celem (po ID celu, temacie, tytule lub przedmiocie)
    const relatedQuizzes = allQuizzes.filter((q: any) => {
      if (q.goalId && q.goalId === goal.id) return true;
      const qSub = (q.subject || '').toLowerCase().trim();
      const qTop = (q.topic || '').toLowerCase().trim();
      if (subject && (qSub.includes(subject) || subject.includes(qSub))) return true;
      if (topics.some((t: string) => qTop.includes(t) || t.includes(qTop))) return true;
      if (title && (qTop.includes(title) || title.includes(qTop))) return true;
      return false;
    });

    const completedQuizzes = relatedQuizzes.filter((q: any) => q.status === 'completed');

    // 2. Filtruj fiszki powiązane z celem
    const relatedCards = allCards.filter((c: any) => {
      const cTop = (c.topic || '').toLowerCase().trim();
      if (topics.some((t: string) => cTop.includes(t) || t.includes(cTop))) return true;
      if (title && (cTop.includes(title) || title.includes(cTop))) return true;
      return false;
    });

    // 3. Filtruj plany nauki powiązane z celem
    const relatedPlans = allPlans.filter((p: any) => {
      const pSub = (p.subject || '').toLowerCase().trim();
      const pTop = (p.topic || '').toLowerCase().trim();
      const pTitle = (p.title || '').toLowerCase().trim();
      if (subject && (pSub.includes(subject) || subject.includes(pSub))) return true;
      if (topics.some((t: string) => pTop.includes(t) || t.includes(pTop) || pTitle.includes(t) || t.includes(pTitle))) return true;
      if (title && (pTop.includes(title) || title.includes(pTop) || pTitle.includes(title) || title.includes(pTitle))) return true;
      return false;
    });

    const metrics: { score: number; weight: number }[] = [];

    // Składnik A: Quizy (waga bazowa 35)
    if (completedQuizzes.length > 0) {
      const avgScore = completedQuizzes.reduce((acc: number, q: any) => acc + (q.score || 0), 0) / completedQuizzes.length;
      metrics.push({ score: Math.min(1, Math.max(0, avgScore / 100)), weight: 35 });
    } else if (relatedQuizzes.length === 0 && topics.length === 0 && stats.quizzesAverageScore > 0) {
      metrics.push({ score: Math.min(1, stats.quizzesAverageScore / 100), weight: 15 });
    }

    // Składnik B: Fiszki (waga bazowa 30)
    if (relatedCards.length > 0) {
      const masteredCards = relatedCards.filter((c: any) => c.status === 'mastered').length;
      metrics.push({ score: masteredCards / relatedCards.length, weight: 30 });
    } else if (topics.length === 0 && stats.flashcardsMasteredCount > 0) {
      const cardRatio = Math.min(1, stats.flashcardsMasteredCount / Math.max(1, stats.flashcardsReviewedCount || 10));
      metrics.push({ score: cardRatio, weight: 15 });
    }

    // Składnik C: Plany nauki (waga bazowa 25)
    if (relatedPlans.length > 0) {
      let totalSteps = 0;
      let doneSteps = 0;
      relatedPlans.forEach((p: any) => {
        const mCount = p.milestones?.length || 0;
        const cCount = p.completedSteps?.length || 0;
        totalSteps += mCount;
        doneSteps += Math.min(cCount, mCount);
      });
      if (totalSteps > 0) {
        metrics.push({ score: doneSteps / totalSteps, weight: 25 });
      }
    }

    // Składnik D: Pokrycie tematów (waga bazowa 15)
    if (topics.length > 0) {
      let coveredCount = 0;
      topics.forEach((t: string) => {
        const hasQuiz = completedQuizzes.some((q: any) => (q.topic || '').toLowerCase().includes(t));
        const hasCards = relatedCards.some((c: any) => (c.topic || '').toLowerCase().includes(t) && c.status === 'mastered');
        const hasPlan = relatedPlans.some((p: any) => {
          const inTitle = (p.title || '').toLowerCase().includes(t);
          const inTopic = (p.topic || '').toLowerCase().includes(t);
          const hasStep = (p.completedSteps?.length || 0) > 0;
          return (inTitle || inTopic) && hasStep;
        });
        if (hasQuiz || hasCards || hasPlan) coveredCount += 1;
      });
      metrics.push({ score: coveredCount / topics.length, weight: 15 });
    } else if (metrics.length === 0) {
      // Domyślne pokrycie jeśli brak zdefiniowanych pod-tematów i materiałów
      const generalCover = Math.min(1, (completedQuizzes.length + (relatedCards.length > 0 ? 1 : 0) + (relatedPlans.length > 0 ? 1 : 0)) / 2);
      if (generalCover > 0) {
        metrics.push({ score: generalCover, weight: 20 });
      }
    }

    if (metrics.length === 0) {
      return 0;
    }

    const totalWeight = metrics.reduce((acc, m) => acc + m.weight, 0);
    if (totalWeight === 0) return 0;

    const weightedScore = metrics.reduce((acc, m) => acc + (m.score * m.weight), 0);
    const finalPercent = Math.min(100, Math.max(0, Math.round((weightedScore / totalWeight) * 100)));

    return finalPercent;
  }

  /**
   * Przelicza postęp dla wszystkich celów w tle po każdej aktywności
   */
  public recalculateAllGoalProgress() {
    let changed = false;
    const newlyCompleted: LearningGoal[] = [];
    this.goals.forEach((g) => {
      // Jeśli cel został manualnie oznaczony jako ukończony (completed === true i 100%), nie zaniżaj go w tle
      if (g.completed && g.progressPercent === 100) {
        return;
      }
      const wasCompleted = Boolean(g.completed);
      const newProgress = this.calculateGoalProgress(g);
      if (g.progressPercent !== newProgress) {
        g.progressPercent = newProgress;
        g.completed = newProgress >= 100;
        if (!wasCompleted && g.completed) {
          newlyCompleted.push(g);
        }
        changed = true;
      }
    });
    if (changed) {
      this.notify();
      for (const completedGoal of newlyCompleted) {
        this.emitGoalCompletedIfTransitioned(completedGoal, false);
      }
    }
  }

  /**
   * Obliczenie statusu terminu celu (wymóg 27: >7 dni normalny, 3-7 dni żółty, <=2 dni czerwony, po terminie czerwony + alert)
   */
  public getDeadlineStatus(targetDate?: string): {
    daysRemaining: number | null;
    status: 'normal' | 'upcoming' | 'urgent' | 'overdue' | 'none';
    label: string;
    accentClass: string;
  } {
    if (!targetDate) {
      return {
        daysRemaining: null,
        status: 'none',
        label: 'Bez terminu',
        accentClass: 'text-slate-400 bg-slate-800/40 border-slate-700/50'
      };
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const deadline = new Date(targetDate);
    deadline.setHours(0, 0, 0, 0);

    const diffTime = deadline.getTime() - today.getTime();
    const daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (daysRemaining < 0) {
      const pastDays = Math.abs(daysRemaining);
      return {
        daysRemaining,
        status: 'overdue',
        label: `Po terminie (${pastDays} ${pastDays === 1 ? 'dzień' : 'dni'} temu)`,
        accentClass: 'text-rose-300 bg-rose-950/60 border-rose-500/50'
      };
    }

    if (daysRemaining <= 2) {
      return {
        daysRemaining,
        status: 'urgent',
        label: daysRemaining === 0 ? 'Dzisiaj!' : daysRemaining === 1 ? 'Jutro!' : 'Za 2 dni',
        accentClass: 'text-rose-300 bg-rose-950/60 border-rose-500/50 animate-pulse'
      };
    }

    if (daysRemaining <= 7) {
      return {
        daysRemaining,
        status: 'upcoming',
        label: `Za ${daysRemaining} dni`,
        accentClass: 'text-amber-300 bg-amber-950/50 border-amber-500/40'
      };
    }

    return {
      daysRemaining,
      status: 'normal',
      label: `Za ${daysRemaining} dni (${deadline.toLocaleDateString('pl-PL')})`,
      accentClass: 'text-slate-300 bg-slate-800/60 border-slate-700/40'
    };
  }

  /**
   * Wykrywa polecenie usunięcia celu w wiadomości czatu (np. "usuń cel ze sprawdzianem", "skasuj ten cel", "usuń z celów")
   */
  public parseGoalDeleteIntent(text: string): ParsedGoalDeleteIntent | null {
    if (!text) return null;
    const trimmed = text.trim();
    const lower = trimmed.toLowerCase();

    // Sprawdzenie ogólnych poleceń czyszczenia celów
    if (
      /^(?:wyczy[sś][cć]\s+(?:wszystkie\s+)?cele(?:\s+z\s+czatu)?|usu[nń]\s+(?:wszystkie\s+)?cele(?:\s+z\s+czatu)?|skasuj\s+(?:wszystkie\s+)?cele(?:\s+z\s+czatu)?|zapomnij\s+wszystkie\s+cele)$/i.test(
        lower
      )
    ) {
      return {
        rawTarget: 'wszystkie cele',
        cleanedTarget: 'wszystkie cele',
        isThisGoal: false,
        isClearAll: true
      };
    }

    // Wzorce: usuń cel / skasuj cel / wykasuj cel / anuluj cel / usuń z celów / skasuj z celów / zapomnij o celu
    const triggerRegex =
      /^(?:usu[nń]|skasuj|wykasuj|anuluj|zapomnij\s+o)\s+(?:z\s+cel[oó]w\s+|m[oó]j\s+cel\b|ten\s+cel\b|cel\b|cele\b)(?:\s+prosz[eę])?[:\s,]+(?:o\s+tym\s+[zż]e|[zż]e|o|to[:\s]*|i[zż])?[:\s,]*(.*)$/is;

    const directMatch = trimmed.match(triggerRegex);

    let rawTarget = '';
    let isThisGoal = false;

    if (directMatch) {
      rawTarget = (directMatch[1] || '').trim();
    } else {
      // Skrócone formy: "usuń ten cel", "skasuj ten cel", "usuń cel", "anuluj cel"
      if (/^(?:usu[nń]|skasuj|wykasuj|anuluj)\s+(?:ten\s+cel|bie[zż][aą]cy\s+cel|ostatni\s+cel|cel)$/i.test(trimmed)) {
        rawTarget = 'ten cel';
        isThisGoal = true;
      } else {
        return null;
      }
    }

    let cleanedTarget = rawTarget
      .replace(/^[#*\d.\s]+/, '')
      .replace(/[*:]+$/, '')
      .trim();

    if (!cleanedTarget || /^(?:ten\s+cel|bie[zż][aą]cy\s+cel|ostatni\s+cel|go|to)$/i.test(cleanedTarget.toLowerCase())) {
      isThisGoal = true;
      cleanedTarget = 'ten cel';
    }

    const isClearAll =
      /^(?:wszystko|wszystkie\s+cele|ca[lł]e\s+cele|wszystkie)$/i.test(cleanedTarget.toLowerCase());

    return {
      rawTarget,
      cleanedTarget,
      isThisGoal,
      isClearAll
    };
  }

  /**
   * Usuwa z bazy celów WYŁĄCZNIE cele, które zostały utworzone przez czat (source === 'chat' lub auto-wykryte).
   * Cele utworzone ręcznie przez użytkownika w module Celów lub planach są chronione i nie mogą być usunięte z poziomu czatu.
   */
  public deleteMatchingChatGoals(
    target: string,
    attachedGoalId?: string
  ): {
    deletedGoals: LearningGoal[];
    blockedNonChatGoals: LearningGoal[];
    isClearAll: boolean;
  } {
    const trimmed = (target || '').trim();
    const lower = trimmed.toLowerCase();

    // 1. Usunięcie wszystkich celów utworzonych z czatu
    if (/^(?:wszystko|wszystkie\s+cele|ca[lł]e\s+cele|wszystkie)$/i.test(lower)) {
      const chatGoals = this.goals.filter((g) => this.isChatGoal(g));
      const nonChatGoals = this.goals.filter((g) => !this.isChatGoal(g));
      for (const g of chatGoals) {
        this.deleteGoal(g.id);
      }
      return {
        deletedGoals: chatGoals,
        blockedNonChatGoals: nonChatGoals,
        isClearAll: true
      };
    }

    // 2. Jeśli wskazano "ten cel" i jest attachedGoalId
    if ((!trimmed || /^(?:ten\s+cel|bie[zż][aą]cy\s+cel|ostatni\s+cel)$/i.test(lower)) && attachedGoalId) {
      const attachedGoal = this.getGoal(attachedGoalId);
      if (attachedGoal) {
        if (this.isChatGoal(attachedGoal)) {
          this.deleteGoal(attachedGoal.id);
          return { deletedGoals: [attachedGoal], blockedNonChatGoals: [], isClearAll: false };
        } else {
          return { deletedGoals: [], blockedNonChatGoals: [attachedGoal], isClearAll: false };
        }
      }
    }

    // 3. Wyszukiwanie pasujących celów po tytule, przedmiocie i tematach
    const normalize = (s: string) =>
      s
        .toLowerCase()
        .replace(/[.,/#!$%^&*;:{}=\-_`~()?"'„”]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const cleanTarget = normalize(trimmed)
      .replace(/^(?:ze\s+|z\s+|o\s+|na\s+|do\s+)/, '')
      .trim();

    const tokens = cleanTarget
      .split(' ')
      .filter((t) => t.length >= 3 && !['cel', 'celu', 'cele', 'ten', 'mam', 'jest'].includes(t));

    const matchedGoals: LearningGoal[] = [];

    for (const g of this.goals) {
      const fullText = normalize(`${g.title} ${g.subject || ''} ${(g.topics || []).join(' ')} ${g.description || ''}`);

      if (fullText.includes(cleanTarget) || (cleanTarget.length >= 4 && fullText.includes(cleanTarget))) {
        matchedGoals.push(g);
        continue;
      }

      if (tokens.length > 0) {
        const matchCount = tokens.filter((t) => fullText.includes(t)).length;
        if (matchCount >= Math.min(2, tokens.length) || (tokens.length === 1 && matchCount === 1)) {
          matchedGoals.push(g);
        }
      }
    }

    // Jeśli target to "ten cel" lub pusty i nie ma attachedGoalId, bierzemy najnowszy cel utworzony przez czat
    if (matchedGoals.length === 0 && (!trimmed || /^(?:ten\s+cel|bie[zż][aą]cy\s+cel|ostatni\s+cel)$/i.test(lower))) {
      const latestChatGoal = this.goals.find((g) => this.isChatGoal(g));
      if (latestChatGoal) {
        matchedGoals.push(latestChatGoal);
      }
    }

    // Rozdzielenie celów na czatowe oraz utworzone poza czatem
    const chatGoals: LearningGoal[] = [];
    const blockedNonChatGoals: LearningGoal[] = [];

    for (const g of matchedGoals) {
      if (this.isChatGoal(g)) {
        chatGoals.push(g);
      } else {
        blockedNonChatGoals.push(g);
      }
    }

    // Realne usunięcie WYŁĄCZNIE celów z czatu
    for (const g of chatGoals) {
      this.deleteGoal(g.id);
    }

    return {
      deletedGoals: chatGoals,
      blockedNonChatGoals,
      isClearAll: false
    };
  }

  /**
   * Scala zdalne cele edukacyjne z chmury z bieżącym stanem konta.
   */
  public mergeRemoteGoals(
    remoteGoals: LearningGoal[],
    options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean }
  ): boolean {
    if (isNonPersonalizedMode() || (!Array.isArray(remoteGoals) && !options?.deletedIds)) return false;
    const merged = mergeCollectionById(remoteGoals || [], this.goals, {
      deletedIds: options?.deletedIds,
      preferIncoming: options?.preferServerOnConflict
    }) as LearningGoal[];
    if (JSON.stringify(merged) === JSON.stringify(this.goals)) {
      return false;
    }
    this.goals = merged;
    this.recalculateAllGoalProgress();
    if (canPersistUserData() && typeof localStorage !== 'undefined') {
      persistGoalsToLocalStorage(this.getStorageKey(), this.goals);
    }
    const currentGoals = this.getGoals();
    this.listeners.forEach((fn) => {
      try { fn(currentGoals); } catch {}
    });
    return true;
  }
}

export interface ParsedGoalDeleteIntent {
  rawTarget: string;
  cleanedTarget: string;
  isThisGoal: boolean;
  isClearAll: boolean;
}

export const goalService = new GoalService();
