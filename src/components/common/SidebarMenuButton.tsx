import React from 'react';
import { Menu } from 'lucide-react';

interface SidebarMenuButtonProps {
  onClick: () => void;
  className?: string;
}

export const SidebarMenuButton: React.FC<SidebarMenuButtonProps> = ({ onClick, className = '' }) => {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-9 h-9 rounded-full text-slate-200 hover:text-white smoked-liquid-glass border border-white/15 md:hidden flex items-center justify-center shrink-0 transition-all hover:scale-105 active:scale-95 cursor-pointer shadow-lg z-30 ${className}`}
      title="Otwórz menu"
      aria-label="Otwórz menu"
    >
      <Menu className="w-4 h-4" />
    </button>
  );
};
