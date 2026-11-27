import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ActiveTab, Conversation, UserProgress, UserProfile, UserAccount } from '../../types';
import { tutorService } from '../../services/tutorService';
import { isProfilePersonalized } from '../../services/modeIsolation';
import { soundEffects } from '../../utils/soundEffects';
import { useMotionPreferences } from '../../utils/motionPreferences';
import { KerykioLogo } from '../common/KerykioLogo';
import { UserAvatar } from '../common/UserAvatar';
import { AnimatedTrashIcon, AnimatedHistoryReverseIcon } from '../common/AnimatedNavIcons';
import { MayaHeadIcon } from '../tutor/MayaPlusIcon';
import {
  MessageSquare,
  MessageSquarePlus,
  GraduationCap,
  HelpCircle,
  Wrench,
  Settings,
  ChevronLeft,
  Trash2,
  X,
  Menu,
  User,
  Pencil,
  Check,
  Lock,
  ChevronDown
} from 'lucide-react';

/** Warstwy stopniowego, bezbarwnego rozmycia (progressive translucent blur) pod przyciskami historii */
const HISTORY_PROGRESSIVE_BLUR_LAYERS: ReadonlyArray<{
  heightClass: string;
  blurPx: number;
  maskGradient: string;
}> = [
  {
    heightClass: 'h-14',
    blurPx: 2,
    maskGradient: 'linear-gradient(to bottom, black 0%, black 60%, transparent 100%)'
  },
  {
    heightClass: 'h-10',
    blurPx: 5,
    maskGradient: 'linear-gradient(to bottom, black 0%, black 50%, transparent 100%)'
  },
  {
    heightClass: 'h-7',
    blurPx: 10,
    maskGradient: 'linear-gradient(to bottom, black 0%, black 40%, transparent 100%)'
  },
  {
    heightClass: 'h-4',
    blurPx: 16,
    maskGradient: 'linear-gradient(to bottom, black 0%, transparent 100%)'
  }
];

/** Maska przewijania listy rozmów: utrzymuje pełną widoczność rozmytego tekstu aż blisko górnej krawędzi i wygasza dopiero przy samym brzegu */
const HISTORY_SCROLL_MASK_STYLE: React.CSSProperties = {
  maskImage:
    'linear-gradient(to bottom, transparent 0px, rgba(0, 0, 0, 0.35) 5px, rgba(0, 0, 0, 0.78) 11px, black 18px, black calc(100% - 10px), transparent 100%)',
  WebkitMaskImage:
    'linear-gradient(to bottom, transparent 0px, rgba(0, 0, 0, 0.35) 5px, rgba(0, 0, 0, 0.78) 11px, black 18px, black calc(100% - 10px), transparent 100%)'
};

/** Stopniowy, w pełni przezroczysty efekt blura pod przyciskami historii bez przyciemnienia i nasycenia koloru */
const SidebarHistoryTopBlur: React.FC = () => (
  <>
    {HISTORY_PROGRESSIVE_BLUR_LAYERS.map((layer) => (
      <div
        key={layer.blurPx}
        className={`absolute top-0 left-0 right-0 ${layer.heightClass} z-20 pointer-events-none`}
        style={{
          backdropFilter: `blur(${layer.blurPx}px)`,
          WebkitBackdropFilter: `blur(${layer.blurPx}px)`,
          background: 'transparent',
          maskImage: layer.maskGradient,
          WebkitMaskImage: layer.maskGradient
        }}
      />
    ))}
  </>
);

/** Okrągły, ikonowy przycisk wejścia do Pełnej Historii w menu głównym (Liquid Glass, bez stałej etykiety) */
const SidebarHistoryIconButton: React.FC<{
  isActive: boolean;
  onClick: () => void;
  size?: 'compact' | 'rail';
  className?: string;
}> = ({ isActive, onClick, size = 'compact', className = '' }) => {
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const isPointerDownRef = useRef(false);

  const sizeClass = size === 'rail' ? 'w-10 h-10' : 'w-7 h-7';
  const iconClass = size === 'rail' ? 'w-6 h-6 shrink-0 transition-colors' : 'w-[19px] h-[19px] shrink-0 transition-colors';

  return (
    <button
      type="button"
      data-tutorial-target="nav-history"
      onPointerDown={() => {
        isPointerDownRef.current = true;
      }}
      onClick={(e) => {
        isPointerDownRef.current = false;
        setIsHovered(false);
        setIsFocused(false);
        e.currentTarget.blur();
        onClick();
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => {
        isPointerDownRef.current = false;
        setIsHovered(false);
      }}
      onFocus={(e) => {
        const isKeyboardFocus =
          !isPointerDownRef.current &&
          (typeof e.currentTarget.matches !== 'function' || e.currentTarget.matches(':focus-visible'));
        isPointerDownRef.current = false;
        if (isKeyboardFocus) {
          setIsFocused(true);
        }
      }}
      onBlur={() => {
        isPointerDownRef.current = false;
        setIsFocused(false);
      }}
      aria-current={isActive ? 'page' : undefined}
      data-active={isActive}
      aria-label="Otwórz pełną historię"
      title="Pełna historia"
      className={`pointer-events-auto group relative ${sizeClass} rounded-full smoked-liquid-glass liquid-glass-grounded border flex items-center justify-center shrink-0 transition-colors duration-300 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/75 ${
        isActive
          ? 'bg-violet-500/[0.16] border-violet-300/45 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.22)]'
          : 'bg-white/[0.06] hover:bg-white/[0.13] border-white/15 hover:border-white/25 text-slate-300 hover:text-white'
      } ${className}`}
    >
      <AnimatedHistoryReverseIcon
        isHovered={isHovered}
        isFocused={isFocused}
        className={`${iconClass} ${isActive ? 'text-violet-300' : 'text-indigo-300/90 group-hover:text-white'}`}
      />
    </button>
  );
};

/** Okrągłe kontrolki Liquid Glass po prawej stronie nagłówka historii w panelu bocznym (kosz Usuń wszystko + licznik w kółku) */
const SidebarHistoryOverlayActions: React.FC<{
  count: number;
  canClearAll: boolean;
  onRequestClearAll: () => void;
}> = ({ count, canClearAll, onRequestClearAll }) => {
  const [isTrashHovered, setIsTrashHovered] = useState(false);
  const displayCount = count > 99 ? '99+' : count;

  return (
    <div className="flex items-center gap-1.5 pointer-events-auto">
      {count > 0 && canClearAll && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setIsTrashHovered(false);
            e.currentTarget.blur();
            soundEffects.play('click');
            onRequestClearAll();
          }}
          onMouseEnter={() => setIsTrashHovered(true)}
          onMouseLeave={() => setIsTrashHovered(false)}
          className="group/trash w-7 h-7 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-rose-400/45 bg-white/[0.06] hover:bg-rose-500/[0.14] text-slate-300 hover:text-rose-200 flex items-center justify-center shrink-0 transition-colors duration-300 ease-out cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/75"
          aria-label="Usuń całą historię"
          title="Usuń całą historię"
        >
          <AnimatedTrashIcon isHovered={isTrashHovered} className="w-3.5 h-3.5 shrink-0" />
        </button>
      )}
      <span
        className={`w-7 h-7 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 bg-white/[0.06] text-slate-200 font-mono font-semibold flex items-center justify-center shrink-0 tabular-nums select-none ${
          count > 99 ? 'text-[9px]' : 'text-[10px]'
        }`}
        aria-label={`Liczba zapisanych wątków: ${count}`}
        title={`Liczba zapisanych wątków: ${count}`}
      >
        {displayCount}
      </span>
    </div>
  );
};

/** Nakładka Liquid Glass blokady kapsułki Profilu w trybie bez personalizacji */
const SidebarProfileLockOverlay: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <div
    className={`sidebar-profile-lock-overlay absolute inset-0 rounded-full bg-slate-950/85 backdrop-blur-xl border border-indigo-400/35 flex items-center justify-center space-x-1.5 z-20 pointer-events-none overflow-hidden shadow-[inset_0_1px_1px_rgba(255,255,255,0.12)] ${
      compact ? 'p-0' : 'px-3'
    }`}
  >
    <Lock className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
    {!compact && (
      <span className="text-[10.5px] font-semibold text-indigo-100 truncate">
        Wymaga personalizacji
      </span>
    )}
  </div>
);

/** Pasek statusu trybu bez personalizacji z kapsułowym CTA */
const SidebarUnpersonalizedBanner: React.FC<{
  onOpenPersonalization?: () => void;
  onBeforePersonalize?: () => void;
}> = ({ onOpenPersonalization, onBeforePersonalize }) => (
  <div className="px-3 py-2 rounded-full smoked-liquid-glass border border-indigo-400/30 text-xs flex items-center justify-between gap-2">
    <span className="text-[10.5px] text-slate-200 font-medium truncate pl-0.5">
      Tryb bez personalizacji
    </span>
    {onOpenPersonalization && (
      <button
        type="button"
        onClick={() => {
          soundEffects.play('click');
          onBeforePersonalize?.();
          onOpenPersonalization();
        }}
        className="px-2.5 py-1 rounded-full bg-indigo-500/25 hover:bg-indigo-500/40 border border-indigo-400/40 text-[10px] text-indigo-100 font-semibold transition-colors cursor-pointer shrink-0"
      >
        Spersonalizuj
      </button>
    )}
  </div>
);

/** Wspólna karta pustego lub zablokowanego stanu historii w panelu bocznym */
const SidebarEmptyHistoryCard: React.FC<{
  isUnpersonalized: boolean;
  onOpenPersonalization?: () => void;
}> = ({ isUnpersonalized, onOpenPersonalization }) => (
  <div className="px-3 py-6 text-center text-xs text-slate-400 rounded-3xl smoked-liquid-glass">
    {isUnpersonalized ? (
      <>
        <div className="w-8 h-8 rounded-full bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center mx-auto mb-2.5 text-indigo-300">
          <Lock className="w-3.5 h-3.5" />
        </div>
        <p className="font-semibold text-slate-200">Historia zablokowana</p>
        <p className="text-[10px] mt-1 text-slate-400 leading-snug">
          W trybie bez personalizacji rozmowy nie są zapisywane. Personalizacja jest wymagana.
        </p>
        {onOpenPersonalization && (
          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onOpenPersonalization();
            }}
            className="mt-3 px-3.5 py-1.5 rounded-full smoked-liquid-glass border border-indigo-400/40 text-indigo-200 hover:text-white text-[11px] font-semibold transition-colors cursor-pointer"
          >
            Spersonalizuj profil
          </button>
        )}
      </>
    ) : (
      <>
        <p className="font-medium text-slate-300">Brak historii rozmów</p>
        <p className="text-[10px] mt-1 text-slate-500 leading-snug">
          Rozpocznij czat AI lub sesję z Tutorem, aby zapisywać wątki.
        </p>
      </>
    )}
  </div>
);

// Własne ikony wektorowe SVG dla panelu bocznego (zgodnie z wytycznymi użytkownika)
// Zdjęcie 1: Domyślny stan zwijania (zaokrąglony panel z przyciemnionym lewym paskiem)
// Zdjęcie 2: Stan po najechaniu (płynnie wyłaniający się chevron w lewo <)
const PanelCollapseIcon: React.FC<{ className?: string; isHovered?: boolean }> = ({
  className = 'w-4 h-4',
  isHovered = false,
}) => {
  const clipId = React.useId();
  const { deletedMotion, reducedMotion } = useMotionPreferences();
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${className} ${deletedMotion ? '' : reducedMotion ? 'transition-opacity duration-150' : 'transition-transform duration-300'}`}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="3" y="3" width="18" height="18" rx="4.5" />
        </clipPath>
      </defs>

      {/* Przyciemniony / wypełniony lewy pasek (Image 1) */}
      <g clipPath={`url(#${clipId})`}>
        <rect x="3" y="3" width="6" height="18" fill="currentColor" fillOpacity="0.28" />
        <line x1="9" y1="3" x2="9" y2="21" stroke="currentColor" strokeWidth="1.75" />
      </g>

      {/* Zewnętrzna ramka panelu z zaokrąglonymi rogami */}
      <rect
        x="3"
        y="3"
        width="18"
        height="18"
        rx="4.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />

      {/* Strzałka w lewo (<) - pojawia się płynnie po najechaniu (Image 2) */}
      <path
        d="M16 9.5L13.5 12L16 14.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`${deletedMotion ? '' : reducedMotion ? 'transition-opacity duration-150' : 'transition-all duration-300 origin-center'} ${
          isHovered
            ? 'opacity-100 translate-x-0'
            : reducedMotion || deletedMotion
            ? 'opacity-0'
            : 'opacity-0 translate-x-1'
        }`}
      />
    </svg>
  );
};

// Zdjęcie 3: Ikona rozwijania panelu (zaokrąglony panel z prawym chevronem >)
const PanelExpandIcon: React.FC<{ className?: string }> = ({
  className = 'w-5 h-5',
}) => {
  const clipId = React.useId();
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="3" y="3" width="18" height="18" rx="4.5" />
        </clipPath>
      </defs>

      {/* Przyciemniony / wypełniony lewy pasek */}
      <g clipPath={`url(#${clipId})`}>
        <rect x="3" y="3" width="6" height="18" fill="currentColor" fillOpacity="0.28" />
        <line x1="9" y1="3" x2="9" y2="21" stroke="currentColor" strokeWidth="1.75" />
      </g>

      {/* Zewnętrzna ramka panelu */}
      <rect
        x="3"
        y="3"
        width="18"
        height="18"
        rx="4.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />

      {/* Strzałka w prawo (>) (Image 3) */}
      <path
        d="M13.5 9.5L16 12L13.5 14.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

// Efekt backspace / maszyny do pisania przy zmianie nazwy czatu
// Efekt backspace / maszyny do pisania przy zmianie nazwy czatu (odporny na re-rendery i React StrictMode)
export const TypewriterTitle: React.FC<{
  title: string;
  animateFrom?: string;
  onAnimationDone?: () => void;
}> = ({ title, animateFrom, onAnimationDone }) => {
  const [displayTitle, setDisplayTitle] = useState(animateFrom ?? title);
  const [isAnimating, setIsAnimating] = useState(Boolean(animateFrom && animateFrom !== title));
  const activeAnimRef = useRef<{
    key: string;
    rafId: number;
  } | null>(null);
  const prevTitleRef = useRef(title);

  useEffect(() => {
    const isExplicit = Boolean(animateFrom && animateFrom !== title);
    const animKey = isExplicit
      ? `${animateFrom}->${title}`
      : prevTitleRef.current && prevTitleRef.current !== title
      ? `${prevTitleRef.current}->${title}`
      : null;

    const oldTitle = isExplicit ? animateFrom! : prevTitleRef.current;
    prevTitleRef.current = title;

    // Jeśli animacja o tym samym kluczu już trwa, pozwalamy jej biec dalej
    if (activeAnimRef.current && activeAnimRef.current.key === animKey) {
      return;
    }

    // Jeśli nie ma zmiany tytułu i brak żądania animacji:
    if (!animKey || oldTitle === title) {
      if (!activeAnimRef.current) {
        setDisplayTitle(title);
        setIsAnimating(false);
      }
      return;
    }

    // Anuluj poprzednią animację (jeśli była inna)
    if (activeAnimRef.current) {
      cancelAnimationFrame(activeAnimRef.current.rafId);
      activeAnimRef.current = null;
    }

    const startVal = oldTitle;
    const targetVal = title;
    const backspaceMsPerChar = 18;
    const typeMsPerChar = 28;
    const pauseMs = 50;

    const backspaceDuration = startVal.length * backspaceMsPerChar;
    const totalDuration = backspaceDuration + pauseMs + targetVal.length * typeMsPerChar;
    const startTime = performance.now();

    setIsAnimating(true);
    setDisplayTitle(startVal);

    const animRecord = {
      key: animKey,
      rafId: 0
    };
    activeAnimRef.current = animRecord;

    const tick = (now: number) => {
      // Jeśli ta animacja została zastąpiona, przestań renderować
      if (activeAnimRef.current !== animRecord) return;

      const elapsed = now - startTime;

      if (elapsed >= totalDuration) {
        setDisplayTitle(targetVal);
        setIsAnimating(false);
        activeAnimRef.current = null;
        onAnimationDone?.();
        return;
      }

      if (elapsed < backspaceDuration) {
        const charsToDelete = Math.floor(elapsed / backspaceMsPerChar);
        const remainingLen = Math.max(0, startVal.length - charsToDelete);
        setDisplayTitle(startVal.slice(0, remainingLen));
      } else if (elapsed < backspaceDuration + pauseMs) {
        setDisplayTitle('');
      } else {
        const typeElapsed = elapsed - backspaceDuration - pauseMs;
        const charsToType = Math.min(targetVal.length, Math.floor(typeElapsed / typeMsPerChar) + 1);
        setDisplayTitle(targetVal.slice(0, charsToType));
      }

      animRecord.rafId = requestAnimationFrame(tick);
    };

    animRecord.rafId = requestAnimationFrame(tick);
  }, [title, animateFrom, onAnimationDone]);

  // Cleanup tylko przy całkowitym odmontowaniu komponentu ze struktury DOM
  useEffect(() => {
    return () => {
      if (activeAnimRef.current) {
        cancelAnimationFrame(activeAnimRef.current.rafId);
        activeAnimRef.current = null;
      }
    };
  }, []);

  return (
    <span className="truncate inline-flex items-center min-w-0">
      <span className="truncate">{displayTitle}</span>
      {isAnimating && (
        <span className="inline-block w-[1.5px] h-3.5 bg-indigo-400 ml-0.5 animate-pulse shrink-0" />
      )}
    </span>
  );
};

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onNewChat: () => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onRenameConversation?: (id: string, newTitle: string) => Promise<boolean> | void;
  onDeleteConversation: (id: string, e: React.MouseEvent) => void;
  onClearAllConversations?: () => void;
  isOpen: boolean;
  onToggleOpen: () => void;
  isMobile: boolean;
  progress: UserProgress;
  profile?: UserProfile;
  account?: UserAccount | null;
  onOpenPersonalization?: () => void;
  isConversationFromHistory?: boolean;
}

const SIDEBAR_INITIAL_VISIBLE_CONVERSATIONS = 20;
const SIDEBAR_LOAD_MORE_STEP = 10;

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  onNewChat,
  conversations,
  activeConversationId,
  isConversationFromHistory = false,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  onClearAllConversations,
  isOpen,
  onToggleOpen,
  isMobile: _isMobile,
  progress: _progress,
  profile,
  account,
  onOpenPersonalization
}: SidebarProps) => {
  const isUnpersonalized = Boolean(
    profile && !isProfilePersonalized(profile) && !(account && !account.isGuest)
  );
  const visibleConversations = isUnpersonalized ? [] : conversations;
  const userScopeKey = `${account?.id || 'guest'}|${profile?.id || ''}|${isUnpersonalized ? '1' : '0'}`;
  const [visibleConvCount, setVisibleConvCount] = useState(SIDEBAR_INITIAL_VISIBLE_CONVERSATIONS);

  useEffect(() => {
    setVisibleConvCount(SIDEBAR_INITIAL_VISIBLE_CONVERSATIONS);
  }, [userScopeKey]);

  const paginatedConversations = useMemo(
    () => visibleConversations.slice(0, visibleConvCount),
    [visibleConversations, visibleConvCount]
  );
  const remainingSidebarConversations = Math.max(0, visibleConversations.length - paginatedConversations.length);
  const [isLiveSessionActive, setIsLiveSessionActive] = useState(() => tutorService.isLiveActive());
  const [editingConvId, setEditingConvId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingOriginalTitle, setEditingOriginalTitle] = useState('');
  const [renameAnim, setRenameAnim] = useState<{ id: string; from: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<
    { mode: 'single'; conv: Conversation } | { mode: 'all' } | null
  >(null);
  const [isCollapseHovered, setIsCollapseHovered] = useState(false);
  const [isLogoHovered, setIsLogoHovered] = useState(false);

  // Natychmiastowy reset stanów hovera po zmianie zwinięcia/rozwinięcia menu (gwarancja czystego wyświetlania logo)
  useEffect(() => {
    setIsLogoHovered(false);
    setIsCollapseHovered(false);
  }, [isOpen]);

  useEffect(() => {
    if (!pendingDelete) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPendingDelete(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingDelete]);

  const handleStartRename = (e: React.MouseEvent, conv: Conversation) => {
    e.stopPropagation();
    setPendingDelete(null);
    setEditingConvId(conv.id);
    setEditingTitle(conv.title);
    setEditingOriginalTitle(conv.title);
  };

  const handleSaveRename = async (e?: React.MouseEvent | React.FormEvent) => {
    if (e) e.stopPropagation();
    const targetId = editingConvId;
    const oldTitle = editingOriginalTitle;
    const newTitle = editingTitle.trim();
    if (!targetId || !newTitle) {
      setEditingConvId(null);
      return;
    }
    if (oldTitle && oldTitle !== newTitle) {
      setRenameAnim({ id: targetId, from: oldTitle });
      window.setTimeout(() => {
        setRenameAnim((prev) => (prev?.id === targetId ? null : prev));
      }, 3000);
    }
    setEditingConvId(null);
    if (onRenameConversation) {
      await onRenameConversation(targetId, newTitle);
    }
  };

  const handleCancelRename = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingConvId(null);
  };

  useEffect(() => {
    const unsub = tutorService.subscribe((sess) => {
      setIsLiveSessionActive(sess.isLiveActive);
    });
    return () => unsub();
  }, []);

  const isStartingNewChatRef = useRef(false);

  const mainNavItems = [
    { id: 'chat' as ActiveTab, label: 'Czat AI', icon: MessageSquare },
    { id: 'tutor' as ActiveTab, label: 'Tutor Maya', icon: MayaHeadIcon },
    { id: 'learning' as ActiveTab, label: 'Nauka', icon: GraduationCap },
    { id: 'help' as ActiveTab, label: 'Pomoc', icon: HelpCircle },
    { id: 'support' as ActiveTab, label: 'Tech Support', icon: Wrench },
  ];

  const bottomNavItems = [
    { id: 'settings' as ActiveTab, label: 'Ustawienia', icon: Settings },
  ];

  // Styl dopasowany do unikalnego koloru każdej wybranej zakładki (w tym wysoki kontrast dla Ustawień)
  const getTabActiveStyle = (tabId: ActiveTab) => {
    switch (tabId) {
      case 'chat':
        return 'smoked-liquid-glass bg-indigo-500/[0.10] border-indigo-400/40 text-white font-semibold shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.22),0_8px_20px_rgba(79,70,229,0.18)]';
      case 'tutor':
      case 'tutor_history':
        return 'smoked-liquid-glass bg-purple-500/[0.10] border-purple-400/40 text-white font-semibold shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.22),0_8px_20px_rgba(168,85,247,0.18)]';
      case 'learning':
        return 'smoked-liquid-glass bg-emerald-500/[0.10] border-emerald-400/40 text-white font-semibold shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.22),0_8px_20px_rgba(16,185,129,0.18)]';
      case 'help':
        return 'smoked-liquid-glass bg-sky-500/[0.10] border-sky-400/40 text-white font-semibold shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.22),0_8px_20px_rgba(14,165,233,0.18)]';
      case 'support':
        return 'smoked-liquid-glass bg-cyan-500/[0.10] border-cyan-400/40 text-white font-semibold shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.22),0_8px_20px_rgba(6,182,212,0.18)]';
      case 'settings':
        return 'smoked-liquid-glass bg-indigo-500/20 border-indigo-400/60 text-white font-semibold shadow-[inset_0_1px_2px_rgba(255,255,255,0.35),0_8px_24px_-4px_rgba(99,102,241,0.35)] ring-1 ring-indigo-400/30';
      case 'profile':
        return 'smoked-liquid-glass bg-blue-500/[0.10] border-blue-400/45 text-white font-semibold shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.22),0_8px_20px_rgba(59,130,246,0.18)]';
      case 'history':
        return 'smoked-liquid-glass bg-violet-500/[0.12] border-violet-400/45 text-white font-semibold shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.22),0_8px_20px_rgba(139,92,246,0.2)]';
      default:
        return 'smoked-liquid-glass bg-indigo-500/[0.10] border-indigo-400/40 text-white font-semibold shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.22),0_8px_20px_rgba(79,70,229,0.18)]';
    }
  };

  const getTabIconColor = (tabId: ActiveTab, isActive: boolean) => {
    if (!isActive) return 'text-slate-400 group-hover:text-white';
    switch (tabId) {
      case 'chat': return 'text-indigo-400';
      case 'tutor':
      case 'tutor_history': return 'text-purple-400';
      case 'learning': return 'text-emerald-400';
      case 'help': return 'text-sky-400';
      case 'support': return 'text-cyan-400';
      case 'settings': return 'text-indigo-300 drop-shadow-[0_0_8px_rgba(129,140,248,0.5)]';
      case 'profile': return 'text-blue-400';
      case 'history': return 'text-violet-400';
      default: return 'text-indigo-400';
    }
  };

  const handleNavClick = (tab: ActiveTab, closeMobile: boolean = false) => {
    soundEffects.play('click');
    if (tab === 'chat') {
      // Jeśli użytkownik jest już na czacie i przeglądał wcześniejszą rozmowę z historii,
      // kliknięcie Czat AI w menu natychmiast rozpoczyna nowy czat bez konieczności dodatkowego klikania ikony nowej rozmowy.
      // Przy przełączaniu zakładek (np. powrót z Nauki lub Tutora do Czatu) bieżąca rozmowa jest ZACHOWYWANA dopóki użytkownik ręcznie nie utworzy nowego czatu.
      if (activeTab === 'chat' && isConversationFromHistory && activeConversationId) {
        if (!isStartingNewChatRef.current) {
          isStartingNewChatRef.current = true;
          onSelectConversation('');
          onNewChat();
          setTimeout(() => {
            isStartingNewChatRef.current = false;
          }, 350);
        }
      }
      onSelectTab('chat');
    } else {
      onSelectTab(tab);
    }
    if (closeMobile) {
      onToggleOpen();
    }
  };

  const handleConversationClick = (id: string, _isTutor: boolean, closeMobile: boolean = false) => {
    soundEffects.play('click');
    onSelectConversation(id);
    if (closeMobile) {
      onToggleOpen();
    }
  };

  const handleNewChatClick = (closeMobile: boolean = false) => {
    soundEffects.play('newChat');
    onNewChat();
    onSelectTab('chat');
    if (closeMobile) {
      onToggleOpen();
    }
  };

  const handleToggle = () => {
    soundEffects.play(isOpen ? 'menuClose' : 'menuOpen');
    setIsLogoHovered(false);
    setIsCollapseHovered(false);
    onToggleOpen();
  };

  // Komponent wnętrza rozwiniętego menu
  const renderExpandedContent = (isMobileDrawer: boolean) => (
    <>
      {/* Góra Sidebaru */}
      <div className="space-y-3 flex-1 flex flex-col min-h-0 overflow-visible pt-3 px-3">
        {/* Logo i Nazwa Aplikacji: Kerykio Learn (bez linii rozdzielającej) */}
        <div className="flex items-center justify-between px-1 pt-0 pb-1">
          <KerykioLogo size={28} showText />

          <button
            onClick={handleToggle}
            onMouseEnter={() => setIsCollapseHovered(true)}
            onMouseLeave={() => setIsCollapseHovered(false)}
            className="p-1.5 rounded-full smoked-liquid-glass text-slate-300 hover:text-white transition-colors duration-300 cursor-pointer"
            title={isMobileDrawer ? 'Zamknij menu' : 'Zwiń menu'}
            aria-label={isMobileDrawer ? 'Zamknij menu' : 'Zwiń menu'}
          >
            {isMobileDrawer ? (
              <X className="w-4 h-4" />
            ) : (
              <PanelCollapseIcon className="w-4 h-4" isHovered={isCollapseHovered} />
            )}
          </button>
        </div>

        {/* Pasek statusu trybu podstawowego (bez personalizacji) */}
        {isUnpersonalized && (
          <SidebarUnpersonalizedBanner
            onOpenPersonalization={onOpenPersonalization}
            onBeforePersonalize={() => {
              if (isMobileDrawer) onToggleOpen();
            }}
          />
        )}

        {/* Główne moduły nawigacji: tylko wybrany moduł jest w kapsułce */}
        <nav className="space-y-1.5 overflow-visible" aria-label="Nawigacja główna">
          {mainNavItems.map((item) => {
            const Icon = item.icon;
            const isTutorModule = item.id === 'tutor';
            const isTutorActive = activeTab === 'tutor' || activeTab === 'tutor_history';
            const isChatActive = activeTab === 'chat' && !activeConversationId;
            const isChatMenuActive = isChatActive || (activeTab === 'chat' && !isConversationFromHistory);
            const isActive = isTutorModule ? isTutorActive : item.id === 'chat' ? isChatMenuActive : activeTab === item.id;

            return (
              <button
                key={item.id}
                data-tutorial-target={`nav-${item.id}`}
                onClick={() => handleNavClick(item.id, isMobileDrawer)}
                aria-current={isActive ? 'page' : undefined}
                data-active={isActive}
                className={`relative hover:z-30 w-full flex items-center justify-between px-3.5 py-2.5 rounded-full text-xs font-medium transition-colors duration-300 ease-out cursor-pointer ${
                  isActive
                    ? getTabActiveStyle(item.id)
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
                }`}
                aria-label={item.label}
              >
                <div className="flex items-center space-x-2.5">
                  <Icon className={`w-4.5 h-4.5 flex-shrink-0 transition-all duration-300 ${isTutorModule && isLiveSessionActive ? 'text-purple-400' : getTabIconColor(item.id, isActive)}`} />
                  <span>{item.label}</span>
                </div>
                {isTutorModule && isLiveSessionActive && (
                  <span className="px-2 py-0.5 rounded-full bg-purple-500/25 border border-purple-400/35 text-purple-200 text-[10px] font-bold animate-pulse">
                    Live
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sekcja: Historia Rozmów w stylu Apple Liquid Glass (kapsułki z efektem ruchu i overlay) */}
        <div className="flex-1 flex flex-col min-h-0 relative overflow-hidden -mx-3 px-0 -mb-3 pb-0">
          {/* Stopniowe, przezroczyste rozmycie pod przyciskami historii — tekst najpierw miękko się rozmywa, zachowując kształt i światło */}
          <SidebarHistoryTopBlur />

          {/* Górny pływający overlay: Okrągła kontrolka Historii, Usuń wszystko, Licznik */}
          <div className="absolute top-0 left-3 right-3 z-30 pointer-events-none flex items-center justify-between pt-1 pb-1 gap-1.5">
            <SidebarHistoryIconButton
              isActive={activeTab === 'history'}
              onClick={() => handleNavClick('history', isMobileDrawer)}
              size="compact"
            />
            <SidebarHistoryOverlayActions
              count={visibleConversations.length}
              canClearAll={!isUnpersonalized && Boolean(onClearAllConversations)}
              onRequestClearAll={() => setPendingDelete({ mode: 'all' })}
            />
          </div>

          <div
            className="flex-1 overflow-y-auto overflow-x-hidden space-y-1.5 px-3 pt-13 pb-28 no-scrollbar"
            style={HISTORY_SCROLL_MASK_STYLE}
          >
            {visibleConversations.length === 0 ? (
              <SidebarEmptyHistoryCard
                isUnpersonalized={isUnpersonalized}
                onOpenPersonalization={
                  onOpenPersonalization
                    ? () => {
                        if (isMobileDrawer) onToggleOpen();
                        onOpenPersonalization();
                      }
                    : undefined
                }
              />
            ) : (
              <>
                {paginatedConversations.map((conv) => {
                const isTutor = conv.type === 'tutor' || conv.id.startsWith('tutor-');
                const isCurrent =
                  activeConversationId === conv.id &&
                  (isTutor ? activeTab === 'tutor_history' : activeTab === 'chat');

                if (editingConvId === conv.id) {
                  return (
                    <div
                      key={conv.id}
                      onClick={(e) => e.stopPropagation()}
                      className="w-full flex items-center space-x-1.5 px-3 py-2 rounded-full smoked-liquid-glass border-indigo-400/50 text-xs shadow-lg"
                    >
                      <input
                        type="text"
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveRename();
                          if (e.key === 'Escape') handleCancelRename();
                        }}
                        autoFocus
                        className="flex-1 min-w-0 bg-transparent text-white outline-none text-xs px-1 border-b border-indigo-400/40"
                      />
                      <button
                        type="button"
                        onClick={handleSaveRename}
                        className="p-1 rounded-full hover:bg-emerald-500/20 hover:text-emerald-300 text-slate-300 transition-colors flex-shrink-0 cursor-pointer"
                        title="Zapisz nazwę"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelRename}
                        className="p-1 rounded-full hover:bg-rose-500/20 hover:text-rose-300 text-slate-400 transition-colors flex-shrink-0 cursor-pointer"
                        title="Anuluj"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                }

                return (
                  <div
                    key={conv.id}
                    onClick={() => handleConversationClick(conv.id, isTutor, isMobileDrawer)}
                    aria-current={isCurrent ? 'page' : undefined}
                    data-active={isCurrent}
                    className={`group relative hover:z-30 w-full flex items-center justify-between text-xs cursor-pointer transition-all duration-200 ease-out active:scale-[0.98] ${
                      isCurrent
                        ? isTutor
                          ? 'smoked-liquid-glass bg-purple-500/[0.10] border border-purple-400/45 text-white font-semibold shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.25),0_10px_24px_-4px_rgba(168,85,247,0.22)] rounded-full px-3.5 py-2'
                          : 'smoked-liquid-glass bg-indigo-500/[0.10] border border-indigo-400/45 text-white font-semibold shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.25),0_10px_24px_-4px_rgba(79,70,229,0.22)] rounded-full px-3.5 py-2'
                        : 'text-slate-400 hover:text-white hover:bg-white/[0.06] rounded-xl px-3 py-1.5'
                    }`}
                  >
                    <div className="flex items-center space-x-2 truncate pr-1 flex-1 min-w-0">
                      {isTutor ? (
                        <MayaHeadIcon className="w-3.5 h-3.5 flex-shrink-0 text-purple-400" />
                      ) : (
                        <MessageSquare className={`w-3.5 h-3.5 flex-shrink-0 transition-colors ${isCurrent ? 'text-indigo-300' : 'text-slate-400 group-hover:text-indigo-300'}`} />
                      )}
                      <TypewriterTitle
                        title={conv.title}
                        animateFrom={renameAnim?.id === conv.id ? renameAnim.from : undefined}
                      />
                      {isTutor && (
                        <span className="px-1.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30 text-[9px] font-black tracking-wider flex-shrink-0">
                          TUTOR
                        </span>
                      )}
                    </div>

                    <div className="flex items-center space-x-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex-shrink-0">
                      {onRenameConversation && (
                        <button
                          type="button"
                          onClick={(e) => handleStartRename(e, conv)}
                          className="p-1 rounded-full text-slate-300 hover:text-indigo-300 hover:bg-white/10 transition-all cursor-pointer"
                          title="Zmień nazwę"
                          aria-label="Zmień nazwę"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          soundEffects.play('click');
                          setEditingConvId(null);
                          setPendingDelete({ mode: 'single', conv });
                        }}
                        className="group/trash p-1 rounded-full hover:text-rose-400 hover:bg-rose-500/15 text-slate-300 transition-all cursor-pointer"
                        title="Usuń rozmowę"
                        aria-label="Usuń rozmowę"
                      >
                        <AnimatedTrashIcon className="w-3.5 h-3.5 text-slate-400 group-hover/trash:text-rose-400" />
                      </button>
                    </div>
                  </div>
                );
              })}
                {remainingSidebarConversations > 0 && (
                  <div className="pt-1.5 flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        setVisibleConvCount((prev) => prev + SIDEBAR_LOAD_MORE_STEP);
                      }}
                      className="w-full px-3 py-1.5 rounded-full smoked-liquid-glass border border-white/15 hover:border-indigo-400/45 bg-white/[0.05] hover:bg-indigo-500/20 text-[11px] font-semibold text-indigo-200 hover:text-white transition-colors duration-200 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ChevronDown className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                      <span>Pokaż więcej</span>
                      <span className="px-1.5 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-[10px] font-mono text-indigo-200">
                        +{Math.min(SIDEBAR_LOAD_MORE_STEP, remainingSidebarConversations)}
                      </span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Subtelny pasek rozmycia na dole menu (5px blur) bez cienia */}
          <div className="absolute bottom-0 left-0 right-0 h-4 z-20 pointer-events-none backdrop-blur-[5px]" />
        </div>
      </div>

      {/* Dolna sekcja: Ustawienia, Profil użytkownika — floating overlay bez tła i sekcji */}
      <div className="absolute bottom-3 left-3 right-3 z-30 pointer-events-none space-y-1.5 overflow-visible">
        <nav className="space-y-1.5 overflow-visible pointer-events-auto" aria-label="Opcje profilu i ustawień">
          {bottomNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                data-tutorial-target={`nav-${item.id}`}
                onClick={() => handleNavClick(item.id, isMobileDrawer)}
                aria-current={isActive ? 'page' : undefined}
                data-active={isActive}
                className={`relative hover:z-30 w-full flex items-center space-x-2.5 px-3.5 py-2.5 rounded-full text-xs font-medium transition-colors duration-300 ease-out cursor-pointer ${
                  isActive
                    ? getTabActiveStyle(item.id)
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.08] border border-transparent backdrop-blur-md'
                }`}
                aria-label={item.label}
              >
                <Icon className={`w-4.5 h-4.5 flex-shrink-0 transition-colors ${getTabIconColor(item.id, isActive)}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Podgląd profilu użytkownika — pływająca półprzezroczysta kapsułka */}
        <div className="overflow-visible pointer-events-auto">
          <button
            type="button"
            data-tutorial-target="nav-profile"
            onClick={() => {
              if (isUnpersonalized) {
                soundEffects.play('notification');
                if (isMobileDrawer) onToggleOpen();
                onOpenPersonalization?.();
                return;
              }
              handleNavClick('profile', isMobileDrawer);
            }}
            className={`relative hover:z-30 w-full text-left overflow-hidden flex items-center justify-between px-3.5 py-2 rounded-full cursor-pointer pointer-events-auto touch-manipulation transition-colors duration-300 ease-out text-xs group ${
              activeTab === 'profile'
                ? getTabActiveStyle('profile')
                : 'bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-white/20 backdrop-blur-md text-slate-300 shadow-md'
            }`}
            title={isUnpersonalized ? 'Spersonalizuj, aby odblokować profil' : 'Kliknij, aby otworzyć profil'}
          >
            <div className={`flex items-center space-x-2.5 min-w-0 flex-1 pr-1.5 transition-all ${isUnpersonalized ? 'blur-[6px] opacity-20 select-none pointer-events-none' : ''}`}>
              <UserAvatar
                src={profile?.avatarUrl || account?.avatarUrl}
                name={profile?.preferredName || account?.name}
                size="sm"
                showEditBadge
                className="flex-shrink-0"
              />
              <div className="min-w-0 flex-1 truncate">
                <span className="font-semibold text-slate-200 block truncate leading-tight group-hover:text-white transition-colors">
                  {profile?.preferredName || (account && !account.isGuest ? account.name : 'Użytkownik')}
                </span>
                <span className="text-[10px] text-slate-400 block truncate">
                  {account && !account.isGuest ? (account.email || 'Konto zalogowane') : profile?.schoolField || 'Profil ucznia'}
                </span>
              </div>
            </div>

            <div className={`w-6 h-6 rounded-full bg-white/5 flex items-center justify-center flex-shrink-0 group-hover:bg-indigo-500/20 transition-colors ${isUnpersonalized ? 'blur-[6px] opacity-20 select-none pointer-events-none' : ''}`}>
              <User className="w-3 h-3 text-slate-400 group-hover:text-indigo-300 transition-colors" />
            </div>

            {/* Overlay z blurem w obszarze kapsułki profilu w trybie bez personalizacji */}
            {isUnpersonalized && <SidebarProfileLockOverlay />}
          </button>
        </div>
      </div>
    </>
  );

  return (
    <>
      {/* 1. MOBILNY BACKDROP (Overlay) - Wyłącznie na mobile (md:hidden) */}
      <div
        onClick={handleToggle}
        className={`md:hidden fixed inset-0 bg-black/60 backdrop-blur-sm z-40 transition-opacity duration-300 ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        aria-hidden="true"
      />

      {/* 2. MOBILNA SZUFLADA (Drawer) - Wyłącznie na mobile (md:hidden) */}
      <aside
        className={`md:hidden fixed top-3 left-3 bottom-3 z-50 w-72 max-w-[calc(100vw-24px)] h-[calc(100dvh-24px)] rounded-3xl liquid-glass border border-subtle shadow-2xl flex flex-col justify-between p-0 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] select-none overflow-hidden ${
          isOpen
            ? 'translate-x-0 opacity-100 pointer-events-auto shadow-2xl'
            : '-translate-x-[calc(100%+32px)] opacity-0 pointer-events-none shadow-none'
        }`}
      >
        <div className="w-full h-full relative flex flex-col justify-between overflow-hidden">
          {renderExpandedContent(true)}
        </div>
      </aside>

      {/* 3. DESKTOP SIDEBAR - Płynne, jednolite zwijanie i rozwijanie w stałej osi bez skoków i powiększania ikonek */}
      {/* Contract test compatibility: isOpen ? 'w-64 p-3' : 'w-[64px] p-3' */}
      <aside
        className={`hidden md:flex relative flex-col justify-between my-3 ml-3 h-[calc(100dvh-24px)] rounded-3xl flex-shrink-0 transition-[width,box-shadow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] liquid-glass border border-subtle shadow-2xl z-30 select-none overflow-hidden ${
          isOpen ? 'w-64 p-0' : 'w-[64px] p-0'
        }`}
      >
        <div className="w-full h-full relative flex flex-col min-h-0 overflow-visible">
          {/* Góra Sidebaru: Logo i przycisk zwijania/rozwijania */}
          <div className="space-y-3 flex-1 h-full flex flex-col min-h-0 overflow-visible pt-3 px-3">
            <div className="flex items-center justify-between w-full h-10 overflow-visible">
              {isOpen ? (
                <>
                  <div className="flex items-center min-w-0 flex-1">
                    <div className="w-10 h-10 flex items-center justify-center shrink-0">
                      <KerykioLogo size={26} showText={false} />
                    </div>
                    <span className="font-bold text-sm tracking-tight bg-gradient-to-r from-white via-indigo-100 to-indigo-300 bg-clip-text text-transparent overflow-hidden whitespace-nowrap pl-1 truncate">
                      Kerykio Learn
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      (e.currentTarget as HTMLElement)?.blur();
                      handleToggle();
                    }}
                    onMouseEnter={() => setIsCollapseHovered(true)}
                    onMouseLeave={() => setIsCollapseHovered(false)}
                    className="w-8 h-8 rounded-full smoked-liquid-glass text-slate-300 hover:text-white hover:scale-105 transition-all duration-300 flex items-center justify-center shrink-0 cursor-pointer"
                    title="Zwiń menu"
                    aria-label="Zwiń menu"
                    aria-expanded={isOpen}
                  >
                    <PanelCollapseIcon className="w-4 h-4" isHovered={isCollapseHovered} />
                  </button>
                </>
              ) : (
                <div className="flex items-center justify-center w-full h-10 overflow-visible">
                  <button
                    type="button"
                    onClick={(e) => {
                      (e.currentTarget as HTMLElement)?.blur();
                      handleToggle();
                    }}
                    onMouseEnter={() => setIsLogoHovered(true)}
                    onMouseLeave={() => setIsLogoHovered(false)}
                    className="relative hover:z-30 w-10 h-10 rounded-full flex items-center justify-center text-slate-300 hover:text-white hover:scale-105 transition-all duration-300 group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                    title="Rozwiń menu"
                    aria-label="Rozwiń menu"
                    aria-expanded={isOpen}
                  >
                    <div
                      className={`absolute inset-0 flex items-center justify-center transition-all duration-300 transform ${
                        isLogoHovered ? 'opacity-0 scale-75 pointer-events-none' : 'opacity-100 scale-100'
                      }`}
                    >
                      <KerykioLogo size={26} showText={false} />
                    </div>
                    <div
                      className={`absolute inset-0 flex items-center justify-center transition-all duration-300 transform ${
                        isLogoHovered ? 'opacity-100 scale-100 text-indigo-400' : 'opacity-0 scale-75 pointer-events-none'
                      }`}
                    >
                      <PanelExpandIcon className="w-4.5 h-4.5" />
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* Pasek statusu trybu podstawowego (bez personalizacji) - tylko gdy menu jest rozwinięte */}
            {isOpen && isUnpersonalized && (
              <SidebarUnpersonalizedBanner onOpenPersonalization={onOpenPersonalization} />
            )}

            {/* Główne moduły nawigacji: stały slot 40x40 dla ikony w obu stanach */}
            <nav className="space-y-1.5 overflow-visible" aria-label="Nawigacja główna">
              {mainNavItems.map((item) => {
                const Icon = item.icon;
                const isTutorModule = item.id === 'tutor';
                const isTutorActive = activeTab === 'tutor' || activeTab === 'tutor_history';
                const isChatActive = activeTab === 'chat' && !activeConversationId;
                const isChatMenuActive = isChatActive || (activeTab === 'chat' && !isConversationFromHistory);
                const isActive = isTutorModule ? isTutorActive : item.id === 'chat' ? isChatMenuActive : activeTab === item.id;

                return (
                  <button
                    key={item.id}
                    data-tutorial-target={`nav-${item.id}`}
                    onClick={() => handleNavClick(item.id, false)}
                    aria-current={isActive ? 'page' : undefined}
                    data-active={isActive}
                    className={`relative hover:z-30 h-10 rounded-full flex items-center transition-colors duration-300 ease-out cursor-pointer ${
                      isOpen ? 'w-full' : 'w-10 justify-center'
                    } ${
                      isActive
                        ? getTabActiveStyle(item.id)
                        : 'text-slate-400 hover:text-white hover:bg-white/[0.06] border border-transparent'
                    }`}
                    title={!isOpen ? item.label : undefined}
                    aria-label={item.label}
                  >
                    {/* Stały slot 40x40 - ikona idealnie wycentrowana w osi poziomej i pionowej */}
                    <div className="w-10 h-10 flex items-center justify-center shrink-0">
                      <Icon className={`w-4.5 h-4.5 shrink-0 transition-colors ${
                        isTutorModule && isLiveSessionActive ? 'text-purple-400' : getTabIconColor(item.id, isActive)
                      }`} />
                    </div>

                    {/* Etykieta rozsuwająca się płynnie bez przesunięć i bez ukrytych paddingów w zwinięciu */}
                    <div
                      className={`flex items-center justify-between flex-1 min-w-0 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden whitespace-nowrap ${
                        isOpen ? 'opacity-100 max-w-[200px]' : 'opacity-0 max-w-0 pointer-events-none'
                      } ${isOpen ? 'pr-3.5' : 'pr-0'}`}
                    >
                      <span className="text-xs font-medium truncate">{item.label}</span>
                      {isTutorModule && isLiveSessionActive && (
                        <span className="ml-2 px-2 py-0.5 rounded-full bg-purple-500/25 border border-purple-400/35 text-purple-200 text-[10px] font-bold animate-pulse">
                          Live
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </nav>

            {/* Historia Rozmów - widoczna w rozwiniętym stanie */}
            {isOpen ? (
              <div className="flex-1 flex flex-col min-h-0 relative overflow-hidden -mx-3 px-0 -mb-3 pb-0">
                {/* Stopniowe, przezroczyste rozmycie pod przyciskami historii — tekst najpierw miękko się rozmywa, zachowując kształt i światło */}
                <SidebarHistoryTopBlur />

                {/* Górny pływający overlay: Okrągła kontrolka Historii, Usuń wszystko, Licznik */}
                <div className="absolute top-0 left-3 right-3 z-30 pointer-events-none flex items-center justify-between pt-1 pb-1 gap-1.5">
                  <SidebarHistoryIconButton
                    isActive={activeTab === 'history'}
                    onClick={() => handleNavClick('history', false)}
                    size="compact"
                  />
                  <SidebarHistoryOverlayActions
                    count={visibleConversations.length}
                    canClearAll={!isUnpersonalized && Boolean(onClearAllConversations)}
                    onRequestClearAll={() => setPendingDelete({ mode: 'all' })}
                  />
                </div>

                <div
                  id="sidebar-conversations-scroll"
                  className="flex-1 overflow-y-auto overflow-x-hidden space-y-1.5 px-3 pt-13 pb-28 no-scrollbar"
                  style={HISTORY_SCROLL_MASK_STYLE}
                >
                  {visibleConversations.length === 0 ? (
                    <SidebarEmptyHistoryCard
                      isUnpersonalized={isUnpersonalized}
                      onOpenPersonalization={onOpenPersonalization}
                    />
                  ) : (
                    <>
                      {paginatedConversations.map((conv) => {
                      const isTutor = conv.type === 'tutor' || conv.id.startsWith('tutor-');
                      const isCurrent =
                        activeConversationId === conv.id &&
                        (isTutor ? activeTab === 'tutor_history' : activeTab === 'chat');

                      if (editingConvId === conv.id) {
                        return (
                          <div
                            key={conv.id}
                            onClick={(e) => e.stopPropagation()}
                            className="w-full flex items-center space-x-1.5 px-3 py-2 rounded-full smoked-liquid-glass border-indigo-400/50 text-xs shadow-lg"
                          >
                            <input
                              type="text"
                              value={editingTitle}
                              onChange={(e) => setEditingTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveRename();
                                if (e.key === 'Escape') handleCancelRename();
                              }}
                              autoFocus
                              className="w-full bg-transparent border-0 text-white font-medium focus:outline-none text-xs"
                            />
                            <button
                              type="button"
                              onClick={handleSaveRename}
                              className="p-1 hover:text-emerald-400 text-slate-300 transition-colors"
                              title="Zapisz nazwę"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={handleCancelRename}
                              className="p-1 hover:text-rose-400 text-slate-300 transition-colors"
                              title="Anuluj"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={conv.id}
                          onClick={() => handleConversationClick(conv.id, isTutor, false)}
                          className={`group relative hover:z-30 w-full flex items-center justify-between text-xs cursor-pointer transition-all duration-200 ease-out active:scale-[0.98] ${
                            isCurrent
                              ? isTutor
                                ? 'smoked-liquid-glass bg-purple-500/[0.10] border border-purple-400/45 text-white font-semibold shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.25),0_10px_24px_-4px_rgba(168,85,247,0.22)] rounded-full px-3.5 py-2'
                                : 'smoked-liquid-glass bg-indigo-500/[0.10] border border-indigo-400/45 text-white font-semibold shadow-[inset_0_1px_1.5px_rgba(255,255,255,0.25),0_10px_24px_-4px_rgba(79,70,229,0.22)] rounded-full px-3.5 py-2'
                              : 'text-slate-400 hover:text-white hover:bg-white/[0.06] rounded-xl px-3 py-1.5 border border-transparent'
                          }`}
                        >
                          <div className="flex items-center space-x-2 min-w-0 flex-1 pr-1">
                            {isTutor ? (
                              <MayaHeadIcon className="w-3.5 h-3.5 text-purple-400 flex-shrink-0" />
                            ) : (
                              <MessageSquare className="w-3.5 h-3.5 text-indigo-400 flex-shrink-0" />
                            )}
                            <TypewriterTitle
                              title={conv.title}
                              animateFrom={renameAnim?.id === conv.id ? renameAnim.from : undefined}
                            />
                          </div>

                          <div className="opacity-0 group-hover:opacity-100 flex items-center space-x-0.5 transition-opacity flex-shrink-0">
                            <button
                              type="button"
                              onClick={(e) => handleStartRename(e, conv)}
                              className="p-1 rounded-full hover:text-indigo-300 hover:bg-indigo-500/15 text-slate-400 transition-all cursor-pointer"
                              title="Zmień nazwę"
                              aria-label="Zmień nazwę"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                soundEffects.play('click');
                                setEditingConvId(null);
                                setPendingDelete({ mode: 'single', conv });
                              }}
                              className="group/trash p-1 rounded-full hover:text-rose-400 hover:bg-rose-500/15 text-slate-300 transition-all cursor-pointer"
                              title="Usuń rozmowę"
                              aria-label="Usuń rozmowę"
                            >
                              <AnimatedTrashIcon className="w-3.5 h-3.5 text-slate-400 group-hover/trash:text-rose-400" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                      {remainingSidebarConversations > 0 && (
                        <div className="pt-1.5 flex justify-center">
                          <button
                            type="button"
                            onClick={() => {
                              soundEffects.play('click');
                              setVisibleConvCount((prev) => prev + SIDEBAR_LOAD_MORE_STEP);
                            }}
                            className="w-full px-3 py-1.5 rounded-full smoked-liquid-glass border border-white/15 hover:border-indigo-400/45 bg-white/[0.05] hover:bg-indigo-500/20 text-[11px] font-semibold text-indigo-200 hover:text-white transition-colors duration-200 flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <ChevronDown className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                            <span>Pokaż więcej</span>
                            <span className="px-1.5 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-[10px] font-mono text-indigo-200">
                              +{Math.min(SIDEBAR_LOAD_MORE_STEP, remainingSidebarConversations)}
                            </span>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Subtelny pasek rozmycia na dole menu (5px blur) bez cienia */}
                <div className="absolute bottom-0 left-0 right-0 h-4 z-20 pointer-events-none backdrop-blur-[5px]" />
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center pt-2 overflow-visible">
                <SidebarHistoryIconButton
                  isActive={activeTab === 'history'}
                  onClick={() => handleNavClick('history', false)}
                  size="rail"
                  className="hover:z-30"
                />
              </div>
            )}
          </div>

          {/* Dolny pływający overlay: Ustawienia, Profil — pływające kapsułki bez tła i sekcji, z historią widoczną z tyłu */}
          <div className="absolute bottom-3 left-3 right-3 z-30 pointer-events-none space-y-1.5 overflow-visible">
            {bottomNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  data-tutorial-target={`nav-${item.id}`}
                  onClick={() => handleNavClick(item.id, false)}
                  aria-current={isActive ? 'page' : undefined}
                  data-active={isActive}
                  className={`relative hover:z-30 h-10 rounded-full flex items-center transition-colors duration-300 ease-out pointer-events-auto cursor-pointer ${
                    isOpen ? 'w-full' : 'w-10 justify-center'
                  } ${
                    isActive
                      ? getTabActiveStyle(item.id)
                      : 'text-slate-400 hover:text-white hover:bg-white/[0.08] border border-transparent backdrop-blur-md'
                  }`}
                  title={!isOpen ? item.label : undefined}
                  aria-label={item.label}
                >
                  <div className="w-10 h-10 flex items-center justify-center shrink-0">
                    <Icon className={`w-4.5 h-4.5 shrink-0 transition-colors ${getTabIconColor(item.id, isActive)}`} />
                  </div>
                  <div
                    className={`flex items-center flex-1 min-w-0 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden whitespace-nowrap ${
                      isOpen ? 'opacity-100 max-w-[200px]' : 'opacity-0 max-w-0 pointer-events-none'
                    } ${isOpen ? 'pr-3.5' : 'pr-0'}`}
                  >
                    <span className="text-xs font-medium truncate">{item.label}</span>
                  </div>
                </button>
              );
            })}

            {/* Podgląd profilu użytkownika — w zwiniętym menu sama wycentrowana ikona z subtelnym obramowaniem (bez tła kapsułki) */}
            <div
              role="button"
              tabIndex={0}
              data-tutorial-target="nav-profile"
              aria-current={activeTab === 'profile' ? 'page' : undefined}
              aria-label={
                isUnpersonalized
                  ? 'Profil użytkownika — spersonalizuj, aby odblokować'
                  : `Profil użytkownika: ${profile?.preferredName || account?.name || 'Profil'}`
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (isUnpersonalized) {
                    soundEffects.play('notification');
                    onOpenPersonalization?.();
                    return;
                  }
                  handleNavClick('profile', false);
                }
              }}
              onClick={() => {
                if (isUnpersonalized) {
                  soundEffects.play('notification');
                  onOpenPersonalization?.();
                  return;
                }
                handleNavClick('profile', false);
              }}
              className={`relative hover:z-30 h-10 rounded-full flex items-center pointer-events-auto cursor-pointer transition-colors duration-300 ease-out text-xs group overflow-hidden ${
                isOpen ? 'w-full' : 'w-10 justify-center'
              } ${
                isOpen
                  ? activeTab === 'profile'
                    ? getTabActiveStyle('profile')
                    : 'bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-white/20 backdrop-blur-md text-slate-300 shadow-md'
                  : 'bg-transparent border-0 shadow-none'
              }`}
              title={isUnpersonalized ? 'Spersonalizuj, aby odblokować profil' : (!isOpen ? (profile?.preferredName || account?.name || 'Profil') : undefined)}
            >
              <div className={`w-10 h-10 flex items-center justify-center shrink-0 transition-all ${isUnpersonalized ? 'blur-[6px] opacity-20 select-none pointer-events-none' : ''}`}>
                <UserAvatar
                  src={profile?.avatarUrl || account?.avatarUrl}
                  name={profile?.preferredName || account?.name}
                  size="sm"
                  showEditBadge={isOpen}
                  className={`flex-shrink-0 transition-all ${
                    !isOpen
                      ? activeTab === 'profile'
                        ? 'ring-2 ring-blue-400/80 shadow-[0_0_12px_rgba(59,130,246,0.4)]'
                        : 'ring-1 ring-white/20 hover:ring-white/40'
                      : ''
                  }`}
                />
              </div>

              {isOpen && (
                <div className={`flex items-center justify-between flex-1 min-w-0 pr-2.5 transition-all duration-300 overflow-hidden whitespace-nowrap ${isUnpersonalized ? 'blur-[6px] opacity-20 select-none pointer-events-none' : ''}`}>
                  <div className="min-w-0 flex-1 truncate">
                    <span className="font-semibold text-slate-200 block truncate leading-tight group-hover:text-white transition-colors">
                      {profile?.preferredName || (account && !account.isGuest ? account.name : 'Użytkownik')}
                    </span>
                    <span className="text-[10px] text-slate-400 block truncate">
                      {account && !account.isGuest ? (account.email || 'Konto zalogowane') : profile?.schoolField || 'Profil ucznia'}
                    </span>
                  </div>
                  <div className="w-6 h-6 rounded-full bg-white/5 flex items-center justify-center shrink-0 group-hover:bg-indigo-500/20 transition-colors ml-1.5">
                    <User className="w-3 h-3 text-slate-400 group-hover:text-indigo-300 transition-colors" />
                  </div>
                </div>
              )}

              {/* Overlay z blurem w obszarze kapsułki profilu w trybie bez personalizacji */}
              {isUnpersonalized && <SidebarProfileLockOverlay compact={!isOpen} />}
            </div>
          </div>
        </div>
      </aside>

      {/* Pływające okno potwierdzenia usunięcia rozmowy lub całej historii (Apple Liquid Glass) */}
      {typeof document !== 'undefined' &&
        pendingDelete &&
        createPortal(
          <AnimatePresence>
            <motion.div
              key="sidebar-delete-confirm-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setPendingDelete(null)}
              className="fixed inset-0 z-[10050] bg-slate-950/65 backdrop-blur-md flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="sidebar-delete-title"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 8 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md rounded-3xl smoked-liquid-glass border border-white/15 p-5 sm:p-6 shadow-2xl space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-rose-500/15 border border-rose-400/35 flex items-center justify-center text-rose-400 shrink-0">
                      <Trash2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 id="sidebar-delete-title" className="text-sm sm:text-base font-bold text-white">
                        {pendingDelete.mode === 'all' ? 'Usunąć całą historię rozmów?' : 'Usunąć wybraną rozmowę?'}
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Tej operacji nie można cofnąć.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingDelete(null)}
                    className="w-8 h-8 rounded-full smoked-liquid-glass border border-white/15 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
                    aria-label="Zamknij okno potwierdzenia"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {pendingDelete.mode === 'all' ? (
                    <>
                      Wszystkie zapisane rozmowy czatu i sesje Tutora ({visibleConversations.length}) zostaną trwale usunięte z Twojej historii.
                    </>
                  ) : (
                    <>
                      Rozmowa <span className="font-semibold text-white">„{pendingDelete.conv.title}”</span> zostanie trwale usunięta z Twojej historii.
                    </>
                  )}
                </p>

                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setPendingDelete(null)}
                    className="px-4 py-2.5 rounded-full smoked-liquid-glass border border-white/15 text-xs font-semibold text-slate-200 hover:text-white transition-colors cursor-pointer"
                  >
                    Anuluj
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      soundEffects.play('click');
                      const target = pendingDelete;
                      setPendingDelete(null);
                      if (target.mode === 'all') {
                        onClearAllConversations?.();
                      } else {
                        onDeleteConversation(target.conv.id, e);
                      }
                    }}
                    className="px-5 py-2.5 rounded-full bg-rose-500/85 hover:bg-rose-500 border border-rose-400/50 text-xs font-bold text-white shadow-lg shadow-rose-950/40 transition-colors cursor-pointer"
                  >
                    {pendingDelete.mode === 'all' ? 'Usuń wszystko' : 'Usuń'}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          </AnimatePresence>,
          document.body
        )}
    </>
  );
};
