import React from 'react';
import { Award, GraduationCap, Cpu, ShieldCheck } from 'lucide-react';

export const Footer: React.FC = () => {
  return (
    <footer className="mt-auto border-t border-slate-800 bg-slate-950/70 text-slate-400 py-8 px-4 text-xs">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center space-x-3 text-center md:text-left">
          <div className="w-8 h-8 rounded-lg bg-indigo-950 border border-indigo-800/50 flex items-center justify-center text-indigo-400">
            <GraduationCap className="w-4 h-4" />
          </div>
          <div>
            <p className="font-semibold text-slate-200">
              Projekt przygotowany na konkurs „Sztuczna inteligencja wśród nas”
            </p>
            <p className="text-slate-500">
              Wydział Informatyki Uniwersytetu w Białymstoku (UwB) • PTI Oddział Białostocki
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-4 text-slate-400">
          <div className="flex items-center space-x-1.5 bg-slate-900/60 px-2.5 py-1 rounded border border-slate-800">
            <Cpu className="w-3.5 h-3.5 text-indigo-400" />
            <span>Dual AI: Heuristic + Gemini</span>
          </div>
          <div className="flex items-center space-x-1.5 bg-slate-900/60 px-2.5 py-1 rounded border border-slate-800">
            <Award className="w-3.5 h-3.5 text-purple-400" />
            <span>Socratic Pedagogy Engine</span>
          </div>
          <div className="flex items-center space-x-1.5 bg-slate-900/60 px-2.5 py-1 rounded border border-slate-800">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>100% Offline Compatible</span>
          </div>
        </div>
      </div>
    </footer>
  );
};
