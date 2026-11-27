import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDeadlineDate,
  isPlanCompleted,
  learningPlanService
} from '../src/services/learningPlanService.ts';
import type { StoredLearningPlan } from '../src/types/index.ts';

test('Learning Plan Service - calculateDeadlineDate and isPlanCompleted', () => {
  const today = new Date().toISOString().split('T')[0];

  // 1. Dziś / 1 dzień
  const d1 = calculateDeadlineDate('1 dzień (intensywny sprint)');
  assert.ok(d1 >= today);

  // 2. 1 tydzień
  const d7 = calculateDeadlineDate('1 tydzień (optymalny rozkład)');
  const diffDays = Math.round((new Date(d7).getTime() - new Date(today).getTime()) / (1000 * 3600 * 24));
  assert.equal(diffDays, 7);

  // 3. isPlanCompleted
  const activePlan: StoredLearningPlan = {
    id: 'test-active',
    topic: 'Fizyka kwantowa',
    subject: 'Fizyka',
    targetTimeline: '1 tydzień',
    diagnosticSummary: 'Podsumowanie',
    level: 'Średniozaawansowany',
    deadlineDate: '2099-01-01',
    status: 'active',
    completedSteps: [1],
    progressPercent: 33,
    milestones: [
      { stepNumber: 1, title: 'Krok 1', description: 'Opis', estimatedMinutes: 20, conceptsToMaster: [], practiceAction: '' },
      { stepNumber: 2, title: 'Krok 2', description: 'Opis', estimatedMinutes: 20, conceptsToMaster: [], practiceAction: '' },
      { stepNumber: 3, title: 'Krok 3', description: 'Opis', estimatedMinutes: 20, conceptsToMaster: [], practiceAction: '' }
    ],
    createdAt: new Date().toISOString()
  };

  assert.equal(isPlanCompleted(activePlan), false);

  // Oznaczenie wszystkich kroków powoduje zaliczenie planu
  const fullyDonePlan: StoredLearningPlan = {
    ...activePlan,
    completedSteps: [1, 2, 3],
    status: 'completed'
  };
  assert.equal(isPlanCompleted(fullyDonePlan), true);

  // Przeterminowany plan automatycznie trafia do zakończonych
  const expiredPlan: StoredLearningPlan = {
    ...activePlan,
    deadlineDate: '2020-01-01'
  };
  assert.equal(isPlanCompleted(expiredPlan), true);
});

test('Learning Plan Service - savePlan, toggleStep, recordChatActivity and recordQuizCompletion', () => {
  learningPlanService.reset();

  const saved = learningPlanService.savePlan({
    topic: 'Ciągi liczbowe',
    subject: 'Matematyka',
    targetTimeline: '2 tygodnie',
    diagnosticSummary: 'Diagnoza dydaktyczna dla ciągów',
    level: 'Średniozaawansowany',
    milestones: [
      {
        stepNumber: 1,
        title: 'Ciąg arytmetyczny',
        description: 'Wzór ogólny i suma wyrazów',
        estimatedMinutes: 25,
        subtopics: ['Różnica ciągu', 'Wzór na an', 'Suma Sn'],
        whatToWatchFor: 'Nie myl r z q',
        pitfalls: ['Błędne indeksowanie od 0 zamiast od 1'],
        conceptsToMaster: ['r', 'a1', 'Sn'],
        practiceAction: 'Oblicz sumę pierwszych 20 wyrazów'
      },
      {
        stepNumber: 2,
        title: 'Ciąg geometryczny',
        description: 'Iloraz q i potęgowanie',
        estimatedMinutes: 30,
        subtopics: ['Iloraz q', 'Wzór na an', 'Suma Sn'],
        whatToWatchFor: 'Zwróć uwagę na q = 1 i znaki',
        pitfalls: ['Dzielenie przez zero'],
        conceptsToMaster: ['q', 'a1'],
        practiceAction: 'Zbadaj monotoniczność'
      }
    ]
  });

  assert.ok(saved.id.startsWith('plan-'));
  assert.equal(saved.progressPercent, 0);
  assert.equal(saved.completedSteps.length, 0);
  assert.equal(saved.milestones[0].subtopics?.length, 3);
  assert.equal(saved.milestones[0].whatToWatchFor, 'Nie myl r z q');

  // Test ręcznego zaliczenia kroku 1
  const toggled = learningPlanService.toggleStep(saved.id, 1);
  assert.ok(toggled);
  assert.deepEqual(toggled.completedSteps, [1]);
  assert.equal(toggled.progressPercent, 50);

  // Test automatycznego śledzenia aktywności w chacie z niewidocznym tagiem PLAN_TAG
  const chatOk = learningPlanService.recordChatActivity(saved.id, 2);
  assert.equal(chatOk, true);
  const planAfterChat = learningPlanService.getPlanById(saved.id);
  assert.ok(planAfterChat);
  assert.equal(planAfterChat.chatInteractionsCount, 1);
  assert.deepEqual(planAfterChat.completedSteps, [1, 2]);
  assert.equal(planAfterChat.progressPercent, 100);
  assert.equal(planAfterChat.status, 'completed');

  // Test ukończenia quizu z wynikiem >= 50%
  const quizOk = learningPlanService.recordQuizCompletion(saved.id, 2, 80);
  assert.equal(quizOk, true);
  const planAfterQuiz = learningPlanService.getPlanById(saved.id);
  assert.ok(planAfterQuiz);
  assert.equal(planAfterQuiz.completedQuizzesCount, 1);

  // Podział na aktywne i zakończone
  const activePlans = learningPlanService.getActivePlans();
  const completedPlans = learningPlanService.getCompletedPlans();
  assert.equal(completedPlans.length, 1);
  assert.equal(completedPlans[0].id, saved.id);
  assert.equal(activePlans.length, 0);

  // Usunięcie planu
  learningPlanService.deletePlan(saved.id);
  assert.equal(learningPlanService.getPlans().length, 0);
});

test('Learning Plan Tag Extraction - invisible chat tag regex', () => {
  const planTagRegex = /<!--\s*PLAN_TAG:planId=([^&]+)&stepNumber=(\d+)\s*-->/;
  const sampleMessage = 'Wyjaśnij mi ten krok!\n\n<!-- PLAN_TAG:planId=plan-12345&stepNumber=3 -->';
  const match = sampleMessage.match(planTagRegex);

  assert.ok(match);
  assert.equal(match[1], 'plan-12345');
  assert.equal(match[2], '3');

  // Usunięcie tagu z tekstu wyświetlanego użytkownikowi w dymku
  const cleanDisplay = sampleMessage.replace(planTagRegex, '').trim();
  assert.equal(cleanDisplay, 'Wyjaśnij mi ten krok!');
});
