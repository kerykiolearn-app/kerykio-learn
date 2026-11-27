import React, { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { soundEffects } from '../../utils/soundEffects';
import { useMotionPreferences } from '../../utils/motionPreferences';

export interface CapsuleNavItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ReactNode | ((isActive: boolean, isHovered: boolean) => React.ReactNode);
  renderIcon?: (isActive: boolean, isHovered: boolean) => React.ReactNode;
  badge?: string | number;
  count?: number;
  color?: 'indigo' | 'purple' | 'emerald' | 'blue' | 'sky' | 'cyan' | 'amber';
}

const getActivePillClasses = (color?: string) => {
  switch (color) {
    case 'purple':
      return 'bg-purple-500/[0.10] border border-purple-400/35 shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_16px_rgba(168,85,247,0.18)]';
    case 'emerald':
      return 'bg-emerald-500/[0.10] border border-emerald-400/35 shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_16px_rgba(16,185,129,0.18)]';
    case 'blue':
      return 'bg-blue-500/[0.10] border border-blue-400/35 shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_16px_rgba(59,130,246,0.18)]';
    case 'cyan':
      return 'bg-cyan-500/[0.10] border border-cyan-400/35 shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_16px_rgba(6,182,212,0.18)]';
    case 'sky':
      return 'bg-sky-500/[0.10] border border-sky-400/35 shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_16px_rgba(14,165,233,0.18)]';
    case 'amber':
      return 'bg-amber-500/[0.10] border border-amber-400/35 shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_16px_rgba(245,158,11,0.18)]';
    case 'indigo':
    default:
      return 'bg-indigo-500/[0.10] border border-indigo-400/35 shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_16px_rgba(79,70,229,0.18)]';
  }
};

interface FloatingCapsuleNavProps<T extends string = string> {
  items: CapsuleNavItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  className?: string;
  pillClassName?: string;
  size?: 'sm' | 'md';
  layoutId?: string;
  borderless?: boolean;
  alwaysShowLabels?: boolean;
  ariaLabel?: string;
  controlsId?: string;
}

export function FloatingCapsuleNav<T extends string = string>({
  items,
  activeId,
  onChange,
  className = '',
  pillClassName = '',
  size = 'md',
  layoutId = 'floating-capsule-active-pill',
  borderless = false,
  alwaysShowLabels = false,
  ariaLabel = 'Nawigacja w kapsułkach',
  controlsId
}: FloatingCapsuleNavProps<T>) {
  const prefersReducedMotion = useReducedMotion();
  const { deletedMotion, reducedMotion } = useMotionPreferences();
  const instantMotion = deletedMotion;
  const softReducedMotion = !deletedMotion && (reducedMotion || Boolean(prefersReducedMotion));
  const limitMenuMotion = instantMotion || softReducedMotion;
  const isSmall = size === 'sm';
  const [hoveredId, setHoveredId] = useState<T | null>(null);
  const activeTabRef = React.useRef<HTMLButtonElement | null>(null);
  const navRef = React.useRef<HTMLElement | null>(null);
  const tabRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});

  React.useEffect(() => {
    const nav = navRef.current;
    const tab = tabRefs.current[activeId] ?? activeTabRef.current;
    if (!nav || !tab) return;

    const ensureActiveVisible = (smooth: boolean) => {
      if (nav.scrollWidth <= nav.clientWidth + 1) return;
      const tabRect = tab.getBoundingClientRect();
      const navRect = nav.getBoundingClientRect();
      if (tabRect.left < navRect.left + 6 || tabRect.right > navRect.right - 6) {
        const delta = (tabRect.left + tabRect.width / 2) - (navRect.left + navRect.width / 2);
        const targetLeft = Math.max(0, nav.scrollLeft + delta);
        if (!smooth || limitMenuMotion) {
          nav.scrollLeft = targetLeft;
        } else {
          nav.scrollTo({ left: targetLeft, behavior: 'smooth' });
        }
      }
    };

    ensureActiveVisible(false);
    const rafId = window.requestAnimationFrame(() => ensureActiveVisible(false));
    const timer1 = window.setTimeout(() => ensureActiveVisible(false), 120);
    const timer2 = window.setTimeout(() => ensureActiveVisible(true), 240);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => ensureActiveVisible(false));
      ro.observe(tab);
      ro.observe(nav);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timer1);
      window.clearTimeout(timer2);
      ro?.disconnect();
    };
  }, [activeId, limitMenuMotion, items.length]);

  const isFullWidth = className.includes('w-full');
  const outerContainerClasses = borderless
    ? `relative ${isFullWidth ? 'flex w-full' : 'inline-flex'} items-center min-w-0 max-w-full bg-transparent border-0 shadow-none ${className}`
    : `relative ${isFullWidth ? 'flex w-full' : 'inline-flex'} items-center min-w-0 max-w-full rounded-full liquid-glass border border-subtle/50 backdrop-blur-[24px] shadow-xl overflow-hidden ${className}`;

  const navClasses = borderless
    ? `relative flex items-center gap-1.5 px-1.5 py-1.5 overflow-x-auto no-scrollbar touch-pan-x overscroll-x-contain min-w-0 max-w-full ${isFullWidth ? 'w-full justify-between' : ''}`
    : `relative flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x overscroll-x-contain min-w-0 max-w-full ${isFullWidth ? 'w-full justify-between' : ''} px-2.5 py-1.5`;

  return (
    <div
      className={outerContainerClasses}
      data-fluid-tier={!borderless ? 'section' : undefined}
    >
      <nav
        ref={navRef}
        role="tablist"
        aria-label={ariaLabel}
        className={navClasses}
      >
        {items.map((item, index) => {
          const isActive = item.id === activeId;
          const isHovered = !instantMotion && hoveredId === item.id;

          // Renderowanie ikony (obsługa funkcji ze statusem isActive i isHovered)
          let iconNode: React.ReactNode;
          if (item.renderIcon) {
            iconNode = item.renderIcon(isActive, isHovered);
          } else if (typeof item.icon === 'function') {
            iconNode = (item.icon as any)(isActive, isHovered);
          } else {
            iconNode = item.icon;
          }

          return (
            <motion.button
              key={item.id}
              ref={(el) => {
                tabRefs.current[item.id] = el;
                if (isActive) {
                  activeTabRef.current = el;
                }
              }}
              id={`capsule-tab-${item.id}`}
              data-tab-id={item.id}
              role="tab"
              aria-selected={isActive}
              aria-controls={controlsId}
              aria-label={item.label}
              title={item.label}
              onKeyDown={(e) => {
                if (items.length <= 1) return;
                let nextIndex = -1;
                if (e.key === 'ArrowRight') {
                  nextIndex = (index + 1) % items.length;
                } else if (e.key === 'ArrowLeft') {
                  nextIndex = (index - 1 + items.length) % items.length;
                } else if (e.key === 'Home') {
                  nextIndex = 0;
                } else if (e.key === 'End') {
                  nextIndex = items.length - 1;
                }
                if (nextIndex === -1) return;
                e.preventDefault();
                const targetItem = items[nextIndex];
                if (targetItem.id !== activeId) {
                  soundEffects.play('nav');
                  onChange(targetItem.id);
                }
                tabRefs.current[targetItem.id]?.focus();
              }}
              onMouseEnter={() => setHoveredId(item.id)}
              onMouseLeave={() => setHoveredId((cur) => (cur === item.id ? null : cur))}
              transition={
                instantMotion
                  ? { duration: 0 }
                  : softReducedMotion
                  ? { duration: 0.12, ease: 'easeOut' }
                  : { duration: 0.42, ease: [0.16, 1, 0.3, 1] }
              }
              onClick={() => {
                if (!isActive) {
                  soundEffects.play('nav');
                }
                onChange(item.id);
              }}
              data-active={isActive}
              type="button"
              className={`relative flex items-center justify-center font-medium rounded-full transition-all cursor-pointer select-none whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 ${isFullWidth ? 'flex-1 min-w-0' : 'shrink-0'} ${
                isSmall ? 'h-8 px-2.5 sm:px-3 text-xs' : 'h-9 px-3 sm:px-3.5 text-xs sm:text-sm'
              } ${
                isActive
                  ? `text-white font-semibold ${borderless ? 'border border-white/20 shadow-md' : ''}`
                  : borderless
                  ? 'text-slate-300 hover:text-white bg-slate-900/40 hover:bg-slate-900/70 border border-white/10 hover:border-white/20 backdrop-blur-xl shadow-sm'
                  : 'text-slate-400 hover:text-white hover:bg-white/5'
              } ${pillClassName}`}
            >
              {isActive && (
                <motion.div
                  layout={!limitMenuMotion}
                  layoutId={limitMenuMotion ? undefined : layoutId}
                  initial={instantMotion ? false : softReducedMotion ? { opacity: 0 } : undefined}
                  animate={{ opacity: 1 }}
                  className={`floating-capsule-active-pill absolute inset-0 rounded-full backdrop-blur-2xl pointer-events-none ${getActivePillClasses(item.color)}`}
                  transition={
                    instantMotion
                      ? { duration: 0 }
                      : softReducedMotion
                      ? { duration: 0.12, ease: 'easeOut' }
                      : { type: 'spring', stiffness: 320, damping: 30, mass: 0.8 }
                  }
                />
              )}

              <span className="relative z-10 flex items-center gap-1.5 sm:gap-2">
                <span className="shrink-0 flex items-center justify-center">
                  {iconNode}
                </span>

                {alwaysShowLabels ? (
                  <span className="whitespace-nowrap">{item.label}</span>
                ) : (
                  isActive && (
                    <motion.span
                      initial={
                        instantMotion
                          ? false
                          : softReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, x: -6, width: 0 }
                      }
                      animate={{ opacity: 1, x: 0, width: 'auto' }}
                      exit={
                        instantMotion
                          ? undefined
                          : softReducedMotion
                          ? { opacity: 0 }
                          : { opacity: 0, x: -6, width: 0 }
                      }
                      transition={
                        instantMotion
                          ? { duration: 0 }
                          : softReducedMotion
                          ? { duration: 0.12, ease: 'easeOut' }
                          : { duration: 0.2 }
                      }
                      className="overflow-hidden whitespace-nowrap"
                    >
                      {item.label}
                    </motion.span>
                  )
                )}

                {(item.badge !== undefined || item.count !== undefined) && (
                  <span
                    className={`relative z-10 px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {item.badge !== undefined ? item.badge : item.count}
                  </span>
                )}
              </span>
            </motion.button>
          );
        })}
      </nav>
    </div>
  );
}
