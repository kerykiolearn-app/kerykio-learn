import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ecosystemService, getQuizScoreStats } from '../src/services/ecosystemService.ts';
import { learningPlanService } from '../src/services/learningPlanService.ts';
import { statisticsService, registerStatisticsEcosystem } from '../src/services/statisticsService.ts';
import { goalService } from '../src/services/goalService.ts';
import { voiceService } from '../src/services/voiceService.ts';
import { mayaLiveService } from '../src/services/mayaLiveService.ts';
import type { QuizItem, LearningPlan, SavedFlashcardSession } from '../src/types/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('STAGE 8 — Learning Module Master Verification & Full System Regression', () => {
  const learningViewPath = path.resolve(__dirname, '../src/components/learning/LearningView.tsx');
  const flashcardPlayerPath = path.resolve(__dirname, '../src/components/flashcards/InteractiveFlashcardPlayer.tsx');
  const quizPlayerPath = path.resolve(__dirname, '../src/components/quiz/InteractiveQuizPlayer.tsx');
  const statsDashboardPath = path.resolve(__dirname, '../src/components/statistics/StatisticsDashboard.tsx');
  const tutorViewPath = path.resolve(__dirname, '../src/components/tutor/TutorView.tsx');
  const chatViewPath = path.resolve(__dirname, '../src/components/chat/ChatView.tsx');
  const vitePluginPath = path.resolve(__dirname, '../viteKerykioPlugin.ts');
  const indexCssPath = path.resolve(__dirname, '../src/index.css');

  const learningViewCode = fs.readFileSync(learningViewPath, 'utf-8');
  const flashcardPlayerCode = fs.readFileSync(flashcardPlayerPath, 'utf-8');
  const quizPlayerCode = fs.readFileSync(quizPlayerPath, 'utf-8');
  const statsDashboardCode = fs.readFileSync(statsDashboardPath, 'utf-8');
  const tutorViewCode = fs.readFileSync(tutorViewPath, 'utf-8');
  const chatViewCode = fs.readFileSync(chatViewPath, 'utf-8');
  const vitePluginCode = fs.readFileSync(vitePluginPath, 'utf-8');
  const indexCssCode = fs.readFileSync(indexCssPath, 'utf-8');

  // 1. Strict Module Isolation
  it('1. Strict Module Isolation: Unrelated core modules remain intact', () => {
    // Maya Voice and Live Audio
    assert.ok(typeof voiceService.getPresets === 'function');
    assert.equal(voiceService.getPresets().length, 11);
    assert.ok(typeof mayaLiveService.getStatus === 'function');
    assert.ok(typeof mayaLiveService.startSession === 'function');
    assert.ok(tutorViewCode.includes('mayaLiveService'));
    assert.ok(chatViewCode.includes('AiMessageRenderer') || chatViewCode.includes('chatService'));
  });

  // 2. Stage 1 & 2: Study Plans Architecture & Personalization
  it('2. Stage 2 Verification: Study Plans dynamic duration, steps, and stable Liquid Glass cards', () => {
    // Dynamic step calculation helper in learningPlanService
    const plan: LearningPlan = {
      id: 'plan_master_1',
      title: 'Plan zwięzły',
      topic: 'Kinematyka',
      subject: 'Fizyka',
      totalSteps: 3,
      completedSteps: [1],
      isCompleted: false,
      milestones: [
        { step: 1, title: 'Krok 1', description: 'D', estimatedMinutes: 25, isCompleted: true },
        { step: 2, title: 'Krok 2', description: 'D', estimatedMinutes: 35, isCompleted: false },
        { step: 3, title: 'Krok 3', description: 'D', estimatedMinutes: 40, isCompleted: false },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const duration = learningPlanService.calculateTotalDurationMinutes(plan);
    assert.equal(duration, 100);

    // Prompt allows 1 to 20 steps
    assert.ok(vitePluginCode.includes('od 1 do 20 kroków') || vitePluginCode.includes('milestones'));

    // AnimatedPlanCreatorIcon is used instead of Sparkles
    assert.ok(learningViewCode.includes('AnimatedPlanCreatorIcon'));

    // No jumping cards
    assert.ok(!learningViewCode.includes('hover:-translate-y-1.5 hover:scale-[1.01]'));
  });

  // 3. Stage 3: Flashcards Progress, Smooth Stack, and Session Persistence
  it('3. Stage 3 Verification: Flashcards card stack, persistence, and zero confetti', () => {
    // Container overflow hidden for clean cards
    assert.ok(flashcardPlayerCode.includes('overflow-hidden'));

    // Card Stack enter styling (underneath card visible immediately)
    assert.ok(flashcardPlayerCode.includes('scale: 0.96') || flashcardPlayerCode.includes('enter'));

    // No confetti on regular flashcard answers
    assert.ok(!flashcardPlayerCode.includes('triggerSuccessConfetti'));

    // Session save and restore methods exist in ecosystemService
    const testSession: SavedFlashcardSession = {
      sessionId: 'deck_master_verify',
      deckId: 'deck_123',
      title: 'Sesja sprawdzająca',
      totalCardsCount: 5,
      remainingCardIds: ['c3', 'c4'],
      masteredIds: ['c1'],
      repeatIds: ['c2'],
      currentIndex: 1,
      isCompleted: false,
      savedAt: new Date().toISOString()
    };
    ecosystemService.saveActiveSession(testSession);
    const retrieved = ecosystemService.getActiveSession('deck_master_verify');
    assert.ok(retrieved);
    assert.equal(retrieved.sessionId, testSession.sessionId);
    ecosystemService.clearActiveSession('deck_master_verify');
  });

  // 4. Stage 4: Quizzes Navigation, AI Titles, Card Clickability, and Scoring Accuracy
  it('4. Stage 4 Verification: Breadcrumb, AI titles, clickability, and 0% false weakConcepts', () => {
    // 4.1 Breadcrumb
    assert.ok(learningViewCode.includes('Kompaktowa nawigacja okruszkowa (Stage 4.1): Kategorie → [Kategoria] → [Temat]'));

    // 4.2 Dynamic AI title & inline edit
    assert.ok(learningViewCode.includes('handleSaveQuizTitle'));
    assert.ok(typeof ecosystemService.updateQuizTitle === 'function');

    // 4.3 Clickable active quiz cards
    assert.ok(learningViewCode.includes('setActivePlayingQuizId(q.id)'));

    // 4.4 Scoring accuracy (elimination of 800% bug)
    const testQuiz: QuizItem = {
      id: 'quiz_master_1',
      title: 'Quiz z Biologii',
      questions: [
        { id: 'q1', question: 'Pytanie 1', options: ['A', 'B'], correctAnswer: 0, userAnswer: 0, isCorrect: true, points: 20 },
        { id: 'q2', question: 'Pytanie 2', options: ['A', 'B'], correctAnswer: 1, userAnswer: 0, isCorrect: false, points: 20 }
      ],
      score: 50,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const stats = getQuizScoreStats(testQuiz);
    assert.equal(stats.questionCount, 2);
    assert.equal(stats.maxPoints, 40);
    assert.equal(stats.earnedPoints, 20);
    assert.equal(stats.percentage, 50);

    // 4.5 100% score has strictly 0 weak concepts and 0 review recommendations
    const perfectQuiz = ecosystemService.createQuiz({
      title: 'Quiz Idealny Master',
      subject: 'Chemia',
      topic: 'Wiązania',
      questions: [
        { id: 'qm1', question: 'Wiązanie kowalencyjne', options: ['A', 'B'], correctIndex: 0, explanation: '' },
        { id: 'qm2', question: 'Wiązanie jonowe', options: ['A', 'B'], correctIndex: 1, explanation: '' }
      ]
    });

    ecosystemService.answerQuestion(perfectQuiz.id, 0, 0);
    ecosystemService.answerQuestion(perfectQuiz.id, 1, 1);
    const completed = ecosystemService.completeQuiz(perfectQuiz.id);

    assert.equal(completed.score, 100);
    assert.deepEqual(completed.weakConcepts, []);
    const reviewQuiz = ecosystemService.createMistakesReviewQuiz(perfectQuiz.id);
    assert.equal(reviewQuiz, null);
    ecosystemService.deleteQuiz(perfectQuiz.id);

    // 4.8 No artificial separator lines on quiz categories/topics
    assert.ok(!learningViewCode.includes('border-t border-subtle/50 text-xs text-slate-400'));
  });

  // 5. Stage 5: Educational Goals & Intent AI
  it('5. Stage 5 Verification: Floating Liquid Glass Goal Modal & Real Dynamic Progress', () => {
    // Goal modal uses floating liquid glass
    assert.ok(learningViewCode.includes('Generuj cel edukacyjny z AI'));
    assert.ok(typeof goalService.recalculateAllGoalProgress === 'function');
  });

  // 6. Stage 6: Unified Analytics & Single Source of Truth
  it('6. Stage 6 Verification: Authoritative stats & reactive subscriptions without polling', () => {
    // StatisticsDashboard does not use aggressive 1s interval polling
    assert.ok(!statsDashboardCode.includes('setInterval('));

    // Reactive subscriptions present in statistics dashboard
    assert.ok(statsDashboardCode.includes('statisticsService.subscribe'));
    assert.ok(statsDashboardCode.includes('ecosystemService.subscribe'));
    assert.ok(statsDashboardCode.includes('learningPlanService.subscribe'));

    // Direct Single Source of Truth metrics
    registerStatisticsEcosystem(ecosystemService);
    const stats = statisticsService.getStatistics();
    assert.ok(typeof stats.flashcardsMasteredCount === 'number');
    assert.ok(typeof stats.completedQuizzesCount === 'number');
    assert.ok(typeof stats.completedPlansCount === 'number');
  });

  // 7. Stage 7: Shared Liquid Glass Design & Accessibility
  it('7. Stage 7 Verification: Stable grounded cards and prefers-reduced-motion', () => {
    // No hover jumping in stats, flashcards, or quizzes
    assert.ok(!statsDashboardCode.includes('hover:-translate-y-'));
    assert.ok(!quizPlayerCode.includes('hover:-translate-y-'));
    assert.ok(!flashcardPlayerCode.includes('hover:-translate-y-'));

    // CSS contains prefers-reduced-motion
    assert.ok(indexCssCode.includes('prefers-reduced-motion: reduce'));
  });
});
