import type { ActiveTab } from '../types/index.ts';

export const NAV_MARKER = 'kerykio_nav_v1' as const;
const SCROLL_STORAGE_KEY = 'kerykio_nav_scroll_v1';
const MAX_STORED_SCROLL_ENTRIES = 120;

export const VALID_NAV_TABS: readonly ActiveTab[] = [
  'chat',
  'tutor',
  'tutor_history',
  'learning',
  'help',
  'support',
  'profile',
  'settings',
  'history'
];

export type NavNestedState = Record<string, unknown>;

export interface NavigationRouteSnapshot {
  appMarker: typeof NAV_MARKER;
  entryId: string;
  tab: ActiveTab;
  subRoute: string | null;
  conversationId: string | null;
  overlay: string | null;
  nestedState: NavNestedState | null;
  hasAppParent: boolean;
  timestamp: number;
  // Zgodność wsteczna z istniejącymi polami w history.state (np. w starszych fragmentach UI/testów)
  subSection?: string | null;
  modal?: string | null;
}

export interface ParsedHashRoute {
  tab: ActiveTab;
  subRoute: string | null;
  valid: boolean;
}

export interface NavigationHistoryAdapter {
  getState: () => any;
  getHash: () => string;
  getSearch: () => string;
  getPathname: () => string;
  pushState: (state: NavigationRouteSnapshot, url: string) => void;
  replaceState: (state: NavigationRouteSnapshot, url: string) => void;
  back: () => void;
  forward: () => void;
}

function stableSerialize(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map(stableSerialize).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerialize(obj[k])}`).join(',')}}`;
}

export function normalizeSubRoute(subRoute?: string | null): string | null {
  if (typeof subRoute !== 'string') return null;
  const cleaned = subRoute
    .trim()
    .replace(/^#+/, '')
    .replace(/^\/+|\/+$/g, '');
  return cleaned.length > 0 ? cleaned : null;
}

export function sanitizeNestedState(state?: NavNestedState | null): NavNestedState | null {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  const result: NavNestedState = {};
  for (const [key, val] of Object.entries(state)) {
    if (val !== undefined) {
      result[key] = val;
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

export function isSpecialShareUrl(searchRaw?: string, hashRaw?: string): boolean {
  const s = String(searchRaw || '');
  const h = String(hashRaw || '');
  return (
    h.includes('shared-chat=') ||
    h.includes('shareId=') ||
    s.includes('shared-chat=') ||
    s.includes('shareId=') ||
    s.includes('shared-help=') ||
    s.includes('helpShare=') ||
    s.includes('guideShare=') ||
    h.includes('shared-help=') ||
    h.includes('help?share=') ||
    s.includes('supportShare=') ||
    s.includes('shared-support=') ||
    h.includes('shared-support=') ||
    h.includes('support?share=') ||
    s.includes('pair=') ||
    h.includes('pair=')
  );
}

export function parseNavigationHash(rawHash?: string | null): ParsedHashRoute {
  const cleaned = String(rawHash || '').replace(/^#/, '').trim();
  if (!cleaned) {
    return { tab: 'chat', subRoute: null, valid: false };
  }
  const withoutLeadingSlash = cleaned.replace(/^\/+/, '');
  const slashIdx = withoutLeadingSlash.indexOf('/');
  const rawTab = (slashIdx === -1 ? withoutLeadingSlash : withoutLeadingSlash.slice(0, slashIdx)).trim() as ActiveTab;
  const rawSub = slashIdx === -1 ? null : withoutLeadingSlash.slice(slashIdx + 1);
  if (!VALID_NAV_TABS.includes(rawTab)) {
    return { tab: 'chat', subRoute: null, valid: false };
  }
  return {
    tab: rawTab,
    subRoute: normalizeSubRoute(rawSub),
    valid: true
  };
}

export function buildNavigationHash(snapshot: Pick<NavigationRouteSnapshot, 'tab' | 'subRoute'>): string {
  const tab = VALID_NAV_TABS.includes(snapshot.tab) ? snapshot.tab : 'chat';
  const sub = normalizeSubRoute(snapshot.subRoute);
  return sub ? `#${tab}/${sub}` : `#${tab}`;
}

export function snapshotsEquivalent(
  a: Pick<NavigationRouteSnapshot, 'tab' | 'subRoute' | 'conversationId' | 'overlay' | 'nestedState'> | null | undefined,
  b: Pick<NavigationRouteSnapshot, 'tab' | 'subRoute' | 'conversationId' | 'overlay' | 'nestedState'> | null | undefined
): boolean {
  if (!a || !b) return false;
  return (
    a.tab === b.tab &&
    normalizeSubRoute(a.subRoute) === normalizeSubRoute(b.subRoute) &&
    (a.conversationId ?? null) === (b.conversationId ?? null) &&
    (a.overlay ?? null) === (b.overlay ?? null) &&
    stableSerialize(sanitizeNestedState(a.nestedState)) === stableSerialize(sanitizeNestedState(b.nestedState))
  );
}

export function createBrowserHistoryAdapter(): NavigationHistoryAdapter {
  return {
    getState: () => (typeof window !== 'undefined' ? window.history.state : null),
    getHash: () => (typeof window !== 'undefined' ? window.location.hash : ''),
    getSearch: () => (typeof window !== 'undefined' ? window.location.search : ''),
    getPathname: () => (typeof window !== 'undefined' ? window.location.pathname : '/'),
    pushState: (state, url) => {
      if (typeof window !== 'undefined') {
        window.history.pushState(state, '', url);
      }
    },
    replaceState: (state, url) => {
      if (typeof window !== 'undefined') {
        window.history.replaceState(state, '', url);
      }
    },
    back: () => {
      if (typeof window !== 'undefined') {
        window.history.back();
      }
    },
    forward: () => {
      if (typeof window !== 'undefined') {
        window.history.forward();
      }
    }
  };
}

export type NavigationListener = (
  snapshot: NavigationRouteSnapshot,
  meta: { source: 'init' | 'push' | 'replace' | 'popstate' | 'hashchange' }
) => void;

export class NavigationHistoryCoordinator {
  private readonly adapter: NavigationHistoryAdapter;
  private readonly listeners = new Set<NavigationListener>();
  private readonly scrollPositions = new Map<string, number>();
  private current: NavigationRouteSnapshot;
  private seq = 0;
  private applyingExternalNav = false;
  private initialized = false;
  private notifyDepth = 0;
  private lastNavSource: 'init' | 'push' | 'replace' | 'popstate' | 'hashchange' = 'init';

  constructor(adapter: NavigationHistoryAdapter = createBrowserHistoryAdapter()) {
    this.adapter = adapter;
    this.hydrateScrollPositions();
    this.current = this.buildSnapshot({
      tab: 'chat',
      subRoute: null,
      conversationId: null,
      overlay: null,
      nestedState: null,
      hasAppParent: false
    });
  }

  private hydrateScrollPositions(): void {
    try {
      if (typeof window === 'undefined' || !window.sessionStorage) return;
      const raw = window.sessionStorage.getItem(SCROLL_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      for (const item of parsed.slice(-MAX_STORED_SCROLL_ENTRIES)) {
        if (
          Array.isArray(item) &&
          typeof item[0] === 'string' &&
          item[0] &&
          typeof item[1] === 'number' &&
          Number.isFinite(item[1]) &&
          item[1] >= 0
        ) {
          this.scrollPositions.set(item[0], Math.round(item[1]));
        }
      }
    } catch {
      // sessionStorage niedostępny (np. Node SSR / tryb prywatny)
    }
  }

  private persistScrollPositions(): void {
    try {
      if (typeof window === 'undefined' || !window.sessionStorage) return;
      const entries = Array.from(this.scrollPositions.entries()).slice(-MAX_STORED_SCROLL_ENTRIES);
      window.sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // ignoruj błędy zapisu sessionStorage
    }
  }

  private nextEntryId(): string {
    this.seq += 1;
    return `nav_${this.seq}_${Date.now().toString(36)}`;
  }

  private buildSnapshot(
    input: Partial<NavigationRouteSnapshot> & { tab: ActiveTab; entryId?: string }
  ): NavigationRouteSnapshot {
    const tab = VALID_NAV_TABS.includes(input.tab) ? input.tab : 'chat';
    const subRoute = normalizeSubRoute(input.subRoute);
    const overlay = input.overlay ? String(input.overlay) : null;
    const nestedState = sanitizeNestedState(input.nestedState);
    const derivedSubSection =
      typeof nestedState?.subSection === 'string'
        ? nestedState.subSection
        : tab === 'learning' && subRoute
        ? subRoute.split('/')[0]
        : null;

    return {
      appMarker: NAV_MARKER,
      entryId: input.entryId || this.nextEntryId(),
      tab,
      subRoute,
      conversationId: input.conversationId ?? null,
      overlay,
      nestedState,
      hasAppParent: Boolean(input.hasAppParent),
      timestamp: typeof input.timestamp === 'number' ? input.timestamp : Date.now(),
      ...(derivedSubSection ? { subSection: derivedSubSection } : {}),
      modal: overlay
    };
  }

  private coerceExternalState(rawState: any, fallbackHash: string): NavigationRouteSnapshot {
    const parsedHash = parseNavigationHash(fallbackHash);
    if (rawState && typeof rawState === 'object') {
      const candidateTab = VALID_NAV_TABS.includes(rawState.tab) ? (rawState.tab as ActiveTab) : parsedHash.tab;
      const candidateSubRoute =
        normalizeSubRoute(rawState.subRoute) ??
        (typeof rawState.subSection === 'string' && candidateTab === 'learning' ? normalizeSubRoute(rawState.subSection) : null) ??
        (candidateTab === parsedHash.tab ? parsedHash.subRoute : null);
      const candidateOverlay =
        typeof rawState.overlay === 'string' && rawState.overlay
          ? rawState.overlay
          : typeof rawState.modal === 'string' && rawState.modal
          ? rawState.modal
          : null;

      return this.buildSnapshot({
        entryId: typeof rawState.entryId === 'string' && rawState.entryId ? rawState.entryId : undefined,
        tab: candidateTab,
        subRoute: candidateSubRoute,
        conversationId: rawState.conversationId !== undefined ? rawState.conversationId : null,
        overlay: candidateOverlay,
        nestedState: sanitizeNestedState(rawState.nestedState),
        hasAppParent: Boolean(rawState.hasAppParent),
        timestamp: rawState.timestamp
      });
    }

    return this.buildSnapshot({
      tab: parsedHash.valid ? parsedHash.tab : 'chat',
      subRoute: parsedHash.valid ? parsedHash.subRoute : null,
      conversationId: null,
      overlay: null,
      nestedState: null,
      hasAppParent: false
    });
  }

  private notify(source: 'init' | 'push' | 'replace' | 'popstate' | 'hashchange'): void {
    this.lastNavSource = source;
    if (this.notifyDepth >= 8) {
      console.warn('[NavigationHistory] Przerwano rekurencyjną pętlę powiadomień nawigacji:', source);
      return;
    }
    this.notifyDepth += 1;
    try {
      for (const listener of this.listeners) {
        try {
          listener(this.current, { source });
        } catch (err) {
          console.error('[NavigationHistory] Listener error:', err);
        }
      }
    } finally {
      this.notifyDepth -= 1;
    }
  }

  public isInitialized(): boolean {
    return this.initialized;
  }

  /**
   * Zwraca aktualny snapshot historii lub — przed pierwszym wywołaniem `initFromLocation` —
   * bezinwazyjnie odczytuje stan z `history.state` / `location.hash`, aby zagnieżdżone widoki
   * nie migotały stanem domyślnym podczas bezpośredniego wejścia lub odświeżenia strony.
   */
  public peekCurrentOrLocationSnapshot(fallbackTab: ActiveTab = 'chat'): NavigationRouteSnapshot {
    if (this.initialized) {
      return this.current;
    }
    const rawHash = this.adapter.getHash();
    const existingState = this.adapter.getState();
    const parsedHash = parseNavigationHash(rawHash);
    if (existingState && existingState.appMarker === NAV_MARKER) {
      return this.coerceExternalState(existingState, rawHash);
    }
    if (parsedHash.valid) {
      return this.buildSnapshot({
        tab: parsedHash.tab,
        subRoute: parsedHash.subRoute,
        conversationId: null,
        overlay: null,
        nestedState: null,
        hasAppParent: false
      });
    }
    return this.buildSnapshot({
      tab: VALID_NAV_TABS.includes(fallbackTab) ? fallbackTab : 'chat',
      subRoute: null,
      conversationId: null,
      overlay: null,
      nestedState: null,
      hasAppParent: false
    });
  }

  public getLastNavSource(): 'init' | 'push' | 'replace' | 'popstate' | 'hashchange' {
    return this.lastNavSource;
  }

  public saveScrollPosition(entryId: string | null | undefined, scrollTop: number): void {
    if (!entryId || !Number.isFinite(scrollTop)) return;
    const clamped = Math.max(0, Math.round(scrollTop));
    if (this.scrollPositions.has(entryId)) {
      this.scrollPositions.delete(entryId);
    }
    this.scrollPositions.set(entryId, clamped);
    while (this.scrollPositions.size > MAX_STORED_SCROLL_ENTRIES) {
      const oldestKey = this.scrollPositions.keys().next().value;
      if (oldestKey === undefined) break;
      this.scrollPositions.delete(oldestKey);
    }
    this.persistScrollPositions();
  }

  public saveCurrentScrollPosition(scrollTop: number): void {
    this.saveScrollPosition(this.current.entryId, scrollTop);
  }

  public getScrollPosition(entryId: string | null | undefined): number | null {
    if (!entryId) return null;
    const val = this.scrollPositions.get(entryId);
    return typeof val === 'number' && Number.isFinite(val) ? val : null;
  }

  public clearScrollPositions(): void {
    this.scrollPositions.clear();
    this.persistScrollPositions();
  }

  public isApplyingExternalNavigation(): boolean {
    return this.applyingExternalNav;
  }

  public getCurrentSnapshot(): NavigationRouteSnapshot {
    return this.current;
  }

  public subscribe(listener: NavigationListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public initFromLocation(options: {
    fallbackTab: ActiveTab;
    conversationId?: string | null;
    initialOverlay?: string | null;
    preserveUrlIfSpecialShare?: boolean;
  }): NavigationRouteSnapshot {
    const rawHash = this.adapter.getHash();
    const rawSearch = this.adapter.getSearch();
    const existingState = this.adapter.getState();

    try {
      if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
        window.history.scrollRestoration = 'manual';
      }
    } catch {
      // ignoruj ograniczenia środowiska
    }

    if (options.preserveUrlIfSpecialShare !== false && isSpecialShareUrl(rawSearch, rawHash)) {
      const parsed = parseNavigationHash(rawHash);
      this.initialized = true;
      this.current = this.buildSnapshot({
        tab: parsed.valid ? parsed.tab : options.fallbackTab,
        subRoute: parsed.valid ? parsed.subRoute : null,
        conversationId: options.conversationId ?? null,
        overlay: options.initialOverlay ?? null,
        hasAppParent: Boolean(existingState?.hasAppParent)
      });
      this.notify('init');
      return this.current;
    }

    const parsedHash = parseNavigationHash(rawHash);
    const hasValidExisting = Boolean(existingState && existingState.appMarker === NAV_MARKER);

    const initialTab = hasValidExisting && VALID_NAV_TABS.includes(existingState.tab)
      ? (existingState.tab as ActiveTab)
      : parsedHash.valid
      ? parsedHash.tab
      : options.fallbackTab;

    const initialSubRoute = hasValidExisting
      ? normalizeSubRoute(existingState.subRoute)
      : parsedHash.valid
      ? parsedHash.subRoute
      : null;

    const initialConvId =
      hasValidExisting && existingState.conversationId !== undefined
        ? existingState.conversationId
        : options.conversationId ?? null;

    const initialOverlay =
      options.initialOverlay !== undefined
        ? options.initialOverlay
        : hasValidExisting
        ? existingState.overlay ?? existingState.modal ?? null
        : null;

    const initialNestedState = hasValidExisting ? sanitizeNestedState(existingState.nestedState) : null;

    this.current = this.buildSnapshot({
      entryId: hasValidExisting ? existingState.entryId : undefined,
      tab: initialTab,
      subRoute: initialSubRoute,
      conversationId: initialConvId,
      overlay: initialOverlay,
      nestedState: initialNestedState,
      hasAppParent: hasValidExisting ? Boolean(existingState.hasAppParent) : false
    });

    this.initialized = true;
    const targetHash = buildNavigationHash(this.current);
    this.adapter.replaceState(this.current, targetHash);
    this.notify('init');
    return this.current;
  }

  public pushView(
    patch: {
      tab?: ActiveTab;
      subRoute?: string | null;
      conversationId?: string | null;
      overlay?: string | null;
      nestedState?: NavNestedState | null;
    },
    options?: {
      force?: boolean;
      preserveHashSearchIfSpecial?: boolean;
    }
  ): NavigationRouteSnapshot {
    if (options?.preserveHashSearchIfSpecial && isSpecialShareUrl(this.adapter.getSearch(), this.adapter.getHash())) {
      return this.current;
    }

    const nextTab = patch.tab !== undefined ? patch.tab : this.current.tab;
    const isTabChanging = nextTab !== this.current.tab;

    const nextSnapshot = this.buildSnapshot({
      tab: nextTab,
      subRoute: patch.subRoute !== undefined ? patch.subRoute : isTabChanging ? null : this.current.subRoute,
      conversationId:
        patch.conversationId !== undefined ? patch.conversationId : this.current.conversationId,
      overlay: patch.overlay !== undefined ? patch.overlay : null,
      nestedState:
        patch.nestedState !== undefined ? patch.nestedState : isTabChanging ? null : this.current.nestedState,
      hasAppParent: true
    });

    const targetHash = buildNavigationHash(nextSnapshot);
    const currentHash = this.adapter.getHash();

    if (!options?.force && snapshotsEquivalent(this.current, nextSnapshot) && currentHash === targetHash) {
      return this.current;
    }

    this.current = nextSnapshot;
    this.adapter.pushState(nextSnapshot, targetHash);
    this.notify('push');
    return this.current;
  }

  public replaceView(patch: {
    tab?: ActiveTab;
    subRoute?: string | null;
    conversationId?: string | null;
    overlay?: string | null;
    nestedState?: NavNestedState | null;
  }): NavigationRouteSnapshot {
    const nextSnapshot = this.buildSnapshot({
      entryId: this.current.entryId,
      tab: patch.tab !== undefined ? patch.tab : this.current.tab,
      subRoute: patch.subRoute !== undefined ? patch.subRoute : this.current.subRoute,
      conversationId:
        patch.conversationId !== undefined ? patch.conversationId : this.current.conversationId,
      overlay: patch.overlay !== undefined ? patch.overlay : this.current.overlay,
      nestedState: patch.nestedState !== undefined ? patch.nestedState : this.current.nestedState,
      hasAppParent: this.current.hasAppParent
    });

    const targetHash = buildNavigationHash(nextSnapshot);
    const currentHash = this.adapter.getHash();
    if (snapshotsEquivalent(this.current, nextSnapshot) && currentHash === targetHash) {
      return this.current;
    }

    this.current = nextSnapshot;
    this.adapter.replaceState(nextSnapshot, targetHash);
    this.notify('replace');
    return this.current;
  }

  /**
   * Bezpieczna synchronizacja podtrasy aktywnego modułu: ignoruje wywołania w trakcie
   * odtwarzania `popstate`/`hashchange` oraz gdy aktywna zakładka nie należy do tego modułu.
   */
  public syncModuleRoute(
    moduleTab: ActiveTab,
    patch: {
      subRoute: string | null;
      nestedState?: NavNestedState | null;
      overlay?: string | null;
    },
    mode: 'push' | 'replace' = 'push'
  ): NavigationRouteSnapshot {
    if (!this.initialized || this.applyingExternalNav || this.current.tab !== moduleTab) {
      return this.current;
    }
    if (mode === 'replace') {
      return this.replaceView({
        tab: moduleTab,
        subRoute: patch.subRoute,
        nestedState: patch.nestedState !== undefined ? patch.nestedState : null,
        ...(patch.overlay !== undefined ? { overlay: patch.overlay } : {})
      });
    }
    return this.pushView({
      tab: moduleTab,
      subRoute: patch.subRoute,
      nestedState: patch.nestedState !== undefined ? patch.nestedState : null,
      overlay: patch.overlay !== undefined ? patch.overlay : this.current.overlay
    });
  }

  public openOverlay(overlayName: string): NavigationRouteSnapshot {
    if (!overlayName) return this.current;
    if (this.current.overlay === overlayName) {
      return this.current;
    }
    return this.pushView({
      tab: this.current.tab,
      subRoute: this.current.subRoute,
      conversationId: this.current.conversationId,
      overlay: overlayName,
      nestedState: this.current.nestedState
    });
  }

  /**
   * Zamyka warstwę nakładki (overlay) bez pozostawiania duplikatu wpisu w historii:
   * - Jeśli nakładka została otwarta przez pushState (`hasAppParent === true`), cofa o 1 krok (`history.back()`),
   *   dzięki czemu stos historii pozostaje spójny.
   * - Jeśli została otwarta na wejściu bez rodzica (`hasAppParent === false`), aktualizuje wpis przez `replaceView`.
   */
  public closeOverlay(
    overlayName?: string,
    onImmediateReplaceCleanup?: () => void
  ): boolean {
    if (overlayName && this.current.overlay !== overlayName) {
      onImmediateReplaceCleanup?.();
      return false;
    }
    if (this.current.overlay && this.current.hasAppParent) {
      this.adapter.back();
      return true;
    }
    if (this.current.overlay) {
      this.replaceView({ overlay: null });
    }
    onImmediateReplaceCleanup?.();
    return false;
  }

  public navigateBackOrFallback(fallback: () => void): void {
    if (this.current.hasAppParent) {
      this.adapter.back();
      return;
    }
    fallback();
  }

  public navigateForward(): void {
    this.adapter.forward();
  }

  public handlePopState(rawEventState: any): NavigationRouteSnapshot {
    this.initialized = true;
    this.applyingExternalNav = true;
    try {
      const next = this.coerceExternalState(rawEventState, this.adapter.getHash());
      this.current = next;
      // Upewnij się, że zewnętrzne wpisy hash bez state mają spójny stan przy powrocie/forward
      if (!rawEventState || rawEventState.appMarker !== NAV_MARKER) {
        const canonicalHash = buildNavigationHash(next);
        this.adapter.replaceState(next, canonicalHash);
      }
      this.notify('popstate');
      return this.current;
    } finally {
      this.applyingExternalNav = false;
    }
  }

  public handleHashChange(): NavigationRouteSnapshot | null {
    const rawHash = this.adapter.getHash();
    const rawSearch = this.adapter.getSearch();
    if (isSpecialShareUrl(rawSearch, rawHash)) {
      return null;
    }
    const parsed = parseNavigationHash(rawHash);
    const currentHash = buildNavigationHash(this.current);
    if (`#${rawHash.replace(/^#/, '')}` === currentHash) {
      return null;
    }
    this.initialized = true;
    this.applyingExternalNav = true;
    try {
      const next = this.buildSnapshot({
        tab: parsed.valid ? parsed.tab : 'chat',
        subRoute: parsed.valid ? parsed.subRoute : null,
        conversationId: this.current.conversationId,
        overlay: null,
        nestedState: null,
        hasAppParent: true
      });
      this.current = next;
      this.adapter.replaceState(next, buildNavigationHash(next));
      this.notify('hashchange');
      return this.current;
    } finally {
      this.applyingExternalNav = false;
    }
  }
}

export const navigationHistory = new NavigationHistoryCoordinator();
