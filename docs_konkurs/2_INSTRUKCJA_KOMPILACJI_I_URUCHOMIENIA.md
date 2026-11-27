# Kerykio Learn — Instrukcja kompilacji i uruchomienia

Krótki przewodnik krok po kroku dla komisji konkursowej. Prowadzi od pobrania potrzebnych programów do uruchomienia aplikacji **Kerykio Learn** na własnym komputerze.

---

## 1. Dostęp do aplikacji online

- Aplikacja **Kerykio Learn** jest udostępniona online pod adresem:
  - **Adres aplikacji online:** https://kerykio-learn-wsng.onrender.com/

### Informacja o działaniu hostingu Render

- Aplikacja jest hostowana na platformie **Render**.
- W przypadku bezpłatnego hostingu serwer może przechodzić w stan uśpienia po okresie braku aktywności.
- Pierwsze otwarcie aplikacji po takim okresie może wymagać krótkiego oczekiwania na ponowne uruchomienie usługi — nie jest to błąd aplikacji.
- Po wybudzeniu serwera aplikacja działa normalnie.

---

## 2. Uruchomienie lokalne

Poniższe kroki pozwalają uruchomić **Kerykio Learn** lokalnie na systemie Windows (PowerShell).

### Krok 1. Pobierz wymagane programy

Do uruchomienia aplikacji potrzebujesz:

1. **Node.js** — środowisko uruchomieniowe JavaScript (zawiera menedżer pakietów `npm`).
   - **Wymagana wersja:** `20.19.0` lub nowsza (z linii 20) albo `22.12.0` lub nowsza (zalecana wersja **LTS**).
   - **Pobierz z oficjalnej strony:** https://nodejs.org/
2. **Git** *(zalecany, opcjonalny)* — narzędzie do szybkiego pobrania projektu z GitHub. Jeśli wolisz pobrać projekt jako plik ZIP przez przeglądarkę, nie musisz instalować Git.
   - **Wymagana wersja:** dowolna aktualna wersja.
   - **Pobierz z oficjalnej strony:** https://git-scm.com/downloads
3. **Przeglądarka internetowa** — aktualna wersja Google Chrome, Microsoft Edge, Firefox lub Safari (obsługa WebGL umożliwia wyświetlanie awatara 3D Mayi; w razie jej braku aplikacja automatycznie przełącza się na tryb 2D).

> Python ani Docker **nie są wymagane** do uruchomienia aplikacji.

---

### Krok 2. Pobierz projekt z GitHub

Repozytorium projektu: https://github.com/kerykiolearn-app/kerykio-learn

**Sposób 1 — przez Git (najprostszy):**

Otwórz **PowerShell** w folderze, w którym chcesz zapisać projekt, i wklej poniższe polecenia:

```powershell
git clone https://github.com/kerykiolearn-app/kerykio-learn.git
cd kerykio-learn
```

**Sposób 2 — bez instalowania Git (pobranie ZIP):**

1. Wejdź na stronę https://github.com/kerykiolearn-app/kerykio-learn.
2. Kliknij zielony przycisk **Code**, a następnie **Download ZIP**.
3. Rozpakuj pobrane archiwum ZIP.
4. Wejdź do rozpakowanego folderu projektu, kliknij prawym przyciskiem myszy w pustym miejscu i wybierz **Otwórz w terminalu** (PowerShell).

---

### Krok 3. Zainstaluj zależności

Upewnij się, że okno **PowerShell** jest otwarte w głównym katalogu projektu (`kerykio-learn`), i uruchom:

```powershell
npm ci
```

*(Jeśli pojawi się błąd dotyczący pliku `package-lock.json`, użyj alternatywnie poniższej komendy):*

```powershell
npm install
```

Instalacja zależności Pythona **nie jest wymagana** — frontend i backend aplikacji działają w jednym środowisku Node.js.

---

### Krok 4. Przygotuj plik konfiguracyjny

W tym samym oknie **PowerShell** utwórz plik `.env` na podstawie szablonu `.env.example`:

```powershell
Copy-Item .env.example .env
```

*(Na systemach Linux / macOS użyj `cp .env.example .env`).*

Plik `.env` znajduje się teraz w głównym katalogu projektu (`kerykio-learn`). Otwórz go w Notatniku i uzupełnij potrzebne klucze:

- **Wymagany dla funkcji AI:**
  - `OPENAI_API_KEY` — wymagany do działania Czatu AI, analizy załączników i stron WWW, Deep Research, fiszek, quizów, planów nauki, Pomocy, Tech Support oraz wbudowanego silnika głosowego Tutora Mayi (**Kerykio Learn**).
  - Klucz można wygenerować na koncie OpenAI: https://platform.openai.com/api-keys
- **Opcjonalne (nie są wymagane do podstawowego uruchomienia):**
  - `ELEVENLABS_API_KEY` (oraz opcjonalnie `ELEVENLABS_AGENT_ID` i `ELEVENLABS_LANGUAGE_PRACTICE_AGENT_ID`) — potrzebne wyłącznie do opcjonalnego silnika głosowego **ElevenLabs** w module Tutor Maya. Klucz można wygenerować na: https://elevenlabs.io/app/settings/api-keys
  - `GEMINI_API_KEY` — opcjonalny dodatkowy poziom zapasowej syntezy mowy TTS. Klucz można wygenerować na: https://aistudio.google.com/apikey
- **Elementy działające bez dodatkowej konfiguracji kluczy:**
  - ekran powitalny i **Konto dla sędziego** (wypełnione przykładowymi danymi demonstracyjnymi),
  - cały interfejs, motywy, dostępność oraz wbudowany lektor głosowy ARIA (Web Speech API),
  - awatar 3D / 2D Tutora Mayi oraz wbudowana synteza mowy fallback (`msedge-tts`).

---

### Krok 5. Uruchom aplikację

Wystarczy **jedno okno PowerShell** w katalogu projektu — frontend i serwer API Gateway uruchamiają się razem w jednym procesie.

**Wariant A — wersja produkcyjna (zalecany):**

1. Skompiluj aplikację:

```powershell
npm run build
```

2. Uruchom serwer:

```powershell
npm start
```

3. Otwórz w przeglądarce adres: `http://localhost:5173`

**Wariant B — tryb deweloperski (lokalny HTTPS dla mikrofonu i kamery QR na telefonie w sieci LAN):**

```powershell
npm run dev
```

Otwórz w przeglądarce adres: `https://localhost:5173` *(przy pierwszym wejściu zaakceptuj lokalny certyfikat deweloperski)*.

**Zatrzymanie serwera:**

Aby zatrzymać aplikację, kliknij okno terminala i naciśnij **`Ctrl + C`** (w Windows w razie pytania potwierdź `T` lub `Y` i naciśnij `Enter`).

---

### Krok 6. Najczęstsze problemy

| Problem | Rozwiązanie |
| :--- | :--- |
| **Brak Node.js lub niezgodna wersja** | Sprawdź wersję komendą `node -v`. Zainstaluj Node.js `20.19.0+` lub `22.12.0+` (LTS) ze strony https://nodejs.org/ i otwórz nowe okno PowerShell. |
| **Błąd podczas instalacji pakietów (`npm ci`)** | Uruchom `npm install`. Jeśli nadal występuje błąd, sprawdź połączenie z internetem i upewnij się, że PowerShell jest otwarty w katalogu zawierającym `package.json`. |
| **Brak zależności lub błąd `dist` przy `npm start`** | Uruchom kolejno `npm ci`, następnie `npm run build`, a dopiero potem `npm start`. |
| **Błędny lub nieuzupełniony plik `.env`** | Upewnij się, że plik nazywa się dokładnie `.env` (nie `.env.txt`) i zawiera poprawny klucz `OPENAI_API_KEY`. Po zapisaniu zmian zrestartuj serwer (`Ctrl + C`, potem `npm start`). |
| **Problemy z kluczami API (brak odpowiedzi AI)** | Otwórz w przeglądarce `http://localhost:5173/api/health` i sprawdź, czy `"hasApiKey"` ma wartość `true`. Zweryfikuj ważność i saldo klucza OpenAI. Jeśli nie używasz ElevenLabs, pozostaw w Tutorze Maya domyślny silnik **Kerykio Learn**. |
| **Zajęty port `5173`** | Uruchom aplikację na innym porcie w PowerShell: `$env:PORT=5174; npm start` (wtedy otwórz `http://localhost:5174`). |

---

## 3. Informacje techniczne

- **Endpoint diagnostyczny:** `/api/health` (np. `http://localhost:5173/api/health`) zwraca stan serwera (`"status": "online"`), informację o aktywnym kluczu (`"hasApiKey"`) oraz status katalogu danych (`"persistence"`).
- **Wspólny serwer:** `npm start` i `npm run preview` uruchamiają ten sam proces `vite preview` z wbudowanym middleware API Gateway (`viteKerykioPlugin.ts`), nasłuchującym na wszystkich interfejsach (`host: true`, domyślny port `5173` lub wartość zmiennej `PORT`).
- **Testy i linter:** `npm run lint` uruchamia analizator `oxlint`; `npm test` uruchamia testy w Node.js Test Runner (wymaga Node.js `22.6+`; wcześniejszy audyt wykazał 798 testów: 757 zaliczonych i 41 niezaliczonych — część testów integracyjnych zależy od środowiska i konfiguracji zewnętrznych usług).
- **Opcjonalny Docker i backend Python:** w repozytorium znajdują się również opcjonalny `Dockerfile` (port `10000`, komenda `npm run preview`) oraz niezależny `backend/server.py` (FastAPI, port `8000`) — żaden z nich nie jest wymagany do standardowego uruchomienia aplikacji.
