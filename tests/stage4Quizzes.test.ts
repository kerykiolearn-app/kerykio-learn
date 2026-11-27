import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { getQuizScoreStats, ecosystemService } from '../src/services/ecosystemService.ts';
import type { QuizItem } from '../src/types/index.ts';

describe('STAGE 4 — Quizzes: Navigation, Generation and Accuracy Suite', () => {

  it('4.4 Scoring Accuracy: Eliminates the 800% bug and cleanly separates points, counts and percentages', () => {
    // 1. Test case reproducing the reported bug: 5 pytań, 2 poprawne odpowiedzi
    const quizWith5Questions: QuizItem = {
      id: 'quiz-test-1',
      title: 'Równania liniowe',
      subject: 'Matematyka',
      topic: 'Algebra',
      source: 'topic',
      settings: {
        questionCount: 5,
        difficulty: 'medium',
        questionType: 'single_choice',
        timeLimitSeconds: 60,
        source: 'topic'
      },
      questions: [
        { id: 'q1', question: 'Pytanie 1', options: ['A', 'B'], correctIndex: 0, explanation: '', isCorrect: true, userAnswerIndex: 0 },
        { id: 'q2', question: 'Pytanie 2', options: ['A', 'B'], correctIndex: 1, explanation: '', isCorrect: true, userAnswerIndex: 1 },
        { id: 'q3', question: 'Pytanie 3', options: ['A', 'B'], correctIndex: 0, explanation: '', isCorrect: false, userAnswerIndex: 1 },
        { id: 'q4', question: 'Pytanie 4', options: ['A', 'B'], correctIndex: 1, explanation: '', isCorrect: false, userAnswerIndex: 0 },
        { id: 'q5', question: 'Pytanie 5', options: ['A', 'B'], correctIndex: 0, explanation: '', isCorrect: false, userAnswerIndex: 1 }
      ],
      difficulty: 'medium',
      timeLimit: 60,
      currentQuestionIndex: 5,
      answers: { q1: 0, q2: 1, q3: 1, q4: 0, q5: 1 },
      score: 40, // 40%
      status: 'completed',
      createdAt: new Date().toISOString()
    };

    const stats = getQuizScoreStats(quizWith5Questions);

    assert.strictEqual(stats.questionCount, 5, 'Liczba pytań powinna wynosić dokładnie 5');
    assert.strictEqual(stats.correctCount, 2, 'Liczba poprawnych odpowiedzi powinna wynosić 2');
    assert.strictEqual(stats.incorrectCount, 3, 'Liczba błędnych odpowiedzi powinna wynosić 3');
    assert.strictEqual(stats.maxPoints, 5, 'Maksymalna liczba punktów powinna wynosić 5');
    assert.strictEqual(stats.earnedPoints, 2, 'Zdobyte punkty powinny wynosić 2, a nie 40');
    assert.strictEqual(stats.percentage, 40, 'Wynik procentowy powinien wynosić 40%, a nie 800%');

    // 2. Test z 4 poprawnymi odpowiedziami na 5
    const quiz4of5: QuizItem = {
      ...quizWith5Questions,
      id: 'quiz-test-2',
      questions: quizWith5Questions.questions.map((q, idx) => ({
        ...q,
        isCorrect: idx < 4
      })),
      score: 80
    };
    const stats4of5 = getQuizScoreStats(quiz4of5);
    assert.strictEqual(stats4of5.earnedPoints, 4, 'Zdobyte punkty powinny wynosić 4');
    assert.strictEqual(stats4of5.maxPoints, 5, 'Maksymalne punkty to 5');
    assert.strictEqual(stats4of5.percentage, 80, 'Wynik procentowy powinien wynosić 80%, a nie 1600%');

    // 3. Bezpieczna obsługa pustego quizu (brak pytań, dzielenie przez zero)
    const emptyQuiz: QuizItem = {
      ...quizWith5Questions,
      id: 'quiz-test-empty',
      questions: [],
      score: 0
    };
    const emptyStats = getQuizScoreStats(emptyQuiz);
    assert.strictEqual(emptyStats.percentage, 0, 'Wynik pustego quizu powinien wynosić 0%');
    assert.strictEqual(Number.isNaN(emptyStats.percentage), false, 'Wynik nie może być NaN');
  });

  it('4.5 Accurate Review Recommendations: 100% score has ZERO weak concepts and no review recommendations', () => {
    // Utwórz quiz przez ecosystemService
    const perfectQuiz = ecosystemService.createQuiz({
      title: 'Perfekcyjny sprawdzian',
      subject: 'Biologia',
      topic: 'Fotosynteza',
      questions: [
        { id: 'qb1', question: 'Faza jasna', options: ['A', 'B'], correctIndex: 0, explanation: '', subtopic: 'Faza jasna' },
        { id: 'qb2', question: 'Cykl Calvina', options: ['A', 'B'], correctIndex: 1, explanation: '', subtopic: 'Cykl Calvina' }
      ]
    });

    // Udziel samych poprawnych odpowiedzi
    ecosystemService.answerQuestion(perfectQuiz.id, 0, 0); // poprawne
    ecosystemService.answerQuestion(perfectQuiz.id, 1, 1); // poprawne

    const completed = ecosystemService.completeQuiz(perfectQuiz.id);

    assert.strictEqual(completed.score, 100, 'Wynik powinien wynosić 100%');
    assert.strictEqual(completed.weakConcepts?.length, 0, 'Przy 100% lista słabych pojęć (weakConcepts) musi być bezwzględnie pusta');

    // Próba utworzenia powtórki błędów z quizu 100% musi zwrócić null
    const reviewQuiz = ecosystemService.createMistakesReviewQuiz(perfectQuiz.id);
    assert.strictEqual(reviewQuiz, null, 'Dla quizu 100% nie wolno tworzyć powtórki błędów');

    // Sprzątanie
    ecosystemService.deleteQuiz(perfectQuiz.id);
  });

  it('4.1 Breadcrumb & Navigation: Compact breadcrumbs above Quizzes heading and no duplicate panel', () => {
    const learningCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    // 1. Sprawdzenie obecności kompaktowego breadcrumbu nad nagłówkiem
    assert.ok(
      learningCode.includes('Kompaktowa nawigacja okruszkowa (Stage 4.1): Kategorie → [Kategoria] → [Temat]'),
      'LearningView.tsx should include compact breadcrumb comment and markup'
    );
    assert.ok(
      learningCode.includes('!currentQuizCategory ? \'text-cyan-300\' : \'text-slate-400\''),
      'Breadcrumb should highlight current level'
    );

    // 2. Weryfikacja usunięcia zduplikowanego wielkiego panelu breadcrumb z zakładki hierarchy
    assert.strictEqual(
      learningCode.includes('<div className="flex items-center justify-between gap-2 p-3 rounded-2xl liquid-glass-card border border-subtle">\n                          <div className="flex items-center space-x-2 text-xs">'),
      false,
      'Duplicate large breadcrumb panel inside hierarchy subtab should be removed'
    );
  });

  it('4.2 Dynamic Quiz Titles & Editability: Concise title generation, summary, and updateQuizTitle', () => {
    // 1. Weryfikacja metody updateQuizTitle w ecosystemService
    const quiz = ecosystemService.createQuiz({
      title: 'Stary długi tytuł',
      subject: 'Historia',
      topic: 'Średniowiecze',
      questions: [
        { id: 'qh1', question: 'Pytanie', options: ['A', 'B'], correctIndex: 0, explanation: '' }
      ]
    });

    const updated = ecosystemService.updateQuizTitle(quiz.id, 'Nowy zwięzły tytuł');
    assert.strictEqual(updated?.title, 'Nowy zwięzły tytuł', 'updateQuizTitle should update title');
    assert.strictEqual(ecosystemService.getQuiz(quiz.id)?.title, 'Nowy zwięzły tytuł', 'Title update must be persisted in service');

    // Sprzątanie
    ecosystemService.deleteQuiz(quiz.id);

    // 2. Weryfikacja promptu w viteKerykioPlugin.ts: zwięzły tytuł 2-5 słów i 1-2 zdaniowe streszczenie
    const pluginCode = fs.readFileSync(
      path.join(process.cwd(), 'viteKerykioPlugin.ts'),
      'utf8'
    );
    assert.ok(
      pluginCode.includes('wygeneruj zwięzły, naturalny i trafny tytuł quizu (dokładnie 2-5 słów)'),
      'Backend AI prompt must enforce 2-5 words concise title'
    );
    assert.ok(
      pluginCode.includes('zwięzłe podsumowanie quizu (dokładnie 1-2 zdania)'),
      'Backend AI prompt must enforce 1-2 sentence summary'
    );

    // 3. Weryfikacja obecności opcjonalnego pola własnego tytułu w QuizConfigModal.tsx
    const modalCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/quiz/QuizConfigModal.tsx'),
      'utf8'
    );
    assert.ok(
      modalCode.includes('Nazwa quizu (opcjonalnie)'),
      'QuizConfigModal should have custom title input'
    );
  });

  it('4.3 & 4.6 Card Interactions: Entire card is clickable with stopped propagation on inner action buttons', () => {
    const learningCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    // 1. Aktywne quizy: kontener karty ma onClick do otwarcia, a przyciski akcji e.stopPropagation()
    assert.ok(
      learningCode.includes('onClick={() => setActivePlayingQuizId(q.id)}') &&
      learningCode.includes('onClick={(e) => e.stopPropagation()}'),
      'Active and history quiz cards should be clickable with stopPropagation on action buttons'
    );

    // 2. Wszystkie quizy (historia): klikalny wiersz z obsługą inline rename
    assert.ok(
      learningCode.includes('editingQuizTitleId === q.id ?'),
      'Quiz lists should support inline title editing'
    );
  });

  it('4.7 & 4.8 Restrained Liquid Glass & No Unnecessary Separator Borders', () => {
    const learningCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/learning/LearningView.tsx'),
      'utf8'
    );

    // 1. Utwórz cel w nagłówku quizów nie posiada jaskrawej neonowej poświaty 0_4px_16px_rgba(6,182,212,0.25)
    assert.strictEqual(
      learningCode.includes('shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.22),0_4px_16px_rgba(6,182,212,0.25)]'),
      false,
      'Create goal button should not have excessive neon glow in quiz header'
    );

    // 2. Usunięto sztuczne kreski border-t border-subtle/50 z kart kategorii i tematów
    assert.strictEqual(
      learningCode.includes('border-t border-subtle/50 text-xs text-slate-400'),
      false,
      'Quiz category cards should not have artificial horizontal separator lines'
    );
  });

});
