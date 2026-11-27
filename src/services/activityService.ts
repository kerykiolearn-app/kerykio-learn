import { statisticsService } from './statisticsService.ts';
import { goalService } from './goalService.ts';
import { authService } from './authService.ts';
import { mergeVerifiedActivityEngineEvents } from '../utils/statisticsRange.ts';
import { safeSetLocalStorageItem } from '../utils/storageQuota.ts';
import {
  canPersistUserData,
  isNonPersonalizedMode,
  registerNonPersonalizedResetHandler
} from './modeIsolation.ts';

export type ActivityEventType =
  | 'CHAT_MESSAGE_SENT'
  | 'CHAT_TOPIC_DETECTED'
  | 'CHAT_SESSION_COMPLETED'
  | 'TUTOR_SESSION_STARTED'
  | 'TUTOR_SESSION_COMPLETED'
  | 'QUIZ_STARTED'
  | 'QUIZ_QUESTION_ANSWERED'
  | 'QUIZ_COMPLETED'
  | 'FLASHCARD_REVIEWED'
  | 'FLASHCARD_SESSION_COMPLETED'
  | 'LEARNING_MATERIAL_VIEWED'
  | 'GOAL_PROGRESS_UPDATED';

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  timestamp: string; // ISO 8601 UTC
  durationMinutes?: number;
  durationSeconds?: number;
  subject?: string;
  topic?: string;
  score?: number;
  source?: 'chat' | 'tutor' | 'quiz' | 'flashcards' | 'learning' | 'system';
  linkedTutorSessionId?: string;
  details?: Record<string, any>;
}

const STORAGE_ACTIVITIES_KEY = 'kerykio_learn_activities_v3';

type ActivityListener = (event: ActivityEvent) => void;

class ActivityService {
  private events: ActivityEvent[] = [];
  private listeners: Set<ActivityListener> = new Set();

  constructor() {
    this.init();
    registerNonPersonalizedResetHandler(() => {
      this.events = [];
    });
    authService.registerResetHandler(() => {
      this.reset();
    });
    authService.subscribe((account) => {
      this.reloadForUser(account && !account.isGuest ? account.id : undefined);
    });
  }

  public getStorageKey(): string {
    try {
      const acc = authService.getCurrentAccount();
      if (acc && !acc.isGuest && acc.id) {
        return `kerykio_user_${acc.id}_activities_v4`;
      }
    } catch {}
    return 'kerykio_guest_activities_v4';
  }

  private init() {
    this.reloadForUser();
  }

  public reloadForUser(userId?: string) {
    if (typeof window === 'undefined') return;
    if (isNonPersonalizedMode()) {
      this.events = [];
      return;
    }
    try {
      const key = userId ? `kerykio_user_${userId}_activities_v4` : this.getStorageKey();
      const saved = localStorage.getItem(key);
      if (saved) {
        this.events = JSON.parse(saved);
      } else {
        const legacy = localStorage.getItem(STORAGE_ACTIVITIES_KEY);
        if (legacy && (!userId || key === 'kerykio_guest_activities_v4')) {
          this.events = JSON.parse(legacy);
        } else {
          this.events = [];
        }
      }
    } catch (e) {
      console.warn('Błąd wczytywania zdarzeń ActivityService:', e);
      this.events = [];
    }
  }

  public reset() {
    this.events = [];
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('kerykio_guest_activities_v4');
        localStorage.removeItem(STORAGE_ACTIVITIES_KEY);
      } catch {}
    }
  }

  public subscribe(listener: ActivityListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private persist() {
    if (typeof window === 'undefined' || !canPersistUserData()) return;
    try {
      safeSetLocalStorageItem(this.getStorageKey(), JSON.stringify(this.events.slice(0, 3000)));
    } catch (e) {
      console.warn('Błąd zapisu w ActivityService:', e);
    }
  }

  /**
   * Główna metoda rejestracji zdarzenia w centralnym Activity Engine
   */
  public recordActivity(params: {
    type: ActivityEventType;
    timestamp?: string;
    durationMinutes?: number;
    durationSeconds?: number;
    subject?: string;
    topic?: string;
    score?: number;
    source?: 'chat' | 'tutor' | 'quiz' | 'flashcards' | 'learning' | 'system';
    linkedTutorSessionId?: string;
    details?: Record<string, any>;
  }): ActivityEvent {
    let durSecs = params.durationSeconds;
    if (durSecs === undefined && params.durationMinutes !== undefined) {
      durSecs = Math.round(params.durationMinutes * 60);
    }

    const durMins = params.durationMinutes !== undefined
      ? Number(params.durationMinutes.toFixed(2))
      : (durSecs !== undefined ? Number((durSecs / 60).toFixed(2)) : undefined);

    if (isNonPersonalizedMode()) {
      return {
        id: `temp-act-${Date.now()}`,
        timestamp: params.timestamp || new Date().toISOString(),
        type: params.type,
        durationMinutes: durMins,
        durationSeconds: durSecs,
        subject: params.subject?.trim(),
        topic: params.topic?.trim(),
        score: params.score !== undefined ? Math.round(params.score) : undefined,
        source: params.source,
        linkedTutorSessionId: params.linkedTutorSessionId,
        details: params.details
      };
    }

    const targetSessionId = params.linkedTutorSessionId || params.details?.sessionId;
    const liveSessionId = params.details?.liveSessionId;

    // Deduplikacja: aktualizujemy istniejący rekord tej samej sesji lub checkpointu zamiast tworzyć duplikaty
    let existingIdx = -1;
    if (params.type === 'TUTOR_SESSION_COMPLETED' && targetSessionId) {
      existingIdx = this.events.findIndex(
        (e) =>
          e.type === 'TUTOR_SESSION_COMPLETED' &&
          (e.linkedTutorSessionId === targetSessionId || e.details?.sessionId === targetSessionId)
      );
    } else if (params.type === 'QUIZ_COMPLETED' && params.details?.quizId) {
      existingIdx = this.events.findIndex(
        (e) => e.type === 'QUIZ_COMPLETED' && e.details?.quizId === params.details?.quizId
      );
    } else if (params.type === 'FLASHCARD_SESSION_COMPLETED' && params.details?.sessionId) {
      existingIdx = this.events.findIndex(
        (e) => e.type === 'FLASHCARD_SESSION_COMPLETED' && e.details?.sessionId === params.details?.sessionId
      );
    } else if (liveSessionId) {
      existingIdx = this.events.findIndex(
        (e) => e.type === params.type && e.details?.liveSessionId === liveSessionId
      );
    }

    if (existingIdx >= 0) {
      const existing = this.events[existingIdx];
      const nextSecs = Math.max(existing.durationSeconds ?? 0, durSecs ?? 0);
      existing.durationSeconds = durSecs !== undefined || existing.durationSeconds !== undefined ? nextSecs : undefined;
      existing.durationMinutes =
        existing.durationSeconds !== undefined ? Number((existing.durationSeconds / 60).toFixed(2)) : durMins;
      if (params.score !== undefined) existing.score = Math.round(params.score);
      if (params.subject) existing.subject = params.subject.trim();
      if (params.topic) existing.topic = params.topic.trim();
      if (params.details) existing.details = { ...existing.details, ...params.details };
      this.persist();
      this.dispatchToStatistics(existing);
      try {
        goalService.recalculateAllGoalProgress();
      } catch (e) {
        console.warn('Błąd aktualizacji celów z ActivityService:', e);
      }
      this.listeners.forEach((fn) => {
        try {
          fn(existing);
        } catch (e) {
          console.error('Błąd listenera ActivityService:', e);
        }
      });
      return existing;
    }

    const event: ActivityEvent = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: params.timestamp || new Date().toISOString(),
      type: params.type,
      durationMinutes: durMins,
      durationSeconds: durSecs,
      subject: params.subject?.trim(),
      topic: params.topic?.trim(),
      score: params.score !== undefined ? Math.round(params.score) : undefined,
      source: params.source,
      linkedTutorSessionId:
        params.linkedTutorSessionId ||
        (params.type === 'TUTOR_SESSION_COMPLETED' ? targetSessionId : undefined),
      details: params.details
    };

    this.events.unshift(event);
    if (this.events.length > 3000) {
      this.events = this.events.slice(0, 3000);
    }
    this.persist();

    // Przekazanie zdarzenia do StatisticsService (z zachowaniem ochrony przed podwójnym liczeniem czasu)
    this.dispatchToStatistics(event);

    // Powiadomienie GoalService
    try {
      goalService.recalculateAllGoalProgress();
    } catch (e) {
      console.warn('Błąd aktualizacji celów z ActivityService:', e);
    }

    // Powiadomienie zarejestrowanych słuchaczy
    this.listeners.forEach((fn) => {
      try {
        fn(event);
      } catch (e) {
        console.error('Błąd listenera ActivityService:', e);
      }
    });

    return event;
  }

  private dispatchToStatistics(event: ActivityEvent) {
    switch (event.type) {
      case 'QUIZ_COMPLETED':
        statisticsService.recordEvent({
          type: 'quiz',
          durationMinutes: event.durationMinutes,
          durationSeconds: event.durationSeconds,
          subject: event.subject,
          topic: event.topic,
          score: event.score,
          source: event.source,
          linkedTutorSessionId: event.linkedTutorSessionId,
          details: event.details
        });
        break;

      case 'FLASHCARD_REVIEWED':
        statisticsService.recordEvent({
          type: 'flashcard',
          durationMinutes: 0,
          durationSeconds: 0,
          subject: event.subject,
          topic: event.topic,
          source: event.source,
          linkedTutorSessionId: event.linkedTutorSessionId,
          details: { ...event.details, count: 1 }
        });
        break;

      case 'FLASHCARD_SESSION_COMPLETED':
        statisticsService.recordEvent({
          type: 'flashcard',
          durationMinutes: event.durationMinutes || 0,
          durationSeconds: event.durationSeconds,
          subject: event.subject,
          topic: event.topic,
          source: event.source,
          linkedTutorSessionId: event.linkedTutorSessionId,
          details: { ...event.details, isSessionSummary: true }
        });
        break;

      case 'TUTOR_SESSION_COMPLETED':
        statisticsService.recordEvent({
          type: 'tutor',
          durationMinutes: event.durationMinutes,
          durationSeconds: event.durationSeconds,
          subject: event.subject,
          topic: event.topic,
          source: 'tutor',
          linkedTutorSessionId: event.linkedTutorSessionId || event.details?.sessionId,
          details: event.details
        });
        break;

      case 'CHAT_SESSION_COMPLETED':
        if ((event.durationSeconds || 0) > 0 || (event.durationMinutes || 0) > 0) {
          statisticsService.recordEvent({
            type: 'chat',
            durationMinutes:
              event.durationMinutes ?? (event.durationSeconds ? Number((event.durationSeconds / 60).toFixed(2)) : 0),
            durationSeconds: event.durationSeconds,
            subject: event.subject,
            topic: event.topic,
            source: 'chat',
            details: event.details
          });
        }
        break;

      case 'CHAT_TOPIC_DETECTED':
      case 'CHAT_MESSAGE_SENT':
        if (event.details?.isEducational && ((event.durationSeconds || 0) > 0 || (event.durationMinutes || 0) > 0)) {
          statisticsService.recordEvent({
            type: 'chat',
            durationMinutes:
              event.durationMinutes ?? (event.durationSeconds ? Number((event.durationSeconds / 60).toFixed(2)) : 0),
            durationSeconds: event.durationSeconds,
            subject: event.subject,
            topic: event.topic,
            source: 'chat',
            details: event.details
          });
        }
        break;

      case 'LEARNING_MATERIAL_VIEWED':
        if ((event.durationSeconds || 0) > 0 || (event.durationMinutes || 0) > 0) {
          statisticsService.recordEvent({
            type: 'exercise',
            durationMinutes:
              event.durationMinutes ?? (event.durationSeconds ? Number((event.durationSeconds / 60).toFixed(2)) : 0),
            durationSeconds: event.durationSeconds,
            subject: event.subject,
            topic: event.topic,
            source: 'learning',
            details: event.details
          });
        }
        break;

      default:
        break;
    }
  }

  public getEvents(): ActivityEvent[] {
    return [...this.events];
  }

  /**
   * Scala zdarzenia pobrane z backendu z lokalnym dziennikiem ActivityService z deduplikacją.
   */
  public mergeRemoteEvents(remoteEvents: ActivityEvent[]): ActivityEvent[] {
    const merged = mergeVerifiedActivityEngineEvents(this.events, remoteEvents, 3000);
    const changed =
      merged.length !== this.events.length ||
      merged.some((ev, i) => ev.id !== this.events[i]?.id || ev.durationSeconds !== this.events[i]?.durationSeconds);
    if (changed) {
      this.events = merged;
      this.persist();
    }
    return [...this.events];
  }

  /**
   * Heurystyka wykrywania tematów edukacyjnych w tekście rozmowy (Czat i Tutor)
   * Odrzuca czyste powitania i pogawędki towarzyskie, a wykrywa przedmioty ścisłe, humanistyczne i języki.
   */
  public detectEducationalTopic(text: string): {
    isEducational: boolean;
    subject?: string;
    topic?: string;
  } {
    if (!text || text.trim().length < 4) {
      return { isEducational: false };
    }

    const lower = text.toLowerCase();

    // 1. Wykluczenie czystych powitań i pogawędek towarzyskich (bez merytorycznego kontekstu)
    const casualOnlyRegex = /^(cześć|czesc|siema|hej|witam|dzień dobry|dzien dobry|dobry wieczór|dobry wieczor|co tam|jak się masz|jak sie masz|co słychać|co slychac|kim jesteś|kim jestes|jak masz na imię|jak masz na imie|dzięki|dzieki|dziękuję|dziekuje|super|ekstra|ok|okej|pa|nara|do widzenia|papa|aha|yhm|tak|nie|może|jasne|spoko|fajnie)[\s!.?]*$/i;
    if (casualOnlyRegex.test(lower.trim())) {
      return { isEducational: false };
    }

    // 2. Przedmioty i powiązane słowa kluczowe z precyzyjnymi regułami tematów (Rozdział 19)
    interface TopicRule {
      pattern: RegExp;
      topicName: string;
    }

    interface SubjectConfig {
      subject: string;
      keywords: RegExp;
      topics: TopicRule[];
      defaultTopic: string;
    }

    const subjectsPatterns: SubjectConfig[] = [
      {
        subject: 'Język angielski',
        keywords: /(angielsk|anglik|english|present simple|past simple|present perfect|future simple|continuous|conditionals?|okresy warunkowe|passive voice|strona bierna|irregular verbs|phrasal verbs|vocabulary|grammar|translate|słownictw|slownictw|tłumaczeni|tlumaczeni|wymow)/i,
        topics: [
          { pattern: /okresy warunkowe|conditionals?/i, topicName: 'Okresy warunkowe (Conditionals)' },
          { pattern: /passive voice|strona bierna/i, topicName: 'Strona bierna (Passive Voice)' },
          { pattern: /phrasal verbs|czasowniki frazowe/i, topicName: 'Czasowniki frazowe (Phrasal Verbs)' },
          { pattern: /present perfect|past simple|present simple|future|continuous|czasy|tenses/i, topicName: 'Czasy gramatyczne (Tenses)' },
          { pattern: /irregular verbs|czasowniki nieregularne/i, topicName: 'Czasowniki nieregularne' },
          { pattern: /słownictw|slownictw|vocabulary|idiom/i, topicName: 'Słownictwo i idiomy' },
          { pattern: /wymow|pronunciation|fonetyk/i, topicName: 'Wymowa i fonetyka' }
        ],
        defaultTopic: 'Gramatyka i słownictwo'
      },
      {
        subject: 'Język niemiecki',
        keywords: /(niemieck|deutsch|german|der die das|akkusativ|dativ|genitiv|nominativ|modalverben|perfekt|präteritum|praeteritum|passiv|niemiec)/i,
        topics: [
          { pattern: /der die das|rodzajnik|deklinacj|przypadk|akkusativ|dativ|genitiv/i, topicName: 'Rodzajniki i przypadki (Deklination)' },
          { pattern: /perfekt|präteritum|czas[ye]|modalverben|czasownik/i, topicName: 'Koniugacja i czasy przeszłe' },
          { pattern: /słownictw|wortschatz/i, topicName: 'Słownictwo niemieckie' }
        ],
        defaultTopic: 'Gramatyka i zwroty niemieckie'
      },
      {
        subject: 'Język hiszpański',
        keywords: /(hiszpańsk|hiszpansk|español|espanol|spanish|ser estar|subjuntivo|indefinido|imperfecto|por para|hiszpani)/i,
        topics: [
          { pattern: /subjuntivo|tryb łączący/i, topicName: 'Tryb łączący (Subjuntivo)' },
          { pattern: /ser estar/i, topicName: 'Czasowniki Ser i Estar' },
          { pattern: /indefinido|imperfecto|czas[ye]/i, topicName: 'Czasy przeszłe w hiszpańskim' }
        ],
        defaultTopic: 'Gramatyka i słownictwo hiszpańskie'
      },
      {
        subject: 'Język francuski',
        keywords: /(francusk|français|francais|passé composé|passe compose|imparfait|subjonctif|francj)/i,
        topics: [
          { pattern: /subjonctif/i, topicName: 'Tryb Subjonctif' },
          { pattern: /passé composé|passe compose|imparfait/i, topicName: 'Czasy przeszłe' }
        ],
        defaultTopic: 'Gramatyka i zwroty francuskie'
      },
      {
        subject: 'Język japoński',
        keywords: /(japońsk|japonsk|japanese|nihongo|kanji|hiragan|katakan|furigan|romaji|japonii|partykuł|keigo)/i,
        topics: [
          { pattern: /kanji/i, topicName: 'Znaki Kanji' },
          { pattern: /hiragan|katakan|kana/i, topicName: 'Pismo japońskie (Hiragana i Katakana)' },
          { pattern: /partykuł|wa ga|gramatyk/i, topicName: 'Partykuły gramatyczne' },
          { pattern: /keigo|uprzejm/i, topicName: 'Język formalny Keigo' }
        ],
        defaultTopic: 'Pismo i gramatyka japońska'
      },
      {
        subject: 'Prawo',
        keywords: /(praw[aoe]|prawn|kodeks|ustaw|paragraf|art\.|delikt|odpowiedzialność|odpowiedzialnosc|roszczeni|umow|wierzyciel|dłużnik|dluznik|zobowiązani|zobowiazani|przestępstw|przestepstw|win[aye]|kar[aye]|wyrok|sąd|trybunał|trybunal|konstytucj|postępowani|postepowani|administracyjn|kpk|kpc|kpa|k\.c\.|k\.k\.)/i,
        topics: [
          { pattern: /delikt|odpowiedzialność deliktow|odpowiedzialnosc deliktow/i, topicName: 'Odpowiedzialność deliktowa' },
          { pattern: /cywiln|kodeks cywilny|umow|roszczeni|wierzyciel|k\.c\./i, topicName: 'Prawo cywilne i zobowiązania' },
          { pattern: /karn|kodeks karny|przestępstw|przestepstw|win[aye]|k\.k\./i, topicName: 'Prawo karne i odpowiedzialność karna' },
          { pattern: /konstytucj|trybunał|prawa człowieka/i, topicName: 'Prawo konstytucyjne' },
          { pattern: /administracyjn|postępowanie administracyjne|kpa/i, topicName: 'Prawo administracyjne' },
          { pattern: /prac[aye]|kodeks pracy/i, topicName: 'Prawo pracy' }
        ],
        defaultTopic: 'Instytucje i normy prawne'
      },
      {
        subject: 'Weterynaria i medycyna',
        keywords: /(weterynari|weterynarz|medycyn|medyczn|lekarsk|zwierząt|zwierzat|pies|kot|bydł|bydlo|koni|anatomia zwierząt|anatomia zwierzat|fizjologi|patologi|farmakologi|chirurgi|diagnostyk|szczepieni|objaw|zakażeni|zakazeni|terapi|lekow|bakterioz|wiroza|zoonoz|wścieklizn|wscieklizn)/i,
        topics: [
          { pattern: /wścieklizn|wscieklizn|szczepieni|zoonoz|profilaktyk/i, topicName: 'Profilaktyka i choroby zakaźne' },
          { pattern: /pies|kot|małych zwierząt|malych zwierzat/i, topicName: 'Klinika i leczenie małych zwierząt' },
          { pattern: /bydł|koni|dużych zwierząt|duzych zwierzat/i, topicName: 'Choroby zwierząt gospodarskich' },
          { pattern: /anatomia|fizjologi/i, topicName: 'Anatomia i fizjologia' },
          { pattern: /farmakologi|lekow|dawkowani/i, topicName: 'Farmakologia i leki' },
          { pattern: /chirurgi|zabieg/i, topicName: 'Chirurgia weterynaryjna' }
        ],
        defaultTopic: 'Nauki weterynaryjne i kliniczne'
      },
      {
        subject: 'Filozofia i etyka',
        keywords: /(filozofi|etyk[aye]|filozof|sokrates|platon|arystoteles|kant|nietzsche|egzystencjalizm|epistemologi|ontologi|logik[ae]|moralnoś|moralnos|dylemat etyczn)/i,
        topics: [
          { pattern: /etyk|moralnoś|dylemat/i, topicName: 'Etyka i dylematy moralne' },
          { pattern: /logik|wnioskowani/i, topicName: 'Logika formalna' },
          { pattern: /epistemologi|poznani/i, topicName: 'Teoria poznania (Epistemologia)' },
          { pattern: /starożytn|sokrates|platon|arystoteles/i, topicName: 'Filozofia starożytna' }
        ],
        defaultTopic: 'Nurty i koncepcje filozoficzne'
      },
      {
        subject: 'Psychologia',
        keywords: /(psychologi|psycholog|behawior|poznawcz|psychoanaliz|freud|jung|emocj|osobowości|osobowosci|motywacj|stres|terapi|poznawczo-behawioraln|percepcj|poznani)/i,
        topics: [
          { pattern: /poznawcz|pamięć|uwag/i, topicName: 'Psychologia poznawcza' },
          { pattern: /osobowości|freud|jung/i, topicName: 'Teorie osobowości' },
          { pattern: /emocj|stres|radzenie sobie/i, topicName: 'Psychologia emocji i stresu' },
          { pattern: /społeczn|wpływ społeczny/i, topicName: 'Psychologia społeczna' }
        ],
        defaultTopic: 'Procesy psychiczne i zachowanie'
      },
      {
        subject: 'Ekonomia i finanse',
        keywords: /(ekonomi|finans|pieniądz|pieniadz|inflacj|pkb|podaż|podaz|popyt|giełd|gield|akcj[ae]|obligacj|kredyt|stop[ay] procentow|rynk|przedsiębiorstw|przedsiebiorstw|podat[ek|ki]|księgowoś|ksiegowos|mikroekonomi|makroekonomi)/i,
        topics: [
          { pattern: /mikroekonomi|popyt|podaż/i, topicName: 'Mikroekonomia i mechanizmy rynkowe' },
          { pattern: /makroekonomi|inflacj|pkb|stopy procentowe/i, topicName: 'Makroekonomia i polityka monetarna' },
          { pattern: /giełd|inwestycj|akcje|obligacje/i, topicName: 'Rynki finansowe i inwestycje' },
          { pattern: /księgowoś|bilans|podatk/i, topicName: 'Rachunkowość i finanse' }
        ],
        defaultTopic: 'Zjawiska gospodarcze i finanse'
      },
      {
        subject: 'Matematyka',
        keywords: /(matematyk|matm|pochodn|całk|calk|równan|rownan|geometri|trygonometri|funkcj|ułamk|ulamk|pierwiast|potęg|poteg|trójkąt|trojkat|okrąg|okrag|pitagoras|twierdzeni|procent|prawdopodobieństw|kombinatoryk|macierz|wektor|logarytm|granic|granica|układ równań|uklad rownan|wielomian|delta|niewiadom|ciąg|ciag)/i,
        topics: [
          { pattern: /pochodn/i, topicName: 'Pochodne i rachunek różniczkowy' },
          { pattern: /całk|calk/i, topicName: 'Rachunek całkowy' },
          { pattern: /równan kwadratow|delta/i, topicName: 'Równania kwadratowe' },
          { pattern: /układ równań|uklad rownan/i, topicName: 'Układy równań' },
          { pattern: /trygonometri|sinus|cosinus|tangens/i, topicName: 'Trygonometria' },
          { pattern: /pitagoras/i, topicName: 'Twierdzenie Pitagorasa' },
          { pattern: /prawdopodobieństw|kombinatoryk/i, topicName: 'Rachunek prawdopodobieństwa' },
          { pattern: /ciąg|ciag/i, topicName: 'Ciągi liczbowe' },
          { pattern: /logarytm/i, topicName: 'Logarytmy' },
          { pattern: /macierz|wektor/i, topicName: 'Algebra liniowa (Macierze i wektory)' },
          { pattern: /geometri|trójkąt|okrąg|pole powierzchni/i, topicName: 'Geometria' }
        ],
        defaultTopic: 'Zagadnienia matematyczne'
      },
      {
        subject: 'Fizyka',
        keywords: /(fizyk|fizyc|prędkoś|predkos|przyspieszeni|sił|dynamik|kinematyk|grawitacj|newton|energi|prąd|prad|napięci|napieci|opór|opor|rezystancj|optyk|soczewk|fale|akustyk|termodynamik|ciepł|kwantow|promieniotwórczoś|pole magnetyczn|magnetyzm|elektron|proton|atom)/i,
        topics: [
          { pattern: /kinematyk|prędkoś|przyspieszeni/i, topicName: 'Kinematyka i ruch' },
          { pattern: /dynamik|newton|zasad[yae] dynamiki|sił/i, topicName: 'Dynamika i zasady Newtona' },
          { pattern: /grawitacj/i, topicName: 'Grawitacja i ruch ciał' },
          { pattern: /prąd|napięci|opór|obwód|ohm/i, topicName: 'Elektryczność i obwody' },
          { pattern: /termodynamik|ciepł|gaz doskonały/i, topicName: 'Termodynamika' },
          { pattern: /optyk|soczewk|światł|załamanie/i, topicName: 'Optyka i fale elektromagnetyczne' },
          { pattern: /kwantow|atom|promieniotwórczoś/i, topicName: 'Fizyka kwantowa i jądrowa' }
        ],
        defaultTopic: 'Pojęcia i prawa fizyczne'
      },
      {
        subject: 'Chemia',
        keywords: /(chemi|chem|reakcj|kwas|zasad|sol[ie]|tlenek|wodorotlenek|wiązani|wiazani|układ okresowy|uklad okresowy|mendelejew|mol[ae]|stężeni|stezeni|utleniani|redukcj|elektroliz|organiczn|węglowodor|weglowodor|alkohol|aldehyd|polimer)/i,
        topics: [
          { pattern: /kwas|zasad|ph|wodorotlen/i, topicName: 'Kwasy, zasady i skala pH' },
          { pattern: /utleniani|redukcj|redoks/i, topicName: 'Reakcje utleniania i redukcji' },
          { pattern: /organiczn|węglowodor|alkohol/i, topicName: 'Chemia organiczna' },
          { pattern: /układ okresowy|mendelejew|wiązani/i, topicName: 'Układ okresowy i wiązania chemiczne' },
          { pattern: /stężeni|mol|stechiometri/i, topicName: 'Stechiometria i stężenia' }
        ],
        defaultTopic: 'Reakcje i związki chemiczne'
      },
      {
        subject: 'Biologia',
        keywords: /(biologi|biol|komórk|komork|dna|rna|genetyk|ewolucj|fotosyntez|oddychanie komórkow|mitoz|mejoz|ekosystem|narząd|narzad|układ krążenia|uklad krazenia|układ nerwowy|uklad nerwowy|mózg|serc|bakteri|wirus|enzym|białk|bialk|tkanek|tkank)/i,
        topics: [
          { pattern: /genetyk|dna|rna|dziedziczeni/i, topicName: 'Genetyka i dziedziczenie cech' },
          { pattern: /komórk|mitoz|mejoz/i, topicName: 'Cytologia i podziały komórkowe' },
          { pattern: /fotosyntez|oddychanie komórkow/i, topicName: 'Metabolizm komórkowy' },
          { pattern: /układ krążenia|układ nerwowy|serc|mózg|narząd/i, topicName: 'Anatomia i fizjologia człowieka' },
          { pattern: /ekosystem|ewolucj/i, topicName: 'Ekologia i ewolucja' }
        ],
        defaultTopic: 'Procesy biologiczne'
      },
      {
        subject: 'Informatyka',
        keywords: /(informatyk|inf|programowani|algorytm|kod|python|javascript|typescript|react|html|css|baza danych|sql|pętl|petl|funkcj[ae]|rekurencj|tablic[ae]|obiekt|klas[ae]|zmienn[ae]|git|api|frontend|backend|sortowani|struktura danych|złożoność|zlozonosc)/i,
        topics: [
          { pattern: /algorytm|sortowani|złożoność/i, topicName: 'Algorytmy i złożoność obliczeniowa' },
          { pattern: /baza danych|sql|relacj/i, topicName: 'Bazy danych i język SQL' },
          { pattern: /obiekt|klas|oop|dziedziczeni/i, topicName: 'Programowanie obiektowe (OOP)' },
          { pattern: /react|frontend|html|css|javascript/i, topicName: 'Technologie webowe i frontend' },
          { pattern: /struktura danych|drzew|graf/i, topicName: 'Struktury danych' }
        ],
        defaultTopic: 'Programowanie i algorytmy'
      },
      {
        subject: 'Historia',
        keywords: /(histori|histor|wojn[ay]|powstani|rewolucj|wiek|stuleci|średniowiecz|starożytnoś|starozytnos|renesans|barok|oświeceni|traktat|król|krol|cesarz|dynasti|bitw[ae]|polska|rzeczpospolit|zabór|zabor|okupacj|konstytucj|sejm|niepodległoś|niepodleglos)/i,
        topics: [
          { pattern: /starożytnoś|rzym|grecj|egipt/i, topicName: 'Starożytność' },
          { pattern: /średniowiecz/i, topicName: 'Średniowiecze' },
          { pattern: /i wojna|pierwsza wojna/i, topicName: 'I wojna światowa' },
          { pattern: /ii wojna|druga wojna|kampania wrześniowa/i, topicName: 'II wojna światowa' },
          { pattern: /powstani|zabór|niepodległoś/i, topicName: 'Walka o niepodległość i powstania' },
          { pattern: /renesans|barok|oświeceni/i, topicName: 'Nowożytność i epoki historyczne' }
        ],
        defaultTopic: 'Wydarzenia historyczne'
      },
      {
        subject: 'Geografia',
        keywords: /(geografi|gegrz|gegr|map[ay]|stolic[ae]|kontynent|rzek[ae]|gór[ay]|morz[ae]|ocean|klimat|strefa klimatyczn|płyt[ay] tektoniczn|wulkan|ludnoś|ludnos|urbanizacj|gospodark|surowc[ae]|gleb[ae]|atmosfer)/i,
        topics: [
          { pattern: /klimat|atmosfer|strefa klimatyczn/i, topicName: 'Klimat i strefy klimatyczne' },
          { pattern: /płyt tektoniczn|wulkan|trzęsienie ziemi/i, topicName: 'Geologia i procesy endogeniczne' },
          { pattern: /ludnoś|urbanizacj|demografi/i, topicName: 'Geografia ludności i urbanizacja' }
        ],
        defaultTopic: 'Geografia fizyczna i społeczna'
      },
      {
        subject: 'Język polski',
        keywords: /(język polski|jezyk polski|polak[ua]|lektur|wiersz|metafor|epok|romantyzm|pozytywizm|rozprawk|ortografi|gramatyk|część mowy|czesc mowy|podmiot|orzeczeni|przydawk|przypadk|streszczeni|adam mickiewicz|słowacki|pruss|sienkiewicz)/i,
        topics: [
          { pattern: /lektur|rozprawk|mickiewicz|słowacki|sienkiewicz/i, topicName: 'Analiza lektur i motywów' },
          { pattern: /gramatyk|część mowy|podmiot|orzeczeni|składnia/i, topicName: 'Gramatyka i składnia języka polskiego' },
          { pattern: /ortografi|interpunkcj/i, topicName: 'Ortografia i interpunkcja' },
          { pattern: /epok|romantyzm|pozytywizm|młoda polska/i, topicName: 'Epoki literackie' }
        ],
        defaultTopic: 'Literatura i język polski'
      }
    ];

    for (const s of subjectsPatterns) {
      if (s.keywords.test(lower)) {
        // Dopasuj precyzyjny temat na podstawie reguł tematycznych
        let topic = s.defaultTopic;
        for (const t of s.topics) {
          if (t.pattern.test(lower)) {
            topic = t.topicName;
            break;
          }
        }

        // Nigdy nie zwracaj jako tematu generycznego sformułowania
        if (/rozmowa\s*(z\s*tutorem|swobodna|ogólna|glosowa|głosowa)?/i.test(topic)) {
          topic = s.defaultTopic;
        }

        return {
          isEducational: true,
          subject: s.subject,
          topic
        };
      }
    }

    // Ogólne pytania edukacyjne (np. "Wytłumacz mi jak działa...", "Dlaczego...")
    if (/\b(wytłumacz|wytlumacz|jak działa|jak dziala|dlaczego|co to jest|zdefiniuj|oblicz|rozwiąż|rozwiaz|opisz|jak powstał|jak powstal|udowodnij)\b/i.test(lower)) {
      return {
        isEducational: true,
        subject: 'Edukacja ogólna',
        topic: 'Zagadnienie poznawcze'
      };
    }

    return { isEducational: false };
  }
}

export const activityService = new ActivityService();
