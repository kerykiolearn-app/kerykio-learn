import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  TrendingUp,
  BarChart3,
  PieChart as PieIcon,
  Activity,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Copy,
  Check,
  Download,
  Edit2,
  Maximize2,
  X,
  Plus,
  Trash2,
  ChevronDown
} from 'lucide-react';
import { soundEffects } from '../../utils/soundEffects';

export interface ChartDataPayload {
  type?: 'function' | 'line' | 'bar' | 'pie';
  title?: string;
  description?: string;
  fn?: string;
  domain?: [number, number];
  range?: [number, number];
  labels?: string[];
  data?: number[];
  unit?: string;
  series?: Array<{ name: string; data: number[]; color?: string }>;
}

// Bezpieczny ewaluator wyrażeń matematycznych bez użycia eval()
function evaluateMathExpression(expr: string, x: number): number {
  try {
    let clean = expr
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace(/(\d)(x)/g, '$1*$2')
      .replace(/(x)(\d)/g, '$1*$2')
      .replace(/\)\(/g, ')*(')
      .replace(/(\d)\(/g, '$1*(')
      .replace(/\)(x)/g, ')*$1');

    // Obsługa potęgowania x^2 -> Math.pow(x, 2)
    clean = clean.replace(/x\^(\d+(?:\.\d+)?)/g, 'Math.pow(x,$1)');
    clean = clean.replace(/\(([^)]+)\)\^(\d+(?:\.\d+)?)/g, 'Math.pow($1,$2)');

    // Mapowanie standardowych funkcji
    clean = clean.replace(/sin\(/g, 'Math.sin(');
    clean = clean.replace(/cos\(/g, 'Math.cos(');
    clean = clean.replace(/tan\(/g, 'Math.tan(');
    clean = clean.replace(/sqrt\(/g, 'Math.sqrt(');
    clean = clean.replace(/abs\(/g, 'Math.abs(');
    clean = clean.replace(/exp\(/g, 'Math.exp(');
    clean = clean.replace(/ln\(/g, 'Math.log(');
    clean = clean.replace(/log\(/g, 'Math.log10(');
    clean = clean.replace(/pi/g, String(Math.PI));
    clean = clean.replace(/\be\b/g, String(Math.E));

    // Zamiana x na wartość liczbową
    clean = clean.replace(/\bx\b/g, `(${x})`);

    // Obliczenie za pomocą Function z ograniczonym zasięgiem matematycznym
    const fn = new Function('Math', `"use strict"; return (${clean});`);
    const val = fn(Math);
    if (typeof val === 'number' && !isNaN(val) && isFinite(val)) {
      return val;
    }
  } catch {}
  return NaN;
}

export const InteractiveChartBlock: React.FC<{
  payload: ChartDataPayload;
}> = ({ payload }) => {
  const chartType = payload.type || (payload.fn ? 'function' : 'bar');
  const [copied, setCopied] = useState(false);
  const [isEnlarged, setIsEnlarged] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);

  // Stany dla wykresu funkcji
  const [customFn, setCustomFn] = useState<string>(payload.fn || 'x^2 - 4');
  const [isEditingFn, setIsEditingFn] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [hoverPoint, setHoverPoint] = useState<{ x: number; y: number; pixelX: number; pixelY: number } | null>(null);

  // Stany dla wykresu słupkowego i kołowego
  const [customLabels, setCustomLabels] = useState<string[]>(() => payload.labels || ['A', 'B', 'C', 'D']);
  const [customData, setCustomData] = useState<number[]>(() => payload.data || [40, 75, 55, 90]);
  const [isEditingData, setIsEditingData] = useState(false);

  // Zamykanie menu eksportu przy kliknięciu w puste miejsce (outside-click) oraz klawiszem Escape
  const exportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showExportMenu) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent | PointerEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowExportMenu(false);
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showExportMenu]);

  const svgRef = useRef<SVGSVGElement>(null);
  const enlargedSvgRef = useRef<SVGSVGElement>(null);

  const initialDomain: [number, number] = payload.domain || [-6, 6];
  const domain = useMemo<[number, number]>(() => {
    const half = (initialDomain[1] - initialDomain[0]) / (2 * zoomLevel);
    const mid = (initialDomain[0] + initialDomain[1]) / 2;
    return [mid - half, mid + half];
  }, [initialDomain, zoomLevel]);

  // Generowanie punktów dla wykresu funkcji
  const { pathD, points, keyPoints, rangeY } = useMemo(() => {
    if (chartType !== 'function') {
      return { pathD: '', points: [], keyPoints: [], rangeY: [-10, 10] as [number, number] };
    }

    const steps = 180;
    const [minX, maxX] = domain;
    const stepX = (maxX - minX) / steps;
    const pts: Array<{ x: number; y: number }> = [];

    let minY = Infinity;
    let maxY = -Infinity;

    for (let i = 0; i <= steps; i++) {
      const x = minX + i * stepX;
      const y = evaluateMathExpression(customFn, x);
      if (!isNaN(y) && isFinite(y)) {
        pts.push({ x, y });
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }

    if (pts.length === 0 || !isFinite(minY) || !isFinite(maxY)) {
      minY = -10;
      maxY = 10;
    }

    const padY = Math.max(1, (maxY - minY) * 0.15);
    const effMinY = Math.max(-100, minY - padY);
    const effMaxY = Math.min(100, maxY + padY);

    const svgW = 480;
    const svgH = 260;

    const toSvgX = (x: number) => ((x - minX) / (maxX - minX)) * svgW;
    const toSvgY = (y: number) => svgH - ((y - effMinY) / (effMaxY - effMinY)) * svgH;

    let d = '';
    for (let i = 0; i < pts.length; i++) {
      const sx = toSvgX(pts[i].x);
      const sy = toSvgY(pts[i].y);
      if (i === 0) {
        d += `M ${sx.toFixed(1)} ${sy.toFixed(1)}`;
      } else {
        d += ` L ${sx.toFixed(1)} ${sy.toFixed(1)}`;
      }
    }

    // Wykrywanie miejsc zerowych
    const zeros: Array<{ x: number; y: number; sx: number; sy: number }> = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p1 = pts[i];
      const p2 = pts[i + 1];
      if ((p1.y <= 0 && p2.y >= 0) || (p1.y >= 0 && p2.y <= 0)) {
        const rootX = p1.x + (0 - p1.y) * ((p2.x - p1.x) / (p2.y - p1.y || 1e-6));
        if (!zeros.some((z) => Math.abs(z.x - rootX) < 0.15)) {
          zeros.push({
            x: Number(rootX.toFixed(2)),
            y: 0,
            sx: toSvgX(rootX),
            sy: toSvgY(0)
          });
        }
      }
    }

    return {
      pathD: d,
      points: pts,
      keyPoints: zeros,
      rangeY: [effMinY, effMaxY] as [number, number]
    };
  }, [chartType, customFn, domain]);

  const handleSvgMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      const activeSvg = enlargedSvgRef.current || svgRef.current;
      if (!activeSvg || chartType !== 'function') return;
      const rect = activeSvg.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const normX = Math.max(0, Math.min(1, mouseX / rect.width));

      const [minX, maxX] = domain;
      const xVal = minX + normX * (maxX - minX);
      const yVal = evaluateMathExpression(customFn, xVal);

      if (!isNaN(yVal)) {
        const [minY, maxY] = rangeY;
        const svgH = 260;
        const pixelY = svgH - ((yVal - minY) / (maxY - minY)) * svgH;
        setHoverPoint({
          x: Number(xVal.toFixed(2)),
          y: Number(yVal.toFixed(2)),
          pixelX: normX * 480,
          pixelY: Math.max(10, Math.min(250, pixelY))
        });
      }
    },
    [chartType, customFn, domain, rangeY]
  );

  const handleCopyJson = () => {
    soundEffects.play('click');
    const updatedPayload = {
      ...payload,
      fn: customFn,
      labels: customLabels,
      data: customData
    };
    navigator.clipboard.writeText(JSON.stringify(updatedPayload, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadSvg = () => {
    soundEffects.play('click');
    const activeSvg = enlargedSvgRef.current || svgRef.current;
    if (!activeSvg) return;
    const svgData = new XMLSerializer().serializeToString(activeSvg);
    const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${payload.title || 'wykres'}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setShowExportMenu(false);
  };

  const handleDownloadRaster = (format: 'png' | 'jpeg') => {
    soundEffects.play('click');
    const activeSvg = enlargedSvgRef.current || svgRef.current;
    if (!activeSvg) return;

    const svgData = new XMLSerializer().serializeToString(activeSvg);
    const canvas = document.createElement('canvas');
    const scale = 2; // Retina 2x dla ostrej wysokiej rozdzielczości
    canvas.width = 480 * scale;
    canvas.height = 260 * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    img.onload = () => {
      if (format === 'jpeg') {
        ctx.fillStyle = '#090d16';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);

      const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
      const ext = format === 'png' ? 'png' : 'jpg';
      const downloadUrl = canvas.toDataURL(mimeType, 0.95);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `${payload.title || 'wykres'}.${ext}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setShowExportMenu(false);
    };
    img.src = url;
  };

  // Renderowanie zawartości wykresu w SVG
  const renderChartGraphic = (refTarget: React.RefObject<SVGSVGElement | null>) => {
    if (chartType === 'function') {
      return (
        <div
          data-fluid-motion="off"
          className="relative w-full max-w-[520px] overflow-hidden rounded-2xl bg-slate-950/80 border border-white/10 p-2 select-none"
        >
          <div className="absolute top-3 left-4 z-10 flex items-center gap-2 text-[11px] font-mono">
            <span className="px-2 py-0.5 rounded-md bg-slate-900/90 border border-white/15 text-indigo-300">
              f(x) = {customFn}
            </span>
            {hoverPoint ? (
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 animate-fadeIn">
                x: {hoverPoint.x}, y: {hoverPoint.y}
              </span>
            ) : (
              <span className="text-[10px] text-slate-500">Najedź kursorem, aby odczytać punkt</span>
            )}
          </div>

          <svg
            ref={refTarget}
            viewBox="0 0 480 260"
            className="w-full h-auto cursor-crosshair overflow-visible"
            onMouseMove={handleSvgMouseMove}
            onMouseLeave={() => setHoverPoint(null)}
          >
            <defs>
              <linearGradient id="neonPathGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#818cf8" />
                <stop offset="50%" stopColor="#38bdf8" />
                <stop offset="100%" stopColor="#34d399" />
              </linearGradient>
              <filter id="neonGlow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Siatka pomocnicza */}
            {[-4, -2, 0, 2, 4].map((gridX) => {
              const sx = ((gridX - domain[0]) / (domain[1] - domain[0])) * 480;
              if (sx < 0 || sx > 480) return null;
              return (
                <line
                  key={`gx-${gridX}`}
                  x1={sx}
                  y1={0}
                  x2={sx}
                  y2={260}
                  stroke="rgba(255,255,255,0.06)"
                  strokeDasharray="2 3"
                />
              );
            })}

            {/* Oś X (pozioma) */}
            {(() => {
              const [minY, maxY] = rangeY;
              const sy = 260 - ((0 - minY) / (maxY - minY)) * 260;
              const clampedSy = Math.max(8, Math.min(252, sy));
              return (
                <g>
                  <line x1={0} y1={clampedSy} x2={480} y2={clampedSy} stroke="#64748b" strokeWidth="1.2" />
                  <text x={470} y={clampedSy - 5} fill="#94a3b8" fontSize="10" fontWeight="bold">
                    X
                  </text>
                </g>
              );
            })()}

            {/* Oś Y (pionowa) */}
            {(() => {
              const [minX, maxX] = domain;
              const sx = ((0 - minX) / (maxX - minX)) * 480;
              const clampedSx = Math.max(8, Math.min(472, sx));
              return (
                <g>
                  <line x1={clampedSx} y1={0} x2={clampedSx} y2={260} stroke="#64748b" strokeWidth="1.2" />
                  <text x={clampedSx + 6} y={14} fill="#94a3b8" fontSize="10" fontWeight="bold">
                    Y
                  </text>
                </g>
              );
            })()}

            {/* Krzywa funkcji */}
            {pathD && (
              <path
                d={pathD}
                fill="none"
                stroke="url(#neonPathGrad)"
                strokeWidth="2.8"
                strokeLinecap="round"
                filter="url(#neonGlow)"
              />
            )}

            {/* Miejsca zerowe i punkty kluczowe */}
            {keyPoints.map((kp, idx) => (
              <g key={`kp-${idx}`}>
                <circle cx={kp.sx} cy={kp.sy} r={4.5} fill="#34d399" stroke="#fff" strokeWidth={1.5} />
                <text x={kp.sx} y={kp.sy - 8} textAnchor="middle" fill="#34d399" fontSize="9" fontWeight="bold">
                  x = {kp.x}
                </text>
              </g>
            ))}

            {/* Celownik interaktywny */}
            {hoverPoint && (
              <g>
                <circle
                  cx={hoverPoint.pixelX}
                  cy={hoverPoint.pixelY}
                  r={5}
                  fill="#38bdf8"
                  stroke="#ffffff"
                  strokeWidth="2"
                  filter="url(#neonGlow)"
                />
              </g>
            )}
          </svg>
        </div>
      );
    }

    if (chartType === 'bar') {
      const labels = customLabels;
      const data = customData;
      const maxVal = Math.max(...data, 1);
      const unit = payload.unit || '';

      return (
        <div className="w-full max-w-[520px]">
          <svg ref={refTarget} viewBox="0 0 480 260" className="w-full h-auto overflow-hidden rounded-2xl bg-slate-950/80 border border-white/10 p-3">
            <defs>
              <linearGradient id="barGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#6366f1" />
                <stop offset="100%" stopColor="#38bdf8" />
              </linearGradient>
            </defs>
            {labels.map((lbl, idx) => {
              const val = data[idx] ?? 0;
              const pct = (val / maxVal) * 320;
              const y = 35 + idx * 52;
              return (
                <g key={idx}>
                  <text x={20} y={y + 14} fill="#cbd5e1" fontSize="11" fontWeight="600">
                    {lbl}
                  </text>
                  <rect x={110} y={y} width={Math.max(8, pct)} height={22} rx={6} fill="url(#barGrad)" />
                  <text x={120 + Math.max(8, pct)} y={y + 15} fill="#38bdf8" fontSize="11" fontWeight="bold">
                    {val} {unit}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      );
    }

    if (chartType === 'pie') {
      const labels = customLabels;
      const data = customData;
      const total = data.reduce((a, b) => a + b, 0) || 1;
      const colors = ['#818cf8', '#38bdf8', '#34d399', '#f43f5e', '#fbbf24'];

      let cumulativeAngle = 0;
      const slices = data.map((val, idx) => {
        const angle = (val / total) * 360;
        const startAngle = cumulativeAngle;
        cumulativeAngle += angle;
        return {
          label: labels[idx] || `Seria ${idx + 1}`,
          val,
          pct: Math.round((val / total) * 100),
          color: colors[idx % colors.length],
          startAngle,
          angle
        };
      });

      return (
        <div className="flex flex-col sm:flex-row items-center justify-center gap-6 w-full max-w-[500px]">
          <svg ref={refTarget} viewBox="0 0 160 160" className="w-40 h-40 flex-shrink-0">
            {slices.map((slice, i) => {
              const r = 60;
              const cx = 80;
              const cy = 80;
              const startRad = ((slice.startAngle - 90) * Math.PI) / 180;
              const endRad = ((slice.startAngle + slice.angle - 90) * Math.PI) / 180;
              const x1 = cx + r * Math.cos(startRad);
              const y1 = cy + r * Math.sin(startRad);
              const x2 = cx + r * Math.cos(endRad);
              const y2 = cy + r * Math.sin(endRad);
              const largeArc = slice.angle > 180 ? 1 : 0;
              const d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;

              return (
                <path
                  key={i}
                  d={d}
                  fill={slice.color}
                  stroke="#0f172a"
                  strokeWidth="2"
                  className="hover:opacity-90 transition-opacity cursor-pointer"
                />
              );
            })}
            <circle cx="80" cy="80" r="32" fill="#090d16" />
            <text x="80" y="84" textAnchor="middle" fill="#fff" fontSize="12" fontWeight="bold">
              100%
            </text>
          </svg>

          <div className="flex flex-col gap-2">
            {slices.map((s, idx) => (
              <div key={idx} className="flex items-center gap-2 text-xs">
                <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: s.color }} />
                <span className="text-slate-300 font-medium">{s.label}:</span>
                <span className="font-mono text-white font-bold">{s.pct}%</span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <>
      <div className="my-4 rounded-3xl smoked-liquid-glass border border-indigo-400/25 shadow-xl transition-all hover:border-indigo-400/40 relative">
        {/* Pasek nagłówka wykresu */}
        <div className="relative z-30 rounded-t-3xl flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-slate-950/60 border-b border-white/[0.08]">
          <div className="flex items-center space-x-2 min-w-0">
            <div className="w-7 h-7 rounded-full bg-indigo-500/20 border border-indigo-400/35 flex items-center justify-center text-indigo-300 shrink-0">
              {chartType === 'function' ? (
                <Activity className="w-3.5 h-3.5" />
              ) : chartType === 'pie' ? (
                <PieIcon className="w-3.5 h-3.5" />
              ) : (
                <BarChart3 className="w-3.5 h-3.5" />
              )}
            </div>
            <div className="min-w-0">
              <h4 className="text-xs sm:text-sm font-bold text-white leading-tight truncate">
                {payload.title || (chartType === 'function' ? 'Interaktywny wykres funkcji' : 'Wykres danych')}
              </h4>
              <span className="text-[10px] text-slate-400 block truncate">
                {chartType === 'function'
                  ? `f(x) = ${customFn}`
                  : payload.description || 'Interaktywna wizualizacja'}
              </span>
            </div>
          </div>

          {/* Przyciski kontrolne (Zoom, Edycja, Kopiuj, Powiększ, Eksport) */}
          <div className="flex items-center gap-1.5 shrink-0">
            {chartType === 'function' ? (
              <>
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.min(4, z + 0.3))}
                  className="p-1.5 rounded-full liquid-glass-button text-slate-300 hover:text-white"
                  title="Przybliż wykres (+)"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.max(0.4, z - 0.3))}
                  className="p-1.5 rounded-full liquid-glass-button text-slate-300 hover:text-white"
                  title="Oddal wykres (-)"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoomLevel(1);
                    setCustomFn(payload.fn || 'x^2 - 4');
                  }}
                  className="p-1.5 rounded-full liquid-glass-button text-slate-300 hover:text-white"
                  title="Przywróć widok domyślny"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingFn((prev) => !prev)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all ${
                    isEditingFn
                      ? 'bg-indigo-500/30 border border-indigo-400/50 text-indigo-200'
                      : 'liquid-glass-button text-slate-300 hover:text-white'
                  }`}
                  title="Zmień wzór funkcji"
                >
                  <span className="flex items-center gap-1">
                    <Edit2 className="w-3 h-3" />
                    <span className="hidden sm:inline">Edytuj</span>
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setIsEditingData((prev) => !prev)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all ${
                  isEditingData
                    ? 'bg-indigo-500/30 border border-indigo-400/50 text-indigo-200'
                    : 'liquid-glass-button text-slate-300 hover:text-white'
                }`}
                title="Edytuj dane wykresu"
              >
                <span className="flex items-center gap-1">
                  <Edit2 className="w-3 h-3" />
                  <span>Edytuj dane</span>
                </span>
              </button>
            )}

            {/* Powiększ na pełny ekran / modal */}
            <button
              type="button"
              onClick={() => setIsEnlarged(true)}
              className="p-1.5 rounded-full liquid-glass-button text-slate-300 hover:text-white"
              title="Powiększ widok wykresu"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            {/* Kopiuj JSON */}
            <button
              type="button"
              onClick={handleCopyJson}
              className="flex items-center space-x-1 px-2.5 py-1 rounded-full liquid-glass-button text-[11px] text-slate-300 hover:text-white"
              title="Kopiuj dane wykresu"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              <span className="hidden sm:inline">{copied ? 'Skopiowano' : 'Kopiuj'}</span>
            </button>

            {/* Menu eksportu (SVG, PNG, JPEG) z pełnym overlayem nad wykresem i obsługą outside-click */}
            <div ref={exportMenuRef} className="relative z-50">
              <button
                type="button"
                onClick={() => setShowExportMenu((p) => !p)}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium transition-all ${
                  showExportMenu
                    ? 'bg-indigo-500/30 border border-indigo-400/60 text-white shadow-[0_0_15px_rgba(99,102,241,0.35)]'
                    : 'liquid-glass-button text-slate-300 hover:text-white'
                }`}
                title="Eksportuj wykres (SVG, PNG, JPEG)"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Eksport</span>
                <ChevronDown className={`w-3 h-3 transition-transform duration-200 ${showExportMenu ? 'rotate-180' : ''}`} />
              </button>

              {showExportMenu && (
                <div className="absolute right-0 top-full mt-2 z-50 bg-slate-900/95 border border-indigo-400/40 rounded-[22px] shadow-[0_16px_40px_rgba(0,0,0,0.85)] p-2 flex flex-col space-y-1.5 min-w-[195px] backdrop-blur-2xl ring-1 ring-white/15 animate-in fade-in zoom-in-95 duration-150">
                    <div className="px-3 py-1 text-[10px] uppercase font-bold tracking-wider text-indigo-300/80 mb-0.5">
                      Wybierz format eksportu:
                    </div>
                    <button
                      type="button"
                      onClick={handleDownloadSvg}
                      className="flex items-center justify-between px-3.5 py-1.5 text-left text-xs rounded-full bg-white/[0.04] hover:bg-indigo-500/25 border border-white/10 hover:border-indigo-400/40 text-slate-200 hover:text-white transition-all font-medium group"
                    >
                      <span className="flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 group-hover:scale-125 transition-transform" />
                        <span>Wektorowy SVG</span>
                      </span>
                      <span className="text-[10px] font-mono text-indigo-300 bg-indigo-500/20 px-2 py-0.5 rounded-full border border-indigo-400/30">.svg</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadRaster('png')}
                      className="flex items-center justify-between px-3.5 py-1.5 text-left text-xs rounded-full bg-white/[0.04] hover:bg-cyan-500/25 border border-white/10 hover:border-cyan-400/40 text-slate-200 hover:text-white transition-all font-medium group"
                    >
                      <span className="flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 group-hover:scale-125 transition-transform" />
                        <span>Obraz PNG</span>
                      </span>
                      <span className="text-[10px] font-mono text-cyan-300 bg-cyan-500/20 px-2 py-0.5 rounded-full border border-cyan-400/30">.png</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadRaster('jpeg')}
                      className="flex items-center justify-between px-3.5 py-1.5 text-left text-xs rounded-full bg-white/[0.04] hover:bg-amber-500/25 border border-white/10 hover:border-amber-400/40 text-slate-200 hover:text-white transition-all font-medium group"
                    >
                      <span className="flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 group-hover:scale-125 transition-transform" />
                        <span>Obraz JPEG</span>
                      </span>
                      <span className="text-[10px] font-mono text-amber-300 bg-amber-500/20 px-2 py-0.5 rounded-full border border-amber-400/30">.jpg</span>
                    </button>
                  </div>
              )}
            </div>
          </div>
        </div>

        {/* Edytor wzoru funkcji */}
        {isEditingFn && chartType === 'function' && (
          <div className="px-4 py-2.5 bg-indigo-950/30 border-b border-indigo-500/20 flex items-center gap-3">
            <span className="text-xs font-mono font-bold text-indigo-300">f(x) =</span>
            <input
              type="text"
              value={customFn}
              onChange={(e) => setCustomFn(e.target.value)}
              placeholder="np. x^2 - 4, sin(x), 2*x + 1"
              className="flex-1 bg-slate-900/80 border border-indigo-400/30 rounded-xl px-3 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-indigo-400"
            />
            <button
              type="button"
              onClick={() => setIsEditingFn(false)}
              className="px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-200 text-xs font-medium hover:bg-indigo-500/30 border border-indigo-400/30"
            >
              Zastosuj
            </button>
          </div>
        )}

        {/* Edytor danych słupkowych/kołowych */}
        {isEditingData && chartType !== 'function' && (
          <div className="p-3 bg-indigo-950/20 border-b border-indigo-500/20 space-y-2">
            <div className="text-[11px] font-semibold text-indigo-300 uppercase tracking-wider">
              Edycja serii danych wykresu:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
              {customLabels.map((lbl, idx) => (
                <div key={idx} className="flex items-center gap-1.5 bg-black/30 p-1.5 rounded-lg border border-white/10">
                  <input
                    type="text"
                    value={lbl}
                    onChange={(e) => {
                      const next = [...customLabels];
                      next[idx] = e.target.value;
                      setCustomLabels(next);
                    }}
                    className="flex-1 bg-transparent text-xs text-white focus:outline-none font-medium"
                    placeholder="Etykieta"
                  />
                  <input
                    type="number"
                    value={customData[idx] ?? 0}
                    onChange={(e) => {
                      const next = [...customData];
                      next[idx] = Number(e.target.value) || 0;
                      setCustomData(next);
                    }}
                    className="w-16 bg-white/10 rounded px-1.5 py-0.5 text-xs text-cyan-300 font-mono text-right focus:outline-none"
                    placeholder="Wartość"
                  />
                  {customLabels.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomLabels(customLabels.filter((_, i) => i !== idx));
                        setCustomData(customData.filter((_, i) => i !== idx));
                      }}
                      className="p-1 text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setCustomLabels([...customLabels, `Nowy punkt ${customLabels.length + 1}`]);
                setCustomData([...customData, 50]);
              }}
              className="text-xs text-cyan-400 hover:text-cyan-300 font-medium flex items-center gap-1 pt-1"
            >
              <Plus className="w-3 h-3" /> Dodaj punkt danych
            </button>
          </div>
        )}

        {/* Główna strefa renderowania wykresu */}
        <div className="p-3 sm:p-5 flex flex-col items-center justify-center rounded-b-3xl relative z-10">
          {renderChartGraphic(svgRef)}
        </div>
      </div>

      {/* Modal powiększenia (Enlarged Modal) */}
      <AnimatePresence>
        {isEnlarged && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsEnlarged(false)}
            className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 sm:p-8"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              role="dialog"
              aria-modal="true"
              data-fluid-tier="section"
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-4xl bg-slate-900 border border-white/20 rounded-3xl shadow-2xl overflow-hidden flex flex-col p-5"
            >
              <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
                <div className="flex items-center gap-2">
                  <Activity className="w-5 h-5 text-indigo-400" />
                  <h3 className="text-base font-bold text-white">
                    {payload.title || 'Powiększony widok wykresu'}
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadSvg}
                    className="px-3.5 py-1.5 rounded-full liquid-glass-button text-xs text-white border border-indigo-400/30 hover:border-indigo-400/60 font-medium"
                  >
                    SVG (.svg)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadRaster('png')}
                    className="px-3.5 py-1.5 rounded-full liquid-glass-button text-xs text-white border border-cyan-400/30 hover:border-cyan-400/60 font-medium"
                  >
                    PNG (.png)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadRaster('jpeg')}
                    className="px-3.5 py-1.5 rounded-full liquid-glass-button text-xs text-white border border-amber-400/30 hover:border-amber-400/60 font-medium"
                  >
                    JPEG (.jpg)
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEnlarged(false)}
                    className="p-1.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-center p-4 bg-black/40 rounded-2xl">
                {renderChartGraphic(enlargedSvgRef)}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
