import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  UserSettings,
  SettingsSection,
  TutorSettings,
  TutorAppearance,
  VoiceSettings,
  PersonalizationPreferences,
  NotificationSettings,
  FontSize,
  ThemeMode,
  ContrastMode,
  UserProgress,
  UserProfile,
  UserAccount,
  UserMemoryItem,
  MemoryCandidate
} from '../../types';
import {
  detectSensitiveMemoryContent,
  getMemoryDisplayContent,
  searchMemories as searchMemoryItems
} from '../../utils/longTermMemoryEngine';
import { aiService } from '../../services/aiService';
import { authService } from '../../services/authService';
import { userCloudSyncService } from '../../services/userCloudSyncService';
import { memoryService } from '../../services/memoryService';
import { preferencesService } from '../../services/preferencesService';
import { voiceService, VoiceOption, OFFICIAL_VOICE_PRESETS } from '../../services/voiceService';
import { notificationService } from '../../services/notificationService';
import { subjectService } from '../../services/subjectService';
import { profileService } from '../../services/profileService';
import { TutorAvatar } from '../tutor/TutorAvatar';
import { UserAvatar } from '../common/UserAvatar';
import { KerykioLogo } from '../common/KerykioLogo';
import { FloatingCapsuleNav, CapsuleNavItem } from '../common/FloatingCapsuleNav';
import { navigationHistory } from '../../services/navigationHistory';
import { parseSettingsSubRoute } from '../../utils/moduleRoutes';
import { useScrollHistoryRestoration } from '../../hooks/useScrollHistoryRestoration';
import { SidebarMenuButton } from '../common/SidebarMenuButton';
import { LiquidGlassSelect, LiquidGlassSelectOption } from '../common/LiquidGlassSelect';
import { PersonalizationLockCard } from '../common/PersonalizationLockCard';
import { ConnectedDevicesPanel } from '../profile/ConnectedDevicesPanel';
import { isNonPersonalizedMode, isProfilePersonalized } from '../../services/modeIsolation';
import { motion, AnimatePresence } from 'framer-motion';
import { soundEffects } from '../../utils/soundEffects';
import { screenReader } from '../../services/screenReaderService';
import { formatDate } from '../../utils/dateUtils';
import { getEducationFieldMeta } from '../../utils/grammarUtils';
import {
  Sliders,
  GraduationCap,
  Volume2,
  Brain,
  ShieldCheck,
  Bell,
  Sun,
  Eye,
  Menu,
  CheckCircle2,
  Trash2,
  Plus,
  Play,
  Square,
  User,
  LogOut,
  LogIn,
  Pencil,
  Check,
  X,
  Search,
  Sparkles,
  Phone,
  Loader2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Lock,
  Clock,
  Moon,
  Monitor,
  Camera
} from 'lucide-react';

interface SettingsViewProps {
  settings: UserSettings;
  onUpdateSettings: (newSettings: Partial<UserSettings>) => void;
  progress: UserProgress;
  profile?: UserProfile;
  isPersonalized?: boolean;
  account?: UserAccount | null;
  onNavigateToProfile?: () => void;
  onNavigateToTutor?: () => void;
  onClearHistory?: () => void;
  onOpenSidebar?: () => void;
  isSidebarOpen?: boolean;
  isMobile?: boolean;
  onOpenAuthModal?: () => void;
  onClose?: () => void;
  onOpenPersonalization?: () => void;
  onOpenExistingAccount?: (tab?: 'recovery' | 'qr', options?: { autoScanQr?: boolean }) => void;
  requestedSection?: SettingsSection;
  requestedSectionVersion?: number;
  onConsumeRequestedSection?: () => void;
}

const MEMORY_CATEGORY_OPTIONS: ReadonlyArray<LiquidGlassSelectOption> = [
  { value: 'goals', label: 'Cele edukacyjne' },
  { value: 'difficulty', label: 'Trudności i bariery' },
  { value: 'education', label: 'Edukacja i klasa' },
  { value: 'learning_style', label: 'Styl nauki' },
  { value: 'interests', label: 'Zainteresowania' },
  { value: 'strength', label: 'Mocne strony' },
  { value: 'learning_pace', label: 'Tempo nauki' },
  { value: 'mistake_pattern', label: 'Wzorce błędów' },
  { value: 'preference', label: 'Preferencje' },
  { value: 'basic_info', label: 'Podstawowe dane' },
  { value: 'knowledge', label: 'Poziom wiedzy' },
  { value: 'communication', label: 'Styl komunikacji' },
];

const DEFAULT_TUTOR_SETTINGS: TutorSettings = {
  tutorName: 'Maya',
  subject: '',
  subjects: [],
  customSubject: '',
  learningGoal: '',
  knowledgeLevel: 'auto',
  teachingStyle: 'auto',
  errorCategorization: 'auto',
  learningPace: 'auto',
  questioningMethod: 'guiding_socratic',
  difficultyLevel: 'auto',
  examplesCount: 'moderate',
  errorCorrectionMethod: 'auto',
  interactiveMode: 'explanation_and_exercise',
  conversationEngine: 'kerykio',
  autoAdaptation: true
};

const DEFAULT_TUTOR_APPEARANCE: TutorAppearance = {
  gender: 'female',
  faceShape: 'oval',
  skinTone: 'warm',
  eyeShape: 'classic',
  eyeColor: 'blue',
  eyebrowStyle: 'natural',
  mouthShape: 'natural',
  hairStyle: 'long',
  hairColor: 'dark',
  clothing: 'hoodie',
  clothingColor: 'indigo',
  glasses: 'none',
  headset: 'none'
};

const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  provider: 'elevenlabs',
  presetId: 'female-01',
  voiceId: 'female-01',
  gender: 'female',
  language: 'pl-PL',
  speed: 1.0,
  pitch: 1.0,
  volume: 1.0,
  autoPlay: true
};

const DEFAULT_PERSONALIZATION: PersonalizationPreferences = {
  preferredName: '',
  language: 'pl',
  educationLevel: 'auto',
  interests: [],
  subjects: [],
  goals: [],
  explanationMethod: 'auto',
  responseLength: 'balanced',
  detailLevel: 'balanced',
  exampleQuantity: 'moderate',
  exampleFocus: 'practical',
  learningPace: 'auto',
  stepByStepPreference: true,
  checkQuestionFrequency: 'frequent',
  difficultyLevel: 'auto',
  autoAdaptation: true
};

const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  enabled: true,
  dailyStudy: true,
  learningReminders: true,
  reviewsReminders: true,
  goalReminders: true,
  goalDeadlineApproaching: true,
  soundEffects: true,
  preferredHoursStart: '08:00',
  preferredHoursEnd: '20:00',
  studyDaysPerWeek: 5,
  streakReminders: false,
  reminderTime: '18:00'
};

const AnimatedTrashIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={`${className} overflow-visible`}
    aria-hidden="true"
  >
    <g className="transition-transform duration-200 ease-out origin-[5px_6px] group-hover/trash:-translate-y-0.5 group-hover/trash:-rotate-12">
      <path d="M3 6h18" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    </g>
    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
    <line x1="10" x2="10" y1="11" y2="17" />
    <line x1="14" x2="14" y1="11" y2="17" />
  </svg>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  progress: _progress,
  profile,
  isPersonalized,
  account,
  onNavigateToProfile,
  onNavigateToTutor,
  onClearHistory,
  onOpenSidebar,
  isSidebarOpen: _isSidebarOpen,
  isMobile: _isMobile,
  onOpenAuthModal,
  onClose,
  onOpenPersonalization,
  onOpenExistingAccount,
  requestedSection,
  requestedSectionVersion,
  onConsumeRequestedSection
}) => {
  const LOCKED_SECTIONS: SettingsSection[] = ['personalization', 'memory', 'security', 'notifications'];
  const LOCKED_SECTION_LABELS: Partial<Record<SettingsSection, string>> = {
    personalization: 'Personalizacja AI',
    memory: 'Pamięć',
    security: 'Bezpieczeństwo',
    notifications: 'Powiadomienia'
  };
  const isLockedByMode = isPersonalized === false || !isProfilePersonalized(profile) || isNonPersonalizedMode();

  const handleOpenTutor = () => {
    soundEffects.play('pop');
    if (onNavigateToTutor) {
      onNavigateToTutor();
    } else if (onClose) {
      onClose();
    }
  };
  const initialSettingsSnap = navigationHistory.peekCurrentOrLocationSnapshot('settings');
  const [activeSection, setActiveSection] = useState<SettingsSection>(() => {
    const fallback: SettingsSection = isLockedByMode ? 'appearance' : 'personalization';
    if (initialSettingsSnap.tab === 'settings' && initialSettingsSnap.subRoute) {
      return parseSettingsSubRoute(initialSettingsSnap.subRoute, fallback);
    }
    return fallback;
  });
  const prevLockedByModeRef = useRef<boolean>(isLockedByMode);
  const lastAppliedSettingsSigRef = useRef<SettingsSection | null>(null);
  const hasSyncedSettingsInitialRef = useRef(false);
  const settingsRootRef = useRef<HTMLDivElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!requestedSection) return;
    setActiveSection(requestedSection);
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
    onConsumeRequestedSection?.();
  }, [requestedSection, requestedSectionVersion, onConsumeRequestedSection]);

  useEffect(() => {
    mainScrollRef.current = settingsRootRef.current?.querySelector('main') || null;
  }, []);

  useScrollHistoryRestoration(mainScrollRef, 'settings', {
    routeKey: `${isLockedByMode ? 'locked' : 'unlocked'}:${activeSection}`
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (navigationHistory.isApplyingExternalNavigation()) return;
    if (lastAppliedSettingsSigRef.current !== null) {
      const expected = lastAppliedSettingsSigRef.current;
      lastAppliedSettingsSigRef.current = null;
      if (activeSection === expected) {
        return;
      }
    }
    const mode = !hasSyncedSettingsInitialRef.current ? 'replace' : 'push';
    hasSyncedSettingsInitialRef.current = true;
    navigationHistory.syncModuleRoute(
      'settings',
      { subRoute: activeSection, nestedState: { activeSection } },
      mode
    );
  }, [activeSection]);

  useEffect(() => {
    return navigationHistory.subscribe((snap, meta) => {
      if (snap.tab !== 'settings') return;
      if (meta.source !== 'popstate' && meta.source !== 'hashchange' && meta.source !== 'init') return;
      const fallback: SettingsSection = isLockedByMode ? 'appearance' : 'personalization';
      const target = parseSettingsSubRoute(snap.subRoute, fallback);
      lastAppliedSettingsSigRef.current = target;
      setActiveSection(target);
    });
  }, [isLockedByMode]);

  useEffect(() => {
    if (!prevLockedByModeRef.current && isLockedByMode && LOCKED_SECTIONS.includes(activeSection)) {
      setActiveSection('appearance');
    } else if (prevLockedByModeRef.current && !isLockedByMode && ['appearance'].includes(activeSection)) {
      setActiveSection('personalization');
    }
    prevLockedByModeRef.current = isLockedByMode;
  }, [isLockedByMode, activeSection]);

  const isCurrentSectionLocked = isLockedByMode && LOCKED_SECTIONS.includes(activeSection);
  const [lastAriaAnnouncement, setLastAriaAnnouncement] = useState<string>('');
  const [apiStatus, setApiStatus] = useState<{ status: string; hasApiKey: boolean; model: string }>({
    status: 'checking',
    hasApiKey: false,
    model: 'gemini-2.5-flash'
  });

  // Głosy i odtwarzanie próbki
  const [availableVoices, setAvailableVoices] = useState<VoiceOption[]>([]);
  const [isPlayingSample, setIsPlayingSample] = useState(false);

  // Pamięć zainicjalizowana bezpośrednio z memoryService
  const [memories, setMemories] = useState<UserMemoryItem[]>(() => memoryService.getMemories());
  const [pendingCandidates, setPendingCandidates] = useState<MemoryCandidate[]>(() =>
    memoryService.getPendingCandidates()
  );
  const [memoryEnabled, setMemoryEnabled] = useState<boolean>(() => memoryService.isEnabled());
  const [autoSaveEnabled, setAutoSaveEnabled] = useState<boolean>(() => memoryService.isAutoSaveEnabled());
  const [newMemoryText, setNewMemoryText] = useState('');
  const [showAdvancedMemoryForm, setShowAdvancedMemoryForm] = useState(false);
  const [newMemoryCategory, setNewMemoryCategory] = useState<UserMemoryItem['category']>('goals');
  const [newMemoryImportance, setNewMemoryImportance] = useState<UserMemoryItem['importance']>('medium');
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState('');
  const [editingCategory, setEditingCategory] = useState<UserMemoryItem['category']>('goals');
  const [memorySearchQuery, setMemorySearchQuery] = useState('');
  const [isMemorySearchOpen, setIsMemorySearchOpen] = useState(false);
  const [expandedMemoryId, setExpandedMemoryId] = useState<string | null>(null);
  const memorySearchInputRef = useRef<HTMLInputElement | null>(null);
  const soundPreviewTimerRef = useRef<number | null>(null);
  const [isTimePickerOpen, setIsTimePickerOpen] = useState(false);
  const timePickerRef = useRef<HTMLDivElement | null>(null);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');

  useEffect(() => {
    return () => {
      if (soundPreviewTimerRef.current !== null) {
        window.clearTimeout(soundPreviewTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (activeSection !== 'accessibility' || settings.screenReaderAnnouncements === false) {
      return;
    }
    const unsubscribe = screenReader.subscribe((payload) => {
      if (settings.screenReaderSpeech || payload.priority === 'assertive') {
        setLastAriaAnnouncement(payload.message);
      }
    });
    return () => unsubscribe();
  }, [activeSection, settings.screenReaderAnnouncements, settings.screenReaderSpeech]);

  useEffect(() => {
    if (!isTimePickerOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (timePickerRef.current && !timePickerRef.current.contains(e.target as Node)) {
        setIsTimePickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isTimePickerOpen]);

  // Stan edycji danych konta (imię, email, telefon)
  const [isEditingAccount, setIsEditingAccount] = useState(false);
  const [editAccountName, setEditAccountName] = useState(account?.name || '');
  const [editAccountEmail, setEditAccountEmail] = useState(account?.email || '');
  const [editAccountPhone, setEditAccountPhone] = useState(account?.phoneNumber || '');
  const [isSavingAccount, setIsSavingAccount] = useState(false);
  const [accountFeedback, setAccountFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (account) {
      setEditAccountName(account.name || '');
      setEditAccountEmail(account.email || '');
      setEditAccountPhone(account.phoneNumber || '');
    }
  }, [account]);

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedByMode) return;
    setIsSavingAccount(true);
    setAccountFeedback(null);
    try {
      await authService.updateAccount({
        name: editAccountName.trim(),
        email: editAccountEmail.trim(),
        phoneNumber: editAccountPhone.trim()
      });
      setAccountFeedback({ type: 'success', message: 'Dane konta zostały pomyślnie zaktualizowane i zapisane w chmurze.' });
      setIsEditingAccount(false);
    } catch (err: any) {
      setAccountFeedback({ type: 'error', message: err?.message || 'Nie udało się zaktualizować danych konta.' });
    } finally {
      setIsSavingAccount(false);
    }
  };

  // Synchronizacja preferencji nauki z preferencesService i profileService
  const [userPrefs, setUserPrefs] = useState(() => preferencesService.getPreferences());
  useEffect(() => {
    return preferencesService.subscribe((p) => {
      setUserPrefs(p);
    });
  }, []);

  // Aktywne ustawienia z fallbackami
  const currentTutor = settings.tutorSettings || DEFAULT_TUTOR_SETTINGS;
  const currentAppearance = settings.tutorAppearance || DEFAULT_TUTOR_APPEARANCE;
  const currentVoice = settings.voiceSettings || DEFAULT_VOICE_SETTINGS;
  const currentPersonalization: PersonalizationPreferences = {
    ...DEFAULT_PERSONALIZATION,
    ...(profile ? {
      preferredName: profile.preferredName || '',
      educationLevel: profile.educationLevel || 'auto',
      interests: profile.interests || [],
      subjects: profile.subjects || [],
      goals: profile.goals || [],
      explanationMethod: (profile.explanationPreference as any) || 'auto',
      responseLength: (profile.responseLength as any) || 'balanced',
      responseLengthMode: profile.responseLengthMode || userPrefs.responseLengthMode || 'automatic',
      responseLengthValue: profile.responseLengthValue || userPrefs.responseLengthValue || 'balanced',
      detailLevel: (profile.detailLevel as any) || 'auto',
      detailLevelMode: profile.detailLevelMode || userPrefs.detailLevelMode || 'automatic',
      detailLevelValue: profile.detailLevelValue || userPrefs.detailLevelValue || 'detailed',
      exampleQuantity: (profile.examplesCount as any) || (userPrefs.examplesCount as any) || 'auto',
      exampleQuantityMode: profile.examplesCountMode || userPrefs.examplesCountMode || 'automatic',
      exampleQuantityValue: profile.examplesCountValue || userPrefs.examplesCountValue || 'moderate',
      learningPace: profile.learningPace || userPrefs.learningPace || 'auto',
      learningPaceMode: profile.learningPaceMode || userPrefs.learningPaceMode || 'automatic',
      learningPaceValue: profile.learningPaceValue || userPrefs.learningPaceValue || 'standard'
    } : {}),
    ...(userPrefs ? {
      responseLength: (userPrefs.responseLength as any) || 'auto',
      responseLengthMode: userPrefs.responseLengthMode || 'automatic',
      responseLengthValue: userPrefs.responseLengthValue || 'balanced',
      detailLevel: (userPrefs.detailLevel as any) || 'auto',
      detailLevelMode: userPrefs.detailLevelMode || 'automatic',
      detailLevelValue: userPrefs.detailLevelValue || 'detailed',
      exampleQuantity: (userPrefs.examplesCount as any) || 'auto',
      exampleQuantityMode: userPrefs.examplesCountMode || 'automatic',
      exampleQuantityValue: userPrefs.examplesCountValue || 'moderate',
      learningPace: userPrefs.learningPace || 'auto',
      learningPaceMode: userPrefs.learningPaceMode || 'automatic',
      learningPaceValue: userPrefs.learningPaceValue || 'standard'
    } : {}),
    ...(settings.personalizationPreferences || {})
  };
  const currentNotifications = settings.notificationSettings || DEFAULT_NOTIFICATIONS;

  // Wczytywanie głosów, nasłuchiwanie odtwarzania, synchronizacja pamięci i automatyczne odświeżanie statusu bramy API
  useEffect(() => {
    let isMounted = true;
    const refreshApiHealth = () => {
      aiService.checkApiHealth().then((status) => {
        if (isMounted) setApiStatus(status);
      });
    };

    refreshApiHealth();
    window.addEventListener('online', refreshApiHealth);
    window.addEventListener('focus', refreshApiHealth);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshApiHealth();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    voiceService.getAvailableVoices().then((voices) => {
      if (isMounted) setAvailableVoices(voices);
    });

    const unsubSpeaking = voiceService.subscribeSpeaking((speaking) => {
      if (!speaking && isMounted) {
        setIsPlayingSample(false);
      }
    });

    const unsubMemory = memoryService.subscribe(() => {
      if (!isMounted) return;
      setMemories(memoryService.getMemories());
      setPendingCandidates(memoryService.getPendingCandidates());
      setMemoryEnabled(memoryService.isEnabled());
      setAutoSaveEnabled(memoryService.isAutoSaveEnabled());
    });

    return () => {
      isMounted = false;
      window.removeEventListener('online', refreshApiHealth);
      window.removeEventListener('focus', refreshApiHealth);
      document.removeEventListener('visibilitychange', handleVisibility);
      unsubSpeaking();
      unsubMemory();
    };
  }, []);

  // Automatyczna regeneracja statusu bramy, gdy połączenie wraca po chwilowej niedostępności
  useEffect(() => {
    aiService.checkApiHealth().then(setApiStatus);
  }, [activeSection]);

  useEffect(() => {
    const isOnline = apiStatus.status === 'ok' || apiStatus.status === 'online';
    if (isOnline) return;
    const pollTimer = window.setInterval(() => {
      aiService.checkApiHealth().then(setApiStatus);
    }, 5000);
    return () => window.clearInterval(pollTimer);
  }, [apiStatus.status]);

  // Zarządzanie dźwiękami FX
  const [soundFxEnabled, setSoundFxEnabled] = useState(() => soundEffects.isEnabled());
  const [soundFxVolume, setSoundFxVolume] = useState(() => soundEffects.getVolume());

  useEffect(() => {
    return soundEffects.subscribe((enabled?: boolean, vol?: number) => {
      if (enabled !== undefined) setSoundFxEnabled(enabled);
      if (vol !== undefined) setSoundFxVolume(vol);
    });
  }, []);

  const refreshMemories = () => {
    setMemories(memoryService.getMemories());
    setPendingCandidates(memoryService.getPendingCandidates());
  };

  const handleUpdateTutor = (patch: Partial<TutorSettings>) => {
    if (isLockedByMode) return;
    const updated = { ...currentTutor, ...patch };
    onUpdateSettings({ tutorSettings: updated });

    const profilePatch: Partial<UserProfile> = {
      tutorSettings: updated
    };
    if (patch.subjects !== undefined) {
      profilePatch.subjects = patch.subjects;
      profilePatch.leadingSubjects = patch.subjects;
      profilePatch.mainSubject = patch.subjects[0] || '';
      profilePatch.additionalSubjects = patch.subjects.slice(1);
    }
    if (patch.learningGoals !== undefined || patch.learningGoal !== undefined) {
      const activeGoals = patch.learningGoals || (patch.learningGoal ? [patch.learningGoal] : []);
      if (activeGoals.length > 0) {
        profilePatch.goals = activeGoals;
        profilePatch.currentLearningPriority = activeGoals[0];
      }
    }
    profileService.updateProfile(profilePatch);
  };

  const handleUpdateAppearance = (patch: Partial<TutorAppearance>) => {
    const updated = { ...currentAppearance, ...patch };
    onUpdateSettings({ tutorAppearance: updated });
  };

  const handleUpdateVoice = (patch: Partial<VoiceSettings>) => {
    const updated = { ...currentVoice, ...patch };
    voiceService.updateSettings(patch);
    onUpdateSettings({ voiceSettings: updated });
  };

  const handleUpdatePersonalization = (patch: Partial<PersonalizationPreferences>) => {
    if (isLockedByMode) return;
    const updated = { ...currentPersonalization, ...patch };
    onUpdateSettings({ personalizationPreferences: updated });
    const prefsPatch: any = {};
    if (patch.responseLength !== undefined) prefsPatch.responseLength = patch.responseLength;
    if (patch.responseLengthMode !== undefined) prefsPatch.responseLengthMode = patch.responseLengthMode;
    if (patch.responseLengthValue !== undefined) prefsPatch.responseLengthValue = patch.responseLengthValue;

    if (patch.detailLevel !== undefined) prefsPatch.detailLevel = patch.detailLevel;
    if (patch.detailLevelMode !== undefined) prefsPatch.detailLevelMode = patch.detailLevelMode;
    if (patch.analysisDepthMode !== undefined) prefsPatch.analysisDepthMode = patch.analysisDepthMode;
    if (patch.detailLevelValue !== undefined) prefsPatch.detailLevelValue = patch.detailLevelValue;

    if (patch.exampleQuantity !== undefined) prefsPatch.examplesCount = patch.exampleQuantity;
    if (patch.exampleQuantityMode !== undefined) prefsPatch.examplesCountMode = patch.exampleQuantityMode;
    if (patch.exampleCountMode !== undefined) prefsPatch.exampleCountMode = patch.exampleCountMode;
    if (patch.exampleQuantityValue !== undefined) prefsPatch.examplesCountValue = patch.exampleQuantityValue;

    if (patch.learningPace !== undefined) prefsPatch.learningPace = patch.learningPace;
    if (patch.learningPaceMode !== undefined) prefsPatch.learningPaceMode = patch.learningPaceMode;
    if (patch.learningPaceValue !== undefined) prefsPatch.learningPaceValue = patch.learningPaceValue;

    if (Object.keys(prefsPatch).length > 0) {
      preferencesService.updatePreferences(prefsPatch);
    }

    const profilePatch: Partial<UserProfile> = {};
    if (patch.explanationMethod !== undefined) profilePatch.explanationPreference = patch.explanationMethod as any;
    if (patch.responseLength !== undefined) profilePatch.responseLength = patch.responseLength as any;
    if (patch.responseLengthMode !== undefined) profilePatch.responseLengthMode = patch.responseLengthMode;
    if (patch.responseLengthValue !== undefined) profilePatch.responseLengthValue = patch.responseLengthValue;
    if (patch.detailLevel !== undefined) profilePatch.detailLevel = patch.detailLevel as any;
    if (patch.detailLevelMode !== undefined) profilePatch.detailLevelMode = patch.detailLevelMode;
    if (patch.detailLevelValue !== undefined) profilePatch.detailLevelValue = patch.detailLevelValue;
    if (patch.exampleQuantity !== undefined) profilePatch.examplesCount = patch.exampleQuantity;
    if (patch.exampleQuantityMode !== undefined) profilePatch.examplesCountMode = patch.exampleQuantityMode;
    if (patch.exampleQuantityValue !== undefined) profilePatch.examplesCountValue = patch.exampleQuantityValue;
    if (patch.learningPace !== undefined) profilePatch.learningPace = patch.learningPace;
    if (patch.learningPaceMode !== undefined) profilePatch.learningPaceMode = patch.learningPaceMode;
    if (patch.learningPaceValue !== undefined) profilePatch.learningPaceValue = patch.learningPaceValue;

    if (Object.keys(profilePatch).length > 0) {
      profileService.updateProfile(profilePatch);
    }
  };

  const handleUpdateNotifications = (patch: Partial<NotificationSettings>) => {
    const updated = { ...currentNotifications, ...patch };
    onUpdateSettings({ notificationSettings: updated });
  };

  const handleToggleMemory = (enabled: boolean) => {
    memoryService.setEnabled(enabled);
    setMemoryEnabled(enabled);
    refreshMemories();
  };

  const handleToggleAutoSave = (enabled: boolean) => {
    memoryService.setAutoSaveEnabled(enabled);
    setAutoSaveEnabled(enabled);
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMemoryText.trim();
    if (!trimmed) return;
    if (detectSensitiveMemoryContent(trimmed).sensitive) {
      showSettingsNotice(
        'Ze względów bezpieczeństwa nie zapisujemy wrażliwych danych (haseł, tokenów, PESEL ani danych medycznych/finansowych) w Pamięci AI.'
      );
      return;
    }

    if (!showAdvancedMemoryForm) {
      // Prosty tryb dodawania: próba wykrycia wzorca intencji lub domyślny zapis
      const intentItem = await memoryService.detectAndSaveMemoryIntent(trimmed, 'manual');
      if (!intentItem) {
        await memoryService.addMemory('preference', trimmed, 'user_specified', 'medium', 'manual');
      }
    } else {
      // Tryb zaawansowany z określoną kategorią i priorytetem
      await memoryService.addMemory(newMemoryCategory, trimmed, 'user_specified', newMemoryImportance, 'manual');
    }
    setNewMemoryText('');
    refreshMemories();
  };

  const handleStartEditMemory = (m: UserMemoryItem) => {
    setEditingMemoryId(m.id);
    setEditingContent(getMemoryDisplayContent(m));
    setEditingCategory(m.category);
  };

  const handleSaveEditMemory = async (id: string) => {
    const trimmed = editingContent.trim();
    if (!trimmed) return;
    if (detectSensitiveMemoryContent(trimmed).sensitive) {
      showSettingsNotice(
        'Ze względów bezpieczeństwa nie zapisujemy wrażliwych danych (haseł, tokenów, PESEL ani danych medycznych/finansowych) w Pamięci AI.'
      );
      return;
    }
    await memoryService.updateMemory(id, trimmed, editingCategory);
    setEditingMemoryId(null);
    refreshMemories();
  };

  const handleCancelEditMemory = () => {
    setEditingMemoryId(null);
  };

  const handleDeleteMemory = async (id: string) => {
    await memoryService.deleteMemory(id);
    refreshMemories();
  };

  const [settingsActionConfirm, setSettingsActionConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [settingsStatusNotice, setSettingsStatusNotice] = useState<string | null>(null);

  const showSettingsNotice = (msg: string) => {
    setSettingsStatusNotice(msg);
    window.setTimeout(() => {
      setSettingsStatusNotice((prev) => (prev === msg ? null : prev));
    }, 3600);
  };

  const handleClearAllMemories = () => {
    setSettingsActionConfirm({
      title: 'Usunąć wszystkie zapamiętane informacje?',
      description: 'Wszystkie wpisy pamięci długoterminowej przypisane do bieżącego konta zostaną trwale usunięte. Tej operacji nie można cofnąć.',
      confirmLabel: 'Usuń pamięć',
      onConfirm: async () => {
        await memoryService.clearAll();
        refreshMemories();
        showSettingsNotice('Wszystkie zapamiętane informacje zostały usunięte.');
      }
    });
  };

  const handleClearCache = () => {
    setSettingsActionConfirm({
      title: 'Wyczyścić pamięć podręczną (cache)?',
      description: 'Usunie wyłącznie tymczasowe zasoby Cache Storage w przeglądarce. Nie usuwa profilu, postępów nauki, pamięci faktów ani historii rozmów.',
      confirmLabel: 'Wyczyść cache',
      onConfirm: async () => {
        try {
          if ('caches' in window) {
            const names = await caches.keys();
            await Promise.all(names.map((n) => caches.delete(n)));
          }
          showSettingsNotice('Pamięć podręczna (cache) została pomyślnie wyczyszczona.');
        } catch {
          showSettingsNotice('Pamięć podręczna została wyczyszczona.');
        }
      }
    });
  };

  const handleClearLocalData = () => {
    setSettingsActionConfirm({
      title: 'Usunąć lokalną historię rozmów?',
      description: 'Usunie lokalnie zapisane sesje czatu i ostatnie tematy bieżącego konta z tego urządzenia (localStorage). Dane zsynchronizowane na serwerze nie zostaną usunięte i można je odtworzyć przez User ID.',
      confirmLabel: 'Usuń historię',
      onConfirm: () => {
        if (onClearHistory) onClearHistory();
        try {
          const activeAcc = authService.getCurrentAccount();
          const scopedPrefix = activeAcc && !activeAcc.isGuest ? `kerykio_user_${activeAcc.id}_` : 'kerykio_guest_';
          localStorage.removeItem(`${scopedPrefix}chat_sessions_v3`);
          localStorage.removeItem(`${scopedPrefix}recent_topics_v3`);
        } catch {}
        showSettingsNotice('Lokalna historia rozmów została pomyślnie wyczyszczona.');
      }
    });
  };

  const handleClearCloudData = () => {
    setSettingsActionConfirm({
      title: 'Zresetować dane edukacyjne na serwerze?',
      description: 'Zapisane po stronie serwera i w lokalnej pamięci dane edukacyjne bieżącego konta (profil edukacyjny, konwersacje, fiszki, quizy, plany nauki, cele, pamięć, historia i statystyki) zostaną trwale zresetowane. Konto użytkownika i możliwość ponownego logowania pozostaną zachowane.',
      confirmLabel: 'Zresetuj dane',
      onConfirm: async () => {
        try {
          // Autoryzowany reset po stronie serwera (POST /api/user/data/clear) i synchronizacja czystego stanu
          await userCloudSyncService.resetAccountEducationalData();
          refreshMemories();
          setSelectedCategoryFilter('all');
          showSettingsNotice('Dane edukacyjne na serwerze zostały pomyślnie zresetowane.');
        } catch (err: any) {
          showSettingsNotice(err?.message || 'Nie udało się zresetować danych na serwerze. Spróbuj ponownie.');
        }
      }
    });
  };

  const handleMasterResetApp = () => {
    setSettingsActionConfirm({
      title: 'Usunąć konto oraz wszystkie dane chmurowe i lokalne?',
      description: 'Ta operacja jest całkowicie nieodwracalna: trwale usunie Twoje konto użytkownika z systemu, wszystkie dane w chmurze (profil, pamięć, konwersacje, fiszki, quizy, plany, postęp i statystyki), unieważni wszystkie sesje oraz wyczyści lokalne dane konta z tego urządzenia.',
      confirmLabel: 'Usuń konto i wszystkie dane',
      onConfirm: async () => {
        try {
          await authService.deleteAccount();
          if (typeof window !== 'undefined') {
            window.location.replace(window.location.pathname || '/');
          }
        } catch (err: any) {
          showSettingsNotice(
            err?.message || 'Nie udało się usunąć konta na serwerze. Konto i sesja nie zostały zamknięte — spróbuj ponownie.'
          );
        }
      }
    });
  };

  const [playingPresetId, setPlayingPresetId] = useState<string | null>(() => voiceService.getActivePreviewVoiceId());
  const [customLeadingSubjectInput, setCustomLeadingSubjectInput] = useState('');
  const [customProgramSubjectInput, setCustomProgramSubjectInput] = useState('');
  const [customGoalInput, setCustomGoalInput] = useState('');

  useEffect(() => {
    const unsub = voiceService.subscribeSample((pId) => {
      setPlayingPresetId(pId);
    });
    return () => {
      unsub();
      voiceService.stopSample();
    };
  }, []);

  useEffect(() => {
    voiceService.stopSample();
  }, [activeSection]);

  const handlePlayVoiceSample = () => {
    if (playingPresetId) {
      voiceService.stopSample();
      setPlayingPresetId(null);
    } else {
      const activeId = currentVoice.presetId || currentVoice.voiceId || 'female-01';
      voiceService.playSample(activeId).catch(() => {});
    }
  };

  const handlePlayPresetSample = (presetId: string) => {
    if (playingPresetId === presetId) {
      voiceService.stopSample();
      setPlayingPresetId(null);
    } else {
      voiceService.playSample(presetId).catch(() => {});
    }
  };

  const capsuleNavItems: CapsuleNavItem<SettingsSection>[] = [
    {
      id: 'personalization',
      label: 'Personalizacja',
      color: 'purple',
      icon: (isActive, isHovered) => (
        <motion.div animate={isHovered && !isActive ? { scale: 1.25, rotate: 15 } : { scale: 1, rotate: 0 }}>
          <Sparkles className="w-4 h-4 text-purple-400" />
        </motion.div>
      )
    },
    {
      id: 'memory',
      label: 'Pamięć',
      color: 'cyan',
      icon: (isActive, isHovered) => (
        <motion.div animate={isHovered && !isActive ? { scale: 1.2, rotate: [-8, 8, 0] } : { scale: 1, rotate: 0 }}>
          <Brain className="w-4 h-4 text-cyan-400" />
        </motion.div>
      ),
      badge: isLockedByMode ? undefined : `${memories.length}`
    },
    {
      id: 'security',
      label: 'Bezpieczeństwo',
      color: 'emerald',
      icon: (isActive, isHovered) => (
        <motion.div animate={isHovered && !isActive ? { scale: 1.2, y: -2 } : { scale: 1, y: 0 }}>
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
        </motion.div>
      )
    },
    {
      id: 'notifications',
      label: 'Powiadomienia',
      color: 'amber',
      icon: (isActive, isHovered) => (
        <motion.div animate={isHovered && !isActive ? { rotate: [-15, 15, -10, 10, 0] } : { rotate: 0 }}>
          <Bell className="w-4 h-4 text-amber-400" />
        </motion.div>
      )
    },
    {
      id: 'appearance',
      label: 'Wygląd aplikacji',
      color: 'sky',
      icon: (isActive, isHovered) => (
        <motion.div animate={isHovered && !isActive ? { rotate: 90, scale: 1.2 } : { rotate: 0, scale: 1 }}>
          <Sun className="w-4 h-4 text-amber-300" />
        </motion.div>
      )
    },
    {
      id: 'accessibility',
      label: 'Dostępność',
      color: 'indigo',
      icon: (isActive, isHovered) => (
        <motion.div animate={isHovered && !isActive ? { scale: 1.25 } : { scale: 1 }}>
          <Eye className="w-4 h-4 text-indigo-400" />
        </motion.div>
      )
    }
  ];

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else if (onNavigateToProfile) {
      onNavigateToProfile();
    }
  };

  return (
    <div ref={settingsRootRef} className="flex-1 flex flex-col h-full max-h-full min-h-0 relative overflow-hidden bg-transparent animate-fadeIn">
      {/* Pływające menu nawigacji (floating overlay) — treść przewija się pod spodem z efektem rozmycia */}
      <div className="absolute top-0 inset-x-0 z-30 pointer-events-none px-3 sm:px-6 pt-3 sm:pt-4">
        <div className="flex items-center justify-between gap-2.5 w-full max-w-5xl mx-auto">
          {onOpenSidebar ? (
            <div className="pointer-events-auto shrink-0">
              <SidebarMenuButton onClick={onOpenSidebar} />
            </div>
          ) : (
            <div className="w-8 shrink-0 md:hidden pointer-events-none" />
          )}

          <div className="flex-1 flex items-center justify-center min-w-0">
            <div className="pointer-events-auto max-w-full min-w-0">
              <FloatingCapsuleNav<SettingsSection>
                layoutId="settings-capsule-nav-pill"
                className="mx-auto"
                items={capsuleNavItems}
                activeId={activeSection}
                onChange={(newSection) => {
                  soundEffects.play('click');
                  setActiveSection(newSection);
                }}
              />
            </div>
          </div>

          {onClose ? (
            <button
              type="button"
              onClick={handleClose}
              className="pointer-events-auto w-9 h-9 rounded-full text-slate-300 hover:text-white liquid-glass-button border border-subtle shadow-md transition-colors shrink-0 cursor-pointer flex items-center justify-center"
              title="Zamknij"
              aria-label="Zamknij"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <div className="w-8 shrink-0 md:hidden pointer-events-none" />
          )}
        </div>
      </div>

      {/* Główny obszar przewijania ustawień na pełną wysokość — przewijana treść wchodzi pod pływające menu */}
      <main className="flex-1 w-full h-full min-h-0 overflow-y-auto px-3 sm:px-6 pt-20 sm:pt-24 pb-12 relative z-10">
          {/* Blokada zakładek zależnych od personalizacji — bez zasłaniania górnej nawigacji z-30 i bez renderowania ukrytych danych */}
          {isCurrentSectionLocked ? (
            <div data-tutorial-target="settings-section-body" data-tutorial-section={activeSection} className="w-full min-h-[calc(100vh-11rem)] flex items-center justify-center py-6">
              <div className="w-full flex flex-col items-center gap-4">
                <PersonalizationLockCard
                  title="Niedostępne bez personalizacji"
                  description={`Sekcja ${
                    LOCKED_SECTION_LABELS[activeSection] || 'Ustawienia'
                  } wymaga ukończenia wstępnego procesu personalizacji ucznia w celu odblokowania. Nadal możesz w pełni korzystać z sekcji „Wygląd aplikacji” oraz „Dostępność”.`}
                  ctaLabel="Rozpocznij personalizację"
                  backLabel="Przejdź do Wyglądu aplikacji"
                  onOpenPersonalization={onOpenPersonalization}
                  onBack={() => setActiveSection('appearance')}
                  className="w-full max-w-md"
                />
                {activeSection === 'security' && onOpenExistingAccount && (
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
          ) : (
          <div data-tutorial-target="settings-section-body" data-tutorial-section={activeSection} className="max-w-3xl mx-auto space-y-6 pb-12 transition-all settings-typography">
            {/* ========================================================
                1. PERSONALIZACJA
               ======================================================== */}
            {activeSection === 'personalization' && (
              <div className="space-y-6 animate-fadeIn">
                <div>
                  <h1 className="text-xl font-bold text-white tracking-tight">Personalizacja AI</h1>
                  <p className="text-xs text-slate-300 mt-1">
                    Skonfiguruj swój profil poznawczy. Kerykio Learn uczy się Twojego sposobu myślenia i dostosowuje styl wyjaśnień.
                  </p>
                </div>

                {/* Kompaktowa kapsułka podglądu profilu użytkownika */}
                {(() => {
                  const studentName = isLockedByMode
                    ? 'Użytkownik tymczasowy'
                    : (profile?.preferredName?.trim() || account?.name?.trim() || 'Uczeń');
                  const fieldLabel = profile?.schoolField
                    ? (profile.schoolField.toLowerCase().includes('informatyka') ? 'IT' : profile.schoolField)
                    : 'Profil ogólny';
                  const gradeLabel = profile?.schoolGrade || profile?.grade || 'Nie określono klasy';
                  const ageLabel = profile?.age ? `${profile.age} lat` : 'Wiek niepodany';
                  const rawDate = account?.createdAt || (profile as any)?.createdAt;
                  const creationDateText = rawDate
                    ? formatDate(rawDate, { day: 'numeric', month: 'short', year: 'numeric' })
                    : 'Bieżąca sesja';

                  return (
                    <div className="settings-section-card settings-capsule-card px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg rounded-3xl sm:rounded-full">
                      <div className="flex items-center space-x-3.5 min-w-0">
                        <UserAvatar
                          src={profile?.avatarUrl || account?.avatarUrl}
                          name={studentName}
                          size="md"
                        />
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm font-bold text-white tracking-tight">
                              Witam, {studentName}
                            </h3>
                            <span className="text-[11px] text-slate-400 font-normal">•</span>
                            <span className="text-[11px] text-slate-300 font-normal">
                              Utworzono: <strong className="text-slate-200 font-medium">{creationDateText}</strong>
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-slate-300">
                            <span className="font-medium text-slate-200">{fieldLabel}</span>
                            <span className="text-slate-500">•</span>
                            <span>{gradeLabel}</span>
                            <span className="text-slate-500">•</span>
                            <span>{ageLabel}</span>
                          </div>
                        </div>
                      </div>

                      {onNavigateToProfile && (
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('pop');
                            onNavigateToProfile();
                          }}
                          className="px-4 py-2 rounded-full settings-capsule-btn bg-indigo-500/25 hover:bg-indigo-500/40 text-indigo-100 border border-indigo-400/40 text-xs font-semibold flex items-center space-x-1.5 cursor-pointer shadow-sm shrink-0 self-start sm:self-center"
                          aria-label="Edytuj profil"
                        >
                          <Pencil className="w-3.5 h-3.5 text-indigo-300" />
                          <span>Edytuj profil</span>
                        </button>
                      )}
                    </div>
                  );
                })()}

                {/* Wskazówka o ustawieniach Tutora Maya */}
                <div className="settings-section-card settings-capsule-card px-5 sm:px-6 py-4 border-indigo-400/30 flex items-center justify-between gap-3 shadow-md rounded-3xl sm:rounded-full">
                  <div className="flex items-center space-x-3">
                    <div className="w-9 h-9 rounded-2xl smoked-liquid-glass bg-indigo-500/25 border border-indigo-400/40 flex items-center justify-center text-indigo-300 shrink-0">
                      <GraduationCap className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-white">Ustawienia Tutora AI Maya i profilu głosu</p>
                      <p className="text-[11px] text-slate-300">Dostępne bezpośrednio w widoku Tutora (ikona zębatki ⚙️ w prawym górnym rogu).</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenTutor}
                    className="px-4 py-2 rounded-full settings-capsule-btn bg-indigo-500/25 hover:bg-indigo-500/40 text-indigo-100 border border-indigo-400/40 text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    Otwórz Tutora
                  </button>
                </div>

                {/* Metoda wyjaśnień */}
                <div className="settings-section-card p-6 space-y-4 shadow-lg">
                  <h3 className="text-sm font-bold text-white">Preferowana metoda wyjaśnień</h3>
                  <div className="flex flex-col gap-2.5" role="radiogroup" aria-label="Preferowana metoda wyjaśnień">
                    {[
                      { id: 'auto', label: 'Automatyczna adaptacja (Zalecane)', desc: 'AI analizuje reakcję i dobiera metodę' },
                      { id: 'simple', label: 'Prosty język i analogie', desc: 'Wyjaśnienia z życia codziennego bez zbędnego żargonu' },
                      { id: 'step_by_step', label: 'Krok po kroku z dowodem', desc: 'Podział trudnych problemów na mikro-kroki' },
                      { id: 'detailed', label: 'Głębokie definicje akademickie', desc: 'Rygorystyczne ujęcie teoretyczne' },
                      { id: 'socratic', label: 'Metoda sokratejska', desc: 'Pytania naprowadzające zamiast gotowych odpowiedzi' }
                    ].map((opt) => {
                      const isSelected = currentPersonalization.explanationMethod === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => {
                            soundEffects.play('pop');
                            handleUpdatePersonalization({ explanationMethod: opt.id as any });
                          }}
                          className={`w-full text-left px-5 py-3 rounded-3xl sm:rounded-full border settings-capsule-pill flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-3 cursor-pointer ${
                            isSelected
                              ? 'option-selected-saturated font-bold text-white shadow-md ring-1 ring-indigo-400/60'
                              : 'smoked-liquid-glass border-white/12 text-slate-200 hover:border-white/25 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center space-x-2.5 min-w-0">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${isSelected ? 'bg-indigo-300' : 'bg-white/20'}`} />
                            <span className="text-xs font-bold truncate">{opt.label}</span>
                          </div>
                          <div className="flex items-center space-x-2 shrink-0">
                            <span className={`text-[11px] truncate ${isSelected ? 'text-indigo-100/90' : 'text-slate-400'}`}>
                              {opt.desc}
                            </span>
                            {isSelected && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 text-white font-bold shrink-0">
                                ✓ Wybrano
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4 Zunifikowane Wymiary Preferencji Nauki (Pojedyncze źródło prawdy: preferencesService) */}
                <div className="settings-section-card p-6 space-y-5 shadow-lg">
                  <div>
                    <h3 className="text-sm font-bold text-white">Zunifikowane parametry stylu odpowiedzi i tempa</h3>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      Ustawienia te obowiązują we wszystkich modułach: Czacie, sesjach Live z Tutorem oraz Quizach.
                    </p>
                  </div>

                  {(() => {
                    const isResponseLengthAuto =
                      currentPersonalization.responseLengthMode === 'automatic' ||
                      currentPersonalization.responseLength === 'auto' ||
                      userPrefs.responseLengthMode === 'automatic' ||
                      userPrefs.responseLength === 'auto';
                    const activeResponseLengthVal =
                      currentPersonalization.responseLengthValue ||
                      (currentPersonalization.responseLength !== 'auto' ? currentPersonalization.responseLength : userPrefs.responseLengthValue || 'balanced');

                    const isDetailLevelAuto =
                      currentPersonalization.detailLevelMode === 'automatic' ||
                      currentPersonalization.analysisDepthMode === 'automatic' ||
                      currentPersonalization.detailLevel === 'auto' ||
                      userPrefs.detailLevelMode === 'automatic' ||
                      userPrefs.detailLevel === 'auto';
                    const activeDetailLevelVal =
                      currentPersonalization.detailLevelValue ||
                      (currentPersonalization.detailLevel !== 'auto' ? currentPersonalization.detailLevel : userPrefs.detailLevelValue || 'detailed');

                    const isExampleQuantityAuto =
                      currentPersonalization.exampleQuantityMode === 'automatic' ||
                      currentPersonalization.exampleCountMode === 'automatic' ||
                      currentPersonalization.exampleQuantity === 'auto' ||
                      userPrefs.examplesCountMode === 'automatic' ||
                      userPrefs.examplesCount === 'auto';
                    const activeExampleQuantityVal =
                      currentPersonalization.exampleQuantityValue ||
                      (currentPersonalization.exampleQuantity !== 'auto' ? currentPersonalization.exampleQuantity : userPrefs.examplesCountValue || 'moderate');

                    const isLearningPaceAuto =
                      currentPersonalization.learningPaceMode === 'automatic' ||
                      currentPersonalization.learningPace === 'auto' ||
                      userPrefs.learningPaceMode === 'automatic' ||
                      userPrefs.learningPace === 'auto';
                    const activeLearningPaceVal =
                      currentPersonalization.learningPaceValue ||
                      (currentPersonalization.learningPace !== 'auto' ? currentPersonalization.learningPace : userPrefs.learningPaceValue || 'standard');

                    return (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* 1. Długość odpowiedzi */}
                        <div className="space-y-3 p-4 rounded-2xl settings-row-tile">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-white flex items-center space-x-1.5">
                              <span>Długość odpowiedzi</span>
                            </label>
                            <div className="flex items-center p-0.5 rounded-full smoked-liquid-glass border border-white/15 text-[11px]">
                              <button
                                type="button"
                                onClick={() => {
                                  soundEffects.play('pop');
                                  handleUpdatePersonalization({
                                    responseLengthMode: 'automatic',
                                    responseLength: 'auto'
                                  });
                                }}
                                className={`px-3 py-1 rounded-full text-[11px] font-medium border transition-all duration-200 cursor-pointer ${
                                  isResponseLengthAuto
                                    ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                                    : 'border-transparent text-slate-300 hover:text-white'
                                }`}
                              >
                                Automatycznie
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  soundEffects.play('pop');
                                  handleUpdatePersonalization({
                                    responseLengthMode: 'manual',
                                    responseLength: activeResponseLengthVal as any,
                                    responseLengthValue: activeResponseLengthVal as any
                                  });
                                }}
                                className={`px-3 py-1 rounded-full text-[11px] font-medium border transition-all duration-200 cursor-pointer ${
                                  !isResponseLengthAuto
                                    ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                                    : 'border-transparent text-slate-300 hover:text-white'
                                }`}
                              >
                                Ręcznie
                              </button>
                            </div>
                          </div>

                          {isResponseLengthAuto ? (
                            <div className="px-3.5 py-2 rounded-2xl smoked-liquid-glass bg-indigo-500/10 border border-indigo-400/25 text-[11px] text-indigo-200 flex items-center space-x-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-indigo-300 flex-shrink-0" />
                              <span>Inteligentny dobór: AI decyduje na podstawie trudności tematu i pytań.</span>
                            </div>
                          ) : (
                            <div className="px-3.5 py-2 rounded-2xl smoked-liquid-glass border border-white/10 text-[11px] text-slate-200 flex items-center space-x-1.5">
                              <span>Ręczny wybór: AI zawsze stosuje wybraną długość odpowiedzi.</span>
                            </div>
                          )}

                          <div
                            className={`grid grid-cols-3 gap-2 transition-all duration-200 ${
                              isResponseLengthAuto
                                ? 'opacity-40 pointer-events-none cursor-not-allowed select-none'
                                : ''
                            }`}
                          >
                            {[
                              { id: 'concise', label: 'Krótka' },
                              { id: 'balanced', label: 'Średnia' },
                              { id: 'comprehensive', label: 'Długa' }
                            ].map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                disabled={isResponseLengthAuto}
                                onClick={() => {
                                  soundEffects.play('click');
                                  handleUpdatePersonalization({
                                    responseLengthMode: 'manual',
                                    responseLength: item.id as any,
                                    responseLengthValue: item.id as any
                                  });
                                }}
                                className={`px-3 py-2 rounded-full border text-xs font-medium text-center settings-capsule-pill cursor-pointer ${
                                  !isResponseLengthAuto && activeResponseLengthVal === item.id
                                    ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                                    : activeResponseLengthVal === item.id
                                      ? 'smoked-liquid-glass text-slate-200 border-white/15'
                                      : 'smoked-liquid-glass border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                                }`}
                              >
                                {item.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* 2. Głębokość analizy */}
                        <div className="space-y-3 p-4 rounded-2xl settings-row-tile">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-white flex items-center space-x-1.5">
                              <span>Głębokość analizy</span>
                            </label>
                            <div className="flex items-center p-0.5 rounded-full smoked-liquid-glass border border-white/15 text-[11px]">
                              <button
                                type="button"
                                onClick={() => {
                                  soundEffects.play('pop');
                                  handleUpdatePersonalization({
                                    detailLevelMode: 'automatic',
                                    analysisDepthMode: 'automatic',
                                    detailLevel: 'auto'
                                  });
                                }}
                                className={`px-3 py-1 rounded-full text-[11px] font-medium border transition-all duration-200 cursor-pointer ${
                                  isDetailLevelAuto
                                    ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                                    : 'border-transparent text-slate-300 hover:text-white'
                                }`}
                              >
                                Automatycznie
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  soundEffects.play('pop');
                                  handleUpdatePersonalization({
                                    detailLevelMode: 'manual',
                                    analysisDepthMode: 'manual',
                                    detailLevel: activeDetailLevelVal as any,
                                    detailLevelValue: activeDetailLevelVal as any
                                  });
                                }}
                                className={`px-3 py-1 rounded-full text-[11px] font-medium border transition-all duration-200 cursor-pointer ${
                                  !isDetailLevelAuto
                                    ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                                    : 'border-transparent text-slate-300 hover:text-white'
                                }`}
                              >
                                Ręcznie
                              </button>
                            </div>
                          </div>

                          {isDetailLevelAuto ? (
                            <div className="px-3.5 py-2 rounded-2xl smoked-liquid-glass bg-indigo-500/10 border border-indigo-400/25 text-[11px] text-indigo-200 flex items-center space-x-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-indigo-300 flex-shrink-0" />
                              <span>Inteligentny dobór: AI dostosowuje poziom analizy do Twojej wiedzy.</span>
                            </div>
                          ) : (
                            <div className="px-3.5 py-2 rounded-2xl smoked-liquid-glass border border-white/10 text-[11px] text-slate-200 flex items-center space-x-1.5">
                              <span>Ręczny wybór: Stała szczegółowość i formalizm definicji.</span>
                            </div>
                          )}

                          <div
                            className={`grid grid-cols-3 gap-2 transition-all duration-200 ${
                              isDetailLevelAuto
                                ? 'opacity-40 pointer-events-none cursor-not-allowed select-none'
                                : ''
                            }`}
                          >
                            {[
                              { id: 'basic', label: 'Podstawowa' },
                              { id: 'detailed', label: 'Szczegółowa' },
                              { id: 'deep', label: 'Bardzo głęboka' }
                            ].map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                disabled={isDetailLevelAuto}
                                onClick={() => {
                                  soundEffects.play('click');
                                  handleUpdatePersonalization({
                                    detailLevelMode: 'manual',
                                    analysisDepthMode: 'manual',
                                    detailLevel: item.id as any,
                                    detailLevelValue: item.id as any
                                  });
                                }}
                                className={`px-3 py-2 rounded-full border text-xs font-medium text-center settings-capsule-pill cursor-pointer ${
                                  !isDetailLevelAuto && activeDetailLevelVal === item.id
                                    ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                                    : activeDetailLevelVal === item.id
                                      ? 'smoked-liquid-glass text-slate-200 border-white/15'
                                      : 'smoked-liquid-glass border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                                }`}
                              >
                                {item.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* 3. Liczba przykładów */}
                        <div className="space-y-3 p-4 rounded-2xl settings-row-tile">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-white flex items-center space-x-1.5">
                              <span>Liczba przykładów</span>
                            </label>
                            <div className="flex items-center p-0.5 rounded-full smoked-liquid-glass border border-white/15 text-[11px]">
                              <button
                                type="button"
                                onClick={() => {
                                  soundEffects.play('pop');
                                  handleUpdatePersonalization({
                                    exampleQuantityMode: 'automatic',
                                    exampleCountMode: 'automatic',
                                    exampleQuantity: 'auto'
                                  });
                                }}
                                className={`px-3 py-1 rounded-full text-[11px] font-medium border transition-all duration-200 cursor-pointer ${
                                  isExampleQuantityAuto
                                    ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                                    : 'border-transparent text-slate-300 hover:text-white'
                                }`}
                              >
                                Automatycznie
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  soundEffects.play('pop');
                                  handleUpdatePersonalization({
                                    exampleQuantityMode: 'manual',
                                    exampleCountMode: 'manual',
                                    exampleQuantity: activeExampleQuantityVal as any,
                                    exampleQuantityValue: activeExampleQuantityVal as any
                                  });
                                }}
                                className={`px-3 py-1 rounded-full text-[11px] font-medium border transition-all duration-200 cursor-pointer ${
                                  !isExampleQuantityAuto
                                    ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                                    : 'border-transparent text-slate-300 hover:text-white'
                                }`}
                              >
                                Ręcznie
                              </button>
                            </div>
                          </div>

                          {isExampleQuantityAuto ? (
                            <div className="px-3.5 py-2 rounded-2xl smoked-liquid-glass bg-indigo-500/10 border border-indigo-400/25 text-[11px] text-indigo-200 flex items-center space-x-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-indigo-300 flex-shrink-0" />
                              <span>Inteligentny dobór: AI tworzy więcej przykładów przy wykrytych trudnościach.</span>
                            </div>
                          ) : (
                            <div className="px-3.5 py-2 rounded-2xl smoked-liquid-glass border border-white/10 text-[11px] text-slate-200 flex items-center space-x-1.5">
                              <span>Ręczny wybór: Stała liczba przykładów przy każdym wyjaśnieniu.</span>
                            </div>
                          )}

                          <div
                            className={`grid grid-cols-3 gap-2 transition-all duration-200 ${
                              isExampleQuantityAuto
                                ? 'opacity-40 pointer-events-none cursor-not-allowed select-none'
                                : ''
                            }`}
                          >
                            {[
                              { id: 'minimal', label: 'Mało' },
                              { id: 'moderate', label: 'Umiarkowana' },
                              { id: 'abundant', label: 'Dużo' }
                            ].map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                disabled={isExampleQuantityAuto}
                                onClick={() => {
                                  soundEffects.play('click');
                                  handleUpdatePersonalization({
                                    exampleQuantityMode: 'manual',
                                    exampleCountMode: 'manual',
                                    exampleQuantity: item.id as any,
                                    exampleQuantityValue: item.id as any
                                  });
                                }}
                                className={`px-3 py-2 rounded-full border text-xs font-medium text-center settings-capsule-pill cursor-pointer ${
                                  !isExampleQuantityAuto && activeExampleQuantityVal === item.id
                                    ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                                    : activeExampleQuantityVal === item.id
                                      ? 'smoked-liquid-glass text-slate-200 border-white/15'
                                      : 'smoked-liquid-glass border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                                }`}
                              >
                                {item.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* 4. Tempo nauki */}
                        <div className="space-y-3 p-4 rounded-2xl settings-row-tile">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-white flex items-center space-x-1.5">
                              <span>Tempo nauki</span>
                            </label>
                            <div className="flex items-center p-0.5 rounded-full smoked-liquid-glass border border-white/15 text-[11px]">
                              <button
                                type="button"
                                onClick={() => {
                                  soundEffects.play('pop');
                                  handleUpdatePersonalization({
                                    learningPaceMode: 'automatic',
                                    learningPace: 'auto'
                                  });
                                }}
                                className={`px-3 py-1 rounded-full text-[11px] font-medium border transition-all duration-200 cursor-pointer ${
                                  isLearningPaceAuto
                                    ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                                    : 'border-transparent text-slate-300 hover:text-white'
                                }`}
                              >
                                Automatycznie
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  soundEffects.play('pop');
                                  handleUpdatePersonalization({
                                    learningPaceMode: 'manual',
                                    learningPace: activeLearningPaceVal as any,
                                    learningPaceValue: activeLearningPaceVal as any
                                  });
                                }}
                                className={`px-3 py-1 rounded-full text-[11px] font-medium border transition-all duration-200 cursor-pointer ${
                                  !isLearningPaceAuto
                                    ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                                    : 'border-transparent text-slate-300 hover:text-white'
                                }`}
                              >
                                Ręcznie
                              </button>
                            </div>
                          </div>

                          {isLearningPaceAuto ? (
                            <div className="px-3.5 py-2 rounded-2xl smoked-liquid-glass bg-indigo-500/10 border border-indigo-400/25 text-[11px] text-indigo-200 flex items-center space-x-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-indigo-300 flex-shrink-0" />
                              <span>Inteligentny dobór: Tempo regulowane celami i wynikami testów.</span>
                            </div>
                          ) : (
                            <div className="px-3.5 py-2 rounded-2xl smoked-liquid-glass border border-white/10 text-[11px] text-slate-200 flex items-center space-x-1.5">
                              <span>Ręczny wybór: Stała dynamika sesji tutora i powtórek.</span>
                            </div>
                          )}

                          <div
                            className={`grid grid-cols-3 gap-2 transition-all duration-200 ${
                              isLearningPaceAuto
                                ? 'opacity-40 pointer-events-none cursor-not-allowed select-none'
                                : ''
                            }`}
                          >
                            {[
                              { id: 'calm', label: 'Spokojne' },
                              { id: 'standard', label: 'Standardowe' },
                              { id: 'intensive', label: 'Intensywne' }
                            ].map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                disabled={isLearningPaceAuto}
                                onClick={() => {
                                  soundEffects.play('click');
                                  handleUpdatePersonalization({
                                    learningPaceMode: 'manual',
                                    learningPace: item.id as any,
                                    learningPaceValue: item.id as any
                                  });
                                }}
                                className={`px-3 py-2 rounded-full border text-xs font-medium text-center settings-capsule-pill cursor-pointer ${
                                  !isLearningPaceAuto && activeLearningPaceVal === item.id
                                    ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                                    : activeLearningPaceVal === item.id
                                      ? 'smoked-liquid-glass text-slate-200 border-white/15'
                                      : 'smoked-liquid-glass border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                                }`}
                              >
                                {item.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Dwie niezależne, pływające kapsułki: Dynamiczna adaptacja i Pytania sprawdzające */}
                <div className="space-y-3">
                  {/* Kapsułka 1: Dynamiczna adaptacja do trudności */}
                  <div className="settings-section-card settings-capsule-card rounded-3xl sm:rounded-full px-5 sm:px-6 py-4 flex items-center justify-between gap-4 shadow-lg">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">Dynamiczna adaptacja do trudności</div>
                      <div className="text-[11px] text-slate-300 mt-0.5">
                        Tutor automatycznie upraszcza język przy zagubieniu i podnosi poprzeczkę przy biegłości.
                      </div>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        role="switch"
                        aria-checked={Boolean(currentPersonalization.autoAdaptation)}
                        checked={currentPersonalization.autoAdaptation}
                        onChange={(e) => {
                          soundEffects.play('click');
                          handleUpdatePersonalization({ autoAdaptation: e.target.checked });
                        }}
                        className="sr-only peer settings-switch-peer"
                        aria-label="Dynamiczna adaptacja do trudności"
                      />
                      <div className="relative w-11 h-6 bg-slate-800/80 border border-white/15 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-[20px] peer-checked:after:border-white after:content-[''] after:absolute after:top-1/2 after:-translate-y-1/2 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-[18px] after:w-[18px] after:transition-all peer-checked:bg-indigo-600 settings-switch-track"></div>
                    </label>
                  </div>

                  {/* Kapsułka 2: Pytania sprawdzające zrozumienie */}
                  <div className="settings-section-card settings-capsule-card rounded-3xl sm:rounded-full px-5 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 shadow-lg">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">Pytania sprawdzające zrozumienie</div>
                      <div className="text-[11px] text-slate-300 mt-0.5">
                        Zadawaj krótkie pytania utrwalające po wyjaśnieniu kluczowych pojęć.
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0" role="radiogroup" aria-label="Częstotliwość pytań sprawdzających zrozumienie">
                      {[
                        { id: 'never', label: 'Nigdy' },
                        { id: 'occasional', label: 'Okazjonalnie' },
                        { id: 'frequent', label: 'Często' },
                        { id: 'every_turn', label: 'Zawsze' }
                      ].map((freq) => {
                        const isSelected = currentPersonalization.checkQuestionFrequency === freq.id;
                        return (
                          <button
                            key={freq.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => {
                              soundEffects.play('pop');
                              handleUpdatePersonalization({ checkQuestionFrequency: freq.id as any });
                            }}
                            className={`px-3.5 py-1.5 rounded-full border text-[11px] font-semibold settings-capsule-pill cursor-pointer ${
                              isSelected
                                ? 'option-selected-saturated text-white font-bold shadow-sm ring-1 ring-indigo-400/60'
                                : 'smoked-liquid-glass border-white/12 text-slate-300 hover:border-white/25 hover:text-white'
                            }`}
                          >
                            {freq.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ========================================================
                TUTOR AI (MAYA) & GŁOS - PRZENIESIONE DO WIDOKU TUTORA
               ======================================================== */}
            {(activeSection === 'tutor' || (activeSection as any) === 'voice') && (
              <div className="settings-section-card p-8 space-y-5 animate-fadeIn text-center max-w-xl mx-auto my-10 shadow-2xl">
                <div className="w-14 h-14 rounded-2xl bg-indigo-600/30 border border-indigo-500/40 flex items-center justify-center text-indigo-400 mx-auto shadow-md">
                  <GraduationCap className="w-7 h-7" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white tracking-tight">
                    Ustawienia Tutora Maya i głosu
                  </h2>
                  <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                    Konfiguracja stylu pedagogicznego, silnika rozmowy (Kerykio vs ElevenLabs), 11 profili głosu oraz tematów sesji znajduje się teraz bezpośrednio w widoku <strong>Tutor AI Maya</strong> pod ikoną zębatki ⚙️ w prawym górnym rogu oraz w nagłówku.
                  </p>
                </div>
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={handleOpenTutor}
                    className="px-6 py-2.5 rounded-full settings-capsule-btn liquid-glass-button-primary text-white font-semibold text-xs shadow-lg flex items-center space-x-2 active:scale-95 cursor-pointer"
                  >
                    <span>Przejdź do Tutor AI Maya</span>
                  </button>
                </div>
              </div>
            )}

            {/* ========================================================
                5. PAMIĘĆ DŁUGOTERMINOWA AI
               ======================================================== */}
            {activeSection === 'memory' && (
              <div className="space-y-6 animate-fadeIn">
                {/* Nagłówek sekcji */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center space-x-2.5">
                      <div className="w-9 h-9 rounded-2xl smoked-liquid-glass border border-indigo-400/35 flex items-center justify-center shadow-md">
                        <Brain className="w-4 h-4 text-indigo-300" />
                      </div>
                      <h1 className="text-xl font-bold text-white tracking-tight">Pamięć</h1>
                    </div>
                    <p className="text-xs text-slate-300 mt-1 max-w-2xl">
                      Tutor uczy się Twojego stylu, celów, trudności i preferencji. Wpisy są przypisane do Twojego konta i masz nad nimi pełną kontrolę.
                    </p>
                  </div>
                </div>

                {/* Przejrzyste wyjaśnienie działania Pamięci AI */}
                <div className="settings-section-card p-5 border-indigo-400/30 bg-indigo-950/20 flex items-start space-x-3.5 shadow-lg">
                  <div className="p-2 rounded-2xl smoked-liquid-glass bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 mt-0.5 shrink-0">
                    <Brain className="w-4 h-4" />
                  </div>
                  <div className="text-xs text-slate-200 leading-relaxed space-y-2">
                    <div className="font-bold text-indigo-200">Jak działa Pamięć AI?</div>
                    <ul className="space-y-1.5 text-slate-300">
                      <li>
                        <strong className="text-white">Co zapisujemy:</strong> cele nauki, trudności, zainteresowania, preferowany styl wyjaśnień i tempo pracy.
                      </li>
                      <li>
                        <strong className="text-white">Jak dodawać wpisy:</strong> ręcznie w formularzu poniżej lub w rozmowie, pisząc np. <span className="text-white font-mono bg-white/10 px-2 py-0.5 rounded-full border border-white/15">„Zapamiętaj, że...”</span>.
                      </li>
                      <li>
                        <strong className="text-white">Jak są używane:</strong> Tutor Maya oraz Czat AI dopasowują na ich podstawie język, przykłady i poziom trudności.
                      </li>
                      <li>
                        <strong className="text-white">Pełna kontrola:</strong> każdy wpis możesz podejrzeć, edytować lub usunąć w dowolnym momencie (wyczyszczenie pamięci nie usuwa danych z Profilu).
                      </li>
                      <li>
                        <strong className="text-white">Przechowywanie:</strong> fakty są zapisywane lokalnie w przeglądarce dla Twojego konta oraz synchronizowane z backendem aplikacji.
                      </li>
                    </ul>
                  </div>
                </div>

                {/* 1. FAKTY Z PROFILU EDUKACYJNEGO (ŹRÓDŁO PRAWDY — TYLKO DO ODCZYTU) */}
                <div className="settings-section-card p-6 space-y-4 shadow-lg">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center space-x-2.5">
                      <div className="w-8 h-8 rounded-full smoked-liquid-glass bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 flex items-center justify-center">
                        <User className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-white">
                          Fakty z profilu użytkownika (Źródło prawdy)
                        </h3>
                        <p className="text-[11px] text-slate-300">
                          Główne dane profilowe wykorzystywane przez Tutora Maya i modele AI. Tylko do odczytu.
                        </p>
                      </div>
                    </div>

                    {onNavigateToProfile && (
                      <button
                        type="button"
                        onClick={onNavigateToProfile}
                        className="px-4 py-2 rounded-full settings-capsule-btn bg-indigo-500/25 hover:bg-indigo-500/40 text-indigo-100 border border-indigo-400/40 text-xs font-semibold flex items-center space-x-1.5 self-start sm:self-auto shrink-0 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Przejdź do profilu</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                    <div className="px-5 py-3 rounded-3xl sm:rounded-full settings-row-tile">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">Imię / Pseudonim</span>
                      <span className="text-white font-medium">{profile?.preferredName || account?.name || 'Nie podano'}</span>
                    </div>

                    <div className="px-5 py-3 rounded-3xl sm:rounded-full settings-row-tile">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">Sposób zwracania się</span>
                      <span className="text-white font-medium">
                        {profile?.addressForm === 'female'
                          ? 'Kobieta (formy żeńskie)'
                          : profile?.addressForm === 'male'
                          ? 'Mężczyzna (formy męskie)'
                          : 'Domyślna (auto)'}
                      </span>
                    </div>

                    <div className="px-5 py-3 rounded-3xl sm:rounded-full settings-row-tile">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">Etap edukacji</span>
                      <span className="text-white font-medium">
                        {profile?.educationLevel ? (getEducationFieldMeta(profile.educationLevel).label || profile.educationLevel) : 'Nie określono'}
                      </span>
                    </div>

                    <div className="px-5 py-3 rounded-3xl sm:rounded-full settings-row-tile">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">Klasa / Profil</span>
                      <span className="text-white font-medium">
                        {profile?.schoolGrade || profile?.schoolField || 'Brak danych'}
                      </span>
                    </div>

                    <div className="px-5 py-3 rounded-3xl sm:rounded-full settings-row-tile">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">Przedmioty</span>
                      <span className="text-white font-medium">
                        {(profile?.subjects && profile.subjects.length > 0)
                          ? profile.subjects.join(', ')
                          : (profile?.mainSubject || 'Brak')}
                      </span>
                    </div>

                    <div className="px-5 py-3 rounded-3xl sm:rounded-full settings-row-tile">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">Zainteresowania</span>
                      <span className="text-white font-medium">
                        {(profile?.interests && profile.interests.length > 0)
                          ? profile.interests.join(', ')
                          : 'Brak'}
                      </span>
                    </div>

                    <div className="px-5 py-3 rounded-3xl sm:rounded-full settings-row-tile sm:col-span-2 lg:col-span-3">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">Cele edukacyjne z profilu</span>
                      <span className="text-white font-medium">
                        {(profile?.goals && profile.goals.length > 0)
                          ? profile.goals.join(' • ')
                          : 'Brak'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 2. ZAPISANE WSPOMNIENIA I FAKTY KONWERSACYJNE */}
                {/* Formularz dodania nowego wpisu */}
                <form onSubmit={handleAddMemory} className="settings-section-card p-5 sm:p-6 space-y-3.5 shadow-lg">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-bold text-white">Dodaj informację do pamięci</span>
                      <p className="text-[10px] text-slate-300 mt-0.5">
                        Wpisz fakt bezpośrednio lub rozwiń opcje kategoryzacji.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAdvancedMemoryForm(!showAdvancedMemoryForm)}
                      className="px-3 py-1 rounded-full settings-capsule-btn border border-white/15 text-[11px] text-indigo-300 hover:text-white flex items-center space-x-1 font-medium cursor-pointer shrink-0"
                    >
                      <span>{showAdvancedMemoryForm ? 'Ukryj opcje zaawansowane' : 'Opcje zaawansowane'}</span>
                      {showAdvancedMemoryForm ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {/* Proste pole jednoelementowe */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newMemoryText}
                      onChange={(e) => setNewMemoryText(e.target.value)}
                      placeholder="np. Lepiej rozumiem fizykę na rysunkach i wykresach..."
                      className="flex-1 px-4 py-2.5 rounded-full smoked-liquid-glass border border-white/15 text-white text-xs placeholder-slate-400 focus:outline-none focus:border-indigo-400/60 transition-all"
                    />
                    <button
                      type="submit"
                      disabled={!newMemoryText.trim()}
                      className="px-5 py-2.5 rounded-full settings-capsule-btn liquid-glass-button-primary disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center space-x-1.5 shadow-md shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Zapisz</span>
                    </button>
                  </div>

                  {/* Rozwijane opcje zaawansowane: Kategoria i Priorytet */}
                  {showAdvancedMemoryForm && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 animate-fadeIn">
                      <div>
                        <label className="block text-[10px] text-slate-300 mb-1">Kategoria</label>
                        <LiquidGlassSelect
                          value={newMemoryCategory}
                          onChange={(val) => setNewMemoryCategory(val as any)}
                          ariaLabel="Kategoria wspomnienia"
                          options={MEMORY_CATEGORY_OPTIONS}
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] text-slate-300 mb-1">Priorytet (Waga faktu)</label>
                        <LiquidGlassSelect
                          value={newMemoryImportance}
                          onChange={(val) => setNewMemoryImportance(val as any)}
                          ariaLabel="Priorytet faktu"
                          options={[
                            { value: 'low', label: 'Niski priorytet' },
                            { value: 'medium', label: 'Normalny priorytet' },
                            { value: 'high', label: 'Wysoki priorytet (Kluczowy)' },
                          ]}
                        />
                      </div>
                    </div>
                  )}
                </form>

                {/* Nagłówek zapisanych wpisów, rozwijana lupa i niezależne kapsułkowe filtry (bez dużego kontenera) */}
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center space-x-2">
                      <h3 className="text-sm font-bold text-white">
                        Zapamiętane wspomnienia i fakty ({memories.length})
                      </h3>
                      {memories.length > 0 && (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                          {memories.filter((m) => selectedCategoryFilter === 'all' || m.category === selectedCategoryFilter).length} widocznych
                        </span>
                      )}
                    </div>

                    {memories.length > 0 && (
                      <div className="flex items-center justify-end gap-2 w-full sm:w-auto">
                        {/* Rozwijana lupa wyszukiwania w stylu Liquid Glass */}
                        <div
                          className={`flex items-center rounded-full smoked-liquid-glass backdrop-blur-md border border-white/15 transition-all duration-300 ease-out overflow-hidden ${
                            isMemorySearchOpen || memorySearchQuery
                              ? 'flex-1 sm:flex-initial sm:w-64 px-3 py-1.5 ring-1 ring-indigo-400/40'
                              : 'w-9 h-9 justify-center hover:border-indigo-400/40'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              soundEffects.play('pop');
                              const nextOpen = !(isMemorySearchOpen || Boolean(memorySearchQuery));
                              setIsMemorySearchOpen(nextOpen);
                              if (nextOpen) {
                                window.setTimeout(() => memorySearchInputRef.current?.focus(), 60);
                              }
                            }}
                            aria-label="Szukaj w faktach i preferencjach"
                            aria-expanded={isMemorySearchOpen || Boolean(memorySearchQuery)}
                            className="text-slate-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <Search className="w-4 h-4" />
                          </button>
                          {(isMemorySearchOpen || memorySearchQuery) && (
                            <>
                              <input
                                ref={memorySearchInputRef}
                                type="text"
                                value={memorySearchQuery}
                                onChange={(e) => setMemorySearchQuery(e.target.value)}
                                placeholder="Szukaj w pamięci..."
                                className="flex-1 min-w-0 bg-transparent text-white text-xs placeholder-slate-400 focus:outline-none ml-2"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  if (memorySearchQuery) {
                                    setMemorySearchQuery('');
                                    memorySearchInputRef.current?.focus();
                                  } else {
                                    setIsMemorySearchOpen(false);
                                  }
                                }}
                                aria-label={memorySearchQuery ? 'Wyczyść wyszukiwanie' : 'Zamknij wyszukiwanie'}
                                className="text-slate-400 hover:text-white ml-1.5 shrink-0 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>

                        {/* Przycisk kosza (ikona-only, okrągły) z animowaną unoszącą się pokrywą */}
                        <button
                          type="button"
                          onClick={handleClearAllMemories}
                          aria-label="Wyczyść pamięć konwersacyjną"
                          title="Wyczyść pamięć konwersacyjną"
                          className="group/trash w-9 h-9 rounded-full settings-capsule-btn smoked-liquid-glass border border-rose-400/35 text-rose-300 hover:text-white hover:border-rose-400/60 flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <AnimatedTrashIcon className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Niezależne pływające kapsułki filtrów kategorii — brak obcinania w scrollu */}
                  {memories.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtry kategorii pamięci">
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('nav');
                          setSelectedCategoryFilter('all');
                        }}
                        className={`px-3.5 py-1.5 rounded-full text-[11px] font-medium whitespace-nowrap settings-capsule-pill border cursor-pointer ${
                          selectedCategoryFilter === 'all'
                            ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                            : 'smoked-liquid-glass text-slate-300 hover:text-white border-white/12 hover:border-white/25'
                        }`}
                      >
                        Wszystkie ({memories.length})
                      </button>

                      {[
                        { id: 'goals', label: 'Cele' },
                        { id: 'difficulty', label: 'Trudności' },
                        { id: 'education', label: 'Edukacja' },
                        { id: 'learning_style', label: 'Styl nauki' },
                        { id: 'interests', label: 'Zainteresowania' },
                        { id: 'strength', label: 'Mocne strony' },
                        { id: 'learning_pace', label: 'Tempo' },
                        { id: 'mistake_pattern', label: 'Błędy' },
                        { id: 'preference', label: 'Preferencje' }
                      ].map((cat) => {
                        const count = memories.filter((m) => m.category === cat.id).length;
                        if (count === 0 && selectedCategoryFilter !== cat.id) return null;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => {
                              soundEffects.play('nav');
                              setSelectedCategoryFilter(cat.id);
                            }}
                            className={`px-3.5 py-1.5 rounded-full text-[11px] font-medium whitespace-nowrap settings-capsule-pill border cursor-pointer ${
                              selectedCategoryFilter === cat.id
                                ? 'option-selected-saturated font-bold text-white shadow-sm ring-1 ring-indigo-400/60'
                                : 'smoked-liquid-glass text-slate-300 hover:text-white border-white/12 hover:border-white/25'
                            }`}
                          >
                            {cat.label} ({count})
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Propozycje do potwierdzenia przez użytkownika (niejednoznaczne lub kolidujące z profilem) */}
                  {pendingCandidates.length > 0 && (
                    <div className="settings-section-card p-4 sm:p-5 space-y-2.5 border border-amber-400/30">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-amber-200">
                          Propozycje do zapamiętania ({pendingCandidates.length})
                        </span>
                        <span className="text-[10px] text-slate-300">
                          Wymagają Twojego potwierdzenia przed zapisem
                        </span>
                      </div>
                      <div className="space-y-2">
                        {pendingCandidates.map((cand) => (
                          <div
                            key={cand.id}
                            className="p-3 rounded-2xl smoked-liquid-glass border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 space-y-1">
                              <p className="text-xs text-white font-medium">{cand.content}</p>
                              {cand.contradictsProfile?.suggestion && (
                                <p className="text-[11px] text-amber-300">{cand.contradictsProfile.suggestion}</p>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  await memoryService.dismissCandidate(cand.id);
                                  refreshMemories();
                                }}
                                className="px-3 py-1 rounded-full settings-capsule-btn smoked-liquid-glass border border-white/15 text-slate-300 hover:text-white text-[11px] font-medium cursor-pointer"
                              >
                                Odrzuć
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await memoryService.confirmCandidate(cand.id);
                                  refreshMemories();
                                  showSettingsNotice('Zapisano potwierdzoną informację w Pamięci AI.');
                                }}
                                className="px-3 py-1 rounded-full settings-capsule-btn bg-indigo-500/40 hover:bg-indigo-500/55 border border-indigo-400/50 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Zapamiętaj
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Lista faktów — niezależne kapsułkowe/Liquid Glass wpisy */}
                  {memories.length === 0 ? (
                    <div className="settings-section-card py-12 px-4 text-center flex flex-col items-center justify-center space-y-3">
                      <div className="w-12 h-12 rounded-2xl smoked-liquid-glass border border-indigo-400/30 flex items-center justify-center text-indigo-300 shadow-sm">
                        <Brain className="w-6 h-6 stroke-[1.5]" />
                      </div>
                      <div className="text-sm font-semibold text-white">Pamięć jest pusta</div>
                      <p className="text-xs text-slate-300 max-w-sm">
                        Podczas rozmów z Tutorem lub po dodaniu wpisu w formularzu powyżej, kluczowe fakty pojawią się w tym miejscu.
                      </p>
                    </div>
                  ) : (
                    (() => {
                      const filtered = searchMemoryItems(memories, memorySearchQuery, {
                        category: selectedCategoryFilter
                      });

                      if (filtered.length === 0) {
                        return (
                          <div className="settings-section-card p-8 text-center text-slate-400 text-xs">
                            Brak wpisów pasujących do filtru „{memorySearchQuery || selectedCategoryFilter}”.
                          </div>
                        );
                      }

                      const categoryLabels: Record<string, string> = {
                        basic_info: 'Podstawowe',
                        education: 'Edukacja',
                        learning_style: 'Styl nauki',
                        interests: 'Zainteresowania',
                        goals: 'Cel',
                        knowledge: 'Wiedza',
                        communication: 'Komunikacja',
                        preference: 'Preferencja',
                        difficulty: 'Trudność',
                        strength: 'Mocna strona',
                        learning_pace: 'Tempo',
                        mistake_pattern: 'Wzorzec błędu'
                      };

                      const categoryColors: Record<string, string> = {
                        goals: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30',
                        difficulty: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
                        strength: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
                        education: 'bg-teal-500/20 text-teal-300 border-teal-500/30',
                        learning_style: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
                        interests: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
                        learning_pace: 'bg-sky-500/20 text-sky-300 border-sky-500/30',
                        mistake_pattern: 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                      };

                      const importanceLabels: Record<string, string> = {
                        low: 'Niski',
                        medium: 'Normalny',
                        high: 'Wysoki (Kluczowy)'
                      };

                      return (
                        <div className="space-y-2.5">
                          {filtered.map((m) => {
                            const isEditing = editingMemoryId === m.id;
                            const isExpanded = expandedMemoryId === m.id;

                            return (
                              <div
                                key={m.id}
                                className={`settings-row-tile border-white/12 hover:border-indigo-400/35 px-4 sm:px-5 py-3.5 transition-[border-radius,border-color,background-color] duration-300 ease-out group ${
                                  isEditing || isExpanded ? 'rounded-3xl' : 'rounded-3xl sm:rounded-full'
                                }`}
                              >
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                  <div className="flex-1 min-w-0 flex items-center gap-2.5">
                                    <span
                                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${
                                        categoryColors[m.category] || 'bg-white/10 text-slate-200 border-white/15'
                                      }`}
                                    >
                                      {categoryLabels[m.category] || m.category}
                                    </span>
                                    <p className="text-xs text-slate-100 leading-relaxed font-normal truncate sm:whitespace-normal">
                                      {getMemoryDisplayContent(m)}
                                    </p>
                                  </div>

                                  {!isEditing && (
                                    <div className="flex items-center justify-end space-x-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          soundEffects.play('nav');
                                          setExpandedMemoryId(isExpanded ? null : m.id);
                                        }}
                                        aria-expanded={isExpanded}
                                        aria-label="Podstawowe informacje o wpisie"
                                        title="Podstawowe informacje"
                                        className="p-2 rounded-full settings-capsule-btn smoked-liquid-glass border border-white/10 hover:border-indigo-400/40 text-slate-300 hover:text-white cursor-pointer"
                                      >
                                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleStartEditMemory(m)}
                                        aria-label="Edytuj wpis"
                                        title="Edytuj wpis"
                                        className="p-2 rounded-full settings-capsule-btn smoked-liquid-glass border border-white/10 hover:border-indigo-400/40 text-slate-300 hover:text-indigo-300 cursor-pointer"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          soundEffects.play('click');
                                          setSettingsActionConfirm({
                                            title: 'Usunąć wpis z pamięci AI?',
                                            description: `Czy na pewno chcesz trwale usunąć zapamiętany fakt: „${
                                              m.content.length > 90 ? `${m.content.slice(0, 90)}…` : m.content
                                            }”? Tej operacji nie można cofnąć.`,
                                            confirmLabel: 'Usuń wpis',
                                            onConfirm: async () => {
                                              await handleDeleteMemory(m.id);
                                              setSettingsStatusNotice('Usunięto wpis z pamięci AI.');
                                            }
                                          });
                                        }}
                                        aria-label="Usuń wpis"
                                        title="Usuń wpis"
                                        className="group/trash p-2 rounded-full settings-capsule-btn smoked-liquid-glass border border-white/10 hover:border-rose-400/40 text-slate-300 hover:text-rose-300 cursor-pointer"
                                      >
                                        <AnimatedTrashIcon className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>

                                {/* Podstawowe informacje bezpośrednio pod wpisem z płynnym rozwijaniem/zwijaniem */}
                                {!isEditing && (
                                  <div
                                    className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                                      isExpanded ? 'grid-rows-[1fr] opacity-100 mt-3' : 'grid-rows-[0fr] opacity-0'
                                    }`}
                                  >
                                    <div className="overflow-hidden">
                                      <div className="pt-2.5 border-t border-white/10 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-300">
                                        <span>
                                          <strong className="text-slate-400 font-medium">Źródło:</strong>{' '}
                                          {m.origin === 'tutor'
                                            ? 'Tutor Maya'
                                            : m.source === 'auto_extracted'
                                            ? 'Z rozmowy'
                                            : 'Wpis własny'}
                                        </span>
                                        <span>
                                          <strong className="text-slate-400 font-medium">Dodano:</strong>{' '}
                                          {formatDate(m.createdAt, { day: 'numeric', month: 'short', year: 'numeric' })}
                                        </span>
                                        {m.updatedAt && (
                                          <span>
                                            <strong className="text-slate-400 font-medium">Zaktualizowano:</strong>{' '}
                                            {formatDate(m.updatedAt, { day: 'numeric', month: 'short', year: 'numeric' })}
                                          </span>
                                        )}
                                        <span>
                                          <strong className="text-slate-400 font-medium">Priorytet:</strong>{' '}
                                          {importanceLabels[m.importance] || 'Normalny'}
                                        </span>
                                        {m.reconciliationNote && (
                                          <span className="text-amber-300">{m.reconciliationNote}</span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                )}

                                {/* Płynny formularz edycji w miejscu, połączony z oryginalnym wpisem */}
                                {isEditing && (
                                  <div className="mt-3 pt-3 border-t border-white/10 space-y-2.5 animate-fadeIn">
                                    <div className="text-[11px] text-slate-400">
                                      <span className="font-medium text-slate-300">Oryginał:</span> {m.content}
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                      <div className="w-full sm:w-64">
                                        <LiquidGlassSelect
                                          value={editingCategory}
                                          onChange={(val) => setEditingCategory(val as any)}
                                          ariaLabel="Kategoria wpisu"
                                          options={MEMORY_CATEGORY_OPTIONS}
                                        />
                                      </div>
                                    </div>
                                    <input
                                      type="text"
                                      value={editingContent}
                                      onChange={(e) => setEditingContent(e.target.value)}
                                      aria-label="Treść wpisu pamięci"
                                      className="w-full px-4 py-2 rounded-full smoked-liquid-glass border border-white/15 text-white text-xs focus:outline-none focus:border-indigo-400"
                                    />
                                    {/* Przyciski po prawej stronie: Anuluj po lewej, Zapisz przy prawej krawędzi */}
                                    <div className="flex items-center justify-end space-x-2">
                                      <button
                                        type="button"
                                        onClick={handleCancelEditMemory}
                                        className="px-4 py-1.5 rounded-full settings-capsule-btn smoked-liquid-glass border border-white/15 text-slate-200 hover:text-white text-xs font-semibold flex items-center space-x-1 cursor-pointer"
                                      >
                                        <X className="w-3 h-3" />
                                        <span>Anuluj</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleSaveEditMemory(m.id)}
                                        className="px-4 py-1.5 rounded-full settings-capsule-btn bg-indigo-500/40 hover:bg-indigo-500/55 border border-indigo-400/50 text-white text-xs font-semibold flex items-center space-x-1 cursor-pointer"
                                      >
                                        <Check className="w-3 h-3" />
                                        <span>Zapisz</span>
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()
                  )}
                </div>

                {/* Zarządzanie działaniem pamięci - przełączniki na dole sekcji */}
                <div className="settings-section-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
                  <div>
                    <h3 className="text-sm font-bold text-white">Status i automatyzacja pamięci</h3>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Kontroluj, czy asystent odczytuje zapamiętane fakty oraz czy automatycznie zapisuje kluczowe wnioski z rozmów.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center space-x-2 px-4 py-2 rounded-full settings-capsule-btn border border-white/15 cursor-pointer hover:border-indigo-400/40">
                      <span className="text-xs text-slate-200 font-medium">Pamięć aktywna</span>
                      <input
                        type="checkbox"
                        checked={memoryEnabled}
                        aria-checked={Boolean(memoryEnabled)}
                        aria-label="Pamięć aktywna"
                        onChange={(e) => handleToggleMemory(e.target.checked)}
                        className="w-4 h-4 accent-indigo-500 rounded cursor-pointer"
                      />
                    </label>

                    <label className="flex items-center space-x-2 px-4 py-2 rounded-full settings-capsule-btn border border-white/15 cursor-pointer hover:border-indigo-400/40">
                      <span className="text-xs text-slate-200 font-medium">Auto-zapis z rozmów</span>
                      <input
                        type="checkbox"
                        checked={autoSaveEnabled}
                        aria-checked={Boolean(autoSaveEnabled)}
                        aria-label="Auto-zapis z rozmów"
                        onChange={(e) => handleToggleAutoSave(e.target.checked)}
                        className="w-4 h-4 accent-indigo-500 rounded cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* ========================================================
                5. KONTO
               ======================================================== */}
            {activeSection === 'account' && (
              <div className="space-y-6 animate-fadeIn">
                <div>
                  <h1 className="text-xl font-bold text-white tracking-tight">Konto Użytkownika</h1>
                  <p className="text-xs text-slate-300 mt-1">
                    Zarządzaj tożsamością, danymi profilu, logowaniem i synchronizacją w chmurze Kerykio Learn.
                  </p>
                </div>

                {/* KARTA 1: KONTO */}
                <div className="settings-section-card p-6 space-y-4 shadow-lg">
                  <div className="flex items-center space-x-2 text-xs font-bold uppercase tracking-wider text-indigo-300">
                    <User className="w-4 h-4" />
                    <span>Dane Konta</span>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center space-x-3">
                      <UserAvatar
                        src={account?.avatarUrl || profile?.avatarUrl}
                        name={account?.name || profile?.preferredName}
                        size="lg"
                      />
                      <div>
                        <div className="flex items-center space-x-2">
                          <h3 className="text-base font-bold text-white">{account?.name || 'Gość'}</h3>
                          {!account?.isGuest && account?.isEmailVerified && (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center space-x-1">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Zweryfikowany e-mail</span>
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-300 mt-0.5">
                          {account?.isGuest
                            ? 'Tryb Gościa (dane przechowywane lokalnie na tym urządzeniu)'
                            : `${account?.email || ''}${account?.phoneNumber ? ` • Tel: ${account.phoneNumber}` : ''}`}
                        </p>
                      </div>
                    </div>

                    {account?.isGuest ? (
                      onOpenAuthModal && (
                        <button
                          type="button"
                          onClick={onOpenAuthModal}
                          className="px-4 py-2 rounded-full smoked-liquid-glass bg-indigo-500/30 hover:bg-indigo-500/45 text-white border border-indigo-400/50 text-xs font-semibold shadow-sm flex items-center space-x-1.5 transition-colors duration-200 self-start sm:self-auto"
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          <span>Zaloguj / Zarejestruj</span>
                        </button>
                      )
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingAccount(!isEditingAccount);
                            setAccountFeedback(null);
                          }}
                          className="px-4 py-2 rounded-full smoked-liquid-glass bg-indigo-500/30 hover:bg-indigo-500/45 text-white border border-indigo-400/50 text-xs font-semibold shadow-sm flex items-center space-x-1.5 transition-colors duration-200 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>{isEditingAccount ? 'Zamknij edycję' : 'Edytuj dane'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await authService.logout();
                            window.location.reload();
                          }}
                          className="px-4 py-2 rounded-full smoked-liquid-glass text-slate-200 hover:text-white text-xs font-semibold border border-white/15 flex items-center space-x-1.5 transition-colors duration-200 cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Wyloguj się</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (
                              window.confirm(
                                'Czy na pewno chcesz bezpowrotnie usunąć swoje konto oraz wszystkie powiązane z nim dane (historię czatów, profil, quizy, pamięć)? Tej operacji nie można cofnąć.'
                              )
                            ) {
                              await authService.deleteAccount();
                              alert('Twoje konto oraz wszystkie dane zostały bezpowrotnie usunięte.');
                              window.location.reload();
                            }
                          }}
                          className="px-4 py-2 rounded-full smoked-liquid-glass bg-rose-600/20 hover:bg-rose-600/35 text-rose-200 border border-rose-500/35 text-xs font-semibold flex items-center space-x-1.5 transition-colors duration-200 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Usuń konto</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Komunikat statusu edycji konta */}
                  {accountFeedback && (
                    <div
                      className={`p-3.5 rounded-2xl text-xs flex items-center justify-between ${
                        accountFeedback.type === 'success'
                          ? 'smoked-liquid-glass bg-emerald-950/40 border border-emerald-500/35 text-emerald-200'
                          : 'smoked-liquid-glass bg-rose-950/40 border border-rose-500/35 text-rose-200'
                      }`}
                    >
                      <span>{accountFeedback.message}</span>
                      <button
                        type="button"
                        onClick={() => setAccountFeedback(null)}
                        className="p-1 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Formularz edycji danych konta */}
                  {isEditingAccount && !account?.isGuest && (
                    <form
                      onSubmit={handleSaveAccount}
                      className="pt-3 space-y-4 animate-fadeIn"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-300 block">
                            Imię / Nazwa użytkownika
                          </label>
                          <input
                            type="text"
                            value={editAccountName}
                            onChange={(e) => setEditAccountName(e.target.value)}
                            required
                            maxLength={60}
                            className="w-full smoked-liquid-glass border border-white/15 rounded-2xl px-3.5 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400/60"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-300 block">
                            Adres e-mail
                          </label>
                          <input
                            type="email"
                            value={editAccountEmail}
                            onChange={(e) => setEditAccountEmail(e.target.value)}
                            required
                            className="w-full smoked-liquid-glass border border-white/15 rounded-2xl px-3.5 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400/60"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-300 block">
                            Numer telefonu (opcjonalnie)
                          </label>
                          <input
                            type="tel"
                            value={editAccountPhone}
                            onChange={(e) => setEditAccountPhone(e.target.value)}
                            placeholder="np. +48 123 456 789"
                            maxLength={30}
                            className="w-full smoked-liquid-glass border border-white/15 rounded-2xl px-3.5 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400/60"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-end space-x-2 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingAccount(false);
                            setAccountFeedback(null);
                          }}
                          className="px-4 py-2 rounded-full smoked-liquid-glass text-slate-200 border border-white/15 text-xs font-semibold transition-colors duration-200 cursor-pointer"
                        >
                          Anuluj
                        </button>
                        <button
                          type="submit"
                          disabled={isSavingAccount}
                          className="px-5 py-2 rounded-full liquid-glass-button-primary text-white text-xs font-semibold shadow-sm flex items-center space-x-1.5 transition-colors duration-200 disabled:opacity-50 cursor-pointer"
                        >
                          {isSavingAccount ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Zapisywanie...</span>
                            </>
                          ) : (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Zapisz dane konta</span>
                            </>
                          )}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            )}

            {/* ========================================================
                6. BEZPIECZEŃSTWO
               ======================================================== */}
            {activeSection === 'security' && (
              <div className="space-y-6 animate-fadeIn">
                <div>
                  <h1 className="text-xl font-bold text-white tracking-tight">Bezpieczeństwo i Prywatność</h1>
                  <p className="text-xs text-slate-300 mt-1">
                    Model tożsamości oparty na User ID, przechowywanie danych, kontrola historii oraz przepływ danych AI w Kerykio Learn.
                  </p>
                </div>

                {/* KARTA 1: TOŻSAMOŚĆ USER ID I PRZECHOWYWANIE DANYCH */}
                <div className="settings-section-card p-6 space-y-4 shadow-lg">
                  <div className="flex items-center space-x-2 text-xs font-bold uppercase tracking-wider text-indigo-300">
                    <ShieldCheck className="w-4 h-4" />
                    <span>1. Tożsamość Konta i Przechowywanie Danych</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                    <div className="p-4 rounded-2xl settings-row-tile border-indigo-400/25 space-y-1.5">
                      <div className="font-semibold text-indigo-300 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Bezhasłowa tożsamość (User ID)</span>
                      </div>
                      <p className="text-[11px] text-slate-200 leading-relaxed">
                        Aplikacja nie wymaga rejestracji e-mailem ani hasłem. Po ukończeniu personalizacji Twoje konto jest powiązane z unikalnym identyfikatorem User ID, który pozwala odzyskać profil, postępy i ustawienia na innym urządzeniu przez opcję „Mam już konto”.
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl settings-row-tile border-indigo-400/25 space-y-1.5">
                      <div className="font-semibold text-indigo-300 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Izolacja i synchronizacja konta</span>
                      </div>
                      <p className="text-[11px] text-slate-200 leading-relaxed">
                        Dane są przechowywane lokalnie w przeglądarce (w przestrzeni przypisanej wyłącznie do Twojego konta) oraz synchronizowane z backendem Kerykio Learn w odizolowanej przestrzeni użytkownika zabezpieczonej tokenem sesyjnym Bearer.
                      </p>
                    </div>
                  </div>

                  {account?.id && !account?.isGuest && (
                    <div className="p-3.5 rounded-2xl settings-row-tile flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <span className="text-[11px] text-slate-300">
                        Aktywny identyfikator konta (User ID):
                      </span>
                      <code className="text-[11px] font-mono text-indigo-200 bg-indigo-950/50 border border-indigo-400/30 px-3 py-1 rounded-full select-all">
                        {account.id}
                      </code>
                    </div>
                  )}

                  {onOpenExistingAccount && (
                    <div className="p-3.5 rounded-2xl settings-row-tile flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <span className="text-[11px] text-slate-300">
                        Chcesz przełączyć to urządzenie na inne istniejące konto (poprzez kod QR lub Klucz Odzyskiwania z innego urządzenia)?
                      </span>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenExistingAccount('qr', { autoScanQr: true })}
                          className="px-4 py-2 rounded-full bg-indigo-600/75 hover:bg-indigo-600/95 text-white border border-indigo-400/45 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors shadow-md"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Skanuj QR aparatem</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenExistingAccount('qr')}
                          className="px-4 py-2 rounded-full settings-capsule-btn smoked-liquid-glass text-indigo-200 hover:text-white border border-indigo-400/35 text-xs font-semibold cursor-pointer transition-colors"
                        >
                          Przełącz na inne konto
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* KARTA 1B: PODŁĄCZONE URZĄDZENIA I ROTACJA KLUCZA ODZYSKIWANIA */}
                <ConnectedDevicesPanel
                  isPersonalized={!isLockedByMode}
                  variant="settings"
                  showRecoveryKeySection
                  onOpenExistingAccount={onOpenExistingAccount}
                />

                {/* KARTA 2: HISTORIA DANYCH (LOKALNA VS SERWER) */}
                <div className="settings-section-card p-6 space-y-4 shadow-lg">
                  <div className="flex items-center space-x-2 text-xs font-bold uppercase tracking-wider text-indigo-300">
                    <Trash2 className="w-4 h-4" />
                    <span>2. Zarządzanie Danymi (Urządzenie i Serwer)</span>
                  </div>

                  <div className="space-y-3">
                    {/* 1. Wyczyść pamięć podręczną (Cache) */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 rounded-3xl sm:rounded-full settings-row-tile">
                      <div>
                        <div className="text-xs font-bold text-white">1. Pamięć podręczna (Cache aplikacji)</div>
                        <div className="text-[11px] text-slate-300 mt-0.5">
                          Czyści wyłącznie pamięć Cache Storage w przeglądarce. Nie usuwa profilu, postępów, pamięci faktów ani zapisanych rozmów.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleClearCache}
                        className="px-4 py-2 rounded-full settings-capsule-btn smoked-liquid-glass text-slate-200 hover:text-white border border-white/15 text-xs font-semibold flex items-center space-x-1.5 self-start sm:self-auto shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Wyczyść cache</span>
                      </button>
                    </div>

                    {/* 2. Wyczyść lokalną historię i dane urządzenia */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 rounded-3xl sm:rounded-full settings-row-tile">
                      <div>
                        <div className="text-xs font-bold text-white">2. Dane lokalne urządzenia (localStorage)</div>
                        <div className="text-[11px] text-slate-300 mt-0.5">
                          Usuwa lokalnie zapisaną historię czatów i ostatnich tematów z tego urządzenia. Nie usuwa danych na serwerze (możesz je przywrócić przez User ID).
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleClearLocalData}
                        className="px-4 py-2 rounded-full settings-capsule-btn smoked-liquid-glass text-slate-200 hover:text-rose-200 border border-white/15 hover:border-rose-400/40 text-xs font-semibold flex items-center space-x-1.5 self-start sm:self-auto shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Wyczyść dane lokalne</span>
                      </button>
                    </div>

                    {/* 3. Zresetuj dane edukacyjne na serwerze */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 rounded-3xl sm:rounded-full settings-row-tile">
                      <div>
                        <div className="text-xs font-bold text-white">3. Dane edukacyjne na serwerze</div>
                        <div className="text-[11px] text-slate-300 mt-0.5">
                          Resetuje zapisane po stronie serwera dane konta: profil, konwersacje, fiszki, quizy, historię i statystyki.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleClearCloudData}
                        className="px-4 py-2 rounded-full settings-capsule-btn smoked-liquid-glass text-slate-200 hover:text-rose-200 border border-white/15 hover:border-rose-400/40 text-xs font-semibold flex items-center space-x-1.5 self-start sm:self-auto shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Zresetuj dane serwera</span>
                      </button>
                    </div>

                    {/* 4. Pełny reset lokalny konta */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 rounded-3xl sm:rounded-full settings-row-tile bg-rose-950/20 border border-rose-500/35">
                      <div>
                        <div className="text-xs font-bold text-rose-300">4. Pełny reset lokalny konta (Usuń dane z urządzenia)</div>
                        <div className="text-[11px] text-slate-300 mt-0.5">
                          Nieodwracalnie usuwa konto z systemu, wszystkie dane chmurowe (profil, pamięć, ustawienia, postęp, konwersacje, fiszki, quizy, historię, statystyki) oraz lokalne dane z urządzenia, unieważnia sesje i wylogowuje do ekranu startowego.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleMasterResetApp}
                        className="px-4 py-2 rounded-full settings-capsule-btn bg-rose-600/30 hover:bg-rose-600/50 text-rose-100 border border-rose-400/50 text-xs font-bold flex items-center space-x-1.5 self-start sm:self-auto shrink-0 cursor-pointer shadow-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Usuń wszystkie dane</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* KARTA 3: PRYWATNOŚĆ, ARCHITEKTURA I MODELE AI */}
                <div className="settings-section-card p-6 space-y-4 shadow-lg">
                  <div className="flex items-center space-x-2 text-xs font-bold uppercase tracking-wider text-indigo-300">
                    <Brain className="w-4 h-4" />
                    <span>3. Architektura Przepływu Danych i Prywatność AI</span>
                  </div>

                  {/* Schemat architektury */}
                  <div className="px-6 py-4 rounded-3xl sm:rounded-full settings-row-tile space-y-2.5">
                    <span className="text-[11px] font-bold text-slate-200 uppercase tracking-wider block">
                      Architektura przepływu danych:
                    </span>
                    <div className="flex flex-col sm:flex-row items-center gap-2 text-xs">
                      <div className="w-full sm:w-auto px-3.5 py-2 rounded-full smoked-liquid-glass bg-indigo-500/20 border border-indigo-400/35 text-indigo-200 text-center font-medium">
                        Frontend (Przeglądarka)
                      </div>
                      <span className="text-slate-400 font-bold hidden sm:inline">→</span>
                      <span className="text-slate-400 font-bold sm:hidden">↓</span>
                      <div className="w-full sm:w-auto px-3.5 py-2 rounded-full smoked-liquid-glass bg-purple-500/20 border border-purple-400/35 text-purple-200 text-center font-medium">
                        Backend (Proxy Kerykio Learn)
                      </div>
                      <span className="text-slate-400 font-bold hidden sm:inline">→</span>
                      <span className="text-slate-400 font-bold sm:hidden">↓</span>
                      <div className="w-full sm:w-auto px-3.5 py-2 rounded-full smoked-liquid-glass bg-cyan-500/20 border border-cyan-400/35 text-cyan-200 text-center font-medium">
                        AI Provider (OpenAI / ElevenLabs)
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-200 leading-relaxed">
                    Zasady prywatności i retencji danych w Kerykio Learn:
                  </p>
                  <ul className="text-xs text-slate-300 space-y-2.5 list-disc list-inside">
                    <li>
                      <strong className="text-white">Brak trenowania modeli publicznych:</strong> Zapytania edukacyjne przesyłane do dostawców AI (OpenAI, Google Gemini, ElevenLabs) korzystają z komercyjnych interfejsów API.
                    </li>
                    <li>
                      <strong className="text-white">Retencja według kategorii danych:</strong>
                      <div className="mt-1.5 ml-4 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-300">
                        <div>• <strong className="text-slate-100">Profil i preferencje edukacyjne:</strong> przechowywane w <code className="text-indigo-200">user_data.json</code> do momentu usunięcia przez Ciebie lub usunięcia konta (motyw/dźwięki tylko lokalnie w przeglądarce).</div>
                        <div>• <strong className="text-slate-100">Postępy, quizy, fiszki i błędy:</strong> przechowywane w <code className="text-indigo-200">user_data.json</code> do usunięcia przez Ciebie (kroczący bufor zdarzeń: maks. 200/2000).</div>
                        <div>• <strong className="text-slate-100">Transkrypcje czatu i tutora:</strong> przechowywane w <code className="text-indigo-200">user_data.json</code> do usunięcia; surowe nagrania mikrofonu mają retencję <strong className="text-emerald-300">0 s</strong> (nigdy nie są zapisywane).</div>
                        <div>• <strong className="text-slate-100">Pamięć długoterminowa AI:</strong> przechowywana w <code className="text-indigo-200">memory.json</code> do pojedynczego skasowania lub wyczyszczenia.</div>
                        <div>• <strong className="text-slate-100">Metadane sesji urządzeń:</strong> wygasają automatycznie po <strong className="text-indigo-200">30 dniach</strong> (ślad unieważnienia po <strong className="text-indigo-200">24 godz.</strong>).</div>
                        <div>• <strong className="text-slate-100">Dane tymczasowe i logi audytu:</strong> parowanie QR wygasa po <strong className="text-indigo-200">3–10 min</strong>, tryb tymczasowy 0 s (RAM), zanonimizowane logi audytu usuwane są po <strong className="text-indigo-200">90 dniach</strong>.</div>
                      </div>
                    </li>
                    <li>
                      <strong className="text-white">Lokalne i serwerowe usuwanie danych:</strong> Pojedyncze fakty możesz usunąć w zakładce „Pamięć”, dane edukacyjne wyczyścisz w sekcji „Bezpieczeństwo”, a „Usuń konto” bezpowrotnie kasuje cały katalog konta na backendzie i unieważnia sesje na wszystkich urządzeniach.
                    </li>
                    <li>
                      <strong className="text-white">Odrębna retencja zewnętrznych dostawców API:</strong> Zewnętrzni dostawcy AI (OpenAI, Google Gemini, ElevenLabs) przetwarzają zminimalizowany kontekst w locie zgodnie z własnymi politykami API — niezależnie od magazynu konta Kerykio Learn.
                    </li>
                  </ul>
                </div>
              </div>
            )}

            {/* ========================================================
                7. POWIADOMIENIA
               ======================================================== */}
            {activeSection === 'notifications' && (
              <div className="space-y-4 animate-fadeIn">
                <div>
                  <h1 className="text-xl font-bold text-white tracking-tight">Powiadomienia i Rytm Nauki</h1>
                  <p className="text-xs text-slate-300 mt-1">
                    Ustaw przypomnienia o nauce, dźwięki interfejsu i preferowaną porę sesji.
                  </p>
                </div>

                {/* Niezależna kapsułka 1: Powiadomienia systemowe przeglądarki */}
                {(() => {
                  const permission = notificationService.getPermissionStatus();
                  const isGranted = permission === 'granted';
                  const isDenied = permission === 'denied';
                  const isUnsupported = permission === 'unsupported';

                  return (
                    <div className="settings-section-card p-5 space-y-3 shadow-lg">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white flex items-center gap-2">
                            <Bell className="w-4 h-4 text-indigo-300 shrink-0" />
                            <span>Powiadomienia systemowe przeglądarki</span>
                          </div>
                          <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                            {isGranted
                              ? 'Uprawnienie przyznane — aplikacja może wysyłać powiadomienia systemowe, gdy pracujesz w innej karcie.'
                              : isDenied
                              ? 'Powiadomienia są zablokowane w ustawieniach przeglądarki. Aby je włączyć, odblokuj uprawnienia dla tej witryny w pasku adresu przeglądarki.'
                              : isUnsupported
                              ? 'Ta przeglądarka nie obsługuje systemowych powiadomień WWW.'
                              : 'Uprawnienie nie zostało jeszcze nadane. Kliknij przycisk obok, aby zezwolić przeglądarce na wyświetlanie przypomnień.'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {isGranted ? (
                            <span className="px-3.5 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-xs font-semibold flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Włączone w przeglądarce</span>
                            </span>
                          ) : isDenied ? (
                            <span className="px-3.5 py-1.5 rounded-full bg-rose-500/15 border border-rose-400/35 text-rose-300 text-xs font-semibold">
                              Zablokowane w przeglądarce
                            </span>
                          ) : isUnsupported ? (
                            <span className="px-3.5 py-1.5 rounded-full smoked-liquid-glass border border-white/15 text-slate-300 text-xs font-semibold">
                              Nieobsługiwane
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={async () => {
                                await notificationService.requestPermission();
                                handleUpdateNotifications({});
                              }}
                              className="px-4 py-2 rounded-full settings-capsule-btn liquid-glass-button-primary text-white text-xs font-semibold shadow-md cursor-pointer"
                            >
                              Włącz powiadomienia
                            </button>
                          )}

                          {isGranted && (
                            <button
                              type="button"
                              onClick={() => {
                                notificationService.notify({
                                  title: '🔔 Test powiadomień Kerykio Learn',
                                  body: 'Twoje powiadomienia działają prawidłowo! Będziemy Cię informować o zaplanowanych sesjach nauki i celach.',
                                  type: 'info'
                                });
                              }}
                              className="px-4 py-2 rounded-full settings-capsule-btn smoked-liquid-glass border border-white/15 text-slate-200 hover:text-white text-xs font-semibold cursor-pointer"
                            >
                              Przetestuj
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Niezależna kapsułka 2: Przypomnienie o codziennej nauce (okrągły checkbox Liquid Glass) */}
                <label className="settings-section-card settings-capsule-card px-5 sm:px-6 py-4 rounded-3xl sm:rounded-full flex items-center justify-between gap-4 shadow-lg cursor-pointer">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white">Przypomnienie o codziennej nauce</div>
                    <div className="text-[11px] text-slate-300 mt-0.5">
                      Otrzymuj subtelne powiadomienie o wybranej godzinie, gdy nie rozpocząłeś jeszcze dzisiejszej sesji.
                    </div>
                  </div>
                  <span className="relative inline-flex items-center shrink-0">
                    <input
                      type="checkbox"
                      checked={currentNotifications.learningReminders}
                      aria-checked={Boolean(currentNotifications.learningReminders)}
                      onChange={(e) => {
                        soundEffects.play('click');
                        handleUpdateNotifications({ learningReminders: e.target.checked });
                      }}
                      aria-label="Przypomnienie o codziennej nauce"
                      className="sr-only peer"
                    />
                    <span
                      className={`w-6 h-6 rounded-full border flex items-center justify-center transition-all duration-200 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400 ${
                        currentNotifications.learningReminders
                          ? 'bg-indigo-500/80 border-indigo-300/70 text-white shadow-[0_0_10px_rgba(99,102,241,0.45)] settings-checkbox-circle-checked'
                          : 'smoked-liquid-glass border-white/25 text-transparent hover:border-white/45 settings-checkbox-circle-unchecked'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    </span>
                  </span>
                </label>

                {/* Niezależna kapsułka 3: Przypomnienia o terminach celów (okrągły checkbox Liquid Glass) */}
                <label className="settings-section-card settings-capsule-card px-5 sm:px-6 py-4 rounded-3xl sm:rounded-full flex items-center justify-between gap-4 shadow-lg cursor-pointer">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white">Przypomnienia o terminach celów (Deadlines)</div>
                    <div className="text-[11px] text-slate-300 mt-0.5">
                      Powiadomienie, gdy zbliża się data końcowa zaplanowanego celu edukacyjnego.
                    </div>
                  </div>
                  <span className="relative inline-flex items-center shrink-0">
                    <input
                      type="checkbox"
                      checked={currentNotifications.goalDeadlineApproaching}
                      aria-checked={Boolean(currentNotifications.goalDeadlineApproaching)}
                      onChange={(e) => {
                        soundEffects.play('click');
                        handleUpdateNotifications({ goalDeadlineApproaching: e.target.checked });
                      }}
                      aria-label="Przypomnienia o terminach celów"
                      className="sr-only peer"
                    />
                    <span
                      className={`w-6 h-6 rounded-full border flex items-center justify-center transition-all duration-200 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400 ${
                        currentNotifications.goalDeadlineApproaching
                          ? 'bg-indigo-500/80 border-indigo-300/70 text-white shadow-[0_0_10px_rgba(99,102,241,0.45)] settings-checkbox-circle-checked'
                          : 'smoked-liquid-glass border-white/25 text-transparent hover:border-white/45 settings-checkbox-circle-unchecked'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    </span>
                  </span>
                </label>

                {/* Niezależna kapsułka 4: Dźwięki FX interfejsu i automatyczny podgląd głośności (co 1%) */}
                <div className="settings-section-card p-5 space-y-3.5 shadow-lg">
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white flex flex-wrap items-center gap-1.5">
                        <Volume2 className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                        <span>Dźwięki FX interfejsu i powiadomień</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 border border-white/15 text-slate-300">
                          Tylko to urządzenie
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-300 mt-0.5">
                        Subtelne dźwięki przejść, ukończenia etapów oraz miękkiego swisha powiadomień.
                      </div>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        role="switch"
                        aria-checked={soundFxEnabled}
                        checked={soundFxEnabled}
                        onChange={(e) => {
                          const val = e.target.checked;
                          setSoundFxEnabled(val);
                          soundEffects.setEnabled(val);
                          handleUpdateNotifications({ soundEffects: val });
                          if (!val && soundPreviewTimerRef.current !== null) {
                            window.clearTimeout(soundPreviewTimerRef.current);
                            soundPreviewTimerRef.current = null;
                          }
                          if (val) soundEffects.play('notificationSwish');
                        }}
                        aria-label="Dźwięki FX interfejsu i powiadomień"
                        className="sr-only peer settings-switch-peer"
                      />
                      <div className="relative w-11 h-6 bg-slate-800/80 border border-white/15 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-[20px] peer-checked:after:border-white after:content-[''] after:absolute after:top-1/2 after:-translate-y-1/2 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-[18px] after:w-[18px] after:transition-all peer-checked:bg-indigo-600 settings-switch-track"></div>
                    </label>
                  </div>

                  {soundFxEnabled && (
                    <div className="space-y-2 pt-2 border-t border-white/10 animate-fadeIn">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-200 font-medium">Głośność efektów dźwiękowych</span>
                        <span className="font-mono text-indigo-300 font-bold">{Math.round(soundFxVolume * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={soundFxVolume}
                        aria-label="Głośność efektów dźwiękowych"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(soundFxVolume * 100)}
                        aria-valuetext={`${Math.round(soundFxVolume * 100)}%`}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          soundEffects.unlock();
                        }}
                        onPointerUp={() => {
                          if (soundPreviewTimerRef.current !== null) {
                            window.clearTimeout(soundPreviewTimerRef.current);
                            soundPreviewTimerRef.current = null;
                          }
                          if (soundFxEnabled && soundFxVolume > 0) {
                            soundEffects.unlock();
                            soundEffects.play('notification');
                          }
                        }}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          soundEffects.unlock();
                          setSoundFxVolume(val);
                          soundEffects.setVolume(val);
                          if (soundPreviewTimerRef.current !== null) {
                            window.clearTimeout(soundPreviewTimerRef.current);
                          }
                          if (soundFxEnabled && val > 0) {
                            soundPreviewTimerRef.current = window.setTimeout(() => {
                              soundPreviewTimerRef.current = null;
                              soundEffects.play('notification');
                            }, 300);
                          }
                        }}
                        className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                      />
                      <p className="text-[10px] text-slate-400">
                        Po zatrzymaniu suwaka automatycznie odtworzy się podgląd dźwięku z wybraną głośnością.
                      </p>
                    </div>
                  )}
                </div>

                {/* Niezależna kapsułka 5: Preferowana godzina nauki (Liquid Glass Dropdown z przewijanymi H i Min) */}
                {(() => {
                  const activeTime = currentNotifications.reminderTime || '18:00';
                  const [activeHourStr = '18', activeMinuteStr = '00'] = activeTime.split(':');

                  return (
                    <div className="settings-section-card settings-capsule-card px-5 sm:px-6 py-4 rounded-3xl sm:rounded-full flex items-center justify-between gap-4 shadow-lg relative z-20">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white">Preferowana godzina nauki</div>
                        <div className="text-[11px] text-slate-300 mt-0.5">
                          Ustawia porę codziennych przypomnień o sesji nauki (w oknie ±15 min od wybranej godziny).
                        </div>
                      </div>

                      <div className="relative shrink-0" ref={timePickerRef}>
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('pop');
                            setIsTimePickerOpen((prev) => !prev);
                          }}
                          aria-haspopup="dialog"
                          aria-expanded={isTimePickerOpen}
                          aria-label="Wybierz preferowaną godzinę nauki"
                          className="px-4 py-2 rounded-full settings-capsule-btn smoked-liquid-glass border border-white/15 hover:border-indigo-400/50 text-white text-xs font-mono font-semibold flex items-center space-x-2 cursor-pointer"
                        >
                          <Clock className="w-3.5 h-3.5 text-indigo-300" />
                          <span>{activeTime}</span>
                          {isTimePickerOpen ? <ChevronUp className="w-3.5 h-3.5 text-slate-400" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400" />}
                        </button>

                        {isTimePickerOpen && (
                          <div
                            role="dialog"
                            aria-label="Wybór godziny i minut"
                            className="time-picker-popover absolute right-0 mt-2 w-44 p-2.5 rounded-3xl smoked-liquid-glass popover-liquid-glass-strong bg-slate-900/90 backdrop-blur-2xl border border-white/20 shadow-2xl z-50 animate-fadeIn"
                          >
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 text-center pb-1.5">
                                  Godz.
                                </div>
                                <div
                                  className="time-picker-popover-col h-44 overflow-y-auto scroll-smooth space-y-1 no-scrollbar outline-none"
                                  role="listbox"
                                  aria-label="Godzina"
                                >
                                  {Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')).map((h) => {
                                    const selected = h === activeHourStr;
                                    return (
                                      <button
                                        key={h}
                                        type="button"
                                        role="option"
                                        aria-selected={selected}
                                        data-fluid-tier="control"
                                        onClick={() => {
                                          soundEffects.play('pop');
                                          handleUpdateNotifications({ reminderTime: `${h}:${activeMinuteStr}` });
                                        }}
                                        className={`w-full py-1.5 rounded-full text-xs font-mono transition-colors cursor-pointer ${
                                          selected
                                            ? 'option-selected-saturated text-white font-bold'
                                            : 'text-slate-300 hover:bg-white/10 hover:text-white'
                                        }`}
                                      >
                                        {h}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <div>
                                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 text-center pb-1.5">
                                  Min.
                                </div>
                                <div
                                  className="time-picker-popover-col h-44 overflow-y-auto scroll-smooth space-y-1 no-scrollbar outline-none"
                                  role="listbox"
                                  aria-label="Minuty"
                                >
                                  {Array.from({ length: 60 }, (_, m) => String(m).padStart(2, '0')).map((m) => {
                                    const selected = m === activeMinuteStr;
                                    return (
                                      <button
                                        key={m}
                                        type="button"
                                        role="option"
                                        aria-selected={selected}
                                        data-fluid-tier="control"
                                        onClick={() => {
                                          soundEffects.play('pop');
                                          handleUpdateNotifications({ reminderTime: `${activeHourStr}:${m}` });
                                        }}
                                        className={`w-full py-1.5 rounded-full text-xs font-mono transition-colors cursor-pointer ${
                                          selected
                                            ? 'option-selected-saturated text-white font-bold'
                                            : 'text-slate-300 hover:bg-white/10 hover:text-white'
                                        }`}
                                      >
                                        {m}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Niezależna kapsułka 6: Liczba dni nauki w tygodniu (bez zielonej kropki) */}
                <div className="settings-section-card settings-capsule-card px-5 sm:px-6 py-4 rounded-3xl sm:rounded-full flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white">Liczba dni nauki w tygodniu</div>
                    <div className="text-[11px] text-slate-300 mt-0.5">
                      Docelowy harmonogram planowania sesji i powiadomień edukacyjnych.
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 shrink-0" role="radiogroup" aria-label="Liczba dni nauki w tygodniu">
                    {[
                      { days: 1, label: '1 dzień' },
                      { days: 3, label: '3 dni' },
                      { days: 5, label: '5 dni' },
                      { days: 7, label: '7 dni' }
                    ].map((item) => {
                      const isSelected = (currentNotifications.studyDaysPerWeek || 5) === item.days;
                      return (
                        <button
                          key={item.days}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => {
                            soundEffects.play('pop');
                            handleUpdateNotifications({ studyDaysPerWeek: item.days });
                          }}
                          className={`py-1.5 px-3 rounded-full border text-[11px] font-semibold settings-capsule-pill cursor-pointer flex items-center justify-center ${
                            isSelected
                              ? 'option-selected-saturated text-white font-bold ring-1 ring-indigo-400/60'
                              : 'smoked-liquid-glass border-white/12 text-slate-300 hover:text-white'
                          }`}
                        >
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* ========================================================
                8. WYGLĄD APLIKACJI
               ======================================================== */}
            {activeSection === 'appearance' && (
              <div className="space-y-6 animate-fadeIn">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h1 className="text-xl font-bold text-white tracking-tight">Wygląd Aplikacji</h1>
                    <p className="text-xs text-slate-300 mt-1">
                      Dostosuj motyw, wielkość czcionki oraz poziom kontrastu wyłącznie na tym urządzeniu — inne urządzenia zachowują własny wygląd.
                    </p>
                  </div>
                  <span className="px-3 py-1 rounded-full smoked-liquid-glass border border-indigo-400/35 text-[11px] font-semibold text-indigo-200 shrink-0 self-start sm:self-center">
                    Tylko to urządzenie
                  </span>
                </div>

                {/* Motyw */}
                <div className="settings-section-card p-6 space-y-3.5 shadow-lg">
                  <h3 className="text-sm font-bold text-white">Motyw kolorystyczny</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="tablist" aria-label="Wybór motywu kolorystycznego">
                    {[
                      { id: 'dark', label: 'Ciemny (Deep Space)', icon: Moon },
                      { id: 'light', label: 'Jasny', icon: Sun },
                      { id: 'auto', label: 'Systemowy', icon: Monitor }
                    ].map((m) => {
                      const isSelected = settings.theme === m.id;
                      const IconComp = m.icon;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          role="tab"
                          aria-selected={isSelected}
                          data-active={isSelected}
                          onClick={() => {
                            soundEffects.play('pop');
                            onUpdateSettings({ theme: m.id as ThemeMode });
                          }}
                          className={`w-full px-4 py-3 rounded-full settings-capsule-pill border text-center cursor-pointer flex items-center justify-center space-x-2 ${
                            isSelected
                              ? 'option-selected-saturated text-white font-bold shadow-md ring-1 ring-indigo-400/60'
                              : 'smoked-liquid-glass border-white/12 text-slate-200 hover:border-white/25 hover:text-white'
                          }`}
                        >
                          <IconComp className="w-3.5 h-3.5 shrink-0" />
                          <span className="text-xs font-bold">{m.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Rozmiar czcionki */}
                <div className="settings-section-card p-6 space-y-3.5 shadow-lg">
                  <h3 className="text-sm font-bold text-white">Wielkość czcionki</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="tablist" aria-label="Wybór wielkości czcionki">
                    {[
                      { id: 'small', label: 'Mała', desc: 'Więcej treści na ekranie' },
                      { id: 'standard', label: 'Średnia', desc: 'Domyślna wielkość' },
                      { id: 'large', label: 'Duża', desc: 'Maksymalna czytelność' }
                    ].map((f) => {
                      const isSelected =
                        settings.fontSize === f.id ||
                        (f.id === 'standard' && (settings.fontSize as any) === 'normal') ||
                        (f.id === 'large' && (settings.fontSize as any) === 'xlarge');

                      return (
                        <button
                          key={f.id}
                          type="button"
                          role="tab"
                          aria-selected={isSelected}
                          data-active={isSelected}
                          onClick={() => {
                            soundEffects.play('pop');
                            onUpdateSettings({ fontSize: f.id as FontSize });
                          }}
                          className={`w-full px-4 py-3 rounded-3xl sm:rounded-full settings-capsule-pill border text-center cursor-pointer ${
                            isSelected
                              ? 'option-selected-saturated text-white font-bold shadow-md ring-1 ring-indigo-400/60'
                              : 'smoked-liquid-glass border-white/12 text-slate-200 hover:border-white/25 hover:text-white'
                          }`}
                        >
                          <div className="text-xs font-bold">{f.label}</div>
                          <div className={`text-[10px] mt-0.5 ${isSelected ? 'text-indigo-100' : 'text-slate-300'}`}>{f.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Kontrast */}
                <div className="settings-section-card p-6 space-y-3.5 shadow-lg">
                  <h3 className="text-sm font-bold text-white">Poziom kontrastu</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="tablist" aria-label="Wybór poziomu kontrastu">
                    {[
                      { id: 'standard', label: 'Standardowy Liquid Glass', desc: 'Nowoczesny interfejs z delikatnymi przezroczystościami' },
                      { id: 'high', label: 'Wysoki kontrast', desc: 'Wzmocnione obramowania, wyraźny kontrast tekstu i czytelne stany fokusu' }
                    ].map((c) => {
                      const isSelected = settings.contrast === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          role="tab"
                          aria-selected={isSelected}
                          data-active={isSelected}
                          onClick={() => {
                            soundEffects.play('pop');
                            onUpdateSettings({ contrast: c.id as ContrastMode });
                          }}
                          className={`w-full text-left px-5 py-3.5 rounded-3xl settings-capsule-pill border cursor-pointer ${
                            isSelected
                              ? 'option-selected-saturated text-white font-bold shadow-md ring-1 ring-indigo-400/60'
                              : 'smoked-liquid-glass border-white/12 text-slate-200 hover:border-white/25 hover:text-white'
                          }`}
                        >
                          <div className="text-xs font-bold flex items-center justify-between">
                            <span>{c.label}</span>
                            {isSelected && (
                              <span className="text-[10px] font-bold bg-white/20 px-2 py-0.5 rounded-full">
                                Aktywny
                              </span>
                            )}
                          </div>
                          <div className={`text-[11px] mt-1 ${isSelected ? 'text-indigo-100' : 'text-slate-300'}`}>{c.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* ========================================================
                9. DOSTĘPNOŚĆ (ACCESSIBILITY)
               ======================================================== */}
            {activeSection === 'accessibility' && (
              <div className="space-y-6 animate-fadeIn">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h1 className="text-xl font-bold text-white tracking-tight">Dostępność i Standardy WCAG</h1>
                    <p className="text-xs text-slate-300 mt-1">
                      Ustawienia dostępności WCAG 2.2 (czytnik ekranu, klawiatura, wysoki kontrast) są izolowane lokalnie dla tego urządzenia.
                    </p>
                  </div>
                  <span className="px-3 py-1 rounded-full smoked-liquid-glass border border-emerald-400/35 text-[11px] font-semibold text-emerald-200 shrink-0 self-start sm:self-center">
                    Tylko to urządzenie
                  </span>
                </div>

                <div className="settings-section-card p-6 space-y-4 shadow-lg">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 flex items-center justify-center font-bold text-sm">
                      AA
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-white">Standard Dostępności Cyfrowej</h3>
                      <p className="text-xs text-slate-300">
                        Wspiera czytelność (WCAG 2.2 AA), dedykowany tryb wysokiego kontrastu, nawigację klawiaturą oraz obsługę czytników ekranu.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3 pt-1 text-xs text-slate-200">
                    {/* Nawigacja klawiaturą */}
                    <div className="px-6 py-4 rounded-3xl sm:rounded-full settings-row-tile flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="font-semibold text-white">Nawigacja klawiaturą</div>
                        <p className="text-[11px] text-slate-300 leading-relaxed">
                          Pełna obsługa bez myszy: <kbd className="px-1.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-white">Tab</kbd> i <kbd className="px-1.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-white">←</kbd> <kbd className="px-1.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-white">→</kbd> w menu kapsułkowym, <kbd className="px-1.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-white">Alt+1..8</kbd> zmiana widoku, <kbd className="px-1.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-white">/</kbd> fokus pola, <kbd className="px-1.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-white">Esc</kbd> zamknięcie.
                        </p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          role="switch"
                          aria-checked={settings.keyboardNavigation !== false}
                          checked={settings.keyboardNavigation !== false}
                          onChange={(e) => {
                            soundEffects.play('click');
                            onUpdateSettings({ keyboardNavigation: e.target.checked });
                          }}
                          className="sr-only peer settings-switch-peer"
                          aria-label="Włącz rozszerzoną nawigację klawiaturą i skróty Alt+1..8"
                        />
                        <div className="relative w-11 h-6 bg-slate-800/80 border border-white/15 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-[20px] peer-checked:after:border-white after:content-[''] after:absolute after:top-1/2 after:-translate-y-1/2 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-[18px] after:w-[18px] after:transition-all peer-checked:bg-indigo-600 settings-switch-track"></div>
                      </label>
                    </div>

                    {/* Czytniki ekranu i opcje ARIA */}
                    <div className="px-6 py-4 rounded-3xl sm:rounded-full settings-row-tile flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-white text-xs">Czytniki ekranu (Screen Reader & Etykiety ARIA)</div>
                        <p className="text-[11px] text-slate-300 mt-0.5">
                          Aktywny system ogłoszeń ARIA Live (WCAG 2.2 AA) dla czytników ekranu (NVDA, JAWS, VoiceOver) — ogłasza zmiany widoków, dialogów i stanów kontrolek.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const msg = 'Kerykio Learn: Test czytnika ekranu i etykiet ARIA powiódł się pomyślnie. Ogłoszenia ARIA Live są aktywne.';
                            setLastAriaAnnouncement(msg);
                            screenReader.announce(msg, 'assertive', { speak: true });
                            soundEffects.play('notification');
                          }}
                          className="px-3.5 py-1.5 rounded-full settings-capsule-btn bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-200 border border-indigo-400/35 text-[11px] font-semibold cursor-pointer"
                          aria-label="Przetestuj ogłoszenie czytnika ekranu na głos i w regionie ARIA Live"
                        >
                          Przetestuj ogłoszenie
                        </button>
                        <label className="relative inline-flex items-center cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            role="switch"
                            aria-checked={settings.screenReaderAnnouncements !== false}
                            checked={settings.screenReaderAnnouncements !== false}
                            onChange={(e) => {
                              const val = e.target.checked;
                              soundEffects.play('click');
                              if (val) {
                                onUpdateSettings({ screenReaderAnnouncements: true });
                                screenReader.announce('Włączono ogłoszenia czytnika ekranu i etykiety ARIA.', 'assertive');
                              } else {
                                onUpdateSettings({ screenReaderAnnouncements: false, screenReaderSpeech: false });
                                screenReader.stopSpeaking();
                              }
                            }}
                            className="sr-only peer settings-switch-peer"
                            aria-label="Włącz aktywne ogłoszenia czytnika ekranu"
                          />
                          <div className="relative w-11 h-6 bg-slate-800/80 border border-white/15 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-[20px] peer-checked:after:border-white after:content-[''] after:absolute after:top-1/2 after:-translate-y-1/2 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-[18px] after:w-[18px] after:transition-all peer-checked:bg-indigo-600 settings-switch-track"></div>
                        </label>
                      </div>
                    </div>

                    {/* Opcja ARIA: Wbudowany lektor głosowy (Web Speech) */}
                    <div className="px-6 py-4 rounded-3xl sm:rounded-full settings-row-tile flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-white text-xs">Wbudowany lektor głosowy ARIA (czytaj fokus i widoki na głos)</div>
                        <p className="text-[11px] text-slate-300 mt-0.5">
                          Automatycznie odczytuje na głos etykiety ARIA elementów wskazanych klawiaturą (<kbd className="px-1.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-white">Tab</kbd>) oraz kursorem przed kliknięciem, a także zmiany ich stanów i widoków.
                        </p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          role="switch"
                          aria-checked={Boolean(settings.screenReaderSpeech)}
                          checked={Boolean(settings.screenReaderSpeech)}
                          onChange={(e) => {
                            const val = e.target.checked;
                            soundEffects.play('click');
                            onUpdateSettings({
                              screenReaderSpeech: val,
                              ...(val ? { screenReaderAnnouncements: true } : {})
                            });
                            if (val) {
                              screenReader.announce('Włączono wbudowany lektor głosowy etykiet ARIA.', 'assertive', { speak: true });
                            } else {
                              screenReader.stopSpeaking();
                            }
                          }}
                          className="sr-only peer settings-switch-peer"
                          aria-label="Włącz wbudowany lektor głosowy etykiet ARIA"
                        />
                        <div className="relative w-11 h-6 bg-slate-800/80 border border-white/15 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-[20px] peer-checked:after:border-white after:content-[''] after:absolute after:top-1/2 after:-translate-y-1/2 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-[18px] after:w-[18px] after:transition-all peer-checked:bg-indigo-600 settings-switch-track"></div>
                      </label>
                    </div>

                    {lastAriaAnnouncement && (
                      <div
                        role="note"
                        aria-live="off"
                        className="px-6 py-3 rounded-full smoked-liquid-glass border border-indigo-400/35 text-[11px] text-slate-200 flex items-center justify-between gap-2"
                      >
                        <span>
                          <strong className="text-indigo-300">Ostatnie ogłoszenie ARIA:</strong> {lastAriaAnnouncement}
                        </span>
                        <button
                          type="button"
                          onClick={() => setLastAriaAnnouncement('')}
                          className="text-slate-300 hover:text-white rounded-full p-1 cursor-pointer"
                          aria-label="Ukryj podgląd ostatniego ogłoszenia ARIA"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Redukcja ruchu (Reduced Motion) */}
                    <div className="px-6 py-4 rounded-3xl sm:rounded-full settings-row-tile flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-white text-xs">Redukcja ruchu (Reduced Motion)</div>
                        <p className="text-[11px] text-slate-300 mt-0.5">
                          Ogranicza przejścia między widokami i menu oraz wyłącza migotanie zgodnie z WCAG 2.2 AA, zachowując delikatne mikro-animacje ikon.
                        </p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          role="switch"
                          aria-checked={Boolean(settings.reducedMotion && !settings.deletedMotion)}
                          checked={Boolean(settings.reducedMotion && !settings.deletedMotion)}
                          onChange={(e) => {
                            soundEffects.play('click');
                            const val = e.target.checked;
                            if (val) {
                              onUpdateSettings({ reducedMotion: true, deletedMotion: false });
                              document.documentElement.classList.add('reduced-motion');
                              document.documentElement.classList.remove('deleted-motion');
                            } else {
                              onUpdateSettings({ reducedMotion: false });
                              document.documentElement.classList.remove('reduced-motion');
                            }
                          }}
                          className="sr-only peer settings-switch-peer"
                          aria-label="Włącz redukcję ruchu"
                        />
                        <div className="relative w-11 h-6 bg-slate-800/80 border border-white/15 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-[20px] peer-checked:after:border-white after:content-[''] after:absolute after:top-1/2 after:-translate-y-1/2 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-[18px] after:w-[18px] after:transition-all peer-checked:bg-indigo-600 settings-switch-track"></div>
                      </label>
                    </div>

                    {/* Całkowite wyłączenie animacji */}
                    <div className="px-6 py-4 rounded-3xl sm:rounded-full settings-row-tile flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-white text-xs">Wyłącz animacje</div>
                        <p className="text-[11px] text-slate-300 mt-0.5">
                          Całkowicie usuwa wszystkie animacje (w tym ikony i grafiki), płynne przejścia i ruch w całej aplikacji (natychmiastowe wyświetlanie).
                        </p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          role="switch"
                          aria-checked={Boolean(settings.deletedMotion)}
                          checked={Boolean(settings.deletedMotion)}
                          onChange={(e) => {
                            soundEffects.play('click');
                            const val = e.target.checked;
                            if (val) {
                              onUpdateSettings({ deletedMotion: true, reducedMotion: false });
                              document.documentElement.classList.add('deleted-motion');
                              document.documentElement.classList.remove('reduced-motion');
                            } else {
                              onUpdateSettings({ deletedMotion: false });
                              document.documentElement.classList.remove('deleted-motion');
                            }
                          }}
                          className="sr-only peer settings-switch-peer"
                          aria-label="Wyłącz animacje"
                        />
                        <div className="relative w-11 h-6 bg-slate-800/80 border border-white/15 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-[20px] peer-checked:after:border-white after:content-[''] after:absolute after:top-1/2 after:-translate-y-1/2 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-[18px] after:w-[18px] after:transition-all peer-checked:bg-indigo-600 settings-switch-track"></div>
                      </label>
                    </div>
                  </div>

                  {/* Status bramy API */}
                  <div className="px-6 py-4 rounded-3xl sm:rounded-full settings-row-tile flex items-center justify-between text-xs" role="status" aria-live="polite">
                    <span className="text-slate-300">Status bramy Kerykio Learn AI:</span>
                    {(() => {
                      const isGatewayOnline = apiStatus.status === 'ok' || apiStatus.status === 'online';
                      if (isGatewayOnline && apiStatus.hasApiKey !== false) {
                        return (
                          <span className="text-emerald-300 font-semibold flex items-center space-x-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-400" />
                            <span>{`Aktywna (${apiStatus.model})`}</span>
                          </span>
                        );
                      }
                      if (isGatewayOnline) {
                        return (
                          <span className="text-sky-300 font-semibold flex items-center space-x-1.5">
                            <span className="w-2 h-2 rounded-full bg-sky-400" />
                            <span>{`Połączono (${apiStatus.model})`}</span>
                          </span>
                        );
                      }
                      if (apiStatus.status === 'checking') {
                        return (
                          <span className="text-amber-300 font-semibold flex items-center space-x-1.5">
                            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                            <span>Trwa łączenie…</span>
                          </span>
                        );
                      }
                      return (
                        <span className="text-rose-300 font-semibold flex items-center space-x-1.5">
                          <span className="w-2 h-2 rounded-full bg-rose-400" />
                          <span>Brak połączenia</span>
                        </span>
                      );
                    })()}
                  </div>
                </div>
              </div>
            )}
          </div>
          )}
      </main>

      {/* Komunikat statusu operacji w Ustawieniach */}
      {settingsStatusNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-[10040] max-w-sm px-4 py-3 rounded-2xl smoked-liquid-glass border border-emerald-400/35 text-xs font-medium text-emerald-200 shadow-2xl flex items-center gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{settingsStatusNotice}</span>
        </div>
      )}

      {/* Okno potwierdzenia operacji usuwania/resetu w stylu Apple Liquid Glass */}
      {typeof document !== 'undefined' &&
        settingsActionConfirm &&
        createPortal(
          <AnimatePresence>
            <motion.div
              key="settings-confirm-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setSettingsActionConfirm(null)}
              className="fixed inset-0 z-[10050] bg-slate-950/65 backdrop-blur-md flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="settings-confirm-title"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 8 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md rounded-3xl smoked-liquid-glass border border-white/15 p-5 sm:p-6 shadow-2xl space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-rose-500/15 border border-rose-400/35 flex items-center justify-center text-rose-400 shrink-0">
                      <Trash2 className="w-5 h-5" />
                    </div>
                    <h3 id="settings-confirm-title" className="text-sm sm:text-base font-bold text-white leading-snug">
                      {settingsActionConfirm.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettingsActionConfirm(null)}
                    className="w-8 h-8 rounded-full smoked-liquid-glass border border-white/15 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
                    aria-label="Zamknij"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {settingsActionConfirm.description}
                </p>

                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setSettingsActionConfirm(null)}
                    className="px-4 py-2.5 rounded-full smoked-liquid-glass border border-white/15 text-xs font-semibold text-slate-200 hover:text-white transition-colors cursor-pointer"
                  >
                    Anuluj
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const action = settingsActionConfirm;
                      setSettingsActionConfirm(null);
                      await action.onConfirm();
                    }}
                    className="px-5 py-2.5 rounded-full bg-rose-500/85 hover:bg-rose-500 border border-rose-400/50 text-xs font-bold text-white shadow-lg shadow-rose-950/40 transition-colors cursor-pointer"
                  >
                    {settingsActionConfirm.confirmLabel}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
