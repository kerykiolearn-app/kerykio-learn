import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  learningPlanService,
  calculateDeadlineDate,
  calculateTotalDurationMinutes,
  isPlanCompleted
} from '../src/services/learningPlanService.ts';
import type { LearningPlanResult, LearningPlanMilestone } from '../src/types/index.ts';

describe('Stage 2 — Study Plan: Creation, Personalization, Duration and Structure', () => {
  it('1. Name vs Topic vs Scope separation: derives display title accurately with custom name or topic fallback', () => {
    // When custom title is supplied
    const planWithCustomName: LearningPlanResult = {
      title: 'Mój Intensywny Trening Maturalny',
      topic: 'Funkcje kwadratowe i wielomiany',
      subject: 'Matematyka',
      scope: 'Rozdziały 1-4 z podręcznika',
      targetTimeline: 'Za 2 tygodnie',
      currentKnowledge: 'Średniozaawansowany',
      diagnosticSummary: 'Uczeń opanował podstawy, skupiamy się na trudniejszych zadaniach',
      milestones: [
        {
          stepNumber: 1,
          title: 'Wzory Viete’a i postać kanoniczna',
          description: 'Powtórzenie teorii',
          estimatedMinutes: 25,
          completionCondition: 'Poprawne rozwiązanie 3 zadań ze wzorami Viete’a'
        }
      ]
    };

    const saved1 = learningPlanService.savePlan(planWithCustomName);
    assert.equal(saved1.title, 'Mój Intensywny Trening Maturalny');
    assert.equal(saved1.topic, 'Funkcje kwadratowe i wielomiany');
    assert.equal(saved1.scope, 'Rozdziały 1-4 z podręcznika');

    // When custom title is omitted, topic serves as fallback title without breaking
    const planWithoutTitle: LearningPlanResult = {
      topic: 'Fotosynteza faza jasna i ciemna',
      subject: 'Biologia',
      targetTimeline: 'Za 3 dni',
      diagnosticSummary: 'Kluczowe procesy biochemiczne',
      milestones: [
        {
          stepNumber: 1,
          title: 'Fosforylacja fotosyntetyczna',
          description: 'Omówienie fotosystemów',
          estimatedMinutes: 30
        }
      ]
    };

    const saved2 = learningPlanService.savePlan(planWithoutTitle);
    assert.equal(saved2.title, 'Fotosynteza faza jasna i ciemna');
    assert.equal(saved2.topic, 'Fotosynteza faza jasna i ciemna');
  });

  it('2. Total duration calculation: correctly sums milestone minutes without hardcoded estimates', () => {
    const multiStepPlan: LearningPlanResult = {
      title: 'Algorytmy sortowania',
      topic: 'Sortowanie i złożoność',
      subject: 'Informatyka',
      diagnosticSummary: 'Analiza algorytmów',
      milestones: [
        { stepNumber: 1, title: 'Krok 1', description: 'Desc 1', estimatedMinutes: 15 },
        { stepNumber: 2, title: 'Krok 2', description: 'Desc 2', estimatedMinutes: 25 },
        { stepNumber: 3, title: 'Krok 3', description: 'Desc 3', estimatedMinutes: 40 },
        { stepNumber: 4, title: 'Krok 4', description: 'Desc 4', estimatedMinutes: 20 },
        { stepNumber: 5, title: 'Krok 5', description: 'Desc 5', estimatedMinutes: 10 }
      ]
    };

    const totalMinutes = calculateTotalDurationMinutes(multiStepPlan);
    assert.equal(totalMinutes, 110); // 15 + 25 + 40 + 20 + 10 = 110

    const saved = learningPlanService.savePlan(multiStepPlan);
    assert.equal(saved.totalEstimatedMinutes, 110);
  });

  it('3. Dynamic milestones structure: supports 1 step, 5 steps, 10 steps, 20 steps without fixed-to-3 restriction', () => {
    const counts = [1, 2, 5, 8, 14, 20];

    for (const count of counts) {
      const milestones: LearningPlanMilestone[] = Array.from({ length: count }, (_, idx) => ({
        stepNumber: idx + 1,
        title: `Etap ${idx + 1}`,
        description: `Treść etapu ${idx + 1}`,
        estimatedMinutes: 20,
        completionCondition: `Zaliczono etap ${idx + 1}`
      }));

      const plan: LearningPlanResult = {
        title: `Plan ${count} etapów`,
        topic: 'Test elastyczności etapów',
        subject: 'Fizyka',
        diagnosticSummary: 'Diagnoza',
        milestones
      };

      const saved = learningPlanService.savePlan(plan);
      assert.equal(saved.milestones.length, count);
      assert.equal(saved.progressPercent, 0);

      // Check progress calculation after ticking steps
      const updated = learningPlanService.toggleStep(saved.id, 1);
      assert.ok(updated);
      assert.equal(updated.completedSteps.length, 1);
      const expectedPercent = Math.round((1 / count) * 100);
      assert.equal(updated.progressPercent, expectedPercent);
    }
  });

  it('4. Zero steps guard: progress calculation does not produce NaN or Infinity', () => {
    const emptyPlan: LearningPlanResult = {
      title: 'Pusty plan',
      topic: 'Brak etapów',
      subject: 'Inne',
      diagnosticSummary: 'Brak',
      milestones: []
    };

    const saved = learningPlanService.savePlan(emptyPlan);
    assert.equal(saved.milestones.length, 0);
    assert.equal(saved.progressPercent, 0);
    assert.equal(isNaN(saved.progressPercent), false);
  });

  it('5. Completion condition: persists per milestone and reflects completion status', () => {
    const planWithCondition: LearningPlanResult = {
      title: 'Termodynamika',
      topic: 'Zasady termodynamiki',
      subject: 'Fizyka',
      diagnosticSummary: 'Gazy doskonałe',
      milestones: [
        {
          stepNumber: 1,
          title: 'I zasada termodynamiki',
          description: 'Ciepło i praca',
          estimatedMinutes: 30,
          completionCondition: 'Rozwiązanie zadania z przemianą adiabatyczną'
        },
        {
          stepNumber: 2,
          title: 'Cykl Carnota i sprawność',
          description: 'Sprawność silnika cieplnego',
          estimatedMinutes: 35,
          completionCondition: 'Obliczenie maksymalnej sprawności silnika'
        }
      ]
    };

    const saved = learningPlanService.savePlan(planWithCondition);
    assert.equal(saved.milestones[0].completionCondition, 'Rozwiązanie zadania z przemianą adiabatyczną');
    assert.equal(saved.milestones[1].completionCondition, 'Obliczenie maksymalnej sprawności silnika');

    assert.equal(isPlanCompleted(saved), false);

    // Toggle both steps
    learningPlanService.toggleStep(saved.id, 1);
    const fullyDone = learningPlanService.toggleStep(saved.id, 2);
    assert.ok(fullyDone);
    assert.equal(fullyDone.progressPercent, 100);
    assert.equal(isPlanCompleted(fullyDone), true);
  });

  it('6. Deadline date calculation: calculates accurate ISO dates for target timelines', () => {
    const d1 = calculateDeadlineDate('Jutro');
    const d2 = calculateDeadlineDate('Za 3 dni');
    const d3 = calculateDeadlineDate('Za 1 tydzień');
    const d4 = calculateDeadlineDate('Za 2 tygodnie');
    const d5 = calculateDeadlineDate('Za miesiąc');

    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(d1));
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(d2));
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(d3));
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(d4));
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(d5));

    // Ensure chronological order
    assert.ok(new Date(d2).getTime() >= new Date(d1).getTime());
    assert.ok(new Date(d3).getTime() >= new Date(d2).getTime());
    assert.ok(new Date(d4).getTime() >= new Date(d3).getTime());
    assert.ok(new Date(d5).getTime() >= new Date(d4).getTime());
  });

  it('7. Plan deletion confirmation & animated trash can hover: requires user confirmation before deleting plan and uses AnimatedTrashIcon with hover state', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const learningViewCode = fs.readFileSync(path.resolve('src/components/learning/LearningView.tsx'), 'utf-8');

    // State for confirmation
    assert.ok(learningViewCode.includes('confirmDeletePlan'));
    assert.ok(learningViewCode.includes('setConfirmDeletePlan'));

    // Animated trash icon on study plan cards with group/trash and isHovered
    assert.ok(learningViewCode.includes('group/trash p-2 rounded-full smoked-liquid-glass'));
    assert.ok(learningViewCode.includes('hoveredTrashPlanId'));
    assert.ok(learningViewCode.includes('isHovered={hoveredTrashPlanId === plan.id}'));

    // Confirmation dialog structure
    assert.ok(learningViewCode.includes('Usunąć plan nauki?'));
    assert.ok(learningViewCode.includes('handleConfirmDeletePlan'));
    assert.ok(learningViewCode.includes('Plan nauki został pomyślnie usunięty.'));
  });
});
