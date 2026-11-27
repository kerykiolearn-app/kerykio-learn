# Kerykio Learn

**Inteligentny Asystent Edukacyjny AI wspierający aktywną naukę, zrozumienie materiału i dostępność cyfrową**  
*Projekt konkursowy: **„Sztuczna inteligencja wśród nas”** — Wydział Informatyki Uniwersytetu w Białymstoku (UwB 2026)*

---

## Dokumentacja konkursowa (`docs_konkurs/`)

Wszystkie dokumenty wymagane regulaminem konkursu znajdują się w katalogu [`docs_konkurs/`](./docs_konkurs/):

1. **[Opis funkcjonalności (max 1 strona A4)](./docs_konkurs/1_OPIS_FUNKCJONALNOSCI.md)** — zwięzłe podsumowanie problemu edukacyjnego, kluczowych funkcji, roli AI oraz stosu technologicznego.
2. **[Instrukcja kompilacji i uruchomienia](./docs_konkurs/2_INSTRUKCJA_KOMPILACJI_I_URUCHOMIENIA.md)** — wymagania wstępne, konfiguracja `.env`, budowanie (`npm run build`), uruchamianie lokalne, Docker oraz sekcja **Wersja online (Render)**.
3. **[Instrukcja użytkownika](./docs_konkurs/3_INSTRUKCJA_UZYTKOWNIKA.md)** — przewodnik po trybach startowych (w tym **Koncie dla sędziego**), modułach aplikacji oraz przykładowym scenariuszu użycia.

---

## Najważniejsze możliwości aplikacji

- **Czat AI (metoda sokratejska):** strumieniowe odpowiedzi AI, bezpieczne renderowanie wzorów matematycznych KaTeX (`trust: false`), interaktywne wykresy funkcji (eksport SVG/PNG/JPEG), analiza plików i linków WWW (z ochroną SSRF), tryb *Deep Research* oraz synteza mowy.
- **Tutor Maya (3D / 2D Live AI):** interaktywny awatar 3D w Three.js z synchronizacją ust i mimiki, dwukierunkowe rozmowy głosowe w czasie rzeczywistym (ElevenLabs Conversational AI) oraz dedykowany tryb ćwiczeń językowych.
- **Nauka (Active Recall):** adaptacyjne plany nauki, odwracane fiszki z oceną opanowania, wielotypowe quizy z weryfikacją klucza odpowiedzi oraz rejestr błędów do powtórki.
- **Pomoc i Tech Support:** przewodniki krok po kroku dla początkujących użytkowników oraz strukturalna diagnostyka problemów technicznych z przekazaniem kontekstu do Czatu AI.
- **Multi-Device, prywatność i dostępność:** bezhasłowe konta (User ID + Klucz odzyskiwania), synchronizacja na żywo (SSE) i parowanie telefonu kodem QR, tryb bez personalizacji, **Konto dla sędziego** (1 kliknięcie), motywy ciemny/jasny, wysoki kontrast, pomoc kontekstowa *Liquid Glass* (`?`) i wsparcie dla czytników ekranu.

---

## Stos technologiczny

| Warstwa | Technologie |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS 4, Framer Motion, Three.js (GLB), KaTeX, Lucide Icons, `jsQR` |
| **Backend / API Gateway** | Node.js (centralny middleware w `viteKerykioPlugin.ts`), SSE (`AccountSyncBroker`), moduły bezpieczeństwa (SSRF, rate limiting, CORS/Origin) |
| **Sztuczna inteligencja** | OpenAI API (`gpt-4o-mini`), ElevenLabs Conversational AI, Edge Neural TTS, opcjonalny Google Gemini API |
| **Wdrożenie** | Docker (wieloetapowy `Dockerfile`), Render (`render.yaml`) |

---

## Szybki start

```bash
# 1. Klonowanie repozytorium
git clone https://github.com/kerykiolearn-app/kerykio-learn.git
cd kerykio-learn

# 2. Instalacja zależności
npm ci

# 3. Konfiguracja zmiennych środowiskowych (uzupełnij własny klucz OPENAI_API_KEY w .env)
cp .env.example .env

# 4. Kompilacja wersji produkcyjnej
npm run build

# 5. Uruchomienie wersji produkcyjnej (http://localhost:5173)
npm start
```

Szczegółowe instrukcje (w tym tryb deweloperski HTTPS `npm run dev`, Docker oraz link do wersji online na Renderze) znajdują się w [docs_konkurs/2_INSTRUKCJA_KOMPILACJI_I_URUCHOMIENIA.md](./docs_konkurs/2_INSTRUKCJA_KOMPILACJI_I_URUCHOMIENIA.md).

---

## Bezpieczeństwo i prywatność

- Plik `.env` (klucze API) oraz katalog `backend_data/` są wykluczone w `.gitignore` i nigdy nie trafiają do repozytorium.
- Wszystkie wywołania modeli AI przechodzą przez serwerowy API Gateway z ochroną przed nadużyciami (rate limiting), ochroną SSRF dla analizy linków WWW oraz bezpiecznym renderowaniem wzorów KaTeX (`trust: false`).

---

## Zewnętrzne zasoby i model 3D Mayi

- Model 3D postaci Tutora Mayi (`public/models/maya-tutor.glb`) został przygotowany i dostosowany przy użyciu narzędzia **MetaPerson Creator (Avatar SDK)** — źródło technologii: [Avatar SDK / MetaPerson Creator](https://avatarsdk.com/).
- Model jest wykorzystywany jako element demonstracyjny w niekomercyjnej aplikacji edukacyjnej **Kerykio Learn**, zgłaszanej do konkursu **„Sztuczna inteligencja wśród nas”** (Uniwersytet w Białymstoku).
- Wszelkie prawa do zewnętrznych technologii, narzędzi i zasobów pozostają przy ich odpowiednich właścicielach.
- Umieszczenie pliku modelu w repozytorium projektu nie oznacza przeniesienia praw autorskich ani licencyjnych do niego na autora aplikacji.
