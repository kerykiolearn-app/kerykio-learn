/**
 * Polish grammar and inflection utilities based on user address form / gender.
 * Includes local heuristic name gender validation and dynamic educational prompts.
 */

const MALE_NAMES_ENDING_WITH_A = new Set([
  'kuba',
  'barnaba',
  'kosma',
  'bonawentura',
  'jarema',
  'zawisza',
  'sasza'
]);

const FEMALE_NAMES_NOT_ENDING_WITH_A = new Set([
  'nel',
  'ines',
  'miriam',
  'carmen',
  'beatrycze',
  'nicole',
  'noemi',
  'rachel',
  'ruth'
]);

const UNISEX_NAMES = new Set([
  'alex',
  'aleks',
  'kim',
  'charlie',
  'rene',
  'robin',
  'sam'
]);

/**
 * Heurystyczne wykrywanie płci polskiego imienia.
 * Wykonywane wyłącznie lokalnie na urządzeniu użytkownika bez zewnętrznych API.
 */
export function detectNameGender(name: string): 'male' | 'female' | 'unknown' {
  if (!name || typeof name !== 'string') return 'unknown';
  const trimmed = name.trim();
  if (trimmed.length < 2) return 'unknown';

  // Weź pierwsze słowo (imię)
  const firstName = trimmed.split(/[\s-]+/)[0].toLowerCase();

  if (UNISEX_NAMES.has(firstName)) {
    return 'unknown';
  }

  if (MALE_NAMES_ENDING_WITH_A.has(firstName)) {
    return 'male';
  }

  if (FEMALE_NAMES_NOT_ENDING_WITH_A.has(firstName)) {
    return 'female';
  }

  if (firstName.endsWith('a')) {
    return 'female';
  }

  return 'male';
}

/**
 * Sprawdza spójność między wpisanym imieniem a wybraną formą zwracania się.
 */
export function checkAddressFormConsistency(
  name: string,
  addressForm?: 'male' | 'female'
): { isConsistent: boolean; detectedGender: 'male' | 'female' | 'unknown'; warning?: string; warningMessage?: string } {
  if (!name || !addressForm) {
    return { isConsistent: true, detectedGender: 'unknown' };
  }

  const detected = detectNameGender(name);
  if (detected === 'unknown') {
    return { isConsistent: true, detectedGender: 'unknown' };
  }

  if (detected !== addressForm) {
    const expectedLabel = detected === 'female' ? 'kobiecą' : 'męską';
    const chosenLabel = addressForm === 'female' ? 'Kobieta' : 'Mężczyzna';
    const msg = `Wpisane imię „${name.trim()}” może nie odpowiadać wybranemu sposobowi zwracania się do Ciebie (sugeruje formę ${expectedLabel}, wybrano: ${chosenLabel}). Sprawdź dane lub kontynuuj, jeśli ocena jest niepoprawna.`;
    return {
      isConsistent: false,
      detectedGender: detected,
      warning: msg,
      warningMessage: msg
    };
  }

  return { isConsistent: true, detectedGender: detected };
}

/**
 * Wybiera formę gramatyczną na podstawie formy zwracania się użytkownika.
 * @param maleForm Wersja męska (np. "chciałbyś", "zrobiłeś", "gotowy")
 * @param femaleForm Wersja żeńska (np. "chciałabyś", "zrobiłaś", "gotowa")
 * @param addressForm 'male' | 'female' lub gender
 */
export function tGender<T>(
  maleForm: T,
  femaleForm: T,
  addressForm?: 'male' | 'female' | string | null,
  neutralForm?: T
): T {
  if (addressForm === 'female') {
    return femaleForm;
  }
  if (addressForm === 'male') {
    return maleForm;
  }
  if (neutralForm !== undefined) {
    return neutralForm;
  }
  return maleForm;
}

/**
 * Zwraca pytanie o plany na przyszłość z poprawną odmianą i dopasowaniem do etapu edukacji.
 */
export function getFutureGoalQuestion(
  educationLevelOrAddressForm?: string,
  addressForm?: 'male' | 'female'
): string {
  let level = educationLevelOrAddressForm;
  let form = addressForm;
  if (educationLevelOrAddressForm === 'male' || educationLevelOrAddressForm === 'female') {
    form = educationLevelOrAddressForm;
    level = undefined;
  }
  const wouldVerb = tGender('chciałbyś', 'chciałabyś', form);

  if (level === 'higher') {
    return `Co ${wouldVerb} robić po studiach lub w jakiej branży pracować?`;
  }
  if (level === 'adult_learner' || level === 'self_taught' || level === 'self_paced') {
    return `W jakim obszarze lub dziedzinie ${wouldVerb} rozwijać swoje umiejętności?`;
  }
  return `Co ${wouldVerb} robić w przyszłości?`;
}

/**
 * Zwraca etykietę i placeholder dla profilu / kierunku w zależności od etapu edukacji.
 */
export function getEducationFieldMeta(educationLevel?: string): {
  label: string;
  placeholder: string;
  gradeLabel: string;
  gradePlaceholder: string;
} {
  switch (educationLevel) {
    case 'higher':
      return {
        label: 'Kierunek studiów lub specjalizacja',
        placeholder: 'np. Informatyka, Psychologia, Zarządzanie',
        gradeLabel: 'Rok studiów / Stopień',
        gradePlaceholder: 'np. 2. rok licencjatu, 1. rok magisterskich'
      };
    case 'secondary_tech':
      return {
        label: 'Profil technikum / zawód',
        placeholder: 'np. Technik programista, Mechatronika',
        gradeLabel: 'Klasa',
        gradePlaceholder: 'np. Klasa 3'
      };
    case 'secondary_lo':
      return {
        label: 'Profil klasy licealnej',
        placeholder: 'np. Mat-Fiz-Inf, Bio-Chem, Humanistyczny',
        gradeLabel: 'Klasa',
        gradePlaceholder: 'np. Klasa 2'
      };
    case 'secondary_bran':
    case 'secondary_zaw':
      return {
        label: 'Zawód / Specjalność',
        placeholder: 'np. Elektryk, Kucharz, Mechanik',
        gradeLabel: 'Klasa',
        gradePlaceholder: 'np. Klasa 2'
      };
    case 'adult_learner':
    case 'self_taught':
    case 'self_paced':
      return {
        label: 'Główna branża lub dziedzina nauki',
        placeholder: 'np. Programowanie, Języki obce, Finanse',
        gradeLabel: 'Poziom zaawansowania',
        gradePlaceholder: 'np. Średniozaawansowany, Od podstaw'
      };
    default:
      return {
        label: 'Profil klasy lub zainteresowania',
        placeholder: 'np. Ogólny, Językowy, Przyrodniczy',
        gradeLabel: 'Klasa',
        gradePlaceholder: 'np. Klasa 7'
      };
  }
}

export type AgeGroup = 'child' | 'teen' | 'student' | 'adult' | 'senior';

/**
 * Zwraca kategorię wiekową na podstawie dokładnego wieku liczbowego.
 */
export function getAgeGroupFromAge(age?: number | string | null): AgeGroup | undefined {
  if (age === undefined || age === null || age === '') return undefined;
  const num = typeof age === 'number' ? age : Number(age);
  if (isNaN(num)) return undefined;

  if (num <= 12) return 'child';
  if (num <= 18) return 'teen';
  if (num <= 25) return 'student';
  if (num <= 59) return 'adult';
  return 'senior';
}

/**
 * Zwraca poprawnie odmienioną gramatycznie nazwę kategorii wiekowej
 * w zależności od wybranego sposobu zwracania się (addressForm: male | female).
 */
export function getAgeCategoryLabel(
  ageGroupOrAge?: AgeGroup | number | string | null,
  addressForm?: 'male' | 'female' | string | null,
  includeRange = true
): string {
  const isFemale = addressForm === 'female';

  let group: AgeGroup = 'teen';
  if (typeof ageGroupOrAge === 'number') {
    group = getAgeGroupFromAge(ageGroupOrAge) || 'teen';
  } else if (typeof ageGroupOrAge === 'string') {
    if (['child', 'teen', 'student', 'adult', 'senior'].includes(ageGroupOrAge)) {
      group = ageGroupOrAge as AgeGroup;
    } else {
      const parsed = Number(ageGroupOrAge);
      if (!isNaN(parsed)) {
        group = getAgeGroupFromAge(parsed) || 'teen';
      }
    }
  }

  switch (group) {
    case 'child':
      return includeRange ? 'Dziecko (4–12)' : 'Dziecko';
    case 'teen':
      return isFemale
        ? (includeRange ? 'Nastolatka (13–18)' : 'Nastolatka')
        : (includeRange ? 'Nastolatek (13–18)' : 'Nastolatek');
    case 'student':
      return isFemale
        ? (includeRange ? 'Studentka (19–25)' : 'Studentka')
        : (includeRange ? 'Student (19–25)' : 'Student');
    case 'adult':
      return isFemale
        ? (includeRange ? 'Dorosła (26–59)' : 'Dorosła')
        : (includeRange ? 'Dorosły (26–59)' : 'Dorosły');
    case 'senior':
      return isFemale
        ? (includeRange ? 'Seniorka (60+)' : 'Seniorka')
        : (includeRange ? 'Senior (60+)' : 'Senior');
    default:
      return isFemale ? 'Nastolatka' : 'Nastolatek';
  }
}

/**
 * Zwraca listę opcji wyboru grupy wiekowej z uwzględnieniem odmiany gramatycznej.
 */
export function getAgeGroupOptions(addressForm?: 'male' | 'female' | string | null): Array<{
  id: AgeGroup;
  label: string;
  shortLabel: string;
}> {
  const isFemale = addressForm === 'female';
  return [
    {
      id: 'child',
      label: 'Dziecko (4–12)',
      shortLabel: 'Dziecko'
    },
    {
      id: 'teen',
      label: isFemale ? 'Nastolatka (13–18)' : 'Nastolatek (13–18)',
      shortLabel: isFemale ? 'Nastolatka' : 'Nastolatek'
    },
    {
      id: 'student',
      label: isFemale ? 'Studentka (19–25)' : 'Student (19–25)',
      shortLabel: isFemale ? 'Studentka' : 'Student'
    },
    {
      id: 'adult',
      label: isFemale ? 'Dorosła (26–59)' : 'Dorosły (26–59)',
      shortLabel: isFemale ? 'Dorosła' : 'Dorosły'
    },
    {
      id: 'senior',
      label: isFemale ? 'Seniorka (60+)' : 'Senior (60+)',
      shortLabel: isFemale ? 'Seniorka' : 'Senior'
    }
  ];
}
