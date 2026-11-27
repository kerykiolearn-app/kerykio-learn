import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  InteractiveQuestioningSession,
  QuestioningAnswerRecord,
  UserProfile
} from '../../types';
import { aiService } from '../../services/aiService';
import { activityService } from '../../services/activityService';
import { memoryService } from '../../services/memoryService';
import { soundEffects } from '../../utils/soundEffects';
import { triggerSuccessConfetti } from '../../utils/confetti';
import {
  HelpCircle,
  CheckCircle2,
  XCircle,
  Sparkles,
  ChevronRight,
  RotateCcw,
  Pause,
  Play,
  Flag,
  AlertTriangle,
  MessageSquare,
  Send
} from 'lucide-react';

interface QuestioningSessionCardProps {
  session: InteractiveQuestioningSession;
  profile?: UserProfile;
  onUpdateSession: (updated: InteractiveQuestioningSession) => void;
  onAskFollowUpInChat?: (topic: string, weakTopics: string[]) => void;
  onAddXP?: (amount: number) => void;
}

export const QuestioningSessionCard: React.FC<QuestioningSessionCardProps> = ({
  session,
  profile,
  onUpdateSession,
  onAskFollowUpInChat,
  onAddXP
}) => {
  const [openDraft, setOpenDraft] = useState('');
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const submitLockRef = useRef(false);

  const questions = session.questions || [];
  const totalCount = questions.length || session.totalCount || 1;
  const currentIdx = Math.min(Math.max(0, session.currentIndex || 0), Math.max(0, totalCount - 1));
  const currentQ = questions[currentIdx];
  const answers = session.answers || {};
  const currentAnswer: QuestioningAnswerRecord | undefined = currentQ ? answers[currentQ.id] : undefined;
  const answeredCount = Object.keys(answers).length;
  const correctCount = Object.values(answers).filter((a) => a.isCorrect).length;

  const computeSummary = (allAnswers: Record<string, QuestioningAnswerRecord>) => {
    const answeredItems = questions.filter((q) => allAnswers[q.id]);
    const denom = Math.max(1, answeredItems.length || totalCount);
    const totalPoints = answeredItems.reduce((sum, q) => {
      const rec = allAnswers[q.id];
      if (!rec) return sum;
      return sum + (typeof rec.score === 'number' ? rec.score : rec.isCorrect ? 100 : 0);
    }, 0);
    const scorePercent = Math.round(totalPoints / denom);

    const weakSet = new Set<string>();
    questions.forEach((q) => {
      const rec = allAnswers[q.id];
      const recScore = typeof rec?.score === 'number' ? rec.score : (rec?.isCorrect ? 100 : 0);
      if (!rec || !rec.isCorrect || recScore < 70) {
        const label = (q.subtopic || q.question.slice(0, 72)).trim();
        if (label) weakSet.add(label);
      }
    });

    return {
      scorePercent,
      reviewTopics: Array.from(weakSet).slice(0, 5)
    };
  };

  const handleClosedSelect = (optIdx: number) => {
    if (!currentQ || currentAnswer || submitLockRef.current || session.status !== 'in_progress') return;
    submitLockRef.current = true;
    soundEffects.play('click');

    const correctIdx = typeof currentQ.correctIndex === 'number' ? currentQ.correctIndex : 0;
    const isCorrect = optIdx === correctIdx;

    const record: QuestioningAnswerRecord = {
      questionId: currentQ.id,
      selectedOptionIndex: optIdx,
      isCorrect,
      score: isCorrect ? 100 : 0,
      feedback: isCorrect
        ? 'Świetnie! Wybrałeś poprawną odpowiedź.'
        : `Niepoprawna odpowiedź. Prawidłowy wariant to ${String.fromCharCode(65 + correctIdx)}.`,
      answeredAt: new Date().toISOString()
    };

    const nextAnswers = { ...answers, [currentQ.id]: record };
    onUpdateSession({
      ...session,
      answers: nextAnswers
    });

    if (isCorrect) {
      soundEffects.play('pop');
      onAddXP?.(5);
    } else {
      memoryService.recordMistake(
        session.subject || 'Edukacja',
        currentQ.subtopic || session.topic,
        `Odpytywanie w czacie: ${currentQ.question}`,
        currentQ.explanation,
        'chat'
      );
    }

    activityService.recordActivity({
      type: 'QUIZ_QUESTION_ANSWERED',
      subject: session.subject || 'Edukacja',
      topic: session.topic,
      source: 'chat',
      details: {
        mode: 'questioning',
        questionId: currentQ.id,
        isCorrect
      }
    });

    setTimeout(() => {
      submitLockRef.current = false;
    }, 180);
  };

  const handleOpenSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!currentQ || currentAnswer || isEvaluating || submitLockRef.current) return;
    const trimmed = openDraft.trim();
    if (!trimmed) return;

    submitLockRef.current = true;
    setIsEvaluating(true);
    setEvalError(null);
    soundEffects.play('click');

    try {
      const evaluation = await aiService.evaluateQuestioningAnswer({
        question: currentQ.question,
        expectedKeyPoints: currentQ.expectedKeyPoints,
        modelExplanation: currentQ.explanation,
        userAnswer: trimmed,
        userProfile: profile
      });

      const record: QuestioningAnswerRecord = {
        questionId: currentQ.id,
        userTextAnswer: trimmed,
        isCorrect: evaluation.isCorrect,
        score: evaluation.score,
        feedback: evaluation.feedback,
        answeredAt: new Date().toISOString()
      };

      const nextAnswers = { ...answers, [currentQ.id]: record };
      onUpdateSession({
        ...session,
        answers: nextAnswers
      });
      setOpenDraft('');

      if (evaluation.isCorrect) {
        soundEffects.play('pop');
        onAddXP?.(8);
      } else {
        memoryService.recordMistake(
          session.subject || 'Edukacja',
          currentQ.subtopic || session.topic,
          `Pytanie otwarte (${session.topic}): ${currentQ.question}`,
          `${evaluation.feedback} ${currentQ.explanation}`.trim(),
          'chat'
        );
      }

      activityService.recordActivity({
        type: 'QUIZ_QUESTION_ANSWERED',
        subject: session.subject || 'Edukacja',
        topic: session.topic,
        source: 'chat',
        details: {
          mode: 'questioning_open',
          questionId: currentQ.id,
          isCorrect: evaluation.isCorrect,
          score: evaluation.score
        }
      });
    } catch (err: any) {
      setEvalError(err?.message || 'Nie udało się ocenić odpowiedzi. Spróbuj ponownie.');
    } finally {
      setIsEvaluating(false);
      submitLockRef.current = false;
    }
  };

  const handleNext = () => {
    soundEffects.play('click');
    setOpenDraft('');
    setEvalError(null);
    if (currentIdx + 1 < totalCount) {
      onUpdateSession({
        ...session,
        currentIndex: currentIdx + 1,
        status: 'in_progress'
      });
    } else {
      const summary = computeSummary(answers);
      if (summary.scorePercent >= 70) {
        triggerSuccessConfetti();
      }
      soundEffects.play('quizCompleted');
      onAddXP?.(15);
      onUpdateSession({
        ...session,
        status: 'completed',
        scorePercent: summary.scorePercent,
        reviewTopics: summary.reviewTopics
      });
    }
  };

  const handleFinishEarly = () => {
    soundEffects.play('click');
    const summary = computeSummary(answers);
    onUpdateSession({
      ...session,
      status: 'completed',
      scorePercent: summary.scorePercent,
      reviewTopics: summary.reviewTopics
    });
  };

  const handleTogglePause = () => {
    soundEffects.play('click');
    onUpdateSession({
      ...session,
      status: session.status === 'paused' ? 'in_progress' : 'paused'
    });
  };

  const handleRestart = () => {
    soundEffects.play('click');
    setOpenDraft('');
    setEvalError(null);
    onUpdateSession({
      ...session,
      currentIndex: 0,
      status: 'in_progress',
      answers: {},
      scorePercent: undefined,
      reviewTopics: undefined
    });
  };

  if (session.status === 'paused') {
    return (
      <div className="rounded-2xl smoked-liquid-glass border border-cyan-400/25 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-400/35 flex items-center justify-center text-cyan-300 shrink-0">
              <Pause className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                Sesja odpytywania wstrzymana
              </p>
              <h4 className="text-sm font-bold text-[var(--text-primary)] truncate">
                {session.topic} • Pytanie {currentIdx + 1} z {totalCount}
              </h4>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={handleFinishEarly}
              className="px-3 py-1.5 rounded-full liquid-glass-button text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              Podsumuj teraz
            </button>
            <button
              type="button"
              onClick={handleTogglePause}
              className="px-4 py-1.5 rounded-full bg-cyan-500/25 hover:bg-cyan-500/35 border border-cyan-400/45 text-cyan-100 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Wznów</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (session.status === 'completed') {
    const score = session.scorePercent ?? computeSummary(answers).scorePercent;
    const reviewList = session.reviewTopics ?? computeSummary(answers).reviewTopics;
    const wrongCount = Math.max(0, totalCount - correctCount);

    return (
      <div className="rounded-2xl sm:rounded-3xl smoked-liquid-glass border border-cyan-400/30 p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle/50 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-cyan-500/20 border border-cyan-400/35 flex items-center justify-center text-cyan-300 shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300 block">
                Podsumowanie odpytywania
              </span>
              <h4 className="text-sm sm:text-base font-bold text-[var(--text-primary)] truncate">
                {session.topic}
              </h4>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-xs font-bold text-cyan-200">
            Wynik: {score}%
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-3 text-center">
          <div className="p-2.5 sm:p-3 rounded-2xl bg-white/[0.04] border border-subtle">
            <p className="text-[10px] sm:text-[11px] text-[var(--text-muted)] font-medium">Skuteczność</p>
            <p className="text-lg sm:text-xl font-bold text-cyan-300">{score}%</p>
          </div>
          <div className="p-2.5 sm:p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25">
            <p className="text-[10px] sm:text-[11px] text-emerald-300/80 font-medium">Opanowane</p>
            <p className="text-lg sm:text-xl font-bold text-emerald-300">{correctCount}/{totalCount}</p>
          </div>
          <div className="p-2.5 sm:p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25">
            <p className="text-[10px] sm:text-[11px] text-amber-300/80 font-medium">Do powtórki</p>
            <p className="text-lg sm:text-xl font-bold text-amber-300">{wrongCount}</p>
          </div>
        </div>

        {reviewList.length > 0 ? (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-400/25 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Obszary wymagające powtórki:</span>
            </div>
            <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
              {reviewList.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 mt-1.5 shrink-0" />
                  <span className="leading-relaxed">{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-400/25 flex items-center gap-2 text-xs text-emerald-200 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Świetna robota! Opanowałeś wszystkie kluczowe zagadnienia z tej sesji.</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row flex-wrap gap-2 pt-1">
          {reviewList.length > 0 && onAskFollowUpInChat && (
            <button
              type="button"
              onClick={() => onAskFollowUpInChat(session.topic, reviewList)}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-cyan-500/25 hover:bg-cyan-500/35 border border-cyan-400/45 text-cyan-100 text-xs font-semibold transition-colors cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Omów luki w czacie</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleRestart}
            className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full liquid-glass-button text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Przepytaj ponownie</span>
          </button>
        </div>
      </div>
    );
  }

  if (!currentQ) return null;

  const progressPct = Math.round(((answeredCount) / totalCount) * 100);

  return (
    <div className="space-y-4">
      {/* Pasek nagłówka sesji */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle/50 pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-cyan-400">
            <HelpCircle className="w-3.5 h-3.5 shrink-0" />
            <span>Pytanie {currentIdx + 1} z {totalCount}</span>
            <span>•</span>
            <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-[10px] normal-case font-semibold text-cyan-200">
              {currentQ.type === 'open' ? 'Pytanie otwarte' : 'Jednokrotny wybór'}
            </span>
          </div>
          <h4 className="text-sm sm:text-base font-bold text-[var(--text-primary)] mt-1 line-clamp-1">
            {session.topic}
          </h4>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleTogglePause}
            className="px-2.5 py-1.5 rounded-full liquid-glass-button text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1 transition-colors cursor-pointer"
            title="Wstrzymaj odpytywanie"
          >
            <Pause className="w-3 h-3" />
            <span className="hidden sm:inline">Wstrzymaj</span>
          </button>
          <button
            type="button"
            onClick={handleFinishEarly}
            className="px-2.5 py-1.5 rounded-full liquid-glass-button text-[11px] font-medium text-[var(--text-secondary)] hover:text-amber-300 flex items-center gap-1 transition-colors cursor-pointer"
            title="Zakończ i przejdź do podsumowania"
          >
            <Flag className="w-3 h-3" />
            <span className="hidden sm:inline">Zakończ</span>
          </button>
        </div>
      </div>

      {/* Pasek postępu */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>Postęp odpytywania: {answeredCount}/{totalCount}</span>
          <span className="text-emerald-400 font-semibold">Poprawne: {correctCount}</span>
        </div>
        <div className="w-full h-2 rounded-full bg-slate-950/60 border border-subtle overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-cyan-500 to-indigo-500 transition-all duration-300"
            style={{ width: `${Math.max(6, progressPct)}%` }}
          />
        </div>
      </div>

      {/* Treść pytania */}
      <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-950/55 border border-subtle space-y-2">
        {currentQ.subtopic && (
          <span className="inline-block text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-400/25 text-indigo-300">
            {currentQ.subtopic}
          </span>
        )}
        <p className="text-sm sm:text-base font-semibold text-[var(--text-primary)] leading-relaxed">
          {currentQ.question}
        </p>
      </div>

      {/* Opcje zamknięte albo pole otwarte */}
      {currentQ.type === 'closed' && Array.isArray(currentQ.options) ? (
        <div className="grid grid-cols-1 gap-2">
          {currentQ.options.map((opt, idx) => {
            const isSelected = currentAnswer?.selectedOptionIndex === idx;
            const isCorrectOpt = currentQ.correctIndex === idx;

            let optionClasses =
              'liquid-glass-button border-subtle text-[var(--text-primary)] hover:border-cyan-400/45';
            if (currentAnswer) {
              if (isCorrectOpt) {
                optionClasses =
                  'bg-emerald-500/20 border-emerald-400/60 text-emerald-100 font-semibold';
              } else if (isSelected) {
                optionClasses = 'bg-rose-500/20 border-rose-400/60 text-rose-100';
              } else {
                optionClasses = 'bg-slate-900/35 border-subtle text-[var(--text-muted)] opacity-65';
              }
            }

            return (
              <button
                key={idx}
                type="button"
                disabled={Boolean(currentAnswer)}
                onClick={() => handleClosedSelect(idx)}
                className={`w-full flex items-center justify-between gap-3 p-3 sm:p-3.5 rounded-2xl border text-left text-xs sm:text-sm transition-colors cursor-pointer disabled:cursor-default ${optionClasses}`}
              >
                <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                  <span className="w-6 h-6 rounded-lg bg-slate-900/70 border border-white/10 flex items-center justify-center text-[11px] font-bold text-cyan-200 shrink-0">
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <span className="leading-relaxed break-words min-w-0 flex-1">{opt}</span>
                </div>
                {currentAnswer && isCorrectOpt && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                {currentAnswer && isSelected && !isCorrectOpt && (
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2.5">
          {!currentAnswer ? (
            <form onSubmit={handleOpenSubmit} className="space-y-2.5">
              <textarea
                rows={3}
                value={openDraft}
                onChange={(e) => setOpenDraft(e.target.value)}
                disabled={isEvaluating}
                placeholder="Wpisz swoją odpowiedź własnymi słowami..."
                className="w-full p-3.5 rounded-2xl liquid-glass-input text-xs sm:text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] resize-none focus:outline-none"
              />
              {evalError && (
                <p className="text-xs text-rose-300 bg-rose-500/15 border border-rose-400/30 rounded-xl px-3 py-2">
                  {evalError}
                </p>
              )}
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!openDraft.trim() || isEvaluating}
                  className="px-4 py-2 rounded-full bg-cyan-500/25 hover:bg-cyan-500/35 disabled:opacity-45 border border-cyan-400/45 text-cyan-100 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  {isEvaluating ? (
                    <>
                      <Sparkles className="w-3.5 h-3.5 animate-spin" />
                      <span>Sprawdzam odpowiedź...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Sprawdź odpowiedź</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            <div className="p-3 rounded-2xl bg-white/[0.04] border border-subtle text-xs space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                Twoja odpowiedź:
              </span>
              <p className="text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                {currentAnswer.userTextAnswer}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Natychmiastowa informacja zwrotna i wyjaśnienie */}
      <AnimatePresence>
        {currentAnswer && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.2 }}
            className={`p-3.5 sm:p-4 rounded-2xl border text-xs space-y-2 ${
              currentAnswer.isCorrect
                ? 'bg-emerald-500/12 border-emerald-400/35 text-emerald-100'
                : 'bg-amber-500/12 border-amber-400/35 text-amber-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold">
                {currentAnswer.isCorrect ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                )}
                <span>
                  {currentAnswer.isCorrect ? 'Odpowiedź poprawna!' : 'Wymaga uzupełnienia'}
                </span>
              </div>
              {currentQ.type === 'open' && (
                <span className="px-2 py-0.5 rounded-full bg-black/25 border border-white/10 text-[10px] font-mono">
                  Ocena: {currentAnswer.score}%
                </span>
              )}
            </div>

            <p className="leading-relaxed text-[var(--text-primary)]">{currentAnswer.feedback}</p>

            {currentQ.explanation && (
              <div className="pt-2 border-t border-white/10 text-[var(--text-secondary)] leading-relaxed">
                <strong className="text-[var(--text-primary)]">Wyjaśnienie: </strong>
                {currentQ.explanation}
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleNext}
                className="px-5 py-2 rounded-full bg-indigo-600/35 hover:bg-indigo-600/50 border border-indigo-400/45 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>
                  {currentIdx + 1 < totalCount ? 'Następne pytanie' : 'Podsumowanie sesji'}
                </span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
