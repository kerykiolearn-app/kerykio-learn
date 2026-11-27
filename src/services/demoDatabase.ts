import { StepByStepGuide, TechDiagnosis, LearningTopic } from '../types';

export const DEMO_GUIDES: StepByStepGuide[] = [
  {
    id: 'wifi-phone',
    title: 'Połączenie telefonu z siecią Wi-Fi',
    category: 'telefon',
    description: 'Instrukcja krok po kroku jak bez trudu połączyć smartfon (Android lub iPhone) z domową siecią bezprzewodową.',
    simplifiedExplanation: 'Wi-Fi to bezprzewodowy internet w Twoim domu. Połączenie telefonu z Wi-Fi pozwala korzystać z internetu bez zużywania pakietu danych komórkowych.',
    steps: [
      {
        stepNumber: 1,
        title: 'Otwórz Ustawienia w telefonie',
        instructions: 'Odblokuj telefon. Znajdź na ekranie ikonę koła zębatego z napisem „Ustawienia” lub przesuń palcem od góry ekranu w dół i kliknij małe koło zębate w rogu.',
        troubleshootingTip: 'Jeśli nie widzisz ikony, użyj wyszukiwarki aplikacji na telefonie i wpisz słowo „Ustawienia”.',
        visualHint: '⚙️ Ikona koła zębatego'
      },
      {
        stepNumber: 2,
        title: 'Wejdź w zakładkę „Wi-Fi” lub „Sieć i internet”',
        instructions: 'Kliknij pierwszą lub drugą pozycję na liście — zazwyczaj nazywa się „Wi-Fi”, „Sieć i internet” lub „Połączenia”.',
        troubleshootingTip: 'Upewnij się, że przełącznik przy napisie Wi-Fi jest włączony (powinien mieć niebieski lub zielony kolor).',
        visualHint: '📶 Symbol falującego zasięgu'
      },
      {
        stepNumber: 3,
        title: 'Wybierz nazwę swojej sieci domowej',
        instructions: 'Na liście pojawią się dostępne sieci w okolicy. Kliknij nazwę swojego routera domowego (często jest napisana na naklejce od spodu routera).',
        troubleshootingTip: 'Jeśli nie widzisz swojej sieci, podejdź bliżej routera i kliknij przycisk „Skanuj” lub wyłącz i włącz ponownie Wi-Fi w telefonie.',
        visualHint: '📋 Lista sieci'
      },
      {
        stepNumber: 4,
        title: 'Wpisz hasło i kliknij „Połącz”',
        instructions: 'Wpisz hasło do sieci Wi-Fi. Zwróć szczególną uwagę na duże i małe litery oraz cyfry (znajdziesz je na routerze pod hasłem „WPA Key” lub „Wi-Fi Password”). Zaznacz opcję „Pokaż hasło”, aby sprawdzić czy nie ma literówki.',
        troubleshootingTip: 'Litera „O” i cyfra „0” lub małe „l” i duże „I” bywają mylone. Sprawdź dokładnie znaki.',
        visualHint: '🔑 Pole wprowadzania hasła'
      },
      {
        stepNumber: 5,
        title: 'Sprawdź czy internet działa',
        instructions: 'Gdy pod nazwą sieci pojawi się napis „Połączono”, a na samej górze ekranu obok zegarka pojawi się ikonka fal Wi-Fi — jesteś połączony! Otwórz przeglądarkę, aby sprawdzić czy strona się ładuje.',
        troubleshootingTip: 'Jeśli pojawi się komunikat „Połączono, brak internetu”, zrestartuj router domowy odłączając go z gniazdka na 15 sekund.',
        visualHint: '✅ Komunikat: Połączono'
      }
    ]
  },
  {
    id: 'pendrive-transfer',
    title: 'Kopiowanie zdjęć z komputera na pendrive',
    category: 'komputer',
    description: 'Bezpieczny przewodnik jak skopiować ważne pliki i zdjęcia na pamięć USB.',
    simplifiedExplanation: 'Pendrive to mały przenośny dysk. Kopiowanie na niego plików tworzy ich kopię zapasową, którą możesz zabrać ze sobą.',
    steps: [
      {
        stepNumber: 1,
        title: 'Włóż pendrive do portu USB komputera',
        instructions: 'Wsuń pendrive do prostokątnego gniazda USB w komputerze lub laptopie. Usłyszysz krótki dźwięk systemowy powiadamiający o podłączeniu.',
        troubleshootingTip: 'Wtyk USB pasuje tylko w jedną stronę. Jeśli stawia opór, nie wciskaj na siłę — odwróć go o 180 stopni.',
        visualHint: '🔌 Port USB'
      },
      {
        stepNumber: 2,
        title: 'Zaznacz pliki do skopiowania',
        instructions: 'Otwórz folder ze zdjęciami. Kliknij wybrane zdjęcie prawym przyciskiem myszy (lub zaznacz kilka plików trzymając wciśnięty klawisz Ctrl) i wybierz z menu „Kopiuj”.',
        troubleshootingTip: 'Możesz też użyć wygodnego skrótu klawiszowego: Ctrl + C na klawiaturze.',
        visualHint: '🖱️ Prawy przycisk myszy -> Kopiuj'
      },
      {
        stepNumber: 3,
        title: 'Otwórz pendrive w „Ten komputer”',
        instructions: 'Otwórz ikonę „Ten komputer” lub żółtą teczkę (Eksplorator plików). W lewym menu znajdź „Dysk wymienny” lub nazwę Twojego pendrive’a i kliknij go dwukrotnie.',
        troubleshootingTip: 'Zazwyczaj pendrive oznaczony jest literą np. (D:), (E:) lub (F:).',
        visualHint: '📁 Eksplorator plików'
      },
      {
        stepNumber: 4,
        title: 'Wklej pliki i poczekaj na zakończenie',
        instructions: 'Kliknij prawym przyciskiem myszy w pustym białym miejscu w oknie pendrive’a i wybierz „Wklej” (lub skrót Ctrl + V). Zobaczysz pasek postępu kopiowania.',
        troubleshootingTip: 'Nie wyciągaj pendrive’a w trakcie kopiowania, aby nie uszkodzić plików.',
        visualHint: '⏳ Pasek postępu kopiowania'
      },
      {
        stepNumber: 5,
        title: 'Bezpiecznie odłącz pendrive',
        instructions: 'Przed fizycznym wyciągnięciem pendrive’a kliknij w prawym dolnym rogu ekranu (obok zegara) małą ikonkę pendrive’a i wybierz „Wysuń”. Gdy pojawi się napis „Sprzęt może być bezpiecznie usunięty”, wyjmij go.',
        troubleshootingTip: 'Bezpieczne usuwanie zapobiega utracie danych, które mogły jeszcze być zapisywane w pamięci podręcznej.',
        visualHint: '🛡️ Bezpieczne usuwanie sprzętu'
      }
    ]
  }
];

export const DEMO_DIAGNOSES: TechDiagnosis[] = [
  {
    id: 'dns-error',
    query: 'Brak internetu i komunikat „Nie można połączyć się z serwerem DNS”',
    category: 'internet',
    disclaimer: 'To jest analiza diagnostyczna oparta na najczęstszych przyczynach. Przed podjęciem zaawansowanych działań wykonaj podstawowe bezpieczne kroki.',
    possibleCauses: [
      {
        cause: 'Zawieszona pamięć podręczna routera lub modemu dostawcy',
        likelihood: 'wysokie',
        description: 'Router mógł utracić synchronizację z serwerami DNS Twojego operatora (np. Orange, Play, UPC).'
      },
      {
        cause: 'Niepoprawna lub zablokowana konfiguracja DNS w systemie Windows',
        likelihood: 'srednie',
        description: 'Uszkodzona pamięć podręczna DNS w komputerze lub błędne reguły zapory sieciowej.'
      },
      {
        cause: 'Tymczasowa awaria po stronie dostawcy internetu (ISP)',
        likelihood: 'niskie',
        description: 'Ogólne prace techniczne lub awaria łącza światłowodowego/kablowego w Twojej okolicy.'
      }
    ],
    safeSteps: [
      {
        stepNumber: 1,
        action: 'Restart routera domowego: Odłącz kabel zasilający routera z gniazdka, odczekaj 30 sekund i podłącz ponownie.',
        safetyNote: 'W 100% bezpieczne. Nie usuwa Twoich haseł ani konfiguracji.'
      },
      {
        stepNumber: 2,
        action: 'Wyczyszczenie pamięci podręcznej DNS w Windows: Wciśnij Win + R, wpisz cmd, naciśnij Enter i wpisz polecenie: ipconfig /flushdns',
        safetyNote: 'Całkowicie bezpieczne polecenie systemowe odświeżające lokalne adresy.'
      },
      {
        stepNumber: 3,
        action: 'Sprawdź, czy inne urządzenia w domu (np. telefon po Wi-Fi) otwierają strony.',
        safetyNote: 'Pozwala błyskawicznie ustalić, czy problem leży w komputerze, czy w całym domu.'
      }
    ],
    howToVerify: 'Otwórz wiersz poleceń i wpisz `ping 8.8.8.8`. Jeśli pakiety dochodzą bez strat, połączenie fizyczne działa i problem dotyczył wyłącznie translacji nazw DNS.',
    preventionTips: [
      'Możesz w karcie sieciowej ustawić niezawodne publiczne adresy DNS, np. Cloudflare (1.1.1.1) lub Google (8.8.8.8).',
      'Unikaj agresywnych programów do „przyspieszania internetu”, które często modyfikują plik hosts.'
    ]
  },
  {
    id: 'access-denied',
    query: 'Komunikat „Odmowa dostępu / Brak uprawnień do pliku lub folderu”',
    category: 'komputer',
    disclaimer: 'Diagnoza bezpieczeństwa uprawnień NTFS w systemie Windows.',
    possibleCauses: [
      {
        cause: 'Program wymaga uprawnień administratora do modyfikacji pliku systemowego',
        likelihood: 'wysokie',
        description: 'Katalogi takie jak Program Files lub Windows są chronione mechanizmem UAC.'
      },
      {
        cause: 'Plik jest aktualnie zablokowany i używany przez inny działający proces',
        likelihood: 'srednie',
        description: 'Na przykład program antywirusowy, edytor tekstu lub proces w tle trzyma otwarty uchwyt (lock) do pliku.'
      },
      {
        cause: 'Plik pochodzi z innego konta użytkownika lub dysku zewnętrznego',
        likelihood: 'niskie',
        description: 'Różnice w identyfikatorach SID właściciela pliku w tabeli ACL.'
      }
    ],
    safeSteps: [
      {
        stepNumber: 1,
        action: 'Uruchom program z uprawnieniami administratora: kliknij prawym przyciskiem myszy na skrót programu i wybierz „Uruchom jako administrator”.',
        safetyNote: 'Stosuj tylko dla znanych, zaufanych programów.'
      },
      {
        stepNumber: 2,
        action: 'Sprawdź w Menedżerze Zadań (Ctrl + Shift + Esc), czy plik nie jest otwarty w innym programie i zamknij ten proces.',
        safetyNote: 'Bezpieczne dla standardowych programów użytkowych.'
      },
      {
        stepNumber: 3,
        action: 'Zrestartuj komputer — zwalnia to wszystkie zablokowane uchwyty plików.',
        safetyNote: 'Najprostsza i w 100% bezpieczna metoda.'
      }
    ],
    howToVerify: 'Spróbuj ponownie otworzyć lub zmienić nazwę pliku po wykonaniu restartu lub uruchomieniu z prawami administratora.',
    preventionTips: [
      'Zapisuj własne pliki i projekty w folderze użytkownika (Dokumenty, Pobrane, Pulpit), a nie bezpośrednio na dysku C:\\ ani w folderach systemowych.'
    ]
  }
];

export const DEMO_TOPICS: LearningTopic[] = [
  {
    id: 'dijkstra',
    title: 'Algorytm Dijkstry – Jak znaleźć najkrótszą drogę?',
    subject: 'Informatyka i Algorytmy',
    simpleExplanation: 'Wyobraź sobie, że stoisz w Warszawie i chcesz dojechać do Białegostoku, sprawdzając na mapie odcinki dróg i czas przejazdu. Algorytm Dijkstry działa jak superinteligentny GPS: w każdym kroku wybiera najbliższe miasto, do którego jeszcze nie dotarł, i sprawdza, czy przejazd przez to miasto nie skróci drogi do pozostałych miast.',
    detailedExplanation: 'Algorytm Dijkstry służy do wyznaczania najkrótszych ścieżek z jednego wierzchołka źródłowego do wszystkich pozostałych w grafie z nieujemnymi wagami krawędzi. Działa w sposób zachłanny (greedy): utrzymuje zbiór wierzchołków o ustalonej ostatecznej odległości oraz kolejkę priorytetową (min-heap) pozostałych kandydatów. W każdym kroku pobiera wierzchołek u o minimalnej odległości i dokonuje relaksacji wszystkich wychodzących krawędzi (u, v): jeśli dist[u] + waga(u,v) < dist[v], to dist[v] zostaje zaktualizowany. Złożoność z kopcem binarnym wynosi O((V + E) log V).',
    realWorldExamples: [
      'Nawigacja Google Maps i wyznaczanie optymalnej trasy omijającej korki.',
      'Protokoły routingu w internecie (np. protokół OSPF kierujący pakiety danych światłowodami).',
      'Logistyka kurierska i planowanie tras dostaw paczek.'
    ],
    comprehensionQuestions: [
      {
        question: 'Dlaczego algorytm Dijkstry wymaga, aby wagi krawędzi były nieujemne (>= 0)?',
        options: [
          'Ponieważ komputery nie potrafią dodawać liczb ujemnych.',
          'Ponieważ zakłada zachłannie, że raz wyznaczona minimalna odległość już nie ulegnie zmniejszeniu.',
          'Ponieważ graf z ujemnymi wagami nie jest grafem.',
          'Ponieważ kopiec priorytetowy przyjmuje tylko liczby dodatnie.'
        ],
        correctIndex: 1,
        hint: 'Pomyśl: jeśli raz uznamy miasto za odwiedzone, a potem nagle pojawi się krawędź z ujemną wagą, to wcześniejsza pewność runie!',
        explanation: 'Dokładnie tak! Podejście zachłanne w Dijkstrze opiera się na założeniu, że dodanie kolejnej krawędzi nie zmniejszy sumarycznego dystansu. W przypadku wag ujemnych należy zastosować algorytm Bellmana-Forda.'
      }
    ],
    interactiveExercise: {
      prompt: 'Wyobraź sobie graf 3 miast: A -> B kosztuje 5, B -> C kosztuje 2, a bezpośrednia droga A -> C kosztuje 8. Jaką trasę wybierze algorytm i dlaczego?',
      exerciseType: 'practice',
      solutionGuide: 'Algorytm wybierze trasę A -> B -> C o łącznym koszcie 7 (5+2), ponieważ 7 < 8. Choć droga prowadzi przez 2 odcinki zamiast 1, łączna suma wag jest mniejsza.'
    }
  },
  {
    id: 'ai-basics',
    title: 'Jak naprawdę działa Sztuczna Inteligencja?',
    subject: 'Sztuczna Inteligencja',
    simpleExplanation: 'Sztuczna inteligencja nie jest magicznym umysłem zamkniętym w komputerze. To program, który uczy się rozpoznawać wzorce na podstawie milionów przykładów. Tak jak dziecko uczy się rozpoznawać kota oglądając setki zdjęć kotów (zwracając uwagę na uszy, wąsy, ogon), tak sieć neuronowa uczy się matematycznych powiązań między cechami obrazu lub słowami w zdaniu.',
    detailedExplanation: 'Nowoczesne AI (w tym duże modele językowe LLM) opiera się na głębokich sieciach neuronowych i architekturze Transformer. Model nie „wie” w ludzkim sensie, lecz szacuje rozkłady prawdopodobieństwa. Dla danego ciągu słów model oblicza prawdopodobieństwo pojawienia się kolejnego słowa (tokenu), korzystając z mechanizmu atencji (Self-Attention), który waży znaczenie poszczególnych słów w kontekście całej wypowiedzi.',
    realWorldExamples: [
      'Filtry antyspamowe w poczcie e-mail rozpoznające podejrzane wiadomości.',
      'Asystenci głosowi i tłumacze języków obcych w czasie rzeczywistym.',
      'Systemy medyczne wspomagające lekarzy w wykrywaniu zmian na zdjęciach rentgenowskich.'
    ],
    comprehensionQuestions: [
      {
        question: 'Czym jest tzw. „halucynacja” w modelu językowym AI?',
        options: [
          'Wirus atakujący serwery modelu.',
          'Sytuacja, gdy model z pełnym przekonaniem generuje nieprawdziwą odpowiedź.',
          'Przegrzanie procesora karty graficznej.',
          'Awaria zasilania w centrum danych.'
        ],
        correctIndex: 1,
        hint: 'Pomyśl o modelu jako o generatorze prawdopodobnych słów — czasem potrafi zmyślić nazwisko lub fakt, który brzmi wiarygodnie.',
        explanation: 'Brawo! Halucynacja to generowanie zmyślonych faktów wynikające z probabilistycznej natury modelu językowego. Dlatego zawsze warto weryfikować kluczowe informacje.'
      }
    ],
    interactiveExercise: {
      prompt: 'Zastanów się: dlaczego model AI może lepiej przetłumaczyć zdanie z kontekstem niż słowo po słowie ze słownika?',
      exerciseType: 'reflection',
      solutionGuide: 'Ponieważ wiele słów ma różne znaczenia (np. zamek, koło). Mechanizm atencji pozwala modelowi sprawdzić słowa sąsiadujące i dobrać właściwe znaczenie.'
    }
  }
];
