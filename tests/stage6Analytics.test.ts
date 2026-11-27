import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { statisticsService, registerStatisticsEcosystem } from '../src/services/statisticsService.ts';
import { ecosystemService } from '../src/services/ecosystemService.ts';
import { learningPlanService } from '../src/services/learningPlanService.ts';

describe('STAGE 6 — Accurate Analytics & Background Data Processing Suite', () => {

  it('6.1 Single Source of Truth: Flashcards, Quizzes and Plans synchronized with services', () => {
    // 1. Reset i rejestracja ekosystemu
    statisticsService.reset();
    ecosystemService.reset();
    registerStatisticsEcosystem(ecosystemService);

    // 2. Utworzenie talii i kart w ekosystemie
    const deck = ecosystemService.createDeck({
      title: 'Talia testowa Stage 6',
      categoryName: 'Biologia',
      topicName: 'Genetyka',
      cards: [
        { front: 'Co to DNA?', back: 'Kwas deoksyrybonukleinowy' },
        { front: 'Co to RNA?', back: 'Kwas rybonukleinowy' },
        { front: 'Co to gen?', back: 'Jednostka dziedziczności' }
      ]
    });

    // Oznacz 2 karty jako mastered
    ecosystemService.updateCardReview(deck.cards[0].id, true);
    ecosystemService.updateCardReview(deck.cards[1].id, true);
    ecosystemService.updateCardReview(deck.cards[2].id, false);

    // 3. Utworzenie ukończonego quizu w ekosystemie
    const quiz = ecosystemService.createQuiz({
      title: 'Quiz Genetyka',
      subject: 'Biologia',
      topic: 'Genetyka',
      questions: [
        {
          id: 'q1',
          question: 'DNA to:',
          options: ['Kwas', 'Zasada'],
          correctIndex: 0,
          userAnswerIndex: 0,
          isCorrect: true,
          explanation: 'DNA jest kwasem'
        },
        {
          id: 'q2',
          question: 'RNA zawiera:',
          options: ['Uracyl', 'Tyminę'],
          correctIndex: 0,
          userAnswerIndex: 0,
          isCorrect: true,
          explanation: 'RNA ma uracyl'
        }
      ]
    });
    ecosystemService.completeQuiz(quiz.id);

    // 4. Pobranie statystyk - Single Source of Truth
    const stats = statisticsService.getStatistics();

    // Flashcards: 2 opanowane
    assert.strictEqual(
      stats.flashcardsMasteredCount,
      2,
      'Authoritative mastered cards count must equal 2 from ecosystemService'
    );

    // Quizzes: 1 ukończony z wynikiem 100%
    assert.strictEqual(
      stats.completedQuizzesCount,
      1,
      'Authoritative completed quizzes count must equal 1 from ecosystemService'
    );
    assert.strictEqual(
      stats.quizzesAverageScore,
      100,
      'Authoritative quizzes average score must equal 100% from ecosystemService'
    );

    // Cleanup
    ecosystemService.deleteDeck(deck.id);
    ecosystemService.deleteQuiz(quiz.id);
    statisticsService.reset();
  });

  it('6.2 Caching & Invalidation: Lazy cache returns same reference and invalidates on events', () => {
    statisticsService.reset();
    statisticsService.invalidateCache();

    // Pierwsze wywołanie oblicza i cache'uje
    const stats1 = statisticsService.getStatistics();
    // Drugie wywołanie zwraca ten sam obiekt z pamięci podręcznej O(1)
    const stats2 = statisticsService.getStatistics();

    assert.strictEqual(
      stats1,
      stats2,
      'Consecutive getStatistics calls should return cached reference'
    );

    // Zarejestrowanie zdarzenia aktywności unieważnia cache
    statisticsService.recordEvent({
      type: 'exercise',
      durationMinutes: 5,
      subject: 'Matematyka',
      topic: 'Całki'
    });

    const stats3 = statisticsService.getStatistics();
    assert.notStrictEqual(
      stats1,
      stats3,
      'New activity event must invalidate cache and produce a fresh statistics reference'
    );
    assert.strictEqual(
      stats3.completedExercisesCount,
      1,
      'Completed exercises count should be 1'
    );

    // Cleanup
    statisticsService.reset();
  });

  it('6.3 Mathematical Precision & Anti-Double-Counting for Nested Tutor Activities', () => {
    statisticsService.reset();

    // 1. Zdarzenie sesji Tutora trwającej 20 minut
    const tutorSessionId = 'tut-sess-stage6-test';
    statisticsService.recordEvent({
      type: 'tutor',
      durationMinutes: 20,
      durationSeconds: 1200,
      subject: 'Fizyka',
      topic: 'Optyka',
      linkedTutorSessionId: tutorSessionId
    });

    // 2. Quiz rozwiązany W TRAKCIE tej sesji Tutora (5 minut)
    statisticsService.recordEvent({
      type: 'quiz',
      durationMinutes: 5,
      durationSeconds: 300,
      subject: 'Fizyka',
      topic: 'Optyka',
      score: 90,
      linkedTutorSessionId: tutorSessionId // Zagnieżdżony w sesji Tutora
    });

    // 3. Fiszki przejrzane W TRAKCIE tej sesji Tutora (3 minuty)
    statisticsService.recordEvent({
      type: 'flashcard',
      durationMinutes: 3,
      durationSeconds: 180,
      subject: 'Fizyka',
      topic: 'Optyka',
      linkedTutorSessionId: tutorSessionId // Zagnieżdżony w sesji Tutora
    });

    const stats = statisticsService.getStatistics();

    // Łączny czas nauki nie powinien dublować minut quizu (5m) i fiszek (3m),
    // ponieważ są one zagnieżdżone w 20-minutowej sesji Tutora.
    assert.strictEqual(
      stats.totalStudyMinutes,
      20,
      'Nested activities inside Tutor session must NOT double count total study time'
    );
    assert.strictEqual(
      stats.totalStudySeconds,
      1200,
      'Total study seconds must equal 1200s (20 mins), without 300s or 180s duplicate'
    );

    // Formatowanie czasu
    assert.strictEqual(
      statisticsService.formatDuration({ minutes: 20 }),
      '20 min'
    );
    assert.strictEqual(
      statisticsService.formatDuration({ minutes: 75 }),
      '1h 15m'
    );
    assert.strictEqual(
      statisticsService.formatDuration({ seconds: 45 }),
      '45s'
    );

    // Cleanup
    statisticsService.reset();
  });

  it('6.4 Zero Polling & Event-Driven Subscriptions in StatisticsDashboard', () => {
    const dashboardCode = fs.readFileSync(
      path.join(process.cwd(), 'src/components/statistics/StatisticsDashboard.tsx'),
      'utf8'
    );

    // Upewnij się, że bezużyteczny setInterval(..., 1000) został usunięty
    assert.strictEqual(
      dashboardCode.includes('setInterval('),
      false,
      'StatisticsDashboard must NOT use setInterval polling'
    );

    // Weryfikacja subskrypcji zdarzeń
    assert.ok(
      dashboardCode.includes('statisticsService.subscribe('),
      'Should subscribe to statisticsService'
    );
    assert.ok(
      dashboardCode.includes('ecosystemService.subscribe('),
      'Should subscribe to ecosystemService'
    );
    assert.ok(
      dashboardCode.includes('memoryService.subscribe('),
      'Should subscribe to memoryService'
    );
    assert.ok(
      dashboardCode.includes('learningPlanService.subscribe('),
      'Should subscribe to learningPlanService'
    );

    // Weryfikacja prezentacji ukończonych planów nauki w metrykach
    assert.ok(
      dashboardCode.includes('completedPlansCount') ||
      dashboardCode.includes('Plany nauki'),
      'Should display completed study plans in the dashboard'
    );
  });
});
