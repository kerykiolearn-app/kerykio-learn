import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { UserSettings, StepByStepGuide, UserProfile, Attachment, AssistanceCard, DeepenedAnalysis } from '../../types';
import { aiService } from '../../services/aiService';
import { ProfileThematicResolver, ProfileThematicArea } from '../../services/personalizationEngine';
import { triggerSuccessConfetti } from '../../utils/confetti';
import { networkService } from '../../services/networkService';
import { backgroundTaskService } from '../../services/backgroundTaskService';
import { profileService } from '../../services/profileService';
import { soundEffects } from '../../utils/soundEffects';
import { authService } from '../../services/authService';
import { tGender } from '../../utils/grammarUtils';
import { SidebarMenuButton } from '../common/SidebarMenuButton';
import { FloatingCapsuleNav } from '../common/FloatingCapsuleNav';
import { PersonalizationLockCard } from '../common/PersonalizationLockCard';
import { isNonPersonalizedMode, isProfilePersonalized } from '../../services/modeIsolation';
import { navigationHistory } from '../../services/navigationHistory';
import { buildHelpSubRoute, parseHelpSubRoute } from '../../utils/moduleRoutes';
import { useScrollHistoryRestoration } from '../../hooks/useScrollHistoryRestoration';
import {
  HelpCircle,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Check,
  AlertTriangle,
  RotateCcw,
  CheckCircle2,
  LifeBuoy,
  WifiOff,
  GraduationCap,
  Laptop,
  Smartphone,
  Globe,
  FileText,
  Calendar,
  Heart,
  Shield,
  MapPin,
  MousePointerClick,
  Lightbulb,
  ExternalLink,
  Loader2,
  Menu,
  History,
  Trash2,
  X,
  BookOpen,
  PenTool,
  Plus,
  Minimize2,
  Layers,
  Lock,
  Calculator,
  Languages,
  Code2,
  Wallet,
  Briefcase,
  Compass,
  ShieldCheck,
  MessageSquare,
  Search,
  School,
  Brain,
  Smile,
  Target,
  MessageCircle,
  Scale,
  FileCheck,
  Wrench,
  TrendingUp,
  UserCheck,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Paperclip,
  Image as ImageIcon,
  Bookmark,
  BookmarkCheck,
  Share2,
  FileDown
} from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { CleanQuestionMarkBtn, AnimatedTrashIcon } from '../common/AnimatedNavIcons';
import { GlassHelpOverlay, GlassHelpTileItem } from '../common/GlassHelpOverlay';

interface HelpViewProps {
  settings: UserSettings;
  profile?: UserProfile;
  isPersonalized?: boolean;
  onOpenSidebar: () => void;
  isSidebarOpen: boolean;
  isMobile: boolean;
  onAddXP?: (amount: number) => void;
  onOpenPersonalization?: () => void;
  onContinueInChat?: (
    guide: StepByStepGuide,
    currentStepIdx: number,
    completedSteps?: number[],
    skippedSteps?: number[]
  ) => void;
}

const isValidExternalUrl = (url?: string): boolean => {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed === '#' || trimmed.startsWith('javascript:')) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

export {
  generateGuideMarkdown,
  saveGuideToNotebook,
  isGuideInNotebook,
  downloadGuideAsMarkdown
} from '../../utils/helpExportUtils';
export type { SavedNotebookHelpNote } from '../../utils/helpExportUtils';
import {
  generateGuideMarkdown,
  saveGuideToNotebook,
  isGuideInNotebook,
  downloadGuideAsMarkdown
} from '../../utils/helpExportUtils';

interface CategoryOption {
  id: string;
  label: string;
  icon: React.ElementType;
  group: 'wszystko' | 'edukacja' | 'psychologia' | 'praktyczne' | 'technologia';
  placeholderExamples: string[];
}

interface CategoryGroup {
  id: string;
  label: string;
  icon: React.ElementType;
}

const CATEGORY_GROUPS: CategoryGroup[] = [
  { id: 'all', label: 'Wszystkie obszary', icon: Layers },
  { id: 'edukacja', label: 'Edukacja i studia', icon: GraduationCap },
  { id: 'psychologia', label: 'Psychologia i rozwój', icon: Brain },
  { id: 'praktyczne', label: 'Sprawy praktyczne', icon: Briefcase },
  { id: 'technologia', label: 'Technologia i nauka', icon: Code2 }
];

const CATEGORIES: CategoryOption[] = [
  // --- KATEGORIE BAZOWE (14 ZACHOWANYCH BAZOWYCH PRESETÓW) ---
  {
    id: 'wszystko',
    label: 'Dowolny temat',
    icon: HelpCircle,
    group: 'wszystko',
    placeholderExamples: [
      'Jak przygotować skuteczny plan powtórek do sprawdzianu?',
      'Jak bezpiecznie zgrać zdjęcia ze smartfona na pendrive?',
      'Jak złożyć wniosek o nowy dowód osobisty przez mObywatela?'
    ]
  },
  {
    id: 'nauka',
    label: 'Nauka i edukacja',
    icon: GraduationCap,
    group: 'edukacja',
    placeholderExamples: [
      'Jak uczyć się metodą techniki Feynmana krok po kroku?',
      'Jak napisać bibliografię w pracy szkolnej w formacie APA?',
      'Jak rozwiązać równanie kwadratowe z wyróżnikiem delta?'
    ]
  },
  {
    id: 'komputer',
    label: 'Komputer i system',
    icon: Laptop,
    group: 'technologia',
    placeholderExamples: [
      'Jak zwolnić miejsce na dysku C bez usuwania programów?',
      'Jak zrobić zrzut ekranu wybranego fragmentu w Windows 11?',
      'Jak zmienić domyślną przeglądarkę internetową?'
    ]
  },
  {
    id: 'telefon',
    label: 'Smartfon i aplikacje',
    icon: Smartphone,
    group: 'technologia',
    placeholderExamples: [
      'Jak włączyć i skonfigurować przenośny hotspot Wi-Fi?',
      'Jak zablokować niechciane powiadomienia z aplikacji?',
      'Jak wykonać kopię zapasową kontaktów i zdjęć w chmurze?'
    ]
  },
  {
    id: 'internet',
    label: 'Internet i sieci',
    icon: Globe,
    group: 'technologia',
    placeholderExamples: [
      'Jak wyczyścić pamięć podręczną (cache) i pliki cookie?',
      'Jak sprawdzić czy strona internetowa ma ważny certyfikat SSL?',
      'Jak połączyć się z bezpieczną siecią eduroam lub publicznym Wi-Fi?'
    ]
  },
  {
    id: 'procedury',
    label: 'Procedury i urzędy',
    icon: FileText,
    group: 'praktyczne',
    placeholderExamples: [
      'Jak zalogować się do Profilu Zaufanego przez bankowość elektroniczną?',
      'Jak pobrać zaświadczenie z ZUS przez platformę PUE/eZUS?',
      'Jak sprawdzić swoje punkty karne w aplikacji mObywatel?'
    ]
  },
  {
    id: 'organizacja',
    label: 'Organizacja dnia',
    icon: Calendar,
    group: 'psychologia',
    placeholderExamples: [
      'Jak zorganizować harmonogram tygodniowy techniką time-blocking?',
      'Jak przygotować listę zadań metodą Macierzy Eisenhowera?',
      'Jak wdrożyć rutynę wieczorną sprzyjającą koncentracji o poranku?'
    ]
  },
  {
    id: 'zdrowie',
    label: 'Ogólne zdrowie (profilaktyka)',
    icon: Heart,
    group: 'psychologia',
    placeholderExamples: [
      'Jak ergonomicznie ustawić monitor i krzesło do wielogodzinnej nauki?',
      'Jakie ćwiczenia rozciągające dla oczu wykonać podczas przerw w pracy?',
      'Jak obliczyć dzienne zapotrzebowanie na nawodnienie podczas wysiłku umysłowego?'
    ]
  },
  {
    id: 'bezpieczenstwo',
    label: 'Bezpieczeństwo cyfrowe',
    icon: Shield,
    group: 'technologia',
    placeholderExamples: [
      'Jak utworzyć i skonfigurować bezpieczny menedżer haseł?',
      'Jak włączyć uwierzytelnianie dwuskładnikowe (2FA) w Gmailu?',
      'Jak rozpoznać fałszywą wiadomość e-mail (phishing)?'
    ]
  },
  {
    id: 'matematyka',
    label: 'Matematyka i nauki ścisłe',
    icon: Calculator,
    group: 'technologia',
    placeholderExamples: [
      'Jak badać przebieg zmienności funkcji z użyciem pochodnej krok po kroku?',
      'Jak rozwiązywać zadania z rachunku prawdopodobieństwa (drzewka i kombinatoryka)?',
      'Jak bilansować równania reakcji redoks metodą bilansu elektronowego?'
    ]
  },
  {
    id: 'jezyki',
    label: 'Języki obce i pisanie',
    icon: Languages,
    group: 'edukacja',
    placeholderExamples: [
      'Jak odróżnić Present Perfect od Past Simple i kiedy używać każdego z nich?',
      'Jak napisać rozprawkę maturalną z języka polskiego na 100% punktów?',
      'Jak szybko zapamiętywać słówka metodą pałacu pamięci i skojarzeń?'
    ]
  },
  {
    id: 'programowanie',
    label: 'Programowanie i AI',
    icon: Code2,
    group: 'technologia',
    placeholderExamples: [
      'Jak stworzyć pierwsze repozytorium Git i wysłać projekt na GitHub?',
      'Jak pisać precyzyjne prompty do AI, aby skutecznie uczyć się trudnych tematów?',
      'Jak zbudować prostą bazę danych SQL i połączyć tabele zapytaniem JOIN?'
    ]
  },
  {
    id: 'finanse',
    label: 'Finanse i ekonomia',
    icon: Wallet,
    group: 'praktyczne',
    placeholderExamples: [
      'Jak zaplanować budżet studencki lub uczniowski metodą 50/30/20?',
      'Jak działa procent składany i jak obliczyć zysk z lokaty z podatkiem Belki?',
      'Jak bezpiecznie płacić w internecie i korzystać z kart wirtualnych?'
    ]
  },
  {
    id: 'kariera',
    label: 'Studia i kariera',
    icon: Briefcase,
    group: 'edukacja',
    placeholderExamples: [
      'Jak przygotować nowoczesne CV i profil LinkedIn bez dużego doświadczenia?',
      'Jak przygotować się do rozmowy kwalifikacyjnej lub rekrutacji na studia?',
      'Jak złożyć wniosek o stypendium rektora lub stypendium socjalne?'
    ]
  },

  // --- NOWE ROZSZERZONE OBSZARY TEMATYCZNE (STAGE 2) ---
  // A. Edukacja i studia
  {
    id: 'wybor-szkoly-uczelni',
    label: 'Wybór szkoły i uczelni',
    icon: School,
    group: 'edukacja',
    placeholderExamples: [
      'Jak wybrać szkołę ponadpodstawową lub profil klasy pod kątem przyszłych planów?',
      'Czym kierować się przy wyborze uczelni: rankingi, kadra naukowa czy perspektywy rynkowe?',
      'Jak sprawdzić akredytację PKA i poziom kształcenia na wybranym wydziale?'
    ]
  },
  {
    id: 'kierunek-rekrutacja',
    label: 'Kierunek studiów i rekrutacja',
    icon: Compass,
    group: 'edukacja',
    placeholderExamples: [
      'Jak przeliczyć punkty maturalne w systemie rekrutacji uczelni (IRK / ERK)?',
      'Jak wybrać kierunek studiów łączący pasję z realnymi perspektywami zawodowymi?',
      'Jakie formalności i dokumenty są wymagane podczas składania teczki rekrutacyjnej na uczelnię?'
    ]
  },
  {
    id: 'strategie-nauki',
    label: 'Strategie uczenia się i egzaminy',
    icon: Brain,
    group: 'edukacja',
    placeholderExamples: [
      'Jak skutecznie stosować powtórki rozłożone w czasie (Spaced Repetition) przed sesją lub maturą?',
      'Jak tworzyć aktywne notatki metodą Cornella, aby zapamiętywać 80% wiedzy już na zajęciach?',
      'Jak zaplanować realistyczny harmonogram powtórek na 30 dni przed kluczowym egzaminem?'
    ]
  },
  {
    id: 'trudnosci-w-nauce',
    label: 'Trudności w nauce i wsparcie',
    icon: UserCheck,
    group: 'edukacja',
    placeholderExamples: [
      'Jak przełamać paraliż zadaniowy i prokrastynację przed trudnym projektem edukacyjnym?',
      'Jakie strategie ułatwiają naukę przy dysleksji, zaburzeniach skupienia lub trudnościach z czytaniem?',
      'Gdzie szukać bezpłatnego wsparcia psychologiczno-pedagogicznego i pomocy dydaktycznej?'
    ]
  },

  // B. Psychologia i rozwój osobisty
  {
    id: 'emocje-stres',
    label: 'Zrozumienie emocji i stres',
    icon: Smile,
    group: 'psychologia',
    placeholderExamples: [
      'Jakie techniki oddechowe (np. oddech pudełkowy 4-4-4-4) najszybciej wyciszają układ nerwowy i lęk?',
      'Jak rozpoznać wczesne symptomy przewlekłego stresu i przemęczenia psychicznego?',
      'Jak radzić sobie ze stresem i tremą przed ważnym wystąpieniem publicznym lub odpowiedzią ustną?'
    ]
  },
  {
    id: 'motywacja-nawyki',
    label: 'Motywacja i budowanie nawyków',
    icon: TrendingUp,
    group: 'psychologia',
    placeholderExamples: [
      'Jak budować trwałe nawyki metodą małych kroków (Atomic Habits) Jamesa Cleara?',
      'Co zrobić, gdy mija początkowy entuzjazm i pojawia się zniechęcenie do systematycznej pracy?',
      'Jak utrzymać samodyscyplinę bez popadania w toksyczny perfekcjonizm i poczucie winy?'
    ]
  },
  {
    id: 'koncentracja',
    label: 'Koncentracja i uwaga głęboka',
    icon: Target,
    group: 'psychologia',
    placeholderExamples: [
      'Jak wejść w stan Deep Work (pracy głębokiej) i wyeliminować nawyk ciągłego sprawdzania telefonu?',
      'Jak technika Pomodoro (25 min skupienia / 5 min przerwy) chroni mózg przed przeciążeniem poznawczym?',
      'Jak zorganizować środowisko fizyczne i cyfrowe, aby sprzyjało wielogodzinnej koncentracji?'
    ]
  },
  {
    id: 'komunikacja',
    label: 'Komunikacja i asertywność',
    icon: MessageCircle,
    group: 'psychologia',
    placeholderExamples: [
      'Jak asertywnie stawiać granice i odmawiać bez agresji i poczucia winy w relacjach rówieśniczych?',
      'Jak konstruktywnie rozwiązywać konflikty metodą Porozumienia bez Przemocy (NVC)?',
      'Jak prowadzić trudną rozmowę z wykładowcą, nauczycielem lub przełożonym z zachowaniem szacunku i pewności siebie?'
    ]
  },
  {
    id: 'decyzje-rozwoj',
    label: 'Podejmowanie decyzji i rozwój',
    icon: Scale,
    group: 'psychologia',
    placeholderExamples: [
      'Jak podejmować trudne decyzje życiowe z użyciem analizy zysków, strat i kosztu alternatywnego?',
      'Jak radzić sobie z syndromem oszusta (Impostor Syndrome) w nowym środowisku szkolnym lub akademickim?',
      'Jak zdefiniować swoje wartości osobiste i wyznaczyć długofalowe, spójne cele życiowe?'
    ]
  },

  // C. Sprawy praktyczne i codzienne
  {
    id: 'dokumenty-urzedowe',
    label: 'Rozumienie pism i urzędów',
    icon: FileCheck,
    group: 'praktyczne',
    placeholderExamples: [
      'Jak czytać decyzję administracyjną, pouczenie prawne i sprawdzić termin na wniesienie odwołania?',
      'Jak złożyć wniosek o wydanie paszportu lub dowodu osobistego przez mObywatela krok po kroku?',
      'Jak interpretować umowę najmu lokalu mieszkalnego i na jakie klauzule niedozwolone uważać?'
    ]
  },
  {
    id: 'umiejetnosci-cyfrowe',
    label: 'Codzienne umiejętności cyfrowe',
    icon: Laptop,
    group: 'praktyczne',
    placeholderExamples: [
      'Jak poprawnie sformatować automatyczny spis treści, przypisy i numerację stron w edytorze tekstu?',
      'Jak zorganizować bezpieczną strukturę folderów w chmurze i lokalnie, aby niczego nie zgubić?',
      'Jak przygotować przejrzystą prezentację multimedialną opartą na regule 6x6 i zasadach kontrastu?'
    ]
  },
  {
    id: 'problemy-techniczne',
    label: 'Rozwiązywanie problemów technicznych',
    icon: Wrench,
    group: 'praktyczne',
    placeholderExamples: [
      'Co zrobić, gdy komputer nagle traci połączenie z internetem lub nie wykrywa karty sieciowej?',
      'Jak krok po kroku zdiagnozować przyczynę zawieszania się systemu lub gwałtownego przegrzewania podzespołów?',
      'Jak bezpiecznie zaktualizować sterowniki i system operacyjny bez ryzyka utraty ważnych danych?'
    ]
  },
  {
    id: 'prawa-konsumenta',
    label: 'Prawa konsumenta i prawo na co dzień',
    icon: Scale,
    group: 'praktyczne',
    placeholderExamples: [
      'Jakie prawa przysługują przy zakupach przez internet: 14-dniowy zwrot bez podania przyczyny i rękojmia krok po kroku?',
      'Jak napisać skuteczną reklamację wadliwego towaru lub nienależycie wykonanej usługi?',
      'Czym różni się rękojmia ustawowa od gwarancji producenta i kiedy korzystniej skorzystać z rękojmi?'
    ]
  },
  {
    id: 'rozwoj-zawodowy',
    label: 'Rozwój zawodowy i rynek pracy',
    icon: Briefcase,
    group: 'praktyczne',
    placeholderExamples: [
      'Jak przygotować nowoczesne portfolio projektów i profil zawodowy przy braku dużego doświadczenia komercyjnego?',
      'Jak negocjować warunki stażu, praktyk lub pierwszej umowy o pracę (UoP / zlecenie)?',
      'Jak odpowiadać na pytania behawioralne (metoda STAR) podczas rozmowy rekrutacyjnej?'
    ]
  }
];

const HELP_HISTORY_INITIAL_COUNT = 10;
const HELP_HISTORY_LOAD_MORE_STEP = 10;

interface HelpHistoryItem {
  id: string;
  assistanceId?: string;
  timestamp: string;
  query: string;
  category: string;
  guide: StepByStepGuide;
  completed?: boolean;
}

type HelpCardExpansionMap = Record<
  string,
  {
    loading?: boolean;
    data?: DeepenedAnalysis;
    text?: string;
    error?: string;
    isOpen?: boolean;
  }
>;

function buildInitialHelpCardExpansions(guide: StepByStepGuide | null | undefined): HelpCardExpansionMap {
  const initialExpansions: HelpCardExpansionMap = {};
  if (Array.isArray(guide?.cards)) {
    guide.cards.forEach((c) => {
      if (c.deepenedAnalysis) {
        if (typeof c.deepenedAnalysis === 'object') {
          initialExpansions[c.id] = { data: c.deepenedAnalysis, isOpen: true };
        } else {
          initialExpansions[c.id] = { text: String(c.deepenedAnalysis), isOpen: true };
        }
      }
    });
  }
  return initialExpansions;
}

function isHelpGuideCompleted(guide: StepByStepGuide | null | undefined): boolean {
  if (!guide || !Array.isArray(guide.steps) || guide.steps.length === 0) return false;
  const completedCount = Array.isArray(guide.completedSteps) ? guide.completedSteps.length : 0;
  return completedCount >= guide.steps.length;
}

export const HelpView: React.FC<HelpViewProps> = ({
  settings: _settings,
  profile,
  isPersonalized,
  onOpenSidebar,
  isSidebarOpen: _isSidebarOpen,
  isMobile: _isMobile,
  onAddXP,
  onOpenPersonalization,
  onContinueInChat
}) => {
  const isLockedByMode = isPersonalized === false || !isProfilePersonalized(profile) || isNonPersonalizedMode();
  const shouldReduceMotion = useReducedMotion();

  const initialNavSnap = navigationHistory.peekCurrentOrLocationSnapshot('help');
  const initialHelpNav =
    initialNavSnap.tab === 'help' && initialNavSnap.subRoute
      ? parseHelpSubRoute(initialNavSnap.subRoute, initialNavSnap.nestedState)
      : null;

  const [selectedCategory, setSelectedCategory] = useState<string>(
    initialHelpNav?.selectedCategory ?? 'wszystko'
  );
  const [categorySearch, setCategorySearch] = useState(() =>
    initialNavSnap.tab === 'help' && typeof initialNavSnap.nestedState?.categorySearch === 'string'
      ? initialNavSnap.nestedState.categorySearch
      : ''
  );
  const [isCategorySearchOpen, setIsCategorySearchOpen] = useState(() =>
    initialNavSnap.tab === 'help' &&
    typeof initialNavSnap.nestedState?.categorySearch === 'string' &&
    initialNavSnap.nestedState.categorySearch.length > 0
  );
  const [selectedCategoryGroup, setSelectedCategoryGroup] = useState<string>(
    initialHelpNav?.selectedCategoryGroup ?? 'all'
  );
  const [visibleCategoryCount, setVisibleCategoryCount] = useState<number>(10);
  const [hoveredPersonalizationMode, setHoveredPersonalizationMode] = useState<string | null>(null);
  const [isRefiningQuery, setIsRefiningQuery] = useState(false);
  const [problemDescription, setProblemDescription] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const initialTask = isLockedByMode
    ? { status: 'idle' as const, progress: 0, stepText: '', guide: null, isMinimized: false }
    : backgroundTaskService.getHelpTask();
  const initialStoredHelpHistory = isLockedByMode ? [] : backgroundTaskService.getHelpHistory();
  const initialResolvedGuide: StepByStepGuide | null = (() => {
    if (initialHelpNav?.activeGuideId) {
      if (initialTask.guide?.id === initialHelpNav.activeGuideId) return initialTask.guide;
      const fromHist = initialStoredHelpHistory.find(
        (item) => item.id === initialHelpNav.activeGuideId || item.guide?.id === initialHelpNav.activeGuideId
      );
      if (fromHist?.guide) return fromHist.guide;
      return null;
    }
    return initialHelpNav ? null : initialTask.guide;
  })();

  const [isGenerating, setIsGenerating] = useState(initialTask.status === 'running');
  const [isTaskMinimized, setIsTaskMinimized] = useState(initialTask.isMinimized ?? false);
  const [generationProgress, setGenerationProgress] = useState(initialTask.progress);
  const [generationStepText, setGenerationStepText] = useState(initialTask.stepText);
  const [generationError, setGenerationError] = useState<string | null>(
    initialTask.status === 'error' ? (initialTask.error || 'Wystąpił błąd podczas generowania przewodnika.') : null
  );
  const [activeGuide, setActiveGuide] = useState<StepByStepGuide | null>(initialResolvedGuide);

  const [currentStepIndex, setCurrentStepIndex] = useState(() =>
    isHelpGuideCompleted(initialResolvedGuide)
      ? Math.max(0, (initialResolvedGuide?.steps?.length || 1) - 1)
      : 0
  );
  const [isStuck, setIsStuck] = useState(false);
  const [isCompleted, setIsCompleted] = useState(() => isHelpGuideCompleted(initialResolvedGuide));
  const [isOnline, setIsOnline] = useState(networkService.isOnline());

  // Jawne śledzenie stanu każdego kroku procedury (Stage 7.2 & 7.3 — Completed vs Skipped vs Current)
  const [completedStepIndices, setCompletedStepIndices] = useState<Set<number>>(() => {
    const fromGuide = initialResolvedGuide?.completedSteps;
    return new Set(Array.isArray(fromGuide) ? fromGuide : []);
  });
  const [skippedStepIndices, setSkippedStepIndices] = useState<Set<number>>(() => {
    const fromGuide = initialResolvedGuide?.skippedSteps;
    return new Set(Array.isArray(fromGuide) ? fromGuide : []);
  });
  const [stepDetailsOpen, setStepDetailsOpen] = useState<Record<number, boolean>>({});
  const [stepExpansions, setStepExpansions] = useState<
    Record<
      number,
      {
        loading?: boolean;
        data?: any;
        isOpen?: boolean;
        error?: string;
      }
    >
  >({});
  const stepCardRef = useRef<HTMLDivElement>(null);
  const stepItemRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const [stepAnalysis, setStepAnalysis] = useState<Record<number, { detailedAnalysis: string; proTips: string[]; alternativePaths: string[]; commonPitfalls: string[] }>>({});
  const [analyzingStepIdx, setAnalyzingStepIdx] = useState<number | null>(null);
  const [cardDetailsOpen, setCardDetailsOpen] = useState<Record<string, boolean>>({});
  const [cardExpansions, setCardExpansions] = useState<HelpCardExpansionMap>(() =>
    buildInitialHelpCardExpansions(initialResolvedGuide)
  );
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<{ mode: 'all' } | { mode: 'single'; item: HelpHistoryItem } | null>(null);
  const [helpTab, setHelpTab] = useState<'new' | 'history'>(initialHelpNav?.helpTab || 'new');
  const [hoveredHelpTab, setHoveredHelpTab] = useState<'new' | 'history' | null>(null);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const helpDropdownRef = useRef<HTMLDivElement>(null);
  const examplesRef = useRef<HTMLDivElement>(null);
  const [isExamplesHighlighted, setIsExamplesHighlighted] = useState(false);

  const [helpHistory, setHelpHistory] = useState<HelpHistoryItem[]>(() => {
    return isLockedByMode ? [] : backgroundTaskService.getHelpHistory();
  });
  const [visibleHelpHistoryCount, setVisibleHelpHistoryCount] = useState(HELP_HISTORY_INITIAL_COUNT);
  const visible_helpHistory = useMemo(
    () => helpHistory.slice(0, visibleHelpHistoryCount),
    [helpHistory, visibleHelpHistoryCount]
  );
  const remainingHelpHistory = Math.max(0, helpHistory.length - visible_helpHistory.length);

  const mainContainerRef = useRef<HTMLElement | null>(null);
  const isMountedRef = useRef(true);

  // Stage 8: Integracje asystenta (Notatnik, Udostępnianie, Pobieranie, Czat AI)
  const [savedToNotebookIds, setSavedToNotebookIds] = useState<Set<string>>(new Set());
  const [isShared, setIsShared] = useState<boolean>(false);
  const [actionToast, setActionToast] = useState<{ message: string; type: 'success' | 'info' } | null>(null);
  const actionToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const effectiveUserScope = isLockedByMode ? 'non_personalized_ephemeral' : (profile?.id || authService.getCurrentAccount()?.id || 'guest');

  // Synchronizacja historii i reset paginacji przy zmianie użytkownika / profilu (Stage 9: Ścisła izolacja danych)
  useEffect(() => {
    setVisibleHelpHistoryCount(HELP_HISTORY_INITIAL_COUNT);
    setHelpHistory(isLockedByMode ? [] : backgroundTaskService.getHelpHistory());
    if (isLockedByMode) {
      setSelectedProfileArea(null);
    }
  }, [effectiveUserScope, isLockedByMode]);

  const showActionToast = (message: string, type: 'success' | 'info' = 'success') => {
    if (actionToastTimerRef.current) {
      clearTimeout(actionToastTimerRef.current);
    }
    setActionToast({ message, type });
    actionToastTimerRef.current = setTimeout(() => {
      setActionToast(null);
    }, 3500);
  };

  useEffect(() => {
    return () => {
      if (actionToastTimerRef.current) {
        clearTimeout(actionToastTimerRef.current);
      }
    };
  }, []);

  // Nasłuchiwanie klawisza Escape dla modala potwierdzenia usunięcia (sam panel '?' zarządza GlassHelpOverlay)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmDeleteTarget(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Płynne przewijanie i podświetlenie sekcji przykładów pytań (Priorytet 6.4)
  const scrollToExamples = () => {
    setIsExamplesHighlighted(true);
    if (mainContainerRef.current && examplesRef.current) {
      const container = mainContainerRef.current;
      const target = examplesRef.current;
      const containerRect = container.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const relativeTop = targetRect.top - containerRect.top + container.scrollTop;
      container.scrollTo({
        top: Math.max(0, relativeTop - 70),
        behavior: 'smooth'
      });
    }

    try {
      examplesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch {
      // fallback
    }

    setTimeout(() => {
      setIsExamplesHighlighted(false);
    }, 1500);
  };

  useEffect(() => {
    isMountedRef.current = true;
    const unsubNet = networkService.subscribe((online) => setIsOnline(online));
    const unsubTask = backgroundTaskService.subscribe(() => {
      if (!isMountedRef.current || isLockedByMode) return;
      const task = backgroundTaskService.getHelpTask();
      setIsGenerating(task.status === 'running');
      setIsTaskMinimized(task.isMinimized ?? false);
      setGenerationProgress(task.progress);
      setGenerationStepText(task.stepText);
      if (task.status === 'error') {
        setGenerationError(task.error || 'Wystąpił błąd podczas generowania przewodnika.');
      } else {
        setGenerationError(null);
      }
      if (task.status === 'completed' && task.guide) {
        const safeSteps = Array.isArray(task.guide.steps) && task.guide.steps.length > 0
          ? task.guide.steps.map((st, idx) => ({
              ...st,
              stepNumber: st.stepNumber || idx + 1,
              title: st.title || `Etap ${idx + 1}`,
              instructions: st.instructions || 'Brak dodatkowych instrukcji.',
              troubleshootingTip: st.troubleshootingTip || 'W razie pytań rozwiń ten krok z AI.'
            }))
          : [
              {
                stepNumber: 1,
                title: 'Wprowadzenie i realizacja zagadnienia',
                instructions: task.guide.simplifiedExplanation || 'Zapoznaj się z omówieniem tematu.',
                troubleshootingTip: 'Skorzystaj z rozwinięcia AI, aby uzyskać dodatkowe wskazówki.'
              }
            ];
        const normalizedGuide: StepByStepGuide = {
          ...task.guide,
          steps: safeSteps
        };
        setActiveGuide((prev) => {
          if (prev?.id === normalizedGuide.id) return prev;
          const guideDone = isHelpGuideCompleted(normalizedGuide);
          setCurrentStepIndex(guideDone ? Math.max(0, safeSteps.length - 1) : 0);
          setCompletedStepIndices(new Set(normalizedGuide.completedSteps || []));
          setSkippedStepIndices(new Set(normalizedGuide.skippedSteps || []));
          setStepExpansions({});
          setStepDetailsOpen({});
          setStepAnalysis({});
          setCardExpansions(buildInitialHelpCardExpansions(normalizedGuide));
          setIsStuck(false);
          setIsCompleted(guideDone);
          return normalizedGuide;
        });
        setHelpTab('new');
        setTimeout(() => {
          mainContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        }, 50);
      }
      setHelpHistory(backgroundTaskService.getHelpHistory());
    });

    return () => {
      isMountedRef.current = false;
      unsubNet();
      unsubTask();
    };
  }, []);

  const activeCategoryObj = useMemo(() => {
    return CATEGORIES.find((c) => c.id === selectedCategory) || CATEGORIES[0];
  }, [selectedCategory]);

  const filteredCategories = useMemo(() => {
    const query = categorySearch.trim().toLowerCase();
    return CATEGORIES.filter((cat) => {
      const matchesGroup =
        selectedCategoryGroup === 'all' ||
        cat.group === selectedCategoryGroup ||
        (selectedCategoryGroup === 'wszystko' && cat.group === 'wszystko');
      if (!matchesGroup) return false;
      if (!query) return true;
      const matchesLabel = cat.label.toLowerCase().includes(query);
      const matchesExamples = cat.placeholderExamples.some((ex) => ex.toLowerCase().includes(query));
      return matchesLabel || matchesExamples;
    });
  }, [categorySearch, selectedCategoryGroup]);

  useEffect(() => {
    setVisibleCategoryCount(10);
  }, [categorySearch, selectedCategoryGroup]);

  const categoriesToShow = useMemo(() => {
    return filteredCategories.slice(0, visibleCategoryCount);
  }, [filteredCategories, visibleCategoryCount]);

  const [currentProfile, setCurrentProfile] = useState<UserProfile>(() => {
    return profile || profileService.getProfile();
  });

  useEffect(() => {
    if (profile) {
      setCurrentProfile(profile);
    }
  }, [profile]);

  useEffect(() => {
    const unsub = profileService.subscribe((updated) => {
      setCurrentProfile(updated);
    });
    return () => unsub();
  }, []);

  const [personalizationMode, setPersonalizationMode] = useState<'profile' | 'interests' | 'mixed'>('mixed');

  const profileAreas = useMemo(() => {
    if (isLockedByMode) return [];
    return ProfileThematicResolver.deriveProfileAreas(currentProfile);
  }, [currentProfile, isLockedByMode]);

  const interestAreas = useMemo(() => {
    if (isLockedByMode) return [];
    return ProfileThematicResolver.deriveInterestAreas(currentProfile);
  }, [currentProfile, isLockedByMode]);

  const mixedAreas = useMemo(() => {
    if (isLockedByMode) return [];
    return ProfileThematicResolver.deriveMixedAreas(currentProfile);
  }, [currentProfile, isLockedByMode]);

  const currentActiveAreas = useMemo(() => {
    if (personalizationMode === 'profile') return profileAreas;
    if (personalizationMode === 'interests') return interestAreas;
    return mixedAreas;
  }, [personalizationMode, profileAreas, interestAreas, mixedAreas]);

  const [selectedProfileArea, setSelectedProfileArea] = useState<ProfileThematicArea | null>(() => {
    if (!initialHelpNav?.selectedProfileAreaId) return null;
    const allAreas = [
      ...ProfileThematicResolver.deriveProfileAreas(currentProfile),
      ...ProfileThematicResolver.deriveInterestAreas(currentProfile),
      ...ProfileThematicResolver.deriveMixedAreas(currentProfile)
    ];
    return allAreas.find((a) => a.id === initialHelpNav.selectedProfileAreaId) || null;
  });

  const sessionGuidesCacheRef = useRef<Map<string, StepByStepGuide>>(new Map());
  if (activeGuide?.id) {
    sessionGuidesCacheRef.current.set(activeGuide.id, activeGuide);
  }
  const lastAppliedHelpSigRef = useRef<string | null>(null);
  const hasSyncedInitialRouteRef = useRef(false);
  const prevHelpSubRouteRef = useRef<string | null | undefined>(undefined);

  useScrollHistoryRestoration(mainContainerRef, 'help', {
    routeKey: `${helpTab}|${selectedCategoryGroup}|${selectedCategory}|${selectedProfileArea?.id || ''}|${activeGuide?.id || ''}`,
    resetOnPush: (snap, prev) =>
      Boolean(snap.subRoute?.startsWith('guide/')) ||
      snap.subRoute === 'history' ||
      prev?.subRoute === 'history' ||
      Boolean(prev?.subRoute?.startsWith('guide/'))
  });

  // Synchronizacja zagnieżdżonej nawigacji Centrum Pomocy z navigationHistory (Stage 2, 4 & 7)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (navigationHistory.isApplyingExternalNavigation()) return;
    const subRoute = buildHelpSubRoute({
      helpTab,
      activeGuideId: activeGuide?.id || null,
      selectedCategoryGroup,
      selectedCategory,
      selectedProfileAreaId: !isLockedByMode && selectedProfileArea ? selectedProfileArea.id : null
    });
    const currentSig = `${subRoute ?? ''}|${categorySearch}`;
    if (lastAppliedHelpSigRef.current !== null) {
      const expected = lastAppliedHelpSigRef.current;
      lastAppliedHelpSigRef.current = null;
      if (currentSig === expected) {
        prevHelpSubRouteRef.current = subRoute;
        return;
      }
    }
    const nestedState: Record<string, unknown> = {
      helpTab,
      guideId: activeGuide?.id || null,
      selectedCategoryGroup,
      selectedCategory,
      selectedProfileAreaId: !isLockedByMode && selectedProfileArea ? selectedProfileArea.id : null,
      ...(categorySearch.trim() ? { categorySearch } : {})
    };
    const subRouteChanged = prevHelpSubRouteRef.current !== subRoute;
    prevHelpSubRouteRef.current = subRoute;
    // Zmiany samej wyszukiwarki kategorii aktualizują bieżący wpis ('replace') bez dokładania duplikatu za każde naciśnięcie klawisza
    const mode = !hasSyncedInitialRouteRef.current || !subRouteChanged ? 'replace' : 'push';
    hasSyncedInitialRouteRef.current = true;
    navigationHistory.syncModuleRoute('help', { subRoute, nestedState }, mode);
  }, [
    helpTab,
    activeGuide?.id,
    selectedCategoryGroup,
    selectedCategory,
    selectedProfileArea,
    categorySearch,
    isLockedByMode
  ]);

  useEffect(() => {
    return navigationHistory.subscribe((snap, meta) => {
      if (snap.tab !== 'help') return;
      if (meta.source !== 'popstate' && meta.source !== 'hashchange' && meta.source !== 'init') return;

      const parsed = parseHelpSubRoute(snap.subRoute, snap.nestedState);
      let nextGuide: StepByStepGuide | null = null;
      let repairedMissing = false;

      if (parsed.activeGuideId) {
        const currentHist = isLockedByMode ? [] : backgroundTaskService.getHelpHistory();
        const fromHist = currentHist.find(
          (item) => item.id === parsed.activeGuideId || item.guide?.id === parsed.activeGuideId
        );
        if (fromHist?.guide) {
          nextGuide = fromHist.guide;
        } else {
          const fromCache = sessionGuidesCacheRef.current.get(parsed.activeGuideId);
          if (fromCache && (isLockedByMode || currentHist.length === 0 || currentHist.some((h) => h.guide?.id === parsed.activeGuideId))) {
            nextGuide = fromCache;
          } else {
            repairedMissing = true;
          }
        }
      }

      const targetTab = repairedMissing && !isLockedByMode ? 'history' : parsed.helpTab;
      const targetGroup = parsed.selectedCategoryGroup || 'all';
      const targetCat = parsed.selectedCategory || 'wszystko';
      const targetArea =
        parsed.selectedProfileAreaId && !isLockedByMode
          ? currentActiveAreas.find((a) => a.id === parsed.selectedProfileAreaId) ||
            profileAreas.find((a) => a.id === parsed.selectedProfileAreaId) ||
            interestAreas.find((a) => a.id === parsed.selectedProfileAreaId) ||
            mixedAreas.find((a) => a.id === parsed.selectedProfileAreaId) ||
            null
          : null;
      const restoredSearch =
        typeof snap.nestedState?.categorySearch === 'string' ? snap.nestedState.categorySearch : '';
      const targetSubRoute = buildHelpSubRoute({
        helpTab: targetTab,
        activeGuideId: nextGuide?.id || null,
        selectedCategoryGroup: targetGroup,
        selectedCategory: targetCat,
        selectedProfileAreaId: !isLockedByMode && targetArea ? targetArea.id : null
      });

      prevHelpSubRouteRef.current = targetSubRoute;
      lastAppliedHelpSigRef.current = `${targetSubRoute ?? ''}|${restoredSearch}`;
      setHelpTab(targetTab);
      setSelectedCategoryGroup(targetGroup);
      setSelectedCategory(targetCat);
      setCategorySearch(restoredSearch);
      setIsCategorySearchOpen(restoredSearch.length > 0);
      setSelectedProfileArea(targetArea);

      if (nextGuide) {
        setActiveGuide(nextGuide);
        setCardExpansions(buildInitialHelpCardExpansions(nextGuide));
        const guideDone = isHelpGuideCompleted(nextGuide);
        setCurrentStepIndex(guideDone ? Math.max(0, (nextGuide.steps?.length || 1) - 1) : 0);
        setIsCompleted(guideDone);
      } else {
        setActiveGuide(null);
      }

      if (repairedMissing) {
        navigationHistory.replaceView({
          tab: 'help',
          subRoute: isLockedByMode ? null : 'history',
          nestedState: { helpTab: isLockedByMode ? 'new' : 'history' }
        });
      }
    });
  }, [isLockedByMode, currentActiveAreas, profileAreas, interestAreas, mixedAreas]);

  // Ścisłe wzajemne wykluczanie wyboru kategorii dziedzinowej i spersonalizowanego obszaru (Priorytet 6.2)
  const handleSelectCategory = (catId: string) => {
    soundEffects.play('click');
    setSelectedCategory(catId);
    setSelectedProfileArea(null);
    if (displayedExamples.some((ex) => ex.trim() === problemDescription.trim())) {
      setProblemDescription('');
    }
    scrollToExamples();
  };

  const handleSelectProfileArea = (area: ProfileThematicArea) => {
    soundEffects.play('click');
    if (selectedProfileArea?.id === area.id) {
      setSelectedProfileArea(null);
      setSelectedCategory('wszystko');
    } else {
      setSelectedProfileArea(area);
      setSelectedCategory(''); // Wyczyszczenie kategorii ogólnej — brak sprzecznych stanów
    }
    if (displayedExamples.some((ex) => ex.trim() === problemDescription.trim())) {
      setProblemDescription('');
    }
    scrollToExamples();
  };

  // Ulepszanie opisu zapytania z AI (Popraw z AI)
  const handleRefineQueryWithAI = async () => {
    if (!problemDescription.trim() || isRefiningQuery) return;
    soundEffects.play('click');
    setIsRefiningQuery(true);
    try {
      const refined = await aiService.refineHelpQuery(
        problemDescription,
        (isLockedByMode ? undefined : selectedProfileArea?.name) || activeCategoryObj.label || selectedCategory,
        isLockedByMode ? undefined : currentProfile
      );
      if (refined && isMountedRef.current) {
        setProblemDescription(refined);
        soundEffects.play('generationComplete');
      }
    } catch (e) {
      console.warn('Błąd ulepszania zapytania z AI:', e);
    } finally {
      if (isMountedRef.current) {
        setIsRefiningQuery(false);
      }
    }
  };

  // Dynamiczne przykłady pytań (Priorytet 6.1)
  const displayedExamples = useMemo(() => {
    if (!isLockedByMode && selectedProfileArea) {
      return selectedProfileArea.exampleQuestions;
    }
    return activeCategoryObj.placeholderExamples;
  }, [isLockedByMode, selectedProfileArea, activeCategoryObj]);

  // Obsługa dodawania załączników plików i screenshotów (Etap 4)
  const handleFilesAdded = (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (!fileArray.length) return;

    const maxTotal = 5;
    const remainingSlots = maxTotal - attachments.length;
    if (remainingSlots <= 0) {
      soundEffects.play('quizIncorrect');
      return;
    }

    const filesToProcess = fileArray.slice(0, remainingSlots);

    filesToProcess.forEach((file) => {
      // Limit 10MB per plik
      if (file.size > 10 * 1024 * 1024) {
        soundEffects.play('quizIncorrect');
        return;
      }

      const reader = new FileReader();
      const isImage = file.type.startsWith('image/');

      reader.onload = (loadEvent) => {
        const url = (loadEvent.target?.result as string) || '';
        const newAttachment: Attachment = {
          id: `att-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
          name: file.name || (isImage ? 'zrzut-ekranu.png' : 'zalacznik.dat'),
          type: isImage ? 'image' : 'file',
          size: file.size,
          url
        };
        setAttachments((prev) => [...prev, newAttachment]);
        soundEffects.play('pop');
      };
      reader.readAsDataURL(file);
    });
  };

  const handleRemoveAttachment = (idOrIndex: string | number) => {
    soundEffects.play('click');
    setAttachments((prev) =>
      prev.filter((att, idx) => (att.id ? att.id !== idOrIndex : idx !== idOrIndex))
    );
  };

  const handlePaste = (e: React.ClipboardEvent | ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.indexOf('image') !== -1) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      handleFilesAdded(files);
    }
  };

  // Globalny nasłuchiwacz Ctrl+V dla zrzutów ekranu w sekcji pomocy
  useEffect(() => {
    if (helpTab !== 'new' || activeGuide) return;
    const handleGlobalPaste = (e: ClipboardEvent) => {
      const activeEl = document.activeElement;
      if (activeEl && activeEl.tagName === 'INPUT' && (activeEl as HTMLInputElement).type === 'text') {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      const hasImage = Array.from(items).some((item) => item.type.includes('image'));
      if (hasImage) {
        handlePaste(e);
      }
    };
    window.addEventListener('paste', handleGlobalPaste);
    return () => window.removeEventListener('paste', handleGlobalPaste);
  }, [helpTab, activeGuide, attachments.length]);

  const handleMinimize = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    soundEffects.play('click');
    setIsTaskMinimized(true);
    if (!isLockedByMode) {
      backgroundTaskService.minimizeHelpTask(true);
    }
  };

  const handleRestore = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    soundEffects.play('click');
    setIsTaskMinimized(false);
    if (!isLockedByMode) {
      backgroundTaskService.minimizeHelpTask(false);
    }
  };

  const handleSubmit = async (queryText?: string) => {
    const textToSubmit = (queryText || problemDescription).trim() ||
      (attachments.length > 0 ? `Analiza dołączonych materiałów: ${attachments.map((a) => a.name).join(', ')}` : '');
    if ((!textToSubmit && attachments.length === 0) || isGenerating) return;

    soundEffects.playProcessStart();
    setIsTaskMinimized(false);
    setGenerationError(null);
    if (!isLockedByMode) {
      backgroundTaskService.minimizeHelpTask(false);
      backgroundTaskService.startHelpTask(textToSubmit, attachments);
    }
    setIsGenerating(true);
    setGenerationProgress(5);
    setGenerationStepText('Analizuję cel procedury i kontekst problemu...');

    // Płynna, stopniowo zwalniająca pętla postępu do 92% przed zakończeniem przez backend
    let currentPct = 5;
    const progressTimer = setInterval(() => {
      if (currentPct < 40) {
        currentPct = Math.min(92, currentPct + Math.floor(Math.random() * 5) + 4);
      } else if (currentPct < 75) {
        currentPct = Math.min(92, currentPct + Math.floor(Math.random() * 3) + 2);
      } else if (currentPct < 92) {
        currentPct = Math.min(92, currentPct + 1);
      }
      let stepMsg = 'Analizuję cel procedury i kontekst problemu...';
      if (currentPct > 65) stepMsg = 'Składam dynamiczne kafelki wiedzy i wieloetapowy przewodnik...';
      else if (currentPct > 35) stepMsg = 'Opracowuję bezpieczne zalecenia, przykłady i pro-tipy...';
      else if (currentPct > 15) stepMsg = 'Weryfikuję oficjalne źródła i optymalne ścieżki...';

      if (isMountedRef.current) {
        setGenerationProgress(currentPct);
        setGenerationStepText(stepMsg);
      }
      if (!isLockedByMode) {
        backgroundTaskService.updateHelpProgress(currentPct, stepMsg);
      }
    }, 220);

    try {
      const contextAreaName = !isLockedByMode && selectedProfileArea ? selectedProfileArea.name : activeCategoryObj.label;
      const guide = await aiService.getGuide(textToSubmit, isLockedByMode ? undefined : profile, contextAreaName, attachments);
      clearInterval(progressTimer);

      const normalizedSteps = Array.isArray(guide?.steps) && guide.steps.length > 0
        ? guide.steps.map((st, idx) => ({
            ...st,
            stepNumber: st.stepNumber || idx + 1,
            title: st.title || `Etap ${idx + 1}`,
            instructions: st.instructions || 'Brak dodatkowych instrukcji.',
            troubleshootingTip: st.troubleshootingTip || 'W razie pytań rozwiń ten krok z AI.'
          }))
        : [
            {
              stepNumber: 1,
              title: 'Wprowadzenie i realizacja zagadnienia',
              instructions: guide?.simplifiedExplanation || 'Zapoznaj się z omówieniem tematu.',
              troubleshootingTip: 'Skorzystaj z rozwinięcia AI, aby uzyskać dodatkowe wskazówki.'
            }
          ];

      const assistanceId = guide?.assistanceId || (guide?.id ? guide.id.replace(/^guide-/, 'asst_') : `asst_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
      const safeGuide: StepByStepGuide = {
        ...guide,
        id: guide?.id || `guide-${assistanceId}`,
        assistanceId,
        cards: guide?.cards,
        attachments: guide?.attachments || (attachments.length > 0 ? attachments : undefined),
        steps: normalizedSteps,
        createdAt: guide?.createdAt || new Date().toISOString()
      };

      if (isMountedRef.current) {
        setGenerationProgress(100);
        setGenerationStepText('100% — Przewodnik gotowy!');
      }
      if (!isLockedByMode) {
        backgroundTaskService.updateHelpProgress(100, '100% — Przewodnik gotowy!');
      }
      await new Promise((r) => setTimeout(r, 320));

      soundEffects.playStageComplete();
      triggerSuccessConfetti();
      if (!isLockedByMode) {
        backgroundTaskService.completeHelpTask(safeGuide);
      }
      if (isMountedRef.current) {
        setActiveGuide(safeGuide);
        setCurrentStepIndex(0);
        setCompletedStepIndices(new Set());
        setSkippedStepIndices(new Set());
        setStepExpansions({});
        setStepDetailsOpen({});
        setStepAnalysis({});
        setCardExpansions({});
        setIsStuck(false);
        setIsCompleted(false);
        setHelpTab('new');
        if (!isLockedByMode) {
          onAddXP?.(20);
        }

        setTimeout(() => {
          mainContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        }, 50);
      }
    } catch (err: any) {
      clearInterval(progressTimer);
      const errMsg = err?.message || 'Nie udało się wygenerować przewodnika. Sprawdź połączenie i spróbuj ponownie.';
      if (isMountedRef.current) {
        setGenerationProgress(0);
        setGenerationStepText('Wystąpił błąd podczas generowania przewodnika.');
        setGenerationError(errMsg);
      }
      if (!isLockedByMode) {
        backgroundTaskService.failHelpTask(errMsg);
      }
      console.error(err);
    } finally {
      if (isMountedRef.current) {
        setIsGenerating(false);
      }
    }
  };

  const handleDeleteHistoryItem = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isLockedByMode) return;
    backgroundTaskService.deleteHelpHistoryItem(id);
    setHelpHistory(backgroundTaskService.getHelpHistory());
    setConfirmDeleteTarget(null);
    showActionToast('Usunięto przewodnik z historii.');
  };

  const handleClearAllHistory = () => {
    if (isLockedByMode) return;
    backgroundTaskService.clearHelpHistory();
    setHelpHistory([]);
    setConfirmDeleteTarget(null);
    showActionToast('Wyczyszczono całą historię procedur.');
  };

  // Stage 9: Akcje historii powiązane z assistanceId (Zapisz w notatniku, Udostępnij, Pobierz)
  const handleSaveHistoryItemToNotebook = (guide: StepByStepGuide, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isLockedByMode) return;
    soundEffects.play('click');
    const res = saveGuideToNotebook(guide, effectiveUserScope);
    if (res.success) {
      setSavedToNotebookIds((prev) => {
        const next = new Set(prev);
        if (guide.id) next.add(guide.id);
        if (guide.assistanceId) next.add(guide.assistanceId);
        return next;
      });
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        try {
          navigator.clipboard.writeText(generateGuideMarkdown(guide));
        } catch {}
      }
      showActionToast(
        res.isUpdate
          ? 'Przewodnik zaktualizowano w notatniku i skopiowano do schowka!'
          : 'Przewodnik zapisany w notatniku i skopiowany do schowka!'
      );
    } else {
      showActionToast('Nie udało się zapisać w notatniku.', 'info');
    }
  };

  const handleShareHistoryItem = async (guide: StepByStepGuide, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    soundEffects.play('click');
    try {
      const shareRes = await aiService.shareHelpGuide(guide);
      if (shareRes?.shareUrl && typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareRes.shareUrl);
        showActionToast('Link do udostępnienia został skopiowany do schowka!');
      } else {
        showActionToast('Nie udało się wygenerować linku do udostępnienia.', 'info');
      }
    } catch {
      showActionToast('Błąd podczas generowania linku udostępnienia.', 'info');
    }
  };

  const handleDownloadHistoryItem = (guide: StepByStepGuide, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    soundEffects.play('click');
    try {
      downloadGuideAsMarkdown(guide);
      showActionToast('Pobrano czysty dokument przewodnika (.md)!');
    } catch {
      showActionToast('Nie udało się pobrać pliku.', 'info');
    }
  };

  const handleLoadHistoryGuide = (item: HelpHistoryItem) => {
    setActiveGuide(item.guide);
    setStepAnalysis({});
    setCardExpansions(buildInitialHelpCardExpansions(item.guide));
    setCardDetailsOpen({});
    setIsStuck(false);

    const initialCompleted = Array.isArray(item.guide?.completedSteps)
      ? item.guide.completedSteps
      : item.completed
      ? (item.guide?.steps || []).map((_, i) => i)
      : [];
    const initialSkipped = Array.isArray(item.guide?.skippedSteps)
      ? item.guide.skippedSteps
      : [];
    setCompletedStepIndices(new Set(initialCompleted));
    setSkippedStepIndices(new Set(initialSkipped));
    setStepExpansions({});
    setStepDetailsOpen({});

    if (item.completed) {
      setCurrentStepIndex(Math.max(0, (item.guide?.steps?.length || 1) - 1));
      setIsCompleted(true);
    } else {
      setCurrentStepIndex(0);
      setIsCompleted(false);
    }
    setHelpTab('new');
  };

  const handleAnalyzeStepByIndex = async (stepIdx: number) => {
    if (!activeGuide) return;
    const step = activeGuide.steps[stepIdx];
    if (!step || analyzingStepIdx !== null) return;

    setAnalyzingStepIdx(stepIdx);
    try {
      const res = await aiService.deepenGuideStep(
        step,
        activeGuide.title,
        isLockedByMode ? undefined : profile,
        activeGuide.id,
        activeGuide.assistanceId
      );
      setStepAnalysis((prev) => ({ ...prev, [stepIdx]: res }));
    } catch (e) {
      console.error('Błąd analizy kroku:', e);
    } finally {
      setAnalyzingStepIdx(null);
    }
  };

  /**
   * Stage 6.1 — Natychmiastowe rozwijanie/zwijanie przygotowanych szczegółów (Więcej szczegółów)
   */
  const handleToggleCardDetails = (cardKey: string) => {
    soundEffects.play('click');
    setCardDetailsOpen((prev) => ({
      ...prev,
      [cardKey]: !prev[cardKey]
    }));
  };

  /**
   * Stage 6.2 — Autentyczna operacja pogłębiania z AI dla wybranego kafelka (Pogłębiaj z AI)
   */
  const handleDeepenCardWithAI = async (
    cardKey: string,
    cardData: {
      id?: string;
      title: string;
      category?: string;
      summary?: string;
      content: string;
      details?: string;
      items?: string[];
      deepenedAnalysis?: DeepenedAnalysis | string;
    }
  ) => {
    if (!activeGuide) return;

    // Zabezpieczenie przed wielokrotnym klikaniem podczas trwającego zapytania (Stage 6.4)
    if (cardExpansions[cardKey]?.loading) return;

    const existingExp = cardExpansions[cardKey];
    const hasData = existingExp?.data || existingExp?.text || cardData.deepenedAnalysis;

    // Jeśli analiza została już wygenerowana — przełącz wyłącznie widoczność
    if (hasData && !existingExp?.error) {
      soundEffects.play('click');
      setCardExpansions((prev) => {
        const cur = prev[cardKey];
        const initialData =
          cur?.data ||
          (typeof cardData.deepenedAnalysis === 'object' ? (cardData.deepenedAnalysis as DeepenedAnalysis) : undefined);
        const initialText =
          cur?.text || (typeof cardData.deepenedAnalysis === 'string' ? cardData.deepenedAnalysis : undefined);
        const nextIsOpen = cur ? !cur.isOpen : false;

        return {
          ...prev,
          [cardKey]: {
            ...cur,
            data: initialData,
            text: initialText,
            isOpen: nextIsOpen
          }
        };
      });
      return;
    }

    // Uruchomienie autentycznego wywołania backendu AI
    soundEffects.play('click');
    setCardExpansions((prev) => ({
      ...prev,
      [cardKey]: { loading: true, isOpen: true, error: undefined }
    }));

    try {
      // Pobranie poprzednich rozwinięć w tym planie dla zachowania spójności (Stage 6.2)
      const previousExpansions = (activeGuide.cards || [])
        .filter((c) => c.id !== (cardData.id || cardKey) && (c.deepenedAnalysis || cardExpansions[c.id]?.data))
        .map((c) => ({
          cardId: c.id,
          title: c.title,
          summary: c.summary
        }));

      const cardPayload: AssistanceCard = {
        id: cardData.id || cardKey,
        title: cardData.title,
        category: cardData.category || 'general',
        summary: cardData.summary || '',
        content: cardData.content || '',
        details: cardData.details,
        items: cardData.items
      };

      const result = await aiService.deepenAssistanceCard(
        cardPayload,
        activeGuide.title,
        isLockedByMode ? undefined : profile,
        activeGuide.assistanceId,
        activeGuide.title,
        previousExpansions
      );

      // Zapis w stanie lokalnym
      setCardExpansions((prev) => ({
        ...prev,
        [cardKey]: {
          loading: false,
          data: result,
          isOpen: true
        }
      }));

      // Zapis w aktywnym przewodniku
      setActiveGuide((prev) => {
        if (!prev) return prev;
        const currentCards = prev.cards || [];
        const updatedCards = currentCards.map((c) =>
          c.id === (cardData.id || cardKey) ? { ...c, deepenedAnalysis: result } : c
        );
        return {
          ...prev,
          cards: updatedCards
        };
      });

      // Trwałe utrwalenie w backgroundTaskService i historii (Stage 6.2)
      if (!isLockedByMode) {
        backgroundTaskService.updateHelpCardDeepening(
          activeGuide.assistanceId || activeGuide.id,
          cardData.id || cardKey,
          result,
          profile?.id
        );
      }

      soundEffects.play('quizCorrect');
    } catch (err: any) {
      console.error('Błąd pogłębiania kafelka z AI:', err);
      setCardExpansions((prev) => ({
        ...prev,
        [cardKey]: {
          loading: false,
          isOpen: true,
          error: 'Nie udało się pogłębić analizy z AI. Sprawdź połączenie i spróbuj ponownie.'
        }
      }));
      soundEffects.play('quizIncorrect');
    }
  };

  /**
   * Stage 7.2 — Jawne zatwierdzenie ukończenia bieżącego kroku procedury
   */
  const handleCompleteCurrentStep = () => {
    if (!activeGuide) return;
    soundEffects.play('quizCorrect');
    setIsStuck(false);

    const nextCompleted = new Set(completedStepIndices);
    nextCompleted.add(currentStepIndex);
    setCompletedStepIndices(nextCompleted);

    const nextSkipped = new Set(skippedStepIndices);
    nextSkipped.delete(currentStepIndex);
    setSkippedStepIndices(nextSkipped);

    // Trwały zapis stanu ukończonych kroków (Stage 7.2)
    if (!isLockedByMode) {
      backgroundTaskService.updateHelpStepCompletion(
        activeGuide.assistanceId || activeGuide.id,
        Array.from(nextCompleted),
        Array.from(nextSkipped),
        profile?.id
      );
    }

    if (currentStepIndex + 1 < activeGuide.steps.length) {
      const nextIdx = currentStepIndex + 1;
      setCurrentStepIndex(nextIdx);
      requestAnimationFrame(() => {
        if (stepCardRef.current) {
          stepCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    } else {
      setIsCompleted(true);
      if (!isLockedByMode) {
        backgroundTaskService.markHelpHistoryCompleted(activeGuide.id, true);
        setHelpHistory(backgroundTaskService.getHelpHistory());
      }
      triggerSuccessConfetti();
    }
  };

  /**
   * Stage 7.3 — Jawne pominięcie bieżącego kroku procedury (oznaczenie jako Skipped z ikoną X)
   */
  const handleSkipCurrentStep = () => {
    if (!activeGuide) return;
    soundEffects.play('click');
    setIsStuck(false);

    // Krok nie staje się ukończony — zostaje jawnie oznaczony jako pominięty
    const nextSkipped = new Set(skippedStepIndices);
    nextSkipped.add(currentStepIndex);
    setSkippedStepIndices(nextSkipped);

    const nextCompleted = new Set(completedStepIndices);
    nextCompleted.delete(currentStepIndex);
    setCompletedStepIndices(nextCompleted);

    // Trwały zapis stanu pominiętych kroków (Stage 7.3)
    if (!isLockedByMode) {
      backgroundTaskService.updateHelpStepCompletion(
        activeGuide.assistanceId || activeGuide.id,
        Array.from(nextCompleted),
        Array.from(nextSkipped),
        profile?.id
      );
    }

    if (currentStepIndex + 1 < activeGuide.steps.length) {
      const nextIdx = currentStepIndex + 1;
      setCurrentStepIndex(nextIdx);
      requestAnimationFrame(() => {
        if (stepCardRef.current) {
          stepCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    } else {
      setIsCompleted(true);
      if (!isLockedByMode) {
        backgroundTaskService.markHelpHistoryCompleted(activeGuide.id, true);
        setHelpHistory(backgroundTaskService.getHelpHistory());
      }
    }
  };

  /**
   * Stage 7.4 — Bezpieczna nawigacja do dowolnego kroku procedury bez przypadkowego zaliczania
   */
  const handleNavigateToStep = (targetIdx: number) => {
    if (!activeGuide || targetIdx < 0 || targetIdx >= activeGuide.steps.length) return;
    soundEffects.play('click');
    setIsStuck(false);

    // Jeśli użytkownik przeskakuje do przodu ponad nieukończonymi krokami, oznacz je jako pominięte (Skipped)
    if (targetIdx > currentStepIndex) {
      const nextSkipped = new Set(skippedStepIndices);
      const nextCompleted = new Set(completedStepIndices);
      for (let i = currentStepIndex; i < targetIdx; i++) {
        if (!completedStepIndices.has(i)) {
          nextSkipped.add(i);
          nextCompleted.delete(i);
        }
      }
      setSkippedStepIndices(nextSkipped);
      setCompletedStepIndices(nextCompleted);
      if (!isLockedByMode) {
        backgroundTaskService.updateHelpStepCompletion(
          activeGuide.assistanceId || activeGuide.id,
          Array.from(nextCompleted),
          Array.from(nextSkipped),
          profile?.id
        );
      }
    }

    setCurrentStepIndex(targetIdx);

    // Płynne przewinięcie do widoku wybranego etapu
    requestAnimationFrame(() => {
      if (stepCardRef.current) {
        stepCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  };

  /**
   * Stage 7.2 — Przełączenie ukończenia konkretnego kroku
   */
  const handleToggleStepCompletion = (sIdx: number) => {
    if (!activeGuide) return;
    soundEffects.play('click');
    const nextCompleted = new Set(completedStepIndices);
    const nextSkipped = new Set(skippedStepIndices);

    if (nextCompleted.has(sIdx)) {
      nextCompleted.delete(sIdx);
    } else {
      nextCompleted.add(sIdx);
      nextSkipped.delete(sIdx);
    }

    setCompletedStepIndices(nextCompleted);
    setSkippedStepIndices(nextSkipped);

    if (!isLockedByMode) {
      backgroundTaskService.updateHelpStepCompletion(
        activeGuide.assistanceId || activeGuide.id,
        Array.from(nextCompleted),
        Array.from(nextSkipped),
        profile?.id
      );
    }
  };

  /**
   * Stage 7.5 — Natychmiastowe rozwijanie/zwijanie przygotowanych szczegółów kroku procedury
   */
  const handleToggleStepDetails = (stepIdx: number) => {
    soundEffects.play('click');
    setStepDetailsOpen((prev) => ({
      ...prev,
      [stepIdx]: !prev[stepIdx]
    }));
  };

  /**
   * Stage 7.5 — Autentyczne pogłębianie wybranego kroku procedury z AI
   */
  const handleDeepenStepWithAI = async (stepIdx: number) => {
    if (!activeGuide) return;
    const step = activeGuide.steps[stepIdx];
    if (!step) return;

    // Blokada przed wielokrotnym klikaniem
    if (stepExpansions[stepIdx]?.loading) return;

    const existing = stepExpansions[stepIdx];
    if (existing?.data && !existing?.error) {
      soundEffects.play('click');
      setStepExpansions((prev) => ({
        ...prev,
        [stepIdx]: { ...prev[stepIdx], isOpen: !prev[stepIdx]?.isOpen }
      }));
      return;
    }

    soundEffects.play('click');
    setStepExpansions((prev) => ({
      ...prev,
      [stepIdx]: { loading: true, isOpen: true, error: undefined }
    }));

    try {
      // Poprzednie rozwinięcia kroków w tym planie dla spójności
      const previousExpansions = activeGuide.steps
        .filter((_, idx) => idx !== stepIdx && stepExpansions[idx]?.data)
        .map((s, idx) => ({
          stepNumber: s.stepNumber || idx + 1,
          title: s.title,
          summary: s.instructions
        }));

      const res = await aiService.deepenGuideStep(
        step,
        activeGuide.title,
        profile,
        activeGuide.id,
        activeGuide.assistanceId,
        previousExpansions
      );

      setStepExpansions((prev) => ({
        ...prev,
        [stepIdx]: {
          loading: false,
          data: res,
          isOpen: true
        }
      }));

      // Zapis do stepAnalysis (wsteczna kompatybilność)
      setStepAnalysis((prev) => ({ ...prev, [stepIdx]: res }));

      // Aktualizacja kroku w activeGuide
      setActiveGuide((prev) => {
        if (!prev) return prev;
        const updatedSteps = (prev.steps || []).map((s, i) =>
          i === stepIdx
            ? {
                ...s,
                deepenedExplanation: res.detailedAnalysis,
                deepenedAnalysis: res
              }
            : s
        );
        return { ...prev, steps: updatedSteps };
      });

      // Trwałe zapisanie w backgroundTaskService i historii (Stage 7.5)
      if (!isLockedByMode) {
        backgroundTaskService.updateHelpStepDeepening(
          activeGuide.assistanceId || activeGuide.id,
          step.stepNumber || stepIdx + 1,
          res,
          profile?.id
        );
      }

      soundEffects.play('quizCorrect');
    } catch (err: any) {
      console.error('Błąd pogłębiania kroku z AI:', err);
      setStepExpansions((prev) => ({
        ...prev,
        [stepIdx]: {
          loading: false,
          isOpen: true,
          error: 'Nie udało się pogłębić analizy tego kroku. Sprawdź połączenie i ponów próbę.'
        }
      }));
      soundEffects.play('quizIncorrect');
    }
  };

  /**
   * Helper statusu pojedynczego kroku (Stage 7.2 & 7.3)
   */
  const getStepStatus = (sIdx: number): 'completed' | 'current' | 'skipped' | 'not_started' => {
    if (sIdx === currentStepIndex) return 'current';
    if (skippedStepIndices.has(sIdx)) return 'skipped';
    if (completedStepIndices.has(sIdx)) return 'completed';
    return 'not_started';
  };

  const handleNextStep = () => {
    handleCompleteCurrentStep();
  };

  const handlePrevStep = () => {
    if (isCompleted && activeGuide) {
      setIsCompleted(false);
      setCurrentStepIndex(Math.max(0, activeGuide.steps.length - 1));
      return;
    }
    if (currentStepIndex > 0) {
      setCurrentStepIndex((idx) => idx - 1);
      setIsStuck(false);
      requestAnimationFrame(() => {
        if (stepCardRef.current) {
          stepCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    }
  };

  const handleReset = () => {
    if (!isLockedByMode) {
      backgroundTaskService.resetHelpTask();
    }
    setActiveGuide(null);
    setProblemDescription('');
    setCurrentStepIndex(0);
    setCompletedStepIndices(new Set());
    setSkippedStepIndices(new Set());
    setStepDetailsOpen({});
    setStepExpansions({});
    setStepAnalysis({});
    setCardExpansions({});
    setCardDetailsOpen({});
    setIsStuck(false);
    setIsCompleted(false);
  };

  const safeCurrentStepIndex = Math.min(
    Math.max(0, currentStepIndex),
    Math.max(0, (activeGuide?.steps?.length || 1) - 1)
  );
  const currentStep = activeGuide?.steps?.[safeCurrentStepIndex];
  const isAnalyzingStep = !!stepExpansions[safeCurrentStepIndex]?.loading || analyzingStepIdx === safeCurrentStepIndex;
  const handleAnalyzeCurrentStep = () => handleDeepenStepWithAI(safeCurrentStepIndex);

  // 4 Główne Akcje Asystenta Pomocy (Stage 8: Czat AI, Notatnik, Udostępnianie, Pobieranie)
  const isSavedToNotebook = useMemo(() => {
    if (!activeGuide) return false;
    const gId = activeGuide.id;
    const aId = activeGuide.assistanceId;
    if (gId && savedToNotebookIds.has(gId)) return true;
    if (aId && savedToNotebookIds.has(aId)) return true;
    return isGuideInNotebook(aId || gId, effectiveUserScope);
  }, [activeGuide, savedToNotebookIds, effectiveUserScope]);

  const handleContinueInChatAction = () => {
    if (!activeGuide || !onContinueInChat) return;
    soundEffects.play('click');
    const completedNumbers = Array.from(completedStepIndices).map(
      (idx) => activeGuide.steps[idx]?.stepNumber ?? idx + 1
    );
    const skippedNumbers = Array.from(skippedStepIndices).map(
      (idx) => activeGuide.steps[idx]?.stepNumber ?? idx + 1
    );
    onContinueInChat(
      {
        ...activeGuide,
        completedSteps: Array.from(completedStepIndices),
        skippedSteps: Array.from(skippedStepIndices)
      },
      safeCurrentStepIndex,
      completedNumbers,
      skippedNumbers
    );
  };

  const handleSaveToNotebookAction = async () => {
    if (!activeGuide || isLockedByMode) return;
    soundEffects.play('click');
    const res = saveGuideToNotebook(activeGuide, effectiveUserScope);
    if (res.success) {
      setSavedToNotebookIds((prev) => {
        const next = new Set(prev);
        if (activeGuide.id) next.add(activeGuide.id);
        if (activeGuide.assistanceId) next.add(activeGuide.assistanceId);
        return next;
      });
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        try {
          await navigator.clipboard.writeText(generateGuideMarkdown(activeGuide));
        } catch {
          // Schowek opcjonalny
        }
      }
      showActionToast(
        res.isUpdate
          ? 'Przewodnik zaktualizowano w notatniku i skopiowano do schowka!'
          : 'Przewodnik zapisany w notatniku i skopiowany do schowka!'
      );
    } else {
      showActionToast('Nie udało się zapisać w notatniku.', 'info');
    }
  };

  const handleShareGuideAction = async () => {
    if (!activeGuide || isLockedByMode) return;
    soundEffects.play('click');
    try {
      const shareRes = await aiService.shareHelpGuide(activeGuide);
      if (shareRes?.shareUrl && typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareRes.shareUrl);
        setIsShared(true);
        setTimeout(() => setIsShared(false), 3000);
        showActionToast('Link do udostępnienia został skopiowany do schowka!');
      } else {
        showActionToast('Nie udało się wygenerować linku do udostępnienia.', 'info');
      }
    } catch {
      showActionToast('Błąd podczas generowania linku udostępnienia.', 'info');
    }
  };

  const handleDownloadGuideAction = () => {
    if (!activeGuide) return;
    soundEffects.play('click');
    try {
      downloadGuideAsMarkdown(activeGuide);
      showActionToast('Pobrano czysty dokument przewodnika (.md)!');
    } catch {
      showActionToast('Nie udało się pobrać pliku.', 'info');
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full max-h-full min-h-0 relative overflow-hidden bg-transparent">
      {/* Subtelne, statyczne ilustracje wektorowe w tle: otwarta księga i pióro oraz kompas i inspiracja */}
      <div className="absolute top-1/2 right-8 -translate-y-1/2 pointer-events-none opacity-[0.045] select-none hidden lg:flex items-center gap-6">
        <BookOpen className="w-72 h-72 text-indigo-400" strokeWidth={0.75} shapeRendering="geometricPrecision" />
        <PenTool className="w-56 h-56 text-indigo-300 -rotate-12" strokeWidth={0.75} shapeRendering="geometricPrecision" />
      </div>
      <div className="absolute bottom-10 left-10 pointer-events-none opacity-[0.04] select-none hidden lg:flex items-center gap-5">
        <Compass className="w-56 h-56 text-sky-400 rotate-12" strokeWidth={0.75} shapeRendering="geometricPrecision" />
        <Lightbulb className="w-48 h-48 text-indigo-300 -rotate-6" strokeWidth={0.75} shapeRendering="geometricPrecision" />
      </div>

      {/* Komunikat o braku połączenia */}
      {!isOnline && (
        <div className="mx-3 sm:mx-6 my-2 bg-rose-500/20 border border-rose-500/30 rounded-2xl px-4 py-2 text-xs text-rose-300 flex items-center justify-center space-x-2 z-30">
          <WifiOff className="w-4 h-4" />
          <span>Brak połączenia z internetem. Moduł asystenta wymaga aktywnego połączenia sieciowego.</span>
        </div>
      )}

      {/* Główna zawartość bezpośrednio na stronie ze zintegrowanym pływającym menu */}
      <main
        ref={mainContainerRef}
        className="flex-1 px-3 sm:px-6 py-3 sm:py-4 bg-transparent overflow-y-auto"
      >
        {/* PŁYWAJĄCE TRANSLUCENT MENU KAPSUŁKA (~50% OPACITY) WEWNĄTRZ GŁÓWNEGO KONTENERA */}
        <div className={`sticky top-0 ${isHelpOpen ? 'z-50' : 'z-20'} pb-2 pointer-events-none mb-2`}>
          <div className="relative flex items-center justify-between gap-2 w-full">
            <div className="flex items-center gap-1.5 shrink-0 pointer-events-auto z-10">
              {onOpenSidebar && (
                <SidebarMenuButton onClick={onOpenSidebar} />
              )}
            </div>

            {/* Centrowana kapsułka Liquid Glass: Nowe zadanie | Historia — bez rozpychających marginesów mx-auto */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <motion.div
                role="tablist"
                aria-label="Widoki Asystenta Pomocy"
                layout
                transition={{ duration: 0.22, ease: [0.25, 0.1, 0.25, 1] }}
                className="pointer-events-auto flex items-center p-1 rounded-full bg-slate-900/40 backdrop-blur-2xl border border-white/10 shadow-[0_8px_32px_rgba(0,0,0,0.36),inset_0_1px_1px_rgba(255,255,255,0.08)] shrink-0"
              >
                <motion.button
                  role="tab"
                  aria-selected={helpTab === 'new'}
                  layout
                  type="button"
                  onMouseEnter={() => setHoveredHelpTab('new')}
                  onMouseLeave={() => setHoveredHelpTab(null)}
                  onClick={() => {
                    soundEffects.play('nav');
                    setHelpTab('new');
                  }}
                  transition={{ duration: 0.22, ease: [0.25, 0.1, 0.25, 1] }}
                  title="Nowe zadanie"
                  aria-label="Nowe zadanie"
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
                    helpTab === 'new'
                      ? 'bg-indigo-500/[0.10] text-white border border-indigo-400/35 shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.22),0_4px_16px_rgba(79,70,229,0.18)] backdrop-blur-xl'
                      : 'text-slate-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
                  }`}
                >
                  <motion.span
                    animate={hoveredHelpTab === 'new' && helpTab !== 'new' ? { rotate: 90, scale: 1.2 } : { rotate: 0, scale: 1 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                    className="shrink-0 flex items-center justify-center"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </motion.span>
                  <AnimatePresence initial={false}>
                    {helpTab === 'new' && (
                      <motion.span
                        initial={{ opacity: 0, width: 0, marginLeft: 0 }}
                        animate={{ opacity: 1, width: 'auto', marginLeft: 6 }}
                        exit={{ opacity: 0, width: 0, marginLeft: 0 }}
                        transition={{ duration: 0.22, ease: [0.25, 0.1, 0.25, 1] }}
                        className="overflow-hidden whitespace-nowrap text-xs font-semibold inline-block"
                      >
                        Nowe zadanie
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.button>
                <motion.button
                  role="tab"
                  aria-selected={helpTab === 'history'}
                  layout
                  type="button"
                  onMouseEnter={() => setHoveredHelpTab('history')}
                  onMouseLeave={() => setHoveredHelpTab(null)}
                  onClick={() => {
                    soundEffects.play('nav');
                    setHelpTab('history');
                  }}
                  transition={{ duration: 0.22, ease: [0.25, 0.1, 0.25, 1] }}
                  title="Historia"
                  aria-label="Historia"
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
                    helpTab === 'history'
                      ? 'bg-indigo-500/[0.10] text-white border border-indigo-400/35 shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.22),0_4px_16px_rgba(79,70,229,0.18)] backdrop-blur-xl'
                      : 'text-slate-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
                  }`}
                >
                  <motion.span
                    animate={hoveredHelpTab === 'history' && helpTab !== 'history' ? { rotate: -45, scale: 1.2 } : { rotate: 0, scale: 1 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                    className="shrink-0 flex items-center justify-center"
                  >
                    <History className="w-3.5 h-3.5" />
                  </motion.span>
                  <AnimatePresence initial={false}>
                    {helpTab === 'history' && (
                      <motion.span
                        initial={{ opacity: 0, width: 0, marginLeft: 0 }}
                        animate={{ opacity: 1, width: 'auto', marginLeft: 6 }}
                        exit={{ opacity: 0, width: 0, marginLeft: 0 }}
                        transition={{ duration: 0.22, ease: [0.25, 0.1, 0.25, 1] }}
                        className="overflow-hidden whitespace-nowrap inline-flex items-center gap-1.5 text-xs font-semibold"
                      >
                        <span>Historia</span>
                        {!isLockedByMode && helpHistory.length > 0 && (
                          <span className="px-1.5 py-0.2 rounded-full bg-white/10 text-white/90 border border-white/15 text-[10px]">
                            {helpHistory.length}
                          </span>
                        )}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.button>
              </motion.div>
            </div>

            {/* Prawa strona: przycisk restartu oraz mały okrągły przycisk ze znakiem zapytania '?' z zakotwiczonym dropdownem */}
            <div className="flex items-center gap-1.5 shrink-0 relative pointer-events-auto z-10">
            {activeGuide && helpTab === 'new' && (
              <button
                onClick={handleReset}
                className="flex items-center space-x-1 px-2.5 py-1 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 text-[11px] font-medium text-slate-300 hover:text-white transition-all backdrop-blur-md shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                title="Rozpocznij nowe zadanie"
              >
                <RotateCcw className="w-3 h-3" />
                <span className="hidden sm:inline">Nowy temat</span>
              </button>
            )}

            {/* Kontener przycisku '?' z ujednoliconym panelem pomocy GlassHelpOverlay */}
            <div ref={helpDropdownRef} className="relative">
              <CleanQuestionMarkBtn
                size="sm"
                isOpen={isHelpOpen}
                onClick={() => {
                  soundEffects.play('pop');
                  setIsHelpOpen((prev) => !prev);
                }}
                title="Informacje o module Pomoc"
              />

              <GlassHelpOverlay
                isOpen={isHelpOpen}
                onClose={() => setIsHelpOpen(false)}
                historyId="help_guide"
                placement="dropdown"
                title="Przewodnik po Asystencie Pomocy"
                subtitle="Aktualne procedury krok po kroku, kategorie, załączniki i eksport"
                badge="Kerykio AI Guide"
                headerIcon={<LifeBuoy className="w-4 h-4" />}
                headerAccentClassName="bg-indigo-500/25 border-indigo-400/35 text-indigo-300"
                ariaLabel="Pomoc i dokumentacja modułu Asystenta"
                triggerContainerRef={helpDropdownRef}
                tiles={[
                  {
                    id: 'help-procedures',
                    title: 'Dynamiczne procedury krok po kroku z AI',
                    badge: 'Nowe zadanie',
                    icon: <Sparkles className="w-4 h-4 text-indigo-300" />,
                    description:
                      'Asystent automatycznie rozpoznaje zadania proceduralno-techniczne (urzędy, system, sieć) oraz zagadnienia edukacyjne i generuje bezpieczny przewodnik krok po kroku w zakładce „Nowe zadanie”.'
                  },
                  {
                    id: 'help-categories',
                    title: '28 kategorii dziedzinowych i personalizacja profilu',
                    badge: '4 grupy tematów',
                    icon: <Compass className="w-4 h-4 text-sky-300" />,
                    description:
                      'Wybierz jedną z 28 ogólnych kategorii dziedzinowych podzielonych na 4 grupy albo wskaż spersonalizowany temat dopasowany do Twojego profilu ucznia — wybór jednego trybu automatycznie czyści drugi dla pełnej spójności.'
                  },
                  {
                    id: 'help-deepening',
                    title: '„Więcej szczegółów” i „Pogłębiaj z AI”',
                    badge: '2 poziomy',
                    icon: <Layers className="w-4 h-4 text-purple-300" />,
                    description:
                      'Dla kart oraz kroków procedury „Więcej szczegółów” natychmiast rozwija przygotowaną dekompozycję i podpowiedzi, natomiast „Pogłębiaj z AI” uruchamia na żywo dogłębną analizę ekspercką z modelem językowym.'
                  },
                  {
                    id: 'help-sources',
                    title: 'Zweryfikowane źródła i minimalizacja do tła',
                    badge: 'Praca w tle',
                    icon: <ShieldCheck className="w-4 h-4 text-emerald-300" />,
                    description:
                      'Przewodniki prezentują wyłącznie sprawdzone odnośniki do oficjalnych serwisów publicznych, uczelnianych i dokumentacji. Tworzony przewodnik można zminimalizować do paska postępu i przełączyć się na inny moduł.'
                  },
                  {
                    id: 'help-attachments',
                    title: 'Załączniki (do 5 plików / 10 MB), Ctrl+V i „Ulepsz opis z AI”',
                    badge: 'Wsparcie AI',
                    icon: <Paperclip className="w-4 h-4 text-pink-300" />,
                    description:
                      'Do zapytania dołączysz do 5 plików lub zrzutów ekranu (maks. 10 MB na plik) albo wkleisz obraz ze schowka skrótem Ctrl+V. Przycisk „Ulepsz opis z AI” doprecyzowuje krótki opis problemu przed uruchomieniem asystenta.'
                  },
                  {
                    id: 'help-history-export',
                    title: 'Historia, Czat AI, Notatnik, Udostępnianie i Markdown',
                    badge: 'Izolacja i Eksport',
                    icon: <History className="w-4 h-4 text-teal-300" />,
                    description:
                      'Każdy wygenerowany przewodnik trafia do zakładki „Historia” z pełną izolacją konta i akcjami Otwórz, Notatnik, Udostępnij publicznym linkiem, Pobierz (.md), Usuń oraz kontynuacją w Czacie AI.'
                  }
                ] satisfies GlassHelpTileItem[]}
              />
            </div>
          </div>
        </div>
      </div>

        <div className="max-w-3xl mx-auto space-y-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={helpTab + (activeGuide ? '-guide' : '-initial')}
              initial={{ opacity: 0, y: 14, scale: 0.992 }}
              animate={{
                opacity: 1,
                y: 0,
                scale: 1,
                transition: { duration: 0.36, ease: [0.16, 1, 0.3, 1] },
              }}
              exit={{
                opacity: 0,
                y: -8,
                scale: 0.996,
                transition: { duration: 0.16, ease: [0.25, 0.1, 0.25, 1] },
              }}
              className="w-full space-y-6"
            >
              {helpTab === 'history' ? (
            isLockedByMode ? (
              <div className="min-h-[400px] flex items-center justify-center py-6">
                <PersonalizationLockCard
                  title="Historia Asystenta Pomocy jest zablokowana"
                  description="W trybie bez personalizacji wygenerowane poradniki i instrukcje działają tylko tymczasowo w bieżącej sesji i nie są zapisywane w historii ani w notatniku. Spersonalizuj profil Kerykio Learn, aby odblokować historię procedur."
                  onOpenPersonalization={onOpenPersonalization}
                  onBack={() => setHelpTab('new')}
                  backLabel="Wróć do Nowego zadania"
                />
              </div>
            ) : (
            <div className="relative min-h-[400px]">
              <div className="space-y-4 animate-fadeIn transition-all">
                <div className="flex items-center justify-between pb-2">
                  <div className="flex items-center space-x-2.5">
                    <div className="w-9 h-9 rounded-2xl smoked-liquid-glass border border-indigo-400/30 flex items-center justify-center text-indigo-300 shadow-sm">
                      <History className="w-4 h-4" />
                    </div>
                    <h2 className="text-base sm:text-lg font-bold text-white">Historia zapytań i procedur</h2>
                  </div>
                  {helpHistory.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteTarget({ mode: 'all' })}
                        aria-label="Wyczyść całą historię"
                        title="Wyczyść całą historię"
                        className="group/trash w-10 h-10 rounded-full smoked-liquid-glass flex items-center justify-center text-slate-400 hover:text-rose-200 border border-white/15 hover:border-rose-400/50 transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                      >
                        <AnimatedTrashIcon className="w-4 h-4 text-slate-400 group-hover/trash:text-rose-300 transition-colors" />
                      </button>
                    </div>
                  )}
                </div>

                {helpHistory.length === 0 ? (
                  <div className="text-center py-12 space-y-3.5 smoked-liquid-glass rounded-3xl p-8 border border-white/15 transition-all duration-200">
                    <div className="w-12 h-12 rounded-2xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 mx-auto">
                      <BookOpen className="w-6 h-6" />
                    </div>
                    <h3 className="text-sm sm:text-base font-semibold text-white">Brak zapisanych procedur</h3>
                    <p className="text-xs text-slate-300 max-w-sm mx-auto leading-relaxed">
                      Każdy przewodnik, który uruchomisz w zakładce „Nowe zadanie”, zostanie automatycznie zapisany tutaj, abyś {tGender('mógł', 'mogła', isLockedByMode ? undefined : profile?.addressForm, 'można było')} wrócić do niego w dowolnej chwili.
                    </p>
                    <button
                      type="button"
                      onClick={() => setHelpTab('new')}
                      className="mt-2 px-5 py-2.5 rounded-full smoked-liquid-glass bg-indigo-500/25 hover:bg-indigo-500/40 border border-indigo-400/40 text-white text-xs font-semibold shadow-md transition-all duration-200 hover:scale-[1.02] active:scale-95 inline-flex items-center space-x-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Rozpocznij nowe zadanie</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="space-y-3">
                      {visible_helpHistory.map((item) => {
                      const guide = item.guide;
                      const aId = item.assistanceId || guide?.assistanceId || item.id;
                      const isSaved =
                        isGuideInNotebook(aId, effectiveUserScope) ||
                        (guide?.id ? savedToNotebookIds.has(guide.id) : false) ||
                        (guide?.assistanceId ? savedToNotebookIds.has(guide.assistanceId) : false);
                      const totalSteps = guide?.steps?.length || 0;
                      const completedCount = Array.isArray(guide?.completedSteps)
                        ? guide.completedSteps.length
                        : item.completed
                        ? totalSteps
                        : 0;

                      return (
                        <div
                          key={item.id}
                          role="button"
                          tabIndex={0}
                          aria-label={`Otwórz przewodnik: ${guide?.title || item.query}`}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleLoadHistoryGuide(item);
                            }
                          }}
                          onClick={() => handleLoadHistoryGuide(item)}
                          className="px-4 py-3.5 sm:px-6 sm:py-3.5 rounded-[28px] sm:rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-indigo-400/40 shadow-[inset_0_1px_1px_rgba(255,255,255,0.16),0_10px_26px_rgba(0,0,0,0.28)] transition-colors duration-200 cursor-pointer group flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                        >
                          <div className="min-w-0 space-y-1.5 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs sm:text-sm font-bold text-white group-hover:text-indigo-300 transition-colors truncate">
                                {guide?.title || item.query}
                              </span>
                              <span className="text-[10px] uppercase font-semibold px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-slate-300">
                                {totalSteps} {totalSteps === 1 ? 'krok' : totalSteps < 5 ? 'kroki' : 'kroków'}
                              </span>
                              {item.completed ? (
                                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 inline-flex items-center gap-1">
                                  <Check className="w-3 h-3" />
                                  <span>Ukończono</span>
                                </span>
                              ) : completedCount > 0 ? (
                                <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-indigo-200 inline-flex items-center gap-1">
                                  <span>Postęp: {completedCount}/{totalSteps}</span>
                                </span>
                              ) : null}
                              {aId && (
                                <span
                                  className="text-[9px] font-mono px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-400 hidden md:inline-block"
                                  title={`Identyfikator planu pomocy: ${aId}`}
                                >
                                  {aId.startsWith('asst_') ? aId.slice(0, 16) + '...' : aId}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-300 truncate max-w-xl">
                              {item.query}
                            </p>
                            <div className="text-[10px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span>{item.timestamp}</span>
                              <span>•</span>
                              <span className="capitalize">{item.category}</span>
                              {guide?.estimatedMinutes && (
                                <>
                                  <span>•</span>
                                  <span>~{guide.estimatedMinutes} min</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div
                            className="flex items-center flex-wrap gap-2 flex-shrink-0 self-end sm:self-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {/* 1. Otwórz / Podgląd */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleLoadHistoryGuide(item);
                              }}
                              className="px-3.5 py-2 rounded-full smoked-liquid-glass bg-indigo-500/25 hover:bg-indigo-500/40 border border-indigo-400/40 text-xs font-semibold text-white transition-all duration-200 hover:scale-[1.02] active:scale-95 flex items-center space-x-1.5 cursor-pointer shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                              title={item.completed ? 'Przejrzyj ukończony przewodnik' : 'Otwórz przewodnik i kontynuuj kroki'}
                            >
                              <BookOpen className="w-3.5 h-3.5 text-indigo-300" />
                              <span>{item.completed ? 'Podgląd' : 'Otwórz'}</span>
                            </button>

                            {/* 2. Zapisz w notatniku */}
                            <button
                              type="button"
                              onClick={(e) => handleSaveHistoryItemToNotebook(guide, e)}
                              className={`w-9 h-9 rounded-full smoked-liquid-glass border flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
                                isSaved
                                  ? 'bg-amber-500/20 border-amber-400/40 text-amber-300 hover:bg-amber-500/30'
                                  : 'border-white/10 text-slate-400 hover:text-amber-200 hover:border-amber-400/30'
                              }`}
                              title={isSaved ? 'Zaktualizuj w notatniku (zapisano)' : 'Zapisz w notatniku i skopiuj do schowka'}
                              aria-label="Zapisz w notatniku"
                            >
                              {isSaved ? (
                                <BookmarkCheck className="w-4 h-4 text-amber-300" />
                              ) : (
                                <Bookmark className="w-4 h-4" />
                              )}
                            </button>

                            {/* 3. Udostępnij */}
                            <button
                              type="button"
                              onClick={(e) => handleShareHistoryItem(guide, e)}
                              className="w-9 h-9 rounded-full smoked-liquid-glass border border-white/10 hover:border-emerald-400/40 flex items-center justify-center text-slate-400 hover:text-emerald-300 transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                              title="Udostępnij przewodnik (generuj bezpieczny link publiczny)"
                              aria-label="Udostępnij przewodnik"
                            >
                              <Share2 className="w-4 h-4" />
                            </button>

                            {/* 4. Pobierz Markdown */}
                            <button
                              type="button"
                              onClick={(e) => handleDownloadHistoryItem(guide, e)}
                              className="w-9 h-9 rounded-full smoked-liquid-glass border border-white/10 hover:border-sky-400/40 flex items-center justify-center text-slate-400 hover:text-sky-300 transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                              title="Pobierz jako czysty plik Markdown (.md)"
                              aria-label="Pobierz przewodnik jako Markdown"
                            >
                              <FileDown className="w-4 h-4" />
                            </button>

                            {/* 5. Usuń z historii */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDeleteTarget({ mode: 'single', item });
                              }}
                              className="group/trash w-9 h-9 rounded-full smoked-liquid-glass border border-white/10 hover:border-rose-400/40 flex items-center justify-center text-slate-400 hover:text-rose-300 transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                              title="Usuń z historii"
                              aria-label="Usuń z historii"
                            >
                              <AnimatedTrashIcon className="w-4 h-4 text-slate-400 group-hover/trash:text-rose-300 transition-colors" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    </div>
                    {remainingHelpHistory > 0 && (
                      <div className="pt-2 flex justify-center">
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            setVisibleHelpHistoryCount((prev) => prev + HELP_HISTORY_LOAD_MORE_STEP);
                          }}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-indigo-400/45 bg-white/[0.06] hover:bg-indigo-500/20 text-xs font-semibold text-indigo-100 hover:text-white transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80"
                        >
                          <ChevronDown className="w-4 h-4 text-indigo-300" />
                          <span>Pokaż więcej</span>
                          <span className="px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-[10px] font-mono text-indigo-200">
                            +{Math.min(HELP_HISTORY_LOAD_MORE_STEP, remainingHelpHistory)} z {remainingHelpHistory} ukrytych
                          </span>
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
            )
          ) : !activeGuide ? (
            <div className="py-4 sm:py-6 space-y-6 animate-fadeIn">
              <div className="text-center space-y-2.5">
                <div className="w-13 h-13 rounded-2xl smoked-liquid-glass border border-indigo-400/35 flex items-center justify-center text-indigo-300 mx-auto mb-2 shadow-lg transition-transform duration-300 hover:scale-105">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
                  W czym mogę Ci dziś pomóc?
                </h2>
                <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-lg mx-auto leading-relaxed">
                  Zadaj dowolne pytanie lub opisz czynność, którą chcesz zrealizować. Poprowadzę Cię precyzyjnie za rękę, wskazując gdzie wejść, co kliknąć i dlaczego.
                </p>
              </div>

              {generationError && !isGenerating && (
                <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{generationError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setGenerationError(null);
                      if (!isLockedByMode) backgroundTaskService.resetHelpTask();
                    }}
                    className="p-1 rounded-full hover:bg-white/10 text-rose-200 hover:text-white transition-colors cursor-pointer shrink-0"
                    aria-label="Zamknij komunikat błędu"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Pasek wyboru kategorii dziedzinowych */}
              <div className="space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center space-x-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Wybierz obszar tematyczny:
                    </span>
                    <span className="text-xs px-2.5 py-0.5 rounded-full smoked-liquid-glass text-indigo-300 font-bold border border-indigo-400/30">
                      {filteredCategories.length}
                    </span>
                  </div>

                  {/* Wyszukiwarka kategorii — okrągły przycisk z lupą rozwijany po kliknięciu */}
                  <div className="flex items-center justify-end">
                    {isCategorySearchOpen || categorySearch.trim().length > 0 ? (
                      <div className="relative w-full sm:w-64 transition-all duration-300">
                        <Search className="w-3.5 h-3.5 text-indigo-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          autoFocus
                          value={categorySearch}
                          onChange={(e) => setCategorySearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setCategorySearch('');
                              setIsCategorySearchOpen(false);
                            }
                          }}
                          placeholder="Szukaj tematu lub zagadnienia..."
                          className="w-full pl-8 pr-8 py-1.5 rounded-full text-xs smoked-liquid-glass border border-indigo-400/35 text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400/60 focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 transition-all"
                          aria-label="Wyszukaj kategorię pomocy"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            setCategorySearch('');
                            setIsCategorySearchOpen(false);
                          }}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 rounded-full p-1 transition-colors"
                          aria-label="Zamknij i wyczyść wyszukiwanie kategorii"
                          title="Zamknij wyszukiwarkę"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('click');
                          setIsCategorySearchOpen(true);
                        }}
                        className="w-9 h-9 rounded-full smoked-liquid-glass border border-white/15 hover:border-indigo-400/45 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer transition-all duration-200 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80"
                        aria-label="Otwórz wyszukiwarkę kategorii pomocy"
                        title="Szukaj tematu lub zagadnienia"
                      >
                        <Search className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Filtry grup tematycznych osadzone w FloatingCapsuleNav — nieaktywne jako same ikonki, aktywna rozwija ikonkę + tekst */}
                <div className="w-full flex justify-center py-1">
                  <div className="max-w-full overflow-x-auto no-scrollbar py-1 px-1">
                    <FloatingCapsuleNav<string>
                      layoutId="help-category-groups-subnav-pill"
                      size="sm"
                      alwaysShowLabels={false}
                      activeId={selectedCategoryGroup}
                      onChange={(grpId) => {
                        soundEffects.play('click');
                        setSelectedCategoryGroup(grpId);
                        setVisibleCategoryCount(10);
                      }}
                      items={CATEGORY_GROUPS.map((grp) => {
                        const GroupIcon = grp.icon;
                        return {
                          id: grp.id,
                          label: grp.label,
                          icon: <GroupIcon className="w-4 h-4 shrink-0" />
                        };
                      })}
                    />
                  </div>
                </div>

                {/* Lista pigułek kategorii — stabilna wysokość zapobiegająca skakaniu sekcji personalizacji */}
                {filteredCategories.length > 0 ? (
                  <div className="space-y-3.5 min-h-[142px] sm:min-h-[130px] flex flex-col justify-between">
                    <div className="flex flex-wrap gap-2.5 justify-center sm:justify-start">
                      {categoriesToShow.map((cat) => {
                        const Icon = cat.icon;
                        const isSelected = !selectedProfileArea && selectedCategory === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => handleSelectCategory(cat.id)}
                            className={`px-3.5 py-2 rounded-full text-xs font-medium transition-all duration-200 flex items-center space-x-1.5 border cursor-pointer hover:scale-[1.02] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
                              isSelected
                                ? 'option-glass-selected font-semibold'
                                : 'smoked-liquid-glass text-slate-300 hover:text-white border-white/15 hover:border-white/30 hover:bg-white/[0.06]'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            <span>{cat.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Przycisk Więcej / Zwiń lub placeholder gwarantujący niezmienny odstęp */}
                    {filteredCategories.length > 10 ? (
                      <div className="flex items-center justify-center pt-1">
                        {visibleCategoryCount < filteredCategories.length ? (
                          <button
                            type="button"
                            onClick={() => {
                              soundEffects.play('click');
                              setVisibleCategoryCount((prev) => Math.min(filteredCategories.length, prev + 10));
                            }}
                            className="px-4 py-1.5 rounded-full smoked-liquid-glass border border-indigo-400/30 text-xs text-indigo-300 hover:text-white hover:border-indigo-400/60 transition-all duration-200 flex items-center gap-1.5 cursor-pointer shadow-sm hover:scale-[1.02] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                          >
                            <span>Więcej obszarów (+{Math.min(10, filteredCategories.length - visibleCategoryCount)})</span>
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              soundEffects.play('click');
                              setVisibleCategoryCount(10);
                            }}
                            className="px-4 py-1.5 rounded-full smoked-liquid-glass border border-white/15 text-xs text-slate-400 hover:text-white hover:border-white/30 transition-all duration-200 flex items-center gap-1.5 cursor-pointer shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                          >
                            <span>Zwiń listę</span>
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="h-8 pointer-events-none" aria-hidden="true" />
                    )}
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/10 text-center space-y-1">
                    <p className="text-xs text-slate-300">
                      Nie znaleziono kategorii dla frazy „{categorySearch}”.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setCategorySearch('');
                        setSelectedCategoryGroup('all');
                      }}
                      className="text-xs text-indigo-300 hover:text-indigo-200 underline font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 rounded"
                    >
                      Pokaż wszystkie obszary
                    </button>
                  </div>
                )}
              </div>

              {/* 3 WIDOCZNE TRYBY PERSONALIZACJI POMOCY */}
              <div className="p-4 sm:p-5 rounded-3xl smoked-liquid-glass border border-white/15 space-y-3.5 shadow-xl relative overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center space-x-2">
                    <Sparkles className="w-4 h-4 text-indigo-300" />
                    <span className="text-xs font-bold text-white">Personalizacja propozycji pomocy:</span>
                  </div>
                  {isLockedByMode ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full smoked-liquid-glass border border-indigo-400/25 text-[11px] font-medium text-indigo-200 self-start sm:self-auto">
                      <Lock className="w-3 h-3 text-indigo-300 shrink-0" />
                      <span>Dostępne po spersonalizowaniu</span>
                    </span>
                  ) : (
                    selectedProfileArea && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProfileArea(null);
                          setSelectedCategory('wszystko');
                          scrollToExamples();
                        }}
                        className="px-3 py-1 rounded-full smoked-liquid-glass border border-white/15 text-[11px] text-slate-300 hover:text-white transition-colors duration-200 cursor-pointer self-start sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                      >
                        Resetuj wybrany temat
                      </button>
                    )
                  )}
                </div>

                {isLockedByMode ? (
                  <div className="rounded-2xl smoked-liquid-glass border border-white/10 bg-white/[0.02] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start sm:items-center gap-3">
                      <div className="w-9 h-9 rounded-xl smoked-liquid-glass border border-indigo-400/30 bg-indigo-500/10 flex items-center justify-center shrink-0">
                        <Lock className="w-4 h-4 text-indigo-300" />
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-white">
                          Dostępne dopiero po spersonalizowaniu
                        </p>
                        <p className="text-[11px] text-slate-300 leading-relaxed">
                          Inteligentne propozycje obszarów na podstawie Twojego profilu i zainteresowań odblokują się po spersonalizowaniu aplikacji.
                        </p>
                      </div>
                    </div>
                    {onOpenPersonalization && (
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('click');
                          onOpenPersonalization();
                        }}
                        className="px-4 py-2 rounded-full liquid-glass-button-primary text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 shadow-md transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80"
                      >
                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                        <span>Spersonalizuj profil</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                {/* 3 przełączniki trybów w stylu Liquid Glass wydłużone na całą sekcję bez pustego miejsca po prawej */}
                <div className="w-full flex justify-center py-1">
                  <FloatingCapsuleNav<'profile' | 'interests' | 'mixed'>
                    layoutId="help-personalization-active-pill"
                    size="md"
                    alwaysShowLabels={true}
                    className="w-full"
                    pillClassName="flex-1 text-center justify-center"
                    activeId={personalizationMode}
                    onChange={(mode) => {
                      soundEffects.play('nav');
                      setPersonalizationMode(mode);
                      setSelectedProfileArea(null);
                    }}
                    items={[
                      {
                        id: 'profile',
                        label: 'Twój profil',
                        icon: (isActive) => (
                          <GraduationCap className={`w-3.5 h-3.5 transition-colors ${isActive ? 'text-white' : 'text-indigo-400'}`} />
                        )
                      },
                      {
                        id: 'interests',
                        label: 'Twoje zainteresowania',
                        icon: (isActive) => (
                          <Sparkles className={`w-3.5 h-3.5 transition-colors ${isActive ? 'text-white' : 'text-indigo-400'}`} />
                        )
                      },
                      {
                        id: 'mixed',
                        label: 'Mieszane (Profil + Pasje)',
                        icon: (isActive) => (
                          <Layers className={`w-3.5 h-3.5 transition-colors ${isActive ? 'text-white' : 'text-indigo-400'}`} />
                        )
                      }
                    ]}
                  />
                </div>

                {/* Kapsułki propozycji dla aktywnego trybu personalizacji */}
                <div className="pt-1">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={personalizationMode}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16, ease: 'easeOut' }}
                      className="flex flex-wrap gap-2"
                    >
                      {currentActiveAreas.map((area) => {
                        const isSelected = selectedProfileArea?.id === area.id;
                        return (
                          <button
                            key={area.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => handleSelectProfileArea(area)}
                            className={`text-xs px-3.5 py-1.5 rounded-full border transition-all duration-200 text-left flex items-center space-x-1.5 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
                              isSelected
                                ? 'option-glass-selected font-semibold'
                                : 'smoked-liquid-glass border-white/15 text-slate-300 hover:text-white hover:border-white/30 hover:bg-white/[0.06]'
                            }`}
                            title={isSelected ? 'Kliknij, aby odznaczyć' : `Wybierz: ${area.name}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isSelected ? 'bg-indigo-300 animate-pulse' : 'bg-slate-400'}`} />
                            <span className="truncate">{area.name}</span>
                          </button>
                        );
                      })}
                    </motion.div>
                  </AnimatePresence>
                </div>
                  </>
                )}
              </div>

              {/* Formularz wprowadzania zapytania z obsługą załączników i przeciągania (Etap 4) */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSubmit();
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                  setIsDraggingFile(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(false);
                  if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
                    handleFilesAdded(e.dataTransfer.files);
                  }
                }}
                onPaste={handlePaste}
                className={`smoked-liquid-glass rounded-3xl p-5 sm:p-6 border space-y-5 shadow-xl transition-all duration-300 relative ${
                  isDraggingFile
                    ? 'border-indigo-400 ring-2 ring-indigo-400/50 bg-indigo-500/10'
                    : 'border-white/15'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="problemInput" className="text-xs font-semibold text-[var(--text-secondary)] block">
                      Opisz swoje zadanie lub pytanie:
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        accept="image/*,.pdf,.txt,.doc,.docx"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files) handleFilesAdded(e.target.files);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={attachments.length >= 5}
                        className="px-3 py-1 rounded-full smoked-liquid-glass border border-white/15 hover:border-indigo-400/40 text-slate-300 hover:text-white text-[11px] font-medium inline-flex items-center gap-1.5 transition-all duration-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-sm hover:scale-[1.02] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                        title={attachments.length >= 5 ? 'Osiągnięto limit 5 załączników' : 'Dołącz plik lub zrzut ekranu (max 5 plików, do 10 MB)'}
                      >
                        <Paperclip className="w-3 h-3 text-indigo-300" />
                        <span>Dołącz plik {attachments.length > 0 ? `(${attachments.length}/5)` : ''}</span>
                      </button>

                      <button
                        type="button"
                        disabled={!problemDescription.trim() || isRefiningQuery}
                        onClick={handleRefineQueryWithAI}
                        className="px-3 py-1 rounded-full smoked-liquid-glass border border-indigo-400/35 hover:border-indigo-400/60 text-indigo-300 hover:text-white text-[11px] font-medium inline-flex items-center gap-1.5 transition-all duration-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-sm hover:scale-[1.02] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                        title="Popraw i ulepsz opis zadania z AI, aby asystent lepiej zrozumiał Twój problem"
                      >
                        {isRefiningQuery ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin text-indigo-300" />
                            <span>Ulepszam opis z AI...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3 h-3 text-indigo-300" />
                            <span>Ulepsz opis z AI</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <textarea
                    id="problemInput"
                    value={problemDescription}
                    onChange={(e) => setProblemDescription(e.target.value)}
                    placeholder="Opisz co chcesz zrobić lub o co zapytać (np. Chcę połączyć telefon z nową siecią Wi-Fi, jak przygotować się do matury, jak złożyć wniosek o stypendium, jak bezpiecznie wyczyścić pamięć przeglądarki)... Możesz też przeciągnąć plik lub wkleić zrzut ekranu (Ctrl+V)."
                    rows={4}
                    className="w-full smoked-liquid-glass border border-white/15 rounded-2xl p-4 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-indigo-400/60 focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 transition-all resize-none"
                  />
                </div>

                {/* Lista dołączonych załączników */}
                {attachments.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-400 block">
                      Załączone pliki i zrzuty ekranu ({attachments.length}/5):
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <AnimatePresence>
                        {attachments.map((att, idx) => {
                          const isImg = att.type === 'image';
                          const formattedSize = att.size
                            ? att.size > 1024 * 1024
                              ? `${(att.size / (1024 * 1024)).toFixed(1)} MB`
                              : `${Math.round(att.size / 1024)} KB`
                            : null;

                          return (
                            <motion.div
                              key={att.id || idx}
                              initial={{ opacity: 0, scale: 0.85, y: 4 }}
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.15 } }}
                              className="flex items-center gap-2 pl-2 pr-1.5 py-1 rounded-2xl smoked-liquid-glass border border-indigo-400/30 bg-indigo-500/10 text-xs text-white shadow-sm group hover:border-indigo-400/50 transition-all max-w-[260px]"
                            >
                              {isImg && att.url ? (
                                <img
                                  src={att.url}
                                  alt={att.name}
                                  className="w-6 h-6 rounded-lg object-cover border border-white/20 shrink-0"
                                />
                              ) : isImg ? (
                                <ImageIcon className="w-4 h-4 text-indigo-300 shrink-0" />
                              ) : (
                                <FileText className="w-4 h-4 text-indigo-300 shrink-0" />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[11px] font-medium text-slate-200" title={att.name}>
                                  {att.name}
                                </p>
                                {formattedSize && (
                                  <span className="text-[9px] text-slate-400 block">{formattedSize}</span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveAttachment(att.id || idx)}
                                className="p-1 rounded-full text-slate-400 hover:text-rose-300 hover:bg-rose-500/20 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/80 focus-visible:ring-offset-1 focus-visible:ring-offset-slate-900"
                                title="Usuń załącznik"
                                aria-label={`Usuń załącznik ${att.name}`}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </motion.div>
                          );
                        })}
                      </AnimatePresence>
                    </div>
                  </div>
                )}

                {/* Szybkie inspiracje dla wybranego obszaru profilu lub kategorii — wycentrowany, pionowy układ 3-4 pytań */}
                <div
                  ref={examplesRef}
                  className={`space-y-2.5 p-3 sm:p-4 rounded-2xl border transition-all duration-300 ${
                    isExamplesHighlighted
                      ? 'ring-2 ring-indigo-400/50 border-indigo-400/40 bg-indigo-500/10 shadow-[0_0_20px_rgba(99,102,241,0.25)] animate-pulse'
                      : 'border-transparent bg-transparent ring-0'
                  }`}
                >
                  <span className="text-[11px] text-[var(--text-muted)] font-semibold block text-center">
                    {selectedProfileArea
                      ? `Przykłady pytań dla obszaru „${selectedProfileArea.name}”:`
                      : `Przykłady pytań (${activeCategoryObj.label}):`}
                  </span>
                  <div className="flex flex-col items-center gap-2 max-w-xl mx-auto w-full">
                    {displayedExamples.slice(0, 4).map((ex, idx) => {
                      const isSelected = problemDescription.trim() === ex.trim();
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            if (isSelected) {
                              setProblemDescription('');
                            } else {
                              setProblemDescription(ex);
                            }
                          }}
                          className={`w-full text-left text-xs sm:text-[13px] px-4 py-2.5 rounded-2xl border shadow-sm transition-all duration-200 cursor-pointer flex items-center justify-between gap-3 hover:scale-[1.01] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
                            isSelected
                              ? 'option-glass-selected bg-amber-500/25 border-amber-400/70 text-white font-semibold shadow-[0_0_15px_rgba(245,158,11,0.25)]'
                              : 'smoked-liquid-glass border-white/15 hover:border-amber-400/45 text-slate-200 hover:text-white hover:bg-white/[0.06]'
                          }`}
                          title={isSelected ? 'Kliknij, aby odznaczyć i wyczyścić' : 'Kliknij, aby wstawić do pola edycji'}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            {isSelected ? (
                              <motion.span
                                initial={{ scale: 0.4, rotate: -25 }}
                                animate={{ scale: 1, rotate: 0 }}
                                transition={{ type: 'spring', stiffness: 500, damping: 25 }}
                                className="inline-flex shrink-0"
                              >
                                <Check className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                              </motion.span>
                            ) : (
                              <Lightbulb className="w-3.5 h-3.5 text-amber-300 shrink-0 fill-amber-300/20" />
                            )}
                            <span className="truncate leading-relaxed">{ex}</span>
                          </div>
                          <span className="text-[10px] text-slate-400 shrink-0 opacity-70">
                            {isSelected ? 'Wybrano' : 'Wstaw'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-end pt-1">
                  <button
                    type="submit"
                    disabled={(!problemDescription.trim() && attachments.length === 0) || isGenerating}
                    className="liquid-glass-button-primary flex items-center space-x-2 px-6 py-3 rounded-full text-white text-xs font-semibold disabled:opacity-40 transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] cursor-pointer min-h-[42px] shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                  >
                    {isGenerating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-white" />
                        <span>Przygotowuję instrukcję krok po kroku...</span>
                      </>
                    ) : (
                      <>
                        <ArrowRight className="w-4 h-4" />
                        <span>Generuj instrukcję krok po kroku</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          ) : !isCompleted && currentStep ? (
            /* Aktywny przewodnik krok po kroku */
            <div className="space-y-5 animate-fadeIn">
              {/* Dynamiczne karty kontekstowe z rozwijaniem AI wewnątrz każdego kafelka */}
              {(() => {
                const isEducational = activeGuide.guideType === 'educational' ||
                  !!activeGuide.educationalContent ||
                  activeGuide.category === 'nauka';
                const edu = activeGuide.educationalContent;

                const renderCardActionsBlock = (
                  cardKey: string,
                  cardData: {
                    id?: string;
                    title: string;
                    category?: string;
                    summary?: string;
                    content: string;
                    details?: string;
                    items?: string[];
                    deepenedAnalysis?: DeepenedAnalysis | string;
                  }
                ) => {
                  const isDetailsOpen = !!cardDetailsOpen[cardKey];
                  const aiState = cardExpansions[cardKey];
                  const isAiLoading = !!aiState?.loading;
                  const aiData =
                    aiState?.data ||
                    (typeof cardData.deepenedAnalysis === 'object'
                      ? (cardData.deepenedAnalysis as DeepenedAnalysis)
                      : undefined);
                  const aiText =
                    aiState?.text ||
                    (typeof cardData.deepenedAnalysis === 'string'
                      ? cardData.deepenedAnalysis
                      : undefined);
                  const isAiOpen = aiState ? !!aiState.isOpen : !!aiData || !!aiText;
                  const aiError = aiState?.error;

                  return (
                    <div className="pt-3 border-t border-white/10 space-y-3">
                      {/* 2 Niezależne akcje: Więcej szczegółów (Stage 6.1) oraz Pogłębiaj z AI (Stage 6.2) */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {/* Akcja 1: Więcej szczegółów — natychmiastowe rozwijanie pre-generowanych detali (Stage 6.1) */}
                          <button
                            type="button"
                            aria-expanded={isDetailsOpen}
                            aria-controls={`card-details-${cardKey}`}
                            onClick={() => handleToggleCardDetails(cardKey)}
                            className="px-3 py-1.5 rounded-full smoked-liquid-glass border border-white/15 hover:border-white/35 text-[11px] font-semibold text-slate-300 hover:text-white inline-flex items-center gap-1.5 transition-all duration-200 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                            title="Pokaż przygotowane szczegóły merytoryczne kafelka"
                          >
                            {isDetailsOpen ? (
                              <>
                                <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                                <span>Zwiń szczegóły</span>
                              </>
                            ) : (
                              <>
                                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                                <span>Więcej szczegółów</span>
                              </>
                            )}
                          </button>

                          {/* Akcja 2: Pogłębiaj z AI — autentyczna operacja AI z badaniem kontekstowym (Stage 6.2) */}
                          <button
                            type="button"
                            aria-expanded={isAiOpen && !!(aiData || aiText)}
                            aria-controls={`card-deepening-${cardKey}`}
                            onClick={() => handleDeepenCardWithAI(cardKey, cardData)}
                            disabled={isAiLoading}
                            className={`px-3 py-1.5 rounded-full smoked-liquid-glass border transition-all duration-200 active:scale-95 inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
                              isAiLoading
                                ? 'border-indigo-400/40 text-indigo-300 opacity-80 cursor-wait'
                                : isAiOpen && (aiData || aiText)
                                ? 'border-indigo-400/50 text-indigo-200 hover:text-white'
                                : 'border-indigo-400/30 hover:border-indigo-400/60 text-indigo-300 hover:text-white'
                            }`}
                            title="Wywołaj pogłębioną analizę AI dla tego konkretnego kafelka"
                          >
                            {isAiLoading ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-300" />
                                <span>Pogłębiam z AI...</span>
                              </>
                            ) : isAiOpen && (aiData || aiText) ? (
                              <>
                                <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
                                <span>Zwiń analizę AI</span>
                              </>
                            ) : !isAiOpen && (aiData || aiText) ? (
                              <>
                                <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
                                <span>Pokaż analizę AI</span>
                              </>
                            ) : (
                              <>
                                <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
                                <span>Pogłębiaj z AI</span>
                              </>
                            )}
                          </button>
                        </div>

                        {/* Wskaźnik badania zewnętrznego, jeśli zostało przeprowadzone (Stage 6.3) */}
                        {aiData?.researchConducted && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-teal-300 font-medium px-2.5 py-0.5 rounded-full smoked-liquid-glass border border-teal-500/25">
                            <Globe className="w-3 h-3 text-teal-400" />
                            <span>Badanie sieci</span>
                          </span>
                        )}
                      </div>

                      {/* Widok 1: Więcej szczegółów (natychmiastowe ujawnienie informacji bez wywołania AI) */}
                      {isDetailsOpen && (
                        <div id={`card-details-${cardKey}`} className="p-4 rounded-2xl smoked-liquid-glass border border-white/15 text-xs text-slate-200 leading-relaxed space-y-2 animate-fadeIn bg-white/[0.02]">
                          <div className="flex items-center space-x-1.5 text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                            <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
                            <span>Szczegóły: {cardData.title}</span>
                          </div>
                          <p className="whitespace-pre-line text-slate-300">
                            {cardData.details || cardData.content}
                          </p>
                          {Array.isArray(cardData.items) && cardData.items.length > 0 && (
                            <div className="pt-1.5 space-y-1">
                              <span className="text-[10px] uppercase font-semibold text-slate-400">
                                Elementy procedury:
                              </span>
                              <ul className="space-y-1 pl-2">
                                {cardData.items.map((it, idx) => (
                                  <li key={idx} className="flex items-start space-x-2 text-[11px] text-slate-300">
                                    <span className="text-indigo-400 font-bold">•</span>
                                    <span>{it}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Widok 2: Stan ładowania pogłębiania AI */}
                      {isAiLoading && (
                        <div className="p-4 rounded-2xl smoked-liquid-glass border border-indigo-400/30 text-xs text-indigo-200 flex items-center space-x-3 animate-fadeIn">
                          <Loader2 className="w-4 h-4 animate-spin text-indigo-300 shrink-0" />
                          <span>Łączę z AI i przygotowuję pogłębioną analizę merytoryczną dla tego kafelka...</span>
                        </div>
                      )}

                      {/* Widok 3: Komunikat błędu z ponowieniem */}
                      {aiError && (
                        <div className="p-4 rounded-2xl smoked-liquid-glass border border-rose-500/40 text-xs text-rose-300 flex items-center justify-between gap-3 animate-fadeIn bg-rose-950/20">
                          <span>{aiError}</span>
                          <button
                            type="button"
                            onClick={() => handleDeepenCardWithAI(cardKey, cardData)}
                            className="px-2.5 py-1 rounded-full smoked-liquid-glass border border-rose-400/40 text-[10px] font-semibold text-rose-200 hover:text-white cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/80 focus-visible:ring-offset-1 focus-visible:ring-offset-slate-900"
                          >
                            Spróbuj ponownie
                          </button>
                        </div>
                      )}

                      {/* Widok 4: Sformatowana, autentyczna analiza AI (Stage 6.2 - Pro-tips, Warianty, Pułapki, Źródła) */}
                      {isAiOpen && !isAiLoading && (aiData || aiText) && (
                        <div id={`card-deepening-${cardKey}`} className="p-4 sm:p-5 rounded-2xl smoked-liquid-glass border border-indigo-400/40 text-xs text-slate-200 space-y-3.5 animate-fadeIn bg-indigo-950/15">
                          {/* Belka tytułowa analizy */}
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-400/20 pb-2.5">
                            <div className="flex items-center space-x-2">
                              <Sparkles className="w-4 h-4 text-indigo-400" />
                              <span className="font-bold text-indigo-200 text-xs uppercase tracking-wider">
                                Pogłębiona analiza AI: {cardData.title}
                              </span>
                            </div>
                            {aiData?.researchConducted ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-300 px-2 py-0.5 rounded-full smoked-liquid-glass border border-teal-500/30">
                                <Globe className="w-3 h-3 text-teal-400" />
                                <span>Zweryfikowano z badaniem sieci</span>
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400">
                                Ekspercka analiza dedukcyjna
                              </span>
                            )}
                          </div>

                          {/* Treść merytoryczna analizy */}
                          <div className="text-slate-200 leading-relaxed whitespace-pre-line text-xs sm:text-sm">
                            {aiData?.detailedAnalysis || aiText}
                          </div>

                          {/* Pro-tips */}
                          {Array.isArray(aiData?.proTips) && aiData.proTips.length > 0 && (
                            <div className="p-3 rounded-xl smoked-liquid-glass border border-amber-400/25 space-y-1.5 bg-amber-500/5">
                              <div className="flex items-center space-x-1.5 text-[11px] font-bold text-amber-300">
                                <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
                                <span>Wskazówki eksperckie (Pro-tips):</span>
                              </div>
                              <ul className="space-y-1 pl-1">
                                {aiData.proTips.map((tip, tIdx) => (
                                  <li key={tIdx} className="flex items-start space-x-2 text-[11px] text-slate-200">
                                    <span className="text-amber-400 font-bold">•</span>
                                    <span>{tip}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Alternatywne ścieżki */}
                          {Array.isArray(aiData?.alternativePaths) && aiData.alternativePaths.length > 0 && (
                            <div className="p-3 rounded-xl smoked-liquid-glass border border-teal-400/25 space-y-1.5 bg-teal-500/5">
                              <div className="flex items-center space-x-1.5 text-[11px] font-bold text-teal-300">
                                <Compass className="w-3.5 h-3.5 text-teal-400" />
                                <span>Alternatywne warianty i podejścia:</span>
                              </div>
                              <ul className="space-y-1 pl-1">
                                {aiData.alternativePaths.map((alt, aIdx) => (
                                  <li key={aIdx} className="flex items-start space-x-2 text-[11px] text-slate-200">
                                    <span className="text-teal-400 font-bold">•</span>
                                    <span>{alt}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Pułapki i błędy */}
                          {Array.isArray(aiData?.commonPitfalls) && aiData.commonPitfalls.length > 0 && (
                            <div className="p-3 rounded-xl smoked-liquid-glass border border-rose-400/25 space-y-1.5 bg-rose-500/5">
                              <div className="flex items-center space-x-1.5 text-[11px] font-bold text-rose-300">
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                                <span>Częste pułapki — czego unikać:</span>
                              </div>
                              <ul className="space-y-1 pl-1">
                                {aiData.commonPitfalls.map((pitfall, pIdx) => (
                                  <li key={pIdx} className="flex items-start space-x-2 text-[11px] text-slate-200">
                                    <span className="text-rose-400 font-bold">•</span>
                                    <span>{pitfall}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Rzetelne źródła i normy */}
                          {Array.isArray(aiData?.citations) && aiData.citations.length > 0 && (
                            <div className="p-3 rounded-xl smoked-liquid-glass border border-white/10 space-y-1 bg-white/[0.02]">
                              <div className="flex items-center space-x-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                <ExternalLink className="w-3 h-3 text-slate-400" />
                                <span>Odniesienia i źródła weryfikacji:</span>
                              </div>
                              <div className="flex flex-wrap gap-2 pt-1">
                                {aiData.citations.map((cite, cIdx) => (
                                  <span
                                    key={cIdx}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] smoked-liquid-glass border border-white/15 text-slate-300"
                                  >
                                    <span>{cite.title}</span>
                                    {cite.url && <ExternalLink className="w-2.5 h-2.5 text-slate-400" />}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                };

                return (
                  <div className="space-y-4">
                    {/* Główny kafelek wprowadzający */}
                    <div className="smoked-liquid-glass rounded-3xl p-5 sm:p-6 border border-white/15 space-y-3 shadow-lg transition-all duration-300">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-indigo-300 uppercase tracking-wider flex items-center space-x-1.5">
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{isEducational ? 'Zagadnienie:' : 'Zadanie:'} {activeGuide.title}</span>
                        </span>
                        <span className="text-[10px] uppercase font-semibold px-3 py-1 rounded-full smoked-liquid-glass border border-white/15 text-slate-300">
                          {isEducational ? 'Edukacja i nauka' : `Kategoria: ${activeGuide.category}`}
                        </span>
                      </div>
                      <p className="text-sm text-[var(--text-primary)] leading-relaxed font-medium">
                        {activeGuide.simplifiedExplanation}
                      </p>
                      {/* Badges dołączonych załączników, jeśli istnieją */}
                      {Array.isArray(activeGuide.attachments) && activeGuide.attachments.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <span className="text-[10px] text-slate-400 uppercase font-semibold">Załączniki:</span>
                          {activeGuide.attachments.map((att, i) => (
                            <span
                              key={att.id || i}
                              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] smoked-liquid-glass border border-indigo-400/30 text-indigo-200"
                            >
                              {att.type === 'image' ? <ImageIcon className="w-3 h-3 text-indigo-300" /> : <FileText className="w-3 h-3 text-indigo-300" />}
                              <span className="max-w-[140px] truncate">{att.name}</span>
                            </span>
                          ))}
                        </div>
                      )}
                      {activeGuide.description && activeGuide.description !== activeGuide.simplifiedExplanation && (
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                          <strong className="text-[var(--text-primary)]">{isEducational ? 'Szerszy kontekst:' : 'Cel i rezultat procedury:'}</strong> {activeGuide.description}
                        </p>
                      )}
                      {renderCardActionsBlock('overview', {
                        id: 'overview',
                        title: activeGuide.title,
                        category: 'context',
                        summary: activeGuide.simplifiedExplanation,
                        content: `${activeGuide.simplifiedExplanation} ${activeGuide.description || ''}`,
                        details: activeGuide.description || activeGuide.simplifiedExplanation
                      })}
                    </div>

                    {/* Dynamiczne kafelki wiedzy dopasowane do natury zadania (Stage 5 & Stage 6) */}
                    {Array.isArray(activeGuide.cards) && activeGuide.cards.length > 0 ? (
                      <div className="space-y-3.5 animate-fadeIn">
                        {activeGuide.cards.map((card, cIdx) => {
                          const getCategoryConfig = (cat: string) => {
                            switch (cat) {
                              case 'preparation':
                                return {
                                  icon: Shield,
                                  colorText: 'text-indigo-300',
                                  iconColor: 'text-indigo-400',
                                  borderHover: 'hover:border-indigo-400/40',
                                  badgeLabel: 'Wymagania i przygotowanie'
                                };
                              case 'concepts':
                              case 'foundations':
                                return {
                                  icon: BookOpen,
                                  colorText: 'text-sky-300',
                                  iconColor: 'text-sky-400',
                                  borderHover: 'hover:border-sky-400/40',
                                  badgeLabel: 'Kluczowe pojęcia i fundamenty'
                                };
                              case 'warnings':
                                return {
                                  icon: AlertTriangle,
                                  colorText: 'text-rose-300',
                                  iconColor: 'text-rose-400',
                                  borderHover: 'hover:border-rose-400/40',
                                  badgeLabel: 'Ostrzeżenia i pułapki'
                                };
                              case 'best_practices':
                                return {
                                  icon: Sparkles,
                                  colorText: 'text-amber-300',
                                  iconColor: 'text-amber-400',
                                  borderHover: 'hover:border-amber-400/40',
                                  badgeLabel: 'Dobre praktyki i zalecenia'
                                };
                              case 'checklist':
                                return {
                                  icon: CheckCircle2,
                                  colorText: 'text-emerald-300',
                                  iconColor: 'text-emerald-400',
                                  borderHover: 'hover:border-emerald-400/40',
                                  badgeLabel: 'Lista kontrolna'
                                };
                              case 'decision':
                                return {
                                  icon: Scale,
                                  colorText: 'text-purple-300',
                                  iconColor: 'text-purple-400',
                                  borderHover: 'hover:border-purple-400/40',
                                  badgeLabel: 'Kryteria wyboru'
                                };
                              case 'next_steps':
                                return {
                                  icon: Compass,
                                  colorText: 'text-teal-300',
                                  iconColor: 'text-teal-400',
                                  borderHover: 'hover:border-teal-400/40',
                                  badgeLabel: 'Następne kroki'
                                };
                              default:
                                return {
                                  icon: Lightbulb,
                                  colorText: 'text-indigo-300',
                                  iconColor: 'text-indigo-400',
                                  borderHover: 'hover:border-indigo-400/40',
                                  badgeLabel: 'Kontekst i wytyczne'
                                };
                            }
                          };

                          const cfg = getCategoryConfig(card.category);
                          const CardIcon = cfg.icon;

                          return (
                            <div
                              key={card.id || `card-${cIdx}`}
                              className={`smoked-liquid-glass rounded-3xl p-5 border border-white/15 space-y-2.5 shadow-md transition-all duration-300 ${cfg.borderHover}`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className={`flex items-center space-x-2 text-xs font-bold ${cfg.colorText}`}>
                                  <CardIcon className={`w-4 h-4 ${cfg.iconColor}`} />
                                  <span>{card.title}</span>
                                </div>
                                <span className="text-[9px] uppercase font-semibold px-2.5 py-0.5 rounded-full smoked-liquid-glass border border-white/10 text-slate-400">
                                  {cfg.badgeLabel}
                                </span>
                              </div>

                              {card.summary && card.summary !== card.content && (
                                <p className="text-xs text-slate-300 font-medium leading-relaxed">
                                  {card.summary}
                                </p>
                              )}

                              <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-line">
                                {card.content}
                              </p>

                              {Array.isArray(card.items) && card.items.length > 0 && (
                                <ul className="space-y-1.5 text-xs text-[var(--text-primary)] pl-2 pt-1">
                                  {card.items.map((item, iIdx) => (
                                    <li key={iIdx} className="flex items-start space-x-2">
                                      <span className={`${cfg.iconColor} font-bold`}>•</span>
                                      <span className="leading-relaxed">{item}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}

                              {renderCardActionsBlock(card.id || `card-${cIdx}`, card)}
                            </div>
                          );
                        })}
                      </div>
                    ) : isEducational && edu ? (
                      <div className="space-y-3.5 animate-fadeIn">
                        {edu.whatIsIt && (
                          <div className="smoked-liquid-glass rounded-3xl p-5 border border-white/15 space-y-2 shadow-md transition-all duration-300">
                            <div className="flex items-center space-x-2 text-xs font-bold text-indigo-300">
                              <BookOpen className="w-4 h-4 text-indigo-400" />
                              <span>Czym jest to zagadnienie i jego definicja</span>
                            </div>
                            <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed">
                              {edu.whatIsIt}
                            </p>
                            {renderCardActionsBlock('edu-whatIsIt', {
                              id: 'edu-whatIsIt',
                              title: 'Definicja i istota zagadnienia',
                              category: 'concepts',
                              summary: edu.whatIsIt,
                              content: edu.whatIsIt,
                              details: edu.whatIsIt
                            })}
                          </div>
                        )}

                        {(edu.howItWorks || edu.whyItWorks) && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                            {edu.howItWorks && (
                              <div className="smoked-liquid-glass rounded-3xl p-5 border border-white/15 space-y-2 shadow-md transition-all duration-300">
                                <div className="flex items-center space-x-2 text-xs font-bold text-sky-300">
                                  <Lightbulb className="w-4 h-4 text-sky-400" />
                                  <span>Mechanizm działania krok po kroku</span>
                                </div>
                                <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed">
                                  {edu.howItWorks}
                                </p>
                                {renderCardActionsBlock('edu-howItWorks', {
                                  id: 'edu-howItWorks',
                                  title: 'Mechanizm działania krok po kroku',
                                  category: 'concepts',
                                  summary: edu.howItWorks,
                                  content: edu.howItWorks,
                                  details: edu.howItWorks
                                })}
                              </div>
                            )}
                            {edu.whyItWorks && (
                              <div className="smoked-liquid-glass rounded-3xl p-5 border border-white/15 space-y-2 shadow-md transition-all duration-300">
                                <div className="flex items-center space-x-2 text-xs font-bold text-teal-300">
                                  <CheckCircle2 className="w-4 h-4 text-teal-400" />
                                  <span>Dlaczego tak działa (intuicja i przyczyna)</span>
                                </div>
                                <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed">
                                  {edu.whyItWorks}
                                </p>
                                {renderCardActionsBlock('edu-whyItWorks', {
                                  id: 'edu-whyItWorks',
                                  title: 'Dlaczego tak działa (intuicja i przyczyna)',
                                  category: 'concepts',
                                  summary: edu.whyItWorks,
                                  content: edu.whyItWorks,
                                  details: edu.whyItWorks
                                })}
                              </div>
                            )}
                          </div>
                        )}

                        {edu.keyRules && edu.keyRules.length > 0 && (
                          <div className="smoked-liquid-glass rounded-3xl p-5 border border-white/15 space-y-2.5 shadow-md transition-all duration-300">
                            <div className="flex items-center space-x-2 text-xs font-bold text-amber-300">
                              <GraduationCap className="w-4 h-4 text-amber-400" />
                              <span>Najważniejsze zasady, prawa i reguły</span>
                            </div>
                            <ul className="space-y-1.5 text-xs text-[var(--text-primary)] pl-2">
                              {edu.keyRules.map((rule, rIdx) => (
                                <li key={rIdx} className="flex items-start space-x-2">
                                  <span className="text-amber-400 font-bold">•</span>
                                  <span className="leading-relaxed">{rule}</span>
                                </li>
                              ))}
                            </ul>
                            {renderCardActionsBlock('edu-keyRules', {
                              id: 'edu-keyRules',
                              title: 'Najważniejsze zasady i prawa',
                              category: 'best_practices',
                              summary: 'Zestawienie najważniejszych reguł merytorycznych.',
                              content: edu.keyRules.join('\n• '),
                              details: edu.keyRules.join('\n'),
                              items: edu.keyRules
                            })}
                          </div>
                        )}

                        {edu.examples && edu.examples.length > 0 && (
                          <div className="smoked-liquid-glass rounded-3xl p-5 border border-white/15 space-y-3 shadow-md transition-all duration-300">
                            <div className="flex items-center space-x-2 text-xs font-bold text-emerald-300">
                              <Sparkles className="w-4 h-4 text-emerald-400" />
                              <span>Praktyczne przykłady zastosowania z omówieniem</span>
                            </div>
                            <div className="grid grid-cols-1 gap-2.5">
                              {edu.examples.map((ex, eIdx) => (
                                <div key={eIdx} className="p-3.5 rounded-2xl smoked-liquid-glass border border-white/10 space-y-1">
                                  <div className="text-xs font-bold text-emerald-300">
                                    {ex.example}
                                  </div>
                                  <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
                                    {ex.explanation}
                                  </div>
                                </div>
                              ))}
                            </div>
                            {renderCardActionsBlock('edu-examples', {
                              id: 'edu-examples',
                              title: 'Praktyczne przykłady zastosowania',
                              category: 'preparation',
                              summary: 'Praktyczne zastosowanie reguły w przykładowych zadaniach.',
                              content: edu.examples.map((e) => `${e.example}: ${e.explanation}`).join('\n'),
                              details: edu.examples.map((e) => `${e.example}: ${e.explanation}`).join('\n')
                            })}
                          </div>
                        )}

                        {edu.commonMistakes && edu.commonMistakes.length > 0 && (
                          <div className="smoked-liquid-glass rounded-3xl p-5 border border-rose-500/35 space-y-2.5 shadow-md bg-rose-950/15 transition-all duration-300">
                            <div className="flex items-center space-x-2 text-xs font-bold text-rose-300">
                              <AlertTriangle className="w-4 h-4 text-rose-400" />
                              <span>Typowe błędy i pułapki — jak ich uniknąć</span>
                            </div>
                            <ul className="space-y-1.5 text-xs text-[var(--text-primary)] pl-2">
                              {edu.commonMistakes.map((mistake, mIdx) => (
                                <li key={mIdx} className="flex items-start space-x-2">
                                  <span className="text-rose-400 font-bold">•</span>
                                  <span className="leading-relaxed">{mistake}</span>
                                </li>
                              ))}
                            </ul>
                            {renderCardActionsBlock('edu-mistakes', {
                              id: 'edu-mistakes',
                              title: 'Typowe błędy i pułapki',
                              category: 'warnings',
                              summary: 'Zestawienie najczęstszych pomyłek i jak ich unikać.',
                              content: edu.commonMistakes.join('\n• '),
                              details: edu.commonMistakes.join('\n'),
                              items: edu.commonMistakes
                            })}
                          </div>
                        )}
                      </div>
                    ) : (
                      /* Dynamiczne karty analityczne dla zadań proceduralnych / technicznych / życiowych */
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 animate-fadeIn">
                        <div className="smoked-liquid-glass rounded-3xl p-5 border border-white/15 space-y-2 shadow-md transition-all duration-300">
                          <div className="flex items-center space-x-2 text-xs font-bold text-sky-300">
                            <Compass className="w-4 h-4 text-sky-400" />
                            <span>Wymagania wstępne i przygotowanie</span>
                          </div>
                          <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                            Przed rozpoczęciem przygotuj dostęp do właściwej sekcji ({activeGuide.steps[0]?.location || 'panel główny'}) oraz upewnij się, że masz niezbędne dane lub uprawnienia, aby przejść przez wszystkie {activeGuide.steps.length} etapy bez przerw.
                          </p>
                          {renderCardActionsBlock('proc-prep', {
                            id: 'proc-prep',
                            title: 'Wymagania wstępne i przygotowanie',
                            category: 'preparation',
                            summary: `Dostęp do: ${activeGuide.steps[0]?.location || 'panel główny'}`,
                            content: `Przed rozpoczęciem przygotuj dostęp do właściwej sekcji (${activeGuide.steps[0]?.location || 'panel główny'}) oraz upewnij się, że masz niezbędne dane lub uprawnienia, aby przejść przez wszystkie ${activeGuide.steps.length} etapy bez przerw.`,
                            details: `Przygotowanie do zadania ${activeGuide.title}: ${activeGuide.steps[0]?.location || ''} - ${activeGuide.steps[0]?.instructions || ''}`
                          })}
                        </div>

                        <div className="smoked-liquid-glass rounded-3xl p-5 border border-white/15 space-y-2 shadow-md transition-all duration-300">
                          <div className="flex items-center space-x-2 text-xs font-bold text-amber-300">
                            <ShieldCheck className="w-4 h-4 text-amber-400" />
                            <span>Bezpieczeństwo i weryfikacja poprawności</span>
                          </div>
                          <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                            {activeGuide.steps[activeGuide.steps.length - 1]?.troubleshootingTip ||
                              'Po każdym etapie sprawdź komunikat zwrotny na ekranie przed przejściem dalej, aby mieć pewność, że zmiany zostały trwale zapisane.'}
                          </p>
                          {renderCardActionsBlock('proc-safety', {
                            id: 'proc-safety',
                            title: 'Bezpieczeństwo i weryfikacja poprawności',
                            category: 'warnings',
                            summary: 'Kontrola poprawności i unikanie błędów podczas wykonywania kroków.',
                            content:
                              activeGuide.steps[activeGuide.steps.length - 1]?.troubleshootingTip ||
                              'Po każdym etapie sprawdź komunikat zwrotny na ekranie przed przejściem dalej, aby mieć pewność, że zmiany zostały trwale zapisane.',
                            details: `${activeGuide.title} - kontrola jakości i unikanie błędów podczas wykonywania kroków.`
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Pasek postępu kroków i interaktywna ścieżka etapów (Stage 7.2, 7.3, 7.4 — ulepszona czytelność i Liquid Glass) */}
              {(() => {
                const completedCount = completedStepIndices.size;
                const skippedCount = skippedStepIndices.size;
                const totalSteps = activeGuide.steps.length;
                const completedProgressPct = totalSteps > 0 ? Math.round((completedCount / totalSteps) * 100) : 0;

                return (
                  <div className="smoked-liquid-glass rounded-3xl p-5 sm:p-7 border border-white/15 space-y-5 transition-all duration-300 shadow-lg">
                    {/* Nagłówek postępu z czytelnymi statystykami i odstępami */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="text-sm sm:text-base font-bold text-white tracking-wide">
                            Postęp procedury: ukończono {completedCount} z {totalSteps}
                          </span>
                          <span className="text-xs font-bold font-mono px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 shadow-sm">
                            {completedProgressPct}% ukończono
                          </span>
                        </div>
                        <p className="text-xs text-slate-300">
                          {completedCount === totalSteps
                            ? 'Wszystkie kroki zostały pomyślnie zrealizowane!'
                            : `Pozostało do ukończenia: ${totalSteps - completedCount} ${
                                totalSteps - completedCount === 1 ? 'krok' : 'kroków'
                              }`}
                        </p>
                      </div>

                      {skippedCount > 0 && (
                        <div className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-rose-500/15 border border-rose-400/40 text-rose-300 flex items-center gap-2 shadow-sm">
                          <X className="w-3.5 h-3.5 text-rose-400" />
                          <span>Pominięto: {skippedCount} (możesz wrócić w każdej chwili)</span>
                        </div>
                      )}
                    </div>

                    {/* Czytelny pasek postępu z wyraźnym tłem */}
                    <div className="w-full bg-slate-950/70 rounded-full h-3.5 overflow-hidden border border-white/15 p-0.5 shadow-inner">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-indigo-500 rounded-full transition-all duration-500 shadow-sm"
                        style={{ width: `${completedProgressPct}%` }}
                      />
                    </div>

                    {/* Ścieżka kapsułek nawigacyjnych z wyraźnymi odstępami i czytelnym stanem */}
                    <div className="space-y-2 pt-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                        Interaktywna ścieżka etapów (kliknij, aby otworzyć wybrany krok powyżej):
                      </span>
                      <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar py-1">
                        {activeGuide.steps.map((st, idx) => {
                          const status = getStepStatus(idx);
                          const isCurrent = status === 'current';
                          const isDone = status === 'completed';
                          const isSkip = status === 'skipped';

                          return (
                            <button
                              key={st.stepNumber || idx}
                              type="button"
                              aria-label={`Przejdź do kroku ${idx + 1}: ${st.title}`}
                              aria-current={isCurrent ? 'step' : undefined}
                              onClick={() => handleNavigateToStep(idx)}
                              className={`group shrink-0 px-4 py-2 rounded-full backdrop-blur-md text-xs font-bold flex items-center gap-2 transition-all duration-200 cursor-pointer min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
                                isCurrent
                                  ? 'smoked-liquid-glass bg-indigo-500/35 border-indigo-400/70 text-white shadow-lg ring-2 ring-indigo-400/40 scale-[1.02]'
                                  : isDone
                                  ? 'smoked-liquid-glass bg-emerald-500/20 border-emerald-400/50 text-emerald-300 hover:bg-emerald-500/30'
                                  : isSkip
                                  ? 'smoked-liquid-glass bg-rose-500/20 border-rose-400/50 text-rose-300 hover:bg-rose-500/30'
                                  : 'smoked-liquid-glass bg-white/[0.05] border-white/15 text-slate-300 hover:text-white hover:bg-white/[0.10] hover:border-white/30'
                              }`}
                              title={`Krok ${idx + 1}: ${st.title} (${
                                isCurrent ? 'Aktywny w edytorze' : isDone ? 'Ukończony' : isSkip ? 'Pominięty' : 'Oczekuje'
                              })`}
                            >
                              <span
                                className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-mono shrink-0 ${
                                  isDone
                                    ? 'bg-emerald-500/30 text-emerald-200'
                                    : isSkip
                                    ? 'bg-rose-500/30 text-rose-200'
                                    : isCurrent
                                    ? 'bg-indigo-500/50 text-white animate-pulse'
                                    : 'bg-white/10 text-slate-400'
                                }`}
                              >
                                {isDone ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                                ) : isSkip ? (
                                  <X className="w-3.5 h-3.5 text-rose-300 animate-pop-x" />
                                ) : (
                                  idx + 1
                                )}
                              </span>
                              <span>Krok {idx + 1}</span>
                              {isCurrent && (
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-400/30 text-indigo-200 uppercase font-semibold">
                                  Aktywny
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Główna karta aktywnego kroku (Stage 7.3, 7.4, 7.5 — przestronna i czytelna) */}
              <div
                ref={stepCardRef}
                className="smoked-liquid-glass rounded-3xl p-6 sm:p-8 border border-indigo-400/40 space-y-6 shadow-xl transition-colors duration-200"
              >
                {/* Nagłówek aktywnego kroku */}
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
                  <div className="flex items-center space-x-3.5">
                    <span
                      className={`w-10 h-10 rounded-full font-bold text-sm flex items-center justify-center border shadow-md shrink-0 backdrop-blur-md ${
                        completedStepIndices.has(safeCurrentStepIndex)
                          ? 'bg-emerald-500/25 text-emerald-300 border-emerald-400/40'
                          : skippedStepIndices.has(safeCurrentStepIndex)
                          ? 'bg-rose-500/25 text-rose-300 border-rose-400/40'
                          : 'bg-indigo-500/30 text-indigo-200 border-indigo-400/50 ring-2 ring-indigo-400/30'
                      }`}
                    >
                      {completedStepIndices.has(safeCurrentStepIndex) ? (
                        <Check className="w-5 h-5 text-emerald-300" />
                      ) : skippedStepIndices.has(safeCurrentStepIndex) ? (
                        <X className="w-5 h-5 text-rose-300 animate-pop-x" />
                      ) : (
                        currentStep.stepNumber || safeCurrentStepIndex + 1
                      )}
                    </span>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h3 className="text-lg sm:text-xl font-bold text-white tracking-wide">
                          {currentStep.title}
                        </h3>
                        {completedStepIndices.has(safeCurrentStepIndex) ? (
                          <span className="px-3.5 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 flex items-center gap-1.5 shadow-sm backdrop-blur-md">
                            <Check className="w-3.5 h-3.5" /> Ukończony
                          </span>
                        ) : skippedStepIndices.has(safeCurrentStepIndex) ? (
                          <span className="px-3.5 py-1 rounded-full text-xs font-bold bg-rose-500/20 text-rose-300 border border-rose-400/40 flex items-center gap-1.5 shadow-sm backdrop-blur-md">
                            <X className="w-3.5 h-3.5 text-rose-300 animate-pop-x" /> Pominięty (wymaga powrotu)
                          </span>
                        ) : (
                          <span className="px-3.5 py-1 rounded-full text-xs font-bold bg-indigo-500/25 text-indigo-200 border border-indigo-400/50 flex items-center gap-1.5 shadow-sm ring-1 ring-indigo-400/40 backdrop-blur-md">
                            <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse" />
                            W trakcie realizacji
                          </span>
                        )}
                      </div>
                      {currentStep.location && (
                        <span className="text-xs text-sky-300 font-medium flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-sky-400" />
                          <span>Lokalizacja / Kontekst: {currentStep.location}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {currentStep.visualHint && (
                      <span className="text-xs px-3.5 py-1 rounded-full smoked-liquid-glass backdrop-blur-md border border-white/15 text-slate-300 shadow-sm">
                        {currentStep.visualHint}
                      </span>
                    )}

                    {/* Szybkie przełączenie ukończenia bieżącego kroku */}
                    <button
                      type="button"
                      aria-pressed={completedStepIndices.has(safeCurrentStepIndex)}
                      onClick={() => handleToggleStepCompletion(safeCurrentStepIndex)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold smoked-liquid-glass backdrop-blur-md border transition-all duration-200 cursor-pointer flex items-center gap-1.5 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
                        completedStepIndices.has(safeCurrentStepIndex)
                          ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                          : 'border-white/20 text-slate-300 hover:text-white hover:border-emerald-400/40'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>
                        {completedStepIndices.has(safeCurrentStepIndex) ? 'Cofnij zaliczenie' : 'Zalicz ten krok'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Pełna treść instrukcji kroku — czytelna i przestronna */}
                <div className="p-5 sm:p-6 rounded-2xl smoked-liquid-glass border border-white/15 space-y-2.5 shadow-sm">
                  <span className="text-xs font-bold text-indigo-300 uppercase tracking-wider block">
                    Instrukcja wykonania:
                  </span>
                  <p className="text-sm sm:text-base text-slate-100 leading-relaxed font-normal">
                    {currentStep.instructions}
                  </p>
                </div>

                {/* Akcje podwójne: Więcej szczegółów oraz Pogłębiaj z AI (Stage 7.5) */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {/* Akcja 1: Więcej szczegółów (dokładna dekompozycja etapu bez opóźnień sieciowych) */}
                  <button
                    type="button"
                    aria-expanded={!!stepDetailsOpen[safeCurrentStepIndex]}
                    aria-controls="active-step-details"
                    onClick={() => handleToggleStepDetails(safeCurrentStepIndex)}
                    className="px-4 py-2.5 rounded-full smoked-liquid-glass border border-white/15 hover:border-indigo-400/40 text-xs font-semibold text-white inline-flex items-center gap-2 transition-all duration-200 hover:scale-[1.02] cursor-pointer shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                  >
                    {stepDetailsOpen[safeCurrentStepIndex] ? (
                      <>
                        <ChevronUp className="w-4 h-4 text-slate-400" />
                        <span>Zwiń szczegóły</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                        <span>Więcej szczegółów (5 elementów procedury)</span>
                      </>
                    )}
                  </button>

                  {/* Akcja 2: Pogłębiaj z AI (autentyczne wywołanie backendu AI z badaniami i pro-tipami) */}
                  <button
                    type="button"
                    aria-expanded={!!(stepExpansions[safeCurrentStepIndex]?.isOpen || stepExpansions[safeCurrentStepIndex]?.data || currentStep.deepenedAnalysis)}
                    aria-controls="active-step-deepening"
                    onClick={() => handleDeepenStepWithAI(safeCurrentStepIndex)}
                    disabled={stepExpansions[safeCurrentStepIndex]?.loading}
                    className="px-4 py-2.5 rounded-full smoked-liquid-glass border border-indigo-400/40 text-xs font-semibold text-indigo-200 hover:text-white inline-flex items-center gap-2 transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] cursor-pointer shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                  >
                    {stepExpansions[safeCurrentStepIndex]?.loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-indigo-300" />
                        <span>Analizuję krok z AI...</span>
                      </>
                    ) : stepExpansions[safeCurrentStepIndex]?.data ||
                      currentStep.deepenedAnalysis ||
                      stepAnalysis[safeCurrentStepIndex] ? (
                      <>
                        <Sparkles className="w-4 h-4 text-indigo-300" />
                        <span>
                          {stepExpansions[safeCurrentStepIndex]?.isOpen ? 'Zwiń analizę AI' : 'Pokaż analizę AI'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 text-indigo-300" />
                        <span>Pogłębiaj z AI</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Rozwinięcie Akcji 1: Szczegóły kroku (dokładniejsza, 5-elementowa dekompozycja) */}
                {stepDetailsOpen[safeCurrentStepIndex] && (
                  <div id="active-step-details" className="space-y-3.5 animate-fadeIn pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5" />
                        <span>Szczegółowa dekompozycja etapu (5 elementów procedury):</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {/* 1. Gdzie / Kontekst */}
                      <div className="p-4 rounded-2xl smoked-liquid-glass border border-sky-400/30 bg-sky-500/[0.04] space-y-2 transition-all">
                        <div className="flex items-center space-x-2 text-xs font-bold text-sky-300">
                          <MapPin className="w-4 h-4 text-sky-400 shrink-0" />
                          <span>1. Gdzie / Środowisko i narzędzia:</span>
                        </div>
                        <p className="text-xs text-slate-100 font-medium leading-relaxed">
                          {currentStep.location ||
                            'Sekcja robocza zadania, formularz lub właściwa aplikacja docelowa'}
                        </p>
                      </div>

                      {/* 2. Co dokładnie zrobić */}
                      <div className="p-4 rounded-2xl smoked-liquid-glass border border-emerald-400/30 bg-emerald-500/[0.04] space-y-2 transition-all">
                        <div className="flex items-center space-x-2 text-xs font-bold text-emerald-300">
                          <MousePointerClick className="w-4 h-4 text-emerald-400 shrink-0" />
                          <span>2. Co dokładnie zrobić krok po kroku:</span>
                        </div>
                        <p className="text-xs text-slate-100 font-medium leading-relaxed">
                          {currentStep.action || currentStep.instructions}
                        </p>
                      </div>

                      {/* 3. Dlaczego to ważne */}
                      <div className="p-4 rounded-2xl smoked-liquid-glass border border-amber-400/30 bg-amber-500/[0.04] space-y-2 transition-all">
                        <div className="flex items-center space-x-2 text-xs font-bold text-amber-300">
                          <Lightbulb className="w-4 h-4 text-amber-400 shrink-0" />
                          <span>3. Dlaczego to ważne (Uzasadnienie):</span>
                        </div>
                        <p className="text-xs text-slate-200 leading-relaxed">
                          {currentStep.rationale ||
                            'Prawidłowe wykonanie tego etapu gwarantuje poprawność danych i zapobiega błędom w dalszej części procedury.'}
                        </p>
                      </div>

                      {/* 4. Oczekiwany rezultat */}
                      <div className="p-4 rounded-2xl smoked-liquid-glass border border-teal-400/30 bg-teal-500/[0.04] space-y-2 transition-all">
                        <div className="flex items-center space-x-2 text-xs font-bold text-teal-300">
                          <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
                          <span>4. Oczekiwany rezultat i stan docelowy:</span>
                        </div>
                        <p className="text-xs text-slate-200 leading-relaxed">
                          {currentStep.expectedResult ||
                            'Potwierdzenie zapisu, zmiana stanu dokumentu/systemu lub przejście do kolejnego etapu.'}
                        </p>
                      </div>

                      {/* 5. Weryfikacja wykonania */}
                      <div className="p-4 rounded-2xl smoked-liquid-glass border border-indigo-400/30 bg-indigo-500/[0.04] space-y-2 transition-all md:col-span-2 lg:col-span-2">
                        <div className="flex items-center space-x-2 text-xs font-bold text-indigo-300">
                          <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0" />
                          <span>5. Weryfikacja poprawności i bezpieczeństwo:</span>
                        </div>
                        <p className="text-xs text-slate-200 leading-relaxed">
                          {currentStep.verificationCheck ||
                            currentStep.troubleshootingTip ||
                            'Przed przejściem dalej sprawdź komunikat na ekranie i upewnij się, że operacja powiodła się bez ostrzeżeń.'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Rozwinięcie Akcji 2: Autentyczna pogłębiona analiza AI dla wybranego kroku (czytelniejszy Liquid Glass) */}
                {(() => {
                  const exp = stepExpansions[safeCurrentStepIndex];
                  const fallbackAnalysis = stepAnalysis[safeCurrentStepIndex];
                  const analysisData =
                    exp?.data ||
                    (typeof currentStep.deepenedAnalysis === 'object'
                      ? (currentStep.deepenedAnalysis as DeepenedAnalysis)
                      : null) ||
                    fallbackAnalysis;
                  const textAnalysis =
                    typeof currentStep.deepenedAnalysis === 'string'
                      ? currentStep.deepenedAnalysis
                      : currentStep.deepenedExplanation;

                  if (!exp?.isOpen && !analysisData && !textAnalysis) return null;
                  if (exp && !exp.isOpen) return null;

                  if (exp?.error) {
                    return (
                      <div className="p-4 sm:p-5 rounded-2xl smoked-liquid-glass border border-rose-500/40 bg-rose-950/25 text-rose-200 text-xs sm:text-sm flex items-center justify-between gap-3 animate-fadeIn">
                        <span>{exp.error}</span>
                        <button
                          type="button"
                          onClick={() => handleDeepenStepWithAI(safeCurrentStepIndex)}
                          className="px-4 py-1.5 rounded-full bg-rose-500/30 hover:bg-rose-500/50 text-white font-semibold cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/80 focus-visible:ring-offset-1 focus-visible:ring-offset-slate-900"
                        >
                          Spróbuj ponownie
                        </button>
                      </div>
                    );
                  }

                  if (!analysisData && !textAnalysis) return null;

                  return (
                    <div id="active-step-deepening" className="p-5 sm:p-6 rounded-3xl smoked-liquid-glass border border-indigo-400/40 space-y-4 animate-fadeIn shadow-xl">
                      <div className="flex items-center space-x-2.5 text-indigo-300 font-bold text-sm sm:text-base border-b border-white/10 pb-3">
                        <div className="w-7 h-7 rounded-lg bg-indigo-500/25 border border-indigo-400/40 flex items-center justify-center text-indigo-300">
                          <Sparkles className="w-4 h-4 text-indigo-400" />
                        </div>
                        <span>Eksperckie rozwinięcie AI: {currentStep.title}</span>
                      </div>

                      <p className="text-xs sm:text-sm text-slate-100 leading-relaxed font-normal">
                        {analysisData?.detailedAnalysis || textAnalysis}
                      </p>

                      {analysisData?.proTips && analysisData.proTips.length > 0 && (
                        <div className="p-4 rounded-2xl bg-amber-500/[0.08] border border-amber-400/30 space-y-2">
                          <span className="font-bold text-xs sm:text-sm text-amber-300 flex items-center space-x-2">
                            <Lightbulb className="w-4 h-4 text-amber-400" />
                            <span>Wskazówki eksperta (Pro-tips):</span>
                          </span>
                          <ul className="space-y-1.5 text-xs sm:text-sm text-amber-100/90 pl-2">
                            {analysisData.proTips.map((tip: string, idx: number) => (
                              <li key={idx} className="flex items-start space-x-2">
                                <span className="text-amber-400 font-bold">•</span>
                                <span className="leading-relaxed">{tip}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {analysisData?.alternativePaths && analysisData.alternativePaths.length > 0 && (
                        <div className="p-4 rounded-2xl bg-cyan-500/[0.08] border border-cyan-400/30 space-y-2">
                          <span className="font-bold text-xs sm:text-sm text-cyan-300 flex items-center space-x-2">
                            <Sparkles className="w-4 h-4 text-cyan-400" />
                            <span>Alternatywne ścieżki i skróty:</span>
                          </span>
                          <ul className="space-y-1.5 text-xs sm:text-sm text-cyan-100/90 pl-2">
                            {analysisData.alternativePaths.map((alt: string, idx: number) => (
                              <li key={idx} className="flex items-start space-x-2">
                                <span className="text-cyan-400 font-bold">•</span>
                                <span className="leading-relaxed">{alt}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {analysisData?.commonPitfalls && analysisData.commonPitfalls.length > 0 && (
                        <div className="p-4 rounded-2xl bg-rose-500/[0.08] border border-rose-400/30 space-y-2">
                          <span className="font-bold text-xs sm:text-sm text-rose-300 flex items-center space-x-2">
                            <AlertTriangle className="w-4 h-4 text-rose-400" />
                            <span>Częste błędy i pułapki (czego unikać):</span>
                          </span>
                          <ul className="space-y-1.5 text-xs sm:text-sm text-rose-100/90 pl-2">
                            {analysisData.commonPitfalls.map((pit: string, idx: number) => (
                              <li key={idx} className="flex items-start space-x-2">
                                <span className="text-rose-400 font-bold">•</span>
                                <span className="leading-relaxed">{pit}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {analysisData?.citations && analysisData.citations.length > 0 && (
                        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5 mr-1">
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Zweryfikowane źródła:</span>
                          </span>
                          {analysisData.citations.map((cit: any, cIdx: number) => (
                            <a
                              key={cIdx}
                              href={cit.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-indigo-500/25 border border-white/12 hover:border-indigo-400/50 text-xs text-slate-200 hover:text-white transition-all cursor-pointer inline-flex items-center gap-1.5 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                            >
                              <span>{cit.title}</span>
                              <ExternalLink className="w-3 h-3 text-slate-400" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Sekcja ratunkowa w razie problemów */}
                {isStuck ? (
                  <div className="p-4 rounded-2xl smoked-liquid-glass bg-amber-950/30 border border-amber-400/40 space-y-1.5 animate-fadeIn text-xs">
                    <div className="flex items-center space-x-1.5 font-bold text-amber-300">
                      <LifeBuoy className="w-4 h-4" />
                      <span>Wskazówka pomocnicza / Gdy coś wygląda inaczej:</span>
                    </div>
                    <p className="text-amber-100 leading-relaxed pl-5">
                      {currentStep.troubleshootingTip ||
                        'Skorzystaj z rozwinięcia AI, aby uzyskać dodatkowe wskazówki.'}
                    </p>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsStuck(true)}
                    className="px-3.5 py-1.5 rounded-full smoked-liquid-glass border border-amber-400/30 text-xs text-amber-200 hover:text-white inline-flex items-center space-x-1.5 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                    <span>Potrzebujesz dodatkowej wskazówki do tego etapu? Kliknij tutaj</span>
                  </button>
                )}

                {/* Przyciski nawigacyjne aktywnego kroku (Cofnij krok [lewa strona] -> Pomiń ten krok -> Kontynuuj w czacie -> Krok wykonany [prawa strona], bez linii oddzielającej) */}
                <div className="flex flex-wrap items-center gap-2.5 pt-3">
                  {/* 1. Cofnij krok (po lewej stronie) */}
                  <button
                    type="button"
                    onClick={handlePrevStep}
                    disabled={safeCurrentStepIndex === 0}
                    className="px-5 py-2.5 rounded-full smoked-liquid-glass backdrop-blur-md border border-white/15 text-xs font-semibold text-[var(--text-secondary)] hover:text-white disabled:opacity-30 disabled:cursor-not-allowed flex items-center space-x-1.5 min-h-[44px] transition-all duration-200 hover:scale-[1.02] active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Cofnij krok</span>
                  </button>

                  {/* 2. Pomiń ten krok */}
                  <button
                    type="button"
                    onClick={handleSkipCurrentStep}
                    className="px-4 py-2.5 rounded-full smoked-liquid-glass backdrop-blur-md hover:bg-rose-500/15 border border-rose-400/30 hover:border-rose-400/50 text-xs font-bold text-rose-200 hover:text-white flex items-center space-x-1.5 min-h-[44px] transition-all duration-200 hover:scale-[1.02] active:scale-95 cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                    title="Pomiń ten krok i przejdź do kolejnego (krok zostanie oznaczony jako pominięty, a nie ukończony)"
                  >
                    <X className="w-4 h-4 text-rose-400 animate-pop-x group-hover:rotate-90 transition-transform duration-200" />
                    <span>Pomiń ten krok</span>
                  </button>

                  {/* 3. Kontynuuj w czacie */}
                  {onContinueInChat && (
                    <button
                      type="button"
                      onClick={handleContinueInChatAction}
                      className="px-4 py-2.5 rounded-full smoked-liquid-glass backdrop-blur-md bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 text-xs font-bold text-sky-200 hover:text-white flex items-center space-x-1.5 min-h-[44px] transition-all duration-200 hover:scale-[1.02] active:scale-95 cursor-pointer shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                      title="Kontynuuj ten przewodnik w Czacie AI"
                    >
                      <MessageSquare className="w-4 h-4 text-sky-300" />
                      <span>Kontynuuj w czacie</span>
                    </button>
                  )}

                  {/* 4. Krok wykonany (po prawej stronie, na brzegu) */}
                  <button
                    type="button"
                    onClick={handleCompleteCurrentStep}
                    className="sm:ml-auto liquid-glass-button-primary px-6 py-2.5 rounded-full backdrop-blur-md text-white text-xs font-bold flex items-center space-x-1.5 transition-all duration-200 hover:scale-[1.02] min-h-[44px] cursor-pointer shadow-lg active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {safeCurrentStepIndex + 1 < activeGuide.steps.length
                        ? 'Krok wykonany'
                        : 'Zakończ przewodnik'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Pełna lista wszystkich kroków procedury (przejrzysty spis z podglądem statusu i przełączaniem aktywnego etapu) */}
              <div className="space-y-4 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 backdrop-blur-md">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm sm:text-base font-bold text-white">
                        Wszystkie etapy procedury ({activeGuide.steps.length} kroków)
                      </h4>
                      <p className="text-xs text-slate-400">
                        Kliknij dowolny etap z listy, aby otworzyć go do realizacji w głównym oknie powyżej
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {activeGuide.steps.map((step, sIdx) => {
                    const status = getStepStatus(sIdx);
                    const isCurrent = status === 'current';
                    const isDone = status === 'completed';
                    const isSkipped = status === 'skipped';

                    return (
                      <div
                        key={step.stepNumber || sIdx}
                        ref={(el) => {
                          stepItemRefs.current[sIdx] = el;
                        }}
                        onClick={() => handleNavigateToStep(sIdx)}
                        role="button"
                        tabIndex={0}
                        aria-label={`Przejdź do kroku ${step.stepNumber || sIdx + 1}: ${step.title}`}
                        aria-current={isCurrent ? 'step' : undefined}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleNavigateToStep(sIdx);
                          }
                        }}
                        className={`w-full rounded-full px-5 sm:px-6 py-3.5 sm:py-4 smoked-liquid-glass backdrop-blur-md border transition-all duration-200 cursor-pointer flex items-center justify-between gap-3 text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
                          isCurrent
                            ? 'border-indigo-400/60 bg-indigo-500/[0.12] shadow-lg ring-1 ring-indigo-400/50'
                            : isDone
                            ? 'border-emerald-400/30 bg-emerald-500/[0.04] hover:bg-emerald-500/[0.08] hover:border-emerald-400/50'
                            : isSkipped
                            ? 'border-rose-400/30 bg-rose-500/[0.04] hover:bg-rose-500/[0.08] hover:border-rose-400/50'
                            : 'border-white/12 hover:border-white/25 hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0 flex-1">
                          {/* Numer kroku i ikona statusu — idealne kółko */}
                          <span
                            className={`w-9 h-9 rounded-full text-xs font-bold flex items-center justify-center border shrink-0 transition-all backdrop-blur-md ${
                              isDone
                                ? 'bg-emerald-500/25 border-emerald-400/40 text-emerald-300'
                                : isSkipped
                                ? 'bg-rose-500/25 border-rose-400/40 text-rose-300'
                                : isCurrent
                                ? 'bg-indigo-500/35 border-indigo-400/60 text-white ring-2 ring-indigo-400/40'
                                : 'bg-white/10 border-white/15 text-slate-300'
                            }`}
                          >
                            {isDone ? (
                              <Check className="w-4 h-4 text-emerald-300" />
                            ) : isSkipped ? (
                              <X className="w-4 h-4 text-rose-300 animate-pop-x" />
                            ) : (
                              step.stepNumber || sIdx + 1
                            )}
                          </span>

                          {/* Tytuł etapu i lokalizacja */}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-mono font-bold text-slate-400">
                                Krok {step.stepNumber || sIdx + 1}:
                              </span>
                              <span
                                className={`text-sm font-bold transition-colors truncate ${
                                  isCurrent
                                    ? 'text-white'
                                    : 'text-slate-100 group-hover:text-indigo-300'
                                }`}
                              >
                                {step.title}
                              </span>
                            </div>
                            {step.location && (
                              <span className="text-xs text-slate-400 block mt-0.5 truncate">
                                Kontekst: {step.location}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Status etapu z efektem blura i strzałka przejścia */}
                        <div className="flex items-center gap-2.5 shrink-0 self-center">
                          {isDone ? (
                            <span className="px-3.5 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 flex items-center gap-1.5 shadow-sm backdrop-blur-md">
                              <Check className="w-3.5 h-3.5" />
                              <span>Ukończono</span>
                            </span>
                          ) : isSkipped ? (
                            <span className="px-3.5 py-1 rounded-full text-xs font-bold bg-rose-500/20 text-rose-300 border border-rose-400/40 flex items-center gap-1.5 shadow-sm backdrop-blur-md">
                              <X className="w-3.5 h-3.5 text-rose-300 animate-pop-x" />
                              <span>Pominięto</span>
                            </span>
                          ) : isCurrent ? (
                            <span className="px-3.5 py-1 rounded-full text-xs font-bold bg-indigo-500/25 text-indigo-200 border border-indigo-400/50 flex items-center gap-1.5 shadow-sm ring-1 ring-indigo-400/40 backdrop-blur-md">
                              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse" />
                              <span>W trakcie</span>
                            </span>
                          ) : (
                            <span className="px-3.5 py-1 rounded-full text-xs font-medium bg-white/[0.05] text-slate-400 border border-white/10 backdrop-blur-md">
                              Do wykonania
                            </span>
                          )}

                          <div className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 group-hover:text-white group-hover:bg-white/10 group-hover:translate-x-0.5 transition-all">
                            <ChevronRight className="w-4 h-4" />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 4 Zbalansowane Akcje Asystenta Pomocy na dole planu (Stage 8) */}
              <div className="smoked-liquid-glass rounded-3xl p-6 sm:p-7 border border-white/15 space-y-4 shadow-xl backdrop-blur-md">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <div className="flex items-center space-x-2 text-slate-200">
                    <Sparkles className="w-4 h-4 text-indigo-400" />
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      Dalsze kroki i integracje asystenta
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    Przenieś do czatu, utrwal w notatkach lub pobierz plan
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {/* 1. Kontynuuj w czacie */}
                  <button
                    type="button"
                    onClick={handleContinueInChatAction}
                    className="p-4 rounded-2xl smoked-liquid-glass backdrop-blur-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 hover:border-sky-400/60 text-left transition-all duration-200 hover:scale-[1.02] active:scale-98 cursor-pointer flex flex-col justify-between group shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                    title="Przenieś cały kontekst i stan kroków do Czatu AI"
                  >
                    <div className="flex items-center justify-between w-full mb-3">
                      <div className="w-9 h-9 rounded-xl bg-sky-500/25 border border-sky-400/40 flex items-center justify-center text-sky-300 group-hover:text-white group-hover:scale-105 transition-all">
                        <MessageSquare className="w-4 h-4" />
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-400/20 text-sky-200 border border-sky-300/30">
                        Czat AI
                      </span>
                    </div>
                    <div>
                      <div className="text-xs font-bold text-sky-100 group-hover:text-white">
                        Kontynuuj w czacie
                      </div>
                      <div className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                        Dyskutuj i pytaj z pełnym kontekstem kroków
                      </div>
                    </div>
                  </button>

                  {/* 2. Zapisz w notatniku */}
                  {!isLockedByMode && (
                  <button
                    type="button"
                    onClick={handleSaveToNotebookAction}
                    className="p-4 rounded-2xl smoked-liquid-glass backdrop-blur-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 hover:border-amber-400/60 text-left transition-all duration-200 hover:scale-[1.02] active:scale-98 cursor-pointer flex flex-col justify-between group shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                    title="Zapisz do notatnika i skopiuj do schowka"
                  >
                    <div className="flex items-center justify-between w-full mb-3">
                      <div className="w-9 h-9 rounded-xl bg-amber-500/25 border border-amber-400/40 flex items-center justify-center text-amber-300 group-hover:text-white group-hover:scale-105 transition-all">
                        {isSavedToNotebook ? <Check className="w-4 h-4 text-emerald-400" /> : <Bookmark className="w-4 h-4" />}
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${isSavedToNotebook ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/40' : 'bg-amber-400/20 text-amber-200 border-amber-300/30'}`}>
                        {isSavedToNotebook ? 'Zapisano' : 'Notatnik'}
                      </span>
                    </div>
                    <div>
                      <div className="text-xs font-bold text-amber-100 group-hover:text-white">
                        {isSavedToNotebook ? 'Zapisano w notatniku' : 'Zapisz w notatniku'}
                      </div>
                      <div className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                        Kopia do schowka i utrwalenie w profilu
                      </div>
                    </div>
                  </button>
                  )}

                  {/* 3. Udostępnij */}
                  {!isLockedByMode && (
                  <button
                    type="button"
                    onClick={handleShareGuideAction}
                    className="p-4 rounded-2xl smoked-liquid-glass backdrop-blur-md bg-purple-500/15 hover:bg-purple-500/25 border border-purple-400/35 hover:border-purple-400/60 text-left transition-all duration-200 hover:scale-[1.02] active:scale-98 cursor-pointer flex flex-col justify-between group shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                    title="Wygeneruj unikalny link do udostępnienia"
                  >
                    <div className="flex items-center justify-between w-full mb-3">
                      <div className="w-9 h-9 rounded-xl bg-purple-500/25 border border-purple-400/40 flex items-center justify-center text-purple-300 group-hover:text-white group-hover:scale-105 transition-all">
                        {isShared ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4" />}
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${isShared ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/40' : 'bg-purple-400/20 text-purple-200 border-purple-300/30'}`}>
                        {isShared ? 'Skopiowano' : 'Share'}
                      </span>
                    </div>
                    <div>
                      <div className="text-xs font-bold text-purple-100 group-hover:text-white">
                        {isShared ? 'Link skopiowany!' : 'Udostępnij'}
                      </div>
                      <div className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                        Bezpieczny link bez danych prywatnych
                      </div>
                    </div>
                  </button>
                  )}

                  {/* 4. Pobierz */}
                  <button
                    type="button"
                    onClick={handleDownloadGuideAction}
                    className="p-4 rounded-2xl smoked-liquid-glass backdrop-blur-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 hover:border-emerald-400/60 text-left transition-all duration-200 hover:scale-[1.02] active:scale-98 cursor-pointer flex flex-col justify-between group shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                    title="Pobierz dokument jako czysty plik Markdown"
                  >
                    <div className="flex items-center justify-between w-full mb-3">
                      <div className="w-9 h-9 rounded-xl bg-emerald-500/25 border border-emerald-400/40 flex items-center justify-center text-emerald-300 group-hover:text-white group-hover:scale-105 transition-all">
                        <FileDown className="w-4 h-4" />
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 border border-emerald-300/30">
                        Markdown .md
                      </span>
                    </div>
                    <div>
                      <div className="text-xs font-bold text-emerald-100 group-hover:text-white">
                        Pobierz dokument
                      </div>
                      <div className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                        Czysty plik do Notion, Obsidianu i druku
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* Ekran zakończenia przewodnika (widoczny również po otwarciu ukończonego zadania z Historii, z możliwością cofania kroków) */
            <div className="space-y-5 animate-fadeIn">
              <div className="smoked-liquid-glass rounded-3xl p-8 sm:p-10 border border-emerald-500/35 text-center space-y-6 shadow-2xl transition-colors duration-200">
                <div className="w-16 h-16 rounded-2xl bg-emerald-600/20 border border-emerald-500/35 mx-auto flex items-center justify-center text-emerald-400 shadow-lg">
                  <CheckCircle2 className="w-8 h-8" />
                </div>

                <div className="space-y-2">
                  {skippedStepIndices.size > 0 ? (
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-300 text-xs font-bold uppercase tracking-wider backdrop-blur-md">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Procedura zakończona (pominięto: {skippedStepIndices.size})</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 text-xs font-bold uppercase tracking-wider backdrop-blur-md">
                      <Check className="w-3.5 h-3.5" />
                      <span>Ukończono</span>
                    </span>
                  )}
                  <h3 className="text-2xl font-bold text-[var(--text-primary)]">
                    {skippedStepIndices.size > 0 ? 'Procedura dobiegła końca' : 'Świetna robota! Zadanie ukończone'}
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
                    {skippedStepIndices.size > 0
                      ? `Zrealizowano ${completedStepIndices.size} z ${activeGuide?.steps?.length || 0} etapów procedury ${activeGuide?.title} (pominięte etapy: ${skippedStepIndices.size}). Możesz w każdej chwili cofnąć krok, aby uzupełnić pominięte etapy.`
                      : `Wszystkie etapy procedury ${activeGuide?.title} zostały pomyślnie zrealizowane. Możesz w każdej chwili cofnąć krok, aby wrócić do wybranego etapu.`}
                  </p>
                </div>

                {/* 4 Zbalansowane Akcje Asystenta Pomocy na ekranie zakończenia (Stage 8) */}
                <div className="max-w-3xl mx-auto w-full smoked-liquid-glass rounded-3xl p-5 sm:p-6 border border-white/15 space-y-4 shadow-xl backdrop-blur-md text-left">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
                    <div className="flex items-center space-x-2 text-slate-200">
                      <Sparkles className="w-4 h-4 text-emerald-400" />
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                        Dalsze kroki i zachowanie rezultatów
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400">
                      Zsynchronizuj z czatem, zapisz w notatniku lub wyeksportuj
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {/* 1. Kontynuuj w czacie */}
                    <button
                      type="button"
                      onClick={handleContinueInChatAction}
                      className="p-4 rounded-2xl smoked-liquid-glass backdrop-blur-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 hover:border-sky-400/60 text-left transition-all duration-200 hover:scale-[1.02] active:scale-98 cursor-pointer flex flex-col justify-between group shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                      title="Przenieś cały kontekst do Czatu AI"
                    >
                      <div className="flex items-center justify-between w-full mb-3">
                        <div className="w-9 h-9 rounded-xl bg-sky-500/25 border border-sky-400/40 flex items-center justify-center text-sky-300 group-hover:text-white group-hover:scale-105 transition-all">
                          <MessageSquare className="w-4 h-4" />
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-400/20 text-sky-200 border border-sky-300/30">
                          Czat AI
                        </span>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-sky-100 group-hover:text-white">
                          Kontynuuj w czacie
                        </div>
                        <div className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                          Dyskutuj i pytaj z pełnym kontekstem kroków
                        </div>
                      </div>
                    </button>

                    {/* 2. Zapisz w notatniku */}
                    {!isLockedByMode && (
                    <button
                      type="button"
                      onClick={handleSaveToNotebookAction}
                      className="p-4 rounded-2xl smoked-liquid-glass backdrop-blur-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 hover:border-amber-400/60 text-left transition-all duration-200 hover:scale-[1.02] active:scale-98 cursor-pointer flex flex-col justify-between group shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                      title="Zapisz do notatnika i skopiuj do schowka"
                    >
                      <div className="flex items-center justify-between w-full mb-3">
                        <div className="w-9 h-9 rounded-xl bg-amber-500/25 border border-amber-400/40 flex items-center justify-center text-amber-300 group-hover:text-white group-hover:scale-105 transition-all">
                          {isSavedToNotebook ? <Check className="w-4 h-4 text-emerald-400" /> : <Bookmark className="w-4 h-4" />}
                        </div>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${isSavedToNotebook ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/40' : 'bg-amber-400/20 text-amber-200 border-amber-300/30'}`}>
                          {isSavedToNotebook ? 'Zapisano' : 'Notatnik'}
                        </span>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-amber-100 group-hover:text-white">
                          {isSavedToNotebook ? 'Zapisano w notatniku' : 'Zapisz w notatniku'}
                        </div>
                        <div className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                          Kopia do schowka i utrwalenie w profilu
                        </div>
                      </div>
                    </button>
                    )}

                    {/* 3. Udostępnij */}
                    {!isLockedByMode && (
                    <button
                      type="button"
                      onClick={handleShareGuideAction}
                      className="p-4 rounded-2xl smoked-liquid-glass backdrop-blur-md bg-purple-500/15 hover:bg-purple-500/25 border border-purple-400/35 hover:border-purple-400/60 text-left transition-all duration-200 hover:scale-[1.02] active:scale-98 cursor-pointer flex flex-col justify-between group shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                      title="Wygeneruj unikalny link do udostępnienia"
                    >
                      <div className="flex items-center justify-between w-full mb-3">
                        <div className="w-9 h-9 rounded-xl bg-purple-500/25 border border-purple-400/40 flex items-center justify-center text-purple-300 group-hover:text-white group-hover:scale-105 transition-all">
                          {isShared ? <Check className="w-4 h-4 text-emerald-400" /> : <Share2 className="w-4 h-4" />}
                        </div>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${isShared ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/40' : 'bg-purple-400/20 text-purple-200 border-purple-300/30'}`}>
                          {isShared ? 'Skopiowano' : 'Share'}
                        </span>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-purple-100 group-hover:text-white">
                          {isShared ? 'Link skopiowany!' : 'Udostępnij'}
                        </div>
                        <div className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                          Bezpieczny link bez danych prywatnych
                        </div>
                      </div>
                    </button>
                    )}

                    {/* 4. Pobierz */}
                    <button
                      type="button"
                      onClick={handleDownloadGuideAction}
                      className="p-4 rounded-2xl smoked-liquid-glass backdrop-blur-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 hover:border-emerald-400/60 text-left transition-all duration-200 hover:scale-[1.02] active:scale-98 cursor-pointer flex flex-col justify-between group shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                      title="Pobierz dokument jako czysty plik Markdown"
                    >
                      <div className="flex items-center justify-between w-full mb-3">
                        <div className="w-9 h-9 rounded-xl bg-emerald-500/25 border border-emerald-400/40 flex items-center justify-center text-emerald-300 group-hover:text-white group-hover:scale-105 transition-all">
                          <FileDown className="w-4 h-4" />
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 border border-emerald-300/30">
                          Markdown .md
                        </span>
                      </div>
                      <div>
                        <div className="text-xs font-bold text-emerald-100 group-hover:text-white">
                          Pobierz dokument
                        </div>
                        <div className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                          Czysty plik do Notion, Obsidianu i druku
                        </div>
                      </div>
                    </button>
                  </div>
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handlePrevStep}
                    className="px-5 py-2.5 rounded-full smoked-liquid-glass backdrop-blur-md border border-white/20 text-xs font-semibold text-slate-200 hover:text-white inline-flex items-center gap-2 transition-all duration-200 hover:scale-[1.02] active:scale-95 cursor-pointer shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Cofnij krok (wróć do etapów)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleReset}
                    className="liquid-glass-button-primary px-6 py-2.5 rounded-full backdrop-blur-md text-white text-xs font-semibold transition-all duration-200 hover:scale-[1.02] active:scale-95 cursor-pointer shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                  >
                    Rozpocznij inne zadanie
                  </button>
                </div>
              </div>
            </div>
          )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      {/* ANIMOWANY ASYSTENT KROK PO KROKU (KSIĘGA, PIÓRO, 0-100%, SFX) - PORTAL DO BODY */}
      {typeof document !== 'undefined' && isGenerating && !isTaskMinimized && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[24px] animate-fadeIn cursor-pointer"
          onClick={handleMinimize}
          title="Kliknij w dowolne miejsce poza oknem, aby zminimalizować do tła"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl smoked-liquid-glass border border-indigo-400/40 p-6 sm:p-8 shadow-2xl text-center space-y-6 relative cursor-default"
          >
            {/* Przycisk minimalizacji w prawym górnym rogu */}
            <button
              type="button"
              onClick={handleMinimize}
              className="absolute top-4 right-4 w-9 h-9 rounded-full smoked-liquid-glass border border-white/20 flex items-center justify-center text-slate-300 hover:text-white hover:border-indigo-400/60 hover:scale-105 transition-all cursor-pointer shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
              title="Zminimalizuj do tła (odblokuj aplikację)"
              aria-label="Zminimalizuj do tła"
            >
              <Minimize2 className="w-4 h-4" />
            </button>

            {/* Animacja otwartej księgi, obracających się kartek i pióra */}
            <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
              <div className="absolute inset-0 rounded-full bg-indigo-500/25 blur-xl animate-pulse" />
              <div className="relative z-10 w-20 h-20 rounded-2xl bg-indigo-600/25 border border-indigo-500/40 flex items-center justify-center text-indigo-400 shadow-lg">
                <BookOpen className="w-10 h-10 animate-bounce" />
              </div>
              <div className="absolute -top-1 -right-1 z-20 w-8 h-8 rounded-full bg-indigo-500 text-white flex items-center justify-center shadow-md animate-spin duration-3000">
                <PenTool className="w-4 h-4" />
              </div>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-lg font-bold text-white">Tworzę przewodnik krok po kroku</h3>
              <p className="text-xs text-indigo-300 font-medium min-h-[32px] flex items-center justify-center">
                {generationStepText}
              </p>
            </div>

            {/* Pasek postępu 0% -> 100% */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-slate-300">Postęp generowania:</span>
                <span className="text-indigo-300 font-mono text-sm">{generationProgress}%</span>
              </div>
              <div className="w-full bg-slate-900/70 rounded-full h-2.5 overflow-hidden border border-white/10">
                <div
                  className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full transition-all duration-200"
                  style={{ width: `${generationProgress}%` }}
                />
              </div>
            </div>

            <div className="pt-1 flex flex-col items-center gap-2.5">
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Proces działa w tle — kliknij w tło lub poniższy przycisk, aby swobodnie korzystać z aplikacji.
              </p>
              <button
                type="button"
                onClick={handleMinimize}
                className="w-full py-2.5 px-4 rounded-2xl smoked-liquid-glass border border-indigo-400/40 hover:border-indigo-400/80 text-xs font-semibold text-white transition-all flex items-center justify-center gap-2 shadow-lg hover:scale-[1.02] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
              >
                <Minimize2 className="w-4 h-4 text-indigo-300" />
                <span>Pracuj w tle (zminimalizuj)</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal potwierdzenia usunięcia historii Asystenta Pomocy (Priorytet 7.1 & 10.1) */}
      <AnimatePresence>
        {confirmDeleteTarget && (
          <div
            className="fixed inset-0 z-[260] flex items-center justify-center p-4 animate-fadeIn"
            onClick={() => setConfirmDeleteTarget(null)}
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-slate-950/70 backdrop-blur-md"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="help-delete-confirm-title"
              initial={{ opacity: 0, scale: 0.94, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 10 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="relative z-10 w-full max-w-md rounded-3xl smoked-liquid-glass bg-slate-900/90 border border-rose-400/35 p-6 shadow-2xl space-y-4 text-left"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center text-rose-300 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 id="help-delete-confirm-title" className="text-sm sm:text-base font-bold text-white">
                    {confirmDeleteTarget.mode === 'all'
                      ? 'Wyczyścić całą historię procedur?'
                      : 'Usunąć ten przewodnik z historii?'}
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {confirmDeleteTarget.mode === 'all'
                      ? `Czy na pewno chcesz usunąć całą historię? Stracisz ${helpHistory.length} zapisanych procedur, które ${tGender('ukończyłeś lub przeglądałeś', 'ukończyłaś lub przeglądałaś', isLockedByMode ? undefined : profile?.addressForm, 'ukończono lub przeglądano')}. Tej operacji nie można cofnąć.`
                      : `Przewodnik „${confirmDeleteTarget.item.guide.title || confirmDeleteTarget.item.query}” zostanie trwale usunięty z Twojej historii. Tej operacji nie można cofnąć.`}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteTarget(null)}
                  className="px-4 py-2 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-slate-200 hover:text-white text-xs font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (confirmDeleteTarget.mode === 'all') {
                      handleClearAllHistory();
                    } else {
                      handleDeleteHistoryItem(confirmDeleteTarget.item.id);
                    }
                  }}
                  className="px-5 py-2 rounded-full bg-rose-600/80 hover:bg-rose-500 border border-rose-400/60 text-white text-xs font-bold shadow-lg shadow-rose-950/50 transition-all active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/80 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
                >
                  {confirmDeleteTarget.mode === 'all' ? 'Wyczyść historię' : 'Usuń'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Toast powiadomień akcji (Zapis do notatnika, Udostępnianie, Pobieranie) - Stage 8 */}
      <AnimatePresence>
        {actionToast && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 15, scale: 0.95 }}
            className="fixed bottom-8 left-1/2 -translate-x-1/2 z-[9999] px-5 py-3 rounded-2xl smoked-liquid-glass backdrop-blur-xl border border-white/25 shadow-2xl flex items-center gap-2.5 text-xs font-semibold text-white pointer-events-none select-none"
          >
            {actionToast.type === 'success' ? (
              <span className="w-5 h-5 rounded-full bg-emerald-500/25 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
                <Check className="w-3.5 h-3.5" />
              </span>
            ) : (
              <span className="w-5 h-5 rounded-full bg-indigo-500/25 border border-indigo-400/40 flex items-center justify-center text-indigo-300 shrink-0">
                <Sparkles className="w-3.5 h-3.5" />
              </span>
            )}
            <span>{actionToast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
