/**
 * Kerykio Learn — Global Smooth Momentum & Inertia Scroll Engine
 * 
 * Zapewnia płynne, fizyczne przewijanie z dynamiczną inercją i łagodnym wyhamowaniem
 * ("płynnie spowalnia, płynie sobie") we wszystkich przewijalnych kontenerach aplikacji:
 * w menu bocznym, czacie, widokach głównych (Plan, Pomoc, Wsparcie, Ustawienia), modalach
 * oraz zagnieżdżonych listach.
 */

interface ActiveScrollState {
  targetY: number;
  currentY: number;
  targetX: number;
  currentX: number;
  rafId: number | null;
  lastTime: number;
  lastRollTime: number;
  consecutiveRolls: number;
  originalScrollBehavior: string;
}

const activeScrolls = new WeakMap<HTMLElement, ActiveScrollState>();
let isInitialized = false;

// Wydłużony, jedwabisty współczynnik wytłumienia LERP (0.055 daje długi, maślany ślizg ~900ms w stylu Lenis / Apple ProMotion)
const BASE_EASE = 0.055;
const NOTCH_ACCELERATION_WINDOW_MS = 320;
const MAX_ACCELERATION_MULTIPLIER = 1.95;
const GLIDE_DISTANCE_SCALE = 1.35;

/**
 * Sprawdza czy element może przewijać się w zadanym kierunku
 */
export function canElementScroll(
  el: HTMLElement,
  directionY: number,
  directionX: number
): boolean {
  if (!el || el === document.documentElement || el === document.body) {
    return false;
  }

  const style = window.getComputedStyle(el);
  const overflowY = style.overflowY;
  const overflowX = style.overflowX;

  const hasScrollableY =
    (overflowY === 'auto' || overflowY === 'scroll') &&
    el.scrollHeight > el.clientHeight + 1;

  const hasScrollableX =
    (overflowX === 'auto' || overflowX === 'scroll') &&
    el.scrollWidth > el.clientWidth + 1;

  if (hasScrollableY && directionY !== 0) {
    const isAtTop = el.scrollTop <= 0;
    const isAtBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    if ((directionY > 0 && !isAtBottom) || (directionY < 0 && !isAtTop)) {
      return true;
    }
  }

  if (hasScrollableX && directionX !== 0) {
    const isAtLeft = el.scrollLeft <= 0;
    const isAtRight = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
    if ((directionX > 0 && !isAtRight) || (directionX < 0 && !isAtLeft)) {
      return true;
    }
  }

  return false;
}

/**
 * Wyszukuje najbliższy kontener przewijalny pod kursorem myszy
 */
export function findScrollableContainer(
  target: EventTarget | null,
  deltaY: number,
  deltaX: number
): HTMLElement | null {
  let el = target as HTMLElement | null;

  while (el && el !== document.documentElement && el !== document.body) {
    if (canElementScroll(el, deltaY, deltaX)) {
      return el;
    }
    el = el.parentElement;
  }

  // Sprawdź czy sam dokument / scrollingElement jest przewijalny
  const root = (document.scrollingElement || document.documentElement) as HTMLElement;
  if (root && root.scrollHeight > root.clientHeight + 1 && deltaY !== 0) {
    const isAtTop = root.scrollTop <= 0;
    const isAtBottom = root.scrollTop + root.clientHeight >= root.scrollHeight - 1;
    if ((deltaY > 0 && !isAtBottom) || (deltaY < 0 && !isAtTop)) {
      return root;
    }
  }

  return null;
}

/**
 * Zatrzymuje aktywną animację inercji dla danego elementu i synchronizuje stan
 */
export function stopElementScroll(el: HTMLElement): void {
  const state = activeScrolls.get(el);
  if (state) {
    if (state.rafId !== null) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    state.targetY = el.scrollTop;
    state.currentY = el.scrollTop;
    state.targetX = el.scrollLeft;
    state.currentX = el.scrollLeft;
    state.consecutiveRolls = 0;
    if (state.originalScrollBehavior) {
      el.style.scrollBehavior = state.originalScrollBehavior;
    } else {
      el.style.removeProperty('scroll-behavior');
    }
  }
}

/**
 * Natychmiastowo synchronizuje punkt wyjściowy inercji z rzeczywistą pozycją scrolla elementu.
 * Zapobiega skakaniu ekranu ("pakowaniu się w górę") po programowym scrollu (np. przycisk Przewiń na dół).
 */
export function syncElementScroll(el: HTMLElement): void {
  const state = activeScrolls.get(el);
  if (state) {
    if (state.rafId !== null) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    state.targetY = el.scrollTop;
    state.currentY = el.scrollTop;
    state.targetX = el.scrollLeft;
    state.currentX = el.scrollLeft;
    state.consecutiveRolls = 0;
  }
}

/**
 * Zatrzymuje wszystkie aktywne animacje przewijania (np. przy kliknięciu lub dotknięciu ekranu)
 */
export function stopAllActiveScrolls(): void {
  // Ponieważ WeakMap nie jest iterowalna, nasłuchiwacze mousedown/touchstart
  // zatrzymują animację natychmiast przy interakcji użytkownika
}

/**
 * Normalizuje wielkość skoku kółka myszy w zależności od trybu deltaMode
 */
export function normalizeWheelDelta(e: WheelEvent, container: HTMLElement): { deltaY: number; deltaX: number } {
  let deltaY = e.deltaY;
  let deltaX = e.deltaX;

  // deltaMode: 0 = piksele, 1 = linie tekstu, 2 = strony
  if (e.deltaMode === 1) {
    deltaY *= 36;
    deltaX *= 36;
  } else if (e.deltaMode === 2) {
    deltaY *= container.clientHeight || 500;
    deltaX *= container.clientWidth || 500;
  }

  return { deltaY, deltaX };
}

/**
 * Główna funkcja obsługi zdarzenia kółka myszy z fizyką płynnego ślizgu (Momentum Glide)
 */
function handleWheel(e: WheelEvent): void {
  // Ignoruj powiększenie (Ctrl + kółko) i zdarzenia domyślnie obsłużone
  if (e.defaultPrevented || e.ctrlKey) {
    return;
  }

  // Uszanuj preferencję redukcji ruchu użytkownika
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
    return;
  }

  const tempDeltaY = e.deltaY;
  const tempDeltaX = e.deltaX;

  if (tempDeltaY === 0 && tempDeltaX === 0) {
    return;
  }

  const container = findScrollableContainer(e.target, tempDeltaY, tempDeltaX);
  if (!container) {
    return;
  }

  // Przejmij kontrolę nad przewijaniem dla tego kontenera
  e.preventDefault();

  const { deltaY, deltaX } = normalizeWheelDelta(e, container);

  let state = activeScrolls.get(container);
  const now = performance.now();

  if (!state) {
    state = {
      targetY: container.scrollTop,
      currentY: container.scrollTop,
      targetX: container.scrollLeft,
      currentX: container.scrollLeft,
      rafId: null,
      lastTime: now,
      lastRollTime: now,
      consecutiveRolls: 0,
      originalScrollBehavior: container.style.scrollBehavior || ''
    };
    activeScrolls.set(container, state);
  } else {
    // KRYTYCZNA SYNCHRONIZACJA: Jeśli pętla animacji nie działała lub kontener zmienił pozycję
    // (przycisk "Przewiń na dół", natywny scroll, przeciągnięcie paska myszą),
    // natychmiast wyrównujemy punkt początkowy z rzeczywistym stanem DOM.
    if (state.rafId === null || Math.abs(container.scrollTop - state.currentY) > 2) {
      state.currentY = container.scrollTop;
      state.targetY = container.scrollTop;
    }
    if (state.rafId === null || Math.abs(container.scrollLeft - state.currentX) > 2) {
      state.currentX = container.scrollLeft;
      state.targetX = container.scrollLeft;
    }
  }

  // Dynamiczne przyspieszenie przy szybkim obracaniu kółkiem myszy (dłuższy bufor i płynniejsza inercja)
  if (now - state.lastRollTime < NOTCH_ACCELERATION_WINDOW_MS) {
    state.consecutiveRolls = Math.min(state.consecutiveRolls + 1, 8);
  } else {
    state.consecutiveRolls = 0;
  }
  state.lastRollTime = now;

  const speedMultiplier = 1 + (state.consecutiveRolls * 0.12);
  const clampedMultiplier = Math.min(speedMultiplier, MAX_ACCELERATION_MULTIPLIER);
  const effectiveDeltaY = deltaY * GLIDE_DISTANCE_SCALE;
  const effectiveDeltaX = deltaX * GLIDE_DISTANCE_SCALE;

  // Natychmiastowe zerowanie pędu przy zmianie kierunku (brak gumowego opóźnienia)
  if (
    (effectiveDeltaY > 0 && state.targetY < state.currentY) ||
    (effectiveDeltaY < 0 && state.targetY > state.currentY)
  ) {
    state.targetY = state.currentY;
  }

  if (
    (effectiveDeltaX > 0 && state.targetX < state.currentX) ||
    (effectiveDeltaX < 0 && state.targetX > state.currentX)
  ) {
    state.targetX = state.currentX;
  }

  // Nowa pozycja docelowa z ograniczeniem do fizycznych granic kontenera
  const maxY = Math.max(0, container.scrollHeight - container.clientHeight);
  const maxX = Math.max(0, container.scrollWidth - container.clientWidth);

  state.targetY = Math.max(0, Math.min(maxY, state.targetY + (effectiveDeltaY * clampedMultiplier)));
  state.targetX = Math.max(0, Math.min(maxX, state.targetX + (effectiveDeltaX * clampedMultiplier)));

  // Wyłącz natywny scroll-behavior podczas animacji rAF, aby zapobiec kolizjom klatek
  container.style.scrollBehavior = 'auto';

  // Uruchom lub kontynuuj płynną pętlę animacji LERP
  if (state.rafId === null) {
    state.lastTime = performance.now();

    const animate = (currentTime: number) => {
      if (!state) return;

      const dt = Math.min(currentTime - state.lastTime, 64);
      state.lastTime = currentTime;

      // Niezależny od częstotliwości odświeżania (60Hz / 120Hz / 144Hz) współczynnik wygładzania
      const factor = 1 - Math.pow(1 - BASE_EASE, dt / 16.67);

      state.currentY += (state.targetY - state.currentY) * factor;
      state.currentX += (state.targetX - state.currentX) * factor;

      container.scrollTop = state.currentY;
      container.scrollLeft = state.currentX;

      const distY = Math.abs(state.targetY - state.currentY);
      const distX = Math.abs(state.targetX - state.currentX);

      // Warunek miękkiego zatrzymania po zakończeniu długiego, łagodnego wyhamowania
      if (distY < 0.15 && distX < 0.15) {
        container.scrollTop = state.targetY;
        container.scrollLeft = state.targetX;
        state.rafId = null;
        if (state.originalScrollBehavior) {
          container.style.scrollBehavior = state.originalScrollBehavior;
        } else {
          container.style.removeProperty('scroll-behavior');
        }
      } else {
        state.rafId = requestAnimationFrame(animate);
      }
    };

    state.rafId = requestAnimationFrame(animate);
  }
}

/**
 * Natychmiastowe zatrzymanie pędu gdy użytkownik ręcznie chwyta pasek lub dotyka ekranu
 */
function handleInteractionInterruption(e: Event): void {
  const target = e.target as HTMLElement | null;
  if (!target) return;

  let el: HTMLElement | null = target;
  while (el) {
    const state = activeScrolls.get(el);
    if (state && state.rafId !== null) {
      stopElementScroll(el);
    }
    el = el.parentElement;
  }
}

/**
 * Globalna inicjalizacja silnika płynnego przewijania Kerykio
 */
export function initSmoothMomentumScroll(): () => void {
  if (typeof window === 'undefined' || isInitialized) {
    return () => {};
  }

  isInitialized = true;

  // Rejestracja z passive: false dla możliwości przejęcia kółka myszy i sterowania pędem
  window.addEventListener('wheel', handleWheel, { passive: false });

  // Natychmiastowe zatrzymanie przy kliknięciu, dotknięciu lub przeciąganiu suwaka
  window.addEventListener('pointerdown', handleInteractionInterruption, { passive: true });
  window.addEventListener('touchstart', handleInteractionInterruption, { passive: true });

  return () => {
    window.removeEventListener('wheel', handleWheel);
    window.removeEventListener('pointerdown', handleInteractionInterruption);
    window.removeEventListener('touchstart', handleInteractionInterruption);
    isInitialized = false;
  };
}
