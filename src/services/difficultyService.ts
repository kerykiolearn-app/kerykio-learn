import { authService } from './authService.ts';
import {
  canPersistUserData,
  isNonPersonalizedMode,
  registerNonPersonalizedResetHandler
} from './modeIsolation.ts';
import { mergeDifficultyRecords } from '../utils/accountSyncMerge.ts';

export interface TopicDifficultyRecord {
  subject: string;
  topic: string;
  mistakeCount: number;
  explanationRequestsCount: number;
  quizAttemptsCount: number;
  quizAverageScore: number;
  flashcardStrugglesCount: number;
  masterySignalsCount?: number;
  isStruggling: boolean;
  currentDifficultyModifier: 'easier' | 'standard' | 'harder';
  lastActivityDate: string;
  specificConceptsStruggled: string[];
  recommendedAction?: string;
}

const STORAGE_DIFFICULTY_KEY = 'kerykio_learn_difficulty_profile_v1';

type DifficultyListener = () => void;

class DifficultyService {
  private records: Record<string, TopicDifficultyRecord> = {};
  private listeners: Set<DifficultyListener> = new Set();

  constructor() {
    this.init();
    authService.registerResetHandler(() => {
      this.reset();
    });
    registerNonPersonalizedResetHandler(() => {
      this.records = {};
      this.notifyListenersOnly();
    });
    authService.subscribe((account) => {
      this.reloadForUser(account && !account.isGuest ? account.id : undefined);
    });
  }

  public getStorageKey(): string {
    try {
      const acc = authService.getCurrentAccount();
      if (acc && !acc.isGuest && acc.id) {
        return `kerykio_user_${acc.id}_difficulty_v2`;
      }
    } catch {}
    return 'kerykio_guest_difficulty_v2';
  }

  private init() {
    this.reloadForUser();
  }

  public reloadForUser(userId?: string) {
    if (isNonPersonalizedMode()) {
      this.records = {};
      this.notifyListenersOnly();
      return;
    }
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) return;
    try {
      const storage = (globalThis as any).localStorage;
      const key = userId ? `kerykio_user_${userId}_difficulty_v2` : this.getStorageKey();
      const saved = storage ? storage.getItem(key) : null;
      if (saved) {
        this.records = JSON.parse(saved);
      } else {
        const legacy = storage ? storage.getItem(STORAGE_DIFFICULTY_KEY) : null;
        if (legacy && (!userId || key === 'kerykio_guest_difficulty_v2')) {
          this.records = JSON.parse(legacy);
        } else {
          this.records = {};
        }
      }
    } catch (e) {
      console.warn('Błąd wczytywania profilu trudności:', e);
      this.records = {};
    }
    this.listeners.forEach((fn) => {
      try { fn(); } catch {}
    });
  }

  public reset() {
    this.records = {};
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      try {
        const storage = (globalThis as any).localStorage;
        if (storage) {
          storage.removeItem('kerykio_guest_difficulty_v2');
          storage.removeItem(STORAGE_DIFFICULTY_KEY);
        }
      } catch {}
    }
    this.listeners.forEach((fn) => {
      try { fn(); } catch {}
    });
  }

  public subscribe(listener: DifficultyListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyListenersOnly() {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch (err) {
        console.error('Błąd listenera difficultyService:', err);
      }
    });
  }

  private notify() {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && canPersistUserData()) {
      try {
        const storage = (globalThis as any).localStorage;
        if (storage) {
          storage.setItem(this.getStorageKey(), JSON.stringify(this.records));
        }
      } catch (e) {
        console.warn('Błąd zapisu profilu trudności:', e);
      }
    }
    this.notifyListenersOnly();
  }

  private getKey(subject: string, topic: string): string {
    return `${(subject || 'ogólne').trim().toLowerCase()}:::${(topic || 'wiedza').trim().toLowerCase()}`;
  }

  private getOrCreateRecord(subject: string, topic: string): TopicDifficultyRecord {
    const key = this.getKey(subject, topic);
    if (!this.records[key]) {
      this.records[key] = {
        subject: subject.trim(),
        topic: topic.trim(),
        mistakeCount: 0,
        explanationRequestsCount: 0,
        quizAttemptsCount: 0,
        quizAverageScore: 100,
        flashcardStrugglesCount: 0,
        isStruggling: false,
        currentDifficultyModifier: 'standard',
        lastActivityDate: new Date().toISOString(),
        specificConceptsStruggled: []
      };
    }
    return this.records[key];
  }

  /**
   * Zarejestruj błąd w pytaniu quizowym
   */
  public recordQuizMistake(subject: string, topic: string, questionSnippet?: string): void {
    if (isNonPersonalizedMode() || !canPersistUserData()) return;
    const rec = this.getOrCreateRecord(subject, topic);
    rec.mistakeCount += 1;
    rec.lastActivityDate = new Date().toISOString();
    if (questionSnippet && !rec.specificConceptsStruggled.includes(questionSnippet)) {
      rec.specificConceptsStruggled.push(questionSnippet.slice(0, 60));
      if (rec.specificConceptsStruggled.length > 5) {
        rec.specificConceptsStruggled.shift();
      }
    }
    this.recomputeStatus(rec);
    this.notify();
  }

  /**
   * Zarejestruj ukończony quiz z wynikiem
   */
  public recordQuizScore(subject: string, topic: string, scorePercent: number): void {
    if (isNonPersonalizedMode() || !canPersistUserData()) return;
    const rec = this.getOrCreateRecord(subject, topic);
    rec.quizAttemptsCount += 1;
    rec.lastActivityDate = new Date().toISOString();
    // Średnia krocząca
    rec.quizAverageScore = Math.round(
      (rec.quizAverageScore * (rec.quizAttemptsCount - 1) + scorePercent) / rec.quizAttemptsCount
    );
    this.recomputeStatus(rec);
    this.notify();
  }

  /**
   * Zarejestruj prośbę o pogłębione wyjaśnienie ("Dlaczego? / Nie rozumiem")
   */
  public recordExplanationRequest(subject: string, topic: string, questionSnippet?: string): void {
    if (isNonPersonalizedMode() || !canPersistUserData()) return;
    const rec = this.getOrCreateRecord(subject, topic);
    rec.explanationRequestsCount += 1;
    rec.lastActivityDate = new Date().toISOString();
    if (questionSnippet && !rec.specificConceptsStruggled.includes(questionSnippet)) {
      rec.specificConceptsStruggled.push(questionSnippet.slice(0, 60));
      if (rec.specificConceptsStruggled.length > 5) {
        rec.specificConceptsStruggled.shift();
      }
    }
    this.recomputeStatus(rec);
    this.notify();
  }

  /**
   * Zarejestruj trudność podczas powtórki fiszki (np. "Trudna" lub powtórzona)
   */
  public recordFlashcardStruggle(subject: string, topic: string): void {
    if (isNonPersonalizedMode() || !canPersistUserData()) return;
    const rec = this.getOrCreateRecord(subject, topic);
    rec.flashcardStrugglesCount += 1;
    rec.lastActivityDate = new Date().toISOString();
    this.recomputeStatus(rec);
    this.notify();
  }

  /**
   * Zarejestruj zapomnienie opanowanej wcześniej lub powtarzanej fiszki
   */
  public recordFlashcardForgotten(subject: string, topic: string, previouslyMastered: boolean): void {
    if (isNonPersonalizedMode() || !canPersistUserData()) return;
    const rec = this.getOrCreateRecord(subject, topic);
    rec.flashcardStrugglesCount += previouslyMastered ? 2 : 1;
    rec.masterySignalsCount = Math.max(0, (rec.masterySignalsCount || 0) - (previouslyMastered ? 2 : 1));
    rec.lastActivityDate = new Date().toISOString();
    this.recomputeStatus(rec);
    this.notify();
  }

  /**
   * Zarejestruj stopniowe opanowywanie tematu (ostrożna progresja bez nagłego przeskoku po 1 sygnale)
   */
  public recordTopicMastery(subject: string, topic: string): void {
    if (isNonPersonalizedMode() || !canPersistUserData()) return;
    const rec = this.getOrCreateRecord(subject, topic);
    rec.masterySignalsCount = (rec.masterySignalsCount || 0) + 1;
    rec.lastActivityDate = new Date().toISOString();

    const hasStrongAccumulatedEvidence =
      (rec.quizAttemptsCount >= 2 && rec.quizAverageScore >= 85 && rec.mistakeCount === 0) ||
      (rec.masterySignalsCount >= 3 && rec.mistakeCount <= 1);

    if (rec.isStruggling) {
      rec.isStruggling = false;
      rec.currentDifficultyModifier = 'standard';
      rec.recommendedAction = 'Dobry postęp — stabilizujemy poziom standardowy i utrwalamy pojęcia.';
    } else if (hasStrongAccumulatedEvidence) {
      rec.currentDifficultyModifier = 'harder';
      rec.recommendedAction = 'Temat świetnie opanowany na podstawie powtarzalnych wyników! Możesz przejść do wyższego poziomu.';
    } else {
      rec.currentDifficultyModifier = 'standard';
      rec.recommendedAction = 'Pozytywny postęp — potrzebne są kolejne powtórzenia dla pełnego potwierdzenia biegłości.';
    }
    this.notify();
  }

  private recomputeStatus(rec: TopicDifficultyRecord): void {
    // Kryterium trudności:
    // - co najmniej 2 błędy lub
    // - co najmniej 2 prośby o wyjaśnienia lub
    // - średnia z quizów poniżej 65% przy min. 1 próbie lub
    // - co najmniej 2 zacięcia na fiszkach
    const struggleScore =
      rec.mistakeCount * 1.5 +
      rec.explanationRequestsCount * 1.2 +
      rec.flashcardStrugglesCount * 1.0 +
      (rec.quizAttemptsCount > 0 && rec.quizAverageScore < 65 ? 2.5 : 0);

    if (struggleScore >= 2.5) {
      rec.isStruggling = true;
      rec.currentDifficultyModifier = 'easier';
      rec.recommendedAction =
        'Wykryto trudność: zalecane prostsze wyjaśnienia z analogiami, mniejsza trudność pytań i więcej przykładów praktycznych.';
    } else if (rec.quizAttemptsCount >= 2 && rec.quizAverageScore >= 85 && rec.mistakeCount === 0) {
      rec.isStruggling = false;
      rec.currentDifficultyModifier = 'harder';
      rec.recommendedAction = 'Znakomita płynność: materiał opanowany, zalecane pytania pogłębione.';
    } else {
      rec.isStruggling = false;
      rec.currentDifficultyModifier = 'standard';
      rec.recommendedAction = undefined;
    }
  }

  public getTopicDifficulty(subject: string, topic: string): TopicDifficultyRecord | null {
    const key = this.getKey(subject, topic);
    return this.records[key] || null;
  }

  public isTopicStruggling(subject: string, topic: string): boolean {
    const rec = this.getTopicDifficulty(subject, topic);
    return !!rec?.isStruggling;
  }

  public getStrugglingTopics(): TopicDifficultyRecord[] {
    return Object.values(this.records).filter((r) => r.isStruggling);
  }

  public getAllRecords(): TopicDifficultyRecord[] {
    return Object.values(this.records);
  }

  public getRecordsMap(): Record<string, TopicDifficultyRecord> {
    return JSON.parse(JSON.stringify(this.records));
  }

  public mergeRemoteRecords(remoteRecords: Record<string, TopicDifficultyRecord> | null | undefined): boolean {
    if (isNonPersonalizedMode() || !remoteRecords || typeof remoteRecords !== 'object') return false;
    const merged = mergeDifficultyRecords(remoteRecords, this.records) as Record<string, TopicDifficultyRecord>;
    if (JSON.stringify(merged) === JSON.stringify(this.records)) return false;
    this.records = merged;
    this.notify();
    return true;
  }
}

export const difficultyService = new DifficultyService();
