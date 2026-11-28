# Kerykio Learn

**Kerykio Learn** to internetowa aplikacja edukacyjna wykorzystująca sztuczną inteligencję do wspierania aktywnej, samodzielnej nauki, zrozumienia materiału oraz dostępności cyfrowej. Zamiast ograniczać się do podawania gotowych rozwiązań, aplikacja prowadzi użytkownika krok po kroku metodą sokratejską, łączy wsparcie tekstowe, głosowe i interaktywne oraz dostosowuje sposób wyjaśniania do poziomu wiedzy i tempa nauki.

Projekt został przygotowany na konkurs **„Sztuczna inteligencja wśród nas”** organizowany przez Wydział Informatyki Uniwersytetu w Białymstoku.

- **Działająca wersja online:** https://kerykio-learn-wsng.onrender.com/
- **Status usługi (health check):** https://kerykio-learn-wsng.onrender.com/api/health
- **Repozytorium GitHub:** https://github.com/kerykiolearn-app/kerykio-learn

> Na ekranie powitalnym aplikacji dostępny jest przycisk **„Konto dla sędziego”**, który jednym kliknięciem tworzy odizolowane konto demonstracyjne z przykładowymi materiałami edukacyjnymi, bez potrzeby logowania ani ręcznej konfiguracji. Wersja online działa w bezpłatnym planie platformy Render, dlatego pierwsze otwarcie po okresie bezczynności może wymagać krótkiego oczekiwania na wybudzenie serwera.

---

## Najważniejsze funkcje

### Czat AI
- Strumieniowe konwersacje edukacyjne prowadzone metodą sokratejską, dostosowane do poziomu wiedzy użytkownika.
- Formatowanie wzorów matematycznych, fizycznych i chemicznych za pomocą **KaTeX** oraz generowanie interaktywnych wykresów funkcji (z możliwością pobrania jako `SVG`, `PNG` lub `JPEG`).
- Tryb **Deep Research** (wieloźródłowe wyszukiwanie WWW: Wikipedia i DuckDuckGo) oraz pobieranie i analiza treści ze wskazanych adresów URL.
- Obsługa do 5 załączników w jednej wiadomości: obrazy, fotografie zadań, zrzuty ekranu oraz pliki tekstowe (np. `TXT`, `MD`, `CSV` i kod źródłowy), w tym bezpośrednie wklejanie obrazów i treści ze schowka (`Ctrl+V`).
- Generowanie materiałów edukacyjnych w postaci gotowych plików **PDF** do pobrania (obowiązuje limit 5 wygenerowanych plików na konto).
- Opcjonalne generowanie ilustracji edukacyjnych, przy czym dostępność tej funkcji zależy od konfiguracji usługi AI po stronie serwera.
- Szybkie tworzenie **Fiszek** oraz **Quizów** bezpośrednio na podstawie bieżącej rozmowy, odsłuch głosowy i ocena odpowiedzi.

### Tutor Maya
- Rozmowa głosowa na żywo z wirtualną tutorką wyposażoną w trójwymiarowy awatar (**Three.js**) z synchronizacją ruchu ust i mimiki oraz lekki tryb awaryjny **2D** (przełączany ręcznie lub automatycznie w razie braku WebGL).
- Napisy na żywo, sterowanie mikrofonem i głośnością, zmiana kadru kamery (głowa / portret / pełna sylwetka), zapis transkrypcji w zakładce **Historia** oraz generowanie quizu lub fiszek z omówionego tematu.
- Domyślny silnik głosowy **Kerykio Learn**; opcjonalny silnik **ElevenLabs** oraz tryb **Maya Language Practice Tutor** wymagają odpowiedniej konfiguracji agenta ElevenLabs po stronie serwera.

### Nauka
Zintegrowany moduł edukacyjny złożony z **6 zakładek**:
1. **Plan Nauki** — tworzenie wieloetapowych, spersonalizowanych harmonogramów nauki z oznaczaniem ukończonych kroków i bezpośrednim przejściem do Czatu AI lub Tutora Mayi.
2. **Fiszki** — tworzenie i powtarzanie talii kart metodą *Active Recall* wraz ze śledzeniem opanowania materiału.
3. **Quizy** — pytania jednokrotnego wyboru, wielokrotnego wyboru, prawda/fałsz oraz otwarte z serwerową weryfikacją klucza odpowiedzi i szczegółowymi wyjaśnieniami.
4. **Postępy i Błędy** — dziennik pomyłek z rozwiązanych quizów i fiszek z możliwością natychmiastowego wyjaśnienia wybranego błędu w Czacie AI lub u Tutora Mayi.
5. **Cele** — ręczne dodawanie celów edukacyjnych, propozycje celów generowane przez AI oraz przeszukiwanie bazy polskich szkół i uczelni.
6. **Statystyki** — zestawienia łącznego czasu nauki, rozkładu aktywności godzinowej oraz poziomu opanowania przedmiotów.

### Pomoc
- Generowanie interaktywnych poradników krok po kroku dla codziennych zadań szkolnych, cyfrowych i organizacyjnych (z wyborem kategorii, załącznikami i wklejaniem zrzutów ekranu `Ctrl+V`).
- Oznaczanie kroków jako ukończone lub pominięte, rozwijanie szczegółów, dopytywanie AI (*Pogłębiaj z AI*), eksport do Markdown oraz przeniesienie wątku do Czatu AI.

### Tech Support
- Strukturalna diagnoza problemów ze sprzętem, systemem operacyjnym i oprogramowaniem z walidatorem jakości opisu oraz możliwością dodania zrzutu ekranu lub pliku logu.
- Raport diagnostyczny z listą najbardziej prawdopodobnych przyczyn, bezpieczną procedurą naprawczą krok po kroku, historią diagnoz i przekazaniem pełnego kontekstu usterki do Czatu AI.

### Personalizacja i dostępność
- 6-etapowy kreator bezhasłowego konta generujący unikalny `User ID` (`KL-UID-...`) oraz **Klucz odzyskiwania**, a także jednorazowe parowanie drugiego urządzenia kodem QR (ważnym 3 minuty).
- Długoterminowa **Pamięć AI** z możliwością przeglądania, edycji, usuwania i wyłączania wpisów oraz wbudowanym filtrem pomagającym blokować zapis wybranych wrażliwych danych (PII) i sekretów.
- Tymczasowy tryb **bez personalizacji** (bez zapisywania konta, historii i Pamięci AI na serwerze) oraz **Centrum Historii** zbierające sesje Czatu AI, sesje Tutora Mayi, przewodniki z Pomocy i raporty Tech Support.
- Rozwiązania dostępności: motywy **Ciemny (Deep Space)**, **Jasny** i **Systemowy**, rozmiar czcionki, tryb **Wysoki kontrast**, opcje **Redukcji ruchu** i **Wyłączenia animacji**, ogłoszenia **ARIA Live** oraz wbudowany lektor głosowy ARIA (Web Speech API).

---

## Technologie

| Warstwa | Wykorzystywane technologie i biblioteki |
| :--- | :--- |
| **Frontend** | React 19, TypeScript 6, Vite 8, Tailwind CSS 4 (`@tailwindcss/vite`), Framer Motion, Three.js, KaTeX, Lucide React, `jsQR`, `canvas-confetti` |
| **Warstwa serwerowa (API Gateway)** | Node.js (middleware w `viteKerykioPlugin.ts` oraz moduły w `src/server/`), Server-Sent Events (SSE), opcjonalny niezależny serwer Python w `backend/server.py` (niewymagany do standardowej kompilacji i uruchomienia) |
| **Usługi AI i mowy** | OpenAI API (`gpt-4o-mini`), opcjonalnie ElevenLabs (`@elevenlabs/client`, `@elevenlabs/react`), opcjonalnie Google Gemini API, `msedge-tts`, Web Speech API |
| **Testy i jakość kodu** | Node.js Test Runner (`npm test`), Oxlint (`npm run lint`), TypeScript (`tsc -b`) |
| **Konteneryzacja i wdrożenie** | Docker (`Dockerfile`), Render (`render.yaml`) |

---

## Architektura projektu

Zarówno w trybie deweloperskim (`npm run dev`), jak i po zbudowaniu aplikacji (`npm start`), warstwa serwerowa API Gateway (`viteKerykioPlugin.ts` + `src/server/`) działa wspólnie z serwerem Vite, obsługując zapytania do modeli AI, autoryzację sesji, synchronizację danych oraz ochronę kluczy API po stronie serwera.

```text
kerykio-learn/
├── public/
│   └── models/
│       └── maya-tutor.glb         # Model 3D tutorki Mayi (glTF 2.0)
├── src/
│   ├── assets/                    # Zasoby graficzne i statyczne aplikacji
│   ├── components/                # Komponenty i widoki interfejsu (auth, chat, tutor, learning, help, support, history, profile, settings, layout, common)
│   ├── config/                    # Konfiguracja kliencka
│   ├── constants/                 # Słowniki poziomów edukacyjnych i presety Tech Support
│   ├── hooks/                     # Własne hooki React
│   ├── server/                    # Logika serwerowa (konta, pamięć AI, synchronizacja SSE, bezpieczeństwo, SSRF, Konto dla sędziego)
│   ├── services/                  # Usługi komunikacji i logiki aplikacji (aiService, authService, fileGenerationService, fileQuotaService, personalizationEngine, voiceService, speechService, screenReaderService)
│   ├── types/                     # Definicje typów TypeScript
│   ├── utils/                     # Funkcje pomocnicze (KaTeX, animacja 3D i lip-sync, QR, normalizacja mowy, walidacja)
│   ├── App.tsx                    # Główny komponent aplikacji
│   └── main.tsx                   # Punkt wejścia aplikacji React
├── tests/                         # Zestaw testów jednostkowych i integracyjnych (.test.ts)
├── backend/                       # Opcjonalny niezależny backend Python (niewymagany w standardowym uruchomieniu)
├── viteKerykioPlugin.ts           # Centralny Node.js API Gateway
├── vite.config.ts                 # Konfiguracja Vite, SSL deweloperskiego i podziału paczek
├── Dockerfile                     # Konfiguracja wieloetapowego obrazu Docker
├── render.yaml                    # Konfiguracja wdrożenia na platformie Render
├── package.json                   # Zależności oraz skrypty uruchomieniowe
├── package-lock.json              # Zablokowane wersje zależności
└── .env.example                   # Szablon zmiennych środowiskowych (bez sekretów)
```

---

## Uruchomienie lokalne

### Wymagania środowiskowe
- **System operacyjny:** Windows 10/11, Linux lub macOS.
- **Node.js i npm:** Node.js w wersji `20.19.0+` lub `22.12.0+` (zalecana wersja LTS) wraz z `npm`.
- **Przeglądarka internetowa:** aktualna wersja Chrome, Edge, Firefox lub Safari.
- Python oraz Docker **nie są wymagane** do standardowej kompilacji i uruchomienia aplikacji.

### 1. Pobranie repozytorium i instalacja zależności

```bash
git clone https://github.com/kerykiolearn-app/kerykio-learn.git
cd kerykio-learn
npm ci
```

### 2. Konfiguracja pliku `.env` (opcjonalna do kompilacji, wymagana dla funkcji AI)

Klucze API **nie są potrzebne do samej kompilacji** projektu ani do uruchomienia interfejsu (wraz z awatarem 3D/2D, funkcjami dostępności i Kontem dla sędziego). Aby korzystać lokalnie z funkcji generatywnych AI, utwórz plik `.env` na podstawie szablonu `.env.example` i skonfiguruj odpowiednie usługi po stronie serwera:

Windows (PowerShell):
```powershell
Copy-Item .env.example .env
```

Linux / macOS:
```bash
cp .env.example .env
```

Następnie uzupełnij w pliku `.env` klucz `OPENAI_API_KEY` (oraz opcjonalnie klucze pozostałych usług, np. ElevenLabs lub Gemini).

### 3. Polecenia uruchamiania i budowania

W projekcie rozróżnia się trzy podstawowe polecenia z `package.json`:

- **Tryb deweloperski:**
  ```bash
  npm run dev
  ```
  Uruchamia lokalny serwer deweloperski Vite z automatycznym przeładowywaniem kodu (z lokalnym HTTPS wspierającym testy mikrofonu i kamery).

- **Kompilacja produkcyjna:**
  ```bash
  npm run build
  ```
  Sprawdza typy TypeScript (`tsc -b`) i buduje gotową wersję produkcyjną aplikacji do katalogu `dist/`.

- **Uruchomienie zbudowanej aplikacji lokalnie:**
  ```bash
  npm start
  ```
  Uruchamia zbudowaną aplikację z katalogu `dist/` wraz z serwerem API Gateway (`vite preview`), domyślnie pod adresem `http://localhost:5173` (lub pod portem wskazanym w zmiennej `PORT`). Stan serwera można sprawdzić pod ścieżką `/api/health`.

Dodatkowe skrypty dostępne w `package.json`:
- `npm run lint` — statyczna analiza kodu za pomocą `oxlint`.
- `npm test` — uruchomienie zestawu testów w Node.js Test Runner.

---

## Zmienne środowiskowe

Wszystkie poniższe zmienne pochodzą bezpośrednio z szablonu [`.env.example`](./.env.example). W repozytorium nie ma żadnych prawdziwych kluczy API ani sekretów.

| Zmienna | Status | Opis |
| :--- | :--- | :--- |
| `OPENAI_API_KEY` | Wymagana dla funkcji AI | Klucz API OpenAI używany przez główny serwerowy API Gateway. |
| `OPENAI_MODEL` | Opcjonalna | Nazwa modelu OpenAI (wartość w `.env.example`: `gpt-4o-mini`). |
| `GEMINI_API_KEY` | Opcjonalna | Alternatywny / pomocniczy klucz Google Gemini API. |
| `GEMINI_MODEL` | Opcjonalna | Nazwa modelu Google Gemini (wartość w `.env.example`: `gemini-2.5-flash`). |
| `ELEVENLABS_API_KEY` | Opcjonalna | Klucz API ElevenLabs dla rozmów głosowych ElevenLabs i syntezy mowy TTS. |
| `ELEVENLABS_MODEL` | Opcjonalna | Model TTS ElevenLabs (wartość w `.env.example`: `eleven_turbo_v2_5`). |
| `ELEVENLABS_AGENT_ID` | Opcjonalna | Identyfikator agenta ElevenLabs Conversational AI dla standardowego Tutora Mayi. |
| `ELEVENLABS_LANGUAGE_PRACTICE_AGENT_ID` | Opcjonalna | Identyfikator agenta ElevenLabs dla trybu *Maya Language Practice Tutor*. |
| `PORT` | Opcjonalna | Port nasłuchiwania serwera (domyślnie `5173` lokalnie; na Renderze ustawiany automatycznie). |
| `KERYKIO_DATA_DIR` | Opcjonalna | Ścieżka do trwałego katalogu danych kont użytkowników (np. dysk trwały na serwerze). |
| `KERYKIO_PUBLIC_ORIGIN` | Opcjonalna | Publiczny adres aplikacji używany przy generowaniu linków parowania QR. |
| `KERYKIO_JUDGE_DEMO_ENABLED` | Opcjonalna | Steruje dostępnością przycisku „Konto dla sędziego” (wartość w `.env.example`: `true`). |
| `KERYKIO_PRESENTATION_MODE_ENABLED` | Opcjonalna | Flaga pomocniczego trybu prezentacji (w `.env.example` i produkcji: `false`). |

---

## Dokumentacja konkursowa

Dokumentacja konkursowa została przygotowana jako osobny pakiet zgłoszeniowy `Kerykio_Learn_Konkurs_UwB`, przeznaczony do przekazania komisji konkursowej. Obejmuje wymagane formularze, archiwa ZIP, instrukcje PDF, opis funkcjonalności oraz prezentację wideo. Pakiet nie stanowi części publicznego repozytorium GitHub.

- `Kerykio_Learn_Konkurs_UwB/1_Karta_Zgloszenia.pdf` — karta zgłoszenia projektu do konkursu.
- `Kerykio_Learn_Konkurs_UwB/2_Klauzula_Informacyjna.pdf` — klauzula informacyjna dotycząca przetwarzania danych.
- `Kerykio_Learn_Konkurs_UwB/3A_Kod_Zrodlowy_i_Kompilacja/Kerykio_Learn_Kod_Zrodlowy.zip` oraz `Kerykio_Learn_Konkurs_UwB/3A_Kod_Zrodlowy_i_Kompilacja/Instrukcja_Kompilacji.pdf` — archiwum kompletnego kodu źródłowego oraz instrukcja przygotowania środowiska i samodzielnej kompilacji.
- `Kerykio_Learn_Konkurs_UwB/3B_Wersja_Binarna_i_Uruchomienie/Kerykio_Learn_Zbudowana_dist.zip` oraz `Kerykio_Learn_Konkurs_UwB/3B_Wersja_Binarna_i_Uruchomienie/Instrukcja_Uruchomienia.pdf` — gotowa, produkcyjnie zbudowana wersja aplikacji oraz instrukcja dostępu online i uruchomienia lokalnego.
- `Kerykio_Learn_Konkurs_UwB/3C_Instrukcja_Korzystania_z_Aplikacji.pdf` — praktyczny przewodnik użytkownika po interfejsie, modułach edukacyjnych, Tutorze Mayi, pomocy, ustawieniach i koncie.
- `Kerykio_Learn_Konkurs_UwB/4_Opis_Funkcjonalnosci.pdf` — zwięzły, jednostronicowy opis funkcjonalności, celu i wartości edukacyjnej projektu (format A4).
- Prezentacja wideo aplikacji w folderze `Kerykio_Learn_Konkurs_UwB/` — nagranie prezentujące działanie kluczowych modułów Kerykio Learn.

---

## Bezpieczeństwo i prywatność

- **Sekrety wyłącznie po stronie serwera:** klucze API przechowywane są w lokalnym pliku `.env` (wykluczonym w `.gitignore`) lub w zmiennych środowiskowych serwera; nie są umieszczane w publicznym repozytorium ani przekazywane do kodu wykonywanego w przeglądarce.
- **Przykładowa konfiguracja:** repozytorium zawiera wyłącznie pusty szablon [`.env.example`](./.env.example) bez żadnych prawdziwych kluczy ani danych użytkowników.
- **Kontrola danych użytkownika (`Ustawienia → Bezpieczeństwo`):**
  - **Wyczyść cache** — czyści pamięć podręczną przeglądarki bez usuwania historii i profilu,
  - **Wyczyść dane lokalne** — usuwa lokalną historię i dane zapisane w przeglądarce na bieżącym urządzeniu,
  - **Zresetuj dane serwera** — usuwa dane edukacyjne przechowywane na serwerze, zachowując konto i aktywne logowanie,
  - **Usuń konto / Usuń wszystkie dane** — trwale usuwa konto, powiązane dane lokalne i serwerowe oraz aktywne sesje.
- **Dodatkowe mechanizmy ochronne w kodzie:** bezhasłowe konta z kluczem odzyskiwania i jednorazowym kodem QR ważnym 3 minuty, tymczasowy tryb *bez personalizacji*, filtr wzorców pomagający blokować zapis wybranych danych wrażliwych (PII) w Pamięci AI, ograniczenie częstotliwości zapytań (*rate limiting*), weryfikacja nagłówków `Origin`/CORS oraz ochrona SSRF przy pobieraniu treści ze wskazanych adresów URL.

---

## Licencja i informacje końcowe

Warunki licencyjne nie zostały określone w repozytorium (brak pliku `LICENSE`).

Zależności open-source wymienione w [`package.json`](./package.json) podlegają licencjom swoich twórców, a usługi zewnętrzne (OpenAI, ElevenLabs, Google) oraz zasoby zewnętrzne działają zgodnie z regulaminami odpowiednich dostawców. Model 3D `public/models/maya-tutor.glb` został przygotowany i dostosowany na potrzeby projektu w narzędziu MetaPerson Creator (Avatar SDK).

Kerykio Learn zostało zaprojektowane jako narzędzie wspierające samodzielną naukę i zrozumienie materiału — nie zastępuje nauczyciela ani wykładowcy.
