import React, { useState } from 'react';
import { GraphNode } from '../../types';
import { X, BookOpen, HelpCircle, CheckCircle2, Sparkles, Layers } from 'lucide-react';
import { triggerSuccessConfetti } from '../../utils/confetti';

interface NodeDetailModalProps {
  node: GraphNode | null;
  onClose: () => void;
  onMasterConcept: (nodeId: string) => void;
  isMastered: boolean;
}

export const NodeDetailModal: React.FC<NodeDetailModalProps> = ({
  node,
  onClose,
  onMasterConcept,
  isMastered
}) => {
  const [showFlashcardAnswer, setShowFlashcardAnswer] = useState(false);

  if (!node) return null;

  const categoryLabels = {
    core: { label: 'Pojęcie Główne (Core)', color: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40' },
    concept: { label: 'Kluczowa Koncepcja', color: 'bg-purple-500/20 text-purple-300 border-purple-500/40' },
    application: { label: 'Zastosowanie Praktyczne', color: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' },
    prerequisite: { label: 'Wymóg Wstępny (Prerequisite)', color: 'bg-amber-500/20 text-amber-300 border-amber-500/40' }
  };

  const badge = categoryLabels[node.category] || categoryLabels.concept;

  const handleMaster = () => {
    onMasterConcept(node.id);
    triggerSuccessConfetti();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[20px] animate-fadeIn">
      <div className="bg-slate-900/50 border border-slate-700/80 rounded-2xl max-w-xl w-full p-6 backdrop-blur-[20px] shadow-2xl relative max-h-[90vh] overflow-y-auto">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800/50 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Kategoria i Tytuł */}
        <div className="space-y-2 mb-4">
          <div className="flex items-center space-x-2">
            <span className={`text-xs px-2.5 py-0.5 rounded-full border font-semibold ${badge.color}`}>
              {badge.label}
            </span>
            {isMastered && (
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold flex items-center space-x-1">
                <CheckCircle2 className="w-3 h-3" />
                <span>Opanowane</span>
              </span>
            )}
          </div>
          <h3 className="text-xl font-bold text-white flex items-center space-x-2">
            <span>{node.label}</span>
          </h3>
        </div>

        {/* Definicja i opis */}
        <div className="space-y-4 text-sm text-slate-300">
          <div className="bg-slate-950/50 p-4 rounded-xl border border-slate-800/80 backdrop-blur-[20px] space-y-2">
            <div className="flex items-center space-x-1.5 text-xs font-semibold text-indigo-400">
              <BookOpen className="w-4 h-4" />
              <span>Definicja pojęcia</span>
            </div>
            <p className="text-slate-200 leading-relaxed">{node.description}</p>
            {node.details && (
              <p className="text-slate-400 text-xs leading-relaxed pt-2 border-t border-slate-800/80">
                {node.details}
              </p>
            )}
          </div>

          {/* Fiszka pamięciowa (Flashcard) */}
          {node.flashcard && (
            <div className="bg-indigo-950/40 p-4 rounded-xl border border-indigo-700/40 space-y-3 backdrop-blur-[20px]">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-1.5 text-xs font-semibold text-purple-300">
                  <HelpCircle className="w-4 h-4" />
                  <span>Fiszka edukacyjna (Sprawdź się)</span>
                </div>
                <span className="text-[11px] text-slate-400">Aktywne przypominanie</span>
              </div>

              <p className="text-sm font-medium text-white">{node.flashcard.question}</p>

              {showFlashcardAnswer ? (
                <div className="bg-slate-950/50 p-3 rounded-lg border border-indigo-500/30 text-xs text-indigo-200 backdrop-blur-[20px] animate-fadeIn">
                  <p className="font-semibold text-indigo-400 mb-1">Odpowiedź:</p>
                  <p>{node.flashcard.answer}</p>
                </div>
              ) : (
                <button
                  onClick={() => setShowFlashcardAnswer(true)}
                  className="w-full py-2 bg-indigo-600/50 hover:bg-indigo-600/70 text-white border border-indigo-500/40 rounded-lg text-xs font-medium backdrop-blur-[20px] transition-colors cursor-pointer"
                >
                  Odkryj odpowiedź
                </button>
              )}
            </div>
          )}
        </div>

        {/* Przyciski akcji */}
        <div className="mt-6 pt-4 border-t border-slate-800 flex items-center justify-between">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium bg-slate-800/50 text-slate-300 hover:bg-slate-700/60 border border-slate-700/60 backdrop-blur-[20px] transition-colors cursor-pointer"
          >
            Zamknij
          </button>

          <button
            onClick={handleMaster}
            disabled={isMastered}
            className={`flex items-center space-x-1.5 px-4 py-2 rounded-lg text-xs font-medium backdrop-blur-[20px] transition-colors ${
              isMastered
                ? 'bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 cursor-default'
                : 'bg-emerald-600/50 text-white hover:bg-emerald-600/70 border border-emerald-400/40 shadow-md shadow-emerald-600/20 cursor-pointer'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{isMastered ? 'Koncepcja opanowana (+50 XP)' : 'Znam to pojęcie (+50 XP)'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
