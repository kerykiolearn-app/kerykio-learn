import type { TutorAgentMode } from '../types/index.ts';

export const TUTOR_DISPLAY_NAME_STANDARD = 'Maya';
export const TUTOR_LANGUAGE_PRACTICE_SUFFIX = 'Language Practice Tutor';
export const TUTOR_DISPLAY_NAME_LANGUAGE_PRACTICE =
  `${TUTOR_DISPLAY_NAME_STANDARD} ${TUTOR_LANGUAGE_PRACTICE_SUFFIX}`;

export interface TutorIdentitySource {
  agentMode?: unknown;
  tutorIdentity?: unknown;
  metadata?: Record<string, any> | null;
  tutorMetadata?: Record<string, any> | null;
}

export interface ResolvedTutorSessionIdentity {
  agentMode: TutorAgentMode;
  tutorIdentity: string;
  isLanguagePractice: boolean;
}

/**
 * Zwraca kanoniczną nazwę tożsamości Tutora przypisaną do danego trybu agenta.
 */
export function getTutorIdentityForMode(
  mode?: TutorAgentMode | string | null
): typeof TUTOR_DISPLAY_NAME_STANDARD | typeof TUTOR_DISPLAY_NAME_LANGUAGE_PRACTICE {
  return mode === 'MAYA_LANGUAGE_PRACTICE'
    ? TUTOR_DISPLAY_NAME_LANGUAGE_PRACTICE
    : TUTOR_DISPLAY_NAME_STANDARD;
}

/**
 * Odczytuje zapisaną tożsamość agenta z rekordu sesji lub rozmowy historycznej.
 * Nigdy nie wnioskuje jej ze stanu bieżącego przełącznika trybu w UI.
 */
export function resolveTutorSessionIdentity(
  source?: TutorIdentitySource | null
): ResolvedTutorSessionIdentity {
  const candidatesMode = [
    source?.agentMode,
    source?.metadata?.agentMode,
    source?.tutorMetadata?.agentMode
  ];

  const candidatesIdentity = [
    source?.tutorIdentity,
    source?.metadata?.tutorIdentity,
    source?.tutorMetadata?.tutorIdentity
  ];

  const storedMode = candidatesMode.find(
    (v): v is TutorAgentMode => v === 'STANDARD_MAYA' || v === 'MAYA_LANGUAGE_PRACTICE'
  );

  const storedIdentity = candidatesIdentity.find(
    (v): v is string => typeof v === 'string' && v.trim().length > 0
  )?.trim();

  const isLanguagePractice =
    storedMode === 'MAYA_LANGUAGE_PRACTICE' ||
    storedIdentity === TUTOR_DISPLAY_NAME_LANGUAGE_PRACTICE;

  const agentMode: TutorAgentMode = isLanguagePractice
    ? 'MAYA_LANGUAGE_PRACTICE'
    : 'STANDARD_MAYA';

  const tutorIdentity = isLanguagePractice
    ? TUTOR_DISPLAY_NAME_LANGUAGE_PRACTICE
    : storedIdentity || TUTOR_DISPLAY_NAME_STANDARD;

  return {
    agentMode,
    tutorIdentity,
    isLanguagePractice
  };
}

/**
 * Buduje domyślny tytuł sesji przy jej zapisie bez naruszania oryginalnych etykiet trybu standardowego.
 */
export function buildDefaultTutorSessionTitle(
  agentMode?: TutorAgentMode | string | null,
  dateLabel: string = new Date().toLocaleDateString('pl-PL'),
  standardLabel: string = 'Rozmowa głosowa z Tutorem'
): string {
  if (agentMode === 'MAYA_LANGUAGE_PRACTICE') {
    return `Rozmowa z ${TUTOR_DISPLAY_NAME_LANGUAGE_PRACTICE} (${dateLabel})`;
  }
  return `${standardLabel} (${dateLabel})`;
}
