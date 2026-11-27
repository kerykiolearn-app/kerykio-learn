import React, { useState } from 'react';
import { UserProgress, TrophyItem } from '../../types';
import { triggerSuccessConfetti } from '../../utils/confetti';
import { SidebarMenuButton } from '../common/SidebarMenuButton';
import {
  Trophy,
  Award,
  Flame,
  CheckCircle2,
  Lock,
  Sparkles,
  Zap,
  Menu,
  GraduationCap,
  ShieldCheck,
  Star
} from 'lucide-react';

interface TrophyRoadViewProps {
  progress: UserProgress;
  onAddXP: (amount: number) => void;
  onOpenSidebar: () => void;
  isSidebarOpen: boolean;
  isMobile: boolean;
}

const INITIAL_TROPHIES: TrophyItem[] = [
  {
    id: 'tr-1',
    title: 'Pierwszy Krok',
    description: 'Rozpocznij korzystanie z Kerykio Learn i zadaj pierwsze pytanie.',
    category: 'learning',
    requiredLevel: 1,
    requiredXp: 15,
    isUnlocked: true,
    isClaimed: false,
    rewardXp: 20,
    iconName: 'zap'
  },
  {
    id: 'tr-2',
    title: 'Sokratejski Odkrywca',
    description: 'Weź udział w dialogu z Tutorem AI i odpowiedz na pytanie naprowadzające.',
    category: 'tutor',
    requiredLevel: 1,
    requiredXp: 35,
    isUnlocked: true,
    isClaimed: false,
    rewardXp: 30,
    iconName: 'sparkles'
  },
  {
    id: 'tr-3',
    title: 'Żelazna Passa',
    description: 'Utrzymaj aktywną passę nauki przez co najmniej 2 dni.',
    category: 'streak',
    requiredLevel: 2,
    requiredXp: 80,
    isUnlocked: false,
    isClaimed: false,
    rewardXp: 50,
    iconName: 'flame'
  },
  {
    id: 'tr-4',
    title: 'Cyfrowy Detektyw',
    description: 'Przeanalizuj problem techniczny w module Tech Support.',
    category: 'tech',
    requiredLevel: 2,
    requiredXp: 120,
    isUnlocked: false,
    isClaimed: false,
    rewardXp: 40,
    iconName: 'shield'
  },
  {
    id: 'tr-5',
    title: 'Prymus Nauki',
    description: 'Wygeneruj i rozwiąż interaktywny zestaw fiszek w module Nauka.',
    category: 'learning',
    requiredLevel: 3,
    requiredXp: 200,
    isUnlocked: false,
    isClaimed: false,
    rewardXp: 60,
    iconName: 'graduation'
  },
  {
    id: 'tr-6',
    title: 'Mistrz Wiedzy',
    description: 'Zdobądź 100% punktów w quizie sprawdzającym.',
    category: 'quiz',
    requiredLevel: 4,
    requiredXp: 350,
    isUnlocked: false,
    isClaimed: false,
    rewardXp: 80,
    iconName: 'star'
  },
  {
    id: 'tr-7',
    title: 'Ekspert Kerykio Learn',
    description: 'Osiągnij 500 XP i opanuj zaawansowane pojęcia techniczne.',
    category: 'mastery',
    requiredLevel: 5,
    requiredXp: 500,
    isUnlocked: false,
    isClaimed: false,
    rewardXp: 150,
    iconName: 'trophy'
  }
];

export const TrophyRoadView: React.FC<TrophyRoadViewProps> = ({
  progress,
  onAddXP,
  onOpenSidebar,
  isSidebarOpen,
  isMobile
}) => {
  const [trophies, setTrophies] = useState<TrophyItem[]>(() => {
    if (typeof window !== 'undefined') {
      const saved = (localStorage.getItem('kerykio_learn_trophies_v1') || localStorage.getItem('kerykio_learn_trophies_v1'));
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch {}
      }
    }
    return INITIAL_TROPHIES;
  });

  const saveTrophies = (updated: TrophyItem[]) => {
    setTrophies(updated);
    if (typeof window !== 'undefined') {
      localStorage.setItem('kerykio_learn_trophies_v1', JSON.stringify(updated));
    }
  };

  const handleClaim = (trophy: TrophyItem) => {
    if (trophy.isClaimed || progress.xp < trophy.requiredXp) return;

    triggerSuccessConfetti();
    onAddXP(trophy.rewardXp);

    const updated = trophies.map((t) =>
      t.id === trophy.id ? { ...t, isClaimed: true } : t
    );
    saveTrophies(updated);
  };

  const nextLevelXp = progress.level * 100;
  const currentLevelProgress = progress.xp % 100;

  const renderIcon = (iconName: string) => {
    switch (iconName) {
      case 'flame':
        return <Flame className="w-5 h-5 text-amber-400" />;
      case 'sparkles':
        return <Sparkles className="w-5 h-5 text-purple-400" />;
      case 'shield':
        return <ShieldCheck className="w-5 h-5 text-cyan-400" />;
      case 'graduation':
        return <GraduationCap className="w-5 h-5 text-indigo-400" />;
      case 'star':
        return <Star className="w-5 h-5 text-yellow-400" />;
      case 'trophy':
        return <Trophy className="w-5 h-5 text-amber-400" />;
      case 'zap':
      default:
        return <Zap className="w-5 h-5 text-emerald-400" />;
    }
  };

  return (
    <div className="flex-1 flex flex-col h-screen max-h-screen relative overflow-hidden bg-transparent">
      {/* Pasek nagłówka */}
      <header className="h-14 sm:h-16 px-4 flex items-center justify-between border-b border-subtle liquid-glass flex-shrink-0 z-20">
        <div className="flex items-center space-x-2">
          {(!isSidebarOpen || isMobile) && onOpenSidebar && (
            <SidebarMenuButton onClick={onOpenSidebar} />
          )}
          <span className="font-semibold text-sm sm:text-base text-white tracking-tight flex items-center space-x-2">
            <Trophy className="w-4 h-4 text-amber-400" />
            <span>Aleja Trofeów</span>
          </span>
        </div>
      </header>

      {/* Główna zawartość */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-3xl mx-auto space-y-6 pb-16">
          {/* Karta Postępu Poziomu */}
          <section className="liquid-glass rounded-3xl p-6 border border-subtle relative overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-400">
                  Twoja Ścieżka Rozwoju
                </span>
                <h2 className="text-2xl font-black text-white tracking-tight mt-0.5">
                  Poziom {progress.level}
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Zdobywaj punkty XP za pytania, dialogi z Tutorem i testy wiedzy.
                </p>
              </div>

              <div className="flex items-center space-x-4">
                <div className="text-right">
                  <span className="text-xs text-slate-400">Łącznie punktów</span>
                  <p className="text-xl font-bold text-indigo-400">{progress.xp} XP</p>
                </div>
                <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
                  <Trophy className="w-6 h-6" />
                </div>
              </div>
            </div>

            {/* Pasek postępu do kolejnego poziomu */}
            <div className="mt-5 space-y-2">
              <div className="flex justify-between text-xs text-slate-400">
                <span>Postęp poziomu {progress.level}</span>
                <span>{currentLevelProgress} / 100 XP (do poziomu {progress.level + 1})</span>
              </div>
              <div className="h-2.5 w-full bg-slate-900/50 rounded-full overflow-hidden border border-subtle backdrop-blur-[20px]">
                <div
                  className="h-full bg-indigo-500 rounded-full transition-all duration-500 shadow-sm shadow-indigo-500/50"
                  style={{ width: `${Math.min(currentLevelProgress, 100)}%` }}
                />
              </div>
            </div>
          </section>

          {/* Lista Trofeów i Kamieni Milowych */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-white px-1">Osiągnięcia i Nagrody</h3>

            <div className="space-y-3">
              {trophies.map((trophy, idx) => {
                const canClaim = progress.xp >= trophy.requiredXp && !trophy.isClaimed;
                const isLocked = progress.xp < trophy.requiredXp;

                return (
                  <div
                    key={trophy.id}
                    className={`p-4 sm:p-5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                      trophy.isClaimed
                        ? 'liquid-glass border-subtle opacity-75'
                        : canClaim
                        ? 'bg-amber-500/10 border-amber-400/50 shadow-md'
                        : 'liquid-glass-card border-subtle'
                    }`}
                  >
                    <div className="flex items-start space-x-3.5">
                      <div
                        className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 ${
                          trophy.isClaimed
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : isLocked
                            ? 'bg-slate-800 text-slate-500'
                            : 'bg-amber-500/20 text-amber-400'
                        }`}
                      >
                        {isLocked ? <Lock className="w-5 h-5" /> : renderIcon(trophy.iconName)}
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center space-x-2">
                          <h4 className="text-sm font-bold text-white">{trophy.title}</h4>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-slate-300 font-mono">
                            +{trophy.rewardXp} XP
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          {trophy.description}
                        </p>
                        <span className="text-[10px] text-slate-500 block">
                          Wymagane: {trophy.requiredXp} XP (Poz. {trophy.requiredLevel})
                        </span>
                      </div>
                    </div>

                    <div className="self-end sm:self-center">
                      {trophy.isClaimed ? (
                        <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-400 text-xs font-semibold">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Odebrano</span>
                        </div>
                      ) : canClaim ? (
                        <button
                          type="button"
                          onClick={() => handleClaim(trophy)}
                          className="flex items-center space-x-1.5 px-4 py-2 bg-indigo-600/50 hover:bg-indigo-600/70 text-white font-bold rounded-xl text-xs border border-indigo-400/40 backdrop-blur-[20px] shadow-lg shadow-indigo-950/40 transition-colors animate-pulse cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Odbierz nagrodę!</span>
                        </button>
                      ) : (
                        <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-white/5 text-slate-500 text-xs">
                          <Lock className="w-3.5 h-3.5" />
                          <span>Zablokowane</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
