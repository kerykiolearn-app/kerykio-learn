import type { MemoryCandidate, UserMemoryItem, UserMistakeItem, LearningGoal } from '../types/index.ts';
import { authService } from './authService.ts';
import { networkService } from './networkService.ts';
import {
  canPersistUserData,
  isNonPersonalizedMode,
  registerNonPersonalizedResetHandler
} from './modeIsolation.ts';
import { mergeCollectionById, mergeMistakes } from '../utils/accountSyncMerge.ts';
import { safeSetLocalStorageItem } from '../utils/storageQuota.ts';
import {
  detectMemoryCandidates,
  detectSensitiveMemoryContent,
  getMemoryDisplayContent,
  parseExplicitMemoryIntent,
  reconcileMemoryUpsert,
  searchMemories
} from '../utils/longTermMemoryEngine.ts';

const STORAGE_MEMORIES = 'kerykio_learn_memories_v2';
const STORAGE_MEMORY_ENABLED = 'kerykio_learn_memory_enabled';
const STORAGE_AUTOSAVE_ENABLED = 'kerykio_learn_memory_autosave';
const STORAGE_MISTAKES = 'kerykio_learn_mistakes_v2';
const STORAGE_GOALS = 'kerykio_learn_goals_v2';

export interface ParsedMemoryIntent {
  rawFact: string;
  cleanedFact: string;
  category: UserMemoryItem['category'];
  hasQuestion: boolean;
  questionText?: string;
}

export interface ParsedMemoryDeleteIntent {
  rawTarget: string;
  cleanedTarget: string;
  isClearAll: boolean;
  hasQuestion: boolean;
  questionText?: string;
}

export interface PendingMemoryOutboxEntry {
  opId: string;
  op: 'add' | 'update' | 'delete' | 'clear';
  itemId?: string;
  payload?: any;
  queuedAt: string;
  attempts: number;
}

function getSafeMemoryStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && (globalThis as any).localStorage) {
      return (globalThis as any).localStorage;
    }
  } catch {}
  return null;
}

class MemoryService {
  private memories: UserMemoryItem[] = [];
  private mistakes: UserMistakeItem[] = [];
  private goals: LearningGoal[] = [];
  private pendingCandidates: MemoryCandidate[] = [];
  private memoryEnabled: boolean = true;
  private autoSaveEnabled: boolean = true;
  private isLoaded: boolean = false;
  private listeners: Set<() => void> = new Set();
  private outboxRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private outboxFlushPromise: Promise<{ confirmed: boolean; flushedCount: number; remainingCount: number }> | null = null;

  constructor() {
    this.init();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', () => {
        void this.flushPendingMemoryOperations();
      });
    }
    registerNonPersonalizedResetHandler(() => {
      this.memories = [];
      this.mistakes = [];
      this.goals = [];
      this.pendingCandidates = [];
      this.clearMemoryOutboxRetryTimer();
      this.notify();
    });
    authService.registerResetHandler(() => {
      this.reset();
    });
    authService.subscribe((account) => {
      if (account && !account.isGuest && this.getPendingMemoryOutboxCount(account.id) > 0) {
        void this.flushPendingMemoryOperations();
      }
    });
  }

  public getStorageKey(type: 'memories' | 'mistakes' | 'goals'): string {
    try {
      const acc = authService.getCurrentAccount();
      if (acc && !acc.isGuest && acc.id) {
        return `kerykio_user_${acc.id}_${type}_v3`;
      }
    } catch {}
    return `kerykio_guest_${type}_v3`;
  }

  public reset() {
    this.memories = [];
    this.mistakes = [];
    this.goals = [];
    this.pendingCandidates = [];
    this.clearMemoryOutboxRetryTimer();
    const storage = getSafeMemoryStorage();
    if (storage) {
      try {
        storage.removeItem('kerykio_guest_memories_v3');
        storage.removeItem('kerykio_guest_mistakes_v3');
        storage.removeItem('kerykio_guest_goals_v3');
        storage.removeItem(STORAGE_MEMORIES);
        storage.removeItem(STORAGE_MISTAKES);
        storage.removeItem(STORAGE_GOALS);
      } catch {}
    }
    this.notify();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((l) => {
      try {
        l();
      } catch (err) {
        console.error('Error notifying memory listener:', err);
      }
    });
  }

  private getAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (isNonPersonalizedMode()) {
      headers['X-Kerykio-Transient'] = '1';
      return headers;
    }
    const token = authService.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  public reloadLocalForUser() {
    if (typeof window === 'undefined') return;
    if (isNonPersonalizedMode()) {
      this.memories = [];
      this.mistakes = [];
      this.goals = [];
      this.notify();
      return;
    }
    try {
      const keyMem = this.getStorageKey('memories');
      const savedMem = localStorage.getItem(keyMem) || localStorage.getItem(STORAGE_MEMORIES);
      this.memories = savedMem ? JSON.parse(savedMem) : [];
    } catch {
      this.memories = [];
    }

    try {
      const keyMis = this.getStorageKey('mistakes');
      const savedMistakes = localStorage.getItem(keyMis) || localStorage.getItem(STORAGE_MISTAKES);
      const parsed = savedMistakes ? JSON.parse(savedMistakes) : [];
      if (Array.isArray(parsed)) {
        const seen = new Set<string>();
        this.mistakes = parsed.filter((m) => {
          if (!m || !m.id || seen.has(m.id)) return false;
          seen.add(m.id);

          // Smart source healing: jeśli błąd pochodzi z quizu/fiszek/czatu/tutora a miał 'manual' lub undefined, przywróć właściwe źródło
          if (!m.source || m.source === 'manual') {
            const desc = (m.mistakeDescription || '').toLowerCase();
            const topic = (m.topic || '').toLowerCase();
            const subj = (m.subject || '').toLowerCase();

            if (desc.includes('pytaniu') || desc.includes('quiz') || topic.includes('quiz') || subj.includes('quiz')) {
              m.source = 'quiz';
            } else if (desc.includes('fiszka') || desc.includes('pojęciem') || subj.includes('fiszki') || topic.includes('fiszki')) {
              m.source = 'flashcards';
            } else if (desc.includes('błąd w czacie') || desc.includes('czatu') || topic.includes('czatu')) {
              m.source = 'chat';
            } else if (desc.includes('tutor') || topic.includes('tutor')) {
              m.source = 'tutor';
            }
          }

          return true;
        });
      } else {
        this.mistakes = [];
      }
    } catch {
      this.mistakes = [];
    }

    try {
      const keyGoals = this.getStorageKey('goals');
      const savedGoals = localStorage.getItem(keyGoals) || localStorage.getItem(STORAGE_GOALS);
      this.goals = savedGoals ? JSON.parse(savedGoals) : [];
    } catch {
      this.goals = [];
    }
    this.notify();
  }

  private init() {
    if (typeof window === 'undefined') return;

    // 1. Sprawdź czy pamięć jest włączona
    const enabledSaved = localStorage.getItem(STORAGE_MEMORY_ENABLED);
    this.memoryEnabled = enabledSaved !== null ? enabledSaved === 'true' : true;

    // 1b. Sprawdź automatyczny zapis (auto-save)
    const autoSaveSaved = localStorage.getItem(STORAGE_AUTOSAVE_ENABLED);
    this.autoSaveEnabled = autoSaveSaved !== null ? autoSaveSaved === 'true' : true;

    this.reloadLocalForUser();
    this.isLoaded = true;

    const acc = authService.getCurrentAccount();
    if (acc && !acc.isGuest) {
      this.syncFromBackend();
    }

    // Nasłuchuj zmian użytkownika, aby synchronizować izolowane dane
    authService.subscribe((account) => {
      this.reloadLocalForUser();
      if (account && !account.isGuest) {
        this.syncFromBackend();
      }
    });
  }

  /**
   * Synchronizacja z chmurą / backendem
   */
  public async syncFromBackend(): Promise<void> {
    if (isNonPersonalizedMode()) return;
    try {
      const res = await fetch('/api/memory', {
        headers: this.getAuthHeaders(),
        credentials: 'include'
      });
      if (res.ok) {
        const data = await res.json();
        let changed = false;
        if (Array.isArray(data.memories)) {
          // Nigdy nie nadpisuj niepustej pamięci lokalnej pustą odpowiedzią z nowego /api/memory;
          // scalaj przyrostowo bez generowania fałszywych tombstone usunięć.
          const merged = mergeCollectionById(data.memories, this.memories, {
            getId: (item) => String(item?.id || ''),
            preferIncoming: false
          });
          if (JSON.stringify(merged) !== JSON.stringify(this.memories)) {
            this.memories = merged;
            this.saveLocalMemories();
            changed = true;
          }
        }
        if (typeof data.enabled === 'boolean' && data.enabled !== this.memoryEnabled) {
          this.memoryEnabled = data.enabled;
          safeSetLocalStorageItem(STORAGE_MEMORY_ENABLED, String(this.memoryEnabled));
          changed = true;
        }
        if (typeof data.autoSaveEnabled === 'boolean' && data.autoSaveEnabled !== this.autoSaveEnabled) {
          this.autoSaveEnabled = data.autoSaveEnabled;
          safeSetLocalStorageItem(STORAGE_AUTOSAVE_ENABLED, String(this.autoSaveEnabled));
          changed = true;
        }
        if (Array.isArray(data.pendingCandidates)) {
          if (JSON.stringify(data.pendingCandidates) !== JSON.stringify(this.pendingCandidates)) {
            this.pendingCandidates = data.pendingCandidates;
            changed = true;
          }
        }
        if (changed) {
          this.notify();
        }
      }
    } catch {
      // Działa offline-fallback
    }
  }

  public isEnabled(): boolean {
    return this.memoryEnabled;
  }

  public setEnabled(enabled: boolean): void {
    if (isNonPersonalizedMode()) return;
    this.memoryEnabled = enabled;
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_MEMORY_ENABLED, String(enabled));
    }
    this.notify();
    fetch('/api/memory/toggle', {
      method: 'POST',
      headers: this.getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({ enabled })
    }).catch(() => {});
  }

  public isAutoSaveEnabled(): boolean {
    return this.autoSaveEnabled;
  }

  public setAutoSaveEnabled(enabled: boolean): void {
    if (isNonPersonalizedMode()) return;
    this.autoSaveEnabled = enabled;
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_AUTOSAVE_ENABLED, String(enabled));
    }
    this.notify();
    fetch('/api/memory/toggle', {
      method: 'POST',
      headers: this.getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({ autoSaveEnabled: enabled })
    }).catch(() => {});
  }

  public getMemories(): UserMemoryItem[] {
    if (isNonPersonalizedMode() || !this.memoryEnabled) return [];
    return [...this.memories];
  }

  public getPendingCandidates(): MemoryCandidate[] {
    if (isNonPersonalizedMode() || !this.memoryEnabled) return [];
    return [...this.pendingCandidates];
  }

  public isSensitiveMemoryContent(content: string): boolean {
    return detectSensitiveMemoryContent(content).sensitive;
  }

  public search(query: string, category: string = 'all'): UserMemoryItem[] {
    return searchMemories(this.getMemories(), query, { category });
  }

  public async confirmCandidate(id: string, overrideContent?: string): Promise<UserMemoryItem | null> {
    if (isNonPersonalizedMode()) return null;
    const cand = this.pendingCandidates.find((c) => c.id === id);
    if (!cand) return null;
    const content = (overrideContent || cand.content).trim();
    if (!content || detectSensitiveMemoryContent(content).sensitive) {
      return null;
    }

    this.pendingCandidates = this.pendingCandidates.filter((c) => c.id !== id);
    const saved = await this.addMemory(cand.category, content, 'user_specified', cand.importance, cand.origin);

    try {
      const res = await fetch(`/api/memory/candidates/${encodeURIComponent(id)}/confirm`, {
        method: 'POST',
        headers: this.getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify({ content, category: cand.category })
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.candidates)) this.pendingCandidates = data.candidates;
        if (Array.isArray(data.memories)) {
          this.memories = data.memories;
          this.saveLocalMemories();
        }
      }
    } catch {}

    this.notify();
    return saved;
  }

  public async dismissCandidate(id: string): Promise<void> {
    if (isNonPersonalizedMode()) return;
    this.pendingCandidates = this.pendingCandidates.filter((c) => c.id !== id);
    this.notify();

    try {
      await fetch(`/api/memory/candidates/${encodeURIComponent(id)}/dismiss`, {
        method: 'POST',
        headers: this.getAuthHeaders(),
        credentials: 'include'
      });
    } catch {}
  }

  public isChatMemory(item: UserMemoryItem): boolean {
    return item.origin === 'chat';
  }

  private getOutboxStorageKey(userId?: string): string | null {
    try {
      const acc = authService.getCurrentAccount();
      const uid = userId || acc?.id;
      if (!uid || (acc && acc.isGuest)) return null;
      return `kerykio_user_${uid}_memory_outbox_v1`;
    } catch {
      return null;
    }
  }

  private loadOutbox(userId?: string): PendingMemoryOutboxEntry[] {
    const key = this.getOutboxStorageKey(userId);
    const storage = getSafeMemoryStorage();
    if (!key || !storage) return [];
    try {
      const raw = storage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private saveOutbox(entries: PendingMemoryOutboxEntry[], userId?: string): void {
    const key = this.getOutboxStorageKey(userId);
    const storage = getSafeMemoryStorage();
    if (!key || !storage) return;
    try {
      if (entries.length === 0) {
        storage.removeItem(key);
      } else {
        safeSetLocalStorageItem(key, JSON.stringify(entries.slice(-150)));
      }
    } catch {}
  }

  private clearMemoryOutboxRetryTimer(): void {
    if (this.outboxRetryTimer !== null) {
      clearTimeout(this.outboxRetryTimer);
      this.outboxRetryTimer = null;
    }
  }

  private scheduleMemoryOutboxRetry(attempts: number): void {
    if (typeof setTimeout !== 'function' || this.outboxRetryTimer !== null) return;
    const delayMs = Math.min(60_000, 1000 * Math.pow(2, Math.min(attempts, 5)));
    this.outboxRetryTimer = setTimeout(() => {
      this.outboxRetryTimer = null;
      void this.flushPendingMemoryOperations();
    }, delayMs);
  }

  private enqueueOutboxOperation(entry: PendingMemoryOutboxEntry): void {
    const outbox = this.loadOutbox();
    const filtered = outbox.filter((existing) => existing.opId !== entry.opId);
    filtered.push(entry);
    this.saveOutbox(filtered);
    this.scheduleMemoryOutboxRetry(entry.attempts || 1);
  }

  public getPendingMemoryOutboxCount(userId?: string): number {
    if (isNonPersonalizedMode()) return 0;
    return this.loadOutbox(userId).length;
  }

  private isAuthenticatedRemoteSession(): boolean {
    if (typeof fetch !== 'function' || isNonPersonalizedMode() || !canPersistUserData()) return false;
    try {
      const acc = authService.getCurrentAccount();
      const token = authService.getToken();
      return Boolean(acc && !acc.isGuest && (token || acc.id));
    } catch {
      return false;
    }
  }

  public async flushPendingMemoryOperations(): Promise<{
    confirmed: boolean;
    flushedCount: number;
    remainingCount: number;
  }> {
    if (!this.isAuthenticatedRemoteSession()) {
      return { confirmed: false, flushedCount: 0, remainingCount: 0 };
    }
    const acc = authService.getCurrentAccount();
    if (!acc || acc.isGuest || !acc.id) {
      return { confirmed: false, flushedCount: 0, remainingCount: 0 };
    }
    if (this.outboxFlushPromise) {
      return this.outboxFlushPromise;
    }

    this.outboxFlushPromise = (async () => {
      this.clearMemoryOutboxRetryTimer();
      const pending = this.loadOutbox(acc.id);
      if (pending.length === 0) {
        return { confirmed: true, flushedCount: 0, remainingCount: 0 };
      }
      if (!networkService.isOnline()) {
        this.scheduleMemoryOutboxRetry(Math.max(1, ...pending.map((p) => p.attempts)));
        return { confirmed: false, flushedCount: 0, remainingCount: pending.length };
      }

      const remaining: PendingMemoryOutboxEntry[] = [];
      let flushedCount = 0;

      for (let i = 0; i < pending.length; i++) {
        const entry = pending[i];
        try {
          let res: Response;
          if (entry.op === 'add') {
            res = await fetch('/api/memory', {
              method: 'POST',
              headers: this.getAuthHeaders(),
              credentials: 'include',
              body: JSON.stringify(entry.payload)
            });
          } else if (entry.op === 'update' && entry.itemId) {
            res = await fetch(`/api/memory/${encodeURIComponent(entry.itemId)}`, {
              method: 'PUT',
              headers: this.getAuthHeaders(),
              credentials: 'include',
              body: JSON.stringify(entry.payload)
            });
          } else if (entry.op === 'delete' && entry.itemId) {
            res = await fetch(`/api/memory/${encodeURIComponent(entry.itemId)}`, {
              method: 'DELETE',
              headers: this.getAuthHeaders(),
              credentials: 'include'
            });
          } else if (entry.op === 'clear') {
            res = await fetch('/api/memory/clear', {
              method: 'POST',
              headers: this.getAuthHeaders(),
              credentials: 'include'
            });
          } else {
            continue;
          }

          if (res.status === 401 || res.status === 403) {
            remaining.push(...pending.slice(i));
            break;
          }

          let data: any = null;
          try {
            data = await res.json();
          } catch {}

          if (res.ok && (data?.confirmed === true || data?.persisted === true || data?.success === true)) {
            flushedCount += 1;
            if ((entry.op === 'add' || entry.op === 'update') && data?.item) {
              const targetId = entry.itemId || data.item.id;
              let updatedLocal = false;
              this.memories = this.memories.map((m) => {
                if (m.id === targetId || m.id === data.item.id) {
                  updatedLocal = true;
                  return { ...data.item, confirmedByBackend: true };
                }
                return m;
              });
              if (updatedLocal) {
                this.saveLocalMemories();
                this.notify();
              }
            }
          } else if (res.status >= 400 && res.status < 500 && res.status !== 429) {
            // Nie ponawiaj trwale odrzuconych operacji (np. 422 / 404)
            if (entry.op === 'add' && entry.itemId) {
              this.memories = this.memories.filter((m) => m.id !== entry.itemId);
              this.saveLocalMemories();
              this.notify();
            }
          } else {
            remaining.push({ ...entry, attempts: entry.attempts + 1 });
          }
        } catch {
          remaining.push({ ...entry, attempts: entry.attempts + 1 });
        }
      }

      this.saveOutbox(remaining, acc.id);
      if (remaining.length > 0) {
        this.scheduleMemoryOutboxRetry(Math.max(1, ...remaining.map((r) => r.attempts)));
      }
      return {
        confirmed: remaining.length === 0,
        flushedCount,
        remainingCount: remaining.length
      };
    })();

    try {
      return await this.outboxFlushPromise;
    } finally {
      this.outboxFlushPromise = null;
    }
  }

  public async addMemory(
    category: UserMemoryItem['category'],
    content: string,
    source: UserMemoryItem['source'] = 'user_specified',
    importance: UserMemoryItem['importance'] = 'medium',
    origin: UserMemoryItem['origin'] = 'manual',
    confidence?: number
  ): Promise<UserMemoryItem> {
    const cleanContent = content.trim();
    const newItem: UserMemoryItem = {
      id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      category,
      content: cleanContent,
      createdAt: new Date().toISOString(),
      source,
      importance,
      origin,
      ...(typeof confidence === 'number' ? { confidence } : {})
    };

    if (isNonPersonalizedMode() || !cleanContent || detectSensitiveMemoryContent(cleanContent).sensitive) {
      return { ...newItem, confirmedByBackend: false };
    }

    const reconciled = reconcileMemoryUpsert(this.memories, newItem, {
      allowSlotUpdate: source === 'user_specified'
    });

    const isRemote = this.isAuthenticatedRemoteSession();
    if (reconciled.action === 'unchanged') {
      if (!isRemote) {
        return reconciled.item;
      }
      if (reconciled.item.confirmedByBackend) {
        return reconciled.item;
      }
    }

    const itemBeforeConfirm: UserMemoryItem = {
      ...reconciled.item,
      ...(isRemote ? { confirmedByBackend: false } : {})
    };

    if (reconciled.action !== 'unchanged') {
      this.memories = reconciled.memories.map((m) =>
        m.id === itemBeforeConfirm.id ? itemBeforeConfirm : m
      );
      this.saveLocalMemories();
      this.notify();
    }

    if (!isRemote) {
      return reconciled.item;
    }

    if (!networkService.isOnline()) {
      this.enqueueOutboxOperation({
        opId: `mem-add:${itemBeforeConfirm.id}`,
        op: 'add',
        itemId: itemBeforeConfirm.id,
        payload: itemBeforeConfirm,
        queuedAt: new Date().toISOString(),
        attempts: 1
      });
      return itemBeforeConfirm;
    }

    try {
      const res = await fetch('/api/memory', {
        method: 'POST',
        headers: this.getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify(itemBeforeConfirm)
      });
      let data: any = null;
      try {
        data = await res.json();
      } catch {}

      if (res.status === 422) {
        this.memories = this.memories.filter((m) => m.id !== itemBeforeConfirm.id);
        this.saveLocalMemories();
        this.notify();
        return { ...itemBeforeConfirm, confirmedByBackend: false };
      }

      if (res.ok && (data?.confirmed === true || data?.persisted === true || data?.success === true)) {
        const canonicalItem: UserMemoryItem = {
          ...(data?.item || itemBeforeConfirm),
          confirmedByBackend: true
        };
        if (Array.isArray(data?.memories)) {
          this.memories = data.memories.map((m: UserMemoryItem) =>
            m.id === canonicalItem.id ? { ...m, confirmedByBackend: true } : m
          );
        } else {
          this.memories = this.memories.map((m) =>
            m.id === itemBeforeConfirm.id ? canonicalItem : m
          );
        }
        this.saveLocalMemories();
        this.notify();
        return canonicalItem;
      }

      if (res.status >= 500 || res.status === 429) {
        this.enqueueOutboxOperation({
          opId: `mem-add:${itemBeforeConfirm.id}`,
          op: 'add',
          itemId: itemBeforeConfirm.id,
          payload: itemBeforeConfirm,
          queuedAt: new Date().toISOString(),
          attempts: 1
        });
      }
      return { ...itemBeforeConfirm, confirmedByBackend: false };
    } catch {
      this.enqueueOutboxOperation({
        opId: `mem-add:${itemBeforeConfirm.id}`,
        op: 'add',
        itemId: itemBeforeConfirm.id,
        payload: itemBeforeConfirm,
        queuedAt: new Date().toISOString(),
        attempts: 1
      });
      return { ...itemBeforeConfirm, confirmedByBackend: false };
    }
  }

  public async updateMemory(
    id: string,
    content: string,
    category?: UserMemoryItem['category']
  ): Promise<UserMemoryItem | null> {
    if (isNonPersonalizedMode()) return null;
    const cleanContent = content.trim();
    if (!cleanContent || detectSensitiveMemoryContent(cleanContent).sensitive) {
      return null;
    }
    const idx = this.memories.findIndex((m) => m.id === id);
    if (idx === -1) return null;

    const prevItem = this.memories[idx];
    const isRemote = this.isAuthenticatedRemoteSession();
    const updated: UserMemoryItem = {
      ...prevItem,
      content: cleanContent,
      category: category || prevItem.category,
      updatedAt: new Date().toISOString(),
      ...(isRemote ? { confirmedByBackend: false } : {})
    };

    this.memories[idx] = updated;
    this.saveLocalMemories();
    this.notify();

    if (!isRemote) {
      return updated;
    }

    if (!networkService.isOnline()) {
      this.enqueueOutboxOperation({
        opId: `mem-put:${id}`,
        op: 'update',
        itemId: id,
        payload: updated,
        queuedAt: new Date().toISOString(),
        attempts: 1
      });
      return updated;
    }

    try {
      const res = await fetch(`/api/memory/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: this.getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify(updated)
      });
      let data: any = null;
      try {
        data = await res.json();
      } catch {}

      if (res.ok && (data?.confirmed === true || data?.persisted === true || data?.success === true)) {
        const confirmedItem: UserMemoryItem = {
          ...(data?.item || updated),
          confirmedByBackend: true
        };
        this.memories = this.memories.map((m) => (m.id === id ? confirmedItem : m));
        this.saveLocalMemories();
        this.notify();
        return confirmedItem;
      }

      if (res.status >= 500 || res.status === 429) {
        this.enqueueOutboxOperation({
          opId: `mem-put:${id}`,
          op: 'update',
          itemId: id,
          payload: updated,
          queuedAt: new Date().toISOString(),
          attempts: 1
        });
      }
      return updated;
    } catch {
      this.enqueueOutboxOperation({
        opId: `mem-put:${id}`,
        op: 'update',
        itemId: id,
        payload: updated,
        queuedAt: new Date().toISOString(),
        attempts: 1
      });
      return updated;
    }
  }

  public async deleteMemory(id: string): Promise<void> {
    if (isNonPersonalizedMode()) return;
    this.memories = this.memories.filter((m) => m.id !== id);
    this.saveLocalMemories();
    this.notify();

    if (!this.isAuthenticatedRemoteSession()) return;
    if (!networkService.isOnline()) {
      this.enqueueOutboxOperation({
        opId: `mem-del:${id}`,
        op: 'delete',
        itemId: id,
        queuedAt: new Date().toISOString(),
        attempts: 1
      });
      return;
    }

    try {
      const res = await fetch(`/api/memory/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: this.getAuthHeaders(),
        credentials: 'include'
      });
      if (!res.ok && (res.status >= 500 || res.status === 429)) {
        this.enqueueOutboxOperation({
          opId: `mem-del:${id}`,
          op: 'delete',
          itemId: id,
          queuedAt: new Date().toISOString(),
          attempts: 1
        });
      }
    } catch {
      this.enqueueOutboxOperation({
        opId: `mem-del:${id}`,
        op: 'delete',
        itemId: id,
        queuedAt: new Date().toISOString(),
        attempts: 1
      });
    }
  }

  public async clearAll(): Promise<void> {
    if (isNonPersonalizedMode()) return;
    this.memories = [];
    this.pendingCandidates = [];
    this.saveLocalMemories();
    this.notify();

    if (!this.isAuthenticatedRemoteSession()) return;
    try {
      const res = await fetch('/api/memory/clear', {
        method: 'POST',
        headers: this.getAuthHeaders(),
        credentials: 'include'
      });
      if (!res.ok && (res.status >= 500 || res.status === 429)) {
        this.enqueueOutboxOperation({
          opId: `mem-clear:${Date.now()}`,
          op: 'clear',
          queuedAt: new Date().toISOString(),
          attempts: 1
        });
      }
    } catch {
      this.enqueueOutboxOperation({
        opId: `mem-clear:${Date.now()}`,
        op: 'clear',
        queuedAt: new Date().toISOString(),
        attempts: 1
      });
    }
  }

  private saveLocalMemories() {
    if (typeof window !== 'undefined' && canPersistUserData()) {
      safeSetLocalStorageItem(this.getStorageKey('memories'), JSON.stringify(this.memories));
    }
  }

  // --- OBSŁUGA REJESTRU BŁĘDÓW ---

  public getMistakes(): UserMistakeItem[] {
    if (isNonPersonalizedMode()) return [];
    return [...this.mistakes];
  }

  public recordMistake(
    subject: string,
    topic: string,
    mistakeDescription: string,
    correction: string,
    source: UserMistakeItem['source'] = 'manual',
    metadata?: { conversationId?: string; messageId?: string; quizId?: string; flashcardId?: string }
  ): UserMistakeItem {
    if (isNonPersonalizedMode()) {
      return {
        id: `temp-mis-${Date.now()}`,
        subject: (subject || 'Ogólne').trim(),
        topic: (topic || '').trim() || 'Zagadnienie',
        mistakeDescription: (mistakeDescription || '').trim(),
        correction: (correction || '').trim(),
        frequency: 1,
        lastOccurred: new Date().toISOString(),
        resolved: false,
        source: source || 'manual'
      };
    }
    const cleanTopic = (topic || '').trim();
    const cleanDesc = (mistakeDescription || '').trim();

    let finalSource = source;
    if (!finalSource || finalSource === 'manual') {
      const descLower = cleanDesc.toLowerCase();
      const topicLower = cleanTopic.toLowerCase();
      const subjLower = (subject || '').toLowerCase();
      if (descLower.includes('pytaniu') || descLower.includes('quiz') || topicLower.includes('quiz')) {
        finalSource = 'quiz';
      } else if (descLower.includes('fiszka') || descLower.includes('pojęciem') || subjLower.includes('fiszki')) {
        finalSource = 'flashcards';
      } else if (descLower.includes('czacie') || topicLower.includes('czatu')) {
        finalSource = 'chat';
      } else if (descLower.includes('tutor') || topicLower.includes('tutor')) {
        finalSource = 'tutor';
      }
    }

    const existing = this.mistakes.find(
      (m) =>
        m.topic.toLowerCase() === cleanTopic.toLowerCase() &&
        m.mistakeDescription.toLowerCase() === cleanDesc.toLowerCase()
    );

    if (existing) {
      existing.frequency += 1;
      existing.lastOccurred = new Date().toISOString();
      existing.resolved = false;
      existing.resolvedAt = undefined;
      existing.resolvedReason = undefined;
      if (finalSource && finalSource !== 'manual') existing.source = finalSource;
      if (metadata?.conversationId) existing.conversationId = metadata.conversationId;
      if (metadata?.messageId) existing.messageId = metadata.messageId;
      if (metadata?.quizId) existing.quizId = metadata.quizId;
      if (metadata?.flashcardId) existing.flashcardId = metadata.flashcardId;
      this.mistakes = [...this.mistakes];
      this.saveLocalMistakes();
      this.notify();
      return existing;
    } else {
      const newMistake: UserMistakeItem = {
        id: `mis-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        subject: (subject || 'Ogólne').trim(),
        topic: cleanTopic || 'Zagadnienie',
        mistakeDescription: cleanDesc,
        correction: (correction || 'Zwrócić uwagę na regułę logiczną.').trim(),
        frequency: 1,
        lastOccurred: new Date().toISOString(),
        resolved: false,
        source: finalSource || 'manual',
        conversationId: metadata?.conversationId,
        messageId: metadata?.messageId,
        quizId: metadata?.quizId,
        flashcardId: metadata?.flashcardId
      };
      this.mistakes = [newMistake, ...this.mistakes];
      this.saveLocalMistakes();
      this.notify();
      return newMistake;
    }
  }

  public addMistake(
    subject: string,
    topic: string,
    mistakeDescription: string,
    correction: string,
    source: UserMistakeItem['source'] = 'manual'
  ): UserMistakeItem {
    return this.recordMistake(subject, topic, mistakeDescription, correction, source);
  }

  public resolveMistake(id: string, reason: string = 'Oznaczono ręcznie jako opanowany'): void {
    if (isNonPersonalizedMode()) return;
    this.mistakes = this.mistakes.map((m) =>
      m.id === id
        ? {
            ...m,
            resolved: true,
            resolvedAt: new Date().toISOString(),
            resolvedReason: reason
          }
        : m
    );
    this.saveLocalMistakes();
    this.notify();
  }

  public reopenMistake(id: string): void {
    if (isNonPersonalizedMode()) return;
    this.mistakes = this.mistakes.map((m) =>
      m.id === id
        ? {
            ...m,
            resolved: false,
            resolvedAt: undefined,
            resolvedReason: undefined
          }
        : m
    );
    this.saveLocalMistakes();
    this.notify();
  }

  public deleteMistake(id: string): void {
    if (isNonPersonalizedMode()) return;
    this.mistakes = this.mistakes.filter((m) => m.id !== id);
    this.saveLocalMistakes();
    this.notify();
  }

  public setMistakeInReviewQueue(id: string, inQueue: boolean = true): void {
    if (isNonPersonalizedMode()) return;
    this.mistakes = this.mistakes.map((m) =>
      m.id === id ? { ...m, reviewedInReviewQueue: inQueue } : m
    );
    this.saveLocalMistakes();
    this.notify();
  }

  /**
   * Automatyczne opanowywanie błędu w tle:
   * System AI w tle analizuje odpowiedzi użytkownika (w czacie, quizach, Tutor Maya).
   * Jeśli użytkownik prawidłowo odpowie na powiązane pytanie lub wyjaśni dany koncept/wzór,
   * status błędu automatycznie zmienia się na "opanowany" z powodem i datą.
   */
  public autoResolveMatchingMistake(
    subject: string,
    topicOrContext: string,
    reason: string = 'Automatycznie zweryfikowano poprawność odpowiedzi w aplikacji'
  ): UserMistakeItem | null {
    if (isNonPersonalizedMode()) return null;
    if (!topicOrContext || topicOrContext.trim().length < 3) return null;

    const textLower = topicOrContext.toLowerCase();
    const subjectLower = (subject || '').toLowerCase().trim();

    const candidate = this.mistakes.find((m) => {
      if (m.resolved) return false;

      const subMatch = !subjectLower || m.subject.toLowerCase().includes(subjectLower) || subjectLower.includes(m.subject.toLowerCase());
      if (!subMatch) return false;

      // 1. Dokładne lub frazowe dopasowanie opisu błędu
      const descLower = m.mistakeDescription.toLowerCase().trim();
      if (descLower.length > 5 && (textLower.includes(descLower) || descLower.includes(textLower))) {
        return true;
      }

      // 2. Dopasowanie słów kluczowych z opisu błędu (np. usunięcie prefiksów "Błąd w pytaniu:")
      const cleanDesc = descLower.replace(/^(błąd w pytaniu:|trudność z pojęciem:|błąd w czacie:)\s*/i, '');
      const descKeywords = cleanDesc.split(/\s+/).filter((w) => w.length > 3);
      const matchingKeywordsCount = descKeywords.filter((w) => textLower.includes(w)).length;

      if (descKeywords.length > 0) {
        if (descKeywords.length <= 2 && matchingKeywordsCount === descKeywords.length) return true;
        if (descKeywords.length > 2 && matchingKeywordsCount >= 2) return true;
      }

      // 3. Frazowe dopasowanie całego tematu
      const topicLower = m.topic.toLowerCase().trim();
      const hasTopicExact = topicLower.length > 4 && textLower.includes(topicLower);
      if (hasTopicExact && matchingKeywordsCount >= 1) {
        return true;
      }

      return false;
    });

    if (candidate) {
      candidate.resolved = true;
      candidate.resolvedAt = new Date().toISOString();
      candidate.resolvedReason = reason;
      this.mistakes = [...this.mistakes];
      this.saveLocalMistakes();
      this.notify();

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('kerykio_mistake_auto_resolved', {
            detail: {
              mistake: candidate,
              reason
            }
          })
        );
      }

      return candidate;
    }

    return null;
  }

  private saveLocalMistakes() {
    if (typeof window !== 'undefined' && canPersistUserData()) {
      safeSetLocalStorageItem(this.getStorageKey('mistakes'), JSON.stringify(this.mistakes));
    }
  }

  // --- OBSŁUGA CELÓW EDUKACYJNYCH ---

  public getGoals(): LearningGoal[] {
    if (isNonPersonalizedMode()) return [];
    return [...this.goals];
  }

  public addGoal(title: string, category: string, targetDate?: string): LearningGoal {
    const newGoal: LearningGoal = {
      id: `goal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim(),
      category: category.trim(),
      targetDate,
      progressPercent: 0,
      completed: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    if (isNonPersonalizedMode()) return newGoal;
    this.goals = [newGoal, ...this.goals];
    this.saveLocalGoals();
    return newGoal;
  }

  public saveGoal(goal: LearningGoal): void {
    if (isNonPersonalizedMode()) return;
    const idx = this.goals.findIndex((g) => g.id === goal.id);
    if (idx !== -1) {
      this.goals[idx] = goal;
    } else {
      this.goals = [goal, ...this.goals];
    }
    this.saveLocalGoals();
  }

  public deleteGoal(id: string): void {
    if (isNonPersonalizedMode()) return;
    this.goals = this.goals.filter((g) => g.id !== id);
    this.saveLocalGoals();
  }

  public toggleGoalCompleted(id: string): void {
    if (isNonPersonalizedMode()) return;
    this.goals = this.goals.map((g) =>
      g.id === id ? { ...g, completed: !g.completed, progressPercent: g.completed ? 0 : 100 } : g
    );
    this.saveLocalGoals();
  }

  public toggleGoal(id: string): void {
    this.toggleGoalCompleted(id);
  }

  public updateGoalProgress(id: string, progressPercent: number): void {
    if (isNonPersonalizedMode()) return;
    const clamped = Math.max(0, Math.min(100, progressPercent));
    this.goals = this.goals.map((g) =>
      g.id === id ? { ...g, progressPercent: clamped, completed: clamped === 100 } : g
    );
    this.saveLocalGoals();
  }

  private saveLocalGoals() {
    if (typeof window !== 'undefined' && canPersistUserData()) {
      safeSetLocalStorageItem(this.getStorageKey('goals'), JSON.stringify(this.goals));
    }
  }

  /**
   * Wykrywanie bezpośredniej lub naturalnej intencji użytkownika zapamiętania faktu (PL & EN)
   */
  public parseMemoryIntent(text: string): ParsedMemoryIntent | null {
    return parseExplicitMemoryIntent(text);
  }

  public async detectAndSaveMemoryIntent(text: string, origin: UserMemoryItem['origin'] = 'chat'): Promise<UserMemoryItem | null> {
    if (!this.memoryEnabled) return null;
    const parsed = this.parseMemoryIntent(text);
    if (!parsed) return null;
    return await this.addMemory(parsed.category, parsed.cleanedFact, 'user_specified', 'high', origin);
  }

  /**
   * Wykrywanie bezpośredniej intencji użytkownika "Usuń z pamięci, że..." lub "Zapomnij, że..."
   */
  public parseMemoryDeleteIntent(text: string): ParsedMemoryDeleteIntent | null {
    if (!text) return null;
    const trimmed = text.trim();

    // Sprawdzenie ogólnych poleceń czyszczenia całej pamięci
    if (
      /^(?:wyczy[sś][cć]\s+(?:ca[lł][aą]\s+)?pami[eę][cć]|usu[nń]\s+(?:ca[lł][aą]\s+)?pami[eę][cć]|zapomnij\s+wszystko|zresetuj\s+pami[eę][cć]|skasuj\s+(?:ca[lł][aą]\s+)?pami[eę][cć])$/i.test(
        trimmed
      )
    ) {
      return {
        rawTarget: 'wszystko',
        cleanedTarget: 'wszystko',
        isClearAll: true,
        hasQuestion: false
      };
    }

    // Wzorce:
    // usuń z pamięci, usun z pamieci, skasuj z pamięci, wykasuj z pamięci, wyczyść z pamięci, wymaż z pamięci
    // zapomnij że, zapomnij ze, zapomnij o tym że, zapomnij to, nie pamiętaj że, usuń informację że
    const triggerRegex =
      /^(?:usu[nń](?:\s+z\s+pami[eę]ci|\s+z\s+g[lł]owy|\s+informacj[eę]|\s+fakt|\s+wspomnienie)?|skasuj(?:\s+z\s+pami[eę]ci|\s+z\s+g[lł]owy)?|wykasuj(?:\s+z\s+pami[eę]ci)?|wyczy[sś][cć](?:\s+z\s+pami[eę]ci|\s+ca[lł][aą]\s+pami[eę][cć])?|wyma[zż](?:\s+z\s+pami[eę]ci)?|zapomnij(?:\s+o\s+tym|\s+o|\s+to|\s+wszystko)?|nie\s+pami[eę]taj(?:\s+ju[zż])?)(?:\s+prosz[eę])?(?:[:\s,]+(?:[zż]e|o\s+tym\s+[zż]e|o|to[:\s]*|i[zż])?[:\s,]*|[:\s,]+)\s*(.+)$/is;

    const triggerMatch = trimmed.match(triggerRegex);
    if (!triggerMatch) return null;

    const rawTarget = triggerMatch[1].trim();
    if (rawTarget.length < 2) return null;

    let cleanedTarget = rawTarget;
    let hasQuestion = false;
    let questionText: string | undefined = undefined;

    // Sprawdzenie czy w wiadomości znajduje się pytanie uzupełniające
    const qIndex = rawTarget.search(/[?]/);
    if (qIndex !== -1) {
      hasQuestion = true;
      const sentences = rawTarget.split(/(?<=[.!?])\s+/);
      const targetParts: string[] = [];
      const questionParts: string[] = [];

      for (const s of sentences) {
        if (
          s.includes('?') ||
          /^(?:czy|jak|kiedy|gdzie|ile|dlaczego|co|który|w jaki sposób|czy warto)/i.test(s.trim())
        ) {
          questionParts.push(s.trim());
        } else {
          targetParts.push(s.trim());
        }
      }

      if (targetParts.length > 0) {
        cleanedTarget = targetParts.join(' ').replace(/[.]+$/, '').trim();
        questionText = questionParts.join(' ').trim();
      } else {
        cleanedTarget = rawTarget.replace(/[?]+$/, '').trim();
        questionText = rawTarget.trim();
      }
    } else {
      cleanedTarget = cleanedTarget.replace(/[.]+$/, '').trim();
    }

    if (!cleanedTarget) {
      cleanedTarget = rawTarget;
    }

    const isClearAll =
      /^(?:wszystko|ca[lł][aą]\s+pami[eę][cć]|ca[lł]e|kompletnie\s+wszystko|wszystkie\s+fakty|ca[lł]y\s+rejestr)$/i.test(
        cleanedTarget.toLowerCase().trim()
      );

    return {
      rawTarget,
      cleanedTarget,
      isClearAll,
      hasQuestion,
      questionText
    };
  }

  /**
   * Usuwa z pamięci fakty pasujące do podanego tematu/treści i synchronizuje zmiany.
   * Domyślnie z poziomu czatu (onlyChatOrigin !== false) usuwa WYŁĄCZNIE wpisy utworzone przez czat (origin === 'chat').
   */
  public async deleteMatchingMemories(
    target: string,
    options?: { onlyChatOrigin?: boolean }
  ): Promise<{ deletedItems: UserMemoryItem[]; blockedNonChatItems: UserMemoryItem[]; isClearAll: boolean }> {
    const trimmed = target.trim();
    const lowerTarget = trimmed.toLowerCase();
    const onlyChat = options?.onlyChatOrigin !== false;

    // Sprawdzenie czy użytkownik chce usunąć wszystko
    const isAll =
      /^(?:wszystko|ca[lł][aą]\s+pami[eę][cć]|ca[lł]e|kompletnie\s+wszystko|wszystkie\s+fakty|ca[lł]y\s+rejestr)$/i.test(
        lowerTarget
      );
    if (isAll) {
      if (onlyChat) {
        const chatMemories = this.memories.filter((m) => this.isChatMemory(m));
        const nonChatMemories = this.memories.filter((m) => !this.isChatMemory(m));
        if (chatMemories.length > 0) {
          for (const item of chatMemories) {
            await this.deleteMemory(item.id);
          }
        }
        return { deletedItems: chatMemories, blockedNonChatItems: nonChatMemories, isClearAll: true };
      } else {
        const allMemories = [...this.memories];
        await this.clearAll();
        return { deletedItems: allMemories, blockedNonChatItems: [], isClearAll: true };
      }
    }

    const normalize = (s: string) =>
      s
        .toLowerCase()
        .replace(/[.,/#!$%^&*;:{}=\-_`~()?"'„”]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const normTarget = normalize(trimmed);
    const targetTokens = normTarget
      .split(' ')
      .map((t) => t.trim())
      .filter(
        (t) =>
          t.length >= 3 &&
          !['jestem', 'mam', 'się', 'sie', 'nie', 'oraz', 'jako', 'moje', 'moim', 'mnie', 'będę', 'bende'].includes(
            t
          )
      );

    const matchedMemories: UserMemoryItem[] = [];

    for (const m of this.memories) {
      const normContent = normalize(m.content);

      // 1. Dokładne dopasowanie lub zawieranie całego ciągu
      if (
        normContent === normTarget ||
        normContent.includes(normTarget) ||
        normTarget.includes(normContent)
      ) {
        matchedMemories.push(m);
        continue;
      }

      // 2. Dopasowanie po kluczowych tokenach (np. "biologii", "matura", "python")
      if (targetTokens.length > 0) {
        const matchCount = targetTokens.filter((token) => normContent.includes(token)).length;
        if (
          matchCount >= Math.min(2, targetTokens.length) ||
          (targetTokens.length === 1 && matchCount === 1)
        ) {
          matchedMemories.push(m);
          continue;
        }
      }
    }

    const toDelete: UserMemoryItem[] = [];
    const blockedNonChat: UserMemoryItem[] = [];

    for (const m of matchedMemories) {
      if (onlyChat && !this.isChatMemory(m)) {
        blockedNonChat.push(m);
      } else {
        toDelete.push(m);
      }
    }

    // Realne usunięcie znalezionych elementów z czatu
    if (toDelete.length > 0) {
      for (const item of toDelete) {
        await this.deleteMemory(item.id);
      }
    }

    return { deletedItems: toDelete, blockedNonChatItems: blockedNonChat, isClearAll: false };
  }

  public async detectAndDeleteMemoryIntent(
    text: string,
    options?: { onlyChatOrigin?: boolean }
  ): Promise<{ deletedCount: number; deletedFact: string; blockedCount: number; isClearAll: boolean } | null> {
    const parsed = this.parseMemoryDeleteIntent(text);
    if (!parsed) return null;
    const result = await this.deleteMatchingMemories(parsed.cleanedTarget, options);
    return {
      deletedCount: result.deletedItems.length,
      deletedFact: parsed.cleanedTarget,
      blockedCount: result.blockedNonChatItems.length,
      isClearAll: result.isClearAll
    };
  }

  public getAllMemoriesForSync(): UserMemoryItem[] {
    if (isNonPersonalizedMode()) return [];
    return [...this.memories];
  }

  public getAllMistakesForSync(): UserMistakeItem[] {
    if (isNonPersonalizedMode()) return [];
    return [...this.mistakes];
  }

  public getMemorySettingsForSync(): { enabled: boolean; autoSaveEnabled: boolean } {
    return {
      enabled: this.memoryEnabled,
      autoSaveEnabled: this.autoSaveEnabled
    };
  }

  public mergeRemoteMemoryState(
    payload: {
      memories?: UserMemoryItem[];
      mistakes?: UserMistakeItem[];
      memorySettings?: { enabled?: boolean; autoSaveEnabled?: boolean };
    },
    options?: {
      deletedMemoryIds?: Iterable<string>;
      deletedMistakeIds?: Iterable<string>;
      preferServerOnConflict?: boolean;
    }
  ): boolean {
    if (isNonPersonalizedMode()) return false;
    let changed = false;

    if (Array.isArray(payload.memories) || options?.deletedMemoryIds) {
      const mergedMem = mergeCollectionById(payload.memories || [], this.memories, {
        deletedIds: options?.deletedMemoryIds,
        preferIncoming: options?.preferServerOnConflict
      }) as UserMemoryItem[];
      if (JSON.stringify(mergedMem) !== JSON.stringify(this.memories)) {
        this.memories = mergedMem;
        this.saveLocalMemories();
        changed = true;
      }
    }

    if (Array.isArray(payload.mistakes) || options?.deletedMistakeIds) {
      const mergedMistakes = mergeMistakes(payload.mistakes || [], this.mistakes, {
        deletedIds: options?.deletedMistakeIds,
        preferIncoming: options?.preferServerOnConflict
      }) as UserMistakeItem[];
      if (JSON.stringify(mergedMistakes) !== JSON.stringify(this.mistakes)) {
        this.mistakes = mergedMistakes;
        this.saveLocalMistakes();
        changed = true;
      }
    }

    if (payload.memorySettings && typeof payload.memorySettings === 'object') {
      const nextEnabled =
        typeof payload.memorySettings.enabled === 'boolean' ? payload.memorySettings.enabled : this.memoryEnabled;
      const nextAuto =
        typeof payload.memorySettings.autoSaveEnabled === 'boolean'
          ? payload.memorySettings.autoSaveEnabled
          : this.autoSaveEnabled;
      if (nextEnabled !== this.memoryEnabled || nextAuto !== this.autoSaveEnabled) {
        this.memoryEnabled = nextEnabled;
        this.autoSaveEnabled = nextAuto;
        if (typeof localStorage !== 'undefined') {
          try {
            localStorage.setItem(STORAGE_MEMORY_ENABLED, String(this.memoryEnabled));
            localStorage.setItem(STORAGE_AUTOSAVE_ENABLED, String(this.autoSaveEnabled));
          } catch {}
        }
        changed = true;
      }
    }

    if (changed) {
      this.notify();
    }
    return changed;
  }

  /**
   * Automatyczna analiza i wychwytywanie trwałych, bezpiecznych faktów o użytkowniku
   * z filtrowaniem treści wrażliwych, tymczasowych i hipotetycznych.
   */
  public async autoExtractInsight(
    userMessage: string,
    _assistantReply?: string,
    origin: 'chat' | 'tutor' = 'chat'
  ): Promise<void> {
    if (isNonPersonalizedMode() || !this.memoryEnabled || !this.autoSaveEnabled) return;

    const candidates = detectMemoryCandidates(userMessage, { origin });
    for (const cand of candidates) {
      if (cand.disposition === 'rejected') continue;
      if (cand.disposition === 'explicit_save' || cand.disposition === 'auto_save') {
        await this.addMemory(cand.category, cand.content, cand.source, cand.importance, cand.origin, cand.confidence);
      } else if (cand.disposition === 'needs_confirmation') {
        const exists = this.pendingCandidates.some(
          (p) => getMemoryDisplayContent(p).toLowerCase() === cand.content.toLowerCase()
        );
        if (!exists) {
          this.pendingCandidates = [cand, ...this.pendingCandidates].slice(0, 20);
          this.notify();
        }
      }
    }
  }
}

export const memoryService = new MemoryService();
