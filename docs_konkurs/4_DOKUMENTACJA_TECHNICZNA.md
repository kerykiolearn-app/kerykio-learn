# Kerykio Learn — Dokumentacja techniczna

Dokument opisuje rzeczywistą architekturę, strukturę kodu, warstwę API, integracje sztucznej inteligencji, obsługę głosu, system pamięci, autoryzację, ładowanie modelu 3D Mayi, mechanizmy bezpieczeństwa oraz sposób budowania i wdrażania aplikacji **Kerykio Learn**.

---

## 1. Architektura aplikacji

Aplikacja działa w architekturze **SPA (Single Page Application) + centralny serwerowy API Gateway**:

```text
+-------------------------------------------------------------------+
| Przeglądarka (React 19 + TypeScript + Tailwind CSS 4 + Three.js)  |
| - Moduły UI: Czat AI, Tutor Maya, Nauka, Pomoc, Tech Support,     |
|   Profil i Statystyki, Ustawienia, Pełna Historia                 |
| - Usługi klienta: fetch('/api/*'), EventSource SSE, Cache API     |
+---------------------------------+---------------------------------+
                                  | HTTPS (dev) / HTTP (prod / TLS proxy)
                                  v
+-------------------------------------------------------------------+
| Centralny Node.js API Gateway (viteKerykioPlugin.ts + src/server) |
| - Uruchamiany automatycznie przez Vite w `npm run dev` i          |
|   `npm start` (`vite preview`)                                    |
| - Izolacja kluczy API, walidacja CORS/Origin, rate limiting,      |
|   ochrona SSRF, obsługa sesji i kont, SSE AccountSyncBroker       |
+----------------+----------------------------------+---------------+
                 |                                  |
                 v                                  v
+--------------------------------+   +------------------------------+
| Usługi zewnętrzne AI i Web     |   | Trwały zapis JSON na dysku   |
| - OpenAI API (LLM + obrazy)    |   | - `KERYKIO_DATA_DIR` lub     |
| - ElevenLabs (ConvAI + TTS)    |   |   domyślnie `backend_data/`  |
| - Opcjonalnie Gemini (TTS)     |   | - Atomowy zapis plików       |
| - msedge-tts (Edge Neural TTS) |   | - Izolacja per konto         |
| - Wikipedia / DuckDuckGo       |   +------------------------------+
+--------------------------------+
```

W repozytorium znajduje się także opcjonalny niezależny backend w Pythonie ([`backend/server.py`](../backend/server.py)), oparty na FastAPI, przeznaczony do alternatywnego uruchomienia samej warstwy podstawowych zapytań AI (np. na Google Cloud Run). Standardowe uruchomienie aplikacji lokalnie, w Dockerze oraz na Renderze korzysta wyłącznie ze zintegrowanego bramkarza Node.js w [`viteKerykioPlugin.ts`](../viteKerykioPlugin.ts).

---

## 2. Struktura katalogów

| Ścieżka | Rola w projekcie |
| :--- | :--- |
| `src/components/` | Komponenty interfejsu pogrupowane domenowo: `auth`, `chat`, `common`, `dashboard`, `fact-checker`, `flashcards`, `gamification`, `help`, `history`, `knowledge-graph`, `layout`, `learning`, `presentation`, `profile`, `quiz`, `settings`, `socratic`, `statistics`, `support`, `tutor`, `tutorial`, `vision`. |
| `src/services/` | Warstwa komunikacji z API i logiki klienckiej (`aiService.ts`, `authService.ts`, `voiceService.ts`, `mayaLiveService.ts`, `screenReaderService.ts`, `tutor3dModelLoader.ts`, `fileGenerationService.ts`, `modeIsolation.ts`, `userCloudSyncService.ts` i in.). |
| `src/server/` | Moduły backendowe Node.js: konta i sesje (`accountIdentityStore.ts`), kanoniczny zapis (`canonicalAccountStore.ts`), SSE (`accountSyncBroker.ts`), parowanie QR (`devicePairingStore.ts`), pamięć i personalizacja (`personalizationBrain.ts`, `conversationMemoryManager.ts`, `adaptiveLearningEngine.ts`, `activityEventProcessor.ts`), bezpieczeństwo (`securityHardening.ts`, `ssrfProtection.ts`, `cloudPersistencePolicy.ts`), dane demo (`judgeDemoGenerator.ts`), konfiguracja trybu prezentacji (`presentationConfig.ts`), atomowy zapis (`atomicFileWrite.ts`). |
| `src/utils/` | Funkcje pomocnicze: renderowanie KaTeX (`safeKatexRenderer.ts`), konfiguracja i animacja 3D (`tutor3dModelConfig.ts`, `tutor3dLipSync.ts`, `majaCharacterController.ts`), normalizacja mowy, kody QR, scalanie synchronizacji (`accountSyncMerge.ts`), wykrywanie PII (`longTermMemoryEngine.ts`), motywy i płynne animacje. |
| `src/constants/`, `src/hooks/`, `src/types/` | Stałe edukacyjne i presety diagnostyczne, hooki historii/przewijania oraz współdzielone typy TypeScript. |
| `public/models/` | Zasób 3D [`maya-tutor.glb`](../public/models/maya-tutor.glb) serwowany pod `/models/maya-tutor.glb`. |
| `viteKerykioPlugin.ts` | Centralny serwerowy API Gateway i obsługa routingu `/api/*` oraz `/health`. |
| `backend/` | Opcjonalny alternatywny serwer Python FastAPI (`server.py`, `requirements.txt`, `Dockerfile`). |
| `tests/` | Testy jednostkowe i integracyjne uruchamiane natywnie przez Node.js. |
| `docs_konkurs/` | Dokumentacja użytkowa, wdrożeniowa, konkursowa i techniczna. |

---

## 3. Frontend

Warstwa kliencka została zbudowana w **React 19** i **TypeScript** z użyciem **Vite 8** i **Tailwind CSS 4**:

- **Podział paczki (Code Splitting):** [`vite.config.ts`](../vite.config.ts) rozdziela ciężkie biblioteki na osobne paczki (`vendor-three`, `vendor-katex`, `vendor-motion`, `vendor-elevenlabs`, `vendor-icons`, `vendor-react`), a widoki ładują się leniwie poprzez `retryableLazy` (`src/utils/lazyWithRetry.tsx`).
- **Bezpieczeństwo renderowania treści:** wzory matematyczne LaTeX przetwarzane są przez **KaTeX** z flagą `trust: false` (`src/utils/safeKatexRenderer.ts`), bez wykonywania niezweryfikowanych makr czy skryptów.
- **Generowanie materiałów edukacyjnych po stronie klienta:** `src/services/fileGenerationService.ts` buduje dokumenty **DOCX**, **XLSX**, **PPTX** (przy użyciu `zipBuilder.ts`) oraz **PDF** z kontrolą limitu plików przez `/api/files/quota` i `/api/files/record-generation`.
- **Dostępność i personalizacja wyglądu:** obsługa trzech wariantów motywu (`Ciemny Deep Space`, `Jasny`, `Systemowy`), wysokiego kontrastu, skali czcionek, redukcji animacji (`reducedMotion` / `deletedMotion`), wbudowanego lektora ARIA oraz nakładki pomocy kontekstowej *Liquid Glass*.
- **Izolacja trybów:** `src/services/modeIsolation.ts` oddziela tryb bez personalizacji od kont trwałych, zapobiegając zapisywaniu danych sesji tymczasowych na serwerze.

---

## 4. Backend i warstwa serwerowa

Głównym backendem aplikacji jest wtyczka Vite `kerykioApiPlugin()` zdefiniowana w [`viteKerykioPlugin.ts`](../viteKerykioPlugin.ts). Przechwytuje ona wszystkie żądania `/api/*`, `/api` oraz `/health` zarówno na serwerze deweloperskim (`vite`), jak i w serwerze podglądu produkcyjnego (`vite preview` / `npm start`).

Kluczowe komponenty po stronie serwera (`src/server/`):
- `accountIdentityStore.ts` — zarządzanie kontami, sesjami urządzeń i weryfikacją klucza odzyskiwania.
- `canonicalAccountStore.ts` — jednolity stan konta (profil, rozmowy, fiszki, quizy, plany nauki, historia, statystyki, pamięć AI) współdzielony między wszystkimi urządzeniami użytkownika.
- `accountSyncBroker.ts` — dystrybucja zdarzeń zmian konta w czasie rzeczywistym do aktywnych klientów SSE.
- `devicePairingStore.ts` — obsługa jednorazowych tokenów parowania urządzeń za pomocą kodu QR.
- `personalizationBrain.ts`, `conversationMemoryManager.ts`, `adaptiveLearningEngine.ts`, `activityEventProcessor.ts` — wyliczanie kontekstu edukacyjnego, zarządzanie pamięcią AI, adaptacją trudności i zdarzeniami aktywności.
- `voicePersonalizationManager.ts` — kontekst personalizacji sesji głosowych ElevenLabs oraz weryfikacja podpisów webhooków.
- `judgeDemoGenerator.ts` — generator danych demonstracyjnych dla odizolowanego Konta dla sędziego.
- `presentationConfig.ts` — kontrola flagi `KERYKIO_PRESENTATION_MODE_ENABLED` (domyślnie `false`).
- `cloudPersistencePolicy.ts` — wybór katalogu zapisu, klasyfikacja trwałości środowiska, logi audytowe i polityka retencji.

Opcjonalny `backend/server.py` (FastAPI) udostępnia jedynie wybrane trasy (`/api/health`, `/api/chat/stream`, `/api/tutor/stream`, `/api/files/quota`, `/api/files/record-generation`, `/api/chat/generate-image`) i nie zawiera systemu kont, pamięci ani synchronizacji SSE.

---

## 5. API i endpointy

Wszystkie poniższe trasy obsługiwane są przez centralny API Gateway w `viteKerykioPlugin.ts`:

### Diagnostyka i status
- `GET /api/health`, `GET /health` — stan serwera, aktywny dostawca/model AI oraz status trwałości katalogu danych (`persistence`).
- `GET /api/ai/status` — dostępność konfiguracji API po stronie serwera.

### Autoryzacja, konta i urządzenia
- `POST /api/auth/activate-uid` — rejestracja nowego bezhasłowego konta (`User ID` + `Klucz odzyskiwania`).
- `POST /api/auth/restore-uid` — logowanie / odtworzenie konta na podstawie `User ID` i klucza odzyskiwania.
- `POST /api/auth/judge-demo`, `GET /api/auth/judge-demo/status` — tworzenie odizolowanego konta demonstracyjnego dla sędziego i status funkcji.
- `GET /api/auth/me`, `GET /api/auth/session`, `GET /api/auth/bootstrap`, `POST /api/auth/logout`, `DELETE /api/auth/account` — obsługa bieżącej sesji, inicjalizacji i usunięcia konta.
- `POST /api/auth/recovery-key/rotate` — rotacja klucza odzyskiwania.
- `GET /api/auth/devices`, `PATCH /api/auth/devices/:id`, `POST /api/auth/devices/revoke`, `POST /api/auth/devices/revoke-others` — podgląd i zarządzanie sesjami podłączonych urządzeń.
- `POST /api/auth/pairing/create`, `POST /api/auth/pairing/claim`, `POST /api/auth/pairing/exchange` — parowanie nowego urządzenia kodem QR.
- `GET/PATCH /api/auth/tutorial` — stan samouczka produktu.
- `POST /api/auth/login`, `/api/auth/register`, `/api/auth/verify`, `/api/auth/forgot-password`, `/api/auth/reset-password` — obsługa starszych przepływów kompatybilnościowych.

### Czat AI, Deep Research, wizja i pliki
- `POST /api/chat/stream` — strumieniowana odpowiedź Czatu AI (metoda sokratejska, historia, załączniki, URL, Deep Research).
- `POST /api/chat/research` — pogłębione wyszukiwanie źródeł (Wikipedia, DuckDuckGo).
- `POST /api/chat/generate-image` — generowanie ilustracji edukacyjnych przez OpenAI Images API.
- `POST /api/chat/questioning/generate`, `POST /api/chat/questioning/evaluate` — generowanie i ocena pytań w trybie przepytywania.
- `POST /api/chat/feedback` — zapis oceny odpowiedzi AI.
- `POST /api/chat/share`, `GET /api/chat/share` — udostępnianie i odczyt udostępnionej rozmowy.
- `POST /api/vision/analyze` — analiza przesłanych obrazów i zrzutów ekranu.
- `GET /api/files/quota`, `POST /api/files/record-generation` — kontrola limitu 5 wygenerowanych plików edukacyjnych na użytkownika.

### Tutor Maya i obsługa głosu
- `GET/POST /api/tutor/engine` — odczyt i zmiana silnika konwersacyjnego (`kerykio` lub `elevenlabs`) z blokadą w trakcie praktyki językowej.
- `POST /api/tutor/stream` — strumieniowanie odpowiedzi tekstowej Tutora dla wbudowanego silnika Kerykio Learn.
- `GET /api/tutor/maya/capabilities`, `POST /api/tutor/maya/mode` — możliwości i przełączanie trybu `STANDARD_MAYA` / `MAYA_LANGUAGE_PRACTICE`.
- `POST /api/tutor/maya/session`, `POST /api/tutor/maya/session/finalize`, `POST /api/tutor/maya/webhook` — wydawanie tokena / podpisanego URL sesji ElevenLabs Conversational AI, finalizacja sesji i odbiór webhooków.
- `GET /api/voice/presets`, `POST /api/voice/tts` — lista profili głosowych i synteza mowy TTS.

### Moduł Nauka, cele i szkoły
- `POST /api/contextual/generate-quiz`, `POST /api/contextual/evaluate-open-answer`, `POST /api/contextual/explain-question`, `POST /api/contextual/generate-flashcards` — generowanie i weryfikacja quizów oraz fiszek.
- `POST /api/learning/generate-material`, `POST /api/learning/plan`, `POST /api/learning/send-plan-email` — generowanie materiałów, planów nauki i wysyłka podsumowania.
- `GET/POST /api/learning/events`, `GET /api/learning/proficiency` — zdarzenia edukacyjne i poziom opanowania tematów.
- `POST /api/goals/generate`, `GET/POST /api/schools/search` — generowanie celów oraz wyszukiwanie w bazie polskich szkół i uczelni.

### Pomoc i Tech Support
- `POST /api/help/refine-query`, `POST /api/help/guide`, `POST /api/help/deepen-step`, `POST /api/help/deepen-card`, `POST/GET /api/help/share` — poradniki krok po kroku i udostępnianie.
- `GET /api/support/common-problems`, `GET/POST /api/support/signals`, `POST /api/support/validate-input`, `POST /api/support/diagnosis`, `POST /api/support/deepen-hypothesis`, `POST /api/support/deepen`, `POST /api/support/deepen-step`, `POST /api/support/reevaluate-causes`, `POST /api/support/alternative-step-fix` — pełny cykl diagnostyki technicznej.
- `GET/DELETE /api/support/records`, `/api/support/records/:id`, `/api/support/rename`, `/api/support/status`, `/api/support/save`, `/api/support/saved`, `/api/support/share`, `/api/support/step-progress` — zapis, status i udostępnianie raportów diagnostycznych.

### Profil, pamięć, synchronizacja, prywatność i prezentacja
- `GET/PUT/PATCH /api/profile`, `GET/PUT/PATCH /api/preferences` — dane profilu ucznia i preferencje.
- `GET /api/personalization/context`, `GET /api/personalization/status` — bieżący kontekst adaptacyjny użytkownika.
- `GET/POST/PATCH/DELETE /api/memory*` (`/api/memory`, `/api/memory/clear`, `/api/memory/toggle`, `/api/memory/candidates`, `/api/memory/candidates/evaluate`) — zarządzanie pamięcią AI.
- `GET /api/conversations/persistence-policy`, `POST /api/conversations/upsert`, `POST /api/conversations/rename` — trwałość i synchronizacja rozmów.
- `POST /api/activity/events` — rejestracja aktywności edukacyjnej.
- `GET/POST /api/user/data`, `POST /api/user/data/clear`, `POST /api/user/sync`, `GET /api/user/sync/stream`, `GET/POST /api/user/avatar` — pełny stan konta, synchronizacja różnicowa oraz kanał SSE na żywo.
- `GET /api/account/backup`, `POST /api/account/backup/restore` — eksport i przywracanie kopii zapasowej konta.
- `GET /api/privacy/data-governance`, `GET /api/privacy/retention-policy` — informacje o retencji i ochronie danych.
- `POST /api/session/clear` — czyszczenie danych sesji tymczasowej.
- `GET /api/presentation/status`, `POST /api/presentation/session` — autoryzacja opcjonalnego trybu prezentacyjnego.

---

## 6. Integracje AI

- **OpenAI API (`OPENAI_API_KEY`):** główny silnik dla strumieniowanego Czatu AI, Tutora w trybie Kerykio Learn, generowania strukturalnych odpowiedzi JSON (plany nauki, fiszki, quizy, poradniki Pomocy, diagnozy Tech Support, ekstrakcja wspomnień), analizy obrazów/dokumentów oraz generowania grafik edukacyjnych (`gpt-image-1-mini` z listą modeli zapasowych). Domyślny model tekstowy to `gpt-4o-mini` (konfigurowalny przez `OPENAI_MODEL`).
- **Walidacja jakości treści AI:** wygenerowane quizy i fiszki przechodzą weryfikację spójności w `src/services/contentVerification.ts` (odfiltrowanie pytań ze sprzecznym kluczem odpowiedzi lub niespójnym wyjaśnieniem).
- **ElevenLabs (`ELEVENLABS_API_KEY`):** obsługa sesji głosowych w czasie rzeczywistym (Conversational AI token / signed URL dla `STANDARD_MAYA` oraz `MAYA_LANGUAGE_PRACTICE`) i streamingowego TTS w `/api/voice/tts`.
- **Google Gemini API (`GEMINI_API_KEY`):** opcjonalna integracja wykorzystywana w głównym API Gateway jako drugi poziom fallbacku TTS (`/api/voice/tts`), a w opcjonalnym serwerze `backend/server.py` jako alternatywny dostawca LLM (`gemini-2.5-flash`).
- **Deep Research:** serwer pobiera skróty encyklopedyczne z API Wikipedii (`pl.wikipedia.org`) oraz odpowiedzi z DuckDuckGo Instant Answer API, przekazując modelowi AI zweryfikowane źródła.

---

## 7. Obsługa głosu i dostępności głosowej

1. **Rozmowa głosowa z Tutorem Mayą (`mayaLiveService.ts`):**
   - **Silnik Kerykio Learn (domyślny):** ciągłe rozpoznawanie mowy w przeglądarce (`SpeechRecognition` / `webkitSpeechRecognition`) + strumieniowane odpowiedzi z `/api/tutor/stream` + synteza mowy przez `/api/voice/tts`.
   - **Silnik ElevenLabs Conversational AI:** dwukierunkowa sesja WebRTC/WebSocket przez `@elevenlabs/react` i `@elevenlabs/client`. Tryb **Praktyka językowa** (`MAYA_LANGUAGE_PRACTICE`) blokuje zmianę silnika po stronie serwera (`ENGINE_LOCKED_IN_LANGUAGE_PRACTICE`, HTTP 409) do czasu zakończenia tego trybu.
2. **Kaskada syntezy mowy TTS w `/api/voice/tts`:**
   - Krótkie próbki są buforowane w pamięci serwera (`serverTtsSampleCache`).
   - **Poziom 1:** ElevenLabs Streaming TTS (gdy skonfigurowano `ELEVENLABS_API_KEY` i brak aktywnego cooldownu).
   - **Poziom 2:** Google Gemini TTS (gdy skonfigurowano `GEMINI_API_KEY`).
   - **Poziom 3:** Microsoft Edge Neural TTS przez pakiet `msedge-tts` (`pl-PL-ZofiaNeural` / `en-US-JennyNeural`, bez wymaganego klucza API).
   - **Poziom 4 (kliencki w `speechService.ts`):** przeglądarkowe `window.speechSynthesis` w razie niedostępności TTS serwerowego.
3. **Wbudowany lektor głosowy ARIA (`screenReaderService.ts`):**
   - Działa obok standardowych regionów `aria-live="polite"` i `aria-live="assertive"` (dla NVDA, JAWS i VoiceOver).
   - Wykorzystuje wyłącznie bezpłatne, lokalne **Web Speech API** przeglądarki (`window.speechSynthesis`), nie generuje kosztów zewnętrznych API i odczytuje etykiety elementów wskazanych klawiaturą (`Tab`), kursorem oraz zmiany stanów/widoków.

---

## 8. Pamięć i przechowywanie danych

- **Katalog danych (`resolveKerykioDataDir`):** kolejność wyboru zmiennych to `KERYKIO_DATA_DIR`, `DATA_DIR`, `RENDER_DISK_PATH`, a w razie ich braku lokalny podkatalog `backend_data/` (wykluczony w `.gitignore`).
- **Izolacja per konto i atomowy zapis:** każde konto ma własny katalog w `users/<userId>/`, zapisywany atomowo przez `atomicFileWrite.ts` (zapis tymczasowy + podmiana).
- **Pamięć AI i ochrona PII:** wspomnienia zapisywane są w `memory.json` danego konta. Funkcja `detectSensitiveMemoryContent` blokuje utrwalanie wrażliwych danych (np. numerów PESEL, kart, haseł, kluczy czy adresów) w długoterminowej pamięci AI.
- **Synchronizacja multi-device:** `AccountSyncBroker` rozgłasza zmiany na otwartych połączeniach SSE (`/api/user/sync/stream`), a `accountSyncMerge.ts` scala kolekcje z zachowaniem rekordów usuniętych (tombstone'ów).
- **Tryb bez personalizacji i środowisko chmurowe:** sesje tymczasowe działają wyłącznie w przeglądarce bez zapisu na serwerze. W środowiskach z ulotnym systemem plików (np. darmowy plan Render) `inspectPersistenceEnvironment` zwraca status `ephemeral_cloud_warning` — do trwałego utrzymania kont między restartami wymagany jest podmontowany wolumen dyskowy (`KERYKIO_DATA_DIR=/var/data/kerykio`).

---

## 9. System autoryzacji

- **Model bezhasłowy:** rejestracja przez `/api/auth/activate-uid` generuje unikalny identyfikator `User ID` (`KL-UID-...`) oraz `Klucz odzyskiwania`.
- **Przechowywanie poświadczeń:** klucz odzyskiwania nie jest przechowywany w postaci jawnej — na serwerze zapisywany jest skrót PBKDF2-SHA512 (100 000 iteracji z losową solą) weryfikowany przy logowaniu przez `crypto.timingSafeEqual`.
- **Sesje urządzeń:** po uwierzytelnieniu serwer wystawia token sesyjny (`kst_...`), przechowuje jego skrót SHA-256 powiązany z `deviceId` i ustawia ciasteczka `HttpOnly`, `SameSite=Lax` (oraz `Secure` na połączeniach HTTPS) ważne przez 30 dni.
- **Parowanie kodem QR:** `devicePairingStore.ts` generuje krótkotrwałe, jednorazowe tokeny parowania i URL parowania (z opcjonalnym `KERYKIO_PUBLIC_ORIGIN` lub automatycznym wykryciem adresu w sieci LAN dla testów lokalnych).
- **Konto dla sędziego:** przy `KERYKIO_JUDGE_DEMO_ENABLED=true` jedno kliknięcie tworzy niezależne, izolowane konto demonstracyjne z gotową historią, fiszkami, quizami, planem nauki i statystykami.

---

## 10. Model 3D Maya i jego ładowanie

- **Plik zasobu:** `public/models/maya-tutor.glb` (glTF 2.0, 73 kości szkieletu, 51 morph targets ARKit do synchronizacji ust i mimiki).
- **Pochodzenie:** model został przygotowany na bazie gotowej postaci w **MetaPerson Creator (Avatar SDK)** w ramach bezpłatnego planu i dostosowany do aplikacji Kerykio Learn. Warunki jego wykorzystania wynikają z warunków dostawcy narzędzia MetaPerson Creator; dokumentacja nie przypisuje autorstwa bazy postaci autorowi aplikacji ani nie deklaruje niepotwierdzonych licencji (takich jak MIT czy CC0) bądź nieograniczonych praw do redystrybucji.
- **Ładowanie na żądanie (`src/services/tutor3dModelLoader.ts`):**
  - Model nie jest pobierany przy starcie aplikacji ani w trybie 2D — pobieranie uruchamia się dopiero po otwarciu widoku 3D (`fetchTutor3dModelBuffer`).
  - Pobrany bufor trafia do pamięci RAM oraz Cache Storage (`kerykio-3d-models-v1`), co eliminuje ponowne pobieranie ~20 MB pliku między sesjami.
  - Podczas parsowania w `parsePreparedTutor3dScene` dla trybów portretowych ukrywane są siatki dolnej części ubioru (`outfit_bottom`, `outfit_shoes`) bez modyfikacji samego pliku GLB.
- **Renderowanie i kadry (`TutorAvatar3D.tsx`):**
  - Trzy konfiguracje kamery w `src/utils/tutor3dModelConfig.ts`: głowa i szyja (`head`), portret górnej połowy ciała (`body` wariant 1) oraz pełna sylwetka (`body` wariant 2).
  - Ruch rąk, postawa, mikroekspresje i mruganie obsługuje `MajaCharacterController`, a synchronizację ust z pasmami audio — `tutor3dLipSync.ts`.
- **Tryb awaryjny 2D:** jeśli przeglądarka/urządzenie nie obsługuje WebGL, wystąpi utrata kontekstu WebGL albo pobieranie/parsowanie GLB zakończy się błędem, `TutorAvatar3D` wywołuje `onFallbackTo2D` i płynnie przełącza tutorkę na lekki komponent 2D (`TutorAvatar.tsx`).

---

## 11. Mechanizmy bezpieczeństwa

- **Izolacja sekretów:** klucze API dostawców AI i TTS odczytywane są wyłącznie przez backend (`loadApiConfig()`), nigdy nie trafiają do kodu bundla klienckiego ani nie są zwracane w odpowiedziach `/api/*`.
- **Walidacja `Origin` / CORS i nagłówki HTTP:** `securityHardening.ts` weryfikuje nagłówek `Origin` względem hosta żądania i hostów lokalnych (bez `Access-Control-Allow-Origin: *` przy uwierzytelnionych żądaniach) oraz ustawia `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` i `Referrer-Policy: no-referrer`.
- **Rate limiting i limity payloadu:** centralna tabela `AI_RATE_LIMIT_POLICIES` ogranicza liczbę żądań POST na minutę zarówno per konto/aktor, jak i per IP klienta; parser żądań ogranicza rozmiar ciała JSON do 30 MB (`MAX_JSON_BODY_BYTES`).
- **Ochrona SSRF (`ssrfProtection.ts`):** pobieranie stron internetowych w Czacie AI akceptuje wyłącznie publiczne adresy HTTP(S), rozwiązuje DNS przed połączeniem, blokuje sieci prywatne/loopback/link-local/metadane chmurowe i bezpiecznie weryfikuje przekierowania.
- **Ochrona XSS / KaTeX i izolacja danych:** wzory matematyczne renderowane są z `trust: false`; tryb tymczasowy nie zapisuje się w pamięci serwerowej; wykrywacz PII chroni pamięć AI; weryfikacja spoofingu tożsamości i bezpieczne ścieżki chronią izolację plików użytkowników.
- **Tryb prezentacyjny:** endpointy `/api/presentation/*` wymagają jawnego włączenia `KERYKIO_PRESENTATION_MODE_ENABLED=true` po stronie serwera oraz aktywnej autoryzowanej sesji (w produkcji flaga ma wartość `false`).

---

## 12. Konfiguracja środowiska

| Zmienna środowiskowa | Domyślnie / Źródło | Opis |
| :--- | :--- | :--- |
| `OPENAI_API_KEY` | wymagana (`.env` / panel hosta) | Klucz API OpenAI dla głównych funkcji AI. |
| `OPENAI_MODEL` | `gpt-4o-mini` | Model tekstowy OpenAI używany przez API Gateway. |
| `GEMINI_API_KEY` | opcjonalna | Klucz Google Gemini (fallback TTS w API Gateway / LLM w `backend/server.py`). |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Nazwa modelu Gemini. |
| `ELEVENLABS_API_KEY` | opcjonalna | Klucz API ElevenLabs (Conversational AI i Streaming TTS). |
| `ELEVENLABS_MODEL` | `eleven_turbo_v2_5` | Model syntezy mowy ElevenLabs. |
| `ELEVENLABS_AGENT_ID` | opcjonalna | ID agenta ElevenLabs dla trybu *Standardowa Maya*. |
| `ELEVENLABS_LANGUAGE_PRACTICE_AGENT_ID` | opcjonalna | ID agenta ElevenLabs dla trybu *Praktyka językowa*. |
| `PORT` | `5173` (lokalnie) / `10000` (Render/Docker) | Port nasłuchu serwera HTTP/HTTPS. |
| `KERYKIO_DATA_DIR` | `backend_data/` (Docker: `/var/data/kerykio`) | Katalog zapisu kont, sesji i danych aplikacji (alternatywnie `DATA_DIR` lub `RENDER_DISK_PATH`). |
| `KERYKIO_PUBLIC_ORIGIN` | puste | Jawny publiczny origin używany w generowanych linkach parowania QR. |
| `KERYKIO_JUDGE_DEMO_ENABLED` | `true` | Udostępnia przycisk *Konto dla sędziego* na ekranie startowym. |
| `KERYKIO_PRESENTATION_MODE_ENABLED` | `false` | Odblokowuje tryb prezentacyjny (zalecane `false` w produkcji). |
| `NODE_ENV` | `production` (w kontenerze/Render) | Środowisko uruchomieniowe Node.js; wyłącza lokalny certyfikat `basicSsl` w produkcji. |
| `JWT_SECRET` | `generateValue: true` w `render.yaml` | Sekret konfiguracyjny środowiska wdrożeniowego Render. |

---

## 13. Budowanie aplikacji i weryfikacja

- **Instalacja zależności:** `npm ci`
- **Kompilacja TypeScript i build Vite:** `npm run build` (wykonuje `tsc -b && vite build`) — wynik trafia do katalogu `dist/`, w tym zasób statyczny `dist/models/maya-tutor.glb`.
- **Analiza statyczna:** `npm run lint` (`oxlint`).
- **Testy automatyczne:** `npm test` (uruchamia zestaw testów `.test.ts` przez `node --experimental-strip-types --test`).

---

## 14. Uruchomienie produkcyjne

### Bezpośrednio w Node.js
```bash
npm ci
npm run build
npm start
```
Komenda `npm start` uruchamia `vite preview` wraz z `kerykioApiPlugin()` na porcie `5173` (lub wskazanym w `PORT`), z wyłączonym lokalnym `basicSsl` (ruch HTTPS obsługuje zewnętrzny reverse proxy, np. Render).

### Kontener Docker ([`Dockerfile`](../Dockerfile))
Wieloetapowy obraz oparty na `node:20-alpine`:
1. Etap `builder`: instaluje zależności przez `npm ci` i wykonuje `npm run build`.
2. Etap `runner`: ustawia `NODE_ENV=production`, `PORT=10000`, `HOST=0.0.0.0`, `KERYKIO_DATA_DIR=/var/data/kerykio`, uruchamia aplikację jako nieuprzywilejowany użytkownik `node` komendą `npm run preview` i eksponuje wolumen `/var/data/kerykio` (pliki deweloperskie, `.env` i `backend_data` są wykluczone przez [`.dockerignore`](../.dockerignore)).

### Platforma Render ([`render.yaml`](../render.yaml))
- **Build Command:** `npm install && npm run build`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health`
- **Trwałość danych:** na planie `free` system plików jest ulotny (konta przetrwają do restartu kontenera); aby zachować trwałą bazę kont między deployami, należy podłączyć Persistent Disk i odkomentować konfigurację `disk` + `KERYKIO_DATA_DIR=/var/data/kerykio` w `render.yaml`.
