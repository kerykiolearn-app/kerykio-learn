import { authService } from './authService.ts';
import { backgroundTaskService } from './backgroundTaskService.ts';
import { difficultyService } from './difficultyService.ts';
import { ecosystemService } from './ecosystemService.ts';
import { goalService } from './goalService.ts';
import { memoryService } from './memoryService.ts';
import { isExplicitlyNonPersonalized } from './modeIsolation.ts';
import { notificationService } from './notificationService.ts';
import { preferencesService } from './preferencesService.ts';
import { profileService } from './profileService.ts';
import { subjectService } from './subjectService.ts';
import { tutorService } from './tutorService.ts';
import { userCloudSyncService } from './userCloudSyncService.ts';

type CollectionKey =
  | 'profile'
  | 'flashcardCategories'
  | 'flashcards'
  | 'quizzes'
  | 'goals'
  | 'mistakes'
  | 'memories'
  | 'memorySettings'
  | 'learningPreferences'
  | 'customSubjects'
  | 'difficulty'
  | 'tutorSession'
  | 'helpHistory'
  | 'supportRecords'
  | 'notifications';

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value ?? null);
  } catch {
    return String(Date.now());
  }
}

function getActiveAccountKey(): string {
  const acc = authService.getCurrentAccount();
  if (!acc || acc.isGuest || !acc.id) return '__guest__';
  return acc.id;
}

function canMarkAccountDirty(): boolean {
  const acc = authService.getCurrentAccount();
  if (!acc || acc.isGuest || !acc.id) return false;
  if (isExplicitlyNonPersonalized()) return false;
  return true;
}

let activeRegistrationCount = 0;
let teardownActiveAdapters: (() => void) | null = null;

/**
 * Rejestruje współdzielone adaptery synchronizacji konta dla wszystkich modułów
 * opartych o serwisy domenowe w `userCloudSyncService`.
 */
export function ensureAccountSyncAdaptersRegistered(): () => void {
  activeRegistrationCount += 1;
  if (!teardownActiveAdapters) {
    teardownActiveAdapters = registerAllAdaptersInternal();
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeRegistrationCount = Math.max(0, activeRegistrationCount - 1);
    if (activeRegistrationCount === 0 && teardownActiveAdapters) {
      const fn = teardownActiveAdapters;
      teardownActiveAdapters = null;
      fn();
    }
  };
}

function registerAllAdaptersInternal(): () => void {
  let activeAccountKey = getActiveAccountKey();

  const collectors: Record<CollectionKey, () => unknown> = {
    profile: () => profileService.getProfile(),
    flashcardCategories: () => ecosystemService.getCategories(),
    flashcards: () => ecosystemService.getDecks(),
    quizzes: () => ecosystemService.getQuizzes(),
    goals: () => goalService.getGoals(),
    mistakes: () => memoryService.getAllMistakesForSync(),
    memories: () => memoryService.getAllMemoriesForSync(),
    memorySettings: () => memoryService.getMemorySettingsForSync(),
    learningPreferences: () => preferencesService.getSyncablePreferences(),
    customSubjects: () => subjectService.getCustomSubjects(),
    difficulty: () => difficultyService.getRecordsMap(),
    tutorSession: () => tutorService.getSession(),
    helpHistory: () => backgroundTaskService.getHelpHistory(),
    supportRecords: () => backgroundTaskService.getSupportHistory(),
    notifications: () => notificationService.getInAppNotifications()
  };

  const DELETABLE_KEYS = new Set<CollectionKey>([
    'flashcardCategories',
    'flashcards',
    'quizzes',
    'goals',
    'mistakes',
    'memories',
    'customSubjects',
    'helpHistory',
    'supportRecords',
    'notifications'
  ]);

  const extractCollectionIds = (key: CollectionKey, value: unknown): Set<string> => {
    const ids = new Set<string>();
    if (!DELETABLE_KEYS.has(key) || !Array.isArray(value)) return ids;
    for (const item of value) {
      if (key === 'customSubjects') {
        const clean = typeof item === 'string' ? item.trim().toLowerCase() : '';
        if (clean) ids.add(clean);
      } else if (item && typeof item === 'object' && 'id' in item) {
        const clean = String((item as any).id || '').trim();
        if (clean) ids.add(clean);
      }
    }
    return ids;
  };

  const snapshots = new Map<CollectionKey, string>();
  const knownIds = new Map<CollectionKey, Set<string>>();

  const refreshCollectionTracking = (key: CollectionKey) => {
    const value = collectors[key]();
    snapshots.set(key, safeStringify(value));
    if (DELETABLE_KEYS.has(key)) {
      knownIds.set(key, extractCollectionIds(key, value));
    }
  };

  const refreshAllSnapshots = () => {
    (Object.keys(collectors) as CollectionKey[]).forEach((key) => {
      refreshCollectionTracking(key);
    });
  };

  refreshAllSnapshots();

  const handleCollectionChange = (keys: CollectionKey[]) => {
    const currentAccountKey = getActiveAccountKey();
    if (currentAccountKey !== activeAccountKey) {
      activeAccountKey = currentAccountKey;
      refreshAllSnapshots();
      return;
    }

    const applyingRemote = userCloudSyncService.isCurrentlyApplyingRemote();
    const canDirty = canMarkAccountDirty();

    for (const key of keys) {
      const nextValue = collectors[key]();
      const nextSerialized = safeStringify(nextValue);
      const prevSerialized = snapshots.get(key);
      if (nextSerialized === prevSerialized) {
        continue;
      }

      let removedIds: string[] = [];
      if (DELETABLE_KEYS.has(key)) {
        const prevIds = knownIds.get(key) || new Set<string>();
        const nextIds = extractCollectionIds(key, nextValue);
        removedIds = Array.from(prevIds).filter((id) => !nextIds.has(id));
        knownIds.set(key, nextIds);
      }

      snapshots.set(key, nextSerialized);
      if (!applyingRemote && canDirty) {
        if (removedIds.length > 0) {
          userCloudSyncService.recordDeletion(key, removedIds);
        } else {
          userCloudSyncService.markDirty(key);
        }
      }
    }
  };

  const unregisters: Array<() => void> = [
    userCloudSyncService.registerSyncAdapter({
      key: 'profile',
      collectLocal: () => profileService.getProfile(),
      applyRemote: (data: any) => {
        const remote = data?.profile;
        if (remote && typeof remote === 'object') {
          profileService.mergeRemoteProfile(remote, {
            preferServerOnConflict: userCloudSyncService.shouldPreferServerOnConflict('profile')
          });
          refreshCollectionTracking('profile');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'flashcardCategories',
      collectLocal: () => ecosystemService.getCategories(),
      applyRemote: (data: any) => {
        const remote = data?.flashcardCategories;
        const deletedIds = userCloudSyncService.getDeletedIdsForMerge<any>(
          'flashcardCategories',
          data,
          Array.isArray(remote) ? remote : undefined,
          (c) => String(c?.id || '')
        );
        if (Array.isArray(remote) || deletedIds.size > 0) {
          ecosystemService.mergeRemoteEcosystem(
            { flashcardCategories: Array.isArray(remote) ? remote : [] },
            {
              deletedCategoryIds: deletedIds,
              preferServerOnConflict: userCloudSyncService.shouldPreferServerOnConflict('flashcardCategories')
            }
          );
          refreshCollectionTracking('flashcardCategories');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'flashcards',
      collectLocal: () => ecosystemService.getDecks(),
      applyRemote: (data: any) => {
        const remote = data?.flashcards;
        const deletedIds = userCloudSyncService.getDeletedIdsForMerge<any>(
          'flashcards',
          data,
          Array.isArray(remote) ? remote : undefined,
          (d) => String(d?.id || ''),
          (d) => d?.updatedAt || d?.createdAt
        );
        if (Array.isArray(remote) || deletedIds.size > 0) {
          ecosystemService.mergeRemoteEcosystem(
            { flashcards: Array.isArray(remote) ? remote : [] },
            {
              deletedDeckIds: deletedIds,
              preferServerOnConflict: userCloudSyncService.shouldPreferServerOnConflict('flashcards')
            }
          );
          refreshCollectionTracking('flashcards');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'quizzes',
      collectLocal: () => ecosystemService.getQuizzes(),
      applyRemote: (data: any) => {
        const remote = data?.quizzes;
        const deletedIds = userCloudSyncService.getDeletedIdsForMerge<any>(
          'quizzes',
          data,
          Array.isArray(remote) ? remote : undefined,
          (q) => String(q?.id || ''),
          (q) => q?.updatedAt || q?.createdAt
        );
        if (Array.isArray(remote) || deletedIds.size > 0) {
          ecosystemService.mergeRemoteEcosystem(
            { quizzes: Array.isArray(remote) ? remote : [] },
            {
              deletedQuizIds: deletedIds,
              preferServerOnConflict: userCloudSyncService.shouldPreferServerOnConflict('quizzes')
            }
          );
          refreshCollectionTracking('quizzes');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'goals',
      collectLocal: () => goalService.getGoals(),
      applyRemote: (data: any) => {
        const remote = data?.goals;
        const deletedIds = userCloudSyncService.getDeletedIdsForMerge<any>(
          'goals',
          data,
          Array.isArray(remote) ? remote : undefined,
          (g) => String(g?.id || ''),
          (g) => g?.updatedAt || g?.createdAt
        );
        if (Array.isArray(remote) || deletedIds.size > 0) {
          goalService.mergeRemoteGoals(Array.isArray(remote) ? remote : [], {
            deletedIds,
            preferServerOnConflict: userCloudSyncService.shouldPreferServerOnConflict('goals')
          });
          refreshCollectionTracking('goals');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'mistakes',
      collectLocal: () => memoryService.getAllMistakesForSync(),
      applyRemote: (data: any) => {
        const remote = data?.mistakes;
        const deletedIds = userCloudSyncService.getDeletedIdsForMerge<any>(
          'mistakes',
          data,
          Array.isArray(remote) ? remote : undefined,
          (m) => String(m?.id || ''),
          (m) => m?.timestamp
        );
        if (Array.isArray(remote) || deletedIds.size > 0) {
          memoryService.mergeRemoteMemoryState(
            { mistakes: Array.isArray(remote) ? remote : [] },
            {
              deletedMistakeIds: deletedIds,
              preferServerOnConflict: userCloudSyncService.shouldPreferServerOnConflict('mistakes')
            }
          );
          refreshCollectionTracking('mistakes');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'memories',
      collectLocal: () => memoryService.getAllMemoriesForSync(),
      applyRemote: (data: any) => {
        const remote = data?.memories;
        const deletedIds = userCloudSyncService.getDeletedIdsForMerge<any>(
          'memories',
          data,
          Array.isArray(remote) ? remote : undefined,
          (m) => String(m?.id || ''),
          (m) => m?.updatedAt || m?.createdAt
        );
        if (Array.isArray(remote) || deletedIds.size > 0) {
          memoryService.mergeRemoteMemoryState(
            { memories: Array.isArray(remote) ? remote : [] },
            {
              deletedMemoryIds: deletedIds,
              preferServerOnConflict: userCloudSyncService.shouldPreferServerOnConflict('memories')
            }
          );
          refreshCollectionTracking('memories');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'memorySettings',
      collectLocal: () => memoryService.getMemorySettingsForSync(),
      applyRemote: (data: any) => {
        const remote = data?.memorySettings;
        if (remote && typeof remote === 'object') {
          memoryService.mergeRemoteMemoryState(
            { memorySettings: remote },
            {
              preferServerOnConflict: userCloudSyncService.shouldPreferServerOnConflict('memorySettings')
            }
          );
          refreshCollectionTracking('memorySettings');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'learningPreferences',
      collectLocal: () => preferencesService.getSyncablePreferences(),
      applyRemote: (data: any) => {
        const remote = data?.learningPreferences;
        if (remote && typeof remote === 'object') {
          preferencesService.mergeRemotePreferences(remote, {
            preferServerOnConflict: userCloudSyncService.shouldPreferServerOnConflict('learningPreferences')
          });
          refreshCollectionTracking('learningPreferences');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'customSubjects',
      collectLocal: () => subjectService.getCustomSubjects(),
      applyRemote: (data: any) => {
        const remote = data?.customSubjects;
        const deletedNames = userCloudSyncService.getDeletedIdsForMerge<string>(
          'customSubjects',
          data,
          Array.isArray(remote) ? remote : undefined,
          (name) => String(name || '').trim().toLowerCase()
        );
        if (Array.isArray(remote) || deletedNames.size > 0) {
          subjectService.mergeRemoteCustomSubjects(Array.isArray(remote) ? remote : [], {
            deletedNames
          });
          refreshCollectionTracking('customSubjects');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'difficulty',
      collectLocal: () => difficultyService.getRecordsMap(),
      applyRemote: (data: any) => {
        const remote = data?.difficulty;
        if (remote && typeof remote === 'object') {
          difficultyService.mergeRemoteRecords(remote);
          refreshCollectionTracking('difficulty');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'tutorSession',
      collectLocal: () => tutorService.getSession(),
      applyRemote: (data: any) => {
        if (!data || !Object.prototype.hasOwnProperty.call(data, 'tutorSession')) return;
        const remote = data.tutorSession;
        if (remote === null || typeof remote === 'object') {
          tutorService.mergeRemoteSession(remote, {
            preferServerOnConflict: userCloudSyncService.shouldPreferServerOnConflict('tutorSession')
          });
          refreshCollectionTracking('tutorSession');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'helpHistory',
      collectLocal: () => backgroundTaskService.getHelpHistory(),
      applyRemote: (data: any) => {
        const remote = data?.helpHistory;
        const deletedIds = userCloudSyncService.getDeletedIdsForMerge<any>(
          'helpHistory',
          data,
          Array.isArray(remote) ? remote : undefined,
          (item) => String(item?.id || ''),
          (item) => item?.updatedAt || item?.timestamp || item?.createdAt
        );
        if (Array.isArray(remote) || deletedIds.size > 0) {
          backgroundTaskService.mergeRemoteHelpHistory(Array.isArray(remote) ? remote : [], {
            deletedIds,
            preferServerOnConflict: userCloudSyncService.shouldPreferServerOnConflict('helpHistory')
          });
          refreshCollectionTracking('helpHistory');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'supportRecords',
      collectLocal: () => backgroundTaskService.getSupportHistory(),
      applyRemote: (data: any) => {
        const remote = data?.supportRecords;
        const deletedIds = userCloudSyncService.getDeletedIdsForMerge<any>(
          'supportRecords',
          data,
          Array.isArray(remote) ? remote : undefined,
          (item) => String(item?.id || ''),
          (item) => item?.updatedAt || item?.timestamp || item?.createdAt
        );
        if (Array.isArray(remote) || deletedIds.size > 0) {
          backgroundTaskService.mergeRemoteSupportHistory(Array.isArray(remote) ? remote : [], {
            deletedIds,
            preferServerOnConflict: userCloudSyncService.shouldPreferServerOnConflict('supportRecords')
          });
          refreshCollectionTracking('supportRecords');
        }
      }
    }),
    userCloudSyncService.registerSyncAdapter({
      key: 'notifications',
      collectLocal: () => notificationService.getInAppNotifications(),
      applyRemote: (data: any) => {
        const remote = data?.notifications;
        const deletedIds = userCloudSyncService.getDeletedIdsForMerge<any>(
          'notifications',
          data,
          Array.isArray(remote) ? remote : undefined,
          (n) => String(n?.id || ''),
          (n) => n?.timestamp
        );
        if (Array.isArray(remote) || deletedIds.size > 0) {
          notificationService.mergeRemoteNotifications(Array.isArray(remote) ? remote : [], {
            deletedIds,
            preferServerOnConflict: userCloudSyncService.shouldPreferServerOnConflict('notifications')
          });
          refreshCollectionTracking('notifications');
        }
      }
    })
  ];

  // Utrzymuj aktualną migawkę konta, zanim lokalni subskrybenci wyślą powiadomienia
  const unsubAuth = authService.subscribe(() => {
    const nextKey = getActiveAccountKey();
    if (nextKey !== activeAccountKey) {
      activeAccountKey = nextKey;
      refreshAllSnapshots();
    }
  });

  const unsubProfile = profileService.subscribe(() => {
    if (profileService.isApplyingRemoteProfile()) {
      refreshCollectionTracking('profile');
      return;
    }
    handleCollectionChange(['profile']);
  });
  const unsubEcosystem = ecosystemService.subscribe(() =>
    handleCollectionChange(['flashcardCategories', 'flashcards', 'quizzes'])
  );
  const unsubGoals = goalService.subscribe(() => handleCollectionChange(['goals']));
  const unsubMemory = memoryService.subscribe(() =>
    handleCollectionChange(['memories', 'mistakes', 'memorySettings'])
  );
  const unsubPreferences = preferencesService.subscribe(() =>
    handleCollectionChange(['learningPreferences'])
  );
  const unsubSubjects = subjectService.subscribe(() =>
    handleCollectionChange(['customSubjects'])
  );
  const unsubDifficulty = difficultyService.subscribe(() =>
    handleCollectionChange(['difficulty'])
  );
  const unsubTutor = tutorService.subscribe(() => handleCollectionChange(['tutorSession']));
  const unsubBackground = backgroundTaskService.subscribe(() =>
    handleCollectionChange(['helpHistory', 'supportRecords'])
  );
  const unsubNotifications = notificationService.subscribeState(() =>
    handleCollectionChange(['notifications'])
  );

  const unregisterEducationalClear = userCloudSyncService.registerEducationalClearHandler((data) => {
    ecosystemService.reset();
    goalService.reset();
    memoryService.reset();
    preferencesService.reset();
    subjectService.reset();
    difficultyService.reset();
    tutorService.reset();
    backgroundTaskService.clearHelpHistory();
    backgroundTaskService.clearSupportHistory();
    backgroundTaskService.resetAll();
    notificationService.clearAll();

    if (data?.profile && typeof data.profile === 'object') {
      profileService.setLocalProfile(data.profile as any);
    } else {
      profileService.reset();
    }
    refreshAllSnapshots();
  });

  return () => {
    unsubAuth();
    unsubProfile();
    unsubEcosystem();
    unsubGoals();
    unsubMemory();
    unsubPreferences();
    unsubSubjects();
    unsubDifficulty();
    unsubTutor();
    unsubBackground();
    unsubNotifications();
    unregisterEducationalClear();
    unregisters.forEach((fn) => fn());
  };
}
