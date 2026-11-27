import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import { MotionConfig } from 'framer-motion';
import { retryableLazy } from '../../utils/lazyWithRetry';
import {
  UserProfile,
  UserProgress,
  UserAccount,
  EducationLevel,
  UserStatistics,
  PreferenceMode,
  ResponseLengthValue,
  DetailLevelValue,
  ExamplesCountValue,
  LearningPaceValue
} from '../../types';
import { profileService } from '../../services/profileService';
import { isProfilePersonalized, isNonPersonalizedMode } from '../../services/modeIsolation';
import { PersonalizationLockCard } from '../common/PersonalizationLockCard';
import { preferencesService } from '../../services/preferencesService';
import { statisticsService } from '../../services/statisticsService';
import { subjectService } from '../../services/subjectService';
import { PersonalizationEngine } from '../../services/personalizationEngine';
import { memoryService } from '../../services/memoryService';
import { goalService } from '../../services/goalService';
import { soundEffects } from '../../utils/soundEffects';
import { dedupeNormalizedList, syncProfileTutorSettings } from '../../utils/profileTutorSync';
import { navigationHistory } from '../../services/navigationHistory';
import { parseProfileSubRoute } from '../../utils/moduleRoutes';
import { useOverlayHistorySync } from '../../hooks/useOverlayHistorySync';
import { useScrollHistoryRestoration } from '../../hooks/useScrollHistoryRestoration';
import {
  AVATAR_CROP_VIEWPORT_SIZE,
  AVATAR_EXPORT_SIZE,
  computeAvatarCropGeometry,
  renderCroppedAvatarDataUrl
} from '../../utils/avatarCrop';
import {
  getAgeGroupOptions,
  detectNameGender,
  checkAddressFormConsistency,
  tGender
} from '../../utils/grammarUtils';
import { UserAvatar } from '../common/UserAvatar';
import { FloatingCapsuleNav, CapsuleNavItem } from '../common/FloatingCapsuleNav';
import { SidebarMenuButton } from '../common/SidebarMenuButton';
import {
  AnimatedUserIcon,
  AnimatedEducationIcon,
  AnimatedTargetCheckIcon,
  AnimatedStatsBarsIcon
} from '../common/AnimatedNavIcons';
import {
  EDUCATION_LEVELS,
  POPULAR_SCHOOL_SUBJECTS,
  POPULAR_INTERESTS,
  getEducationLevelOption,
  getDynamicContextFieldLabel
} from '../../constants/educationLevels';
import {
  User,
  GraduationCap,
  Sparkles,
  CheckCircle2,
  Save,
  LogIn,
  Target,
  Sliders,
  Plus,
  Minus,
  X,
  AlertCircle,
  Loader2,
  BookOpen,
  Camera,
  Trash2,
  Search,
  Star,
  BookMarked,
  Heart,
  Check,
  Compass,
  Menu,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  BarChart2,
  Pencil
} from 'lucide-react';
const loadStatisticsDashboard = () =>
  import('../statistics/StatisticsDashboard').then((m) => ({ default: m.StatisticsDashboard }));
const StatisticsDashboard = retryableLazy(loadStatisticsDashboard);
import { QrPairingPanel } from './QrPairingPanel';
import { ConnectedDevicesPanel } from './ConnectedDevicesPanel';

interface ProfileViewProps {
  profile: UserProfile;
  isPersonalized?: boolean;
  onOpenPersonalization?: () => void;
  onOpenExistingAccount?: (tab?: 'recovery' | 'qr', options?: { autoScanQr?: boolean }) => void;
  onUpdateProfile: (newProfile: UserProfile) => void;
  progress: UserProgress;
  account: UserAccount | null;
  onOpenAuthModal: () => void;
  onOpenSidebar: () => void;
  isSidebarOpen: boolean;
  isMobile: boolean;
  initialTab?: 'profile' | 'education' | 'interests_goals' | 'statistics';
  requestedTab?: 'profile' | 'education' | 'interests_goals' | 'statistics';
  requestedTabVersion?: number;
  onConsumeInitialTab?: () => void;
  onConsumeRequestedTab?: () => void;
  onNavigateToTab?: (
    tab: 'chat' | 'tutor' | 'learning' | 'settings' | 'profile',
    options?: { conversationId?: string; topicHint?: string; timestamp?: string }
  ) => void;
  onNavigateToLearning?: (
    section: 'nauka' | 'fiszki' | 'quizy' | 'statystyki' | 'cele' | 'postepy',
    deckId?: string,
    planId?: string,
    options?: { cardId?: string; deckTitle?: string; quizId?: string }
  ) => void;
}

// Normalizowany snapshot profilu dla 100% precyzyjnego wykrywania niezapisanych zmian
const getProfileSnapshot = (p: Partial<UserProfile>) => {
  return JSON.stringify({
    preferredName: (p.preferredName || '').trim(),
    addressForm: p.addressForm || (p.gender === 'female' ? 'female' : 'male'),
    age: p.age !== undefined && p.age !== null && !isNaN(Number(p.age)) ? Number(p.age) : null,
    ageGroup: p.ageGroup || 'teen',
    educationLevel: p.educationLevel || 'auto',
    schoolGrade: (p.schoolGrade || '').trim(),
    schoolField: (p.schoolField || '').trim(),
    programSubjects: dedupeNormalizedList(p.programSubjects).sort(),
    interestedSubjects: dedupeNormalizedList(p.interestedSubjects).sort(),
    mainSubject: (p.mainSubject || '').trim(),
    additionalSubjects: dedupeNormalizedList(p.additionalSubjects).sort(),
    customSubjects: dedupeNormalizedList(p.customSubjects).sort(),
    leadingSubjects: dedupeNormalizedList(p.leadingSubjects).sort(),
    currentLearningPriority: (p.currentLearningPriority || '').trim(),
    avatarUrl: p.avatarUrl || '',
    interests: [...(p.interests || [])].sort(),
    customInterests: [...(p.customInterests || [])].sort(),
    currentSkills: p.currentSkills || 'intermediate',
    goals: [...(p.goals || [])].sort(),
    customGoals: [...(p.customGoals || [])].sort(),
    explanationPreference: p.explanationPreference || 'auto',
    responseLength: p.responseLengthMode === 'automatic' ? 'auto' : (p.responseLengthValue || 'balanced'),
    responseLengthMode: p.responseLengthMode || 'automatic',
    responseLengthValue: p.responseLengthValue || 'balanced',
    detailLevel: p.detailLevelMode === 'automatic' ? 'auto' : (p.detailLevelValue || 'detailed'),
    detailLevelMode: p.detailLevelMode || 'automatic',
    detailLevelValue: p.detailLevelValue || 'detailed',
    examplesCount: p.examplesCountMode === 'automatic' ? 'auto' : (p.examplesCountValue || 'moderate'),
    examplesCountMode: p.examplesCountMode || 'automatic',
    examplesCountValue: p.examplesCountValue || 'moderate',
    learningPace: p.learningPaceMode === 'automatic' ? 'auto' : (p.learningPaceValue || 'standard'),
    learningPaceMode: p.learningPaceMode || 'automatic',
    learningPaceValue: p.learningPaceValue || 'standard'
  });
};

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  isPersonalized,
  onOpenPersonalization,
  onOpenExistingAccount,
  onUpdateProfile,
  progress,
  account,
  onOpenAuthModal,
  onOpenSidebar,
  isSidebarOpen,
  isMobile,
  initialTab,
  requestedTab,
  requestedTabVersion,
  onConsumeInitialTab,
  onConsumeRequestedTab,
  onNavigateToTab,
  onNavigateToLearning
}) => {
  const isLockedByMode = isPersonalized === false || !isProfilePersonalized(profile) || isNonPersonalizedMode();
  // Referencja do ukrytego inputu wgrywania awatara
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [avatarUrl, setAvatarUrl] = useState<string>(profile.avatarUrl || account?.avatarUrl || '');
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);

  // Stan kadrowania i przybliżania zdjęcia (Avatar Crop & Zoom popup)
  const [isAvatarCropOpen, setIsAvatarCropOpen] = useState(false);
  useOverlayHistorySync('profile_avatar_crop', isAvatarCropOpen, () => setIsAvatarCropOpen(false));
  const [cropImageSrc, setCropImageSrc] = useState<string>('');
  const [cropZoom, setCropZoom] = useState<number>(1);
  const [cropOffset, setCropOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [cropNaturalSize, setCropNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [isDraggingCrop, setIsDraggingCrop] = useState(false);
  const cropDragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const cropFileInputRef = useRef<HTMLInputElement>(null);
  const cropImageRef = useRef<HTMLImageElement>(null);
  const lastAvatarFromPropsRef = useRef<string>(profile.avatarUrl || account?.avatarUrl || '');
  const mainScrollRef = useRef<HTMLElement | null>(null);

  // Pływające zakładki profilu: [Profil] [Edukacja] [Zainteresowania & Cele] [Statystyki]
  const initialProfileSnap = navigationHistory.peekCurrentOrLocationSnapshot('profile');
  const [activeTab, setActiveTab] = useState<'profile' | 'education' | 'interests_goals' | 'statistics'>(() => {
    if (initialProfileSnap.tab === 'profile' && initialProfileSnap.subRoute) {
      return parseProfileSubRoute(initialProfileSnap.subRoute, 'profile');
    }
    return (initialTab as any) === 'ai_style' ? 'profile' : (initialTab || 'profile');
  });
  const lastAppliedProfileSigRef = useRef<string | null>(null);
  const hasSyncedProfileInitialRef = useRef(false);

  useScrollHistoryRestoration(mainScrollRef, 'profile', {
    routeKey: `${isLockedByMode ? 'locked' : 'unlocked'}:${activeTab}`
  });

  useEffect(() => {
    if (initialTab) {
      setActiveTab((initialTab as any) === 'ai_style' ? 'profile' : initialTab);
      onConsumeInitialTab?.();
    }
  }, [initialTab, onConsumeInitialTab]);

  useEffect(() => {
    if (!requestedTab) return;
    setActiveTab(requestedTab);
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
    onConsumeRequestedTab?.();
  }, [requestedTab, requestedTabVersion, onConsumeRequestedTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (navigationHistory.isApplyingExternalNavigation()) return;
    if (lastAppliedProfileSigRef.current !== null) {
      const expected = lastAppliedProfileSigRef.current;
      lastAppliedProfileSigRef.current = null;
      if (activeTab === expected) {
        return;
      }
    }
    const subRoute = activeTab === 'profile' ? null : activeTab;
    const mode = !hasSyncedProfileInitialRef.current ? 'replace' : 'push';
    hasSyncedProfileInitialRef.current = true;
    navigationHistory.syncModuleRoute(
      'profile',
      { subRoute, nestedState: { activeTab } },
      mode
    );
  }, [activeTab]);

  useEffect(() => {
    return navigationHistory.subscribe((snap, meta) => {
      if (snap.tab !== 'profile') return;
      if (meta.source !== 'popstate' && meta.source !== 'hashchange' && meta.source !== 'init') return;
      const targetTab = parseProfileSubRoute(snap.subRoute, 'profile');
      lastAppliedProfileSigRef.current = targetTab;
      setActiveTab(targetTab);
    });
  }, []);

  // Baseline zapisanego profilu do natychmiastowego resetowania stanu dirty
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() => getProfileSnapshot(profile));

  // Stan formularza profilu
  const [preferredName, setPreferredName] = useState(profile.preferredName || '');
  const [addressForm, setAddressForm] = useState<'male' | 'female'>(
    profile.addressForm || (profile.gender === 'female' ? 'female' : 'male')
  );
  const [genderMismatchError, setGenderMismatchError] = useState<string | null>(null);
  const [age, setAge] = useState<string>(profile.age !== undefined && profile.age !== null ? String(profile.age) : '');
  const [ageGroup, setAgeGroup] = useState<UserProfile['ageGroup']>(profile.ageGroup || 'teen');
  const [educationLevel, setEducationLevel] = useState<EducationLevel>(profile.educationLevel || 'auto');
  const [schoolGrade, setSchoolGrade] = useState(profile.schoolGrade || '');
  const [schoolField, setSchoolField] = useState(profile.schoolField || '');

  // Nowe przedmioty w programie nauczania oraz przedmioty, które użytkownik lubi / pasjonują go
  const [programSubjects, setProgramSubjects] = useState<string[]>(
    profile.programSubjects || (profile.mainSubject ? [profile.mainSubject] : [])
  );
  const [customProgramSubjectInput, setCustomProgramSubjectInput] = useState('');

  const [interestedSubjects, setInterestedSubjects] = useState<string[]>(
    profile.interestedSubjects || profile.additionalSubjects || []
  );
  const [customInterestedSubjectInput, setCustomInterestedSubjectInput] = useState('');

  // Przedmioty: główny + dodatkowe (bez sztucznego limitu liczby) + katalog centralny
  const initialMainSubject = profile.mainSubject || (profile.subjects && profile.subjects[0]) || '';
  const [mainSubject, setMainSubject] = useState<string>(initialMainSubject);
  const [additionalSubjects, setAdditionalSubjects] = useState<string[]>(
    profile.additionalSubjects || (profile.subjects ? profile.subjects.filter((s) => s !== initialMainSubject) : [])
  );
  const [customSubjects, setCustomSubjects] = useState<string[]>(
    profile.customSubjects || subjectService.getCustomSubjects()
  );
  const [customSubjectInput, setCustomSubjectInput] = useState('');
  const [subjectCategoryFilter, setSubjectCategoryFilter] = useState<string>('all');
  const [subjectSearchQuery, setSubjectSearchQuery] = useState<string>('');

  const [interests, setInterests] = useState<string[]>(profile.interests || []);
  const [customInterests, setCustomInterests] = useState<string[]>(profile.customInterests || []);
  const [customInterestInput, setCustomInterestInput] = useState('');
  const [currentSkills, setCurrentSkills] = useState<UserProfile['currentSkills']>(profile.currentSkills || 'intermediate');
  const [goals, setGoals] = useState<string[]>(profile.goals || []);
  const [customGoals, setCustomGoals] = useState<string[]>(profile.customGoals || []);
  const [customGoalInput, setCustomGoalInput] = useState('');
  const [manualLearningPriority, setManualLearningPriority] = useState<string>(profile.currentLearningPriority || '');
  const [customPriorityInput, setCustomPriorityInput] = useState<string>('');
  const [isPriorityEditorOpen, setIsPriorityEditorOpen] = useState(false);
  const [explanationPreference, setExplanationPreference] = useState<UserProfile['explanationPreference']>(
    profile.explanationPreference || 'auto'
  );
  const [responseLengthMode, setResponseLengthMode] = useState<PreferenceMode>(
    profile.responseLengthMode || (profile.responseLength === 'auto' ? 'automatic' : 'manual')
  );
  const [responseLengthValue, setResponseLengthValue] = useState<ResponseLengthValue>(
    profile.responseLengthValue || (profile.responseLength && profile.responseLength !== 'auto' ? (profile.responseLength as ResponseLengthValue) : 'balanced')
  );
  const [responseLength, setResponseLength] = useState<any>(
    profile.responseLengthMode === 'manual' ? (profile.responseLengthValue || profile.responseLength || 'balanced') : 'auto'
  );

  const [detailLevelMode, setDetailLevelMode] = useState<PreferenceMode>(
    profile.detailLevelMode || profile.analysisDepthMode || (profile.detailLevel === 'auto' ? 'automatic' : 'manual')
  );
  const [detailLevelValue, setDetailLevelValue] = useState<DetailLevelValue>(
    profile.detailLevelValue || (profile.detailLevel && profile.detailLevel !== 'auto' ? (profile.detailLevel as DetailLevelValue) : 'detailed')
  );
  const [detailLevel, setDetailLevel] = useState<any>(
    profile.detailLevelMode === 'manual' || profile.analysisDepthMode === 'manual' ? (profile.detailLevelValue || profile.detailLevel || 'detailed') : 'auto'
  );

  const [examplesCountMode, setExamplesCountMode] = useState<PreferenceMode>(
    profile.examplesCountMode || profile.exampleCountMode || (profile.examplesCount === 'auto' ? 'automatic' : 'manual')
  );
  const [examplesCountValue, setExamplesCountValue] = useState<ExamplesCountValue>(
    profile.examplesCountValue || (profile.examplesCount && profile.examplesCount !== 'auto' ? (profile.examplesCount as ExamplesCountValue) : 'moderate')
  );
  const [examplesCount, setExamplesCount] = useState<any>(
    profile.examplesCountMode === 'manual' || profile.exampleCountMode === 'manual' ? (profile.examplesCountValue || profile.examplesCount || 'moderate') : 'auto'
  );

  const [learningPaceMode, setLearningPaceMode] = useState<PreferenceMode>(
    profile.learningPaceMode || (profile.learningPace === 'auto' ? 'automatic' : 'manual')
  );
  const [learningPaceValue, setLearningPaceValue] = useState<LearningPaceValue>(
    profile.learningPaceValue || (profile.learningPace && profile.learningPace !== 'auto' ? (profile.learningPace as LearningPaceValue) : 'standard')
  );
  const [learningPace, setLearningPace] = useState<any>(
    profile.learningPaceMode === 'manual' ? (profile.learningPaceValue || profile.learningPace || 'standard') : 'auto'
  );

  // Stan operacji zapisu i powiadomień (Toast)
  const [isSaving, setIsSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string; details?: string } | null>(null);

  // Prawdziwe statystyki użytkownika oraz historia błędów — ładowane tylko dla zakładek Profil / Edukacja
  const needsProfileSummaryStats = !isLockedByMode && (activeTab === 'profile' || activeTab === 'education');
  const [stats, setStats] = useState<UserStatistics | null>(() =>
    !isLockedByMode && (activeTab === 'profile' || activeTab === 'education')
      ? statisticsService.getStatistics()
      : null
  );
  const [mistakesVersion, setMistakesVersion] = useState<number>(0);

  useEffect(() => {
    if (!needsProfileSummaryStats) return;
    setStats(statisticsService.getStatistics());
    const unsubStats = statisticsService.subscribe(() => {
      setStats(statisticsService.getStatistics());
    });
    const unsubMem =
      activeTab === 'profile'
        ? memoryService.subscribe(() => {
            setMistakesVersion((v) => v + 1);
          })
        : () => {};
    return () => {
      unsubStats();
      unsubMem();
    };
  }, [needsProfileSummaryStats, activeTab]);

  // Data utworzenia konta ze zweryfikowanego źródła (konto zarejestrowane lub utrwalone konto gościa)
  const accountCreatedLabel = useMemo(() => {
    const rawTimestamp =
      (account && !account.isGuest ? account.createdAt : undefined) ||
      account?.createdAt ||
      (profile as any)?.createdAt;
    if (!rawTimestamp) return 'brak danych';
    const parsed = new Date(rawTimestamp);
    if (Number.isNaN(parsed.getTime())) return 'brak danych';
    return parsed.toLocaleDateString('pl-PL', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  }, [account, profile]);

  // Krótka linia meta pod datą utworzenia: klasa • kierunek • wiek
  const profileMetaLine = useMemo(() => {
    const cleanGrade = schoolGrade.trim();
    const cleanField = schoolField.trim();
    const cleanAge = age.trim();
    const parsedAge = cleanAge !== '' ? Number(cleanAge) : NaN;
    const ageText = cleanAge !== '' && !Number.isNaN(parsedAge) && parsedAge > 0 ? `${parsedAge} lat` : '';

    return [cleanGrade, cleanField, ageText].filter(Boolean).join(' • ');
  }, [schoolGrade, schoolField, age]);

  // Rzeczywiste metryki przeglądu oparte na zdarzeniach w StatisticsService i MemoryService (liczone wyłącznie na zakładce Profil)
  const overviewMetrics = useMemo(() => {
    if (isLockedByMode || activeTab !== 'profile' || !stats) {
      return {
        totalStudyLabel: '0 min',
        weekStudyLabel: '0 min',
        tutorSessionsThisWeek: 0,
        quizzesAndFlashcardsLabel: '0 quizów • 0 fiszek',
        newMistakesThisWeek: 0,
        resolvedMistakesThisWeek: 0
      };
    }
    const dailySummaries = statisticsService.getDailySummaries();
    const now = new Date();
    const dayOfWeekMon1To7 = now.getDay() === 0 ? 7 : now.getDay();
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (dayOfWeekMon1To7 - 1));
    const weekStartMs = monday.getTime();

    let tutorSessionsThisWeek = 0;
    for (let i = 0; i < dayOfWeekMon1To7; i++) {
      const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const summary = dailySummaries[key];
      if (summary) {
        tutorSessionsThisWeek += summary.tutorSessionsCount || 0;
      }
    }

    const mistakes = memoryService.getMistakes();
    let newMistakesThisWeek = 0;
    let resolvedMistakesThisWeek = 0;
    for (const m of mistakes) {
      if (m.lastOccurred) {
        const occMs = new Date(m.lastOccurred).getTime();
        if (!Number.isNaN(occMs) && occMs >= weekStartMs) {
          newMistakesThisWeek += 1;
        }
      }
      if (m.resolved && m.resolvedAt) {
        const resMs = new Date(m.resolvedAt).getTime();
        if (!Number.isNaN(resMs) && resMs >= weekStartMs) {
          resolvedMistakesThisWeek += 1;
        }
      }
    }

    const quizzesTotal = stats.completedQuizzesCount || 0;
    const flashcardsTotal = stats.flashcardsReviewedCount || 0;
    const quizWord = quizzesTotal === 1 ? 'quiz' : (quizzesTotal % 10 >= 2 && quizzesTotal % 10 <= 4 && (quizzesTotal % 100 < 10 || quizzesTotal % 100 >= 20) ? 'quizy' : 'quizów');
    const flashWord = flashcardsTotal === 1 ? 'fiszka' : (flashcardsTotal % 10 >= 2 && flashcardsTotal % 10 <= 4 && (flashcardsTotal % 100 < 10 || flashcardsTotal % 100 >= 20) ? 'fiszki' : 'fiszek');

    return {
      totalStudyLabel: statisticsService.formatDuration({
        seconds: stats.totalStudySeconds,
        minutes: stats.totalStudyMinutes
      }),
      weekStudyLabel: statisticsService.formatDuration({
        minutes: stats.thisWeekMinutes
      }),
      tutorSessionsThisWeek,
      quizzesAndFlashcardsLabel: `${quizzesTotal} ${quizWord} • ${flashcardsTotal} ${flashWord}`,
      newMistakesThisWeek,
      resolvedMistakesThisWeek
    };
  }, [isLockedByMode, activeTab, stats, mistakesVersion]);

  // Gdy zmieni się wyłącznie avatarUrl (np. po zapisaniu lub usunięciu zdjęcia w modalu),
  // aktualizujemy tylko avatar bez nadpisywania niezapisanych zmian innych pól formularza.
  const prevProfileSnapshotRef = useRef<string>(getProfileSnapshot(profile));

  // Synchronizacja stanu formularza, gdy profil z zewnątrz ulegnie aktualizacji
  useEffect(() => {
    const incomingAvatar = profile.avatarUrl || account?.avatarUrl || '';
    const nextSnapshotWithoutAvatar = getProfileSnapshot({ ...profile, avatarUrl: '' });
    const prevSnapshotWithoutAvatar = (() => {
      try {
        const parsed = JSON.parse(prevProfileSnapshotRef.current);
        parsed.avatarUrl = '';
        return JSON.stringify(parsed);
      } catch {
        return '';
      }
    })();

    prevProfileSnapshotRef.current = getProfileSnapshot(profile);

    if (incomingAvatar !== lastAvatarFromPropsRef.current) {
      lastAvatarFromPropsRef.current = incomingAvatar;
      setAvatarUrl(incomingAvatar);
      setSavedSnapshot((prev) => {
        try {
          const parsed = JSON.parse(prev);
          parsed.avatarUrl = profile.avatarUrl || '';
          return JSON.stringify(parsed);
        } catch {
          return getProfileSnapshot(profile);
        }
      });
      if (nextSnapshotWithoutAvatar === prevSnapshotWithoutAvatar) {
        return;
      }
    }

    setPreferredName(profile.preferredName || '');
    setAddressForm(profile.addressForm || (profile.gender === 'female' ? 'female' : 'male'));
    setGenderMismatchError(null);
    setAge(profile.age !== undefined && profile.age !== null ? String(profile.age) : '');
    setAgeGroup(profile.ageGroup || 'teen');
    setEducationLevel(profile.educationLevel || 'auto');
    setSchoolGrade(profile.schoolGrade || '');
    setSchoolField(profile.schoolField || '');

    setProgramSubjects(profile.programSubjects || (profile.mainSubject ? [profile.mainSubject] : []));
    setInterestedSubjects(profile.interestedSubjects || profile.additionalSubjects || []);

    const effMain = profile.mainSubject || (profile.subjects && profile.subjects[0]) || '';
    setMainSubject(effMain);
    setAdditionalSubjects(
      profile.additionalSubjects || (profile.subjects ? profile.subjects.filter((s) => s !== effMain) : [])
    );
    setCustomSubjects(profile.customSubjects || subjectService.getCustomSubjects());
    setAvatarUrl(profile.avatarUrl || account?.avatarUrl || '');

    setInterests(profile.interests || []);
    setCustomInterests(profile.customInterests || []);
    setCurrentSkills(profile.currentSkills || 'intermediate');
    setGoals(profile.goals || []);
    setCustomGoals(profile.customGoals || []);
    setManualLearningPriority(profile.currentLearningPriority || '');
    setCustomPriorityInput('');
    setIsPriorityEditorOpen(false);
    setExplanationPreference(profile.explanationPreference || 'auto');

    const rMode: PreferenceMode = profile.responseLengthMode || (profile.responseLength === 'auto' ? 'automatic' : 'manual');
    const rVal: ResponseLengthValue = profile.responseLengthValue || (profile.responseLength && profile.responseLength !== 'auto' ? (profile.responseLength as ResponseLengthValue) : 'balanced');
    setResponseLengthMode(rMode);
    setResponseLengthValue(rVal);
    setResponseLength(rMode === 'automatic' ? 'auto' : rVal);

    const dMode: PreferenceMode = profile.detailLevelMode || profile.analysisDepthMode || (profile.detailLevel === 'auto' ? 'automatic' : 'manual');
    const dVal: DetailLevelValue = profile.detailLevelValue || (profile.detailLevel && profile.detailLevel !== 'auto' ? (profile.detailLevel as DetailLevelValue) : 'detailed');
    setDetailLevelMode(dMode);
    setDetailLevelValue(dVal);
    setDetailLevel(dMode === 'automatic' ? 'auto' : dVal);

    const eMode: PreferenceMode = profile.examplesCountMode || profile.exampleCountMode || (profile.examplesCount === 'auto' ? 'automatic' : 'manual');
    const eVal: ExamplesCountValue = profile.examplesCountValue || (profile.examplesCount && profile.examplesCount !== 'auto' ? (profile.examplesCount as ExamplesCountValue) : 'moderate');
    setExamplesCountMode(eMode);
    setExamplesCountValue(eVal);
    setExamplesCount(eMode === 'automatic' ? 'auto' : eVal);

    const pMode: PreferenceMode = profile.learningPaceMode || (profile.learningPace === 'auto' ? 'automatic' : 'manual');
    const pVal: LearningPaceValue = profile.learningPaceValue || (profile.learningPace && profile.learningPace !== 'auto' ? (profile.learningPace as LearningPaceValue) : 'standard');
    setLearningPaceMode(pMode);
    setLearningPaceValue(pVal);
    setLearningPace(pMode === 'automatic' ? 'auto' : pVal);
  }, [profile, account]);

  // Lista popularnych zainteresowań
  const popularInterests = [
    'Programowanie',
    'Matematyka',
    'Technologia & AI',
    'Fizyka',
    'Gry i grafika',
    'Biologia & Medycyna',
    'Historia',
    'Języki obce',
    'Muzyka i sztuka',
    'Robotyka',
    'Astronomia',
    'Chemia',
    'Sport i motoryzacja'
  ];

  // Lista popularnych celów
  const popularGoals = [
    'Zrozumienie trudnych tematów',
    'Przygotowanie do kartkówki lub sprawdzianu',
    'Przygotowanie do egzaminu / matury',
    'Rozwiązywanie zadań krok po kroku',
    'Nauka kodowania i algorytmów',
    'Szybka powtórka wiedzy przed lekcją'
  ];

  // Dynamiczne dedukowanie bieżącego priorytetu dydaktycznego (PersonalizationEngine)
  const autoResolvedPriority = useMemo(() => {
    const cleanProgram = dedupeNormalizedList(programSubjects);
    const cleanInterested = dedupeNormalizedList(interestedSubjects);
    return PersonalizationEngine.resolveDynamicLearningPriority(
      {
        preferredName,
        educationLevel,
        schoolGrade,
        schoolField,
        mainSubject: cleanProgram[0] || cleanInterested[0] || mainSubject || '',
        additionalSubjects: cleanInterested.length > 0 ? cleanInterested : additionalSubjects,
        customSubjects,
        goals
      },
      stats || undefined
    );
  }, [preferredName, educationLevel, schoolGrade, schoolField, programSubjects, interestedSubjects, mainSubject, additionalSubjects, customSubjects, goals, stats]);

  // Efektywny priorytet do wyświetlenia (wybrany przez użytkownika lub automatyczny z silnika AI)
  const effectiveLearningPriority = useMemo(() => {
    return manualLearningPriority.trim() || autoResolvedPriority;
  }, [manualLearningPriority, autoResolvedPriority]);

  // Dostępne opcje priorytetów wyłącznie na bazie realnego modelu aplikacji (cele użytkownika, popularne cele, bieżące cele w GoalService)
  const availablePriorityOptions = useMemo(() => {
    const serviceGoals = goalService
      .getGoals()
      .filter((g) => !g.completed && g.title)
      .map((g) => g.title);
    const customCurrent = manualLearningPriority.trim() ? [manualLearningPriority.trim()] : [];
    return dedupeNormalizedList([...serviceGoals, ...goals, ...popularGoals, ...customCurrent]);
  }, [goals, manualLearningPriority]);

  // Wyliczenie obecnego stanu formularza jako obiekt UserProfile
  const currentFormData: Partial<UserProfile> = useMemo(() => {
    const parsedAge = age.trim() !== '' ? Number(age.trim()) : undefined;
    const cleanProgram = dedupeNormalizedList(programSubjects);
    const cleanInterested = dedupeNormalizedList(interestedSubjects);
    const effMain = cleanProgram[0] || cleanInterested[0] || '';
    const leading = cleanInterested.length > 0 ? cleanInterested : cleanProgram.slice(0, 2);
    return {
      preferredName: preferredName.trim(),
      addressForm,
      gender: addressForm,
      age: parsedAge,
      ageGroup,
      educationLevel,
      schoolGrade: schoolGrade.trim(),
      schoolField: schoolField.trim(),
      programSubjects: cleanProgram,
      interestedSubjects: cleanInterested,
      mainSubject: effMain,
      additionalSubjects: cleanInterested,
      customSubjects,
      subjects: dedupeNormalizedList([...cleanProgram, ...cleanInterested]),
      leadingSubjects: leading,
      avatarUrl,
      currentLearningPriority: manualLearningPriority.trim(),
      interests,
      customInterests,
      currentSkills,
      goals,
      customGoals,
      explanationPreference,
      responseLength: responseLengthMode === 'automatic' ? 'auto' : responseLengthValue,
      responseLengthMode,
      responseLengthValue,
      examplesCount: examplesCountMode === 'automatic' ? 'auto' : examplesCountValue,
      examplesCountMode,
      exampleCountMode: examplesCountMode,
      examplesCountValue,
      detailLevel: detailLevelMode === 'automatic' ? 'auto' : detailLevelValue,
      detailLevelMode,
      analysisDepthMode: detailLevelMode,
      detailLevelValue,
      learningPace: learningPaceMode === 'automatic' ? 'auto' : learningPaceValue,
      learningPaceMode,
      learningPaceValue
    };
  }, [
    preferredName,
    addressForm,
    age,
    ageGroup,
    educationLevel,
    schoolGrade,
    schoolField,
    programSubjects,
    interestedSubjects,
    customSubjects,
    avatarUrl,
    manualLearningPriority,
    interests,
    customInterests,
    currentSkills,
    goals,
    customGoals,
    explanationPreference,
    responseLength,
    responseLengthMode,
    responseLengthValue,
    examplesCount,
    examplesCountMode,
    examplesCountValue,
    detailLevel,
    detailLevelMode,
    detailLevelValue,
    learningPace,
    learningPaceMode,
    learningPaceValue
  ]);

  // Weryfikacja niezapisanych zmian — porównanie z zapisanym snapshotem (0 fałszywych alarmów)
  const hasChanges = useMemo(() => {
    const currentSnap = getProfileSnapshot(currentFormData);
    return currentSnap !== savedSnapshot;
  }, [savedSnapshot, currentFormData]);

  // Ostrzeżenie systemowe przed opuszczeniem strony z niezapisanymi zmianami
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasChanges) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasChanges]);

  // Automatyczne zamykanie toastu po 3.5s
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => {
        setToastMessage(null);
      }, 3500);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  // Geometrię podglądu kadrowania współdzielimy z Canvasem 1:1
  const cropGeometry = useMemo(() => {
    return computeAvatarCropGeometry(
      cropNaturalSize?.width || AVATAR_CROP_VIEWPORT_SIZE,
      cropNaturalSize?.height || AVATAR_CROP_VIEWPORT_SIZE,
      AVATAR_CROP_VIEWPORT_SIZE,
      cropZoom,
      cropOffset
    );
  }, [cropNaturalSize, cropZoom, cropOffset]);

  // Otwarcie modalu kadrowania i przybliżania zdjęcia profilowego
  const handleOpenAvatarCrop = () => {
    setCropImageSrc(avatarUrl || '');
    setCropZoom(1);
    setCropOffset({ x: 0, y: 0 });
    setCropNaturalSize(null);
    setIsAvatarCropOpen(true);
  };

  // Aktualizacja zoomu z bezpiecznym przycięciem przesunięcia do krawędzi obrazu
  const updateCropZoom = (nextZoom: number) => {
    const clampedZoom = Math.min(3, Math.max(1, Number(nextZoom.toFixed(2))));
    setCropZoom(clampedZoom);
    const geom = computeAvatarCropGeometry(
      cropNaturalSize?.width || AVATAR_CROP_VIEWPORT_SIZE,
      cropNaturalSize?.height || AVATAR_CROP_VIEWPORT_SIZE,
      AVATAR_CROP_VIEWPORT_SIZE,
      clampedZoom,
      cropOffset
    );
    setCropOffset({ x: geom.clampedOffsetX, y: geom.clampedOffsetY });
  };

  // Wybór nowego zdjęcia z dysku w modalu kadrowania
  const handleCropFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      setToastMessage({
        type: 'error',
        text: 'Plik jest za duży',
        details: 'Maksymalny rozmiar zdjęcia profilowego to 10 MB.'
      });
      return;
    }

    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setToastMessage({
        type: 'error',
        text: 'Nieprawidłowy format',
        details: 'Wybierz plik w formacie JPG, PNG lub WebP.'
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCropImageSrc(reader.result);
        setCropZoom(1);
        setCropOffset({ x: 0, y: 0 });
        setCropNaturalSize(null);
      }
    };
    reader.readAsDataURL(file);
    if (cropFileInputRef.current) cropFileInputRef.current.value = '';
  };

  // Obsługa przesuwania (drag/pan) myszą i dotykiem z pointer capture i zaciskiem do granic obrazu
  const handleCropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropImageSrc) return;
    setIsDraggingCrop(true);
    cropDragStartRef.current = {
      x: e.clientX - cropGeometry.clampedOffsetX,
      y: e.clientY - cropGeometry.clampedOffsetY
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingCrop) return;
    const rawOffset = {
      x: e.clientX - cropDragStartRef.current.x,
      y: e.clientY - cropDragStartRef.current.y
    };
    const geom = computeAvatarCropGeometry(
      cropNaturalSize?.width || AVATAR_CROP_VIEWPORT_SIZE,
      cropNaturalSize?.height || AVATAR_CROP_VIEWPORT_SIZE,
      AVATAR_CROP_VIEWPORT_SIZE,
      cropZoom,
      rawOffset
    );
    setCropOffset({ x: geom.clampedOffsetX, y: geom.clampedOffsetY });
  };

  const handleCropPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsDraggingCrop(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  };

  // Zatwierdzenie i trwały zapis wykadrowanego zdjęcia z geometrią 1:1 względem podglądu
  const handleConfirmCrop = async () => {
    if (!cropImageSrc || isUploadingAvatar) return;
    const img = cropImageRef.current;
    if (!img) return;

    const natW = img.naturalWidth || cropNaturalSize?.width || AVATAR_CROP_VIEWPORT_SIZE;
    const natH = img.naturalHeight || cropNaturalSize?.height || AVATAR_CROP_VIEWPORT_SIZE;

    let croppedDataUrl = '';
    try {
      croppedDataUrl = renderCroppedAvatarDataUrl(
        img,
        natW,
        natH,
        AVATAR_CROP_VIEWPORT_SIZE,
        cropZoom,
        cropOffset,
        AVATAR_EXPORT_SIZE
      );
    } catch (err: any) {
      setToastMessage({
        type: 'error',
        text: 'Nie udało się wykadrować zdjęcia',
        details: err?.message || 'Wybierz plik ponownie z dysku.'
      });
      return;
    }

    try {
      setIsUploadingAvatar(true);
      const res = await profileService.uploadAvatarDataUrl(croppedDataUrl, 'image/png');
      if (res.success && res.avatarUrl) {
        const savedAvatarUrl = res.avatarUrl;
        lastAvatarFromPropsRef.current = savedAvatarUrl;
        setAvatarUrl(savedAvatarUrl);
        setSavedSnapshot((prev) => {
          try {
            const parsed = JSON.parse(prev);
            parsed.avatarUrl = savedAvatarUrl;
            return JSON.stringify(parsed);
          } catch {
            return getProfileSnapshot({ ...profile, avatarUrl: savedAvatarUrl });
          }
        });
        onUpdateProfile({ ...profile, avatarUrl: savedAvatarUrl });
        setIsAvatarCropOpen(false);
        soundEffects.play('goalCreated');
        setToastMessage({
          type: 'success',
          text: 'Zdjęcie profilowe zapisane',
          details: 'Wybrany kadr został zapisany i zsynchronizowany w całej aplikacji.'
        });
      } else {
        setToastMessage({
          type: 'error',
          text: 'Błąd zapisu zdjęcia',
          details: res.error || 'Nie udało się zapisać wykadrowanego zdjęcia.'
        });
      }
    } catch (err: any) {
      setToastMessage({
        type: 'error',
        text: 'Błąd zapisu zdjęcia',
        details: err?.message || 'Wystąpił problem podczas zapisywania zdjęcia profilowego.'
      });
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  // Obsługa wgrywania zdjęcia profilowego
  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setToastMessage({
        type: 'error',
        text: 'Plik jest za duży',
        details: 'Maksymalny rozmiar zdjęcia profilowego to 5 MB.'
      });
      return;
    }

    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setToastMessage({
        type: 'error',
        text: 'Nieprawidłowy format',
        details: 'Wybierz plik w formacie JPG, PNG lub WebP.'
      });
      return;
    }

    try {
      setIsUploadingAvatar(true);
      const res = await profileService.uploadAvatar(file);
      if (res.success && res.avatarUrl) {
        lastAvatarFromPropsRef.current = res.avatarUrl;
        setAvatarUrl(res.avatarUrl);
        setSavedSnapshot((prev) => {
          try {
            const parsed = JSON.parse(prev);
            parsed.avatarUrl = res.avatarUrl;
            return JSON.stringify(parsed);
          } catch {
            return getProfileSnapshot({ ...profile, avatarUrl: res.avatarUrl });
          }
        });
        onUpdateProfile({ ...profile, avatarUrl: res.avatarUrl });
        setToastMessage({
          type: 'success',
          text: 'Awatar zaktualizowany',
          details: 'Twoje nowe zdjęcie profilowe zostało pomyślnie zapisane.'
        });
      } else {
        setToastMessage({
          type: 'error',
          text: 'Błąd wgrywania zdjęcia',
          details: res.error || 'Nie udało się przetworzyć pliku.'
        });
      }
    } catch (err: any) {
      setToastMessage({
        type: 'error',
        text: 'Błąd wgrywania pliku',
        details: err?.message || 'Wystąpił błąd podczas transmisji danych.'
      });
    } finally {
      setIsUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveAvatar = async () => {
    try {
      setIsUploadingAvatar(true);
      const res = await profileService.removeAvatar();
      if (res.success) {
        lastAvatarFromPropsRef.current = '';
        setAvatarUrl('');
        setSavedSnapshot((prev) => {
          try {
            const parsed = JSON.parse(prev);
            parsed.avatarUrl = '';
            return JSON.stringify(parsed);
          } catch {
            return getProfileSnapshot({ ...profile, avatarUrl: undefined });
          }
        });
        onUpdateProfile({ ...profile, avatarUrl: undefined });
        setToastMessage({
          type: 'success',
          text: 'Awatar usunięty',
          details: 'Przywrócono domyślny awatar z pierwszą literą imienia.'
        });
      }
    } catch (err: any) {
      setToastMessage({
        type: 'error',
        text: 'Błąd usuwania zdjęcia',
        details: err?.message || 'Nie udało się usunąć awatara.'
      });
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  // Zmiana imienia z natychmiastową walidacją spójności gramatycznej
  const handlePreferredNameChange = (val: string) => {
    setPreferredName(val);
    const trimmed = val.trim();
    if (trimmed.length >= 2) {
      const detected = detectNameGender(trimmed);
      if (detected !== 'unknown' && detected !== addressForm) {
        const errorText = `Imię „${trimmed}” sugeruje formę ${detected === 'female' ? 'żeńską' : 'męską'}, a obecnie wybrana jest forma ${addressForm === 'female' ? 'żeńska (Kobieta)' : 'męska (Mężczyzna)'}. Dopasuj imię lub zmień płeć.`;
        setGenderMismatchError(errorText);
      } else {
        setGenderMismatchError(null);
      }
    } else {
      setGenderMismatchError(null);
    }
  };

  // Krokowa regulacja wieku w kontrolce Liquid Glass (bez natywnych strzałek)
  const parsedAgeNumeric = useMemo(() => {
    if (!age || !age.trim()) return null;
    const n = parseInt(age, 10);
    return Number.isFinite(n) ? n : null;
  }, [age]);

  const handleStepAge = (delta: number) => {
    soundEffects.play('click');
    const baseline = parsedAgeNumeric ?? (delta > 0 ? 17 : 19);
    const nextAge = Math.min(120, Math.max(4, baseline + delta));
    setAge(String(nextAge));
  };

  const handleAgeInputChange = (raw: string) => {
    if (raw === '') {
      setAge('');
      return;
    }
    const digitsOnly = raw.replace(/\D/g, '').slice(0, 3);
    if (!digitsOnly) {
      setAge('');
      return;
    }
    const num = parseInt(digitsOnly, 10);
    setAge(String(Math.min(120, num)));
  };

  // Wybór płci / formy gramatycznej z rygorystyczną blokadą i komunikatem o niezgodności
  const handleSelectAddressForm = (targetForm: 'male' | 'female') => {
    soundEffects.play('pop');
    const trimmed = preferredName.trim();
    if (trimmed.length >= 2) {
      const detected = detectNameGender(trimmed);
      if (targetForm === 'male' && detected === 'female') {
        const errorText = `Imię „${trimmed}” nie pasuje do płci męskiej. Wpisane imię jest imieniem żeńskim. Zmień imię, aby móc wybrać formę „Mężczyzna”.`;
        setGenderMismatchError(errorText);
        setToastMessage({
          type: 'error',
          text: 'Imię nie pasuje do wybranej płci',
          details: errorText
        });
        soundEffects.play('nav');
        return;
      }
      if (targetForm === 'female' && detected === 'male') {
        const errorText = `Imię „${trimmed}” nie pasuje do płci żeńskiej. Wpisane imię jest imieniem męskim. Zmień imię, aby móc wybrać formę „Kobieta”.`;
        setGenderMismatchError(errorText);
        setToastMessage({
          type: 'error',
          text: 'Imię nie pasuje do wybranej płci',
          details: errorText
        });
        soundEffects.play('nav');
        return;
      }
    }

    // Płeć jest poprawna - zatwierdź wybór i wyczyść ewentualny błąd
    setAddressForm(targetForm);
    setGenderMismatchError(null);
    setToastMessage({
      type: 'success',
      text: targetForm === 'male' ? 'Wybrano formę męską' : 'Wybrano formę żeńską',
      details: targetForm === 'male'
        ? 'Aplikacja i Tutor Maya będą stosować narrację męską (np. gotowy, zrobiłeś, on).'
        : 'Aplikacja i Tutor Maya będą stosować narrację żeńską (np. gotowa, zrobiłaś, ona).'
    });
  };

  // Obsługa wyboru przedmiotów (Reguła: 1 główny + max 2 dodatkowe = max 3)
  const handleSetMainSubject = (subjName: string) => {
    setMainSubject(subjName);
    setAdditionalSubjects((prev) => prev.filter((s) => s !== subjName));
  };

  const handleToggleAdditionalSubject = (subjName: string) => {
    if (subjName === mainSubject) {
      setToastMessage({
        type: 'error',
        text: 'Przedmiot jest już główny',
        details: `„${subjName}” jest już ustawiony jako Twój główny przedmiot nauki.`
      });
      return;
    }

    if (additionalSubjects.includes(subjName)) {
      setAdditionalSubjects((prev) => prev.filter((s) => s !== subjName));
    } else {
      setAdditionalSubjects((prev) => [...prev, subjName]);
    }
  };

  const handleSubjectCardClick = (subjName: string) => {
    if (subjName === mainSubject) {
      // Kliknięcie w główny - brak akcji lub info
      return;
    }
    if (additionalSubjects.includes(subjName)) {
      setAdditionalSubjects((prev) => prev.filter((s) => s !== subjName));
      return;
    }
    if (!mainSubject) {
      setMainSubject(subjName);
      return;
    }
    setAdditionalSubjects((prev) => [...prev, subjName]);
  };

  // Filtrowana lista przedmiotów w katalogu
  const displayedSubjects = useMemo(() => {
    let list = subjectService.getAllSubjects();
    if (subjectCategoryFilter !== 'all') {
      list = list.filter((s) => s.category === subjectCategoryFilter);
    }
    if (subjectSearchQuery.trim()) {
      const q = subjectSearchQuery.toLowerCase().trim();
      list = list.filter(
        (s) => s.name.toLowerCase().includes(q) || (s.description && s.description.toLowerCase().includes(q))
      );
    }
    return list;
  }, [subjectCategoryFilter, subjectSearchQuery, customSubjects]);

  const handleAddCustomSubject = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = customSubjectInput.trim();
    if (!clean) return;
    if (clean.length < 2 || clean.length > 60) {
      setToastMessage({
        type: 'error',
        text: 'Nieprawidłowa nazwa',
        details: 'Nazwa przedmiotu musi mieć od 2 do 60 znaków.'
      });
      return;
    }

    const added = subjectService.addCustomSubject(clean);
    if (!added) {
      setToastMessage({
        type: 'error',
        text: 'Przedmiot już istnieje',
        details: `Przedmiot „${clean}” znajduje się już w katalogu przedmiotów.`
      });
      return;
    }

    const updatedCatalogCustom = subjectService.getCustomSubjects();
    setCustomSubjects(updatedCatalogCustom);
    setCustomSubjectInput('');

    if (!mainSubject) {
      setMainSubject(clean);
    } else {
      setAdditionalSubjects((prev) => [...prev, clean]);
    }

    setToastMessage({
      type: 'success',
      text: 'Własny przedmiot dodany',
      details: `„${clean}” został dodany do Twojego katalogu i profilu nauki.`
    });
  };

  const handleRemoveCustomSubject = (subjName: string, e: React.MouseEvent) => {
    e.stopPropagation();
    subjectService.removeCustomSubject(subjName);
    setCustomSubjects(subjectService.getCustomSubjects());
    if (mainSubject === subjName) {
      setMainSubject('');
    }
    setAdditionalSubjects((prev) => prev.filter((s) => s !== subjName));
  };

  // Obsługa przedmiotów w programie nauczania
  const toggleProgramSubject = (subj: string) => {
    soundEffects.play('click');
    setProgramSubjects((prev) =>
      prev.includes(subj) ? prev.filter((s) => s !== subj) : [...prev, subj]
    );
  };

  const handleAddCustomProgramSubject = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = customProgramSubjectInput.trim();
    if (!clean) return;
    if (clean.length < 2 || clean.length > 60) {
      setToastMessage({
        type: 'error',
        text: 'Nieprawidłowa nazwa',
        details: 'Nazwa przedmiotu musi mieć od 2 do 60 znaków.'
      });
      return;
    }
    soundEffects.play('pop');
    if (!programSubjects.some((s) => s.trim().toLowerCase() === clean.toLowerCase())) {
      setProgramSubjects((prev) => [...prev, clean]);
    }
    setCustomProgramSubjectInput('');
  };

  // Obsługa przedmiotów, którymi użytkownik się interesuje / lubi
  const toggleInterestedSubject = (subj: string) => {
    soundEffects.play('click');
    setInterestedSubjects((prev) =>
      prev.includes(subj) ? prev.filter((s) => s !== subj) : [...prev, subj]
    );
  };

  const handleAddCustomInterestedSubject = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = customInterestedSubjectInput.trim();
    if (!clean) return;
    if (clean.length < 2 || clean.length > 60) {
      setToastMessage({
        type: 'error',
        text: 'Nieprawidłowa nazwa',
        details: 'Nazwa przedmiotu musi mieć od 2 do 60 znaków.'
      });
      return;
    }
    soundEffects.play('pop');
    if (!interestedSubjects.some((s) => s.trim().toLowerCase() === clean.toLowerCase())) {
      setInterestedSubjects((prev) => [...prev, clean]);
    }
    setCustomInterestedSubjectInput('');
  };

  const handleSetCustomLearningPriority = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = customPriorityInput.trim();
    if (!clean) return;
    if (clean.length < 2 || clean.length > 100) {
      setToastMessage({
        type: 'error',
        text: 'Nieprawidłowy priorytet',
        details: 'Priorytet edukacyjny musi mieć od 2 do 100 znaków.'
      });
      return;
    }
    soundEffects.play('pop');
    setManualLearningPriority(clean);
    setCustomPriorityInput('');
    setIsPriorityEditorOpen(false);
  };

  // Obsługa przełączania i dodawania zainteresowań (wymóg 6 i 20: test 2 i test 3)
  const toggleInterest = (tag: string) => {
    soundEffects.play('click');
    setInterests((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleAddCustomInterest = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = customInterestInput.trim();
    if (!clean) return;

    soundEffects.play('pop');
    if (!interests.includes(clean)) {
      setInterests((prev) => [...prev, clean]);
    }
    if (!customInterests.includes(clean)) {
      setCustomInterests((prev) => [...prev, clean]);
    }
    setCustomInterestInput('');
  };

  const handleRemoveCustomInterest = (tag: string, e: React.MouseEvent) => {
    e.stopPropagation();
    soundEffects.play('click');
    setInterests((prev) => prev.filter((t) => t !== tag));
    setCustomInterests((prev) => prev.filter((t) => t !== tag));
  };

  // Obsługa przełączania i dodawania celów
  const toggleGoal = (goalText: string) => {
    soundEffects.play('click');
    setGoals((prev) =>
      prev.includes(goalText) ? prev.filter((g) => g !== goalText) : [...prev, goalText]
    );
  };

  const handleAddCustomGoal = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = customGoalInput.trim();
    if (!clean) return;
    soundEffects.play('pop');
    if (!goals.includes(clean)) {
      setGoals((prev) => [...prev, clean]);
    }
    if (!customGoals.includes(clean)) {
      setCustomGoals((prev) => [...prev, clean]);
    }
    setCustomGoalInput('');
  };

  const handleRemoveCustomGoal = (goalText: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setGoals((prev) => prev.filter((g) => g !== goalText));
    setCustomGoals((prev) => prev.filter((g) => g !== goalText));
  };

  // Anulowanie niezapisanych zmian i przywrócenie ostatnio zapisanego stanu profilu
  const handleCancelChanges = () => {
    soundEffects.play('click');
    setPreferredName(profile.preferredName || '');
    setAddressForm(profile.addressForm || (profile.gender === 'female' ? 'female' : 'male'));
    setGenderMismatchError(null);
    setAge(profile.age !== undefined && profile.age !== null ? String(profile.age) : '');
    setAgeGroup(profile.ageGroup || 'teen');
    setEducationLevel(profile.educationLevel || 'auto');
    setSchoolGrade(profile.schoolGrade || '');
    setSchoolField(profile.schoolField || '');
    setProgramSubjects(profile.programSubjects || (profile.mainSubject ? [profile.mainSubject] : []));
    setInterestedSubjects(profile.interestedSubjects || profile.additionalSubjects || []);
    const effMain = profile.mainSubject || (profile.subjects && profile.subjects[0]) || '';
    setMainSubject(effMain);
    setAdditionalSubjects(
      profile.additionalSubjects || (profile.subjects ? profile.subjects.filter((s) => s !== effMain) : [])
    );
    setCustomSubjects(profile.customSubjects || subjectService.getCustomSubjects());
    setAvatarUrl(profile.avatarUrl || account?.avatarUrl || '');
    setInterests(profile.interests || []);
    setCustomInterests(profile.customInterests || []);
    setCurrentSkills(profile.currentSkills || 'intermediate');
    setGoals(profile.goals || []);
    setCustomGoals(profile.customGoals || []);
    setManualLearningPriority(profile.currentLearningPriority || '');
    setCustomPriorityInput('');
    setIsPriorityEditorOpen(false);
    setExplanationPreference(profile.explanationPreference || 'auto');

    const rMode: PreferenceMode = profile.responseLengthMode || (profile.responseLength === 'auto' ? 'automatic' : 'manual');
    const rVal: ResponseLengthValue = profile.responseLengthValue || (profile.responseLength && profile.responseLength !== 'auto' ? (profile.responseLength as ResponseLengthValue) : 'balanced');
    setResponseLengthMode(rMode);
    setResponseLengthValue(rVal);
    setResponseLength(rMode === 'automatic' ? 'auto' : rVal);

    const dMode: PreferenceMode = profile.detailLevelMode || profile.analysisDepthMode || (profile.detailLevel === 'auto' ? 'automatic' : 'manual');
    const dVal: DetailLevelValue = profile.detailLevelValue || (profile.detailLevel && profile.detailLevel !== 'auto' ? (profile.detailLevel as DetailLevelValue) : 'detailed');
    setDetailLevelMode(dMode);
    setDetailLevelValue(dVal);
    setDetailLevel(dMode === 'automatic' ? 'auto' : dVal);

    const eMode: PreferenceMode = profile.examplesCountMode || profile.exampleCountMode || (profile.examplesCount === 'auto' ? 'automatic' : 'manual');
    const eVal: ExamplesCountValue = profile.examplesCountValue || (profile.examplesCount && profile.examplesCount !== 'auto' ? (profile.examplesCount as ExamplesCountValue) : 'moderate');
    setExamplesCountMode(eMode);
    setExamplesCountValue(eVal);
    setExamplesCount(eMode === 'automatic' ? 'auto' : eVal);

    const pMode: PreferenceMode = profile.learningPaceMode || (profile.learningPace === 'auto' ? 'automatic' : 'manual');
    const pVal: LearningPaceValue = profile.learningPaceValue || (profile.learningPace && profile.learningPace !== 'auto' ? (profile.learningPace as LearningPaceValue) : 'standard');
    setLearningPaceMode(pMode);
    setLearningPaceValue(pVal);
    setLearningPace(pMode === 'automatic' ? 'auto' : pVal);
  };

  // Zapis profilu do backendu z pełną ochroną przed wielokrotnym kliknięciem
  const handleSaveProfile = async () => {
    if (isSaving || !hasChanges) return;

    // 0. Rygorystyczna walidacja spójności imienia i wybranej formy gramatycznej
    const trimmedName = preferredName.trim();
    if (trimmedName.length >= 2) {
      const detected = detectNameGender(trimmedName);
      if (detected !== 'unknown' && detected !== addressForm) {
        const errorText = `Imię „${trimmedName}” nie pasuje do wybranej płci (${addressForm === 'female' ? 'Kobieta' : 'Mężczyzna'}). Popraw imię lub dopasuj formę przed zapisaniem.`;
        setGenderMismatchError(errorText);
        setToastMessage({
          type: 'error',
          text: 'Niezgodność imienia i płci',
          details: errorText
        });
        soundEffects.play('nav');
        return;
      }
    }

    // 1. Walidacja wieku i imienia na frontendzie
    const parsedAge = age.trim() !== '' ? Number(age.trim()) : undefined;
    if (parsedAge !== undefined) {
      if (isNaN(parsedAge) || parsedAge < 4 || parsedAge > 120) {
        setToastMessage({
          type: 'error',
          text: 'Nieprawidłowy wiek',
          details: 'Wiek musi być liczbą z przedziału od 4 do 120 lat.'
        });
        return;
      }
    }

    if (preferredName.trim().length > 50) {
      setToastMessage({
        type: 'error',
        text: 'Zbyt długie imię',
        details: 'Imię lub pseudonim może mieć maksymalnie 50 znaków.'
      });
      return;
    }

    const cleanProgramSubjects = dedupeNormalizedList(programSubjects);
    const cleanInterestedSubjects = dedupeNormalizedList(interestedSubjects);
    const cleanGoals = dedupeNormalizedList(goals);
    const cleanPriority = manualLearningPriority.trim();

    const updatedProfileToSave: UserProfile = syncProfileTutorSettings(
      {
        ...profile,
        preferredName: preferredName.trim() || 'Uczniu',
        addressForm,
        gender: addressForm,
        age: parsedAge,
        ageGroup,
        educationLevel,
        schoolGrade: schoolGrade.trim(),
        schoolField: schoolField.trim(),
        programSubjects: cleanProgramSubjects,
        interestedSubjects: cleanInterestedSubjects,
        customSubjects,
        avatarUrl,
        currentLearningPriority: cleanPriority,
        interests,
        customInterests,
        currentSkills,
        goals: cleanGoals,
        customGoals,
        explanationPreference,
        responseLength: responseLengthMode === 'automatic' ? 'auto' : responseLengthValue,
        responseLengthMode,
        responseLengthValue,
        examplesCount: examplesCountMode === 'automatic' ? 'auto' : examplesCountValue,
        examplesCountMode,
        exampleCountMode: examplesCountMode,
        examplesCountValue,
        detailLevel: detailLevelMode === 'automatic' ? 'auto' : detailLevelValue,
        detailLevelMode,
        analysisDepthMode: detailLevelMode,
        detailLevelValue,
        learningPace: learningPaceMode === 'automatic' ? 'auto' : learningPaceValue,
        learningPaceMode,
        learningPaceValue,
        onboardingCompleted: true,
        learningPreferences: {
          responseLength: { mode: responseLengthMode, value: responseLengthValue },
          analysisDepth: { mode: detailLevelMode, value: detailLevelValue },
          exampleCount: { mode: examplesCountMode, value: examplesCountValue },
          learningPace: { mode: learningPaceMode, value: learningPaceValue }
        }
      },
      profile.tutorSettings
    );

    try {
      const result = await profileService.saveProfile(updatedProfileToSave);

      if (result.success && result.data) {
        // Natychmiastowe zresetowanie dirty state: stan bieżący == zapisany
        setSavedSnapshot(getProfileSnapshot(result.data));
        onUpdateProfile(result.data);
        await preferencesService.updatePreferences({
          responseLength: responseLengthMode === 'automatic' ? 'auto' : responseLengthValue,
          responseLengthMode,
          responseLengthValue,
          detailLevel: detailLevelMode === 'automatic' ? 'auto' : detailLevelValue,
          detailLevelMode,
          analysisDepthMode: detailLevelMode,
          detailLevelValue,
          examplesCount: examplesCountMode === 'automatic' ? 'auto' : examplesCountValue,
          examplesCountMode,
          exampleCountMode: examplesCountMode,
          examplesCountValue,
          learningPace: learningPaceMode === 'automatic' ? 'auto' : learningPaceValue,
          learningPaceMode,
          learningPaceValue
        });

        // Zaktualizuj pamięć tutora Maya o nowej formie gramatycznej i danych profilu
        try {
          await memoryService.addMemory(
            'basic_info',
            `Użytkownik ma na imię ${result.data.preferredName}. Forma zwracania się: ${addressForm === 'female' ? 'żeńska (ona)' : 'męska (on)'}. Poziom edukacji: ${result.data.educationLevel}, profil: ${result.data.schoolField}.`,
            'user_specified',
            'high'
          );
        } catch (memErr) {
          console.warn('Memory sync warning:', memErr);
        }

        soundEffects.play('goalCreated');
        setToastMessage({
          type: 'success',
          text: 'Profil został zapisany',
          details: `Zapisano ustawienia. Narracja aplikacji i Tutor Maya stosują formę ${addressForm === 'female' ? 'żeńską (gotowa, zrobiłaś, ona)' : 'męską (gotowy, zrobiłeś, on)'}.`
        });
      } else {
        soundEffects.play('pop');
        setToastMessage({
          type: 'error',
          text: 'Nie udało się zapisać profilu',
          details: result.error || 'Wystąpił nieoczekiwany błąd serwera.'
        });
      }
    } catch (err: any) {
      setToastMessage({
        type: 'error',
        text: 'Błąd połączenia z serwerem',
        details: err?.message || 'Sprawdź swoje połączenie internetowe i spróbuj ponownie.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="flex-1 flex flex-col h-full max-h-full min-h-0 relative overflow-hidden bg-transparent">
      {isLockedByMode ? (
        <main ref={mainScrollRef} className="flex-1 w-full h-full min-h-0 overflow-y-auto px-3 sm:px-6 pt-3 sm:pt-4 pb-12 relative z-10 flex flex-col">
          {onOpenSidebar && (
            <div className="sticky top-0 z-30 pb-4 pt-1 flex items-center justify-between gap-2.5 w-full shrink-0 pointer-events-none">
              <div className="pointer-events-auto">
                <SidebarMenuButton onClick={onOpenSidebar} />
              </div>
            </div>
          )}
          <div className="flex-1 flex items-center justify-center py-8 px-2">
            <div className="w-full flex flex-col items-center gap-4">
              <div data-tutorial-target="profile-locked-card" className="w-full flex justify-center">
              <PersonalizationLockCard
                title="Profil i Statystyki wymagają personalizacji"
                description="W trybie bez personalizacji profil ucznia, User ID, konfiguracja edukacji, cele oraz statystyki nauki są zablokowane i nie zapisują Twojej aktywności. Spersonalizuj aplikację, aby utworzyć prywatny profil."
                onOpenPersonalization={onOpenPersonalization}
                onBack={onNavigateToTab ? () => onNavigateToTab('chat') : undefined}
                backLabel="Wróć do Czatu AI"
              />
              </div>
              {onOpenExistingAccount && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenExistingAccount('qr', { autoScanQr: true })}
                    className="px-4 py-2 rounded-full bg-indigo-600/75 hover:bg-indigo-600/95 text-xs font-bold text-white border border-indigo-400/45 flex items-center gap-1.5 cursor-pointer transition-colors shadow-md"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Skanuj kod QR aparatem</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenExistingAccount('qr')}
                    className="px-4 py-2 rounded-full liquid-glass-button text-xs font-semibold text-indigo-200 hover:text-white border border-indigo-400/35 cursor-pointer transition-colors"
                  >
                    Mam już konto — połącz kodem QR lub Kluczem Odzyskiwania
                  </button>
                </div>
              )}
            </div>
          </div>
        </main>
      ) : (
        <>
      {/* PŁYWAJĄCY TOAST ZAPISU (FLOATING VIEWPORT TOAST) - Wysoki kontrast w trybie ciemnym i jasnym */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-6 left-1/2 -translate-x-1/2 z-[70] animate-bounce-short pointer-events-auto max-w-md w-[90%] sm:w-auto"
        >
          {toastMessage.type === 'success' ? (
            <div className="flex items-center space-x-3 px-5 py-3.5 rounded-2xl shadow-2xl border bg-emerald-950/80 backdrop-blur-xl text-white border-emerald-500/40 shadow-emerald-950/50">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
              <div className="text-left">
                <p className="text-xs sm:text-sm font-bold tracking-tight text-white">
                  ✓ {toastMessage.text}
                </p>
                {toastMessage.details && (
                  <p className="text-[11px] text-emerald-200/90 font-medium mt-0.5">
                    {toastMessage.details}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setToastMessage(null)}
                className="ml-2 p-1 rounded-lg text-emerald-300 hover:text-white hover:bg-emerald-500/20 transition-colors"
                title="Zamknij"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center space-x-3 px-5 py-3.5 rounded-2xl shadow-2xl border bg-rose-950/80 backdrop-blur-xl text-white border-rose-500/40 shadow-rose-950/50">
              <AlertCircle className="w-5 h-5 text-rose-400 flex-shrink-0" />
              <div className="text-left">
                <p className="text-xs sm:text-sm font-bold tracking-tight text-white">
                  ✕ {toastMessage.text}
                </p>
                {toastMessage.details && (
                  <p className="text-[11px] text-rose-200/90 font-medium mt-0.5">
                    {toastMessage.details}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setToastMessage(null)}
                className="ml-2 p-1 rounded-lg text-rose-300 hover:text-white hover:bg-rose-500/20 transition-colors"
                title="Zamknij"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* PŁYWAJĄCY WSKAŹNIK NIEZAPISANYCH ZMIAN (WYMÓG 10) */}
      {hasChanges && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[60] px-4 py-1.5 rounded-full bg-amber-500/20 backdrop-blur-xl border border-amber-500/30 text-amber-300 text-xs font-semibold shadow-lg shadow-amber-950/40 flex items-center space-x-2 animate-fadeIn pointer-events-none">
          <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
          <span>Niezapisane zmiany</span>
        </div>
      )}

      {/* Bezpośrednia zawartość Profilu na stronie (układ analogiczny do Ustawień, bez zbędnej zewnętrznej karty) */}
      <main ref={mainScrollRef} className="flex-1 w-full h-full min-h-0 overflow-y-auto px-3 sm:px-6 pt-3 sm:pt-4 pb-12 relative z-10 flex flex-col">
        {/* Pływające menu nawigacji wyśrodkowane nad treścią */}
        <div className="sticky top-0 z-30 pb-5 pt-1 flex items-center justify-between gap-2.5 w-full max-w-5xl mx-auto shrink-0 pointer-events-none">
          {onOpenSidebar && (
            <div className="pointer-events-auto">
              <SidebarMenuButton onClick={onOpenSidebar} />
            </div>
          )}

          <div className="flex-1 flex items-center justify-center">
            <div className="pointer-events-auto">
              <FloatingCapsuleNav<'profile' | 'education' | 'interests_goals' | 'statistics'>
              layoutId="profile-capsule-active-pill"
              items={[
                {
                  id: 'profile',
                  label: 'Profil',
                  color: 'blue',
                  icon: <User className="w-3.5 h-3.5" />,
                  renderIcon: (isActive, isHovered) => (
                    <AnimatedUserIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />
                  )
                },
                {
                  id: 'education',
                  label: 'Edukacja',
                  color: 'emerald',
                  icon: <GraduationCap className="w-3.5 h-3.5" />,
                  renderIcon: (isActive, isHovered) => (
                    <AnimatedEducationIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />
                  )
                },
                {
                  id: 'interests_goals',
                  label: 'Zainteresowania & Cele',
                  color: 'purple',
                  icon: <Target className="w-3.5 h-3.5" />,
                  renderIcon: (isActive, isHovered) => (
                    <AnimatedTargetCheckIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />
                  )
                },
                {
                  id: 'statistics',
                  label: 'Statystyki',
                  color: 'indigo',
                  icon: <BarChart2 className="w-3.5 h-3.5" />,
                  renderIcon: (isActive, isHovered) => (
                    <AnimatedStatsBarsIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5" />
                  )
                }
              ]}
              activeId={activeTab}
              onChange={(tabId) => {
                soundEffects.play('nav');
                setActiveTab(tabId);
              }}
              />
            </div>
          </div>

          {Boolean(onOpenSidebar) && <div className="w-8 shrink-0 md:hidden pointer-events-none" />}
        </div>

        <div className={`${activeTab === 'statistics' ? 'max-w-6xl' : 'max-w-4xl'} mx-auto space-y-6 pb-24 w-full transition-all duration-200`}>
          {/* ZAKŁADKA 1: PROFIL */}
          {activeTab === 'profile' && (
            <div className="space-y-6 animate-fadeIn">
              {/* KARTA IDENTYFIKACYJNA I STATUS KONTA Z INTERAKTYWNYM AWATAREM (overflow-visible i z-20 dla overlay ID) */}
              <section data-tutorial-target="profile-identity-card" className="smoked-liquid-glass liquid-glass-grounded rounded-3xl p-6 sm:p-7 border border-white/15 relative overflow-visible shadow-xl transition-colors duration-300 z-20">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-40">
                  <div className="flex items-center space-x-4">
                    {/* Interaktywny Okrągły Awatar z otwarciem modalu kadrowania */}
                    <div className="relative flex-shrink-0 transition-transform duration-200 hover:scale-105">
                      <UserAvatar
                        src={avatarUrl}
                        name={preferredName}
                        size="xl"
                        showEditBadge
                        editBadgeIcon="camera"
                        isUploading={isUploadingAvatar}
                        onClick={handleOpenAvatarCrop}
                        title="Kliknij, aby wykadrować lub zmienić zdjęcie profilowe"
                      />

                      {/* Ukryty input pliku */}
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={handleAvatarFileChange}
                      />
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                          {preferredName.trim() || 'Użytkownik'}
                        </h2>

                        {/* Unikalne ID użytkownika z ikoną '?' i oknem popover jako pływający overlay z-50 */}
                        <div data-tutorial-target="profile-user-id-badge" className="relative group z-50 inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded border border-purple-400/40 text-purple-200 text-[10px] font-mono font-semibold shadow-md transition-colors duration-200">
                          <span className="text-purple-300 font-bold">ID:</span>
                          <span>{profile.uniqueStudentId || profile.id || (profile.isPersonalized ? 'KL-UID-ONLINE' : 'Brak (wymagana personalizacja)')}</span>
                          <div
                            className="w-4 h-4 rounded-full bg-purple-500/25 hover:bg-purple-500/45 border border-purple-400/45 flex items-center justify-center text-[9px] font-bold text-purple-200 cursor-help transition-colors select-none"
                            title="Informacje o Twoim unikalnym ID"
                          >
                            ?
                          </div>

                          {/* Rozwijane okienko informacyjne po najechaniu — prawdziwy pływający overlay nad statystykami */}
                          <div className="absolute left-0 top-full mt-2.5 hidden group-hover:block w-72 sm:w-80 p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded bg-slate-950/90 backdrop-blur-2xl border border-purple-400/40 text-slate-100 text-xs shadow-[0_24px_60px_rgba(0,0,0,0.85)] z-[90] pointer-events-none animate-fadeIn select-text">
                            <div className="flex items-center gap-2 mb-1.5 text-purple-300 font-bold text-[11px]">
                              <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                              <span>Unikalny identyfikator ucznia</span>
                            </div>
                            <p className="text-[11px] leading-relaxed text-slate-200 font-normal">
                              Twój niezmienny, unikalny identyfikator w mózgu aplikacji Kerykio Learn. Jest trwale powiązany z Twoim profilem, preferencjami nauki, przedmiotami i celami. Modele AI i Tutor Maya wykorzystują go w tle do personalizacji stylu odpowiedzi, adaptacji trudności zadań i zapamiętywania postępów.
                            </p>
                          </div>
                        </div>
                      </div>
                      <p className="text-xs text-slate-300 mt-1">
                        Konto utworzono: <span className="text-slate-100 font-medium">{accountCreatedLabel}</span>
                      </p>
                      {profileMetaLine && (
                        <p className="text-xs text-slate-300 mt-0.5 font-medium">
                          {profileMetaLine}
                        </p>
                      )}
                      {avatarUrl && (
                        <button
                          type="button"
                          onClick={handleRemoveAvatar}
                          disabled={isUploadingAvatar}
                          className="text-[11px] text-rose-300 hover:text-rose-200 flex items-center space-x-1 mt-1.5 transition-colors duration-200 cursor-pointer"
                          title="Usuń wgrane zdjęcie profilowe"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Usuń zdjęcie</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Równej wielkości kompaktowe kapsułki Liquid Glass wyrównane w równych odstach (statyczne metryki — uziemione) */}
                <div data-tutorial-target="profile-overview-metrics" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 mt-5 relative z-10 items-stretch">
                  <div className="h-full min-w-0 px-2.5 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 flex flex-col items-center justify-center text-center transition-colors duration-200 hover:border-purple-400/35">
                    <span className="text-slate-300 text-[9px] uppercase font-semibold tracking-wide block leading-tight">
                      Łączny czas nauki
                    </span>
                    <span className="text-[11.5px] font-bold text-purple-300 block leading-tight mt-0.5">
                      {overviewMetrics.totalStudyLabel}
                    </span>
                  </div>
                  <div className="h-full min-w-0 px-2.5 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 flex flex-col items-center justify-center text-center transition-colors duration-200 hover:border-indigo-400/35">
                    <span className="text-slate-300 text-[9px] uppercase font-semibold tracking-wide block leading-tight">
                      W tym tygodniu
                    </span>
                    <span className="text-[11.5px] font-bold text-indigo-300 block leading-tight mt-0.5">
                      {overviewMetrics.weekStudyLabel}
                    </span>
                  </div>
                  <div className="h-full min-w-0 px-2.5 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 flex flex-col items-center justify-center text-center transition-colors duration-200 hover:border-emerald-400/35">
                    <span className="text-slate-300 text-[9px] uppercase font-semibold tracking-wide block leading-tight">
                      Sesje z Tutorem (tydz.)
                    </span>
                    <span className="text-[11.5px] font-bold text-emerald-300 block leading-tight mt-0.5">
                      {overviewMetrics.tutorSessionsThisWeek}
                    </span>
                  </div>
                  <div className="h-full min-w-0 px-2.5 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 flex flex-col items-center justify-center text-center transition-colors duration-200 hover:border-cyan-400/35">
                    <span className="text-slate-300 text-[9px] uppercase font-semibold tracking-wide block leading-tight">
                      Quizy i fiszki łącznie
                    </span>
                    <span className="text-[11.5px] font-bold text-cyan-300 block leading-tight mt-0.5">
                      {overviewMetrics.quizzesAndFlashcardsLabel}
                    </span>
                  </div>
                  <div className="col-span-2 sm:col-span-1 h-full min-w-0 px-2.5 py-2 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/12 flex flex-col items-center justify-center text-center transition-colors duration-200 hover:border-red-400/35">
                    <span className="text-slate-300 text-[9px] uppercase font-semibold tracking-wide block leading-tight">
                      Błędy (ten tydzień)
                    </span>
                    <span className="text-[11.5px] font-bold block leading-tight mt-0.5">
                      <span className="text-red-400">{overviewMetrics.newMistakesThisWeek} nowych</span>
                      <span className="text-slate-400 mx-1">•</span>
                      <span className="text-emerald-300">{overviewMetrics.resolvedMistakesThisWeek} poprawione</span>
                    </span>
                  </div>
                </div>
              </section>

              {/* KARTA 1: PODSTAWOWE DANE OSOBOWE */}
              <section className="smoked-liquid-glass liquid-glass-grounded rounded-3xl p-6 sm:p-7 border border-white/15 space-y-5 shadow-xl transition-colors duration-300">
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-2xl smoked-liquid-glass bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center text-indigo-300 shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white">Podstawowe dane osobowe</h3>
                    <p className="text-[11px] text-slate-300">
                      AI używa Twojego imienia i wieku, aby dobrać odpowiedni ton, dojrzałość słownictwa i poziom abstrakcji.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-200 block">
                      Jak asystent ma się do Ciebie zwracać:
                    </label>
                    <input
                      type="text"
                      value={preferredName}
                      onChange={(e) => handlePreferredNameChange(e.target.value)}
                      placeholder="np. Piotr, Kasia, Alek..."
                      maxLength={50}
                      className="w-full smoked-liquid-glass border border-white/15 rounded-full px-4 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400/60 transition-all"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="profile-age-input" className="text-xs font-semibold text-slate-200 block">
                      Twój dokładny wiek (w latach):
                    </label>
                    <div className="smoked-liquid-glass liquid-glass-grounded border border-white/15 focus-within:border-indigo-400/60 rounded-full p-1 flex items-center gap-1.5 transition-colors">
                      <button
                        type="button"
                        onClick={() => handleStepAge(-1)}
                        disabled={parsedAgeNumeric !== null && parsedAgeNumeric <= 4}
                        aria-label="Zmniejsz wiek"
                        title="Zmniejsz wiek (-1)"
                        className="w-8 h-8 rounded-full smoked-liquid-glass border border-white/12 hover:border-indigo-400/50 hover:bg-indigo-500/20 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center text-slate-200 hover:text-white transition-all cursor-pointer shrink-0"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        id="profile-age-input"
                        type="number"
                        inputMode="numeric"
                        min={4}
                        max={120}
                        value={age}
                        onChange={(e) => handleAgeInputChange(e.target.value)}
                        placeholder="np. 16, 21, 35..."
                        className="liquid-number-input flex-1 min-w-0 bg-transparent text-center text-xs font-semibold text-white placeholder-slate-400 focus:outline-none py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() => handleStepAge(1)}
                        disabled={parsedAgeNumeric !== null && parsedAgeNumeric >= 120}
                        aria-label="Zwiększ wiek"
                        title="Zwiększ wiek (+1)"
                        className="w-8 h-8 rounded-full smoked-liquid-glass border border-white/12 hover:border-indigo-400/50 hover:bg-indigo-500/20 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center text-slate-200 hover:text-white transition-all cursor-pointer shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <label className="text-xs font-semibold text-slate-200 block">
                    Forma gramatyczna zwracania się do Ciebie:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="group" aria-label="Forma gramatyczna zwracania się do Ciebie">
                    <button
                      type="button"
                      aria-pressed={addressForm === 'male'}
                      onClick={() => handleSelectAddressForm('male')}
                      className={`py-2.5 px-5 rounded-full border text-xs text-center transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 ${
                        addressForm === 'male'
                          ? 'option-selected-saturated font-bold shadow-md ring-1 ring-indigo-400/60'
                          : 'smoked-liquid-glass border-white/12 text-slate-200 hover:text-white hover:border-white/25'
                      }`}
                    >
                      <div className="font-bold flex items-center justify-center gap-1.5">
                        <span>Mężczyzna</span>
                        {addressForm === 'male' && <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 text-white font-bold">✓ Wybrano</span>}
                      </div>
                      <div className="text-[10px] text-slate-300 mt-0.5">np. „chciałbyś”, „zrobiłeś”, „gotowy”</div>
                    </button>
                    <button
                      type="button"
                      aria-pressed={addressForm === 'female'}
                      onClick={() => handleSelectAddressForm('female')}
                      className={`py-2.5 px-5 rounded-full border text-xs text-center transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 ${
                        addressForm === 'female'
                          ? 'option-selected-saturated font-bold shadow-md ring-1 ring-indigo-400/60'
                          : 'smoked-liquid-glass border-white/12 text-slate-200 hover:text-white hover:border-white/25'
                      }`}
                    >
                      <div className="font-bold flex items-center justify-center gap-1.5">
                        <span>Kobieta</span>
                        {addressForm === 'female' && <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 text-white font-bold">✓ Wybrano</span>}
                      </div>
                      <div className="text-[10px] text-slate-300 mt-0.5">np. „chciałabyś”, „zrobiłaś”, „gotowa”</div>
                    </button>
                  </div>

                  {/* Komunikat błędu niezgodności imienia z wybraną płcią */}
                  {genderMismatchError && (
                    <div className="p-3.5 mt-2 rounded-2xl smoked-liquid-glass bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs flex items-start gap-2.5 animate-fadeIn">
                      <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
                      <div className="flex-1 space-y-0.5">
                        <p className="font-semibold text-rose-200">Niezgodność imienia z formą gramatyczną</p>
                        <p className="text-[11px] text-rose-200/90 leading-relaxed">{genderMismatchError}</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2 pt-1">
                  <label className="text-xs font-semibold text-slate-200 block">
                    Grupa wiekowa (kategoria dojrzałości):
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    {getAgeGroupOptions(addressForm).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          soundEffects.play('pop');
                          setAgeGroup(item.id as any);
                        }}
                        className={`py-2.5 px-3 rounded-full border text-xs text-center transition-colors duration-200 cursor-pointer ${
                          ageGroup === item.id
                            ? 'option-selected-saturated font-bold shadow-sm ring-1 ring-indigo-400/60'
                            : 'smoked-liquid-glass border-white/12 text-slate-200 hover:text-white hover:border-white/25'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <QrPairingPanel
                isPersonalized={!isLockedByMode}
                onOpenPersonalization={onOpenPersonalization}
                onOpenExistingAccount={onOpenExistingAccount}
              />

              <ConnectedDevicesPanel
                isPersonalized={!isLockedByMode}
                variant="profile"
                showRecoveryKeySection
                onOpenExistingAccount={onOpenExistingAccount}
              />
            </div>
          )}

          {/* ZAKŁADKA 2: EDUKACJA */}
          {activeTab === 'education' && (
            <div data-tutorial-target="profile-education-section" className="space-y-6 animate-fadeIn">
              {/* BIEŻĄCY PRIORYTET DYDAKTYCZNY (KOMPAKTOWA KARTA + KAPSUŁKI LIQUID GLASS + ROZWIJANY EDYTOR) */}
              <section className="smoked-liquid-glass liquid-glass-grounded rounded-3xl p-4 sm:p-5 border border-indigo-400/30 relative overflow-visible shadow-xl space-y-3 transition-colors duration-300">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center space-x-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full smoked-liquid-glass bg-indigo-500/25 border border-indigo-400/40 flex items-center justify-center text-indigo-300 flex-shrink-0">
                      <Compass className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-white tracking-tight">
                        Bieżący priorytet edukacyjny
                      </h3>
                      <p className="text-[11px] text-slate-300">
                        Tutor Maya i asystent AI profilują lekcje, podpowiedzi i testy pod aktywny priorytet.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 self-start sm:self-center max-w-full">
                    <div
                      className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full option-selected-saturated border border-indigo-400/50 shadow-md max-w-full min-w-0"
                      title={effectiveLearningPriority}
                    >
                      <span className="w-2 h-2 rounded-full bg-emerald-400 flex-shrink-0 shadow-sm shadow-emerald-400/50" />
                      <span className="text-xs font-bold text-white truncate max-w-[220px] sm:max-w-[290px]">
                        {effectiveLearningPriority}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/15 text-indigo-100 font-semibold shrink-0">
                        {manualLearningPriority.trim() ? 'Wybrany' : 'Auto AI'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        setIsPriorityEditorOpen((prev) => !prev);
                      }}
                      aria-expanded={isPriorityEditorOpen}
                      aria-label="Zmień bieżący priorytet edukacyjny"
                      title={isPriorityEditorOpen ? 'Zwiń edycję priorytetu' : 'Zmień bieżący priorytet edukacyjny'}
                      className={`w-8 h-8 rounded-full border flex items-center justify-center flex-shrink-0 transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 ${
                        isPriorityEditorOpen
                          ? 'option-selected-saturated border-indigo-400/60 text-white shadow-sm'
                          : 'smoked-liquid-glass border-white/15 text-slate-300 hover:text-white hover:border-white/30'
                      }`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {isPriorityEditorOpen && (
                  <div className="space-y-3 pt-2 border-t border-white/10">
                    {/* Wybór priorytetu w formie kompaktowych kapsułek Liquid Glass */}
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Wybór bieżącego priorytetu edukacyjnego">
                      <button
                        type="button"
                        aria-pressed={!manualLearningPriority.trim()}
                        onClick={() => {
                          soundEffects.play('pop');
                          setManualLearningPriority('');
                          setIsPriorityEditorOpen(false);
                        }}
                        className={`px-3 py-1 rounded-full border text-[11px] font-medium transition-colors duration-200 cursor-pointer flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 ${
                          !manualLearningPriority.trim()
                            ? 'option-selected-saturated font-semibold shadow-sm ring-1 ring-indigo-400/60'
                            : 'smoked-liquid-glass border-white/12 text-slate-200 hover:text-white hover:border-white/25'
                        }`}
                      >
                        {!manualLearningPriority.trim() && <span className="text-[10px]">✓</span>}
                        <span>Automatycznie (Silnik AI)</span>
                      </button>
                      {availablePriorityOptions.map((opt) => {
                        const isActive = manualLearningPriority.trim().toLowerCase() === opt.toLowerCase();
                        return (
                          <button
                            key={`priority-opt-${opt}`}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => {
                              soundEffects.play('pop');
                              setManualLearningPriority(opt);
                              setIsPriorityEditorOpen(false);
                            }}
                            className={`px-3 py-1 rounded-full border text-[11px] font-medium transition-colors duration-200 cursor-pointer flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 ${
                              isActive
                                ? 'option-selected-saturated font-semibold shadow-sm ring-1 ring-indigo-400/60'
                                : 'smoked-liquid-glass border-white/12 text-slate-200 hover:text-white hover:border-white/25'
                            }`}
                          >
                            {isActive && <span className="text-[10px]">✓</span>}
                            <span>{opt}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Kompaktowe pole ustawienia własnego priorytetu */}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={customPriorityInput}
                        onChange={(e) => setCustomPriorityInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleSetCustomLearningPriority())}
                        placeholder="Ustaw własny priorytet (np. Matura rozszerzona z matematyki)..."
                        maxLength={100}
                        className="flex-1 smoked-liquid-glass border border-white/15 rounded-full px-3.5 py-1.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400/60 transition-all"
                      />
                      <button
                        type="button"
                        onClick={handleSetCustomLearningPriority}
                        disabled={!customPriorityInput.trim()}
                        className="px-3.5 py-1.5 rounded-full smoked-liquid-glass bg-indigo-500/35 hover:bg-indigo-500/50 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1 transition-colors duration-200 border border-indigo-400/45 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Ustaw</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* KARTA 1: POZIOM SZKOŁY, EDUKACJI, KLASA I KIERUNEK (kapsułki Liquid Glass) */}
              <section className="smoked-liquid-glass liquid-glass-grounded rounded-3xl p-6 sm:p-7 border border-white/15 space-y-5 shadow-xl transition-colors duration-300">
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-2xl smoked-liquid-glass bg-indigo-500/25 border border-indigo-400/40 flex items-center justify-center text-indigo-300 flex-shrink-0 shadow-sm">
                    <GraduationCap className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">Poziom szkoły, edukacji, klasa i kierunek</h3>
                    <p className="text-[11px] text-slate-300">
                      Precyzyjne dopasowanie poziomu trudności, aparatu pojęciowego i materiałów dydaktycznych.
                    </p>
                  </div>
                </div>

                {/* Poziom szkoły / etap edukacji — kapsułki Liquid Glass */}
                <div className="space-y-2.5">
                  <label className="text-xs font-semibold text-slate-200 block">
                    Poziom szkoły / etap edukacji:
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" role="group" aria-label="Poziom szkoły i etap edukacji">
                    {EDUCATION_LEVELS.map((lvl) => {
                      const isSelected = educationLevel === lvl.id;
                      return (
                        <button
                          key={lvl.id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            soundEffects.play('click');
                            setEducationLevel(lvl.id);
                          }}
                          className={`px-5 py-2.5 rounded-full border text-xs text-left transition-colors duration-200 cursor-pointer flex items-center justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 ${
                            isSelected
                              ? 'option-selected-saturated font-semibold shadow-md ring-1 ring-indigo-400/60'
                              : 'smoked-liquid-glass border-white/12 text-slate-200 hover:text-white hover:border-white/25'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-white text-xs leading-snug break-words">
                              {lvl.label}
                            </div>
                            <div className="text-[10px] text-slate-300 mt-0.5 leading-snug break-words">
                              {lvl.desc}
                            </div>
                          </div>
                          {isSelected && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 text-white font-bold shrink-0">
                              ✓ Wybrano
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Dynamiczne pytanie uzupełniające */}
                {(() => {
                  const selectedOpt = getEducationLevelOption(educationLevel);
                  const dynamicLabel = selectedOpt?.dynamicLabel || 'Kierunek / profil / specjalizacja: *';
                  const dynamicPlaceholder = selectedOpt?.dynamicPlaceholder || 'np. Profil mat-fiz, Technik programista, Zarządzanie...';

                  return (
                    <div className="space-y-4 pt-1">
                      <div className="space-y-2">
                        <label className="text-xs font-semibold text-slate-200 block">
                          {dynamicLabel}
                        </label>
                        <input
                          type="text"
                          value={schoolField}
                          onChange={(e) => setSchoolField(e.target.value)}
                          placeholder={dynamicPlaceholder}
                          maxLength={100}
                          className={`w-full smoked-liquid-glass border rounded-full px-4 py-2.5 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400/60 transition-all ${
                            schoolField.trim()
                              ? 'border-indigo-400/50 bg-indigo-500/10 ring-1 ring-indigo-400/25'
                              : 'border-white/15'
                          }`}
                        />
                        {selectedOpt?.hints && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <span className="text-[10px] text-slate-300 font-medium">Podpowiedzi:</span>
                            {selectedOpt.hints.map((hint) => {
                              const isHintSelected = schoolField.trim().toLowerCase() === hint.toLowerCase();
                              return (
                                <button
                                  key={hint}
                                  type="button"
                                  aria-pressed={isHintSelected}
                                  onClick={() => {
                                    soundEffects.play('click');
                                    setSchoolField(hint);
                                  }}
                                  className={`px-3 py-1 rounded-full border text-[11px] transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 ${
                                    isHintSelected
                                      ? 'option-selected-saturated font-semibold shadow-sm ring-1 ring-indigo-400/60'
                                      : 'smoked-liquid-glass bg-indigo-500/15 hover:bg-indigo-500/30 border-indigo-400/30 text-indigo-200 hover:text-white'
                                  }`}
                                >
                                  {isHintSelected ? `✓ ${hint}` : hint}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <label className="text-xs font-semibold text-slate-200 block">
                          Klasa / Rok nauki (opcjonalnie):
                        </label>
                        <input
                          type="text"
                          value={schoolGrade}
                          onChange={(e) => setSchoolGrade(e.target.value)}
                          placeholder="np. Klasa 3 liceum, 2. rok informatyki, Klasa 8..."
                          maxLength={50}
                          className={`w-full smoked-liquid-glass border rounded-full px-4 py-2.5 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400/60 transition-all ${
                            schoolGrade.trim()
                              ? 'border-indigo-400/50 bg-indigo-500/10 ring-1 ring-indigo-400/25'
                              : 'border-white/15'
                          }`}
                        />
                      </div>
                    </div>
                  );
                })()}
              </section>

              {/* KARTA 2: PRZEDMIOTY W TWOIM PROGRAMIE NAUCZANIA */}
              <section className="smoked-liquid-glass liquid-glass-grounded rounded-3xl p-6 sm:p-7 border border-white/15 space-y-4 shadow-xl transition-colors duration-300">
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-2xl smoked-liquid-glass bg-indigo-500/25 border border-indigo-400/40 flex items-center justify-center text-indigo-300 flex-shrink-0 shadow-sm">
                    <BookMarked className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">Przedmioty w Twoim programie nauczania</h3>
                    <p className="text-[11px] text-slate-300">
                      Wybierz przedmioty, które realizujesz w ramach swojej szkoły lub kierunku studiów.
                    </p>
                  </div>
                </div>

                {/* Szybkie pigułki z popularnych przedmiotów */}
                <div className="flex flex-wrap gap-2">
                  {POPULAR_SCHOOL_SUBJECTS.map((subj) => {
                    const isSelected = programSubjects.includes(subj);
                    return (
                      <button
                        key={`profile-prog-${subj}`}
                        type="button"
                        onClick={() => toggleProgramSubject(subj)}
                        className={`px-3.5 py-2 rounded-full text-xs font-medium border transition-colors duration-200 cursor-pointer flex items-center gap-1.5 ${
                          isSelected
                            ? 'option-selected-saturated shadow-md font-semibold ring-1 ring-indigo-400/60'
                            : 'smoked-liquid-glass text-slate-200 border-white/12 hover:border-white/30 hover:text-white'
                        }`}
                      >
                        {isSelected && <span className="text-[10px] text-indigo-200">✓</span>}
                        <span>{subj}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Dodawanie własnego przedmiotu do programu */}
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={customProgramSubjectInput}
                    onChange={(e) => setCustomProgramSubjectInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddCustomProgramSubject())}
                    placeholder="Inny przedmiot z programu (np. Mechatronika, Statystyka, Bazy danych)..."
                    className="flex-1 smoked-liquid-glass border border-white/15 rounded-full px-4 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400/60 transition-all"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomProgramSubject}
                    disabled={!customProgramSubjectInput.trim()}
                    className="px-4 py-2.5 rounded-full smoked-liquid-glass bg-indigo-500/35 hover:bg-indigo-500/50 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors duration-200 border border-indigo-400/45 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Dodaj</span>
                  </button>
                </div>

                {/* Lista wybranych przedmiotów w programie */}
                {programSubjects.length > 0 && (
                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    <span className="text-[10px] text-slate-300 font-medium mr-1">Wybrane ({programSubjects.length}):</span>
                    {programSubjects.map((subj) => (
                      <span
                        key={subj}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded bg-indigo-500/20 border border-indigo-400/35 text-indigo-100 text-xs font-medium"
                      >
                        <span>{subj}</span>
                        <button
                          type="button"
                          onClick={() => toggleProgramSubject(subj)}
                          className="hover:text-rose-300 text-indigo-300 transition-colors p-0.5 ml-0.5 cursor-pointer"
                          title={`Usuń ${subj}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </section>

              {/* KARTA 3: PRZEDMIOTY, KTÓRYMI SIĘ INTERESUJESZ LUB KTÓRE LUBISZ */}
              <section className="smoked-liquid-glass liquid-glass-grounded rounded-3xl p-6 sm:p-7 border border-white/15 space-y-4 shadow-xl transition-colors duration-300">
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-2xl smoked-liquid-glass bg-pink-500/20 border border-pink-400/40 flex items-center justify-center text-pink-300 flex-shrink-0 shadow-sm">
                    <Heart className="w-4 h-4 fill-pink-400/30 text-pink-300" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">Przedmioty, którymi się interesujesz lub które lubisz</h3>
                    <p className="text-[11px] text-slate-300">
                      Wskaż przedmioty i dziedziny wiedzy, które sprawiają Ci przyjemność lub chcesz je rozwijać z Tutorem.
                    </p>
                  </div>
                </div>

                {/* Szybkie pigułki z popularnych przedmiotów */}
                <div className="flex flex-wrap gap-2">
                  {POPULAR_SCHOOL_SUBJECTS.map((subj) => {
                    const isSelected = interestedSubjects.includes(subj);
                    return (
                      <button
                        key={`profile-fav-${subj}`}
                        type="button"
                        onClick={() => toggleInterestedSubject(subj)}
                        className={`px-3.5 py-2 rounded-full text-xs font-medium border transition-colors duration-200 cursor-pointer flex items-center gap-1.5 ${
                          isSelected
                            ? 'option-selected-saturated-pink shadow-md font-semibold ring-1 ring-pink-400/60'
                            : 'smoked-liquid-glass text-slate-200 border-white/12 hover:border-white/30 hover:text-white'
                        }`}
                      >
                        {isSelected && <span className="text-[10px] text-pink-200">✓</span>}
                        <span>{subj}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Dodawanie własnego lubianego przedmiotu */}
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={customInterestedSubjectInput}
                    onChange={(e) => setCustomInterestedSubjectInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddCustomInterestedSubject())}
                    placeholder="Inny ulubiony przedmiot lub obszar (np. Astronomia, Psychologia, Lingwistyka)..."
                    className="flex-1 smoked-liquid-glass border border-white/15 rounded-full px-4 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-pink-400/60 transition-all"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomInterestedSubject}
                    disabled={!customInterestedSubjectInput.trim()}
                    className="px-4 py-2.5 rounded-full smoked-liquid-glass bg-pink-500/35 hover:bg-pink-500/50 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors duration-200 border border-pink-400/45 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Dodaj</span>
                  </button>
                </div>

                {/* Lista wybranych przedmiotów lubianych */}
                {interestedSubjects.length > 0 && (
                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    <span className="text-[10px] text-slate-300 font-medium mr-1">Wybrane ({interestedSubjects.length}):</span>
                    {interestedSubjects.map((subj) => (
                      <span
                        key={subj}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded bg-pink-500/20 border border-pink-400/35 text-pink-100 text-xs font-medium"
                      >
                        <span>{subj}</span>
                        <button
                          type="button"
                          onClick={() => toggleInterestedSubject(subj)}
                          className="hover:text-rose-300 text-pink-300 transition-colors p-0.5 ml-0.5 cursor-pointer"
                          title={`Usuń ${subj}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ZAKŁADKA 3: ZAINTERESOWANIA & CELE (ZSYNCHRONIZOWANE Z KROKIEM 5 PERSONALIZACJI) */}
          {activeTab === 'interests_goals' && (
            <div data-tutorial-target="profile-preferences-section" className="space-y-6 animate-fadeIn">
              {/* KARTA 1: CELE EDUKACYJNE (KROK 5) — Liquid Glass & Kapsułki */}
              <section className="smoked-liquid-glass liquid-glass-grounded rounded-3xl p-6 sm:p-7 border border-white/15 space-y-5 shadow-xl transition-colors duration-300">
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-2xl smoked-liquid-glass bg-emerald-500/25 border border-emerald-400/40 flex items-center justify-center text-emerald-300 flex-shrink-0 shadow-sm">
                    <Target className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">Cele edukacyjne</h3>
                    <p className="text-[11px] text-slate-300">
                      Główne priorytety wybrane w kroku 5 personalizacji — AI profiluje pod nie zadania, wyjaśnienia i tempo nauki.
                    </p>
                  </div>
                </div>

                {/* Szybki wybór popularnych celów */}
                <div className="space-y-2.5">
                  <label className="text-xs font-semibold text-slate-200 block">
                    Wybierz swoje cele z listy:
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {popularGoals.map((goal) => {
                      const isSelected = goals.includes(goal);
                      return (
                        <button
                          key={goal}
                          type="button"
                          onClick={() => toggleGoal(goal)}
                          className={`px-4 py-2 rounded-full border text-xs transition-colors duration-200 text-left cursor-pointer ${
                            isSelected
                              ? 'option-selected-saturated-emerald font-semibold shadow-md ring-1 ring-emerald-400/60'
                              : 'smoked-liquid-glass border-white/12 text-slate-200 hover:text-white hover:border-white/25'
                          }`}
                        >
                          {isSelected ? `✓ ${goal}` : goal}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Własne dodane cele */}
                {customGoals.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <label className="text-xs font-semibold text-emerald-300 block">
                      Twoje własne cele:
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {customGoals.map((customGoal) => {
                        const isSelected = goals.includes(customGoal);
                        return (
                          <div
                            key={customGoal}
                            onClick={() => toggleGoal(customGoal)}
                            className={`group cursor-pointer px-4 py-2 rounded-full border text-xs flex items-center space-x-2 transition-colors duration-200 ${
                              isSelected
                                ? 'option-selected-saturated-emerald font-semibold shadow-md ring-1 ring-emerald-400/60'
                                : 'smoked-liquid-glass border-white/12 text-slate-200 hover:text-white'
                            }`}
                          >
                            <span>{isSelected ? `✓ ${customGoal}` : customGoal}</span>
                            <button
                              type="button"
                              onClick={(e) => handleRemoveCustomGoal(customGoal, e)}
                              className="ml-1 p-0.5 rounded-full hover:bg-rose-500/30 text-slate-300 hover:text-rose-200 transition-colors"
                              title={`Usuń cel „${customGoal}”`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Dodawanie własnego celu */}
                <div className="space-y-2 pt-1">
                  <label className="text-xs font-semibold text-slate-200 block">
                    Dodaj inny cel edukacyjny:
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customGoalInput}
                      onChange={(e) => setCustomGoalInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddCustomGoal())}
                      placeholder="np. Przygotowanie do Olimpiady Informatycznej, Certyfikat językowy..."
                      className="flex-1 smoked-liquid-glass border border-white/15 rounded-full px-4 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-emerald-400/60 transition-all"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomGoal}
                      disabled={!customGoalInput.trim()}
                      className="px-5 py-2.5 rounded-full smoked-liquid-glass bg-emerald-500/35 hover:bg-emerald-500/50 border border-emerald-400/45 disabled:opacity-40 text-white text-xs font-semibold flex items-center space-x-1.5 transition-colors duration-200 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Dodaj cel</span>
                    </button>
                  </div>
                </div>

                {/* Podsumowanie wybranych celów */}
                {goals.length > 0 && (
                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    <span className="text-[10px] text-slate-300 font-medium mr-1">Wybrane cele ({goals.length}):</span>
                    {goals.map((g) => (
                      <span
                        key={`badge-goal-${g}`}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded bg-emerald-500/20 border border-emerald-400/35 text-emerald-100 text-xs font-medium"
                      >
                        <span>{g}</span>
                        <button
                          type="button"
                          onClick={() => toggleGoal(g)}
                          className="hover:text-rose-300 text-emerald-300 transition-colors p-0.5 ml-0.5 cursor-pointer"
                          title={`Usuń cel ${g}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </section>

              {/* KARTA 2: PASJE I ZAINTERESOWANIA (KROK 5) — Liquid Glass & Kapsułki */}
              <section className="smoked-liquid-glass liquid-glass-grounded rounded-3xl p-6 sm:p-7 border border-white/15 space-y-5 shadow-xl transition-colors duration-300">
                <div className="flex items-center space-x-3">
                  <div className="w-9 h-9 rounded-2xl smoked-liquid-glass bg-indigo-500/25 border border-indigo-400/40 flex items-center justify-center text-indigo-300 flex-shrink-0 shadow-sm">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">Pasje i zainteresowania</h3>
                    <p className="text-[11px] text-slate-300">
                      Zainteresowania wybrane w kroku 5 personalizacji — Silnik Analogii AI używa ich do obrazowych metafor i życiowych przykładów.
                    </p>
                  </div>
                </div>

                {/* Popularne zainteresowania */}
                <div className="space-y-2.5">
                  <label className="text-xs font-semibold text-slate-200 block">
                    Wybierz swoje pasje z listy:
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {POPULAR_INTERESTS.map((interest) => {
                      const isSelected = interests.includes(interest);
                      return (
                        <button
                          key={`profile-int-${interest}`}
                          type="button"
                          onClick={() => toggleInterest(interest)}
                          className={`px-3.5 py-2 rounded-full border text-xs transition-colors duration-200 cursor-pointer ${
                            isSelected
                              ? 'option-selected-saturated font-semibold shadow-md ring-1 ring-indigo-400/60'
                              : 'smoked-liquid-glass border-white/12 text-slate-200 hover:text-white hover:border-white/25'
                          }`}
                        >
                          {isSelected ? `✓ ${interest}` : interest}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Własne zainteresowania */}
                {customInterests.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <label className="text-xs font-semibold text-indigo-300 block">
                      Twoje własne dodane zainteresowania:
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {customInterests.map((customTag) => {
                        const isSelected = interests.includes(customTag);
                        return (
                          <div
                            key={`profile-cust-int-${customTag}`}
                            onClick={() => toggleInterest(customTag)}
                            className={`group cursor-pointer px-3.5 py-2 rounded-full border text-xs flex items-center space-x-1.5 transition-colors duration-200 ${
                              isSelected
                                ? 'option-selected-saturated font-semibold shadow-md ring-1 ring-indigo-400/60'
                                : 'smoked-liquid-glass border-white/12 text-slate-200 hover:text-white'
                            }`}
                          >
                            <span>{isSelected ? `✓ ${customTag}` : customTag}</span>
                            <button
                              type="button"
                              onClick={(e) => handleRemoveCustomInterest(customTag, e)}
                              className="ml-1 p-0.5 rounded-full hover:bg-rose-500/30 text-slate-300 hover:text-rose-200 transition-colors"
                              title={`Usuń zainteresowanie „${customTag}”`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Dodawanie innego zainteresowania */}
                <div className="space-y-2 pt-1">
                  <label className="text-xs font-semibold text-slate-200 block">
                    Dodaj inną pasję lub dziedzinę:
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customInterestInput}
                      onChange={(e) => setCustomInterestInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddCustomInterest())}
                      placeholder="np. Robotyka, Druk 3D, Szachy, Żeglarstwo..."
                      className="flex-1 smoked-liquid-glass border border-white/15 rounded-full px-4 py-2.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400/60 transition-all"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomInterest}
                      disabled={!customInterestInput.trim()}
                      className="px-5 py-2.5 rounded-full smoked-liquid-glass bg-indigo-500/35 hover:bg-indigo-500/50 border border-indigo-400/45 disabled:opacity-40 text-white text-xs font-semibold flex items-center space-x-1.5 transition-colors duration-200 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Dodaj</span>
                    </button>
                  </div>
                </div>

                {/* Podsumowanie wybranych zainteresowań */}
                {interests.length > 0 && (
                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    <span className="text-[10px] text-slate-300 font-medium mr-1">Wybrane zainteresowania ({interests.length}):</span>
                    {interests.map((it) => (
                      <span
                        key={`badge-int-${it}`}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full smoked-liquid-glass liquid-glass-grounded bg-indigo-500/20 border border-indigo-400/35 text-indigo-100 text-xs font-medium"
                      >
                        <span>{it}</span>
                        <button
                          type="button"
                          onClick={() => toggleInterest(it)}
                          className="hover:text-rose-300 text-indigo-300 transition-colors p-0.5 ml-0.5 cursor-pointer"
                          title={`Usuń ${it}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ZAKŁADKA 4: STATYSTYKI */}
          {activeTab === 'statistics' && (
            <div data-tutorial-target="profile-statistics-section" className="space-y-6 animate-fadeIn">
              <Suspense
                fallback={
                  <div className="flex flex-col items-center justify-center py-16 gap-3 text-slate-300/80 select-none">
                    <div className="w-7 h-7 rounded-full border-2 border-indigo-400/25 border-t-indigo-400 animate-spin" />
                    <span className="text-xs font-medium text-slate-400">Wczytywanie statystyk…</span>
                  </div>
                }
              >
                <StatisticsDashboard
                  stickyHeaderPlacement="inline-profile"
                  onNavigateToTab={onNavigateToTab}
                  onNavigateToSection={(section, options) => {
                    if (onNavigateToLearning) {
                      onNavigateToLearning(section, options?.deckId, options?.planId, {
                        cardId: options?.cardId,
                        deckTitle: options?.deckTitle,
                        quizId: options?.quizId
                      });
                    } else if (onNavigateToTab) {
                      onNavigateToTab('learning');
                    }
                  }}
                />
              </Suspense>
            </div>
          )}
        </div>
      </main>

      {/* PŁYWAJĄCY PASEK PRZYCISKÓW ZAPISU I ANULOWANIA ZMIAN */}
      <div className="fixed bottom-5 right-5 sm:bottom-6 sm:right-8 z-40 flex items-center gap-2.5">
        {hasChanges && !isSaving && (
          <button
            type="button"
            onClick={handleCancelChanges}
            className="flex items-center space-x-1.5 px-4 py-2 sm:px-5 sm:py-2.5 rounded-full text-xs font-bold smoked-liquid-glass border border-white/20 text-slate-200 hover:text-white hover:border-rose-400/45 transition-colors duration-200 shadow-xl cursor-pointer animate-fadeIn"
            title="Odrzuć niezapisane zmiany"
          >
            <X className="w-3.5 h-3.5 text-rose-300" />
            <span>Anuluj</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleSaveProfile}
          disabled={!hasChanges || isSaving}
          className={`flex items-center space-x-2 px-4 py-2 sm:px-5 sm:py-2.5 rounded-full text-xs font-bold transition-colors duration-200 shadow-xl border ${
            !hasChanges || isSaving
              ? 'smoked-liquid-glass text-slate-500 border-white/5 opacity-50 cursor-not-allowed shadow-none'
              : 'liquid-glass-button-primary text-white border-indigo-400/50 hover:border-indigo-400/80 cursor-pointer'
          }`}
          title={!hasChanges ? 'Brak zmian do zapisania' : 'Kliknij, aby zapisać profil'}
        >
          {isSaving ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-300" />
              <span>Zapisywanie…</span>
            </>
          ) : (
            <>
              <Save className="w-3.5 h-3.5 text-indigo-200" />
              <span>Zapisz profil</span>
            </>
          )}
        </button>
      </div>

      {/* MODAL KADROWANIA I ZOOMOWANIA ZDJĘCIA (POPUP - WYMÓG 14) */}
      {isAvatarCropOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fadeIn">
          <div className="relative w-full max-w-sm rounded-3xl smoked-liquid-glass liquid-glass-grounded border border-white/15 p-5 sm:p-6 shadow-2xl text-white space-y-4">
            {/* Nagłówek modalu */}
            <div className="flex items-center justify-between pb-2">
              <div className="flex items-center space-x-2">
                <Camera className="w-4 h-4 text-indigo-400" />
                <h3 className="text-sm font-bold tracking-tight text-white">Kadrowanie zdjęcia</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAvatarCropOpen(false)}
                className="p-1.5 rounded-full smoked-liquid-glass text-slate-300 hover:text-white transition-colors"
                title="Zamknij"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Ukryty input pliku do załadowania nowego zdjęcia z dysku */}
            <input
              ref={cropFileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleCropFileSelected}
            />

            {/* Obszar podglądu z okrągłą maską i obsługą przeciągania myszą / dotykiem */}
            <div className="space-y-2">
              <div
                style={{ width: AVATAR_CROP_VIEWPORT_SIZE, height: AVATAR_CROP_VIEWPORT_SIZE }}
                className="relative mx-auto rounded-full overflow-hidden shadow-2xl select-none cursor-grab active:cursor-grabbing bg-slate-950 flex items-center justify-center"
              >
                {cropImageSrc ? (
                  <div
                    onPointerDown={handleCropPointerDown}
                    onPointerMove={handleCropPointerMove}
                    onPointerUp={handleCropPointerUp}
                    onPointerCancel={handleCropPointerUp}
                    className="w-full h-full flex items-center justify-center pointer-events-auto touch-none"
                  >
                    <img
                      ref={cropImageRef}
                      src={cropImageSrc}
                      alt="Podgląd do wykadrowania"
                      draggable={false}
                      onLoad={(e) => {
                        const target = e.currentTarget;
                        if (target.naturalWidth && target.naturalHeight) {
                          setCropNaturalSize({
                            width: target.naturalWidth,
                            height: target.naturalHeight
                          });
                        }
                      }}
                      style={{
                        width: `${cropGeometry.baseWidth}px`,
                        height: `${cropGeometry.baseHeight}px`,
                        transform: `translate3d(${cropGeometry.clampedOffsetX}px, ${cropGeometry.clampedOffsetY}px, 0) scale(${cropZoom})`,
                        transformOrigin: 'center center',
                        maxWidth: 'none',
                        maxHeight: 'none',
                        imageOrientation: 'from-image',
                        userSelect: 'none'
                      }}
                      className="pointer-events-none select-none shrink-0"
                    />
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center p-4 text-center text-slate-400">
                    <Camera className="w-8 h-8 text-slate-500 mb-2" />
                    <p className="text-xs">Wybierz zdjęcie, aby je wykadrować</p>
                  </div>
                )}
                {/* Dekoracyjny pierścień nakładki (nie zmniejsza wymiaru 224×224 kadru) */}
                <div className="absolute inset-0 rounded-full border-2 border-indigo-400/80 pointer-events-none" />
              </div>
              <p className="text-[11px] text-center text-slate-300">
                Przeciągaj myszą lub palcem, aby wykadrować
              </p>
            </div>

            {/* Kontrola Zoom (- / + oraz suwak) */}
            {cropImageSrc && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span className="font-medium">Przybliżenie</span>
                  <div className="flex items-center space-x-2">
                    <span className="font-mono text-indigo-300 text-[11px]">
                      {Math.round(cropZoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCropOffset({ x: 0, y: 0 });
                        setCropZoom(1);
                      }}
                      className="p-1 rounded-full smoked-liquid-glass text-slate-300 hover:text-white transition-colors"
                      title="Zresetuj pozycję i zoom"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center space-x-3">
                  <button
                    type="button"
                    onClick={() => updateCropZoom(cropZoom - 0.1)}
                    className="p-1.5 rounded-full smoked-liquid-glass text-slate-300 hover:text-white border border-white/10 transition-colors"
                    title="Oddal"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    min="1"
                    max="3"
                    step="0.05"
                    value={cropZoom}
                    onChange={(e) => updateCropZoom(parseFloat(e.target.value))}
                    className="flex-1 accent-indigo-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => updateCropZoom(cropZoom + 0.1)}
                    className="p-1.5 rounded-full smoked-liquid-glass text-slate-300 hover:text-white border border-white/10 transition-colors"
                    title="Przybliż"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Przyciski akcji modalu */}
            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => cropFileInputRef.current?.click()}
                disabled={isUploadingAvatar}
                className="px-4 py-2 rounded-full smoked-liquid-glass border border-white/15 text-xs font-medium text-slate-200 hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
              >
                Dodaj zdjęcie
              </button>

              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => setIsAvatarCropOpen(false)}
                  disabled={isUploadingAvatar}
                  className="px-3.5 py-2 rounded-full text-xs text-slate-300 hover:text-white transition-colors disabled:opacity-40"
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  disabled={!cropImageSrc || isUploadingAvatar}
                  onClick={handleConfirmCrop}
                  className="px-4 py-2 rounded-full liquid-glass-button-primary text-white text-xs font-semibold shadow-md disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {isUploadingAvatar ? 'Zapisywanie...' : 'Zapisz zdjęcie'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
    </MotionConfig>
  );
};
