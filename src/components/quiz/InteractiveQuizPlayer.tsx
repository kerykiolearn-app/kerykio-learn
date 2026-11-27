import React, { useState, useEffect, useRef } from 'react';
import { QuizItem, QuizQuestionItem } from '../../types';
import { ecosystemService, getQuizScoreStats } from '../../services/ecosystemService';
import { progressService } from '../../services/progressService';
import { activityService } from '../../services/activityService';
import { aiService } from '../../services/aiService';
import { profileService } from '../../services/profileService';
import { difficultyService } from '../../services/difficultyService';
import { studyTimerService } from '../../services/studyTimerService';
import { triggerSuccessConfetti, triggerMasteryConfetti } from '../../utils/confetti';
import { soundEffects } from '../../utils/soundEffects';
import { learningPlanService } from '../../services/learningPlanService';
import { isNonPersonalizedMode } from '../../services/modeIsolation';
import {
  Clock,
  Play,
  Pause,
  CheckCircle2,
  XCircle,
  HelpCircle,
  ArrowRight,
  RotateCcw,
  Sparkles,
  BookOpen,
  Layers,
  ChevronRight,
  AlertTriangle,
  Lightbulb,
  Check
} from 'lucide-react';

interface InteractiveQuizPlayerProps {
  quizId: string;
  initialQuiz?: QuizItem;
  ephemeral?: boolean;
  isEmbedded?: boolean;
  onClose?: () => void;
  onOpenFlashcardDeck?: (deckId: string) => void;
  onOpenConfig?: (topic: string, subject: string, difficultyModifier?: 'easier' | 'harder') => void;
  onCurrentQuestionChange?: (question: QuizQuestionItem, index: number) => void;
}

export const InteractiveQuizPlayer: React.FC<InteractiveQuizPlayerProps> = ({
  quizId,
  initialQuiz,
  ephemeral = false,
  isEmbedded = false,
  onClose,
  onOpenFlashcardDeck,
  onOpenConfig,
  onCurrentQuestionChange
}) => {
  const isTransient = Boolean(ephemeral || initialQuiz || isNonPersonalizedMode());
  const [quiz, setQuiz] = useState<QuizItem | undefined>(() =>
    initialQuiz ? { ...initialQuiz, questions: initialQuiz.questions.map((q) => ({ ...q })) } : ecosystemService.getQuiz(quizId)
  );
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [hasAnsweredCurrent, setHasAnsweredCurrent] = useState<boolean>(false);
  const [showJustification, setShowJustification] = useState<boolean>(false);
  const [showDeepExplanation, setShowDeepExplanation] = useState<boolean>(false);
  const [deepExplanationCache, setDeepExplanationCache] = useState<Record<number, {
    explanation: string;
    keyRule: string;
    whyOthersWrong: string;
  }>>({});
  const [isExplainingLoading, setIsExplainingLoading] = useState<boolean>(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [selectedMultiple, setSelectedMultiple] = useState<number[]>([]);
  const [openAnswerText, setOpenAnswerText] = useState<string>('');
  const [isEvaluatingOpen, setIsEvaluatingOpen] = useState<boolean>(false);
  const [openEvalError, setOpenEvalError] = useState<string | null>(null);
  const [flashcardDeckCreated, setFlashcardDeckCreated] = useState<string | null>(null);

  const [currentQuizId, setCurrentQuizId] = useState<string>(quizId);

  useEffect(() => {
    setCurrentQuizId(quizId);
    if (initialQuiz) {
      setQuiz({ ...initialQuiz, questions: initialQuiz.questions.map((q) => ({ ...q })) });
    }
  }, [quizId, initialQuiz]);

  // Timer state
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(true);
  const quizStartTimeRef = useRef<number>(Date.now());
  const [timeRemaining, setTimeRemaining] = useState<number>(() => {
    const q = initialQuiz || ecosystemService.getQuiz(quizId);
    if (!q) return 0;
    return q.timeRemaining !== undefined ? q.timeRemaining : q.timeLimit || 0;
  });

  const timerRef = useRef<any>(null);

  // Sync with ecosystem service
  useEffect(() => {
    if (isTransient) return;
    const unsubscribe = ecosystemService.subscribe(() => {
      const updated = ecosystemService.getQuiz(currentQuizId);
      if (updated) {
        setQuiz({ ...updated });
      }
    });
    return () => unsubscribe();
  }, [currentQuizId, isTransient]);

  // Load current question state
  useEffect(() => {
    if (!quiz) return;
    const currentQ = quiz.questions[quiz.currentQuestionIndex];
    if (currentQ) {
      if (onCurrentQuestionChange) {
        onCurrentQuestionChange(currentQ, quiz.currentQuestionIndex);
      }
      setExplainError(null);
      setOpenEvalError(null);
      if (currentQ.type === 'multiple_choice') {
        if (Array.isArray(currentQ.userMultipleAnswers) && currentQ.isCorrect !== undefined) {
          setSelectedMultiple(currentQ.userMultipleAnswers);
          setHasAnsweredCurrent(true);
        } else {
          setSelectedMultiple([]);
          setHasAnsweredCurrent(false);
          setShowJustification(false);
          setShowDeepExplanation(false);
        }
      } else if (currentQ.type === 'open') {
        if (typeof currentQ.userOpenAnswer === 'string' && currentQ.isCorrect !== undefined) {
          setOpenAnswerText(currentQ.userOpenAnswer);
          setHasAnsweredCurrent(true);
        } else {
          setOpenAnswerText('');
          setHasAnsweredCurrent(false);
          setShowJustification(false);
          setShowDeepExplanation(false);
        }
      } else if (currentQ.userAnswerIndex !== undefined) {
        setSelectedOption(currentQ.userAnswerIndex);
        setHasAnsweredCurrent(true);
      } else {
        setSelectedOption(null);
        setHasAnsweredCurrent(false);
        setShowJustification(false);
        setShowDeepExplanation(false);
      }
    }
  }, [quiz?.currentQuestionIndex, quiz?.id]);

  // Stoper aktywnej sesji nauki Stage 9 (1s rozdzielczość, pauza w tle, bezpieczne checkpointy)
  useEffect(() => {
    if (isTransient || !quiz || quiz.status === 'completed') return;
    const planStep = (quiz as any).linkedPlanStep;
    studyTimerService.startSession({
      sessionId: `quiz-${quiz.id}`,
      module: 'quiz',
      quizId: quiz.id,
      subject: quiz.subject,
      topic: quiz.topic,
      planId: planStep?.planId,
      planStepNumber: planStep?.stepNumber,
      linkedTutorSessionId: quiz.linkedTutorSessionId
    });
    return () => {
      studyTimerService.stopSession();
    };
  }, [quiz?.id, quiz?.status, isTransient]);

  // Timer logic
  useEffect(() => {
    if (!quiz || quiz.timeLimit <= 0 || quiz.status === 'completed' || !isTimerRunning) {
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }

    timerRef.current = setInterval(() => {
      setTimeRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          handleTimeExpire();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [quiz?.status, quiz?.timeLimit, isTimerRunning]);

  const finalizeTransientQuiz = (sourceQuiz: QuizItem): QuizItem => {
    const strongConcepts = Array.from(
      new Set(
        sourceQuiz.questions
          .filter((q) => q.isCorrect)
          .map((q) => q.subtopic || sourceQuiz.topic)
          .filter(Boolean)
      )
    );
    const weakConcepts = Array.from(
      new Set(
        sourceQuiz.questions
          .filter((q) => q.userAnswerIndex !== undefined && !q.isCorrect)
          .map((q) => q.subtopic || sourceQuiz.topic)
          .filter(Boolean)
      )
    );
    const nextQuiz: QuizItem = {
      ...sourceQuiz,
      status: 'completed',
      strongConcepts,
      weakConcepts
    };
    const stats = getQuizScoreStats(nextQuiz);
    return {
      ...nextQuiz,
      earnedPoints: stats.earnedPoints,
      maxPoints: stats.maxPoints,
      scorePercentage: stats.percentage,
      score: stats.percentage
    };
  };

  const handleTimeExpire = () => {
    if (!quiz) return;
    if (isTransient) {
      setQuiz((prev) => (prev ? finalizeTransientQuiz(prev) : prev));
      return;
    }
    const completed = ecosystemService.completeQuiz(quiz.id);
    const trackedSeconds = studyTimerService.stopSession({ skipPersist: true });
    const elapsedMs = Math.max(1000, Date.now() - quizStartTimeRef.current);
    const elapsedSeconds = Math.max(1, trackedSeconds > 0 ? trackedSeconds : Math.round(elapsedMs / 1000));
    const elapsedMinutes = Math.max(0.02, Number((elapsedSeconds / 60).toFixed(2)));
    progressService.handleQuizCompleted(
      completed,
      elapsedMinutes,
      elapsedSeconds
    );
  };

  const handleToggleTimer = () => {
    if (isTimerRunning) {
      setIsTimerRunning(false);
      if (!isTransient) {
        ecosystemService.pauseQuiz(currentQuizId, timeRemaining);
        studyTimerService.pause('manual');
      }
    } else {
      setIsTimerRunning(true);
      if (!isTransient) {
        ecosystemService.resumeQuiz(currentQuizId);
        studyTimerService.resume();
      }
    }
  };

  if (!quiz) {
    return (
      <div className="p-6 bg-slate-900 border border-slate-800 rounded-2xl text-center text-slate-400">
        <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto mb-2" />
        <p>Quiz nie został znaleziony lub został usunięty.</p>
        {onClose && (
          <button
            onClick={onClose}
            className="mt-4 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-sm"
          >
            Zamknij
          </button>
        )}
      </div>
    );
  }

  const currentQ: QuizQuestionItem | undefined = quiz.questions[quiz.currentQuestionIndex];
  const isCompleted = quiz.status === 'completed';


  const handleToggleMultipleOption = (idx: number) => {
    if (hasAnsweredCurrent || isCompleted || !currentQ) return;
    soundEffects.play('click');
    setSelectedMultiple((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx]
    );
  };

  const handleSubmitMultiple = () => {
    if (hasAnsweredCurrent || isCompleted || !currentQ || selectedMultiple.length === 0) return;
    const cleanSelected = Array.from(new Set(selectedMultiple)).sort((a, b) => a - b);
    const expected = Array.from(
      new Set(
        Array.isArray(currentQ.multipleCorrectIndices) && currentQ.multipleCorrectIndices.length > 0
          ? currentQ.multipleCorrectIndices
          : [currentQ.correctIndex]
      )
    ).sort((a, b) => a - b);

    if (isTransient) {
      const isCorrect =
        cleanSelected.length === expected.length &&
        cleanSelected.every((val, idx) => val === expected[idx]);
      setHasAnsweredCurrent(true);
      setQuiz((prev) => {
        if (!prev) return prev;
        const updatedQuestions = prev.questions.map((q, qIdx) =>
          qIdx === prev.currentQuestionIndex
            ? { ...q, userMultipleAnswers: cleanSelected, isCorrect }
            : q
        );
        const nextAnswers = { ...prev.answers, [currentQ.id]: cleanSelected[0] ?? -1 };
        const draft: QuizItem = { ...prev, questions: updatedQuestions, answers: nextAnswers };
        const stats = getQuizScoreStats(draft);
        return {
          ...draft,
          earnedPoints: stats.earnedPoints,
          maxPoints: stats.maxPoints,
          scorePercentage: stats.percentage,
          score: stats.percentage
        };
      });
      if (isCorrect) triggerSuccessConfetti();
      return;
    }

    studyTimerService.recordInteraction();
    const { isCorrect } = ecosystemService.submitMultipleChoiceAnswer(quiz.id, quiz.currentQuestionIndex, cleanSelected);
    setHasAnsweredCurrent(true);
    if (isCorrect) {
      triggerSuccessConfetti();
    } else {
      difficultyService.recordQuizMistake(quiz.subject, currentQ.subtopic || quiz.topic, currentQ.question);
    }
  };

  const handleSubmitOpenAnswer = async () => {
    if (hasAnsweredCurrent || isCompleted || !currentQ || isEvaluatingOpen) return;
    const trimmed = openAnswerText.trim();
    if (!trimmed) return;

    setOpenEvalError(null);
    setIsEvaluatingOpen(true);
    try {
      const result = await aiService.evaluateOpenQuizAnswer({
        question: currentQ.question,
        acceptedAnswers: currentQ.acceptedAnswers || [],
        userAnswer: trimmed,
        topic: currentQ.subtopic || quiz.topic,
        subject: quiz.subject,
        userProfile: isTransient ? undefined : profileService.getProfile()
      });

      if (isTransient) {
        setHasAnsweredCurrent(true);
        setQuiz((prev) => {
          if (!prev) return prev;
          const updatedQuestions = prev.questions.map((q, qIdx) =>
            qIdx === prev.currentQuestionIndex
              ? { ...q, userOpenAnswer: trimmed, isCorrect: result.isCorrect, openEvaluationFeedback: result.feedback }
              : q
          );
          const nextAnswers = { ...prev.answers, [currentQ.id]: result.isCorrect ? 1 : 0 };
          const draft: QuizItem = { ...prev, questions: updatedQuestions, answers: nextAnswers };
          const stats = getQuizScoreStats(draft);
          return {
            ...draft,
            earnedPoints: stats.earnedPoints,
            maxPoints: stats.maxPoints,
            scorePercentage: stats.percentage,
            score: stats.percentage
          };
        });
      } else {
        studyTimerService.recordInteraction();
        ecosystemService.submitOpenAnswer(quiz.id, quiz.currentQuestionIndex, trimmed, result.isCorrect, result.feedback);
        setHasAnsweredCurrent(true);
        if (!result.isCorrect) {
          difficultyService.recordQuizMistake(quiz.subject, currentQ.subtopic || quiz.topic, currentQ.question);
        }
      }

      if (result.isCorrect) {
        triggerSuccessConfetti();
      }
    } catch (err: any) {
      setOpenEvalError(err?.message || 'Nie udało się ocenić odpowiedzi otwartej. Spróbuj ponownie.');
    } finally {
      setIsEvaluatingOpen(false);
    }
  };

  const handleSelectOption = (idx: number) => {
    if (hasAnsweredCurrent || isCompleted || !currentQ) return;
    soundEffects.play('click');
    setSelectedOption(idx);

    if (isTransient) {
      const isCorrect = currentQ.correctIndex === idx;
      setHasAnsweredCurrent(true);
      setQuiz((prev) => {
        if (!prev) return prev;
        const updatedQuestions = prev.questions.map((q, qIdx) =>
          qIdx === prev.currentQuestionIndex
            ? { ...q, userAnswerIndex: idx, isCorrect }
            : q
        );
        const nextAnswers = { ...prev.answers, [currentQ.id]: idx };
        const draft: QuizItem = { ...prev, questions: updatedQuestions, answers: nextAnswers };
        const stats = getQuizScoreStats(draft);
        return {
          ...draft,
          earnedPoints: stats.earnedPoints,
          maxPoints: stats.maxPoints,
          scorePercentage: stats.percentage,
          score: stats.percentage
        };
      });
      if (isCorrect) {
        triggerSuccessConfetti();
      }
      return;
    }

    studyTimerService.recordInteraction();
    const { isCorrect } = ecosystemService.answerQuestion(quiz.id, quiz.currentQuestionIndex, idx);
    setHasAnsweredCurrent(true);

    const activitySource: 'chat' | 'tutor' | 'learning' | 'quiz' | 'flashcards' | 'system' =
      quiz.source === 'tutor' || quiz.linkedTutorSessionId
        ? 'tutor'
        : quiz.source === 'conversation'
        ? 'chat'
        : quiz.source === 'flashcards'
        ? 'flashcards'
        : 'quiz';

    activityService.recordActivity({
      type: 'QUIZ_QUESTION_ANSWERED',
      subject: quiz.subject,
      topic: quiz.topic,
      source: activitySource,
      linkedTutorSessionId: quiz.linkedTutorSessionId,
      details: {
        quizId: quiz.id,
        questionIndex: quiz.currentQuestionIndex,
        isCorrect
      }
    });

    if (isCorrect) {
      triggerSuccessConfetti();
    } else {
      difficultyService.recordQuizMistake(quiz.subject, currentQ.subtopic || quiz.topic, currentQ.question);
    }
  };

  const handleNextQuestion = () => {
    setShowJustification(false);
    setShowDeepExplanation(false);

    if (isTransient) {
      if (!quiz) return;
      const isLast = quiz.currentQuestionIndex + 1 >= quiz.questions.length;
      if (isLast) {
        soundEffects.play('quizCompleted');
        const completedTransient = finalizeTransientQuiz(quiz);
        setQuiz(completedTransient);
        if (completedTransient.score >= 70) {
          triggerMasteryConfetti();
        }
      } else {
        setQuiz((prev) =>
          prev ? { ...prev, currentQuestionIndex: prev.currentQuestionIndex + 1 } : prev
        );
      }
      return;
    }

    studyTimerService.recordInteraction();
    const updated = ecosystemService.advanceQuestion(quiz.id);
    if (updated.status === 'completed') {
      soundEffects.play('quizCompleted');
      const trackedSeconds = studyTimerService.stopSession({ skipPersist: true });
      const elapsedMs = Math.max(1000, Date.now() - quizStartTimeRef.current);
      const elapsedSeconds = Math.max(1, trackedSeconds > 0 ? trackedSeconds : Math.round(elapsedMs / 1000));
      const elapsedMinutes = Math.max(0.02, Number((elapsedSeconds / 60).toFixed(2)));
      progressService.handleQuizCompleted(
        updated,
        elapsedMinutes,
        elapsedSeconds
      );
      difficultyService.recordQuizScore(updated.subject, updated.topic, updated.score);
      if (updated.score >= 85) {
        difficultyService.recordTopicMastery(updated.subject, updated.topic);
      }
      if (updated.score >= 70) {
        triggerMasteryConfetti();
      }

      // Automatyczny postęp etapu w Planie Nauki po ukończeniu powiązanego quizu
      const planStep = (quiz as any).linkedPlanStep || (updated as any).linkedPlanStep;
      if (planStep) {
        learningPlanService.recordQuizCompletion(planStep.planId, planStep.stepNumber, updated.score);
      }
    }
  };

  const handleDeepExplain = async () => {
    if (!currentQ) return;
    const qIndex = quiz.currentQuestionIndex;

    // Jeżeli wyjaśnienie jest aktualnie rozwinięte, kliknięcie je zwija
    if (showDeepExplanation) {
      setShowDeepExplanation(false);
      return;
    }

    // Jeśli wyjaśnienie dla tego pytania zostało już pobrane i zapisane w pamięci:
    if (deepExplanationCache[qIndex]) {
      setShowDeepExplanation(true);
      return;
    }

    // Pobranie wyjaśnienia z backendu AI i zapis w cache
    setExplainError(null);
    setIsExplainingLoading(true);
    try {
      const res = await aiService.explainQuizQuestion({
        question: currentQ.question,
        options: currentQ.options,
        correctIndex: currentQ.correctIndex,
        userChoiceIndex: selectedOption !== null ? selectedOption : undefined,
        topic: currentQ.subtopic || quiz.topic,
        userProfile: isTransient ? undefined : profileService.getProfile()
      });
      setDeepExplanationCache((prev) => ({
        ...prev,
        [qIndex]: res
      }));
      setShowDeepExplanation(true);
      if (!isTransient) {
        difficultyService.recordExplanationRequest(quiz.subject, currentQ.subtopic || quiz.topic, currentQ.question);
      }
    } catch (e: any) {
      console.error('Błąd pobierania głębokiego wyjaśnienia quizu:', e);
      setExplainError(e?.message || 'Nie udało się wygenerować wyjaśnienia. Spróbuj ponownie.');
    } finally {
      setIsExplainingLoading(false);
    }
  };

  const handleRepeatMistakes = () => {
    if (isTransient) {
      if (!quiz) return;
      const wrongQuestions = quiz.questions
        .filter((q) => q.userAnswerIndex !== undefined && !q.isCorrect)
        .map((q, idx) => ({
          ...q,
          id: `${q.id}-retry-${idx}-${Date.now()}`,
          userAnswerIndex: undefined,
          isCorrect: undefined
        }));
      if (wrongQuestions.length === 0) return;
      const retryQuiz: QuizItem = {
        ...quiz,
        id: `ephemeral-retry-${Date.now()}`,
        title: `Powtórka błędów: ${quiz.topic}`,
        questions: wrongQuestions,
        currentQuestionIndex: 0,
        answers: {},
        score: 0,
        earnedPoints: 0,
        maxPoints: wrongQuestions.reduce((s, q) => s + (typeof q.points === 'number' && q.points > 0 ? q.points : 1), 0),
        scorePercentage: 0,
        status: 'active',
        strongConcepts: undefined,
        weakConcepts: undefined
      };
      setCurrentQuizId(retryQuiz.id);
      setQuiz(retryQuiz);
      setSelectedOption(null);
      setHasAnsweredCurrent(false);
      setShowJustification(false);
      setShowDeepExplanation(false);
      setDeepExplanationCache({});
      setTimeRemaining(retryQuiz.timeLimit || 0);
      setIsTimerRunning(true);
      return;
    }

    const reviewQuiz = ecosystemService.createMistakesReviewQuiz(quiz.id);
    if (reviewQuiz) {
      // Przepnij gracza do powtórki
      setCurrentQuizId(reviewQuiz.id);
      setQuiz(reviewQuiz);
      setSelectedOption(null);
      setHasAnsweredCurrent(false);
      setShowJustification(false);
      setShowDeepExplanation(false);
      setDeepExplanationCache({});
      setTimeRemaining(reviewQuiz.timeLimit || 0);
      setIsTimerRunning(true);
    }
  };

  const handleRetryCurrentQuestion = () => {
    if (!quiz || !currentQ) return;
    if (!isTransient) {
      ecosystemService.resetQuestionAnswer(currentQuizId, quiz.currentQuestionIndex);
    } else {
      setQuiz((prev) => {
        if (!prev) return prev;
        const updatedQuestions = prev.questions.map((q, idx) =>
          idx === prev.currentQuestionIndex ? { ...q, userAnswerIndex: undefined, isCorrect: undefined } : q
        );
        const nextAnswers = { ...prev.answers };
        delete nextAnswers[currentQ.id];
        return { ...prev, questions: updatedQuestions, answers: nextAnswers };
      });
    }
    setSelectedOption(null);
    setHasAnsweredCurrent(false);
    setShowJustification(false);
    setShowDeepExplanation(false);
  };

  const handleCreateFlashcardsFromMistakes = () => {
    if (isTransient) return;
    const deck = ecosystemService.createFlashcardsFromQuizMistakes(quiz.id);
    if (deck) {
      setFlashcardDeckCreated(deck.title);
    }
  };

  // ==========================================
  // EKRAN PODSUMOWANIA (QUIZ COMPLETED)
  // ==========================================
  if (isCompleted) {
    const stats = getQuizScoreStats(quiz);
    const correctCount = stats.correctCount;
    const totalCount = stats.questionCount;
    const wrongCount = stats.incorrectCount;

    return (
      <div className="liquid-glass border border-indigo-500/30 rounded-2xl sm:rounded-3xl p-4 sm:p-8 shadow-2xl space-y-5 sm:space-y-6">
        <div className="text-center space-y-2.5 sm:space-y-3">
          <div className="inline-flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
            <Sparkles className="w-7 h-7 sm:w-8 sm:h-8" />
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-white">Podsumowanie quizu</h2>
          <p className="text-slate-400 text-xs sm:text-sm line-clamp-2">{quiz.title}</p>
        </div>

        {/* Wskaźnik wyniku */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3 p-3 sm:p-4 liquid-glass-card rounded-2xl border border-subtle text-center">
          <div>
            <p className="text-[11px] sm:text-xs text-slate-400 font-medium truncate">Wynik</p>
            <p className="text-xl sm:text-2xl font-bold text-indigo-400">
              {stats.earnedPoints}/{stats.maxPoints} <span className="text-xs sm:text-sm text-indigo-300 font-normal">({stats.percentage}%)</span>
            </p>
          </div>
          <div>
            <p className="text-[11px] sm:text-xs text-slate-400 font-medium truncate">Poprawne</p>
            <p className="text-xl sm:text-2xl font-bold text-emerald-400">{correctCount}</p>
          </div>
          <div>
            <p className="text-[11px] sm:text-xs text-slate-400 font-medium truncate">Do powtórki</p>
            <p className="text-xl sm:text-2xl font-bold text-rose-400">{wrongCount}</p>
          </div>
        </div>

        {/* Analiza pojęć */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {wrongCount === 0 && (
            <div className="md:col-span-2 p-4 bg-emerald-950/25 border border-emerald-500/30 rounded-2xl flex items-center justify-center gap-2 text-emerald-300 text-xs sm:text-sm font-semibold text-center">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Znakomity wynik! Wszystkie pytania rozwiązane bezbłędnie — brak zagadnień do powtórki.</span>
            </div>
          )}
          {quiz.strongConcepts && quiz.strongConcepts.length > 0 && (
            <div className="p-4 bg-emerald-950/30 border border-emerald-500/20 rounded-2xl">
              <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm mb-2">
                <CheckCircle2 className="w-4 h-4" />
                <span>Opanowane zagadnienia:</span>
              </div>
              <ul className="text-xs text-slate-300 space-y-1">
                {quiz.strongConcepts.map((item, idx) => (
                  <li key={idx} className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {quiz.weakConcepts && quiz.weakConcepts.length > 0 && (
            <div className="p-4 bg-rose-950/30 border border-rose-500/20 rounded-2xl">
              <div className="flex items-center gap-2 text-rose-400 font-semibold text-sm mb-2">
                <AlertTriangle className="w-4 h-4" />
                <span>Wymaga powtórki:</span>
              </div>
              <ul className="text-xs text-slate-300 space-y-1">
                {quiz.weakConcepts.map((item, idx) => (
                  <li key={idx} className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {flashcardDeckCreated && (
          <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-300 text-xs flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Utworzono talię fiszek: <strong>{flashcardDeckCreated}</strong> w module Fiszki!</span>
          </div>
        )}

        {/* Akcje podsumowujące */}
        <div className="flex flex-col sm:flex-row flex-wrap gap-2.5 pt-2">
          {wrongCount > 0 && (
            <>
              <button
                type="button"
                onClick={handleRepeatMistakes}
                className="flex-1 flex items-center justify-center gap-2 px-5 py-2.5 bg-rose-600/35 hover:bg-rose-600/50 text-rose-100 hover:text-white rounded-full text-xs font-semibold border border-rose-400/40 backdrop-blur-[24px] shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.3),0_8px_24px_-4px_rgba(225,29,72,0.35)] transition-all duration-200 active:scale-95 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Powtórz błędne pytania ({wrongCount})</span>
              </button>

              {!isTransient && (
                <button
                  type="button"
                  onClick={handleCreateFlashcardsFromMistakes}
                  className="flex-1 flex items-center justify-center gap-2 px-5 py-2.5 bg-indigo-600/35 hover:bg-indigo-600/50 text-indigo-100 hover:text-white rounded-full text-xs font-semibold border border-indigo-400/40 backdrop-blur-[24px] shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.3),0_8px_24px_-4px_rgba(79,70,229,0.35)] transition-all duration-200 active:scale-95 cursor-pointer"
                >
                  <Layers className="w-4 h-4" />
                  <span>Zrób fiszki z błędów</span>
                </button>
              )}
            </>
          )}

          {onOpenConfig && (
            <>
              <button
                type="button"
                onClick={() => onOpenConfig(quiz.topic, quiz.subject, 'easier')}
                className="px-4 py-2.5 bg-white/[0.07] hover:bg-white/[0.14] text-slate-200 hover:text-white rounded-full text-xs font-medium border border-white/15 backdrop-blur-[24px] shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.25)] transition-all duration-200 active:scale-95 cursor-pointer"
              >
                Łatwiejszy quiz
              </button>
              <button
                type="button"
                onClick={() => onOpenConfig(quiz.topic, quiz.subject, 'harder')}
                className="px-4 py-2.5 bg-white/[0.07] hover:bg-white/[0.14] text-slate-200 hover:text-white rounded-full text-xs font-medium border border-white/15 backdrop-blur-[24px] shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.25)] transition-all duration-200 active:scale-95 cursor-pointer"
              >
                Trudniejszy quiz
              </button>
            </>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-5 py-2.5 bg-white/[0.07] hover:bg-white/[0.14] text-slate-200 hover:text-white rounded-full text-xs font-medium border border-white/15 backdrop-blur-[24px] shadow-[inset_0_1px_1px_0_rgba(255,255,255,0.25)] sm:ml-auto transition-all duration-200 active:scale-95 cursor-pointer"
            >
              Zakończ
            </button>
          )}
        </div>
      </div>
    );
  }

  // ==========================================
  // EKRAN ROZWIĄZYWANIA PYTANIA
  // ==========================================
  return (
    <div className={isEmbedded ? "space-y-4 sm:space-y-5" : "liquid-glass-card rounded-2xl sm:rounded-3xl p-4 sm:p-7 shadow-2xl space-y-4 sm:space-y-5"}>
      {/* Nagłówek: Postęp, temat i timer */}
      <div className="flex items-center justify-between gap-4 border-b border-subtle/40 pb-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-400 uppercase tracking-wider">
            <span>{quiz.subject}</span>
            <span>•</span>
            <span>Pytanie {quiz.currentQuestionIndex + 1} z {quiz.questions.length}</span>
          </div>
          <h3 className="text-base font-bold text-white mt-0.5 line-clamp-1">{quiz.title}</h3>
        </div>

        {/* Timer */}
        {quiz.timeLimit > 0 && (
          <div className="flex items-center gap-2">
            <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-mono text-xs font-bold ${
              timeRemaining < 10
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/30 animate-pulse'
                : 'bg-slate-800/80 text-slate-300 border-slate-700'
            }`}>
              <Clock className="w-3.5 h-3.5" />
              <span>{Math.floor(timeRemaining / 60)}:{(timeRemaining % 60).toString().padStart(2, '0')}</span>
            </div>

            <button
              onClick={handleToggleTimer}
              className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white border border-slate-700"
              title={isTimerRunning ? 'Wstrzymaj quiz' : 'Wznów quiz'}
            >
              {isTimerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
          </div>
        )}
      </div>

      {/* Pasek postępu */}
      <div className="w-full bg-slate-950 h-2 rounded-full overflow-hidden border border-slate-800">
        <div
          className="bg-gradient-to-r from-indigo-500 to-indigo-400 h-full transition-all duration-300"
          style={{ width: `${((quiz.currentQuestionIndex + 1) / quiz.questions.length) * 100}%` }}
        />
      </div>

      {/* Karta pytania */}
      {currentQ && (
        <div className="space-y-4">
          <div className="p-4 sm:p-5 bg-slate-950/70 border border-slate-800/80 rounded-2xl">
            {currentQ.subtopic && (
              <span className="inline-block text-[11px] font-semibold text-indigo-300 bg-indigo-500/10 px-3 py-0.5 rounded-full mb-2 border border-indigo-400/25">
                {currentQ.subtopic}
              </span>
            )}
            <p className="text-base sm:text-lg font-semibold text-white leading-relaxed">
              {currentQ.question}
            </p>
          </div>

          {/* Pytanie otwarte (open_ended) lub opcje wyboru (single / multiple / true_false) */}
          {currentQ.type === 'open' ? (
            <div className="space-y-3">
              <textarea
                value={openAnswerText}
                onChange={(e) => setOpenAnswerText(e.target.value)}
                disabled={hasAnsweredCurrent || isEvaluatingOpen}
                rows={3}
                placeholder="Wpisz własną odpowiedź — AI oceni jej poprawność znaczeniową..."
                className="w-full px-4 py-3 rounded-2xl liquid-glass-input text-sm text-white border border-white/15 focus:outline-none focus:border-cyan-400/50 resize-none disabled:opacity-75"
              />
              {!hasAnsweredCurrent && (
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={handleSubmitOpenAnswer}
                    disabled={isEvaluatingOpen || !openAnswerText.trim()}
                    className="liquid-glass-button-primary px-5 py-2.5 rounded-full text-xs font-semibold text-white transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                  >
                    {isEvaluatingOpen ? 'Sprawdzanie odpowiedzi AI...' : 'Sprawdź odpowiedź z AI'}
                  </button>
                </div>
              )}
              {openEvalError && (
                <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">
                  {openEvalError}
                </div>
              )}
              {hasAnsweredCurrent && (
                <div
                  className={`p-3.5 rounded-2xl border text-xs space-y-1.5 ${
                    currentQ.isCorrect
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                      : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                  }`}
                >
                  <div className="font-bold flex items-center gap-1.5">
                    {currentQ.isCorrect ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                    <span>{currentQ.isCorrect ? 'Odpowiedź zaliczona semantycznie!' : 'Odpowiedź wymaga doprecyzowania'}</span>
                  </div>
                  {currentQ.openEvaluationFeedback && (
                    <p className="leading-relaxed text-slate-200">{currentQ.openEvaluationFeedback}</p>
                  )}
                  {currentQ.acceptedAnswers && currentQ.acceptedAnswers.length > 0 && (
                    <p className="text-[11px] text-slate-300">
                      Wzorcowa odpowiedź: <span className="font-semibold text-white">{currentQ.acceptedAnswers[0]}</span>
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {currentQ.type === 'multiple_choice' && !hasAnsweredCurrent && (
                <p className="text-[11px] text-cyan-300 font-medium px-1">
                  Zaznacz wszystkie poprawne odpowiedzi, a następnie zatwierdź wybór.
                </p>
              )}
              <div className="grid grid-cols-1 gap-2.5">
                {currentQ.options.map((option, idx) => {
                  const isMultiple = currentQ.type === 'multiple_choice';
                  const multipleCorrectSet = new Set(
                    Array.isArray(currentQ.multipleCorrectIndices) && currentQ.multipleCorrectIndices.length > 0
                      ? currentQ.multipleCorrectIndices
                      : [currentQ.correctIndex]
                  );
                  const isSelected = isMultiple ? selectedMultiple.includes(idx) : selectedOption === idx;
                  const isCorrectOption = isMultiple ? multipleCorrectSet.has(idx) : currentQ.correctIndex === idx;

                  let style = 'liquid-glass-button hover:border-indigo-400/45 border-subtle text-[var(--text-primary)]';
                  if (hasAnsweredCurrent) {
                    if (isCorrectOption) {
                      style = 'bg-emerald-500/20 border-emerald-500/60 text-emerald-200 font-semibold';
                    } else if (isSelected && !isCorrectOption) {
                      style = 'bg-rose-500/20 border-rose-500/60 text-rose-200 line-through';
                    } else {
                      style = 'bg-slate-900/40 border-subtle text-[var(--text-muted)] opacity-65';
                    }
                  } else if (isSelected) {
                    style = 'option-glass-selected';
                  }

                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => (isMultiple ? handleToggleMultipleOption(idx) : handleSelectOption(idx))}
                      disabled={hasAnsweredCurrent}
                      className={`w-full flex items-center justify-between px-4 sm:px-5 py-3 sm:py-3.5 rounded-full border text-left text-xs sm:text-sm transition-all duration-200 active:scale-[0.99] cursor-pointer disabled:cursor-default ${style}`}
                    >
                      <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 flex-1 min-w-0 mr-2">
                        <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-slate-900/60 flex items-center justify-center font-bold text-xs border border-slate-700 text-slate-300 shrink-0 mt-0.5 sm:mt-0">
                          {String.fromCharCode(65 + idx)}
                        </span>
                        <span className="break-words min-w-0 flex-1 leading-relaxed">{option}</span>
                      </div>

                      {hasAnsweredCurrent && (
                        <div className="shrink-0">
                          {isCorrectOption && <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400 shrink-0" />}
                          {isSelected && !isCorrectOption && <XCircle className="w-4 h-4 sm:w-5 sm:h-5 text-rose-400 shrink-0" />}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {currentQ.type === 'multiple_choice' && !hasAnsweredCurrent && (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={handleSubmitMultiple}
                    disabled={selectedMultiple.length === 0}
                    className="liquid-glass-button-primary px-5 py-2.5 rounded-full text-xs font-semibold text-white transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                  >
                    Zatwierdź odpowiedź ({selectedMultiple.length})
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Rozdzielone panele: 1. Uzasadnienie odpowiedzi, 2. Głębokie wyjaśnienie reguły przez AI */}
          {hasAnsweredCurrent && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowJustification(!showJustification)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 rounded-xl text-xs font-medium transition-colors cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-indigo-400" />
                  <span>{showJustification ? 'Ukryj uzasadnienie' : 'Pokaż uzasadnienie'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDeepExplain}
                  disabled={isExplainingLoading}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-indigo-300 rounded-xl text-xs font-medium transition-colors cursor-pointer"
                >
                  <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
                  <span>{showDeepExplanation ? 'Ukryj wyjaśnienie' : isExplainingLoading ? 'AI analizuje regułę...' : 'Wyjaśnij głębiej / Nie rozumiem'}</span>
                </button>
              </div>

              {/* Panel 1: "Pokaż uzasadnienie" — tylko ujawnia prawidłową odpowiedź i bazowe wyjaśnienie z pytania */}
              {showJustification && (
                <div className="p-3.5 bg-slate-950/70 border border-emerald-500/30 rounded-2xl text-xs space-y-1.5 animate-fadeIn">
                  <div className="flex items-center gap-1.5 font-bold text-emerald-400">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Prawidłowa odpowiedź:{' '}
                      {currentQ.type === 'open'
                        ? (currentQ.acceptedAnswers?.[0] || 'Zobacz wyjaśnienie poniżej')
                        : currentQ.type === 'multiple_choice' && Array.isArray(currentQ.multipleCorrectIndices)
                        ? currentQ.multipleCorrectIndices
                            .map((idx) => `${String.fromCharCode(65 + idx)}. ${currentQ.options[idx]}`)
                            .join(' | ')
                        : `${String.fromCharCode(65 + currentQ.correctIndex)}. ${currentQ.options[currentQ.correctIndex]}`}
                    </span>
                  </div>
                  <p className="text-slate-300 leading-relaxed pl-5">{currentQ.explanation}</p>
                </div>
              )}

              {explainError && (
                <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200 flex items-center justify-between gap-2">
                  <span>{explainError}</span>
                </div>
              )}

              {/* Panel 2: "Wyjaśnij głębiej / Nie rozumiem" — szczegółowe wyjaśnienie AI (zapamiętywane w cache) */}
              {showDeepExplanation && deepExplanationCache[quiz.currentQuestionIndex] && (
                <div className="p-4 bg-slate-950/80 border border-indigo-500/40 rounded-2xl text-xs space-y-3 animate-fadeIn">
                  <div>
                    <span className="font-bold text-indigo-300 flex items-center gap-1.5 mb-1">
                      <Lightbulb className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>Dlaczego ta odpowiedź jest poprawna i skąd wynika:</span>
                    </span>
                    <p className="text-slate-200 leading-relaxed">
                      {deepExplanationCache[quiz.currentQuestionIndex].explanation}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-slate-800 space-y-2">
                    <div>
                      <span className="font-bold text-indigo-400 block mb-0.5">📌 Złota reguła i zastosowane zasady:</span>
                      <p className="text-slate-300 font-medium bg-indigo-950/40 p-2.5 rounded-xl border border-indigo-500/20">
                        {deepExplanationCache[quiz.currentQuestionIndex].keyRule}
                      </p>
                    </div>

                    {deepExplanationCache[quiz.currentQuestionIndex].whyOthersWrong && (
                      <div>
                        <span className="font-bold text-rose-400 block mb-0.5">⚠️ Typowe błędy i pułapki w innych opcjach:</span>
                        <p className="text-slate-400 bg-rose-950/20 p-2.5 rounded-xl border border-rose-500/20">
                          {deepExplanationCache[quiz.currentQuestionIndex].whyOthersWrong}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Przycisk przejścia do następnego pytania (bez zbędnego „Powtórz pytanie”) */}
          {hasAnsweredCurrent && (
            <div className="flex items-center justify-end pt-3">
              <button
                type="button"
                onClick={handleNextQuestion}
                className="flex items-center gap-2 px-6 py-2.5 bg-indigo-600/35 hover:bg-indigo-600/50 text-indigo-100 hover:text-white rounded-full text-xs font-semibold border border-indigo-400/40 backdrop-blur-[20px] transition-colors duration-200 ml-auto cursor-pointer"
              >
                <span>{quiz.currentQuestionIndex + 1 < quiz.questions.length ? 'Następne pytanie' : 'Zobacz wyniki'}</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
