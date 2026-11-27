import React, { ComponentType, lazy } from 'react';

export interface RetryableLazyComponent<P extends object = any> extends React.FC<P> {
  reset: () => void;
}

export function isChunkLoadError(error: unknown): boolean {
  const msg = String((error as any)?.message || error || '').toLowerCase();
  const name = String((error as any)?.name || '').toLowerCase();
  return (
    name === 'chunkloaderror' ||
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('loading chunk') ||
    msg.includes('loading css chunk') ||
    msg.includes('unable to preload css')
  );
}

function importWithRetry<P extends object>(
  importer: () => Promise<{ default: ComponentType<P> }>,
  retries = 2
): () => Promise<{ default: ComponentType<P> }> {
  return async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
        }
      }
    }
    throw lastError;
  };
}

const registeredResetters = new Set<() => void>();

/**
 * Resetuje wszystkie zarejestrowane leniwe widoki (używane przez ViewErrorBoundary przed ponowną próbą).
 */
export function resetRetryableLazyViews(): void {
  registeredResetters.forEach((resetFn) => {
    try {
      resetFn();
    } catch {}
  });
}

/**
 * Tworzy leniwy komponent React odporny na przejściowe błędy sieci oraz umożliwiający
 * zresetowanie odrzuconej obietnicy React.lazy po kliknięciu „Spróbuj ponownie”.
 */
export function retryableLazy<P extends object>(
  importer: () => Promise<{ default: ComponentType<P> }>
): RetryableLazyComponent<P> {
  let LazyTarget = lazy(importWithRetry(importer));

  const Wrapper: RetryableLazyComponent<P> = (props: P) => {
    const Target = LazyTarget;
    return <Target {...props} />;
  };

  Wrapper.reset = () => {
    LazyTarget = lazy(importWithRetry(importer));
  };
  registeredResetters.add(Wrapper.reset);

  return Wrapper;
}
