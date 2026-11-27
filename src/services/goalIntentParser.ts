/**
 * Parser intencji edukacyjnych dla czatu (Goal Intent Parser).
 * Rozpoznaje deklaracje celów edukacyjnych, egzaminów, sprawdzianów, kartkówek
 * oraz horyzontów czasowych (np. "za X dni", "w przeciągu kilku h", "do końca tygodnia").
 */

export interface ProposedGoalIntent {
  title: string;
  category: 'Egzamin / Sprawdzian' | 'Kartkówka' | 'Zaliczenie / Kolokwium' | 'Nauka własna / Projekt';
  targetDate: string; // Format YYYY-MM-DD
  targetDateLabel: string; // Np. "za 3 dni (2026-10-22)"
  subject?: string;
  topic?: string;
  topics: string[];
  description?: string;
  rawTrigger: string;
}

interface SubjectMatch {
  name: string;
  regex: RegExp;
}

const KNOWN_SUBJECTS: SubjectMatch[] = [
  { name: 'Matematyka', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:matematyk[a-ząćęłńóśźż]*|matm[a-ząćęłńóśźż]*|algebr[a-ząćęłńóśźż]*|geometri[a-ząćęłńóśźż]*|trygonometri[a-ząćęłńóśźż]*|rachunk[a-ząćęłńóśźż]*)(?=[^a-ząćęłńóśźż0-9]|$)/i },
  { name: 'Fizyka', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:fizyk[a-ząćęłńóśźż]*|fiz[a-ząćęłńóśźż]*|termodynamik[a-ząćęłńóśźż]*|optyk[a-ząćęłńóśźż]*|kinematyk[a-ząćęłńóśźż]*|dynamik[a-ząćęłńóśźż]*)(?=[^a-ząćęłńóśźż0-9]|$)/i },
  { name: 'Chemia', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:chemi[a-ząćęłńóśźż]*|stechiometri[a-ząćęłńóśźż]*)(?=[^a-ząćęłńóśźż0-9]|$)/i },
  { name: 'Biologia', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:biologi[a-ząćęłńóśźż]*|biol[a-ząćęłńóśźż]*|anatom[a-ząćęłńóśźż]*|fizjologi[a-ząćęłńóśźż]*|genetyk[a-ząćęłńóśźż]*)(?=[^a-ząćęłńóśźż0-9]|$)/i },
  { name: 'Informatyka', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:informatyk[a-ząćęłńóśźż]*|inf[a-ząćęłńóśźż]*|programowan[a-ząćęłńóśźż]*|python[a-ząćęłńóśźż]*|javascript|typescript|c\+\+|java|sql)(?=[^a-ząćęłńóśźż0-9]|$)/i },
  { name: 'Historia', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:histori[a-ząćęłńóśźż]*|hist[a-ząćęłńóśźż]*)(?=[^a-ząćęłńóśźż0-9]|$)/i },
  { name: 'Geografia', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:geografi[a-ząćęłńóśźż]*|geo[a-ząćęłńóśźż]*)(?=[^a-ząćęłńóśźż0-9]|$)/i },
  { name: 'Język polski', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:j[eę]zyk(?:a|u)?\s+polsk(?:iego|im|i)?|polsk(?:iego|im|i)|polak[a-ząćęłńóśźż]*)(?=[^a-ząćęłńóśźż0-9]|$)/i },
  { name: 'Język angielski', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:j[eę]zyk(?:a|u)?\s+angielsk(?:iego|im|i)?|angielsk(?:iego|im|i)|angielski[a-ząćęłńóśźż]*|angol[a-ząćęłńóśźż]*|english)(?=[^a-ząćęłńóśźż0-9]|$)/i },
  { name: 'Język niemiecki', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:j[eę]zyk(?:a|u)?\s+niemieck(?:iego|im|i)?|niemieck(?:iego|im|i))(?=[^a-ząćęłńóśźż0-9]|$)/i },
  { name: 'Język hiszpański', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:j[eę]zyk(?:a|u)?\s+hiszpa[nń]sk(?:iego|im|i)?|hiszpa[nń]sk(?:iego|im|i))(?=[^a-ząćęłńóśźż0-9]|$)/i },
  { name: 'Wiedza o społeczeństwie', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:wos[a-ząćęłńóśźż]*|wiedz[a-ząćęłńóśźż]*\s+o\s+spo[lł]ecze[nń]stwie)(?=[^a-ząćęłńóśźż0-9]|$)/i },
  { name: 'Filozofia', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:filozofi[a-ząćęłńóśźż]*)(?=[^a-ząćęłńóśźż0-9]|$)/i },
  { name: 'Ekonomia / Przedsiębiorczość', regex: /(?:^|[^a-ząćęłńóśźż0-9])(?:ekonomi[a-ząćęłńóśźż]*|przedsi[eę]biorcz[a-ząćęłńóśźż]*)(?=[^a-ząćęłńóśźż0-9]|$)/i }
];

function formatYMD(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseGoalIntent(text: string, baseDate: Date = new Date()): ProposedGoalIntent | null {
  if (!text || text.trim().length < 6) return null;
  const raw = text.trim();
  const lower = raw.toLowerCase();

  // Bezpieczne sprawdzanie słów z polskimi znakami (zastępuje niewspierający unicode \b)
  const hasExamKeyword = /(?:^|[^a-ząćęłńóśźż0-9])(?:sprawdzian[a-ząćęłńóśźż]*|kartk[oó]wk[a-ząćęłńóśźż]*|klas[oó]wk[a-ząćęłńóśźż]*|egzamin[a-ząćęłńóśźż]*|kolokwi[a-ząćęłńóśźż]*|kolo|koło|zaliczen[a-ząćęłńóśźż]*|matur[a-ząćęłńóśźż]*|odpytywani[a-ząćęłńóśźż]*|test(?:u|em|y|ów)?)(?=[^a-ząćęłńóśźż0-9]|$)/i.test(lower);
  const hasLearningDesire = /(?:^|[^a-ząćęłńóśźż0-9])(?:chc[eę](?:\s+si[eę])?\s+nauczy[cć]|chcia[lł]bym(?:\s+si[eę])?\s+nauczy[cć]|musz[eę](?:\s+si[eę])?\s+nauczy[cć]|musz[eę]\s+opanowa[cć]|chc[eę]\s+opanowa[cć]|opanowa[cć]|ogarn[aą][cć]|przerobi[cć]|powt[oó]rzy[cć]|zda[cć]|przygotowa[cć]\s+si[eę])(?=[^a-ząćęłńóśźż0-9]|$)/i.test(lower);
  const hasTimeIndicator = /(?:^|[^a-ząćęłńóśźż0-9])(?:za\s+\d+|za\s+(?:kilka|par[eę]|tydzie[nń]|miesi[aą]c|par[eę]\s+dni)|w\s+przeci[aą]gu|w\s+ci[aą]gu|do\s+jutra|do\s+ko[nń]ca|w\s+(?:poniedzia[lł]ek|wtorek|[sś]rod[eę]|czwartek|pi[aą]tek|sobot[eę]|niedziel[eę]))(?=[^a-ząćęłńóśźż0-9]|$)/i.test(lower);

  const isDirectGoalStatement = /(?:^|[^a-ząćęłńóśźż0-9])(?:mam|b[eę]d[eę]\s+mie[cć]|czeka\s+mnie|pisz[eę]|zdaj[eę])\s+(?:sprawdzian|kartk[oó]wk|klas[oó]wk|egzamin|kolokwi|matur|test|zaliczen)/i.test(lower) ||
    (/(?:^|[^a-ząćęłńóśźż0-9])(?:mam|jest)\s+(?:za\s+\d+|w\s+pi[aą]tek|w\s+poniedzia[lł]ek|w\s+[sś]rod[eę]|we\s+wtorek|w\s+czwartek|za\s+tydzie[nń]|jutro)/i.test(lower) && hasExamKeyword);

  if (!((hasExamKeyword && (hasTimeIndicator || isDirectGoalStatement)) || (hasLearningDesire && hasTimeIndicator))) {
    return null;
  }

  // 2. Parsowanie terminu i docelowej daty
  let targetDateObj: Date = new Date(baseDate);
  let timeLabel = '';
  let matchedTimePattern = false;

  // Wzorce "za X dni / dzień"
  const zaDniMatch = lower.match(/(?:^|[^a-ząćęłńóśźż0-9])za\s+(\d+)\s*(?:dni|dzie[nń]|dniach|dniem)(?=[^a-ząćęłńóśźż0-9]|$)/i);
  if (zaDniMatch) {
    const days = parseInt(zaDniMatch[1], 10);
    targetDateObj = new Date(baseDate.getTime() + days * 86400000);
    timeLabel = days === 1 ? 'Za 1 dzień' : `Za ${days} dni`;
    matchedTimePattern = true;
  }

  // Wzorce "za X godzin / h"
  const zaHMatch = !matchedTimePattern && lower.match(/(?:^|[^a-ząćęłńóśźż0-9])za\s+(\d+)\s*(?:h|godz|godzin|godziny|godzin[eę])(?=[^a-ząćęłńóśźż0-9]|$)/i);
  if (zaHMatch) {
    const hours = parseInt(zaHMatch[1], 10);
    targetDateObj = new Date(baseDate.getTime() + hours * 3600000);
    timeLabel = `Za ${hours}h`;
    matchedTimePattern = true;
  }

  // Wzorce "za tydzień" lub "za X tygodni"
  const zaTydzienMatch = !matchedTimePattern && lower.match(/(?:^|[^a-ząćęłńóśźż0-9])za\s+(?:(\d+)\s*)?(?:tygodnie|tygodni|tydzie[nń]|tyg)(?=[^a-ząćęłńóśźż0-9]|$)/i);
  if (zaTydzienMatch) {
    const weeks = zaTydzienMatch[1] ? parseInt(zaTydzienMatch[1], 10) : 1;
    targetDateObj = new Date(baseDate.getTime() + weeks * 7 * 86400000);
    timeLabel = weeks === 1 ? 'Za 1 tydzień' : `Za ${weeks} tygodnie`;
    matchedTimePattern = true;
  }

  // Wzorce "za miesiąc" lub "za X miesięcy"
  const zaMiesiacMatch = !matchedTimePattern && lower.match(/(?:^|[^a-ząćęłńóśźż0-9])za\s+(?:(\d+)\s*)?(?:miesi[aą]c|miesi[aą]ce|miesi[eę]cy|msc)(?=[^a-ząćęłńóśźż0-9]|$)/i);
  if (zaMiesiacMatch) {
    const months = zaMiesiacMatch[1] ? parseInt(zaMiesiacMatch[1], 10) : 1;
    targetDateObj = new Date(baseDate.getTime() + months * 30 * 86400000);
    timeLabel = months === 1 ? 'Za 1 miesiąc' : `Za ${months} miesięcy`;
    matchedTimePattern = true;
  }

  // Wzorce "w przeciągu / w ciągu X dni / h / tygodni"
  const wCiaguMatch = !matchedTimePattern && lower.match(/(?:^|[^a-ząćęłńóśźż0-9])w\s+(?:przeci[aą]gu|ci[aą]gu)\s+(\d+)\s*(dni|dzie[nń]|h|godzin|godziny|godzin[eę]|tygodni|tygodnie|tyg)(?=[^a-ząćęłńóśźż0-9]|$)/i);
  if (wCiaguMatch) {
    const num = parseInt(wCiaguMatch[1], 10);
    const unit = wCiaguMatch[2].toLowerCase();
    if (unit.startsWith('h') || unit.startsWith('godz')) {
      targetDateObj = new Date(baseDate.getTime() + num * 3600000);
      timeLabel = `W ciągu ${num}h`;
    } else if (unit.startsWith('tyg')) {
      targetDateObj = new Date(baseDate.getTime() + num * 7 * 86400000);
      timeLabel = `W ciągu ${num} tyg.`;
    } else {
      targetDateObj = new Date(baseDate.getTime() + num * 86400000);
      timeLabel = `W ciągu ${num} dni`;
    }
    matchedTimePattern = true;
  }

  // Wzorce "w przeciągu / w ciągu kilku dni / godzin"
  const wCiaguKilkuMatch = !matchedTimePattern && lower.match(/(?:^|[^a-ząćęłńóśźż0-9])w\s+(?:przeci[aą]gu|ci[aą]gu)\s+kilku\s*(dni|godzin|h)(?=[^a-ząćęłńóśźż0-9]|$)/i);
  if (wCiaguKilkuMatch) {
    const unit = wCiaguKilkuMatch[1].toLowerCase();
    if (unit.startsWith('g') || unit.startsWith('h')) {
      targetDateObj = new Date(baseDate.getTime() + 4 * 3600000);
      timeLabel = 'W ciągu kilku godzin';
    } else {
      targetDateObj = new Date(baseDate.getTime() + 3 * 86400000);
      timeLabel = 'W ciągu kilku dni';
    }
    matchedTimePattern = true;
  }

  // "do jutra" / "jutro"
  if (!matchedTimePattern && /(?:^|[^a-ząćęłńóśźż0-9])(?:do\s+jutra|jutro)(?=[^a-ząćęłńóśźż0-9]|$)/i.test(lower)) {
    targetDateObj = new Date(baseDate.getTime() + 86400000);
    timeLabel = 'Do jutra';
    matchedTimePattern = true;
  }

  // "do końca tygodnia"
  if (!matchedTimePattern && /(?:^|[^a-ząćęłńóśźż0-9])do\s+ko[nń]ca\s+tygodnia(?=[^a-ząćęłńóśźż0-9]|$)/i.test(lower)) {
    const dayOfWeek = baseDate.getDay(); // 0 is Sunday
    const daysUntilSunday = dayOfWeek === 0 ? 0 : 7 - dayOfWeek;
    targetDateObj = new Date(baseDate.getTime() + (daysUntilSunday || 7) * 86400000);
    timeLabel = 'Do końca tygodnia';
    matchedTimePattern = true;
  }

  // "do końca miesiąca"
  if (!matchedTimePattern && /(?:^|[^a-ząćęłńóśźż0-9])do\s+ko[nń]ca\s+miesi[aą]ca(?=[^a-ząćęłńóśźż0-9]|$)/i.test(lower)) {
    const year = baseDate.getFullYear();
    const month = baseDate.getMonth();
    targetDateObj = new Date(year, month + 1, 0, 18, 0, 0); // ostatni dzień miesiąca
    timeLabel = 'Do końca miesiąca';
    matchedTimePattern = true;
  }

  // Dni tygodnia (np. "w piątek", "w poniedziałek")
  const weekdayMap: Array<{ pattern: string; day: number }> = [
    { pattern: 'niedziel', day: 0 },
    { pattern: 'poniedzia', day: 1 },
    { pattern: 'wtork', day: 2 },
    { pattern: 'wtorek', day: 2 },
    { pattern: '[sś]rod', day: 3 },
    { pattern: 'czwart', day: 4 },
    { pattern: 'czwartek', day: 4 },
    { pattern: 'pi[aą]t', day: 5 },
    { pattern: 'sobot', day: 6 }
  ];

  if (!matchedTimePattern) {
    for (const item of weekdayMap) {
      const regex = new RegExp(`(?:^|[^a-ząćęłńóśźż0-9])(?:w|we)\\s+${item.pattern}[a-ząćęłńóśźż]*(?=[^a-ząćęłńóśźż0-9]|$)`, 'i');
      if (regex.test(lower)) {
        const curDay = baseDate.getDay();
        let diff = item.day - curDay;
        if (diff <= 0) diff += 7; // najbliższy przyszły dzień
        targetDateObj = new Date(baseDate.getTime() + diff * 86400000);
        timeLabel = `W najbliższy dzień (${diff} dni)`;
        matchedTimePattern = true;
        break;
      }
    }
  }

  // Domyślna data jeśli podano tylko "mam sprawdzian" bez sprecyzowanego terminu
  if (!matchedTimePattern) {
    targetDateObj = new Date(baseDate.getTime() + 3 * 86400000);
    timeLabel = 'W najbliższych dniach (za 3 dni)';
  }

  const ymd = formatYMD(targetDateObj);
  const formattedDateLabel = `${timeLabel} (${ymd})`;

  // 3. Rozpoznanie przedmiotu
  let detectedSubject: string | undefined = undefined;
  for (const s of KNOWN_SUBJECTS) {
    if (s.regex.test(lower)) {
      detectedSubject = s.name;
      break;
    }
  }

  // 4. Kategoryzacja celu
  let category: ProposedGoalIntent['category'] = 'Egzamin / Sprawdzian';
  let eventNoun = 'Sprawdzian';

  if (/(?:^|[^a-ząćęłńóśźż0-9])(?:kartk[oó]wk[a-ząćęłńóśźż]*)(?=[^a-ząćęłńóśźż0-9]|$)/i.test(lower)) {
    category = 'Kartkówka';
    eventNoun = 'Kartkówka';
  } else if (/(?:^|[^a-ząćęłńóśźż0-9])(?:kolokwi[a-ząćęłńóśźż]*|kolo|koło|zaliczen[a-ząćęłńóśźż]*)(?=[^a-ząćęłńóśźż0-9]|$)/i.test(lower)) {
    category = 'Zaliczenie / Kolokwium';
    eventNoun = 'Kolokwium';
  } else if (/(?:^|[^a-ząćęłńóśźż0-9])(?:egzamin[a-ząćęłńóśźż]*|matur[a-ząćęłńóśźż]*)(?=[^a-ząćęłńóśźż0-9]|$)/i.test(lower)) {
    category = 'Egzamin / Sprawdzian';
    eventNoun = lower.includes('matur') ? 'Matura' : 'Egzamin';
  } else if (hasLearningDesire && !hasExamKeyword) {
    category = 'Nauka własna / Projekt';
    eventNoun = 'Nauka';
  }

  // 5. Ekstrakcja tematu (np. "z termodynamiki", "z reakcji redoks", "z ułamków")
  let extractedTopic: string | undefined = undefined;

  // Szukaj konstrukcji "z/ze [temat]"
  const topicMatch = raw.match(/(?:^|[^a-ząćęłńóśźż0-9])(?:z|ze)\s+([a-ząćęłńóśźż0-9\s\-]+?)(?=[.,!?]|(?:\s+(?:bo|i|oraz|aby|żeby|zeby|pomo[zż]|musz[eę]|chc[eę]|na|do|za|w\s+ci[aą]gu))|$)/i);
  if (topicMatch) {
    let candidate = topicMatch[1].trim();
    // Jeśli kandydat to po prostu nazwa przedmiotu (np. "z fizyki"), sprawdź czy po nim jest kolejny temat
    if (detectedSubject && candidate.toLowerCase().includes(detectedSubject.toLowerCase().slice(0, 4))) {
      const secondaryMatch = raw.match(new RegExp(`(?:z|ze)\\s+${candidate}\\s+(?:z|ze)\\s+([a-ząćęłńóśźż0-9\\s\\-]+?)(?=[.,!?]|$|\\s+(?:bo|i|oraz|pomo[zż]))`, 'i'));
      if (secondaryMatch) {
        candidate = secondaryMatch[1].trim();
      }
    }

    // Oczyszczenie tematu ze zbędnych słów kluczowych
    const cleanCandidate = candidate
      .replace(/^(?:sprawdzianu|kartk[oó]wki|egzaminu|kolokwium|testu|lekcji|dzia[lł]u)\s+/i, '')
      .replace(/\s+(?:za\s+\d+.*|w\s+ci[aą]gu.*|jutro.*|w\s+pi[aą]tek.*)$/i, '')
      .trim();

    if (cleanCandidate.length > 2 && cleanCandidate.length < 50) {
      extractedTopic = cleanCandidate.charAt(0).toUpperCase() + cleanCandidate.slice(1);
    }
  }

  // Jeśli nie znaleziono po "z", a jest "nauczyć / opanować [temat]"
  if (!extractedTopic && hasLearningDesire) {
    const learnMatch = raw.match(/(?:^|[^a-ząćęłńóśźż0-9])(?:nauczy[cć]|opanowa[cć]|ogarn[aą][cć])\s+(?:si[eę]\s+)?([a-ząćęłńóśźż0-9\s\-]+?)(?=\s+(?:w\s+przeci[aą]gu|w\s+ci[aą]gu|do|za|bo|i|pomo[zż])|[.,!?]|$)/i);
    if (learnMatch) {
      const cand = learnMatch[1].trim();
      if (cand.length > 2 && cand.length < 50 && !cand.toLowerCase().startsWith('tego') && !cand.toLowerCase().startsWith('wszystkiego')) {
        extractedTopic = cand.charAt(0).toUpperCase() + cand.slice(1);
      }
    }
  }

  // 6. Budowanie reprezentatywnego tytułu celu
  let finalTitle = '';
  if (eventNoun === 'Nauka') {
    if (extractedTopic && detectedSubject && !extractedTopic.toLowerCase().includes(detectedSubject.toLowerCase())) {
      finalTitle = `Opanowanie materiału: ${detectedSubject} (${extractedTopic})`;
    } else if (extractedTopic) {
      finalTitle = `Opanowanie: ${extractedTopic}`;
    } else if (detectedSubject) {
      finalTitle = `Nauka: ${detectedSubject}`;
    } else {
      finalTitle = 'Systematyczna nauka materiału';
    }
  } else {
    if (detectedSubject && extractedTopic) {
      finalTitle = `${eventNoun} z ${detectedSubject}: ${extractedTopic}`;
    } else if (detectedSubject) {
      finalTitle = `${eventNoun} z przedmiotu ${detectedSubject}`;
    } else if (extractedTopic) {
      finalTitle = `${eventNoun}: ${extractedTopic}`;
    } else {
      finalTitle = `Przygotowanie do ${eventNoun.toLowerCase()}`;
    }
  }

  return {
    title: finalTitle,
    category,
    targetDate: ymd,
    targetDateLabel: formattedDateLabel,
    subject: detectedSubject,
    topic: extractedTopic,
    topics: extractedTopic ? [extractedTopic] : (detectedSubject ? [detectedSubject] : []),
    description: `Automatycznie wykryto w czacie z zapytania: „${raw.slice(0, 100)}”`,
    rawTrigger: raw
  };
}
