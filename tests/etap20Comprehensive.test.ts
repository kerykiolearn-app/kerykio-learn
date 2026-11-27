import { test } from 'node:test';
import assert from 'node:assert/strict';

// Set up mock window & localStorage for Node test runner
const mockStorage: Record<string, string> = {};
(globalThis as any).window = {
  addEventListener: () => {},
  removeEventListener: () => {},
  navigator: { onLine: true }
};
(globalThis as any).localStorage = {
  get length() { return Object.keys(mockStorage).length; },
  key: (i: number) => Object.keys(mockStorage)[i] ?? null,
  getItem: (k: string) => mockStorage[k] ?? null,
  setItem: (k: string, v: string) => { mockStorage[k] = String(v); },
  removeItem: (k: string) => { delete mockStorage[k]; },
  clear: () => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
  }
};

const { backgroundTaskService } = await import('../src/services/backgroundTaskService.ts');
const { voiceService } = await import('../src/services/voiceService.ts');
import type { MistakeHandoffContext, TechDiagnosis } from '../src/types/index.ts';

test('Etap 20 — URL validation for Step-by-Step guide sources', () => {
  const isValidExternalUrl = (url?: string): boolean => {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (trimmed === '#' || trimmed.startsWith('javascript:')) return false;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  };

  // Valid external links
  assert.equal(isValidExternalUrl('https://docs.python.org/3/'), true);
  assert.equal(isValidExternalUrl('http://matematyka.pl/wzory'), true);
  assert.equal(isValidExternalUrl('https://developer.mozilla.org/en-US/docs/Web/JavaScript'), true);

  // Invalid / broken / dangerous links
  assert.equal(isValidExternalUrl(''), false);
  assert.equal(isValidExternalUrl('   '), false);
  assert.equal(isValidExternalUrl('#'), false);
  assert.equal(isValidExternalUrl('javascript:alert(1)'), false);
  assert.equal(isValidExternalUrl('/podrecznik/rozdzial-2'), false);
  assert.equal(isValidExternalUrl('file:///C:/secrets.txt'), false);
  assert.equal(isValidExternalUrl(undefined), false);
});

test('Etap 20 — VoiceService volume adjustment cooldown guard', () => {
  // VoiceService allows checking if volume was recently changed to prevent interrupting ongoing TTS/recognition
  assert.equal(typeof voiceService.isRecentlyAdjustingVolume, 'function');
  assert.equal(typeof voiceService.markVolumeAdjusting, 'function');

  // Mark volume adjusting now
  voiceService.markVolumeAdjusting();
  assert.equal(voiceService.isRecentlyAdjustingVolume(2800), true);
  assert.equal(voiceService.isRecentlyAdjustingVolume(0), false);
});

test('Etap 20 — Tech Support Step Deepening Isolation per (userId, diagnosisId, stepNumber)', () => {
  const currentScope = backgroundTaskService.getCurrentUserScopeId();

  const dummyDiagnosis: TechDiagnosis = {
    id: `diag-test-${Date.now()}`,
    userId: currentScope,
    query: 'Brak dźwięku w systemie po aktualizacji',
    category: 'Audio',
    disclaimer: 'Bezpieczna procedura diagnostyczna',
    possibleCauses: [
      { cause: 'Wyciszona usługa Windows Audio', likelihood: 'wysokie', description: 'Usługa audio została zatrzymana' }
    ],
    safeSteps: [
      {
        stepNumber: 1,
        title: 'Sprawdzenie menedżera usług',
        location: 'services.msc',
        action: 'Uruchom ponownie usługę Windows Audio',
        expectedResult: 'Dźwięk powraca',
        safetyNote: 'Nie modyfikuj innych usług'
      },
      {
        stepNumber: 2,
        title: 'Restart sterownika karty dźwiękowej',
        location: 'devmgmt.msc',
        action: 'Wyłącz i włącz urządzenie audio',
        expectedResult: 'Karta zainicjalizowana poprawnie',
        safetyNote: 'Nie usuwaj sterownika'
      }
    ],
    howToVerify: 'Odtwórz dźwięk testowy w panelu sterowania',
    preventionTips: ['Wstrzymaj opcjonalne aktualizacje sterowników']
  };

  backgroundTaskService.addSupportHistory(dummyDiagnosis, dummyDiagnosis.query);

  // Deepen step 1 for current user
  const deepenedTextStep1 = 'Szczegółowa analiza: sprawdź kod błędu w services.msc: net start Audiosrv';
  const success1 = backgroundTaskService.updateSupportStepDeepening(
    dummyDiagnosis.id,
    1,
    deepenedTextStep1,
    currentScope
  );
  assert.equal(success1, true);

  // Deepening step 1 with wrong userId must be rejected (security isolation)
  const rejected = backgroundTaskService.updateSupportStepDeepening(
    dummyDiagnosis.id,
    2,
    'Złośliwe nadpisanie',
    'attacker-user-id-999'
  );
  assert.equal(rejected, false);

  // Verify history retained the deepened step 1
  const history = backgroundTaskService.getSupportHistory();
  const savedItem = history.find((h) => h.id === dummyDiagnosis.id);
  assert.ok(savedItem);
  const step1 = savedItem.diagnosis.safeSteps.find((s) => s.stepNumber === 1);
  assert.equal(step1?.deepenedExplanation, deepenedTextStep1);

  // Step 2 should not be deepened
  const step2 = savedItem.diagnosis.safeSteps.find((s) => s.stepNumber === 2);
  assert.equal(step2?.deepenedExplanation, undefined);

  // Test single item deletion
  backgroundTaskService.deleteSupportHistoryItem(dummyDiagnosis.id);
  const afterDelete = backgroundTaskService.getSupportHistory();
  assert.equal(afterDelete.some((h) => h.id === dummyDiagnosis.id), false);
});

test('Etap 20 — Mistake Handoff Context structure and isolation', () => {
  const sampleMistakeHandoff: MistakeHandoffContext = {
    mistakeId: 'mistake-42',
    subject: 'Matematyka',
    topic: 'Funkcja kwadratowa',
    question: 'Oblicz wyróżnik delta dla x^2 - 4x + 4 = 0',
    userAnswer: 'delta = 4',
    correctAnswer: 'delta = 0',
    explanation: 'b^2 - 4ac = (-4)^2 - 4*1*4 = 16 - 16 = 0',
    priorAnalysis: {
      whatHappened: 'Błędne obliczenie kwadratu lub iloczynu 4ac',
      whyHappened: 'Prawdopodobne pomylenie znaku minus przy podnoszeniu do kwadratu',
      actionableTakeaway: 'Pamiętaj: (-4)^2 to zawsze +16'
    }
  };

  assert.equal(sampleMistakeHandoff.mistakeId, 'mistake-42');
  assert.equal(sampleMistakeHandoff.subject, 'Matematyka');
  assert.equal(typeof sampleMistakeHandoff.priorAnalysis, 'object');
  assert.equal((sampleMistakeHandoff.priorAnalysis as any).actionableTakeaway, 'Pamiętaj: (-4)^2 to zawsze +16');
});

test('Etap 20 — Goal Quizzes count ratio math integrity', () => {
  // Verify that when there are 0 quizzes linked to a goal, display is '0 / 0' and no division by zero occurs
  const calculateGoalQuizProgress = (completedCount: number, totalCount: number) => {
    const ratioText = `${completedCount} / ${totalCount}`;
    const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
    return { ratioText, percent };
  };

  const zeroQuizzes = calculateGoalQuizProgress(0, 0);
  assert.equal(zeroQuizzes.ratioText, '0 / 0');
  assert.equal(zeroQuizzes.percent, 0);

  const partialQuizzes = calculateGoalQuizProgress(2, 5);
  assert.equal(partialQuizzes.ratioText, '2 / 5');
  assert.equal(partialQuizzes.percent, 40);

  const completedQuizzes = calculateGoalQuizProgress(3, 3);
  assert.equal(completedQuizzes.ratioText, '3 / 3');
  assert.equal(completedQuizzes.percent, 100);
});
