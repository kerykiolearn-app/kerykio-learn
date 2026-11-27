/**
 * Kerykio Learn — Centralized Global Fluid Motion Engine
 *
 * Zapewnia spójną, GPU-przyjazną fizykę kierunkowego ruchu wskaźnika (Desktop)
 * i naturalnego podążania za dotykiem (Mobile), skoordynowaną obsługę zagnieżdżonych
 * komponentów, dynamiczne oświetlenie Liquid Glass oraz puls świetlny kliknięcia
 * bez wymuszania re-renderów Reacta ani zmian wymiarów układu.
 */

export type FluidSurfaceTier = 'control' | 'card' | 'section' | 'nested' | 'icon';
export type FluidInputMode = 'desktop' | 'touch';

export interface FluidTierConfig {
  /** Maksymalne przemieszczenie kierunkowe w pikselach (promień wektora). */
  maxDisplacementPx: number;
  /** Czułość reakcji na ruch kursora (Desktop, kierunek przeciwny). */
  desktopSensitivity: number;
  /** Czułość reakcji na ruch palca (Mobile, kierunek zgodny). */
  touchSensitivity: number;
  /** Maksymalna jasność dynamicznego światła na powierzchni. */
  glowOpacity: number;
  /** Maksymalne podświetlenie krawędziowe przy interakcji. */
  borderGlowOpacity: number;
  /** Współczynnik koordynacji ruchu zagnieżdżonej treści względem rodzica. */
  nestedTransfer: number;
  /** Delikatne ugięcie kierunkowe podczas wciśnięcia (px). */
  pressDipPx: number;
}

export const FLUID_MOTION_TOKENS = {
  tiers: {
    control: {
      maxDisplacementPx: 6.0,
      desktopSensitivity: 0.48,
      touchSensitivity: 0.55,
      glowOpacity: 0.18,
      borderGlowOpacity: 0.38,
      nestedTransfer: 0.45,
      pressDipPx: 1.5,
    },
    card: {
      maxDisplacementPx: 4.5,
      desktopSensitivity: 0.38,
      touchSensitivity: 0.45,
      glowOpacity: 0.14,
      borderGlowOpacity: 0.3,
      nestedTransfer: 0.55,
      pressDipPx: 1.0,
    },
    section: {
      maxDisplacementPx: 2.75,
      desktopSensitivity: 0.24,
      touchSensitivity: 0.3,
      glowOpacity: 0.09,
      borderGlowOpacity: 0.22,
      nestedTransfer: 0.6,
      pressDipPx: 0.75,
    },
    nested: {
      maxDisplacementPx: 3.5,
      desktopSensitivity: 0.32,
      touchSensitivity: 0.4,
      glowOpacity: 0.14,
      borderGlowOpacity: 0.28,
      nestedTransfer: 1.0,
      pressDipPx: 1.0,
    },
    icon: {
      maxDisplacementPx: 4.0,
      desktopSensitivity: 0.42,
      touchSensitivity: 0.48,
      glowOpacity: 0.16,
      borderGlowOpacity: 0.32,
      nestedTransfer: 0.75,
      pressDipPx: 0.75,
    },
  } satisfies Record<FluidSurfaceTier, FluidTierConfig>,

  timings: {
    hoverInMs: 160,
    settleOutMs: 260,
    pressMs: 95,
    releaseMs: 220,
    pulseMs: 580,
    stateTransitionMs: 220,
  },

  easings: {
    fluidIn: 'cubic-bezier(0.22, 1, 0.36, 1)',
    settleOut: 'cubic-bezier(0.16, 1, 0.3, 1)',
    press: 'cubic-bezier(0.2, 0.9, 0.3, 1)',
    pulse: 'cubic-bezier(0.22, 0.82, 0.32, 1)',
  },

  smoothing: {
    /** Szybkość podążania za celem na klatkę (~60Hz bazowe). */
    lerpAlpha: 0.28,
    /** Szybkość powrotu do pozycji neutralnej (0, 0). */
    returnLerpAlpha: 0.16,
    /** Łagodne wygaszanie impetu po zatrzymaniu kursora w obrębie elementu. */
    targetDecayPerFrame: 0.92,
    /** Udział delikatnego odpychania pozycyjnego wewnątrz powierzchni elementu (Desktop). */
    positionRepulsionWeight: 0.45,
    /** Próg stabilizacji do dokładnego 0, przy którym pętla rAF zatrzymuje się. */
    epsilonPx: 0.04,
    /** Precyzja zaokrąglenia wektora płynnego ruchu (płynna animacja bez skoków). */
    quantizeStepPx: 0.05,
    /** Limit pojedynczej delty wskaźnika zapobiegający gwałtownym skokom przy wejściu. */
    maxPointerStepPx: 36,
    /** Minimalne przesunięcie palca rozróżniające mikro-reakcję od szybkiego gestu. */
    touchScrollBiasRatio: 1.45,
  },

  lighting: {
    glowRadiusPx: 160,
    pressBrightness: 1.045,
    pulseOutlineOpacity: 0.42,
    pulseFillOpacity: 0.12,
    pulseCooldownMs: 65,
  },
} as const;

export interface DirectionalVectorInput {
  deltaX: number;
  deltaY: number;
  inputMode: FluidInputMode;
  tier: FluidSurfaceTier;
  sensitivityMultiplier?: number;
}

export interface FluidVector {
  x: number;
  y: number;
}

export interface FluidSurfaceState {
  currentX: number;
  currentY: number;
  targetX: number;
  targetY: number;
  gxPct: number;
  gyPct: number;
  glow: number;
  targetGlow: number;
  active: boolean;
  pressed: boolean;
  tier: FluidSurfaceTier;
  inputMode?: FluidInputMode;
  restX?: number;
  restY?: number;
}

export function clampFluid(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function quantizeFluidOffset(
  value: number,
  step: number = FLUID_MOTION_TOKENS.smoothing.quantizeStepPx
): number {
  if (!Number.isFinite(value)) return 0;
  if (step <= 0) return Number(value.toFixed(2));
  const snapped = Number((Math.round(value / step) * step).toFixed(2));
  return Object.is(snapped, -0) ? 0 : snapped;
}

/**
 * Zaokrągla spoczynkowe przesunięcie do najbliższego fizycznego piksela urządzenia (DPR),
 * eliminując rozmycie subpikselowe tekstu i ikon wewnątrz warstw backdrop-filter po wygaszeniu ruchu.
 */
export function snapSettledOffsetForDpr(
  value: number,
  devicePixelRatio?: number
): number {
  if (!Number.isFinite(value) || Math.abs(value) < 0.001) return 0;
  const rawDpr =
    typeof devicePixelRatio === 'number' && Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
      ? devicePixelRatio
      : typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number' && window.devicePixelRatio > 0
      ? window.devicePixelRatio
      : 1;
  const dpr = clampFluid(rawDpr, 1, 4);
  const snapped = Number((Math.round(value * dpr) / dpr).toFixed(3));
  return Object.is(snapped, -0) ? 0 : snapped;
}

export function clampRadialVector(x: number, y: number, maxRadius: number): FluidVector {
  if (!Number.isFinite(x) || !Number.isFinite(y) || maxRadius <= 0) {
    return { x: 0, y: 0 };
  }
  const magnitude = Math.hypot(x, y);
  if (magnitude <= maxRadius || magnitude === 0) {
    return { x, y };
  }
  const scale = maxRadius / magnitude;
  return {
    x: x * scale,
    y: y * scale,
  };
}

/**
 * Oblicza docelowy wektor przemieszczenia kierunkowego:
 * - Desktop ('desktop'): kierunek PRZECIWNY do ruchu kursora.
 * - Mobile ('touch'): kierunek ZGODNY z ruchem palca.
 */
export function computeDirectionalResponse({
  deltaX,
  deltaY,
  inputMode,
  tier,
  sensitivityMultiplier = 1,
}: DirectionalVectorInput): FluidVector {
  const cfg = FLUID_MOTION_TOKENS.tiers[tier];
  const maxStep = FLUID_MOTION_TOKENS.smoothing.maxPointerStepPx;
  const clampedDx = clampFluid(deltaX, -maxStep, maxStep);
  const clampedDy = clampFluid(deltaY, -maxStep, maxStep);

  const sensitivity =
    (inputMode === 'touch' ? cfg.touchSensitivity : cfg.desktopSensitivity) *
    Math.max(0, sensitivityMultiplier);

  // Desktop porusza element przeciwnie do ruchu wskaźnika; dotyk podąża za palcem.
  const sign = inputMode === 'touch' ? 1 : -1;
  const rawX = clampedDx * sensitivity * sign;
  const rawY = clampedDy * sensitivity * sign;

  return clampRadialVector(rawX, rawY, cfg.maxDisplacementPx);
}

export interface TouchScrollHeuristicInput {
  totalDx: number;
  totalDy: number;
  canScrollX: boolean;
  canScrollY: boolean;
  isTextSelecting?: boolean;
  thresholdPx?: number;
}

/**
 * Rozpoznaje moment, w którym użytkownik na urządzeniu dotykowym rozpoczyna
 * rzeczywiste przewijanie lub zaznaczanie tekstu zamiast mikro-interakcji palcem.
 */
export function detectActiveTouchScrollGesture({
  totalDx,
  totalDy,
  canScrollX,
  canScrollY,
  isTextSelecting = false,
  thresholdPx = 14,
}: TouchScrollHeuristicInput): boolean {
  if (isTextSelecting) return true;
  const absX = Math.abs(totalDx);
  const absY = Math.abs(totalDy);
  if (canScrollY && absY > thresholdPx && absY >= absX * 1.15) {
    return true;
  }
  if (canScrollX && absX > thresholdPx && absX >= absY * 1.15) {
    return true;
  }
  return false;
}

/**
 * Oblicza ciągłe, naturalne podążanie za palcem na ekranie dotykowym (kierunek zgodny z dotykiem).
 */
export function computeContinuousTouchFollow({
  totalDx,
  totalDy,
  deltaX,
  deltaY,
  tier,
  sensitivityMultiplier = 1,
}: {
  totalDx: number;
  totalDy: number;
  deltaX: number;
  deltaY: number;
  tier: FluidSurfaceTier;
  sensitivityMultiplier?: number;
}): FluidVector {
  const cfg = FLUID_MOTION_TOKENS.tiers[tier];
  const scale = Math.max(0, sensitivityMultiplier);
  const followX =
    totalDx * (cfg.touchSensitivity * 0.42 * scale) +
    clampFluid(deltaX, -24, 24) * (cfg.touchSensitivity * 0.45 * scale);
  const followY =
    totalDy * (cfg.touchSensitivity * 0.42 * scale) +
    clampFluid(deltaY, -24, 24) * (cfg.touchSensitivity * 0.45 * scale);
  return clampRadialVector(followX, followY, cfg.maxDisplacementPx * scale);
}

/**
 * Wykrywa raz na start dotyku, czy element leży wewnątrz przewijalnego kontenera X/Y.
 */
export function detectScrollableAxes(el: HTMLElement | null): { canScrollX: boolean; canScrollY: boolean } {
  let canScrollX = false;
  let canScrollY = false;
  if (typeof window === 'undefined' || !el) return { canScrollX, canScrollY };

  let cur: HTMLElement | null = el;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const st = window.getComputedStyle(cur);
    if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight + 2) {
      canScrollY = true;
    }
    if ((st.overflowX === 'auto' || st.overflowX === 'scroll') && cur.scrollWidth > cur.clientWidth + 2) {
      canScrollX = true;
    }
    if (canScrollX && canScrollY) break;
    cur = cur.parentElement;
  }
  const root = document.scrollingElement as HTMLElement | null;
  if (root && root.scrollHeight > root.clientHeight + 2) {
    canScrollY = true;
  }
  return { canScrollX, canScrollY };
}

export interface FluidPressInput {
  /** Znormalizowana pozycja pozioma kliknięcia/dotyku [0..100]. */
  gxPct: number;
  /** Znormalizowana pozycja pionowa kliknięcia/dotyku [0..100]. */
  gyPct: number;
  /** Poziom hierarchii powierzchni (domyślnie 'control'). */
  tier?: FluidSurfaceTier;
}

/**
 * Oblicza subtelne, kierunkowe ugięcie kontrolki przy wciśnięciu (bez rozmywającego skalowania),
 * pochylając powierzchnię delikatnie w stronę punktu nacisku w granicach <= pressDipPx (max 1.5 px).
 */
export function computePressDisplacement({
  gxPct,
  gyPct,
  tier = 'control',
}: FluidPressInput): FluidVector {
  const maxDip = Math.min(FLUID_MOTION_TOKENS.tiers[tier].pressDipPx, 1.5);
  const normX = clampFluid((gxPct - 50) / 50, -1, 1);
  const normY = clampFluid((gyPct - 50) / 50, -1, 1);

  let x = normX * maxDip * 0.68;
  let y = normY * maxDip * 0.56 + maxDip * 0.32;

  const mag = Math.hypot(x, y);
  if (mag > maxDip && mag > 0) {
    const ratio = maxDip / mag;
    x *= ratio;
    y *= ratio;
  }

  const rx = Math.trunc(x * 100) / 100;
  const ry = Math.trunc(y * 100) / 100;
  return {
    x: Object.is(rx, -0) ? 0 : rx,
    y: Object.is(ry, -0) ? 0 : ry,
  };
}

/**
 * Normalizuje współrzędne interakcji w procentach [0..100] względem prostokąta elementu.
 */
export function computeNormalizedInteractionPoint(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>
): { gxPct: number; gyPct: number } {
  const width = rect.width > 0 ? rect.width : 1;
  const height = rect.height > 0 ? rect.height : 1;
  const gxPct = clampFluid(((clientX - rect.left) / width) * 100, 0, 100);
  const gyPct = clampFluid(((clientY - rect.top) / height) * 100, 0, 100);
  return {
    gxPct: Math.round(gxPct * 10) / 10,
    gyPct: Math.round(gyPct * 10) / 10,
  };
}

/**
 * Wylicza kierunkowy wektor krawędziowego refleksu światła (w px) na podstawie znormalizowanych
 * współrzędnych interakcji [0..100], aby oświetlenie Liquid Glass śledziło kursor lub dotyk.
 */
export function computeSpecularRimOffset(
  gxPct: number,
  gyPct: number,
  maxShiftPx = 4.5
): { lx: number; ly: number } {
  const normX = clampFluid((gxPct - 50) / 50, -1, 1);
  const normY = clampFluid((gyPct - 50) / 50, -1, 1);
  const lx = Math.trunc(normX * maxShiftPx * 100) / 100;
  const ly = Math.trunc(normY * maxShiftPx * 100) / 100;
  return {
    lx: Object.is(lx, -0) ? 0 : lx,
    ly: Object.is(ly, -0) ? 0 : ly,
  };
}

/**
 * Sprawdza, czy aktywny jest tryb wysokiego kontrastu (brak dekoracyjnych poświat).
 */
export function isFluidHighContrastMode(root?: HTMLElement | null): boolean {
  const html = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  return Boolean(html && html.classList.contains('theme-high-contrast'));
}

/**
 * Oblicza maksymalny promień Expanding Light Pulse tak, aby fala świetlna
 * dosięgła najdalszego narożnika elementu niezależnie od miejsca kliknięcia.
 */
export function computePulseMaxRadiusPx(
  width: number,
  height: number,
  originXPct = 50,
  originYPct = 50
): number {
  const safeW = Math.max(1, Number.isFinite(width) ? width : 1);
  const safeH = Math.max(1, Number.isFinite(height) ? height : 1);
  const ox = (clampFluid(originXPct, 0, 100) / 100) * safeW;
  const oy = (clampFluid(originYPct, 0, 100) / 100) * safeH;
  const maxDist = Math.max(
    Math.hypot(ox, oy),
    Math.hypot(safeW - ox, oy),
    Math.hypot(ox, safeH - oy),
    Math.hypot(safeW - ox, safeH - oy)
  );
  return Math.max(18, Math.ceil(maxDist * 1.08));
}

export interface FluidPulseGeometry {
  left: number;
  top: number;
  width: number;
  height: number;
  originXPct: number;
  originYPct: number;
  radiusPx: number;
  diameterPx: number;
  borderRadius: string;
  tier: FluidSurfaceTier;
}

/**
 * Wyznacza dokładną geometrię pulsu świetlnego dopasowaną do granic i zaokrągleń elementu.
 */
export function resolvePulseGeometry(
  el: HTMLElement,
  clientX?: number,
  clientY?: number
): FluidPulseGeometry {
  const rect = el.getBoundingClientRect();
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  let originXPct = 50;
  let originYPct = 50;
  if (typeof clientX === 'number' && typeof clientY === 'number') {
    const pt = computeNormalizedInteractionPoint(clientX, clientY, rect);
    originXPct = pt.gxPct;
    originYPct = pt.gyPct;
  }

  let borderRadius = '16px';
  if (typeof getComputedStyle === 'function') {
    try {
      const cs = getComputedStyle(el);
      const tl = cs.borderTopLeftRadius || '16px';
      const tr = cs.borderTopRightRadius || tl;
      const br = cs.borderBottomRightRadius || tl;
      const bl = cs.borderBottomLeftRadius || tr;
      borderRadius = `${tl} ${tr} ${br} ${bl}`;
    } catch {
      // Fallback
    }
  } else if (el.style?.borderRadius) {
    borderRadius = el.style.borderRadius;
  }

  const declared = el.getAttribute?.('data-fluid-tier') as FluidSurfaceTier | null;
  let tier: FluidSurfaceTier = 'card';
  if (declared && declared in FLUID_MOTION_TOKENS.tiers) {
    tier = declared;
  } else if (typeof el.matches === 'function') {
    try {
      if (el.matches(CONTROL_SELECTOR)) {
        tier = 'control';
      } else if (el.matches(SECTION_SELECTOR)) {
        tier = 'section';
      }
    } catch {
      tier = 'control';
    }
  }

  const radiusPx = computePulseMaxRadiusPx(width, height, originXPct, originYPct);
  return {
    left: rect.left,
    top: rect.top,
    width,
    height,
    originXPct,
    originYPct,
    radiusPx,
    diameterPx: radiusPx * 2,
    borderRadius,
    tier,
  };
}

/**
 * Wykonuje pojedynczy krok wygładzonej interpolacji zależnej od deltaTime (niezależnej od Hz monitora).
 * Zwraca `settled = true`, gdy stan wrócił do neutralnego (0, 0) i można zatrzymać pętlę rAF.
 */
export function stepFluidVectorState(
  state: FluidSurfaceState,
  deltaTimeMs: number
): { settled: boolean; removeState?: boolean } {
  const dt = clampFluid(deltaTimeMs, 1, 64);
  const frameRatio = dt / 16.6667;
  const smoothing = FLUID_MOTION_TOKENS.smoothing;

  if (!state.active) {
    state.targetX = 0;
    state.targetY = 0;
    state.targetGlow = 0;
  } else if (state.inputMode !== 'touch' && !state.pressed) {
    const restX = state.restX ?? 0;
    const restY = state.restY ?? 0;
    const decay = Math.pow(smoothing.targetDecayPerFrame, frameRatio);
    state.targetX = restX + (state.targetX - restX) * decay;
    state.targetY = restY + (state.targetY - restY) * decay;
  }

  const activeAlpha = state.inputMode === 'touch' ? 0.4 : smoothing.lerpAlpha;
  const baseAlpha = state.pressed ? 0.46 : state.active ? activeAlpha : smoothing.returnLerpAlpha;
  const alpha = 1 - Math.pow(1 - baseAlpha, frameRatio);

  state.currentX += (state.targetX - state.currentX) * alpha;
  state.currentY += (state.targetY - state.currentY) * alpha;
  state.glow += (state.targetGlow - state.glow) * alpha;

  const anchorX = state.active && state.inputMode !== 'touch' && !state.pressed ? (state.restX ?? 0) : 0;
  const anchorY = state.active && state.inputMode !== 'touch' && !state.pressed ? (state.restY ?? 0) : 0;
  const isMotionSettled =
    Math.abs(state.currentX - anchorX) < smoothing.epsilonPx &&
    Math.abs(state.currentY - anchorY) < smoothing.epsilonPx &&
    Math.abs(state.targetX - anchorX) < smoothing.epsilonPx &&
    Math.abs(state.targetY - anchorY) < smoothing.epsilonPx;

  if (!state.active && !state.pressed && isMotionSettled && state.glow < 0.01) {
    state.currentX = 0;
    state.currentY = 0;
    state.targetX = 0;
    state.targetY = 0;
    state.restX = 0;
    state.restY = 0;
    state.glow = 0;
    state.targetGlow = 0;
    return { settled: true, removeState: true };
  }

  if (state.active && isMotionSettled && Math.abs(state.glow - state.targetGlow) < 0.005) {
    state.currentX = anchorX;
    state.currentY = anchorY;
    state.targetX = anchorX;
    state.targetY = anchorY;
    state.glow = state.targetGlow;
    return { settled: true, removeState: false };
  }

  return { settled: false, removeState: false };
}

export function isFluidMotionDisabledByPreferences(root?: HTMLElement | null): boolean {
  const html = root ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (
    html &&
    (html.classList.contains('deleted-motion') ||
      html.classList.contains('reduced-motion'))
  ) {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return true;
      }
    } catch {
      // Ignore matchMedia errors
    }
  }
  return false;
}

/**
 * Zwraca true, gdy silnik Fluid Motion powinien natychmiast wstrzymać działanie
 * (preferencje Reduced/Deleted Motion, prefers-reduced-motion lub tryb High Contrast).
 */
export function shouldSuspendFluidMotion(root?: HTMLElement | null): boolean {
  return isFluidMotionDisabledByPreferences(root) || isFluidHighContrastMode(root);
}

const MAX_TRACKED_SURFACES = 32;

const EXCLUDED_TAG_NAMES = new Set([
  'HTML',
  'BODY',
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'OPTION',
  'CANVAS',
  'VIDEO',
  'AUDIO',
  'IFRAME',
]);

export function isElementExcludedFromFluidMotion(el: HTMLElement): boolean {
  if (EXCLUDED_TAG_NAMES.has(el.tagName)) return true;
  if (el.isContentEditable) return true;
  if (el.getAttribute('data-fluid-motion') === 'off') return true;
  if (el.getAttribute('data-fluid-drag') === 'true') return true;
  if (el.getAttribute('draggable') === 'true') return true;
  if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') {
    return true;
  }
  if (el.getAttribute('role') === 'tooltip') return true;
  if (el.id === 'root' || el.id === 'main-content') return true;
  if (el.tagName === 'ASIDE' && el.classList.contains('liquid-glass')) return true;
  if (el.classList.contains('dialog-floating-container')) return true;
  if (
    !el.classList.contains('settings-switch-track') &&
    typeof el.className === 'string' &&
    (el.className.includes('translate-x-1/2') ||
      el.className.includes('translate-y-1/2') ||
      el.className.includes('translate-x-[') ||
      el.className.includes('translate-y-['))
  ) {
    return true;
  }
  // Chronimy pełnoekranowe kontenery układów przed przesunięciem całego ekranu naraz
  if (typeof window !== 'undefined' && typeof el.getBoundingClientRect === 'function') {
    const rect = el.getBoundingClientRect();
    if (rect.width > window.innerWidth * 0.94 && rect.height > window.innerHeight * 0.9) {
      return true;
    }
  }
  // Chronimy pełnoekranowe tła modali przed przemieszczeniem
  if (
    el.getAttribute('aria-hidden') === 'true' &&
    el.classList.contains('fixed') &&
    el.classList.contains('inset-0')
  ) {
    return true;
  }
  return false;
}

/**
 * Zwraca współczynnik redukcji relatywnego ruchu zagnieżdżonej kontrolki,
 * aby pozostawała wizualnie osadzona wewnątrz poruszającego się rodzica.
 */
export function computeCoordinatedChildMultiplier(
  hasParentSurface: boolean,
  parentTier?: FluidSurfaceTier | null
): number {
  if (!hasParentSurface) return 1;
  if (parentTier === 'section') return 0.8;
  return 0.55;
}

function isNonInteractiveDecorativeChild(el: HTMLElement): boolean {
  if (el.getAttribute('data-fluid-tier') !== null) return false;
  if (el.tagName === 'SPAN') return true;
  if (el.classList.contains('pointer-events-none')) return true;
  const isNativeInteractive =
    el.tagName === 'BUTTON' ||
    el.tagName === 'A' ||
    el.getAttribute('role') === 'button' ||
    el.getAttribute('role') === 'tab' ||
    el.classList.contains('cursor-pointer');
  if (!isNativeInteractive && el.parentElement?.closest('button, a, [role="button"], [role="tab"], .cursor-pointer')) {
    return true;
  }
  return false;
}

export interface ClassifiedFluidMatch {
  surface: HTMLElement;
  tier: FluidSurfaceTier;
  parentCard: HTMLElement | null;
}

const CONTROL_SELECTOR =
  'button, a, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="combobox"], [role="treeitem"], [role="switch"], [role="checkbox"], [role="radio"], summary, .settings-switch-track, label:has(input[type="checkbox"]:not(.settings-switch-peer)), label:has(input[type="radio"]), [data-fluid-tier="control"], .liquid-glass-button, .liquid-glass-button-primary, .btn-floating-glass, .settings-capsule-btn, .settings-capsule-pill';

const CARD_SELECTOR =
  '[data-fluid-tier="card"], .liquid-glass-card, .smoked-liquid-glass:not(.time-picker-popover), .liquid-glass, .liquid-water-glass, .plus-menu-liquid-glass, .liquid-glass-overlay-tile, .liquid-glass-error, .theme-card, .chat-bubble-user, .chat-bubble-assistant, .settings-row-tile, .timeline-event-capsule, article, [role="status"], [role="alert"]:not([class*="translate-x-1/2"])';

const SECTION_SELECTOR =
  '[data-fluid-tier="section"], section, .settings-section-card, [role="menu"], [role="listbox"]:not(.time-picker-popover-col):not(.liquid-glass-select-menu), [role="dialog"]:not(.dialog-floating-container):not(.time-picker-popover), .floating-glass:not(.dialog-floating-container), .floating-popup:not(.dialog-floating-container)';

/**
 * Rozpoznaje docelową powierzchnię Fluid Motion i opcjonalną nadrzędną kartę
 * bez ingerencji w suwaki, canvas, pola tekstowe i elementy zablokowane.
 */
export function classifyFluidSurface(startTarget: EventTarget | null): ClassifiedFluidMatch | null {
  if (!startTarget || typeof (startTarget as HTMLElement).closest !== 'function') {
    return null;
  }

  const origin = startTarget as HTMLElement;
  if (
    origin.closest('[data-fluid-motion="off"], [data-fluid-drag="true"], .touch-none, canvas, input, textarea, select')
  ) {
    return null;
  }

  const explicit = origin.closest<HTMLElement>('[data-fluid-tier]');
  const explicitTier = explicit?.getAttribute('data-fluid-tier') as FluidSurfaceTier | undefined;

  const switchLabel = origin.closest<HTMLElement>('label:has(.settings-switch-track)');
  if (switchLabel) {
    const track = switchLabel.querySelector<HTMLElement>('.settings-switch-track');
    if (track && !isElementExcludedFromFluidMotion(track)) {
      const parentCard = findMatchingParentSurface(track, `${CARD_SELECTOR}, ${SECTION_SELECTOR}`);
      return { surface: track, tier: 'control', parentCard };
    }
  }

  const control = origin.closest<HTMLElement>(CONTROL_SELECTOR);
  if (
    control &&
    !isElementExcludedFromFluidMotion(control) &&
    (!explicit || (explicit !== control && explicit.contains(control)))
  ) {
    const parentCard = findMatchingParentSurface(control, `${CARD_SELECTOR}, ${SECTION_SELECTOR}`);
    return { surface: control, tier: 'control', parentCard };
  }

  let card = origin.closest<HTMLElement>(CARD_SELECTOR);
  while (card && isNonInteractiveDecorativeChild(card)) {
    card = card.parentElement?.closest<HTMLElement>(CARD_SELECTOR) ?? null;
  }
  if (
    card &&
    !isElementExcludedFromFluidMotion(card) &&
    explicit &&
    explicitTier === 'section' &&
    explicit !== card &&
    explicit.contains(card)
  ) {
    const parentSection = findMatchingParentSurface(card, SECTION_SELECTOR);
    return { surface: card, tier: 'card', parentCard: parentSection };
  }

  if (explicit && !isElementExcludedFromFluidMotion(explicit)) {
    const declared = explicitTier;
    if (declared && declared in FLUID_MOTION_TOKENS.tiers) {
      const parentCard =
        declared === 'control' || declared === 'nested' || declared === 'icon'
          ? findMatchingParentSurface(explicit, `${CARD_SELECTOR}, ${SECTION_SELECTOR}`)
          : declared === 'card'
          ? findMatchingParentSurface(explicit, SECTION_SELECTOR)
          : null;
      return { surface: explicit, tier: declared, parentCard };
    }
  }

  if (card && !isElementExcludedFromFluidMotion(card)) {
    const parentSection = findMatchingParentSurface(card, SECTION_SELECTOR);
    return { surface: card, tier: 'card', parentCard: parentSection };
  }

  const section = origin.closest<HTMLElement>(SECTION_SELECTOR);
  if (section && !isElementExcludedFromFluidMotion(section)) {
    return { surface: section, tier: 'section', parentCard: null };
  }

  return null;
}

function findMatchingParentSurface(el: HTMLElement, selector: string): HTMLElement | null {
  const parent = el.parentElement?.closest<HTMLElement>(selector) ?? null;
  if (!parent || isElementExcludedFromFluidMotion(parent)) return null;
  return parent;
}

/**
 * Helper tworzący atrybuty HTML dla ręcznego oznaczenia niestandardowych kontenerów Reacta.
 */
export function getFluidSurfaceProps(
  tier: FluidSurfaceTier = 'card',
  disabled = false
): Record<string, string> {
  if (disabled) {
    return { 'data-fluid-motion': 'off' };
  }
  return { 'data-fluid-tier': tier };
}

/**
 * Centralny kontroler DOM + pętla rAF (aktywna wyłącznie w trakcie rzeczywistego ruchu).
 */
export class FluidMotionController {
  private initialized = false;
  private states = new Map<HTMLElement, FluidSurfaceState>();
  private rafId: number | null = null;
  private lastFrameTime = 0;
  private activeHoverEl: HTMLElement | null = null;
  private activeParentEl: HTMLElement | null = null;
  private lastPointer = { x: 0, y: 0, initialized: false, pointerId: -1 };
  private touchOrigin = {
    x: 0,
    y: 0,
    lastX: 0,
    lastY: 0,
    active: false,
    scrollYielded: false,
    canScrollX: false,
    canScrollY: false,
    tier: 'control' as FluidSurfaceTier,
    pulseFired: false,
    targetEl: null as HTMLElement | null,
    parentEl: null as HTMLElement | null,
  };
  private lastPulseAt = new WeakMap<HTMLElement, number>();
  private pulseLayerEl: HTMLElement | null = null;
  private activePulses = new Map<
    HTMLElement,
    { waveEl: HTMLElement; removeTimer: ReturnType<typeof setTimeout> | null; closing: boolean }
  >();
  private cleanupFns: Array<() => void> = [];

  public isRunning(): boolean {
    return this.initialized;
  }

  public getActiveCount(): number {
    return this.states.size;
  }

  public getActivePulseCount(): number {
    return this.activePulses.size;
  }

  public init(): void {
    if (this.initialized || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    this.initialized = true;

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || shouldSuspendFluidMotion()) return;
      this.handleDesktopPointerMove(e);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (shouldSuspendFluidMotion()) return;
      if (e.pointerType === 'touch' && this.touchOrigin.active) {
        return;
      }
      const match = classifyFluidSurface(e.target);
      if (!match) return;
      const state = this.ensureState(match.surface, match.tier);
      if (e.pointerType === 'touch') {
        state.inputMode = 'touch';
        state.restX = 0;
        state.restY = 0;
      }
      state.active = true;
      state.pressed = true;
      match.surface.setAttribute('data-fluid-active', 'true');
      match.surface.setAttribute('data-fluid-pressed', 'true');
      const rect = match.surface.getBoundingClientRect();
      const { gxPct, gyPct } = computeNormalizedInteractionPoint(e.clientX, e.clientY, rect);
      const pressVec = computePressDisplacement({ gxPct, gyPct, tier: match.tier });
      const maxD = FLUID_MOTION_TOKENS.tiers[match.tier].maxDisplacementPx;
      state.targetX = clampFluid(state.targetX * 0.55 + pressVec.x, -maxD, maxD);
      state.targetY = clampFluid(state.targetY * 0.55 + pressVec.y, -maxD, maxD);
      this.writeGlowVariables(match.surface, state, gxPct, gyPct, 1);
      this.triggerPulse(match.surface, e.clientX, e.clientY);
      this.scheduleFrame();
    };

    const releasePressedAll = () => {
      let changed = false;
      this.states.forEach((state, el) => {
        if (state.pressed) {
          state.pressed = false;
          el.removeAttribute('data-fluid-pressed');
          if (state.inputMode !== 'touch') {
            state.targetX *= 0.35;
            state.targetY *= 0.35;
          }
          changed = true;
        }
      });
      if (changed) {
        this.scheduleFrame();
      }
    };

    const onPointerUpOrCancel = () => {
      releasePressedAll();
    };

    const onPointerOutWindow = (e: MouseEvent) => {
      if (e.relatedTarget === null) {
        this.clearHover();
      }
    };

    const onWindowBlur = () => {
      this.clearHover();
      releasePressedAll();
      this.lastPointer.initialized = false;
    };

    const releaseTouchMotion = () => {
      if (this.touchOrigin.targetEl) {
        const state = this.states.get(this.touchOrigin.targetEl);
        if (state) {
          state.active = false;
          state.pressed = false;
          state.restX = 0;
          state.restY = 0;
        }
        this.touchOrigin.targetEl.removeAttribute('data-fluid-active');
        this.touchOrigin.targetEl.removeAttribute('data-fluid-pressed');
      }
      if (this.touchOrigin.parentEl) {
        const pState = this.states.get(this.touchOrigin.parentEl);
        if (pState) {
          pState.active = false;
          pState.pressed = false;
          pState.restX = 0;
          pState.restY = 0;
        }
        this.touchOrigin.parentEl.removeAttribute('data-fluid-active');
        this.touchOrigin.parentEl.removeAttribute('data-fluid-pressed');
      }
      this.touchOrigin.active = false;
      this.touchOrigin.pulseFired = false;
      this.touchOrigin.targetEl = null;
      this.touchOrigin.parentEl = null;
      this.scheduleFrame();
    };

    const onTouchStart = (e: TouchEvent) => {
      if (shouldSuspendFluidMotion() || e.touches.length !== 1) {
        if (e.touches.length > 1) {
          releaseTouchMotion();
        }
        return;
      }
      const t = e.touches[0];
      // Ochrona natywnego systemowego gestu Wstecz z krawędzi ekranu Android / iOS
      if (
        typeof window !== 'undefined' &&
        (t.clientX <= 16 || t.clientX >= window.innerWidth - 16)
      ) {
        return;
      }
      const match = classifyFluidSurface(e.target);
      if (!match) {
        releaseTouchMotion();
        return;
      }
      const scrollAxes = detectScrollableAxes(match.surface);
      const fireImmediatePulse =
        match.tier === 'control' || match.tier === 'icon' || match.tier === 'nested';
      this.touchOrigin = {
        x: t.clientX,
        y: t.clientY,
        lastX: t.clientX,
        lastY: t.clientY,
        active: true,
        scrollYielded: false,
        canScrollX: scrollAxes.canScrollX,
        canScrollY: scrollAxes.canScrollY,
        tier: match.tier,
        pulseFired: fireImmediatePulse,
        targetEl: match.surface,
        parentEl: match.parentCard,
      };
      const state = this.ensureState(match.surface, match.tier);
      state.inputMode = 'touch';
      state.active = true;
      state.pressed = true;
      state.restX = 0;
      state.restY = 0;
      match.surface.setAttribute('data-fluid-active', 'true');
      match.surface.setAttribute('data-fluid-pressed', 'true');
      const rect = match.surface.getBoundingClientRect();
      const { gxPct, gyPct } = computeNormalizedInteractionPoint(t.clientX, t.clientY, rect);
      const pressVec = computePressDisplacement({ gxPct, gyPct, tier: match.tier });
      state.targetX = pressVec.x;
      state.targetY = pressVec.y;
      this.writeGlowVariables(match.surface, state, gxPct, gyPct, 1);

      if (match.parentCard) {
        const parentTier: FluidSurfaceTier = match.parentCard.matches(SECTION_SELECTOR)
          ? 'section'
          : 'card';
        const pState = this.ensureState(match.parentCard, parentTier);
        pState.inputMode = 'touch';
        pState.active = true;
        pState.restX = 0;
        pState.restY = 0;
        match.parentCard.setAttribute('data-fluid-active', 'true');
        const pRect = match.parentCard.getBoundingClientRect();
        const pPt = computeNormalizedInteractionPoint(t.clientX, t.clientY, pRect);
        this.writeGlowVariables(match.parentCard, pState, pPt.gxPct, pPt.gyPct, 0.7);
      }

      if (fireImmediatePulse) {
        this.triggerPulse(match.surface, t.clientX, t.clientY);
      }
      this.scheduleFrame();
    };

    const onTouchMove = (e: TouchEvent) => {
      if (
        !this.touchOrigin.active ||
        this.touchOrigin.scrollYielded ||
        e.touches.length !== 1 ||
        shouldSuspendFluidMotion()
      ) {
        if (e.touches.length > 1) {
          releaseTouchMotion();
        }
        return;
      }
      const el = this.touchOrigin.targetEl;
      if (!el || !el.isConnected) {
        releaseTouchMotion();
        return;
      }
      const t = e.touches[0];
      const totalDx = t.clientX - this.touchOrigin.x;
      const totalDy = t.clientY - this.touchOrigin.y;
      const dx = t.clientX - this.touchOrigin.lastX;
      const dy = t.clientY - this.touchOrigin.lastY;
      this.touchOrigin.lastX = t.clientX;
      this.touchOrigin.lastY = t.clientY;

      const isSelectingText =
        typeof window !== 'undefined' &&
        Boolean(window.getSelection && !window.getSelection()?.isCollapsed);

      if (
        detectActiveTouchScrollGesture({
          totalDx,
          totalDy,
          canScrollX: this.touchOrigin.canScrollX,
          canScrollY: this.touchOrigin.canScrollY,
          isTextSelecting: isSelectingText,
        })
      ) {
        this.touchOrigin.scrollYielded = true;
        this.cancelElementPulse(el, true);
        releaseTouchMotion();
        return;
      }

      const state = this.states.get(el);
      if (!state) return;
      state.inputMode = 'touch';

      const childFactor = computeCoordinatedChildMultiplier(Boolean(this.touchOrigin.parentEl));
      const vec = computeContinuousTouchFollow({
        totalDx,
        totalDy,
        deltaX: dx,
        deltaY: dy,
        tier: state.tier,
        sensitivityMultiplier: childFactor,
      });
      state.targetX = vec.x;
      state.targetY = vec.y;

      const rect = el.getBoundingClientRect();
      const { gxPct, gyPct } = computeNormalizedInteractionPoint(t.clientX, t.clientY, rect);
      state.gxPct = gxPct;
      state.gyPct = gyPct;
      state.targetGlow = 1;

      if (this.touchOrigin.parentEl && this.touchOrigin.parentEl.isConnected) {
        const pState = this.states.get(this.touchOrigin.parentEl);
        if (pState) {
          pState.inputMode = 'touch';
          const transfer = FLUID_MOTION_TOKENS.tiers[pState.tier].nestedTransfer;
          const pVec = computeContinuousTouchFollow({
            totalDx,
            totalDy,
            deltaX: dx,
            deltaY: dy,
            tier: pState.tier,
            sensitivityMultiplier: transfer,
          });
          pState.targetX = pVec.x;
          pState.targetY = pVec.y;
          const pRect = this.touchOrigin.parentEl.getBoundingClientRect();
          const pPt = computeNormalizedInteractionPoint(t.clientX, t.clientY, pRect);
          pState.gxPct = pPt.gxPct;
          pState.gyPct = pPt.gyPct;
          pState.targetGlow = 0.7;
        }
      }

      this.scheduleFrame();
    };

    const onScrollDuringTouch = () => {
      if (this.touchOrigin.active) {
        this.touchOrigin.scrollYielded = true;
        if (this.touchOrigin.targetEl) {
          this.cancelElementPulse(this.touchOrigin.targetEl, true);
        }
        releaseTouchMotion();
      }
      if (this.activePulses.size > 0) {
        this.syncActivePulses();
      }
    };

    const onTouchEndOrCancel = (e: TouchEvent) => {
      if (
        e.type === 'touchend' &&
        this.touchOrigin.active &&
        !this.touchOrigin.scrollYielded &&
        !this.touchOrigin.pulseFired &&
        this.touchOrigin.targetEl &&
        !shouldSuspendFluidMotion()
      ) {
        const moveDist = Math.hypot(
          this.touchOrigin.lastX - this.touchOrigin.x,
          this.touchOrigin.lastY - this.touchOrigin.y
        );
        if (moveDist < 10) {
          this.triggerPulse(
            this.touchOrigin.targetEl,
            this.touchOrigin.lastX,
            this.touchOrigin.lastY
          );
        }
      }
      releaseTouchMotion();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if ((e.key !== 'Enter' && e.key !== ' ') || shouldSuspendFluidMotion()) return;
      const match = classifyFluidSurface(e.target);
      if (!match) return;
      this.triggerPulse(match.surface);
    };

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        this.resetAllMotionState();
      }
    };

    const onPageHide = () => {
      this.resetAllMotionState();
    };

    document.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });
    window.addEventListener('pointerup', onPointerUpOrCancel, { passive: true });
    window.addEventListener('pointercancel', onPointerUpOrCancel, { passive: true });
    document.addEventListener('mouseout', onPointerOutWindow, { passive: true });
    window.addEventListener('blur', onWindowBlur, { passive: true });
    document.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
    document.addEventListener('touchmove', onTouchMove, { passive: true });
    document.addEventListener('scroll', onScrollDuringTouch, { passive: true, capture: true });
    window.addEventListener('touchend', onTouchEndOrCancel, { passive: true });
    window.addEventListener('touchcancel', onTouchEndOrCancel, { passive: true });
    document.addEventListener('keydown', onKeyDown, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onVisibilityChange, { passive: true });
    window.addEventListener('pagehide', onPageHide, { passive: true });

    const cleanups: Array<() => void> = [
      () => document.removeEventListener('pointermove', onPointerMove),
      () => document.removeEventListener('pointerdown', onPointerDown, { capture: true }),
      () => window.removeEventListener('pointerup', onPointerUpOrCancel),
      () => window.removeEventListener('pointercancel', onPointerUpOrCancel),
      () => document.removeEventListener('mouseout', onPointerOutWindow),
      () => window.removeEventListener('blur', onWindowBlur),
      () => document.removeEventListener('touchstart', onTouchStart, { capture: true }),
      () => document.removeEventListener('touchmove', onTouchMove),
      () => document.removeEventListener('scroll', onScrollDuringTouch, { capture: true }),
      () => window.removeEventListener('touchend', onTouchEndOrCancel),
      () => window.removeEventListener('touchcancel', onTouchEndOrCancel),
      () => document.removeEventListener('keydown', onKeyDown, { capture: true }),
      () => document.removeEventListener('visibilitychange', onVisibilityChange),
      () => window.removeEventListener('pagehide', onPageHide),
    ];

    if (typeof MutationObserver === 'function' && document.documentElement) {
      const classObserver = new MutationObserver(() => {
        if (shouldSuspendFluidMotion()) {
          this.resetAllMotionState();
        }
      });
      classObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      });
      cleanups.push(() => classObserver.disconnect());
    }

    if (typeof window.matchMedia === 'function') {
      try {
        const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
        const onMotionPrefChange = (evt: MediaQueryListEvent) => {
          if (evt.matches) {
            this.resetAllMotionState();
          }
        };
        if (typeof mediaQuery.addEventListener === 'function') {
          mediaQuery.addEventListener('change', onMotionPrefChange);
          cleanups.push(() => mediaQuery.removeEventListener('change', onMotionPrefChange));
        } else if (typeof mediaQuery.addListener === 'function') {
          mediaQuery.addListener(onMotionPrefChange);
          cleanups.push(() => mediaQuery.removeListener(onMotionPrefChange));
        }
      } catch {
        // Ignore matchMedia subscription issues
      }
    }

    this.cleanupFns = cleanups;
  }

  private resetAllMotionState(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.states.forEach((_, el) => this.clearDomProperties(el));
    this.states.clear();
    this.clearAllPulses();
    this.activeHoverEl = null;
    this.activeParentEl = null;
    this.lastPointer.initialized = false;
    this.touchOrigin.active = false;
    this.touchOrigin.scrollYielded = false;
    this.touchOrigin.pulseFired = false;
    this.touchOrigin.targetEl = null;
    this.touchOrigin.parentEl = null;
  }

  public destroy(): void {
    if (!this.initialized) return;
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];
    this.resetAllMotionState();
    this.initialized = false;
  }

  private ensurePulseLayer(): HTMLElement | null {
    if (typeof document === 'undefined' || !document.body) return null;
    if (this.pulseLayerEl && this.pulseLayerEl.isConnected) {
      return this.pulseLayerEl;
    }
    const existing = document.getElementById('fm-pulse-layer');
    if (existing) {
      this.pulseLayerEl = existing;
      return existing;
    }
    const layer = document.createElement('div');
    layer.id = 'fm-pulse-layer';
    layer.className = 'fm-pulse-layer';
    layer.setAttribute('aria-hidden', 'true');
    layer.setAttribute('data-fluid-pulse-layer', 'true');
    document.body.appendChild(layer);
    this.pulseLayerEl = layer;
    return layer;
  }

  private cancelElementPulse(el: HTMLElement, smoothFade: boolean): void {
    const entry = this.activePulses.get(el);
    if (!entry) {
      el.removeAttribute('data-fluid-pulse');
      return;
    }
    if (entry.removeTimer !== null) {
      clearTimeout(entry.removeTimer);
      entry.removeTimer = null;
    }
    if (smoothFade && !entry.closing) {
      entry.closing = true;
      entry.waveEl.style.opacity = '0';
      el.removeAttribute('data-fluid-pulse');
      entry.removeTimer = setTimeout(() => {
        entry.waveEl.remove();
        if (this.activePulses.get(el) === entry) {
          this.activePulses.delete(el);
        }
      }, 150);
      return;
    }
    entry.waveEl.remove();
    el.removeAttribute('data-fluid-pulse');
    this.activePulses.delete(el);
  }

  private clearAllPulses(): void {
    for (const [el] of Array.from(this.activePulses.entries())) {
      this.cancelElementPulse(el, false);
    }
    if (this.pulseLayerEl) {
      this.pulseLayerEl.remove();
      this.pulseLayerEl = null;
    }
  }

  private syncActivePulses(): void {
    if (this.activePulses.size === 0) return;
    for (const [el, entry] of this.activePulses.entries()) {
      if (!el.isConnected) {
        if (!entry.closing) {
          this.cancelElementPulse(el, true);
        }
        continue;
      }
      const rect = el.getBoundingClientRect();
      entry.waveEl.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;
    }
  }

  /**
   * Ustawia współrzędne i uruchamia pojedynczy Expanding Light Pulse dopasowany do geometrii.
   */
  public triggerPulse(el: HTMLElement, clientX?: number, clientY?: number): void {
    if (!el || !el.isConnected || shouldSuspendFluidMotion()) {
      return;
    }
    if (isElementExcludedFromFluidMotion(el)) return;

    const rawRect = el.getBoundingClientRect();
    if (rawRect.width <= 0 || rawRect.height <= 0) return;
    if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
      if (rawRect.width > window.innerWidth * 0.94 && rawRect.height > window.innerHeight * 0.9) {
        return;
      }
    }

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = this.lastPulseAt.get(el) ?? 0;
    if (now - prev < FLUID_MOTION_TOKENS.lighting.pulseCooldownMs) return;
    this.lastPulseAt.set(el, now);

    const geo = resolvePulseGeometry(el, clientX, clientY);
    this.cancelElementPulse(el, false);

    el.style.setProperty('--fm-px', `${geo.originXPct}%`);
    el.style.setProperty('--fm-py', `${geo.originYPct}%`);
    el.setAttribute('data-fluid-pulse', String(Math.round(now)));

    const layer = this.ensurePulseLayer();
    if (layer && typeof document !== 'undefined') {
      const waveEl = document.createElement('div');
      waveEl.className = 'fm-pulse-wave';
      const tierAttr =
        geo.tier === 'section' ? 'section' : geo.tier === 'card' ? 'card' : 'control';
      waveEl.setAttribute('data-fluid-pulse-tier', tierAttr);
      waveEl.style.width = `${geo.width}px`;
      waveEl.style.height = `${geo.height}px`;
      waveEl.style.borderRadius = geo.borderRadius;
      waveEl.style.transform = `translate3d(${geo.left}px, ${geo.top}px, 0)`;

      const orbEl = document.createElement('span');
      orbEl.className = 'fm-pulse-orb';
      orbEl.style.left = `${geo.originXPct}%`;
      orbEl.style.top = `${geo.originYPct}%`;
      orbEl.style.width = `${geo.diameterPx}px`;
      orbEl.style.height = `${geo.diameterPx}px`;

      const rimEl = document.createElement('span');
      rimEl.className = 'fm-pulse-rim';

      waveEl.appendChild(orbEl);
      waveEl.appendChild(rimEl);
      layer.appendChild(waveEl);

      const pulseDuration = FLUID_MOTION_TOKENS.timings.pulseMs + 40;
      const removeTimer = setTimeout(() => {
        this.cancelElementPulse(el, false);
      }, pulseDuration);

      this.activePulses.set(el, {
        waveEl,
        removeTimer,
        closing: false,
      });
      this.scheduleFrame();
    }
  }

  private handleDesktopPointerMove(e: PointerEvent): void {
    if (!this.lastPointer.initialized || this.lastPointer.pointerId !== e.pointerId) {
      this.lastPointer = {
        x: e.clientX,
        y: e.clientY,
        initialized: true,
        pointerId: e.pointerId,
      };
      return;
    }

    const dx = e.clientX - this.lastPointer.x;
    const dy = e.clientY - this.lastPointer.y;
    this.lastPointer.x = e.clientX;
    this.lastPointer.y = e.clientY;

    const match = classifyFluidSurface(e.target);
    if (!match) {
      this.clearHover();
      return;
    }

    const isEnteringPrimary = this.activeHoverEl !== match.surface;

    if (
      this.activeHoverEl &&
      this.activeHoverEl !== match.surface &&
      this.activeHoverEl !== match.parentCard
    ) {
      this.deactivateElement(this.activeHoverEl);
    }
    if (
      this.activeParentEl &&
      this.activeParentEl !== match.parentCard &&
      this.activeParentEl !== match.surface
    ) {
      this.deactivateElement(this.activeParentEl);
    }

    this.activeHoverEl = match.surface;
    this.activeParentEl = match.parentCard;

    const primaryState = this.ensureState(match.surface, match.tier);
    primaryState.active = true;
    match.surface.setAttribute('data-fluid-active', 'true');

    const rect = match.surface.getBoundingClientRect();
    const { gxPct, gyPct } = computeNormalizedInteractionPoint(e.clientX, e.clientY, rect);
    primaryState.gxPct = gxPct;
    primaryState.gyPct = gyPct;
    primaryState.targetGlow = 1;

    const parentTier: FluidSurfaceTier | null = match.parentCard
      ? match.parentCard.getAttribute('data-fluid-tier') === 'section' ||
        (match.parentCard.getAttribute('data-fluid-tier') !== 'card' &&
          match.parentCard.matches(SECTION_SELECTOR))
        ? 'section'
        : 'card'
      : null;

    // Łagodne wyciszenie wejścia na nowy element + utrzymanie subtelnego buforowego odchylenia przy hover
    const childFactor = computeCoordinatedChildMultiplier(Boolean(match.parentCard), parentTier);
    const entryFactor = (isEnteringPrimary ? 0.55 : 1) * childFactor;
    const primaryVec = computeDirectionalResponse({
      deltaX: dx,
      deltaY: dy,
      inputMode: 'desktop',
      tier: match.tier,
      sensitivityMultiplier: entryFactor,
    });
    const maxP = FLUID_MOTION_TOKENS.tiers[match.tier].maxDisplacementPx * childFactor;
    const posWeight = FLUID_MOTION_TOKENS.smoothing.positionRepulsionWeight;
    const posBiasX = -((gxPct - 50) / 50) * maxP * posWeight;
    const posBiasY = -((gyPct - 50) / 50) * maxP * posWeight;
    primaryState.restX = clampFluid(-((gxPct - 50) / 50) * maxP * 0.36, -maxP * 0.45, maxP * 0.45);
    primaryState.restY = clampFluid(-((gyPct - 50) / 50) * maxP * 0.36, -maxP * 0.45, maxP * 0.45);
    primaryState.targetX = clampFluid(
      primaryState.targetX * 0.62 + primaryVec.x + posBiasX * 0.28,
      -maxP,
      maxP
    );
    primaryState.targetY = clampFluid(
      primaryState.targetY * 0.62 + primaryVec.y + posBiasY * 0.28,
      -maxP,
      maxP
    );

    // Koordynacja nadrzędnej karty lub sekcji przy najechaniu na zagnieżdżoną kontrolkę
    if (match.parentCard && parentTier) {
      const parentState = this.ensureState(match.parentCard, parentTier);
      parentState.active = true;
      match.parentCard.setAttribute('data-fluid-active', 'true');
      const transfer = FLUID_MOTION_TOKENS.tiers[parentTier].nestedTransfer * (isEnteringPrimary ? 0.75 : 1);
      const parentVec = computeDirectionalResponse({
        deltaX: dx,
        deltaY: dy,
        inputMode: 'desktop',
        tier: parentTier,
        sensitivityMultiplier: transfer,
      });
      const maxParent = FLUID_MOTION_TOKENS.tiers[parentTier].maxDisplacementPx * FLUID_MOTION_TOKENS.tiers[parentTier].nestedTransfer;
      const pRect = match.parentCard.getBoundingClientRect();
      const pPt = computeNormalizedInteractionPoint(e.clientX, e.clientY, pRect);
      const pPosBiasX = -((pPt.gxPct - 50) / 50) * maxParent * posWeight;
      const pPosBiasY = -((pPt.gyPct - 50) / 50) * maxParent * posWeight;
      parentState.restX = clampFluid(-((pPt.gxPct - 50) / 50) * maxParent * 0.32, -maxParent * 0.45, maxParent * 0.45);
      parentState.restY = clampFluid(-((pPt.gyPct - 50) / 50) * maxParent * 0.32, -maxParent * 0.45, maxParent * 0.45);
      parentState.targetX = clampFluid(
        parentState.targetX * 0.62 + parentVec.x + pPosBiasX * 0.24,
        -maxParent,
        maxParent
      );
      parentState.targetY = clampFluid(
        parentState.targetY * 0.62 + parentVec.y + pPosBiasY * 0.24,
        -maxParent,
        maxParent
      );
      parentState.gxPct = pPt.gxPct;
      parentState.gyPct = pPt.gyPct;
      parentState.targetGlow = 0.7;
    }

    this.scheduleFrame();
  }

  private clearHover(): void {
    if (this.activeHoverEl) {
      this.deactivateElement(this.activeHoverEl);
      this.activeHoverEl = null;
    }
    if (this.activeParentEl) {
      this.deactivateElement(this.activeParentEl);
      this.activeParentEl = null;
    }
  }

  private deactivateElement(el: HTMLElement): void {
    const state = this.states.get(el);
    if (state) {
      state.active = false;
      state.restX = 0;
      state.restY = 0;
      this.scheduleFrame();
    }
    el.removeAttribute('data-fluid-active');
  }

  private ensureState(el: HTMLElement, tier: FluidSurfaceTier): FluidSurfaceState {
    let existing = this.states.get(el);
    if (!existing) {
      if (this.states.size >= MAX_TRACKED_SURFACES) {
        for (const [node, st] of this.states.entries()) {
          if (
            !node.isConnected ||
            (!st.active &&
              !st.pressed &&
              st.glow < 0.01 &&
              node !== this.activeHoverEl &&
              node !== this.activeParentEl)
          ) {
            this.clearDomProperties(node);
            this.states.delete(node);
          }
        }
      }
      if (this.states.size >= MAX_TRACKED_SURFACES) {
        for (const [node] of this.states.entries()) {
          if (node !== this.activeHoverEl && node !== this.activeParentEl) {
            this.clearDomProperties(node);
            this.states.delete(node);
            if (this.states.size < MAX_TRACKED_SURFACES) break;
          }
        }
      }
      existing = {
        currentX: 0,
        currentY: 0,
        targetX: 0,
        targetY: 0,
        gxPct: 50,
        gyPct: 50,
        glow: 0,
        targetGlow: 0,
        active: false,
        pressed: false,
        tier,
      };
      this.states.set(el, existing);
    } else {
      existing.tier = tier;
    }
    return existing;
  }

  private applySurfaceLightVariables(
    el: HTMLElement,
    gxPct: number,
    gyPct: number,
    glow: number
  ): void {
    const { lx, ly } = computeSpecularRimOffset(gxPct, gyPct);
    el.style.setProperty('--fm-gx', `${gxPct}%`);
    el.style.setProperty('--fm-gy', `${gyPct}%`);
    el.style.setProperty('--fm-lx', `${lx}px`);
    el.style.setProperty('--fm-ly', `${ly}px`);
    el.style.setProperty('--fm-icon-lx', `${lx}px`);
    el.style.setProperty('--fm-icon-ly', `${ly}px`);
    el.style.setProperty('--fm-glow', String(Math.round(glow * 1000) / 1000));
  }

  private writeGlowVariables(
    el: HTMLElement,
    state: FluidSurfaceState,
    gxPct: number,
    gyPct: number,
    glow: number
  ): void {
    state.gxPct = gxPct;
    state.gyPct = gyPct;
    state.targetGlow = glow;
    this.applySurfaceLightVariables(el, gxPct, gyPct, state.glow);
  }

  private clearDomProperties(el: HTMLElement): void {
    el.style.removeProperty('--fm-tx');
    el.style.removeProperty('--fm-ty');
    el.style.removeProperty('--fm-gx');
    el.style.removeProperty('--fm-gy');
    el.style.removeProperty('--fm-lx');
    el.style.removeProperty('--fm-ly');
    el.style.removeProperty('--fm-icon-lx');
    el.style.removeProperty('--fm-icon-ly');
    el.style.removeProperty('--fm-glow');
    el.removeAttribute('data-fluid-active');
    el.removeAttribute('data-fluid-pressed');
    if (!this.activePulses.has(el)) {
      el.style.removeProperty('--fm-px');
      el.style.removeProperty('--fm-py');
      el.removeAttribute('data-fluid-pulse');
    }
  }

  private scheduleFrame(): void {
    if (this.rafId !== null || typeof requestAnimationFrame !== 'function') return;
    this.lastFrameTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    this.rafId = null;
    const dt = now - (this.lastFrameTime || now);
    this.lastFrameTime = now;

    if ((this.states.size === 0 && this.activePulses.size === 0) || shouldSuspendFluidMotion()) {
      this.resetAllMotionState();
      return;
    }

    let needsMoreFrames = false;

    for (const [el, state] of this.states.entries()) {
      if (!el.isConnected) {
        this.states.delete(el);
        continue;
      }

      const { settled, removeState } = stepFluidVectorState(state, dt);
      if (removeState) {
        this.clearDomProperties(el);
        this.states.delete(el);
        continue;
      }

      if (!settled) {
        needsMoreFrames = true;
      }

      const tx = settled
        ? snapSettledOffsetForDpr(state.currentX)
        : quantizeFluidOffset(state.currentX);
      const ty = settled
        ? snapSettledOffsetForDpr(state.currentY)
        : quantizeFluidOffset(state.currentY);
      el.style.setProperty('--fm-tx', `${tx}px`);
      el.style.setProperty('--fm-ty', `${ty}px`);
      this.applySurfaceLightVariables(el, state.gxPct, state.gyPct, state.glow);
    }

    this.syncActivePulses();

    if ((needsMoreFrames && this.states.size > 0) || this.activePulses.size > 0) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };
}

export const fluidMotionEngine = new FluidMotionController();

export function initFluidMotionEngine(): () => void {
  fluidMotionEngine.init();
  return () => fluidMotionEngine.destroy();
}

export function destroyFluidMotionEngine(): void {
  fluidMotionEngine.destroy();
}

export function triggerFluidPulse(el: HTMLElement, clientX?: number, clientY?: number): void {
  fluidMotionEngine.triggerPulse(el, clientX, clientY);
}
