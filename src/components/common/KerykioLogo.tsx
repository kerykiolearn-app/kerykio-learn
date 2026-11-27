import React from 'react';
import logoImg from '../../assets/kerykio-logo.png';

export interface KerykioLogoProps {
  size?: number;
  className?: string;
  showText?: boolean;
  textClassName?: string;
  badge?: string;
  animate?: boolean;
}

export const KerykioLogo: React.FC<KerykioLogoProps> = ({
  size = 32,
  className = '',
  showText = false,
  textClassName = '',
  badge,
  animate = false,
}) => {
  const borderRadius = Math.max(6, Math.round(size * 0.22));

  return (
    <div className={`inline-flex items-center space-x-2.5 select-none ${className}`}>
      {/* Sygnet Kerykio Logo bez tła i cienia */}
      <div
        className={`relative flex items-center justify-center flex-shrink-0 ${
          animate ? 'transition-transform duration-300 hover:scale-105' : ''
        }`}
        style={{ width: size, height: size }}
      >
        <img
          src={logoImg}
          alt="Kerykio Learn"
          className="w-full h-full object-contain select-none pointer-events-none"
          loading="eager"
          decoding="async"
          onError={(e) => {
            // Awaryjny fallback do ścieżki publicznej
            const target = e.currentTarget;
            if (target.src !== '/kerykio-logo.png') {
              target.src = '/kerykio-logo.png';
            }
          }}
        />
      </div>

      {/* Ujednolicony napis: Kerykio Learn */}
      {showText && (
        <div className={`flex items-center space-x-1.5 ${textClassName}`}>
          <span className="font-bold tracking-tight text-slate-100 text-[15px] sm:text-base leading-none">
            Kerykio Learn
          </span>
          {badge && (
            <span className="ml-1 px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
              {badge}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
