import type { VoiceSettings, VoicePreset } from '../types/index.ts';
import { normalizePolishForSpeech, normalizeSpeechForTts, isLikelyPolish, splitIntoLinguisticPhrases } from '../utils/polishSpeechNormalizer.ts';
import { canPersistUserData } from './modeIsolation.ts';

export interface VoiceOption {
  id: string;
  name: string;
  lang: string;
  gender: 'male' | 'female' | 'auto';
  isLocal: boolean;
  provider: 'elevenlabs' | 'openai' | 'web_speech';
  description?: string;
}

export type SpeakingListener = (isSpeaking: boolean, visemePhase: number) => void;
export type ListeningListener = (isListening: boolean, transcript: string, error?: string) => void;
export type InterruptionListener = () => void;
export type VolumeListener = (volume: number) => void;
export interface AudioBandLevels {
  rms: number;
  low: number;
  mid: number;
  high: number;
}
export type AudioBandListener = (bands: AudioBandLevels) => void;
export type SpokenPhraseListener = (phrase: string) => void;

const SHORT_VALID_STANDALONE_UTTERANCES = new Set([
  'cześć',
  'czesc',
  'hej',
  'hejka',
  'siema',
  'witaj',
  'witam',
  'hello',
  'hi',
  'tak',
  'nie',
  'ok',
  'okej',
  'super',
  'dzięki',
  'dzieki',
  'dziękuję',
  'dziekuje',
]);

function normalizeEchoTokensText(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (c) => ({ ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z' }[c] || c))
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Detects whether a browser SpeechRecognition transcript is residual acoustic echo
 * of Maya's own speech or the initial interface greeting, without swallowing short
 * intentional user greetings (e.g. "Cześć", "Hej", "Tak").
 */
export function isTranscriptEchoOfMaya(incoming: string, candidates: string[]): boolean {
  const incomingNorm = normalizeEchoTokensText(incoming);
  if (!incomingNorm || incomingNorm.length < 3) return false;

  const incomingAllWords = incomingNorm.split(' ').filter(Boolean);
  if (incomingAllWords.length === 1 && SHORT_VALID_STANDALONE_UTTERANCES.has(incomingAllWords[0])) {
    return false;
  }

  const cleanCandidates = candidates.map((c) => normalizeEchoTokensText(c)).filter(Boolean);
  if (cleanCandidates.length === 0) return false;

  const incomingContentWords = incomingAllWords.filter((w) => w.length >= 3);

  for (const candNorm of cleanCandidates) {
    // Full multi-word phrase substring match (>= 10 chars & >= 2 words)
    if (
      incomingAllWords.length >= 2 &&
      incomingNorm.length >= 10 &&
      (candNorm.includes(incomingNorm) || incomingNorm.includes(candNorm.slice(0, Math.min(28, candNorm.length))))
    ) {
      return true;
    }

    // Check contiguous bigram match (>= 2 sequential words present in candidate)
    if (incomingAllWords.length >= 2) {
      for (let i = 0; i < incomingAllWords.length - 1; i++) {
        const bigram = `${incomingAllWords[i]} ${incomingAllWords[i + 1]}`;
        if (bigram.length >= 8 && candNorm.includes(bigram) && incomingAllWords.length <= 5) {
          return true;
        }
      }
    }

    if (incomingContentWords.length >= 2) {
      const candWordSet = new Set(candNorm.split(' ').filter((w) => w.length >= 3));
      let matches = 0;
      for (const w of incomingContentWords) {
        if (candWordSet.has(w)) matches++;
      }
      const ratio = matches / incomingContentWords.length;
      if (matches >= 2 && ratio >= 0.72) {
        return true;
      }
    }
  }
  return false;
}

export function computeAudioBandLevelsFromSpectrum(
  bins: ArrayLike<number> | null | undefined,
  volumeHint = 0
): AudioBandLevels {
  const hint = Math.max(0, Math.min(1, Number.isFinite(volumeHint) ? volumeHint : 0));
  const len = bins?.length || 0;
  if (len === 0) {
    if (hint < 0.025) {
      return { rms: 0, low: 0, mid: 0, high: 0 };
    }
    return {
      rms: hint,
      low: Math.min(1, hint * 0.72),
      mid: Math.min(1, hint * 0.85),
      high: Math.min(1, hint * 0.48),
    };
  }

  const lowEnd = Math.max(1, Math.floor(len * 0.14));
  const midEnd = Math.max(lowEnd + 1, Math.floor(len * 0.44));
  let lowSum = 0;
  let midSum = 0;
  let highSum = 0;

  for (let i = 0; i < len; i++) {
    const val = bins![i] || 0;
    if (i < lowEnd) lowSum += val;
    else if (i < midEnd) midSum += val;
    else highSum += val;
  }

  const low = Math.min(1, (lowSum / lowEnd / 145) * 1.35);
  const mid = Math.min(1, (midSum / (midEnd - lowEnd) / 115) * 1.45);
  const high = Math.min(1, (highSum / Math.max(1, len - midEnd) / 92) * 1.55);
  const spectrumRms = Math.min(1, low * 0.28 + mid * 0.52 + high * 0.2);
  const combinedRms = hint > 0 ? Math.max(spectrumRms, hint * 0.88) : spectrumRms;

  if (combinedRms < 0.025 && low < 0.03 && mid < 0.03 && high < 0.03) {
    return { rms: 0, low: 0, mid: 0, high: 0 };
  }

  return { rms: combinedRms, low, mid, high };
}

export type MicLifecycleState = 'idle' | 'requesting' | 'active' | 'stopping' | 'error';
export type MicPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface MicStartResult {
  success: boolean;
  error?: string;
  isPermissionDenied?: boolean;
}

export interface SpeechQueueItem {
  id: string;
  rawText: string;
  normalizedText: string;
  audioPromise?: Promise<Blob | null>;
  audioBlob?: Blob | null;
  onEnd?: () => void;
  overridePresetId?: string;
}

export interface SpeechProgressInfo {
  activePhrase: string;
  phraseIndex: number;
  totalPhrases: number;
  fullText: string;
  totalSpokenChars: number;
  progress: number;
}
export type SpeechProgressListener = (info: SpeechProgressInfo) => void;

export const OFFICIAL_VOICE_PRESETS: VoicePreset[] = [
  {
    id: 'female-01',
    name: 'Maya',
    gender: 'female',
    voice_id: 'iCzRDxXsrROcDYzWimM9',
    gemini_voice: 'Kore',
    gemini_style: 'cheerful, energetic, and friendly educational tutor',
    fallback_openai_voice: 'nova',
    provider: 'elevenlabs',
    model: 'eleven_turbo_v2_5',
    description: 'Pogodny, młodzieńczy, energiczny styl uczenia (Domyślny)',
    sampleText: 'Cześć! Jestem Maya, Twoja tutorka w Kerykio Learn. Z czym dzisiaj będziemy pracować?',
    voiceSettings: {
      stability: 0.5,
      similarity_boost: 0.75,
      style: 0.05,
      use_speaker_boost: true
    }
  },
  {
    id: 'female-02',
    name: 'Zofia',
    gender: 'female',
    voice_id: '21m00Tcm4TlvDq8ikWAM',
    gemini_voice: 'Aoede',
    gemini_style: 'warm, empathetic, and gentle educational narrator',
    fallback_openai_voice: 'shimmer',
    provider: 'elevenlabs',
    model: 'eleven_turbo_v2_5',
    description: 'Ciepły, empatyczny i wyrazisty głos lektorki',
    sampleText: 'Cześć! Nie martw się trudnym materiałem, razem przejdziemy przez wszystko ze spokojem.',
    voiceSettings: {
      stability: 0.5,
      similarity_boost: 0.75,
      style: 0.0,
      use_speaker_boost: true
    }
  },
  {
    id: 'female-03',
    name: 'Ewa',
    gender: 'female',
    voice_id: 'piTKgcLEGmPE4e6mEKli',
    gemini_voice: 'Leda',
    gemini_style: 'clear, articulate, academic, and structured educator',
    fallback_openai_voice: 'nova',
    provider: 'elevenlabs',
    model: 'eleven_turbo_v2_5',
    description: 'Krystalicznie czysty, wyrazisty, akademicki styl',
    sampleText: 'Dzień dobry. Zapraszam do analizy materiału. Zwróć uwagę na najważniejsze definicje.',
    voiceSettings: {
      stability: 0.65,
      similarity_boost: 0.8,
      style: 0.0,
      use_speaker_boost: true
    }
  },
  {
    id: 'female-04',
    name: 'Karolina',
    gender: 'female',
    voice_id: 'EXAVITQu4vr4xnSDxMaL',
    gemini_voice: 'Zephyr',
    gemini_style: 'patient, calm, methodical, and supportive mentor',
    fallback_openai_voice: 'alloy',
    provider: 'elevenlabs',
    model: 'eleven_turbo_v2_5',
    description: 'Opanowany, serdeczny, metodyczny ton cierpliwej mentorki',
    sampleText: 'Dzień dobry. Nie śpiesz się — powoli rozłożymy ten temat na proste części i wszystko stanie się jasne.',
    voiceSettings: {
      stability: 0.55,
      similarity_boost: 0.75,
      style: 0.05,
      use_speaker_boost: true
    }
  },
  {
    id: 'female-05',
    name: 'Aleksandra',
    gender: 'female',
    voice_id: 'AZnzlk1XvdvUeBnXmlld',
    gemini_voice: 'Aoede',
    gemini_style: 'confident, professional, insightful subject matter expert',
    fallback_openai_voice: 'nova',
    provider: 'elevenlabs',
    model: 'eleven_turbo_v2_5',
    description: 'Pewny, merytoryczny i profesjonalny ton eksperta',
    sampleText: 'Dzień dobry! Skupmy się na kluczowych mechanizmach i logicznych powiązaniach.',
    voiceSettings: {
      stability: 0.5,
      similarity_boost: 0.8,
      style: 0.0,
      use_speaker_boost: true
    }
  },
  {
    id: 'female-06',
    name: 'Natalia',
    gender: 'female',
    voice_id: 'ThT5KcBeYPX3keUQqHPh',
    gemini_voice: 'Kore',
    gemini_style: 'soft, soothing, peaceful, and patient tutor',
    fallback_openai_voice: 'shimmer',
    provider: 'elevenlabs',
    model: 'eleven_turbo_v2_5',
    description: 'Delikatny, wyciszający i kojący ton',
    sampleText: 'Witaj. Odetchnij głęboko, nauka w Twoim tempie przyniesie najlepsze rezultaty.',
    voiceSettings: {
      stability: 0.6,
      similarity_boost: 0.75,
      style: 0.0,
      use_speaker_boost: true
    }
  },
  {
    id: 'female-07',
    name: 'Julia',
    gender: 'female',
    voice_id: 'MF3mGyEYCl7XYWbV9V6O',
    gemini_voice: 'Leda',
    gemini_style: 'enthusiastic, joyful, motivating peer student tutor',
    fallback_openai_voice: 'nova',
    provider: 'elevenlabs',
    model: 'eleven_turbo_v2_5',
    description: 'Życzliwy, radosny i motywujący głos koleżanki z roku',
    sampleText: 'Hej! Świetnie, że tu jesteś. Pokażę Ci prosty sposób na zapamiętanie tego zagadnienia.',
    voiceSettings: {
      stability: 0.45,
      similarity_boost: 0.75,
      style: 0.1,
      use_speaker_boost: true
    }
  },
  {
    id: 'female-08',
    name: 'Weronika',
    gender: 'female',
    voice_id: 'LcfcDJNUP1GQjkzn1xUU',
    gemini_voice: 'Zephyr',
    gemini_style: 'direct, dynamic, modern, and practical instructor',
    fallback_openai_voice: 'alloy',
    provider: 'elevenlabs',
    model: 'eleven_turbo_v2_5',
    description: 'Nowoczesny, bezpośredni i dynamiczny styl',
    sampleText: 'Cześć! Przejdźmy od razu do konkretów i przetestujmy to na żywym przykładzie.',
    voiceSettings: {
      stability: 0.5,
      similarity_boost: 0.7,
      style: 0.1,
      use_speaker_boost: true
    }
  },
  {
    id: 'female-09',
    name: 'Alicja',
    gender: 'female',
    voice_id: 'Xb7hH8MSUJpSbSDYk0k2',
    gemini_voice: 'Aoede',
    gemini_style: 'elegant, melodic, inspiring storytelling educator',
    fallback_openai_voice: 'nova',
    provider: 'elevenlabs',
    model: 'eleven_turbo_v2_5',
    description: 'Elegancki, melodyjny i inspirujący ton narratorki',
    sampleText: 'Każde wielkie odkrycie zaczynało się od ciekawości. Zobaczmy, co kryje ten rozdział.',
    voiceSettings: {
      stability: 0.55,
      similarity_boost: 0.8,
      style: 0.05,
      use_speaker_boost: true
    }
  },
  {
    id: 'female-10',
    name: 'Klaudia',
    gender: 'female',
    voice_id: 'cgSgspJ2msm6clMCkdW9',
    gemini_voice: 'Leda',
    gemini_style: 'focused, analytical, structured problem-solving coach',
    fallback_openai_voice: 'shimmer',
    provider: 'elevenlabs',
    model: 'eleven_turbo_v2_5',
    description: 'Praktyczny, rzeczowy i skupiony na zadaniach styl',
    sampleText: 'Przeanalizujmy schemat rozwiązania. Zwróć uwagę na powtarzające się wzorce.',
    voiceSettings: {
      stability: 0.5,
      similarity_boost: 0.75,
      style: 0.0,
      use_speaker_boost: true
    }
  },
  {
    id: 'female-11',
    name: 'Monika',
    gender: 'female',
    voice_id: 'FGY2WhTYpPnrIDTdsKH5',
    gemini_voice: 'Kore',
    gemini_style: 'heartfelt, confidence-building, encouraging mentor',
    fallback_openai_voice: 'nova',
    provider: 'elevenlabs',
    model: 'eleven_turbo_v2_5',
    description: 'Ciepły, wspierający i budujący pewność siebie ton',
    sampleText: 'Pamiętaj, że każdy błąd to tylko wskazówka. Idzie Ci coraz lepiej, kontynuujmy!',
    voiceSettings: {
      stability: 0.6,
      similarity_boost: 0.8,
      style: 0.05,
      use_speaker_boost: true
    }
  }
];

class VoiceService {
  private synth: SpeechSynthesis | null = null;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private currentAudioElement: HTMLAudioElement | null = null;
  private currentAudioUrl: string | null = null;
  private recognition: any = null;
  private isSpeaking = false;
  private isListening = false;
  private isPaused = false;
  private lastSpokenText: string = '';
  private currentSettings: VoiceSettings = {
    provider: 'elevenlabs',
    voiceId: 'female-01',
    presetId: 'female-01',
    gender: 'female',
    language: 'pl-PL',
    speed: 1.0,
    pitch: 1.0,
    volume: 1.0,
    autoPlay: true
  };

  // Web Audio API do analizy amplitudy mowy w czasie rzeczywistym
  private audioCtx: AudioContext | null = null;
  private audioAnalyser: AnalyserNode | null = null;
  private audioSourceNode: MediaElementAudioSourceNode | null = null;
  private micStream: MediaStream | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micSourceNode: MediaStreamAudioSourceNode | null = null;
  private volumeRafId: number | null = null;
  private currentAudioVolume = 0;
  private currentMicVolume = 0;

  // Cykl życia mikrofonu (idle, requesting, active, stopping, error)
  private micLifecycleState: MicLifecycleState = 'idle';
  private micLifecycleListeners: Set<(state: MicLifecycleState, error?: string) => void> = new Set();
  private onQueueDrained: (() => void) | null = null;

  // Identyfikator generacji kolejki oraz kontroler przerwań dla eliminacji wyścigów audio po przerwaniu (VAD Interruption)
  private currentGenerationId = 0;
  private activeFetchControllers: Set<AbortController> = new Set();

  // Identyfikacja wypowiedzi (Utterance Identity) i ochrona przed duplikatami / echem
  private utteranceSeq = 0;
  private currentUtteranceId: string | null = null;
  private emittedUtteranceIds: Set<string> = new Set();
  private processedFinalIndices: Set<number> = new Set();
  private lastSpeechEndedAt = 0;
  private listeningStartedAt = 0;
  private lastInterimUpdatedAt = 0;
  private interfaceGreetingText = '';
  private recentSpokenTexts: Array<{ text: string; ts: number }> = [];

  // Kolejka zdań dla low-latency streaming speech z prefetchingiem
  private speechQueue: SpeechQueueItem[] = [];
  private isProcessingQueue = false;
  private streamSentenceBuffer = '';

  private isMicMuted = false;
  private lastVolumeAdjustTime = 0;
  private lastUiInteractionTime = 0;
  private isFirstChunkDispatched = false;

  private speakingListeners: Set<SpeakingListener> = new Set();
  private listeningListeners: Set<ListeningListener> = new Set();
  private interruptionListeners: Set<InterruptionListener> = new Set();
  private audioVolumeListeners: Set<VolumeListener> = new Set();
  private audioBandListeners: Set<AudioBandListener> = new Set();
  private currentAudioBands: AudioBandLevels = { rms: 0, low: 0, mid: 0, high: 0 };
  private micVolumeListeners: Set<VolumeListener> = new Set();
  private utteranceCompletedListeners: Set<(text: string, utteranceId?: string) => void> = new Set();
  private spokenPhraseListeners: Set<SpokenPhraseListener> = new Set();
  private speechProgressListeners: Set<SpeechProgressListener> = new Set();

  // Śledzenie postępu generacji i wymowy danej tury (dla 4-linijkowego telepromptera)
  private currentTurnFullText = '';
  private turnCharsSpokenBeforeCurrent = 0;
  private currentTurnPhraseIndex = 0;
  private currentTurnTotalPhrases = 0;

  private visemeTimer: any = null;
  private visemePhase = 0;

  // In-memory cache dla próbek głosu (fast sample playback bez ponownego pobierania)
  private sampleAudioCache: Map<string, Blob> = new Map();
  private sampleAudioElement: HTMLAudioElement | null = null;
  private sampleAbortController: AbortController | null = null;
  private activePreviewPresetId: string | null = null;
  private sampleListeners: Set<(presetId: string | null) => void> = new Set();

  // Akumulacja transkrypcji i detekcja ciszy (dokładnie 2 sekundy pauzy)
  private accumulatedSpeech = '';
  private currentInterimSpeech = '';
  private silenceTimer: any = null;
  private readonly SILENCE_TIMEOUT_MS = 2000; // dokładnie 2 sekundy naturalnej ciszy wg wymagań użytkownika

  constructor() {
    this.init();
  }

  public getStorageKey(): string {
    if (typeof window === 'undefined') return 'kerykio_guest_voice_v4';
    try {
      const savedAccount = localStorage.getItem('kerykio_learn_account_v3');
      if (savedAccount) {
        const parsed = JSON.parse(savedAccount);
        if (parsed && !parsed.isGuest && parsed.id) {
          return `kerykio_user_${parsed.id}_voice_v4`;
        }
      }
    } catch {}
    return 'kerykio_guest_voice_v4';
  }

  private init() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.synth = window.speechSynthesis;
    }

    if (typeof window !== 'undefined') {
      const key = this.getStorageKey();
      const saved = localStorage.getItem(key) || localStorage.getItem('kerykio_voice_settings_v4') || localStorage.getItem('kerykio_voice_settings_v3');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          this.currentSettings = { ...this.currentSettings, ...parsed };
          if (!this.currentSettings.presetId && this.currentSettings.voiceId) {
            const foundPreset = OFFICIAL_VOICE_PRESETS.find((p) => p.id === this.currentSettings.voiceId);
            if (foundPreset) {
              this.currentSettings.presetId = foundPreset.id;
            }
          }
        } catch {}
      }
    }

  }

  // --- CYKL ŻYCIA MIKROFONU (IDLE, REQUESTING, ACTIVE, STOPPING, ERROR) ---
  public getMicLifecycleState(): MicLifecycleState {
    return this.micLifecycleState;
  }

  private setMicLifecycleState(state: MicLifecycleState, error?: string) {
    this.micLifecycleState = state;
    this.micLifecycleListeners.forEach((fn) => {
      try { fn(state, error); } catch {}
    });
  }

  public subscribeMicLifecycle(listener: (state: MicLifecycleState, error?: string) => void): () => void {
    this.micLifecycleListeners.add(listener);
    listener(this.micLifecycleState);
    return () => this.micLifecycleListeners.delete(listener);
  }

  public async checkMicrophonePermission(): Promise<MicPermissionState> {
    if (typeof navigator === 'undefined' || !navigator.permissions || !navigator.permissions.query) {
      return 'unsupported';
    }
    try {
      const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      return status.state as MicPermissionState;
    } catch {
      return 'unsupported';
    }
  }

  private async ensureMediaStream(): Promise<{ stream: MediaStream | null; error?: string; isPermissionDenied?: boolean }> {
    // 1. Sprawdź, czy aktualny stream istnieje i ma działające ślady audio
    if (this.micStream) {
      const liveTracks = this.micStream.getAudioTracks().filter((t) => t.readyState === 'live' && t.enabled);
      if (liveTracks.length > 0) {
        return { stream: this.micStream };
      }
      this.cleanupMediaStream();
    }

    // 2. Sprawdź Permissions API jeśli dostępne
    if (typeof navigator !== 'undefined' && navigator.permissions && navigator.permissions.query) {
      try {
        const permStatus = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (permStatus.state === 'denied') {
          return {
            stream: null,
            error: 'Dostęp do mikrofonu został zablokowany w przeglądarce. Kliknij ikonę kłódki/ustawień przy pasku adresu i zezwól na mikrofon.',
            isPermissionDenied: true
          };
        }
      } catch {}
    }

    // 3. Utwórz nowy MediaStream za pomocą getUserMedia
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
      const isLocalhost = typeof window !== 'undefined' && (
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1' ||
        window.location.hostname === '::1'
      );
      const errorMsg = typeof window !== 'undefined' && !isHttps && !isLocalhost
        ? `Przeglądarka blokuje mikrofon na adresie IP bez szyfrowania HTTPS. Otwórz stronę przez: https://${window.location.host}/`
        : 'Twoja przeglądarka nie obsługuje nagrywania dźwięku (brak getUserMedia).';
      return {
        stream: null,
        error: errorMsg
      };
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      this.micStream = stream;
      return { stream };
    } catch (err: any) {
      const isPermissionDenied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      const errorMsg = isPermissionDenied
        ? 'Dostęp do mikrofonu został odrzucony. Kliknij ikonę kłódki przy pasku adresu przeglądarki i włącz mikrofon dla tej strony.'
        : `Nie udało się połączyć z mikrofonem: ${err?.message || err?.name || 'Błąd urządzenia'}`;
      return {
        stream: null,
        error: errorMsg,
        isPermissionDenied
      };
    }
  }

  private cleanupMediaStream() {
    if (this.micStream) {
      try {
        this.micStream.getTracks().forEach((track) => {
          try { track.stop(); } catch {}
        });
      } catch {}
      this.micStream = null;
    }
    if (this.micSourceNode) {
      try { this.micSourceNode.disconnect(); } catch {}
      this.micSourceNode = null;
    }
    if (this.micAnalyser) {
      try { this.micAnalyser.disconnect(); } catch {}
      this.micAnalyser = null;
    }
    this.currentMicVolume = 0;
    this.notifyMicVolume(0);
  }

  private attachMicStream(stream: MediaStream) {
    try {
      if (stream) {
        stream.getAudioTracks().forEach((track) => {
          track.enabled = !this.isMicMuted;
        });
      }
      const ctx = this.getAudioContext();
      if (ctx && stream) {
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        if (this.micSourceNode) {
          try { this.micSourceNode.disconnect(); } catch {}
        }
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        this.micSourceNode = source;
        this.micAnalyser = analyser;

        const micData = new Uint8Array(128);
        const pollMic = () => {
          if (!this.isListening || !this.micAnalyser || this.isMicMuted) {
            this.currentMicVolume = 0;
            this.notifyMicVolume(0);
            if (this.isListening && this.micAnalyser) {
              requestAnimationFrame(pollMic);
            }
            return;
          }
          this.micAnalyser.getByteFrequencyData(micData);
          let sum = 0;
          for (let i = 0; i < micData.length; i++) {
            sum += micData[i];
          }
          const avg = sum / micData.length;
          const norm = Math.min(1.0, (avg / 120) * 1.5);
          this.currentMicVolume = norm;
          this.notifyMicVolume(norm);
          requestAnimationFrame(pollMic);
        };
        requestAnimationFrame(pollMic);
      }
    } catch (e) {
      console.warn('Web Audio mic attach warning:', e);
    }
  }

  private createFreshRecognition(SpeechRecognitionClass: any) {
    if (this.recognition) {
      try {
        this.recognition.onstart = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {}
      this.recognition = null;
    }

    try {
      const rec = new SpeechRecognitionClass();
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 3;
      const rawLang = (this.currentSettings.language || 'pl-PL').trim();
      rec.lang = rawLang.toLowerCase() === 'pl' ? 'pl-PL' : rawLang;

      rec.onstart = () => {
        this.isListening = true;
        this.processedFinalIndices.clear();
        this.setMicLifecycleState('active');
        this.notifyListening(true, this.getFullTranscript());
      };

      rec.onresult = (event: any) => {
        // Gdy mikrofon jest wyciszony, całkowicie ignorujemy transkrypcję
        if (this.isMicMuted) {
          return;
        }

        let sessionFinal = '';
        let sessionInterim = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const resultItem = event.results[i];
          if (!resultItem || resultItem.length === 0) continue;

          // Zapobiegaj ponownemu przetwarzaniu tego samego indeksu finalnego w bieżącej sesji rozpoznawania
          if (resultItem.isFinal && this.processedFinalIndices.has(i)) {
            continue;
          }

          // Wybór najlepszej alternatywy (najwyższa pewność i pełniejsza fraza z polskimi znakami)
          let bestTranscript = resultItem[0]?.transcript || '';
          let bestScore = (resultItem[0]?.confidence ?? 0.85) + (/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(bestTranscript) ? 0.08 : 0);

          for (let altIdx = 1; altIdx < resultItem.length; altIdx++) {
            const alt = resultItem[altIdx];
            if (!alt || !alt.transcript) continue;
            const altText = alt.transcript.trim();
            if (!altText) continue;
            const hasPolishChars = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(altText);
            const score = (alt.confidence ?? 0.75) + (hasPolishChars ? 0.1 : 0);
            if (score > bestScore && altText.length >= bestTranscript.trim().length * 0.85) {
              bestTranscript = alt.transcript;
              bestScore = score;
            }
          }

          if (resultItem.isFinal) {
            this.processedFinalIndices.add(i);
            sessionFinal += ' ' + bestTranscript;
          } else {
            sessionInterim += ' ' + bestTranscript;
          }
        }

        // Wyciszenie mikrofonu ucznia bezwzględnie blokuje przechwytywanie i przerywanie mowy
        if (this.isMicMuted) {
          return;
        }

        const incomingInterjection = (sessionFinal.trim() || sessionInterim.trim());
        if (!incomingInterjection) {
          return;
        }

        // Ochrona przed pogłosem tuż po zakończeniu mowy Mayi lub powitania interfejsu po starcie mikrofonu
        const nowTs = Date.now();
        const inPostSpeechEchoWindow = !this.isSpeaking && (nowTs - this.lastSpeechEndedAt < 2200);
        const inMicStartGreetingEchoWindow =
          nowTs - this.listeningStartedAt < 2400 && Boolean(this.interfaceGreetingText);
        if ((inPostSpeechEchoWindow || inMicStartGreetingEchoWindow) && this.isLikelyEchoOfMaya(incomingInterjection)) {
          return;
        }

        // NATURALNE PRZERYWANIE GŁOSEM (VOICE BARGE-IN):
        // Gdy Maya mówi lub przetwarza kolejkę zdań, a użytkownik wtrąci się rzeczywistą mową (min. 4 litery),
        // Maya natychmiast zatrzymuje swoje mówienie i zaczyna słuchać wtrącenia!
        // Wykluczamy momenty regulacji głośności, suwaków oraz interakcji z UI (klikanie przycisków, ustawień, wyciszania).
        const recentlyInteracting = this.isRecentlyAdjustingVolume(5000) || this.isRecentlyInteractingUi(5000);
        if (this.isSpeaking || this.isProcessingQueue || this.speechQueue.length > 0) {
          if (recentlyInteracting) {
            return;
          }

          // Wzmocniona filtracja echa akustycznego (głos Mayi z głośników nie może przerywać jej samej)
          if (this.isLikelyEchoOfMaya(incomingInterjection)) {
            return;
          }

          if (incomingInterjection.trim().length >= 4) {
            this.interrupt();
            this.ensureCurrentUtteranceId();
            this.accumulatedSpeech = sessionFinal.trim() ? sessionFinal.trim() : '';
            this.currentInterimSpeech = sessionFinal.trim() ? sessionInterim.trim() : incomingInterjection.trim();
            this.notifyListening(true, this.getFullTranscript());
            this.restartSilenceTimer();
            return;
          }
          return;
        }

        if (recentlyInteracting && incomingInterjection.trim().length < 6) {
          return;
        }

        this.ensureCurrentUtteranceId();

        if (sessionInterim.trim() && sessionInterim.trim() !== this.currentInterimSpeech) {
          this.lastInterimUpdatedAt = nowTs;
        }

        if (sessionFinal.trim()) {
          this.accumulatedSpeech = this.mergeTranscriptSegment(this.accumulatedSpeech, sessionFinal.trim());
          this.currentInterimSpeech = sessionInterim.trim();
        } else {
          this.currentInterimSpeech = sessionInterim.trim();
        }

        const fullText = this.getFullTranscript();
        this.notifyListening(true, fullText);

        if (fullText) {
          this.restartSilenceTimer();
        }
      };

      rec.onerror = (event: any) => {
        if (event.error === 'no-speech' || event.error === 'aborted') {
          return;
        }
        if (event.error === 'not-allowed') {
          this.setMicLifecycleState('error', 'Odmowa uprawnień mikrofonu.');
          this.notifyListening(false, '', 'Brak uprawnień do mikrofonu.');
          return;
        }
        console.warn('SpeechRecognition warning:', event.error);
      };

      rec.onend = () => {
        // Nie promujemy ślepo niepotwierdzonego interimSpeech do accumulatedSpeech przed restartem,
        // aby uniknąć duplikacji po ponownym wyemitowaniu final przez Web Speech.
        this.currentInterimSpeech = '';
        this.processedFinalIndices.clear();

        // Rygorystyczny guard: wznawiamy TYLKO wtedy, gdy użytkownik świadomie nie wyłączył mikrofonu
        if (this.isListening && this.micLifecycleState === 'active') {
          // Jeśli w buforze została już sfinalizowana wypowiedź przed restartem Web Speech, nie pozwól jej zaginąć
          if (this.accumulatedSpeech.trim() && !this.silenceTimer) {
            this.restartSilenceTimer();
          }
          try {
            rec.start();
          } catch {
            setTimeout(() => {
              if (this.isListening && this.micLifecycleState === 'active') {
                try { rec.start(); } catch {}
              }
            }, 220);
          }
        } else {
          this.isListening = false;
          this.setMicLifecycleState('idle');
          this.notifyListening(false, '');
        }
      };

      this.recognition = rec;
      return rec;
    } catch (e) {
      console.warn('SpeechRecognition creation failed:', e);
      return null;
    }
  }

  private ensureCurrentUtteranceId(): string {
    if (!this.currentUtteranceId) {
      this.currentUtteranceId = `utt_${Date.now()}_${++this.utteranceSeq}`;
    }
    return this.currentUtteranceId;
  }

  private isLikelyEchoOfMaya(incoming: string): boolean {
    const now = Date.now();
    const candidates = [
      this.interfaceGreetingText,
      this.currentTurnFullText,
      this.lastSpokenText,
      ...this.recentSpokenTexts.filter((r) => now - r.ts < 12000).map((r) => r.text)
    ].filter(Boolean);

    return isTranscriptEchoOfMaya(incoming, candidates);
  }

  private mergeTranscriptSegment(base: string, addition: string): string {
    const cleanBase = base.replace(/\s+/g, ' ').trim();
    const cleanAdd = addition.replace(/\s+/g, ' ').trim();
    if (!cleanBase) return cleanAdd;
    if (!cleanAdd) return cleanBase;
    if (cleanBase.toLowerCase().endsWith(cleanAdd.toLowerCase())) {
      return cleanBase;
    }

    const baseWords = cleanBase.split(' ');
    const addWords = cleanAdd.split(' ');
    const maxOverlap = Math.min(baseWords.length, addWords.length, 6);
    for (let overlap = maxOverlap; overlap >= 1; overlap--) {
      const tail = baseWords.slice(-overlap).join(' ').toLowerCase();
      const head = addWords.slice(0, overlap).join(' ').toLowerCase();
      if (tail === head) {
        return [...baseWords, ...addWords.slice(overlap)].join(' ').trim();
      }
    }
    return `${cleanBase} ${cleanAdd}`.trim();
  }

  public getFullTranscript(): string {
    const parts = [this.accumulatedSpeech, this.currentInterimSpeech].filter(Boolean);
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  public clearTranscriptionBuffer() {
    this.clearSilenceTimer();
    this.accumulatedSpeech = '';
    this.currentInterimSpeech = '';
    this.lastInterimUpdatedAt = 0;
    this.currentUtteranceId = null;
    this.processedFinalIndices.clear();
  }

  private computeTurnEndDelayMs(transcript: string, hasInterim: boolean): number {
    const clean = transcript.trim();
    const lower = clean.toLowerCase();

    // Gdy silnik nadal aktywnie rozpoznaje słowa (interim), dajemy dłuższe okno na dokończenie myśli
    if (hasInterim) {
      return 2600;
    }

    // Wykrycie niedokończonej myśli lub pauzy na zastanowienie (spójniki, zaimki, wielokropek, "hmm")
    if (
      /(\.\.\.|…|,)\s*$/.test(clean) ||
      /\b(i|a|ale|bo|ponieważ|żeby|aby|że|czy|jak|albo|lub|więc|kiedy|gdy|hmm|hm|no|znaczy|wiesz|czyli|np|na przykład|wyjaśnić|powiedzieć|and|but|because|so|or|explain)\s*$/i.test(lower)
    ) {
      return 3000;
    }

    // Krótkie, kompletne powitania -> szybka, naturalna reakcja
    if (
      /^(cześć|czesc|hej|hejka|siema|witaj|dzień dobry|dzien dobry|dobry wieczór|witam|hello|hi)(\s*,?\s*(maja|mayo|jak się masz))?[.!?]*$/i.test(lower) ||
      /^(jak się masz|co słychać)[.!?]*$/i.test(lower)
    ) {
      return 950;
    }

    // Kompletne pytanie zakończone znakiem zapytania lub pełne zdanie pytające
    if (/[?]$/.test(clean) && clean.split(/\s+/).length >= 3) {
      return 1350;
    }

    return 1650;
  }

  private isFillerOnlyNoise(transcript: string): boolean {
    const clean = transcript.trim().toLowerCase().replace(/[.!?,…]+/g, '').trim();
    if (clean.length < 2) return true;
    return /^(hm+|uh+|um+|eh+|ee+|yy+|aa+|oo+|no+|aha|yhm)$/.test(clean);
  }

  private evaluateAndFlushUtterance() {
    const fullUtterance = this.getFullTranscript();
    if (!fullUtterance) return;

    if (this.isFillerOnlyNoise(fullUtterance)) {
      this.clearTranscriptionBuffer();
      return;
    }

    // Jeśli audio Mayi kończy się w tej chwili, poczekaj krótko zamiast gubić kolejną wypowiedź ucznia
    if (this.isSpeaking || this.isProcessingQueue || this.speechQueue.length > 0) {
      this.clearSilenceTimer();
      this.silenceTimer = setTimeout(() => {
        this.evaluateAndFlushUtterance();
      }, 250);
      return;
    }

    // Jeśli fragment interim przestał napływać przez >= 950 ms, uznajemy go za ustabilizowany zamiast zawieszać turę
    const hasFreshInterim =
      this.currentInterimSpeech.trim().length > 0 &&
      this.lastInterimUpdatedAt > 0 &&
      Date.now() - this.lastInterimUpdatedAt < 950;
    if (hasFreshInterim) {
      this.clearSilenceTimer();
      this.silenceTimer = setTimeout(() => {
        this.evaluateAndFlushUtterance();
      }, 450);
      return;
    }

    const utteranceId = this.ensureCurrentUtteranceId();
    this.clearSilenceTimer();
    this.accumulatedSpeech = '';
    this.currentInterimSpeech = '';
    this.lastInterimUpdatedAt = 0;
    this.currentUtteranceId = null;
    this.notifyUtteranceCompleted(fullUtterance, utteranceId);
  }

  private restartSilenceTimer() {
    this.clearSilenceTimer();
    const snapshot = this.getFullTranscript();
    if (!snapshot) return;

    const hasActiveInterim =
      this.currentInterimSpeech.trim().length > 0 &&
      this.lastInterimUpdatedAt > 0 &&
      Date.now() - this.lastInterimUpdatedAt < 950;
    const delayMs = this.computeTurnEndDelayMs(snapshot, hasActiveInterim);

    this.silenceTimer = setTimeout(() => {
      this.evaluateAndFlushUtterance();
    }, delayMs);
  }

  private clearSilenceTimer() {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  private notifyUtteranceCompleted(text: string, utteranceId?: string) {
    const id = utteranceId || `utt_${Date.now()}_${++this.utteranceSeq}`;
    if (this.emittedUtteranceIds.has(id)) {
      return;
    }
    this.emittedUtteranceIds.add(id);
    if (this.emittedUtteranceIds.size > 100) {
      const oldest = this.emittedUtteranceIds.values().next().value;
      if (oldest) this.emittedUtteranceIds.delete(oldest);
    }
    this.utteranceCompletedListeners.forEach((fn) => fn(text, id));
  }

  public subscribeUtteranceCompleted(listener: (text: string, utteranceId?: string) => void): () => void {
    this.utteranceCompletedListeners.add(listener);
    return () => this.utteranceCompletedListeners.delete(listener);
  }

  public getSettings(): VoiceSettings {
    return { ...this.currentSettings };
  }

  public getPresets(): VoicePreset[] {
    return OFFICIAL_VOICE_PRESETS;
  }

  public getActivePreset(): VoicePreset {
    const id = this.currentSettings.presetId || this.currentSettings.voiceId;
    return OFFICIAL_VOICE_PRESETS.find((p) => p.id === id) || OFFICIAL_VOICE_PRESETS[0];
  }

  public updateSettings(newSettings: Partial<VoiceSettings>) {
    this.currentSettings = { ...this.currentSettings, ...newSettings };
    if (newSettings.presetId) {
      this.currentSettings.voiceId = newSettings.presetId;
    }
    if (typeof window !== 'undefined' && canPersistUserData()) {
      const key = this.getStorageKey();
      localStorage.setItem(key, JSON.stringify(this.currentSettings));
      localStorage.setItem('kerykio_voice_settings_v4', JSON.stringify(this.currentSettings));
    }
  }

  public markVolumeAdjusting(): void {
    this.lastVolumeAdjustTime = Date.now();
  }

  public isRecentlyAdjustingVolume(windowMs: number = 5000): boolean {
    return Date.now() - this.lastVolumeAdjustTime < windowMs;
  }

  public getLastVolumeAdjustTime(): number {
    return this.lastVolumeAdjustTime;
  }

  public markUiInteraction(): void {
    this.lastUiInteractionTime = Date.now();
  }

  public isRecentlyInteractingUi(windowMs: number = 5000): boolean {
    return Date.now() - this.lastUiInteractionTime < windowMs;
  }

  public setSpeed(speed: number): void {
    const clamped = Math.max(0.75, Math.min(1.5, speed));
    this.currentSettings.speed = clamped;
    this.currentSettings.rate = clamped;
    if (this.currentAudioElement) {
      try {
        this.currentAudioElement.playbackRate = clamped;
      } catch {}
    }
    if (typeof window !== 'undefined' && canPersistUserData()) {
      const key = this.getStorageKey();
      try {
        localStorage.setItem(key, JSON.stringify(this.currentSettings));
      } catch {}
    }
  }

  public setVolume(volume: number): void {
    this.lastVolumeAdjustTime = Date.now();
    const clamped = Math.max(0, Math.min(1, volume));
    this.currentSettings.volume = clamped;
    if (this.currentAudioElement) {
      this.currentAudioElement.volume = clamped;
    }
    if (typeof window !== 'undefined' && canPersistUserData()) {
      const key = this.getStorageKey();
      try {
        localStorage.setItem(key, JSON.stringify(this.currentSettings));
      } catch {}
    }
  }

  public getIsMicMuted(): boolean {
    return this.isMicMuted;
  }

  public setMicMuted(muted: boolean): boolean {
    this.isMicMuted = muted;
    if (this.micStream) {
      try {
        this.micStream.getAudioTracks().forEach((track) => {
          track.enabled = !muted;
        });
      } catch {}
    }
    if (muted) {
      this.currentMicVolume = 0;
      this.notifyMicVolume(0);
      this.clearSilenceTimer();
    }
    return this.isMicMuted;
  }

  public getIsListening(): boolean {
    return this.isListening;
  }

  public registerInterfaceGreeting(greetingText: string): void {
    const clean = (greetingText || '').trim();
    this.interfaceGreetingText = clean;
    if (clean) {
      this.recentSpokenTexts.push({ text: clean, ts: Date.now() });
      if (this.recentSpokenTexts.length > 8) {
        this.recentSpokenTexts.shift();
      }
    }
  }

  public setTurnFullText(fullText: string): void {
    if (!this.currentTurnFullText && fullText) {
      this.isFirstChunkDispatched = false;
    }
    this.currentTurnFullText = fullText;
    if (fullText) {
      this.recentSpokenTexts.push({ text: fullText, ts: Date.now() });
      if (this.recentSpokenTexts.length > 8) {
        this.recentSpokenTexts.shift();
      }
    }
  }

  public resetTurnText(): void {
    this.currentTurnFullText = '';
    this.turnCharsSpokenBeforeCurrent = 0;
    this.currentTurnPhraseIndex = 0;
    this.currentTurnTotalPhrases = 0;
    this.streamSentenceBuffer = '';
    this.isFirstChunkDispatched = false;
    this.notifySpokenPhrase('');
    this.notifySpeechProgress({
      activePhrase: '',
      phraseIndex: 0,
      totalPhrases: 0,
      fullText: '',
      totalSpokenChars: 0,
      progress: 0
    });
  }

  public getTurnFullText(): string {
    return this.currentTurnFullText;
  }

  public subscribeSpeechProgress(listener: SpeechProgressListener): () => void {
    this.speechProgressListeners.add(listener);
    return () => this.speechProgressListeners.delete(listener);
  }

  public notifySpeechProgress(info: SpeechProgressInfo): void {
    this.speechProgressListeners.forEach((fn) => {
      try { fn(info); } catch {}
    });
  }

  public async getAvailableVoices(): Promise<VoiceOption[]> {
    const list: VoiceOption[] = OFFICIAL_VOICE_PRESETS.map((p) => ({
      id: p.id,
      name: p.name,
      lang: 'pl-PL',
      gender: p.gender,
      isLocal: false,
      provider: 'elevenlabs',
      description: p.description
    }));

    if (this.synth) {
      let sysVoices = this.synth.getVoices();
      if (sysVoices.length === 0) {
        await new Promise<void>((resolve) => {
          if (!this.synth) return resolve();
          this.synth.onvoiceschanged = () => resolve();
          setTimeout(resolve, 200);
        });
        sysVoices = this.synth.getVoices();
      }

      const sysOptions: VoiceOption[] = sysVoices.map((v) => ({
        id: v.name,
        name: `${v.name} (Przeglądarka - ${v.lang})`,
        lang: v.lang,
        gender: 'auto',
        isLocal: v.localService ?? true,
        provider: 'web_speech'
      }));

      list.push(...sysOptions.filter((v) => v.lang.toLowerCase().includes('pl')));
    }

    return list;
  }

  /**
   * Zwraca bezpieczny AudioContext
   */
  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtxClass) {
        this.audioCtx = new AudioCtxClass();
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  /**
   * Pobiera audio z backendu TTS (ElevenLabs / OpenAI) z normalizacją polszczyzny
   */
  public async fetchAudioBlob(text: string, overridePresetId?: string, signal?: AbortSignal): Promise<Blob | null> {
    if (typeof window === 'undefined' || typeof (window as any).Audio === 'undefined') return null;
    const clean = normalizeSpeechForTts(text);
    if (!clean) return null;
    const targetPresetId = overridePresetId || this.currentSettings.presetId || this.currentSettings.voiceId || 'female-01';
    const isPol = isLikelyPolish(clean);
    const cacheKey = `${targetPresetId}:${isPol ? 'pl' : 'multi'}:${clean}`;

    // Sprawdź cache pamięci
    if (this.sampleAudioCache.has(cacheKey)) {
      return this.sampleAudioCache.get(cacheKey)!;
    }

    try {
      const response = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: clean,
          presetId: targetPresetId,
          voiceId: targetPresetId,
          speed: this.currentSettings.speed || 1.0,
          stability: this.currentSettings.stability ?? 0.48,
          language: isPol ? 'pl-PL' : 'auto',
          engine: this.currentSettings.provider || 'kerykio'
        }),
        signal
      });

      if (response.ok && response.headers.get('Content-Type')?.includes('audio')) {
        const blob = await response.blob();
        this.sampleAudioCache.set(cacheKey, blob);
        return blob;
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.warn('Backend TTS request error:', err);
      }
    }
    return null;
  }

  /**
   * Prefetchuje audio w tle do pamięci podręcznej (Blob), eliminując 10-sekundowe przerwy
   */
  private prefetchItem(item: SpeechQueueItem) {
    if (item.audioPromise || item.audioBlob) return;
    const controller = new AbortController();
    this.activeFetchControllers.add(controller);
    item.audioPromise = this.fetchAudioBlob(item.normalizedText, item.overridePresetId, controller.signal)
      .then((blob) => {
        item.audioBlob = blob;
        return blob;
      })
      .catch(() => null)
      .finally(() => {
        this.activeFetchControllers.delete(controller);
      });
  }

  /**
   * Główna funkcja syntezy mowy z wsparciem dla płynnego odtwarzania bez sztucznych pauz
   */
  public async speak(text: string, onEndCallback?: () => void, overridePresetId?: string): Promise<void> {
    this.clearQueue();
    this.stopAudioOnly();

    const normalized = normalizeSpeechForTts(text);
    if (!normalized) {
      if (onEndCallback) onEndCallback();
      return;
    }

    this.currentTurnFullText = text;
    this.turnCharsSpokenBeforeCurrent = 0;
    this.currentTurnPhraseIndex = 0;

    // Krótkie zdania wypowiadamy jako spójną całość bez dzielenia
    if (text.length < 130) {
      this.enqueueSentence(text, onEndCallback, overridePresetId);
      return;
    }

    // Dłuższe teksty dzielimy na naturalne klauzule językowe i prefetchujemy w kolejce
    const phrases = splitIntoLinguisticPhrases(text);
    if (phrases.length === 0) {
      if (onEndCallback) onEndCallback();
      return;
    }

    phrases.forEach((phrase, idx) => {
      const isLast = idx === phrases.length - 1;
      this.enqueueSentence(
        phrase,
        isLast ? onEndCallback : undefined,
        overridePresetId
      );
    });
  }

  /**
   * Odtwarzanie strumienia/blobu audio z podpięciem do Web Audio AnalyserNode (amplituda do lip-sync)
   */
  private async playAudioBlob(blob: Blob, onEndCallback?: () => void): Promise<void> {
    const audioUrl = URL.createObjectURL(blob);
    const playbackGenId = this.currentGenerationId;
    this.currentAudioUrl = audioUrl;
    const audio = new Audio(audioUrl);
    audio.playbackRate = this.currentSettings.speed || 1.0;
    audio.volume = Math.max(0, Math.min(1, this.currentSettings.volume ?? 1.0));
    this.currentAudioElement = audio;

    // Podłączenie do AudioContext i Analysera dla real-time lip sync
    try {
      const ctx = this.getAudioContext();
      if (ctx) {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.4;
        const source = ctx.createMediaElementSource(audio);
        source.connect(analyser);
        analyser.connect(ctx.destination);
        this.audioAnalyser = analyser;
        this.audioSourceNode = source;
      }
    } catch (audioCtxErr) {
      // Ignoruj błąd CORS lub już podłączonego węzła
    }

    audio.onplay = () => {
      if (playbackGenId !== this.currentGenerationId || this.currentAudioElement !== audio) return;
      this.isSpeaking = true;
      this.isPaused = false;
      this.startAudioVolumeMonitoring();
      this.startVisemeLoop();
      this.notifySpeaking(true, 1);
    };

    audio.ontimeupdate = () => {
      if (playbackGenId !== this.currentGenerationId || this.currentAudioElement !== audio) return;
      if (!audio.duration || isNaN(audio.duration)) return;
      const progress = Math.min(1.0, audio.currentTime / audio.duration);
      const currentChars = Math.round(this.lastSpokenText.length * progress);
      const totalChars = this.turnCharsSpokenBeforeCurrent + currentChars;
      this.notifySpeechProgress({
        activePhrase: this.lastSpokenText,
        phraseIndex: this.currentTurnPhraseIndex,
        totalPhrases: Math.max(1, this.currentTurnTotalPhrases),
        fullText: this.currentTurnFullText || this.lastSpokenText,
        totalSpokenChars: totalChars,
        progress
      });
    };

    audio.onended = () => {
      if (playbackGenId !== this.currentGenerationId || this.currentAudioElement !== audio) return;
      this.turnCharsSpokenBeforeCurrent += this.lastSpokenText.length + 1;
      const willContinue = this.speechQueue.length > 0;
      this.cleanUpAudioPlayback(willContinue);
      if (onEndCallback) onEndCallback();
      this.processNextInQueue();
    };

    audio.onerror = () => {
      if (playbackGenId !== this.currentGenerationId || this.currentAudioElement !== audio) return;
      this.cleanUpAudioPlayback(false);
      this.speakWithWebSpeech(this.lastSpokenText, onEndCallback);
    };

    try {
      await audio.play();
    } catch (playErr) {
      if (playbackGenId !== this.currentGenerationId || this.currentAudioElement !== audio) return;
      console.warn('Audio play autoplay restriction:', playErr);
      this.speakWithWebSpeech(this.lastSpokenText, onEndCallback);
    }
  }

  private cleanUpAudioPlayback(isContinuingNext: boolean = false) {
    if (!isContinuingNext) {
      this.isSpeaking = false;
      this.isPaused = false;
      this.lastSpeechEndedAt = Date.now();
      this.stopAudioVolumeMonitoring();
      this.stopVisemeLoop();
      this.currentAudioVolume = 0;
      this.notifyAudioVolume(0);
      this.notifySpeaking(false, 0);
    }

    // Oczyszczamy bufor interima zebrany podczas odtwarzania
    this.currentInterimSpeech = '';

    if (this.currentAudioUrl) {
      URL.revokeObjectURL(this.currentAudioUrl);
      this.currentAudioUrl = null;
    }
    this.currentAudioElement = null;

    if (this.speechQueue.length === 0 && !this.isProcessingQueue && this.onQueueDrained) {
      const callback = this.onQueueDrained;
      this.onQueueDrained = null;
      try { callback(); } catch {}
    }
  }

  /**
   * Monitorowanie amplitudy dźwięku (RMS) z 60 FPS requestAnimationFrame
   */
  private startAudioVolumeMonitoring() {
    this.stopAudioVolumeMonitoring();
    const dataArray = new Uint8Array(128);

    const checkVolume = () => {
      if (!this.isSpeaking || !this.audioAnalyser) {
        this.currentAudioVolume = 0;
        this.notifyAudioVolume(0);
        this.notifyAudioBands({ rms: 0, low: 0, mid: 0, high: 0 });
        return;
      }

      this.audioAnalyser.getByteFrequencyData(dataArray);
      const bands = computeAudioBandLevelsFromSpectrum(dataArray);
      this.currentAudioVolume = bands.rms;
      this.notifyAudioVolume(bands.rms);
      this.notifyAudioBands(bands);

      this.volumeRafId = requestAnimationFrame(checkVolume);
    };

    this.volumeRafId = requestAnimationFrame(checkVolume);
  }

  private stopAudioVolumeMonitoring() {
    if (this.volumeRafId !== null) {
      cancelAnimationFrame(this.volumeRafId);
      this.volumeRafId = null;
    }
  }



  /**
   * Fallback Web Speech API
   */
  private speakWithWebSpeech(clean: string, onEndCallback?: () => void) {
    if (!this.synth) {
      if (onEndCallback) onEndCallback();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(clean);
    this.currentUtterance = utterance;

    const voices = this.synth.getVoices();
    const isPol = isLikelyPolish(clean);
    let chosenVoice: SpeechSynthesisVoice | null = null;

    if (isPol) {
      const plVoices = voices.filter((v) => v.lang.toLowerCase().includes('pl'));
      // Priorytet dla naturalnych głosów neuronowych/online (Zofia Online, Google) przed lokalnym SAPI5 (Paulina)
      const naturalOnline = plVoices.find((v) => /natural|online|google/i.test(v.name));
      const namedVoice = plVoices.find((v) =>
        /zofia|maja|agnieszka|paulina|ewa|karolina|female/i.test(v.name)
      );
      chosenVoice = naturalOnline || namedVoice || plVoices[0] || null;
    } else {
      // Wykryj czy tekst jest w języku hiszpańskim, czy angielskim / innym
      const isSpanish = /\b(el|la|los|las|un|una|es|por|para|con|gracias|hola|buenos)\b/i.test(clean);
      const targetLangPrefix = isSpanish ? 'es' : 'en';
      const targetVoices = voices.filter((v) => v.lang.toLowerCase().startsWith(targetLangPrefix));
      chosenVoice = targetVoices.find((v) =>
        /female|samantha|victoria|zira|natural|google|online/i.test(v.name)
      ) || targetVoices[0] || null;
    }

    if (!chosenVoice) {
      chosenVoice = voices[0] || null;
    }

    if (chosenVoice) {
      utterance.voice = chosenVoice;
      utterance.lang = chosenVoice.lang;
    } else {
      utterance.lang = isPol ? 'pl-PL' : 'en-US';
    }
    utterance.rate = this.currentSettings.speed || 1.0;
    // Lekko podwyższona kobieca intonacja (1.08) dla ciepłego, naturalnego głosu
    utterance.pitch = Math.max(1.05, Math.min(1.25, (this.currentSettings.pitch || 1.0) * 1.06));
    utterance.volume = this.currentSettings.volume !== undefined ? this.currentSettings.volume : 1.0;

    utterance.onstart = () => {
      this.isSpeaking = true;
      this.isPaused = false;
      this.startVisemeLoop();
      this.notifySpeaking(true, 1);
      // Symulacja amplitudy dla ust przy Web Speech
      this.simulateAmplitudePulse();
    };

    utterance.onboundary = () => {
      this.visemePhase = (this.visemePhase + 1) % 4;
      this.notifySpeaking(true, this.visemePhase);
    };

    utterance.onend = () => {
      this.cleanUpAudioPlayback();
      if (onEndCallback) onEndCallback();
      this.processNextInQueue();
    };

    utterance.onerror = () => {
      this.cleanUpAudioPlayback();
      if (onEndCallback) onEndCallback();
      this.processNextInQueue();
    };

    this.synth.cancel();
    this.synth.speak(utterance);
  }

  private simulateAmplitudePulse() {
    if (!this.isSpeaking) return;
    const interval = setInterval(() => {
      if (!this.isSpeaking) {
        clearInterval(interval);
        this.notifyAudioVolume(0);
        return;
      }
      const randomAmp = 0.3 + Math.random() * 0.6;
      this.notifyAudioVolume(randomAmp);
    }, 120);
  }

  // --- STREAMING SENTENCE QUEUE (PIPELINED LOW-LATENCY SPEECH Z PREFETCHINGIEM) ---

  /**
   * Zasilanie bufora tekstu fragmentami ze strumienia AI.
   * Dzieli tekst na naturalne językowe frazy i natychmiast wrzuca do kolejki mowy z prefetchowaniem
   */
  public feedStreamChunk(chunk: string) {
    this.streamSentenceBuffer += chunk;

    // 1. Wczesny burst pierwszego pełnego zdania lub dłuższej klauzuli (>= 28 znaków),
    // aby uniknąć nienaturalnego dzielenia krótkich powitań na pojedyncze słowa przy przecinku
    if (!this.isFirstChunkDispatched) {
      const sentenceEndMatch = /([.!?\n]+)\s+/g.exec(this.streamSentenceBuffer);
      const clauseEndMatch = /([,;—–]+)\s+/g.exec(this.streamSentenceBuffer);

      if (sentenceEndMatch && (sentenceEndMatch.index + sentenceEndMatch[1].length) >= 4) {
        const endIndex = sentenceEndMatch.index + sentenceEndMatch[1].length;
        const firstSentence = this.streamSentenceBuffer.slice(0, endIndex).trim();
        if (firstSentence.length >= 3) {
          this.isFirstChunkDispatched = true;
          this.enqueueSentence(firstSentence);
          this.streamSentenceBuffer = this.streamSentenceBuffer.slice(endIndex);
        }
      } else if (clauseEndMatch && (clauseEndMatch.index + clauseEndMatch[1].length) >= 28) {
        const endIndex = clauseEndMatch.index + clauseEndMatch[1].length;
        const firstClause = this.streamSentenceBuffer.slice(0, endIndex).trim();
        this.isFirstChunkDispatched = true;
        this.enqueueSentence(firstClause);
        this.streamSentenceBuffer = this.streamSentenceBuffer.slice(endIndex);
      } else if (this.streamSentenceBuffer.length >= 75) {
        // Jeśli LLM wygenerował długi ciąg bez interpunkcji, podziel na granicy słowa
        const lastSpace = this.streamSentenceBuffer.slice(0, 80).lastIndexOf(' ');
        if (lastSpace >= 35) {
          const firstChunk = this.streamSentenceBuffer.slice(0, lastSpace).trim();
          this.isFirstChunkDispatched = true;
          this.enqueueSentence(firstChunk);
          this.streamSentenceBuffer = this.streamSentenceBuffer.slice(lastSpace);
        }
      }
    }

    // 2. Standardowy podział na pełne zdania (naturalna intonacja bez cięcia krótkich fraz)
    const sentenceDelimiters = /([.!?\n]+)\s+/g;
    let match;
    let lastIndex = 0;

    while ((match = sentenceDelimiters.exec(this.streamSentenceBuffer)) !== null) {
      const endIndex = match.index + match[1].length;
      const sentence = this.streamSentenceBuffer.slice(lastIndex, endIndex).trim();
      if (sentence.length >= 3) {
        if (sentence.length > 140) {
          const subPhrases = splitIntoLinguisticPhrases(sentence);
          subPhrases.forEach((p) => this.enqueueSentence(p));
        } else {
          this.enqueueSentence(sentence);
        }
        this.isFirstChunkDispatched = true;
      }
      lastIndex = sentenceDelimiters.lastIndex;
    }

    if (lastIndex > 0) {
      this.streamSentenceBuffer = this.streamSentenceBuffer.slice(lastIndex);
    }
  }

  /**
   * Opróżnia pozostałość bufora po zakończeniu strumienia AI
   */
  public finishStreamFeed(onAllFinished?: () => void) {
    const remaining = this.streamSentenceBuffer.trim();
    this.streamSentenceBuffer = '';
    if (remaining && normalizeSpeechForTts(remaining)) {
      this.enqueueSentence(remaining, onAllFinished);
      return;
    }
    if (onAllFinished) {
      if (!this.isSpeaking && this.speechQueue.length === 0 && !this.isProcessingQueue) {
        onAllFinished();
      } else {
        this.onQueueDrained = onAllFinished;
      }
    }
  }

  public enqueueSentence(rawText: string, onEnd?: () => void, overridePresetId?: string) {
    const normalizedText = normalizeSpeechForTts(rawText);
    if (!normalizedText) {
      if (onEnd) {
        if (!this.isSpeaking && this.speechQueue.length === 0 && !this.isProcessingQueue) {
          onEnd();
        } else {
          this.onQueueDrained = onEnd;
        }
      }
      return;
    }

    const item: SpeechQueueItem = {
      id: `sq-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      rawText: rawText.trim(),
      normalizedText,
      onEnd,
      overridePresetId
    };

    // Natychmiastowy prefetch audio w tle, by eliminować luki
    this.prefetchItem(item);
    this.speechQueue.push(item);
    this.currentTurnTotalPhrases++;

    if (!this.isSpeaking && !this.isProcessingQueue) {
      this.processNextInQueue();
    }
  }

  private async processNextInQueue() {
    if (this.speechQueue.length === 0) {
      this.isProcessingQueue = false;
      this.notifySpokenPhrase('');
      this.notifySpeechProgress({
        activePhrase: '',
        phraseIndex: this.currentTurnPhraseIndex,
        totalPhrases: Math.max(1, this.currentTurnTotalPhrases),
        fullText: this.currentTurnFullText,
        totalSpokenChars: this.currentTurnFullText.length || this.turnCharsSpokenBeforeCurrent,
        progress: 1.0
      });
      if (!this.isSpeaking && this.onQueueDrained) {
        const callback = this.onQueueDrained;
        this.onQueueDrained = null;
        try { callback(); } catch {}
      }
      return;
    }

    const genId = this.currentGenerationId;
    this.isProcessingQueue = true;
    const currentItem = this.speechQueue.shift();
    if (!currentItem) {
      this.isProcessingQueue = false;
      this.notifySpokenPhrase('');
      this.notifySpeechProgress({
        activePhrase: '',
        phraseIndex: this.currentTurnPhraseIndex,
        totalPhrases: Math.max(1, this.currentTurnTotalPhrases),
        fullText: this.currentTurnFullText,
        totalSpokenChars: this.currentTurnFullText.length || this.turnCharsSpokenBeforeCurrent,
        progress: 1.0
      });
      if (!this.isSpeaking && this.onQueueDrained) {
        const callback = this.onQueueDrained;
        this.onQueueDrained = null;
        try { callback(); } catch {}
      }
      return;
    }

    // Prefetchuj kolejne zdanie z wyprzedzeniem (0ms luki między zdaniami!)
    if (this.speechQueue.length > 0) {
      this.prefetchItem(this.speechQueue[0]);
    }

    this.lastSpokenText = currentItem.rawText;
    // Emisja aktualnie wymawianej frazy dla pływającej chmurki
    this.notifySpokenPhrase(currentItem.rawText);
    this.currentTurnPhraseIndex++;
    this.notifySpeechProgress({
      activePhrase: currentItem.rawText,
      phraseIndex: this.currentTurnPhraseIndex,
      totalPhrases: Math.max(1, this.currentTurnTotalPhrases),
      fullText: this.currentTurnFullText || currentItem.rawText,
      totalSpokenChars: this.turnCharsSpokenBeforeCurrent,
      progress: 0
    });

    let blob = currentItem.audioBlob;
    if (!blob && currentItem.audioPromise) {
      blob = await currentItem.audioPromise;
    } else if (!blob) {
      const controller = new AbortController();
      this.activeFetchControllers.add(controller);
      try {
        blob = await this.fetchAudioBlob(currentItem.normalizedText, currentItem.overridePresetId, controller.signal);
      } finally {
        this.activeFetchControllers.delete(controller);
      }
    }

    // Rygorystyczny guard wyścigu: jeśli nastąpiło przerwanie w trakcie pobierania/oczekiwania na audio:
    if (genId !== this.currentGenerationId || !this.isProcessingQueue) {
      return;
    }

    if (blob) {
      await this.playAudioBlob(blob, () => {
        if (genId === this.currentGenerationId && currentItem.onEnd) {
          currentItem.onEnd();
        }
      });
    } else {
      if (genId !== this.currentGenerationId) return;
      // Bezpieczny fallback Web Speech API w przeglądarce
      this.speakWithWebSpeech(currentItem.normalizedText, () => {
        if (genId === this.currentGenerationId) {
          if (currentItem.onEnd) currentItem.onEnd();
          this.processNextInQueue();
        }
      });
    }
  }

  public clearQueue() {
    this.currentGenerationId++;
    this.activeFetchControllers.forEach((controller) => {
      try {
        controller.abort();
      } catch {}
    });
    this.activeFetchControllers.clear();
    this.speechQueue = [];
    this.streamSentenceBuffer = '';
    this.isProcessingQueue = false;
    this.isFirstChunkDispatched = false;
    this.onQueueDrained = null;
    this.turnCharsSpokenBeforeCurrent = 0;
    this.currentTurnPhraseIndex = 0;
    this.currentTurnTotalPhrases = 0;
    this.currentTurnFullText = '';
    this.notifySpokenPhrase('');
    this.notifySpeechProgress({
      activePhrase: '',
      phraseIndex: 0,
      totalPhrases: 0,
      fullText: '',
      totalSpokenChars: 0,
      progress: 0
    });
  }

  /**
   * NATYCHMIASTOWE PRZERWANIE TUTORA (VAD / Interruption)
   * Użytkownik wchodzi w słowo Tutorowi -> Tutor natychmiast milknie, czyści kolejkę i przechodzi do słuchania
   */
  public interrupt(): void {
    this.clearQueue();
    this.stopAudioOnly();
    this.notifySpokenPhrase('');
    this.notifyInterrupted();
  }

  public stopAudioOnly() {
    this.notifySpokenPhrase('');
    if (this.currentAudioElement) {
      const audio = this.currentAudioElement;
      this.currentAudioElement = null;
      try {
        audio.onplay = null;
        audio.ontimeupdate = null;
        audio.onended = null;
        audio.onerror = null;
        audio.pause();
        audio.currentTime = 0;
        audio.src = '';
      } catch {}
    }

    if (this.currentAudioUrl) {
      URL.revokeObjectURL(this.currentAudioUrl);
      this.currentAudioUrl = null;
    }

    if (this.synth) {
      try {
        this.synth.cancel();
      } catch {}
    }

    this.isSpeaking = false;
    this.isPaused = false;
    this.lastSpeechEndedAt = Date.now();
    this.stopAudioVolumeMonitoring();
    this.stopVisemeLoop();
    this.currentAudioVolume = 0;
    this.notifyAudioVolume(0);
    this.notifySpeaking(false, 0);
  }

  public stop(): void {
    this.clearQueue();
    this.stopAudioOnly();
    this.stopListening();
  }

  public getIsPaused(): boolean {
    return this.isPaused;
  }

  public hasPausedSpeech(): boolean {
    return this.isPaused && Boolean(
      (this.currentAudioElement && this.currentAudioElement.paused) ||
      (this.synth && this.synth.paused) ||
      this.speechQueue.length > 0 ||
      this.currentTurnFullText.length > 0
    );
  }

  public clearPausedSpeech(): void {
    this.isPaused = false;
    this.clearQueue();
    this.stopAudioOnly();
  }

  public suspendForBackground(): void {
    if (this.currentAudioElement && !this.currentAudioElement.paused) {
      try {
        this.currentAudioElement.pause();
      } catch {}
    }
    if (this.synth && this.isSpeaking) {
      try {
        this.synth.pause();
      } catch {}
    }
    if (this.isSpeaking || this.speechQueue.length > 0 || this.isProcessingQueue) {
      this.isPaused = true;
    }
    this.stopListening();
    this.stopVisemeLoop();
    this.stopAudioVolumeMonitoring();
    this.notifySpeaking(false, 0);
  }

  public pause(): void {
    if (this.currentAudioElement && !this.currentAudioElement.paused) {
      this.currentAudioElement.pause();
      this.isPaused = true;
      this.stopVisemeLoop();
      this.notifySpeaking(false, 0);
      return;
    }

    if (this.synth && this.isSpeaking && !this.isPaused) {
      try {
        this.synth.pause();
        this.isPaused = true;
        this.stopVisemeLoop();
        this.notifySpeaking(false, 0);
      } catch {}
    }
  }

  public resume(): void {
    if (this.currentAudioElement && this.currentAudioElement.paused) {
      this.isPaused = false;
      this.isSpeaking = true;
      this.startAudioVolumeMonitoring();
      this.startVisemeLoop();
      this.notifySpeaking(true, 1);
      this.currentAudioElement.play().catch(() => {});
      return;
    }

    if (this.synth && this.isPaused) {
      try {
        this.synth.resume();
        this.isPaused = false;
        this.isSpeaking = true;
        this.startVisemeLoop();
        this.notifySpeaking(true, 1);
      } catch {}
      return;
    }

    if (this.speechQueue.length > 0 && !this.isProcessingQueue) {
      this.isPaused = false;
      this.processNextInQueue();
    }
  }

  public replay(onEndCallback?: () => void): void {
    if (this.lastSpokenText) {
      this.speak(this.lastSpokenText, onEndCallback);
    }
  }

  public subscribeSample(listener: (presetId: string | null) => void): () => void {
    this.sampleListeners.add(listener);
    try { listener(this.activePreviewPresetId); } catch {}
    return () => this.sampleListeners.delete(listener);
  }

  public getActivePreviewVoiceId(): string | null {
    return this.activePreviewPresetId;
  }

  public getActiveSampleId(): string | null {
    return this.activePreviewPresetId;
  }

  public stopSample(): void {
    if (this.sampleAbortController) {
      try {
        this.sampleAbortController.abort();
      } catch {}
      this.sampleAbortController = null;
    }
    if (this.sampleAudioElement) {
      try {
        this.sampleAudioElement.pause();
        this.sampleAudioElement.currentTime = 0;
        this.sampleAudioElement.src = '';
        this.sampleAudioElement.load();
      } catch {}
      this.sampleAudioElement = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }

    const previous = this.activePreviewPresetId;
    this.activePreviewPresetId = null;
    if (previous !== null) {
      this.sampleListeners.forEach((l) => {
        try { l(null); } catch {}
      });
    }
  }

  public async playSample(presetIdOrVoiceId: string): Promise<void> {
    const preset = OFFICIAL_VOICE_PRESETS.find((p) => p.id === presetIdOrVoiceId) || OFFICIAL_VOICE_PRESETS[0];

    // Zabezpieczenie: jeśli już odtwarzamy ten sam głos, zatrzymaj (toggle)
    if (this.activePreviewPresetId === preset.id) {
      this.stopSample();
      return;
    }

    // Natychmiast zatrzymaj jakikolwiek aktywny sampel lub mowę Tutora
    this.stopSample();

    this.activePreviewPresetId = preset.id;
    this.sampleListeners.forEach((l) => {
      try { l(preset.id); } catch {}
    });

    const controller = new AbortController();
    this.sampleAbortController = controller;

    try {
      let audioBlob = this.sampleAudioCache.get(preset.id);

      if (!audioBlob) {
        const res = await fetch('/api/voice/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: preset.sampleText,
            presetId: preset.id,
            voiceId: preset.voice_id,
            geminiVoice: preset.gemini_voice,
            geminiStyle: preset.gemini_style,
            speed: 1.0
          }),
          signal: controller.signal
        });

        if (!res.ok) {
          throw new Error(`TTS sample HTTP error: ${res.status}`);
        }

        audioBlob = await res.blob();
        if (controller.signal.aborted) return;
        this.sampleAudioCache.set(preset.id, audioBlob);
      }

      if (controller.signal.aborted || this.activePreviewPresetId !== preset.id) {
        return;
      }

      const audioUrl = URL.createObjectURL(audioBlob);
      const audio = new Audio(audioUrl);
      this.sampleAudioElement = audio;

      await new Promise<void>((resolve) => {
        const cleanup = () => {
          URL.revokeObjectURL(audioUrl);
          if (this.activePreviewPresetId === preset.id) {
            this.activePreviewPresetId = null;
            this.sampleListeners.forEach((l) => {
              try { l(null); } catch {}
            });
          }
          this.sampleAudioElement = null;
          resolve();
        };

        audio.onended = cleanup;
        audio.onerror = cleanup;

        audio.play().catch((playErr) => {
          console.warn('Audio preview play error:', playErr);
          cleanup();
        });
      });
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return;
      }
      console.warn('Błąd odtwarzania próbki głosu TTS:', err);
    } finally {
      if (this.activePreviewPresetId === preset.id) {
        this.activePreviewPresetId = null;
        this.sampleListeners.forEach((l) => {
          try { l(null); } catch {}
        });
      }
    }
  }

  public preloadAllVoiceSamples(): void {
    if (typeof window === 'undefined') return;
    OFFICIAL_VOICE_PRESETS.forEach(async (preset) => {
      if (this.sampleAudioCache.has(preset.id)) return;
      try {
        const res = await fetch('/api/voice/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: preset.sampleText,
            presetId: preset.id,
            voiceId: preset.voice_id,
            geminiVoice: preset.gemini_voice,
            geminiStyle: preset.gemini_style,
            speed: 1.0
          })
        });
        if (res.ok) {
          const blob = await res.blob();
          this.sampleAudioCache.set(preset.id, blob);
        }
      } catch {}
    });
  }

  // --- ANIMACJA UST (VISEME LOOP) ---
  private startVisemeLoop() {
    this.stopVisemeLoop();
    this.visemeTimer = setInterval(() => {
      this.visemePhase = (this.visemePhase + 1) % 4;
      this.notifySpeaking(true, this.visemePhase);
    }, 120);
  }

  private stopVisemeLoop() {
    if (this.visemeTimer) {
      clearInterval(this.visemeTimer);
      this.visemeTimer = null;
    }
  }

  // --- SPEECH-TO-TEXT (MIKROFON) ---
  public async startListening(): Promise<MicStartResult> {
    if (this.isSpeaking) {
      this.stopAudioOnly();
    }

    if (this.micLifecycleState === 'requesting') {
      return { success: false, error: 'Mikrofon jest już w trakcie uruchamiania.' };
    }

    this.setMicLifecycleState('requesting');

    // 1. Zapewnij poprawny i aktywny MediaStream
    const { stream, error, isPermissionDenied } = await this.ensureMediaStream();
    if (!stream) {
      this.setMicLifecycleState('error', error);
      return { success: false, error, isPermissionDenied };
    }

    // 2. Podłącz monitoring głośności
    this.attachMicStream(stream);

    // 3. Sprawdź Web Speech API
    const SpeechRecognition =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (!SpeechRecognition) {
      this.setMicLifecycleState('error', 'Twoja przeglądarka nie obsługuje SpeechRecognition (zalecany Chrome/Edge/Safari).');
      return { success: false, error: 'Brak wsparcia dla rozpoznawania mowy w tej przeglądarce.' };
    }

    // 4. Utwórz nową, czystą instancję Recognition, eliminując InvalidStateError
    const rec = this.createFreshRecognition(SpeechRecognition);
    if (!rec) {
      this.setMicLifecycleState('error', 'Nie udało się zainicjalizować modułu rozpoznawania mowy.');
      return { success: false, error: 'Błąd inicjalizacji SpeechRecognition' };
    }

    // Czyścimy zaległy bufor poprzedniej transkrypcji zanim uruchomimy mikrofon
    this.clearTranscriptionBuffer();
    this.listeningStartedAt = Date.now();

    try {
      this.isListening = true;
      rec.start();
      this.setMicLifecycleState('active');
      return { success: true };
    } catch (err: any) {
      if (err?.name === 'InvalidStateError') {
        this.isListening = true;
        this.setMicLifecycleState('active');
        return { success: true };
      }
      console.warn('SpeechRecognition start error:', err);
      this.setMicLifecycleState('error', err?.message);
      return { success: false, error: err?.message };
    }
  }

  public stopListening(): void {
    if (this.micLifecycleState === 'idle') {
      this.clearTranscriptionBuffer();
      return;
    }
    this.setMicLifecycleState('stopping');
    this.clearTranscriptionBuffer();
    this.isListening = false;

    if (this.recognition) {
      try {
        this.recognition.onstart = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {}
      this.recognition = null;
    }

    this.cleanupMediaStream();
    this.setMicLifecycleState('idle');
    this.notifyListening(false, '');
  }

  // --- SUBSKRYPCJE STANU ---
  public subscribeSpeaking(listener: SpeakingListener): () => void {
    this.speakingListeners.add(listener);
    listener(this.isSpeaking, this.visemePhase);
    return () => this.speakingListeners.delete(listener);
  }

  public subscribeListening(listener: ListeningListener): () => void {
    this.listeningListeners.add(listener);
    listener(this.isListening, '');
    return () => this.listeningListeners.delete(listener);
  }

  public subscribeInterruption(listener: InterruptionListener): () => void {
    this.interruptionListeners.add(listener);
    return () => this.interruptionListeners.delete(listener);
  }

  public subscribeAudioVolume(listener: VolumeListener): () => void {
    this.audioVolumeListeners.add(listener);
    listener(this.currentAudioVolume);
    return () => this.audioVolumeListeners.delete(listener);
  }

  public subscribeAudioBands(listener: AudioBandListener): () => void {
    this.audioBandListeners.add(listener);
    listener(this.currentAudioBands);
    return () => this.audioBandListeners.delete(listener);
  }

  public notifyAudioBands(bands: AudioBandLevels) {
    this.currentAudioBands = bands;
    this.audioBandListeners.forEach((fn) => {
      try {
        fn(bands);
      } catch {}
    });
  }

  public subscribeMicVolume(listener: VolumeListener): () => void {
    this.micVolumeListeners.add(listener);
    listener(this.currentMicVolume);
    return () => this.micVolumeListeners.delete(listener);
  }

  public subscribeSpokenPhrase(listener: SpokenPhraseListener): () => void {
    this.spokenPhraseListeners.add(listener);
    return () => this.spokenPhraseListeners.delete(listener);
  }

  public notifySpokenPhrase(phrase: string) {
    this.spokenPhraseListeners.forEach((fn) => {
      try {
        fn(phrase);
      } catch {}
    });
  }

  public notifySpeaking(speaking: boolean, phase: number) {
    this.isSpeaking = speaking;
    this.visemePhase = phase;
    this.speakingListeners.forEach((fn) => fn(speaking, phase));
  }

  public notifyListening(listening: boolean, transcript: string, error?: string) {
    this.isListening = listening;
    this.listeningListeners.forEach((fn) => fn(listening, transcript, error));
  }

  public notifyInterrupted() {
    this.interruptionListeners.forEach((fn) => fn());
  }

  public notifyAudioVolume(vol: number) {
    this.currentAudioVolume = vol;
    this.audioVolumeListeners.forEach((fn) => fn(vol));
  }

  public notifyMicVolume(vol: number) {
    this.currentMicVolume = vol;
    this.micVolumeListeners.forEach((fn) => fn(vol));
  }

  public isSpeechSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  public isRecognitionSupported(): boolean {
    return !!this.recognition;
  }
}

export const voiceService = new VoiceService();
