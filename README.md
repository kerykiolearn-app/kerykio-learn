# Kerykio Learn

**Inteligentny Asystent Edukacyjny AI wspierający aktywną naukę, zrozumienie materiału i dostępność cyfrową**  
*Projekt konkursowy przygotowany na konkurs **„Sztuczna inteligencja wśród nas”** — Wydział Informatyki Uniwersytetu w Białymstoku*

**Kerykio Learn** to aplikacja edukacyjna łącząca konwersacyjne wsparcie sztucznej inteligencji oparte na metodzie sokratejskiej, interaktywną tutorkę głosową 3D/2D **Maya**, narzędzia aktywnej powtórki (*Active Recall*) oraz rozbudowane funkcje dostępności cyfrowej. Celem projektu jest odejście od biernego kopiowania gotowych odpowiedzi na rzecz samodzielnego rozumowania, stopniowego budowania wiedzy i dostosowania tempa tłumaczenia do potrzeb ucznia.

---

## Dostęp do aplikacji online

- **Adres aplikacji:** https://kerykio-learn-wsng.onrender.com/
- Aplikacja jest hostowana na platformie **Render** — pierwsze uruchomienie po okresie bezczynności może wymagać krótkiego oczekiwania na wybudzenie usługi.

---

## Dokumentacja konkursowa (`docs_konkurs/`)

Komplet dokumentacji projektowej i konkursowej znajduje się w katalogu [`docs_konkurs/`](./docs_konkurs/):

1. **[Opis funkcjonalności (max 1 strona A4)](./docs_konkurs/1_OPIS_FUNKCJONALNOSCI.md)** — zwięzłe podsumowanie celu aplikacji, problemu edukacyjnego, grupy docelowej, wartości edukacyjnej i roli AI.
2. **[Instrukcja kompilacji i uruchomienia](./docs_konkurs/2_INSTRUKCJA_KOMPILACJI_I_URUCHOMIENIA.md)** — dostęp do wersji online na Renderze, wymagania środowiskowe, konfiguracja `.env`, budowanie (`npm run build`), uruchamianie lokalne (`npm start`, `npm run dev`) oraz rozwiązywanie problemów.
3. **[Instrukcja użytkownika](./docs_konkurs/3_INSTRUKCJA_UZYTKOWNIKA.md)** — przewodnik po trybach startowych, rzeczywistym interfejsie wszystkich modułów, ustawieniach i scenariuszu użycia.
4. **[Dokumentacja techniczna](./docs_konkurs/4_DOKUMENTACJA_TECHNICZNA.md)** — opis architektury, struktury katalogów, frontendu, API Gateway, endpointów, integracji AI, głosu, pamięci, autoryzacji, modelu 3D Mayi oraz mechanizmów bezpieczeństwa.

---

## Funkcjonalności

- **Czat AI i AI Gateway:** konwersacje metodą sokratejską ze strumieniowaniem odpowiedzi przez centralny serwerowy API Gateway (`viteKerykioPlugin.ts`), bezpieczne renderowanie wzorów matematycznych KaTeX (`trust: false`), interaktywne wykresy funkcji (eksport SVG/PNG/JPEG), analiza załączników (`image/*`, `.pdf`, `.txt`, `.doc`, `.docx`) i stron WWW (z ochroną SSRF), tryb **Deep Research** (Wikipedia i DuckDuckGo), sesje przepytywania (*Questioning*), generowanie ilustracji edukacyjnych oraz tworzenie i pobieranie materiałów i prezentacji (**PDF, DOCX, XLSX, PPTX**, limit 5 wygenerowanych plików na użytkownika). Funkcje oparte na AI wymagają skonfigurowanego klucza `OPENAI_API_KEY` na serwerze.
- **Tutor Maya (3D / 2D) i interakcja głosowa:** rozmowa głosowa na żywo z awatarem 3D (Three.js z synchronizacją ust i mimiki — zależną od WebGL, przeglądarki i silnika głosowego) lub lekkim awatarem 2D; obsługa wbudowanego silnika głosowego **Kerykio Learn** oraz **ElevenLabs Conversational AI** (tryby: *Standardowa Maya* oraz *Praktyka językowa*); wielowarstwowa synteza mowy TTS (ElevenLabs Streaming TTS, opcjonalny Google Gemini TTS, Microsoft Edge Neural TTS `msedge-tts` oraz Web Speech API) i rozpoznawanie mowy STT (`SpeechRecognition`).
- **Czytnik głosowy ARIA i dostępność:** regiony `aria-live` projektowane pod współpracę z zewnętrznymi czytnikami ekranu (np. NVDA/JAWS/VoiceOver — faktyczne działanie zależy od przeglądarki i czytnika), **wbudowany lektor głosowy ARIA** oparty o bezpłatne Web Speech API przeglądarki (automatyczny odczyt fokusu `Tab`, elementów pod kursorem oraz zmian stanów i widoków; dostępność polskiego głosu zależy od systemu i przeglądarki), trzy warianty motywu (*Ciemny Deep Space*, *Jasny*, *Systemowy*), tryb wysokiego kontrastu, regulacja wielkości czcionki, redukcja ruchu i całkowite wyłączenie animacji, a także pomoc kontekstowa *Liquid Glass* (`?`).
- **System pamięci AI:** długoterminowa pamięć edukacyjna (`UserPersonalizationBrain`, `ConversationMemoryManager`) z podglądem, dodawaniem, edycją, usuwaniem, przełącznikiem aktywacji oraz automatycznym filtrem wzorców pomagającym blokować zapisywanie wybranych wrażliwych danych (PII) i sekretów.
- **Moduł Nauka (6 zakładek):** **Plan Nauki** (wieloetapowe plany nauki z przejściem do Czatu AI lub Tutora Maya), **Fiszki** (talie kart, obracanie, ocena opanowania), **Quizy** (jednokrotnego i wielokrotnego wyboru, prawda/fałsz, pytania otwarte z niezależną weryfikacją klucza odpowiedzi w `contentVerification.ts`), **Postępy i Błędy** (dziennik pomyłek do powtórki i wyjaśnienia z AI), **Cele** (cele edukacyjne i baza polskich szkół oraz uczelni) i **Statystyki** (czas nauki, aktywność godzinowa, opanowanie przedmiotów).
- **Pomoc i Tech Support:** poradniki krok po kroku z opcjami *„Więcej szczegółów”* i *„Pogłębiaj z AI”*, oznaczaniem ukończonych/pominiętych kroków, zapisem w notatniku oraz strukturalna diagnostyka problemów technicznych z załącznikami, zapisem raportów i płynnym przekazaniem kontekstu do Czatu AI.
- **Profil, personalizacja i konta multi-device:** bezhasłowe konta oparte na `User ID` (`KL-UID-...`) i `Kluczu odzyskiwania`, synchronizacja na żywo przez Server-Sent Events (SSE) oraz parowanie telefonu kodem QR (z zatwierdzaniem urządzenia), tryb bez personalizacji (bez zapisu konta i historii na serwerze oraz w Pamięci AI — same zapytania AI nadal przetwarza serwer i zewnętrzne API), **Konto dla sędziego** (1 kliknięcie tworzy odizolowane konto demo z przykładowymi danymi; włączane przez `KERYKIO_JUDGE_DEMO_ENABLED=true`) oraz opcjonalny, domyślnie wyłączony tryb prezentacyjny (`KERYKIO_PRESENTATION_MODE_ENABLED=false`).

---

## Technologie

| Warstwa | Rzeczywiście wykorzystywane technologie |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS 4, Framer Motion, Three.js, KaTeX, Lucide React, `jsQR`, `canvas-confetti` |
| **Backend / API Gateway** | Node.js (centralny middleware w `viteKerykioPlugin.ts` + moduły w `src/server/*`), Server-Sent Events (SSE), opcjonalny niezależny backend Python FastAPI (`backend/server.py`) |
| **Sztuczna inteligencja i głos** | OpenAI API (`gpt-4o-mini` + generowanie ilustracji), ElevenLabs Conversational AI & Streaming TTS, `msedge-tts` (Edge Neural TTS), opcjonalny Google Gemini API, Web Speech API (`SpeechSynthesis` / `SpeechRecognition`) |
| **Jakość i testy** | Node.js Test Runner (`node --experimental-strip-types --test`), Oxlint, TypeScript (`tsc -b`) |
| **Konteneryzacja i wdrożenie** | Docker (wieloetapowy `Dockerfile`), Render (`render.yaml`) |

---

## Architektura

```text
[Przeglądarka: React 19 + Three.js + KaTeX]
        │  HTTPS / HTTP + Fetch + SSE (/api/user/sync/stream)
        ▼
[Node.js API Gateway: viteKerykioPlugin.ts + src/server/*]
   ├── Warstwa bezpieczeństwa (Origin/CORS, rate limiting, ochrona SSRF, filtr PII)
   ├── Przechowywanie danych (KERYKIO_DATA_DIR / backend_data/, atomowy zapis JSON)
   └── Integracje zewnętrzne: OpenAI API | ElevenLabs | opcjonalny Gemini | msedge-tts | Wikipedia & DuckDuckGo
```

Zarówno w trybie deweloperskim (`npm run dev`), jak i produkcyjnym (`npm start`) warstwa serwerowa API Gateway uruchamia się automatycznie w jednym procesie razem z serwerem Vite. Szczegółowy opis architektury, wszystkich modułów oraz opcjonalnego serwera Python znajduje się w [Dokumentacji technicznej](./docs_konkurs/4_DOKUMENTACJA_TECHNICZNA.md).

---

## Instalacja i uruchomienie

**1. Klonowanie repozytorium i instalacja zależności (Windows / Linux / macOS):**

```bash
git clone https://github.com/kerykiolearn-app/kerykio-learn.git
cd kerykio-learn
npm ci
```

**2. Utworzenie pliku `.env` na podstawie `.env.example` i wpisanie własnego klucza `OPENAI_API_KEY`:**

Windows (PowerShell):

```powershell
Copy-Item .env.example .env
```

Linux / macOS:

```bash
cp .env.example .env
```

Następnie otwórz `.env` i uzupełnij co najmniej zmienną `OPENAI_API_KEY` (opcjonalnie klucze ElevenLabs i Gemini).

**3. Kompilacja i uruchomienie wersji produkcyjnej:**

```bash
npm run build
npm start
```

Aplikacja uruchomi się pod adresem `http://localhost:5173` (lub pod portem z `PORT`).

Dodatkowe polecenia i weryfikacja:
- `npm run dev` — tryb deweloperski z lokalnym HTTPS (`https://localhost:5173`, dla testów mikrofonu i kamery QR).
- `npm test` — uruchomienie zestawu testów w Node.js Test Runner (część testów zależy od konfiguracji usług zewnętrznych i środowiska).
- `npm run lint` — statyczna analiza kodu za pomocą `oxlint`.
- Sprawdzenie stanu serwera po uruchomieniu: endpoint `/api/health`.

Szczegółowe instrukcje:
- [Pełna instrukcja dostępu online oraz kompilacji i uruchomienia](./docs_konkurs/2_INSTRUKCJA_KOMPILACJI_I_URUCHOMIENIA.md)
- [Instrukcja użytkownika](./docs_konkurs/3_INSTRUKCJA_UZYTKOWNIKA.md)
- [Dokumentacja techniczna (w tym Render, Persistent Disk i Docker)](./docs_konkurs/4_DOKUMENTACJA_TECHNICZNA.md)

---

## Konfiguracja API i zmiennych środowiskowych

Szablon zmiennych znajduje się w pliku [`.env.example`](./.env.example). W głównym API Gateway **wymagany jest klucz OpenAI API** (`OPENAI_API_KEY`); pozostałe integracje są opcjonalne i rozszerzają możliwości głosowe.

| Zmienna | Rola w aplikacji |
| :--- | :--- |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Główny dostawca LLM (czat, tutor Kerykio, fiszki, quizy, plany nauki, analiza obrazów, generowanie grafik). |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_MODEL` | Opcjonalna integracja ElevenLabs (rozmowy na żywo w trybie ElevenLabs oraz streaming TTS głosu Mayi). |
| `ELEVENLABS_AGENT_ID`, `ELEVENLABS_LANGUAGE_PRACTICE_AGENT_ID` | Identyfikatory agentów ElevenLabs Conversational AI dla trybów *Standardowa Maya* i *Praktyka językowa*. |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Opcjonalny klucz Google Gemini API (fallback TTS w głównym gatewayu oraz alternatywny provider w `backend/server.py`). |
| `PORT`, `KERYKIO_DATA_DIR`, `KERYKIO_PUBLIC_ORIGIN` | Port serwera (domyślnie `5173`), katalog trwałego zapisu kont oraz opcjonalny publiczny origin dla linków QR. |
| `KERYKIO_JUDGE_DEMO_ENABLED`, `KERYKIO_PRESENTATION_MODE_ENABLED` | Włączanie przycisku *Konto dla sędziego* (`true`) oraz trybu prezentacyjnego (w repozytorium i produkcji domyślnie `false`). |

Plik `.env` jest wykluczony przez `.gitignore` — żadne klucze API nie trafiają do repozytorium ani do kodu wykonywanego po stronie przeglądarki. W domyślnej konfiguracji [`render.yaml`](./render.yaml) (plan `free`) system plików jest ulotny — do trwałego przechowywania kont i historii między restartami wymagany jest płatny plan Render z podpiętym Persistent Disk oraz zmienną `KERYKIO_DATA_DIR=/var/data/kerykio` (szczegóły w [dokumentacji technicznej](./docs_konkurs/4_DOKUMENTACJA_TECHNICZNA.md)).

---

## Model 3D Maya i MetaPerson Creator

- **Lokalizacja w repozytorium:** [`public/models/maya-tutor.glb`](./public/models/maya-tutor.glb) (podczas budowania kopiowany do `dist/models/maya-tutor.glb`).
- **Pochodzenie i dostosowanie:** model został utworzony na bazie gotowej postaci w narzędziu **MetaPerson Creator (Avatar SDK)** w ramach bezpłatnego planu, a następnie dostosowany do potrzeb edukacyjnej aplikacji **Kerykio Learn**.
- **Rola w aplikacji:** trójwymiarowa postać wirtualnej tutorki AI **Maya** w formacie glTF 2.0 (73 kości szkieletu, 51 celów morfingu ARKit do synchronizacji ruchu ust z dźwiękiem oraz ekspresji twarzy, trzy warianty kadru kamery: głowa, portret górnej połowy ciała i pełna sylwetka).
- **Sposób ładowania:** plik GLB pobierany jest wyłącznie na żądanie po uruchomieniu trybu 3D (`src/services/tutor3dModelLoader.ts` + Three.js `GLTFLoader`) z buforowaniem w pamięci RAM oraz Cache Storage przeglądarki (`kerykio-3d-models-v1`).
- **Tryb awaryjny 2D:** w przypadku braku obsługi WebGL na urządzeniu, błędu sieciowego lub błędu parsowania pliku GLB aplikacja automatycznie przełącza widok na lekki, wektorowy awatar 2D (`TutorAvatar.tsx`). Użytkownik może też ręcznie przełączać tryb `3D / 2D`.
- **Informacja o pochodzeniu i prawach:** autor aplikacji nie przypisuje sobie autorstwa oryginalnej bazowej postaci z MetaPerson Creator. Niniejsza dokumentacja nie deklaruje dla pliku modelu licencji open-source (takiej jak MIT lub CC0) ani nieograniczonych praw do komercyjnego wykorzystania czy dalszej redystrybucji — szczegółowe warunki korzystania z zasobu wynikają z regulaminu i warunków dostawcy **MetaPerson Creator (Avatar SDK)**.

---

## Struktura projektu

```text
kerykio-learn/
├── public/
│   └── models/maya-tutor.glb       # Model 3D tutorki Mayi (glTF 2.0)
├── src/
│   ├── components/                 # Widoki i komponenty UI (chat, tutor, learning, help, support, profile, settings)
│   ├── services/                   # Usługi klienta (aiService, voiceService, mayaLiveService, tutor3dModelLoader, screenReaderService)
│   ├── server/                     # Logika serwerowa (konta, pamięć AI, SSE, SSRF, bezpieczeństwo, demo sędziego)
│   ├── utils/                      # Narzędzia (KaTeX, synchronizacja, animacja 3D i lip-sync, QR, normalizatory mowy)
│   ├── constants/                  # Słowniki poziomów edukacyjnych i presety Tech Support
│   ├── hooks/ i types/             # Hooki React oraz definicje typów TypeScript
│   └── App.tsx, main.tsx           # Główna powłoka aplikacji
├── backend/                        # Opcjonalny niezależny serwer Python FastAPI (server.py)
├── docs_konkurs/                   # Dokumentacja konkursowa i techniczna
├── tests/                          # Testy jednostkowe i integracyjne (.test.ts)
├── viteKerykioPlugin.ts            # Centralny Node.js API Gateway dla trybu dev i preview
├── vite.config.ts                  # Konfiguracja Vite, SSL deweloperskiego i podziału chunków
├── Dockerfile i render.yaml        # Konfiguracja konteneryzacji i wdrożenia na Render
└── .env.example                    # Szablon zmiennych środowiskowych
```

---

## Licencje i pochodzenie zasobów

- **Kod źródłowy aplikacji:** opracowany na potrzeby konkursu edukacyjnego *„Sztuczna inteligencja wśród nas”* (Uniwersytet w Białymstoku). W repozytorium nie dołączono odrębnego pliku `LICENSE` dla całego projektu.
- **Zależności zewnętrzne:** biblioteki i pakiety wymienione w [`package.json`](./package.json) (m.in. React, Vite, Three.js, KaTeX, Framer Motion, Tailwind CSS, `lucide-react`, `msedge-tts`, `@elevenlabs/react`) podlegają własnym licencjom ich twórców.
- **Usługi zewnętrzne i model 3D:** modele AI oraz synteza mowy działają zgodnie z warunkami odpowiednich dostawców (OpenAI, ElevenLabs, Google, Microsoft Edge TTS), a model 3D `public/models/maya-tutor.glb` podlega warunkom dostawcy **MetaPerson Creator (Avatar SDK)**.

---

## Informacje konkursowe

Projekt **Kerykio Learn** powstał jako niekomercyjna aplikacja edukacyjna zgłoszona do konkursu **„Sztuczna inteligencja wśród nas”**, organizowanego przez Wydział Informatyki Uniwersytetu w Białymstoku. Pełna dokumentacja zgłoszeniowa znajduje się w katalogu [`docs_konkurs/`](./docs_konkurs/).
