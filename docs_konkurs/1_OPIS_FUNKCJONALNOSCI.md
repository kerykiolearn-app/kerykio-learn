# Kerykio Learn — Opis funkcjonalności aplikacji

**Konkurs:** „Sztuczna inteligencja wśród nas” — Wydział Informatyki Uniwersytetu w Białymstoku  
**Temat:** Aplikacja wspierająca edukację i dostępność cyfrową z wykorzystaniem sztucznej inteligencji

---

## Cel aplikacji i rozwiązywany problem

Współcześni uczniowie i samoucy często korzystają z prostych chatbotów podających gotowe odpowiedzi bez budowania trwałego zrozumienia, a osoby początkujące cyfrowo lub wymagające wsparcia dostępności napotykają bariery językowe i techniczne. **Kerykio Learn** zastępuje bierne „kopiuj–wklej” spójnym środowiskiem aktywnej nauki: tłumaczy zagadnienia metodą sokratejską, dopasowuje głębokość wyjaśnień do poziomu ucznia, trenuje pamięć metodą *Active Recall* i prowadzi naturalne rozmowy głosowe.

## Wartość edukacyjna i grupa docelowa

Aplikacja wspiera samodzielne rozumowanie, systematyczną powtórkę na własnych błędach oraz organizację nauki według podstawy programowej. **Grupa docelowa** obejmuje uczniów szkół podstawowych i średnich, maturzystów, studentów, samouków, a także osoby początkujące cyfrowo i użytkowników o szczególnych potrzebach dostępności (słabowidzących, korzystających z klawiatury lub czytników ekranu).

## Najważniejsze funkcje i innowacyjność

- **Czat AI (metoda sokratejska):** strumieniowe odpowiedzi, bezpieczne wzory matematyczne KaTeX (`trust: false`), interaktywne wykresy funkcji (eksport SVG/PNG/JPEG), analiza obrazów, PDF i stron WWW (z ochroną SSRF), tryb *Deep Research* (Wikipedia/DuckDuckGo), sesje przepytywania oraz generowanie materiałów i prezentacji do pobrania (**PDF, DOCX, XLSX, PPTX**).
- **Tutor Maya (3D / 2D Live AI):** wirtualna tutorka z awatarem 3D w Three.js (synchronizacja ust i mimiki w czasie rzeczywistym, automatyczny fallback na 2D przy braku WebGL), dwoma silnikami głosowymi (wbudowany silnik Kerykio Learn i ElevenLabs Conversational AI) oraz dedykowanym trybem praktyki językowej.
- **Moduł Nauka (6 zakładek):** *Plan Nauki*, odwracane *Fiszki*, wielotypowe *Quizy* z automatyczną weryfikacją klucza odpowiedzi, *Postępy i Błędy* do powtórki, *Cele* (z bazą polskich szkół i uczelni) oraz *Statystyki* aktywności.
- **Pomoc i Tech Support:** proste poradniki krok po kroku z funkcją *„Utknąłem na tym kroku”* oraz diagnostyka problemów technicznych z przekazaniem kontekstu do Czatu AI.
- **Innowacyjność, dostępność i multi-device:** bezhasłowe konta (`User ID` + klucz odzyskiwania) z synchronizacją na żywo (SSE) i parowaniem **kodem QR**, **Konto dla sędziego** (1 kliknięcie), tryb bez personalizacji, pamięć AI z filtrem ochrony danych wrażliwych (PII), motywy ciemny/jasny/wysoki kontrast oraz **wbudowany lektor głosowy ARIA** (Web Speech API) wspierający nawigację klawiaturą i kursorem.

## Zastosowanie sztucznej inteligencji i technologie

- **Sztuczna inteligencja:** **OpenAI API (`gpt-4o-mini`)** napędza Czat AI, analizę załączników, weryfikowane quizy, fiszki, plany nauki, diagnozy i pamięć edukacyjną; **ElevenLabs Conversational AI & TTS** obsługuje rozmowy głosowe na żywo i syntezę mowy Mayi (z kaskadą fallbacku: opcjonalny Gemini TTS i `msedge-tts`). Wszystkie klucze API pozostają izolowane w serwerowym API Gateway.
- **Stos technologiczny:** React 19, TypeScript, Vite 8, Tailwind CSS 4, Framer Motion, Three.js (`maya-tutor.glb`), KaTeX, `jsQR`, Node.js API Gateway (SSE, rate limiting, ochrona SSRF), Docker / Render.
