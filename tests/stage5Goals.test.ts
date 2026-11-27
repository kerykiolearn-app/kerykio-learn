import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { goalService } from '../src/services/goalService.ts';
import { learningPlanService } from '../src/services/learningPlanService.ts';
import type { LearningGoal } from '../src/types/index.ts';

describe('STAGE 5 — Educational Goals & AI Personalization Suite', () => {

  it('5.1 Floating Liquid Glass Modal: No harsh cut-off borders (border-b, border-t, bg-slate-950/40)', () => {
    const learningViewCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    // Weryfikacja kontenera modala generowania celów AI
    assert.ok(
      learningViewCode.includes('Generuj cel edukacyjny z AI'),
      'Should contain AI goal generation header'
    );

    // Upewnij się, że nagłówek modala nie ma odciętego paska border-b border-white/10
    const aiModalHeaderMatch = learningViewCode.includes('px-6 pt-6 pb-2 shrink-0');
    assert.strictEqual(
      aiModalHeaderMatch,
      true,
      'AI Goal modal header should have seamless continuous padding without border-b'
    );

    // Upewnij się, że stopka akcji nie ma odciętego paska border-t ani ciemnego bg-slate-950/40
    assert.strictEqual(
      learningViewCode.includes('px-6 pb-6 pt-2 flex justify-end gap-2.5 shrink-0 bg-transparent'),
      true,
      'AI Goal modal footer should be continuous and transparent without border-t or bg-slate-950/40'
    );

    // Upewnij się, że modal ręcznego tworzenia celu jest objęty płynną animacją AnimatePresence
    assert.ok(
      learningViewCode.includes('<AnimatePresence>\n        {isCreatingGoalModalOpen && (') ||
      learningViewCode.includes('<AnimatePresence>\r\n        {isCreatingGoalModalOpen && ('),
      'Manual goal creator modal should be wrapped with AnimatePresence'
    );
  });

  it('5.2 Deep AI Personalization: Intent, Mistakes, and Active Plans passed to AI service & backend', () => {
    const aiServiceCode = fs.readFileSync(
      path.join(process.cwd(), 'src/services/aiService.ts'),
      'utf8'
    );
    const vitePluginCode = fs.readFileSync(
      path.join(process.cwd(), 'viteKerykioPlugin.ts'),
      'utf8'
    );

    // Weryfikacja parametrów w aiService.generateGoalProposal
    assert.ok(
      aiServiceCode.includes('activePlans?: Array<') &&
      aiServiceCode.includes('recentMistakes?: Array<') &&
      aiServiceCode.includes('strugglingTopics?: Array<'),
      'aiService.generateGoalProposal should accept activePlans, recentMistakes, and strugglingTopics'
    );

    // Weryfikacja backendu w viteKerykioPlugin.ts
    assert.ok(
      vitePluginCode.includes('platformy Kerykio Learn'),
      'viteKerykioPlugin prompt should use Kerykio Learn (not legacy Cogni Learn)'
    );

    assert.ok(
      vitePluginCode.includes('ZASADA JĘZYKOWA:') &&
      vitePluginCode.includes('żeńskie formy gramatyczne') &&
      vitePluginCode.includes('męskie formy gramatyczne'),
      'viteKerykioPlugin prompt should include gender-aware Polish linguistic rules'
    );

    assert.ok(
      vitePluginCode.includes('recentMistakes') &&
      vitePluginCode.includes('activePlans'),
      'viteKerykioPlugin /api/goals/generate endpoint should ingest recent mistakes and active plans'
    );
  });

  it('5.3 Real Progress Linking: Goal progress dynamically links to active learning plans', () => {
    // Utwórz plan nauki w learningPlanService
    const plan = learningPlanService.savePlan({
      title: 'Plan Maturalny: Trygonometria i Funkcje',
      topic: 'Trygonometria',
      subject: 'Matematyka',
      timeline: '2 tygodnie',
      currentKnowledge: 'Średniozaawansowany',
      materialsSummary: 'Zadania z arkuszy',
      milestones: [
        {
          stepNumber: 1,
          title: 'Definicje funkcji trygonometrycznych',
          description: 'Sinus, cosinus, tangens w trójkącie prostokątnym',
          estimatedMinutes: 45
        },
        {
          stepNumber: 2,
          title: 'Wzory redukcyjne i tożsamości',
          description: 'Jedynka trygonometryczna i tangens',
          estimatedMinutes: 60
        }
      ]
    });

    assert.ok(plan && plan.id, 'Learning plan should be created');

    // Utwórz powiązany cel edukacyjny
    const goal = goalService.createGoal({
      title: 'Zdać sprawdzian z trygonometrii',
      subject: 'Matematyka',
      topics: ['Trygonometria'],
      targetDate: '2026-11-20'
    });

    assert.ok(goal && goal.id, 'Goal should be created');
    
    // Początkowy postęp celu - plan ma 0/2 zaliczone kroki
    const initialProgress = goalService.calculateGoalProgress(goal);
    assert.strictEqual(initialProgress, 0, 'Initial progress should be 0% when no steps completed');

    // Zalicz pierwszy krok planu nauki
    learningPlanService.toggleStep(plan.id, 1);
    
    // Sprawdź czy postęp celu wzrósł proporcjonalnie
    const updatedProgress1 = goalService.calculateGoalProgress(goal);
    assert.ok(
      updatedProgress1 > 0 && updatedProgress1 < 100,
      `Progress after step 1 should be between 0 and 100% (was: ${updatedProgress1}%)`
    );

    // Zalicz drugi (ostatni) krok planu nauki
    learningPlanService.toggleStep(plan.id, 2);

    // Ponieważ wszystkie kroki planu powiązanego z celem zostały zaliczone i pokryto temat,
    // postęp celu powinien osiągnąć 100%
    const finalProgress = goalService.calculateGoalProgress(goal);
    assert.strictEqual(finalProgress, 100, `Completed plan should yield 100% goal progress (was: ${finalProgress}%)`);

    // Posprzątaj dane testowe
    learningPlanService.deletePlan(plan.id);
    goalService.deleteGoal(goal.id);
  });

  it('5.3 Real Progress Linking: Automatic recalculation respects manual goal completion', () => {
    const goal = goalService.createGoal({
      title: 'Cel Manualny Test Stage 5',
      subject: 'Historia',
      topics: ['II Wojna Światowa']
    });

    // Manualnie oznacz cel jako ukończony
    goalService.updateGoal(goal.id, { completed: true, progressPercent: 100 });
    let current = goalService.getGoal(goal.id);
    assert.strictEqual(current?.completed, true);
    assert.strictEqual(current?.progressPercent, 100);

    // Wywołaj przeliczenie w tle
    goalService.recalculateAllGoalProgress();
    current = goalService.getGoal(goal.id);

    // Ręczne ukończenie musi zostać zachowane
    assert.strictEqual(current?.completed, true, 'Manually completed goal should remain completed');
    assert.strictEqual(current?.progressPercent, 100, 'Manually completed goal should retain 100% progress');

    goalService.deleteGoal(goal.id);
  });

  it('5.3 Real Progress Linking: Goal cards provide direct action to open/create matching Study Plan', () => {
    const learningViewCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    // Weryfikacja przycisku akcji "Plan nauki" na karcie celu
    assert.ok(
      learningViewCode.includes('<span>Plan nauki</span>') &&
      learningViewCode.includes('AnimatedPlanCreatorIcon') &&
      learningViewCode.includes('setPlanCustomName(g.title)') &&
      learningViewCode.includes('handleSubSectionChangeWithHistory(\'nauka\')'),
      'Goal cards must include action button to create or open a study plan for the goal topic'
    );

    // Weryfikacja etykiety rozbicia wag uwzględniającej plany nauki
    assert.ok(
      learningViewCode.includes('Plany nauki (25%)'),
      'Goal progress breakdown must display Plany nauki (25%) component'
    );
  });

});
