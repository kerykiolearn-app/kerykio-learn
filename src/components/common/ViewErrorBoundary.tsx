import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import { isChunkLoadError, resetRetryableLazyViews } from '../../utils/lazyWithRetry';

interface Props {
  children: ReactNode;
  viewName: string;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
  retryNonce: number;
}

export class ViewErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    retryNonce: 0
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error(`Unhandled error in view [${this.props.viewName}]:`, error, errorInfo);
  }

  private handleRetry = () => {
    if (isChunkLoadError(this.state.error) && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    resetRetryableLazyViews();
    if (this.props.onReset) {
      this.props.onReset();
    }
    this.setState((prev) => ({
      hasError: false,
      error: null,
      retryNonce: prev.retryNonce + 1
    }));
  };

  public render() {
    if (this.state.hasError) {
      const isChunkError = isChunkLoadError(this.state.error);
      return (
        <div className="flex flex-col items-center justify-center h-full w-full p-6 text-center text-slate-200">
          <div className="p-4 rounded-3xl bg-rose-500/10 border border-rose-500/30 max-w-md w-full backdrop-blur-xl shadow-2xl flex flex-col items-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-white">Wystąpił problem z modułem {this.props.viewName}</h3>
              <p className="text-xs text-slate-300">
                {isChunkError
                  ? 'Wersja widoku wymaga ponownego wczytania (np. po aktualizacji serwera lub chwilowym spadku sieci).'
                  : this.state.error?.message || 'Nieoczekiwany błąd renderowania.'}
              </p>
            </div>
            <button
              type="button"
              onClick={this.handleRetry}
              className="px-5 py-2.5 rounded-full bg-indigo-600/60 hover:bg-indigo-500/80 border border-indigo-400/40 text-indigo-100 text-xs font-semibold backdrop-blur-md shadow-lg flex items-center space-x-2 transition-all cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isChunkError ? 'Odśwież i spróbuj ponownie' : 'Spróbuj ponownie'}</span>
            </button>
          </div>
        </div>
      );
    }

    return <React.Fragment key={this.state.retryNonce}>{this.props.children}</React.Fragment>;
  }
}
