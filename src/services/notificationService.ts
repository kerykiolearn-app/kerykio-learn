import type { NotificationSettings, UserStatistics, LearningGoal } from '../types/index.ts';
import { authService } from './authService.ts';
import {
  canPersistUserData,
  isNonPersonalizedMode,
  registerNonPersonalizedResetHandler
} from './modeIsolation.ts';
import { mergeNotifications } from '../utils/accountSyncMerge.ts';

export type InAppNotificationItem = {
  id: string;
  title: string;
  body: string;
  type: 'reminder' | 'streak' | 'goal' | 'achievement' | 'info';
  timestamp: string;
  read: boolean;
};

type NotificationListener = (notification: InAppNotificationItem) => void;

class NotificationService {
  private inAppNotifications: InAppNotificationItem[] = [];
  private listeners: Set<NotificationListener> = new Set();
  private stateListeners: Set<() => void> = new Set();
  private sentAlertKeys: Set<string> = new Set();
  private intervalId: any = null;

  constructor() {
    this.init();
    authService.registerResetHandler(() => {
      this.init();
    });
    registerNonPersonalizedResetHandler(() => {
      this.inAppNotifications = [];
      this.sentAlertKeys.clear();
    });
    authService.subscribe(() => {
      this.init();
    });
  }

  private getNotificationsStorageKey(): string {
    const acc = authService.getCurrentAccount();
    if (acc && !acc.isGuest && acc.id) {
      return `kerykio_user_${acc.id}_notifications_v3`;
    }
    return 'kerykio_guest_notifications_v3';
  }

  private getSentAlertsStorageKey(): string {
    const acc = authService.getCurrentAccount();
    if (acc && !acc.isGuest && acc.id) {
      return `kerykio_user_${acc.id}_sent_alerts_v3`;
    }
    return 'kerykio_guest_sent_alerts_v3';
  }

  private init() {
    if (typeof window === 'undefined') return;
    if (isNonPersonalizedMode() || !canPersistUserData()) {
      this.inAppNotifications = [];
      this.sentAlertKeys.clear();
      return;
    }
    try {
      const saved = localStorage.getItem(this.getNotificationsStorageKey());
      this.inAppNotifications = saved ? JSON.parse(saved) : [];
      const sentSaved = sessionStorage.getItem(this.getSentAlertsStorageKey());
      this.sentAlertKeys = sentSaved ? new Set(JSON.parse(sentSaved)) : new Set();
    } catch (e) {
      this.inAppNotifications = [];
      this.sentAlertKeys = new Set();
      console.warn('Błąd inicjalizacji NotificationService:', e);
    }
  }

  public subscribe(listener: NotificationListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public subscribeState(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  private persist() {
    if (typeof window === 'undefined') return;
    if (!canPersistUserData()) return;
    try {
      localStorage.setItem(this.getNotificationsStorageKey(), JSON.stringify(this.inAppNotifications.slice(0, 50)));
      sessionStorage.setItem(this.getSentAlertsStorageKey(), JSON.stringify(Array.from(this.sentAlertKeys)));
    } catch {}
    this.stateListeners.forEach((fn) => {
      try { fn(); } catch {}
    });
  }

  /**
   * Sprawdzenie aktualnego statusu uprawnień Web Notifications API
   */
  public getPermissionStatus(): NotificationPermission | 'unsupported' {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return Notification.permission;
  }

  /**
   * Żądanie uprawnień do powiadomień systemowych przeglądarki
   */
  public async requestPermission(): Promise<NotificationPermission | 'unsupported'> {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    try {
      const result = await Notification.requestPermission();
      return result;
    } catch (e) {
      console.warn('Błąd podczas żądania zgody na powiadomienia:', e);
      return 'denied';
    }
  }

  /**
   * Wysłanie powiadomienia: systemowego (jeśli zezwolono) oraz centrum w aplikacji
   */
  public notify(options: {
    title: string;
    body: string;
    type?: InAppNotificationItem['type'];
    tag?: string;
    icon?: string;
  }) {
    const item: InAppNotificationItem = {
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: options.title,
      body: options.body,
      type: options.type || 'reminder',
      timestamp: new Date().toISOString(),
      read: false
    };

    // 1. Zapis do centrum w aplikacji
    this.inAppNotifications.unshift(item);
    if (this.inAppNotifications.length > 50) {
      this.inAppNotifications = this.inAppNotifications.slice(0, 50);
    }
    this.persist();

    // Powiadomienie zarejestrowanych słuchaczy (np. Toast)
    this.listeners.forEach((fn) => {
      try {
        fn(item);
      } catch (e) {
        console.error('Błąd listenera powiadomień:', e);
      }
    });

    // 2. Wysłanie powiadomienia systemowego przez Web Notifications API
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'granted') {
        try {
          const sysNotif = new Notification(options.title, {
            body: options.body,
            icon: options.icon || '/favicon.ico',
            tag: options.tag || 'kerykio-learn-alert'
          });
          sysNotif.onclick = () => {
            window.focus();
            sysNotif.close();
          };
        } catch (e) {
          console.warn('Błąd wyświetlania powiadomienia systemowego:', e);
        }
      }
    }
  }

  /**
   * Sprawdzenie alertu zagrożonej serii (streak) — wyłączone zgodnie z wytycznymi (brak powiadomień o passie)
   */
  public checkStreakProtection(_stats: UserStatistics) {
    return;
  }

  /**
   * Sprawdzenie zbliżających się terminów celów (deadlines)
   */
  public checkGoalDeadlines(goals: LearningGoal[]) {
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];

    goals.forEach((goal) => {
      if (!goal.targetDate || goal.completed || goal.progressPercent >= 100) return;

      const target = new Date(goal.targetDate);
      const diffMs = target.getTime() - today.getTime();
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

      if (diffDays >= 0 && diffDays <= 2) {
        const alertKey = `goal-${goal.id}-${todayStr}`;
        if (!this.sentAlertKeys.has(alertKey)) {
          this.sentAlertKeys.add(alertKey);
          this.persist();

          const daysText = diffDays === 0 ? 'dzisiaj' : diffDays === 1 ? 'jutro' : 'za 2 dni';
          this.notify({
            title: `🎯 Zbliża się termin celu: ${goal.title}`,
            body: `Termin upływa ${daysText}. Obecny postęp: ${Math.round(goal.progressPercent)}%. Warto powtórzyć kluczowe zagadnienia!`,
            type: 'goal',
            tag: `goal-deadline-${goal.id}`
          });
        }
      }
    });
  }

  /**
   * Sprawdzenie codziennego przypomnienia o nauce
   */
  public checkDailyReminder(settings?: NotificationSettings, todayMinutes: number = 0) {
    if (isNonPersonalizedMode()) return;
    if (!settings || !settings.learningReminders) return;

    const todayStr = new Date().toISOString().split('T')[0];
    const alertKey = `daily-${todayStr}`;
    if (this.sentAlertKeys.has(alertKey)) return;

    const now = new Date();
    const currentHour = now.getHours();
    const currentMin = now.getMinutes();

    let shouldTrigger = false;
    if (settings.reminderTime) {
      const [h, m] = settings.reminderTime.split(':').map(Number);
      if (Number.isFinite(h) && Number.isFinite(m)) {
        const currentTotalMin = currentHour * 60 + currentMin;
        const targetTotalMin = h * 60 + m;
        const diff = Math.abs(currentTotalMin - targetTotalMin);
        if (diff <= 15 || diff >= 24 * 60 - 15) {
          shouldTrigger = true;
        }
      }
    } else if (currentHour >= 17 && currentHour <= 20) {
      // Domyślna pora popołudniowa
      shouldTrigger = true;
    }

    if (shouldTrigger && todayMinutes === 0) {
      this.sentAlertKeys.add(alertKey);
      this.persist();

      this.notify({
        title: '📚 Czas na Twoją codzienną sesję w Kerykio Learn',
        body: 'Twój asystent i Tutor Maya czekają. Kilka minut systematycznej nauki przynosi najlepsze efekty!',
        type: 'reminder',
        tag: 'daily-reminder'
      });
    }
  }

  public getInAppNotifications(): InAppNotificationItem[] {
    return [...this.inAppNotifications];
  }

  public markAsRead(id: string) {
    const item = this.inAppNotifications.find((n) => n.id === id);
    if (item) {
      item.read = true;
      this.persist();
    }
  }

  public clearAll() {
    this.inAppNotifications = [];
    this.persist();
  }

  public mergeRemoteNotifications(
    remoteItems: InAppNotificationItem[],
    options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean }
  ): boolean {
    if (isNonPersonalizedMode() || (!Array.isArray(remoteItems) && !options?.deletedIds)) return false;
    const merged = mergeNotifications(remoteItems || [], this.inAppNotifications, {
      deletedIds: options?.deletedIds,
      preferIncoming: options?.preferServerOnConflict
    }) as InAppNotificationItem[];
    if (JSON.stringify(merged) === JSON.stringify(this.inAppNotifications)) return false;
    this.inAppNotifications = merged;
    this.persist();
    return true;
  }
}

export const notificationService = new NotificationService();
