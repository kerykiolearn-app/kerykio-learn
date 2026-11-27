import type {
  MemoryCandidate,
  MemoryCandidateKind,
  MemoryProfileContradiction,
  PersonalizationPreferences,
  UserMemoryCategory,
  UserMemoryItem,
  UserProfile
} from '../types/index.ts';

export interface ParsedExplicitMemoryIntent {
  rawFact: string;
  cleanedFact: string;
  category: UserMemoryCategory;
  hasQuestion: boolean;
  questionText?: string;
}

const POLISH_DIACRITICS_MAP: Record<string, string> = {
  ą: 'a',
  ć: 'c',
  ę: 'e',
  ł: 'l',
  ń: 'n',
  ó: 'o',
  ś: 's',
  ź: 'z',
  ż: 'z'
};

export function normalizeMemoryTextForMatch(input: unknown): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (ch) => POLISH_DIACRITICS_MAP[ch] || ch)
    .replace(/[.,/#!$%^&*;:{}=\-_`~()?"'„”«»]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getMemoryDisplayContent(item: any): string {
  if (!item || typeof item !== 'object') return '';
  return String(item.content || item.fact || '').trim();
}

const STOPWORDS_FOR_SIMILARITY = new Set([
  'jestem',
  'mam',
  'sie',
  'nie',
  'oraz',
  'jako',
  'moje',
  'moim',
  'moja',
  'mnie',
  'bede',
  'chce',
  'wole',
  'zeby',
  'ktory',
  'ktora',
  'ktore',
  'that',
  'this',
  'with',
  'from',
  'have',
  'for',
  'the',
  'and',
  'are',
  'you',
  'your',
  'prefer',
  'usually',
  'better',
  'always'
]);

function extractComparableTokens(text: string): string[] {
  const norm = normalizeMemoryTextForMatch(text);
  if (!norm) return [];
  return Array.from(
    new Set(
      norm
        .split(' ')
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && !STOPWORDS_FOR_SIMILARITY.has(t))
    )
  );
}

const SENSITIVE_PATTERNS: Array<{ reason: string; regex: RegExp }> = [
  { reason: 'recovery_or_api_key', regex: /kl-rec-[a-z0-9-]{6,}/i },
  { reason: 'recovery_or_api_key', regex: /\brec-[a-z0-9]{4,}-[a-z0-9-]{4,}/i },
  { reason: 'api_key', regex: /\bsk-[a-z0-9_-]{16,}/i },
  { reason: 'api_key', regex: /\bAIza[0-9A-Za-z_-]{20,}/ },
  { reason: 'auth_token', regex: /\bBearer\s+[A-Za-z0-9._-]{16,}/i },
  {
    reason: 'password_or_secret',
    regex: /(?:moje\s+has[lł]o\s+to|has[lł]o\s*:|my\s+password\s+is|password\s*:|api\s*key\s*:|tajny\s+klucz|pin\s+to\s+\d{4,})/i
  },
  { reason: 'national_id_or_number', regex: /\b\d{11}\b/ },
  { reason: 'payment_card', regex: /\b(?:\d[ -]*?){13,19}\b/ },
  { reason: 'iban_account', regex: /\b[A-Z]{2}\d{2}[A-Z0-9]{12,26}\b/ },
  { reason: 'email_address', regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/ },
  { reason: 'phone_number', regex: /(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,3}\)\s*|\b\d{3}[-\s]\d{3}[-\s]\d{3}\b)/ },
  {
    reason: 'street_address',
    regex: /(?:mieszkam\s+(?:przy|na)\s+ul\.|mój\s+adres\s+to|my\s+address\s+is|ul\.\s+[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]+\s+\d+)/i
  },
  {
    reason: 'medical_condition',
    regex: /\b(?:choruj[eę]\s+na|mam\s+zdiagnozowan[eąy]|lecz[eę]\s+si[eę]\s+(?:na|psychiatrycznie)|bior[eę]\s+leki\s+na|my\s+(?:diagnosis|medical\s+condition)\s+is|i\s+(?:have|suffer\s+from)\s+(?:depression|anxiety|bipolar|schizophrenia|diabetes))\b/i
  },
  {
    reason: 'sensitive_personal_trait',
    regex: /\b(?:g[lł]osuj[eę]\s+na|moje\s+pogl[aą]dy\s+polityczne|moja\s+religia\s+to|wyznaj[eę]|jestem\s+(?:katolikiem|ateist[aą]|muzu[lł]maninem|gejem|lesbijk[aą]|biseksual)|my\s+(?:religion|political\s+party|sexual\s+orientation)\s+is|moje\s+zarobki|zarabiam\s+\d+)\b/i
  }
];

export function detectSensitiveMemoryContent(text: string): { sensitive: boolean; reason?: string } {
  if (typeof text !== 'string' || !text.trim()) {
    return { sensitive: false };
  }
  for (const entry of SENSITIVE_PATTERNS) {
    if (entry.regex.test(text)) {
      return { sensitive: true, reason: entry.reason };
    }
  }
  return { sensitive: false };
}

export function classifyNonDurableStatement(
  text: string
): 'temporary_statement' | 'hypothetical' | 'passing_remark' | 'too_short_or_question' | null {
  const trimmed = String(text || '').trim();
  if (trimmed.length < 8) return 'too_short_or_question';

  // Hypothetical framing
  if (
    /^(?:gdybym|gdyby\s+tak|zał[oó]żmy|zalozmy|wyobra[zź]\s+sobie|wyobraz\s+sobie|co\s+by\s+by[lł]o\s+gdyby|je[sś]li\s+kiedy[sś]|a\s+co\s+gdybym|what\s+if\b|suppose\s+i\b|imagine\s+(?:if\s+)?i\b|hypothetically|pretend\s+i\b)/i.test(
      trimmed
    ) ||
    /\b(?:tylko\s+hipotetycznie|hipotetycznie\s+m[oó]wi[aą]c|for\s+example\s+if\s+i|just\s+suppose)\b/i.test(trimmed)
  ) {
    return 'hypothetical';
  }

  // Temporary situational state or single-task override
  if (
    /\b(?:tylko\s+dzisiaj|akurat\s+dzi[sś]|dzi[sś]\s+tylko|tymczasowo|na\s+chwil[eę]|tylko\s+w\s+tym\s+zadaniu|w\s+tym\s+jednym\s+pytaniu|tym\s+razem\s+wyj[aą]tkowo|wyj[aą]tkowo\s+teraz|just\s+for\s+today|only\s+today|only\s+for\s+this\s+(?:question|task|exercise)|temporarily|right\s+now\s+i(?:'m|\s+am)\s+(?:tired|busy|in\s+a\s+hurry))\b/i.test(
      trimmed
    ) ||
    /^(?:dzisiaj|dzi[sś]|akurat\s+teraz)\s+(?:jestem\s+zm[eę]czon|nie\s+mam\s+czasu|spiesz[eę]\s+si[eę]|wol[eę]\s+kr[oó]tk)/i.test(
      trimmed
    )
  ) {
    return 'temporary_statement';
  }

  // Pure small-talk / passing remarks / standalone factual question without durable personal disclosure
  const norm = normalizeMemoryTextForMatch(trimmed);
  const hasDurableFirstPersonMarker =
    /\b(?:prefer|wole|ucze\s+sie|learn\s+better|learn\s+best|preparing\s+for|przygotowuj|zdaje\s+matur|pracuje\s+nad|working\s+on\s+a?\s*project|difficulty|struggle|trudnos|myle\s+sie|studiuj|chodze\s+do|interesuje|pasj|wzrokow|sluchow|krok\s+po\s+kroku|step\s+by\s+step|practical\s+examples|praktyczn\w*\s+przyklad)\b/i.test(
      norm
    );

  if (
    /^(?:cze[sś][cć]|hej|hejka|siema|witaj|dzie[nń]\s+dobry|hello|hi|hey|dzi[eę]ki|dzieki|dzi[eę]kuj[eę]|thanks|thank\s+you|super|[sś]wietnie|ok|okej|rozumiem|jasne)\b[\s,.!?]*(?:jak\s+si[eę]\s+masz|co\s+s[lł]ycha[cć]|how\s+are\s+you)?[!?.\s]*$/i.test(
      trimmed
    )
  ) {
    return 'passing_remark';
  }

  if (trimmed.endsWith('?') && !hasDurableFirstPersonMarker) {
    return 'too_short_or_question';
  }

  if (
    /^(?:co\s+to\s+jest|wyja[sś]nij|opisz|rozwi[aą][zż]|policz|oblicz|przet[lł]umacz|explain|solve|calculate|what\s+is|define)\b/i.test(
      trimmed
    ) &&
    !hasDurableFirstPersonMarker
  ) {
    return 'passing_remark';
  }

  return null;
}

export function categorizeMemoryFact(fact: string): UserMemoryCategory {
  const lower = String(fact || '').toLowerCase();
  const norm = normalizeMemoryTextForMatch(fact);

  if (
    lower.includes('szkoł') ||
    lower.includes('szkol') ||
    lower.includes('liceum') ||
    lower.includes('technikum') ||
    lower.includes('studi') ||
    lower.includes('klas') ||
    lower.includes('uczelni') ||
    lower.includes('kierun') ||
    lower.includes('university') ||
    lower.includes('high school') ||
    lower.includes('college') ||
    lower.includes('majoring')
  ) {
    return 'education';
  }

  if (
    lower.includes('egzamin') ||
    lower.includes('matur') ||
    lower.includes('cel') ||
    lower.includes('zdaję') ||
    lower.includes('zdaje') ||
    lower.includes('rozszerzon') ||
    lower.includes('chcę zdać') ||
    lower.includes('chce zdac') ||
    lower.includes('przygotow') ||
    lower.includes('zaliczyć') ||
    lower.includes('zaliczyc') ||
    /\b(?:exam|examination|preparing for|goal|ielts|toefl|cae|fce|sat|certificate)\b/i.test(norm)
  ) {
    return 'goals';
  }

  if (
    /\b(?:short explanations|concise|brief|detailed explanations|comprehensive|krotk\w*\s+(?:wyjasnien\w*|odpowiedz\w*)|zwiezl\w*|pisz\s+krotko|dlug\w*\s+(?:wyjasnien\w*|odpowiedz\w*)|szczegolow\w*\s+(?:wyjasnien\w*|odpowiedz\w*)|correct my mistakes|speaking practice|pronunciation)\b/i.test(
      norm
    )
  ) {
    return 'communication';
  }

  if (
    lower.includes('wzrokowiec') ||
    lower.includes('słuchowiec') ||
    lower.includes('sluchowiec') ||
    lower.includes('krok po kroku') ||
    lower.includes('przykłady') ||
    lower.includes('przyklady') ||
    lower.includes('schemat') ||
    lower.includes('styl nauki') ||
    lower.includes('wolę') ||
    lower.includes('wole') ||
    /\b(?:practical examples|step[- ]by[- ]step|visual learner|analogies|learn better|learn best|flashcards|language[- ]learning)\b/i.test(
      norm
    )
  ) {
    return 'learning_style';
  }

  if (
    lower.includes('hobby') ||
    lower.includes('interesuj') ||
    lower.includes('pasj') ||
    lower.includes('lubię') ||
    lower.includes('lubie') ||
    lower.includes('fascynuj') ||
    /\b(?:projekt|working on a project)\b/i.test(lower)
  ) {
    return 'interests';
  }

  if (
    lower.includes('mów do mnie') ||
    lower.includes('mow do mnie') ||
    lower.includes('zwracaj się') ||
    lower.includes('zwracaj sie') ||
    lower.includes('pisz krótko') ||
    lower.includes('pisz krotko') ||
    lower.includes('język') ||
    lower.includes('jezyk') ||
    lower.includes('ton') ||
    /\b(?:short explanations|detailed explanations|concise|correct my mistakes|speaking practice|pronunciation)\b/i.test(
      lower
    )
  ) {
    return 'communication';
  }

  if (
    lower.includes('trudność') ||
    lower.includes('trudnosc') ||
    lower.includes('problem') ||
    lower.includes('mylę') ||
    lower.includes('myle') ||
    lower.includes('nie rozumiem') ||
    lower.includes('słabo') ||
    lower.includes('slabo') ||
    /\b(?:difficulty|struggle|hard time|confuse|grammar structure|weak at)\b/i.test(lower)
  ) {
    return 'difficulty';
  }

  if (
    lower.includes('dobrze mi idzie') ||
    lower.includes('świetnie radzę') ||
    lower.includes('swietnie radze') ||
    lower.includes('umiem już') ||
    lower.includes('umiem juz') ||
    lower.includes('mocną stroną') ||
    lower.includes('mocna strona') ||
    /\b(?:good at|strong at|fluent in)\b/i.test(lower)
  ) {
    return 'strength';
  }

  if (
    lower.includes('nazywam się') ||
    lower.includes('nazywam sie') ||
    lower.includes('mam na imię') ||
    lower.includes('mam na imie') ||
    /\bmam\s+\d+\s+lat\b/i.test(lower) ||
    lower.includes('mieszkam')
  ) {
    return 'basic_info';
  }

  return 'preference';
}

function splitFactAndFollowupQuestion(rawFact: string): {
  cleanedFact: string;
  hasQuestion: boolean;
  questionText?: string;
} {
  let cleanedFact = rawFact.trim();
  let hasQuestion = false;
  let questionText: string | undefined;

  const qIndex = rawFact.search(/[?]/);
  if (qIndex !== -1) {
    hasQuestion = true;
    const sentences = rawFact.split(/(?<=[.!?])\s+/);
    const factParts: string[] = [];
    const questionParts: string[] = [];

    for (const s of sentences) {
      if (
        s.includes('?') ||
        /^(?:czy|jak|kiedy|gdzie|ile|dlaczego|co|który|w jaki sposób|czy warto|what|how|when|why|can|could)/i.test(
          s.trim()
        )
      ) {
        questionParts.push(s.trim());
      } else {
        factParts.push(s.trim());
      }
    }

    if (factParts.length > 0) {
      cleanedFact = factParts.join(' ').replace(/[.]+$/, '').trim();
      questionText = questionParts.join(' ').trim();
    } else {
      cleanedFact = rawFact.replace(/[?]+$/, '').trim();
      questionText = rawFact.trim();
    }
  } else {
    cleanedFact = cleanedFact.replace(/[.]+$/, '').trim();
  }

  if (!cleanedFact) {
    cleanedFact = rawFact.trim();
  }

  return { cleanedFact, hasQuestion, questionText };
}

/**
 * Recognizes direct Polish/English remember commands AND polite natural-language remember expressions
 * (e.g. "It would be useful if you remembered that...", "Byłoby przydatne, gdybyś zapamiętał, że...").
 */
export function parseExplicitMemoryIntent(text: string): ParsedExplicitMemoryIntent | null {
  if (!text) return null;
  const trimmed = text.trim();
  if (detectSensitiveMemoryContent(trimmed).sensitive) {
    return null;
  }

  const directPolishRegex =
    /^(?:zapami[eę]taj(?:\s+to)?|pami[eę]taj(?:\s+to)?|zapisz(?:\s+w\s+pami[eę]ci|\s+sobie)?|zanotuj(?:\s+w\s+pami[eę]ci|\s+sobie)?)(?:\s+prosz[eę])?(?:[:\s,]+(?:[zż]e|to[:\s]*|i[zż])?[:\s,]*|[:\s,]+)\s*(.+)$/is;

  const naturalPolishRegex =
    /^(?:(?:to\s+)?by[lł]oby\s+(?:przydatne|pomocne|fajnie|super|dobrze|mi[lł]o)(?:\s+dla\s+mnie)?|dobrze\s+by\s+by[lł]o|warto(?:\s+by[lł]oby)?|chcia[lł](?:a)?bym(?:\s*,)?\s*[zż]eby[sś]|na\s+przysz[lł]o[sś][cć](?:\s+prosz[eę])?|prosz[eę])(?:\s*,)?\s*(?:gdyby[sś]|je[sś]li|[zż]eby[sś]|aby[sś])?\s*(?:sobie\s+)?(?:za)?pami[eę]ta[lł](?:a)?(?:\s*,)?\s*(?:[zż]e|i[zż]|[:\-])?\s*(.+)$/is;

  const naturalEnglishRegex =
    /^(?:it\s+would\s+be\s+(?:useful|helpful|great|good|nice)\s+if\s+you\s+(?:remembered|kept\s+in\s+mind|noted)(?:\s+that)?|please\s+(?:remember|note|keep\s+in\s+mind)(?:\s+that)?|keep\s+in\s+mind(?:\s+that)?|remember\s+for\s+future(?:\s+sessions|[\s\w]*)?(?:\s+that)?|remember\s+that|for\s+future\s+reference\s*,?)\s*(.+)$/is;

  const match =
    trimmed.match(directPolishRegex) ||
    trimmed.match(naturalPolishRegex) ||
    trimmed.match(naturalEnglishRegex);

  if (!match || !match[1]) return null;

  const rawFact = match[1].trim();
  if (rawFact.length < 2) return null;
  if (detectSensitiveMemoryContent(rawFact).sensitive) return null;

  const { cleanedFact, hasQuestion, questionText } = splitFactAndFollowupQuestion(rawFact);
  const category = categorizeMemoryFact(cleanedFact);

  return {
    rawFact,
    cleanedFact,
    category,
    hasQuestion,
    questionText
  };
}

export function checkMemoryProfileContradiction(
  content: string,
  _category: UserMemoryCategory,
  profile?: Partial<UserProfile> | null,
  learningPreferences?: Partial<PersonalizationPreferences> | null
): MemoryProfileContradiction | null {
  if (!content) return null;
  const lower = normalizeMemoryTextForMatch(content);

  // 1. Response length mode vs explicit manual setting
  const effectiveLen =
    learningPreferences?.responseLengthMode === 'manual'
      ? learningPreferences.responseLength
      : profile?.responseLengthMode === 'manual'
      ? profile.responseLength
      : profile?.responseLength;

  if (effectiveLen === 'concise') {
    if (/\b(?:dlugie|szczegolowe|wyczerpujace|rozbudowane|detailed|comprehensive|long explanations)\b/.test(lower)) {
      return {
        field: 'responseLength',
        profileValue: 'concise',
        suggestion:
          'W Twoim profilu ustawiono krótkie i zwięzłe odpowiedzi (concise), a propozycja pamięci sugeruje długie/szczegółowe wyjaśnienia.'
      };
    }
  } else if (effectiveLen === 'comprehensive') {
    if (/\b(?:krotkie|zwiezle|krotko|short|concise|brief)\b/.test(lower)) {
      return {
        field: 'responseLength',
        profileValue: 'comprehensive',
        suggestion:
          'W Twoim profilu ustawiono szczegółowe odpowiedzi (comprehensive), a propozycja pamięci wskazuje na krótkie odpowiedzi.'
      };
    }
  }

  // 2. Explanation method vs manual preference
  const manualExpMethod =
    learningPreferences?.explanationMethod && learningPreferences?.detailLevelMode === 'manual'
      ? learningPreferences.explanationMethod
      : undefined;
  if (manualExpMethod === 'theoretical' && /\b(?:bez teorii|tylko analogie|only analogies|purely practical)\b/.test(lower)) {
    return {
      field: 'explanationMethod',
      profileValue: 'theoretical',
      suggestion: 'W ustawieniach nauki wybrano podejście teoretyczne, które różni się od tej propozycji.'
    };
  }

  // 3. Verified education stage contradiction (handles both canonical slugs & Polish labels)
  const edu = normalizeMemoryTextForMatch(profile?.educationLevel || '');
  const isUniversity = edu === 'university' || edu.includes('studia') || edu.includes('uczelni');
  const isPrimary = edu === 'primary' || edu.includes('podstaw');
  if (isUniversity && /\b(?:podstawow|szkola podstawowa|primary school|grade [1-6])\b/.test(lower)) {
    return {
      field: 'educationLevel',
      profileValue: String(profile?.educationLevel || 'university'),
      suggestion: 'Twój profil ma ustawiony poziom studiów wyższych, a informacja wspomina o szkole podstawowej.'
    };
  }
  if (isPrimary && /\b(?:studiuj|uczelni|doktorat|magisterk|university student|college degree)\b/.test(lower)) {
    return {
      field: 'educationLevel',
      profileValue: String(profile?.educationLevel || 'primary'),
      suggestion: 'Twój profil ma ustawioną szkołę podstawową, a informacja wspomina o studiach wyższych.'
    };
  }

  return null;
}

function buildCandidateId(content: string): string {
  const norm = normalizeMemoryTextForMatch(content).slice(0, 48).replace(/\s+/g, '-');
  let hash = 0;
  for (let i = 0; i < norm.length; i++) {
    hash = (hash * 31 + norm.charCodeAt(i)) >>> 0;
  }
  return `cand-${hash.toString(36)}-${Date.now().toString(36)}`;
}

/**
 * Analyzes a user utterance and yields durable memory candidates with confidence,
 * durability filtering (rejecting temporary/hypothetical/passing remarks & PII),
 * ambiguity detection (staging for user confirmation), and profile reconciliation hints.
 */
export function detectMemoryCandidates(
  text: string,
  options?: {
    profile?: Partial<UserProfile> | null;
    learningPreferences?: Partial<PersonalizationPreferences> | null;
    origin?: 'chat' | 'tutor' | 'manual';
  }
): MemoryCandidate[] {
  const trimmed = String(text || '').trim();
  if (!trimmed) return [];

  const origin = options?.origin || 'chat';
  const nowIso = new Date().toISOString();

  // 1. Strict sensitive data guard
  const sens = detectSensitiveMemoryContent(trimmed);
  if (sens.sensitive) {
    return [
      {
        id: buildCandidateId(trimmed),
        content: trimmed,
        category: 'basic_info',
        kind: 'personal_fact',
        disposition: 'rejected',
        source: 'auto_extracted',
        importance: 'low',
        origin,
        confidence: 0,
        requiresConfirmation: false,
        rejectedReason: 'sensitive_pii',
        createdAt: nowIso
      }
    ];
  }

  // 2. Explicit command or polite natural-language remember request
  const explicit = parseExplicitMemoryIntent(trimmed);
  if (explicit) {
    const contradiction = checkMemoryProfileContradiction(
      explicit.cleanedFact,
      explicit.category,
      options?.profile,
      options?.learningPreferences
    );
    return [
      {
        id: buildCandidateId(explicit.cleanedFact),
        content: explicit.cleanedFact,
        category: explicit.category,
        kind: 'explicit_remember',
        disposition: 'explicit_save',
        source: 'user_specified',
        importance: 'high',
        origin,
        confidence: 0.96,
        requiresConfirmation: false,
        contradictsProfile: contradiction,
        createdAt: nowIso
      }
    ];
  }

  // 3. Reject temporary, hypothetical, passing remarks, or bare questions
  const nonDurable = classifyNonDurableStatement(trimmed);
  if (nonDurable) {
    return [
      {
        id: buildCandidateId(trimmed),
        content: trimmed,
        category: 'preference',
        kind: 'personal_fact',
        disposition: 'rejected',
        source: 'auto_extracted',
        importance: 'low',
        origin,
        confidence: 0.1,
        requiresConfirmation: false,
        rejectedReason: nonDurable,
        createdAt: nowIso
      }
    ];
  }

  // Extract durable candidate signal (ambiguous vs durable)
  const normText = normalizeMemoryTextForMatch(trimmed);
  const isAmbiguous =
    /\b(?:chyba|moze|zastanawiam\s+sie|nie\s+wiem\s+czy|czasem\s+mysle|ostatnio\s+mysle|nie\s+jestem\s+pew(?:ien|na)|maybe|perhaps|i\s+think\s+i\s+might|i\s+(?:m|am)\s+considering|not\s+sure\s+if)\b/i.test(
      normText
    );

  const signalPatterns: Array<{
    kind: MemoryCandidateKind;
    regex: RegExp;
    category: UserMemoryCategory;
    importance: 'high' | 'medium' | 'low';
    confidence: number;
    formatContent: (m: RegExpMatchArray, raw: string) => string;
  }> = [
    // Stable learning preference / explanation method (PL & EN)
    {
      kind: 'explanation_method',
      regex:
        /\b(?:zazwyczaj|zwykle|najlepiej|usually|normally|generally)\s+(?:ucze\s+sie\s+lepiej|rozumiem|zapamietuje|wole|preferuje|learn\s+(?:better|best)|understand\s+(?:better|best))\s*(.+)/i,
      category: 'learning_style',
      importance: 'high',
      confidence: 0.88,
      formatContent: (_m, raw) => raw.replace(/[.]+$/, '').slice(0, 180).trim()
    },
    {
      kind: 'learning_preference',
      regex:
        /\b(?:wole|preferuje|bardziej\s+lubie|i\s+prefer|i\s+like\s+(?:short|detailed|concise|step\s+by\s+step|practical|visual)|jestem\s+(?:wzrokowcem|sluchowcem)|i\s+(?:m|am)\s+a\s+visual\s+learner)\b(.+)?/i,
      category: 'learning_style',
      importance: 'high',
      confidence: 0.86,
      formatContent: (_m, raw) => raw.replace(/[.]+$/, '').slice(0, 180).trim()
    },
    // Long-term educational goals (PL & EN)
    {
      kind: 'long_term_goal',
      regex:
        /\b(?:przygotowuje\s+sie|zdaje\s+mature|zdaje\s+egzamin|moim\s+celem\s+jest|chce\s+(?:zdac|opanowac|dostac\s+sie)|i\s+(?:m|am)\s+preparing\s+for|my\s+goal\s+is\s+to|i\s+am\s+studying\s+for)\s+(.+)/i,
      category: 'goals',
      importance: 'high',
      confidence: 0.9,
      formatContent: (_m, raw) => raw.replace(/[.]+$/, '').slice(0, 180).trim()
    },
    // Ongoing projects (PL & EN)
    {
      kind: 'ongoing_project',
      regex:
        /\b(?:pracuje\s+nad\s+(?:projektem|praca|aplikacja|badaniem)|tworze\s+projekt|i\s+(?:m|am)\s+working\s+on\s+(?:a\s+)?project|my\s+(?:thesis|project)\s+is\s+(?:about|on))\s+(.+)/i,
      category: 'goals',
      importance: 'medium',
      confidence: 0.82,
      formatContent: (_m, raw) => raw.replace(/[.]+$/, '').slice(0, 180).trim()
    },
    // Recurring difficulties (PL & EN)
    {
      kind: 'recurring_difficulty',
      regex:
        /\b(?:ciagle|stale|zawsze|regularnie|czesto|notorycznie|keep\s+having|always\s+have|consistently\s+struggle|repeatedly)\s+(?:mam\s+(?:trudnosc|problem|klopot)|myle\s+sie|difficulty|trouble|struggle|problem)\b(.+)?/i,
      category: 'difficulty',
      importance: 'high',
      confidence: 0.87,
      formatContent: (_m, raw) => raw.replace(/[.]+$/, '').slice(0, 180).trim()
    },
    {
      kind: 'recurring_difficulty',
      regex:
        /\b(?:zawsze\s+mi\s+sie\s+myli|czesto\s+mam\s+problem\s+z|mam\s+trudnosc\s+z|nie\s+moge\s+zapamietac)\s+(.+)/i,
      category: 'difficulty',
      importance: 'high',
      confidence: 0.84,
      formatContent: (_m, raw) => raw.replace(/[.]+$/, '').slice(0, 180).trim()
    },
    // Language-learning approach
    {
      kind: 'language_approach',
      regex:
        /\b(?:w\s+nauce\s+jezyk\w*|podczas\s+(?:rozmow|praktyki)\s+jezykow\w*|when\s+practicing\s+(?:english|german|spanish|french|italian|language)|in\s+language\s+(?:practice|learning))\b(.+)/i,
      category: 'communication',
      importance: 'high',
      confidence: 0.85,
      formatContent: (_m, raw) => raw.replace(/[.]+$/, '').slice(0, 180).trim()
    },
    // Education stage / school / field (when stated clearly)
    {
      kind: 'personal_fact',
      regex:
        /\b(?:chodze\s+do|ucze\s+sie\s+w|studiuje\s+(?:na\s+)?|jestem\s+uczniem|jestem\s+student\w*|i\s+study\s+at|i\s+am\s+in\s+(?:grade|high\s+school|university))\s+(.+)/i,
      category: 'education',
      importance: 'medium',
      confidence: 0.83,
      formatContent: (_m, raw) => raw.replace(/[.]+$/, '').slice(0, 180).trim()
    }
  ];

  for (const sig of signalPatterns) {
    const m = normText.match(sig.regex);
    if (!m) continue;
    const rawContent = sig.formatContent(m, trimmed);
    if (rawContent.length < 6) continue;
    const resolvedCategory = categorizeMemoryFact(rawContent) || sig.category;
    const contradiction = checkMemoryProfileContradiction(
      rawContent,
      resolvedCategory,
      options?.profile,
      options?.learningPreferences
    );
    const needsConfirm = isAmbiguous || Boolean(contradiction);

    return [
      {
        id: buildCandidateId(rawContent),
        content: rawContent,
        category: resolvedCategory,
        kind: sig.kind,
        disposition: needsConfirm ? 'needs_confirmation' : 'auto_save',
        source: 'auto_extracted',
        importance: sig.importance,
        origin,
        confidence: isAmbiguous ? Math.min(0.62, sig.confidence) : sig.confidence,
        requiresConfirmation: needsConfirm,
        contradictsProfile: contradiction,
        createdAt: nowIso
      }
    ];
  }

  // Fallback for standalone ambiguous personal statements (e.g. "Maybe flashcards work better for me")
  if (isAmbiguous && /\b(?:fiszki|quiz|matur|egzamin|angielsk|matematyk|styl|flashcards|quiz|exam)\b/i.test(trimmed)) {
    const clean = trimmed.replace(/[.]+$/, '').slice(0, 180).trim();
    const cat = categorizeMemoryFact(clean);
    return [
      {
        id: buildCandidateId(clean),
        content: clean,
        category: cat,
        kind: 'learning_preference',
        disposition: 'needs_confirmation',
        source: 'auto_extracted',
        importance: 'medium',
        origin,
        confidence: 0.55,
        requiresConfirmation: true,
        contradictsProfile: checkMemoryProfileContradiction(
          clean,
          cat,
          options?.profile,
          options?.learningPreferences
        ),
        createdAt: nowIso
      }
    ];
  }

  return [];
}

function detectPreferenceSlot(text: string): 'response_length' | 'learning_modality' | null {
  const lower = normalizeMemoryTextForMatch(text);
  if (
    /\b(?:krotk\w*\s+(?:wyjasnien\w*|odpowied\w*)|zwiezl\w*|short\s+explanations?|concise|brief|dlug\w*\s+(?:wyjasnien\w*|odpowied\w*)|szczegolow\w*\s+(?:wyjasnien\w*|odpowied\w*)|detailed\s+explanations?|comprehensive\s+explanations?)\b/.test(
      lower
    )
  ) {
    return 'response_length';
  }
  if (/\b(?:wzrokowcem|sluchowcem|visual\s+learner|auditory\s+learner)\b/.test(lower)) {
    return 'learning_modality';
  }
  return null;
}

function tokenJaccardSimilarity(a: string, b: string): number {
  const ta = extractComparableTokens(a);
  const tb = extractComparableTokens(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  const setA = new Set(ta);
  const setB = new Set(tb);
  let intersect = 0;
  setA.forEach((t) => {
    if (setB.has(t)) intersect++;
  });
  const union = setA.size + setB.size - intersect;
  return union > 0 ? intersect / union : 0;
}

const IMPORTANCE_RANK: Record<UserMemoryItem['importance'], number> = {
  low: 1,
  medium: 2,
  high: 3
};

/**
 * Reconciles an incoming memory against existing memories:
 * - Prevents semantic or normalized duplicates.
 * - Updates equivalent or outdated preference-slot memories in place (preserving original ID & createdAt).
 */
export function reconcileMemoryUpsert(
  existingMemories: UserMemoryItem[],
  incoming: UserMemoryItem,
  options?: { allowSlotUpdate?: boolean }
): { memories: UserMemoryItem[]; action: 'created' | 'updated' | 'unchanged'; item: UserMemoryItem } {
  const list = Array.isArray(existingMemories) ? existingMemories.map((m) => ({ ...m })) : [];
  const incContent = getMemoryDisplayContent(incoming);
  const incNorm = normalizeMemoryTextForMatch(incContent);
  const nowIso = new Date().toISOString();

  if (!incContent || !incNorm) {
    return { memories: list, action: 'unchanged', item: incoming };
  }

  let matchIndex = -1;
  let matchReason: 'id' | 'exact' | 'similar' | 'slot_override' | null = null;

  for (let i = 0; i < list.length; i++) {
    const ext = list[i];
    if (!ext) continue;
    const extContent = getMemoryDisplayContent(ext);
    const extNorm = normalizeMemoryTextForMatch(extContent);
    if (!extNorm) continue;

    if (incoming.id && ext.id && String(incoming.id) === String(ext.id)) {
      matchIndex = i;
      matchReason = 'id';
      break;
    }

    if (extNorm === incNorm) {
      matchIndex = i;
      matchReason = 'exact';
      break;
    }

    const sim = tokenJaccardSimilarity(incContent, extContent);
    const compatibleCategory =
      ext.category === incoming.category ||
      ((ext.category === 'communication' || ext.category === 'learning_style' || ext.category === 'preference') &&
        (incoming.category === 'communication' || incoming.category === 'learning_style' || incoming.category === 'preference'));

    if (
      compatibleCategory &&
      (sim >= 0.65 ||
        ((extNorm.includes(incNorm) || incNorm.includes(extNorm)) && Math.min(extNorm.length, incNorm.length) >= 10))
    ) {
      matchIndex = i;
      matchReason = 'similar';
      break;
    }
  }

  // Slot replacement when updating an outdated preference (e.g. detailed -> short)
  if (matchIndex < 0 && (options?.allowSlotUpdate !== false || incoming.source === 'user_specified')) {
    const incSlot = detectPreferenceSlot(incContent);
    if (incSlot) {
      const slotIdx = list.findIndex((ext) => detectPreferenceSlot(getMemoryDisplayContent(ext)) === incSlot);
      if (slotIdx >= 0) {
        matchIndex = slotIdx;
        matchReason = 'slot_override';
      }
    }
  }

  if (matchIndex >= 0 && matchReason) {
    const existing = list[matchIndex];
    const extContent = getMemoryDisplayContent(existing);
    const higherImportance =
      IMPORTANCE_RANK[incoming.importance || 'medium'] >= IMPORTANCE_RANK[existing.importance || 'medium']
        ? incoming.importance || existing.importance || 'medium'
        : existing.importance;

    if (matchReason === 'exact' && IMPORTANCE_RANK[higherImportance] === IMPORTANCE_RANK[existing.importance || 'medium']) {
      return { memories: list, action: 'unchanged', item: existing };
    }

    const useIncomingText =
      matchReason === 'id' ||
      matchReason === 'slot_override' ||
      incoming.source === 'user_specified' ||
      incContent.length >= extContent.length;

    const mergedItem: UserMemoryItem = {
      ...existing,
      category:
        incoming.source === 'user_specified' || matchReason === 'id' || matchReason === 'slot_override'
          ? incoming.category || existing.category
          : existing.category,
      content: useIncomingText ? incContent : extContent,
      createdAt: existing.createdAt || incoming.createdAt || nowIso,
      updatedAt: nowIso,
      source: incoming.source === 'user_specified' ? 'user_specified' : existing.source,
      importance: higherImportance,
      origin: incoming.origin || existing.origin,
      ...(typeof incoming.confidence === 'number'
        ? { confidence: Math.max(incoming.confidence, Number(existing.confidence || 0)) }
        : {}),
      ...(matchReason === 'slot_override'
        ? {
            status: 'reconciled',
            supersedesId: existing.id,
            reconciliationNote: `Zastąpiono poprzednią preferencję („${extContent.slice(0, 60)}”).`
          }
        : incoming.reconciliationNote
        ? { reconciliationNote: incoming.reconciliationNote, status: incoming.status || 'reconciled' }
        : {})
    };

    list[matchIndex] = mergedItem;
    return { memories: list, action: 'updated', item: mergedItem };
  }

  const createdItem: UserMemoryItem = {
    ...incoming,
    content: incContent,
    createdAt: incoming.createdAt || nowIso,
    status: incoming.status || 'active'
  };
  return {
    memories: [createdItem, ...list],
    action: 'created',
    item: createdItem
  };
}

const CATEGORY_SEARCH_ALIASES: Record<string, string> = {
  basic_info: 'podstawowe dane info',
  education: 'edukacja szkola studia klasa',
  learning_style: 'styl nauki style',
  interests: 'zainteresowania hobby',
  goals: 'cele matura egzamin goal',
  knowledge: 'wiedza poziom',
  communication: 'komunikacja odpowiedzi styl',
  preference: 'preferencje preference',
  difficulty: 'trudnosci problemy difficulty',
  strength: 'mocne strony strength',
  learning_pace: 'tempo pace',
  mistake_pattern: 'wzorce bledow mistake'
};

export function searchMemories(
  memories: UserMemoryItem[],
  query: string,
  options?: { category?: string }
): UserMemoryItem[] {
  const list = Array.isArray(memories) ? memories : [];
  const catFilter = options?.category && options.category !== 'all' ? options.category : null;
  const normQ = normalizeMemoryTextForMatch(query);

  return list.filter((m) => {
    if (!m || typeof m !== 'object') return false;
    if (catFilter && m.category !== catFilter) return false;
    if (!normQ) return true;
    const contentNorm = normalizeMemoryTextForMatch(getMemoryDisplayContent(m));
    const catNorm = normalizeMemoryTextForMatch(`${m.category || ''} ${CATEGORY_SEARCH_ALIASES[m.category] || ''}`);
    const sourceNorm = normalizeMemoryTextForMatch(`${m.source || ''} ${m.origin || ''}`);
    return contentNorm.includes(normQ) || catNorm.includes(normQ) || sourceNorm.includes(normQ);
  });
}
