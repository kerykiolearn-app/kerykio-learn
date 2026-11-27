import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { useOverlayHistorySync } from '../../hooks/useOverlayHistorySync';
import { useMotionPreferences } from '../../utils/motionPreferences';

export interface GlassHelpTileItem {
  id: string;
  title: string;
  description: React.ReactNode;
  badge?: string;
  icon: React.ReactNode;
  accentClassName?: string;
  fullWidth?: boolean;
}

export interface GlassHelpOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  historyId: string;
  placement?: 'dropdown' | 'modal';
  title: string;
  subtitle: string;
  badge?: string;
  headerIcon: React.ReactNode;
  headerAccentClassName?: string;
  ariaLabel: string;
  tiles: GlassHelpTileItem[];
  triggerContainerRef?: React.RefObject<HTMLElement | null>;
  gridColumns?: 1 | 2;
}

export const GlassHelpOverlay: React.FC<GlassHelpOverlayProps> = ({
  isOpen,
  onClose,
  historyId,
  placement = 'dropdown',
  title,
  subtitle,
  badge,
  headerIcon,
  headerAccentClassName = 'bg-indigo-500/20 border-indigo-400/35 text-indigo-300',
  ariaLabel,
  tiles,
  triggerContainerRef,
  gridColumns = 1,
}) => {
  const prefersSystemReduced = Boolean(useReducedMotion());
  const { reducedMotion: appReducedMotion, deletedMotion } = useMotionPreferences();
  const reduceMotion = prefersSystemReduced || appReducedMotion || deletedMotion;

  const dialogRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const [headerHeight, setHeaderHeight] = useState(68);
  const [hasScrolledUnderHeader, setHasScrolledUnderHeader] = useState(false);
  const [mobileDropdownTop, setMobileDropdownTop] = useState<number | null>(null);
  const [desktopDropdownWidth, setDesktopDropdownWidth] = useState<number | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useOverlayHistorySync(historyId, isOpen, onClose);

  // Dynamiczne dopasowanie pozycji na mobile (< 640px) oraz bezpiecznej szerokości na tablecie/desktopie (>= 640px),
  // uwzględniające szerokość bocznego menu (Sidebar) oraz przycinających kontenerów przodków
  useEffect(() => {
    if (!isOpen || placement !== 'dropdown') {
      setMobileDropdownTop(null);
      setDesktopDropdownWidth(null);
      return;
    }

    const resolveClippingBounds = (): { left: number; container: HTMLElement | null } => {
      let left = 12;
      let observedContainer: HTMLElement | null = null;
      let cursor = triggerContainerRef?.current?.parentElement ?? null;
      while (cursor && cursor !== document.body) {
        const style = window.getComputedStyle(cursor);
        const clipsHorizontally =
          cursor.tagName === 'MAIN' ||
          style.overflowX === 'hidden' ||
          style.overflowX === 'clip' ||
          style.overflowY === 'auto';
        if (clipsHorizontally) {
          const rect = cursor.getBoundingClientRect();
          if (rect.width > 200) {
            left = Math.max(left, Math.ceil(rect.left) + 12);
            if (!observedContainer) observedContainer = cursor;
          }
        }
        cursor = cursor.parentElement;
      }
      return { left, container: observedContainer };
    };

    const updateDropdownGeometry = () => {
      if (typeof window === 'undefined') return;
      const triggerRect = triggerContainerRef?.current?.getBoundingClientRect();

      if (window.innerWidth < 640) {
        setDesktopDropdownWidth(null);
        if (triggerRect && triggerRect.bottom > 0) {
          const clampedTop = Math.max(56, Math.min(Math.round(triggerRect.bottom + 10), Math.round(window.innerHeight * 0.4)));
          setMobileDropdownTop(clampedTop);
        } else {
          setMobileDropdownTop(64);
        }
        return;
      }

      setMobileDropdownTop(null);
      if (triggerRect && triggerRect.right > 0) {
        const { left: boundsLeft } = resolveClippingBounds();
        const availableWidth = Math.floor(triggerRect.right - boundsLeft);
        const clampedWidth = Math.max(280, Math.min(560, availableWidth));
        setDesktopDropdownWidth(clampedWidth);
      } else {
        setDesktopDropdownWidth(560);
      }
    };

    updateDropdownGeometry();
    window.addEventListener('resize', updateDropdownGeometry);

    const { container } = resolveClippingBounds();
    let containerObserver: ResizeObserver | null = null;
    if (container && typeof ResizeObserver !== 'undefined') {
      containerObserver = new ResizeObserver(updateDropdownGeometry);
      containerObserver.observe(container);
    }

    return () => {
      window.removeEventListener('resize', updateDropdownGeometry);
      containerObserver?.disconnect();
    };
  }, [isOpen, placement, triggerContainerRef]);

  // Pomiar wysokości pływającego nagłówka gwarantuje brak nachodzenia na pierwszy kafelek niezależnie od szerokości ekranu
  useEffect(() => {
    if (!isOpen) return;
    const headerEl = headerRef.current;
    if (!headerEl) return;

    const updateHeight = () => {
      const nextHeight = Math.ceil(headerEl.getBoundingClientRect().height);
      if (nextHeight > 0) {
        setHeaderHeight(nextHeight);
      }
    };

    updateHeight();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateHeight);
    observer.observe(headerEl);
    return () => observer.disconnect();
  }, [isOpen, title, subtitle, badge]);

  // Reset scrollTop po otwarciu oraz śledzenie subtelnej separacji podczas przewijania pod nagłówkiem
  useEffect(() => {
    if (!isOpen) {
      setHasScrolledUnderHeader(false);
      return;
    }
    const scrollEl = scrollRef.current;
    if (scrollEl) {
      scrollEl.scrollTop = 0;
    }
    const frameId = requestAnimationFrame(() => {
      dialogRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frameId);
  }, [isOpen]);

  // Obsługa Escape + kliknięcia poza kontenerem (bez kolidowania z przyciskiem '?' w triggerContainerRef)
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (dialogRef.current?.contains(target)) return;
      if (triggerContainerRef?.current?.contains(target)) return;
      onCloseRef.current();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        const triggerBtn = triggerContainerRef?.current?.querySelector('button');
        if (triggerBtn instanceof HTMLElement) {
          requestAnimationFrame(() => triggerBtn.focus({ preventScroll: true }));
        }
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, triggerContainerRef]);

  // Blokada przewijania tła strony dla modala pełnoekranowego
  useEffect(() => {
    if (!isOpen || placement !== 'modal') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, placement]);

  const scrollPaddingTop = headerHeight + 20;

  const layeredCardBody = (
    <motion.div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      tabIndex={-1}
      initial={
        reduceMotion
          ? { opacity: 0 }
          : placement === 'modal'
          ? { opacity: 0, y: 14, scale: 0.975 }
          : { opacity: 0, y: -8, scale: 0.975 }
      }
      animate={
        reduceMotion
          ? { opacity: 1 }
          : { opacity: 1, y: 0, scale: 1 }
      }
      exit={
        reduceMotion
          ? { opacity: 0 }
          : placement === 'modal'
          ? { opacity: 0, y: 10, scale: 0.98 }
          : { opacity: 0, y: -6, scale: 0.98 }
      }
      transition={{ duration: reduceMotion ? 0.12 : 0.24, ease: [0.22, 1, 0.36, 1] }}
      onClick={(e) => e.stopPropagation()}
      style={
        placement === 'dropdown'
          ? mobileDropdownTop !== null
            ? {
                top: `${mobileDropdownTop}px`,
                maxHeight: `calc(100dvh - ${mobileDropdownTop + 16}px - env(safe-area-inset-bottom, 0px))`,
              }
            : desktopDropdownWidth !== null
            ? {
                width: `${desktopDropdownWidth}px`,
              }
            : undefined
          : undefined
      }
      className={
        placement === 'modal'
          ? 'glass-help-shell relative z-50 w-full max-w-3xl max-h-[min(86dvh,760px)] flex flex-col rounded-[28px] overflow-hidden outline-none'
          : 'glass-help-shell fixed left-3 right-3 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2.5 sm:w-[min(560px,calc(100vw-2rem))] z-50 max-h-[calc(100dvh-5.25rem-env(safe-area-inset-bottom,0px))] sm:max-h-[min(78vh,620px)] flex flex-col rounded-[28px] overflow-hidden outline-none'
      }
    >
      {/* 1. PŁYWAJĄCY NAGŁÓWEK LIQUID GLASS (z widocznym odstępem od krawędzi, bez przycisku X) */}
      <div
        ref={headerRef}
        className={`glass-help-header pointer-events-none absolute top-2.5 left-2.5 right-2.5 z-20 rounded-[22px] px-3.5 py-2.5 sm:px-4 sm:py-3 flex items-center gap-3 transition-shadow duration-200 ${
          hasScrolledUnderHeader
            ? 'shadow-[inset_0_1px_1px_rgba(255,255,255,0.26),0_14px_34px_-8px_rgba(0,0,0,0.58)]'
            : ''
        }`}
      >
        <div
          className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 shadow-[inset_0_1px_1px_rgba(255,255,255,0.25)] ${headerAccentClassName}`}
        >
          {headerIcon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-xs sm:text-sm font-bold text-white tracking-tight leading-snug">
              {title}
            </h3>
            {badge && (
              <span className="px-2.5 py-0.5 rounded-full text-[9px] sm:text-[10px] font-semibold bg-white/[0.10] text-slate-100 border border-white/15 shrink-0">
                {badge}
              </span>
            )}
          </div>
          <p className="text-[10px] sm:text-[11px] text-slate-300 leading-snug mt-0.5">
            {subtitle}
          </p>
        </div>
      </div>

      {/* 2. NIEZALEŻNIE PRZEWIJAJĄCE SIĘ KAFELKI INFORMACYJNE POD PŁYWAJĄCYM NAGŁÓWKIEM */}
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const nextScrolled = e.currentTarget.scrollTop > 4;
          if (nextScrolled !== hasScrolledUnderHeader) {
            setHasScrolledUnderHeader(nextScrolled);
          }
        }}
        style={{
          paddingTop: `${scrollPaddingTop}px`,
          WebkitMaskImage:
            'linear-gradient(to bottom, transparent 0px, black 12px, black calc(100% - 10px), transparent 100%)',
          maskImage:
            'linear-gradient(to bottom, transparent 0px, black 12px, black calc(100% - 10px), transparent 100%)',
        }}
        className="relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain formula-scroll px-2.5 sm:px-3 pb-3.5 text-left"
      >
        <div
          className={
            gridColumns === 2
              ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3'
              : 'flex flex-col gap-2.5 sm:gap-3'
          }
        >
          {tiles.map((tile, idx) => (
            <motion.article
              key={tile.id}
              initial={
                reduceMotion
                  ? { opacity: 1 }
                  : { opacity: 0.72, y: 8, scale: 0.985 }
              }
              whileInView={
                reduceMotion
                  ? { opacity: 1 }
                  : { opacity: 1, y: 0, scale: 1 }
              }
              viewport={{ root: scrollRef, amount: 0.02, once: false }}
              transition={
                reduceMotion
                  ? { duration: 0.08 }
                  : {
                      duration: 0.24,
                      delay: Math.min(idx * 0.025, 0.16),
                      ease: [0.22, 1, 0.36, 1],
                    }
              }
              className={`glass-help-tile rounded-[22px] p-3.5 sm:p-4 flex items-start gap-3 ${
                tile.fullWidth && gridColumns === 2 ? 'sm:col-span-2' : ''
              } ${tile.accentClassName || ''}`}
            >
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/[0.08] border border-white/15 flex items-center justify-center shrink-0 mt-0.5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.2)]">
                {tile.icon}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="font-bold text-xs sm:text-[13px] text-white leading-snug">
                    {tile.title}
                  </h4>
                  {tile.badge && (
                    <span className="text-[9px] sm:text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/[0.09] text-slate-200 border border-white/15 shrink-0">
                      {tile.badge}
                    </span>
                  )}
                </div>
                <p className="text-[11px] sm:text-xs text-slate-300 leading-relaxed">
                  {tile.description}
                </p>
              </div>
            </motion.article>
          ))}
        </div>
      </div>
    </motion.div>
  );

  return (
    <AnimatePresence>
      {isOpen && (
        placement === 'modal' ? (
          <motion.div
            key="glass-help-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.1 : 0.2 }}
            onClick={onClose}
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-md overscroll-none"
          >
            {layeredCardBody}
          </motion.div>
        ) : (
          <React.Fragment key="glass-help-dropdown-layer">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduceMotion ? 0.1 : 0.18 }}
              onClick={onClose}
              className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[2px] cursor-pointer overscroll-none"
              aria-hidden="true"
            />
            {layeredCardBody}
          </React.Fragment>
        )
      )}
    </AnimatePresence>
  );
};
