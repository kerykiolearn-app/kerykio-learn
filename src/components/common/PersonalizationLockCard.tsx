import React from 'react';
import { Lock, Sparkles, ArrowLeft } from 'lucide-react';
import { soundEffects } from '../../utils/soundEffects';

export interface PersonalizationLockCardProps {
  title: string;
  description: string;
  ctaLabel?: string;
  backLabel?: string;
  onOpenPersonalization?: () => void;
  onBack?: () => void;
  compact?: boolean;
  className?: string;
}

/**
 * Wspólna karta blokady Liquid Glass dla funkcji wymagających spersonalizowanego profilu.
 */
export const PersonalizationLockCard: React.FC<PersonalizationLockCardProps> = ({
  title,
  description,
  ctaLabel = 'Spersonalizuj profil',
  backLabel = 'Wróć do Czatu AI',
  onOpenPersonalization,
  onBack,
  compact = false,
  className = ''
}) => {
  return (
    <div
      role="region"
      aria-label={title}
      className={`rounded-3xl smoked-liquid-glass liquid-glass-grounded border border-indigo-400/25 backdrop-blur-2xl text-center shadow-2xl ${
        compact ? 'p-5 sm:p-6 max-w-md mx-auto' : 'p-7 sm:p-10 max-w-lg mx-auto'
      } ${className}`}
    >
      <div className="w-14 h-14 rounded-full smoked-liquid-glass liquid-glass-grounded border border-indigo-400/35 bg-indigo-500/15 flex items-center justify-center mx-auto mb-4 shadow-inner">
        <Lock className="w-6 h-6 text-indigo-300" />
      </div>

      <h2 className="text-base sm:text-lg font-bold text-white tracking-tight mb-2">
        {title}
      </h2>

      <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-md mx-auto">
        {description}
      </p>

      <div className="mt-6 flex items-center justify-center flex-wrap gap-2.5">
        {onOpenPersonalization && (
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              soundEffects.play('click');
              onOpenPersonalization();
            }}
            className="px-5 py-2.5 rounded-full liquid-glass-button-primary text-white text-xs font-semibold inline-flex items-center space-x-2 shadow-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{ctaLabel}</span>
          </button>
        )}

        {onBack && (
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              soundEffects.play('click');
              onBack();
            }}
            className="px-4 py-2.5 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 hover:border-white/30 text-slate-200 hover:text-white text-xs font-medium inline-flex items-center space-x-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
            <span>{backLabel}</span>
          </button>
        )}
      </div>
    </div>
  );
};
