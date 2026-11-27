import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
import { soundEffects } from '../../utils/soundEffects';
import { useMotionPreferences } from '../../utils/motionPreferences';
import { screenReader } from '../../services/screenReaderService';

export interface LiquidGlassSelectOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

type OptionInput = LiquidGlassSelectOption | string;

function normalizeOptions(options: ReadonlyArray<OptionInput>): LiquidGlassSelectOption[] {
  return options.map((opt) =>
    typeof opt === 'string' ? { value: opt, label: opt } : opt
  );
}

interface FloatingPosition {
  left: number;
  top: number;
  width: number;
  openUpward: boolean;
  maxHeight: number;
}

function computeFloatingPosition(
  anchorEl: HTMLElement | null,
  preferredMaxHeight = 252
): FloatingPosition | null {
  if (!anchorEl || typeof window === 'undefined') return null;
  const rect = anchorEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const gap = 8;
  const margin = 12;

  const spaceBelow = vh - rect.bottom - gap - margin;
  const spaceAbove = rect.top - gap - margin;
  const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;

  const availableSpace = openUpward ? spaceAbove : spaceBelow;
  const maxHeight = Math.max(132, Math.min(preferredMaxHeight, availableSpace));
  const width = Math.min(Math.max(rect.width, 180), vw - margin * 2);
  const left = Math.max(margin, Math.min(rect.left, vw - width - margin));
  const top = openUpward ? rect.top - gap : rect.bottom + gap;

  return { left, top, width, openUpward, maxHeight };
}

export interface LiquidGlassSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<OptionInput>;
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  menuClassName?: string;
  maxMenuHeight?: number;
}

/**
 * Reusable Liquid Glass select dropdown rendered into a viewport-aware portal.
 */
export const LiquidGlassSelect: React.FC<LiquidGlassSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Wybierz opcję...',
  ariaLabel,
  id,
  disabled = false,
  className = '',
  triggerClassName = '',
  menuClassName = '',
  maxMenuHeight = 252,
}) => {
  const normalized = useMemo(() => normalizeOptions(options), [options]);
  const selectedOption = normalized.find((o) => o.value === value) ?? null;

  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [pos, setPos] = useState<FloatingPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const generatedId = useId();
  const listboxId = `lg-select-listbox-${generatedId}`;

  const { reducedMotion, deletedMotion } = useMotionPreferences();
  const instantMotion = deletedMotion;

  const updatePosition = () => {
    setPos(computeFloatingPosition(triggerRef.current, maxMenuHeight));
  };

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
  }, [isOpen, maxMenuHeight]);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const selectedIdx = normalized.findIndex((o) => o.value === value && !o.disabled);
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : normalized.findIndex((o) => !o.disabled));

    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    const handleScrollOrResize = () => updatePosition();
    const handleGlobalEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick, { passive: true });
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('keydown', handleGlobalEscape, true);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('keydown', handleGlobalEscape, true);
    };
  }, [isOpen, maxMenuHeight]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0) return;
    optionRefs.current[highlightedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, highlightedIndex]);

  const selectOption = (opt: LiquidGlassSelectOption) => {
    if (opt.disabled) return;
    soundEffects.play('click');
    onChange(opt.value);
    screenReader.announce(`Wybrano: ${opt.label}`, 'polite');
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const moveHighlight = (direction: 1 | -1) => {
    if (normalized.length === 0) return;
    let next = highlightedIndex;
    for (let i = 0; i < normalized.length; i += 1) {
      next = (next + direction + normalized.length) % normalized.length;
      if (!normalized[next]?.disabled) {
        setHighlightedIndex(next);
        return;
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
      } else {
        moveHighlight(1);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
      } else {
        moveHighlight(-1);
      }
    } else if (e.key === 'Home' && isOpen) {
      e.preventDefault();
      const firstIdx = normalized.findIndex((o) => !o.disabled);
      if (firstIdx >= 0) setHighlightedIndex(firstIdx);
    } else if (e.key === 'End' && isOpen) {
      e.preventDefault();
      for (let i = normalized.length - 1; i >= 0; i -= 1) {
        if (!normalized[i]?.disabled) {
          setHighlightedIndex(i);
          break;
        }
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!isOpen) {
        soundEffects.play('click');
        setIsOpen(true);
      } else if (highlightedIndex >= 0 && normalized[highlightedIndex]) {
        selectOption(normalized[highlightedIndex]);
      }
    } else if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === 'Tab' && isOpen) {
      setIsOpen(false);
    }
  };

  const menuPortal =
    typeof document !== 'undefined' &&
    createPortal(
      <AnimatePresence>
        {isOpen && pos && (
          <motion.div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel || placeholder}
            initial={
              instantMotion
                ? false
                : reducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: pos.openUpward ? 8 : -8, scale: 0.965 }
            }
            animate={
              instantMotion
                ? { opacity: 1 }
                : reducedMotion
                ? { opacity: 1 }
                : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              instantMotion
                ? undefined
                : reducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: pos.openUpward ? 6 : -6, scale: 0.975 }
            }
            transition={
              instantMotion
                ? { duration: 0 }
                : reducedMotion
                ? { duration: 0.12 }
                : { duration: 0.18, ease: [0.16, 1, 0.3, 1] }
            }
            style={{
              position: 'fixed',
              left: `${pos.left}px`,
              top: pos.openUpward ? undefined : `${pos.top}px`,
              bottom: pos.openUpward && typeof window !== 'undefined' ? `${window.innerHeight - pos.top}px` : undefined,
              width: `${pos.width}px`,
              transformOrigin: pos.openUpward ? 'bottom center' : 'top center',
              zIndex: 10060,
            }}
            className={`liquid-glass-select-menu rounded-3xl p-1 overflow-hidden select-none ${menuClassName}`}
          >
            <div
              className="overflow-y-auto overscroll-contain no-scrollbar space-y-0.5"
              style={{ maxHeight: `${pos.maxHeight}px` }}
            >
              {normalized.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={`${opt.value}-${idx}`}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    id={`${listboxId}-opt-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    data-fluid-tier="control"
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                    }}
                    onClick={() => selectOption(opt)}
                    className={`liquid-glass-select-option w-full text-left px-3.5 py-2 rounded-2xl text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      isSelected
                        ? 'liquid-glass-select-option-selected font-semibold'
                        : isHighlighted
                        ? 'liquid-glass-select-option-active'
                        : ''
                    } ${opt.disabled ? 'opacity-45 cursor-not-allowed' : ''}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate leading-snug">{opt.label}</div>
                      {opt.description && (
                        <div className="text-[10px] opacity-75 truncate mt-0.5">
                          {opt.description}
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 shrink-0 liquid-glass-select-check" />
                    )}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>,
      document.body
    );

  return (
    <div className={`relative w-full ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-activedescendant={
          isOpen && highlightedIndex >= 0 ? `${listboxId}-opt-${highlightedIndex}` : undefined
        }
        aria-label={ariaLabel}
        disabled={disabled}
        data-fluid-tier="control"
        onKeyDown={handleKeyDown}
        onClick={() => {
          if (disabled) return;
          soundEffects.play('click');
          setIsOpen((prev) => {
            const next = !prev;
            if (next) updatePosition();
            return next;
          });
        }}
        className={`liquid-glass-select-trigger w-full flex items-center justify-between gap-2 rounded-full px-4 py-2.5 text-xs text-left cursor-pointer transition-all ${
          isOpen ? 'liquid-glass-select-trigger-open' : ''
        } ${triggerClassName}`}
      >
        <span className={`truncate ${selectedOption ? '' : 'opacity-60'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 opacity-75 transition-transform duration-200 ${
            isOpen ? 'rotate-180 opacity-100' : ''
          }`}
        />
      </button>
      {menuPortal}
    </div>
  );
};

export interface LiquidGlassComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<string>;
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  maxMenuHeight?: number;
}

/**
 * Searchable Liquid Glass combobox replacing native <input list> + <datalist>.
 */
export const LiquidGlassCombobox: React.FC<LiquidGlassComboboxProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Wpisz lub wybierz...',
  ariaLabel,
  id,
  disabled = false,
  className = '',
  inputClassName = '',
  maxMenuHeight = 252,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [showAllOptions, setShowAllOptions] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [pos, setPos] = useState<FloatingPosition | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const generatedId = useId();
  const listboxId = `lg-combo-listbox-${generatedId}`;

  const { reducedMotion, deletedMotion } = useMotionPreferences();
  const instantMotion = deletedMotion;

  const filteredOptions = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q || showAllOptions) return options;
    const exactMatch = options.some((opt) => opt.toLowerCase() === q);
    if (exactMatch) return options;
    return options.filter((opt) => opt.toLowerCase().includes(q));
  }, [options, value, showAllOptions]);

  const updatePosition = () => {
    setPos(computeFloatingPosition(containerRef.current, maxMenuHeight));
  };

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
  }, [isOpen, maxMenuHeight]);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        !containerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setIsOpen(false);
        setShowAllOptions(false);
      }
    };

    const handleScrollOrResize = () => updatePosition();
    const handleGlobalEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
        setShowAllOptions(false);
        inputRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick, { passive: true });
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('keydown', handleGlobalEscape, true);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('keydown', handleGlobalEscape, true);
    };
  }, [isOpen, maxMenuHeight]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0) return;
    optionRefs.current[highlightedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, highlightedIndex]);

  const selectValue = (opt: string) => {
    soundEffects.play('click');
    onChange(opt);
    screenReader.announce(`Wybrano: ${opt}`, 'polite');
    setIsOpen(false);
    setShowAllOptions(false);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(0);
      } else if (filteredOptions.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filteredOptions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(Math.max(0, filteredOptions.length - 1));
      } else if (filteredOptions.length > 0) {
        setHighlightedIndex((prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length);
      }
    } else if (e.key === 'Enter' && isOpen && highlightedIndex >= 0 && filteredOptions[highlightedIndex]) {
      e.preventDefault();
      selectValue(filteredOptions[highlightedIndex]);
    } else if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      setShowAllOptions(false);
    }
  };

  const menuPortal =
    typeof document !== 'undefined' &&
    createPortal(
      <AnimatePresence>
        {isOpen && pos && filteredOptions.length > 0 && (
          <motion.div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel || placeholder}
            initial={
              instantMotion
                ? false
                : reducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: pos.openUpward ? 8 : -8, scale: 0.965 }
            }
            animate={
              instantMotion
                ? { opacity: 1 }
                : reducedMotion
                ? { opacity: 1 }
                : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              instantMotion
                ? undefined
                : reducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: pos.openUpward ? 6 : -6, scale: 0.975 }
            }
            transition={
              instantMotion
                ? { duration: 0 }
                : reducedMotion
                ? { duration: 0.12 }
                : { duration: 0.18, ease: [0.16, 1, 0.3, 1] }
            }
            style={{
              position: 'fixed',
              left: `${pos.left}px`,
              top: pos.openUpward ? undefined : `${pos.top}px`,
              bottom: pos.openUpward && typeof window !== 'undefined' ? `${window.innerHeight - pos.top}px` : undefined,
              width: `${pos.width}px`,
              transformOrigin: pos.openUpward ? 'bottom center' : 'top center',
              zIndex: 10060,
            }}
            className="liquid-glass-select-menu rounded-3xl p-1 overflow-hidden select-none"
          >
            <div
              className="overflow-y-auto overscroll-contain no-scrollbar space-y-0.5"
              style={{ maxHeight: `${pos.maxHeight}px` }}
            >
              {filteredOptions.map((opt, idx) => {
                const isSelected = opt.toLowerCase() === value.trim().toLowerCase();
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={`${opt}-${idx}`}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    id={`${listboxId}-opt-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-fluid-tier="control"
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                    }}
                    onClick={() => selectValue(opt)}
                    className={`liquid-glass-select-option w-full text-left px-3.5 py-2 rounded-2xl text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      isSelected
                        ? 'liquid-glass-select-option-selected font-semibold'
                        : isHighlighted
                        ? 'liquid-glass-select-option-active'
                        : ''
                    }`}
                  >
                    <span className="truncate leading-snug">{opt}</span>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 shrink-0 liquid-glass-select-check" />
                    )}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>,
      document.body
    );

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      <div
        data-fluid-tier="control"
        className={`liquid-glass-select-trigger w-full flex items-center rounded-full transition-all ${
          isOpen ? 'liquid-glass-select-trigger-open' : ''
        } ${inputClassName}`}
      >
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={isOpen && filteredOptions.length > 0}
          aria-controls={listboxId}
          aria-activedescendant={
            isOpen && highlightedIndex >= 0 ? `${listboxId}-opt-${highlightedIndex}` : undefined
          }
          aria-label={ariaLabel || placeholder}
          disabled={disabled}
          value={value}
          onFocus={() => {
            if (!disabled) {
              setIsOpen(true);
            }
          }}
          onChange={(e) => {
            setShowAllOptions(false);
            onChange(e.target.value);
            if (!isOpen) setIsOpen(true);
            setHighlightedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          className="liquid-glass-select-input flex-1 min-w-0 bg-transparent border-0 rounded-full outline-none focus:outline-none focus-visible:outline-none focus:ring-0 px-4 py-2.5 text-xs placeholder-slate-400"
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          data-fluid-motion="off"
          aria-label="Rozwiń listę przedmiotów"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (disabled) return;
            soundEffects.play('click');
            if (isOpen) {
              setIsOpen(false);
              setShowAllOptions(false);
            } else {
              setShowAllOptions(true);
              setIsOpen(true);
              inputRef.current?.focus();
            }
          }}
          className="liquid-glass-combobox-arrow pr-3.5 pl-1.5 py-2 rounded-r-full bg-transparent border-0 outline-none shadow-none focus:outline-none focus-visible:outline-none flex items-center justify-center opacity-75 hover:opacity-100 cursor-pointer shrink-0 transition-opacity"
        >
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform duration-200 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>
      {menuPortal}
    </div>
  );
};
