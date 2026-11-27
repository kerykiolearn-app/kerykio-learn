import React, { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useMotionPreferences } from '../../utils/motionPreferences';

/**
 * 1. AnimatedNewChatIcon
 * Chmurka rozmowy z przecinającym plusem po prawej stronie.
 * Po najechaniu (hover) obrys chmurki oraz przecinający plus rysują się od zera (stroke drawing).
 */
export const AnimatedNewChatIcon: React.FC<{ isHovered?: boolean; className?: string }> = ({
  isHovered: externalHovered,
  className = 'w-[21px] h-[21px]'
}) => {
  const [internalHover, setInternalHover] = useState(false);
  const { deletedMotion, reducedMotion } = useMotionPreferences();
  const framerReduced = Boolean(useReducedMotion());
  const instantMotion = deletedMotion;
  const softReduced = !deletedMotion && (reducedMotion || framerReduced);
  const isHovered = !instantMotion && (externalHovered ?? internalHover);

  return (
    <div
      onMouseEnter={() => setInternalHover(true)}
      onMouseLeave={() => setInternalHover(false)}
      className="relative flex items-center justify-center select-none w-full h-full"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={`${className} block`}
        style={{ overflow: 'visible' }}
      >
        {/* Kontur chmurki rozmowy — idealnie wyważony i wycentrowany */}
        <motion.path
          d="M 4 6.5 C 4 4.8 5.4 3.5 7.2 3.5 H 13.8 C 15.6 3.5 17 4.8 17 6.5 V 12 C 17 13.7 15.6 15 13.8 15 H 7.8 L 4 19 V 14.8 C 3.9 14.6 4 14.2 4 13.8 Z"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          animate={
            instantMotion || softReduced
              ? { pathLength: 1, opacity: isHovered ? 0.85 : 1 }
              : {
                  pathLength: isHovered ? [0, 1] : 1,
                  opacity: isHovered ? [0.5, 1] : 1
                }
          }
          transition={
            instantMotion
              ? { duration: 0 }
              : softReduced
              ? { duration: 0.12, ease: 'easeOut' }
              : { duration: 0.42, ease: [0.16, 1, 0.3, 1] }
          }
        />

        {/* Większy, wyrazisty przecinający plus po prawej stronie chmurki (x=17, y=9.5) */}
        <motion.g
          animate={
            instantMotion || softReduced
              ? { rotate: 0, scale: 1 }
              : isHovered
              ? { rotate: [0, 90], scale: [0.95, 1.15, 1] }
              : { rotate: 0, scale: 1 }
          }
          transition={
            instantMotion
              ? { duration: 0 }
              : softReduced
              ? { duration: 0.12, ease: 'easeOut' }
              : { duration: 0.44, ease: [0.16, 1, 0.3, 1] }
          }
          style={{ transformOrigin: '17px 9.5px' }}
        >
          {/* Pozioma belka plusa — większa, czytelna belka o długości 10px */}
          <motion.path
            d="M 12 9.5 H 22"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            animate={{
              pathLength: instantMotion || softReduced ? 1 : isHovered ? [0, 1] : 1
            }}
            transition={
              instantMotion
                ? { duration: 0 }
                : softReduced
                ? { duration: 0.12, ease: 'easeOut' }
                : { duration: 0.38, ease: [0.16, 1, 0.3, 1] }
            }
          />
          {/* Pionowa belka plusa — większa, czytelna belka o długości 10px */}
          <motion.path
            d="M 17 4.5 V 14.5"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            animate={{
              pathLength: instantMotion || softReduced ? 1 : isHovered ? [0, 1] : 1
            }}
            transition={
              instantMotion
                ? { duration: 0 }
                : softReduced
                ? { duration: 0.12, ease: 'easeOut' }
                : { duration: 0.38, ease: [0.16, 1, 0.3, 1] }
            }
          />
        </motion.g>
      </svg>
    </div>
  );
};

/**
 * 2. AnimatedShareChatIcon
 * Ikona udostępniania (3 węzły połączone rozgałęziającymi się liniami).
 * Pozostaje idealnie w środku okręgu (geometrycznie i optycznie w (12, 12)).
 * Po najechaniu (hover) animuje się natychmiast bez żadnego opóźnienia.
 */
export const AnimatedShareChatIcon: React.FC<{ isHovered?: boolean; className?: string }> = ({
  isHovered: externalHovered,
  className = 'w-5 h-5'
}) => {
  const [internalHover, setInternalHover] = useState(false);
  const { deletedMotion, reducedMotion } = useMotionPreferences();
  const framerReduced = Boolean(useReducedMotion());
  const instantMotion = deletedMotion;
  const softReduced = !deletedMotion && (reducedMotion || framerReduced);
  const isHovered = !instantMotion && (externalHovered ?? internalHover);
  const lineTransition = instantMotion
    ? { duration: 0 }
    : softReduced
    ? { duration: 0.12, ease: 'easeOut' as const }
    : { duration: 0.38, ease: [0.16, 1, 0.3, 1] as const };

  return (
    <div
      onMouseEnter={() => setInternalHover(true)}
      onMouseLeave={() => setInternalHover(false)}
      className="relative flex items-center justify-center select-none w-full h-full"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={`${className} block`}
        style={{ overflow: 'visible' }}
      >
        {/* Górna linia łącząca: z węzła głównego (6.5, 12) do górnego (17.5, 6.2) */}
        <motion.path
          d="M 9.1 10.7 L 14.9 7.5"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          animate={
            instantMotion || softReduced
              ? { pathLength: 1, opacity: isHovered ? 0.85 : 1 }
              : { pathLength: isHovered ? [0, 1] : 1, opacity: isHovered ? [0.4, 1] : 1 }
          }
          transition={lineTransition}
        />

        {/* Dolna linia łącząca: z węzła głównego (6.5, 12) do dolnego (17.5, 17.8) */}
        <motion.path
          d="M 9.1 13.3 L 14.9 16.5"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          animate={
            instantMotion || softReduced
              ? { pathLength: 1, opacity: isHovered ? 0.85 : 1 }
              : { pathLength: isHovered ? [0, 1] : 1, opacity: isHovered ? [0.4, 1] : 1 }
          }
          transition={lineTransition}
        />

        {/* Węzeł główny (lewy) */}
        <motion.circle
          cx="6.5"
          cy="12"
          r="2.8"
          stroke="currentColor"
          strokeWidth="2.2"
          animate={
            instantMotion || softReduced
              ? { pathLength: 1, scale: 1 }
              : { pathLength: isHovered ? [0, 1] : 1, scale: isHovered ? [1, 1.15, 1] : 1 }
          }
          transition={lineTransition}
          style={{ transformOrigin: '6.5px 12px' }}
        />

        {/* Górny węzeł odbiorczy (prawy górny) */}
        <motion.circle
          cx="17.5"
          cy="6.2"
          r="2.8"
          stroke="currentColor"
          strokeWidth="2.2"
          animate={
            instantMotion || softReduced
              ? { pathLength: 1, scale: 1 }
              : { pathLength: isHovered ? [0, 1] : 1, scale: isHovered ? [1, 1.18, 1] : 1 }
          }
          transition={lineTransition}
          style={{ transformOrigin: '17.5px 6.2px' }}
        />

        {/* Dolny węzeł odbiorczy (prawy dolny) */}
        <motion.circle
          cx="17.5"
          cy="17.8"
          r="2.8"
          stroke="currentColor"
          strokeWidth="2.2"
          animate={
            instantMotion || softReduced
              ? { pathLength: 1, scale: 1 }
              : { pathLength: isHovered ? [0, 1] : 1, scale: isHovered ? [1, 1.18, 1] : 1 }
          }
          transition={lineTransition}
          style={{ transformOrigin: '17.5px 17.8px' }}
        />
      </svg>
    </div>
  );
};
