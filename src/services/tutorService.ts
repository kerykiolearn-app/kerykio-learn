import { authService } from './authService.ts';
import {
  canPersistUserData,
  isNonPersonalizedMode,
  registerNonPersonalizedResetHandler
} from './modeIsolation.ts';
import { mergeTutorSession } from '../utils/accountSyncMerge.ts';
import type { TutorAgentMode } from '../types/index.ts';
import {
  buildDefaultTutorSessionTitle,
  getTutorIdentityForMode,
  resolveTutorSessionIdentity
} from '../utils/tutorSessionIdentity.ts';

export interface TutorSessionMessage {
  id: string;
  speaker: 'tutor' | 'user';
  text: string;
  timestamp: string;
}

export interface ActiveTutorSession {
  sessionId: string;
  isLiveActive: boolean;
  startTime: number;
  detectedSubject: string;
  detectedTopic: string;
  greetingSpoken: boolean;
  messages: TutorSessionMessage[];
  agentMode?: TutorAgentMode;
  tutorIdentity?: string;
  lastExplanation?: string;
  isPaused?: boolean;
  pausedAt?: number | null;
  bufferEndsAt?: number | null;
  graceEndsAt?: number | null;
}

const STORAGE_ACTIVE_TUTOR_SESSION = 'kerykio_active_tutor_session_v4';

type TutorSessionListener = (session: ActiveTutorSession) => void;

class TutorService {
  private session: ActiveTutorSession = {
    sessionId: `tutor-sess-${Date.now()}`,
    isLiveActive: false,
    startTime: Date.now(),
    detectedSubject: 'Wiedza ogólna',
    detectedTopic: '',
    greetingSpoken: false,
    messages: []
  };

  private listeners: Set<TutorSessionListener> = new Set();
  private pauseBufferTimer: any = null;
  private pauseGraceTimer: any = null;

  constructor() {
    this.initFromStorage();
    authService.registerResetHandler(() => {
      this.reset();
    });
    registerNonPersonalizedResetHandler(() => {
      this.reset();
    });
    authService.subscribe((account) => {
      this.reloadForUser(account && !account.isGuest ? account.id : undefined);
    });
  }

  public getStorageKey(): string {
    try {
      const acc = authService.getCurrentAccount();
      if (acc && !acc.isGuest && acc.id) {
        return `kerykio_user_${acc.id}_tutor_session_v5`;
      }
    } catch {}
    return 'kerykio_guest_tutor_session_v5';
  }

  private initFromStorage() {
    this.reloadForUser();
  }

  public reloadForUser(userId?: string) {
    if (typeof window === 'undefined') return;
    if (isNonPersonalizedMode()) {
      this.reset();
      return;
    }
    this.clearPauseTimers();
    try {
      const key = userId ? `kerykio_user_${userId}_tutor_session_v5` : this.getStorageKey();
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.sessionId) {
          const hasUserMsg = Array.isArray(parsed.messages) && parsed.messages.some((m: any) => m.speaker === 'user');
          const { isLanguagePractice } = resolveTutorSessionIdentity(parsed);

          // Stage 9: Po odświeżeniu strony / przeładowaniu sesji nigdy nie przywracamy trybu Language Practice z pamięci podręcznej.
          if (isLanguagePractice) {
            if (hasUserMsg) {
              this.archiveSessionToHistory(parsed);
            }
            try {
              localStorage.removeItem(key);
            } catch {}
            this.session = {
              sessionId: `tutor-sess-${Date.now()}`,
              isLiveActive: false,
              startTime: Date.now(),
              detectedSubject: 'Wiedza ogólna',
              detectedTopic: '',
              greetingSpoken: false,
              messages: [],
              agentMode: 'STANDARD_MAYA',
              tutorIdentity: getTutorIdentityForMode('STANDARD_MAYA')
            };
          } else {
            const pausedAtTime = parsed.pausedAt || (parsed.messages && parsed.messages.length > 0 ? new Date(parsed.messages[parsed.messages.length - 1].timestamp).getTime() : parsed.startTime);
            const elapsed = Date.now() - (pausedAtTime || 0);
            const RETENTION_TIMEOUT = 10 * 60 * 1000; // 10 minut karencji wg Rozdziału 8

            if (!hasUserMsg || elapsed >= RETENTION_TIMEOUT) {
              if (hasUserMsg) {
                this.archiveSessionToHistory(parsed);
              }
              this.session = {
                sessionId: `tutor-sess-${Date.now()}`,
                isLiveActive: false,
                startTime: Date.now(),
                detectedSubject: 'Wiedza ogólna',
                detectedTopic: '',
                greetingSpoken: false,
                messages: [],
                agentMode: 'STANDARD_MAYA',
                tutorIdentity: getTutorIdentityForMode('STANDARD_MAYA')
              };
            } else {
              this.session = {
                ...parsed,
                isLiveActive: false,
                isPaused: true,
                pausedAt: parsed.pausedAt || Date.now()
              };
              const remaining = Math.max(0, RETENTION_TIMEOUT - elapsed);
              this.pauseGraceTimer = setTimeout(() => {
                this.handleAutoExpireSession();
              }, remaining);
            }
          }
        }
      } else {
        this.session = {
          sessionId: `tutor-sess-${Date.now()}`,
          isLiveActive: false,
          startTime: Date.now(),
          detectedSubject: 'Wiedza ogólna',
          detectedTopic: '',
          greetingSpoken: false,
          messages: []
        };
      }
    } catch (e) {
      console.warn('Nie udało się wczytać aktywnej sesji tutora:', e);
      this.session = {
        sessionId: `tutor-sess-${Date.now()}`,
        isLiveActive: false,
        startTime: Date.now(),
        detectedSubject: 'Wiedza ogólna',
        detectedTopic: '',
        greetingSpoken: false,
        messages: []
      };
    }
    const copy = this.getSession();
    this.listeners.forEach((listener) => {
      try { listener(copy); } catch {}
    });
  }

  public reset() {
    this.clearPauseTimers();
    this.session = {
      sessionId: `tutor-sess-${Date.now()}`,
      isLiveActive: false,
      startTime: Date.now(),
      detectedSubject: 'Wiedza ogólna',
      detectedTopic: '',
      greetingSpoken: false,
      messages: []
    };
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('kerykio_guest_tutor_session_v5');
        localStorage.removeItem(STORAGE_ACTIVE_TUTOR_SESSION);
      } catch {}
    }
    const copy = this.getSession();
    this.listeners.forEach((listener) => {
      try { listener(copy); } catch {}
    });
  }

  public isResumableSession(): boolean {
    if (!this.session || !this.session.sessionId) return false;
    // Musi zawierać przynajmniej jedną wypowiedź użytkownika (rzeczywisty dialog w toku)
    if (!this.session.messages || !this.session.messages.some((m) => m.speaker === 'user')) {
      return false;
    }
    // Jeśli była wstrzymana, musi mieścić się w 10 minutach karencji wg Rozdziału 8
    if (this.session.pausedAt) {
      const elapsed = Date.now() - this.session.pausedAt;
      if (elapsed > 10 * 60 * 1000) return false;
    } else {
      const lastMsg = this.session.messages[this.session.messages.length - 1];
      const lastMsgTime = lastMsg ? new Date(lastMsg.timestamp).getTime() : this.session.startTime;
      if (Date.now() - lastMsgTime > 10 * 60 * 1000) return false;
    }
    return true;
  }

  public isPaused(): boolean {
    return Boolean(this.session.isPaused);
  }

  public getPausedAt(): number | null {
    return this.session.pausedAt || null;
  }

  public getGraceEndsAt(): number | null {
    return this.session.graceEndsAt || null;
  }

  /**
   * Wstrzymanie sesji z Mayą w tle (Rozdział 8):
   * - Zapamiętanie stanu i rozpoczęcie 10-minutowego okresu karencji.
   * - W tym czasie Tutor pamięta całą rozmowę, pytania i stan dialogu.
   * - Powrót do Tutora w czasie do 10 min wznawia wypowiedź bez powtarzania od początku.
   */
  public pauseSession(): void {
    if (!this.session.messages.some((m) => m.speaker === 'user')) {
      return;
    }

    this.clearPauseTimers();
    const now = Date.now();
    this.session.isLiveActive = false;
    this.session.isPaused = true;
    this.session.pausedAt = now;
    this.session.graceEndsAt = now + 10 * 60 * 1000; // 10 minut karencji

    this.pauseGraceTimer = setTimeout(() => {
      this.handleAutoExpireSession();
    }, 10 * 60 * 1000);

    this.notify();
  }

  /**
   * Wznowienie rozmowy: użytkownik ponownie włączył mikrofon
   * Licznik 10 min znika i zostanie rozpoczęty od nowa dopiero po ponownym wyłączeniu mikrofonu.
   */
  public resumeSession(): void {
    this.clearPauseTimers();
    if (this.session.isPaused) {
      this.session.isPaused = false;
      this.session.pausedAt = null;
      this.session.bufferEndsAt = null;
      this.session.graceEndsAt = null;
      this.notify();
    }
  }

  private clearPauseTimers(): void {
    if (this.pauseBufferTimer) {
      clearTimeout(this.pauseBufferTimer);
      this.pauseBufferTimer = null;
    }
    if (this.pauseGraceTimer) {
      clearTimeout(this.pauseGraceTimer);
      this.pauseGraceTimer = null;
    }
  }

  public handleAutoExpireSession(): void {
    if (this.session.messages.length > 0) {
      this.archiveSessionToHistory(this.session);
    }
    this.clearPauseTimers();
    this.endLiveSession();
  }

  private archiveSessionToHistory(session: ActiveTutorSession): void {
    if (typeof window === 'undefined') return;
    if (isNonPersonalizedMode() || !canPersistUserData()) return;
    try {
      const acc = authService.getCurrentAccount();
      const convKey = acc && !acc.isGuest && acc.id
        ? `kerykio_user_${acc.id}_conversations_v4`
        : 'kerykio_guest_conversations_v4';

      const existingRaw = localStorage.getItem(convKey);
      const conversations = existingRaw ? JSON.parse(existingRaw) : [];

      const durationMins = Math.max(1, Math.round((Date.now() - session.startTime) / 60000));
      const { agentMode, tutorIdentity } = resolveTutorSessionIdentity(session);
      const title = session.detectedTopic
        ? `${session.detectedSubject ? `${session.detectedSubject}: ` : ''}${session.detectedTopic}`
        : buildDefaultTutorSessionTitle(agentMode, new Date().toLocaleDateString('pl-PL'), 'Rozmowa z Tutorem Maya');

      const tutorConversation = {
        id: session.sessionId,
        title,
        type: 'tutor',
        createdAt: new Date(session.startTime).toISOString(),
        updatedAt: new Date().toISOString(),
        messages: session.messages.map((m, idx) => ({
          id: m.id || `${session.sessionId}-msg-${idx}`,
          sender: m.speaker === 'user' ? 'user' : 'assistant',
          text: m.text,
          timestamp: m.timestamp
        })),
        metadata: {
          agentMode,
          tutorIdentity
        },
        tutorMetadata: {
          detectedSubject: session.detectedSubject,
          detectedTopic: session.detectedTopic,
          durationMinutes: durationMins,
          durationSeconds: Math.round((Date.now() - session.startTime) / 1000),
          isCompleted: true,
          agentMode,
          tutorIdentity
        }
      };

      const filtered = conversations.filter((c: any) => c.id !== session.sessionId);
      filtered.unshift(tutorConversation);
      localStorage.setItem(convKey, JSON.stringify(filtered));
      window.dispatchEvent(new CustomEvent('kerykio-conversations-updated', { detail: { immediate: true } }));
    } catch (e) {
      console.warn('Błąd automatycznej archiwizacji sesji do historii:', e);
    }
  }

  private saveToStorage() {
    if (typeof window === 'undefined') return;
    if (!canPersistUserData()) return;
    try {
      if (this.session && (this.session.messages.length > 0 || this.session.sessionId)) {
        localStorage.setItem(this.getStorageKey(), JSON.stringify(this.session));
      } else {
        localStorage.removeItem(this.getStorageKey());
      }
    } catch (e) {
      console.warn('Błąd zapisu sesji tutora do storage:', e);
    }
  }

  public subscribe(listener: TutorSessionListener): () => void {
    this.listeners.add(listener);
    listener(this.getSession());
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.saveToStorage();
    const copy = this.getSession();
    this.listeners.forEach((listener) => {
      try {
        listener(copy);
      } catch (err) {
        console.error('Błąd listenera sesji tutora:', err);
      }
    });
  }

  public getSession(): ActiveTutorSession {
    return JSON.parse(JSON.stringify(this.session));
  }

  public isLiveActive(): boolean {
    return this.session.isLiveActive;
  }

  public setLiveActive(val: boolean): void {
    if (this.session.isLiveActive !== val) {
      this.session.isLiveActive = val;
      this.notify();
    }
  }

  public isGreetingSpoken(): boolean {
    return this.session.greetingSpoken;
  }

  public setGreetingSpoken(val: boolean): void {
    this.session.greetingSpoken = val;
    this.notify();
  }

  public startLiveSession(
    topic?: string,
    subject?: string,
    activateLive: boolean = false,
    agentMode: TutorAgentMode = 'STANDARD_MAYA'
  ): string {
    this.clearPauseTimers();
    const sessionId = `tutor-sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this.session = {
      sessionId,
      isLiveActive: activateLive,
      startTime: Date.now(),
      detectedSubject: subject || 'Wiedza ogólna',
      detectedTopic: topic || '',
      greetingSpoken: false,
      messages: [],
      agentMode,
      tutorIdentity: getTutorIdentityForMode(agentMode)
    };
    this.notify();
    return sessionId;
  }

  public setSessionAgentMode(agentMode: TutorAgentMode): void {
    this.session.agentMode = agentMode;
    this.session.tutorIdentity = getTutorIdentityForMode(agentMode);
    this.notify();
  }

  public endLiveSession(): ActiveTutorSession {
    this.clearPauseTimers();
    const previous = this.getSession();
    this.session = {
      sessionId: `tutor-sess-${Date.now()}`,
      isLiveActive: false,
      startTime: Date.now(),
      detectedSubject: 'Wiedza ogólna',
      detectedTopic: '',
      greetingSpoken: false,
      messages: [],
      agentMode: 'STANDARD_MAYA',
      tutorIdentity: getTutorIdentityForMode('STANDARD_MAYA')
    };
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(STORAGE_ACTIVE_TUTOR_SESSION);
      } catch {}
    }
    this.notify();
    return previous;
  }

  public addMessage(speaker: 'tutor' | 'user', text: string): void {
    const msg: TutorSessionMessage = {
      id: `tmsg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      speaker,
      text: text.trim(),
      timestamp: new Date().toISOString()
    };
    this.session.messages.push(msg);
    if (speaker === 'tutor') {
      this.session.lastExplanation = text.trim();
    }
    this.notify();
  }

  public updateTopicAndSubject(topic: string, subject: string): void {
    this.session.detectedTopic = topic;
    this.session.detectedSubject = subject;
    this.notify();
  }

  public setLastExplanation(text: string): void {
    this.session.lastExplanation = text;
    this.notify();
  }

  public mergeRemoteSession(
    remoteSession: Partial<ActiveTutorSession> | null | undefined,
    options?: { preferServerOnConflict?: boolean }
  ): boolean {
    if (isNonPersonalizedMode() || !remoteSession || typeof remoteSession !== 'object') return false;
    const merged = mergeTutorSession(remoteSession, this.session, {
      preferIncoming: options?.preferServerOnConflict
    }) as ActiveTutorSession | null;
    if (!merged) return false;
    if (
      merged.sessionId === this.session.sessionId &&
      JSON.stringify(merged.messages || []) === JSON.stringify(this.session.messages || []) &&
      merged.detectedTopic === this.session.detectedTopic &&
      merged.detectedSubject === this.session.detectedSubject
    ) {
      return false;
    }
    this.session = {
      ...merged,
      isLiveActive: this.session.isLiveActive
    };
    this.notify();
    return true;
  }
}

export const tutorService = new TutorService();
