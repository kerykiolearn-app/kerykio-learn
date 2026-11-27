import React, { useState, useEffect, useRef, Suspense } from 'react';
import { retryableLazy } from './utils/lazyWithRetry';
import {
  ActiveTab,
  UserSettings,
  Conversation,
  ChatMessage,
  UserProgress,
  UserProfile,
  UserAccount,
  Attachment,
  LearningSubSection,
  AuthState,
  UserMemoryItem,
  LearningGoal,
  StepByStepGuide,
  TechDiagnosis,
  MistakeHandoffContext,
  SendMessageOptions,
  TutorAgentMode
} from './types';
import { resolveTutorSessionIdentity } from './utils/tutorSessionIdentity';
import { aiService } from './services/aiService';
import { Sidebar } from './components/layout/Sidebar';
import { authService } from './services/authService';
import {
  isProfilePersonalized,
  resetNonPersonalizedSessionData,
  scrubNonPersonalizedStorage,
  setSessionMode,
  syncSessionModeFromProfile
} from './services/modeIsolation';
import { devicePreferencesService } from './services/devicePreferencesService';
import { safeSetLocalStorageItem } from './utils/storageQuota';
import {
  navigationHistory,
  parseNavigationHash,
  isSpecialShareUrl
} from './services/navigationHistory';
import {
  parseLearningSubRoute,
  parseProfileSubRoute
} from './utils/moduleRoutes';

// Leniwe ładowanie głównych widoków i modali — przy starcie pobierany jest tylko aktywny widok,
// a pozostałe moduły dogrywane są po wyrenderowaniu ekranu w tle podczas bezczynności przeglądarki.
const loadChatView = () => import('./components/chat/ChatView').then((m) => ({ default: m.ChatView }));
if (typeof window !== 'undefined') {
  // Rozpocznij pobieranie domyślnego widoku Czatu równolegle z inicjalizacją App.tsx (eliminuje podwójny waterfall)
  void loadChatView().catch(() => {});
}
const loadTutorView = () => import('./components/tutor/TutorView').then((m) => ({ default: m.TutorView }));
const loadFullHistoryView = () =>
  import('./components/history/FullHistoryView').then((m) => ({ default: m.FullHistoryView }));
const loadLearningView = () =>
  import('./components/learning/LearningView').then((m) => ({ default: m.LearningView }));
const loadHelpView = () => import('./components/help/HelpView').then((m) => ({ default: m.HelpView }));
const loadSupportView = () => import('./components/support/SupportView').then((m) => ({ default: m.SupportView }));
const loadSettingsView = () =>
  import('./components/settings/SettingsView').then((m) => ({ default: m.SettingsView }));
const loadProfileView = () =>
  import('./components/profile/ProfileView').then((m) => ({ default: m.ProfileView }));
const loadOnboardingModal = () =>
  import('./components/profile/OnboardingModal').then((m) => ({ default: m.OnboardingModal }));
const loadAuthModal = () => import('./components/auth/AuthModal').then((m) => ({ default: m.AuthModal }));

const ChatView = retryableLazy(loadChatView);
const TutorView = retryableLazy(loadTutorView);
const FullHistoryView = retryableLazy(loadFullHistoryView);
const LearningView = retryableLazy(loadLearningView);
const HelpView = retryableLazy(loadHelpView);
const SupportView = retryableLazy(loadSupportView);
const SettingsView = retryableLazy(loadSettingsView);
const ProfileView = retryableLazy(loadProfileView);
const OnboardingModal = retryableLazy(loadOnboardingModal);
const AuthModal = retryableLazy(loadAuthModal);

const ViewLoadingFallback: React.FC = () => (
  <div className="flex-1 h-full w-full flex flex-col items-center justify-center gap-3 text-slate-300/80 select-none">
    <div className="w-8 h-8 rounded-full border-2 border-indigo-400/25 border-t-indigo-400 animate-spin" />
    <span className="text-xs font-medium tracking-wide text-slate-400">Wczytywanie widoku…</span>
  </div>
);
import { profileService } from './services/profileService';
import { activityService } from './services/activityService';
import { statisticsService } from './services/statisticsService';
import { studyTimerService } from './services/studyTimerService';
import { goalService } from './services/goalService';
import { memoryService } from './services/memoryService';
import { notificationService, InAppNotificationItem } from './services/notificationService';
import { learningPlanService } from './services/learningPlanService';
import { userCloudSyncService } from './services/userCloudSyncService';
import { extractClientPairingToken, isAccountConnectionInProgress } from './services/existingAccountConnect';
import { ensureAccountSyncAdaptersRegistered } from './services/accountSyncAdapters';
import { mergeAccountProgress, mergeConversations } from './utils/accountSyncMerge';
import {
  backgroundTaskService,
  type PersistentHelpHistoryItem,
  type PersistentSupportHistoryItem
} from './services/backgroundTaskService';
import { speechService } from './services/speechService';
import { soundEffects } from './utils/soundEffects';
import { applyProfileToUserSettings } from './utils/profileTutorSync';
import { ViewErrorBoundary } from './components/common/ViewErrorBoundary';
import { Bell, X, Sparkles, BookOpen, ArrowRight, ShieldAlert } from 'lucide-react';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { screenReader } from './services/screenReaderService';
import { applyThemeWithTransitionFreeze } from './utils/themeUtils';
import { ProductTutorialOverlay } from './components/tutorial/ProductTutorialOverlay';
import { PresentationDirectorOverlay } from './components/presentation/PresentationDirectorOverlay';
import type { SettingsSection } from './types';

const STORAGE_CONVERSATIONS = 'kerykio_learn_conversations_v3';

function getConversationStorageKey(acc: UserAccount | null): string {
  if (acc && !acc.isGuest && acc.id) {
    return `kerykio_user_${acc.id}_conversations_v4`;
  }
  return 'kerykio_guest_conversations_v4';
}

function getSettingsStorageKey(acc: UserAccount | null): string {
  if (acc && !acc.isGuest && acc.id) {
    return `kerykio_user_${acc.id}_settings_v4`;
  }
  return 'kerykio_guest_settings_v4';
}

function getProgressStorageKey(acc: UserAccount | null): string {
  if (acc && !acc.isGuest && acc.id) {
    return `kerykio_user_${acc.id}_progress_v4`;
  }
  return 'kerykio_guest_progress_v4';
}

const DEFAULT_USER_SETTINGS: UserSettings = {
  educationLevel: 'auto',
  responseStyle: 'auto',
  fontSize: 'standard',
  theme: 'dark',
  contrast: 'standard',
  reducedMotion: false,
  deletedMotion: false,
  screenReaderAnnouncements: true,
  screenReaderSpeech: false,
  keyboardNavigation: true,
  backendUrl: '',
  autoSpeak: false,
  speakRate: 1.0
};

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    if (typeof window !== 'undefined') {
      return navigationHistory.peekCurrentOrLocationSnapshot('chat').tab;
    }
    return 'chat';
  });
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [isLoading, setIsLoading] = useState(false);

  // Stan autoryzacji do neutralnego stanu wczytywania (brak migotania cudzego profilu)
  const [authState, setAuthState] = useState<AuthState>(() => authService.getAuthState());

  // Konto użytkownika (zawsze zsynchronizowane z authService)
  const [account, setAccount] = useState<UserAccount | null>(() => authService.getCurrentAccount());

  // Profil użytkownika zsynchronizowany z ProfileService
  const [profile, setProfile] = useState<UserProfile>(() => {
    const initial = profileService.getProfile();
    syncSessionModeFromProfile(initial);
    return initial;
  });
  const isPersonalizedSession =
    isProfilePersonalized(profile) ||
    Boolean(account && !account.isGuest && authState === 'AUTHENTICATED');
  const [ephemeralConversation, setEphemeralConversation] = useState<Conversation | null>(null);

  // Modale (zapobieganie ponownemu otwieraniu onboardingu po odświeżeniu strony)
  const [pendingQrPairToken, setPendingQrPairToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const token = extractClientPairingToken(window.location.href);
      if (token) {
        const cleanUrl = `${window.location.pathname}${window.location.hash && !window.location.hash.includes('pair=') ? window.location.hash : ''}`;
        window.history.replaceState(window.history.state, '', cleanUrl || '/');
        return token;
      }
    } catch {}
    return null;
  });

  const [isOnboardingOpen, setIsOnboardingOpen] = useState(() => {
    if (pendingQrPairToken) {
      return true;
    }
    if (typeof window !== 'undefined' && localStorage.getItem('kerykio_learn_skipped_onboarding') === 'true') {
      return false;
    }
    const prof = profileService.getProfile();
    const acc = authService.getCurrentAccount();
    if (prof.isPersonalized || prof.onboardingCompleted || (prof.preferredName && prof.preferredName.trim().length > 0)) {
      return false;
    }
    if (acc && !acc.isGuest) {
      return false;
    }
    return !prof.onboardingCompleted;
  });
  const [onboardingInitialView, setOnboardingInitialView] = useState<'choice' | 'wizard' | 'existing_account' | null>(null);
  const [onboardingInitialTab, setOnboardingInitialTab] = useState<'recovery' | 'qr' | null>(null);
  const [onboardingAutoScanQr, setOnboardingAutoScanQr] = useState<boolean>(false);
  const manualOnboardingOpenedRef = useRef<boolean>(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(() => authService.getLastSessionError());
  const [profileInitialTab, setProfileInitialTab] = useState<
    'profile' | 'education' | 'interests_goals' | 'statistics' | undefined
  >(() => {
    if (typeof window !== 'undefined') {
      const parsed = parseNavigationHash(window.location.hash);
      if (parsed.valid && parsed.tab === 'profile' && parsed.subRoute) {
        return parseProfileSubRoute(parsed.subRoute, 'profile');
      }
    }
    return undefined;
  });
  const [pendingChatPrompt, setPendingChatPrompt] = useState<string | null>(null);
  const [tutorialSettingsSection, setTutorialSettingsSection] = useState<SettingsSection | undefined>(undefined);
  const [tutorialSettingsVersion, setTutorialSettingsVersion] = useState<number>(0);
  const [tutorialProfileTab, setTutorialProfileTab] = useState<
    'profile' | 'education' | 'interests_goals' | 'statistics' | undefined
  >(undefined);
  const [tutorialProfileVersion, setTutorialProfileVersion] = useState<number>(0);


  // Ustawienia aplikacji (Dostępność, Motyw, Kontrast, Czcionka — tryb bez personalizacji zawsze startuje domyślnie w motywie ciemnym)
  const [settings, setSettings] = useState<UserSettings>(() => {
    const initialProf = profileService.getProfile();
    if (typeof window !== 'undefined') {
      if (!isProfilePersonalized(initialProf)) {
        try {
          localStorage.removeItem('kerykio_guest_settings_v4');
        } catch {}
        return applyProfileToUserSettings({ ...DEFAULT_USER_SETTINGS }, initialProf);
      }
      const key = getSettingsStorageKey(account);
      const saved = localStorage.getItem(key);
      let baseSettings = { ...DEFAULT_USER_SETTINGS };
      if (saved) {
        try {
          baseSettings = { ...baseSettings, ...JSON.parse(saved) };
        } catch {}
      }
      const withDevicePrefs = devicePreferencesService.mergeDeviceLocalIntoSettings(
        baseSettings,
        account,
        initialProf
      );
      return applyProfileToUserSettings(withDevicePrefs, initialProf);
    }
    return applyProfileToUserSettings({ ...DEFAULT_USER_SETTINGS }, initialProf);
  });

  // Postęp użytkownika (XP i dzienna passa)
  const [progress, setProgress] = useState<UserProgress>(() => {
    if (!isProfilePersonalized(profileService.getProfile())) {
      return {
        xp: 0,
        level: 1,
        streakDays: 0,
        lastActiveDate: new Date().toISOString().split('T')[0],
        completedSessions: 0
      };
    }
    if (typeof window !== 'undefined') {
      const key = getProgressStorageKey(account);
      const saved = localStorage.getItem(key);
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch {}
      }
    }
    return {
      xp: 20,
      level: 1,
      streakDays: 1,
      lastActiveDate: new Date().toISOString().split('T')[0],
      completedSessions: 0
    };
  });

  // Historia konwersacji (brak sztucznych fikcyjnych danych; w trybie bez personalizacji zawsze pusta)
  const [conversations, setConversations] = useState<Conversation[]>(() => {
    if (!isProfilePersonalized(profileService.getProfile())) {
      return [];
    }
    if (typeof window !== 'undefined') {
      const key = getConversationStorageKey(account);
      const saved = localStorage.getItem(key);
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch {}
      }
    }
    return [];
  });

  const activeChatList = isPersonalizedSession
    ? conversations
    : (ephemeralConversation ? [ephemeralConversation] : []);

  const updateActiveChatList = (updater: (prev: Conversation[]) => Conversation[]) => {
    if (!isPersonalizedSession) {
      setEphemeralConversation((prev) => {
        const base = prev ? [prev] : [];
        const next = updater(base);
        return next.find((c) => c.type !== 'tutor' && !c.id.startsWith('tutor-')) || next[0] || null;
      });
      return;
    }
    setConversations(updater);
  };

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [isConversationFromHistory, setIsConversationFromHistory] = useState<boolean>(false);
  const [isExplicitNewChat, setIsExplicitNewChat] = useState<boolean>(false);
  const [tutorInitialTopic, setTutorInitialTopic] = useState<string | null>(null);
  const [tutorMistakeContext, setTutorMistakeContext] = useState<MistakeHandoffContext | null>(null);
  const [learningInitialSubSection, setLearningInitialSubSection] = useState<LearningSubSection>(() => {
    if (typeof window !== 'undefined') {
      const snap = navigationHistory.peekCurrentOrLocationSnapshot('chat');
      if (snap.tab === 'learning' && snap.subRoute) {
        return parseLearningSubRoute(snap.subRoute, snap.nestedState).subSection || 'nauka';
      }
    }
    return 'nauka';
  });
  const [learningTargetDeckId, setLearningTargetDeckId] = useState<string | null>(null);
  const [learningTargetDeckFallback, setLearningTargetDeckFallback] = useState<{
    cardId?: string;
    deckTitle?: string;
  } | null>(null);
  const [learningTargetQuizId, setLearningTargetQuizId] = useState<string | null>(null);
  const [learningTargetPlanId, setLearningTargetPlanId] = useState<string | null>(null);
  const chatTimerSessionRef = useRef<{ sessionId: string; convId: string | null } | null>(null);
  const conversationsRef = useRef<Conversation[]>(conversations);
  conversationsRef.current = conversations;
  const progressRef = useRef<UserProgress>(progress);
  progressRef.current = progress;
  const lastSyncedConversationsJsonRef = useRef<string>(JSON.stringify(conversations));
  const lastSyncedProgressJsonRef = useRef<string>(JSON.stringify(progress));
  const lastConvSyncAccountRef = useRef<string>(account && !account.isGuest ? account.id : '__guest__');
  const knownConvIdsRef = useRef<Set<string>>(new Set(conversations.map((c) => c.id)));
  const lastProgSyncAccountRef = useRef<string>(account && !account.isGuest ? account.id : '__guest__');

  // Stage 9: Po załadowaniu/odświeżeniu aplikacji zawsze przywracamy domyślny tryb STANDARD_MAYA na serwerze
  useEffect(() => {
    void fetch('/api/tutor/maya/mode', {
      method: 'POST',
      headers: aiService.getRequestHeaders(),
      body: JSON.stringify({ agentMode: 'STANDARD_MAYA' })
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    const unregisterServiceAdapters = ensureAccountSyncAdaptersRegistered();
    const unregisterConversationsAdapter = userCloudSyncService.registerSyncAdapter({
      key: 'conversations',
      collectLocal: () =>
        conversationsRef.current.map((conv) => ({
          ...conv,
          messages: Array.isArray(conv.messages)
            ? conv.messages.map((msg) => {
                const isTransientMemory = msg.memoryStatus === 'saving' || msg.memoryStatus === 'deleting';
                const isTransientGoal = msg.goalStatus === 'deleting';
                if (!isTransientMemory && !isTransientGoal) return msg;
                return {
                  ...msg,
                  memoryStatus: isTransientMemory ? undefined : msg.memoryStatus,
                  goalStatus: isTransientGoal ? undefined : msg.goalStatus
                };
              })
            : conv.messages
        })),
      applyRemote: (data: any) => {
        const remote = data?.conversations;
        const deletedIds = userCloudSyncService.getDeletedIdsForMerge<Conversation>(
          'conversations',
          data,
          Array.isArray(remote) ? remote : undefined,
          (c) => String(c?.id || ''),
          (c) => c?.updatedAt
        );
        if (!Array.isArray(remote) && deletedIds.size === 0) return;
        setConversations((prev) => {
          const merged = mergeConversations(Array.isArray(remote) ? remote : [], prev, {
            deletedIds,
            preferIncoming: userCloudSyncService.shouldPreferServerOnConflict('conversations')
          }) as Conversation[];
          lastSyncedConversationsJsonRef.current = JSON.stringify(merged);
          knownConvIdsRef.current = new Set(merged.map((c) => c.id));
          return merged;
        });
      }
    });
    const unregisterProgressAdapter = userCloudSyncService.registerSyncAdapter({
      key: 'progress',
      collectLocal: () => progressRef.current,
      applyRemote: (data: any) => {
        const remote = data?.progress;
        if (!remote || typeof remote !== 'object') return;
        setProgress((prev) => {
          const merged = (mergeAccountProgress(remote, prev) || prev) as UserProgress;
          lastSyncedProgressJsonRef.current = JSON.stringify(merged);
          return merged;
        });
      }
    });

    const handleTutorConversationsUpdated = (e?: Event) => {
      const currentAcc = authService.getCurrentAccount();
      if (!currentAcc || currentAcc.isGuest || !currentAcc.id) return;
      try {
        const raw = localStorage.getItem(getConversationStorageKey(currentAcc));
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setConversations((prev) => mergeConversations(parsed, prev) as Conversation[]);
          const customDetail = (e as CustomEvent | undefined)?.detail;
          if (customDetail?.immediate && !userCloudSyncService.isCurrentlyApplyingRemote()) {
            userCloudSyncService.markDirty('conversations', { immediate: true });
          }
        }
      } catch {}
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('kerykio-conversations-updated', handleTutorConversationsUpdated);
    }

    userCloudSyncService.init();

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('kerykio-conversations-updated', handleTutorConversationsUpdated);
      }
      unregisterConversationsAdapter();
      unregisterProgressAdapter();
      unregisterServiceAdapters();
    };
  }, []);

  useEffect(() => {
    const accountKey = account && !account.isGuest ? account.id : '__guest__';
    const serialized = JSON.stringify(conversations);
    const currentIds = new Set(conversations.map((c) => c.id));
    if (accountKey !== lastConvSyncAccountRef.current) {
      lastConvSyncAccountRef.current = accountKey;
      lastSyncedConversationsJsonRef.current = serialized;
      knownConvIdsRef.current = currentIds;
      return;
    }
    if (serialized === lastSyncedConversationsJsonRef.current) {
      knownConvIdsRef.current = currentIds;
      return;
    }
    knownConvIdsRef.current = currentIds;
    lastSyncedConversationsJsonRef.current = serialized;
    if (!isPersonalizedSession || !account || account.isGuest) return;
    // Never infer deletions from state diffs (prevents multi-device hydration races from wiping server history).
    // Explicit user deletions are recorded directly in handleDeleteConversation / handleClear* handlers.
    if (!userCloudSyncService.isCurrentlyApplyingRemote() && conversations.length > 0) {
      userCloudSyncService.markDirty('conversations');
    }
  }, [conversations, isPersonalizedSession, account]);

  useEffect(() => {
    const accountKey = account && !account.isGuest ? account.id : '__guest__';
    const serialized = JSON.stringify(progress);
    if (accountKey !== lastProgSyncAccountRef.current) {
      lastProgSyncAccountRef.current = accountKey;
      lastSyncedProgressJsonRef.current = serialized;
      return;
    }
    if (serialized === lastSyncedProgressJsonRef.current) return;
    lastSyncedProgressJsonRef.current = serialized;
    if (!isPersonalizedSession || !account || account.isGuest) return;
    if (!userCloudSyncService.isCurrentlyApplyingRemote()) {
      userCloudSyncService.markDirty('progress');
    }
  }, [progress, isPersonalizedSession, account]);

  // Rozłożone w czasie dogrywanie pozostałych widoków w tle po pierwszym wyrenderowaniu
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const conn = (navigator as any).connection;
    if (
      conn?.saveData ||
      conn?.effectiveType === 'slow-2g' ||
      conn?.effectiveType === '2g' ||
      conn?.effectiveType === '3g'
    ) {
      return;
    }
    const isCoarseOrCompactViewport =
      window.innerWidth < 1024 ||
      Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    const isRemoteDevHost =
      import.meta.env.DEV &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1';
    if (isCoarseOrCompactViewport || isRemoteDevHost) {
      return;
    }

    const prefetchQueue: Array<() => Promise<unknown>> = [
      loadChatView,
      loadTutorView,
      loadLearningView,
      loadFullHistoryView,
      loadSettingsView,
      loadProfileView,
      loadHelpView,
      loadSupportView,
      loadAuthModal,
      loadOnboardingModal
    ];

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let idx = 0;

    const scheduleNext = (delayMs: number) => {
      if (cancelled || idx >= prefetchQueue.length) return;
      timerId = setTimeout(() => {
        if (cancelled) return;
        const loader = prefetchQueue[idx++];
        const runLoad = () => {
          if (cancelled) return;
          void loader().catch(() => {});
          scheduleNext(650);
        };
        if (typeof (window as any).requestIdleCallback === 'function') {
          (window as any).requestIdleCallback(runLoad, { timeout: 2000 });
        } else {
          runLoad();
        }
      }, delayMs);
    };

    scheduleNext(1000);

    return () => {
      cancelled = true;
      if (timerId !== null) clearTimeout(timerId);
    };
  }, []);

  // Obsługa otwierania udostępnionego czatu z linku (#shared-chat=... lub ?shared-chat=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const checkAndLoadSharedChat = async () => {
      let shareId: string | null = null;
      // 1. Sprawdź parametry zapytania (search params np. ?shared-chat=... lub ?shareId=...)
      if (window.location.search) {
        const searchParams = new URLSearchParams(window.location.search);
        shareId = searchParams.get('shared-chat') || searchParams.get('shareId') || searchParams.get('id');
      }
      // 2. Sprawdź hash URL (np. #shared-chat=... lub #shareId=...)
      if (!shareId && window.location.hash) {
        const hash = window.location.hash;
        if (hash.includes('shared-chat=')) {
          shareId = hash.split('shared-chat=')[1]?.split('&')[0]?.split('?')[0];
        } else if (hash.includes('shareId=')) {
          shareId = hash.split('shareId=')[1]?.split('&')[0]?.split('?')[0];
        } else if (hash.includes('id=')) {
          shareId = hash.split('id=')[1]?.split('&')[0]?.split('?')[0];
        }
      }

      if (!shareId) return;
      shareId = decodeURIComponent(shareId).trim().replace(/\/+$/, '');
      if (!shareId) return;

      try {
        let chatData: any = null;

        // 1. Próba pobrania z backendu API (/api/chat/share/:shareId)
        try {
          const resp = await fetch(`/api/chat/share/${encodeURIComponent(shareId)}`);
          if (resp.ok) {
            const data = await resp.json();
            if (data?.chat && Array.isArray(data.chat.messages)) {
              chatData = data.chat;
            }
          }
        } catch (fetchErr) {
          console.warn('[ChatShare] Błąd połączenia z /api/chat/share:', fetchErr);
        }

        // 2. Fallback do localStorage (jeśli czat udostępniono lokalnie lub brak połączenia z siecią)
        if (!chatData) {
          try {
            const cached = localStorage.getItem(`kerykio_shared_chat_${shareId}`);
            if (cached) {
              const parsed = JSON.parse(cached);
              if (parsed?.chat && Array.isArray(parsed.chat.messages)) {
                chatData = parsed.chat;
              } else if (Array.isArray(parsed?.messages)) {
                chatData = parsed;
              }
            }
          } catch {}
        }

        // 3. Fallback do istniejącej konwersacji (jeśli shareId odpowiada ID rozmowy w bieżącej instancji)
        if (!chatData) {
          const localConv = conversations.find((c) => c.id === shareId);
          if (localConv && Array.isArray(localConv.messages) && localConv.messages.length > 0) {
            chatData = {
              title: localConv.title,
              messages: localConv.messages
            };
          }
        }

        if (chatData && Array.isArray(chatData.messages) && chatData.messages.length > 0) {
          // Tworzymy nową, niezależną kopię (fork) czatu dla obecnego użytkownika
          const forkedId = `fork_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          const forkedTitle = chatData.title || 'Udostępniony czat';
          const forkedMessages = chatData.messages.map((m: any) => ({
            ...m,
            id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
          }));

          const nowStr = new Date().toISOString();
          const forkedConversation: Conversation = {
            id: forkedId,
            title: forkedTitle,
            messages: forkedMessages,
            createdAt: nowStr,
            updatedAt: nowStr,
            type: 'chat'
          };

          updateActiveChatList((prev) => [forkedConversation, ...prev.filter((c) => c.id !== forkedId)]);
          setActiveConversationId(forkedId);
          setIsExplicitNewChat(false);
          setActiveTab('chat');
          soundEffects.play('notification');

          // Czyszczenie parametru udostępniania z paska adresu przez wspólny koordynator historii
          navigationHistory.replaceView({ tab: 'chat', conversationId: forkedId, overlay: null, subRoute: null });
        } else {
          console.warn('[ChatShare] Nie znaleziono zawartości dla udostępnionego czatu:', shareId);
        }
      } catch (e) {
        console.warn('Nie udało się pobrać udostępnionego czatu:', e);
      }
    };

    const checkAndLoadSharedHelpGuide = async () => {
      let shareId: string | null = null;
      if (window.location.search) {
        const searchParams = new URLSearchParams(window.location.search);
        shareId = searchParams.get('shared-help') || searchParams.get('helpShare') || searchParams.get('guideShare');
      }
      if (!shareId && window.location.hash) {
        const hash = window.location.hash;
        if (hash.includes('shared-help=')) {
          shareId = hash.split('shared-help=')[1]?.split('&')[0]?.split('?')[0];
        } else if (hash.includes('help?share=')) {
          shareId = hash.split('help?share=')[1]?.split('&')[0]?.split('?')[0];
        }
      }
      if (!shareId) return;
      shareId = decodeURIComponent(shareId).trim().replace(/\/+$/, '');
      if (!shareId) return;

      try {
        const sharedGuide = await aiService.getSharedHelpGuide(shareId);
        if (sharedGuide) {
          setActiveTab('help');
          backgroundTaskService.completeHelpTask(sharedGuide);
        }
      } catch (err) {
        console.warn('Nie udało się załadować udostępnionego przewodnika:', err);
      }
    };

    checkAndLoadSharedChat();
    checkAndLoadSharedHelpGuide();

    const checkAndLoadSharedSupportReport = async () => {
      let shareId: string | null = null;
      if (window.location.search) {
        const searchParams = new URLSearchParams(window.location.search);
        shareId = searchParams.get('supportShare') || searchParams.get('shared-support');
      }
      if (!shareId && window.location.hash) {
        const hash = window.location.hash;
        if (hash.includes('shared-support=')) {
          shareId = hash.split('shared-support=')[1]?.split('&')[0]?.split('?')[0];
        } else if (hash.includes('support?share=')) {
          shareId = hash.split('support?share=')[1]?.split('&')[0]?.split('?')[0];
        }
      }
      if (!shareId) return;
      shareId = decodeURIComponent(shareId).trim().replace(/\/+$/, '');
      if (!shareId) return;

      try {
        const sharedReport = await aiService.getSharedSupportReport(shareId);
        if (sharedReport) {
          setActiveTab('support');
          backgroundTaskService.completeSupportTask(sharedReport);
          navigationHistory.replaceView({ tab: 'support', conversationId: null, overlay: null });
        }
      } catch (err) {
        console.warn('Nie udało się wczytać udostępnionego raportu diagnozy:', err);
      }
    };

    checkAndLoadSharedSupportReport();
    const handleUrlHashChange = () => {
      checkAndLoadSharedChat();
      checkAndLoadSharedHelpGuide();
      checkAndLoadSharedSupportReport();
    };
    window.addEventListener('hashchange', handleUrlHashChange);
    return () => window.removeEventListener('hashchange', handleUrlHashChange);
  }, []);

  // Przejście do Centrum Nauki z określoną podsekcją (np. fiszki, quizy lub plany nauki) oraz opcjonalną talią, quizem lub planem
  const handleNavigateToLearning = (
    subSection?: LearningSubSection,
    deckId?: string,
    planId?: string,
    options?: { cardId?: string; deckTitle?: string; quizId?: string }
  ) => {
    if (subSection) {
      setLearningInitialSubSection(subSection);
    }
    setLearningTargetDeckId(deckId || null);
    setLearningTargetDeckFallback(
      options?.cardId || options?.deckTitle
        ? { cardId: options.cardId, deckTitle: options.deckTitle }
        : null
    );
    setLearningTargetQuizId(options?.quizId || null);
    setLearningTargetPlanId(planId || null);
    setActiveTab('learning');
  };

  // Precyzyjne przekierowanie do konkretnego widoku lub konkretnej konwersacji z historii / statystyk
  const handleNavigateToTab = (
    tab: 'chat' | 'tutor' | 'learning' | 'settings' | 'profile',
    options?: { conversationId?: string; topicHint?: string; timestamp?: string }
  ) => {
    if ((tab === 'chat' || tab === 'tutor') && (options?.conversationId || options?.topicHint)) {
      const targetId = options?.conversationId;
      const normalizedHint = options?.topicHint?.trim().toLowerCase() || '';
      const isTutorTarget = tab === 'tutor';

      const matchedById = targetId
        ? conversations.find(
            (c) =>
              c.id === targetId ||
              (isTutorTarget && c.metadata?.elevenlabsConversationId === targetId)
          )
        : undefined;

      const matchedByHint =
        !matchedById && normalizedHint
          ? conversations
              .filter((c) => (isTutorTarget ? c.type === 'tutor' || c.id.startsWith('tutor-') : c.type !== 'tutor' && !c.id.startsWith('tutor-')))
              .sort((a, b) => {
                if (!options?.timestamp) return 0;
                const targetTs = new Date(options.timestamp).getTime();
                const diffA = Math.abs(new Date(a.updatedAt || a.createdAt).getTime() - targetTs);
                const diffB = Math.abs(new Date(b.updatedAt || b.createdAt).getTime() - targetTs);
                return diffA - diffB;
              })
              .find(
                (c) =>
                  c.title?.trim().toLowerCase() === normalizedHint ||
                  c.detectedTopic?.trim().toLowerCase() === normalizedHint ||
                  c.title?.trim().toLowerCase().includes(normalizedHint)
              )
          : undefined;

      const resolvedConv = matchedById || matchedByHint;
      if (resolvedConv) {
        handleSelectConversation(resolvedConv.id);
        return;
      }
      if (tab === 'chat') {
        setIsConversationFromHistory(false);
        setActiveConversationId(null);
      }
    }
    setActiveTab(tab as any);
  };

  // Lekki stoper czasu rzeczywistego w tle dla aktywnej karty Czatu AI (prawdziwe sekundy zamiast estymat 20s/wiadomość)
  useEffect(() => {
    if (!isPersonalizedSession) {
      if (chatTimerSessionRef.current) {
        const snap = studyTimerService.getSnapshot();
        if (snap && snap.sessionId === chatTimerSessionRef.current.sessionId) {
          studyTimerService.stopSession();
        }
        chatTimerSessionRef.current = null;
      }
      return;
    }
    if (activeTab !== 'chat') {
      if (chatTimerSessionRef.current) {
        const snap = studyTimerService.getSnapshot();
        if (snap && snap.sessionId === chatTimerSessionRef.current.sessionId) {
          studyTimerService.stopSession();
        }
        chatTimerSessionRef.current = null;
      }
      return;
    }

    const activeConv = activeConversationId
      ? conversations.find((c) => c.id === activeConversationId)
      : undefined;

    if (
      chatTimerSessionRef.current &&
      chatTimerSessionRef.current.convId === null &&
      activeConversationId
    ) {
      chatTimerSessionRef.current.convId = activeConversationId;
      studyTimerService.updateMetadata({
        convId: activeConversationId,
        subject: activeConv?.detectedSubject || undefined,
        topic: activeConv?.detectedTopic || activeConv?.title || 'Czat edukacyjny AI'
      });
      return;
    }

    if (
      chatTimerSessionRef.current &&
      chatTimerSessionRef.current.convId === (activeConversationId || null)
    ) {
      return;
    }

    if (chatTimerSessionRef.current) {
      const snap = studyTimerService.getSnapshot();
      if (snap && snap.sessionId === chatTimerSessionRef.current.sessionId) {
        studyTimerService.stopSession();
      }
      chatTimerSessionRef.current = null;
    }

    const sessionId = `chat-${activeConversationId || 'draft'}-${Date.now()}`;
    chatTimerSessionRef.current = {
      sessionId,
      convId: activeConversationId || null
    };
    studyTimerService.startSession({
      sessionId,
      module: 'chat',
      convId: activeConversationId || undefined,
      subject: activeConv?.detectedSubject || undefined,
      topic: activeConv?.detectedTopic || activeConv?.title || 'Czat edukacyjny AI'
    });
  }, [activeTab, activeConversationId, isPersonalizedSession]);

  useEffect(() => {
    syncSessionModeFromProfile(profile);
    if (!isPersonalizedSession) {
      scrubNonPersonalizedStorage();
    } else if (profile.uniqueStudentId && !authService.isAuthenticated()) {
      void profileService.ensureBackendSession();
    }
  }, [isPersonalizedSession, profile.uniqueStudentId]);

  useEffect(() => {
    return () => {
      if (chatTimerSessionRef.current) {
        const snap = studyTimerService.getSnapshot();
        if (snap && snap.sessionId === chatTimerSessionRef.current.sessionId) {
          studyTimerService.stopSession();
        }
        chatTimerSessionRef.current = null;
      }
    };
  }, []);

  // Dodawanie interaktywnego elementu (Quiz, Fiszki lub Przepytaj mnie) do strumienia rozmowy
  const handleAddInteractiveMessage = (
    text: string,
    interactiveElement: ChatMessage['interactiveElement'],
    conversationId?: string
  ) => {
    // 1. Zidentyfikuj rozmowę, w której element został wywołany (priorytet ma conversationId z widoku)
    const ownerConv =
      (conversationId && activeChatList.find((c) => c.id === conversationId)) ||
      (activeConversationId && activeChatList.find((c) => c.id === activeConversationId && c.type !== 'tutor')) ||
      (currentConversation && currentConversation.type !== 'tutor' ? currentConversation : undefined) ||
      activeChatList.find((c) => c.type !== 'tutor' && !c.id.startsWith('tutor-'));

    const targetConv = ownerConv;
    const targetConvId = targetConv?.id || conversationId || activeConversationId || `conv-${Date.now()}`;
    const cleanTitle =
      interactiveElement?.title?.trim().slice(0, 42) || targetConv?.title || 'Sesja interaktywna';
    const newMsg: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sender: 'assistant',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      interactiveElement
    };

    if (activeConversationId !== targetConvId) {
      setActiveConversationId(targetConvId);
    }
    setIsExplicitNewChat(false);

    updateActiveChatList((prev) => {
      const exists = prev.some((c) => c.id === targetConvId);
      if (!exists) {
        // Jeśli rozmowa jeszcze nie była formalnie zserializowana na liście, dołącz do niej bieżące wiadomości!
        const existingMessages = currentMessages && currentMessages.length > 0 ? currentMessages : [];
        return [
          {
            id: targetConvId,
            title: cleanTitle,
            type: 'chat',
            createdAt: new Date().toISOString(),
            messages: [...existingMessages, newMsg],
            updatedAt: new Date().toLocaleString()
          },
          ...prev
        ];
      }
      return prev.map((c) => {
        if (c.id !== targetConvId) return c;
        // Zabezpieczenie przed podwójnym dodaniem tego samego elementu interaktywnego
        const lastMsg = c.messages[c.messages.length - 1];
        if (
          lastMsg &&
          lastMsg.interactiveElement?.type === interactiveElement?.type &&
          lastMsg.interactiveElement?.title === interactiveElement?.title &&
          interactiveElement?.type !== 'questioning'
        ) {
          return c;
        }
        return {
          ...c,
          messages: [...c.messages, newMsg],
          updatedAt: new Date().toLocaleString()
        };
      });
    });
  };

  // Aktualizacja stanu interaktywnego elementu (np. postęp sesji „Przepytaj mnie”)
  const handleUpdateInteractiveMessage = (
    messageId: string,
    interactiveElement: ChatMessage['interactiveElement']
  ) => {
    updateActiveChatList((prev) =>
      prev.map((c) => {
        if (!c.messages.some((m) => m.id === messageId)) return c;
        return {
          ...c,
          messages: c.messages.map((m) =>
            m.id === messageId ? { ...m, interactiveElement } : m
          ),
          updatedAt: new Date().toLocaleString()
        };
      })
    );
  };

  // Rozpoczęcie sesji nauki z Tutorem na dany temat
  const handleStartTutorSession = (topic: string, subject: string) => {
    setTutorMistakeContext(null);
    setTutorInitialTopic(`${topic} (${subject})`);
    setActiveConversationId(null);
    setActiveTab('tutor');
  };

  // Bezpieczne przekazanie błędu do Tutora Maya z weryfikacją własności rekordu
  const handleStartTutorWithMistake = (mistake: MistakeHandoffContext) => {
    const userMistakes = memoryService.getMistakes();
    const owned = mistake.mistakeId
      ? userMistakes.find((m) => m.id === mistake.mistakeId)
      : undefined;
    if (mistake.mistakeId && !owned) {
      console.warn('Zablokowano przekazanie nieautoryzowanego błędu do Tutora.');
      return;
    }
    const resolvedUserId = account?.id || profile.id || profile.uniqueStudentId;
    const verifiedContext: MistakeHandoffContext = {
      mistakeId: owned?.id || mistake.mistakeId,
      subject: owned?.subject || mistake.subject || 'Edukacja',
      topic: owned?.topic || mistake.topic || 'Analiza błędu',
      mistakeDescription: owned?.mistakeDescription || mistake.mistakeDescription || mistake.questionOrContext || 'Błąd edukacyjny',
      correction: owned?.correction || mistake.correction || mistake.correctAnswerOrRule || '',
      questionOrContext: owned?.mistakeDescription || mistake.questionOrContext,
      userAnswer: mistake.userAnswer,
      correctAnswerOrRule: owned?.correction || mistake.correctAnswerOrRule,
      priorAnalysis: owned?.aiDeepAnalysis?.whyErrorHappened || mistake.priorAnalysis,
      userId: resolvedUserId
    };
    setTutorMistakeContext(verifiedContext);
    setTutorInitialTopic(`${verifiedContext.topic} (${verifiedContext.subject})`);
    setActiveConversationId(null);
    setActiveTab('tutor');
  };

  // Bezpieczne przekazanie błędu do Czatu AI (nowy wątek, ukryty kontekst techniczny, naturalny dymek użytkownika)
  const handleExplainMistakeInChat = async (mistake: MistakeHandoffContext) => {
    const userMistakes = memoryService.getMistakes();
    const owned = mistake.mistakeId
      ? userMistakes.find((m) => m.id === mistake.mistakeId)
      : undefined;
    if (mistake.mistakeId && !owned) {
      console.warn('Zablokowano przekazanie nieautoryzowanego błędu do Czatu.');
      return;
    }
    const resolvedUserId = account?.id || profile.id || profile.uniqueStudentId;
    const verified: MistakeHandoffContext = {
      mistakeId: owned?.id || mistake.mistakeId,
      subject: owned?.subject || mistake.subject || 'Edukacja',
      topic: owned?.topic || mistake.topic || 'Analiza błędu',
      mistakeDescription: owned?.mistakeDescription || mistake.mistakeDescription || mistake.questionOrContext || 'Błąd edukacyjny',
      correction: owned?.correction || mistake.correction || mistake.correctAnswerOrRule || '',
      questionOrContext: owned?.mistakeDescription || mistake.questionOrContext,
      userAnswer: mistake.userAnswer,
      correctAnswerOrRule: owned?.correction || mistake.correctAnswerOrRule,
      priorAnalysis:
        mistake.priorAnalysis ||
        (owned?.aiDeepAnalysis
          ? `${owned.aiDeepAnalysis.whyErrorHappened || ''} ${owned.aiDeepAnalysis.correctThinkingStepByStep || ''}`.trim()
          : undefined),
      userId: resolvedUserId
    };

    setActiveTab('chat');

    const visibleMsg = `Pomóż mi przeanalizować i zrozumieć mój błąd z przedmiotu ${verified.subject} (${verified.topic}): „${verified.questionOrContext}”.`;
    const hiddenInstruction = [
      'Użytkownik przeszedł z sekcji Postępy i błędy, aby przepracować swój konkretny błąd.',
      '1. Wyjaśnij spokojnie i precyzyjnie przyczynę błędu oraz poprawny tok rozumowania krok po kroku.',
      '2. Zapisz każdy wzór lub regułę czytelnie osobno.',
      '3. Na końcu zaproponuj jedno krótkie pytanie kontrolne lub mini-ćwiczenie, aby sprawdzić zrozumienie.'
    ].join('\n');

    await handleSendMessage(visibleMsg, undefined, undefined, {
      forceNewConversation: true,
      conversationTitleHint: `Analiza błędu: ${verified.topic.slice(0, 30)}`,
      contextOrigin: 'mistake_analysis',
      mistakeContext: verified,
      hiddenInstruction
    });
  };

  // Kontynuacja przewodnika krok po kroku w Czacie AI z pełnym ukrytym kontekstem (Stage 8)
  const handleContinueGuideInChat = async (payload: {
    guide: StepByStepGuide;
    completedSteps: number[];
    skippedSteps?: number[];
    followUpQuestion?: string;
  }) => {
    const { guide, completedSteps = [], skippedSteps = [], followUpQuestion } = payload;
    if (!guide) return;

    const currentScope = account && !account.isGuest && account.id ? account.id : 'guest';
    const isGuest = !account || account.isGuest || currentScope === 'guest';
    const isGuideFromGuest = !guide.userId || guide.userId === 'guest' || guide.userId.startsWith('guest');

    const isAuthorized =
      isGuest ||
      isGuideFromGuest ||
      !guide.userId ||
      guide.userId === currentScope ||
      guide.userId === account?.id ||
      guide.userId === profile?.id ||
      guide.userId === (profile as any)?.uniqueStudentId;

    if (!isAuthorized) {
      console.warn('Zablokowano przekazanie przewodnika innego użytkownika.');
      return;
    }

    setActiveTab('chat');

    const steps = Array.isArray(guide.steps) ? guide.steps : [];
    const totalSteps = steps.length;
    const doneStepsText = steps
      .filter((s, idx) => completedSteps.includes(s.stepNumber ?? idx + 1))
      .map((s, idx) => `Krok ${s.stepNumber ?? idx + 1} (ukończony): ${s.title}`)
      .join('; ');
    const skippedStepsText = steps
      .filter((s, idx) => skippedSteps.includes(s.stepNumber ?? idx + 1))
      .map((s, idx) => `Krok ${s.stepNumber ?? idx + 1} (pominięty): ${s.title}`)
      .join('; ');
    const remainingStepsText = steps
      .filter((s, idx) => !completedSteps.includes(s.stepNumber ?? idx + 1) && !skippedSteps.includes(s.stepNumber ?? idx + 1))
      .map((s, idx) => `Krok ${s.stepNumber ?? idx + 1} (do wykonania): ${s.title} — ${s.instruction || (s as any).instructions || ''}`)
      .join('\n');

    const cardsContext = guide.cards && guide.cards.length > 0
      ? `Kluczowe aspekty i wiedza wstępna:\n${guide.cards.map((c) => `• ${c.title}: ${c.content}${c.details ? ` (${c.details})` : ''}`).join('\n')}`
      : '';

    const attachmentsContext = guide.attachments && guide.attachments.length > 0
      ? `Załączone materiały użytkownika (${guide.attachments.length}): ${guide.attachments.map((a) => a.name).join(', ')}`
      : '';

    const safeTitle = guide.title || 'Zadanie';

    const hiddenInstruction = [
      `KONTEKST PRZEWODNIKA KROK PO KROKU: „${safeTitle}”`,
      guide.assistanceId ? `Identyfikator planu pomocy: ${guide.assistanceId}` : '',
      guide.goal ? `Cel przewodnika: ${guide.goal}` : '',
      guide.description ? `Opis problemu: ${guide.description}` : '',
      cardsContext,
      attachmentsContext,
      doneStepsText ? `Kroki już wykonane przez użytkownika: ${doneStepsText}` : 'Żaden krok nie został jeszcze oznaczony jako ukończony.',
      skippedStepsText ? `Kroki pominięte przez użytkownika: ${skippedStepsText}` : '',
      remainingStepsText ? `Pozostałe kroki:\n${remainingStepsText}` : 'Wszystkie kroki przewodnika zostały oznaczone jako wykonane.',
      'Kontynuuj pomoc bezpośrednio w miejscu, na którym zatrzymał się użytkownik. Odpowiadaj konkretnie, bez powtarzania od zera już ukończonych kroków, chyba że użytkownik o to poprosi.'
    ]
      .filter(Boolean)
      .join('\n\n');

    const visibleQuestion = followUpQuestion?.trim()
      ? `Mam pytanie do przewodnika „${safeTitle}”: ${followUpQuestion.trim()}`
      : `Chcę kontynuować pracę z przewodnikiem „${safeTitle}” (${completedSteps.length}/${totalSteps} kroków wykonanych${skippedSteps.length > 0 ? `, ${skippedSteps.length} pominiętych` : ''}). Pomóż mi przejść dalej.`;

    try {
      await handleSendMessage(visibleQuestion, undefined, undefined, {
        forceNewConversation: true,
        conversationTitleHint: `Przewodnik: ${safeTitle.slice(0, 30)}`,
        contextOrigin: 'help_guide',
        hiddenInstruction
      });
    } catch (err) {
      console.error('Błąd podczas kontynuacji przewodnika w czacie:', err);
    }
  };

  // Kontynuacja diagnozy Tech Support w Czacie AI z bezpiecznym przekazaniem diagnosticId bez ujawniania surowych promptów (Stage 9)
  const handleContinueSupportInChat = async (payload: {
    diagnosticId?: string;
    shortTitle: string;
    visibleQuestion: string;
    conversationTitleHint: string;
    hiddenFallbackInstruction?: string;
    diagnosis: TechDiagnosis;
  }) => {
    if (!payload?.diagnosis) return;
    const currentScope = account && !account.isGuest && account.id ? account.id : 'guest';
    const isGuest = !account || account.isGuest || currentScope === 'guest';
    const diagUserId = payload.diagnosis.userId;
    const isDiagFromGuest = !diagUserId || diagUserId === 'guest' || diagUserId.startsWith('guest');

    const isAuthorized =
      isGuest ||
      isDiagFromGuest ||
      !diagUserId ||
      diagUserId === currentScope ||
      diagUserId === account?.id ||
      diagUserId === profile?.id ||
      diagUserId === (profile as any)?.uniqueStudentId;

    if (!isAuthorized) {
      console.warn('Zablokowano przekazanie diagnozy innego użytkownika do czatu.');
      return;
    }

    setPendingChatPrompt(null);
    setActiveTab('chat');

    const authoritativeDiagId = payload.diagnosticId?.startsWith('diag_') ? payload.diagnosticId : undefined;
    try {
      await handleSendMessage(payload.visibleQuestion, undefined, undefined, {
        forceNewConversation: true,
        conversationTitleHint: payload.conversationTitleHint,
        contextOrigin: {
          type: 'support_diagnosis',
          sourceId: payload.diagnosticId,
          label: payload.shortTitle
        },
        diagnosticId: authoritativeDiagId,
        hiddenInstruction: authoritativeDiagId ? undefined : payload.hiddenFallbackInstruction
      });
    } catch (err) {
      console.error('Błąd podczas kontynuacji diagnozy w czacie:', err);
    }
  };

  // Przejście do czatu z automatycznym wysłaniem wiadomości rozwijającej etap planu
  const handleNavigateToChatWithPrompt = async (prompt: string, planTag?: { planId: string; stepNumber: number }) => {
    setActiveTab('chat');
    const tagMatch = prompt.match(/<!--\s*PLAN_TAG:planId=([^&]+)&stepNumber=(\d+)\s*-->/);
    const cleanVisiblePrompt = prompt.replace(/<!--\s*PLAN_TAG:[^>]*-->/g, '').trim();
    const effectivePlanTag =
      planTag ||
      (tagMatch ? { planId: tagMatch[1], stepNumber: parseInt(tagMatch[2], 10) } : undefined);

    await handleSendMessage(cleanVisiblePrompt, undefined, undefined, {
      forceNewConversation: true,
      contextOrigin: 'learning_plan',
      hiddenInstruction: effectivePlanTag
        ? `Użytkownik realizuje etap ${effectivePlanTag.stepNumber} swojego indywidualnego Planu Nauki. Poprowadź go klarownie krok po kroku i na końcu sprawdź zrozumienie krótkim pytaniem.`
        : undefined
    });
    if (effectivePlanTag) {
      learningPlanService.recordChatActivity(effectivePlanTag.planId, effectivePlanTag.stepNumber);
    }
  };

  // Nasłuchiwanie zmian konta z authService i izolowane przełączanie danych użytkownika
  useEffect(() => {
    const unsub = authService.subscribe((acc) => {
      setAccount(acc);
      const latestSessionError = authService.getLastSessionError();
      if (latestSessionError) {
        setSessionNotice(latestSessionError);
      } else if (acc && !acc.isGuest) {
        setSessionNotice(null);
      }
      if (typeof window !== 'undefined') {
        const isAuthenticatedNonGuest = Boolean(acc && !acc.isGuest && acc.id);
        let refreshedProfile = profileService.getProfile();
        if (isAuthenticatedNonGuest && !isProfilePersonalized(refreshedProfile)) {
          setSessionMode('personalized');
          refreshedProfile = {
            ...refreshedProfile,
            id: acc!.uniqueStudentId || acc!.id,
            uniqueStudentId: acc!.uniqueStudentId || refreshedProfile.uniqueStudentId || acc!.id,
            preferredName: refreshedProfile.preferredName || acc!.name || 'Uczeń',
            onboardingCompleted: true,
            isPersonalized: true,
            isGuest: false
          };
          setProfile(refreshedProfile);
        } else {
          syncSessionModeFromProfile(refreshedProfile);
        }

        if (!isAuthenticatedNonGuest && !isProfilePersonalized(refreshedProfile)) {
          setEphemeralConversation(null);
          setConversations([]);
          setActiveConversationId(null);
          scrubNonPersonalizedStorage();
          setProgress({
            xp: 0,
            level: 1,
            streakDays: 0,
            lastActiveDate: new Date().toISOString().split('T')[0],
            completedSessions: 0
          });
        } else {
          const convKey = getConversationStorageKey(acc);
          const nextAccKey = acc && !acc.isGuest ? acc.id : '__guest__';
          const savedConv = localStorage.getItem(convKey);
          if (savedConv) {
            try {
              const parsedConv = JSON.parse(savedConv);
              if (Array.isArray(parsedConv) && parsedConv.length > 0) {
                setConversations((prev) =>
                  nextAccKey === lastConvSyncAccountRef.current && prev.length > 0
                    ? (mergeConversations(parsedConv, prev) as Conversation[])
                    : parsedConv
                );
              } else if (nextAccKey !== lastConvSyncAccountRef.current && !isAccountConnectionInProgress()) {
                setConversations([]);
              }
            } catch {
              if (nextAccKey !== lastConvSyncAccountRef.current && !isAccountConnectionInProgress()) {
                setConversations([]);
              }
            }
          } else if (nextAccKey !== lastConvSyncAccountRef.current && !isAccountConnectionInProgress()) {
            setConversations([]);
          }
          setActiveConversationId(null);

          const progKey = getProgressStorageKey(acc);
          const savedProg = localStorage.getItem(progKey);
          if (savedProg) {
            try { setProgress(JSON.parse(savedProg)); } catch {}
          } else {
            setProgress({
              xp: 20,
              level: 1,
              streakDays: 0,
              lastActiveDate: new Date().toISOString().split('T')[0],
              completedSessions: 0
            });
          }
        }

        const currentProf = profileService.getProfile();
        if (!isProfilePersonalized(currentProf)) {
          try {
            localStorage.removeItem('kerykio_guest_settings_v4');
          } catch {}
          setSettings(applyProfileToUserSettings({ ...DEFAULT_USER_SETTINGS }, currentProf));
        } else {
          const setKey = getSettingsStorageKey(acc);
          const savedSet = localStorage.getItem(setKey);
          let parsedBase = { ...DEFAULT_USER_SETTINGS };
          if (savedSet) {
            try {
              parsedBase = { ...parsedBase, ...JSON.parse(savedSet) };
            } catch {}
          }
          const withDeviceLocal = devicePreferencesService.mergeDeviceLocalIntoSettings(
            parsedBase,
            acc,
            currentProf
          );
          setSettings((prev) =>
            applyProfileToUserSettings(
              savedSet ? withDeviceLocal : devicePreferencesService.mergeDeviceLocalIntoSettings(prev, acc, currentProf),
              currentProf
            )
          );
        }
      }
    });

    const unsubReset = authService.registerResetHandler(() => {
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem('kerykio_guest_conversations_v4');
          localStorage.removeItem('kerykio_guest_progress_v4');
          localStorage.removeItem('kerykio_guest_settings_v4');
          localStorage.removeItem(STORAGE_CONVERSATIONS);
        } catch {}
      }
      knownConvIdsRef.current = new Set();
      lastSyncedConversationsJsonRef.current = '[]';
      setConversations([]);
      setActiveConversationId(null);
      setProgress({
        xp: 0,
        level: 1,
        streakDays: 0,
        lastActiveDate: new Date().toISOString().split('T')[0],
        completedSessions: 0
      });
    });

    const handleEducationalDataCleared = () => {
      knownConvIdsRef.current = new Set();
      lastSyncedConversationsJsonRef.current = '[]';
      setConversations([]);
      setActiveConversationId(null);
      setProgress({
        xp: 0,
        level: 1,
        streakDays: 0,
        lastActiveDate: new Date().toISOString().split('T')[0],
        completedSessions: 0
      });
    };

    const handleAccountDeleted = () => {
      knownConvIdsRef.current = new Set();
      lastSyncedConversationsJsonRef.current = '[]';
      setEphemeralConversation(null);
      setConversations([]);
      setActiveConversationId(null);
      setProgress({
        xp: 0,
        level: 1,
        streakDays: 0,
        lastActiveDate: new Date().toISOString().split('T')[0],
        completedSessions: 0
      });
      setActiveTab('chat');
      setOnboardingInitialView('choice');
      setIsOnboardingOpen(true);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('kerykio-educational-data-cleared', handleEducationalDataCleared);
      window.addEventListener('kerykio-account-deleted', handleAccountDeleted);
    }

    const unsubState = authService.subscribeAuthState((state) => {
      setAuthState(state);
    });

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('kerykio-educational-data-cleared', handleEducationalDataCleared);
        window.removeEventListener('kerykio-account-deleted', handleAccountDeleted);
      }
      unsub();
      unsubReset();
      unsubState();
    };
  }, []);

  // Synchronizacja profilu i ustawień Tutora z ProfileService i backendem
  useEffect(() => {
    const applyProfileAndSyncTutor = (p: UserProfile) => {
      setProfile(p);
      setSettings((prev) => applyProfileToUserSettings(prev, p));
    };
    const unsub = profileService.subscribe(applyProfileAndSyncTutor);
    profileService.loadProfile().then((p) => {
      if (p) {
        applyProfileAndSyncTutor(p);
      }
    }).catch(() => {});
    return () => unsub();
  }, []);

  // Synchronizacja serii dni (streak) z rzeczywistych statystyk
  useEffect(() => {
    const stats = statisticsService.getStatistics();
    if (stats.currentStreak !== undefined && stats.currentStreak !== progress.streakDays) {
      setProgress((prev) => ({ ...prev, streakDays: stats.currentStreak || 0 }));
    }
    const unsub = statisticsService.subscribe((updated) => {
      const s = updated || statisticsService.getStatistics();
      if (s.currentStreak !== undefined) {
        setProgress((prev) => ({ ...prev, streakDays: s.currentStreak || 0 }));
      }
    });
    return () => unsub();
  }, []);

  // Zamknij automatyczny modal startowy, gdy sesja HttpOnly odtworzy zalogowane konto zaraz po starcie
  // (nie przerywaj aktywnego procesu parowania QR ani ręcznie otwartego modala)
  useEffect(() => {
    if (
      account &&
      !account.isGuest &&
      authState === 'AUTHENTICATED' &&
      !sessionNotice &&
      !pendingQrPairToken &&
      !isAccountConnectionInProgress() &&
      !onboardingInitialView &&
      !manualOnboardingOpenedRef.current &&
      isOnboardingOpen
    ) {
      try {
        localStorage.removeItem('kerykio_learn_skipped_onboarding');
      } catch {}
      setIsOnboardingOpen(false);
      const currentOverlay = navigationHistory.getCurrentSnapshot().overlay;
      if (currentOverlay === 'onboarding' || currentOverlay === 'qr_camera') {
        navigationHistory.replaceView({ overlay: null });
      }
    }
  }, [account, authState, sessionNotice, pendingQrPairToken, onboardingInitialView, isOnboardingOpen]);

  // Aktywne powiadomienia Toast w aplikacji
  const [activeToast, setActiveToast] = useState<InAppNotificationItem | null>(null);

  // Stan zadania generowania w tle (widoczny w całej aplikacji jako overlay)
  const [helpTask, setHelpTask] = useState(() => backgroundTaskService.getHelpTask());

  // Powiadomienie Popup Overlay o ukończeniu przewodnika krok po kroku w tle (w górnej środkowej części ekranu)
  const [completedGuidePopup, setCompletedGuidePopup] = useState<StepByStepGuide | null>(() => {
    return backgroundTaskService.getPendingCompletionGuide();
  });

  useEffect(() => {
    backgroundTaskService.setCurrentActiveTab(activeTab);
  }, [activeTab]);

  useEffect(() => {
    const unsub = backgroundTaskService.subscribe(() => {
      setHelpTask(backgroundTaskService.getHelpTask());
      const pending = backgroundTaskService.getPendingCompletionGuide();
      if (pending) {
        setCompletedGuidePopup((prev) => {
          if (prev?.id === pending.id) return prev;
          soundEffects.playStageComplete();
          return pending;
        });
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = notificationService.subscribe((item) => {
      setActiveToast(item);
      const timer = setTimeout(() => {
        setActiveToast(null);
      }, 6000);
      return () => clearTimeout(timer);
    });
    return () => unsub();
  }, []);

  // Cykliczne sprawdzanie powiadomień (Streak Protection, Deadlines celów, Codzienna nauka)
  useEffect(() => {
    const runChecks = () => {
      const stats = statisticsService.getStatistics();
      notificationService.checkStreakProtection(stats);
      notificationService.checkGoalDeadlines(goalService.getGoals());
      notificationService.checkDailyReminder(settings.notificationSettings, stats.todayMinutes);
    };

    const timeout = setTimeout(runChecks, 3000);
    const interval = setInterval(runChecks, 5 * 60 * 1000);

    return () => {
      clearTimeout(timeout);
      clearInterval(interval);
    };
  }, [settings.notificationSettings]);

  // Wykrywanie wielkości ekranu mobile/desktop
  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 768;
      setIsMobile(mobile);
      if (mobile) {
        setIsSidebarOpen(false);
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Zapis do localStorage (z rozdziałem preferencji lokalnych urządzenia od ustawień konta i ochroną przed QuotaExceededError)
  useEffect(() => {
    if (typeof window === 'undefined' || !isPersonalizedSession) return;
    try {
      localStorage.setItem(getSettingsStorageKey(account), JSON.stringify(devicePreferencesService.getAccountOnlySettings(settings)));
    } catch (e) {
      const uid = account && !account.isGuest ? account.id : null;
      if (!safeSetLocalStorageItem(getSettingsStorageKey(account), JSON.stringify(devicePreferencesService.getAccountOnlySettings(settings)), uid)) {
        console.warn('[Storage] Błąd zapisu ustawień do localStorage:', e);
      }
    }
    devicePreferencesService.saveFromSettings(settings, account, profile);
  }, [settings, account, profile, isPersonalizedSession]);

  useEffect(() => {
    if (typeof window === 'undefined' || !isPersonalizedSession) return;
    const uid = account && !account.isGuest ? account.id : null;
    try {
      const storageKey = getConversationStorageKey(account);
      // Ochrona przed przekroczeniem limitu 5MB w localStorage przez duże obrazy i pliki base64
      const sanitized = conversations.map((conv) => ({
        ...conv,
        messages: conv.messages.map((m) => {
          if (!m.attachment && !m.attachments) return m;
          const sanitizeAtt = (att: Attachment): Attachment => {
            // Jeśli URL lub data URL załącznika przekracza 60KB, zredukuj zapis w localStorage, zachowując metadane
            if (att.url && att.url.length > 60000) {
              return {
                ...att,
                url: att.type === 'image' ? '' : att.url.slice(0, 500),
                content: att.content ? att.content.slice(0, 15000) : undefined
              };
            }
            if (att.content && att.content.length > 15000) {
              return {
                ...att,
                content: att.content.slice(0, 15000)
              };
            }
            return att;
          };
          return {
            ...m,
            attachment: m.attachment ? sanitizeAtt(m.attachment) : undefined,
            attachments: m.attachments ? m.attachments.map(sanitizeAtt) : undefined
          };
        })
      }));
      try {
        localStorage.setItem(storageKey, JSON.stringify(sanitized));
      } catch (quotaErr) {
        if (!safeSetLocalStorageItem(storageKey, JSON.stringify(sanitized), uid)) {
          throw quotaErr;
        }
      }
    } catch (e) {
      console.warn('[Storage] QuotaExceededError lub błąd zapisu konwersacji — bezpieczne przycinanie:', e);
      try {
        const fallback = conversations.slice(0, 15).map((c) => ({
          ...c,
          messages: c.messages.slice(-20).map((m) => ({
            id: m.id,
            sender: m.sender,
            text: m.text,
            timestamp: m.timestamp
          }))
        }));
        safeSetLocalStorageItem(getConversationStorageKey(account), JSON.stringify(fallback), uid);
      } catch {}
    }
  }, [conversations, account, isPersonalizedSession]);

  useEffect(() => {
    if (typeof window === 'undefined' || !isPersonalizedSession) return;
    try {
      const uid = account && !account.isGuest ? account.id : null;
      safeSetLocalStorageItem(getProgressStorageKey(account), JSON.stringify(progress), uid);
    } catch (e) {
      console.warn('[Storage] Błąd zapisu postępów do localStorage:', e);
    }
  }, [progress, account, isPersonalizedSession]);

  // Aplikowanie motywu, kontrastu WCAG AAA, rozmiaru czcionki i kontroli ruchu (Reduced / Deleted Motion) do <html>
  useEffect(() => {
    // 1. Motyw jasny / ciemny (z zamrożeniem przejść zapobiegającym glitchom GPU na telefonach)
    applyThemeWithTransitionFreeze(settings.theme);

    const root = document.documentElement;

    // 2. Tryb Wysokiego Kontrastu (WCAG AAA)
    if (settings.contrast === 'high') {
      root.classList.add('theme-high-contrast');
    } else {
      root.classList.remove('theme-high-contrast');
    }

    // 3. Rozmiar czcionki (Inteligentna normalizacja: small, standard, large)
    root.classList.remove('font-size-small', 'font-size-standard', 'font-size-large', 'font-size-normal', 'font-size-xlarge');
    const normalizedFontSize =
      settings.fontSize === 'small'
        ? 'small'
        : settings.fontSize === 'large' || (settings.fontSize as any) === 'xlarge'
        ? 'large'
        : 'standard';
    root.classList.add(`font-size-${normalizedFontSize}`);

    // 4. Redukcja i całkowite wyłączenie ruchu (Reduced Motion / Deleted Motion)
    if (settings.deletedMotion) {
      root.classList.add('deleted-motion');
      root.classList.remove('reduced-motion');
    } else if (settings.reducedMotion) {
      root.classList.add('reduced-motion');
      root.classList.remove('deleted-motion');
    } else {
      root.classList.remove('deleted-motion');
      root.classList.remove('reduced-motion');
    }

    // 5. Nasłuchiwanie zmiany motywu systemowego (gdy wybrano tryb Systemowy / auto)
    if (settings.theme === 'auto' && typeof window !== 'undefined' && window.matchMedia) {
      const mql = window.matchMedia('(prefers-color-scheme: light)');
      const handleSystemThemeChange = () => applyThemeWithTransitionFreeze('auto');
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', handleSystemThemeChange);
        return () => mql.removeEventListener('change', handleSystemThemeChange);
      }
    }
  }, [settings.theme, settings.contrast, settings.fontSize, settings.reducedMotion, settings.deletedMotion]);

  // Synchronizacja ustawień czytnika ekranu, lektora ARIA oraz nawigacji klawiaturą
  useEffect(() => {
    const srEnabled = settings.screenReaderAnnouncements !== false;
    const speechEnabled = Boolean(settings.screenReaderSpeech);
    const kbEnabled = settings.keyboardNavigation !== false;

    screenReader.setEnabled(srEnabled);
    screenReader.setSpeechEnabled(speechEnabled);

    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('keyboard-nav-enhanced', kbEnabled);
    }
  }, [settings.screenReaderAnnouncements, settings.screenReaderSpeech, settings.keyboardNavigation]);

  // Odczyt elementów na fokus, celowe najechanie kursorem (hover dwell) oraz ogłaszanie zmian stanów kontrolek
  useEffect(() => {
    if (typeof document === 'undefined' || settings.screenReaderAnnouncements === false) {
      return;
    }

    const speechActive = Boolean(settings.screenReaderSpeech);
    let hoverTimer: number | null = null;
    let currentHoveredEl: HTMLElement | null = null;
    let pendingClickRaf: number | null = null;

    const clearHoverTimer = () => {
      if (hoverTimer !== null) {
        window.clearTimeout(hoverTimer);
        hoverTimer = null;
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (!speechActive) return;
      clearHoverTimer();
      const target = screenReader.resolveInteractiveElement(e.target) || (e.target as HTMLElement | null);
      if (!target || target.id === 'sr-announcements-polite' || target.id === 'sr-announcements-assertive') return;
      screenReader.announceElement(target, 'focus');
    };

    const handlePointerOver = (e: PointerEvent) => {
      if (!speechActive || e.pointerType === 'touch') return;
      const interactive = screenReader.resolveInteractiveElement(e.target);
      if (!interactive) {
        clearHoverTimer();
        currentHoveredEl = null;
        return;
      }
      if (interactive === currentHoveredEl) return;

      clearHoverTimer();
      currentHoveredEl = interactive;
      hoverTimer = window.setTimeout(() => {
        hoverTimer = null;
        if (currentHoveredEl === interactive && interactive.isConnected) {
          screenReader.announceElement(interactive, 'hover');
        }
      }, 180);
    };

    const handlePointerOut = (e: PointerEvent) => {
      if (!currentHoveredEl) return;
      const related = e.relatedTarget as Node | null;
      if (related && currentHoveredEl.contains(related)) return;
      clearHoverTimer();
      currentHoveredEl = null;
    };

    const handlePointerDown = () => {
      clearHoverTimer();
    };

    const handleChange = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const tag = (target.tagName || '').toLowerCase();
      if (tag === 'input') {
        const inputType = (target.getAttribute('type') || (target as HTMLInputElement).type || '').toLowerCase();
        if (inputType === 'checkbox' || inputType === 'radio' || inputType === 'range') {
          screenReader.announceElement(target, 'change');
        }
      } else if (tag === 'select') {
        screenReader.announceElement(target, 'change');
      }
    };

    const handleClick = (e: MouseEvent) => {
      const interactive = screenReader.resolveInteractiveElement(e.target);
      if (!interactive) return;
      const tag = (interactive.tagName || '').toLowerCase();
      const inputType = (interactive.getAttribute('type') || (interactive as HTMLInputElement).type || '').toLowerCase();
      if (tag === 'input' && (inputType === 'checkbox' || inputType === 'radio')) {
        return;
      }

      const prevState = screenReader.captureElementState(interactive);
      if (pendingClickRaf !== null) {
        window.cancelAnimationFrame(pendingClickRaf);
      }
      pendingClickRaf = window.requestAnimationFrame(() => {
        pendingClickRaf = null;
        if (!interactive.isConnected) return;
        const nextState = screenReader.captureElementState(interactive);
        if (nextState !== prevState) {
          screenReader.announceElement(interactive, 'change');
        }
      });
    };

    document.addEventListener('change', handleChange, true);
    document.addEventListener('click', handleClick, true);
    if (speechActive) {
      document.addEventListener('focusin', handleFocusIn);
      document.addEventListener('pointerover', handlePointerOver);
      document.addEventListener('pointerout', handlePointerOut);
      document.addEventListener('pointerdown', handlePointerDown);
    }

    return () => {
      clearHoverTimer();
      if (pendingClickRaf !== null) {
        window.cancelAnimationFrame(pendingClickRaf);
      }
      document.removeEventListener('change', handleChange, true);
      document.removeEventListener('click', handleClick, true);
      if (speechActive) {
        document.removeEventListener('focusin', handleFocusIn);
        document.removeEventListener('pointerover', handlePointerOver);
        document.removeEventListener('pointerout', handlePointerOut);
        document.removeEventListener('pointerdown', handlePointerDown);
      }
    };
  }, [settings.screenReaderSpeech, settings.screenReaderAnnouncements]);

  // Globalne skróty nawigacji klawiaturą (Alt+1..8 przełączanie modułów, / fokus pola wprowadzania)
  useEffect(() => {
    if (typeof window === 'undefined' || settings.keyboardNavigation === false) return;

    const tabShortcuts: Record<string, ActiveTab> = {
      '1': 'chat',
      '2': 'tutor',
      '3': 'learning',
      '4': 'help',
      '5': 'support',
      '6': 'history',
      '7': 'profile',
      '8': 'settings'
    };

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && tabShortcuts[e.key]) {
        e.preventDefault();
        setActiveTab(tabShortcuts[e.key]);
        return;
      }

      const activeEl = document.activeElement as HTMLElement | null;
      const isEditing =
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT' ||
          activeEl.isContentEditable);

      if (!isEditing && e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const targetInput = document.querySelector<HTMLElement>(
          'main textarea:not([disabled]), main input[type="text"]:not([disabled]), main input[type="search"]:not([disabled])'
        );
        if (targetInput) {
          e.preventDefault();
          targetInput.focus();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [settings.keyboardNavigation]);

  // Ogłoszenie zmiany aktywnego widoku dla czytników ekranu (Screen Readers / WCAG)
  useEffect(() => {
    const tabLabels: Record<ActiveTab, string> = {
      chat: 'Czat z asystentem AI',
      tutor: 'Tutor Maya - sesja na żywo',
      tutor_history: 'Historia sesji z Tutorem',
      learning: 'Centrum Nauki i Celów',
      help: 'Centrum Pomocy',
      support: 'Wsparcie techniczne',
      profile: 'Profil użytkownika',
      settings: 'Ustawienia aplikacji',
      history: 'Pełna historia rozmów'
    };
    screenReader.announceViewChange(tabLabels[activeTab] || activeTab);
  }, [activeTab]);

  // Refs do synchronizacji globalnej historii nawigacji (Stage 1-3 — jeden spójny koordynator bez duplikatów)
  const isPopstateNavRef = useRef(false);
  const isPopstateNavSigRef = useRef<string | null>(null);
  const isFirstHistoryRenderRef = useRef(true);
  const prevHistoryTabRef = useRef<ActiveTab>(activeTab);
  const prevHistoryConvIdRef = useRef<string | null>(activeConversationId);
  const skipSidebarPopRef = useRef(false);

  const handleOpenMobileSidebar = () => {
    setIsSidebarOpen(true);
    if (isMobile) {
      navigationHistory.openOverlay('mobile_sidebar');
    }
  };

  const handleToggleSidebarWithHistory = () => {
    const next = !isSidebarOpen;
    const shouldSkipPop = skipSidebarPopRef.current;
    skipSidebarPopRef.current = false;

    setIsSidebarOpen(next);

    if (isMobile) {
      if (next) {
        navigationHistory.openOverlay('mobile_sidebar');
      } else if (shouldSkipPop) {
        if (navigationHistory.getCurrentSnapshot().overlay === 'mobile_sidebar') {
          navigationHistory.replaceView({
            overlay: isOnboardingOpen ? 'onboarding' : isAuthModalOpen ? 'auth' : null
          });
        }
      } else {
        navigationHistory.closeOverlay('mobile_sidebar');
      }
    }
  };

  // 1. Synchronizacja bieżącej zakładki i konwersacji przez wspólny koordynator navigationHistory
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const isSharedChatUrl = isSpecialShareUrl(window.location.search, window.location.hash);

    if (isFirstHistoryRenderRef.current) {
      isFirstHistoryRenderRef.current = false;
      prevHistoryTabRef.current = activeTab;
      prevHistoryConvIdRef.current = activeConversationId;
      const initialModal = isOnboardingOpen ? 'onboarding' : isAuthModalOpen ? 'auth' : null;
      navigationHistory.initFromLocation({
        fallbackTab: activeTab,
        conversationId: activeConversationId,
        initialOverlay: initialModal,
        preserveUrlIfSpecialShare: true
      });
      return;
    }

    if (isSharedChatUrl) {
      return;
    }

    if (isPopstateNavRef.current || navigationHistory.isApplyingExternalNavigation()) {
      const externalSig = isPopstateNavSigRef.current;
      isPopstateNavRef.current = false;
      isPopstateNavSigRef.current = null;
      const currentSig = `${activeTab}|${activeConversationId ?? ''}`;
      if (navigationHistory.isApplyingExternalNavigation() || (externalSig !== null && externalSig === currentSig)) {
        prevHistoryTabRef.current = activeTab;
        prevHistoryConvIdRef.current = activeConversationId;
        return;
      }
    }

    const tabChanged = prevHistoryTabRef.current !== activeTab;
    const convChanged = prevHistoryConvIdRef.current !== activeConversationId;
    const prevConvId = prevHistoryConvIdRef.current;

    prevHistoryTabRef.current = activeTab;
    prevHistoryConvIdRef.current = activeConversationId;

    const currentOverlay = isOnboardingOpen ? 'onboarding' : isAuthModalOpen ? 'auth' : null;
    const isMobileSidebarOpenNow = navigationHistory.getCurrentSnapshot().overlay === 'mobile_sidebar';

    if (tabChanged) {
      if (isMobileSidebarOpenNow) {
        // Nawigacja z otwartej szuflady mobilnej zastępuje stan szuflady docelowym widokiem (bez wyścigu history.back)
        navigationHistory.replaceView({
          tab: activeTab,
          conversationId: activeConversationId,
          subRoute: null,
          nestedState: null,
          overlay: currentOverlay
        });
      } else {
        navigationHistory.pushView({
          tab: activeTab,
          conversationId: activeConversationId,
          subRoute: null,
          nestedState: null,
          overlay: currentOverlay
        });
      }
      return;
    }

    if (
      convChanged &&
      (activeTab === 'chat' || activeTab === 'tutor' || activeTab === 'tutor_history')
    ) {
      // Tworzenie pierwszego ID nowego czatu (null -> conv_id w trakcie pisania) aktualizuje bieżący wpis zamiast dokładać cofnięcie do pustego szkicu
      const isInitialDraftBinding =
        activeTab === 'chat' && prevConvId === null && activeConversationId !== null && !isConversationFromHistory;
      if (isInitialDraftBinding || isMobileSidebarOpenNow) {
        navigationHistory.replaceView({
          conversationId: activeConversationId,
          overlay: isMobileSidebarOpenNow ? currentOverlay : undefined
        });
      } else {
        navigationHistory.pushView({
          tab: activeTab,
          conversationId: activeConversationId,
          overlay: currentOverlay
        });
      }
    }
  }, [activeTab, activeConversationId, isConversationFromHistory, isOnboardingOpen, isAuthModalOpen]);

  // 2. Centralna obsługa 'popstate' i 'hashchange' (Przycisk Wstecz/Naprzód przeglądarki, Android Back, gesty systemowe)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const applyExternalSnapshot = (snapshot: ReturnType<typeof navigationHistory.getCurrentSnapshot>) => {
      if (snapshot.overlay === 'onboarding' || snapshot.overlay === 'qr_camera') {
        setIsOnboardingOpen(true);
        setIsAuthModalOpen(false);
      } else if (snapshot.overlay === 'auth') {
        setIsAuthModalOpen(true);
        setIsOnboardingOpen(false);
      } else {
        setIsOnboardingOpen(false);
        setIsAuthModalOpen(false);
      }

      if (isMobile) {
        setIsSidebarOpen(snapshot.overlay === 'mobile_sidebar');
      }

      isPopstateNavRef.current = true;
      isPopstateNavSigRef.current = `${snapshot.tab}|${snapshot.conversationId ?? ''}`;
      prevHistoryTabRef.current = snapshot.tab;
      prevHistoryConvIdRef.current = snapshot.conversationId ?? null;

      setActiveTab((prev) => (prev !== snapshot.tab ? snapshot.tab : prev));
      setActiveConversationId((prev) =>
        snapshot.conversationId !== undefined && prev !== snapshot.conversationId ? snapshot.conversationId : prev
      );
    };

    const handlePopState = (event: PopStateEvent) => {
      const snapshot = navigationHistory.handlePopState(event.state);
      applyExternalSnapshot(snapshot);
    };

    const handleHashChange = () => {
      const snapshot = navigationHistory.handleHashChange();
      if (snapshot) {
        applyExternalSnapshot(snapshot);
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [isMobile]);

  // 3. Obsługa bocznych przycisków myszy (przycisk 3 = Wstecz, przycisk 4 = W przód)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        e.stopPropagation();
        window.history.back();
      } else if (e.button === 4) {
        e.preventDefault();
        e.stopPropagation();
        navigationHistory.navigateForward();
      }
    };

    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, []);

  // Automatyczne natychmiastowe zatrzymanie głosu czytanego komunikatu (TTS) po wyjściu z czatu
  useEffect(() => {
    if (activeTab !== 'chat') {
      speechService.stopSpeaking();
    }
  }, [activeTab]);

  // Bieżące wiadomości aktywnego czatu (zabezpieczenie przed pobieraniem z sesji Tutora Maya oraz pełna izolacja RAM w trybie bez personalizacji)
  const currentConversation = !isPersonalizedSession
    ? (ephemeralConversation && (!activeConversationId || ephemeralConversation.id === activeConversationId)
        ? ephemeralConversation
        : undefined)
    : (activeConversationId
        ? conversations.find(
            (c) => c.id === activeConversationId && c.type !== 'tutor' && !c.id.startsWith('tutor-')
          )
        : undefined);
  const currentMessages = currentConversation ? currentConversation.messages : [];

  // Rozpoczęcie nowego czatu
  const handleNewChat = () => {
    speechService.stopSpeaking();
    soundEffects.play('newChat');
    setIsConversationFromHistory(false);
    setActiveConversationId(null);
    if (!isPersonalizedSession) {
      setEphemeralConversation(null);
    }
    setActiveTab('chat');
  };

  // Wybór konwersacji z historii (izolacja sesji Tutora od zwykłego czatu)
  const handleSelectConversation = (id: string) => {
    if (!isPersonalizedSession) return;
    speechService.stopSpeaking();
    setIsConversationFromHistory(true);
    setActiveConversationId(id);
    const targetConv = conversations.find((c) => c.id === id);
    if (targetConv && (targetConv.type === 'tutor' || targetConv.id.startsWith('tutor-'))) {
      setActiveTab('tutor_history');
    } else {
      setActiveTab('chat');
    }
  };

  // Usunięcie konwersacji
  const handleDeleteConversation = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    speechService.stopSpeaking();
    setIsExplicitNewChat(false);
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (isPersonalizedSession && account && !account.isGuest && id) {
      userCloudSyncService.recordDeletion('conversations', [id]);
    }
    if (activeConversationId === id) {
      setActiveConversationId(null);
    }
  };

  // Zmiana nazwy/tytułu konwersacji (optymistyczna z rollbackiem)
  const handleRenameConversation = async (id: string, newTitle: string): Promise<boolean> => {
    const trimmed = newTitle.trim();
    if (!trimmed) return false;

    const previousConv = conversations.find((c) => c.id === id);
    if (!previousConv || previousConv.title === trimmed) return true;

    const previousTitle = previousConv.title;

    // 1. Optymistyczna aktualizacja w stanie aplikacji
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, title: trimmed, updatedAt: new Date().toISOString() } : c))
    );

    // 2. Persystencja w backendzie z rollbackiem
    try {
      const res = await fetch('/api/conversations/rename', {
        method: 'POST',
        headers: aiService.getRequestHeaders(),
        body: JSON.stringify({ conversationId: id, newTitle: trimmed })
      });
      if (!res.ok) {
        throw new Error(`Błąd serwera (${res.status})`);
      }
      return true;
    } catch (err) {
      console.error('Błąd podczas zapisywania nazwy rozmowy, cofanie zmian:', err);
      // Rollback stanu
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, title: previousTitle } : c))
      );
      return false;
    }
  };

  // Zapis sesji Tutora AI do historii
  const handleSaveTutorSession = (sessionData: {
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
  }) => {
    if (!isPersonalizedSession) return;
    const selectedEngine = sessionData.conversationEngine || (sessionData.engine as any) || 'kerykio';
    const { agentMode: resolvedAgentMode, tutorIdentity: resolvedTutorIdentity } =
      resolveTutorSessionIdentity(sessionData);
    
    // Rejestracja w centralnym Activity Engine - TYLKO PO FAKTYCZNYM ZAKOŃCZENIU SESJI (prawdziwy czas bez zawyżania do 60s)
    if (sessionData.isCompleted) {
      const realDurationSeconds =
        sessionData.durationSeconds != null
          ? Math.max(0, Math.round(sessionData.durationSeconds))
          : Math.max(0, Math.round((sessionData.durationMinutes || 0) * 60));
      const activeMinutes = Number((realDurationSeconds / 60).toFixed(2));

      activityService.recordActivity({
        type: 'TUTOR_SESSION_COMPLETED',
        durationMinutes: activeMinutes,
        durationSeconds: realDurationSeconds,
        subject: sessionData.detectedSubject,
        topic: sessionData.detectedTopic,
        source: 'tutor',
        linkedTutorSessionId: sessionData.id,
        details: {
          sessionId: sessionData.id,
          messageCount: sessionData.messages.length,
          engine: selectedEngine,
          elevenlabsConversationId: sessionData.elevenlabsConversationId,
          agentMode: resolvedAgentMode,
          tutorIdentity: resolvedTutorIdentity
        }
      });

      if (sessionData.detectedSubject || sessionData.detectedTopic) {
        const tutorLabel =
          resolvedAgentMode === 'MAYA_LANGUAGE_PRACTICE' ? resolvedTutorIdentity : 'Tutorem Maya';
        memoryService.autoResolveMatchingMistake(
          sessionData.detectedSubject || '',
          `${sessionData.detectedTopic || ''} ${sessionData.title || ''}`,
          `Pomyślne omówienie tematu z ${tutorLabel}: ${sessionData.title || sessionData.detectedTopic}`
        );
      }
    }

    setConversations((prev) => {
      const existingIndex = prev.findIndex((c) => c.id === sessionData.id);
      const updatedConv: Conversation = {
        id: sessionData.id,
        title: sessionData.title,
        type: 'tutor',
        detectedSubject: sessionData.detectedSubject,
        detectedTopic: sessionData.detectedTopic,
        createdAt: existingIndex >= 0 ? prev[existingIndex].createdAt : new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        messages: sessionData.messages.map((m) => ({
          id: m.id,
          sender: m.sender,
          text: m.text,
          timestamp: m.timestamp
        })),
        metadata: {
          conversationEngine: selectedEngine,
          conversationEngineLabel:
            selectedEngine === 'elevenlabs' ? 'ElevenLabs Conversational AI' : 'Kerykio Learn',
          elevenlabsConversationId: sessionData.elevenlabsConversationId,
          durationMinutes: sessionData.durationMinutes,
          agentMode: resolvedAgentMode,
          tutorIdentity: resolvedTutorIdentity
        }
      };
      if (existingIndex >= 0) {
        const next = [...prev];
        next[existingIndex] = updatedConv;
        return next;
      }
      return [updatedConv, ...prev];
    });
  };

  // Wyczyść całą historię rozmów (potwierdzenie odbywa się w oknie Liquid Glass przed wywołaniem)
  const handleClearHistory = () => {
    speechService.stopSpeaking();
    setIsExplicitNewChat(false);
    const idsToDelete = conversationsRef.current.map((c) => c.id).filter(Boolean);
    setConversations([]);
    if (isPersonalizedSession && account && !account.isGuest && idsToDelete.length > 0) {
      userCloudSyncService.recordDeletion('conversations', idsToDelete);
    }
    setActiveConversationId(null);
  };

  // Ujednolicona obsługa otwierania i czyszczenia historii ze wszystkich 4 modułów (Chat, Tutor, Pomoc, Wsparcie)
  const handleOpenHelpHistory = (item: PersistentHelpHistoryItem) => {
    speechService.stopSpeaking();
    if (backgroundTaskService.openHelpHistoryGuide(item)) {
      setActiveTab('help');
    }
  };

  const handleOpenSupportHistory = (item: PersistentSupportHistoryItem) => {
    speechService.stopSpeaking();
    if (backgroundTaskService.openSupportHistoryDiagnosis(item)) {
      setActiveTab('support');
    }
  };

  const handleDeleteHelpHistoryItem = (id: string) => {
    backgroundTaskService.deleteHelpHistoryItem(id);
  };

  const handleDeleteSupportHistoryItem = (id: string, diagnosticId?: string) => {
    backgroundTaskService.deleteSupportHistoryItem(id);
    if (diagnosticId && diagnosticId !== id) {
      backgroundTaskService.deleteSupportHistoryItem(diagnosticId);
    }
    if (diagnosticId) {
      void aiService.deleteSupportRecord(diagnosticId);
    }
  };

  const handleClearAllUnifiedHistory = () => {
    handleClearHistory();
    backgroundTaskService.clearHelpHistory();
    backgroundTaskService.clearSupportHistory();
    void aiService.clearAllSupportRecords();
  };

  // Wyczyść wyłącznie historię rozmów Czatu AI (pozostawiając sesje Tutora)
  const handleClearChatHistoryOnly = () => {
    speechService.stopSpeaking();
    setIsExplicitNewChat(false);
    const idsToDelete = conversationsRef.current
      .filter((c) => c.type !== 'tutor' && !c.id.startsWith('tutor-'))
      .map((c) => c.id)
      .filter(Boolean);
    setConversations((prev) =>
      prev.filter((c) => c.type === 'tutor' || c.id.startsWith('tutor-'))
    );
    if (isPersonalizedSession && account && !account.isGuest && idsToDelete.length > 0) {
      userCloudSyncService.recordDeletion('conversations', idsToDelete);
    }
    if (activeConversationId) {
      const current = conversations.find((c) => c.id === activeConversationId);
      if (!current || (current.type !== 'tutor' && !current.id.startsWith('tutor-'))) {
        setActiveConversationId(null);
      }
    }
  };

  // Wyczyść wyłącznie historię sesji Tutora Maya (pozostawiając w widoku Historii z pustym stanem)
  const handleClearTutorHistoryOnly = () => {
    speechService.stopSpeaking();
    setIsExplicitNewChat(false);
    const idsToDelete = conversationsRef.current
      .filter((c) => c.type === 'tutor' || c.id.startsWith('tutor-'))
      .map((c) => c.id)
      .filter(Boolean);
    setConversations((prev) =>
      prev.filter((c) => c.type !== 'tutor' && !c.id.startsWith('tutor-'))
    );
    if (isPersonalizedSession && account && !account.isGuest && idsToDelete.length > 0) {
      userCloudSyncService.recordDeletion('conversations', idsToDelete);
    }
    if (activeConversationId) {
      const current = conversations.find((c) => c.id === activeConversationId);
      if (current && (current.type === 'tutor' || current.id.startsWith('tutor-'))) {
        setActiveConversationId(null);
      }
    }
  };

  // Dodawanie XP (wyłączone w trybie bez personalizacji)
  const handleAddXP = (amount: number) => {
    if (!isPersonalizedSession) return;
    setProgress((prev) => {
      const newXp = prev.xp + amount;
      const newLevel = Math.floor(newXp / 100) + 1;
      return {
        ...prev,
        xp: newXp,
        level: newLevel
      };
    });
  };

  // Wspólna synchronizacja profilu i powiązanych ustawień Tutora AI
  const handleProfileStateUpdate = (updatedProfile: UserProfile) => {
    setProfile(updatedProfile);
    setSettings((prev) => applyProfileToUserSettings(prev, updatedProfile));
  };

  // Zakończenie Onboardingu
  const handleOnboardingComplete = (completedProfile: UserProfile) => {
    const activeAccount = authService.getCurrentAccount();
    setAccount(activeAccount);
    setPendingQrPairToken(null);
    setSessionMode('personalized');
    try {
      localStorage.removeItem('kerykio_learn_skipped_onboarding');
    } catch {}
    setEphemeralConversation(null);
    setActiveConversationId(null);
    setIsConversationFromHistory(false);
    handleProfileStateUpdate(completedProfile);
    if (typeof window !== 'undefined') {
      const convKey = getConversationStorageKey(activeAccount);
      const savedConv = localStorage.getItem(convKey);
      let parsedFromStorage: Conversation[] = [];
      if (savedConv) {
        try {
          const parsed = JSON.parse(savedConv);
          if (Array.isArray(parsed)) {
            parsedFromStorage = parsed;
          }
        } catch {}
      }
      setConversations((prev) => {
        const merged = mergeConversations(parsedFromStorage, prev) as Conversation[];
        lastSyncedConversationsJsonRef.current = JSON.stringify(merged);
        knownConvIdsRef.current = new Set(merged.map((c) => c.id));
        return merged;
      });
      const savedProg = localStorage.getItem(getProgressStorageKey(activeAccount));
      if (savedProg) {
        try {
          setProgress(JSON.parse(savedProg));
        } catch {}
      } else {
        setProgress({
          xp: 20,
          level: 1,
          streakDays: 1,
          lastActiveDate: new Date().toISOString().split('T')[0],
          completedSessions: 0
        });
      }
    }
    manualOnboardingOpenedRef.current = false;
    setIsOnboardingOpen(false);
    const snapOverlay = navigationHistory.getCurrentSnapshot().overlay;
    if (snapOverlay === 'onboarding' || snapOverlay === 'qr_camera') {
      navigationHistory.replaceView({ overlay: null });
    }
  };

  const handleOnboardingSkip = () => {
    manualOnboardingOpenedRef.current = false;
    setSessionMode('non_personalized');
    resetNonPersonalizedSessionData();
    setEphemeralConversation(null);
    setConversations([]);
    setActiveConversationId(null);
    setIsConversationFromHistory(false);
    setProfile((prev) => ({
      ...prev,
      preferredName: '',
      schoolField: '',
      educationLevel: 'auto',
      interests: [],
      customInterests: [],
      goals: [],
      onboardingCompleted: false,
      isPersonalized: false,
      isGuest: true
    }));
    setProgress({
      xp: 0,
      level: 1,
      streakDays: 0,
      lastActiveDate: new Date().toISOString().split('T')[0],
      completedSessions: 0
    });
    setSettings({ ...DEFAULT_USER_SETTINGS });
    try {
      localStorage.setItem('kerykio_learn_skipped_onboarding', 'true');
      localStorage.removeItem('kerykio_guest_settings_v4');
    } catch {}
    scrubNonPersonalizedStorage();
    setIsOnboardingOpen(false);
    navigationHistory.closeOverlay('onboarding');
  };

  // Otwieranie personalizacji z wpisem w historii
  const handleOpenPersonalization = () => {
    manualOnboardingOpenedRef.current = true;
    setOnboardingInitialView(null);
    setOnboardingInitialTab(null);
    setOnboardingAutoScanQr(false);
    setIsOnboardingOpen(true);
    navigationHistory.openOverlay('onboarding');
  };

  // Bezpośrednie otwieranie modala "Mam już konto" (Kod QR z urządzenia / Klucz Odzyskiwania)
  const handleOpenExistingAccountModal = (
    tab: 'recovery' | 'qr' = 'qr',
    options?: { autoScanQr?: boolean }
  ) => {
    manualOnboardingOpenedRef.current = true;
    setOnboardingInitialView('existing_account');
    setOnboardingInitialTab(tab);
    setOnboardingAutoScanQr(Boolean(options?.autoScanQr));
    setIsOnboardingOpen(true);
    navigationHistory.openOverlay('onboarding');
  };

  const handleCloseOnboardingModal = () => {
    manualOnboardingOpenedRef.current = false;
    setPendingQrPairToken(null);
    setOnboardingInitialView(null);
    setOnboardingInitialTab(null);
    setOnboardingAutoScanQr(false);
    setIsOnboardingOpen(false);
    const snapOverlay = navigationHistory.getCurrentSnapshot().overlay;
    if (snapOverlay === 'onboarding' || snapOverlay === 'qr_camera') {
      navigationHistory.closeOverlay(snapOverlay);
    }
  };

  // Otwieranie modala logowania z wpisem w historii
  const handleOpenAuthModal = () => {
    setIsAuthModalOpen(true);
    navigationHistory.openOverlay('auth');
  };

  // Zamykanie modala logowania
  const handleCloseAuthModal = () => {
    setIsAuthModalOpen(false);
    navigationHistory.closeOverlay('auth');
  };

  // Logowanie / zmiana konta
  const handleLoginSuccess = (newAccount: UserAccount) => {
    setAccount(newAccount);
    if (!profile.preferredName && newAccount.name) {
      setProfile((prev) => ({ ...prev, preferredName: newAccount.name }));
    }
  };

  // Wysłanie wiadomości w czacie (obsługa do 5 załączników oraz ukrytego kontekstu bez ujawniania technicznych promptów)
  const handleSendMessage = async (
    text: string,
    attachment?: Attachment | Attachment[],
    attachedGoalId?: string,
    options?: SendMessageOptions
  ) => {
    speechService.stopSpeaking();
    setIsExplicitNewChat(false);
    const rawAttachments: Attachment[] = Array.isArray(attachment)
      ? attachment
      : (attachment ? [attachment] : []);
    const primaryAttachment = rawAttachments[0];

    // Niewidzialny znacznik powiązania rozmowy z etapem planu nauki (usuwany z widocznego tekstu wiadomości i tytułu)
    const planTagMatch = text.match(/<!--\s*PLAN_TAG:planId=([^&]+)&stepNumber=(\d+)\s*-->/);
    if (planTagMatch && isPersonalizedSession) {
      const planId = planTagMatch[1];
      const stepNumber = parseInt(planTagMatch[2], 10);
      learningPlanService.recordChatActivity(planId, stepNumber);
    }
    const cleanVisibleText = text.replace(/<!--\s*PLAN_TAG:[^>]*-->/g, '').trim();

    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      sender: 'user',
      text: cleanVisibleText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      attachment: primaryAttachment,
      attachments: rawAttachments.length > 0 ? rawAttachments : undefined,
      attachedGoalId,
      attachedUrl: options?.attachedUrl,
      isWebResearchEnabled: options?.isWebResearchEnabled,
      aiPromptOverride: options?.hiddenInstruction,
      contextOrigin: options?.contextOrigin
    };

    let convId = options?.forceNewConversation ? null : activeConversationId;
    if (convId) {
      const activeConv = activeChatList.find((c) => c.id === convId);
      if (activeConv && (activeConv.type === 'tutor' || activeConv.id.startsWith('tutor-'))) {
        convId = null;
      }
    }
    if (!convId && !options?.forceNewConversation && currentConversation) {
      convId = currentConversation.id;
    }
    const priorHistory = convId ? currentMessages : [];

    if (!convId) {
      convId = 'conv-' + Date.now();
      const computedTitle =
        options?.conversationTitleHint?.trim() ||
        cleanVisibleText.slice(0, 42) ||
        (options?.attachedUrl ? `Analiza linku: ${options.attachedUrl.replace(/^https?:\/\//i, '').slice(0, 32)}` : '') ||
        (primaryAttachment ? primaryAttachment.name : 'Nowa rozmowa');
      const newConv: Conversation = {
        id: convId,
        title: computedTitle,
        type: 'chat',
        createdAt: new Date().toLocaleString(),
        updatedAt: new Date().toLocaleString(),
        messages: [userMsg]
      };
      updateActiveChatList((prev) => [newConv, ...prev]);
      setIsConversationFromHistory(false);
      setActiveConversationId(convId);
    } else {
      updateActiveChatList((prev) =>
        prev.map((c) =>
          c.id === convId
            ? { ...c, messages: [...c.messages, userMsg], updatedAt: new Date().toLocaleString() }
            : c
        )
      );
    }

    setIsLoading(true);

    const targetConvId = convId;
    const assistantMsgId = (Date.now() + 1).toString();
    let accumulatedText = '';

    const memoryIntent = isPersonalizedSession ? memoryService.parseMemoryIntent(cleanVisibleText) : null;
    const memoryDeleteIntent = isPersonalizedSession && !memoryIntent ? memoryService.parseMemoryDeleteIntent(cleanVisibleText) : null;
    const goalDeleteIntent = isPersonalizedSession && !memoryIntent && !memoryDeleteIntent ? goalService.parseGoalDeleteIntent(cleanVisibleText) : null;

    const initialAssistantMsg: ChatMessage = {
      id: assistantMsgId,
      sender: 'assistant',
      text: '',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      memoryStatus: memoryIntent ? 'saving' : (memoryDeleteIntent ? 'deleting' : undefined),
      memoryFact: memoryIntent ? memoryIntent.cleanedFact : (memoryDeleteIntent ? memoryDeleteIntent.cleanedTarget : undefined),
      goalStatus: goalDeleteIntent ? 'deleting' : undefined,
      goalTitle: goalDeleteIntent ? (goalDeleteIntent.cleanedTarget || 'ten cel') : undefined
    };

    updateActiveChatList((prev) =>
      prev.map((c) =>
        c.id === targetConvId
          ? { ...c, messages: [...c.messages, initialAssistantMsg] }
          : c
      )
    );

    let memoryDeleteResult: { deletedItems: UserMemoryItem[]; blockedNonChatItems: UserMemoryItem[]; isClearAll: boolean } | null = null;
    let goalDeleteResult: { deletedGoals: LearningGoal[]; blockedNonChatGoals: LearningGoal[]; isClearAll: boolean } | null = null;

    if (memoryIntent) {
      soundEffects.play('processStart');
      const savedMem = await memoryService.addMemory(
        memoryIntent.category,
        memoryIntent.cleanedFact,
        'user_specified',
        'high',
        'chat'
      );

      // Krótka, płynna animacja "Zapisywanie w pamięci długoterminowej..."
      await new Promise((resolve) => setTimeout(resolve, 1100));

      const isConfirmedMemorySave =
        !account || account.isGuest || !account.id ? true : savedMem?.confirmedByBackend === true;
      soundEffects.play('pop');
      updateActiveChatList((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, memoryStatus: isConfirmedMemorySave ? 'saved' : undefined }
                    : m
                )
              }
            : c
        )
      );

      await new Promise((resolve) => setTimeout(resolve, 550));
    } else if (memoryDeleteIntent) {
      soundEffects.play('processStart');
      memoryDeleteResult = await memoryService.deleteMatchingMemories(memoryDeleteIntent.cleanedTarget, { onlyChatOrigin: true });

      // Krótka, płynna animacja "Usuwam z pamięci długoterminowej..."
      await new Promise((resolve) => setTimeout(resolve, 1100));

      soundEffects.play('pop');
      updateActiveChatList((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId ? { ...m, memoryStatus: 'deleted' } : m
                )
              }
            : c
        )
      );

      await new Promise((resolve) => setTimeout(resolve, 550));
    } else if (goalDeleteIntent) {
      soundEffects.play('processStart');
      goalDeleteResult = goalService.deleteMatchingChatGoals(goalDeleteIntent.cleanedTarget, attachedGoalId);

      // Krótka, płynna animacja "Usuwam cel z czatu..."
      await new Promise((resolve) => setTimeout(resolve, 1100));

      soundEffects.play('pop');
      updateActiveChatList((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId ? { ...m, goalStatus: 'deleted' } : m
                )
              }
            : c
        )
      );

      await new Promise((resolve) => setTimeout(resolve, 550));
    }

    const resolvedUserId = account?.id || profile.id || profile.uniqueStudentId;
    let lastStreamPreloadLength = 0;

    try {
      await aiService.streamMessage(
        {
          text: cleanVisibleText,
          hiddenInstruction: options?.hiddenInstruction,
          mistakeContext: options?.mistakeContext,
          history: priorHistory,
          educationLevel: settings.educationLevel,
          style: settings.responseStyle,
          attachment: primaryAttachment,
          attachments: rawAttachments.length > 0 ? rawAttachments : undefined,
          userId: resolvedUserId,
          conversationId: targetConvId,
          userMessageId: userMsg.id,
          assistantMessageId: assistantMsgId,
          conversationTitle: options?.conversationTitleHint || currentConversation?.title,
          userProfile: {
            ...profile,
            id: resolvedUserId,
            uniqueStudentId: profile.uniqueStudentId || resolvedUserId
          },
          personalizationPreferences: settings.personalizationPreferences,
          isWebResearchEnabled: options?.isWebResearchEnabled,
          attachedUrl: options?.attachedUrl
        },
        (chunk) => {
          accumulatedText += chunk;
          // Buforowanie audio w tle już podczas pisania przez AI
          if (
            accumulatedText.length - lastStreamPreloadLength >= 40 &&
            /[.!?\n]/.test(accumulatedText)
          ) {
            lastStreamPreloadLength = accumulatedText.length;
            speechService.preloadStreamingTurn(accumulatedText);
          }
          updateActiveChatList((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            text: accumulatedText,
                            memoryStatus: memoryIntent ? 'saved' : (memoryDeleteIntent ? 'deleted' : m.memoryStatus),
                            goalStatus: goalDeleteIntent ? 'deleted' : m.goalStatus
                          }
                        : m
                    )
                  }
                : c
            )
          );
        },
        (result) => {
          const getGoalDeleteFeedback = () => {
            if (!goalDeleteIntent) return null;
            if (goalDeleteResult?.deletedGoals && goalDeleteResult.deletedGoals.length > 0) {
              const titles = goalDeleteResult.deletedGoals.map((g) => `„${g.title}”`).join(', ');
              return `Usunąłem z Twoich celów zadanie utworzone przez czat: **${titles}** 🎯.\n\nTwoja lista celów została pomyślnie zaktualizowana.`;
            }
            if (goalDeleteResult?.blockedNonChatGoals && goalDeleteResult.blockedNonChatGoals.length > 0) {
              const titles = goalDeleteResult.blockedNonChatGoals.map((g) => `„${g.title}”`).join(', ');
              return `🛡️ **Cel chroniony:** Cel **${titles}** został utworzony ręcznie poza czatem.\n\nJako asystent czatu mam uprawnienia do usuwania wyłącznie celów utworzonych bezpośrednio w czacie. Aby go edytować lub usunąć, przejdź do zakładki **Cele** w menu nauki.`;
            }
            return `Nie znalazłem na liście celów utworzonych przez czat żadnego zadania pasującego do: **„${goalDeleteIntent.cleanedTarget || 'wskazanego'}”**.`;
          };

          const getMemoryDeleteFeedback = () => {
            if (!memoryDeleteIntent) return null;
            if (memoryDeleteResult?.deletedItems && memoryDeleteResult.deletedItems.length > 0) {
              const facts = memoryDeleteResult.deletedItems.map((m) => `„${m.content}”`).join(', ');
              return `Usunąłem z Twojej pamięci długoterminowej informację zapisaną z czatu: **${facts}** 🗑️.\n\nNie będę już brać tego pod uwagę.`;
            }
            if (memoryDeleteResult?.blockedNonChatItems && memoryDeleteResult.blockedNonChatItems.length > 0) {
              const facts = memoryDeleteResult.blockedNonChatItems.map((m) => `„${m.content}”`).join(', ');
              return `🛡️ **Pamięć chroniona:** Informacja **${facts}** została dodana ręcznie w profilu lub ustawieniach.\n\nJako asystent czatu mam uprawnienia do usuwania wyłącznie faktów utrwalonych z poziomu czatu. Aby usunąć ten wpis, przejdź do ustawień pamięci lub edycji profilu.`;
            }
            return `Nie znalazłem w pamięci wpisów utworzonych przez czat pasujących do: **„${memoryDeleteIntent.cleanedTarget}”**.`;
          };

          const finalAssistantText =
            getGoalDeleteFeedback() ||
            getMemoryDeleteFeedback() ||
            result.text ||
            (result.cancelledByUser ? '*(Odpowiedź zatrzymana na życzenie użytkownika)*' : '');

          speechService.preloadMessage(finalAssistantText);

          updateActiveChatList((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            text: finalAssistantText,
                            cancelledByUser: result.cancelledByUser || m.cancelledByUser,
                            interactiveElement: result.interactiveElement,
                            memoryStatus: memoryIntent ? 'saved' : (memoryDeleteIntent ? 'deleted' : undefined),
                            goalStatus: goalDeleteIntent ? 'deleted' : undefined,
                            memorySaved: memoryIntent
                              ? {
                                  fact: memoryIntent.cleanedFact,
                                  category: memoryIntent.category,
                                  savedAt: new Date().toISOString()
                                }
                              : undefined,
                            memoryDeleted: memoryDeleteIntent
                              ? {
                                  fact: memoryDeleteResult?.deletedItems.length
                                    ? memoryDeleteResult.deletedItems.map((item) => item.content).join(', ')
                                    : (memoryDeleteResult?.blockedNonChatItems.length
                                        ? memoryDeleteResult.blockedNonChatItems.map((item) => item.content).join(', ')
                                        : memoryDeleteIntent.cleanedTarget),
                                  deletedAt: new Date().toISOString(),
                                  deletedCount: memoryDeleteResult?.deletedItems.length || 0,
                                  blockedNonChatCount: memoryDeleteResult?.blockedNonChatItems.length || 0
                                }
                              : undefined,
                            goalDeleted: goalDeleteIntent
                              ? {
                                  goalTitle: goalDeleteResult?.deletedGoals.length
                                    ? goalDeleteResult.deletedGoals.map((g) => g.title).join(', ')
                                    : (goalDeleteResult?.blockedNonChatGoals.length
                                        ? goalDeleteResult.blockedNonChatGoals.map((g) => g.title).join(', ')
                                        : (goalDeleteIntent.cleanedTarget || 'cel')),
                                  deletedAt: new Date().toISOString(),
                                  deletedCount: goalDeleteResult?.deletedGoals.length || 0,
                                  blockedNonChatCount: goalDeleteResult?.blockedNonChatGoals.length || 0
                                }
                              : undefined
                          }
                        : m
                    ),
                    updatedAt: new Date().toLocaleString()
                  }
                : c
            )
          );
          setIsLoading(false);
          soundEffects.play('generationComplete');
          handleAddXP(15);

          if (!isPersonalizedSession) {
            return;
          }

          // Automatyczne zaliczenie/postęp etapu planu nauki po odpowiedzi asystenta
          if (planTagMatch) {
            const planId = planTagMatch[1];
            const stepNumber = parseInt(planTagMatch[2], 10);
            learningPlanService.recordChatActivity(planId, stepNumber);
          }

          // Centralny Activity Engine: Analiza edukacyjna rozmowy w czacie (czas liczony stoperem studyTimerService w tle, bez sztucznego zawyżania 20s)
          const detection = activityService.detectEducationalTopic(`${text}\n${result.text}`);
          if (detection.isEducational) {
            if (activeTab === 'chat') {
              studyTimerService.updateMetadata({
                convId: targetConvId,
                subject: detection.subject,
                topic: detection.topic
              });
            }
            activityService.recordActivity({
              type: 'CHAT_MESSAGE_SENT',
              durationMinutes: 0,
              durationSeconds: 0,
              subject: detection.subject,
              topic: detection.topic,
              source: 'chat',
              details: {
                isEducational: true,
                convId: targetConvId,
                preview: text.slice(0, 80)
              }
            });

            // Tło AI: Automatyczne sprawdzanie opanowania błędów lub identyfikacja trudności w czacie
            const lowerAss = (result.text || '').toLowerCase();
            const positiveMatches = ['świetnie', 'dokładnie', 'bardzo dobrze', 'poprawnie', 'prawidłowo', 'brawo', 'masz rację', 'zgadza się', 'idealnie', 'to właściwe rozwiązanie', 'dobra robota'];
            const mistakeMatches = ['wkradł się błąd', 'to nie jest poprawny wzór', 'niepoprawna odpowiedź', 'uważaj na znak', 'błędna odpowiedź', 'nie do końca', 'popełniłeś błąd'];

            if (positiveMatches.some((pm) => lowerAss.includes(pm))) {
              memoryService.autoResolveMatchingMistake(
                detection.subject || '',
                `${detection.topic || ''} ${text}`,
                'Opanowano w czacie: poprawna odpowiedź i zrozumienie tematu'
              );
            } else if (mistakeMatches.some((mm) => lowerAss.includes(mm))) {
              memoryService.recordMistake(
                detection.subject || 'Ogólne',
                detection.topic || 'Pojęcie z czatu',
                `Błąd w czacie: ${text.slice(0, 90)}`,
                result.text.slice(0, 160),
                'chat',
                { conversationId: targetConvId, messageId: assistantMsgId }
              );
            }
          }
        },
        (err) => {
          const getGoalDeleteFeedback = () => {
            if (!goalDeleteIntent) return null;
            if (goalDeleteResult?.deletedGoals && goalDeleteResult.deletedGoals.length > 0) {
              const titles = goalDeleteResult.deletedGoals.map((g) => `„${g.title}”`).join(', ');
              return `Usunąłem z Twoich celów zadanie utworzone przez czat: **${titles}** 🎯.\n\nTwoja lista celów została pomyślnie zaktualizowana.`;
            }
            if (goalDeleteResult?.blockedNonChatGoals && goalDeleteResult.blockedNonChatGoals.length > 0) {
              const titles = goalDeleteResult.blockedNonChatGoals.map((g) => `„${g.title}”`).join(', ');
              return `🛡️ **Cel chroniony:** Cel **${titles}** został utworzony ręcznie poza czatem.\n\nJako asystent czatu mam uprawnienia do usuwania wyłącznie celów utworzonych bezpośrednio w czacie. Aby go edytować lub usunąć, przejdź do zakładki **Cele** w menu nauki.`;
            }
            return `Nie znalazłem na liście celów utworzonych przez czat żadnego zadania pasującego do: **„${goalDeleteIntent.cleanedTarget || 'wskazanego'}”**.`;
          };

          const getMemoryDeleteFeedback = () => {
            if (!memoryDeleteIntent) return null;
            if (memoryDeleteResult?.deletedItems && memoryDeleteResult.deletedItems.length > 0) {
              const facts = memoryDeleteResult.deletedItems.map((m) => `„${m.content}”`).join(', ');
              return `Usunąłem z Twojej pamięci długoterminowej informację zapisaną z czatu: **${facts}** 🗑️.\n\nNie będę już brać tego pod uwagę.`;
            }
            if (memoryDeleteResult?.blockedNonChatItems && memoryDeleteResult.blockedNonChatItems.length > 0) {
              const facts = memoryDeleteResult.blockedNonChatItems.map((m) => `„${m.content}”`).join(', ');
              return `🛡️ **Pamięć chroniona:** Informacja **${facts}** została dodana ręcznie w profilu lub ustawieniach.\n\nJako asystent czatu mam uprawnienia do usuwania wyłącznie faktów utrwalonych z poziomu czatu. Aby usunąć ten wpis, przejdź do ustawień pamięci lub edycji profilu.`;
            }
            return `Nie znalazłem w pamięci wpisów utworzonych przez czat pasujących do: **„${memoryDeleteIntent.cleanedTarget}”**.`;
          };

          const isSizeError = typeof err === 'string' && (err.includes('413') || err.toLowerCase().includes('rozmiar'));
          const partialPreserved = accumulatedText.trim();
          const baseErrText = isSizeError
            ? `⚠️ ${err}\n\n*Wskazówka: Zdjęcia i zrzuty ekranu są automatycznie optymalizowane, ale duże dokumenty PDF powyżej 25 MB warto skompresować lub podzielić na strony przed analizą.*`
            : partialPreserved
            ? `${partialPreserved}\n\n⚠️ *(Przerwano połączenie przed zakończeniem odpowiedzi: ${err})*`
            : `Wystąpił problem: ${err}. Spróbuj ponownie.`;
          const fallbackText =
            getGoalDeleteFeedback() ||
            getMemoryDeleteFeedback() ||
            (memoryIntent
              ? `Zapisałem w Twojej pamięci długoterminowej: **„${memoryIntent.cleanedFact}”** 🧠.\n\nBędę o tym pamiętać przy kolejnych lekcjach!`
              : baseErrText);

          updateActiveChatList((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            text: fallbackText,
                            memoryStatus: memoryIntent ? 'saved' : (memoryDeleteIntent ? 'deleted' : undefined),
                            goalStatus: goalDeleteIntent ? 'deleted' : undefined,
                            memorySaved: memoryIntent
                              ? {
                                  fact: memoryIntent.cleanedFact,
                                  category: memoryIntent.category,
                                  savedAt: new Date().toISOString()
                                }
                              : undefined,
                            memoryDeleted: memoryDeleteIntent
                              ? {
                                  fact: memoryDeleteResult?.deletedItems.length
                                    ? memoryDeleteResult.deletedItems.map((item) => item.content).join(', ')
                                    : (memoryDeleteResult?.blockedNonChatItems.length
                                        ? memoryDeleteResult.blockedNonChatItems.map((item) => item.content).join(', ')
                                        : memoryDeleteIntent.cleanedTarget),
                                  deletedAt: new Date().toISOString(),
                                  deletedCount: memoryDeleteResult?.deletedItems.length || 0,
                                  blockedNonChatCount: memoryDeleteResult?.blockedNonChatItems.length || 0
                                }
                              : undefined,
                            goalDeleted: goalDeleteIntent
                              ? {
                                  goalTitle: goalDeleteResult?.deletedGoals.length
                                    ? goalDeleteResult.deletedGoals.map((g) => g.title).join(', ')
                                    : (goalDeleteResult?.blockedNonChatGoals.length
                                        ? goalDeleteResult.blockedNonChatGoals.map((g) => g.title).join(', ')
                                        : (goalDeleteIntent.cleanedTarget || 'cel')),
                                  deletedAt: new Date().toISOString(),
                                  deletedCount: goalDeleteResult?.deletedGoals.length || 0,
                                  blockedNonChatCount: goalDeleteResult?.blockedNonChatGoals.length || 0
                                }
                              : undefined
                          }
                        : m
                    )
                  }
                : c
            )
          );
          setIsLoading(false);
        }
      );
    } catch (err: any) {
      const getGoalDeleteFeedback = () => {
        if (!goalDeleteIntent) return null;
        if (goalDeleteResult?.deletedGoals && goalDeleteResult.deletedGoals.length > 0) {
          const titles = goalDeleteResult.deletedGoals.map((g) => `„${g.title}”`).join(', ');
          return `Usunąłem z Twoich celów zadanie utworzone przez czat: **${titles}** 🎯.\n\nTwoja lista celów została pomyślnie zaktualizowana.`;
        }
        if (goalDeleteResult?.blockedNonChatGoals && goalDeleteResult.blockedNonChatGoals.length > 0) {
          const titles = goalDeleteResult.blockedNonChatGoals.map((g) => `„${g.title}”`).join(', ');
          return `🛡️ **Cel chroniony:** Cel **${titles}** został utworzony ręcznie poza czatem.\n\nJako asystent czatu mam uprawnienia do usuwania wyłącznie celów utworzonych bezpośrednio w czacie. Aby go edytować lub usunąć, przejdź do zakładki **Cele** w menu nauki.`;
        }
        return `Nie znalazłem na liście celów utworzonych przez czat żadnego zadania pasującego do: **„${goalDeleteIntent.cleanedTarget || 'wskazanego'}”**.`;
      };

      const getMemoryDeleteFeedback = () => {
        if (!memoryDeleteIntent) return null;
        if (memoryDeleteResult?.deletedItems && memoryDeleteResult.deletedItems.length > 0) {
          const facts = memoryDeleteResult.deletedItems.map((m) => `„${m.content}”`).join(', ');
          return `Usunąłem z Twojej pamięci długoterminowej informację zapisaną z czatu: **${facts}** 🗑️.\n\nNie będę już brać tego pod uwagę.`;
        }
        if (memoryDeleteResult?.blockedNonChatItems && memoryDeleteResult.blockedNonChatItems.length > 0) {
          const facts = memoryDeleteResult.blockedNonChatItems.map((m) => `„${m.content}”`).join(', ');
          return `🛡️ **Pamięć chroniona:** Informacja **${facts}** została dodana ręcznie w profilu lub ustawieniach.\n\nJako asystent czatu mam uprawnienia do usuwania wyłącznie faktów utrwalonych z poziomu czatu. Aby usunąć ten wpis, przejdź do ustawień pamięci lub edycji profilu.`;
        }
        return `Nie znalazłem w pamięci wpisów utworzonych przez czat pasujących do: **„${memoryDeleteIntent.cleanedTarget}”**.`;
      };

      const catchFallbackText = getGoalDeleteFeedback() || getMemoryDeleteFeedback() || (memoryIntent
        ? `Zapisałem w Twojej pamięci długoterminowej: **„${memoryIntent.cleanedFact}”** 🧠.\n\nBędę o tym pamiętać przy kolejnych lekcjach!`
        : `Błąd połączenia: ${err.message || err}`);

      updateActiveChatList((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        text: catchFallbackText,
                        memoryStatus: memoryIntent ? 'saved' : (memoryDeleteIntent ? 'deleted' : undefined),
                        goalStatus: goalDeleteIntent ? 'deleted' : undefined,
                        memorySaved: memoryIntent
                          ? {
                              fact: memoryIntent.cleanedFact,
                              category: memoryIntent.category,
                              savedAt: new Date().toISOString()
                            }
                          : undefined,
                        memoryDeleted: memoryDeleteIntent
                          ? {
                              fact: memoryDeleteResult?.deletedItems.length
                                ? memoryDeleteResult.deletedItems.map((item) => item.content).join(', ')
                                : (memoryDeleteResult?.blockedNonChatItems.length
                                    ? memoryDeleteResult.blockedNonChatItems.map((item) => item.content).join(', ')
                                    : memoryDeleteIntent.cleanedTarget),
                              deletedAt: new Date().toISOString(),
                              deletedCount: memoryDeleteResult?.deletedItems.length || 0,
                              blockedNonChatCount: memoryDeleteResult?.blockedNonChatItems.length || 0
                            }
                          : undefined,
                        goalDeleted: goalDeleteIntent
                          ? {
                              goalTitle: goalDeleteResult?.deletedGoals.length
                                ? goalDeleteResult.deletedGoals.map((g) => g.title).join(', ')
                                : (goalDeleteResult?.blockedNonChatGoals.length
                                    ? goalDeleteResult.blockedNonChatGoals.map((g) => g.title).join(', ')
                                    : (goalDeleteIntent.cleanedTarget || 'cel')),
                              deletedAt: new Date().toISOString(),
                              deletedCount: goalDeleteResult?.deletedGoals.length || 0,
                              blockedNonChatCount: goalDeleteResult?.blockedNonChatGoals.length || 0
                            }
                          : undefined
                      }
                    : m
                )
              }
            : c
        )
      );
      setIsLoading(false);
    }
  };

  // Zatrzymanie aktualnie generowanej odpowiedzi czatu
  const handleStopGeneration = () => {
    const aborted = aiService.stopGeneration();
    setIsLoading(false);
    if (!activeConversationId) return;
    updateActiveChatList((prev) =>
      prev.map((c) => {
        if (c.id !== activeConversationId) return c;
        const msgs = [...c.messages];
        for (let i = msgs.length - 1; i >= 0; i--) {
          if (msgs[i].sender === 'assistant') {
            msgs[i] = {
              ...msgs[i],
              cancelledByUser: true,
              text: msgs[i].text || '*(Odpowiedź zatrzymana na życzenie użytkownika)*'
            };
            break;
          }
        }
        return { ...c, messages: msgs, updatedAt: new Date().toLocaleString() };
      })
    );
    if (isPersonalizedSession && account && !account.isGuest) {
      userCloudSyncService.markDirty('conversations', { immediate: true });
    }
    soundEffects.play('pop');
  };

  // Ocena odpowiedzi czatu (Like w górę / Like w dół) z optymistycznym stanem i odpornością na błędy
  const handleMessageFeedback = async (
    messageId: string,
    feedback: 'up' | 'down' | null,
    conversationId?: string
  ): Promise<void> => {
    const ownerConv =
      (conversationId && activeChatList.find((c) => c.id === conversationId)) ||
      activeChatList.find((c) => c.id === activeConversationId && c.messages.some((m) => m.id === messageId)) ||
      (currentConversation && currentConversation.messages.some((m) => m.id === messageId) ? currentConversation : undefined) ||
      activeChatList.find((c) => c.messages.some((m) => m.id === messageId));

    const targetConvId = ownerConv?.id || conversationId || activeConversationId || 'current_chat';
    const targetMsg = ownerConv?.messages.find((m) => m.id === messageId);
    const rawPrev = targetMsg?.feedback ?? null;
    const optimisticTs = feedback ? new Date().toISOString() : null;

    soundEffects.play('pop');

    const applyFeedbackState = (rating: 'up' | 'down' | null, ts: string | null) => {
      updateActiveChatList((prev) =>
        prev.map((c) =>
          c.id === targetConvId || (!targetConvId && c.messages.some((m) => m.id === messageId))
            ? {
                ...c,
                messages: c.messages.map((m) => {
                  if (m.id !== messageId) return m;
                  const updatedVersions = m.versions ? [...m.versions] : undefined;
                  if (
                    updatedVersions &&
                    m.currentVersionIndex !== undefined &&
                    updatedVersions[m.currentVersionIndex]
                  ) {
                    updatedVersions[m.currentVersionIndex] = {
                      ...updatedVersions[m.currentVersionIndex],
                      feedback: rating
                    };
                  }
                  return {
                    ...m,
                    feedback: rating,
                    feedbackTimestamp: ts,
                    versions: updatedVersions
                  };
                })
              }
            : c
        )
      );
    };

    // Natychmiastowe optymistyczne utrwalenie oceny w interfejsie użytkownika
    applyFeedbackState(feedback, optimisticTs);

    // Próba synchronizacji z backendem — brak rollbacku w razie problemów sieciowych, lokalny stan jest zachowany
    try {
      const saved = await aiService.submitMessageFeedback({
        conversationId: targetConvId,
        messageId,
        rating: feedback
      });
      if (feedback && saved?.record?.updatedAt) {
        applyFeedbackState(feedback, saved.record.updatedAt);
      }
    } catch (err) {
      console.warn('Synchronizacja oceny z backendem powiadomiła o ograniczeniu, ocena zachowana lokalnie:', err);
    }
  };

  // Przełączanie wersji odpowiedzi asystenta (< x/x >)
  const handleSwitchMessageVersion = (assistantMessageId: string, targetVersionIndex: number) => {
    if (!activeConversationId) return;
    soundEffects.play('pop');
    updateActiveChatList((prev) =>
      prev.map((c) => {
        if (c.id !== activeConversationId) return c;
        return {
          ...c,
          messages: c.messages.map((m) => {
            if (m.id !== assistantMessageId || !m.versions || !m.versions[targetVersionIndex]) {
              return m;
            }
            const ver = m.versions[targetVersionIndex];
            return {
              ...m,
              text: ver.text,
              timestamp: ver.timestamp,
              regenerateStyle: ver.styleLabel,
              interactiveElement: ver.interactiveElement,
              feedback: ver.feedback ?? null,
              currentVersionIndex: targetVersionIndex,
              cancelledByUser: false
            };
          })
        };
      })
    );
  };

  // Ponowne wygenerowanie odpowiedzi asystenta w wybranym stylu
  const handleRegenerateMessage = async (
    assistantMessageId: string,
    styleKey: 'default' | 'shorter' | 'longer' | 'simpler' | 'professional' | 'scientific'
  ) => {
    const convId = activeConversationId;
    if (!convId || isLoading) return;
    speechService.stopSpeaking();
    setIsExplicitNewChat(false);
    const currentConv = activeChatList.find((c) => c.id === convId);
    if (!currentConv) return;

    const assIdx = currentConv.messages.findIndex((m) => m.id === assistantMessageId);
    if (assIdx === -1) return;

    const assistantMsg = currentConv.messages[assIdx];
    const precedingUserMsg = [...currentConv.messages.slice(0, assIdx)]
      .reverse()
      .find((m) => m.sender === 'user');
    if (!precedingUserMsg) return;

    const styleMetaMap: Record<
      typeof styleKey,
      { label: string; instruction: string; aiStyle: typeof settings.responseStyle }
    > = {
      default: {
        label: 'Ponowiona',
        instruction:
          'Wygeneruj odpowiedź na powyższe pytanie na nowo — przejrzyście, klarownie i krok po kroku.',
        aiStyle: settings.responseStyle
      },
      shorter: {
        label: 'Krócej',
        instruction:
          'Odpowiedz na powyższe pytanie znacznie KRÓCEJ i bardziej zwięźle — podaj samą esencję, kluczowe wzory i konkretny wniosek bez zbędnych dygresji.',
        aiStyle: 'prosto'
      },
      longer: {
        label: 'Dłużej',
        instruction:
          'Odpowiedz na powyższe pytanie znacznie DŁUŻEJ i bardziej szczegółowo — rozwiń każdy krok, dodaj szerszy kontekst, szczegółowe objaśnienia oraz dodatkowe przykłady.',
        aiStyle: 'szczegolowo'
      },
      simpler: {
        label: 'Prościej',
        instruction:
          'Wyjaśnij powyższe zagadnienie NAJPROŚCIEJ jak to możliwe — prostym, przystępnym językiem, z intuicyjną analogią z życia codziennego, tak aby osoba początkująca od razu zrozumiała.',
        aiStyle: 'prosto'
      },
      professional: {
        label: 'Profesjonalniej',
        instruction:
          'Odpowiedz w wysoce PROFESJONALNYM, eksperckim i eleganckim stylu — zachowaj wzorową strukturę, precyzyjną terminologię i formalny ton.',
        aiStyle: 'szczegolowo'
      },
      scientific: {
        label: 'Naukowo',
        instruction:
          'Odpowiedz w ścisłym stylu NAUKOWYM i akademickim — użyj pełnej precyzji definicji, formalnego zapisu wzorów, założeń teoretycznych oraz rygorystycznej analizy.',
        aiStyle: 'nauka'
      }
    };

    const chosenStyle = styleMetaMap[styleKey] || styleMetaMap.default;

    const existingVersions =
      assistantMsg.versions && assistantMsg.versions.length > 0
        ? [...assistantMsg.versions]
        : [
            {
              text: assistantMsg.text,
              timestamp: assistantMsg.timestamp,
              styleLabel: assistantMsg.regenerateStyle || 'Wersja 1',
              interactiveElement: assistantMsg.interactiveElement,
              feedback: assistantMsg.feedback ?? null
            }
          ];

    const prevIndex = assistantMsg.currentVersionIndex ?? (existingVersions.length - 1);
    if (existingVersions[prevIndex]) {
      existingVersions[prevIndex] = {
        ...existingVersions[prevIndex],
        feedback: assistantMsg.feedback ?? null
      };
    }

    const newVersionTimestamp = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit'
    });
    const newVersionIndex = existingVersions.length;
    existingVersions.push({
      text: '',
      timestamp: newVersionTimestamp,
      styleLabel: chosenStyle.label,
      feedback: null
    });

    updateActiveChatList((prev) =>
      prev.map((c) =>
        c.id === convId
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === assistantMessageId
                  ? {
                      ...m,
                      text: '',
                      timestamp: newVersionTimestamp,
                      regenerateStyle: chosenStyle.label,
                      cancelledByUser: false,
                      feedback: null,
                      versions: existingVersions,
                      currentVersionIndex: newVersionIndex
                    }
                  : m
              )
            }
          : c
      )
    );

    setIsLoading(true);
    let accumulatedText = '';
    const historyUpToUser = currentConv.messages.slice(0, assIdx);
    const resolvedUserId = account?.id || profile.id || profile.uniqueStudentId;

    const promptWithStyle =
      styleKey === 'default'
        ? precedingUserMsg.text
        : `${precedingUserMsg.text}\n\n[INSTRUKCJA STYLU ODPOWIEDZI: ${chosenStyle.instruction}]`;

    let lastStreamPreloadLength = 0;

    try {
      await aiService.streamMessage(
        {
          text: promptWithStyle,
          history: historyUpToUser,
          educationLevel: settings.educationLevel,
          style: chosenStyle.aiStyle,
          attachment: precedingUserMsg.attachment,
          attachments: precedingUserMsg.attachments,
          userId: resolvedUserId,
          conversationId: convId,
          userMessageId: precedingUserMsg.id,
          assistantMessageId: assistantMessageId,
          conversationTitle: currentConv.title,
          userProfile: {
            ...profile,
            id: resolvedUserId,
            uniqueStudentId: profile.uniqueStudentId || resolvedUserId
          },
          personalizationPreferences: settings.personalizationPreferences,
          isWebResearchEnabled: precedingUserMsg.isWebResearchEnabled,
          attachedUrl: precedingUserMsg.attachedUrl
        },
        (chunk) => {
          accumulatedText += chunk;
          if (
            accumulatedText.length - lastStreamPreloadLength >= 40 &&
            /[.!?\n]/.test(accumulatedText)
          ) {
            lastStreamPreloadLength = accumulatedText.length;
            speechService.preloadStreamingTurn(accumulatedText);
          }
          updateActiveChatList((prev) =>
            prev.map((c) => {
              if (c.id !== convId) return c;
              return {
                ...c,
                messages: c.messages.map((m) => {
                  if (m.id !== assistantMessageId) return m;
                  const updatedVers = [...(m.versions || existingVersions)];
                  if (updatedVers[newVersionIndex]) {
                    updatedVers[newVersionIndex] = {
                      ...updatedVers[newVersionIndex],
                      text: accumulatedText
                    };
                  }
                  return {
                    ...m,
                    text: accumulatedText,
                    versions: updatedVers,
                    currentVersionIndex: newVersionIndex
                  };
                })
              };
            })
          );
        },
        (result) => {
          const finalText =
            result.text ||
            (result.cancelledByUser ? '*(Odpowiedź zatrzymana na życzenie użytkownika)*' : '');
          speechService.preloadMessage(finalText);
          updateActiveChatList((prev) =>
            prev.map((c) => {
              if (c.id !== convId) return c;
              return {
                ...c,
                messages: c.messages.map((m) => {
                  if (m.id !== assistantMessageId) return m;
                  const updatedVers = [...(m.versions || existingVersions)];
                  if (updatedVers[newVersionIndex]) {
                    updatedVers[newVersionIndex] = {
                      ...updatedVers[newVersionIndex],
                      text: finalText,
                      interactiveElement: result.interactiveElement
                    };
                  }
                  return {
                    ...m,
                    text: finalText,
                    cancelledByUser: result.cancelledByUser,
                    interactiveElement: result.interactiveElement,
                    versions: updatedVers,
                    currentVersionIndex: newVersionIndex
                  };
                }),
                updatedAt: new Date().toLocaleString()
              };
            })
          );
          setIsLoading(false);
          soundEffects.play('generationComplete');
        },
        (err) => {
          const errText = `Wystąpił problem: ${err}. Spróbuj ponownie.`;
          updateActiveChatList((prev) =>
            prev.map((c) =>
              c.id === convId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMessageId ? { ...m, text: errText } : m
                    )
                  }
                : c
            )
          );
          setIsLoading(false);
        }
      );
    } catch {
      setIsLoading(false);
    }
  };

  // Przełączanie między wersjami edytowanej wiadomości użytkownika (< x/x >) wraz z podmianą całej odpowiedzi pod spodem
  const handleSwitchUserBranch = (userMessageId: string, targetBranchIndex: number) => {
    if (!activeConversationId || isLoading) return;
    soundEffects.play('pop');
    updateActiveChatList((prev) =>
      prev.map((c) => {
        if (c.id !== activeConversationId) return c;
        const userMsgIdx = c.messages.findIndex((m) => m.id === userMessageId);
        if (userMsgIdx === -1) return c;

        const userMsg = c.messages[userMsgIdx];
        if (!userMsg.editBranches || !userMsg.editBranches[targetBranchIndex]) return c;

        const currentIdx = userMsg.currentBranchIndex ?? userMsg.editBranches.length - 1;
        const currentFollowing = c.messages.slice(userMsgIdx + 1);

        const updatedBranches = userMsg.editBranches.map((b, idx) =>
          idx === currentIdx ? { ...b, followingMessages: currentFollowing } : b
        );

        const targetBranch = updatedBranches[targetBranchIndex];
        const switchedUserMsg: ChatMessage = {
          ...userMsg,
          text: targetBranch.text,
          timestamp: targetBranch.timestamp,
          editBranches: updatedBranches,
          currentBranchIndex: targetBranchIndex
        };

        const newMessages = [
          ...c.messages.slice(0, userMsgIdx),
          switchedUserMsg,
          ...(targetBranch.followingMessages || [])
        ];

        return {
          ...c,
          messages: newMessages,
          updatedAt: new Date().toLocaleString()
        };
      })
    );
  };

  // Edycja wysłanej wiadomości użytkownika z zachowaniem historii edycji (editBranches) i ponownym generowaniem odpowiedzi pod spodem
  const handleEditMessage = async (userMessageId: string, newText: string) => {
    speechService.stopSpeaking();
    setIsExplicitNewChat(false);
    let convId = activeConversationId;
    if (!convId) return;
    const currentConv = activeChatList.find((c) => c.id === convId);
    if (!currentConv) return;

    const userMsgIndex = currentConv.messages.findIndex((m) => m.id === userMessageId);
    if (userMsgIndex === -1) return;

    const userMsg = currentConv.messages[userMsgIndex];
    const currentFollowing = currentConv.messages.slice(userMsgIndex + 1);
    const newTimestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const assistantMsgId = (Date.now() + 1).toString();

    const memoryIntent = isPersonalizedSession ? memoryService.parseMemoryIntent(newText) : null;
    const memoryDeleteIntent = isPersonalizedSession && !memoryIntent ? memoryService.parseMemoryDeleteIntent(newText) : null;
    const goalDeleteIntent = isPersonalizedSession && !memoryIntent && !memoryDeleteIntent ? goalService.parseGoalDeleteIntent(newText) : null;

    const resetAssistantMsg: ChatMessage = {
      id: assistantMsgId,
      sender: 'assistant',
      text: '',
      timestamp: newTimestamp,
      memoryStatus: memoryIntent ? 'saving' : (memoryDeleteIntent ? 'deleting' : undefined),
      memoryFact: memoryIntent ? memoryIntent.cleanedFact : (memoryDeleteIntent ? memoryDeleteIntent.cleanedTarget : undefined),
      goalStatus: goalDeleteIntent ? 'deleting' : undefined,
      goalTitle: goalDeleteIntent ? (goalDeleteIntent.cleanedTarget || 'ten cel') : undefined
    };

    // Budujemy historię gałęzi edycji (editBranches), aby użytkownik mógł cofać < x/x > i podmieniać rozmowę pod spodem
    const prevBranches =
      userMsg.editBranches && userMsg.editBranches.length > 0
        ? userMsg.editBranches.map((b, idx) =>
            idx === (userMsg.currentBranchIndex ?? userMsg.editBranches!.length - 1)
              ? { ...b, followingMessages: currentFollowing }
              : b
          )
        : [
            {
              text: userMsg.text,
              timestamp: userMsg.timestamp,
              followingMessages: currentFollowing
            }
          ];

    const newBranchIndex = prevBranches.length;
    const nextBranches = [
      ...prevBranches,
      {
        text: newText,
        timestamp: newTimestamp,
        followingMessages: [resetAssistantMsg]
      }
    ];

    const updatedUserMsg: ChatMessage = {
      ...userMsg,
      text: newText,
      timestamp: newTimestamp,
      editBranches: nextBranches,
      currentBranchIndex: newBranchIndex
    };

    const updatedMessages = [
      ...currentConv.messages.slice(0, userMsgIndex),
      updatedUserMsg,
      resetAssistantMsg
    ];

    updateActiveChatList((prev) =>
      prev.map((c) =>
        c.id === convId
          ? { ...c, messages: updatedMessages, updatedAt: new Date().toLocaleString() }
          : c
      )
    );

    setIsLoading(true);

    let memoryDeleteResult: { deletedItems: UserMemoryItem[]; blockedNonChatItems: UserMemoryItem[]; isClearAll: boolean } | null = null;
    let goalDeleteResult: { deletedGoals: LearningGoal[]; blockedNonChatGoals: LearningGoal[]; isClearAll: boolean } | null = null;

    if (memoryIntent) {
      soundEffects.play('processStart');
      const savedMem = await memoryService.addMemory(
        memoryIntent.category,
        memoryIntent.cleanedFact,
        'user_specified',
        'high',
        'chat'
      );
      await new Promise((resolve) => setTimeout(resolve, 1100));
      const isConfirmedMemorySave =
        !account || account.isGuest || !account.id ? true : savedMem?.confirmedByBackend === true;
      soundEffects.play('pop');
      updateActiveChatList((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, memoryStatus: isConfirmedMemorySave ? 'saved' : undefined }
                    : m
                )
              }
            : c
        )
      );
      await new Promise((resolve) => setTimeout(resolve, 550));
    } else if (memoryDeleteIntent) {
      soundEffects.play('processStart');
      memoryDeleteResult = await memoryService.deleteMatchingMemories(memoryDeleteIntent.cleanedTarget, { onlyChatOrigin: true });
      await new Promise((resolve) => setTimeout(resolve, 1100));
      soundEffects.play('pop');
      updateActiveChatList((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId ? { ...m, memoryStatus: 'deleted' } : m
                )
              }
            : c
        )
      );
      await new Promise((resolve) => setTimeout(resolve, 550));
    } else if (goalDeleteIntent) {
      soundEffects.play('processStart');
      goalDeleteResult = goalService.deleteMatchingChatGoals(goalDeleteIntent.cleanedTarget, userMsg.attachedGoalId);
      await new Promise((resolve) => setTimeout(resolve, 1100));
      soundEffects.play('pop');
      updateActiveChatList((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId ? { ...m, goalStatus: 'deleted' } : m
                )
              }
            : c
        )
      );
      await new Promise((resolve) => setTimeout(resolve, 550));
    }

    const targetConvId = convId;
    const historyUpToEdit = updatedMessages.slice(0, userMsgIndex);
    let accumulatedText = '';

    const resolvedUserId = account?.id || profile.id || profile.uniqueStudentId;

    let lastStreamPreloadLength = 0;

    try {
      await aiService.streamMessage(
        {
          text: newText,
          history: historyUpToEdit,
          educationLevel: settings.educationLevel,
          style: settings.responseStyle,
          attachment: userMsg.attachment,
          attachments: userMsg.attachments,
          userId: resolvedUserId,
          conversationId: targetConvId,
          userMessageId: userMsg.id,
          assistantMessageId: assistantMsgId,
          conversationTitle: currentConv.title,
          userProfile: {
            ...profile,
            id: resolvedUserId,
            uniqueStudentId: profile.uniqueStudentId || resolvedUserId
          },
          personalizationPreferences: settings.personalizationPreferences,
          isWebResearchEnabled: userMsg.isWebResearchEnabled,
          attachedUrl: userMsg.attachedUrl
        },
        (chunk) => {
          accumulatedText += chunk;
          if (
            accumulatedText.length - lastStreamPreloadLength >= 40 &&
            /[.!?\n]/.test(accumulatedText)
          ) {
            lastStreamPreloadLength = accumulatedText.length;
            speechService.preloadStreamingTurn(accumulatedText);
          }
          updateActiveChatList((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            text: accumulatedText,
                            memoryStatus: memoryIntent ? 'saved' : (memoryDeleteIntent ? 'deleted' : m.memoryStatus),
                            goalStatus: goalDeleteIntent ? 'deleted' : m.goalStatus
                          }
                        : m
                    )
                  }
                : c
            )
          );
        },
        (result) => {
          const getGoalDeleteFeedback = () => {
            if (!goalDeleteIntent) return null;
            if (goalDeleteResult?.deletedGoals && goalDeleteResult.deletedGoals.length > 0) {
              const titles = goalDeleteResult.deletedGoals.map((g) => `„${g.title}”`).join(', ');
              return `Usunąłem z Twoich celów zadanie utworzone przez czat: **${titles}** 🎯.\n\nTwoja lista celów została pomyślnie zaktualizowana.`;
            }
            if (goalDeleteResult?.blockedNonChatGoals && goalDeleteResult.blockedNonChatGoals.length > 0) {
              const titles = goalDeleteResult.blockedNonChatGoals.map((g) => `„${g.title}”`).join(', ');
              return `🛡️ **Cel chroniony:** Cel **${titles}** został utworzony ręcznie poza czatem.\n\nJako asystent czatu mam uprawnienia do usuwania wyłącznie celów utworzonych bezpośrednio w czacie. Aby go edytować lub usunąć, przejdź do zakładki **Cele** w menu nauki.`;
            }
            return `Nie znalazłem na liście celów utworzonych przez czat żadnego zadania pasującego do: **„${goalDeleteIntent.cleanedTarget || 'wskazanego'}”**.`;
          };

          const getMemoryDeleteFeedback = () => {
            if (!memoryDeleteIntent) return null;
            if (memoryDeleteResult?.deletedItems && memoryDeleteResult.deletedItems.length > 0) {
              const facts = memoryDeleteResult.deletedItems.map((m) => `„${m.content}”`).join(', ');
              return `Usunąłem z Twojej pamięci długoterminowej informację zapisaną z czatu: **${facts}** 🗑️.\n\nNie będę już brać tego pod uwagę.`;
            }
            if (memoryDeleteResult?.blockedNonChatItems && memoryDeleteResult.blockedNonChatItems.length > 0) {
              const facts = memoryDeleteResult.blockedNonChatItems.map((m) => `„${m.content}”`).join(', ');
              return `🛡️ **Pamięć chroniona:** Informacja **${facts}** została dodana ręcznie w profilu lub ustawieniach.\n\nJako asystent czatu mam uprawnienia do usuwania wyłącznie faktów utrwalonych z poziomu czatu. Aby usunąć ten wpis, przejdź do ustawień pamięci lub edycji profilu.`;
            }
            return `Nie znalazłem w pamięci wpisów utworzonych przez czat pasujących do: **„${memoryDeleteIntent.cleanedTarget}”**.`;
          };

          const finalAssistantText =
            getGoalDeleteFeedback() ||
            getMemoryDeleteFeedback() ||
            result.text ||
            (result.cancelledByUser ? '*(Odpowiedź zatrzymana na życzenie użytkownika)*' : '');

          speechService.preloadMessage(finalAssistantText);

          updateActiveChatList((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            text: finalAssistantText,
                            cancelledByUser: result.cancelledByUser || m.cancelledByUser,
                            interactiveElement: result.interactiveElement,
                            memoryStatus: memoryIntent ? 'saved' : (memoryDeleteIntent ? 'deleted' : undefined),
                            goalStatus: goalDeleteIntent ? 'deleted' : undefined,
                            memorySaved: memoryIntent
                              ? {
                                  fact: memoryIntent.cleanedFact,
                                  category: memoryIntent.category,
                                  savedAt: new Date().toISOString()
                                }
                              : undefined,
                            memoryDeleted: memoryDeleteIntent
                              ? {
                                  fact: memoryDeleteResult?.deletedItems.length
                                    ? memoryDeleteResult.deletedItems.map((item) => item.content).join(', ')
                                    : (memoryDeleteResult?.blockedNonChatItems.length
                                        ? memoryDeleteResult.blockedNonChatItems.map((item) => item.content).join(', ')
                                        : memoryDeleteIntent.cleanedTarget),
                                  deletedAt: new Date().toISOString(),
                                  deletedCount: memoryDeleteResult?.deletedItems.length || 0,
                                  blockedNonChatCount: memoryDeleteResult?.blockedNonChatItems.length || 0
                                }
                              : undefined,
                            goalDeleted: goalDeleteIntent
                              ? {
                                  goalTitle: goalDeleteResult?.deletedGoals.length
                                    ? goalDeleteResult.deletedGoals.map((g) => g.title).join(', ')
                                    : (goalDeleteResult?.blockedNonChatGoals.length
                                        ? goalDeleteResult.blockedNonChatGoals.map((g) => g.title).join(', ')
                                        : (goalDeleteIntent.cleanedTarget || 'cel')),
                                  deletedAt: new Date().toISOString(),
                                  deletedCount: goalDeleteResult?.deletedGoals.length || 0,
                                  blockedNonChatCount: goalDeleteResult?.blockedNonChatGoals.length || 0
                                }
                              : undefined
                          }
                        : m
                    ),
                    updatedAt: new Date().toLocaleString()
                  }
                : c
            )
          );
          setIsLoading(false);
          soundEffects.play('generationComplete');
          handleAddXP(10);
        },
        (err) => {
          const getGoalDeleteFeedback = () => {
            if (!goalDeleteIntent) return null;
            if (goalDeleteResult?.deletedGoals && goalDeleteResult.deletedGoals.length > 0) {
              const titles = goalDeleteResult.deletedGoals.map((g) => `„${g.title}”`).join(', ');
              return `Usunąłem z Twoich celów zadanie utworzone przez czat: **${titles}** 🎯.\n\nTwoja lista celów została pomyślnie zaktualizowana.`;
            }
            if (goalDeleteResult?.blockedNonChatGoals && goalDeleteResult.blockedNonChatGoals.length > 0) {
              const titles = goalDeleteResult.blockedNonChatGoals.map((g) => `„${g.title}”`).join(', ');
              return `🛡️ **Cel chroniony:** Cel **${titles}** został utworzony ręcznie poza czatem.\n\nJako asystent czatu mam uprawnienia do usuwania wyłącznie celów utworzonych bezpośrednio w czacie. Aby go edytować lub usunąć, przejdź do zakładki **Cele** w menu nauki.`;
            }
            return `Nie znalazłem na liście celów utworzonych przez czat żadnego zadania pasującego do: **„${goalDeleteIntent.cleanedTarget || 'wskazanego'}”**.`;
          };

          const getMemoryDeleteFeedback = () => {
            if (!memoryDeleteIntent) return null;
            if (memoryDeleteResult?.deletedItems && memoryDeleteResult.deletedItems.length > 0) {
              const facts = memoryDeleteResult.deletedItems.map((m) => `„${m.content}”`).join(', ');
              return `Usunąłem z Twojej pamięci długoterminowej informację zapisaną z czatu: **${facts}** 🗑️.\n\nNie będę już brać tego pod uwagę.`;
            }
            if (memoryDeleteResult?.blockedNonChatItems && memoryDeleteResult.blockedNonChatItems.length > 0) {
              const facts = memoryDeleteResult.blockedNonChatItems.map((m) => `„${m.content}”`).join(', ');
              return `🛡️ **Pamięć chroniona:** Informacja **${facts}** została dodana ręcznie w profilu lub ustawieniach.\n\nJako asystent czatu mam uprawnienia do usuwania wyłącznie faktów utrwalonych z poziomu czatu. Aby usunąć ten wpis, przejdź do ustawień pamięci lub edycji profilu.`;
            }
            return `Nie znalazłem w pamięci wpisów utworzonych przez czat pasujących do: **„${memoryDeleteIntent.cleanedTarget}”**.`;
          };

          const isSizeError = typeof err === 'string' && (err.includes('413') || err.toLowerCase().includes('rozmiar'));
          const partialPreserved = accumulatedText.trim();
          const baseErrText = isSizeError
            ? `⚠️ ${err}\n\n*Wskazówka: Zdjęcia i zrzuty ekranu są automatycznie optymalizowane, ale duże dokumenty PDF powyżej 25 MB warto skompresować lub podzielić na strony przed analizą.*`
            : partialPreserved
            ? `${partialPreserved}\n\n⚠️ *(Przerwano połączenie przed zakończeniem odpowiedzi: ${err})*`
            : `Wystąpił problem: ${err}. Spróbuj ponownie.`;
          const fallbackText =
            getGoalDeleteFeedback() ||
            getMemoryDeleteFeedback() ||
            (memoryIntent
              ? `Zapisałem w Twojej pamięci długoterminowej: **„${memoryIntent.cleanedFact}”** 🧠.\n\nBędę o tym pamiętać przy kolejnych lekcjach!`
              : baseErrText);

          updateActiveChatList((prev) =>
            prev.map((c) =>
              c.id === targetConvId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            text: fallbackText,
                            memoryStatus: memoryIntent ? 'saved' : (memoryDeleteIntent ? 'deleted' : undefined),
                            goalStatus: goalDeleteIntent ? 'deleted' : undefined,
                            memorySaved: memoryIntent
                              ? {
                                  fact: memoryIntent.cleanedFact,
                                  category: memoryIntent.category,
                                  savedAt: new Date().toISOString()
                                }
                              : undefined,
                            memoryDeleted: memoryDeleteIntent
                              ? {
                                  fact: memoryDeleteResult?.deletedItems.length
                                    ? memoryDeleteResult.deletedItems.map((item) => item.content).join(', ')
                                    : (memoryDeleteResult?.blockedNonChatItems.length
                                        ? memoryDeleteResult.blockedNonChatItems.map((item) => item.content).join(', ')
                                        : memoryDeleteIntent.cleanedTarget),
                                  deletedAt: new Date().toISOString(),
                                  deletedCount: memoryDeleteResult?.deletedItems.length || 0,
                                  blockedNonChatCount: memoryDeleteResult?.blockedNonChatItems.length || 0
                                }
                              : undefined,
                            goalDeleted: goalDeleteIntent
                              ? {
                                  goalTitle: goalDeleteResult?.deletedGoals.length
                                    ? goalDeleteResult.deletedGoals.map((g) => g.title).join(', ')
                                    : (goalDeleteResult?.blockedNonChatGoals.length
                                        ? goalDeleteResult.blockedNonChatGoals.map((g) => g.title).join(', ')
                                        : (goalDeleteIntent.cleanedTarget || 'cel')),
                                  deletedAt: new Date().toISOString(),
                                  deletedCount: goalDeleteResult?.deletedGoals.length || 0,
                                  blockedNonChatCount: goalDeleteResult?.blockedNonChatGoals.length || 0
                                }
                              : undefined
                          }
                        : m
                    )
                  }
                : c
            )
          );
          setIsLoading(false);
        }
      );
    } catch (e) {
      console.error('Error updating message:', e);
      setIsLoading(false);
    }
  };

  if (authState === 'AUTHENTICATING') {
    return (
      <div className="flex min-h-[100dvh] h-[100dvh] w-full max-w-full items-center justify-center px-6">
        <div className="flex flex-col items-center gap-3.5 px-8 py-6 rounded-3xl smoked-liquid-glass border border-white/15 backdrop-blur-2xl shadow-2xl max-w-sm text-center">
          <div className="w-8 h-8 border-2 border-indigo-400/25 border-t-indigo-500 rounded-full animate-spin" />
          <h2 className="text-sm font-semibold text-white">Wczytywanie profilu...</h2>
          <p className="text-xs text-slate-300">Bezpieczna izolacja sesji Kerykio Learn</p>
        </div>
      </div>
    );
  }

  return (
    <MotionConfig
      reducedMotion={settings.deletedMotion || settings.reducedMotion ? 'always' : 'user'}
      transition={
        settings.deletedMotion
          ? { duration: 0 }
          : settings.reducedMotion
          ? { duration: 0.12, ease: 'easeOut' }
          : undefined
      }
    >
      {/* Skip Link dla użytkowników klawiatury i czytników ekranu (WCAG AAA) */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[9999] focus:px-4 focus:py-2 focus:bg-indigo-600 focus:text-white focus:font-semibold focus:rounded-xl focus:shadow-2xl focus:outline-none focus:ring-2 focus:ring-white"
      >
        Przejdź do treści głównej (Naciśnij Enter)
      </a>

      {/* ARIA Live Regions do ogłoszeń dla czytników ekranu */}
      <div id="sr-announcements-polite" aria-live="polite" aria-atomic="true" className="sr-only" />
      <div id="sr-announcements-assertive" aria-live="assertive" aria-atomic="true" className="sr-only" />

      <div className="relative min-h-[100dvh] h-[100dvh] w-full max-w-full overflow-hidden bg-transparent">
        <div
          className={`flex min-h-[100dvh] h-[100dvh] w-full max-w-full overflow-hidden bg-transparent transition-[filter,transform] duration-300 ${isOnboardingOpen ? 'onboarding-background-blur pointer-events-none select-none' : ''}`}
          aria-hidden={isOnboardingOpen ? true : undefined}
        >
        {/* Panel boczny (Sidebar) */}
        <Sidebar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          if (tab !== activeTab || (isMobile && isSidebarOpen)) {
            skipSidebarPopRef.current = true;
          }
          if (tab === 'chat' && activeConversationId) {
            const activeConv = conversations.find((c) => c.id === activeConversationId);
            if (activeConv && (activeConv.type === 'tutor' || activeConv.id.startsWith('tutor-'))) {
              setActiveConversationId(null);
            }
          }
          if (tab === 'learning' && activeTab !== 'learning') {
            setLearningInitialSubSection('nauka');
          }
          if (tab === 'settings') {
            setTutorialSettingsSection(undefined);
          }
          if (tab === 'profile') {
            setTutorialProfileTab(undefined);
            setProfileInitialTab(undefined);
          }
          setActiveTab(tab);
        }}
        onNewChat={() => {
          if (activeTab !== 'chat' || activeConversationId !== null || (isMobile && isSidebarOpen)) {
            skipSidebarPopRef.current = true;
          }
          handleNewChat();
        }}
        conversations={isPersonalizedSession ? conversations : []}
        activeConversationId={activeConversationId}
        isConversationFromHistory={isConversationFromHistory}
        onSelectConversation={(id) => {
          if ((id && id !== activeConversationId) || (isMobile && isSidebarOpen)) {
            skipSidebarPopRef.current = true;
          }
          handleSelectConversation(id);
        }}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        onClearAllConversations={handleClearHistory}
        isOpen={isSidebarOpen}
        onToggleOpen={handleToggleSidebarWithHistory}
        isMobile={isMobile}
        progress={progress}
        profile={profile}
        account={account}
        onOpenPersonalization={handleOpenPersonalization}
      />

      {/* Główna przestrzeń robocza (Semantic Main Landmark) */}
      <main id="main-content" role="main" className="flex-1 flex flex-col h-full min-w-0 max-w-full overflow-hidden relative">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab === 'tutor_history' ? 'tutor' : activeTab}
            initial={{ opacity: 0, y: 14, scale: 0.992 }}
            animate={{
              opacity: 1,
              y: 0,
              scale: 1,
              transition: {
                duration: 0.36,
                ease: [0.16, 1, 0.3, 1],
              },
            }}
            exit={{
              opacity: 0,
              y: -8,
              scale: 0.996,
              transition: {
                duration: 0.16,
                ease: [0.25, 0.1, 0.25, 1],
              },
            }}
            className="h-full w-full flex flex-col overflow-hidden"
          >
            <Suspense fallback={<ViewLoadingFallback />}>
              {activeTab === 'chat' && (
              <ViewErrorBoundary viewName="Czat AI">
                <ChatView
                  messages={currentMessages}
                  conversationId={currentConversation?.id}
                  conversationTitle={currentConversation?.title}
                  onSendMessage={handleSendMessage}
                  onEditMessage={handleEditMessage}
                  onStopGeneration={handleStopGeneration}
                  onMessageFeedback={handleMessageFeedback}
                  onRegenerateMessage={handleRegenerateMessage}
                  onSwitchMessageVersion={handleSwitchMessageVersion}
                  onSwitchUserBranch={handleSwitchUserBranch}
                  onNewChat={handleNewChat}
                  isLoading={isLoading}
                  onOpenSidebar={handleOpenMobileSidebar}
                  isSidebarOpen={isSidebarOpen}
                  isMobile={isMobile}
                  profile={profile}
                  onAddXP={handleAddXP}
                  onAddInteractiveMessage={handleAddInteractiveMessage}
                  onUpdateInteractiveMessage={handleUpdateInteractiveMessage}
                  onNavigateToLearning={handleNavigateToLearning}
                  initialInputText={pendingChatPrompt || undefined}
                  onClearInitialInputText={() => setPendingChatPrompt(null)}
                />
              </ViewErrorBoundary>
            )}

            {(activeTab === 'tutor' || activeTab === 'tutor_history') && (
              <ViewErrorBoundary viewName="Tutor Maya">
                <TutorView
                  settings={settings}
                  onUpdateSettings={(newSt) => setSettings((prev) => ({ ...prev, ...newSt }))}
                  progress={progress}
                  profile={profile}
                  isPersonalized={isPersonalizedSession}
                  onUpdateProfile={handleProfileStateUpdate}
                  onOpenSidebar={handleOpenMobileSidebar}
                  isSidebarOpen={isSidebarOpen}
                  isMobile={isMobile}
                  onAddXP={handleAddXP}
                  initialTopic={tutorInitialTopic}
                  onClearInitialTopic={() => setTutorInitialTopic(null)}
                  mistakeContext={tutorMistakeContext}
                  onClearMistakeContext={() => setTutorMistakeContext(null)}
                  onSaveTutorSession={handleSaveTutorSession}
                  isHistoryActive={activeTab === 'tutor_history'}
                  onNavigateToLive={() => {
                    setTutorInitialTopic(null);
                    setActiveTab('tutor');
                    if (
                      activeConversationId &&
                      conversations.some(
                        (c) => c.id === activeConversationId && (c.type === 'tutor' || c.id.startsWith('tutor-'))
                      )
                    ) {
                      setActiveConversationId(null);
                    }
                  }}
                  onNavigateToHistory={() => setActiveTab('tutor_history')}
                  onNavigateToLearning={() => handleNavigateToLearning('nauka')}
                  onOpenPersonalization={handleOpenPersonalization}
                  onNavigateToChat={() => setActiveTab('chat')}
                  conversations={isPersonalizedSession ? conversations : []}
                  activeConversationId={activeConversationId}
                  onSelectConversation={handleSelectConversation}
                  onRenameConversation={handleRenameConversation}
                  onDeleteConversation={handleDeleteConversation}
                  onClearTutorHistory={handleClearTutorHistoryOnly}
                />
              </ViewErrorBoundary>
            )}

        {activeTab === 'learning' && (
          <ViewErrorBoundary viewName="Nauka">
          <LearningView
            settings={settings}
            progress={progress}
            profile={profile}
            account={account}
            isPersonalized={isPersonalizedSession}
            onOpenSidebar={handleOpenMobileSidebar}
            isSidebarOpen={isSidebarOpen}
            isMobile={isMobile}
            onAddXP={handleAddXP}
            onStartTutorSession={handleStartTutorSession}
            onStartTutorWithMistake={handleStartTutorWithMistake}
            onExplainMistakeInChat={handleExplainMistakeInChat}
            conversations={isPersonalizedSession ? conversations : []}
            initialSubSection={learningInitialSubSection}
            initialDeckId={learningTargetDeckId}
            initialDeckFallback={learningTargetDeckFallback}
            onClearInitialDeck={() => {
              setLearningTargetDeckId(null);
              setLearningTargetDeckFallback(null);
            }}
            initialQuizId={learningTargetQuizId}
            onClearInitialQuiz={() => setLearningTargetQuizId(null)}
            initialPlanId={learningTargetPlanId}
            onClearInitialPlan={() => setLearningTargetPlanId(null)}
            onNavigateToTab={handleNavigateToTab}
            onOpenPersonalization={handleOpenPersonalization}
            onNavigateToChatWithPrompt={handleNavigateToChatWithPrompt}
          />
          </ViewErrorBoundary>
        )}

        {activeTab === 'help' && (
          <ViewErrorBoundary viewName="Pomoc">
          <HelpView
            settings={settings}
            profile={profile}
            isPersonalized={isPersonalizedSession}
            onOpenSidebar={handleOpenMobileSidebar}
            isSidebarOpen={isSidebarOpen}
            isMobile={isMobile}
            onAddXP={handleAddXP}
            onOpenPersonalization={handleOpenPersonalization}
            onContinueInChat={(guide, stepIdx, completedStepNumbers, skippedStepNumbers) =>
              handleContinueGuideInChat({
                guide,
                completedSteps:
                  completedStepNumbers ??
                  (Array.isArray(guide.completedSteps)
                    ? guide.completedSteps.map((i) => guide.steps[i]?.stepNumber ?? i + 1)
                    : Array.from({ length: stepIdx }, (_, i) => i + 1)),
                skippedSteps:
                  skippedStepNumbers ??
                  (Array.isArray(guide.skippedSteps)
                    ? guide.skippedSteps.map((i) => guide.steps[i]?.stepNumber ?? i + 1)
                    : [])
              })
            }
          />
          </ViewErrorBoundary>
        )}

        {activeTab === 'support' && (
          <ViewErrorBoundary viewName="Wsparcie Techniczne">
          <SupportView
            settings={settings}
            profile={profile}
            isPersonalized={isPersonalizedSession}
            onOpenSidebar={handleOpenMobileSidebar}
            isSidebarOpen={isSidebarOpen}
            isMobile={isMobile}
            onAddXP={handleAddXP}
            onOpenPersonalization={handleOpenPersonalization}
            onContinueInChat={(handoff) => {
              if (typeof handoff === 'string') {
                setPendingChatPrompt(handoff);
                setActiveTab('chat');
                return;
              }
              void handleContinueSupportInChat(handoff);
            }}
          />
          </ViewErrorBoundary>
        )}

        {activeTab === 'profile' && (
          <ViewErrorBoundary viewName="Profil">
          <ProfileView
            profile={profile}
            isPersonalized={isPersonalizedSession}
            onOpenPersonalization={handleOpenPersonalization}
            onOpenExistingAccount={handleOpenExistingAccountModal}
            onUpdateProfile={handleProfileStateUpdate}
            progress={progress}
            account={account}
            onOpenAuthModal={handleOpenAuthModal}
            onOpenSidebar={handleOpenMobileSidebar}
            isSidebarOpen={isSidebarOpen}
            isMobile={isMobile}
            initialTab={profileInitialTab}
            requestedTab={tutorialProfileTab}
            requestedTabVersion={tutorialProfileVersion}
            onConsumeInitialTab={() => setProfileInitialTab(undefined)}
            onConsumeRequestedTab={() => setTutorialProfileTab(undefined)}
            onNavigateToTab={handleNavigateToTab}
            onNavigateToLearning={handleNavigateToLearning}
          />
          </ViewErrorBoundary>
        )}

        {activeTab === 'settings' && (
          <ViewErrorBoundary viewName="Ustawienia">
          <SettingsView
            settings={settings}
            onUpdateSettings={(newSt) => setSettings((prev) => ({ ...prev, ...newSt }))}
            progress={progress}
            profile={profile}
            isPersonalized={isPersonalizedSession}
            account={account}
            onNavigateToProfile={() => {
              setTutorialProfileTab(undefined);
              setProfileInitialTab(undefined);
              setActiveTab('profile');
            }}
            onNavigateToTutor={() => setActiveTab('tutor')}
            onClearHistory={handleClearHistory}
            onOpenSidebar={handleOpenMobileSidebar}
            isSidebarOpen={isSidebarOpen}
            isMobile={isMobile}
            onOpenAuthModal={handleOpenAuthModal}
            onClose={() => navigationHistory.navigateBackOrFallback(() => setActiveTab('chat'))}
            onOpenPersonalization={handleOpenPersonalization}
            onOpenExistingAccount={handleOpenExistingAccountModal}
            requestedSection={tutorialSettingsSection}
            requestedSectionVersion={tutorialSettingsVersion}
            onConsumeRequestedSection={() => setTutorialSettingsSection(undefined)}
          />
          </ViewErrorBoundary>
        )}

        {activeTab === 'history' && (
          <ViewErrorBoundary viewName="Pełna Historia">
            <FullHistoryView
              conversations={isPersonalizedSession ? conversations : []}
              activeConversationId={activeConversationId}
              currentOwnerId={account && !account.isGuest && account.id ? account.id : 'guest'}
              isPersonalized={isPersonalizedSession}
              onOpenPersonalization={handleOpenPersonalization}
              onSelectConversation={handleSelectConversation}
              onOpenHelpHistory={handleOpenHelpHistory}
              onOpenSupportHistory={handleOpenSupportHistory}
              onRenameConversation={handleRenameConversation}
              onDeleteConversation={handleDeleteConversation}
              onDeleteHelpHistoryItem={handleDeleteHelpHistoryItem}
              onDeleteSupportHistoryItem={handleDeleteSupportHistoryItem}
              onClearAllConversations={handleClearAllUnifiedHistory}
              onNavigateBack={() => navigationHistory.navigateBackOrFallback(() => setActiveTab('chat'))}
              onNewChat={handleNewChat}
              onOpenSidebar={handleOpenMobileSidebar}
              isSidebarOpen={isSidebarOpen}
            />
          </ViewErrorBoundary>
        )}
            </Suspense>
          </motion.div>
        </AnimatePresence>
      </main>
        </div>

      {/* Onboarding dla nowych użytkowników */}
      {isOnboardingOpen && (
        <Suspense fallback={null}>
          <OnboardingModal
            isOpen={isOnboardingOpen}
            onComplete={handleOnboardingComplete}
            onSkip={handleOnboardingSkip}
            onClose={handleCloseOnboardingModal}
            currentTheme={settings.theme === 'light' ? 'light' : 'dark'}
            onToggleTheme={(newTheme) => setSettings((prev) => ({ ...prev, theme: newTheme }))}
            initialViewMode={onboardingInitialView || undefined}
            initialExistingTab={onboardingInitialTab || undefined}
            initialAutoScanQr={onboardingAutoScanQr}
            onClearInitialView={() => {
              setOnboardingInitialView(null);
              setOnboardingInitialTab(null);
              setOnboardingAutoScanQr(false);
            }}
            initialQrPairingToken={pendingQrPairToken}
            onClearInitialQrToken={() => setPendingQrPairToken(null)}
          />
        </Suspense>
      )}

      {/* Modal Logowania / Rejestracji / Gościa */}
      {isAuthModalOpen && (
        <Suspense fallback={null}>
          <AuthModal
            isOpen={isAuthModalOpen}
            onClose={handleCloseAuthModal}
            onLoginSuccess={handleLoginSuccess}
            currentAccount={account}
          />
        </Suspense>
      )}
      {sessionNotice && (
        <div
          role="alert"
          data-testid="session-revoked-banner"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[9992] w-[min(94vw,540px)] p-4 rounded-3xl smoked-liquid-glass bg-rose-950/80 backdrop-blur-2xl border border-rose-400/50 shadow-2xl shadow-rose-950/60 flex items-start gap-3 animate-slideIn"
        >
          <div className="w-9 h-9 rounded-2xl bg-rose-500/25 border border-rose-400/40 flex items-center justify-center shrink-0 text-rose-200">
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0 space-y-2">
            <div>
              <h5 className="text-xs font-bold text-white">Sesja urządzenia została zakończona</h5>
              <p className="text-[11px] text-rose-100/90 mt-0.5 leading-relaxed">{sessionNotice}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  authService.clearLastSessionError();
                  setSessionNotice(null);
                  handleOpenExistingAccountModal('qr');
                }}
                className="px-3.5 py-1.5 rounded-full bg-indigo-600/90 hover:bg-indigo-500 text-xs font-semibold text-white cursor-pointer transition-colors"
              >
                Połącz ponownie
              </button>
              <button
                type="button"
                onClick={() => {
                  authService.clearLastSessionError();
                  setSessionNotice(null);
                }}
                className="px-3 py-1.5 rounded-full smoked-liquid-glass border border-white/15 text-xs font-medium text-slate-200 hover:text-white cursor-pointer transition-colors"
              >
                Zamknij
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              authService.clearLastSessionError();
              setSessionNotice(null);
            }}
            className="p-1 rounded-full text-rose-200/80 hover:text-white transition-colors cursor-pointer"
            title="Zamknij komunikat"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeToast && (
        <div
          role="status"
          aria-live="polite"
          data-fluid-tier="card"
          className="fixed top-4 right-4 z-50 max-w-[calc(100vw-2rem)] sm:max-w-md px-4 sm:px-5 py-3 rounded-full smoked-liquid-glass bg-slate-950/60 border border-white/18 shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_14px_36px_rgba(0,0,0,0.45)] backdrop-blur-[28px] animate-slideIn flex items-center gap-3"
        >
          <div className="w-8 h-8 rounded-full bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center flex-shrink-0 text-indigo-300 shadow-sm">
            <Bell className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0 pr-1">
            <h5 className="text-xs font-bold text-white truncate">{activeToast.title}</h5>
            <p className="text-[11px] text-slate-300 mt-0.5 line-clamp-2 leading-snug">{activeToast.body}</p>
          </div>
          <button
            onClick={() => setActiveToast(null)}
            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            title="Zamknij"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* PŁYWAJĄCY WIDGET STATUSU GENEROWANIA W TLE - WIDOCZNY W CAŁEJ APLIKACJI JAKO OVERLAY */}
      {helpTask.status === 'running' && helpTask.isMinimized && (
        <div
          role="status"
          data-fluid-tier="card"
          className="fixed bottom-6 right-6 z-[9990] flex items-center gap-3 px-4 py-2.5 rounded-full smoked-liquid-glass bg-slate-950/80 backdrop-blur-2xl border border-indigo-400/50 shadow-2xl shadow-indigo-950/80 animate-slideUp"
        >
          <div className="relative flex items-center justify-center w-8 h-8 rounded-full bg-indigo-600/30 border border-indigo-400/50 text-indigo-300 shrink-0">
            <BookOpen className="w-4 h-4 animate-bounce" />
            <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-indigo-400 animate-ping" />
          </div>
          <div className="flex flex-col text-left max-w-[190px] sm:max-w-[260px]">
            <span className="text-xs font-bold text-white truncate">
              {helpTask.query || 'Tworzę przewodnik krok po kroku'}
            </span>
            <span className="text-[11px] text-indigo-300 truncate">
              {helpTask.progress}% • {helpTask.stepText}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              backgroundTaskService.minimizeHelpTask(false);
              setActiveTab('help');
            }}
            className="ml-1 px-3 py-1 rounded-full bg-indigo-500/30 hover:bg-indigo-500/50 border border-indigo-400/50 text-xs font-semibold text-white transition-all hover:scale-105 cursor-pointer shrink-0"
            title="Pokaż pełne okno generowania"
          >
            Pokaż
          </button>
        </div>
      )}

      {/* GLOBALNY POPUP OVERLAY W GÓRNEJ ŚRODKOWEJ CZĘŚCI EKRANU */}
      {completedGuidePopup && (
        <div className="fixed top-4 sm:top-6 left-1/2 -translate-x-1/2 z-[10000] w-[94%] max-w-lg animate-slideDown">
          <div className="w-full rounded-3xl smoked-liquid-glass bg-slate-950/90 backdrop-blur-[28px] border border-indigo-400/50 p-4 sm:p-5 shadow-2xl shadow-indigo-950/90 space-y-3 relative">
            {/* Górny wiersz: Badge i przycisk X */}
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-[11px] font-bold text-indigo-300 uppercase tracking-wider">
                <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                <span>Przewodnik krok po kroku gotowy</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  backgroundTaskService.clearPendingCompletionGuide();
                  setCompletedGuidePopup(null);
                }}
                className="w-7 h-7 rounded-full smoked-liquid-glass border border-white/15 flex items-center justify-center text-slate-400 hover:text-white transition-all cursor-pointer hover:scale-105"
                title="Zamknij"
                aria-label="Zamknij powiadomienie"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Treść: Ikona i opisy */}
            <div className="flex items-start gap-3.5">
              <div className="relative w-11 h-11 rounded-2xl bg-indigo-600/25 border border-indigo-400/40 flex items-center justify-center text-indigo-300 shrink-0 shadow-lg">
                <BookOpen className="w-5 h-5 animate-bounce" />
                <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 border-2 border-slate-950" />
              </div>
              <div className="flex-1 min-w-0 pr-1">
                <h4 className="text-sm font-bold text-white truncate leading-snug">
                  {completedGuidePopup.title}
                </h4>
                <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed mt-0.5">
                  {completedGuidePopup.description || completedGuidePopup.simplifiedExplanation || 'Wygenerowano spersonalizowany przewodnik krok po kroku z AI.'}
                </p>
              </div>
            </div>

            {/* Przyciski akcji */}
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  backgroundTaskService.clearPendingCompletionGuide();
                  backgroundTaskService.minimizeHelpTask(false);
                  setCompletedGuidePopup(null);
                  setActiveTab('help');
                  soundEffects.playStageComplete();
                }}
                className="flex-1 py-2.5 px-4 rounded-2xl bg-gradient-to-r from-indigo-500 via-indigo-600 to-purple-600 hover:from-indigo-600 hover:to-purple-700 text-white font-bold text-xs shadow-lg shadow-indigo-600/30 flex items-center justify-center gap-2 transition-all duration-200 hover:scale-[1.02] cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Otwórz przewodnik</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  backgroundTaskService.clearPendingCompletionGuide();
                  setCompletedGuidePopup(null);
                }}
                className="px-4 py-2.5 rounded-2xl smoked-liquid-glass border border-white/15 text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
              >
                Później
              </button>
            </div>
          </div>
        </div>
      )}

      <ProductTutorialOverlay
        account={account}
        authState={authState}
        isBlockedByModal={Boolean(isOnboardingOpen || isAuthModalOpen || sessionNotice)}
        isPersonalizedSession={isPersonalizedSession}
        activeTab={activeTab}
        isMobile={isMobile}
        isSidebarOpen={isSidebarOpen}
        onNavigateTab={(tab) => setActiveTab(tab)}
        onSetSidebarOpen={(open) => setIsSidebarOpen(open)}
        onRequestSettingsSection={(section) => {
          setTutorialSettingsSection(section);
          setTutorialSettingsVersion((v) => v + 1);
        }}
        onRequestProfileTab={(tab) => {
          setTutorialProfileTab(tab);
          setTutorialProfileVersion((v) => v + 1);
        }}
      />

      <PresentationDirectorOverlay
        account={account}
        authState={authState}
        profile={profile}
        activeTab={activeTab}
        onNavigateTab={(tab) => setActiveTab(tab)}
        onNewChat={handleNewChat}
        onSetSidebarOpen={(open) => setIsSidebarOpen(open)}
        onRequestSettingsSection={(section) => {
          setTutorialSettingsSection(section);
          setTutorialSettingsVersion((v) => v + 1);
        }}
        onRequestProfileTab={(tab) => {
          setTutorialProfileTab(tab);
          setTutorialProfileVersion((v) => v + 1);
        }}
        onEnsureTutor3dMode={() =>
          setSettings((prev) => ({
            ...prev,
            tutorAppearance: {
              ...(prev.tutorAppearance || { gender: 'female' }),
              avatarMode: '3d'
            }
          }))
        }
      />
      </div>
    </MotionConfig>
  );
}

export default App;
