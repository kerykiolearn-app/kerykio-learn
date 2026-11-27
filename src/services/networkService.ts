// Network connectivity management for Online-First Kerykio Learn architecture
export type NetworkStatusListener = (isOnline: boolean) => void;

class NetworkService {
  private isOnlineStatus: boolean = true;
  private listeners: NetworkStatusListener[] = [];

  constructor() {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this.isOnlineStatus = typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true;

      window.addEventListener('online', () => {
        this.isOnlineStatus = true;
        this.notifyListeners(true);
      });

      window.addEventListener('offline', () => {
        this.isOnlineStatus = false;
        this.notifyListeners(false);
      });
    }
  }

  public isOnline(): boolean {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return navigator.onLine;
    }
    return this.isOnlineStatus;
  }

  public subscribe(listener: NetworkStatusListener): () => void {
    this.listeners.push(listener);
    listener(this.isOnline());
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private notifyListeners(isOnline: boolean) {
    this.listeners.forEach(listener => {
      try {
        listener(isOnline);
      } catch (err) {
        console.error(err);
      }
    });
  }

  public assertOnline(): void {
    if (!this.isOnline()) {
      throw new Error(
        'Brak połączenia z internetem. Kerykio Learn wymaga aktywnego połączenia sieciowego do generowania odpowiedzi AI.'
      );
    }
  }
}

export const networkService = new NetworkService();
