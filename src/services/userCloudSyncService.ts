import { authService } from './authService.ts';
import { statisticsService } from './statisticsService.ts';
import { activityService, type ActivityEvent } from './activityService.ts';
import { learningPlanService } from './learningPlanService.ts';
import type { LearningActivityEvent, StoredLearningPlan } from '../types/index.ts';
import { isExplicitlyNonPersonalized, subscribeSessionMode } from './modeIsolation.ts';
import { resolveDeletedIdsForCollection, toEpochMs } from '../utils/accountSyncMerge.ts';

export type SyncLifecycleState =
  | 'idle'
  | 'connecting'
  | 'synced'
  | 'syncing'
  | 'pending'
  | 'offline'
  | 'error'
  | 'revoked';

export interface BackendVerificationStatus {
  isAuthenticated: boolean;
  isSyncing: boolean;
  syncState: SyncLifecycleState;
  lastSyncedAt: string | null;
  revision?: number;
  pendingCount: number;
  pendingCollections: string[];
  pendingDeletionsCount?: number;
  isOnline: boolean;
  streamConnected: boolean;
  verifiedEventsCount: number;
  totalVerifiedSeconds: number;
  plansCount: number;
  conflictsResolvedCount?: number;
  error: string | null;
}

interface PersistedSyncOutbox {
  userId: string;
  lastConfirmedRevision: number;
  lastConfirmedCollectionRevisions: Record<string, number>;
  dirtyCollections: string[];
  pendingDeletions: Record<string, string[]>;
  pendingMutationId: string | null;
  lastSyncedAt: string | null;
}

function getSyncOutboxStorageKey(userId: string): string {
  return `kerykio_user_${userId}_sync_outbox_v1`;
}

function createMutationId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `mut_${crypto.randomUUID()}`;
    }
  } catch {}
  return `mut_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export interface SyncCollectionAdapter {
  key: string;
  collectLocal: () => unknown;
  applyRemote: (remoteData: Record<string, any>) => void;
}

type VerificationListener = (status: BackendVerificationStatus) => void;

const SSE_HEALTHY_SAFETY_POLL_MS = 45_000;
const FALLBACK_POLL_INTERVAL_MS = 8_000;
const BASE_RETRY_DELAY_MS = 2_000;
const MAX_RETRY_DELAY_MS = 30_000;
const DEBOUNCE_PUSH_MS = 900;

export class UserCloudSyncService {
  private initialized = false;
  private isApplyingRemote = false;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private streamReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private eventSource: EventSource | null = null;
  private activeUserId: string | null = null;
  private lastHydratedUserId: string | null = null;
  private lastConfirmedRevision = 0;
  private lastConfirmedCollectionRevisions: Record<string, number> = {};
  private dirtySeq = 0;
  private dirtyKeySeq = new Map<string, number>();
  private retryAttempt = 0;
  private streamReconnectAttempt = 0;
  private flushInFlight: Promise<boolean> | null = null;
  private pullInFlight: Promise<void> | null = null;
  private dirtyCollections = new Set<string>();
  private pendingDeletions = new Map<string, Set<string>>();
  private pendingMutationId: string | null = null;
  private knownPlanIds = new Set<string>();
  private adapters = new Map<string, SyncCollectionAdapter>();
  private educationalClearHandlers = new Set<(data: Record<string, any>) => void>();
  private lastClearedRevHandled = 0;
  private listeners = new Set<VerificationListener>();
  private unsubscribers: Array<() => void> = [];
  private domCleanup: Array<() => void> = [];
  private status: BackendVerificationStatus = {
    isAuthenticated: false,
    isSyncing: false,
    syncState: 'idle',
    lastSyncedAt: null,
    revision: undefined,
    pendingCount: 0,
    pendingCollections: [],
    pendingDeletionsCount: 0,
    isOnline: typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true,
    streamConnected: false,
    verifiedEventsCount: 0,
    totalVerifiedSeconds: 0,
    plansCount: 0,
    conflictsResolvedCount: 0,
    error: null
  };

  public init() {
    if (this.initialized) return;
    this.initialized = true;

    const currentAcc = authService.getCurrentAccount();
    const initialUserId = currentAcc && !currentAcc.isGuest && !isExplicitlyNonPersonalized() ? currentAcc.id : null;
    this.status.isAuthenticated = Boolean(initialUserId);

    if (initialUserId) {
      this.activateForUser(initialUserId);
    }

    const unsubAuth = authService.subscribe((account) => {
      const userId = account && !account.isGuest && !isExplicitlyNonPersonalized() ? account.id : null;
      this.status.isAuthenticated = Boolean(userId);
      if (!userId) {
        this.teardownForSignOut();
        return;
      }
      if (this.activeUserId !== userId) {
        this.activateForUser(userId);
      }
    });
    const unsubMode = subscribeSessionMode((mode) => {
      if (mode === 'non_personalized') {
        this.teardownForSignOut();
        return;
      }
      const acc = authService.getCurrentAccount();
      if (acc && !acc.isGuest && this.activeUserId !== acc.id) {
        this.activateForUser(acc.id);
      }
    });
    const unsubReset = authService.registerResetHandler(() => {
      const uid = this.activeUserId || authService.getCurrentAccount()?.id;
      this.clearPersistedOutbox(uid || undefined);
      this.knownPlanIds.clear();
    });
    const unsubBeforeDelete = authService.registerBeforeDeleteHandler(() => {
      this.pauseForAccountOperation();
    });
    this.unsubscribers.push(unsubAuth, unsubMode, unsubReset, unsubBeforeDelete);

    this.knownPlanIds = new Set(learningPlanService.getPlans().map((p) => p.id));

    const unsubStats = statisticsService.subscribe(() => {
      if (this.isApplyingRemote) return;
      this.markDirty('statisticsEvents');
    });
    const unsubPlans = learningPlanService.subscribe(() => {
      const currentPlans = learningPlanService.getPlans();
      const currentIds = new Set(currentPlans.map((p) => p.id));
      if (this.isApplyingRemote) {
        this.knownPlanIds = currentIds;
        return;
      }
      const acc = authService.getCurrentAccount();
      if (!acc || acc.isGuest || isExplicitlyNonPersonalized() || this.activeUserId !== acc.id) {
        this.knownPlanIds = currentIds;
        return;
      }
      const removedIds = Array.from(this.knownPlanIds).filter((id) => !currentIds.has(id));
      this.knownPlanIds = currentIds;
      if (removedIds.length > 0) {
        this.recordDeletion('learningPlans', removedIds);
      } else {
        this.markDirty('learningPlans');
      }
    });
    const unsubActivity = activityService.subscribe(() => {
      if (this.isApplyingRemote) return;
      this.markDirty('activity');
    });
    this.unsubscribers.push(unsubStats, unsubPlans, unsubActivity);

    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const onVisibilityChange = () => {
        if (document.visibilityState === 'hidden') {
          if (this.dirtyCollections.size > 0) {
            void this.flushSync({ keepalive: true });
          }
          this.scheduleNextPoll();
        } else {
          this.handleReconnectOrForeground();
        }
      };
      const onOnline = () => {
        this.status.isOnline = true;
        this.handleReconnectOrForeground();
      };
      const onOffline = () => {
        this.status.isOnline = false;
        this.status.streamConnected = false;
        this.closeEventSource();
        if (this.status.isAuthenticated) {
          this.status.syncState = 'offline';
        }
        this.notify();
      };
      const onFocus = () => {
        if (document.visibilityState === 'visible') {
          this.handleReconnectOrForeground();
        }
      };
      const onBeforeUnload = () => {
        if (this.dirtyCollections.size > 0) {
          void this.flushSync({ keepalive: true });
        }
      };

      document.addEventListener('visibilitychange', onVisibilityChange);
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      window.addEventListener('focus', onFocus);
      window.addEventListener('beforeunload', onBeforeUnload);

      this.domCleanup.push(
        () => document.removeEventListener('visibilitychange', onVisibilityChange),
        () => window.removeEventListener('online', onOnline),
        () => window.removeEventListener('offline', onOffline),
        () => window.removeEventListener('focus', onFocus),
        () => window.removeEventListener('beforeunload', onBeforeUnload)
      );
    }
  }

  public destroy(): void {
    this.teardownForSignOut();
    this.unsubscribers.forEach((u) => {
      try {
        u();
      } catch {}
    });
    this.unsubscribers = [];
    this.domCleanup.forEach((c) => {
      try {
        c();
      } catch {}
    });
    this.domCleanup = [];
    this.initialized = false;
  }

  private countPendingDeletions(): number {
    let total = 0;
    this.pendingDeletions.forEach((set) => {
      total += set.size;
    });
    return total;
  }

  private syncPendingStatusFields(): void {
    this.status.pendingCount = this.dirtyCollections.size;
    this.status.pendingCollections = Array.from(this.dirtyCollections);
    this.status.pendingDeletionsCount = this.countPendingDeletions();
  }

  private loadOutbox(userId: string): PersistedSyncOutbox | null {
    if (!userId || isExplicitlyNonPersonalized() || typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(getSyncOutboxStorageKey(userId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as PersistedSyncOutbox;
      if (!parsed || typeof parsed !== 'object' || parsed.userId !== userId) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  private saveOutbox(): void {
    if (!this.activeUserId || isExplicitlyNonPersonalized() || typeof localStorage === 'undefined') return;
    try {
      const serializedDeletions: Record<string, string[]> = {};
      this.pendingDeletions.forEach((set, col) => {
        if (set.size > 0) {
          serializedDeletions[col] = Array.from(set);
        }
      });
      const payload: PersistedSyncOutbox = {
        userId: this.activeUserId,
        lastConfirmedRevision: this.lastConfirmedRevision,
        lastConfirmedCollectionRevisions: { ...this.lastConfirmedCollectionRevisions },
        dirtyCollections: Array.from(this.dirtyCollections),
        pendingDeletions: serializedDeletions,
        pendingMutationId: this.pendingMutationId,
        lastSyncedAt: this.status.lastSyncedAt
      };
      localStorage.setItem(getSyncOutboxStorageKey(this.activeUserId), JSON.stringify(payload));
    } catch {}
  }

  public clearPersistedOutbox(userId?: string): void {
    const targetUserId = userId || this.activeUserId;
    if (targetUserId && typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(getSyncOutboxStorageKey(targetUserId));
      } catch {}
    }
    if (!userId || userId === this.activeUserId) {
      this.dirtyCollections.clear();
      this.dirtyKeySeq.clear();
      this.pendingDeletions.clear();
      this.pendingMutationId = null;
      this.lastConfirmedCollectionRevisions = {};
      this.lastConfirmedRevision = 0;
      this.syncPendingStatusFields();
      this.status.revision = undefined;
    }
  }

  private activateForUser(userId: string): void {
    // Czyszczenie ewentualnej kolejki w pamięci z poprzedniego konta i bezpieczne odtworzenie trwałego outboxa dla tego User ID
    this.clearTimers();
    this.closeEventSource();
    this.dirtyCollections.clear();
    this.dirtyKeySeq.clear();
    this.pendingDeletions.clear();
    this.pendingMutationId = null;
    this.dirtySeq = 0;
    this.retryAttempt = 0;
    this.streamReconnectAttempt = 0;
    this.lastConfirmedRevision = 0;
    this.lastConfirmedCollectionRevisions = {};
    this.activeUserId = userId;
    this.knownPlanIds = new Set(learningPlanService.getPlans().map((p) => p.id));

    const outbox = this.loadOutbox(userId);
    if (outbox) {
      this.lastConfirmedRevision = Number(outbox.lastConfirmedRevision || 0);
      this.lastConfirmedCollectionRevisions =
        outbox.lastConfirmedCollectionRevisions && typeof outbox.lastConfirmedCollectionRevisions === 'object'
          ? { ...outbox.lastConfirmedCollectionRevisions }
          : {};
      this.pendingMutationId = typeof outbox.pendingMutationId === 'string' ? outbox.pendingMutationId : null;
      if (Array.isArray(outbox.dirtyCollections)) {
        for (const key of outbox.dirtyCollections) {
          if (typeof key === 'string' && key.trim()) {
            this.dirtyCollections.add(key);
            this.dirtyKeySeq.set(key, 1);
            this.dirtySeq = Math.max(this.dirtySeq, 1);
          }
        }
      }
      if (outbox.pendingDeletions && typeof outbox.pendingDeletions === 'object') {
        for (const [col, ids] of Object.entries(outbox.pendingDeletions)) {
          if (Array.isArray(ids) && ids.length > 0) {
            const normalizedSet = new Set(
              ids.map((id) => (col === 'customSubjects' ? String(id).trim().toLowerCase() : String(id).trim())).filter(Boolean)
            );
            if (normalizedSet.size > 0) {
              this.pendingDeletions.set(col, normalizedSet);
              this.dirtyCollections.add(col);
              this.dirtyKeySeq.set(col, 1);
              this.dirtySeq = Math.max(this.dirtySeq, 1);
            }
          }
        }
      }
    }

    this.status.isAuthenticated = true;
    this.status.revision = this.lastConfirmedRevision > 0 ? this.lastConfirmedRevision : undefined;
    this.status.lastSyncedAt = outbox?.lastSyncedAt || null;
    this.status.conflictsResolvedCount = 0;
    this.syncPendingStatusFields();
    this.status.error = null;
    this.status.syncState = !this.status.isOnline
      ? 'offline'
      : this.dirtyCollections.size > 0
      ? 'pending'
      : 'connecting';
    this.notify();

    const startInitialSync =
      this.status.isOnline && this.dirtyCollections.size > 0
        ? this.flushSync()
            .catch(() => false)
            .then(() => this.hydrateFromBackend(userId, { force: true }))
        : this.hydrateFromBackend(userId, { force: true });

    void startInitialSync.finally(() => {
      if (this.activeUserId === userId && !isExplicitlyNonPersonalized()) {
        this.connectStream(userId);
        this.scheduleNextPoll();
      }
    });
  }

  private teardownForSignOut(): void {
    this.clearTimers();
    this.closeEventSource();
    this.activeUserId = null;
    this.lastHydratedUserId = null;
    this.lastConfirmedRevision = 0;
    this.lastConfirmedCollectionRevisions = {};
    this.dirtyCollections.clear();
    this.dirtyKeySeq.clear();
    this.pendingDeletions.clear();
    this.pendingMutationId = null;
    this.dirtySeq = 0;
    this.retryAttempt = 0;
    this.streamReconnectAttempt = 0;
    this.status = {
      ...this.status,
      isAuthenticated: false,
      isSyncing: false,
      syncState: 'idle',
      lastSyncedAt: null,
      revision: undefined,
      pendingCount: 0,
      pendingCollections: [],
      pendingDeletionsCount: 0,
      conflictsResolvedCount: 0,
      streamConnected: false,
      verifiedEventsCount: 0,
      totalVerifiedSeconds: 0,
      plansCount: 0,
      error: null
    };
    this.notify();
  }

  private clearTimers(): void {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.streamReconnectTimer) {
      clearTimeout(this.streamReconnectTimer);
      this.streamReconnectTimer = null;
    }
  }

  private closeEventSource(): void {
    if (this.eventSource) {
      try {
        this.eventSource.close();
      } catch {}
      this.eventSource = null;
    }
    this.status.streamConnected = false;
  }

  private handleReconnectOrForeground(): void {
    const acc = authService.getCurrentAccount();
    if (!acc || acc.isGuest || isExplicitlyNonPersonalized() || !this.activeUserId) return;

    if (this.status.isOnline) {
      if (!this.eventSource) {
        this.connectStream(acc.id);
      }
      if (this.dirtyCollections.size > 0) {
        void this.flushSync().then(() => this.hydrateFromBackend(acc.id));
      } else {
        void this.hydrateFromBackend(acc.id);
      }
    }
    this.scheduleNextPoll();
  }

  public isCurrentlyApplyingRemote(): boolean {
    return this.isApplyingRemote;
  }

  /**
   * Rejestruje współdzielony adapter kolekcji (np. czat, fiszki, quizy, cele, profil),
   * aby moduł korzystał z jednej wspólnej warstwy ciągłej synchronizacji.
   */
  public registerSyncAdapter(adapter: SyncCollectionAdapter): () => void {
    this.adapters.set(adapter.key, adapter);
    return () => {
      const current = this.adapters.get(adapter.key);
      if (current === adapter) {
        this.adapters.delete(adapter.key);
      }
    };
  }

  public registerEducationalClearHandler(handler: (data: Record<string, any>) => void): () => void {
    this.educationalClearHandlers.add(handler);
    return () => this.educationalClearHandlers.delete(handler);
  }

  public pauseForAccountOperation(): void {
    this.clearTimers();
    this.closeEventSource();
    this.dirtyCollections.clear();
    this.dirtyKeySeq.clear();
    this.pendingDeletions.clear();
    this.pendingMutationId = null;
    this.syncPendingStatusFields();
    this.status.isSyncing = false;
    this.notify();
  }

  private clearLocalEducationalStorageKeys(userId: string): void {
    if (!userId || typeof localStorage === 'undefined') return;
    const suffixes = [
      'conversations_v4',
      'progress_v4',
      'categories_v5',
      'decks_v5',
      'quizzes_v5',
      'learning_events_outbox_v1',
      'learning_plans_v1',
      'goals_v4',
      'goal_audit_v1',
      'memories_v3',
      'mistakes_v3',
      'memory_outbox_v1',
      'stats_events_v3',
      'activities_v4',
      'difficulty_v2',
      'custom_subjects_v1',
      'tutor_session_v5',
      'help_history_v2',
      'support_history_v2',
      'notifications_v3',
      'sent_alerts_v3',
      'preferences_v4',
      'file_quota',
      'chat_sessions_v3',
      'recent_topics_v3',
      'feedback_v1',
      'sync_outbox_v1'
    ];
    for (const suffix of suffixes) {
      try {
        localStorage.removeItem(`kerykio_user_${userId}_${suffix}`);
      } catch {}
    }
  }

  private applyEducationalResetSnapshot(userId: string, data: Record<string, any>, fallbackRevision?: number): void {
    this.isApplyingRemote = true;
    try {
      this.clearLocalEducationalStorageKeys(userId);
      statisticsService.clearAll();
      activityService.reset();
      learningPlanService.reset();
      this.knownPlanIds.clear();

      this.educationalClearHandlers.forEach((handler) => {
        try {
          handler(data);
        } catch (handlerErr) {
          console.warn('[UserCloudSyncService] Błąd handlera resetu danych edukacyjnych:', handlerErr);
        }
      });
    } finally {
      this.isApplyingRemote = false;
    }

    const clearedRev = Number(data?.revision ?? fallbackRevision ?? 0);
    if (clearedRev > 0) {
      this.lastConfirmedRevision = Math.max(this.lastConfirmedRevision, clearedRev);
      this.status.revision = this.lastConfirmedRevision;
    }
    const remoteColRevs = data?.collectionRevisions;
    if (remoteColRevs && typeof remoteColRevs === 'object') {
      this.lastConfirmedCollectionRevisions = { ...remoteColRevs };
    }
    const eventRev = Number(data?.educationalDataClearedRev ?? clearedRev);
    if (eventRev > 0) {
      this.lastClearedRevHandled = Math.max(this.lastClearedRevHandled, eventRev);
    }

    this.dirtyCollections.clear();
    this.dirtyKeySeq.clear();
    this.pendingDeletions.clear();
    this.pendingMutationId = null;
    this.status.lastSyncedAt = data?.updatedAt || new Date().toISOString();
    this.status.verifiedEventsCount = 0;
    this.status.totalVerifiedSeconds = 0;
    this.status.plansCount = 0;
    this.status.isSyncing = false;
    this.status.error = null;
    this.syncPendingStatusFields();
    this.status.syncState = 'synced';
    this.saveOutbox();
    this.notify();

    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(
          new CustomEvent('kerykio-educational-data-cleared', {
            detail: data
          })
        );
      } catch {}
    }
  }

  public async resetAccountEducationalData(): Promise<{
    revision: number;
    updatedAt: string;
    data: Record<string, any>;
  }> {
    const acc = authService.getCurrentAccount();
    if (!acc || acc.isGuest || !acc.id || isExplicitlyNonPersonalized()) {
      throw new Error('Wymagane aktywne, zalogowane konto do zresetowania danych edukacyjnych na serwerze.');
    }

    this.clearTimers();
    this.dirtyCollections.clear();
    this.dirtyKeySeq.clear();
    this.pendingDeletions.clear();
    this.pendingMutationId = null;
    this.syncPendingStatusFields();

    const res = await fetch('/api/user/data/clear', {
      method: 'POST',
      credentials: 'include',
      headers: authService.getAuthHeaders({ 'Content-Type': 'application/json' })
    });

    let payload: any = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }

    if (!res.ok || payload?.success === false) {
      this.status.error = payload?.error || `Błąd resetowania danych (${res.status})`;
      this.notify();
      throw new Error(payload?.error || `Serwer zwrócił błąd (${res.status}).`);
    }

    const data = (payload?.data && typeof payload.data === 'object' ? payload.data : {}) as Record<string, any>;
    const resolvedRevision = Number(payload?.revision ?? data?.revision ?? this.lastConfirmedRevision + 1);
    const resolvedUpdatedAt = String(payload?.updatedAt || data?.updatedAt || new Date().toISOString());

    this.applyEducationalResetSnapshot(acc.id, data, resolvedRevision);

    if (this.activeUserId === acc.id && this.status.isOnline && !isExplicitlyNonPersonalized()) {
      if (!this.eventSource) {
        this.connectStream(acc.id);
      }
      this.scheduleNextPoll();
    }

    return {
      revision: resolvedRevision,
      updatedAt: resolvedUpdatedAt,
      data
    };
  }

  /**
   * Zgłasza lokalną modyfikację danej kolekcji konta i kolejkuje potwierdzoną synchronizację z chmurą.
   */
  public markDirty(collectionKey: string, options?: { immediate?: boolean }): void {
    if (this.isApplyingRemote) return;
    const acc = authService.getCurrentAccount();
    if (!acc || acc.isGuest || isExplicitlyNonPersonalized()) return;

    this.dirtyCollections.add(collectionKey);
    this.dirtySeq += 1;
    this.dirtyKeySeq.set(collectionKey, (this.dirtyKeySeq.get(collectionKey) || 0) + 1);
    this.pendingMutationId = null;
    this.syncPendingStatusFields();
    this.status.syncState = this.status.isOnline ? 'pending' : 'offline';
    this.saveOutbox();
    this.notify();

    if (options?.immediate) {
      void this.flushSync();
    } else {
      this.scheduleSync();
    }
  }

  /**
   * Rejestruje usunięcie elementów kolekcji konta (lokalne tombstone), aby inne urządzenie
   * ani zaległa synchronizacja nie przywróciły usuniętych rekordów.
   */
  public recordDeletion(
    collectionKey: string,
    ids: string | string[],
    options?: { immediate?: boolean }
  ): void {
    if (this.isApplyingRemote) return;
    const acc = authService.getCurrentAccount();
    if (!acc || acc.isGuest || isExplicitlyNonPersonalized()) return;

    const rawList = Array.isArray(ids) ? ids : [ids];
    const normalized = rawList
      .map((id) => (collectionKey === 'customSubjects' ? String(id || '').trim().toLowerCase() : String(id || '').trim()))
      .filter(Boolean);
    if (normalized.length === 0) return;

    let set = this.pendingDeletions.get(collectionKey);
    if (!set) {
      set = new Set<string>();
      this.pendingDeletions.set(collectionKey, set);
    }
    let added = false;
    for (const id of normalized) {
      if (!set.has(id)) {
        set.add(id);
        added = true;
      }
    }

    if (added || !this.dirtyCollections.has(collectionKey)) {
      this.dirtyCollections.add(collectionKey);
      this.dirtySeq += 1;
      this.dirtyKeySeq.set(collectionKey, (this.dirtyKeySeq.get(collectionKey) || 0) + 1);
      this.pendingMutationId = null;
      this.syncPendingStatusFields();
      this.status.syncState = this.status.isOnline ? 'pending' : 'offline';
      this.saveOutbox();
      this.notify();
    }

    if (options?.immediate) {
      void this.flushSync();
    } else {
      this.scheduleSync();
    }
  }

  public getPendingDeletions(collectionKey?: string): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    if (collectionKey) {
      const set = this.pendingDeletions.get(collectionKey);
      if (set && set.size > 0) {
        out[collectionKey] = Array.from(set);
      }
      return out;
    }
    this.pendingDeletions.forEach((set, col) => {
      if (set.size > 0) out[col] = Array.from(set);
    });
    return out;
  }

  public getCollectionRevision(collectionKey: string): number {
    return this.lastConfirmedCollectionRevisions[collectionKey] || 0;
  }

  public getDeletedIdsForMerge<T = any>(
    collectionKey: string,
    remoteData?: Record<string, any> | null,
    incomingItems?: T[],
    getId?: (item: T) => string,
    getUpdatedAt?: (item: T) => unknown
  ): Set<string> {
    const serverTombstones = remoteData?.tombstones?.[collectionKey];
    const baseColRev = this.getCollectionRevision(collectionKey);
    const localPending = this.pendingDeletions.get(collectionKey);
    const deleted = resolveDeletedIdsForCollection(
      incomingItems,
      serverTombstones,
      baseColRev,
      localPending,
      getId as ((item: any) => string) | undefined,
      getUpdatedAt ? (item: any) => toEpochMs(getUpdatedAt(item)) : undefined
    );

    if (collectionKey === 'customSubjects' && deleted.size > 0) {
      const normalized = new Set<string>();
      deleted.forEach((id) => normalized.add(String(id).trim().toLowerCase()));
      return normalized;
    }
    return deleted;
  }

  public shouldPreferServerOnConflict(collectionKey: string): boolean {
    return !this.dirtyCollections.has(collectionKey);
  }

  public subscribe(listener: VerificationListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.status });
    return () => this.listeners.delete(listener);
  }

  public getStatus(): BackendVerificationStatus {
    return {
      ...this.status,
      pendingCollections: [...this.status.pendingCollections]
    };
  }

  private notify() {
    const snapshot = this.getStatus();
    this.listeners.forEach((fn) => {
      try {
        fn(snapshot);
      } catch {}
    });
  }

  private connectStream(userId: string): void {
    if (
      isExplicitlyNonPersonalized() ||
      !this.status.isOnline ||
      typeof EventSource === 'undefined' ||
      this.activeUserId !== userId
    ) {
      return;
    }

    this.closeEventSource();
    if (this.streamReconnectTimer) {
      clearTimeout(this.streamReconnectTimer);
      this.streamReconnectTimer = null;
    }

    try {
      const qs =
        this.lastConfirmedRevision > 0
          ? `?sinceRevision=${encodeURIComponent(String(this.lastConfirmedRevision))}`
          : '';
      const es = new EventSource(`/api/user/sync/stream${qs}`, { withCredentials: true });
      this.eventSource = es;

      es.addEventListener('connected', (rawEvent: MessageEvent) => {
        if (this.eventSource !== es || this.activeUserId !== userId) return;
        this.status.streamConnected = true;
        this.streamReconnectAttempt = 0;
        this.notify();
        this.scheduleNextPoll();

        try {
          const payload = JSON.parse(rawEvent.data || '{}');
          const serverRev = Number(payload?.revision || 0);
          if (payload?.needsCatchup || (serverRev > 0 && serverRev > this.lastConfirmedRevision)) {
            void this.hydrateFromBackend(userId, { ifNewerThanRevision: serverRev });
          }
        } catch {}
      });

      es.addEventListener('account_sync', (rawEvent: MessageEvent) => {
        if (this.eventSource !== es || this.activeUserId !== userId) return;
        try {
          const payload = JSON.parse(rawEvent.data || '{}');
          const serverRev = Number(payload?.revision || 0);
          const originDeviceId = payload?.originDeviceId;
          const myDeviceId = authService.getDeviceId();

          if (serverRev > 0 && serverRev <= this.lastConfirmedRevision) {
            return;
          }
          // Zapobiegaj pętli synchronizacji: własny zapis z tego samego urządzenia bez luki w rewizjach nie wymaga ponownego pobierania
          if (
            originDeviceId &&
            myDeviceId &&
            originDeviceId === myDeviceId &&
            serverRev <= this.lastConfirmedRevision + 1
          ) {
            this.lastConfirmedRevision = Math.max(this.lastConfirmedRevision, serverRev);
            this.status.revision = this.lastConfirmedRevision;
            this.notify();
            return;
          }

          void this.hydrateFromBackend(userId, { ifNewerThanRevision: serverRev || undefined });
        } catch {}
      });

      es.addEventListener('session_revoked', () => {
        if (this.eventSource !== es) return;
        this.closeEventSource();
        this.status.syncState = 'revoked';
        this.status.error = 'Dostęp dla tego urządzenia został odwołany.';
        this.notify();
        void authService.fetchCurrentUser();
      });

      es.onerror = () => {
        if (this.eventSource !== es) return;
        this.closeEventSource();
        this.notify();
        this.scheduleNextPoll();

        if (this.activeUserId === userId && this.status.isOnline && !isExplicitlyNonPersonalized()) {
          const delay = Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * Math.pow(2, this.streamReconnectAttempt));
          this.streamReconnectAttempt += 1;
          this.streamReconnectTimer = setTimeout(() => {
            this.streamReconnectTimer = null;
            if (this.activeUserId === userId) {
              this.connectStream(userId);
            }
          }, delay);
        }
      };
    } catch {
      this.status.streamConnected = false;
      this.scheduleNextPoll();
    }
  }

  private scheduleNextPoll(): void {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (
      !this.activeUserId ||
      isExplicitlyNonPersonalized() ||
      (typeof document !== 'undefined' && document.visibilityState === 'hidden')
    ) {
      return;
    }

    const interval = this.status.streamConnected ? SSE_HEALTHY_SAFETY_POLL_MS : FALLBACK_POLL_INTERVAL_MS;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      const uid = this.activeUserId;
      if (!uid || isExplicitlyNonPersonalized()) return;
      if (this.status.isOnline) {
        if (this.dirtyCollections.size > 0) {
          void this.flushSync().finally(() => {
            void this.hydrateFromBackend(uid);
          });
        } else {
          void this.hydrateFromBackend(uid);
        }
      }
      this.scheduleNextPoll();
    }, interval);
  }

  /**
   * Natychmiastowo aplikuje gotową migawkę stanu konta z serwera (np. zaraz po jednoklikowym
   * utworzeniu konta sędziego) bez wykonywania dodatkowego żądania GET /api/user/sync.
   */
  public hydrateFromDirectSnapshot(userId: string, remoteData: Record<string, any>): void {
    if (!userId || !remoteData || typeof remoteData !== 'object') return;
    this.activeUserId = userId;
    this.lastHydratedUserId = userId;
    this.status.isAuthenticated = true;
    this.applyRemotePayload(userId, {
      unchanged: false,
      revision: remoteData.revision,
      updatedAt: remoteData.updatedAt,
      collectionRevisions: remoteData.collectionRevisions,
      data: remoteData
    });
  }

  private applyRemotePayload(userId: string, payload: any): void {
    const prevConfirmedRevision = this.lastConfirmedRevision;
    const serverRev = Number(payload?.revision ?? payload?.data?.revision ?? 0);
    if (serverRev > 0) {
      this.lastConfirmedRevision = Math.max(this.lastConfirmedRevision, serverRev);
      this.status.revision = this.lastConfirmedRevision;
    }

    const remoteColRevs =
      payload?.collectionRevisions || payload?.data?.collectionRevisions || null;
    const mergeRemoteCollectionRevs = () => {
      if (remoteColRevs && typeof remoteColRevs === 'object') {
        for (const [colKey, revVal] of Object.entries(remoteColRevs)) {
          if (!this.dirtyCollections.has(colKey)) {
            this.lastConfirmedCollectionRevisions[colKey] = Math.max(
              this.lastConfirmedCollectionRevisions[colKey] || 0,
              Number(revVal || 0)
            );
          }
        }
      }
    };

    if (payload?.unchanged) {
      mergeRemoteCollectionRevs();
      this.saveOutbox();
      this.status.isSyncing = false;
      this.syncPendingStatusFields();
      this.status.syncState =
        this.dirtyCollections.size > 0 ? (this.status.isOnline ? 'pending' : 'offline') : 'synced';
      this.status.error = null;
      this.notify();
      return;
    }

    const data = payload?.data || {};

    // Ochrona przed nadpisaniem po przełączeniu konta w trakcie asynchronicznego zapytania
    const activeAccountAfterFetch = authService.getCurrentAccount();
    if (!activeAccountAfterFetch || activeAccountAfterFetch.isGuest || activeAccountAfterFetch.id !== userId) {
      this.status.isSyncing = false;
      this.notify();
      return;
    }

    const remoteClearedRev = Number(data?.educationalDataClearedRev || 0);
    if (remoteClearedRev > 0 && remoteClearedRev > this.lastClearedRevHandled && prevConfirmedRevision < remoteClearedRev) {
      this.applyEducationalResetSnapshot(userId, data, serverRev);
      return;
    }

    this.isApplyingRemote = true;
    try {
      const statsDeletedIds = this.getDeletedIdsForMerge<any>(
        'statisticsEvents',
        data,
        Array.isArray(data.statisticsEvents) ? data.statisticsEvents : undefined,
        (e) => String(e?.id || '')
      );
      const rawStatsEvents: LearningActivityEvent[] = Array.isArray(data.statisticsEvents)
        ? data.statisticsEvents
        : Array.isArray(data.activity)
        ? data.activity
        : [];
      const remoteStatsEvents =
        statsDeletedIds.size > 0
          ? rawStatsEvents.filter((e) => !statsDeletedIds.has(String((e as any)?.id || '')))
          : rawStatsEvents;
      if (remoteStatsEvents.length > 0) {
        statisticsService.mergeRemoteEvents(remoteStatsEvents);
      }

      const activityDeletedIds = this.getDeletedIdsForMerge<any>(
        'activity',
        data,
        Array.isArray(data.activity) ? data.activity : undefined,
        (e) => String(e?.id || '')
      );
      const rawActivity: ActivityEvent[] = Array.isArray(data.activity) ? data.activity : [];
      const remoteActivity =
        activityDeletedIds.size > 0
          ? rawActivity.filter((e) => !activityDeletedIds.has(String((e as any)?.id || '')))
          : rawActivity;
      if (remoteActivity.length > 0) {
        activityService.mergeRemoteEvents(remoteActivity);
      }

      const remotePlans: StoredLearningPlan[] = Array.isArray(data.learningPlans)
        ? data.learningPlans
        : [];
      const planDeletedIds = this.getDeletedIdsForMerge<StoredLearningPlan>(
        'learningPlans',
        data,
        remotePlans,
        (p) => p?.id,
        (p) => p?.updatedAt || p?.createdAt
      );
      if (remotePlans.length > 0 || planDeletedIds.size > 0) {
        learningPlanService.mergeRemotePlans(remotePlans, {
          deletedIds: planDeletedIds,
          preferServerOnConflict: this.shouldPreferServerOnConflict('learningPlans')
        });
      }
      this.knownPlanIds = new Set(learningPlanService.getPlans().map((p) => p.id));

      // Powiadom wszystkie zarejestrowane adaptery modułów
      this.adapters.forEach((adapter) => {
        try {
          adapter.applyRemote(data);
        } catch (adapterErr) {
          console.warn(`[UserCloudSyncService] Błąd applyRemote adaptera "${adapter.key}":`, adapterErr);
        }
      });
    } finally {
      this.isApplyingRemote = false;
    }

    mergeRemoteCollectionRevs();

    const localStats = statisticsService.getStatistics();
    const verified = data.serverVerifiedStats;
    this.status.lastSyncedAt = data.lastSyncedAt || payload?.updatedAt || new Date().toISOString();
    this.status.verifiedEventsCount = verified?.verifiedEventsCount ?? statisticsService.getEvents().length;
    this.status.totalVerifiedSeconds = verified?.totalVerifiedSeconds ?? (localStats.totalStudySeconds || 0);
    this.status.plansCount = verified?.plansCount ?? learningPlanService.getPlans().length;
    this.status.isSyncing = false;
    this.status.error = null;
    this.syncPendingStatusFields();
    this.status.syncState =
      this.dirtyCollections.size > 0 ? (this.status.isOnline ? 'pending' : 'offline') : 'synced';
    this.saveOutbox();
    this.notify();
  }

  public async hydrateFromBackend(
    userId: string,
    options?: { force?: boolean; ifNewerThanRevision?: number }
  ): Promise<void> {
    if (isExplicitlyNonPersonalized() || typeof fetch !== 'function') return;
    if (
      !options?.force &&
      typeof options?.ifNewerThanRevision === 'number' &&
      options.ifNewerThanRevision <= this.lastConfirmedRevision
    ) {
      return;
    }
    if (this.pullInFlight) {
      return this.pullInFlight;
    }

    const runPull = async () => {
      this.lastHydratedUserId = userId;
      this.status.isSyncing = true;
      if (this.dirtyCollections.size === 0 && this.status.isOnline) {
        this.status.syncState = 'syncing';
      }
      this.status.error = null;
      this.notify();

      try {
        const sinceRev = options?.force ? 0 : this.lastConfirmedRevision;
        const url = sinceRev > 0 ? `/api/user/sync?sinceRevision=${encodeURIComponent(String(sinceRev))}` : '/api/user/sync';

        const res = await fetch(url, {
          credentials: 'include',
          headers: authService.getAuthHeaders()
        });
        if (res.status === 401 || res.status === 403) {
          this.closeEventSource();
          this.status.isSyncing = false;
          this.status.syncState = 'revoked';
          this.status.error = 'Sesja wygasła lub została unieważniona.';
          this.notify();
          void authService.fetchCurrentUser();
          return;
        }
        if (!res.ok) {
          this.status.isSyncing = false;
          this.status.syncState = this.dirtyCollections.size > 0 ? 'pending' : 'error';
          this.status.error = `Błąd synchronizacji (${res.status})`;
          this.notify();
          return;
        }

        const payload = await res.json();
        if (payload?.unchanged) {
          this.applyRemotePayload(userId, payload);
          return;
        }
        this.applyRemotePayload(userId, payload);
        const data = payload?.data || {};

        // Migracja lokalna bez utraty danych: jeśli serwer ma pustą kolekcję (bez tombstones),
        // a lokalne urządzenie posiada już dane konta, zakolejkuj bezpieczny zapis w górę zamiast cicho je pomijać.
        const isEmptyValue = (v: any): boolean => {
          if (v === undefined || v === null) return true;
          if (Array.isArray(v)) return v.length === 0;
          if (typeof v === 'object') return Object.keys(v).length === 0;
          return false;
        };
        const hasTombstones = (key: string): boolean => {
          const t = data?.tombstones?.[key];
          if (Array.isArray(t)) return t.length > 0;
          return Boolean(t && typeof t === 'object' && Object.keys(t).length > 0);
        };

        let adapterNeedsPush = false;
        this.adapters.forEach((adapter, key) => {
          try {
            const localVal = adapter.collectLocal();
            const remoteVal = data[key];
            if (!isEmptyValue(localVal) && isEmptyValue(remoteVal) && !hasTombstones(key)) {
              this.dirtyCollections.add(key);
              this.dirtySeq += 1;
              this.dirtyKeySeq.set(key, (this.dirtyKeySeq.get(key) || 0) + 1);
              adapterNeedsPush = true;
            }
          } catch {}
        });

        // Jeśli po pobraniu nadal mamy lokalne nieopublikowane zmiany (lub początkowe dane bez serwera), wyślij je bezpiecznie
        const serverIsBehindOrEmpty =
          adapterNeedsPush ||
          (statisticsService.getEvents().length > 0 &&
            (!Array.isArray(data.statisticsEvents) || data.statisticsEvents.length === 0) &&
            !hasTombstones('statisticsEvents')) ||
          (learningPlanService.getPlans().length > 0 &&
            (!Array.isArray(data.learningPlans) || data.learningPlans.length === 0) &&
            !hasTombstones('learningPlans'));

        if (this.dirtyCollections.size > 0 || serverIsBehindOrEmpty) {
          this.syncPendingStatusFields();
          this.status.syncState = this.status.isOnline ? 'pending' : 'offline';
          this.saveOutbox();
          this.notify();
          this.scheduleSync();
        }
      } catch (err: any) {
        this.status.isSyncing = false;
        this.status.isOnline =
          typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : this.status.isOnline;
        this.status.syncState = !this.status.isOnline
          ? 'offline'
          : this.dirtyCollections.size > 0
          ? 'error'
          : 'error';
        this.status.error = err?.message || 'Błąd synchronizacji z serwerem';
        this.notify();
      }
    };

    this.pullInFlight = runPull().finally(() => {
      this.pullInFlight = null;
    });
    return this.pullInFlight;
  }

  public scheduleSync() {
    const acc = authService.getCurrentAccount();
    if (!acc || acc.isGuest || isExplicitlyNonPersonalized() || typeof fetch !== 'function') return;
    if (!this.status.isOnline) {
      this.status.syncState = 'offline';
      this.notify();
      return;
    }
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      void this.flushSync();
    }, DEBOUNCE_PUSH_MS);
  }

  private scheduleRetry(): void {
    if (this.retryTimer || isExplicitlyNonPersonalized() || !this.status.isOnline || !this.activeUserId) return;
    const delay = Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * Math.pow(2, this.retryAttempt));
    this.retryAttempt += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.dirtyCollections.size > 0 || this.status.syncState === 'error') {
        void this.flushSync();
      }
    }, delay);
  }

  public async forceSyncNow(): Promise<boolean> {
    const acc = authService.getCurrentAccount();
    if (!acc || acc.isGuest || isExplicitlyNonPersonalized()) return false;
    const flushed = await this.flushSync();
    await this.hydrateFromBackend(acc.id, { force: true });
    return flushed;
  }

  public async flushSync(options?: { keepalive?: boolean }): Promise<boolean> {
    const acc = authService.getCurrentAccount();
    if (!acc || acc.isGuest || isExplicitlyNonPersonalized() || typeof fetch !== 'function') return false;
    if (!this.status.isOnline) {
      this.status.syncState = 'offline';
      this.notify();
      return false;
    }
    if (this.flushInFlight) {
      return this.flushInFlight;
    }

    const executeFlush = async (): Promise<boolean> => {
      const snapshotSeq = this.dirtySeq;
      const snapshotCollections = new Set(this.dirtyCollections);
      const snapshotKeySeq = new Map<string, number>();
      snapshotCollections.forEach((key) => {
        snapshotKeySeq.set(key, this.dirtyKeySeq.get(key) || 0);
      });

      const snapshotDeletions: Record<string, string[]> = {};
      this.pendingDeletions.forEach((idSet, col) => {
        if (idSet.size > 0) {
          snapshotDeletions[col] = Array.from(idSet);
        }
      });

      if (!this.pendingMutationId) {
        this.pendingMutationId = createMutationId();
        this.saveOutbox();
      }
      const mutationId = this.pendingMutationId;

      this.status.isSyncing = true;
      this.status.syncState = 'syncing';
      this.notify();

      try {
        const statisticsEvents = statisticsService.getEvents();
        const learningPlans = learningPlanService.getPlans();
        const activity = activityService.getEvents();
        const statistics = statisticsService.getStatistics();

        const bodyPayload: Record<string, any> = {
          mutationId,
          statisticsEvents,
          learningPlans,
          activity,
          statistics,
          baseRevision: this.lastConfirmedRevision || undefined,
          baseCollectionRevisions:
            Object.keys(this.lastConfirmedCollectionRevisions).length > 0
              ? { ...this.lastConfirmedCollectionRevisions }
              : undefined,
          deletions: Object.keys(snapshotDeletions).length > 0 ? snapshotDeletions : undefined
        };

        const sendOnlyDirtyAdapters = snapshotCollections.size > 0 && this.lastConfirmedRevision > 0;
        this.adapters.forEach((adapter, key) => {
          if (sendOnlyDirtyAdapters && !snapshotCollections.has(key)) {
            return;
          }
          try {
            const val = adapter.collectLocal();
            if (val !== undefined) {
              bodyPayload[key] = val;
            }
          } catch (collectErr) {
            console.warn(`[UserCloudSyncService] Błąd collectLocal adaptera "${key}":`, collectErr);
          }
        });

        const res = await fetch('/api/user/sync', {
          method: 'POST',
          credentials: 'include',
          keepalive: Boolean(options?.keepalive),
          headers: authService.getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(bodyPayload)
        });

        if (res.status === 401 || res.status === 403) {
          this.closeEventSource();
          this.status.isSyncing = false;
          this.status.syncState = 'revoked';
          this.status.error = 'Sesja urządzenia została unieważniona lub wygasła.';
          this.notify();
          void authService.fetchCurrentUser();
          return false;
        }

        if (!res.ok) {
          this.status.isSyncing = false;
          this.status.syncState = 'error';
          this.status.error = `Serwer zwrócił błąd zapisu (${res.status})`;
          this.notify();
          this.scheduleRetry();
          return false;
        }

        const result = await res.json();
        this.retryAttempt = 0;

        const committedRev = Number(result?.revision || 0);
        if (committedRev > 0) {
          this.lastConfirmedRevision = Math.max(this.lastConfirmedRevision, committedRev);
          this.status.revision = this.lastConfirmedRevision;
        }
        this.status.lastSyncedAt = result?.lastSyncedAt || new Date().toISOString();
        if (result?.serverVerifiedStats) {
          this.status.verifiedEventsCount = result.serverVerifiedStats.verifiedEventsCount ?? statisticsEvents.length;
          this.status.totalVerifiedSeconds =
            result.serverVerifiedStats.totalVerifiedSeconds ?? (statistics.totalStudySeconds || 0);
          this.status.plansCount = result.serverVerifiedStats.plansCount ?? learningPlans.length;
        }
        if (Array.isArray(result?.conflictsResolved) && result.conflictsResolved.length > 0) {
          this.status.conflictsResolvedCount =
            (this.status.conflictsResolvedCount || 0) + result.conflictsResolved.length;
        }

        // Wyczyść wyłącznie potwierdzone usunięcia z tego zrzutu (nowe usunięcia dodane w trakcie lotu zostają)
        for (const [col, sentIds] of Object.entries(snapshotDeletions)) {
          const currentSet = this.pendingDeletions.get(col);
          if (!currentSet) continue;
          for (const id of sentIds) {
            currentSet.delete(id);
          }
          if (currentSet.size === 0) {
            this.pendingDeletions.delete(col);
          }
        }

        // Usuń z kolejki TYLKO kolekcje potwierdzone w tym zrzucie, których sekwencja nie wzrosła w trakcie zapisu!
        if (this.dirtySeq === snapshotSeq) {
          this.dirtyCollections.clear();
        } else {
          for (const key of snapshotCollections) {
            if ((this.dirtyKeySeq.get(key) || 0) === (snapshotKeySeq.get(key) || 0)) {
              this.dirtyCollections.delete(key);
            }
          }
        }

        const resultColRevs =
          result?.collectionRevisions || result?.data?.collectionRevisions || null;
        if (resultColRevs && typeof resultColRevs === 'object') {
          for (const [colKey, revVal] of Object.entries(resultColRevs)) {
            if (!this.dirtyCollections.has(colKey)) {
              this.lastConfirmedCollectionRevisions[colKey] = Math.max(
                this.lastConfirmedCollectionRevisions[colKey] || 0,
                Number(revVal || 0)
              );
            }
          }
        }

        this.pendingMutationId = null;

        // Zastosuj skonsolidowany stan kanoniczny z serwera dla kolekcji niezmodyfikowanych w trakcie lotu
        const serverData = result?.data;
        if (serverData && typeof serverData === 'object') {
          this.isApplyingRemote = true;
          try {
            if (!this.dirtyCollections.has('learningPlans') && Array.isArray(serverData.learningPlans)) {
              const planDeletedIds = this.getDeletedIdsForMerge<StoredLearningPlan>(
                'learningPlans',
                serverData,
                serverData.learningPlans,
                (p) => p?.id,
                (p) => p?.updatedAt || p?.createdAt
              );
              learningPlanService.mergeRemotePlans(serverData.learningPlans, {
                deletedIds: planDeletedIds,
                preferServerOnConflict: true
              });
              this.knownPlanIds = new Set(learningPlanService.getPlans().map((p) => p.id));
            }
            this.adapters.forEach((adapter, key) => {
              if (this.dirtyCollections.has(key)) return;
              try {
                adapter.applyRemote(serverData);
              } catch (adapterErr) {
                console.warn(`[UserCloudSyncService] Błąd uzgodnienia po zapisie adaptera "${key}":`, adapterErr);
              }
            });
          } finally {
            this.isApplyingRemote = false;
          }
        }

        this.syncPendingStatusFields();
        if (this.dirtyCollections.size === 0) {
          this.status.syncState = 'synced';
        } else {
          this.status.syncState = this.status.isOnline ? 'pending' : 'offline';
          this.scheduleSync();
        }
        this.saveOutbox();

        this.status.isSyncing = false;
        this.status.error = null;
        this.notify();
        return true;
      } catch (err: any) {
        this.status.isSyncing = false;
        this.status.isOnline =
          typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : this.status.isOnline;
        this.status.syncState = this.status.isOnline ? 'error' : 'offline';
        this.status.error = err?.message || 'Oczekuje na połączenie z serwerem';
        this.notify();
        this.scheduleRetry();
        return false;
      }
    };

    this.flushInFlight = executeFlush().finally(() => {
      this.flushInFlight = null;
    });
    return this.flushInFlight;
  }
}

export const userCloudSyncService = new UserCloudSyncService();
