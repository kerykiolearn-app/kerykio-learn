# Kerykio Learn — Opis funkcjonalności aplikacji

**Konkurs:** „Sztuczna inteligencja wśród nas” — Wydział Informatyki Uniwersytetu w Białymstoku  
**Temat:** Aplikacja wspierająca edukację z wykorzystaniem sztucznej inteligencji

---

## Problem edukacyjny, który rozwiązuje aplikacja

Współcześni uczniowie i samoucy często zmagają się z biernym, rozproszonym przyswajaniem wiedzy: zwykłe chatboty podają gotowe odpowiedzi bez budowania zrozumienia, brakuje indywidualnego tempa tłumaczenia, a osoby początkujące lub ze szczególnymi potrzebami dostępności napotykają bariery językowe i techniczne. **Kerykio Learn** zastępuje bierne „kopiuj–wklej” jednym spójnym środowiskiem aktywnej nauki, które dopasowuje styl wyjaśnień do poziomu ucznia, trenuje pamięć metodą *Active Recall* i prowadzi naturalne rozmowy głosowe.

## Kluczowe funkcjonalności

- **Czat AI z metodą sokratejską:** Interaktywne tłumaczenie zagadnień szkolnych i akademickich, renderowanie wzorów matematycznych (KaTeX), interaktywne wykresy funkcji z eksportem SVG/PNG, analiza załączonych dokumentów i stron WWW, tryb *Deep Research* oraz odsłuch głosowy odpowiedzi.
- **Tutor Maya (3D/2D Live AI):** Wirtualna tutorka z interaktywnym awatarem 3D (synchronizacja ust i mimiki w czasie rzeczywistym), rozmową głosową na żywo oraz dedykowanym trybem ćwiczeń językowych.
- **Moduł Nauka:** Automatycznie generowane plany nauki dopasowane do podstawy programowej, odwracane fiszki pojęciowe, adaptacyjne quizy (jednokrotnego/wielokrotnego wyboru, prawda/fałsz, otwarte) z niezależną weryfikacją poprawności odpowiedzi oraz dziennik błędów i statystyki postępów.
- **Pomoc i Tech Support:** Przewodniki krok po kroku dla mniej zaawansowanych użytkowników oraz strukturalna diagnostyka problemów technicznych z możliwością kontynuacji w czacie.
- **Bezpieczeństwo, dostępność i multi-device:** Bezhasłowe konta oparte na User ID i kluczu odzyskiwania, parowanie telefonu kodem QR z synchronizacją w czasie rzeczywistym, dedykowane **Konto dla sędziego** (1 kliknięcie), tryb bez personalizacji, motywy ciemny/jasny, wysoki kontrast i obsługa czytników ekranu.

## Rola sztucznej inteligencji

Sztuczna inteligencja stanowi silnik adaptacyjny aplikacji: **OpenAI (`gpt-4o-mini`)** napędza strumieniowy czat, analizę załączników, weryfikowane quizy, fiszki, plany nauki oraz długoterminową Pamięć AI z filtrem ochrony danych wrażliwych (PII), natomiast **ElevenLabs Conversational AI** obsługuje naturalną dwukierunkową rozmowę głosową w czasie rzeczywistym z Tutorką Mayą. Wszystkie klucze API są izolowane wyłącznie po stronie serwera (API Gateway).

## Stos technologiczny

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4, Framer Motion, Three.js (awatar 3D GLB), KaTeX (`trust: false`), `jsQR`.
- **Backend i AI:** Centralny serwer API Gateway w Node.js (wtyczka Vite + middleware bezpieczeństwa: SSRF, rate limiting, CORS, SSE), OpenAI API, ElevenLabs Conversational AI, Edge Neural TTS, konteneryzacja Docker / Render.
