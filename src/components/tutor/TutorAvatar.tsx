import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { TutorState, TutorAppearance } from '../../types';
import { voiceService } from '../../services/voiceService';
import { useMotionPreferences } from '../../utils/motionPreferences';

const TutorAvatar3D = lazy(() =>
  import('./TutorAvatar3D').then((m) => ({ default: m.TutorAvatar3D }))
);

interface TutorAvatarProps {
  state: TutorState;
  size?: 'sm' | 'md' | 'lg' | 'hero';
  isMuted?: boolean;
  appearance?: TutorAppearance;
  speechText?: string;
  onFallbackTo2D?: (reason?: string) => void;
}

// Stała, dopracowana paleta hiperrealistycznej cyfrowej persony Tutora
const UNIFIED_PALETTE = {
  skin: {
    base: '#cc966b',
    shadow: '#b37d53',
    highlight: '#d5a37a',
    lip: '#c95663',
    lipShade: '#a83f4d',
    blush: 'rgba(236, 72, 100, 0.12)'
  },
  eye: {
    inner: '#7cc4fa',
    outer: '#3b82f6',
    ring: '#1d4ed8',
    pupil: '#0c192c'
  },
  hair: {
    base: '#8b775c',
    highlight: '#d9cab0',
    shadow: '#736149',
    sheen: '#ebe0cb'
  },
  clothing: {
    jacket: '#272f3d',
    jacketShadow: '#1a1f28',
    jacketHighlight: '#3d485a',
    innerTop: '#ffffff',
    innerShadow: '#cbd5e1'
  }
};

export const TutorAvatar: React.FC<TutorAvatarProps> = ({
  state,
  size = 'lg',
  isMuted,
  appearance,
  speechText,
  onFallbackTo2D
}) => {
  const { deletedMotion, reducedMotion } = useMotionPreferences();
  const disableTransition = deletedMotion || reducedMotion;
  const is3dMode = appearance?.avatarMode !== '2d';

  const get2dDimension = () => {
    switch (size) {
      case 'sm':
        return 120;
      case 'md':
        return 200;
      case 'hero':
        return 340;
      case 'lg':
      default:
        return 280;
    }
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      {is3dMode ? (
        <motion.div
          key="avatar-3d"
          initial={disableTransition ? false : { opacity: 0, y: -24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={disableTransition ? { opacity: 0 } : { opacity: 0, y: 36 }}
          transition={disableTransition ? { duration: 0 } : { duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
          className="flex items-center justify-center w-full h-full"
        >
          <Suspense
            fallback={
              <div
                style={{ minHeight: get2dDimension() }}
                className="w-full max-w-[440px] flex items-center justify-center text-xs text-indigo-200"
              >
                Ładowanie 3D…
              </div>
            }
          >
            <TutorAvatar3D
              state={state}
              size={size}
              framing={appearance?.avatar3dFraming === 'body' ? 'body' : 'head'}
              bodyVariant={appearance?.avatar3dBodyVariant === 2 ? 2 : 1}
              speechText={speechText}
              onFallbackTo2D={onFallbackTo2D}
            />
          </Suspense>
        </motion.div>
      ) : (
        <motion.div
          key="avatar-2d"
          initial={disableTransition ? false : { opacity: 0, y: -24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={disableTransition ? { opacity: 0 } : { opacity: 0, y: 36 }}
          transition={disableTransition ? { duration: 0 } : { duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
          className="flex items-center justify-center"
        >
          <TutorAvatar2D state={state} size={size} isMuted={isMuted} appearance={appearance} />
        </motion.div>
      )}
    </AnimatePresence>
  );
};

const TutorAvatar2D: React.FC<Omit<TutorAvatarProps, 'onFallbackTo2D'>> = ({
  state,
  size = 'lg',
  appearance
}) => {
  const [isBlinking, setIsBlinking] = useState(false);
  const [gaze, setGaze] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [headTilt, setHeadTilt] = useState<number>(0);
  const [visemePhase, setVisemePhase] = useState<number>(0);
  const [audioVolume, setAudioVolume] = useState<number>(0);
  const [breathTick, setBreathTick] = useState<number>(0);
  const saccadeTimerRef = useRef<any>(null);

  // Subskrypcja stanu mówienia i rzeczywistej energii audio (Web Audio RMS Lip-Sync)
  useEffect(() => {
    const unsubSpeaking = voiceService.subscribeSpeaking((speaking, phase) => {
      if (speaking) {
        setVisemePhase(phase);
      } else {
        setVisemePhase(0);
      }
    });

    const unsubVolume = voiceService.subscribeAudioVolume((volume) => {
      setAudioVolume(volume);
    });

    return () => {
      unsubSpeaking();
      unsubVolume();
    };
  }, []);

  // Organiczne oddychanie i mikroruchy (60 FPS loop)
  useEffect(() => {
    let animId: number;
    const loop = () => {
      setBreathTick((t) => (t + 1) % 10000);
      animId = requestAnimationFrame(loop);
    };
    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, []);

  // Naturalny cykl mimiki, mrugania i mikroruchów oczu (Saccades & Soul)
  useEffect(() => {
    const runSaccadeCycle = () => {
      const nextDelay = 2200 + Math.random() * 2500;
      saccadeTimerRef.current = setTimeout(() => {
        setIsBlinking(true);
        setTimeout(() => {
          setIsBlinking(false);

          if (state === 'thinking') {
            setGaze({ x: 3.5, y: -2.5 });
            setHeadTilt(1.8);
          } else if (state === 'listening') {
            setGaze({ x: 0, y: 0.8 });
            setHeadTilt(-1.2);
          } else if (state === 'confused') {
            setGaze({ x: -2.0, y: -1.0 });
            setHeadTilt(2.2);
          } else if (state === 'happy') {
            setGaze({ x: 0, y: -0.5 });
            setHeadTilt(0.8);
          } else {
            const rand = Math.random();
            if (rand < 0.25) {
              setGaze({ x: -2.0, y: 0 });
              setHeadTilt(-1);
            } else if (rand < 0.5) {
              setGaze({ x: 2.0, y: 0 });
              setHeadTilt(1);
            } else if (rand < 0.7) {
              setGaze({ x: 0, y: 1.5 });
              setHeadTilt(0.5);
            } else {
              setGaze({ x: 0, y: 0 });
              setHeadTilt(0);
            }
          }

          runSaccadeCycle();
        }, 130);
      }, nextDelay);
    };

    runSaccadeCycle();
    return () => {
      if (saccadeTimerRef.current) clearTimeout(saccadeTimerRef.current);
    };
  }, [state]);

  // Wymiary awatara
  const getDimension = () => {
    switch (size) {
      case 'sm':
        return 120;
      case 'md':
        return 200;
      case 'hero':
        return 340;
      case 'lg':
      default:
        return 280;
    }
  };

  const dimension = getDimension();

  // Konfiguracja aury stanu
  const stateThemes: Record<
    TutorState,
    { aura: string; ringColor: string }
  > = {
    idle: {
      aura: 'from-indigo-500/20 via-blue-500/10 to-transparent',
      ringColor: '#6366f1'
    },
    listening: {
      aura: 'from-cyan-500/35 via-sky-500/25 to-transparent',
      ringColor: '#06b6d4'
    },
    processing: {
      aura: 'from-purple-500/30 via-indigo-500/20 to-transparent',
      ringColor: '#8b5cf6'
    },
    thinking: {
      aura: 'from-violet-500/35 via-fuchsia-500/20 to-transparent',
      ringColor: '#a855f7'
    },
    speaking: {
      aura: 'from-emerald-500/35 via-teal-500/25 to-transparent',
      ringColor: '#10b981'
    },
    interrupted: {
      aura: 'from-amber-500/30 via-orange-500/20 to-transparent',
      ringColor: '#f59e0b'
    },
    paused: {
      aura: 'from-amber-500/25 via-yellow-500/15 to-transparent',
      ringColor: '#eab308'
    },
    error: {
      aura: 'from-rose-500/35 via-red-500/20 to-transparent',
      ringColor: '#f43f5e'
    },
    surprised: {
      aura: 'from-amber-500/35 via-yellow-500/20 to-transparent',
      ringColor: '#f59e0b'
    },
    confused: {
      aura: 'from-orange-500/30 via-amber-500/20 to-transparent',
      ringColor: '#ea580c'
    },
    happy: {
      aura: 'from-pink-500/30 via-emerald-500/20 to-transparent',
      ringColor: '#ec4899'
    },
    connecting: {
      aura: 'from-indigo-500/35 via-violet-500/25 to-transparent',
      ringColor: '#6366f1'
    },
    connected: {
      aura: 'from-emerald-500/30 via-cyan-500/20 to-transparent',
      ringColor: '#10b981'
    },
    disconnected: {
      aura: 'from-slate-500/20 via-zinc-500/10 to-transparent',
      ringColor: '#64748b'
    }
  };

  const currentTheme = stateThemes[state] || stateThemes.idle;

  // Lip-sync: otwieranie ust napędzane czystą amplitudą z Web Audio (4px do ~24px w aktywnej mowie)
  const isSpeaking = state === 'speaking';
  const effectiveVolume = isSpeaking ? audioVolume : 0;
  const mouthOpening = isSpeaking
    ? Math.min(24, Math.max(4, effectiveVolume * 30 + (visemePhase > 0 ? 3.5 : 0)))
    : 0;
  const mouthWidth = 14 + (isSpeaking ? effectiveVolume * 6 : 0);

  // Dynamiczne brwi w zależności od stanu emocjonalnego
  const getEyebrows = () => {
    if (state === 'listening') {
      return {
        left: 'M 78 86 Q 92 82 104 87',
        right: 'M 136 87 Q 148 82 162 86'
      };
    }
    if (state === 'thinking') {
      return {
        left: 'M 78 91 Q 92 85 104 87',
        right: 'M 136 86 Q 148 83 162 92'
      };
    }
    if (state === 'surprised') {
      return {
        left: 'M 78 81 Q 92 75 104 82',
        right: 'M 136 82 Q 148 75 162 81'
      };
    }
    if (state === 'confused') {
      return {
        left: 'M 78 84 Q 92 79 104 86',
        right: 'M 136 91 Q 148 86 162 92'
      };
    }
    if (state === 'happy') {
      return {
        left: 'M 78 87 Q 92 81 104 88',
        right: 'M 136 88 Q 148 81 162 87'
      };
    }
    // Neutral
    return {
      left: 'M 78 88 Q 92 83 104 88',
      right: 'M 136 88 Q 148 83 162 88'
    };
  };

  const eyebrows = getEyebrows();
  const breathY = Math.sin(breathTick * 0.035) * 1.2;

  // Apertura oczu
  const leftEyeAperture = 'M 72 108 C 76 99 100 99 104 108 C 100 116 76 116 72 108 Z';
  const rightEyeAperture = 'M 136 108 C 140 99 164 99 168 108 C 164 116 140 116 136 108 Z';

  return (
    <div className="flex flex-col items-center justify-center select-none">
      <div className="relative flex items-center justify-center">
        {/* Płynna organiczna poświata Tutora */}
        <div
          className={`absolute rounded-full w-[140%] h-[140%] bg-gradient-to-tr ${currentTheme.aura} blur-3xl transition-all duration-700 pointer-events-none ${
            isSpeaking || state === 'listening' ? 'scale-110 opacity-90' : 'scale-95 opacity-40'
          }`}
        />

        {/* Dynamiczny SVG Cyfrowej Persony AI z mikroruchami i oddechem (Framer Motion) */}
        <motion.div
          className="relative z-10 filter drop-shadow-2xl"
          animate={{
            y: [0, -2.5, 0],
            rotate: headTilt
          }}
          transition={{
            y: {
              duration: 3.8,
              repeat: Infinity,
              ease: 'easeInOut'
            },
            rotate: {
              duration: 0.5,
              ease: 'easeOut'
            }
          }}
        >
          <svg
            width={dimension}
            height={dimension}
            viewBox="0 0 240 250"
            className="overflow-visible"
          >
            <defs>
              {/* Gradient skóry: naturalny, ciepły, kremowy */}
              <radialGradient id="avatarSkinGrad" cx="50%" cy="36%" r="65%">
                <stop offset="0%" stopColor={UNIFIED_PALETTE.skin.highlight} />
                <stop offset="65%" stopColor={UNIFIED_PALETTE.skin.base} />
                <stop offset="100%" stopColor={UNIFIED_PALETTE.skin.shadow} />
              </radialGradient>

              {/* Gradient szyi */}
              <linearGradient id="avatarNeckGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor={UNIFIED_PALETTE.skin.shadow} />
                <stop offset="100%" stopColor={UNIFIED_PALETTE.skin.base} />
              </linearGradient>

              {/* Gradient tęczówki: jasnoniebieski / błękitny */}
              <radialGradient id="avatarIrisGrad" cx="45%" cy="40%" r="55%">
                <stop offset="0%" stopColor={UNIFIED_PALETTE.eye.inner} />
                <stop offset="70%" stopColor={UNIFIED_PALETTE.eye.outer} />
                <stop offset="100%" stopColor={UNIFIED_PALETTE.eye.ring} />
              </radialGradient>

              {/* Gradient włosów: lekki brudny blond z subtelnym połyskiem */}
              <linearGradient id="avatarHairGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#dfd1b8" />
                <stop offset="25%" stopColor="#cbb99b" />
                <stop offset="70%" stopColor="#ab9779" />
                <stop offset="100%" stopColor="#837056" />
              </linearGradient>

              {/* Gradient jedwabistego połysku korony włosów */}
              <linearGradient id="avatarHairSheenGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="rgba(255,255,255,0)" />
                <stop offset="50%" stopColor="rgba(248,242,230,0.42)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0)" />
              </linearGradient>

              {/* Gradient garnituru grafitowego */}
              <linearGradient id="avatarJacketGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor={UNIFIED_PALETTE.clothing.jacketHighlight} />
                <stop offset="40%" stopColor={UNIFIED_PALETTE.clothing.jacket} />
                <stop offset="100%" stopColor={UNIFIED_PALETTE.clothing.jacketShadow} />
              </linearGradient>

              {/* Precyzyjne clipPath dla oczu */}
              <clipPath id="avatarLeftEyeClip">
                <path d={leftEyeAperture} />
              </clipPath>
              <clipPath id="avatarRightEyeClip">
                <path d={rightEyeAperture} />
              </clipPath>
            </defs>

            {/* 1. TYLNA WARSTWA WŁOSÓW (Głęboka, gęsta warstwa za ramionami i pełna korona głowy) */}
            <path
              d="M 120 8 C 50 8 26 48 26 110 C 26 175 32 215 36 250 L 204 250 C 208 215 214 175 214 110 C 214 48 190 8 120 8 Z"
              fill="url(#avatarHairGrad)"
            />

            {/* 2. SZYJA I ANATOMICZNE RAMIONA */}
            <path
              d="M 98 168 L 98 206 L 142 206 L 142 168 Z"
              fill="url(#avatarNeckGrad)"
            />
            {/* Cień żuchwy na szyi */}
            <ellipse cx="120" cy="172" rx="26" ry="7" fill={UNIFIED_PALETTE.skin.shadow} opacity="0.6" />

            {/* 3. UBRANIE: ELEGANCKI GRAFITOWY ŻAKIET / GARNITUR + BIAŁY TOP */}
            <g>
              {/* Biały dekolt topu wewnętrznego */}
              <polygon points="120,214 96,196 144,196" fill={UNIFIED_PALETTE.clothing.innerTop} />
              <path d="M 102 200 Q 120 208 138 200" stroke={UNIFIED_PALETTE.clothing.innerShadow} strokeWidth="1.2" fill="none" />

              {/* Grafitowy żakiet */}
              <path
                d="M 44 212 C 72 194 168 194 196 212 L 210 250 L 30 250 Z"
                fill="url(#avatarJacketGrad)"
              />
              {/* Klapy marynarki z precyzyjnym krojem */}
              <polygon points="86,206 112,238 80,250" fill={UNIFIED_PALETTE.clothing.jacket} />
              <polygon points="154,206 128,238 160,250" fill={UNIFIED_PALETTE.clothing.jacket} />
              <path d="M 112 238 L 120 250 L 128 238" stroke={UNIFIED_PALETTE.clothing.jacketShadow} strokeWidth="1.5" fill="none" />
            </g>

            {/* 4. USZY */}
            <path
              d="M 55 112 C 47 118 47 134 55 140 Z"
              fill={UNIFIED_PALETTE.skin.shadow}
            />
            <path
              d="M 185 112 C 193 118 193 134 185 140 Z"
              fill={UNIFIED_PALETTE.skin.shadow}
            />

            {/* 5. GŁOWA / TWARZ: SMUKŁY, PROPORCJONALNY OWAL */}
            <path
              d="M 120 38 C 160 38 184 72 184 116 C 184 158 152 186 120 188 C 88 186 56 158 56 116 C 56 72 80 38 120 38 Z"
              fill="url(#avatarSkinGrad)"
              filter="drop-shadow(0 4px 6px rgba(0,0,0,0.12))"
            />

            {/* Naturalny, subtelny rumieniec policzków */}
            <ellipse cx="80" cy="126" rx="14" ry="7" fill={UNIFIED_PALETTE.skin.blush} />
            <ellipse cx="160" cy="126" rx="14" ry="7" fill={UNIFIED_PALETTE.skin.blush} />

            {/* 6. OCZY LUDZKIE: CZYSTE, NATURALNE, BEZ CIEMNEGO SZTUCZNEGO BLOKU */}
            {/* LEWE OKO */}
            <g>
              <path d={leftEyeAperture} fill="#fbfcfd" />

              {!isBlinking && (
                <g clipPath="url(#avatarLeftEyeClip)">
                  <g transform={`translate(${88 + gaze.x * 0.75}, ${108 + gaze.y * 0.75})`}>
                    <circle cx="0" cy="0" r={6.2} fill="url(#avatarIrisGrad)" />
                    <circle cx="0" cy="0" r={2.7} fill={UNIFIED_PALETTE.eye.pupil} />
                    {/* Naturalne refleksy świetlne (Catchlights) */}
                    <circle cx="2.0" cy="-2.2" r="1.5" fill="#ffffff" />
                    <circle cx="-1.5" cy="1.6" r="0.9" fill="rgba(255,255,255,0.75)" />
                  </g>
                </g>
              )}

              {isBlinking ? (
                <line x1="72" y1="108" x2="104" y2="108" stroke="#1e2229" strokeWidth="2.3" strokeLinecap="round" />
              ) : (
                <>
                  {/* Górna linia rzęs — cienka, czysta, naturalna */}
                  <path
                    d="M 71 108 C 76 98 100 98 105 108"
                    stroke="#1e2229"
                    strokeWidth="2.0"
                    fill="none"
                    strokeLinecap="round"
                  />
                  {/* Delikatna fałda powieki */}
                  <path
                    d="M 75 97 C 81 94 95 94 101 97"
                    stroke={UNIFIED_PALETTE.skin.shadow}
                    strokeWidth="1.1"
                    fill="none"
                    opacity="0.65"
                  />
                </>
              )}
            </g>

            {/* PRAWE OKO */}
            <g>
              <path d={rightEyeAperture} fill="#fbfcfd" />

              {!isBlinking && (
                <g clipPath="url(#avatarRightEyeClip)">
                  <g transform={`translate(${152 + gaze.x * 0.75}, ${108 + gaze.y * 0.75})`}>
                    <circle cx="0" cy="0" r={6.2} fill="url(#avatarIrisGrad)" />
                    <circle cx="0" cy="0" r={2.7} fill={UNIFIED_PALETTE.eye.pupil} />
                    <circle cx="2.0" cy="-2.2" r="1.5" fill="#ffffff" />
                    <circle cx="-1.5" cy="1.6" r="0.9" fill="rgba(255,255,255,0.75)" />
                  </g>
                </g>
              )}

              {isBlinking ? (
                <line x1="136" y1="108" x2="168" y2="108" stroke="#1e2229" strokeWidth="2.3" strokeLinecap="round" />
              ) : (
                <>
                  <path
                    d="M 135 108 C 140 98 164 98 169 108"
                    stroke="#1e2229"
                    strokeWidth="2.0"
                    fill="none"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 139 97 C 145 94 159 94 165 97"
                    stroke={UNIFIED_PALETTE.skin.shadow}
                    strokeWidth="1.1"
                    fill="none"
                    opacity="0.65"
                  />
                </>
              )}
            </g>

            {/* 7. NATURALNE BRWI */}
            <path
              d={eyebrows.left}
              stroke={UNIFIED_PALETTE.hair.base}
              strokeWidth="2.3"
              fill="none"
              strokeLinecap="round"
            />
            <path
              d={eyebrows.right}
              stroke={UNIFIED_PALETTE.hair.base}
              strokeWidth="2.3"
              fill="none"
              strokeLinecap="round"
            />

            {/* 8. SMUKŁY PROFIL NOSA */}
            <path
              d="M 120 106 L 118 128 Q 120 132 124 132"
              stroke={UNIFIED_PALETTE.skin.shadow}
              strokeWidth="1.5"
              fill="none"
              strokeLinecap="round"
            />
            <path
              d="M 112 131 Q 115 133 120 133 Q 125 133 128 131"
              stroke={UNIFIED_PALETTE.skin.shadow}
              strokeWidth="1.6"
              fill="none"
              strokeLinecap="round"
            />

            {/* 9. USTA Z REAL-TIME WEB AUDIO LIP-SYNC (Framer Motion 4px - 24px) */}
            <g transform="translate(120, 156)">
              {mouthOpening > 2 ? (
                <motion.g
                  animate={{ scaleY: isSpeaking ? 1 : 0.8 }}
                  transition={{ type: 'spring', stiffness: 350, damping: 25 }}
                >
                  {/* Wnętrze jamy ustnej */}
                  <motion.ellipse
                    cx="0"
                    cy="0"
                    rx={mouthWidth}
                    ry={mouthOpening / 2}
                    fill="#180709"
                    stroke={UNIFIED_PALETTE.skin.lip}
                    strokeWidth="1.2"
                  />
                  {/* Górne zęby */}
                  <path
                    d={`M ${-mouthWidth * 0.75} ${-mouthOpening * 0.2} Q 0 ${mouthOpening * 0.1} ${mouthWidth * 0.75} ${-mouthOpening * 0.2} L ${mouthWidth * 0.6} ${-mouthOpening * 0.35} Q 0 ${-mouthOpening * 0.35} ${-mouthWidth * 0.6} ${-mouthOpening * 0.35} Z`}
                    fill="#f8fafc"
                  />
                  {/* Język */}
                  <ellipse
                    cx="0"
                    cy={mouthOpening * 0.25}
                    rx={mouthWidth * 0.55}
                    ry={mouthOpening * 0.25}
                    fill="#e06d77"
                  />
                  {/* Górna warga */}
                  <path
                    d={`M ${-mouthWidth - 2.5} 0 Q ${-mouthWidth * 0.4} ${-mouthOpening * 0.3 - 3} -2 ${-mouthOpening * 0.3 - 0.5} Q 0 ${-mouthOpening * 0.3 - 1.5} 2 ${-mouthOpening * 0.3 - 0.5} Q ${mouthWidth * 0.4} ${-mouthOpening * 0.3 - 3} ${mouthWidth + 2.5} 0`}
                    stroke={UNIFIED_PALETTE.skin.lipShade}
                    strokeWidth="3.1"
                    fill="none"
                    strokeLinecap="round"
                  />
                  {/* Dolna warga */}
                  <path
                    d={`M ${-mouthWidth - 2.5} 0 Q 0 ${mouthOpening * 0.44 + 4.4} ${mouthWidth + 2.5} 0`}
                    stroke={UNIFIED_PALETTE.skin.lip}
                    strokeWidth="3.6"
                    fill="none"
                    strokeLinecap="round"
                  />
                </motion.g>
              ) : (
                /* Pełne zamknięte usta o wyraźnym łuku Kupidyna */
                <g>
                  <path
                    d="M -15 0.2 C -10 -4.2 -4.5 -5.4 -1.6 -3.8 Q 0 -2.8 1.6 -3.8 C 4.5 -5.4 10 -4.2 15 0.2 Q 0 1.4 -15 0.2 Z"
                    fill={UNIFIED_PALETTE.skin.lipShade}
                  />
                  <path
                    d="M -14.5 0.2 Q 0 7.6 14.5 0.2 Q 0 1.8 -14.5 0.2 Z"
                    fill={UNIFIED_PALETTE.skin.lip}
                  />
                  <path
                    d="M -14.5 0.2 Q 0 1.6 14.5 0.2"
                    stroke="#872e3a"
                    strokeWidth="1.05"
                    fill="none"
                    strokeLinecap="round"
                  />
                  <path
                    d="M -5.5 3.6 Q 0 4.9 5.5 3.6"
                    stroke="rgba(255, 226, 232, 0.45)"
                    strokeWidth="1.2"
                    fill="none"
                    strokeLinecap="round"
                  />
                </g>
              )}
            </g>

            {/* 10. JEDNOLITA, SPÓJNA FRYZURA PRZEDNIA (Jedna bryła bez łysiny, grzywka w łagodny kształt V krótsza na środku, odsłonięte oczy) */}
            <g>
              {/* Główna spójna bryła fryzury: pełna korona + wysmuklone boki + grzywka w subtelny łuk V */}
              <path
                d="M 120 8 C 64 8 34 32 32 86 C 30 135 34 180 40 236 C 43 239 48 215 52 170 C 56 125 58 100 62 89 C 76 86 96 79 118 73 C 120 72.5 122 72.5 124 73 C 146 79 166 86 180 89 C 184 100 186 125 190 170 C 194 215 199 239 202 236 C 208 180 212 135 210 86 C 208 32 176 8 120 8 Z"
                fill="url(#avatarHairGrad)"
              />

              {/* Miękkie, zintegrowane cieniowanie pod grzywką w kształcie V */}
              <path
                d="M 62 89 C 78 85 98 78 120 73 C 142 78 164 85 180 89 C 168 80 146 73 120 70 C 94 73 74 80 62 89 Z"
                fill="#65543e"
                opacity="0.35"
              />

              {/* Jedwabisty połysk na sklepieniu fryzury */}
              <path
                d="M 68 28 C 90 16 150 16 172 28 C 152 21 88 21 68 28 Z"
                fill="url(#avatarHairSheenGrad)"
              />
              <path
                d="M 76 30 Q 120 18 164 30"
                stroke={UNIFIED_PALETTE.hair.sheen}
                strokeWidth="2.2"
                fill="none"
                opacity="0.65"
                strokeLinecap="round"
              />

              {/* Subtelne pasemka akcentujące łuk V grzywki */}
              <path
                d="M 68 88 Q 96 78 116 74"
                stroke={UNIFIED_PALETTE.hair.highlight}
                strokeWidth="1.2"
                fill="none"
                opacity="0.4"
                strokeLinecap="round"
              />
              <path
                d="M 174 88 Q 146 78 126 74"
                stroke={UNIFIED_PALETTE.hair.highlight}
                strokeWidth="1.2"
                fill="none"
                opacity="0.4"
                strokeLinecap="round"
              />

              {/* Delikatne refleksy na smukłych pasmach bocznych */}
              <path
                d="M 40 105 Q 43 165 42 220"
                stroke={UNIFIED_PALETTE.hair.highlight}
                strokeWidth="1.3"
                fill="none"
                opacity="0.45"
                strokeLinecap="round"
              />
              <path
                d="M 200 105 Q 197 165 198 220"
                stroke={UNIFIED_PALETTE.hair.highlight}
                strokeWidth="1.3"
                fill="none"
                opacity="0.45"
                strokeLinecap="round"
              />
            </g>
          </svg>
        </motion.div>
      </div>
    </div>
  );
};
