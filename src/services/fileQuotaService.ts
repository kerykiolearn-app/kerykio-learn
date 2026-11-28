import { authService } from './authService.ts';

export interface FileQuotaState {
  limit: number;
  used: number;
  remaining: number;
  generatedFiles: Array<{
    fileId: string;
    type: 'pdf' | 'docx' | 'xlsx' | 'pptx' | string;
    title: string;
    timestamp: string;
  }>;
}

const DEFAULT_LIMIT = 5;
const GUEST_QUOTA_SESSION_STORAGE_KEY = 'kerykio_guest_quota_session_id';

class FileQuotaService {
  private inMemoryCache: Record<string, FileQuotaState> = {};
  private listeners: Array<(quota: FileQuotaState) => void> = [];
  private activeScopeKey: string = '';
  private fallbackGuestSessionId: string = `gs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  private operationQueue: Promise<any> = Promise.resolve();

  constructor() {
    this.activeScopeKey = this.getStorageKey();

    try {
      authService.subscribe(() => {
        const nextKey = this.getStorageKey();
        if (nextKey !== this.activeScopeKey) {
          this.activeScopeKey = nextKey;
          const current = this.getQuota();
          this.notify(current);
          if (typeof window !== 'undefined' && typeof fetch === 'function') {
            this.fetchQuota().catch(() => {});
          }
        }
      });

      if (typeof (authService as any).registerResetHandler === 'function') {
        (authService as any).registerResetHandler(() => {
          this.inMemoryCache = {};
          this.fallbackGuestSessionId = `gs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.removeItem(GUEST_QUOTA_SESSION_STORAGE_KEY);
            }
          } catch {}
          this.activeScopeKey = this.getStorageKey();
          this.notify(this.getQuota());
        });
      }
    } catch {}
  }

  private getOrCreateGuestSessionId(): string {
    const account = authService.getCurrentAccount();
    if (account && account.isGuest && account.id && account.id !== 'guest') {
      return account.id;
    }
    const devId = typeof authService.getDeviceId === 'function' ? authService.getDeviceId() : null;
    if (devId && devId.trim()) {
      return devId.trim();
    }
    try {
      if (typeof localStorage !== 'undefined') {
        const existing = localStorage.getItem(GUEST_QUOTA_SESSION_STORAGE_KEY);
        if (existing && existing.trim()) {
          return existing.trim();
        }
        const created = `gs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem(GUEST_QUOTA_SESSION_STORAGE_KEY, created);
        return created;
      }
    } catch {}
    return this.fallbackGuestSessionId;
  }

  private getStorageKey(): string {
    const account = authService.getCurrentAccount();
    if (!account || account.isGuest) {
      const guestScope = this.getOrCreateGuestSessionId();
      return `kerykio_guest_${guestScope}_file_quota`;
    }
    return `kerykio_user_${account.id}_file_quota`;
  }

  private getAuthHeaders(): Record<string, string> {
    const token = authService.getToken();
    const deviceId = typeof authService.getDeviceId === 'function' ? authService.getDeviceId() : null;
    const account = authService.getCurrentAccount();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (deviceId && deviceId.trim()) {
      headers['X-Kerykio-Device-Id'] = deviceId.trim();
    }
    if (!token || !account || account.isGuest) {
      headers['X-Guest-Session-Id'] = this.getOrCreateGuestSessionId();
    }
    return headers;
  }

  private normalizeQuotaState(rawData: any, fallback?: FileQuotaState): FileQuotaState {
    const limit = typeof rawData?.limit === 'number' && rawData.limit > 0 ? rawData.limit : DEFAULT_LIMIT;
    const generatedFiles = Array.isArray(rawData?.generatedFiles)
      ? rawData.generatedFiles
      : (fallback?.generatedFiles || []);
    const rawUsed = Array.isArray(rawData?.generatedFiles)
      ? rawData.generatedFiles.length
      : typeof rawData?.used === 'number'
      ? rawData.used
      : (fallback?.used || 0);
    const used = Math.min(limit, Math.max(0, rawUsed));
    return {
      limit,
      used,
      remaining: Math.max(0, limit - used),
      generatedFiles
    };
  }

  public getQuota(): FileQuotaState {
    const key = this.getStorageKey();

    try {
      const hasLocalStorage = typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function';
      if (hasLocalStorage) {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          const state = this.normalizeQuotaState(parsed);
          this.inMemoryCache[key] = state;
          return state;
        } else {
          // Jeśli klucz został usunięty z localStorage (np. wyczyszczenie cache lub reset danych), nie zwracaj starego inMemoryCache
          delete this.inMemoryCache[key];
        }
      } else if (this.inMemoryCache[key]) {
        return this.inMemoryCache[key];
      }
    } catch (e) {
      console.warn('Błąd odczytu limitu plików z pamięci lokalnej:', e);
    }

    if (this.inMemoryCache[key]) {
      return this.inMemoryCache[key];
    }

    const defaultState: FileQuotaState = {
      limit: DEFAULT_LIMIT,
      used: 0,
      remaining: DEFAULT_LIMIT,
      generatedFiles: []
    };
    this.inMemoryCache[key] = defaultState;
    return defaultState;
  }

  public async fetchQuota(): Promise<FileQuotaState> {
    const local = this.getQuota();
    try {
      if (typeof fetch !== 'function') return local;
      const headers = this.getAuthHeaders();
      const res = await fetch('/api/files/quota', {
        method: 'GET',
        headers
      });

      if (res && res.ok) {
        const data = await res.json();
        const state = this.normalizeQuotaState(data, local);
        this.saveLocally(state);
        return state;
      }
    } catch {
      // Offline / unit-test fallback: use local state
    }
    return local;
  }

  public canGenerate(): boolean {
    const q = this.getQuota();
    return q.remaining > 0;
  }

  public async recordSuccessfulGeneration(doc: {
    fileId?: string;
    type: 'pdf' | 'docx' | 'xlsx' | 'pptx' | string;
    title: string;
  }): Promise<{ success: boolean; quota: FileQuotaState; error?: string }> {
    const task = this.operationQueue.then(() => this.executeRecordSuccessfulGeneration(doc));
    this.operationQueue = task.catch(() => {});
    return task;
  }

  private async executeRecordSuccessfulGeneration(doc: {
    fileId?: string;
    type: 'pdf' | 'docx' | 'xlsx' | 'pptx' | string;
    title: string;
  }): Promise<{ success: boolean; quota: FileQuotaState; error?: string }> {
    const current = this.getQuota();
    const cleanId = (doc.fileId && doc.fileId.trim())
      ? doc.fileId.trim()
      : `file_${doc.type || 'pdf'}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    // Jeśli plik o tym samym stabilnym identyfikatorze został już zliczony, ponowne pobranie nie zużywa limitu
    const alreadyCounted = current.generatedFiles.some((f) => f.fileId === cleanId);
    if (alreadyCounted) {
      return { success: true, quota: current };
    }

    // Próba autorytatywnej weryfikacji i rejestracji na serwerze backendowym
    let serverReached = false;
    try {
      if (typeof fetch === 'function') {
        const headers = this.getAuthHeaders();
        const res = await fetch('/api/files/record-generation', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            fileId: cleanId,
            type: doc.type,
            title: doc.title || 'Dokument edukacyjny'
          })
        });

        if (res && typeof res.status === 'number') {
          serverReached = true;
          const data: any = await res.json().catch(() => ({}));

          if (res.status === 403 || data?.error === 'LIMIT_REACHED') {
            const rejectedQuota = data?.quota
              ? this.normalizeQuotaState(data.quota, current)
              : {
                  limit: current.limit,
                  used: current.limit,
                  remaining: 0,
                  generatedFiles: current.generatedFiles
                };
            this.saveLocally(rejectedQuota);
            return {
              success: false,
              quota: rejectedQuota,
              error: data?.message || 'Osiągnięto ścisły limit 5 wygenerowanych plików edukacyjnych.'
            };
          }

          if (!res.ok) {
            return {
              success: false,
              quota: current,
              error: data?.error || data?.message || 'Błąd serwera podczas weryfikacji limitu plików.'
            };
          }

          const approvedQuota = data?.quota
            ? this.normalizeQuotaState(data.quota, current)
            : this.buildIncrementedQuotaState(current, cleanId, doc);
          this.saveLocally(approvedQuota);
          return {
            success: true,
            quota: approvedQuota
          };
        }
      }
    } catch {
      // W trybie offline lub środowisku testowym Node (gdzie fetch('/api/...') rzuca ERR_INVALID_URL) stosujemy lokalną kontrolę
      serverReached = false;
    }

    if (!serverReached) {
      if (current.remaining <= 0 || current.used >= current.limit) {
        return {
          success: false,
          quota: current,
          error: 'Osiągnięto ścisły limit 5 wygenerowanych plików edukacyjnych.'
        };
      }

      const updatedState = this.buildIncrementedQuotaState(current, cleanId, doc);
      this.saveLocally(updatedState);
      return { success: true, quota: updatedState };
    }

    return {
      success: false,
      quota: current,
      error: 'Nie udało się zweryfikować limitu plików.'
    };
  }

  private buildIncrementedQuotaState(
    current: FileQuotaState,
    cleanId: string,
    doc: { type: string; title: string }
  ): FileQuotaState {
    const updatedFiles = [
      ...current.generatedFiles,
      {
        fileId: cleanId,
        type: doc.type,
        title: doc.title || 'Dokument edukacyjny',
        timestamp: new Date().toISOString()
      }
    ];
    const nextUsed = Math.min(current.limit, updatedFiles.length);
    return {
      limit: current.limit,
      used: nextUsed,
      remaining: Math.max(0, current.limit - nextUsed),
      generatedFiles: updatedFiles
    };
  }

  private saveLocally(state: FileQuotaState) {
    const key = this.getStorageKey();
    this.inMemoryCache[key] = state;
    try {
      if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
        localStorage.setItem(key, JSON.stringify(state));
      }
    } catch (e) {
      console.warn('Nie udało się zapisać limitu plików w localStorage:', e);
    }
    this.notify(state);
  }

  public clearLocalQuotaCache(): void {
    const key = this.getStorageKey();
    delete this.inMemoryCache[key];
    try {
      if (typeof localStorage !== 'undefined' && typeof localStorage.removeItem === 'function') {
        localStorage.removeItem(key);
      }
    } catch {}
    const fresh = this.getQuota();
    this.notify(fresh);
  }

  public subscribe(listener: (quota: FileQuotaState) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private notify(state: FileQuotaState) {
    this.listeners.forEach((l) => {
      try {
        l(state);
      } catch (e) {
        console.error('Error in file quota subscriber:', e);
      }
    });
  }

  public resetForTesting(): void {
    const key = this.getStorageKey();
    this.inMemoryCache = {};
    this.operationQueue = Promise.resolve();
    try {
      if (typeof localStorage !== 'undefined' && typeof localStorage.removeItem === 'function') {
        localStorage.removeItem(key);
      }
    } catch {}
    const defaultState: FileQuotaState = {
      limit: DEFAULT_LIMIT,
      used: 0,
      remaining: DEFAULT_LIMIT,
      generatedFiles: []
    };
    this.inMemoryCache[key] = defaultState;
    this.notify(defaultState);
  }
}

export const fileQuotaService = new FileQuotaService();
