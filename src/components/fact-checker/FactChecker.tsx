import React, { useState } from 'react';
import { FactCheckResult } from '../../types';
import { aiEngine } from '../../services/aiEngine';
import { PREDEFINED_FACT_CHECKS } from '../../services/knowledgeDatabase';
import { triggerSuccessConfetti } from '../../utils/confetti';
import {
  ShieldAlert,
  Search,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
  Sparkles,
  BookOpen,
  Scale,
  ExternalLink,
  MessageSquare
} from 'lucide-react';

interface FactCheckerProps {
  onIncrementXP: (amount: number) => void;
}

export const FactChecker: React.FC<FactCheckerProps> = ({ onIncrementXP }) => {
  const [statementInput, setStatementInput] = useState('');
  const [currentResult, setCurrentResult] = useState<FactCheckResult | null>(PREDEFINED_FACT_CHECKS[0]);
  const [isVerifying, setIsVerifying] = useState(false);

  const sampleStatements = [
    'Sztuczna inteligencja zawsze podaje w 100% prawdziwe i sprawdzone fakty naukowe.',
    'Złożoność pamięciowa macierzy sąsiedztwa grafu wynosi O(V²), niezależnie od liczby krawędzi.',
    'Algorytm sortowania szybkiego (Quicksort) w najgorszym przypadku działa w czasie O(N log N).'
  ];

  const handleVerify = async (statementText?: string) => {
    const text = statementText || statementInput;
    if (!text.trim() || isVerifying) return;

    setIsVerifying(true);
    try {
      const result = await aiEngine.checkFact(text.trim());
      setCurrentResult(result);
      onIncrementXP(35);
      triggerSuccessConfetti();
    } catch (err) {
      console.error(err);
    } finally {
      setIsVerifying(false);
    }
  };

  const getVerdictStyle = (verdict: FactCheckResult['verdict']) => {
    switch (verdict) {
      case 'verified_true':
        return {
          label: 'Fakt Naukowy / Zweryfikowano',
          color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
          icon: <CheckCircle2 className="w-5 h-5 text-emerald-400" />
        };
      case 'mostly_true':
        return {
          label: 'W większości prawdziwe (zastrzeżenia)',
          color: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30',
          icon: <CheckCircle2 className="w-5 h-5 text-indigo-400" />
        };
      case 'misleading':
        return {
          label: 'Wprowadzające w błąd / Półprawda',
          color: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
          icon: <AlertTriangle className="w-5 h-5 text-amber-400" />
        };
      case 'hallucination_false':
      default:
        return {
          label: 'Halucynacja AI / Fałsz',
          color: 'bg-rose-500/10 text-rose-400 border-rose-500/30',
          icon: <XCircle className="w-5 h-5 text-rose-400" />
        };
    }
  };

  const verdictConfig = currentResult ? getVerdictStyle(currentResult.verdict) : null;

  return (
    <div className="space-y-6 animate-fadeIn max-w-5xl mx-auto">
      {/* Nagłówek modułu */}
      <div className="bg-slate-900/60 p-4 sm:p-5 rounded-2xl border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <h2 className="text-xl font-bold text-white">Weryfikator Rzetelności i Halucynacji AI</h2>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20 font-medium">
              Krytyczne Myślenie
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Wklej twierdzenie z czatu AI lub artykułu w sieci. Narzędzie uczy weryfikacji źródeł i oceny argumentów.
          </p>
        </div>
      </div>

      {/* Pasek wprowadzania twierdzenia */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleVerify();
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={statementInput}
            onChange={(e) => setStatementInput(e.target.value)}
            placeholder="Wpisz lub wklej dowolne twierdzenie do weryfikacji..."
            className="flex-1 bg-slate-900/50 backdrop-blur-[20px] border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400"
          />
          <button
            type="submit"
            disabled={!statementInput.trim() || isVerifying}
            className="px-6 py-3 rounded-xl bg-indigo-600/50 hover:bg-indigo-600/70 border border-indigo-400/30 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-md shadow-indigo-600/25 backdrop-blur-[20px] transition-colors flex items-center justify-center space-x-2 whitespace-nowrap cursor-pointer"
          >
            <Search className="w-4 h-4" />
            <span>{isVerifying ? 'Weryfikuję...' : 'Weryfikuj Twierdzenie'}</span>
          </button>
        </form>

        {/* Szybkie przykłady twierdzeń */}
        <div className="space-y-1.5 pt-1">
          <span className="text-[11px] text-slate-400">Przykładowe tezy do przetestowania:</span>
          <div className="flex flex-wrap gap-2">
            {sampleStatements.map((statement, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setStatementInput(statement);
                  handleVerify(statement);
                }}
                className="text-left text-xs bg-slate-950 hover:bg-slate-850 text-slate-300 border border-slate-800 hover:border-slate-700 px-3 py-1.5 rounded-lg transition-colors truncate max-w-md"
              >
                {statement}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Raport weryfikacji faktów */}
      {currentResult && verdictConfig && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl space-y-6">
          {/* Werdykt i Wskaźnik Rzetelności */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-800">
            <div className="space-y-1">
              <span className="text-xs font-medium text-slate-400">Analizowane twierdzenie:</span>
              <h3 className="text-base sm:text-lg font-bold text-white">
                „{currentResult.statement}”
              </h3>
            </div>

            <div className="flex items-center space-x-3">
              {/* Ocena procentowa */}
              <div className="text-right">
                <span className="text-xs text-slate-400 block">Wskaźnik wiarygodności:</span>
                <span className="text-2xl font-black text-amber-400">
                  {currentResult.reliabilityScore}%
                </span>
              </div>

              <div className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl border ${verdictConfig.color}`}>
                {verdictConfig.icon}
                <span className="text-xs font-bold">{verdictConfig.label}</span>
              </div>
            </div>
          </div>

          {/* Podsumowanie analizy naukowej */}
          <div className="bg-slate-950/70 p-4 rounded-xl border border-slate-800 space-y-2 text-xs">
            <span className="font-semibold text-amber-400 flex items-center space-x-1.5">
              <BookOpen className="w-4 h-4" />
              <span>Analiza merytoryczna i naukowa:</span>
            </span>
            <p className="text-slate-300 leading-relaxed text-sm">
              {currentResult.analysis}
            </p>
          </div>

          {/* Argumenty ZA i PRZECIW (Rozwijanie myślenia wieloaspektowego) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-slate-950/50 p-4 rounded-xl border border-slate-800/80 space-y-2">
              <span className="text-xs font-semibold text-emerald-400 flex items-center space-x-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Argumenty na poparcie / Ziarno prawdy:</span>
              </span>
              <ul className="space-y-1.5 text-xs text-slate-300">
                {currentResult.argumentsFor.map((arg, idx) => (
                  <li key={idx} className="flex items-start space-x-2">
                    <span className="text-emerald-400">•</span>
                    <span>{arg}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="bg-slate-950/50 p-4 rounded-xl border border-slate-800/80 space-y-2">
              <span className="text-xs font-semibold text-rose-400 flex items-center space-x-1.5">
                <XCircle className="w-3.5 h-3.5" />
                <span>Weryfikacja / Zarzuty merytoryczne:</span>
              </span>
              <ul className="space-y-1.5 text-xs text-slate-300">
                {currentResult.argumentsAgainst.map((arg, idx) => (
                  <li key={idx} className="flex items-start space-x-2">
                    <span className="text-rose-400">•</span>
                    <span>{arg}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Pytanie stymulujące krytyczną refleksję */}
          <div className="liquid-glass-card p-4 rounded-2xl border border-white/10 space-y-2 text-xs">
            <span className="font-semibold text-indigo-300 flex items-center space-x-1.5">
              <Scale className="w-4 h-4" />
              <span>Zadanie na krytyczne myślenie (Pytanie wglądowe):</span>
            </span>
            <p className="text-white text-sm font-medium">
              {currentResult.criticalThinkingPrompt}
            </p>
          </div>

          {/* Rzetelne źródła wiedzy */}
          <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
            <span className="font-semibold text-slate-300">Zalecane źródła do weryfikacji:</span>
            {currentResult.reliableSources.map((source, idx) => (
              <span
                key={idx}
                className="px-2.5 py-1 rounded bg-slate-950 border border-slate-800 text-slate-300"
              >
                {source}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
