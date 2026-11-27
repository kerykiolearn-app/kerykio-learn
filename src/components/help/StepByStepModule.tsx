import React, { useState } from 'react';
import { StepByStepGuide, AccessibilitySettings } from '../../types';
import { aiService } from '../../services/aiService';
import { profileService } from '../../services/profileService';
import { tGender } from '../../utils/grammarUtils';
import { DEMO_GUIDES } from '../../services/demoDatabase';
import { triggerSuccessConfetti } from '../../utils/confetti';
import {
  HelpCircle,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  RotateCcw,
  Sparkles,
  Smartphone,
  HardDrive,
  Search,
  Check,
  LifeBuoy
} from 'lucide-react';

interface StepByStepModuleProps {
  settings: AccessibilitySettings;
  onBackToDashboard: () => void;
  onOpenChatWithProblem: (problem: string) => void;
}

export const StepByStepModule: React.FC<StepByStepModuleProps> = ({
  settings,
  onBackToDashboard,
  onOpenChatWithProblem
}) => {
  const [selectedGuide, setSelectedGuide] = useState<StepByStepGuide>(DEMO_GUIDES[0]);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [completedSteps, setCompletedSteps] = useState<number[]>([]);
  const [isStuck, setIsStuck] = useState(false);
  const [customSearch, setCustomSearch] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isFinished, setIsFinished] = useState(false);

  const currentStep = selectedGuide.steps[currentStepIndex];

  const handleSelectGuide = (guide: StepByStepGuide) => {
    setSelectedGuide(guide);
    setCurrentStepIndex(0);
    setCompletedSteps([]);
    setIsStuck(false);
    setIsFinished(false);
  };

  const handleStepComplete = () => {
    const nextCompleted = [...completedSteps, currentStep.stepNumber];
    setCompletedSteps(nextCompleted);
    setIsStuck(false);

    if (currentStepIndex + 1 < selectedGuide.steps.length) {
      setCurrentStepIndex((idx) => idx + 1);
    } else {
      setIsFinished(true);
      triggerSuccessConfetti();
    }
  };

  const handleStepBack = () => {
    if (currentStepIndex > 0) {
      setCurrentStepIndex((idx) => idx - 1);
      setIsStuck(false);
    }
  };

  const handleCustomSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customSearch.trim() || isSearching) return;

    setIsSearching(true);
    try {
      const guide = await aiService.getGuide(customSearch.trim());
      handleSelectGuide(guide);
      setCustomSearch('');
    } catch (err) {
      console.error(err);
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-fadeIn">
      {/* Pasek nagłówka */}
      <div className="liquid-glass rounded-2xl p-4 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center space-x-3">
          <button
            onClick={onBackToDashboard}
            className="p-2 rounded-xl liquid-glass-button text-slate-300 hover:text-white"
            title="Wróć do pulpitu"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-base sm:text-lg font-bold text-white">Pomoc Krok po Kroku</h2>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                Prowadzenie
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Wykonywanie czynności na telefonie lub komputerze bez pośpiechu i stresu
            </p>
          </div>
        </div>

        {/* Wyszukiwanie własnego problemu */}
        <form onSubmit={handleCustomSearch} className="flex gap-2 w-full sm:w-auto">
          <input
            type="text"
            value={customSearch}
            onChange={(e) => setCustomSearch(e.target.value)}
            placeholder="Wpisz czynność (np. Jak włączyć hotspot)..."
            className="flex-1 sm:w-64 bg-slate-900/90 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400"
          />
          <button
            type="submit"
            disabled={!customSearch.trim() || isSearching}
            className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded-xl text-xs font-medium transition-colors whitespace-nowrap"
          >
            {isSearching ? 'Tworzę...' : 'Pokaż kroki'}
          </button>
        </form>
      </div>

      {/* Szybki wybór gotowych przewodników */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {DEMO_GUIDES.map((guide) => {
          const isSelected = selectedGuide.id === guide.id;
          return (
            <button
              key={guide.id}
              onClick={() => handleSelectGuide(guide)}
              className={`p-4 rounded-2xl text-left border transition-all ${
                isSelected
                  ? 'bg-indigo-950/40 border-indigo-400/50 shadow-md'
                  : 'liquid-glass-card hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-white flex items-center space-x-1.5">
                  {guide.category === 'telefon' ? <Smartphone className="w-3.5 h-3.5 text-cyan-400" /> : <HardDrive className="w-3.5 h-3.5 text-purple-400" />}
                  <span>{guide.title}</span>
                </span>
                <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                  {guide.steps.length} kroków
                </span>
              </div>
              <p className="text-[11px] text-slate-400 line-clamp-2">{guide.description}</p>
            </button>
          );
        })}
      </div>

      {/* Główny przewodnik aktywny */}
      {!isFinished ? (
        <div className="liquid-glass rounded-3xl p-6 sm:p-8 border border-white/10 space-y-6 shadow-2xl">
          {/* Wyjaśnienie prostym językiem */}
          <div className="bg-slate-900/60 p-4 rounded-2xl border border-white/10 space-y-1">
            <span className="text-xs font-semibold text-indigo-300 flex items-center space-x-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Proste wyjaśnienie (Co to jest):</span>
            </span>
            <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
              {selectedGuide.simplifiedExplanation}
            </p>
          </div>

          {/* Pasek postępu */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="text-white font-bold">
                Krok {currentStepIndex + 1} z {selectedGuide.steps.length}: {currentStep.title}
              </span>
              <span className="text-indigo-400 font-bold">
                {Math.round(((currentStepIndex) / selectedGuide.steps.length) * 100)}%
              </span>
            </div>
            <div className="w-full bg-slate-900/60 rounded-full h-2.5 overflow-hidden border border-white/10">
              <div
                className="h-full bg-indigo-500 rounded-full transition-all duration-500 shadow-sm shadow-indigo-500/50"
                style={{ width: `${((currentStepIndex + 1) / selectedGuide.steps.length) * 100}%` }}
              />
            </div>
          </div>

          {/* Treść bieżącego kroku */}
          <div className="liquid-glass-card p-6 rounded-2xl border border-white/10 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span className="w-7 h-7 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shadow-sm">
                  {currentStep.stepNumber}
                </span>
                <h3 className="text-base sm:text-lg font-bold text-white">{currentStep.title}</h3>
              </div>
              {currentStep.visualHint && (
                <span className="text-xs px-2.5 py-1 rounded-xl bg-slate-900/80 border border-white/10 text-slate-300">
                  {currentStep.visualHint}
                </span>
              )}
            </div>

            <p className="text-sm sm:text-base text-slate-100 leading-relaxed font-normal">
              {currentStep.instructions}
            </p>

            {/* Reakcja gdy użytkownik utknie (Wymóg 5: reagować, jeśli użytkownik utknie) */}
            {isStuck ? (
              <div className="p-4 rounded-xl bg-amber-950/40 border border-amber-500/40 space-y-2 animate-fadeIn">
                <div className="flex items-center space-x-2 text-xs font-bold text-amber-300">
                  <LifeBuoy className="w-4 h-4" />
                  <span>Pomoc ratunkowa dla kroku {currentStep.stepNumber}:</span>
                </div>
                <p className="text-xs text-amber-100 leading-relaxed">
                  {currentStep.troubleshootingTip}
                </p>
                <div className="pt-1 flex items-center justify-between">
                  <span className="text-[11px] text-amber-300/80">Nadal problem?</span>
                  <button
                    onClick={() => onOpenChatWithProblem(`Utknąłem na kroku: ${currentStep.title} (${currentStep.instructions})`)}
                    className="text-xs text-amber-300 underline font-semibold hover:text-white"
                  >
                    Porozmawiaj o tym z asystentem w czacie ➔
                  </button>
                </div>
              </div>
            ) : (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setIsStuck(true)}
                  className="inline-flex items-center space-x-1.5 text-xs text-slate-400 hover:text-amber-400 transition-colors"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Nie widzisz tego na ekranie? Utknąłeś na tym kroku? Kliknij tutaj</span>
                </button>
              </div>
            )}
          </div>

          {/* Przyciski nawigacji kroków */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-white/10">
            <button
              onClick={handleStepBack}
              disabled={currentStepIndex === 0}
              className="w-full sm:w-auto px-4 py-3 rounded-xl liquid-glass-button disabled:opacity-30 disabled:cursor-not-allowed text-xs font-medium text-slate-300 flex items-center justify-center space-x-2 min-h-[44px]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Poprzedni krok</span>
            </button>

            <button
              onClick={handleStepComplete}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-emerald-600/60 hover:bg-emerald-600/80 border border-emerald-400/40 text-white font-semibold text-xs sm:text-sm flex items-center justify-center space-x-2 shadow-lg shadow-emerald-600/25 backdrop-blur-[20px] transition-colors min-h-[44px] cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>
                {currentStepIndex + 1 < selectedGuide.steps.length
                  ? 'Zrobione, przejdź do następnego kroku'
                  : 'Zrobione, zakończ przewodnik'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : (
        /* Ekran sukcesu po przejściu wszystkich kroków */
        <div className="liquid-glass rounded-3xl p-8 sm:p-10 border border-emerald-500/30 text-center space-y-6 shadow-2xl animate-fadeIn">
          <div className="w-16 h-16 rounded-2xl bg-emerald-600/25 border border-emerald-400/40 mx-auto flex items-center justify-center text-emerald-300 shadow-xl shadow-emerald-500/15 backdrop-blur-[20px]">
            <CheckCircle2 className="w-8 h-8" />
          </div>

          <div className="space-y-2">
            <h3 className="text-2xl font-bold text-white">Świetna robota! Wszystkie kroki wykonane</h3>
            <p className="text-xs sm:text-sm text-slate-300 max-w-md mx-auto leading-relaxed">
              Pomyślnie {tGender('zrealizowałeś', 'zrealizowałaś', profileService.getProfile()?.addressForm)} przewodnik: <strong>{selectedGuide.title}</strong>. Twoje urządzenie jest gotowe do użycia.
            </p>
          </div>

          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              onClick={() => handleSelectGuide(selectedGuide)}
              className="px-5 py-2.5 rounded-xl liquid-glass-button text-xs font-semibold text-slate-200 flex items-center space-x-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Wykonaj ponownie</span>
            </button>

            <button
              onClick={onBackToDashboard}
              className="px-5 py-2.5 rounded-xl bg-indigo-600/50 hover:bg-indigo-600/70 border border-indigo-400/30 text-white text-xs font-semibold shadow-md shadow-indigo-600/25 backdrop-blur-[20px] transition-colors cursor-pointer"
            >
              Powrót do pulpitu
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
