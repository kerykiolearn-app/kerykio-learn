import React, { useState, useRef, useEffect, useMemo, Suspense } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { retryableLazy } from '../../utils/lazyWithRetry';
import {
  UserSettings,
  GeneratedLearningMaterial,
  Attachment,
  LearningSubSection,
  UserProgress,
  TrackedFlashcardItem,
  FlashcardCategory,
  FlashcardDeck,
  QuizQuestionItem,
  QuizItem,
  UserMistakeItem,
  LearningGoal,
  UserProfile,
  UserAccount,
  QuizSettings,
  LearningPlanMilestone,
  MistakeHandoffContext,
  Conversation
} from '../../types';
import { aiService, LearningPlanResult } from '../../services/aiService';
import { memoryService } from '../../services/memoryService';
import { difficultyService } from '../../services/difficultyService';
import {
  isNonPersonalizedMode,
  isProfilePersonalized,
  registerNonPersonalizedResetHandler
} from '../../services/modeIsolation';
import { navigationHistory } from '../../services/navigationHistory';
import { buildLearningSubRoute, parseLearningSubRoute } from '../../utils/moduleRoutes';
import { useOverlayHistorySync } from '../../hooks/useOverlayHistorySync';
import { useScrollHistoryRestoration } from '../../hooks/useScrollHistoryRestoration';
import { ecosystemService, getQuizScoreStats, computeFlashcardReviewStats } from '../../services/ecosystemService';
import { activityService } from '../../services/activityService';
import { goalService } from '../../services/goalService';
import { statisticsService } from '../../services/statisticsService';
import { studyTimerService } from '../../services/studyTimerService';
import { profileService } from '../../services/profileService';
import { PersonalizationLockCard } from '../common/PersonalizationLockCard';
import { subjectService } from '../../services/subjectService';
import { tGender } from '../../utils/grammarUtils';
import { recommendationEngine } from '../../services/recommendationEngine';
import { soundEffects } from '../../utils/soundEffects';
import { useMotionPreferences } from '../../utils/motionPreferences';
import { triggerSuccessConfetti } from '../../utils/confetti';
import { networkService } from '../../services/networkService';
import { formatLearningDuration, cleanTopicTitle } from '../../utils/learningFormatters';
import { InteractiveQuizPlayer } from '../quiz/InteractiveQuizPlayer';
import { QuizConfigModal } from '../quiz/QuizConfigModal';
import { InteractiveFlashcardPlayer } from '../flashcards/InteractiveFlashcardPlayer';
import { FlashcardConfigModal } from '../flashcards/FlashcardConfigModal';
import { FloatingCapsuleNav, CapsuleNavItem } from '../common/FloatingCapsuleNav';
import { GlassHelpOverlay, GlassHelpTileItem } from '../common/GlassHelpOverlay';
import { SidebarMenuButton } from '../common/SidebarMenuButton';
import { LiquidGlassSelect, LiquidGlassCombobox } from '../common/LiquidGlassSelect';
import { SectionLoadingScreen, SectionLoadingType } from '../common/SectionLoadingScreen';
import {
  CleanQuestionMarkBtn,
  FallingCardsIcon,
  AnimatedFolderIcon,
  AnimatedTargetCheckIcon,
  AnimatedMistakeCrossIcon,
  AnimatedMasteredCheckIcon,
  AnimatedStatsBarsIcon,
  AnimatedQuizIcon,
  AnimatedProgressIcon,
  AnimatedTrashIcon,
  AnimatedPlanCreatorIcon,
  AnimatedCircularCheckmark,
  AnimatedClockIcon
} from '../common/AnimatedNavIcons';
const loadStatisticsDashboard = () =>
  import('../statistics/StatisticsDashboard').then((m) => ({ default: m.StatisticsDashboard }));
const StatisticsDashboard = retryableLazy(loadStatisticsDashboard);
import {
  GraduationCap,
  Sparkles,
  BookOpen,
  HelpCircle,
  CheckCircle2,
  Paperclip,
  X,
  RotateCcw,
  BarChart2,
  TrendingUp,
  Award,
  ArrowRight,
  ArrowLeft,
  Layers,
  Menu,
  Puzzle,
  WifiOff,
  Target,
  Plus,
  Trash2,
  Check,
  AlertCircle,
  Clock,
  Search,
  ExternalLink,
  MapPin,
  FolderPlus,
  Folder,
  Edit2,
  Calendar,
  Compass,
  FileQuestion,
  BookMarked,
  Play,
  Pause,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Mail,
  Share2,
  Copy,
  FileText,
  FileDown,
  Flame,
  Lightbulb,
  Loader2
} from 'lucide-react';
import {
  learningPlanService,
  StoredLearningPlan,
  calculateDeadlineDate,
  isPlanCompleted
} from '../../services/learningPlanService.ts';

interface LearningViewProps {
  settings: UserSettings;
  progress?: UserProgress;
  profile?: UserProfile;
  account?: UserAccount | null;
  isPersonalized?: boolean;
  onOpenSidebar: () => void;
  isSidebarOpen: boolean;
  isMobile: boolean;
  onAddXP: (amount: number) => void;
  onStartTutorSession?: (topic: string, subject: string) => void;
  onStartTutorWithMistake?: (ctx: MistakeHandoffContext) => void;
  onExplainMistakeInChat?: (ctx: MistakeHandoffContext) => void;
  conversations?: Conversation[];
  initialSubSection?: LearningSubSection;
  initialDeckId?: string | null;
  initialDeckFallback?: { cardId?: string; deckTitle?: string } | null;
  onClearInitialDeck?: () => void;
  initialQuizId?: string | null;
  onClearInitialQuiz?: () => void;
  initialPlanId?: string | null;
  onClearInitialPlan?: () => void;
  onNavigateToTab?: (
    tab: 'chat' | 'tutor' | 'learning' | 'settings' | 'profile',
    options?: { conversationId?: string; topicHint?: string; timestamp?: string }
  ) => void;
  onOpenPersonalization?: () => void;
  onNavigateToChatWithPrompt?: (prompt: string, planTag?: { planId: string; stepNumber: number }) => void;
}

const STORAGE_FLASHCARDS_DECK = 'kerykio_learn_user_flashcards_deck_v3';
const STORAGE_FLASHCARDS_CATEGORIES = 'kerykio_learn_flashcards_categories_v3';
const STORAGE_QUIZ_HISTORY = 'kerykio_learn_quiz_history_v3';

// Przycisk opanowania błędu o płynnej animacji SVG: krzyżyk 'X' po najechaniu morphuje do połowy fistaszka, a po kliknięciu dopełnia się i wysyła kafelek ku zakładce Opanowane
const MorphingResolveButton: React.FC<{
  isResolving: boolean;
  onResolve: () => void;
  title?: string;
}> = ({ isResolving, onResolve, title = 'Oznacz jako opanowane' }) => {
  const [isHovered, setIsHovered] = useState(false);

  // Wymiary w viewBox 0 0 24 24:
  // Bez najechania: równoramienny krzyżyk X
  // Po najechaniu: linie płynnie przechodzą w zarys fistaszka (ptaszek wygięty w łuk)
  // W trakcie zatwierdzenia / opanowania: pełny, wyrazisty fistaszek checkmark
  const p1 = isResolving
    ? 'M 5.5 12 L 10.5 17'
    : isHovered
    ? 'M 6.5 12 L 10.5 16'
    : 'M 7 7 L 17 17';

  const p2 = isResolving
    ? 'M 10.5 17 L 18.5 7.5'
    : isHovered
    ? 'M 10.5 16 L 17.5 9.5'
    : 'M 17 7 L 7 17';

  return (
    <motion.button
      type="button"
      transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={onResolve}
      disabled={isResolving}
      title={title}
      className={`relative w-8 h-8 rounded-full flex items-center justify-center transition-all duration-300 border cursor-pointer ${
        isResolving
          ? 'bg-emerald-500/25 border-emerald-400 text-emerald-300 shadow-lg shadow-emerald-500/40 ring-2 ring-emerald-400/50'
          : isHovered
          ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 shadow-md shadow-emerald-500/20'
          : 'bg-white/[0.05] hover:bg-slate-800 border-white/10 text-slate-400 hover:text-emerald-300 hover:border-emerald-500/40'
      }`}
    >
      <svg className="w-4 h-4 overflow-visible" viewBox="0 0 24 24" fill="none">
        <motion.path
          d={p1}
          animate={{ d: p1 }}
          transition={{ duration: 0.26, ease: [0.4, 0, 0.2, 1] }}
          stroke={isResolving ? '#34d399' : isHovered ? '#6ee7b7' : '#94a3b8'}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <motion.path
          d={p2}
          animate={{ d: p2 }}
          transition={{ duration: 0.26, ease: [0.4, 0, 0.2, 1] }}
          stroke={isResolving ? '#34d399' : isHovered ? '#6ee7b7' : '#94a3b8'}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {isResolving && (
        <span className="absolute inset-0 rounded-full animate-ping bg-emerald-400/30 pointer-events-none" />
      )}
    </motion.button>
  );
};

// Tymczasowa pamięć odwiedzonych sekcji w RAM dla trybu bez personalizacji (bez zapisu do sessionStorage)
const ephemeralVisitedLearningSections = new Set<string>();
registerNonPersonalizedResetHandler(() => {
  ephemeralVisitedLearningSections.clear();
});

// Helpery sesyjne: zapamietywanie odwiedzonych sekcji w sesji (animacja wejsciowa raz na sesje)
const getVisitedLearningSections = (): Set<string> => {
  if (isNonPersonalizedMode()) {
    return new Set(ephemeralVisitedLearningSections);
  }
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') {
    return new Set();
  }
  try {
    const raw = sessionStorage.getItem('kerykio_visited_learning_sections');
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
};

const markLearningSectionVisited = (sec: string) => {
  if (isNonPersonalizedMode()) {
    ephemeralVisitedLearningSections.add(sec);
    return;
  }
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return;
  try {
    const raw = sessionStorage.getItem('kerykio_visited_learning_sections');
    const set: Set<string> = raw ? new Set(JSON.parse(raw)) : new Set();
    set.add(sec);
    sessionStorage.setItem('kerykio_visited_learning_sections', JSON.stringify(Array.from(set)));
  } catch (err) {
    console.error('Error updating visited learning sections:', err);
  }
};

const getQuizSourceLabel = (source?: QuizSettings['source']): string | null => {
  switch (source) {
    case 'conversation':
      return 'Z rozmowy z AI';
    case 'tutor':
      return 'Z sesji Tutora';
    case 'flashcards':
      return 'Z fiszek';
    case 'mistakes':
      return 'Powtórka błędów';
    case 'materials':
      return 'Z materiałów';
    case 'exam':
      return 'Tryb egzaminu';
    default:
      return null;
  }
};

export const LearningView: React.FC<LearningViewProps> = ({
  settings,
  progress = { xp: 0, level: 1, streakDays: 1, lastActiveDate: '', completedSessions: 0 },
  profile,
  account,
  isPersonalized,
  onOpenSidebar,
  isSidebarOpen,
  isMobile,
  onAddXP,
  onStartTutorSession,
  onStartTutorWithMistake,
  onExplainMistakeInChat,
  conversations = [],
  initialSubSection = 'nauka',
  initialDeckId = null,
  initialDeckFallback = null,
  onClearInitialDeck,
  initialQuizId = null,
  onClearInitialQuiz,
  initialPlanId = null,
  onClearInitialPlan,
  onNavigateToTab,
  onOpenPersonalization,
  onNavigateToChatWithPrompt
}) => {
  const isLockedByMode =
    isPersonalized === false || !isProfilePersonalized(profile) || isNonPersonalizedMode();

  // Dynamiczna forma gramatyczna dopasowana do wybranej w profilu płci użytkownika
  const userGender: 'male' | 'female' =
    profile?.addressForm ||
    profile?.gender ||
    (account as any)?.gender ||
    (profileService.getProfile()?.addressForm as 'male' | 'female') ||
    'male';

  // Odtworzenie zagnieżdżonego stanu nawigacji z bieżącego wpisu historii (Stage 2 & 6)
  const initialNavSnapshot = navigationHistory.peekCurrentOrLocationSnapshot('learning');
  const initialNavRoute =
    initialNavSnapshot.tab === 'learning' && initialNavSnapshot.subRoute
      ? parseLearningSubRoute(initialNavSnapshot.subRoute, initialNavSnapshot.nestedState)
      : null;

  // Podsekcja modułu nauki
  const [subSection, setSubSection] = useState<LearningSubSection>(
    initialNavRoute?.subSection || initialSubSection
  );
  const prevInitialSubSectionPropRef = useRef<LearningSubSection>(initialSubSection);

  useEffect(() => {
    if (prevInitialSubSectionPropRef.current === initialSubSection) {
      return;
    }
    prevInitialSubSectionPropRef.current = initialSubSection;
    if (!navigationHistory.isApplyingExternalNavigation()) {
      setSubSection(initialSubSection);
    }
  }, [initialSubSection]);

  const openFlashcardDeckById = (
    targetDeckId?: string | null,
    fallback?: { cardId?: string; deckTitle?: string } | null
  ) => {
    nextSyncModeRef.current = 'replace';
    setSubSection('fiszki');
    setFlashcardTab('hierarchy');
    if (isLockedByMode) {
      setActiveStudyDeckId(null);
      setActiveStudyCards(null);
      setActiveStudyTitle('');
      return;
    }
    const allAvailableDecks = ecosystemService.getDecks();
    const normalizedTitle = fallback?.deckTitle?.trim().toLowerCase() || '';
    const matchedDeck =
      (targetDeckId ? ecosystemService.getDeck(targetDeckId) : undefined) ||
      (fallback?.cardId
        ? allAvailableDecks.find((d) => d.cards?.some((c) => c.id === fallback.cardId))
        : undefined) ||
      (normalizedTitle
        ? allAvailableDecks.find((d) => d.title?.trim().toLowerCase() === normalizedTitle)
        : undefined);

    if (matchedDeck) {
      if (matchedDeck.categoryId) setCurrentNavCategoryId(matchedDeck.categoryId);
      setCurrentNavTopicName(matchedDeck.cards?.[0]?.topic || matchedDeck.topicId || null);
      setActiveStudyDeckId(matchedDeck.id);
      setActiveStudyCards(null);
      setActiveStudyTitle(matchedDeck.title || 'Sesja fiszek');
    } else {
      setActiveStudyDeckId(null);
      setActiveStudyCards(null);
      setActiveStudyTitle('');
    }
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  useEffect(() => {
    if (!initialDeckId && !initialDeckFallback?.cardId && !initialDeckFallback?.deckTitle) return;
    openFlashcardDeckById(initialDeckId, initialDeckFallback);
    onClearInitialDeck?.();
  }, [initialDeckId, initialDeckFallback]);

  const openQuizById = (targetQuizId?: string | null) => {
    nextSyncModeRef.current = 'replace';
    setSubSection('quizy');
    if (isLockedByMode) {
      setActivePlayingQuizId(null);
      setEphemeralQuiz(null);
      return;
    }
    const matchedQuiz = targetQuizId
      ? ecosystemService.getQuizzes().find((q) => q.id === targetQuizId)
      : undefined;
    if (matchedQuiz) {
      setQuizSubTab('hierarchy');
      if (matchedQuiz.subject) setCurrentQuizCategory(matchedQuiz.subject);
      if (matchedQuiz.topic) setCurrentQuizTopic(matchedQuiz.topic);
      setActivePlayingQuizId(matchedQuiz.id);
    } else {
      setActivePlayingQuizId(null);
    }
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  useEffect(() => {
    if (!initialQuizId) return;
    openQuizById(initialQuizId);
    onClearInitialQuiz?.();
  }, [initialQuizId]);

  const openLearningPlanById = (targetPlanId: string) => {
    nextSyncModeRef.current = 'replace';
    setSubSection('nauka');
    if (isLockedByMode) {
      setActivePlanId(null);
      setLearningPlan(null);
      return;
    }
    const matchedPlan = learningPlanService.getPlanById(targetPlanId);
    if (matchedPlan) {
      handleOpenStoredPlan(matchedPlan);
    } else {
      setPlanSubTab('active');
    }
  };

  useEffect(() => {
    if (!initialPlanId) return;
    openLearningPlanById(initialPlanId);
    onClearInitialPlan?.();
  }, [initialPlanId]);

  // Referencja do odwiedzonych sekcji w bieżącej sesji (animacja wejściowa odtwarza się tylko raz na sesję)
  const visitedSectionsRef = useRef<Set<string>>(getVisitedLearningSections());

  // Stan luksusowego pełnoobszarowego ekranu ładowania Apple Liquid Glass dla sekcji i menu (tylko raz na sesję)
  const [loadingSection, setLoadingSection] = useState<{ id: string; type: SectionLoadingType } | null>(() => {
    if (!visitedSectionsRef.current.has(initialSubSection)) {
      return { id: initialSubSection, type: initialSubSection };
    }
    return null;
  });

  // Zapisujemy początkową podsekcję po zamontowaniu (bezpieczne dla React StrictMode i powrotów między zakładkami)
  useEffect(() => {
    visitedSectionsRef.current.add(initialSubSection);
    markLearningSectionVisited(initialSubSection);
  }, [initialSubSection]);

  // Gwarantowany awaryjny timer dla ekranu ładowania podsekcji — asekuracyjny fallback
  useEffect(() => {
    if (!loadingSection) return;
    const timer = setTimeout(() => {
      setLoadingSection(null);
    }, 2500);
    return () => clearTimeout(timer);
  }, [loadingSection]);

  // Globalna wyszukiwarka (wszędzie okrągła lupa rozwijana płynnie w lewo w kapsułkę)
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isSearchOpen) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 70);
    }
  }, [isSearchOpen]);

  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      if (
        isSearchOpen &&
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        if (!searchQuery.trim()) {
          setIsSearchOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', handleDocumentClick);
    return () => document.removeEventListener('mousedown', handleDocumentClick);
  }, [isSearchOpen, searchQuery]);

  // Stan połączenia sieciowego
  const [isOnline, setIsOnline] = useState(networkService.isOnline());
  const [networkError, setNetworkError] = useState<string | null>(null);

  // ========================================================
  // 1. SUBSEKCJA: NAUKA (ZINDYWIDUALIZOWANY PLAN NAUKI)
  // ========================================================
  const [diagnosticTopic, setDiagnosticTopic] = useState('');
  const [diagnosticSubject, setDiagnosticSubject] = useState('');
  const [planCustomName, setPlanCustomName] = useState('');
  const [customSubjectInput, setCustomSubjectInput] = useState('');
  const [diagnosticGoal, setDiagnosticGoal] = useState('Sprawdzian / Kartkówka');
  const [customGoalInput, setCustomGoalInput] = useState('');
  const [diagnosticScope, setDiagnosticScope] = useState('');
  const [diagnosticTimeline, setDiagnosticTimeline] = useState('Za 1 tydzień');
  const [customTimelineInput, setCustomTimelineInput] = useState('');
  const [diagnosticFormat, setDiagnosticFormat] = useState('Format mieszany (otwarte + ABCD + P/F)');
  const [studyPreference, setStudyPreference] = useState('Wyjaśnienia krok po kroku i zadania praktyczne');
  const [includeSampleTest, setIncludeSampleTest] = useState(false);
  const [planGenerationError, setPlanGenerationError] = useState<string | null>(null);
  const [diagnosticKnowledge, setDiagnosticKnowledge] = useState('Automatyczny (sprawdź poziom testem diagnostycznym 10 pytań)');
  const [selectedAttachment, setSelectedAttachment] = useState<Attachment | null>(null);
  const [isPlanning, setIsPlanning] = useState(false);
  const [planProgress, setPlanProgress] = useState(0);
  const [planProgressMessage, setPlanProgressMessage] = useState('Inicjalizacja analizy...');
  const initialRestoredPlan =
    !isLockedByMode && initialNavRoute?.activePlanId
      ? learningPlanService.getPlanById(initialNavRoute.activePlanId) || null
      : null;
  const [learningPlan, setLearningPlan] = useState<LearningPlanResult | null>(initialRestoredPlan);
  const [activePlanId, setActivePlanId] = useState<string | null>(initialRestoredPlan ? initialRestoredPlan.id : null);
  const [storedPlans, setStoredPlans] = useState<StoredLearningPlan[]>(() => learningPlanService.getPlans());
  const [planSubTab, setPlanSubTab] = useState<'generator' | 'active' | 'completed'>(
    initialNavRoute?.planSubTab || 'generator'
  );
  const [planStepsDone, setPlanStepsDone] = useState<Record<number, boolean>>({});
  const [diagnosticQuizAnswer, setDiagnosticQuizAnswer] = useState<number | null>(null);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [confirmDeletePlan, setConfirmDeletePlan] = useState<StoredLearningPlan | null>(null);
  const [hoveredTrashPlanId, setHoveredTrashPlanId] = useState<string | null>(null);
  const [quizConfigLinkedPlanStep, setQuizConfigLinkedPlanStep] = useState<{ planId: string; stepNumber: number } | undefined>(undefined);
  const [quizConfigPrefillDifficulty, setQuizConfigPrefillDifficulty] = useState<QuizSettings['difficulty'] | undefined>(undefined);
  const [quizConfigPrefillContextSummary, setQuizConfigPrefillContextSummary] = useState<string | undefined>(undefined);
  const [flashcardConfigPrefillCategory, setFlashcardConfigPrefillCategory] = useState<string | undefined>(undefined);
  const [flashcardConfigPrefillContextSummary, setFlashcardConfigPrefillContextSummary] = useState<string | undefined>(undefined);

  // Synchronizacja z bazą planów nauki użytkownika
  useEffect(() => {
    const unsub = learningPlanService.subscribe(() => {
      const all = learningPlanService.getPlans();
      setStoredPlans(all);
      if (activePlanId) {
        const found = all.find((p) => p.id === activePlanId);
        if (found) {
          setLearningPlan(found);
          const doneMap: Record<number, boolean> = {};
          (found.completedSteps || []).forEach((s: number) => {
            doneMap[s] = true;
          });
          setPlanStepsDone(doneMap);
        }
      }
    });
    return unsub;
  }, [activePlanId]);

  const activePlans = useMemo(
    () => (isLockedByMode ? [] : storedPlans.filter((p) => !isPlanCompleted(p))),
    [storedPlans, isLockedByMode]
  );
  const completedPlans = useMemo(
    () => (isLockedByMode ? [] : storedPlans.filter((p) => isPlanCompleted(p))),
    [storedPlans, isLockedByMode]
  );

  // Śledzenie aktywnej nauki planu/materiału w LearningView (Stage 9)
  useEffect(() => {
    if (isLockedByMode || !activePlanId || !learningPlan) return;
    studyTimerService.startSession({
      sessionId: `learning-plan-${activePlanId}-${Date.now()}`,
      module: 'learning',
      planId: activePlanId,
      subject: learningPlan.subject || 'Nauka',
      topic: learningPlan.title || learningPlan.topic || 'Plan nauki'
    });
    return () => {
      studyTimerService.stopSession();
    };
  }, [activePlanId, isLockedByMode]);

  // AI Sugestie tematów i zakresu materiału (Kroki 2 i 3)
  const [suggestedTopics, setSuggestedTopics] = useState<string[]>([]);
  const [isLoadingTopics, setIsLoadingTopics] = useState(false);
  const [suggestedScope, setSuggestedScope] = useState<{ scopeItems: string[]; fullScopeText: string } | null>(null);
  const [isLoadingScope, setIsLoadingScope] = useState(false);
  const topicsReqSeqRef = useRef(0);
  const scopeReqSeqRef = useRef(0);
  const topicDropdownRef = useRef<HTMLDivElement>(null);
  const [isTopicDropdownOpen, setIsTopicDropdownOpen] = useState(false);
  const { reducedMotion, deletedMotion } = useMotionPreferences();

  // Nasłuchiwanie kliknięcia poza dropdown autouzupełniania tematów oraz klawisza Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (topicDropdownRef.current && !topicDropdownRef.current.contains(e.target as Node)) {
        setIsTopicDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsTopicDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Filtrowanie podpowiedzi tematów AI w czasie rzeczywistym
  const filteredSuggestedTopics = useMemo(() => {
    if (!diagnosticTopic.trim()) return suggestedTopics;
    const q = diagnosticTopic.toLowerCase().trim();
    return suggestedTopics.filter((t) => t.toLowerCase().includes(q));
  }, [suggestedTopics, diagnosticTopic]);

  // Kaskadowe czyszczenie pól formularza planu nauki
  const handleDiagnosticSubjectChange = (newSubject: string) => {
    if (newSubject !== diagnosticSubject) {
      setDiagnosticSubject(newSubject);
      setDiagnosticTopic('');
      setDiagnosticScope('');
      setSuggestedScope(null);
      setSuggestedTopics([]);
      setLearningPlan(null);
      setPlanGenerationError(null);
      topicsReqSeqRef.current++;
      scopeReqSeqRef.current++;
      setIsTopicDropdownOpen(false);
    }
  };

  const handleCustomSubjectChange = (newVal: string) => {
    setCustomSubjectInput(newVal);
    setDiagnosticTopic('');
    setDiagnosticScope('');
    setSuggestedScope(null);
    setSuggestedTopics([]);
    setLearningPlan(null);
    setPlanGenerationError(null);
    topicsReqSeqRef.current++;
    scopeReqSeqRef.current++;
    setIsTopicDropdownOpen(false);
  };

  const handleDiagnosticTopicChange = (newTopic: string) => {
    setDiagnosticTopic(newTopic);
    setSuggestedScope(null);
    setPlanGenerationError(null);
    scopeReqSeqRef.current++;
    if (!newTopic.trim()) {
      setDiagnosticScope('');
    }
  };

  const handleSelectSuggestedTopic = (topic: string) => {
    setDiagnosticTopic(topic);
    setIsTopicDropdownOpen(false);
    setSuggestedScope(null);
    setPlanGenerationError(null);
    scopeReqSeqRef.current++;
  };

  const handleClearTopic = () => {
    setDiagnosticTopic('');
    setDiagnosticScope('');
    setSuggestedScope(null);
    setPlanGenerationError(null);
    scopeReqSeqRef.current++;
    setIsTopicDropdownOpen(false);
  };

  // Statusy powiadomień eksportu (Notatnik, Kalendarz, Udostępnianie)
  const [actionFeedbackToast, setActionFeedbackToast] = useState<{ type: 'success' | 'info'; message: string } | null>(null);

  // 10-pytaniowy test diagnostyczny
  const [isDiagnosticTestOpen, setIsDiagnosticTestOpen] = useState(false);
  const [diagnosticQuestions, setDiagnosticQuestions] = useState<QuizQuestionItem[]>([]);
  const [diagnosticTestIndex, setDiagnosticTestIndex] = useState(0);
  const [diagnosticTestScore, setDiagnosticTestScore] = useState(0);
  const [diagnosticSelectedAnswer, setDiagnosticSelectedAnswer] = useState<number | null>(null);
  const [isDiagnosticAnswerConfirmed, setIsDiagnosticAnswerConfirmed] = useState(false);
  const [isGeneratingDiagnostic, setIsGeneratingDiagnostic] = useState(false);
  const [diagnosedLevelResult, setDiagnosedLevelResult] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Modale i akcje: Rozpocznij naukę teraz, E-mail dla planu, szybki quiz AI
  const [isStartLearningModalOpen, setIsStartLearningModalOpen] = useState(false);
  useOverlayHistorySync('learning_start_modal', isStartLearningModalOpen, () => setIsStartLearningModalOpen(false));
  const [isSendEmailModalOpen, setIsSendEmailModalOpen] = useState(false);
  useOverlayHistorySync('send_email', isSendEmailModalOpen, () => setIsSendEmailModalOpen(false));
  const [sendEmailTarget, setSendEmailTarget] = useState(() => account?.email || '');
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [sendEmailStatus, setSendEmailStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isGeneratingQuickQuiz, setIsGeneratingQuickQuiz] = useState(false);

  // ========================================================
  // 2. SUBSEKCJA: FISZKI (HIERARCHICZNA TALIA & SPACED REPETITION)
  // ========================================================
  // ========================================================
  // 2. SUBSEKCJA: FISZKI (EKOSYSTEM, HIERARCHIA & SPACED REPETITION)
  // ========================================================
  const [categories, setCategories] = useState<FlashcardCategory[]>(() =>
    ecosystemService.getCategories()
  );
  const [decks, setDecks] = useState<FlashcardDeck[]>(() =>
    ecosystemService.getDecks()
  );
  const [allCards, setAllCards] = useState<TrackedFlashcardItem[]>(() =>
    ecosystemService.getAllCards()
  );

  // Nawigacja hierarchiczna: Kategorie -> Tematy -> Fiszki (odtwarzana z historii przeglądarki)
  const initialFlashcardCatValid =
    !isLockedByMode &&
    initialNavRoute?.currentNavCategoryId &&
    ecosystemService.getCategories().some((c) => c.id === initialNavRoute.currentNavCategoryId)
      ? initialNavRoute.currentNavCategoryId
      : null;
  const initialFlashcardDeckValid =
    !isLockedByMode &&
    initialNavRoute?.activeStudyDeckId &&
    ecosystemService.getDeck(initialNavRoute.activeStudyDeckId)
      ? ecosystemService.getDeck(initialNavRoute.activeStudyDeckId)!
      : null;

  const [currentNavCategoryId, setCurrentNavCategoryId] = useState<string | null>(
    initialFlashcardDeckValid?.categoryId || initialFlashcardCatValid
  );
  const [currentNavTopicName, setCurrentNavTopicName] = useState<string | null>(
    initialFlashcardDeckValid?.cards?.[0]?.topic ||
      initialFlashcardDeckValid?.topicId ||
      (initialFlashcardCatValid ? initialNavRoute?.currentNavTopicName || null : null)
  );

  // Aktywna sesja nauki z odtwarzaczem
  const [activeStudyDeckId, setActiveStudyDeckId] = useState<string | null>(
    initialFlashcardDeckValid?.id || null
  );
  const [activeStudyCards, setActiveStudyCards] = useState<TrackedFlashcardItem[] | null>(null);
  const [activeStudyTitle, setActiveStudyTitle] = useState<string>(initialFlashcardDeckValid?.title || '');

  // Modale i akcje kategorii/tematów/kart
  const [isFlashcardConfigOpen, setIsFlashcardConfigOpen] = useState(false);
  useOverlayHistorySync('learning_flashcard_config', isFlashcardConfigOpen, () => setIsFlashcardConfigOpen(false));
  const [flashcardConfigPrefillTopic, setFlashcardConfigPrefillTopic] = useState('');
  const [isCreatingCat, setIsCreatingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [renamingCat, setRenamingCat] = useState<FlashcardCategory | null>(null);
  const [renameCatName, setRenameCatName] = useState('');
  const [deletingCat, setDeletingCat] = useState<FlashcardCategory | null>(null);

  const [isCreatingTopic, setIsCreatingTopic] = useState(false);
  const [newTopicName, setNewTopicName] = useState('');
  const [renamingTopic, setRenamingTopic] = useState<{ catId: string; oldName: string } | null>(null);
  const [renameTopicName, setRenameTopicName] = useState('');
  const [deletingTopic, setDeletingTopic] = useState<{ catId: string; topicName: string } | null>(null);

  const [isAddingCardModal, setIsAddingCardModal] = useState(false);
  const [newCardFront, setNewCardFront] = useState('');
  const [newCardBack, setNewCardBack] = useState('');
  const [newCardExplanation, setNewCardExplanation] = useState('');

  // ========================================================
  // 3. SUBSEKCJA: QUIZY (PRAWDZIWE OBIEKTY QUIZOWE)
  // ========================================================
  const [quizzes, setQuizzes] = useState<QuizItem[]>(() =>
    ecosystemService.getQuizzes()
  );
  const initialPlayingQuizValid =
    !isLockedByMode &&
    initialNavRoute?.activePlayingQuizId &&
    ecosystemService.getQuizzes().some((q) => q.id === initialNavRoute.activePlayingQuizId)
      ? initialNavRoute.activePlayingQuizId
      : null;
  const [quizSubTab, setQuizSubTab] = useState<'hierarchy' | 'aktywne' | 'ukonczone' | 'cele' | 'historia'>(
    initialNavRoute?.quizSubTab || 'hierarchy'
  );
  const [currentQuizCategory, setCurrentQuizCategory] = useState<string | null>(
    initialNavRoute?.currentQuizCategory || null
  );
  const [currentQuizTopic, setCurrentQuizTopic] = useState<string | null>(
    initialNavRoute?.currentQuizTopic || null
  );
  const [activePlayingQuizId, setActivePlayingQuizId] = useState<string | null>(initialPlayingQuizValid);
  const [ephemeralQuiz, setEphemeralQuiz] = useState<QuizItem | null>(null);
  const [ephemeralSampleQuiz, setEphemeralSampleQuiz] = useState<QuizItem | null>(null);
  const [isQuizConfigOpen, setIsQuizConfigOpen] = useState(false);
  useOverlayHistorySync('learning_quiz_config', isQuizConfigOpen, () => setIsQuizConfigOpen(false));
  const [quizConfigPrefillTopic, setQuizConfigPrefillTopic] = useState('');
  const [quizConfigPrefillSubject, setQuizConfigPrefillSubject] = useState('');
  const [quizConfigDiffModifier, setQuizConfigDiffModifier] = useState<'easier' | 'harder' | undefined>(undefined);
  const [deletingQuizId, setDeletingQuizId] = useState<string | null>(null);
  const [deletingQuizCat, setDeletingQuizCat] = useState<string | null>(null);
  const [deletingQuizTopic, setDeletingQuizTopic] = useState<{ subject: string; topic: string } | null>(null);
  const [isCreatingQuizTopic, setIsCreatingQuizTopic] = useState(false);
  const [newQuizTopicName, setNewQuizTopicName] = useState('');
  const [isCreatingQuizCat, setIsCreatingQuizCat] = useState(false);
  const [newQuizCategoryName, setNewQuizCategoryName] = useState('');
  const [editingQuizTitleId, setEditingQuizTitleId] = useState<string | null>(null);
  const [editingQuizTitleText, setEditingQuizTitleText] = useState<string>('');

  const handleSaveQuizTitle = (quizId: string) => {
    if (editingQuizTitleText.trim()) {
      ecosystemService.updateQuizTitle(quizId, editingQuizTitleText.trim());
      setQuizzes(ecosystemService.getQuizzes());
    }
    setEditingQuizTitleId(null);
  };
  const [isCreatingGoalModalOpen, setIsCreatingGoalModalOpen] = useState(false);
  const [newGoalModalTitle, setNewGoalModalTitle] = useState('');
  const [newGoalModalSubject, setNewGoalModalSubject] = useState('');
  const [newGoalModalCategory, setNewGoalModalCategory] = useState('Sprawdzian / Kartkówka');
  const [newGoalModalDeadline, setNewGoalModalDeadline] = useState('');
  const [newGoalModalHasDeadline, setNewGoalModalHasDeadline] = useState(true);
  const [newGoalModalDesc, setNewGoalModalDesc] = useState('');
  const [shrinkingQuizId, setShrinkingQuizId] = useState<string | null>(null);
  const [deletingDeck, setDeletingDeck] = useState<FlashcardDeck | null>(null);
  const [shrinkingDeckId, setShrinkingDeckId] = useState<string | null>(null);
  const [expandedMistakeId, setExpandedMistakeId] = useState<string | null>(null);

  // ========================================================
  // 4. SUBSEKCJA: POSTĘPY & BŁĘDY ("Czego powinienem się nauczyć?")
  // ========================================================
  type PostepySubTab = 'postepy' | 'bledy' | 'powtorki' | 'opanowane';
  const [postepySubTab, setPostepySubTab] = useState<PostepySubTab>(initialNavRoute?.postepySubTab || 'postepy');
  const [mistakes, setMistakes] = useState<UserMistakeItem[]>(() => memoryService.getMistakes());
  const [mistakeSourceFilter, setMistakeSourceFilter] = useState<'all' | 'chat' | 'quiz' | 'tutor' | 'flashcards' | 'manual'>('all');
  const [newMistakeSubject, setNewMistakeSubject] = useState('Matematyka');
  const [newMistakeTopic, setNewMistakeTopic] = useState('');
  const [newMistakeDesc, setNewMistakeDesc] = useState('');
  const [newMistakeFix, setNewMistakeFix] = useState('');
  const [newMistakeSource, setNewMistakeSource] = useState<UserMistakeItem['source']>('manual');
  const [isAddingMistake, setIsAddingMistake] = useState(false);
  const [resolvingMistakeId, setResolvingMistakeId] = useState<string | null>(null);
  const [confirmRemoveFromQueue, setConfirmRemoveFromQueue] = useState<{ id: string; type: 'mistake' | 'card'; title: string } | null>(null);
  const [resolveTargetOffset, setResolveTargetOffset] = useState<{ x: number; y: number } | null>(null);
  const [showMasteredPlusOne, setShowMasteredPlusOne] = useState(false);
  const [masteredTabCoords, setMasteredTabCoords] = useState<{ x: number; y: number } | null>(null);
  const [reviewSubjectFilter, setReviewSubjectFilter] = useState<string>('all');
  const [confirmDeleteMistakeId, setConfirmDeleteMistakeId] = useState<string | null>(null);
  const [confirmDeleteGoalId, setConfirmDeleteGoalId] = useState<string | null>(null);
  const [aiMistakeAnalyses, setAiMistakeAnalyses] = useState<
    Record<
      string,
      {
        loading: boolean;
        open: boolean;
        whatHappened: string;
        whereHappened: string;
        howToAvoid: string;
        practicalTip: string;
      }
    >
  >({});

  // Dodaj do powtórki (modal / stan formularza)
  const [isAddingReviewModalOpen, setIsAddingReviewModalOpen] = useState(false);
  const [newReviewTopic, setNewReviewTopic] = useState('');
  const [newReviewSubject, setNewReviewSubject] = useState('Matematyka');
  const [newReviewNotes, setNewReviewNotes] = useState('');
  const [selectedTimeHorizon, setSelectedTimeHorizon] = useState<'7d' | '30d' | '90d' | '6m' | '12m'>('7d');

  // ========================================================
  // 5. SUBSEKCJA: CELE EDUKACYJNE (GOAL SERVICE & AUTOMATYCZNY POSTĘP)
  // ========================================================
  const [goals, setGoals] = useState<LearningGoal[]>(() => goalService.getGoals());
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newGoalCategory, setNewGoalCategory] = useState('Sprawdzian / Kartkówka');
  const [newGoalSubject, setNewGoalSubject] = useState(settings.tutorSettings?.subject || 'Matematyka');
  const [newGoalDeadline, setNewGoalDeadline] = useState('');
  const [newGoalDescription, setNewGoalDescription] = useState('');
  const [newGoalNotes, setNewGoalNotes] = useState('');
  const [newGoalAttachments, setNewGoalAttachments] = useState<Attachment[]>([]);
  const [isGoalCreatorExpanded, setIsGoalCreatorExpanded] = useState(false);
  const [editingGoalNotesId, setEditingGoalNotesId] = useState<string | null>(null);
  const [editingGoalNotesText, setEditingGoalNotesText] = useState('');
  const goalFileInputRef = useRef<HTMLInputElement>(null);
  const cardGoalFileInputRef = useRef<HTMLInputElement>(null);
  const [attachingToGoalId, setAttachingToGoalId] = useState<string | null>(null);
  const [goalTopicInputs, setGoalTopicInputs] = useState<Record<string, string>>({});

  // Generator celów z AI (0% -> 100% progress, SFX, personalizacja z profilu)
  const [isAiGoalModalOpen, setIsAiGoalModalOpen] = useState(false);
  const [aiGoalTopic, setAiGoalTopic] = useState('');
  const [aiGoalSubject, setAiGoalSubject] = useState(() => settings.tutorSettings?.subject || profile?.interests?.[0] || 'Matematyka');
  const [aiGoalIntent, setAiGoalIntent] = useState('');
  const [aiGoalTimeframe, setAiGoalTimeframe] = useState('1 tydzień');
  const [aiGoalCustomDate, setAiGoalCustomDate] = useState('');
  const [quizConfigPrefillGoalId, setQuizConfigPrefillGoalId] = useState<string | undefined>(undefined);
  const [flashcardConfigPrefillCount, setFlashcardConfigPrefillCount] = useState<number | undefined>(undefined);
  const [flashcardConfigPrefillGoalId, setFlashcardConfigPrefillGoalId] = useState<string | undefined>(undefined);
  const [isGeneratingGoal, setIsGeneratingGoal] = useState(false);
  const [goalGenProgress, setGoalGenProgress] = useState(0);
  const [goalGenError, setGoalGenError] = useState<string | null>(null);
  const [generatedGoalProposal, setGeneratedGoalProposal] = useState<{
    title: string;
    subject: string;
    description: string;
    deadline: string;
    topics: string[];
    category: string;
  } | null>(null);

  // ========================================================
  // 6. SUBSEKCJA: STATYSTYKI I POSTĘPY (LENIWE ŁADOWANIE)
  // ========================================================
  const [statistics, setStatistics] = useState<ReturnType<typeof statisticsService.getStatistics> | null>(null);

  // Przełączniki widoków wewnątrz modułów (Cele w Fiszkach i Quizach)
  const [flashcardTab, setFlashcardTab] = useState<'hierarchy' | 'all' | 'goals'>(
    initialNavRoute?.flashcardTab || 'hierarchy'
  );
  const lastAppliedLearningSigRef = useRef<string | null>(null);
  const hasSyncedInitialRouteRef = useRef(false);
  const nextSyncModeRef = useRef<'push' | 'replace'>('replace');
  const [quizTab, setQuizTab] = useState<'quizzes' | 'goals' | 'history'>('quizzes');

  // ========================================================
  // EFEKTY I SYNCHRONIZACJA Z CENTRALNYM EKOSYSTEMEM
  // ========================================================
  useEffect(() => {
    return networkService.subscribe((online) => {
      setIsOnline(online);
      if (!online) {
        setNetworkError('Brak połączenia z internetem. Moduł nauki wymaga połączenia z siecią.');
      } else {
        setNetworkError(null);
      }
    });
  }, []);

  // Synchronizacja z centralnym ekosystemem (Kategorie, Talie, Fiszki, Quizy, Cele)
  useEffect(() => {
    const unsub = ecosystemService.subscribe(() => {
      React.startTransition(() => {
        setCategories(ecosystemService.getCategories());
        setDecks(ecosystemService.getDecks());
        setAllCards(ecosystemService.getAllCards());
        setQuizzes(ecosystemService.getQuizzes());
      });
    });
    const unsubGoals = goalService.subscribe((updated) => {
      React.startTransition(() => {
        setGoals(updated || goalService.getGoals());
      });
    });
    const unsubMemory = memoryService.subscribe(() => {
      React.startTransition(() => {
        setMistakes(memoryService.getMistakes());
      });
    });

    const handleAutoResolved = (e: any) => {
      const detail = e.detail;
      if (detail?.mistake) {
        setActionFeedbackToast({
          type: 'success',
          message: `✨ Opanowano automatycznie: ${detail.mistake.topic || detail.mistake.subject}`
        });
        // Nie dubluj dźwięku "flashcardMastered", jeśli użytkownik właśnie ocenił fiszkę w aktywnym odtwarzaczu
        const isFlashcardPlayerActive =
          typeof document !== 'undefined' &&
          Boolean(document.querySelector('[data-flashcard-player="active"]'));
        if (!isFlashcardPlayerActive) {
          soundEffects.play('flashcardMastered');
        }
      }
    };
    window.addEventListener('kerykio_mistake_auto_resolved', handleAutoResolved);

    return () => {
      unsub();
      unsubGoals();
      unsubMemory();
      window.removeEventListener('kerykio_mistake_auto_resolved', handleAutoResolved);
    };
  }, []);

  // Leniwe ładowanie i subskrypcja statystyk wyłącznie wtedy, gdy aktywna jest podsekcja Postępy (sama zakładka Statystyki zarządza własnymi zasobami)
  useEffect(() => {
    if (isLockedByMode || subSection !== 'postepy') {
      return;
    }
    setStatistics(statisticsService.getStatistics());
    const unsubStats = statisticsService.subscribe((updated) => {
      React.startTransition(() => {
        setStatistics(updated || statisticsService.getStatistics());
      });
    });
    return () => {
      unsubStats();
    };
  }, [isLockedByMode, subSection]);

  // Automatyczne wygaszanie powiadomień (np. "Usunięto wpis z bazy trudności.") po 3.5 sekundach
  useEffect(() => {
    if (!actionFeedbackToast) return;
    const timer = setTimeout(() => {
      setActionFeedbackToast(null);
    }, 3500);
    return () => clearTimeout(timer);
  }, [actionFeedbackToast]);

  // Rozwiązywanie technicznych identyfikatorów kategorii (np. cat-1792442936074-ls9c) na czytelne nazwy dla użytkownika
  const resolveMistakeSubject = (rawSubject?: string): string => {
    if (!rawSubject) return 'Wiedza ogólna';
    const trimmed = rawSubject.trim();
    if (/^cat-\d+/i.test(trimmed)) {
      const foundCat =
        categories.find((c) => c.id === trimmed) ||
        ecosystemService.getCategories().find((c) => c.id === trimmed);
      if (foundCat && foundCat.name) return foundCat.name;
      return 'Fiszki';
    }
    return trimmed.replace(/cat-\d+-[a-z0-9]+\s*•?\s*/gi, '').trim() || 'Wiedza ogólna';
  };

  // Dynamiczna analiza błędu z AI wewnątrz kafelka
  const handleAnalyzeMistakeWithAi = async (m: UserMistakeItem) => {
    const existing = aiMistakeAnalyses[m.id];
    if (existing && !existing.loading && existing.whatHappened) {
      setAiMistakeAnalyses((prev) => ({
        ...prev,
        [m.id]: { ...existing, open: !existing.open }
      }));
      soundEffects.play('click');
      return;
    }

    const readableSubject = resolveMistakeSubject(m.subject);
    const sourceLabel =
      m.source === 'quiz'
        ? 'Quiz sprawdzający'
        : m.source === 'flashcards'
        ? 'Sesja fiszek Spaced Repetition'
        : m.source === 'tutor'
        ? 'Rozmowa głosowa z Tutorem Maya'
        : m.source === 'chat'
        ? 'Czat Edukacyjny AI'
        : 'Notatka własna ucznia';

    setAiMistakeAnalyses((prev) => ({
      ...prev,
      [m.id]: {
        loading: true,
        open: true,
        whatHappened: '',
        whereHappened: '',
        howToAvoid: '',
        practicalTip: ''
      }
    }));
    soundEffects.play('pop');

    try {
      const prompt = `Przeanalizuj dokładnie poniższy błąd edukacyjny ucznia i zwróć odpowiedź WYŁĄCZNIE jako czysty JSON z polami:
{
  "whatHappened": "Dokładne wyjaśnienie na czym polega ten błąd merytoryczny lub pojęciowy (2-3 zdania)",
  "whereHappened": "Kontekst, w którym popełniono błąd i dlaczego ten moment bywa mylący",
  "howToAvoid": "Konkretna instrukcja krok po kroku jak poprawić ten błąd i więcej go nie popełnić",
  "practicalTip": "Krótka technika pamięciowa lub skojarzenie ułatwiające zapamiętanie poprawnej reguły"
}
Przedmiot: ${readableSubject}
Temat: ${m.topic}
Źródło wykrycia: ${sourceLabel}
Zidentyfikowany błąd: ${m.mistakeDescription}
Poprawna reguła / odpowiedź: ${m.correction}`;

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.3
        })
      });

      let parsed: any = null;
      if (res.ok) {
        const data = await res.json();
        const rawText = String(data?.text || data?.reply || data?.content || '');
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          parsed = JSON.parse(jsonMatch[0]);
        }
      }

      setAiMistakeAnalyses((prev) => ({
        ...prev,
        [m.id]: {
          loading: false,
          open: true,
          whatHappened:
            parsed?.whatHappened ||
            `Błąd polega na niepełnym rozróżnieniu pojęcia lub reguły w zagadnieniu „${m.topic}” (${m.mistakeDescription}). Zamiast poprawnego skojarzenia zastosowano niepełny schemat.`,
          whereHappened:
            parsed?.whereHappened ||
            `Trudność wystąpiła w module: ${sourceLabel} podczas weryfikacji tematu „${m.topic}” z przedmiotu ${readableSubject} (liczba powtórzeń błędu: ${m.frequency || 1}x).`,
          howToAvoid:
            parsed?.howToAvoid ||
            `Zawsze weryfikuj kluczową regułę: ${m.correction}. Przed udzieleniem ostatecznej odpowiedzi sprawdź definicję bazową oraz warunki zadania.`,
          practicalTip:
            parsed?.practicalTip ||
            `Skojarz pojęcie „${m.topic}” bezpośrednio z regułą nadrzędną: „${m.correction}” i powtórz je głośno własnymi słowami.`
        }
      }));
      soundEffects.play('generationComplete');
    } catch {
      setAiMistakeAnalyses((prev) => ({
        ...prev,
        [m.id]: {
          loading: false,
          open: true,
          whatHappened: `Błąd dotyczy zagadnienia „${m.topic}” (${readableSubject}): ${m.mistakeDescription}. Wynika z pominięcia kluczowego elementu definicji lub wzoru.`,
          whereHappened: `Wykryto w module: ${sourceLabel} przy temacie „${m.topic}” (wystąpienia: ${m.frequency || 1}x).`,
          howToAvoid: `Stosuj regułę naprawczą: ${m.correction}. Rozłóż pytanie na czynniki pierwsze zanim wybierzesz lub wpiszesz odpowiedź.`,
          practicalTip: `Utwórz krótkie skojarzenie łączące pytanie z odpowiedzią docelową i powtórz je w fiszkach.`
        }
      }));
      soundEffects.play('generationComplete');
    }
  };

  // ========================================================
  const handleAttachmentPaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.indexOf('image') !== -1) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) {
          const reader = new FileReader();
          reader.onload = (loadEvent) => {
            const url = loadEvent.target?.result as string;
            setSelectedAttachment({
              name: file.name || 'Wklejony_zrzut.png',
              type: 'image',
              url
            });
          };
          reader.readAsDataURL(file);
        }
        return;
      }
    }
  };

  // ========================================================
  // OBSŁUGA SUBSEKCJI 1: PLAN NAUKI, SUGESTIE AI & EXPORT
  // ========================================================

  // 1. Dynamiczne podpowiedzi tematów dla przedmiotu (profil + historia chatów/quizów/fiszek) z ochroną przed race condition
  useEffect(() => {
    const currentSeq = ++topicsReqSeqRef.current;
    const safeSub = (diagnosticSubject === 'Inny przedmiot' && customSubjectInput.trim() ? customSubjectInput.trim() : diagnosticSubject).trim();
    if (!safeSub || safeSub.length < 2) {
      setSuggestedTopics([]);
      setIsLoadingTopics(false);
      return;
    }

    setIsLoadingTopics(true);
    const timer = setTimeout(async () => {
      try {
        const lowerSub = safeSub.toLowerCase();
        const deckTopics = decks
          .filter((d: any) => !d.categoryName || d.categoryName.toLowerCase().includes(lowerSub))
          .map((d: any) => d.topicName || d.title)
          .filter(Boolean);
        const categoriesTopics = categories
          .filter((c) => c.name.toLowerCase().includes(lowerSub))
          .flatMap((c) => c.topics || [])
          .filter(Boolean);
        const chatTopics = (conversations || [])
          .filter((c) => (c.detectedSubject || '').toLowerCase().includes(lowerSub))
          .map((c) => c.detectedTopic || c.title)
          .filter(Boolean);
        const combinedRecent = Array.from(new Set([...deckTopics, ...categoriesTopics, ...chatTopics]));

        const topics = await aiService.suggestLearningTopics({
          subject: safeSub,
          userProfile: profile || (settings.personalizationPreferences as any),
          recentTopics: combinedRecent,
          typedTopicHint: diagnosticTopic.trim() || undefined
        });
        if (currentSeq !== topicsReqSeqRef.current) return;
        setSuggestedTopics(topics);
      } catch (err) {
        if (currentSeq !== topicsReqSeqRef.current) return;
        console.warn('Błąd pobierania sugestii tematów:', err);
      } finally {
        if (currentSeq === topicsReqSeqRef.current) {
          setIsLoadingTopics(false);
        }
      }
    }, 280);

    return () => {
      clearTimeout(timer);
    };
  }, [diagnosticSubject, customSubjectInput, profile, decks, categories]);

  // 2. Dynamiczne dopasowanie zakresu materiału do wybranego lub wpisanego tematu z ochroną przed race condition
  useEffect(() => {
    const currentSeq = ++scopeReqSeqRef.current;
    const safeTopic = diagnosticTopic.trim();
    const safeSub = (diagnosticSubject === 'Inny przedmiot' && customSubjectInput.trim() ? customSubjectInput.trim() : diagnosticSubject).trim();
    if (!safeTopic || safeTopic.length < 2) {
      setSuggestedScope(null);
      setIsLoadingScope(false);
      return;
    }

    setIsLoadingScope(true);
    const timer = setTimeout(async () => {
      try {
        const scope = await aiService.suggestLearningScope({
          subject: safeSub || 'Wiedza ogólna',
          topic: safeTopic,
          userProfile: profile || (settings.personalizationPreferences as any)
        });
        if (currentSeq !== scopeReqSeqRef.current) return;
        setSuggestedScope(scope);
      } catch (err) {
        if (currentSeq !== scopeReqSeqRef.current) return;
        console.warn('Błąd pobierania zakresu:', err);
      } finally {
        if (currentSeq === scopeReqSeqRef.current) {
          setIsLoadingScope(false);
        }
      }
    }, 320);

    return () => {
      clearTimeout(timer);
    };
  }, [diagnosticTopic, diagnosticSubject, customSubjectInput, profile]);

  // 3. Synchronizacja zagnieżdżonej nawigacji Centrum Nauki ze wspólnym koordynatorem navigationHistory (Stage 2 & 5)
  useScrollHistoryRestoration(mainScrollRef, 'learning', {
    routeKey: [
      subSection,
      planSubTab,
      activePlanId || '',
      flashcardTab,
      currentNavCategoryId || '',
      currentNavTopicName || '',
      activeStudyDeckId || '',
      quizSubTab,
      currentQuizCategory || '',
      currentQuizTopic || '',
      activePlayingQuizId || '',
      postepySubTab
    ].join('|'),
    isReady: !loadingSection
  });

  const handleSubSectionChangeWithHistory = (newSec: LearningSubSection) => {
    if (newSec === subSection) return;
    soundEffects.play('nav');
    if (!visitedSectionsRef.current.has(newSec)) {
      visitedSectionsRef.current.add(newSec);
      markLearningSectionVisited(newSec);
      setLoadingSection({ id: `${newSec}-${Date.now()}`, type: newSec });
    }
    setSubSection(newSec);
  };

  // Zapis bieżących zmian zagnieżdżonych widoków w historii przeglądarki
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (navigationHistory.isApplyingExternalNavigation()) return;

    const effectiveSubRoute = buildLearningSubRoute({
      subSection,
      planSubTab,
      activePlanId,
      hasUnsavedPlan: Boolean(learningPlan && !activePlanId),
      flashcardTab,
      currentNavCategoryId,
      currentNavTopicName,
      activeStudyDeckId,
      hasEphemeralStudy: Boolean(activeStudyCards && !activeStudyDeckId),
      quizSubTab,
      currentQuizCategory,
      currentQuizTopic,
      activePlayingQuizId,
      hasEphemeralQuiz: Boolean(ephemeralQuiz && !activePlayingQuizId),
      postepySubTab
    });

    if (lastAppliedLearningSigRef.current !== null) {
      const expected = lastAppliedLearningSigRef.current;
      lastAppliedLearningSigRef.current = null;
      if ((effectiveSubRoute ?? '') === expected) {
        return;
      }
    }

    const nestedState: Record<string, unknown> = {
      subSection,
      flashcardTab,
      categoryId: currentNavCategoryId,
      topicName: currentNavTopicName,
      quizSubTab,
      quizCategory: currentQuizCategory,
      quizTopic: currentQuizTopic,
      planSubTab,
      postepySubTab
    };

    const syncMode = !hasSyncedInitialRouteRef.current ? 'replace' : nextSyncModeRef.current;
    hasSyncedInitialRouteRef.current = true;
    nextSyncModeRef.current = 'push';

    navigationHistory.syncModuleRoute(
      'learning',
      {
        subRoute: effectiveSubRoute,
        nestedState
      },
      syncMode
    );
  }, [
    subSection,
    planSubTab,
    activePlanId,
    learningPlan,
    flashcardTab,
    currentNavCategoryId,
    currentNavTopicName,
    activeStudyDeckId,
    activeStudyCards,
    quizSubTab,
    currentQuizCategory,
    currentQuizTopic,
    activePlayingQuizId,
    ephemeralQuiz,
    postepySubTab
  ]);

  // Odtwarzanie zagnieżdżonego widoku przy Browser Back / Forward / hashchange
  useEffect(() => {
    const applySnapshot = (snap: ReturnType<typeof navigationHistory.getCurrentSnapshot>) => {
      if (snap.tab !== 'learning') return;

      setIsDiagnosticTestOpen(snap.overlay === 'diagnostic_test');

      const parsed = parseLearningSubRoute(snap.subRoute, snap.nestedState);
      const targetSec = parsed.subSection || 'nauka';

      let repairedInvalidTarget = false;
      let resolvedPlan: LearningPlanResult | null = null;
      let resolvedPlanId: string | null = null;
      if (!isLockedByMode && parsed.activePlanId) {
        const foundPlan = learningPlanService.getPlanById(parsed.activePlanId);
        if (foundPlan) {
          resolvedPlan = foundPlan;
          resolvedPlanId = foundPlan.id;
        } else {
          repairedInvalidTarget = true;
        }
      }

      let resolvedCatId = parsed.currentNavCategoryId || null;
      let resolvedTopic = parsed.currentNavTopicName || null;
      if (resolvedCatId && !ecosystemService.getCategories().some((c) => c.id === resolvedCatId)) {
        resolvedCatId = null;
        resolvedTopic = null;
        repairedInvalidTarget = true;
      }

      let resolvedDeckId = parsed.activeStudyDeckId || null;
      let resolvedDeckTitle = '';
      if (resolvedDeckId) {
        const deck = ecosystemService.getDeck(resolvedDeckId);
        if (deck) {
          resolvedDeckTitle = deck.title || 'Sesja fiszek';
          if (deck.categoryId) resolvedCatId = deck.categoryId;
          resolvedTopic = deck.cards?.[0]?.topic || deck.topicId || resolvedTopic;
        } else {
          resolvedDeckId = null;
          repairedInvalidTarget = true;
        }
      }

      let resolvedQuizId = parsed.activePlayingQuizId || null;
      if (resolvedQuizId && !ecosystemService.getQuizzes().some((q) => q.id === resolvedQuizId)) {
        resolvedQuizId = null;
        repairedInvalidTarget = true;
      }

      const targetSubRoute = buildLearningSubRoute({
        subSection: targetSec,
        planSubTab: parsed.planSubTab || 'generator',
        activePlanId: resolvedPlanId,
        hasUnsavedPlan: Boolean(parsed.hasUnsavedPlan && !resolvedPlanId),
        flashcardTab: parsed.flashcardTab || 'hierarchy',
        currentNavCategoryId: resolvedCatId,
        currentNavTopicName: resolvedTopic,
        activeStudyDeckId: resolvedDeckId,
        hasEphemeralStudy: Boolean(parsed.hasEphemeralStudy && !resolvedDeckId),
        quizSubTab: parsed.quizSubTab || 'hierarchy',
        currentQuizCategory: parsed.currentQuizCategory || null,
        currentQuizTopic: parsed.currentQuizTopic || null,
        activePlayingQuizId: resolvedQuizId,
        hasEphemeralQuiz: Boolean(parsed.hasEphemeralQuiz && !resolvedQuizId),
        postepySubTab: parsed.postepySubTab || 'postepy'
      });
      lastAppliedLearningSigRef.current = targetSubRoute ?? '';
      if (targetSec !== subSection) {
        if (!visitedSectionsRef.current.has(targetSec)) {
          visitedSectionsRef.current.add(targetSec);
          markLearningSectionVisited(targetSec);
          setLoadingSection({ id: `${targetSec}-${Date.now()}`, type: targetSec });
        }
        setSubSection(targetSec);
      }

      setPlanSubTab(parsed.planSubTab || 'generator');
      if (parsed.hasUnsavedPlan) {
        // Nie nadpisuj ewentualnego aktualnego tymczasowego planu
      } else {
        setActivePlanId(resolvedPlanId);
        setLearningPlan(resolvedPlan);
      }

      setFlashcardTab(parsed.flashcardTab || 'hierarchy');
      setCurrentNavCategoryId(resolvedCatId);
      setCurrentNavTopicName(resolvedTopic);
      setActiveStudyDeckId(resolvedDeckId);
      if (resolvedDeckTitle) setActiveStudyTitle(resolvedDeckTitle);
      if (!parsed.hasEphemeralStudy) {
        setActiveStudyCards(null);
      }

      setQuizSubTab(parsed.quizSubTab || 'hierarchy');
      setCurrentQuizCategory(parsed.currentQuizCategory || null);
      setCurrentQuizTopic(parsed.currentQuizTopic || null);
      setActivePlayingQuizId(resolvedQuizId);
      if (!parsed.hasEphemeralQuiz) {
        setEphemeralQuiz(null);
      }

      setPostepySubTab(parsed.postepySubTab || 'postepy');

      if (repairedInvalidTarget) {
        const cleanSubRoute = buildLearningSubRoute({
          subSection: targetSec,
          planSubTab: parsed.planSubTab || 'generator',
          activePlanId: resolvedPlanId,
          hasUnsavedPlan: false,
          flashcardTab: parsed.flashcardTab || 'hierarchy',
          currentNavCategoryId: resolvedCatId,
          currentNavTopicName: resolvedTopic,
          activeStudyDeckId: resolvedDeckId,
          hasEphemeralStudy: false,
          quizSubTab: parsed.quizSubTab || 'hierarchy',
          currentQuizCategory: parsed.currentQuizCategory || null,
          currentQuizTopic: parsed.currentQuizTopic || null,
          activePlayingQuizId: resolvedQuizId,
          hasEphemeralQuiz: false,
          postepySubTab: parsed.postepySubTab || 'postepy'
        });
        navigationHistory.replaceView({ tab: 'learning', subRoute: cleanSubRoute });
      }
    };

    return navigationHistory.subscribe((snap, meta) => {
      if (meta.source === 'popstate' || meta.source === 'hashchange' || meta.source === 'init') {
        applySnapshot(snap);
      }
    });
  }, [isLockedByMode, subSection]);

  // 4. Generowanie planu z uczciwym postępem (0-100%) i rzetelną obsługą błędów (Etap 20)
  const executePlanGeneration = async (knowledgeLevelToUse: string) => {
    setIsPlanning(true);
    setPlanProgress(8);
    setPlanProgressMessage('Inicjalizacja analizy profilu edukacyjnego...');
    setNetworkError(null);
    setPlanGenerationError(null);

    let currentP = 8;
    const progressTimer = setInterval(() => {
      if (currentP < 40) {
        currentP = Math.min(92, currentP + Math.random() * 4 + 3);
      } else if (currentP < 75) {
        currentP = Math.min(92, currentP + Math.random() * 3 + 1.5);
      } else if (currentP < 92) {
        currentP = Math.min(92, currentP + 1);
      }
      setPlanProgress(Math.floor(currentP));
      if (currentP < 25) {
        setPlanProgressMessage('Analizuję profil edukacyjny i zakres materiału...');
      } else if (currentP < 55) {
        setPlanProgressMessage('Opracowuję optymalne etapy nauki i kamienie milowe...');
      } else if (currentP < 78) {
        setPlanProgressMessage('Dobieram zagadnienia, pojęcia i zadania weryfikacyjne...');
      } else {
        setPlanProgressMessage('Finalizuję spersonalizowany harmonogram działania...');
      }
    }, 220);

    const topicName = diagnosticTopic.trim() || selectedAttachment?.name || 'Nowy temat';
    const effectiveSubject = (diagnosticSubject === 'Inny przedmiot' && customSubjectInput.trim() ? customSubjectInput.trim() : diagnosticSubject).trim() || 'Wiedza ogólna';
    const effectiveGoal = diagnosticGoal === 'Inny cel' && customGoalInput.trim() ? customGoalInput.trim() : diagnosticGoal;
    const effectiveTimeline = diagnosticTimeline === 'Inny termin' && customTimelineInput.trim() ? customTimelineInput.trim() : diagnosticTimeline;
    const customTitle = planCustomName.trim();
    const cleanScope = diagnosticScope.trim() || undefined;

    try {
      const plan = await aiService.generateLearningPlan({
        planName: customTitle || undefined,
        title: customTitle || undefined,
        topic: topicName,
        subject: effectiveSubject,
        scope: cleanScope,
        goalReason: effectiveGoal,
        timeline: effectiveTimeline,
        examFormat: diagnosticFormat,
        currentKnowledge: knowledgeLevelToUse,
        studyPreference,
        includeSampleTest,
        attachmentText: selectedAttachment?.content,
        userProfile: (profile || settings.personalizationPreferences) as any,
        userGender: (profile?.gender as any) || 'neutral'
      });

      clearInterval(progressTimer);

      // Rejestracja powiązanego przykładowego testu, jeśli został wygenerowany
      let linkedQuizId: string | undefined = undefined;
      if (includeSampleTest && Array.isArray(plan.sampleTestQuestions) && plan.sampleTestQuestions.length > 0) {
        try {
          const validQuestions: QuizQuestionItem[] = plan.sampleTestQuestions.map((q, idx) => ({
            id: q.id || `sample-q-${idx}-${Date.now()}`,
            question: q.question,
            options: q.options,
            correctIndex: q.correctIndex,
            explanation: q.explanation
          }));
          if (isLockedByMode) {
            const sampleEphemeralQuiz: QuizItem = {
              id: `ephemeral-sample-quiz-${Date.now()}`,
              title: `Przykładowy test: ${plan.title || plan.topic}`,
              subject: effectiveSubject,
              topic: plan.topic,
              source: 'topic',
              settings: {
                questionCount: validQuestions.length,
                difficulty: 'mixed',
                questionType: 'single_choice',
                timeLimitSeconds: 0,
                source: 'topic'
              },
              questions: validQuestions,
              difficulty: 'mixed',
              timeLimit: 0,
              currentQuestionIndex: 0,
              answers: {},
              score: 0,
              earnedPoints: 0,
              maxPoints: validQuestions.length,
              scorePercentage: 0,
              status: 'active',
              createdAt: new Date().toISOString()
            };
            setEphemeralSampleQuiz(sampleEphemeralQuiz);
            linkedQuizId = sampleEphemeralQuiz.id;
          } else {
            const sampleQuiz = ecosystemService.createQuiz({
              title: `Przykładowy test: ${plan.title || plan.topic}`,
              subject: effectiveSubject,
              topic: plan.topic,
              questions: validQuestions
            });
            if (sampleQuiz) {
              linkedQuizId = sampleQuiz.id;
            }
          }
        } catch (sqErr) {
          console.warn('Nie udało się utworzyć powiązanego quizu testowego:', sqErr);
        }
      }

      setPlanProgress(100);
      setPlanProgressMessage('100% — Plan gotowy! Otwieram harmonogram nauki...');
      await new Promise((r) => setTimeout(r, 300));

      const deadline = calculateDeadlineDate(effectiveTimeline);
      const finalTitle = plan.title || customTitle || topicName;
      const saved = learningPlanService.savePlan({
        ...plan,
        title: finalTitle,
        topic: topicName,
        level: knowledgeLevelToUse,
        deadlineDate: deadline,
        linkedQuizId: linkedQuizId || plan.linkedQuizId,
        scope: cleanScope
      });
      setActivePlanId(isLockedByMode ? null : saved.id);
      setLearningPlan(saved);
      setPlanStepsDone({});
      setPlanSubTab('generator');
      if (!isLockedByMode) {
        onAddXP(30);
      }
    } catch (err: any) {
      clearInterval(progressTimer);
      console.error('Błąd rzeczywistego generowania planu nauki:', err);
      setPlanProgress(0);
      const message = err?.message || 'Nie udało się wygenerować planu nauki. Sprawdź połączenie i spróbuj ponownie.';
      setPlanGenerationError(message);
      setPlanProgressMessage('Wystąpił błąd podczas generowania planu.');
      setActionFeedbackToast({
        type: 'info',
        message: 'Błąd generowania planu. Sprawdź sieć i spróbuj ponownie.'
      });
    } finally {
      setIsPlanning(false);
    }
  };

  const handleStartDiagnosticFlow = async () => {
    const effectiveSubject = (diagnosticSubject === 'Inny przedmiot' && customSubjectInput.trim() ? customSubjectInput.trim() : diagnosticSubject).trim() || 'Wiedza ogólna';
    const effectiveTopic = diagnosticTopic.trim() || selectedAttachment?.name || 'Nowy temat';

    setIsGeneratingDiagnostic(true);
    setIsDiagnosticTestOpen(true);
    setDiagnosticTestIndex(0);
    setDiagnosticTestScore(0);
    setDiagnosticSelectedAnswer(null);
    setIsDiagnosticAnswerConfirmed(false);
    setDiagnosedLevelResult(null);

    navigationHistory.openOverlay('diagnostic_test');

    try {
      const questions = await aiService.generateCustomQuiz({
        topic: effectiveTopic,
        subject: effectiveSubject,
        contextSummary: diagnosticScope.trim() || `Format: ${diagnosticFormat}, Cel: ${diagnosticGoal}`,
        count: 10,
        difficulty: 'mixed',
        questionType: 'mixed'
      });
      setDiagnosticQuestions(questions);
    } catch (err: any) {
      console.error('Błąd generowania pytań diagnostycznych:', err);
      setIsDiagnosticTestOpen(false);
      executePlanGeneration('Podstawy, potrzebuję powtórki i praktyki');
    } finally {
      setIsGeneratingDiagnostic(false);
    }
  };

  const handleSelectDiagnosticOption = (optionIndex: number) => {
    if (isDiagnosticAnswerConfirmed) return;
    setDiagnosticSelectedAnswer(optionIndex);
    setIsDiagnosticAnswerConfirmed(true);

    const currentQ = diagnosticQuestions[diagnosticTestIndex];
    if (currentQ && optionIndex === currentQ.correctIndex) {
      setDiagnosticTestScore((prev) => prev + 1);
    }
  };

  const handleNextDiagnosticQuestion = () => {
    if (diagnosticTestIndex + 1 < diagnosticQuestions.length) {
      setDiagnosticTestIndex((prev) => prev + 1);
      setDiagnosticSelectedAnswer(null);
      setIsDiagnosticAnswerConfirmed(false);
    } else {
      let finalLevel = 'Podstawy (21-50%)';
      if (diagnosticTestScore <= 2) {
        finalLevel = 'Od zera (0-20%)';
      } else if (diagnosticTestScore <= 5) {
        finalLevel = 'Podstawy (21-50%)';
      } else if (diagnosticTestScore <= 8) {
        finalLevel = 'Średniozaawansowany (51-80%)';
      } else {
        finalLevel = 'Zaawansowany (81-100%)';
      }

      setDiagnosedLevelResult(finalLevel);
    }
  };

  const handleConfirmDiagnosedPlan = () => {
    setIsDiagnosticTestOpen(false);
    const levelToUse = diagnosedLevelResult || 'Podstawy (21-50%)';
    executePlanGeneration(levelToUse);
  };

  const handleGeneratePlan = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!diagnosticTopic.trim() && !selectedAttachment) || !diagnosticSubject.trim()) return;

    if (diagnosticKnowledge.toLowerCase().includes('automatyczn')) {
      handleStartDiagnosticFlow();
    } else {
      executePlanGeneration(diagnosticKnowledge);
    }
  };

  // 5. Akcje eksportu planu: Notatnik telefonu, Kalendarz (.ics + Google), Udostępnianie
  const handleSaveToPhoneNotes = async () => {
    if (!learningPlan) return;
    const formattedNotes = [
      `📚 PLAN NAUKI: ${learningPlan.topic}`,
      `📌 Przedmiot: ${learningPlan.subject} | ⏱️ Czas: ${learningPlan.targetTimeline}`,
      ``,
      `💡 DIAGNOZA DYDAKTYCZNA:`,
      learningPlan.diagnosticSummary,
      ``,
      `🎯 ETAPY REALIZACJI PLANU:`,
      ...learningPlan.milestones.map((m) =>
        `[Etap ${m.stepNumber}] ${m.title} (~${m.estimatedMinutes} min)\n• Zakres: ${m.description}\n• Pojęcia: ${m.conceptsToMaster.join(', ')}\n• Zadanie praktyczne: ${m.practiceAction}\n`
      ),
      learningPlan.suggestedFlashcards?.length ? `🗂️ KLUCZOWE FISZKI:\n${learningPlan.suggestedFlashcards.map((f, i) => `${i + 1}. ${f.front} -> ${f.back}`).join('\n')}\n` : '',
      `---\nWygenerowano w Kerykio Learn • ${new Date().toLocaleDateString('pl-PL')}`
    ].filter(Boolean).join('\n');

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(formattedNotes);
      }
      const blob = new Blob([formattedNotes], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `plan-nauki-${learningPlan.topic.replace(/[^a-zA-Z0-9ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, '_').toLowerCase()}.txt`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setActionFeedbackToast({
        type: 'success',
        message: 'Plan skopiowano do schowka i pobrano notatkę! Możesz wkleić go w Notatkach lub Google Keep.'
      });
      setTimeout(() => setActionFeedbackToast(null), 4500);
    } catch (e) {
      console.error(e);
      setActionFeedbackToast({
        type: 'info',
        message: 'Plan przygotowany do schowka telefonu.'
      });
      setTimeout(() => setActionFeedbackToast(null), 3000);
    }
  };

  const handleAddToCalendar = () => {
    if (!learningPlan) return;
    const now = new Date();
    const startDate = new Date(now.getTime() + 60 * 60 * 1000);
    const endDate = new Date(startDate.getTime() + 45 * 60 * 1000);

    const pad = (n: number) => n.toString().padStart(2, '0');
    const formatIcsDate = (d: Date) =>
      `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;

    const icsContent = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Kerykio Learn//Plan Nauki//PL',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:kerykio-plan-${Date.now()}@kerykio.learn`,
      `DTSTAMP:${formatIcsDate(now)}Z`,
      `DTSTART:${formatIcsDate(startDate)}`,
      `DTEND:${formatIcsDate(endDate)}`,
      `SUMMARY:Nauka: ${learningPlan.topic} (${learningPlan.subject})`,
      `DESCRIPTION:${learningPlan.diagnosticSummary.replace(/\n/g, '\\n')}\\n\\nEtapy: ${learningPlan.milestones.map((m) => m.title).join('; ')}`,
      'STATUS:CONFIRMED',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');

    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `przypomnienie-nauka-${learningPlan.topic.replace(/[^a-zA-Z0-9]/g, '_')}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    setActionFeedbackToast({
      type: 'success',
      message: 'Pobrano plik kalendarza (.ics)! Otwórz go, aby dodać przypomnienie do kalendarza w telefonie.'
    });
    setTimeout(() => setActionFeedbackToast(null), 5000);
  };

  const handleSharePlan = async () => {
    if (!learningPlan) return;
    const shareText = `Mój plan nauki w Kerykio Learn:\n📚 Temat: ${learningPlan.topic} (${learningPlan.subject})\n⏱️ Czas: ${learningPlan.targetTimeline}\n${learningPlan.diagnosticSummary}`;
    if (typeof navigator !== 'undefined' && (navigator as any).share) {
      try {
        await (navigator as any).share({
          title: `Plan nauki: ${learningPlan.topic}`,
          text: shareText,
          url: window.location.href
        });
        return;
      } catch (err) {
        // User cancelled or aborted share dialog
      }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(`${shareText}\n\n${window.location.href}`);
      setActionFeedbackToast({
        type: 'success',
        message: 'Skopiowano treść i link do schowka!'
      });
      setTimeout(() => setActionFeedbackToast(null), 3000);
    }
  };

  const mapPlanLevelToQuizDifficulty = (level?: string): QuizSettings['difficulty'] => {
    if (!level) return 'adaptive';
    const l = level.toLowerCase();
    if (l.includes('podstaw') || l.includes('początkuj') || l.includes('0-20') || l.includes('21-50') || l.includes('łatw') || l.includes('easy')) {
      return 'easy';
    }
    if (l.includes('zaawans') || l.includes('trudn') || l.includes('81-100') || l.includes('hard')) {
      return 'hard';
    }
    if (l.includes('średni') || l.includes('srednio') || l.includes('51-80') || l.includes('medium')) {
      return 'medium';
    }
    return 'adaptive';
  };

  const handleOpenStoredPlan = (plan: StoredLearningPlan) => {
    setActivePlanId(plan.id);
    setLearningPlan(plan);
    const stepsDone: Record<number, boolean> = {};
    (plan.completedSteps || []).forEach((s: number) => {
      stepsDone[s] = true;
    });
    setPlanStepsDone(stepsDone);
    setDiagnosticQuizAnswer(null);
    setPlanSubTab('generator');
  };

  const handleDeleteStoredPlan = (e: React.MouseEvent, plan: StoredLearningPlan) => {
    e.stopPropagation();
    setConfirmDeletePlan(plan);
  };

  const handleConfirmDeletePlan = (planId: string) => {
    learningPlanService.deletePlan(planId);
    if (activePlanId === planId) {
      setActivePlanId(null);
      setLearningPlan(null);
      setPlanStepsDone({});
    }
    setConfirmDeletePlan(null);
    soundEffects.play('pop');
    setActionFeedbackToast({
      type: 'success',
      message: 'Plan nauki został pomyślnie usunięty.'
    });
    setTimeout(() => setActionFeedbackToast(null), 3500);
  };

  const handleTogglePlanStep = (stepNumber: number) => {
    if (!isLockedByMode && activePlanId) {
      const updated = learningPlanService.toggleStep(activePlanId, stepNumber);
      if (updated) {
        setLearningPlan(updated);
        const stepsDone: Record<number, boolean> = {};
        (updated.completedSteps || []).forEach((s: number) => {
          stepsDone[s] = true;
        });
        setPlanStepsDone(stepsDone);
      }
    } else {
      setPlanStepsDone((prev) => {
        const next = !prev[stepNumber];
        return { ...prev, [stepNumber]: next };
      });
    }
  };

  const handleExpandStepInChat = (milestone: LearningPlanMilestone) => {
    if (!learningPlan) return;
    const planId = (learningPlan as StoredLearningPlan).id || activePlanId || `plan-${Date.now()}`;
    const stepNum = milestone.stepNumber;
    const subtopicsText = milestone.subtopics && milestone.subtopics.length > 0
      ? `\nKluczowe zagadnienia do omówienia:\n- ${milestone.subtopics.join('\n- ')}`
      : '';
    const watchForText = milestone.whatToWatchFor
      ? `\nNa co zwrócić szczególną uwagę / pułapki: ${milestone.whatToWatchFor}`
      : '';
    const conceptsText = milestone.conceptsToMaster && milestone.conceptsToMaster.length > 0
      ? `\nPojęcia do opanowania: ${milestone.conceptsToMaster.join(', ')}`
      : '';
    const practiceText = milestone.practiceAction
      ? `\nZadanie praktyczne: ${milestone.practiceAction}`
      : '';

    const prompt = `Cześć! Realizuję mój plan nauki z przedmiotu: ${learningPlan.subject}, temat: "${learningPlan.topic}".\n\nChcę teraz przejść Etap ${stepNum}: "${milestone.title}".\nOpis etapu: ${milestone.description}${subtopicsText}${conceptsText}${watchForText}${practiceText}\n\nWyjaśnij mi przystępnie ten etap, przedstaw najważniejsze reguły krok po kroku oraz zadaj mi 1-2 pytania sprawdzające, żebym upewnił się, że wszystko rozumiem!`;

    if (onNavigateToChatWithPrompt) {
      onNavigateToChatWithPrompt(prompt, { planId, stepNumber: stepNum });
    } else if (onNavigateToTab) {
      onNavigateToTab('chat');
    }
  };

  const handleCreateQuizForStep = (milestone: LearningPlanMilestone) => {
    if (!learningPlan) return;
    const planId = (learningPlan as StoredLearningPlan).id || activePlanId || `plan-${Date.now()}`;
    const planLevel = (learningPlan as StoredLearningPlan).level || diagnosticKnowledge;
    const autoDifficulty = mapPlanLevelToQuizDifficulty(planLevel);
    const subtopicsStr = milestone.subtopics?.length ? ` Zagadnienia: ${milestone.subtopics.join(', ')}.` : '';
    const conceptsStr = milestone.conceptsToMaster?.length ? ` Pojęcia: ${milestone.conceptsToMaster.join(', ')}.` : '';
    const watchStr = milestone.whatToWatchFor ? ` Uwaga na: ${milestone.whatToWatchFor}.` : '';

    setQuizConfigPrefillSubject(learningPlan.subject || 'Edukacja');
    setQuizConfigPrefillTopic(`${learningPlan.topic} - ${milestone.title}`);
    setQuizConfigPrefillDifficulty(autoDifficulty);
    setQuizConfigLinkedPlanStep({ planId, stepNumber: milestone.stepNumber });
    setQuizConfigPrefillContextSummary(`Etap ${milestone.stepNumber} planu nauki: ${milestone.description}.${subtopicsStr}${conceptsStr}${watchStr}`);
    setIsQuizConfigOpen(true);
  };

  const handleCreateFlashcardsForStep = (milestone: LearningPlanMilestone) => {
    if (!learningPlan) return;
    const subtopicsStr = milestone.subtopics?.length ? ` Zagadnienia: ${milestone.subtopics.join(', ')}.` : '';
    const conceptsStr = milestone.conceptsToMaster?.length ? ` Pojęcia: ${milestone.conceptsToMaster.join(', ')}.` : '';

    setFlashcardConfigPrefillCategory(learningPlan.subject || 'Edukacja');
    setFlashcardConfigPrefillTopic(`${learningPlan.topic} - ${milestone.title}`);
    setFlashcardConfigPrefillContextSummary(`Etap ${milestone.stepNumber} planu nauki: ${milestone.description}.${subtopicsStr}${conceptsStr}`);
    setFlashcardConfigPrefillCount(5);
    setIsFlashcardConfigOpen(true);
  };

  const handleImportPlanFlashcards = () => {
    if (!learningPlan?.suggestedFlashcards) return;
    if (isLockedByMode) {
      const transientCards: TrackedFlashcardItem[] = learningPlan.suggestedFlashcards.map((f, idx) => ({
        id: `ephemeral-plan-fc-${Date.now()}-${idx}`,
        deckId: 'ephemeral-plan',
        categoryId: learningPlan.subject || 'Ogólne',
        topic: learningPlan.topic,
        front: f.front,
        back: f.back,
        source: 'ephemeral',
        status: 'new',
        reviewCount: 0,
        wrongCount: 0
      }));
      setActiveStudyDeckId(null);
      setActiveStudyCards(transientCards);
      setActiveStudyTitle(`Fiszki: ${learningPlan.topic}`);
      triggerSuccessConfetti();
      handleSubSectionChangeWithHistory('fiszki');
      return;
    }
    ecosystemService.createDeck({
      title: `Plan nauki: ${learningPlan.topic}`,
      categoryName: learningPlan.subject,
      topicName: learningPlan.topic,
      cards: learningPlan.suggestedFlashcards.map((f) => ({
        front: f.front,
        back: f.back
      }))
    });
    triggerSuccessConfetti();
    handleSubSectionChangeWithHistory('fiszki');
  };

  const handleOpenSendPlanEmailModal = () => {
    setSendEmailTarget(account?.email || '');
    setSendEmailStatus(null);
    setIsSendEmailModalOpen(true);
  };

  const handleSendPlanEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendEmailTarget.trim() || !learningPlan) return;
    setIsSendingEmail(true);
    setSendEmailStatus(null);

    try {
      const res = await fetch('/api/learning/send-plan-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: sendEmailTarget.trim(),
          topic: learningPlan.topic,
          subject: learningPlan.subject,
          timeline: learningPlan.targetTimeline,
          summary: learningPlan.diagnosticSummary,
          milestones: learningPlan.milestones
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Nie udało się wysłać planu na e-mail.');
      }
      setSendEmailStatus({ type: 'success', message: data.message || 'Plan został wysłany!' });
      soundEffects.playSuccess();
    } catch (err: any) {
      setSendEmailStatus({
        type: 'error',
        message: err.message || 'Usługa wysyłki e-mail nie jest obecnie skonfigurowana na serwerze.'
      });
      soundEffects.playError();
    } finally {
      setIsSendingEmail(false);
    }
  };

  const handleCopyPlanText = () => {
    if (!learningPlan) return;
    const text = `PLAN NAUKI: ${learningPlan.topic} (${learningPlan.subject})\n` +
      `Termin: ${learningPlan.targetTimeline}\n\n` +
      `Diagnoza dydaktyczna:\n${learningPlan.diagnosticSummary}\n\n` +
      `Etapy nauki:\n` +
      learningPlan.milestones.map((m, i) => `${i + 1}. ${m.title} (${m.estimatedMinutes} min)\n   ${m.description}\n   Akcja: ${m.practiceAction}`).join('\n\n');
    navigator.clipboard.writeText(text);
    setActionFeedbackToast({
      type: 'success',
      message: 'Treść planu została skopiowana do schowka!'
    });
    soundEffects.play('pop');
  };

  const handleGenerateAiQuizQuick = async () => {
    setIsGeneratingQuickQuiz(true);
    try {
      const topSubject = settings.tutorSettings?.subject || 'Wiedza ogólna';
      const topTopic = diagnosticTopic.trim() || 'Kluczowe pojęcia i zagadnienia';
      const mistakes = memoryService.getMistakes();
      const mistakesContext = mistakes.length > 0
        ? `Trudniejsze pojęcia ucznia: ${mistakes.slice(0, 3).map((m: UserMistakeItem) => m.mistakeDescription).join('; ')}`
        : '';

      const questions = await aiService.generateCustomQuiz({
        topic: topTopic,
        subject: topSubject,
        contextSummary: mistakesContext,
        count: 5,
        difficulty: 'mixed',
        questionType: 'single_choice'
      });

      const newQuiz = ecosystemService.createQuiz({
        title: `Quiz z AI: ${topTopic}`,
        subject: topSubject,
        topic: topTopic,
        settings: {
          questionCount: questions.length,
          difficulty: 'mixed',
          questionType: 'single_choice',
          timeLimitSeconds: 0,
          source: 'topic'
        },
        questions
      });

      onAddXP(15);
      soundEffects.playLevelUp();
      handleSubSectionChangeWithHistory('quizy');
      setActivePlayingQuizId(newQuiz.id);
    } catch (err: any) {
      console.error('Quick AI quiz generation error:', err);
      setNetworkError(err.message || 'Nie udało się wygenerować quizu.');
    } finally {
      setIsGeneratingQuickQuiz(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      setSelectedAttachment({
        name: file.name,
        url: reader.result as string,
        type: file.type.startsWith('image/') ? 'image' : 'file'
      });
    };
    reader.readAsDataURL(file);
  };

  // ========================================================
  // OBSŁUGA SUBSEKCJI 2: FISZKI (AKCJE I CRUD)
  // ========================================================
  const handleCreateCategorySubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newCatName.trim()) return;
    const cat = ecosystemService.createCategory(newCatName.trim());
    setNewCatName('');
    setIsCreatingCat(false);
    setCurrentNavCategoryId(cat.id);
    triggerSuccessConfetti();
  };

  const handleRenameCategorySubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!renamingCat || !renameCatName.trim()) return;
    ecosystemService.renameCategory(renamingCat.id, renameCatName.trim());
    setRenamingCat(null);
    setRenameCatName('');
  };

  const handleConfirmDeleteCategory = () => {
    if (!deletingCat) return;
    ecosystemService.deleteCategory(deletingCat.id);
    if (currentNavCategoryId === deletingCat.id) {
      setCurrentNavCategoryId(null);
      setCurrentNavTopicName(null);
    }
    setDeletingCat(null);
  };

  const handleCreateTopicSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!currentNavCategoryId || !newTopicName.trim()) return;
    ecosystemService.createTopic(currentNavCategoryId, newTopicName.trim());
    setNewTopicName('');
    setIsCreatingTopic(false);
    triggerSuccessConfetti();
  };

  const handleRenameTopicSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!renamingTopic || !renameTopicName.trim()) return;
    ecosystemService.renameTopic(renamingTopic.catId, renamingTopic.oldName, renameTopicName.trim());
    if (currentNavTopicName === renamingTopic.oldName) {
      setCurrentNavTopicName(renameTopicName.trim());
    }
    setRenamingTopic(null);
    setRenameTopicName('');
  };

  const handleConfirmDeleteTopic = () => {
    if (!deletingTopic) return;
    ecosystemService.deleteTopic(deletingTopic.catId, deletingTopic.topicName);
    if (currentNavTopicName === deletingTopic.topicName) {
      setCurrentNavTopicName(null);
    }
    setDeletingTopic(null);
  };

  const handleAddSingleCardSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newCardFront.trim() || !newCardBack.trim()) return;

    const cat = currentNavCategoryId
      ? categories.find((c) => c.id === currentNavCategoryId)
      : categories[0];
    const catName = cat ? cat.name : 'Ogólne';
    const topName = currentNavTopicName || undefined;

    ecosystemService.createDeck({
      title: `Fiszka: ${newCardFront.trim().slice(0, 30)}`,
      categoryName: catName,
      topicName: topName,
      cards: [
        {
          front: newCardFront.trim(),
          back: newCardBack.trim(),
          explanation: newCardExplanation.trim() || undefined
        }
      ]
    });

    setNewCardFront('');
    setNewCardBack('');
    setNewCardExplanation('');
    setIsAddingCardModal(false);
    triggerSuccessConfetti();
  };

  const handleStartCategoryStudy = (catId: string) => {
    const cat = categories.find((c) => c.id === catId);
    const cards = ecosystemService.getCardsByCategory(catId);
    if (cards.length === 0) return;
    setActiveStudyCards(cards);
    setActiveStudyDeckId(null);
    setActiveStudyTitle(cat ? `Kategoria: ${cat.name}` : 'Sesja fiszek');
  };

  const handleStartTopicStudy = (catId: string, topicName?: string) => {
    const cards = ecosystemService.getCardsByTopic(catId, topicName);
    if (cards.length === 0) return;
    setActiveStudyCards(cards);
    setActiveStudyDeckId(null);
    setActiveStudyTitle(topicName || 'Fiszki');
  };

  const handleDeleteCard = (cardId: string) => {
    ecosystemService.deleteCard(cardId);
  };

  // ========================================================
  // OBSŁUGA SUBSEKCJI 3: QUIZY (AKCJE I ZARZĄDZANIE)
  // ========================================================
  const activeQuizzes = useMemo(() => {
    return quizzes.filter((q) => q.status === 'active' || q.status === 'paused');
  }, [quizzes]);

  const completedQuizzes = useMemo(() => {
    return quizzes.filter((q) => q.status === 'completed');
  }, [quizzes]);

  const handleDeleteQuiz = (quizId: string) => {
    setDeletingQuizId(null);
    setShrinkingQuizId(quizId);
    setTimeout(() => {
      ecosystemService.deleteQuiz(quizId);
      setShrinkingQuizId(null);
      setActionFeedbackToast({
        type: 'success',
        message: 'Quiz został usunięty.'
      });
    }, 300);
  };

  const handleConfirmDeleteDeck = (deckId: string) => {
    setDeletingDeck(null);
    setShrinkingDeckId(deckId);
    setTimeout(() => {
      ecosystemService.deleteDeck(deckId);
      setDecks(ecosystemService.getDecks());
      setShrinkingDeckId(null);
      setActionFeedbackToast({
        type: 'success',
        message: 'Talia fiszek została usunięta.'
      });
    }, 300);
  };

  const handleCreateQuizCategorySubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanCat = newQuizCategoryName.trim();
    if (!cleanCat) return;
    ecosystemService.createCategory(cleanCat);
    setNewQuizCategoryName('');
    setIsCreatingQuizCat(false);
    setCurrentQuizCategory(cleanCat);
    setCurrentQuizTopic(null);
    triggerSuccessConfetti();
    setActionFeedbackToast({
      type: 'success',
      message: `Utworzono nową kategorię quizów: ${cleanCat}`
    });
    soundEffects.play('goalCreated');
  };

  const handleCreateGoalSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanTitle = newGoalModalTitle.trim();
    if (!cleanTitle) return;

    goalService.createGoal({
      title: cleanTitle,
      category: newGoalModalCategory || 'Sprawdzian / Kartkówka',
      targetDate: newGoalModalHasDeadline && newGoalModalDeadline ? newGoalModalDeadline : undefined,
      subject: newGoalModalSubject.trim() || undefined,
      description: newGoalModalDesc.trim() || undefined
    });

    setNewGoalModalTitle('');
    setNewGoalModalSubject('');
    setNewGoalModalDeadline('');
    setNewGoalModalDesc('');
    setIsCreatingGoalModalOpen(false);
    triggerSuccessConfetti();
    setActionFeedbackToast({
      type: 'success',
      message: 'Nowy cel został pomyślnie utworzony!'
    });
    soundEffects.play('goalCreated');
  };

  const handleConfirmDeleteQuizCategory = () => {
    if (!deletingQuizCat) return;
    ecosystemService.deleteQuizCategory(deletingQuizCat);
    if (currentQuizCategory && currentQuizCategory.toLowerCase() === deletingQuizCat.toLowerCase()) {
      setCurrentQuizCategory(null);
      setCurrentQuizTopic(null);
    }
    setDeletingQuizCat(null);
  };

  const handleConfirmDeleteQuizTopic = () => {
    if (!deletingQuizTopic) return;
    ecosystemService.deleteQuizTopic(deletingQuizTopic.subject, deletingQuizTopic.topic);
    if (
      currentQuizTopic &&
      currentQuizTopic.toLowerCase() === deletingQuizTopic.topic.toLowerCase() &&
      currentQuizCategory &&
      currentQuizCategory.toLowerCase() === deletingQuizTopic.subject.toLowerCase()
    ) {
      setCurrentQuizTopic(null);
    }
    setDeletingQuizTopic(null);
  };

  const handleCreateQuizTopicSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanTopic = newQuizTopicName.trim();
    if (!currentQuizCategory || !cleanTopic) return;

    ecosystemService.createQuizTopic(currentQuizCategory, cleanTopic);
    setNewQuizTopicName('');
    setIsCreatingQuizTopic(false);
    triggerSuccessConfetti();
    setActionFeedbackToast({
      type: 'success',
      message: `Dodano nowy temat quizów: ${cleanTopic}`
    });
    soundEffects.play('goalCreated');
  };

  // ========================================================
  // OBSŁUGA SUBSEKCJI 4: POSTĘPY & BŁĘDY
  // ========================================================
  const handleAddMistake = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMistakeTopic.trim() || !newMistakeDesc.trim()) return;

    memoryService.addMistake(
      newMistakeSubject.trim() || 'Matematyka',
      newMistakeTopic.trim(),
      newMistakeDesc.trim(),
      newMistakeFix.trim() || 'Zwrócić uwagę na regułę logiczną.',
      newMistakeSource || 'manual'
    );
    setMistakes(memoryService.getMistakes());
    setNewMistakeTopic('');
    setNewMistakeDesc('');
    setNewMistakeFix('');
    setIsAddingMistake(false);
    setActionFeedbackToast({
      type: 'success',
      message: 'Dodano trudny punkt do bazy wiedzy AI.'
    });
    soundEffects.play('goalCreated');
  };

  const handleResolveMistake = (id: string, suppressSound = false) => {
    memoryService.resolveMistake(id, 'Oznaczono ręcznie jako opanowany');
    setMistakes(memoryService.getMistakes());
    // Bez konfetti przy opanowywaniu błędu (Stage 3.8)
    if (!suppressSound) {
      soundEffects.play('flashcardMastered');
    }
    setActionFeedbackToast({
      type: 'success',
      message: '✨ Opanowano! Zagadnienie zostało pomyślnie przeniesione do opanowanych.'
    });
  };

  const handleCardMarkMastered = (cardId: string) => {
    ecosystemService.updateCardReview(cardId, true);
    setAllCards(ecosystemService.getAllCards());
    setDecks(ecosystemService.getDecks());
    soundEffects.play('flashcardMastered');
    setActionFeedbackToast({
      type: 'success',
      message: '✨ Fiszka została pomyślnie oznaczona jako opanowana!'
    });
  };

  const startResolvingAnimation = (id: string) => {
    if (resolvingMistakeId) return;

    // Dynamicznie wylicz wektor lotu ku zakładce "Opanowane" w podmenu
    const tabEl = document.getElementById('capsule-tab-opanowane') || document.querySelector('[data-tab-id="opanowane"]');
    const cardEl = document.querySelector(`[data-mistake-id="${id}"]`);

    let deltaX = 0;
    let deltaY = -240;
    if (tabEl && cardEl) {
      const tabRect = tabEl.getBoundingClientRect();
      const cardRect = cardEl.getBoundingClientRect();
      deltaX = (tabRect.left + tabRect.width / 2) - (cardRect.left + cardRect.width / 2);
      deltaY = (tabRect.top + tabRect.height / 2) - (cardRect.top + cardRect.height / 2);
      setMasteredTabCoords({
        x: tabRect.left + tabRect.width / 2,
        y: tabRect.top
      });
    } else {
      setMasteredTabCoords(null);
    }

    setResolveTargetOffset({ x: deltaX, y: deltaY });
    setResolvingMistakeId(id);
    soundEffects.play('flashcardMastered');

    // Czas trwania jednolitego, płynnego lotu kafelka (520 ms)
    const flightDurationMs = 520;

    setTimeout(() => {
      handleResolveMistake(id, true);
      setResolvingMistakeId(null);
      setResolveTargetOffset(null);
      setExpandedMistakeId((cur) => (cur === id ? null : cur));
      setShowMasteredPlusOne(true);
      soundEffects.play('pop');
      setTimeout(() => {
        setShowMasteredPlusOne(false);
        setMasteredTabCoords(null);
      }, 1600);
    }, flightDurationMs);
  };

  const handleShowInChat = (m: UserMistakeItem) => {
    if (!isNonPersonalizedMode()) {
      try {
        sessionStorage.setItem('kerykio_focused_mistake', JSON.stringify(m));
      } catch (e) {
        console.warn(e);
      }
    }
    window.dispatchEvent(new CustomEvent('kerykio_focus_chat_mistake', { detail: { mistake: m } }));
    if (onNavigateToTab) {
      onNavigateToTab('chat');
    }
  };

  const handleExplainInChat = (m: UserMistakeItem) => {
    if (onExplainMistakeInChat) {
      const cleanSubject = resolveMistakeSubject(m.subject);
      const cleanTopic = resolveMistakeSubject(m.topic);
      const mistakeCtx: MistakeHandoffContext = {
        mistakeId: m.id,
        subject: cleanSubject,
        topic: cleanTopic,
        mistakeDescription: m.mistakeDescription,
        source: m.source,
        timestamp: m.lastOccurred,
        correctAnswerOrRule: m.correction,
        priorAnalysis: aiMistakeAnalyses[m.id] ? {
          whatHappened: aiMistakeAnalyses[m.id].whatHappened,
          whereHappened: aiMistakeAnalyses[m.id].whereHappened,
          howToAvoid: aiMistakeAnalyses[m.id].howToAvoid,
          practicalTip: aiMistakeAnalyses[m.id].practicalTip
        } : undefined,
        userId: account?.id || profile?.id || undefined
      };
      onExplainMistakeInChat(mistakeCtx);
      return;
    }

    const prompt = `Mam trudność z zagadnieniem: ${m.subject} - ${m.topic}.\n` +
      `Zidentyfikowany błąd: "${m.mistakeDescription}".\n` +
      `Zalecana reguła logiczna: "${m.correction}".\n\n` +
      `Wytłumacz mi to szczegółowo krok po kroku, podaj prosty przykład i wyjaśnij, jak trwale uniknąć tego błędu w przyszłości.`;

    if (onNavigateToChatWithPrompt) {
      onNavigateToChatWithPrompt(prompt);
    } else if (onNavigateToTab) {
      if (!isNonPersonalizedMode()) {
        try {
          sessionStorage.setItem('kerykio_pending_chat_prompt', prompt);
        } catch (e) {}
      }
      onNavigateToTab('chat');
    }
  };

  const handleRetakeInQuiz = (m: UserMistakeItem) => {
    setQuizConfigPrefillTopic(m.topic);
    setQuizConfigPrefillSubject(m.subject || 'Wiedza ogólna');
    setQuizConfigPrefillContextSummary(`Skup się na poprawnym zrozumieniu zagadnienia i unikaniu błędu: ${m.mistakeDescription}`);
    setIsQuizConfigOpen(true);
  };

  const handlePracticeInFlashcards = (m: UserMistakeItem) => {
    setFlashcardConfigPrefillCategory(m.subject || m.topic);
    setFlashcardConfigPrefillContextSummary(`Wygeneruj lub przećwicz fiszki skupione na zagadnieniu: ${m.topic} (${m.mistakeDescription})`);
    setIsFlashcardConfigOpen(true);
  };

  const handleReopenMistake = (id: string) => {
    memoryService.reopenMistake(id);
    setMistakes(memoryService.getMistakes());
    setActionFeedbackToast({
      type: 'info',
      message: 'Przywrócono zagadnienie do ponownego opanowania.'
    });
    soundEffects.play('click');
  };

  const handleDeleteMistake = (id: string) => {
    memoryService.deleteMistake(id);
    setMistakes(memoryService.getMistakes());
    setActionFeedbackToast({
      type: 'info',
      message: 'Usunięto wpis z bazy trudności.'
    });
    soundEffects.play('click');
  };

  const handleToggleReviewQueue = (mistakeId: string, currentVal?: boolean) => {
    memoryService.setMistakeInReviewQueue(mistakeId, !currentVal);
    setMistakes(memoryService.getMistakes());
    setActionFeedbackToast({
      type: 'info',
      message: !currentVal ? 'Dodano zagadnienie do kolejki powtórek.' : 'Usunięto z kolejki powtórek.'
    });
    soundEffects.play('click');
  };

  const handleAddReviewItemSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReviewTopic.trim()) return;

    memoryService.addMistake(
      newReviewSubject.trim() || 'Matematyka',
      newReviewTopic.trim(),
      newReviewNotes.trim() || `Zagadnienie dodane ręcznie do powtórki: ${newReviewTopic.trim()}`,
      'Powtórzyć definicje i przećwiczyć zadania.',
      'manual'
    );
    const updated = memoryService.getMistakes();
    const newest = updated[0];
    if (newest) {
      memoryService.setMistakeInReviewQueue(newest.id, true);
    }
    setMistakes(memoryService.getMistakes());
    setNewReviewTopic('');
    setNewReviewNotes('');
    setIsAddingReviewModalOpen(false);
    setActionFeedbackToast({
      type: 'success',
      message: 'Dodano zagadnienie do powtórki!'
    });
    soundEffects.play('goalCreated');
  };

  const unresolvedMistakes = useMemo(() => {
    return mistakes.filter((m) => !m.resolved);
  }, [mistakes]);

  const resolvedMistakes = useMemo(() => {
    return mistakes.filter((m) => m.resolved);
  }, [mistakes]);

  const reviewQueueMistakes = useMemo(() => {
    return mistakes.filter((m) => !m.resolved && (m.reviewedInReviewQueue || m.frequency > 1));
  }, [mistakes]);

  const filteredMistakes = useMemo(() => {
    return unresolvedMistakes.filter((m) => {
      if (mistakeSourceFilter !== 'all') {
        const src = m.source || 'manual';
        if (src !== mistakeSourceFilter) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          m.subject.toLowerCase().includes(q) ||
          m.topic.toLowerCase().includes(q) ||
          m.mistakeDescription.toLowerCase().includes(q) ||
          m.correction.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [unresolvedMistakes, mistakeSourceFilter, searchQuery]);

  // Tematy do powtórki (karty do poprawki - wykluczające opanowane)
  const cardsToReview = useMemo(() => {
    return allCards.filter((c) => c.status !== 'mastered' && (c.status === 'learning' || (c.wrongCount || 0) > 0));
  }, [allCards]);

  // Opanowane zagadnienia
  const masteredCards = useMemo(() => {
    return allCards.filter((c) => c.status === 'mastered');
  }, [allCards]);

  // Dynamiczne postępy dla karty Postępów (liczone wyłącznie po wejściu w podsekcję Postępy)
  const progressAnalytics = useMemo(() => {
    if (subSection !== 'postepy') {
      return {
        tutorSessionsCount: 0,
        tutorMinutes: 0,
        tutorSeconds: 0,
        tutorTopics: [] as string[],
        chatSessionsCount: 0,
        chatMinutes: 0,
        chatSeconds: 0,
        chatTopics: [] as string[],
        totalMinutes: 0,
        totalSeconds: 0,
        completedQuizzesCount: 0,
        avgScore: 0,
        horizonStats: [] as Array<{ id: '7d' | '30d' | '90d' | '6m' | '12m'; label: string; shortLabel: string; days: number; totalQuizzes: number; passRate: number; growth: number }>,
        activeHorizonStat: { id: '7d' as const, label: 'Ostatnie 7 dni', shortLabel: '7 dni', days: 7, totalQuizzes: 0, passRate: 0, growth: 0 },
        passRate: 0,
        scoreGrowth: 0,
        masteredCardsCount: 0,
        totalCardsCount: 0,
        retentionRate: 0,
        activePlansCount: 0,
        completedPlansCount: 0,
        totalPlanSteps: 0,
        completedPlanSteps: 0,
        plansProgressPercent: 0,
        allExploredTopics: [] as string[]
      };
    }

    const activeStats = statistics || statisticsService.getStatistics();
    const events = activityService.getEvents();

    // 1. Tutor Maya: sesje, minuty, sekundy i unikalne tematy
    const tutorEvents = events.filter((e) => e.type === 'TUTOR_SESSION_COMPLETED' || e.source === 'tutor');
    const tutorTopics = Array.from(new Set(tutorEvents.map((e) => e.topic).filter(Boolean))) as string[];
    const tutorSessionsCount = activeStats.tutorSessionsCount || tutorEvents.length;
    const tutorMinutes = activeStats.tutorTotalMinutes || Math.round(tutorEvents.reduce((acc, e) => acc + (e.durationMinutes || 0), 0));
    let tutorSeconds = activeStats.tutorTotalMinutes ? Math.round(activeStats.tutorTotalMinutes * 60) : 0;
    const recordedTutorSecs = tutorEvents.reduce((acc, e) => acc + (e.durationSeconds !== undefined ? e.durationSeconds : (e.durationMinutes || 0) * 60), 0);
    if (recordedTutorSecs > 0) tutorSeconds = recordedTutorSecs;

    // 2. Czat edukacyjny: sesje, minuty, sekundy i unikalne tematy
    const chatEvents = events.filter((e) => e.type === 'CHAT_MESSAGE_SENT' || e.source === 'chat');
    const chatTopics = Array.from(new Set(chatEvents.map((e) => e.topic).filter(Boolean))) as string[];
    const chatSessionsCount = activeStats.educationalChatSessionsCount || chatEvents.length;
    const chatMinutes = activeStats.educationalChatMinutes || Math.round(chatEvents.reduce((acc, e) => acc + (e.durationMinutes || 0), 0));
    let chatSeconds = activeStats.educationalChatMinutes ? Math.round(activeStats.educationalChatMinutes * 60) : 0;
    const recordedChatSecs = chatEvents.reduce((acc, e) => acc + (e.durationSeconds !== undefined ? e.durationSeconds : (e.durationMinutes || 0) * 60), 0);
    if (recordedChatSecs > 0) chatSeconds = recordedChatSecs;

    const totalMinutes = tutorMinutes + chatMinutes;
    const totalSeconds = tutorSeconds + chatSeconds;

    // 3. Quizy: średnia, zdawalność i dynamika w 5 horyzontach czasowych (7 dni, 30 dni, 90 dni, 6 mies, 12 mies)
    const quizEvents = events.filter((e) => e.type === 'QUIZ_COMPLETED' || (e.score !== undefined && e.source === 'quiz'));
    const completedQuizzesCount = activeStats.completedQuizzesCount || quizEvents.length;
    const avgScore = Math.round(activeStats.quizzesAverageScore || (quizEvents.length > 0 ? quizEvents.reduce((acc, q) => acc + (q.score || 0), 0) / quizEvents.length : 0));

    const now = Date.now();
    const horizonsConfig = [
      { id: '7d' as const, label: 'Ostatnie 7 dni', shortLabel: '7 dni', days: 7 },
      { id: '30d' as const, label: 'Ostatnie 30 dni', shortLabel: '30 dni', days: 30 },
      { id: '90d' as const, label: 'Ostatnie 90 dni', shortLabel: '90 dni', days: 90 },
      { id: '6m' as const, label: 'Ostatnie 6 mies.', shortLabel: '6 mies.', days: 180 },
      { id: '12m' as const, label: 'Ostatnie 12 mies.', shortLabel: '12 mies.', days: 365 },
    ];

    const horizonStats = horizonsConfig.map((h) => {
      const cutoff = now - h.days * 86400000;
      const hEvents = quizEvents.filter((e) => new Date(e.timestamp).getTime() >= cutoff);
      const total = hEvents.length;
      const passed = hEvents.filter((e) => (e.score || 0) >= 60).length;
      const passRate = total > 0 ? Math.round((passed / total) * 100) : (completedQuizzesCount > 0 ? avgScore : 0);

      let growth = 0;
      if (total >= 2) {
        const mid = Math.floor(total / 2);
        const recentPart = hEvents.slice(0, mid);
        const earlierPart = hEvents.slice(mid);
        const rAvg = recentPart.reduce((acc, q) => acc + (q.score || 0), 0) / recentPart.length;
        const eAvg = earlierPart.reduce((acc, q) => acc + (q.score || 0), 0) / earlierPart.length;
        growth = Math.max(0, Math.round(rAvg - eAvg));
      }

      return {
        ...h,
        totalQuizzes: total,
        passRate,
        growth
      };
    });

    const activeHorizonStat = horizonStats.find((hs) => hs.id === selectedTimeHorizon) || horizonStats[0];

    // 4. Fiszki: opanowane i trwałość wiedzy
    const totalCardsCount = Math.max(1, allCards.length);
    const masteredCount = masteredCards.length;
    const retentionRate = allCards.length > 0 ? Math.round((masteredCount / totalCardsCount) * 100) : 0;

    // 5. Plany nauki: postęp kroków
    let totalPlanSteps = 0;
    let completedPlanSteps = 0;
    storedPlans.forEach((p) => {
      totalPlanSteps += (p.milestones?.length || 0);
      completedPlanSteps += (p.completedSteps?.length || 0);
    });
    const plansProgressPercent = totalPlanSteps > 0 ? Math.round((completedPlanSteps / totalPlanSteps) * 100) : 0;

    // Łączna liczba unikalnych poznanych tematów (oczyszczonych i zabezpieczonych przed przepełnieniem)
    const cleanTutor = tutorTopics.map((t) => t.replace(/\s*\([^)]*(?:zakres|definicje)[^)]*\)/gi, '').trim()).filter(Boolean);
    const cleanChat = chatTopics.map((t) => t.replace(/\s*\([^)]*(?:zakres|definicje)[^)]*\)/gi, '').trim()).filter(Boolean);
    const allExploredTopics = Array.from(new Set([...cleanTutor, ...cleanChat])).slice(0, 8);

    return {
      tutorSessionsCount,
      tutorMinutes,
      tutorSeconds,
      tutorTopics,
      chatSessionsCount,
      chatMinutes,
      chatSeconds,
      chatTopics,
      totalMinutes,
      totalSeconds,
      completedQuizzesCount,
      avgScore,
      horizonStats,
      activeHorizonStat,
      passRate: activeHorizonStat.passRate,
      scoreGrowth: activeHorizonStat.growth,
      masteredCardsCount: masteredCount,
      totalCardsCount: allCards.length,
      retentionRate,
      activePlansCount: activePlans.length,
      completedPlansCount: completedPlans.length,
      totalPlanSteps,
      completedPlanSteps,
      plansProgressPercent,
      allExploredTopics
    };
  }, [subSection, statistics, allCards, masteredCards, storedPlans, activePlans, completedPlans, selectedTimeHorizon]);

  // ========================================================
  // OBSŁUGA SUBSEKCJI 5: CELE (GOAL SERVICE & AUTOMATYCZNY POSTĘP)
  // ========================================================
  const handleAddGoal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGoalTitle.trim()) return;

    goalService.createGoal({
      title: newGoalTitle.trim(),
      category: newGoalCategory || 'Sprawdzian / Kartkówka',
      targetDate: newGoalDeadline || undefined,
      subject: newGoalSubject || undefined,
      description: newGoalDescription || undefined,
      notes: newGoalNotes.trim() || undefined,
      attachments: newGoalAttachments.length > 0 ? newGoalAttachments : undefined
    });
    setGoals(goalService.getGoals());
    setNewGoalTitle('');
    setNewGoalDeadline('');
    setNewGoalDescription('');
    setNewGoalNotes('');
    setNewGoalAttachments([]);
    setIsGoalCreatorExpanded(false);
    soundEffects.play('goalCreated');
    triggerSuccessConfetti();
  };

  const handleGoalAttachmentUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const attachment: Attachment = {
          name: file.name,
          url: reader.result as string,
          type: file.type.startsWith('image/') ? 'image' : 'file'
        };
        setNewGoalAttachments((prev) => [...prev, attachment]);
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  const handleCardGoalAttachmentUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !attachingToGoalId) return;
    const targetId = attachingToGoalId;
    const reader = new FileReader();
    reader.onload = () => {
      const goal = goals.find((g) => g.id === targetId);
      if (goal) {
        const nextAttachments = [
          ...(goal.attachments || []),
          {
            name: file.name,
            url: reader.result as string,
            type: (file.type.startsWith('image/') ? 'image' : 'file') as Attachment['type']
          }
        ];
        goalService.updateGoal(targetId, { attachments: nextAttachments });
        setGoals(goalService.getGoals());
        setActionFeedbackToast({
          type: 'success',
          message: `Dołączono plik „${file.name}” do celu!`
        });
        setTimeout(() => setActionFeedbackToast(null), 3500);
      }
      setAttachingToGoalId(null);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveGoalNotes = (goalId: string) => {
    goalService.updateGoal(goalId, { notes: editingGoalNotesText.trim() || undefined });
    setGoals(goalService.getGoals());
    setEditingGoalNotesId(null);
    setActionFeedbackToast({
      type: 'success',
      message: 'Zapisano notatkę do celu!'
    });
    setTimeout(() => setActionFeedbackToast(null), 3000);
  };

  const handleSaveGoalToNotebook = async (g: LearningGoal) => {
    const formattedGoal = [
      `🎯 CEL EDUKACYJNY: ${g.title}`,
      `📌 Kategoria: ${g.category} | Przedmiot: ${g.subject || 'Ogólny'}`,
      g.targetDate ? `📅 Termin: ${g.targetDate}` : '',
      `📊 Postęp realizacji: ${g.progressPercent}%`,
      g.description ? `\n📝 Opis:\n${g.description}` : '',
      g.notes ? `\n📓 Notatki własne:\n${g.notes}` : '',
      g.topics && g.topics.length > 0 ? `\n🏷️ Zagadnienia:\n${g.topics.map((t) => `• ${t}`).join('\n')}` : '',
      `\n---\nZapisano z Kerykio Learn • ${new Date().toLocaleDateString('pl-PL')}`
    ].filter(Boolean).join('\n');

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(formattedGoal);
      }
      const blob = new Blob([formattedGoal], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cel-${g.title.replace(/[^a-zA-Z0-9ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, '_').toLowerCase()}.txt`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      goalService.updateGoal(g.id, { savedInNotebook: true });
      setGoals(goalService.getGoals());
      setActionFeedbackToast({
        type: 'success',
        message: 'Cel zapisano w notatniku (skopiowano do schowka i pobrano plik .txt)!'
      });
      setTimeout(() => setActionFeedbackToast(null), 4000);
    } catch {
      goalService.updateGoal(g.id, { savedInNotebook: true });
      setGoals(goalService.getGoals());
      setActionFeedbackToast({
        type: 'info',
        message: 'Cel przygotowany do notatnika.'
      });
      setTimeout(() => setActionFeedbackToast(null), 3000);
    }
  };

  const handleAddGoalToCalendar = (g: LearningGoal) => {
    const now = new Date();
    const target = g.targetDate ? new Date(`${g.targetDate}T09:00:00`) : new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const startDate = Number.isNaN(target.getTime()) ? new Date(now.getTime() + 24 * 60 * 60 * 1000) : target;
    const endDate = new Date(startDate.getTime() + 60 * 60 * 1000);

    const pad = (n: number) => n.toString().padStart(2, '0');
    const formatIcsDate = (d: Date) =>
      `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;

    const descParts = [
      g.description || `Cel edukacyjny w Kerykio Learn (${g.subject || 'Ogólny'})`,
      g.topics && g.topics.length > 0 ? `Zagadnienia: ${g.topics.join(', ')}` : '',
      g.notes ? `Notatki: ${g.notes}` : ''
    ].filter(Boolean).join('\\n');

    const icsContent = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Kerykio Learn//Cel Edukacyjny//PL',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:kerykio-goal-${g.id}@kerykio.learn`,
      `DTSTAMP:${formatIcsDate(now)}Z`,
      `DTSTART:${formatIcsDate(startDate)}`,
      `DTEND:${formatIcsDate(endDate)}`,
      `SUMMARY:Cel nauki: ${g.title} (${g.subject || g.category})`,
      `DESCRIPTION:${descParts.replace(/\n/g, '\\n')}`,
      'STATUS:CONFIRMED',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');

    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kalendarz-cel-${g.title.replace(/[^a-zA-Z0-9]/g, '_')}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    setActionFeedbackToast({
      type: 'success',
      message: 'Pobrano plik kalendarza (.ics) dla tego celu! Otwórz go, aby dodać przypomnienie.'
    });
    setTimeout(() => setActionFeedbackToast(null), 4500);
  };

  const handleShareGoal = async (g: LearningGoal) => {
    const shareText = [
      `🎯 Mój cel edukacyjny w Kerykio Learn: ${g.title}`,
      `📚 Przedmiot: ${g.subject || 'Ogólny'} (${g.category})`,
      g.targetDate ? `📅 Termin: ${g.targetDate}` : '',
      `📈 Postęp: ${g.progressPercent}%`,
      g.topics && g.topics.length > 0 ? `🏷️ Tematy: ${g.topics.join(', ')}` : '',
      g.description ? `📝 ${g.description}` : ''
    ].filter(Boolean).join('\n');

    if (typeof navigator !== 'undefined' && (navigator as any).share) {
      try {
        await (navigator as any).share({
          title: `Cel nauki: ${g.title}`,
          text: shareText,
          url: window.location.href
        });
        return;
      } catch {}
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(shareText);
      setActionFeedbackToast({
        type: 'success',
        message: 'Skopiowano podsumowanie celu do schowka!'
      });
      setTimeout(() => setActionFeedbackToast(null), 3500);
    }
  };

  const handleToggleGoal = (id: string) => {
    const goal = goals.find((g) => g.id === id);
    if (goal) {
      const nextCompleted = !goal.completed;
      goalService.updateGoal(id, { 
        completed: nextCompleted,
        progressPercent: nextCompleted ? 100 : goalService.calculateGoalProgress({ ...goal, completed: false })
      });
      setGoals(goalService.getGoals());
      if (nextCompleted) {
        soundEffects.play('goalCreated');
        setActionFeedbackToast({
          type: 'success',
          message: 'Gratulacje! Cel został pomyślnie zrealizowany.'
        });
      } else {
        soundEffects.play('pop');
        setActionFeedbackToast({
          type: 'info',
          message: 'Przywrócono cel do listy aktywnych.'
        });
      }
    }
  };

  const handleDeleteGoal = (id: string) => {
    goalService.deleteGoal(id);
    setGoals(goalService.getGoals());
  };

  const handleAddTopicToGoal = (goalId: string) => {
    const input = goalTopicInputs[goalId];
    if (!input || !input.trim()) return;
    goalService.addTopicToGoal(goalId, input.trim());
    setGoals(goalService.getGoals());
    setGoalTopicInputs((prev) => ({ ...prev, [goalId]: '' }));
  };

  const handleRemoveTopicFromGoal = (goalId: string, topic: string) => {
    goalService.removeTopicFromGoal(goalId, topic);
    setGoals(goalService.getGoals());
  };

  const handleGenerateAiGoal = async () => {
    if (!aiGoalTopic.trim()) return;
    setIsGeneratingGoal(true);
    setGoalGenProgress(10);
    setGoalGenError(null);
    setGeneratedGoalProposal(null);

    const progressTimer = setInterval(() => {
      setGoalGenProgress((prev) => {
        if (prev < 45) return Math.min(92, prev + Math.floor(Math.random() * 6) + 4);
        if (prev < 78) return Math.min(92, prev + Math.floor(Math.random() * 4) + 2);
        if (prev < 92) return Math.min(92, prev + 1);
        return prev;
      });
    }, 220);

    try {
      const cleanSubject = aiGoalSubject.trim() || 'Ogólny';
      const cleanTopic = aiGoalTopic.trim();

      const activePlans = learningPlanService.getPlans()
        .filter((p) => !isPlanCompleted(p))
        .map((p) => ({
          title: p.title || p.topic || 'Plan nauki',
          topic: p.topic,
          subject: p.subject,
          completedStepsCount: p.completedSteps?.length || 0,
          totalStepsCount: p.milestones?.length || 0
        }))
        .slice(0, 3);

      const recentMistakes = memoryService.getMistakes()
        .filter((m) => !m.resolved && (
          (m.subject && m.subject.toLowerCase() === cleanSubject.toLowerCase()) ||
          (m.topic && m.topic.toLowerCase().includes(cleanTopic.toLowerCase())) ||
          (m.mistakeDescription && m.mistakeDescription.toLowerCase().includes(cleanTopic.toLowerCase()))
        ))
        .slice(0, 5)
        .map((m) => ({
          concept: m.mistakeDescription || m.topic,
          topic: m.topic,
          subject: m.subject,
          mistakeCount: m.frequency || 1
        }));

      const strugglingTopics = difficultyService.getStrugglingTopics()
        .filter((s) => s.subject.toLowerCase() === cleanSubject.toLowerCase() || s.topic.toLowerCase().includes(cleanTopic.toLowerCase()))
        .slice(0, 5)
        .map((s) => ({
          topic: s.topic,
          subject: s.subject,
          mistakeCount: s.mistakeCount,
          flashcardStrugglesCount: s.flashcardStrugglesCount
        }));

      const proposal = await aiService.generateGoalProposal({
        topic: cleanTopic,
        subject: cleanSubject,
        intent: aiGoalIntent.trim(),
        timeframe: aiGoalTimeframe === 'custom' && aiGoalCustomDate ? `do ${aiGoalCustomDate}` : aiGoalTimeframe,
        profile,
        activePlans,
        recentMistakes,
        strugglingTopics
      });
      clearInterval(progressTimer);
      setGoalGenProgress(100);
      await new Promise((r) => setTimeout(r, 320));
      soundEffects.playStageComplete();
      if (aiGoalTimeframe === 'custom' && aiGoalCustomDate) {
        proposal.deadline = aiGoalCustomDate;
      }
      setGeneratedGoalProposal(proposal);
    } catch (err: any) {
      clearInterval(progressTimer);
      console.error('Błąd generowania celu AI:', err);
      setGoalGenProgress(0);
      setGoalGenError(err?.message || 'Nie udało się wygenerować celu przez AI. Sprawdź połączenie i spróbuj ponownie.');
    } finally {
      setIsGeneratingGoal(false);
    }
  };

  const handleConfirmAiGoal = () => {
    if (!generatedGoalProposal) return;
    goalService.createGoal({
      title: generatedGoalProposal.title,
      subject: generatedGoalProposal.subject,
      description: generatedGoalProposal.description,
      targetDate: generatedGoalProposal.deadline,
      category: generatedGoalProposal.category || 'Ogólny',
      topics: generatedGoalProposal.topics || [generatedGoalProposal.subject]
    });
    setGoals(goalService.getGoals());
    soundEffects.play('goalCreated');
    setActionFeedbackToast({
      type: 'success',
      message: 'Nowy cel edukacyjny został pomyślnie utworzony!'
    });
    setIsAiGoalModalOpen(false);
    setGeneratedGoalProposal(null);
  };

  // Nawigacja po podsekcjach w pływających kapsułkach z płynnymi mikro-animacjami ikon na hover dla nieaktywnych zakładek
  const capsuleSubNavItems: CapsuleNavItem<LearningSubSection>[] = [
    {
      id: 'nauka',
      label: 'Plan Nauki',
      icon: (isActive, isHovered) => (
        <motion.div animate={isHovered && !isActive ? { scale: 1.15, rotate: -6 } : { scale: 1, rotate: 0 }}>
          <BookOpen className="w-3.5 h-3.5" />
        </motion.div>
      )
    },
    {
      id: 'fiszki',
      label: 'Fiszki',
      icon: (isActive, isHovered) => <FallingCardsIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />
    },
    {
      id: 'quizy',
      label: 'Quizy',
      icon: (isActive, isHovered) => <AnimatedQuizIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />
    },
    {
      id: 'postepy',
      label: 'Postępy i Błędy',
      icon: (isActive, isHovered) => <AnimatedProgressIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />
    },
    {
      id: 'cele',
      label: 'Cele',
      icon: (isActive, isHovered) => <AnimatedTargetCheckIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />
    },
    {
      id: 'statystyki',
      label: 'Statystyki',
      icon: (isActive, isHovered) => <AnimatedStatsBarsIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />
    }
  ];

  const subjectsList = useMemo(() => {
    const list = subjectService.getSubjectsForProfile(profile).map((s) => s.name);
    return [...Array.from(new Set(list)), 'Inny przedmiot'];
  }, [profile]);

  return (
    <div className="flex-1 flex flex-col h-full max-h-full min-h-0 relative overflow-hidden bg-transparent">
      {/* Subtelne, statyczne ilustracje wektorowe w tle: nauka, kompas wiedzy i inspiracja */}
      <div className="absolute top-20 right-10 pointer-events-none opacity-[0.045] select-none hidden lg:flex items-center gap-6">
        <GraduationCap className="w-64 h-64 text-indigo-400 -rotate-12" strokeWidth={0.75} shapeRendering="geometricPrecision" />
        <Sparkles className="w-48 h-48 text-purple-300 rotate-12" strokeWidth={0.75} shapeRendering="geometricPrecision" />
      </div>
      <div className="absolute bottom-10 left-10 pointer-events-none opacity-[0.04] select-none hidden lg:flex items-center gap-5">
        <Compass className="w-56 h-56 text-sky-400 rotate-12" strokeWidth={0.75} shapeRendering="geometricPrecision" />
        <BookOpen className="w-48 h-48 text-indigo-300 -rotate-6" strokeWidth={0.75} shapeRendering="geometricPrecision" />
      </div>
      {/* GŁÓWNA PRZESTRZEŃ MODUŁU NAUKA BEZPOŚREDNIO NA STRONIE */}
      <main ref={mainScrollRef} className={`flex-1 min-w-0 px-3 sm:px-6 py-3 sm:py-4 bg-transparent ${loadingSection ? 'overflow-hidden' : 'overflow-y-auto'} relative flex flex-col`}>
        {/* PŁYWAJĄCY PASEK NAWIGACJI: [Kapsułka Zakładek]  [Kapsułka Narzędzi: Szukaj + ?] */}
        <div className="sticky top-0 z-30 pb-3 flex items-start sm:items-center justify-between gap-3 sm:gap-4 shrink-0 w-full min-w-0 bg-transparent">
          {/* Lewa strona: menu mobilne (stabilne, poza scrollem) + FloatingCapsuleNav (przewijalne poziomo na mobile, kompaktowe na desktopie) */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 lg:flex-initial lg:shrink-0 overflow-x-auto no-scrollbar">
            {onOpenSidebar && (
              <div className="shrink-0 z-30">
                <SidebarMenuButton onClick={onOpenSidebar} />
              </div>
            )}

            <div className="min-w-0 shrink-0 flex items-center py-0.5">
              <FloatingCapsuleNav<LearningSubSection>
                layoutId="learning-main-capsule-nav-pill"
                items={capsuleSubNavItems}
                activeId={subSection}
                onChange={(newSec) => handleSubSectionChangeWithHistory(newSec)}
              />
            </div>
          </div>

          {/* Prawa strona: Nowy plan (opcjonalny) oraz płynnie rozwijana lupa i znak zapytania '?' - na mobile lupa pod znakiem zapytania, z odstępem od menu */}
          <div ref={searchContainerRef} className="flex flex-col sm:flex-row items-center gap-2 sm:gap-2.5 shrink-0 z-30 ml-2.5 sm:ml-0 pt-1 sm:pt-0">
            {subSection === 'nauka' && learningPlan && (
              <button
                type="button"
                onClick={() => setLearningPlan(null)}
                className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 hover:border-white/20 text-xs font-medium text-slate-200 hover:text-white backdrop-blur-md shadow-[0_2px_8px_rgba(0,0,0,0.15)] transition-all shrink-0 cursor-pointer active:scale-95 order-3 sm:order-first"
                title="Stwórz nowy plan nauki"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Nowy plan</span>
              </button>
            )}

            {/* Znak zapytania '?' - na mobile u góry (order-1), identyczny wymiar w-9 h-9 jak sąsiednia lupa */}
            <div className="order-1 sm:order-2 flex items-center justify-center">
              <CleanQuestionMarkBtn
                size="fixed-9"
                isOpen={isHelpOpen}
                onClick={() => {
                  soundEffects.play('pop');
                  setIsHelpOpen((prev) => !prev);
                }}
                title="Pomoc i wskazówki o module Nauka"
              />
            </div>

            {/* Wyszukiwarka: przycisk w układzie - na mobile pod znakiem zapytania (order-2), na desktopie po lewej (sm:order-1) */}
            <div className="relative flex items-center order-2 sm:order-1">
              <AnimatePresence>
                {isSearchOpen && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.94, x: 14 }}
                    animate={{ opacity: 1, scale: 1, x: 0 }}
                    exit={{ opacity: 0, scale: 0.94, x: 14 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute right-full mr-2 top-1/2 -translate-y-1/2 z-40 pointer-events-auto"
                  >
                    <div className="relative flex items-center w-48 sm:w-60 md:w-72 max-w-[calc(100vw-70px)] sm:max-w-[calc(100vw-130px)] px-3.5 py-1.5 rounded-full bg-slate-900/40 border border-white/15 backdrop-blur-[24px] shadow-[0_12px_32px_rgba(0,0,0,0.4),inset_0_1px_1px_rgba(255,255,255,0.12)]">
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Szukaj w nauce..."
                        className="w-full bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none pr-5 font-normal"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="absolute right-2.5 text-slate-400 hover:text-white transition-colors cursor-pointer"
                          title="Wyczyść"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Okrągły przycisk lupy / X z efektem Liquid Glass i płynną animacją */}
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('pop');
                  if (isSearchOpen && searchQuery) {
                    setSearchQuery('');
                  }
                  setIsSearchOpen((prev) => !prev);
                }}
                className={`w-9 h-9 rounded-full border backdrop-blur-xl flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-95 shrink-0 ${
                  isSearchOpen
                    ? 'bg-white/[0.14] border-white/25 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_12px_rgba(0,0,0,0.25)]'
                    : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/10 hover:border-white/20 text-slate-300 hover:text-white shadow-[0_4px_12px_rgba(0,0,0,0.15)]'
                }`}
                title={isSearchOpen ? 'Zamknij wyszukiwanie' : 'Szukaj'}
                aria-label={isSearchOpen ? 'Zamknij wyszukiwanie' : 'Szukaj'}
              >
                <AnimatePresence mode="wait" initial={false}>
                  {isSearchOpen ? (
                    <motion.div
                      key="close-icon"
                      initial={{ rotate: -90, opacity: 0 }}
                      animate={{ rotate: 0, opacity: 1 }}
                      exit={{ rotate: 90, opacity: 0 }}
                      transition={{ duration: 0.18 }}
                    >
                      <X className="w-4 h-4" />
                    </motion.div>
                  ) : (
                    <motion.div
                      key="search-icon"
                      initial={{ rotate: 90, opacity: 0 }}
                      animate={{ rotate: 0, opacity: 1 }}
                      exit={{ rotate: -90, opacity: 0 }}
                      transition={{ duration: 0.18 }}
                    >
                      <Search className="w-4 h-4" />
                    </motion.div>
                  )}
                </AnimatePresence>
              </button>
            </div>
          </div>
        </div>

        {/* Komunikat o braku połączenia */}
        {!isOnline && (
          <div className="mb-3 bg-rose-500/20 border border-rose-500/30 rounded-2xl px-4 py-2 text-xs text-rose-200 flex items-center justify-center space-x-2 z-20">
            <WifiOff className="w-4 h-4" />
            <span>Brak połączenia z internetem. Moduł nauki wymaga aktywnego połączenia sieciowego.</span>
          </div>
        )}

        {/* Kontener zawartości zakładek (ukryty i rozmyty podczas ładowania aby nic nie nachodziło) */}
        <div className={`flex-1 w-full transition-all duration-300 relative ${loadingSection ? 'opacity-0 pointer-events-none filter blur-sm select-none' : 'opacity-100'}`}>
          <div className={`${subSection === 'statystyki' ? 'max-w-none' : 'max-w-3xl mx-auto'} space-y-6 w-full min-h-[460px]`}>
          {/* ========================================================
              1. SUBSEKCJA: PLAN NAUKI (DIAGNOSTYCZNY FORMULARZ & PLAN)
             ======================================================== */}
          {subSection === 'nauka' && (
            <>
              {/* Przełącznik zakładek Planu Nauki: Kreator / Aktywne plany / Zakończone */}
              <div className="flex items-center justify-center mb-6 w-full px-1">
                <FloatingCapsuleNav<'generator' | 'active' | 'completed'>
                  layoutId="plan-subtab-pill"
                  activeId={planSubTab}
                  onChange={(tab) => {
                    soundEffects.play('click');
                    setPlanSubTab(tab);
                  }}
                  items={[
                    {
                      id: 'generator',
                      label: 'Kreator planu',
                      icon: (isActive, isHovered) => (
                        <AnimatedPlanCreatorIcon isActive={isActive} isHovered={isHovered} className="w-4 h-4" />
                      )
                    },
                    {
                      id: 'active',
                      label: 'Aktywne plany',
                      icon: (isActive, isHovered) => (
                        <AnimatedClockIcon isActive={isActive} isHovered={isHovered} className="w-4 h-4" />
                      ),
                      badge: !isLockedByMode && activePlans.length > 0 ? activePlans.length : undefined
                    },
                    {
                      id: 'completed',
                      label: 'Zakończone',
                      icon: (isActive, isHovered) => (
                        <AnimatedMasteredCheckIcon isActive={isActive} isHovered={isHovered} className="w-4 h-4" />
                      ),
                      badge: !isLockedByMode && completedPlans.length > 0 ? completedPlans.length : undefined
                    }
                  ]}
                />
              </div>

              {/* Widok: Aktywne plany nauki */}
              {planSubTab === 'active' && (
                isLockedByMode ? (
                  <div className="min-h-[340px] flex items-center justify-center py-6">
                    <PersonalizationLockCard
                      title="Aktywne plany nauki wymagają personalizacji"
                      description="Zapisywanie harmonogramów nauki, śledzenie ukończonych etapów i postępów jest dostępne po spersonalizowaniu profilu. Możesz swobodnie korzystać z Kreatora planu tymczasowo w bieżącej sesji."
                      onOpenPersonalization={onOpenPersonalization}
                      onBack={() => setPlanSubTab('generator')}
                      backLabel="Przejdź do Kreatora planu"
                    />
                  </div>
                ) : (
                <div className="space-y-4 animate-fadeIn pb-12">
                  <div className="flex items-center justify-between px-1">
                    <div>
                      <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                        <Clock className="w-5 h-5 text-indigo-400" />
                        <span>Twoje aktywne plany nauki</span>
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Plany przed upływem terminu realizacji z bieżącym śledzeniem postępu etapów.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setLearningPlan(null);
                        setActivePlanId(null);
                        setPlanSubTab('generator');
                      }}
                      className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-3.5 py-1.5 rounded-full bg-indigo-600/30 hover:bg-indigo-600/50 border border-indigo-400/30 text-indigo-200 hover:text-white text-xs font-semibold backdrop-blur-md transition-all shadow cursor-pointer active:scale-95"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Nowy plan</span>
                    </button>
                  </div>

                  {activePlans.length === 0 ? (
                    <div className="text-center py-12 px-6 rounded-3xl bg-slate-900/40 border border-white/10 backdrop-blur-xl shadow-xl space-y-4">
                      <div className="w-14 h-14 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mx-auto">
                        <BookOpen className="w-7 h-7" />
                      </div>
                      <div className="space-y-1">
                        <h3 className="text-base font-bold text-white">Brak aktywnych planów nauki</h3>
                        <p className="text-xs text-slate-400 max-w-sm mx-auto">
                          Wszystkie Twoje plany zostały zrealizowane lub nie utworzyłeś jeszcze spersonalizowanego planu nauki.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setLearningPlan(null);
                          setActivePlanId(null);
                          setPlanSubTab('generator');
                        }}
                        className="inline-flex items-center space-x-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700 text-white text-xs font-semibold shadow-lg shadow-indigo-500/20 transition-all cursor-pointer active:scale-95 whitespace-nowrap"
                      >
                        <AnimatedPlanCreatorIcon className="w-4 h-4 shrink-0" />
                        <span>Opracuj nowy plan nauki</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4">
                      {activePlans.map((plan) => {
                        const completedCount = plan.completedSteps?.length || 0;
                        const totalSteps = plan.milestones?.length || 0;
                        const percent = totalSteps > 0 ? Math.min(100, Math.round((completedCount / totalSteps) * 100)) : 0;
                        const totalDuration = learningPlanService.calculateTotalDurationMinutes(plan);
                        const displayTitle = plan.title || plan.topic;
                        const hasDistinctTopic = plan.title && plan.topic && plan.title.toLowerCase() !== plan.topic.toLowerCase();

                        return (
                          <div
                            key={plan.id}
                            onClick={() => handleOpenStoredPlan(plan)}
                            className="rounded-3xl smoked-liquid-glass border border-white/12 hover:border-indigo-400/40 p-5 sm:p-6 shadow-xl transition-colors duration-200 cursor-pointer space-y-4 group"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-[11px] font-bold text-indigo-300 uppercase tracking-wider">
                                  {plan.subject}
                                </span>
                                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/25 text-[11px] font-medium text-amber-300 flex items-center gap-1">
                                  <Calendar className="w-3 h-3" />
                                  <span>Termin: {plan.deadlineDate || plan.targetTimeline}</span>
                                </span>
                                {totalDuration > 0 && (
                                  <span className="px-2.5 py-0.5 rounded-full bg-slate-800/80 border border-white/10 text-[11px] font-medium text-slate-300 flex items-center gap-1">
                                    <Clock className="w-3 h-3 text-indigo-400" />
                                    <span>ok. {totalDuration} min</span>
                                  </span>
                                )}
                                {plan.level && (
                                  <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/25 text-[11px] font-medium text-cyan-300">
                                    {plan.level}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 self-end sm:self-auto">
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteStoredPlan(e, plan)}
                                  onMouseEnter={() => setHoveredTrashPlanId(plan.id)}
                                  onMouseLeave={() => setHoveredTrashPlanId((prev) => (prev === plan.id ? null : prev))}
                                  className="group/trash p-2 rounded-full smoked-liquid-glass bg-white/[0.04] text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 border border-white/10 hover:border-rose-400/35 transition-all hover:scale-110 cursor-pointer"
                                  title="Usuń plan"
                                  aria-label="Usuń plan"
                                >
                                  <AnimatedTrashIcon
                                    isHovered={hoveredTrashPlanId === plan.id}
                                    className="w-4 h-4 text-slate-400 group-hover/trash:text-rose-400"
                                  />
                                </button>
                              </div>
                            </div>

                            <div>
                              <h3 className="text-lg sm:text-xl font-bold text-white group-hover:text-indigo-200 transition-colors">
                                {displayTitle}
                              </h3>
                              {hasDistinctTopic && (
                                <p className="text-[11px] font-semibold text-indigo-300/90 mt-0.5">
                                  Temat: {plan.topic}
                                </p>
                              )}
                              <p className="text-xs text-slate-300 line-clamp-2 mt-1 leading-relaxed">
                                {plan.diagnosticSummary}
                              </p>
                            </div>

                            <div className="space-y-1.5 pt-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-slate-400 font-medium">Postęp realizacji</span>
                                <span className="text-indigo-300 font-bold">
                                  {completedCount} z {totalSteps} etapów ({percent}%)
                                </span>
                              </div>
                              <div className="w-full h-2 rounded-full bg-slate-800/80 overflow-hidden border border-white/5">
                                <div
                                  className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-500 rounded-full"
                                  style={{ width: `${percent}%` }}
                                />
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                                <span className="flex items-center gap-1">
                                  <HelpCircle className="w-3.5 h-3.5 text-cyan-400" />
                                  <span>{plan.completedQuizzesCount || 0} quizów</span>
                                </span>
                                <span>•</span>
                                <span className="flex items-center gap-1">
                                  <MessageSquare className="w-3.5 h-3.5 text-indigo-400" />
                                  <span>{plan.chatInteractionsCount || 0} sesji w chacie</span>
                                </span>
                              </div>

                              <div className="flex items-center gap-2">
                                {onStartTutorSession && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onStartTutorSession(plan.topic, plan.subject);
                                    }}
                                    className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-3.5 py-1.5 rounded-full smoked-liquid-glass bg-indigo-600/30 hover:bg-indigo-600/50 border border-indigo-400/35 text-indigo-200 hover:text-white text-xs font-semibold transition-all shadow cursor-pointer active:scale-95"
                                  >
                                    <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
                                    <span>Lekcja z Tutorem</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleOpenStoredPlan(plan)}
                                  className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-4 py-1.5 rounded-full smoked-liquid-glass bg-indigo-500/35 hover:bg-indigo-500/50 border border-indigo-400/45 text-white text-xs font-semibold shadow-md transition-all cursor-pointer active:scale-95"
                                >
                                  <span>Otwórz plan</span>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                )
              )}

              {/* Widok: Zakończone plany nauki */}
              {planSubTab === 'completed' && (
                isLockedByMode ? (
                  <div className="min-h-[340px] flex items-center justify-center py-6">
                    <PersonalizationLockCard
                      title="Zakończone plany nauki wymagają personalizacji"
                      description="Archiwum ukończonych planów nauki oraz historia zrealizowanych harmonogramów są dostępne wyłącznie w trybie spersonalizowanym."
                      onOpenPersonalization={onOpenPersonalization}
                      onBack={() => setPlanSubTab('generator')}
                      backLabel="Przejdź do Kreatora planu"
                    />
                  </div>
                ) : (
                <div className="space-y-4 animate-fadeIn pb-12">
                  <div className="flex items-center justify-between px-1">
                    <div>
                      <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                        <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                        <span>Zakończone plany nauki</span>
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Zrealizowane w 100% harmonogramy lub plany, których termin dobiegł końca.
                      </p>
                    </div>
                  </div>

                  {completedPlans.length === 0 ? (
                    <div className="text-center py-12 px-6 rounded-3xl bg-slate-900/40 border border-white/10 backdrop-blur-xl shadow-xl space-y-4">
                      <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 mx-auto">
                        <Award className="w-7 h-7" />
                      </div>
                      <div className="space-y-1">
                        <h3 className="text-base font-bold text-white">Brak zakończonych planów</h3>
                        <p className="text-xs text-slate-400 max-w-sm mx-auto">
                          Gdy zrealizujesz wszystkie etapy lub upłynie wyznaczony termin, plany pojawią się w tej zakładce.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4">
                      {completedPlans.map((plan) => {
                        const completedCount = plan.completedSteps?.length || 0;
                        const totalSteps = plan.milestones?.length || 0;
                        const isFull = totalSteps > 0 && completedCount >= totalSteps;
                        const totalDuration = learningPlanService.calculateTotalDurationMinutes(plan);
                        const displayTitle = plan.title || plan.topic;
                        const hasDistinctTopic = plan.title && plan.topic && plan.title.toLowerCase() !== plan.topic.toLowerCase();

                        return (
                          <div
                            key={plan.id}
                            onClick={() => handleOpenStoredPlan(plan)}
                            className="rounded-3xl smoked-liquid-glass hover:bg-slate-900/70 border border-white/10 hover:border-emerald-400/40 backdrop-blur-xl p-5 sm:p-6 shadow-xl transition-colors duration-200 cursor-pointer space-y-4 group"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-[11px] font-bold text-emerald-300 uppercase tracking-wider">
                                  {plan.subject}
                                </span>
                                <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-medium flex items-center gap-1 ${
                                  isFull
                                    ? 'bg-emerald-500/20 border-emerald-400/30 text-emerald-300'
                                    : 'bg-slate-800 border-white/10 text-slate-400'
                                }`}>
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>{isFull ? '100% Zrealizowany' : `Zakończony (${plan.deadlineDate || plan.targetTimeline})`}</span>
                                </span>
                                {totalDuration > 0 && (
                                  <span className="px-2.5 py-0.5 rounded-full bg-slate-800/80 border border-white/10 text-[11px] font-medium text-slate-300 flex items-center gap-1">
                                    <Clock className="w-3 h-3 text-emerald-400" />
                                    <span>ok. {totalDuration} min</span>
                                  </span>
                                )}
                                {plan.level && (
                                  <span className="px-2.5 py-0.5 rounded-full bg-slate-800/80 border border-white/10 text-[11px] font-medium text-slate-300">
                                    {plan.level}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 self-end sm:self-auto">
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteStoredPlan(e, plan)}
                                  onMouseEnter={() => setHoveredTrashPlanId(plan.id)}
                                  onMouseLeave={() => setHoveredTrashPlanId((prev) => (prev === plan.id ? null : prev))}
                                  className="group/trash p-2 rounded-full smoked-liquid-glass bg-white/[0.04] text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 border border-white/10 hover:border-rose-400/35 transition-all hover:scale-110 cursor-pointer"
                                  title="Usuń plan z historii"
                                  aria-label="Usuń plan z historii"
                                >
                                  <AnimatedTrashIcon
                                    isHovered={hoveredTrashPlanId === plan.id}
                                    className="w-4 h-4 text-slate-400 group-hover/trash:text-rose-400"
                                  />
                                </button>
                              </div>
                            </div>

                            <div>
                              <h3 className="text-lg sm:text-xl font-bold text-white group-hover:text-emerald-200 transition-colors">
                                {displayTitle}
                              </h3>
                              {hasDistinctTopic && (
                                <p className="text-[11px] font-semibold text-emerald-300/90 mt-0.5">
                                  Temat: {plan.topic}
                                </p>
                              )}
                              <p className="text-xs text-slate-300 line-clamp-2 mt-1 leading-relaxed">
                                {plan.diagnosticSummary}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/5">
                              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                                <span>{completedCount} z {totalSteps} etapów zaliczonych</span>
                                <span>•</span>
                                <span>{plan.completedQuizzesCount || 0} quizów</span>
                                <span>•</span>
                                <span>{plan.chatInteractionsCount || 0} sesji w chacie</span>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleOpenStoredPlan(plan)}
                                className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-4 py-1.5 rounded-full bg-slate-800/80 hover:bg-slate-700/80 border border-white/10 text-white text-xs font-semibold shadow transition-all cursor-pointer active:scale-95"
                              >
                                <span>Przejrzyj plan</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                )
              )}

              {/* Widok: Kreator planu (Formularz lub Prezentacja planu) */}
              {planSubTab === 'generator' && (
                <>
                  {!learningPlan ? (
                <div className="py-6 sm:py-10 space-y-6 animate-fadeIn">
                  <div className="text-center space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 mx-auto mb-3">
                      <BookOpen className="w-6 h-6" />
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                      Zindywidualizowany Plan Nauki
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
                      Odpowiedz na kilka pytań diagnostycznych. AI opracuje dla Ciebie precyzyjny plan działania z podziałem na etapy, zadania i weryfikację wiedzy.
                    </p>
                  </div>

                  {/* Formularz wywiadu diagnostycznego w formie pięknych kart-kapsułek */}
                  <form onSubmit={handleGeneratePlan} onPaste={handleAttachmentPaste} className="space-y-4">
                    {/* Krok 1 & 2 w układzie 2 kolumn */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {/* 1. Przedmiot w eleganckiej kapsułce */}
                      <div className="rounded-3xl smoked-liquid-glass border border-white/12 p-4 sm:p-5 shadow-lg space-y-2.5 transition-colors duration-200 hover:border-indigo-400/40">
                        <div className="flex items-center space-x-2">
                          <div className="w-7 h-7 rounded-full bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                            <BookOpen className="w-3.5 h-3.5" />
                          </div>
                          <label className="text-xs font-semibold text-slate-200">
                            1. Wybierz lub wpisz przedmiot:
                          </label>
                        </div>
                        <LiquidGlassCombobox
                          value={diagnosticSubject}
                          onChange={handleDiagnosticSubjectChange}
                          options={subjectsList.filter((s) => s !== 'Inny przedmiot')}
                          placeholder="Wpisz lub wybierz przedmiot (np. Matematyka)..."
                          ariaLabel="Wybierz lub wpisz przedmiot"
                        />
                        {diagnosticSubject === 'Inny przedmiot' && (
                          <input
                            type="text"
                            value={customSubjectInput}
                            onChange={(e) => handleCustomSubjectChange(e.target.value)}
                            placeholder="Wpisz nazwę swojego przedmiotu..."
                            className="w-full mt-2 rounded-full bg-slate-950/70 border border-white/10 px-4 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400 animate-fadeIn"
                          />
                        )}
                      </div>

                      {/* 2. Cel / Powód nauki w kapsułce */}
                      <div className="rounded-3xl smoked-liquid-glass border border-white/12 p-4 sm:p-5 shadow-lg space-y-2.5 transition-colors duration-200 hover:border-indigo-400/40">
                        <div className="flex items-center space-x-2">
                          <div className="w-7 h-7 rounded-full bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                            <Target className="w-3.5 h-3.5" />
                          </div>
                          <label className="text-xs font-semibold text-slate-200">
                            2. Do czego się przygotowujesz:
                          </label>
                        </div>
                        <LiquidGlassSelect
                          value={diagnosticGoal}
                          onChange={setDiagnosticGoal}
                          ariaLabel="Do czego się przygotowujesz"
                          options={[
                            'Sprawdzian / Kartkówka',
                            'Egzamin ósmoklasisty',
                            'Matura (podstawowa / rozszerzona)',
                            'Kolokwium / Sesja na studiach',
                            'Rozmowa rekrutacyjna / Praca',
                            'Certyfikat zawodowy / Egzamin państwowy',
                            'Praca dyplomowa (licencjat / inżynier / magister)',
                            'Konkurs / Olimpiada przedmiotowa',
                            'Samorozwój / Własny projekt',
                            { value: 'Inny cel', label: 'Inny cel (wpisz własny)' },
                          ]}
                        />
                        {(diagnosticGoal === 'Inny cel' || diagnosticGoal === 'Inne') && (
                          <input
                            type="text"
                            value={customGoalInput}
                            onChange={(e) => setCustomGoalInput(e.target.value)}
                            placeholder="Wpisz swój cel edukacyjny..."
                            className="w-full mt-2 rounded-full bg-slate-950/70 border border-white/10 px-4 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400 animate-fadeIn"
                          />
                        )}
                      </div>
                    </div>

                    {/* 3. Zagadnienie / Temat z inteligentnymi podpowiedziami AI */}
                    <div className="rounded-3xl smoked-liquid-glass border border-white/12 p-4 sm:p-5 shadow-lg space-y-3 transition-colors duration-200 hover:border-indigo-400/40 relative overflow-visible z-20">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2">
                          <div className="w-7 h-7 rounded-full bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                            <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                          </div>
                          <label className="text-xs font-semibold text-slate-200">
                            3. Czego dokładnie chcesz się nauczyć (temat / pojęcie):
                          </label>
                        </div>
                        {isLoadingTopics && (
                          <span className="text-[10px] text-indigo-400 flex items-center space-x-1 animate-pulse">
                            <Sparkles className="w-3 h-3 animate-spin" />
                            <span>AI dopasowuje tematy...</span>
                          </span>
                        )}
                      </div>

                      {/* Autocomplete Input z przyciskiem X i pływającym dropdownem */}
                      <div ref={topicDropdownRef} className="relative w-full">
                        <div className="relative flex items-center">
                          <input
                            type="text"
                            value={diagnosticTopic}
                            onChange={(e) => {
                              handleDiagnosticTopicChange(e.target.value);
                              setIsTopicDropdownOpen(true);
                            }}
                            onFocus={() => setIsTopicDropdownOpen(true)}
                            placeholder="np. Równania kwadratowe z parametrem, Fotosynteza faza jasna, Algorytm Dijkstry..."
                            className="w-full rounded-full bg-slate-950/70 border border-white/10 pl-4 pr-10 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400/40 backdrop-blur-md transition-all"
                          />
                          {diagnosticTopic && (
                            <button
                              type="button"
                              onClick={handleClearTopic}
                              className="absolute right-3 p-1 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                              title="Wyczyść pole tematu"
                              aria-label="Wyczyść pole tematu"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {/* Pływający dropdown autouzupełniania z globalną animacją Liquid Glass */}
                        <AnimatePresence>
                          {isTopicDropdownOpen && (filteredSuggestedTopics.length > 0 || isLoadingTopics) && (
                            <motion.div
                              role="listbox"
                              aria-label="Podpowiedzi tematów"
                              initial={
                                deletedMotion
                                  ? false
                                  : reducedMotion
                                  ? { opacity: 0 }
                                  : { opacity: 0, y: -8, scale: 0.965 }
                              }
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={
                                deletedMotion
                                  ? undefined
                                  : reducedMotion
                                  ? { opacity: 0 }
                                  : { opacity: 0, y: -6, scale: 0.975 }
                              }
                              transition={
                                deletedMotion
                                  ? { duration: 0 }
                                  : reducedMotion
                                  ? { duration: 0.12 }
                                  : { duration: 0.18, ease: [0.16, 1, 0.3, 1] }
                              }
                              style={{ transformOrigin: 'top center' }}
                              className="liquid-glass-select-menu absolute left-0 right-0 top-full mt-2 z-50 rounded-3xl p-1 overflow-hidden select-none"
                            >
                              <div className="overflow-y-auto overscroll-contain no-scrollbar space-y-0.5 max-h-60">
                                {isLoadingTopics && (
                                  <div className="px-3.5 py-2 text-[11px] text-indigo-300 flex items-center space-x-2 border-b border-white/5 bg-indigo-500/5 rounded-2xl">
                                    <Sparkles className="w-3 h-3 animate-spin text-indigo-400" />
                                    <span>AI analizuje i proponuje tematy...</span>
                                  </div>
                                )}
                                {filteredSuggestedTopics.map((top) => {
                                  const isSelected = diagnosticTopic.trim().toLowerCase() === top.trim().toLowerCase();
                                  return (
                                    <button
                                      type="button"
                                      role="option"
                                      aria-selected={isSelected}
                                      data-fluid-tier="control"
                                      key={top}
                                      onClick={() => handleSelectSuggestedTopic(top)}
                                      className={`liquid-glass-select-option w-full text-left px-3.5 py-2 rounded-2xl text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                        isSelected
                                          ? 'liquid-glass-select-option-selected font-semibold'
                                          : ''
                                      }`}
                                    >
                                      <span className="truncate leading-snug">{top}</span>
                                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0 liquid-glass-select-check" />}
                                    </button>
                                  );
                                })}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>

                      {/* Chipsy z podpowiedziami AI dla krok 2/3 */}
                      {suggestedTopics.length > 0 && (
                        <div className="space-y-1.5 pt-1 animate-fadeIn">
                          <div className="flex items-center space-x-1.5 text-[11px] font-semibold text-indigo-300">
                            <Sparkles className="w-3 h-3 text-indigo-400" />
                            <span>Podpowiedzi tematów AI (dopasowane do Twojego profilu i historii):</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {suggestedTopics.map((top) => {
                              const isSelected = diagnosticTopic === top;
                              return (
                                <button
                                  type="button"
                                  key={top}
                                  onClick={() => handleSelectSuggestedTopic(top)}
                                  className={`px-3 py-1.5 rounded-full text-[11px] transition-all cursor-pointer backdrop-blur-md flex items-center space-x-1.5 active:scale-95 ${
                                    isSelected
                                      ? 'bg-indigo-600 border border-indigo-400 text-white font-medium shadow-md'
                                      : 'bg-indigo-500/10 hover:bg-indigo-500/25 border border-indigo-400/30 text-indigo-200 hover:text-white'
                                  }`}
                                >
                                  <span>{top}</span>
                                  {isSelected && <Check className="w-3 h-3 text-white" />}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Opcjonalna nazwa własna planu nauki */}
                    <div className="rounded-3xl smoked-liquid-glass border border-white/12 p-4 sm:p-5 shadow-lg space-y-2.5 transition-colors duration-200 hover:border-indigo-400/40">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2">
                          <div className="w-7 h-7 rounded-full bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                            <BookOpen className="w-3.5 h-3.5" />
                          </div>
                          <label className="text-xs font-semibold text-slate-200">
                            Jak chcesz nazwać swój plan nauki? <span className="text-slate-400 font-normal">(opcjonalnie)</span>
                          </label>
                        </div>
                        <span className="text-[10px] text-slate-400">
                          {planCustomName.trim() ? 'Własna nazwa' : 'AI nada trafną nazwę'}
                        </span>
                      </div>
                      <input
                        type="text"
                        value={planCustomName}
                        onChange={(e) => setPlanCustomName(e.target.value)}
                        placeholder="Wpisz własną nazwę (np. Przygotowanie do sprawdzianu z trygonometrii)..."
                        className="w-full rounded-full bg-slate-950/70 border border-white/10 px-4 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400/40 backdrop-blur-md transition-all"
                      />
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        Jeśli pozostawisz to pole puste, AI automatycznie dobierze zwięzłą, zrozumiałą nazwę planu na podstawie tematu.
                      </p>
                    </div>

                    {/* Zakres materiału w dużej kapsułce z adaptacyjnymi podpowiedziami AI */}
                    <div className="rounded-3xl smoked-liquid-glass border border-white/12 p-4 sm:p-5 shadow-lg space-y-3 transition-colors duration-200 hover:border-indigo-400/40">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2">
                          <div className="w-7 h-7 rounded-full bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                            <Compass className="w-3.5 h-3.5" />
                          </div>
                          <label className="text-xs font-semibold text-slate-200">
                            Zakres materiału (możesz też wkleić zrzut ekranu zadania Ctrl+V):
                          </label>
                        </div>
                        {isLoadingScope && (
                          <span className="text-[10px] text-indigo-400 flex items-center space-x-1 animate-pulse">
                            <Sparkles className="w-3 h-3 animate-spin" />
                            <span>Dobieram zakres...</span>
                          </span>
                        )}
                      </div>
                      <textarea
                        value={diagnosticScope}
                        onChange={(e) => setDiagnosticScope(e.target.value)}
                        onPaste={handleAttachmentPaste}
                        placeholder="Wpisz działy, zagadnienia, pojęcia, wzory lub wklej treść / zrzut ekranu zadania ze schowka..."
                        rows={3}
                        className="w-full rounded-2xl bg-slate-950/70 border border-white/10 px-4 py-3 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400 resize-y min-h-[85px] backdrop-blur-md transition-all"
                      />

                      {/* Adaptacyjne podpowiedzi zakresu materiału AI */}
                      {suggestedScope && (
                        <div className="space-y-2 pt-1 animate-fadeIn">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center space-x-1.5 text-[11px] font-semibold text-indigo-300">
                              <Sparkles className="w-3 h-3 text-indigo-400" />
                              <span>Sugerowane zagadnienia do zakresu tematu:</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setDiagnosticScope(suggestedScope.fullScopeText)}
                              className="text-[10px] font-semibold text-indigo-300 hover:text-indigo-100 underline decoration-indigo-400/40 cursor-pointer transition-colors"
                            >
                              Wstaw pełny sugerowany opis
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {suggestedScope.scopeItems.map((item, idx) => (
                              <button
                                type="button"
                                key={idx}
                                onClick={() =>
                                  setDiagnosticScope((prev) =>
                                    prev
                                      ? prev.includes(item)
                                        ? prev
                                        : `${prev}\n• ${item}`
                                      : `• ${item}`
                                  )
                                }
                                className="px-3 py-1.5 rounded-full bg-indigo-500/10 hover:bg-indigo-500/25 border border-indigo-400/30 text-[11px] text-indigo-200 hover:text-white transition-all cursor-pointer backdrop-blur-md flex items-center space-x-1 active:scale-95"
                              >
                                <Plus className="w-3 h-3 opacity-70" />
                                <span>{item}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Kroki 4, 5, 6, 7 w responsywnych kapsułkach */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      {/* 4. Termin */}
                      <div className="rounded-3xl smoked-liquid-glass border border-white/12 p-4 shadow-lg space-y-2 transition-colors duration-200 hover:border-indigo-400/40">
                        <div className="flex items-center space-x-2">
                          <div className="w-6 h-6 rounded-full bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                            <Clock className="w-3 h-3" />
                          </div>
                          <label className="text-[11px] font-semibold text-slate-300">
                            4. Ile masz czasu:
                          </label>
                        </div>
                        <LiquidGlassSelect
                          value={diagnosticTimeline}
                          onChange={setDiagnosticTimeline}
                          ariaLabel="Ile masz czasu"
                          options={[
                            'Dzisiaj (szybka powtórka)',
                            'Za 2-3 dni',
                            'Za 1 tydzień',
                            'Za miesiąc lub więcej',
                            { value: 'Inny termin', label: 'Inny termin (wpisz własny)' },
                          ]}
                        />
                        {diagnosticTimeline === 'Inny termin' && (
                          <input
                            type="text"
                            value={customTimelineInput}
                            onChange={(e) => setCustomTimelineInput(e.target.value)}
                            placeholder="Wpisz termin (np. za 4 dni)..."
                            className="w-full mt-2 rounded-full bg-slate-950/70 border border-white/10 px-3 py-1.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400 animate-fadeIn"
                          />
                        )}
                      </div>

                      {/* 5. Format sprawdzianu */}
                      <div className="rounded-3xl smoked-liquid-glass border border-white/12 p-4 shadow-lg space-y-2 transition-colors duration-200 hover:border-indigo-400/40">
                        <div className="flex items-center space-x-2">
                          <div className="w-6 h-6 rounded-full bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                            <FileQuestion className="w-3 h-3" />
                          </div>
                          <label className="text-[11px] font-semibold text-slate-300">
                            5. Format testu:
                          </label>
                        </div>
                        <LiquidGlassSelect
                          value={diagnosticFormat}
                          onChange={setDiagnosticFormat}
                          ariaLabel="Format testu"
                          options={[
                            { value: 'Format mieszany (otwarte + ABCD + P/F)', label: 'Format mieszany (Polecane)' },
                            'Zadania otwarte i obliczeniowe',
                            'Test wyboru ABCD',
                            'Prawda / Fałsz',
                            'Odpowiedź ustna',
                            { value: 'Projekt praktyczny / zadania techniczne', label: 'Projekt praktyczny' },
                          ]}
                        />
                      </div>

                      {/* 6. Dotychczasowy stan wiedzy */}
                      <div className="rounded-3xl smoked-liquid-glass border border-white/12 p-4 shadow-lg space-y-2 transition-colors duration-200 hover:border-indigo-400/40">
                        <div className="flex items-center space-x-2">
                          <div className="w-6 h-6 rounded-full bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                            <Award className="w-3 h-3" />
                          </div>
                          <label className="text-[11px] font-semibold text-slate-300">
                            6. Aktualna wiedza:
                          </label>
                        </div>
                        <LiquidGlassSelect
                          value={diagnosticKnowledge}
                          onChange={setDiagnosticKnowledge}
                          ariaLabel="Aktualna wiedza"
                          options={[
                            { value: 'Automatyczny (sprawdź poziom testem diagnostycznym 10 pytań)', label: 'Automatyczny (test 10 pytań)' },
                            'Od zera / początkujący (0-20%)',
                            'Podstawy (21-50%)',
                            'Średniozaawansowany (51-80%)',
                            'Zaawansowany (81-100%)',
                          ]}
                        />
                      </div>

                      {/* 7. Styl i preferencje nauki oraz przykładowy test */}
                      <div className="rounded-3xl smoked-liquid-glass border border-white/12 p-4 shadow-lg space-y-3 transition-colors duration-200 hover:border-indigo-400/40 sm:col-span-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          <div className="space-y-1.5">
                            <div className="flex items-center space-x-2">
                              <div className="w-6 h-6 rounded-full bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                                <Sparkles className="w-3 h-3" />
                              </div>
                              <label className="text-[11px] font-semibold text-slate-300">
                                7. Preferowany styl nauki:
                              </label>
                            </div>
                            <LiquidGlassSelect
                              value={studyPreference}
                              onChange={setStudyPreference}
                              ariaLabel="Preferowany styl nauki"
                              options={[
                                'Wyjaśnienia krok po kroku i zadania praktyczne',
                                'Krótka synteza i pytania sprawdzające',
                                'Intensywny trening problemowy i pułapki',
                                'Teoria z intuicyjnymi analogiami',
                              ]}
                            />
                          </div>

                          <div className="flex items-center sm:pt-4">
                            <label className="flex items-center space-x-2.5 cursor-pointer select-none p-2.5 rounded-2xl bg-white/[0.04] border border-white/10 hover:border-indigo-400/30 w-full transition-colors">
                              <input
                                type="checkbox"
                                checked={includeSampleTest}
                                onChange={(e) => setIncludeSampleTest(e.target.checked)}
                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-white/20 bg-slate-900 cursor-pointer"
                              />
                              <div className="text-left">
                                <span className="text-xs font-semibold text-white block">
                                  Dołącz przykładowy test końcowy
                                </span>
                                <span className="text-[10px] text-slate-300 block">
                                  Automatycznie utworzy quiz sprawdzający powiązany z planem
                                </span>
                              </div>
                            </label>
                          </div>
                        </div>
                      </div>
                    </div>

                    {selectedAttachment && (
                      <div className="p-3 rounded-full smoked-liquid-glass border border-indigo-500/35 flex items-center justify-between text-xs text-slate-200 shadow-md px-4">
                        <div className="flex items-center space-x-2 truncate">
                          <Paperclip className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                          <span className="truncate">{selectedAttachment.name}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedAttachment(null)}
                          className="p-1 hover:text-white rounded-full hover:bg-white/10 transition-colors"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    {planGenerationError && (
                      <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-between gap-2 text-xs text-rose-200 animate-fadeIn">
                        <div className="flex items-center space-x-2">
                          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                          <span>{planGenerationError}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => executePlanGeneration(diagnosticKnowledge)}
                          className="px-3 py-1 rounded-full bg-rose-500/30 hover:bg-rose-500/50 border border-rose-400/40 text-[11px] font-bold text-white transition-all cursor-pointer shrink-0"
                        >
                          Spróbuj ponownie
                        </button>
                      </div>
                    )}

                    {/* Całkowicie płynące przyciski akcji bez oddzielnych sekcji i bez białej kreski */}
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3">
                      <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileUpload}
                        accept="image/*,.pdf,.txt"
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full sm:w-auto flex items-center justify-center space-x-2 px-5 py-2.5 rounded-full smoked-liquid-glass border border-white/15 text-xs text-slate-300 hover:text-white hover:border-white/30 shadow-lg transition-all cursor-pointer active:scale-95"
                      >
                        <Paperclip className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Dołącz zdjęcie / zadanie / plik</span>
                      </button>

                      <button
                        type="submit"
                        disabled={(!diagnosticTopic.trim() && !selectedAttachment) || !diagnosticSubject || isPlanning}
                        className="w-full sm:w-auto flex items-center justify-center space-x-2 px-7 py-2.5 rounded-full smoked-liquid-glass bg-indigo-600/50 hover:bg-indigo-500/70 disabled:opacity-40 border border-indigo-400/45 text-white text-xs font-semibold shadow-xl shadow-indigo-950/50 transition-all cursor-pointer min-h-[42px] active:scale-95"
                      >
                        <AnimatedPlanCreatorIcon className="w-3.5 h-3.5 shrink-0" />
                        <span>{isPlanning ? 'Generuję Twój plan...' : 'Opracuj mój plan nauki'}</span>
                      </button>
                    </div>
                  </form>
                </div>
              ) : (
                /* Prezentacja wygenerowanego Planu Nauki */
                (() => {
                  const completedStepsCount = Object.values(planStepsDone).filter(Boolean).length;
                  const totalMilestones = learningPlan.milestones.length;
                  const planProgressPercent = totalMilestones > 0 ? Math.min(100, Math.round((completedStepsCount / totalMilestones) * 100)) : 0;
                  const totalPlanMinutes = (learningPlan as any).totalEstimatedMinutes || learningPlan.milestones.reduce((acc, m) => acc + (m.estimatedMinutes || 0), 0);
                  const planDisplayTitle = (learningPlan as any).title || learningPlan.topic;
                  const hasDistinctTopic = Boolean((learningPlan as any).title && (learningPlan as any).title.trim().toLowerCase() !== learningPlan.topic.trim().toLowerCase());
                  const planScope = (learningPlan as any).scope;

                  return (
                    <div className="space-y-6 animate-fadeIn pb-16">
                      {/* Lekka, przezroczysta kapsuła główna planu (liquid-glass) */}
                      <div className="rounded-3xl bg-slate-900/40 border border-white/10 backdrop-blur-2xl p-6 sm:p-7 shadow-2xl space-y-5 relative overflow-hidden">
                        <div className="absolute -top-24 -right-24 w-72 h-72 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

                        {/* Górny pasek: Badge informacyjne oraz pasek narzędzi bez łamania tekstu */}
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-2 border-b border-white/5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-[11px] font-bold text-indigo-300 uppercase tracking-wider">
                              {learningPlan.subject}
                            </span>
                            <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/25 text-[11px] font-medium text-amber-300 flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5" />
                              <span>Termin: {learningPlan.targetTimeline || (learningPlan as StoredLearningPlan).deadlineDate}</span>
                            </span>
                            {totalPlanMinutes > 0 && (
                              <span className="px-2.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-400/25 text-[11px] font-medium text-indigo-300 flex items-center gap-1.5">
                                <AnimatedClockIcon className="w-3.5 h-3.5" />
                                <span>ok. {totalPlanMinutes} min</span>
                              </span>
                            )}
                            {(learningPlan as StoredLearningPlan).level && (
                              <span className="px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/25 text-[11px] font-medium text-cyan-300">
                                {(learningPlan as StoredLearningPlan).level}
                              </span>
                            )}
                            <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/25 text-[11px] font-medium text-emerald-300 flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{completedStepsCount} z {totalMilestones} ukończone</span>
                            </span>
                            {learningPlan.linkedQuizId && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (isLockedByMode && ephemeralSampleQuiz) {
                                    setEphemeralQuiz(ephemeralSampleQuiz);
                                    setActivePlayingQuizId(null);
                                  } else {
                                    setActivePlayingQuizId(learningPlan.linkedQuizId!);
                                  }
                                  handleSubSectionChangeWithHistory('quizy');
                                }}
                                className="px-2.5 py-1 rounded-full bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/35 text-[11px] font-bold text-cyan-200 hover:text-white flex items-center gap-1.5 transition-all cursor-pointer shadow-sm active:scale-95"
                              >
                                <Award className="w-3.5 h-3.5 text-cyan-300" />
                                <span>Rozwiąż przykładowy test</span>
                              </button>
                            )}
                          </div>

                          {/* Narzędzia i eksport - przyciski z zabezpieczeniem whitespace-nowrap */}
                          <div className="flex flex-wrap items-center gap-2">
                            {onStartTutorSession && (
                              <button
                                type="button"
                                onClick={() => onStartTutorSession(learningPlan.topic, learningPlan.subject)}
                                className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-3.5 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all shadow cursor-pointer active:scale-95"
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                                <span>Lekcja z Tutorem AI</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={handleSaveToPhoneNotes}
                              className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-3.5 py-1.5 rounded-full bg-slate-800/80 hover:bg-slate-700/80 border border-white/10 text-emerald-300 hover:text-white text-xs font-semibold backdrop-blur-md transition-all shadow cursor-pointer active:scale-95"
                              title="Zapisz do notatek w telefonie lub pobierz plik .txt"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>Zapisz w notatniku</span>
                            </button>

                            <button
                              type="button"
                              onClick={handleAddToCalendar}
                              className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-3.5 py-1.5 rounded-full bg-slate-800/80 hover:bg-slate-700/80 border border-white/10 text-amber-300 hover:text-white text-xs font-semibold backdrop-blur-md transition-all shadow cursor-pointer active:scale-95"
                              title="Dodaj przypomnienie do kalendarza (plik .ics)"
                            >
                              <Calendar className="w-3.5 h-3.5" />
                              <span>Dodaj do kalendarza</span>
                            </button>

                            <button
                              type="button"
                              onClick={handleSharePlan}
                              className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-3.5 py-1.5 rounded-full bg-slate-800/80 hover:bg-slate-700/80 border border-white/10 text-cyan-300 hover:text-white text-xs font-semibold backdrop-blur-md transition-all shadow cursor-pointer active:scale-95"
                              title="Udostępnij plan nauki"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>Udostępnij</span>
                            </button>

                            {learningPlan.suggestedFlashcards && (
                              <button
                                type="button"
                                onClick={handleImportPlanFlashcards}
                                className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-3 py-1.5 rounded-full bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/30 text-purple-300 hover:text-white text-xs font-semibold transition-all cursor-pointer active:scale-95"
                              >
                                <Layers className="w-3.5 h-3.5" />
                                <span>Zapisz fiszki</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={handleOpenSendPlanEmailModal}
                              className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-3 py-1.5 rounded-full bg-slate-800/80 hover:bg-slate-700/80 border border-white/10 text-slate-300 hover:text-white text-xs font-semibold cursor-pointer transition-all active:scale-95"
                              title="Wyślij plan na e-mail"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              <span>Wyślij na e-mail</span>
                            </button>
                          </div>
                        </div>

                        {/* Tytuł planu oraz opcjonalny podtytuł tematu i zakresu */}
                        <div className="space-y-1">
                          <h2 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-white tracking-tight leading-snug">
                            {planDisplayTitle}
                          </h2>
                          {hasDistinctTopic && (
                            <p className="text-sm font-medium text-indigo-300 flex items-center gap-1.5 pt-0.5">
                              <BookOpen className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                              <span>Temat: {learningPlan.topic}</span>
                            </p>
                          )}
                          {planScope && (
                            <p className="text-xs text-slate-400 line-clamp-2 pt-0.5">
                              Zakres: {planScope}
                            </p>
                          )}
                        </div>

                        {/* Pasek postępu całego planu */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-400 font-medium">Postęp realizacji planu</span>
                            <span className="text-indigo-300 font-bold">
                              {planProgressPercent}% ({completedStepsCount} z {totalMilestones} ukończonych etapów)
                            </span>
                          </div>
                          <div className="w-full h-2.5 rounded-full bg-slate-800/80 overflow-hidden border border-white/5">
                            <div
                              className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-emerald-400 transition-all duration-500 rounded-full"
                              style={{ width: `${planProgressPercent}%` }}
                            />
                          </div>
                        </div>

                        {/* Diagnoza dydaktyczna */}
                        <div className="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-xs sm:text-sm text-indigo-200 leading-relaxed flex items-start gap-3">
                          <Lightbulb className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <div>
                            <strong className="text-indigo-300 font-semibold">Diagnoza dydaktyczna:</strong>{' '}
                            <span>{learningPlan.diagnosticSummary}</span>
                          </div>
                        </div>

                    {/* Kamienie milowe planu (etapy) */}
                    <div className="space-y-4 pt-2">
                      <div className="flex items-center justify-between px-1">
                        <span className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                          <Layers className="w-4 h-4 text-indigo-400" />
                          <span>Szczegółowe etapy realizacji planu:</span>
                        </span>
                        <span className="text-xs text-slate-400 hidden sm:inline">
                          Rozwiń etap w chacie lub utwórz quiz/fiszki
                        </span>
                      </div>

                      <div className="space-y-3.5">
                        {learningPlan.milestones.map((m) => {
                          const isDone = planStepsDone[m.stepNumber];
                          return (
                            <div
                              key={m.stepNumber}
                              className={`p-5 sm:p-6 rounded-3xl border transition-all duration-200 space-y-4 ${
                                isDone
                                  ? 'bg-emerald-950/20 border-emerald-500/40 shadow-lg shadow-emerald-950/20'
                                  : 'bg-slate-900/50 hover:bg-slate-900/70 border-white/10 hover:border-indigo-400/40 backdrop-blur-xl shadow-xl'
                              }`}
                            >
                              {/* Nagłówek etapu */}
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                <div className="flex items-center space-x-3">
                                  <AnimatedCircularCheckmark
                                    checked={Boolean(isDone)}
                                    stepNumber={m.stepNumber}
                                    onChange={() => handleTogglePlanStep(m.stepNumber)}
                                    label={isDone ? `Zaliczono etap ${m.stepNumber}. Kliknij aby cofnąć.` : `Zalicz etap ${m.stepNumber}`}
                                  />
                                  <h3 className={`font-bold text-base sm:text-lg ${isDone ? 'line-through text-slate-400' : 'text-white'}`}>
                                    {m.title}
                                  </h3>
                                </div>
                                <div className="flex items-center gap-2 self-start sm:self-auto pl-10 sm:pl-0">
                                  <span className="px-2.5 py-1 rounded-full bg-slate-800/80 border border-white/10 text-[11px] text-slate-300 flex items-center space-x-1 shrink-0">
                                    <Clock className="w-3 h-3 text-indigo-400" />
                                    <span>ok. {m.estimatedMinutes} min</span>
                                  </span>
                                  <span className={`px-2.5 py-1 rounded-full border text-[11px] font-medium shrink-0 ${
                                    isDone
                                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                                      : 'bg-slate-800/60 border-white/10 text-slate-400'
                                  }`}>
                                    {isDone ? 'Zaliczony' : 'Do realizacji'}
                                  </span>
                                </div>
                              </div>

                              {/* Opis etapu */}
                              <p className="text-xs sm:text-sm text-slate-300 pl-2 sm:pl-10 leading-relaxed">
                                {m.description}
                              </p>

                              {/* Podtematy i kluczowe zagadnienia do omówienia */}
                              {m.subtopics && m.subtopics.length > 0 && (
                                <div className="space-y-1.5 pl-2 sm:pl-10">
                                  <span className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
                                    <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
                                    <span>Kluczowe podtematy i zagadnienia:</span>
                                  </span>
                                  <div className="flex flex-wrap gap-1.5">
                                    {m.subtopics.map((sub, sIdx) => (
                                      <span
                                        key={sIdx}
                                        className="px-2.5 py-1 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs text-indigo-200 font-medium"
                                      >
                                        • {sub}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Na co zwrócić uwagę / pułapki egzaminacyjne */}
                              {m.whatToWatchFor && (
                                <div className="mx-2 sm:mx-10 p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 leading-relaxed flex items-start gap-2.5 shadow-sm">
                                  <Flame className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                                  <div>
                                    <strong className="text-amber-300 font-semibold">Na co zwrócić szczególną uwagę:</strong>
                                    <p className="mt-0.5 text-amber-100/90">{m.whatToWatchFor}</p>
                                  </div>
                                </div>
                              )}

                              {/* Pułapki / typowe błędy */}
                              {m.pitfalls && m.pitfalls.length > 0 && (
                                <div className="space-y-1 pl-2 sm:pl-10">
                                  <div className="flex flex-wrap gap-1.5">
                                    {m.pitfalls.map((pit, pIdx) => (
                                      <span
                                        key={pIdx}
                                        className="px-2.5 py-0.5 rounded-full bg-rose-500/10 border border-rose-500/20 text-[11px] text-rose-300 font-medium flex items-center gap-1"
                                      >
                                        <AlertCircle className="w-3 h-3 text-rose-400" />
                                        <span>{pit}</span>
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Pojęcia do opanowania */}
                              {m.conceptsToMaster && m.conceptsToMaster.length > 0 && (
                                <div className="pl-2 sm:pl-10 flex flex-wrap gap-1.5">
                                  {m.conceptsToMaster.map((c, idx) => (
                                    <span key={idx} className="px-2.5 py-0.5 rounded-full text-[10px] bg-slate-800/80 text-cyan-300 border border-cyan-500/20 font-medium">
                                      {c}
                                    </span>
                                  ))}
                                </div>
                              )}

                              {/* Zadanie praktyczne */}
                              {m.practiceAction && (
                                <div className="mx-2 sm:mx-10 p-3 rounded-2xl bg-indigo-950/40 border border-indigo-500/20 text-xs text-indigo-300 font-medium flex items-center gap-2">
                                  <Target className="w-4 h-4 text-indigo-400 shrink-0" />
                                  <span><strong>Zadanie praktyczne:</strong> {m.practiceAction}</span>
                                </div>
                              )}

                              {/* Warunek zaliczenia etapu */}
                              {m.completionCondition && (
                                <div className="mx-2 sm:mx-10 p-3 rounded-2xl bg-cyan-950/30 border border-cyan-500/25 text-xs text-cyan-200 flex items-start gap-2 shadow-sm">
                                  <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                                  <div>
                                    <strong className="text-cyan-300 font-semibold">Warunek zaliczenia etapu:</strong>{' '}
                                    <span>{m.completionCondition}</span>
                                  </div>
                                </div>
                              )}

                              {/* Pasek interaktywnych akcji etapu: Rozwiń w chacie | Przećwicz z Tutorem | Quiz do etapu | Fiszki z etapu | Zalicz krok */}
                              <div className="pt-2 pl-2 sm:pl-10 border-t border-white/5 flex flex-wrap items-center gap-2">
                                {/* 1. Rozwiń w chacie */}
                                <button
                                  type="button"
                                  onClick={() => handleExpandStepInChat(m)}
                                  className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-3.5 py-1.5 rounded-full bg-indigo-600/25 hover:bg-indigo-600/45 border border-indigo-400/30 text-indigo-200 hover:text-white text-xs font-semibold backdrop-blur-md transition-all shadow-sm active:scale-95 cursor-pointer"
                                  title="Otwórz czat z AI przygotowany do omówienia tego etapu (automatycznie liczy postęp)"
                                >
                                  <MessageSquare className="w-3.5 h-3.5 text-indigo-400" />
                                  <span>Rozwiń w chacie</span>
                                </button>

                                {/* 2. Przećwicz z Tutorem AI */}
                                {onStartTutorSession && (
                                  <button
                                    type="button"
                                    onClick={() => onStartTutorSession(`${m.title} - ${learningPlan.topic}`, learningPlan.subject)}
                                    className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-3.5 py-1.5 rounded-full bg-indigo-600/25 hover:bg-indigo-600/45 border border-indigo-400/30 text-indigo-200 hover:text-white text-xs font-semibold backdrop-blur-md transition-all shadow-sm active:scale-95 cursor-pointer"
                                    title="Przećwicz ten etap w bezpośredniej sesji z Tutorem AI"
                                  >
                                    <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
                                    <span>Przećwicz z Tutorem</span>
                                  </button>
                                )}

                                {/* 3. Quiz do etapu */}
                                <button
                                  type="button"
                                  onClick={() => handleCreateQuizForStep(m)}
                                  className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-3.5 py-1.5 rounded-full bg-purple-600/25 hover:bg-purple-600/45 border border-purple-400/30 text-purple-200 hover:text-white text-xs font-semibold backdrop-blur-md transition-all shadow-sm active:scale-95 cursor-pointer"
                                  title="Wygeneruj quiz sprawdzający wiedzę z tego etapu (poziom dopasowany automatycznie)"
                                >
                                  <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                                  <span>Quiz do etapu</span>
                                </button>

                                {/* 3. Fiszki z etapu */}
                                <button
                                  type="button"
                                  onClick={() => handleCreateFlashcardsForStep(m)}
                                  className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-3.5 py-1.5 rounded-full bg-cyan-600/25 hover:bg-cyan-600/45 border border-cyan-400/30 text-cyan-200 hover:text-white text-xs font-semibold backdrop-blur-md transition-all shadow-sm active:scale-95 cursor-pointer"
                                  title="Wygeneruj zestaw fiszek do powtórzenia tego etapu"
                                >
                                  <Layers className="w-3.5 h-3.5 text-cyan-400" />
                                  <span>Fiszki z etapu</span>
                                </button>

                                {/* 4. Zalicz krok */}
                                <button
                                  type="button"
                                  onClick={() => handleTogglePlanStep(m.stepNumber)}
                                  className={`whitespace-nowrap flex items-center justify-center shrink-0 space-x-1.5 px-3.5 py-1.5 rounded-full border text-xs font-semibold backdrop-blur-md transition-all shadow-sm active:scale-95 cursor-pointer ml-auto ${
                                    isDone
                                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30'
                                      : 'bg-slate-800/80 hover:bg-emerald-600/20 border-white/10 hover:border-emerald-500/30 text-slate-300 hover:text-emerald-200'
                                  }`}
                                  title={isDone ? 'Oznacz jako nieukończony' : 'Zalicz ten krok'}
                                >
                                  <Check className={`w-3.5 h-3.5 ${isDone ? 'text-emerald-400' : 'text-slate-400'}`} />
                                  <span>{isDone ? 'Zaliczony' : 'Zalicz krok'}</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Dolny pasek powrotu / nawigacji */}
                    <div className="mt-6 pt-4 border-t border-white/5 flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setLearningPlan(null);
                          setActivePlanId(null);
                          setPlanSubTab('active');
                        }}
                        className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-2 px-4 py-2 rounded-full bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 hover:text-white text-xs font-semibold border border-white/10 transition-all cursor-pointer shadow-md active:scale-95"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Wróć do listy planów</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setLearningPlan(null);
                          setActivePlanId(null);
                          setPlanSubTab('generator');
                        }}
                        className="whitespace-nowrap flex items-center justify-center shrink-0 space-x-2 px-4 py-2 rounded-full bg-gradient-to-r from-indigo-500 to-purple-600 text-white text-xs font-semibold shadow-md transition-all cursor-pointer active:scale-95"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Opracuj kolejny plan</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()
          )}
            </>
          )}
        </>
      )}

          {/* ========================================================
              2. SUBSEKCJA: FISZKI (SYSTEM SPACED REPETITION & HIERARCHIA)
             ======================================================== */}
          {subSection === 'fiszki' && (
            <div className="space-y-6 animate-fadeIn pb-12">
              {isLockedByMode ? (
                activeStudyCards && activeStudyCards.length > 0 ? (
                  <div className="animate-fadeIn">
                    <div className="mb-4">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveStudyCards(null);
                          setActiveStudyDeckId(null);
                        }}
                        className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-full smoked-liquid-glass hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-slate-200 hover:text-white transition-all active:scale-95 cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Powrót do Fiszek</span>
                      </button>
                    </div>
                    <InteractiveFlashcardPlayer
                      key={activeStudyTitle || 'ephemeral-flashcard-player'}
                      ephemeral={true}
                      initialCards={activeStudyCards}
                      title={activeStudyTitle || 'Tymczasowy zestaw AI'}
                      onClose={() => {
                        setActiveStudyCards(null);
                        setActiveStudyDeckId(null);
                      }}
                    />
                  </div>
                ) : (
                  <div className="space-y-6 animate-fadeIn">
                    <div className="rounded-3xl smoked-liquid-glass border border-purple-400/25 bg-slate-900/45 backdrop-blur-2xl p-6 sm:p-7 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-500/15 border border-purple-400/30 text-[10px] font-semibold text-purple-200 uppercase tracking-wider">
                          <Sparkles className="w-3 h-3" />
                          <span>Sesja tymczasowa</span>
                        </div>
                        <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                          <Layers className="w-5 h-5 text-purple-400" />
                          <span>Fiszki AI (tymczasowo)</span>
                        </h2>
                        <p className="text-xs text-slate-300 leading-relaxed max-w-xl">
                          W trybie bez personalizacji możesz wygenerować tymczasowy zestaw fiszek z AI i przećwiczyć go wyłącznie w pamięci bieżącej sesji.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsFlashcardConfigOpen(true)}
                        className="shrink-0 flex items-center justify-center space-x-2 px-5 py-2.5 rounded-full smoked-liquid-glass bg-purple-500/25 hover:bg-purple-500/40 text-xs font-semibold text-purple-100 hover:text-white border border-purple-400/45 hover:border-purple-300/70 shadow-[inset_0_1px_1px_rgba(255,255,255,0.32),0_8px_24px_-4px_rgba(147,51,234,0.35)] backdrop-blur-2xl transition-all duration-200 active:scale-95 cursor-pointer"
                      >
                        <Sparkles className="w-4 h-4 text-purple-300" />
                        <span>Nowy zestaw AI</span>
                      </button>
                    </div>

                    <PersonalizationLockCard
                      compact={true}
                      title="Baza fiszek i postępy wymagają personalizacji"
                      description="Zapisywanie talii fiszek, kategorii, ręczne dodawanie kart, tworzenie celów oraz powtórki Spaced Repetition są dostępne wyłącznie po spersonalizowaniu profilu."
                      onOpenPersonalization={onOpenPersonalization}
                    />
                  </div>
                )
              ) : (
                <>
              {/* Jeœli trwa aktywna sesja powtórki/nauki fiszek, renderujemy interaktywny odtwarzacz */}
              {activeStudyCards || activeStudyDeckId ? (
                <div className="animate-fadeIn">
                  <div className="mb-4">
                    <button
                      onClick={() => {
                        setActiveStudyCards(null);
                        setActiveStudyDeckId(null);
                      }}
                      className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-full smoked-liquid-glass hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-slate-200 hover:text-white transition-all active:scale-95 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Powrót do bazy fiszek</span>
                    </button>
                  </div>
                  <InteractiveFlashcardPlayer
                    key={activeStudyDeckId || activeStudyTitle || 'flashcard-player'}
                    deckId={activeStudyDeckId || undefined}
                    initialCards={activeStudyCards || undefined}
                    title={activeStudyTitle || 'Sesja nauki fiszek'}
                    onClose={() => {
                      setActiveStudyCards(null);
                      setActiveStudyDeckId(null);
                    }}
                    onDeckUpdated={() => {
                      React.startTransition(() => {
                        setAllCards(ecosystemService.getAllCards());
                        setDecks(ecosystemService.getDecks());
                      });
                    }}
                  />
                </div>
              ) : (
                <>
                  {/* Nagłówek sekcji z nawigacją okruszkową (Breadcrumbs) i głównymi akcjami */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
                    <div>
                      <div className="flex items-center space-x-2 text-xs text-slate-400 mb-1">
                        <button
                          onClick={() => {
                            setCurrentNavCategoryId(null);
                            setCurrentNavTopicName(null);
                          }}
                          className={`hover:text-purple-300 transition-colors font-semibold ${
                            !currentNavCategoryId ? 'text-purple-300' : 'text-slate-400'
                          }`}
                        >
                          Kategorie
                        </button>
                        {currentNavCategoryId && (
                          <>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                            <button
                              onClick={() => setCurrentNavTopicName(null)}
                              className={`hover:text-purple-300 transition-colors font-semibold cursor-pointer ${
                                !currentNavTopicName ? 'text-slate-200' : 'text-slate-400'
                              }`}
                            >
                              {categories.find((c) => c.id === currentNavCategoryId)?.name || 'Kategoria'}
                            </button>
                            {!currentNavTopicName && (
                              <>
                                <ChevronRight className="w-3.5 h-3.5 text-purple-400/70" />
                                <span className="text-purple-300 font-semibold">Tematy</span>
                              </>
                            )}
                          </>
                        )}
                        {currentNavTopicName && (
                          <>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                            <span className="text-purple-300 font-semibold">{currentNavTopicName}</span>
                          </>
                        )}
                      </div>

                      <h2 className="text-xl font-bold text-white flex items-center space-x-2">
                        <Layers className="w-5 h-5 text-purple-400" />
                        <span>
                          {currentNavTopicName
                            ? currentNavTopicName
                            : currentNavCategoryId
                            ? categories.find((c) => c.id === currentNavCategoryId)?.name
                            : 'Fiszki i Baza Pojęć'}
                        </span>
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Hierarchiczna organizacja w kategorie i tematy oraz powtórki Spaced Repetition.
                      </p>
                    </div>

                    {/* Horyzontalna, zwięzła grupa przycisków akcji (Stage 3.5) */}
                    <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                      <button
                        type="button"
                        onClick={() => setIsFlashcardConfigOpen(true)}
                        className="flex items-center space-x-2 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full smoked-liquid-glass bg-purple-500/20 hover:bg-purple-500/35 text-xs font-semibold text-purple-100 hover:text-white border border-purple-400/40 hover:border-purple-300/70 shadow-[inset_0_1px_1px_rgba(255,255,255,0.32),0_8px_24px_-4px_rgba(147,51,234,0.35)] backdrop-blur-2xl transition-all duration-200 active:scale-95 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-purple-300 drop-shadow-[0_0_6px_rgba(168,85,247,0.5)]" />
                        <span>Nowy zestaw AI</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsAddingCardModal(true)}
                        className="flex items-center space-x-2 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full smoked-liquid-glass bg-purple-500/15 hover:bg-purple-500/25 border border-purple-400/35 hover:border-purple-300/60 text-xs font-semibold text-purple-200 hover:text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.24),0_4px_16px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 active:scale-95 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Dodaj fiszkę</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('pop');
                          setIsCreatingGoalModalOpen(true);
                        }}
                        className="flex items-center space-x-2 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full smoked-liquid-glass bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 hover:border-white/30 text-xs font-semibold text-slate-200 hover:text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.2),0_4px_16px_rgba(0,0,0,0.2)] backdrop-blur-2xl transition-all duration-200 active:scale-95 cursor-pointer"
                      >
                        <Target className="w-3.5 h-3.5 text-indigo-300" />
                        <span>Utwórz cel</span>
                      </button>

                      {!currentNavCategoryId && flashcardTab === 'hierarchy' && (
                        <button
                          type="button"
                          onClick={() => setIsCreatingCat(true)}
                          className="flex items-center space-x-2 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.15] border border-white/20 hover:border-white/35 text-xs font-semibold text-slate-100 hover:text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.24),0_4px_16px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 active:scale-95 cursor-pointer"
                        >
                          <FolderPlus className="w-3.5 h-3.5 text-purple-300" />
                          <span>Nowa kategoria</span>
                        </button>
                      )}

                      {currentNavCategoryId && !currentNavTopicName && flashcardTab === 'hierarchy' && (
                        <button
                          type="button"
                          onClick={() => setIsCreatingTopic(true)}
                          className="flex items-center space-x-2 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.15] border border-white/20 hover:border-white/35 text-xs font-semibold text-slate-100 hover:text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.24),0_4px_16px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 active:scale-95 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 text-purple-300" />
                          <span>Nowy temat</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Przełącznik zakładek w module Fiszek: FloatingCapsuleNav z animowanymi ikonami */}
                  <div className="flex justify-center w-full my-1 px-1">
                    <FloatingCapsuleNav<'hierarchy' | 'all' | 'goals'>
                      borderless={false}
                      size="md"
                      layoutId="learning-flashcards-subnav-pill"
                      items={[
                        {
                          id: 'hierarchy',
                          label: 'Kategorie i Tematy',
                          icon: (isActive, isHovered) => <AnimatedFolderIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />,
                          badge: categories.length
                        },
                        {
                          id: 'all',
                          label: 'Wszystkie Talie',
                          icon: (isActive, isHovered) => <FallingCardsIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />,
                          badge: decks.length
                        },
                        {
                          id: 'goals',
                          label: 'Cele w Fiszkach',
                          icon: (isActive, isHovered) => <AnimatedTargetCheckIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />,
                          badge: goals.length
                        }
                      ]}
                      activeId={flashcardTab}
                      onChange={(tab) => setFlashcardTab(tab)}
                    />
                  </div>

                  {flashcardTab === 'hierarchy' && (
                    <>
                      {/* Kapsułkowy selektor kategorii Fiszek (Stage 2: Liquid Glass capsules) */}
                      {categories.length > 0 && (() => {
                        const categoryPillItems = [
                          {
                            id: null as string | null,
                            label: 'Wszystkie',
                            badge: categories.length,
                            isCategory: false
                          },
                          ...categories.map((cat) => ({
                            id: cat.id as string | null,
                            label: cat.name,
                            badge: ecosystemService.getCardsByCategory(cat.id).length,
                            isCategory: true
                          }))
                        ];

                        return (
                          <div
                            role="group"
                            aria-label="Wybór kategorii fiszek"
                            className="flex flex-wrap items-center justify-center sm:justify-start gap-2 py-1"
                          >
                            {categoryPillItems.map((pill) => {
                              const isSelected = currentNavCategoryId === pill.id;
                              return (
                                <button
                                  key={pill.id || '__all_categories'}
                                  type="button"
                                  aria-pressed={isSelected}
                                  data-selected={isSelected}
                                  onClick={() => {
                                    if (!isSelected) {
                                      soundEffects.play('nav');
                                    }
                                    setCurrentNavCategoryId(pill.id);
                                    setCurrentNavTopicName(null);
                                  }}
                                  className={`inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-1.5 sm:py-2 rounded-full text-xs font-semibold tracking-tight backdrop-blur-[20px] transition-all duration-200 active:scale-95 cursor-pointer select-none ${
                                    isSelected
                                      ? 'option-glass-selected text-white border border-purple-400/55 shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_4px_16px_rgba(147,51,234,0.22)]'
                                      : 'smoked-liquid-glass bg-white/[0.05] hover:bg-white/[0.11] text-slate-300 hover:text-white border border-white/12 hover:border-purple-400/35'
                                  }`}
                                >
                                  {pill.isCategory ? (
                                    <Folder className="w-3.5 h-3.5 shrink-0 opacity-85" />
                                  ) : (
                                    <Layers className="w-3.5 h-3.5 shrink-0 opacity-85" />
                                  )}
                                  <span className={pill.isCategory ? 'truncate max-w-[180px] sm:max-w-[220px]' : ''}>
                                    {pill.label}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                                      isSelected ? 'bg-white/20 text-white' : 'bg-white/[0.08] text-slate-400'
                                    }`}
                                  >
                                    {pill.badge}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })()}

                      {/* ========================================================
                          POZIOM 1: LISTA KATEGORII (gdy currentNavCategoryId === null)
                         ======================================================== */}
                  {!currentNavCategoryId && (
                    <div className="space-y-4">
                      {categories.length === 0 ? (
                        <div className="p-8 sm:p-12 rounded-3xl smoked-liquid-glass border border-white/12 text-center space-y-4 max-w-lg mx-auto shadow-xl">
                          <div className="w-14 h-14 rounded-2xl bg-purple-500/15 border border-purple-400/30 flex items-center justify-center mx-auto text-purple-300 shadow-[inset_0_1px_1px_rgba(255,255,255,0.2)]">
                            <Layers className="w-7 h-7" />
                          </div>
                          <div className="space-y-1">
                            <h3 className="text-base font-bold text-white">Nie masz jeszcze żadnych kategorii fiszek</h3>
                            <p className="text-xs text-slate-400 leading-relaxed">
                              Stwórz własną kategorię dla przedmiotów (np. Biologia, Matematyka, Angielski) lub pozwól AI automatycznie przygotować pierwszy zestaw fiszek.
                            </p>
                          </div>
                          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                            <button
                              onClick={() => setIsCreatingCat(true)}
                              className="w-full sm:w-auto px-5 py-2.5 rounded-full smoked-liquid-glass bg-purple-600/80 hover:bg-purple-500 text-white text-xs font-bold flex items-center justify-center space-x-2 shadow-lg shadow-purple-950/40 border border-purple-400/35 backdrop-blur-xl transition-all active:scale-95 cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                              <span>Utwórz pierwszą kategorię</span>
                            </button>
                            <button
                              onClick={() => setIsFlashcardConfigOpen(true)}
                              className="w-full sm:w-auto px-5 py-2.5 rounded-full smoked-liquid-glass border border-purple-400/35 bg-purple-500/15 hover:bg-purple-500/25 text-purple-200 hover:text-white text-xs font-bold flex items-center justify-center space-x-2 backdrop-blur-xl shadow-lg transition-all active:scale-95 cursor-pointer"
                            >
                              <Sparkles className="w-4 h-4" />
                              <span>Generuj fiszki z AI</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          {categories.map((cat) => {
                            const catCards = ecosystemService.getCardsByCategory(cat.id);
                            const catStats = computeFlashcardReviewStats(catCards);
                            const masteredInCat = catStats.mastered;
                            const reviewInCat = catStats.toReview;

                            return (
                              <div
                                key={cat.id}
                                onClick={() => setCurrentNavCategoryId(cat.id)}
                                className="p-5 rounded-3xl smoked-liquid-glass border border-white/12 hover:border-purple-400/45 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.3)] transition-colors duration-200 flex flex-col justify-between space-y-4 cursor-pointer"
                              >
                                <div className="space-y-2">
                                  <div className="flex items-start justify-between">
                                    <div>
                                      <h3 className="text-sm font-bold text-white hover:text-purple-300 transition-colors flex items-center space-x-1.5">
                                        <Folder className="w-4 h-4 text-purple-400 flex-shrink-0" />
                                        <span>{cat.name}</span>
                                      </h3>
                                      <span className="text-[11px] text-slate-400 mt-0.5 block">
                                        {cat.topics.length} {cat.topics.length === 1 ? 'temat' : 'tematów'} • {catCards.length} {catCards.length === 1 ? 'fiszka' : 'fiszek'}
                                      </span>
                                    </div>

                                    <div className="flex items-center space-x-1">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setRenamingCat(cat);
                                          setRenameCatName(cat.name);
                                        }}
                                        className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-all hover:scale-110 cursor-pointer"
                                        title="Zmień nazwę"
                                      >
                                        <Edit2 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setDeletingCat(cat);
                                        }}
                                        className="group/trash p-1.5 rounded-full text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-all hover:scale-110 cursor-pointer"
                                        title="Usuń kategorię"
                                      >
                                        <AnimatedTrashIcon className="w-3.5 h-3.5 text-slate-400 group-hover/trash:text-rose-400" />
                                      </button>
                                    </div>
                                  </div>

                                  {catCards.length > 0 && (
                                    <div className="space-y-1.5 pt-1">
                                      <div className="flex justify-between text-[10px] text-slate-400">
                                        <span>Postęp opanowania:</span>
                                        <span className="font-semibold text-slate-300">
                                          {Math.round((masteredInCat / catCards.length) * 100)}%
                                        </span>
                                      </div>
                                      <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden flex">
                                        <div
                                          className="bg-emerald-500 transition-all duration-300"
                                          style={{ width: `${(masteredInCat / catCards.length) * 100}%` }}
                                        />
                                        <div
                                          className="bg-amber-500/70 transition-all duration-300"
                                          style={{ width: `${(reviewInCat / catCards.length) * 100}%` }}
                                        />
                                      </div>
                                      <div className="flex justify-between text-[10px]">
                                        <span className="text-emerald-400">Opanowane: {masteredInCat}</span>
                                        <span className="text-amber-400">Do powtórki: {reviewInCat}</span>
                                      </div>
                                    </div>
                                  )}
                                </div>

                                <div className="pt-2">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleStartCategoryStudy(cat.id);
                                    }}
                                    disabled={catCards.length === 0}
                                    className="w-full py-2.5 px-4 rounded-full smoked-liquid-glass bg-purple-500/25 hover:bg-purple-500/40 disabled:opacity-30 text-xs font-semibold text-purple-100 hover:text-white transition-all flex items-center justify-center space-x-1.5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.25),0_4px_14px_rgba(147,51,234,0.25)] border border-purple-400/40 active:scale-95 cursor-pointer"
                                  >
                                    <Play className="w-3 h-3 fill-current" />
                                    <span>Rozpocznij naukę ({catCards.length})</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* ========================================================
                      POZIOM 2: TEMATY W WYBRANEJ KATEGORII (currentNavCategoryId !== null && currentNavTopicName === null)
                     ======================================================== */}
                  {currentNavCategoryId && !currentNavTopicName && (() => {
                    const currentCategory = categories.find((c) => c.id === currentNavCategoryId);
                    if (!currentCategory) return null;

                    const catCards = ecosystemService.getCardsByCategory(currentCategory.id);
                    const unassignedCards = catCards.filter((c) => !c.topic);

                    return (
                      <div className="space-y-6">
                        {/* Pasek akcji kategorii w kształcie kapsułki Liquid Glass */}
                        <div className="px-4 sm:px-6 py-3 sm:py-3.5 rounded-full smoked-liquid-glass border border-white/14 shadow-[inset_0_1px_1px_rgba(255,255,255,0.16),0_10px_28px_rgba(0,0,0,0.32)] flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                          <div className="flex items-center space-x-3 min-w-0">
                            <div className="w-10 h-10 rounded-full bg-purple-500/15 text-purple-300 border border-purple-400/30 flex items-center justify-center shrink-0">
                              <Folder className="w-4 h-4 sm:w-5 sm:h-5" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-medium flex-wrap">
                                <span>Kategoria</span>
                                <ChevronRight className="w-3 h-3 text-purple-400 shrink-0" />
                                <span className="text-purple-300 font-semibold">Tematy</span>
                              </div>
                              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2 flex-wrap">
                                <span className="truncate">{currentCategory.name}</span>
                                <span className="px-2.5 py-0.5 rounded-full bg-white/[0.07] border border-white/12 text-[11px] font-semibold text-slate-200 shrink-0">
                                  {catCards.length} {catCards.length === 1 ? 'fiszka' : 'fiszek'}
                                </span>
                              </h3>
                            </div>
                          </div>

                          <div className="flex items-center space-x-2 shrink-0 ml-auto">
                            <button
                              onClick={() => handleStartCategoryStudy(currentCategory.id)}
                              disabled={catCards.length === 0}
                              className="px-4 sm:px-5 py-2 sm:py-2.5 smoked-liquid-glass bg-purple-500/25 hover:bg-purple-500/40 disabled:opacity-40 text-purple-100 hover:text-white rounded-full text-xs font-bold shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_6px_18px_rgba(147,51,234,0.3)] border border-purple-400/40 backdrop-blur-xl transition-all flex items-center space-x-2 active:scale-95 cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              <span>Rozpocznij naukę ({catCards.length})</span>
                            </button>
                          </div>
                        </div>

                        {/* Lista tematów */}
                        {currentCategory.topics.length === 0 && unassignedCards.length === 0 ? (
                          <div className="p-8 rounded-3xl smoked-liquid-glass border border-white/12 text-center space-y-3 max-w-md mx-auto">
                            <FolderPlus className="w-8 h-8 text-slate-500 mx-auto" />
                            <h4 className="text-sm font-bold text-white">Brak tematów w kategorii {currentCategory.name}</h4>
                            <p className="text-xs text-slate-400">
                              Podziel materiał na tematy, aby uczyć się mniejszymi partiami, lub dodaj fiszki bezpośrednio.
                            </p>
                            <div className="flex items-center justify-center gap-2 pt-1">
                              <button
                                onClick={() => setIsCreatingTopic(true)}
                                className="px-4 py-2 rounded-full smoked-liquid-glass bg-purple-500/25 hover:bg-purple-500/40 text-purple-100 hover:text-white text-xs font-bold shadow-md border border-purple-400/35 transition-all active:scale-95 cursor-pointer"
                              >
                                + Utwórz temat
                              </button>
                              <button
                                onClick={() => setIsAddingCardModal(true)}
                                className="px-4 py-2 rounded-full smoked-liquid-glass border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 hover:text-white text-xs font-semibold backdrop-blur-md transition-all active:scale-95 cursor-pointer"
                              >
                                + Dodaj fiszkę
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                            {currentCategory.topics.map((topicName) => {
                              const topicCards = ecosystemService.getCardsByTopic(currentCategory.id, topicName);
                              const topicStats = computeFlashcardReviewStats(topicCards);

                              return (
                                <div
                                  key={topicName}
                                  className="p-4 rounded-3xl smoked-liquid-glass border border-white/12 hover:border-purple-400/45 transition-colors duration-200 flex flex-col justify-between group space-y-3"
                                >
                                  <div>
                                    <div className="flex items-start justify-between">
                                      <div
                                        onClick={() => setCurrentNavTopicName(topicName)}
                                        className="cursor-pointer"
                                      >
                                        <h4 className="text-sm font-semibold text-white group-hover:text-purple-300 transition-colors">
                                          {topicName}
                                        </h4>
                                        <span className="text-[11px] text-slate-400">
                                          {topicStats.total} {topicStats.total === 1 ? 'fiszka' : 'fiszek'}
                                        </span>
                                      </div>

                                      <div className="flex items-center space-x-1">
                                        <button
                                          onClick={() => {
                                            setRenamingTopic({ catId: currentCategory.id, oldName: topicName });
                                            setRenameTopicName(topicName);
                                          }}
                                          className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-all hover:scale-110 cursor-pointer"
                                          title="Zmień nazwę tematu"
                                        >
                                          <Edit2 className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          onClick={() => setDeletingTopic({ catId: currentCategory.id, topicName })}
                                          className="group/trash p-1.5 rounded-full text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-all hover:scale-110 cursor-pointer"
                                          title="Usuń temat"
                                        >
                                          <AnimatedTrashIcon className="w-3.5 h-3.5 text-slate-400 group-hover/trash:text-rose-400" />
                                        </button>
                                      </div>
                                    </div>

                                    <div className="space-y-1.5 pt-2.5">
                                      <div className="flex justify-between text-[10px] text-slate-400">
                                        <span>Postęp opanowania:</span>
                                        <span className="font-semibold text-slate-300">
                                          {topicStats.progressPercent}%
                                        </span>
                                      </div>
                                      <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden flex">
                                        {topicStats.total > 0 && (
                                          <>
                                            <div
                                              className="bg-emerald-500 transition-all duration-300"
                                              style={{ width: `${(topicStats.mastered / topicStats.total) * 100}%` }}
                                            />
                                            <div
                                              className="bg-amber-500/70 transition-all duration-300"
                                              style={{ width: `${(topicStats.toReview / topicStats.total) * 100}%` }}
                                            />
                                          </>
                                        )}
                                      </div>
                                      <div className="flex justify-between items-center text-[10px] pt-0.5">
                                        <span className="text-emerald-400 font-medium">Opanowane: {topicStats.mastered}</span>
                                        <span className="text-amber-400 font-medium">Do powtórki: {topicStats.toReview}</span>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 pt-2">
                                    <button
                                      onClick={() => setCurrentNavTopicName(topicName)}
                                      className="flex-1 py-2 px-3 rounded-full smoked-liquid-glass border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 hover:text-white flex items-center justify-center space-x-1 transition-all active:scale-95 cursor-pointer whitespace-nowrap"
                                    >
                                      <span>Fiszki</span>
                                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                                    </button>

                                    <button
                                      onClick={() => handleStartTopicStudy(currentCategory.id, topicName)}
                                      disabled={topicCards.length === 0}
                                      className="py-2 px-3.5 rounded-full smoked-liquid-glass bg-purple-500/25 hover:bg-purple-500/40 disabled:opacity-30 text-purple-100 hover:text-white text-xs font-semibold flex items-center space-x-1.5 shadow-sm border border-purple-400/40 transition-all active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      <Play className="w-3 h-3 fill-current shrink-0" />
                                      <span>Rozpocznij naukę</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Karty bezpośrednie w kategorii bez tematu */}
                        {unassignedCards.length > 0 && (
                          <div className="space-y-3 pt-4 border-t border-white/10">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                Ogólne fiszki w kategorii ({unassignedCards.length}):
                              </span>
                              <button
                                onClick={() => handleStartTopicStudy(currentCategory.id, undefined)}
                                className="px-4 py-1.5 rounded-full smoked-liquid-glass bg-purple-500/25 hover:bg-purple-500/40 border border-purple-400/40 text-purple-100 hover:text-white text-xs font-semibold flex items-center space-x-1.5 transition-all active:scale-95 cursor-pointer"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                <span>Rozpocznij naukę ogólnych</span>
                              </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              {unassignedCards.map((card) => (
                                <div
                                  key={card.id}
                                  className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 text-xs space-y-1.5 flex flex-col justify-between"
                                >
                                  <div>
                                    <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                                      <span
                                        className={`px-2 py-0.5 rounded-full font-semibold ${
                                          card.status === 'mastered'
                                            ? 'bg-emerald-500/20 text-emerald-300'
                                            : card.wrongCount > 0
                                            ? 'bg-amber-500/20 text-amber-300'
                                            : 'bg-white/[0.08] text-slate-300'
                                        }`}
                                      >
                                        {card.status === 'mastered'
                                          ? 'Opanowana'
                                          : card.wrongCount > 0
                                          ? 'Do powtórki'
                                          : 'Nowa'}
                                      </span>
                                      <button
                                        onClick={() => handleDeleteCard(card.id)}
                                        className="text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                    <p className="font-semibold text-white">{card.front}</p>
                                    <p className="text-slate-400 text-[11px] pt-1 border-t border-white/10 mt-1">
                                      {card.back}
                                    </p>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* ========================================================
                      POZIOM 3: FISZKI W WYBRANYM TEMACIE (currentNavTopicName !== null)
                     ======================================================== */}
                  {currentNavCategoryId && currentNavTopicName && (() => {
                    const currentCategory = categories.find((c) => c.id === currentNavCategoryId);
                    const topicCards = currentCategory
                      ? ecosystemService.getCardsByTopic(currentCategory.id, currentNavTopicName)
                      : [];
                    const topicHeaderStats = computeFlashcardReviewStats(topicCards);

                    return (
                      <div className="space-y-4">
                        <div className="px-4 sm:px-6 py-3.5 rounded-full smoked-liquid-glass border border-white/14 shadow-[inset_0_1px_1px_rgba(255,255,255,0.16),0_10px_28px_rgba(0,0,0,0.32)] flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 font-medium">
                              <span>{currentCategory?.name}</span>
                              <ChevronRight className="w-3 h-3 text-purple-400" />
                              <span className="text-purple-300 font-semibold">Temat</span>
                            </span>
                            <h3 className="text-sm sm:text-base font-bold text-white flex items-center flex-wrap gap-2">
                              <span>{currentNavTopicName}</span>
                              <span className="text-xs font-normal text-slate-400">
                                ({topicHeaderStats.total} {topicHeaderStats.total === 1 ? 'fiszka' : 'fiszek'})
                              </span>
                            </h3>
                            <div className="flex items-center flex-wrap gap-2 text-[10px] pt-0.5">
                              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 font-medium">
                                Opanowane: {topicHeaderStats.mastered}
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 font-medium">
                                Do powtórki: {topicHeaderStats.toReview}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center space-x-2 shrink-0 ml-auto">
                            <button
                              onClick={() => handleStartTopicStudy(currentCategory!.id, currentNavTopicName)}
                              disabled={topicCards.length === 0}
                              className="px-5 py-2.5 smoked-liquid-glass bg-purple-500/25 hover:bg-purple-500/40 disabled:opacity-40 text-purple-100 hover:text-white rounded-full text-xs font-bold shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_6px_18px_rgba(147,51,234,0.3)] border border-purple-400/40 backdrop-blur-xl transition-all flex items-center space-x-2 active:scale-95 cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              <span>Rozpocznij naukę ({topicCards.length})</span>
                            </button>
                          </div>
                        </div>

                        {topicCards.length === 0 ? (
                          <div className="p-8 rounded-3xl smoked-liquid-glass border border-white/12 text-center space-y-3 max-w-sm mx-auto">
                            <Layers className="w-8 h-8 text-slate-500 mx-auto" />
                            <h4 className="text-sm font-bold text-white">Brak fiszek w tym temacie</h4>
                            <p className="text-xs text-slate-400">
                              Dodaj pierwszą fiszkę manualnie lub wygeneruj pytania za pomocą AI.
                            </p>
                            <button
                              onClick={() => setIsAddingCardModal(true)}
                              className="px-5 py-2.5 smoked-liquid-glass bg-purple-500/25 hover:bg-purple-500/40 text-purple-100 hover:text-white text-xs font-bold rounded-full shadow-lg border border-purple-400/40 backdrop-blur-xl transition-all active:scale-95 cursor-pointer"
                            >
                              + Dodaj fiszkę
                            </button>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {topicCards.map((card) => (
                              <div
                                key={card.id}
                                className="p-4 rounded-3xl smoked-liquid-glass border border-white/12 hover:border-purple-400/45 transition-colors duration-200 space-y-2.5 flex flex-col justify-between"
                              >
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between text-[10px]">
                                    <span
                                      className={`px-2 py-0.5 rounded-full font-semibold ${
                                        card.status === 'mastered'
                                          ? 'bg-emerald-500/20 text-emerald-300'
                                          : card.wrongCount > 0
                                          ? 'bg-amber-500/20 text-amber-300'
                                          : 'bg-white/[0.08] text-slate-300'
                                      }`}
                                    >
                                      {card.status === 'mastered'
                                        ? 'Opanowana'
                                        : card.wrongCount > 0
                                        ? `Do powtórki (błędów: ${card.wrongCount})`
                                        : 'Nowa'}
                                    </span>

                                    <button
                                      onClick={() => handleDeleteCard(card.id)}
                                      className="group/trash text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                                      title="Usuń fiszkę"
                                    >
                                      <AnimatedTrashIcon className="w-3.5 h-3.5 group-hover/trash:text-rose-400" />
                                    </button>
                                  </div>

                                  <div>
                                    <span className="text-[10px] text-slate-500 uppercase tracking-wider block">
                                      Pytanie / Pojęcie:
                                    </span>
                                    <p className="text-xs font-semibold text-white">{card.front}</p>
                                  </div>

                                  <div className="pt-1.5">
                                    <span className="text-[10px] text-slate-500 uppercase tracking-wider block">
                                      Odpowiedź:
                                    </span>
                                    <p className="text-xs text-purple-200">{card.back}</p>
                                  </div>

                                  {card.explanation && (
                                    <p className="text-[11px] text-slate-400 bg-white/[0.04] p-2 rounded-xl border border-white/10">
                                      💡 {card.explanation}
                                    </p>
                                  )}
                                </div>

                                <div className="text-[10px] text-slate-500 pt-1 flex items-center justify-between">
                                  <span>Powtórzono: {card.reviewCount}x</span>
                                  {card.lastReviewed && (
                                    <span>{new Date(card.lastReviewed).toLocaleDateString()}</span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                    </>
                  )}

                  {/* ZAKŁADKA 2: WSZYSTKIE TALIE */}
                  {flashcardTab === 'all' && (
                    <div className="space-y-4">
                      {decks.length === 0 ? (
                        <div className="p-8 sm:p-12 rounded-3xl smoked-liquid-glass border border-white/12 text-center space-y-3 max-w-md mx-auto shadow-xl">
                          <Layers className="w-12 h-12 text-purple-400/50 mx-auto" />
                          <h3 className="text-sm font-bold text-white">Brak zapisanych talii fiszek</h3>
                          <p className="text-xs text-slate-400">
                            Utwórz nową talię za pomocą generatora AI lub stwórz kategorię i dodaj fiszki ręcznie.
                          </p>
                          <button
                            onClick={() => setIsFlashcardConfigOpen(true)}
                            className="px-5 py-2.5 rounded-full smoked-liquid-glass bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/40 text-xs font-semibold text-purple-100 hover:text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_6px_18px_rgba(147,51,234,0.3)] transition-all active:scale-95 cursor-pointer"
                          >
                            Generuj zestaw AI
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          {decks.map((deck) => {
                            const deckStats = computeFlashcardReviewStats(deck.cards || []);
                            const total = deckStats.total;
                            const mastered = deckStats.mastered;
                            const repeat = deckStats.toReview;
                            const isAllMastered = total > 0 && mastered === total;
                            const percent = isAllMastered ? 100 : deckStats.progressPercent;
                            const repeatPercent = total > 0 ? Math.round((repeat / total) * 100) : 0;

                            return (
                              <div
                                key={deck.id}
                                className={`p-5 rounded-3xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.3)] flex flex-col justify-between space-y-4 hover:border-purple-400/45 transition-colors duration-200 ${shrinkingDeckId === deck.id ? 'scale-x-0 scale-y-50 opacity-0 max-h-0 my-0 py-0 overflow-hidden' : ''}`}
                              >
                                <div className="space-y-2.5">
                                  <div className="flex items-start justify-between">
                                    <div>
                                      <h4 className="text-sm font-bold text-white">{deck.title}</h4>
                                      <p className="text-[11px] text-slate-400 mt-0.5">
                                        {total} {total === 1 ? 'fiszka' : 'fiszek'} • Utworzono: {new Date(deck.createdAt).toLocaleDateString()}
                                      </p>
                                    </div>
                                    {isAllMastered && (
                                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10px] font-bold flex items-center gap-1 shadow-sm">
                                        <Check className="w-3 h-3 text-emerald-400" />
                                        100%
                                      </span>
                                    )}
                                  </div>

                                  <div className="space-y-1.5 pt-1">
                                    <div className="flex justify-between items-center text-[10px]">
                                      <span className="text-slate-400">Postęp opanowania:</span>
                                      <span className={isAllMastered ? 'text-emerald-300 font-bold' : 'text-slate-300 font-semibold'}>
                                        {mastered} / {total} ({percent}%)
                                      </span>
                                    </div>
                                    <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden flex">
                                      <div
                                        className={`h-full rounded-full transition-all duration-300 ${isAllMastered ? 'bg-gradient-to-r from-emerald-400 to-teal-300 shadow-[0_0_8px_rgba(52,211,153,0.5)] w-full' : 'bg-emerald-500'}`}
                                        style={{ width: `${percent}%` }}
                                      />
                                      {!isAllMastered && repeatPercent > 0 && (
                                        <div
                                          className="h-full bg-amber-500/70 transition-all duration-300"
                                          style={{ width: `${repeatPercent}%` }}
                                        />
                                      )}
                                    </div>
                                    <div className="flex justify-between text-[10px] pt-0.5">
                                      <span className="text-emerald-400">Opanowane: {mastered}</span>
                                      <span className="text-amber-400">Do powtórki: {repeat}</span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center space-x-2 pt-2">
                                  <button
                                    onClick={() => {
                                      setActiveStudyDeckId(deck.id);
                                      setActiveStudyCards(deck.cards);
                                      setActiveStudyTitle(deck.title);
                                    }}
                                    disabled={total === 0}
                                    className="flex-1 py-2.5 px-4 rounded-full smoked-liquid-glass bg-purple-500/20 hover:bg-purple-500/35 disabled:opacity-30 border border-purple-400/40 hover:border-purple-300/70 text-purple-100 hover:text-white text-xs font-semibold flex items-center justify-center space-x-2 shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_6px_18px_rgba(147,51,234,0.25)] transition-all duration-200 active:scale-95 cursor-pointer"
                                  >
                                    <Play className="w-3.5 h-3.5 fill-current text-purple-300" />
                                    <span>Rozpocznij naukę</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDeletingDeck(deck);
                                    }}
                                    className="group/trash w-9 h-9 rounded-full smoked-liquid-glass bg-white/[0.05] hover:bg-rose-500/20 border border-white/12 hover:border-rose-400/40 text-slate-400 hover:text-rose-300 flex items-center justify-center transition-all duration-200 hover:scale-110 active:scale-95 cursor-pointer shrink-0"
                                    title="Usuń talię"
                                    aria-label="Usuń talię"
                                  >
                                    <AnimatedTrashIcon className="w-3.5 h-3.5 text-slate-400 group-hover/trash:text-rose-300" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* ZAKŁADKA 3: CELE W FISZKACH */}
                  {flashcardTab === 'goals' && (
                    <div className="space-y-4">
                      {goals.length === 0 ? (
                        <div className="p-8 sm:p-12 rounded-3xl smoked-liquid-glass border border-white/12 text-center space-y-3 max-w-md mx-auto shadow-xl">
                          <CheckCircle2 className="w-12 h-12 text-purple-400/50 mx-auto" />
                          <h3 className="text-sm font-bold text-white">Brak aktywnych celów</h3>
                          <p className="text-xs text-slate-400">
                            Zdefiniuj cele w zakładce „Cele”, aby powiązać z nimi swoje powtórki fiszek i mierzyć postęp.
                          </p>
                          <button
                            onClick={() => handleSubSectionChangeWithHistory('cele')}
                            className="px-5 py-2.5 rounded-full smoked-liquid-glass bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/40 text-xs font-semibold text-purple-100 hover:text-white transition-all active:scale-95 shadow cursor-pointer"
                          >
                            Przejdź do Celów
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {goals.map((goal) => {
                            const urgency = goalService.getDeadlineStatus(goal.targetDate);
                            const goalTopics = (goal.topics || []).map((t) => t.toLowerCase());
                            const goalSubject = (goal.subject || '').toLowerCase();

                            // Powiązane fiszki
                            const relatedCards = allCards.filter((c) => {
                              const cTop = (c.topic || '').toLowerCase();
                              if (goalTopics.some((t) => cTop.includes(t) || t.includes(cTop))) return true;
                              if (goalSubject && cTop.includes(goalSubject)) return true;
                              return false;
                            });
                            const mastered = relatedCards.filter((c) => c.status === 'mastered').length;
                            const masteryPercent = relatedCards.length > 0 ? Math.round((mastered / relatedCards.length) * 100) : 0;

                            return (
                              <div
                                key={goal.id}
                                className="p-5 sm:p-6 rounded-3xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.3)] flex flex-col justify-between space-y-4 hover:border-purple-400/45 transition-colors duration-200"
                              >
                                <div className="space-y-3">
                                  <div className="flex items-start justify-between gap-2">
                                    <div>
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-purple-500/20 text-purple-300 border border-purple-400/30">
                                          {goal.category}
                                        </span>
                                        {goal.subject && (
                                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.06] border border-white/10 text-slate-300">
                                            {goal.subject}
                                          </span>
                                        )}
                                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${urgency.accentClass}`}>
                                          {urgency.label}
                                        </span>
                                      </div>
                                      <h4 className="text-base font-bold text-white mt-2">{goal.title}</h4>
                                      {goal.description && (
                                        <p className="text-xs text-slate-300/90 mt-1 line-clamp-2 leading-relaxed">{goal.description}</p>
                                      )}
                                    </div>
                                  </div>

                                  {/* Tematy celu */}
                                  {goal.topics && goal.topics.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                      {goal.topics.map((t, idx) => (
                                        <span key={idx} className="px-2.5 py-0.5 rounded-full bg-purple-500/15 border border-purple-400/30 text-[10px] text-purple-200 font-medium">
                                          #{t}
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  {/* Metryki opanowania fiszek dla tego celu */}
                                  <div className="space-y-1.5 p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 shadow-[inset_0_1px_1px_rgba(255,255,255,0.08)]">
                                    <div className="flex items-center justify-between text-xs">
                                      <span className="text-slate-300">Opanowanie fiszek do celu:</span>
                                      <span className="font-bold text-purple-300">
                                        {mastered} / {relatedCards.length} ({masteryPercent}%)
                                      </span>
                                    </div>
                                    <div className="w-full h-2 rounded-full bg-white/[0.08] overflow-hidden">
                                      <div
                                        className="h-full bg-gradient-to-r from-purple-500 to-indigo-400 rounded-full transition-all duration-300"
                                        style={{ width: `${masteryPercent}%` }}
                                      />
                                    </div>
                                  </div>
                                </div>

                                {/* Akcje pod celem */}
                                <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-white/10">
                                  {relatedCards.length > 0 ? (
                                    <button
                                      onClick={() => {
                                        setActiveStudyCards(relatedCards);
                                        setActiveStudyTitle(`Fiszki: ${goal.title}`);
                                      }}
                                      className="flex-1 px-4 py-2.5 rounded-full smoked-liquid-glass bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/40 text-purple-100 hover:text-white text-xs font-semibold flex items-center justify-center space-x-1.5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_6px_18px_rgba(147,51,234,0.25)] transition-all duration-200 active:scale-95 cursor-pointer"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5 text-purple-300" />
                                      <span>Powtórz fiszki ({relatedCards.length})</span>
                                    </button>
                                  ) : (
                                    <div className="text-[11px] text-slate-400 italic py-1 flex-1">
                                      Brak fiszek powiązanych z tym celem
                                    </div>
                                  )}

                                  <button
                                    onClick={() => {
                                      const topicPrefill = goal.topics?.[0] || goal.title;
                                      setFlashcardConfigPrefillTopic(topicPrefill);
                                      setFlashcardConfigPrefillGoalId(goal.id);
                                      setFlashcardConfigPrefillCategory(goal.subject || 'Ogólne');
                                      setIsFlashcardConfigOpen(true);
                                    }}
                                    className="px-4 py-2.5 rounded-full smoked-liquid-glass bg-white/[0.07] hover:bg-white/[0.14] border border-white/15 hover:border-purple-400/40 text-purple-200 hover:text-white text-xs font-semibold flex items-center space-x-1.5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_14px_rgba(0,0,0,0.25)] transition-all duration-200 active:scale-95 cursor-pointer"
                                  >
                                    <Sparkles className="w-3.5 h-3.5 text-purple-300" />
                                    <span>+ Stwórz zestaw fiszek</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
                </>
              )}
            </div>
          )}

          {/* ========================================================
              3. SUBSEKCJA: QUIZY (PRAWDZIWY INTERAKTYWNY EKOSYSTEM)
             ======================================================== */}
          {subSection === 'quizy' && (
            <div className="space-y-6 animate-fadeIn pb-12">
              {isLockedByMode ? (
                ephemeralQuiz ? (
                  <div className="animate-fadeIn">
                    <div className="mb-4">
                      <button
                        type="button"
                        onClick={() => setEphemeralQuiz(null)}
                        className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-full smoked-liquid-glass bg-white/[0.06] hover:bg-white/[0.14] border border-white/15 hover:border-white/30 text-xs font-semibold text-slate-200 hover:text-white transition-all active:scale-95 cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Powrót do Quizów</span>
                      </button>
                    </div>
                    <InteractiveQuizPlayer
                      key={ephemeralQuiz.id}
                      quizId={ephemeralQuiz.id}
                      initialQuiz={ephemeralQuiz}
                      ephemeral={true}
                      onClose={() => setEphemeralQuiz(null)}
                      onOpenConfig={(topic, subject, modifier) => {
                        setEphemeralQuiz(null);
                        setQuizConfigPrefillTopic(topic);
                        setQuizConfigPrefillSubject(subject);
                        setQuizConfigDiffModifier(modifier);
                        setIsQuizConfigOpen(true);
                      }}
                    />
                  </div>
                ) : (
                  <div className="space-y-6 animate-fadeIn">
                    <div className="rounded-3xl smoked-liquid-glass border border-cyan-400/25 bg-slate-900/45 backdrop-blur-2xl p-6 sm:p-7 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[10px] font-semibold text-cyan-200 uppercase tracking-wider">
                          <Sparkles className="w-3 h-3" />
                          <span>Sesja tymczasowa</span>
                        </div>
                        <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                          <HelpCircle className="w-5 h-5 text-cyan-400" />
                          <span>Quiz AI (tymczasowo)</span>
                        </h2>
                        <p className="text-xs text-slate-300 leading-relaxed max-w-xl">
                          W trybie bez personalizacji możesz wygenerować tymczasowy quiz z AI i rozwiązać go w bieżącej sesji — wyniki i historia nie zostaną zapisane.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('pop');
                          setQuizConfigPrefillTopic('');
                          setQuizConfigPrefillSubject(settings.tutorSettings?.subject || 'Matematyka');
                          setQuizConfigDiffModifier(undefined);
                          setIsQuizConfigOpen(true);
                        }}
                        className="shrink-0 liquid-glass-button-primary flex items-center justify-center space-x-2 px-5 py-2.5 rounded-full text-xs font-semibold text-white transition-all duration-200 cursor-pointer active:scale-95"
                      >
                        <Sparkles className="w-4 h-4 text-white/90" />
                        <span>Generuj quiz z AI</span>
                      </button>
                    </div>

                    <PersonalizationLockCard
                      compact={true}
                      title="Biblioteka quizów i wyniki wymagają personalizacji"
                      description="Zapisywanie quizów, kategorie i tematy, zakładki Aktywne i Ukończone oraz rejestrowanie wyników wymagają spersonalizowanego profilu."
                      onOpenPersonalization={onOpenPersonalization}
                    />
                  </div>
                )
              ) : (
                <>
              {/* Jeśli wybrany jest konkretny quiz do rozwiązania, renderujemy interaktywny odtwarzacz */}
              {activePlayingQuizId ? (
                <div className="animate-fadeIn">
                  <div className="mb-4">
                    <button
                      onClick={() => setActivePlayingQuizId(null)}
                      className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-full smoked-liquid-glass bg-white/[0.06] hover:bg-white/[0.14] border border-white/15 hover:border-white/30 text-xs font-semibold text-slate-200 hover:text-white transition-all active:scale-95 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Powrót do listy quizów</span>
                    </button>
                  </div>

                  <InteractiveQuizPlayer
                    key={activePlayingQuizId}
                    quizId={activePlayingQuizId}
                    onClose={() => setActivePlayingQuizId(null)}
                    onOpenFlashcardDeck={(deckId) => {
                      setActivePlayingQuizId(null);
                      handleSubSectionChangeWithHistory('fiszki');
                      setActiveStudyDeckId(deckId);
                      setActiveStudyCards(null);
                    }}
                    onOpenConfig={(topic, subject, modifier) => {
                      setActivePlayingQuizId(null);
                      setQuizConfigPrefillTopic(topic);
                      setQuizConfigPrefillSubject(subject);
                      setQuizConfigDiffModifier(modifier);
                      setIsQuizConfigOpen(true);
                    }}
                  />
                </div>
              ) : (
                <>
                  {/* Nagłówek sekcji z kompaktowym breadcrumbem (Stage 4.1) oraz wyważonymi akcjami Liquid Glass (Stage 4.7) */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
                    <div>
                      {/* Kompaktowa nawigacja okruszkowa (Stage 4.1): Kategorie → [Kategoria] → [Temat] */}
                      <div className="flex items-center space-x-2 text-xs text-slate-400 mb-1">
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentQuizCategory(null);
                            setCurrentQuizTopic(null);
                          }}
                          className={`hover:text-cyan-300 transition-colors font-semibold ${
                            !currentQuizCategory ? 'text-cyan-300' : 'text-slate-400'
                          }`}
                        >
                          Kategorie
                        </button>
                        {currentQuizCategory && (
                          <>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                            <button
                              type="button"
                              onClick={() => setCurrentQuizTopic(null)}
                              className={`hover:text-cyan-300 transition-colors font-semibold ${
                                !currentQuizTopic ? 'text-cyan-300' : 'text-slate-400'
                              }`}
                            >
                              {currentQuizCategory}
                            </button>
                          </>
                        )}
                        {currentQuizTopic && (
                          <>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                            <span className="text-cyan-300 font-semibold">{currentQuizTopic}</span>
                          </>
                        )}
                      </div>

                      <h2 className="text-xl font-bold text-white flex items-center space-x-2">
                        <HelpCircle className="w-5 h-5 text-cyan-400" />
                        <span>
                          {currentQuizTopic
                            ? currentQuizTopic
                            : currentQuizCategory
                            ? currentQuizCategory
                            : 'Quizy Sprawdzające'}
                        </span>
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Dynamiczna trudność, interaktywny timer, natychmiastowe wyjaśnienia AI i powtórka błędów.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap self-start sm:self-auto">
                      {quizSubTab === 'hierarchy' && !currentQuizCategory && (
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('pop');
                            setNewQuizCategoryName('');
                            setIsCreatingQuizCat(true);
                          }}
                          className="flex items-center space-x-2 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-slate-100 hover:text-white border border-white/20 hover:border-white/35 backdrop-blur-[24px] shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.22)] transition-all duration-200 cursor-pointer active:scale-95"
                        >
                          <FolderPlus className="w-3.5 h-3.5 text-slate-200" />
                          <span>Dodaj kategorię</span>
                        </button>
                      )}
                      {quizSubTab === 'hierarchy' && currentQuizCategory && !currentQuizTopic && (
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('pop');
                            setNewQuizTopicName('');
                            setIsCreatingQuizTopic(true);
                          }}
                          className="flex items-center space-x-2 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-slate-100 hover:text-white border border-white/20 hover:border-white/35 backdrop-blur-[24px] shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.22)] transition-all duration-200 cursor-pointer active:scale-95"
                        >
                          <FolderPlus className="w-3.5 h-3.5 text-cyan-300" />
                          <span>Dodaj temat</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('pop');
                          setIsCreatingGoalModalOpen(true);
                        }}
                        className="flex items-center space-x-2 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full smoked-liquid-glass bg-cyan-500/15 hover:bg-cyan-500/25 text-xs font-semibold text-cyan-200 hover:text-white border border-cyan-400/30 hover:border-cyan-300/50 backdrop-blur-[24px] shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.18)] transition-all duration-200 cursor-pointer active:scale-95"
                      >
                        <Target className="w-3.5 h-3.5 text-cyan-300" />
                        <span>Utwórz cel</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('pop');
                          setQuizConfigPrefillTopic(currentQuizTopic || (quizSubTab === 'cele' ? goals[0]?.title || '' : ''));
                          setQuizConfigPrefillSubject(currentQuizCategory || (quizSubTab === 'cele' ? goals[0]?.subject || '' : '') || settings.tutorSettings?.subject || 'Matematyka');
                          setQuizConfigDiffModifier(undefined);
                          setIsQuizConfigOpen(true);
                        }}
                        className="liquid-glass-button-primary flex items-center space-x-2 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full text-xs font-semibold text-white transition-all duration-200 cursor-pointer active:scale-95"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-white/90" />
                        <span>Generuj quiz z AI</span>
                      </button>
                    </div>
                  </div>

                  {/* Zakładki: Kategorie i Tematy / Aktywne / Ukończone / Cele w Quizach / Wszystkie w formie pływającej kapsułki z animowanymi ikonami */}
                  <div className="flex justify-center w-full my-2 px-1">
                    <FloatingCapsuleNav<'hierarchy' | 'aktywne' | 'ukonczone' | 'cele' | 'historia'>
                      borderless={false}
                      size="md"
                      layoutId="learning-quiz-subnav-pill"
                      items={[
                        {
                          id: 'hierarchy',
                          label: 'Kategorie i Tematy',
                          icon: (isActive, isHovered) => <AnimatedFolderIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />
                        },
                        {
                          id: 'aktywne',
                          label: 'Aktywne',
                          icon: (isActive, isHovered) => <AnimatedQuizIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />,
                          badge: activeQuizzes.length
                        },
                        {
                          id: 'ukonczone',
                          label: 'Ukończone',
                          icon: (isActive, isHovered) => (
                            <AnimatedMasteredCheckIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />
                          ),
                          badge: completedQuizzes.length
                        },
                        {
                          id: 'cele',
                          label: 'Cele w Quizach',
                          icon: (isActive, isHovered) => <AnimatedTargetCheckIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />,
                          badge: goals.length
                        },
                        {
                          id: 'historia',
                          label: 'Wszystkie',
                          icon: (isActive, isHovered) => <FallingCardsIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />,
                          badge: quizzes.length
                        }
                      ]}
                      activeId={quizSubTab}
                      onChange={(tab) => setQuizSubTab(tab)}
                    />
                  </div>

                  {/* ZAKŁADKA HIERARCHII: KATEGORIE I TEMATY DLA QUIZÓW */}
                  {quizSubTab === 'hierarchy' && (
                    <motion.div
                      key="hierarchy"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.18 }}
                      className="space-y-4"
                    >
                      {/* Pasek wyboru kategorii quizów w formie kapsułek Liquid Glass */}
                      {(() => {
                        const catNames = Array.from(new Set([
                          ...categories.map((c) => c.name),
                          ...quizzes.map((q) => q.subject).filter(Boolean)
                        ]));
                        if (catNames.length === 0) return null;
                        return (
                          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Wybór kategorii quizów">
                            <button
                              type="button"
                              onClick={() => {
                                soundEffects.play('pop');
                                setCurrentQuizCategory(null);
                                setCurrentQuizTopic(null);
                              }}
                              aria-pressed={!currentQuizCategory}
                              data-selected={!currentQuizCategory}
                              className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-all duration-200 cursor-pointer active:scale-95 ${
                                !currentQuizCategory
                                  ? 'option-glass-selected text-white'
                                  : 'smoked-liquid-glass bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white border border-white/15'
                              }`}
                            >
                              <Folder className="w-3.5 h-3.5 text-cyan-300" />
                              <span>Wszystkie</span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-slate-200">
                                {catNames.length}
                              </span>
                            </button>
                            {catNames.map((catName) => {
                              const catCount = quizzes.filter((q) => (q.subject || '').toLowerCase() === catName.toLowerCase()).length;
                              const isSelected = (currentQuizCategory || '').toLowerCase() === catName.toLowerCase();
                              return (
                                <button
                                  key={catName}
                                  type="button"
                                  onClick={() => {
                                    soundEffects.play('pop');
                                    setCurrentQuizCategory(catName);
                                    setCurrentQuizTopic(null);
                                  }}
                                  aria-pressed={isSelected}
                                  data-selected={isSelected}
                                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-all duration-200 cursor-pointer active:scale-95 ${
                                    isSelected
                                      ? 'option-glass-selected text-white'
                                      : 'smoked-liquid-glass bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white border border-white/15'
                                  }`}
                                >
                                  <Folder className="w-3.5 h-3.5 text-cyan-300" />
                                  <span>{catName}</span>
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-slate-200">
                                    {catCount}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })()}

                      {/* POZIOM 1: KATEGORIE (gdy brak wybranej kategorii) */}
                      {!currentQuizCategory && (
                        <div className="space-y-4">
                          {(() => {
                            const catNames = Array.from(new Set([
                              ...categories.map((c) => c.name),
                              ...quizzes.map((q) => q.subject).filter(Boolean)
                            ]));

                            if (catNames.length === 0) {
                              return (
                                <div className="p-8 sm:p-12 rounded-3xl liquid-glass-card border border-subtle text-center space-y-4 max-w-md mx-auto">
                                  <div className="w-14 h-14 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mx-auto text-cyan-400">
                                    <Folder className="w-7 h-7" />
                                  </div>
                                  <div className="space-y-1">
                                    <h3 className="text-base font-bold text-white">Brak kategorii quizów</h3>
                                    <p className="text-xs text-slate-400 leading-relaxed">
                                      Wygeneruj pierwszy quiz z AI, aby automatycznie utworzyć strukturę przedmiotów i tematów.
                                    </p>
                                  </div>
                                  <div className="flex justify-center pt-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setQuizConfigPrefillTopic('');
                                        setQuizConfigPrefillSubject(settings.tutorSettings?.subject || 'Matematyka');
                                        setIsQuizConfigOpen(true);
                                      }}
                                      className="px-6 py-2.5 rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-100 hover:text-white text-xs font-semibold backdrop-blur-[24px] border border-cyan-400/40 hover:border-cyan-300/70 shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.35),0_8px_24px_-4px_rgba(6,182,212,0.3)] transition-all duration-200 flex items-center space-x-2 cursor-pointer active:scale-95"
                                    >
                                      <Sparkles className="w-4 h-4 text-cyan-300 drop-shadow-[0_0_6px_rgba(6,182,212,0.5)]" />
                                      <span>Generuj pierwszy quiz z AI</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            }

                            return (
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                {catNames.map((catName) => {
                                  const matchingCategory = categories.find((c) => c.name.toLowerCase() === catName.toLowerCase());
                                  const catQuizzes = quizzes.filter((q) => (q.subject || '').toLowerCase() === catName.toLowerCase());
                                  const topicsSet = new Set<string>();
                                  matchingCategory?.topics.forEach((t: any) => topicsSet.add(typeof t === 'string' ? t : t?.name || ''));
                                  catQuizzes.forEach((q) => { if (q.topic) topicsSet.add(q.topic); });

                                  return (
                                    <div
                                      key={catName}
                                      onClick={() => setCurrentQuizCategory(catName)}
                                      className="p-5 rounded-3xl smoked-liquid-glass border border-white/12 hover:border-cyan-500/40 transition-all flex flex-col justify-between group space-y-4 cursor-pointer"
                                    >
                                      <div className="space-y-2">
                                        <div className="flex items-start justify-between">
                                          <div>
                                            <h3 className="text-sm font-bold text-white group-hover:text-cyan-300 transition-colors flex items-center space-x-1.5">
                                              <Folder className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                                              <span>{catName}</span>
                                            </h3>
                                            <span className="text-[11px] text-slate-400 mt-0.5 block">
                                              {topicsSet.size} {topicsSet.size === 1 ? 'temat' : 'tematów'} • {catQuizzes.length} {catQuizzes.length === 1 ? 'quiz' : 'quizów'}
                                            </span>
                                          </div>
                                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                                            {catQuizzes.filter((q) => q.status === 'completed').length} ukończono
                                          </span>
                                        </div>
                                      </div>

                                      <div className="flex items-center justify-between pt-2 text-xs text-slate-400">
                                        <span className="text-[11px] group-hover:text-cyan-300 transition-colors flex items-center space-x-1">
                                          <span>Przeglądaj tematy</span>
                                          <ChevronRight className="w-3 h-3" />
                                        </span>
                                        <div className="flex items-center space-x-1.5">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setQuizConfigPrefillSubject(catName);
                                              setQuizConfigPrefillTopic('');
                                              setIsQuizConfigOpen(true);
                                            }}
                                            className="p-1.5 rounded-full bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 transition-all active:scale-95 cursor-pointer"
                                            title="Generuj quiz z tego przedmiotu"
                                          >
                                            <Sparkles className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setDeletingQuizCat(catName);
                                            }}
                                            className="p-1.5 rounded-full bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20 transition-all active:scale-95 cursor-pointer"
                                            title="Usuń tę kategorię quizów"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })()}
                        </div>
                      )}

                      {/* POZIOM 2: TEMATY W WYBRANEJ KATEGORII */}
                      {currentQuizCategory && !currentQuizTopic && (
                        <div className="space-y-4">
                          {(() => {
                            const matchingCategory = categories.find((c) => c.name.toLowerCase() === currentQuizCategory.toLowerCase());
                            const catQuizzes = quizzes.filter((q) => (q.subject || '').toLowerCase() === currentQuizCategory.toLowerCase());
                            const topicsSet = new Set<string>();
                            matchingCategory?.topics.forEach((t: any) => topicsSet.add(typeof t === 'string' ? t : t?.name || ''));
                            catQuizzes.forEach((q) => { if (q.topic) topicsSet.add(q.topic); });
                            const topicsList = Array.from(topicsSet);

                            const categoryHeaderCapsule = (
                              <div className="px-5 py-3.5 rounded-full smoked-liquid-glass border border-white/15 flex items-center justify-between flex-wrap gap-3">
                                <div className="flex items-center space-x-3 min-w-0">
                                  <div className="w-9 h-9 rounded-full bg-cyan-500/15 border border-cyan-400/25 flex items-center justify-center text-cyan-300 shrink-0">
                                    <Folder className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <span className="text-[11px] text-slate-400 block truncate">Kategoria &gt; Tematy</span>
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <h3 className="text-sm font-bold text-white truncate">{currentQuizCategory}</h3>
                                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-white/[0.08] text-slate-300 border border-white/10">
                                        {catQuizzes.length} {catQuizzes.length === 1 ? 'quiz' : 'quizów'} • {topicsList.length} {topicsList.length === 1 ? 'temat' : 'tematów'}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    soundEffects.play('pop');
                                    setQuizConfigPrefillSubject(currentQuizCategory);
                                    setQuizConfigPrefillTopic('');
                                    setQuizConfigDiffModifier(undefined);
                                    setIsQuizConfigOpen(true);
                                  }}
                                  className="liquid-glass-button-primary inline-flex items-center space-x-2 px-4 py-2 rounded-full text-white text-xs font-semibold transition-all duration-200 active:scale-95 cursor-pointer whitespace-nowrap"
                                >
                                  <Sparkles className="w-3.5 h-3.5 text-white/90" />
                                  <span>Generuj quiz</span>
                                </button>
                              </div>
                            );

                            if (topicsList.length === 0) {
                              return (
                                <div className="space-y-4">
                                  {categoryHeaderCapsule}
                                  <div className="p-8 rounded-3xl liquid-glass-card border border-subtle text-center space-y-4 max-w-md mx-auto">
                                  <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mx-auto text-cyan-400">
                                    <BookOpen className="w-6 h-6" />
                                  </div>
                                  <div className="space-y-1">
                                    <h4 className="text-sm font-bold text-white">Brak tematów w kategorii {currentQuizCategory}</h4>
                                    <p className="text-xs text-slate-400">
                                      Dodaj temat ręcznie lub wygeneruj pierwszy quiz z AI dla tej kategorii.
                                    </p>
                                  </div>
                                  <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setNewQuizTopicName('');
                                        setIsCreatingQuizTopic(true);
                                      }}
                                      className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-slate-200 hover:text-white text-xs font-semibold backdrop-blur-[24px] border border-white/15 hover:border-white/30 shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.25),0_4px_16px_rgba(0,0,0,0.2)] transition-all duration-200 active:scale-95 cursor-pointer"
                                    >
                                      <FolderPlus className="w-3.5 h-3.5 text-cyan-300" />
                                      <span>Dodaj temat</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        soundEffects.play('pop');
                                        setQuizConfigPrefillSubject(currentQuizCategory);
                                        setQuizConfigPrefillTopic('');
                                        setIsQuizConfigOpen(true);
                                      }}
                                      className="liquid-glass-button-primary inline-flex items-center space-x-2 px-4 py-2 rounded-full text-white text-xs font-semibold transition-all duration-200 active:scale-95 cursor-pointer"
                                    >
                                      <Sparkles className="w-3.5 h-3.5 text-white/90" />
                                      <span>Generuj quiz z AI</span>
                                    </button>
                                  </div>
                                </div>
                                </div>
                              );
                            }

                            return (
                              <div className="space-y-4">
                                {categoryHeaderCapsule}
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                  {topicsList.map((tName) => {
                                    const topicQuizzes = catQuizzes.filter((q) => (q.topic || '').toLowerCase() === tName.toLowerCase());
                                    const completedTopicQuizzes = topicQuizzes.filter((q) => q.status === 'completed');

                                    return (
                                      <div
                                        key={tName}
                                        onClick={() => setCurrentQuizTopic(tName)}
                                        className="p-5 rounded-3xl smoked-liquid-glass border border-white/12 hover:border-cyan-500/40 transition-all flex flex-col justify-between group space-y-3 cursor-pointer"
                                      >
                                      <div>
                                        <h4 className="text-sm font-bold text-white group-hover:text-cyan-300 transition-colors flex items-center space-x-2">
                                          <BookOpen className="w-4 h-4 text-cyan-400 shrink-0" />
                                          <span className="truncate">{tName}</span>
                                        </h4>
                                        <span className="text-[11px] text-slate-400 mt-1 block">
                                          {topicQuizzes.length} {topicQuizzes.length === 1 ? 'quiz' : 'quizów'} ({completedTopicQuizzes.length} ukończono)
                                        </span>
                                      </div>

                                      <div className="flex items-center justify-between pt-2 text-xs">
                                        <span className="text-[11px] text-slate-400 group-hover:text-cyan-300 transition-colors flex items-center space-x-1">
                                          <span>Zobacz quizy</span>
                                          <ChevronRight className="w-3 h-3" />
                                        </span>
                                        <div className="flex items-center space-x-1.5">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setQuizConfigPrefillSubject(currentQuizCategory);
                                              setQuizConfigPrefillTopic(tName);
                                              setIsQuizConfigOpen(true);
                                            }}
                                            className="p-1.5 rounded-full bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 transition-all active:scale-95 cursor-pointer"
                                            title="Generuj quiz z tego tematu"
                                          >
                                            <Sparkles className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setDeletingQuizTopic({ subject: currentQuizCategory, topic: tName });
                                            }}
                                            className="p-1.5 rounded-full bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20 transition-all active:scale-95 cursor-pointer"
                                            title="Usuń ten temat quizów"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      )}

                      {/* POZIOM 3: QUIZY W DANYM TEMACIE */}
                      {currentQuizCategory && currentQuizTopic && (
                        <div className="space-y-4">
                          {(() => {
                            const topicQuizzes = quizzes.filter(
                              (q) =>
                                (q.subject || '').toLowerCase() === currentQuizCategory.toLowerCase() &&
                                (q.topic || '').toLowerCase() === currentQuizTopic.toLowerCase()
                            );

                            const topicHeaderCapsule = (
                              <div className="px-5 py-3.5 rounded-full smoked-liquid-glass border border-white/15 flex items-center justify-between flex-wrap gap-3">
                                <div className="flex items-center space-x-3 min-w-0">
                                  <div className="w-9 h-9 rounded-full bg-cyan-500/15 border border-cyan-400/25 flex items-center justify-center text-cyan-300 shrink-0">
                                    <BookOpen className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <span className="text-[11px] text-slate-400 block truncate">{currentQuizCategory} &gt; Temat</span>
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <h3 className="text-sm font-bold text-white truncate">{currentQuizTopic}</h3>
                                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-white/[0.08] text-slate-300 border border-white/10">
                                        {topicQuizzes.length} {topicQuizzes.length === 1 ? 'quiz' : 'quizów'}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    soundEffects.play('pop');
                                    setQuizConfigPrefillSubject(currentQuizCategory);
                                    setQuizConfigPrefillTopic(currentQuizTopic);
                                    setQuizConfigDiffModifier(undefined);
                                    setIsQuizConfigOpen(true);
                                  }}
                                  className="liquid-glass-button-primary inline-flex items-center space-x-2 px-4 py-2 rounded-full text-white text-xs font-semibold transition-all duration-200 active:scale-95 cursor-pointer whitespace-nowrap"
                                >
                                  <Sparkles className="w-3.5 h-3.5 text-white/90" />
                                  <span>Generuj quiz</span>
                                </button>
                              </div>
                            );

                            if (topicQuizzes.length === 0) {
                              return (
                                <div className="space-y-4">
                                  {topicHeaderCapsule}
                                  <div className="p-8 rounded-3xl liquid-glass-card border border-subtle text-center space-y-4 max-w-md mx-auto">
                                  <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mx-auto text-cyan-400">
                                    <HelpCircle className="w-6 h-6" />
                                  </div>
                                  <div className="space-y-1">
                                    <h4 className="text-sm font-bold text-white">Brak quizów w temacie: {currentQuizTopic}</h4>
                                    <p className="text-xs text-slate-400">
                                      Wygeneruj dedykowany test z AI dla tego zagadnienia.
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      soundEffects.play('pop');
                                      setQuizConfigPrefillSubject(currentQuizCategory);
                                      setQuizConfigPrefillTopic(currentQuizTopic);
                                      setIsQuizConfigOpen(true);
                                    }}
                                    className="liquid-glass-button-primary px-5 py-2.5 rounded-full text-white text-xs font-semibold transition-all duration-200 inline-flex items-center space-x-2 cursor-pointer active:scale-95"
                                  >
                                    <Sparkles className="w-3.5 h-3.5 text-white/90" />
                                    <span>Generuj quiz dla tego tematu</span>
                                  </button>
                                </div>
                                </div>
                              );
                            }

                            return (
                              <div className="space-y-4">
                                {topicHeaderCapsule}
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                  {topicQuizzes.map((q) => {
                                    const answeredCount = Object.keys(q.answers || {}).length;
                                    const totalQuestions = q.questions.length;
                                    const isComp = q.status === 'completed';
                                    const sourceLabel = getQuizSourceLabel(q.settings?.source);

                                    return (
                                      <div
                                        key={q.id}
                                        onClick={() => setActivePlayingQuizId(q.id)}
                                        className="p-5 rounded-3xl smoked-liquid-glass border border-white/12 hover:border-cyan-500/40 transition-all flex flex-col justify-between space-y-4 group cursor-pointer"
                                      >
                                        <div className="space-y-2">
                                          <div className="flex items-start justify-between">
                                            <div className="flex items-center space-x-1.5 flex-wrap gap-1">
                                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                                                {q.subject || 'Ogólne'}
                                              </span>
                                              <span className="px-2.5 py-0.5 rounded-full text-[10px] bg-slate-800 text-slate-300 border border-white/10">
                                                {q.difficulty === 'easy' ? 'Łatwy' : q.difficulty === 'hard' ? 'Wymagający' : 'Średni'}
                                              </span>
                                              {sourceLabel && (
                                                <span className="px-2.5 py-0.5 rounded-full text-[10px] bg-white/[0.06] text-slate-300 border border-white/10">
                                                  {sourceLabel}
                                                </span>
                                              )}
                                            </div>
                                          <div className="flex items-center space-x-1" onClick={(e) => e.stopPropagation()}>
                                            {isComp ? (() => {
                                              const stats = getQuizScoreStats(q);
                                              return (
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300">
                                                  {stats.earnedPoints}/{stats.maxPoints} pkt ({stats.percentage}%)
                                                </span>
                                              );
                                            })() : (
                                              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/20 text-amber-300">
                                                W toku
                                              </span>
                                            )}
                                            <button
                                              type="button"
                                              onClick={() => setDeletingQuizId(q.id)}
                                              className="p-1.5 rounded-full text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                                              title="Usuń quiz"
                                              aria-label="Usuń quiz"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
                                        </div>

                                        <h3 className="text-sm font-bold text-white group-hover:text-cyan-300 transition-colors">
                                          {q.title}
                                        </h3>
                                        <p className="text-xs text-slate-400">
                                          {totalQuestions} pytań • {isComp ? 'Ukończony' : `${answeredCount}/${totalQuestions} rozwiązanych`}
                                        </p>
                                      </div>

                                      <div className="flex items-center justify-between pt-2">
                                        <span className="text-[11px] text-slate-500">
                                          {q.createdAt ? new Date(q.createdAt).toLocaleDateString() : ''}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setActivePlayingQuizId(q.id);
                                          }}
                                          className="px-4 py-1.5 rounded-full bg-cyan-600/80 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center space-x-1.5 shadow-md shadow-cyan-950/30 border border-cyan-400/30 transition-all active:scale-95 cursor-pointer"
                                        >
                                          <Play className="w-3 h-3" />
                                          <span>{isComp ? 'Zobacz wyniki' : answeredCount > 0 ? 'Kontynuuj' : 'Rozpocznij'}</span>
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </motion.div>
                  )}

                  {/* ZAKŁADKA 2: AKTYWNE QUIZY */}
                  {quizSubTab === 'aktywne' && (
                    <motion.div
                      key="aktywne"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.18 }}
                    >
                      {activeQuizzes.length === 0 ? (
                        <div className="p-8 sm:p-12 rounded-3xl liquid-glass-card border border-subtle text-center space-y-4 max-w-md mx-auto">
                          <div className="w-14 h-14 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mx-auto text-cyan-400">
                            <HelpCircle className="w-7 h-7" />
                          </div>
                          <div className="space-y-1.5">
                            <h3 className="text-base font-bold text-white">Nie masz obecnie aktywnych quizów</h3>
                            <p className="text-xs text-slate-400 leading-relaxed">
                              Sprawdź swoją wiedzę z wybranego tematu. AI wygeneruje pytania idealnie dopasowane do Twojego profilu i poziomu.
                            </p>
                          </div>
                          <div className="flex justify-center pt-2">
                            <button
                              type="button"
                              onClick={() => {
                                soundEffects.play('pop');
                                setQuizConfigPrefillTopic(diagnosticTopic || '');
                                setQuizConfigPrefillSubject(diagnosticSubject || settings.tutorSettings?.leadingSubjects?.[0] || settings.tutorSettings?.subject || '');
                                setIsQuizConfigOpen(true);
                              }}
                              className="liquid-glass-button-primary px-6 py-2.5 rounded-full text-white text-xs font-bold transition-all duration-300 active:scale-95 flex items-center justify-center space-x-2 cursor-pointer"
                            >
                              <Sparkles className="w-4 h-4 text-white/90" />
                              <span>Generuj quiz z AI</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          {activeQuizzes.map((q) => {
                            const answeredCount = Object.keys(q.answers || {}).length;
                            const totalQuestions = q.questions.length;
                            const pct = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;
                            const sourceLabel = getQuizSourceLabel(q.settings?.source);

                            return (
                              <div
                                key={q.id}
                                onClick={() => setActivePlayingQuizId(q.id)}
                                className={`p-5 rounded-3xl smoked-liquid-glass border border-white/12 hover:border-cyan-500/40 transition-all duration-200 flex flex-col justify-between space-y-3 cursor-pointer group ${shrinkingQuizId === q.id ? 'scale-x-0 scale-y-50 opacity-0 max-h-0 my-0 py-0 overflow-hidden' : ''}`}
                              >
                                <div className="space-y-2">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center space-x-1.5 flex-wrap gap-1">
                                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                                        {q.subject || 'Ogólne'}
                                      </span>
                                      {q.topic && q.topic !== q.subject && (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-white/[0.06] border border-white/10 text-slate-300">
                                          {q.topic}
                                        </span>
                                      )}
                                      <span className="px-2.5 py-0.5 rounded-full text-[10px] bg-slate-800 text-slate-300 border border-white/10">
                                        {q.difficulty === 'easy' ? 'Łatwy' : q.difficulty === 'hard' ? 'Wymagający' : 'Średni'}
                                      </span>
                                      {sourceLabel && (
                                        <span className="px-2.5 py-0.5 rounded-full text-[10px] bg-white/[0.06] border border-white/10 text-slate-300">
                                          {sourceLabel}
                                        </span>
                                      )}
                                      {q.status === 'paused' && (
                                        <span className="px-2.5 py-0.5 rounded-full text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                          Wstrzymany
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center space-x-1" onClick={(e) => e.stopPropagation()}>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          soundEffects.play('pop');
                                          setEditingQuizTitleId(editingQuizTitleId === q.id ? null : q.id);
                                          setEditingQuizTitleText(q.title);
                                        }}
                                        className="p-1.5 rounded-full text-slate-400 hover:text-cyan-300 hover:bg-white/[0.06] transition-colors cursor-pointer"
                                        title="Zmień nazwę quizu"
                                        aria-label="Zmień nazwę quizu"
                                      >
                                        <Edit2 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setDeletingQuizId(q.id)}
                                        className="group/trash p-1.5 rounded-full text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                                        title="Usuń quiz"
                                        aria-label="Usuń quiz"
                                      >
                                        <AnimatedTrashIcon className="w-3.5 h-3.5 text-slate-400 group-hover/trash:text-rose-400" />
                                      </button>
                                    </div>
                                  </div>

                                  {editingQuizTitleId === q.id ? (
                                    <div className="flex items-center gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
                                      <input
                                        type="text"
                                        value={editingQuizTitleText}
                                        onChange={(e) => setEditingQuizTitleText(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') handleSaveQuizTitle(q.id);
                                          else if (e.key === 'Escape') setEditingQuizTitleId(null);
                                        }}
                                        autoFocus
                                        className="flex-1 px-2.5 py-1 text-xs rounded-xl liquid-glass-input text-white border border-cyan-400/40 focus:outline-none"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleSaveQuizTitle(q.id)}
                                        className="px-2.5 py-1 text-xs rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer"
                                      >
                                        Zapisz
                                      </button>
                                    </div>
                                  ) : (
                                    <h3 className="text-sm font-bold text-white group-hover:text-cyan-300 transition-colors line-clamp-2">
                                      {q.title}
                                    </h3>
                                  )}

                                  <div className="space-y-1.5 pt-1">
                                    <div className="flex justify-between text-[11px] text-slate-400">
                                      <span>Postęp:</span>
                                      <span className="font-semibold text-slate-300">
                                        {answeredCount} / {totalQuestions} pytań ({pct}%)
                                      </span>
                                    </div>
                                    <div className="h-1.5 rounded-full bg-slate-800/80 overflow-hidden">
                                      <div
                                        className="h-full bg-cyan-500 transition-all"
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                </div>

                                <div className="pt-2 flex items-center justify-between text-[10px] text-slate-400">
                                  <div className="flex items-center gap-2">
                                    <span>{q.createdAt ? new Date(q.createdAt).toLocaleDateString() : ''}</span>
                                    {q.settings?.timeLimitSeconds ? (
                                      <span className="flex items-center gap-1 text-cyan-300">
                                        <Clock className="w-3 h-3" />
                                        <span>{Math.round(q.settings.timeLimitSeconds / 60)} min</span>
                                      </span>
                                    ) : null}
                                  </div>

                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActivePlayingQuizId(q.id);
                                    }}
                                    className="px-4 py-1.5 rounded-full bg-cyan-600/80 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center space-x-1.5 shadow-md shadow-cyan-950/30 border border-cyan-400/30 transition-all active:scale-95 cursor-pointer"
                                  >
                                    <Play className="w-3 h-3 fill-current" />
                                    <span>{answeredCount > 0 ? 'Kontynuuj' : 'Rozpocznij'}</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </motion.div>
                  )}

                  {/* ZAKŁADKA 2: UKOŃCZONE QUIZY */}
                  {quizSubTab === 'ukonczone' && (
                    <motion.div
                      key="ukonczone"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.18 }}
                    >
                      {completedQuizzes.length === 0 ? (
                        <div className="p-8 rounded-3xl liquid-glass-card border border-subtle text-center space-y-2 max-w-sm mx-auto">
                          <CheckCircle2 className="w-8 h-8 text-slate-500 mx-auto" />
                          <h3 className="text-sm font-bold text-white">Brak ukończonych quizów</h3>
                          <p className="text-xs text-slate-400">
                            Rozwiąż test, aby zobaczyć swoje podsumowania, mocne strony i zagadnienia do poprawy.
                          </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4.5">
                          {completedQuizzes.map((q) => {
                            const stats = getQuizScoreStats(q);
                            const isGood = stats.percentage >= 70;
                            const isMed = stats.percentage >= 45 && stats.percentage < 70;

                            return (
                              <div
                                key={q.id}
                                onClick={() => setActivePlayingQuizId(q.id)}
                                className={`p-5 rounded-3xl smoked-liquid-glass border border-white/12 hover:border-cyan-400/40 transition-all duration-200 flex flex-col justify-between space-y-4 cursor-pointer group ${shrinkingQuizId === q.id ? 'scale-x-0 scale-y-50 opacity-0 max-h-0 my-0 py-0 overflow-hidden' : ''}`}
                              >
                                <div className="space-y-2.5">
                                  <div className="flex items-start justify-between">
                                    <div className="flex items-center space-x-1.5 flex-wrap gap-1">
                                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                                        {q.subject || 'Ogólne'}
                                      </span>
                                      {q.topic && q.topic !== q.subject && (
                                        <span className="px-2.5 py-0.5 rounded-full text-[10px] bg-white/[0.06] border border-white/10 text-slate-300">
                                          {q.topic}
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center space-x-1.5" onClick={(e) => e.stopPropagation()}>
                                      <span
                                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                          isGood
                                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                                            : isMed
                                            ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                                            : 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                                        }`}
                                      >
                                        {stats.earnedPoints}/{stats.maxPoints} pkt ({stats.percentage}%)
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setDeletingQuizId(q.id)}
                                        className="group/trash p-2 rounded-full text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                                        title="Usuń quiz"
                                        aria-label="Usuń quiz"
                                      >
                                        <AnimatedTrashIcon className="w-3.5 h-3.5 text-slate-400 group-hover/trash:text-rose-400" />
                                      </button>
                                    </div>
                                  </div>

                                  <h3 className="text-sm font-bold text-white group-hover:text-cyan-300 transition-colors">
                                    {q.title}
                                  </h3>

                                  {/* Słabe i mocne pojęcia wymienione w eleganckich kapsułkach */}
                                  {q.weakConcepts && q.weakConcepts.length > 0 ? (
                                    <div className="pt-1 space-y-1.5">
                                      <span className="text-[10px] text-rose-300 font-semibold uppercase tracking-wider block">
                                        Do powtórki:
                                      </span>
                                      <div className="flex flex-wrap gap-1.5">
                                        {q.weakConcepts.map((wc, i) => (
                                          <span
                                            key={i}
                                            className="px-3 py-1 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-200 border border-rose-400/30 shadow-[inset_0_1px_1px_rgba(255,255,255,0.12)] flex items-center gap-1.5 backdrop-blur-md"
                                          >
                                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                                            <span>{wc}</span>
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  ) : stats.percentage === 100 ? (
                                    <div className="pt-1">
                                      <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-400/30 inline-flex items-center gap-1.5">
                                        <Check className="w-3 h-3 text-emerald-400" />
                                        <span>Wynik 100% — brak błędów do powtórki!</span>
                                      </span>
                                    </div>
                                  ) : null}
                                </div>

                                <div className="pt-2 flex items-center justify-between gap-2" onClick={(e) => e.stopPropagation()}>
                                  {q.weakConcepts && q.weakConcepts.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const deck = ecosystemService.createFlashcardsFromQuizMistakes(q.id);
                                        if (deck) {
                                          soundEffects.play('pop');
                                          handleSubSectionChangeWithHistory('fiszki');
                                          setActiveStudyDeckId(deck.id);
                                        }
                                      }}
                                      className="py-1.5 px-3.5 rounded-full border border-purple-500/30 bg-purple-500/10 hover:bg-purple-500/20 text-[11px] font-semibold text-purple-300 hover:text-white flex items-center space-x-1.5 backdrop-blur-md transition-all active:scale-95 cursor-pointer"
                                    >
                                      <Sparkles className="w-3 h-3" />
                                      <span>Fiszki z błędów</span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => setActivePlayingQuizId(q.id)}
                                    className="py-1.5 px-4 rounded-full bg-cyan-600/80 hover:bg-cyan-500 text-white text-xs font-semibold ml-auto flex items-center space-x-1.5 shadow-md shadow-cyan-950/30 border border-cyan-400/30 transition-all active:scale-95 cursor-pointer"
                                  >
                                    <span>Wyniki</span>
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </motion.div>
                  )}

                  {/* ZAKŁADKA 3: WSZYSTKIE QUIZY (HISTORIA) */}
                  {quizSubTab === 'historia' && (
                    <motion.div
                      key="historia"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.18 }}
                      className="space-y-3"
                    >
                      {quizzes.length === 0 ? (
                        <div className="p-8 rounded-3xl smoked-liquid-glass border border-white/12 text-center text-xs text-slate-400">
                          Brak utworzonych quizów.
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {quizzes.map((q) => {
                            const stats = getQuizScoreStats(q);
                            return (
                              <div
                                key={q.id}
                                onClick={() => setActivePlayingQuizId(q.id)}
                                className={`p-4 rounded-3xl smoked-liquid-glass border border-white/12 flex items-center justify-between gap-3 text-xs hover:border-cyan-400/35 transition-all cursor-pointer group ${shrinkingQuizId === q.id ? 'scale-x-0 scale-y-50 opacity-0 max-h-0 my-0 py-0 overflow-hidden' : ''}`}
                              >
                                <div className="flex items-center space-x-3 min-w-0">
                                  <div
                                    className={`p-2 rounded-2xl border shrink-0 ${
                                      q.status === 'completed'
                                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                                        : 'bg-cyan-500/15 border-cyan-500/30 text-cyan-400'
                                    }`}
                                  >
                                    {q.status === 'completed' ? (
                                      <CheckCircle2 className="w-4 h-4" />
                                    ) : (
                                      <HelpCircle className="w-4 h-4" />
                                    )}
                                  </div>

                                  <div className="min-w-0">
                                    <div className="flex items-center space-x-2 flex-wrap">
                                      {editingQuizTitleId === q.id ? (
                                        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                                          <input
                                            type="text"
                                            value={editingQuizTitleText}
                                            onChange={(e) => setEditingQuizTitleText(e.target.value)}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter') handleSaveQuizTitle(q.id);
                                              else if (e.key === 'Escape') setEditingQuizTitleId(null);
                                            }}
                                            autoFocus
                                            className="px-2 py-0.5 rounded-lg liquid-glass-input text-white border border-cyan-400/40 text-xs"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => handleSaveQuizTitle(q.id)}
                                            className="px-2 py-0.5 text-[10px] bg-cyan-600 hover:bg-cyan-500 text-white rounded font-semibold"
                                          >
                                            Zapisz
                                          </button>
                                        </div>
                                      ) : (
                                        <span className="font-semibold text-white group-hover:text-cyan-300 transition-colors truncate">
                                          {q.title}
                                        </span>
                                      )}
                                      <span className="text-[10px] text-slate-400 px-2 py-0.5 rounded-full bg-white/[0.05]">
                                        {q.subject}
                                      </span>
                                      {getQuizSourceLabel(q.settings?.source) && (
                                        <span className="text-[10px] text-slate-300 px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10">
                                          {getQuizSourceLabel(q.settings?.source)}
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[10px] text-slate-500 block mt-0.5">
                                      {q.createdAt ? new Date(q.createdAt).toLocaleDateString() : ''} •{' '}
                                      {stats.questionCount} pytań
                                    </span>
                                  </div>
                                </div>

                                <div className="flex items-center space-x-2 sm:space-x-3 shrink-0" onClick={(e) => e.stopPropagation()}>
                                  {q.status === 'completed' ? (
                                    <span className="font-bold text-cyan-300 text-xs sm:text-sm">
                                      {stats.earnedPoints} / {stats.maxPoints} pkt ({stats.percentage}%)
                                    </span>
                                  ) : (
                                    <span className="text-amber-300 font-semibold text-[11px]">
                                      W toku ({stats.answeredCount}/{stats.questionCount})
                                    </span>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => {
                                      soundEffects.play('pop');
                                      setEditingQuizTitleId(editingQuizTitleId === q.id ? null : q.id);
                                      setEditingQuizTitleText(q.title);
                                    }}
                                    className="p-1.5 rounded-full text-slate-400 hover:text-cyan-300 hover:bg-white/[0.06] transition-colors cursor-pointer"
                                    title="Zmień nazwę quizu"
                                    aria-label="Zmień nazwę quizu"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setActivePlayingQuizId(q.id)}
                                    className="px-4 py-1.5 smoked-liquid-glass bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/40 text-cyan-100 hover:text-white rounded-full text-xs font-semibold transition-all active:scale-95 cursor-pointer"
                                  >
                                    {q.status === 'completed' ? 'Szczegóły' : 'Otwórz'}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setDeletingQuizId(q.id)}
                                    className="group/trash p-2 rounded-full smoked-liquid-glass bg-white/[0.04] hover:bg-rose-500/20 border border-white/10 hover:border-rose-400/30 text-slate-400 hover:text-rose-400 transition-all cursor-pointer"
                                    title="Usuń quiz"
                                    aria-label="Usuń quiz"
                                  >
                                    <AnimatedTrashIcon className="w-3.5 h-3.5 text-slate-400 group-hover/trash:text-rose-400" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </motion.div>
                  )}

                  {/* ZAKŁADKA 4: CELE W QUIZACH */}
                  {quizSubTab === 'cele' && (
                    <motion.div
                      key="cele"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.18 }}
                      className="space-y-4"
                    >
                      {goals.length === 0 ? (
                        <div className="p-8 sm:p-12 rounded-3xl smoked-liquid-glass border border-white/12 text-center space-y-3 max-w-md mx-auto">
                          <HelpCircle className="w-12 h-12 text-cyan-400/50 mx-auto" />
                          <h3 className="text-sm font-bold text-white">Brak zdefiniowanych celów</h3>
                          <p className="text-xs text-slate-400">
                            Zdefiniuj cele w module „Cele”, aby automatycznie śledzić postępy na podstawie wyników quizów.
                          </p>
                          <button
                            onClick={() => handleSubSectionChangeWithHistory('cele')}
                            className="px-5 py-2.5 rounded-full smoked-liquid-glass bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/40 text-xs font-semibold text-cyan-100 hover:text-white transition-all active:scale-95 shadow cursor-pointer"
                          >
                            Przejdź do Celów
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {goals.map((goal) => {
                            const urgency = goalService.getDeadlineStatus(goal.targetDate);
                            const goalTopics = (goal.topics || []).map((t) => t.toLowerCase());
                            const goalSubject = (goal.subject || '').toLowerCase();

                            // Quizy powiązane z celem (z uwzględnieniem bezpośredniego goalId)
                            const relatedQuizzes = quizzes.filter((q) => {
                              if (q.goalId && q.goalId === goal.id) return true;
                              const qSub = (q.subject || '').toLowerCase();
                              const qTop = (q.topic || '').toLowerCase();
                              if (goalSubject && qSub.includes(goalSubject)) return true;
                              if (goalTopics.some((t) => qTop.includes(t) || t.includes(qTop))) return true;
                              return false;
                            });
                            const completedRel = relatedQuizzes.filter((q) => q.status === 'completed');
                            const avgScore = completedRel.length > 0
                              ? Math.round(completedRel.reduce((acc, q) => acc + (q.score || 0), 0) / completedRel.length)
                              : 0;

                            return (
                              <div
                                key={goal.id}
                                className="p-5 sm:p-6 rounded-3xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.3)] flex flex-col justify-between space-y-4 hover:border-cyan-400/40 transition-colors duration-200"
                              >
                                <div className="space-y-3">
                                  <div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                                        {goal.category}
                                      </span>
                                      {goal.subject && (
                                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.06] border border-white/10 text-slate-300">
                                          {goal.subject}
                                        </span>
                                      )}
                                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${urgency.accentClass}`}>
                                        {urgency.label}
                                      </span>
                                    </div>
                                    <h4 className="text-base font-bold text-white mt-2">{goal.title}</h4>
                                    {goal.description && (
                                      <p className="text-xs text-slate-300/90 mt-1 line-clamp-2">{goal.description}</p>
                                    )}
                                  </div>

                                  {goal.topics && goal.topics.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5">
                                      {goal.topics.map((t, idx) => (
                                        <span key={idx} className="px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[10px] text-cyan-200 font-medium">
                                          #{t}
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  <div className="grid grid-cols-2 gap-2.5 p-3.5 rounded-2xl bg-white/[0.035] border border-white/10 text-xs">
                                    <div>
                                      <span className="text-slate-400 text-[11px] block">Rozwiązane quizy:</span>
                                      <span className="font-bold text-white text-sm">
                                        {completedRel.length} / {relatedQuizzes.length}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-slate-400 text-[11px] block">Średni wynik:</span>
                                      <span className={`font-bold text-sm ${avgScore >= 70 ? 'text-emerald-400' : avgScore >= 40 ? 'text-amber-400' : 'text-slate-300'}`}>
                                        {completedRel.length > 0 ? `${avgScore}%` : 'Brak prób'}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 pt-3">
                                  <button
                                    onClick={() => {
                                      const topicPrefill = goal.topics?.[0] || goal.title;
                                      setQuizConfigPrefillTopic(topicPrefill);
                                      setQuizConfigPrefillSubject(goal.subject || settings.tutorSettings?.subject || 'Matematyka');
                                      setQuizConfigPrefillGoalId(goal.id);
                                      setQuizConfigDiffModifier(undefined);
                                      setIsQuizConfigOpen(true);
                                    }}
                                    className="flex-1 px-5 py-2.5 rounded-full smoked-liquid-glass bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-100 hover:text-white text-xs font-semibold flex items-center justify-center space-x-2 border border-cyan-400/40 hover:border-cyan-300/70 shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.35),0_8px_24px_-4px_rgba(6,182,212,0.3)] backdrop-blur-[24px] transition-all duration-200 active:scale-95 cursor-pointer"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Rozwiąż quiz do tego celu</span>
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </motion.div>
                  )}
                </>
              )}
                </>
              )}
            </div>
          )}

          {/* ========================================================
              4. SUBSEKCJA: POSTĘPY I BŁĘDY ("Czego powinienem się nauczyć?")
             ======================================================== */}
          {subSection === 'postepy' && (
            isLockedByMode ? (
              <div className="min-h-[420px] flex items-center justify-center py-6">
                <PersonalizationLockCard
                  title="Postępy, błędy i powtórki wymagają personalizacji"
                  description="Analiza postępów, automatyczne wykrywanie trudnych zagadnień oraz inteligentna kolejka powtórek są dostępne wyłącznie w trybie spersonalizowanym."
                  onOpenPersonalization={onOpenPersonalization}
                  onBack={onNavigateToTab ? () => onNavigateToTab('chat') : undefined}
                />
              </div>
            ) : (
            <div className="space-y-6 animate-fadeIn pb-16">
              {/* NAGŁÓWEK I PRZYCISKI AKCJI (KAPSUŁKOWE) */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold text-white flex items-center space-x-2.5">
                    <Target className="w-6 h-6 text-indigo-400" />
                    <span>Postępy, błędy i powtórki</span>
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-2xl leading-relaxed">
                    Centrum Twojego rozwoju. AI w tle monitoruje rozmowy w czacie, sesje z Tutorem Maya, quizy oraz fiszki — rejestrując trudności i automatycznie zaliczając opanowane zagadnienia.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setIsAddingReviewModalOpen(true)}
                    className="flex items-center space-x-2 px-4 py-2 rounded-full border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 hover:text-white text-xs font-semibold shadow-lg shadow-amber-950/20 transition-all active:scale-95"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Dodaj do powtórki</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsAddingMistake(!isAddingMistake)}
                    className="flex items-center space-x-2 px-4 py-2 rounded-full border border-rose-500/35 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 hover:text-white text-xs font-semibold shadow-lg shadow-rose-950/20 transition-all active:scale-95"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Dodaj trudny punkt</span>
                  </button>
                </div>
              </div>

              {/* PŁYWAJĄCA KAPSUŁKA PRZEŁĄCZANIA W POSTĘPACH I BŁĘDACH (KAPSUŁKA OVERLAY — JAK W FISZKACH) */}
              <div className="flex justify-center w-full my-2 px-1">
                <FloatingCapsuleNav<PostepySubTab>
                  borderless={false}
                  size="md"
                  layoutId="learning-postepy-subnav-pill"
                  items={[
                      {
                        id: 'postepy',
                        label: 'Postępy i dynamika',
                        icon: (isActive, isHovered) => (
                          <motion.div animate={isHovered && !isActive ? { scale: 1.15, rotate: 6 } : { scale: 1 }}>
                            <TrendingUp className={`w-3.5 h-3.5 ${isActive ? 'text-indigo-400' : 'text-slate-400'}`} />
                          </motion.div>
                        )
                      },
                      {
                        id: 'bledy',
                        label: `Błędy (${unresolvedMistakes.length})`,
                        icon: (isActive, isHovered) => (
                          <AnimatedMistakeCrossIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />
                        )
                      },
                      {
                        id: 'powtorki',
                        label: `Do powtórki (${cardsToReview.length + reviewQueueMistakes.length})`,
                        icon: (isActive, isHovered) => (
                          <motion.div animate={isHovered && !isActive ? { rotate: 180 } : {}} transition={{ duration: 0.4 }}>
                            <RotateCcw className={`w-3.5 h-3.5 ${isActive ? 'text-amber-400' : 'text-slate-400'}`} />
                          </motion.div>
                        )
                      },
                      {
                        id: 'opanowane',
                        label: `Opanowane (${masteredCards.length + resolvedMistakes.length})`,
                        icon: (isActive, isHovered) => (
                          <div className="relative flex items-center justify-center">
                            <AnimatePresence mode="wait">
                              {showMasteredPlusOne ? (
                                <motion.span
                                  key="plus-one-anim"
                                  initial={{ scale: 0, opacity: 0 }}
                                  animate={{ scale: [0, 1.35, 1], opacity: 1 }}
                                  exit={{ scale: 0, opacity: 0 }}
                                  transition={{ duration: 0.28, ease: 'easeOut' }}
                                  className="text-xs font-black text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.9)]"
                                >
                                  +1
                                </motion.span>
                              ) : (
                                <AnimatedMasteredCheckIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />
                              )}
                            </AnimatePresence>
                          </div>
                        )
                      }
                    ]}
                    activeId={postepySubTab}
                    onChange={(tab) => {
                      if (tab === postepySubTab) return;
                      soundEffects.play('click');
                      setPostepySubTab(tab);
                    }}
                  />
              </div>

              {/* FORMULARZ: DODAWANIE TRUDNEGO PUNKTU (KAPSUŁKOWY) */}
              <AnimatePresence>
                {isAddingMistake && (
                  <motion.form
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    onSubmit={handleAddMistake}
                    className="p-5 sm:p-6 rounded-3xl liquid-glass-card border border-rose-500/40 space-y-4 shadow-2xl"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-rose-300 flex items-center space-x-2">
                        <Plus className="w-4 h-4" />
                        <span>Dodaj punkt trudności / błąd do bazy wiedzy AI:</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsAddingMistake(false)}
                        className="p-1.5 rounded-full hover:bg-slate-800 text-slate-400 hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[11px] font-medium text-slate-400 block mb-1">Przedmiot:</label>
                        <input
                          type="text"
                          value={newMistakeSubject}
                          onChange={(e) => setNewMistakeSubject(e.target.value)}
                          placeholder="np. Matematyka"
                          className="w-full bg-slate-900/90 border border-subtle rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-slate-400 block mb-1">Zagadnienie / Temat:</label>
                        <input
                          type="text"
                          value={newMistakeTopic}
                          onChange={(e) => setNewMistakeTopic(e.target.value)}
                          placeholder="np. Redukcja wyrazów podobnych"
                          className="w-full bg-slate-900/90 border border-subtle rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-slate-400 block mb-1">Źródło trudności:</label>
                        <LiquidGlassSelect
                          value={newMistakeSource || 'manual'}
                          onChange={(val) => setNewMistakeSource(val as any)}
                          ariaLabel="Źródło trudności"
                          options={[
                            { value: 'manual', label: 'Wpis własny' },
                            { value: 'chat', label: 'Czat AI' },
                            { value: 'tutor', label: 'Tutor Maya' },
                            { value: 'quiz', label: 'Quiz' },
                            { value: 'flashcards', label: 'Fiszki' },
                          ]}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] font-medium text-slate-400 block mb-1">Dokładny opis błędu lub trudności:</label>
                      <input
                        type="text"
                        value={newMistakeDesc}
                        onChange={(e) => setNewMistakeDesc(e.target.value)}
                        placeholder="np. Często gubię znak minusa przed nawiasem przy opuszczaniu nawiasów"
                        className="w-full bg-slate-900/90 border border-subtle rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-500"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-medium text-slate-400 block mb-1">Zalecana reguła logiczna / korekta:</label>
                      <input
                        type="text"
                        value={newMistakeFix}
                        onChange={(e) => setNewMistakeFix(e.target.value)}
                        placeholder="np. Zawsze najpierw zmienić znaki wszystkich wyrazów w nawiasie na przeciwne"
                        className="w-full bg-slate-900/90 border border-subtle rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-500"
                      />
                    </div>

                    <div className="flex justify-end space-x-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setIsAddingMistake(false)}
                        className="px-4 py-2 rounded-full liquid-glass-button text-xs text-slate-400 hover:text-white"
                      >
                        Anuluj
                      </button>
                      <button
                        type="submit"
                        disabled={!newMistakeTopic.trim() || !newMistakeDesc.trim()}
                        className="px-5 py-2 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white rounded-full text-xs font-semibold shadow-lg shadow-rose-600/30 transition-all"
                      >
                        Zapisz trudny punkt
                      </button>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>

              {/* MODAL: DODAWANIE DO POWTÓRKI (KAPSUŁKOWY) */}
              <AnimatePresence>
                {isAddingReviewModalOpen && (
                  <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[24px] animate-fadeIn">
                    <motion.div
                      initial={{ scale: 0.95, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.95, opacity: 0 }}
                      className="w-full max-w-lg p-6 sm:p-7 rounded-3xl liquid-glass-card border border-amber-500/40 space-y-4 shadow-2xl"
                    >
                      <div className="flex items-center justify-between pb-2 border-b border-subtle">
                        <div className="flex items-center space-x-2.5 text-amber-300">
                          <RotateCcw className="w-5 h-5" />
                          <h3 className="text-base font-bold text-white">Dodaj zagadnienie do powtórki</h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsAddingReviewModalOpen(false)}
                          className="p-1.5 rounded-full hover:bg-slate-800 text-slate-400 hover:text-white"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <form onSubmit={handleAddReviewItemSubmit} className="space-y-3.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="text-[11px] font-medium text-slate-400 block mb-1">Przedmiot:</label>
                            <input
                              type="text"
                              value={newReviewSubject}
                              onChange={(e) => setNewReviewSubject(e.target.value)}
                              placeholder="np. Matematyka"
                              className="w-full bg-slate-950 border border-subtle rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-amber-500"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-medium text-slate-400 block mb-1">Zagadnienie do powtórki:</label>
                            <input
                              type="text"
                              value={newReviewTopic}
                              onChange={(e) => setNewReviewTopic(e.target.value)}
                              placeholder="np. Wzory skróconego mnożenia"
                              className="w-full bg-slate-950 border border-subtle rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-amber-500"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="text-[11px] font-medium text-slate-400 block mb-1">Notatki / na co zwrócić uwagę:</label>
                          <textarea
                            rows={3}
                            value={newReviewNotes}
                            onChange={(e) => setNewReviewNotes(e.target.value)}
                            placeholder="Wpisz wzory, wyjątki lub przykłady, które sprawiają trudność..."
                            className="w-full bg-slate-950 border border-subtle rounded-xl p-3 text-xs text-white focus:outline-none focus:border-amber-500"
                          />
                        </div>

                        <div className="flex justify-end space-x-2 pt-2">
                          <button
                            type="button"
                            onClick={() => setIsAddingReviewModalOpen(false)}
                            className="px-4 py-2 rounded-full liquid-glass-button text-xs text-slate-400"
                          >
                            Anuluj
                          </button>
                          <button
                            type="submit"
                            disabled={!newReviewTopic.trim()}
                            className="px-5 py-2 rounded-full bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold shadow-lg shadow-amber-600/30 transition-all"
                          >
                            Zapisz w powtórkach
                          </button>
                        </div>
                      </form>
                    </motion.div>
                  </div>
                )}
              </AnimatePresence>

              {/* ========================================================
                  TAB 1: POSTĘPY I DYNAMIKA UCZENIA SIĘ (KARTA POSTĘPÓW)
                 ======================================================== */}
              {postepySubTab === 'postepy' && (
                <div className="space-y-6 animate-fadeIn">
                  {/* HERO BANNER: CAŁOŚCIOWA DYNAMIKA UCZENIA SIĘ (Apple Liquid Glass, bez Dni nauki / Streak) */}
                  <div className="p-6 sm:p-7 rounded-3xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.16),0_12px_36px_rgba(0,0,0,0.35)] space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center space-x-3">
                        <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shadow-[inset_0_1px_1px_rgba(255,255,255,0.2)]">
                          <TrendingUp className="w-6 h-6" />
                        </div>
                        <div>
                          <h3 className="text-base sm:text-lg font-bold text-white">Całościowa dynamika i postępy w nauce</h3>
                          <p className="text-xs text-slate-300">
                            Prawdziwe dane o Twoim rozwoju zsynchronizowane w czasie rzeczywistym z profilami wiedzy.
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* TOP 4 METRIC TILES: APPLE LIQUID GLASS */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 pt-1">
                      <div className="p-4 rounded-2xl smoked-liquid-glass bg-white/[0.04] hover:bg-white/[0.07] border border-white/10 transition-all shadow-sm flex flex-col justify-between">
                        <div>
                          <span className="text-[11px] text-slate-400 block font-medium">Poznane zagadnienia:</span>
                          <span className="text-lg font-extrabold text-white mt-0.5 block">
                            {progressAnalytics.allExploredTopics.length}
                          </span>
                        </div>
                        <span className="text-[10px] text-emerald-400 mt-2 block font-medium">✓ Zarejestrowane w AI</span>
                      </div>

                      <div className="p-4 rounded-2xl smoked-liquid-glass bg-white/[0.04] hover:bg-white/[0.07] border border-white/10 transition-all shadow-sm flex flex-col justify-between">
                        <div>
                          <span className="text-[11px] text-slate-400 block font-medium">Średnia zdawalność:</span>
                          <span className="text-lg font-extrabold text-white mt-0.5 block">
                            {progressAnalytics.passRate}%
                          </span>
                        </div>
                        <span className="text-[10px] text-emerald-400 mt-2 block font-medium">
                          +{progressAnalytics.scoreGrowth}% dynamiki ({progressAnalytics.activeHorizonStat.shortLabel})
                        </span>
                      </div>

                      <div className="p-4 rounded-2xl smoked-liquid-glass bg-white/[0.04] hover:bg-white/[0.07] border border-white/10 transition-all shadow-sm flex flex-col justify-between">
                        <div>
                          <span className="text-[11px] text-slate-400 block font-medium">Opanowane fiszki:</span>
                          <span className="text-lg font-extrabold text-white mt-0.5 block">
                            {progressAnalytics.masteredCardsCount}
                          </span>
                        </div>
                        <span className="text-[10px] text-emerald-400 mt-2 block font-medium">
                          {progressAnalytics.retentionRate}% trwałości wiedzy
                        </span>
                      </div>

                      <div className="p-4 rounded-2xl smoked-liquid-glass bg-white/[0.04] hover:bg-white/[0.07] border border-white/10 transition-all shadow-sm flex flex-col justify-between">
                        <div>
                          <span className="text-[11px] text-slate-400 block font-medium">Czas z AI i Tutorem:</span>
                          <span className="text-sm sm:text-base font-extrabold text-white mt-0.5 block tracking-tight">
                            {formatLearningDuration(progressAnalytics.totalMinutes, progressAnalytics.totalSeconds)}
                          </span>
                        </div>
                        <div className="mt-2 pt-1.5 border-t border-white/10 space-y-0.5 text-[10px] text-slate-400">
                          <div className="flex items-center justify-between">
                            <span>Tutor:</span>
                            <strong className="text-slate-200 font-medium">
                              {formatLearningDuration(progressAnalytics.tutorMinutes, progressAnalytics.tutorSeconds)}
                            </strong>
                          </div>
                          <div className="flex items-center justify-between">
                            <span>Czat AI:</span>
                            <strong className="text-slate-200 font-medium">
                              {formatLearningDuration(progressAnalytics.chatMinutes, progressAnalytics.chatSeconds)}
                            </strong>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* KAFELKI MODUŁÓW POSTĘPU (5 UNIFIED CARDS — Apple Liquid Glass) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* 1. TUTOR MAYA POSTĘPY */}
                    <div className="p-5 sm:p-6 rounded-3xl smoked-liquid-glass border border-white/12 flex flex-col justify-between space-y-4 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.3)] hover:border-amber-400/35 transition-all duration-300">
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center space-x-2.5">
                            <span className="w-9 h-9 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shadow-[inset_0_1px_1px_rgba(255,255,255,0.2)]">
                              <Sparkles className="w-4 h-4 text-amber-300" />
                            </span>
                            <div>
                              <h4 className="text-sm font-bold text-white">Tutor Maya (Głos & Socratic AI)</h4>
                              <span className="text-[11px] text-slate-400">Śledzenie rozmów i przełomów w tle</span>
                            </div>
                          </div>
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-white/[0.06] text-slate-300 border border-white/10">
                            {progressAnalytics.tutorSessionsCount} sesji
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 text-xs">
                          <div>
                            <span className="text-slate-400 text-[11px]">Czas rozmów:</span>
                            <span className="font-bold text-white block text-sm">
                              {formatLearningDuration(progressAnalytics.tutorMinutes, progressAnalytics.tutorSeconds)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 text-[11px]">Status pamięci:</span>
                            <span className="font-bold text-emerald-400 block text-sm">✓ Aktywny kontekst</span>
                          </div>
                        </div>

                        <div>
                          <span className="text-[11px] font-semibold text-slate-300 block mb-1.5">
                            Tematy omówione podczas ostatnich sesji:
                          </span>
                          {progressAnalytics.tutorTopics.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {progressAnalytics.tutorTopics.slice(0, 5).map((t, idx) => (
                                <span
                                  key={idx}
                                  title={t}
                                  className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/[0.05] border border-white/10 text-slate-200 max-w-[260px] truncate inline-block"
                                >
                                  {cleanTopicTitle(t)}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-slate-400 italic">
                              Brak omówionych tematów — rozpocznij sesję z Tutorem Maya, aby zarejestrować postępy.
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (onStartTutorSession) {
                            onStartTutorSession('Podsumujmy moje ostatnie postępy', 'Wiedza ogólna');
                          } else if (onNavigateToTab) {
                            onNavigateToTab('tutor');
                          }
                        }}
                        className="w-full py-2.5 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.15] backdrop-blur-[20px] border border-white/15 hover:border-amber-400/40 text-white text-xs font-semibold flex items-center justify-center space-x-2 shadow-lg transition-all duration-200 active:scale-95 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                        <span>Rozpocznij nową sesję z Tutorem Maya</span>
                      </button>
                    </div>

                    {/* 2. CZAT EDUKACYJNY POSTĘPY */}
                    <div className="p-5 sm:p-6 rounded-3xl smoked-liquid-glass border border-white/12 flex flex-col justify-between space-y-4 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.3)] hover:border-sky-400/35 transition-all duration-300">
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center space-x-2.5">
                            <span className="w-9 h-9 rounded-2xl bg-sky-500/15 border border-sky-400/30 text-sky-300 flex items-center justify-center shadow-[inset_0_1px_1px_rgba(255,255,255,0.2)]">
                              <MessageSquare className="w-4 h-4 text-sky-400" />
                            </span>
                            <div>
                              <h4 className="text-sm font-bold text-white">Czat Edukacyjny AI</h4>
                              <span className="text-[11px] text-slate-400">Pytania, zadania i analiza wzorów</span>
                            </div>
                          </div>
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-white/[0.06] text-slate-300 border border-white/10">
                            {progressAnalytics.chatSessionsCount} zapytań
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 text-xs">
                          <div>
                            <span className="text-slate-400 text-[11px]">Czas w czacie:</span>
                            <span className="font-bold text-white block text-sm">
                              {formatLearningDuration(progressAnalytics.chatMinutes, progressAnalytics.chatSeconds)}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 text-[11px]">Analiza merytoryczna:</span>
                            <span className="font-bold text-emerald-400 block text-sm">Wykrywanie błędów</span>
                          </div>
                        </div>

                        <div>
                          <span className="text-[11px] font-semibold text-slate-300 block mb-1.5">
                            Ostatnio zgłębiane pojęcia z czatu:
                          </span>
                          {progressAnalytics.chatTopics.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {progressAnalytics.chatTopics.slice(0, 5).map((t, idx) => (
                                <span
                                  key={idx}
                                  title={t}
                                  className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/[0.05] border border-white/10 text-slate-200 max-w-[260px] truncate inline-block"
                                >
                                  {cleanTopicTitle(t)}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-slate-400 italic">
                              Brak zarejestrowanych pojęć — zadaj pytanie w czacie edukacyjnym, aby śledzić zgłębiane zagadnienia.
                            </p>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onNavigateToTab?.('chat')}
                        className="w-full py-2.5 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.15] backdrop-blur-[20px] border border-white/15 hover:border-sky-400/40 text-white text-xs font-semibold flex items-center justify-center space-x-2 shadow-lg transition-all duration-200 active:scale-95 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
                        <span>Przejdź do czatu edukacyjnego</span>
                      </button>
                    </div>

                    {/* 3. QUIZY I SPRAWDZIANY POSTĘPY */}
                    <div className="p-5 sm:p-6 rounded-3xl smoked-liquid-glass border border-white/12 flex flex-col justify-between space-y-4 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.3)] hover:border-emerald-400/35 transition-all duration-300">
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center space-x-2.5">
                            <span className="w-9 h-9 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shadow-[inset_0_1px_1px_rgba(255,255,255,0.2)]">
                              <Award className="w-4 h-4 text-emerald-400" />
                            </span>
                            <div>
                              <h4 className="text-sm font-bold text-white">Quizy i Testy Sprawdzające</h4>
                              <span className="text-[11px] text-slate-400">Weryfikacja wiedzy i zdawalność</span>
                            </div>
                          </div>
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-white/[0.06] text-slate-300 border border-white/10">
                            {progressAnalytics.completedQuizzesCount} rozwiązanych
                          </span>
                        </div>

                        {/* SUMMARY NUMBERS */}
                        <div className="grid grid-cols-3 gap-2 p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 text-xs">
                          <div>
                            <span className="text-slate-400 text-[10px]">Średni wynik:</span>
                            <span className="font-bold text-white block text-sm">{progressAnalytics.avgScore}%</span>
                          </div>
                          <div>
                            <span className="text-slate-400 text-[10px]">Zdawalność (&ge;60%):</span>
                            <span className="font-bold text-emerald-400 block text-sm">{progressAnalytics.passRate}%</span>
                          </div>
                          <div>
                            <span className="text-slate-400 text-[10px]">Wzrost dynamiki:</span>
                            <span className="font-bold text-emerald-400 block text-sm">+{progressAnalytics.scoreGrowth}%</span>
                          </div>
                        </div>

                        {/* 5 HORYZONTÓW CZASOWYCH: 7 DNI, 30 DNI, 90 DNI, 6 MIES., 12 MIES. */}
                        <div className="space-y-1.5 pt-1">
                          <span className="text-[11px] font-semibold text-slate-300 block">
                            Zdawalność i dynamika w okresach czasowych:
                          </span>
                          <div className="space-y-1">
                            {progressAnalytics.horizonStats.map((h) => {
                              const isSelected = selectedTimeHorizon === h.id;
                              return (
                                <button
                                  key={h.id}
                                  type="button"
                                  onClick={() => setSelectedTimeHorizon(h.id)}
                                  className={`w-full flex items-center justify-between px-3.5 py-1.5 rounded-full text-xs transition-all duration-200 cursor-pointer ${
                                    isSelected
                                      ? 'bg-emerald-500/20 border border-emerald-400/40 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.2)]'
                                      : 'bg-white/[0.03] hover:bg-white/[0.06] border border-white/5 text-slate-300'
                                  }`}
                                >
                                  <span className="font-medium text-[11px]">{h.label}</span>
                                  <div className="flex items-center space-x-2.5 text-[11px]">
                                    <span className="text-slate-400">
                                      Zdawalność: <strong className="text-emerald-400 font-semibold">{h.passRate}%</strong>
                                    </span>
                                    <span className="text-emerald-400 font-semibold bg-emerald-500/10 px-2 py-0.5 rounded-full text-[10px]">
                                      +{h.growth}% dynamiki
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setQuizConfigPrefillTopic(diagnosticTopic || 'Powtórka generalna');
                          setQuizConfigPrefillSubject(diagnosticSubject || 'Matematyka');
                          setIsQuizConfigOpen(true);
                        }}
                        className="w-full py-2.5 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.15] backdrop-blur-[20px] border border-white/15 hover:border-emerald-400/40 text-white text-xs font-semibold flex items-center justify-center space-x-2 shadow-lg transition-all duration-200 active:scale-95 cursor-pointer"
                      >
                        <Award className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Rozwiąż nowy quiz</span>
                      </button>
                    </div>

                    {/* 4. FISZKI I TRWAŁOŚĆ WIEDZY POSTĘPY */}
                    <div className="p-5 sm:p-6 rounded-3xl smoked-liquid-glass border border-white/12 flex flex-col justify-between space-y-4 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.3)] hover:border-purple-400/35 transition-all duration-300">
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center space-x-2.5">
                            <span className="w-9 h-9 rounded-2xl bg-purple-500/15 border border-purple-400/30 text-purple-300 flex items-center justify-center shadow-[inset_0_1px_1px_rgba(255,255,255,0.2)]">
                              <Layers className="w-4 h-4 text-violet-400" />
                            </span>
                            <div>
                              <h4 className="text-sm font-bold text-white">Fiszki i Pamięć Długoterminowa</h4>
                              <span className="text-[11px] text-slate-400">Algorytm spaced repetition</span>
                            </div>
                          </div>
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-white/[0.06] text-slate-300 border border-white/10">
                            {progressAnalytics.masteredCardsCount} opanowanych
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 text-xs">
                          <div>
                            <span className="text-slate-400 text-[10px]">Wszystkie fiszki:</span>
                            <span className="font-bold text-white block text-sm">{progressAnalytics.totalCardsCount}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 text-[10px]">Trwałość w pamięci:</span>
                            <span className="font-bold text-emerald-400 block text-sm">{progressAnalytics.retentionRate}%</span>
                          </div>
                          <div>
                            <span className="text-slate-400 text-[10px]">Do powtórzenia:</span>
                            <span className="font-bold text-amber-400 block text-sm">{cardsToReview.length}</span>
                          </div>
                        </div>

                        <p className="text-xs text-slate-300 leading-relaxed">
                          Fiszki oznaczone jako trudne trafiają do kolejki powtórek, a opanowane automatycznie budują Twój wskaźnik trwałości wiedzy w pamięci.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setFlashcardConfigPrefillCategory(diagnosticSubject || 'Fiszki');
                          setIsFlashcardConfigOpen(true);
                        }}
                        className="w-full py-2.5 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.15] backdrop-blur-[20px] border border-white/15 hover:border-purple-400/40 text-white text-xs font-semibold flex items-center justify-center space-x-2 shadow-lg transition-all duration-200 active:scale-95 cursor-pointer"
                      >
                        <Layers className="w-3.5 h-3.5 text-violet-400" />
                        <span>Generuj lub przeglądaj fiszki</span>
                      </button>
                    </div>
                  </div>

                  {/* 5. KARTA PLANÓW NAUKI */}
                  {progressAnalytics.totalPlanSteps === 0 ? (
                    <div className="p-6 rounded-3xl smoked-liquid-glass border border-white/12 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
                      <div className="space-y-1.5">
                        <div className="flex items-center space-x-2 text-indigo-400">
                          <Compass className="w-4 h-4" />
                          <h4 className="text-sm font-bold text-white">Brak aktywnego planu nauki</h4>
                        </div>
                        <p className="text-xs text-slate-300">
                          Nie posiadasz jeszcze wygenerowanego planu. Opracuj swój spersonalizowany plan nauki z AI, aby śledzić realizację poszczególnych etapów.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          handleSubSectionChangeWithHistory('nauka');
                          setPlanSubTab('generator');
                        }}
                        className="px-5 py-2.5 rounded-full smoked-liquid-glass bg-indigo-500/25 hover:bg-indigo-500/40 border border-indigo-400/40 text-indigo-100 hover:text-white text-xs font-bold shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_6px_18px_rgba(99,102,241,0.3)] transition-all duration-200 active:scale-95 whitespace-nowrap self-start sm:self-auto flex items-center space-x-2 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                        <span>Utwórz plan</span>
                      </button>
                    </div>
                  ) : (
                    <div className="p-5 sm:p-6 rounded-3xl smoked-liquid-glass border border-white/12 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
                      <div className="space-y-1.5">
                        <div className="flex items-center space-x-2 text-emerald-400">
                          <Compass className="w-4 h-4" />
                          <h4 className="text-sm font-bold text-white">Zindywidualizowane plany nauki</h4>
                        </div>
                        <p className="text-xs text-slate-300">
                          Zrealizowano <strong>{progressAnalytics.completedPlanSteps}</strong> z <strong>{progressAnalytics.totalPlanSteps}</strong> zaplanowanych etapów ({progressAnalytics.plansProgressPercent}% ukończenia).
                        </p>
                      </div>

                      <div className="flex items-center space-x-3 self-start sm:self-auto">
                        <div className="w-32 h-2.5 bg-white/[0.08] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                            style={{ width: `${progressAnalytics.plansProgressPercent}%` }}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            handleSubSectionChangeWithHistory('nauka');
                            setPlanSubTab('active');
                          }}
                          className="px-4 py-2 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-white text-xs font-semibold transition-all duration-200 active:scale-95 cursor-pointer"
                        >
                          Przejdź do planu
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ========================================================
                  TAB 2: BŁĘDY I TRUDNOŚCI (ŚLEDZONE PRZEZ AI W TLE)
                 ======================================================== */}
              {postepySubTab === 'bledy' && (
                <div className="space-y-4 animate-fadeIn">
                  {/* FILTRY ŹRÓDŁA BŁĘDÓW */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 pb-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-rose-300 flex items-center space-x-2">
                      <Target className="w-4 h-4" />
                      <span>Zidentyfikowane trudności ({filteredMistakes.length}):</span>
                    </span>

                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { id: 'all', label: 'Wszystkie' },
                        { id: 'chat', label: 'Czat AI' },
                        { id: 'quiz', label: 'Quizy' },
                        { id: 'tutor', label: 'Tutor Maya' },
                        { id: 'flashcards', label: 'Fiszki' },
                        { id: 'manual', label: 'Wpis własny' }
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setMistakeSourceFilter(f.id as any)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold smoked-liquid-glass transition-all duration-200 active:scale-95 cursor-pointer ${
                            mistakeSourceFilter === f.id
                              ? 'bg-rose-500/35 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.32),0_8px_22px_rgba(244,63,94,0.32)] border border-rose-400/55'
                              : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-200/90 hover:text-white border border-rose-400/25 hover:border-rose-400/45'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredMistakes.length === 0 ? (
                    <div className="p-8 rounded-3xl smoked-liquid-glass border border-white/12 text-center space-y-3">
                      <div className="w-12 h-12 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center mx-auto border border-emerald-500/30">
                        <CheckCircle2 className="w-6 h-6" />
                      </div>
                      <h4 className="text-base font-bold text-white">Brak zarejestrowanych trudności</h4>
                      <p className="text-xs text-slate-400 max-w-md mx-auto">
                        Gdy sztuczna inteligencja wykryje błędny wzór w czacie, pomyłkę w quizie lub zawahanie w rozmowie z Tutorem, natychmiast zarejestruje to zagadnienie w tym miejscu.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {filteredMistakes.length > 12 && (
                        <div className="flex items-center justify-between text-xs text-slate-400 px-1 pb-1">
                          <span>Wyświetlono najnowsze 12 z {filteredMistakes.length} trudności</span>
                          <span className="text-[11px] text-rose-300/80">Kliknij kartę, aby otworzyć pełną analizę</span>
                        </div>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        {filteredMistakes.slice(0, 12).map((m, idx) => {
                          const cleanSubject = resolveMistakeSubject(m.subject);
                          const cleanTopic = resolveMistakeSubject(m.topic);
                          const sourceLabel =
                            m.source === 'chat'
                              ? 'Rozmowa w Czacie AI'
                              : m.source === 'quiz'
                              ? 'Sprawdzian w module Quizy'
                              : m.source === 'tutor'
                              ? 'Sesja głosowa z Tutorem Maya'
                              : m.source === 'flashcards'
                              ? 'Powtórka w module Fiszek'
                              : 'Wpis diagnostyczny ucznia';

                          const isExpanded = expandedMistakeId === m.id;

                          return (
                            <motion.div
                              key={m.id}
                              data-mistake-id={m.id}
                              layout={resolvingMistakeId !== m.id}
                              style={
                                resolvingMistakeId === m.id
                                  ? {
                                      zIndex: 60,
                                      pointerEvents: 'none',
                                      willChange: 'transform, opacity'
                                    }
                                  : undefined
                              }
                              animate={
                                resolvingMistakeId === m.id
                                  ? {
                                      x: resolveTargetOffset?.x ?? 0,
                                      y: resolveTargetOffset?.y ?? -240,
                                      scale: 0.12,
                                      opacity: [1, 1, 0]
                                    }
                                  : { x: 0, y: 0, scale: 1, opacity: 1 }
                              }
                              transition={
                                resolvingMistakeId === m.id
                                  ? {
                                      x: { duration: 0.52, ease: [0.25, 0.1, 0.25, 1] },
                                      y: { duration: 0.52, ease: [0.25, 0.1, 0.25, 1] },
                                      scale: { duration: 0.52, ease: [0.25, 0.1, 0.25, 1] },
                                      opacity: { duration: 0.52, times: [0, 0.78, 1], ease: 'easeOut' }
                                    }
                                  : {
                                      duration: 0.25,
                                      ease: [0.16, 1, 0.3, 1]
                                    }
                              }
                              onClick={() => setExpandedMistakeId(isExpanded ? null : m.id)}
                              className={`p-4 sm:p-5 rounded-3xl smoked-liquid-glass bg-slate-900/40 hover:bg-slate-900/60 border border-rose-400/25 hover:border-rose-400/45 shadow-[inset_0_1px_1px_rgba(255,255,255,0.08),0_8px_24px_rgba(0,0,0,0.28)] transition-colors duration-200 cursor-pointer antialiased [text-rendering:optimizeLegibility] relative overflow-hidden space-y-3 ${
                                isExpanded ? 'col-span-1 md:col-span-2 bg-slate-900/75 border-rose-400/50 shadow-[0_16px_36px_rgba(0,0,0,0.4)]' : ''
                              }`}
                            >
                              {/* NAGŁÓWEK KARTY BŁĘDU */}
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="px-3 py-1 rounded-full text-xs font-bold smoked-liquid-glass bg-rose-500/15 text-rose-100 border border-rose-400/35 transition-transform duration-200 hover:scale-105">
                                    {cleanSubject} • {cleanTopic}
                                  </span>

                                  {m.source === 'chat' ? (
                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold smoked-liquid-glass bg-sky-500/15 border border-sky-400/35 text-sky-200 flex items-center space-x-1">
                                      <MessageSquare className="w-2.5 h-2.5" />
                                      <span>Czat AI</span>
                                    </span>
                                  ) : m.source === 'quiz' ? (
                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold smoked-liquid-glass bg-violet-500/15 border border-violet-400/35 text-violet-200 flex items-center space-x-1">
                                      <Award className="w-2.5 h-2.5" />
                                      <span>Quiz</span>
                                    </span>
                                  ) : m.source === 'tutor' ? (
                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold smoked-liquid-glass bg-indigo-500/15 border border-indigo-400/35 text-indigo-200 flex items-center space-x-1">
                                      <Sparkles className="w-2.5 h-2.5" />
                                      <span>Tutor Maya</span>
                                    </span>
                                  ) : m.source === 'flashcards' ? (
                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold smoked-liquid-glass bg-amber-500/15 border border-amber-400/35 text-amber-200 flex items-center space-x-1">
                                      <Layers className="w-2.5 h-2.5" />
                                      <span>Fiszki</span>
                                    </span>
                                  ) : (
                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold smoked-liquid-glass bg-slate-500/15 border border-slate-400/35 text-slate-200 flex items-center space-x-1">
                                      <BookOpen className="w-2.5 h-2.5" />
                                      <span>{tGender('Wpis ucznia', 'Wpis uczennicy', userGender)}</span>
                                    </span>
                                  )}

                                  {m.frequency > 1 && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/25 text-rose-200 border border-rose-400/40">
                                      {m.frequency}x
                                    </span>
                                  )}
                                </div>

                                {isExpanded && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setExpandedMistakeId(null);
                                    }}
                                    className="px-2.5 py-1 rounded-full smoked-liquid-glass bg-white/[0.06] hover:bg-white/[0.14] border border-white/12 text-slate-300 hover:text-white text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer"
                                    title="Zwiń kartę"
                                  >
                                    <ChevronUp className="w-3.5 h-3.5" />
                                    <span>Zwiń</span>
                                  </button>
                                )}
                              </div>

                              {/* TREŚĆ BŁĘDU: CO TO ZA BŁĄD */}
                              <div className="p-3.5 rounded-2xl smoked-liquid-glass bg-rose-950/25 border border-rose-500/20 transition-colors space-y-1">
                                <span className="text-[11px] font-bold text-rose-300 uppercase tracking-wider flex items-center gap-1.5">
                                  <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                  <span>Co to za błąd:</span>
                                </span>
                                <p className={`text-xs sm:text-sm font-medium text-rose-100 leading-snug ${isExpanded ? 'whitespace-pre-wrap' : 'line-clamp-2'}`}>
                                  {m.mistakeDescription}
                                </p>
                              </div>

                              {/* SKĄD BŁĄD */}
                              <div className="p-3.5 rounded-2xl smoked-liquid-glass bg-white/[0.04] border border-white/10 space-y-1">
                                <span className="text-[11px] font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                                  <Compass className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                  <span>{tGender('Gdzie popełniłeś błąd:', 'Gdzie popełniłaś błąd:', userGender)}</span>
                                </span>
                                <p className="text-xs sm:text-sm font-semibold text-white">
                                  {sourceLabel}
                                </p>
                                <p className="text-xs text-slate-300">
                                  Dziedzina: <strong className="text-slate-100 font-semibold">{cleanSubject}</strong> • Zagadnienie: <strong className="text-slate-100 font-semibold">{cleanTopic}</strong>
                                </p>
                                {isExpanded && m.lastOccurred && (
                                  <span className="text-[10px] text-slate-400 pt-1 block">
                                    Ostatnie wystąpienie: {new Date(m.lastOccurred).toLocaleDateString('pl-PL')} o {new Date(m.lastOccurred).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}
                                  </span>
                                )}
                              </div>

                              {/* ROZWINIĘTE SZCZEGÓŁY (PŁYNNA HARMONIJKA Z ANIMATEPRESENCE) */}
                              <AnimatePresence initial={false}>
                                {isExpanded && (
                                  <motion.div
                                    key="mistake-expanded-body"
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }}
                                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                                    className="overflow-hidden space-y-3.5 pt-1"
                                  >
                                    {/* 1. GŁĘBSZA ANALIZA / ZŁOTA ZASADA */}
                                    {m.correction && (
                                      <div className="p-3.5 rounded-2xl smoked-liquid-glass bg-emerald-950/30 border border-emerald-500/35 space-y-1">
                                        <span className="text-[11px] font-bold text-emerald-300 uppercase tracking-wider flex items-center gap-1.5">
                                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                          <span>Złota zasada (jak trwale uniknąć tego błędu):</span>
                                        </span>
                                        <p className="text-xs sm:text-sm text-emerald-100 leading-relaxed font-medium whitespace-pre-wrap">
                                          {m.correction}
                                        </p>
                                      </div>
                                    )}

                                    {/* 2. DYNAMICZNA ANALIZA AI */}
                                    {aiMistakeAnalyses[m.id] && (
                                      <div className="p-3.5 rounded-2xl smoked-liquid-glass bg-indigo-950/40 border border-indigo-400/45 space-y-2">
                                        <span className="text-xs font-bold text-indigo-200 flex items-center gap-2">
                                          <Sparkles className={`w-4 h-4 text-indigo-400 ${aiMistakeAnalyses[m.id].loading ? 'animate-spin' : ''}`} />
                                          <span>Pogłębiona diagnoza toku rozumowania AI:</span>
                                        </span>
                                        {aiMistakeAnalyses[m.id].loading ? (
                                          <div className="flex items-center space-x-2 text-xs text-indigo-200 py-1.5">
                                            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                                            <span>AI analizuje schemat błędu i generuje rekomendację...</span>
                                          </div>
                                        ) : (
                                          <div className="space-y-1.5 text-xs text-slate-100 leading-relaxed">
                                            {aiMistakeAnalyses[m.id].whatHappened && (
                                              <p><strong className="text-indigo-300">Istota trudności:</strong> {aiMistakeAnalyses[m.id].whatHappened}</p>
                                            )}
                                            {aiMistakeAnalyses[m.id].whereHappened && (
                                              <p><strong className="text-amber-300">Kluczowy punkt:</strong> {aiMistakeAnalyses[m.id].whereHappened}</p>
                                            )}
                                            {aiMistakeAnalyses[m.id].howToAvoid && (
                                              <p><strong className="text-emerald-300">Wskazówka dla Ciebie:</strong> {aiMistakeAnalyses[m.id].howToAvoid}</p>
                                            )}
                                            {aiMistakeAnalyses[m.id].practicalTip && (
                                              <p><strong className="text-sky-300">Zalecany trening:</strong> {aiMistakeAnalyses[m.id].practicalTip}</p>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    {/* 3. PRZYCISKI AKCJI POGŁĘBIAJĄCYCH (BEZ DUBLOWANIA PRZYCISKU OPANOWANIA) */}
                                    <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2" onClick={(e) => e.stopPropagation()}>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <button
                                          type="button"
                                          onClick={() => handleAnalyzeMistakeWithAi(m)}
                                          disabled={aiMistakeAnalyses[m.id]?.loading}
                                          className="px-3.5 py-1.5 rounded-full smoked-liquid-glass bg-indigo-500/25 hover:bg-indigo-500/40 border border-indigo-400/45 text-indigo-100 hover:text-white text-xs font-semibold flex items-center space-x-1.5 transition-all duration-200 active:scale-95 cursor-pointer"
                                        >
                                          <Sparkles className={`w-3.5 h-3.5 text-amber-300 ${aiMistakeAnalyses[m.id]?.loading ? 'animate-spin' : ''}`} />
                                          <span>{aiMistakeAnalyses[m.id]?.whatHappened ? 'Odśwież analizę AI' : 'Przeanalizuj błąd z AI'}</span>
                                        </button>

                                        {(onStartTutorWithMistake || onStartTutorSession) && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (onStartTutorWithMistake) {
                                                const mistakeCtx: MistakeHandoffContext = {
                                                  mistakeId: m.id,
                                                  subject: cleanSubject,
                                                  topic: cleanTopic,
                                                  mistakeDescription: m.mistakeDescription,
                                                  source: m.source,
                                                  timestamp: m.lastOccurred,
                                                  correctAnswerOrRule: m.correction,
                                                  priorAnalysis: aiMistakeAnalyses[m.id] ? {
                                                    whatHappened: aiMistakeAnalyses[m.id].whatHappened,
                                                    whereHappened: aiMistakeAnalyses[m.id].whereHappened,
                                                    howToAvoid: aiMistakeAnalyses[m.id].howToAvoid,
                                                    practicalTip: aiMistakeAnalyses[m.id].practicalTip
                                                  } : undefined,
                                                  userId: account?.id || profile?.id || undefined
                                                };
                                                onStartTutorWithMistake(mistakeCtx);
                                              } else if (onStartTutorSession) {
                                                onStartTutorSession(`Przećwiczmy schemat błędu: ${m.mistakeDescription}`, cleanSubject);
                                              }
                                            }}
                                            className="px-3.5 py-1.5 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.16] text-slate-200 hover:text-white border border-white/12 text-xs font-semibold flex items-center space-x-1.5 transition-all duration-200 active:scale-95 cursor-pointer"
                                          >
                                            <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                                            <span>Przejdź z Tutorem</span>
                                          </button>
                                        )}

                                        <button
                                          type="button"
                                          onClick={() => handleExplainInChat(m)}
                                          className="px-3.5 py-1.5 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.16] text-slate-200 hover:text-white border border-white/12 text-xs font-semibold flex items-center space-x-1.5 transition-all duration-200 active:scale-95 cursor-pointer"
                                        >
                                          <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
                                          <span>Wytłumacz w czacie</span>
                                        </button>

                                        {m.source === 'chat' ? (
                                          <button
                                            type="button"
                                            onClick={() => handleShowInChat(m)}
                                            className="px-3 py-1.5 rounded-full smoked-liquid-glass bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 text-sky-200 text-xs font-semibold flex items-center space-x-1.5 transition-all cursor-pointer"
                                          >
                                            <MessageSquare className="w-3.5 h-3.5" />
                                            <span>Pokaż w czacie</span>
                                          </button>
                                        ) : m.source === 'quiz' ? (
                                          <button
                                            type="button"
                                            onClick={() => handleRetakeInQuiz(m)}
                                            className="px-3 py-1.5 rounded-full smoked-liquid-glass bg-violet-500/20 hover:bg-violet-500/35 border border-violet-400/40 text-violet-200 text-xs font-semibold flex items-center space-x-1.5 transition-all cursor-pointer"
                                          >
                                            <Award className="w-3.5 h-3.5" />
                                            <span>Przejdź do quizu</span>
                                          </button>
                                        ) : m.source === 'flashcards' ? (
                                          <button
                                            type="button"
                                            onClick={() => handlePracticeInFlashcards(m)}
                                            className="px-3 py-1.5 rounded-full smoked-liquid-glass bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200 text-xs font-semibold flex items-center space-x-1.5 transition-all cursor-pointer"
                                          >
                                            <Layers className="w-3.5 h-3.5" />
                                            <span>Przejdź do fiszek</span>
                                          </button>
                                        ) : null}

                                        <button
                                          type="button"
                                          onClick={() => handleToggleReviewQueue(m.id, m.reviewedInReviewQueue)}
                                          className={`px-3 py-1.5 rounded-full text-xs font-semibold smoked-liquid-glass transition-all flex items-center space-x-1.5 cursor-pointer ${
                                            m.reviewedInReviewQueue
                                              ? 'bg-amber-500/25 text-amber-200 border border-amber-400/45'
                                              : 'bg-white/[0.08] hover:bg-white/[0.16] text-slate-300 hover:text-white border border-white/12'
                                          }`}
                                        >
                                          <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                                          <span>{m.reviewedInReviewQueue ? 'W powtórce ✓' : 'Dodaj do powtórki'}</span>
                                        </button>
                                      </div>
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>

                              {/* DOLNY PASEK KARTY: MIKRO DRUCZEK PO LEWEJ, PRZYCISK OPANOWANIA I KOSZ PO PRAWEJ (ZAWSZE W TYM SAMYM MIEJSCU) */}
                              <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.07] text-[10px] text-slate-400/70 select-none">
                                <span className="tracking-wide">
                                  {isExpanded ? 'Kliknij, aby zwinąć' : 'Kliknij, aby rozwinąć'}
                                </span>

                                <div className="flex items-center space-x-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                                  <MorphingResolveButton
                                    isResolving={resolvingMistakeId === m.id}
                                    onResolve={() => startResolvingAnimation(m.id)}
                                    title={tGender('Oznacz jako opanowany', 'Oznacz jako opanowany', userGender)}
                                  />

                                  {confirmDeleteMistakeId === m.id ? (
                                    <div className="flex items-center space-x-1.5 px-3 py-1 rounded-full smoked-liquid-glass bg-slate-900/90 border border-rose-400/40 shadow-xl animate-fadeIn">
                                      <span className="text-[10px] font-medium text-rose-200 whitespace-nowrap">
                                        {tGender('Czy na pewno chciałbyś usunąć?', 'Czy na pewno chciałabyś usunąć?', userGender)}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setConfirmDeleteMistakeId(null);
                                          handleDeleteMistake(m.id);
                                        }}
                                        className="px-2.5 py-0.5 rounded-full bg-rose-500 hover:bg-rose-400 text-white text-[10px] font-bold shadow-md transition-all cursor-pointer"
                                      >
                                        Tak
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteMistakeId(null)}
                                        className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 text-[10px] font-medium transition-all cursor-pointer"
                                      >
                                        Nie
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteMistakeId(m.id)}
                                      className="group/trash p-1.5 rounded-full smoked-liquid-glass bg-white/[0.05] hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-white/12 hover:border-rose-400/40 transition-all duration-200 cursor-pointer"
                                      title={tGender('Usuń ten wpis', 'Usuń ten wpis', userGender)}
                                    >
                                      <AnimatedTrashIcon className="w-3.5 h-3.5 text-slate-400 group-hover/trash:text-rose-300" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </motion.div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ========================================================
                  TAB 3: DO POWTÓRKI (FISZKI I ZAGADNIENIA WYMAGAJĄCE UTRWALENIA)
                 ======================================================== */}
              {postepySubTab === 'powtorki' && (
                <div className="space-y-5 animate-fadeIn">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center space-x-2">
                      <RotateCcw className="w-4 h-4" />
                      <span>Kolejka zagadnień do powtórki ({cardsToReview.length + reviewQueueMistakes.length}):</span>
                    </span>

                    {cardsToReview.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveStudyDeckId(null);
                          setActiveStudyCards(cardsToReview);
                          setActiveStudyTitle('Powtórka fiszek do opanowania');
                          handleSubSectionChangeWithHistory('fiszki');
                        }}
                        className="px-5 py-2 rounded-full smoked-liquid-glass bg-amber-500/25 hover:bg-amber-500/40 border border-amber-400/45 text-amber-100 hover:text-white text-xs font-semibold flex items-center space-x-2 shadow-[inset_0_1px_1px_rgba(255,255,255,0.3),0_8px_22px_rgba(245,158,11,0.28)] transition-all duration-200 active:scale-95 self-start sm:self-auto cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current text-amber-300" />
                        <span>Rozpocznij powtórkę wszystkich ({cardsToReview.length})</span>
                      </button>
                    )}
                  </div>

                  {/* FILTRY TEMATYCZNE I PRZEDMIOTOWE DO POWTÓRKI */}
                  {(cardsToReview.length > 0 || reviewQueueMistakes.length > 0) && (
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
                      {['all', ...Array.from(new Set([
                        ...cardsToReview.map(c => resolveMistakeSubject(c.category || 'Ogólne')),
                        ...reviewQueueMistakes.map(m => resolveMistakeSubject(m.subject))
                      ]))].map(cat => {
                        const count = (cat === 'all')
                          ? cardsToReview.length + reviewQueueMistakes.length
                          : cardsToReview.filter(c => resolveMistakeSubject(c.category || 'Ogólne') === cat).length +
                            reviewQueueMistakes.filter(m => resolveMistakeSubject(m.subject) === cat).length;
                        if (count === 0 && cat !== 'all') return null;

                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setReviewSubjectFilter(cat)}
                            className={`px-3 py-1 rounded-full text-xs font-semibold smoked-liquid-glass transition-colors shrink-0 cursor-pointer ${
                              reviewSubjectFilter === cat
                                ? 'bg-amber-500/35 text-white border border-amber-400/55 shadow-sm'
                                : 'bg-white/[0.05] hover:bg-white/[0.12] text-slate-300 border border-white/10'
                            }`}
                          >
                            {cat === 'all' ? 'Wszystkie tematy' : cat} ({count})
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {cardsToReview.length === 0 && reviewQueueMistakes.length === 0 ? (
                    <div className="p-8 rounded-3xl smoked-liquid-glass border border-white/12 text-center space-y-3">
                      <div className="w-12 h-12 rounded-full bg-amber-500/15 text-amber-400 flex items-center justify-center mx-auto border border-amber-500/30">
                        <CheckCircle2 className="w-6 h-6" />
                      </div>
                      <h4 className="text-base font-bold text-white">Kolejka powtórek jest pusta</h4>
                      <p className="text-xs text-slate-400 max-w-md mx-auto">
                        Wszystkie fiszki są opanowane, a trudne punkty zaktualizowane. Możesz dodać nowe zagadnienie przyciskiem "Dodaj do powtórki".
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-5">
                      {/* Trudne punkty w kolejce powtórek */}
                      {reviewQueueMistakes.filter(m => reviewSubjectFilter === 'all' || resolveMistakeSubject(m.subject) === reviewSubjectFilter).length > 0 && (
                        <div className="space-y-3">
                          <span className="text-xs font-semibold text-slate-300 block">
                            Punkty trudności oznaczone do powtórki:
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            {reviewQueueMistakes
                              .filter(m => reviewSubjectFilter === 'all' || resolveMistakeSubject(m.subject) === reviewSubjectFilter)
                              .map((m, idx) => (
                                <motion.div
                                  key={`review-${m.id}-${idx}`}
                                  data-mistake-id={m.id}
                                  layout={resolvingMistakeId !== m.id}
                                  style={
                                    resolvingMistakeId === m.id
                                      ? {
                                          zIndex: 60,
                                          pointerEvents: 'none',
                                          willChange: 'transform, opacity'
                                        }
                                      : undefined
                                  }
                                  animate={
                                    resolvingMistakeId === m.id
                                      ? {
                                          x: resolveTargetOffset?.x ?? 0,
                                          y: resolveTargetOffset?.y ?? -240,
                                          scale: 0.12,
                                          opacity: [1, 1, 0]
                                        }
                                      : { x: 0, y: 0, scale: 1, opacity: 1 }
                                  }
                                  transition={
                                    resolvingMistakeId === m.id
                                      ? {
                                          x: { duration: 0.52, ease: [0.25, 0.1, 0.25, 1] },
                                          y: { duration: 0.52, ease: [0.25, 0.1, 0.25, 1] },
                                          scale: { duration: 0.52, ease: [0.25, 0.1, 0.25, 1] },
                                          opacity: { duration: 0.52, times: [0, 0.78, 1], ease: 'easeOut' }
                                        }
                                      : {
                                          duration: 0.25,
                                          ease: [0.16, 1, 0.3, 1]
                                        }
                                  }
                                  className="p-5 rounded-3xl smoked-liquid-glass border border-amber-400/35 hover:border-amber-300/60 bg-amber-950/20 space-y-3 flex flex-col justify-between transition-colors duration-200 shadow-xl antialiased [text-rendering:optimizeLegibility]"
                                >
                                  <div className="space-y-2">
                                    <div className="flex items-center justify-between text-xs gap-2">
                                      <span className="px-3 py-0.5 rounded-full font-bold smoked-liquid-glass bg-amber-500/20 text-amber-200 border border-amber-400/35 text-[10px]">
                                        {resolveMistakeSubject(m.subject)} • {resolveMistakeSubject(m.topic)}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleToggleReviewQueue(m.id, true)}
                                        className="px-2.5 py-0.5 rounded-full smoked-liquid-glass bg-white/[0.05] hover:bg-white/[0.12] border border-white/10 text-slate-300 hover:text-white text-[10px] font-medium transition-all cursor-pointer"
                                      >
                                        Usuń z kolejki
                                      </button>
                                    </div>
                                    <p className="text-xs sm:text-sm font-semibold text-white leading-relaxed">{m.mistakeDescription}</p>
                                    <p className="text-[11px] text-emerald-200 bg-emerald-950/30 p-3 rounded-2xl border border-emerald-500/25 leading-relaxed">
                                      💡 {m.correction}
                                    </p>
                                  </div>

                                  <div className="pt-1 flex items-center justify-between">
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRemoveFromQueue({ id: m.id, type: 'mistake', title: m.mistakeDescription })}
                                      className="group/trash p-2 rounded-full smoked-liquid-glass hover:bg-rose-500/20 border border-white/10 hover:border-rose-400/40 text-slate-400 hover:text-rose-300 transition-all cursor-pointer"
                                      title="Usuń z kolejki powtórek"
                                    >
                                      <AnimatedTrashIcon className="w-3.5 h-3.5 text-slate-400 group-hover/trash:text-rose-300" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => startResolvingAnimation(m.id)}
                                      className="flex items-center gap-1.5 px-4 py-1.5 rounded-full smoked-liquid-glass bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/45 text-emerald-100 hover:text-white text-xs font-semibold transition-all duration-200 cursor-pointer active:scale-95"
                                    >
                                      <AnimatedCircularCheckmark isCompleted={true} className="w-3.5 h-3.5 text-emerald-300" />
                                      <span>Oznacz jako opanowany</span>
                                    </button>
                                  </div>
                                </motion.div>
                              ))}
                          </div>
                        </div>
                      )}

                      {/* Fiszki do powtórki: Kliknięcie pojedynczej fiszki rozpoczyna jej indywidualną powtórkę */}
                      {cardsToReview.filter(c => reviewSubjectFilter === 'all' || resolveMistakeSubject(c.category || 'Ogólne') === reviewSubjectFilter).length > 0 && (
                        <div className="space-y-3">
                          <span className="text-xs font-semibold text-slate-300 block">
                            Fiszki wymagające powtórki (kliknij wybraną, aby powtórzyć pojedynczo):
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            {cardsToReview
                              .filter(c => reviewSubjectFilter === 'all' || resolveMistakeSubject(c.category || 'Ogólne') === reviewSubjectFilter)
                              .map((c, idx) => (
                                <div
                                  key={`card-${c.id}-${idx}`}
                                  onClick={() => {
                                    setActiveStudyDeckId(null);
                                    setActiveStudyCards([c]);
                                    setActiveStudyTitle(`Powtórka fiszki: ${c.front.slice(0, 32)}...`);
                                    handleSubSectionChangeWithHistory('fiszki');
                                  }}
                                  className="group p-5 rounded-3xl smoked-liquid-glass border border-amber-400/30 hover:border-amber-300/60 bg-amber-950/15 space-y-2.5 transition-colors duration-200 cursor-pointer shadow-xl antialiased [text-rendering:optimizeLegibility]"
                                >
                                  <div className="flex items-center justify-between text-[10px] text-amber-300">
                                    <span className="px-2.5 py-0.5 rounded-full smoked-liquid-glass bg-amber-500/20 border border-amber-400/30 font-semibold uppercase tracking-wider">
                                      {resolveMistakeSubject(c.category || 'Ogólne')}
                                    </span>
                                    <span className="px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-amber-200 font-semibold">
                                      Do opanowania {c.wrongCount > 0 ? `(powtórek: ${c.wrongCount})` : ''}
                                    </span>
                                  </div>
                                  <p className="text-white text-xs sm:text-sm font-bold leading-snug">{c.front}</p>
                                  <p className="text-xs text-slate-200 smoked-liquid-glass bg-white/[0.04] p-3 rounded-2xl border border-white/10 leading-relaxed">
                                    {c.back}
                                  </p>
                                  <div className="flex items-center justify-between text-[11px] pt-1">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setConfirmRemoveFromQueue({ id: c.id, type: 'card', title: c.front });
                                      }}
                                      className="group/trash p-2 rounded-full smoked-liquid-glass hover:bg-rose-500/20 border border-white/10 hover:border-rose-400/40 text-slate-400 hover:text-rose-300 transition-all cursor-pointer"
                                      title="Usuń z kolejki powtórek"
                                    >
                                      <AnimatedTrashIcon className="w-3.5 h-3.5 text-slate-400 group-hover/trash:text-rose-300" />
                                    </button>

                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleCardMarkMastered(c.id);
                                        }}
                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full smoked-liquid-glass bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-200 hover:text-white text-[11px] font-semibold transition-all cursor-pointer active:scale-95"
                                        title="Oznacz jako opanowane"
                                      >
                                        <AnimatedCircularCheckmark isCompleted={true} className="w-3.5 h-3.5 text-emerald-300" />
                                        <span>Opanowane</span>
                                      </button>
                                      <span className="flex items-center gap-1 text-amber-300/90 text-xs font-semibold">
                                        <Play className="w-3 h-3 fill-current text-amber-400" />
                                        Ćwicz
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ========================================================
                  TAB 4: OPANOWANE (AUTOMATYCZNIE I RĘCZNIE ZALICZONE)
                 ======================================================== */}
              {postepySubTab === 'opanowane' && (
                <div className="space-y-5 animate-fadeIn">
                  <div className="flex items-center justify-between pb-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center space-x-2">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Opanowane zagadnienia i rozwiązane trudności ({masteredCards.length + resolvedMistakes.length}):</span>
                    </span>
                  </div>

                  {/* ROZWIĄZANE BŁĘDY Z INFORMACJĄ O AUTOMATYCZNYM OPANOWANIU */}
                  {resolvedMistakes.length > 0 && (
                    <div className="space-y-3">
                      <span className="text-xs font-semibold text-slate-300 block">
                        Opanowane trudności (automatycznie i ręcznie):
                      </span>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        {resolvedMistakes.map((m, idx) => (
                          <div
                            key={`resolved-${m.id}-${idx}`}
                            data-mistake-id={m.id}
                            className="p-5 rounded-3xl smoked-liquid-glass bg-emerald-950/20 border border-emerald-400/35 hover:border-emerald-300/60 space-y-3 transition-colors duration-200 shadow-xl flex flex-col justify-between antialiased [text-rendering:optimizeLegibility]"
                          >
                            <div className="space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="px-3 py-0.5 rounded-full text-[10px] font-bold smoked-liquid-glass bg-emerald-500/20 text-emerald-200 border border-emerald-400/35">
                                    {resolveMistakeSubject(m.subject)} • {resolveMistakeSubject(m.topic)}
                                  </span>
                                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 flex items-center space-x-1">
                                    <Check className="w-3 h-3" />
                                    <span>Opanowano</span>
                                  </span>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleReopenMistake(m.id)}
                                  className="px-3 py-1 rounded-full smoked-liquid-glass bg-white/[0.06] hover:bg-white/[0.14] border border-white/12 text-[11px] font-medium text-slate-300 hover:text-white transition-all cursor-pointer"
                                >
                                  Przywróć do nauki
                                </button>
                              </div>

                              <p className="text-xs sm:text-sm font-semibold text-white leading-relaxed">{m.mistakeDescription}</p>
                              {m.correction && (
                                <p className="text-xs text-emerald-200/90 leading-relaxed">
                                  💡 {m.correction}
                                </p>
                              )}
                            </div>

                            {/* POWÓD AUTOMATYCZNEGO OPANOWANIA */}
                            <div className="text-[11px] text-emerald-200 smoked-liquid-glass bg-emerald-950/35 px-3.5 py-2.5 rounded-2xl border border-emerald-400/25 flex flex-wrap items-center justify-between gap-2">
                              <span>✨ {m.resolvedReason || 'Zweryfikowano poprawność w aplikacji'}</span>
                              {m.resolvedAt && (
                                <span className="text-slate-400 text-[10px]">
                                  {new Date(m.resolvedAt).toLocaleDateString('pl-PL')} {new Date(m.resolvedAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* OPANOWANE FISZKI */}
                  <div className="space-y-3 pt-2">
                    <span className="text-xs font-semibold text-slate-300 block">
                      Opanowane fiszki ({masteredCards.length}):
                    </span>
                    {masteredCards.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {masteredCards.map((c) => (
                          <div
                            key={c.id}
                            className="p-4 rounded-3xl smoked-liquid-glass bg-emerald-950/15 border border-emerald-400/30 hover:border-emerald-300/55 transition-colors duration-200 space-y-1.5 shadow-lg antialiased [text-rendering:optimizeLegibility]"
                          >
                            <div className="flex items-center justify-between text-[10px]">
                              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 font-semibold flex items-center space-x-1">
                                <Check className="w-3 h-3" />
                                <span>Opanowana</span>
                              </span>
                              <span className="text-slate-400 font-medium">
                                {resolveMistakeSubject(c.category || 'Fiszka')}
                              </span>
                            </div>
                            <p className="text-xs font-bold text-white leading-snug">{c.front}</p>
                            <p className="text-[11px] text-emerald-200/90 leading-relaxed">{c.back}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-6 rounded-3xl smoked-liquid-glass border border-white/10 text-center">
                        <p className="text-xs text-slate-400 italic">Gdy opanujesz fiszki, pojawią się tutaj w przejrzystych kartach.</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
            )
          )}

          {/* ========================================================
              5. SUBSEKCJA: CELE EDUKACYJNE (GOAL SERVICE & AUTOMATYCZNY POSTĘP)
             ======================================================== */}
          {subSection === 'cele' && (
            isLockedByMode ? (
              <div className="min-h-[420px] flex items-center justify-center py-6">
                <PersonalizationLockCard
                  title="Cele edukacyjne wymagają personalizacji"
                  description="Moduł Celów Edukacyjnych wymaga ukończenia personalizacji Kerykio Learn. Spersonalizuj profil, aby wyznaczać cele, terminy i śledzić automatyczny postęp."
                  onOpenPersonalization={onOpenPersonalization}
                  onBack={onNavigateToTab ? () => onNavigateToTab('chat') : undefined}
                />
              </div>
            ) : (
            <div className="relative min-h-[420px]">
              <div className="space-y-6 animate-fadeIn pb-12 transition-all">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2">
                  <div>
                    <h2 className="text-xl font-bold text-white flex items-center space-x-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                      <span>Moje Cele Edukacyjne</span>
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Planuj cele ze zdefiniowanymi tematami i terminami. Postęp oblicza się automatycznie na podstawie quizów i opanowanych fiszek.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setAiGoalTopic('');
                      setAiGoalSubject(settings.tutorSettings?.subject || profile?.interests?.[0] || 'Matematyka');
                      setAiGoalIntent('');
                      setAiGoalTimeframe('1 tydzień');
                      setGeneratedGoalProposal(null);
                      setGoalGenProgress(0);
                      setGoalGenError(null);
                      setIsAiGoalModalOpen(true);
                    }}
                    className="flex items-center space-x-1.5 px-3 py-1.5 sm:px-4 sm:py-2 rounded-full bg-gradient-to-r from-purple-600/30 via-indigo-600/30 to-purple-600/30 hover:from-purple-600/45 hover:to-indigo-600/45 border border-purple-400/40 hover:border-purple-300/70 text-purple-100 text-xs font-semibold shadow-md shadow-purple-950/30 backdrop-blur-xl transition-all duration-300 active:scale-95 whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-300 animate-pulse shrink-0" />
                    <span className="whitespace-nowrap">Generuj cel z AI</span>
                  </button>
                </div>

              {/* Formularz dodania nowego celu (Apple Liquid Glass + personalizacja, notatki i załączniki) */}
              <form
                onSubmit={handleAddGoal}
                className="p-5 sm:p-6 rounded-3xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.16),0_12px_36px_rgba(0,0,0,0.35)] space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-bold text-white flex items-center space-x-2">
                    <span className="w-7 h-7 rounded-full bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center text-emerald-300 shadow-[inset_0_1px_1px_rgba(255,255,255,0.2)]">
                      <Plus className="w-4 h-4" />
                    </span>
                    <span>Wyznacz spersonalizowany cel edukacyjny</span>
                  </span>
                  {profile?.preferredName && (
                    <span className="px-3 py-1 rounded-full bg-white/[0.06] border border-white/10 text-[11px] font-medium text-slate-300">
                      Profil: <strong className="text-emerald-300">{profile.preferredName}</strong> ({profile.schoolField || profile.educationLevel || 'Edukacja'})
                    </span>
                  )}
                </div>

                {/* Wiersz 1: Nazwa celu + Termin */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-medium text-slate-400 block mb-1 pl-1">Tytuł celu:</label>
                    <input
                      type="text"
                      value={newGoalTitle}
                      onChange={(e) => setNewGoalTitle(e.target.value)}
                      placeholder="np. Opanować planimetrię i geometrię do matury..."
                      className="w-full bg-white/[0.04] border border-white/12 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400/60 transition-colors"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-400 block mb-1 pl-1">Termin realizacji:</label>
                    <input
                      type="date"
                      value={newGoalDeadline}
                      onChange={(e) => setNewGoalDeadline(e.target.value)}
                      className="w-full bg-white/[0.04] border border-white/12 rounded-2xl px-3.5 py-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-400/60 transition-colors"
                    />
                  </div>
                </div>

                {/* Wiersz 2: Kategoria + Przedmiot + Opis */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[11px] font-medium text-slate-400 block mb-1 pl-1">Kategoria celu:</label>
                    <LiquidGlassSelect
                      value={newGoalCategory}
                      onChange={setNewGoalCategory}
                      ariaLabel="Kategoria celu"
                      options={[
                        'Sprawdzian',
                        'Kartkówka',
                        'Kolokwium',
                        { value: 'Egzamin', label: 'Egzamin / Matura' },
                        'Powtórka',
                        'Ogólny rozwój',
                      ]}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-400 block mb-1 pl-1">Przedmiot / Dziedzina:</label>
                    <LiquidGlassSelect
                      value={newGoalSubject}
                      onChange={setNewGoalSubject}
                      ariaLabel="Przedmiot lub dziedzina"
                      options={subjectsList}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-medium text-slate-400 block mb-1 pl-1">Cel szczegółowy / kontekst:</label>
                    <input
                      type="text"
                      value={newGoalDescription}
                      onChange={(e) => setNewGoalDescription(e.target.value)}
                      placeholder="np. Skupić się na zadaniach otwartych i dowodach geometrycznych..."
                      className="w-full bg-white/[0.04] border border-white/12 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400/60"
                    />
                  </div>
                </div>

                {/* Wiersz 3: Notatki własne oraz załączniki do celu */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-medium text-slate-400 block mb-1 pl-1">
                      Notatki i materiały do celu (opcjonalnie):
                    </label>
                    <textarea
                      rows={2}
                      value={newGoalNotes}
                      onChange={(e) => setNewGoalNotes(e.target.value)}
                      placeholder="Wpisz własne notatki, wymagania egzaminacyjne, wzory lub zagadnienia z lekcji..."
                      className="w-full bg-white/[0.04] border border-white/12 rounded-2xl px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400/60 resize-none"
                    />
                  </div>
                  <div className="flex flex-col justify-between">
                    <label className="text-[11px] font-medium text-slate-400 block mb-1 pl-1">
                      Załączniki (pliki, zdjęcia, PDF, TXT):
                    </label>
                    <div className="space-y-2">
                      <input
                        ref={goalFileInputRef}
                        type="file"
                        multiple
                        accept=".txt,.md,.pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                        onChange={handleGoalAttachmentUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => goalFileInputRef.current?.click()}
                        className="w-full py-2 px-3.5 rounded-full smoked-liquid-glass bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 hover:border-white/30 text-xs font-semibold text-slate-200 hover:text-white flex items-center justify-center space-x-2 transition-all active:scale-95 cursor-pointer"
                      >
                        <Paperclip className="w-3.5 h-3.5 text-emerald-300" />
                        <span>Dołącz plik lub notatkę ({newGoalAttachments.length})</span>
                      </button>
                      {newGoalAttachments.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 max-h-16 overflow-y-auto">
                          {newGoalAttachments.map((att) => (
                            <span
                              key={att.id}
                              className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] text-emerald-200"
                            >
                              <FileText className="w-3 h-3 shrink-0" />
                              <span className="truncate max-w-[110px]">{att.name}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setNewGoalAttachments((prev) => prev.filter((a) => a.id !== att.id))
                                }
                                className="text-slate-400 hover:text-rose-400 ml-1 font-bold cursor-pointer"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Podpowiedzi ze spersonalizowanego profilu */}
                {(profile?.subjects?.length || profile?.interests?.length) ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10px] text-slate-400 font-medium mr-1">Szybkie sugestie z profilu:</span>
                    {[...(profile?.subjects || []), ...(profile?.interests || [])].slice(0, 5).map((item, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          if (!newGoalTitle.trim()) {
                            setNewGoalTitle(`Opanować: ${item}`);
                          } else {
                            setNewGoalDescription((prev) => (prev ? `${prev}, ${item}` : `Zagadnienie: ${item}`));
                          }
                        }}
                        className="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-emerald-500/20 border border-white/10 hover:border-emerald-400/35 text-[10px] text-slate-300 hover:text-emerald-200 transition-all hover:scale-105 cursor-pointer"
                      >
                        + {item}
                      </button>
                    ))}
                  </div>
                ) : null}

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={!newGoalTitle.trim()}
                    className="px-6 py-2.5 rounded-full smoked-liquid-glass bg-emerald-500/25 hover:bg-emerald-500/40 disabled:opacity-40 border border-emerald-400/45 hover:border-emerald-300/70 text-emerald-100 hover:text-white text-xs font-bold shadow-[inset_0_1px_1px_rgba(255,255,255,0.3),0_8px_20px_rgba(16,185,129,0.28)] transition-all duration-200 active:scale-95 flex items-center space-x-2 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Zapisz cel edukacyjny</span>
                  </button>
                </div>
              </form>

              {/* Ukryty input dla dodawania załączników bezpośrednio do istniejącej karty celu */}
              <input
                ref={cardGoalFileInputRef}
                type="file"
                multiple
                accept=".txt,.md,.pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                onChange={handleCardGoalAttachmentUpload}
                className="hidden"
              />

              {/* Lista celów */}
              {goals.length === 0 ? (
                <div className="p-8 sm:p-12 rounded-3xl smoked-liquid-glass border border-white/12 text-center space-y-3 max-w-md mx-auto shadow-xl">
                  <CheckCircle2 className="w-12 h-12 text-emerald-400/50 mx-auto" />
                  <h3 className="text-sm font-bold text-white">Brak zdefiniowanych celów</h3>
                  <p className="text-xs text-slate-400">
                    Dodaj swój pierwszy cel edukacyjny powyżej, aby Kerykio Learn mógł automatycznie dopasowywać quizy, fiszki i tempo nauki.
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {goals.map((g) => {
                    const isDone = g.completed;
                    const percent = g.progressPercent;
                    const urgency = goalService.getDeadlineStatus(g.targetDate);
                    const isEditingNotes = editingGoalNotesId === g.id;

                    return (
                      <div
                        key={g.id}
                        className={`p-5 sm:p-6 rounded-3xl smoked-liquid-glass border text-xs space-y-4 transition-colors duration-200 shadow-[inset_0_1px_1px_rgba(255,255,255,0.16),0_12px_32px_rgba(0,0,0,0.32)] ${
                          isDone
                            ? 'bg-emerald-950/25 border-emerald-500/35'
                            : 'border-white/12 hover:border-emerald-400/40'
                        }`}
                      >
                        {/* NAGŁÓWEK KARTY CELU */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                                {g.category}
                              </span>
                              {g.subject && (
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-white/[0.06] border border-white/10 text-slate-200">
                                  {g.subject}
                                </span>
                              )}
                              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${urgency.accentClass}`}>
                                {urgency.label}
                              </span>
                              {g.source === 'chat' && (
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-indigo-500/15 border border-indigo-400/30 text-indigo-300">
                                  Utworzony w Czacie AI
                                </span>
                              )}
                              {g.savedInNotebook && (
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/15 border border-amber-400/30 text-amber-200">
                                  ✓ W notatniku
                                </span>
                              )}
                            </div>

                            <h3 className={`text-base sm:text-lg font-bold ${isDone ? 'line-through text-slate-400' : 'text-white'}`}>
                              {g.title}
                            </h3>

                            {g.description && (
                              <p className="text-xs text-slate-300/90 leading-relaxed">{g.description}</p>
                            )}
                          </div>

                          <div className="flex items-center space-x-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleShareGoal(g)}
                              className="group p-2 rounded-full smoked-liquid-glass bg-white/[0.05] hover:bg-cyan-500/20 border border-white/12 hover:border-cyan-400/40 text-slate-300 hover:text-cyan-200 transition-all duration-200 active:scale-95 cursor-pointer"
                              title="Udostępnij lub skopiuj cel"
                            >
                              <Share2 className="w-3.5 h-3.5 transition-transform duration-200 group-hover:rotate-12 group-hover:scale-110" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddGoalToCalendar(g)}
                              className="group p-2 rounded-full smoked-liquid-glass bg-white/[0.05] hover:bg-amber-500/20 border border-white/12 hover:border-amber-400/40 text-slate-300 hover:text-amber-200 transition-all duration-200 active:scale-95 cursor-pointer"
                              title="Dodaj cel do Kalendarza"
                            >
                              <Calendar className="w-3.5 h-3.5 transition-transform duration-200 group-hover:-rotate-6 group-hover:scale-110" />
                            </button>
                            {confirmDeleteGoalId === g.id ? (
                              <div className="flex items-center space-x-1.5 px-2.5 py-1 rounded-full smoked-liquid-glass bg-rose-950/60 border border-rose-400/50 animate-fadeIn">
                                <span className="text-[11px] font-semibold text-rose-200">Usunąć cel?</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteGoalId(null);
                                    handleDeleteGoal(g.id);
                                  }}
                                  className="px-2.5 py-0.5 rounded-full bg-rose-500 hover:bg-rose-400 text-white text-[11px] font-bold transition-all cursor-pointer"
                                >
                                  Tak
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteGoalId(null)}
                                  className="px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 text-[11px] font-medium transition-all cursor-pointer"
                                >
                                  Nie
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteGoalId(g.id)}
                                className="group/trash p-2 rounded-full smoked-liquid-glass bg-white/[0.05] hover:bg-rose-500/20 border border-white/12 hover:border-rose-400/40 text-slate-400 hover:text-rose-300 transition-all duration-200 active:scale-95 cursor-pointer"
                                title="Usuń cel"
                              >
                                <AnimatedTrashIcon className="w-3.5 h-3.5 text-slate-400 group-hover/trash:text-rose-300" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* TEMATY POWIĄZANE Z CELEM (W KAPSUŁKACH) */}
                        <div className="space-y-2.5 p-4 rounded-2xl bg-white/[0.03] border border-white/10">
                          <span className="text-[11px] font-semibold text-slate-300 block">
                            Tematy wchodzące w skład celu:
                          </span>

                          <div className="flex flex-wrap items-center gap-2">
                            {(g.topics || []).map((topic, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[11px] text-emerald-200 font-medium"
                              >
                                <span>#{topic}</span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveTopicFromGoal(g.id, topic)}
                                  className="text-slate-400 hover:text-rose-400 ml-1 font-bold cursor-pointer"
                                  title="Usuń temat"
                                >
                                  ×
                                </button>
                              </span>
                            ))}

                            <div className="inline-flex items-center space-x-1.5">
                              <input
                                type="text"
                                value={goalTopicInputs[g.id] || ''}
                                onChange={(e) =>
                                  setGoalTopicInputs((prev) => ({ ...prev, [g.id]: e.target.value }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAddTopicToGoal(g.id);
                                  }
                                }}
                                placeholder="+ Dodaj temat..."
                                className="bg-white/[0.05] border border-white/15 rounded-full px-3 py-1 text-[11px] text-white placeholder-slate-400 focus:outline-none focus:border-emerald-400 w-36"
                              />
                              <button
                                type="button"
                                onClick={() => handleAddTopicToGoal(g.id)}
                                className="w-7 h-7 flex items-center justify-center text-emerald-300 hover:text-white rounded-full bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/30 transition-all hover:scale-105 active:scale-95 cursor-pointer"
                                title="Dodaj temat"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* NOTATKI I ZAŁĄCZNIKI DO CELU */}
                        {(g.notes || (g.attachments && g.attachments.length > 0) || isEditingNotes) && (
                          <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-slate-300 flex items-center space-x-1.5">
                                <FileText className="w-3.5 h-3.5 text-emerald-400" />
                                <span>Notatki i załączone materiały:</span>
                              </span>
                              {!isEditingNotes && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingGoalNotesId(g.id);
                                    setEditingGoalNotesText(g.notes || '');
                                  }}
                                  className="text-[11px] text-emerald-300 hover:text-white font-medium cursor-pointer"
                                >
                                  Edytuj notatkę
                                </button>
                              )}
                            </div>

                            {isEditingNotes ? (
                              <div className="space-y-2">
                                <textarea
                                  rows={3}
                                  value={editingGoalNotesText}
                                  onChange={(e) => setEditingGoalNotesText(e.target.value)}
                                  placeholder="Wpisz notatki do tego celu, najważniejsze wzory lub wytyczne..."
                                  className="w-full bg-slate-950/70 border border-white/15 rounded-2xl p-3 text-xs text-white focus:outline-none focus:border-emerald-400"
                                />
                                <div className="flex justify-end space-x-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingGoalNotesId(null)}
                                    className="px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 text-[11px] font-semibold cursor-pointer"
                                  >
                                    Anuluj
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveGoalNotes(g.id)}
                                    className="px-4 py-1.5 rounded-full bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/40 text-emerald-100 hover:text-white text-[11px] font-semibold cursor-pointer"
                                  >
                                    Zapisz notatkę
                                  </button>
                                </div>
                              </div>
                            ) : (
                              g.notes && (
                                <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed bg-white/[0.02] p-3 rounded-xl border border-white/5">
                                  {g.notes}
                                </p>
                              )
                            )}

                            {g.attachments && g.attachments.length > 0 && (
                              <div className="flex flex-wrap gap-2 pt-1">
                                {g.attachments.map((att) => (
                                  <div
                                    key={att.id}
                                    className="inline-flex items-center space-x-2 px-3 py-1.5 rounded-full bg-white/[0.05] border border-white/12 text-[11px] text-slate-200"
                                  >
                                    <Paperclip className="w-3 h-3 text-emerald-400 shrink-0" />
                                    <span className="truncate max-w-[160px]">{att.name}</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextAtt = (g.attachments || []).filter((a) => a.id !== att.id);
                                        goalService.updateGoal(g.id, { attachments: nextAtt });
                                        setGoals(goalService.getGoals());
                                      }}
                                      className="text-slate-400 hover:text-rose-400 ml-1 font-bold cursor-pointer"
                                      title="Usuń załącznik"
                                    >
                                      ×
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* AUTOMATYCZNY PASEK POSTĘPU */}
                        <div className="space-y-1.5">
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-300 font-medium">
                              Automatyczny postęp realizacji celu:
                            </span>
                            <span className="font-bold text-emerald-400">{percent}%</span>
                          </div>
                          <div className="w-full h-2.5 rounded-full bg-white/[0.08] overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-500"
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between text-[10px] text-slate-400 pt-0.5 gap-1">
                            <span>Quizy (35%)</span>
                            <span>•</span>
                            <span>Fiszki (30%)</span>
                            <span>•</span>
                            <span>Plany nauki (25%)</span>
                            <span>•</span>
                            <span>Pokrycie tematów (15%)</span>
                          </div>
                        </div>

                        {/* PRZYCISKI AKCJI (WSZYSTKIE W KSZTAŁCIE KAPSUŁKI + LIQUID GLASS + HOVER ANIMATION BEZ LINII ODDZIELAJĄCEJ) */}
                        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const topicPrefill = g.topics?.[0] || g.title;
                                setFlashcardConfigPrefillTopic(topicPrefill);
                                setFlashcardConfigPrefillCount(25);
                                setFlashcardConfigPrefillGoalId(g.id);
                                setIsFlashcardConfigOpen(true);
                              }}
                              className="group px-4 py-2 rounded-full smoked-liquid-glass bg-purple-500/15 hover:bg-purple-500/30 border border-purple-400/35 hover:border-purple-300/60 text-purple-200 hover:text-white text-xs font-semibold flex items-center space-x-1.5 transition-all duration-200 active:scale-95 cursor-pointer"
                            >
                              <Layers className="w-3.5 h-3.5 text-purple-300 transition-transform duration-200 group-hover:-rotate-6 group-hover:scale-110" />
                              <span>Generuj 25 fiszek</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                const topicPrefill = g.topics?.[0] || g.title;
                                setQuizConfigPrefillTopic(topicPrefill);
                                setQuizConfigPrefillSubject(g.subject || settings.tutorSettings?.subject || 'Matematyka');
                                setQuizConfigPrefillGoalId(g.id);
                                setQuizConfigDiffModifier(undefined);
                                setIsQuizConfigOpen(true);
                              }}
                              className="group px-4 py-2 rounded-full smoked-liquid-glass bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-400/35 hover:border-cyan-300/60 text-cyan-200 hover:text-white text-xs font-semibold flex items-center space-x-1.5 transition-all duration-200 active:scale-95 cursor-pointer"
                            >
                              <HelpCircle className="w-3.5 h-3.5 text-cyan-300 transition-transform duration-200 group-hover:rotate-12 group-hover:scale-110" />
                              <span>Skonfiguruj quiz</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                const topicPrefill = g.topics?.[0] || g.title;
                                setDiagnosticTopic(topicPrefill);
                                setDiagnosticSubject(g.subject || settings.tutorSettings?.subject || 'Matematyka');
                                setPlanCustomName(g.title);
                                setDiagnosticScope(g.description || '');
                                setPlanSubTab('generator');
                                handleSubSectionChangeWithHistory('nauka');
                              }}
                              className="group px-4 py-2 rounded-full smoked-liquid-glass bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-400/35 hover:border-emerald-300/60 text-emerald-200 hover:text-white text-xs font-semibold flex items-center space-x-1.5 transition-all duration-200 active:scale-95 cursor-pointer"
                            >
                              <AnimatedPlanCreatorIcon className="w-3.5 h-3.5 text-emerald-300 transition-transform duration-200 group-hover:scale-110" />
                              <span>Plan nauki</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setEditingGoalNotesId(g.id);
                                setEditingGoalNotesText(g.notes || '');
                              }}
                              className="group px-3.5 py-2 rounded-full smoked-liquid-glass bg-white/[0.06] hover:bg-white/[0.14] border border-white/12 hover:border-white/30 text-slate-200 hover:text-white text-xs font-semibold flex items-center space-x-1.5 transition-all duration-200 active:scale-95 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5 text-emerald-300 transition-transform duration-200 group-hover:-rotate-6 group-hover:scale-110" />
                              <span>Notatka</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setAttachingToGoalId(g.id);
                                cardGoalFileInputRef.current?.click();
                              }}
                              className="group px-3.5 py-2 rounded-full smoked-liquid-glass bg-white/[0.06] hover:bg-white/[0.14] border border-white/12 hover:border-white/30 text-slate-200 hover:text-white text-xs font-semibold flex items-center space-x-1.5 transition-all duration-200 active:scale-95 cursor-pointer"
                            >
                              <Paperclip className="w-3.5 h-3.5 text-amber-300 transition-transform duration-200 group-hover:rotate-12 group-hover:scale-110" />
                              <span>Dołącz plik</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleSaveGoalToNotebook(g)}
                              className="group px-3.5 py-2 rounded-full smoked-liquid-glass bg-white/[0.06] hover:bg-white/[0.14] border border-white/12 hover:border-white/30 text-slate-200 hover:text-white text-xs font-semibold flex items-center space-x-1.5 transition-all duration-200 active:scale-95 cursor-pointer"
                              title="Zapisz cel jako notatkę (.txt) i w bazie notatnika"
                            >
                              <FileDown className="w-3.5 h-3.5 text-sky-300 transition-transform duration-200 group-hover:translate-y-0.5 group-hover:scale-110" />
                              <span>Zapisz w notatniku</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleToggleGoal(g.id)}
                            className={`px-5 py-2 rounded-full text-xs font-bold transition-all duration-200 active:scale-95 cursor-pointer ${
                              isDone
                                ? 'smoked-liquid-glass bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                                : 'smoked-liquid-glass bg-emerald-500/30 hover:bg-emerald-500/45 text-emerald-50 border border-emerald-400/50 shadow-[inset_0_1px_1px_rgba(255,255,255,0.3),0_6px_18px_rgba(16,185,129,0.28)]'
                            }`}
                          >
                            {isDone ? '✓ Zrealizowany (Cofnij)' : 'Oznacz jako ukończony'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
            )
          )}

          {/* ========================================================
              6. SUBSEKCJA: STATYSTYKI I ANALIZA NAUKI
             ======================================================== */}
          {subSection === 'statystyki' && (
            isLockedByMode ? (
              <div className="min-h-[420px] flex items-center justify-center py-6">
                <PersonalizationLockCard
                  title="Statystyki i analityka nauki wymagają personalizacji"
                  description="Szczegółowe statystyki czasu nauki, wykresy aktywności, wyniki quizów i analiza postępów są dostępne wyłącznie po spersonalizowaniu profilu."
                  onOpenPersonalization={onOpenPersonalization}
                  onBack={onNavigateToTab ? () => onNavigateToTab('chat') : undefined}
                />
              </div>
            ) : (
            <div className="relative min-h-[420px]">
              <div className="transition-all">
                <Suspense
                  fallback={
                    <div className="flex flex-col items-center justify-center py-16 gap-3 text-slate-300/80 select-none">
                      <div className="w-7 h-7 rounded-full border-2 border-indigo-400/25 border-t-indigo-400 animate-spin" />
                      <span className="text-xs font-medium text-slate-400">Wczytywanie statystyk…</span>
                    </div>
                  }
                >
                  <StatisticsDashboard
                    onNavigateToTab={onNavigateToTab}
                    onNavigateToSection={(s, opts) => {
                      if (s === 'fiszki') {
                        if (opts?.deckId || opts?.cardId || opts?.deckTitle) {
                          openFlashcardDeckById(opts?.deckId, {
                            cardId: opts?.cardId,
                            deckTitle: opts?.deckTitle
                          });
                        } else {
                          handleSubSectionChangeWithHistory('fiszki');
                          setFlashcardTab('hierarchy');
                          setCurrentNavCategoryId(null);
                          setCurrentNavTopicName(null);
                          setActiveStudyDeckId(null);
                          setActiveStudyCards(null);
                        }
                      } else if (s === 'quizy') {
                        if (opts?.quizId) {
                          openQuizById(opts.quizId);
                        } else {
                          handleSubSectionChangeWithHistory('quizy');
                          setActivePlayingQuizId(null);
                        }
                      } else if (s === 'nauka' && opts?.planId) {
                        openLearningPlanById(opts.planId);
                      } else {
                        handleSubSectionChangeWithHistory(s as any);
                      }
                    }}
                  />
                </Suspense>
              </div>
            </div>
            )
          )}
          </div>
        </div>

        {/* PEŁNOOBSZAROWY EKRAN ŁADOWANIA APPLE LIQUID GLASS NA CAŁE OKNO KARTY */}
        <AnimatePresence>
          {loadingSection && (
            <SectionLoadingScreen
              key={`loader-${loadingSection.id}`}
              type={loadingSection.type}
              durationMs={950}
              onComplete={() => setLoadingSection(null)}
            />
          )}
        </AnimatePresence>
      </main>

      {/* ========================================================
          MODALE: QUIZY, FISZKI, KATEGORIE I TEMATY
         ======================================================== */}
      {/* Modal konfiguracji nowego quizu */}
      <QuizConfigModal
        isOpen={isQuizConfigOpen}
        onClose={() => {
          setIsQuizConfigOpen(false);
          setQuizConfigPrefillTopic('');
          setQuizConfigPrefillSubject('');
          setQuizConfigPrefillGoalId(undefined);
          setQuizConfigDiffModifier(undefined);
          setQuizConfigLinkedPlanStep(undefined);
          setQuizConfigPrefillDifficulty(undefined);
          setQuizConfigPrefillContextSummary(undefined);
        }}
        initialTopic={quizConfigPrefillTopic}
        initialSubject={quizConfigPrefillSubject}
        initialGoalId={quizConfigPrefillGoalId}
        difficultyModifier={quizConfigDiffModifier}
        initialDifficulty={quizConfigPrefillDifficulty}
        linkedPlanStep={quizConfigLinkedPlanStep}
        contextSummary={quizConfigPrefillContextSummary}
        ephemeral={isLockedByMode}
        onQuizCreated={(quiz) => {
          navigationHistory.replaceView({ overlay: null });
          nextSyncModeRef.current = 'replace';
          setIsQuizConfigOpen(false);
          setQuizConfigPrefillTopic('');
          setQuizConfigPrefillGoalId(undefined);
          setQuizConfigLinkedPlanStep(undefined);
          setQuizConfigPrefillDifficulty(undefined);
          setQuizConfigPrefillContextSummary(undefined);
          handleSubSectionChangeWithHistory('quizy');
          if (isLockedByMode) {
            setActivePlayingQuizId(null);
            setEphemeralQuiz(quiz);
          } else {
            setEphemeralQuiz(null);
            setActivePlayingQuizId(quiz.id);
          }
        }}
      />

      {/* Modal konfiguracji nowego zestawu fiszek */}
      <FlashcardConfigModal
        isOpen={isFlashcardConfigOpen}
        onClose={() => {
          setIsFlashcardConfigOpen(false);
          setFlashcardConfigPrefillTopic('');
          setFlashcardConfigPrefillCount(undefined);
          setFlashcardConfigPrefillGoalId(undefined);
          setFlashcardConfigPrefillCategory(undefined);
          setFlashcardConfigPrefillContextSummary(undefined);
        }}
        initialCategory={
          isLockedByMode
            ? flashcardConfigPrefillCategory
            : flashcardConfigPrefillCategory ||
              (currentNavCategoryId
                ? categories.find((c) => c.id === currentNavCategoryId)?.name
                : undefined)
        }
        initialTopic={flashcardConfigPrefillTopic || (isLockedByMode ? undefined : currentNavTopicName) || undefined}
        contextSummary={flashcardConfigPrefillContextSummary}
        initialCardCount={flashcardConfigPrefillCount}
        initialGoalId={flashcardConfigPrefillGoalId}
        ephemeral={isLockedByMode}
        onDeckCreated={(deck) => {
          navigationHistory.replaceView({ overlay: null });
          nextSyncModeRef.current = 'replace';
          setIsFlashcardConfigOpen(false);
          setFlashcardConfigPrefillTopic('');
          setFlashcardConfigPrefillCount(undefined);
          setFlashcardConfigPrefillGoalId(undefined);
          setFlashcardConfigPrefillCategory(undefined);
          setFlashcardConfigPrefillContextSummary(undefined);
          handleSubSectionChangeWithHistory('fiszki');
          setActiveStudyDeckId(isLockedByMode ? null : deck.id);
          setActiveStudyCards(deck.cards);
          setActiveStudyTitle(deck.title);
        }}
      />

      {/* Modal tworzenia nowej kategorii */}
      {isCreatingCat && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-sm rounded-3xl bg-slate-900/60 backdrop-blur-[28px] border border-white/15 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                <FolderPlus className="w-4 h-4 text-purple-400" />
                <span>Nowa Kategoria Fiszek</span>
              </h3>
              <button
                onClick={() => setIsCreatingCat(false)}
                className="w-7 h-7 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all active:scale-95"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <form onSubmit={handleCreateCategorySubmit} className="space-y-3">
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Nazwa kategorii:</label>
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="np. Biologia, Historia, Angielski..."
                  autoFocus
                  className="w-full bg-slate-900/60 border border-white/10 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-400/60 focus:ring-1 focus:ring-purple-400/30 transition-all"
                />
              </div>
              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingCat(false)}
                  className="px-4 py-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={!newCatName.trim()}
                  className="px-5 py-2 bg-purple-600/80 hover:bg-purple-500 disabled:opacity-40 text-white rounded-full text-xs font-bold shadow-lg shadow-purple-950/40 border border-purple-400/30 transition-all active:scale-95"
                >
                  Utwórz
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal zmiany nazwy kategorii */}
      {renamingCat && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-sm rounded-3xl bg-slate-900/60 backdrop-blur-[28px] border border-white/15 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                <Edit2 className="w-4 h-4 text-purple-400" />
                <span>Zmień nazwę kategorii</span>
              </h3>
              <button
                onClick={() => setRenamingCat(null)}
                className="w-7 h-7 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all active:scale-95"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <form onSubmit={handleRenameCategorySubmit} className="space-y-3">
              <div>
                <input
                  type="text"
                  value={renameCatName}
                  onChange={(e) => setRenameCatName(e.target.value)}
                  autoFocus
                  className="w-full bg-slate-900/60 border border-white/10 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-400/60 focus:ring-1 focus:ring-purple-400/30 transition-all"
                />
              </div>
              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRenamingCat(null)}
                  className="px-4 py-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={!renameCatName.trim()}
                  className="px-5 py-2 bg-purple-600/80 hover:bg-purple-500 disabled:opacity-40 text-white rounded-full text-xs font-bold shadow-lg shadow-purple-950/40 border border-purple-400/30 transition-all active:scale-95"
                >
                  Zapisz
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal potwierdzenia usunięcia kategorii */}
      {deletingCat && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-sm rounded-3xl smoked-liquid-glass bg-slate-900/80 backdrop-blur-2xl border border-rose-400/30 p-6 space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.15)] relative">
            <h3 className="text-base font-bold text-white flex items-center space-x-2 text-rose-300">
              <Trash2 className="w-4 h-4 text-rose-400" />
              <span>Usunąć kategorię {deletingCat.name}?</span>
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {tGender('Czy na pewno chciałbyś usunąć tę kategorię wraz ze wszystkimi przypisanymi do niej fiszkami i tematami?', 'Czy na pewno chciałabyś usunąć tę kategorię wraz ze wszystkimi przypisanymi do niej fiszkami i tematami?', userGender)}
            </p>
            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingCat(null)}
                className="px-4 py-2 rounded-full border border-white/10 smoked-liquid-glass bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteCategory}
                className="px-5 py-2 smoked-liquid-glass bg-rose-600/80 hover:bg-rose-500 text-white rounded-full text-xs font-bold shadow-lg shadow-rose-950/40 border border-rose-400/30 transition-all active:scale-95 cursor-pointer"
              >
                Usuń kategorię
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal potwierdzenia usunięcia talii */}
      {deletingDeck && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-sm rounded-3xl smoked-liquid-glass bg-slate-900/80 backdrop-blur-2xl border border-rose-400/30 p-6 space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.15)] relative">
            <h3 className="text-base font-bold text-white flex items-center space-x-2 text-rose-300">
              <Trash2 className="w-4 h-4 text-rose-400" />
              <span className="truncate">Usunąć talię {deletingDeck.title}?</span>
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {tGender(`Czy na pewno chciałbyś usunąć tę talię (${deletingDeck.cards?.length || 0} fiszek)? Karty zostaną trwale usunięte z Twojego zestawu.`, `Czy na pewno chciałabyś usunąć tę talię (${deletingDeck.cards?.length || 0} fiszek)? Karty zostaną trwale usunięte z Twojego zestawu.`, userGender)}
            </p>
            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingDeck(null)}
                className="px-4 py-2 rounded-full border border-white/10 smoked-liquid-glass bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => handleConfirmDeleteDeck(deletingDeck.id)}
                className="px-5 py-2 smoked-liquid-glass bg-rose-600/80 hover:bg-rose-500 text-white rounded-full text-xs font-bold shadow-lg shadow-rose-950/40 border border-rose-400/30 transition-all active:scale-95 cursor-pointer"
              >
                Usuń talię
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal tworzenia nowego tematu */}
      {isCreatingTopic && currentNavCategoryId && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-sm rounded-3xl bg-slate-900/60 backdrop-blur-[28px] border border-white/15 p-6 space-y-4 shadow-2xl relative">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                <FolderPlus className="w-4 h-4 text-purple-400" />
                <span className="truncate">Nowy temat w {categories.find((c) => c.id === currentNavCategoryId)?.name}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsCreatingTopic(false)}
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateTopicSubmit} className="space-y-4">
              <div>
                <label className="text-[11px] text-slate-300 block mb-1.5 font-medium">Nazwa tematu:</label>
                <input
                  type="text"
                  value={newTopicName}
                  onChange={(e) => setNewTopicName(e.target.value)}
                  placeholder="np. Układ krążenia, Złożoność obliczeniowa..."
                  autoFocus
                  className="w-full bg-slate-900/60 border border-white/10 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-400/50 backdrop-blur-md"
                />
              </div>
              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingTopic(false)}
                  className="px-4 py-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={!newTopicName.trim()}
                  className="px-5 py-2 bg-purple-600/80 hover:bg-purple-500 disabled:opacity-40 text-white rounded-full text-xs font-bold shadow-lg shadow-purple-950/40 border border-purple-400/30 transition-all active:scale-95 cursor-pointer"
                >
                  Dodaj temat
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal zmiany nazwy tematu */}
      {renamingTopic && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-sm rounded-3xl bg-slate-900/60 backdrop-blur-[28px] border border-white/15 p-6 space-y-4 shadow-2xl relative">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                <Edit2 className="w-4 h-4 text-purple-400" />
                <span>Zmień nazwę tematu</span>
              </h3>
              <button
                type="button"
                onClick={() => setRenamingTopic(null)}
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleRenameTopicSubmit} className="space-y-4">
              <div>
                <input
                  type="text"
                  value={renameTopicName}
                  onChange={(e) => setRenameTopicName(e.target.value)}
                  autoFocus
                  className="w-full bg-slate-900/60 border border-white/10 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-400/50 backdrop-blur-md"
                />
              </div>
              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRenamingTopic(null)}
                  className="px-4 py-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={!renameTopicName.trim()}
                  className="px-5 py-2 bg-purple-600/80 hover:bg-purple-500 disabled:opacity-40 text-white rounded-full text-xs font-bold shadow-lg shadow-purple-950/40 border border-purple-400/30 transition-all active:scale-95 cursor-pointer"
                >
                  Zapisz
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal usunięcia tematu */}
      {deletingTopic && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-sm rounded-3xl smoked-liquid-glass bg-slate-900/80 backdrop-blur-2xl border border-rose-400/30 p-6 space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.15)] relative">
            <h3 className="text-base font-bold text-white flex items-center space-x-2 text-rose-300">
              <Trash2 className="w-4 h-4 text-rose-400" />
              <span className="truncate">Usunąć temat {deletingTopic.topicName}?</span>
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {tGender('Czy na pewno chciałbyś usunąć ten temat wraz ze wszystkimi przypisanymi do niego fiszkami?', 'Czy na pewno chciałabyś usunąć ten temat wraz ze wszystkimi przypisanymi do niego fiszkami?', userGender)}
            </p>
            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingTopic(null)}
                className="px-4 py-2 rounded-full border border-white/10 smoked-liquid-glass bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteTopic}
                className="px-5 py-2 smoked-liquid-glass bg-rose-600/80 hover:bg-rose-500 text-white rounded-full text-xs font-bold shadow-lg shadow-rose-950/40 border border-rose-400/30 transition-all active:scale-95 cursor-pointer"
              >
                Usuń temat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal dodawania pojedynczej fiszki */}
      {isAddingCardModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-md rounded-3xl bg-slate-900/60 backdrop-blur-[28px] border border-white/15 p-6 space-y-4 shadow-2xl relative">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                <Plus className="w-4 h-4 text-purple-400" />
                <span>Nowa Fiszka</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsAddingCardModal(false)}
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddSingleCardSubmit} className="space-y-4">
              <div>
                <label className="text-[11px] text-slate-300 block mb-1.5 font-medium">Przód (Pytanie lub pojęcie):</label>
                <textarea
                  value={newCardFront}
                  onChange={(e) => setNewCardFront(e.target.value)}
                  placeholder="np. Wzór na pole koła"
                  rows={2}
                  className="w-full bg-slate-900/60 border border-white/10 rounded-2xl p-3 text-xs text-white placeholder-slate-500 resize-none focus:outline-none focus:border-purple-400/50 backdrop-blur-md"
                />
              </div>

              <div>
                <label className="text-[11px] text-slate-300 block mb-1.5 font-medium">Tył (Odpowiedź / Definicja):</label>
                <textarea
                  value={newCardBack}
                  onChange={(e) => setNewCardBack(e.target.value)}
                  placeholder="np. P = π * r²"
                  rows={2}
                  className="w-full bg-slate-900/60 border border-white/10 rounded-2xl p-3 text-xs text-white placeholder-slate-500 resize-none focus:outline-none focus:border-purple-400/50 backdrop-blur-md"
                />
              </div>

              <div>
                <label className="text-[11px] text-slate-300 block mb-1.5 font-medium">Dodatkowa wskazówka / wyjaśnienie (opcjonalnie):</label>
                <input
                  type="text"
                  value={newCardExplanation}
                  onChange={(e) => setNewCardExplanation(e.target.value)}
                  placeholder="np. Gdzie r to promień koła"
                  className="w-full bg-slate-900/60 border border-white/10 rounded-2xl px-4 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-400/50 backdrop-blur-md"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddingCardModal(false)}
                  className="px-4 py-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={!newCardFront.trim() || !newCardBack.trim()}
                  className="px-5 py-2 bg-purple-600/80 hover:bg-purple-500 disabled:opacity-40 text-white rounded-full text-xs font-bold shadow-lg shadow-purple-950/40 border border-purple-400/30 transition-all active:scale-95 cursor-pointer"
                >
                  Zapisz fiszkę
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal usunięcia pojedynczego quizu */}
      {deletingQuizId && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-sm rounded-3xl smoked-liquid-glass bg-slate-900/80 backdrop-blur-2xl border border-rose-400/30 p-6 space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.15)] relative">
            <h3 className="text-base font-bold text-white flex items-center space-x-2 text-rose-300">
              <Trash2 className="w-4 h-4 text-rose-400" />
              <span>Usunąć ten quiz?</span>
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              {tGender('Czy na pewno chciałbyś usunąć ten quiz z historii i listy aktywnych?', 'Czy na pewno chciałabyś usunąć ten quiz z historii i listy aktywnych?', userGender)}
            </p>
            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingQuizId(null)}
                className="px-4 py-2 rounded-full border border-white/10 smoked-liquid-glass bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => handleDeleteQuiz(deletingQuizId)}
                className="px-5 py-2 smoked-liquid-glass bg-rose-600/80 hover:bg-rose-500 text-white rounded-full text-xs font-bold shadow-lg shadow-rose-950/40 border border-rose-400/30 transition-all active:scale-95 cursor-pointer"
              >
                Usuń quiz
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal dodawania nowej kategorii w quizach */}
      {isCreatingQuizCat && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-sm rounded-3xl smoked-liquid-glass bg-slate-900/80 backdrop-blur-2xl border border-cyan-400/35 p-6 space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.15)] relative">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center space-x-2">
                <FolderPlus className="w-4 h-4 text-cyan-400" />
                <span>Nowa kategoria quizów</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsCreatingQuizCat(false);
                  setNewQuizCategoryName('');
                }}
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateQuizCategorySubmit} className="space-y-4">
              <div>
                <label className="text-[11px] text-slate-300 block mb-1.5 font-medium">Nazwa kategorii:</label>
                <input
                  type="text"
                  value={newQuizCategoryName}
                  onChange={(e) => setNewQuizCategoryName(e.target.value)}
                  placeholder="np. Sprawdzian z biologii, Egzamin ósmoklasisty..."
                  autoFocus
                  className="w-full bg-slate-900/60 border border-white/10 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400/50 backdrop-blur-md"
                />
              </div>
              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreatingQuizCat(false);
                    setNewQuizCategoryName('');
                  }}
                  className="px-4 py-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={!newQuizCategoryName.trim()}
                  className="px-5 py-2 bg-cyan-600/80 hover:bg-cyan-500 disabled:opacity-40 text-white rounded-full text-xs font-bold shadow-lg shadow-cyan-950/40 border border-cyan-400/30 transition-all active:scale-95 cursor-pointer"
                >
                  Dodaj kategorię
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal ręcznego tworzenia celu w quizach lub fiszkach (Stage 5.1 - Floating Liquid Glass) */}
      <AnimatePresence>
        {isCreatingGoalModalOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setIsCreatingGoalModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl smoked-liquid-glass bg-slate-900/80 backdrop-blur-[32px] border border-white/15 p-6 space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.15)] relative"
            >
              <div className="flex items-center justify-between pb-1">
                <h3 className="text-base font-bold text-white flex items-center space-x-2">
                  <Target className="w-5 h-5 text-indigo-400" />
                  <span>Utwórz cel nauki</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setIsCreatingGoalModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreateGoalSubmit} className="space-y-3.5">
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1 font-medium">Nazwa celu / sprawdzianu:</label>
                  <input
                    type="text"
                    value={newGoalModalTitle}
                    onChange={(e) => setNewGoalModalTitle(e.target.value)}
                    placeholder="np. Przygotowanie do sprawdzianu z trygonometrii"
                    autoFocus
                    className="w-full bg-slate-900/60 border border-white/10 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400/50 backdrop-blur-md"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-300 block mb-1 font-medium">Przedmiot:</label>
                    <input
                      type="text"
                      value={newGoalModalSubject}
                      onChange={(e) => setNewGoalModalSubject(e.target.value)}
                      placeholder="np. Matematyka"
                      className="w-full bg-slate-900/60 border border-white/10 rounded-2xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400/50 backdrop-blur-md"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-300 block mb-1 font-medium">Typ celu:</label>
                    <LiquidGlassSelect
                      value={newGoalModalCategory}
                      onChange={setNewGoalModalCategory}
                      ariaLabel="Typ celu"
                      options={[
                        'Sprawdzian / Kartkówka',
                        { value: 'Egzamin ósmoklasisty / Matura', label: 'Egzamin / Matura' },
                        'Projekt / Praca klasowa',
                        'Utrwalenie materiału',
                      ]}
                    />
                  </div>
                </div>

                <div className="space-y-2 p-3 rounded-2xl bg-white/[0.04] border border-white/10">
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-slate-200 font-medium flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newGoalModalHasDeadline}
                        onChange={(e) => setNewGoalModalHasDeadline(e.target.checked)}
                        className="rounded accent-indigo-500 w-4 h-4 cursor-pointer"
                      />
                      <span>Określ termin realizacji</span>
                    </label>
                    {!newGoalModalHasDeadline && (
                      <span className="text-[10px] text-slate-400">Bez terminu</span>
                    )}
                  </div>

                  {newGoalModalHasDeadline && (
                    <input
                      type="date"
                      value={newGoalModalDeadline}
                      onChange={(e) => setNewGoalModalDeadline(e.target.value)}
                      className="w-full bg-slate-900/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-400/50"
                    />
                  )}
                </div>

                <div>
                  <label className="text-[11px] text-slate-300 block mb-1 font-medium">Notatki / wskazówki (opcjonalnie):</label>
                  <textarea
                    rows={2}
                    value={newGoalModalDesc}
                    onChange={(e) => setNewGoalModalDesc(e.target.value)}
                    placeholder="np. Skupić się na trudniejszych wzorach..."
                    className="w-full bg-slate-900/60 border border-white/10 rounded-2xl p-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400/50 backdrop-blur-md"
                  />
                </div>

                <div className="flex justify-end space-x-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsCreatingGoalModalOpen(false)}
                    className="px-4 py-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
                  >
                    Anuluj
                  </button>
                  <button
                    type="submit"
                    disabled={!newGoalModalTitle.trim()}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded-full text-xs font-bold shadow-lg shadow-indigo-950/40 border border-indigo-400/30 transition-all active:scale-95 cursor-pointer"
                  >
                    Utwórz cel
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal potwierdzenia usunięcia kategorii quizów */}
      {deletingQuizCat && (() => {
        const catQuizzes = quizzes.filter(
          (q) => (q.subject || '').toLowerCase() === deletingQuizCat.toLowerCase()
        );
        const catQuestionsCount = catQuizzes.reduce((sum, q) => sum + (q.questions?.length || 0), 0);

        return (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
            <div className="w-full max-w-sm rounded-3xl smoked-liquid-glass bg-slate-900/80 backdrop-blur-2xl border border-rose-400/30 p-6 space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.15)] relative">
              <h3 className="text-base font-bold text-white flex items-center space-x-2 text-rose-300">
                <Trash2 className="w-4 h-4 text-rose-400" />
                <span className="truncate">Usunąć kategorię: {deletingQuizCat}?</span>
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                {tGender('Czy na pewno chciałbyś usunąć tę kategorię?', 'Czy na pewno chciałabyś usunąć tę kategorię?', userGender)} Ta operacja trwale usunie całą kategorię oraz wszystkie przypisane do niej quizy (
                <strong className="text-white font-bold">{catQuizzes.length}</strong> {catQuizzes.length === 1 ? 'quiz' : 'quizów'}, łącznie <strong className="text-white font-bold">{catQuestionsCount}</strong> pytań).
              </p>
              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeletingQuizCat(null)}
                  className="px-4 py-2 rounded-full border border-white/10 smoked-liquid-glass bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteQuizCategory}
                  className="px-5 py-2 smoked-liquid-glass bg-rose-600/80 hover:bg-rose-500 text-white rounded-full text-xs font-bold shadow-lg shadow-rose-950/40 border border-rose-400/30 transition-all active:scale-95 cursor-pointer"
                >
                  Usuń kategorię
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal potwierdzenia usunięcia tematu quizów */}
      {deletingQuizTopic && (() => {
        const topicQuizzes = quizzes.filter(
          (q) =>
            (q.subject || '').toLowerCase() === deletingQuizTopic.subject.toLowerCase() &&
            (q.topic || '').toLowerCase() === deletingQuizTopic.topic.toLowerCase()
        );
        const topicQuestionsCount = topicQuizzes.reduce((sum, q) => sum + (q.questions?.length || 0), 0);

        return (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
            <div className="w-full max-w-sm rounded-3xl smoked-liquid-glass bg-slate-900/80 backdrop-blur-2xl border border-rose-400/30 p-6 space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.15)] relative">
              <h3 className="text-base font-bold text-white flex items-center space-x-2 text-rose-300">
                <Trash2 className="w-4 h-4 text-rose-400" />
                <span className="truncate">Usunąć temat: {deletingQuizTopic.topic}?</span>
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Przedmiot: <span className="text-cyan-300 font-semibold">{deletingQuizTopic.subject}</span>.{' '}
                {tGender('Czy na pewno chciałbyś usunąć ten temat wraz ze wszystkimi testami', 'Czy na pewno chciałabyś usunąć ten temat wraz ze wszystkimi testami', userGender)} (
                <strong className="text-white font-bold">{topicQuizzes.length}</strong> {topicQuizzes.length === 1 ? 'quiz' : 'quizów'}, <strong className="text-white font-bold">{topicQuestionsCount}</strong> pytań)?
              </p>
              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeletingQuizTopic(null)}
                  className="px-4 py-2 rounded-full border border-white/10 smoked-liquid-glass bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteQuizTopic}
                  className="px-5 py-2 smoked-liquid-glass bg-rose-600/80 hover:bg-rose-500 text-white rounded-full text-xs font-bold shadow-lg shadow-rose-950/40 border border-rose-400/30 transition-all active:scale-95 cursor-pointer"
                >
                  Usuń temat
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal tworzenia nowego tematu quizów */}
      {isCreatingQuizTopic && currentQuizCategory && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-sm rounded-3xl bg-slate-900/60 backdrop-blur-[28px] border border-white/15 p-6 space-y-4 shadow-2xl relative">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                <FolderPlus className="w-4 h-4 text-cyan-400" />
                <span className="truncate">Nowy temat w {currentQuizCategory}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsCreatingQuizTopic(false)}
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all cursor-pointer"
                aria-label="Zamknij"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateQuizTopicSubmit} className="space-y-4">
              <div>
                <label className="text-[11px] text-slate-300 block mb-1.5 font-medium">Nazwa tematu quizów:</label>
                <input
                  type="text"
                  value={newQuizTopicName}
                  onChange={(e) => setNewQuizTopicName(e.target.value)}
                  placeholder="np. Równania różniczkowe, Układ krążenia..."
                  autoFocus
                  className="w-full bg-slate-900/60 border border-white/10 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400/50 backdrop-blur-md"
                />
              </div>
              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingQuizTopic(false)}
                  className="px-4 py-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={!newQuizTopicName.trim()}
                  className="px-5 py-2 bg-cyan-600/80 hover:bg-cyan-500 disabled:opacity-40 text-white rounded-full text-xs font-bold shadow-lg shadow-cyan-950/40 border border-cyan-400/30 transition-all active:scale-95 cursor-pointer"
                >
                  Dodaj temat
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal wyboru modułu nauki ("Rozpocznij naukę teraz") */}
      {isStartLearningModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-lg rounded-3xl liquid-glass border border-subtle p-6 sm:p-7 space-y-6 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-subtle/60 pb-3">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                  <GraduationCap className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Rozpocznij naukę dzisiaj</h3>
                  <p className="text-[11px] text-slate-400">Wybierz moduł, od którego chcesz zacząć dzisiejszy dzień</p>
                </div>
              </div>
              <button
                onClick={() => setIsStartLearningModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Opcja 1: Quizy */}
              <button
                onClick={() => {
                  navigationHistory.replaceView({ overlay: null });
                  nextSyncModeRef.current = 'replace';
                  setIsStartLearningModalOpen(false);
                  handleSubSectionChangeWithHistory('quizy');
                }}
                className="p-4 rounded-2xl liquid-glass-card border border-subtle hover:border-cyan-500/50 hover:bg-cyan-950/20 text-left transition-all group flex flex-col justify-between space-y-3 cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400 group-hover:scale-110 transition-transform">
                    <HelpCircle className="w-5 h-5" />
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-cyan-400 group-hover:translate-x-0.5 transition-all" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white group-hover:text-cyan-300">Quizy sprawdzające</h4>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                    Rozwiązuj pytania testowe, testuj wiedzę i zdobywaj punkty XP.
                  </p>
                </div>
              </button>

              {/* Opcja 2: Fiszki */}
              <button
                onClick={() => {
                  navigationHistory.replaceView({ overlay: null });
                  nextSyncModeRef.current = 'replace';
                  setIsStartLearningModalOpen(false);
                  handleSubSectionChangeWithHistory('fiszki');
                }}
                className="p-4 rounded-2xl liquid-glass-card border border-subtle hover:border-purple-500/50 hover:bg-purple-950/20 text-left transition-all group flex flex-col justify-between space-y-3 cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-xl bg-purple-500/20 border border-purple-500/30 flex items-center justify-center text-purple-400 group-hover:scale-110 transition-transform">
                    <Layers className="w-5 h-5" />
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-purple-400 group-hover:translate-x-0.5 transition-all" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white group-hover:text-purple-300">Fiszki edukacyjne</h4>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                    Powtarzaj pojęcia w systemie spaced repetition i utrwalaj pamięć.
                  </p>
                </div>
              </button>

              {/* Opcja 3: Czat edukacyjny */}
              <button
                onClick={() => {
                  navigationHistory.replaceView({ overlay: null });
                  setIsStartLearningModalOpen(false);
                  if (onNavigateToTab) onNavigateToTab('chat');
                }}
                className="p-4 rounded-2xl liquid-glass-card border border-subtle hover:border-blue-500/50 hover:bg-blue-950/20 text-left transition-all group flex flex-col justify-between space-y-3 cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-xl bg-blue-500/20 border border-blue-500/30 flex items-center justify-center text-blue-400 group-hover:scale-110 transition-transform">
                    <MessageSquare className="w-5 h-5" />
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-blue-400 group-hover:translate-x-0.5 transition-all" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white group-hover:text-blue-300">Czat z Asystentem AI</h4>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                    Zadaj pytanie, wklej fragment tekstu lub poproś o streszczenie.
                  </p>
                </div>
              </button>

              {/* Opcja 4: Tutor AI Live */}
              <button
                onClick={() => {
                  navigationHistory.replaceView({ overlay: null });
                  setIsStartLearningModalOpen(false);
                  if (onNavigateToTab) onNavigateToTab('tutor');
                  else if (onStartTutorSession) onStartTutorSession('', '');
                }}
                className="p-4 rounded-2xl liquid-glass-card border border-subtle hover:border-emerald-500/50 hover:bg-emerald-950/20 text-left transition-all group flex flex-col justify-between space-y-3 cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 group-hover:scale-110 transition-transform">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-emerald-400 group-hover:translate-x-0.5 transition-all" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white group-hover:text-emerald-300">Tutor Maya Live</h4>
                  <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                    Rozmowa głosowa w czasie rzeczywistym z Twoim osobistym nauczycielem.
                  </p>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal wysyłki planu nauki na e-mail */}
      {isSendEmailModalOpen && learningPlan && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-md rounded-3xl liquid-glass border border-subtle p-6 space-y-5 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-subtle/60 pb-3">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                  <Mail className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Wyślij plan na e-mail</h3>
                  <p className="text-[11px] text-slate-400 truncate max-w-[240px]">{learningPlan.topic}</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setIsSendEmailModalOpen(false);
                  setSendEmailStatus(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendPlanEmail} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 block">
                  Adres e-mail odbiorcy:
                </label>
                <input
                  type="email"
                  required
                  value={sendEmailTarget}
                  onChange={(e) => setSendEmailTarget(e.target.value)}
                  placeholder="twoj.email@przyklad.pl"
                  className="w-full bg-slate-900/90 border border-subtle focus:border-cyan-500 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none transition-colors"
                />
              </div>

              {sendEmailStatus && (
                <div
                  className={`p-3 rounded-xl border text-xs leading-relaxed ${
                    sendEmailStatus.type === 'success'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  }`}
                >
                  <p>{sendEmailStatus.message}</p>
                  {sendEmailStatus.type === 'error' && (
                    <button
                      type="button"
                      onClick={handleCopyPlanText}
                      className="mt-2 inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-[11px] font-bold transition-all cursor-pointer"
                    >
                      <Paperclip className="w-3 h-3" />
                      <span>Kopiuj treść planu</span>
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center space-x-2 pt-1">
                <button
                  type="button"
                  onClick={handleCopyPlanText}
                  className="flex-1 py-2.5 px-3 rounded-xl liquid-glass-button text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
                >
                  Kopiuj do schowka
                </button>
                <button
                  type="submit"
                  disabled={isSendingEmail || !sendEmailTarget.trim()}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-bold shadow-md shadow-cyan-600/20 transition-all flex items-center justify-center space-x-1.5 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{isSendingEmail ? 'Wysyłanie...' : 'Wyślij e-mail'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: 10-PYTANIOWY TEST DIAGNOSTYCZNY POZIOMU WIEDZY */}
      {isDiagnosticTestOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 animate-fadeIn">
          <div className="w-full max-w-2xl rounded-3xl liquid-glass border border-subtle p-5 sm:p-7 space-y-5 shadow-2xl overflow-y-auto max-h-[92vh] relative">
            {/* Pływający przycisk X w kółku do szybkiego zamknięcia testu */}
            <button
              type="button"
              onClick={() => {
                setIsDiagnosticTestOpen(false);
                navigationHistory.closeOverlay('diagnostic_test');
              }}
              className="absolute top-4 right-4 z-20 w-9 h-9 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-white/15 flex items-center justify-center text-slate-400 hover:text-white transition-all shadow-xl cursor-pointer active:scale-95"
              title="Zamknij test diagnostyczny"
            >
              <X className="w-4 h-4" />
            </button>
            {isGeneratingDiagnostic ? (
              <div className="py-12 flex flex-col items-center justify-center text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                  <Sparkles className="w-6 h-6 animate-spin" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-white">Generuję 10 pytań diagnostycznych...</h3>
                  <p className="text-xs text-slate-400">
                    Dopasowuję pytania o zróżnicowanym stopniu trudności do wybranego tematu i przedmiotu.
                  </p>
                </div>
              </div>
            ) : diagnosedLevelResult ? (
              /* Ekran podsumowania testu diagnostycznego */
              <div className="py-6 text-center space-y-5 animate-fadeIn">
                <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-400 mx-auto shadow-inner">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <div className="space-y-2">
                  <span className="text-[10px] uppercase font-bold tracking-wider text-emerald-400">
                    Diagnoza ukończona • Wynik {diagnosticTestScore}/10 pkt
                  </span>
                  <h3 className="text-xl sm:text-2xl font-bold text-white">
                    Twój zdiagnozowany poziom:
                  </h3>
                  <p className="text-sm font-semibold text-indigo-300 bg-indigo-500/10 py-2.5 px-4 rounded-xl border border-indigo-500/20 max-w-md mx-auto">
                    {diagnosedLevelResult}
                  </p>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Na tej podstawie opracujemy optymalny harmonogram, zadania wprowadzające i utrwalające.
                  </p>
                </div>

                <div className="pt-3 flex flex-col sm:flex-row items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleConfirmDiagnosedPlan}
                    className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs transition-all shadow-md flex items-center justify-center space-x-2 cursor-pointer active:scale-95"
                  >
                    <AnimatedPlanCreatorIcon className="w-4 h-4 shrink-0" />
                    <span>Wygeneruj spersonalizowany plan nauki</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsDiagnosticTestOpen(false)}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-medium"
                  >
                    Wróć do formularza
                  </button>
                </div>
              </div>
            ) : diagnosticQuestions.length > 0 ? (
              /* Krok rozwiązywania pytania diagnostycznego */
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-subtle">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-400 block">
                      Test diagnostyczny • {diagnosticSubject}
                    </span>
                    <span className="text-xs font-semibold text-white">
                      Pytanie {diagnosticTestIndex + 1} z {diagnosticQuestions.length}
                    </span>
                  </div>
                  <span className="text-xs font-mono text-slate-400">
                    Wynik: <strong className="text-emerald-400">{diagnosticTestScore}</strong> / {diagnosticTestIndex + (isDiagnosticAnswerConfirmed ? 1 : 0)}
                  </span>
                </div>

                {/* Pasek postępu */}
                <div className="w-full bg-slate-900 rounded-full h-1.5 overflow-hidden border border-subtle">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 transition-all duration-300"
                    style={{ width: `${((diagnosticTestIndex + 1) / diagnosticQuestions.length) * 100}%` }}
                  />
                </div>

                {/* Karta bieżącego pytania */}
                {diagnosticQuestions[diagnosticTestIndex] && (
                  <div className="space-y-3.5">
                    <p className="text-sm font-semibold text-white leading-relaxed">
                      {diagnosticQuestions[diagnosticTestIndex].question}
                    </p>

                    <div className="space-y-2">
                      {diagnosticQuestions[diagnosticTestIndex].options.map((opt, optIdx) => {
                        const currentQ = diagnosticQuestions[diagnosticTestIndex];
                        let btnStyle = 'liquid-glass border-subtle text-slate-300 hover:text-white hover:border-indigo-400/50';
                        if (isDiagnosticAnswerConfirmed) {
                          if (optIdx === currentQ.correctIndex) {
                            btnStyle = 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300 font-semibold';
                          } else if (diagnosticSelectedAnswer === optIdx) {
                            btnStyle = 'bg-rose-500/20 border-rose-500/60 text-rose-300';
                          } else {
                            btnStyle = 'opacity-40 border-subtle text-slate-500';
                          }
                        }

                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={isDiagnosticAnswerConfirmed}
                            onClick={() => handleSelectDiagnosticOption(optIdx)}
                            className={`w-full text-left p-3 rounded-xl border text-xs transition-all flex items-center justify-between ${btnStyle}`}
                          >
                            <span>{opt}</span>
                            {isDiagnosticAnswerConfirmed && optIdx === currentQ.correctIndex && (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 ml-2" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {isDiagnosticAnswerConfirmed && (
                      <div className="p-3 rounded-xl bg-slate-900/60 border border-subtle space-y-2 text-xs animate-fadeIn">
                        <p className="text-slate-300 text-[11px] leading-relaxed">
                          💡 <strong>Wyjaśnienie:</strong> {diagnosticQuestions[diagnosticTestIndex].explanation}
                        </p>
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={handleNextDiagnosticQuestion}
                            className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs transition-all shadow"
                          >
                            {diagnosticTestIndex + 1 < diagnosticQuestions.length ? 'Następne pytanie' : 'Zakończ test i oceń poziom'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* MODAL / OVERLAY: ANIMACJA GENEROWANIA PLANU NAUKI 0-100% */}
      {isPlanning && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
          <div className="w-full max-w-md rounded-3xl bg-slate-900/90 border border-white/10 p-6 sm:p-7 space-y-5 shadow-2xl text-center backdrop-blur-xl">
            <div className="w-14 h-14 rounded-2xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400 mx-auto shadow-inner">
              <Sparkles className="w-7 h-7 animate-spin text-indigo-400" />
            </div>

            <div className="space-y-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-400">
                AI Tworzy Twój Plan Nauki
              </span>
              <h3 className="text-base sm:text-lg font-bold text-white">
                Opracowywanie zindywidualizowanego programu
              </h3>
              <p className="text-xs text-slate-300 min-h-[32px] flex items-center justify-center px-2">
                {planProgressMessage}
              </p>
            </div>

            {/* Pasek postępu 0% -> 100% */}
            <div className="space-y-2">
              <div className="w-full bg-slate-950 rounded-full h-2.5 overflow-hidden border border-white/10 p-0.5">
                <div
                  className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-emerald-400 rounded-full transition-all duration-200"
                  style={{ width: `${Math.min(100, Math.max(0, planProgress))}%` }}
                />
              </div>
              <div className="flex justify-between items-center text-[11px] font-mono text-slate-400 px-1">
                <span>Postęp generowania</span>
                <span className="font-bold text-indigo-300 text-xs">{Math.round(planProgress)}%</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* UJEDNOLICONY PANEL POMOCY LIQUID GLASS DLA MODUŁU NAUKA */}
      <GlassHelpOverlay
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
        historyId="learning_help"
        placement="modal"
        gridColumns={2}
        title="Przewodnik po module Nauka"
        subtitle="Aktualne funkcje Planu Nauki, Fiszek, Quizów, Postępów, Celów i Statystyk"
        badge="Kerykio Learn AI"
        headerIcon={<BookOpen className="w-4 h-4" />}
        headerAccentClassName="bg-indigo-500/20 border-indigo-400/35 text-indigo-300"
        ariaLabel="Przewodnik po module Nauka"
        tiles={[
          {
            id: 'learning-plan',
            title: 'Plan Nauki i Test Diagnostyczny',
            badge: '3 widoki planu',
            icon: <BookOpen className="w-4 h-4 text-indigo-300" />,
            description:
              'Twórz plany w „Kreatorze planu” (z opcjonalnym 10-pytaniowym testem diagnostycznym poziomu wiedzy), realizuj kamienie milowe w zakładce „Aktywne plany” lub wracaj do ukończonych w „Zakończone”. Przycisk „Nowy plan” otwiera czysty formularz.'
          },
          {
            id: 'learning-flashcards',
            title: 'Fiszki i Spaced Repetition',
            badge: 'Powtórki AI',
            icon: <Layers className="w-4 h-4 text-purple-300" />,
            description:
              'Organizuj talie według kategorii i tematów lub generuj zestawy z AI. Odtwarzacz śledzi trudniejsze karty do powtórki, liczy procent opanowania i pozwala oznaczać opanowane pojęcia.'
          },
          {
            id: 'learning-quizzes',
            title: 'Quizy Sprawdzające AI',
            badge: 'Analiza po teście',
            icon: <HelpCircle className="w-4 h-4 text-cyan-300" />,
            description:
              'Dynamiczne testy dopasowane do Twojego profilu z wyjaśnieniami odpowiedzi, oceną słabszych obszarów oraz możliwością wygenerowania fiszek naprawczych bezpośrednio z błędnych pytań.'
          },
          {
            id: 'learning-progress',
            title: 'Postępy i Błędy',
            badge: 'Wykrywanie luk',
            icon: <Target className="w-4 h-4 text-rose-300" />,
            description:
              'Zakładka gromadzi potknięcia z Czatu AI, quizów i sesji z Tutorem Maya, prezentuje regułę naprawczą i przenosi utrwalone zagadnienia do sekcji opanowanych po pozytywnych powtórkach.'
          },
          {
            id: 'learning-goals',
            title: 'Cele Edukacyjne i Eksport',
            badge: 'Notatnik i .ics',
            icon: <CheckCircle2 className="w-4 h-4 text-emerald-300" />,
            description:
              'Twórz cele ręcznie, generuj je z AI lub z poziomu czatu (@), dołączaj własne pliki oraz notatki, a także eksportuj plany do Notatnika, kalendarza (.ics) lub bezpiecznego udostępniania.'
          },
          {
            id: 'learning-stats',
            title: 'Statystyki i Analityka Nauki',
            badge: '7 modułów',
            icon: <BarChart2 className="w-4 h-4 text-amber-300" />,
            description:
              'Siedem zakładek analitycznych (Przegląd, Fiszki, Powtórki, Quizy, Tutor Maya, Czas nauki, Nawyki) pokazuje rzeczywiste czasy sesji, postępy i regularność w wybranych przedziałach czasu.'
          },
          {
            id: 'learning-search-profile',
            title: 'Wyszukiwarka na pasku, skróty i profil ucznia',
            badge: 'Personalizacja ID',
            icon: <Search className="w-4 h-4 text-emerald-300" />,
            fullWidth: true,
            description:
              'Okrągła lupa obok przycisku „?” pozwala szybko filtrować materiały w Nauce. Każdy plan, quiz i zestaw fiszek uwzględnia Twój zapisany profil edukacyjny, a schowek (Ctrl+V) wspiera wklejanie zrzutów ekranu i notatek.'
          }
        ] satisfies GlassHelpTileItem[]}
      />

      {/* MODAL GENERATORA CELU Z AI */}
      <AnimatePresence>
        {isAiGoalModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-md animate-fadeIn"
            onClick={() => {
              setIsAiGoalModalOpen(false);
              setGeneratedGoalProposal(null);
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              onClick={(e) => e.stopPropagation()}
              className={`relative w-full ${generatedGoalProposal ? 'max-w-2xl' : 'max-w-xl'} rounded-3xl smoked-liquid-glass bg-slate-900/80 backdrop-blur-[32px] border border-white/15 shadow-[0_24px_64px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.15)] overflow-hidden flex flex-col transition-all duration-300`}
            >
              {/* Nagłówek modala (Stage 5.1 - Floating Liquid Glass bez odciętego border-b) */}
              <div className="flex items-center justify-between px-6 pt-6 pb-2 shrink-0">
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-purple-500/80 to-indigo-500/80 flex items-center justify-center text-white shadow-md shadow-indigo-500/20 border border-white/20">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white">
                      Generuj cel edukacyjny z AI
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Spersonalizowany plan osiągnięć na podstawie Twojego profilu i historii nauki
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsAiGoalModalOpen(false);
                    setGeneratedGoalProposal(null);
                    setGoalGenError(null);
                  }}
                  className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-all cursor-pointer"
                  aria-label="Zamknij"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Treść */}
              <div className="px-6 py-4 space-y-4 text-xs text-slate-200 overflow-y-auto max-h-[70vh]">
                {isGeneratingGoal ? (
                  /* Kiedy generowanie jest w toku: ukryj cały formularz, pokaż kartę ładowania */
                  <div className="p-6 rounded-3xl bg-white/[0.03] border border-white/10 backdrop-blur-md space-y-4 animate-fadeIn my-2">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2.5 text-indigo-300 font-semibold">
                        <Sparkles className="w-4 h-4 text-amber-300 animate-spin" />
                        <span>AI analizuje profil i tworzy cel edukacyjny...</span>
                      </div>
                      <span className="font-mono font-bold text-white text-sm bg-white/5 px-2.5 py-1 rounded-full border border-white/10">
                        {Math.round(goalGenProgress)}%
                      </span>
                    </div>

                    {/* Tor animacji: Strzała lecąca w stronę tarczy */}
                    <div className="relative w-full h-10 flex items-center px-3 bg-slate-950/80 rounded-full border border-white/10 overflow-hidden">
                      <div className="absolute left-3 right-12 h-2 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-purple-500 via-indigo-500 to-emerald-400 transition-all duration-200"
                          style={{ width: `${Math.min(100, Math.max(0, goalGenProgress))}%` }}
                        />
                      </div>

                      <div
                        className="absolute transition-all duration-200 transform -translate-y-1/2 top-1/2 flex items-center justify-center text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.6)]"
                        style={{ left: `calc(10px + ${(Math.min(88, Math.max(0, goalGenProgress)) * 0.78)}%)` }}
                      >
                        <ArrowRight className="w-4 h-4 stroke-[3]" />
                      </div>

                      <div className="absolute right-3 flex items-center justify-center text-emerald-400">
                        <Target className={`w-5 h-5 transition-transform ${goalGenProgress >= 95 ? 'scale-125 text-emerald-300 animate-bounce' : 'text-slate-500'}`} />
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-400 text-center">
                      Personalizowanie kroków, terminów i powiązań z Twoimi quizami i fiszkami...
                    </p>
                  </div>
                ) : !generatedGoalProposal ? (
                  /* Formularz podzielony na 3 szklane karty */
                  <div className="space-y-3.5">
                    {goalGenError && (
                      <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                          <span>{goalGenError}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setGoalGenError(null)}
                          className="p-1 rounded-full hover:bg-white/10 text-rose-200 hover:text-white transition-colors cursor-pointer shrink-0"
                          aria-label="Zamknij komunikat błędu"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    {/* KARTA 1: Przedmiot i Temat */}
                    <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 backdrop-blur-md space-y-3">
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold text-slate-300 block">
                          Przedmiot:
                        </label>
                        <LiquidGlassCombobox
                          value={aiGoalSubject}
                          onChange={setAiGoalSubject}
                          options={subjectsList}
                          placeholder="Wpisz lub wybierz przedmiot (np. Matematyka, Fizyka, Biologia...)"
                          ariaLabel="Przedmiot"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] font-semibold text-slate-300">
                            Zagadnienie / temat:
                          </label>
                          <span className="text-[10px] text-amber-400 font-bold uppercase tracking-wider">
                            Wymagane *
                          </span>
                        </div>
                        <input
                          type="text"
                          required
                          value={aiGoalTopic}
                          onChange={(e) => setAiGoalTopic(e.target.value)}
                          placeholder="np. Równania kwadratowe, Budowa komórki, Rozbiór zdań..."
                          className="w-full bg-slate-900/60 border border-white/10 rounded-2xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400/50 backdrop-blur-md"
                        />
                        {!aiGoalTopic.trim() && (
                          <p className="text-[10px] text-slate-400">Podaj temat, aby AI mogło precyzyjnie skonstruować etapy celu.</p>
                        )}
                      </div>
                    </div>

                    {/* KARTA 2: Zamiar lub trudność */}
                    <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 backdrop-blur-md space-y-1.5">
                      <label className="text-[11px] font-semibold text-slate-300 block">
                        Opisz swój zamiar lub trudność (opcjonalnie):
                      </label>
                      <textarea
                        rows={2}
                        value={aiGoalIntent}
                        onChange={(e) => setAiGoalIntent(e.target.value)}
                        placeholder="np. Często gubię się przy delcie i potrzebuję pewności przed sprawdzianem..."
                        className="w-full bg-slate-900/60 border border-white/10 rounded-2xl p-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400/50 backdrop-blur-md resize-none"
                      />
                    </div>

                    {/* KARTA 3: Horyzont czasowy */}
                    <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 backdrop-blur-md space-y-2">
                      <label className="text-[11px] font-semibold text-slate-300 block">
                        Horyzont czasowy:
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {['3 dni', '1 tydzień', '1 miesiąc'].map((tf) => (
                          <button
                            key={tf}
                            type="button"
                            onClick={() => {
                              setAiGoalTimeframe(tf);
                              setAiGoalCustomDate('');
                            }}
                            className={`py-2 px-3 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                              aiGoalTimeframe === tf
                                ? 'bg-indigo-600/80 text-white border-indigo-400/50 shadow-md shadow-indigo-950/40'
                                : 'bg-white/5 border-white/10 text-slate-300 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            {tf}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setAiGoalTimeframe('custom')}
                          className={`py-2 px-3 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                            aiGoalTimeframe === 'custom'
                              ? 'bg-indigo-600/80 text-white border-indigo-400/50 shadow-md shadow-indigo-950/40'
                              : 'bg-white/5 border-white/10 text-slate-300 hover:text-white hover:bg-white/10'
                          }`}
                        >
                          Własna data
                        </button>
                      </div>

                      {aiGoalTimeframe === 'custom' && (
                        <div className="pt-2 animate-fadeIn">
                          <input
                            type="date"
                            value={aiGoalCustomDate}
                            onChange={(e) => setAiGoalCustomDate(e.target.value)}
                            min={new Date().toISOString().split('T')[0]}
                            className="w-full bg-slate-900/60 border border-indigo-500/40 rounded-2xl px-4 py-2 text-xs text-white focus:outline-none focus:border-indigo-400 backdrop-blur-md"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  /* Podgląd wygenerowanej propozycji celu z możliwością modyfikacji */
                  <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/10 backdrop-blur-md space-y-4 animate-fadeIn">
                    <div className="flex items-center justify-between">
                      <span className="px-3 py-1 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        {generatedGoalProposal.category || 'Cel AI'}
                      </span>
                      <span className="text-[11px] text-indigo-300 font-medium">
                        Przedmiot: <strong className="text-white">{generatedGoalProposal.subject}</strong>
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-slate-300">Tytuł celu:</label>
                      <input
                        type="text"
                        value={generatedGoalProposal.title}
                        onChange={(e) =>
                          setGeneratedGoalProposal({ ...generatedGoalProposal, title: e.target.value })
                        }
                        className="w-full bg-slate-900/60 border border-white/10 rounded-2xl px-4 py-2.5 text-xs text-white font-bold backdrop-blur-md focus:outline-none focus:border-indigo-400/50"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold text-slate-300">Opis i etapy:</label>
                      <textarea
                        rows={3}
                        value={generatedGoalProposal.description}
                        onChange={(e) =>
                          setGeneratedGoalProposal({ ...generatedGoalProposal, description: e.target.value })
                        }
                        className="w-full bg-slate-900/60 border border-white/10 rounded-2xl p-3 text-xs text-slate-300 resize-none backdrop-blur-md focus:outline-none focus:border-indigo-400/50"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold text-slate-300">Termin:</label>
                        <input
                          type="date"
                          value={generatedGoalProposal.deadline}
                          onChange={(e) =>
                            setGeneratedGoalProposal({ ...generatedGoalProposal, deadline: e.target.value })
                          }
                          className="w-full bg-slate-900/60 border border-white/10 rounded-2xl px-4 py-2 text-xs text-white backdrop-blur-md focus:outline-none focus:border-indigo-400/50"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold text-slate-300">Kluczowe tematy:</label>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {generatedGoalProposal.topics?.map((t, idx) => (
                            <span key={idx} className="px-2.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/20 text-[10px] text-indigo-300 font-medium">
                              {t}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Stopka akcji (Stage 5.1 - Płynna kapsuła bez odciętego border-t i ciemnego tła) */}
              <div className="px-6 pb-6 pt-2 flex justify-end gap-2.5 shrink-0 bg-transparent">
                <button
                  type="button"
                  onClick={() => {
                    setIsAiGoalModalOpen(false);
                    setGeneratedGoalProposal(null);
                  }}
                  className="px-5 py-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white text-xs font-semibold transition-all active:scale-95 cursor-pointer"
                >
                  Anuluj
                </button>

                {!generatedGoalProposal ? (
                  <button
                    type="button"
                    disabled={isGeneratingGoal || !aiGoalTopic.trim()}
                    onClick={handleGenerateAiGoal}
                    className="px-6 py-2 rounded-full bg-gradient-to-r from-purple-600/80 to-indigo-600/80 hover:from-purple-500 hover:to-indigo-500 disabled:opacity-40 text-white text-xs font-bold shadow-lg shadow-indigo-950/40 border border-indigo-400/30 transition-all active:scale-95 flex items-center space-x-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    <span>{isGeneratingGoal ? 'Generowanie...' : 'Generuj'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleConfirmAiGoal}
                    className="px-6 py-2 rounded-full bg-emerald-600/80 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg shadow-emerald-950/40 border border-emerald-400/30 transition-all active:scale-95 flex items-center space-x-1.5 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Zatwierdź cel</span>
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal potwierdzenia usunięcia planu nauki */}
      <AnimatePresence>
        {confirmDeletePlan && (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn"
            onClick={() => setConfirmDeletePlan(null)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl smoked-liquid-glass bg-slate-900/95 backdrop-blur-[28px] border border-rose-400/30 p-6 space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.15)] relative text-center"
            >
              <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center mx-auto text-rose-300 shadow-inner">
                <AnimatedTrashIcon isHovered={true} className="w-6 h-6 text-rose-300" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-bold text-white">Usunąć plan nauki?</h4>
                <p className="text-xs font-semibold text-rose-200/90 line-clamp-2 px-2">
                  „{confirmDeletePlan.title || confirmDeletePlan.topic}”
                </p>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Czy na pewno chcesz usunąć ten plan nauki? Postęp realizacji ({confirmDeletePlan.completedSteps?.length || 0} z {confirmDeletePlan.milestones?.length || 0} etapów) zostanie bezpowrotnie usunięty.
              </p>
              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeletePlan(null)}
                  className="flex-1 px-4 py-2.5 rounded-full border border-white/10 smoked-liquid-glass bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all active:scale-95 cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmDeletePlan(confirmDeletePlan.id)}
                  className="flex-1 px-4 py-2.5 rounded-full smoked-liquid-glass bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-bold shadow-lg shadow-rose-950/40 border border-rose-400/30 transition-all active:scale-95 cursor-pointer"
                >
                  Usuń plan
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal potwierdzenia usunięcia z kolejki powtórek (Stage 3.6) */}
      <AnimatePresence>
        {confirmRemoveFromQueue && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-sm rounded-3xl smoked-liquid-glass bg-slate-900/95 backdrop-blur-[28px] border border-white/15 p-6 space-y-4 shadow-2xl relative text-center"
            >
              <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center mx-auto text-rose-300">
                <AnimatedTrashIcon className="w-6 h-6 text-rose-300" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-white">Usunąć z kolejki powtórek?</h4>
                <p className="text-xs text-slate-300 line-clamp-2 px-2">
                  „{confirmRemoveFromQueue.title}”
                </p>
              </div>
              <p className="text-[11px] text-slate-400">
                To zagadnienie nie będzie się już pojawiać jako wymagające powtórki.
              </p>
              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmRemoveFromQueue(null)}
                  className="flex-1 px-4 py-2 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-300 hover:text-white transition-all cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (confirmRemoveFromQueue.type === 'mistake') {
                      handleToggleReviewQueue(confirmRemoveFromQueue.id, true);
                    } else {
                      ecosystemService.updateCardReview(confirmRemoveFromQueue.id, true);
                      setAllCards(ecosystemService.getAllCards());
                      setDecks(ecosystemService.getDecks());
                    }
                    soundEffects.play('pop');
                    setConfirmRemoveFromQueue(null);
                    setActionFeedbackToast({
                      type: 'success',
                      message: 'Usunięto zagadnienie z kolejki powtórek.'
                    });
                  }}
                  className="flex-1 px-4 py-2 rounded-full bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-bold shadow-lg shadow-rose-950/40 border border-rose-400/30 transition-all cursor-pointer"
                >
                  Usuń z kolejki
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Powiadomienie toast (efekt Liquid Glass w kapsułce) */}
      {actionFeedbackToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-4 sm:right-6 z-50 max-w-[calc(100vw-2rem)] sm:max-w-md px-4 sm:px-5 py-2.5 rounded-full smoked-liquid-glass bg-slate-950/55 border border-white/18 text-xs text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-[28px] flex items-center gap-2.5 animate-fadeIn"
        >
          <span className="w-6 h-6 rounded-full bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          </span>
          <span className="leading-snug font-medium">{actionFeedbackToast.message}</span>
        </div>
      )}

      {/* Nieobcięta animacja +1 unosząca się swobodnie nad zakładką Opanowane (bez obcinania przez overflow kontenerów) */}
      <AnimatePresence>
        {showMasteredPlusOne && masteredTabCoords && (
          <motion.div
            initial={{ opacity: 0, scale: 0.35, y: 6 }}
            animate={{ opacity: 1, scale: [0.35, 1.28, 1], y: -26 }}
            exit={{ opacity: 0, scale: 0.5, y: -44 }}
            transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
            style={{
              position: 'fixed',
              left: masteredTabCoords.x,
              top: masteredTabCoords.y,
              transform: 'translateX(-50%)',
              zIndex: 9999,
              pointerEvents: 'none'
            }}
            className="flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-emerald-500/95 text-white text-xs font-black shadow-[0_0_24px_rgba(16,185,129,0.85)] border border-emerald-300/80 backdrop-blur-md select-none"
          >
            <Check className="w-3.5 h-3.5 text-white stroke-[3]" />
            <span>+1 Opanowane!</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
