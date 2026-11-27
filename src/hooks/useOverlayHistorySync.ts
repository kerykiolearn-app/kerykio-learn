import { useEffect, useRef } from 'react';
import { navigationHistory } from '../services/navigationHistory';

/**
 * Synchronizuje tymczasowe warstwy nakładek (modale, podglądy obrazów, skaner QR, konfiguratory)
 * ze wspólną historią nawigacji przeglądarki:
 * - Otwarcie nakładki dokłada wpis overlay na stosie bieżącego widoku (bez zmiany trasy bazowej).
 * - Przycisk/gest Wstecz zamyka wyłącznie najwyższą nakładkę, przywracając widok pod spodem.
 * - Zamknięcie w UI cofa krok historii bez pozostawiania duplikatu.
 */
export function useOverlayHistorySync(
  overlayName: string,
  isOpen: boolean,
  onExternalClose: () => void
): void {
  const isOpenRef = useRef(isOpen);
  const onCloseRef = useRef(onExternalClose);
  useEffect(() => {
    isOpenRef.current = isOpen;
    onCloseRef.current = onExternalClose;
  }, [isOpen, onExternalClose]);

  const hasPushedRef = useRef(false);
  const closingFromHistoryRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      if (navigationHistory.isApplyingExternalNavigation()) {
        hasPushedRef.current = navigationHistory.getCurrentSnapshot().overlay === overlayName;
        return;
      }
      if (navigationHistory.getCurrentSnapshot().overlay !== overlayName) {
        navigationHistory.openOverlay(overlayName);
        hasPushedRef.current = true;
      }
      return;
    }

    if (closingFromHistoryRef.current) {
      closingFromHistoryRef.current = false;
      hasPushedRef.current = false;
      return;
    }

    if (hasPushedRef.current) {
      hasPushedRef.current = false;
      if (navigationHistory.getCurrentSnapshot().overlay === overlayName) {
        navigationHistory.closeOverlay(overlayName);
      }
    }
  }, [isOpen, overlayName]);

  useEffect(() => {
    return navigationHistory.subscribe((snap, meta) => {
      if (meta.source !== 'popstate' && meta.source !== 'hashchange' && meta.source !== 'init') {
        return;
      }
      if (isOpenRef.current && snap.overlay !== overlayName) {
        closingFromHistoryRef.current = true;
        hasPushedRef.current = false;
        onCloseRef.current();
      }
    });
  }, [overlayName]);
}
