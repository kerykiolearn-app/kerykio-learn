import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { UserSettings, TutorState, UserProgress, UserProfile, TutorConversationEngine, TutorAgentMode, Attachment, Conversation, MistakeHandoffContext } from '../../types';
import { TutorHistoryView } from './TutorHistoryView';
import {
  ConversationProvider,
  useConversationControls,
  useConversationStatus,
  useConversationInput,
  useConversationMode
} from '@elevenlabs/react';
import { TutorAvatar } from './TutorAvatar';
import { voiceService, SpeechProgressInfo, computeAudioBandLevelsFromSpectrum } from '../../services/voiceService';
import { tutorService } from '../../services/tutorService';
import { mayaLiveService } from '../../services/mayaLiveService';
import { networkService } from '../../services/networkService';
import { aiService } from '../../services/aiService';
import { ecosystemService } from '../../services/ecosystemService';
import { activityService } from '../../services/activityService';
import { profileService } from '../../services/profileService';
import { studyTimerService } from '../../services/studyTimerService';
import { QuizConfigModal } from '../quiz/QuizConfigModal';
import { InteractiveQuizPlayer } from '../quiz/InteractiveQuizPlayer';
import { tGender } from '../../utils/grammarUtils';
import { FlashcardConfigModal } from '../flashcards/FlashcardConfigModal';
import { InteractiveFlashcardPlayer } from '../flashcards/InteractiveFlashcardPlayer';
import { TutorSetupModal } from './TutorSetupModal';
import { TutorSettingsModal, TutorModalType, SpeakingPersonIcon } from './TutorSettingsModal';
import { MayaPlusIcon } from './MayaPlusIcon';
import { CleanQuestionMarkBtn } from '../common/AnimatedNavIcons';
import { GlassHelpOverlay, GlassHelpTileItem } from '../common/GlassHelpOverlay';
import { useOverlayHistorySync } from '../../hooks/useOverlayHistorySync';
import { SidebarMenuButton } from '../common/SidebarMenuButton';
import { PersonalizationLockCard } from '../common/PersonalizationLockCard';
import { isNonPersonalizedMode, isProfilePersonalized } from '../../services/modeIsolation';
import {
  buildDefaultTutorSessionTitle,
  resolveTutorSessionIdentity
} from '../../utils/tutorSessionIdentity';
import {
  Mic,
  MicOff,
  Volume1,
  Volume2,
  VolumeX,
  Menu,
  WifiOff,
  Radio,
  AlertCircle,
  Eye,
  Hand,
  Sparkles,
  Subtitles,
  LogOut,
  CheckCircle2,
  MessageSquare,
  History,
  HelpCircle,
  Layers,
  RotateCcw,
  BookOpen,
  ArrowRight,
  Minus,
  Sliders,
  Cpu,
  Target,
  GraduationCap,
  Image as ImageIcon,
  FileText,
  X,
  Lock,
  Settings,
  ChevronUp,
  ChevronDown,
  Plus,
  Flag
} from 'lucide-react';
import { soundEffects } from '../../utils/soundEffects';
import {
  fetchTutor3dModelBuffer,
  isTutor3dModelBuffered,
  type ModelLoadProgress
} from '../../services/tutor3dModelLoader';
import {
  TUTOR_3D_FULL_MODEL_URL,
  TUTOR_3D_HEAD_MODEL_URL,
  TUTOR_3D_MODEL_URL
} from '../../utils/tutor3dModelConfig';

export interface FloatingModuleItem {
  id: string;
  type: 'quiz' | 'flashcards';
  title: string;
  topic: string;
  subject: string;
  isMinimized: boolean;
  createdAt: number;
}

interface TutorViewProps {
  settings: UserSettings;
  onUpdateSettings?: (newSettings: Partial<UserSettings>) => void;
  progress: UserProgress;
  profile?: UserProfile;
  isPersonalized?: boolean;
  onUpdateProfile?: (newProfile: UserProfile) => void;
  onOpenSidebar?: () => void;
  isSidebarOpen?: boolean;
  isMobile?: boolean;
  onAddXP: (amount: number) => void;
  initialTopic?: string | null;
  onClearInitialTopic?: () => void;
  onSaveTutorSession?: (session: {
    id: string;
    title: string;
    messages: Array<{ id: string; sender: 'user' | 'assistant'; text: string; timestamp: string }>;
    detectedSubject?: string;
    detectedTopic?: string;
    durationMinutes: number;
    durationSeconds?: number;
    isCompleted?: boolean;
    engine?: string;
    conversationEngine?: 'kerykio' | 'elevenlabs';
    elevenlabsConversationId?: string;
    agentMode?: TutorAgentMode;
    tutorIdentity?: string;
  }) => void;
  onNavigateToHistory?: () => void;
  onNavigateToLive?: () => void;
  isHistoryActive?: boolean;
  conversations?: Conversation[];
  activeConversationId?: string | null;
  onSelectConversation?: (id: string) => void;
  onRenameConversation?: (id: string, newTitle: string) => Promise<boolean> | void;
  onDeleteConversation?: (id: string, e: React.MouseEvent) => void;
  onClearTutorHistory?: () => void;
  onNavigateToLearning?: (topic?: string, subject?: string) => void;
  onOpenPersonalization?: () => void;
  onNavigateToChat?: () => void;
  mistakeContext?: MistakeHandoffContext | null;
  onClearMistakeContext?: () => void;
}

/**
 * Dynamiczna ikonka głośności Tutora Maya z 3 kreskami (falami dźwiękowymi):
 * - 100% (oraz > 66%): 3 kreski (niska, średnia i pełna fala zewnętrzna)
 * - 34% - 66%: 2 kreski
 * - 1% - 33%: 1 kreska
 * - 0% / MUTE: głośniczek wyciszony z przekreśleniem X
 */
export const DynamicVolumeIcon: React.FC<{
  volume: number;
  isMuted?: boolean;
  className?: string;
}> = ({ volume, isMuted, className = 'w-5 h-5 text-purple-300' }) => {
  const effectiveVol = isMuted ? 0 : Math.max(0, Math.min(1, volume));

  if (effectiveVol === 0) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
        <line x1="22" y1="9" x2="16" y2="15" />
        <line x1="16" y1="9" x2="22" y2="15" />
      </svg>
    );
  }

  const arc1 = effectiveVol > 0;
  const arc2 = effectiveVol > 0.33;
  const arc3 = effectiveVol > 0.66;

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {/* Korpus głośnika */}
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      {/* 1. Kreska (mała - niski poziom) */}
      {arc1 && <path d="M14.2 9.8a3.5 3.5 0 0 1 0 4.4" />}
      {/* 2. Kreska (średnia - średni poziom) */}
      {arc2 && <path d="M17.2 7.2a7 7 0 0 1 0 9.6" />}
      {/* 3. Kreska (duża - wysoki poziom / 100%) */}
      {arc3 && <path d="M20.2 4.5a11 11 0 0 1 0 15" />}
    </svg>
  );
};

const TutorViewContent: React.FC<TutorViewProps> = ({
  settings,
  onUpdateSettings,
  progress: _progress,
  profile,
  isPersonalized,
  onUpdateProfile,
  onOpenSidebar,
  isSidebarOpen: _isSidebarOpen,
  isMobile,
  onAddXP,
  initialTopic,
  onClearInitialTopic,
  onSaveTutorSession,
  onNavigateToHistory,
  onNavigateToLive,
  isHistoryActive = false,
  conversations = [],
  activeConversationId,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  onClearTutorHistory,
  onNavigateToLearning,
  onOpenPersonalization,
  onNavigateToChat,
  mistakeContext,
  onClearMistakeContext
}) => {
  const tutorSessionsCount = useMemo(() => {
    return (conversations || []).filter((c) => c.type === 'tutor' || c.id.startsWith('tutor-')).length;
  }, [conversations]);
  // Granularne hooki oficjalnego React SDK ElevenLabs
  const convControls = useConversationControls();
  const convStatus = useConversationStatus();
  const convInput = useConversationInput();
  const convMode = useConversationMode();

  const selectedEngine: TutorConversationEngine = settings.tutorSettings?.conversationEngine || 'kerykio';

  // Stage 1: Stan trybu Maya Language Practice Tutor (domyślnie WYŁĄCZONY / STANDARD_MAYA)
  const [tutorAgentMode, setTutorAgentMode] = useState<TutorAgentMode>('STANDARD_MAYA');
  const isLanguagePracticeActive = tutorAgentMode === 'MAYA_LANGUAGE_PRACTICE';
  const isUsingElevenLabs = isLanguagePracticeActive || selectedEngine === 'elevenlabs';
  const activeAgentModeRef = useRef<TutorAgentMode>('STANDARD_MAYA');
  const sessionAgentModeRef = useRef<TutorAgentMode>('STANDARD_MAYA');
  const modeSwitchSeqRef = useRef<number>(0);
  const modeSyncPromiseRef = useRef<Promise<void> | null>(null);
  const isSwitchingModeRef = useRef<boolean>(false);
  const isStartingConnectionRef = useRef<boolean>(false);
  const sessionAuthAbortRef = useRef<AbortController | null>(null);
  const [isSwitchingAgentMode, setIsSwitchingAgentMode] = useState<boolean>(false);
  const [languagePracticeError, setLanguagePracticeError] = useState<string | null>(null);

  const abortPendingSessionAuth = useCallback(() => {
    if (sessionAuthAbortRef.current) {
      try {
        sessionAuthAbortRef.current.abort();
      } catch {}
      sessionAuthAbortRef.current = null;
    }
  }, []);

  const syncServerAgentMode = useCallback(
    async (mode: TutorAgentMode, options?: { keepalive?: boolean }) => {
      try {
        const reqPromise = fetch('/api/tutor/maya/mode', {
          method: 'POST',
          headers: aiService.getRequestHeaders(),
          body: JSON.stringify({ agentMode: mode }),
          ...(options?.keepalive ? { keepalive: true } : {})
        }).then(() => undefined);
        modeSyncPromiseRef.current = reqPromise;
        await reqPromise;
      } catch {
        // Błąd sieci przy czyszczeniu trybu na serwerze nie powinien blokować UI
      } finally {
        modeSyncPromiseRef.current = null;
      }
    },
    []
  );

  // Przy świeżym wejściu do Tutora AI zawsze synchronizujemy domyślny stan STANDARD_MAYA na backendzie
  useEffect(() => {
    void syncServerAgentMode('STANDARD_MAYA');
  }, [syncServerAgentMode]);

  // Elastyczna i natychmiastowa detekcja widoku mobilnego (props + viewport)
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() => {
    if (typeof isMobile === 'boolean') return isMobile;
    return typeof window !== 'undefined' ? window.innerWidth < 768 : false;
  });

  useEffect(() => {
    const handleResize = () => {
      setIsMobileViewport(typeof window !== 'undefined' ? window.innerWidth < 768 : false);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isMobileScreen = Boolean(isMobile || isMobileViewport);

  // Subskrypcja profilu i wyznaczenie autorytatywnej formy gramatycznej (on/ona)
  const [, setProfileVersion] = useState(0);
  useEffect(() => {
    const unsub = profileService.subscribe(() => {
      setProfileVersion((v) => v + 1);
    });
    return () => unsub();
  }, []);

  const activeAddressForm =
    profile?.addressForm ||
    profile?.gender ||
    profileService.getProfile()?.addressForm ||
    profileService.getProfile()?.gender;

  const [tutorState, setTutorState] = useState<TutorState>('idle');
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const isVoiceActiveRef = useRef(isVoiceActive);
  useEffect(() => {
    isVoiceActiveRef.current = isVoiceActive;
  }, [isVoiceActive]);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const isMicMutedRef = useRef(isMicMuted);
  useEffect(() => {
    isMicMutedRef.current = isMicMuted;
  }, [isMicMuted]);
  const [isTutorAudioMuted, setIsTutorAudioMuted] = useState(false);
  const isMuted = isTutorAudioMuted;

  // Głośność głosu tutorki Maya (domyślnie 1.0 = 100%)
  const [tutorVolume, setTutorVolume] = useState<number>(() => {
    return settings.voiceSettings?.volume !== undefined ? settings.voiceSettings.volume : 1.0;
  });
  const tutorVolumeRef = useRef<number>(tutorVolume);
  useEffect(() => {
    tutorVolumeRef.current = tutorVolume;
  }, [tutorVolume]);

  const [isVolumeSliderOpen, setIsVolumeSliderOpen] = useState(false);
  const isVolumeSliderOpenRef = useRef<boolean>(false);
  useEffect(() => {
    isVolumeSliderOpenRef.current = isVolumeSliderOpen;
  }, [isVolumeSliderOpen]);
  const [isDraggingVolume, setIsDraggingVolume] = useState(false);
  const isDraggingVolumeRef = useRef<boolean>(false);
  const volumeTrackRef = useRef<HTMLDivElement | null>(null);
  const bottomBarVolumeTrackRef = useRef<HTMLDivElement | null>(null);
  const currentTrackElementRef = useRef<HTMLDivElement | null>(null);
  const volumeLeaveTimerRef = useRef<any>(null);
  const prevVolumeRef = useRef<number>(
    settings.voiceSettings?.volume !== undefined && settings.voiceSettings.volume > 0
      ? settings.voiceSettings.volume
      : 1.0
  );
  const volumeContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomBarVolumeContainerRef = useRef<HTMLDivElement | null>(null);

  // Zamykanie rozwiniętego suwaka po kliknięciu poza elementem — z blokadą barge-in (zero przerywania mowy Mayi)
  useEffect(() => {
    if (!isVolumeSliderOpen) return;
    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      if (isDraggingVolumeRef.current) return;
      const target = e.target as Node;
      const inCorner = volumeContainerRef.current && volumeContainerRef.current.contains(target);
      const inBottomBar = bottomBarVolumeContainerRef.current && bottomBarVolumeContainerRef.current.contains(target);
      if (!inCorner && !inBottomBar) {
        voiceService.markVolumeAdjusting();
        isVolumeSliderOpenRef.current = false;
        setIsVolumeSliderOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutsideClick as any);
    return () => window.removeEventListener('pointerdown', handleOutsideClick as any);
  }, [isVolumeSliderOpen]);

  useEffect(() => {
    return () => {
      if (volumeLeaveTimerRef.current) {
        clearTimeout(volumeLeaveTimerRef.current);
        volumeLeaveTimerRef.current = null;
      }
    };
  }, []);

  // Powiadomienie o wyciszonym mikrofonie na górze ekranu co 20 sekund (Etap 5/15)
  const [showMutedReminder, setShowMutedReminder] = useState(false);
  const mutedReminderTimeoutRef = useRef<any>(null);

  useEffect(() => {
    if (!isVoiceActive || !isMicMuted) {
      setShowMutedReminder(false);
      if (mutedReminderTimeoutRef.current) {
        clearTimeout(mutedReminderTimeoutRef.current);
        mutedReminderTimeoutRef.current = null;
      }
      return;
    }

    // Pętla przypomnienia co 20 sekund o wyciszonym mikrofonie
    const interval = setInterval(() => {
      setShowMutedReminder(true);
      if (mutedReminderTimeoutRef.current) {
        clearTimeout(mutedReminderTimeoutRef.current);
      }
      mutedReminderTimeoutRef.current = setTimeout(() => {
        setShowMutedReminder(false);
        mutedReminderTimeoutRef.current = null;
      }, 4000);
    }, 20000);

    return () => {
      clearInterval(interval);
      if (mutedReminderTimeoutRef.current) {
        clearTimeout(mutedReminderTimeoutRef.current);
        mutedReminderTimeoutRef.current = null;
      }
    };
  }, [isVoiceActive, isMicMuted]);

  // Śledzenie postępu czytanego tekstu (synchroniczny 4-linijkowy teleprompter z 1-linijkowym scrollem na żywo)
  const [speechProgress, setSpeechProgress] = useState<SpeechProgressInfo>({
    activePhrase: '',
    phraseIndex: 0,
    totalPhrases: 0,
    fullText: '',
    totalSpokenChars: 0,
    progress: 0
  });
  const [liveSpokenChars, setLiveSpokenChars] = useState<number>(0);
  const speakingStartedAtRef = useRef<number>(0);
  const prevTurnTextRef = useRef<string>('');
  const wasSpeakingActiveRef = useRef<boolean>(false);

  useEffect(() => {
    const unsub = voiceService.subscribeSpeechProgress((info) => {
      setSpeechProgress(info);
      if (info.activePhrase) {
        setSpokenPhrase(info.activePhrase);
        if (activeAgentModeRef.current === 'STANDARD_MAYA' && selectedEngine === 'kerykio') {
          setCaptionSpeaker('tutor');
          setLiveCaption(info.fullText || info.activePhrase);
          if (info.fullText) {
            setLastTutorExplanation(info.fullText);
          }
        }
      }
    });
    return () => unsub();
  }, [selectedEngine]);

  const [isOnline, setIsOnline] = useState(networkService.isOnline());
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [isPermissionError, setIsPermissionError] = useState(false);
  const [hasNoMicrophone, setHasNoMicrophone] = useState(false);

  // Pop-up wznawiania rozmowy po powrocie do Tutora (5-sekundowe odliczanie lub kliknięcie Kontynuuj/Anuluj)
  const [showResumePrompt, setShowResumePrompt] = useState(false);
  const [resumeCountdown, setResumeCountdown] = useState(5);

  const handleConfirmResume = () => {
    setShowResumePrompt(false);
    setTutorState('speaking');
    voiceService.resume();
  };

  const handleCancelResume = () => {
    setShowResumePrompt(false);
    voiceService.clearPausedSpeech();
    setTutorState(isVoiceActiveRef.current ? 'listening' : 'idle');
  };

  useEffect(() => {
    if (!showResumePrompt) return;
    if (resumeCountdown <= 0) {
      handleConfirmResume();
      return;
    }
    const timer = setTimeout(() => {
      setResumeCountdown((c) => c - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [showResumePrompt, resumeCountdown]);

  // Sprawdzenie konfiguracji Tutora Maya (Etap 9.2)
  const isLockedByMode = isPersonalized === false || !isProfilePersonalized(profile) || isNonPersonalizedMode();
  const isTutorConfigured = Boolean(!isLockedByMode && profile?.isPersonalized && (profile?.mayaConfigured || profile?.tutorSettings?.configured));
  const [showUnconfiguredPopup, setShowUnconfiguredPopup] = useState<boolean>(false);

  // Pierwsza konfiguracja Maya - tylko jeśli użytkownik spersonalizował Kerykio Learn
  const [isTutorSetupOpen, setIsTutorSetupOpen] = useState<boolean>(() => {
    return !isLockedByMode && Boolean(profile?.isPersonalized) && !profile?.mayaConfigured && !profile?.tutorSettings?.configured;
  });
  useOverlayHistorySync('tutor_setup', isTutorSetupOpen, () => setIsTutorSetupOpen(false));
  // 3 pływające modale ustawień Tutora Maya (Silnik, Głos, Personalizacja)
  const [activeTutorModal, setActiveTutorModal] = useState<TutorModalType | null>(null);
  useOverlayHistorySync('tutor_settings_modal', Boolean(activeTutorModal), () => setActiveTutorModal(null));
  const [tutorSuccessToast, setTutorSuccessToast] = useState<string | null>(null);

  const triggerUnconfiguredGuard = () => {
    soundEffects.play('nav');
    if (profile?.isPersonalized) {
      setShowUnconfiguredPopup(true);
    }
  };

  // Załączniki graficzne do rozmowy z Tutorem (maks. 5 zdjęć) (Etap 7.2)
  const [selectedAttachments, setSelectedAttachments] = useState<Attachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Śledzenie czasu ostatniej aktywności do 10-minutowego auto-zakończenia (Etap 8.4 & 11.7)
  const lastInteractionTimeRef = useRef<number>(Date.now());
  const registerUserActivity = () => {
    lastInteractionTimeRef.current = Date.now();
    voiceService.markUiInteraction();
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    registerUserActivity();
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    if (selectedAttachments.length + files.length > 5) {
      setAttachmentError('Możesz załączyć maksymalnie 5 materiałów (zdjęć lub dokumentów) w jednej rozmowie z Tutorem.');
    } else {
      setAttachmentError(null);
    }

    const availableSlots = Math.max(0, 5 - selectedAttachments.length);
    const filesToProcess = files.slice(0, availableSlots);

    filesToProcess.forEach((file) => {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      const isImg = file.type.startsWith('image/');
      const isPdf = file.type === 'application/pdf' || ext === 'pdf';
      const isTextDoc = file.type.startsWith('text/') || ['txt', 'md', 'json', 'csv', 'py', 'js', 'ts', 'html', 'doc', 'docx'].includes(ext);

      if (!isImg && !isPdf && !isTextDoc) {
        setAttachmentError(`Format pliku „${file.name}” nie jest obsługiwany. Możesz załączyć zdjęcia (PNG, JPG, WEBP) lub dokumenty (PDF, TXT, MD, CSV, JSON).`);
        return;
      }

      if (isImg || isPdf) {
        const reader = new FileReader();
        reader.onload = () => {
          const base64 = reader.result as string;
          setSelectedAttachments((prev) => {
            if (prev.length >= 5) return prev;
            const updated: Attachment[] = [
              ...prev,
              {
                id: `tutor-att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                name: file.name,
                url: base64,
                type: isImg ? 'image' : 'file',
                size: file.size
              }
            ];
            mayaLiveService.setSessionAttachments(updated);
            return updated;
          });
          lastInteractionTimeRef.current = Date.now();
        };
        reader.readAsDataURL(file);
      } else if (isTextDoc) {
        const reader = new FileReader();
        reader.onload = () => {
          const rawText = (reader.result as string) || '';
          setSelectedAttachments((prev) => {
            if (prev.length >= 5) return prev;
            const updated: Attachment[] = [
              ...prev,
              {
                id: `tutor-att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                name: file.name,
                url: '',
                content: rawText.slice(0, 80000),
                type: 'file',
                size: file.size
              }
            ];
            mayaLiveService.setSessionAttachments(updated);
            return updated;
          });
          lastInteractionTimeRef.current = Date.now();
        };
        reader.readAsText(file);
      }
    });

    if (e.target) e.target.value = '';
  };

  const handleRemoveAttachment = (indexToRemove: number) => {
    registerUserActivity();
    setSelectedAttachments((prev) => {
      const updated = prev.filter((_, idx) => idx !== indexToRemove);
      mayaLiveService.setSessionAttachments(updated);
      return updated;
    });
    setAttachmentError(null);
  };

  // Napisy Tutora Maya
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [liveCaption, setLiveCaption] = useState<string>('');
  const [captionSpeaker, setCaptionSpeaker] = useState<'user' | 'tutor' | 'system'>('system');
  const [spokenPhrase, setSpokenPhrase] = useState<string>('');

  // Amplituda dźwięku w czasie rzeczywistym
  const [micVolume, setMicVolume] = useState(0);
  const [audioVolume, setAudioVolume] = useState(0);

  // Zegar animacji dla 3 kropek/kresek mikrofonu w stanie ON
  const [animTick, setAnimTick] = useState(0);

  // Automatycznie wykrywany przedmiot i temat z rozmowy (brak dropdowna)
  const [detectedSubject, setDetectedSubject] = useState<string>(() => {
    if (initialTopic) {
      const match = initialTopic.match(/\((.*?)\)/);
      if (match && match[1]) return match[1];
    }
    return '';
  });
  const [detectedTopic, setDetectedTopic] = useState<string>(() => {
    if (initialTopic) {
      return initialTopic.replace(/\(.*?\)/, '').trim();
    }
    return '';
  });

  // Refy do bezpiecznego zapisu sesji (także przy unmount)
  const detectedSubjectRef = useRef(detectedSubject);
  const detectedTopicRef = useRef(detectedTopic);
  const sessionDurationMinutesRef = useRef(0);

  useEffect(() => {
    detectedSubjectRef.current = detectedSubject;
  }, [detectedSubject]);

  useEffect(() => {
    detectedTopicRef.current = detectedTopic;
  }, [detectedTopic]);

  // Historia bieżącej sesji na żywo (do kontekstu AI)
  const initialSession = tutorService.getSession();
  const sessionIdRef = useRef<string>(initialSession.sessionId);
  const lastSentContextDigestRef = useRef<string | null>(null);
  const lastFinalizedSessionKeyRef = useRef<string | null>(null);
  const sessionHistoryRef = useRef<Array<{ id?: string; speaker: 'user' | 'tutor'; text: string; timestamp: string }>>(
    initialSession.messages.map((m) => ({ id: m.id, speaker: m.speaker, text: m.text, timestamp: m.timestamp }))
  );
  const [sessionStartTime] = useState<number>(initialSession.startTime || Date.now());
  const [sessionDurationMinutes, setSessionDurationMinutes] = useState(0);
  const [lastTutorExplanation, setLastTutorExplanation] = useState<string>(initialSession.lastExplanation || '');
  const [isLiveActive, setIsLiveActive] = useState<boolean>(initialSession.isLiveActive);

  // Sesja rozpoczyna się dopiero wtedy, gdy użytkownik aktywuje mikrofon i zacznie rozmowę
  const [hasSessionStarted, setHasSessionStarted] = useState<boolean>(() => {
    return initialSession.messages.some((m) => m.speaker === 'user');
  });

  useEffect(() => {
    const unsub = tutorService.subscribe((sess) => {
      setIsLiveActive(sess.isLiveActive);
      if (sess.messages.some((m) => m.speaker === 'user')) {
        setHasSessionStarted(true);
      }
    });
    return () => unsub();
  }, []);

  // Modale zakończenia sesji (2 etapy) oraz modal informacyjny Pomocy
  const [isEndConfirmationOpen, setIsEndConfirmationOpen] = useState(false);
  const [isSummaryModalOpen, setIsSummaryModalOpen] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const tutorHelpDropdownRef = useRef<HTMLDivElement>(null);

  // Pływające panele konfiguracji oraz aktywne moduły w sesji Live
  const [isFloatingQuizConfigOpen, setIsFloatingQuizConfigOpen] = useState(false);
  const [isFloatingFlashcardConfigOpen, setIsFloatingFlashcardConfigOpen] = useState(false);
  const [sessionDetectedTopics, setSessionDetectedTopics] = useState<string[]>([]);

  // Aktywne odtwarzacze w warstwie pływającej (nie zastępują Tutora!)
  const [floatingItems, setFloatingItems] = useState<FloatingModuleItem[]>([]);
  const [activeStackIndex, setActiveStackIndex] = useState<number>(0);
  const [activeFloatingQuizId, setActiveFloatingQuizId] = useState<string | null>(null);
  const [isFloatingQuizMinimized, setIsFloatingQuizMinimized] = useState<boolean>(false);

  const [activeFloatingDeckId, setActiveFloatingDeckId] = useState<string | null>(null);
  const [isFloatingDeckMinimized, setIsFloatingDeckMinimized] = useState<boolean>(false);

  // Stan rozwijanego menu zębatki ustawień Tutora (Silnik, Głos, Cele, Styl)
  const [isSettingsMenuOpen, setIsSettingsMenuOpen] = useState<boolean>(false);

  // Pływający overlay tooltip dla kapsułki Quiz/Fiszki (renderowany w portalu, by nie był ucinany przez Sidebar/overflow-hidden i natychmiast znikał po kliknięciu)
  const [activeHeaderTooltip, setActiveHeaderTooltip] = useState<{
    id: 'quiz' | 'deck';
    text: string;
    top: number;
    left: number;
    alignLeft: boolean;
  } | null>(null);
  const suppressedHeaderTooltipIdRef = useRef<'quiz' | 'deck' | null>(null);

  const showHeaderTooltip = useCallback(
    (id: 'quiz' | 'deck', text: string, target: HTMLElement, fromKeyboardFocus = false) => {
      if (suppressedHeaderTooltipIdRef.current === id) return;
      if (fromKeyboardFocus) {
        try {
          if (!target.matches(':focus-visible')) return;
        } catch {
          return;
        }
      }
      const rect = target.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const alignLeft = centerX < 120;
      setActiveHeaderTooltip({
        id,
        text,
        top: rect.bottom + 10,
        left: alignLeft ? Math.max(12, rect.left) : centerX,
        alignLeft
      });
    },
    []
  );

  const dismissHeaderTooltip = useCallback((id?: 'quiz' | 'deck', suppressUntilLeave = false) => {
    if (suppressUntilLeave && id) {
      suppressedHeaderTooltipIdRef.current = id;
    }
    setActiveHeaderTooltip((prev) => (!id || prev?.id === id ? null : prev));
  }, []);

  useEffect(() => {
    if (isFloatingQuizConfigOpen || isFloatingFlashcardConfigOpen || isSettingsMenuOpen || showHelpModal || isHistoryActive) {
      setActiveHeaderTooltip(null);
    }
  }, [isFloatingQuizConfigOpen, isFloatingFlashcardConfigOpen, isSettingsMenuOpen, showHelpModal, isHistoryActive]);
  const [isBuffering3dModel, setIsBuffering3dModel] = useState<boolean>(false);
  const [buffering3dProgress, setBuffering3dProgress] = useState<ModelLoadProgress>({
    loaded: 0,
    total: 20176320,
    percent: 0,
    fromCache: false
  });
  const [buffering3dError, setBuffering3dError] = useState<string | null>(null);
  const bufferingAbortRef = useRef<AbortController | null>(null);

  const currentAvatarMode: '2d' | '3d' =
    settings.tutorAppearance?.avatarMode === '2d' ? '2d' : '3d';
  const currentAvatar3dFraming: 'body' | 'head' =
    settings.tutorAppearance?.avatar3dFraming === 'body' ? 'body' : 'head';
  const currentAvatar3dBodyVariant: 1 | 2 =
    settings.tutorAppearance?.avatar3dBodyVariant === 2 ? 2 : 1;

  const active3dModelUrl =
    currentAvatar3dFraming === 'head'
      ? TUTOR_3D_HEAD_MODEL_URL
      : currentAvatar3dBodyVariant === 2
      ? TUTOR_3D_FULL_MODEL_URL
      : TUTOR_3D_MODEL_URL;

  const [show3dPerfWarning, setShow3dPerfWarning] = useState(false);
  const [is3dPerfWarningDismissed, setIs3dPerfWarningDismissed] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' &&
        window.sessionStorage.getItem('kerykio_tutor_3d_perf_dismissed') === 'true';
    } catch {
      return false;
    }
  });

  const dismiss3dPerfWarning = () => {
    setShow3dPerfWarning(false);
    setIs3dPerfWarningDismissed(true);
    try {
      window.sessionStorage.setItem('kerykio_tutor_3d_perf_dismissed', 'true');
    } catch {}
  };

  useEffect(() => {
    if (currentAvatarMode !== '3d' || is3dPerfWarningDismissed || !isTutorConfigured) {
      setShow3dPerfWarning(false);
      return;
    }

    let cancelled = false;
    let slowLoadTimer: number | null = null;
    let pollBufferTimer: number | null = null;
    let rafId: number | null = null;
    let warmupTimer: number | null = null;

    const alreadyInMemory = isTutor3dModelBuffered(active3dModelUrl);

    if (!alreadyInMemory) {
      const navConn = (navigator as unknown as {
        connection?: { effectiveType?: string; downlink?: number; saveData?: boolean };
      }).connection;
      const isSlowConnection = Boolean(
        navConn &&
          (navConn.saveData ||
            navConn.effectiveType === 'slow-2g' ||
            navConn.effectiveType === '2g' ||
            (typeof navConn.downlink === 'number' && navConn.downlink > 0 && navConn.downlink < 1.2))
      );

      if (isSlowConnection) {
        setShow3dPerfWarning(true);
      } else {
        slowLoadTimer = window.setTimeout(() => {
          if (!cancelled && !isTutor3dModelBuffered(active3dModelUrl)) {
            setShow3dPerfWarning(true);
          }
        }, 4500);
      }

      pollBufferTimer = window.setInterval(() => {
        if (isTutor3dModelBuffered(active3dModelUrl)) {
          if (slowLoadTimer !== null) {
            window.clearTimeout(slowLoadTimer);
            slowLoadTimer = null;
          }
          if (pollBufferTimer !== null) {
            window.clearInterval(pollBufferTimer);
            pollBufferTimer = null;
          }
        }
      }, 400);
    }

    // Monitor runtime frame pacing only after 3D has had time to settle, and skip if tab is hidden
    warmupTimer = window.setTimeout(() => {
      if (cancelled) return;
      let windowStart = performance.now();
      let lastFrame = windowStart;
      let frames = 0;
      let maxGap = 0;
      let consecutiveLowBuckets = 0;

      const tick = (now: number) => {
        if (cancelled) return;
        if (document.visibilityState !== 'visible') {
          windowStart = now;
          lastFrame = now;
          frames = 0;
          maxGap = 0;
          rafId = window.requestAnimationFrame(tick);
          return;
        }

        const delta = now - lastFrame;
        lastFrame = now;
        frames += 1;
        if (delta > maxGap) maxGap = delta;

        if (now - windowStart >= 1000) {
          const elapsedSec = (now - windowStart) / 1000;
          const fps = frames / elapsedSec;
          const modelReady = isTutor3dModelBuffered(active3dModelUrl);
          if (modelReady && (fps < 18 || maxGap > 240)) {
            consecutiveLowBuckets += 1;
            if (consecutiveLowBuckets >= 3) {
              setShow3dPerfWarning(true);
              return;
            }
          } else {
            consecutiveLowBuckets = 0;
          }
          windowStart = now;
          frames = 0;
          maxGap = 0;
        }

        rafId = window.requestAnimationFrame(tick);
      };

      rafId = window.requestAnimationFrame(tick);
    }, 2500);

    return () => {
      cancelled = true;
      if (slowLoadTimer !== null) window.clearTimeout(slowLoadTimer);
      if (pollBufferTimer !== null) window.clearInterval(pollBufferTimer);
      if (warmupTimer !== null) window.clearTimeout(warmupTimer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [currentAvatarMode, active3dModelUrl, is3dPerfWarningDismissed, isTutorConfigured]);

  const [is3dPromptDismissed, setIs3dPromptDismissed] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' &&
        window.sessionStorage.getItem('kerykio_tutor_3d_prompt_dismissed') === 'true';
    } catch {
      return false;
    }
  });

  const dismiss3dPrompt = () => {
    setIs3dPromptDismissed(true);
    try {
      window.sessionStorage.setItem('kerykio_tutor_3d_prompt_dismissed', 'true');
    } catch {}
  };

  const bufferAndApply3dAppearance = async (
    modelUrl: string,
    nextAppearance: NonNullable<UserSettings['tutorAppearance']>,
    errorMessage: string
  ) => {
    if (isTutor3dModelBuffered(modelUrl)) {
      onUpdateSettings?.({ tutorAppearance: nextAppearance });
      return;
    }

    setBuffering3dError(null);
    setBuffering3dProgress({ loaded: 0, total: 20176320, percent: 0, fromCache: false });
    setIsBuffering3dModel(true);

    const controller = new AbortController();
    bufferingAbortRef.current = controller;

    try {
      await fetchTutor3dModelBuffer(
        (progress) => {
          setBuffering3dProgress(progress);
        },
        controller.signal,
        modelUrl
      );

      if (controller.signal.aborted) return;

      onUpdateSettings?.({ tutorAppearance: nextAppearance });
      setIsBuffering3dModel(false);
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        setIsBuffering3dModel(false);
        return;
      }
      setBuffering3dError(err?.message || errorMessage);
    } finally {
      if (bufferingAbortRef.current === controller) {
        bufferingAbortRef.current = null;
      }
    }
  };

  const handleSelectAvatarMode = async (mode: '2d' | '3d') => {
    if (mode === currentAvatarMode) return;
    soundEffects.play('click');

    const baseAppearance = settings.tutorAppearance || { gender: 'female' as const };

    if (mode === '2d') {
      bufferingAbortRef.current?.abort();
      setIsBuffering3dModel(false);
      setBuffering3dError(null);
      onUpdateSettings?.({
        tutorAppearance: { ...baseAppearance, avatarMode: '2d' }
      });
      return;
    }

    const targetModelUrl =
      currentAvatar3dFraming === 'head'
        ? TUTOR_3D_HEAD_MODEL_URL
        : currentAvatar3dBodyVariant === 2
        ? TUTOR_3D_FULL_MODEL_URL
        : TUTOR_3D_MODEL_URL;
    await bufferAndApply3dAppearance(
      targetModelUrl,
      { ...baseAppearance, avatarMode: '3d', avatar3dFraming: currentAvatar3dFraming },
      'Nie udało się pobrać modelu 3D. Pozostawiono tryb 2D.'
    );
  };

  const handleSelectAvatar3dFraming = async (framing: 'body' | 'head') => {
    if (framing === currentAvatar3dFraming) return;
    soundEffects.play('click');

    const baseAppearance = settings.tutorAppearance || { gender: 'female' as const };
    const targetModelUrl =
      framing === 'head'
        ? TUTOR_3D_HEAD_MODEL_URL
        : currentAvatar3dBodyVariant === 2
        ? TUTOR_3D_FULL_MODEL_URL
        : TUTOR_3D_MODEL_URL;

    await bufferAndApply3dAppearance(
      targetModelUrl,
      { ...baseAppearance, avatarMode: '3d', avatar3dFraming: framing },
      'Nie udało się pobrać wariantu 3D.'
    );
  };

  const handleSelectAvatar3dBodyVariant = async (variant: 1 | 2) => {
    if (variant === currentAvatar3dBodyVariant) return;
    soundEffects.play('click');

    const baseAppearance = settings.tutorAppearance || { gender: 'female' as const };
    const targetModelUrl =
      variant === 2 ? TUTOR_3D_FULL_MODEL_URL : TUTOR_3D_MODEL_URL;

    await bufferAndApply3dAppearance(
      targetModelUrl,
      {
        ...baseAppearance,
        avatarMode: '3d',
        avatar3dFraming: 'body',
        avatar3dBodyVariant: variant
      },
      'Nie udało się pobrać wariantu sylwetki 3D.'
    );
  };
  const settingsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isSettingsMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (settingsMenuRef.current && !settingsMenuRef.current.contains(e.target as Node)) {
        setIsSettingsMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSettingsMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSettingsMenuOpen]);

  // Przedmiot rozpoznany przez model w tle (pusty, jeśli model jeszcze niczego nie wykrył)
  const recognizedSubject = useMemo(() => {
    if (detectedSubject && detectedSubject !== 'Wiedza ogólna') {
      return detectedSubject;
    }
    return '';
  }, [detectedSubject]);

  const currentSubject = useMemo(() => {
    return recognizedSubject || detectedSubject || '';
  }, [recognizedSubject, detectedSubject]);

  const currentTopicDisplay = useMemo(() => {
    let top = detectedTopic || '';
    if (!top || /rozmowa\s*(z\s*tutorem|swobodna|ogólna|glosowa|głosowa)?/i.test(top)) {
      return '';
    }
    if (currentSubject && top.toLowerCase() === currentSubject.toLowerCase()) {
      return '';
    }
    return top;
  }, [detectedTopic, currentSubject]);

  // Kapsułka z tematem jest widoczna TYLKO wtedy, gdy sesja się rozpoczęła i model w tle coś faktycznie rozpoznał
  const hasRecognizedTopicOrSubject = Boolean(
    hasSessionStarted && (
      (recognizedSubject && recognizedSubject.trim().length > 0) ||
      (detectedTopic && detectedTopic.trim().length > 0 && !/rozmowa\s*(z\s*tutorem|swobodna|ogólna|glosowa|głosowa)?/i.test(detectedTopic))
    )
  );

  // Warunek odblokowania tworzenia quizu i fiszek w Maya:
  // Sesja musi być rozpoczęta (włączony mikrofon) ORAZ model w tle musi rozpoznać przedmiot lub temat rozmowy
  const canCreateFromSession = Boolean(isTutorConfigured && hasSessionStarted && hasRecognizedTopicOrSubject);

  const hasAnyQuiz = floatingItems.some((it) => it.type === 'quiz') || Boolean(activeFloatingQuizId);
  const hasAnyDeck = floatingItems.some((it) => it.type === 'flashcards') || Boolean(activeFloatingDeckId);

  const isQuizExpanded = Boolean(activeFloatingQuizId && !isFloatingQuizMinimized);
  const isDeckExpanded = Boolean(activeFloatingDeckId && !isFloatingDeckMinimized);

  const isQuizActive = Boolean(isQuizExpanded || isFloatingQuizConfigOpen);
  const isDeckActive = Boolean(isDeckExpanded || isFloatingFlashcardConfigOpen);

  const minimizedItems = useMemo(() => {
    return floatingItems.filter((it) => it.isMinimized);
  }, [floatingItems]);

  useEffect(() => {
    if (minimizedItems.length > 0 && activeStackIndex >= minimizedItems.length) {
      setActiveStackIndex(minimizedItems.length - 1);
    }
  }, [minimizedItems.length, activeStackIndex]);

  // Kontekst aktywnego pytania i fiszki wstrzykiwany do Tutora na żywo
  const activeQuestionContextRef = useRef<{
    question: string;
    options?: string[];
    correctIndex?: number;
    explanation?: string;
    userAnswerIndex?: number;
    questionIndex?: number;
    totalQuestions?: number;
  } | null>(null);

  const activeFlashcardContextRef = useRef<{
    front: string;
    back: string;
    cardIndex?: number;
    totalCards?: number;
  } | null>(null);

  // Funkcja wyciągania tematów z transkrypcji sesji
  const extractSessionTopics = (): string[] => {
    const topicsSet = new Set<string>();
    if (detectedTopic && detectedTopic.trim() && !/rozmowa\s*(z\s*tutorem|swobodna)?/i.test(detectedTopic)) {
      topicsSet.add(detectedTopic.trim());
    }

    sessionHistoryRef.current.forEach((item) => {
      const topicMatch = item.text.match(/\[TOPIC:\s*([^|\]]+)\s*\|\s*([^\]]+)\]/i);
      if (topicMatch && topicMatch[2]) {
        topicsSet.add(topicMatch[2].trim());
      }
      const edTopic = activityService.detectEducationalTopic(item.text);
      if (edTopic.isEducational && edTopic.topic) {
        topicsSet.add(edTopic.topic.trim());
      }
    });

    if (topicsSet.size === 0 && recognizedSubject) {
      topicsSet.add(recognizedSubject);
    }

    return Array.from(topicsSet);
  };

  // Słowne zakończenie rozmowy ("dobra dzięki" itp.) z przejściem do wstrzymania w tle przez 10 min
  const handleVerbalSessionPause = () => {
    registerUserActivity();
    if (isUsingElevenLabs) {
      try { convControls.endSession(); } catch {}
    } else {
      mayaLiveService.endSession();
    }
    voiceService.stop();
    setIsVoiceActive(false);
    isVoiceActiveRef.current = false;
    tutorService.setLiveActive(false);
    tutorService.pauseSession();
    setTutorState('idle');
    setCaptionSpeaker('tutor');
    const wrapUpMsg = 'Dzięki za rozmowę! Wstrzymuję sesję w tle — masz 10 minut na powrót i kontynuację.';
    setLiveCaption(wrapUpMsg);
    setLastTutorExplanation(wrapUpMsg);
    if (settings.autoSpeak !== false && !isMuted) {
      voiceService.speak(wrapUpMsg, () => {}, settings.voiceSettings?.presetId || 'female-01');
    }
  };

  // Dynamiczne wykrywanie zmiany przedmiotu i tematu w czasie rzeczywistym z bieżącej mowy
  useEffect(() => {
    if (liveCaption && liveCaption.trim().length > 3) {
      const edTopic = activityService.detectEducationalTopic(liveCaption);
      if (edTopic.isEducational) {
        if (edTopic.subject) setDetectedSubject(edTopic.subject);
        if (edTopic.topic) setDetectedTopic(edTopic.topic);
        tutorService.updateTopicAndSubject(
          edTopic.topic || detectedTopicRef.current,
          edTopic.subject || detectedSubjectRef.current
        );
      }
    }
  }, [liveCaption]);

  const handleOpenQuizConfig = () => {
    if (!isTutorConfigured) {
      triggerUnconfiguredGuard();
      return;
    }
    if (!hasSessionStarted || !hasRecognizedTopicOrSubject) {
      return;
    }
    registerUserActivity();
    if (isUsingElevenLabs) {
      try { convControls.endSession(); } catch {}
    } else {
      mayaLiveService.endSession();
    }
    voiceService.stop();
    setTutorState('idle');
    const topics = extractSessionTopics();
    setSessionDetectedTopics(topics);
    setIsFloatingQuizConfigOpen(true);
  };

  const handleOpenFlashcardsConfig = () => {
    if (!isTutorConfigured) {
      triggerUnconfiguredGuard();
      return;
    }
    if (!hasSessionStarted || !hasRecognizedTopicOrSubject) {
      return;
    }
    registerUserActivity();
    if (isUsingElevenLabs) {
      try { convControls.endSession(); } catch {}
    } else {
      mayaLiveService.endSession();
    }
    voiceService.stop();
    setTutorState('idle');
    const topics = extractSessionTopics();
    setSessionDetectedTopics(topics);
    setIsFloatingFlashcardConfigOpen(true);
  };

  const handleMinimizeQuiz = (id: string) => {
    setIsFloatingQuizMinimized(true);
    setFloatingItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, isMinimized: true } : it))
    );
  };

  const handleMinimizeDeck = (id: string) => {
    setIsFloatingDeckMinimized(true);
    setFloatingItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, isMinimized: true } : it))
    );
  };

  const handleCloseItem = (item: FloatingModuleItem) => {
    if (item.type === 'quiz') {
      if (activeFloatingQuizId === item.id) {
        setActiveFloatingQuizId(null);
      }
    } else {
      if (activeFloatingDeckId === item.id) {
        setActiveFloatingDeckId(null);
      }
    }
    setFloatingItems((prev) => prev.filter((it) => it.id !== item.id));
    setActiveStackIndex((prev) => Math.max(0, prev - 1));
  };

  const handleExpandItem = (item: FloatingModuleItem) => {
    soundEffects.play('popupOpen');
    setFloatingItems((prev) =>
      prev.map((it) => (it.id === item.id ? { ...it, isMinimized: false } : { ...it, isMinimized: true }))
    );
    if (item.type === 'quiz') {
      setActiveFloatingQuizId(item.id);
      setIsFloatingQuizMinimized(false);
      setIsFloatingDeckMinimized(true);
    } else {
      setActiveFloatingDeckId(item.id);
      setIsFloatingDeckMinimized(false);
      setIsFloatingQuizMinimized(true);
    }
  };

  const handleHeaderQuizClick = () => {
    handleOpenQuizConfig();
  };

  const handleHeaderDeckClick = () => {
    handleOpenFlashcardsConfig();
  };

  // AbortController do natychmiastowego przerwania generowania przy wejściu w słowo
  const abortControllerRef = useRef<AbortController | null>(null);

  // Rzeczywisty licznik aktywnego czasu nauki na żywo (naliczany tylko gdy sesja jest LIVE i karta jest widoczna)
  const activeSecondsRef = useRef<number>(0);
  const [, setActiveSeconds] = useState<number>(0);

  useEffect(() => {
    if (!isVoiceActive || isLockedByMode) return;

    studyTimerService.startSession({
      sessionId: sessionIdRef.current,
      module: 'tutor',
      subject: detectedSubjectRef.current || settings.tutorSettings?.leadingSubjects?.[0] || undefined,
      topic: detectedTopicRef.current || 'Rozmowa na żywo z Tutorem Maya',
      linkedTutorSessionId: sessionIdRef.current
    });

    const interval = setInterval(() => {
      // Naliczaj sekundy tylko gdy sesja na żywo jest aktywna i karta jest aktywna (brak naliczania w tle / zminimalizowanym oknie)
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        activeSecondsRef.current += 1;
        setActiveSeconds(activeSecondsRef.current);
        const mins = Number((activeSecondsRef.current / 60).toFixed(2));
        setSessionDurationMinutes(mins);
        sessionDurationMinutesRef.current = mins;
      }
    }, 1000);

    return () => {
      clearInterval(interval);
      studyTimerService.stopSession({ skipPersist: true });
    };
  }, [isVoiceActive]);

  // 5-sekundowa detekcja ciszy w trakcie aktywnej rozmowy Live:
  // Jeśli użytkownik ani Maya nie mówią przez 5 sekund, stan zmienia się na subtelne "Nasłuchuję..."
  const lastActiveSpeechTimeRef = useRef<number>(Date.now());
  const [isFiveSecondSilence, setIsFiveSecondSilence] = useState(false);
  const isUserSpeaking = isVoiceActive && !isMicMuted && micVolume > 0.04 && !convMode.isSpeaking;

  useEffect(() => {
    if (!isVoiceActive) {
      setIsFiveSecondSilence(false);
      return;
    }

    const checkSilence = setInterval(() => {
      if (!isVoiceActive) return;
      if (convMode.isSpeaking || tutorState === 'speaking' || isUserSpeaking) {
        lastActiveSpeechTimeRef.current = Date.now();
        lastInteractionTimeRef.current = Date.now();
        if (isFiveSecondSilence) setIsFiveSecondSilence(false);
        return;
      }
      const silenceDuration = Date.now() - lastActiveSpeechTimeRef.current;
      if (silenceDuration >= 5000 && !isFiveSecondSilence) {
        setIsFiveSecondSilence(true);
      }
    }, 500);

    return () => clearInterval(checkSilence);
  }, [isVoiceActive, convMode.isSpeaking, tutorState, isUserSpeaking, isFiveSecondSilence]);

  // Płynna pętla animacji 60 FPS dla 3 organicznych kropek/kresek mikrofonu ON
  useEffect(() => {
    if (!isVoiceActive || isLockedByMode) return;
    let animId: number;
    const loop = () => {
      setAnimTick((t) => (t + 1) % 10000);
      animId = requestAnimationFrame(loop);
    };
    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, [isVoiceActive]);

  // Monitorowanie połączenia sieciowego
  useEffect(() => {
    const unsubscribe = networkService.subscribe((online) => {
      setIsOnline(online);
      if (!online) {
        setNetworkError('Brak połączenia z internetem. Tutor AI Live wymaga aktywnej sieci.');
        voiceService.stop();
        setTutorState('error');
      } else {
        setNetworkError(null);
        if (tutorState === 'error') setTutorState('idle');
      }
    });
    return () => unsubscribe();
  }, [tutorState]);

  // Subskrypcje MayaLiveService (ElevenLabs Conversational AI) i VoiceService (animacje / powitanie)
  useEffect(() => {
    const unsubStatus = mayaLiveService.subscribeStatus((status, error) => {
      setTutorState(status);
      const active = ['connecting', 'connected', 'listening', 'speaking', 'thinking', 'interrupted'].includes(status);
      setIsVoiceActive(active);
      isVoiceActiveRef.current = active;
      tutorService.setLiveActive(active);

      if (error) {
        setNetworkError(error);
        if (error.includes('kłódki') || error.includes('zablokowany') || error.includes('odrzucony') || error.includes('zezwól')) {
          setIsPermissionError(true);
        } else {
          setIsPermissionError(false);
        }
      } else if (status !== 'error') {
        setNetworkError(null);
        setIsPermissionError(false);
      }
    });

    const unsubCaption = mayaLiveService.subscribeCaption((caption, speaker) => {
      setCaptionSpeaker(speaker);
      setLiveCaption(caption);
      if (speaker === 'tutor') {
        setSpokenPhrase(caption);
        setLastTutorExplanation(caption);
      }
    });

    const unsubVolume = mayaLiveService.subscribeVolume((mic, audio) => {
      setMicVolume(mic);
      setAudioVolume(audio);
    });

    let lastHandledTranscriptKey: string | null = null;
    const unsubTranscript = mayaLiveService.subscribeTranscript((transcript) => {
      sessionHistoryRef.current = transcript.map((m, idx) => ({
        id: m.id || `${sessionIdRef.current}-msg-${idx}`,
        speaker: m.sender === 'user' ? 'user' : 'tutor',
        text: m.text,
        timestamp: m.timestamp
      }));

      const lastMsg = transcript[transcript.length - 1];
      const msgKey = lastMsg ? `${lastMsg.timestamp}_${lastMsg.sender}_${lastMsg.text.length}` : null;
      if (lastMsg && msgKey !== lastHandledTranscriptKey) {
        lastHandledTranscriptKey = msgKey;

        if (lastMsg.sender === 'user') {
          const userText = lastMsg.text.toLowerCase();
          if (/zrób.*quiz|stwórz.*quiz|przygotuj.*quiz|przepytaj mnie|daj.*quiz/i.test(userText)) {
            handleOpenQuizConfig();
          } else if (/zrób.*fiszk|stwórz.*fiszk|przygotuj.*fiszk|daj.*fiszk/i.test(userText)) {
            handleOpenFlashcardsConfig();
          } else if (/(dobra\s*,?\s*dzięki|dzięki\s*,?\s*to\s*wszystko|dziękuj[eę]\s*,?\s*na\s*razie|dzięki\s*,?\s*na\s*dzisiaj|to\s*na\s*tyle\s*,?\s*dzięki|skończył[ea]m\s*,?\s*dzięki|dzięki\s*,?\s*pa|pa\s*pa|do\s*widzenia)/i.test(userText)) {
            handleVerbalSessionPause();
          }
        }

        // Wykrycie tematu wyłącznie z nowej wiadomości o wystarczającej treści (bez wymyślania tematu z powitań)
        const topicMatch = lastMsg.text.match(/\[TOPIC:\s*([^|\]]+)\s*\|\s*([^\]]+)\]/i);
        if (topicMatch) {
          const detectedSub = topicMatch[1].trim();
          const detectedTop = topicMatch[2].trim();
          if (detectedSub) setDetectedSubject(detectedSub);
          if (detectedTop) setDetectedTopic(detectedTop);
          tutorService.updateTopicAndSubject(detectedTop || detectedTopicRef.current, detectedSub || detectedSubjectRef.current);
        } else if (
          lastMsg.text.trim().length >= 12 &&
          !/^(cześć|czesc|hej|hejka|siema|witaj|dzień dobry|dzien dobry|hello|hi|dzięki|dzieki|dziękuję|ok|okej)\b/i.test(lastMsg.text.trim())
        ) {
          const edTopic = activityService.detectEducationalTopic(lastMsg.text);
          if (edTopic.isEducational && edTopic.topic) {
            setDetectedTopic(edTopic.topic);
            if (edTopic.subject) setDetectedSubject(edTopic.subject);
          }
        }
      }

      recordSessionState();
    });

    // Powitanie lokalne TTS (gdy sesja live nie jest jeszcze aktywna)
    const unsubSpeaking = voiceService.subscribeSpeaking((speaking) => {
      if (mayaLiveService.getStatus() === 'idle') {
        if (speaking) {
          setTutorState('speaking');
        } else {
          setTutorState((prev) => (prev === 'speaking' ? 'idle' : prev));
        }
      }
    });

    return () => {
      unsubStatus();
      unsubCaption();
      unsubVolume();
      unsubTranscript();
      unsubSpeaking();
    };
  }, []);

  // Synchronizacja wybranego głosu z VoiceService (Single Source of Truth)
  useEffect(() => {
    const activeVoiceId =
      settings.voiceSettings?.presetId ||
      settings.voiceSettings?.voiceId ||
      settings.tutorSettings?.voiceId ||
      'female-01';
    voiceService.updateSettings({
      presetId: activeVoiceId,
      voiceId: activeVoiceId,
      gender: 'female',
      volume: isTutorAudioMuted ? 0 : tutorVolume,
      speed: settings.voiceSettings?.speed ?? 1.0,
      pitch: settings.voiceSettings?.pitch ?? 1.0
    });
  }, [settings.voiceSettings, settings.tutorSettings, tutorVolume, isTutorAudioMuted]);

  // Pomocnik uruchamiający powitanie i kontekst w nowej sesji
  const triggerNewSessionGreetingAndAutoConnect = async (
    topicStr: string,
    subjectStr: string,
    activeMistake?: MistakeHandoffContext | null
  ) => {
    const name = profile?.preferredName?.trim() || profileService.getProfile()?.preferredName?.trim() || 'Uczniu';
    const wouldVerb = tGender('chciałbyś', 'chciałabyś', activeAddressForm);
    const understoodVerb = tGender('rozumiałeś', 'rozumiałaś', activeAddressForm);

    let greetingText = `Cześć, ${name}! Jak się masz? O czym ${wouldVerb} dzisiaj porozmawiać lub co wytłumaczyć?`;
    if (activeMistake) {
      const mTopic = activeMistake.topic || topicStr || 'bieżące zagadnienie';
      const mSnippet = (activeMistake.mistakeDescription || '').slice(0, 110);
      greetingText = `Cześć, ${name}! Przeanalizujmy wspólnie błąd z tematu „${mTopic}”${subjectStr ? ` (${subjectStr})` : ''}. Widzę zapis pomyłki: „${mSnippet}”. Włącz mikrofon i powiedz, jak ${understoodVerb} ten krok zadania.`;
    } else if (topicStr) {
      greetingText = `Cześć, ${name}! Przejdźmy do tematu „${topicStr}”${subjectStr ? ` (${subjectStr})` : ''}. Włącz mikrofon i powiedz, od czego zaczynamy — od podstaw czy od konkretnego przykładu?`;
    }

    tutorService.setGreetingSpoken(true);
    tutorService.addMessage('tutor', greetingText);
    sessionHistoryRef.current = [
      {
        speaker: 'tutor',
        text: greetingText,
        timestamp: new Date().toISOString()
      }
    ];

    setCaptionSpeaker('tutor');
    setLiveCaption(greetingText);
    setSpokenPhrase(greetingText);
    setLastTutorExplanation(greetingText);
    voiceService.registerInterfaceGreeting(greetingText);
    voiceService.setTurnFullText(greetingText);

    const activeVoice =
      settings.voiceSettings?.presetId ||
      settings.voiceSettings?.voiceId ||
      settings.tutorSettings?.voiceId ||
      'female-01';

    // Powitanie nowej sesji — sesja właściwa (i możliwość jej zakończenia) rozpoczyna się dopiero po aktywowaniu mikrofonu przez użytkownika
    setHasSessionStarted(false);
    setIsVoiceActive(false);
    isVoiceActiveRef.current = false;
    tutorService.setLiveActive(false);
    setTutorState('idle');

    if (settings.autoSpeak !== false && !isMuted) {
      setTutorState('speaking');
      voiceService.speak(
        greetingText,
        () => {
          setTutorState(isVoiceActiveRef.current ? 'listening' : 'idle');
        },
        activeVoice
      );
    }
  };

  const handledHandoffKeyRef = useRef<string | null>(null);

  // Inicjalizacja powitania po wejściu do Tutora (oraz obsługa przekazania błędu lub tematu)
  useEffect(() => {
    if (!isTutorConfigured) return;

    const handoffKey = mistakeContext?.mistakeId
      ? `mistake:${mistakeContext.mistakeId}`
      : initialTopic
      ? `topic:${initialTopic}`
      : null;

    const hasNewHandoff = Boolean(handoffKey && handledHandoffKeyRef.current !== handoffKey);
    const isResumable = tutorService.isResumableSession();

    if (hasNewHandoff || !isResumable) {
      if (hasNewHandoff) {
        handledHandoffKeyRef.current = handoffKey;
        if (sessionHistoryRef.current.some((m) => m.speaker === 'user')) {
          recordSessionState(true);
        }
        voiceService.stop();
      }

      const topicToStart = mistakeContext?.topic
        ? mistakeContext.topic.trim()
        : initialTopic
        ? initialTopic.replace(/\(.*?\)/, '').trim()
        : '';
      const subjectToStart =
        mistakeContext?.subject ||
        (initialTopic && initialTopic.match(/\((.*?)\)/)?.[1]) ||
        settings.tutorSettings?.leadingSubjects?.[0] ||
        settings.tutorSettings?.subject ||
        '';

      const newSessId = tutorService.startLiveSession(
        topicToStart,
        subjectToStart,
        false,
        activeAgentModeRef.current
      );
      sessionAgentModeRef.current = activeAgentModeRef.current;
      sessionIdRef.current = newSessId;
      if (topicToStart) setDetectedTopic(topicToStart);
      if (subjectToStart) setDetectedSubject(subjectToStart);

      triggerNewSessionGreetingAndAutoConnect(topicToStart, subjectToStart, mistakeContext);
      return;
    }

    // Wznowienie aktywnej sesji z Mayą (Rozdział 8: do 10 minut w tle)
    const sess = tutorService.getSession();
    const restoredIdentity = resolveTutorSessionIdentity(sess);
    if (restoredIdentity.isLanguagePractice && activeAgentModeRef.current === 'STANDARD_MAYA') {
      tutorService.endLiveSession();
      const resetSessId = tutorService.startLiveSession('', '', false, 'STANDARD_MAYA');
      sessionAgentModeRef.current = 'STANDARD_MAYA';
      sessionIdRef.current = resetSessId;
      sessionHistoryRef.current = [];
      triggerNewSessionGreetingAndAutoConnect('', '');
      return;
    }
    sessionAgentModeRef.current = restoredIdentity.agentMode;
    sessionIdRef.current = sess.sessionId;
    sessionHistoryRef.current = sess.messages.map((m) => ({
      speaker: m.speaker,
      text: m.text,
      timestamp: m.timestamp
    }));
    if (sess.detectedTopic) setDetectedTopic(sess.detectedTopic);
    if (sess.detectedSubject) setDetectedSubject(sess.detectedSubject);
    if (sess.lastExplanation) {
      setLastTutorExplanation(sess.lastExplanation);
      setLiveCaption(sess.lastExplanation);
      setCaptionSpeaker('tutor');
    }

    setHasSessionStarted(true);
    tutorService.resumeSession();

    // Jeśli mowa Mayi została wstrzymana w tle — wyświetlamy pop-up z pytaniem o kontynuację i 5-sekundowym odliczaniem
    if (voiceService.hasPausedSpeech()) {
      setShowResumePrompt(true);
      setResumeCountdown(5);
    }
  }, [isTutorConfigured, initialTopic, mistakeContext?.mistakeId]);

  // Zapis sesji do historii konwersacji (z refami dla bezpieczeństwa przy unmount)
  // Reakcja na status i błędy z oficjalnego SDK ElevenLabs (gdy wybrany silnik elevenlabs)
  useEffect(() => {
    if (!isUsingElevenLabs) return;

    if (convStatus.status === 'connecting') {
      setTutorState('connecting');
      setIsVoiceActive(true);
      isVoiceActiveRef.current = true;
      setCaptionSpeaker('system');
      setLiveCaption(
        activeAgentModeRef.current === 'MAYA_LANGUAGE_PRACTICE'
          ? 'Łączenie z Maya Language Practice Tutor...'
          : 'Łączenie z Conversational AI Maya...'
      );
    } else if (convStatus.status === 'connected') {
      setIsVoiceActive(true);
      isVoiceActiveRef.current = true;
      tutorService.setLiveActive(true);
      if (convMode.isSpeaking) {
        setTutorState('speaking');
      } else if (convMode.isListening) {
        setTutorState('listening');
      } else {
        setTutorState('listening');
      }
    } else if (convStatus.status === 'error') {
      setTutorState('error');
      setIsVoiceActive(false);
      isVoiceActiveRef.current = false;
      tutorService.setLiveActive(false);
      const rawStatusMsg = convStatus.message || 'Błąd połączenia z Maya Live.';
      const errMsg =
        rawStatusMsg.includes('Server error: Unknown error') || rawStatusMsg.includes('Override for field')
          ? 'Sesja ElevenLabs Conversational AI napotkała błąd konfiguracji połączenia. Spróbuj połączyć się ponownie lub przełącz silnik na Kerykio Learn Live.'
          : rawStatusMsg;
      setNetworkError(errMsg);
      if (
        errMsg.toLowerCase().includes('permission') ||
        errMsg.toLowerCase().includes('notallowed') ||
        errMsg.toLowerCase().includes('denied') ||
        errMsg.toLowerCase().includes('zablokowan')
      ) {
        setIsPermissionError(true);
      }
    } else if (convStatus.status === 'disconnected') {
      if (isVoiceActiveRef.current) {
        setIsVoiceActive(false);
        isVoiceActiveRef.current = false;
        tutorService.setLiveActive(false);
        setTutorState('idle');
      }
    }
  }, [isUsingElevenLabs, convStatus.status, convStatus.message, convMode.isSpeaking, convMode.isListening]);

  // Reakcja na tryb mowy/słuchania z SDK
  useEffect(() => {
    if (!isUsingElevenLabs || convStatus.status !== 'connected') return;

    if (convMode.isSpeaking) {
      setTutorState('speaking');
      voiceService.notifySpeaking(true, 1);
    } else if (convMode.isListening) {
      setTutorState('listening');
      voiceService.notifySpeaking(false, 0);
    }
  }, [isUsingElevenLabs, convStatus.status, convMode.isSpeaking, convMode.isListening]);

  // Pętla odczytu natężenia dźwięku dla ElevenLabs Conversational AI + Barge-in (przerwanie)
  useEffect(() => {
    if (!isUsingElevenLabs || convStatus.status !== 'connected') return;

    let animId: number;
    let lastUiMicVol = -1;
    let lastUiUpdateMs = 0;
    let lastSpeakingFlag: number = -1;

    const poll = () => {
      try {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const outVol = Math.max(0, Math.min(1, convControls.getOutputVolume() || 0));
        const rawInVol = Math.max(0, Math.min(1, convControls.getInputVolume() || 0));
        const inVol = isMicMutedRef.current ? 0 : rawInVol;
        const freqData =
          typeof (convControls as any)?.getOutputByteFrequencyData === 'function'
            ? (convControls as any).getOutputByteFrequencyData()
            : undefined;
        const bands = computeAudioBandLevelsFromSpectrum(freqData, outVol);

        // Awatar 3D i 2D subskrybują strumień bezpośrednio przez refy (60fps bez re-renderu całego TutorView)
        voiceService.notifyAudioVolume(bands.rms);
        voiceService.notifyAudioBands(bands);
        voiceService.notifyMicVolume(inVol);

        // Aktualizuj stan React mikrofonu wyłącznie przy realnej zmianie lub co ~45ms (brak zbędnych re-renderów w ciszy)
        const normalizedIn = inVol < 0.015 ? 0 : Number(inVol.toFixed(2));
        if (
          normalizedIn !== lastUiMicVol &&
          (normalizedIn === 0 || Math.abs(normalizedIn - lastUiMicVol) >= 0.02 || now - lastUiUpdateMs >= 45)
        ) {
          lastUiMicVol = normalizedIn;
          lastUiUpdateMs = now;
          setMicVolume(normalizedIn);
        }

        if (convMode.isSpeaking) {
          const activeFlag = bands.rms > 0.045 ? 1 : 0;
          if (activeFlag !== lastSpeakingFlag) {
            lastSpeakingFlag = activeFlag;
            voiceService.notifySpeaking(true, activeFlag);
          }
        } else {
          lastSpeakingFlag = -1;
        }
      } catch {}
      animId = requestAnimationFrame(poll);
    };

    animId = requestAnimationFrame(poll);
    return () => {
      cancelAnimationFrame(animId);
      setAudioVolume(0);
      setMicVolume(0);
      voiceService.notifyAudioVolume(0);
      voiceService.notifyAudioBands({ rms: 0, low: 0, mid: 0, high: 0 });
      voiceService.notifyMicVolume(0);
    };
  }, [isUsingElevenLabs, convStatus.status, convMode.isSpeaking, convControls]);

  // Synchronizacja wyciszenia mikrofonu z SDK wyłącznie przy realnej zmianie ze strony SDK
  const prevConvInputMutedRef = useRef<boolean>(convInput.isMuted);
  useEffect(() => {
    const prevSdkMuted = prevConvInputMutedRef.current;
    prevConvInputMutedRef.current = convInput.isMuted;
    if (
      isUsingElevenLabs &&
      convStatus.status === 'connected' &&
      convInput.isMuted !== prevSdkMuted &&
      convInput.isMuted !== isMicMutedRef.current
    ) {
      setIsMicMuted(convInput.isMuted);
    }
  }, [isUsingElevenLabs, convStatus.status, convInput.isMuted]);

  // Zapis sesji do historii konwersacji (z utrwaloną w chwili utworzenia tożsamością agenta)
  const recordSessionState = (
    isCompleted: boolean = false,
    saveOptions?: { keepalive?: boolean; pushCloud?: boolean; allowSingleUserTurn?: boolean }
  ) => {
    const hasUserTurn = sessionHistoryRef.current.some((m) => m.speaker === 'user');
    if (sessionHistoryRef.current.length < 2 && !(saveOptions?.allowSingleUserTurn && hasUserTurn)) {
      return;
    }
    const sessionMode = sessionAgentModeRef.current;
    const { tutorIdentity } = resolveTutorSessionIdentity({
      agentMode: sessionMode
    });
    const sessionUsesElevenLabs =
      sessionMode === 'MAYA_LANGUAGE_PRACTICE' || selectedEngine === 'elevenlabs';
    const resolvedConversationEngine: TutorConversationEngine = sessionUsesElevenLabs
      ? 'elevenlabs'
      : 'kerykio';

    const title = detectedTopicRef.current
      ? `${detectedSubjectRef.current ? `${detectedSubjectRef.current}: ` : ''}${detectedTopicRef.current}`
      : buildDefaultTutorSessionTitle(sessionMode);

    let convId = sessionIdRef.current;
    if (sessionUsesElevenLabs) {
      try {
        const sdkId = convControls.getId();
        if (sdkId) convId = sdkId;
      } catch {}
    }

    const durationMins = Number((activeSecondsRef.current / 60).toFixed(2));
    const stableMessages = sessionHistoryRef.current.map((item, idx) => ({
      id: item.id || `${convId}-msg-${idx}`,
      sender: (item.speaker === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
      text: item.text,
      timestamp: item.timestamp
    }));

    if (onSaveTutorSession) {
      onSaveTutorSession({
        id: convId,
        title,
        detectedSubject: detectedSubjectRef.current || settings.tutorSettings?.leadingSubjects?.[0] || '',
        detectedTopic: detectedTopicRef.current || 'Rozmowa swobodna',
        durationMinutes: durationMins,
        durationSeconds: activeSecondsRef.current,
        isCompleted,
        messages: stableMessages,
        engine: resolvedConversationEngine,
        conversationEngine: resolvedConversationEngine,
        elevenlabsConversationId: sessionUsesElevenLabs ? convId : undefined,
        agentMode: sessionMode,
        tutorIdentity
      });
    }

    if ((isCompleted || saveOptions?.pushCloud || sessionUsesElevenLabs) && !isNonPersonalizedMode()) {
      const nowIso = new Date().toISOString();
      const shouldFinalizeVoice = Boolean(isCompleted || saveOptions?.pushCloud);
      const finalizeKey = `${convId}:${stableMessages.length}:${isCompleted ? 'done' : 'checkpoint'}`;

      if (shouldFinalizeVoice && hasUserTurn && lastFinalizedSessionKeyRef.current !== finalizeKey) {
        lastFinalizedSessionKeyRef.current = finalizeKey;
        void aiService.finalizeVoiceSession(
          {
            conversationId: convId,
            elevenlabsConversationId: sessionUsesElevenLabs ? convId : undefined,
            title,
            agentMode: sessionMode,
            tutorIdentity,
            conversationEngine: resolvedConversationEngine,
            detectedSubject: detectedSubjectRef.current || settings.tutorSettings?.leadingSubjects?.[0] || '',
            detectedTopic: detectedTopicRef.current || 'Rozmowa swobodna',
            durationSeconds: activeSecondsRef.current,
            durationMinutes: durationMins,
            isCompleted,
            messages: stableMessages
          },
          { keepalive: saveOptions?.keepalive }
        );
      } else {
        void aiService.upsertConversationSnapshot(
          {
            id: convId,
            title,
            type: 'tutor',
            detectedSubject: detectedSubjectRef.current || settings.tutorSettings?.leadingSubjects?.[0] || '',
            detectedTopic: detectedTopicRef.current || 'Rozmowa swobodna',
            createdAt: stableMessages[0]?.timestamp || nowIso,
            updatedAt: nowIso,
            messages: stableMessages,
            metadata: {
              conversationEngine: resolvedConversationEngine,
              elevenlabsConversationId: sessionUsesElevenLabs ? convId : undefined,
              durationMinutes: durationMins,
              isCompleted,
              agentMode: sessionMode,
              tutorIdentity
            }
          },
          { keepalive: saveOptions?.keepalive }
        );
      }
    }
  };

  // Automatyczne zakończenie sesji po 10 minutach braku aktywności (Etap 8.4 & 11.7)
  const handleAutoEndDueToInactivity = async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (isUsingElevenLabs) {
      try { convControls.endSession(); } catch {}
    } else {
      await mayaLiveService.endSession();
    }
    voiceService.stop();
    voiceService.stopListening();
    setIsVoiceActive(false);
    isVoiceActiveRef.current = false;
    tutorService.setLiveActive(false);
    setTutorState('idle');
    setCaptionSpeaker('system');
    setLiveCaption('Sesja została automatycznie zakończona po 10 minutach braku aktywności.');
    recordSessionState(true);
    tutorService.endLiveSession();
  };

  useEffect(() => {
    if (!isVoiceActive || isLockedByMode) return;

    const inactivityInterval = setInterval(() => {
      if (!isVoiceActiveRef.current) return;
      const inactiveMs = Date.now() - lastInteractionTimeRef.current;
      const TEN_MINUTES_MS = 10 * 60 * 1000;

      if (inactiveMs >= TEN_MINUTES_MS) {
        handleAutoEndDueToInactivity();
      }
    }, 15000);

    return () => clearInterval(inactivityInterval);
  }, [isVoiceActive, selectedEngine, convControls]);

  // UNMOUNT GUARD: zwolnienie zasobów audio i wstrzymanie sesji w tle (1 min bufor + 10 min karencji)
  useEffect(() => {
    const releaseLanguagePracticeOnUnload = () => {
      if (activeAgentModeRef.current === 'MAYA_LANGUAGE_PRACTICE') {
        void syncServerAgentMode('STANDARD_MAYA', { keepalive: true });
      }
    };
    window.addEventListener('pagehide', releaseLanguagePracticeOnUnload);
    window.addEventListener('beforeunload', releaseLanguagePracticeOnUnload);

    return () => {
      window.removeEventListener('pagehide', releaseLanguagePracticeOnUnload);
      window.removeEventListener('beforeunload', releaseLanguagePracticeOnUnload);
      abortPendingSessionAuth();
      isStartingConnectionRef.current = false;
      isSwitchingModeRef.current = false;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      voiceService.suspendForBackground();
      if (isUsingElevenLabs) {
        try { convControls.endSession(); } catch {}
      } else {
        mayaLiveService.endSession();
      }
      if (activeAgentModeRef.current === 'MAYA_LANGUAGE_PRACTICE') {
        void syncServerAgentMode('STANDARD_MAYA', { keepalive: true });
      }
      if (sessionHistoryRef.current.some((m) => m.speaker === 'user')) {
        recordSessionState(false, { keepalive: true, pushCloud: true, allowSingleUserTurn: true });
      }
      tutorService.pauseSession();
    };
  }, [isUsingElevenLabs, convControls, syncServerAgentMode, abortPendingSessionAuth]);

  // Budowanie bezpiecznych opcji sesji ElevenLabs z izolacją callbacków wg sekwencji przełączenia
  const buildElevenLabsStartOptions = (
    sessionData: any,
    callbackSeq: number,
    expectedMode: TutorAgentMode
  ) => {
    const isLanguagePractice = expectedMode === 'MAYA_LANGUAGE_PRACTICE';
    const isCurrentCallback = () =>
      callbackSeq === modeSwitchSeqRef.current && activeAgentModeRef.current === expectedMode;

    const startOptions: any = {
      ...(sessionData.dynamicVariables ? { dynamicVariables: sessionData.dynamicVariables } : {}),
      // Używamy wyłącznie clientOverrides (dozwolonych przez politykę bezpieczeństwa agenta ElevenLabs),
      // aby uniknąć błędu 1008 / "Server error: Unknown error" przy blokadzie override promptu/głosu.
      ...(!isLanguagePractice && sessionData.clientOverrides ? { overrides: sessionData.clientOverrides } : {}),
      onConnect: ({ conversationId }: { conversationId: string }) => {
        if (!isCurrentCallback()) {
          try { convControls.endSession(); } catch {}
          return;
        }
        if (conversationId) {
          sessionIdRef.current = conversationId;
        }
        lastFinalizedSessionKeyRef.current = null;
        if (
          !isNonPersonalizedMode() &&
          typeof sessionData?.contextualUpdate === 'string' &&
          sessionData.contextualUpdate.trim() &&
          typeof convControls?.sendContextualUpdate === 'function'
        ) {
          const digest = String(sessionData.sessionContextDigest || sessionData.contextualUpdate);
          if (lastSentContextDigestRef.current !== digest) {
            lastSentContextDigestRef.current = digest;
            try {
              convControls.sendContextualUpdate(sessionData.contextualUpdate, {
                contextId: sessionData.sessionContextDigest
              });
            } catch {}
          }
        }
        setIsVoiceActive(true);
        isVoiceActiveRef.current = true;
        if (isMicMutedRef.current && typeof convInput?.setMuted === 'function') {
          try { convInput.setMuted(true); } catch {}
        }
        tutorService.setLiveActive(true);
        setTutorState('listening');
        setCaptionSpeaker('system');
        setLiveCaption(
          isLanguagePractice
            ? 'Połączono z Maya Language Practice Tutor...'
            : 'Połączono z Mayą (ElevenLabs). Mów swobodnie — słucham Cię...'
        );
      },
      onDisconnect: () => {
        if (!isCurrentCallback()) return;
        recordSessionState(true, { keepalive: true, pushCloud: true, allowSingleUserTurn: true });
        setIsVoiceActive(false);
        isVoiceActiveRef.current = false;
        tutorService.setLiveActive(false);
        setTutorState('idle');
        setCaptionSpeaker('system');
        setLiveCaption('Sesja Maya Live została zakończona.');
        voiceService.notifySpeaking(false, 0);
        voiceService.notifyListening(false, '');
      },
      onInterruption: () => {
        if (!isCurrentCallback()) return;
        voiceService.notifyInterrupted();
        voiceService.notifySpeaking(false, 0);
        voiceService.notifyAudioVolume(0);
        setTutorState('interrupted');
        setCaptionSpeaker('system');
        setLiveCaption('Wchodzisz w słowo — słucham...');
        setTimeout(() => {
          if (!isCurrentCallback()) return;
          setTutorState((prev) => (prev === 'interrupted' ? 'listening' : prev));
        }, 250);
      },
      onMessage: (msg: { message: string; role: 'user' | 'agent' | string }) => {
        if (!isCurrentCallback()) return;
        const rawRole = (msg.role || '').toLowerCase();
        const speaker: 'user' | 'tutor' = rawRole === 'user' ? 'user' : 'tutor';
        const text = (msg.message || '').trim();
        if (!text) return;

        const item = {
          speaker,
          text,
          timestamp: new Date().toISOString()
        };
        sessionHistoryRef.current = [...sessionHistoryRef.current, item];
        tutorService.addMessage(speaker, text);

        if (speaker === 'user') {
          setCaptionSpeaker('user');
          setLiveCaption(text);
          voiceService.notifyListening(true, text);

          const userText = text.toLowerCase();
          if (/(zrób|stwórz|przygotuj|daj|rozpocznij|uruchom|chcę).*(quiz|test|sprawdzian)|(przepytaj|przetestuj|sprawdź)\s+(mnie|moją\s+wiedzę)|quiz\s+z\s+tego/i.test(userText)) {
            handleOpenQuizConfig();
          } else if (/(zrób|stwórz|przygotuj|daj|rozpocznij).*(fiszk|flashcard)/i.test(userText)) {
            handleOpenFlashcardsConfig();
          }
        } else {
          setCaptionSpeaker('tutor');
          setLiveCaption(text);
          setSpokenPhrase(text);
          setLastTutorExplanation(text);
          voiceService.notifySpokenPhrase(text);
        }

        const topicMatch = text.match(/\[TOPIC:\s*([^|\]]+)\s*\|\s*([^\]]+)\]/i);
        if (topicMatch) {
          const detectedSub = topicMatch[1].trim();
          const detectedTop = topicMatch[2].trim();
          if (detectedSub) setDetectedSubject(detectedSub);
          if (detectedTop) setDetectedTopic(detectedTop);
          tutorService.updateTopicAndSubject(
            detectedTop || detectedTopicRef.current,
            detectedSub || detectedSubjectRef.current
          );
        } else {
          const edTopic = activityService.detectEducationalTopic(text);
          if (edTopic.isEducational && edTopic.topic) {
            setDetectedTopic(edTopic.topic);
            if (edTopic.subject) setDetectedSubject(edTopic.subject);
          }
        }

        recordSessionState();
      },
      onError: (errMsg: any) => {
        if (!isCurrentCallback()) return;
        recordSessionState(false, { keepalive: true, pushCloud: true, allowSingleUserTurn: true });
        console.warn('ElevenLabs Conversational AI błąd:', errMsg);
        setIsVoiceActive(false);
        isVoiceActiveRef.current = false;
        setTutorState('error');
        const errStr = typeof errMsg === 'string' ? errMsg : errMsg?.message || JSON.stringify(errMsg);
        if (
          errStr.toLowerCase().includes('permission') ||
          errStr.toLowerCase().includes('notallowed') ||
          errStr.toLowerCase().includes('denied') ||
          errStr.toLowerCase().includes('zablokowan')
        ) {
          setIsPermissionError(true);
          setNetworkError(
            'Dostęp do mikrofonu został zablokowany. Zezwól na mikrofon w ustawieniach przeglądarki (ikona kłódki przy pasku adresu).'
          );
        } else if (errStr.toLowerCase().includes('device') || errStr.toLowerCase().includes('notfound')) {
          setIsPermissionError(false);
          setNetworkError('Nie wykryto mikrofonu w Twoim urządzeniu. Podłącz mikrofon i spróbuj ponownie.');
        } else if (
          errStr.includes('Server error: Unknown error') ||
          errStr.toLowerCase().includes('override for field')
        ) {
          setIsPermissionError(false);
          setNetworkError(
            'Sesja ElevenLabs Conversational AI została odrzucona przez serwer agenta (błąd parametrów sesji). Spróbuj połączyć się ponownie.'
          );
        } else {
          setIsPermissionError(false);
          setNetworkError(errStr || 'Błąd połączenia z Maya Live.');
        }
      }
    };

    if (sessionData.signedUrl) {
      startOptions.signedUrl = sessionData.signedUrl;
      startOptions.connectionType = 'websocket';
    } else if (sessionData.conversationToken) {
      startOptions.conversationToken = sessionData.conversationToken;
      startOptions.connectionType = 'webrtc';
    } else if (sessionData.agentId) {
      startOptions.agentId = sessionData.agentId;
    }
    return startOptions;
  };

  // Wspólny helper zamykający poprzednią sesję głosową oraz wnoszący nowy token autoryzacji (ochrona przed duplikacją połączeń)
  const resetActiveVoiceConnections = async (abortPendingAuth: boolean = true) => {
    if (abortPendingAuth) {
      abortPendingSessionAuth();
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    voiceService.clearQueue();
    voiceService.stop();
    voiceService.stopListening();
    try { convControls.endSession(); } catch {}
    await mayaLiveService.endSession();
  };

  // Bezpieczne przełączanie między standardową Mayą a trybem Maya Language Practice Tutor
  const handleToggleLanguagePracticeMode = async () => {
    if (!isTutorConfigured) {
      triggerUnconfiguredGuard();
      return;
    }
    if (isSwitchingModeRef.current || isSwitchingAgentMode) return;
    isSwitchingModeRef.current = true;
    isStartingConnectionRef.current = false;
    registerUserActivity();
    soundEffects.play('click');

    const switchSeq = ++modeSwitchSeqRef.current;
    const prevMode = activeAgentModeRef.current;
    const nextMode: TutorAgentMode =
      prevMode === 'MAYA_LANGUAGE_PRACTICE' ? 'STANDARD_MAYA' : 'MAYA_LANGUAGE_PRACTICE';

    try {
      // Zawsze najpierw bezpiecznie wyciszamy i zamykamy aktywne połączenie / audio poprzedniego agenta
      await resetActiveVoiceConnections(true);

      setIsVoiceActive(false);
      isVoiceActiveRef.current = false;
      tutorService.setLiveActive(false);
      setTutorState('idle');
      setSpokenPhrase('');
      setLanguagePracticeError(null);

      if (nextMode === 'STANDARD_MAYA') {
        if (sessionHistoryRef.current.some((m) => m.speaker === 'user')) {
          recordSessionState(true);
        }
        sessionHistoryRef.current = [];
        setLastTutorExplanation('');
        voiceService.setTurnFullText('');
        tutorService.endLiveSession();
        const restoredSessId = tutorService.startLiveSession(
          detectedTopicRef.current || '',
          detectedSubjectRef.current || '',
          false,
          'STANDARD_MAYA'
        );
        sessionAgentModeRef.current = 'STANDARD_MAYA';
        sessionIdRef.current = restoredSessId;
        lastSentContextDigestRef.current = null;
        lastFinalizedSessionKeyRef.current = null;
        activeAgentModeRef.current = 'STANDARD_MAYA';
        setTutorAgentMode('STANDARD_MAYA');
        await syncServerAgentMode('STANDARD_MAYA');
        if (switchSeq !== modeSwitchSeqRef.current) return;
        setCaptionSpeaker('system');
        setLiveCaption(
          `Przywrócono standardowy tryb Tutora Maya (${
            selectedEngine === 'elevenlabs' ? 'ElevenLabs Conversational AI' : 'Kerykio Learn Live'
          }).`
        );
        return;
      }

      if (!isOnline) {
        setLanguagePracticeError('Brak połączenia z internetem. Tryb ćwiczeń językowych wymaga sieci.');
        return;
      }

      setIsSwitchingAgentMode(true);
      setCaptionSpeaker('system');
      setLiveCaption('Przełączanie na Maya Language Practice Tutor...');

      const authCtrl = new AbortController();
      sessionAuthAbortRef.current = authCtrl;

      const sessionResponse = await fetch('/api/tutor/maya/session', {
        method: 'POST',
        headers: aiService.getRequestHeaders(),
        credentials: 'include',
        signal: authCtrl.signal,
        body: JSON.stringify({
          agentMode: 'MAYA_LANGUAGE_PRACTICE',
          conversationId: sessionIdRef.current,
          transient: isNonPersonalizedMode(),
          isReconnect: sessionHistoryRef.current.length > 0,
          userProfile: profile,
          tutorSettings: settings.tutorSettings,
          personalizationPreferences: settings.personalizationPreferences,
          activeTopic: mistakeContext?.topic || detectedTopic,
          activeSubject: mistakeContext?.subject || detectedSubject
        })
      });

      const sessionData = await sessionResponse.json().catch(() => ({}));
      if (switchSeq !== modeSwitchSeqRef.current) return;

      if (!sessionResponse.ok || !sessionData.success || sessionData.agentMode !== 'MAYA_LANGUAGE_PRACTICE') {
        throw new Error(
          sessionData.message ||
            'Nie udało się zainicjalizować agenta Maya Language Practice Tutor na serwerze.'
        );
      }

      if (sessionHistoryRef.current.some((m) => m.speaker === 'user')) {
        recordSessionState(true);
      }
      // Wyczyść ślad poprzedniej sesji standardowej Mayi (brak wstrzykiwania frontendowego powitania do Language Practice Tutor)
      sessionHistoryRef.current = [];
      setLastTutorExplanation('');
      voiceService.setTurnFullText('');
      tutorService.endLiveSession();
      const langPracticeSessId = tutorService.startLiveSession('', '', false, 'MAYA_LANGUAGE_PRACTICE');
      sessionAgentModeRef.current = 'MAYA_LANGUAGE_PRACTICE';
      sessionIdRef.current = langPracticeSessId;
      lastSentContextDigestRef.current = null;
      lastFinalizedSessionKeyRef.current = null;

      activeAgentModeRef.current = 'MAYA_LANGUAGE_PRACTICE';
      setTutorAgentMode('MAYA_LANGUAGE_PRACTICE');
      setHasSessionStarted(true);
      tutorService.resumeSession();

      // Dodatkowa ochrona przed zduplikowanym połączeniem tuż przed startem SDK ElevenLabs
      try { convControls.endSession(); } catch {}
      const startOptions = buildElevenLabsStartOptions(
        sessionData,
        switchSeq,
        'MAYA_LANGUAGE_PRACTICE'
      );
      convControls.startSession(startOptions);
    } catch (err: any) {
      if (err?.name === 'AbortError' || switchSeq !== modeSwitchSeqRef.current) return;
      activeAgentModeRef.current = prevMode;
      setTutorAgentMode(prevMode);
      setTutorState('idle');
      setLanguagePracticeError(
        err?.message || 'Nie udało się przełączyć na Maya Language Practice Tutor.'
      );
    } finally {
      sessionAuthAbortRef.current = null;
      isSwitchingModeRef.current = false;
      if (switchSeq === modeSwitchSeqRef.current) {
        setIsSwitchingAgentMode(false);
      }
    }
  };

  // Przełączanie sesji Live z Mayą
  const handleToggleMic = async () => {
    if (!isTutorConfigured) {
      triggerUnconfiguredGuard();
      return;
    }
    registerUserActivity();

    // Jeśli Maya akurat mówi powitanie lokalne, natychmiast je uciszamy
    voiceService.stopAudioOnly();
    voiceService.clearQueue();

    if (isVoiceActive || isStartingConnectionRef.current || tutorState === 'connecting' || convStatus.status === 'connecting') {
      // Przejście z ON/CONNECTING -> OFF: anulowanie w trakcie łączenia lub wstrzymanie sesji w tle
      const wasConnectingOnly = !isVoiceActive && (isStartingConnectionRef.current || tutorState === 'connecting' || convStatus.status === 'connecting');
      ++modeSwitchSeqRef.current;
      isStartingConnectionRef.current = false;
      await resetActiveVoiceConnections(true);
      setIsVoiceActive(false);
      isVoiceActiveRef.current = false;
      setIsMicMuted(false);
      voiceService.setMicMuted(false);
      setShowMutedReminder(false);
      tutorService.setLiveActive(false);
      if (!wasConnectingOnly) {
        tutorService.pauseSession();
      }
      setTutorState('idle');
      setCaptionSpeaker('system');
      setLiveCaption(
        wasConnectingOnly
          ? 'Anulowano łączenie z Tutorem. Kliknij mikrofon, aby spróbować ponownie.'
          : 'Rozmowa wstrzymana w tle. Masz 10 minut na powrót.'
      );
      return;
    }

    if (isSwitchingModeRef.current || isSwitchingAgentMode) {
      return;
    }

    // Przejście z OFF -> ON: aktywacja trybu LIVE (kasowanie karencji 10 min i start sesji)
    isStartingConnectionRef.current = true;
    try {
      setHasSessionStarted(true);
      tutorService.resumeSession();

      if (!isOnline) {
        setNetworkError('Brak połączenia z internetem. Tutor AI wymaga aktywnej sieci.');
        setIsPermissionError(false);
        return;
      }

      // Pre-check bezpiecznego kontekstu HTTPS (wymaganego przez przeglądarki dla mikrofonu na adresach IP)
      const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
      const isLocalhost = typeof window !== 'undefined' && (
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1' ||
        window.location.hostname === '::1'
      );
      if (typeof window !== 'undefined' && !isHttps && !isLocalhost && !window.isSecureContext) {
        setNetworkError(
          `Przeglądarka blokuje mikrofon na adresie IP bez szyfrowania HTTPS. Otwórz stronę przez bezpieczny adres: https://${window.location.host}/`
        );
        setIsPermissionError(true);
        setTutorState('idle');
        setIsVoiceActive(false);
        isVoiceActiveRef.current = false;
        return;
      }

      const micSeq = modeSwitchSeqRef.current;
      const expectedMode = activeAgentModeRef.current;

      // Pre-check dostępności mikrofonu przed uruchomieniem sesji
      try {
        if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (micSeq !== modeSwitchSeqRef.current || activeAgentModeRef.current !== expectedMode) {
            return;
          }
          const hasMic = devices.some((d) => d.kind === 'audioinput');
          if (!hasMic) {
            setHasNoMicrophone(true);
            setTutorState('idle');
            setIsVoiceActive(false);
            isVoiceActiveRef.current = false;
            return;
          }
        }
      } catch (e) {
        console.warn('Błąd wykrywania mikrofonu:', e);
      }
      setHasNoMicrophone(false);

      setNetworkError(null);
      setIsPermissionError(false);
      setTutorState('connecting');
      setCaptionSpeaker('system');

      if (modeSyncPromiseRef.current) {
        await modeSyncPromiseRef.current;
        if (micSeq !== modeSwitchSeqRef.current || activeAgentModeRef.current !== expectedMode) {
          return;
        }
      }

      if (isUsingElevenLabs) {
        setLiveCaption(
          expectedMode === 'MAYA_LANGUAGE_PRACTICE'
            ? 'Łączenie z Maya Language Practice Tutor...'
            : 'Łączenie z Conversational AI Maya...'
        );
        try {
          abortPendingSessionAuth();
          const authCtrl = new AbortController();
          sessionAuthAbortRef.current = authCtrl;

          const sessionResponse = await fetch('/api/tutor/maya/session', {
            method: 'POST',
            headers: aiService.getRequestHeaders(),
            credentials: 'include',
            signal: authCtrl.signal,
            body: JSON.stringify({
              agentMode: expectedMode,
              conversationId: sessionIdRef.current,
              transient: isNonPersonalizedMode(),
              isReconnect: sessionHistoryRef.current.length > 0,
              userProfile: profile,
              tutorSettings: settings.tutorSettings,
              personalizationPreferences: settings.personalizationPreferences,
              activeTopic: mistakeContext?.topic || detectedTopic,
              activeSubject: mistakeContext?.subject || detectedSubject,
              mistakeContext: mistakeContext || undefined
            })
          });

          if (micSeq !== modeSwitchSeqRef.current || activeAgentModeRef.current !== expectedMode) {
            return;
          }

          if (!sessionResponse.ok) {
            const errData = await sessionResponse.json().catch(() => ({}));
            const msg = errData.message || `Błąd serwera (${sessionResponse.status}) przy autoryzacji sesji.`;
            setTutorState('error');
            setNetworkError(msg);
            setIsVoiceActive(false);
            isVoiceActiveRef.current = false;
            return;
          }

          const sessionData = await sessionResponse.json();
          if (micSeq !== modeSwitchSeqRef.current || activeAgentModeRef.current !== expectedMode) {
            return;
          }
          if (!sessionData.success) {
            const msg = sessionData.message || 'Nie udało się uzyskać sesji ElevenLabs.';
            setTutorState('error');
            setNetworkError(msg);
            setIsVoiceActive(false);
            isVoiceActiveRef.current = false;
            return;
          }

          // Ochrona przed równoległym otwarciem drugiej sesji ElevenLabs / KerykioLearn
          try { convControls.endSession(); } catch {}
          await mayaLiveService.endSession();
          const startOptions = buildElevenLabsStartOptions(sessionData, micSeq, expectedMode);
          convControls.startSession(startOptions);
        } catch (err: any) {
          if (err?.name === 'AbortError' || micSeq !== modeSwitchSeqRef.current) {
            return;
          }
          setTutorState('error');
          setNetworkError(err.message || 'Błąd sieci przy uruchamianiu sesji ElevenLabs.');
          setIsVoiceActive(false);
          isVoiceActiveRef.current = false;
        }
      } else {
        // Silnik Kerykio Learn (zamknij ewentualną starą sesję ElevenLabs przed startem KerykioLearn)
        try { convControls.endSession(); } catch {}
        setLiveCaption('Uruchamianie silnika Kerykio Live...');
        const res = await mayaLiveService.startSession({
          profile,
          settings,
          activeTopic: mistakeContext?.topic || detectedTopic,
          activeSubject: mistakeContext?.subject || detectedSubject,
          mistakeContext: mistakeContext || undefined,
          attachments: selectedAttachments.length > 0 ? selectedAttachments : undefined
        });

        if (micSeq !== modeSwitchSeqRef.current || activeAgentModeRef.current !== expectedMode) {
          await mayaLiveService.endSession();
          return;
        }

        if (res.success) {
          setIsVoiceActive(true);
          isVoiceActiveRef.current = true;
          tutorService.setLiveActive(true);
          setTutorState('listening');
          setCaptionSpeaker('system');
          setLiveCaption('Słucham Cię... Mów swobodnie');
        } else {
          setIsVoiceActive(false);
          isVoiceActiveRef.current = false;
          setTutorState('idle');
          if (res.isPermissionDenied) {
            setIsPermissionError(true);
            setNetworkError(
              'Dostęp do mikrofonu został zablokowany. Zezwól na mikrofon w ustawieniach przeglądarki (ikona kłódki przy pasku adresu).'
            );
          } else if ((res as any).isInsecureContext || (typeof window !== 'undefined' && !window.isSecureContext && window.location.protocol !== 'https:')) {
            setIsPermissionError(true);
            setNetworkError(
              `Przeglądarka blokuje mikrofon na adresie IP bez szyfrowania HTTPS. Otwórz stronę przez bezpieczny adres: https://${window.location.host}/`
            );
          } else {
            setNetworkError(res.error || 'Nie udało się połączyć z Maya Live.');
          }
        }
      }
    } finally {
      sessionAuthAbortRef.current = null;
      isStartingConnectionRef.current = false;
    }
  };

  // Natychmiastowe przerwanie mowy Mayi i powrót do słuchania (Barge-in)
  const handleInterruptMaya = () => {
    voiceService.clearQueue();
    voiceService.stopAudioOnly();
    setSpokenPhrase('');
    setCaptionSpeaker('system');
    setLiveCaption('Słucham Cię... Mów swobodnie');
    setTutorState('interrupted');

    if (isUsingElevenLabs) {
      try {
        convControls.sendUserActivity();
      } catch {}
      setTimeout(() => {
        setTutorState((prev) => (prev === 'interrupted' ? 'listening' : prev));
      }, 200);
    } else {
      mayaLiveService.interrupt();
    }
  };

  // Wyciszenie mikrofonu użytkownika (Etap 5) — obsługuje zarówno ElevenLabs SDK (`convInput.setMuted`) jak i silnik Kerykio Learn
  const handleToggleMicMute = () => {
    if (!isVoiceActive) return;
    registerUserActivity();
    const nextMuted = !isMicMuted;
    setIsMicMuted(nextMuted);
    isMicMutedRef.current = nextMuted;
    if (nextMuted) {
      setMicVolume(0);
    }
    try {
      if (isUsingElevenLabs && typeof convInput?.setMuted === 'function') {
        convInput.setMuted(nextMuted);
      } else if (typeof (convControls as any)?.setMicMuted === 'function') {
        (convControls as any).setMicMuted(nextMuted);
      }
    } catch (e) {
      console.warn('Błąd wyciszania mikrofonu:', e);
    }
    voiceService.setMicMuted(nextMuted);
    mayaLiveService.setMicMuted(nextMuted);
  };

  const handleSetTutorVolume = (vol: number, persistSettings: boolean = true) => {
    registerUserActivity();
    voiceService.markVolumeAdjusting();
    const clamped = Math.max(0, Math.min(1, vol));
    setTutorVolume(clamped);
    if (clamped > 0) {
      prevVolumeRef.current = clamped;
      setIsTutorAudioMuted(false);
    } else {
      setIsTutorAudioMuted(true);
    }

    if (isUsingElevenLabs) {
      try {
        (convControls as any).setVolume({ volume: clamped });
      } catch {}
    }
    voiceService.setVolume(clamped);

    if (persistSettings && onUpdateSettings) {
      onUpdateSettings({
        voiceSettings: {
          ...(settings.voiceSettings || ({} as any)),
          volume: clamped
        }
      });
    }
  };

  // Precyzyjne, płynne sterowanie suwakiem pionowym (kliknięcie i przeciąganie wskaźnikiem)
  const updateVolumeFromPointerY = (clientY: number, trackEl?: HTMLElement | null) => {
    const el = trackEl || currentTrackElementRef.current || bottomBarVolumeTrackRef.current || volumeTrackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const height = rect.height;
    if (height <= 0) return;
    // Bezpieczny zakres ruchu główki (16px średnicy, po 8px marginesu na krańcach)
    const padding = 8;
    const usableHeight = Math.max(1, height - padding * 2);
    const offsetY = rect.bottom - padding - clientY;
    const fraction = Math.max(0, Math.min(1, offsetY / usableHeight));
    handleSetTutorVolume(Math.round(fraction * 100) / 100, false);
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    registerUserActivity();
    voiceService.markVolumeAdjusting();
    voiceService.markUiInteraction();
    setIsDraggingVolume(true);
    isDraggingVolumeRef.current = true;
    currentTrackElementRef.current = e.currentTarget;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    updateVolumeFromPointerY(e.clientY, e.currentTarget);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingVolumeRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    registerUserActivity();
    voiceService.markVolumeAdjusting();
    voiceService.markUiInteraction();
    updateVolumeFromPointerY(e.clientY, e.currentTarget);
  };

  const handleTrackPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    registerUserActivity();
    voiceService.markVolumeAdjusting();
    voiceService.markUiInteraction();
    if (isDraggingVolumeRef.current) {
      isDraggingVolumeRef.current = false;
      setIsDraggingVolume(false);
      currentTrackElementRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
      // Zapisz ostateczną wartość do ustawień po zwolnieniu suwaka (aktualny ref, zero stale closure)
      if (onUpdateSettings) {
        onUpdateSettings({
          voiceSettings: {
            ...(settings.voiceSettings || ({} as any)),
            volume: tutorVolumeRef.current
          }
        });
      }
    }
  };

  const handleVolumeContainerMouseEnter = () => {
    if (!isTutorConfigured) return;
    registerUserActivity();
    voiceService.markVolumeAdjusting();
    voiceService.markUiInteraction();
    if (volumeLeaveTimerRef.current) {
      clearTimeout(volumeLeaveTimerRef.current);
      volumeLeaveTimerRef.current = null;
    }
    setIsVolumeSliderOpen(true);
  };

  const handleVolumeContainerMouseLeave = () => {
    registerUserActivity();
    voiceService.markVolumeAdjusting();
    voiceService.markUiInteraction();
    if (isDraggingVolumeRef.current) return;
    if (volumeLeaveTimerRef.current) {
      clearTimeout(volumeLeaveTimerRef.current);
    }
    volumeLeaveTimerRef.current = setTimeout(() => {
      if (!isDraggingVolumeRef.current) {
        setIsVolumeSliderOpen(false);
      }
    }, 450);
  };

  const handleVolumeWheel = (e: React.WheelEvent) => {
    if (!isTutorConfigured) return;
    e.preventDefault();
    e.stopPropagation();
    registerUserActivity();
    voiceService.markVolumeAdjusting();
    voiceService.markUiInteraction();
    const step = 0.05;
    const delta = e.deltaY < 0 ? step : -step;
    handleSetTutorVolume(Math.max(0, Math.min(1, Math.round((tutorVolume + delta) * 100) / 100)));
  };

  const handleToggleVolumeMute = () => {
    registerUserActivity();
    voiceService.markVolumeAdjusting();
    voiceService.markUiInteraction();
    if (tutorVolume > 0 && !isTutorAudioMuted) {
      prevVolumeRef.current = tutorVolume;
      handleSetTutorVolume(0);
    } else {
      const restored = prevVolumeRef.current > 0 ? prevVolumeRef.current : 1.0;
      handleSetTutorVolume(restored);
    }
  };

  // Wyciszenie dźwięku głosu tutora (Etap 5) - nie zatrzymuje mowy, płynnie ścisza do zera
  const handleToggleTutorAudioMute = () => {
    registerUserActivity();
    voiceService.markVolumeAdjusting();
    voiceService.markUiInteraction();
    const nextMuted = !isTutorAudioMuted;
    setIsTutorAudioMuted(nextMuted);
    const targetVol = nextMuted ? 0 : (prevVolumeRef.current > 0 ? prevVolumeRef.current : 1.0);
    handleSetTutorVolume(targetVol);
  };
  const handleToggleMute = handleToggleTutorAudioMute;

  // KROK 1 ZAKOŃCZENIA: Żądanie zakończenia sesji (otwiera modal potwierdzenia)
  const handleRequestEndSession = () => {
    if (!isTutorConfigured) {
      triggerUnconfiguredGuard();
      return;
    }
    registerUserActivity();
    voiceService.stopAudioOnly();
    setIsEndConfirmationOpen(true);
  };

  // KROK 2 ZAKOŃCZENIA: Potwierdzenie zakończenia sesji (zapisuje i otwiera podsumowanie)
  const handleConfirmEndSession = async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (isUsingElevenLabs) {
      try { convControls.endSession(); } catch {}
    } else {
      await mayaLiveService.endSession();
    }
    voiceService.stop();
    voiceService.stopListening();
    recordSessionState(true);
    setHasSessionStarted(false);
    tutorService.endLiveSession();
    setIsEndConfirmationOpen(false);
    setIsSummaryModalOpen(true);
    if (onClearInitialTopic) {
      onClearInitialTopic();
    }
  };

  // Przejście bezpośrednio do historii z poziomu potwierdzenia
  const handleGoToHistoryFromConfirm = async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (isUsingElevenLabs) {
      try { convControls.endSession(); } catch {}
    } else {
      await mayaLiveService.endSession();
    }
    voiceService.stop();
    voiceService.stopListening();
    recordSessionState(true);
    setHasSessionStarted(false);
    tutorService.endLiveSession();
    setIsEndConfirmationOpen(false);
    if (onClearInitialTopic) {
      onClearInitialTopic();
    }
    if (onNavigateToHistory) onNavigateToHistory();
  };

  // Rozpoczęcie nowej sesji Tutora z poziomu podsumowania lub przycisku Nowa sesja
  const handleStartNewSession = async () => {
    if (isUsingElevenLabs) {
      try { convControls.endSession(); } catch {}
    } else {
      await mayaLiveService.endSession();
    }
    setSelectedAttachments([]);
    mayaLiveService.clearPendingAttachments();
    setAttachmentError(null);
    setIsSummaryModalOpen(false);
    setHasSessionStarted(false);
    if (onClearInitialTopic) {
      onClearInitialTopic();
    }
    if (onClearMistakeContext) {
      onClearMistakeContext();
    }
    handledHandoffKeyRef.current = null;
    const defaultSubj = settings.tutorSettings?.leadingSubjects?.[0] || settings.tutorSettings?.subject || '';
    const newSessionId = tutorService.startLiveSession('', defaultSubj, false, activeAgentModeRef.current);
    sessionAgentModeRef.current = activeAgentModeRef.current;
    sessionIdRef.current = newSessionId;
    sessionHistoryRef.current = [];
    setSessionDetectedTopics([]);
    setDetectedTopic('');
    setDetectedSubject('');
    setLastTutorExplanation('');
    activeSecondsRef.current = 0;
    setActiveSeconds(0);

    await triggerNewSessionGreetingAndAutoConnect('', defaultSubj);
  };

  // Przejście do Nauki z wykrytym tematem
  const handleNavigateToLearningAction = () => {
    setIsSummaryModalOpen(false);
    if (onNavigateToLearning) {
      onNavigateToLearning(detectedTopic, detectedSubject);
    }
  };

  const tutorName = 'Maya';

  // 5 organicznych słupków fali dźwiękowej mikrofonu
  // W stanie ciszy (silent): płaskie, subtelne kreski bazowe [ ─ ─ ─ ─ ─ ] (wysokość 4px)
  // Gdy użytkownik mówi: słupki dynamicznie skalują się z rzeczywistą energią (Web Audio RMS / ElevenLabs inVol)
  const t = animTick * 0.15;
  const volScale = isUserSpeaking ? micVolume * 70 : 0;

  const barHeights = [
    Math.round(Math.max(4, Math.min(22, 4 + volScale * 0.65 + (isUserSpeaking ? Math.sin(t) * 4 : 0)))),
    Math.round(Math.max(4, Math.min(30, 4 + volScale * 0.85 + (isUserSpeaking ? Math.sin(t + 1.2) * 6 : 0)))),
    Math.round(Math.max(4, Math.min(38, 4 + volScale * 1.15 + (isUserSpeaking ? Math.sin(t + 2.4) * 8 : 0)))),
    Math.round(Math.max(4, Math.min(30, 4 + volScale * 0.90 + (isUserSpeaking ? Math.sin(t + 3.6) * 6 : 0)))),
    Math.round(Math.max(4, Math.min(22, 4 + volScale * 0.70 + (isUserSpeaking ? Math.sin(t + 4.8) * 4 : 0)))),
  ];

  // Pomocnik dzielący tekst na linijki o długości ~46 znaków (ze złamaniem na słowach) dla 4-linijkowego telepromptera
  const wrapTextToLines = (text: string, maxCharsPerLine: number = 46): string[] => {
    if (!text) return [];
    const clean = text.replace(/\[TOPIC:[^\]]+\]/gi, '').trim();
    if (!clean) return [];

    const paragraphs = clean.split('\n').filter((p) => p.trim());
    const lines: string[] = [];

    for (const paragraph of paragraphs) {
      const words = paragraph.split(/\s+/).filter(Boolean);
      let currentLine = '';

      for (const word of words) {
        if (!currentLine) {
          currentLine = word;
        } else if (currentLine.length + 1 + word.length <= maxCharsPerLine) {
          currentLine += ' ' + word;
        } else {
          lines.push(currentLine);
          currentLine = word;
        }
      }
      if (currentLine) {
        lines.push(currentLine);
      }
    }

    return lines;
  };

  const isSystemStatusCaption =
    liveCaption === 'Analizuję i przygotowuję odpowiedź...' ||
    liveCaption === 'Słucham Cię... Mów swobodnie' ||
    liveCaption === 'Uruchamianie silnika Kerykio Live...';

  const currentTurnText =
    speechProgress.fullText ||
    spokenPhrase ||
    (tutorState === 'speaking' && !isSystemStatusCaption ? liveCaption : '') ||
    (sessionHistoryRef.current.length > 0
      ? sessionHistoryRef.current[sessionHistoryRef.current.length - 1].text
      : lastTutorExplanation || (!isSystemStatusCaption ? liveCaption : '') || '');

  const isSpeakingNow =
    tutorState === 'speaking' || (isUsingElevenLabs && convMode.isSpeaking);

  useEffect(() => {
    const wasSpeaking = wasSpeakingActiveRef.current;
    wasSpeakingActiveRef.current = isSpeakingNow;
    if (isSpeakingNow && !wasSpeaking) {
      speakingStartedAtRef.current = Date.now();
    }
  }, [isSpeakingNow]);

  useEffect(() => {
    const cleanText = currentTurnText || '';
    const prevText = prevTurnTextRef.current;
    const isContinuation =
      prevText.length >= 8 && cleanText.startsWith(prevText.slice(0, Math.min(24, prevText.length)));
    prevTurnTextRef.current = cleanText;

    if (!cleanText) {
      setLiveSpokenChars(0);
      return;
    }

    if (!isContinuation) {
      const elapsedSinceSpeechStart =
        isSpeakingNow && speakingStartedAtRef.current > 0
          ? Math.max(0, Date.now() - speakingStartedAtRef.current)
          : 0;
      const initialCatchUp = Math.min(
        cleanText.length,
        Math.round((elapsedSinceSpeechStart / 1000) * 14)
      );
      setLiveSpokenChars(initialCatchUp);
    }
  }, [currentTurnText, isSpeakingNow]);

  useEffect(() => {
    if (!isSpeakingNow || !currentTurnText || speechProgress.totalSpokenChars > 0) {
      return;
    }
    const maxLen = currentTurnText.length;
    const timer = setInterval(() => {
      // Naturalne tempo mowy (~15 znaków/s) przesuwa podświetlenie i przewija teleprompter na żywo
      setLiveSpokenChars((prev) => (prev >= maxLen ? prev : Math.min(maxLen, prev + 1.35)));
    }, 90);
    return () => clearInterval(timer);
  }, [isSpeakingNow, currentTurnText, speechProgress.totalSpokenChars]);

  const effectiveSpokenChars =
    speechProgress.totalSpokenChars > 0 ? speechProgress.totalSpokenChars : liveSpokenChars;

  const teleprompterLines = useMemo(() => {
    return wrapTextToLines(currentTurnText, 42);
  }, [currentTurnText]);

  const activeLineIndex = useMemo(() => {
    if (!teleprompterLines.length) return 0;
    let charsCount = 0;
    const targetChars = effectiveSpokenChars;
    for (let i = 0; i < teleprompterLines.length; i++) {
      charsCount += teleprompterLines[i].length + 1;
      if (targetChars < charsCount) {
        return i;
      }
    }
    return Math.max(0, teleprompterLines.length - 1);
  }, [teleprompterLines, effectiveSpokenChars]);

  // Ograniczenie do max 4 linijek i płynne przewijanie o 1 linijkę w górę gdy mowa dojdzie do 3. linijki (index >= 2)
  const maxScrollLines = Math.max(0, teleprompterLines.length - 4);
  const lineScrollOffset =
    teleprompterLines.length > 4 && activeLineIndex >= 2
      ? Math.min(activeLineIndex - 1, maxScrollLines)
      : 0;

  const renderCountryFlag = (className = 'w-5 h-3.5 rounded-[3px] overflow-hidden shrink-0') => (
    <svg
      viewBox="0 0 60 36"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="0.75"
        y="0.75"
        width="58.5"
        height="34.5"
        rx="4"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeOpacity="0.85"
      />
      <path d="M2,2 L58,34 M58,2 L2,34" stroke="currentColor" strokeWidth="3.5" strokeOpacity="0.55" />
      <path d="M30,1.5 V34.5 M1.5,18 H58.5" stroke="currentColor" strokeWidth="7.5" strokeOpacity="0.95" />
    </svg>
  );

  // Wspólna konfiguracja przycisku przełącznika trybu Maya Language Practice Tutor (desktop + mobile) z pełnym wsparciem a11y i touch
  const getLanguagePracticeButtonConfig = (variant: 'desktop' | 'mobile') => {
    const isDesktop = variant === 'desktop';
    const labelText = isLanguagePracticeActive
      ? 'Wyłącz tryb Maya Language Practice Tutor'
      : 'Włącz tryb Maya Language Practice Tutor';
    const titleText = isLanguagePracticeActive
      ? 'Maya Language Practice Tutor (aktywny) — kliknij, aby wrócić do standardowej Mayi'
      : 'Przełącz na Maya Language Practice Tutor (ćwiczenia językowe)';

    const baseSizeClass = isDesktop
      ? 'hidden md:flex w-11 h-11 shadow-lg backdrop-blur-md'
      : 'md:hidden flex w-9 h-9 smoked-liquid-glass backdrop-blur-2xl';

    const stateClass = !isTutorConfigured
      ? 'border-white/5 bg-white/5 text-slate-500 opacity-50 cursor-not-allowed'
      : isLanguagePracticeActive
      ? isDesktop
        ? 'option-glass-selected border-cyan-400/60 text-cyan-100 shadow-cyan-500/25 ring-1 ring-cyan-400/35 cursor-pointer'
        : 'option-glass-selected border-cyan-400/60 text-cyan-100 shadow-[0_6px_20px_rgba(34,211,238,0.28)] cursor-pointer'
      : isDesktop
      ? 'border-white/15 bg-white/5 text-slate-200 hover:text-white hover:bg-white/10 cursor-pointer'
      : 'bg-white/[0.08] hover:bg-white/[0.15] border-white/15 hover:border-white/30 text-slate-100 hover:text-white shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.22)] cursor-pointer';

    return {
      buttonProps: {
        onClick: handleToggleLanguagePracticeMode,
        disabled: isSwitchingAgentMode,
        'aria-busy': isSwitchingAgentMode,
        'aria-label': labelText,
        title: titleText,
        className: `${baseSizeClass} rounded-full border transition-all duration-200 items-center justify-center active:scale-95 flex-shrink-0 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/85 focus-visible:ring-offset-1 focus-visible:ring-offset-slate-950 ${stateClass}`
      },
      icon: renderCountryFlag(
        `w-5 h-3.5 rounded-[3px] shadow-sm overflow-hidden shrink-0 ${
          isSwitchingAgentMode ? 'animate-pulse' : ''
        }`
      )
    };
  };

  const mobileLangPracticeBtn = getLanguagePracticeButtonConfig('mobile');
  const desktopLangPracticeBtn = getLanguagePracticeButtonConfig('desktop');

  return (
    <div className="flex flex-col h-full w-full bg-transparent text-slate-100 select-none overflow-hidden relative">
      {/* Nakładka kłódki na zablokowany interfejs Tutora Maya przy braku personalizacji Kerykio Learn */}
      {!profile?.isPersonalized && (
        <div
          onClick={() => {
            soundEffects.play('click');
            if (onNavigateToChat) onNavigateToChat();
          }}
          className="absolute inset-0 z-30 flex flex-col items-center justify-center p-4 sm:p-6 bg-slate-950/75 backdrop-blur-md text-center animate-fadeIn cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md cursor-default"
          >
            <PersonalizationLockCard
              title="Tutor Maya wymaga personalizacji"
              description="Aby korzystać z Tutora Maya, musisz najpierw spersonalizować Kerykio Learn. Na koniec tego procesu tworzone jest unikalne ID ucznia, na którym bazuje adaptacja dydaktyczna Mayi."
              onOpenPersonalization={onOpenPersonalization}
              onBack={onNavigateToChat}
              backLabel="Wróć do Czatu AI"
            />
          </div>
        </div>
      )}

      {/* Pływające okienko pop-up w centralnej części ekranu na górze: Brak personalizacji Tutora Maya gdy użytkownik jest spersonalizowany w Kerykio Learn */}
      <AnimatePresence>
        {profile?.isPersonalized && showUnconfiguredPopup && (
          <motion.div
            initial={{ opacity: 0, y: -24, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -24, scale: 0.94 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="fixed top-3 sm:top-4 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-lg p-3.5 sm:p-4 rounded-3xl border border-rose-500/70 bg-slate-900/95 text-rose-100 shadow-2xl shadow-rose-950/80 backdrop-blur-2xl flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left z-[100] animate-fadeIn"
          >
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-full bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0 shadow-lg shadow-rose-950/40">
                <AlertCircle className="w-5 h-5 text-rose-400 animate-pulse" />
              </div>
              <div className="space-y-0.5">
                <p className="text-xs sm:text-sm font-bold text-white tracking-tight">
                  Nie spersonalizowano Tutora Maya
                </p>
                <p className="text-[11px] sm:text-xs text-rose-200/90 leading-snug">
                  Żeby zacząć rozmawiać, przejdź proces personalizacji Tutora Maya.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('pop');
                  setShowUnconfiguredPopup(false);
                  setIsTutorSetupOpen(true);
                }}
                className="px-4 py-2 rounded-full bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-bold text-xs shadow-lg shadow-rose-600/30 border border-white/20 transition-all hover:scale-105 active:scale-95 cursor-pointer whitespace-nowrap"
              >
                Personalizuj Mayę
              </button>
              <button
                type="button"
                onClick={() => setShowUnconfiguredPopup(false)}
                className="w-7 h-7 rounded-full bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 hover:text-white border border-rose-500/30 flex items-center justify-center transition-all cursor-pointer"
                title="Zamknij powiadomienie"
                aria-label="Zamknij powiadomienie"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Cały interfejs Tutora Maya - rozmyty i zablokowany z widoczną zawartością pod spodem przy braku personalizacji */}
      <div className={`flex flex-col h-full w-full relative transition-all ${
        !profile?.isPersonalized ? 'filter blur-[5px] pointer-events-none select-none opacity-30' : ''
      }`}>

      {/* 1. ULTRA-KOMPAKTOWA PŁYWAJĄCA KAPSUŁKA STEROWANIA SESJĄ TUTORA (PRAWDZIWIE PŁYWAJĄCY NAGŁÓWEK BEZ SZTYWNEJ SEKCJI I BEZ PRZYCINANIA OŚWIETLENIA) */}
      <header className={`absolute top-0 left-0 right-0 ${showHelpModal ? 'z-50' : 'z-30'} pt-2.5 sm:pt-3.5 px-3 sm:px-4 md:px-6 flex items-center justify-between pointer-events-none`}>
        {/* Lewa strona: Hamburger menu na telefonie + Kapsułka Quiz i Fiszki jako najwyższy overlay */}
        <div className="flex items-center gap-1.5 sm:gap-2 z-50 pointer-events-auto">
          {onOpenSidebar && (
            <SidebarMenuButton onClick={onOpenSidebar} />
          )}

          {isHistoryActive ? (
            /* Dyskretny licznik sesji w stylu Apple Liquid Glass */
            <div className="px-3 py-1 rounded-full smoked-liquid-glass bg-white/[0.06] backdrop-blur-2xl border border-white/15 text-slate-200 text-[11px] font-medium flex items-center gap-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.28),inset_0_1px_1px_rgba(255,255,255,0.22)] flex-shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-purple-400" />
              <span>{tutorSessionsCount} {tutorSessionsCount === 1 ? 'sesja' : tutorSessionsCount < 5 ? 'sesje' : 'sesji'}</span>
            </div>
          ) : (
            /* Kapsułka aktywności: Quiz i Fiszki do Tutora Maya (pływający overlay bez ucinania etykiet i z natychmiastowym ukrywaniem po kliknięciu) */
            <div className="relative z-50 flex items-center gap-0.5 p-1 rounded-full smoked-liquid-glass bg-white/[0.06] backdrop-blur-2xl border border-white/15 shadow-[0_8px_28px_rgba(0,0,0,0.32),inset_0_1px_1px_rgba(255,255,255,0.22)] shrink-0">
              {([
                {
                  id: 'quiz' as const,
                  groupClass: 'group/quizbtn',
                  hasExisting: hasAnyQuiz,
                  isActive: isQuizActive,
                  focusRingClass: 'focus-visible:ring-indigo-400/70',
                  onOpen: handleHeaderQuizClick,
                  ariaLabel:
                    !canCreateFromSession && !hasAnyQuiz
                      ? 'Quiz z rozmowy — najpierw rozpocznij rozmowę o temacie'
                      : 'Quiz z rozmowy',
                  tooltipText:
                    !canCreateFromSession && !hasAnyQuiz
                      ? 'Rozpocznij rozmowę, aby utworzyć quiz'
                      : 'Quiz z rozmowy',
                  icon: (
                    <HelpCircle className="w-3.5 h-3.5 text-indigo-300 shrink-0 transition-transform duration-200 group-hover/quizbtn:rotate-12" />
                  )
                },
                {
                  id: 'deck' as const,
                  groupClass: 'group/deckbtn',
                  hasExisting: hasAnyDeck,
                  isActive: isDeckActive,
                  focusRingClass: 'focus-visible:ring-purple-400/70',
                  onOpen: handleHeaderDeckClick,
                  ariaLabel:
                    !canCreateFromSession && !hasAnyDeck
                      ? 'Fiszki z rozmowy — najpierw rozpocznij rozmowę o temacie'
                      : 'Fiszki z rozmowy',
                  tooltipText:
                    !canCreateFromSession && !hasAnyDeck
                      ? 'Rozpocznij rozmowę, aby utworzyć fiszki'
                      : 'Fiszki z rozmowy',
                  icon: (
                    <Layers className="w-3.5 h-3.5 text-purple-300 shrink-0 transition-transform duration-200 group-hover/deckbtn:scale-110" />
                  )
                }
              ]).map((btn) => {
                const isDisabledAction = !canCreateFromSession && !btn.hasExisting;
                return (
                  <div key={btn.id} className={`relative ${btn.groupClass} flex items-center`}>
                    <button
                      type="button"
                      aria-disabled={isDisabledAction}
                      onMouseEnter={(e) => showHeaderTooltip(btn.id, btn.tooltipText, e.currentTarget)}
                      onMouseLeave={() => {
                        if (suppressedHeaderTooltipIdRef.current === btn.id) {
                          suppressedHeaderTooltipIdRef.current = null;
                        }
                        dismissHeaderTooltip(btn.id);
                      }}
                      onFocus={(e) => showHeaderTooltip(btn.id, btn.tooltipText, e.currentTarget, true)}
                      onBlur={() => dismissHeaderTooltip(btn.id)}
                      onPointerDown={() => dismissHeaderTooltip(btn.id, true)}
                      onClick={(e) => {
                        dismissHeaderTooltip(btn.id, true);
                        e.currentTarget.blur();
                        if (!isTutorConfigured) {
                          triggerUnconfiguredGuard();
                          return;
                        }
                        if (isDisabledAction) {
                          return;
                        }
                        btn.onOpen();
                      }}
                      className={`rounded-full transition-all duration-200 flex items-center justify-center p-1.5 sm:px-2.5 focus-visible:outline-none focus-visible:ring-2 ${btn.focusRingClass} ${
                        isDisabledAction
                          ? 'opacity-40 cursor-not-allowed text-slate-400'
                          : btn.isActive
                          ? 'bg-white/[0.15] text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.3),0_4px_12px_rgba(0,0,0,0.25)] border border-white/25 cursor-pointer'
                          : 'text-slate-300 hover:text-white hover:bg-white/[0.1] cursor-pointer'
                      }`}
                      aria-label={btn.ariaLabel}
                    >
                      {btn.icon}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Środek: DOKŁADNIE WYCENTROWANA KAPSUŁKA NAWIGACYJNA [ Rozmowa Live | Historia ] — STYL APPLE LIQUID GLASS */}
        <div className="order-last w-full flex justify-center md:order-none md:w-auto md:absolute md:left-1/2 md:-translate-x-1/2 md:top-1/2 md:-translate-y-1/2 z-10 pointer-events-auto">
          <div
            role="tablist"
            aria-label="Nawigacja Tutora"
            className="tutor-tab-capsule flex items-center p-1 rounded-full smoked-liquid-glass bg-white/[0.06] backdrop-blur-2xl border border-white/15 shadow-[0_8px_28px_rgba(0,0,0,0.32),inset_0_1px_1px_rgba(255,255,255,0.22)] shrink-0"
          >
            {!isHistoryActive ? (
              <div
                role="tab"
                aria-selected="true"
                data-active="true"
                className="px-3.5 py-1 rounded-full bg-indigo-500/[0.10] text-white text-[11px] sm:text-xs font-semibold shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_16px_rgba(79,70,229,0.18)] flex items-center gap-1.5 border border-indigo-400/35"
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
                <motion.span
                  initial={{ opacity: 0, width: 0 }}
                  animate={{ opacity: 1, width: 'auto' }}
                  exit={{ opacity: 0, width: 0 }}
                  transition={{ duration: 0.22 }}
                  className="overflow-hidden whitespace-nowrap"
                >
                  Rozmowa Live
                </motion.span>
              </div>
            ) : (
              <button
                type="button"
                role="tab"
                aria-selected="false"
                onClick={onNavigateToLive}
                className="p-1.5 sm:px-2.5 rounded-full text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors duration-300 flex items-center justify-center cursor-pointer"
                title="Wróć do aktywnej sesji z Tutorem (Rozmowa Live)"
                aria-label="Rozmowa Live"
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
              </button>
            )}

            {isHistoryActive ? (
              <div
                role="tab"
                aria-selected="true"
                data-active="true"
                className="px-3.5 py-1 rounded-full bg-purple-500/[0.10] text-white text-[11px] sm:text-xs font-semibold shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_16px_rgba(168,85,247,0.18)] flex items-center gap-1.5 border border-purple-400/35"
              >
                <History className="w-3.5 h-3.5 text-purple-300" />
                <motion.span
                  initial={{ opacity: 0, width: 0 }}
                  animate={{ opacity: 1, width: 'auto' }}
                  exit={{ opacity: 0, width: 0 }}
                  transition={{ duration: 0.22 }}
                  className="overflow-hidden whitespace-nowrap"
                >
                  Historia
                </motion.span>
              </div>
            ) : onNavigateToHistory ? (
              <button
                type="button"
                role="tab"
                aria-selected="false"
                onClick={onNavigateToHistory}
                className="p-1.5 sm:px-2.5 rounded-full text-slate-300 hover:text-white hover:bg-white/[0.08] transition-colors duration-300 flex items-center justify-center cursor-pointer"
                title="Zobacz historię sesji z Tutorem (Historia)"
                aria-label="Historia"
              >
                <History className="w-3.5 h-3.5 text-purple-300" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Prawa strona: Flaga językowa (mobile) -> Nowa sesja -> Zębatka -> Zakończ sesję -> '?' w spójnym rozmiarze optycznym w-8 h-8 sm:w-9 sm:h-9 */}
        <div className="flex flex-row items-center gap-1.5 sm:gap-2 z-20 pointer-events-auto">
          {/* 0. Mobile: Kompaktowy przycisk trybu ćwiczeń językowych (Flag icon) */}
          {!isHistoryActive && (
            <button
              type="button"
              data-testid="language-practice-toggle-mobile"
              aria-pressed={isLanguagePracticeActive}
              {...mobileLangPracticeBtn.buttonProps}
            >
              {mobileLangPracticeBtn.icon}
            </button>
          )}

          {/* 1. Przycisk Nowa sesja (Maya z plusikiem w kole) */}
          <button
            type="button"
            onClick={() => {
              if (isHistoryActive && onNavigateToLive) {
                onNavigateToLive();
              }
              if (!isTutorConfigured) {
                triggerUnconfiguredGuard();
                return;
              }
              handleStartNewSession();
            }}
            className="group/newsession w-8 h-8 sm:w-9 sm:h-9 rounded-full smoked-liquid-glass bg-white/[0.07] hover:bg-white/[0.15] border border-white/15 hover:border-purple-400/40 text-white flex items-center justify-center transition-colors duration-300 shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.22)] hover:shadow-[0_10px_28px_rgba(168,85,247,0.35),inset_0_1px_1.5px_rgba(255,255,255,0.3)] backdrop-blur-2xl cursor-pointer flex-shrink-0"
            title="Nowa sesja z Tutorem Maya"
            aria-label="Nowa sesja z Tutorem Maya"
          >
            <MayaPlusIcon className="w-4 h-4" />
          </button>

          {/* 2. Przycisk Zębatka: rozwijana lista 4 ustawień płynnie jedno pod drugim w jednolitym stylu Liquid Glass */}
          <div ref={settingsMenuRef} className="relative flex items-center">
            <button
              type="button"
              onClick={() => {
                if (!isTutorConfigured) {
                  triggerUnconfiguredGuard();
                  return;
                }
                soundEffects.play('click');
                setIsSettingsMenuOpen((prev) => !prev);
              }}
              className={`group/gear w-8 h-8 sm:w-9 sm:h-9 rounded-full border transition-all duration-300 flex items-center justify-center flex-shrink-0 cursor-pointer smoked-liquid-glass backdrop-blur-2xl ${
                !isTutorConfigured
                  ? 'border-white/5 bg-white/5 text-slate-600 opacity-40 cursor-not-allowed'
                  : isSettingsMenuOpen
                  ? 'bg-white/[0.18] border-white/35 text-white shadow-[0_10px_28px_rgba(0,0,0,0.38),inset_0_1px_2px_rgba(255,255,255,0.35)] ring-1 ring-white/20'
                  : 'bg-white/[0.07] hover:bg-white/[0.15] border-white/15 hover:border-white/30 text-slate-200 hover:text-white shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.22)]'
              }`}
              title={!isTutorConfigured ? 'Najpierw spersonalizuj Tutora Maya' : 'Ustawienia Tutora Maya (silnik, głos, cele, styl)'}
              aria-label="Ustawienia Tutora Maya"
              aria-expanded={isSettingsMenuOpen}
            >
              <Settings
                className={`w-3.5 h-3.5 sm:w-4 sm:h-4 transition-transform duration-500 ease-out ${
                  isSettingsMenuOpen
                    ? 'rotate-90 group-hover/gear:rotate-180 text-white'
                    : isTutorConfigured
                    ? 'group-hover/gear:rotate-90 group-hover/gear:scale-105'
                    : ''
                }`}
              />
            </button>

            {/* Rozwijana lista: płynnie pojawiające się jedno pod drugim kuleczki w jednolitym stylu Apple Liquid Glass */}
            <AnimatePresence>
              {isSettingsMenuOpen && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  className="absolute top-full mt-2 right-0 md:left-1/2 md:-translate-x-1/2 md:right-auto flex flex-col items-center gap-1.5 z-50 pointer-events-auto"
                >
                  {[
                    {
                      id: 'engine' as TutorModalType,
                      label: isLanguagePracticeActive
                        ? 'Silnik AI (zablokowany w Language Practice)'
                        : 'Silnik AI',
                      title: isLanguagePracticeActive
                        ? 'Silnik AI zablokowany w trybie Language Practice — kliknij, aby zobaczyć szczegóły'
                        : 'Wybór silnika Tutor Maya',
                      icon: isLanguagePracticeActive ? (
                        <Lock className="w-3.5 h-3.5 text-amber-300 transition-transform duration-300 group-hover:scale-110" />
                      ) : (
                        <Cpu className="w-3.5 h-3.5 transition-transform duration-300 group-hover:scale-110" />
                      )
                    },
                    {
                      id: 'personalization' as TutorModalType,
                      label: 'Przedmioty i cele',
                      title: 'Przedmioty, cele i profil Mayi',
                      icon: <Target className="w-3.5 h-3.5 transition-transform duration-300 group-hover:scale-110" />
                    },
                    {
                      id: 'pedagogy' as TutorModalType,
                      label: 'Styl i tempo',
                      title: 'Styl dydaktyczny i tempo',
                      icon: <GraduationCap className="w-3.5 h-3.5 transition-transform duration-300 group-hover:scale-110" />
                    }
                  ].map((item, idx) => (
                    <motion.button
                      key={item.id}
                      initial={{ opacity: 0, scale: 0.78, y: -10, filter: 'blur(6px)' }}
                      animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
                      exit={{ opacity: 0, scale: 0.78, y: -8, filter: 'blur(4px)' }}
                      transition={{
                        duration: 0.22,
                        delay: idx * 0.04,
                        ease: [0.16, 1, 0.3, 1]
                      }}
                      type="button"
                      onClick={() => {
                        soundEffects.play('popupOpen');
                        setActiveTutorModal(item.id);
                        setIsSettingsMenuOpen(false);
                      }}
                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.18] border border-white/15 hover:border-white/35 text-slate-200 hover:text-white shadow-[0_8px_24px_rgba(0,0,0,0.35),inset_0_1px_1px_rgba(255,255,255,0.26)] backdrop-blur-2xl flex items-center justify-center transition-colors duration-200 cursor-pointer group relative"
                      title={item.title}
                      aria-label={item.title}
                    >
                      {item.icon}
                      <span className="absolute right-11 px-2.5 py-1 rounded-full smoked-liquid-glass bg-slate-900/90 border border-white/15 text-[10px] text-white font-medium whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-all duration-200 shadow-xl backdrop-blur-2xl">
                        {item.label}
                      </span>
                    </motion.button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 3. Zakończ sesję - w stylu Apple Liquid Glass */}
          <button
            type="button"
            disabled={!hasSessionStarted || !isTutorConfigured}
            onClick={() => {
              if (!isTutorConfigured) {
                triggerUnconfiguredGuard();
                return;
              }
              if (!hasSessionStarted) return;
              handleRequestEndSession();
            }}
            className={`group/endsession w-8 h-8 sm:w-9 sm:h-9 rounded-full border transition-all duration-300 flex items-center justify-center flex-shrink-0 smoked-liquid-glass backdrop-blur-2xl ${
              !isTutorConfigured || !hasSessionStarted
                ? 'border-white/5 bg-white/5 text-slate-600 opacity-30 cursor-not-allowed pointer-events-none'
                : 'bg-rose-500/15 hover:bg-rose-500/30 border-rose-400/30 hover:border-rose-400/60 text-rose-200 hover:text-white shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.22)] hover:shadow-[0_10px_28px_rgba(244,63,94,0.38),inset_0_1px_1.5px_rgba(255,255,255,0.3)] cursor-pointer'
            }`}
            title={
              !isTutorConfigured
                ? 'Najpierw spersonalizuj Tutora Maya'
                : !hasSessionStarted
                ? 'Włącz mikrofon i rozpocznij rozmowę, aby móc zakończyć sesję'
                : 'Zakończ sesję'
            }
            aria-label="Zakończ sesję"
          >
            <LogOut className="w-3.5 h-3.5 transition-transform duration-300 ease-out group-hover/endsession:translate-x-0.5 group-hover/endsession:scale-110" />
          </button>

          {/* 4. Przestrzenny przycisk Pomoc '?' w stylu Apple Liquid Glass z ujednoliconym panelem pomocy */}
          <div className="relative pointer-events-auto" ref={tutorHelpDropdownRef}>
            <CleanQuestionMarkBtn
              size="sm"
              isOpen={showHelpModal}
              onClick={() => {
                soundEffects.play('pop');
                setShowHelpModal((prev) => !prev);
              }}
              title="Informacje o Tutor AI Maya"
            />

            <GlassHelpOverlay
              isOpen={showHelpModal}
              onClose={() => setShowHelpModal(false)}
              historyId="tutor_help"
              placement="dropdown"
              title="Maya — Twój Tutor AI Live"
              subtitle="Aktualny przewodnik po rozmowie głosowej, trybie 3D/2D i ćwiczeniach"
              badge="Przewodnik Live"
              headerIcon={<Sparkles className="w-4 h-4" />}
              headerAccentClassName="bg-purple-500/20 border-purple-400/35 text-purple-300"
              ariaLabel="Przewodnik: Maya — Twój Tutor AI Live"
              triggerContainerRef={tutorHelpDropdownRef}
              tiles={[
                {
                  id: 'tutor-socratic',
                  title: 'Głosowy Tutor sokratyczny AI',
                  badge: 'Dialog głosowy',
                  icon: <Sparkles className="w-4 h-4 text-indigo-300" />,
                  description:
                    'Maya prowadzi rozmowę na żywo metodą sokratyczną — zamiast podawać gotowe odpowiedzi, zadaje pytania naprowadzające, wyłapuje błędy w rozumowaniu i dostosowuje wyjaśnienia do Twojego profilu ucznia.'
                },
                {
                  id: 'tutor-3d-2d',
                  title: 'Awatar 3D i rozwijany przełącznik 3D / 2D',
                  badge: '3D / 2D',
                  icon: <Eye className="w-4 h-4 text-sky-300" />,
                  description:
                    'Domyślnie aktywna jest trójwymiarowa głowa Mayi. Obok ikony napisów znajduje się przycisk 3D / 2D rozwijający się w bok o przełącznik kadru (sama głowa lub pełna sylwetka w dwóch wariantach), a przy słabszym łączu pojawia się sugestia przejścia na lekki tryb 2D.'
                },
                {
                  id: 'tutor-language-practice',
                  title: 'Tryb językowy (przycisk flagi)',
                  badge: 'Language Practice',
                  icon: <Flag className="w-4 h-4 text-cyan-300" />,
                  description:
                    'Jednolita ikona flagi na pasku uruchamia dedykowany tryb Maya Language Practice Tutor do naturalnych konwersacji w języku obcym na silniku głosowym ElevenLabs.'
                },
                {
                  id: 'tutor-barge-in',
                  title: 'Płynne mówienie i wchodzenie w słowo (Barge-in)',
                  badge: 'Na żywo',
                  icon: <Radio className="w-4 h-4 text-purple-300" />,
                  description:
                    'Mów naturalnie po włączeniu mikrofonu. Gdy chcesz przerwać wypowiedź lub od razu o coś dopytać, po prostu zacznij mówić — Maya zatrzyma głos, wysłucha Cię i odpowie na nowe pytanie.'
                },
                {
                  id: 'tutor-teleprompter',
                  title: 'Synchronizowany teleprompter pod awatarem',
                  badge: 'Napisy Live',
                  icon: <Subtitles className="w-4 h-4 text-teal-300" />,
                  description:
                    'Przycisk napisów obok kontrolki 3D/2D włącza lub ukrywa maksymalnie 4-linijkowy teleprompter pod awatarem, który na bieżąco podświetla i przewija wymawianą treść.'
                },
                {
                  id: 'tutor-settings',
                  title: '3 kapsułki ustawień pod ikoną zębatki',
                  badge: 'Personalizacja',
                  icon: <Settings className="w-4 h-4 text-amber-300" />,
                  description:
                    'Ikona zębatki w prawym górnym rogu rozwija 3 kapsułki ustawień: Silnik AI (Kerykio Learn Live lub ElevenLabs — zablokowany w trybie Language Practice), Przedmioty i cele oraz Styl i tempo.'
                },
                {
                  id: 'tutor-quiz-flashcards',
                  title: 'Quizy i Fiszki generowane z rozmowy',
                  badge: 'Ćwiczenia Live',
                  icon: <Layers className="w-4 h-4 text-violet-300" />,
                  description:
                    'Po wykryciu tematu rozmowy w lewym górnym rogu odblokowują się przyciski Quiz oraz Fiszki. Możesz także poprosić o nie głosowo podczas sesji bez opuszczania Tutora.'
                },
                {
                  id: 'tutor-images',
                  title: 'Załączanie zdjęć zadań i wykresów (do 5 zdjęć)',
                  badge: 'Wizja AI',
                  icon: <ImageIcon className="w-4 h-4 text-fuchsia-300" />,
                  description:
                    'Ikona obrazu na dolnym pasku sterowania pozwala wysłać do 5 zdjęć stron zeszytu, podręcznika lub wykresów, aby Maya przeanalizowała je i omówiła głosowo.'
                },
                {
                  id: 'tutor-history',
                  title: 'Zakończenie sesji, XP i Historia rozmów',
                  badge: 'Zapis sesji',
                  icon: <LogOut className="w-4 h-4 text-rose-300" />,
                  description:
                    'Przycisk zakończenia sesji zapisuje podsumowanie oraz postępy w profilu. Zakładka „Historia” przechowuje pełne transkrypcje rozmów, czas nauki i pozwala odsłuchać wypowiedzi Mayi.'
                }
              ] satisfies GlassHelpTileItem[]}
            />
          </div>
        </div>
      </header>

      {/* 2. ZAWARTÓŚĆ GŁÓWNA: PŁYNNE PRZEJŚCIE MIĘDZY ROZMOWĄ LIVE A HISTORIĄ (PŁYWAJĄCY PRZEZROCZYSTY NAGŁÓWEK) */}
      <div className="flex-1 flex flex-col min-h-0 w-full h-full overflow-hidden relative">
        <AnimatePresence mode="wait">
          {isHistoryActive ? (
            <motion.div
              key="tutor-history-tab"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
              className="flex-1 flex flex-col min-h-0 w-full h-full overflow-hidden"
            >
              <TutorHistoryView
                showHeader={false}
                conversations={conversations}
                activeConversationId={activeConversationId}
                onSelectConversation={onSelectConversation || (() => {})}
                onRenameConversation={onRenameConversation}
                onDeleteConversation={onDeleteConversation || (() => {})}
                onClearAllTutorSessions={onClearTutorHistory}
                onStartNewTutorSession={onNavigateToLive || (() => {})}
                onOpenSidebar={onOpenSidebar}
                settings={settings}
                profile={profile}
              />
            </motion.div>
          ) : (
            <motion.div
              key="tutor-live-tab"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
              className="flex-1 flex flex-col min-h-0 w-full overflow-visible pt-14 sm:pt-16"
            >
              {mistakeContext && (
                <div className="w-full flex justify-center items-center px-3 sm:px-6 mt-2 z-10">
                  <div className="w-full max-w-xl px-3.5 py-2 rounded-2xl smoked-liquid-glass bg-purple-500/[0.10] border border-purple-400/35 flex items-center justify-between gap-2.5 text-xs shadow-lg">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-purple-300">
                        <Sparkles className="w-3 h-3 shrink-0" />
                        <span className="truncate">Analiza błędu z Mayą • {mistakeContext.subject}</span>
                      </div>
                      <p className="text-[11px] text-slate-200 truncate mt-0.5">
                        {mistakeContext.topic}: {mistakeContext.mistakeDescription}
                      </p>
                    </div>
                    {onClearMistakeContext && (
                      <button
                        type="button"
                        onClick={onClearMistakeContext}
                        className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                        title="Ukryj pasek kontekstu błędu"
                        aria-label="Ukryj pasek kontekstu błędu"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}

      {/* 2. GŁÓWNA PRZESTRZEŃ LIVE PERSONY (BEZ PÓL TEKSTOWYCH / LIVE VOICE) */}
      <main className="flex-1 flex flex-col items-center justify-between p-3 sm:p-6 relative z-10 overflow-visible">
        {/* Powiadomienie o błędzie (sieć / mikrofon / uprawnienia) — ABSOLUTNY PŁYWAJĄCY SLOT (ZERO LAYOUT SHIFT) */}
        {networkError && (
          <div
            className={`absolute top-2 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md p-3 rounded-2xl border text-xs flex flex-col space-y-2 animate-fadeIn z-30 shadow-2xl backdrop-blur-xl ${
              isPermissionError
                ? 'bg-amber-950/85 border-amber-500/60 text-amber-100 shadow-amber-950/50'
                : 'bg-rose-950/85 border-rose-500/60 text-rose-100 shadow-rose-950/50'
            }`}
          >
            <div className="flex items-start space-x-2.5">
              <AlertCircle
                className={`w-4 h-4 flex-shrink-0 mt-0.5 ${
                  isPermissionError ? 'text-amber-400' : 'text-rose-400'
                }`}
              />
              <div className="flex-1">
                <p className="font-semibold leading-relaxed">{networkError}</p>
                {isPermissionError && (
                  <p className="text-[11px] text-amber-300/80 mt-1 leading-normal">
                    Wskazówka: Kliknij ikonę kłódki 🔒 przy pasku adresu, przełącz Mikrofon na „Zezwalaj”, a następnie kliknij „Spróbuj ponownie”.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setNetworkError(null);
                  setIsPermissionError(false);
                }}
                className="text-slate-400 hover:text-white p-1 rounded-lg"
                title="Zamknij"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {isPermissionError && (
              <div className="pt-1 flex items-center justify-end gap-2">
                {typeof window !== 'undefined' && window.location.protocol !== 'https:' && (
                  <button
                    type="button"
                    onClick={() => {
                      window.location.href = window.location.href.replace('http:', 'https:');
                    }}
                    className="px-3 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-[11px] shadow-sm transition-colors"
                  >
                    Przełącz na HTTPS 🔒
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleToggleMic}
                  className="px-3 py-1 rounded-xl bg-amber-500/30 hover:bg-amber-500/50 text-amber-100 font-semibold text-[11px] border border-amber-400/40 transition-colors"
                >
                  Spróbuj ponownie
                </button>
              </div>
            )}
          </div>
        )}

        {/* Pływające powiadomienie o braku mikrofonu na górze ekranu w kształcie kapsułki Liquid Glass */}
        {hasNoMicrophone && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md px-4 py-2.5 rounded-full smoked-liquid-glass bg-rose-500/20 border border-rose-400/40 text-rose-100 text-xs shadow-[0_14px_34px_rgba(0,0,0,0.45),inset_0_1px_2px_rgba(255,255,255,0.28)] backdrop-blur-2xl z-30 flex items-center justify-between gap-3 animate-fadeIn">
            <div className="flex items-center space-x-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-rose-500/30 border border-rose-400/40 flex items-center justify-center flex-shrink-0">
                <AlertCircle className="w-4 h-4 text-rose-200" />
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-white truncate">Nie wykryto mikrofonu</p>
                <p className="text-[11px] text-rose-200/90 truncate">Podłącz mikrofon i spróbuj ponownie.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setHasNoMicrophone(false);
                handleToggleMic();
              }}
              className="px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white font-semibold text-[11px] border border-white/25 transition-all flex-shrink-0 hover:scale-105 active:scale-95 cursor-pointer"
            >
              Spróbuj ponownie
            </button>
          </div>
        )}


        {/* Wskaźnik aktywnego trybu Maya Language Practice Tutor oraz ewentualny komunikat błędu przełączenia */}
        <AnimatePresence>
          {(isLanguagePracticeActive || isSwitchingAgentMode || languagePracticeError) && (
            <motion.div
              initial={{ opacity: 0, y: -12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.96 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col items-center gap-1.5 mt-1 z-20 pointer-events-auto px-3"
            >
              {(isLanguagePracticeActive || isSwitchingAgentMode) && (
                <div
                  data-testid="language-practice-indicator"
                  role="status"
                  aria-live="polite"
                  className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full smoked-liquid-glass bg-cyan-500/15 border border-cyan-400/45 text-[11px] font-semibold text-cyan-50 shadow-[0_8px_24px_rgba(0,0,0,0.28),inset_0_1px_1px_rgba(255,255,255,0.2)] max-w-[calc(100vw-1.5rem)]"
                >
                  {renderCountryFlag(
                    `w-4 h-3 rounded-[2px] shadow-sm overflow-hidden shrink-0 ${
                      isSwitchingAgentMode ? 'animate-pulse' : ''
                    }`
                  )}
                  <span className="truncate">
                    {isSwitchingAgentMode
                      ? 'Przełączanie na Maya Language Practice Tutor...'
                      : 'Maya Language Practice Tutor'}
                  </span>
                </div>
              )}

              {languagePracticeError && (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="inline-flex flex-wrap sm:flex-nowrap items-center justify-center gap-2 px-3.5 sm:px-4 py-1.5 rounded-2xl sm:rounded-full smoked-liquid-glass bg-rose-500/15 border border-rose-400/45 text-[11px] text-rose-100 shadow-lg max-w-[calc(100vw-1.5rem)] sm:max-w-md"
                >
                  <span className="min-w-0 break-words sm:truncate">{languagePracticeError}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleToggleLanguagePracticeMode}
                      className="px-2.5 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-[10px] font-semibold text-white whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
                    >
                      Ponów
                    </button>
                    <button
                      type="button"
                      onClick={() => setLanguagePracticeError(null)}
                      className="p-0.5 text-rose-100/80 hover:text-white cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                      aria-label="Zamknij komunikat"
                    >
                      <X aria-hidden="true" className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Pływające powiadomienie z przypomnieniem o wyciszonym mikrofonie (co 20 sekund) */}
        <AnimatePresence>
          {showMutedReminder && isVoiceActive && isMicMuted && (
            <motion.div
              initial={{ opacity: 0, y: -20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -20, scale: 0.95 }}
              transition={{ duration: 0.3 }}
              className="absolute top-3 left-1/2 -translate-x-1/2 max-w-md w-[calc(100%-2rem)] p-3 rounded-2xl bg-slate-900/90 border border-amber-500/40 shadow-2xl shadow-amber-950/50 backdrop-blur-xl z-30 flex items-center justify-between gap-3 animate-fadeIn"
            >
              <div className="flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center flex-shrink-0">
                  <MicOff className="w-4 h-4 text-amber-300 animate-pulse" />
                </div>
                <div>
                  <p className="font-semibold text-amber-200 text-xs">Twój mikrofon jest wyciszony</p>
                  <p className="text-[11px] text-amber-300/80">Dotknij ikony mikrofonu na dole, aby Maya Cię słyszała.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMutedReminder(false)}
                className="p-1 rounded-xl text-amber-400/60 hover:text-amber-200 hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Zamknij przypomnienie"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Centralna Persona Tutora */}
        <div className="flex-1 flex flex-col items-center justify-center relative w-full my-auto">
          {/* Awatar Tutora w immersyjnym rozmiarze hero (brak przerywania na kliknięcie - barge-in wyłącznie głosem) */}
          <div className={`relative flex items-center justify-center ${currentAvatarMode === '3d' ? 'w-full flex-1' : ''}`}>
            <TutorAvatar
              state={tutorState}
              size={isMobile ? 'md' : 'hero'}
              appearance={settings.tutorAppearance}
              speechText={currentTurnText}
              onFallbackTo2D={(reason) => {
                const baseAppearance = settings.tutorAppearance || { gender: 'female' as const };
                onUpdateSettings?.({
                  tutorAppearance: { ...baseAppearance, avatarMode: '2d' }
                });
                if (reason) {
                  setTutorSuccessToast(reason);
                  setTimeout(() => setTutorSuccessToast(null), 3500);
                }
              }}
            />
          </div>

          <div
            className={
              currentAvatarMode === '3d'
                ? 'absolute bottom-1 inset-x-0 mx-auto z-20 flex flex-col items-center pointer-events-none w-full max-w-xl px-4'
                : 'flex flex-col items-center w-full'
            }
          >
          {/* Synchronizowany 4-linijkowy teleprompter z płynnym przewijaniem o 1 linijkę od 3. linijki */}
          {showSubtitles && (currentTurnText || (captionSpeaker === 'user' && liveCaption)) && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-2 max-w-lg w-full px-4 text-center select-none z-10 animate-fadeIn"
            >
              <div className="h-[6.75rem] overflow-hidden relative py-1.5 px-4 rounded-2xl bg-slate-950/45 backdrop-blur-md border border-white/10 pointer-events-auto flex flex-col justify-start shadow-xl">
                {captionSpeaker === 'user' && !isSpeakingNow ? (
                  <div className="flex items-center justify-center h-full">
                    <p className="text-xs sm:text-sm font-medium text-cyan-200 drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)] leading-6 line-clamp-3">
                      „{liveCaption}”
                    </p>
                  </div>
                ) : (
                  <div
                    className="w-full transition-transform duration-300 ease-out flex flex-col items-center"
                    style={{
                      transform: `translateY(-${lineScrollOffset * 24}px)`
                    }}
                  >
                    {teleprompterLines.length > 0 ? (
                      teleprompterLines.map((lineText, idx) => {
                        const isActive = idx === activeLineIndex && isSpeakingNow;
                        const isSpoken = idx < activeLineIndex;
                        return (
                          <div
                            key={idx}
                            className={`h-6 leading-6 text-xs sm:text-sm text-center truncate w-full transition-all duration-300 ${
                              isActive
                                ? 'text-white font-semibold drop-shadow-[0_0_8px_rgba(255,255,255,0.7)] scale-[1.01]'
                                : isSpoken
                                ? 'text-slate-400/80 font-normal'
                                : 'text-slate-300/60 font-normal'
                            }`}
                          >
                            {lineText}
                          </div>
                        );
                      })
                    ) : (
                      <div className="h-6 leading-6 text-xs sm:text-sm text-center text-slate-300/80 italic w-full">
                        {spokenPhrase || liveCaption || 'Słucham Cię...'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {/* Pigułka statusu Tutora */}
          <div
            className={
              currentAvatarMode === '3d'
                ? 'mt-1.5 flex items-center space-x-1.5 px-2 py-0.5 text-[10px] leading-none drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)] animate-fadeIn'
                : 'mt-4 flex items-center space-x-2 px-4 py-1.5 rounded-full bg-slate-900/80 border border-slate-700/60 shadow-lg backdrop-blur-md animate-fadeIn'
            }
          >
            {tutorState === 'connecting' && (
              <>
                <span className="w-2.5 h-2.5 rounded-full bg-indigo-400 animate-pulse" />
                <span className="text-xs font-semibold text-indigo-300">Łączenie z Mayą Live...</span>
              </>
            )}
            {tutorState === 'connected' && (
              <>
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
                <span className="text-xs font-semibold text-emerald-300">Połączono z Mayą • Mów śmiało</span>
              </>
            )}
            {tutorState === 'listening' && (
              <>
                <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-ping" />
                <span className="text-xs font-semibold text-cyan-300">
                  {isFiveSecondSilence ? 'Nasłuchuję...' : 'Słucham Cię... Mów śmiało'}
                </span>
              </>
            )}
            {tutorState === 'processing' && (
              <>
                <span className="w-2.5 h-2.5 rounded-full bg-purple-400 animate-pulse" />
                <span className="text-xs font-semibold text-purple-300">Przetwarzam mowę...</span>
              </>
            )}
            {tutorState === 'thinking' && (
              <>
                <Sparkles className="w-3.5 h-3.5 text-violet-400 animate-spin" />
                <span className="text-xs font-semibold text-violet-300">Analizuję i przygotowuję wyjaśnienie...</span>
              </>
            )}
            {tutorState === 'speaking' && (
              <>
                <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
                <span className="text-xs font-semibold text-emerald-300">Maya wyjaśnia zagadnienie...</span>
              </>
            )}
            {tutorState === 'interrupted' && (
              <>
                <Hand className="w-3.5 h-3.5 text-amber-400 animate-bounce" />
                <span className="text-xs font-semibold text-amber-300">Wchodzisz w słowo — słucham...</span>
              </>
            )}
            {tutorState === 'idle' && (
              <>
                <span className="w-2 h-2 rounded-full bg-slate-500" />
                <span className="text-xs font-medium text-slate-400">
                  Gotowa do rozmowy
                </span>
              </>
            )}
            {tutorState === 'error' && (
              <>
                <AlertCircle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
                <span className="text-xs font-semibold text-rose-300 truncate max-w-xs">
                  {isPermissionError
                    ? 'Brak uprawnień do mikrofonu'
                    : !isOnline
                    ? 'Brak połączenia z siecią'
                    : networkError || 'Błąd połączenia'}
                </span>
              </>
            )}
          </div>
          </div>
        </div>

        {/* Tray podglądu załączonych materiałów (maks. 5) */}
        {selectedAttachments.length > 0 && (
          <div className="w-full max-w-md mb-2 p-2.5 rounded-2xl liquid-glass bg-slate-900/80 border border-purple-500/30 backdrop-blur-xl animate-fadeIn flex-shrink-0 z-20">
            <div className="flex items-center justify-between text-[11px] text-purple-300 mb-1.5 px-1 font-medium">
              <div className="flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-purple-400" />
                <span>Załączone materiały ({selectedAttachments.length}/5)</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedAttachments([]);
                  mayaLiveService.clearSessionAttachments();
                }}
                className="text-slate-400 hover:text-rose-300 text-[10px] transition-colors cursor-pointer"
              >
                Usuń wszystkie
              </button>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
              {selectedAttachments.map((att, idx) => (
                <div
                  key={att.id || idx}
                  className="relative group flex-shrink-0 w-16 h-16 rounded-xl overflow-hidden border border-purple-500/40 bg-slate-800/80 shadow-md flex items-center justify-center"
                >
                  {att.type === 'image' && att.url ? (
                    <img src={att.url} alt={att.name || 'Załącznik'} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-1 bg-slate-800/90 text-purple-300">
                      <FileText className="w-6 h-6 text-purple-300 mb-0.5" />
                      <span className="text-[8px] font-bold uppercase text-purple-200 tracking-wider truncate max-w-full">
                        {att.name ? att.name.split('.').pop() || 'DOK' : 'DOK'}
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemoveAttachment(idx)}
                    className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-slate-900/85 hover:bg-rose-600 text-white flex items-center justify-center transition-colors shadow cursor-pointer z-10"
                    title={`Usuń ${att.name}`}
                    aria-label={`Usuń ${att.name}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                  <div className="absolute bottom-0 inset-x-0 bg-slate-900/80 px-1 py-0.5 text-[9px] text-slate-300 truncate text-center pointer-events-none z-10">
                    {att.size ? `${Math.round(att.size / 1024)} KB` : att.name}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {attachmentError && (
          <div className="w-full max-w-md mb-2 p-2 rounded-xl bg-rose-950/80 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2 flex-shrink-0 z-20">
            <AlertCircle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
            <span>{attachmentError}</span>
          </div>
        )}

        {/* Automatyczne zalecenie zmiany na 2D przy wolnym łączu lub spadku płynności 3D */}
        <AnimatePresence>
          {profile?.isPersonalized &&
            isTutorConfigured &&
            currentAvatarMode === '3d' &&
            show3dPerfWarning &&
            !is3dPerfWarningDismissed &&
            !isHistoryActive &&
            !activeTutorModal && (
              <motion.div
                data-testid="tutor-3d-perf-recommendation"
                initial={{ opacity: 0, y: 14, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.96 }}
                transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className="w-full max-w-md mb-2 px-4 py-3 rounded-3xl smoked-liquid-glass bg-slate-950/85 border border-amber-400/35 shadow-[0_18px_46px_rgba(0,0,0,0.5),inset_0_1px_1px_rgba(255,255,255,0.22)] backdrop-blur-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 z-20"
              >
                <div className="min-w-0 space-y-0.5 text-left">
                  <p className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span>Zalecany tryb 2D</span>
                  </p>
                  <p className="text-[11px] text-slate-200 leading-snug">
                    Z powodu słabego urządzenia lub słabego połączenia sieciowego zalecamy zmianę na model 2D.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => {
                      soundEffects.play('click');
                      dismiss3dPerfWarning();
                    }}
                    className="px-3 py-1.5 rounded-full smoked-liquid-glass bg-white/[0.07] hover:bg-white/[0.15] border border-white/15 text-[11px] font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
                  >
                    Zostań w 3D
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      dismiss3dPerfWarning();
                      void handleSelectAvatarMode('2d');
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-amber-500/30 hover:bg-amber-500/45 border border-amber-400/55 text-[11px] font-bold text-white shadow-md transition-colors cursor-pointer"
                  >
                    Przełącz na 2D
                  </button>
                </div>
              </motion.div>
            )}
        </AnimatePresence>

        {/* Pop-up z propozycją włączenia trybu 3D dla bardziej realistycznej rozmowy */}
        <AnimatePresence>
          {profile?.isPersonalized &&
            isTutorConfigured &&
            currentAvatarMode === '2d' &&
            !is3dPromptDismissed &&
            !isHistoryActive &&
            !activeTutorModal &&
            !isBuffering3dModel && (
              <motion.div
                data-testid="tutor-3d-prompt"
                initial={{ opacity: 0, y: 14, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.96 }}
                transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className="w-full max-w-md mb-2 px-4 py-3 rounded-3xl smoked-liquid-glass bg-slate-950/85 border border-indigo-400/35 shadow-[0_18px_46px_rgba(0,0,0,0.5),inset_0_1px_1px_rgba(255,255,255,0.22)] backdrop-blur-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 z-20"
              >
                <div className="min-w-0 space-y-0.5 text-left">
                  <p className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                    <span>Włączyć tryb 3D?</span>
                  </p>
                  <p className="text-[11px] text-slate-300 leading-snug">
                    Czy chcesz włączyć tryb 3D dla bardziej realistycznej rozmowy?
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => {
                      soundEffects.play('click');
                      dismiss3dPrompt();
                    }}
                    className="px-3 py-1.5 rounded-full smoked-liquid-glass bg-white/[0.07] hover:bg-white/[0.15] border border-white/15 text-[11px] font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
                  >
                    Później
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      dismiss3dPrompt();
                      void handleSelectAvatarMode('3d');
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-indigo-500/35 hover:bg-indigo-500/55 border border-indigo-400/50 text-[11px] font-bold text-white shadow-md transition-colors cursor-pointer"
                  >
                    Włącz 3D
                  </button>
                </div>
              </motion.div>
            )}
        </AnimatePresence>

        {/* 3. DOLNY PANEL KONTROLI GŁOSOWEJ (Etap 5) */}
        <div className="w-full max-w-xl pb-6 pt-2 flex items-center justify-center flex-wrap gap-2.5 sm:gap-3 flex-shrink-0">
          {/* Przycisk 0 (obok napisów): Przełącznik 2D / 3D rozwijany w bok */}
          {(() => {
            const nextAvatarMode: '2d' | '3d' = currentAvatarMode === '3d' ? '2d' : '3d';
            const nextLabel = nextAvatarMode.toUpperCase();
            const is3dActive = currentAvatarMode === '3d';
            const nextFraming: 'body' | 'head' = currentAvatar3dFraming === 'head' ? 'body' : 'head';
            const isNextHead = nextFraming === 'head';
            const framingTitle = isNextHead ? 'Przełącz na samą głowę' : 'Przełącz na pełną sylwetkę';
            const nextVariant: 1 | 2 = currentAvatar3dBodyVariant === 2 ? 1 : 2;
            const variantTitle =
              currentAvatar3dBodyVariant === 1
                ? 'Wariant 1 (obecny) — kliknij, aby przełączyć na 2 (pełna sylwetka)'
                : 'Wariant 2 (pełna sylwetka) — kliknij, aby przełączyć na 1 (obecny)';

            return (
              <div
                data-testid="tutor-avatar-mode-bar"
                className={`inline-flex items-center rounded-full border shadow-lg backdrop-blur-md transition-all duration-300 flex-shrink-0 ${
                  is3dActive
                    ? 'bg-indigo-600/25 border-indigo-400/50 p-1 gap-1 shadow-indigo-600/20'
                    : 'border-white/10 bg-white/5 hover:bg-white/10'
                }`}
              >
                <AnimatePresence initial={false}>
                  {is3dActive && (
                    <motion.div
                      key="tutor-3d-side-expand"
                      initial={{ width: 0, opacity: 0 }}
                      animate={{ width: 'auto', opacity: 1 }}
                      exit={{ width: 0, opacity: 0 }}
                      transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                      className="inline-flex items-center gap-1 overflow-hidden"
                    >
                      {currentAvatar3dFraming === 'body' && (
                        <button
                          type="button"
                          onClick={() => handleSelectAvatar3dBodyVariant(nextVariant)}
                          aria-pressed={currentAvatar3dBodyVariant === 2}
                          aria-label={variantTitle}
                          title={variantTitle}
                          className="w-9 h-9 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.2] border border-white/15 hover:border-white/35 text-slate-100 hover:text-white flex items-center justify-center text-[11px] font-bold cursor-pointer transition-colors shrink-0"
                        >
                          {currentAvatar3dBodyVariant}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSelectAvatar3dFraming(nextFraming)}
                        aria-pressed={currentAvatar3dFraming === 'head'}
                        aria-label={framingTitle}
                        title={framingTitle}
                        className="w-9 h-9 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.2] border border-white/15 hover:border-white/35 text-slate-100 hover:text-white flex items-center justify-center cursor-pointer transition-colors shrink-0"
                      >
                        {isNextHead ? (
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.9"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="w-3.5 h-3.5"
                            aria-hidden="true"
                          >
                            <circle cx="12" cy="8.5" r="4" />
                            <path d="M9.5 13v2c0 1.1-1.5 1.8-3 2.5" />
                            <path d="M14.5 13v2c0 1.1 1.5 1.8 3 2.5" />
                            <path d="M9.5 15.5c1.5.9 3.5.9 5 0" />
                          </svg>
                        ) : (
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.9"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="w-3.5 h-3.5"
                            aria-hidden="true"
                          >
                            <circle cx="12" cy="5.5" r="2.75" />
                            <path d="M8.5 10.5c0-1.1 1.6-1.8 3.5-1.8s3.5.7 3.5 1.8l1 5.5h-2l-.5 5h-4l-.5-5h-2l1-5.5z" />
                          </svg>
                        )}
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>

                <button
                  type="button"
                  onClick={() => {
                    if (!isTutorConfigured) {
                      triggerUnconfiguredGuard();
                      return;
                    }
                    dismiss3dPrompt();
                    void handleSelectAvatarMode(nextAvatarMode);
                  }}
                  aria-pressed={is3dActive}
                  aria-label={`Przełącz wygląd awatara na ${nextLabel}`}
                  title={`Przełącz na tryb ${nextLabel}`}
                  className={`${
                    is3dActive ? 'w-9 h-9 bg-indigo-500/35 border border-indigo-300/45 text-white' : 'w-11 h-11 text-slate-300 hover:text-white'
                  } rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer flex-shrink-0`}
                >
                  <span className="text-[11px] font-bold uppercase tracking-wide select-none">
                    {nextLabel}
                  </span>
                </button>
              </div>
            );
          })()}

          {/* Przycisk 1: Przełącznik napisów */}
          <button
            type="button"
            onClick={() => {
              if (!isTutorConfigured) {
                triggerUnconfiguredGuard();
                return;
              }
              registerUserActivity();
              setShowSubtitles(!showSubtitles);
            }}
            className={`w-11 h-11 rounded-full border transition-all flex items-center justify-center shadow-lg backdrop-blur-md active:scale-95 flex-shrink-0 ${
              !isTutorConfigured
                ? 'border-white/5 bg-white/5 text-slate-600 opacity-40 cursor-not-allowed'
                : showSubtitles
                ? 'bg-indigo-600/30 border-indigo-400/50 text-indigo-200 shadow-indigo-600/20 cursor-pointer'
                : 'border-white/10 bg-white/5 text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer'
            }`}
            title={!isTutorConfigured ? 'Najpierw spersonalizuj Tutora Maya' : showSubtitles ? 'Ukryj napisy' : 'Włącz napisy'}
            aria-label={showSubtitles ? 'Ukryj napisy' : 'Włącz napisy'}
          >
            <div className="relative flex items-center justify-center">
              <Subtitles className={`w-4 h-4 ${showSubtitles ? 'text-indigo-200' : 'text-slate-500'}`} />
              {!showSubtitles && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="w-5 h-0.5 bg-slate-400/80 -rotate-45 rounded-full" />
                </div>
              )}
            </div>
          </button>

          {/* Przycisk 2: Załącz materiały do nauki / zadania (maks. 5) */}
          <div className="relative">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.pdf,.txt,.md,.csv,.json,.doc,.docx"
              multiple
              className="hidden"
              onChange={handleImageSelect}
            />
            <button
              type="button"
              onClick={() => {
                if (!isTutorConfigured) {
                  triggerUnconfiguredGuard();
                  return;
                }
                registerUserActivity();
                fileInputRef.current?.click();
              }}
              className={`w-11 h-11 rounded-full border transition-all flex items-center justify-center shadow-lg backdrop-blur-md active:scale-95 flex-shrink-0 relative ${
                !isTutorConfigured
                  ? 'border-white/5 bg-white/5 text-slate-600 opacity-40 cursor-not-allowed'
                  : selectedAttachments.length > 0
                  ? 'bg-purple-600/30 border-purple-400/50 text-purple-200 shadow-purple-600/20 cursor-pointer'
                  : 'border-white/10 bg-white/5 text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer'
              }`}
              title={
                !isTutorConfigured
                  ? 'Najpierw spersonalizuj Tutora Maya'
                  : 'Załącz materiały do nauki (zdjęcia zadań, notatek, dokumenty PDF/tekstowe - maks. 5)'
              }
              aria-label="Załącz materiały do nauki"
            >
              <ImageIcon className={`w-4 h-4 ${selectedAttachments.length > 0 ? 'text-purple-300' : 'text-slate-400'}`} />
              {selectedAttachments.length > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-purple-500 text-white text-[10px] font-bold flex items-center justify-center shadow-md">
                  {selectedAttachments.length}
                </span>
              )}
            </button>
          </div>

          {/* Przycisk 3: Główny przycisk mikrofonu (START/STOP sesji) */}
          <div className="flex items-center justify-center">
            <AnimatePresence mode="wait">
              {!isVoiceActive ? (
                <motion.button
                  key="mic-inactive"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  type="button"
                  onClick={() => {
                    if (!isTutorConfigured) {
                      triggerUnconfiguredGuard();
                      return;
                    }
                    handleToggleMic();
                  }}
                  className={`w-18 h-18 rounded-full flex items-center justify-center transition-all duration-300 ${
                    !isTutorConfigured
                      ? 'bg-slate-800/40 border border-slate-700/40 text-slate-500 opacity-40 shadow-none ring-0 cursor-not-allowed'
                      : 'bg-indigo-600/50 hover:bg-indigo-600/70 text-white shadow-xl shadow-indigo-600/30 border border-indigo-400/40 backdrop-blur-[20px] ring-2 ring-indigo-400/30 hover:scale-105 active:scale-95 cursor-pointer'
                  }`}
                  title={!isTutorConfigured ? 'Najpierw spersonalizuj Tutora Maya' : 'Dotknij, aby rozmawiać z Mayą'}
                  aria-label="Włącz mikrofon"
                >
                  <Mic className="w-8 h-8 text-white" />
                </motion.button>
              ) : (
                <motion.button
                  key="mic-active"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  type="button"
                  onClick={handleToggleMic}
                  className={`px-5 h-14 rounded-full shadow-2xl backdrop-blur-xl flex items-center justify-center space-x-3 transition-all duration-300 cursor-pointer active:scale-95 ring-2 ${
                    isMicMuted
                      ? 'bg-slate-900/90 border border-slate-600/60 shadow-slate-900/40 ring-slate-500/20'
                      : 'bg-slate-900/90 border border-cyan-400/50 shadow-cyan-500/20 ring-cyan-400/20 hover:border-cyan-400/80'
                  }`}
                  title="Dotknij kapsuły, aby zakończyć połączenie głosowe"
                  aria-label="Wyłącz połączenie"
                >
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 transition-colors duration-200 ${
                      isMicMuted
                        ? 'bg-slate-700/30 border border-slate-500/40'
                        : 'bg-cyan-500/20 border border-cyan-400/40'
                    }`}
                  >
                    {isMicMuted ? (
                      <MicOff className="w-4 h-4 text-slate-400" />
                    ) : (
                      <Mic className={`w-4 h-4 ${isUserSpeaking ? 'text-cyan-300 animate-pulse' : 'text-cyan-400'}`} />
                    )}
                  </div>

                  {/* Słupki fali lub ciągła szara linia gdy wyciszono */}
                  {isMicMuted ? (
                    <div className="flex items-center justify-center w-14 h-8 px-1">
                      <div className="w-full h-[2px] rounded-full bg-slate-500 shadow-sm" />
                    </div>
                  ) : (
                    <div className="flex items-center space-x-1.5 h-8 px-1">
                      {barHeights.map((h, i) => (
                        <span
                          key={i}
                          className={`w-1 rounded-full transition-all duration-75 ${
                            isUserSpeaking
                              ? 'bg-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.9)]'
                              : 'bg-cyan-400/40'
                          }`}
                          style={{ height: `${h}px` }}
                        />
                      ))}
                    </div>
                  )}

                  <span
                    className={`text-[10px] font-bold tracking-wider uppercase select-none ${
                      isMicMuted ? 'text-slate-400' : 'text-cyan-300/80'
                    }`}
                  >
                    {isMicMuted ? 'WYCISZONO' : isUserSpeaking ? 'Mówisz' : 'Nasłuch'}
                  </span>
                </motion.button>
              )}
            </AnimatePresence>
          </div>

          {/* Przycisk 4: Wyciszenie mikrofonu użytkownika (Etap 5) - klikalny tylko gdy mikrofon jest aktywowany */}
          <button
            type="button"
            onClick={() => {
              if (!isTutorConfigured) {
                triggerUnconfiguredGuard();
                return;
              }
              if (isVoiceActive) handleToggleMicMute();
            }}
            disabled={!isTutorConfigured || !isVoiceActive}
            className={`w-11 h-11 rounded-full border transition-all flex items-center justify-center shadow-lg backdrop-blur-md flex-shrink-0 ${
              !isTutorConfigured || !isVoiceActive
                ? 'opacity-40 cursor-not-allowed border-white/5 bg-white/5 text-slate-500'
                : isMicMuted
                ? 'bg-amber-500/25 border-amber-500/50 text-amber-300 shadow-amber-600/20 ring-1 ring-amber-400/30 active:scale-95 cursor-pointer'
                : 'border-white/10 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 active:scale-95 cursor-pointer'
            }`}
            title={!isTutorConfigured ? 'Najpierw spersonalizuj Tutora Maya' : !isVoiceActive ? 'Włącz najpierw mikrofon' : isMicMuted ? 'Włącz mikrofon' : 'Wycisz mikrofon'}
            aria-label={isMicMuted ? 'Włącz mikrofon' : 'Wycisz mikrofon'}
          >
            {isMicMuted ? <MicOff className="w-4 h-4 text-amber-400" /> : <Mic className="w-4 h-4 text-slate-300" />}
          </button>

          {/* Przycisk 5 na komputerze: Dedykowane wyciszenie głosu tutora (oddzielny przycisk wyciszania) */}
          {!isMobileScreen && (
            <button
              type="button"
              onClick={() => {
                if (!isTutorConfigured) {
                  triggerUnconfiguredGuard();
                  return;
                }
                handleToggleTutorAudioMute();
              }}
              className={`hidden md:flex w-11 h-11 rounded-full border transition-all items-center justify-center shadow-lg backdrop-blur-md active:scale-95 flex-shrink-0 ${
                !isTutorConfigured
                  ? 'border-white/5 bg-white/5 text-slate-600 opacity-40 cursor-not-allowed'
                  : isTutorAudioMuted
                  ? 'bg-rose-500/25 border-rose-500/50 text-rose-300 shadow-rose-600/20 ring-1 ring-rose-400/30 cursor-pointer'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer'
              }`}
              title={!isTutorConfigured ? 'Najpierw spersonalizuj Tutora Maya' : isTutorAudioMuted ? 'Włącz głos tutora' : 'Wycisz głos tutora'}
              aria-label={isTutorAudioMuted ? 'Włącz głos tutora' : 'Wycisz głos tutora'}
            >
              {isTutorAudioMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-slate-300" />}
            </button>
          )}

          {/* Przycisk 6 na komputerze: Przełącznik trybu ćwiczeń językowych (Flag icon - Maya Language Practice Tutor) */}
          {!isMobileScreen && (
            <button
              type="button"
              data-testid="language-practice-toggle-desktop"
              aria-pressed={isLanguagePracticeActive}
              {...desktopLangPracticeBtn.buttonProps}
            >
              {desktopLangPracticeBtn.icon}
            </button>
          )}

          {/* Przycisk 5 na telefonie: Przeniesiony przycisk głośności z prawego rogu na miejsce obok wyciszenia mikrofonu */}
          {isMobileScreen && (
            <div
              ref={bottomBarVolumeContainerRef}
              className="md:hidden relative flex items-center justify-center w-11 h-11 flex-shrink-0 select-none"
            >
              <AnimatePresence>
                {isVolumeSliderOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 12, scale: 0.92 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.92 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 w-11 py-3 rounded-full smoked-liquid-glass border border-white/20 shadow-[0_16px_38px_rgba(0,0,0,0.55),inset_0_1px_1.5px_rgba(255,255,255,0.28)] flex flex-col items-center gap-2 select-none z-50 pointer-events-auto"
                    onClick={(e) => e.stopPropagation()}
                    onWheel={handleVolumeWheel}
                  >
                    {/* Etykieta procentowa */}
                    <span className="text-[9px] font-mono font-bold text-slate-100 px-1.5 py-0.5 rounded-full bg-white/[0.1] border border-white/15 whitespace-nowrap shadow-sm text-center leading-none">
                      {tutorVolume === 0 || isTutorAudioMuted ? '0%' : `${Math.round(tutorVolume * 100)}%`}
                    </span>

                    {/* Dotykowy i myszkowy pionowy tor suwaka głośności */}
                    <div
                      ref={bottomBarVolumeTrackRef}
                      onPointerDown={handleTrackPointerDown}
                      onPointerMove={handleTrackPointerMove}
                      onPointerUp={handleTrackPointerUp}
                      onPointerCancel={handleTrackPointerUp}
                      className="relative h-28 w-7 flex items-center justify-center cursor-pointer touch-none select-none py-1 group"
                      title="Przesuń góra/dół, kliknij lub użyj kółka myszy, aby zmienić głośność"
                      aria-label="Regulacja głośności tutorki"
                      role="slider"
                      aria-valuenow={Math.round(tutorVolume * 100)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      {/* Tło i wypełnienie pionowego paska */}
                      <div className="absolute inset-y-2 w-2.5 rounded-full bg-slate-950/70 border border-white/15 overflow-hidden flex flex-col justify-end group-hover:border-indigo-300/45 transition-colors pointer-events-none">
                        <div
                          className={`w-full bg-gradient-to-t from-indigo-500/90 to-indigo-300/95 rounded-full shadow-[0_0_10px_rgba(129,140,248,0.45)] ${
                            isDraggingVolume ? 'transition-none' : 'transition-all duration-150 ease-out'
                          }`}
                          style={{ height: `${isTutorAudioMuted ? 0 : Math.round(tutorVolume * 100)}%` }}
                        />
                      </div>

                      {/* Ruchoma główka suwaka (thumb knob) */}
                      <div
                        className={`absolute w-3.5 h-3.5 rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.45)] border border-indigo-300 pointer-events-none flex items-center justify-center ${
                          isDraggingVolume
                            ? 'scale-125 ring-4 ring-indigo-400/30 transition-none'
                            : 'group-hover:scale-110 transition-all duration-150 ease-out'
                        }`}
                        style={{
                          bottom: `${Math.round((isTutorAudioMuted ? 0 : tutorVolume) * 96)}px`
                        }}
                      >
                        <div className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                      </div>
                    </div>

                    {/* Dolna ikonka wyciszenia w kapsułce */}
                    <button
                      type="button"
                      onClick={handleToggleVolumeMute}
                      className="text-slate-300 hover:text-white transition-colors cursor-pointer p-1 rounded-full hover:bg-white/15"
                      title={tutorVolume === 0 || isTutorAudioMuted ? 'Włącz dźwięk' : 'Wycisz dźwięk'}
                      aria-label="Wycisz dźwięk"
                    >
                      <DynamicVolumeIcon
                        volume={tutorVolume}
                        isMuted={isTutorAudioMuted}
                        className={`w-3.5 h-3.5 ${
                          tutorVolume === 0 || isTutorAudioMuted ? 'text-rose-300' : 'text-indigo-200'
                        }`}
                      />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                type="button"
                onPointerDown={() => voiceService.markVolumeAdjusting()}
                onClick={(e) => {
                  e.stopPropagation();
                  voiceService.markVolumeAdjusting();
                  if (!isTutorConfigured) {
                    triggerUnconfiguredGuard();
                    return;
                  }
                  setIsVolumeSliderOpen((prev) => !prev);
                  soundEffects.play('popupOpen');
                }}
                className={`w-11 h-11 rounded-full smoked-liquid-glass transition-all flex items-center justify-center active:scale-95 flex-shrink-0 ${
                  !isTutorConfigured
                    ? 'opacity-40 cursor-not-allowed text-slate-600'
                    : tutorVolume === 0 || isTutorAudioMuted
                    ? 'border-rose-400/45 text-rose-200 cursor-pointer'
                    : 'border-white/20 hover:border-white/35 text-slate-100 hover:text-white cursor-pointer'
                }`}
                title={!isTutorConfigured ? 'Najpierw spersonalizuj Tutora Maya' : isTutorAudioMuted ? 'Włącz głos tutora / reguluj głośność' : `Głośność tutora (${Math.round(tutorVolume * 100)}%)`}
                aria-label="Regulacja głośności tutora"
              >
                <DynamicVolumeIcon
                  volume={tutorVolume}
                  isMuted={isTutorAudioMuted}
                  className={`w-4 h-4 ${
                    tutorVolume === 0 || isTutorAudioMuted ? 'text-rose-300' : 'text-indigo-200'
                  }`}
                />
              </button>
            </div>
          )}
        </div>
      </main>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 4. PŁYWAJĄCE PANELE KONFIGURACJI QUIZU I FISZEK Z KONTEKSTU SESJI */}
      <QuizConfigModal
        isOpen={isFloatingQuizConfigOpen}
        onClose={() => setIsFloatingQuizConfigOpen(false)}
        initialTopic={detectedTopic || ''}
        initialSubject={detectedSubject || ''}
        contextSummary={sessionHistoryRef.current
          .slice(-30)
          .map((m) => `${m.speaker === 'user' ? 'Uczeń' : 'Tutor Maya'}: ${m.text}`)
          .join('\n')}
        availableSessionTopics={sessionDetectedTopics}
        linkedTutorSessionId={sessionIdRef.current}
        onQuizCreated={(newQuiz) => {
          setIsFloatingQuizConfigOpen(false);
          const title = newQuiz.title || detectedTopic || recognizedSubject || 'Quiz z rozmowy';
          const topic = detectedTopic || recognizedSubject || 'Quiz';
          const subject = detectedSubject || 'Nauka';

          setFloatingItems((prev) => {
            const minimized = prev.map((item) => ({ ...item, isMinimized: true }));
            return [
              ...minimized,
              {
                id: newQuiz.id,
                type: 'quiz',
                title,
                topic,
                subject,
                isMinimized: false,
                createdAt: Date.now()
              }
            ];
          });

          setActiveFloatingQuizId(newQuiz.id);
          setIsFloatingQuizMinimized(false);
          setIsFloatingDeckMinimized(true);
          onAddXP(15);
        }}
      />

      <FlashcardConfigModal
        isOpen={isFloatingFlashcardConfigOpen}
        onClose={() => setIsFloatingFlashcardConfigOpen(false)}
        initialTopic={detectedTopic || ''}
        initialCategory={detectedSubject || ''}
        contextSummary={sessionHistoryRef.current
          .slice(-30)
          .map((m) => `${m.speaker === 'user' ? 'Uczeń' : 'Tutor Maya'}: ${m.text}`)
          .join('\n')}
        availableSessionTopics={sessionDetectedTopics}
        linkedTutorSessionId={sessionIdRef.current}
        onDeckCreated={(newDeck) => {
          setIsFloatingFlashcardConfigOpen(false);
          const title = newDeck.title || detectedTopic || recognizedSubject || 'Fiszki z rozmowy';
          const topic = detectedTopic || recognizedSubject || 'Fiszki';
          const subject = detectedSubject || 'Nauka';

          setFloatingItems((prev) => {
            const minimized = prev.map((item) => ({ ...item, isMinimized: true }));
            return [
              ...minimized,
              {
                id: newDeck.id,
                type: 'flashcards',
                title,
                topic,
                subject,
                isMinimized: false,
                createdAt: Date.now()
              }
            ];
          });

          setActiveFloatingDeckId(newDeck.id);
          setIsFloatingDeckMinimized(false);
          setIsFloatingQuizMinimized(true);
          onAddXP(15);
        }}
      />

      {/* 5. FLOATING QUIZ LAYER (JEDNA SPÓJNA KARTA TRANSLUCENT [ QUIZ ]) */}
      {activeFloatingQuizId && !isFloatingQuizMinimized && (
        <div className="fixed right-2 sm:right-6 top-16 sm:top-20 bottom-24 w-[calc(100vw-1rem)] sm:w-[540px] md:w-[620px] lg:w-[680px] z-30 flex flex-col liquid-glass bg-slate-900/60 backdrop-blur-2xl rounded-3xl border border-indigo-400/30 shadow-2xl overflow-hidden animate-slideUp">
          <div className="px-5 py-3 border-b border-subtle/50 flex items-center justify-between">
            <div className="flex items-center space-x-2 font-bold text-xs uppercase tracking-wider text-indigo-300">
              <HelpCircle className="w-4 h-4 text-indigo-400" />
              <span>QUIZ</span>
            </div>
            <div className="flex items-center space-x-1.5">
              <button
                type="button"
                onClick={() => handleMinimizeQuiz(activeFloatingQuizId)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                title="Minimalizuj quiz"
                aria-label="Minimalizuj quiz"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleCloseItem({ id: activeFloatingQuizId, type: 'quiz' } as FloatingModuleItem)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                title="Zamknij quiz"
                aria-label="Zamknij quiz"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            <InteractiveQuizPlayer
              quizId={activeFloatingQuizId}
              onClose={() => handleCloseItem({ id: activeFloatingQuizId, type: 'quiz' } as FloatingModuleItem)}
              onCurrentQuestionChange={(question, index) => {
                activeQuestionContextRef.current = {
                  question: question.question,
                  options: question.options,
                  correctIndex: question.correctIndex,
                  explanation: question.explanation,
                  userAnswerIndex: question.userAnswerIndex,
                  questionIndex: index + 1,
                  totalQuestions: ecosystemService.getQuiz(activeFloatingQuizId)?.questions.length
                };
              }}
            />
          </div>
        </div>
      )}

      {/* 6. FLOATING FLASHCARD LAYER (JEDNA SPÓJNA KARTA TRANSLUCENT [ FISZKI ]) */}
      {activeFloatingDeckId && !isFloatingDeckMinimized && (
        <div className="fixed right-2 sm:right-6 top-16 sm:top-20 bottom-24 w-[calc(100vw-1rem)] sm:w-[520px] md:w-[580px] lg:w-[640px] z-30 flex flex-col liquid-glass bg-slate-900/60 backdrop-blur-2xl rounded-3xl border border-purple-400/30 shadow-2xl overflow-hidden animate-slideUp">
          <div className="px-5 py-3 border-b border-subtle/50 flex items-center justify-between">
            <div className="flex items-center space-x-2 font-bold text-xs uppercase tracking-wider text-purple-300">
              <Layers className="w-4 h-4 text-purple-400" />
              <span>FISZKI</span>
            </div>
            <div className="flex items-center space-x-1.5">
              <button
                type="button"
                onClick={() => handleMinimizeDeck(activeFloatingDeckId)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                title="Minimalizuj fiszki"
                aria-label="Minimalizuj fiszki"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleCloseItem({ id: activeFloatingDeckId, type: 'flashcards' } as FloatingModuleItem)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                title="Zamknij fiszki"
                aria-label="Zamknij fiszki"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            <InteractiveFlashcardPlayer
              deckId={activeFloatingDeckId}
              onClose={() => handleCloseItem({ id: activeFloatingDeckId, type: 'flashcards' } as FloatingModuleItem)}
              onCurrentCardChange={(card, index) => {
                activeFlashcardContextRef.current = {
                  front: card.front,
                  back: card.back,
                  cardIndex: index + 1,
                  totalCards: ecosystemService.getDeck(activeFloatingDeckId)?.cards.length
                };
              }}
            />
          </div>
        </div>
      )}

      {/* 7. DOK ZMINIMALIZOWANYCH KAPSUEŁ QUIZÓW I FISZEK (ZERO KOLIZJI, 3D STACKED CAROUSEL BEZ SKROLOWANIA BLOKU) */}
      {minimizedItems.length > 0 && (
        <div
          className="fixed bottom-24 right-4 sm:right-6 z-30 select-none flex flex-col items-end pointer-events-auto"
          onWheel={(e) => {
            if (minimizedItems.length > 2) {
              e.stopPropagation();
              if (e.deltaY > 0) {
                setActiveStackIndex((prev) => Math.min(minimizedItems.length - 1, prev + 1));
              } else if (e.deltaY < 0) {
                setActiveStackIndex((prev) => Math.max(0, prev - 1));
              }
            }
          }}
        >
          {/* Kontrolki nawigacji po stosie gdy jest 3 lub więcej kart */}
          {minimizedItems.length > 2 && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900/80 backdrop-blur-md border border-white/10 text-[10px] text-slate-300 shadow-md mb-2">
              <span className="text-[10px] text-slate-400 font-medium">Stos:</span>
              <button
                type="button"
                onClick={() => setActiveStackIndex((prev) => Math.max(0, prev - 1))}
                disabled={activeStackIndex === 0}
                className="hover:text-white text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer p-0.5 transition-colors"
                title="Poprzednia karta"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[10px] text-indigo-300 font-semibold px-1">
                {activeStackIndex + 1}/{minimizedItems.length}
              </span>
              <button
                type="button"
                onClick={() => setActiveStackIndex((prev) => Math.min(minimizedItems.length - 1, prev + 1))}
                disabled={activeStackIndex === minimizedItems.length - 1}
                className="hover:text-white text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer p-0.5 transition-colors"
                title="Następna karta"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Stos / Lista kapsułek */}
          {minimizedItems.length <= 2 ? (
            /* Tryb statyczny: 1 lub 2 kapsułki ułożone pionowo (pierwsza utworzona pod spodem, bez nakładania) */
            <div className="flex flex-col-reverse gap-2 items-end">
              <AnimatePresence initial={false}>
                {minimizedItems.map((item) => (
                  <motion.div
                    key={item.id}
                    layout
                    initial={{ opacity: 0, scale: 0.85, y: 10 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.85, y: 10 }}
                    transition={{ type: 'spring', stiffness: 350, damping: 28 }}
                    onClick={() => handleExpandItem(item)}
                    className={`cursor-pointer group flex items-center justify-between gap-3 px-4 py-2.5 rounded-full liquid-glass border shadow-2xl backdrop-blur-2xl transition-all hover:scale-105 active:scale-95 ${
                      item.type === 'quiz'
                        ? 'bg-slate-900/85 hover:bg-slate-900 border-indigo-400/40 hover:border-indigo-400/80 shadow-indigo-950/40'
                        : 'bg-slate-900/85 hover:bg-slate-900 border-purple-400/40 hover:border-purple-400/80 shadow-purple-950/40'
                    }`}
                    title="Kliknij, aby rozwinąć"
                  >
                    <div className="flex items-center gap-2">
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 shadow-sm ${
                          item.type === 'quiz'
                            ? 'bg-indigo-500/25 text-indigo-300 border border-indigo-400/30'
                            : 'bg-purple-500/25 text-purple-300 border border-purple-400/30'
                        }`}
                      >
                        {item.type === 'quiz' ? (
                          <HelpCircle className="w-3.5 h-3.5" />
                        ) : (
                          <Layers className="w-3.5 h-3.5" />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs">
                        <span
                          className={`font-bold tracking-wider text-[10px] uppercase ${
                            item.type === 'quiz' ? 'text-indigo-300' : 'text-purple-300'
                          }`}
                        >
                          {item.type === 'quiz' ? 'QUIZ' : 'FISZKI'}
                        </span>
                        <span className="text-slate-500 text-[10px]">•</span>
                        <span className="text-slate-200 font-medium max-w-[150px] sm:max-w-[200px] truncate">
                          {item.title}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 ml-1 shrink-0">
                      <span className="text-[10px] text-slate-400 group-hover:text-white transition-colors">
                        Rozwiń
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCloseItem(item);
                        }}
                        className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                        title={`Zamknij ${item.type === 'quiz' ? 'quiz' : 'fiszki'}`}
                        aria-label={`Zamknij ${item.type === 'quiz' ? 'quiz' : 'fiszki'}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          ) : (
            /* Tryb 3D Stacked Carousel: dla >= 3 kart. Karty nachodzą na siebie z efektem głębi i przesuwania bez skrolowania bloku */
            <div className="relative w-[280px] sm:w-[320px] h-[52px]">
              <AnimatePresence initial={false}>
                {minimizedItems.map((item, idx) => {
                  const diff = idx - activeStackIndex;
                  const absDiff = Math.abs(diff);

                  // Animacja przesuwania i głębi:
                  // Aktywna karta w fokusie (diff === 0): pełny rozmiar (scale 1), pełne krycie, z przodu
                  // Wyższe/dalsze karty (diff < 0): pomniejszają się, odchodzą lekko w tył (y ujemne, mniejsza skala, mniejsze krycie)
                  const isVisible = absDiff <= 3;
                  if (!isVisible) return null;

                  const scale = diff === 0 ? 1 : Math.max(0.78, 1 - absDiff * 0.07);
                  const y = diff === 0 ? 0 : diff * 12;
                  const opacity = diff === 0 ? 1 : Math.max(0.4, 1 - absDiff * 0.22);
                  const zIndex = 30 - absDiff;

                  return (
                    <motion.div
                      key={item.id}
                      layout
                      initial={{ opacity: 0, scale: 0.8, y: 16 }}
                      animate={{
                        opacity,
                        scale,
                        y,
                        zIndex,
                        transition: { type: 'spring', stiffness: 350, damping: 28 }
                      }}
                      exit={{ opacity: 0, scale: 0.8, y: 16 }}
                      onClick={() => {
                        if (diff !== 0) {
                          setActiveStackIndex(idx);
                        } else {
                          handleExpandItem(item);
                        }
                      }}
                      className={`absolute bottom-0 right-0 w-full cursor-pointer group flex items-center justify-between gap-2.5 px-4 py-2.5 rounded-full liquid-glass border shadow-2xl backdrop-blur-2xl transition-all ${
                        diff === 0 ? 'hover:scale-[1.02]' : 'hover:opacity-90'
                      } ${
                        item.type === 'quiz'
                          ? 'bg-slate-900/90 border-indigo-400/50 hover:border-indigo-400/90 shadow-indigo-950/50'
                          : 'bg-slate-900/90 border-purple-400/50 hover:border-purple-400/90 shadow-purple-950/50'
                      }`}
                      style={{
                        transformOrigin: 'bottom right'
                      }}
                      title={diff === 0 ? 'Kliknij, aby rozwinąć' : 'Kliknij, aby wysunąć na wierzch'}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 shadow-sm ${
                            item.type === 'quiz'
                              ? 'bg-indigo-500/25 text-indigo-300 border border-indigo-400/30'
                              : 'bg-purple-500/25 text-purple-300 border border-purple-400/30'
                          }`}
                        >
                          {item.type === 'quiz' ? (
                            <HelpCircle className="w-3.5 h-3.5" />
                          ) : (
                            <Layers className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs truncate">
                          <span
                            className={`font-bold tracking-wider text-[10px] uppercase shrink-0 ${
                              item.type === 'quiz' ? 'text-indigo-300' : 'text-purple-300'
                            }`}
                          >
                            {item.type === 'quiz' ? 'QUIZ' : 'FISZKI'}
                          </span>
                          <span className="text-slate-500 text-[10px]">•</span>
                          <span className="text-slate-200 font-medium truncate">
                            {item.title}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0 ml-1">
                        {diff === 0 && (
                          <span className="text-[10px] text-indigo-300 group-hover:text-white font-medium transition-colors">
                            Rozwiń
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCloseItem(item);
                          }}
                          className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                          title={`Zamknij ${item.type === 'quiz' ? 'quiz' : 'fiszki'}`}
                          aria-label={`Zamknij ${item.type === 'quiz' ? 'quiz' : 'fiszki'}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
        </div>
      )}

      {/* 6.9 POP-UP WZNOWIENIA WSTRZYMANEJ MOWY MAYI (ODLICZANIE 5 SEKUND / KONTYNUUJ / ANULUJ) */}
      <AnimatePresence>
        {showResumePrompt && (
          <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 12 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-sm rounded-3xl bg-slate-900/80 border border-white/20 backdrop-blur-[28px] p-6 space-y-5 shadow-2xl text-center"
            >
              <div className="w-14 h-14 rounded-2xl bg-indigo-500/20 border border-indigo-400/40 mx-auto flex items-center justify-center text-indigo-300 shadow-inner">
                <Radio className="w-7 h-7 animate-pulse" />
              </div>

              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-white tracking-tight">Wstrzymana rozmowa z Mayą</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Czy chcesz, aby Maya kontynuowała wyjaśnienie od ostatniego momentu?
                </p>
              </div>

              <div className="flex items-center gap-3 w-full pt-1">
                <button
                  type="button"
                  onClick={handleCancelResume}
                  className="flex-1 py-2.5 px-3 rounded-2xl border border-white/15 bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white text-xs font-semibold transition-all cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  onClick={handleConfirmResume}
                  className="flex-1 py-2.5 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-lg shadow-indigo-600/30 transition-all cursor-pointer active:scale-95"
                >
                  Kontynuuj ({resumeCountdown}s)
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 7. KROK 1: MODAL POTWIERDZENIA ZAKOŃCZENIA SESJI */}
      {isEndConfirmationOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-md rounded-3xl bg-slate-900/60 border border-white/15 backdrop-blur-[28px] p-6 sm:p-8 space-y-6 shadow-2xl text-center">
            <div className="w-14 h-14 rounded-2xl bg-indigo-600/20 border border-indigo-400/30 mx-auto flex items-center justify-center text-indigo-400 shadow-inner">
              <LogOut className="w-7 h-7" />
            </div>

            <div className="space-y-2">
              <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                Czy na pewno chcesz zakończyć sesję?
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Wszystkie poruszone tematy, dialogi oraz stan Twojej nauki zostaną bezpiecznie zapisane w historii Tutora.
              </p>
            </div>

            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIsEndConfirmationOpen(false)}
                className="w-full py-3 rounded-full bg-indigo-600/75 hover:bg-indigo-500/90 text-white font-bold text-xs border border-indigo-400/40 backdrop-blur-xl transition-all shadow-lg shadow-indigo-600/20 active:scale-95 cursor-pointer"
              >
                Wróć do rozmowy
              </button>

              <button
                type="button"
                onClick={handleConfirmEndSession}
                className="w-full py-2.5 rounded-full bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 hover:text-white font-semibold text-xs border border-rose-500/30 backdrop-blur-xl transition-all active:scale-95 cursor-pointer"
              >
                Zakończ sesję
              </button>

              {onNavigateToHistory && (
                <button
                  type="button"
                  onClick={handleGoToHistoryFromConfirm}
                  className="w-full py-2 rounded-full text-slate-400 hover:text-white text-xs font-medium transition-colors hover:bg-white/5 active:scale-95 cursor-pointer"
                >
                  Zobacz historię
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 8. KROK 2: ELEGANCKIE PODSUMOWANIE SESJI TUTORA */}
      {isSummaryModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-lg rounded-3xl bg-slate-900/60 border border-white/15 backdrop-blur-[28px] p-6 sm:p-8 space-y-6 shadow-2xl text-center">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 mx-auto flex items-center justify-center text-emerald-400 shadow-inner">
              <CheckCircle2 className="w-7 h-7" />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-xl font-bold text-white tracking-tight">Sesja Live zakończona</h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Świetna rozmowa! Wszystkie myśli, pytania i wyjaśnienia zostały utrwalone w historii Tutora.
              </p>
            </div>

            {/* Karta statystyk */}
            <div className="p-4 rounded-2xl bg-slate-900/50 border border-white/10 backdrop-blur-md space-y-2.5 text-xs text-left">
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <span className="text-slate-400">Temat sesji:</span>
                <span className="font-bold text-white truncate max-w-[240px]">
                  {detectedTopic || 'Rozmowa ogólna'}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <span className="text-slate-400">Przedmiot / Obszar:</span>
                <span className="font-semibold text-indigo-300">{detectedSubject || 'Wszystkie dziedziny'}</span>
              </div>
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <span className="text-slate-400">Czas trwania sesji:</span>
                <span className="font-semibold text-white">
                  {sessionDurationMinutes > 0 ? `${sessionDurationMinutes} min` : 'Poniżej minuty'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Wymienione myśli i dialogi:</span>
                <span className="font-bold text-emerald-400">
                  {sessionHistoryRef.current.length} wypowiedzi
                </span>
              </div>
            </div>

            {/* Przyciski akcji */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              {onNavigateToHistory && (
                <button
                  type="button"
                  onClick={() => {
                    setIsSummaryModalOpen(false);
                    onNavigateToHistory();
                  }}
                  className="py-2.5 px-4 rounded-full bg-slate-900/50 hover:bg-slate-800/70 text-slate-200 font-semibold text-xs border border-white/15 backdrop-blur-xl flex items-center justify-center space-x-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5 text-purple-400" />
                  <span>Historia sesji</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleStartNewSession}
                className="py-2.5 px-4 rounded-full bg-indigo-600/75 hover:bg-indigo-500/90 text-white font-bold text-xs border border-indigo-400/40 backdrop-blur-xl transition-all shadow-md shadow-indigo-600/20 flex items-center justify-center space-x-1.5 active:scale-95 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Nowa rozmowa</span>
              </button>

              {onNavigateToLearning && (
                <button
                  type="button"
                  onClick={handleNavigateToLearningAction}
                  className="py-2.5 px-4 rounded-full bg-purple-600/75 hover:bg-purple-500/90 text-white font-bold text-xs border border-purple-400/40 backdrop-blur-xl transition-all shadow-md shadow-purple-600/20 flex items-center justify-center space-x-1.5 active:scale-95 cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Centrum Nauki</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}



      {/* 6. PIERWSZA KONFIGURACJA MAYA */}
      <TutorSetupModal
        isOpen={isTutorSetupOpen}
        onComplete={() => {
          setIsTutorSetupOpen(false);
          setShowUnconfiguredPopup(false);
        }}
        onClose={() => {
          setIsTutorSetupOpen(false);
          if (!isTutorConfigured) {
            triggerUnconfiguredGuard();
          }
        }}
        profile={profile}
        onUpdateProfile={onUpdateProfile}
      />

      {/* 7. DEDYKOWANE PŁYWAJĄCE POPUPY USTAWIEŃ TUTORA MAYA (SILNIK, GŁOS, PERSONALIZACJA) */}
      <TutorSettingsModal
        isOpen={Boolean(activeTutorModal)}
        modalType={activeTutorModal}
        onClose={() => setActiveTutorModal(null)}
        settings={settings}
        onUpdateSettings={onUpdateSettings}
        profile={profile}
        onUpdateProfile={onUpdateProfile}
        isLanguagePracticeActive={isLanguagePracticeActive}
        onSaved={(msg) => {
          setTutorSuccessToast(msg);
          setTimeout(() => setTutorSuccessToast(null), 2800);
        }}
      />

      {/* Popup buforowania i pobierania modelu 3D (wyłącznie na żądanie po wybraniu 3D) */}
      <AnimatePresence>
        {isBuffering3dModel && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md"
            role="dialog"
            aria-modal="true"
            aria-label="Buforowanie modelu 3D Tutora Maya"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 8 }}
              className="w-full max-w-sm rounded-3xl smoked-liquid-glass bg-slate-900/85 border border-white/15 p-6 shadow-2xl backdrop-blur-2xl space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center text-indigo-300">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      {buffering3dError ? 'Błąd pobierania modelu 3D' : 'Buforowanie modelu 3D'}
                    </h3>
                    <p className="text-[11px] text-slate-300">
                      {buffering3dError
                        ? 'Tryb 2D pozostaje aktywny.'
                        : 'Pobieranie awatara 3D Maya na żądanie…'}
                    </p>
                  </div>
                </div>
              </div>

              {buffering3dError ? (
                <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-400/25 rounded-2xl px-3.5 py-2.5">
                  {buffering3dError}
                </p>
              ) : (
                <div className="space-y-2">
                  <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden border border-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all duration-200"
                      style={{ width: `${Math.max(4, buffering3dProgress.percent)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-300">
                    <span>
                      {(buffering3dProgress.loaded / (1024 * 1024)).toFixed(1)} MB /{' '}
                      {(buffering3dProgress.total / (1024 * 1024)).toFixed(1)} MB
                    </span>
                    <span className="font-semibold text-indigo-300">
                      {buffering3dProgress.percent}%
                    </span>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    bufferingAbortRef.current?.abort();
                    setIsBuffering3dModel(false);
                    setBuffering3dError(null);
                  }}
                  className="px-4 py-2 rounded-full smoked-liquid-glass bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-slate-200 hover:text-white cursor-pointer transition-colors"
                >
                  {buffering3dError ? 'Pozostań przy 2D' : 'Anuluj'}
                </button>
                {buffering3dError && (
                  <button
                    type="button"
                    onClick={() => handleSelectAvatarMode('3d')}
                    className="px-4 py-2 rounded-full bg-indigo-500/35 hover:bg-indigo-500/50 border border-indigo-400/50 text-xs font-semibold text-white cursor-pointer transition-colors"
                  >
                    Spróbuj ponownie
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 8. CENTRALNY PŁYWAJĄCY TOAST INFORMACYJNY PO ZAPISIE USTAWIEŃ */}
      <AnimatePresence>
        {tutorSuccessToast && (
          <motion.div
            initial={{ opacity: 0, y: -24, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -24, scale: 0.94 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] px-4 py-2 rounded-full liquid-glass border border-emerald-500/40 text-emerald-200 text-xs sm:text-sm font-semibold shadow-2xl flex items-center gap-2 pointer-events-none select-none"
          >
            <div className="w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center text-emerald-400 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
            <span>{tutorSuccessToast}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 9. PŁYWAJĄCY PRZYCISK GŁOŚNOŚCI TUTORKI W PRAWYM DOLNYM ROGU (KSZTAŁT KAPSUŁKI + APPLE LIQUID GLASS + ZERO PRZESUNIĘĆ W BOK PO NAJECHANIU) */}
      {!isMobileScreen && !isHistoryActive && (
        <div
          ref={volumeContainerRef}
          className="fixed bottom-4 sm:bottom-6 right-4 sm:right-6 z-40 hidden md:flex items-center justify-center w-11 h-11 touch-none select-none"
          onMouseEnter={handleVolumeContainerMouseEnter}
          onMouseLeave={handleVolumeContainerMouseLeave}
        >
          <AnimatePresence>
            {isVolumeSliderOpen && (
              <motion.div
                initial={{ opacity: 0, y: 12, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.92 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 w-11 py-3 rounded-full smoked-liquid-glass border border-white/20 shadow-[0_16px_38px_rgba(0,0,0,0.55),inset_0_1px_1.5px_rgba(255,255,255,0.28)] flex flex-col items-center gap-2 select-none overscroll-contain z-50"
                onClick={(e) => e.stopPropagation()}
                onWheel={handleVolumeWheel}
              >
                {/* Etykieta procentowa w spójnej kolorystyce Liquid Glass */}
                <span className="text-[9px] font-mono font-bold text-slate-100 px-1.5 py-0.5 rounded-full bg-white/[0.1] border border-white/15 whitespace-nowrap shadow-sm text-center leading-none">
                  {tutorVolume === 0 || isTutorAudioMuted ? '0%' : `${Math.round(tutorVolume * 100)}%`}
                </span>

                {/* Dotykowy i myszkowy pionowy tor suwaka głośności */}
                <div
                  ref={volumeTrackRef}
                  onPointerDown={handleTrackPointerDown}
                  onPointerMove={handleTrackPointerMove}
                  onPointerUp={handleTrackPointerUp}
                  onPointerCancel={handleTrackPointerUp}
                  className="relative h-28 w-7 flex items-center justify-center cursor-pointer touch-none select-none py-1 group"
                  title="Przesuń góra/dół, kliknij lub użyj kółka myszy, aby zmienić głośność"
                  aria-label="Regulacja głośności tutorki"
                  role="slider"
                  aria-valuenow={Math.round(tutorVolume * 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  {/* Tło i wypełnienie pionowego paska w ujednoliconej kolorystyce */}
                  <div className="absolute inset-y-2 w-2.5 rounded-full bg-slate-950/70 border border-white/15 overflow-hidden flex flex-col justify-end group-hover:border-indigo-300/45 transition-colors pointer-events-none">
                    <div
                      className={`w-full bg-gradient-to-t from-indigo-500/90 to-indigo-300/95 rounded-full shadow-[0_0_10px_rgba(129,140,248,0.45)] ${
                        isDraggingVolume ? 'transition-none' : 'transition-all duration-150 ease-out'
                      }`}
                      style={{ height: `${isTutorAudioMuted ? 0 : Math.round(tutorVolume * 100)}%` }}
                    />
                  </div>

                  {/* Ruchoma główka suwaka (thumb knob) */}
                  <div
                    className={`absolute w-3.5 h-3.5 rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.45)] border border-indigo-300 pointer-events-none flex items-center justify-center ${
                      isDraggingVolume
                        ? 'scale-125 ring-4 ring-indigo-400/30 transition-none'
                        : 'group-hover:scale-110 transition-all duration-150 ease-out'
                    }`}
                    style={{
                      bottom: `${Math.round((isTutorAudioMuted ? 0 : tutorVolume) * 96)}px`
                    }}
                  >
                    <div className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                  </div>
                </div>

                {/* Dolna ikonka wyciszenia w kapsułce */}
                <button
                  type="button"
                  onClick={handleToggleVolumeMute}
                  className="text-slate-300 hover:text-white transition-colors cursor-pointer p-1 rounded-full hover:bg-white/15"
                  title={tutorVolume === 0 || isTutorAudioMuted ? 'Włącz dźwięk' : 'Wycisz dźwięk'}
                  aria-label="Wycisz dźwięk"
                >
                  <DynamicVolumeIcon
                    volume={tutorVolume}
                    isMuted={isTutorAudioMuted}
                    className={`w-3.5 h-3.5 ${
                      tutorVolume === 0 || isTutorAudioMuted ? 'text-rose-300' : 'text-indigo-200'
                    }`}
                  />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Pływający przycisk głośności w jednolitym stylu Apple Liquid Glass (zakotwiczony w jednym miejscu bez przesuwania) */}
          <button
            type="button"
            onPointerDown={() => {
              registerUserActivity();
              voiceService.markVolumeAdjusting();
              voiceService.markUiInteraction();
            }}
            onClick={(e) => {
              e.stopPropagation();
              registerUserActivity();
              voiceService.markVolumeAdjusting();
              voiceService.markUiInteraction();
              if (!isTutorConfigured) {
                triggerUnconfiguredGuard();
                return;
              }
              if (!isVolumeSliderOpen) {
                setIsVolumeSliderOpen(true);
              } else {
                setIsVolumeSliderOpen(false);
              }
            }}
            className={`w-11 h-11 rounded-full smoked-liquid-glass transition-all duration-300 flex items-center justify-center active:scale-95 ${
              !isTutorConfigured
                ? 'opacity-40 cursor-not-allowed text-slate-500 shadow-none'
                : tutorVolume === 0 || isTutorAudioMuted
                ? 'border-rose-400/45 text-rose-200 hover:border-rose-400/70 cursor-pointer'
                : 'border-white/20 hover:border-white/35 text-slate-100 hover:text-white cursor-pointer'
            }`}
            title={
              !isTutorConfigured
                ? 'Najpierw spersonalizuj Tutora Maya'
                : `Głośność tutorki (${Math.round(tutorVolume * 100)}%) — kliknij, aby wyciszyć / najedź, aby dostosować`
            }
            aria-label="Głośność tutorki"
          >
            <DynamicVolumeIcon
              volume={tutorVolume}
              isMuted={isTutorAudioMuted}
              className={`w-4 h-4 sm:w-5 sm:h-5 ${
                tutorVolume === 0 || isTutorAudioMuted ? 'text-rose-300' : 'text-indigo-200'
              }`}
            />
          </button>
        </div>
      )}
      {/* 10. PORTAL OVERLAY DLA TOOLTIPÓW KAPSUŁKI QUIZ/FISZKI (PONAD SIDEBAREM I OVERFLOW-HIDDEN) */}
      {typeof document !== 'undefined' &&
        activeHeaderTooltip &&
        createPortal(
          <span
            role="tooltip"
            style={{
              top: `${activeHeaderTooltip.top}px`,
              left: `${activeHeaderTooltip.left}px`,
              transform: activeHeaderTooltip.alignLeft ? 'translateX(0)' : 'translateX(-50%)'
            }}
            className="fixed z-[9999] px-2.5 py-1 rounded-full smoked-liquid-glass bg-slate-900/95 border border-white/15 text-[10px] text-white font-medium whitespace-nowrap pointer-events-none transition-opacity duration-150 shadow-2xl backdrop-blur-2xl"
          >
            {activeHeaderTooltip.text}
          </span>,
          document.body
        )}
      </div>
    </div>
  );
};

export const TutorView: React.FC<TutorViewProps> = (props) => {
  const isLockedByMode = props.isPersonalized === false || !isProfilePersonalized(props.profile) || isNonPersonalizedMode();

  if (isLockedByMode) {
    return (
      <div className="flex flex-col flex-1 h-full w-full bg-transparent text-slate-100 select-none overflow-y-auto relative">
        {props.onOpenSidebar && (
          <header className="absolute top-0 left-0 right-0 z-30 pt-2.5 sm:pt-3.5 px-3 sm:px-4 md:px-6 flex items-center justify-between pointer-events-none">
            <div className="flex items-center gap-1.5 sm:gap-2 z-30 pointer-events-auto">
              <SidebarMenuButton onClick={props.onOpenSidebar} />
            </div>
          </header>
        )}

        <div className="flex-1 w-full min-h-full flex items-center justify-center p-4 sm:p-6">
          <PersonalizationLockCard
            title={
              props.isHistoryActive
                ? 'Historia sesji z Tutorem Maya jest zablokowana'
                : 'Tutor Maya wymaga personalizacji'
            }
            description={
              props.isHistoryActive
                ? 'W trybie bez personalizacji rozmowy z Tutorem AI nie są zapisywane ani dostępne w historii. Spersonalizuj profil Kerykio Learn, aby odblokować Tutora Maya i pełną historię sesji.'
                : 'Tutor AI (Maya Live) działa wyłącznie w trybie spersonalizowanym, aby dopasować styl nauczania, głos i poziom do Twojego profilu. W trybie bez personalizacji żadna sesja nie jest uruchamiana ani zapisywana.'
            }
            onOpenPersonalization={props.onOpenPersonalization}
            onBack={props.onNavigateToChat}
            backLabel="Wróć do Czatu AI"
          />
        </div>
      </div>
    );
  }

  return (
    <ConversationProvider>
      <TutorViewContent {...props} />
    </ConversationProvider>
  );
};
