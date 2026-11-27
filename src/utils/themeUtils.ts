import { ThemeMode } from '../types';

/**
 * Płynne, bezszwowe przełączanie motywu (Dark / Light) z natywnym wsparciem View Transitions API.
 * Zapobiega tearingowi GPU, kwadratom kafelkowym i zacinaniu na smartfonach,
 * dając aksamitne, natywne przejście (hardware-accelerated crossfade).
 */
export const applyThemeWithTransitionFreeze = (theme: ThemeMode) => {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  // Wyłączamy przejścia CSS na wszystkich elementach na czas zmiany motywu,
  // zapobiegając przeliczaniu 5000 filtrów i gradientów na smartfonach (zero lagu, zero migotania/pstrykania)
  root.classList.add('theme-switching');

  const applyResolvedTheme = (isLight: boolean) => {
    if (isLight) {
      root.classList.add('theme-light');
      root.classList.remove('dark');
      root.setAttribute('data-boot-theme', 'light');
    } else {
      root.classList.remove('theme-light');
      root.classList.add('dark');
      root.removeAttribute('data-boot-theme');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isLight ? '#eef3fb' : '#090d16');
    }
  };

  const performThemeSwitch = () => {
    // Atomowa zamiana klas — bez równoczesnej obecności klas 'dark' i 'theme-light'
    if (theme === 'light') {
      applyResolvedTheme(true);
    } else if (theme === 'dark') {
      applyResolvedTheme(false);
    } else {
      const isSystemLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
      applyResolvedTheme(Boolean(isSystemLight));
    }
  };

  // Jeśli przeglądarka wspiera View Transitions API (Chrome Android, Safari 18+),
  // wykonujemy płynny sprzętowy crossfade GPU bez gubienia klatek.
  if (typeof (document as any).startViewTransition === 'function') {
    try {
      const transition = (document as any).startViewTransition(() => {
        performThemeSwitch();
      });
      if (transition) {
        transition.ready?.catch?.(() => {});
        transition.updateCallbackDone?.catch?.(() => {});
      }
      if (transition && typeof transition.finished?.then === 'function') {
        transition.finished
          .catch(() => {})
          .finally(() => {
            root.classList.remove('theme-switching');
          });
      } else {
        setTimeout(() => root.classList.remove('theme-switching'), 200);
      }
    } catch {
      performThemeSwitch();
      root.classList.remove('theme-switching');
    }
  } else {
    performThemeSwitch();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
      });
    });
  }
};
