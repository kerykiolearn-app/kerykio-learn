import type { QuizItem, TrackedFlashcardItem } from '../types/index.ts';
import { statisticsService } from './statisticsService.ts';
import { goalService } from './goalService.ts';
import { memoryService } from './memoryService.ts';

type ProgressListener = () => void;

class ProgressService {
  private listeners: Set<ProgressListener> = new Set();

  constructor() {
    // Automatyczne przeliczanie celów przy zmianach w ekosystemie
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', () => {
        goalService.recalculateAllGoalProgress();
        this.notify();
      });
    }
  }

  public subscribe(listener: ProgressListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch (e) {
        console.error('Progress listener error:', e);
      }
    });
  }

  /**
   * Zdarzenie: Ukończenie quizu
   * Aktualizuje statystyki, przelicza cele, rejestruje błędy do pamięci długoterminowej
   */
  public handleQuizCompleted(quiz: QuizItem, estimatedMinutes: number = 3, elapsedSeconds?: number) {
    const sec = elapsedSeconds !== undefined && elapsedSeconds >= 0 ? elapsedSeconds : Math.round(estimatedMinutes * 60);
    statisticsService.recordEvent({
      type: 'quiz',
      durationMinutes: sec / 60,
      durationSeconds: sec,
      subject: quiz.subject,
      topic: quiz.topic,
      score: quiz.score,
      source: quiz.source,
      linkedTutorSessionId: quiz.linkedTutorSessionId,
      details: {
        quizId: quiz.id,
        totalQuestions: quiz.questions.length,
        correctAnswers: quiz.questions.filter((q) => q.isCorrect).length,
        ...(quiz.linkedPlanStep
          ? {
              planId: quiz.linkedPlanStep.planId,
              planStepNumber: quiz.linkedPlanStep.stepNumber,
              linkedPlanStep: quiz.linkedPlanStep
            }
          : {})
      }
    });

    // Zarejestruj nierozwiązane błędy z quizu do pamięci lub automatycznie opanuj wcześniej popełnione
    quiz.questions.forEach((q) => {
      if (q.isCorrect === false) {
        memoryService.recordMistake(
          quiz.subject,
          quiz.topic,
          `Błąd w pytaniu: ${q.question}`,
          q.explanation,
          'quiz'
        );
      } else if (q.isCorrect === true) {
        // Automatyczne opanowywanie błędu: jeśli użytkownik poprawnie odpowiedział na to pytanie
        memoryService.autoResolveMatchingMistake(
          quiz.subject,
          `Błąd w pytaniu: ${q.question}`,
          `Prawidłowa odpowiedź w quizie: "${quiz.title || quiz.topic}"`
        );
      }
    });

    goalService.recalculateAllGoalProgress();
    this.notify();
  }

  /**
   * Zdarzenie: Przećwiczenie fiszki
   * Aktualizuje pamięć o trudnościach (dla AI) oraz postęp celów
   */
  public handleFlashcardReviewed(card: TrackedFlashcardItem, mastered: boolean, _linkedTutorSessionId?: string) {
    const cleanSubject =
      card.categoryId && !/^cat-\d+/i.test(card.categoryId)
        ? card.categoryId
        : 'Fiszki';
    if (!mastered) {
      memoryService.recordMistake(
        cleanSubject,
        card.topic || 'Pojęcie',
        `Trudność z pojęciem: ${card.front}`,
        card.back,
        'flashcards'
      );
    } else {
      memoryService.autoResolveMatchingMistake(
        cleanSubject,
        `${card.topic || ''} ${card.front}`,
        `Opanowano pojęcie w fiszkach: "${card.front}"`
      );
    }

    goalService.recalculateAllGoalProgress();
    this.notify();
  }

  /**
   * Zdarzenie: Zakończenie sesji z Tutorem AI
   */
  public handleTutorSessionCompleted(session: {
    durationMinutes: number;
    subject?: string;
    topic?: string;
    messageCount?: number;
  }) {
    statisticsService.recordEvent({
      type: 'tutor',
      durationMinutes: Math.max(1, Math.round(session.durationMinutes || 1)),
      subject: session.subject,
      topic: session.topic,
      source: 'tutor',
      details: {
        messageCount: session.messageCount || 0
      }
    });

    goalService.recalculateAllGoalProgress();
    this.notify();
  }

  /**
   * Zdarzenie: Ukończenie zadania / ćwiczenia
   */
  public handleExerciseCompleted(exercise: {
    subject?: string;
    topic?: string;
    durationMinutes?: number;
  }) {
    statisticsService.recordEvent({
      type: 'exercise',
      durationMinutes: Math.max(1, Math.round(exercise.durationMinutes || 5)),
      subject: exercise.subject,
      topic: exercise.topic
    });

    goalService.recalculateAllGoalProgress();
    this.notify();
  }
}

export const progressService = new ProgressService();
