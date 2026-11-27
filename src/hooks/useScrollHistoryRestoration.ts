import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { ActiveTab } from '../types';
import { navigationHistory, type NavigationRouteSnapshot } from '../services/navigationHistory';

export interface ScrollHistoryRestorationOptions {
  /** Sygnatura renderowanego podwidoku w ramach danego kontenera (chroni przed nadpisaniem pozycji przy zmianie wysokości DOM). */
  routeKey: string;
  /** Czy przy przejściu forward (`push` bez nakładki) wyzerować pozycję scrolla na górę (domyślnie true). */
  resetOnPush?: boolean | ((snapshot: NavigationRouteSnapshot, prevSnapshot: NavigationRouteSnapshot | null) => boolean);
  /** Dodatkowa flaga gotowości treści przed odtworzeniem pozycji scrolla (domyślnie true). */
  isReady?: boolean;
  /** Callback wywoływany po przywróceniu zapisanej pozycji > 0 (np. synchronizacja przycisku powrotu na dół w Czacie). */
  onRestoredScroll?: (restoredTop: number) => void;
}

/**
 * Zapisuje i odtwarza dokładną pozycję przewijania kontenera powiązaną z konkretnym `entryId`
 * w `navigationHistory` podczas Browser Back, Forward i przełączania modułów.
 */
export function useScrollHistoryRestoration(
  containerRef: RefObject<HTMLElement | null>,
  moduleTab: ActiveTab,
  options: ScrollHistoryRestorationOptions
): void {
  const { routeKey, resetOnPush = true, isReady = true, onRestoredScroll } = options;

  const activeEntryIdRef = useRef<string>(navigationHistory.getCurrentSnapshot().entryId);
  const prevSnapshotRef = useRef<NavigationRouteSnapshot>(navigationHistory.getCurrentSnapshot());
  const lastCommittedRouteKeyRef = useRef<string>(routeKey);
  const isTransitioningLayoutRef = useRef<boolean>(false);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const pendingRestoreTopRef = useRef<number | null>(null);
  const rafRestoreIdRef = useRef<number | null>(null);
  const rafLockIdRef = useRef<number | null>(null);

  const resetOnPushRef = useRef(resetOnPush);
  const isReadyRef = useRef(isReady);
  const onRestoredRef = useRef(onRestoredScroll);

  useEffect(() => {
    resetOnPushRef.current = resetOnPush;
    isReadyRef.current = isReady;
    onRestoredRef.current = onRestoredScroll;
  }, [resetOnPush, isReady, onRestoredScroll]);

  const clearScheduledFrames = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (rafRestoreIdRef.current !== null) {
      window.cancelAnimationFrame(rafRestoreIdRef.current);
      rafRestoreIdRef.current = null;
    }
    if (rafLockIdRef.current !== null) {
      window.cancelAnimationFrame(rafLockIdRef.current);
      rafLockIdRef.current = null;
    }
  }, []);

  const applyScrollTop = useCallback(
    (targetTop: number, notifyRestored: boolean) => {
      const el = containerRef.current;
      if (!el || typeof window === 'undefined') return;

      clearScheduledFrames();
      isProgrammaticScrollRef.current = true;

      let attempts = 0;
      const step = () => {
        const node = containerRef.current;
        if (!node) {
          isProgrammaticScrollRef.current = false;
          return;
        }
        const maxReachable = Math.max(0, node.scrollHeight - node.clientHeight);
        const clampedTarget = targetTop === 0 ? 0 : Math.min(targetTop, maxReachable);
        if (Math.abs(node.scrollTop - clampedTarget) > 1) {
          node.scrollTop = clampedTarget;
        }
        attempts += 1;

        if (targetTop > maxReachable && attempts < 4) {
          rafRestoreIdRef.current = window.requestAnimationFrame(step);
          return;
        }

        if (notifyRestored && node.scrollTop > 0) {
          onRestoredRef.current?.(node.scrollTop);
        }

        rafLockIdRef.current = window.requestAnimationFrame(() => {
          isProgrammaticScrollRef.current = false;
        });
      };

      rafRestoreIdRef.current = window.requestAnimationFrame(step);
    },
    [containerRef, clearScheduledFrames]
  );

  // Wykryj zmianę renderowanego podwidoku przed paintem, zanim asynchroniczny event scrolla przytnie wysokość DOM
  useLayoutEffect(() => {
    if (lastCommittedRouteKeyRef.current !== routeKey) {
      lastCommittedRouteKeyRef.current = routeKey;
      isTransitioningLayoutRef.current = true;
      if (typeof window !== 'undefined') {
        const frameId = window.requestAnimationFrame(() => {
          isTransitioningLayoutRef.current = false;
        });
        return () => window.cancelAnimationFrame(frameId);
      }
    }
  }, [routeKey]);

  // Nasłuchuj realnego scrolla użytkownika i zapisuj go dla bieżącego entryId
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleScroll = () => {
      if (
        isProgrammaticScrollRef.current ||
        isTransitioningLayoutRef.current ||
        navigationHistory.isApplyingExternalNavigation()
      ) {
        return;
      }
      const snap = navigationHistory.getCurrentSnapshot();
      if (snap.tab !== moduleTab) return;
      activeEntryIdRef.current = snap.entryId;
      navigationHistory.saveScrollPosition(snap.entryId, el.scrollTop);
    };

    el.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', handleScroll);
    };
  }, [containerRef, moduleTab, isReady]);

  // Przywróć zapisany scroll przy montowaniu widoku po powrocie (`popstate` / `init`) lub zmianie `isReady`
  useEffect(() => {
    const snap = navigationHistory.getCurrentSnapshot();
    if (snap.tab !== moduleTab) return;

    const source = navigationHistory.getLastNavSource();
    activeEntryIdRef.current = snap.entryId;
    prevSnapshotRef.current = snap;

    const candidateTop =
      pendingRestoreTopRef.current !== null
        ? pendingRestoreTopRef.current
        : source === 'popstate' || source === 'init' || source === 'hashchange'
        ? navigationHistory.getScrollPosition(snap.entryId)
        : null;

    if (candidateTop !== null && isReady) {
      pendingRestoreTopRef.current = null;
      applyScrollTop(candidateTop, candidateTop > 0);
    }
  }, [moduleTab, isReady, applyScrollTop]);

  // Śledź przejścia historii wewnątrz zamontowanego modułu
  useEffect(() => {
    const unsub = navigationHistory.subscribe((snap, meta) => {
      const prevSnap = prevSnapshotRef.current;
      prevSnapshotRef.current = snap;
      isTransitioningLayoutRef.current = false;

      if (snap.tab !== moduleTab) {
        pendingRestoreTopRef.current = null;
        return;
      }

      if (meta.source === 'replace') {
        activeEntryIdRef.current = snap.entryId;
        return;
      }

      if (meta.source === 'push') {
        activeEntryIdRef.current = snap.entryId;
        pendingRestoreTopRef.current = null;
        if (snap.overlay !== null) {
          // Otwarcie nakładki nie resetuje scrolla widoku pod spodem
          return;
        }
        const resetCfg = resetOnPushRef.current;
        const shouldReset = typeof resetCfg === 'function' ? resetCfg(snap, prevSnap) : resetCfg;
        if (shouldReset) {
          navigationHistory.saveScrollPosition(snap.entryId, 0);
          if (isReadyRef.current) {
            applyScrollTop(0, false);
          }
        }
        return;
      }

      if (meta.source === 'popstate' || meta.source === 'hashchange' || meta.source === 'init') {
        activeEntryIdRef.current = snap.entryId;
        const savedTop = navigationHistory.getScrollPosition(snap.entryId);
        if (savedTop !== null) {
          pendingRestoreTopRef.current = savedTop;
          const el = containerRef.current;
          if (isReadyRef.current && el && Math.abs(el.scrollTop - savedTop) > 2) {
            pendingRestoreTopRef.current = null;
            applyScrollTop(savedTop, savedTop > 0);
          }
        }
      }
    });

    return () => {
      unsub();
      clearScheduledFrames();
    };
  }, [containerRef, moduleTab, applyScrollTop, clearScheduledFrames]);
}
