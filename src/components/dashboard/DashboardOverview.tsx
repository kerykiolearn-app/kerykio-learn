import React, { useState } from 'react';
import { ModuleType, AccessibilitySettings, RecentActivity } from '../../types';
import {
  MessageSquare,
  HelpCircle,
  Wrench,
  GraduationCap,
  ArrowRight,
  Sparkles,
  Send,
  Clock,
  Smartphone,
  AlertTriangle,
  BookOpen,
  Mic,
  Sliders,
  CheckCircle2
} from 'lucide-react';

interface DashboardOverviewProps {
  onSelectModule: (module: ModuleType) => void;
  onStartChatWithPrompt: (prompt: string) => void;
  onOpenSettings: () => void;
  settings: AccessibilitySettings;
  recentActivities: RecentActivity[];
  onSelectActivity: (activity: RecentActivity) => void;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  onSelectModule,
  onStartChatWithPrompt,
  onOpenSettings,
  settings,
  recentActivities,
  onSelectActivity
}) => {
  const [quickInput, setQuickInput] = useState('');

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickInput.trim()) return;
    onStartChatWithPrompt(quickInput.trim());
  };

  const quickSuggestions = [
    { label: 'Wyjaśnij mi coś', prompt: 'Chcę, abyś wyjaśnił mi ciekawe zagadnienie w prosty sposób.' },
    { label: 'Pomóż mi z problemem', prompt: 'Potrzebuję pomocy krok po kroku w wykonaniu czynności na telefonie lub komputerze.' },
    { label: 'Nie rozumiem tego tematu', prompt: 'Uczę się trudnego zagadnienia i nie rozumiem jego istoty. Pomóż mi to opanować.' },
    { label: 'Pomóż mi z komputerem', prompt: 'Mój komputer zachowuje się dziwnie lub pokazuje błąd. Pomóż mi to zdiagnozować.' },
  ];

  return (
    <div className="space-y-8 animate-fadeIn max-w-5xl mx-auto">
      {/* 1. Hero & Duży Centralny CTA do Rozmowy */}
      <div className="relative rounded-3xl liquid-glass p-6 sm:p-10 border border-white/10 text-center overflow-hidden">
        {/* Subtelne światło w tle */}
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-96 h-96 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-2xl mx-auto space-y-4">
          <div className="inline-flex items-center space-x-2 px-3.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Uniwersalny Asystent Edukacyjny & Pomocowy</span>
          </div>

          <h1 className="text-3xl sm:text-4xl md:text-5xl font-black text-white tracking-tight leading-tight">
            Cześć! W czym mogę Ci dzisiaj <span className="text-indigo-400">pomóc</span>?
          </h1>

          <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl mx-auto">
            Porozmawiaj ze mną naturalnie, skorzystaj z instrukcji krok po kroku, zdiagnozuj problem techniczny lub naucz się dowolnego tematu.
          </p>

          {/* Centralne pole szybkiego startu rozmowy */}
          <form
            onSubmit={handleQuickSubmit}
            className="pt-2 flex items-center max-w-xl mx-auto relative"
          >
            <div className="relative w-full">
              <input
                type="text"
                value={quickInput}
                onChange={(e) => setQuickInput(e.target.value)}
                placeholder="Wpisz pytanie, opisz problem lub po prostu napisz 'Cześć'..."
                className="w-full bg-slate-900/50 backdrop-blur-[20px] border border-white/10 rounded-2xl py-4 pl-5 pr-28 text-sm sm:text-base text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 shadow-xl transition-all"
              />
              <button
                type="submit"
                disabled={!quickInput.trim()}
                className="absolute right-2 top-2 bottom-2 px-4 rounded-xl bg-indigo-600/50 hover:bg-indigo-600/70 border border-indigo-400/30 disabled:opacity-40 text-white font-medium text-xs sm:text-sm flex items-center space-x-1.5 shadow-md shadow-indigo-600/25 backdrop-blur-[20px] transition-colors cursor-pointer"
                aria-label="Wyślij wiadomość do AI"
              >
                <span>Zapytaj</span>
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>

          {/* Sugestie pytań (Puste sugestie z wytycznych) */}
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
            {quickSuggestions.map((item, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onStartChatWithPrompt(item.prompt)}
                className="px-3.5 py-1.5 rounded-full liquid-glass-button text-xs text-slate-300 hover:text-white transition-all flex items-center space-x-1.5"
              >
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 2. Dostęp do 3 Głównych Modułów */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-white">Główne Tryby Wsparcia</h2>
          <span className="text-xs text-slate-400">Wybierz narzędzie dopasowane do Twojej sytuacji</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
          {/* Moduł POMOC */}
          <div
            onClick={() => onSelectModule('help')}
            className="group cursor-pointer rounded-3xl liquid-glass-card p-6 border border-white/10 hover:border-indigo-400/40 transition-colors duration-300 flex flex-col justify-between"
          >
            <div>
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 mb-4 group-hover:scale-105 transition-transform">
                <HelpCircle className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white group-hover:text-indigo-300 transition-colors">
                Pomoc Krok po Kroku
              </h3>
              <p className="text-xs text-indigo-300/90 font-medium mt-1">
                Prowadzenie przez telefon i komputer
              </p>
              <p className="text-xs text-slate-400 mt-2.5 leading-relaxed">
                Nie wiesz, jak połączyć Wi-Fi lub skopiować zdjęcia? Asystent podaje pojedyncze, proste kroki i reaguje, gdy utkniesz.
              </p>
            </div>

            <div className="mt-5 pt-3 border-t border-white/10 flex items-center justify-between text-xs font-semibold text-slate-300 group-hover:text-white">
              <span>Otwórz przewodnik</span>
              <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" />
            </div>
          </div>

          {/* Moduł TECH SUPPORT */}
          <div
            onClick={() => onSelectModule('support')}
            className="group cursor-pointer rounded-3xl liquid-glass-card p-6 border border-white/10 hover:border-cyan-400/40 transition-colors duration-300 flex flex-col justify-between"
          >
            <div>
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400 mb-4 group-hover:scale-105 transition-transform">
                <Wrench className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white group-hover:text-cyan-300 transition-colors">
                Tech Support
              </h3>
              <p className="text-xs text-cyan-300/90 font-medium mt-1">
                Diagnoza problemów technicznych
              </p>
              <p className="text-xs text-slate-400 mt-2.5 leading-relaxed">
                Komputer pokazuje błąd lub nie działa poprawnie? Poznaj prawdopodobne przyczyny, bezpieczne kroki i sposoby uniknięcia awarii.
              </p>
            </div>

            <div className="mt-5 pt-3 border-t border-white/10 flex items-center justify-between text-xs font-semibold text-slate-300 group-hover:text-white">
              <span>Rozpocznij diagnozę</span>
              <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" />
            </div>
          </div>

          {/* Moduł NAUKA */}
          <div
            onClick={() => onSelectModule('learning')}
            className="group cursor-pointer rounded-3xl liquid-glass-card p-6 border border-white/10 hover:border-purple-400/40 transition-colors duration-300 flex flex-col justify-between"
          >
            <div>
              <div className="w-12 h-12 rounded-2xl bg-purple-500/20 border border-purple-500/30 flex items-center justify-center text-purple-400 mb-4 group-hover:scale-105 transition-transform">
                <GraduationCap className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white group-hover:text-purple-300 transition-colors">
                Nauka & Zrozumienie
              </h3>
              <p className="text-xs text-purple-300/90 font-medium mt-1">
                Edukacja i metoda sokratejska
              </p>
              <p className="text-xs text-slate-400 mt-2.5 leading-relaxed">
                Zrozum dowolne pojęcie szkolne lub akademickie dzięki prostym metaforom, interaktywnemu grafowi pojęć i ćwiczeniom sprawdzającym.
              </p>
            </div>

            <div className="mt-5 pt-3 border-t border-white/10 flex items-center justify-between text-xs font-semibold text-slate-300 group-hover:text-white">
              <span>Przejdź do nauki</span>
              <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </div>
      </div>

      {/* 3. Scenariusze Demonstracyjne dla Komisji Konkursowej UwB */}
      <div className="rounded-3xl liquid-glass p-6 border border-indigo-500/25 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Scenariusze demonstracyjne dla Jury UwB
            </h3>
          </div>
          <span className="text-[11px] text-slate-400">
            Szybka weryfikacja kluczowych zastosowań konkursowych
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <button
            onClick={() => onSelectModule('help')}
            className="p-3.5 rounded-2xl bg-slate-900/60 hover:bg-slate-800/80 border border-white/10 text-left transition-all space-y-1"
          >
            <div className="flex items-center space-x-2 text-indigo-300 font-semibold">
              <Smartphone className="w-4 h-4 text-indigo-400" />
              <span>Scenariusz 1: Telefon</span>
            </div>
            <p className="text-slate-400 text-[11px]">
              Użytkownik nie wie, jak połączyć telefon z siecią Wi-Fi (Prowadzenie krok po kroku).
            </p>
          </button>

          <button
            onClick={() => onSelectModule('support')}
            className="p-3.5 rounded-2xl bg-slate-900/60 hover:bg-slate-800/80 border border-white/10 text-left transition-all space-y-1"
          >
            <div className="flex items-center space-x-2 text-cyan-300 font-semibold">
              <AlertTriangle className="w-4 h-4 text-cyan-400" />
              <span>Scenariusz 2: Błąd PC</span>
            </div>
            <p className="text-slate-400 text-[11px]">
              Komunikat błędu DNS lub brak uprawnień do pliku (Bezpieczna diagnoza techniczna).
            </p>
          </button>

          <button
            onClick={() => onSelectModule('learning')}
            className="p-3.5 rounded-2xl bg-slate-900/60 hover:bg-slate-800/80 border border-white/10 text-left transition-all space-y-1"
          >
            <div className="flex items-center space-x-2 text-purple-300 font-semibold">
              <BookOpen className="w-4 h-4 text-purple-400" />
              <span>Scenariusz 3: Edukacja</span>
            </div>
            <p className="text-slate-400 text-[11px]">
              Uczeń nie rozumie algorytmu Dijkstry lub działania AI (Interaktywne wyjaśnienie i ćwiczenia).
            </p>
          </button>
        </div>
      </div>

      {/* 4. Ostatnie Aktywności / Historia */}
      {recentActivities.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center space-x-2 text-xs font-semibold text-slate-400">
            <Clock className="w-3.5 h-3.5" />
            <span>Ostatnie Aktywności i Rozmowy</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {recentActivities.map((act) => (
              <div
                key={act.id}
                onClick={() => onSelectActivity(act)}
                className="p-3.5 rounded-2xl liquid-glass-card border border-white/10 hover:border-white/20 cursor-pointer flex items-center justify-between text-xs transition-all"
              >
                <div className="space-y-0.5 truncate pr-2">
                  <p className="font-semibold text-white truncate">{act.title}</p>
                  <p className="text-[11px] text-slate-400 truncate">{act.preview}</p>
                </div>
                <span className="text-[10px] text-slate-500 whitespace-nowrap">{act.timestamp}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
