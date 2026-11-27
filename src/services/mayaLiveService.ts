import { Conversation } from '@elevenlabs/client';
import type { UserProfile, UserSettings, Attachment, MistakeHandoffContext } from '../types/index.ts';
import { voiceService } from './voiceService.ts';
import { tutorService } from './tutorService.ts';
import { memoryService } from './memoryService.ts';
import { aiService } from './aiService.ts';
import { isNonPersonalizedMode } from './modeIsolation.ts';

export type MayaLiveStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'interrupted'
  | 'disconnected'
  | 'error';

export interface MayaStartOptions {
  profile?: UserProfile;
  settings: UserSettings;
  activeTopic?: string;
  activeSubject?: string;
  attachments?: Attachment[];
  mistakeContext?: MistakeHandoffContext | null;
}

export interface MayaStartResult {
  success: boolean;
  error?: string;
  isPermissionDenied?: boolean;
  missingConfig?: boolean;
  isInsecureContext?: boolean;
}

export interface MayaTranscriptItem {
  id?: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

type StatusListener = (status: MayaLiveStatus, error?: string) => void;
type CaptionListener = (caption: string, speaker: 'user' | 'tutor' | 'system') => void;
type VolumeListener = (micVolume: number, audioVolume: number) => void;
type TranscriptListener = (transcript: MayaTranscriptItem[]) => void;

class MayaLiveService {
  private conversation: any = null;
  private engine: 'elevenlabs' | 'kerykio' | 'native_live' | null = null;
  private status: MayaLiveStatus = 'idle';
  private errorMessage: string | null = null;
  private conversationId: string | null = null;
  private isMuted: boolean = false;

  private currentMicVolume: number = 0;
  private currentAudioVolume: number = 0;
  private volumeAnimationId: number | null = null;
  private currentAbortController: AbortController | null = null;
  private nativeUnsubscribers: Array<() => void> = [];
  private isSessionActive: boolean = false;
  private isStartingSession: boolean = false;
  private sessionStartSeq: number = 0;
  private processedUtteranceIds: Set<string> = new Set();
  private inFlightUtteranceId: string | null = null;
  private responseGenerationId: number = 0;
  private activeTutorSessionId: string | null = null;
  private lastSubmittedUserUtterance: { text: string; ts: number } | null = null;
  private lastSentContextDigest: string | null = null;
  private lastFinalizedSessionKey: string | null = null;
  private activeVoiceSessionMeta: {
    subject?: string;
    topic?: string;
    agentMode?: string;
    startTime?: number;
  } | null = null;

  private transcript: MayaTranscriptItem[] = [];
  private pendingAttachments: Attachment[] = [];
  private sessionAttachments: Attachment[] = [];

  private statusListeners: Set<StatusListener> = new Set();
  private captionListeners: Set<CaptionListener> = new Set();
  private volumeListeners: Set<VolumeListener> = new Set();
  private transcriptListeners: Set<TranscriptListener> = new Set();

  public getStatus(): MayaLiveStatus {
    return this.status;
  }

  public getEngine(): 'elevenlabs' | 'kerykio' | 'native_live' | null {
    return this.engine;
  }

  public getConversationId(): string | null {
    return this.conversationId;
  }

  public getIsMuted(): boolean {
    return this.isMuted;
  }

  public getTranscript(): MayaTranscriptItem[] {
    return [...this.transcript];
  }

  public getPendingAttachments(): Attachment[] {
    return [...this.pendingAttachments];
  }

  public setPendingAttachments(atts: Attachment[]) {
    this.pendingAttachments = atts.slice(0, 5);
    this.sessionAttachments = [...this.pendingAttachments];
  }

  public getSessionAttachments(): Attachment[] {
    return [...this.sessionAttachments];
  }

  public setSessionAttachments(atts: Attachment[]) {
    this.sessionAttachments = atts.slice(0, 5);
    this.pendingAttachments = [...this.sessionAttachments];
  }

  public clearPendingAttachments() {
    this.pendingAttachments = [];
    this.sessionAttachments = [];
  }

  public clearSessionAttachments() {
    this.pendingAttachments = [];
    this.sessionAttachments = [];
  }

  public clearTranscript() {
    this.transcript = [];
    this.notifyTranscript();
  }

  public subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status, this.errorMessage || undefined);
    return () => this.statusListeners.delete(listener);
  }

  public subscribeCaption(listener: CaptionListener): () => void {
    this.captionListeners.add(listener);
    return () => this.captionListeners.delete(listener);
  }

  public subscribeVolume(listener: VolumeListener): () => void {
    this.volumeListeners.add(listener);
    listener(this.currentMicVolume, this.currentAudioVolume);
    return () => this.volumeListeners.delete(listener);
  }

  public subscribeTranscript(listener: TranscriptListener): () => void {
    this.transcriptListeners.add(listener);
    listener(this.transcript);
    return () => this.transcriptListeners.delete(listener);
  }

  private setStatus(status: MayaLiveStatus, error?: string) {
    this.status = status;
    this.errorMessage = error || null;
    this.statusListeners.forEach((fn) => {
      try {
        fn(status, error);
      } catch (e) {
        console.error('Błąd status listenera MayaLive:', e);
      }
    });
  }

  private emitCaption(caption: string, speaker: 'user' | 'tutor' | 'system') {
    this.captionListeners.forEach((fn) => {
      try {
        fn(caption, speaker);
      } catch (e) {
        console.error('Błąd caption listenera MayaLive:', e);
      }
    });
  }

  private addTranscriptMessage(sender: 'user' | 'assistant', text: string) {
    const item: MayaTranscriptItem = {
      sender,
      text,
      timestamp: new Date().toISOString()
    };
    this.transcript.push(item);
    this.notifyTranscript();

    if (sender === 'user' && text) {
      memoryService.detectAndSaveMemoryIntent(text).catch(() => {});
    }
  }

  private notifyTranscript() {
    const copy = [...this.transcript];
    this.transcriptListeners.forEach((fn) => {
      try {
        fn(copy);
      } catch {}
    });
  }

  private notifyVolume(mic: number, audio: number) {
    this.volumeListeners.forEach((fn) => {
      try {
        fn(mic, audio);
      } catch {}
    });
  }

  private cleanupNativeSubscriptions() {
    this.nativeUnsubscribers.forEach((fn) => {
      try { fn(); } catch {}
    });
    this.nativeUnsubscribers = [];
  }

  /**
   * Sprawdza stan uprawnień do mikrofonu przez Permissions API (jeśli obsługiwane)
   */
  public async checkMicrophonePermission(): Promise<'granted' | 'prompt' | 'denied' | 'unsupported'> {
    if (typeof navigator === 'undefined' || !navigator.permissions || !navigator.permissions.query) {
      return 'unsupported';
    }
    try {
      const res = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      return res.state as 'granted' | 'prompt' | 'denied';
    } catch {
      return 'unsupported';
    }
  }

  /**
   * Rozpoczyna sesję konwersacyjną Maya Live
   * KROK 1: Natychmiastowe żądanie mikrofonu przez getUserMedia w kontekście kliknięcia użytkownika!
   * KROK 2: Połączenie z ElevenLabs Conversational AI lub płynny fallback na natywny silnik Live Voice.
   */
  public async startSession(options: MayaStartOptions): Promise<MayaStartResult> {
    if (
      this.isStartingSession ||
      this.isSessionActive ||
      this.status === 'connecting' ||
      this.status === 'connected' ||
      this.status === 'listening' ||
      this.status === 'speaking'
    ) {
      return { success: true };
    }

    this.isStartingSession = true;
    const startSeq = ++this.sessionStartSeq;
    try {
      return await this.runStartSession(options, startSeq);
    } finally {
      this.isStartingSession = false;
    }
  }

  private async runStartSession(options: MayaStartOptions, startSeq: number): Promise<MayaStartResult> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
      const isLocalhost = typeof window !== 'undefined' && (
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1' ||
        window.location.hostname === '::1'
      );
      let msg = 'Twoja przeglądarka nie obsługuje przechwytywania dźwięku z mikrofonu.';
      if (typeof window !== 'undefined' && !isHttps && !isLocalhost) {
        msg = `Przeglądarka blokuje mikrofon na adresie IP bez szyfrowania HTTPS. Otwórz stronę przez bezpieczny adres: https://${window.location.host}/`;
      }
      this.setStatus('error', msg);
      return { success: false, error: msg, isInsecureContext: true };
    }

    // 1. Sprawdź stan uprawnień (bez destrukcyjnego otwierania i zamykania strumienia sprzętowego)
    if (typeof navigator !== 'undefined' && navigator.permissions && navigator.permissions.query) {
      try {
        const perm = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (startSeq !== this.sessionStartSeq) {
          return { success: false, error: 'Połączenie zostało anulowane.' };
        }
        if (perm.state === 'denied') {
          const msg = 'Dostęp do mikrofonu został zablokowany. Zezwól na mikrofon w przeglądarce (kliknij ikonę kłódki przy pasku adresu).';
          this.setStatus('error', msg);
          return {
            success: false,
            isPermissionDenied: true,
            error: msg
          };
        }
      } catch {}
    }

    if (startSeq !== this.sessionStartSeq) {
      return { success: false, error: 'Połączenie zostało anulowane.' };
    }

    this.setStatus('connecting');
    this.emitCaption('Uruchamianie Maya Live...', 'system');

    const selectedEngine = options.settings.tutorSettings?.conversationEngine || 'kerykio';
    const activeTutorSess = tutorService.getSession();
    this.activeVoiceSessionMeta = {
      subject: options.activeSubject || activeTutorSess.detectedSubject,
      topic: options.activeTopic || activeTutorSess.detectedTopic,
      agentMode: activeTutorSess.agentMode || 'STANDARD_MAYA',
      startTime: activeTutorSess.startTime || Date.now()
    };

    // 2. Jeśli wybrano ElevenLabs Conversational AI — połącz z agentem ElevenLabs
    if (selectedEngine === 'elevenlabs') {
      try {
        const sessionResponse = await fetch('/api/tutor/maya/session', {
          method: 'POST',
          headers: aiService.getRequestHeaders(),
          credentials: 'include',
          body: JSON.stringify({
            conversationId: activeTutorSess.sessionId,
            agentMode: activeTutorSess.agentMode || 'STANDARD_MAYA',
            transient: isNonPersonalizedMode(),
            isReconnect: this.transcript.length > 0,
            userProfile: options.profile,
            tutorSettings: options.settings.tutorSettings,
            personalizationPreferences: options.settings.personalizationPreferences,
            activeTopic: options.activeTopic,
            activeSubject: options.activeSubject,
            mistakeContext: options.mistakeContext || undefined
          })
        });

        if (sessionResponse.ok) {
          const sessionData = await sessionResponse.json();
          if (sessionData.success && (sessionData.conversationToken || sessionData.signedUrl || sessionData.agentId)) {
            const startConfig: any = {
              dynamicVariables: sessionData.dynamicVariables,
              ...(sessionData.clientOverrides ? { overrides: sessionData.clientOverrides } : {}),
              onConnect: ({ conversationId }: { conversationId: string }) => {
                this.conversationId = conversationId;
                this.lastFinalizedSessionKey = null;
                this.setStatus('connected');
                this.emitCaption('Połączono z Mayą (ElevenLabs). Mów swobodnie — słucham Cię...', 'system');
                tutorService.setLiveActive(true);
                this.startVolumePolling();
                if (
                  !isNonPersonalizedMode() &&
                  typeof sessionData?.contextualUpdate === 'string' &&
                  sessionData.contextualUpdate.trim() &&
                  typeof this.conversation?.sendContextualUpdate === 'function'
                ) {
                  const digest = String(sessionData.sessionContextDigest || sessionData.contextualUpdate);
                  if (this.lastSentContextDigest !== digest) {
                    this.lastSentContextDigest = digest;
                    try {
                      this.conversation.sendContextualUpdate(sessionData.contextualUpdate, {
                        contextId: sessionData.sessionContextDigest
                      });
                    } catch {}
                  }
                }
              },
              onDisconnect: () => {
                this.stopVolumePolling();
                this.finalizeTranscriptToBackend(true, false);
                this.setStatus('idle');
                this.emitCaption('Sesja Maya Live została zakończona.', 'system');
                tutorService.setLiveActive(false);
                voiceService.notifySpeaking(false, 0);
                voiceService.notifyListening(false, '');
              },
              onStatusChange: ({ status }: { status: string }) => {
                if (status === 'connecting') {
                  if (startSeq !== this.sessionStartSeq) {
      return { success: false, error: 'Połączenie zostało anulowane.' };
    }

    this.setStatus('connecting');
                } else if (status === 'connected') {
                  this.setStatus('connected');
                } else if (status === 'disconnected' && this.status !== 'error') {
                  this.setStatus('idle');
                }
              },
              onModeChange: ({ mode }: { mode: 'speaking' | 'listening' }) => {
                if (mode === 'speaking') {
                  this.setStatus('speaking');
                  voiceService.notifySpeaking(true, 1);
                } else if (mode === 'listening') {
                  this.setStatus('listening');
                  voiceService.notifySpeaking(false, 0);
                }
              },
              onInterruption: () => {
                this.setStatus('interrupted');
                voiceService.notifyInterrupted();
                voiceService.notifySpeaking(false, 0);
                this.emitCaption('Wchodzisz w słowo — słucham...', 'system');
                setTimeout(() => {
                  if (this.status === 'interrupted') {
                    this.setStatus('listening');
                  }
                }, 200);
              },
              onMessage: (msg: { message: string; role: 'user' | 'agent' | string }) => {
                const rawRole = (msg.role || '').toLowerCase();
                const speakerRole: 'user' | 'tutor' = rawRole === 'user' ? 'user' : 'tutor';
                const text = (msg.message || '').trim();
                if (!text) return;

                this.addTranscriptMessage(speakerRole === 'user' ? 'user' : 'assistant', text);
                tutorService.addMessage(speakerRole, text);

                if (speakerRole === 'user') {
                  this.emitCaption(text, 'user');
                  voiceService.notifyListening(true, text);
                } else {
                  this.emitCaption(text, 'tutor');
                  voiceService.notifySpokenPhrase(text);
                  tutorService.setLastExplanation(text);
                }
              },
              onError: (errMsg: any) => {
                const rawErr = typeof errMsg === 'string' ? errMsg : errMsg?.message || String(errMsg || '');
                const cleanErr =
                  rawErr.includes('Server error: Unknown error') || rawErr.toLowerCase().includes('override for field')
                    ? 'Sesja ElevenLabs Conversational AI napotkała błąd parametrów połączenia. Spróbuj ponownie.'
                    : rawErr;
                console.warn('ElevenLabs Conversational AI błąd połączenia:', cleanErr);
                this.setStatus('error', cleanErr);
              }
            };

            if (sessionData.conversationToken) {
              startConfig.conversationToken = sessionData.conversationToken;
              startConfig.connectionType = 'webrtc';
            } else if (sessionData.signedUrl) {
              startConfig.signedUrl = sessionData.signedUrl;
              startConfig.connectionType = 'websocket';
            } else {
              startConfig.agentId = sessionData.agentId;
            }

            const conv = await Conversation.startSession(startConfig);
            if (startSeq !== this.sessionStartSeq) {
              try {
                if (typeof conv?.endSession === 'function') {
                  await conv.endSession();
                }
              } catch {}
              return { success: false, error: 'Połączenie zostało anulowane.' };
            }
            this.conversation = conv;
            this.engine = 'elevenlabs';

            if (this.isMuted && this.conversation?.setMicMuted) {
              this.conversation.setMicMuted(true);
            }
            return { success: true };
          } else {
            const errMsg = sessionData.message || 'Nie udało się połączyć z agentem ElevenLabs.';
            this.setStatus('error', errMsg);
            return { success: false, error: errMsg, missingConfig: sessionData.error === 'MISSING_API_KEY' };
          }
        } else {
          const errData = await sessionResponse.json().catch(() => ({}));
          const errMsg = errData.message || `Błąd serwera (${sessionResponse.status}) przy łączeniu z ElevenLabs.`;
          this.setStatus('error', errMsg);
          return { success: false, error: errMsg, missingConfig: errData.error === 'MISSING_API_KEY' };
        }
      } catch (elevenErr: any) {
        console.warn('ElevenLabs Conversational AI niedostępny:', elevenErr);
        const errMsg = `Nie udało się połączyć z ElevenLabs: ${elevenErr.message || 'Błąd sieci'}. Możesz przełączyć na silnik Kerykio Learn w ustawieniach.`;
        this.setStatus('error', errMsg);
        return { success: false, error: errMsg };
      }
    }

    // 3. SILNIK KERYKIO LEARN (Wbudowany szybki silnik ciągłej rozmowy głosowej - domyślny)
    this.engine = 'kerykio';
    this.isSessionActive = true;
    this.processedUtteranceIds.clear();
    this.inFlightUtteranceId = null;
    this.lastSubmittedUserUtterance = null;
    voiceService.clearTranscriptionBuffer();
    const activeSess = tutorService.getSession();
    if (this.activeTutorSessionId !== activeSess.sessionId) {
      this.activeTutorSessionId = activeSess.sessionId;
      this.transcript = (activeSess.messages || [])
        .filter((m) => typeof m.text === 'string' && m.text.trim().length > 0)
        .map((m) => ({
          sender: m.speaker === 'user' ? 'user' : 'assistant',
          text: m.text.trim(),
          timestamp: m.timestamp
        }));
      this.notifyTranscript();
    }
    this.cleanupNativeSubscriptions();

      // Podłącz subskrypcje z voiceService do stanu MayaLiveService
      const unsubListen = voiceService.subscribeListening((listening, transcript, error) => {
        if (listening) {
          if (this.status !== 'speaking' && this.status !== 'thinking') {
            this.setStatus('listening');
          }
          if (transcript) {
            this.emitCaption(transcript, 'user');
          }
        } else if (this.status === 'listening' && !this.isSessionActive) {
          this.setStatus('idle');
        }
        if (error) {
          this.setStatus('error', error);
        }
      });

      const unsubInterruption = voiceService.subscribeInterruption(() => {
        this.responseGenerationId++;
        this.inFlightUtteranceId = null;
        if (this.currentAbortController) {
          this.currentAbortController.abort();
          this.currentAbortController = null;
        }
        this.setStatus('interrupted');
        this.emitCaption('Wchodzisz w słowo — słucham...', 'system');
        setTimeout(() => {
          if (this.status === 'interrupted') {
            this.setStatus('listening');
            if (!voiceService.getIsListening()) {
              voiceService.startListening();
            }
          }
        }, 250);
      });

      const unsubUtterance = voiceService.subscribeUtteranceCompleted(async (spokenText, utteranceId) => {
        await this.handleNativeSpeechCompleted(spokenText, options, utteranceId);
      });

      const unsubMicVol = voiceService.subscribeMicVolume((vol) => {
        this.currentMicVolume = vol;
        this.notifyVolume(vol, this.currentAudioVolume);
      });

      const unsubAudioVol = voiceService.subscribeAudioVolume((vol) => {
        this.currentAudioVolume = vol;
        this.notifyVolume(this.currentMicVolume, vol);
      });

      const unsubSpeechProg = voiceService.subscribeSpeechProgress((info) => {
        if (
          this.isSessionActive &&
          (this.engine === 'kerykio' || this.engine === 'native_live') &&
          info.activePhrase
        ) {
          this.emitCaption(info.fullText || info.activePhrase, 'tutor');
        }
      });

      this.nativeUnsubscribers.push(
        unsubListen,
        unsubInterruption,
        unsubUtterance,
        unsubMicVol,
        unsubAudioVol,
        unsubSpeechProg
      );

      const startRes = await voiceService.startListening();
      if (startSeq !== this.sessionStartSeq) {
        this.isSessionActive = false;
        this.cleanupNativeSubscriptions();
        voiceService.stopListening();
        return { success: false, error: 'Połączenie zostało anulowane.' };
      }
      if (!startRes.success) {
        this.cleanupNativeSubscriptions();
        this.setStatus('error', startRes.error || 'Nie udało się uruchomić nasłuchu mikrofonu.');
        return {
          success: false,
          isPermissionDenied: startRes.isPermissionDenied,
          error: startRes.error
        };
      }

      this.setStatus('listening');
      this.emitCaption('Słucham Cię... Mów swobodnie', 'system');
      tutorService.setLiveActive(true);
      return { success: true };
  }

  /**
   * Obsługa wypowiedzi ucznia w silniku ciągłym Live Voice
   */
  private async handleNativeSpeechCompleted(spokenText: string, options: MayaStartOptions, utteranceId?: string) {
    const cleanText = spokenText.replace(/\s+/g, ' ').trim();
    if (!cleanText || cleanText.length < 2 || (!this.isSessionActive && this.status === 'idle')) return;

    const nowMs = Date.now();
    if (
      this.lastSubmittedUserUtterance &&
      this.lastSubmittedUserUtterance.text.toLowerCase() === cleanText.toLowerCase() &&
      nowMs - this.lastSubmittedUserUtterance.ts < 1800
    ) {
      return;
    }

    if (utteranceId) {
      if (this.processedUtteranceIds.has(utteranceId) || this.inFlightUtteranceId === utteranceId) {
        return;
      }
      this.inFlightUtteranceId = utteranceId;
      this.processedUtteranceIds.add(utteranceId);
      if (this.processedUtteranceIds.size > 100) {
        const oldest = this.processedUtteranceIds.values().next().value;
        if (oldest) this.processedUtteranceIds.delete(oldest);
      }
    }

    this.lastSubmittedUserUtterance = { text: cleanText, ts: nowMs };
    this.addTranscriptMessage('user', cleanText);
    tutorService.addMessage('user', cleanText);
    this.emitCaption(cleanText, 'user');
    this.setStatus('thinking');

    const responseGenId = ++this.responseGenerationId;
    voiceService.resetTurnText();

    if (this.currentAbortController) {
      this.currentAbortController.abort();
    }
    const controller = new AbortController();
    this.currentAbortController = controller;

    const attachmentsToSend = this.sessionAttachments.length > 0
      ? [...this.sessionAttachments]
      : (this.pendingAttachments.length > 0
          ? [...this.pendingAttachments]
          : (options.attachments || []));
    // Załączniki są zachowywane w kontekście sesji w kolejnych turach rozmowy, dopóki użytkownik ich nie usunie

    const tutorSession = tutorService.getSession();
    const greetingMsg = tutorSession.messages.find((m) => m.speaker === 'tutor')?.text?.trim() || '';
    let fullResponse = '';

    const commitPartialIfPresent = () => {
      const cleanPartial = fullResponse.replace(/\[TOPIC:[^\]]+\]/gi, '').trim();
      if (!cleanPartial) return;
      const lastEntry = this.transcript[this.transcript.length - 1];
      if (!lastEntry || lastEntry.sender !== 'assistant' || lastEntry.text !== cleanPartial) {
        this.addTranscriptMessage('assistant', cleanPartial);
        tutorService.addMessage('tutor', cleanPartial);
        tutorService.setLastExplanation(cleanPartial);
      }
    };

    try {
      const response = await fetch('/api/tutor/stream', {
        method: 'POST',
        headers: aiService.getRequestHeaders(),
        credentials: 'include',
        signal: controller.signal,
        body: JSON.stringify({
          message: cleanText,
          conversationId: tutorSession.sessionId,
          transient: isNonPersonalizedMode(),
          subject: options.activeSubject || 'Dowolny',
          activeTopic: options.activeTopic || undefined,
          mistakeContext: options.mistakeContext || undefined,
          attachments: attachmentsToSend,
          greetingAlreadyDisplayed: Boolean(tutorSession.greetingSpoken),
          sessionGreetingText: greetingMsg || undefined,
          history: this.transcript.slice(0, -1).slice(-16).map((h) => ({
            sender: h.sender === 'user' ? 'user' : 'assistant',
            text: h.text
          })),
          userProfile: options.profile,
          tutorSettings: options.settings.tutorSettings,
          personalizationPreferences: options.settings.personalizationPreferences,
          style: options.settings.responseStyle,
          educationLevel: options.settings.educationLevel
        })
      });

      if (!response.ok || !response.body) {
        throw new Error(`Błąd serwera (${response.status})`);
      }
      if (responseGenId !== this.responseGenerationId || controller.signal.aborted) {
        return;
      }

      let hasStartedSpeaking = false;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        if (responseGenId !== this.responseGenerationId || controller.signal.aborted) {
          try { await reader.cancel(); } catch {}
          commitPartialIfPresent();
          return;
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (responseGenId !== this.responseGenerationId || controller.signal.aborted) {
          try { await reader.cancel(); } catch {}
          commitPartialIfPresent();
          return;
        }
        const chunk = decoder.decode(value, { stream: true });
        fullResponse += chunk;

        const cleanChunk = chunk
          .replace(/\[TOPIC:[^\]]+\]/gi, '')
          .replace(/[*#_~`>]/g, '')
          .replace(/^\s*[-+*]\s+/gm, '')
          .replace(/\\\[[\s\S]*?\\\]/g, '')
          .replace(/\\\([\s\S]*?\\\)/g, '')
          .replace(/\$\$[\s\S]*?\$\$/g, '')
          .replace(/\$[^$\n]+\$/g, '');

        const cleanFull = fullResponse.replace(/\[TOPIC:[^\]]+\]/gi, '').trim();
        if (!hasStartedSpeaking && (cleanFull || cleanChunk.trim())) {
          hasStartedSpeaking = true;
          this.setStatus('speaking');
        }
        if (cleanFull) {
          // Przekazujemy pełny tekst bieżącej odpowiedzi do voiceService dla linijek telepromptera
          voiceService.setTurnFullText(cleanFull);
          this.emitCaption(cleanFull, 'tutor');
        }

        if (cleanChunk) {
          voiceService.feedStreamChunk(cleanChunk);
        }
      }

      const cleanPartial = fullResponse.replace(/\[TOPIC:[^\]]+\]/gi, '').trim();
      if (responseGenId !== this.responseGenerationId || controller.signal.aborted) {
        commitPartialIfPresent();
        return;
      }

      const cleanFinal = cleanPartial;
      if (!cleanFinal) {
        if (this.isSessionActive && (this.engine === 'kerykio' || this.engine === 'native_live')) {
          this.setStatus('listening');
        }
        return;
      }

      voiceService.finishStreamFeed(() => {
        if (
          responseGenId === this.responseGenerationId &&
          this.isSessionActive &&
          this.status !== 'idle' &&
          (this.engine === 'kerykio' || this.engine === 'native_live')
        ) {
          this.setStatus('listening');
          if (!voiceService.getIsListening()) {
            voiceService.startListening();
          }
        }
      });

      if (responseGenId === this.responseGenerationId) {
        const lastEntry = this.transcript[this.transcript.length - 1];
        if (!lastEntry || lastEntry.sender !== 'assistant' || lastEntry.text !== cleanFinal) {
          this.addTranscriptMessage('assistant', cleanFinal);
          tutorService.addMessage('tutor', cleanFinal);
          tutorService.setLastExplanation(cleanFinal);
        }
      }
    } catch (err: any) {
      const cleanPartial = typeof fullResponse === 'string' ? fullResponse.replace(/\[TOPIC:[^\]]+\]/gi, '').trim() : '';
      if (cleanPartial) {
        const lastEntry = this.transcript[this.transcript.length - 1];
        if (!lastEntry || lastEntry.sender !== 'assistant' || lastEntry.text !== cleanPartial) {
          this.addTranscriptMessage('assistant', cleanPartial);
          tutorService.addMessage('tutor', cleanPartial);
          tutorService.setLastExplanation(cleanPartial);
        }
      }
      if (err.name === 'AbortError') return;
      console.warn('Błąd strumienia Tutora:', err);
      this.setStatus('error', err.message || 'Błąd odpowiedzi Tutora.');
    } finally {
      if (this.inFlightUtteranceId === (utteranceId || null)) {
        this.inFlightUtteranceId = null;
      }
      if (this.currentAbortController === controller) {
        this.currentAbortController = null;
      }
    }
  }

  /**
   * Pozwala zadać pytanie lub poprosić Mayę o wyjaśnienie sfotografowanego materiału
   */
  public async askWithAttachments(
    question: string,
    attachments: Attachment[],
    options: MayaStartOptions
  ): Promise<void> {
    this.setSessionAttachments(attachments.slice(0, 5));
    await this.handleNativeSpeechCompleted(question, options);
  }

  private finalizeTranscriptToBackend(isCompleted: boolean, keepalive: boolean): void {
    if (isNonPersonalizedMode()) return;
    const hasUserTurn = this.transcript.some((m) => m.sender === 'user' && m.text.trim().length > 0);
    if (!hasUserTurn) return;

    const sess = tutorService.getSession();
    const convId = this.conversationId || sess.sessionId;
    if (!convId) return;

    const dedupKey = `${convId}:${this.transcript.length}:${isCompleted ? 'done' : 'live'}`;
    if (this.lastFinalizedSessionKey === dedupKey) return;
    this.lastFinalizedSessionKey = dedupKey;

    const usedEngine = this.engine === 'elevenlabs' ? 'elevenlabs' : 'kerykio';
    const startMs = this.activeVoiceSessionMeta?.startTime || sess.startTime || Date.now();
    const durationSeconds = Math.max(0, Math.round((Date.now() - startMs) / 1000));

    void aiService.finalizeVoiceSession(
      {
        conversationId: convId,
        elevenlabsConversationId: usedEngine === 'elevenlabs' ? convId : undefined,
        agentMode: this.activeVoiceSessionMeta?.agentMode || sess.agentMode || 'STANDARD_MAYA',
        conversationEngine: usedEngine,
        detectedSubject: this.activeVoiceSessionMeta?.subject || sess.detectedSubject,
        detectedTopic: this.activeVoiceSessionMeta?.topic || sess.detectedTopic,
        durationSeconds,
        durationMinutes: Number((durationSeconds / 60).toFixed(2)),
        isCompleted,
        messages: this.transcript.map((m, idx) => ({
          id: m.id || `${convId}-msg-${idx}`,
          sender: m.sender === 'user' ? 'user' : 'assistant',
          text: m.text,
          timestamp: m.timestamp
        }))
      },
      { keepalive }
    );
  }

  /**
   * Zatrzymuje aktywną sesję Maya Live i zwalnia zasoby audio
   */
  public async endSession(): Promise<void> {
    this.sessionStartSeq++;
    this.isStartingSession = false;
    this.finalizeTranscriptToBackend(true, true);
    this.isSessionActive = false;
    this.lastSentContextDigest = null;
    this.responseGenerationId++;
    this.inFlightUtteranceId = null;
    this.lastSubmittedUserUtterance = null;
    this.stopVolumePolling();

    this.pendingAttachments = [];
    this.sessionAttachments = [];

    if (this.currentAbortController) {
      this.currentAbortController.abort();
      this.currentAbortController = null;
    }

    if (this.conversation) {
      try {
        if (typeof this.conversation.endSession === 'function') {
          await this.conversation.endSession();
        }
      } catch (e) {
        console.warn('Błąd podczas zamykania sesji conversation:', e);
      }
      this.conversation = null;
    }

    voiceService.clearTranscriptionBuffer();
    voiceService.stopListening();
    voiceService.stop();
    this.cleanupNativeSubscriptions();

    this.engine = null;
    this.setStatus('idle');
    this.conversationId = null;
    tutorService.setLiveActive(false);
    voiceService.notifySpeaking(false, 0);
    voiceService.notifyListening(false, '');
    voiceService.notifyAudioVolume(0);
    voiceService.notifyMicVolume(0);
  }

  /**
   * Przełącza wyciszenie mikrofonu w aktywnej sesji
   */
  public setMuted(muted: boolean): boolean {
    this.isMuted = muted;
    if (this.conversation && typeof this.conversation.setMicMuted === 'function') {
      try {
        this.conversation.setMicMuted(muted);
      } catch (e) {
        console.warn('Błąd setMicMuted:', e);
      }
    }
    voiceService.setMicMuted(muted);
    return this.isMuted;
  }

  /**
   * Alias dla wyciszenia mikrofonu ucznia
   */
  public setMicMuted(muted: boolean): boolean {
    return this.setMuted(muted);
  }

  /**
   * Wymusza przerwanie mowy Mayi (interruption / barge-in)
   */
  public interrupt() {
    if (!this.isSessionActive && this.status === 'idle') return;

    this.responseGenerationId++;
    this.inFlightUtteranceId = null;

    if (this.currentAbortController) {
      this.currentAbortController.abort();
      this.currentAbortController = null;
    }

    if (this.engine === 'elevenlabs' && this.conversation?.interrupt) {
      try { this.conversation.interrupt(); } catch {}
    }

    if (this.engine === 'kerykio' || this.engine === 'native_live') {
      voiceService.interrupt();
    }

    this.setStatus('interrupted');
    voiceService.notifySpeaking(false, 0);
    this.emitCaption('Wchodzisz w słowo — słucham...', 'system');
    setTimeout(() => {
      if (this.status === 'interrupted') {
        this.setStatus('listening');
        if ((this.engine === 'kerykio' || this.engine === 'native_live') && !voiceService.getIsListening()) {
          voiceService.startListening();
        }
      }
    }, 200);
  }

  /**
   * Pętla odczytu energii mikrofonu i głosu w czasie rzeczywistym dla ElevenLabs
   */
  private startVolumePolling() {
    this.stopVolumePolling();

    const poll = () => {
      if (!this.conversation || this.status === 'idle' || this.status === 'error') {
        return;
      }

      try {
        let mic = 0;
        let audio = 0;

        if (typeof this.conversation.getInputVolume === 'function') {
          mic = Math.max(0, Math.min(1, this.conversation.getInputVolume() || 0));
        }
        if (typeof this.conversation.getOutputVolume === 'function') {
          audio = Math.max(0, Math.min(1, this.conversation.getOutputVolume() || 0));
        }

        this.currentMicVolume = mic;
        this.currentAudioVolume = audio;
        this.notifyVolume(mic, audio);
        voiceService.notifyMicVolume(mic);
        voiceService.notifyAudioVolume(audio);

        if (this.status === 'speaking') {
          voiceService.notifySpeaking(true, audio > 0.05 ? 1 : 0);
        }
      } catch (e) {
        // Ignoruj błędy pojedynczej klatki
      }

      this.volumeAnimationId = requestAnimationFrame(poll);
    };

    this.volumeAnimationId = requestAnimationFrame(poll);
  }

  private stopVolumePolling() {
    if (this.volumeAnimationId !== null) {
      cancelAnimationFrame(this.volumeAnimationId);
      this.volumeAnimationId = null;
    }
    this.currentMicVolume = 0;
    this.currentAudioVolume = 0;
  }
}

export const mayaLiveService = new MayaLiveService();
