import { useEffect, useState } from 'react';

export interface MotionPreferences {
  deletedMotion: boolean;
  reducedMotion: boolean;
}

export function getMotionPreferences(): MotionPreferences {
  if (typeof document === 'undefined') {
    return { deletedMotion: false, reducedMotion: false };
  }
  const classList = document.documentElement.classList;
  return {
    deletedMotion: classList.contains('deleted-motion'),
    reducedMotion: classList.contains('reduced-motion'),
  };
}

/**
 * React hook tracking `html.deleted-motion` and `html.reduced-motion`
 * so Framer Motion components and animated icons react immediately to Settings changes.
 */
export function useMotionPreferences(): MotionPreferences {
  const [prefs, setPrefs] = useState<MotionPreferences>(() => getMotionPreferences());

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const root = document.documentElement;
    const sync = () => {
      const next = getMotionPreferences();
      setPrefs((prev) =>
        prev.deletedMotion === next.deletedMotion && prev.reducedMotion === next.reducedMotion
          ? prev
          : next
      );
    };

    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return prefs;
}
