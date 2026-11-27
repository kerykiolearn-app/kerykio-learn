import type { CommonProblemItem, CommonProblemsResponse } from '../types/index.ts';

export type TechLibraryCategoryId =
  | 'all'
  | 'hardware'
  | 'windows_os'
  | 'mobile'
  | 'apps'
  | 'browsers'
  | 'internet'
  | 'wifi_network'
  | 'accounts_auth'
  | 'cloud_sync'
  | 'storage_perf'
  | 'printers_peripherals'
  | 'error_codes'
  | 'programming'
  | 'other_practical';

export type TechIconName =
  | 'Laptop'
  | 'Smartphone'
  | 'Cpu'
  | 'HardDrive'
  | 'Wifi'
  | 'Globe'
  | 'Cloud'
  | 'Shield'
  | 'Lock'
  | 'Printer'
  | 'Terminal'
  | 'Code2'
  | 'Layers'
  | 'Wrench'
  | 'AlertTriangle'
  | 'AppWindow'
  | 'Monitor';

export interface ErrorLibraryCategory {
  id: Exclude<TechLibraryCategoryId, 'all'>;
  label: string;
  shortLabel: string;
  description: string;
  iconName: TechIconName;
}

export interface ErrorLibraryEntry {
  id: string;
  category: Exclude<TechLibraryCategoryId, 'all'>;
  categoryLabel: string;
  title: string;
  symptoms: string[];
  whereItOccurs: string;
  shortExplanation: string;
  errorCode?: string;
  suggestedQuery: string;
  iconName: TechIconName;
  isCuratedCommon?: boolean;
  curatedOrder?: number;
  keywords: string[];
}

export const ERROR_LIBRARY_CATEGORIES: ErrorLibraryCategory[] = [
  {
    id: 'hardware',
    label: 'Komputer i sprzęt',
    shortLabel: 'Sprzęt',
    description: 'Przegrzewanie, brak obrazu, zasilanie, wentylatory i awarie fizyczne',
    iconName: 'Cpu'
  },
  {
    id: 'windows_os',
    label: 'Windows i system operacyjny',
    shortLabel: 'System OS',
    description: 'Aktualizacje, BSOD, brak dźwięku, uprawnienia i błędy systemowe',
    iconName: 'Monitor'
  },
  {
    id: 'mobile',
    label: 'Smartfony i urządzenia mobilne',
    shortLabel: 'Smartfony',
    description: 'Android i iOS: bateria, powiadomienia, aparat, aplikacje mobilne',
    iconName: 'Smartphone'
  },
  {
    id: 'apps',
    label: 'Aplikacje i oprogramowanie',
    shortLabel: 'Aplikacje',
    description: 'Zawieszanie się programów, brakujące biblioteki i błędy uruchamiania',
    iconName: 'AppWindow'
  },
  {
    id: 'browsers',
    label: 'Przeglądarki i strony WWW',
    shortLabel: 'Przeglądarki',
    description: 'Nieładujące się witryny, certyfikaty SSL, pamięć podręczna i rozszerzenia',
    iconName: 'Globe'
  },
  {
    id: 'internet',
    label: 'Internet i łączność',
    shortLabel: 'Internet',
    description: 'Zrywanie połączeń, problemy z DNS, wolny transfer i brak dostępu do stron',
    iconName: 'Globe'
  },
  {
    id: 'wifi_network',
    label: 'Wi-Fi i sieć lokalna',
    shortLabel: 'Wi-Fi',
    description: 'Brak internetu mimo połączenia z Wi-Fi, słaby sygnał, router i Bluetooth',
    iconName: 'Wifi'
  },
  {
    id: 'accounts_auth',
    label: 'Konta, logowanie i dostęp',
    shortLabel: 'Konta i 2FA',
    description: 'Błędy logowania, kody 2FA, zablokowane konto i uprawnienia dostępu',
    iconName: 'Lock'
  },
  {
    id: 'cloud_sync',
    label: 'Chmura i synchronizacja',
    shortLabel: 'Chmura',
    description: 'OneDrive, Google Drive, iCloud: zatrzymana synchronizacja i konflikty plików',
    iconName: 'Cloud'
  },
  {
    id: 'storage_perf',
    label: 'Pamięć, dyski i wydajność',
    shortLabel: 'Dyski i RAM',
    description: 'Pełny dysk C, 100% użycia dysku/RAM, wolna praca komputera i nośniki USB',
    iconName: 'HardDrive'
  },
  {
    id: 'printers_peripherals',
    label: 'Drukarki i peryferia',
    shortLabel: 'Drukarki / USB',
    description: 'Drukarka offline, kolejka wydruku, klawiatura, mysz i urządzenia zewnętrzne',
    iconName: 'Printer'
  },
  {
    id: 'error_codes',
    label: 'Częste kody błędów',
    shortLabel: 'Kody błędów',
    description: 'Rozpoznawalne kody systemowe i sieciowe (0x80070005, ERR_*, HTTP 403/502)',
    iconName: 'AlertTriangle'
  },
  {
    id: 'programming',
    label: 'Programowanie i narzędzia',
    shortLabel: 'Programowanie',
    description: 'Zajęte porty, konflikty Git/npm i brakujące pakiety środowisk',
    iconName: 'Code2'
  },
  {
    id: 'other_practical',
    label: 'Inne problemy praktyczne',
    shortLabel: 'Inne',
    description: 'Wideokonferencje, kamera/mikrofon, układ klawiatury i odzyskiwanie plików',
    iconName: 'Wrench'
  }
];

export const ERROR_LIBRARY_ENTRIES: ErrorLibraryEntry[] = [
  // 1. PAMIĘĆ, DYSKI I WYDAJNOŚĆ
  {
    id: 'storage-disk-c-full',
    category: 'storage_perf',
    categoryLabel: 'Pamięć, dyski i wydajność',
    title: 'Brak miejsca na dysku C: mimo usunięcia plików',
    symptoms: [
      'Czerwony pasek zajętości dysku C: w Eksploratorze',
      'Komunikat o braku wolnego miejsca przy instalacji lub zapisie',
      'Usunięcie plików z Pulpitu i Pobranych prawie nie zwalnia pamięci'
    ],
    whereItOccurs: 'Windows 10 / 11 • Dysk systemowy C:',
    shortExplanation: 'Miejsce często zajmują ukryte pliki tymczasowe aktualizacji, kosz, bufor hibernacji (hiberfil.sys) lub stare punkty przywracania systemu.',
    suggestedQuery: 'System Windows zgłasza krytyczny brak wolnego miejsca na partycji systemowej C:, mimo że usunięto duże pliki z Pulpitu i Pobranych. Wyjaśnij bezpieczne sposoby oczyszczenia pamięci systemowej.',
    iconName: 'HardDrive',
    isCuratedCommon: true,
    curatedOrder: 1,
    keywords: ['brak miejsca', 'dysk c', 'zapełniony dysk', 'pełny dysk', 'hiberfil', 'temp', 'cleanmgr', 'mało miejsca']
  },
  {
    id: 'storage-100-percent-usage',
    category: 'storage_perf',
    categoryLabel: 'Pamięć, dyski i wydajność',
    title: '100% zużycia dysku lub pamięci RAM i bardzo wolne działanie',
    symptoms: [
      'System zawiesza się na kilka sekund przy prostych kliknięciach',
      'Wentylator pracuje głośno mimo małej liczby otwartych programów',
      'Menedżer zadań pokazuje 99–100% użycia Dysku lub Pamięci'
    ],
    whereItOccurs: 'Windows / macOS • Menedżer zadań / Monitor aktywności',
    shortExplanation: 'Wysokie obciążenie powodują zazwyczaj usługi indeksowania w tle, aktualizacje, zbyt wiele kart w przeglądarce lub kończące się miejsce na plik stronicowania.',
    suggestedQuery: 'Komputer działa bardzo wolno, zacina się, a w Menedżerze zadań zużycie dysku lub pamięci RAM wynosi stale 95–100% nawet bez ciężkich programów.',
    iconName: 'Cpu',
    isCuratedCommon: true,
    curatedOrder: 7,
    keywords: ['100% dysku', 'zużycie ram', 'wolno działa', 'muli', 'zacina się', 'menedżer zadań', 'wysokie użycie']
  },

  // 2. WI-FI I SIEĆ LOKALNA
  {
    id: 'wifi-connected-no-internet',
    category: 'wifi_network',
    categoryLabel: 'Wi-Fi i sieć lokalna',
    title: 'Połączono z Wi-Fi, ale „Brak dostępu do Internetu”',
    symptoms: [
      'Ikona Wi-Fi z wykrzyknikiem lub informacja „Połączono, brak internetu”',
      'Strony internetowe i komunikatory nie otwierają się na laptopie/telefonie',
      'Inne urządzenia w domu mogą działać normalnie lub również mieć przerwę'
    ],
    whereItOccurs: 'Windows / macOS / Android / iOS • Ustawienia Wi-Fi i router',
    shortExplanation: 'Urządzenie utrzymuje łączność radiową z routerem, ale nie otrzymuje poprawnego adresu IP z DHCP, serwer DNS nie odpowiada lub modem stracił połączenie z dostawcą.',
    suggestedQuery: 'Urządzenie łączy się z siecią Wi-Fi, ale wyświetla status „Połączono, brak internetu” lub „Brak dostępu do internetu” i żadna strona się nie wczytuje.',
    iconName: 'Wifi',
    isCuratedCommon: true,
    curatedOrder: 2,
    keywords: ['wi-fi', 'wifi', 'brak internetu', 'połączono brak dostępu', 'router', 'dhcp']
  },
  {
    id: 'wifi-drops-after-sleep',
    category: 'wifi_network',
    categoryLabel: 'Wi-Fi i sieć lokalna',
    title: 'Wi-Fi rozłącza się samo lub nie działa po wybudzeniu laptopa',
    symptoms: [
      'Po zamknięciu i otwarciu pokrywy laptopa lista sieci Wi-Fi jest pusta',
      'Połączenie zrywa się co kilkanaście minut podczas nauki lub rozmowy',
      'Pomaga dopiero pełny restart komputera'
    ],
    whereItOccurs: 'Laptop (Windows / macOS) • Karta sieciowa bezprzewodowa',
    shortExplanation: 'Systemowe zarządzanie energią potrafi wyłączać kartę Wi-Fi w stanie uśpienia, a przestarzały sterownik nie wybudza jej poprawnie.',
    suggestedQuery: 'W laptopie połączenie Wi-Fi regularnie się rozłącza albo całkowicie znika po wybudzeniu komputera ze stanu uśpienia, wymagając ponownego uruchomienia.',
    iconName: 'Wifi',
    keywords: ['rozłącza wifi', 'po uśpieniu', 'znika wifi', 'karta sieciowa', 'zrywa połączenie']
  },

  // 3. INTERNET I ŁĄCZNOŚĆ
  {
    id: 'internet-dns-nxdomain',
    category: 'internet',
    categoryLabel: 'Internet i łączność',
    title: 'Nie można znaleźć adresu IP serwera (DNS_PROBE_FINISHED_NXDOMAIN)',
    symptoms: [
      'Część stron działa, ale inne zwracają błąd nazwy domeny',
      'Komunikat „Nie można odnaleźć adresu IP serwera” w przeglądarce',
      'Błąd pojawia się także przy poprawnie wpisanym adresie'
    ],
    whereItOccurs: 'Przeglądarka WWW / System operacyjny • Usługa DNS',
    shortExplanation: 'Pamięć podręczna DNS w systemie lub routerze zawiera nieaktualny wpis albo domyślny serwer DNS dostawcy ma chwilową awarię tłumaczenia adresów.',
    errorCode: 'DNS_PROBE_FINISHED_NXDOMAIN',
    suggestedQuery: 'Przeglądarka zwraca błąd DNS_PROBE_FINISHED_NXDOMAIN lub komunikat „Nie można odnaleźć adresu IP serwera” przy otwieraniu strony internetowej.',
    iconName: 'Globe',
    isCuratedCommon: true,
    curatedOrder: 6,
    keywords: ['dns', 'nxdomain', 'adresu ip serwera', 'nie można odnaleźć', 'internet']
  },
  {
    id: 'internet-slow-unstable',
    category: 'internet',
    categoryLabel: 'Internet i łączność',
    title: 'Bardzo wolny internet, buforowanie wideo i wysoki ping',
    symptoms: [
      'Filmy w przeglądarce zacinają się na najniższej jakości',
      'Pobieranie plików trwa wielokrotnie dłużej niż powinno',
      'Rozmowy głosowe i lekcje online przerywają z dużym opóźnieniem'
    ],
    whereItOccurs: 'Sieć domowa / Uczelniana • Przeglądarka / Aplikacje sieciowe',
    shortExplanation: 'Przyczyną mogą być aktualizacje w tle, zakłócenia na paśmie Wi-Fi 2.4 GHz, włączony VPN/proxy albo przeciążenie routera wieloma urządzeniami.',
    suggestedQuery: 'Połączenie z internetem stało się wyjątkowo wolne i niestabilne, strony długo się ładują, a wideorozmowy zacinają się mimo opłaconej szybkiej taryfy.',
    iconName: 'Globe',
    keywords: ['wolny internet', 'wysoki ping', 'zacina internet', 'buforuje', 'prędkość']
  },

  // 4. WINDOWS I SYSTEM OPERACYJNY
  {
    id: 'win-sound-missing',
    category: 'windows_os',
    categoryLabel: 'Windows i system operacyjny',
    title: 'Brak dźwięku w laptopie lub słuchawkach po aktualizacji',
    symptoms: [
      'Czerwony krzyżyk przy ikonie głośnika na pasku zadań',
      'Komunikat „Brak zainstalowanego urządzenia wyjściowego audio”',
      'Dźwięk działa w systemie, ale nie przełącza się na słuchawki'
    ],
    whereItOccurs: 'Windows 10 / 11 • Ustawienia dźwięku / Pasek zadań',
    shortExplanation: 'Aktualizacje systemu często zmieniają domyślne urządzenie wyjściowe (np. na monitor HDMI) lub tymczasowo zatrzymują usługę Windows Audio i sterownik.',
    suggestedQuery: 'Brak dźwięku w głośnikach lub słuchawkach po aktualizacji systemu Windows — ikona głośności pokazuje błąd lub komunikat o braku urządzenia wyjściowego audio.',
    iconName: 'Monitor',
    isCuratedCommon: true,
    curatedOrder: 5,
    keywords: ['brak dźwięku', 'audio', 'głośniki', 'słuchawki', 'głośnik krzyżyk', 'dźwięk']
  },
  {
    id: 'win-update-loop',
    category: 'windows_os',
    categoryLabel: 'Windows i system operacyjny',
    title: 'Aktualizacja Windows zatrzymuje się lub wycofuje zmiany po restarcie',
    symptoms: [
      'Pobieranie/instalacja zatrzymuje się na określonym procencie (np. 0%, 49%, 99%)',
      'Komunikat „Nie można ukończyć aktualizacji, wycofywanie zmian”',
      'System powtarza próbę instalacji przy każdym wyłączeniu komputera'
    ],
    whereItOccurs: 'Windows Update • Ekran zamykania / Ustawienia systemu',
    shortExplanation: 'Najczęściej zawodzi uszkodzona pamięć podręczna folderu SoftwareDistribution, brak wolnego miejsca na partycji C: lub konflikt ze starszym sterownikiem.',
    errorCode: '0x800f0922 / 0x80070002',
    suggestedQuery: 'Aktualizacja Windows Update utknęła lub kończy się komunikatem „Nie można ukończyć aktualizacji, wycofywanie zmian” przy każdym restarcie.',
    iconName: 'Monitor',
    keywords: ['windows update', 'aktualizacja', 'wycofywanie zmian', '0x800f0922', '0x80070002', 'zatrzymała']
  },

  // 5. KOMPUTER I SPRZĘT
  {
    id: 'hw-overheating-shutdown',
    category: 'hardware',
    categoryLabel: 'Komputer i sprzęt',
    title: 'Laptop silnie się nagrzewa, hałasuje lub nagle się wyłącza',
    symptoms: [
      'Obudowa pod spodem i przy klawiaturze jest bardzo gorąca',
      'Wentylatory pracują na maksymalnych obrotach przy lekkiej pracy',
      'Komputer wyłącza się nagle bez żadnego niebieskiego ekranu'
    ],
    whereItOccurs: 'Laptop / Komputer stacjonarny • Układ chłodzenia / Zasilanie',
    shortExplanation: 'Kurz w radiatorze, zaschnięta pasta termoprzewodząca lub zablokowane otwory wentylacyjne na miękkim podłożu powodują przekroczenie progu bezpieczeństwa termicznego.',
    suggestedQuery: 'Laptop bardzo mocno się grzeje, wentylator głośno szumi, a przy większym obciążeniu komputer samoczynnie i nagle się wyłącza.',
    iconName: 'Cpu',
    isCuratedCommon: true,
    curatedOrder: 9,
    keywords: ['przegrzewa', 'gorący laptop', 'wyłącza się', 'wentylator', 'hałasuje', 'chłodzenie']
  },
  {
    id: 'hw-black-screen-power',
    category: 'hardware',
    categoryLabel: 'Komputer i sprzęt',
    title: 'Komputer uruchamia się (diody/wentylatory świecą), ale ekran jest czarny',
    symptoms: [
      'Słychać pracę wentylatorów i świecą kontrolki zasilania',
      'Monitor wyświetla „Brak sygnału” albo ekran laptopa pozostaje czarny',
      'Brak logo startowego systemu lub brak reakcji obrazu po wybudzeniu'
    ],
    whereItOccurs: 'Komputer stacjonarny / Laptop • Karta graficzna / Monitor / RAM',
    shortExplanation: 'Problem może dotyczyć poluzowanego kabla HDMI/DisplayPort, wybranego złego źródła wejścia monitora, zawieszonego stanu uśpienia sterownika grafiki lub modułu RAM.',
    suggestedQuery: 'Po włączeniu komputera kontrolki się świecą i słychać wiatraki, ale ekran pozostaje całkowicie czarny lub monitor wyświetla „Brak sygnału”.',
    iconName: 'Laptop',
    keywords: ['czarny ekran', 'brak sygnału', 'nie ma obrazu', 'monitor nie działa', 'nie wstaje ekran']
  },

  // 6. SMARTFONY I URZĄDZENIA MOBILNE
  {
    id: 'mob-battery-drain',
    category: 'mobile',
    categoryLabel: 'Smartfony i urządzenia mobilne',
    title: 'Bateria telefonu rozładowuje się błyskawicznie i telefon się grzeje',
    symptoms: [
      'Poziom baterii spada o kilkadziesiąt procent w ciągu godziny bez intensywnego użycia',
      'Tył telefonu jest zauważalnie ciepły nawet w kieszeni',
      'W statystykach baterii widać jedną aplikację zużywającą energię w tle'
    ],
    whereItOccurs: 'Android / iPhone (iOS) • Ustawienia baterii / Aplikacje w tle',
    shortExplanation: 'Zacięta synchronizacja w tle, słaby zasięg sieci komórkowej wymuszający pełną moc modemu lub niekontrolowane uprawnienia lokalizacji drenować mogą baterię bardzo szybko.',
    suggestedQuery: 'Smartfon rozładowuje się znacznie szybciej niż zwykle i robi się ciepły, nawet gdy leży nieużywany z wyłączonym ekranem.',
    iconName: 'Smartphone',
    isCuratedCommon: true,
    curatedOrder: 4,
    keywords: ['bateria telefonu', 'szybko rozładowuje', 'grzeje się telefon', 'android bateria', 'iphone bateria']
  },
  {
    id: 'mob-storage-or-notifications',
    category: 'mobile',
    categoryLabel: 'Smartfony i urządzenia mobilne',
    title: 'Brak powiadomień na czas lub aplikacje mobilne wyłączają się same',
    symptoms: [
      'Wiadomości z komunikatorów przychodzą dopiero po otwarciu aplikacji',
      'Aplikacja zamyka się chwilę po uruchomieniu z błędem',
      'Pamięć telefonu zbliża się do zapełnienia mimo niewielu zdjęć'
    ],
    whereItOccurs: 'Android / iOS • Oszczędzanie baterii / Pamięć podręczna aplikacji',
    shortExplanation: 'Agresywne tryby oszczędzania energii usypiają powiadomienia push, a przeladowana pamięć podręczna aplikacji lub brak wolnego miejsca powoduje niestabilność.',
    suggestedQuery: 'Na smartfonie nie przychodzą powiadomienia dopóki nie otworzę aplikacji, a niektóre programy same się zamykają lub zgłaszają brak pamięci.',
    iconName: 'Smartphone',
    keywords: ['brak powiadomień', 'zamyka się aplikacja', 'pamięć telefonu', 'oszczędzanie baterii', 'smartfon']
  },

  // 7. APLIKACJE I OPROGRAMOWANIE
  {
    id: 'apps-not-responding',
    category: 'apps',
    categoryLabel: 'Aplikacje i oprogramowanie',
    title: 'Aplikacja „Nie odpowiada”, zamyka się lub nie chce się uruchomić',
    symptoms: [
      'Okno programu staje się mleczne/blade z komunikatem „Brak odpowiedzi”',
      'Po kliknięciu ikony program nie otwiera żadnego okna lub znika od razu',
      'Problem dotyczy jednego programu (np. Office, edytora wideo, gry)'
    ],
    whereItOccurs: 'Windows / macOS • Programy użytkowe',
    shortExplanation: 'Często winny jest uszkodzony plik konfiguracji lokalnej, konflikt z nakładką innego programu lub zablokowany proces poprzedniej instancji aplikacji w tle.',
    suggestedQuery: 'Program zawiesza się zaraz po uruchomieniu z komunikatem „Brak odpowiedzi” lub w ogóle nie otwiera okna po kliknięciu ikony.',
    iconName: 'AppWindow',
    isCuratedCommon: true,
    curatedOrder: 10,
    keywords: ['program nie odpowiada', 'nie uruchamia się', 'zawiesza aplikacja', 'crash', 'brak odpowiedzi']
  },
  {
    id: 'apps-missing-dll',
    category: 'apps',
    categoryLabel: 'Aplikacje i oprogramowanie',
    title: 'Błąd uruchamiania programu: brak pliku .dll (np. VCRUNTIME140.dll)',
    symptoms: [
      'Okienko błędu: „Nie można kontynuować wykonywania kodu, ponieważ nie znaleziono obiektu VCRUNTIME140.dll / MSVCP140.dll”',
      'Komunikat sugeruje ponowną instalację programu',
      'Występuje zaraz po instalacji nowej aplikacji lub gry'
    ],
    whereItOccurs: 'Windows • Biblioteki uruchomieniowe Microsoft Visual C++',
    shortExplanation: 'W systemie brakuje wymaganego pakietu środowiskowego Microsoft Visual C++ Redistributable — nie wolno pobierać pojedynczych plików .dll z przypadkowych stron.',
    errorCode: 'VCRUNTIME140.dll / MSVCP140.dll',
    suggestedQuery: 'Podczas uruchamiania programu wyskakuje błąd braku pliku VCRUNTIME140.dll lub MSVCP140.dll w systemie Windows. Jak naprawić to bezpiecznie bez pobierania losowych plików DLL?',
    iconName: 'AppWindow',
    keywords: ['dll', 'vcruntime140', 'msvcp140', 'nie znaleziono obiektu', 'visual c++']
  },

  // 8. PRZEGLĄDARKI I STRONY WWW
  {
    id: 'browser-ssl-cert-error',
    category: 'browsers',
    categoryLabel: 'Przeglądarki i strony WWW',
    title: 'Ostrzeżenie „Połączenie nie jest prywatne” (błąd certyfikatu SSL)',
    symptoms: [
      'Czerwony lub ostrzegawczy ekran w Chrome/Edge/Firefox przed wejściem na znaną stronę',
      'Kod błędu NET::ERR_CERT_DATE_INVALID lub NET::ERR_CERT_COMMON_NAME_INVALID',
      'Często pojawia się równolegle na wielu bezpiecznych witrynach HTTPS'
    ],
    whereItOccurs: 'Przeglądarka WWW (Chrome, Edge, Firefox, Safari)',
    shortExplanation: 'Najczęściej przyczyną jest rozregulowana data i godzina w komputerze, ekran logowania publicznego Wi-Fi (Captive Portal) albo funkcja skanowania HTTPS w antywirusie.',
    errorCode: 'NET::ERR_CERT_DATE_INVALID / ERR_CERT_COMMON_NAME_INVALID',
    suggestedQuery: 'Przeglądarka wyświetla ostrzeżenie „Połączenie nie jest prywatne” z kodem NET::ERR_CERT_DATE_INVALID lub NET::ERR_CERT_COMMON_NAME_INVALID na zwykłych stronach HTTPS.',
    iconName: 'Shield',
    isCuratedCommon: true,
    curatedOrder: 3,
    keywords: ['ssl', 'połączenie nie jest prywatne', 'certyfikat', 'err_cert', 'https']
  },
  {
    id: 'browser-connection-timeout',
    category: 'browsers',
    categoryLabel: 'Przeglądarki i strony WWW',
    title: '„Ta witryna jest nieosiągalna” (ERR_CONNECTION_TIMED_OUT / REFUSED)',
    symptoms: [
      'Strona długo kręci kółkiem i kończy komunikatem przekroczenia limitu czasu',
      'Komunikat ERR_CONNECTION_REFUSED lub ERR_CONNECTION_TIMED_OUT',
      'W trybie incognito albo na danych mobilnych strona może działać inaczej'
    ],
    whereItOccurs: 'Przeglądarka WWW • Połączenie ze stroną lub lokalnym portem',
    shortExplanation: 'Serwer nie odpowiada, blokuje połączenie zaporą/rozszerzeniem VPN albo przeglądarka próbuje połączyć się ze starymi ciasteczkami i pamięcią cache.',
    errorCode: 'ERR_CONNECTION_TIMED_OUT / ERR_CONNECTION_REFUSED',
    suggestedQuery: 'W przeglądarce pojawia się błąd „Ta witryna jest nieosiągalna” (ERR_CONNECTION_TIMED_OUT lub ERR_CONNECTION_REFUSED), mimo że inne strony otwierają się normalnie.',
    iconName: 'Globe',
    keywords: ['witryna jest nieosiągalna', 'err_connection_timed_out', 'err_connection_refused', 'przekroczono limit czasu']
  },

  // 9. KONTA, LOGOWANIE I DOSTĘP
  {
    id: 'auth-login-loop-cookies',
    category: 'accounts_auth',
    categoryLabel: 'Konta, logowanie i dostęp',
    title: 'Pętla logowania — po wpisaniu poprawnego hasła strona znów wylogowuje',
    symptoms: [
      'Logowanie kończy się sukcesem, ale po odświeżeniu wraca ekran logowania',
      'W trybie prywatnym / incognito logowanie działa poprawnie',
      'Dzieje się tak często na platformach uczelnianych (USOS, Teams, poczta)'
    ],
    whereItOccurs: 'Przeglądarka WWW / Konta Microsoft / Google / USOS',
    shortExplanation: 'Uszkodzone lub przestarzałe pliki cookie dla danej domeny albo blokada plików cookies stron trzecich przez rozszerzenia prywatności blokują zapis sesji.',
    suggestedQuery: 'Nie mogę zalogować się na konto — po wpisaniu poprawnego hasła strona natychmiast cofa mnie z powrotem do ekranu logowania lub zgłasza wygaśnięcie sesji.',
    iconName: 'Lock',
    isCuratedCommon: true,
    curatedOrder: 8,
    keywords: ['pętla logowania', 'wylogowuje', 'nie mogę się zalogować', 'cookies', 'sesja wygasła', 'usos', 'teams']
  },
  {
    id: 'auth-2fa-mfa-issue',
    category: 'accounts_auth',
    categoryLabel: 'Konta, logowanie i dostęp',
    title: 'Kod weryfikacji dwuetapowej (2FA) nie działa lub nie dochodzi SMS/aplikacja',
    symptoms: [
      'Aplikacja uwierzytelniająca podaje kod, ale serwis odrzuca go jako nieprawidłowy',
      'Brak powiadomień push w Microsoft Authenticator / Google Authenticator',
      'Zmiana telefonu odcięła dostęp do kodów jednorazowych'
    ],
    whereItOccurs: 'Smartfon i logowanie na konta (Microsoft, Google, bank, uczelnia)',
    shortExplanation: 'Jednorazowe kody TOTP zależą co do sekundy od synchronizacji zegara w smartfonie — drobne przesunięcie czasu unieważnia wszystkie kody.',
    suggestedQuery: 'Kody z aplikacji uwierzytelniającej 2FA są odrzucane jako błędne albo po zmianie telefonu nie otrzymuję powiadomień weryfikacyjnych do konta.',
    iconName: 'Lock',
    keywords: ['2fa', 'authenticator', 'kod weryfikacyjny', 'dwuetapowe', 'logowanie', 'sms nie dochodzi']
  },

  // 10. CHMURA I SYNCHRONIZACJA
  {
    id: 'cloud-onedrive-gdrive-stuck',
    category: 'cloud_sync',
    categoryLabel: 'Chmura i synchronizacja',
    title: 'OneDrive lub Google Drive nie synchronizuje plików i utknął na „Przetwarzaniu”',
    symptoms: [
      'Ikona chmury kręci się stale bez wysłania nowych plików',
      'Pliki zapisane na komputerze nie są widoczne na telefonie ani w przeglądarce',
      'Pojawiają się powielone pliki z dopiskiem nazwy komputera (konflikt wersji)'
    ],
    whereItOccurs: 'OneDrive / Google Drive / iCloud Drive • Zasobnik systemowy',
    shortExplanation: 'Synchronizację najczęściej wstrzymuje zablokowany otwarty plik, niedozwolone znaki lub za długa ścieżka folderów, albo zapełniona przestrzeń dyskowa w chmurze.',
    suggestedQuery: 'Aplikacja chmurowa OneDrive / Google Drive zatrzymała synchronizację plików lub tworzy konflikty kopii i nie wysyła zmian z komputera.',
    iconName: 'Cloud',
    keywords: ['onedrive', 'google drive', 'icloud', 'synchronizacja', 'chmura', 'nie synchronizuje']
  },
  {
    id: 'cloud-quota-full-bounced-mail',
    category: 'cloud_sync',
    categoryLabel: 'Chmura i synchronizacja',
    title: 'Brak miejsca w chmurze Google / OneDrive i wstrzymana kopia zapasowa',
    symptoms: [
      'Alert „Pamięć jest pełna — wkrótce nie będzie można odbierać wiadomości”',
      'Nowe zdjęcia z telefonu nie zapisują się w kopii zapasowej',
      'Usunięcie plików nie zwalnia miejsca od razu z powodu Kosza w chmurze'
    ],
    whereItOccurs: 'Konto Google (Gmail + Zdjęcia + Dysk) / OneDrive / iCloud',
    shortExplanation: 'Przestrzeń konta jest współdzielona z Koszem w chmurze — usunięte pliki zajmują miejsce dopóki Kosz nie zostanie opróżniony.',
    suggestedQuery: 'Konto chmurowe Google Drive / Gmail lub OneDrive wyświetla brak wolnej przestrzeni i blokuje kopię zapasową lub odbieranie poczty, mimo usunięcia części dużych plików.',
    iconName: 'Cloud',
    keywords: ['miejsce w chmurze', 'pamięć google', 'gmail pełny', 'dysk google pełny', 'kosz w chmurze']
  },

  // 11. DRUKARKI I PERYFERIA
  {
    id: 'periph-printer-offline-spooler',
    category: 'printers_peripherals',
    categoryLabel: 'Drukarki i peryferia',
    title: 'Drukarka ma status „Offline” lub dokument zablokował kolejkę wydruku',
    symptoms: [
      'Drukarka jest włączona i ma papier, ale system pokazuje stan „Offline”',
      'Wysłany dokument wisi ze statusem „Usuwanie...” lub „Drukowanie” i nie da się go anulować',
      'Po zmianie hasła Wi-Fi drukarka sieciowa przestała odpowiadać'
    ],
    whereItOccurs: 'Windows / macOS • Bufor wydruku (Spooler) / Drukarka Wi-Fi/USB',
    shortExplanation: 'Zacięty dokument w usłudze Bufora wydruku blokuje całą kolejkę albo router przydzielił drukarce inny adres IP niż zapisany w porcie systemu.',
    suggestedQuery: 'Drukarka pokazuje status „Offline” albo dokument utknął w kolejce drukowania (Spooler) i nie można go usunąć ani wydrukować kolejnych plików.',
    iconName: 'Printer',
    isCuratedCommon: true,
    curatedOrder: 11,
    keywords: ['drukarka', 'offline', 'kolejka wydruku', 'spooler', 'nie drukuje']
  },
  {
    id: 'periph-bluetooth-disconnect',
    category: 'printers_peripherals',
    categoryLabel: 'Drukarki i peryferia',
    title: 'Słuchawki lub mysz Bluetooth nie łączą się albo przerywają dźwięk',
    symptoms: [
      'Urządzenie wyświetla „Sparowano”, ale po kliknięciu Połącz nic się nie dzieje',
      'Dźwięk z mikrofonu i słuchawek Bluetooth brzmi jak z telefonu (tryb Hands-Free)',
      'Połączenie przerywa się w odległości ponad 1 metra od laptopa'
    ],
    whereItOccurs: 'Laptop / Telefon • Ustawienia Bluetooth i dźwięku',
    shortExplanation: 'Jednoczesne sparowanie z kilkoma urządzeniami, przestarzały profil parowania lub automatyczne przełączenie na tryb zestawu głośnomówiącego (AG Audio) pogarsza jakość lub blokuje połączenie.',
    suggestedQuery: 'Słuchawki lub mysz Bluetooth nie chcą połączyć się z komputerem mimo wcześniejszego sparowania, albo dźwięk w słuchawkach przerywa i ma bardzo niską jakość.',
    iconName: 'Wifi',
    keywords: ['bluetooth', 'słuchawki bezprzewodowe', 'mysz bluetooth', 'sparowano', 'nie łączy bluetooth']
  },

  // 12. CZĘSTE KODY BŁĘDÓW
  {
    id: 'code-0x80070005-access-denied',
    category: 'error_codes',
    categoryLabel: 'Częste kody błędów',
    title: 'Błąd 0x80070005 (E_ACCESSDENIED — Odmowa dostępu)',
    symptoms: [
      'Instalator, Microsoft Store lub aktualizacja przerywa pracę z kodem 0x80070005',
      'Komunikat wspomina o braku wymaganych uprawnień',
      'Występuje przy zapisie konfiguracji lub instalacji sterowników'
    ],
    whereItOccurs: 'Windows 10 / 11 • Windows Update, Microsoft Store, instalatory',
    shortExplanation: 'Program lub usługa systemowa nie otrzymała wymaganych uprawnień administratora albo dostęp do pliku/klucza blokuje ochrona antywirusowa.',
    errorCode: '0x80070005',
    suggestedQuery: 'System Windows lub aplikacja zwraca kod błędu 0x80070005 (Odmowa dostępu) podczas instalacji programu lub wykonywania aktualizacji.',
    iconName: 'AlertTriangle',
    isCuratedCommon: true,
    curatedOrder: 12,
    keywords: ['0x80070005', 'access denied', 'odmowa dostępu', 'e_accessdenied']
  },
  {
    id: 'code-bsod-critical-process',
    category: 'error_codes',
    categoryLabel: 'Częste kody błędów',
    title: 'Niebieski ekran BSOD (CRITICAL_PROCESS_DIED / IRQL_NOT_LESS)',
    symptoms: [
      'Nagłe przerwanie pracy i niebieski ekran z komunikatem „Komputer napotkał problem”',
      'Kod zatrzymania CRITICAL_PROCESS_DIED, MEMORY_MANAGEMENT lub IRQL_NOT_LESS_OR_EQUAL',
      'Problem wraca podczas grania, ładowania ciężkich plików lub przy starcie'
    ],
    whereItOccurs: 'Windows • Jądro systemu, sterowniki, pamięć RAM / dysk SSD',
    shortExplanation: 'Krytyczny proces systemowy lub sterownik sprzętu napotkał niedozwoloną operację pamięci; najczęstsze przyczyny to sterowniki karty graficznej, błędy na dysku lub niestabilny RAM.',
    errorCode: 'CRITICAL_PROCESS_DIED / IRQL_NOT_LESS_OR_EQUAL',
    suggestedQuery: 'Komputer z systemem Windows wyświetla niebieski ekran (BSOD) i uruchamia się ponownie z kodem błędu CRITICAL_PROCESS_DIED lub IRQL_NOT_LESS_OR_EQUAL.',
    iconName: 'AlertTriangle',
    keywords: ['bsod', 'niebieski ekran', 'critical_process_died', 'irql_not_less', 'kmode_exception']
  },

  // 13. PROGRAMOWANIE I NARZĘDZIA (zrównoważona sekcja, dokładnie 2 wpisy jak w pozostałych kategoriach)
  {
    id: 'code-eaddrinuse-port',
    category: 'programming',
    categoryLabel: 'Programowanie i narzędzia',
    title: 'Port jest już zajęty (Error: listen EADDRINUSE)',
    symptoms: [
      'Serwer deweloperski (Vite, Node, Python, Docker) nie startuje',
      'Terminal pokazuje błąd EADDRINUSE: address already in use :::3000 lub 5173',
      'Poprzednia sesja terminala została zamknięta bez zatrzymania procesu'
    ],
    whereItOccurs: 'Terminal / Środowisko lokalne • Porty TCP/IP',
    shortExplanation: 'Poprzedni proces nadal nasłuchuje w tle na tym samym porcie sieciowym, uniemożliwiając uruchomienie nowej instancji.',
    errorCode: 'EADDRINUSE',
    suggestedQuery: 'Podczas uruchamiania serwera lokalnego (npm run dev / node / flask) pojawia się błąd „Error: listen EADDRINUSE: address already in use” na porcie 3000 lub 5173.',
    iconName: 'Terminal',
    keywords: ['eaddrinuse', 'port zajęty', 'already in use', '3000', '5173']
  },
  {
    id: 'code-python-module-not-found',
    category: 'programming',
    categoryLabel: 'Programowanie i narzędzia',
    title: 'Python: ModuleNotFoundError pomimo zainstalowania pakietu',
    symptoms: [
      'Skrypt zwraca „ModuleNotFoundError: No module named ...”',
      'Polecenie pip install wykonało się poprawnie chwilę wcześniej w terminalu'
    ],
    whereItOccurs: 'Python / VS Code / Terminal • Środowiska wirtualne (venv)',
    shortExplanation: 'Polecenie pip zainstalowało pakiet w innym interpreterze Pythona (np. globalnym) niż ten, z którego korzysta edytor lub aktywne środowisko venv.',
    errorCode: 'ModuleNotFoundError',
    suggestedQuery: 'Skrypt Pythona zgłasza błąd „ModuleNotFoundError” pomimo wcześniejszego wykonania pip install tego pakietu.',
    iconName: 'Code2',
    keywords: ['modulenotfounderror', 'python', 'pip', 'venv', 'no module named']
  },

  // 14. INNE PROBLEMY PRAKTYCZNE
  {
    id: 'other-video-call-cam-mic',
    category: 'other_practical',
    categoryLabel: 'Inne problemy praktyczne',
    title: 'Kamera lub mikrofon nie działają podczas lekcji online / wideorozmowy',
    symptoms: [
      'Rozmówcy Cię nie słyszą lub obraz z kamery jest czarny w Teams/Zoom/Meet',
      'Przeglądarka nie pytała o zgodę albo w ustawieniach wybrane jest złe urządzenie',
      'Kamera ma fizyczną zasłonkę lub skrót klawiszowy wyciszenia'
    ],
    whereItOccurs: 'Teams / Google Meet / Zoom / Ustawienia prywatności systemu',
    shortExplanation: 'Dostęp do kamery/mikrofonu bywa zablokowany na trzech poziomach: fizyczny przycisk Fn/zasłonka, prywatność w systemie Windows/macOS oraz uprawnienia strony w przeglądarce.',
    suggestedQuery: 'Kamera lub mikrofon nie działają podczas rozmowy wideo w przeglądarce, Microsoft Teams lub Zoom, mimo że urządzenie jest wbudowane w laptop.',
    iconName: 'Wrench',
    keywords: ['kamera', 'mikrofon', 'teams', 'zoom', 'meet', 'nie słychać mnie', 'nie widać kamery']
  },
  {
    id: 'other-keyboard-z-y-shortcuts',
    category: 'other_practical',
    categoryLabel: 'Inne problemy praktyczne',
    title: 'Zamienione litery Z i Y na klawiaturze lub brak polskich znaków',
    symptoms: [
      'Zamiast polskich znaków po wpisaniu pojawiają się dziwne znaki lub Z zamiast Y',
      'Stało się to nagle podczas pisania (przypadkowy skrót klawiszowy)'
    ],
    whereItOccurs: 'Windows • Pasek języka / Klawiatura',
    shortExplanation: 'Przypadkowe wciśnięcie skrótu Win+Spacja lub Ctrl+Shift przełączyło układ z „Polski (programisty)” na „Polski (214)” albo angielski.',
    suggestedQuery: 'Na klawiaturze nagle zamieniły się litery Z i Y lub przestały działać polskie znaki z prawym klawiszem Alt.',
    iconName: 'Wrench',
    keywords: ['z i y', 'polskie znaki', 'klawiatura', 'alt', 'układ klawiatury']
  }
];

/**
 * Zwraca listę wyselekcjonowanych najczęstszych tematów bazowych (używana gdy brak zagregowanych sygnałów
 * lub jako uzupełnienie rankingu bez zmyślania statystyk trendów).
 */
export function getCuratedCommonEntries(): ErrorLibraryEntry[] {
  return ERROR_LIBRARY_ENTRIES
    .filter((entry) => entry.isCuratedCommon)
    .sort((a, b) => (a.curatedOrder ?? 999) - (b.curatedOrder ?? 999));
}

/**
 * Buduje uczciwą odpowiedź z wyselekcjonowanymi tematami bazowymi (offline / brak sygnałów).
 * Zero zmyślonych liczb wyszukiwań i brak fałszywych trendów.
 */
export function buildCuratedCommonProblemsResponse(
  isFallbackOffline = false,
  cacheTtlSeconds = 300
): CommonProblemsResponse {
  const items: CommonProblemItem[] = getCuratedCommonEntries().map((entry) => ({
    id: entry.id,
    category: entry.category,
    categoryLabel: entry.categoryLabel,
    title: entry.title,
    shortExplanation: entry.shortExplanation,
    symptoms: entry.symptoms,
    whereItOccurs: entry.whereItOccurs,
    errorCode: entry.errorCode,
    suggestedQuery: entry.suggestedQuery,
    iconName: entry.iconName,
    sourceType: 'curated',
    signalCount: 0,
    recentCount: 0,
    trendStatus: 'none'
  }));

  return {
    aggregationMode: 'curated_baseline',
    totalSignalsAnalyzed: 0,
    lastAggregatedAt: new Date().toISOString(),
    cacheTtlSeconds,
    topCategories: [],
    items,
    isFallbackOffline
  };
}

/**
 * Bezpieczna klasyfikacja zgłoszenia do zanonimizowanej taksonomii (topicId + categoryId).
 * Nie przechowuje surowej treści zapytania ani żadnych danych użytkownika.
 */
export function classifyQueryToSafeTaxonomy(queryText: string): { topicId?: string; categoryId: string } {
  const normalized = (queryText || '').toLowerCase().trim();
  if (!normalized) {
    return { categoryId: 'other_practical' };
  }

  let bestEntry: ErrorLibraryEntry | null = null;
  let bestScore = 0;

  for (const entry of ERROR_LIBRARY_ENTRIES) {
    let score = 0;
    if (entry.errorCode) {
      const codes = entry.errorCode.split('/').map((c) => c.trim().toLowerCase()).filter(Boolean);
      for (const code of codes) {
        if (code.length >= 3 && normalized.includes(code)) {
          score += 5;
        }
      }
    }
    for (const kw of entry.keywords) {
      if (normalized.includes(kw.toLowerCase())) {
        score += 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  if (bestEntry && bestScore >= 2) {
    return {
      topicId: bestEntry.id,
      categoryId: bestEntry.category
    };
  }

  // Fallback klasyfikacji wyłącznie na poziomie kategorii taksonomii
  if (/wifi|wi-fi|router|siec|sieć|bluetooth/i.test(normalized)) return { categoryId: 'wifi_network' };
  if (/internet|dns|strona|łącze|ping/i.test(normalized)) return { categoryId: 'internet' };
  if (/chrome|edge|firefox|safari|przeglądarka|ssl|cors/i.test(normalized)) return { categoryId: 'browsers' };
  if (/telefon|smartfon|android|iphone|ios|bateria/i.test(normalized)) return { categoryId: 'mobile' };
  if (/drukark|spooler|mysz|klawiatur|kamera|mikrofon/i.test(normalized)) return { categoryId: 'printers_peripherals' };
  if (/dysk|pamięć|ram|usb|pendrive|wolno/i.test(normalized)) return { categoryId: 'storage_perf' };
  if (/logowanie|hasło|konto|2fa|authenticator/i.test(normalized)) return { categoryId: 'accounts_auth' };
  if (/onedrive|google drive|icloud|chmura|synchroniz/i.test(normalized)) return { categoryId: 'cloud_sync' };
  if (/windows|bsod|dźwięk|aktualizacj|update/i.test(normalized)) return { categoryId: 'windows_os' };
  if (/0x|err_|http\s*[45]\d\d/i.test(normalized)) return { categoryId: 'error_codes' };
  if (/npm|git|python|port|docker|node|terminal/i.test(normalized)) return { categoryId: 'programming' };
  if (/laptop|komputer|ekran|grzeje|wentylator/i.test(normalized)) return { categoryId: 'hardware' };
  if (/aplikacj|program|\.dll|nie odpowiada/i.test(normalized)) return { categoryId: 'apps' };

  return { categoryId: 'other_practical' };
}
