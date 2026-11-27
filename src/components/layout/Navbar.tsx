import React from 'react';
import { ModuleType, AccessibilitySettings, ResponseStyle } from '../../types';
import { KerykioLogo } from '../common/KerykioLogo';
import {
  BrainCircuit,
  MessageSquare,
  HelpCircle,
  Wrench,
  GraduationCap,
  LayoutDashboard,
  Sliders,
  Sparkles
} from 'lucide-react';

interface NavbarProps {
  currentModule: ModuleType;
  onSelectModule: (module: ModuleType) => void;
  onOpenSettings: () => void;
  settings: AccessibilitySettings;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentModule,
  onSelectModule,
  onOpenSettings,
  settings
}) => {
  const navItems: Array<{ id: ModuleType; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Pulpit', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'chat', label: 'Rozmowa', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'help', label: 'Pomoc', icon: <HelpCircle className="w-4 h-4" /> },
    { id: 'support', label: 'Tech Support', icon: <Wrench className="w-4 h-4" /> },
    { id: 'learning', label: 'Nauka', icon: <GraduationCap className="w-4 h-4" /> },
  ];

  const styleLabels: Record<ResponseStyle, string> = {
    auto: '✨ Auto',
    prosto: '🌱 Prosto',
    standardowo: '⚖️ Standardowo',
    szczegolowo: '🔬 Szczegółowo',
    nauka: '🎓 Nauka'
  };

  return (
    <header className="sticky top-0 z-40 liquid-glass border-b border-white/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 sm:h-20">
          {/* Logo i branding Kerykio Learn */}
          <div
            onClick={() => onSelectModule('dashboard')}
            className="flex items-center space-x-3 cursor-pointer group"
          >
            <KerykioLogo size={36} showText badge="UwB 2026" />
          </div>

          {/* Menu nawigacji desktop */}
          <nav className="hidden md:flex items-center space-x-1.5" aria-label="Nawigacja główna">
            {navItems.map((item) => {
              const isActive = currentModule === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectModule(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  data-active={isActive}
                  className={`flex items-center space-x-2 px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer active:scale-95 ${
                    isActive
                      ? 'bg-indigo-600/35 text-white border border-indigo-400/40 shadow-sm backdrop-blur-xl'
                      : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Styl odpowiedzi & Przycisk Ustawień / Dostępności */}
          <div className="flex items-center space-x-2.5">
            <button
              onClick={onOpenSettings}
              className="flex items-center space-x-2 px-3.5 py-1.5 rounded-full bg-slate-900/50 hover:bg-slate-800/70 border border-white/15 text-xs font-medium text-slate-300 hover:text-white backdrop-blur-[24px] shadow-sm transition-all cursor-pointer active:scale-95"
              title="Personalizacja i Dostępność (Kliknij, aby zmienić styl)"
            >
              <span>{styleLabels[settings.responseStyle]}</span>
            </button>

            <button
              onClick={onOpenSettings}
              className="p-2.5 rounded-full bg-slate-900/50 hover:bg-slate-800/70 border border-white/15 text-slate-300 hover:text-white backdrop-blur-[24px] shadow-sm transition-all cursor-pointer active:scale-95 flex items-center justify-center"
              title="Ustawienia dostępności i profilu"
              aria-label="Ustawienia dostępności"
            >
              <Sliders className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobilna belka nawigacji na dole nagłówka */}
        <div className="md:hidden flex overflow-x-auto py-2.5 space-x-1.5 border-t border-white/5 no-scrollbar">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => onSelectModule(item.id)}
              aria-current={currentModule === item.id ? 'page' : undefined}
              data-active={currentModule === item.id}
              className={`flex-shrink-0 flex items-center space-x-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer active:scale-95 ${
                currentModule === item.id
                  ? 'bg-indigo-600/35 text-white border border-indigo-400/40 shadow-sm backdrop-blur-xl'
                  : 'text-slate-400 hover:text-white bg-slate-900/40 border border-white/5'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>
    </header>
  );
};
