import React from 'react';
import { Camera, Pencil, Loader2, User } from 'lucide-react';

export type UserAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'custom';

interface UserAvatarProps {
  src?: string | null;
  name?: string | null;
  size?: UserAvatarSize;
  className?: string;
  imgClassName?: string;
  showEditBadge?: boolean;
  editBadgeIcon?: 'pencil' | 'camera';
  isUploading?: boolean;
  onClick?: () => void;
  alt?: string;
  title?: string;
}

const SIZE_MAP: Record<UserAvatarSize, { container: string; text: string; icon: string; badge: string; badgeIcon: string }> = {
  xs: {
    container: 'w-6 h-6 min-w-[1.5rem] min-h-[1.5rem] max-w-[1.5rem] max-h-[1.5rem]',
    text: 'text-[10px]',
    icon: 'w-3 h-3',
    badge: 'w-2.5 h-2.5 -bottom-0.5 -right-0.5',
    badgeIcon: 'w-1.5 h-1.5'
  },
  sm: {
    container: 'w-7 h-7 min-w-[1.75rem] min-h-[1.75rem] max-w-[1.75rem] max-h-[1.75rem]',
    text: 'text-[11px]',
    icon: 'w-3.5 h-3.5',
    badge: 'w-3 h-3 -bottom-0.5 -right-0.5',
    badgeIcon: 'w-1.5 h-1.5'
  },
  md: {
    container: 'w-10 h-10 min-w-[2.5rem] min-h-[2.5rem] max-w-[2.5rem] max-h-[2.5rem]',
    text: 'text-sm',
    icon: 'w-5 h-5',
    badge: 'w-3.5 h-3.5 -bottom-0.5 -right-0.5',
    badgeIcon: 'w-2 h-2'
  },
  lg: {
    container: 'w-12 h-12 min-w-[3rem] min-h-[3rem] max-w-[3rem] max-h-[3rem]',
    text: 'text-base',
    icon: 'w-6 h-6',
    badge: 'w-4 h-4 -bottom-1 -right-1',
    badgeIcon: 'w-2.5 h-2.5'
  },
  xl: {
    container: 'w-16 h-16 sm:w-20 sm:h-20 min-w-[4rem] min-h-[4rem] sm:min-w-[5rem] sm:min-h-[5rem]',
    text: 'text-2xl sm:text-3xl',
    icon: 'w-8 h-8',
    badge: 'w-6 h-6 bottom-0 right-0 sm:bottom-0.5 sm:right-0.5',
    badgeIcon: 'w-3.5 h-3.5'
  },
  '2xl': {
    container: 'w-24 h-24 sm:w-28 sm:h-28 min-w-[6rem] min-h-[6rem] sm:min-w-[7rem] sm:min-h-[7rem]',
    text: 'text-4xl',
    icon: 'w-12 h-12',
    badge: 'w-7 h-7 bottom-1 right-1',
    badgeIcon: 'w-4 h-4'
  },
  custom: {
    container: '',
    text: 'text-sm',
    icon: 'w-5 h-5',
    badge: 'w-3.5 h-3.5 -bottom-0.5 -right-0.5',
    badgeIcon: 'w-2 h-2'
  }
};

export const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  name,
  size = 'md',
  className = '',
  imgClassName = '',
  showEditBadge = false,
  editBadgeIcon = 'pencil',
  isUploading = false,
  onClick,
  alt,
  title
}) => {
  const [imageError, setImageError] = React.useState(false);
  const initial = (name?.trim() || 'U').slice(0, 1).toUpperCase();
  const cfg = SIZE_MAP[size] || SIZE_MAP.md;
  const isInteractive = Boolean(onClick);

  // Reset błędu obrazka, jeśli src ulegnie zmianie
  React.useEffect(() => {
    setImageError(false);
  }, [src]);

  return (
    <div
      onClick={onClick}
      className={`relative inline-flex flex-shrink-0 shrink-0 ${cfg.container} aspect-square rounded-full select-none ${isInteractive ? 'cursor-pointer group' : ''} ${className}`}
      style={{ aspectRatio: '1 / 1' }}
      title={title || alt || (name ? `Profil ${name}` : 'Awatar')}
    >
      {/* Okrągły kontener awatara z wymuszonym overflow-hidden i border-radius 50% */}
      <div
        className="w-full h-full aspect-square rounded-full overflow-hidden border border-indigo-400/30 bg-slate-900 shadow-sm flex items-center justify-center relative"
        style={{ aspectRatio: '1 / 1' }}
      >
        {src && !imageError ? (
          <img
            src={src}
            alt={alt || name || 'Awatar użytkownika'}
            onError={() => setImageError(true)}
            className={`w-full h-full aspect-square object-cover object-center rounded-full block ${imgClassName}`}
            style={{ aspectRatio: '1 / 1' }}
          />
        ) : (
          <div className="w-full h-full aspect-square rounded-full bg-indigo-600/70 border border-indigo-400/30 text-white font-bold flex items-center justify-center shadow-inner backdrop-blur-[20px]">
            <span className={`${cfg.text} font-bold leading-none select-none`}>
              {initial}
            </span>
          </div>
        )}

        {/* Nakładka uploadingu / ładowania */}
        {isUploading && (
          <div className="absolute inset-0 rounded-full bg-slate-950/70 backdrop-blur-xs flex items-center justify-center">
            <Loader2 className="w-4 h-4 text-indigo-400 animate-spin" />
          </div>
        )}

        {/* Hover overlay dla klikalnych awatarów o większych rozmiarach */}
        {isInteractive && (size === 'xl' || size === '2xl') && !isUploading && (
          <div className="absolute inset-0 rounded-full bg-slate-950/60 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center text-white transition-opacity p-1">
            <Camera className="w-5 h-5 text-indigo-300" />
            <span className="text-[9px] font-semibold mt-0.5">Zmień</span>
          </div>
        )}
      </div>

      {/* Zewnętrzna okrągła plakietka edycji (Pencil lub Camera) */}
      {showEditBadge && !isUploading && (
        <div
          className={`absolute ${cfg.badge} rounded-full bg-slate-900 border border-indigo-400/60 flex items-center justify-center text-indigo-300 shadow-md pointer-events-none group-hover:bg-indigo-600 group-hover:text-white transition-colors`}
        >
          {editBadgeIcon === 'camera' ? (
            <Camera className={cfg.badgeIcon} />
          ) : (
            <Pencil className={cfg.badgeIcon} />
          )}
        </div>
      )}
    </div>
  );
};
