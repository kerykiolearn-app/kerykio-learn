export interface VerificationReport {
  status: 'verified' | 'partial' | 'unverified';
  verifiedCount: number;
  totalCount: number;
  rejectedCount: number;
  regeneratedCount: number;
  method: 'deterministic+ai_independent_pass' | 'deterministic_only';
  checkedAt: string;
  notes?: string[];
}

export interface QuizValidationIssue {
  index: number;
  reason: string;
}

export interface RawQuizCandidate {
  id?: string;
  question?: string;
  options?: string[];
  correctIndex?: number;
  multipleCorrectIndices?: number[];
  acceptedAnswers?: string[];
  explanation?: string;
  subtopic?: string;
  type?: string;
}

export interface RawFlashcardCandidate {
  id?: string;
  front?: string;
  back?: string;
  explanation?: string;
}

export function normalizeComparisonText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const PLACEHOLDER_OPTION_PATTERNS = [
  /^opcja\s*[a-d1-4]$/i,
  /^odpowiedz\s*[a-d1-4]$/i,
  /^brak\s+danych$/i
];

export function validateQuizQuestionStructure(
  q: RawQuizCandidate,
  expectedType: string = 'single_choice'
): { valid: boolean; reason?: string } {
  const question = typeof q?.question === 'string' ? q.question.trim() : '';
  if (question.length < 8) {
    return { valid: false, reason: 'Zbyt krótka lub pusta treść pytania.' };
  }

  const effectiveType = q?.type || (expectedType === 'mixed' ? 'single_choice' : expectedType);

  if (effectiveType === 'open') {
    const refs = Array.isArray(q?.acceptedAnswers)
      ? q.acceptedAnswers.map((a) => String(a ?? '').trim()).filter(Boolean)
      : [];
    const fallbackOpt = Array.isArray(q?.options) ? String(q.options[0] ?? '').trim() : '';
    if (refs.length === 0 && !fallbackOpt) {
      return { valid: false, reason: 'Pytanie otwarte musi zawierać wzorcową odpowiedź (acceptedAnswers).' };
    }
    return { valid: true };
  }

  const options = Array.isArray(q?.options)
    ? q.options.map((o) => String(o ?? '').trim()).filter(Boolean)
    : [];

  if (options.length < 2) {
    return { valid: false, reason: 'Pytanie posiada mniej niż 2 opcje odpowiedzi.' };
  }

  if (effectiveType === 'true_false' && options.length !== 2) {
    return { valid: false, reason: 'Pytanie Prawda/Fałsz musi posiadać dokładnie 2 opcje.' };
  }

  if (effectiveType === 'multiple_choice') {
    const indices = Array.isArray(q?.multipleCorrectIndices)
      ? Array.from(new Set(q.multipleCorrectIndices.filter((n) => Number.isInteger(n) && n >= 0 && n < options.length)))
      : [];
    if (options.length < 3 || indices.length === 0) {
      return { valid: false, reason: 'Pytanie wielokrotnego wyboru wymaga min. 3 opcji i poprawnych indeksów (multipleCorrectIndices).' };
    }
  } else if (typeof q?.correctIndex !== 'number' || !Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= options.length) {
    return { valid: false, reason: 'Nieprawidłowy indeks poprawnej odpowiedzi (correctIndex).' };
  }

  const normalizedSet = new Set<string>();
  for (const opt of options) {
    const norm = normalizeComparisonText(opt);
    if (!norm) {
      return { valid: false, reason: 'Wykryto pustą opcję odpowiedzi.' };
    }
    if (PLACEHOLDER_OPTION_PATTERNS.some((rx) => rx.test(norm))) {
      return { valid: false, reason: `Wykryto opcję zastępczą typu "${opt}".` };
    }
    if (normalizedSet.has(norm)) {
      return { valid: false, reason: 'Wykryto zduplikowane lub identyczne opcje odpowiedzi.' };
    }
    normalizedSet.add(norm);
  }

  return { valid: true };
}

export function filterValidQuizQuestions(
  candidates: RawQuizCandidate[],
  expectedType: string = 'single_choice'
): { valid: RawQuizCandidate[]; issues: QuizValidationIssue[] } {
  const valid: RawQuizCandidate[] = [];
  const issues: QuizValidationIssue[] = [];
  const seenQuestions = new Set<string>();

  candidates.forEach((item, index) => {
    const res = validateQuizQuestionStructure(item, expectedType);
    if (!res.valid) {
      issues.push({ index, reason: res.reason || 'Niepoprawna struktura pytania.' });
      return;
    }
    const qNorm = normalizeComparisonText(item.question || '');
    if (seenQuestions.has(qNorm)) {
      issues.push({ index, reason: 'Zduplikowane pytanie w obrębie tego samego quizu.' });
      return;
    }
    seenQuestions.add(qNorm);
    valid.push(item);
  });

  return { valid, issues };
}

export function validateFlashcardStructure(card: RawFlashcardCandidate): { valid: boolean; reason?: string } {
  const front = typeof card?.front === 'string' ? card.front.trim() : '';
  const back = typeof card?.back === 'string' ? card.back.trim() : '';

  if (front.length < 3 || back.length < 2) {
    return { valid: false, reason: 'Puste lub zbyt krótkie pole przodu albo tyłu fiszki.' };
  }
  if (normalizeComparisonText(front) === normalizeComparisonText(back)) {
    return { valid: false, reason: 'Przód i tył fiszki zawierają identyczną treść.' };
  }
  return { valid: true };
}

export function filterValidFlashcards(
  candidates: RawFlashcardCandidate[]
): { valid: RawFlashcardCandidate[]; issues: QuizValidationIssue[] } {
  const valid: RawFlashcardCandidate[] = [];
  const issues: QuizValidationIssue[] = [];
  const seenFronts = new Set<string>();

  candidates.forEach((item, index) => {
    const res = validateFlashcardStructure(item);
    if (!res.valid) {
      issues.push({ index, reason: res.reason || 'Niepoprawna struktura fiszki.' });
      return;
    }
    const frontNorm = normalizeComparisonText(item.front || '');
    if (seenFronts.has(frontNorm)) {
      issues.push({ index, reason: 'Zduplikowane pojęcie na przodzie fiszki.' });
      return;
    }
    seenFronts.add(frontNorm);
    valid.push(item);
  });

  return { valid, issues };
}

export function isExplanationConsistentWithAnswerKey(q: {
  type?: string;
  options?: string[];
  correctIndex?: number;
  multipleCorrectIndices?: number[];
  acceptedAnswers?: string[];
  explanation?: string;
}): { consistent: boolean; reason?: string } {
  const explanation = typeof q?.explanation === 'string' ? q.explanation.trim() : '';
  if (explanation.length < 15) {
    return { consistent: false, reason: 'Wyjaśnienie jest puste lub zbyt krótkie.' };
  }

  if (q?.type === 'open') {
    const hasRef = (Array.isArray(q.acceptedAnswers) && q.acceptedAnswers.some((a) => String(a).trim().length > 0)) ||
      Boolean(q.options?.[0]?.trim());
    return hasRef
      ? { consistent: true }
      : { consistent: false, reason: 'Brak wzorcowej odpowiedzi dla pytania otwartego.' };
  }

  const options = Array.isArray(q?.options) ? q.options : [];
  if (q?.type === 'multiple_choice') {
    const indices = Array.isArray(q.multipleCorrectIndices) ? q.multipleCorrectIndices : [];
    const validAll = indices.length > 0 && indices.every((i) => typeof i === 'number' && Boolean(options[i]));
    return validAll
      ? { consistent: true }
      : { consistent: false, reason: 'Brak poprawnych indeksów wielokrotnego wyboru w kluczu.' };
  }

  const correctIdx = typeof q?.correctIndex === 'number' ? q.correctIndex : -1;
  const correctOption = options[correctIdx];
  if (!correctOption) {
    return { consistent: false, reason: 'Brak poprawnej opcji w kluczu odpowiedzi.' };
  }

  const expNorm = normalizeComparisonText(explanation);
  const correctNorm = normalizeComparisonText(correctOption);

  // Sprawdź sprzeczność Prawda/Fałsz na początku wyjaśnienia
  if (options.length === 2 && (correctNorm === 'prawda' || correctNorm === 'falsz')) {
    if (correctNorm === 'prawda' && /^(falsz|nieprawda)\b/.test(expNorm)) {
      return { consistent: false, reason: 'Wyjaśnienie zaczyna się od Fałsz mimo klucza Prawda.' };
    }
    if (correctNorm === 'falsz' && /^prawda\b/.test(expNorm)) {
      return { consistent: false, reason: 'Wyjaśnienie zaczyna się od Prawda mimo klucza Fałsz.' };
    }
  }

  // Wykryj jawne wskazanie innej litery opcji jako poprawnej (np. "poprawna odpowiedź to B" gdy klucz to 0 -> A)
  const expectedLetter = String.fromCharCode(65 + correctIdx).toLowerCase();
  const letterClaimMatch = explanation.match(/poprawn[aąe]\s+(?:odpowied[źz]|opcj[aąe])\s+(?:to\s+)?([A-D])\b/i);
  if (letterClaimMatch && letterClaimMatch[1].toLowerCase() !== expectedLetter) {
    return {
      consistent: false,
      reason: `Wyjaśnienie wskazuje literę ${letterClaimMatch[1].toUpperCase()} zamiast ${expectedLetter.toUpperCase()}.`
    };
  }

  return { consistent: true };
}
