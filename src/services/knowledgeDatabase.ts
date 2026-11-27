import { KnowledgeGraphData, QuizQuestion, NoteAnalysisResult, FactCheckResult, SubjectType } from '../types';

export interface PredefinedSampleNote {
  id: string;
  title: string;
  subject: SubjectType;
  description: string;
  imageUrl: string;
  analysis: NoteAnalysisResult;
}

export const PREDEFINED_GRAPHS: Record<string, KnowledgeGraphData> = {
  'algorytmy-grafowe': {
    topic: 'Algorytmy grafowe i struktury danych',
    subject: 'informatyka',
    nodes: [
      {
        id: 'graf',
        label: 'Graf G=(V,E)',
        category: 'core',
        description: 'Podstawowa struktura danych składająca się ze zbioru wierzchołków (V) i krawędzi (E).',
        details: 'Może być skierowany, nieskierowany, ważony lub nieważony. Reprezentowany przez macierz sąsiedztwa lub listę sąsiedztwa.',
        flashcard: {
          question: 'Jaka jest złożoność pamięciowa listy sąsiedztwa dla grafu o V wierzchołkach i E krawędziach?',
          answer: 'O(V + E) — znacznie bardziej optymalna niż macierz sąsiedztwa O(V²) dla grafów rzadkich.'
        }
      },
      {
        id: 'bfs',
        label: 'Przeszukiwanie wszerz (BFS)',
        category: 'concept',
        description: 'Algorytm eksploracji grafu poziomami przy użyciu kolejki FIFO.',
        details: 'Gwarantuje znalezienie najkrótszej ścieżki w grafach nieważonych. Złożoność czasowa O(V + E).',
        flashcard: {
          question: 'Jaką strukturę danych wykorzystuje algorytm BFS do przechowywania odwiedzanych wierzchołków?',
          answer: 'Kolejkę FIFO (First-In, First-Out).'
        }
      },
      {
        id: 'dfs',
        label: 'Przeszukiwanie w głąb (DFS)',
        category: 'concept',
        description: 'Algorytm zagłębiania się w gałęzie grafu przy użyciu stosu LIFO lub rekurencji.',
        details: 'Stosowany do sortowania topologicznego, wykrywania cykli i znajdowania silnie spójnych składowych.',
        flashcard: {
          question: 'Do czego można wykorzystać czasy wejścia i wyjścia w algorytmie DFS?',
          answer: 'Do sortowania topologicznego w DAG (skierowanych grafach acyklicznych) oraz wykrywania krawędzi powrotnych (cykli).'
        }
      },
      {
        id: 'dijkstra',
        label: 'Algorytm Dijkstry',
        category: 'application',
        description: 'Wyznacza najkrótsze ścieżki z jednego źródła w grafie z nieujemnymi wagami krawędzi.',
        details: 'Wykorzystuje kolejkę priorytetową (kopiec binarny lub Fibonacciego). Złożoność O((V + E) log V).',
        flashcard: {
          question: 'Dlaczego algorytm Dijkstry nie działa poprawnie dla krawędzi o wagach ujemnych?',
          answer: 'Zakłada zachłannie, że raz ustalona odległość do wierzchołka jest minimalna i nie ulegnie zmniejszeniu. Dla ujemnych wag stosuje się Bellmana-Forda.'
        }
      },
      {
        id: 'kolejka-priorytetowa',
        label: 'Kolejka priorytetowa',
        category: 'prerequisite',
        description: 'Abstrakcyjny typ danych, w którym elementy pobierane są według priorytetu (np. min-heap).',
        details: 'Operacje wstawiania i usuwania minimum trwają O(log N). Kluczowa optymalizacja w Dijkstrze i algorytmie Prima.',
        flashcard: {
          question: 'Jaka jest złożoność pobrania elementu minimalnego z kopca binarnego?',
          answer: 'Pobranie (peek) O(1), a usunięcie korzenia z naprawą kopca O(log N).'
        }
      },
      {
        id: 'mst',
        label: 'Minimalne Drzewo Rozpinające (MST)',
        category: 'application',
        description: 'Podgraf łączący wszystkie wierzchołki o minimalnej sumarycznej wadze krawędzi.',
        details: 'Wyznaczany za pomocą algorytmu Kruskala (ze strukturą Find-Union) lub Prima.',
        flashcard: {
          question: 'Ile krawędzi posiada drzewo rozpinające w grafie spójnym o V wierzchołkach?',
          answer: 'Dokładnie V - 1 krawędzi.'
        }
      }
    ],
    links: [
      { source: 'graf', target: 'bfs', relation: 'podstawa eksploracji' },
      { source: 'graf', target: 'dfs', relation: 'podstawa eksploracji' },
      { source: 'bfs', target: 'dijkstra', relation: 'uogólnienie na wagi' },
      { source: 'kolejka-priorytetowa', target: 'dijkstra', relation: 'optymalizacja O(log V)' },
      { source: 'graf', target: 'mst', relation: 'problem optymalizacyjny' },
      { source: 'kolejka-priorytetowa', target: 'mst', relation: 'wykorzystywany w alg. Prima' }
    ]
  },
  'sztuczna-inteligencja': {
    topic: 'Podstawy Sztucznej Inteligencji i Uczenia Maszynowego',
    subject: 'informatyka',
    nodes: [
      {
        id: 'ai-core',
        label: 'Sztuczna Inteligencja (AI)',
        category: 'core',
        description: 'Dziedzina informatyki zajmująca się tworzeniem systemów wykonujących zadania wymagające ludzkiej inteligencji.',
        details: 'Obejmuje uczenie maszynowe, logikę rozmytą, przetwarzanie języka naturalnego (NLP) i widzenie komputerowe.',
        flashcard: {
          question: 'Czym różni się AI symboliczne od uczenia maszynowego (ML)?',
          answer: 'AI symboliczne bazuje na ręcznie zdefiniowanych regułach i ontologiach, podczas gdy ML uczy się wzorców bezpośrednio z danych.'
        }
      },
      {
        id: 'ml',
        label: 'Uczenie Maszynowe (ML)',
        category: 'concept',
        description: 'Podzbiór AI skupiony na algorytmach optymalizujących swoje działanie na podstawie doświadczenia.',
        details: 'Dzieli się na uczenie nadzorowane, nienadzorowane i ze wzmocnieniem (reinforcement learning).',
        flashcard: {
          question: 'Na czym polega problem przeuczenia (overfitting)?',
          answer: 'Model doskonale dopasowuje się do danych treningowych (wraz z szumem), ale traci zdolność generalizacji na nowe, niewidziane dane.'
        }
      },
      {
        id: 'neural-nets',
        label: 'Sztuczne Sieci Neuronowe',
        category: 'concept',
        description: 'Modele inspirowane biologicznymi neuronami, składające się z warstw wag i funkcji aktywacji.',
        details: 'Trenowane za pomocą propagacji wstecznej błędu (backpropagation) i spadku wzdłuż gradientu (SGD / Adam).',
        flashcard: {
          question: 'Jaka jest rola nieliniowej funkcji aktywacji (np. ReLU, Sigmoid)?',
          answer: 'Umożliwia sieci aproksymowanie dowolnych, nieliniowych funkcji decyzyjnych (twierdzenie o uniwersalnej aproksymacji).'
        }
      },
      {
        id: 'nlp-llm',
        label: 'Modele Językowe (LLM & NLP)',
        category: 'application',
        description: 'Głębokie architektury (np. Transformer) przetwarzające i generujące język naturalny.',
        details: 'Wykorzystują mechanizm atencji (Self-Attention), tokenizację oraz dostrajanie RLHF lub DPO.',
        flashcard: {
          question: 'Co oznacza skrót RAG w kontekście LLM?',
          answer: 'Retrieval-Augmented Generation — wzbogacanie zapytania modelu o relewantne dokumenty z zewnętrznej bazy wiedzy przed wygenerowaniem odpowiedzi.'
        }
      },
      {
        id: 'ethics-safety',
        label: 'Etyka i Weryfikacja AI',
        category: 'prerequisite',
        description: 'Zagadnienia odporności na halucynacje, sprawiedliwości algorytmicznej i ochrony prywatności.',
        details: 'Kluczowe w edukacji: AI powinno wspierać proces myślowy ucznia (scaffolding), a nie bezkrytycznie zastępować myślenie.',
        flashcard: {
          question: 'Co to jest halucynacja w modelu językowym?',
          answer: 'Sytuacja, w której model generuje z pełną pewnością siebie odpowiedź fałszywą lub niezgodną ze stanem faktycznym.'
        }
      }
    ],
    links: [
      { source: 'ai-core', target: 'ml', relation: 'podzbiór' },
      { source: 'ml', target: 'neural-nets', relation: 'architektury głębokie' },
      { source: 'neural-nets', target: 'nlp-llm', relation: 'architektura Transformer' },
      { source: 'ai-core', target: 'ethics-safety', relation: 'wymóg odpowiedzialności' },
      { source: 'nlp-llm', target: 'ethics-safety', relation: 'ograniczanie halucynacji' }
    ]
  },
  'rachunek-rozniczkowy': {
    topic: 'Pochodne i Badanie Przebiegu Zmienności Funkcji',
    subject: 'matematyka',
    nodes: [
      {
        id: 'granica',
        label: 'Granica funkcji',
        category: 'prerequisite',
        description: 'Wartość, do której dążą wartości funkcji, gdy jej argument dąży do danego punktu.',
        details: 'Fundament definicji ciągłości oraz pochodnej funkcji w sensie Cauchy\'ego lub Heinego.',
        flashcard: {
          question: 'Kiedy granica funkcji w punkcie x₀ istnieje?',
          answer: 'Wtedy i tylko wtedy, gdy granica lewostronna i prawostronna są równe i skończone.'
        }
      },
      {
        id: 'pochodna',
        label: 'Pochodna f\'(x)',
        category: 'core',
        description: 'Granica ilorazu różnicowego przy przyroście argumentu dążącym do zera.',
        details: 'Geometrycznie oznacza współczynnik kierunkowy stycznej do wykresu funkcji w punkcie.',
        flashcard: {
          question: 'Jaka jest interpretacja fizyczna pierwszej pochodnej drogi względem czasu s(t)?',
          answer: 'Jest to prędkość chwilowa v(t) = s\'(t).'
        }
      },
      {
        id: 'ekstrema',
        label: 'Ekstrema lokalne i monotoniczność',
        category: 'concept',
        description: 'Warunki konieczne i wystarczające dla istnienia minimów i maksimów funkcji.',
        details: 'Warunek konieczny: f\'(x₀) = 0. Warunek wystarczający: zmiana znaku pierwszej pochodnej w otoczeniu punktu.',
        flashcard: {
          question: 'Czy punkt, w którym f\'(x) = 0, zawsze jest ekstremum lokalnym?',
          answer: 'Nie! Np. dla f(x) = x³ pochodna f\'(0) = 0, ale funkcja jest ściśle rosnąca (jest to punkt przegięcia).'
        }
      },
      {
        id: 'druga-pochodna',
        label: 'Druga pochodna i wypukłość',
        category: 'application',
        description: 'Analiza wypukłości (f\'\' > 0) i wklęsłości (f\'\' < 0) oraz wyznaczanie punktów przegięcia.',
        details: 'Pozwala na jednoznaczną klasyfikację ekstremów: jeśli f\'(x₀)=0 i f\'\'(x₀)>0, mamy minimum lokalne.',
        flashcard: {
          question: 'Co charakteryzuje punkt przegięcia wykresu funkcji?',
          answer: 'Jest to punkt, w którym funkcja zmienia się z wypukłej na wklęsłą (lub odwrotnie), a druga pochodna zmienia znak.'
        }
      }
    ],
    links: [
      { source: 'granica', target: 'pochodna', relation: 'iloraz różnicowy' },
      { source: 'pochodna', target: 'ekstrema', relation: 'warunek f\'(x)=0' },
      { source: 'pochodna', target: 'druga-pochodna', relation: 'pochodna pochodnej' },
      { source: 'druga-pochodna', target: 'ekstrema', relation: 'klasyfikacja min/max' }
    ]
  }
};

export const PREDEFINED_QUIZZES: QuizQuestion[] = [
  {
    id: 'inf-1',
    subject: 'informatyka',
    difficulty: 'easy',
    topic: 'Złożoność obliczeniowa',
    question: 'Jaka jest średnia złożoność czasowa wyszukiwania binarnego (Binary Search) w posortowanej tablicy o rozmiarze N?',
    options: ['O(N)', 'O(log N)', 'O(1)', 'O(N log N)'],
    correctOptionIndex: 1,
    explanation: 'W każdym kroku wyszukiwania binarnego odrzucamy połowę przeszukiwanego zbioru, stąd liczba kroków wynosi logarytm o podstawie 2 z N, czyli O(log N).',
    socraticHint: 'Zastanów się: jeśli masz 1024 elementy, w pierwszym kroku dzielisz na 512, potem 256, 128... Ile razy możesz podzielić N przez 2?'
  },
  {
    id: 'inf-2',
    subject: 'informatyka',
    difficulty: 'medium',
    topic: 'Struktury Danych i Grafy',
    question: 'Która struktura danych jest optymalna do implementacji algorytmu BFS w celu zagwarantowania odwiedzania wierzchołków w kolejności rosnącej odległości od źródła?',
    options: ['Stos (LIFO)', 'Kolejka (FIFO)', 'Kopiec maksymalny', 'Tablica asocjacyjna'],
    correctOptionIndex: 1,
    explanation: 'Kolejka FIFO zapewnia, że wierzchołki o odległości k są przetwarzane przed wierzchołkami o odległości k + 1.',
    socraticHint: 'Pomyśl o kolejce w sklepie: pierwszy przyszedł, pierwszy obsłużony. Dlaczego pozwala to przejść najpierw wszystkich bezpośrednich sąsiadów?'
  },
  {
    id: 'inf-3',
    subject: 'informatyka',
    difficulty: 'hard',
    topic: 'Programowanie Dynamiczne',
    question: 'W problemie plecakowym 0/1 (0-1 Knapsack Problem) ze złożonością O(N * W), gdzie W to pojemność plecaka, złożoność ta jest określana jako:',
    options: ['Ściśle wielomianowa P', 'Pseudowielomianowa', 'Wykładnicza O(2^N)', 'Logarytmiczna'],
    correctOptionIndex: 1,
    explanation: 'Złożoność O(N * W) jest pseudowielomianowa, ponieważ zależy liniowo od liczbowej wartości W, a długość zapisu binarnego liczby W to log₂(W). Gdy W rośnie wykładniczo względem wejścia, algorytm staje się nieefektywny.',
    socraticHint: 'Pomyśl: ile bitów potrzeba do zapisania liczby W? Jeśli liczba ta ma k bitów, to jaka jest relacja między W a 2^k?'
  },
  {
    id: 'mat-1',
    subject: 'matematyka',
    difficulty: 'easy',
    topic: 'Funkcja kwadratowa',
    question: 'Dla jakiej wartości wyróżnika delta (Δ) funkcja kwadratowa ma dokładnie jedno miejsce zerowe?',
    options: ['Δ > 0', 'Δ = 0', 'Δ < 0', 'Δ = 1'],
    correctOptionIndex: 1,
    explanation: 'Gdy Δ = 0, pod pierwiastkiem otrzymujemy 0, co daje dokładnie jeden podwójny pierwiastek x = -b / (2a). Wierzchołek paraboli leży na osi OX.',
    socraticHint: 'Przypomnij sobie wzór na pierwiastki: (-b ± √Δ) / 2a. Co się stanie z plusem i minusem, gdy pod pierwiastkiem będzie zero?'
  },
  {
    id: 'mat-2',
    subject: 'matematyka',
    difficulty: 'medium',
    topic: 'Rachunek różniczkowy',
    question: 'Jaka jest pochodna funkcji f(x) = x · ln(x) dla x > 0?',
    options: ['1 / x', 'ln(x) + 1', 'x + ln(x)', '1 + 1/x'],
    correctOptionIndex: 1,
    explanation: 'Korzystamy ze wzoru na pochodną iloczynu (u · v)\' = u\'v + uv\'. Tutaj: (x)\' · ln(x) + x · (ln(x))\' = 1 · ln(x) + x · (1/x) = ln(x) + 1.',
    socraticHint: 'Pamiętasz regułę Leibniza dla iloczynu dwóch funkcji? Pochodna pierwszej razy druga + pierwsza razy pochodna drugiej.'
  },
  {
    id: 'fiz-1',
    subject: 'fizyka',
    difficulty: 'medium',
    topic: 'Zasady Dynamiki Newtona',
    question: 'Satelita krąży po orbicie kołowej wokół Ziemi ze stałą prędkością liniową. Jaka siła pełni rolę siły dośrodkowej?',
    options: ['Siła odśrodkowa bezwładności', 'Siła grawitacji ziemskiej', 'Siła naporu wiatru słonecznego', 'Siła reakcji podłoża'],
    correctOptionIndex: 1,
    explanation: 'W układzie inercjalnym jedyną rzeczywistą siłą działającą na satelitę w próżni jest siła grawitacji, która stale zakrzywia tor ruchu, działając jako siła dośrodkowa.',
    socraticHint: 'Co przyciąga satelitę w stronę środka Ziemi? Czy w próżni kosmicznej istnieje jakikolwiek inny kontakt fizyczny?'
  }
];

export const PREDEFINED_SAMPLES: PredefinedSampleNote[] = [
  {
    id: 'note-math-derivative',
    title: 'Równanie kwadratowe z błędem w znaku',
    subject: 'matematyka',
    description: 'Ręczne rozwiązanie równania 2x² - 4x - 6 = 0 z typowym błędem w obliczaniu wyróżnika delty.',
    imageUrl: 'https://images.unsplash.com/photo-1635070041078-e363dbe005cb?auto=format&fit=crop&w=600&q=80',
    analysis: {
      title: 'Analiza rozwiązania równania kwadratowego 2x² - 4x - 6 = 0',
      detectedSubject: 'Matematyka (Algebra)',
      transcription: 'Krok 1: a=2, b=-4, c=-6\nKrok 2: Δ = b² - 4ac = (-4)² - 4*(2)*(-6) = 16 - 48 = -32 (Brak rozwiązań)',
      summary: 'Wykryto klasyczny błąd w mnożeniu liczb ze znakiem ujemnym przy obliczaniu delty.',
      verification: 'contains_errors',
      errorsFound: [
        {
          lineOrStep: 'Krok 2: Δ = 16 - 48',
          description: 'Zły znak iloczynu: -4 * 2 * (-6) wynosi +48, a nie -48!',
          correction: 'Δ = 16 + 48 = 64 (√Δ = 8)',
          learningTip: 'Zawsze pamiętaj: iloczyn dwóch liczb ujemnych (-4 oraz -6) daje wynik dodatni (+24 * 2 = +48).'
        }
      ],
      keyConcepts: ['Wyróżnik równania kwadratowego', 'Reguła znaków w mnożeniu', 'Miejsca zerowe paraboli'],
      recommendedFollowUp: 'Prawidłowe pierwiastki to: x₁ = (4 - 8)/4 = -1 oraz x₂ = (4 + 8)/4 = 3. Sprawdź je podstawiając do równania wyjściowego!'
    }
  },
  {
    id: 'note-cs-recursion',
    title: 'Rekurencyjny ciąg Fibonacciego w Pythonie',
    subject: 'informatyka',
    description: 'Implementacja funkcji fib(n) bez spamiętywania (memoization) powodująca eksplozję złożoności.',
    imageUrl: 'https://images.unsplash.com/photo-1515879218367-8466d910aaa4?auto=format&fit=crop&w=600&q=80',
    analysis: {
      title: 'Analiza wydajnościowa funkcji Fibonacciego',
      detectedSubject: 'Informatyka (Algorytmika i Złożoność)',
      transcription: 'def fib(n):\n    if n <= 1:\n        return n\n    return fib(n-1) + fib(n-2)',
      summary: 'Kod jest poprawny logicznie pod względem wyniku, ale posiada wykładniczą złożoność czasową O(2^n).',
      verification: 'partially_correct',
      errorsFound: [
        {
          lineOrStep: 'Linia 4: return fib(n-1) + fib(n-2)',
          description: 'Wielokrotne przeliczanie tych samych podproblemów (np. fib(3) liczone setki razy).',
          correction: 'Użyj dekoratora @functools.lru_cache(None) lub podejścia iteracyjnego (programowanie dynamiczne O(n)).',
          learningTip: 'Rysując drzewo wywołań rekurencyjnych, zauważysz powtarzające się gałęzie — to idealny kandydat do memoizacji!'
        }
      ],
      keyConcepts: ['Złożoność wykładnicza vs liniowa', 'Spamiętywanie (Memoization)', 'Programowanie dynamiczne'],
      recommendedFollowUp: 'Spróbuj zaimplementować wersję iteracyjną z dwoma zmiennymi pomocniczymi a i b, która działa w O(n) czasu i O(1) pamięci.'
    }
  },
  {
    id: 'note-physics-friction',
    title: 'Równia pochyła z tarciem',
    subject: 'fizyka',
    description: 'Rozkład sił działających na ciało zsuwające się z równi pochyłej o kącie nachylenia α.',
    imageUrl: 'https://images.unsplash.com/photo-1509228468518-180dd4864904?auto=format&fit=crop&w=600&q=80',
    analysis: {
      title: 'Analiza rozkładu sił na równi pochyłej',
      detectedSubject: 'Fizyka (Dynamika newtonowska)',
      transcription: 'F_zsuwająca = m * g * sin(α)\nF_nacisku = m * g * cos(α)\nTarcie T = f * F_nacisku = f * m * g * cos(α)\nPrzyspieszenie a = g * (sin(α) - f * cos(α))',
      summary: 'Rozwiązanie analityczne jest w 100% poprawne fizycznie i matematycznie!',
      verification: 'correct',
      errorsFound: [],
      keyConcepts: ['Rozkład wektorów siły', 'Siła nacisku i siła tarcia ślizgowego', 'II zasada dynamiki dla ruchu jednostajnie przyspieszonego'],
      recommendedFollowUp: 'Zastanów się: co się stanie, gdy współczynnik tarcia f będzie większy niż tg(α)? Czy ciało ruszy z miejsca?'
    }
  }
];

export const PREDEFINED_FACT_CHECKS: FactCheckResult[] = [
  {
    statement: 'Sztuczna inteligencja zawsze podaje w 100% prawdziwe i sprawdzone fakty naukowe.',
    reliabilityScore: 5,
    verdict: 'hallucination_false',
    analysis: 'Twierdzenie jest całkowicie fałszywe. Duże modele językowe (LLM) to modele probabilistyczne przewidujące najbardziej prawdopodobny następny token, a nie deterministyczne bazy prawdy. Zjawisko to nazywa się halucynacją AI.',
    argumentsFor: [
      'Modele AI posiadają ogromną wiedzę z korpusów tekstowych i często odpowiadają poprawnie na typowe pytania.'
    ],
    argumentsAgainst: [
      'Modele potrafią wymyślać nieistniejące publikacje naukowe i autorów (halucynacje cytowań).',
      'Nie posiadają świadomości ani wbudowanego sensora weryfikacji faktów bez zewnętrznych narzędzi (np. RAG lub wyszukiwarki).',
      'Mogą odzwierciedlać błędy i uprzedzenia zawarte w danych treningowych.'
    ],
    reliableSources: ['ArXiv CS.CL papers on LLM Hallucinations', 'Nature: Scientific accuracy in AI models', 'IEEE Computer Society'],
    criticalThinkingPrompt: 'Zawsze weryfikuj fakty z kluczowych dziedzin w podręcznikach akademickich i oficjalnych źródłach. Nie przyjmuj odpowiedzi AI na wiarę!'
  },
  {
    statement: 'Złożoność pamięciowa macierzy sąsiedztwa grafu wynosi O(V²), niezależnie od liczby krawędzi.',
    reliabilityScore: 98,
    verdict: 'verified_true',
    analysis: 'Twierdzenie jest w pełni poprawne pod względem informatycznym. Macierz sąsiedztwa alokuje tablicę dwuwymiarową o rozmiarze V x V komórek, co zawsze wymaga pamięci proporcjonalnej do kwadratu liczby wierzchołków.',
    argumentsFor: [
      'Tablica dwuwymiarowa o wymiarach V na V zajmuje dokładnie V² miejsc w pamięci.',
      'Nawet jeśli graf nie ma ani jednej krawędzi (graf pusty), komórki macierzy muszą istnieć (zawierają zera).'
    ],
    argumentsAgainst: [
      'Istnieją techniki kompresji rzadkich macierzy (CSR/CSC), ale nie jest to klasyczna, surowa macierz sąsiedztwa.'
    ],
    reliableSources: ['Thomas H. Cormen et al. „Wprowadzenie do algorytmów” (CLRS)', 'Wydział Informatyki UwB - materiały z ASD'],
    criticalThinkingPrompt: 'Dlaczego dla grafów rzadkich w sieciach społecznościowych stosuje się listę sąsiedztwa O(V+E) zamiast macierzy?'
  }
];

export const SOCRATIC_FALLBACK_RESPONSES = [
  {
    triggers: ['jak rozwiązać', 'nie wiem', 'pomożesz', 'rozwiąż za mnie', 'daj odpowiedź'],
    response: 'Chętnie pomogę Ci przez to przejść krok po kroku! Zamiast po prostu dawać gotową odpowiedź, zróbmy to razem, abyś opanował tę umiejętność na klasówce lub maturze. Jaki jest pierwszy krok lub pierwsze prawo/wzór, który przychodzi Ci do głowy w tym zadaniu?'
  },
  {
    triggers: ['delta', 'równanie', 'kwadratowe', 'parabola'],
    response: 'Świetny temat! Przy równaniu kwadratowym ax² + bx + c = 0, pamiętasz wzór na wyróżnik delta? Jakie znaki mają współczynniki a, b i c w Twoim zadaniu? Zwróć szczególną uwagę na minusy!'
  },
  {
    triggers: ['graf', 'dijkstra', 'bfs', 'dfs', 'drzewo'],
    response: 'Algorytmy grafowe to serce informatyki! Pomyśl: czy krawędzie w Twoim problemie mają wagi (koszty przejścia)? Jeśli nie mają wag, czy prostszy algorytm BFS nie wystarczy do znalezienia najkrótszej drogi?'
  },
  {
    triggers: ['fizyka', 'siła', 'przyspieszenie', 'newton'],
    response: 'W zadaniach z mechaniki kluczem jest rysunek rozkładu sił! Jakie ciała oddziałują na nasz obiekt? Zapiszmy II zasadę dynamiki: suma wektorowa wszystkich sił równa się m · a.'
  }
];
