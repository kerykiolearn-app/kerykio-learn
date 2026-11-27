import React, { useState, useEffect, useRef, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { AnimatedThemeToggle } from '../common/AnimatedNavIcons';
import {
  UserProfile,
  EducationLevel,
  PreferenceMode,
  ResponseLengthValue,
  DetailLevelValue,
  ExamplesCountValue,
  LearningPaceValue
} from '../../types';
import { profileService } from '../../services/profileService';
import { memoryService } from '../../services/memoryService';
import { preferencesService } from '../../services/preferencesService';
import { goalService } from '../../services/goalService';
import { resetNonPersonalizedSessionData, setSessionMode } from '../../services/modeIsolation';
import {
  connectExistingAccountWithRecoveryKey,
  connectExistingAccountWithQrPairing,
  connectJudgeDemoAccount,
  type ExistingAccountConnectStatus,
  type ExistingAccountConnectResult
} from '../../services/existingAccountConnect';
import { authService } from '../../services/authService';
import { soundEffects } from '../../utils/soundEffects';
import { useOverlayHistorySync } from '../../hooks/useOverlayHistorySync';
import {
  EDUCATION_LEVELS,
  POPULAR_INTERESTS,
  POPULAR_SCHOOL_SUBJECTS,
  getEducationLevelOption
} from '../../constants/educationLevels';
import { checkAddressFormConsistency, tGender } from '../../utils/grammarUtils';
import { applyThemeWithTransitionFreeze } from '../../utils/themeUtils';
import {
  Sparkles,
  User,
  GraduationCap,
  BookOpen,
  ArrowRight,
  ArrowLeft,
  Check,
  Zap,
  Target,
  Sun,
  Moon,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Cpu,
  Settings,
  Bell,
  Calendar,
  Lock,
  BookMarked,
  Heart,
  Eye,
  EyeOff,
  KeyRound,
  QrCode,
  Camera,
  Loader2,
  ShieldCheck,
  Clock,
  Award
} from 'lucide-react';

const LazyQrCameraScanner = React.lazy(() => import('../auth/QrCameraScanner'));

interface OnboardingModalProps {
  isOpen: boolean;
  onComplete: (profile: UserProfile) => void;
  onSkip?: () => void;
  onClose?: () => void;
  currentTheme?: 'dark' | 'light';
  onToggleTheme?: (newTheme: 'dark' | 'light') => void;
  initialViewMode?: 'choice' | 'wizard' | 'existing_account';
  initialExistingTab?: 'recovery' | 'qr';
  initialAutoScanQr?: boolean;
  onClearInitialView?: () => void;
  initialQrPairingToken?: string | null;
  onClearInitialQrToken?: () => void;
}

const STEP_TITLES = [
  '1. Twoje imię',
  '2. Poziom edukacji',
  '3. Przedmioty nauczania',
  '4. Cele i pasje',
  '5. Styl uczenia',
  '6. Personalizacja AI'
];

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  onComplete,
  onSkip,
  onClose,
  currentTheme,
  onToggleTheme,
  initialViewMode,
  initialExistingTab,
  initialAutoScanQr,
  onClearInitialView,
  initialQrPairingToken,
  onClearInitialQrToken
}) => {
  // Motyw aplikacji podczas onboardingu
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (currentTheme) return currentTheme;
    if (typeof window !== 'undefined') {
      return document.documentElement.classList.contains('theme-light') ? 'light' : 'dark';
    }
    return 'dark';
  });

  useEffect(() => {
    if (currentTheme) {
      setTheme(currentTheme);
    }
  }, [currentTheme]);

  // Tryb widoku: 'choice' (wstępny popup wyboru), 'wizard' (konfigurator) lub 'existing_account' ("Mam już konto")
  const [viewMode, setViewMode] = useState<'choice' | 'wizard' | 'existing_account'>('choice');

  // Stan połączenia z istniejącym kontem ("Mam już konto")
  const [existingTab, setExistingTab] = useState<'recovery' | 'qr'>('recovery');
  const [existingUserId, setExistingUserId] = useState<string>('');
  const [existingRecoveryKey, setExistingRecoveryKey] = useState<string>('');
  const [showRecoveryKey, setShowRecoveryKey] = useState<boolean>(false);
  const [qrPairingInput, setQrPairingInput] = useState<string>('');
  const [isQrScannerOpen, setIsQrScannerOpen] = useState<boolean>(false);
  useOverlayHistorySync('qr_camera', isOpen && isQrScannerOpen, () => setIsQrScannerOpen(false));
  const [qrAwaitingInfo, setQrAwaitingInfo] = useState<{ initiatorDeviceName: string; expiresAt: number } | null>(null);
  const [qrRemainingSec, setQrRemainingSec] = useState<number>(0);
  const [connectStatus, setConnectStatus] = useState<ExistingAccountConnectStatus>('idle');
  const [connectMessage, setConnectMessage] = useState<string | null>(null);
  const [connectedSummary, setConnectedSummary] = useState<{ userId: string; name: string } | null>(null);
  const connectAbortRef = useRef<AbortController | null>(null);
  const connectSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Jednoklikowe wejście dla sędziego ("Konto dla sędziego")
  const [isJudgeDemoEnabled, setIsJudgeDemoEnabled] = useState<boolean>(true);
  const [isCreatingJudgeAccount, setIsCreatingJudgeAccount] = useState<boolean>(false);
  const [judgeDemoError, setJudgeDemoError] = useState<string | null>(null);
  const judgeRequestIdRef = useRef<string | null>(null);

  // Krok onboardingu: 1..6
  const [step, setStep] = useState<number>(1);

  // Krok 1: Imię / Pseudonim + forma zwracania się (BEZWZGLĘDNIE WYMAGANE)
  const [preferredName, setPreferredName] = useState<string>('');
  const [addressForm, setAddressForm] = useState<'male' | 'female' | null>(null);
  const [warningIgnored, setWarningIgnored] = useState<boolean>(false);

  // Krok 2: Poziom edukacji (Brak domyślnego wyboru — null)
  const [educationLevel, setEducationLevel] = useState<EducationLevel | null>(null);
  const [schoolField, setSchoolField] = useState<string>('');

  // Krok 3: Przedmioty w Twoim programie oraz przedmioty, które lubisz
  const [programSubjects, setProgramSubjects] = useState<string[]>([]);
  const [customProgramSubjectInput, setCustomProgramSubjectInput] = useState<string>('');
  const [interestedSubjects, setInterestedSubjects] = useState<string[]>([]);
  const [customInterestedSubjectInput, setCustomInterestedSubjectInput] = useState<string>('');

  // Krok 4: Cele edukacyjne oraz pasje i zainteresowania
  const [selectedGoals, setSelectedGoals] = useState<string[]>([]);
  const [customGoals, setCustomGoals] = useState<string[]>([]);
  const [customGoalInput, setCustomGoalInput] = useState<string>('');
  const [showCustomGoal, setShowCustomGoal] = useState<boolean>(false);
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [customInterestInput, setCustomInterestInput] = useState<string>('');

  // Krok 5: Jak lubisz, żeby Ci tłumaczono (Automatycznie jako realny tryb)
  const [explanationPreference, setExplanationPreference] = useState<UserProfile['explanationPreference'] | null>(null);

  // Krok 6: Preferencje szczegółowe (wszystkie z trybem 'auto')
  const [responseLength, setResponseLength] = useState<'auto' | 'concise' | 'balanced' | 'comprehensive'>('auto');
  const [detailLevel, setDetailLevel] = useState<'auto' | 'basic' | 'detailed' | 'deep'>('auto');
  const [exampleQuantity, setExampleQuantity] = useState<'auto' | 'minimal' | 'moderate' | 'abundant'>('auto');
  const [learningPace, setLearningPace] = useState<'auto' | 'calm' | 'standard' | 'intensive'>('auto');
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(true);
  const [studyDaysPerWeek, setStudyDaysPerWeek] = useState<number>(5);

  // Modal tworzenia profilu ("Tworzę Twój profil" z prawdziwym postępem backendu)
  const [isCreatingProfile, setIsCreatingProfile] = useState<boolean>(false);
  const [creationProgress, setCreationProgress] = useState<number>(10);
  const [creationStepText, setCreationStepText] = useState<string>('Analizuję Twoje odpowiedzi...');
  const [creationError, setCreationError] = useState<string | null>(null);

  // Przełączanie motywu
  const handleToggleTheme = (newTheme: 'dark' | 'light') => {
    setTheme(newTheme);
    applyThemeWithTransitionFreeze(newTheme);
    if (onToggleTheme) {
      onToggleTheme(newTheme);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setIsCreatingProfile(false);
      setCreationProgress(10);
      setCreationStepText('Analizuję Twoje odpowiedzi...');
      setCreationError(null);
      const prof = profileService.getProfile();
      if (prof && prof.preferredName && prof.preferredName !== 'Uczeń') {
        setPreferredName(prof.preferredName);
        if (prof.addressForm) setAddressForm(prof.addressForm);
        if (prof.educationLevel) setEducationLevel(prof.educationLevel);
        if (prof.schoolField) setSchoolField(prof.schoolField);
        if (prof.interests && prof.interests.length > 0) setSelectedInterests(prof.interests);
        if (prof.programSubjects && prof.programSubjects.length > 0) setProgramSubjects(prof.programSubjects);
        if (prof.interestedSubjects && prof.interestedSubjects.length > 0) setInterestedSubjects(prof.interestedSubjects);
        if (prof.goals && prof.goals.length > 0) setSelectedGoals(prof.goals);
        if (prof.explanationPreference) setExplanationPreference(prof.explanationPreference);
      }
    } else {
      if (connectAbortRef.current) {
        connectAbortRef.current.abort();
        connectAbortRef.current = null;
      }
      if (connectSuccessTimerRef.current) {
        clearTimeout(connectSuccessTimerRef.current);
        connectSuccessTimerRef.current = null;
      }
      setIsCreatingProfile(false);
      setCreationProgress(10);
      setCreationError(null);
      setViewMode('choice');
      setConnectStatus('idle');
      setConnectMessage(null);
      setConnectedSummary(null);
      setQrAwaitingInfo(null);
      setQrRemainingSec(0);
      setIsQrScannerOpen(false);
      openedDirectlyToExistingRef.current = false;
    }
    return () => {
      if (connectAbortRef.current) {
        connectAbortRef.current.abort();
        connectAbortRef.current = null;
      }
      if (connectSuccessTimerRef.current) {
        clearTimeout(connectSuccessTimerRef.current);
        connectSuccessTimerRef.current = null;
      }
    };
  }, [isOpen]);

  // Odliczanie czasu oczekiwania na zatwierdzenie parowania QR
  useEffect(() => {
    if (connectStatus !== 'awaiting_approval' || !qrAwaitingInfo?.expiresAt) {
      setQrRemainingSec(0);
      return;
    }
    const updateRemaining = () => {
      const secs = Math.max(0, Math.ceil((qrAwaitingInfo.expiresAt - Date.now()) / 1000));
      setQrRemainingSec(secs);
    };
    updateRemaining();
    const timer = setInterval(updateRemaining, 1000);
    return () => clearInterval(timer);
  }, [connectStatus, qrAwaitingInfo]);

  const openedDirectlyToExistingRef = useRef<boolean>(false);

  // Automatyczne otwarcie zakładki parowania QR po zeskanowaniu linku /?pair=kqp_...
  const consumedInitialQrTokenRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen || !initialQrPairingToken) return;
    if (consumedInitialQrTokenRef.current === initialQrPairingToken) return;
    consumedInitialQrTokenRef.current = initialQrPairingToken;
    openedDirectlyToExistingRef.current = false;
    setViewMode('existing_account');
    setExistingTab('qr');
    setQrPairingInput(initialQrPairingToken);
    void startQrPairingConnect(initialQrPairingToken);
  }, [isOpen, initialQrPairingToken]);

  // Bezpośrednie otwarcie widoku "Mam już konto" (np. z Profilu lub Ustawień)
  useEffect(() => {
    if (!isOpen || initialQrPairingToken || !initialViewMode) return;
    openedDirectlyToExistingRef.current = initialViewMode === 'existing_account';
    setViewMode(initialViewMode);
    if (initialExistingTab) {
      setExistingTab(initialExistingTab);
    }
    if (initialViewMode === 'existing_account' && initialAutoScanQr) {
      setExistingTab('qr');
      setIsQrScannerOpen(true);
    }
    onClearInitialView?.();
  }, [isOpen, initialViewMode, initialExistingTab, initialAutoScanQr, initialQrPairingToken]);

  // Sprawdź flagę KERYKIO_JUDGE_DEMO_ENABLED z backendu przy otwarciu ekranu wyboru
  useEffect(() => {
    if (!isOpen || viewMode !== 'choice') return;
    let active = true;
    void authService.fetchJudgeDemoAvailability().then((enabled) => {
      if (active) {
        setIsJudgeDemoEnabled(enabled);
      }
    });
    return () => {
      active = false;
    };
  }, [isOpen, viewMode]);

  // Obsługa wejścia na konto sędziego jednym kliknięciem
  const handleEnterAsJudge = async () => {
    if (isCreatingJudgeAccount || !isJudgeDemoEnabled) return;
    soundEffects.play('nav');
    setJudgeDemoError(null);
    setIsCreatingJudgeAccount(true);

    if (!judgeRequestIdRef.current) {
      judgeRequestIdRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `judge_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    }

    try {
      const result = await connectJudgeDemoAccount({
        requestId: judgeRequestIdRef.current
      });
      judgeRequestIdRef.current = null;
      soundEffects.playGenerationComplete();
      onComplete(result.profile);
    } catch (err: any) {
      judgeRequestIdRef.current = null;
      if (err?.code === 'JUDGE_DEMO_DISABLED' || err?.status === 403) {
        setIsJudgeDemoEnabled(false);
      }
      setJudgeDemoError(
        err?.message || 'Nie udało się utworzyć konta dla sędziego. Spróbuj ponownie.'
      );
      setIsCreatingJudgeAccount(false);
    }
  };

  if (!isOpen) return null;

  // Aktywna opcja poziomu edukacji
  const selectedLevelOption = getEducationLevelOption(educationLevel);

  const popularGoals = [
    'Zrozumienie trudnych tematów',
    'Przygotowanie do sprawdzianów i kartkówek',
    'Przygotowanie do egzaminów / matury',
    'Regularna i systematyczna nauka',
    'Rozwijanie pasji i zainteresowań',
    'Nauka nowych umiejętności'
  ];

  const explanationOptions = [
    { id: 'auto', label: 'Automatycznie', desc: 'Inteligentne dopasowanie do nastroju, tematu i stopnia trudności zadania' },
    { id: 'step_by_step', label: 'Krok po kroku', desc: 'Logiczny, uporządkowany podział na mniejsze, proste etapy' },
    { id: 'examples', label: 'Na przykładach', desc: 'Liczne przykłady i odniesienia do realnego świata' },
    { id: 'practical', label: 'Praktycznie', desc: 'Konkretne zadania, działanie, kod i zastosowania' },
    { id: 'theoretical', label: 'Teoretycznie', desc: 'Precyzyjne definicje, wzory, dowody i aparat naukowy' },
    { id: 'analogies', label: 'Przez analogie', desc: 'Życiowe metafory i obrazowe porównania ułatwiające intuicję' },
    { id: 'concise', label: 'Krótko i konkretnie', desc: 'Samo sedno, bez zbędnych wstępów i lania wody' },
    { id: 'detailed', label: 'Szczegółowo', desc: 'Wyczerpujące wyjaśnienie z pełnym tłem i kontekstem' }
  ];

  // Obsługa zainteresowań
  const toggleInterest = (tag: string) => {
    setSelectedInterests((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleAddCustomInterest = () => {
    const val = customInterestInput.trim();
    if (val && !selectedInterests.includes(val)) {
      setSelectedInterests((prev) => [...prev, val]);
      setCustomInterestInput('');
    }
  };

  // Obsługa przedmiotów w programie
  const toggleProgramSubject = (subj: string) => {
    setProgramSubjects((prev) =>
      prev.includes(subj) ? prev.filter((s) => s !== subj) : [...prev, subj]
    );
  };

  const handleAddCustomProgramSubject = () => {
    const val = customProgramSubjectInput.trim();
    if (val && !programSubjects.includes(val)) {
      setProgramSubjects((prev) => [...prev, val]);
      setCustomProgramSubjectInput('');
    }
  };

  // Obsługa przedmiotów, które lubisz / pasjonują Cię
  const toggleInterestedSubject = (subj: string) => {
    setInterestedSubjects((prev) =>
      prev.includes(subj) ? prev.filter((s) => s !== subj) : [...prev, subj]
    );
  };

  const handleAddCustomInterestedSubject = () => {
    const val = customInterestedSubjectInput.trim();
    if (val && !interestedSubjects.includes(val)) {
      setInterestedSubjects((prev) => [...prev, val]);
      setCustomInterestedSubjectInput('');
    }
  };

  // Obsługa celów
  const toggleGoal = (goal: string) => {
    setSelectedGoals((prev) =>
      prev.includes(goal) ? prev.filter((g) => g !== goal) : [...prev, goal]
    );
  };

  const handleAddCustomGoal = () => {
    const val = customGoalInput.trim();
    if (val) {
      if (!customGoals.includes(val)) {
        setCustomGoals((prev) => [...prev, val]);
      }
      if (!selectedGoals.includes(val)) {
        setSelectedGoals((prev) => [...prev, val]);
      }
      setCustomGoalInput('');
      setShowCustomGoal(false);
    }
  };

  const handleDeleteCustomGoal = (goalToDelete: string) => {
    setCustomGoals((prev) => prev.filter((g) => g !== goalToDelete));
    setSelectedGoals((prev) => prev.filter((g) => g !== goalToDelete));
  };

  // Walidacja przejścia do kolejnego kroku
  const canGoNext = () => {
    switch (step) {
      case 1: {
        const nameOk = preferredName.trim().length >= 2;
        const formOk = addressForm !== null;
        const consistency = checkAddressFormConsistency(preferredName, addressForm || undefined);
        return nameOk && formOk && (consistency.isConsistent || warningIgnored);
      }
      case 2:
        return educationLevel !== null && schoolField.trim().length > 0;
      case 3:
        return programSubjects.length >= 1 && interestedSubjects.length >= 1;
      case 4:
        return selectedGoals.length >= 1 && selectedInterests.length >= 1;
      case 5:
        return explanationPreference !== null;
      case 6:
        return true;
      default:
        return false;
    }
  };

  // Opcja kontynuacji bez personalizacji - bezpieczne zachowanie istniejącego profilu
  const handleContinueWithoutPersonalization = () => {
    soundEffects.play('nav');
    setSessionMode('non_personalized');
    resetNonPersonalizedSessionData();

    const guestProfile: UserProfile = {
      preferredName: '',
      addressForm: 'male',
      gender: 'male',
      ageGroup: 'teen',
      educationLevel: 'auto',
      schoolField: '',
      interests: [],
      customInterests: [],
      goals: [],
      currentSkills: 'intermediate',
      explanationPreference: 'auto',
      responseLength: 'auto',
      responseLengthMode: 'automatic',
      responseLengthValue: 'balanced',
      examplesCount: 'auto',
      examplesCountMode: 'automatic',
      examplesCountValue: 'moderate',
      detailLevel: 'auto',
      detailLevelMode: 'automatic',
      detailLevelValue: 'detailed',
      learningPace: 'auto',
      learningPaceMode: 'automatic',
      learningPaceValue: 'standard',
      learningPreferences: {
        responseLength: { mode: 'automatic', value: 'balanced' },
        analysisDepth: { mode: 'automatic', value: 'detailed' },
        exampleCount: { mode: 'automatic', value: 'moderate' },
        learningPace: { mode: 'automatic', value: 'standard' }
      },
      language: 'pl',
      avatarId: 'avatar-default',
      onboardingCompleted: false,
      isPersonalized: false,
      isGuest: true
    };

    try {
      localStorage.setItem('kerykio_learn_skipped_onboarding', 'true');
      profileService.saveProfile(guestProfile);
    } catch {}

    if (onSkip) {
      onSkip();
    } else {
      onComplete(guestProfile);
    }
  };

  const handleOpenExistingAccount = () => {
    soundEffects.play('nav');
    setExistingTab('recovery');
    setExistingUserId('');
    setExistingRecoveryKey('');
    setShowRecoveryKey(false);
    setQrPairingInput('');
    setQrAwaitingInfo(null);
    setQrRemainingSec(0);
    setConnectStatus('idle');
    setConnectMessage(null);
    setConnectedSummary(null);
    setViewMode('existing_account');
  };

  const handleCancelExistingConnect = () => {
    if (connectAbortRef.current) {
      connectAbortRef.current.abort();
      connectAbortRef.current = null;
    }
    setQrAwaitingInfo(null);
    setConnectStatus('cancelled');
    setConnectMessage('Połączenie z kontem zostało anulowane.');
  };

  const handleBackFromExistingAccount = () => {
    soundEffects.play('nav');
    if (connectAbortRef.current) {
      connectAbortRef.current.abort();
      connectAbortRef.current = null;
    }
    if (connectSuccessTimerRef.current) {
      clearTimeout(connectSuccessTimerRef.current);
      connectSuccessTimerRef.current = null;
    }
    setQrAwaitingInfo(null);
    setConnectStatus('idle');
    setConnectMessage(null);
    setConnectedSummary(null);
    if (openedDirectlyToExistingRef.current && onClose) {
      openedDirectlyToExistingRef.current = false;
      onClose();
      return;
    }
    setViewMode('choice');
  };

  const executeAccountConnection = async (
    initialMessage: string,
    runner: (signal: AbortSignal) => Promise<ExistingAccountConnectResult>
  ) => {
    if (connectStatus === 'connecting' || connectStatus === 'awaiting_approval') return;

    const controller = new AbortController();
    connectAbortRef.current = controller;
    setConnectStatus('connecting');
    setConnectMessage(initialMessage);
    setConnectedSummary(null);
    setQrAwaitingInfo(null);

    try {
      const result = await runner(controller.signal);
      if (connectAbortRef.current !== controller || controller.signal.aborted) {
        return;
      }
      connectAbortRef.current = null;
      setQrAwaitingInfo(null);
      const canonicalUid = result.account.uniqueStudentId || result.account.id;
      const displayName = result.profile.preferredName || result.account.name || 'Uczeń';
      setConnectStatus('success');
      setConnectedSummary({ userId: canonicalUid, name: displayName });
      setConnectMessage('Konto połączone! Wszystkie dane nauki zostały zsynchronizowane.');
      soundEffects.playGenerationComplete();

      connectSuccessTimerRef.current = setTimeout(() => {
        connectSuccessTimerRef.current = null;
        onClearInitialQrToken?.();
        onComplete(result.profile);
      }, 650);
    } catch (err: any) {
      if (connectAbortRef.current === controller) {
        connectAbortRef.current = null;
      }
      setQrAwaitingInfo(null);
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        setConnectStatus('cancelled');
        setConnectMessage('Połączenie z kontem zostało anulowane.');
        return;
      }
      onClearInitialQrToken?.();
      if (err?.status === 410 || err?.code === 'EXPIRED' || err?.code === 'PAIRING_EXPIRED' || err?.code === 'PAIRING_CANCELLED') {
        setConnectStatus('expired');
        setConnectMessage(err?.message || 'Kod parowania wygasł lub został anulowany. Wygeneruj nowy kod na pierwszym urządzeniu.');
        return;
      }
      setConnectStatus('error');
      setConnectMessage(err?.message || 'Nie udało się połączyć z kontem. Sprawdź wpisane dane i połączenie.');
    }
  };

  const handleSubmitExistingAccount = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await executeAccountConnection('Weryfikuję dane i synchronizuję konto...', (signal) =>
      connectExistingAccountWithRecoveryKey({
        userId: existingUserId,
        recoveryKey: existingRecoveryKey,
        signal
      })
    );
  };

  const startQrPairingConnect = async (rawTokenOrUrl: string) => {
    await executeAccountConnection('Sprawdzam jednorazowy kod QR...', (signal) =>
      connectExistingAccountWithQrPairing({
        pairingTokenOrUrl: rawTokenOrUrl,
        signal,
        onAwaitingApproval: (claim) => {
          setConnectStatus('awaiting_approval');
          setQrAwaitingInfo({
            initiatorDeviceName: claim.initiatorDeviceName,
            expiresAt: claim.expiresAt
          });
          setConnectMessage(
            `Kod QR rozpoznany! Zatwierdź połączenie na pierwszym urządzeniu (${claim.initiatorDeviceName}).`
          );
        }
      })
    );
  };

  const handleSubmitQrPairing = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await startQrPairingConnect(qrPairingInput);
  };

  // Rozpoczęcie procesu tworzenia profilu z płynną animacją (0-100%) i trwałym zapisem w backendzie
  const handleStartCreation = async () => {
    setIsCreatingProfile(true);
    setCreationError(null);
    setCreationProgress(0);
    setCreationStepText('Zapisywanie preferencji nauki...');

    const customInterestsList = selectedInterests.filter((i) => !POPULAR_INTERESTS.includes(i));
    const allGoals = Array.from(new Set([...selectedGoals, ...customGoals]));

    const rMode: PreferenceMode = responseLength === 'auto' ? 'automatic' : 'manual';
    const rVal: ResponseLengthValue = responseLength === 'auto' ? 'balanced' : responseLength;

    const dMode: PreferenceMode = detailLevel === 'auto' ? 'automatic' : 'manual';
    const dVal: DetailLevelValue = detailLevel === 'auto' ? 'detailed' : detailLevel;

    const eMode: PreferenceMode = exampleQuantity === 'auto' ? 'automatic' : 'manual';
    const eVal: ExamplesCountValue = exampleQuantity === 'auto' ? 'moderate' : exampleQuantity;

    const pMode: PreferenceMode = learningPace === 'auto' ? 'automatic' : 'manual';
    const pVal: LearningPaceValue = learningPace === 'auto' ? 'standard' : learningPace;

    const finalProfile: UserProfile = {
      preferredName: preferredName.trim(),
      addressForm: addressForm || 'male',
      gender: addressForm || 'male',
      ageGroup:
        educationLevel === 'primary_1_3' || educationLevel === 'primary_4_6'
          ? 'child'
          : educationLevel === 'higher' ||
            educationLevel === 'adult_learner' ||
            educationLevel === 'self_taught' ||
            educationLevel === 'self_paced' ||
            educationLevel === 'other'
          ? 'adult'
          : 'teen',
      educationLevel: educationLevel || 'secondary_lo',
      schoolField: schoolField.trim() || 'Ogólny',
      programSubjects: programSubjects,
      interestedSubjects: interestedSubjects,
      mainSubject: programSubjects[0] || interestedSubjects[0] || '',
      additionalSubjects: interestedSubjects,
      subjects: Array.from(new Set([...programSubjects, ...interestedSubjects])),
      leadingSubjects: interestedSubjects.length > 0 ? interestedSubjects : programSubjects.slice(0, 2),
      tutorSettings: {
        tutorName: 'Maya',
        subjects: programSubjects,
        tutorProgramSubjects: programSubjects,
        tutorInterestedSubjects: interestedSubjects,
        leadingSubjects: interestedSubjects.length > 0 ? interestedSubjects : programSubjects.slice(0, 2),
      },
      interests: selectedInterests,
      customInterests: customInterestsList,
      goals: allGoals,
      customGoals: customGoals,
      currentSkills: 'intermediate',
      explanationPreference: explanationPreference || 'auto',
      responseLength: rMode === 'automatic' ? 'auto' : rVal,
      responseLengthMode: rMode,
      responseLengthValue: rVal,
      examplesCount: eMode === 'automatic' ? 'auto' : eVal,
      examplesCountMode: eMode,
      exampleCountMode: eMode,
      examplesCountValue: eVal,
      detailLevel: dMode === 'automatic' ? 'auto' : dVal,
      detailLevelMode: dMode,
      analysisDepthMode: dMode,
      detailLevelValue: dVal,
      learningPace: pMode === 'automatic' ? 'auto' : pVal,
      learningPaceMode: pMode,
      learningPaceValue: pVal,
      learningPreferences: {
        responseLength: { mode: rMode, value: rVal },
        analysisDepth: { mode: dMode, value: dVal },
        exampleCount: { mode: eMode, value: eVal },
        learningPace: { mode: pMode, value: pVal }
      },
      language: 'pl',
      avatarId: 'avatar-default',
      onboardingCompleted: true,
      isPersonalized: true,
      isGuest: false
    };

    try {
      // Etap 1: 15% - Zapis preferencji użytkownika
      setCreationProgress(15);
      setCreationStepText('Zapisywanie preferencji nauki i stylu odpowiedzi...');
      await new Promise((r) => setTimeout(r, 220));

      // Czyste przejście z ewentualnej wcześniejszej sesji bez personalizacji — brak migracji tymczasowych danych
      resetNonPersonalizedSessionData();
      setSessionMode('personalized');
      try {
        localStorage.removeItem('kerykio_learn_skipped_onboarding');
      } catch {}

      await preferencesService.updatePreferences({
        responseLength: rMode === 'automatic' ? 'auto' : rVal,
        responseLengthMode: rMode,
        responseLengthValue: rVal,
        detailLevel: dMode === 'automatic' ? 'auto' : dVal,
        detailLevelMode: dMode,
        analysisDepthMode: dMode,
        detailLevelValue: dVal,
        examplesCount: eMode === 'automatic' ? 'auto' : eVal,
        examplesCountMode: eMode,
        exampleCountMode: eMode,
        examplesCountValue: eVal,
        learningPace: pMode === 'automatic' ? 'auto' : pVal,
        learningPaceMode: pMode,
        learningPaceValue: pVal,
        notifications: {
          ...preferencesService.getPreferences().notifications,
          enabled: notificationsEnabled,
          studyDaysPerWeek
        }
      });

      // Etap 2: 40% - Zapis profilu w bazie danych
      setCreationProgress(40);
      setCreationStepText('Dostosowywanie środowiska nauki i zapis profilu...');
      await new Promise((r) => setTimeout(r, 260));

      const saveRes = await profileService.saveProfile(finalProfile);
      if (!saveRes.success) {
        throw new Error(saveRes.error || 'Nie udało się zapisać profilu w bazie danych.');
      }

      // Etap 3: 70% - Inicjalizacja pamięci asystenta AI
      setCreationProgress(70);
      setCreationStepText('Konfiguracja asystenta AI i pamięci dydaktycznej...');
      await new Promise((r) => setTimeout(r, 280));

      try {
        await memoryService.addMemory(
          'basic_info',
          `Użytkownik ma na imię ${finalProfile.preferredName}. Forma zwracania się: ${addressForm === 'female' ? 'żeńska' : 'męska'}. Poziom edukacji: ${finalProfile.educationLevel}, profil: ${finalProfile.schoolField}.`,
          'user_specified',
          'high'
        );
        if (programSubjects.length > 0) {
          await memoryService.addMemory(
            'education',
            `Przedmioty w programie nauczania ucznia: ${programSubjects.join(', ')}.`,
            'user_specified',
            'high'
          );
        }
        if (interestedSubjects.length > 0) {
          await memoryService.addMemory(
            'interests',
            `Ulubione i interesujące przedmioty ucznia: ${interestedSubjects.join(', ')}.`,
            'user_specified',
            'high'
          );
        }
        if (selectedInterests.length > 0) {
          await memoryService.addMemory(
            'interests',
            `Zainteresowania: ${selectedInterests.join(', ')}.`,
            'user_specified',
            'medium'
          );
        }
      } catch (memErr) {
        console.warn('Memory init warning:', memErr);
      }

      // Etap 4: 90% - Inicjalizacja celów edukacyjnych
      setCreationProgress(90);
      setCreationStepText('Finalizowanie celów i synchronizacja konta...');
      await new Promise((r) => setTimeout(r, 250));

      if (allGoals.length > 0) {
        try {
          await memoryService.addMemory(
            'goals',
            `Główne cele edukacyjne użytkownika: ${allGoals.join(', ')}.`,
            'user_specified',
            'high'
          );
          if (goalService.getGoals().length === 0) {
            allGoals.forEach((g) => {
              goalService.createGoal({
                title: g,
                category: 'Cel edukacyjny',
                subject: finalProfile.schoolField || 'Wiedza ogólna'
              });
            });
          }
        } catch (gErr) {
          console.warn('Goal init warning:', gErr);
        }
      }

      // Etap 5: 100% - Gotowe
      setCreationProgress(100);
      setCreationStepText('Profil gotowy! Witamy w Kerykio Learn.');
      soundEffects.playGenerationComplete();

      // Płynne przejście do aplikacji - onComplete natychmiast zamyka modal w App.tsx
      setTimeout(() => {
        onComplete(finalProfile);
      }, 700);
    } catch (err: any) {
      console.error('Błąd tworzenia profilu:', err);
      setCreationError(err.message || 'Wystąpił nieoczekiwany błąd. Sprawdź połączenie z serwerem i spróbuj ponownie.');
    }
  };

  // Render okna "Tworzę Twój profil" (DOKŁADNIE STARA ANIMACJA)
  if (isCreatingProfile) {
    return (
      <div className="fixed inset-0 z-[200] animate-fadeIn">
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none onboarding-strong-backdrop"
        />
        <div className="relative z-10 h-full w-full flex items-center justify-center p-4 overflow-y-auto">
          <div className="relative w-full max-w-md liquid-glass border border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl text-center space-y-6 overflow-hidden">
          {/* Subtelne światło akcentowe */}
          <div className="absolute -top-24 -left-24 w-48 h-48 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -right-24 w-48 h-48 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

          {/* Animacja personalizacji użytkownika */}
          <div className="relative h-32 flex items-center justify-center">
            {/* Spinning background gear */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <Settings
                className={`w-28 h-28 text-indigo-500/20 ${creationProgress === 100 ? 'text-emerald-500/20' : 'animate-spin'}`}
                style={{ animationDuration: '10s' }}
              />
            </div>

            {/* Central User Avatar / Icon */}
            <div className="relative w-20 h-20 rounded-2xl bg-indigo-600/30 border border-indigo-400/40 flex items-center justify-center shadow-2xl backdrop-blur-[20px] z-10">
              <User className={`w-9 h-9 ${creationProgress === 100 ? 'text-emerald-400' : 'text-indigo-300 animate-pulse'}`} />
              {creationProgress === 100 && (
                <div className="absolute -bottom-2 -right-2 p-1.5 rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-500/40 animate-bounce">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              )}
            </div>

            {/* Floating learning elements */}
            <div className="absolute -top-1 -right-2 p-2 rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 shadow-md animate-bounce" style={{ animationDuration: '2.5s' }}>
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="absolute bottom-1 -left-2 p-2 rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 shadow-md animate-bounce" style={{ animationDuration: '3s', animationDelay: '0.5s' }}>
              <GraduationCap className="w-4 h-4" />
            </div>
            <div className="absolute -top-2 -left-1 p-1.5 rounded-lg bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 shadow-sm animate-pulse">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/25 text-indigo-300 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400 animate-pulse" />
              <span>{creationProgress === 100 ? 'Profil utworzony!' : 'Personalizacja na żywo'}</span>
            </div>

            <h3 className="text-xl font-bold text-white tracking-tight">
              Tworzę Twój profil
            </h3>

            <p className="text-xs text-slate-300 font-medium min-h-[1.5rem]">
              {creationStepText}
            </p>
          </div>

          {creationError ? (
            <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300 space-y-2">
              <div className="flex items-center gap-1.5 text-rose-400 font-semibold justify-center">
                <AlertCircle className="w-4 h-4" />
                <span>Błąd tworzenia profilu</span>
              </div>
              <p>{creationError}</p>
              <button
                type="button"
                onClick={handleStartCreation}
                className="mt-2 px-4 py-1.5 rounded-lg bg-rose-600 text-white font-semibold text-xs hover:bg-rose-500 transition-colors"
              >
                Spróbuj ponownie
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-400 font-medium">Postęp synchronizacji</span>
                <span className={`font-bold font-mono ${creationProgress === 100 ? 'text-emerald-400' : 'text-indigo-400'}`}>
                  {creationProgress}%
                </span>
              </div>

              <div className="w-full h-2.5 bg-slate-900/60 rounded-full overflow-hidden p-0.5 border border-white/10">
                <div
                  className={`h-full rounded-full transition-all duration-300 ease-out shadow-sm ${
                    creationProgress === 100
                      ? 'bg-emerald-500 shadow-emerald-500/50'
                      : 'bg-indigo-500 shadow-indigo-500/50'
                  }`}
                  style={{ width: `${creationProgress}%` }}
                />
              </div>
            </div>
          )}
        </div>
        </div>
      </div>
    );
  }

  // POPUP WYBORU: "Spersonalizuj swoje Kerykio Learn"
  if (viewMode === 'choice') {
    return (
      <div className="fixed inset-0 z-[200] animate-fadeIn">
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none onboarding-strong-backdrop"
        />
        <div className="relative z-10 h-full w-full overflow-y-auto p-3 sm:p-4 flex flex-col justify-start sm:justify-center items-center">
          <div className="my-auto w-full max-w-xl flex flex-col items-center space-y-2.5 sm:space-y-4 py-2 sm:py-0">
          {/* Pływający nagłówek i przełącznik motywu w oddzielnych kapsułkach */}
          <div className="flex items-center justify-between gap-2 sm:gap-2.5 w-full shrink-0">
            <div className="flex-1 min-w-0 flex items-center space-x-2.5 sm:space-x-3 px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-full liquid-glass border border-white/10 shadow-xl">
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-indigo-600/40 border border-indigo-400/30 flex items-center justify-center text-white font-black text-xs sm:text-sm shadow-md shrink-0">
                <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-300 animate-pulse" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-xs sm:text-sm font-bold text-white tracking-tight truncate">
                  Spersonalizuj Kerykio Learn
                </h2>
                <p className="text-[10px] sm:text-[11px] text-slate-300 truncate">
                  Dopasuj aplikację i AI do swoich potrzeb
                </p>
              </div>
            </div>

            <div className="shrink-0 flex items-center">
              <AnimatedThemeToggle theme={theme} onToggle={handleToggleTheme} size="md" />
            </div>
          </div>

          {/* Osobna karta korzyści z personalizacji */}
          <div className="relative w-full liquid-glass rounded-3xl p-3.5 sm:p-6 border border-subtle shadow-2xl space-y-2.5 sm:space-y-4 max-h-[72vh] sm:max-h-none overflow-y-auto">
            <p className="text-xs text-slate-200 font-medium">
              Personalizacja pozwala dopasować aplikację i asystenta AI do Twoich celów:
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2.5 text-xs">
              {[
                { icon: <GraduationCap className="w-4 h-4 text-indigo-400 shrink-0" />, text: 'Odpowiedzi dopasowane do poziomu wiedzy' },
                { icon: <Zap className="w-4 h-4 text-indigo-400 shrink-0" />, text: 'Dopasowanie sposobu i szczegółowości wyjaśnień' },
                { icon: <BookOpen className="w-4 h-4 text-indigo-400 shrink-0" />, text: 'Lepsze dopasowanie przykładów i analogii' },
                { icon: <Cpu className="w-4 h-4 text-indigo-400 shrink-0" />, text: 'Zapamiętywanie przydatnych preferencji i kontekstu' },
                { icon: <Target className="w-4 h-4 text-indigo-400 shrink-0" />, text: 'Personalizowane cele edukacyjne i plan nauki' },
                { icon: <Sparkles className="w-4 h-4 text-indigo-400 shrink-0" />, text: 'Lepsze działanie i wsparcie Tutora Maya' },
                { icon: <CheckCircle2 className="w-4 h-4 text-indigo-400 shrink-0" />, text: 'Bardziej trafne rekomendacje i adaptacyjna nauka' }
              ].map((b, idx) => (
                <div
                  key={idx}
                  className="p-2 sm:p-3 rounded-xl sm:rounded-2xl bg-white/[0.06] border border-white/10 flex items-center space-x-2 sm:space-x-2.5 text-slate-200"
                >
                  <span className="flex-shrink-0">{b.icon}</span>
                  <span className="text-[11px] sm:text-xs leading-snug">{b.text}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Pływające przyciski decyzyjne w kształcie kapsułek z 50% translucency + 20px blur */}
          <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 w-full shrink-0">
            <button
              type="button"
              disabled={isCreatingJudgeAccount}
              onClick={() => {
                soundEffects.play('nav');
                setViewMode('wizard');
                setStep(1);
              }}
              className="flex-1 py-2.5 sm:py-3 px-5 rounded-full bg-indigo-600/50 hover:bg-indigo-600/70 disabled:opacity-50 text-white text-xs font-bold shadow-xl shadow-indigo-600/25 transition-colors flex items-center justify-center space-x-2 backdrop-blur-[20px] border border-indigo-400/40 cursor-pointer disabled:cursor-not-allowed"
            >
              <Sparkles className="w-4 h-4" />
              <span>Rozpocznij personalizację</span>
            </button>

            <button
              type="button"
              disabled={isCreatingJudgeAccount}
              onClick={handleContinueWithoutPersonalization}
              className="py-2.5 sm:py-3 px-5 rounded-full liquid-glass-button disabled:opacity-50 text-slate-200 hover:text-white text-xs font-semibold shadow-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              Kontynuuj bez personalizacji
            </button>
          </div>

          {isJudgeDemoEnabled && (
            <div className="w-full shrink-0">
              <button
                type="button"
                data-testid="judge-demo-entry-btn"
                disabled={isCreatingJudgeAccount}
                onClick={handleEnterAsJudge}
                className="w-full py-2.5 sm:py-3 px-5 rounded-2xl smoked-liquid-glass hover:border-amber-400/45 border border-amber-400/30 bg-amber-500/[0.08] hover:bg-amber-500/[0.14] text-left shadow-lg transition-colors flex items-center justify-between gap-3 cursor-pointer disabled:opacity-80 disabled:cursor-wait"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
                    {isCreatingJudgeAccount ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Award className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-[13px] font-bold text-white leading-tight truncate">
                      {isCreatingJudgeAccount ? 'Przygotowywanie konta dla sędziego…' : 'Konto dla sędziego'}
                    </div>
                    <div className="text-[11px] text-slate-300 leading-snug truncate">
                      Natychmiastowy podgląd aplikacji z przykładowymi danymi
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-amber-300 shrink-0" />
              </button>
              {judgeDemoError && (
                <div
                  role="alert"
                  className="mt-2 px-3.5 py-2 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs flex items-center gap-2"
                >
                  <AlertCircle className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                  <span>{judgeDemoError}</span>
                </div>
              )}
            </div>
          )}

          <div className="w-full flex justify-center pt-0.5 shrink-0">
            <button
              type="button"
              disabled={isCreatingJudgeAccount}
              onClick={handleOpenExistingAccount}
              className="text-xs font-medium text-slate-300/85 hover:text-white disabled:opacity-50 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 rounded-full px-3 py-1 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              Mam już konto
            </button>
          </div>
          </div>
        </div>
      </div>
    );
  }

  // WIDOK POŁĄCZENIA ISTNIEJĄCEGO KONTA: "Mam już konto"
  if (viewMode === 'existing_account') {
    const canSubmitRecovery =
      existingUserId.trim().length > 0 &&
      existingRecoveryKey.trim().length > 0 &&
      connectStatus !== 'connecting' &&
      connectStatus !== 'success';

    return (
      <div className="fixed inset-0 z-[200] animate-fadeIn">
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none onboarding-strong-backdrop"
        />
        <div className="relative z-10 h-full w-full overflow-y-auto p-3 sm:p-4 flex flex-col justify-start sm:justify-center items-center">
          <div className="my-auto w-full max-w-xl flex flex-col items-center space-y-2.5 sm:space-y-4 py-2 sm:py-0">
            {/* Pływający nagłówek z przyciskiem powrotu i przełącznikiem motywu */}
            <div className="flex items-center justify-between gap-2 sm:gap-2.5 w-full shrink-0">
              <div className="flex-1 min-w-0 flex items-center space-x-2.5 sm:space-x-3 px-3 sm:px-4 py-2 rounded-full liquid-glass border border-white/10 shadow-xl">
                <button
                  type="button"
                  onClick={handleBackFromExistingAccount}
                  className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                  aria-label="Powrót do wyboru personalizacji"
                  title="Powrót"
                >
                  <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
                <div className="min-w-0 flex-1">
                  <h2 className="text-xs sm:text-sm font-bold text-white tracking-tight truncate">
                    Połącz istniejące konto
                  </h2>
                  <p className="text-[10px] sm:text-[11px] text-slate-300 truncate">
                    Jedno wspólne konto na wszystkich urządzeniach
                  </p>
                </div>
              </div>

              <div className="shrink-0 flex items-center">
                <AnimatedThemeToggle theme={theme} onToggle={handleToggleTheme} size="md" />
              </div>
            </div>

            {/* Główna karta połączenia konta */}
            <div className="relative w-full liquid-glass rounded-3xl p-4 sm:p-6 border border-subtle shadow-2xl space-y-4 max-h-[78vh] sm:max-h-none overflow-y-auto">
              <div className="p-3 rounded-2xl bg-indigo-500/10 border border-indigo-400/25 flex items-start gap-2.5 text-xs text-slate-200">
                <ShieldCheck className="w-4 h-4 text-indigo-300 shrink-0 mt-0.5" />
                <p className="leading-relaxed text-[11px] sm:text-xs">
                  Twój <span className="font-mono font-semibold text-white">User ID</span> wskazuje konto, ale samo ID nie jest hasłem. Aby bezpiecznie zsynchronizować fiszki, quizy, czat, postępy i ustawienia nauki, potwierdź dostęp <span className="font-semibold text-white">Kluczem Odzyskiwania</span> lub sparuj urządzenie kodem QR.
                </p>
              </div>

              {/* Wybór metody połączenia */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-white/[0.05] border border-white/10" role="tablist" aria-label="Metoda połączenia konta">
                <button
                  type="button"
                  role="tab"
                  aria-selected={existingTab === 'recovery'}
                  onClick={() => {
                    soundEffects.play('nav');
                    setExistingTab('recovery');
                  }}
                  className={`py-2 px-3 rounded-xl text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    existingTab === 'recovery'
                      ? 'bg-indigo-600/60 text-white border border-indigo-400/40 shadow-sm'
                      : 'text-slate-300 hover:text-white hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">User ID + Klucz</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={existingTab === 'qr'}
                  onClick={() => {
                    soundEffects.play('nav');
                    setExistingTab('qr');
                  }}
                  className={`py-2 px-3 rounded-xl text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    existingTab === 'qr'
                      ? 'bg-indigo-600/60 text-white border border-indigo-400/40 shadow-sm'
                      : 'text-slate-300 hover:text-white hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Kod QR z urządzenia</span>
                </button>
              </div>

              {existingTab === 'recovery' ? (
                <form onSubmit={handleSubmitExistingAccount} className="space-y-3.5">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="existing-user-id"
                      className="block text-[11px] sm:text-xs font-semibold text-slate-200"
                    >
                      Twój identyfikator User ID
                    </label>
                    <input
                      id="existing-user-id"
                      type="text"
                      value={existingUserId}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => setExistingUserId(e.target.value)}
                      placeholder="np. KL-UID-XXXX-XXXX"
                      autoComplete="off"
                      spellCheck={false}
                      disabled={connectStatus === 'connecting' || connectStatus === 'success'}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.07] border border-white/15 focus:border-indigo-400/60 focus:outline-none focus:ring-2 focus:ring-indigo-400/30 text-xs sm:text-sm font-mono text-white placeholder:text-slate-400/70 transition-all disabled:opacity-60"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="existing-recovery-key"
                      className="block text-[11px] sm:text-xs font-semibold text-slate-200"
                    >
                      Klucz Odzyskiwania konta
                    </label>
                    <div className="relative">
                      <input
                        id="existing-recovery-key"
                        type={showRecoveryKey ? 'text' : 'password'}
                        value={existingRecoveryKey}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setExistingRecoveryKey(e.target.value)}
                        placeholder="np. KREC-XXXX-XXXX-XXXX-XXXX"
                        autoComplete="off"
                        spellCheck={false}
                        disabled={connectStatus === 'connecting' || connectStatus === 'success'}
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-white/[0.07] border border-white/15 focus:border-indigo-400/60 focus:outline-none focus:ring-2 focus:ring-indigo-400/30 text-xs sm:text-sm font-mono text-white placeholder:text-slate-400/70 transition-all disabled:opacity-60"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRecoveryKey((prev: boolean) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-300 hover:text-white cursor-pointer"
                        aria-label={showRecoveryKey ? 'Ukryj Klucz Odzyskiwania' : 'Pokaż Klucz Odzyskiwania'}
                      >
                        {showRecoveryKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Stany komunikacji połączenia */}
                  {connectMessage && (
                    <div
                      role={connectStatus === 'error' || connectStatus === 'expired' ? 'alert' : 'status'}
                      className={`p-3 rounded-2xl border flex items-start gap-2.5 text-xs ${
                        connectStatus === 'success'
                          ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-100'
                          : connectStatus === 'error'
                          ? 'bg-rose-500/15 border-rose-400/35 text-rose-100'
                          : connectStatus === 'expired'
                          ? 'bg-amber-500/15 border-amber-400/35 text-amber-100'
                          : connectStatus === 'cancelled'
                          ? 'bg-slate-500/15 border-white/15 text-slate-200'
                          : 'bg-indigo-500/15 border-indigo-400/30 text-indigo-100'
                      }`}
                    >
                      {connectStatus === 'connecting' ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0 mt-0.5" />
                      ) : connectStatus === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="leading-snug font-medium">{connectMessage}</p>
                        {connectedSummary && (
                          <p className="text-[11px] opacity-90 font-mono truncate">
                            {connectedSummary.name} · {connectedSummary.userId}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={!canSubmitRecovery}
                      className="flex-1 py-2.5 px-5 rounded-full bg-indigo-600/60 hover:bg-indigo-600/80 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold shadow-lg border border-indigo-400/40 transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {connectStatus === 'connecting' ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Łączenie...</span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-3.5 h-3.5" />
                          <span>Połącz z istniejącym kontem</span>
                        </>
                      )}
                    </button>

                    {connectStatus === 'connecting' ? (
                      <button
                        type="button"
                        onClick={handleCancelExistingConnect}
                        className="py-2.5 px-4 rounded-full liquid-glass-button text-slate-200 hover:text-white text-xs font-semibold cursor-pointer"
                      >
                        Anuluj
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleBackFromExistingAccount}
                        className="py-2.5 px-4 rounded-full liquid-glass-button text-slate-200 hover:text-white text-xs font-semibold cursor-pointer"
                      >
                        Powrót
                      </button>
                    )}
                  </div>
                </form>
              ) : (
                <form onSubmit={handleSubmitQrPairing} className="space-y-3.5">
                  <div className="p-3.5 rounded-2xl bg-white/[0.05] border border-white/10 space-y-2 text-xs text-slate-200">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold text-white">
                        <QrCode className="w-4 h-4 text-indigo-300 shrink-0" />
                        <span>Parowanie jednym kodem QR</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('nav');
                          setIsQrScannerOpen((prev: boolean) => !prev);
                        }}
                        disabled={
                          connectStatus === 'connecting' ||
                          connectStatus === 'awaiting_approval' ||
                          connectStatus === 'success'
                        }
                        data-testid="open-qr-camera-btn"
                        className="px-3.5 py-1.5 rounded-full bg-indigo-600/65 hover:bg-indigo-600/85 disabled:opacity-45 text-white text-[11px] font-bold border border-indigo-400/45 shadow-md flex items-center gap-1.5 cursor-pointer transition-all shrink-0"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>{isQrScannerOpen ? 'Ukryj aparat' : 'Skanuj kod QR aparatem'}</span>
                      </button>
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-[11px] sm:text-xs text-slate-300 leading-relaxed">
                      <li>Na pierwszym urządzeniu otwórz <span className="text-white font-medium">Profil → Połącz inne urządzenie kodem QR</span> i wygeneruj kod.</li>
                      <li>Kliknij <span className="text-white font-medium">„Skanuj kod QR aparatem”</span> powyżej albo wklej poniżej jednorazowy link / token parowania (<span className="font-mono text-white">kqp_...</span>).</li>
                      <li>Potwierdź prośbę połączenia na pierwszym urządzeniu, aby natychmiast zsynchronizować konto.</li>
                    </ol>
                  </div>

                  {isQrScannerOpen && (
                    <Suspense
                      fallback={
                        <div className="fixed inset-0 z-[10060] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
                          <div className="w-full max-w-md p-6 rounded-3xl bg-slate-950/90 border border-indigo-400/35 flex items-center justify-center gap-2.5 text-xs sm:text-sm text-slate-200 shadow-2xl">
                            <Loader2 className="w-4 h-4 animate-spin text-indigo-300" />
                            <span>Ładowanie skanera aparatu...</span>
                          </div>
                        </div>
                      }
                    >
                      <LazyQrCameraScanner
                        disabled={
                          connectStatus === 'connecting' ||
                          connectStatus === 'awaiting_approval' ||
                          connectStatus === 'success'
                        }
                        onDetected={(rawQrValue: string) => {
                          setIsQrScannerOpen(false);
                          setQrPairingInput(rawQrValue);
                          void startQrPairingConnect(rawQrValue);
                        }}
                        onClose={() => setIsQrScannerOpen(false)}
                      />
                    </Suspense>
                  )}

                  {connectStatus === 'awaiting_approval' && (() => {
                    const approvalOverlay = (
                      <div
                        className="fixed inset-0 z-[10060] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Oczekiwanie na zatwierdzenie urządzenia"
                        data-testid="qr-awaiting-approval-overlay"
                      >
                        <div className="w-full max-w-md rounded-3xl smoked-liquid-glass bg-slate-900/92 border border-indigo-400/45 p-5 sm:p-6 shadow-2xl space-y-4 text-center">
                          <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center text-indigo-300">
                            <Loader2 className="w-6 h-6 animate-spin" />
                          </div>
                          <div className="space-y-1.5">
                            <h3 className="text-base font-bold text-white">
                              Oczekiwanie na zatwierdzenie na urządzeniu
                            </h3>
                            <p className="text-xs sm:text-sm text-indigo-100 leading-relaxed">
                              {connectMessage ||
                                'Kod QR został odczytany. Zatwierdź połączenie na pierwszym urządzeniu.'}
                            </p>
                          </div>
                          {qrRemainingSec > 0 && (
                            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-mono text-indigo-200">
                              <Clock className="w-3.5 h-3.5" />
                              <span>
                                Pozostały czas: {Math.floor(qrRemainingSec / 60)}:
                                {String(qrRemainingSec % 60).padStart(2, '0')}
                              </span>
                            </div>
                          )}
                          <div className="pt-1 flex justify-center">
                            <button
                              type="button"
                              onClick={handleCancelExistingConnect}
                              className="px-5 py-2.5 rounded-full liquid-glass-button text-slate-200 hover:text-white text-xs font-semibold cursor-pointer"
                            >
                              Anuluj parowanie
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                    return typeof document !== 'undefined' && document.body
                      ? createPortal(approvalOverlay, document.body)
                      : approvalOverlay;
                  })()}

                  <div className="space-y-1.5">
                    <label
                      htmlFor="existing-qr-token"
                      className="block text-[11px] sm:text-xs font-semibold text-slate-200"
                    >
                      Jednorazowy link lub token parowania QR
                    </label>
                    <input
                      id="existing-qr-token"
                      type="text"
                      value={qrPairingInput}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQrPairingInput(e.target.value)}
                      placeholder="https://.../?pair=kqp_... lub kqp_..."
                      autoComplete="off"
                      spellCheck={false}
                      disabled={
                        connectStatus === 'connecting' ||
                        connectStatus === 'awaiting_approval' ||
                        connectStatus === 'success'
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.07] border border-white/15 focus:border-indigo-400/60 focus:outline-none focus:ring-2 focus:ring-indigo-400/30 text-xs sm:text-sm font-mono text-white placeholder:text-slate-400/70 transition-all disabled:opacity-60"
                    />
                  </div>

                  {connectMessage && (
                    <div
                      role={connectStatus === 'error' || connectStatus === 'expired' ? 'alert' : 'status'}
                      className={`p-3 rounded-2xl border flex items-start gap-2.5 text-xs ${
                        connectStatus === 'success'
                          ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-100'
                          : connectStatus === 'error'
                          ? 'bg-rose-500/15 border-rose-400/35 text-rose-100'
                          : connectStatus === 'expired'
                          ? 'bg-amber-500/15 border-amber-400/35 text-amber-100'
                          : connectStatus === 'cancelled'
                          ? 'bg-slate-500/15 border-white/15 text-slate-200'
                          : 'bg-indigo-500/15 border-indigo-400/30 text-indigo-100'
                      }`}
                    >
                      {connectStatus === 'connecting' || connectStatus === 'awaiting_approval' ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0 mt-0.5" />
                      ) : connectStatus === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="leading-snug font-medium">{connectMessage}</p>
                        {connectStatus === 'awaiting_approval' && qrRemainingSec > 0 && (
                          <p className="text-[11px] opacity-90 font-mono">
                            Pozostały czas na zatwierdzenie: {Math.floor(qrRemainingSec / 60)}:
                            {String(qrRemainingSec % 60).padStart(2, '0')}
                          </p>
                        )}
                        {connectedSummary && (
                          <p className="text-[11px] opacity-90 font-mono truncate">
                            {connectedSummary.name} · {connectedSummary.userId}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={
                        !qrPairingInput.trim() ||
                        connectStatus === 'connecting' ||
                        connectStatus === 'awaiting_approval' ||
                        connectStatus === 'success'
                      }
                      className="flex-1 py-2.5 px-5 rounded-full bg-indigo-600/60 hover:bg-indigo-600/80 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold shadow-lg border border-indigo-400/40 transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {connectStatus === 'connecting' || connectStatus === 'awaiting_approval' ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>
                            {connectStatus === 'awaiting_approval'
                              ? 'Oczekiwanie na zatwierdzenie...'
                              : 'Łączenie przez QR...'}
                          </span>
                        </>
                      ) : (
                        <>
                          <QrCode className="w-3.5 h-3.5" />
                          <span>Połącz przez kod QR</span>
                        </>
                      )}
                    </button>

                    {connectStatus === 'connecting' || connectStatus === 'awaiting_approval' ? (
                      <button
                        type="button"
                        onClick={handleCancelExistingConnect}
                        className="py-2.5 px-4 rounded-full liquid-glass-button text-slate-200 hover:text-white text-xs font-semibold cursor-pointer"
                      >
                        Anuluj
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleBackFromExistingAccount}
                        className="py-2.5 px-4 rounded-full liquid-glass-button text-slate-200 hover:text-white text-xs font-semibold cursor-pointer"
                      >
                        Powrót
                      </button>
                    )}
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==============================================================
  // RENDER: DOKŁADNIE STARY ETAP 1 (6 kroków)
  // ==============================================================
  return (
    <div className="fixed inset-0 z-[200] animate-fadeIn">
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none onboarding-strong-backdrop"
      />
      <div className="relative z-10 h-full w-full overflow-y-auto p-2.5 sm:p-4 flex flex-col justify-start sm:justify-center items-center">
        <div className="my-auto w-full max-w-2xl flex flex-col items-center py-2 sm:py-0">
        {/* 1. Pływający nagłówek i przełącznik motywu w oddzielnych kapsułkach */}
        <div className="flex items-center justify-between gap-2 sm:gap-2.5 w-full max-w-2xl mb-2 sm:mb-2.5 shrink-0">
          <div className="flex-1 min-w-0 flex items-center space-x-2.5 sm:space-x-3 px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-full liquid-glass border border-white/10 shadow-xl">
            <div className="w-7 h-7 rounded-full bg-indigo-600/30 border border-indigo-500/40 flex items-center justify-center text-indigo-300 shrink-0">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-xs sm:text-sm font-bold text-white tracking-tight truncate">
                Personalizacja Kerykio Learn
              </h2>
              <p className="text-[10px] sm:text-[11px] text-slate-300 truncate">
                {STEP_TITLES[step - 1]}
              </p>
            </div>
          </div>

          <div className="shrink-0 flex items-center">
            <AnimatedThemeToggle theme={theme} onToggle={handleToggleTheme} size="md" />
          </div>
        </div>

        {/* 2. Pływający pasek postępu (kapsułka) z procentami obok 6. kółka */}
        <div className="w-full max-w-2xl px-3 sm:px-5 py-2 sm:py-2.5 rounded-full liquid-glass border border-white/10 shadow-xl mb-2 sm:mb-2.5 shrink-0">
          <div className="relative flex items-center justify-between w-full">
            {/* Szara linia tła i zielona linia postępu łącząca ukończone kroki */}
            <div
              className="absolute h-1 -translate-y-1/2 top-1/2 z-0 pointer-events-none"
              style={{ left: '14px', right: '56px' }}
            >
              <div className="w-full h-full bg-slate-300 dark:bg-slate-800 rounded-full" />
              <div
                className="absolute top-0 left-0 h-full bg-emerald-500 rounded-full transition-all duration-500 ease-out shadow-sm shadow-emerald-500/50"
                style={{ width: `${((step - 1) / 5) * 100}%` }}
              />
            </div>

            <div className="flex items-center justify-between flex-1 pr-2 sm:pr-3">
              {[1, 2, 3, 4, 5, 6].map((s) => {
                const isCompleted = s < step;
                const isCurrent = s === step;

                return (
                  <div key={s} className="relative z-10 flex flex-col items-center">
                    <div
                      className={`w-6.5 h-6.5 sm:w-7 sm:h-7 rounded-full flex items-center justify-center font-bold text-[11px] sm:text-xs transition-all duration-500 ${
                        isCompleted
                          ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/30'
                          : isCurrent
                          ? 'bg-indigo-600 text-white ring-4 ring-indigo-500/30 scale-110 shadow-lg shadow-indigo-600/40'
                          : 'bg-slate-200 dark:bg-slate-900 border border-slate-300 dark:border-slate-700/80 text-slate-500'
                      }`}
                    >
                      {isCompleted ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : s}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Procenty przeniesione obok 6. kółka */}
            <div className="relative z-10 pl-1.5 sm:pl-2 shrink-0">
              <span className="px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-600 dark:text-indigo-300 font-mono text-[11px] sm:text-xs font-bold shadow-sm">
                {Math.round(((step - 1) / 5) * 100)}%
              </span>
            </div>
          </div>
        </div>

        {/* 3. Główne okienko z pytaniem w osobnej karcie z płynną animacją przejścia */}
        <div className="relative w-full max-w-2xl liquid-glass rounded-3xl p-4 sm:p-7 border border-subtle shadow-2xl flex flex-col max-h-[68vh] sm:max-h-[72vh] overflow-y-auto mb-2.5 sm:mb-3">
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="w-full space-y-5"
          >
          {/* KROK 1: Imię lub pseudonim + forma zwracania się (OBOWIĄZKOWE) */}
          {step === 1 && (
            <div className="space-y-5 animate-fadeIn">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center space-x-2">
                  <User className="w-5 h-5 text-indigo-400" />
                  <span>Jak mamy się do Ciebie zwracać?</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Wpisz swoje imię oraz wybierz preferowaną formę gramatyczną. Tutor i asystent AI będą naturalnie odmieniać czasowniki w rozmowie.
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-slate-300 block">
                  Imię lub pseudonim: <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={preferredName}
                  onChange={(e) => {
                    setPreferredName(e.target.value);
                    setWarningIgnored(false);
                  }}
                  placeholder="np. Aleksander, Zosia, Alex..."
                  autoFocus
                  className="w-full px-4 py-3 bg-slate-950/80 border border-indigo-500/30 rounded-2xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-colors shadow-inner"
                />
              </div>

              {/* Wybór formy zwracania się (Mężczyzna / Kobieta) */}
              <div className="space-y-2 pt-1">
                <label className="text-xs font-semibold text-slate-300 block">
                  Forma zwracania się do Ciebie: <span className="text-rose-400">*</span>
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setAddressForm('male');
                      setWarningIgnored(false);
                    }}
                    className={`p-3.5 rounded-2xl border text-center transition-all cursor-pointer ${
                      addressForm === 'male'
                        ? 'bg-indigo-600/30 text-white border-indigo-500 ring-2 ring-indigo-500/40 font-bold shadow-md'
                        : 'bg-slate-900/40 text-slate-300 border-slate-800 hover:bg-slate-900/80 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-sm font-bold">Mężczyzna</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">np. „chciałbyś”, „zrobiłeś”</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAddressForm('female');
                      setWarningIgnored(false);
                    }}
                    className={`p-3.5 rounded-2xl border text-center transition-all cursor-pointer ${
                      addressForm === 'female'
                        ? 'bg-indigo-600/30 text-white border-indigo-500 ring-2 ring-indigo-500/40 font-bold shadow-md'
                        : 'bg-slate-900/40 text-slate-300 border-slate-800 hover:bg-slate-900/80 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-sm font-bold">Kobieta</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">np. „chciałabyś”, „zrobiłaś”</div>
                  </button>
                </div>
              </div>

              {/* Komunikat heurystycznej weryfikacji z przyciskiem nadpisania */}
              {(() => {
                const consistency = checkAddressFormConsistency(preferredName, addressForm || undefined);
                if (!consistency.isConsistent && !warningIgnored) {
                  return (
                    <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-fadeIn">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                        <p className="leading-relaxed">{consistency.warning}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setWarningIgnored(true)}
                        className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold text-[11px] whitespace-nowrap transition-colors self-end sm:self-auto cursor-pointer"
                      >
                        Wykryto niepoprawnie — kontynuuj
                      </button>
                    </div>
                  );
                }
                return null;
              })()}
            </div>
          )}

          {/* KROK 2: Poziom edukacji (11 opcji + dynamiczne pytanie uzupełniające) */}
          {step === 2 && (
            <div className="space-y-5 animate-fadeIn">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center space-x-2">
                  <GraduationCap className="w-5 h-5 text-indigo-400" />
                  <span>Na jakim etapie edukacji jesteś?</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Wybierz swój aktualny poziom, aby Kerykio Learn precyzyjnie dobrało trudność pojęć i materiał.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {EDUCATION_LEVELS.map((lvl) => {
                  const isSelected = educationLevel === lvl.id;
                  return (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => setEducationLevel(lvl.id)}
                      className={`p-3 rounded-2xl border text-left transition-all ${
                        isSelected
                          ? 'bg-indigo-600/30 text-white border-indigo-500 ring-2 ring-indigo-500/40 font-semibold shadow-md'
                          : 'bg-slate-900/40 text-slate-300 border-slate-800 hover:bg-slate-900/80 hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs font-bold text-white">{lvl.label}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{lvl.desc}</div>
                    </button>
                  );
                })}
              </div>

              {/* Dynamiczne pole uzupełniające: odblokowane po wyborze, lub elegancko zablurowane przed wyborem */}
              {educationLevel && selectedLevelOption ? (
                <div className="space-y-2 p-4 rounded-2xl bg-indigo-950/25 border border-indigo-500/30 animate-fadeIn">
                  <label className="text-xs font-semibold text-indigo-300 block">
                    {selectedLevelOption.dynamicQuestion.replace(
                      /chciałbyś/gi,
                      addressForm === 'female' ? 'chciałabyś' : 'chciałbyś'
                    )}: <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={schoolField}
                    onChange={(e) => setSchoolField(e.target.value)}
                    placeholder={selectedLevelOption.dynamicPlaceholder}
                    className="w-full px-3.5 py-2.5 bg-slate-950/90 border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                  {selectedLevelOption.hints && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[10px] text-slate-400">Podpowiedzi:</span>
                      {selectedLevelOption.hints.map((hint) => (
                        <button
                          key={hint}
                          type="button"
                          onClick={() => setSchoolField(hint)}
                          className="px-2 py-0.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/25 text-indigo-300 text-[11px] transition-colors cursor-pointer"
                        >
                          {hint}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2 p-4 rounded-2xl bg-white/[0.02] border border-white/10 backdrop-blur-md opacity-60 pointer-events-none select-none relative overflow-hidden transition-all">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-slate-500" />
                      <span>Profil, klasa lub kierunek studiów</span>
                    </label>
                    <span className="text-[10px] text-slate-400 font-medium bg-white/5 px-2 py-0.5 rounded-md border border-white/5">
                      Wybierz poziom powyżej, aby odblokować
                    </span>
                  </div>
                  <div className="w-full px-3.5 py-2.5 bg-slate-950/40 border border-slate-800/60 rounded-xl text-xs text-slate-600">
                    Wybierz szkołę lub uczelnię z listy powyżej...
                  </div>
                </div>
              )}
            </div>
          )}

          {/* KROK 3: Przedmioty w programie i przedmioty, które lubisz */}
          {step === 3 && (
            <div className="space-y-5 animate-fadeIn">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center space-x-2">
                  <BookMarked className="w-5 h-5 text-indigo-400" />
                  <span>Przedmioty w programie i Twoje ulubione</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Wskaż przedmioty ze swojego szkolnego lub akademickiego planu oraz te, które pasjonują Cię najbardziej (wymagany min. 1 z każdej sekcji).
                </p>
              </div>

              {/* SEKCJA 1: Przedmioty w programie nauczania */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/50 backdrop-blur-[20px] border border-white/10 space-y-3.5 shadow-lg">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <div className="w-6 h-6 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                      <BookMarked className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-white">Przedmioty w Twoim programie nauczania</h4>
                      <p className="text-[11px] text-slate-400">Przedmioty z Twojego bieżącego planu lekcji lub toku studiów</p>
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                    programSubjects.length >= 1
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  }`}>
                    {programSubjects.length >= 1 ? `Wybrano: ${programSubjects.length}` : 'Wymagany min. 1'}
                  </span>
                </div>

                {/* Szybkie pigułki do wyboru */}
                <div className="flex flex-wrap gap-1.5">
                  {POPULAR_SCHOOL_SUBJECTS.map((subj) => {
                    const isSelected = programSubjects.includes(subj);
                    return (
                      <button
                        key={`prog-${subj}`}
                        type="button"
                        onClick={() => toggleProgramSubject(subj)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-indigo-600/60 text-white border-indigo-400 shadow-md font-semibold'
                            : 'bg-slate-900/40 text-slate-300 border-white/10 hover:bg-slate-800/80 hover:text-white'
                        }`}
                      >
                        {subj}
                      </button>
                    );
                  })}
                </div>

                {/* Dodawanie własnego przedmiotu z programu */}
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={customProgramSubjectInput}
                    onChange={(e) => setCustomProgramSubjectInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddCustomProgramSubject())}
                    placeholder="Inny przedmiot z programu (np. Mechatronika, Statystyka, Bazy danych)..."
                    className="flex-1 px-3.5 py-2 bg-slate-950/70 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomProgramSubject}
                    disabled={!customProgramSubjectInput.trim()}
                    className="px-3.5 py-2 bg-indigo-600/50 hover:bg-indigo-600/70 disabled:opacity-40 text-white rounded-xl text-xs font-semibold flex items-center gap-1 transition-all backdrop-blur-[20px] border border-indigo-400/40 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Dodaj</span>
                  </button>
                </div>

                {/* Lista wybranych */}
                {programSubjects.length > 0 && (
                  <div className="pt-2 border-t border-white/5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] text-slate-400 font-medium mr-1">Wybrane ({programSubjects.length}):</span>
                    {programSubjects.map((subj) => (
                      <span
                        key={subj}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-xs font-medium"
                      >
                        <span>{subj}</span>
                        <button
                          type="button"
                          onClick={() => toggleProgramSubject(subj)}
                          className="hover:text-rose-400 text-indigo-300 transition-colors p-0.5 ml-0.5 cursor-pointer"
                          title={`Usuń ${subj}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* SEKCJA 2: Przedmioty, które lubisz / pasjonują Cię */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/50 backdrop-blur-[20px] border border-white/10 space-y-3.5 shadow-lg">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <div className="w-6 h-6 rounded-lg bg-pink-500/20 border border-pink-400/30 flex items-center justify-center text-pink-300">
                      <Heart className="w-3.5 h-3.5 fill-pink-400/30 text-pink-300" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-white">Przedmioty, którymi się interesujesz lub które lubisz</h4>
                      <p className="text-[11px] text-slate-400">Dziedziny i zagadnienia, w których nauka sprawia Ci najwięcej frajdy</p>
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                    interestedSubjects.length >= 1
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  }`}>
                    {interestedSubjects.length >= 1 ? `Wybrano: ${interestedSubjects.length}` : 'Wymagany min. 1'}
                  </span>
                </div>

                {/* Szybkie pigułki do wyboru */}
                <div className="flex flex-wrap gap-1.5">
                  {POPULAR_SCHOOL_SUBJECTS.map((subj) => {
                    const isSelected = interestedSubjects.includes(subj);
                    return (
                      <button
                        key={`fav-${subj}`}
                        type="button"
                        onClick={() => toggleInterestedSubject(subj)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-pink-600/60 text-white border-pink-400 shadow-md font-semibold'
                            : 'bg-slate-900/40 text-slate-300 border-white/10 hover:bg-slate-800/80 hover:text-white'
                        }`}
                      >
                        {subj}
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
                    className="flex-1 px-3.5 py-2 bg-slate-950/70 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-pink-500 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomInterestedSubject}
                    disabled={!customInterestedSubjectInput.trim()}
                    className="px-3.5 py-2 bg-pink-600/50 hover:bg-pink-600/70 disabled:opacity-40 text-white rounded-xl text-xs font-semibold flex items-center gap-1 transition-all backdrop-blur-[20px] border border-pink-400/40 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Dodaj</span>
                  </button>
                </div>

                {/* Lista wybranych */}
                {interestedSubjects.length > 0 && (
                  <div className="pt-2 border-t border-white/5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] text-slate-400 font-medium mr-1">Wybrane ({interestedSubjects.length}):</span>
                    {interestedSubjects.map((subj) => (
                      <span
                        key={subj}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-pink-500/20 border border-pink-400/30 text-pink-200 text-xs font-medium"
                      >
                        <span>{subj}</span>
                        <button
                          type="button"
                          onClick={() => toggleInterestedSubject(subj)}
                          className="hover:text-rose-400 text-pink-300 transition-colors p-0.5 ml-0.5 cursor-pointer"
                          title={`Usuń ${subj}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Informacja o walidacji kroku 3 */}
              {(!programSubjects.length || !interestedSubjects.length) && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-300 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Aby przejść dalej, wybierz co najmniej 1 przedmiot w programie oraz co najmniej 1 przedmiot, który lubisz.</span>
                </div>
              )}
            </div>
          )}

          {/* KROK 4: Cele edukacyjne oraz pasje i zainteresowania */}
          {step === 4 && (
            <div className="space-y-5 animate-fadeIn">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center space-x-2">
                  <Target className="w-5 h-5 text-indigo-400" />
                  <span>Co chcesz osiągnąć i czym się pasjonujesz?</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Wskaż swoje priorytety oraz pasje — AI dopasuje plan nauki i dobierze trafne analogie (wymagany min. 1 cel i min. 1 zainteresowanie).
                </p>
              </div>

              {/* SEKCJA 1: Cele edukacyjne */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/50 backdrop-blur-[20px] border border-white/10 space-y-3.5 shadow-lg">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <div className="w-6 h-6 rounded-lg bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
                      <Target className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-white">Co chcesz osiągnąć dzięki Kerykio Learn? (Cele edukacyjne)</h4>
                      <p className="text-[11px] text-slate-400">Wskaż swoje priorytety — AI dopasuje plan nauki i rekomendacje</p>
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                    selectedGoals.length >= 1
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  }`}>
                    {selectedGoals.length >= 1 ? `Wybrano: ${selectedGoals.length}` : 'Wymagany min. 1 cel'}
                  </span>
                </div>

                <div className="space-y-2">
                  {popularGoals.map((goal) => {
                    const isSelected = selectedGoals.includes(goal);
                    return (
                      <button
                        key={goal}
                        type="button"
                        onClick={() => toggleGoal(goal)}
                        className={`w-full p-2.5 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-600/30 text-white border-emerald-400 font-semibold shadow-sm'
                            : 'bg-slate-900/40 text-slate-300 border-white/10 hover:bg-slate-800'
                        }`}
                      >
                        <span className="text-xs">{goal}</span>
                        {isSelected && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                      </button>
                    );
                  })}

                  {/* Własne dodane cele użytkownika */}
                  {customGoals.map((goal) => {
                    const isSelected = selectedGoals.includes(goal);
                    return (
                      <div
                        key={goal}
                        className={`w-full p-2.5 rounded-xl border flex items-center justify-between transition-all ${
                          isSelected
                            ? 'bg-emerald-600/30 text-white border-emerald-400 font-semibold shadow-sm'
                            : 'bg-slate-900/40 text-slate-300 border-white/10 hover:bg-slate-800'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleGoal(goal)}
                          className="flex-1 text-left flex items-center justify-between pr-2 cursor-pointer"
                        >
                          <span className="text-xs">{goal}</span>
                          {isSelected && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteCustomGoal(goal);
                          }}
                          title="Usuń własny cel"
                          aria-label={`Usuń cel ${goal}`}
                          className="p-1 hover:text-rose-400 text-slate-400 hover:bg-rose-500/10 rounded-lg transition-colors ml-2 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}

                  {/* Opcja "Inny cel" */}
                  {!showCustomGoal ? (
                    <button
                      type="button"
                      onClick={() => setShowCustomGoal(true)}
                      className="w-full p-2.5 rounded-xl border border-dashed border-slate-700 hover:border-emerald-400 text-slate-400 hover:text-emerald-300 text-xs text-left transition-colors flex items-center gap-2 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Inny cel...</span>
                    </button>
                  ) : (
                    <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2 animate-fadeIn">
                      <label className="text-xs font-semibold text-slate-300 block">
                        Opisz swój własny cel:
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={customGoalInput}
                          onChange={(e) => setCustomGoalInput(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddCustomGoal())}
                          placeholder="np. Chcę zdać maturę rozszerzoną z fizyki na 85%..."
                          autoFocus
                          className="flex-1 px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                        />
                        <button
                          type="button"
                          onClick={handleAddCustomGoal}
                          disabled={!customGoalInput.trim()}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-xl text-xs font-semibold flex items-center space-x-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Dodaj</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* SEKCJA 2: Pasje i zainteresowania */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/50 backdrop-blur-[20px] border border-white/10 space-y-3.5 shadow-lg">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <div className="w-6 h-6 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                      <Sparkles className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-white">Twoje pasje i zainteresowania</h4>
                      <p className="text-[11px] text-slate-400">Wskaż dziedziny, które Cię pasjonują — AI dobierze trafne przykłady i analogie</p>
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                    selectedInterests.length >= 1
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  }`}>
                    {selectedInterests.length >= 1 ? `Wybrano: ${selectedInterests.length}` : 'Wymagane min. 1'}
                  </span>
                </div>

                {/* Szybkie pigułki z popularnych zainteresowań */}
                <div className="flex flex-wrap gap-1.5">
                  {POPULAR_INTERESTS.map((interest) => {
                    const isSelected = selectedInterests.includes(interest);
                    return (
                      <button
                        key={`step5-int-${interest}`}
                        type="button"
                        onClick={() => toggleInterest(interest)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-indigo-600/60 text-white border-indigo-400 shadow-md font-semibold'
                            : 'bg-slate-900/40 text-slate-300 border-white/10 hover:bg-slate-800/80 hover:text-white'
                        }`}
                      >
                        {interest}
                      </button>
                    );
                  })}
                </div>

                {/* Dodawanie własnego zainteresowania */}
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={customInterestInput}
                    onChange={(e) => setCustomInterestInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddCustomInterest())}
                    placeholder="Wpisz inną pasję (np. Astronomia, Architektura, Szachy)..."
                    className="flex-1 px-3.5 py-2 bg-slate-950/70 border border-white/10 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomInterest}
                    disabled={!customInterestInput.trim()}
                    className="px-3.5 py-2 bg-indigo-600/50 hover:bg-indigo-600/70 disabled:opacity-40 text-white rounded-xl text-xs font-semibold flex items-center gap-1 transition-all backdrop-blur-[20px] border border-indigo-400/40 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Dodaj</span>
                  </button>
                </div>

                {/* Lista wybranych zainteresowań */}
                {selectedInterests.length > 0 && (
                  <div className="pt-2 border-t border-white/5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] text-slate-400 font-medium mr-1">Wybrane ({selectedInterests.length}):</span>
                    {selectedInterests.map((item) => (
                      <span
                        key={`step5-sel-${item}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-xs font-medium"
                      >
                        <span>{item}</span>
                        <button
                          type="button"
                          onClick={() => toggleInterest(item)}
                          className="hover:text-rose-400 text-indigo-300 transition-colors p-0.5 ml-0.5 cursor-pointer"
                          title={`Usuń ${item}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Informacja o wymaganiach kroku */}
              {(!selectedGoals.length || !selectedInterests.length) && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-300 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Aby przejść dalej, wybierz co najmniej 1 cel edukacyjny oraz co najmniej 1 pasję / zainteresowanie.</span>
                </div>
              )}
            </div>
          )}

          {/* KROK 5: Jak lubisz, żeby Ci tłumaczono (z realnym trybem 'Automatycznie') */}
          {step === 5 && (
            <div className="space-y-5 animate-fadeIn">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center space-x-2">
                  <Zap className="w-5 h-5 text-indigo-400" />
                  <span>Jak lubisz, żeby Ci tłumaczono?</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Wybierz preferowany styl objaśnień. Tryb "Automatycznie" dopasuje styl zależnie od trudności tematu.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {explanationOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setExplanationPreference(opt.id as any)}
                    className={`p-3.5 rounded-2xl border text-left transition-all ${
                      explanationPreference === opt.id
                        ? 'bg-indigo-600/30 text-white border-indigo-500 ring-2 ring-indigo-500/40 font-semibold'
                        : 'bg-slate-900/40 text-slate-300 border-slate-800 hover:bg-slate-800'
                    }`}
                  >
                    <div className="text-xs font-bold text-white flex items-center justify-between">
                      <span>{opt.label}</span>
                      {opt.id === 'auto' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                          Rekomendowane
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 leading-snug">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* KROK 6: Ostatni etap — Zaawansowane preferencje nauki (Długość, Szczegółowość, Przykłady, Tempo) */}
          {step === 6 && (
            <div className="space-y-5 animate-fadeIn">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center space-x-2">
                  <Settings className="w-5 h-5 text-indigo-400" />
                  <span>Preferencje komunikacji i tempa nauki</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Domyślnie system działa automatycznie, samodzielnie dostosowując parametry.
                </p>
              </div>

              <div className="space-y-4">
                {/* Długość odpowiedzi */}
                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1.5">Długość odpowiedzi</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'auto', label: 'Automatycznie' },
                      { id: 'concise', label: 'Krótka' },
                      { id: 'balanced', label: 'Średnia' },
                      { id: 'comprehensive', label: 'Długa' }
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setResponseLength(item.id as any)}
                        className={`p-2 rounded-xl text-xs font-medium border text-center transition-all ${
                          responseLength === item.id
                            ? 'bg-indigo-600/30 text-indigo-300 border-indigo-500 font-semibold'
                            : 'bg-slate-900/40 text-slate-400 border-slate-800 hover:bg-slate-800'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Głębokość analizy */}
                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1.5">Głębokość analizy</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'auto', label: 'Automatycznie' },
                      { id: 'basic', label: 'Podstawowa' },
                      { id: 'detailed', label: 'Szczegółowa' },
                      { id: 'deep', label: 'Bardzo szczegółowa' }
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setDetailLevel(item.id as any)}
                        className={`p-2 rounded-xl text-xs font-medium border text-center transition-all ${
                          detailLevel === item.id
                            ? 'bg-indigo-600/30 text-indigo-300 border-indigo-500 font-semibold'
                            : 'bg-slate-900/40 text-slate-400 border-slate-800 hover:bg-slate-800'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Liczba przykładów */}
                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1.5">Liczba przykładów</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'auto', label: 'Automatycznie' },
                      { id: 'minimal', label: 'Mało' },
                      { id: 'moderate', label: 'Umiarkowana' },
                      { id: 'abundant', label: 'Dużo' }
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setExampleQuantity(item.id as any)}
                        className={`p-2 rounded-xl text-xs font-medium border text-center transition-all ${
                          exampleQuantity === item.id
                            ? 'bg-indigo-600/30 text-indigo-300 border-indigo-500 font-semibold'
                            : 'bg-slate-900/40 text-slate-400 border-slate-800 hover:bg-slate-800'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Tempo nauki */}
                <div>
                  <label className="text-xs font-semibold text-slate-300 block mb-1.5">Tempo nauki</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'auto', label: 'Automatycznie' },
                      { id: 'calm', label: 'Spokojne' },
                      { id: 'standard', label: 'Standardowe' },
                      { id: 'intensive', label: 'Intensywne' }
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setLearningPace(item.id as any)}
                        className={`p-2 rounded-xl text-xs font-medium border text-center transition-all ${
                          learningPace === item.id
                            ? 'bg-indigo-600/30 text-indigo-300 border-indigo-500 font-semibold'
                            : 'bg-slate-900/40 text-slate-400 border-slate-800 hover:bg-slate-800'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Powiadomienia i rytm nauki */}
                <div className="pt-3 border-t border-subtle grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-2xl bg-slate-900/50 border border-subtle flex items-center justify-between">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <Bell className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Powiadomienia i przypomnienia</span>
                      </div>
                      <div className="text-[10px] text-slate-400">Codzienna powtórka materiału</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNotificationsEnabled(!notificationsEnabled)}
                      className={`w-11 h-6 rounded-full transition-colors relative p-0.5 ${
                        notificationsEnabled ? 'bg-indigo-600' : 'bg-slate-800'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white transition-transform ${
                          notificationsEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-900/50 border border-subtle flex items-center justify-between">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Cel dni w tygodniu</span>
                      </div>
                      <div className="text-[10px] text-slate-400">Rekomendowany rytm systematyczności</div>
                    </div>
                    <div className="flex gap-1">
                      {[3, 5, 7].map((days) => (
                        <button
                          key={days}
                          type="button"
                          onClick={() => setStudyDaysPerWeek(days)}
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-all ${
                            studyDaysPerWeek === days
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-800 text-slate-400 hover:text-white'
                          }`}
                        >
                          {days}d
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* 4. Dolny pływający pasek nawigacji w kapsułkach z efektem translucyt blur */}
      <div className="flex items-center justify-between w-full max-w-2xl shrink-0">
        {step > 1 ? (
          <button
            type="button"
            onClick={() => {
              soundEffects.play('nav');
              setStep((s) => s - 1);
            }}
            className="flex items-center space-x-1.5 px-5 py-2.5 rounded-full liquid-glass-button text-xs font-semibold text-slate-200 hover:text-white transition-all shadow-lg cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Wstecz</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              soundEffects.play('nav');
              setViewMode('choice');
            }}
            className="px-5 py-2.5 rounded-full liquid-glass-button text-xs font-semibold text-slate-200 hover:text-white transition-all shadow-lg cursor-pointer"
          >
            Wróć do wyboru
          </button>
        )}

        {step < 6 ? (
          <button
            type="button"
            onClick={() => {
              soundEffects.play('nav');
              setStep((s) => s + 1);
            }}
            disabled={!canGoNext()}
            className="flex items-center space-x-2 px-7 py-2.5 rounded-full bg-indigo-600/50 hover:bg-indigo-600/70 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold transition-colors shadow-xl shadow-indigo-600/25 backdrop-blur-[20px] border border-indigo-400/40 cursor-pointer"
          >
            <span>Dalej</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={handleStartCreation}
            disabled={!canGoNext()}
            className="flex items-center space-x-2 px-8 py-2.5 rounded-full bg-indigo-600/50 hover:bg-indigo-600/70 disabled:opacity-40 text-white text-xs font-bold shadow-xl shadow-indigo-600/25 transition-colors backdrop-blur-[20px] border border-indigo-400/40 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>Rozpocznij korzystanie</span>
          </button>
        )}
      </div>
        </div>
      </div>
    </div>
  );
};
