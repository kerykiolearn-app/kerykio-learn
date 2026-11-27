import React, { useState } from 'react';
import { QuizQuestion, SubjectType } from '../../types';
import { aiEngine } from '../../services/aiEngine';
import { profileService } from '../../services/profileService';
import { tGender } from '../../utils/grammarUtils';
import { triggerSuccessConfetti, triggerMasteryConfetti } from '../../utils/confetti';
import {
  CheckCircle2,
  XCircle,
  HelpCircle,
  Lightbulb,
  ArrowRight,
  RotateCcw,
  Sparkles,
  Trophy,
  Award,
  Zap,
  BookOpen
} from 'lucide-react';

interface AdaptiveQuizProps {
  onIncrementXP: (amount: number) => void;
  onIncrementQuizzes: (accuracy: number) => void;
}

export const AdaptiveQuiz: React.FC<AdaptiveQuizProps> = ({
  onIncrementXP,
  onIncrementQuizzes
}) => {
  const [selectedSubject, setSelectedSubject] = useState<SubjectType | 'all'>('all');
  const [questions, setQuestions] = useState<QuizQuestion[]>(() => aiEngine.getQuestions());
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [showSocraticHint, setShowSocraticHint] = useState(false);
  const [score, setScore] = useState(0);
  const [isFinished, setIsFinished] = useState(false);
  const [mistakesList, setMistakesList] = useState<Array<{ question: string; explanation: string; topic: string }>>([]);

  const currentQ = questions[currentIndex];

  const handleSelectOption = (idx: number) => {
    if (isSubmitted) return;
    setSelectedOption(idx);
  };

  const handleSubmit = () => {
    if (selectedOption === null || isSubmitted) return;
    setIsSubmitted(true);

    const isCorrect = selectedOption === currentQ.correctOptionIndex;
    if (isCorrect) {
      setScore((s) => s + 1);
      onIncrementXP(30);
      triggerSuccessConfetti();
    } else {
      setMistakesList((prev) => [
        ...prev,
        {
          question: currentQ.question,
          explanation: currentQ.explanation,
          topic: currentQ.topic
        }
      ]);
    }
  };

  const handleNext = () => {
    if (currentIndex + 1 < questions.length) {
      setCurrentIndex((idx) => idx + 1);
      setSelectedOption(null);
      setIsSubmitted(false);
      setShowSocraticHint(false);
    } else {
      setIsFinished(true);
      const accuracy = Math.round(((score + (selectedOption === currentQ.correctOptionIndex ? 1 : 0)) / questions.length) * 100);
      onIncrementQuizzes(accuracy);
      if (accuracy >= 70) {
        triggerMasteryConfetti();
      }
    }
  };

  const handleRestart = (subj: SubjectType | 'all' = selectedSubject) => {
    setSelectedSubject(subj);
    const newQuestions = aiEngine.getQuestions(subj === 'all' ? undefined : subj);
    setQuestions(newQuestions);
    setCurrentIndex(0);
    setSelectedOption(null);
    setIsSubmitted(false);
    setShowSocraticHint(false);
    setScore(0);
    setIsFinished(false);
    setMistakesList([]);
  };

  const difficultyBadges = {
    easy: { label: 'Poziom: Podstawowy', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
    medium: { label: 'Poziom: Średni', color: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30' },
    hard: { label: 'Poziom: Zaawansowany', color: 'bg-purple-500/20 text-purple-300 border-purple-500/30' },
    olympiad: { label: 'Poziom: Olimpijski', color: 'bg-amber-500/20 text-amber-300 border-amber-500/30' }
  };

  return (
    <div className="space-y-6 animate-fadeIn max-w-4xl mx-auto">
      {/* Nagłówek modułu */}
      <div className="bg-slate-900/60 p-4 sm:p-5 rounded-2xl border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <h2 className="text-xl font-bold text-white">Adaptacyjny Egzaminator Quizowy</h2>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
              Dynamiczne Poziomy
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Dostosowuje trudność i diagnozuje luki w wiedzy na podstawie Twoich odpowiedzi.
          </p>
        </div>

        {/* Filtr dziedziny */}
        <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800 text-xs">
          <button
            onClick={() => handleRestart('all')}
            className={`px-3 py-1.5 rounded-lg font-medium transition-all ${
              selectedSubject === 'all' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
            }`}
          >
            Wszystkie
          </button>
          {(['informatyka', 'matematyka', 'fizyka'] as SubjectType[]).map((subj) => (
            <button
              key={subj}
              onClick={() => handleRestart(subj)}
              className={`px-3 py-1.5 rounded-lg capitalize font-medium transition-all ${
                selectedSubject === subj ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              {subj}
            </button>
          ))}
        </div>
      </div>

      {!isFinished && currentQ ? (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl space-y-6">
          {/* Postęp i wskaźnik trudności */}
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <span className="text-xs font-semibold text-slate-400">
                Pytanie {currentIndex + 1} z {questions.length}
              </span>
              <span className="text-xs px-2.5 py-0.5 rounded-full border font-semibold bg-slate-950 text-slate-300 border-slate-800">
                {currentQ.topic}
              </span>
            </div>

            <span className={`text-xs px-2.5 py-0.5 rounded-full border font-semibold ${difficultyBadges[currentQ.difficulty]?.color}`}>
              {difficultyBadges[currentQ.difficulty]?.label}
            </span>
          </div>

          {/* Treść pytania */}
          <div className="space-y-2">
            <h3 className="text-lg sm:text-xl font-bold text-white leading-relaxed">
              {currentQ.question}
            </h3>
          </div>

          {/* Opcje odpowiedzi */}
          <div className="space-y-3">
            {currentQ.options.map((option, idx) => {
              let btnClass = 'bg-slate-950/60 border-slate-800 text-slate-300 hover:bg-slate-850 hover:border-slate-700';

              if (selectedOption === idx) {
                btnClass = 'bg-emerald-950/40 border-emerald-500/60 text-white shadow-sm';
              }

              if (isSubmitted) {
                if (idx === currentQ.correctOptionIndex) {
                  btnClass = 'bg-emerald-900/40 border-emerald-500 text-emerald-200 font-semibold';
                } else if (selectedOption === idx) {
                  btnClass = 'bg-rose-900/40 border-rose-500 text-rose-200';
                } else {
                  btnClass = 'bg-slate-950/30 border-slate-800/40 text-slate-500 opacity-60';
                }
              }

              return (
                <button
                  key={idx}
                  onClick={() => handleSelectOption(idx)}
                  disabled={isSubmitted}
                  className={`w-full text-left p-4 rounded-xl border transition-all flex items-center justify-between text-sm ${btnClass}`}
                >
                  <div className="flex items-center space-x-3">
                    <span className="w-6 h-6 rounded-lg bg-slate-900 border border-slate-700 flex items-center justify-center text-xs font-bold text-slate-400">
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span>{option}</span>
                  </div>

                  {isSubmitted && idx === currentQ.correctOptionIndex && (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
                  )}
                  {isSubmitted && selectedOption === idx && idx !== currentQ.correctOptionIndex && (
                    <XCircle className="w-5 h-5 text-rose-400 flex-shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Podpowiedź Sokratejska */}
          {!isSubmitted && (
            <div className="pt-2">
              {showSocraticHint ? (
                <div className="p-4 rounded-xl bg-indigo-950/40 border border-indigo-700/50 text-xs text-indigo-200 space-y-1 animate-fadeIn">
                  <div className="flex items-center space-x-1.5 font-semibold text-indigo-400">
                    <Lightbulb className="w-4 h-4" />
                    <span>Wskazówka sokratejska (pomyśl zanim zaznaczysz):</span>
                  </div>
                  <p>{currentQ.socraticHint}</p>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSocraticHint(true)}
                  className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center space-x-1 font-medium transition-colors"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>Nie jesteś pewien? Zobacz podpowiedź sokratejską</span>
                </button>
              )}
            </div>
          )}

          {/* Wyjaśnienie dydaktyczne po zatwierdzeniu */}
          {isSubmitted && (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs animate-fadeIn">
              <span className="font-semibold text-indigo-400 flex items-center space-x-1.5">
                <BookOpen className="w-4 h-4" />
                <span>Wyjaśnienie merytoryczne kroku:</span>
              </span>
              <p className="text-slate-300 leading-relaxed">{currentQ.explanation}</p>
            </div>
          )}

          {/* Przyciski akcji: Sprawdź / Następne */}
          <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
            <div className="text-xs text-slate-400 font-medium">
              Aktualny wynik: <span className="text-white font-bold">{score}</span> pkt
            </div>

            <div>
              {!isSubmitted ? (
                <button
                  onClick={handleSubmit}
                  disabled={selectedOption === null}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-md shadow-emerald-600/20 transition-all"
                >
                  Sprawdź odpowiedź
                </button>
              ) : (
                <button
                  onClick={handleNext}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-xs font-semibold flex items-center space-x-2 shadow-md shadow-indigo-600/20 transition-all"
                >
                  <span>{currentIndex + 1 < questions.length ? 'Następne pytanie' : 'Zobacz diagnozę wiedzy'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Podsumowanie i Analiza Luk w Wiedzy (Knowledge Gap Report) */
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl space-y-6 text-center animate-fadeIn">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 mx-auto flex items-center justify-center text-white shadow-xl shadow-emerald-500/20">
            <Trophy className="w-8 h-8" />
          </div>

          <div>
            <h3 className="text-2xl font-bold text-white">Quiz Ukończony!</h3>
            <p className="text-sm text-slate-400 mt-1">
              Twój wynik: <strong className="text-emerald-400">{score}</strong> / {questions.length} (
              {Math.round((score / questions.length) * 100)}%)
            </p>
          </div>

          {/* Diagnoza luk w wiedzy */}
          <div className="text-left bg-slate-950/70 p-5 rounded-xl border border-slate-800 space-y-4">
            <div className="flex items-center space-x-2 text-xs font-bold text-indigo-400 uppercase tracking-wider">
              <Zap className="w-4 h-4" />
              <span>Raport Luk w Wiedzy (Knowledge Gap Diagnosis):</span>
            </div>

            {mistakesList.length > 0 ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-400">
                  Algorytm adaptacyjny wykrył zagadnienia wymagające powtórki:
                </p>
                {mistakesList.map((m, idx) => (
                  <div key={idx} className="p-3 bg-slate-900 rounded-lg border border-slate-800 text-xs space-y-1">
                    <p className="font-semibold text-rose-300">{m.topic}: {m.question}</p>
                    <p className="text-slate-400">{m.explanation}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 bg-emerald-950/30 border border-emerald-800/40 rounded-lg text-xs text-emerald-300">
                Wspaniale! Brak luk w wiedzy z tego zestawu. Jesteś {tGender('gotowy', 'gotowa', profileService.getProfile()?.addressForm)} na zadania poziomu olimpijskiego!
              </div>
            )}
          </div>

          <button
            onClick={() => handleRestart()}
            className="inline-flex items-center space-x-2 px-6 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-sm font-semibold hover:from-emerald-500 hover:to-teal-500 shadow-lg shadow-emerald-600/20 transition-all"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Rozwiąż ponownie lub zmień dziedzinę</span>
          </button>
        </div>
      )}
    </div>
  );
};
