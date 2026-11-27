import React from 'react';
import { Plus } from 'lucide-react';

interface MayaHeadIconProps {
  className?: string;
}

/**
 * Minimalistyczna ikona konturowa głowy kobiety (Tutor Maya).
 * Zaprojektowana w proporcjach Lucide (24x24) z dziedziczeniem koloru currentColor.
 */
export const MayaHeadIcon: React.FC<MayaHeadIconProps> = ({
  className = 'w-4 h-4'
}) => {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {/* Zarys długich, miękko falujących włosów wokół twarzy */}
      <path d="M5.2 19.5c-.7-2.2-1-4.8-.8-7.7C4.8 6.6 8 3 12 3s7.2 3.6 7.6 8.8c.2 2.9-.1 5.5-.8 7.7" />
      {/* Linia grzywki z delikatnym przedziałkiem */}
      <path d="M7.2 10.2c1.7.1 3.4-.8 4.8-2.4 1.4 1.6 3.1 2.5 4.8 2.4" />
      {/* Owal twarzy i podbródka */}
      <path d="M7.6 10.6v2.6a4.4 4.4 0 0 0 8.8 0v-2.6" />
      {/* Subtelny zarys szyi / linii ramion */}
      <path d="M9.6 19.8c.7-.9 1.5-1.3 2.4-1.3s1.7.4 2.4 1.3" />
    </svg>
  );
};

interface MayaPlusIconProps {
  className?: string;
  iconClassName?: string;
  plusClassName?: string;
}

/**
 * Ikona Tutora Maya z plusikiem - dedykowana dla akcji "Nowa sesja".
 * Połączenie symbolu Mayi (głowa kobiety) z animowaną plakietką plusa (+).
 */
export const MayaPlusIcon: React.FC<MayaPlusIconProps> = ({
  className = 'w-4 h-4',
  iconClassName = 'w-4 h-4 text-indigo-200',
  plusClassName = 'w-2 h-2 text-white stroke-[3]'
}) => {
  return (
    <span className={`relative inline-flex items-center justify-center ${className}`}>
      <MayaHeadIcon
        className={`${iconClassName} transition-transform duration-300 ease-out group-hover/newsession:scale-105 group-hover/newsession:-rotate-6`}
      />
      <span
        aria-hidden="true"
        className="absolute -bottom-1 -right-1 w-2.5 h-2.5 rounded-full bg-indigo-500 flex items-center justify-center ring-1 ring-slate-900 shadow-sm pointer-events-none transition-transform duration-300 ease-out group-hover/newsession:rotate-90 group-hover/newsession:scale-110"
      >
        <Plus className={plusClassName} />
      </span>
    </span>
  );
};
