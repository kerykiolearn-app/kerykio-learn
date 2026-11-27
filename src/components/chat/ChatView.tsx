import React, { useState, useRef, useEffect, useCallback, Suspense, lazy } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { CleanQuestionMarkBtn, AnimatedSendButton } from '../common/AnimatedNavIcons';
import { GlassHelpOverlay, GlassHelpTileItem } from '../common/GlassHelpOverlay';
import { SidebarMenuButton } from '../common/SidebarMenuButton';
import {
  ChatMessage,
  Attachment,
  UserProfile,
  QuizItem,
  FlashcardDeck,
  LearningGoal,
  UserMistakeItem,
  SendMessageOptions,
  InteractiveQuestioningSession
} from '../../types';
import { aiService } from '../../services/aiService';
import { speechService } from '../../services/speechService';
import { networkService } from '../../services/networkService';
import { memoryService } from '../../services/memoryService';
import { goalService } from '../../services/goalService';
import { goalProgressEngine } from '../../services/goalProgressEngine';
import { AiMessageRenderer } from './AiMessageRenderer';
import { QuestioningSessionCard } from './QuestioningSessionCard';
import { useOverlayHistorySync } from '../../hooks/useOverlayHistorySync';
import { useScrollHistoryRestoration } from '../../hooks/useScrollHistoryRestoration';
const QuizConfigModal = lazy(() =>
  import('../quiz/QuizConfigModal').then((m) => ({ default: m.QuizConfigModal }))
);
const InteractiveQuizPlayer = lazy(() =>
  import('../quiz/InteractiveQuizPlayer').then((m) => ({ default: m.InteractiveQuizPlayer }))
);
const FlashcardConfigModal = lazy(() =>
  import('../flashcards/FlashcardConfigModal').then((m) => ({ default: m.FlashcardConfigModal }))
);
const InteractiveFlashcardPlayer = lazy(() =>
  import('../flashcards/InteractiveFlashcardPlayer').then((m) => ({ default: m.InteractiveFlashcardPlayer }))
);
const ShareChatModal = lazy(() =>
  import('./ShareChatModal').then((m) => ({ default: m.ShareChatModal }))
);
import { AnimatedNewChatIcon, AnimatedShareChatIcon } from './ChatHeaderIcons';
import { stopElementScroll, syncElementScroll } from '../../utils/smoothMomentumScroll';
import { soundEffects } from '../../utils/soundEffects';
import { useMotionPreferences } from '../../utils/motionPreferences';
import { triggerSuccessConfetti } from '../../utils/confetti';
import { parseGoalIntent, ProposedGoalIntent } from '../../services/goalIntentParser';
import {
  Globe,
  Link as LinkIcon,
  Send,
  Paperclip,
  Mic,
  MicOff,
  Square,
  Edit2,
  Copy,
  Check,
  Plus,
  MessageSquarePlus,
  Menu,
  X,
  Volume2,
  VolumeX,
  Sparkles,
  CheckCircle2,
  HelpCircle,
  BookOpen,
  FileText,
  Image as ImageIcon,
  WifiOff,
  Layers,
  Eye,
  Target,
  RefreshCw,
  Brain,
  Calendar,
  Clock,
  Trash2,
  ThumbsUp,
  ThumbsDown,
  RotateCcw,
  ChevronDown,
  Share2,
  ChevronLeft,
  ChevronRight,
  Ban,
  UserCheck,
  ArrowDown,
  AlertCircle,
  Printer,
  Code,
  Sliders,
  AtSign,
  Zap,
  ZoomIn,
  Download,
  ExternalLink
} from 'lucide-react';

export type RegenerateStyleKey = 'default' | 'shorter' | 'longer' | 'simpler' | 'professional' | 'scientific';

interface ChatViewProps {
  messages: ChatMessage[];
  conversationId?: string;
  conversationTitle?: string;
  onSendMessage: (
    text: string,
    attachment?: Attachment | Attachment[],
    attachedGoalId?: string,
    options?: SendMessageOptions
  ) => Promise<void>;
  onEditMessage?: (userMessageId: string, newText: string) => Promise<void>;
  onStopGeneration?: () => void;
  onMessageFeedback?: (messageId: string, feedback: 'up' | 'down' | null, conversationId?: string) => Promise<void> | void;
  onRegenerateMessage?: (
    assistantMessageId: string,
    styleKey: RegenerateStyleKey
  ) => Promise<void>;
  onSwitchMessageVersion?: (assistantMessageId: string, targetVersionIndex: number) => void;
  onSwitchUserBranch?: (userMessageId: string, targetBranchIndex: number) => void;
  onNewChat: () => void;
  isLoading: boolean;
  onOpenSidebar: () => void;
  isSidebarOpen: boolean;
  isMobile: boolean;
  profile?: UserProfile;
  onAddXP?: (amount: number) => void;
  onAddCustomFlashcards?: (cards: any[]) => void;
  onAddCustomQuiz?: (questions: any[]) => void;
  onAddInteractiveMessage?: (text: string, interactiveElement: ChatMessage['interactiveElement'], conversationId?: string) => void;
  onUpdateInteractiveMessage?: (messageId: string, interactiveElement: ChatMessage['interactiveElement']) => void;
  onNavigateToLearning?: (subSection?: any) => void;
  initialInputText?: string;
  onClearInitialInputText?: () => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  conversationId,
  conversationTitle,
  onSendMessage,
  onEditMessage,
  onStopGeneration,
  onMessageFeedback,
  onRegenerateMessage,
  onSwitchMessageVersion,
  onSwitchUserBranch,
  onNewChat,
  isLoading,
  onOpenSidebar,
  isSidebarOpen,
  isMobile,
  profile,
  onAddXP,
  onAddCustomFlashcards,
  onAddCustomQuiz,
  onAddInteractiveMessage,
  onUpdateInteractiveMessage,
  onNavigateToLearning,
  initialInputText,
  onClearInitialInputText
}) => {
  const [inputText, setInputText] = useState(initialInputText || '');

  useEffect(() => {
    if (initialInputText) {
      setInputText(initialInputText);
      onClearInitialInputText?.();
    }
  }, [initialInputText, onClearInitialInputText]);
  const [isListening, setIsListening] = useState(false);
  const [selectedAttachments, setSelectedAttachments] = useState<Attachment[]>([]);
  const [previewImage, setPreviewImage] = useState<{ url: string; name?: string } | null>(null);
  useOverlayHistorySync('chat_image_preview', Boolean(previewImage), () => setPreviewImage(null));

  // Zamykanie powiększonego zdjęcia (Lightbox) klawiszem Escape
  useEffect(() => {
    if (!previewImage) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewImage(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewImage]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(networkService.isOnline());
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const helpDropdownRef = useRef<HTMLDivElement>(null);

  // Stan odlotu samolotu przy wysyłaniu (animacja kończy się w 100%, a dopiero potem przycisk zmienia się w kwadrat)
  const [isSendFlightActive, setIsSendFlightActive] = useState(false);
  const flightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleFlightComplete = useCallback(() => {
    if (flightTimerRef.current) {
      clearTimeout(flightTimerRef.current);
      flightTimerRef.current = null;
    }
    setIsSendFlightActive(false);
  }, []);

  useEffect(() => {
    return () => {
      if (flightTimerRef.current) {
        clearTimeout(flightTimerRef.current);
        flightTimerRef.current = null;
      }
    };
  }, []);

  // Stan menu '+' narzędzi edukacyjnych, badań internetowych i linków
  const { deletedMotion, reducedMotion } = useMotionPreferences();
  const [isPlusMenuOpen, setIsPlusMenuOpen] = useState(false);
  const plusMenuRef = useRef<HTMLDivElement>(null);
  const plusButtonRef = useRef<HTMLButtonElement>(null);
  const [isPlusHovered, setIsPlusHovered] = useState(false);
  const [isWebResearchEnabled, setIsWebResearchEnabled] = useState(false);
  const [urlInputOpen, setUrlInputOpen] = useState(false);
  const [targetUrl, setTargetUrl] = useState('');
  const [attachedUrlSource, setAttachedUrlSource] = useState<{ url: string; title?: string } | null>(null);
  const [isAnalyzingUrl, setIsAnalyzingUrl] = useState(false);

  // Zamykanie menu '+' po kliknięciu/tapnięciu w dowolne miejsce poza menu lub Escape
  useEffect(() => {
    if (!isPlusMenuOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (plusMenuRef.current && !plusMenuRef.current.contains(e.target as Node) && (!plusButtonRef.current || !plusButtonRef.current.contains(e.target as Node))) {
        setIsPlusMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPlusMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPlusMenuOpen]);

  // Dynamiczny wskaźnik etapów generowania odpowiedzi (wolniejszy i bardziej szczegółowy dla Deep Research)
  const [loadingStep, setLoadingStep] = useState(0);
  useEffect(() => {
    if (!isLoading) {
      setLoadingStep(0);
      return;
    }
    const stepDuration = isWebResearchEnabled ? 2800 : 2000;
    const timer = setInterval(() => {
      setLoadingStep((prev) => prev + 1);
    }, stepDuration);
    return () => clearInterval(timer);
  }, [isLoading, isWebResearchEnabled]);

  const getDynamicLoadingText = () => {
    const lastUserMsg = [...messages].reverse().find((msg) => msg.sender === 'user');
    const hasAttachedUrl = !!(attachedUrlSource || lastUserMsg?.attachedUrl);

    if (isWebResearchEnabled) {
      const deepSteps = [
        'Deep Research: Głębokie przeszukiwanie internetu...',
        'Wyszukiwanie i weryfikacja źródeł w bazach wiedzy...',
        'Wieloaspektowa analiza faktów i porównywanie danych...',
        'Syntetyzowanie wiedzy i tworzenie rzetelnej odpowiedzi...',
        'Finalizowanie precyzyjnej odpowiedzi opartej na faktach...'
      ];
      return deepSteps[Math.min(loadingStep, deepSteps.length - 1)];
    }

    if (hasAttachedUrl) {
      const urlSteps = [
        'Pobieranie zawartości załączonej strony WWW...',
        'Analiza struktury i treści witryny...',
        'Weryfikacja danych i przygotowywanie odpowiedzi...'
      ];
      return urlSteps[Math.min(loadingStep, urlSteps.length - 1)];
    }

    const defaultSteps = [
      'Analizuję materiał i przygotowuję odpowiedź...',
      'Dopasowuję wyjaśnienie do Twojego profilu...',
      'Formułuję precyzyjną odpowiedź...'
    ];
    return defaultSteps[Math.min(loadingStep, defaultSteps.length - 1)];
  };

  // Dźwięk zakończenia generowania odpowiedzi AI (łagodny i subtelny)
  const prevLoadingRef = useRef(isLoading);
  useEffect(() => {
    if (prevLoadingRef.current && !isLoading) {
      const lastMsg = messages[messages.length - 1];
      if (lastMsg && lastMsg.sender === 'assistant' && lastMsg.text) {
        soundEffects.play('pop');
      }
    }
    prevLoadingRef.current = isLoading;
  }, [isLoading, messages]);

  // Sprzątanie nasłuchu mowy przy unmount komponentu
  useEffect(() => {
    return () => {
      speechService.stopListening();
      if (voiceIntervalRef.current) {
        clearInterval(voiceIntervalRef.current);
        voiceIntervalRef.current = null;
      }
    };
  }, []);

  // Stany dyktowania głosem i animacji fali
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isDirectSending, setIsDirectSending] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const audioLevelRef = useRef(0);
  const [recordedSeconds, setRecordedSeconds] = useState(0);
  const [silenceCountdown, setSilenceCountdown] = useState<number | null>(null);
  const directSendPendingRef = useRef(false);
  const voiceIntervalRef = useRef<number | null>(null);
  const voiceStartTimeRef = useRef<number>(0);
  const lastSpeechTimeRef = useRef<number>(0);
  const currentVoiceTranscriptRef = useRef<string>('');
  const frequencyBinsRef = useRef<Uint8Array>(new Uint8Array(32));
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  interface TapeBar {
    height: number;
    isSpoken: boolean;
  }

  // Taśma kresek dyktafonu: 56 próbek wypełniających całą szerokość pola
  const [tape, setTape] = useState<TapeBar[]>(() =>
    Array.from({ length: 56 }, () => ({ height: 3.5, isSpoken: false }))
  );
  const tapeRef = useRef<TapeBar[]>(
    Array.from({ length: 56 }, () => ({ height: 3.5, isSpoken: false }))
  );

  // Stan błędu i fizycznej dostępności mikrofonu
  const [micError, setMicError] = useState<string | null>(null);
  const [hasMicrophoneDevice, setHasMicrophoneDevice] = useState<boolean | null>(null);

  // Sprawdzanie fizycznej obecności podłączonego mikrofonu
  const checkMicrophoneDevice = async (): Promise<boolean> => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setHasMicrophoneDevice(false);
      return false;
    }
    if (navigator.mediaDevices.enumerateDevices) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const hasMic = devices.some((d) => d.kind === 'audioinput');
        setHasMicrophoneDevice(hasMic);
        return hasMic;
      } catch (err) {
        console.warn('enumerateDevices error:', err);
      }
    }
    return true;
  };

  useEffect(() => {
    checkMicrophoneDevice();
    if (navigator.mediaDevices?.addEventListener) {
      const handleDeviceChange = () => {
        checkMicrophoneDevice();
      };
      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
      return () => {
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      };
    }
  }, []);

  // Automatyczne znikanie powiadomienia o mikrofonie po 4.5s
  useEffect(() => {
    if (micError) {
      const timer = setTimeout(() => setMicError(null), 4500);
      return () => clearTimeout(timer);
    }
  }, [micError]);

  // Stan edycji wysłanej wiadomości użytkownika
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const editAreaRef = useRef<HTMLTextAreaElement>(null);

  // Dynamiczne dopasowanie wysokości okna edycji wiadomości do jej zawartości
  useEffect(() => {
    if (editingMessageId && editAreaRef.current) {
      const resize = () => {
        if (!editAreaRef.current) return;
        editAreaRef.current.style.height = 'auto';
        const scrollH = editAreaRef.current.scrollHeight;
        const calculatedH = Math.min(Math.max(scrollH + 16, 140), 620);
        editAreaRef.current.style.height = `${calculatedH}px`;
      };
      resize();
      const raf = requestAnimationFrame(resize);
      return () => cancelAnimationFrame(raf);
    }
  }, [editingMessageId, editingText]);

  // Aktywny stan zapisu / usuwania pamięci lub celów z ostatniej odpowiedzi asystenta
  const latestAssistantMsg = messages.length > 0 && messages[messages.length - 1]?.sender === 'assistant'
    ? messages[messages.length - 1]
    : null;
  const hasFinishedMemoryOp = Boolean(
    latestAssistantMsg?.memorySaved ||
    latestAssistantMsg?.memoryDeleted ||
    latestAssistantMsg?.text?.trim()
  );
  const activeMemoryStatus = latestAssistantMsg && isLoading && (
    ((latestAssistantMsg.memoryStatus === 'saving' || latestAssistantMsg.memoryStatus === 'deleting') && !hasFinishedMemoryOp) ||
    latestAssistantMsg.memoryStatus === 'saved' ||
    latestAssistantMsg.memoryStatus === 'deleted'
  )
    ? latestAssistantMsg.memoryStatus
    : null;
  const activeMemoryFact = latestAssistantMsg ? (latestAssistantMsg.memoryFact || latestAssistantMsg.memorySaved?.fact || latestAssistantMsg.memoryDeleted?.fact) : null;

  const hasFinishedGoalOp = Boolean(
    latestAssistantMsg?.goalDeleted ||
    latestAssistantMsg?.text?.trim()
  );
  const activeGoalStatus = latestAssistantMsg && isLoading && (
    (latestAssistantMsg.goalStatus === 'deleting' && !hasFinishedGoalOp) ||
    latestAssistantMsg.goalStatus === 'deleted'
  )
    ? latestAssistantMsg.goalStatus
    : null;
  const activeGoalTitle = latestAssistantMsg ? (latestAssistantMsg.goalTitle || latestAssistantMsg.goalDeleted?.goalTitle) : null;

  // Przesuwanie taśmy w lewo w czasie rzeczywistym jak w dyktafonie / sejsmografie (co 60ms)
  useEffect(() => {
    if (!isListening) return;

    tapeRef.current = Array.from({ length: 56 }, () => ({ height: 3.5, isSpoken: false }));
    setTape([...tapeRef.current]);

    const interval = setInterval(() => {
      const currentAudio = audioLevelRef.current;
      let newBarHeight = 3.5;
      let isSpoken = false;

      // Sprawdzamy czy użytkownik aktualnie coś mówi (natężenie mowy)
      if (currentAudio >= 0.05) {
        isSpoken = true;
        const speechNorm = Math.min(1, (currentAudio - 0.05) / 0.85);
        const freqBin = frequencyBinsRef.current
          ? (frequencyBinsRef.current[Math.floor(Math.random() * 16)] || 0) / 255
          : 0;
        const organicJitter = 0.85 + Math.sin(Date.now() / 90) * 0.25;
        // Gdy mówi: kreska leci do góry proporcjonalnie do głosu
        newBarHeight = Math.max(7, Math.min(26, 5 + (speechNorm * 15 * organicJitter + freqBin * 6)));
      } else {
        // Gdy nie mówi: leci płaska szara kreska bazowa
        newBarHeight = 3.5;
        isSpoken = false;
      }

      // Nowa próbka wchodzi z prawej strony (pod głowicę), a poprzednie przesuwają się w lewo jak papierowa taśma, zachowując swoją wysokość i status
      tapeRef.current = [...tapeRef.current.slice(1), { height: newBarHeight, isSpoken }];
      setTape(tapeRef.current);
    }, 60);

    return () => clearInterval(interval);
  }, [isListening]);

  // Czyszczenie timerów głosu przy unmount
  useEffect(() => {
    return () => {
      if (voiceIntervalRef.current) clearInterval(voiceIntervalRef.current);
    };
  }, []);

  // Próbkowanie natężenia głosu z mikrofonu dla dynamicznych kresek
  useEffect(() => {
    if (!isListening) {
      setAudioLevel(0);
      return;
    }

    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let micStream: MediaStream | null = null;
    let animId: number;

    const setupMic = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setIsListening(false);
          setMicError('Twoja przeglądarka nie obsługuje nagrywania dźwięku.');
          return;
        }

        // Sprawdzamy czy fizycznie wykryto jakikolwiek mikrofon
        if (navigator.mediaDevices.enumerateDevices) {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const hasAudioInput = devices.some((d) => d.kind === 'audioinput');
            if (!hasAudioInput) {
              setIsListening(false);
              setMicError('Nie wykryto mikrofonu. Podłącz mikrofon i spróbuj ponownie.');
              return;
            }
          } catch (enumErr) {
            console.warn('Błąd sprawdzania urządzeń:', enumErr);
          }
        }

        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micStream = stream;

        // Inicjalizacja nagrywarki MediaRecorder dla niezawodnej transkrypcji (Whisper fallback)
        try {
          audioChunksRef.current = [];
          if (typeof MediaRecorder !== 'undefined') {
            let mimeType = '';
            if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
              mimeType = 'audio/webm;codecs=opus';
            } else if (MediaRecorder.isTypeSupported('audio/webm')) {
              mimeType = 'audio/webm';
            } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
              mimeType = 'audio/mp4';
            }
            const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
            rec.ondataavailable = (e) => {
              if (e.data && e.data.size > 0) {
                audioChunksRef.current.push(e.data);
              }
            };
            rec.start(150);
            mediaRecorderRef.current = rec;
          }
        } catch (recErr) {
          console.warn('MediaRecorder init error:', recErr);
        }

        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioContextClass) return;
        audioCtx = new AudioContextClass();
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        const source = audioCtx.createMediaStreamSource(stream);
        source.connect(analyser);

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (!analyser) return;
          analyser.getByteFrequencyData(dataArray);
          // Zapisujemy wartości pasm częstotliwości do zróżnicowania poszczególnych kresek
          frequencyBinsRef.current.set(dataArray);

          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) {
            sum += dataArray[i];
          }
          const avg = sum / dataArray.length;
          // Tło / szum mikrofonu poniżej 8 to cisza
          const target = avg < 8 ? 0 : Math.min(1, (avg - 8) / 36);
          audioLevelRef.current = target;
          if (target >= 0.05) {
            lastSpeechTimeRef.current = Date.now();
          }
          setAudioLevel((prev) => prev * 0.25 + target * 0.75);
          animId = requestAnimationFrame(tick);
        };
        tick();
      } catch (err: any) {
        console.warn('Błąd dostępu do mikrofonu:', err);
        setIsListening(false);
        if (voiceIntervalRef.current) {
          clearInterval(voiceIntervalRef.current);
          voiceIntervalRef.current = null;
        }
        speechService.stopListening();
        if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
          setMicError('Nie wykryto mikrofonu. Podłącz mikrofon i spróbuj ponownie.');
        } else if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          setMicError('Brak uprawnień do mikrofonu. Zezwól na dostęp w przeglądarce.');
        } else {
          setMicError('Nie udało się uzyskać dostępu do mikrofonu.');
        }
      }
    };

    setupMic();

    return () => {
      if (animId) cancelAnimationFrame(animId);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try { mediaRecorderRef.current.stop(); } catch {}
      }
      // Dajemy bufor na czyste wybrzmienie dźwięku kliknięcia bez ucinania bufora audio
      const streamToStop = micStream;
      const ctxToClose = audioCtx;
      const anToDisconnect = analyser;
      setTimeout(() => {
        if (streamToStop) {
          streamToStop.getTracks().forEach((t) => {
            try { t.stop(); } catch {}
          });
        }
        if (anToDisconnect) {
          try { anToDisconnect.disconnect(); } catch {}
        }
        if (ctxToClose && ctxToClose.state !== 'closed') {
          try { ctxToClose.close(); } catch {}
        }
      }, 70);
    };
  }, [isListening]);

  // Cele edukacyjne powiązane z czatem (@autocomplete)
  const [goals, setGoals] = useState<LearningGoal[]>([]);
  const [attachedGoalId, setAttachedGoalId] = useState<string | null>(null);
  const [showGoalAutocomplete, setShowGoalAutocomplete] = useState(false);
  const [goalQuery, setGoalQuery] = useState('');
  const [goalSelectedIndex, setGoalSelectedIndex] = useState(0);

  // Propozycja utworzenia celu edukacyjnego wykryta z intencji w czacie
  const [proposedGoal, setProposedGoal] = useState<ProposedGoalIntent | null>(null);
  const [goalCreatedSuccess, setGoalCreatedSuccess] = useState<string | null>(null);

  // Interaktywne stany dla elementów naukowych (np. fiszki/quiz)
  const [flippedCards, setFlippedCards] = useState<Record<string, boolean>>({});

  // Stan podświetlania i naprawiania błędów z modułu Postępy i Błędy
  const [focusedMistake, setFocusedMistake] = useState<UserMistakeItem | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [isMistakePopupOpen, setIsMistakePopupOpen] = useState(false);
  const [isMistakeSideCardVisible, setIsMistakeSideCardVisible] = useState(false);
  const mistakePopupTimerRef = useRef<number | null>(null);
  const mistakeReminderTimerRef = useRef<number | null>(null);

  // Efekt nasłuchiwania na przejście do czatu z błędu i automatyczne przewinięcie oraz popup po kilkunastu sekundach
  useEffect(() => {
    const checkFocusedMistake = (mistakeData?: UserMistakeItem) => {
      let m = mistakeData;
      if (!m) {
        try {
          const raw = sessionStorage.getItem('kerykio_focused_mistake');
          if (raw) {
            m = JSON.parse(raw);
            sessionStorage.removeItem('kerykio_focused_mistake');
          }
        } catch (e) {
          console.warn(e);
        }
      }
      if (!m) return;

      setFocusedMistake(m);
      setIsMistakeSideCardVisible(false);
      setIsMistakePopupOpen(false);

      if (mistakePopupTimerRef.current) clearTimeout(mistakePopupTimerRef.current);
      if (mistakeReminderTimerRef.current) clearTimeout(mistakeReminderTimerRef.current);

      // Znalezienie pasującej wiadomości po ID lub po treści błędu / temacie
      const targetId = m.messageId || m.metadata?.messageId;
      const targetMsg = messages.find((msg) => {
        if (targetId && msg.id === targetId) return true;
        if (msg.text) {
          const cleanDesc = (m.mistakeDescription || '').toLowerCase();
          const cleanTopic = (m.topic || '').toLowerCase();
          const msgLower = msg.text.toLowerCase();
          if (cleanDesc && cleanDesc.length > 5 && msgLower.includes(cleanDesc.slice(0, 30))) return true;
          if (cleanTopic && cleanTopic.length > 3 && msgLower.includes(cleanTopic)) return true;
        }
        return false;
      });

      if (targetMsg) {
        setHighlightedMessageId(targetMsg.id);
        setTimeout(() => {
          const el = document.getElementById(`chat-message-${targetMsg.id}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 220);

        setTimeout(() => {
          setHighlightedMessageId((curr) => (curr === targetMsg.id ? null : curr));
        }, 7000);
      }

      // Po 14 sekundach (kilkunastu sekundach) wyskakuje popup z pytaniem o opanowanie błędu
      mistakePopupTimerRef.current = window.setTimeout(() => {
        setIsMistakePopupOpen(true);
      }, 14000);
    };

    checkFocusedMistake();

    const handleFocusEvent = (e: any) => {
      checkFocusedMistake(e.detail?.mistake);
    };

    window.addEventListener('kerykio_focus_chat_mistake', handleFocusEvent);
    return () => {
      window.removeEventListener('kerykio_focus_chat_mistake', handleFocusEvent);
      if (mistakePopupTimerRef.current) clearTimeout(mistakePopupTimerRef.current);
      if (mistakeReminderTimerRef.current) clearTimeout(mistakeReminderTimerRef.current);
    };
  }, [messages]);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});

  // Modale konfiguracji quizu i fiszek
  const [isQuizConfigOpen, setIsQuizConfigOpen] = useState(false);
  const [quizModalTopic, setQuizModalTopic] = useState('');
  const [quizModalSubject, setQuizModalSubject] = useState('Edukacja');
  const [quizModalSummary, setQuizModalSummary] = useState('');
  const [quizDifficultyModifier, setQuizDifficultyModifier] = useState<'easier' | 'harder' | undefined>(undefined);

  const [isFlashcardConfigOpen, setIsFlashcardConfigOpen] = useState(false);
  const [flashcardModalTopic, setFlashcardModalTopic] = useState('');
  const [flashcardModalSummary, setFlashcardModalSummary] = useState('');

  // Stan menu "Ponów", potwierdzenia feedbacku (👍/👎), odpytywania („Przepytaj mnie”) oraz inteligentnego scrolla
  const [openRegenerateMenuId, setOpenRegenerateMenuId] = useState<string | null>(null);
  const [feedbackSavingId, setFeedbackSavingId] = useState<string | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<{
    msgId: string;
    type: 'up' | 'down';
    error?: string;
    retryRating?: 'up' | 'down' | null;
  } | null>(null);
  const [generatingQuestioningMsgId, setGeneratingQuestioningMsgId] = useState<string | null>(null);
  const [questioningError, setQuestioningError] = useState<{ msgId: string; text: string } | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [stampedFeedback, setStampedFeedback] = useState<{ id: string; type: 'up' | 'down' } | null>(null);
  const isUserScrolledUpRef = useRef<boolean>(false);
  const isScrollingToBottomRef = useRef<boolean>(false);
  const isUserActivelyScrollingRef = useRef<boolean>(false);
  const userScrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAutoScrollTimeRef = useRef<number>(0);
  const [isNewChatHovered, setIsNewChatHovered] = useState(false);
  const [isShareHovered, setIsShareHovered] = useState(false);
  const lastTouchYRef = useRef<number | null>(null);
  const [isShareOpen, setIsShareOpen] = useState(false);
  useOverlayHistorySync('chat_share', isShareOpen, () => setIsShareOpen(false));
  const lastCreatedInteractiveIdRef = useRef<string>('');

  const markUserActivelyScrolling = useCallback(() => {
    isUserActivelyScrollingRef.current = true;
    if (userScrollTimeoutRef.current) {
      clearTimeout(userScrollTimeoutRef.current);
    }
    userScrollTimeoutRef.current = setTimeout(() => {
      isUserActivelyScrollingRef.current = false;
    }, 700);
  }, []);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatMainRef = useRef<HTMLElement>(null);
  const prevMessagesCountRef = useRef<number>(messages.length);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useScrollHistoryRestoration(chatMainRef, 'chat', {
    routeKey: conversationId || 'draft',
    resetOnPush: false,
    onRestoredScroll: () => {
      const el = chatMainRef.current;
      if (!el) return;
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distanceFromBottom > 64) {
        isUserScrolledUpRef.current = true;
        setShowScrollToBottom(true);
      }
    }
  });

  useEffect(() => {
    return networkService.subscribe((online) => setIsOnline(online));
  }, []);

  // Synchronizacja aktywnie czytanego komunikatu TTS z globalnym speechService
  // oraz bezwzględne zatrzymanie odtwarzania głosu po wyjściu z czatu (unmount)
  useEffect(() => {
    setSpeakingMessageId(speechService.getActiveMessageId());
    const unsub = speechService.subscribeActiveMessageId((activeId) => {
      setSpeakingMessageId(activeId);
    });
    return () => {
      unsub();
      speechService.stopSpeaking();
    };
  }, []);

  // Buforowanie głosu TTS w tle (pre-cache) już podczas i zaraz po wygenerowaniu odpowiedzi AI,
  // aby po kliknięciu "Odtwórz" odtwarzanie ruszało natychmiast bez opóźnienia
  const lastPreloadedKeyRef = useRef<string>('');
  useEffect(() => {
    const assistantMessages = messages.filter((m) => m.sender === 'assistant' && m.text && m.text.trim().length > 20);
    if (assistantMessages.length === 0) return;
    const latest = assistantMessages[assistantMessages.length - 1];
    if (!latest?.text) return;

    if (!isLoading) {
      const fullKey = `${latest.id}:done:${latest.text.length}`;
      if (lastPreloadedKeyRef.current !== fullKey) {
        lastPreloadedKeyRef.current = fullKey;
        speechService.preloadMessage(latest.text);
      }
    } else if (latest.text.length >= 35 && /[.!?\n]/.test(latest.text)) {
      const streamKey = `${latest.id}:stream:${Math.floor(latest.text.length / 50)}`;
      if (lastPreloadedKeyRef.current !== streamKey) {
        lastPreloadedKeyRef.current = streamKey;
        speechService.preloadStreamingTurn(latest.text);
      }
    }
  }, [messages, isLoading]);

  // Zamknięcie menu "Ponów" po kliknięciu poza nim
  useEffect(() => {
    if (!openRegenerateMenuId) return;
    const closeMenu = () => setOpenRegenerateMenuId(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, [openRegenerateMenuId]);

  useEffect(() => {
    const loadGoals = () => {
      const active = goalService.getGoals().filter((g) => !g.completed);
      setGoals(active);
    };
    loadGoals();
    return goalService.subscribe(loadGoals);
  }, []);

  const matchingGoals = goals.filter((g) => {
    if (!goalQuery.trim()) return true;
    const q = goalQuery.toLowerCase();
    const matchTitle = (g.title || '').toLowerCase().includes(q);
    const matchSubject = (g.subject || '').toLowerCase().includes(q);
    const matchTopic = (g.topics || []).some((t) => t.toLowerCase().includes(q));
    return matchTitle || matchSubject || matchTopic;
  });

  const selectGoal = (goal: LearningGoal) => {
    setAttachedGoalId(goal.id);
    setShowGoalAutocomplete(false);
    if (textareaRef.current) {
      const cursorPos = textareaRef.current.selectionStart;
      const textBefore = inputText.slice(0, cursorPos);
      const textAfter = inputText.slice(cursorPos);
      const replacedBefore = textBefore.replace(/@([a-zA-Z0-9_\u00C0-\u017F]*)$/, '');
      setInputText(replacedBefore + textAfter);
    }
  };

  const scrollToBottom = useCallback((smooth = true) => {
    isUserScrolledUpRef.current = false;
    isUserActivelyScrollingRef.current = false;
    isScrollingToBottomRef.current = true;
    setShowScrollToBottom(false);
    const el = chatMainRef.current;
    if (el) {
      stopElementScroll(el);
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      if (smooth) {
        el.scrollTo({ top: maxScroll, behavior: 'smooth' });
      } else {
        el.scrollTop = maxScroll;
      }
      syncElementScroll(el);
    }

    setTimeout(() => {
      isScrollingToBottomRef.current = false;
      if (chatMainRef.current) {
        const currentEl = chatMainRef.current;
        const maxScroll = Math.max(0, currentEl.scrollHeight - currentEl.clientHeight);
        if (Math.abs(currentEl.scrollTop - maxScroll) > 1) {
          currentEl.scrollTop = maxScroll;
        }
        syncElementScroll(currentEl);
        setShowScrollToBottom(false);
        isUserScrolledUpRef.current = false;
      }
    }, 450);
  }, []);

  const handleChatScroll = useCallback(() => {
    const el = chatMainRef.current;
    if (!el) return;

    if (isScrollingToBottomRef.current) return;

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    // Gdy użytkownik znajduje się na samym dole (lub w odległości <= 35px), przycisk natychmiast znika
    if (distanceFromBottom <= 35) {
      isUserScrolledUpRef.current = false;
      setShowScrollToBottom(false);
    } else if (distanceFromBottom > 64) {
      isUserScrolledUpRef.current = true;
      setShowScrollToBottom(true);
    }
  }, []);

  const handleChatWheel = useCallback((e: React.WheelEvent<HTMLElement>) => {
    markUserActivelyScrolling();
    const el = chatMainRef.current;
    if (!el) return;

    if (e.deltaY < -1) {
      // Przewijanie w górę
      if (el.scrollHeight - el.scrollTop - el.clientHeight > 35) {
        isUserScrolledUpRef.current = true;
        setShowScrollToBottom(true);
      }
    } else if (e.deltaY > 1) {
      // Przewijanie w dół — jeśli dojeżdżamy do dna, natychmiast ukrywamy przycisk
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distanceFromBottom <= 35) {
        isUserScrolledUpRef.current = false;
        setShowScrollToBottom(false);
      }
    }
  }, [markUserActivelyScrolling]);

  const handleChatTouchStart = useCallback((e: React.TouchEvent<HTMLElement>) => {
    if (e.touches.length === 1) {
      lastTouchYRef.current = e.touches[0].clientY;
    }
  }, []);

  const handleChatTouchMove = useCallback((e: React.TouchEvent<HTMLElement>) => {
    if (e.touches.length !== 1 || lastTouchYRef.current === null) return;
    const currentY = e.touches[0].clientY;
    const deltaY = currentY - lastTouchYRef.current;
    lastTouchYRef.current = currentY;
    markUserActivelyScrolling();
    const el = chatMainRef.current;
    if (!el) return;

    // Przesunięcie palca w dół (deltaY > 2) = przewijanie widoku w górę
    if (deltaY > 2) {
      if (el.scrollHeight - el.scrollTop - el.clientHeight > 35) {
        isUserScrolledUpRef.current = true;
        setShowScrollToBottom(true);
      }
    } else if (deltaY < -2) {
      // Przesunięcie palca w górę = przewijanie widoku w dół
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distanceFromBottom <= 35) {
        isUserScrolledUpRef.current = false;
        setShowScrollToBottom(false);
      }
    }
  }, [markUserActivelyScrolling]);

  // Reset flagi przewinięcia przy zmianie rozmowy
  useEffect(() => {
    isUserScrolledUpRef.current = false;
    isUserActivelyScrollingRef.current = false;
    setShowScrollToBottom(false);
  }, [conversationId]);

  // Inteligentne śledzenie dołu czatu: podąża za generowaną odpowiedzią TYLKO wtedy, gdy użytkownik jest na dole i nie przewinął ręcznie w górę
  useEffect(() => {
    const el = chatMainRef.current;
    if (!el) return;

    const isNewMessageAdded = messages.length !== prevMessagesCountRef.current;
    prevMessagesCountRef.current = messages.length;
    const lastMsg = messages[messages.length - 1];

    // Gdy sam użytkownik właśnie wysłał wiadomość lub dodano kartę interaktywną na żądanie, natychmiast przewiń do samego dołu
    if (isNewMessageAdded && (lastMsg?.sender === 'user' || lastMsg?.interactiveElement)) {
      isUserScrolledUpRef.current = false;
      isUserActivelyScrollingRef.current = false;
      setShowScrollToBottom(false);
      scrollToBottom(true);
      setTimeout(() => scrollToBottom(true), 80);
      setTimeout(() => scrollToBottom(false), 220);
      return;
    }

    // Jeśli użytkownik ręcznie przewinął w górę lub aktywnie scrolluje myszą/dotykiem, NIGDY nie ściągamy go w dół
    if (isUserScrolledUpRef.current || isUserActivelyScrollingRef.current) return;

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom > 64 && !isNewMessageAdded) {
      isUserScrolledUpRef.current = true;
      setShowScrollToBottom(true);
      return;
    }

    if (isLoading && !isNewMessageAdded) {
      // Płynne podążanie za strumieniem z throttlingiem klatek (~48ms)
      // Zapobiega layout thrashingowi, drganiom góra-dół i spadkowi FPS (herców) podczas pisania przez AI
      const now = Date.now();
      if (now - lastAutoScrollTimeRef.current >= 48) {
        lastAutoScrollTimeRef.current = now;
        requestAnimationFrame(() => {
          if (
            chatMainRef.current &&
            !isUserScrolledUpRef.current &&
            !isUserActivelyScrollingRef.current &&
            !isScrollingToBottomRef.current
          ) {
            chatMainRef.current.scrollTop = chatMainRef.current.scrollHeight;
            syncElementScroll(chatMainRef.current);
          }
        });
      }
    } else if (isNewMessageAdded && !isUserScrolledUpRef.current) {
      // Wyłącznie gdy faktycznie DODANO nową wiadomość
      const currentEl = chatMainRef.current;
      if (currentEl) {
        stopElementScroll(currentEl);
        const maxScroll = Math.max(0, currentEl.scrollHeight - currentEl.clientHeight);
        currentEl.scrollTo({ top: maxScroll, behavior: 'smooth' });
        syncElementScroll(currentEl);
      }
    }
  }, [messages, isLoading]);

  const handleConfirmGoal = (intent: ProposedGoalIntent) => {
    try {
      const newGoal = goalService.createGoal({
        title: intent.title,
        category: intent.category,
        targetDate: intent.targetDate,
        subject: intent.subject,
        topics: intent.topics,
        description: intent.description || intent.rawTrigger,
        source: 'chat'
      });
      setAttachedGoalId(newGoal.id);
      setGoalCreatedSuccess(newGoal.title);
      triggerSuccessConfetti();
      soundEffects.play('goalCreated');
      setTimeout(() => {
        setProposedGoal(null);
        setGoalCreatedSuccess(null);
      }, 2800);
    } catch (err) {
      console.error('Błąd tworzenia celu:', err);
      setProposedGoal(null);
    }
  };

  const handleDismissGoal = () => {
    soundEffects.play('click');
    setProposedGoal(null);
    setGoalCreatedSuccess(null);
  };

  const handleFinalSend = (
    text: string,
    attachments: Attachment[],
    goalId: string | null,
    options?: SendMessageOptions
  ) => {
    const attachmentsToSend = attachments.length > 0 ? attachments : undefined;
    const goalToAttach = goalId || undefined;

    setInputText('');
    setSelectedAttachments([]);
    setAttachmentError(null);
    setAttachedGoalId(null);
    setShowGoalAutocomplete(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    if (text) {
      memoryService.detectAndSaveMemoryIntent(text).catch(() => {});
      memoryService.detectAndDeleteMemoryIntent(text).catch(() => {});
      const detectedGoal = parseGoalIntent(text);
      if (detectedGoal) {
        setProposedGoal(detectedGoal);
        setGoalCreatedSuccess(null);
        soundEffects.play('popupOpen');
      }
    }

    soundEffects.play('messageSent');
    speechService.stopSpeaking();

    // Płynny odlot i przylot samolotu: samolot kończy pełną animację odlotu i przylotu nowego samolotu, a dopiero potem przycisk zmienia się w kwadrat stop
    setIsSendFlightActive(true);
    if (flightTimerRef.current) clearTimeout(flightTimerRef.current);
    flightTimerRef.current = setTimeout(() => {
      setIsSendFlightActive(false);
    }, 500);

    // Natychmiastowe zresetowanie flag przewinięcia i płynny zjazd do dołu po wysłaniu wiadomości
    isUserScrolledUpRef.current = false;
    isUserActivelyScrollingRef.current = false;
    setShowScrollToBottom(false);
    scrollToBottom(true);

    onSendMessage(text, attachmentsToSend, goalToAttach, options);

    if (goalToAttach) {
      try {
        goalProgressEngine.recordGoalActivity(
          goalToAttach,
          'chat',
          `Rozmowa w czacie: ${text.slice(0, 50)}`,
          2
        );
      } catch {}
    }
  };

  const handleAnalyzeAttachment = () => {
    if (selectedAttachments.length === 0 || isLoading) return;
    const hasImages = selectedAttachments.some((a) => a.type === 'image');
    const userPrompt = inputText.trim();
    const textToSend =
      userPrompt ||
      (hasImages
        ? selectedAttachments.length > 1
          ? 'Przeanalizuj załączone zdjęcia.'
          : 'Przeanalizuj załączone zdjęcie.'
        : 'Przeanalizuj załączony materiał.');

    const profileContext = [
      profile?.educationLevel ? `Poziom edukacji: ${profile.educationLevel}` : '',
      profile?.grade ? `Klasa/rok: ${profile.grade}` : '',
      profile?.schoolField ? `Kierunek/przedmiot: ${profile.schoolField}` : '',
      profile?.learningStyles && profile.learningStyles.length > 0 ? `Styl uczenia: ${profile.learningStyles.join(', ')}` : '',
      profile?.uniqueStudentId ? `ID profilu: ${profile.uniqueStudentId}` : ''
    ]
      .filter(Boolean)
      .join(', ');

    handleFinalSend(textToSend, selectedAttachments, attachedGoalId, {
      contextOrigin: 'post_response_action',
      hiddenInstruction: [
        'Przeanalizuj załączone materiały (zdjęcie, schemat, zadanie, wykres, notatki lub dokument).',
        'Samodzielnie zidentyfikuj charakter załącznika i zadecyduj o najlepszym sposobie odpowiedzi:',
        '- Jeśli to zadanie lub ćwiczenie: rozwiąż je, wyjaśniając tok rozumowania krok po kroku.',
        '- Jeśli to teoria, wykres lub notatki: podsumuj najważniejsze wnioski i wytłumacz treść intuicyjnie.',
        '- Jeśli to próba rozwiązania przez ucznia: przeanalizuj każdy krok, zweryfikuj poprawność i wskaż ewentualny pierwszy błąd z wyjaśnieniem.',
        profileContext
          ? `Dostosuj styl, poziom trudności, tempo i słownictwo ściśle do profilu ucznia (${profileContext}), nie ujawniając technicznego tekstu tej instrukcji.`
          : 'Odpowiedź sformułuj w sposób przyjazny, zrozumiały i dydaktyczny.'
      ].join('\n\n')
    });
  };

  const handleAnalyzeUrl = () => {
    let trimmed = targetUrl.trim();
    if (!trimmed) return;
    if (!/^https?:\/\//i.test(trimmed)) {
      trimmed = 'https://' + trimmed;
    }
    soundEffects.play('click');
    setAttachedUrlSource({ url: trimmed });
    setTargetUrl('');
    setUrlInputOpen(false);
    setIsPlusMenuOpen(false);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isLoading) return;

    // Bezpośrednie wysłanie podczas nagrywania głosu (łączenie dotychczasowego tekstu z nowym głosem)
    if (isListening) {
      soundEffects.play('click');
      directSendPendingRef.current = true;
      if (voiceIntervalRef.current) {
        clearInterval(voiceIntervalRef.current);
        voiceIntervalRef.current = null;
      }
      setSilenceCountdown(null);
      setIsListening(false);
      setIsTranscribing(true);
      setIsDirectSending(true);

      (async () => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          await new Promise<void>((resolve) => {
            if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') {
              resolve();
              return;
            }
            mediaRecorderRef.current.onstop = () => resolve();
            try { mediaRecorderRef.current.stop(); } catch { resolve(); }
            setTimeout(resolve, 350);
          });
        }

        const flushedSpeech = await speechService.stopAndFlush();
        const spoken = await getAudioTranscription();
        setIsTranscribing(false);
        setIsDirectSending(false);
        directSendPendingRef.current = false;

        const currentTranscript = flushedSpeech.trim() || speechService.getAccumulatedTranscript() || spoken.trim() || currentVoiceTranscriptRef.current.trim();
        currentVoiceTranscriptRef.current = '';
        const existingText = inputText.trim();

        let fullText = existingText;
        if (currentTranscript) {
          if (!fullText) {
            fullText = currentTranscript;
          } else if (!fullText.endsWith(currentTranscript)) {
            fullText = `${fullText} ${currentTranscript}`;
          }
        }

        const effectiveVoiceText = fullText || (attachedUrlSource ? `Przeanalizuj dołączoną stronę: ${attachedUrlSource.url}` : '');
        if (effectiveVoiceText || selectedAttachments.length > 0) {
          handleFinalSend(effectiveVoiceText, selectedAttachments, attachedGoalId, {
            isWebResearchEnabled: isWebResearchEnabled || undefined,
            attachedUrl: attachedUrlSource?.url
          });
          setAttachedUrlSource(null);
        }
      })();
      return;
    }

    const effectiveText = inputText.trim() || (attachedUrlSource ? `Przeanalizuj dołączoną stronę: ${attachedUrlSource.url}` : '');
    if (!effectiveText && selectedAttachments.length === 0) return;
    handleFinalSend(effectiveText, selectedAttachments, attachedGoalId, {
      isWebResearchEnabled: isWebResearchEnabled || undefined,
      attachedUrl: attachedUrlSource?.url
    });
    setAttachedUrlSource(null);
  };

  const handleSaveEdit = (userMsgId: string) => {
    if (!editingText.trim()) return;
    soundEffects.play('click');
    const textToSave = editingText.trim();
    setEditingMessageId(null);
    setEditingText('');
    if (onEditMessage) {
      onEditMessage(userMsgId, textToSave);
    }
  };

  // Automatyczne dopasowanie wysokości pola tekstowego do zawartości (auto-expand)
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      const targetHeight = Math.min(textareaRef.current.scrollHeight, 208);
      textareaRef.current.style.height = `${Math.max(targetHeight, 28)}px`;
    }
  }, [inputText]);

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setInputText(val);
    e.target.style.height = 'auto';
    const targetHeight = Math.min(e.target.scrollHeight, 208);
    e.target.style.height = `${Math.max(targetHeight, 28)}px`;

    const cursorPos = e.target.selectionStart;
    const textBefore = val.slice(0, cursorPos);
    const atMatch = textBefore.match(/@([a-zA-Z0-9_\u00C0-\u017F]*)$/);

    if (atMatch) {
      setGoalQuery(atMatch[1]);
      setShowGoalAutocomplete(true);
      setGoalSelectedIndex(0);
    } else {
      setShowGoalAutocomplete(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showGoalAutocomplete && matchingGoals.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setGoalSelectedIndex((prev) => (prev + 1) % matchingGoals.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setGoalSelectedIndex((prev) => (prev - 1 + matchingGoals.length) % matchingGoals.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        selectGoal(matchingGoals[goalSelectedIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowGoalAutocomplete(false);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const MAX_SINGLE_FILE_BYTES = 25 * 1024 * 1024; // 25 MB

  const optimizeImageAttachment = async (file: File): Promise<{ url: string; size: number }> => {
    return new Promise((resolve) => {
      // Jeśli plik to nie obraz lub jest bardzo mały (< 500 KB), wczytaj standardowo
      if (!file.type.startsWith('image/') || file.size < 500 * 1024) {
        const reader = new FileReader();
        reader.onload = () => resolve({ url: (reader.result as string) || '', size: file.size });
        reader.onerror = () => resolve({ url: '', size: 0 });
        reader.readAsDataURL(file);
        return;
      }

      const reader = new FileReader();
      reader.onload = (e) => {
        const rawDataUrl = (e.target?.result as string) || '';
        const img = new Image();
        img.onload = () => {
          try {
            const maxDim = 2048; // Znakomita czytelność wzorów, wykresów, OCR i pisma ręcznego
            let { width, height } = img;
            if (width > maxDim || height > maxDim) {
              if (width > height) {
                height = Math.round((height * maxDim) / width);
                width = maxDim;
              } else {
                width = Math.round((width * maxDim) / height);
                height = maxDim;
              }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              return resolve({ url: rawDataUrl, size: file.size });
            }
            ctx.drawImage(img, 0, 0, width, height);

            const isPng = file.type === 'image/png';
            const exportMime = isPng && file.size < 2 * 1024 * 1024 ? 'image/png' : 'image/jpeg';
            const optimizedDataUrl = canvas.toDataURL(exportMime, 0.85);
            const approxSize = Math.round((optimizedDataUrl.length * 3) / 4);
            resolve({ url: optimizedDataUrl, size: approxSize });
          } catch {
            resolve({ url: rawDataUrl, size: file.size });
          }
        };
        img.onerror = () => resolve({ url: rawDataUrl, size: file.size });
        img.src = rawDataUrl;
      };
      reader.onerror = () => resolve({ url: '', size: 0 });
      reader.readAsDataURL(file);
    });
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const clipboardData = e.clipboardData;
    if (!clipboardData) return;

    const items = clipboardData.items;
    if (!items) return;

    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }

    if (files.length > 0) {
      e.preventDefault();
      if (selectedAttachments.length + files.length > 5) {
        setAttachmentError('Maksymalna liczba załączników to 5 w jednej wiadomości.');
      } else {
        setAttachmentError(null);
      }

      const availableSlots = Math.max(0, 5 - selectedAttachments.length);
      const filesToProcess = files.slice(0, availableSlots);

      filesToProcess.forEach(async (file) => {
        if (file.size > MAX_SINGLE_FILE_BYTES) {
          setAttachmentError(`Plik „${file.name}” jest zbyt duży (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maksymalny rozmiar załącznika to 25 MB.`);
          return;
        }

        const isImg = file.type.startsWith('image/');
        const processed = await optimizeImageAttachment(file);
        if (!processed.url) return;

        setSelectedAttachments((prev) => {
          if (prev.length >= 5) return prev;
          return [
            ...prev,
            {
              name: file.name && file.name !== 'image.png' ? file.name : (isImg ? `Zrzut ekranu ${new Date().toLocaleTimeString('pl-PL')}.png` : file.name || 'plik'),
              url: processed.url,
              type: isImg ? 'image' : 'file',
              size: processed.size
            }
          ];
        });
      });
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList);
    if (selectedAttachments.length + files.length > 5) {
      setAttachmentError('Maksymalna liczba załączników to 5 w jednej wiadomości.');
    } else {
      setAttachmentError(null);
    }

    const availableSlots = Math.max(0, 5 - selectedAttachments.length);
    const filesToProcess = files.slice(0, availableSlots);

    filesToProcess.forEach(async (file) => {
      if (file.size > MAX_SINGLE_FILE_BYTES) {
        setAttachmentError(`Plik „${file.name}” jest zbyt duży (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maksymalny rozmiar załącznika to 25 MB.`);
        return;
      }

      const isImg = file.type.startsWith('image/');
      const isText =
        file.type.startsWith('text/') ||
        /\.(txt|md|csv|json|py|js|ts|tsx|jsx|html|css|xml|log)$/i.test(file.name);

      if (isText) {
        const textReader = new FileReader();
        textReader.onload = () => {
          const rawText = (textReader.result as string) || '';
          let encodedBase64 = '';
          try {
            encodedBase64 = btoa(unescape(encodeURIComponent(rawText.slice(0, 80000))));
          } catch {}
          setSelectedAttachments((prev) => {
            if (prev.length >= 5) return prev;
            return [
              ...prev,
              {
                name: file.name,
                url: `data:text/plain;charset=utf-8;base64,${encodedBase64}`,
                content: rawText.slice(0, 80000),
                type: 'file',
                size: file.size
              }
            ];
          });
        };
        textReader.readAsText(file);
      } else {
        const processed = await optimizeImageAttachment(file);
        if (!processed.url) return;

        setSelectedAttachments((prev) => {
          if (prev.length >= 5) return prev;
          return [
            ...prev,
            {
              name: file.name,
              url: processed.url,
              type: isImg ? 'image' : 'file',
              size: processed.size
            }
          ];
        });
      }
    });

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const getAudioTranscription = async (): Promise<string> => {
    const webSpeechText = currentVoiceTranscriptRef.current.trim();
    let whisperText = '';

    // Jeśli nagrano próbki dźwiękowe, wykonaj pełną transkrypcję przez Whisper API (nie ucina ostatnich 3 sekund szybkiego mówienia)
    if (audioChunksRef.current.length > 0) {
      try {
        const mimeType = mediaRecorderRef.current?.mimeType || 'audio/webm';
        const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
        if (audioBlob.size > 200) {
          const res = await fetch('/api/speech/transcribe', {
            method: 'POST',
            headers: {
              'Content-Type': mimeType
            },
            body: audioBlob
          });
          if (res.ok) {
            const data = await res.json();
            if (data.text) {
              whisperText = data.text.trim();
            }
          }
        }
      } catch (err) {
        console.warn('Audio transcription error:', err);
      }
    }

    // Wybierz najpełniejszą transkrypcję (Whisper jest dokładniejszy i nie ucina końcówki wypowiedzi)
    if (whisperText && (!webSpeechText || whisperText.length >= webSpeechText.length * 0.8)) {
      return whisperText;
    }
    return webSpeechText || whisperText || '';
  };

  const finishVoiceDictation = async () => {
    if (voiceIntervalRef.current) {
      clearInterval(voiceIntervalRef.current);
      voiceIntervalRef.current = null;
    }
    setSilenceCountdown(null);
    directSendPendingRef.current = false;
    setIsListening(false);
    setIsTranscribing(true);
    setIsDirectSending(false);

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.requestData();
      } catch {}
      await new Promise<void>((resolve) => {
        if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') {
          resolve();
          return;
        }
        mediaRecorderRef.current.onstop = () => resolve();
        try { mediaRecorderRef.current.stop(); } catch { resolve(); }
        setTimeout(resolve, 500);
      });
    }

    const flushedSpeech = await speechService.stopAndFlush();
    const spoken = await getAudioTranscription();
    const finalTranscript = spoken.trim() || flushedSpeech.trim() || speechService.getAccumulatedTranscript() || currentVoiceTranscriptRef.current.trim();

    setIsTranscribing(false);
    if (finalTranscript) {
      setInputText((prev) => {
        const trimmedPrev = prev.trim();
        if (!trimmedPrev) return finalTranscript;
        if (trimmedPrev.endsWith(finalTranscript)) return trimmedPrev;
        return `${trimmedPrev} ${finalTranscript}`;
      });
    }
    currentVoiceTranscriptRef.current = '';
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.style.height = 'auto';
        textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 128)}px`;
      }
    }, 50);
  };

  const handleVoiceToggle = async () => {
    if (isListening) {
      soundEffects.play('click');
      // Kliknięcie kwadratu (STOP): natychmiastowe zatrzymanie i transkrypcja
      finishVoiceDictation();
    } else {
      // 1. Sprawdź, czy mikrofon jest fizycznie wpięty przed włączeniem nagrywania
      const micConnected = await checkMicrophoneDevice();
      if (!micConnected) {
        soundEffects.play('pop');
        setMicError('Nie wykryto mikrofonu. Podłącz mikrofon i spróbuj ponownie.');
        return;
      }

      soundEffects.play('click');
      const now = Date.now();
      currentVoiceTranscriptRef.current = '';
      voiceStartTimeRef.current = now;
      lastSpeechTimeRef.current = now;
      setRecordedSeconds(0);
      setSilenceCountdown(null);

      setIsListening(true);
      setIsTranscribing(false);
      setIsDirectSending(false);
      directSendPendingRef.current = false;

      if (voiceIntervalRef.current) clearInterval(voiceIntervalRef.current);

      // Sprawdzanie limitu 10 minut oraz automatyczne zatrzymanie po 15 sekundach ciągłej ciszy
      voiceIntervalRef.current = window.setInterval(() => {
        const currentTime = Date.now();
        const totalElapsedSec = Math.floor((currentTime - voiceStartTimeRef.current) / 1000);
        setRecordedSeconds(totalElapsedSec);

        // Limit maksymalny: 10 minut (600s)
        if (totalElapsedSec >= 600) {
          finishVoiceDictation();
          return;
        }

        // Automatyczne zatrzymanie po 15 sekundach ciszy (braku głosu)
        const silenceSec = Math.floor((currentTime - lastSpeechTimeRef.current) / 1000);
        if (silenceSec >= 15) {
          finishVoiceDictation();
          return;
        }

        // Ostrzeżenie jeśli cisza trwa od co najmniej 5 sekund
        if (silenceSec >= 5) {
          setSilenceCountdown(15 - silenceSec);
        } else {
          setSilenceCountdown(null);
        }
      }, 500);

      speechService.startListening(
        (transcript) => {
          currentVoiceTranscriptRef.current = transcript;
          lastSpeechTimeRef.current = Date.now();
          setSilenceCountdown(null);
          if (directSendPendingRef.current) {
            directSendPendingRef.current = false;
            setIsTranscribing(false);
            setIsDirectSending(false);
            const currentTranscript = transcript.trim();
            currentVoiceTranscriptRef.current = '';
            const existingText = inputText.trim();
            const fullText = existingText
              ? (currentTranscript && !existingText.endsWith(currentTranscript) ? `${existingText} ${currentTranscript}` : existingText)
              : currentTranscript;
            handleFinalSend(fullText, selectedAttachments, attachedGoalId, {
              isWebResearchEnabled: isWebResearchEnabled || undefined,
              attachedUrl: attachedUrlSource?.url
            });
            setAttachedUrlSource(null);
          }
        },
        (error) => {
          console.warn('Web Speech recognition warning:', error);
          if (error === 'audio-capture' || error === 'not-allowed') {
            setIsListening(false);
            if (voiceIntervalRef.current) {
              clearInterval(voiceIntervalRef.current);
              voiceIntervalRef.current = null;
            }
            if (error === 'audio-capture') {
              setMicError('Nie wykryto mikrofonu. Podłącz mikrofon i spróbuj ponownie.');
            } else {
              setMicError('Brak uprawnień do mikrofonu w przeglądarce.');
            }
          }
        },
        () => {
          // Zakończenie sesji z poziomu przeglądarki - upewnij się, że stan nasłuchu i kropka gasną
          setIsListening(false);
          setIsTranscribing(false);
          if (voiceIntervalRef.current) {
            clearInterval(voiceIntervalRef.current);
            voiceIntervalRef.current = null;
          }
        }
      );
    }
  };

  const handleSpeak = (msgId: string, text: string) => {
    if (speakingMessageId === msgId) {
      speechService.stopSpeaking();
      setSpeakingMessageId(null);
    } else {
      speechService.speak(text, () => setSpeakingMessageId(null), undefined, msgId);
    }
  };

  const toggleCard = (cardId: string) => {
    setFlippedCards((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  };

  const handleSelectQuizOption = (questionId: string, optionIdx: number) => {
    setQuizAnswers((prev) => ({ ...prev, [questionId]: optionIdx }));
  };

  const extractTopic = (text: string, userQuestion?: string): string => {
    if (userQuestion) {
      const cleanQ = userQuestion
        .replace(/^(wytłumacz|wyjaśnij|opowiedz|czym jest|co to jest|jak działa|jak rozwiązać|pomóż mi z|zrób mi|napisz mi)\s+(mi\s+)?(o\s+)?/i, '')
        .replace(/[?!.]+$/, '')
        .trim();
      if (cleanQ.length >= 3 && cleanQ.length <= 60) {
        return cleanQ;
      }
    }
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const clean = line.replace(/^[#*\-•\d\.\s]+/, '').replace(/[*:]+$/, '').trim();
      if (
        clean.length > 4 &&
        clean.length < 60 &&
        !clean.toLowerCase().startsWith('cześć') &&
        !clean.toLowerCase().startsWith('jasne') &&
        !clean.toLowerCase().startsWith('oczywiście')
      ) {
        return clean;
      }
    }
    return text.slice(0, 45).trim();
  };

  const handleRateMessage = async (
    msgId: string,
    currentFeedback: ChatMessage['feedback'],
    clicked: 'up' | 'down',
    e?: React.MouseEvent
  ) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!onMessageFeedback || feedbackSavingId === msgId) return;
    const normalized = currentFeedback === 'like' ? 'up' : currentFeedback === 'dislike' ? 'down' : currentFeedback;
    const nextRating: 'up' | 'down' | null = normalized === clicked ? null : clicked;

    // Animacja stempla (stamp) po kliknięciu łapki z wyrazistym dźwiękiem pop
    if (nextRating) {
      soundEffects.play('pop');
      setStampedFeedback({ id: msgId, type: nextRating });
      setTimeout(() => {
        setStampedFeedback((curr) => (curr?.id === msgId && curr?.type === nextRating ? null : curr));
      }, 550);
    } else {
      soundEffects.play('click');
    }

    setFeedbackSavingId(msgId);
    if (!nextRating) {
      setFeedbackNotice((curr) => (curr?.msgId === msgId ? null : curr));
    }

    // Zamrożenie pozycji scrolla, aby kliknięcie oceny nie powodowało jakiegokolwiek przeskakiwania
    const el = chatMainRef.current;
    const prevScrollTop = el ? el.scrollTop : null;

    try {
      await onMessageFeedback(msgId, nextRating, conversationId);
      if (nextRating) {
        setFeedbackNotice({ msgId, type: nextRating });
        setTimeout(() => {
          setFeedbackNotice((curr) => (curr?.msgId === msgId && !curr.error ? null : curr));
        }, 3200);
      }
    } catch (err: any) {
      setFeedbackNotice({
        msgId,
        type: clicked,
        error: err?.message || 'Nie udało się zapisać oceny.',
        retryRating: nextRating
      });
    } finally {
      setFeedbackSavingId(null);
      if (el && prevScrollTop !== null && Math.abs(el.scrollTop - prevScrollTop) > 2) {
        el.scrollTop = prevScrollTop;
      }
    }
  };

  const handleContextualAction = async (
    action: 'quiz' | 'flashcards' | 'simpler' | 'example' | 'test_me' | 'adapt_profile',
    contextText: string,
    userQuestion?: string,
    sourceMessageId?: string
  ) => {
    if (isLoading || generatingQuestioningMsgId) return;
    soundEffects.play('click');
    const cleanTopic = extractTopic(contextText, userQuestion);
    const profileDetails = [
      profile?.educationLevel ? `Poziom edukacji: ${profile.educationLevel}` : '',
      profile?.grade ? `Klasa/rok: ${profile.grade}` : '',
      profile?.schoolField ? `Profil/kierunek: ${profile.schoolField}` : '',
      profile?.learningStyles && profile.learningStyles.length > 0
        ? `Preferowany styl nauki: ${profile.learningStyles.join(', ')}`
        : '',
      profile?.interests && profile.interests.length > 0
        ? `Zainteresowania ucznia (użyj wyłącznie wtedy, gdy naturalnie pasują jako analogia): ${profile.interests.slice(0, 3).join(', ')}`
        : ''
    ]
      .filter(Boolean)
      .join('\n');

    if (action === 'quiz') {
      setQuizModalTopic(cleanTopic);
      setQuizModalSubject(profile?.schoolField || 'Edukacja');
      setQuizModalSummary(contextText.slice(0, 600));
      setQuizDifficultyModifier(undefined);
      setIsQuizConfigOpen(true);
    } else if (action === 'flashcards') {
      setFlashcardModalTopic(cleanTopic);
      setFlashcardModalSummary(contextText.slice(0, 600));
      setIsFlashcardConfigOpen(true);
    } else if (action === 'simpler') {
      speechService.stopSpeaking();
      await onSendMessage(
        `Wyjaśnij zagadnienie „${cleanTopic}” prościej.`,
        undefined,
        undefined,
        {
          contextOrigin: 'post_response_action',
          hiddenInstruction: [
            `Wyjaśnij wcześniejsze zagadnienie („${cleanTopic}”) znacznie prościej, krok po kroku i bez trudnego żargonu.`,
            'Użyj klarownej, intuicyjnej analogii z życia codziennego. Jeśli występują wzory, zapisz każdy wzór w osobnej linii i wyjaśnij znaczenie każdego symbolu.',
            profileDetails ? `Uwzględnij profil ucznia:\n${profileDetails}` : ''
          ]
            .filter(Boolean)
            .join('\n\n')
        }
      );
    } else if (action === 'example') {
      speechService.stopSpeaking();
      await onSendMessage(
        `Pokaż praktyczne przykłady do tematu „${cleanTopic}”.`,
        undefined,
        undefined,
        {
          contextOrigin: 'post_response_action',
          hiddenInstruction: [
            `Przedstaw 2–3 konkretne, praktyczne przykłady lub zadania rozwiązane krok po kroku ilustrujące temat „${cleanTopic}”.`,
            'Pokaż tok rozumowania na każdym etapie, zapisując wzory i obliczenia czytelnie osobno.',
            profileDetails ? `Dopasuj trudność przykładów do profilu ucznia:\n${profileDetails}` : ''
          ]
            .filter(Boolean)
            .join('\n\n')
        }
      );
    } else if (action === 'adapt_profile') {
      speechService.stopSpeaking();
      await onSendMessage(
        `Dopasuj wyjaśnienie tematu „${cleanTopic}” do mojego profilu nauki.`,
        undefined,
        undefined,
        {
          contextOrigin: 'post_response_action',
          hiddenInstruction: profileDetails
            ? [
                `Przeformułuj i dopasuj wyjaśnienie zagadnienia „${cleanTopic}” bezpośrednio do profilu ucznia:`,
                profileDetails,
                'Zachowaj 100% poprawności merytorycznej z tego przedmiotu, dobierając słownictwo, głębokość szczegółów i tempo tłumaczenia idealnie do wieku/klasy i stylu nauki ucznia. Nie ujawniaj surowych danych technicznych profilu.'
              ].join('\n\n')
            : `Przeformułuj wyjaśnienie zagadnienia „${cleanTopic}” w uniwersalny, przyjazny i uporządkowany sposób (krótka esencja + kroki + przykład). Na samym końcu wspomnij jednym krótkim zdaniem, że uczeń może uzupełnić swój poziom i styl nauki w sekcji Profil, aby dopasowanie było jeszcze dokładniejsze.`
        }
      );
    } else if (action === 'test_me') {
      speechService.stopSpeaking();
      const targetMsgId = sourceMessageId || 'latest';
      setGeneratingQuestioningMsgId(targetMsgId);
      setQuestioningError(null);
      try {
        const generated = await aiService.generateQuestioningSession({
          topic: cleanTopic,
          subject: profile?.schoolField || 'Edukacja',
          conversationContext: contextText,
          userProfile: profile
        });
        const session: InteractiveQuestioningSession = {
          sessionId: `qsession-${Date.now()}`,
          topic: generated.topic,
          subject: generated.subject,
          totalQuestions: generated.totalQuestions,
          totalCount: generated.totalQuestions,
          currentQuestionIndex: 0,
          status: 'in_progress',
          questions: generated.questions,
          answers: {}
        };
        if (onAddInteractiveMessage) {
          onAddInteractiveMessage(
            `Przygotowałem interaktywną sesję odpytywania z tematu **${session.topic}** (${session.totalQuestions} pytań — zamknięte i otwarte). Sprawdźmy Twoje zrozumienie krok po kroku!`,
            {
              type: 'questioning',
              title: session.topic,
              data: session
            },
            conversationId
          );
          soundEffects.play('generationComplete');
        }
      } catch (err: any) {
        setQuestioningError({
          msgId: targetMsgId,
          text: err?.message || 'Nie udało się przygotować sesji odpytywania. Spróbuj ponownie.'
        });
      } finally {
        setGeneratingQuestioningMsgId(null);
      }
    }
  };

  const handleQuizCreated = (quiz: QuizItem) => {
    if (lastCreatedInteractiveIdRef.current === quiz.id) return;
    lastCreatedInteractiveIdRef.current = quiz.id;
    setTimeout(() => {
      if (lastCreatedInteractiveIdRef.current === quiz.id) {
        lastCreatedInteractiveIdRef.current = '';
      }
    }, 2500);

    if (onAddInteractiveMessage) {
      onAddInteractiveMessage(
        `Przygotowałem dla Ciebie interaktywny quiz: **${quiz.title}** (${quiz.questions.length} pytań). Możesz go rozwiązać bezpośrednio poniżej!`,
        {
          type: 'quiz',
          title: quiz.title,
          data: quiz
        },
        conversationId
      );
    }
  };

  const handleDeckCreated = (deck: FlashcardDeck) => {
    if (lastCreatedInteractiveIdRef.current === deck.id) return;
    lastCreatedInteractiveIdRef.current = deck.id;
    setTimeout(() => {
      if (lastCreatedInteractiveIdRef.current === deck.id) {
        lastCreatedInteractiveIdRef.current = '';
      }
    }, 2500);

    if (onAddInteractiveMessage) {
      onAddInteractiveMessage(
        `Przygotowałem dla Ciebie zestaw fiszek: **${deck.title}** (${deck.cards.length} fiszek) w kategorii **${deck.categoryId}**. Możesz uczyć się z nich poniżej!`,
        {
          type: 'flashcards',
          title: deck.title,
          data: deck
        },
        conversationId
      );
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full max-h-full min-h-0 relative overflow-hidden bg-transparent">
      {/* Główny kontener czatu bezpośrednio na całej stronie (bez zewnętrznej karty) */}
      <div className="flex-1 flex flex-col h-full min-h-0 w-full overflow-hidden relative bg-transparent">
        {/* Pływający przycisk menu dla urządzeń mobilnych (jednolity standard) */}
        {onOpenSidebar && (
          <div className="md:hidden absolute top-3 left-3 sm:top-4 sm:left-4 z-30">
            <SidebarMenuButton onClick={onOpenSidebar} />
          </div>
        )}

        {/* Przestrzenne pływające przyciski w rogu czatu (Apple Liquid Glass): 1. Nowy czat 2. Udostępnij czat 3. Znak zapytania '?' */}
        <div className={`absolute top-3 right-3 sm:top-4 sm:right-5 ${isHelpOpen ? 'z-50' : 'z-30'} flex flex-row items-center gap-2 sm:gap-2.5`}>
          {/* 1. Przestrzenny przycisk Nowy czat — chmurka z większym, czytelnym przecinającym plusem */}
          <motion.button
            type="button"
            onMouseEnter={() => setIsNewChatHovered(true)}
            onMouseLeave={() => setIsNewChatHovered(false)}
            onClick={() => {
              onNewChat();
            }}
            className="w-10 h-10 rounded-full flex items-center justify-center smoked-liquid-glass hover:border-indigo-400/50 shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.22),0_8px_22px_-4px_rgba(0,0,0,0.45)] transition-colors cursor-pointer select-none group relative overflow-hidden"
            title="Rozpocznij nowy czat"
            aria-label="Nowy czat"
          >
            <span className="absolute inset-0 rounded-full bg-gradient-to-tr from-indigo-500/0 via-indigo-400/0 to-cyan-400/0 group-hover:from-indigo-500/20 group-hover:via-indigo-400/10 group-hover:to-cyan-400/20 transition-all duration-300 pointer-events-none" />
            <span className="relative flex items-center justify-center text-indigo-300 group-hover:text-white transition-colors duration-200">
              <AnimatedNewChatIcon isHovered={isNewChatHovered} className="w-[21px] h-[21px]" />
            </span>
          </motion.button>

          {/* 2. Przestrzenny przycisk Udostępnij czat — idealnie wycentrowany w okręgu, natychmiastowe rysowanie */}
          <motion.button
            type="button"
            onMouseEnter={() => setIsShareHovered(true)}
            onMouseLeave={() => setIsShareHovered(false)}
            onClick={() => {
              soundEffects.play('click');
              setIsShareOpen(true);
            }}
            className="w-10 h-10 rounded-full flex items-center justify-center smoked-liquid-glass hover:border-sky-400/50 shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.22),0_8px_22px_-4px_rgba(0,0,0,0.45)] transition-colors cursor-pointer select-none group relative overflow-hidden"
            title="Udostępnij czat"
            aria-label="Udostępnij czat"
          >
            <span className="absolute inset-0 rounded-full bg-gradient-to-tr from-sky-500/0 via-sky-400/0 to-cyan-400/0 group-hover:from-sky-500/20 group-hover:via-sky-400/10 group-hover:to-cyan-400/20 transition-all duration-300 pointer-events-none" />
            <span className="relative flex items-center justify-center text-sky-300 group-hover:text-white transition-colors duration-200">
              <AnimatedShareChatIcon isHovered={isShareHovered} className="w-5 h-5" />
            </span>
          </motion.button>

          {/* 3. Przestrzenny przycisk znaku zapytania '?' (Liquid Glass) z ujednoliconym panelem pomocy */}
          <div className="relative" ref={helpDropdownRef}>
            <CleanQuestionMarkBtn
              size="lg"
              isOpen={isHelpOpen}
              onClick={() => {
                soundEffects.play('click');
                setIsHelpOpen((prev) => !prev);
              }}
              title="Jak działa Czat AI?"
            />

            <GlassHelpOverlay
              isOpen={isHelpOpen}
              onClose={() => setIsHelpOpen(false)}
              historyId="chat_help"
              placement="dropdown"
              title="Jak działa Czat AI?"
              subtitle="Aktualne funkcje, narzędzia i skróty asystenta Kerykio Learn"
              badge="Przewodnik asystenta"
              headerIcon={<Sparkles className="w-4 h-4" />}
              headerAccentClassName="bg-indigo-500/20 border-indigo-400/35 text-indigo-300"
              ariaLabel="Przewodnik: Jak działa Czat AI?"
              triggerContainerRef={helpDropdownRef}
              tiles={[
                {
                  id: 'chat-dialog',
                  title: 'Dialog edukacyjny i szybkie dopasowanie',
                  badge: 'Personalizacja',
                  icon: <UserCheck className="w-4 h-4 text-emerald-300" />,
                  description:
                    'Asystent prowadzi wielowątkowy dialog dopasowany do Twojego profilu ucznia. Pod każdą odpowiedzią AI możesz kliknąć „Wyjaśnij prościej”, „Pokaż przykłady” albo „Dopasuj do mojego profilu”.'
                },
                {
                  id: 'chat-math-code',
                  title: 'Wzory matematyczne KaTeX i bloki kodu',
                  badge: 'KaTeX / Kod',
                  icon: <Code className="w-4 h-4 text-sky-300" />,
                  description:
                    'Równania, ułamki i zapisy symboliczne renderują się czytelnie w KaTeX/LaTeX, a fragmenty programistyczne w dedykowanych blokach z podświetlaniem składni i szybkim kopiowaniem.'
                },
                {
                  id: 'chat-interactive',
                  title: '„Przepytaj mnie”, „Stwórz quiz” i „Stwórz fiszki”',
                  badge: 'Ćwiczenia AI',
                  icon: <HelpCircle className="w-4 h-4 text-cyan-300" />,
                  description:
                    'Przyciski bezpośrednio pod odpowiedzią uruchamiają interaktywną sesję odpytywania w czacie z wyjaśnieniami albo generują na podstawie bieżącego tematu quiz lub talię fiszek w module Nauka.'
                },
                {
                  id: 'chat-docs',
                  title: 'Generowanie dokumentów (PDF, DOCX, XLSX, PPTX)',
                  badge: 'Limit: 5 pobrań',
                  icon: <FileText className="w-4 h-4 text-emerald-300" />,
                  description:
                    'Poproś o wygenerowanie materiału do druku, notatki Word, arkusza z obliczeniami lub prezentacji. Dokument wyświetla interaktywny podgląd i przycisk pobierania (limit 5 pobrań na konto).'
                },
                {
                  id: 'chat-charts',
                  title: 'Interaktywne wykresy funkcji i danych',
                  badge: 'SVG / PNG / CSV',
                  icon: <Sparkles className="w-4 h-4 text-indigo-300" />,
                  description:
                    'Przy funkcjach matematycznych lub zestawieniach liczbowych asystent tworzy interaktywny wykres z celownikiem współrzędnych, edycją punktów, trybem pełnoekranowym oraz eksportem do SVG, PNG, CSV i JSON.'
                },
                {
                  id: 'chat-research',
                  title: 'Deep Research i analiza linków URL',
                  badge: 'Menu +',
                  icon: <Globe className="w-4 h-4 text-cyan-300" />,
                  description:
                    'W menu „+” po lewej stronie pola wpisywania włączysz tryb „Deep Research” (wieloźródłowe przeszukiwanie WWW z odnośnikami) albo dodasz adres w „Dołącz stronę / link URL”, aby omówić wybraną stronę.'
                },
                {
                  id: 'chat-voice-files',
                  title: 'Dyktowanie głosowe i załączniki (do 5 plików)',
                  badge: 'Do 25 MB / plik',
                  icon: <Mic className="w-4 h-4 text-indigo-300" />,
                  description:
                    'Ikona mikrofonu w dolnym pasku zamienia mowę na tekst, a menu „+” lub wklejenie ze schowka pozwala dodać do 5 zdjęć i dokumentów (obrazy, PDF, DOCX, TXT do 25 MB każdy) do analizy lub odczytu OCR.'
                },
                {
                  id: 'chat-versions-tts',
                  title: 'Wersje < x/y >, lektor TTS, Ponów i oceny 👍/👎',
                  badge: 'Kontrola treści',
                  icon: <Layers className="w-4 h-4 text-amber-300" />,
                  description:
                    'Strzałki wersji przełączają wygenerowane warianty odpowiedzi, przycisk głośnika odczytuje wiadomość na głos, „Ponów” generuje nową odpowiedź z wybranym stylem, a ikony 👍/👎 zapisują Twoją ocenę.'
                },
                {
                  id: 'chat-goals-export',
                  title: 'Cele (@), pamięć długoterminowa, druk i udostępnianie',
                  badge: 'Pamięć i Eksport',
                  icon: <Printer className="w-4 h-4 text-rose-300" />,
                  description:
                    'Wpisz „@”, aby powiązać pytanie z celem z Planu Nauki, używaj poleceń „Zapamiętaj, że…” / „Usuń z pamięci…”, a przyciskiem w prawym górnym rogu wygenerujesz link udostępniania, Markdown lub wydruk PDF.'
                }
              ] satisfies GlassHelpTileItem[]}
            />
          </div>
        </div>

        {/* Komunikat o braku połączenia (Online-First) */}
        {!isOnline && (
          <div className="mx-3 sm:mx-6 my-2 bg-rose-500/20 border border-rose-500/30 rounded-2xl px-4 py-2 text-xs text-rose-300 flex items-center justify-center space-x-2 z-30">
            <WifiOff className="w-4 h-4" />
            <span>Brak połączenia z internetem. Kerykio Learn wymaga aktywnego połączenia sieciowego.</span>
          </div>
        )}

        {/* Główny obszar wiadomości wewnątrz kontenera (z kontrolą scrollowania podczas generowania) */}
        <main
          ref={chatMainRef}
          onScroll={handleChatScroll}
          onWheel={handleChatWheel}
          onTouchStart={handleChatTouchStart}
          onTouchMove={handleChatTouchMove}
          className="flex-1 overflow-y-auto p-3.5 sm:p-6 pt-14 sm:pt-15 pb-28 sm:pb-32 space-y-5 flex flex-col"
        >
        {messages.length === 0 ? (
          /* Czysty, elegancki stan pusty bez sztucznych promptów i pytań demo */
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 space-y-4 max-w-md mx-auto">
            <div className="w-12 h-12 rounded-2xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shadow-md">
              <Sparkles className="w-6 h-6" />
            </div>

            <div className="space-y-1.5">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                W czym mogę Ci dzisiaj pomóc{profile?.preferredName ? `, ${profile.preferredName}` : ''}?
              </h1>
              <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                Napisz pytanie, opisz problem lub zadanie. Dopasuję odpowiedź do Twoich potrzeb.
              </p>
            </div>
          </div>
        ) : (
          /* Strumień wiadomości rozmowy */
          <div className="max-w-5xl w-full mx-auto space-y-5 flex-1 pb-4">
            {messages.map((m, mIdx) => {
              const isUser = m.sender === 'user';
              const prevUserMsg = messages.slice(0, mIdx).reverse().find((msg) => msg.sender === 'user');
              const userQuestionText = prevUserMsg?.text;

              // Jeśli asystent jeszcze nie zaczął pisać (pusty tekst) i nie ma aktywnych wskaźników pamięci/celów,
              // nie renderuj pustego kwadracika chmurki - zamiast tego najpierw wyświetlają się 3 kropki i dynamiczny status,
              // a chmurka odpowiedzi pojawia się płynnie dopiero z pierwszym napływającym tekstem.
              if (
                !isUser &&
                !m.text?.trim() &&
                !m.interactiveElement &&
                !m.memoryStatus &&
                !m.goalStatus &&
                !m.memorySaved &&
                !m.memoryDeleted &&
                !m.goalDeleted &&
                !m.cancelledByUser
              ) {
                return null;
              }

              return (
                <div
                  key={m.id}
                  id={`chat-message-${m.id}`}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-1`}
                >
                  <div
                    className={`${
                      editingMessageId === m.id
                        ? 'w-full max-w-[96%] sm:max-w-[90%] md:max-w-[85%]'
                        : 'max-w-[92%] sm:max-w-[80%]'
                    } min-w-0 break-words rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 text-xs sm:text-sm leading-relaxed transition-all duration-300 ${
                      highlightedMessageId === m.id
                        ? 'ring-2 ring-rose-500 shadow-2xl shadow-rose-500/50 bg-rose-950/20'
                        : ''
                    } ${
                      isUser
                        ? 'chat-bubble-user rounded-tr-sm sm:rounded-tr-md'
                        : 'chat-bubble-assistant rounded-tl-sm sm:rounded-tl-md'
                    }`}
                  >
                    {/* Załączniki (do 5 załączników) */}
                    {(() => {
                      const msgAtts: Attachment[] = m.attachments || (m.attachment ? [m.attachment] : []);
                      if (msgAtts.length === 0) return null;
                      return (
                        <div className="mb-2.5 flex flex-wrap gap-2.5">
                          {msgAtts.map((att, attIdx) => (
                            <div key={attIdx} className="max-w-full">
                              {att.type === 'image' && att.url ? (
                                <button
                                  type="button"
                                  onClick={() => setPreviewImage({ url: att.url, name: att.name })}
                                  className="relative group rounded-2xl overflow-hidden border border-white/10 hover:border-white/25 shadow-md cursor-zoom-in block transition-all duration-200 max-w-[280px] sm:max-w-[320px]"
                                  title="Kliknij, aby powiększyć zdjęcie"
                                >
                                  <img
                                    src={att.url}
                                    alt={att.name || 'Załącznik graficzny'}
                                    className="w-full max-h-56 sm:max-h-64 object-cover rounded-2xl transition-transform duration-300 group-hover:scale-[1.02]"
                                  />
                                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-between p-2.5 rounded-2xl">
                                    <span className="text-[11px] text-white/90 truncate max-w-[200px] font-medium">
                                      {att.name || 'Zdjęcie'}
                                    </span>
                                    <span className="p-1 rounded-full bg-black/40 text-white backdrop-blur-md">
                                      <ZoomIn className="w-3.5 h-3.5" />
                                    </span>
                                  </div>
                                </button>
                              ) : (
                                <div className="p-2 sm:p-2.5 rounded-2xl bg-white/[0.06] border border-white/10 backdrop-blur-md flex items-center space-x-2.5 max-w-full shadow-sm">
                                  <FileText className="w-5 h-5 text-indigo-400 shrink-0" />
                                  <span className="text-xs truncate font-medium max-w-[180px]">{att.name}</span>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      );
                    })()}

                    {isUser ? (
                      <>
                        {m.attachedGoalId && (
                          <div className="flex items-center space-x-1.5 mb-2.5 px-3 py-1 rounded-full bg-white/[0.12] border border-white/20 backdrop-blur-md text-white text-[11px] font-medium w-fit shadow-[inset_0_1px_1px_rgba(255,255,255,0.25)]">
                            <Target className="w-3.5 h-3.5 text-indigo-200 shrink-0" />
                            <span>Cel: {goalService.getGoal(m.attachedGoalId)?.title || 'Cel edukacyjny'}</span>
                          </div>
                        )}

                        {m.attachedUrl && (
                          <div className="mb-2.5">
                            <a
                              href={m.attachedUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-indigo-500/25 hover:bg-indigo-500/35 border border-indigo-400/40 text-indigo-100 hover:text-white text-xs font-medium transition-all shadow-sm group max-w-full cursor-pointer"
                              title={`Otwórz stronę: ${m.attachedUrl}`}
                            >
                              <LinkIcon className="w-3.5 h-3.5 text-indigo-300 group-hover:text-white shrink-0" />
                              <span className="truncate max-w-[240px] sm:max-w-[360px] font-semibold text-white/95">
                                {m.attachedUrl}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/10 text-indigo-200 font-semibold shrink-0">
                                Dołączony link
                              </span>
                              <ExternalLink className="w-3 h-3 text-indigo-300/80 group-hover:text-white shrink-0" />
                            </a>
                          </div>
                        )}

                        {editingMessageId === m.id ? (
                          <div className="space-y-3 w-full min-w-[280px] sm:min-w-[500px] md:min-w-[650px] max-w-full">
                            <textarea
                              ref={editAreaRef}
                              value={editingText}
                              onChange={(e) => {
                                setEditingText(e.target.value);
                                e.target.style.height = 'auto';
                                const h = Math.min(Math.max(e.target.scrollHeight + 12, 140), 620);
                                e.target.style.height = `${h}px`;
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                  e.preventDefault();
                                  handleSaveEdit(m.id);
                                } else if (e.key === 'Escape') {
                                  setEditingMessageId(null);
                                }
                              }}
                              className="w-full p-4 sm:p-5 rounded-2xl sm:rounded-3xl bg-slate-950/75 border border-indigo-400/40 text-white text-xs sm:text-sm outline-none resize-none min-h-[140px] max-h-[70vh] overflow-y-auto formula-scroll leading-relaxed focus:ring-2 focus:ring-indigo-400/50 shadow-2xl backdrop-blur-2xl"
                              autoFocus
                            />
                            <div className="flex items-center justify-end gap-2.5 pt-1">
                              <button
                                type="button"
                                onClick={() => setEditingMessageId(null)}
                                className="px-4 py-2 rounded-full border border-white/15 smoked-liquid-glass bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
                              >
                                Anuluj
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveEdit(m.id)}
                                disabled={!editingText.trim()}
                                className="px-5 py-2 rounded-full smoked-liquid-glass bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-bold shadow-lg shadow-indigo-950/40 border border-indigo-400/40 transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5 text-white" />
                                <span>Zapisz i odpowiedz na nowo</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="relative">
                            <p className="whitespace-pre-wrap">{m.text.replace(/<!--\s*PLAN_TAG:[^>]*-->/g, '').trim()}</p>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        {/* Wskaźnik trwale zapisanego faktu w pamięci (Liquid Glass) */}
                        {m.memorySaved && (
                          <div className="mb-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-purple-500/15 border border-purple-400/30 text-purple-200 text-xs shadow-sm backdrop-blur-md">
                            <Brain className="w-3.5 h-3.5 text-purple-300 shrink-0" />
                            <span className="font-semibold text-purple-200">Zapisano w pamięci:</span>
                            <span className="italic text-purple-100/90 truncate max-w-[240px] sm:max-w-[420px]">
                              „{m.memorySaved.fact}”
                            </span>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 ml-auto" />
                          </div>
                        )}

                        {/* Wskaźnik trwale usuniętego faktu z pamięci (Liquid Glass) */}
                        {m.memoryDeleted && (
                          <div className="mb-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-200 text-xs shadow-sm backdrop-blur-md">
                            <Trash2 className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                            <span className="font-semibold text-rose-200">
                              {m.memoryDeleted.deletedCount && m.memoryDeleted.deletedCount > 0 ? 'Usunięto z pamięci (z czatu):' : (m.memoryDeleted.blockedNonChatCount ? 'Pamięć chroniona (ręczna):' : 'Pamięć czatu:')}
                            </span>
                            <span className="italic text-rose-100/90 truncate max-w-[240px] sm:max-w-[420px]">
                              „{m.memoryDeleted.fact}”
                            </span>
                            {m.memoryDeleted.deletedCount && m.memoryDeleted.deletedCount > 0 ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 ml-auto" />
                            ) : (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-semibold border border-rose-400/30 ml-auto">
                                Ręczna
                              </span>
                            )}
                          </div>
                        )}

                        {/* Wskaźnik usuniętego celu z czatu (Liquid Glass) */}
                        {m.goalDeleted && (
                          <div className="mb-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-200 text-xs shadow-sm backdrop-blur-md">
                            <Target className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                            <span className="font-semibold text-amber-200">
                              {m.goalDeleted.deletedCount && m.goalDeleted.deletedCount > 0 ? 'Usunięto cel z czatu:' : (m.goalDeleted.blockedNonChatCount ? 'Cel chroniony (ręczny):' : 'Cele:')}
                            </span>
                            <span className="italic text-amber-100/90 truncate max-w-[240px] sm:max-w-[420px]">
                              „{m.goalDeleted.goalTitle}”
                            </span>
                            {m.goalDeleted.deletedCount && m.goalDeleted.deletedCount > 0 ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 ml-auto" />
                            ) : (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold border border-amber-400/30 ml-auto">
                                Ręczny
                              </span>
                            )}
                          </div>
                        )}

                        {/* Animowany stan zapisywania w trakcie trwania akcji */}
                        {m.memoryStatus === 'saving' && !m.text && (
                          <div className="py-2.5 px-1 animate-fadeIn">
                            <div className="flex items-center space-x-3">
                              <div className="relative flex items-center justify-center shrink-0">
                                <span className="absolute -inset-1 rounded-full bg-purple-500/30 animate-ping" />
                                <div className="w-8 h-8 rounded-xl bg-purple-500/20 border border-purple-400/40 flex items-center justify-center text-purple-300 shadow-md">
                                  <Brain className="w-4 h-4 animate-pulse" />
                                </div>
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center space-x-1.5 text-sm font-semibold text-purple-200">
                                  <span>Zapisuję w pamięci długoterminowej</span>
                                  <span className="inline-flex items-center space-x-1 pl-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                                    <span className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                                    <span className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                                  </span>
                                </div>
                                {m.memoryFact && (
                                  <p className="text-xs text-purple-300/80 italic mt-0.5 truncate max-w-sm">
                                    „{m.memoryFact}”
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Animowany stan usuwania w trakcie trwania akcji */}
                        {m.memoryStatus === 'deleting' && !m.text && (
                          <div className="py-2.5 px-1 animate-fadeIn">
                            <div className="flex items-center space-x-3">
                              <div className="relative flex items-center justify-center shrink-0">
                                <span className="absolute -inset-1 rounded-full bg-rose-500/30 animate-ping" />
                                <div className="w-8 h-8 rounded-xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center text-rose-300 shadow-md">
                                  <Trash2 className="w-4 h-4 animate-pulse" />
                                </div>
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center space-x-1.5 text-sm font-semibold text-rose-200">
                                  <span>Usuwam z pamięci długoterminowej</span>
                                  <span className="inline-flex items-center space-x-1 pl-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                                  </span>
                                </div>
                                {m.memoryFact && (
                                  <p className="text-xs text-rose-300/80 italic mt-0.5 truncate max-w-sm">
                                    „{m.memoryFact}”
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Animowany stan usuwania celu z czatu w trakcie trwania akcji */}
                        {m.goalStatus === 'deleting' && !m.text && (
                          <div className="py-2.5 px-1 animate-fadeIn">
                            <div className="flex items-center space-x-3">
                              <div className="relative flex items-center justify-center shrink-0">
                                <span className="absolute -inset-1 rounded-full bg-amber-500/30 animate-ping" />
                                <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shadow-md">
                                  <Target className="w-4 h-4 animate-pulse" />
                                </div>
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center space-x-1.5 text-sm font-semibold text-amber-200">
                                  <span>Usuwam cel z czatu</span>
                                  <span className="inline-flex items-center space-x-1 pl-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                                  </span>
                                </div>
                                {m.goalTitle && (
                                  <p className="text-xs text-amber-300/80 italic mt-0.5 truncate max-w-sm">
                                    „{m.goalTitle}”
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Potwierdzenie zapisu tuż przed rozpoczęciem strumieniowania odpowiedzi */}
                        {m.memoryStatus === 'saved' && !m.text && (
                          <div className="py-2 px-1 flex items-center space-x-2.5 text-emerald-300 animate-fadeIn">
                            <div className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
                              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                            </div>
                            <span className="text-sm font-semibold">Zapisano w pamięci! Odpowiadam...</span>
                          </div>
                        )}

                        {/* Potwierdzenie usunięcia z pamięci tuż przed rozpoczęciem strumieniowania odpowiedzi */}
                        {m.memoryStatus === 'deleted' && !m.text && (
                          <div className="py-2 px-1 flex items-center space-x-2.5 text-rose-300 animate-fadeIn">
                            <div className="w-7 h-7 rounded-lg bg-rose-500/20 border border-rose-400/40 flex items-center justify-center shrink-0">
                              <CheckCircle2 className="w-4 h-4 text-rose-400" />
                            </div>
                            <span className="text-sm font-semibold">Usunięto z pamięci! Odpowiadam...</span>
                          </div>
                        )}

                        {/* Potwierdzenie usunięcia celu tuż przed rozpoczęciem strumieniowania odpowiedzi */}
                        {m.goalStatus === 'deleted' && !m.text && (
                          <div className="py-2 px-1 flex items-center space-x-2.5 text-amber-300 animate-fadeIn">
                            <div className="w-7 h-7 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                              <CheckCircle2 className="w-4 h-4 text-amber-400" />
                            </div>
                            <span className="text-sm font-semibold">Usunięto cel z czatu! Odpowiadam...</span>
                          </div>
                        )}

                        {m.text && (
                          <AiMessageRenderer
                            content={m.text}
                            isStreaming={isLoading && (m.id === messages[messages.length - 1]?.id || !m.text)}
                          />
                        )}
                      </>
                    )}

                    {/* Interaktywne Fiszki */}
                    {m.interactiveElement?.type === 'flashcards' && (
                      <div className="mt-4 pt-3 border-t border-subtle">
                        <Suspense fallback={null}>
                          {m.interactiveElement.data?.id ? (
                            <InteractiveFlashcardPlayer
                              deckId={m.interactiveElement.data.id}
                              title={m.interactiveElement.title}
                            />
                          ) : Array.isArray(m.interactiveElement.data) ? (
                            <InteractiveFlashcardPlayer
                              initialCards={m.interactiveElement.data}
                              title={m.interactiveElement.title}
                            />
                          ) : null}
                        </Suspense>
                      </div>
                    )}

                    {/* Interaktywny Quiz */}
                    {m.interactiveElement?.type === 'quiz' && (
                      <div className="mt-4 pt-3 border-t border-subtle">
                        {m.interactiveElement.data?.id ? (
                          <Suspense fallback={null}>
                            <InteractiveQuizPlayer
                              quizId={m.interactiveElement.data.id}
                              isEmbedded={true}
                              onOpenConfig={(top, subj, diff) => {
                                setQuizModalTopic(top);
                                setQuizModalSubject(subj);
                                setQuizDifficultyModifier(diff);
                                setIsQuizConfigOpen(true);
                              }}
                            />
                          </Suspense>
                        ) : Array.isArray(m.interactiveElement.data) ? (
                          <div className="space-y-3">
                            <span className="text-xs font-semibold text-purple-400 flex items-center space-x-1.5">
                              <HelpCircle className="w-3.5 h-3.5" />
                              <span>{m.interactiveElement.title}</span>
                            </span>
                            {m.interactiveElement.data.map((q: any) => {
                              const selected = quizAnswers[q.id];
                              const hasAnswered = selected !== undefined;
                              return (
                                <div key={q.id} className="space-y-2 text-xs">
                                  <p className="font-semibold text-[var(--text-primary)]">{q.question}</p>
                                  <div className="space-y-1.5">
                                    {q.options?.map((opt: string, optIdx: number) => {
                                      let btnClass = 'liquid-glass border-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)]';
                                      if (hasAnswered) {
                                        if (optIdx === q.correctIndex) {
                                          btnClass = 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 font-semibold';
                                        } else if (selected === optIdx) {
                                          btnClass = 'bg-rose-500/20 border-rose-500/50 text-rose-300';
                                        }
                                      }
                                      return (
                                        <button
                                          key={optIdx}
                                          onClick={() => handleSelectQuizOption(q.id, optIdx)}
                                          disabled={hasAnswered}
                                          className={`w-full text-left px-4 py-2.5 rounded-full border text-xs transition-all flex items-center justify-between ${btnClass}`}
                                        >
                                          <span>{opt}</span>
                                          {hasAnswered && optIdx === q.correctIndex && (
                                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                          )}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  {hasAnswered && (
                                    <p className="text-[11px] text-[var(--text-secondary)] pt-1">
                                      {q.explanation}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    )}

                    {/* Interaktywna sesja „Przepytaj mnie” */}
                    {m.interactiveElement?.type === 'questioning' && m.interactiveElement.data && (
                      <div className="mt-4 pt-3 border-t border-subtle">
                        <QuestioningSessionCard
                          session={m.interactiveElement.data as InteractiveQuestioningSession}
                          profile={profile}
                          onAddXP={onAddXP}
                          onUpdateSession={(updatedSession) => {
                            onUpdateInteractiveMessage?.(m.id, {
                              type: 'questioning',
                              title: updatedSession.topic,
                              data: updatedSession
                            });
                          }}
                          onAskFollowUpInChat={(topicName, weakTopics) => {
                            onSendMessage(
                              `Pomóż mi powtórzyć zagadnienia, które sprawiły mi trudność w temacie „${topicName}”.`,
                              undefined,
                              undefined,
                              {
                                contextOrigin: 'post_response_action',
                                hiddenInstruction: `Użytkownik ukończył interaktywne odpytywanie z tematu „${topicName}”. Obszary wymagające powtórki: ${weakTopics.join('; ')}. Wyjaśnij te zagadnienia krok po kroku na prostym przykładzie.`
                              }
                            );
                          }}
                        />
                      </div>
                    )}

                    {/* Status anulowania / zatrzymania odpowiedzi przez użytkownika */}
                    {!isUser && m.cancelledByUser && (
                      <div className="mt-2.5 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full smoked-liquid-glass border-amber-400/30 text-amber-200 text-[11px] font-medium">
                        <Ban className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        <span>Wiadomość zatrzymana — anulowano z powodu decyzji użytkownika</span>
                      </div>
                    )}
                  </div>

                  {/* Pasek narzędzi pod wiadomością: Czas, Nawigacja wersji/edycji < x/x >, Odtwórz/Zatrzymaj, Ponów (lista stylów) oraz Ocena 👍/👎 */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-muted)] px-1 pt-0.5">
                    <span className="px-1">{m.timestamp}</span>

                    {/* Nawigacja po edycjach pytania użytkownika < x/x > (podmienia odpowiedź pod spodem) */}
                    {isUser && m.editBranches && m.editBranches.length > 1 && (
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full smoked-liquid-glass text-[11px] text-slate-200 font-semibold select-none">
                        <button
                          type="button"
                          disabled={(m.currentBranchIndex ?? m.editBranches.length - 1) <= 0 || isLoading}
                          onClick={() =>
                            onSwitchUserBranch?.(
                              m.id,
                              Math.max(0, (m.currentBranchIndex ?? m.editBranches!.length - 1) - 1)
                            )
                          }
                          className="p-0.5 rounded-full hover:bg-white/10 disabled:opacity-35 transition-colors cursor-pointer"
                          title="Poprzednia edycja wiadomości"
                        >
                          <ChevronLeft className="w-3 h-3" />
                        </button>
                        <span className="px-1 font-mono text-[10px] text-indigo-200">
                          {(m.currentBranchIndex ?? m.editBranches.length - 1) + 1}/{m.editBranches.length}
                        </span>
                        <button
                          type="button"
                          disabled={
                            (m.currentBranchIndex ?? m.editBranches.length - 1) >= m.editBranches.length - 1 ||
                            isLoading
                          }
                          onClick={() =>
                            onSwitchUserBranch?.(
                              m.id,
                              Math.min(
                                m.editBranches!.length - 1,
                                (m.currentBranchIndex ?? m.editBranches!.length - 1) + 1
                              )
                            )
                          }
                          className="p-0.5 rounded-full hover:bg-white/10 disabled:opacity-35 transition-colors cursor-pointer"
                          title="Następna edycja wiadomości"
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    {/* Przycisk Edytuj umieszczony pod wiadomością użytkownika */}
                    {isUser && onEditMessage && editingMessageId !== m.id && (
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('click');
                          setEditingMessageId(m.id);
                          setEditingText(m.text);
                        }}
                        className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full liquid-glass-button text-[11px] font-medium text-slate-300 hover:text-white transition-all cursor-pointer"
                        title="Edytuj pytanie i odpowiedz na nowo"
                      >
                        <Edit2 className="w-3 h-3 text-indigo-300" />
                        <span>Edytuj</span>
                      </button>
                    )}

                    {/* Przycisk Kopiuj treść wiadomości użytkownika (w idealnym kółku w rozmiarze like) */}
                    {isUser && editingMessageId !== m.id && (
                      <button
                        type="button"
                        onClick={() => {
                          const cleanText = m.text.replace(/<!--\s*PLAN_TAG:[^>]*-->/g, '').trim();
                          navigator.clipboard.writeText(cleanText);
                          setCopiedMessageId(m.id);
                          soundEffects.play('pop');
                          setTimeout(() => {
                            setCopiedMessageId((prev) => (prev === m.id ? null : prev));
                          }, 2000);
                        }}
                        className="relative w-7 h-7 inline-flex items-center justify-center p-1.5 rounded-full border border-subtle liquid-glass-button text-[var(--text-muted)] hover:text-white transition-all cursor-pointer hover:scale-110 active:scale-90"
                        title={copiedMessageId === m.id ? 'Skopiowano treść!' : 'Kopiuj treść wiadomości'}
                        aria-label="Kopiuj treść wiadomości"
                      >
                        {copiedMessageId === m.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-indigo-300 hover:text-white" />
                        )}
                      </button>
                    )}

                    {/* Nawigacja po wygenerowanych wersjach odpowiedzi AI < x/x > */}
                    {!isUser && m.versions && m.versions.length > 1 && (
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full smoked-liquid-glass text-[11px] text-slate-200 font-semibold select-none">
                        <button
                          type="button"
                          disabled={(m.currentVersionIndex ?? m.versions.length - 1) <= 0 || isLoading}
                          onClick={() =>
                            onSwitchMessageVersion?.(
                              m.id,
                              Math.max(0, (m.currentVersionIndex ?? m.versions!.length - 1) - 1)
                            )
                          }
                          className="p-0.5 rounded-full hover:bg-white/10 disabled:opacity-35 transition-colors cursor-pointer"
                          title="Poprzednia wersja odpowiedzi"
                        >
                          <ChevronLeft className="w-3 h-3" />
                        </button>
                        <span className="px-1 font-mono text-[10px] text-indigo-200">
                          {(m.currentVersionIndex ?? m.versions.length - 1) + 1}/{m.versions.length}
                        </span>
                        <button
                          type="button"
                          disabled={
                            (m.currentVersionIndex ?? m.versions.length - 1) >= m.versions.length - 1 ||
                            isLoading
                          }
                          onClick={() =>
                            onSwitchMessageVersion?.(
                              m.id,
                              Math.min(
                                m.versions!.length - 1,
                                (m.currentVersionIndex ?? m.versions!.length - 1) + 1
                              )
                            )
                          }
                          className="p-0.5 rounded-full hover:bg-white/10 disabled:opacity-35 transition-colors cursor-pointer"
                          title="Następna wersja odpowiedzi"
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                        {m.regenerateStyle && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/25">
                            {m.regenerateStyle}
                          </span>
                        )}
                      </div>
                    )}

                    {!isUser && m.text && (
                      <>
                        {/* Przycisk Odtwórz / Zatrzymaj w kształcie kapsułki */}
                        <button
                          type="button"
                          onClick={() => handleSpeak(m.id, m.text)}
                          onMouseEnter={() => speechService.preloadMessage(m.text)}
                          onFocus={() => speechService.preloadMessage(m.text)}
                          className={`inline-flex items-center space-x-1.5 px-3 py-1 rounded-full border text-[11px] font-medium transition-all cursor-pointer ${
                            speakingMessageId === m.id
                              ? 'bg-rose-500/20 border-rose-400/40 text-rose-200 shadow-sm'
                              : 'liquid-glass-button text-slate-300 hover:text-white'
                          }`}
                          title={speakingMessageId === m.id ? 'Zatrzymaj czytanie' : 'Odtwórz naturalnym głosem'}
                          aria-label={speakingMessageId === m.id ? 'Zatrzymaj czytanie' : 'Odtwórz wiadomość na głos'}
                        >
                          {speakingMessageId === m.id ? (
                            <>
                              <VolumeX className="w-3.5 h-3.5 text-rose-400 animate-pulse" />
                              <span>Zatrzymaj</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3.5 h-3.5 text-indigo-300" />
                              <span>Odtwórz</span>
                            </>
                          )}
                        </button>

                        {/* Przycisk Ponów z rozwijaną listą stylów odpowiedzi (ukryty dla generowanych quizów i fiszek) */}
                        {onRegenerateMessage && !m.interactiveElement && (
                          <div className="relative">
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={(e) => {
                                e.stopPropagation();
                                soundEffects.play('click');
                                setOpenRegenerateMenuId((prev) => (prev === m.id ? null : m.id));
                              }}
                              className="inline-flex items-center space-x-1 px-3 py-1 rounded-full liquid-glass-button text-[11px] font-medium text-slate-300 hover:text-white transition-all cursor-pointer disabled:opacity-45"
                              title="Ponów lub zmień styl odpowiedzi"
                            >
                              <RotateCcw className="w-3 h-3 text-sky-300" />
                              <span>Ponów</span>
                              <ChevronDown className="w-3 h-3 opacity-75" />
                            </button>

                            <AnimatePresence>
                              {openRegenerateMenuId === m.id && (
                                <motion.div
                                  initial={{ opacity: 0, y: 6, scale: 0.95 }}
                                  animate={{ opacity: 1, y: 0, scale: 1 }}
                                  exit={{ opacity: 0, y: 4, scale: 0.95 }}
                                  transition={{ duration: 0.16 }}
                                  onClick={(e) => e.stopPropagation()}
                                  className="absolute left-0 bottom-full mb-1.5 w-52 p-1.5 rounded-2xl smoked-liquid-glass popover-liquid-glass-strong shadow-2xl z-40 space-y-0.5 text-xs"
                                >
                                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-white/10 mb-1">
                                    Wybierz styl odpowiedzi
                                  </div>
                                  {(
                                    [
                                      { key: 'default', label: 'Ponów odpowiedź', desc: 'Świeże podejście' },
                                      { key: 'shorter', label: 'Krócej', desc: 'Zwięźle i konkretnie' },
                                      { key: 'longer', label: 'Dłużej', desc: 'Szczegółowe rozwinięcie' },
                                      { key: 'simpler', label: 'Prościej', desc: 'Z prostą analogią' },
                                      { key: 'professional', label: 'Profesjonalniej', desc: 'Formalny styl ekspercki' },
                                      { key: 'scientific', label: 'Naukowo', desc: 'Ścisły zapis akademicki' }
                                    ] as Array<{ key: RegenerateStyleKey; label: string; desc: string }>
                                  ).map((opt) => (
                                    <button
                                      key={opt.key}
                                      type="button"
                                      onClick={() => {
                                        speechService.stopSpeaking();
                                        setSpeakingMessageId(null);
                                        setOpenRegenerateMenuId(null);
                                        onRegenerateMessage(m.id, opt.key);
                                      }}
                                      className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-white/[0.08] text-slate-200 hover:text-white transition-colors flex items-center justify-between gap-2 cursor-pointer"
                                    >
                                      <span className="font-semibold text-[11px]">{opt.label}</span>
                                      <span className="text-[9px] text-slate-400 truncate">{opt.desc}</span>
                                    </button>
                                  ))}
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        )}

                        {/* Przycisk Kopiuj treść odpowiedzi AI (w idealnym kółku w rozmiarze like) */}
                        <button
                          type="button"
                          onClick={() => {
                            const cleanText = m.text.replace(/<!--\s*PLAN_TAG:[^>]*-->/g, '').trim();
                            navigator.clipboard.writeText(cleanText);
                            setCopiedMessageId(m.id);
                            soundEffects.play('pop');
                            setTimeout(() => {
                              setCopiedMessageId((prev) => (prev === m.id ? null : prev));
                            }, 2000);
                          }}
                          className="relative w-7 h-7 inline-flex items-center justify-center p-1.5 rounded-full border border-subtle liquid-glass-button text-[var(--text-muted)] hover:text-white transition-all cursor-pointer hover:scale-110 active:scale-90"
                          title={copiedMessageId === m.id ? 'Skopiowano odpowiedź!' : 'Kopiuj odpowiedź'}
                          aria-label="Kopiuj odpowiedź"
                        >
                          {copiedMessageId === m.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-indigo-300 hover:text-white" />
                          )}
                        </button>

                        {/* Przyciski oceny odpowiedzi 👍 / 👎 z wyrazistą animacją stempla (stamp), uderzeniem i falą uderzeniową */}
                        <div className="inline-flex items-center gap-1.5" role="group" aria-label="Ocena odpowiedzi AI">
                          {(() => {
                            const isStampedUp = stampedFeedback?.id === m.id && stampedFeedback?.type === 'up';
                            const isStampedDown = stampedFeedback?.id === m.id && stampedFeedback?.type === 'down';

                            return (
                              <>
                                <motion.button
                                  type="button"
                                  disabled={feedbackSavingId === m.id}
                                  whileHover={isStampedUp ? undefined : { scale: 1.12 }}
                                  whileTap={isStampedUp ? undefined : { scale: 0.88 }}
                                  animate={
                                    isStampedUp
                                      ? {
                                          scale: [1, 1.55, 0.86, 1.1, 1],
                                          rotate: [0, -16, 3, -1, 0],
                                          boxShadow: [
                                            '0 0 0 0px rgba(52, 211, 153, 0)',
                                            '0 12px 24px -4px rgba(16, 185, 129, 0.45)',
                                            '0 0 0 8px rgba(52, 211, 153, 0.35)',
                                            '0 0 0 14px rgba(52, 211, 153, 0)',
                                            '0 2px 8px rgba(0, 0, 0, 0.25)'
                                          ]
                                        }
                                      : m.feedback === 'up'
                                      ? { scale: 1, rotate: 0 }
                                      : { scale: 1, rotate: 0 }
                                  }
                                  transition={
                                    isStampedUp
                                      ? {
                                          duration: 0.46,
                                          times: [0, 0.28, 0.58, 0.8, 1],
                                          ease: [0.22, 1, 0.36, 1]
                                        }
                                      : { duration: 0.2 }
                                  }
                                  onClick={(e) => handleRateMessage(m.id, m.feedback, 'up', e)}
                                  aria-pressed={m.feedback === 'up'}
                                  className={`relative w-7 h-7 inline-flex items-center justify-center p-1.5 rounded-full border transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 disabled:opacity-50 ${
                                    m.feedback === 'up'
                                      ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200 font-semibold shadow-[0_0_14px_rgba(52,211,153,0.3)]'
                                      : 'liquid-glass-button border-subtle text-[var(--text-muted)] hover:text-emerald-300 hover:border-emerald-400/40'
                                  }`}
                                  title={m.feedback === 'up' ? 'Usuń pozytywną ocenę' : 'Pomocna odpowiedź'}
                                  aria-label={m.feedback === 'up' ? 'Oceniono pozytywnie — kliknij, aby cofnąć' : 'Oceń odpowiedź pozytywnie'}
                                >
                                  {isStampedUp && (
                                    <motion.span
                                      initial={{ scale: 0.8, opacity: 1 }}
                                      animate={{ scale: 2.2, opacity: 0 }}
                                      transition={{ duration: 0.48, ease: 'easeOut' }}
                                      className="absolute inset-0 rounded-full border-2 border-emerald-400 pointer-events-none"
                                    />
                                  )}
                                  <ThumbsUp className={`w-3.5 h-3.5 ${m.feedback === 'up' ? 'fill-emerald-400/30' : ''}`} />
                                </motion.button>

                                <motion.button
                                  type="button"
                                  disabled={feedbackSavingId === m.id}
                                  whileHover={isStampedDown ? undefined : { scale: 1.12 }}
                                  whileTap={isStampedDown ? undefined : { scale: 0.88 }}
                                  animate={
                                    isStampedDown
                                      ? {
                                          scale: [1, 1.55, 0.86, 1.1, 1],
                                          rotate: [0, 16, -3, 1, 0],
                                          boxShadow: [
                                            '0 0 0 0px rgba(245, 158, 11, 0)',
                                            '0 12px 24px -4px rgba(245, 158, 11, 0.45)',
                                            '0 0 0 8px rgba(245, 158, 11, 0.35)',
                                            '0 0 0 14px rgba(245, 158, 11, 0)',
                                            '0 2px 8px rgba(0, 0, 0, 0.25)'
                                          ]
                                        }
                                      : m.feedback === 'down'
                                      ? { scale: 1, rotate: 0 }
                                      : { scale: 1, rotate: 0 }
                                  }
                                  transition={
                                    isStampedDown
                                      ? {
                                          duration: 0.46,
                                          times: [0, 0.28, 0.58, 0.8, 1],
                                          ease: [0.22, 1, 0.36, 1]
                                        }
                                      : { duration: 0.2 }
                                  }
                                  onClick={(e) => handleRateMessage(m.id, m.feedback, 'down', e)}
                                  aria-pressed={m.feedback === 'down'}
                                  className={`relative w-7 h-7 inline-flex items-center justify-center p-1.5 rounded-full border transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 disabled:opacity-50 ${
                                    m.feedback === 'down'
                                      ? 'bg-amber-500/25 border-amber-400/60 text-amber-200 font-semibold shadow-[0_0_14px_rgba(245,158,11,0.3)]'
                                      : 'liquid-glass-button border-subtle text-[var(--text-muted)] hover:text-amber-300 hover:border-amber-400/40'
                                  }`}
                                  title={m.feedback === 'down' ? 'Usuń negatywną ocenę' : 'Odpowiedź wymaga poprawy'}
                                  aria-label={m.feedback === 'down' ? 'Oceniono negatywnie — kliknij, aby cofnąć' : 'Oceń odpowiedź negatywnie'}
                                >
                                  {isStampedDown && (
                                    <motion.span
                                      initial={{ scale: 0.8, opacity: 1 }}
                                      animate={{ scale: 2.2, opacity: 0 }}
                                      transition={{ duration: 0.48, ease: 'easeOut' }}
                                      className="absolute inset-0 rounded-full border-2 border-amber-400 pointer-events-none"
                                    />
                                  )}
                                  <ThumbsDown className={`w-3.5 h-3.5 ${m.feedback === 'down' ? 'fill-amber-400/30' : ''}`} />
                                </motion.button>
                              </>
                            );
                          })()}
                        </div>

                        {feedbackNotice?.msgId === m.id && (
                          <span
                            role="status"
                            className={`inline-flex items-center gap-1.5 text-[10px] px-2.5 py-0.5 rounded-full animate-fadeIn font-medium border ${
                              feedbackNotice.error
                                ? 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                                : feedbackNotice.type === 'up'
                                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                                : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                            }`}
                          >
                            {feedbackNotice.error ? (
                              <>
                                <AlertCircle className="w-3 h-3 shrink-0" />
                                <span>{feedbackNotice.error}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleRateMessage(
                                      m.id,
                                      m.feedback,
                                      feedbackNotice.type
                                    )
                                  }
                                  className="underline font-bold ml-1 cursor-pointer hover:text-white"
                                >
                                  Ponów
                                </button>
                              </>
                            ) : (
                              <span>Dziękujemy za ocenę!</span>
                            )}
                          </span>
                        )}
                      </>
                    )}
                  </div>

                  {/* Błąd generowania sesji „Przepytaj mnie” z możliwością ponowienia */}
                  {!isUser && questioningError?.msgId === m.id && (
                    <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-[11px]">
                      <AlertCircle className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                      <span>{questioningError.text}</span>
                      <button
                        type="button"
                        onClick={() => handleContextualAction('test_me', m.text, userQuestionText, m.id)}
                        className="underline font-semibold hover:text-white cursor-pointer"
                      >
                        Spróbuj ponownie
                      </button>
                    </div>
                  )}

                  {/* Przyciski działań po odpowiedzi (bez widocznych technicznych promptów ani ID w czacie) */}
                  {!isUser && m.text.length > 25 && !isLoading && !m.interactiveElement && (
                    <div className="flex flex-wrap gap-1.5 sm:gap-2 pt-2">
                      <motion.button
                        type="button"
                        onClick={() => handleContextualAction('simpler', m.text, userQuestionText, m.id)}
                        className="px-3 sm:px-3.5 py-1.5 rounded-full smoked-liquid-glass hover:border-emerald-400/45 text-[var(--text-primary)] hover:text-emerald-300 text-[11px] font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer group"
                        title="Wyjaśnij to zagadnienie prostszym językiem"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-emerald-400 group-hover:rotate-12 transition-transform shrink-0" />
                        <span>Wyjaśnij prościej</span>
                      </motion.button>

                      <motion.button
                        type="button"
                        onClick={() => handleContextualAction('example', m.text, userQuestionText, m.id)}
                        className="px-3 sm:px-3.5 py-1.5 rounded-full smoked-liquid-glass hover:border-amber-400/45 text-[var(--text-primary)] hover:text-amber-300 text-[11px] font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer group"
                        title="Pokaż praktyczne przykłady krok po kroku"
                      >
                        <BookOpen className="w-3.5 h-3.5 text-amber-400 group-hover:scale-110 transition-transform shrink-0" />
                        <span>Pokaż przykłady</span>
                      </motion.button>

                      <motion.button
                        type="button"
                        disabled={generatingQuestioningMsgId === m.id}
                        onClick={() => handleContextualAction('test_me', m.text, userQuestionText, m.id)}
                        className="px-3 sm:px-3.5 py-1.5 rounded-full smoked-liquid-glass hover:border-cyan-400/45 text-[var(--text-primary)] hover:text-cyan-300 text-[11px] font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer disabled:opacity-60 group"
                        title="Uruchom interaktywną sesję odpytywania (pytania zamknięte i otwarte)"
                      >
                        {generatingQuestioningMsgId === m.id ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 text-cyan-400 animate-spin shrink-0" />
                            <span>Przygotowuję pytania...</span>
                          </>
                        ) : (
                          <>
                            <HelpCircle className="w-3.5 h-3.5 text-cyan-400 group-hover:scale-110 transition-transform shrink-0" />
                            <span>Przepytaj mnie</span>
                          </>
                        )}
                      </motion.button>

                      <motion.button
                        type="button"
                        onClick={() => handleContextualAction('quiz', m.text, userQuestionText, m.id)}
                        className="px-3 sm:px-3.5 py-1.5 rounded-full smoked-liquid-glass hover:border-purple-400/45 text-[var(--text-primary)] hover:text-purple-300 text-[11px] font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer group"
                        title="Otwórz konfigurator quizu z tego tematu"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-purple-400 group-hover:scale-110 transition-transform shrink-0" />
                        <span>Stwórz quiz</span>
                      </motion.button>

                      <motion.button
                        type="button"
                        onClick={() => handleContextualAction('flashcards', m.text, userQuestionText, m.id)}
                        className="px-3 sm:px-3.5 py-1.5 rounded-full smoked-liquid-glass hover:border-indigo-400/45 text-[var(--text-primary)] hover:text-indigo-300 text-[11px] font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer group"
                        title="Stwórz talię fiszek z tego materiału"
                      >
                        <Layers className="w-3.5 h-3.5 text-indigo-400 group-hover:scale-110 transition-transform shrink-0" />
                        <span>Stwórz fiszki</span>
                      </motion.button>

                      <motion.button
                        type="button"
                        onClick={() => handleContextualAction('adapt_profile', m.text, userQuestionText, m.id)}
                        className="px-3 sm:px-3.5 py-1.5 rounded-full smoked-liquid-glass hover:border-sky-400/45 text-[var(--text-primary)] hover:text-sky-300 text-[11px] font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer group"
                        title="Dopasuj styl i poziom wyjaśnienia do Twojego profilu ucznia"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-sky-400 group-hover:scale-110 transition-transform shrink-0" />
                        <span>Dopasuj do mojego profilu</span>
                      </motion.button>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Stan oczekiwania na odpowiedź z dynamicznym wskaźnikiem etapów */}
            {isLoading && !latestAssistantMsg?.text?.trim() && !latestAssistantMsg?.memoryStatus && (
              <div className="flex items-center space-x-2 text-xs text-[var(--text-secondary)] py-1.5 animate-fadeIn">
                <div className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${
                  isWebResearchEnabled
                    ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-300 shadow-[0_0_12px_rgba(6,182,212,0.3)]'
                    : 'bg-indigo-600/20 border-indigo-500/30 text-indigo-400'
                }`}>
                  {isWebResearchEnabled ? (
                    <Globe className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 animate-spin" />
                  )}
                </div>
                <div className={`flex space-x-2 px-3 py-2 rounded-xl items-center ${
                  isWebResearchEnabled
                    ? 'smoked-liquid-glass border-cyan-500/30'
                    : 'liquid-glass-card'
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full animate-bounce ${isWebResearchEnabled ? 'bg-cyan-400' : 'bg-indigo-400'}`} style={{ animationDelay: '0ms' }} />
                  <span className={`w-1.5 h-1.5 rounded-full animate-bounce ${isWebResearchEnabled ? 'bg-cyan-400' : 'bg-indigo-400'}`} style={{ animationDelay: '150ms' }} />
                  <span className={`w-1.5 h-1.5 rounded-full animate-bounce ${isWebResearchEnabled ? 'bg-cyan-400' : 'bg-indigo-400'}`} style={{ animationDelay: '300ms' }} />
                  <span className={`text-[11px] ml-1 font-medium transition-all duration-300 ${isWebResearchEnabled ? 'text-cyan-200' : 'text-slate-300'}`}>
                    {getDynamicLoadingText()}
                  </span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        )}
      </main>

      {/* Dolny panel wprowadzania wiadomości jako pływający OVERLAY nad obszarem czatu */}
      <footer className="absolute bottom-0 left-0 right-0 px-3 sm:px-5 pb-3 sm:pb-4 pt-4 z-30 flex justify-center pointer-events-none chat-footer-fade">
        <div className="w-full max-w-5xl flex flex-col pointer-events-auto relative">
          {/* Pływający przycisk powrotu na dół, gdy użytkownik przewinął rozmowę w górę (np. podczas generowania) */}
          <AnimatePresence>
            {showScrollToBottom && messages.length > 0 && (
              <motion.button
                type="button"
                initial={{ opacity: 0, y: 8, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.92 }}
                transition={{ duration: 0.18 }}
                onClick={(e) => {
                  e.stopPropagation();
                  soundEffects.play('click');
                  scrollToBottom(true);
                }}
                className="self-center mb-2.5 px-4 py-1.5 rounded-full smoked-liquid-glass border border-indigo-400/45 text-xs font-semibold text-[var(--text-primary)] hover:border-indigo-300 shadow-2xl flex items-center gap-1.5 cursor-pointer z-40 pointer-events-auto hover:scale-105 active:scale-95 transition-all"
                title="Przewiń do najnowszej wiadomości"
                aria-label="Przewiń na dół"
              >
                <ArrowDown className="w-3.5 h-3.5 text-indigo-400 animate-bounce" />
                <span>Przewiń na dół</span>
              </motion.button>
            )}
          </AnimatePresence>
          {/* Przestrzenny pasek statusu pamięci i celów pod czatem (Liquid Glass) */}
          <AnimatePresence>
            {(activeMemoryStatus || activeGoalStatus) && (
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.22 }}
                className={`mb-2.5 mx-auto w-full px-4 py-2.5 rounded-2xl liquid-glass-card border text-xs flex items-center justify-between shadow-xl backdrop-blur-xl ${
                  activeGoalStatus
                    ? 'border-amber-500/35 bg-amber-950/40 text-amber-100'
                    : activeMemoryStatus === 'deleting' || activeMemoryStatus === 'deleted'
                    ? 'border-rose-500/35 bg-rose-950/40 text-rose-100'
                    : 'border-purple-500/35 bg-purple-950/40 text-purple-100'
                }`}
              >
                <div className="flex items-center space-x-3 min-w-0">
                  {activeGoalStatus === 'deleting' ? (
                    <div className="relative flex items-center justify-center shrink-0">
                      <span className="absolute -inset-1 rounded-full bg-amber-500/30 animate-ping" />
                      <div className="w-7 h-7 rounded-xl bg-amber-500/25 border border-amber-400/50 flex items-center justify-center text-amber-300 shadow-md">
                        <Target className="w-4 h-4 animate-pulse" />
                      </div>
                    </div>
                  ) : activeGoalStatus === 'deleted' ? (
                    <div className="w-7 h-7 rounded-xl bg-emerald-500/25 border border-emerald-400/50 flex items-center justify-center text-emerald-300 shadow-md shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                  ) : activeMemoryStatus === 'saving' ? (
                    <div className="relative flex items-center justify-center shrink-0">
                      <span className="absolute -inset-1 rounded-full bg-purple-500/30 animate-ping" />
                      <div className="w-7 h-7 rounded-xl bg-purple-500/25 border border-purple-400/50 flex items-center justify-center text-purple-300 shadow-md">
                        <Brain className="w-4 h-4 animate-pulse" />
                      </div>
                    </div>
                  ) : activeMemoryStatus === 'deleting' ? (
                    <div className="relative flex items-center justify-center shrink-0">
                      <span className="absolute -inset-1 rounded-full bg-rose-500/30 animate-ping" />
                      <div className="w-7 h-7 rounded-xl bg-rose-500/25 border border-rose-400/50 flex items-center justify-center text-rose-300 shadow-md">
                        <Trash2 className="w-4 h-4 animate-pulse" />
                      </div>
                    </div>
                  ) : (
                    <div className="w-7 h-7 rounded-xl bg-emerald-500/25 border border-emerald-400/50 flex items-center justify-center text-emerald-300 shadow-md shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                  )}

                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center space-x-1.5">
                      {activeGoalStatus === 'deleting' ? (
                        <>
                          <span className="font-semibold text-amber-200">Usuwanie celu utworzonego przez czat</span>
                          <span className="inline-flex items-center space-x-1 pl-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-bounce" style={{ animationDelay: '0ms' }} />
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-bounce" style={{ animationDelay: '150ms' }} />
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-bounce" style={{ animationDelay: '300ms' }} />
                          </span>
                        </>
                      ) : activeGoalStatus === 'deleted' ? (
                        <span className="font-semibold text-emerald-300 flex items-center gap-1.5">
                          <span>Usunięto cel utworzony przez czat</span>
                          <span className="text-sm">🎯</span>
                        </span>
                      ) : activeMemoryStatus === 'saving' ? (
                        <>
                          <span className="font-semibold text-purple-200">Zapisywanie w pamięci długoterminowej</span>
                          <span className="inline-flex items-center space-x-1 pl-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-purple-300 animate-bounce" style={{ animationDelay: '0ms' }} />
                            <span className="w-1.5 h-1.5 rounded-full bg-purple-300 animate-bounce" style={{ animationDelay: '150ms' }} />
                            <span className="w-1.5 h-1.5 rounded-full bg-purple-300 animate-bounce" style={{ animationDelay: '300ms' }} />
                          </span>
                        </>
                      ) : activeMemoryStatus === 'deleting' ? (
                        <>
                          <span className="font-semibold text-rose-200">Usuwanie z pamięci długoterminowej (z czatu)</span>
                          <span className="inline-flex items-center space-x-1 pl-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-300 animate-bounce" style={{ animationDelay: '0ms' }} />
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-300 animate-bounce" style={{ animationDelay: '150ms' }} />
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-300 animate-bounce" style={{ animationDelay: '300ms' }} />
                          </span>
                        </>
                      ) : (
                        <span className="font-semibold text-emerald-300 flex items-center gap-1.5">
                          <span>{activeMemoryStatus === 'deleted' ? 'Usunięto z pamięci!' : 'Zapisano w pamięci!'}</span>
                          <span className="text-sm">{activeMemoryStatus === 'deleted' ? '🗑️' : '🧠'}</span>
                        </span>
                      )}
                    </div>
                    {(activeGoalTitle || activeMemoryFact) && (
                      <span className="text-[11px] opacity-80 truncate italic mt-0.5">
                        „{activeGoalTitle || activeMemoryFact}”
                      </span>
                    )}
                  </div>
                </div>

                {(activeGoalStatus === 'deleted' || activeMemoryStatus === 'saved' || activeMemoryStatus === 'deleted') && (
                  <span className="shrink-0 text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    {activeGoalStatus === 'deleted' ? 'Zaktualizowano' : activeMemoryStatus === 'deleted' ? 'Skasowano' : 'Utrwalono'}
                  </span>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Kapsułka komunikatu o braku mikrofonu jako pływający OVERLAY w stylu Apple Liquid Glass */}
          <AnimatePresence>
            {micError && (
              <motion.div
                initial={{ opacity: 0, y: 12, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.95 }}
                transition={{ duration: 0.22 }}
                className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 z-50 w-max max-w-[92vw] px-4 py-2.5 rounded-full smoked-liquid-glass border-amber-400/40 text-amber-100 text-xs flex items-center justify-between gap-3 shadow-[0_16px_40px_rgba(0,0,0,0.65)]"
              >
                <div className="flex items-center space-x-2.5 min-w-0">
                  <div className="w-6 h-6 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                    <MicOff className="w-3.5 h-3.5 text-amber-300" />
                  </div>
                  <span className="font-medium truncate">{micError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMicError(null)}
                  className="p-1 text-amber-300 hover:text-white rounded-full hover:bg-white/10 transition-colors shrink-0 cursor-pointer ml-1"
                  title="Zamknij"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Komunikat o błędzie liczby załączników (> 5) */}
          {attachmentError && (
            <div className="mb-2 px-4 py-2 rounded-full smoked-liquid-glass border-rose-500/35 text-rose-200 text-xs flex items-center justify-between shadow-md animate-fadeIn">
              <span>{attachmentError}</span>
              <button
                type="button"
                onClick={() => setAttachmentError(null)}
                className="p-1 text-rose-400 hover:text-white rounded-full transition-colors shrink-0 cursor-pointer"
                title="Zamknij"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Podgląd załączników w pływającej kapsułce z mini-kapsułkami i uniwersalnym przyciskiem analizy AI */}
          {selectedAttachments.length > 0 && (
            <div className="mb-2.5 p-2 px-3 rounded-2xl sm:rounded-full smoked-liquid-glass border border-indigo-400/35 flex flex-wrap gap-2 items-center justify-between shadow-[0_8px_24px_-4px_rgba(0,0,0,0.5)] backdrop-blur-2xl animate-fadeIn">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {selectedAttachments.map((att, idx) => (
                  <div
                    key={idx}
                    className="relative group pl-1.5 pr-2 py-1 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 flex items-center space-x-2 text-xs text-white max-w-[210px] transition-all shadow-sm"
                  >
                    {att.type === 'image' ? (
                      att.url ? (
                        <button
                          type="button"
                          onClick={() => setPreviewImage({ url: att.url, name: att.name })}
                          className="relative group/thumb w-6 h-6 rounded-full overflow-hidden shrink-0 border border-white/25 shadow-sm cursor-zoom-in transition-transform hover:scale-110 active:scale-95"
                          title="Kliknij, aby powiększyć zdjęcie przed wysłaniem"
                        >
                          <img
                            src={att.url}
                            alt="Załącznik"
                            className="w-6 h-6 rounded-full object-cover shrink-0"
                          />
                          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/thumb:opacity-100 transition-opacity flex items-center justify-center">
                            <ZoomIn className="w-3 h-3 text-white" />
                          </div>
                        </button>
                      ) : (
                        <ImageIcon className="w-4 h-4 text-cyan-400 shrink-0 ml-1" />
                      )
                    ) : (
                      <FileText className="w-4 h-4 text-indigo-400 shrink-0 ml-1" />
                    )}
                    <span className="truncate text-[11px] font-medium flex-1" title={att.name}>{att.name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAttachments((prev) => prev.filter((_, i) => i !== idx));
                        setAttachmentError(null);
                      }}
                      className="w-5 h-5 rounded-full flex items-center justify-center text-slate-400 hover:text-rose-300 hover:bg-rose-500/20 transition-all shrink-0 cursor-pointer"
                      title={`Usuń ${att.name}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-2 shrink-0 ml-auto">
                {/* Kapsułka informacyjna: AI przeanalizuje załączone zdjęcie / plik */}
                <div className="px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-indigo-200 text-[11px] font-medium flex items-center space-x-1.5 shadow-sm">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-300 animate-pulse shrink-0" />
                  <span>
                    {selectedAttachments.some((a) => a.type === 'image')
                      ? selectedAttachments.length > 1
                        ? 'AI przeanalizuje załączone zdjęcia'
                        : 'AI przeanalizuje załączone zdjęcie'
                      : 'AI przeanalizuje załączony materiał'}
                  </span>
                </div>

                {/* Przycisk akcji: Przeanalizuj */}
                <button
                  type="button"
                  onClick={handleAnalyzeAttachment}
                  className="px-3.5 py-1 rounded-full bg-gradient-to-r from-cyan-500/25 to-indigo-500/25 hover:from-cyan-500/40 hover:to-indigo-500/40 border border-cyan-400/50 text-cyan-200 hover:text-white text-xs font-semibold flex items-center space-x-1.5 transition-all shadow-sm hover:shadow-[0_0_14px_rgba(6,182,212,0.35)] shrink-0 active:scale-95 cursor-pointer"
                  title="AI przeanalizuje materiał ze zdjęcia lub pliku, wytłumaczy go i rozwiąże, dostosowując odpowiedź do Twojego profilu"
                >
                  <Eye className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                  <span>Przeanalizuj</span>
                </button>
              </div>
            </div>
          )}

          

          {/* Dołączony link URL do analizy */}
          {attachedUrlSource && (
            <div className="mb-2 px-3.5 py-1.5 rounded-full bg-indigo-500/15 border border-indigo-400/35 flex items-center justify-between text-xs text-indigo-200 shadow-md backdrop-blur-xl animate-fadeIn">
              <div className="flex items-center space-x-2 truncate mr-2 min-w-0">
                <LinkIcon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="font-semibold text-white truncate">{attachedUrlSource.url}</span>
                <span className="text-[10px] text-indigo-300/80 px-1.5 py-0.5 rounded bg-indigo-500/20 shrink-0">
                  Dołączony link
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAttachedUrlSource(null)}
                className="p-1 text-slate-400 hover:text-white rounded-full hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                title="Odłącz link"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Dołączony cel edukacyjny */}
          {attachedGoalId && (
            <div className="mb-2 px-3.5 py-1.5 rounded-full liquid-glass border border-indigo-500/30 flex items-center justify-between text-xs text-indigo-200 shadow-md backdrop-blur-xl animate-fadeIn">
              <div className="flex items-center space-x-2 truncate mr-2 min-w-0">
                <Target className="w-4 h-4 text-indigo-400 shrink-0" />
                <span className="font-semibold text-white truncate">
                  {goals.find((g) => g.id === attachedGoalId)?.title || 'Wybrany cel'}
                </span>
                <span className="text-[10px] text-indigo-300/80 px-1.5 py-0.5 rounded bg-indigo-500/20 shrink-0">
                  {goals.find((g) => g.id === attachedGoalId)?.subject || 'Przedmiot'}
                </span>
                <span className="text-[10px] text-emerald-400 font-medium shrink-0">
                  {goals.find((g) => g.id === attachedGoalId)?.progressPercent ?? 0}% ukończono
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAttachedGoalId(null)}
                className="p-1 text-slate-400 hover:text-white rounded-full transition-colors shrink-0"
                title="Odłącz cel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Autouzupełnianie celów edukacyjnych (@) */}
          {showGoalAutocomplete && matchingGoals.length > 0 && (
            <div className="mb-2 max-h-48 overflow-y-auto rounded-2xl liquid-glass border border-indigo-500/40 shadow-2xl backdrop-blur-2xl p-1.5 animate-fadeIn">
              <div className="px-2.5 py-1 text-[10px] uppercase font-bold tracking-wider text-indigo-300/80 flex items-center justify-between border-b border-white/5 mb-1">
                <span>Wybierz cel edukacyjny (@)</span>
                <span className="text-[9px] text-indigo-400/70">Nawigacja: ↑ ↓ Enter</span>
              </div>
              <div className="space-y-0.5">
                {matchingGoals.map((g, idx) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => selectGoal(g)}
                    onMouseEnter={() => setGoalSelectedIndex(idx)}
                    className={`w-full text-left px-3 py-2 rounded-xl transition-all flex items-center justify-between text-xs ${
                      idx === goalSelectedIndex
                        ? 'bg-indigo-600/30 text-white border border-indigo-500/50'
                        : 'text-[var(--text-secondary)] hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center space-x-2 truncate mr-2">
                      <Target className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <span className="font-medium text-white truncate">{g.title}</span>
                      <span className="text-[10px] text-[var(--text-muted)] truncate">({g.subject || 'Edukacja'})</span>
                    </div>
                    <span className="text-[10px] font-semibold text-emerald-400 shrink-0">{g.progressPercent ?? 0}%</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Wysuwająca się karta propozycji celu edukacyjnego spod paska wpisywania */}
          <AnimatePresence>
            {proposedGoal && (
              <motion.div
                initial={{ opacity: 0, y: 32, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 24, scale: 0.95 }}
                transition={{ type: 'spring', damping: 25, stiffness: 350 }}
                className="mb-2 w-full rounded-2xl liquid-glass border border-indigo-500/40 p-3.5 sm:p-4 shadow-2xl backdrop-blur-2xl relative overflow-hidden z-20"
              >
                {/* Ozdobne subtelne poświaty liquid glass */}
                <div className="absolute -top-10 -right-10 w-32 h-32 bg-indigo-500/15 rounded-full blur-2xl pointer-events-none" />
                <div className="absolute -bottom-8 -left-8 w-28 h-28 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />

                {goalCreatedSuccess ? (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="flex items-center space-x-3 py-1 relative z-10"
                  >
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0 shadow-lg shadow-emerald-500/10">
                      <Check className="w-5 h-5 text-emerald-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center space-x-2">
                        <span className="text-xs font-bold text-emerald-300">Cel został utworzony! 🎉</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">Zapisano w Celach</span>
                      </div>
                      <p className="text-[11px] text-slate-200 truncate mt-0.5">
                        „{goalCreatedSuccess}” — powiązano z bieżącym czatem i dodano do planu nauki.
                      </p>
                    </div>
                  </motion.div>
                ) : (
                  <div className="relative z-10">
                    {/* Header */}
                    <div className="flex items-start justify-between gap-2 mb-2.5">
                      <div className="flex items-center space-x-2.5">
                        <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500/30 to-purple-500/20 border border-indigo-500/40 flex items-center justify-center shrink-0 shadow-md">
                          <Target className="w-4 h-4 text-indigo-300" />
                        </div>
                        <div>
                          <div className="flex items-center space-x-2">
                            <h4 className="text-xs font-bold text-white tracking-wide">
                              Wykryto cel edukacyjny
                            </h4>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-medium">
                              {proposedGoal.category}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300 mt-0.5">
                            Czy chcesz utworzyć ten cel i zapisać go w zakładce Cele?
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleDismissGoal}
                        className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
                        title="Odrzuć propozycję"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Szczegóły celu */}
                    <div className="bg-black/25 rounded-xl border border-white/5 p-2.5 mb-3 space-y-1.5 text-xs backdrop-blur-md">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-400 text-[11px] shrink-0 font-medium">Nazwa celu:</span>
                        <span className="font-semibold text-white truncate text-right">{proposedGoal.title}</span>
                      </div>
                      {proposedGoal.subject && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-400 text-[11px] shrink-0 font-medium">Przedmiot:</span>
                          <span className="text-indigo-200 font-semibold px-1.5 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/20">{proposedGoal.subject}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-400 text-[11px] shrink-0 font-medium">Termin docelowy:</span>
                        <div className="flex items-center space-x-1.5 text-amber-300 font-medium text-[11px]">
                          <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>{proposedGoal.targetDateLabel}</span>
                        </div>
                      </div>
                    </div>

                    {/* Przyciski Tak / Nie */}
                    <div className="flex items-center justify-end space-x-2 pt-0.5">
                      <button
                        type="button"
                        onClick={handleDismissGoal}
                        className="px-3.5 py-1.5 rounded-full border border-white/10 hover:bg-white/10 text-slate-300 hover:text-white text-xs font-medium transition-all flex items-center space-x-1.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5 text-slate-400" />
                        <span>Nie, dzięki</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleConfirmGoal(proposedGoal)}
                        className="px-4 py-1.5 rounded-full bg-gradient-to-r from-emerald-500/30 to-teal-500/30 hover:from-emerald-500/40 hover:to-teal-500/40 border border-emerald-500/50 text-emerald-200 hover:text-white text-xs font-semibold shadow-lg shadow-emerald-500/10 transition-all flex items-center space-x-1.5 cursor-pointer active:scale-95"
                      >
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Tak, utwórz cel</span>
                      </button>
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Stabilny, niewrażliwy na scroll kontener dla formularza i menu + */}
          <div className="relative w-full">
            {/* Pływające menu narzędzi + (zakotwiczone dokładnie nad polem formularza, niewrażliwe na przewijanie czatu i pojawianie się przycisków scrolla) */}
            <AnimatePresence>
            {isPlusMenuOpen && (
              <motion.div
                ref={plusMenuRef}
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.96 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-full left-1.5 sm:left-3 mb-2 z-50 w-72 sm:w-80 rounded-[22px] plus-menu-liquid-glass p-2 sm:p-2.5 space-y-1.5 select-none"
                style={{
                  backdropFilter: 'blur(28px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(28px) saturate(180%)'
                }}
              >
                {/* Kapsułka 1: Deep Research (Głębokie przeszukiwanie internetu) */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={isWebResearchEnabled}
                  aria-label="Deep Research — wieloźródłowa analiza WWW"
                  onClick={() => {
                    soundEffects.play('click');
                    setIsWebResearchEnabled((prev) => !prev);
                  }}
                  className={`w-full text-left p-2 px-3 rounded-full transition-all cursor-pointer border flex items-center justify-between gap-2.5 ${
                    isWebResearchEnabled
                      ? 'bg-cyan-500/25 border-cyan-400/60 shadow-[0_0_16px_rgba(6,182,212,0.3)]'
                      : 'bg-white/[0.04] hover:bg-white/[0.12] border-white/10 hover:border-white/25 hover:shadow-md'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      isWebResearchEnabled ? 'bg-cyan-500/35 text-cyan-100 shadow-[0_0_8px_rgba(34,211,238,0.5)]' : 'bg-white/10 text-cyan-400'
                    }`}>
                      <Globe className="w-3.5 h-3.5" />
                    </div>
                    <div className="text-left min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-white tracking-wide">Deep Research</span>
                        <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-cyan-500/20 text-cyan-200 font-semibold border border-cyan-400/30">
                          Głębokie
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-300/85 leading-tight truncate">
                        Wieloźródłowa, dokładniejsza analiza WWW
                      </div>
                    </div>
                  </div>
                  {isWebResearchEnabled && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-400 text-slate-950 font-bold shrink-0 shadow-sm animate-fadeIn">
                      Włączone
                    </span>
                  )}
                </button>

                {/* Kapsułka 2: Dołącz stronę / link URL */}
                <div className="rounded-[18px] bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 hover:border-white/25 transition-all p-2 px-3 space-y-1.5">
                  <button
                    type="button"
                    aria-expanded={urlInputOpen}
                    aria-label="Dołącz stronę lub link URL"
                    onClick={() => setUrlInputOpen((prev) => !prev)}
                    className="w-full flex items-center justify-between cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0 text-left">
                      <div className="w-7 h-7 rounded-full bg-indigo-500/20 text-indigo-300 flex items-center justify-center shrink-0">
                        <LinkIcon className="w-3.5 h-3.5" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-white">Dołącz stronę / link URL</div>
                        <div className="text-[10px] text-slate-300/85 leading-tight">Pobranie i analiza treści z podanego adresu www</div>
                      </div>
                    </div>
                    <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform shrink-0 ml-1.5 ${
                      urlInputOpen ? 'rotate-180' : ''
                    }`} />
                  </button>

                  {urlInputOpen && (
                    <div className="pt-1.5 flex items-center gap-1.5 border-t border-white/10">
                      <input
                        type="url"
                        value={targetUrl}
                        onChange={(e) => setTargetUrl(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAnalyzeUrl();
                          }
                        }}
                        placeholder="Wklej https://..."
                        aria-label="Adres URL strony do analizy"
                        className="flex-1 min-w-0 px-2.5 py-1 text-xs rounded-full bg-slate-950/80 border border-white/15 text-white focus:outline-none focus:border-indigo-400"
                        autoFocus
                      />
                      <button
                        type="button"
                        disabled={!targetUrl.trim() || isAnalyzingUrl}
                        onClick={handleAnalyzeUrl}
                        aria-label="Dodaj i przeanalizuj adres URL"
                        className="px-3 py-1 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer shrink-0 transition-colors"
                      >
                        Dodaj
                      </button>
                    </div>
                  )}
                </div>

                {/* Kapsułka 3: Załącz pliki lub zdjęcia */}
                <button
                  type="button"
                  aria-label="Załącz pliki lub zdjęcia, do 5 plików"
                  onClick={() => {
                    setIsPlusMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="w-full flex items-center justify-between p-2 px-3 rounded-full bg-white/[0.04] hover:bg-white/[0.12] border border-white/10 hover:border-white/25 text-slate-200 transition-all cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
                      <Paperclip className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white">Załącz pliki lub zdjęcia</div>
                      <div className="text-[10px] text-slate-300/85 leading-tight">Zadania ze zdjęć, notatki, schematy (do 5 plików)</div>
                    </div>
                  </div>
                  <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-200 font-semibold border border-emerald-400/30 shrink-0 ml-1.5">
                    Do 5 plików
                  </span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Nowoczesne pole zadawania pytań jako pływający OVERLAY: stabilne przyciski zakotwiczone u dołu (items-end), auto-expand pola tekstowego w górę */}
          <form
            onSubmit={handleSubmit}
            onPaste={handlePaste}
            className="flex items-end gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-1.5 rounded-[26px] smoked-liquid-glass shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.22),0_16px_38px_-6px_rgba(0,0,0,0.6)] transition-all focus-within:border-indigo-400/50 focus-within:ring-1 focus-within:ring-indigo-500/25"
          >
            {/* Ukryty input pliku z obsługą wielu plików */}
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              accept="image/*,.pdf,.txt,.doc,.docx"
              multiple
              className="hidden"
            />

            {/* Przycisk Menu + z badaniami internetowymi, URL i załącznikami: stabilnie zakotwiczony u dołu */}
            <div className="relative shrink-0 self-end mb-0.5">
              <button
                ref={plusButtonRef}
                type="button"
                onMouseEnter={() => setIsPlusHovered(true)}
                onMouseLeave={() => setIsPlusHovered(false)}
                onClick={() => {
                  soundEffects.play('click');
                  setIsPlusMenuOpen((prev) => !prev);
                }}
                className={`w-8 h-8 rounded-full transition-all flex items-center justify-center shrink-0 cursor-pointer select-none ${
                  isPlusMenuOpen
                    ? 'bg-indigo-600 text-white shadow-[0_0_12px_rgba(99,102,241,0.5)]'
                    : isWebResearchEnabled
                    ? 'bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 shadow-[0_0_10px_rgba(34,211,238,0.3)]'
                    : 'text-slate-400 hover:text-white hover:bg-white/10'
                }`}
                title="Dodatkowe narzędzia czatu (badania internetowe, linki, załączniki)"
                aria-label="Menu narzędzi czatu"
                aria-haspopup="menu"
                aria-expanded={isPlusMenuOpen}
              >
                <motion.div
                  animate={
                    deletedMotion || reducedMotion
                      ? { rotate: isPlusMenuOpen ? 45 : 0 }
                      : {
                          rotate: isPlusMenuOpen ? 45 : isPlusHovered ? 90 : 0
                        }
                  }
                  transition={
                    deletedMotion
                      ? { duration: 0 }
                      : reducedMotion
                      ? { duration: 0.12, ease: 'easeOut' }
                      : { duration: 0.22, ease: [0.16, 1, 0.3, 1] }
                  }
                  className="flex items-center justify-center pointer-events-none"
                >
                  <Plus className="w-4 h-4" />
                </motion.div>
              </button>
            </div>

            {/* Główny obszar: fali dźwiękowej, transkrypcji lub pola tekstowego */}
            <div className="flex-1 flex items-end min-h-[38px] py-0.5 px-1.5 relative">
              <AnimatePresence mode="wait">
                {isListening ? (
                  <motion.div
                    key="voice-wave"
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.92, transition: { duration: 0.15 } }}
                    className="w-full flex items-center justify-between gap-2 self-center py-1"
                  >
                    

                    {/* Taśma dyktafonu: wydłużona do kropki na całą szerokość pola */}
                    <div
                      className="flex-1 w-full flex items-center justify-end overflow-hidden h-7 px-1"
                      style={{
                        maskImage: 'linear-gradient(to right, transparent 0%, black 10%, black 100%)',
                        WebkitMaskImage: 'linear-gradient(to right, transparent 0%, black 10%, black 100%)'
                      }}
                    >
                      <div className="flex items-center gap-[2px] sm:gap-[2.5px] justify-end w-full">
                        {tape.map((bar, idx) => {
                          const isLiveHead = idx >= tape.length - 2;
                          return (
                            <div
                              key={idx}
                              style={{
                                height: `${bar.height}px`,
                              }}
                              className={`w-[2px] sm:w-[2.5px] rounded-full transition-all duration-75 shrink-0 ${
                                bar.isSpoken
                                  ? 'bg-gradient-to-t from-cyan-400 to-sky-300 dark:from-cyan-400 dark:to-indigo-300 shadow-[0_0_6px_rgba(34,211,238,0.7)]'
                                  : 'bg-slate-400/40 dark:bg-slate-600/45'
                              } ${isLiveHead && bar.isSpoken ? 'scale-110' : ''}`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </motion.div>
                ) : isTranscribing ? (
                  <motion.div
                    key="transcribing"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4, transition: { duration: 0.15 } }}
                    className="w-full flex items-center justify-center gap-2.5 py-1 text-xs font-semibold text-indigo-400 self-center"
                  >
                    <svg className="animate-spin w-4 h-4 text-indigo-400 shrink-0" viewBox="0 0 24 24" fill="none">
                      <circle
                        cx="12"
                        cy="12"
                        r="9"
                        stroke="currentColor"
                        strokeWidth="2.75"
                        strokeDasharray="42 22"
                        strokeLinecap="round"
                      />
                    </svg>
                    <span>{isDirectSending ? 'Transkrypcja i wysyłanie...' : 'Transkrypcja mowy...'}</span>
                  </motion.div>
                ) : (
                  <motion.div
                    key="textarea-box"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="w-full flex items-end min-h-[28px]"
                  >
                    {isWebResearchEnabled && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 mr-2 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[10px] font-semibold shrink-0 select-none shadow-[0_0_8px_rgba(6,182,212,0.25)] animate-fadeIn self-end mb-1">
                        <Globe className="w-3 h-3 text-cyan-300" />
                        <span>Deep Research</span>
                        <button
                          type="button"
                          onClick={() => setIsWebResearchEnabled(false)}
                          className="p-0.5 rounded-full hover:bg-white/10 text-cyan-300 hover:text-white transition-colors cursor-pointer ml-0.5"
                          title="Wyłącz Deep Research"
                          aria-label="Wyłącz Deep Research"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    )}
                    <textarea
                      ref={textareaRef}
                      rows={1}
                      value={inputText}
                      onChange={handleInputChange}
                      onKeyDown={handleKeyDown}
                      onPaste={handlePaste}
                      placeholder="Zadaj pytanie…"
                      aria-label="Pole wiadomości czatu AI"
                      className="w-full bg-transparent border-0 outline-none focus:outline-none focus-visible:outline-none focus:ring-0 resize-none text-xs sm:text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] py-1 px-0 min-h-[28px] max-h-52 overflow-y-auto formula-scroll leading-relaxed"
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Mikrofon: stabilnie zakotwiczony u dołu, nie przesuwa się przy expandzie pola */}
            <motion.button
              type="button"
              transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
              onClick={handleVoiceToggle}
              className={`w-9 h-9 rounded-full transition-all flex items-center justify-center shrink-0 cursor-pointer self-end mb-0.5 ${
                isListening
                  ? 'bg-rose-500/25 text-rose-400 border border-rose-500/40 shadow-lg shadow-rose-500/20'
                  : hasMicrophoneDevice === false
                  ? 'text-slate-500 hover:text-amber-400 hover:bg-amber-500/10'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
              title={
                hasMicrophoneDevice === false
                  ? 'Brak podłączonego mikrofonu'
                  : isListening
                  ? 'Zatrzymaj i transkrybuj'
                  : 'Dyktuj głosem'
              }
              aria-pressed={isListening}
              aria-label={
                hasMicrophoneDevice === false
                  ? 'Brak podłączonego mikrofonu'
                  : isListening
                  ? 'Zatrzymaj dyktowanie i transkrybuj'
                  : 'Dyktuj wiadomość głosem'
              }
            >
              {isListening ? (
                <Square className="w-3.5 h-3.5 fill-current text-rose-400" />
              ) : hasMicrophoneDevice === false ? (
                <MicOff className="w-4 h-4 text-slate-500" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </motion.button>

            {/* Przycisk Wyślij lub Zatrzymaj (kwadrat): stabilnie zakotwiczony u dołu, nie przesuwa się przy expandzie pola */}
            <div className="shrink-0 flex items-center justify-center relative w-9 h-9 self-end mb-0.5">
              <AnimatePresence mode="wait" initial={false}>
                {isLoading && !isSendFlightActive ? (
                  <motion.button
                    key="chat-stop-btn"
                    type="button"
                    initial={{ scale: 0.75, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.75, opacity: 0 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    onClick={() => {
                      soundEffects.play('click');
                      onStopGeneration?.();
                    }}
                    className="w-9 h-9 rounded-full bg-rose-500/25 hover:bg-rose-500/35 border border-rose-400/50 text-rose-200 flex items-center justify-center shadow-[0_0_16px_rgba(244,63,94,0.3)] transition-colors cursor-pointer"
                    title="Zatrzymaj generowanie odpowiedzi"
                    aria-label="Zatrzymaj odpowiedź"
                  >
                    <Square className="w-3.5 h-3.5 fill-current text-rose-300" />
                  </motion.button>
                ) : (
                  <motion.div
                    key="chat-send-btn"
                    initial={{ scale: 0.85, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.85, opacity: 0 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    className="w-9 h-9 flex items-center justify-center"
                  >
                    <AnimatedSendButton
                      disabled={(!inputText.trim() && selectedAttachments.length === 0 && !attachedUrlSource && !isListening) || (isLoading && !isSendFlightActive)}
                      isLoading={isTranscribing}
                      isSending={isSendFlightActive}
                      onFlightComplete={handleFlightComplete}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </form>
        </div>
        </div>
      </footer>
    </div>

      {/* Modale konfiguracji quizu i fiszek */}
      {isQuizConfigOpen && (
        <Suspense fallback={null}>
          <QuizConfigModal
            isOpen={isQuizConfigOpen}
            onClose={() => setIsQuizConfigOpen(false)}
            initialTopic={quizModalTopic}
            initialSubject={quizModalSubject}
            contextSummary={quizModalSummary}
            difficultyModifier={quizDifficultyModifier}
            onQuizCreated={handleQuizCreated}
          />
        </Suspense>
      )}

      {isFlashcardConfigOpen && (
        <Suspense fallback={null}>
          <FlashcardConfigModal
            isOpen={isFlashcardConfigOpen}
            onClose={() => setIsFlashcardConfigOpen(false)}
            initialTopic={flashcardModalTopic}
            contextSummary={flashcardModalSummary}
            onDeckCreated={handleDeckCreated}
          />
        </Suspense>
      )}

      {/* Modal udostępniania czatu */}
      {isShareOpen && (
        <Suspense fallback={null}>
          <ShareChatModal
            isOpen={isShareOpen}
            onClose={() => setIsShareOpen(false)}
            conversationId={conversationId}
            conversationTitle={conversationTitle || 'Rozmowa z Kerykio Learn'}
            messages={messages}
          />
        </Suspense>
      )}

      {/* POPUP: PROPOZYCJA OPANOWANIA / NAPRAWY BŁĘDU PO KILKUNASTU SEKUNDACH */}
      <AnimatePresence>
        {isMistakePopupOpen && focusedMistake && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fadeIn">
            <motion.div
              initial={{ scale: 0.92, opacity: 0, y: 15 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.94, opacity: 0, y: 10 }}
              transition={{ duration: 0.25 }}
              className="w-full max-w-md p-6 rounded-3xl border border-rose-500/40 bg-slate-900/95 shadow-2xl space-y-4 text-left"
            >
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <div className="flex items-center space-x-2.5 text-rose-400">
                  <div className="w-8 h-8 rounded-xl bg-rose-500/20 border border-rose-500/30 flex items-center justify-center">
                    <Target className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">Czy chcesz naprawić ten błąd?</h3>
                    <p className="text-[11px] text-slate-400">Zidentyfikowano trudność w tym miejscu rozmowy</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsMistakePopupOpen(false);
                    setIsMistakeSideCardVisible(true);
                  }}
                  className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-xs text-slate-200">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30 inline-block">
                  {focusedMistake.subject} • {focusedMistake.topic}
                </span>

                <div className="p-3 rounded-2xl bg-rose-950/30 border border-rose-500/25">
                  <span className="text-[10px] uppercase font-bold text-rose-300 block mb-1">
                    Popełniony błąd:
                  </span>
                  <p className="text-xs text-rose-100 font-medium leading-relaxed">
                    {focusedMistake.mistakeDescription}
                  </p>
                </div>

                <div className="p-3 rounded-2xl bg-emerald-950/25 border border-emerald-500/25">
                  <span className="text-[10px] uppercase font-bold text-emerald-300 block mb-1">
                    💡 Zalecana reguła logiczna:
                  </span>
                  <p className="text-xs text-emerald-200 leading-relaxed font-medium">
                    {focusedMistake.correction}
                  </p>
                </div>

                <p className="text-xs text-slate-300 pt-1">
                  AI może teraz zadać Ci precyzyjne pytanie lub mini-zadanie kontrolne, abyś natychmiast opanował ten wzór i zaliczył zagadnienie w swoich postępach.
                </p>
              </div>

              <div className="flex items-center justify-end space-x-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsMistakePopupOpen(false);
                    setIsMistakeSideCardVisible(true);
                    if (mistakeReminderTimerRef.current) clearTimeout(mistakeReminderTimerRef.current);
                    mistakeReminderTimerRef.current = window.setTimeout(() => {
                      setIsMistakePopupOpen(true);
                    }, 60000);
                  }}
                  className="px-4 py-2 rounded-full border border-white/10 bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white text-xs font-semibold transition-all active:scale-95"
                >
                  Może później
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    setIsMistakePopupOpen(false);
                    setIsMistakeSideCardVisible(false);
                    await onSendMessage(
                      `Pomóż mi przećwiczyć i opanować błąd z tematu „${focusedMistake.topic}” (${focusedMistake.subject}).`,
                      undefined,
                      undefined,
                      {
                        contextOrigin: 'mistake_analysis',
                        mistakeContext: {
                          mistakeId: focusedMistake.id,
                          subject: focusedMistake.subject,
                          topic: focusedMistake.topic,
                          mistakeDescription: focusedMistake.mistakeDescription,
                          correction: focusedMistake.correction,
                          questionOrContext: focusedMistake.mistakeDescription,
                          correctAnswerOrRule: focusedMistake.correction
                        },
                        hiddenInstruction:
                          'Zadaj uczniowi jedno celne zadanie lub pytanie sprawdzające do powyższego błędu, aby mógł samodzielnie przećwiczyć poprawną regułę i udowodnić zrozumienie.'
                      }
                    );
                  }}
                  className="px-4 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-lg shadow-emerald-600/30 transition-all active:scale-95 flex items-center space-x-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Tak, pomóż mi to opanować</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* DOKOWALNA KARTA BOCZNA (PŁYWAJĄCA KARTA PO WYBRANIU "MOŻE PÓŹNIEJ") */}
      <AnimatePresence>
        {isMistakeSideCardVisible && focusedMistake && !isMistakePopupOpen && (
          <motion.aside
            initial={{ x: 100, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 100, opacity: 0 }}
            transition={{ duration: 0.28 }}
            className="fixed bottom-24 right-4 z-40 max-w-xs sm:max-w-sm rounded-2xl p-3.5 bg-slate-900/95 border border-rose-500/40 backdrop-blur-xl shadow-2xl flex items-center justify-between gap-3 animate-slideIn"
          >
            <button
              type="button"
              onClick={() => setIsMistakePopupOpen(true)}
              className="flex items-center space-x-2.5 text-left flex-1 min-w-0 group cursor-pointer"
            >
              <div className="w-8 h-8 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0 group-hover:scale-105 transition-transform">
                <Target className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold text-rose-300 uppercase tracking-wider truncate">
                  Błąd do opanowania:
                </div>
                <div className="text-xs font-semibold text-white truncate">
                  {focusedMistake.topic || focusedMistake.subject}
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  Kliknij, aby naprawić z AI
                </div>
              </div>
            </button>

            <div className="flex items-center space-x-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsMistakePopupOpen(true)}
                className="px-2.5 py-1 rounded-full bg-emerald-600/30 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 text-[11px] font-semibold transition-all active:scale-95"
              >
                Napraw
              </button>
              <button
                type="button"
                onClick={() => setIsMistakeSideCardVisible(false)}
                className="p-1 rounded-full text-slate-500 hover:text-white hover:bg-white/10 transition-colors"
                title="Zamknij podpowiedź"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Lightbox / Powiększenie załączonego zdjęcia (zarówno przed wysłaniem, jak i po wysłaniu) */}
      <AnimatePresence>
        {previewImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setPreviewImage(null)}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center p-4 sm:p-6 bg-slate-950/85 backdrop-blur-2xl"
          >
            {/* Pływający pasek górny w stylu Liquid Glass z informacją i akcjami */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="mb-3 sm:mb-4 shrink-0 flex items-center gap-3 px-4 py-2 rounded-full smoked-liquid-glass border border-white/15 backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.5)] z-10"
            >
              <ImageIcon className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="text-xs sm:text-sm font-medium text-white truncate max-w-[200px] sm:max-w-xs">
                {previewImage.name || 'Zdjęcie'}
              </span>
              <div className="h-3.5 w-px bg-white/20 mx-1" />
              <a
                href={previewImage.url}
                download={previewImage.name || 'zdjecie.png'}
                onClick={(e) => e.stopPropagation()}
                className="text-[11px] px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white transition-colors flex items-center space-x-1 cursor-pointer"
                title="Pobierz zdjęcie"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Pobierz</span>
              </a>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/15 transition-all cursor-pointer"
                title="Zamknij podgląd (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Samo powiększone zdjęcie w zaokrąglonych rogach, bez żadnego sztucznego pola/tła z tyłu */}
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className="relative max-h-[82vh] max-w-[92vw] flex items-center justify-center"
            >
              <img
                src={previewImage.url}
                alt={previewImage.name || 'Powiększone zdjęcie'}
                className="max-h-[80vh] max-w-[90vw] w-auto h-auto object-contain rounded-2xl sm:rounded-3xl shadow-[0_25px_60px_-15px_rgba(0,0,0,0.85)] border border-white/20 select-none"
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
