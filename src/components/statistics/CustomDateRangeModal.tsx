import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, ArrowRight, Calendar, Check, X } from 'lucide-react';
import {
  CustomDateRange,
  countDaysInclusive,
  formatLocalDateKey,
  formatShortDatePl,
  isValidCustomDateRange,
  parseLocalDateKey
} from '../../utils/statisticsRange';

export interface CustomDateRangeModalProps {
  isOpen: boolean;
  initialRange?: CustomDateRange | null;
  onConfirm: (range: CustomDateRange) => void;
  onCancel: () => void;
}

/** Interfejs wyboru własnego zakresu dat w stylu Apple Liquid Glass. */
export const CustomDateRangeModal: React.FC<CustomDateRangeModalProps> = ({
  isOpen,
  initialRange,
  onConfirm,
  onCancel
}) => {
  const todayKey = formatLocalDateKey(new Date());

  const [draftStart, setDraftStart] = useState<string>(initialRange?.startDate || todayKey);
  const [draftEnd, setDraftEnd] = useState<string>(initialRange?.endDate || todayKey);
  const [activeField, setActiveField] = useState<'start' | 'end'>('start');
  const [viewMonth, setViewMonth] = useState<Date>(() =>
    initialRange?.startDate ? parseLocalDateKey(initialRange.startDate) : new Date()
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const fallbackEnd = initialRange?.endDate || todayKey;
    const fallbackStart = initialRange?.startDate || todayKey;
    setDraftStart(fallbackStart);
    setDraftEnd(fallbackEnd);
    setActiveField('start');
    setViewMonth(parseLocalDateKey(fallbackEnd));
    setValidationError(null);
  }, [isOpen, initialRange?.startDate, initialRange?.endDate, todayKey]);

  const calendarDays = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();

    let startingDayOfWeek = firstDay.getDay();
    if (startingDayOfWeek === 0) startingDayOfWeek = 7;

    const cells: Array<{ dateKey: string; dayNum: number; isCurrentMonth: boolean }> = [];

    for (let i = 1; i < startingDayOfWeek; i++) {
      const prevDate = new Date(year, month, 1 - (startingDayOfWeek - i), 12, 0, 0, 0);
      cells.push({
        dateKey: formatLocalDateKey(prevDate),
        dayNum: prevDate.getDate(),
        isCurrentMonth: false
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({
        dateKey: dKey,
        dayNum: d,
        isCurrentMonth: true
      });
    }

    const trailingCount = (7 - (cells.length % 7)) % 7;
    for (let t = 1; t <= trailingCount; t++) {
      const nextDate = new Date(year, month + 1, t, 12, 0, 0, 0);
      cells.push({
        dateKey: formatLocalDateKey(nextDate),
        dayNum: nextDate.getDate(),
        isCurrentMonth: false
      });
    }

    return cells;
  }, [viewMonth]);

  const handleDayClick = (dateKey: string) => {
    setValidationError(null);

    if (activeField === 'start') {
      setDraftStart(dateKey);
      if (draftEnd && draftEnd < dateKey) {
        setDraftEnd('');
      }
      setActiveField('end');
      return;
    }

    if (draftStart && dateKey < draftStart) {
      setValidationError('Data końcowa nie może być wcześniejsza niż data początkowa.');
      return;
    }

    setDraftEnd(dateKey);
  };

  const canConfirm = isValidCustomDateRange(draftStart, draftEnd);
  const selectedDaysCount = canConfirm ? countDaysInclusive(draftStart, draftEnd) : 0;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-md"
          onClick={onCancel}
          role="dialog"
          aria-modal="true"
          aria-label="Wybierz własny zakres dat"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl smoked-liquid-glass liquid-glass-grounded border border-white/20 bg-slate-950/80 backdrop-blur-2xl shadow-[0_24px_64px_rgba(0,0,0,0.6),inset_0_1px_1px_rgba(255,255,255,0.2)] p-5 space-y-4"
          >
            {/* Nagłówek */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full smoked-liquid-glass bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center text-indigo-300">
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white tracking-tight">Własny zakres dat</h3>
                  <p className="text-[11px] text-slate-400">
                    Wybierz datę początkową i końcową w kalendarzu
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onCancel}
                aria-label="Zamknij wybór zakresu dat"
                className="w-8 h-8 rounded-full smoked-liquid-glass border border-white/15 flex items-center justify-center text-slate-300 hover:text-white hover:border-white/30 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Kapsułki wyboru Od / Do */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveField('start');
                  setValidationError(null);
                }}
                className={`px-3.5 py-2 rounded-full border text-left transition-all cursor-pointer flex items-center justify-between ${
                  activeField === 'start'
                    ? 'option-selected-saturated border-indigo-400/70 ring-1 ring-indigo-400/50 text-white'
                    : 'smoked-liquid-glass border-white/12 text-slate-300 hover:border-white/25'
                }`}
              >
                <span className="text-[10px] uppercase tracking-wider font-bold text-indigo-200">Od</span>
                <span className="text-xs font-mono font-semibold text-white">
                  {draftStart ? formatShortDatePl(draftStart, true) : 'Wybierz'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveField('end');
                  setValidationError(null);
                }}
                className={`px-3.5 py-2 rounded-full border text-left transition-all cursor-pointer flex items-center justify-between ${
                  activeField === 'end'
                    ? 'bg-cyan-500/25 border-cyan-400/70 ring-1 ring-cyan-400/50 text-white'
                    : 'smoked-liquid-glass border-white/12 text-slate-300 hover:border-white/25'
                }`}
              >
                <span className="text-[10px] uppercase tracking-wider font-bold text-cyan-200">Do</span>
                <span className="text-xs font-mono font-semibold text-white">
                  {draftEnd ? formatShortDatePl(draftEnd, true) : 'Wybierz'}
                </span>
              </button>
            </div>

            {/* Nawigacja miesiąca */}
            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                onClick={() => setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1))}
                aria-label="Poprzedni miesiąc"
                className="w-8 h-8 rounded-full smoked-liquid-glass border border-white/12 hover:border-white/30 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-bold text-white capitalize">
                {viewMonth.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setViewMonth(new Date())}
                  className="px-2.5 py-1 rounded-full smoked-liquid-glass border border-white/12 hover:border-white/30 text-[10px] font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  Dziś
                </button>
                <button
                  type="button"
                  onClick={() => setViewMonth(new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1))}
                  aria-label="Następny miesiąc"
                  className="w-8 h-8 rounded-full smoked-liquid-glass border border-white/12 hover:border-white/30 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Siatka kalendarza */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                <span>Pn</span>
                <span>Wt</span>
                <span>Śr</span>
                <span>Cz</span>
                <span>Pt</span>
                <span>So</span>
                <span>Nd</span>
              </div>

              <div className="grid grid-cols-7 gap-1">
                {calendarDays.map((cell) => {
                  const isStart = draftStart === cell.dateKey;
                  const isEnd = draftEnd === cell.dateKey;
                  const isInBetween =
                    Boolean(draftStart && draftEnd) &&
                    draftStart <= draftEnd &&
                    cell.dateKey > draftStart &&
                    cell.dateKey < draftEnd;
                  const isBeforeStartDisabled =
                    activeField === 'end' && Boolean(draftStart) && cell.dateKey < draftStart;
                  const isToday = cell.dateKey === todayKey;

                  let cellClass =
                    'bg-white/[0.03] border-white/10 text-slate-200 hover:bg-white/[0.1] hover:border-white/25';

                  if (isStart && isEnd) {
                    cellClass =
                      'bg-gradient-to-r from-indigo-500 to-cyan-500 border-cyan-300 text-white font-bold shadow-[0_0_16px_rgba(99,102,241,0.45)]';
                  } else if (isStart) {
                    cellClass =
                      'bg-indigo-500/85 border-indigo-300 text-white font-bold ring-1 ring-indigo-300/70 shadow-[0_0_14px_rgba(99,102,241,0.4)]';
                  } else if (isEnd) {
                    cellClass =
                      'bg-cyan-500/80 border-cyan-300 text-white font-bold ring-1 ring-cyan-300/70 shadow-[0_0_14px_rgba(34,211,238,0.35)]';
                  } else if (isInBetween) {
                    cellClass =
                      'bg-indigo-500/22 border-indigo-400/35 text-indigo-100 font-medium';
                  } else if (isBeforeStartDisabled) {
                    cellClass =
                      'bg-white/[0.015] border-white/5 text-slate-600 opacity-45 cursor-not-allowed';
                  }

                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      disabled={isBeforeStartDisabled}
                      onClick={() => handleDayClick(cell.dateKey)}
                      aria-label={cell.dateKey}
                      aria-pressed={isStart || isEnd}
                      className={`h-9 rounded-full border text-xs transition-all flex items-center justify-center relative ${cellClass} ${
                        !cell.isCurrentMonth && !isStart && !isEnd && !isInBetween ? 'opacity-45' : ''
                      } ${isToday && !isStart && !isEnd ? 'ring-1 ring-amber-400/70' : ''} ${
                        !isBeforeStartDisabled ? 'cursor-pointer' : ''
                      }`}
                    >
                      <span>{cell.dayNum}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Podsumowanie zakresu lub komunikat walidacji */}
            <div className="min-h-[20px] flex items-center justify-between text-[11px] px-1">
              {validationError ? (
                <span className="text-rose-300 font-medium">{validationError}</span>
              ) : canConfirm ? (
                <span className="text-slate-300">
                  Wybrany okres: <strong className="text-white">{selectedDaysCount}</strong>{' '}
                  {selectedDaysCount === 1 ? 'dzień' : 'dni'}
                </span>
              ) : (
                <span className="text-slate-400">Wskaż datę końcową w kalendarzu.</span>
              )}
            </div>

            {/* Akcje Potwierdź / Anuluj */}
            <div className="flex items-center justify-end gap-2 pt-1 border-t border-white/10">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 rounded-full smoked-liquid-glass border border-white/15 text-xs font-semibold text-slate-300 hover:text-white hover:border-white/30 transition-all cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                disabled={!canConfirm}
                onClick={() => canConfirm && onConfirm({ startDate: draftStart, endDate: draftEnd })}
                className="px-4 py-2 rounded-full option-selected-saturated border border-indigo-400/60 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-white flex items-center gap-1.5 transition-all cursor-pointer shadow-md"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Zastosuj</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
