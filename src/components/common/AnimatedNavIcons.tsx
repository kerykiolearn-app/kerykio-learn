import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Sun, Moon, Layers, Folder, FolderOpen, Target, BarChart2, Clock, Puzzle, TrendingUp, Send, User, GraduationCap, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useMotionPreferences } from '../../utils/motionPreferences';
import { MayaHeadIcon } from '../tutor/MayaPlusIcon';

function useIconMotion() {
  const framerReduced = Boolean(useReducedMotion());
  const { deletedMotion, reducedMotion } = useMotionPreferences();
  const instant = deletedMotion;
  const reduced = !deletedMotion && (reducedMotion || framerReduced);
  return { instant, reduced, full: !instant && !reduced };
}

// ============================================================================
// 1. ANIMOWANY PRZEŁĄCZNIK MOTYWU (SŁOŃCE / KSIĘŻYC)
// - Słońce na hover: płynny obrót
// - Słońce na kliknięcie: obraca się i opada w dół, a z góry wpływa księżyc
// - Księżyc na hover: delikatne kołysanie (rocking movement)
// - Księżyc na kliknięcie: opada w dół, a z góry wpływa słońce
// ============================================================================
interface AnimatedThemeToggleProps {
  theme: 'dark' | 'light';
  onToggle: (newTheme: 'dark' | 'light') => void;
  className?: string;
  size?: 'sm' | 'md';
}

export const AnimatedThemeToggle: React.FC<AnimatedThemeToggleProps> = ({
  theme,
  onToggle,
  className = '',
  size = 'md'
}) => {
  const isDark = theme === 'dark';
  const { instant, reduced } = useIconMotion();

  // Wymiary kontenera
  const btnSize = size === 'sm' ? 'w-8 h-8' : 'w-9 h-9 sm:w-10 sm:h-10';
  const iconSize = size === 'sm' ? 'w-4 h-4' : 'w-4.5 h-4.5 sm:w-5 sm:h-5';

  return (
    <motion.button
      type="button"
      whileTap={instant || reduced ? undefined : { scale: 0.88 }}
      onClick={() => onToggle(isDark ? 'light' : 'dark')}
      className={`relative ${btnSize} shrink-0 rounded-full liquid-glass border border-white/10 hover:border-white/20 flex items-center justify-center shadow-lg transition-colors cursor-pointer overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 ${className}`}
      title={isDark ? 'Przełącz na motyw jasny' : 'Przełącz na motyw ciemny'}
      aria-label={isDark ? 'Przełącz na motyw jasny' : 'Przełącz na motyw ciemny'}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {isDark ? (
          // W trybie DARK wyświetlamy SŁOŃCE (kliknięcie przełącza na jasny)
          <motion.div
            key="sun-icon"
            initial={instant ? false : reduced ? { opacity: 0 } : { y: -22, opacity: 0, rotate: -90, scale: 0.5 }}
            animate={
              instant
                ? { opacity: 1 }
                : reduced
                ? { opacity: 1, transition: { duration: 0.12, ease: 'easeOut' } }
                : {
                    y: 0,
                    opacity: 1,
                    rotate: 0,
                    scale: 1,
                    transition: {
                      type: 'spring',
                      stiffness: 420,
                      damping: 24,
                      mass: 0.8
                    }
                  }
            }
            exit={
              instant
                ? { opacity: 0, transition: { duration: 0 } }
                : reduced
                ? { opacity: 0, transition: { duration: 0.12, ease: 'easeOut' } }
                : {
                    y: 22,
                    opacity: 0,
                    rotate: 90,
                    scale: 0.5,
                    transition: { duration: 0.18, ease: 'easeIn' }
                  }
            }
            whileHover={
              instant
                ? undefined
                : reduced
                ? { opacity: 0.85, transition: { duration: 0.12 } }
                : {
                    rotate: 90,
                    scale: 1.15,
                    transition: { duration: 0.3, ease: 'easeOut' }
                  }
            }
            className="absolute inset-0 flex items-center justify-center text-amber-400"
          >
            <Sun className={iconSize} />
          </motion.div>
        ) : (
          // W trybie LIGHT wyświetlamy KSIĘŻYC (kliknięcie przełącza na ciemny)
          <motion.div
            key="moon-icon"
            initial={instant ? false : reduced ? { opacity: 0 } : { y: -22, opacity: 0, rotate: 45, scale: 0.5 }}
            animate={
              instant
                ? { opacity: 1 }
                : reduced
                ? { opacity: 1, transition: { duration: 0.12, ease: 'easeOut' } }
                : {
                    y: 0,
                    opacity: 1,
                    rotate: 0,
                    scale: 1,
                    transition: {
                      type: 'spring',
                      stiffness: 420,
                      damping: 24,
                      mass: 0.8
                    }
                  }
            }
            exit={
              instant
                ? { opacity: 0, transition: { duration: 0 } }
                : reduced
                ? { opacity: 0, transition: { duration: 0.12, ease: 'easeOut' } }
                : {
                    y: 22,
                    opacity: 0,
                    rotate: -45,
                    scale: 0.5,
                    transition: { duration: 0.18, ease: 'easeIn' }
                  }
            }
            whileHover={
              instant
                ? undefined
                : reduced
                ? { opacity: 0.85, transition: { duration: 0.12 } }
                : {
                    rotate: [-12, 12, -6, 6, 0],
                    scale: 1.15,
                    transition: { duration: 0.45, ease: 'easeInOut' }
                  }
            }
            className="absolute inset-0 flex items-center justify-center text-indigo-400"
          >
            <Moon className={iconSize} />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.button>
  );
};

// ============================================================================
// 2. CZYSZCZONE ZNAKI ZAPYTANIA "?" BEZ WEWNĘTRZNEGO KÓŁKA Z MIKRO-ANIMACJĄ
// ============================================================================
interface CleanQuestionMarkBtnProps {
  isOpen?: boolean;
  onClick: () => void;
  title?: string;
  className?: string;
  size?: 'sm' | 'fixed-9' | 'md' | 'lg';
}

export const CleanQuestionMarkBtn: React.FC<CleanQuestionMarkBtnProps> = ({
  isOpen = false,
  onClick,
  title = 'Informacje i pomoc',
  className = '',
  size = 'md'
}) => {
  const [drawKey, setDrawKey] = useState(0);
  const { instant, reduced } = useIconMotion();
  const btnSize =
    size === 'sm'
      ? 'w-8 h-8 sm:w-9 sm:h-9'
      : size === 'fixed-9'
      ? 'w-9 h-9'
      : size === 'lg'
      ? 'w-10 h-10'
      : 'w-9 h-9 sm:w-10 sm:h-10';
  const iconSize =
    size === 'sm'
      ? 'w-3.5 h-3.5 sm:w-4 sm:h-4'
      : size === 'fixed-9'
      ? 'w-4 h-4'
      : size === 'lg'
      ? 'w-[18px] h-[18px]'
      : 'w-4 h-4 sm:w-[18px] sm:h-[18px]';

  return (
    <motion.button
      type="button"
      onClick={onClick}
      onMouseEnter={() => {
        if (!instant && !reduced) {
          setDrawKey((k) => k + 1);
        }
      }}
      className={`relative ${btnSize} rounded-full flex items-center justify-center transition-colors duration-200 smoked-liquid-glass backdrop-blur-2xl border cursor-pointer select-none overflow-hidden flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/70 ${
        isOpen
          ? 'z-[51] bg-indigo-500/25 text-white border-indigo-400/65 shadow-[0_8px_24px_rgba(79,70,229,0.28),inset_0_1px_1.5px_rgba(255,255,255,0.3)] ring-1 ring-indigo-400/35'
          : 'bg-white/[0.07] hover:bg-white/[0.15] text-slate-100 hover:text-white border-white/15 hover:border-white/30 shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.22)]'
      } ${className}`}
      title={title}
      aria-label={title}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
    >
      <svg
        key={drawKey}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={`block ${iconSize} text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]`}
      >
        <motion.path
          d="M 9 9 C 9 6.8 10.3 5 12 5 C 13.8 5 15.2 6.5 15.2 8.3 C 15.2 10.3 13.8 11.4 12.5 12.6 C 12.1 13 12 13.5 12 14.5"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={instant || reduced || drawKey === 0 ? { pathLength: 1 } : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={instant ? { duration: 0 } : reduced ? { duration: 0.12 } : { duration: 0.45, ease: 'easeInOut' }}
        />
        <motion.circle
          cx="12"
          cy="18.5"
          r="1.35"
          fill="currentColor"
          initial={instant || reduced || drawKey === 0 ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={
            instant
              ? { duration: 0 }
              : reduced
              ? { duration: 0.12 }
              : { duration: 0.2, delay: drawKey === 0 ? 0 : 0.35, ease: 'easeOut' }
          }
        />
      </svg>
    </motion.button>
  );
};

// ============================================================================
// 3. PRZYCISK WYŚLIJ Z PEŁNYM CYKLEM ODLOTU I PRZYLOTU SAMOLOTU
// - Hover: ikonka wysuwa się w przód w kierunku wysyłania (przygotowanie)
// - Click / Send: 1. Stary samolot odlatuje w prawy górny róg (odlot)
//                 2. Nowy samolot natychmiast przylatuje z lewego dołu i ląduje w centrum (przylot)
// - Dokończenie animacji: Dopiero po pełnym przylocie samolotu przycisk zmienia się w kwadrat zatrzymania
// ============================================================================
interface AnimatedSendButtonProps {
  disabled?: boolean;
  isLoading?: boolean;
  isSending?: boolean;
  isSendingTrigger?: boolean;
  onFlightComplete?: () => void;
  onClick?: (e: React.MouseEvent) => void;
  className?: string;
}

export const AnimatedSendButton: React.FC<AnimatedSendButtonProps> = ({
  disabled = false,
  isLoading = false,
  isSending = false,
  isSendingTrigger = false,
  onFlightComplete,
  onClick,
  className = ''
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const [flightPhase, setFlightPhase] = useState<'idle' | 'flying-out' | 'flying-in'>('idle');
  const { instant, reduced } = useIconMotion();

  useEffect(() => {
    if (isSending || isSendingTrigger) {
      if (instant || reduced) {
        const quickTimer = setTimeout(() => {
          setFlightPhase('idle');
          onFlightComplete?.();
        }, instant ? 0 : 120);
        return () => clearTimeout(quickTimer);
      }

      setFlightPhase('flying-out');

      const inTimer = setTimeout(() => {
        setFlightPhase('flying-in');
      }, 200);

      const completeTimer = setTimeout(() => {
        setFlightPhase('idle');
        onFlightComplete?.();
      }, 480);

      return () => {
        clearTimeout(inTimer);
        clearTimeout(completeTimer);
      };
    }
  }, [isSending, isSendingTrigger, onFlightComplete, instant, reduced]);

  const handleClick = (e: React.MouseEvent) => {
    if (disabled || isLoading || flightPhase !== 'idle') return;
    if (instant || reduced) {
      onFlightComplete?.();
      onClick?.(e);
      return;
    }
    setFlightPhase('flying-out');

    setTimeout(() => {
      setFlightPhase('flying-in');
    }, 200);

    setTimeout(() => {
      setFlightPhase('idle');
      onFlightComplete?.();
    }, 480);

    onClick?.(e);
  };

  return (
    <button
      type="submit"
      disabled={disabled || isLoading}
      onClick={handleClick}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`relative w-9 h-9 rounded-full bg-indigo-600/75 hover:bg-indigo-500/90 disabled:opacity-30 disabled:cursor-not-allowed text-white flex items-center justify-center border border-indigo-400/40 backdrop-blur-[24px] shadow-lg shadow-indigo-950/40 transition-all shrink-0 overflow-hidden cursor-pointer active:scale-95 ${className}`}
      aria-label="Wyślij wiadomość"
    >
      <AnimatePresence mode="wait" initial={false}>
        {flightPhase === 'flying-out' ? (
          <motion.div
            key="plane-fly-out"
            initial={{ x: isHovered ? 2.5 : 0, y: isHovered ? -2.5 : 0, opacity: 1, scale: 1 }}
            animate={{ x: 26, y: -26, opacity: 0, scale: 0.35 }}
            transition={{ duration: 0.20, ease: 'easeIn' }}
            className="flex items-center justify-center pointer-events-none"
          >
            <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </motion.div>
        ) : flightPhase === 'flying-in' ? (
          <motion.div
            key="plane-fly-in"
            initial={{ x: -24, y: 24, opacity: 0, scale: 0.45 }}
            animate={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            transition={{
              type: 'spring',
              stiffness: 380,
              damping: 24,
              mass: 0.8
            }}
            className="flex items-center justify-center pointer-events-none"
          >
            <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </motion.div>
        ) : (
          <motion.div
            key="plane-idle"
            initial={{ opacity: 1, scale: 1 }}
            animate={
              instant || reduced
                ? { x: 0, y: 0, scale: 1, opacity: isHovered && !disabled ? 0.9 : 1 }
                : {
                    x: isHovered && !disabled ? 2.5 : 0,
                    y: isHovered && !disabled ? -2.5 : 0,
                    scale: isHovered && !disabled ? 1.06 : 1,
                    opacity: 1
                  }
            }
            transition={instant ? { duration: 0 } : reduced ? { duration: 0.12 } : { duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="flex items-center justify-center pointer-events-none"
          >
            <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </motion.div>
        )}
      </AnimatePresence>
    </button>
  );
};

// ============================================================================
// 4. FISZKI: 3 SPADAJĄCE KARTY UKŁADAJĄCE SIĘ W STOS (NA HOVER DLA NIEAKTYWNYCH)
// ============================================================================
interface FallingCardsIconProps {
  isActive?: boolean;
  isHovered?: boolean;
  className?: string;
}

export const FallingCardsIcon: React.FC<FallingCardsIconProps> = ({
  isActive = false,
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const { instant, reduced } = useIconMotion();
  // Jeśli zakładka jest aktywna lub ruch ograniczony, pokazujemy stabilną ikonę
  if (isActive || instant || reduced) {
    return <Layers className={className} />;
  }

  return (
    <div className="relative w-4 h-4 flex items-center justify-center overflow-visible">
      {isHovered ? (
        <div className="relative w-4 h-4">
          {/* Karta 1 - spód */}
          <motion.div
            initial={{ y: -14, opacity: 0, rotate: -18, scale: 0.7 }}
            animate={{ y: 2, opacity: 0.8, rotate: -8, scale: 0.85 }}
            transition={{ duration: 0.22, delay: 0.02, type: 'spring', stiffness: 350, damping: 20 }}
            className="absolute inset-0 rounded-[2px] bg-indigo-400 border border-indigo-200/50 shadow-sm"
          />
          {/* Karta 2 - środek */}
          <motion.div
            initial={{ y: -16, opacity: 0, rotate: 14, scale: 0.75 }}
            animate={{ y: 0, opacity: 0.9, rotate: 6, scale: 0.9 }}
            transition={{ duration: 0.24, delay: 0.08, type: 'spring', stiffness: 350, damping: 20 }}
            className="absolute inset-0 rounded-[2px] bg-purple-400 border border-purple-200/50 shadow-sm"
          />
          {/* Karta 3 - góra (główna) */}
          <motion.div
            initial={{ y: -18, opacity: 0, rotate: 0, scale: 0.8 }}
            animate={{ y: -2, opacity: 1, rotate: 0, scale: 0.95 }}
            transition={{ duration: 0.26, delay: 0.14, type: 'spring', stiffness: 350, damping: 20 }}
            className="absolute inset-0 rounded-[2px] bg-white border border-slate-300 shadow-md flex items-center justify-center"
          >
            <div className="w-2 h-0.5 bg-indigo-600 rounded-full" />
          </motion.div>
        </div>
      ) : (
        <Layers className={className} />
      )}
    </div>
  );
};

// ============================================================================
// 5. FOLDER KATEGORII: OTWIERA SIĘ NA HOVER, ZOSTAJE OTWARTY, ZAMYKA SIĘ PO OPUSZCZIU
// - Jeśli aktywny: zawsze otwarty (FolderOpen)
// - Jeśli nieaktywny: domyślnie zamknięty (Folder), po najechaniu płynnie się otwiera i wysuwa kartkę
// ============================================================================
interface AnimatedFolderIconProps {
  isActive?: boolean;
  isHovered?: boolean;
  className?: string;
}

export const AnimatedFolderIcon: React.FC<AnimatedFolderIconProps> = ({
  isActive = false,
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const { instant, reduced } = useIconMotion();
  if (isActive) {
    return <FolderOpen className={`${className} text-indigo-300`} />;
  }

  if (instant || reduced) {
    return isHovered ? (
      <FolderOpen className={`${className} ${reduced ? 'transition-opacity duration-150 ' : ''}text-indigo-400`} />
    ) : (
      <Folder className={`${className} ${reduced ? 'transition-opacity duration-150' : ''}`} />
    );
  }

  const shouldBeOpen = isHovered;

  return (
    <div className="relative w-4 h-4 flex items-center justify-center overflow-visible">
      {shouldBeOpen ? (
        <motion.div
          initial={{ scale: 0.85, rotate: -4 }}
          animate={{ scale: 1.05, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 400, damping: 22 }}
          className="relative flex items-center justify-center"
        >
          {/* Kartka wysuwająca się z wnętrza otwieranego folderu */}
          <motion.div
            initial={{ y: 2, opacity: 0, scale: 0.6 }}
            animate={{ y: -4, opacity: 1, scale: 0.75 }}
            transition={{ duration: 0.2, delay: 0.05 }}
            className="absolute -top-1 w-2.5 h-3 rounded-[1px] bg-white border border-indigo-300 shadow-sm z-0"
          />
          <FolderOpen className={`${className} relative z-10 text-indigo-400`} />
        </motion.div>
      ) : (
        <motion.div
          initial={{ scale: 1.05 }}
          animate={{ scale: 1 }}
          transition={{ duration: 0.18 }}
        >
          <Folder className={className} />
        </motion.div>
      )}
    </div>
  );
};

// ============================================================================
// 6. CELE: RYSOWANIE KÓŁKA LINIĄ + POJAWIAJĄCY SIĘ FISTASZEK (CHECKMARK)
// ============================================================================
interface AnimatedTargetCheckIconProps {
  isActive?: boolean;
  isHovered?: boolean;
  className?: string;
}

export const AnimatedTargetCheckIcon: React.FC<AnimatedTargetCheckIconProps> = ({
  isActive = false,
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const { instant, reduced } = useIconMotion();
  if (isActive || instant || reduced) {
    return <Target className={className} />;
  }

  return (
    <div className="relative w-4 h-4 flex items-center justify-center">
      {isHovered ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
        >
          {/* Rysujące się kółko */}
          <motion.circle
            cx="12"
            cy="12"
            r="9"
            initial={{ pathLength: 0, opacity: 0.3 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            stroke="currentColor"
          />
          {/* Wyskakujący fistaszek w środku */}
          <motion.path
            d="M8.5 12.5l2.5 2.5 5-5"
            initial={{ pathLength: 0, scale: 0.5, opacity: 0 }}
            animate={{ pathLength: 1, scale: 1, opacity: 1 }}
            transition={{ duration: 0.25, delay: 0.25, ease: 'backOut' }}
            stroke="#10b981"
            strokeWidth="3"
          />
        </svg>
      ) : (
        <Target className={className} />
      )}
    </div>
  );
};

// ============================================================================
// 6B. BŁĘDY: RYSOWANIE KÓŁKA LINIĄ + POJAWIAJĄCY SIĘ CZERWONY X W ŚRODKU
// ============================================================================
interface AnimatedMistakeCrossIconProps {
  isActive?: boolean;
  isHovered?: boolean;
  className?: string;
}

export const AnimatedMistakeCrossIcon: React.FC<AnimatedMistakeCrossIconProps> = ({
  isActive = false,
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const { instant, reduced } = useIconMotion();
  if (instant || reduced) {
    return <AlertCircle className={className} />;
  }

  return (
    <div className="relative w-4 h-4 flex items-center justify-center">
      {isHovered ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
        >
          {/* Rysujące się kółko */}
          <motion.circle
            cx="12"
            cy="12"
            r="9"
            initial={{ pathLength: 0, opacity: 0.3 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            stroke="currentColor"
          />
          {/* Pojawiający się czerwony X w środku */}
          <motion.path
            d="M9 9l6 6"
            initial={{ pathLength: 0, scale: 0.5, opacity: 0 }}
            animate={{ pathLength: 1, scale: 1, opacity: 1 }}
            transition={{ duration: 0.2, delay: 0.22, ease: 'backOut' }}
            stroke="#f43f5e"
            strokeWidth="3"
          />
          <motion.path
            d="M15 9l-6 6"
            initial={{ pathLength: 0, scale: 0.5, opacity: 0 }}
            animate={{ pathLength: 1, scale: 1, opacity: 1 }}
            transition={{ duration: 0.2, delay: 0.32, ease: 'backOut' }}
            stroke="#f43f5e"
            strokeWidth="3"
          />
        </svg>
      ) : (
        <AlertCircle className={className} />
      )}
    </div>
  );
};

// ============================================================================
// 6C. OPANOWANE / UKOŃCZONE: RYSOWANIE KÓŁKA LINIĄ + SZMARAGDOWY FISTASZEK
// ============================================================================
interface AnimatedMasteredCheckIconProps {
  isActive?: boolean;
  isHovered?: boolean;
  className?: string;
}

export const AnimatedMasteredCheckIcon: React.FC<AnimatedMasteredCheckIconProps> = ({
  isActive = false,
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const { instant, reduced } = useIconMotion();
  if (instant || reduced) {
    return <CheckCircle2 className={className} />;
  }

  return (
    <div className="relative w-4 h-4 flex items-center justify-center">
      {isHovered ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
        >
          <motion.circle
            cx="12"
            cy="12"
            r="9"
            initial={{ pathLength: 0, opacity: 0.3 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            stroke="currentColor"
          />
          <motion.path
            d="M8.5 12.5l2.5 2.5 5-5"
            initial={{ pathLength: 0, scale: 0.5, opacity: 0 }}
            animate={{ pathLength: 1, scale: 1, opacity: 1 }}
            transition={{ duration: 0.25, delay: 0.22, ease: 'backOut' }}
            stroke="#10b981"
            strokeWidth="3"
          />
        </svg>
      ) : (
        <CheckCircle2 className={className} />
      )}
    </div>
  );
};

// ============================================================================
// 7. STATYSTYKI: ROSNĄCE SŁUPKI WYKRESU (ANIMACJA KRESEK)
// ============================================================================
interface AnimatedStatsBarsIconProps {
  isActive?: boolean;
  isHovered?: boolean;
  className?: string;
}

export const AnimatedStatsBarsIcon: React.FC<AnimatedStatsBarsIconProps> = ({
  isActive = false,
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const { instant, reduced } = useIconMotion();
  if (isActive || instant || reduced) {
    return <BarChart2 className={className} />;
  }

  return (
    <div className="relative w-4 h-4 flex items-center justify-center">
      {isHovered ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
        >
          {/* Słupek 1 */}
          <motion.line
            x1="18"
            y1="20"
            x2="18"
            y2="10"
            initial={{ y2: 20 }}
            animate={{ y2: [20, 8, 10] }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
          />
          {/* Słupek 2 */}
          <motion.line
            x1="12"
            y1="20"
            x2="12"
            y2="4"
            initial={{ y2: 20 }}
            animate={{ y2: [20, 3, 4] }}
            transition={{ duration: 0.35, delay: 0.06, ease: 'easeOut' }}
          />
          {/* Słupek 3 */}
          <motion.line
            x1="6"
            y1="20"
            x2="6"
            y2="14"
            initial={{ y2: 20 }}
            animate={{ y2: [20, 12, 14] }}
            transition={{ duration: 0.3, delay: 0.12, ease: 'easeOut' }}
          />
        </svg>
      ) : (
        <BarChart2 className={className} />
      )}
    </div>
  );
};

// ============================================================================
// 8. CZAS NAUKI: OBRACAJĄCE SIĘ WSKAZÓWKI ZEGARA WOKÓŁ ŚRODKA TARCZY (12, 12)
// ============================================================================
interface AnimatedClockIconProps {
  isActive?: boolean;
  isHovered?: boolean;
  className?: string;
}

export const AnimatedClockIcon: React.FC<AnimatedClockIconProps> = ({
  isActive = false,
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const { instant, reduced } = useIconMotion();
  return (
    <div className="relative w-4 h-4 flex items-center justify-center">
      {isHovered && !isActive && !instant && !reduced ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
        >
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="1" fill="currentColor" />
          {/* Wskazówka minutowa — obrót wokół środka (12, 12) */}
          <line x1="12" y1="12" x2="12" y2="6.2">
            <animateTransform
              attributeName="transform"
              type="rotate"
              from="0 12 12"
              to="360 12 12"
              dur="0.55s"
              repeatCount="1"
            />
          </line>
          {/* Wskazówka godzinowa — obrót wokół środka (12, 12) */}
          <line x1="12" y1="12" x2="15.8" y2="12">
            <animateTransform
              attributeName="transform"
              type="rotate"
              from="0 12 12"
              to="90 12 12"
              dur="0.55s"
              repeatCount="1"
            />
          </line>
        </svg>
      ) : (
        <Clock className={className} />
      )}
    </div>
  );
};

// ============================================================================
// 9. TUTOR MAYA: PULSUJĄCE FALE DŹWIĘKOWE / ISKRY
// ============================================================================
interface AnimatedTutorMayaIconProps {
  isActive?: boolean;
  isHovered?: boolean;
  className?: string;
}

export const AnimatedTutorMayaIcon: React.FC<AnimatedTutorMayaIconProps> = ({
  isActive = false,
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const { instant, reduced } = useIconMotion();
  if (isActive) {
    return <MayaHeadIcon className={className} />;
  }

  if (instant || reduced) {
    return (
      <div className={`relative w-4 h-4 flex items-center justify-center ${reduced ? 'transition-colors duration-150' : ''} ${isHovered && !instant ? 'text-purple-400' : ''}`}>
        <MayaHeadIcon className={className} />
      </div>
    );
  }

  return (
    <div className="relative w-4 h-4 flex items-center justify-center">
      {isHovered ? (
        <motion.div
          animate={{
            scale: [1, 1.2, 1],
            rotate: [0, -8, 8, 0]
          }}
          transition={{ duration: 0.45, ease: 'easeInOut' }}
          className="text-purple-400"
        >
          <MayaHeadIcon className={className} />
        </motion.div>
      ) : (
        <MayaHeadIcon className={className} />
      )}
    </div>
  );
};

// ============================================================================
// 10. QUIZY: OBRÓT / FLIP PUZZLA
// ============================================================================
interface AnimatedQuizIconProps {
  isActive?: boolean;
  isHovered?: boolean;
  className?: string;
}

export const AnimatedQuizIcon: React.FC<AnimatedQuizIconProps> = ({
  isActive = false,
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const { instant, reduced } = useIconMotion();
  if (isActive) {
    return <Puzzle className={className} />;
  }

  if (instant || reduced) {
    return (
      <div className={`relative w-4 h-4 flex items-center justify-center ${reduced ? 'transition-colors duration-150' : ''} ${isHovered && !instant ? 'text-amber-400' : ''}`}>
        <Puzzle className={className} />
      </div>
    );
  }

  return (
    <div className="relative w-4 h-4 flex items-center justify-center">
      {isHovered ? (
        <motion.div
          animate={{
            rotateY: [0, 180, 360],
            scale: [1, 1.15, 1]
          }}
          transition={{ duration: 0.5, ease: 'easeInOut' }}
          className="text-amber-400"
        >
          <Puzzle className={className} />
        </motion.div>
      ) : (
        <Puzzle className={className} />
      )}
    </div>
  );
};

// ============================================================================
// 11. POSTĘPY: ROSNĄCA FALUJĄCA STRZAŁKA TRENDU
// ============================================================================
interface AnimatedProgressIconProps {
  isActive?: boolean;
  isHovered?: boolean;
  className?: string;
}

export const AnimatedProgressIcon: React.FC<AnimatedProgressIconProps> = ({
  isActive = false,
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const { instant, reduced } = useIconMotion();
  if (isActive) {
    return <TrendingUp className={className} />;
  }

  if (instant || reduced) {
    return (
      <div className={`relative w-4 h-4 flex items-center justify-center ${reduced ? 'transition-colors duration-150' : ''} ${isHovered && !instant ? 'text-teal-400' : ''}`}>
        <TrendingUp className={className} />
      </div>
    );
  }

  return (
    <div className="relative w-4 h-4 flex items-center justify-center">
      {isHovered ? (
        <motion.div
          animate={{
            x: [0, 2, 0],
            y: [0, -2, 0],
            scale: [1, 1.15, 1]
          }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="text-teal-400"
        >
          <TrendingUp className={className} />
        </motion.div>
      ) : (
        <TrendingUp className={className} />
      )}
    </div>
  );
};

// ============================================================================
// 12. PROFIL / UŻYTKOWNIK: SUBTELNY UKŁON / ENERGETYNY POP
// ============================================================================
interface AnimatedUserIconProps {
  isActive?: boolean;
  isHovered?: boolean;
  className?: string;
}

export const AnimatedUserIcon: React.FC<AnimatedUserIconProps> = ({
  isActive = false,
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const { instant, reduced } = useIconMotion();
  if (isActive) {
    return <User className={className} />;
  }

  if (instant || reduced) {
    return (
      <div className={`relative w-4 h-4 flex items-center justify-center ${reduced ? 'transition-colors duration-150' : ''} ${isHovered && !instant ? 'text-indigo-400' : ''}`}>
        <User className={className} />
      </div>
    );
  }

  return (
    <div className="relative w-4 h-4 flex items-center justify-center">
      {isHovered ? (
        <motion.div
          animate={{
            y: [0, -2, 0],
            scale: [1, 1.15, 1],
            rotate: [0, -6, 6, 0]
          }}
          transition={{ duration: 0.45, ease: 'easeInOut' }}
          className="text-indigo-400"
        >
          <User className={className} />
        </motion.div>
      ) : (
        <User className={className} />
      )}
    </div>
  );
};

// ============================================================================
// 13. EDUKACJA (CZAPKA ABSOLWENTA): KOŁYSANIE / RZUT CZAPKĄ
// ============================================================================
interface AnimatedEducationIconProps {
  isActive?: boolean;
  isHovered?: boolean;
  className?: string;
}

export const AnimatedEducationIcon: React.FC<AnimatedEducationIconProps> = ({
  isActive = false,
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const { instant, reduced } = useIconMotion();
  if (isActive) {
    return <GraduationCap className={className} />;
  }

  if (instant || reduced) {
    return (
      <div className={`relative w-4 h-4 flex items-center justify-center ${reduced ? 'transition-colors duration-150' : ''} ${isHovered && !instant ? 'text-amber-400' : ''}`}>
        <GraduationCap className={className} />
      </div>
    );
  }

  return (
    <div className="relative w-4 h-4 flex items-center justify-center">
      {isHovered ? (
        <motion.div
          animate={{
            rotate: [0, -12, 12, -6, 0],
            scale: [1, 1.15, 1],
            y: [0, -3, 0]
          }}
          transition={{ duration: 0.5, ease: 'easeInOut' }}
          className="text-amber-400"
        >
          <GraduationCap className={className} />
        </motion.div>
      ) : (
        <GraduationCap className={className} />
      )}
    </div>
  );
};

// ============================================================================
// 14. ANIMOWANY KOSZ: OTWIERAJĄCA SIĘ POKRYWA PO NAJECHANIU
// ============================================================================
interface AnimatedTrashIconProps {
  isHovered?: boolean;
  className?: string;
}

export const AnimatedTrashIcon: React.FC<AnimatedTrashIconProps> = ({
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const { instant, reduced } = useIconMotion();
  const prefersReducedMotion = instant || reduced;

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} overflow-visible`}
    >
      {/* Pokrywa kosza — podnosi się i uchyla płynnie po najechaniu na przycisk kosza (szanuje prefersReducedMotion) */}
      <g
        className={`origin-[5px_6px] motion-reduce:transition-none motion-reduce:transform-none ${
          prefersReducedMotion
            ? instant
              ? 'transition-none'
              : 'transition-opacity duration-150'
            : `transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                isHovered
                  ? '-translate-y-[2.5px] -rotate-[18deg]'
                  : 'group-hover/trash:-translate-y-[2.5px] group-hover/trash:-rotate-[18deg]'
              }`
        }`}
      >
        <path d="M3 6h18" />
        <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      </g>
      {/* Korpus kosza */}
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <line x1="10" y1="11" x2="10" y2="17" />
      <line x1="14" y1="11" x2="14" y2="17" />
    </svg>
  );
};

// ============================================================================
// 15. ANIMOWANA IKONA KREATORA PLANU (ARKUSZ DOKUMENTU Z RYSUJĄCYMI SIĘ LINIAMI I PLUSEM)
// - Wygląd: elegancki arkusz papieru z zaokrąglonymi rogami, 3 liniami tekstu i symbolem plus
// - Animacja: linie płynnie rysują się (strokeDashoffset) na hover / active
// ============================================================================
interface AnimatedPlanCreatorIconProps {
  isActive?: boolean;
  isHovered?: boolean;
  className?: string;
}

export const AnimatedPlanCreatorIcon: React.FC<AnimatedPlanCreatorIconProps> = ({
  isActive = false,
  isHovered = false,
  className = 'w-4 h-4'
}) => {
  const animate = isActive || isHovered;
  const { instant, reduced } = useIconMotion();
  const lineTransition = (delay: number, dur: number) =>
    instant
      ? { duration: 0 }
      : reduced
      ? { duration: 0.12, ease: 'easeOut' as const }
      : { duration: dur, ease: [0.16, 1, 0.3, 1] as const, delay };

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} shrink-0 overflow-visible`}
    >
      {/* Kontur kartki papieru ze zagiętym rogiem */}
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />

      {/* Rysujące się poziome linie tekstu - wyraźne na całą szerokość arkusza */}
      <motion.line
        x1="8"
        y1="12"
        x2="16"
        y2="12"
        initial={false}
        animate={{
          pathLength: instant || reduced ? 1 : animate ? 1 : 0.35,
          opacity: animate ? 1 : 0.6
        }}
        transition={lineTransition(0, 0.38)}
      />
      <motion.line
        x1="8"
        y1="15"
        x2="16"
        y2="15"
        initial={false}
        animate={{
          pathLength: instant || reduced ? 1 : animate ? 1 : 0.25,
          opacity: animate ? 1 : 0.5
        }}
        transition={lineTransition(0.04, 0.42)}
      />
      <motion.line
        x1="8"
        y1="18"
        x2="13"
        y2="18"
        initial={false}
        animate={{
          pathLength: instant || reduced ? 1 : animate ? 1 : 0.2,
          opacity: animate ? 1 : 0.45
        }}
        transition={lineTransition(0.08, 0.46)}
      />
    </svg>
  );
};

// ============================================================================
// 16. KOŁOWY PRZYCISK ZALICZENIA KROKU (ANIMATED CIRCULAR CHECKMARK)
// - Czysty, okrągły komponent Liquid Glass
// - Checkmark SVG rysuje się płynnie wektorem (pathLength 0 -> 1)
// - Brak nachalnego confetti
// - Pełna dostępność (role="checkbox", aria-checked, keyboard support)
// ============================================================================
interface AnimatedCircularCheckmarkProps {
  checked?: boolean;
  isCompleted?: boolean;
  onChange?: (checked: boolean) => void;
  stepNumber?: number;
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  disabled?: boolean;
}

export const AnimatedCircularCheckmark: React.FC<AnimatedCircularCheckmarkProps> = ({
  checked = false,
  isCompleted,
  onChange = () => {},
  stepNumber,
  label,
  size = 'md',
  className = '',
  disabled = false
}) => {
  const isChecked = isCompleted !== undefined ? isCompleted : checked;
  const [isHovered, setIsHovered] = useState(false);
  const { instant, reduced } = useIconMotion();

  const sizeClasses = {
    sm: 'w-6 h-6 text-xs',
    md: 'w-7 h-7 sm:w-8 sm:h-8 text-xs sm:text-sm',
    lg: 'w-9 h-9 sm:w-10 sm:h-10 text-sm sm:text-base'
  }[size];

  const iconSizes = {
    sm: 'w-3.5 h-3.5',
    md: 'w-4 h-4',
    lg: 'w-5 h-5'
  }[size];

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={isChecked}
      aria-label={label || (checked ? `Krok ${stepNumber || ''} zaliczony` : `Zalicz krok ${stepNumber || ''}`)}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`relative rounded-full flex items-center justify-center font-bold shrink-0 transition-all duration-300 select-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 ${sizeClasses} ${
        checked
          ? 'bg-emerald-500/25 border border-emerald-400/60 text-emerald-300 shadow-[inset_0_1px_1px_rgba(255,255,255,0.25),0_0_14px_rgba(16,185,129,0.35)]'
          : 'bg-slate-900/60 border border-white/15 text-slate-300 hover:border-emerald-400/40 hover:text-white hover:bg-slate-800/80'
      } ${className}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        {checked ? (
          <motion.svg
            key="checked"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`${iconSizes} text-emerald-300 drop-shadow-[0_0_6px_rgba(52,211,153,0.6)]`}
            initial={instant ? false : reduced ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
            animate={instant || reduced ? { scale: 1, opacity: 1 } : { scale: 1, opacity: 1 }}
            exit={instant ? { opacity: 0 } : reduced ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
            transition={instant ? { duration: 0 } : reduced ? { duration: 0.12 } : { duration: 0.2 }}
          >
            <motion.path
              d="M20 6L9 17L4 12"
              initial={instant || reduced ? { pathLength: 1 } : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={
                instant
                  ? { duration: 0 }
                  : reduced
                  ? { duration: 0.12 }
                  : {
                      duration: 0.35,
                      ease: [0.16, 1, 0.3, 1]
                    }
              }
            />
          </motion.svg>
        ) : (
          <motion.span
            key="number"
            initial={instant ? false : reduced ? { opacity: 0 } : { scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={instant ? { opacity: 0 } : reduced ? { opacity: 0 } : { scale: 0.8, opacity: 0 }}
            transition={instant ? { duration: 0 } : reduced ? { duration: 0.12 } : { duration: 0.15 }}
            className="flex items-center justify-center"
          >
            {isHovered ? (
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`${iconSizes} text-emerald-400/70`}
              >
                <path d="M20 6L9 17L4 12" strokeDasharray="24" strokeDashoffset="0" opacity="0.6" />
              </svg>
            ) : (
              <span>{stepNumber !== undefined ? stepNumber : ''}</span>
            )}
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
};

// ============================================================================
// 19. ANIMOWANA IKONA HISTORII (CZYTELNY ZEGAR ZE STRZAŁKĄ COFANIA I RUCHEM WSTECZ WSKAZÓWEK)
// - Pogrubione kontury zegara i wskazówek dla pełnej czytelności w przycisku kołowym
// - Bez znikania czy rysowania „do przodu”: na hover/fokus strzałka wraz ze wskazówkami
//   płynnie i spokojnie cofa się do połowy obrotu (-180° / -75° przeciwnie do ruchu wskazówek)
// ============================================================================
interface AnimatedHistoryReverseIconProps {
  isHovered?: boolean;
  isFocused?: boolean;
  className?: string;
}

export const AnimatedHistoryReverseIcon: React.FC<AnimatedHistoryReverseIconProps> = ({
  isHovered = false,
  isFocused = false,
  className = 'w-5 h-5'
}) => {
  const { instant, reduced } = useIconMotion();
  const prefersReducedMotion = instant || reduced;
  const isHighlighted = (isHovered || isFocused) && !prefersReducedMotion;

  const rewindTransition = {
    duration: prefersReducedMotion ? 0 : 0.72,
    ease: [0.37, 0, 0.63, 1] as const
  };

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} shrink-0`}
      aria-hidden="true"
    >
      {/* Grupa tarczy i strzałki cofania: stale widoczna, spokojnie cofa się do połowy obrotu (-180°) */}
      <motion.g
        style={{ transformOrigin: '50% 50%', transformBox: 'view-box' }}
        initial={false}
        animate={{ rotate: isHighlighted ? -180 : 0 }}
        transition={rewindTransition}
      >
        <rect x="0" y="0" width="24" height="24" fill="none" stroke="none" />
        <path d="M2.8 12a9.2 9.2 0 1 0 9.2-9.2 9.6 9.6 0 0 0-6.85 2.85L2.95 7.9" />
        <path d="M2.8 3.1v4.9h4.9" />
      </motion.g>

      {/* Wskazówka minutowa cofająca się spokojnie do połowy obrotu (-180°) razem ze strzałką */}
      <motion.g
        style={{ transformOrigin: '50% 50%', transformBox: 'view-box' }}
        initial={false}
        animate={{ rotate: isHighlighted ? -180 : 0 }}
        transition={rewindTransition}
      >
        <rect x="0" y="0" width="24" height="24" fill="none" stroke="none" />
        <line x1="12" y1="12" x2="12" y2="6.3" strokeWidth="2.4" />
      </motion.g>

      {/* Wskazówka godzinowa cofająca się płynnie wstecz (-75°) wokół centrum (12, 12) */}
      <motion.g
        style={{ transformOrigin: '50% 50%', transformBox: 'view-box' }}
        initial={false}
        animate={{ rotate: isHighlighted ? -75 : 0 }}
        transition={rewindTransition}
      >
        <rect x="0" y="0" width="24" height="24" fill="none" stroke="none" />
        <line x1="12" y1="12" x2="15.8" y2="14.1" strokeWidth="2.4" />
      </motion.g>

      {/* Wyraźna oś środkowa zegara */}
      <circle cx="12" cy="12" r="1.25" fill="currentColor" stroke="none" />
    </svg>
  );
};
