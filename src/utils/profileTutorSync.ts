import type { TutorSettings, UserProfile, UserSettings } from '../types/index.ts';

/**
 * Deduplikuje listę wartości tekstowych (np. przedmiotów lub celów),
 * usuwając puste wpisy oraz duplikaty niezależnie od wielkości liter.
 */
export function dedupeNormalizedList(items?: readonly string[] | null): string[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of items) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function resolveCanonicalTutorLists(
  profile?: Partial<UserProfile> | null,
  tutorSettings?: Partial<TutorSettings> | null
): {
  programSubjects: string[];
  interestedSubjects: string[];
  leadingSubjects: string[];
  goals: string[];
} {
  const prof = profile || {};
  const tut = tutorSettings || prof.tutorSettings || {};

  const programSubjects = Array.isArray(prof.programSubjects)
    ? dedupeNormalizedList(prof.programSubjects)
    : dedupeNormalizedList(
        (tut.tutorProgramSubjects && tut.tutorProgramSubjects.length > 0 ? tut.tutorProgramSubjects : null) ||
          (tut.subjects && tut.subjects.length > 0 ? tut.subjects : null) ||
          prof.subjects ||
          (prof.mainSubject ? [prof.mainSubject] : [])
      );

  const interestedSubjects = Array.isArray(prof.interestedSubjects)
    ? dedupeNormalizedList(prof.interestedSubjects)
    : dedupeNormalizedList(
        (tut.tutorInterestedSubjects && tut.tutorInterestedSubjects.length > 0 ? tut.tutorInterestedSubjects : null) ||
          prof.additionalSubjects ||
          (tut.leadingSubjects && tut.leadingSubjects.length > 0 ? tut.leadingSubjects : null) ||
          prof.leadingSubjects
      );

  const leadingSubjects =
    interestedSubjects.length > 0 ? interestedSubjects : programSubjects.slice(0, 2);

  const goals = Array.isArray(prof.goals)
    ? dedupeNormalizedList(prof.goals)
    : dedupeNormalizedList(
        (tut.learningGoals && tut.learningGoals.length > 0 ? tut.learningGoals : null) ||
          (tut.learningGoal ? [tut.learningGoal] : [])
      );

  return {
    programSubjects,
    interestedSubjects,
    leadingSubjects,
    goals
  };
}

/**
 * Zwraca zaktualizowany UserProfile ze spójnie zsynchronizowanym tutorSettings
 * na podstawie kanonicznych pól edukacyjnych i celów w profilu.
 */
export function syncProfileTutorSettings(
  profile: UserProfile,
  existingTutorSettings?: Partial<TutorSettings> | null
): UserProfile {
  const { programSubjects, interestedSubjects, leadingSubjects, goals } =
    resolveCanonicalTutorLists(profile, existingTutorSettings);

  const baseTutor: Partial<TutorSettings> = {
    ...(existingTutorSettings || {}),
    ...(profile.tutorSettings || {})
  };

  const primarySubject =
    interestedSubjects[0] || programSubjects[0] || '';

  const syncedTutorSettings: TutorSettings = {
    ...(baseTutor as TutorSettings),
    tutorName: baseTutor.tutorName || 'Maya',
    subject: primarySubject,
    subjects: programSubjects,
    tutorProgramSubjects: programSubjects,
    tutorInterestedSubjects: interestedSubjects,
    leadingSubjects,
    learningGoals: goals,
    learningGoal: goals[0] || ''
  };

  return {
    ...profile,
    programSubjects,
    interestedSubjects,
    mainSubject: programSubjects[0] || interestedSubjects[0] || '',
    additionalSubjects: interestedSubjects,
    subjects: dedupeNormalizedList([...programSubjects, ...interestedSubjects]),
    leadingSubjects,
    goals,
    tutorSettings: syncedTutorSettings
  };
}

/**
 * Aktualizuje obiekt UserSettings (w tym tutorSettings i educationLevel) w oparciu o profil,
 * zachowując nietknięte pozostałe ustawienia aplikacji oraz zwracając tę samą referencję przy braku zmian.
 */
export function applyProfileToUserSettings(
  prevSettings: UserSettings,
  profile?: UserProfile | null
): UserSettings {
  if (!profile) return prevSettings;

  const syncedProfile = syncProfileTutorSettings(profile, prevSettings.tutorSettings);
  const nextTutor = syncedProfile.tutorSettings as TutorSettings;
  const mergedTutor: TutorSettings = {
    ...(prevSettings.tutorSettings || {}),
    ...nextTutor
  };
  const nextEducationLevel = profile.educationLevel || prevSettings.educationLevel;

  const isSameTutor =
    JSON.stringify(prevSettings.tutorSettings || {}) === JSON.stringify(mergedTutor);

  if (isSameTutor && prevSettings.educationLevel === nextEducationLevel) {
    return prevSettings;
  }

  return {
    ...prevSettings,
    educationLevel: nextEducationLevel,
    tutorSettings: mergedTutor
  };
}
