import { normalizeTextForSpeech } from './speechTextNormalizer.ts';
import { profileService } from './profileService.ts';

// Web Speech API interface definitions
interface IWindow extends Window {
  SpeechRecognition?: any;
  webkitSpeechRecognition?: any;
}

type SpeakingListener = (isSpeaking: boolean) => void;
type BoundaryListener = (word: string) => void;
type ActiveMessageListener = (messageId: string | null) => void;

class SpeechService {
  private synth: SpeechSynthesis | null = null;
  private recognition: any = null;
  private isListening = false;
  private explicitlyStopped = false;
  private accumulatedFinalTranscript = '';
  private currentSessionTranscript = '';
  private isCurrentlySpeaking = false;
  private activeMessageId: string | null = null;
  private currentSpeakToken = 0;
  private currentAudio: HTMLAudioElement | null = null;
  private currentAudioUrl: string | null = null;
  private currentFetchAbort: AbortController | null = null;
  private preferredVoice: SpeechSynthesisVoice | null = null;
  private ttsChunkCache: Map<string, Blob> = new Map();
  private prewarmedAudio: Map<string, { audio: HTMLAudioElement; url: string }> = new Map();
  private pendingChunkFetches: Map<string, Promise<Blob | null>> = new Map();
  private serverTtsStatus: { available: boolean; checkedAt: number } | null = null;
  private speakingListeners: SpeakingListener[] = [];
  private boundaryListeners: BoundaryListener[] = [];
  private activeMessageListeners: ActiveMessageListener[] = [];

  constructor() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.synth = window.speechSynthesis;
      this.loadVoices();
      if (this.synth.onvoiceschanged !== undefined) {
        this.synth.onvoiceschanged = () => this.loadVoices();
      }
    }

    this.recognition = this.initRecognition();
  }

  private initRecognition(): any {
    const win = typeof window !== 'undefined' ? (window as unknown as IWindow) : null;
    const SpeechRec = win?.SpeechRecognition || win?.webkitSpeechRecognition;
    if (SpeechRec) {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'pl-PL';
      rec.maxAlternatives = 3;
      return rec;
    }
    return null;
  }

  private loadVoices() {
    if (!this.synth) return;
    const voices = this.synth.getVoices();
    if (!voices || voices.length === 0) return;

    // Znajdź najlepszy polski naturalny głos (priorytet: Natural Online / Zofia / Maja / Paulina / Google)
    const polishVoices = voices.filter(v => v.lang.toLowerCase().startsWith('pl'));
    if (polishVoices.length > 0) {
      const naturalOnline = polishVoices.find(v => /natural|online/i.test(v.name));
      const namedVoice = polishVoices.find(v => /zofia|maja|agnieszka|paulina|google/i.test(v.name));
      this.preferredVoice = naturalOnline || namedVoice || polishVoices[0];
    } else {
      this.preferredVoice = voices[0];
    }
  }

  public subscribeSpeakingStatus(listener: SpeakingListener): () => void {
    this.speakingListeners.push(listener);
    listener(this.isCurrentlySpeaking);
    return () => {
      this.speakingListeners = this.speakingListeners.filter(l => l !== listener);
    };
  }

  public subscribeActiveMessageId(listener: ActiveMessageListener): () => void {
    this.activeMessageListeners.push(listener);
    listener(this.activeMessageId);
    return () => {
      this.activeMessageListeners = this.activeMessageListeners.filter(l => l !== listener);
    };
  }

  public getActiveMessageId(): string | null {
    return this.activeMessageId;
  }

  public subscribeBoundary(listener: BoundaryListener): () => void {
    this.boundaryListeners.push(listener);
    return () => {
      this.boundaryListeners = this.boundaryListeners.filter(l => l !== listener);
    };
  }

  private notifySpeaking(status: boolean, messageId: string | null = null) {
    this.isCurrentlySpeaking = status;
    this.activeMessageId = status ? messageId : null;
    this.speakingListeners.forEach(listener => {
      try {
        listener(status);
      } catch (err) {
        console.error(err);
      }
    });
    this.activeMessageListeners.forEach(listener => {
      try {
        listener(this.activeMessageId);
      } catch (err) {
        console.error(err);
      }
    });
  }

  public isSpeaking(): boolean {
    return this.isCurrentlySpeaking;
  }

  private getEffectiveVoicePreset(): string {
    try {
      return profileService.getProfile()?.voicePresetId || 'female-01';
    } catch {
      return 'female-01';
    }
  }

  /**
   * Dzieli tekst na naturalne fragmenty z deterministycznym pierwszym fragmentem (Chunk 0).
   * Dzięki temu pierwszy fragment utworzony ze skończonego zdania już w trakcie strumieniowania
   * jest w 100% zgodny z pierwszym fragmentem całej wypowiedzi i trafia prosto w pamięć podręczną (cache).
   */
  public splitIntoNaturalChunks(text: string, maxLen = 420): string[] {
    const rawSentences = text.match(/[^.!?\n]+[.!?\n]+|\s*[^.!?\n]+$/g) || [text];
    const sentences = rawSentences.map((s) => s.trim()).filter(Boolean);
    if (sentences.length === 0) return [text];

    const chunks: string[] = [];

    // Pierwszy fragment (Chunk 0):
    // Zbudowany z 1 lub 2 zdań tak, aby miał co najmniej 35 znaków (lub był jedynym zdaniem)
    // i nie przekraczał 180 znaków.
    let chunk0 = '';
    let startIdx = 0;

    for (let i = 0; i < sentences.length; i++) {
      const s = sentences[i];
      if (!chunk0) {
        chunk0 = s;
        startIdx = i + 1;
        if (chunk0.length >= 35 || i === sentences.length - 1) {
          break;
        }
      } else {
        if ((chunk0 + ' ' + s).length <= 180) {
          chunk0 = chunk0 + ' ' + s;
          startIdx = i + 1;
          if (chunk0.length >= 35) {
            break;
          }
        } else {
          break;
        }
      }
    }

    if (chunk0) {
      chunks.push(chunk0);
    }

    // Kolejne fragmenty (Chunk 1, 2, ...) łączymy do standardowej długości maxLen
    let current = '';
    for (let i = startIdx; i < sentences.length; i++) {
      const s = sentences[i];
      if (!current) {
        current = s;
      } else if ((current + ' ' + s).length <= maxLen) {
        current = current + ' ' + s;
      } else {
        chunks.push(current);
        current = s;
      }
    }
    if (current) {
      chunks.push(current);
    }

    return chunks.length > 0 ? chunks : [text];
  }

  private cacheBlob(key: string, blob: Blob) {
    // Ogranicz rozmiar pamięci podręcznej do 80 fragmentów
    if (this.ttsChunkCache.size >= 80) {
      const oldestKey = this.ttsChunkCache.keys().next().value;
      if (oldestKey) {
        this.ttsChunkCache.delete(oldestKey);
        const pre = this.prewarmedAudio.get(oldestKey);
        if (pre) {
          try { URL.revokeObjectURL(pre.url); } catch {}
          this.prewarmedAudio.delete(oldestKey);
        }
      }
    }
    this.ttsChunkCache.set(key, blob);

    // Pre-inicjalizacja elementu Audio w pamięci przeglądarki dla natychmiastowego odtworzenia (0ms)
    if (typeof Audio !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
      try {
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.preload = 'auto';
        this.prewarmedAudio.set(key, { audio, url });
      } catch {}
    }
  }

  private async fetchChunkBlob(chunkText: string, signal?: AbortSignal): Promise<Blob | null> {
    const rawKey = chunkText.trim();
    if (!rawKey) return null;

    const presetId = this.getEffectiveVoicePreset();
    const cacheKey = `${presetId}:${rawKey}`;

    const cached = this.ttsChunkCache.get(cacheKey);
    if (cached) return cached;

    // Jeżeli niedawno sprawdziliśmy, że serwer TTS nie zwraca audio, nie blokuj odtwarzania
    if (
      this.serverTtsStatus &&
      !this.serverTtsStatus.available &&
      Date.now() - this.serverTtsStatus.checkedAt < 60_000
    ) {
      return null;
    }

    // Jeśli zapytanie o ten fragment jest już w toku (np. rozpoczęte podczas pisania przez AI),
    // dołącz do niego zamiast wysyłać drugie identyczne zapytanie
    const existingPromise = this.pendingChunkFetches.get(cacheKey);
    if (existingPromise) {
      if (!signal) return existingPromise;
      if (signal.aborted) return null;
      return new Promise<Blob | null>((resolve) => {
        const onAbort = () => resolve(null);
        signal.addEventListener('abort', onAbort, { once: true });
        existingPromise.then(
          (blob) => {
            signal.removeEventListener('abort', onAbort);
            resolve(blob);
          },
          () => {
            signal.removeEventListener('abort', onAbort);
            resolve(null);
          }
        );
      });
    }

    const fetchPromise = (async (): Promise<Blob | null> => {
      try {
        const res = await fetch('/api/voice/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            text: rawKey,
            presetId,
            voice: 'nova',
            speed: 1.02
          })
        });

        if (res.ok) {
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('audio')) {
            const blob = await res.blob();
            this.serverTtsStatus = { available: true, checkedAt: Date.now() };
            this.cacheBlob(cacheKey, blob);
            return blob;
          }
        }
        this.serverTtsStatus = { available: false, checkedAt: Date.now() };
        return null;
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          this.serverTtsStatus = { available: false, checkedAt: Date.now() };
        }
        return null;
      } finally {
        this.pendingChunkFetches.delete(cacheKey);
      }
    })();

    this.pendingChunkFetches.set(cacheKey, fetchPromise);
    return fetchPromise;
  }

  /**
   * Wywoływane już w trakcie pisania odpowiedzi przez AI (strumieniowanie w czacie).
   * Jak tylko pojawi się pierwsze ukończone zdanie (lub 1-2 zdania),
   * natychmiast rozpoczyna buforowanie Chunk 0 w tle.
   */
  public preloadStreamingTurn(streamingText: string): void {
    if (!streamingText || streamingText.length < 30) return;
    if (!/[.!?\n]/.test(streamingText)) return;

    if (!this.preferredVoice && this.synth) {
      this.loadVoices();
    }

    const cleanText = normalizeTextForSpeech(streamingText);
    if (!cleanText || cleanText.length < 30) return;

    const chunks = this.splitIntoNaturalChunks(cleanText, 420);
    if (chunks.length > 0) {
      const firstChunk = chunks[0];
      // Upewnij się, że pierwszy fragment jest już stabilnym, ukończonym zdaniem
      if (/[.!?]$/.test(firstChunk.trim()) || firstChunk.length >= 75) {
        void this.fetchChunkBlob(firstChunk);
      }
    }
  }

  /**
   * Przygotowuje i buforuje głos w tle (pre-cache), aby po kliknięciu "Odtwórz"
   * odpowiedź rozpoczęła się natychmiast bez żadnego opóźnienia.
   */
  public preloadMessage(text: string): void {
    if (!text || !text.trim()) return;
    if (!this.preferredVoice && this.synth) {
      this.loadVoices();
    }
    const cleanText = normalizeTextForSpeech(text);
    if (!cleanText) return;

    const chunks = this.splitIntoNaturalChunks(cleanText, 420);
    // Buforujemy w tle pierwsze 2 fragmenty odpowiedzi (Chunk 0 i Chunk 1)
    if (chunks.length > 0) {
      void this.fetchChunkBlob(chunks[0]);
    }
    if (chunks.length > 1) {
      void this.fetchChunkBlob(chunks[1]);
    }
  }

  public speak(
    text: string,
    onEnd?: () => void,
    onBoundary?: (word: string) => void,
    messageId?: string
  ) {
    // Zatrzymaj poprzednie odtwarzanie i unieważnij stary token
    this.stopSpeaking();
    const token = ++this.currentSpeakToken;
    const targetMsgId = messageId || `msg-${token}`;

    const cleanText = normalizeTextForSpeech(text);
    if (!cleanText) {
      if (onEnd) onEnd();
      return;
    }

    this.notifySpeaking(true, targetMsgId);

    const finishIfCurrent = () => {
      if (this.currentSpeakToken !== token) return;
      this.notifySpeaking(false, null);
      if (onEnd) onEnd();
    };

    // Najpierw sprawdzamy zbuforowany w tle głos neuronowy (lub pobieramy z wyprzedzeniem kolejny fragment)
    (async () => {
      const chunks = this.splitIntoNaturalChunks(cleanText, 420);
      let usedNeural = false;

      for (let i = 0; i < chunks.length; i++) {
        if (this.currentSpeakToken !== token) return;
        const chunkText = chunks[i];
        const abortCtrl = new AbortController();
        this.currentFetchAbort = abortCtrl;

        try {
          const blob = await this.fetchChunkBlob(chunkText, abortCtrl.signal);
          if (this.currentSpeakToken !== token) return;

          if (blob) {
            usedNeural = true;
            // Równolegle w tle pobierz kolejny fragment, aby przejście między zdaniami było bezszwowe
            if (i + 1 < chunks.length) {
              void this.fetchChunkBlob(chunks[i + 1]);
            }

            const presetId = this.getEffectiveVoicePreset();
            const chunkKey = `${presetId}:${chunkText.trim()}`;
            const pre = this.prewarmedAudio.get(chunkKey);

            await new Promise<void>((resolve, reject) => {
              if (this.currentSpeakToken !== token) {
                resolve();
                return;
              }

              // Jeśli mamy już pre-buforowany element Audio, startujemy od razu w 0ms
              if (pre) {
                this.prewarmedAudio.delete(chunkKey);
                if (this.currentAudioUrl && this.currentAudioUrl !== pre.url) {
                  try { URL.revokeObjectURL(this.currentAudioUrl); } catch {}
                }
                this.currentAudioUrl = pre.url;
                this.currentAudio = pre.audio;
                pre.audio.onended = () => resolve();
                pre.audio.onerror = () => reject(new Error('Audio playback failed'));
                pre.audio.play().catch(reject);
                return;
              }

              if (this.currentAudioUrl) {
                try { URL.revokeObjectURL(this.currentAudioUrl); } catch {}
              }
              const url = URL.createObjectURL(blob);
              this.currentAudioUrl = url;
              const audio = new Audio(url);
              this.currentAudio = audio;
              audio.onended = () => resolve();
              audio.onerror = () => reject(new Error('Audio playback failed'));
              audio.play().catch(reject);
            });
            continue;
          }
        } catch (err: any) {
          if (this.currentSpeakToken !== token) return;
          if (err?.name === 'AbortError') return;
        }

        // Jeżeli serwer TTS nie odpowiedział na pierwszym fragmencie, przechodzimy do zoptymalizowanego Web Speech
        if (!usedNeural) {
          break;
        }
      }

      if (usedNeural) {
        finishIfCurrent();
        return;
      }

      // Fallback do Web Speech API z naturalnym podziałem na zdania i kontrolą tokenu
      if (!this.synth) {
        finishIfCurrent();
        return;
      }

      if (!this.preferredVoice) {
        this.loadVoices();
      }

      const sentenceChunks = this.splitIntoNaturalChunks(cleanText, 240);
      let idx = 0;

      const speakNextSentence = () => {
        if (this.currentSpeakToken !== token || !this.synth) return;
        if (idx >= sentenceChunks.length) {
          finishIfCurrent();
          return;
        }

        const part = sentenceChunks[idx++];
        const utterance = new SpeechSynthesisUtterance(part);
        if (this.preferredVoice) {
          utterance.voice = this.preferredVoice;
        }
        utterance.lang = 'pl-PL';
        utterance.rate = 1.04;
        utterance.pitch = 1.02;

        utterance.onboundary = (event) => {
          if (this.currentSpeakToken !== token) return;
          if (event.name === 'word') {
            const spokenWord = part.substring(event.charIndex, event.charIndex + (event.charLength || 5));
            if (onBoundary) onBoundary(spokenWord);
            this.boundaryListeners.forEach(l => l(spokenWord));
          }
        };

        utterance.onend = () => {
          if (this.currentSpeakToken !== token) return;
          speakNextSentence();
        };

        utterance.onerror = () => {
          if (this.currentSpeakToken !== token) return;
          finishIfCurrent();
        };

        this.synth.speak(utterance);
      };

      speakNextSentence();
    })();
  }

  public stopSpeaking() {
    this.currentSpeakToken++;
    if (this.currentFetchAbort) {
      try { this.currentFetchAbort.abort(); } catch {}
      this.currentFetchAbort = null;
    }
    if (this.currentAudio) {
      try {
        this.currentAudio.onended = null;
        this.currentAudio.onerror = null;
        this.currentAudio.pause();
        this.currentAudio.currentTime = 0;
      } catch {}
      this.currentAudio = null;
    }
    if (this.currentAudioUrl) {
      try { URL.revokeObjectURL(this.currentAudioUrl); } catch {}
      this.currentAudioUrl = null;
    }
    if (this.synth) {
      try { this.synth.cancel(); } catch {}
    }
    this.notifySpeaking(false, null);
  }

  public isSpeechSynthesisSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  public isSpeechRecognitionSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const win = window as unknown as IWindow;
    return !!(win.SpeechRecognition || win.webkitSpeechRecognition);
  }

  private lastOnResultCallback: ((text: string) => void) | null = null;

  public startListening(
    onResult: (text: string) => void,
    onError: (err: string) => void,
    onEnd: () => void
  ) {
    if (!this.isSpeechRecognitionSupported()) {
      console.info('Web Speech API nie jest obsługiwane w tym środowisku — aktywacja nagrywania MediaRecorder/Whisper.');
      return;
    }

    if (this.isListening) {
      this.stopListening();
    }

    this.isListening = true;
    this.explicitlyStopped = false;
    this.accumulatedFinalTranscript = '';
    this.currentSessionTranscript = '';
    this.lastOnResultCallback = onResult;

    const setupListeners = () => {
      if (!this.recognition) {
        this.recognition = this.initRecognition();
      }
      if (!this.recognition) return;

      this.recognition.continuous = true;
      this.recognition.interimResults = true;
      this.recognition.lang = 'pl-PL';

      this.recognition.onresult = (event: any) => {
        let currentFinal = '';
        let currentInterim = '';

        for (let i = 0; i < event.results.length; ++i) {
          const item = event.results[i];
          const chunk = item[0]?.transcript?.trim() || '';
          if (!chunk) continue;
          if (item.isFinal) {
            currentFinal = currentFinal ? `${currentFinal} ${chunk}` : chunk;
          } else {
            currentInterim = currentInterim ? `${currentInterim} ${chunk}` : chunk;
          }
        }

        this.accumulatedFinalTranscript = currentFinal;
        this.currentSessionTranscript = currentInterim;

        const combined = [this.accumulatedFinalTranscript, this.currentSessionTranscript]
          .filter(Boolean)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();

        if (this.lastOnResultCallback) {
          this.lastOnResultCallback(combined);
        }
      };

      this.recognition.onerror = (event: any) => {
        const error = event.error;
        if (error === 'no-speech' || error === 'aborted') {
          return;
        }
        console.warn('Speech recognition warning:', error);
        if (error === 'not-allowed' || error === 'service-not-allowed' || error === 'audio-capture') {
          this.isListening = false;
          this.explicitlyStopped = true;
          onError(error);
        }
      };

      this.recognition.onend = () => {
        if (this.isListening && !this.explicitlyStopped) {
          setTimeout(() => {
            if (this.isListening && !this.explicitlyStopped) {
              try {
                this.recognition?.start();
              } catch {
                this.recognition = this.initRecognition();
                setupListeners();
                try {
                  this.recognition?.start();
                } catch (e) {
                  console.warn('Could not restart recognition:', e);
                }
              }
            }
          }, 80);
          return;
        }

        // Przy zakończeniu sesji bezwzględnie włącz każde tymczasowe słowo z ostatnich sekund do transkrypcji końcowej
        if (this.currentSessionTranscript) {
          this.accumulatedFinalTranscript = [this.accumulatedFinalTranscript, this.currentSessionTranscript]
            .filter(Boolean)
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          this.currentSessionTranscript = '';
        }

        if (this.lastOnResultCallback && this.accumulatedFinalTranscript) {
          try {
            this.lastOnResultCallback(this.accumulatedFinalTranscript);
          } catch {}
        }

        this.isListening = false;
        onEnd();
      };
    };

    setupListeners();

    try {
      this.recognition.start();
    } catch (e: any) {
      this.isListening = false;
      this.explicitlyStopped = true;
      onError(e.message || 'Nie udało się uruchomić mikrofonu');
    }
  }

  public async stopAndFlush(timeoutMs = 600): Promise<string> {
    this.explicitlyStopped = true;

    // Bezpiecznie zabezpiecz bieżące słowa z bufora sesji
    if (this.currentSessionTranscript) {
      this.accumulatedFinalTranscript = [this.accumulatedFinalTranscript, this.currentSessionTranscript]
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      this.currentSessionTranscript = '';
    }

    if (!this.recognition || !this.isListening) {
      this.isListening = false;
      return this.getAccumulatedTranscript();
    }

    return new Promise<string>((resolve) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          this.isListening = false;
          if (this.currentSessionTranscript) {
            this.accumulatedFinalTranscript = [this.accumulatedFinalTranscript, this.currentSessionTranscript]
              .filter(Boolean)
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();
            this.currentSessionTranscript = '';
          }
          if (this.lastOnResultCallback && this.accumulatedFinalTranscript) {
            try { this.lastOnResultCallback(this.accumulatedFinalTranscript); } catch {}
          }
          resolve(this.getAccumulatedTranscript());
        }
      };

      const timer = setTimeout(finish, timeoutMs);

      // Podepnij nasłuch na ostatnie zdarzenie onend przeglądarki
      const prevOnEnd = this.recognition.onend;
      this.recognition.onend = () => {
        clearTimeout(timer);
        finish();
        if (typeof prevOnEnd === 'function') {
          try { prevOnEnd(); } catch {}
        }
      };

      try {
        // Zatrzymujemy nasłuch mikrofonu, pozwalając przeglądarce opróżnić bufor ostatnich sekund mowy
        this.recognition.stop();
      } catch {
        finish();
      }
    });
  }

  public stopListening() {
    this.explicitlyStopped = true;
    this.isListening = false;

    // Bezwzględnie włącz każde tymczasowe słowo z ostatnich sekund do transkrypcji końcowej przed zatrzymaniem
    if (this.currentSessionTranscript) {
      this.accumulatedFinalTranscript = [this.accumulatedFinalTranscript, this.currentSessionTranscript]
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      this.currentSessionTranscript = '';
    }

    if (this.lastOnResultCallback && this.accumulatedFinalTranscript) {
      try {
        this.lastOnResultCallback(this.accumulatedFinalTranscript);
      } catch {}
    }

    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch (e) {
        console.warn(e);
      }
    }
  }

  public getAccumulatedTranscript(): string {
    return [this.accumulatedFinalTranscript, this.currentSessionTranscript]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
}

export const speechService = new SpeechService();
