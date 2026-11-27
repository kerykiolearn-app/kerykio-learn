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

class FileQuotaService {
  private inMemoryCache: Record<string, FileQuotaState> = {};
  private listeners: Array<(quota: FileQuotaState) => void> = [];

  private getStorageKey(): string {
    const account = authService.getCurrentAccount();
    if (!account || account.isGuest) {
      return 'kerykio_guest_file_quota';
    }
    return `kerykio_user_${account.id}_file_quota`;
  }

  private getAuthHeaders(): Record<string, string> {
    const token = authService.getToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  public getQuota(): FileQuotaState {
    const key = this.getStorageKey();
    if (this.inMemoryCache[key]) {
      return this.inMemoryCache[key];
    }

    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        const limit = typeof parsed.limit === 'number' ? parsed.limit : DEFAULT_LIMIT;
        const used = Math.min(limit, Math.max(0, Array.isArray(parsed.generatedFiles) ? parsed.generatedFiles.length : (parsed.used || 0)));
        const state: FileQuotaState = {
          limit,
          used,
          remaining: Math.max(0, limit - used),
          generatedFiles: Array.isArray(parsed.generatedFiles) ? parsed.generatedFiles : []
        };
        this.inMemoryCache[key] = state;
        return state;
      }
    } catch (e) {
      console.warn('Błąd odczytu limitu plików z pamięci lokalnej:', e);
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
      const headers = this.getAuthHeaders();
      const res = await fetch('/api/files/quota', {
        method: 'GET',
        headers
      });

      if (res.ok) {
        const data = await res.json();
        const limit = typeof data.limit === 'number' ? data.limit : DEFAULT_LIMIT;
        const used = typeof data.used === 'number' ? data.used : local.used;
        const state: FileQuotaState = {
          limit,
          used: Math.min(limit, Math.max(0, used)),
          remaining: Math.max(0, limit - used),
          generatedFiles: Array.isArray(data.generatedFiles) ? data.generatedFiles : local.generatedFiles
        };
        this.saveLocally(state);
        return state;
      }
    } catch (err) {
      // Offline fallback: use local state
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
    const current = this.getQuota();
    const cleanId = doc.fileId || `file_${doc.type}_${Date.now()}`;

    // Jeśli plik o tym samym identyfikatorze już został wcześniej zliczony, nie dublujemy pobrania
    const alreadyCounted = current.generatedFiles.some((f) => f.fileId === cleanId);
    if (alreadyCounted) {
      return { success: true, quota: current };
    }

    if (current.remaining <= 0 || current.used >= current.limit) {
      return {
        success: false,
        quota: current,
        error: 'Osiągnięto ścisły limit 5 wygenerowanych plików edukacyjnych.'
      };
    }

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
    const updatedState: FileQuotaState = {
      limit: current.limit,
      used: nextUsed,
      remaining: Math.max(0, current.limit - nextUsed),
      generatedFiles: updatedFiles
    };

    // Zapis lokalny
    this.saveLocally(updatedState);

    // Próba synchronizacji z serwerem backendowym
    try {
      const headers = this.getAuthHeaders();
      await fetch('/api/files/record-generation', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fileId: cleanId,
          type: doc.type,
          title: doc.title
        })
      });
    } catch (e) {
      // Zapis lokalny jest nadrzędny w trybie offline
    }

    return { success: true, quota: updatedState };
  }

  private saveLocally(state: FileQuotaState) {
    const key = this.getStorageKey();
    this.inMemoryCache[key] = state;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, JSON.stringify(state));
      }
    } catch (e) {
      console.warn('Nie udało się zapisać limitu plików w localStorage:', e);
    }
    this.notify(state);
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
    delete this.inMemoryCache[key];
    try {
      if (typeof localStorage !== 'undefined') {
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
