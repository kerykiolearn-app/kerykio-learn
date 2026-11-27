import React, { useState } from 'react';
import { AccessibilitySettings, ResponseStyle, FontSizePreference } from '../../types';
import { aiService } from '../../services/aiService';
import {
  Settings,
  X,
  Eye,
  Type,
  Sliders,
  Server,
  CheckCircle2,
  Sparkles,
  Info,
  ShieldCheck
} from 'lucide-react';

interface AccessibilityModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AccessibilitySettings;
  onUpdateSettings: (newSettings: Partial<AccessibilitySettings>) => void;
}

export const AccessibilityModal: React.FC<AccessibilityModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings
}) => {
  if (!isOpen) return null;

  const styleDescriptions: Record<ResponseStyle, { title: string; desc: string; icon: string }> = {
    auto: {
      title: 'Automatycznie',
      desc: 'Inteligentne dopasowanie stylu i poziomu trudności.',
      icon: '✨'
    },
    prosto: {
      title: 'Prosto',
      desc: 'Najprostszy język, metafory z życia, zero żargonu. Idealne dla seniorów i osób początkujących.',
      icon: '🌱'
    },
    standardowo: {
      title: 'Standardowo',
      desc: 'Zrównoważony, jasny i uprzejmy styl do codziennej komunikacji.',
      icon: '⚖️'
    },
    szczegolowo: {
      title: 'Szczegółowo',
      desc: 'Dogłębny, techniczny i precyzyjny opis mechanizmów i parametrów.',
      icon: '🔬'
    },
    nauka: {
      title: 'Nauka (Sokratejski)',
      desc: 'Stawia pytania naprowadzające, daje ćwiczenia i uczy samodzielnego myślenia.',
      icon: '🎓'
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/50 backdrop-blur-[20px] animate-fadeIn">
      <div className="liquid-glass border border-white/10 rounded-3xl max-w-lg w-full p-4 sm:p-7 shadow-2xl relative max-h-[96dvh] sm:max-h-[90vh] overflow-y-auto">
        {/* Przycisk zamknięcia */}
        <button
          onClick={onClose}
          className="absolute top-5 right-5 p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          aria-label="Zamknij ustawienia"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Nagłówek */}
        <div className="flex items-center space-x-3 mb-6">
          <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">Personalizacja i Dostępność</h3>
            <p className="text-xs text-slate-400">Dostosuj aplikację do swoich potrzeb i preferencji</p>
          </div>
        </div>

        <div className="space-y-6 text-sm text-slate-200">
          {/* 1. Sposób otrzymywania pomocy (Personalizacja) */}
          <div className="space-y-3">
            <label className="block text-xs font-semibold uppercase tracking-wider text-indigo-400">
              Styl Odpowiedzi AI
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(Object.keys(styleDescriptions) as ResponseStyle[]).map((styleKey) => {
                const isSelected = settings.responseStyle === styleKey;
                const info = styleDescriptions[styleKey];
                return (
                  <button
                    key={styleKey}
                    type="button"
                    onClick={() => onUpdateSettings({ responseStyle: styleKey })}
                    className={`text-left p-3 rounded-2xl border transition-all ${
                      isSelected
                        ? 'bg-indigo-600/30 border-indigo-400 text-white shadow-md'
                        : 'bg-slate-900/50 border-white/10 text-slate-300 hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center space-x-2">
                      <span className="text-base">{info.icon}</span>
                      <span className="font-bold text-xs">{info.title}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 leading-snug">{info.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Dostępność: Rozmiar Czcionki */}
          <div className="space-y-3 pt-2 border-t border-white/10">
            <div className="flex items-center space-x-2">
              <Type className="w-4 h-4 text-indigo-400" />
              <label className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                Rozmiar Czcionki (Ułatwienie dla wzroku)
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Wybór rozmiaru czcionki">
              {[
                { id: 'small' as const, label: 'Mała' },
                { id: 'standard' as const, label: 'Średnia' },
                { id: 'large' as const, label: 'Duża' }
              ].map((opt) => {
                const isSelected =
                  settings.fontSize === opt.id ||
                  (opt.id === 'standard' && (settings.fontSize as any) === 'normal') ||
                  (opt.id === 'large' && (settings.fontSize as any) === 'xlarge');

                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => onUpdateSettings({ fontSize: opt.id })}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-medium text-center transition-all ${
                      isSelected
                        ? 'bg-indigo-600 text-white border-indigo-400 font-bold shadow-sm'
                        : 'bg-slate-900/60 border-white/10 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Dostępność: Wysoki Kontrast & Kontrola Ruchu */}
          <div className="space-y-2 pt-2 border-t border-white/10">
            <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-900/40 border border-white/10">
              <div className="flex items-center space-x-2.5">
                <Eye className="w-4 h-4 text-cyan-400" />
                <div>
                  <p className="text-xs font-semibold text-white">Tryb Wysokiego Kontrastu</p>
                  <p className="text-[11px] text-slate-400">Wyraziste kontury i maksymalny kontrast (WCAG AAA)</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onUpdateSettings({ highContrast: !settings.highContrast })}
                className={`w-12 h-6 rounded-full transition-colors relative p-0.5 cursor-pointer ${
                  settings.highContrast ? 'bg-cyan-500' : 'bg-slate-700'
                }`}
                aria-label="Przełącz wysoki kontrast"
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    settings.highContrast ? 'translate-x-6' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-900/40 border border-white/10">
              <div>
                <p className="text-xs font-semibold text-white">Redukcja ruchu (Reduced Motion)</p>
                <p className="text-[11px] text-slate-400">Ogranicza animacje do minimum</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !settings.reducedMotion;
                  onUpdateSettings({ reducedMotion: next, deletedMotion: next ? false : settings.deletedMotion });
                }}
                className={`w-12 h-6 rounded-full transition-colors relative p-0.5 cursor-pointer ${
                  settings.reducedMotion && !settings.deletedMotion ? 'bg-indigo-600' : 'bg-slate-700'
                }`}
                aria-label="Przełącz redukcję ruchu"
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    settings.reducedMotion && !settings.deletedMotion ? 'translate-x-6' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-900/40 border border-white/10">
              <div>
                <p className="text-xs font-semibold text-white">Wyłącz animacje (Deleted Motion)</p>
                <p className="text-[11px] text-slate-400">Całkowity brak animacji i natychmiastowe wyświetlanie</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !settings.deletedMotion;
                  onUpdateSettings({ deletedMotion: next, reducedMotion: next ? false : settings.reducedMotion });
                }}
                className={`w-12 h-6 rounded-full transition-colors relative p-0.5 cursor-pointer ${
                  settings.deletedMotion ? 'bg-indigo-600' : 'bg-slate-700'
                }`}
                aria-label="Całkowicie wyłącz animacje"
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    settings.deletedMotion ? 'translate-x-6' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* 4. Architektura Backend API (Bezpieczna separacja kluczy) */}
          <div className="space-y-2.5 pt-2 border-t border-white/10">
            <div className="flex items-center space-x-2 text-xs font-semibold text-indigo-400">
              <Server className="w-4 h-4" />
              <span>Architektura Backend API (Bezpieczna separacja kluczy)</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Zgodnie z zasadami bezpieczeństwa, frontend nie przechowuje kluczy modeli AI. Komunikacja odbywa się przez centralną bramę API:
              <br />
              <code className="text-indigo-300 font-mono text-[10px]">USER ➔ FRONTEND ➔ CENTRALNE API ➔ OPENAI (GPT-4o)</code>
            </p>
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-950/80 border border-slate-800 text-xs">
              <span className="text-slate-400">Główny model AI:</span>
              <span className="text-emerald-400 font-semibold flex items-center space-x-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>OpenAI Live (gpt-4o-mini)</span>
              </span>
            </div>
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-white/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-indigo-600/50 hover:bg-indigo-600/70 border border-indigo-400/30 text-white font-medium text-xs shadow-md shadow-indigo-600/25 backdrop-blur-[20px] transition-colors cursor-pointer"
          >
            Gotowe
          </button>
        </div>
      </div>
    </div>
  );
};
