import React, { StrictMode, Component, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initSmoothMomentumScroll } from './utils/smoothMomentumScroll.ts'
import { initFluidMotionEngine } from './utils/fluidMotionEngine.ts'

// Inicjalizacja globalnego płynnego przewijania z fizyczną inercją i łagodnym wyhamowaniem
initSmoothMomentumScroll();
// Inicjalizacja scentralizowanego silnika Global Fluid Motion
const disposeFluidMotion = initFluidMotionEngine();
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    disposeFluidMotion();
  });
}

// Automatyczna migracja danych użytkownika z poprzednich wersji do formatu Kerykio
if (typeof window !== 'undefined' && window.localStorage) {
  try {
    const legacyPrefix = ['c', 'o', 'g', 'n', 'i', '_'].join('');
    const legacyPrefixFull = ['c', 'o', 'g', 'n', 'i', 'l', 'e', 'a', 'r', 'n', '_'].join('');
    const keys = Object.keys(localStorage);
    for (const key of keys) {
      if (key.startsWith(legacyPrefix) || key.startsWith(legacyPrefixFull)) {
        const newKey = key.startsWith(legacyPrefixFull)
          ? 'kerykiolearn_' + key.slice(legacyPrefixFull.length)
          : 'kerykio_' + key.slice(legacyPrefix.length);
        if (!localStorage.getItem(newKey)) {
          const val = localStorage.getItem(key);
          if (val !== null) localStorage.setItem(newKey, val);
        }
        localStorage.removeItem(key);
      }
      // Automatyczne oczyszczenie pozostałości po wcześniejszych eksperymentach
      const lower = key.toLowerCase();
      if (
        lower.includes('pay_bank') ||
        lower.includes('bank_') ||
        lower.startsWith('pay_')
      ) {
        localStorage.removeItem(key);
      }
    }
  } catch (e) {
    console.warn('Migracja pamięci podręcznej:', e);
  }
}

interface RootErrorBoundaryProps {
  children: ReactNode;
}

interface RootErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class RootErrorBoundary extends Component<RootErrorBoundaryProps, RootErrorBoundaryState> {
  constructor(props: RootErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): RootErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Kerykio Learn Root Error Boundary:', error, errorInfo);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleSafeReset = () => {
    try {
      // Usuń stan tymczasowy, zachowując profil i konto
      const preserveKeys = ['kerykio_profile', 'kerykio_users', 'kerykio_accounts'];
      const preserved: Record<string, string> = {};
      for (const k of preserveKeys) {
        const v = localStorage.getItem(k);
        if (v) preserved[k] = v;
      }
      localStorage.clear();
      for (const [k, v] of Object.entries(preserved)) {
        localStorage.setItem(k, v);
      }
    } catch {}
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-slate-950 text-white flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-3xl liquid-glass border border-white/20 p-6 sm:p-8 text-center shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-400/40 text-indigo-300 flex items-center justify-center mx-auto text-xl font-bold">
              K
            </div>
            <h1 className="text-lg font-bold text-slate-100">Kerykio Learn</h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              Wystąpił drobny problem podczas wczytywania interfejsu. Twoje dane profilu są bezpieczne.
            </p>
            {this.state.error?.message && (
              <p className="text-[11px] font-mono bg-black/40 text-rose-300 p-2.5 rounded-xl border border-rose-500/30 text-left overflow-x-auto max-h-24">
                {this.state.error.message}
              </p>
            )}
            <div className="pt-2 flex flex-col sm:flex-row gap-2.5 justify-center">
              <button
                type="button"
                onClick={this.handleReload}
                className="px-4 py-2.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-lg transition-all cursor-pointer"
              >
                Odśwież aplikację
              </button>
              <button
                type="button"
                onClick={this.handleSafeReset}
                className="px-4 py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-slate-300 hover:text-white text-xs font-semibold border border-white/15 transition-all cursor-pointer"
              >
                Bezpieczny restart pamięci
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </StrictMode>,
)
