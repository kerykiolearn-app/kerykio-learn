import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  CheckCircle2,
  TrendingUp,
  Target,
  AlertCircle,
  BookOpen,
  BarChart2,
  Layers,
  Award
} from 'lucide-react';

export type SectionLoadingType =
  | 'fiszki'
  | 'quizy'
  | 'postepy'
  | 'bledy'
  | 'cele'
  | 'statystyki'
  | 'nauka';

interface SectionLoadingScreenProps {
  type: SectionLoadingType;
  durationMs?: number;
  onComplete?: () => void;
  customTitle?: string;
  customSubtitle?: string;
}

interface SectionThemeConfig {
  title: string;
  subtitle: string;
  gradient: string;
  barColor: string;
  badgeBg: string;
  accentHex: string;
}

const SECTION_CONFIGS: Record<SectionLoadingType, SectionThemeConfig> = {
  fiszki: {
    title: 'Ładowanie talii fiszek...',
    subtitle: 'Układanie kart i planowanie powtórek SM-2',
    gradient: 'from-purple-500 via-indigo-500 to-cyan-400',
    barColor: 'bg-gradient-to-r from-purple-500 via-indigo-400 to-cyan-400',
    badgeBg: 'bg-purple-500/15 border-purple-400/30 text-purple-200',
    accentHex: '#a855f7'
  },
  quizy: {
    title: 'Inicjalizacja bazy quizów...',
    subtitle: 'Wczytywanie pytań i poziomów trudności',
    gradient: 'from-cyan-500 via-blue-500 to-indigo-400',
    barColor: 'bg-gradient-to-r from-cyan-500 via-blue-400 to-indigo-400',
    badgeBg: 'bg-cyan-500/15 border-cyan-400/30 text-cyan-200',
    accentHex: '#06b6d4'
  },
  postepy: {
    title: 'Analizowanie postępów nauki...',
    subtitle: 'Obliczanie dynamiki i kamieni milowych',
    gradient: 'from-emerald-500 via-teal-500 to-cyan-400',
    barColor: 'bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-400',
    badgeBg: 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200',
    accentHex: '#10b981'
  },
  bledy: {
    title: 'Diagnozowanie rejestru błędów...',
    subtitle: 'Wykrywanie trudnych pojęć i kolejki powtórek',
    gradient: 'from-amber-500 via-rose-500 to-purple-400',
    barColor: 'bg-gradient-to-r from-amber-500 via-rose-400 to-purple-400',
    badgeBg: 'bg-amber-500/15 border-amber-400/30 text-amber-200',
    accentHex: '#f59e0b'
  },
  cele: {
    title: 'Kalibrowanie celów edukacyjnych...',
    subtitle: 'Ustalanie trajektorii i terminów egzaminów',
    gradient: 'from-purple-500 via-pink-500 to-amber-400',
    barColor: 'bg-gradient-to-r from-purple-500 via-pink-400 to-amber-400',
    badgeBg: 'bg-purple-500/15 border-purple-400/30 text-purple-200',
    accentHex: '#d946ef'
  },
  statystyki: {
    title: 'Przetwarzanie statystyk i nawyków...',
    subtitle: 'Kalkulowanie wykresów trendu i czasu nauki',
    gradient: 'from-cyan-400 via-indigo-500 to-blue-400',
    barColor: 'bg-gradient-to-r from-cyan-400 via-indigo-400 to-blue-400',
    badgeBg: 'bg-cyan-500/15 border-cyan-400/30 text-cyan-200',
    accentHex: '#38bdf8'
  },
  nauka: {
    title: 'Ładowanie planu nauki...',
    subtitle: 'Organizowanie etapów i materiałów dydaktycznych',
    gradient: 'from-indigo-500 via-purple-500 to-blue-400',
    barColor: 'bg-gradient-to-r from-indigo-500 via-purple-400 to-blue-400',
    badgeBg: 'bg-indigo-500/15 border-indigo-400/30 text-indigo-200',
    accentHex: '#6366f1'
  }
};

export const SectionLoadingScreen: React.FC<SectionLoadingScreenProps> = ({
  type,
  durationMs = 950,
  onComplete,
  customTitle,
  customSubtitle
}) => {
  const [progress, setProgress] = useState(0);
  const config = SECTION_CONFIGS[type] || SECTION_CONFIGS.fiszki;

  const onCompleteRef = React.useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    let animationFrameId: number;
    let finished = false;
    let pauseTimer: ReturnType<typeof setTimeout> | null = null;
    const startTime = performance.now();

    const finish = () => {
      if (finished) return;
      finished = true;
      setProgress(100);

      // Czytelna pauza (200ms) przy 100%, po czym powiadamiamy rodzica
      pauseTimer = setTimeout(() => {
        onCompleteRef.current?.();
      }, 200);
    };

    const update = (now: number) => {
      if (finished) return;
      const elapsed = now - startTime;
      const rawRatio = Math.min(1, elapsed / durationMs);

      // Płynna nieliniowa krzywa postępu Apple easeOutCubic dochodząca płynnie do 100%
      const easedProgress = Math.min(100, Math.round((1 - Math.pow(1 - rawRatio, 2.6)) * 100));
      setProgress(easedProgress);

      if (rawRatio < 1) {
        animationFrameId = requestAnimationFrame(update);
      } else {
        finish();
      }
    };

    animationFrameId = requestAnimationFrame(update);

    // Gwarantowany awaryjny timeout w razie opóźnienia requestAnimationFrame
    const safetyTimer = setTimeout(() => {
      finish();
    }, durationMs + 300);

    return () => {
      cancelAnimationFrame(animationFrameId);
      clearTimeout(safetyTimer);
      if (pauseTimer) clearTimeout(pauseTimer);
    };
  }, [durationMs]);

  return (
    <motion.div
      key="section-loader"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 0.99 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      style={{ willChange: 'opacity, transform' }}
      className="absolute inset-0 z-40 flex flex-col items-center justify-center p-6 rounded-3xl overflow-hidden backdrop-blur-2xl bg-slate-950/92 border border-white/10 shadow-[inset_0_1px_1px_rgba(255,255,255,0.2),0_24px_64px_rgba(0,0,0,0.85)]"
      aria-live="polite"
      aria-label={customTitle || config.title}
    >
          {/* Głęboki ambientny blask w rogach */}
          <div
            className="absolute w-96 h-96 rounded-full blur-[100px] opacity-25 pointer-events-none -top-20 -left-20"
            style={{ backgroundColor: config.accentHex }}
          />
          <div
            className="absolute w-96 h-96 rounded-full blur-[100px] opacity-20 pointer-events-none -bottom-20 -right-20"
            style={{ backgroundColor: config.accentHex }}
          />

          {/* Dedykowana luksusowa mikro-animacja dla wybranej sekcji */}
          <div className="relative mb-6 flex items-center justify-center w-40 h-28">
            {type === 'fiszki' && (
              <div className="relative w-36 h-28 flex items-center justify-center">
                {/* 3 spadające i układające się w stos karty 3D z głębią i sprężystym osiadaniem */}
                <motion.div
                  initial={{ y: -80, rotate: -26, opacity: 0, scale: 0.7 }}
                  animate={{ y: 14, rotate: -10, opacity: 0.5, scale: 0.9 }}
                  transition={{ duration: 0.5, delay: 0.06, ease: [0.34, 1.35, 0.64, 1] }}
                  className="absolute w-24 h-16 rounded-2xl bg-purple-950/60 border border-purple-500/30 backdrop-blur-md shadow-lg"
                />
                <motion.div
                  initial={{ y: -100, rotate: 24, opacity: 0, scale: 0.75 }}
                  animate={{ y: 7, rotate: 8, opacity: 0.75, scale: 0.95 }}
                  transition={{ duration: 0.55, delay: 0.18, ease: [0.34, 1.35, 0.64, 1] }}
                  className="absolute w-24 h-16 rounded-2xl bg-indigo-950/70 border border-indigo-400/40 backdrop-blur-md shadow-xl"
                />
                <motion.div
                  initial={{ y: -120, rotate: -4, opacity: 0, scale: 0.8 }}
                  animate={{ y: 0, rotate: 0, opacity: 1, scale: 1 }}
                  transition={{ duration: 0.62, delay: 0.3, ease: [0.34, 1.35, 0.64, 1] }}
                  className="absolute w-24 h-16 rounded-2xl liquid-glass-card border border-purple-300/60 bg-gradient-to-br from-purple-500/30 via-indigo-600/40 to-slate-900/80 backdrop-blur-xl shadow-2xl flex items-center justify-center overflow-hidden"
                >
                  <Layers className="w-7 h-7 text-purple-200 animate-pulse drop-shadow-[0_0_8px_rgba(168,85,247,0.7)]" />
                  {/* Przesuwający się refleks światła po tafli */}
                  <div className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none">
                    <motion.div
                      animate={{ x: ['-140%', '240%'] }}
                      transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut', delay: 0.2 }}
                      className="w-1/2 h-full bg-gradient-to-r from-transparent via-white/30 to-transparent skew-x-12"
                    />
                  </div>
                </motion.div>
              </div>
            )}

            {type === 'quizy' && (
              <div className="relative w-36 h-28 flex items-center justify-center">
                {/* Szklana karta quizowa z dynamicznym wyborem i checkmarkiem */}
                <motion.div
                  initial={{ scale: 0.75, opacity: 0, y: 16 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, ease: [0.34, 1.4, 0.64, 1] }}
                  className="w-28 h-20 rounded-2xl liquid-glass-card border border-cyan-400/50 bg-gradient-to-br from-cyan-950/50 to-slate-900/80 backdrop-blur-xl shadow-2xl p-2.5 flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-1.5">
                      <span className="w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_6px_#06b6d4]" />
                      <span className="w-8 h-1.5 rounded-full bg-white/20" />
                    </div>
                    <Sparkles className="w-3.5 h-3.5 text-cyan-300 animate-spin" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="w-full h-1.5 rounded-full bg-white/10" />
                    <motion.div
                      initial={{ width: '0%' }}
                      animate={{ width: '88%' }}
                      transition={{ duration: 0.5, delay: 0.22, ease: 'easeInOut' }}
                      className="h-1.5 rounded-full bg-gradient-to-r from-cyan-400 to-indigo-400 shadow-[0_0_10px_rgba(6,182,212,0.8)]"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-mono text-cyan-300/80 font-semibold tracking-wider">ODP: A</span>
                    <motion.div
                      initial={{ scale: 0, rotate: -45 }}
                      animate={{ scale: 1, rotate: 0 }}
                      transition={{ duration: 0.35, delay: 0.52, type: 'spring', damping: 12 }}
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 drop-shadow-[0_0_6px_rgba(52,211,153,0.8)]" />
                    </motion.div>
                  </div>
                </motion.div>
              </div>
            )}

            {type === 'statystyki' && (
              <div className="relative w-44 h-28 flex items-center justify-center">
                {/* Elegancki wykres kreskowy w stylu Apple Health / Stocks / Fitness */}
                <div className="relative w-36 h-20 rounded-2xl liquid-glass-card border border-cyan-400/40 bg-gradient-to-br from-cyan-950/40 to-slate-900/80 p-2 flex flex-col justify-between overflow-hidden shadow-2xl">
                  <svg className="w-full h-full overflow-visible" viewBox="0 0 130 65" fill="none">
                    <defs>
                      <linearGradient id="statGradLg" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
                        <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>
                    {/* Poziome kreskowe linie pomocnicze (kreskowy luxury grid) */}
                    <line x1="5" y1="18" x2="125" y2="18" stroke="rgba(255,255,255,0.1)" strokeDasharray="3 3" />
                    <line x1="5" y1="36" x2="125" y2="36" stroke="rgba(255,255,255,0.1)" strokeDasharray="3 3" />
                    <line x1="5" y1="54" x2="125" y2="54" stroke="rgba(255,255,255,0.1)" strokeDasharray="3 3" />

                    {/* Gradientowy obszar pod wykresem */}
                    <motion.path
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.45, delay: 0.1 }}
                      d="M 5 54 Q 25 18, 45 40 T 85 14 T 125 24 L 125 58 L 5 58 Z"
                      fill="url(#statGradLg)"
                    />

                    {/* Falująca linia wykresu rosnąco-opadająca */}
                    <motion.path
                      initial={{ pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.65, delay: 0.06, ease: 'easeInOut' }}
                      d="M 5 54 Q 25 18, 45 40 T 85 14 T 125 24"
                      stroke="#38bdf8"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      className="drop-shadow-[0_0_8px_rgba(56,189,248,0.9)]"
                    />

                    {/* Pulsujące punkty danych na szczytach */}
                    <motion.circle
                      cx="25"
                      cy="24"
                      r="3.5"
                      fill="#ffffff"
                      initial={{ scale: 0 }}
                      animate={{ scale: [0, 1.3, 1] }}
                      transition={{ duration: 0.4, delay: 0.3 }}
                      className="drop-shadow-[0_0_6px_#38bdf8]"
                    />
                    <motion.circle
                      cx="85"
                      cy="14"
                      r="4"
                      fill="#38bdf8"
                      initial={{ scale: 0 }}
                      animate={{ scale: [0, 1.4, 1] }}
                      transition={{ duration: 0.4, delay: 0.55 }}
                      className="drop-shadow-[0_0_8px_#38bdf8]"
                    />
                  </svg>
                </div>
              </div>
            )}

            {type === 'postepy' && (
              <div className="relative w-36 h-28 flex items-center justify-center">
                {/* Wznosząca trajektoria z 3 kamieniami milowymi */}
                <svg className="w-32 h-20 overflow-visible" viewBox="0 0 110 60">
                  <line x1="5" y1="50" x2="105" y2="50" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                  <motion.path
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.65, delay: 0.06, ease: 'easeInOut' }}
                    d="M 8 48 Q 35 45, 55 26 T 102 10"
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="3"
                    strokeDasharray="5 3"
                    strokeLinecap="round"
                    className="drop-shadow-[0_0_8px_rgba(16,185,129,0.85)]"
                  />
                  <motion.circle
                    cx="55"
                    cy="26"
                    r="4.5"
                    fill="#10b981"
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ delay: 0.32, type: 'spring', damping: 12 }}
                    className="drop-shadow-[0_0_6px_#10b981]"
                  />
                  <motion.circle
                    cx="102"
                    cy="10"
                    r="5.5"
                    fill="#34d399"
                    initial={{ scale: 0 }}
                    animate={{ scale: [1, 1.35, 1] }}
                    transition={{ delay: 0.55, repeat: Infinity, duration: 1.1 }}
                    className="drop-shadow-[0_0_10px_rgba(52,211,153,0.9)]"
                  />
                </svg>
              </div>
            )}

            {type === 'bledy' && (
              <div className="relative w-36 h-28 flex items-center justify-center">
                {/* Diagnostyczny radar skanujący i tarcza */}
                <div className="relative flex items-center justify-center">
                  <motion.div
                    animate={{ scale: [1, 1.45, 1], opacity: [0.5, 0, 0.5] }}
                    transition={{ duration: 1.4, repeat: Infinity, ease: 'easeOut' }}
                    className="absolute w-20 h-20 rounded-full border border-amber-400/50 bg-amber-500/10"
                  />
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ duration: 1.8, repeat: Infinity, ease: 'linear' }}
                    className="absolute w-16 h-16 rounded-full border-t-2 border-r-2 border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.5)]"
                  />
                  <motion.div
                    initial={{ scale: 0.75, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ duration: 0.48, ease: 'easeOut' }}
                    className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500/25 to-rose-600/30 border border-amber-400/60 flex items-center justify-center text-amber-300 shadow-xl backdrop-blur-xl"
                  >
                    <AlertCircle className="w-6 h-6 animate-pulse drop-shadow-[0_0_8px_rgba(245,158,11,0.8)]" />
                  </motion.div>
                </div>
              </div>
            )}

            {type === 'cele' && (
              <div className="relative w-36 h-28 flex items-center justify-center">
                {/* Podwójny obracający się pierścień celów i gwiazda */}
                <motion.div
                  animate={{ rotate: 360 }}
                  transition={{ duration: 5, repeat: Infinity, ease: 'linear' }}
                  className="absolute w-20 h-20 rounded-full border border-dashed border-purple-400/50"
                />
                <motion.div
                  animate={{ rotate: -360 }}
                  transition={{ duration: 6, repeat: Infinity, ease: 'linear' }}
                  className="absolute w-16 h-16 rounded-full border border-dotted border-pink-400/60"
                />
                <motion.div
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ type: 'spring', damping: 11, delay: 0.12, duration: 0.48 }}
                  className="w-12 h-12 rounded-full bg-gradient-to-br from-purple-500/30 to-pink-500/35 border border-purple-400/70 flex items-center justify-center text-purple-200 shadow-2xl"
                >
                  <Target className="w-6 h-6 text-purple-200 animate-pulse drop-shadow-[0_0_8px_rgba(217,70,239,0.8)]" />
                </motion.div>
                <motion.div
                  animate={{ scale: [0.8, 1.3, 0.8], rotate: [0, 45, 0] }}
                  transition={{ duration: 1.4, repeat: Infinity }}
                  className="absolute -top-1 -right-1 text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.9)]"
                >
                  <Sparkles className="w-5 h-5" />
                </motion.div>
              </div>
            )}

            {type === 'nauka' && (
              <div className="relative w-36 h-28 flex items-center justify-center">
                {/* Otwarta szklana księga wiedzy z unoszącym się światłem */}
                <motion.div
                  initial={{ rotateY: -35, opacity: 0, scale: 0.8 }}
                  animate={{ rotateY: 0, opacity: 1, scale: 1 }}
                  transition={{ duration: 0.58, ease: [0.34, 1.4, 0.64, 1] }}
                  className="w-16 h-16 rounded-3xl bg-gradient-to-br from-indigo-500/30 to-purple-600/35 border border-indigo-400/50 flex items-center justify-center text-indigo-200 shadow-2xl backdrop-blur-xl"
                >
                  <BookOpen className="w-8 h-8 animate-pulse drop-shadow-[0_0_10px_rgba(99,102,241,0.8)]" />
                </motion.div>
              </div>
            )}
          </div>

          {/* Tytuł sekcji z pigułką */}
          <div className="text-center space-y-2 mb-6 max-w-md px-4">
            <h3 className="text-base sm:text-lg font-bold text-white tracking-tight flex items-center justify-center gap-2">
              <span>{customTitle || config.title}</span>
            </h3>
            <p className="text-xs text-slate-300/90 font-medium leading-relaxed">
              {customSubtitle || config.subtitle}
            </p>
          </div>

          {/* Apple-like płynny pasek postępu 0 -> 100% z cyfrowym wskaźnikiem */}
          <div className="w-full max-w-xs flex flex-col items-center space-y-2.5">
            <div className="w-64 sm:w-72 h-2 rounded-full bg-white/[0.08] p-[1px] backdrop-blur-md border border-white/10 overflow-hidden relative shadow-inner">
              <div
                className={`h-full rounded-full ${config.barColor} relative transition-[width] duration-75 ease-out ${
                  progress === 100 ? 'shadow-[0_0_18px_rgba(52,211,153,0.85)]' : 'shadow-[0_0_14px_rgba(255,255,255,0.5)]'
                }`}
                style={{ width: `${progress}%` }}
              >
                {/* Błysk płynący wzdłuż paska postępu */}
                <div className="absolute right-0 top-0 bottom-0 w-5 bg-white/70 blur-[2px] rounded-full" />
              </div>
            </div>

            <div className="flex items-center justify-between w-64 sm:w-72 text-[11px] font-mono text-slate-400 px-1">
              <span className="text-[10px] tracking-wider uppercase text-slate-400 font-semibold">
                Kerykio OS
              </span>
              <span
                className={`tabular-nums transition-all duration-150 ${
                  progress === 100
                    ? 'text-emerald-300 font-bold drop-shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                    : 'text-white font-semibold drop-shadow-sm'
                }`}
              >
                {progress === 100 ? '✓ 100%' : `${progress}%`}
              </span>
            </div>
          </div>
        </motion.div>
  );
};
