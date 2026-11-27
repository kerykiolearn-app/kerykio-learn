# Kerykio Learn — Instrukcja użytkownika

Przewodnik opisuje rzeczywisty interfejs aplikacji **Kerykio Learn**, tryby uruchomienia konta oraz sposób korzystania ze wszystkich dostępnych modułów edukacyjnych, funkcji głosowych i ustawień dostępności.

---

## 1. Rozpoczęcie korzystania z aplikacji

Po otwarciu aplikacji ekran powitalny pozwala wybrać jeden z czterech sposobów startu:

1. **Utwórz spersonalizowany profil (kreator 6 kroków):** podajesz imię, poziom edukacji, przedmioty, cele i pasje, styl uczenia się oraz preferencje personalizacji AI. System tworzy bezhasłowe konto z unikalnym **User ID** (`KL-UID-...`) i **Kluczem odzyskiwania** — zapisz oba dane, aby móc odtworzyć konto na innym urządzeniu.
2. **Konto dla sędziego (Demo konkursowe):** jednym kliknięciem tworzy odizolowane konto demonstracyjne wypełnione przykładową historią rozmów, fiszkami, quizami, planem nauki, wpisami Pamięci AI i statystykami.
3. **Mam już konto:** logowanie do istniejącego konta przez wpisanie **User ID** i **Klucza odzyskiwania** albo przez zeskanowanie **kodu QR** aparatem telefonu/komputera (lub wklejenie linku/tokenu parowania).
4. **Korzystaj bez personalizacji:** sesja tymczasowa, w której dane robocze (historia, rozmowy, fiszki, quizy) są trzymane wyłącznie tymczasowo w przeglądarce — aplikacja nie zapisuje konta, historii ani wpisów Pamięci AI na serwerze. Same zapytania AI, analiza załączników/URL oraz serwerowe funkcje głosowe są jednak przetwarzane przez serwer aplikacji i skonfigurowane zewnętrzne API. Przy resecie lub opuszczeniu trybu dane tymczasowe są czyszczone (zachowywane są jedynie lokalne ustawienia wyglądu i dostępności w przeglądarce), a funkcje wymagające trwałego konta (Pamięć AI, parowanie QR, zarządzanie urządzeniami) pozostają zablokowane do czasu utworzenia lub podłączenia konta.

---

## 2. Nawigacja i pomoc kontekstowa

Po lewej stronie znajduje się panel boczny (na telefonie wysuwane menu w lewym górnym rogu) z głównymi modułami:
- **Czat AI**
- **Tutor Maya**
- **Nauka**
- **Pomoc**
- **Tech Support**
- **Pełna historia** (ikona historii obok listy ostatnich rozmów), **Ustawienia** oraz karta **Profil** na dole panelu.

W głównych modułach dostępny jest przycisk **`?`**, który otwiera kontekstową pomoc w stylu *Liquid Glass* z opisem możliwości bieżącego ekranu.

---

## 3. Czat AI

Moduł **Czat AI** wspiera aktywną naukę metodą sokratejską:
- **Rozmowa i załączniki:** wpisuj pytania, dołączaj pliki akceptowane przez okno wyboru (`image/*`, `.pdf`, `.txt`, `.doc`, `.docx`) oraz wklejaj adresy URL stron WWW do analizy.
- **Tryb Deep Research:** po włączeniu opcji **Deep Research** asystent przed udzieleniem odpowiedzi wyszukuje zweryfikowane informacje w źródłach internetowych (Wikipedia, DuckDuckGo).
- **Wzory i wykresy:** wzory matematyczne wyświetlane są w notacji LaTeX (KaTeX), a wykresy funkcji można powiększać i pobierać jako **SVG, PNG lub JPEG**.
- **Generowanie materiałów i prezentacji:** możesz poprosić asystenta o przygotowanie i pobranie materiałów edukacyjnych w formatach **PDF, DOCX, XLSX oraz PPTX** (z limitem do 5 wygenerowanych plików na użytkownika), a także o wygenerowanie ilustracji edukacyjnych.
- **Przepytywanie, głos i utrwalanie:** pod odpowiedziami dostępne są przyciski odsłuchu głosowego, wygenerowania **Fiszek** lub **Quizu** z tematu rozmowy, sesje przepytywania sprawdzające zrozumienie oraz udostępnienie rozmowy linkiem. *(Uwaga: generowanie odpowiedzi AI, analiza załączników/URL, Deep Research, generowanie ilustracji, fiszek, quizów i przepytywania wymagają skonfigurowanego klucza `OPENAI_API_KEY` na serwerze).*

---

## 4. Tutor Maya (3D / 2D) i obsługa głosu

Moduł **Tutor Maya** umożliwia prowadzenie rozmów głosowych na żywo z wirtualną tutorką:
- **Awatar 3D i tryb awaryjny 2D:** domyślnie aktywny jest widok 3D głowy Mayi (z synchronizacją ruchu ust z dźwiękiem, mruganiem, mimiką, gestykulacją oraz możliwością obracania postaci myszką lub dotykiem — po puszczeniu postać wraca płynnie do pozycji wyjściowej). Rzeczywiste działanie animacji 3D i synchronizacji ust zależy jednak od obsługi WebGL, możliwości przeglądarki/urządzenia, aktywnego trybu 3D oraz wybranego silnika głosowego. Na ekranie widoku możesz przełączyć tryb między **3D i 2D**, a w trybie 3D przełączać kadr między **Głową** a **Sylwetką** (wariant 1 — górna połowa ciała, wariant 2 — pełna sylwetka). Jeśli przeglądarka nie obsługuje WebGL lub wystąpi błąd pobrania modelu, aplikacja automatycznie przełącza się na tryb **2D** (a przy niskiej wydajności proponuje przełączenie na tryb 2D).
- **Silnik głosowy i tryby rozmowy:** Tutor domyślnie korzysta z wbudowanego silnika głosowego **Kerykio Learn** (rozpoznawanie mowy w przeglądarce + strumieniowana odpowiedź AI wymagająca `OPENAI_API_KEY` + synteza mowy), a po skonfigurowaniu klucza `ELEVENLABS_API_KEY` na serwerze obsługuje również **ElevenLabs Conversational AI**. W górnym pasku możesz przełączać się między trybem **Standardowa Maya** (nauka ogólna) a trybem **Praktyka językowa** (w trakcie aktywnej praktyki językowej zmiana silnika konwersacyjnego jest zablokowana do czasu zakończenia tego trybu), włączać lub wyłączać napisy na żywo oraz wyciszać mikrofon (aplikacja okresowo przypomina o wyciszonym mikrofonie).
- **Historia sesji:** po zakończeniu rozmowy transkrypcja sesji zapisuje się w historii Tutora (na kontach spersonalizowanych).

---

## 5. Moduł Nauka

Po wejściu w **Nauka** górna kapsuła nawigacyjna daje dostęp do **6 zakładek**:

1. **Plan Nauki:** generowanie wieloetapowych planów nauki dla wybranego przedmiotu i tematu, oznaczanie postępów na osi etapów oraz przechodzenie z wybranego etapu bezpośrednio do Czatu AI lub Tutora Mayi.
2. **Fiszki:** tworzenie talii fiszek na dowolny temat (lub z poziomu Czatu AI), obracanie kart i oznaczanie stopnia opanowania.
3. **Quizy:** konfiguracja tematu, liczby pytań, poziomu trudności i typów pytań (*jednokrotnego wyboru*, *wielokrotnego wyboru*, *prawda/fałsz*, *otwarte*). Każde pytanie zawiera szczegółowe wyjaśnienie odpowiedzi.
4. **Postępy i Błędy:** automatycznie zbierany rejestr błędnych odpowiedzi z quizów, możliwość ponownego rozwiązania oraz przekazania błędu do wyjaśnienia w Czacie AI lub u Tutora Mayi.
5. **Cele:** tworzenie i śledzenie własnych celów edukacyjnych oraz przeszukiwanie bazy polskich szkół średnich i uczelni wyższych.
6. **Statystyki:** podgląd łącznego czasu nauki, aktywności godzinowej, serii nauki i opanowania poszczególnych przedmiotów.

---

## 6. Pomoc i Tech Support

- **Pomoc:** moduł ułatwiający codzienne korzystanie z technologii i nauki (m.in. obsługa urządzeń, podstawy cyfrowe, techniki uczenia się). Generuje przejrzyste procedury krok po kroku z opcją oznaczania kroków jako ukończone lub pominięte. Dla kroków i kart dostępne są przyciski **„Więcej szczegółów”** (natychmiastowe rozwinięcie opisu) oraz **„Pogłębiaj z AI”** (dopytanie asystenta o konkretny etap). Przewodniki można zapisać w notatniku, pobrać, udostępnić linkiem lub otworzyć w Czacie AI.
- **Tech Support:** narzędzie do strukturalnej diagnozy problemów ze sprzętem lub oprogramowaniem. Możesz opisać usterkę oraz załączyć zrzut ekranu (także przez wklejenie ze schowka) lub logi — AI przedstawi prawdopodobne przyczyny, wskaże bezpieczne kroki naprawy, pozwoli śledzić postęp kroków, zapisać raport lub płynnie przenieść diagnozę do Czatu AI.

---

## 7. Profil, pamięć AI i synchronizacja QR

### Profil (4 zakładki)
Kliknięcie karty użytkownika w lewym dolnym rogu otwiera widok **Profil** (domyślnie otwiera się pierwsza zakładka **Profil**), z kapsułą zakładek:
- **Profil** — dane konta, awatar, User ID.
- **Edukacja** — poziom nauki, szkoła/kierunek i priorytetowe przedmioty.
- **Zainteresowania & Cele** — pasje, preferencje wyjaśnień i aktywne cele.
- **Statystyki** — wykresy postępów i aktywności.

### Pamięć AI
Na kontach spersonalizowanych asystent może zapamiętywać preferencje edukacyjne i trudności użytkownika. W zakładce **Ustawienia → Pamięć** możesz przeglądać zapisane wpisy, dodawać własne, edytować istniejące, usuwać pojedyncze elementy lub całkowicie wyłączyć zapamiętywanie. Wbudowany filtr oparty na wzorcach (`longTermMemoryEngine.ts`) pomaga blokować zapisywanie wybranych wrażliwych danych i sekretów (m.in. rozpoznanych wzorców haseł, kluczy API/odzyskiwania, tokenów `Bearer`, 11-cyfrowych numerów takich jak PESEL, numerów kart, IBAN, e-maili, telefonów, wybranych wzorców adresów oraz fraz medycznych i światopoglądowych). Filtr ma charakter częściowy i nie daje gwarancji wykrycia każdej możliwej formy danych wrażliwych — dlatego nie należy celowo podawać poufnych informacji prywatnych w pamięci AI.

### Parowanie kodem QR i synchronizacja urządzeń
1. W **Ustawienia → Bezpieczeństwo** (na koncie spersonalizowanym) wygeneruj jednorazowy **kod QR** (ważny przez **3 minuty**).
2. Na drugim urządzeniu otwórz ekran startowy → **Mam już konto** i zeskanuj kod aparatem albo wklej skopiowany link/token parowania.
3. Na pierwszym urządzeniu **zatwierdź** (lub odrzuć) zgłoszenie nowego urządzenia — po zatwierdzeniu konto loguje się na drugim urządzeniu, a śledzone dane konta (m.in. profil, rozmowy, fiszki, quizy, plany nauki, cele, błędy, statystyki, Pamięć AI, historia Pomocy i Tech Support) synchronizują się automatycznie (przez kanał SSE z zapasowym odświeżaniem okresowym). Część lokalnych preferencji interfejsu może pozostawać niezależna dla danego urządzenia.
4. Na liście podłączonych urządzeń możesz sprawdzać aktywne sesje i zdalnie wylogować inne urządzenia.

---

## 8. Ustawienia, motywy i dostępność

Po otwarciu **Ustawienia** domyślnie otwiera się pierwsza zakładka **Personalizacja**. Dostępnych jest **6 zakładek**:

1. **Personalizacja:** edycja imienia, stylu wyjaśnień, długości odpowiedzi, liczby przykładów, tempa nauki oraz ustawień Tutora i głosu.
2. **Pamięć:** zarządzanie wpisami i działaniem Pamięci AI.
3. **Bezpieczeństwo:** podgląd User ID, rotacja Klucza odzyskiwania, parowanie kodem QR oraz lista podłączonych urządzeń.
4. **Powiadomienia:** konfiguracja powiadomień aplikacji.
5. **Wygląd aplikacji:** wybór motywu kolorystycznego (**Ciemny (Deep Space)**, **Jasny**, **Systemowy**), wielkości czcionki (**Mała**, **Średnia**, **Duża**) oraz poziomu kontrastu (**Standardowy Liquid Glass** lub **Wysoki kontrast**).
6. **Dostępność:**
   - przełącznik aktywnych ogłoszeń **ARIA Live** zaprojektowanych z myślą o współpracy z zewnętrznymi czytnikami ekranu (np. NVDA, JAWS, VoiceOver) wraz z przyciskiem testu ogłoszenia i podglądem ostatniego komunikatu — rzeczywiste odczytywanie zależy od używanej przeglądarki i konfiguracji czytnika;
   - **wbudowany lektor głosowy ARIA** (oparty o bezpłatne Web Speech API przeglądarki — odczytuje na głos etykiety ARIA elementów wskazanych klawiaturą `Tab`, kursorem przed kliknięciem oraz zmiany ich stanów i widoków; jakość i dostępność polskiego głosu zależą od systemu operacyjnego i przeglądarki);
   - opcje **Redukcji ruchu** i **Wyłączenia animacji**.

---

## 9. Przykładowy scenariusz użycia (krok po kroku)

*(Uwaga: kroki wykorzystujące generowanie odpowiedzi w Czacie AI, Quizach i u Tutora Mayi wymagają skonfigurowanego klucza `OPENAI_API_KEY` po stronie serwera; parowanie kodem QR wymaga konta spersonalizowanego lub Konta dla sędziego).*

1. **Start:** Otwórz aplikację i kliknij **„Konto dla sędziego”** (albo załóż własny profil w kreatorze).
2. **Nauka w Czacie AI:** Wpisz np. *„Wyjaśnij mi krok po kroku równania kwadratowe i narysuj wykres funkcji f(x) = x^2 - 4”*. Sprawdź wzory, powiększ wykres i przetestuj odsłuch głosowy pod odpowiedzią.
3. **Quiz i Fiszki:** Przejdź do **Nauka → Quizy**, wygeneruj krótki quiz z tego tematu i rozwiąż go, a ewentualne pomyłki sprawdź w zakładce **Postępy i Błędy**.
4. **Rozmowa z Tutorem Mayą:** Otwórz **Tutor Maya**, przetestuj przełącznik **3D / 2D** oraz zmianę kadru, włącz napisy na żywo i porozmawiaj głosowo o zagadnieniu.
5. **Motyw, dostępność i QR:** Wejdź w **Ustawienia → Wygląd aplikacji**, przełącz motyw między *Ciemnym* a *Jasnym*, sprawdź opcje w zakładce **Dostępność**, a w zakładce **Bezpieczeństwo** wygeneruj **kod QR**, aby połączyć drugie urządzenie.
