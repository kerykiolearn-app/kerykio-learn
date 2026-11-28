import type {
  StepByStepGuide,
  TechDiagnosis,
  TechHypothesisDeepening,
  TechStepDeepening,
  Attachment
} from '../types/index.ts';
import { buildShortTitleFallback } from '../utils/supportReportHelpers.ts';
import { authService } from './authService.ts';
import {
  canPersistUserData,
  isNonPersonalizedMode,
  registerNonPersonalizedResetHandler
} from './modeIsolation.ts';
import { mergeHelpHistory, mergeSupportHistory } from '../utils/accountSyncMerge.ts';

export interface HelpTaskState {
  status: 'idle' | 'running' | 'completed' | 'error';
  progress: number;
  stepText: string;
  query: string;
  guide: StepByStepGuide | null;
  error?: string;
  startedAt: number;
  isMinimized?: boolean;
  attachments?: Attachment[];
}

export interface SupportTaskState {
  status: 'idle' | 'running' | 'completed' | 'error';
  progress: number;
  telemetryMessage: string;
  deviceIndex: number;
  query: string;
  diagnosis: TechDiagnosis | null;
  error?: string;
  startedAt: number;
}

export interface PersistentHelpHistoryItem {
  id: string;
  assistanceId?: string;
  timestamp: string;
  query: string;
  category: string;
  guide: StepByStepGuide;
  completed?: boolean;
}

export interface PersistentSupportHistoryItem {
  id: string;
  title?: string;
  timestamp: string;
  createdAt?: string;
  updatedAt?: string;
  query: string;
  diagnosis: TechDiagnosis;
  status?: 'diagnosed' | 'in_progress' | 'resolved';
  completed?: boolean;
}

type TaskListener = () => void;

class BackgroundTaskService {
  private helpTask: HelpTaskState = {
    status: 'idle',
    progress: 0,
    stepText: '',
    query: '',
    guide: null,
    startedAt: 0,
    isMinimized: false
  };

  private pendingCompletionGuide: StepByStepGuide | null = null;
  private currentActiveTab: string = 'help';

  private supportTask: SupportTaskState = {
    status: 'idle',
    progress: 0,
    telemetryMessage: '',
    deviceIndex: 0,
    query: '',
    diagnosis: null,
    startedAt: 0
  };

  private listeners: Set<TaskListener> = new Set();

  constructor() {
    authService.registerResetHandler(() => {
      this.resetAll();
    });
    registerNonPersonalizedResetHandler(() => {
      this.resetAll();
    });
    authService.subscribe(() => {
      this.notify();
    });
  }

  public subscribe(listener: TaskListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((l) => {
      try { l(); } catch {}
    });
  }

  // --- Active Tab & Minimization Sync ---
  public setCurrentActiveTab(tab: string): void {
    this.currentActiveTab = tab;
    // Jeśli użytkownik wychodzi z zakładki pomocy podczas generowania, automatycznie minimalizuj do tła
    if (tab !== 'help' && this.helpTask.status === 'running' && !this.helpTask.isMinimized) {
      this.minimizeHelpTask(true);
    }
  }

  public getCurrentActiveTab(): string {
    return this.currentActiveTab;
  }

  public minimizeHelpTask(minimized: boolean = true): void {
    this.helpTask = {
      ...this.helpTask,
      isMinimized: minimized
    };
    this.notify();
  }

  public isHelpTaskMinimized(): boolean {
    return !!this.helpTask.isMinimized;
  }

  public getPendingCompletionGuide(): StepByStepGuide | null {
    return this.pendingCompletionGuide;
  }

  public clearPendingCompletionGuide(): void {
    this.pendingCompletionGuide = null;
    this.notify();
  }

  // --- Help Task Management ---
  public getHelpTask(): HelpTaskState {
    return { ...this.helpTask };
  }

  public startHelpTask(query: string, attachments?: Attachment[]): void {
    this.pendingCompletionGuide = null;
    this.helpTask = {
      status: 'running',
      progress: 0,
      stepText: 'Analizuję cel procedury i kontekst problemu...',
      query,
      guide: null,
      startedAt: Date.now(),
      isMinimized: false,
      attachments: attachments && attachments.length > 0 ? attachments : undefined
    };
    this.notify();
  }

  public updateHelpProgress(progress: number, stepText: string): void {
    if (this.helpTask.status !== 'running') return;
    this.helpTask.progress = Math.min(100, Math.max(0, progress));
    this.helpTask.stepText = stepText;
    this.notify();
  }

  public completeHelpTask(guide: StepByStepGuide): void {
    const ownerId = this.getCurrentUserScopeId();
    const assistanceId = guide.assistanceId || (guide.id ? guide.id.replace(/^guide-/, 'asst_') : `asst_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
    const guideId = guide.id || `guide-${assistanceId}`;
    const normalizedGuide: StepByStepGuide = {
      ...guide,
      id: guideId,
      assistanceId,
      userId: guide.userId || ownerId,
      attachments: guide.attachments || this.helpTask.attachments,
      createdAt: guide.createdAt || new Date().toISOString()
    };
    const wasMinimized = !!this.helpTask.isMinimized || this.currentActiveTab !== 'help';
    this.helpTask = {
      status: 'completed',
      progress: 100,
      stepText: 'Przewodnik gotowy!',
      query: this.helpTask.query,
      guide: normalizedGuide,
      startedAt: this.helpTask.startedAt,
      isMinimized: this.helpTask.isMinimized
    };
    this.addHelpHistory(normalizedGuide, this.helpTask.query);
    if (wasMinimized) {
      this.pendingCompletionGuide = normalizedGuide;
    }
    this.notify();
  }

  public failHelpTask(error: string): void {
    this.helpTask = {
      ...this.helpTask,
      status: 'error',
      progress: 0,
      stepText: 'Wystąpił błąd podczas generowania.',
      error
    };
    this.notify();
  }

  public resetHelpTask(): void {
    this.pendingCompletionGuide = null;
    this.helpTask = {
      status: 'idle',
      progress: 0,
      stepText: '',
      query: '',
      guide: null,
      startedAt: 0,
      isMinimized: false
    };
    this.notify();
  }

  // --- Support Task Management ---
  public getSupportTask(): SupportTaskState {
    return { ...this.supportTask };
  }

  public startSupportTask(query: string): void {
    this.supportTask = {
      status: 'running',
      progress: 0,
      telemetryMessage: 'Rozpoczęcie analizy zgłoszenia i kontekstu problemu...',
      deviceIndex: 0,
      query,
      diagnosis: null,
      startedAt: Date.now()
    };
    this.notify();
  }

  public updateSupportProgress(progress: number, telemetryMessage: string, deviceIndex: number): void {
    if (this.supportTask.status !== 'running') return;
    this.supportTask.progress = Math.min(100, Math.max(0, progress));
    this.supportTask.telemetryMessage = telemetryMessage;
    this.supportTask.deviceIndex = deviceIndex;
    this.notify();
  }

  public completeSupportTask(diagnosis: TechDiagnosis): void {
    const ownerId = this.getCurrentUserScopeId();
    const normalizedDiagnosis: TechDiagnosis = {
      ...diagnosis,
      id: diagnosis.id || `diag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: diagnosis.userId || ownerId,
      createdAt: diagnosis.createdAt || new Date().toISOString(),
      query: diagnosis.query || this.supportTask.query
    };
    this.supportTask = {
      status: 'completed',
      progress: 100,
      telemetryMessage: 'Diagnoza ukończona pomyślnie!',
      deviceIndex: 0,
      query: this.supportTask.query,
      diagnosis: normalizedDiagnosis,
      startedAt: this.supportTask.startedAt
    };
    this.addSupportHistory(normalizedDiagnosis, this.supportTask.query);
    this.notify();
  }

  public failSupportTask(error: string): void {
    this.supportTask = {
      ...this.supportTask,
      status: 'error',
      progress: 0,
      telemetryMessage: 'Wystąpił błąd podczas diagnozy.',
      error
    };
    this.notify();
  }

  public resetSupportTask(): void {
    this.supportTask = {
      status: 'idle',
      progress: 0,
      telemetryMessage: '',
      deviceIndex: 0,
      query: '',
      diagnosis: null,
      startedAt: 0
    };
    this.notify();
  }

  public resetAll(): void {
    this.resetHelpTask();
    this.resetSupportTask();
  }

  public getCurrentUserScopeId(): string {
    const acc = authService.getCurrentAccount();
    if (acc && !acc.isGuest && acc.id) {
      return acc.id;
    }
    if (acc?.id) {
      return acc.id;
    }
    return 'guest';
  }

  // --- Persistent History ---
  private getHelpHistoryKey(): string {
    const acc = authService.getCurrentAccount();
    if (acc && !acc.isGuest && acc.id) {
      return `kerykio_user_${acc.id}_help_history_v2`;
    }
    return 'kerykio_guest_help_history_v2';
  }

  public getHelpHistory(): PersistentHelpHistoryItem[] {
    if (isNonPersonalizedMode() || !canPersistUserData()) return [];
    try {
      const saved = localStorage.getItem(this.getHelpHistoryKey());
      const parsed: PersistentHelpHistoryItem[] = saved ? JSON.parse(saved) : [];
      const currentScope = this.getCurrentUserScopeId();
      const acc = authService.getCurrentAccount();
      const isGuest = !acc || acc.isGuest || currentScope === 'guest';

      // Ścisła izolacja danych: zapobieganie wyświetlaniu historii innego konta (Stage 9)
      return parsed.filter((item) => {
        if (!item?.guide) return false;
        if (isGuest) {
          return !item.guide.userId || item.guide.userId === 'guest' || item.guide.userId.startsWith('guest');
        }
        return !item.guide.userId || item.guide.userId === currentScope || item.guide.userId === acc.id;
      });
    } catch {
      return [];
    }
  }

  public addHelpHistory(guide: StepByStepGuide, query: string, completed: boolean = false): void {
    if (isNonPersonalizedMode() || !canPersistUserData()) return;
    try {
      const ownerId = this.getCurrentUserScopeId();
      const assistanceId = guide.assistanceId || (guide.id ? guide.id.replace(/^guide-/, 'asst_') : `asst_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
      const guideId = guide.id || `guide-${assistanceId}`;
      const safeGuide: StepByStepGuide = {
        ...guide,
        id: guideId,
        assistanceId,
        userId: guide.userId || ownerId,
        createdAt: guide.createdAt || new Date().toISOString()
      };
      const key = this.getHelpHistoryKey();
      const current = this.getHelpHistory();
      const existing = current.find((item) => item.id === guideId || item.guide?.id === guideId || (item.assistanceId && item.assistanceId === assistanceId));
      const newItem: PersistentHelpHistoryItem = {
        id: guideId,
        assistanceId,
        timestamp: existing?.timestamp || new Date().toLocaleDateString('pl-PL', {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit'
        }),
        query: query || safeGuide.title,
        category: safeGuide.category || 'Ogólne',
        guide: safeGuide,
        completed: completed || existing?.completed || false
      };
      const filtered = [newItem, ...current.filter((item) => item.id !== guideId && item.guide?.id !== guideId && item.assistanceId !== assistanceId)].slice(0, 35);
      if (canPersistUserData() && !isNonPersonalizedMode()) {
        localStorage.setItem(key, JSON.stringify(filtered));
      }
      this.notify();
    } catch {}
  }

  public updateHelpStepDeepening(
    guideIdOrAssistanceId: string,
    stepNumber: number,
    deepenedExplanation: string | any,
    expectedUserId?: string
  ): boolean {
    if (!guideIdOrAssistanceId || !Number.isFinite(stepNumber) || !deepenedExplanation) return false;
    const currentScope = this.getCurrentUserScopeId();
    if (expectedUserId && expectedUserId !== currentScope) {
      return false;
    }

    const explanationString =
      typeof deepenedExplanation === 'string'
        ? deepenedExplanation
        : deepenedExplanation.detailedAnalysis || JSON.stringify(deepenedExplanation);

    let updatedAny = false;
    const isMatchingGuide = (g?: StepByStepGuide) =>
      g && (g.id === guideIdOrAssistanceId || g.assistanceId === guideIdOrAssistanceId);

    if (this.helpTask.guide && isMatchingGuide(this.helpTask.guide)) {
      if (!this.helpTask.guide.userId || this.helpTask.guide.userId === currentScope) {
        this.helpTask = {
          ...this.helpTask,
          guide: {
            ...this.helpTask.guide,
            steps: this.helpTask.guide.steps.map((s) =>
              s.stepNumber === stepNumber
                ? {
                    ...s,
                    deepenedExplanation: explanationString,
                    deepenedAnalysis: deepenedExplanation
                  }
                : s
            )
          }
        };
        updatedAny = true;
      }
    }

    try {
      const key = this.getHelpHistoryKey();
      const current = this.getHelpHistory();
      const next = current.map((item) => {
        const isMatch =
          item.id === guideIdOrAssistanceId ||
          item.assistanceId === guideIdOrAssistanceId ||
          item.guide?.id === guideIdOrAssistanceId ||
          item.guide?.assistanceId === guideIdOrAssistanceId;

        if (isMatch && (!item.guide?.userId || item.guide.userId === currentScope)) {
          updatedAny = true;
          return {
            ...item,
            guide: item.guide
              ? {
                  ...item.guide,
                  steps: (item.guide.steps || []).map((s) =>
                    s.stepNumber === stepNumber
                      ? {
                          ...s,
                          deepenedExplanation: explanationString,
                          deepenedAnalysis: deepenedExplanation
                        }
                      : s
                  )
                }
              : item.guide
          };
        }
        return item;
      });
      if (updatedAny) {
        if (canPersistUserData() && !isNonPersonalizedMode()) {
          localStorage.setItem(key, JSON.stringify(next));
        }
        this.notify();
      }
    } catch {}

    return updatedAny;
  }

  /**
   * Zapisanie jawnego stanu ukończenia i pominięcia kroków procedury (Stage 7.2 & 7.3)
   */
  public updateHelpStepCompletion(
    guideIdOrAssistanceId: string,
    completedSteps: number[],
    skippedSteps: number[],
    expectedUserId?: string
  ): boolean {
    if (!guideIdOrAssistanceId) return false;
    const currentScope = this.getCurrentUserScopeId();
    if (expectedUserId && expectedUserId !== currentScope) return false;

    let updatedAny = false;
    const isMatchingGuide = (g?: StepByStepGuide) =>
      g && (g.id === guideIdOrAssistanceId || g.assistanceId === guideIdOrAssistanceId);

    if (this.helpTask.guide && isMatchingGuide(this.helpTask.guide)) {
      if (!this.helpTask.guide.userId || this.helpTask.guide.userId === currentScope) {
        this.helpTask = {
          ...this.helpTask,
          guide: {
            ...this.helpTask.guide,
            completedSteps,
            skippedSteps
          }
        };
        updatedAny = true;
      }
    }

    try {
      const key = this.getHelpHistoryKey();
      const current = this.getHelpHistory();
      const next = current.map((item) => {
        const isMatch =
          item.id === guideIdOrAssistanceId ||
          item.assistanceId === guideIdOrAssistanceId ||
          item.guide?.id === guideIdOrAssistanceId ||
          item.guide?.assistanceId === guideIdOrAssistanceId;

        if (isMatch && (!item.guide?.userId || item.guide.userId === currentScope)) {
          updatedAny = true;
          return {
            ...item,
            guide: item.guide ? { ...item.guide, completedSteps, skippedSteps } : item.guide
          };
        }
        return item;
      });
      if (updatedAny) {
        if (canPersistUserData() && !isNonPersonalizedMode()) {
          localStorage.setItem(key, JSON.stringify(next));
        }
        this.notify();
      }
    } catch {}

    return updatedAny;
  }

  /**
   * Trwałe zapisanie pogłębienia pojedynczego kafelka wiedzy (Stage 6 — Deepen with AI)
   */
  public updateHelpCardDeepening(
    guideIdOrAssistanceId: string,
    cardId: string,
    deepenedAnalysis: any,
    expectedUserId?: string
  ): boolean {
    if (!guideIdOrAssistanceId || !cardId || !deepenedAnalysis) return false;
    const currentScope = this.getCurrentUserScopeId();
    if (expectedUserId && expectedUserId !== currentScope) {
      return false;
    }

    let updatedAny = false;
    const isMatchingGuide = (g?: StepByStepGuide) =>
      g && (g.id === guideIdOrAssistanceId || g.assistanceId === guideIdOrAssistanceId);

    if (this.helpTask.guide && isMatchingGuide(this.helpTask.guide)) {
      if (!this.helpTask.guide.userId || this.helpTask.guide.userId === currentScope) {
        const cards = (this.helpTask.guide.cards || []).map((c) =>
          c.id === cardId ? { ...c, deepenedAnalysis } : c
        );
        this.helpTask = {
          ...this.helpTask,
          guide: {
            ...this.helpTask.guide,
            cards
          }
        };
        updatedAny = true;
      }
    }

    try {
      const key = this.getHelpHistoryKey();
      const current = this.getHelpHistory();
      const next = current.map((item) => {
        const isMatch =
          item.id === guideIdOrAssistanceId ||
          item.assistanceId === guideIdOrAssistanceId ||
          item.guide?.id === guideIdOrAssistanceId ||
          item.guide?.assistanceId === guideIdOrAssistanceId;

        if (isMatch && (!item.guide?.userId || item.guide.userId === currentScope)) {
          updatedAny = true;
          const currentCards = item.guide?.cards || [];
          const updatedCards = currentCards.map((c) =>
            c.id === cardId ? { ...c, deepenedAnalysis } : c
          );
          return {
            ...item,
            guide: item.guide ? { ...item.guide, cards: updatedCards } : item.guide
          };
        }
        return item;
      });
      if (updatedAny) {
        if (canPersistUserData() && !isNonPersonalizedMode()) {
          localStorage.setItem(key, JSON.stringify(next));
        }
        this.notify();
      }
    } catch {}

    return updatedAny;
  }

  public markHelpHistoryCompleted(guideId: string, completed: boolean = true): void {
    try {
      const key = this.getHelpHistoryKey();
      const current = this.getHelpHistory();
      const updated = current.map((item) =>
        item.id === guideId || item.guide?.id === guideId
          ? { ...item, completed }
          : item
      );
      localStorage.setItem(key, JSON.stringify(updated));
      this.notify();
    } catch {}
  }

  public clearHelpHistory(): void {
    try {
      localStorage.removeItem(this.getHelpHistoryKey());
      if (this.helpTask.status === 'completed') {
        this.pendingCompletionGuide = null;
        this.helpTask = {
          status: 'idle',
          progress: 0,
          stepText: '',
          query: '',
          guide: null,
          startedAt: 0,
          isMinimized: false
        };
      }
      this.notify();
    } catch {}
  }

  public deleteHelpHistoryItem(id: string): void {
    try {
      const key = this.getHelpHistoryKey();
      const current = this.getHelpHistory();
      const deletedTarget = current.find(
        (item) =>
          item.id === id ||
          item.assistanceId === id ||
          item.guide?.id === id ||
          item.guide?.assistanceId === id
      );
      const filtered = current.filter(
        (item) =>
          item.id !== id &&
          item.assistanceId !== id &&
          item.guide?.id !== id &&
          item.guide?.assistanceId !== id
      );
      if (canPersistUserData() && !isNonPersonalizedMode()) {
        localStorage.setItem(key, JSON.stringify(filtered));
      }
      if (
        this.helpTask.status === 'completed' &&
        (this.helpTask.guide?.id === id ||
          this.helpTask.guide?.assistanceId === id ||
          (deletedTarget?.guide?.id && this.helpTask.guide?.id === deletedTarget.guide.id) ||
          (deletedTarget?.guide?.assistanceId && this.helpTask.guide?.assistanceId === deletedTarget.guide.assistanceId))
      ) {
        this.pendingCompletionGuide = null;
        this.helpTask = {
          status: 'idle',
          progress: 0,
          stepText: '',
          query: '',
          guide: null,
          startedAt: 0,
          isMinimized: false
        };
      }
      this.notify();
    } catch {}
  }

  private getSupportHistoryKey(): string {
    const acc = authService.getCurrentAccount();
    if (acc && !acc.isGuest && acc.id) {
      return `kerykio_user_${acc.id}_support_history_v2`;
    }
    return 'kerykio_guest_support_history_v2';
  }

  public getSupportHistory(): PersistentSupportHistoryItem[] {
    if (isNonPersonalizedMode() || !canPersistUserData()) return [];
    try {
      const saved = localStorage.getItem(this.getSupportHistoryKey());
      const parsed: PersistentSupportHistoryItem[] = saved ? JSON.parse(saved) : [];
      const currentScope = this.getCurrentUserScopeId();
      const acc = authService.getCurrentAccount();
      const isGuest = !acc || acc.isGuest || currentScope === 'guest';

      return parsed.filter((item) => {
        if (!item?.diagnosis) return false;
        const ownerId = item.diagnosis.userId;
        if (!ownerId) return true;
        if (isGuest) {
          return ownerId === 'guest' || ownerId.startsWith('guest');
        }
        return ownerId === currentScope || ownerId === acc.id;
      });
    } catch {
      return [];
    }
  }

  public openHelpHistoryGuide(item: PersistentHelpHistoryItem): boolean {
    if (!item?.guide) return false;
    const currentScope = this.getCurrentUserScopeId();
    const acc = authService.getCurrentAccount();
    const isGuest = !acc || acc.isGuest || currentScope === 'guest';
    const ownerId = item.guide.userId;
    if (ownerId) {
      const allowed = isGuest
        ? ownerId === 'guest' || ownerId.startsWith('guest')
        : ownerId === currentScope || ownerId === acc.id;
      if (!allowed) return false;
    }

    const safeSteps = Array.isArray(item.guide.steps) && item.guide.steps.length > 0
      ? item.guide.steps.map((st, idx) => ({
          ...st,
          stepNumber: st.stepNumber || idx + 1,
          title: st.title || `Etap ${idx + 1}`,
          instructions: st.instructions || 'Brak dodatkowych instrukcji.',
          troubleshootingTip: st.troubleshootingTip || 'W razie pytań rozwiń ten krok z AI.'
        }))
      : [
          {
            stepNumber: 1,
            title: 'Wprowadzenie i realizacja zagadnienia',
            instructions: item.guide.simplifiedExplanation || 'Zapoznaj się z omówieniem tematu.',
            troubleshootingTip: 'Skorzystaj z rozwinięcia AI, aby uzyskać dodatkowe wskazówki.'
          }
        ];

    const completedIndices = Array.isArray(item.guide.completedSteps)
      ? item.guide.completedSteps
      : item.completed
        ? safeSteps.map((_, idx) => idx)
        : [];

    this.pendingCompletionGuide = null;
    this.helpTask = {
      status: 'completed',
      progress: 100,
      stepText: 'Przewodnik załadowany z historii',
      query: item.query || item.guide.title || '',
      guide: {
        ...item.guide,
        steps: safeSteps,
        completedSteps: completedIndices
      },
      startedAt: Date.now(),
      isMinimized: false
    };
    this.notify();
    return true;
  }

  public openSupportHistoryDiagnosis(itemOrDiagnosis: PersistentSupportHistoryItem | TechDiagnosis): boolean {
    const isHistoryWrapper = Boolean(itemOrDiagnosis && 'diagnosis' in itemOrDiagnosis);
    const diagnosis = isHistoryWrapper
      ? (itemOrDiagnosis as PersistentSupportHistoryItem).diagnosis
      : (itemOrDiagnosis as TechDiagnosis);
    if (!diagnosis) return false;

    const currentScope = this.getCurrentUserScopeId();
    const acc = authService.getCurrentAccount();
    const isGuest = !acc || acc.isGuest || currentScope === 'guest';
    const ownerId = diagnosis.userId;
    if (ownerId) {
      const allowed = isGuest
        ? ownerId === 'guest' || ownerId.startsWith('guest')
        : ownerId === currentScope || ownerId === acc.id;
      if (!allowed) return false;
    }

    const queryText = isHistoryWrapper
      ? (itemOrDiagnosis as PersistentSupportHistoryItem).query || diagnosis.query || ''
      : diagnosis.query || '';

    this.supportTask = {
      status: 'completed',
      progress: 100,
      telemetryMessage: 'Raport diagnostyczny wczytany z historii',
      deviceIndex: 0,
      query: queryText,
      diagnosis,
      startedAt: Date.now()
    };
    this.notify();
    return true;
  }

  public clearSupportHistory(): void {
    try {
      localStorage.removeItem(this.getSupportHistoryKey());
      if (this.supportTask.status === 'completed') {
        this.supportTask = {
          status: 'idle',
          progress: 0,
          telemetryMessage: '',
          deviceIndex: 0,
          query: '',
          diagnosis: null,
          startedAt: 0
        };
      }
      this.notify();
    } catch {}
  }

  public deleteSupportHistoryItem(id: string): void {
    try {
      const key = this.getSupportHistoryKey();
      const current = this.getSupportHistory();
      const filtered = current.filter(
        (item) => item.id !== id && item.diagnosis?.id !== id && item.diagnosis?.diagnosticId !== id
      );
      if (canPersistUserData() && !isNonPersonalizedMode()) {
        localStorage.setItem(key, JSON.stringify(filtered));
      }
      if (
        this.supportTask.status === 'completed' &&
        (this.supportTask.diagnosis?.id === id || this.supportTask.diagnosis?.diagnosticId === id)
      ) {
        this.supportTask = {
          status: 'idle',
          progress: 0,
          telemetryMessage: '',
          deviceIndex: 0,
          query: '',
          diagnosis: null,
          startedAt: 0
        };
      }
      this.notify();
    } catch {}
  }

  public markSupportHistoryStatus(id: string, status: 'diagnosed' | 'in_progress' | 'resolved', completed?: boolean): void {
    try {
      const currentScope = this.getCurrentUserScopeId();
      const nowIso = new Date().toISOString();
      if (this.supportTask.diagnosis && (this.supportTask.diagnosis.id === id || this.supportTask.diagnosis.diagnosticId === id)) {
        if (!this.supportTask.diagnosis.userId || this.supportTask.diagnosis.userId === currentScope) {
          this.supportTask = {
            ...this.supportTask,
            diagnosis: {
              ...this.supportTask.diagnosis,
              status,
              updatedAt: nowIso
            }
          };
        }
      }

      const key = this.getSupportHistoryKey();
      const current = this.getSupportHistory();
      const updated = current.map((item) => {
        if (item.id === id || item.diagnosis?.id === id || item.diagnosis?.diagnosticId === id) {
          return {
            ...item,
            status,
            completed: completed ?? (status === 'resolved'),
            updatedAt: nowIso,
            diagnosis: {
              ...item.diagnosis,
              status,
              updatedAt: nowIso
            }
          };
        }
        return item;
      });
      if (canPersistUserData() && !isNonPersonalizedMode()) {
        localStorage.setItem(key, JSON.stringify(updated));
      }
      this.notify();
    } catch {}
  }

  /**
   * Zmienia krótki edytowalny tytuł historii i aktywnej diagnozy (Stage 8).
   */
  public renameSupportHistoryItem(id: string, newTitle: string): boolean {
    const cleanTitle = typeof newTitle === 'string' ? newTitle.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
    if (!id || !cleanTitle) return false;
    const currentScope = this.getCurrentUserScopeId();
    const nowIso = new Date().toISOString();
    let updatedAny = false;

    if (this.supportTask.diagnosis && (this.supportTask.diagnosis.id === id || this.supportTask.diagnosis.diagnosticId === id)) {
      if (!this.supportTask.diagnosis.userId || this.supportTask.diagnosis.userId === currentScope) {
        this.supportTask = {
          ...this.supportTask,
          diagnosis: {
            ...this.supportTask.diagnosis,
            shortTitle: cleanTitle,
            updatedAt: nowIso
          }
        };
        updatedAny = true;
      }
    }

    try {
      const key = this.getSupportHistoryKey();
      const current = this.getSupportHistory();
      const updated = current.map((item) => {
        const matches = item.id === id || item.diagnosis?.id === id || item.diagnosis?.diagnosticId === id;
        if (matches && (!item.diagnosis?.userId || item.diagnosis.userId === currentScope)) {
          updatedAny = true;
          return {
            ...item,
            title: cleanTitle,
            updatedAt: nowIso,
            diagnosis: {
              ...item.diagnosis,
              shortTitle: cleanTitle,
              updatedAt: nowIso
            }
          };
        }
        return item;
      });
      if (updatedAny) {
        if (canPersistUserData() && !isNonPersonalizedMode()) {
          localStorage.setItem(key, JSON.stringify(updated));
        }
        this.notify();
      }
    } catch {}

    return updatedAny;
  }

  public addSupportHistory(diagnosis: TechDiagnosis, query: string): void {
    if (isNonPersonalizedMode() || !canPersistUserData()) return;
    try {
      const ownerId = this.getCurrentUserScopeId();
      const nowIso = new Date().toISOString();
      const diagId = diagnosis.id || `diag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const safeShortTitle =
        (typeof diagnosis.shortTitle === 'string' && diagnosis.shortTitle.trim()) ||
        buildShortTitleFallback(query || diagnosis.query || diagnosis.possibleCauses?.[0]?.cause);
      const safeDiagnosis: TechDiagnosis = {
        ...diagnosis,
        id: diagId,
        userId: diagnosis.userId || ownerId,
        createdAt: diagnosis.createdAt || nowIso,
        shortTitle: safeShortTitle,
        status: diagnosis.status || 'diagnosed',
        query: query || diagnosis.query || diagnosis.possibleCauses?.[0]?.cause || 'Diagnoza techniczna'
      };
      const key = this.getSupportHistoryKey();
      const current = this.getSupportHistory();
      const existing = current.find((item) => item.id === diagId || item.diagnosis?.id === diagId);
      const newItem: PersistentSupportHistoryItem = {
        id: diagId,
        title: existing?.title || safeShortTitle,
        timestamp: existing?.timestamp || new Date().toLocaleDateString('pl-PL', {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit'
        }),
        createdAt: existing?.createdAt || safeDiagnosis.createdAt,
        updatedAt: nowIso,
        status: existing?.status || safeDiagnosis.status || 'diagnosed',
        completed: existing?.completed,
        query: safeDiagnosis.query,
        diagnosis: safeDiagnosis
      };
      const filtered = [newItem, ...current.filter((item) => item.id !== diagId && item.diagnosis?.id !== diagId)].slice(0, 30);
      if (canPersistUserData() && !isNonPersonalizedMode()) {
        localStorage.setItem(key, JSON.stringify(filtered));
      }
      this.notify();
    } catch {}
  }

  public updateSupportStepDeepening(
    diagnosisId: string,
    stepNumber: number,
    deepenedExplanation: string,
    expectedUserId?: string,
    options?: {
      stepId?: string;
      hypothesisKey?: string;
      deepenedDetails?: TechStepDeepening;
    }
  ): boolean {
    if (!diagnosisId || !Number.isFinite(stepNumber) || !deepenedExplanation) return false;
    const currentScope = this.getCurrentUserScopeId();
    if (expectedUserId && expectedUserId !== currentScope) {
      return false;
    }

    const patchDeepStep = (s: TechDiagnosis['safeSteps'][0]) => {
      const matchById = Boolean(options?.stepId && s.stepId === options.stepId);
      const matchByNum = !options?.stepId && s.stepNumber === stepNumber;
      const fallbackMatch = Boolean(options?.stepId && !s.stepId && s.stepNumber === stepNumber);
      if (!matchById && !matchByNum && !fallbackMatch) return s;
      return {
        ...s,
        deepenedExplanation,
        deepenedDetails: options?.deepenedDetails ?? s.deepenedDetails
      };
    };

    const matchesDiagId = (diag: TechDiagnosis | null | undefined) =>
      Boolean(diag && (diag.id === diagnosisId || diag.diagnosticId === diagnosisId));

    let updatedAny = false;
    if (this.supportTask.diagnosis && matchesDiagId(this.supportTask.diagnosis)) {
      if (!this.supportTask.diagnosis.userId || this.supportTask.diagnosis.userId === currentScope) {
        this.supportTask = {
          ...this.supportTask,
          diagnosis: {
            ...this.supportTask.diagnosis,
            safeSteps: (this.supportTask.diagnosis.safeSteps || []).map(patchDeepStep),
            possibleCauses: (this.supportTask.diagnosis.possibleCauses || []).map((c, idx) => {
              const cKey = c.hypothesisId || `cause_${idx}`;
              if (!options?.hypothesisKey || cKey === options.hypothesisKey || options?.stepId) {
                return Array.isArray(c.steps) ? { ...c, steps: c.steps.map(patchDeepStep) } : c;
              }
              return c;
            })
          }
        };
        updatedAny = true;
      }
    }

    try {
      const key = this.getSupportHistoryKey();
      const current = this.getSupportHistory();
      const next = current.map((item) => {
        const itemDiagId = item.diagnosis?.diagnosticId || item.diagnosis?.id || item.id;
        if (
          (itemDiagId === diagnosisId || item.diagnosis?.id === diagnosisId) &&
          (!item.diagnosis?.userId || item.diagnosis.userId === currentScope)
        ) {
          updatedAny = true;
          return {
            ...item,
            diagnosis: {
              ...item.diagnosis,
              id: item.diagnosis?.id || diagnosisId,
              safeSteps: (item.diagnosis.safeSteps || []).map(patchDeepStep),
              possibleCauses: (item.diagnosis.possibleCauses || []).map((c, idx) => {
                const cKey = c.hypothesisId || `cause_${idx}`;
                if (!options?.hypothesisKey || cKey === options.hypothesisKey || options?.stepId) {
                  return Array.isArray(c.steps) ? { ...c, steps: c.steps.map(patchDeepStep) } : c;
                }
                return c;
              })
            }
          };
        }
        return item;
      });
      if (updatedAny) {
        if (canPersistUserData() && !isNonPersonalizedMode()) {
          localStorage.setItem(key, JSON.stringify(next));
        }
        this.notify();
      }
    } catch {}

    return updatedAny;
  }

  /**
   * Utrwala pogłębioną analizę hipotezy źródłowej (Stage 7 — Poziom 1) w bieżącym zadaniu i historii.
   */
  public updateSupportHypothesisDeepening(
    diagnosisId: string,
    hypothesisKey: string,
    deepenedAnalysis: TechHypothesisDeepening,
    expectedUserId?: string
  ): boolean {
    if (!diagnosisId || !hypothesisKey || !deepenedAnalysis) return false;
    const currentScope = this.getCurrentUserScopeId();
    if (expectedUserId && expectedUserId !== currentScope) {
      return false;
    }

    const patchCauses = (causes: TechDiagnosis['possibleCauses'] = []) =>
      causes.map((c, idx) => {
        const cKey = c.hypothesisId || `cause_${idx}`;
        if (cKey === hypothesisKey || c.hypothesisId === hypothesisKey) {
          return { ...c, deepenedAnalysis };
        }
        return c;
      });

    const matchesDiagId = (diag: TechDiagnosis | null | undefined) =>
      Boolean(diag && (diag.id === diagnosisId || diag.diagnosticId === diagnosisId));

    let updatedAny = false;
    if (this.supportTask.diagnosis && matchesDiagId(this.supportTask.diagnosis)) {
      if (!this.supportTask.diagnosis.userId || this.supportTask.diagnosis.userId === currentScope) {
        this.supportTask = {
          ...this.supportTask,
          diagnosis: {
            ...this.supportTask.diagnosis,
            possibleCauses: patchCauses(this.supportTask.diagnosis.possibleCauses || [])
          }
        };
        updatedAny = true;
      }
    }

    try {
      const key = this.getSupportHistoryKey();
      const current = this.getSupportHistory();
      const next = current.map((item) => {
        const itemDiagId = item.diagnosis?.diagnosticId || item.diagnosis?.id || item.id;
        if (
          (itemDiagId === diagnosisId || item.diagnosis?.id === diagnosisId) &&
          (!item.diagnosis?.userId || item.diagnosis.userId === currentScope)
        ) {
          updatedAny = true;
          return {
            ...item,
            diagnosis: {
              ...item.diagnosis,
              possibleCauses: patchCauses(item.diagnosis.possibleCauses || [])
            }
          };
        }
        return item;
      });
      if (updatedAny) {
        if (canPersistUserData() && !isNonPersonalizedMode()) {
          localStorage.setItem(key, JSON.stringify(next));
        }
        this.notify();
      }
    } catch {}

    return updatedAny;
  }

  public updateSupportDiagnosis(updatedDiagnosis: TechDiagnosis): void {
    if (!updatedDiagnosis || !updatedDiagnosis.id) return;
    const currentScope = this.getCurrentUserScopeId();

    if (this.supportTask.diagnosis && this.supportTask.diagnosis.id === updatedDiagnosis.id) {
      this.supportTask = {
        ...this.supportTask,
        diagnosis: updatedDiagnosis
      };
    }

    try {
      const key = this.getSupportHistoryKey();
      const current = this.getSupportHistory();
      const next = current.map((item) => {
        const itemDiagId = item.diagnosis?.id || item.id;
        if (itemDiagId === updatedDiagnosis.id && (!item.diagnosis?.userId || item.diagnosis.userId === currentScope)) {
          return {
            ...item,
            diagnosis: updatedDiagnosis
          };
        }
        return item;
      });
      if (canPersistUserData() && !isNonPersonalizedMode()) {
        localStorage.setItem(key, JSON.stringify(next));
      }
      this.notify();
    } catch {}
  }

  public updateSupportStepFeedback(
    diagnosisId: string,
    stepNumber: number,
    feedback: 'helped' | 'failed' | null,
    feedbackNote?: string,
    alternativeProposal?: string
  ): void {
    if (!diagnosisId || !Number.isFinite(stepNumber)) return;
    const currentScope = this.getCurrentUserScopeId();

    const updateSteps = (steps: TechDiagnosis['safeSteps']) =>
      steps.map((s) => {
        if (s.stepNumber === stepNumber) {
          return {
            ...s,
            status: feedback === 'helped' ? ('completed' as const) : feedback === 'failed' ? ('failed' as const) : s.status,
            feedback,
            feedbackNote: feedbackNote !== undefined ? feedbackNote : s.feedbackNote,
            alternativeProposal: alternativeProposal !== undefined ? alternativeProposal : s.alternativeProposal
          };
        }
        return s;
      });

    const patchDiagnosis = (diag: TechDiagnosis): TechDiagnosis => ({
      ...diag,
      safeSteps: updateSteps(diag.safeSteps || []),
      possibleCauses: (diag.possibleCauses || []).map((c) =>
        Array.isArray(c.steps) ? { ...c, steps: updateSteps(c.steps) } : c
      )
    });

    if (this.supportTask.diagnosis && this.supportTask.diagnosis.id === diagnosisId) {
      this.supportTask = {
        ...this.supportTask,
        diagnosis: patchDiagnosis(this.supportTask.diagnosis)
      };
    }

    try {
      const key = this.getSupportHistoryKey();
      const current = this.getSupportHistory();
      const next = current.map((item) => {
        const itemDiagId = item.diagnosis?.id || item.id;
        if (itemDiagId === diagnosisId && (!item.diagnosis?.userId || item.diagnosis.userId === currentScope)) {
          return {
            ...item,
            diagnosis: patchDiagnosis(item.diagnosis)
          };
        }
        return item;
      });
      if (canPersistUserData() && !isNonPersonalizedMode()) {
        localStorage.setItem(key, JSON.stringify(next));
      }
      this.notify();
    } catch {}
  }

  public addSupportCauseReevaluation(
    diagnosisId: string,
    reevaluation: {
      timestamp: string;
      notes: string;
      updatedCauses: TechDiagnosis['possibleCauses'];
    }
  ): void {
    if (!diagnosisId || !reevaluation) return;
    const currentScope = this.getCurrentUserScopeId();

    if (this.supportTask.diagnosis && this.supportTask.diagnosis.id === diagnosisId) {
      const existing = this.supportTask.diagnosis.causeReevaluations || [];
      this.supportTask = {
        ...this.supportTask,
        diagnosis: {
          ...this.supportTask.diagnosis,
          possibleCauses: reevaluation.updatedCauses.length > 0 ? reevaluation.updatedCauses : this.supportTask.diagnosis.possibleCauses,
          causeReevaluations: [...existing, reevaluation]
        }
      };
    }

    try {
      const key = this.getSupportHistoryKey();
      const current = this.getSupportHistory();
      const next = current.map((item) => {
        const itemDiagId = item.diagnosis?.id || item.id;
        if (itemDiagId === diagnosisId && (!item.diagnosis?.userId || item.diagnosis.userId === currentScope)) {
          const existing = item.diagnosis?.causeReevaluations || [];
          return {
            ...item,
            diagnosis: {
              ...item.diagnosis,
              possibleCauses: reevaluation.updatedCauses.length > 0 ? reevaluation.updatedCauses : item.diagnosis.possibleCauses,
              causeReevaluations: [...existing, reevaluation]
            }
          };
        }
        return item;
      });
      if (canPersistUserData() && !isNonPersonalizedMode()) {
        localStorage.setItem(key, JSON.stringify(next));
      }
      this.notify();
    } catch {}
  }

  public mergeRemoteHelpHistory(
    remoteItems: PersistentHelpHistoryItem[],
    options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean }
  ): boolean {
    if (isNonPersonalizedMode() || !canPersistUserData() || (!Array.isArray(remoteItems) && !options?.deletedIds)) {
      return false;
    }
    const current = this.getHelpHistory();
    const merged = mergeHelpHistory(remoteItems || [], current, {
      deletedIds: options?.deletedIds,
      preferIncoming: options?.preferServerOnConflict
    }) as PersistentHelpHistoryItem[];
    if (JSON.stringify(merged) === JSON.stringify(current)) return false;
    try {
      localStorage.setItem(this.getHelpHistoryKey(), JSON.stringify(merged));
      this.notify();
      return true;
    } catch {
      return false;
    }
  }

  public mergeRemoteSupportHistory(
    remoteItems: PersistentSupportHistoryItem[],
    options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean }
  ): boolean {
    if (isNonPersonalizedMode() || !canPersistUserData() || (!Array.isArray(remoteItems) && !options?.deletedIds)) {
      return false;
    }
    const current = this.getSupportHistory();
    const merged = mergeSupportHistory(remoteItems || [], current, {
      deletedIds: options?.deletedIds,
      preferIncoming: options?.preferServerOnConflict
    }) as PersistentSupportHistoryItem[];
    if (JSON.stringify(merged) === JSON.stringify(current)) return false;
    try {
      localStorage.setItem(this.getSupportHistoryKey(), JSON.stringify(merged));
      this.notify();
      return true;
    } catch {
      return false;
    }
  }
}

export const backgroundTaskService = new BackgroundTaskService();
