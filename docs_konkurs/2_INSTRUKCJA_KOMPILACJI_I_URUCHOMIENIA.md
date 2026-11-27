# Kerykio Learn — Instrukcja kompilacji i uruchomienia

Dokument opisuje krok po kroku sposób skompilowania kodu źródłowego oraz uruchomienia aplikacji **Kerykio Learn** lokalnie (w trybie produkcyjnym i deweloperskim), w kontenerze Docker oraz w wersji online.

---

## 1. Wersja online (Hosting Render)

Najprostszy sposób przetestowania aplikacji bez instalacji lokalnej (z pełnym certyfikatem HTTPS — działają od razu kamera QR, mikrofon i Tutor Maya na komputerze oraz telefonie):

- **Adres aplikacji online:** `[WKLEJ TUTAJ LINK DO RENDER, np. https://kerykio-learn.onrender.com]`

> **Wskazówka dla Jury:** Na ekranie startowym można kliknąć przycisk **„Konto dla sędziego”**, który jednym kliknięciem tworzy odizolowane konto demonstracyjne wypełnione przykładową historią rozmów, fiszkami, quizami, planem nauki i statystykami.

---

## 2. Wymagania wstępne (uruchomienie lokalne)

- **Node.js:** wersja **20 LTS** lub nowsza (zalecana **22 LTS** / **24+**; sprawdzisz komendą `node -v`).
- **npm:** wersja **10+** (instalowany razem z Node.js; sprawdzisz komendą `npm -v`).
- **Przeglądarka internetowa:** aktualna wersja Google Chrome, Microsoft Edge, Firefox lub Safari.
- **Klucz API AI:** klucz **OpenAI API** (`OPENAI_API_KEY`, wymagany do czatu, fiszek, quizów i planów nauki) oraz opcjonalnie klucz **ElevenLabs** (`ELEVENLABS_API_KEY` + ID agentów) dla rozmowy głosowej Tutor Maya Live.

---

## 3. Pobranie kodu źródłowego

### Opcja A — Rozpakowanie archiwum ZIP (z Dysku Google)
Rozpakuj dostarczony plik `Kerykio_Learn_Konkurs_UwB.zip` do dowolnego folderu i otwórz w nim terminal (PowerShell / CMD / Bash).

### Opcja B — Klonowanie z publicznego repozytorium GitHub
```bash
git clone https://github.com/kerykiolearn-app/kerykio-learn.git
cd kerykio-learn
```

---

## 4. Instalacja zależności

W katalogu głównym projektu uruchom:

```bash
npm ci
```
*(Alternatywnie, jeśli nie używasz lockfile: `npm install`).*

---

## 5. Konfiguracja zmiennych środowiskowych (`.env`)

1. Skopiuj plik szablonu `.env.example` do nowego pliku `.env`:
   - **Windows (PowerShell):**
     ```powershell
     Copy-Item .env.example .env
     ```
   - **Linux / macOS:**
     ```bash
     cp .env.example .env
     ```
2. Otwórz plik `.env` w edytorze tekstu i uzupełnij własne klucze API:
   ```env
   OPENAI_API_KEY=sk-twoj-klucz-openai
   OPENAI_MODEL=gpt-4o-mini

   # Opcjonalnie dla Tutor Maya Live (ElevenLabs Conversational AI):
   ELEVENLABS_API_KEY=twoj-klucz-elevenlabs
   ELEVENLABS_AGENT_ID=agent_2301m7qfdp09ez4akgydte8pkgvf
   ELEVENLABS_LANGUAGE_PRACTICE_AGENT_ID=agent_6401m6h42zgze17ammyt3fw0g28j

   KERYKIO_JUDGE_DEMO_ENABLED=true
   KERYKIO_PRESENTATION_MODE_ENABLED=false
   ```

> Klucze API są odczytywane wyłącznie po stronie serwera (Node.js API Gateway) i nigdy nie trafiają do kodu wykonywanego w przeglądarce.

---

## 6. Kompilacja wersji produkcyjnej (Build)

Aby sprawdzić typy TypeScript i zbudować zoptymalizowaną wersję produkcyjną (katalog `dist/`):

```bash
npm run build
```

Komenda wykonuje `tsc -b && vite build`. Po pomyślnym zakończeniu w katalogu `dist/` znajdują się skompilowane i zminifikowane zasoby gotowe do uruchomienia.

---

## 7. Uruchomienie aplikacji

### Tryb produkcyjny (zalecany do oceny wersji skompilowanej)
```bash
npm start
```
Serwer uruchomi zbudowaną wersję z katalogu `dist/` wraz z centralną bramą API pod adresem:
- **Lokalnie:** `http://localhost:5173` *(lub inny port ustawiony zmienną `PORT`)*

### Tryb deweloperski (z lokalnym HTTPS dla mikrofonu i kamery QR)
```bash
npm run dev
```
Serwer deweloperski Vite uruchomi się z samopodpisanym certyfikatem SSL pod adresem:
- **Lokalnie:** `https://localhost:5173` *(przy pierwszym wejściu zaakceptuj lokalny certyfikat w przeglądarce)*

### Weryfikacja działania serwera
Po uruchomieniu możesz otworzyć w przeglądarce endpoint diagnostyczny:
- `http://localhost:5173/api/health` (w trybie `npm start`) lub `https://localhost:5173/api/health` (w trybie `npm run dev`).
Poprawna odpowiedź zawiera `"status": "online"` oraz `"hasApiKey": true`.

---

## 8. Opcjonalne uruchomienie w Dockerze

Projekt zawiera gotowy wieloetapowy plik `Dockerfile`:

```bash
docker build -t kerykio-learn .
docker run -p 10000:10000 --env-file .env kerykio-learn
```
Aplikacja będzie dostępna pod adresem `http://localhost:10000`.
