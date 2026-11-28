import React, { useState } from 'react';
import { TechDiagnosis, AccessibilitySettings } from '../../types';
import { aiService } from '../../services/aiService';
import { DEMO_DIAGNOSES } from '../../services/demoDatabase';
import {
  Wrench,
  AlertTriangle,
  ShieldCheck,
  Search,
  CheckCircle2,
  HelpCircle,
  ArrowLeft,
  ArrowRight,
  Sparkles,
  Info,
  Layers,
  ShieldAlert,
  Cpu,
  HardDrive,
  Terminal,
  Loader2,
  Lightbulb,
  MapPin,
  Check
} from 'lucide-react';

interface TechSupportModuleProps {
  settings: AccessibilitySettings;
  onBackToDashboard: () => void;
  onOpenChatWithProblem: (problem: string) => void;
}

export const TechSupportModule: React.FC<TechSupportModuleProps> = ({
  settings: _settings,
  onBackToDashboard,
  onOpenChatWithProblem
}) => {
  const [selectedDiagnosis, setSelectedDiagnosis] = useState<TechDiagnosis>(DEMO_DIAGNOSES[0]);
  const [queryInput, setQueryInput] = useState('');
  const [isDiagnosing, setIsDiagnosing] = useState(false);
  const [diagProgress, setDiagProgress] = useState(0);
  const [diagError, setDiagError] = useState<string | null>(null);
  const [stepAnalysis, setStepAnalysis] = useState<Record<number, string>>({});
  const [isAnalyzingStep, setIsAnalyzingStep] = useState<number | null>(null);

  const handleDiagnose = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = queryInput.trim();
    if (!query || isDiagnosing) return;

    setIsDiagnosing(true);
    setDiagProgress(5);
    setDiagError(null);
    setStepAnalysis({});

    // Start fetching from backend
    const fetchPromise = aiService.getDiagnosis(query);

    // Smooth progress ticker up to 92%
    const ticker = setInterval(() => {
      setDiagProgress((prev) => {
        if (prev < 30) return prev + 3;
        if (prev < 65) return prev + 2;
        if (prev < 90) return prev + 1;
        return prev;
      });
    }, 120);

    try {
      const diag = await fetchPromise;
      clearInterval(ticker);

      // Smooth fast-forward from current progress to 100%
      const fastForward = setInterval(() => {
        setDiagProgress((prev) => {
          if (prev >= 100) {
            clearInterval(fastForward);
            setTimeout(() => {
              setSelectedDiagnosis(diag);
              setQueryInput('');
              setIsDiagnosing(false);
              setDiagProgress(0);
            }, 350);
            return 100;
          }
          return Math.min(100, prev + 4);
        });
      }, 25);
    } catch (err: any) {
      clearInterval(ticker);
      console.error(err);
      setDiagError(err?.message || 'Nie udało się wygenerować diagnozy technicznej. Spróbuj ponownie.');
      setIsDiagnosing(false);
      setDiagProgress(0);
    }
  };

  const handleDeepenStep = async (step: TechDiagnosis['safeSteps'][0]) => {
    if (stepAnalysis[step.stepNumber] || isAnalyzingStep === step.stepNumber) return;
    setIsAnalyzingStep(step.stepNumber);
    try {
      const analysis = await aiService.deepenTechStep(step, selectedDiagnosis.query);
      setStepAnalysis((prev) => ({ ...prev, [step.stepNumber]: analysis.deepenedExplanation }));
    } catch (err) {
      console.error(err);
    } finally {
      setIsAnalyzingStep(null);
    }
  };

  const likelihoodBadges = {
    wysokie: { label: 'Prawdopodobieństwo: Wysokie', color: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },
    srednie: { label: 'Prawdopodobieństwo: Średnie', color: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
    niskie: { label: 'Prawdopodobieństwo: Niskie', color: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30' }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-fadeIn relative">
      {/* Modal / animacja diagnozowania z płynnym postępem 0..100% i ikonami sprzętu (Wymóg 26 & 27) */}
      {isDiagnosing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[24px] animate-fadeIn">
          <div className="relative w-full max-w-md liquid-glass border border-cyan-500/30 rounded-3xl p-6 sm:p-8 shadow-2xl shadow-cyan-950/30 text-center space-y-6 overflow-hidden">
            <div className="absolute -top-24 -left-24 w-48 h-48 bg-cyan-500/20 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-24 -right-24 w-48 h-48 bg-blue-500/20 rounded-full blur-3xl pointer-events-none" />

            {/* Zmieniająca się ikona diagnostyczna podzespołów */}
            <div className="relative w-20 h-20 mx-auto flex items-center justify-center rounded-2xl bg-cyan-500/10 border border-cyan-500/30 shadow-lg">
              {diagProgress < 25 ? (
                <Cpu className="w-10 h-10 animate-pulse text-cyan-400" />
              ) : diagProgress < 50 ? (
                <Layers className="w-10 h-10 animate-pulse text-indigo-400" />
              ) : diagProgress < 75 ? (
                <HardDrive className="w-10 h-10 animate-pulse text-sky-400" />
              ) : (
                <ShieldCheck className="w-10 h-10 animate-pulse text-emerald-400" />
              )}
            </div>

            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-white">Diagnoza problemu technicznego</h3>
              <p className="text-xs text-slate-400 truncate max-w-xs mx-auto">
                {queryInput}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-400 font-medium">
                  {diagProgress < 25
                    ? 'Analiza objawów i procesów...'
                    : diagProgress < 50
                    ? 'Skanowanie pamięci RAM i rejestru...'
                    : diagProgress < 75
                    ? 'Weryfikacja systemu plików i usług...'
                    : diagProgress < 100
                    ? 'Dobór bezinwazyjnej procedury naprawczej...'
                    : 'Diagnoza ukończona! 100%'}
                </span>
                <span className="font-bold font-mono text-cyan-400">{Math.min(100, diagProgress)}%</span>
              </div>
              <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden p-0.5 border border-slate-700/50">
                <div
                  className="h-full bg-gradient-to-r from-cyan-500 via-blue-500 to-indigo-500 rounded-full transition-all duration-150 ease-out shadow-sm shadow-cyan-500/50"
                  style={{ width: `${Math.min(100, diagProgress)}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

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
              <h2 className="text-base sm:text-lg font-bold text-white">Tech Support & Diagnostyka</h2>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-400/30">
                Bezpieczna Diagnoza
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Rozpoznawanie przyczyn problemów z komputerem lub telefonem i bezpieczne kroki
            </p>
          </div>
        </div>
      </div>

      {/* Wyszukiwanie problemu / kodu błędu */}
      <div className="liquid-glass rounded-3xl p-5 sm:p-6 border border-white/10 space-y-3">
        {diagError && !isDiagnosing && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{diagError}</span>
          </div>
        )}
        <form onSubmit={handleDiagnose} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="Opisz problem (np. komputer nie widzi dysku, błąd 0x80070005, brak dźwięku)..."
            className="flex-1 bg-slate-900/90 border border-white/10 rounded-2xl px-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
          />
          <button
            type="submit"
            disabled={!queryInput.trim() || isDiagnosing}
            className="px-6 py-3 rounded-2xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 disabled:opacity-40 text-white font-medium text-xs sm:text-sm flex items-center justify-center space-x-2 shadow-lg shadow-cyan-600/20 transition-all min-h-[44px]"
          >
            <Search className="w-4 h-4" />
            <span>{isDiagnosing ? 'Diagnozuję...' : 'Zdiagnozuj problem'}</span>
          </button>
        </form>

        {/* Szybkie przykłady demo */}
        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
          <span className="text-slate-400">Przykładowe zgłoszenia:</span>
          {DEMO_DIAGNOSES.map((diag) => (
            <button
              key={diag.id}
              onClick={() => setSelectedDiagnosis(diag)}
              className={`px-3 py-1 rounded-xl border transition-all text-xs truncate max-w-xs ${
                selectedDiagnosis.id === diag.id
                  ? 'bg-cyan-950/40 border-cyan-400 text-white font-medium'
                  : 'bg-slate-900/50 border-white/10 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {diag.query}
            </button>
          ))}
        </div>
      </div>

      {/* Raport Diagnostyczny AI */}
      <div className="liquid-glass rounded-3xl p-6 sm:p-8 border border-white/10 space-y-6 shadow-2xl">
        {/* Tytuł i zastrzeżenie etyczne AI (Wymóg: Nie przedstawiaj przypuszczeń jako pewnej diagnozy) */}
        <div className="space-y-3 pb-4 border-b border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs uppercase tracking-wider font-semibold text-cyan-400">
              Kategoria: {selectedDiagnosis.category}
            </span>
          </div>

          <h3 className="text-lg sm:text-xl font-bold text-white leading-snug">
            {selectedDiagnosis.query}
          </h3>

          <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-cyan-500/20 text-xs text-slate-300 flex items-start space-x-2.5">
            <Info className="w-4 h-4 text-cyan-400 flex-shrink-0 mt-0.5" />
            <p className="leading-relaxed">{selectedDiagnosis.disclaimer}</p>
          </div>
        </div>

        {/* 1. Możliwe przyczyny */}
        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center space-x-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            <span>1. Możliwe przyczyny i ich prawdopodobieństwo:</span>
          </h4>

          <div className="grid grid-cols-1 gap-2.5">
            {selectedDiagnosis.possibleCauses.map((c, idx) => (
              <div
                key={idx}
                className="p-4 rounded-2xl liquid-glass-card border border-white/10 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-white">{c.cause}</span>
                  <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full border ${likelihoodBadges[c.likelihood]?.color}`}>
                    {likelihoodBadges[c.likelihood]?.label}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{c.description}</p>
              </div>
            ))}
          </div>
        </div>

        {/* 2. Bezpieczne kroki */}
        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center space-x-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>2. Bezpieczne kroki do wykonania:</span>
          </h4>

          <div className="space-y-3">
            {selectedDiagnosis.safeSteps.map((step) => {
              const hasAnalysis = !!stepAnalysis[step.stepNumber];
              const isAnalyzing = isAnalyzingStep === step.stepNumber;

              return (
                <div
                  key={step.stepNumber}
                  className="p-5 rounded-2xl liquid-glass border border-white/10 space-y-3 text-xs shadow-md"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2.5">
                      <span className="w-7 h-7 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center font-bold text-xs">
                        {step.stepNumber}
                      </span>
                      <h5 className="font-bold text-slate-100 text-sm">
                        {step.title || `Krok ${step.stepNumber}: Działanie naprawcze`}
                      </h5>
                    </div>
                  </div>

                  {step.location && (
                    <div className="flex items-start space-x-2 text-slate-300">
                      <span className="text-cyan-400 font-semibold flex items-center space-x-1 flex-shrink-0">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Gdzie wejść:</span>
                      </span>
                      <span>{step.location}</span>
                    </div>
                  )}

                  <div className="p-3.5 rounded-xl bg-slate-900/70 border border-white/5 space-y-1">
                    <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                      Instrukcja krok po kroku:
                    </span>
                    <p className="text-slate-100 font-medium leading-relaxed">{step.action}</p>
                  </div>

                  {step.expectedResult && (
                    <div className="flex items-start space-x-2 text-slate-300">
                      <span className="text-emerald-400 font-semibold flex items-center space-x-1 flex-shrink-0">
                        <Check className="w-3.5 h-3.5" />
                        <span>Oczekiwany rezultat:</span>
                      </span>
                      <span>{step.expectedResult}</span>
                    </div>
                  )}

                  {step.alternativeFix && (
                    <div className="flex items-start space-x-2 text-slate-400">
                      <span className="text-amber-400 font-semibold flex items-center space-x-1 flex-shrink-0">
                        <Lightbulb className="w-3.5 h-3.5" />
                        <span>Rozwiązanie alternatywne:</span>
                      </span>
                      <span>{step.alternativeFix}</span>
                    </div>
                  )}

                  <p className="text-[11px] text-emerald-400/90 font-medium pt-1">
                    🛡️ {step.safetyNote}
                  </p>

                  {/* Przycisk Przeanalizuj z AI (Wymóg 26) */}
                  <div className="pt-2 border-t border-white/10 flex flex-col space-y-2">
                    <button
                      type="button"
                      onClick={() => handleDeepenStep(step)}
                      disabled={isAnalyzing}
                      className="self-start px-3 py-1.5 rounded-xl liquid-glass-button border border-cyan-500/30 text-[11px] font-semibold text-cyan-300 hover:text-white flex items-center space-x-1.5 transition-all hover:scale-[1.02] active:scale-[0.98]"
                    >
                      {isAnalyzing ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                          <span>Pobieram analizę niskopoziomową...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                          <span>{hasAnalysis ? 'Odśwież analizę AI' : 'Przeanalizuj z AI ten krok'}</span>
                        </>
                      )}
                    </button>

                    {hasAnalysis && (
                      <div className="p-4 rounded-xl bg-slate-950/70 border border-cyan-500/30 space-y-2.5 animate-fadeIn text-xs text-slate-200">
                        <div className="flex items-center space-x-1.5 text-cyan-300 font-bold">
                          <Terminal className="w-4 h-4 text-cyan-400" />
                          <span>Pogłębiona analiza techniczna i polecenia:</span>
                        </div>
                        <div className="whitespace-pre-wrap font-sans text-xs text-slate-300 leading-relaxed">
                          {stepAnalysis[step.stepNumber]}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 3. Sposób sprawdzenia (Weryfikacja) */}
        <div className="p-4 rounded-2xl bg-slate-900/80 border border-white/10 space-y-1.5 text-xs">
          <span className="font-semibold text-cyan-300 flex items-center space-x-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>3. Sposób sprawdzenia, czy problem został rozwiązany:</span>
          </span>
          <p className="text-slate-300 leading-relaxed">{selectedDiagnosis.howToVerify}</p>
        </div>

        {/* 4. Sposób uniknięcia w przyszłości (Profilaktyka) */}
        <div className="space-y-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center space-x-1.5">
            <ShieldAlert className="w-4 h-4 text-indigo-400" />
            <span>4. Jak uniknąć tego problemu w przyszłości:</span>
          </h4>
          <ul className="space-y-1.5 text-xs text-slate-300 pl-2">
            {selectedDiagnosis.preventionTips.map((tip, idx) => (
              <li key={idx} className="flex items-start space-x-2">
                <span className="text-indigo-400 font-bold">•</span>
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Przejście do czatu dla pogłębienia */}
        <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span className="text-xs text-slate-400">Potrzebujesz dodatkowych instrukcji?</span>
          <button
            onClick={() => onOpenChatWithProblem(`Chcę omówić diagnozę problemu: ${selectedDiagnosis.query}`)}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl liquid-glass-button text-xs font-semibold text-cyan-300 hover:text-white flex items-center justify-center space-x-2 min-h-[44px]"
          >
            <span>Dopytaj asystenta w czacie</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
