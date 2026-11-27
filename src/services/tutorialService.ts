import type { ProductTutorialState, ProductTutorialStatus, UserAccount } from '../types/index.ts';
import { authService } from './authService.ts';

const GUEST_TUTORIAL_STORAGE_KEY = 'kerykio_tutorial_state_guest_v1';
const ACCOUNT_TUTORIAL_STORAGE_PREFIX = 'kerykio_tutorial_account_';
const SESSION_DEFERRED_KEY = 'kerykio_tutorial_session_deferred_v1';

const STATUS_RANK: Record<ProductTutorialStatus, number> = {
  not_started: 0,
  in_progress: 1,
  completed: 2
};

function createDefaultState(): ProductTutorialState {
  return {
    status: 'not_started',
    updatedAt: new Date().toISOString(),
    version: 1
  };
}

function getCanonicalAccountKey(account?: UserAccount | null): string | null {
  if (!account || account.isGuest) return null;
  const raw = (account.uniqueStudentId || account.id || '').trim();
  if (!raw || raw.startsWith('guest')) return null;
  return raw;
}

function getStorageKeyForAccount(accountKey: string | null): string {
  return accountKey
    ? `${ACCOUNT_TUTORIAL_STORAGE_PREFIX}${accountKey}_v1`
    : GUEST_TUTORIAL_STORAGE_KEY;
}

function normalizeState(raw: any): ProductTutorialState {
  if (!raw || typeof raw !== 'object') return createDefaultState();
  const status: ProductTutorialStatus =
    raw.status === 'completed' || raw.status === 'in_progress' || raw.status === 'not_started'
      ? raw.status
      : 'not_started';
  return {
    status,
    currentStepId:
      status === 'completed'
        ? undefined
        : typeof raw.currentStepId === 'string' && raw.currentStepId.trim()
        ? raw.currentStepId.trim()
        : undefined,
    startedAt: typeof raw.startedAt === 'string' ? raw.startedAt : undefined,
    completedAt: typeof raw.completedAt === 'string' ? raw.completedAt : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    version: 1
  };
}

export function mergeTutorialStates(
  a?: ProductTutorialState | null,
  b?: ProductTutorialState | null
): ProductTutorialState {
  const left = normalizeState(a);
  const right = normalizeState(b);
  const rankLeft = STATUS_RANK[left.status];
  const rankRight = STATUS_RANK[right.status];

  const winnerStatus = rankLeft >= rankRight ? left.status : right.status;
  const winnerTime =
    (Date.parse(left.updatedAt) || 0) >= (Date.parse(right.updatedAt) || 0) ? left : right;

  return {
    status: winnerStatus,
    currentStepId:
      winnerStatus === 'completed'
        ? undefined
        : rankLeft === rankRight
        ? winnerTime.currentStepId || left.currentStepId || right.currentStepId
        : (rankLeft > rankRight ? left.currentStepId : right.currentStepId),
    startedAt: left.startedAt || right.startedAt,
    completedAt: winnerStatus === 'completed' ? left.completedAt || right.completedAt || winnerTime.updatedAt : undefined,
    updatedAt: winnerTime.updatedAt,
    version: 1
  };
}

class TutorialService {
  private listeners = new Set<(state: ProductTutorialState) => void>();
  private lastSyncedSignatureByAccount = new Map<string, string>();
  private inFlightFetchAccount: string | null = null;
  private pendingStepSyncTimer: number | null = null;

  private readLocal(accountKey: string | null): ProductTutorialState {
    if (typeof localStorage === 'undefined') return createDefaultState();
    try {
      const primaryRaw = localStorage.getItem(getStorageKeyForAccount(accountKey));
      const primary = primaryRaw ? normalizeState(JSON.parse(primaryRaw)) : null;

      // Also inspect account.id alias if uniqueStudentId differs from id so state stays unified.
      const acc = authService.getCurrentAccount();
      let alias: ProductTutorialState | null = null;
      if (accountKey && acc && !acc.isGuest && acc.id && acc.id !== accountKey) {
        const aliasRaw = localStorage.getItem(getStorageKeyForAccount(acc.id));
        if (aliasRaw) alias = normalizeState(JSON.parse(aliasRaw));
      }

      const serverSnapshot = acc && !acc.isGuest ? acc.productTutorial : undefined;
      return mergeTutorialStates(mergeTutorialStates(primary, alias), serverSnapshot);
    } catch {
      return createDefaultState();
    }
  }

  private writeLocal(accountKey: string | null, state: ProductTutorialState): void {
    if (typeof localStorage === 'undefined') return;
    const normalized = normalizeState(state);
    try {
      localStorage.setItem(getStorageKeyForAccount(accountKey), JSON.stringify(normalized));
      const acc = authService.getCurrentAccount();
      if (accountKey && acc && !acc.isGuest) {
        if (acc.id && acc.id !== accountKey) {
          localStorage.setItem(getStorageKeyForAccount(acc.id), JSON.stringify(normalized));
        }
        authService.syncLocalProductTutorial(normalized);
      }
    } catch {}
  }

  public getState(accountOverride?: UserAccount | null): ProductTutorialState {
    const acc = accountOverride !== undefined ? accountOverride : authService.getCurrentAccount();
    const accountKey = getCanonicalAccountKey(acc);
    return this.readLocal(accountKey);
  }

  public subscribe(listener: (state: ProductTutorialState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(state: ProductTutorialState): void {
    this.listeners.forEach((fn) => {
      try {
        fn(state);
      } catch {}
    });
  }

  public isSessionDeferred(accountOverride?: UserAccount | null): boolean {
    if (typeof sessionStorage === 'undefined') return false;
    const acc = accountOverride !== undefined ? accountOverride : authService.getCurrentAccount();
    const key = getCanonicalAccountKey(acc) || 'guest';
    try {
      return sessionStorage.getItem(`${SESSION_DEFERRED_KEY}:${key}`) === '1';
    } catch {
      return false;
    }
  }

  public setSessionDeferred(deferred: boolean, accountOverride?: UserAccount | null): void {
    if (typeof sessionStorage === 'undefined') return;
    const acc = accountOverride !== undefined ? accountOverride : authService.getCurrentAccount();
    const key = getCanonicalAccountKey(acc) || 'guest';
    try {
      if (deferred) {
        sessionStorage.setItem(`${SESSION_DEFERRED_KEY}:${key}`, '1');
      } else {
        sessionStorage.removeItem(`${SESSION_DEFERRED_KEY}:${key}`);
      }
    } catch {}
  }

  public async refreshFromServer(accountOverride?: UserAccount | null): Promise<ProductTutorialState> {
    const acc = accountOverride !== undefined ? accountOverride : authService.getCurrentAccount();
    const accountKey = getCanonicalAccountKey(acc);
    const localState = this.readLocal(accountKey);

    if (!accountKey || typeof fetch !== 'function' || !authService.getToken()) {
      return localState;
    }
    if (this.inFlightFetchAccount === accountKey) {
      return localState;
    }

    this.inFlightFetchAccount = accountKey;
    try {
      const res = await fetch('/api/auth/tutorial', {
        method: 'GET',
        credentials: 'include',
        headers: authService.getAuthHeaders()
      });
      if (!res.ok) return localState;
      const data: any = await res.json().catch(() => null);
      if (!data?.success || !data?.tutorial) return localState;

      const serverState = normalizeState(data.tutorial);
      const merged = mergeTutorialStates(localState, serverState);
      this.writeLocal(accountKey, merged);
      this.notify(merged);

      // If local state progressed further (e.g. completed offline or just before account link), push once.
      if (STATUS_RANK[merged.status] > STATUS_RANK[serverState.status]) {
        void this.persistToServer(accountKey, merged);
      }
      return merged;
    } catch {
      return localState;
    } finally {
      this.inFlightFetchAccount = null;
    }
  }

  private async persistToServer(
    accountKey: string | null,
    state: ProductTutorialState,
    keepalive = false
  ): Promise<boolean> {
    if (!accountKey || typeof fetch !== 'function' || !authService.getToken()) {
      return false;
    }
    const sig = `${state.status}|${state.currentStepId || ''}`;
    if (this.lastSyncedSignatureByAccount.get(accountKey) === sig) {
      return true;
    }
    try {
      const res = await fetch('/api/auth/tutorial', {
        method: 'POST',
        credentials: 'include',
        keepalive,
        headers: authService.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(state)
      });
      if (!res.ok) return false;
      const data: any = await res.json().catch(() => null);
      if (data?.success && data?.tutorial) {
        const persisted = mergeTutorialStates(state, normalizeState(data.tutorial));
        this.lastSyncedSignatureByAccount.set(accountKey, `${persisted.status}|${persisted.currentStepId || ''}`);
        this.writeLocal(accountKey, persisted);
        this.notify(persisted);
      } else {
        this.lastSyncedSignatureByAccount.set(accountKey, sig);
      }
      return true;
    } catch {
      return false;
    }
  }

  public startTutorial(firstStepId: string): ProductTutorialState {
    const acc = authService.getCurrentAccount();
    const accountKey = getCanonicalAccountKey(acc);
    const current = this.readLocal(accountKey);
    if (current.status === 'completed') {
      return current;
    }
    this.setSessionDeferred(false, acc);
    const nowIso = new Date().toISOString();
    const nextState: ProductTutorialState = {
      status: 'in_progress',
      currentStepId: current.currentStepId || firstStepId,
      startedAt: current.startedAt || nowIso,
      updatedAt: nowIso,
      version: 1
    };
    this.writeLocal(accountKey, nextState);
    this.notify(nextState);
    void this.persistToServer(accountKey, nextState);
    return nextState;
  }

  public updateStepProgress(stepId: string): ProductTutorialState {
    const acc = authService.getCurrentAccount();
    const accountKey = getCanonicalAccountKey(acc);
    const current = this.readLocal(accountKey);
    if (current.status === 'completed') {
      return current;
    }
    const nowIso = new Date().toISOString();
    const nextState: ProductTutorialState = {
      status: 'in_progress',
      currentStepId: stepId,
      startedAt: current.startedAt || nowIso,
      updatedAt: nowIso,
      version: 1
    };
    this.writeLocal(accountKey, nextState);
    // Debounce step saves to avoid excessive writes while stepping quickly through the tour.
    if (typeof window !== 'undefined') {
      if (this.pendingStepSyncTimer) {
        window.clearTimeout(this.pendingStepSyncTimer);
      }
      this.pendingStepSyncTimer = window.setTimeout(() => {
        this.pendingStepSyncTimer = null;
        void this.persistToServer(accountKey, nextState);
      }, 1500);
    }
    return nextState;
  }

  public pauseTutorial(stepId?: string, keepalive = false): ProductTutorialState {
    const acc = authService.getCurrentAccount();
    const accountKey = getCanonicalAccountKey(acc);
    const current = this.readLocal(accountKey);
    if (current.status === 'completed') {
      return current;
    }
    this.setSessionDeferred(true, acc);
    if (typeof window !== 'undefined' && this.pendingStepSyncTimer) {
      window.clearTimeout(this.pendingStepSyncTimer);
      this.pendingStepSyncTimer = null;
    }
    const nowIso = new Date().toISOString();
    const nextState: ProductTutorialState = {
      status: 'in_progress',
      currentStepId: stepId || current.currentStepId,
      startedAt: current.startedAt || nowIso,
      updatedAt: nowIso,
      version: 1
    };
    this.writeLocal(accountKey, nextState);
    this.notify(nextState);
    void this.persistToServer(accountKey, nextState, keepalive);
    return nextState;
  }

  public async completeTutorial(): Promise<ProductTutorialState> {
    const acc = authService.getCurrentAccount();
    const accountKey = getCanonicalAccountKey(acc);
    const current = this.readLocal(accountKey);
    this.setSessionDeferred(false, acc);
    if (typeof window !== 'undefined' && this.pendingStepSyncTimer) {
      window.clearTimeout(this.pendingStepSyncTimer);
      this.pendingStepSyncTimer = null;
    }
    const nowIso = new Date().toISOString();
    const nextState: ProductTutorialState = {
      status: 'completed',
      startedAt: current.startedAt || nowIso,
      completedAt: current.completedAt || nowIso,
      updatedAt: nowIso,
      version: 1
    };
    this.writeLocal(accountKey, nextState);
    this.notify(nextState);
    await this.persistToServer(accountKey, nextState);
    return nextState;
  }
}

export const tutorialService = new TutorialService();
