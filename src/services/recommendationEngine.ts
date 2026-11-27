import { goalService } from './goalService';
import { statisticsService } from './statisticsService';
import { memoryService } from './memoryService';
import { ecosystemService } from './ecosystemService';

export interface RecommendationItem {
  id: string;
  type: 'quiz' | 'flashcards' | 'tutor' | 'review' | 'goal';
  title: string;
  description: string;
  subject?: string;
  topic?: string;
  priority: 'high' | 'medium' | 'low';
  reason: string;
  actionLabel: string;
}

class RecommendationEngine {
  /**
   * Generuje inteligentne, spersonalizowane rekomendacje edukacyjne na podstawie ekosystemu
   */
  public getRecommendations(): RecommendationItem[] {
    const recommendations: RecommendationItem[] = [];

    const goals = goalService.getGoals();
    const mistakes = memoryService.getMistakes().filter((m) => !m.resolved);
    const quizzes = ecosystemService.getQuizzes();
    const stats = statisticsService.getStatistics();

    // 1. Pilne cele zbliżające się do terminu
    const urgentGoals = goals.filter((g) => {
      if (g.completed) return false;
      const status = goalService.getDeadlineStatus(g.targetDate);
      return status.status === 'urgent' || status.status === 'upcoming';
    });

    urgentGoals.slice(0, 2).forEach((g) => {
      const status = goalService.getDeadlineStatus(g.targetDate);
      recommendations.push({
        id: `rec-goal-${g.id}`,
        type: 'goal',
        title: `Zbliżający się termin: ${g.title}`,
        description: `Do zrealizowania pozostało ${(100 - g.progressPercent)}% materiału (${status.label}).`,
        subject: g.subject,
        topic: g.topics?.[0],
        priority: 'high',
        reason: `Termin celu: ${status.label}`,
        actionLabel: 'Kontynuuj cel'
      });
    });

    // 2. Nierozwiązane błędy i powtórki
    if (mistakes.length > 0) {
      const topMistake = mistakes.sort((a, b) => (b.frequency || 1) - (a.frequency || 1))[0];
      recommendations.push({
        id: `rec-mistake-${topMistake.id}`,
        type: 'review',
        title: `Powtórz trudny temat: ${topMistake.topic}`,
        description: `Wcześniej pojawił się tu błąd: „${topMistake.mistakeDescription.slice(0, 60)}...”.`,
        subject: topMistake.subject,
        topic: topMistake.topic,
        priority: 'high',
        reason: 'Wykryty wzorzec błędu',
        actionLabel: 'Rozwiąż powtórkę'
      });
    }

    // 3. Quizy ze słabym wynikiem (< 70%)
    const lowScoreQuizzes = quizzes.filter((q) => q.status === 'completed' && (q.score || 0) < 70);
    if (lowScoreQuizzes.length > 0) {
      const quiz = lowScoreQuizzes[0];
      recommendations.push({
        id: `rec-quiz-${quiz.id}`,
        type: 'quiz',
        title: `Popraw wynik w quizie: ${quiz.topic}`,
        description: `Ostatni wynik to ${quiz.score}%. Warto utrwalić wiedzę przed kolejnym sprawdzianem.`,
        subject: quiz.subject,
        topic: quiz.topic,
        priority: 'medium',
        reason: `Wynik quizu: ${quiz.score}%`,
        actionLabel: 'Rozpocznij quiz'
      });
    }

    // 4. Rekomendacja mądrego czasu nauki na podstawie statystyk
    if (stats.peakStudyHourRange) {
      recommendations.push({
        id: 'rec-time-pattern',
        type: 'tutor',
        title: 'Optymalny czas na krótką sesję',
        description: `Najwyższą efektywność osiągasz w porze: ${stats.peakStudyHourRange}. Porozmawiaj krótko z Tutorem.`,
        priority: 'low',
        reason: 'Nawyk efektywnej nauki',
        actionLabel: 'Otwórz Tutora'
      });
    }

    return recommendations;
  }
}

export const recommendationEngine = new RecommendationEngine();
