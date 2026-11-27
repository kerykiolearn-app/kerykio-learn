/**
 * KERYKIO LEARN — SPEECH & TEXT NORMALIZER FOR NATURAL TTS
 * 
 * Oczyszcza tekst z markdownu, usuwa wymawianie nazw znaków interpunkcyjnych
 * (np. "kropka", "przecinek", "wykrzyknik"), tłumaczy zapisy matematyczne przez
 * MathSpeechNormalizer i przygotowuje naturalne frazy dla modeli ElevenLabs/OpenAI TTS.
 */

import { normalizeMathForSpeech } from './mathSpeechNormalizer.ts';

// Liczby po polsku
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

// Słownik skrótów polskich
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
 * Tłumi czytanie nazw znaków interpunkcyjnych (np. "kropka", "przecinek")
 * i usuwa ich słowne zamienniki z tekstu, zastępując je właściwą pauzą
 */
function suppressPunctuationNames(text: string): string {
  // Jeśli w tekście pojawiły się słowa oznaczające nazwy znaków interpunkcyjnych
  // po nieumiejętnej transkrypcji/syntezie, usuwamy je i wstawiamy znak
  let res = text;
  res = res.replace(/\s*\b(kropka|kropkę)\b\s*/gi, '. ');
  res = res.replace(/\s*\b(przecinek|przecinka)\b\s*/gi, ', ');
  res = res.replace(/\s*\b(wykrzyknik)\b\s*/gi, '! ');
  res = res.replace(/\s*\b(pytajnik|znak zapytania)\b\s*/gi, '? ');
  res = res.replace(/\s*\b(dwukropek)\b\s*/gi, ': ');
  res = res.replace(/\s*\b(średnik)\b\s*/gi, '; ');
  res = res.replace(/\s*\b(myślnik|pauza)\b\s*/gi, ' - ');
  return res;
}

/**
 * Główna funkcja normalizująca tekst do mowy TTS
 */
export function normalizeTextForSpeech(input: string): string {
  if (!input) return '';

  let text = input;

  // 1. Usunięcie bloków kodu, markdownowych nagłówków, linków, separatorów --- i pogrubień
  text = text.replace(/```[\s\S]*?```/g, ' fragment kodu pominięto ');
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/https?:\/\/\S+/g, '');
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'); // Markdown links [text](url) -> text
  text = text.replace(/^\s*[-*_]{3,}\s*$/gm, ' '); // Separatory --- *** ___
  text = text.replace(/^#{1,6}\s+/gm, ''); // Nagłówki # H1, ## H2 itp.
  text = text.replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/g, '$1'); // Pogrubienia i kursywy **text**, *text*
  text = text.replace(/\*+/g, ' '); // Pozostałe pojedyncze lub niedomknięte gwiazdki **
  text = text.replace(/^[-•*]\s+/gm, ''); // Wypunktowania
  text = text.replace(/^\d+\.\s+/gm, ''); // Listy numerowane 1. 2. 3.
  text = text.replace(/^>\s+/gm, ''); // Cytaty blokowe

  // 2. Normalizacja matematyki i formuł LaTeX (x², a² + b² = c², \frac{a}{b}, \sqrt{x})
  text = normalizeMathForSpeech(text);

  // 3. Rozwinięcie skrótów polskich
  for (const [pattern, replacement] of ABBREVIATIONS) {
    text = text.replace(pattern, replacement);
  }

  // 4. Liczby dziesiętne z kropką lub przecinkiem (np. 3.14 lub 2,5)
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
    return `${wholeStr} cała ${fracStr}`;
  });

  // 5. Pojedyncze liczby całkowite
  text = text.replace(/\b\d+\b/g, (match) => {
    const val = parseInt(match, 10);
    if (!isNaN(val) && val >= 0 && val <= 9999999) {
      return numberToPolishWords(val);
    }
    return match;
  });

  // 6. Tłumienie wymawiania nazw interpunkcji ("kropka", "przecinek")
  text = suppressPunctuationNames(text);

  // 7. Usunięcie niechcianych znaków technicznych
  text = text.replace(/[{}\[\]<>|\\\/_^~]/g, ' ');

  // 8. Unifikacja interpunkcji i spacji
  text = text.replace(/\.{2,}/g, '.');
  text = text.replace(/!{2,}/g, '!');
  text = text.replace(/\?{2,}/g, '?');
  text = text.replace(/\s+/g, ' ').trim();

  return text;
}
