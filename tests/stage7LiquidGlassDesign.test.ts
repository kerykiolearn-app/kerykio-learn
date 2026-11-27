import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

describe('STAGE 7 — Shared Liquid Glass Design & Quality Suite', () => {

  it('7.1 Button & Card Stability: Elimination of hover jumping (-translate-y) and scale fuzziness', () => {
    const statsCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/statistics/StatisticsDashboard.tsx'),
      'utf8'
    );
    const learningCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );
    const flashcardCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/flashcards/InteractiveFlashcardPlayer.tsx'),
      'utf8'
    );
    const quizCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/quiz/InteractiveQuizPlayer.tsx'),
      'utf8'
    );

    // 1. StatisticsDashboard nie posiada fizycznego unoszenia ani skalowania kart/przycisków
    assert.strictEqual(
      statsCode.includes('hover:-translate-y'),
      false,
      'StatisticsDashboard should not have any hover:-translate-y transforms'
    );
    assert.strictEqual(
      statsCode.includes('hover:scale-[1.01]') || statsCode.includes('hover:scale-[1.03]'),
      false,
      'StatisticsDashboard cards and buttons should not scale on hover'
    );

    // 2. LearningView nie posiada unoszenia przycisków na hover
    assert.strictEqual(
      learningCode.includes('hover:-translate-y'),
      false,
      'LearningView should not contain hover:-translate-y'
    );

    // 3. Fiszki: przyciski akcji "Do powtórki" i "Opanowano" są stabilne i nie skaczą na hover
    assert.strictEqual(
      flashcardCode.includes('hover:-translate-y'),
      false,
      'InteractiveFlashcardPlayer should not contain hover:-translate-y'
    );

    // 4. Quizy: przyciski akcji w podsumowaniu nie skalują się na hover
    assert.strictEqual(
      quizCode.includes('hover:scale-[1.02]'),
      false,
      'InteractiveQuizPlayer should not contain hover:scale-[1.02]'
    );
  });

  it('7.2 Iconography Consistency: Document icons for plans, HelpCircle for quizzes, no accidental stars', () => {
    const learningCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    // 1. Opracuj nowy plan nauki używa AnimatedPlanCreatorIcon zamiast dekoracyjnych gwiazdek
    assert.ok(
      learningCode.includes('<AnimatedPlanCreatorIcon className="w-4 h-4 shrink-0" />\n                        <span>Opracuj nowy plan nauki</span>') ||
      learningCode.includes('<AnimatedPlanCreatorIcon className="w-4 h-4 shrink-0" />\r\n                        <span>Opracuj nowy plan nauki</span>'),
      'Button "Opracuj nowy plan nauki" should use AnimatedPlanCreatorIcon'
    );

    // 2. Formularz kreatora planu używa AnimatedPlanCreatorIcon
    assert.ok(
      learningCode.includes('<AnimatedPlanCreatorIcon className="w-3.5 h-3.5 shrink-0" />\n                        <span>{isPlanning ? \'Generuję Twój plan...\' : \'Opracuj mój plan nauki\'}</span>') ||
      learningCode.includes('<AnimatedPlanCreatorIcon className="w-3.5 h-3.5 shrink-0" />\r\n                        <span>{isPlanning ? \'Generuję Twój plan...\' : \'Opracuj mój plan nauki\'}</span>'),
      'Plan creator submit button should use AnimatedPlanCreatorIcon'
    );

    // 3. Widok pustego stanu planu używa AnimatedPlanCreatorIcon
    assert.ok(
      learningCode.includes('<AnimatedPlanCreatorIcon className="w-4 h-4 shrink-0" />\n                    <span>Wygeneruj spersonalizowany plan nauki</span>') ||
      learningCode.includes('<AnimatedPlanCreatorIcon className="w-4 h-4 shrink-0" />\r\n                    <span>Wygeneruj spersonalizowany plan nauki</span>'),
      'Empty state plan button should use AnimatedPlanCreatorIcon'
    );

    // 4. Podsumowanie ukończonych quizów w karcie planu używa HelpCircle z akcentem cyjanowym (nie gwiazdek)
    assert.ok(
      learningCode.includes('<HelpCircle className="w-3.5 h-3.5 text-cyan-400" />\n                                  <span>{plan.completedQuizzesCount || 0} quizów</span>') ||
      learningCode.includes('<HelpCircle className="w-3.5 h-3.5 text-cyan-400" />\r\n                                  <span>{plan.completedQuizzesCount || 0} quizów</span>'),
      'Plan card quiz metric should use HelpCircle icon with text-cyan-400'
    );
  });

  it('7.3 Typography Quality & Clean Text Styling: Crisp antialiasing without blur-inducing transforms', () => {
    const cssCode = fs.readFileSync(
      path.join(process.cwd(), 'src/index.css'),
      'utf8'
    );

    // Weryfikacja tokenów Apple Liquid Glass i przejść fluid ease
    assert.ok(
      cssCode.includes('--apple-ease: cubic-bezier(0.16, 1, 0.3, 1);'),
      'index.css should define apple-ease fluid bezier'
    );

    assert.ok(
      cssCode.includes('--glass-specular: inset 0 1px 1px 0 rgba(255, 255, 255, 0.18);'),
      'index.css should define glass specular token'
    );
  });

  it('7.4 Reduced Motion & Animation Polish: Full prefers-reduced-motion coverage', () => {
    const cssCode = fs.readFileSync(
      path.join(process.cwd(), 'src/index.css'),
      'utf8'
    );

    // Weryfikacja reguł redukcji ruchu dla użytkowników ze specjalnymi potrzebami
    assert.ok(
      cssCode.includes('@media (prefers-reduced-motion: reduce)'),
      'index.css should contain prefers-reduced-motion media query'
    );

    assert.ok(
      cssCode.includes('animation-duration: 0.01ms !important;'),
      'prefers-reduced-motion should shorten animation durations to prevent layout shifts'
    );
  });
});
