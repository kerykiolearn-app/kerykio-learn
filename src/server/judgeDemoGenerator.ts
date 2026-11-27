import crypto from 'node:crypto';
import type {
  Conversation,
  FlashcardCategory,
  FlashcardDeck,
  LearningActivityEvent,
  LearningGoal,
  PersonalizationPreferences,
  QuizItem,
  QuizQuestionItem,
  StoredLearningPlan,
  TrackedFlashcardItem,
  UserMemoryItem,
  UserMistakeItem,
  UserProfile,
  UserProgress
} from '../types/index.ts';

export type JudgePersonaKey =
  | 'mat_fiz'
  | 'biol_chem'
  | 'cs_student'
  | 'tech_school'
  | 'grade_8';

interface NameVariant {
  name: string;
  gender: 'male' | 'female';
}

interface FlashcardSeed {
  front: string;
  back: string;
  topic: string;
  explanation: string;
}

interface QuizQuestionSeed {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  subtopic: string;
}

interface PersonaTemplate {
  key: JudgePersonaKey;
  label: string;
  names: NameVariant[];
  educationLevel: UserProfile['educationLevel'];
  ageGroup: UserProfile['ageGroup'];
  ages: number[];
  grades: string[];
  schoolField: string;
  programSubjects: string[];
  interestedSubjects: string[];
  interests: string[];
  goals: string[];
  priority: string;
  skills: UserProfile['currentSkills'];
  preferences: {
    explanationPreference: UserProfile['explanationPreference'];
    responseLengthValue: NonNullable<UserProfile['responseLengthValue']>;
    detailLevelValue: NonNullable<UserProfile['detailLevelValue']>;
    examplesCountValue: NonNullable<UserProfile['examplesCountValue']>;
    learningPaceValue: NonNullable<UserProfile['learningPaceValue']>;
  };
  plans: Array<{
    title: string;
    subject: string;
    topic: string;
    scope: string;
    timeline: string;
    diagnosticSummary: string;
    completedStepsCount: number;
    milestones: Array<{
      title: string;
      description: string;
      estimatedMinutes: number;
      conceptsToMaster: string[];
      practiceAction: string;
    }>;
  }>;
  decks: Array<{
    title: string;
    categoryName: string;
    topicName: string;
    cards: FlashcardSeed[];
  }>;
  quizzes: Array<{
    title: string;
    subject: string;
    topic: string;
    difficulty: 'easy' | 'medium' | 'hard';
    completed: boolean;
    targetWrongIndices: number[];
    questions: QuizQuestionSeed[];
  }>;
  mistakes: Array<{
    subject: string;
    topic: string;
    mistakeDescription: string;
    correction: string;
    whyErrorHappened: string;
    resolved: boolean;
  }>;
  chatTopic: {
    title: string;
    subject: string;
    topic: string;
    userQ1: string;
    assistantA1: string;
    userQ2: string;
    assistantA2: string;
  };
  tutorSession: {
    title: string;
    subject: string;
    topic: string;
    objective: string;
    summary: string;
    messages: Array<{ sender: 'user' | 'assistant'; text: string }>;
  };
  helpExample: {
    query: string;
    title: string;
    category: string;
    description: string;
    steps: Array<{ title: string; instructions: string; verificationCheck: string }>;
  };
  supportExample: {
    query: string;
    shortTitle: string;
    category: string;
    summary: string;
    cause: string;
    stepTitle: string;
    stepInstruction: string;
  };
}

const PERSONA_TEMPLATES: PersonaTemplate[] = [
  {
    key: 'mat_fiz',
    label: 'Matematyka i Fizyka (Liceum)',
    names: [
      { name: 'Kacper', gender: 'male' },
      { name: 'Zuzanna', gender: 'female' },
      { name: 'Michał', gender: 'male' },
      { name: 'Maja', gender: 'female' },
      { name: 'Filip', gender: 'male' },
      { name: 'Natalia', gender: 'female' }
    ],
    educationLevel: 'secondary_lo',
    ageGroup: 'teen',
    ages: [17, 18],
    grades: ['Klasa 3', 'Klasa 4'],
    schoolField: 'Matematyczno-fizyczny (mat-fiz)',
    programSubjects: ['Matematyka', 'Fizyka', 'Informatyka', 'Język angielski'],
    interestedSubjects: ['Matematyka', 'Fizyka', 'Astronomia'],
    interests: ['Fizyka kwantowa', 'Astronomia', 'Zadania olimpijskie'],
    goals: ['Matura rozszerzona z matematyki > 85%', 'Opanowanie dynamiki i elektrostatyki', 'Regularne powtórki wzorów'],
    priority: 'Matematyka — rachunek różniczkowy i zadania maturalne',
    skills: 'intermediate',
    preferences: {
      explanationPreference: 'step_by_step',
      responseLengthValue: 'balanced',
      detailLevelValue: 'detailed',
      examplesCountValue: 'moderate',
      learningPaceValue: 'standard'
    },
    plans: [
      {
        title: 'Matura rozszerzona — Rachunek różniczkowy i optymalizacja',
        subject: 'Matematyka',
        topic: 'Pochodna funkcji i zadania optymalizacyjne',
        scope: 'Granice, pochodna w punkcie, monotoniczność, ekstrema i zadania z geometrii.',
        timeline: '4 tygodnie',
        diagnosticSummary: 'Mocne podstawy algebry; warto dopracować badanie warunku brzegowego w zadaniach optymalizacyjnych.',
        completedStepsCount: 2,
        milestones: [
          {
            title: 'Granice i ciągłość funkcji',
            description: 'Obliczanie granic niewłaściwych oraz wyrażeń nieoznaczonych 0/0.',
            estimatedMinutes: 35,
            conceptsToMaster: ['Symbol nieoznaczony 0/0', 'Asymptoty funkcji'],
            practiceAction: 'Rozwiąż 8 przykładów z granic funkcji wymiernych.'
          },
          {
            title: 'Wzory na pochodne i styczna do wykresu',
            description: 'Pochodna iloczynu, ilorazu oraz funkcji złożonej w zadaniach maturalnych.',
            estimatedMinutes: 40,
            conceptsToMaster: ['Równanie stycznej', 'Pochodna funkcji złożonej'],
            practiceAction: 'Wyznacz równanie stycznej w 5 punktach krytycznych.'
          },
          {
            title: 'Monotoniczność i ekstrema lokalne',
            description: 'Analiza znaku pierwszej pochodnej oraz budowa tabelki przebiegu zmienności.',
            estimatedMinutes: 45,
            conceptsToMaster: ['Punkty stacjonarne', 'Ekstrema lokalne'],
            practiceAction: 'Przeanalizuj 4 wielomiany stopnia 3 i 4.'
          },
          {
            title: 'Zadania optymalizacyjne z geometrii',
            description: 'Zapisywanie funkcji celu i dziedziny oraz wyznaczanie maksimum na przedziale domkniętym.',
            estimatedMinutes: 50,
            conceptsToMaster: ['Dziedzina problemu', 'Wartość największa i najmniejsza'],
            practiceAction: 'Rozwiąż 4 arkuszowe zadania maturalne za 6 pkt.'
          }
        ]
      },
      {
        title: 'Fizyka — Dynamika, praca i zasada zachowania energii',
        subject: 'Fizyka',
        topic: 'Zasady dynamiki Newtona i energia mechaniczna',
        scope: 'Rozkład sił na równi pochyłej, tarcie oraz bilans energii.',
        timeline: '3 tygodnie',
        diagnosticSummary: 'Dobre wyczucie kinematyki; najczęstsze pomyłki dotyczą zwrotu siły tarcia przy ruchu powrotnym.',
        completedStepsCount: 1,
        milestones: [
          {
            title: 'Rozkład sił na równi pochyłej',
            description: 'Rzutowanie wektorów na oś równoległą i prostopadłą do równi.',
            estimatedMinutes: 30,
            conceptsToMaster: ['Składowa ciężaru mg·sin(α)', 'Nacisk na podłoże'],
            practiceAction: 'Narysuj wykres sił dla 4 układów z bloczkiem.'
          },
          {
            title: 'Zasada zachowania energii z tarciem',
            description: 'Uwzględnianie pracy siły tarcia w bilansie energii mechanicznej.',
            estimatedMinutes: 35,
            conceptsToMaster: ['Praca sił niekonserwatywnych', 'Bilans ΔE = W_t'],
            practiceAction: 'Rozwiąż 5 zadań z zsuwającym się klockiem.'
          },
          {
            title: 'Pęd i zderzenia sprężyste oraz niesprężyste',
            description: 'Zastosowanie zasady zachowania pędu w dwóch wymiarach.',
            estimatedMinutes: 40,
            conceptsToMaster: ['Zasada zachowania pędu', 'Współczynnik restytucji'],
            practiceAction: 'Przelicz 3 zestawy maturalne z zderzeniami.'
          }
        ]
      }
    ],
    decks: [
      {
        title: 'Matematyka — Pochodne i trygonometria',
        categoryName: 'Matematyka',
        topicName: 'Analiza i trygonometria',
        cards: [
          {
            front: 'Ile wynosi pochodna funkcji (x^n)\'?',
            back: 'n · x^(n−1)',
            topic: 'Pochodne',
            explanation: 'Wykładnik spada przed x, a nowy wykładnik zmniejszamy o 1.'
          },
          {
            front: 'Jaki jest warunek konieczny istnienia ekstremum funkcji różniczkowalnej w punkcie x₀?',
            back: 'f\'(x₀) = 0',
            topic: 'Ekstrema funkcji',
            explanation: 'Styczna w punkcie ekstremum lokalnego musi być równoległa do osi OX (jej pochodna jest zerem).'
          },
          {
            front: 'Podaj wzór na sin(2α).',
            back: '2 · sin(α) · cos(α)',
            topic: 'Trygonometria',
            explanation: 'Bezpośredni wniosek ze wzoru na sinus sumy kątów sin(α + α).'
          },
          {
            front: 'Ile wynosi cos(π/3)?',
            back: '1/2 (dla kąta 60°)',
            topic: 'Trygonometria',
            explanation: 'Kąt π/3 rad odpowiada 60°, gdzie cos(60°) = 1/2.'
          },
          {
            front: 'Co oznacza ujemna wartość delty (Δ < 0) dla trójmianu kwadratowego o a > 0?',
            back: 'Brak miejsc zerowych; wartości funkcji są zawsze dodatnie.',
            topic: 'Funkcja kwadratowa',
            explanation: 'Wykres paraboli z ramionami skierowanymi w górę leży całkowicie nad osią OX.'
          },
          {
            front: 'Jaka jest zależność między współczynnikami kierunkowymi prostych prostopadłych?',
            back: 'a₁ · a₂ = −1 (dla prostych nierównoległych do osi)',
            topic: 'Geometria analityczna',
            explanation: 'Iloczyn współczynników kierunkowych prostych prostopadłych zawsze wynosi −1.'
          },
          {
            front: 'Podaj wzór na n-ty wyraz ciągu geometrycznego.',
            back: 'aₙ = a₁ · q^(n−1)',
            topic: 'Ciągi liczbowe',
            explanation: 'Każdy kolejny wyraz powstaje przez pomnożenie poprzedniego przez stały iloraz q.'
          }
        ]
      },
      {
        title: 'Fizyka — Mechanika i Prąd stały',
        categoryName: 'Fizyka',
        topicName: 'Dynamika i Elektryczność',
        cards: [
          {
            front: 'Jak brzmi II zasada dynamiki Newtona (dla stałej masy)?',
            back: 'a = F_wyp / m (F_wyp = m · a)',
            topic: 'Dynamika',
            explanation: 'Przyspieszenie ciała jest wprost proporcjonalne do siły wypadkowej i odwrotnie proporcjonalne do masy.'
          },
          {
            front: 'Podaj wzór na energię kinetyczną ciała w ruchu postępowym.',
            back: 'E_k = (m · v²) / 2',
            topic: 'Energia mechaniczna',
            explanation: 'Jednostką energii w układzie SI jest dżul (1 J = 1 kg·m²/s²).'
          },
          {
            front: 'Jaka siła pełni rolę siły dośrodkowej dla satelity na orbicie kołowej?',
            back: 'Siła grawitacji (F_g = G·M·m / r²)',
            topic: 'Grawitacja',
            explanation: 'Wektor siły grawitacji jest skierowany stale do środka masy planety.'
          },
          {
            front: 'Jak łączymy oporniki, aby uzyskać mniejszy opór zastępczy niż każdy z nich z osobna?',
            back: 'Równolegle (1/R_z = 1/R₁ + 1/R₂ + ...)',
            topic: 'Prąd stały',
            explanation: 'Połączenie równoległe otwiera dodatkowe gałęzie przepływu prądu, zmniejszając opór wypadkowy.'
          },
          {
            front: 'Co wyraża I prawo Kirchhoffa?',
            back: 'Zasadę zachowania ładunku w węźle obwodu (ΣI_we = ΣI_wy).',
            topic: 'Obwody elektryczne',
            explanation: 'Ładunek nie gromadzi się w węźle — tyle samo prądu wpływa, ile z niego wypływa.'
          },
          {
            front: 'Jak zmienia się ciśnienie hydrostatyczne wraz z głębokością h?',
            back: 'Rośnie liniowo: p = ρ · g · h',
            topic: 'Hydrostatyka',
            explanation: 'Zależy od gęstości cieczy ρ, przyspieszenia ziemskiego g i wysokości słupa cieczy h.'
          }
        ]
      }
    ],
    quizzes: [
      {
        title: 'Sprawdzian: Pochodna funkcji i monotoniczność',
        subject: 'Matematyka',
        topic: 'Pochodne i zastosowania',
        difficulty: 'medium',
        completed: true,
        targetWrongIndices: [2],
        questions: [
          {
            question: 'Pochodna funkcji f(x) = 3x² − 4x + 7 wynosi:',
            options: ['6x − 4', '3x − 4', '6x + 7', 'x³ − 2x²'],
            correctIndex: 0,
            explanation: 'Pochodna z 3x² to 6x, pochodna z −4x to −4, a pochodna ze stałej 7 to 0.',
            subtopic: 'Reguły różniczkowania'
          },
          {
            question: 'Współczynnik kierunkowy stycznej do wykresu f(x) = x³ w punkcie x₀ = 2 wynosi:',
            options: ['6', '8', '12', '4'],
            correctIndex: 2,
            explanation: 'f\'(x) = 3x², więc w punkcie x₀ = 2 mamy f\'(2) = 3 · 4 = 12.',
            subtopic: 'Styczna do wykresu'
          },
          {
            question: 'Dla jakich argumentów funkcja f(x) = x² − 6x jest malejąca?',
            options: ['x ∈ (3, +∞)', 'x ∈ (−∞, 3)', 'x ∈ (−∞, 6)', 'x ∈ (−3, 3)'],
            correctIndex: 1,
            explanation: 'f\'(x) = 2x − 6 < 0 daje x < 3, więc funkcja maleje na (−∞, 3).',
            subtopic: 'Monotoniczność funkcji'
          },
          {
            question: 'Ile wynosi maksimum lokalne funkcji f(x) = −x² + 4x + 1?',
            options: ['f(2) = 5', 'f(4) = 1', 'f(2) = 1', 'f(0) = 1'],
            correctIndex: 0,
            explanation: 'f\'(x) = −2x + 4 = 0 dla x = 2; wartość f(2) = −4 + 8 + 1 = 5.',
            subtopic: 'Ekstrema lokalne'
          }
        ]
      },
      {
        title: 'Quiz: Dynamika Newtona i równia pochyła',
        subject: 'Fizyka',
        topic: 'Dynamika i energia',
        difficulty: 'medium',
        completed: true,
        targetWrongIndices: [1, 3],
        questions: [
          {
            question: 'Jaka składowa ciężaru ciągnie klocek w dół równi pochyłej o kącie nachylenia α?',
            options: ['m·g·cos(α)', 'm·g·sin(α)', 'm·g·tg(α)', 'm·g / cos(α)'],
            correctIndex: 1,
            explanation: 'Równoległa do równi składowa siły grawitacji wynosi m·g·sin(α).',
            subtopic: 'Równia pochyła'
          },
          {
            question: 'Gdy klocek porusza się ruchem jednostajnym wzdłuż równi, wypadkowa sił działających na klocek wynosi:',
            options: ['m·g·sin(α)', 'f·m·g·cos(α)', '0 N', 'm·a'],
            correctIndex: 2,
            explanation: 'Według I zasady dynamiki Newtona brak przyspieszenia oznacza zerową siłę wypadkową.',
            subtopic: 'I zasada dynamiki'
          },
          {
            question: 'Dwukrotny wzrost prędkości ciała powoduje wzrost jego energii kinetycznej:',
            options: ['2-krotny', '4-krotny', '8-krotny', 'bez zmian'],
            correctIndex: 1,
            explanation: 'E_k = ½mv², więc zwiększenie v razy 2 daje 2² = 4 razy większą energię.',
            subtopic: 'Energia kinetyczna'
          },
          {
            question: 'Jednostką mocy w układzie SI jest:',
            options: ['Dżul (J)', 'Niuton (N)', 'Wat (W)', 'Paskal (Pa)'],
            correctIndex: 2,
            explanation: 'Moc P = W/t mierzymy w watach (1 W = 1 J/s).',
            subtopic: 'Praca i moc'
          }
        ]
      },
      {
        title: 'Zestaw treningowy: Ciągi liczbowe (do rozwiązania)',
        subject: 'Matematyka',
        topic: 'Ciągi arytmetyczne i geometryczne',
        difficulty: 'easy',
        completed: false,
        targetWrongIndices: [],
        questions: [
          {
            question: 'W ciągu arytmetycznym a₁ = 3, r = 5. Ile wynosi a₄?',
            options: ['15', '18', '20', '13'],
            correctIndex: 1,
            explanation: 'a₄ = a₁ + 3r = 3 + 3·5 = 18.',
            subtopic: 'Ciąg arytmetyczny'
          },
          {
            question: 'Liczby 2, x, 18 tworzą ciąg geometryczny (x > 0). Ile wynosi x?',
            options: ['10', '6', '9', '12'],
            correctIndex: 1,
            explanation: 'x² = 2 · 18 = 36, skąd dla x > 0 otrzymujemy x = 6.',
            subtopic: 'Ciąg geometryczny'
          },
          {
            question: 'Granica ciągu aₙ = (2n + 1) / (n − 3) przy n → ∞ wynosi:',
            options: ['0', '1/3', '2', '∞'],
            correctIndex: 2,
            explanation: 'Dzielimy licznik i mianownik przez n — iloraz współczynników przy najwyższej potędze to 2/1 = 2.',
            subtopic: 'Granice ciągów'
          }
        ]
      }
    ],
    mistakes: [
      {
        subject: 'Matematyka',
        topic: 'Zadania optymalizacyjne',
        mistakeDescription: 'Pomijanie sprawdzenia końców przedziału dziedziny przy szukaniu wartości największej.',
        correction: 'Po wyznaczeniu punktów stacjonarnych f\'(x) = 0 zawsze oblicz także granice na krańcach dziedziny (a, b).',
        whyErrorHappened: 'Skupienie na samym warunku koniecznym f\'(x) = 0 zamiast oceny całej dziedziny geometrycznej.',
        resolved: false
      },
      {
        subject: 'Fizyka',
        topic: 'Tarcie na równi pochyłej',
        mistakeDescription: 'Używanie siły nacisku N = m·g zamiast N = m·g·cos(α) na pochyłej powierzchni.',
        correction: 'Nacisk jest składową prostopadłą ciężaru, więc N = m·g·cos(α), a T_max = μ·m·g·cos(α).',
        whyErrorHappened: 'Przeniesienie wzoru dla płaskiej powierzchni poziomej bez rozkładu wektorów.',
        resolved: false
      },
      {
        subject: 'Matematyka',
        topic: 'Nierówności kwadratowe',
        mistakeDescription: 'Brak zmiany znaku nierówności przy dzieleniu przez ujemny współczynnik.',
        correction: 'Mnożenie lub dzielenie nierówności przez liczbę ujemną odwraca jej znak (< na >).',
        whyErrorHappened: 'Pośpiech podczas przekształceń algebraicznych.',
        resolved: true
      }
    ],
    chatTopic: {
      title: 'Zadania optymalizacyjne — jak wyznaczać dziedzinę?',
      subject: 'Matematyka',
      topic: 'Zadania optymalizacyjne',
      userQ1: 'Cześć! Często gubię 1 punkt na maturze przy wyznaczaniu dziedziny w zadaniach optymalizacyjnych. Jak o tym pamiętać?',
      assistantA1: 'Najlepszy schemat to zasada 3 warunków przed obliczeniem pochodnej:\n1. Zapisz wszystkie długości, pola lub boki jako wyrażenia > 0.\n2. Sprawdź, czy boki nie mają górnego ograniczenia (np. w trójkącie lub obwodzie stałym 2a + b = 12 ⇒ a < 6).\n3. Przecięcie tych warunków daje dokładnie przedział dziedziny — zapisz go od razu pod funkcją f(x)!',
      userQ2: 'Czy muszę potem badać znak pochodnej, czy wystarczy sprawdzić wartość w punkcie krytycznym?',
      assistantA2: 'Na maturze samo przyrównanie f\'(x) = 0 nie wystarcza — egzaminator wymaga uzasadnienia, że znaleziony punkt to rzeczywiście maksimum (zmiana znaku pochodnej z + na −) albo minimum (− na +). Na końcu dopisz krótką tabelkę znaku f\'(x) i sprawdź czy argument mieści się w dziedzinie.'
    },
    tutorSession: {
      title: 'Rozkład sił na równi pochyłej i siła tarcia',
      subject: 'Fizyka',
      topic: 'Dynamika na równi pochyłej',
      objective: 'Opanować poprawne rzutowanie ciężaru oraz obliczanie siły tarcia w ruchu z blokiem.',
      summary: 'Przećwiczono rysowanie diagramu sił, uzasadniono wzór N = m·g·cos(α) i rozwiązano układ dwóch klocków połączonych nicią.',
      messages: [
        { sender: 'assistant', text: 'Cześć! Przejdziemy dziś krok po kroku przez równię pochyłą. Wyobraź sobie klocek o masie m na równi o kącie α. Które dwie osie najwygodniej obrać?' },
        { sender: 'user', text: 'Jedną wzdłuż równi, a drugą prostopadle do powierzchni równi.' },
        { sender: 'assistant', text: 'Dokładnie tak! Dzięki temu tylko jeden wektor — ciężar mg — wymaga rozkładu na dwie składowe: mg·sin(α) zsuwającą i mg·cos(α) dociskającą.' },
        { sender: 'user', text: 'Czyli siła tarcia kinetycznego zależy zawsze od tej składowej cosinusowej?' },
        { sender: 'assistant', text: 'Tak, o ile nie działa dodatkowa siła dociskająca lub unosząca. Wtedy nacisk N = mg·cos(α), więc T = μ · mg·cos(α). Świetnie to łączysz!' }
      ]
    },
    helpExample: {
      query: 'Jak poprawnie budować tabelkę przebiegu zmienności funkcji na maturze?',
      title: 'Schemat badania przebiegu zmienności funkcji krok po kroku',
      category: 'nauka',
      description: 'Uporządkowana lista kontrolna od dziedziny do ekstremów lokalnych.',
      steps: [
        { title: 'Wyznacz dziedzinę funkcji', instructions: 'Sprawdź mianowniki, pierwiastki parzystego stopnia oraz argumenty logarytmów.', verificationCheck: 'Dziedzina D zapisana jako zbiór lub przedział.' },
        { title: 'Oblicz pochodną f\'(x)', instructions: 'Zastosuj reguły różniczkowania i uprość postać licznika do czynników liniowych.', verificationCheck: 'Miejsca zerowe f\'(x) wyznaczone czytelnie.' },
        { title: 'Uzupełnij tabelkę monotoniczności', instructions: 'Nanieś znak f\'(x) (+ / −), strzałki wzrostu/spadku i oblicz wartości ekstremów.', verificationCheck: 'Każde ekstremum ma wyliczoną zarówno współrzędną x, jak i y = f(x).' }
      ]
    },
    supportExample: {
      query: 'Wykresy w trybie nauki wolno się przewijają na starszym laptopie',
      shortTitle: 'Płynność animacji na starszym laptopie',
      category: 'aplikacja',
      summary: 'Sugerowana redukcja intensywności animacji w Ustawieniach Dostępności poprawia płynność interfejsu.',
      cause: 'Wysokie obciążenie GPU przez wielowarstwowe efekty rozmycia.',
      stepTitle: 'Włącz opcję Ograniczony ruch w Dostępności',
      stepInstruction: 'Otwórz Ustawienia → Dostępność i włącz tryb Ograniczonego ruchu (Reduced Motion), który zachowuje subtelne przejścia przy niższym obciążeniu karty.'
    }
  },
  {
    key: 'biol_chem',
    label: 'Biologia i Chemia (Liceum)',
    names: [
      { name: 'Wiktoria', gender: 'female' },
      { name: 'Jakub', gender: 'male' },
      { name: 'Aleksandra', gender: 'female' },
      { name: 'Szymon', gender: 'male' },
      { name: 'Oliwia', gender: 'female' },
      { name: 'Bartosz', gender: 'male' }
    ],
    educationLevel: 'secondary_lo',
    ageGroup: 'teen',
    ages: [17, 18],
    grades: ['Klasa 3', 'Klasa 4'],
    schoolField: 'Biologiczno-chemiczny (biol-chem)',
    programSubjects: ['Biologia', 'Chemia', 'Matematyka', 'Język angielski'],
    interestedSubjects: ['Biologia', 'Chemia', 'Genetyka'],
    interests: ['Medycyna i anatomia', 'Biochemia komórki', 'Genetyka molekularna'],
    goals: ['Matura z biologii i chemii > 80%', 'Opanowanie szlaków metabolicznych', 'Pewne rozwiązywanie zadań stechiometrycznych'],
    priority: 'Biologia — oddychanie komórkowe i genetyka molekularna',
    skills: 'intermediate',
    preferences: {
      explanationPreference: 'detailed',
      responseLengthValue: 'comprehensive',
      detailLevelValue: 'deep',
      examplesCountValue: 'abundant',
      learningPaceValue: 'standard'
    },
    plans: [
      {
        title: 'Biologia — Metabolizm komórkowy i genetyka',
        subject: 'Biologia',
        topic: 'Oddychanie tlenowe i replikacja DNA',
        scope: 'Glikoliza, cykl Krebsa, łańcuch oddechowy oraz transkrypcja i translacja.',
        timeline: '4 tygodnie',
        diagnosticSummary: 'Dobra znajomość budowy organelli; do utrwalenia lokalizacja i produkty pośrednie cyklu Krebsa.',
        completedStepsCount: 2,
        milestones: [
          {
            title: 'Glikoliza i reakcja pomostowa',
            description: 'Lokalizacja w cytozolu i macierzy mitochondrium, bilans ATP oraz NADH.',
            estimatedMinutes: 30,
            conceptsToMaster: ['Pirogronian', 'Acetylo-CoA'],
            practiceAction: 'Rozrysuj bilans glikolizy z podziałem na nakład i zysk ATP.'
          },
          {
            title: 'Cykl Krebsa i fosforylacja oksydacyjna',
            description: 'Rola nośników elektronów NADH i FADH₂ oraz gradientu protonowego.',
            estimatedMinutes: 40,
            conceptsToMaster: ['Syntaza ATP', 'Akceptor końcowy elektronów (O₂)'],
            practiceAction: 'Uzupełnij schemat lokalizacji etapów w mitochondrium.'
          },
          {
            title: 'Replikacja DNA i ekspresja genów',
            description: 'Funkcja helikazy, polimerazy DNA III oraz różnice między transkrypcją a translacją.',
            estimatedMinutes: 45,
            conceptsToMaster: ['Nici wiodąca i opóźniona', 'Fragmenty Okazaki'],
            practiceAction: 'Przetłumacz 3 sekwencje kodujące DNA → mRNA → białko.'
          }
        ]
      },
      {
        title: 'Chemia — Stechiometria i równowaga chemiczna',
        subject: 'Chemia',
        topic: 'Obliczenia molowe, pH i reguła przekory',
        scope: 'Przeliczanie stężeń molowych i procentowych, stała równowagi oraz pH roztworów.',
        timeline: '3 tygodnie',
        diagnosticSummary: 'Poprawne bilansowanie równań redoks; należy przećwiczyć nadmiar jednego z substratów.',
        completedStepsCount: 1,
        milestones: [
          {
            title: 'Mol, masa molowa i objętość gazu w warunkach normalnych',
            description: 'Sprawne operowanie liczbą Avogadra i 22,4 dm³/mol.',
            estimatedMinutes: 30,
            conceptsToMaster: ['Substrat w niedomiarze', 'Wydajność reakcji'],
            practiceAction: 'Przelicz 6 zadań z wydajnością < 100%.'
          },
          {
            title: 'Reguła Le Chateliera (przekory) i stała K',
            description: 'Wpływ temperatury, ciśnienia i stężenia na stan równowagi.',
            estimatedMinutes: 35,
            conceptsToMaster: ['Reakcja egzo- vs endotermiczna', 'Iloraz reakcji Q'],
            practiceAction: 'Oceń przesunięcie równowagi w 5 równaniach gazowych.'
          },
          {
            title: 'Hydroliza soli i roztwory buforowe',
            description: 'Określanie odczynu wodnych roztworów soli słabych kwasów i zasad.',
            estimatedMinutes: 40,
            conceptsToMaster: ['Równanie hydrolizy jonowej', 'Skala pH'],
            practiceAction: 'Rozwiąż arkuszową serię zadań z miareczkowania.'
          }
        ]
      }
    ],
    decks: [
      {
        title: 'Biologia — Komórka i Metabolizm',
        categoryName: 'Biologia',
        topicName: 'Oddychanie i Genetyka',
        cards: [
          {
            front: 'Gdzie w komórce eukariotycznej zachodzi glikoliza?',
            back: 'W cytozolu (cytoplazmie podstawowej).',
            topic: 'Oddychanie komórkowe',
            explanation: 'Glikoliza nie wymaga dostępu tlenu ani obecności mitochondriów — zachodzi w cytozolu.'
          },
          {
            front: 'Co jest ostatecznym akceptorem elektronów w łańcuchu oddechowym?',
            back: 'Cząsteczkowy tlen (O₂), redukowany do wody (H₂O).',
            topic: 'Łańcuch oddechowy',
            explanation: 'Brak tlenu zatrzymuje transport elektronów przez kompleksy białkowe i syntezę ATP w fosforylacji oksydacyjnej.'
          },
          {
            front: 'W jakim kierunku polimeraza DNA syntetyzuje nową nić?',
            back: 'Wyłącznie w kierunku 5\' → 3\'.',
            topic: 'Replikacja DNA',
            explanation: 'Polimeraza przyłącza kolejne nukleotydy do wolnej grupy 3\'-OH wzrastającego łańcucha.'
          },
          {
            front: 'Jaką funkcję pełnią rybosomy przyczepione do siateczki śródplazmatycznej szorstkiej (RER)?',
            back: 'Syntetyzują białka błonowe, lizosomalne i przeznaczone na eksport.',
            topic: 'Cytologia',
            explanation: 'Białka powstające w cytozolu pozostają we wnętrzu komórki, natomiast białka z RER wędrują do aparatu Golgiego.'
          },
          {
            front: 'Czym różni się aktywny transport od dyfuzji ułatwionej?',
            back: 'Transport aktywny wymaga energii (ATP) i odbywa się wbrew gradientowi stężeń.',
            topic: 'Błony biologiczne',
            explanation: 'Przykładem jest pompa sodowo-potasowa Na⁺/K⁺ zużywająca ATP.'
          },
          {
            front: 'Jaki kodon pełni funkcję sygnału STOP podczas translacji?',
            back: 'UAA, UAG lub UGA.',
            topic: 'Kod genetyczny',
            explanation: 'Kodony STOP nie kodują żadnego aminokwasu, lecz wiążą czynnik uwalniający.'
          }
        ]
      },
      {
        title: 'Chemia — Stechiometria i Reakcje redoks',
        categoryName: 'Chemia',
        topicName: 'Chemia ogólna i roztwory',
        cards: [
          {
            front: 'Ile wynosi objętość 1 mola gazu doskonałego w warunkach normalnych (0°C, 1013 hPa)?',
            back: '22,4 dm³',
            topic: 'Stechiometria',
            explanation: 'Stała objętość molowa gazów w warunkach normalnych.'
          },
          {
            front: 'Jak wzrasta lub maleje pH, gdy stężenie jonów H₃O⁺ rośnie 100 razy?',
            back: 'pH maleje o 2 jednostki.',
            topic: 'Skala pH',
            explanation: 'Skala pH = −log₁₀[H₃O⁺] jest ujemna logarytmicznie: 10² razy więcej H₃O⁺ oznacza spadek pH o 2.'
          },
          {
            front: 'Czym jest utleniacz w reakcji redoks?',
            back: 'Substancją przyjmującą elektrony (sama ulega redukcji).',
            topic: 'Reakcje redoks',
            explanation: 'Stopień utlenienia pierwiastka pełniącego rolę utleniacza maleje podczas reakcji.'
          },
          {
            front: 'Jaki odczyn ma wodny roztwór CH₃COONa (octanu sodu)?',
            back: 'Zasadowy (pH > 7)',
            topic: 'Hydroliza soli',
            explanation: 'Jest to sól mocnej zasady (NaOH) i słabego kwasu (CH₃COOH) — zachodzi hydroliza anionowa.'
          },
          {
            front: 'Co zmienia wartość stałej równowagi K danej reakcji?',
            back: 'Wyłącznie zmiana temperatury (T).',
            topic: 'Równowaga chemiczna',
            explanation: 'Ani zmiana ciśnienia, ani dodatek katalizatora lub substratu nie zmienia stałej równowagi K.'
          },
          {
            front: 'Jak oblicza się stężenie molowe C_m?',
            back: 'C_m = n / V [mol/dm³]',
            topic: 'Roztwory',
            explanation: 'Liczba moli substancji rozpuszczonej n podzielona przez objętość całego roztworu w dm³.'
          }
        ]
      }
    ],
    quizzes: [
      {
        title: 'Test maturalny: Oddychanie komórkowe i DNA',
        subject: 'Biologia',
        topic: 'Metabolizm i genetyka',
        difficulty: 'medium',
        completed: true,
        targetWrongIndices: [2],
        questions: [
          {
            question: 'Który etap oddychania tlenowego dostarcza najwięcej cząsteczek ATP?',
            options: ['Glikoliza', 'Reakcja pomostowa', 'Cykl Krebsa', 'Łańcuch oddechowy (fosforylacja oksydacyjna)'],
            correctIndex: 3,
            explanation: 'Na grzebieniach mitochondrialnych w trakcie fosforylacji oksydacyjnej powstaje ok. 26–32 z 30–38 cząsteczek ATP.',
            subtopic: 'Bilans ATP'
          },
          {
            question: 'Replikacja DNA ma charakter:',
            options: ['Konserwatywny', 'Semikonserwatywny', 'Dyspersyjny', 'Jednokierunkowy'],
            correctIndex: 1,
            explanation: 'Każda nowo powstała cząsteczka DNA składa się z jednej starej nici macierzystej i jednej nowo zsyntetyzowanej.',
            subtopic: 'Replikacja DNA'
          },
          {
            question: 'W RNA zamiast zasady azotowej tyminy (T) występuje:',
            options: ['Cytozyna (C)', 'Guanina (G)', 'Uracyl (U)', 'Adenina (A)'],
            correctIndex: 2,
            explanation: 'W cząsteczkach RNA tymina jest zastąpiona przez uracyl, który paruje się z adeniną.',
            subtopic: 'Budowa kwasów nukleinowych'
          },
          {
            question: 'Które organellum komórki roślinnej odpowiada za fotosyntezę?',
            options: ['Mitochondrium', 'Chloroplast', 'Aparat Golgiego', 'Peroksysom'],
            correctIndex: 1,
            explanation: 'Chloroplasty zawierają tylakoidy z barwnikami fotosyntetycznymi i zręb (stromę) dla cyklu Calvina.',
            subtopic: 'Cytologia'
          }
        ]
      },
      {
        title: 'Sprawdzian: Roztwory, pH i reguła przekory',
        subject: 'Chemia',
        topic: 'Równowaga i roztwory',
        difficulty: 'hard',
        completed: true,
        targetWrongIndices: [0, 3],
        questions: [
          {
            question: 'Co się stanie z równowagą reakcji egzotermicznej po podniesieniu temperatury?',
            options: [
              'Przesunie się w stronę substratów (w lewo)',
              'Przesunie się w stronę produktów (w prawo)',
              'Nie ulegnie zmianie',
              'Zatrzyma reakcję odwrotną'
            ],
            correctIndex: 0,
            explanation: 'Podniesienie temperatury sprzyja kierunkowi endotermicznemu, czyli odwrotnemu dla reakcji egzotermicznej.',
            subtopic: 'Reguła Le Chateliera'
          },
          {
            question: 'Roztwór o stężeniu [H₃O⁺] = 10⁻³ mol/dm³ ma pH równe:',
            options: ['11', '3', '7', '10⁻³'],
            correctIndex: 1,
            explanation: 'pH = −log₁₀(10⁻³) = 3 (odczyn kwasowy).',
            subtopic: 'Obliczanie pH'
          },
          {
            question: 'Dodanie katalizatora do układu w równowadze powoduje:',
            options: [
              'Wzrost wydajności reakcji',
              'Przesunięcie równowagi w prawo',
              'Szybsze osiągnięcie stanu równowagi bez zmiany położenia',
              'Zmianę entalpii reakcji ΔH'
            ],
            correctIndex: 2,
            explanation: 'Katalizator obniża energię aktywacji obu kierunków jednakowo, skracając czas dojścia do równowagi.',
            subtopic: 'Kinetyka i równowaga'
          },
          {
            question: 'Która z poniższych soli ulega hydrolizie dając odczyn kwasowy?',
            options: ['NaCl', 'K₂CO₃', 'NH₄Cl', 'CH₃COONa'],
            correctIndex: 2,
            explanation: 'NH₄Cl to sól słabej zasady (NH₃·H₂O) i mocnego kwasu (HCl) — zachodzi hydroliza kationowa dająca H₃O⁺.',
            subtopic: 'Hydroliza soli'
          }
        ]
      }
    ],
    mistakes: [
      {
        subject: 'Biologia',
        topic: 'Ekspresja genów',
        mistakeDescription: 'Mylenie antykodonu tRNA z kodonem mRNA przy odczytywaniu tabeli kodu genetycznego.',
        correction: 'Z tabeli kodu genetycznego ZAWSZE odczytuj trójki mRNA (kodon), nigdy antykodonu tRNA.',
        whyErrorHappened: 'Brak zapisu pośredniego nici mRNA przed przejściem do tabeli aminokwasów.',
        resolved: false
      },
      {
        subject: 'Chemia',
        topic: 'Stechiometria',
        mistakeDescription: 'Pominięcie sprawdzenia, który substrat znajduje się w nadmiarze przed wyliczeniem masy produktu.',
        correction: 'Oblicz liczbę moli każdego substratu i podziel przez jego współczynnik stechiometryczny — mniejszy wynik wskazuje substrat ograniczający.',
        whyErrorHappened: 'Porównywanie samych mas w gramach zamiast liczby moli.',
        resolved: false
      },
      {
        subject: 'Biologia',
        topic: 'Transport przez błony',
        mistakeDescription: 'Uznanie osmozy za transport wymagający ATP.',
        correction: 'Osmoza to szczególny przypadek dyfuzji (transport bierny rozpuszczalnika) i nie zużywa ATP.',
        whyErrorHappened: 'Pomylenie z pompami jonowymi.',
        resolved: true
      }
    ],
    chatTopic: {
      title: 'Różnica między fosforylacją substratową a oksydacyjną',
      subject: 'Biologia',
      topic: 'Oddychanie komórkowe',
      userQ1: 'Jak najprościej odróżnić fosforylację substratową od oksydacyjnej na maturze z biologii?',
      assistantA1: 'Najprostszy podział:\n• **Fosforylacja substratowa** (glikoliza, cykl Krebsa): reszta fosforanowa jest przenoszona **bezpośrednio ze związku wysokoenergetycznego na ADP** bez udziału tlenu i łańcucha oddechowego.\n• **Fosforylacja oksydacyjna** (grzebienie mitochondrium): wykorzystuje **gradient protonowy H⁺** napędzający syntazę ATP, powstały dzięki elektronom z NADH i FADH₂ przekazywanym na tlen.',
      userQ2: 'Czy w fermentacji powstaje więc jakiekolwiek ATP z fosforylacji oksydacyjnej?',
      assistantA2: 'Nie! Podczas fermentacji zachodzi tylko glikoliza (2 ATP z fosforylacji substratowej), a etap redukcji pirogronianu służy wyłącznie odtworzeniu NAD⁺, aby glikoliza mogła toczyć się dalej.'
    },
    tutorSession: {
      title: 'Reguła Le Chateliera i stała równowagi K',
      subject: 'Chemia',
      topic: 'Równowaga chemiczna',
      objective: 'Rozróżnić wpływ temperatury na stałą K od wpływu ciśnienia i stężeń.',
      summary: 'Przeanalizowano reakcję syntezy amoniaku Habera-Boscha oraz uzasadniono, dlaczego wzrost ciśnienia zmienia stężenia, ale nie wartość K.',
      messages: [
        { sender: 'assistant', text: 'Spójrzmy razem na syntezę amoniaku: N₂ + 3H₂ ⇌ 2NH₃ (ΔH < 0). Co się stanie, jeśli zmniejszymy objętość reaktora?' },
        { sender: 'user', text: 'Wzrośnie ciśnienie, więc układ przesunie się w stronę mniejszej liczby moli gazu — w stronę NH₃.' },
        { sender: 'assistant', text: 'Znakomicie! Po lewej mamy 4 mole gazów, po prawej 2 mole. A czy sama stała równowagi Kc ulegnie wtedy zmianie?' },
        { sender: 'user', text: 'Nie, stała K zmienia się tylko przy zmianie temperatury.' },
        { sender: 'assistant', text: 'Perfekcyjna odpowiedź — to jeden z najczęstszych haczyków na maturze z chemii i masz go opanowany!' }
      ]
    },
    helpExample: {
      query: 'Jak krok po kroku rozwiązywać zadania z genetyki klasycznej (krzyżówki Mendla)?',
      title: 'Schemat rozwiązywania krzyżówek genetycznych i analizy rodowodów',
      category: 'nauka',
      description: 'Jasna procedura od oznaczenia alleli po wyliczenie prawdopodobieństwa fenotypów.',
      steps: [
        { title: 'Zdefiniuj allele dominujący i recesywny', instructions: 'Wypisz oznaczenia (np. A — cecha dominująca, a — recesywna) zgodne z poleceniem.', verificationCheck: 'Wszystkie genotypy P zapisane spójnymi literami.' },
        { title: 'Wypisz gamety każdego rodzica', instructions: 'Ustal możliwe kombinacje alleli z zachowaniem niezależnej segregacji lub sprzężenia.', verificationCheck: 'Liczba gamet w szachownicy Punnetta zgadza się z genotypem P.' },
        { title: 'Policz stosunek genotypów i fenotypów', instructions: 'Odczytaj wyłącznie o co pyta zadanie (np. prawdopodobieństwo zdrowego dziecka będącego nosicielem).', verificationCheck: 'Wynik podany jako ułamek lub procent zgodnie z treścią pytania.' }
      ]
    },
    supportExample: {
      query: 'Mikrofon nie reaguje podczas próby uruchomienia Tutora Mayi w przeglądarce',
      shortTitle: 'Uprawnienia mikrofonu dla sesji głosowych',
      category: 'internet',
      summary: 'Przeglądarka wymaga jawnej zgody użytkownika na mikrofon na połączeniu HTTPS.',
      cause: 'Zablokowane lub wygasłe uprawnienie mikrofonu w ustawieniach witryny.',
      stepTitle: 'Odblokuj uprawnienie mikrofonu w pasku adresu',
      stepInstruction: 'Kliknij ikonę kłódki / ustawień witryny obok paska adresu, przestaw Mikrofon na „Zezwalaj” i odśwież połączenie głosowe.'
    }
  },
  {
    key: 'cs_student',
    label: 'Informatyka (Studia wyższe)',
    names: [
      { name: 'Mateusz', gender: 'male' },
      { name: 'Karolina', gender: 'female' },
      { name: 'Dawid', gender: 'male' },
      { name: 'Weronika', gender: 'female' },
      { name: 'Tomasz', gender: 'male' },
      { name: 'Julia', gender: 'female' }
    ],
    educationLevel: 'higher',
    ageGroup: 'student',
    ages: [20, 21, 22],
    grades: ['Semestr 3', 'Semestr 4'],
    schoolField: 'Informatyka — Inżynieria Oprogramowania i Algorytmika',
    programSubjects: ['Algorytmy i struktury danych', 'Programowanie (TypeScript / Python)', 'Bazy danych', 'Matematyka dyskretna'],
    interestedSubjects: ['Algorytmy i struktury danych', 'Sztuczna inteligencja', 'Systemy rozproszone'],
    interests: ['Grafy i programowanie dynamiczne', 'Architektura systemów', 'Uczenie maszynowe'],
    goals: ['Zaliczenie kolokwium z Algorytmów na 5.0', 'Biegłość w programowaniu dynamicznym', 'Projekt systemu webowego z bazą SQL'],
    priority: 'Algorytmy i struktury danych — grafy i programowanie dynamiczne',
    skills: 'advanced',
    preferences: {
      explanationPreference: 'socratic',
      responseLengthValue: 'concise',
      detailLevelValue: 'deep',
      examplesCountValue: 'moderate',
      learningPaceValue: 'intensive'
    },
    plans: [
      {
        title: 'Algorytmy i Struktury Danych — Grafy i PD',
        subject: 'Algorytmy i struktury danych',
        topic: 'Najkrótsze ścieżki (Dijkstra, Bellman-Ford) i Programowanie Dynamiczne',
        scope: 'Analiza złożoności czasowej i pamięciowej, kopce binarne oraz definicja stanu w PD.',
        timeline: '3 tygodnie',
        diagnosticSummary: 'Bardzo dobre zrozumienie złożoności Big-O; warto poćwiczyć odtwarzanie decyzji z tablicy DP.',
        completedStepsCount: 2,
        milestones: [
          {
            title: 'Przeszukiwanie grafów: BFS i DFS w zadaniach',
            description: 'Zastosowanie w wykrywaniu cykli, sortowaniu topologicznym i spójnych składowych.',
            estimatedMinutes: 35,
            conceptsToMaster: ['Sortowanie topologiczne (DAG)', 'Kolorowanie grafu (dwudzielność)'],
            practiceAction: 'Zaimplementuj iteracyjny BFS i sprawdzenie dwudzielności grafu.'
          },
          {
            title: 'Algorytm Dijkstry na kolejce priorytetowej',
            description: 'Złożoność O((V+E) log V) oraz ograniczenie dotyczące ujemnych wag.',
            estimatedMinutes: 40,
            conceptsToMaster: ['Relaksacja krawędzi', 'Kolejka priorytetowa (min-heap)'],
            practiceAction: 'Prześledź relaksację na grafie o 7 wierzchołkach.'
          },
          {
            title: 'Programowanie dynamiczne — problem plecakowy i LCS',
            description: 'Projektowanie tablicy stanów, przejść oraz redukcja pamięci do 1D.',
            estimatedMinutes: 50,
            conceptsToMaster: ['Podstruktura optymalna', 'Tablica 2D vs 1D'],
            practiceAction: 'Zapisz równanie rekurencyjne i warunek brzegowy dla 3 klasycznych zadań.'
          }
        ]
      },
      {
        title: 'Bazy Danych — Indeksy B-drzewa i optymalizacja SQL',
        subject: 'Bazy danych',
        topic: 'Normalizacja, transakcje ACID i plany zapytań',
        scope: 'Izolacja transakcji, projektowanie indeksów złożonych i analiza EXPLAIN.',
        timeline: '2 tygodnie',
        diagnosticSummary: 'Sprawne pisanie JOIN i CTE; warto utrwalić poziomy izolacji transakcji (Read Committed vs Serializable).',
        completedStepsCount: 1,
        milestones: [
          {
            title: 'Postacie normalne 1NF–BCNF',
            description: 'Eliminacja anomalii wstawiania, aktualizacji i usuwania.',
            estimatedMinutes: 30,
            conceptsToMaster: ['Zależności funkcyjne', 'Postać Boyce-Codda'],
            practiceAction: 'Przekształć denormalizowaną tabelę zamówień do 3NF.'
          },
          {
            title: 'Indeksy B-Tree i złożoność wyszukiwania',
            description: 'Kolejność kolumn w indeksie złożonym oraz kiedy indeks nie jest używany.',
            estimatedMinutes: 35,
            conceptsToMaster: ['Reguła lewego prefiksu', 'Index-only scan'],
            practiceAction: 'Dobierz indeksy do 4 zapytań z klauzulami WHERE i ORDER BY.'
          }
        ]
      }
    ],
    decks: [
      {
        title: 'Algorytmy — Złożoność i Grafy',
        categoryName: 'Informatyka',
        topicName: 'Struktury danych i Big-O',
        cards: [
          {
            front: 'Jaka jest złożoność czasowa wyszukiwania binarnego w posortowanej tablicy?',
            back: 'O(log n)',
            topic: 'Złożoność obliczeniowa',
            explanation: 'Każde porównanie zmniejsza rozpatrywany przedział o połowę.'
          },
          {
            front: 'Dlaczego algorytm Dijkstry nie działa poprawnie dla krawędzi o ujemnych wagach?',
            back: 'Ponieważ zachłannie zamyka wierzchołki zakładając, że dalsze krawędzie nie zmniejszą ścieżki.',
            topic: 'Grafy',
            explanation: 'Gdy w grafie mogą pojawiać się ujemne wagi, należy zastosować algorytm Bellmana-Forda.'
          },
          {
            front: 'Jaka jest pesymistyczna złożoność czasowa QuickSort i MergeSort?',
            back: 'QuickSort: O(n²), MergeSort: O(n log n)',
            topic: 'Sortowanie',
            explanation: 'Zły wybór pivota (np. w posortowanej tablicy) degeneruje QuickSort do O(n²), czego unika MergeSort.'
          },
          {
            front: 'Co gwarantuje kopiec binarny typu max-heap w korzeniu drzewa?',
            back: 'Największy element kolekcji dostępny w czasie O(1).',
            topic: 'Struktury danych',
            explanation: 'Usunięcie maksimum i wstawienie nowego elementu kosztują po O(log n).'
          },
          {
            front: 'Kiedy graf spójny skierowany można posortować topologicznie?',
            back: 'Wyłącznie wtedy, gdy jest grafem acyklicznym (DAG).',
            topic: 'Grafy skierowane',
            explanation: 'Obecność cyklu uniemożliwia ustawienie wierzchołków w spójnej kolejności zależności.'
          },
          {
            front: 'Co oznacza akronim ACID w bazach danych?',
            back: 'Atomicity, Consistency, Isolation, Durability.',
            topic: 'Bazy danych',
            explanation: 'Cztery właściwości gwarantujące niezawodne przetwarzanie transakcji.'
          }
        ]
      },
      {
        title: 'Programowanie i Systemy — Wzorce i Pamięć',
        categoryName: 'Programowanie',
        topicName: 'TypeScript i Architektura',
        cards: [
          {
            front: 'Jaka jest złożoność pamięciowa tablicy haszującej (HashMap) średnio dla operacji wstawiania i wyszukiwania?',
            back: 'O(1) zamortyzowane',
            topic: 'Tablice haszujące',
            explanation: 'Przy dobrze dobranej funkcji haszującej i współczynniku wypełnienia (load factor).'
          },
          {
            front: 'Na czym polega memoizacja w programowaniu dynamicznym?',
            back: 'Na zapamiętywaniu obliczonych wyników podproblemów w podejściu top-down.',
            topic: 'Programowanie dynamiczne',
            explanation: 'Zapobiega wielokrotnemu przeliczaniu tych samych wywołań rekurencyjnych.'
          },
          {
            front: 'Co oznacza „Race Condition” w programowaniu współbieżnym?',
            back: 'Zależność wyniku programu od niezdeterminowanej kolejności przeplotu wątków/zadań.',
            topic: 'Współbieżność',
            explanation: 'Wymaga synchronizacji (mutex, operacje atomowe lub izolacja stanu).'
          },
          {
            front: 'Dlaczego nie wolno modyfikować klucza obiektu już umieszczonego w strukturze opartej o hash?',
            back: 'Zmiana klucza zmienia jego hash, przez co element staje się nieodnajdywalny w starym kubełku.',
            topic: 'Struktury danych',
            explanation: 'Klucze w mapach i zbiorach powinny być niemutowalne.'
          }
        ]
      }
    ],
    quizzes: [
      {
        title: 'Kolokwium próbne: Grafy i Algorytmy klasyczne',
        subject: 'Algorytmy i struktury danych',
        topic: 'Grafy i złożoność',
        difficulty: 'hard',
        completed: true,
        targetWrongIndices: [3],
        questions: [
          {
            question: 'Która struktura danych leży u podstaw standardowej implementacji BFS?',
            options: ['Stos (LIFO)', 'Kolejka (FIFO)', 'Drzewo AVL', 'Tablica prefiksowa'],
            correctIndex: 1,
            explanation: 'BFS odwiedza wierzchołki warstwami — wierzchołki odkryte najwcześniej muszą być przetworzone jako pierwsze (kolejka FIFO).',
            subtopic: 'BFS / DFS'
          },
          {
            question: 'Który algorytm wykryje cykl o ujemnej sumie wag w grafie ważonym?',
            options: ['Algorytm Dijkstry', 'Algorytm Bellmana-Forda', 'Algorytm Prima', 'Sortowanie przez kopcowanie'],
            correctIndex: 1,
            explanation: 'Bellman-Ford wykonuje |V|−1 przebiegów relaksacji; dodatkowa relaksacja w |V|-tym przebiegu oznacza cykl ujemny.',
            subtopic: 'Najkrótsze ścieżki'
          },
          {
            question: 'Złożoność czasowa wyszukiwania elementu w zrównoważonym drzewie BST (np. Czerwono-Czarnym) to:',
            options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
            correctIndex: 1,
            explanation: 'Wysokość zrównoważonego BST wynosi Θ(log n).',
            subtopic: 'Drzewa BST'
          },
          {
            question: 'Ile minimalnych drzew rozpinających musi istnieć w spójnym grafie o różnych wagach krawędzi?',
            options: ['Zero', 'Dokładnie jedno', 'Tyle co wierzchołków', 'Zależy od punktu startowego'],
            correctIndex: 1,
            explanation: 'Gdy wszystkie wagi krawędzi są parami różne, minimalne drzewo rozpinające (MST) jest wyznaczone jednoznacznie.',
            subtopic: 'MST (Kruskal / Prim)'
          }
        ]
      },
      {
        title: 'Test: Relacyjne Bazy Danych i SQL',
        subject: 'Bazy danych',
        topic: 'Indeksy i transakcje',
        difficulty: 'medium',
        completed: true,
        targetWrongIndices: [1],
        questions: [
          {
            question: 'Która klauzula filtruje grupy rekordów utworzone przez GROUP BY?',
            options: ['WHERE', 'HAVING', 'ORDER BY', 'DISTINCT'],
            correctIndex: 1,
            explanation: 'WHERE filtruje pojedyncze wiersze przed grupowaniem, natomiast HAVING filtruje całe grupy po agregacji.',
            subtopic: 'Zapytania SQL'
          },
          {
            question: 'Co oznacza fenomen „Dirty Read” w izolacji transakcji?',
            options: [
              'Odczyt niezatwierdzonych zmian innej transakcji, która może zostać wycofana',
              'Dwukrotny odczyt tej samej tabeli dający różne wyniki przez INSERT innego procesu',
              'Błąd zapisu na dysku SSD',
              'Utratę spójności indeksu'
            ],
            correctIndex: 0,
            explanation: 'Dirty Read występuje przy odczycie danych zmienionych przez niezacommitowaną jeszcze transakcję.',
            subtopic: 'Izolacja ACID'
          },
          {
            question: 'Klucz obcy (FOREIGN KEY) w tabeli podrzędnej zapewnia przede wszystkim:',
            options: ['Szybkie sortowanie tekstów', 'Spójność referencyjną między tabelami', 'Kompresję wierszy', 'Automatyczne szyfrowanie'],
            correctIndex: 1,
            explanation: 'Uniemożliwia powstawanie osieroconych rekordów odwołujących się do nieistniejących kluczy nadrzędnych.',
            subtopic: 'Model relacyjny'
          }
        ]
      }
    ],
    mistakes: [
      {
        subject: 'Algorytmy i struktury danych',
        topic: 'Programowanie dynamiczne',
        mistakeDescription: 'Przetwarzanie pętli po pojemności plecaka od lewej do prawej w wersji 1D dla problemu 0-1.',
        correction: 'Dla plecaka 0-1 (każdy przedmiot co najwyżej raz) wewnętrzna pętla po wadze musi biec od C w dół do w[i].',
        whyErrorHappened: 'Pomieszanie przejścia dla plecaka nieograniczonego (pętla rosnąca) z wariantem 0-1.',
        resolved: false
      },
      {
        subject: 'Bazy danych',
        topic: 'Indeksy złożone',
        mistakeDescription: 'Zakładanie, że indeks (a, b) przyspieszy zapytanie filtrujące wyłącznie po kolumnie b.',
        correction: 'B-drzewo na (a, b) jest posortowane najpierw po a — bez warunku na prefiks „a” baza wykona pełny skan (lub index skip scan).',
        whyErrorHappened: 'Brak uwzględnienia leksykograficznego uporządkowania indeksu złożonego.',
        resolved: false
      },
      {
        subject: 'Matematyka dyskretna',
        topic: 'Indukcja matematyczna',
        mistakeDescription: 'Pominięcie kroku bazowego (n = 1) w dowodzie indukcyjnym.',
        correction: 'Zawsze weryfikuj jawnie krok bazowy przed wykazaniem implikacji P(k) ⇒ P(k+1).',
        whyErrorHappened: 'Zbyt szybkie przejście od razu do kroku indukcyjnego.',
        resolved: true
      }
    ],
    chatTopic: {
      title: 'Redukcja pamięci 2D → 1D w problemie plecakowym',
      subject: 'Algorytmy i struktury danych',
      topic: 'Programowanie dynamiczne',
      userQ1: 'Dlaczego w problemie plecakowym 0-1 przy redukcji tablicy do jednego wymiaru pętlę po pojemności muszę puszczać od końca?',
      assistantA1: 'Sprawdźmy, czego potrzebuje stan `dp[w]` dla bieżącego przedmiotu `i`: odwołuje się do `dp_prev[w - weight[i]]`, czyli do wartości **z poprzedniego wiersza** (bez przedmiotu `i`).\n- Gdy iterujesz **od `W` w dół do `weight[i]`**, indeksy mniejsze od `w` przechowują jeszcze wartości z poprzedniej iteracji — każdy przedmiot możesz wziąć raz.\n- Gdybyś szedł od lewej do prawej, `dp[w - weight[i]]` mogłoby już zawierać przedmiot `i`, co zamienia problem na plecak nieograniczony.',
      userQ2: 'Wszystko jasne! A kiedy warto zostać przy tablicy 2D?',
      assistantA2: 'Gdy musisz odtworzyć dokładny zbiór wybranych przedmiotów przez backtracking z końca tablicy, pełna macierz 2D sprawia, że odczyt decyzji `dp[i][w] !== dp[i-1][w]` jest natychmiastowy i najczytelniejszy.'
    },
    tutorSession: {
      title: 'Złożoność Dijkstry vs Bellmana-Forda na grafach rzadkich',
      subject: 'Algorytmy i struktury danych',
      topic: 'Algorytmy grafowe',
      objective: 'Dobrać optymalny algorytm najkrótszych ścieżek do własności wag oraz gęstości grafu.',
      summary: 'Omówiono zachowanie kopca binarnego przy E ≈ V, ograniczenia ujemnych wag oraz strategię wczesnego przerywania w Bellmanie-Fordzie.',
      messages: [
        { sender: 'assistant', text: 'Załóżmy, że projektujesz nawigację miejską: graf ma 50 tys. skrzyżowań i nieujemne czasy przejazdu. Co wybierasz i jaka będzie złożoność?' },
        { sender: 'user', text: 'Algorytm Dijkstry z kolejką priorytetową — ma złożoność O((V + E) log V).' },
        { sender: 'assistant', text: 'Słusznie! A co by się stało, gdyby niektóre odcinki miały ujemną wagę (np. premia energetyczna dla rekuperacji)?' },
        { sender: 'user', text: 'Wtedy Dijkstra może zamknąć wierzchołek zbyt wcześnie i nie poprawi go przez krawędź o ujemnej wadze — trzeba użyć Bellmana-Forda.' },
        { sender: 'assistant', text: 'Dokładnie. Dobrze też pamiętać o algorytmie A* z heurystyką odległości euklidesowej, który dodatkowo zawęża przeszukiwany obszar w nawigacji!' }
      ]
    },
    helpExample: {
      query: 'Jak analizować złożoność funkcji rekurencyjnych z twierdzenia o rekurencji uniwersalnej (Master Theorem)?',
      title: 'Szybkie szacowanie złożoności T(n) = aT(n/b) + f(n)',
      category: 'nauka',
      description: 'Trzy przypadki porównania funkcji f(n) z n^(log_b a).',
      steps: [
        { title: 'Odczytaj parametry a, b i wykładnik krytyczny', instructions: 'Wyznacz liczbę wywołań a, dzielnik rozmiaru b oraz policz n^(log_b a).', verificationCheck: 'Np. dla MergeSort a=2, b=2, więc wykładnik krytyczny to n¹.' },
        { title: 'Porównaj f(n) z n^(log_b a)', instructions: 'Sprawdź, który składnik dominuje wielomianowo albo czy są rzędu jednakowego.', verificationCheck: 'Dla f(n)=Θ(n) zachodzi przypadek 2: wynik Θ(n log n).' }
      ]
    },
    supportExample: {
      query: 'Duży fragment kodu w odpowiedziach źle się zawija na wąskim ekranie',
      shortTitle: 'Czytelność bloków kodu w interfejsie',
      category: 'aplikacja',
      summary: 'Bloki kodu posiadają własny suwak poziomy i przełącznik rozmiaru czcionki w Ustawieniach.',
      cause: 'Długie linie kodu wymagają poziomego przewijania zamiast łamania składni.',
      stepTitle: 'Dostosuj rozmiar czcionki w Ustawieniach Wyglądu',
      stepInstruction: 'W Ustawieniach → Wygląd aplikacji wybierz „Mała” wielkość czcionki, aby zmieścić dłuższe wiersze kodu bez przewijania.'
    }
  },
  {
    key: 'tech_school',
    label: 'Technikum (Technik informatyk / mechatronik)',
    names: [
      { name: 'Kamil', gender: 'male' },
      { name: 'Dominika', gender: 'female' },
      { name: 'Patryk', gender: 'male' },
      { name: 'Martyna', gender: 'female' },
      { name: 'Łukasz', gender: 'male' },
      { name: 'Klaudia', gender: 'female' }
    ],
    educationLevel: 'secondary_tech',
    ageGroup: 'teen',
    ages: [17, 18, 19],
    grades: ['Klasa 3', 'Klasa 4'],
    schoolField: 'Technik informatyk',
    programSubjects: ['Sieci komputerowe', 'Bazy danych i SQL', 'Matematyka', 'Programowanie aplikacji'],
    interestedSubjects: ['Sieci komputerowe', 'Cyberbezpieczeństwo', 'Administracja systemami'],
    interests: ['Konfiguracja routerów i VLAN', 'Linux i terminale', 'Tworzenie aplikacji webowych'],
    goals: ['Zdanie egzaminu zawodowego INF.02 i INF.03', 'Biegłe adresowanie IPv4 / VLSM', 'Praca nad projektem aplikacji zaliczeniowej'],
    priority: 'Sieci komputerowe — maski podsieci IPv4, VLSM i protokoły',
    skills: 'intermediate',
    preferences: {
      explanationPreference: 'step_by_step',
      responseLengthValue: 'balanced',
      detailLevelValue: 'detailed',
      examplesCountValue: 'abundant',
      learningPaceValue: 'standard'
    },
    plans: [
      {
        title: 'Przygotowanie do kwalifikacji INF.02 — Sieci i Adresacja IPv4',
        subject: 'Sieci komputerowe',
        topic: 'Maski podsieci, VLSM i model ISO/OSI',
        scope: 'Dzielenie sieci na podsieci, wyznaczanie adresów rozgłoszeniowych, VLAN oraz routing statyczny.',
        timeline: '3 tygodnie',
        diagnosticSummary: 'Pewna obsługa prostych klas adresowych; warto dopracować podział VLSM bez kolizji zakresów.',
        completedStepsCount: 2,
        milestones: [
          {
            title: 'Warstwy modelu ISO/OSI i stosu TCP/IP',
            description: 'Rozróżnianie PDU (ramka, pakiet, segment) oraz urządzeń warstwy 2 i 3.',
            estimatedMinutes: 25,
            conceptsToMaster: ['Switch vs Router', 'Adres MAC vs IP'],
            practiceAction: 'Dopasuj 10 protokołów (ARP, DHCP, DNS, HTTP) do warstw modelu.'
          },
          {
            title: 'Podstawy adresacji IPv4 i maska podsieci',
            description: 'Wyznaczanie adresu sieci, bramy i broadcastu na zapisie binarnym.',
            estimatedMinutes: 35,
            conceptsToMaster: ['Notacja CIDR (/24, /26, /28)', 'Liczba hostów 2ⁿ − 2'],
            practiceAction: 'Oblicz parametry sieci dla 5 losowych adresów z maską.'
          },
          {
            title: 'Podział VLSM krok po kroku',
            description: 'Przydzielanie podsieci od największych wymagań hostowych do najmniejszych.',
            estimatedMinutes: 45,
            conceptsToMaster: ['Sortowanie malejące zapotrzebowania', 'Brak nakładania się zakresów'],
            practiceAction: 'Podziel sieć 192.168.10.0/24 na działy: 50, 25 i 10 hostów.'
          }
        ]
      },
      {
        title: 'Bazy danych i PHP/JS (INF.03)',
        subject: 'Bazy danych i SQL',
        topic: 'Tworzenie tabel, klucze i bezpieczne zapytania SQL',
        scope: 'Kwerendy SELECT/JOIN, agregacje oraz przygotowane zapytania (Prepared Statements).',
        timeline: '3 tygodnie',
        diagnosticSummary: 'Sprawne tworzenie schematu; do utrwalenia składnia LEFT JOIN z grupowaniem.',
        completedStepsCount: 1,
        milestones: [
          {
            title: 'DDL i więzy integralności w MySQL',
            description: 'PRIMARY KEY, FOREIGN KEY, NOT NULL oraz AUTO_INCREMENT.',
            estimatedMinutes: 30,
            conceptsToMaster: ['Relacja 1:N i N:M', 'Kaskadowe usuwanie ON DELETE'],
            practiceAction: 'Utwórz dwie powiązane tabele z kluczem obcym.'
          },
          {
            title: 'Kwerendy z JOIN i funkcjami agregującymi',
            description: 'Łączenie tabel i grupowanie COUNT(), SUM(), AVG().',
            estimatedMinutes: 35,
            conceptsToMaster: ['INNER JOIN vs LEFT JOIN', 'GROUP BY'],
            practiceAction: 'Napisz 5 zapytań egzaminacyjnych z arkusza INF.03.'
          }
        ]
      }
    ],
    decks: [
      {
        title: 'Sieci komputerowe — Protokoły, Porty i Adresacja',
        categoryName: 'Sieci komputerowe',
        topicName: 'Egzamin INF.02',
        cards: [
          {
            front: 'Ile użytecznych adresów hostów mieści się w podsieci z maską /26 (255.255.255.192)?',
            back: '62 adresy hostów (2⁶ − 2 = 64 − 2 = 62)',
            topic: 'Adresacja IPv4',
            explanation: 'Z 32 bitów zostaje 6 bitów na część hostową; odejmujemy adres sieci i broadcast.'
          },
          {
            front: 'Na jakich portach domyślnie pracują protokoły HTTP, HTTPS oraz SSH?',
            back: 'HTTP: 80, HTTPS: 443, SSH: 22 (TCP)',
            topic: 'Porty i protokoły',
            explanation: 'To jedne z najczęściej pytanych portów na egzaminie pisemnym INF.02.'
          },
          {
            front: 'Który protokół odpowiada za tłumaczenie adresu IP na adres fizyczny MAC w sieci lokalnej?',
            back: 'ARP (Address Resolution Protocol)',
            topic: 'Protokoły sieciowe',
            explanation: 'Komunikaty ARP działają w obrębie sieci lokalnej (warstwa 2/3).'
          },
          {
            front: 'Jaki adres należy do puli adresów prywatnych RFC 1918?',
            back: '10.0.0.0/8, 172.16.0.0/12 oraz 192.168.0.0/16',
            topic: 'Adresacja IPv4',
            explanation: 'Adresy prywatne nie są trasowane bezpośrednio w publicznym internecie (wymagają NAT).'
          },
          {
            front: 'Jaka jest różnica między kablem prostym (T568B–T568B) a skrosowanym?',
            back: 'Kabel prosty łączy różne urządzenia (np. PC–Switch), a krosowany Historycznie łączył równorzędne (PC–PC bez Auto-MDIX).',
            topic: 'Okablowanie',
            explanation: 'Standard T568B na obu końcach to podstawowy patchcord w sieciach LAN.'
          },
          {
            front: 'Co oznacza rekord DNS typu MX?',
            back: 'Wskazuje serwer pocztowy obsługujący domenę (Mail Exchange).',
            topic: 'Usługi sieciowe',
            explanation: 'Rekord A mapuje nazwę na IPv4, AAAA na IPv6, a MX kieruje pocztę e-mail.'
          }
        ]
      },
      {
        title: 'Bazy danych i Web (INF.03)',
        categoryName: 'Bazy danych i SQL',
        topicName: 'Egzamin INF.03',
        cards: [
          {
            front: 'Co robi polecenie WHERE a czym różni się od HAVING w SQL?',
            back: 'WHERE filtruje wiersze przed grupowaniem, HAVING filtruje grupy po GROUP BY.',
            topic: 'Język SQL',
            explanation: 'Częste pytanie na części teoretycznej kwalifikacji INF.03.'
          },
          {
            front: 'Który mechanizm w PHP/PDO chroni aplikację przed atakiem SQL Injection?',
            back: 'Zapytania parametryzowane (Prepared Statements).',
            topic: 'Bezpieczeństwo aplikacji',
            explanation: 'Oddzielają strukturę komendy SQL od danych przesłanych przez użytkownika.'
          },
          {
            front: 'Jakie znaczenie ma kod odpowiedzi HTTP 404 oraz 403?',
            back: '404 — nie znaleziono zasobu, 403 — brak uprawnień dostępu.',
            topic: 'Aplikacje webowe',
            explanation: 'Kody 4xx informują o błędach po stronie żądania klienta.'
          },
          {
            front: 'Jaką różnicę wprowadza DISTINCT w zapytaniu SELECT?',
            back: 'Usuwa z wyniku duplikaty wierszy.',
            topic: 'Język SQL',
            explanation: 'Przydatne do listowania unikalnych wartości kolumny, np. miast lub kategorii.'
          }
        ]
      }
    ],
    quizzes: [
      {
        title: 'Arkusze INF.02: Adresacja IPv4 i protokoły',
        subject: 'Sieci komputerowe',
        topic: 'Maski i protokoły',
        difficulty: 'medium',
        completed: true,
        targetWrongIndices: [2],
        questions: [
          {
            question: 'Który adres jest adresem rozgłoszeniowym (broadcast) w sieci 192.168.5.0/25?',
            options: ['192.168.5.255', '192.168.5.127', '192.168.5.128', '192.168.5.126'],
            correctIndex: 1,
            explanation: 'Maska /25 dzieli sieć na połówki po 128 adresów: pierwsza podsieć to 0–127, więc jej broadcast to .127.',
            subtopic: 'Podsieci IPv4'
          },
          {
            question: 'Protokół DHCP wykorzystuje podczas przydzielania adresu IPv4 czterokrokowy proces:',
            options: ['SYN-ACK-FIN-RST', 'DORA (Discover, Offer, Request, Acknowledge)', 'GET-POST-PUT-DELETE', 'PING-TRACERT-ARP-DNS'],
            correctIndex: 1,
            explanation: 'Klient wysyła DHCP Discover, serwer odpowiada Offer, klient zatwierdza Request, serwer finalizuje Acknowledge.',
            subtopic: 'Usługi sieciowe'
          },
          {
            question: 'Urządzeniem pracującym domyślnie w warstwie 2 modelu ISO/OSI i budującym tablicę MAC jest:',
            options: ['Router', 'Przełącznik (Switch)', 'Koncentrator (Hub)', 'Modem światłowodowy'],
            correctIndex: 1,
            explanation: 'Switch podejmuje decyzje o przekazywaniu ramek w oparciu o docelowe adresy MAC.',
            subtopic: 'Urządzenia sieciowe'
          },
          {
            question: 'Która komenda w systemie Windows wyświetla aktywne trasy routingu i bramę domyślną?',
            options: ['arp -a', 'ipconfig /flushdns', 'route print', 'chkdsk'],
            correctIndex: 2,
            explanation: 'Polecenie „route print” (lub „netstat -r”) prezentuje tablicę routingu interfejsów.',
            subtopic: 'Diagnostyka sieci'
          }
        ]
      }
    ],
    mistakes: [
      {
        subject: 'Sieci komputerowe',
        topic: 'Podział VLSM',
        mistakeDescription: 'Rozpoczęcie przydziału podsieci od najmniejszej zamiast od największej.',
        correction: 'Zawsze sortuj podsieci malejąco według liczby potrzebnych hostów, aby bloki adresowe naturalnie układały się bez luk i kolizji.',
        whyErrorHappened: 'Przydzielanie bloków w kolejności występowania nazw działów na rysunku zadania.',
        resolved: false
      },
      {
        subject: 'Bazy danych i SQL',
        topic: 'Złączenia tabel',
        mistakeDescription: 'Brak warunku ON przy łączeniu dwóch tabel (powstanie iloczynu kartezjańskiego).',
        correction: 'Zawsze wskaż klucz obcy i główny w klauzuli JOIN tabela ON warunek.',
        whyErrorHappened: 'Przeoczenie powiązania w zapytaniu wielotabelowym.',
        resolved: true
      }
    ],
    chatTopic: {
      title: 'Jak bez błędu podzielić sieć metodą VLSM?',
      subject: 'Sieci komputerowe',
      topic: 'Podział VLSM',
      userQ1: 'Jak szybko podzielić sieć 192.168.10.0/24 na 3 działy: 50 hostów, 25 hostów i 10 hostów?',
      assistantA1: 'Idź dokładnie według 3 kroków egzaminacyjnych:\n1. **Kolejność malejąca:** 50 → 25 → 10.\n2. **Dział A (50 hostów):** potrzebujesz min. 62 adresy ⇒ maska **/26** (skok 64): `192.168.10.0/26` (broadcast `.63`).\n3. **Dział B (25 hostów):** startujesz od `.64`, potrzebujesz 30 adresów ⇒ maska **/27** (skok 32): `192.168.10.64/27` (broadcast `.95`).\n4. **Dział C (10 hostów):** startujesz od `.96`, potrzebujesz 14 adresów ⇒ maska **/28** (skok 16): `192.168.10.96/28` (broadcast `.111`).',
      userQ2: 'Super przejrzyście! A czy na łączu punkt-punkt między routerami wystarczy /30?',
      assistantA2: 'Tak! Maska `/30` daje dokładnie 2 użyteczne adresy hostów (2² − 2 = 2), czyli idealnie dla bezpośredniego połączenia dwóch routerów.'
    },
    tutorSession: {
      title: 'Diagnostyka połączenia LAN — ARP, DNS i Brama domyślna',
      subject: 'Sieci komputerowe',
      topic: 'Warstwy TCP/IP w praktyce',
      objective: 'Prześledzić kolejność komunikacji przy otwieraniu strony WWW z nowego komputera.',
      summary: 'Prześledzono kroki od pobrania IP przez DHCP, przez zapytanie ARP o bramę, aż po DNS i zestawienie sesji TCP 443.',
      messages: [
        { sender: 'assistant', text: 'Komputer dostaje adres z DHCP, ale nie ładują się strony po nazwie domeny, mimo że ping na 8.8.8.8 działa. Co sprawdzasz najpierw?' },
        { sender: 'user', text: 'Serwer DNS — skoro ping na adres IP działa, to routing i brama działają, ale nie działa zamiana nazw.' },
        { sender: 'assistant', text: 'Celnie! W systemie sprawdzisz to od razu przez „nslookup” i ustawienia serwera DNS w „ipconfig /all”.' }
      ]
    },
    helpExample: {
      query: 'Jak zapamiętać kolejność par przewodów w standardzie T568B?',
      title: 'Zaciskanie wtyczki RJ-45 w standardzie T568B',
      category: 'technologia',
      description: 'Prosta kolejność kolorów pinów 1–8 przy zaciskaniu kabla UTP.',
      steps: [
        { title: 'Rozłóż i wyprostuj żyły', instructions: 'Ustaw kolejno od lewej: biało-pomarańczowy, pomarańczowy, biało-zielony, niebieski, biało-niebieski, zielony, biało-brązowy, brązowy.', verificationCheck: 'Żyły leżą płasko bez krzyżowania przy wsuwaniu.' },
        { title: 'Zaciśnij i zweryfikuj testerem', instructions: 'Wsuń przewody do końca wtyczki razem z koszulką, zaciśnij zaciskarką i sprawdź diody 1–8 na testerze.', verificationCheck: 'Wszystkie diody od 1 do 8 świecą synchronicznie.' }
      ]
    },
    supportExample: {
      query: 'Komputer w pracowni ma adres 169.254.x.x i brak internetu',
      shortTitle: 'Błąd pobierania adresu z serwera DHCP (APIPA)',
      category: 'internet',
      summary: 'Zakres 169.254.0.0/16 oznacza automatyczne adresowanie APIPA, gdy klient nie otrzymał odpowiedzi z serwera DHCP.',
      cause: 'Brak łączności warstwy 2 z serwerem DHCP lub wyczerpana pula adresów.',
      stepTitle: 'Odnów dzierżawę DHCP i sprawdź port przełącznika',
      stepInstruction: 'Sprawdź połączenie kablowe/VLAN portu i uruchom `ipconfig /release` a następnie `ipconfig /renew`.'
    }
  },
  {
    key: 'grade_8',
    label: 'Szkoła podstawowa — Klasa 8 (Egzamin ósmoklasisty)',
    names: [
      { name: 'Hanna', gender: 'female' },
      { name: 'Antoni', gender: 'male' },
      { name: 'Lena', gender: 'female' },
      { name: 'Jan', gender: 'male' },
      { name: 'Zofia', gender: 'female' },
      { name: 'Franciszek', gender: 'male' }
    ],
    educationLevel: 'primary_7_8',
    ageGroup: 'teen',
    ages: [13, 14],
    grades: ['Klasa 8'],
    schoolField: 'Przygotowanie do egzaminu ósmoklasisty',
    programSubjects: ['Matematyka', 'Język polski', 'Język angielski', 'Historia'],
    interestedSubjects: ['Matematyka', 'Język angielski', 'Przyroda i geografia'],
    interests: ['Gry logiczne i łamigłówki', 'Czytanie lektur i tworzenie wypracowań', 'Komunikacja po angielsku'],
    goals: ['Pewny wynik z egzaminu ósmoklasisty', 'Opanowanie równań i geometrii płaskiej', 'Poprawne redagowanie rozprawki'],
    priority: 'Matematyka (klasa 8) — procenty, równania i figury na płaszczyźnie',
    skills: 'beginner',
    preferences: {
      explanationPreference: 'simple',
      responseLengthValue: 'balanced',
      detailLevelValue: 'basic',
      examplesCountValue: 'abundant',
      learningPaceValue: 'calm'
    },
    plans: [
      {
        title: 'Powtórka przed Egzaminem Ósmoklasisty z Matematyki',
        subject: 'Matematyka',
        topic: 'Procenty, równania i twierdzenie Pitagorasa',
        scope: 'Proste zadania tekstowe z treścią, obliczanie pól figur oraz praca z proporcjami.',
        timeline: '4 tygodnie',
        diagnosticSummary: 'Bardzo dobre rachunki na ułamkach; ćwiczymy zamianę zadań tekstowych na równanie.',
        completedStepsCount: 2,
        milestones: [
          {
            title: 'Obliczenia procentowe i podwyżki/obniżki',
            description: 'Ile procent liczby stanowi druga liczba oraz cena po obniżce o dany procent.',
            estimatedMinutes: 25,
            conceptsToMaster: ['Procent danej liczby', 'Zmiana procentowa'],
            practiceAction: 'Rozwiąż 5 prostych zadań ze sklepem i promocjami.'
          },
          {
            title: 'Rozwiązywanie równań pierwszego stopnia',
            description: 'Przenoszenie niewiadomych na jedną stronę i zapisywanie zadań z niewiadomą x.',
            estimatedMinutes: 30,
            conceptsToMaster: ['Oznaczanie x w zadaniu tekstowym', 'Sprawdzanie wyniku'],
            practiceAction: 'Ułóż i rozwiąż 4 równania z zadań tekstowych.'
          },
          {
            title: 'Twierdzenie Pitagorasa i pola figur płaskich',
            description: 'Obliczanie długości boku trójkąta prostokątnego, pola trapezu i rombu.',
            estimatedMinutes: 35,
            conceptsToMaster: ['a² + b² = c²', 'Pole trójkąta i rombu'],
            practiceAction: 'Przelicz 4 rysunki z trójkątami i trapezami.'
          }
        ]
      },
      {
        title: 'Język polski — Argumentacja, lektury i środki stylistyczne',
        subject: 'Język polski',
        topic: 'Rozprawka i główne motywy z lektur obowiązkowych',
        scope: 'Kamienie na szaniec, Mały Książę, Zemsta, argumentacja w trzech akapitach.',
        timeline: '3 tygodnie',
        diagnosticSummary: 'Ciekawe pomysły na argumenty; warto pilnować spójności tezy z podsumowaniem.',
        completedStepsCount: 1,
        milestones: [
          {
            title: 'Budowa rozprawki: teza, dwa argumenty, wniosek',
            description: 'Jasne sformułowanie stanowiska we wstępie i dobór trafnych przykładów z lektur.',
            estimatedMinutes: 30,
            conceptsToMaster: ['Teza vs Hipoteza', 'Funkcjonalne przywołanie lektury'],
            practiceAction: 'Napisz wstęp i plan 2 argumentów do przykładowego tematu.'
          },
          {
            title: 'Środki stylistyczne i części mowy',
            description: 'Odróżnianie metafory, epitetu, porównania, uosobienia oraz części zdania.',
            estimatedMinutes: 25,
            conceptsToMaster: ['Epitet vs Metafora', 'Orzeczenie i podmiot'],
            practiceAction: 'Wskaż środki wyrazu w krótkim fragmencie wiersza.'
          }
        ]
      }
    ],
    decks: [
      {
        title: 'Matematyka (Klasa 8) — Wzory i Figury',
        categoryName: 'Matematyka',
        topicName: 'Egzamin ósmoklasisty',
        cards: [
          {
            front: 'Jak brzmi wzór twierdzenia Pitagorasa dla trójkąta prostokątnego?',
            back: 'a² + b² = c² (gdzie c to najdłuższy bok — przeciwprostokątna)',
            topic: 'Geometria',
            explanation: 'Suma kwadratów długości przyprostokątnych równa się kwadratowi przeciwprostokątnej.'
          },
          {
            front: 'Jak obliczamy pole trapezu o podstawach a, b i wysokości h?',
            back: 'P = ((a + b) · h) / 2',
            topic: 'Pola figur',
            explanation: 'Dodajemy dwie równoległe podstawy, mnożymy przez wysokość i dzielimy na 2.'
          },
          {
            front: 'Ile procent liczby 200 stanowi liczba 50?',
            back: '25%',
            topic: 'Procenty',
            explanation: '50 / 200 = 1/4 = 0,25 = 25%.'
          },
          {
            front: 'Ile wynosi suma kątów wewnętrznych każdego trójkąta?',
            back: '180°',
            topic: 'Geometria',
            explanation: 'Niezależnie od rodzaju trójkąta suma jego trzech kątów to zawsze 180°.'
          },
          {
            front: 'Jak mnożymy potęgi o tych samych podstawach: aᵐ · aⁿ?',
            back: 'Dodajemy wykładniki: a^(m+n)',
            topic: 'Potęgi',
            explanation: 'Np. 2³ · 2⁴ = 2^(3+4) = 2⁷.'
          },
          {
            front: 'Jaka jest liczba krawędzi i ścian sześcianu?',
            back: '6 ścian i 12 krawędzi (oraz 8 wierzchołków).',
            topic: 'Bryły',
            explanation: 'Wszystkie krawędzie sześcianu mają równą długość.'
          }
        ]
      },
      {
        title: 'Język polski — Lektury i Środki stylistyczne',
        categoryName: 'Język polski',
        topicName: 'Powtórka E8',
        cards: [
          {
            front: 'Czym jest uosobienie (personifikacja)?',
            back: 'Nadaniem przedmiotom, przyrodzie lub pojęciom cech ludzkich (np. „wiatr szeptał”).',
            topic: 'Środki stylistyczne',
            explanation: 'W odróżnieniu od ożywienia przypisuje zachowania typowe wyłącznie dla człowieka.'
          },
          {
            front: 'Kim byli główni bohaterowie „Kamieni na szaniec” Aleksandra Kamińskiego?',
            back: 'Rudy (Jan Bytnar), Alek (Aleksy Dawidowski) i Zośka (Tadeusz Zawadzki).',
            topic: 'Lektury',
            explanation: 'Harcerze Szarych Szeregów walczący w Małym Sabotażu i akcjach zbrojnych.'
          },
          {
            front: 'Jaki jest główny przekaz słów Lisa skierowanych do Małego Księcia?',
            back: '„Stajesz się odpowiedzialny na zawsze za to, co oswoiłeś.”',
            topic: 'Lektury',
            explanation: 'Podkreśla wagę przyjaźni, czasu poświęcanego bliskim i odpowiedzialności za relacje.'
          },
          {
            front: 'Jakie główne części musi zawierać rozprawka?',
            back: 'Wstęp z tezą lub hipotezą, rozwinięcie z min. 2 argumentami i przykładami oraz zakończenie z wnioskiem.',
            topic: 'Formy wypowiedzi',
            explanation: 'W rozprawce egzaminacyjnej oba przykłady powinny wspierać postawioną tezę.'
          }
        ]
      }
    ],
    quizzes: [
      {
        title: 'Sprawdzian przed egzaminem: Procenty i Pitagoras',
        subject: 'Matematyka',
        topic: 'Klasa 8 — powtórzenie',
        difficulty: 'easy',
        completed: true,
        targetWrongIndices: [1],
        questions: [
          {
            question: 'Książka kosztowała 60 zł, a jej cenę obniżono o 20%. Ile kosztuje teraz?',
            options: ['40 zł', '48 zł', '50 zł', '12 zł'],
            correctIndex: 1,
            explanation: '20% z 60 zł to 12 zł. Po obniżce: 60 − 12 = 48 zł.',
            subtopic: 'Procenty'
          },
          {
            question: 'Przekątna kwadratu o boku długości 5 cm wynosi:',
            options: ['10 cm', '5√2 cm', '25 cm', '5√3 cm'],
            correctIndex: 1,
            explanation: 'Z twierdzenia Pitagorasa (lub wzoru a√2): d = 5√2 cm.',
            subtopic: 'Twierdzenie Pitagorasa'
          },
          {
            question: 'Rozwiązaniem równania 3x − 5 = 16 jest liczba:',
            options: ['x = 5', 'x = 7', 'x = 11', 'x = 3'],
            correctIndex: 1,
            explanation: 'Dodajemy 5 do obu stron: 3x = 21, dzielimy przez 3: x = 7.',
            subtopic: 'Równania'
          },
          {
            question: 'Ile wynosi 2³ + 3²?',
            options: ['12', '15', '17', '13'],
            correctIndex: 2,
            explanation: '2³ = 8 oraz 3² = 9, razem 8 + 9 = 17.',
            subtopic: 'Potęgi'
          }
        ]
      }
    ],
    mistakes: [
      {
        subject: 'Matematyka',
        topic: 'Obniżki i podwyżki procentowe',
        mistakeDescription: 'Uznanie, że po podwyżce o 10% i obniżce o 10% cena wraca dokładnie do wartości początkowej.',
        correction: 'Druga zmiana procentowa liczy się od NOWEJ ceny (np. ze 100 zł → 110 zł → po −10% jest 99 zł).',
        whyErrorHappened: 'Dodawanie i odejmowanie samych procentów bez odniesienia do podstawy procentowej.',
        resolved: false
      },
      {
        subject: 'Język polski',
        topic: 'Rozprawka',
        mistakeDescription: 'Streszczanie całej lektury zamiast wybrania konkretnej sytuacji jako argumentu.',
        correction: 'Przywołaj tylko tę scenę lub decyzję bohatera, która bezpośrednio udowadnia Twój argument.',
        whyErrorHappened: 'Chęć pokazania znajomości całej treści książki.',
        resolved: true
      }
    ],
    chatTopic: {
      title: 'Jak łatwo zapamiętać wzory na pola czworokątów?',
      subject: 'Matematyka',
      topic: 'Pola figur płaskich',
      userQ1: 'Cześć! Zawsze mylą mi się wzory na pole równoległoboku, rombu i trapezu. Jest jakiś prosty sposób?',
      assistantA1: 'Jasne! Wszystkie wywodzą się ze zwykłego prostokąta (`a · h`):\n1. **Równoległobok** to „pochylony prostokąt”, więc ma ten sam wzór: `a · h`.\n2. **Romb** możesz policzyć tak samo (`a · h`) albo z przekątnych: `(e · f) / 2`.\n3. **Trapez** ma dwie różne podstawy `a` i `b`, więc bierzemy ich **średnią** i mnożymy przez wysokość: `((a + b) / 2) · h`!',
      userQ2: 'To ze średnią podstaw w trapezie bardzo ułatwia sprawę, dzięki!',
      assistantA2: 'Świetnie! Spróbuj od razu wyliczyć w głowie pole trapezu o podstawach 4 i 8 oraz wysokości 5 — średnia z 4 i 8 to 6, razy 5 daje 30.'
    },
    tutorSession: {
      title: 'Tworzenie tezy i argumentów do rozprawki',
      subject: 'Język polski',
      topic: 'Rozprawka egzaminacyjna',
      objective: 'Sformułować jasną tezę i dwa argumenty odwołujące się do lektur obowiązkowych.',
      summary: 'Przećwiczono budowę wstępu do tematu „Czy warto pomagać innym?” z wykorzystaniem lektur Mały Książę oraz Kamienie na szaniec.',
      messages: [
        { sender: 'assistant', text: 'Temat na dziś: „Czy warto być wiernym swoim przyjaciołom nawet w trudnych chwilach?”. Od czego zaczynamy pierwszy akapit?' },
        { sender: 'user', text: 'Od krótkiego wprowadzenia do tematu przyjaźni i postawienia tezy, że tak — prawdziwa przyjaźń jest warta poświęceń.' },
        { sender: 'assistant', text: 'Bardzo dobry początek! Jakie dwie lektury obowiązkowe najlepiej pasują do takiego stanowiska?' },
        { sender: 'user', text: 'Na przykład „Kamienie na szaniec” z Akcją pod Arsenałem i „Mały Książę” — relacja z Różą oraz Lisem.' },
        { sender: 'assistant', text: 'Idealny dobór argumentów! W pierwszym skup się na odwadze i lojalności przyjaciół Rudego, a w drugim na odpowiedzialności za relację.' }
      ]
    },
    helpExample: {
      query: 'Jak krok po kroku zamieniać treść zadania tekstowego na równanie?',
      title: 'Zamiana zadania z treścią na równanie w 4 krokach',
      category: 'nauka',
      description: 'Prosty sposób na zadania z wiekiem, zakupami i drogą przed egzaminem.',
      steps: [
        { title: 'Oznacz najmniejszą szukaną literą x', instructions: 'Zapisz wyraźnie nad obliczeniami, co oznacza x (np. x — cena zeszytu).', verificationCheck: 'Pozostałe wielkości zapisane jako wyrażenia z x (np. 2x, x+5).' },
        { title: 'Zbuduj równość z ostatniego zdania treści', instructions: 'Połącz wypisane wielkości w równanie odpowiadające podanej sumie lub różnicy.', verificationCheck: 'Po rozwiązaniu równania sprawdź wynik z każdym warunkiem w zadaniu.' }
      ]
    },
    supportExample: {
      query: 'Czytnik ekranu i nawigacja klawiaturą w trybie nauki',
      shortTitle: 'Ułatwienia dostępu i czytelniejsza czcionka',
      category: 'aplikacja',
      summary: 'W sekcji Dostępność możesz powiększyć czcionkę, włączyć wysoki kontrast oraz wsparcie czytnika ekranu.',
      cause: 'Domyślny rozmiar czcionki może być za mały na mniejszym monitorze lub tablecie.',
      stepTitle: 'Dostosuj kontrast i wielkość czcionki',
      stepInstruction: 'Przejdź do Ustawienia → Dostępność lub Wygląd aplikacji i wybierz opcję „Duża” czcionka albo Wysoki kontrast.'
    }
  }
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isoAtDaysAgo(now: Date, daysAgo: number, hourLocal = 17, minute = 15): string {
  const d = new Date(now.getTime() - daysAgo * 86_400_000);
  d.setHours(hourLocal, minute, 0, 0);
  if (d.getTime() > now.getTime()) {
    return new Date(now.getTime() - 120_000).toISOString();
  }
  return d.toISOString();
}

function dateKeyAtDaysAgo(now: Date, daysAgo: number): string {
  const d = new Date(now.getTime() - daysAgo * 86_400_000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function futureDateKey(now: Date, daysAhead: number): string {
  const d = new Date(now.getTime() + daysAhead * 86_400_000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export interface GeneratedJudgeDemoBundle {
  personaKey: JudgePersonaKey;
  personaLabel: string;
  preferredName: string;
  gender: 'male' | 'female';
  profile: UserProfile & { createdAt: string; updatedAt: string };
  memories: UserMemoryItem[];
  accountRecord: Record<string, any>;
}

export function generateJudgeDemoBundle(params: {
  userId: string;
  now?: Date;
  personaIndex?: number;
  forcedName?: string;
  forcedGender?: 'male' | 'female';
}): GeneratedJudgeDemoBundle {
  const now = params.now || new Date();
  const safeUid = params.userId;
  const tplIdx =
    typeof params.personaIndex === 'number' && Number.isFinite(params.personaIndex)
      ? Math.abs(Math.floor(params.personaIndex)) % PERSONA_TEMPLATES.length
      : crypto.randomInt(PERSONA_TEMPLATES.length);
  const template = PERSONA_TEMPLATES[tplIdx];

  const pickedVariant = template.names[crypto.randomInt(template.names.length)];
  const nameChoice: NameVariant =
    params.forcedName && params.forcedGender
      ? { name: params.forcedName, gender: params.forcedGender }
      : pickedVariant;
  const ageChoice = template.ages[crypto.randomInt(template.ages.length)];
  const gradeChoice = template.grades[crypto.randomInt(template.grades.length)];
  const accountAgeDays = 10 + crypto.randomInt(5); // 10–14 days of realistic activity
  const createdAtIso = isoAtDaysAgo(now, accountAgeDays, 10, 20);
  const nowIso = now.toISOString();
  const isFemale = nameChoice.gender === 'female';

  const profile: UserProfile & { createdAt: string; updatedAt: string } = {
    id: safeUid,
    uniqueStudentId: safeUid,
    preferredName: nameChoice.name,
    addressForm: nameChoice.gender,
    gender: nameChoice.gender,
    ageGroup: template.ageGroup,
    age: ageChoice,
    educationLevel: template.educationLevel,
    schoolField: template.schoolField,
    schoolGrade: gradeChoice,
    grade: gradeChoice,
    programSubjects: [...template.programSubjects],
    interestedSubjects: [...template.interestedSubjects],
    mainSubject: template.programSubjects[0],
    additionalSubjects: [...template.interestedSubjects],
    customSubjects: [],
    subjects: Array.from(new Set([...template.programSubjects, ...template.interestedSubjects])),
    leadingSubjects:
      template.interestedSubjects.length > 0
        ? [...template.interestedSubjects]
        : template.programSubjects.slice(0, 2),
    currentLearningPriority: template.priority,
    interests: [...template.interests],
    customInterests: [],
    learningStyles: ['examples', 'step_by_step'],
    currentSkills: template.skills,
    goals: [...template.goals],
    customGoals: [],
    explanationPreference: template.preferences.explanationPreference,
    responseLength: template.preferences.responseLengthValue,
    responseLengthMode: 'manual',
    responseLengthValue: template.preferences.responseLengthValue,
    detailLevel: template.preferences.detailLevelValue,
    detailLevelMode: 'manual',
    analysisDepthMode: 'manual',
    detailLevelValue: template.preferences.detailLevelValue,
    examplesCount: template.preferences.examplesCountValue,
    examplesCountMode: 'manual',
    exampleCountMode: 'manual',
    examplesCountValue: template.preferences.examplesCountValue,
    learningPace: template.preferences.learningPaceValue,
    learningPaceMode: 'manual',
    learningPaceValue: template.preferences.learningPaceValue,
    language: 'pl',
    avatarId: `judge-${template.key}`,
    onboardingCompleted: true,
    isPersonalized: true,
    mayaConfigured: true,
    isGuest: false,
    createdAt: createdAtIso,
    updatedAt: nowIso
  };

  const learningPreferences: PersonalizationPreferences & { updatedAt: string } = {
    preferredName: nameChoice.name,
    addressForm: nameChoice.gender,
    gender: nameChoice.gender,
    language: 'pl',
    educationLevel: template.educationLevel,
    interests: [...template.interests],
    subjects: [...template.programSubjects],
    goals: [...template.goals],
    explanationMethod: template.preferences.explanationPreference,
    responseLength: template.preferences.responseLengthValue,
    responseLengthMode: 'manual',
    responseLengthValue: template.preferences.responseLengthValue,
    detailLevel: template.preferences.detailLevelValue,
    detailLevelMode: 'manual',
    analysisDepthMode: 'manual',
    detailLevelValue: template.preferences.detailLevelValue,
    exampleQuantity: template.preferences.examplesCountValue,
    exampleQuantityMode: 'manual',
    exampleCountMode: 'manual',
    exampleQuantityValue: template.preferences.examplesCountValue,
    exampleFocus: 'practical',
    difficultyLevel:
      template.skills === 'advanced' ? 'advanced' : template.skills === 'beginner' ? 'basic' : 'medium',
    learningPace: template.preferences.learningPaceValue,
    learningPaceMode: 'manual',
    learningPaceValue: template.preferences.learningPaceValue,
    stepByStepPreference: true,
    checkQuestionFrequency: 'frequent',
    autoAdaptation: true,
    updatedAt: nowIso
  };

  // Learning Plans with mathematically exact progressPercent
  const learningPlans: StoredLearningPlan[] = template.plans.map((p, idx) => {
    const completedSteps = Array.from({ length: p.completedStepsCount }, (_, k) => k + 1);
    const progressPercent = Math.round((completedSteps.length / p.milestones.length) * 100);
    return {
      id: `plan-demo-${safeUid}-${idx + 1}`,
      userId: safeUid,
      title: p.title,
      topic: p.topic,
      subject: p.subject,
      scope: p.scope,
      studyPreference: 'Praktyka i krótkie sesje kontrolne',
      targetTimeline: p.timeline,
      diagnosticSummary: p.diagnosticSummary,
      milestones: p.milestones.map((m, mIdx) => ({
        stepNumber: mIdx + 1,
        title: m.title,
        description: m.description,
        estimatedMinutes: m.estimatedMinutes,
        conceptsToMaster: [...m.conceptsToMaster],
        practiceAction: m.practiceAction
      })),
      level: gradeChoice,
      createdAt: isoAtDaysAgo(now, Math.max(2, accountAgeDays - idx * 2 - 1), 16, 0),
      deadlineDate: futureDateKey(now, 18 + idx * 10),
      status: progressPercent >= 100 ? 'completed' : 'active',
      completedSteps,
      progressPercent,
      completedQuizzesCount: idx === 0 ? 1 : 0,
      chatInteractionsCount: idx === 0 ? 2 : 1,
      lastStudiedAt: isoAtDaysAgo(now, idx + 1, 18, 20),
      updatedAt: isoAtDaysAgo(now, idx + 1, 18, 20)
    };
  });

  // Flashcard Categories & Decks (mix of mastered, learning / to-review, and new)
  const flashcardCategories: FlashcardCategory[] = [];
  const flashcardDecks: FlashcardDeck[] = template.decks.map((d, dIdx) => {
    const categoryId = `cat-demo-${template.key}-${dIdx + 1}`;
    const topics = Array.from(new Set(d.cards.map((c) => c.topic)));
    flashcardCategories.push({
      id: categoryId,
      name: d.categoryName,
      topics
    });

    const deckId = `deck-demo-${safeUid}-${dIdx + 1}`;
    const cards: TrackedFlashcardItem[] = d.cards.map((c, cIdx) => {
      const mod = (cIdx + dIdx) % 3;
      const status: TrackedFlashcardItem['status'] =
        mod === 0 ? 'mastered' : mod === 1 ? 'learning' : 'new';
      const reviewCount = status === 'mastered' ? 3 : status === 'learning' ? 2 : 0;
      const wrongCount = status === 'learning' ? 1 : 0;
      const cardCreated = isoAtDaysAgo(now, Math.max(1, accountAgeDays - dIdx - 1), 15, 0);
      return {
        id: `fc-demo-${safeUid}-${dIdx + 1}-${cIdx + 1}`,
        front: c.front,
        back: c.back,
        explanation: c.explanation,
        category: d.categoryName,
        deckId,
        categoryId,
        topic: c.topic,
        source: 'Zestaw demonstracyjny konta',
        status,
        reviewCount,
        wrongCount,
        ...(status !== 'new' ? { lastReviewed: isoAtDaysAgo(now, (cIdx % 4) + 1, 18, 10 + cIdx * 3) } : {}),
        createdAt: cardCreated
      } as TrackedFlashcardItem;
    });

    return {
      id: deckId,
      userId: safeUid,
      title: d.title,
      categoryId,
      source: 'demo_seed',
      cards,
      createdAt: isoAtDaysAgo(now, Math.max(2, accountAgeDays - dIdx - 1), 15, 0),
      updatedAt: isoAtDaysAgo(now, dIdx + 1, 18, 30)
    };
  });

  // Quizzes with exact answer maps & mathematically consistent scores
  const quizzes: QuizItem[] = template.quizzes.map((q, qIdx) => {
    const quizId = `quiz-demo-${safeUid}-${qIdx + 1}`;
    const wrongSet = new Set(q.targetWrongIndices);
    const answers: Record<string, number> = {};
    let correctCount = 0;

    const questions: QuizQuestionItem[] = q.questions.map((qs, idx) => {
      const qId = `${quizId}-q-${idx + 1}`;
      let userAnswerIndex: number | undefined;
      let isCorrect: boolean | undefined;
      if (q.completed) {
        if (wrongSet.has(idx)) {
          userAnswerIndex = (qs.correctIndex + 1) % qs.options.length;
          isCorrect = false;
        } else {
          userAnswerIndex = qs.correctIndex;
          isCorrect = true;
          correctCount += 1;
        }
        answers[qId] = userAnswerIndex;
      }
      return {
        id: qId,
        question: qs.question,
        options: [...qs.options],
        correctIndex: qs.correctIndex,
        explanation: qs.explanation,
        subtopic: qs.subtopic,
        points: 1,
        type: 'single_choice',
        ...(q.completed ? { userAnswerIndex, isCorrect } : {})
      };
    });

    const maxPoints = questions.length;
    const earnedPoints = q.completed ? correctCount : 0;
    const scorePercentage = q.completed ? Math.round((earnedPoints / Math.max(1, maxPoints)) * 100) : 0;
    const score = q.completed ? scorePercentage : 0;
    const createdAt = isoAtDaysAgo(now, Math.max(2, accountAgeDays - qIdx * 2 - 2), 16, 15);
    const completedAt = q.completed ? isoAtDaysAgo(now, Math.max(1, 5 - qIdx * 2), 17, 45) : undefined;

    return {
      id: quizId,
      userId: safeUid,
      title: q.title,
      summary: `Przykładowy zestaw pytań z przedmiotu ${q.subject} (${q.topic}).`,
      subject: q.subject,
      topic: q.topic,
      source: 'topic',
      settings: {
        questionCount: questions.length,
        difficulty: q.difficulty,
        questionType: 'single_choice',
        timeLimitSeconds: 0,
        source: 'topic'
      },
      questions,
      difficulty: q.difficulty,
      timeLimit: 0,
      currentQuestionIndex: q.completed ? questions.length - 1 : 0,
      answers,
      score,
      earnedPoints,
      maxPoints,
      scorePercentage,
      status: q.completed ? 'completed' : 'active',
      createdAt,
      ...(completedAt ? { completedAt } : {}),
      weakConcepts: q.completed
        ? questions.filter((it) => it.isCorrect === false && it.subtopic).map((it) => it.subtopic as string)
        : [],
      strongConcepts: q.completed
        ? questions.filter((it) => it.isCorrect === true && it.subtopic).map((it) => it.subtopic as string)
        : []
    };
  });

  // Learning Goals linked cleanly to persona progress
  const primaryPlanProgress = learningPlans[0]?.progressPercent ?? 45;
  const completedQuizzes = quizzes.filter((q) => q.status === 'completed');
  const avgQuizScore =
    completedQuizzes.length > 0
      ? Math.round(
          completedQuizzes.reduce((acc, q) => acc + (q.scorePercentage || 0), 0) /
            completedQuizzes.length
        )
      : 75;

  const goals: LearningGoal[] = [
    {
      id: `goal-demo-${safeUid}-1`,
      title: template.goals[0] || `Opanowanie działu: ${learningPlans[0]?.topic || template.priority}`,
      targetDate: futureDateKey(now, 21),
      category: 'Egzamin / Sprawdzian',
      subject: template.programSubjects[0],
      description: `Cel spójny z aktywnym planem nauki (${learningPlans[0]?.title || template.priority}).`,
      topics: learningPlans[0]?.milestones.slice(0, 2).map((m) => m.title) || [template.priority],
      progressPercent: primaryPlanProgress,
      completed: false,
      createdAt: createdAtIso,
      updatedAt: isoAtDaysAgo(now, 1, 18, 20),
      source: 'plan',
      priority: 'high',
      colorAccent: 'indigo'
    },
    {
      id: `goal-demo-${safeUid}-2`,
      title: template.goals[1] || `Utrwalenie materiału z ${template.programSubjects[1] || 'przedmiotu'}`,
      targetDate: futureDateKey(now, 14),
      category: 'Powtórki i quizy',
      subject: template.programSubjects[1] || template.programSubjects[0],
      description: 'Regularne rozwiązywanie quizów sprawdzających oraz powtórka trudniejszych fiszek.',
      progressPercent: avgQuizScore,
      completed: false,
      createdAt: isoAtDaysAgo(now, 7, 15, 0),
      updatedAt: isoAtDaysAgo(now, 2, 17, 50),
      source: 'manual',
      priority: 'medium',
      colorAccent: 'emerald'
    },
    {
      id: `goal-demo-${safeUid}-3`,
      title: 'Pierwszy cykl systematycznych powtórek tygodniowych',
      targetDate: dateKeyAtDaysAgo(now, 1),
      category: 'Nawyk nauki',
      subject: template.programSubjects[0],
      description: 'Utrzymanie regularnych krótkich bloków nauki przez cały tydzień.',
      progressPercent: 100,
      completed: true,
      createdAt: createdAtIso,
      updatedAt: isoAtDaysAgo(now, 1, 19, 0),
      source: 'manual',
      priority: 'medium',
      colorAccent: 'purple'
    }
  ];

  // Mistakes & Recurring Difficulties
  const mistakes: UserMistakeItem[] = template.mistakes.map((m, mIdx) => ({
    id: `mistake-demo-${safeUid}-${mIdx + 1}`,
    subject: m.subject,
    topic: m.topic,
    mistakeDescription: m.mistakeDescription,
    correction: m.correction,
    frequency: m.resolved ? 1 : 2 + (mIdx % 2),
    lastOccurred: isoAtDaysAgo(now, mIdx + 2, 17, 40),
    resolved: m.resolved,
    ...(m.resolved
      ? {
          resolvedAt: isoAtDaysAgo(now, 1, 16, 15),
          resolvedReason: 'Rozwiązano poprawnie podczas sesji powtórkowej.'
        }
      : {}),
    source: 'quiz',
    aiDeepAnalysis: {
      whyErrorHappened: m.whyErrorHappened,
      correctThinkingStepByStep: m.correction
    }
  }));

  // Chat AI History & Tutor Maya Historical Sessions
  const chatTs1 = isoAtDaysAgo(now, 3, 17, 10);
  const chatTs2 = isoAtDaysAgo(now, 3, 17, 13);
  const chatTs3 = isoAtDaysAgo(now, 3, 17, 16);
  const chatTs4 = isoAtDaysAgo(now, 3, 17, 18);

  const tutorTs1 = isoAtDaysAgo(now, 2, 18, 0);
  const conversations: Conversation[] = [
    {
      id: `conv-demo-${safeUid}-1`,
      userId: safeUid,
      type: 'chat',
      title: `[Przykład] ${template.chatTopic.title}`,
      createdAt: chatTs1,
      updatedAt: chatTs4,
      detectedSubject: template.chatTopic.subject,
      detectedTopic: template.chatTopic.topic,
      learningContext: 'Konwersacja demonstracyjna wygenerowana dla konta sędziego.',
      metadata: { isDemoSample: true, personaKey: template.key },
      messages: [
        { id: `msg-${safeUid}-c1-1`, sender: 'user', text: template.chatTopic.userQ1, timestamp: chatTs1 },
        { id: `msg-${safeUid}-c1-2`, sender: 'assistant', text: template.chatTopic.assistantA1, timestamp: chatTs2 },
        { id: `msg-${safeUid}-c1-3`, sender: 'user', text: template.chatTopic.userQ2, timestamp: chatTs3 },
        { id: `msg-${safeUid}-c1-4`, sender: 'assistant', text: template.chatTopic.assistantA2, timestamp: chatTs4 }
      ]
    },
    {
      id: `conv-demo-${safeUid}-2`,
      userId: safeUid,
      type: 'chat',
      title: `[Przykład] Plan powtórek — ${template.programSubjects[0]}`,
      createdAt: isoAtDaysAgo(now, 6, 16, 5),
      updatedAt: isoAtDaysAgo(now, 6, 16, 12),
      detectedSubject: template.programSubjects[0],
      detectedTopic: learningPlans[0]?.topic || template.priority,
      metadata: { isDemoSample: true, personaKey: template.key },
      messages: [
        {
          id: `msg-${safeUid}-c2-1`,
          sender: 'user',
          text: `Jak rozplanować naukę z przedmiotu ${template.programSubjects[0]} w tym tygodniu?`,
          timestamp: isoAtDaysAgo(now, 6, 16, 5)
        },
        {
          id: `msg-${safeUid}-c2-2`,
          sender: 'assistant',
          text: `Najlepiej połączyć 20-minutową powtórkę z fiszek (szczególnie kart oznaczonych do powtórki) z krótkim quizem z działu „${learningPlans[0]?.topic || template.priority}” co 2 dni.`,
          timestamp: isoAtDaysAgo(now, 6, 16, 12)
        }
      ]
    },
    {
      id: `tutor-demo-${safeUid}-1`,
      userId: safeUid,
      type: 'tutor',
      title: `[Przykład] Sesja z Tutorem: ${template.tutorSession.title}`,
      createdAt: tutorTs1,
      updatedAt: isoAtDaysAgo(now, 2, 18, 16),
      detectedSubject: template.tutorSession.subject,
      detectedTopic: template.tutorSession.topic,
      metadata: {
        isDemoSample: true,
        subject: template.tutorSession.subject,
        topic: template.tutorSession.topic,
        durationMinutes: 16,
        learningObjective: template.tutorSession.objective,
        summary: template.tutorSession.summary,
        engineLabel: 'Tutor Maya'
      },
      messages: template.tutorSession.messages.map((m, idx) => ({
        id: `msg-${safeUid}-t1-${idx + 1}`,
        sender: m.sender,
        text: m.text,
        timestamp: isoAtDaysAgo(now, 2, 18, idx * 3 + 1)
      }))
    }
  ];

  // Grammatically consistent Polish AI Memories (editable & deletable by judge)
  const formVerb = isFemale ? 'zwraca się w formie żeńskiej' : 'zwraca się w formie męskiej';
  const studentNoun = isFemale ? 'Uczennica' : 'Uczeń';
  const prepVerb = isFemale ? 'przygotowuje się' : 'przygotowuje się';
  const memories: UserMemoryItem[] = [
    {
      id: `mem-demo-${safeUid}-1`,
      category: 'basic_info',
      content: `${studentNoun} ma na imię ${nameChoice.name} (${gradeChoice}, ${template.schoolField}) i ${formVerb}.`,
      createdAt: createdAtIso,
      updatedAt: createdAtIso,
      source: 'user_specified',
      importance: 'high',
      origin: 'profile',
      confirmedByBackend: true
    },
    {
      id: `mem-demo-${safeUid}-2`,
      category: 'goals',
      content: `Główny priorytet: ${prepVerb} do celu „${template.goals[0]}”.`,
      createdAt: isoAtDaysAgo(now, accountAgeDays - 1, 12, 0),
      updatedAt: isoAtDaysAgo(now, accountAgeDays - 1, 12, 0),
      source: 'auto_extracted',
      importance: 'high',
      origin: 'chat',
      confirmedByBackend: true
    },
    {
      id: `mem-demo-${safeUid}-3`,
      category: 'learning_style',
      content:
        template.preferences.explanationPreference === 'simple'
          ? 'Preferuje krótkie, przystępne wyjaśnienia i dużo praktycznych przykładów przed definicjami.'
          : 'Preferuje rozbicie materiału na wyraźne kroki oraz sprawdzenie zrozumienia krótkim pytaniem kontrolnym.',
      createdAt: isoAtDaysAgo(now, 6, 17, 0),
      updatedAt: isoAtDaysAgo(now, 6, 17, 0),
      source: 'auto_extracted',
      importance: 'high',
      origin: 'tutor',
      confirmedByBackend: true
    },
    {
      id: `mem-demo-${safeUid}-4`,
      category: 'difficulty',
      content: `Trudność wymagająca powtórek: ${mistakes[0]?.topic || template.priority} (${mistakes[0]?.mistakeDescription || 'wymaga utrwalenia'}).`,
      createdAt: isoAtDaysAgo(now, 4, 18, 0),
      updatedAt: isoAtDaysAgo(now, 4, 18, 0),
      source: 'auto_extracted',
      importance: 'medium',
      origin: 'chat',
      confirmedByBackend: true
    }
  ];

  // Chronological 7–12 Day Activity Timeline matching exact quiz results, plans & flashcards
  const rawTimeline: Array<{
    type: LearningActivityEvent['type'];
    daysAgo: number;
    hour: number;
    durationMinutes: number;
    subject: string;
    topic: string;
    score?: number;
    source: string;
    details?: Record<string, any>;
  }> = [
    {
      type: 'plan',
      daysAgo: Math.min(accountAgeDays - 1, 9),
      hour: 16,
      durationMinutes: 18,
      subject: learningPlans[0].subject,
      topic: learningPlans[0].milestones[0]?.title || learningPlans[0].topic,
      source: 'learning_plan'
    },
    {
      type: 'flashcard',
      daysAgo: 8,
      hour: 18,
      durationMinutes: 14,
      subject: template.decks[0].categoryName,
      topic: template.decks[0].topicName,
      source: 'flashcards',
      details: { reviewedCards: 7 }
    },
    {
      type: 'chat',
      daysAgo: 6,
      hour: 16,
      durationMinutes: 12,
      subject: template.programSubjects[0],
      topic: learningPlans[0].topic,
      source: 'chat'
    },
    {
      type: 'quiz',
      daysAgo: 5,
      hour: 17,
      durationMinutes: 16,
      subject: quizzes[0].subject,
      topic: quizzes[0].topic,
      score: quizzes[0].scorePercentage,
      source: 'quiz',
      details: { quizId: quizzes[0].id }
    },
    {
      type: 'flashcard',
      daysAgo: 4,
      hour: 18,
      durationMinutes: 15,
      subject: template.decks[1]?.categoryName || template.decks[0].categoryName,
      topic: template.decks[1]?.topicName || template.decks[0].topicName,
      source: 'flashcards',
      details: { reviewedCards: 6 }
    },
    {
      type: 'chat',
      daysAgo: 3,
      hour: 17,
      durationMinutes: 14,
      subject: template.chatTopic.subject,
      topic: template.chatTopic.topic,
      source: 'chat'
    }
  ];

  if (quizzes[1] && quizzes[1].status === 'completed') {
    rawTimeline.push({
      type: 'quiz',
      daysAgo: 3,
      hour: 18,
      durationMinutes: 15,
      subject: quizzes[1].subject,
      topic: quizzes[1].topic,
      score: quizzes[1].scorePercentage,
      source: 'quiz',
      details: { quizId: quizzes[1].id }
    });
  }

  rawTimeline.push(
    {
      type: 'tutor',
      daysAgo: 0,
      hour: Math.max(8, now.getHours() - 3),
      durationMinutes: 16,
      subject: template.tutorSession.subject,
      topic: template.tutorSession.topic,
      source: 'tutor',
      details: { linkedTutorSessionId: `tutor-demo-${safeUid}-1` }
    },
    {
      type: 'plan',
      daysAgo: 1,
      hour: 18,
      durationMinutes: 20,
      subject: learningPlans[0].subject,
      topic: learningPlans[0].milestones[1]?.title || learningPlans[0].topic,
      source: 'learning_plan'
    },
    {
      type: 'flashcard',
      daysAgo: 0,
      hour: Math.max(8, now.getHours() - 1),
      durationMinutes: 10,
      subject: template.decks[0].categoryName,
      topic: template.decks[0].topicName,
      source: 'flashcards',
      details: { reviewedCards: 5 }
    }
  );

  // Sort strictly chronologically oldest -> newest
  const statisticsEvents: LearningActivityEvent[] = rawTimeline
    .map((ev, idx) => {
      const ts = isoAtDaysAgo(now, ev.daysAgo, ev.hour, 10 + ((idx * 7) % 35));
      return {
        id: `stat-demo-${safeUid}-${idx + 1}`,
        type: ev.type,
        timestamp: ts,
        durationMinutes: ev.durationMinutes,
        durationSeconds: ev.durationMinutes * 60,
        subject: ev.subject,
        topic: ev.topic,
        ...(typeof ev.score === 'number' ? { score: ev.score } : {}),
        source: ev.source,
        ...(ev.details?.linkedTutorSessionId
          ? { linkedTutorSessionId: ev.details.linkedTutorSessionId }
          : {}),
        ...(ev.details ? { details: ev.details } : {})
      };
    })
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  // Derive progress totals directly from the seeded collections & events
  const totalVerifiedSeconds = statisticsEvents.reduce(
    (sum, ev) => sum + (ev.durationSeconds || ev.durationMinutes * 60),
    0
  );
  const quizzesCorrectAnswers = completedQuizzes.reduce((sum, q) => sum + (q.earnedPoints || 0), 0);
  const flashcardsReviewed = flashcardDecks.reduce(
    (sum, deck) => sum + deck.cards.reduce((s, card) => s + (card.reviewCount || 0), 0),
    0
  );
  const unresolvedMistakes = mistakes.filter((m) => !m.resolved).length;
  const totalXp = 180 + statisticsEvents.length * 25 + completedQuizzes.length * 40;
  const derivedLevel = Math.max(1, Math.floor(totalXp / 150) + 1);

  const progress: UserProgress = {
    xp: totalXp,
    level: derivedLevel,
    streakDays: 4,
    lastActiveDate: dateKeyAtDaysAgo(now, 0),
    completedSessions: statisticsEvents.length,
    quizzesTaken: completedQuizzes.length,
    quizzesCorrectAnswers,
    flashcardsReviewed,
    knownMistakesCount: unresolvedMistakes
  };

  const helpId = `help-demo-${safeUid}-1`;
  const helpHistory = [
    {
      id: helpId,
      assistanceId: helpId,
      timestamp: isoAtDaysAgo(now, 4, 16, 30),
      query: template.helpExample.query,
      category: template.helpExample.category,
      completed: true,
      guide: {
        id: helpId,
        assistanceId: helpId,
        userId: safeUid,
        title: template.helpExample.title,
        category: template.helpExample.category,
        description: template.helpExample.description,
        simplifiedExplanation: template.helpExample.description,
        guideType: 'educational',
        estimatedMinutes: 10,
        steps: template.helpExample.steps.map((s, sIdx) => ({
          stepNumber: sIdx + 1,
          title: s.title,
          instructions: s.instructions,
          instruction: s.instructions,
          verificationCheck: s.verificationCheck,
          isCompleted: true
        })),
        completedSteps: template.helpExample.steps.map((_, idx) => idx + 1),
        skippedSteps: [],
        createdAt: isoAtDaysAgo(now, 4, 16, 30)
      }
    }
  ];

  const supportId = `support-demo-${safeUid}-1`;
  const supportTs = isoAtDaysAgo(now, 5, 19, 10);
  const supportRecords = [
    {
      id: supportId,
      title: template.supportExample.shortTitle,
      timestamp: supportTs,
      createdAt: supportTs,
      updatedAt: supportTs,
      query: template.supportExample.query,
      status: 'resolved',
      completed: true,
      diagnosis: {
        id: supportId,
        createdAt: supportTs,
        updatedAt: supportTs,
        shortTitle: template.supportExample.shortTitle,
        status: 'resolved',
        query: template.supportExample.query,
        category: template.supportExample.category,
        disclaimer: 'Przykładowy raport diagnostyczny wygenerowany dla konta sędziego.',
        summaryOfProblem: template.supportExample.summary,
        possibleCauses: [
          {
            hypothesisId: 'hyp-demo-1',
            cause: template.supportExample.cause,
            likelihood: 'wysokie',
            description: template.supportExample.summary,
            confidencePercent: 90
          }
        ],
        safeSteps: [
          {
            stepId: 'step-demo-1',
            hypothesisId: 'hyp-demo-1',
            stepNumber: 1,
            status: 'completed',
            title: template.supportExample.stepTitle,
            action: template.supportExample.stepInstruction
          }
        ],
        howToVerify: 'Zweryfikowano poprawność działania funkcji po zastosowaniu kroku.',
        preventionTips: ['Zapisuj ustawienia po zmianie preferencji w module Ustawienia.'],
        savedAt: supportTs
      }
    }
  ];

  const activity = statisticsEvents.map((ev) => ({
    id: ev.id,
    type:
      ev.type === 'quiz'
        ? 'QUIZ_COMPLETED'
        : ev.type === 'flashcard'
        ? 'FLASHCARD_SESSION_COMPLETED'
        : ev.type === 'tutor'
        ? 'TUTOR_SESSION_COMPLETED'
        : ev.type === 'chat'
        ? 'CHAT_SESSION_COMPLETED'
        : 'LEARNING_MATERIAL_VIEWED',
    timestamp: ev.timestamp,
    durationMinutes: ev.durationMinutes,
    durationSeconds: ev.durationSeconds,
    subject: ev.subject,
    topic: ev.topic,
    ...(typeof ev.score === 'number' ? { score: ev.score } : {}),
    source: ev.source === 'learning_plan' ? 'learning' : ev.source,
    ...(ev.linkedTutorSessionId ? { linkedTutorSessionId: ev.linkedTutorSessionId } : {}),
    ...(ev.details ? { details: ev.details } : {})
  }));

  const accountRecord: Record<string, any> = {
    uniqueStudentId: safeUid,
    createdAt: createdAtIso,
    updatedAt: nowIso,
    lastSyncedAt: nowIso,
    isJudgeDemo: true,
    accountRole: 'judge',
    profile,
    conversations,
    flashcardCategories,
    flashcards: flashcardDecks,
    quizzes,
    learningPlans,
    goals,
    progress,
    mistakes,
    memories,
    memorySettings: {
      enabled: true,
      autoSaveEnabled: true
    },
    learningPreferences,
    customSubjects: [],
    difficulty: {},
    statisticsEvents,
    activity,
    helpHistory,
    supportRecords,
    notifications: [],
    serverVerifiedStats: {
      verifiedEventsCount: statisticsEvents.length,
      totalVerifiedSeconds,
      plansCount: learningPlans.length,
      verifiedAt: nowIso
    }
  };

  return {
    personaKey: template.key,
    personaLabel: template.label,
    preferredName: nameChoice.name,
    gender: nameChoice.gender,
    profile,
    memories,
    accountRecord
  };
}
