import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Award, Clock } from 'lucide-react';
import { statisticsService } from '../../services/statisticsService';
import { HourlyDaySeries, parseLocalDateKey } from '../../utils/statisticsRange';

interface ChartPoint {
  x: number;
  y: number;
}

/** Generuje wygładzoną ścieżkę SVG bez przeregulowania poniżej linii bazowej 0 (monotonic cubic interpolation). */
function buildMonotoneLinePath(points: ChartPoint[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  const n = points.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    const deltaX = points[i + 1].x - points[i].x || 1;
    const deltaY = points[i + 1].y - points[i].y;
    dx.push(deltaX);
    dy.push(deltaY);
    slopes.push(deltaY / deltaX);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }

  // Ograniczenie nachylenia metodą Fritscha-Carlsona, aby krzywa nigdy nie wykraczała poza min/max punktów
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(slopes[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / slopes[i];
      const b = tangents[i + 1] / slopes[i];
      const norm = Math.hypot(a, b);
      if (norm > 3) {
        const t = 3 / norm;
        tangents[i] = t * a * slopes[i];
        tangents[i + 1] = t * b * slopes[i];
      }
    }
  }

  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const cp1x = points[i].x + h;
    const cp1y = points[i].y + tangents[i] * h;
    const cp2x = points[i + 1].x - h;
    const cp2y = points[i + 1].y - tangents[i + 1] * h;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${points[i + 1].x.toFixed(2)} ${points[i + 1].y.toFixed(2)}`;
  }
  return d;
}

export interface HourlyActivityLineChartProps {
  series: HourlyDaySeries;
  selectedDate: string;
  todayKey: string;
  onPrevDay: () => void;
  onNextDay: () => void;
  onSelectToday: () => void;
  bestStudyDay?: string;
  bestStudyDaySeconds?: number;
  bestCalendarDate?: string;
  bestCalendarDateSeconds?: number;
}

const CHART_WIDTH = 720;
const CHART_HEIGHT = 160;
const TOP_PAD = 16;
const BASELINE_Y = 144;

export const HourlyActivityLineChart: React.FC<HourlyActivityLineChartProps> = ({
  series,
  selectedDate,
  todayKey,
  onPrevDay,
  onNextDay,
  onSelectToday,
  bestStudyDay,
  bestStudyDaySeconds = 0,
  bestCalendarDate,
  bestCalendarDateSeconds = 0
}) => {
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);
  const [pinnedHour, setPinnedHour] = useState<number | null>(null);

  const isNextDisabled = selectedDate >= todayKey;
  const maxSeconds = useMemo(
    () => (series.peakSeconds > 0 ? Math.max(1, ...series.buckets.map((b) => b.seconds)) : 60),
    [series.buckets, series.peakSeconds]
  );

  const points = useMemo<ChartPoint[]>(() => {
    const colWidth = CHART_WIDTH / 24;
    const plotHeight = BASELINE_Y - TOP_PAD;
    return series.buckets.map((bucket, idx) => {
      const x = idx * colWidth + colWidth / 2;
      const ratio = series.peakSeconds > 0 ? Math.min(1, bucket.seconds / maxSeconds) : 0;
      const y = BASELINE_Y - ratio * plotHeight;
      return { x, y };
    });
  }, [series.buckets, series.peakSeconds, maxSeconds]);

  const linePath = useMemo(() => buildMonotoneLinePath(points), [points]);
  const areaPath = useMemo(() => {
    if (points.length === 0) return '';
    return `${linePath} L ${points[points.length - 1].x.toFixed(2)} ${BASELINE_Y} L ${points[0].x.toFixed(2)} ${BASELINE_Y} Z`;
  }, [linePath, points]);

  const inspectedHour = hoveredHour ?? pinnedHour;
  const inspectedBucket = inspectedHour !== null ? series.buckets[inspectedHour] : null;

  const formattedSelectedDate = useMemo(() => {
    const parsed = parseLocalDateKey(selectedDate);
    return parsed.toLocaleDateString('pl-PL', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  }, [selectedDate]);

  const formattedBestCalendarDate = useMemo(() => {
    if (!bestCalendarDate) return null;
    return parseLocalDateKey(bestCalendarDate).toLocaleDateString('pl-PL', {
      day: 'numeric',
      month: 'short'
    });
  }, [bestCalendarDate]);

  return (
    <div className="p-5 rounded-3xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] space-y-4">
      {/* Nagłówek i nawigacja po dniach bez wycieku przyszłych dat */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Clock className="w-4 h-4 text-indigo-400 shrink-0" />
            <span>Aktywność godzinowa wybranego dnia (24h)</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            <span>
              Dzień:{' '}
              <strong className="text-slate-200 font-semibold">
                {statisticsService.formatDuration({ seconds: series.totalSeconds })}
              </strong>
            </span>
            <span>•</span>
            <span>
              Najlepszy dzień:{' '}
              <strong className="text-amber-300 font-semibold">
                {bestStudyDay && bestStudyDaySeconds > 0
                  ? `${bestStudyDay} (${statisticsService.formatDuration({ seconds: bestStudyDaySeconds })})`
                  : 'Brak danych'}
              </strong>
            </span>
            {formattedBestCalendarDate && bestCalendarDateSeconds > 0 && (
              <>
                <span>•</span>
                <span>
                  Rekord:{' '}
                  <strong className="text-cyan-200 font-medium">
                    {formattedBestCalendarDate} ({statisticsService.formatDuration({ seconds: bestCalendarDateSeconds })})
                  </strong>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setHoveredHour(null);
              setPinnedHour(null);
              onPrevDay();
            }}
            aria-label="Poprzedni dzień"
            title="Poprzedni dzień"
            className="w-8 h-8 rounded-full smoked-liquid-glass bg-white/[0.05] hover:bg-white/[0.12] border border-white/15 flex items-center justify-center text-slate-200 hover:text-white transition-colors duration-150 cursor-pointer active:scale-95"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>

          <span className="px-3 py-1.5 rounded-full smoked-liquid-glass bg-white/[0.05] border border-white/15 text-xs font-mono text-white capitalize whitespace-nowrap">
            {selectedDate === todayKey ? `Dziś • ${formattedSelectedDate}` : formattedSelectedDate}
          </span>

          {selectedDate !== todayKey && (
            <button
              type="button"
              onClick={() => {
                setHoveredHour(null);
                setPinnedHour(null);
                onSelectToday();
              }}
              className="px-2.5 py-1.5 rounded-full smoked-liquid-glass bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-400/35 text-[11px] font-semibold text-indigo-100 hover:text-white transition-colors duration-150 cursor-pointer active:scale-95"
            >
              Dziś
            </button>
          )}

          <button
            type="button"
            disabled={isNextDisabled}
            onClick={() => {
              if (isNextDisabled) return;
              setHoveredHour(null);
              setPinnedHour(null);
              onNextDay();
            }}
            aria-label="Następny dzień"
            title={isNextDisabled ? 'Nie można przejść do przyszłych dat' : 'Następny dzień'}
            className="w-8 h-8 rounded-full smoked-liquid-glass bg-white/[0.05] hover:bg-white/[0.12] disabled:opacity-35 disabled:cursor-not-allowed border border-white/15 flex items-center justify-center text-slate-200 hover:text-white transition-colors duration-150 cursor-pointer active:scale-95"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Wykres liniowy 24h z interaktywnym tooltipem (godzina, minuty, aktywność) */}
      <div
        className="relative pt-14 pb-2 select-none"
        onMouseLeave={() => setHoveredHour(null)}
      >
        {/* Interaktywny tooltip Liquid Glass */}
        {inspectedBucket && (
          <div
            role="status"
            style={{
              left: `clamp(110px, ${((inspectedBucket.hour + 0.5) / 24) * 100}%, calc(100% - 110px))`
            }}
            className="pointer-events-none absolute top-0 -translate-x-1/2 z-30 min-w-[205px] max-w-[280px] px-3.5 py-2 rounded-2xl smoked-liquid-glass bg-slate-950/90 border border-indigo-300/35 shadow-[0_12px_28px_rgba(0,0,0,0.48)] text-[11px] space-y-0.5"
          >
            <div className="flex items-center justify-between gap-2 font-bold text-white">
              <span className="font-mono text-indigo-200">
                {inspectedBucket.label} – {String(inspectedBucket.hour).padStart(2, '0')}:59
              </span>
              <span className="font-mono text-cyan-300">
                {statisticsService.formatDuration({ seconds: inspectedBucket.seconds })}
              </span>
            </div>
            <div className="text-[10.5px] text-slate-300 flex items-center justify-between gap-2">
              <span>
                {inspectedBucket.seconds < 60
                  ? `${inspectedBucket.seconds} sek.`
                  : `${inspectedBucket.minutes} min (${inspectedBucket.seconds} s)`}
              </span>
              <span>{inspectedBucket.activitiesCount} aktywności</span>
            </div>
            <div className="text-[10px] text-slate-400 truncate" title={inspectedBucket.activitySummary}>
              {inspectedBucket.activitySummary}
            </div>
          </div>
        )}

        <div className="relative h-40 w-full">
          {/* Skala Y */}
          <div className="pointer-events-none absolute left-0 top-2 text-[9px] font-mono text-slate-500">
            {series.peakSeconds > 0 ? statisticsService.formatDuration({ seconds: maxSeconds }) : '0 sek.'}
          </div>

          <svg
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            preserveAspectRatio="none"
            className="w-full h-full overflow-visible"
            aria-label={`Wykres liniowy aktywności godzinowej 24h dla dnia ${selectedDate}`}
          >
            <defs>
              <linearGradient id="hourlyLineAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgba(99, 102, 241, 0.42)" />
                <stop offset="70%" stopColor="rgba(34, 211, 238, 0.14)" />
                <stop offset="100%" stopColor="rgba(15, 23, 42, 0)" />
              </linearGradient>
              <linearGradient id="hourlyLineStrokeGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#818cf8" />
                <stop offset="50%" stopColor="#22d3ee" />
                <stop offset="100%" stopColor="#a855f7" />
              </linearGradient>
            </defs>

            {/* Linie siatki poziomej */}
            {[TOP_PAD, (TOP_PAD + BASELINE_Y) / 2, BASELINE_Y].map((yVal, gridIdx) => (
              <line
                key={gridIdx}
                x1={0}
                y1={yVal}
                x2={CHART_WIDTH}
                y2={yVal}
                stroke="rgba(255,255,255,0.08)"
                strokeDasharray={gridIdx === 2 ? undefined : '4 4'}
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            ))}

            {/* Wypełnienie pod wykresem */}
            <path d={areaPath} fill="url(#hourlyLineAreaGrad)" />

            {/* Linia ciągła 24h */}
            <path
              d={linePath}
              fill="none"
              stroke="url(#hourlyLineStrokeGrad)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>

          {/* Warstwa 24 interaktywnych kolumn z okrągłymi punktami bez zniekształceń proporcji SVG */}
          <div
            className="absolute inset-0 grid"
            style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}
          >
            {series.buckets.map((bucket, idx) => {
              const pointYPercent = (points[idx].y / CHART_HEIGHT) * 100;
              const isPeak = series.peakHour === bucket.hour && bucket.seconds > 0;
              const isActive = inspectedHour === bucket.hour;

              return (
                <button
                  key={bucket.hour}
                  type="button"
                  onMouseEnter={() => setHoveredHour(bucket.hour)}
                  onFocus={() => setHoveredHour(bucket.hour)}
                  onBlur={() => setHoveredHour(null)}
                  onClick={() =>
                    setPinnedHour((prev) => (prev === bucket.hour ? null : bucket.hour))
                  }
                  aria-label={`${bucket.label} — ${statisticsService.formatDuration({ seconds: bucket.seconds })}, ${bucket.activitySummary}`}
                  className="relative h-full focus:outline-none cursor-pointer group"
                >
                  {(isActive || isPeak) && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute left-1/2 -translate-x-1/2 top-2 bottom-4 w-px ${
                        isActive ? 'bg-cyan-300/60' : 'bg-amber-400/35'
                      }`}
                    />
                  )}
                  {(bucket.seconds > 0 || isActive) && (
                    <span
                      aria-hidden="true"
                      style={{ top: `${pointYPercent}%` }}
                      className={`pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border transition-transform duration-150 ${
                        isActive
                          ? 'w-3.5 h-3.5 bg-cyan-300 border-white shadow-[0_0_12px_rgba(34,211,238,0.85)] scale-110'
                          : isPeak
                          ? 'w-3 h-3 bg-amber-400 border-amber-100 shadow-[0_0_10px_rgba(251,191,36,0.75)]'
                          : 'w-2 h-2 bg-indigo-400 border-white/80 group-hover:scale-125'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Etykiety osi X */}
        <div
          className="grid pt-1.5 border-t border-white/10"
          style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}
        >
          {series.buckets.map((bucket) => (
            <span
              key={bucket.hour}
              className={`text-center text-[9px] font-mono ${
                inspectedHour === bucket.hour
                  ? 'text-cyan-300 font-bold'
                  : bucket.seconds > 0
                  ? 'text-slate-300'
                  : 'text-slate-500'
              }`}
            >
              {bucket.hour % 3 === 0 || bucket.hour === 23 ? String(bucket.hour).padStart(2, '0') : ''}
            </span>
          ))}
        </div>
      </div>

      {/* Podsumowanie aktywnego dnia i szczytowej godziny */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-400">
        {series.totalSeconds > 0 && series.peakHour !== null ? (
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <Award className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              Szczyt dnia:{' '}
              <strong className="text-amber-300 font-mono">
                {String(series.peakHour).padStart(2, '0')}:00
              </strong>{' '}
              ({statisticsService.formatDuration({ seconds: series.peakSeconds })}) •{' '}
              {series.totalActivitiesCount} aktywności łącznie
            </span>
          </span>
        ) : (
          <span>Brak zarejestrowanej aktywności w tym dniu — użyj strzałek, aby sprawdzić wcześniejsze dni.</span>
        )}
        <span className="text-[10px] text-slate-500">
          Najedź lub kliknij punkt godziny, aby zobaczyć szczegóły
        </span>
      </div>
    </div>
  );
};
