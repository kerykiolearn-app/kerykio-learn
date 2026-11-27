import React, { useState } from 'react';
import { LearningTopic, AccessibilitySettings } from '../../types';
import { aiService } from '../../services/aiService';
import { DEMO_TOPICS } from '../../services/demoDatabase';
import { KnowledgeGraph } from '../knowledge-graph/KnowledgeGraph';
import { triggerSuccessConfetti } from '../../utils/confetti';
import {
  GraduationCap,
  BookOpen,
  Sparkles,
  HelpCircle,
  CheckCircle2,
  XCircle,
  Lightbulb,
  ArrowLeft,
  ArrowRight,
  Search,
  Layers,
  Network,
  Puzzle,
  RotateCcw
} from 'lucide-react';

interface LearningModuleProps {
  settings: AccessibilitySettings;
  onBackToDashboard: () => void;
  onOpenChatWithTopic: (topic: string) => void;
  onIncrementXP: (amount: number) => void;
  onIncrementConcepts: () => void;
  masteredNodeIds: string[];
}

export const LearningModule: React.FC<LearningModuleProps> = ({
  settings,
  onBackToDashboard,
  onOpenChatWithTopic,
  onIncrementXP,
  onIncrementConcepts,
  masteredNodeIds
}) => {
  const [activeTab, setActiveTab] = useState<'explanation' | 'graph'>('explanation');
  const [selectedTopic, setSelectedTopic] = useState<LearningTopic>(DEMO_TOPICS[0]);
  const [queryInput, setQueryInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);

  // Quiz state
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [isAnswerSubmitted, setIsAnswerSubmitted] = useState(false);
  const [showHint, setShowHint] = useState(false);

  // Exercise solution reveal
  const [showSolution, setShowSolution] = useState(false);

  const handleSelectTopic = (topic: LearningTopic) => {
    setSelectedTopic(topic);
    setSelectedOption(null);
    setIsAnswerSubmitted(false);
    setShowHint(false);
    setShowSolution(false);
  };

  const handleSearchTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryInput.trim() || isGenerating) return;

    setIsGenerating(true);
    try {
      const topic = await aiService.getLearningTopic(queryInput.trim());
      handleSelectTopic(topic);
      setQueryInput('');
    } catch (err) {
      console.error(err);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleOptionSubmit = () => {
    if (selectedOption === null || isAnswerSubmitted) return;
    setIsAnswerSubmitted(true);
    const q = selectedTopic.comprehensionQuestions[0];
    if (selectedOption === q.correctIndex) {
      triggerSuccessConfetti();
      onIncrementXP(30);
    }
  };

  const currentQ = selectedTopic.comprehensionQuestions[0];

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fadeIn">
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
              <h2 className="text-base sm:text-lg font-bold text-white">Nauka & Zrozumienie</h2>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-400/30">
                Edukacja AI
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Głębokie zrozumienie trudnych pojęć zamiast mechanicznego zapamiętywania
            </p>
          </div>
        </div>

        {/* Przełącznik widoku: Lekcja / Graf Pojęć */}
        <div className="flex bg-slate-950/80 p-1 rounded-2xl border border-white/10 text-xs">
          <button
            onClick={() => setActiveTab('explanation')}
            className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl font-medium transition-all ${
              activeTab === 'explanation'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Wyjaśnienie & Ćwiczenia</span>
          </button>
          <button
            onClick={() => setActiveTab('graph')}
            className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl font-medium transition-all ${
              activeTab === 'graph'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            <span>Interaktywny Graf Wiedzy</span>
          </button>
        </div>
      </div>

      {activeTab === 'explanation' ? (
        <div className="space-y-6">
          {/* Wyszukiwanie dowolnego tematu */}
          <div className="liquid-glass rounded-3xl p-5 border border-white/10 space-y-3">
            <form onSubmit={handleSearchTopic} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Wpisz dowolny temat (np. Liczby zespolone, Pamięć RAM, Algorytm BFS)..."
                className="flex-1 bg-slate-900/50 backdrop-blur-[20px] border border-white/10 rounded-2xl px-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400"
              />
              <button
                type="submit"
                disabled={!queryInput.trim() || isGenerating}
                className="px-6 py-3 rounded-2xl bg-indigo-600/50 hover:bg-indigo-600/70 border border-indigo-400/30 text-white font-medium text-xs sm:text-sm flex items-center justify-center space-x-2 shadow-lg shadow-indigo-600/20 backdrop-blur-[20px] transition-colors disabled:opacity-40 min-h-[44px] cursor-pointer"
              >
                <Search className="w-4 h-4" />
                <span>{isGenerating ? 'Opracowuję...' : 'Wyjaśnij ten temat'}</span>
              </button>
            </form>

            {/* Szybkie tematy demo */}
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <span className="text-slate-400">Gotowe zagadnienia:</span>
              {DEMO_TOPICS.map((topic) => (
                <button
                  key={topic.id}
                  onClick={() => handleSelectTopic(topic)}
                  className={`px-3 py-1 rounded-xl border transition-all text-xs truncate max-w-xs ${
                    selectedTopic.id === topic.id
                      ? 'bg-purple-950/40 border-purple-400 text-white font-medium'
                      : 'bg-slate-900/50 border-white/10 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {topic.title}
                </button>
              ))}
            </div>
          </div>

          {/* Główna treść lekcji */}
          <div className="liquid-glass rounded-3xl p-6 sm:p-8 border border-white/10 space-y-6 shadow-2xl">
            <div className="space-y-1 pb-4 border-b border-white/10">
              <span className="text-xs uppercase tracking-wider font-semibold text-purple-400">
                {selectedTopic.subject}
              </span>
              <h3 className="text-xl sm:text-2xl font-bold text-white">
                {selectedTopic.title}
              </h3>
            </div>

            {/* 1. Wyjaśnienie prostym językiem */}
            <div className="liquid-glass-card p-5 sm:p-6 rounded-2xl border border-white/10 space-y-2">
              <span className="text-xs font-semibold text-emerald-400 flex items-center space-x-1.5 uppercase tracking-wider">
                <Sparkles className="w-4 h-4" />
                <span>1. Wyjaśnienie prostym językiem (Intuicja i metafory):</span>
              </span>
              <p className="text-sm sm:text-base text-slate-100 leading-relaxed font-normal">
                {selectedTopic.simpleExplanation}
              </p>
            </div>

            {/* 2. Wyjaśnienie szczegółowe */}
            <div className="bg-slate-900/70 p-5 sm:p-6 rounded-2xl border border-white/10 space-y-2">
              <span className="text-xs font-semibold text-indigo-400 flex items-center space-x-1.5 uppercase tracking-wider">
                <Layers className="w-4 h-4" />
                <span>2. Wyjaśnienie szczegółowe (Aspekt techniczny):</span>
              </span>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {selectedTopic.detailedExplanation}
              </p>
            </div>

            {/* 3. Przykłady z życia wzięte */}
            <div className="space-y-2.5">
              <span className="text-xs font-semibold text-cyan-400 uppercase tracking-wider flex items-center space-x-1.5">
                <Puzzle className="w-4 h-4" />
                <span>3. Zastosowania w prawdziwym świecie:</span>
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {selectedTopic.realWorldExamples.map((ex, idx) => (
                  <div key={idx} className="p-3.5 rounded-2xl bg-slate-900/60 border border-white/10 text-xs text-slate-200">
                    <p className="font-medium">{ex}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* 4. Pytanie sprawdzające zrozumienie */}
            {currentQ && (
              <div className="p-5 sm:p-6 rounded-3xl liquid-glass border border-white/10 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-purple-300 flex items-center space-x-1.5">
                    <HelpCircle className="w-4 h-4" />
                    <span>4. Sprawdź swoje zrozumienie (Pytanie kontrolne):</span>
                  </span>
                  <span className="text-[11px] text-slate-400">Aktywne przypominanie</span>
                </div>

                <p className="text-sm font-semibold text-white">{currentQ.question}</p>

                <div className="space-y-2">
                  {currentQ.options.map((opt, idx) => {
                    let optStyle = 'bg-slate-900/70 border-white/10 text-slate-300 hover:bg-slate-800';
                    if (selectedOption === idx) {
                      optStyle = 'bg-purple-950/50 border-purple-400 text-white shadow-sm';
                    }
                    if (isAnswerSubmitted) {
                      if (idx === currentQ.correctIndex) {
                        optStyle = 'bg-emerald-950/60 border-emerald-400 text-emerald-200 font-semibold';
                      } else if (selectedOption === idx) {
                        optStyle = 'bg-rose-950/60 border-rose-400 text-rose-200';
                      }
                    }

                    return (
                      <button
                        key={idx}
                        onClick={() => !isAnswerSubmitted && setSelectedOption(idx)}
                        disabled={isAnswerSubmitted}
                        className={`w-full text-left p-3.5 rounded-xl border text-xs transition-all flex items-center justify-between ${optStyle}`}
                      >
                        <span>{opt}</span>
                        {isAnswerSubmitted && idx === currentQ.correctIndex && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 ml-2" />
                        )}
                        {isAnswerSubmitted && selectedOption === idx && idx !== currentQ.correctIndex && (
                          <XCircle className="w-4 h-4 text-rose-400 flex-shrink-0 ml-2" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Podpowiedź sokratejska */}
                {!isAnswerSubmitted && (
                  <div>
                    {showHint ? (
                      <p className="text-xs text-indigo-300 bg-slate-900/80 p-3 rounded-xl border border-indigo-500/20">
                        💡 <strong>Wskazówka:</strong> {currentQ.hint}
                      </p>
                    ) : (
                      <button
                        onClick={() => setShowHint(true)}
                        className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center space-x-1"
                      >
                        <Lightbulb className="w-3.5 h-3.5" />
                        <span>Nie jesteś pewien? Zobacz podpowiedź naprowadzającą</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Wyjaśnienie po odpowiedzi */}
                {isAnswerSubmitted && (
                  <div className="p-3.5 rounded-xl bg-slate-900/90 border border-white/10 text-xs text-slate-200 space-y-1 animate-fadeIn">
                    <p className="font-semibold text-purple-300">Wyjaśnienie odpowiedzi:</p>
                    <p>{currentQ.explanation}</p>
                  </div>
                )}

                {!isAnswerSubmitted && (
                  <button
                    onClick={handleOptionSubmit}
                    disabled={selectedOption === null}
                    className="px-5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white font-semibold text-xs transition-all shadow-md"
                  >
                    Sprawdź odpowiedź
                  </button>
                )}
              </div>
            )}

            {/* 5. Krótkie ćwiczenie interaktywne */}
            <div className="p-5 rounded-2xl bg-slate-900/80 border border-white/10 space-y-3">
              <span className="text-xs font-semibold text-amber-400 uppercase tracking-wider flex items-center space-x-1.5">
                <Lightbulb className="w-4 h-4" />
                <span>5. Krótkie ćwiczenie na utrwalenie:</span>
              </span>

              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed font-medium">
                {selectedTopic.interactiveExercise.prompt}
              </p>

              {showSolution ? (
                <div className="p-3.5 rounded-xl bg-slate-950 border border-amber-500/30 text-xs text-amber-200 animate-fadeIn">
                  <p className="font-semibold text-amber-400 mb-1">Rekomendowane rozwiązanie:</p>
                  <p>{selectedTopic.interactiveExercise.solutionGuide}</p>
                </div>
              ) : (
                <button
                  onClick={() => setShowSolution(true)}
                  className="px-4 py-2 rounded-xl liquid-glass-button text-xs font-medium text-amber-300 hover:text-white transition-all"
                >
                  Odkryj rozwiązanie i modelową odpowiedź
                </button>
              )}
            </div>

            {/* Pogłębianie tematu w czacie */}
            <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3">
              <span className="text-xs text-slate-400">Chcesz przećwiczyć ten temat dalej?</span>
              <button
                onClick={() => onOpenChatWithTopic(`Chcę zgłębić temat: ${selectedTopic.title}. Zadaj mi pytania metodą sokratejską!`)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-indigo-600/50 hover:bg-indigo-600/70 border border-indigo-400/30 text-white text-xs font-semibold flex items-center justify-center space-x-2 shadow-md shadow-indigo-600/25 backdrop-blur-[20px] transition-colors min-h-[44px] cursor-pointer"
              >
                <span>Przećwicz ten temat w dialogu z AI</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Zakładka z zachowanym interaktywnym Grafem Wiedzy na Canvas z fizyką! */
        <div className="space-y-4">
          <KnowledgeGraph
            onIncrementXP={onIncrementXP}
            onIncrementConcepts={onIncrementConcepts}
            masteredNodeIds={masteredNodeIds}
          />
        </div>
      )}
    </div>
  );
};
