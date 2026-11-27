import type { SubjectItem, SubjectCategory, UserProfile } from '../types/index.ts';
import { authService } from './authService.ts';
import {
  canPersistUserData,
  isNonPersonalizedMode,
  registerNonPersonalizedResetHandler
} from './modeIsolation.ts';
import { mergeUniqueStrings } from '../utils/accountSyncMerge.ts';

export const SUBJECT_CATEGORIES: SubjectCategory[] = [
  { id: 'languages', name: 'Języki obce', iconName: 'Globe' },
  { id: 'exact_sciences', name: 'Nauki ścisłe', iconName: 'Sigma' },
  { id: 'it_tech', name: 'Informatyka i Nowe Technologie', iconName: 'Code' },
  { id: 'natural_sciences', name: 'Nauki przyrodnicze', iconName: 'Leaf' },
  { id: 'humanities', name: 'Nauki humanistyczne i społeczne', iconName: 'BookOpen' },
  { id: 'business_law', name: 'Biznes i prawo', iconName: 'Briefcase' },
  { id: 'arts_culture', name: 'Sztuka i kultura', iconName: 'Palette' },
  { id: 'health_medicine', name: 'Medycyna i zdrowie', iconName: 'HeartPulse' }
];

export const CATALOG_SUBJECTS: SubjectItem[] = [
  // 1. Języki obce
  { id: 'lang-en', name: 'Język angielski', category: 'languages', description: 'Gramatyka, słownictwo, konwersacje i matura' },
  { id: 'lang-de', name: 'Język niemiecki', category: 'languages', description: 'Struktury gramatyczne, zwroty i komunikacja' },
  { id: 'lang-es', name: 'Język hiszpański', category: 'languages', description: 'Podstawy i swobodne dialogi' },
  { id: 'lang-fr', name: 'Język francuski', category: 'languages', description: 'Wymowa, czasy i literatura frankofońska' },
  { id: 'lang-it', name: 'Język włoski', category: 'languages', description: 'Praktyczna komunikacja i kultura' },
  { id: 'lang-la', name: 'Łacina i kultura antyczna', category: 'languages', description: 'Sentencje, etymologia i teksty klasyczne' },
  { id: 'lang-ru', name: 'Język rosyjski', category: 'languages', description: 'Cyrylica, gramatyka i dialogi codzienne' },

  // 2. Nauki ścisłe
  { id: 'sci-math', name: 'Matematyka', category: 'exact_sciences', description: 'Algebra, geometria, analiza i rachunek prawdopodobieństwa' },
  { id: 'sci-physics', name: 'Fizyka', category: 'exact_sciences', description: 'Mechanika, termodynamika, optyka i elektrodynamika' },
  { id: 'sci-chem', name: 'Chemia', category: 'exact_sciences', description: 'Chemia ogólna, nieorganiczna i organiczna' },
  { id: 'sci-astro', name: 'Astronomia i astrofizyka', category: 'exact_sciences', description: 'Układ Słoneczny, kosmologia i prawa Keplera' },
  { id: 'sci-logic', name: 'Logika matematyczna', category: 'exact_sciences', description: 'Rachunek zdań, kwantyfikatory i wnioskowanie' },
  { id: 'sci-stats', name: 'Statystyka i analiza danych', category: 'exact_sciences', description: 'Testy statystyczne, rozkłady i regresja' },

  // 3. Informatyka i Nowe Technologie (w tym polska podstawa programowa i technika)
  { id: 'it-computer-science', name: 'Informatyka', category: 'it_tech', description: 'Programowanie, algorytmika, arkusze kalkulacyjne i technologie informacyjne' },
  { id: 'it-programming', name: 'Programowanie', category: 'it_tech', description: 'Python, TypeScript, C++, Java i inżynieria kodu' },
  { id: 'it-algorithms', name: 'Algorytmy i struktury danych', category: 'it_tech', description: 'Złożoność obliczeniowa, drzewa, grafy i sortowanie' },
  { id: 'it-databases', name: 'Bazy danych i SQL', category: 'it_tech', description: 'Relacyjne bazy danych, modelowanie i zapytania SQL' },
  { id: 'it-ai', name: 'Sztuczna inteligencja i uczenie maszynowe', category: 'it_tech', description: 'Sieci neuronowe, deep learning i modele LLM' },
  { id: 'it-web', name: 'Tworzenie stron WWW', category: 'it_tech', description: 'HTML5, CSS3, React, Node.js i architektura full-stack' },
  { id: 'it-cybersecurity', name: 'Cyberbezpieczeństwo', category: 'it_tech', description: 'Kryptografia, ochrona sieci i audyt podatności' },
  { id: 'it-networks', name: 'Sieci komputerowe', category: 'it_tech', description: 'Protokoły TCP/IP, routing, DNS i infrastruktura' },
  { id: 'it-os', name: 'Systemy operacyjne', category: 'it_tech', description: 'Linux, procesy, pamięć wirtualna i zarządzanie zasobami' },
  { id: 'tech-practical', name: 'Technika', category: 'it_tech', description: 'Rysunek techniczny, materiałoznawstwo i konstrukcje praktyczne' },
  { id: 'vocational-tech', name: 'Przedmioty zawodowe i techniczne', category: 'it_tech', description: 'Kwalifikacje zawodowe, elektrotechnika, mechatronika, budownictwo i specjalizacje techniczne' },

  // 4. Nauki przyrodnicze
  { id: 'nat-bio', name: 'Biologia', category: 'natural_sciences', description: 'Cytologia, genetyka, ewolucjonizm i fizjologia' },
  { id: 'nat-geo', name: 'Geografia', category: 'natural_sciences', description: 'Geografia fizyczna, społeczno-ekonomiczna i kartografia' },
  { id: 'nat-ecology', name: 'Ekologia i ochrona środowiska', category: 'natural_sciences', description: 'Ekosystemy, bioróżnorodność i zrównoważony rozwój' },
  { id: 'nat-geology', name: 'Geologia', category: 'natural_sciences', description: 'Budowa skorupy ziemskiej, minerały i tektonika płyt' },

  // 5. Nauki humanistyczne i społeczne
  { id: 'hum-polish', name: 'Język polski', category: 'humanities', description: 'Analiza literacka, epoki, motywy i stylistyka językowa' },
  { id: 'hum-history', name: 'Historia', category: 'humanities', description: 'Dzieje Polski i historia powszechna od starożytności do współczesności' },
  { id: 'hum-civics', name: 'Wiedza o społeczeństwie (WOS)', category: 'humanities', description: 'Ustrój państwa, prawa człowieka i relacje międzynarodowe' },
  { id: 'hum-hit', name: 'Historia i teraźniejszość (HiT)', category: 'humanities', description: 'Historia najnowsza, przemiany ustrojowe i współczesne wyzwania społeczne' },
  { id: 'hum-philosophy', name: 'Filozofia i etyka', category: 'humanities', description: 'Główne nurty filozoficzne, epistemologia i dylematy moralne' },
  { id: 'hum-psychology', name: 'Psychologia', category: 'humanities', description: 'Procesy poznawcze, mechanizmy uczenia się i motywacja' },
  { id: 'hum-sociology', name: 'Socjologia', category: 'humanities', description: 'Struktury społeczne, dynamika grup i zjawiska kulturowe' },
  { id: 'hum-rhetoric', name: 'Retoryka i sztuka przemawiania', category: 'humanities', description: 'Argumentacja, perswazja i wystąpienia publiczne' },

  // 6. Biznes i prawo
  { id: 'biz-management-business', name: 'Biznes i zarządzanie', category: 'business_law', description: 'Finanse osobiste, rynek pracy, gospodarka i zarządzanie projektami' },
  { id: 'biz-entrepreneurship', name: 'Podstawy przedsiębiorczości', category: 'business_law', description: 'Planowanie biznesu, modele przychodowe i innowacje' },
  { id: 'biz-economics', name: 'Ekonomia i finanse', category: 'business_law', description: 'Mikroekonomia, makroekonomia, rynki finansowe i inflacja' },
  { id: 'biz-law', name: 'Prawo', category: 'business_law', description: 'Prawo cywilne, karne, administracyjne i konstytucyjne' },
  { id: 'biz-management', name: 'Zarządzanie', category: 'business_law', description: 'Kierowanie projektami, przywództwo i metodyki Agile/Scrum' },
  { id: 'biz-marketing', name: 'Marketing i komunikacja', category: 'business_law', description: 'Strategie marketingowe, budowanie marki i analityka' },
  { id: 'biz-accounting', name: 'Rachunkowość i księgowość', category: 'business_law', description: 'Bilans, rachunek zysków i strat oraz sprawozdawczość' },

  // 7. Sztuka i kultura
  { id: 'art-fine-arts', name: 'Plastyka', category: 'arts_culture', description: 'Sztuki plastyczne, techniki rysunku, malarstwa i kompozycji' },
  { id: 'art-history', name: 'Historia sztuki', category: 'arts_culture', description: 'Kierunki artystyczne, architektura i analiza dzieł malarskich' },
  { id: 'art-music', name: 'Muzyka i harmonia', category: 'arts_culture', description: 'Teoria muzyki, historia stylów i zasady kompozycji' },
  { id: 'art-design', name: 'Grafika komputerowa i design', category: 'arts_culture', description: 'Typografia, kompozycja wizualna i projektowanie UI/UX' },
  { id: 'art-architecture', name: 'Architektura i urbanistyka', category: 'arts_culture', description: 'Konstrukcje, historia stylów i planowanie przestrzenne' },
  { id: 'art-film', name: 'Film i nowe media', category: 'arts_culture', description: 'Język filmu, montaż, reżyseria i dramaturgia audiowizualna' },

  // 8. Medycyna i zdrowie
  { id: 'edb', name: 'Edukacja dla bezpieczeństwa (EDB)', category: 'health_medicine', description: 'Pierwsza pomoc, obrona cywilna, procedury ewakuacyjne i bezpieczeństwo' },
  { id: 'med-firstaid', name: 'Pierwsza pomoc przedmedyczna', category: 'health_medicine', description: 'Algorytmy RKO, opatrywanie urazów i postępowanie ratownicze' },
  { id: 'med-anatomy', name: 'Anatomia i fizjologia człowieka', category: 'health_medicine', description: 'Układy anatomiczne, homeostaza i funkcjonowanie narządów' },
  { id: 'med-dietetics', name: 'Dietetyka i żywienie', category: 'health_medicine', description: 'Metabolizm, składniki odżywcze i zbilansowana dieta' },
  { id: 'med-health', name: 'Zdrowie publiczne i profilaktyka', category: 'health_medicine', description: 'Epidemiologia, higiena życia i zapobieganie chorobom' }
];

const CUSTOM_SUBJECTS_LEGACY_KEY = 'kerykio_custom_subjects_v1';

class SubjectService {
  private customSubjects: string[] = [];
  private listeners: Set<() => void> = new Set();

  constructor() {
    this.initCustomSubjects();
    authService.registerResetHandler(() => {
      this.initCustomSubjects();
      this.notify();
    });
    registerNonPersonalizedResetHandler(() => {
      this.customSubjects = [];
      this.notify();
    });
    authService.subscribe(() => {
      this.initCustomSubjects();
      this.notify();
    });
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((fn) => {
      try { fn(); } catch {}
    });
  }

  private getCustomSubjectsStorageKey(): string {
    const acc = authService.getCurrentAccount();
    if (acc && !acc.isGuest && acc.id) {
      return `kerykio_user_${acc.id}_custom_subjects_v1`;
    }
    return 'kerykio_guest_custom_subjects_v1';
  }

  private initCustomSubjects() {
    this.customSubjects = [];
    if (isNonPersonalizedMode()) return;
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const key = this.getCustomSubjectsStorageKey();
        const raw = localStorage.getItem(key) || (key === 'kerykio_guest_custom_subjects_v1' ? localStorage.getItem(CUSTOM_SUBJECTS_LEGACY_KEY) : null);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            this.customSubjects = parsed.filter((s) => typeof s === 'string' && s.trim().length > 0);
          }
        }
      } catch {}
    }
  }

  public getCategories(): SubjectCategory[] {
    return SUBJECT_CATEGORIES;
  }

  public getAllCatalogSubjects(): SubjectItem[] {
    return CATALOG_SUBJECTS;
  }

  public getAllSubjects(): SubjectItem[] {
    const customItems: SubjectItem[] = this.customSubjects.map((name) => ({
      id: `custom-${encodeURIComponent(name.toLowerCase())}`,
      name,
      category: 'it_tech', // Fallback lub dynamiczne
      description: 'Własny przedmiot zdefiniowany przez użytkownika',
      isCustom: true
    }));
    return [...CATALOG_SUBJECTS, ...customItems];
  }

  /**
   * Priorytet 4.1: Dynamiczne dopasowanie listy przedmiotów do poziomu edukacyjnego,
   * szkoły, klasy i wiodących przedmiotów z profilu ucznia (polska podstawa programowa).
   */
  public getSubjectsForProfile(profile?: UserProfile | null): SubjectItem[] {
    const all = this.getAllSubjects();
    if (!profile) return all;

    const userPriorities = new Set<string>();
    const registerPriority = (name?: string) => {
      if (name && typeof name === 'string' && name.trim().length > 0) {
        userPriorities.add(name.trim().toLowerCase());
      }
    };

    (profile.leadingSubjects || []).forEach(registerPriority);
    (profile.programSubjects || []).forEach(registerPriority);
    (profile.interestedSubjects || []).forEach(registerPriority);
    (profile.additionalSubjects || []).forEach(registerPriority);
    registerPriority(profile.mainSubject);

    // Preferowane przedmioty według poziomu edukacyjnego
    const levelPriorities = new Set<string>();
    const edu = profile.educationLevel || '';

    if (edu.startsWith('primary')) {
      // Szkoła podstawowa
      [
        'język polski', 'matematyka', 'język angielski', 'biologia', 'geografia',
        'historia', 'informatyka', 'technika', 'plastyka', 'muzyka',
        'edukacja dla bezpieczeństwa (edb)', 'język niemiecki', 'język hiszpański'
      ].forEach((s) => levelPriorities.add(s));
    } else if (edu.startsWith('secondary')) {
      // Szkoła średnia (Liceum / Technikum / Szkoła branżowa)
      [
        'język polski', 'matematyka', 'język angielski', 'fizyka', 'chemia',
        'biologia', 'geografia', 'historia', 'wiedza o społeczeństwie (wos)',
        'informatyka', 'biznes i zarządzanie', 'historia i teraźniejszość (hit)',
        'edukacja dla bezpieczeństwa (edb)', 'filozofia i etyka', 'podstawy przedsiębiorczości'
      ].forEach((s) => levelPriorities.add(s));

      if (edu.includes('tech') || edu.includes('bran') || edu.includes('zaw') || (profile.schoolField || '').toLowerCase().includes('technik')) {
        levelPriorities.add('przedmioty zawodowe i techniczne');
      }
    } else if (edu === 'higher') {
      // Uczelnia / Studia
      [
        'programowanie', 'algorytmy i struktury danych', 'bazy danych i sql',
        'matematyka', 'fizyka', 'statystyka i analiza danych', 'prawo', 'ekonomia i finanse',
        'zarządzanie', 'psychologia', 'cyberbezpieczeństwo', 'sztuczna inteligencja i uczenie maszynowe'
      ].forEach((s) => levelPriorities.add(s));
    }

    return [...all].sort((a, b) => {
      const aName = a.name.toLowerCase();
      const bName = b.name.toLowerCase();

      // 1. Priorytet użytkownika z profilu (najwyższy)
      const aUser = userPriorities.has(aName) ? 1 : 0;
      const bUser = userPriorities.has(bName) ? 1 : 0;
      if (aUser !== bUser) return bUser - aUser;

      // 2. Dopasowanie do poziomu edukacji
      const aLevel = levelPriorities.has(aName) ? 1 : 0;
      const bLevel = levelPriorities.has(bName) ? 1 : 0;
      if (aLevel !== bLevel) return bLevel - aLevel;

      // 3. Własne przedmioty użytkownika
      if (a.isCustom && !b.isCustom) return -1;
      if (!a.isCustom && b.isCustom) return 1;

      return a.name.localeCompare(b.name, 'pl');
    });
  }

  public getSubjectsByCategory(categoryId: string): SubjectItem[] {
    return CATALOG_SUBJECTS.filter((s) => s.category === categoryId);
  }

  public searchSubjects(query: string): SubjectItem[] {
    const q = (query || '').toLowerCase().trim();
    if (!q) return this.getAllSubjects();
    return this.getAllSubjects().filter(
      (s) => s.name.toLowerCase().includes(q) || (s.description && s.description.toLowerCase().includes(q))
    );
  }

  public getSubjectByName(name: string): SubjectItem | undefined {
    const clean = (name || '').trim().toLowerCase();
    return this.getAllSubjects().find((s) => s.name.trim().toLowerCase() === clean);
  }

  public getCustomSubjects(): string[] {
    return [...this.customSubjects];
  }

  public addCustomSubject(name: string): boolean {
    if (isNonPersonalizedMode() || !canPersistUserData()) return false;
    const trimmed = (name || '').trim();
    if (!trimmed || trimmed.length < 2 || trimmed.length > 60) return false;
    const exists = this.getAllSubjects().some((s) => s.name.toLowerCase() === trimmed.toLowerCase());
    if (exists) return false;

    this.customSubjects.push(trimmed);
    if (typeof window !== 'undefined' && window.localStorage && canPersistUserData()) {
      try {
        localStorage.setItem(this.getCustomSubjectsStorageKey(), JSON.stringify(this.customSubjects));
      } catch {}
    }
    this.notify();
    return true;
  }

  public removeCustomSubject(name: string): boolean {
    if (isNonPersonalizedMode() || !canPersistUserData()) return false;
    const trimmed = (name || '').trim().toLowerCase();
    const prevLen = this.customSubjects.length;
    this.customSubjects = this.customSubjects.filter((s) => s.trim().toLowerCase() !== trimmed);
    if (this.customSubjects.length !== prevLen) {
      if (typeof window !== 'undefined' && window.localStorage && canPersistUserData()) {
        try {
          localStorage.setItem(this.getCustomSubjectsStorageKey(), JSON.stringify(this.customSubjects));
        } catch {}
      }
      this.notify();
      return true;
    }
    return false;
  }

  public mergeRemoteCustomSubjects(
    remoteSubjects: string[],
    options?: { deletedNames?: Iterable<string> }
  ): boolean {
    if (isNonPersonalizedMode() || !canPersistUserData()) return false;
    if (!Array.isArray(remoteSubjects) && !options?.deletedNames) return false;
    const merged = mergeUniqueStrings(remoteSubjects || [], this.customSubjects, options?.deletedNames);
    if (JSON.stringify(merged) === JSON.stringify(this.customSubjects)) return false;
    this.customSubjects = merged;
    if (typeof localStorage !== 'undefined' && canPersistUserData()) {
      try {
        localStorage.setItem(this.getCustomSubjectsStorageKey(), JSON.stringify(this.customSubjects));
      } catch {}
    }
    this.notify();
    return true;
  }

  public reset(): void {
    this.customSubjects = [];
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(this.getCustomSubjectsStorageKey());
        localStorage.removeItem('kerykio_guest_custom_subjects_v1');
        localStorage.removeItem(CUSTOM_SUBJECTS_LEGACY_KEY);
      } catch {}
    }
    this.notify();
  }

  /**
   * Elastyczna walidacja wyboru przedmiotów:
   * Wspiera dowolną liczbę przedmiotów z programu nauczania oraz przedmiotów własnych,
   * eliminując sztuczny limit 1-2 przedmiotów i błąd "Nieprawidłowy wybór przedmiotu".
   */
  public validateSelection(
    _mainSubject?: string,
    _additionalSubjects?: string[]
  ): { valid: boolean; error?: string } {
    return { valid: true };
  }
}

export const subjectService = new SubjectService();
