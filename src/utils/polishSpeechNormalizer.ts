/**
 * KERYKIO LEARN — POLISH SPEECH & TEXT NORMALIZER FOR NATURAL TTS
 * 
 * Konwertuje tekst techniczny, matematyczny, liczby i skróty na naturalnie
 * brzmiący język polski, usuwając formatowanie Markdown i znaki specjalne,
 * które powodowały sztuczne pauzy w modelach TTS.
 */

import { normalizeMathForSpeech } from '../services/mathSpeechNormalizer.ts';

// Słowniki liczb w języku polskim
const ONES = ['', 'jeden', 'dwa', 'trzy', 'cztery', 'pięć', 'sześć', 'siedem', 'osiem', 'dziewięć'];
const TEENS = [
  'dziesięć',
  'jedenaście',
  'dwanaście',
  'trzynaście',
  'czternaście',
  'piętnaście',
  'szesnaście',
  'siedemnaście',
  'osiemnaście',
  'dziewiętnaście'
];
const TENS = [
  '',
  'dziesięć',
  'dwadzieścia',
  'trzydzieści',
  'czterdzieści',
  'pięćdziesiąt',
  'sześćdziesiąt',
  'siedemdziesiąt',
  'osiemdziesiąt',
  'dziewięćdziesiąt'
];
const HUNDREDS = [
  '',
  'sto',
  'dwieście',
  'trzysta',
  'czterysta',
  'pięćset',
  'sześćset',
  'siedemset',
  'osiemset',
  'dziewięćset'
];

/**
 * Zamienia liczbę całkowitą (0 - 999 999 999) na słowa po polsku
 */
export function numberToPolishWords(n: number): string {
  if (isNaN(n)) return '';
  if (n === 0) return 'zero';
  if (n < 0) return 'minus ' + numberToPolishWords(Math.abs(n));

  const convertGroup = (num: number): string => {
    const h = Math.floor(num / 100);
    const remainder = num % 100;
    const t = Math.floor(remainder / 10);
    const o = remainder % 10;

    const parts: string[] = [];
    if (h > 0) parts.push(HUNDREDS[h]);

    if (remainder >= 10 && remainder < 20) {
      parts.push(TEENS[remainder - 10]);
    } else {
      if (t > 0) parts.push(TENS[t]);
      if (o > 0) parts.push(ONES[o]);
    }

    return parts.join(' ');
  };

  const millions = Math.floor(n / 1000000);
  const thousands = Math.floor((n % 1000000) / 1000);
  const rest = Math.floor(n % 1000);

  const result: string[] = [];

  if (millions > 0) {
    if (millions === 1) {
      result.push('milion');
    } else {
      const lastDigit = millions % 10;
      const lastTwo = millions % 100;
      if (lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14)) {
        result.push(`${convertGroup(millions)} miliony`);
      } else {
        result.push(`${convertGroup(millions)} milionów`);
      }
    }
  }

  if (thousands > 0) {
    if (thousands === 1) {
      result.push('tysiąc');
    } else {
      const lastDigit = thousands % 10;
      const lastTwo = thousands % 100;
      if (lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14)) {
        result.push(`${convertGroup(thousands)} tysiące`);
      } else {
        result.push(`${convertGroup(thousands)} tysięcy`);
      }
    }
  }

  if (rest > 0) {
    result.push(convertGroup(rest));
  }

  return result.join(' ').trim();
}

/**
 * Rozwija skróty języka polskiego na pełne słowa
 */
const ABBREVIATIONS: Array<[RegExp, string]> = [
  [/\bnp\./gi, 'na przykład'],
  [/\btzn\./gi, 'to znaczy'],
  [/\bitd\./gi, 'i tak dalej'],
  [/\bitp\./gi, 'i tym podobne'],
  [/\bm\.in\./gi, 'między innymi'],
  [/\btzw\./gi, 'tak zwany'],
  [/\bwg\b/gi, 'według'],
  [/\bdr\b/gi, 'doktor'],
  [/\bprof\./gi, 'profesor'],
  [/\bgodz\./gi, 'godzina'],
  [/\btys\./gi, 'tysięcy'],
  [/\bmln\b/gi, 'milionów'],
  [/\bok\./gi, 'około'],
  [/\bstr\./gi, 'strona'],
  [/\bpkt\b/gi, 'punktów'],
  [/\bart\./gi, 'artykuł'],
  [/\bczyli\b/gi, 'czyli'],
  [/(\d+)\s*r\./gi, '$1 roku'],
  [/\br\./gi, 'roku'],
  [/(\d+)\s*w\./gi, '$1 wieku'],
  [/\bul\./gi, 'ulica'],
  [/\bal\./gi, 'aleja'],
  [/\bpl\./gi, 'plac']
];

/**
 * Konwertuje zapisy ułamków i liczb zmiennoprzecinkowych
 */
function normalizeDecimalsAndFractions(text: string): string {
  // Ułamki 1/2, 1/4, 3/4
  text = text.replace(/\b1\/2\b/g, 'jedna druga');
  text = text.replace(/\b1\/3\b/g, 'jedna trzecia');
  text = text.replace(/\b1\/4\b/g, 'jedna czwarta');
  text = text.replace(/\b3\/4\b/g, 'trzy czwarte');
  text = text.replace(/\b2\/3\b/g, 'dwie trzecie');

  // Liczby dziesiętne z kropką lub przecinkiem (np. 3.14 lub 2,5)
  text = text.replace(/(\d+)[.,](\d+)/g, (_match, whole, fraction) => {
    const wholeNum = parseInt(whole, 10);
    const wholeStr = numberToPolishWords(wholeNum);
    if (fraction === '5') {
      return `${wholeStr} i pół`;
    }
    const fracNum = parseInt(fraction, 10);
    const fracStr = numberToPolishWords(fracNum);
    if (fraction.length === 1) {
      return `${wholeStr} i ${fracStr} dziesiątych`;
    } else if (fraction.length === 2) {
      return `${wholeStr} i ${fracStr} setnych`;
    }
    return `${wholeStr} przecinek ${fracStr}`;
  });

  return text;
}

/**
 * Konwertuje zapisy matematyczne i formuły na mowę
 */
function normalizeMathExpressions(text: string): string {
  // Pierwiastki
  text = text.replace(/\\sqrt\{([^}]+)\}/g, 'pierwiastek z $1');
  text = text.replace(/sqrt\(([^)]+)\)/gi, 'pierwiastek z $1');

  // Potęgowanie x^2, x^3, x^n
  text = text.replace(/([a-zA-Z0-9]+)\^2\b/g, '$1 do kwadratu');
  text = text.replace(/([a-zA-Z0-9]+)\^3\b/g, '$1 do sześcianu');
  text = text.replace(/([a-zA-Z0-9]+)\^([0-9]+)/g, (_match, base, exp) => {
    const expNum = parseInt(exp, 10);
    return `${base} do potęgi ${numberToPolishWords(expNum)}`;
  });
  text = text.replace(/([a-zA-Z0-9]+)\^([a-zA-Z]+)/g, '$1 do potęgi $2');

  // Mnożenie zmiennej przez liczbę np. 2x, 5y, 3a
  text = text.replace(/(\d+)([a-zA-Z])\b/g, (_match, num, letter) => {
    return `${numberToPolishWords(parseInt(num, 10))} ${letter}`;
  });

  // Operatory relacyjne i arytmetyczne otoczone spacjami
  text = text.replace(/<=|≤/g, ' jest mniejsze lub równe ');
  text = text.replace(/>=|≥/g, ' jest większe lub równe ');
  text = text.replace(/!=|≠/g, ' nie równa się ');
  text = text.replace(/==/g, ' równa się ');
  text = text.replace(/(?<=\s)=(?=\s)/g, ' równa się ');
  text = text.replace(/(?<=\s)\+(?=\s)/g, ' plus ');
  text = text.replace(/(?<=\s)-(?=\s)/g, ' minus ');
  text = text.replace(/(?<=\s)[*×·](?=\s)/g, ' razy ');
  text = text.replace(/(?<=\s)\/(?=\s)/g, ' podzielić przez ');
  text = text.replace(/%/g, ' procent');
  text = text.replace(/°C\b/gi, ' stopni Celsjusza');
  text = text.replace(/°\b/g, ' stopni');

  return text;
}

/**
 * Normalizuje pojedyncze liczby w tekście
 */
function normalizeIsolatedNumbers(text: string): string {
  return text.replace(/\b\d+\b/g, (match) => {
    const val = parseInt(match, 10);
    if (!isNaN(val) && val >= 0 && val <= 9999999) {
      return numberToPolishWords(val);
    }
    return match;
  });
}

/**
 * Wykrywa czy dany tekst jest w języku polskim, czy obcym (angielski, hiszpański itp.)
 */
export function isLikelyPolish(text: string): boolean {
  if (!text) return true;
  // Unikalnie polskie znaki diakrytyczne (wykluczamy 'ó', które występuje też w hiszpańskim, portugalskim)
  if (/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/u.test(text)) return true;

  // Typowe polskie słowa o wysokiej częstotliwości (wykluczamy słowa wieloznaczne w innych językach jak 'to', 'a', 'i')
  const words = text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  if (words.length === 0) return true;

  // Jednoznaczne słowa obcojęzyczne (angielski, hiszpański, francuski)
  const commonForeign = new Set([
    'the', 'is', 'are', 'was', 'were', 'have', 'has', 'you', 'your', 'my', 'our',
    'what', 'why', 'how', 'when', 'where', 'this', 'that', 'with', 'from',
    'can', 'could', 'will', 'would', 'hello', 'hi', 'welcome', 'please', 'thank', 'thanks',
    'tutoring', 'session', 'practice', 'question', 'questions', 'today', 'let', 'lets',
    'there', 'page', 'here',
    'hola', 'como', 'estas', 'vamos', 'gracias', 'amigo', 'hoy', 'practicar',
    'hay', 'en', 'la', 'el', 'los', 'las', 'un', 'una', 'por', 'para', 'que', 'problemas', 'problema', 'leccion',
    'bonjour', 'comment', 'vas', 'merci'
  ]);
  let foreignCount = 0;
  for (const w of words) {
    if (commonForeign.has(w)) foreignCount++;
  }
  if (foreignCount >= 1) return false;

  // Litera 'ó' bez obecności słów obcych wskazuje na polski
  if (/[óÓ]/.test(text)) return true;

  const commonPolish = new Set([
    'w', 'z', 'na', 'do', 'że', 'nie', 'się', 'jak', 'co', 'jest',
    'dla', 'po', 'od', 'ale', 'oraz', 'czy', 'może', 'będzie',
    'ten', 'ta', 'te', 'mam', 'masz', 'tam', 'tutaj', 'bardzo', 'dobrze',
    'cześć', 'dzień', 'dobry', 'proszę', 'dziękuję'
  ]);
  let polishCount = 0;
  for (const w of words) {
    if (commonPolish.has(w)) polishCount++;
  }
  if (polishCount >= 1) return true;

  return true;
}

/**
 * Wielojęzyczna normalizacja dla syntezy TTS:
 * - Jeśli tekst jest po polsku: pełna polska normalizacja (liczby na słowa, skróty).
 * - Jeśli tekst jest po angielsku / hiszpańsku / w innym języku:
 *   oczyszczenie formatowania Markdown, uproszczenie matematyki,
 *   ale ZACHOWANIE liczb w postaci cyfr, aby syntezator TTS (OpenAI, Gemini)
 *   wypowiedział je z naturalnym akcentem i gramatyką danego języka!
 */
export function normalizeSpeechForTts(input: string, langHint?: string): string {
  if (!input) return '';

  const isPolish = langHint ? langHint.toLowerCase().startsWith('pl') : isLikelyPolish(input);
  if (isPolish) {
    return normalizePolishForSpeech(input);
  }

  // Normalizacja dla języków obcych (np. angielski, hiszpański, niemiecki)
  let text = input;

  // 1. Usunięcie bloków kodu i formatowania Markdown
  text = text.replace(/```[\s\S]*?```/g, 'code omitted.');
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/https?:\/\/\S+/g, '');
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  text = text.replace(/[*#_~>]/g, ' ');
  text = text.replace(/^[-•*]\s+/gm, '');

  // 2. Podstawowe symbole matematyczne na słowa w języku angielskim
  text = text.replace(/\s*=\s*/g, ' equals ');
  text = text.replace(/\s*\+\s*/g, ' plus ');
  text = text.replace(/\s*-\s*/g, ' minus ');
  text = text.replace(/\s*\*\s*/g, ' times ');
  text = text.replace(/\s*\/\s*/g, ' divided by ');

  // 3. Usunięcie surowych nawiasów i znaków specjalnych
  text = text.replace(/[\{\}\[\]\<\>|\\\/_~^]/g, ' ');

  // 4. Usunięcie wielokrotnych znaków interpunkcyjnych i spacji
  text = text.replace(/\.{2,}/g, '.');
  text = text.replace(/!{2,}/g, '!');
  text = text.replace(/\?{2,}/g, '?');
  text = text.replace(/\s+/g, ' ').trim();

  return text;
}

/**
 * Główna funkcja oczyszczająca i przygotowująca tekst dla płynnego odczytu przez TTS
 */
export function normalizePolishForSpeech(input: string, langHint?: string): string {
  if (!input) return '';

  // Jeśli język został jawnie wskazany jako nie-polski lub brak polskich cech z przewagą obcą, przełącz na tryb wielojęzyczny
  if ((langHint && !langHint.toLowerCase().startsWith('pl')) || !isLikelyPolish(input)) {
    return normalizeSpeechForTts(input, langHint);
  }

  let text = input;

  // 1. Usunięcie bloków kodu i formatowania Markdown
  text = text.replace(/```[\s\S]*?```/g, 'kod źródłowy został pominięty.');
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/https?:\/\/\S+/g, '');
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'); // Markdown links [text](url) -> text
  text = text.replace(/[*#_~>]/g, ' '); // Markdown formatting chars
  text = text.replace(/^[-•*]\s+/gm, ''); // Bullet lists

  // 2. Rozwinięcie skrótów
  for (const [pattern, replacement] of ABBREVIATIONS) {
    text = text.replace(pattern, replacement);
  }

  // 3. Matematyka, formuły LaTeX, potęgowanie, ułamki i pierwiastki
  text = normalizeMathForSpeech(text);
  text = normalizeMathExpressions(text);

  // 4. Ułamki i liczby dziesiętne
  text = normalizeDecimalsAndFractions(text);

  // 5. Pojedyncze liczby całkowite
  text = normalizeIsolatedNumbers(text);

  // 6. Tłumienie wymawiania nazw interpunkcji ("kropka", "przecinek")
  text = text.replace(/\s*\b(kropka|kropkę)\b\s*/gi, '. ');
  text = text.replace(/\s*\b(przecinek|przecinka)\b\s*/gi, ', ');
  text = text.replace(/\s*\b(wykrzyknik)\b\s*/gi, '! ');
  text = text.replace(/\s*\b(pytajnik|znak zapytania)\b\s*/gi, '? ');

  // 7. Usunięcie niechcianych znaków interpunkcyjnych psujących intonację
  text = text.replace(/[\{\}\[\]\<\>|\\\/_~^]/g, ' ');

  // 7. Usunięcie wielokrotnych kropek, wykrzykników i spacji
  text = text.replace(/\.{2,}/g, '.');
  text = text.replace(/!{2,}/g, '!');
  text = text.replace(/\?{2,}/g, '?');
  text = text.replace(/\s+/g, ' ').trim();

  return text;
}

/**
 * Dzieli tekst na naturalne językowe frazy (klauzule), unikając sztucznych pauz.
 * Zamiast dzielić po każdej kropce czy krótkim słowie, grupuje sensowne zdania
 * o optymalnej długości 40-140 znaków do płynnego streamingu audio bez opóźnień.
 */
export function splitIntoLinguisticPhrases(text: string): string[] {
  const normalized = normalizePolishForSpeech(text);
  if (!normalized) return [];

  // Podział na zdania lub klauzule ze znakami [.!?;\n]
  const rawParts = normalized.split(/(?<=[.!?;\n])\s+/);
  const phrases: string[] = [];
  let currentBuffer = '';

  for (const part of rawParts) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    if (currentBuffer.length === 0) {
      currentBuffer = trimmed;
    } else if (currentBuffer.length + trimmed.length < 110) {
      // Łączymy krótkie fragmenty, aby uniknąć urywanych zdań
      currentBuffer += ' ' + trimmed;
    } else {
      phrases.push(currentBuffer);
      currentBuffer = trimmed;
    }
  }

  if (currentBuffer.trim()) {
    phrases.push(currentBuffer.trim());
  }

  return phrases.filter((p) => p.length > 0);
}
