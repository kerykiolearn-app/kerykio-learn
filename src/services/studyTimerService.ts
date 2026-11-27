import { activityService } from './activityService.ts';
import { statisticsService } from './statisticsService.ts';
import { isNonPersonalizedMode, registerNonPersonalizedResetHandler } from './modeIsolation.ts';

export const STUDY_CHECKPOINT_INTERVAL_SECONDS = 30;
export const STUDY_INACTIVITY_TIMEOUT_MS = 10 * 60 * 1000;

export type StudyTimerModule = 'quiz' | 'flashcards' | 'tutor' | 'chat' | 'learning';
export type StudyTimerPauseReason = 'manual' | 'tab_hidden' | 'inactivity' | null;

export interface ActiveStudySessionSnapshot {
  sessionId: string;
  module: StudyTimerModule;
  subject?: string;
  topic?: string;
  planId?: string;
  planStepNumber?: number;
  deckId?: string;
  deckTitle?: string;
  quizId?: string;
  convId?: string;
  linkedTutorSessionId?: string;
  startedAt: string;
  activeSeconds: number;
  lastCheckpointSeconds: number;
  isPaused: boolean;
  pauseReason: StudyTimerPauseReason;
  lastInteractionAt: number;
}

export interface StartStudySessionParams {
  sessionId?: string;
  module: StudyTimerModule;
  subject?: string;
  topic?: string;
  planId?: string;
  planStepNumber?: number;
  deckId?: string;
  deckTitle?: string;
  quizId?: string;
  convId?: string;
  linkedTutorSessionId?: string;
  nowMs?: number;
}

type StudyTimerListener = (snapshot: ActiveStudySessionSnapshot | null) => void;

export function formatStopwatchSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

/**
 * 1-sekundowy stoper aktywnej sesji nauki (Stage 9):
 * - zlicza wyłącznie aktywny czas widocznej karty bez bezczynności (>10 min),
 * - automatycznie pauzuje/wznawia przy visibilitychange (hidden/visible),
 * - zapisuje checkpointy okresowo (co 30s aktywnego czasu) oraz przy pauzie / ukryciu karty / zamknięciu,
 *   bez ciągłego nadpisywania localStorage ani zapytań sieciowych co 1 sekundę.
 */
class StudyTimerService {
  private session: ActiveStudySessionSnapshot | null = null;
  private listeners = new Set<StudyTimerListener>();
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private domListenersAttached = false;
  private checkpointIntervalSeconds = STUDY_CHECKPOINT_INTERVAL_SECONDS;
  private inactivityTimeoutMs = STUDY_INACTIVITY_TIMEOUT_MS;

  constructor() {
    registerNonPersonalizedResetHandler(() => {
      this.reset();
    });
  }

  private visibilityHandler = () => {
    if (!this.session || typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      if (!this.session.isPaused) {
        this.pause('tab_hidden');
      } else if (this.session.activeSeconds > this.session.lastCheckpointSeconds) {
        this.flushCheckpoint(false);
      }
    } else if (document.visibilityState === 'visible') {
      if (this.session.isPaused && this.session.pauseReason === 'tab_hidden') {
        this.resume();
      }
    }
  };

  private beforeUnloadHandler = () => {
    if (!this.session) return;
    this.flushCheckpoint(false);
  };

  private interactionHandler = () => {
    this.recordInteraction();
  };

  public setConfigForTesting(config: { checkpointIntervalSeconds?: number; inactivityTimeoutMs?: number }) {
    if (typeof config.checkpointIntervalSeconds === 'number' && config.checkpointIntervalSeconds >= 1) {
      this.checkpointIntervalSeconds = config.checkpointIntervalSeconds;
    }
    if (typeof config.inactivityTimeoutMs === 'number' && config.inactivityTimeoutMs >= 1000) {
      this.inactivityTimeoutMs = config.inactivityTimeoutMs;
    }
  }

  public reset() {
    this.stopInterval();
    this.detachDomListeners();
    this.session = null;
    this.checkpointIntervalSeconds = STUDY_CHECKPOINT_INTERVAL_SECONDS;
    this.inactivityTimeoutMs = STUDY_INACTIVITY_TIMEOUT_MS;
    this.notifyListeners();
  }

  public subscribe(listener: StudyTimerListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): ActiveStudySessionSnapshot | null {
    return this.session ? { ...this.session } : null;
  }

  private notifyListeners() {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch {}
    });
  }

  private isDocumentHidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden';
  }

  private attachDomListeners() {
    if (this.domListenersAttached) return;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.visibilityHandler);
      document.addEventListener('pointerdown', this.interactionHandler, { passive: true });
      document.addEventListener('keydown', this.interactionHandler, { passive: true });
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', this.beforeUnloadHandler);
      window.addEventListener('pagehide', this.beforeUnloadHandler);
    }
    this.domListenersAttached = true;
  }

  private detachDomListeners() {
    if (!this.domListenersAttached) return;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      document.removeEventListener('pointerdown', this.interactionHandler);
      document.removeEventListener('keydown', this.interactionHandler);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('beforeunload', this.beforeUnloadHandler);
      window.removeEventListener('pagehide', this.beforeUnloadHandler);
    }
    this.domListenersAttached = false;
  }

  private startInterval() {
    if (this.intervalId) return;
    this.intervalId = setInterval(() => {
      this.tick();
    }, 1000);
    if (typeof (this.intervalId as any)?.unref === 'function') {
      (this.intervalId as any).unref();
    }
  }

  private stopInterval() {
    if (!this.intervalId) return;
    clearInterval(this.intervalId);
    this.intervalId = null;
  }

  public startSession(params: StartStudySessionParams): string {
    const generatedId =
      params.sessionId || `live-${params.module}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    if (isNonPersonalizedMode()) {
      if (this.session) {
        this.reset();
      }
      return generatedId;
    }

    if (this.session && this.session.sessionId === generatedId) {
      this.updateMetadata(params);
      return generatedId;
    }

    if (this.session) {
      this.stopSession();
    }

    const nowMs = params.nowMs ?? Date.now();
    const hidden = this.isDocumentHidden();

    this.session = {
      sessionId: generatedId,
      module: params.module,
      subject: params.subject,
      topic: params.topic,
      planId: params.planId,
      planStepNumber: params.planStepNumber,
      deckId: params.deckId,
      deckTitle: params.deckTitle,
      quizId: params.quizId,
      convId: params.convId,
      linkedTutorSessionId: params.linkedTutorSessionId,
      startedAt: new Date(nowMs).toISOString(),
      activeSeconds: 0,
      lastCheckpointSeconds: 0,
      isPaused: hidden,
      pauseReason: hidden ? 'tab_hidden' : null,
      lastInteractionAt: nowMs
    };

    this.attachDomListeners();
    this.startInterval();
    this.notifyListeners();
    return generatedId;
  }

  public updateMetadata(patch: Partial<Omit<StartStudySessionParams, 'sessionId' | 'nowMs'>>) {
    if (!this.session) return;
    if (patch.subject !== undefined) this.session.subject = patch.subject;
    if (patch.topic !== undefined) this.session.topic = patch.topic;
    if (patch.planId !== undefined) this.session.planId = patch.planId;
    if (patch.planStepNumber !== undefined) this.session.planStepNumber = patch.planStepNumber;
    if (patch.deckId !== undefined) this.session.deckId = patch.deckId;
    if (patch.deckTitle !== undefined) this.session.deckTitle = patch.deckTitle;
    if (patch.quizId !== undefined) this.session.quizId = patch.quizId;
    if (patch.convId !== undefined) this.session.convId = patch.convId;
    if (patch.linkedTutorSessionId !== undefined) {
      this.session.linkedTutorSessionId = patch.linkedTutorSessionId;
    }
    this.notifyListeners();
  }

  public recordInteraction(nowMs: number = Date.now()) {
    if (!this.session) return;
    // Ograniczamy częstotliwość odświeżania znacznika interakcji przy gwałtownych zdarzeniach
    if (
      nowMs >= this.session.lastInteractionAt &&
      nowMs - this.session.lastInteractionAt < 1000 &&
      this.session.pauseReason !== 'inactivity'
    ) {
      return;
    }
    this.session.lastInteractionAt = nowMs;
    if (this.session.isPaused && this.session.pauseReason === 'inactivity' && !this.isDocumentHidden()) {
      this.session.isPaused = false;
      this.session.pauseReason = null;
      this.notifyListeners();
    }
  }

  public pause(reason: StudyTimerPauseReason = 'manual') {
    if (!this.session) return;
    const changed = !this.session.isPaused || this.session.pauseReason !== reason;
    this.session.isPaused = true;
    this.session.pauseReason = reason;
    if (this.session.activeSeconds > this.session.lastCheckpointSeconds) {
      this.flushCheckpoint(false);
    }
    if (changed) {
      this.notifyListeners();
    }
  }

  public resume(nowMs: number = Date.now()) {
    if (!this.session) return;
    if (this.isDocumentHidden()) return;
    this.session.isPaused = false;
    this.session.pauseReason = null;
    this.session.lastInteractionAt = nowMs;
    this.notifyListeners();
  }

  public tick(nowMs: number = Date.now()) {
    if (!this.session) return;

    if (this.isDocumentHidden()) {
      if (!this.session.isPaused) {
        this.pause('tab_hidden');
      }
      return;
    }

    if (this.session.isPaused) {
      return;
    }

    if (nowMs - this.session.lastInteractionAt >= this.inactivityTimeoutMs) {
      this.pause('inactivity');
      return;
    }

    this.session.activeSeconds += 1;
    this.notifyListeners();

    if (this.session.activeSeconds - this.session.lastCheckpointSeconds >= this.checkpointIntervalSeconds) {
      this.flushCheckpoint(false);
    }
  }

  public flushCheckpoint(isFinal: boolean = false): boolean {
    if (isNonPersonalizedMode()) return false;
    if (!this.session || this.session.activeSeconds <= 0) return false;
    if (!isFinal && this.session.activeSeconds <= this.session.lastCheckpointSeconds) {
      return false;
    }

    const s = this.session;
    const secs = s.activeSeconds;
    const mins = Number((secs / 60).toFixed(2));
    s.lastCheckpointSeconds = secs;

    const baseDetails: Record<string, any> = {
      liveSessionId: s.sessionId,
      isCheckpoint: !isFinal,
      isFinal,
      ...(s.planId ? { planId: s.planId } : {}),
      ...(s.planStepNumber !== undefined ? { planStepNumber: s.planStepNumber } : {}),
      ...(s.deckId ? { deckId: s.deckId } : {}),
      ...(s.deckTitle ? { deckTitle: s.deckTitle } : {}),
      ...(s.quizId ? { quizId: s.quizId } : {}),
      ...(s.convId ? { convId: s.convId } : {})
    };

    if (s.module === 'learning') {
      activityService.recordActivity({
        type: 'LEARNING_MATERIAL_VIEWED',
        durationMinutes: mins,
        durationSeconds: secs,
        subject: s.subject,
        topic: s.topic,
        source: 'learning',
        linkedTutorSessionId: s.linkedTutorSessionId,
        details: baseDetails
      });
    } else if (s.module === 'chat') {
      activityService.recordActivity({
        type: 'CHAT_SESSION_COMPLETED',
        durationMinutes: mins,
        durationSeconds: secs,
        subject: s.subject,
        topic: s.topic,
        source: 'chat',
        linkedTutorSessionId: s.linkedTutorSessionId,
        details: { ...baseDetails, sessionId: s.sessionId }
      });
    } else if (s.module === 'quiz') {
      statisticsService.recordEvent({
        type: 'quiz',
        durationMinutes: mins,
        durationSeconds: secs,
        subject: s.subject,
        topic: s.topic,
        source: s.linkedTutorSessionId ? 'tutor' : 'quiz',
        linkedTutorSessionId: s.linkedTutorSessionId,
        details: {
          ...baseDetails,
          isInProgressCheckpoint: !isFinal
        }
      });
    } else if (s.module === 'flashcards') {
      statisticsService.recordEvent({
        type: 'flashcard',
        durationMinutes: mins,
        durationSeconds: secs,
        subject: s.subject,
        topic: s.topic,
        source: s.linkedTutorSessionId ? 'tutor' : 'flashcards',
        linkedTutorSessionId: s.linkedTutorSessionId,
        details: {
          ...baseDetails,
          sessionId: s.sessionId,
          isSessionSummary: true,
          isInProgressCheckpoint: !isFinal
        }
      });
    } else if (s.module === 'tutor') {
      statisticsService.recordEvent({
        type: 'tutor',
        durationMinutes: mins,
        durationSeconds: secs,
        subject: s.subject,
        topic: s.topic,
        source: 'tutor',
        linkedTutorSessionId: s.linkedTutorSessionId || s.sessionId,
        details: {
          ...baseDetails,
          sessionId: s.linkedTutorSessionId || s.sessionId,
          isInProgressCheckpoint: !isFinal
        }
      });
    }

    return true;
  }

  public stopSession(options?: { skipPersist?: boolean }): number {
    if (!this.session) return 0;
    const finalSeconds = this.session.activeSeconds;
    if (!options?.skipPersist && finalSeconds > 0) {
      this.flushCheckpoint(true);
    }
    this.stopInterval();
    this.detachDomListeners();
    this.session = null;
    this.notifyListeners();
    return finalSeconds;
  }
}

export const studyTimerService = new StudyTimerService();
