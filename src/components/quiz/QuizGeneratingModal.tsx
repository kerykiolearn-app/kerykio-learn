import React, { useState, useEffect, useRef } from 'react';
import { HelpCircle, Sparkles, CheckCircle2, Zap } from 'lucide-react';
import { soundEffects } from '../../utils/soundEffects';

interface QuizGeneratingModalProps {
  isOpen: boolean;
  topic: string;
  count: number;
  isCompleted?: boolean;
  onFinishedAnimation?: () => void;
}

export const QuizGeneratingModal: React.FC<QuizGeneratingModalProps> = ({
  isOpen,
  topic,
  count,
  isCompleted = false,
  onFinishedAnimation
}) => {
  const [progress, setProgress] = useState(15);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [isFinishing, setIsFinishing] = useState(false);
  const hasFinishedRef = useRef(false);
  const finishTimerRef = useRef<any>(null);
  const onFinishedRef = useRef(onFinishedAnimation);

  useEffect(() => {
    onFinishedRef.current = onFinishedAnimation;
  }, [onFinishedAnimation]);

  const steps = [
    'Analizowanie tematu i pojęć kluczowych...',
    'Układanie angażujących pytań z 4 odpowiedziami...',
    'Weryfikacja poprawności faktów i dystraktorów...',
    'Przygotowywanie precyzyjnych wyjaśnień dydaktycznych...',
    'Finalizowanie i walidacja quizu... 100% Gotowe!'
  ];

  // Reset stanu po zamknięciu modala
  useEffect(() => {
    if (!isOpen) {
      if (finishTimerRef.current) {
        clearTimeout(finishTimerRef.current);
        finishTimerRef.current = null;
      }
      setProgress(0);
      setCurrentStepIndex(0);
      setIsFinishing(false);
      hasFinishedRef.current = false;
    }
  }, [isOpen]);

  // Płynne doliczanie do 100% po zakończeniu generowania przez backend
  useEffect(() => {
    if (!isOpen || !isCompleted) return;
    setIsFinishing(true);
    setCurrentStepIndex(steps.length - 1);

    const fastInterval = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          clearInterval(fastInterval);
          return 100;
        }
        return Math.min(100, prev + 4);
      });
    }, 25);

    return () => clearInterval(fastInterval);
  }, [isOpen, isCompleted]);

  // Wywołanie zakończenia animacji dokładnie JEDEN raz
  useEffect(() => {
    if (isOpen && isCompleted && progress >= 100 && !hasFinishedRef.current) {
      hasFinishedRef.current = true;
      soundEffects.playGenerationComplete();
      finishTimerRef.current = setTimeout(() => {
        onFinishedRef.current?.();
      }, 350);
    }
  }, [isOpen, isCompleted, progress]);

  // Postęp symulowany podczas pracy AI (zatrzymuje się na max 93%)
  useEffect(() => {
    if (!isOpen || isCompleted) return;

    const interval = setInterval(() => {
      setProgress((prev) => {
        if (prev < 40) return prev + Math.floor(Math.random() * 6) + 4;
        if (prev < 75) return prev + Math.floor(Math.random() * 4) + 2;
        if (prev < 93) return prev + Math.floor(Math.random() * 2) + 1;
        return prev;
      });
    }, 380);

    const stepInterval = setInterval(() => {
      setCurrentStepIndex((prev) => (prev < steps.length - 2 ? prev + 1 : prev));
    }, 1600);

    return () => {
      clearInterval(interval);
      clearInterval(stepInterval);
    };
  }, [isOpen, isCompleted]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[20px] animate-fadeIn">
      <div className="relative w-full max-w-md bg-slate-900/50 border border-indigo-500/30 rounded-3xl p-6 sm:p-8 backdrop-blur-[20px] shadow-2xl shadow-indigo-950/50 text-center space-y-6 overflow-hidden">
        {/* Tło gradientowe */}
        <div className="absolute -top-24 -left-24 w-48 h-48 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -right-24 w-48 h-48 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Animacja karty pytania quizowego z opcjami A B C D */}
        <div className="relative h-32 flex items-center justify-center">
          <div className="w-56 rounded-2xl bg-indigo-950/40 border border-indigo-400/40 p-3 backdrop-blur-[20px] shadow-xl space-y-2 transform transition-transform animate-pulse">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-bold text-indigo-400 uppercase tracking-wider flex items-center gap-1">
                <HelpCircle className="w-3 h-3" /> Pytanie 1/{count}
              </span>
              <div className="h-1.5 w-10 bg-indigo-500/30 rounded-full" />
            </div>

            <div className="h-2 w-3/4 bg-white/70 rounded-full mx-auto" />

            <div className="grid grid-cols-2 gap-1.5 pt-1">
              {['A', 'B', 'C', 'D'].map((letter, idx) => (
                <div
                  key={letter}
                  className={`p-1.5 rounded-lg border text-left flex items-center space-x-1.5 ${
                    idx === 1
                      ? 'border-emerald-500/50 bg-emerald-500/10'
                      : 'border-slate-800 bg-slate-950/60'
                  }`}
                >
                  <span className={`text-[9px] font-bold ${idx === 1 ? 'text-emerald-400' : 'text-slate-400'}`}>
                    {letter}
                  </span>
                  <div className={`h-1.5 rounded-full ${idx === 1 ? 'w-8 bg-emerald-400/60' : 'w-10 bg-slate-700'}`} />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Tytuł i opis */}
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs font-medium">
            {isFinishing ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 animate-bounce" />
            ) : (
              <Zap className="w-3.5 h-3.5 text-indigo-400 animate-bounce" />
            )}
            <span>{isFinishing ? 'Quiz gotowy!' : `Generowanie ${count} pytań testowych`}</span>
          </div>

          <h3 className="text-lg font-bold text-white tracking-tight">
            {isFinishing ? 'Finalizacja quizu' : 'Tworzenie quizu'}
          </h3>

          <p className="text-xs text-slate-300 font-medium truncate max-w-sm mx-auto">
            Temat: <span className="text-indigo-300 font-semibold">{topic}</span>
          </p>

          <p className="text-[11px] text-slate-400 min-h-[1.5rem] transition-opacity duration-300 font-medium">
            {steps[currentStepIndex]}
          </p>
        </div>

        {/* Pasek postępu */}
        <div className="space-y-1.5">
          <div className="flex justify-between items-center text-xs">
            <span className="text-slate-400 font-medium">Postęp</span>
            <span className={`font-bold font-mono transition-colors ${progress === 100 ? 'text-emerald-400' : 'text-indigo-400'}`}>
              {progress}%
            </span>
          </div>

          <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden p-0.5 border border-slate-700/50">
            <div
              className={`h-full rounded-full transition-all duration-300 ease-out shadow-sm ${
                progress === 100
                  ? 'bg-emerald-500 shadow-emerald-500/50'
                  : 'bg-indigo-500 shadow-indigo-500/50'
              }`}
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
