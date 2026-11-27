import React, { useState, useEffect, useRef } from 'react';
import { Layers, Sparkles, Brain, CheckCircle2 } from 'lucide-react';
import { soundEffects } from '../../utils/soundEffects';

interface FlashcardGeneratingModalProps {
  isOpen: boolean;
  topic: string;
  count: number;
  isCompleted?: boolean;
  onFinishedAnimation?: () => void;
}

export const FlashcardGeneratingModal: React.FC<FlashcardGeneratingModalProps> = ({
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
    'Analizowanie zagadnienia i kluczowych pojęć...',
    'Formułowanie precyzyjnych pytań i odpowiedzi...',
    'Formatowanie wyjaśnień i wskazówek zapamiętywania...',
    'Układanie kart w optymalnej sekwencji powtórek...',
    'Finalizowanie talii fiszek w Twoim Centrum Nauki... 100% Gotowe!'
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
        if (prev < 40) return prev + Math.floor(Math.random() * 6) + 3;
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
      <div className="relative w-full max-w-md liquid-glass border border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl text-center space-y-6 overflow-hidden">
        {/* Tło gradientowe */}
        <div className="absolute -top-24 -left-24 w-48 h-48 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -right-24 w-48 h-48 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Animacja pływających mini-kart fiszek */}
        <div className="relative h-28 flex items-center justify-center">
          {/* Karta w tle z lewej */}
          <div className="absolute w-36 h-20 rounded-2xl bg-slate-800/50 backdrop-blur-[20px] border border-indigo-500/20 shadow-lg transform -rotate-12 -translate-x-10 translate-y-2 opacity-60 animate-pulse transition-transform duration-1000">
            <div className="p-2 space-y-1.5">
              <div className="h-1.5 w-12 bg-indigo-400/40 rounded-full" />
              <div className="h-1.5 w-20 bg-slate-600/40 rounded-full" />
            </div>
          </div>

          {/* Karta w tle z prawej */}
          <div className="absolute w-36 h-20 rounded-2xl bg-slate-800/50 backdrop-blur-[20px] border border-indigo-500/20 shadow-lg transform rotate-12 translate-x-10 translate-y-1 opacity-60 animate-pulse transition-transform duration-1000">
            <div className="p-2 space-y-1.5">
              <div className="h-1.5 w-14 bg-indigo-400/40 rounded-full" />
              <div className="h-1.5 w-18 bg-slate-600/40 rounded-full" />
            </div>
          </div>

          {/* Główna karta centralna pływająca */}
          <div className="relative z-10 w-44 h-24 rounded-2xl bg-indigo-900/40 border border-indigo-400/40 backdrop-blur-[20px] shadow-xl p-3 flex flex-col justify-between animate-bounce">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-1">
                <Sparkles className="w-3 h-3 text-indigo-400" />
                <span className="text-[10px] font-semibold text-indigo-300">Fiszka AI</span>
              </div>
              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-500/30">
                1 z {count}
              </span>
            </div>

            <div className="space-y-1.5 text-left">
              <div className="h-2 w-28 bg-white/70 rounded-full" />
              <div className="h-1.5 w-20 bg-indigo-300/50 rounded-full" />
            </div>

            <div className="flex justify-between items-center pt-1 border-t border-indigo-500/20">
              <div className="h-1.5 w-12 bg-slate-500/50 rounded-full" />
              <Layers className="w-3 h-3 text-indigo-400" />
            </div>
          </div>
        </div>

        {/* Tytuł i opis */}
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs font-medium">
            {isFinishing ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 animate-bounce" />
            ) : (
              <Brain className="w-3.5 h-3.5 text-indigo-400 animate-spin" />
            )}
            <span>{isFinishing ? 'Fiszki gotowe!' : `Generowanie ${count} fiszek`}</span>
          </div>

          <h3 className="text-lg font-bold text-white tracking-tight">
            {isFinishing ? 'Finalizacja fiszek' : 'Tworzenie talii fiszek'}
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
