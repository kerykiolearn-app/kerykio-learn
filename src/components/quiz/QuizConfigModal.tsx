import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { QuizSettings, QuizItem } from '../../types';
import { aiService } from '../../services/aiService';
import { ecosystemService } from '../../services/ecosystemService';
import { goalService } from '../../services/goalService';
import { profileService } from '../../services/profileService';
import { memoryService } from '../../services/memoryService';
import { isNonPersonalizedMode } from '../../services/modeIsolation';
import { soundEffects } from '../../utils/soundEffects';
import { QuizGeneratingModal } from './QuizGeneratingModal';
import { LiquidGlassSelect } from '../common/LiquidGlassSelect';
import {
  X,
  Sparkles,
  Sliders,
  Target
} from 'lucide-react';

interface QuizConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTopic?: string;
  initialSubject?: string;
  contextSummary?: string;
  difficultyModifier?: 'easier' | 'harder';
  initialDifficulty?: QuizSettings['difficulty'];
  linkedPlanStep?: { planId: string; stepNumber: number };
  availableSessionTopics?: string[];
  linkedTutorSessionId?: string;
  initialGoalId?: string;
  ephemeral?: boolean;
  onQuizCreated: (quiz: QuizItem) => void;
}

export const QuizConfigModal: React.FC<QuizConfigModalProps> = ({
  isOpen,
  onClose,
  initialTopic = 'Wiedza ogólna',
  initialSubject = 'Edukacja',
  contextSummary = '',
  difficultyModifier,
  initialDifficulty,
  linkedPlanStep,
  availableSessionTopics,
  linkedTutorSessionId,
  initialGoalId,
  ephemeral = false,
  onQuizCreated
}) => {
  const isEphemeralMode = Boolean(ephemeral || isNonPersonalizedMode());
  const [topic, setTopic] = useState(() => {
    if (availableSessionTopics && availableSessionTopics.length === 1) {
      return availableSessionTopics[0];
    }
    return initialTopic;
  });
  const [subject, setSubject] = useState(initialSubject);
  const [customTitle, setCustomTitle] = useState<string>('');
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [customCount, setCustomCount] = useState<string>('');
  const [difficulty, setDifficulty] = useState<QuizSettings['difficulty']>(() => {
    if (initialDifficulty) return initialDifficulty;
    if (difficultyModifier === 'easier') return 'easy';
    if (difficultyModifier === 'harder') return 'hard';
    return 'mixed';
  });
  const [questionType, setQuestionType] = useState<QuizSettings['questionType']>('single_choice');
  const [timeLimitSeconds, setTimeLimitSeconds] = useState<number>(0);
  const [selectedGoalId, setSelectedGoalId] = useState<string>(() => initialGoalId || '');
  const hasEmittedRef = useRef(false);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      hasEmittedRef.current = false;
      isSubmittingRef.current = false;
    }
  }, [isOpen]);

  const userMistakes = React.useMemo(() => {
    if (isEphemeralMode) return [];
    return memoryService.getMistakes().filter((m) => !m.resolved);
  }, [isOpen, isEphemeralMode]);
  const hasMistakes = userMistakes.length > 0;

  const [includeMistakes, setIncludeMistakes] = useState<boolean>(() => hasMistakes);
  const [scopeDetails, setScopeDetails] = useState<string>('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);
  const [pendingQuiz, setPendingQuiz] = useState<QuizItem | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const goals = isEphemeralMode ? [] : goalService.getGoals();

  React.useEffect(() => {
    if (isOpen) {
      if (initialGoalId !== undefined) {
        setSelectedGoalId(initialGoalId || '');
      }
      setCustomTitle('');
      setIncludeMistakes(hasMistakes);

      const preferredTopic =
        availableSessionTopics && availableSessionTopics.length > 0
          ? initialTopic && availableSessionTopics.includes(initialTopic)
            ? initialTopic
            : availableSessionTopics[0]
          : initialTopic || (initialSubject && initialSubject !== 'Edukacja' ? initialSubject : '');
      if (preferredTopic) {
        setTopic(preferredTopic);
      }
      if (initialSubject) {
        setSubject(initialSubject);
      }
      if (initialDifficulty) {
        setDifficulty(initialDifficulty);
      } else if (difficultyModifier === 'easier') {
        setDifficulty('easy');
      } else if (difficultyModifier === 'harder') {
        setDifficulty('hard');
      }
    }
  }, [isOpen, initialTopic, initialSubject, availableSessionTopics, initialGoalId, hasMistakes, initialDifficulty, difficultyModifier]);

  const parsedCustom = customCount ? parseInt(customCount, 10) : NaN;
  const isCustomValid = !customCount || (!isNaN(parsedCustom) && parsedCustom >= 1 && parsedCustom <= 50);
  const effectiveCount = customCount && !isNaN(parsedCustom) ? parsedCustom : questionCount;
  const canSubmit = topic.trim().length > 0 && isCustomValid;

  if (!isOpen) return null;

  const countOptions = [5, 10, 15, 20, 25, 30, 40, 50];

  const handleAnimationFinished = () => {
    setIsGenerating(false);
    setIsCompleted(false);
    isSubmittingRef.current = false;
    if (pendingQuiz && !hasEmittedRef.current) {
      hasEmittedRef.current = true;
      onQuizCreated(pendingQuiz);
      onClose();
    }
  };

  const handleGenerate = async () => {
    if (isGenerating || isSubmittingRef.current || !canSubmit) return;
    isSubmittingRef.current = true;
    hasEmittedRef.current = false;
    setIsGenerating(true);
    setIsCompleted(false);
    setErrorMessage(null);
    soundEffects.play('click');

    const rawCount = customCount ? parseInt(customCount, 10) || 5 : questionCount;
    const finalCount = Math.min(50, Math.max(1, rawCount));

    const settings: QuizSettings = {
      questionCount: finalCount,
      difficulty,
      questionType,
      timeLimitSeconds: timeLimitSeconds > 0 ? timeLimitSeconds * finalCount : 0,
      source: contextSummary ? 'conversation' : 'topic',
      goalId: selectedGoalId || undefined
    };

    try {
      const questions = await aiService.generateCustomQuiz({
        topic: topic.trim() || 'Wiedza ogólna',
        subject: subject.trim() || 'Edukacja',
        contextSummary: [
          contextSummary,
          scopeDetails ? `Zakres materiału: ${scopeDetails}` : '',
          hasMistakes && includeMistakes
            ? `Uwzględnij trudniejsze pojęcia i powtórzenie typowych błędów: ${userMistakes
                .map((m) => m.mistakeDescription)
                .slice(0, 5)
                .join('; ')}`
            : ''
        ]
          .filter(Boolean)
          .join('\n'),
        count: finalCount,
        difficulty,
        questionType,
        userProfile: isEphemeralMode ? undefined : profileService.getProfile()
      });

      if (!questions || questions.length === 0) {
        throw new Error('Nie udało się wygenerować pytań. Spróbuj ponownie.');
      }

      const aiTitle = (questions as any)?.title;
      const aiSummary = (questions as any)?.summary;
      const verification = (questions as any)?.verification;
      const effectiveTitle = customTitle.trim() || aiTitle || `Quiz: ${topic.trim()}`;
      const effectiveSummary = aiSummary || undefined;

      if (isEphemeralMode) {
        const maxPoints = questions.reduce(
          (sum, q) => sum + (typeof q.points === 'number' && q.points > 0 ? q.points : 1),
          0
        );
        const ephemeralQuiz: QuizItem = {
          id: `ephemeral-quiz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: effectiveTitle,
          summary: effectiveSummary,
          subject: subject.trim() || 'Wiedza ogólna',
          topic: topic.trim(),
          source: linkedTutorSessionId ? 'tutor' : settings.source,
          settings: {
            ...settings,
            goalId: undefined,
            source: linkedTutorSessionId ? 'tutor' : settings.source
          },
          questions,
          difficulty: settings.difficulty,
          timeLimit: settings.timeLimitSeconds,
          currentQuestionIndex: 0,
          answers: {},
          score: 0,
          earnedPoints: 0,
          maxPoints: maxPoints || questions.length,
          scorePercentage: 0,
          status: 'active',
          timeRemaining: settings.timeLimitSeconds > 0 ? settings.timeLimitSeconds : undefined,
          linkedTutorSessionId,
          verification,
          createdAt: new Date().toISOString()
        };

        setPendingQuiz(ephemeralQuiz);
        setIsCompleted(true);
        return;
      }

      const createdQuiz = ecosystemService.createQuiz({
        title: effectiveTitle,
        summary: effectiveSummary,
        subject: subject.trim(),
        topic: topic.trim(),
        settings: {
          ...settings,
          source: linkedTutorSessionId ? 'tutor' : settings.source,
          linkedPlanStep
        },
        questions,
        linkedTutorSessionId,
        linkedPlanStep
      });

      if (selectedGoalId && topic.trim()) {
        goalService.addTopicToGoal(selectedGoalId, topic.trim());
      }

      setPendingQuiz(createdQuiz);
      setIsCompleted(true);
    } catch (err: any) {
      console.error('Quiz creation error:', err);
      isSubmittingRef.current = false;
      setIsGenerating(false);
      setIsCompleted(false);
      setErrorMessage(err.message || 'Wystąpił błąd podczas tworzenia quizu.');
    }
  };

  if (isGenerating) {
    return (
      <QuizGeneratingModal
        isOpen={true}
        topic={topic.trim() || 'Wiedza ogólna'}
        count={effectiveCount}
        isCompleted={isCompleted}
        onFinishedAnimation={handleAnimationFinished}
      />
    );
  }

  const modalContent = (
    <div
      className="fixed inset-0 z-[9995] flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/60 backdrop-blur-[18px] animate-fadeIn"
      onClick={() => {
        soundEffects.play('popupClose');
        onClose();
      }}
    >
      <div
        className="w-full max-w-lg flex flex-col gap-2.5 sm:gap-3 max-h-[96dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pływający nagłówek + osobny okrągły przycisk X (Floating Liquid Glass) */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex-1 min-w-0 px-4 py-2.5 sm:px-5 sm:py-3 rounded-full smoked-liquid-glass border border-subtle/80 shadow-2xl flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center text-indigo-300 shrink-0">
              <Sliders className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[var(--text-primary)] truncate leading-tight">
                Konfiguracja quizu
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] truncate leading-tight">
                Dopasuj parametry pytań do swojego poziomu (do 50 pytań)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEffects.play('popupClose');
              onClose();
            }}
            disabled={isGenerating}
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-full smoked-liquid-glass border border-subtle/80 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-indigo-400/45 shadow-2xl transition-colors cursor-pointer shrink-0"
            aria-label="Zamknij konfigurator quizu"
            title="Zamknij"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Główna karta formularza (Liquid Glass) */}
        <div className="smoked-liquid-glass border border-subtle/80 rounded-3xl p-4 sm:p-6 shadow-2xl space-y-4 overflow-y-auto flex-1 min-h-0 formula-scroll">
          {errorMessage && (
            <div className="p-3 bg-rose-500/15 border border-rose-400/35 rounded-2xl text-xs text-rose-200">
              {errorMessage}
            </div>
          )}

          {/* Wykryte tematy z sesji Live */}
          {availableSessionTopics && availableSessionTopics.length > 0 && (
            <div className="p-3 rounded-2xl bg-indigo-500/10 border border-indigo-400/25 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-indigo-300 flex items-center space-x-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  <span>Wykryte tematy w tej sesji:</span>
                </span>
                {availableSessionTopics.length === 1 && (
                  <span className="text-[10px] text-emerald-300 font-semibold bg-emerald-500/15 px-2 py-0.5 rounded-full border border-emerald-400/30 shrink-0">
                    Wybrany
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {availableSessionTopics.map((t) => (
                  <button
                    key={t}
                    type="button"
                    data-active={topic === t}
                    onClick={() => setTopic(t)}
                    className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                      topic === t
                        ? 'option-glass-selected'
                        : 'liquid-glass-button text-[var(--text-secondary)] border-subtle'
                    }`}
                  >
                    {t}
                  </button>
                ))}
                {availableSessionTopics.length > 1 && (
                  <button
                    type="button"
                    data-active={topic === availableSessionTopics.join(', ')}
                    onClick={() => setTopic(availableSessionTopics.join(', '))}
                    className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                      topic === availableSessionTopics.join(', ')
                        ? 'option-glass-selected'
                        : 'liquid-glass-button text-indigo-300 border-indigo-400/30'
                    }`}
                  >
                    Wszystkie tematy sesji
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Temat i Przedmiot */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1.5">
                Temat quizu
              </label>
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="np. Funkcja kwadratowa"
                className="w-full px-3.5 py-2.5 liquid-glass-input rounded-2xl text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1.5">
                Przedmiot
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="np. Matematyka"
                className="w-full px-3.5 py-2.5 liquid-glass-input rounded-2xl text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
              />
            </div>
          </div>

          {/* Własna nazwa quizu (opcjonalnie, lub generowana przez AI) */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                Nazwa quizu (opcjonalnie)
              </label>
              <span className="text-[10px] text-slate-400">jeśli puste, AI nada zwięzły tytuł</span>
            </div>
            <input
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="np. Równania kwadratowe — przygotowanie do sprawdzianu"
              className="w-full px-3.5 py-2.5 liquid-glass-input rounded-2xl text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
            />
          </div>

          {/* Liczba pytań */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">Liczba pytań</label>
              <span className="text-[10px] text-[var(--text-muted)]">od 1 do 50</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              {countOptions.map((cnt) => {
                const active = questionCount === cnt && !customCount;
                return (
                  <button
                    key={cnt}
                    type="button"
                    data-active={active}
                    onClick={() => {
                      setQuestionCount(cnt);
                      setCustomCount('');
                    }}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'option-glass-selected'
                        : 'liquid-glass-button text-[var(--text-secondary)] border-subtle'
                    }`}
                  >
                    {cnt}
                  </button>
                );
              })}
              <input
                type="number"
                min="1"
                max="50"
                value={customCount}
                onChange={(e) => setCustomCount(e.target.value)}
                placeholder="Własna (1-50)"
                className="w-28 sm:w-32 px-3 py-1.5 liquid-glass-input rounded-full text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
              />
            </div>
            {!isCustomValid && (
              <p className="text-[11px] text-rose-400 font-medium">
                Podaj liczbę pytań z przedziału od 1 do 50.
              </p>
            )}
          </div>

          {/* Poziom trudności */}
          <div>
            <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1.5">
              Poziom trudności
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[
                { id: 'easy', label: 'Łatwy' },
                { id: 'medium', label: 'Średni' },
                { id: 'hard', label: 'Trudny' },
                { id: 'mixed', label: 'Mieszany' },
                { id: 'adaptive', label: 'Adaptacyjny' }
              ].map((lvl) => {
                const active = difficulty === lvl.id;
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    data-active={active}
                    onClick={() => setDifficulty(lvl.id as QuizSettings['difficulty'])}
                    className={`px-3.5 py-2 rounded-full text-xs font-medium border text-center transition-colors active:scale-95 cursor-pointer ${
                      active
                        ? 'option-glass-selected'
                        : 'liquid-glass-button text-[var(--text-secondary)] border-subtle'
                    }`}
                  >
                    {lvl.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Format pytań */}
          <div>
            <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1.5">
              Format pytań
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[
                { id: 'single_choice', label: 'Jednokrotny wybór' },
                { id: 'multiple_choice', label: 'Wielokrotny wybór' },
                { id: 'true_false', label: 'Prawda / Fałsz' },
                { id: 'open', label: 'Pytania otwarte' },
                { id: 'mixed', label: 'Mieszany' }
              ].map((t) => {
                const active = questionType === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    data-active={active}
                    onClick={() => setQuestionType(t.id as QuizSettings['questionType'])}
                    className={`px-3.5 py-2 rounded-full text-xs font-medium border text-center transition-colors active:scale-95 cursor-pointer ${
                      active
                        ? 'option-glass-selected'
                        : 'liquid-glass-button text-[var(--text-secondary)] border-subtle'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Powiązanie z celem edukacyjnym */}
          {goals.length > 0 && (
            <div>
              <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1.5 flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-indigo-400" />
                <span>Powiąż z celem naukowym</span>
              </label>
              <LiquidGlassSelect
                value={selectedGoalId}
                onChange={setSelectedGoalId}
                ariaLabel="Powiąż z celem naukowym"
                options={[
                  { value: '', label: 'Brak powiązania (quiz ogólny)' },
                  ...goals.map((g) => ({
                    value: g.id,
                    label: `${g.title} (${g.progressPercent ?? 0}%)`,
                  })),
                ]}
              />
            </div>
          )}

          {/* Zakres materiału i powtórka błędów */}
          <div className="space-y-2.5 pt-1">
            {!isEphemeralMode && (
              <label
                className={`flex items-center space-x-2.5 text-xs select-none transition-opacity ${
                  hasMistakes
                    ? 'text-[var(--text-secondary)] cursor-pointer hover:text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] cursor-not-allowed opacity-60'
                }`}
                title={
                  hasMistakes
                    ? 'Uwzględnij zarejestrowane błędy z poprzednich sesji'
                    : 'Brak zarejestrowanych błędów do powtórzenia'
                }
              >
                <input
                  type="checkbox"
                  disabled={!hasMistakes}
                  checked={hasMistakes && includeMistakes}
                  onChange={(e) => {
                    if (hasMistakes) {
                      setIncludeMistakes(e.target.checked);
                    }
                  }}
                  className={`rounded border-subtle bg-slate-950/50 text-indigo-600 focus:ring-0 ${
                    !hasMistakes ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'
                  }`}
                />
                <span className="flex items-center gap-1.5 flex-wrap">
                  <span>Uwzględnij moje wcześniejsze błędy i trudniejsze zagadnienia</span>
                  {!hasMistakes && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full liquid-glass text-[var(--text-muted)] border border-subtle font-mono">
                      brak błędów
                    </span>
                  )}
                </span>
              </label>
            )}

            <div>
              <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1.5">
                Szczegółowy zakres materiału (opcjonalnie)
              </label>
              <input
                type="text"
                value={scopeDetails}
                onChange={(e) => setScopeDetails(e.target.value)}
                placeholder="np. tylko wzory skróconego mnożenia, bez logarytmów"
                className="w-full px-3.5 py-2.5 liquid-glass-input rounded-2xl text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
              />
            </div>
          </div>

          {/* Limit czasu */}
          <div>
            <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1.5">
              Limit czasu na pytanie
            </label>
            <div className="flex flex-wrap gap-2">
              {[
                { sec: 0, label: 'Bez limitu' },
                { sec: 30, label: '30 sek' },
                { sec: 60, label: '60 sek' },
                { sec: 90, label: '90 sek' }
              ].map((tl) => {
                const active = timeLimitSeconds === tl.sec;
                return (
                  <button
                    key={tl.sec}
                    type="button"
                    data-active={active}
                    onClick={() => setTimeLimitSeconds(tl.sec)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'option-glass-selected'
                        : 'liquid-glass-button text-[var(--text-secondary)] border-subtle'
                    }`}
                  >
                    {tl.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Pływający dolny przycisk generowania (jedna jednoznaczna akcja bez duplikatów) */}
        <button
          type="button"
          onClick={handleGenerate}
          disabled={isGenerating || !canSubmit}
          className="w-full py-3 sm:py-3.5 px-6 rounded-full smoked-liquid-glass bg-indigo-600/35 hover:bg-indigo-600/50 disabled:opacity-45 disabled:cursor-not-allowed border border-indigo-400/50 text-white text-xs sm:text-sm font-bold shadow-2xl flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0"
        >
          <Sparkles className="w-4 h-4 text-indigo-200 shrink-0" />
          <span>Wygeneruj quiz ({effectiveCount} {effectiveCount === 1 ? 'pytanie' : effectiveCount < 5 ? 'pytania' : 'pytań'})</span>
        </button>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
