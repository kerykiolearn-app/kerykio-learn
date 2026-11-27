import type { EducationLevel } from '../types/index.ts';

export interface EducationLevelOption {
  id: EducationLevel;
  label: string;
  desc: string;
  category: 'primary' | 'secondary' | 'higher' | 'self_directed';
  dynamicQuestion: string;
  dynamicLabel: string;
  dynamicPlaceholder: string;
  hints?: string[];
}

export const EDUCATION_LEVELS: EducationLevelOption[] = [
  {
    id: 'primary_1_3',
    label: 'Szkoła podstawowa, klasy 1–3',
    desc: 'Edukacja wczesnoszkolna',
    category: 'primary',
    dynamicQuestion: 'Co chciałbyś robić w przyszłości lub czym najbardziej się interesujesz?',
    dynamicLabel: 'Co chciałbyś robić w przyszłości lub czym najbardziej się interesujesz?: *',
    dynamicPlaceholder: 'np. Chcę tworzyć gry, interesuje mnie kosmos, rysowanie...'
  },
  {
    id: 'primary_4_6',
    label: 'Szkoła podstawowa, klasy 4–6',
    desc: 'Klasy 4–6 szkoły podstawowej',
    category: 'primary',
    dynamicQuestion: 'Co chciałbyś robić w przyszłości lub czym najbardziej się interesujesz?',
    dynamicLabel: 'Co chciałbyś robić w przyszłości lub czym najbardziej się interesujesz?: *',
    dynamicPlaceholder: 'np. Tworzenie gier, kosmos, rysowanie, programowanie robotów...'
  },
  {
    id: 'primary_7_8',
    label: 'Szkoła podstawowa, klasy 7–8',
    desc: 'Przygotowanie do egzaminu ósmoklasisty',
    category: 'primary',
    dynamicQuestion: 'Co chciałbyś robić w przyszłości lub czym najbardziej się interesujesz?',
    dynamicLabel: 'Co chciałbyś robić w przyszłości lub czym najbardziej się interesujesz?: *',
    dynamicPlaceholder: 'np. Wybór szkoły średniej, informatyka, biologia, języki...'
  },
  {
    id: 'secondary_lo',
    label: 'Liceum ogólnokształcące',
    desc: 'Profil ogólny i przygotowanie maturalne',
    category: 'secondary',
    dynamicQuestion: 'Jaki profil klasy wybierasz?',
    dynamicLabel: 'Jaki profil klasy wybierasz?: *',
    dynamicPlaceholder: 'np. mat-fiz, mat-chem, bio-chem, humanistyczny, językowy, inny...',
    hints: ['mat-fiz', 'mat-chem', 'bio-chem', 'humanistyczny', 'językowy', 'inny']
  },
  {
    id: 'secondary_tech',
    label: 'Technikum',
    desc: 'Przedmioty zawodowe, techniczne i matura',
    category: 'secondary',
    dynamicQuestion: 'Jaki jest Twój profil, kierunek lub specjalizacja?',
    dynamicLabel: 'Jaki jest Twój profil, kierunek lub specjalizacja?: *',
    dynamicPlaceholder: 'np. Technik informatyk, mechatronik, technik pojazdów, elektronik...'
  },
  {
    id: 'secondary_bran',
    label: 'Szkoła branżowa',
    desc: 'Szkoła branżowa I i II stopnia',
    category: 'secondary',
    dynamicQuestion: 'Jaki jest Twój profil, kierunek lub specjalizacja?',
    dynamicLabel: 'Jaki jest Twój profil, kierunek lub specjalizacja?: *',
    dynamicPlaceholder: 'np. Elektryk, mechanik, stolarz, kucharz...'
  },
  {
    id: 'secondary_zaw',
    label: 'Szkoła zawodowa / zawodówka',
    desc: 'Praktyczna nauka zawodu',
    category: 'secondary',
    dynamicQuestion: 'Jaki jest Twój profil, kierunek lub specjalizacja?',
    dynamicLabel: 'Jaki jest Twój profil, kierunek lub specjalizacja?: *',
    dynamicPlaceholder: 'np. Mechanik samochodowy, monter, fryzjer, ślusarz...'
  },
  {
    id: 'higher',
    label: 'Studia wyższe',
    desc: 'Uczelnia wyższa / uniwersytet / politechnika',
    category: 'higher',
    dynamicQuestion: 'Kierunek studiów, specjalizacja lub dziedzina:',
    dynamicLabel: 'Kierunek studiów, specjalizacja lub dziedzina: *',
    dynamicPlaceholder: 'np. Informatyka, psychologia, medycyna, prawo, zarządzanie...'
  },
  {
    id: 'self_taught',
    label: 'Samouk',
    desc: 'Samodzielne zdobywanie wiedzy i umiejętności',
    category: 'self_directed',
    dynamicQuestion: 'Czego chcesz się nauczyć lub jaką dziedzinę chcesz lepiej poznać?',
    dynamicLabel: 'Czego chcesz się nauczyć lub jaką dziedzinę chcesz lepiej poznać?: *',
    dynamicPlaceholder: 'np. Programowanie w Pythonie, podstawy analizy danych, historia sztuki...'
  },
  {
    id: 'self_paced',
    label: 'Nauka we własnym tempie',
    desc: 'Elastyczny proces nauki dopasowany do Twojego planu',
    category: 'self_directed',
    dynamicQuestion: 'Czego chcesz się nauczyć lub jaką dziedzinę chcesz lepiej poznać?',
    dynamicLabel: 'Czego chcesz się nauczyć lub jaką dziedzinę chcesz lepiej poznać?: *',
    dynamicPlaceholder: 'np. Język hiszpański, matematyka stosowana, finanse osobiste...'
  },
  {
    id: 'adult_learner',
    label: 'Osoba dorosła ucząca się z własnej inicjatywy',
    desc: 'Rozwój osobisty, nowe kwalifikacje lub pasja',
    category: 'self_directed',
    dynamicQuestion: 'Czego chcesz się nauczyć lub jaką dziedzinę chcesz lepiej poznać?',
    dynamicLabel: 'Czego chcesz się nauczyć lub jaką dziedzinę chcesz lepiej poznać?: *',
    dynamicPlaceholder: 'np. Nowy język, sztuczna inteligencja w pracy, przebranżowienie...'
  }
];

export const POPULAR_INTERESTS: string[] = [
  'Sport i aktywność fizyczna',
  'Muzyka, śpiew i instrumenty',
  'Sztuka, rysunek, malarstwo i fotografia',
  'Gry i rozrywka',
  'Filmy, seriale i książki',
  'Nauki przyrodnicze i kosmos',
  'Historia, geografia i podróże',
  'Języki obce',
  'Psychologia i relacje międzyludzkie',
  'Biznes, finanse i przedsiębiorczość',
  'Technologia i informatyka',
  'Motoryzacja i mechanika',
  'Gotowanie i jedzenie',
  'Przyroda, zwierzęta i ekologia',
  'Moda, design i architektura',
  'Majsterkowanie i praktyczne umiejętności',
  'Inne zainteresowania'
];

/**
 * Przykładowa kanoniczna lista przedmiotów do wyboru w programie nauczania i pasjach
 */
export const POPULAR_SCHOOL_SUBJECTS: string[] = [
  'Matematyka',
  'Język polski',
  'Język angielski',
  'Fizyka',
  'Chemia',
  'Biologia',
  'Historia',
  'Geografia',
  'Informatyka / Programowanie',
  'Wiedza o społeczeństwie (WOS)',
  'Język niemiecki',
  'Język hiszpański',
  'Filozofia i etyka',
  'Podstawy przedsiębiorczości / Ekonomia',
  'Muzyka',
  'Sztuka i plastyka'
];

/**
 * Zwraca opcję poziomu edukacji z bezpiecznym mapowaniem wstecznym
 */
export function getEducationLevelOption(level: EducationLevel | string | null | undefined): EducationLevelOption | undefined {
  if (!level) return undefined;
  const match = EDUCATION_LEVELS.find((opt) => opt.id === level);
  if (match) return match;

  // Wsteczna kompatybilność z dawnymi wartościami
  if (level === 'secondary') return EDUCATION_LEVELS.find((opt) => opt.id === 'secondary_lo');
  if (level === 'secondary_specific') return EDUCATION_LEVELS.find((opt) => opt.id === 'secondary_tech');
  if (level === 'other') return EDUCATION_LEVELS.find((opt) => opt.id === 'self_taught');
  if (level === 'auto') return EDUCATION_LEVELS.find((opt) => opt.id === 'self_paced');

  return undefined;
}

/**
 * Zwraca etykietę pola dynamicznego zależnie od etapu edukacji
 */
export function getDynamicContextFieldLabel(level: EducationLevel | string | null | undefined): string {
  const opt = getEducationLevelOption(level);
  if (!opt) return 'Kierunek / profil nauki';
  if (opt.category === 'primary') return 'Marzenia i przyszłe zainteresowania';
  if (opt.id === 'secondary_lo') return 'Profil klasy';
  if (opt.category === 'secondary') return 'Kierunek i specjalizacja';
  if (opt.category === 'higher') return 'Kierunek studiów i dziedzina';
  return 'Obszar samodzielnej nauki';
}
