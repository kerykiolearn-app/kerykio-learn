import React, { useState, useEffect } from 'react';
import { UserProfile, TutorSettings } from '../../types';
import { profileService } from '../../services/profileService';
import { soundEffects } from '../../utils/soundEffects';
import {
  Sparkles,
  BookOpen,
  ArrowRight,
  ArrowLeft,
  Check,
  Zap,
  Target,
  CheckCircle2,
  AlertCircle,
  GraduationCap,
  Shield,
  X,
  Plus,
  Trash2,
  User,
  Settings,
  Lightbulb,
  Gauge,
  Layers
} from 'lucide-react';

interface TutorSetupModalProps {
  isOpen: boolean;
  onComplete: () => void;
  onClose?: () => void;
  profile?: UserProfile;
  onUpdateProfile?: (newProfile: UserProfile) => void;
}

const STEP_TITLES = [
  'Czego chcesz się uczyć z Mayą',
  'Twój cel nauki z Mayą',
  'Styl pedagogiczny',
  'Korekta błędów',
  'Tempo i poziom trudności',
  'O Tobie dla Maya'
];

export const TutorSetupModal: React.FC<TutorSetupModalProps> = ({
  isOpen,
  onComplete,
  onClose,
  profile: propProfile,
  onUpdateProfile
}) => {
  const isMandatory = !propProfile?.mayaConfigured && !propProfile?.tutorSettings?.configured;
  const [step, setStep] = useState<number>(1);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [progressText, setProgressText] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  // Przedmioty zsynchronizowane automatycznie z profilem użytkownika
  const [tutorLeadingSubjects, setTutorLeadingSubjects] = useState<string[]>([]);
  const [tutorProgramSubjects, setTutorProgramSubjects] = useState<string[]>([]);

  // Krok 1: Czego chcesz się uczyć z Mayą / Co chcesz rozwijać
  const [tutorFocusSubjects, setTutorFocusSubjects] = useState<string[]>([]);
  const [customFocusSubjectInput, setCustomFocusSubjectInput] = useState<string>('');

  // Krok 2: Twój cel nauki z Mayą
  const [selectedMayaGoals, setSelectedMayaGoals] = useState<string[]>([]);
  const [customMayaGoalInput, setCustomMayaGoalInput] = useState<string>('');
  const [customMayaGoals, setCustomMayaGoals] = useState<string[]>([]);

  // Krok 3: Styl pedagogiczny Tutora Maya
  const [pedagogicalStyle, setPedagogicalStyle] = useState<
    'auto' | 'mentor' | 'peer' | 'exam' | 'discovery'
  >('auto');

  // Krok 4: Sposób korygowania błędów (4 opcje)
  const [errorCorrection, setErrorCorrection] = useState<
    'auto' | 'gentle' | 'rule' | 'discovery'
  >('auto');

  // Krok 5: Połączone tempo nauki Tutora i poziom trudności
  const [tutorPace, setTutorPace] = useState<
    'auto' | 'calm' | 'standard' | 'intensive'
  >('auto');
  const [difficultyLevel, setDifficultyLevel] = useState<
    'adaptive' | 'intermediate' | 'advanced'
  >('adaptive');

  // Krok 6: Informacja opcjonalna dla Maya
  const [aboutUserForMaya, setAboutUserForMaya] = useState<string>('');

  // Wykrywanie dorosłego lub samouka
  const currentProf = propProfile || profileService.getProfile();
  const isAdultOrSelfLearner = Boolean(
    currentProf?.ageGroup === 'adult' ||
    currentProf?.ageGroup === 'student' ||
    currentProf?.ageGroup === 'senior' ||
    currentProf?.educationLevel === 'higher' ||
    currentProf?.educationLevel === 'self_taught' ||
    currentProf?.educationLevel === 'self_paced' ||
    currentProf?.educationLevel === 'adult_learner' ||
    (typeof currentProf?.age === 'number' && currentProf.age >= 19)
  );

  // Synchronizacja wstępna z istniejącym profilem użytkownika
  useEffect(() => {
    if (isOpen) {
      const p = propProfile || profileService.getProfile();
      if (p) {
        // Krok 1: Przedmioty, którymi się interesujesz i które lubisz
        const initialLeading =
          (p.tutorSettings?.tutorInterestedSubjects && p.tutorSettings.tutorInterestedSubjects.length > 0 ? p.tutorSettings.tutorInterestedSubjects : null) ||
          (p.interestedSubjects && p.interestedSubjects.length > 0 ? p.interestedSubjects : null) ||
          (p.tutorSettings?.leadingSubjects && p.tutorSettings.leadingSubjects.length > 0 ? p.tutorSettings.leadingSubjects : null) ||
          (p.leadingSubjects && p.leadingSubjects.length > 0 ? p.leadingSubjects : null) ||
          (p.interests && p.interests.length > 0 ? p.interests : null) ||
          [];
        if (initialLeading.length > 0) {
          setTutorLeadingSubjects(initialLeading);
        }

        // Krok 2: Przedmioty w Twoim programie nauczania lub których sam się uczysz
        const initialProgram =
          (p.tutorSettings?.tutorProgramSubjects && p.tutorSettings.tutorProgramSubjects.length > 0 ? p.tutorSettings.tutorProgramSubjects : null) ||
          (p.programSubjects && p.programSubjects.length > 0 ? p.programSubjects : null) ||
          (p.tutorSettings?.subjects && p.tutorSettings.subjects.length > 0 ? p.tutorSettings.subjects : null) ||
          (p.subjects && p.subjects.length > 0 ? p.subjects : null) ||
          [];
        if (initialProgram.length > 0) {
          setTutorProgramSubjects(initialProgram);
        }

        // Krok 1: Czego chcesz się uczyć z Mayą / focusAreas
        if (p.tutorSettings?.focusAreas?.length) {
          setTutorFocusSubjects(p.tutorSettings.focusAreas);
        } else if (p.tutorSettings?.developmentAreas?.length) {
          setTutorFocusSubjects(p.tutorSettings.developmentAreas);
        } else if (initialLeading.length > 0) {
          setTutorFocusSubjects(initialLeading.slice(0, 3));
        } else if (initialProgram.length > 0) {
          setTutorFocusSubjects(initialProgram.slice(0, 3));
        }

        // Krok 4: Cele edukacyjne
        if (p.tutorSettings?.learningGoals?.length) {
          setSelectedMayaGoals(p.tutorSettings.learningGoals);
          setCustomMayaGoals(p.tutorSettings.learningGoals);
        } else if (p.goals?.length) {
          setSelectedMayaGoals(p.goals);
        }

        // Krok 5-8: Parametry dydaktyczne
        if (p.tutorSettings?.pedagogicalStyle) {
          setPedagogicalStyle(p.tutorSettings.pedagogicalStyle as any);
        }
        if (p.tutorSettings?.correctionStyle) {
          setErrorCorrection(p.tutorSettings.correctionStyle as any);
        }
        if (p.tutorSettings?.pace) {
          setTutorPace(p.tutorSettings.pace as any);
        }
        if (p.tutorSettings?.difficultyLevel) {
          const diff = p.tutorSettings.difficultyLevel;
          setDifficultyLevel(diff === 'medium' ? 'intermediate' : diff === 'advanced' ? 'advanced' : 'adaptive');
        }
        if (p.tutorSettings?.aboutUser) {
          setAboutUserForMaya(p.tutorSettings.aboutUser);
        }
      }
    }
  }, [isOpen, propProfile]);

  if (!isOpen) return null;

  // Sugestie przedmiotów pobrane i zsynchronizowane z profilu Kerykio Learn
  const userSubjectSuggestions = Array.from(
    new Set([...tutorProgramSubjects, ...tutorLeadingSubjects])
  );

  const popularFocusAreas = [
    'Algorytmika i pisanie czystego kodu',
    'Praktyczna konwersacja w języku obcym',
    'Rozwiązywanie trudnych zadań analitycznych',
    'Zrozumienie skomplikowanych teorii krok po kroku',
    'Przygotowanie do egzaminu, matury lub certyfikatu',
    'Rozwój myślenia krytycznego i logicznego',
    'Sztuczna inteligencja i uczenie maszynowe',
    'Pisanie wypracowań, esejów i argumentacja',
    'Podstawy finansów, inwestowania i biznesu',
    'Matematyka wyższa i modelowanie',
    'Projektowanie i architektura oprogramowania',
    'Metody efektywnej nauki i zapamiętywania'
  ];

  const popularMayaGoals = [
    'Zrozumienie bieżącego materiału ze szkoły, uczelni lub kursów',
    'Przygotowanie do ważnego egzaminu (matura, ósmoklasista, certyfikat)',
    'Systematyczne powtórki i utrwalanie wiedzy przed testami',
    'Przebranżowienie, awans lub zdobycie nowych kompetencji zawodowych',
    'Codzienny trening intelektualny, poszerzanie horyzontów i erudycja',
    'Rozwijanie pasji naukowej, udział w konkursach i olimpiadach',
    'Bezstresowe rozwiązywanie trudnych zadań i problemów logicznych',
    'Opanowanie biegłości językowej i swobody konwersacyjnej'
  ];

  const quickGoalSuggestions = [
    '🚀 Szybkie powtórki 15 min dziennie',
    '🗣️ Przełamanie bariery językowej',
    '💡 Nauka od zera nowego tematu',
    '💻 Praktyczne projekty do portfolio',
    '📈 Lepsze oceny i wyższa średnia',
    '🎓 Zdany egzamin z wyróżnieniem',
    '🧠 Trening myślenia analitycznego',
    '⚡ Solidne fundamenty pod studia',
    '💼 Przygotowanie do rozmowy rekrutacyjnej'
  ];

  // Krok 3 metody
  const toggleFocusSubject = (s: string) => {
    setTutorFocusSubjects((prev) =>
      prev.includes(s) ? prev.filter((item) => item !== s) : [...prev, s]
    );
  };

  const handleAddCustomFocusSubject = () => {
    const val = customFocusSubjectInput.trim();
    if (val && !tutorFocusSubjects.includes(val)) {
      setTutorFocusSubjects((prev) => [...prev, val]);
      setCustomFocusSubjectInput('');
    }
  };

  // Krok 4 metody (Multi-select celów nauki z Mayą)
  const toggleMayaGoal = (g: string) => {
    soundEffects.play('click');
    setSelectedMayaGoals((prev) =>
      prev.includes(g) ? prev.filter((item) => item !== g) : [...prev, g]
    );
  };

  const handleAddCustomMayaGoal = () => {
    const val = customMayaGoalInput.trim();
    if (val) {
      if (!customMayaGoals.includes(val)) {
        setCustomMayaGoals((prev) => [...prev, val]);
      }
      if (!selectedMayaGoals.includes(val)) {
        setSelectedMayaGoals((prev) => [...prev, val]);
      }
      setCustomMayaGoalInput('');
    }
  };

  const handleSelectQuickGoal = (suggestion: string) => {
    soundEffects.play('click');
    const cleanText = suggestion.replace(/^[^\w\s\u00C0-\u017F]+\s*/, '');
    if (!customMayaGoals.includes(cleanText)) {
      setCustomMayaGoals((prev) => [...prev, cleanText]);
    }
    if (!selectedMayaGoals.includes(cleanText)) {
      setSelectedMayaGoals((prev) => [...prev, cleanText]);
    } else {
      setSelectedMayaGoals((prev) => prev.filter((item) => item !== cleanText));
    }
  };

  // Walidacja obowiązkowych kroków personalizacji (6 kroków)
  const canGoNext = (): boolean => {
    if (step === 1) return tutorFocusSubjects.length >= 1;
    if (step === 2) return selectedMayaGoals.length >= 1 || customMayaGoals.length >= 1;
    return true;
  };

  const handleNext = () => {
    if (!canGoNext()) {
      soundEffects.play('notification');
      return;
    }
    soundEffects.play('nav');
    setStep((s) => Math.min(s + 1, 6));
  };

  const handlePrev = () => {
    soundEffects.play('nav');
    setStep((s) => Math.max(s - 1, 1));
  };

  const handleFinish = async () => {
    setIsLoading(true);
    setError(null);
    setProgress(0);
    setProgressText('Inicjalizacja persony edukacyjnej Maya...');
    soundEffects.play('pop');

    const allMayaGoals = Array.from(new Set([...selectedMayaGoals, ...customMayaGoals]));

    const tutorSettingsConfig: TutorSettings = {
      tutorName: 'Maya',
      subject: tutorLeadingSubjects[0] || 'Informatyka',
      subjects:
        tutorProgramSubjects.length > 0
          ? tutorProgramSubjects
          : ['Informatyka', 'Matematyka'],
      tutorProgramSubjects:
        tutorProgramSubjects.length > 0
          ? tutorProgramSubjects
          : ['Informatyka', 'Matematyka'],
      tutorInterestedSubjects: tutorLeadingSubjects,
      leadingSubjects: tutorLeadingSubjects,
      focusAreas: tutorFocusSubjects,
      developmentAreas: tutorFocusSubjects,
      customSubject: tutorLeadingSubjects.slice(1).join(', '),
      difficultyLevel:
        difficultyLevel === 'adaptive'
          ? 'auto'
          : difficultyLevel === 'intermediate'
          ? 'medium'
          : 'advanced',
      pedagogicalStyle: pedagogicalStyle,
      correctionStyle: errorCorrection,
      pace: tutorPace,
      activeTone: 'friendly',
      learningGoals:
        allMayaGoals.length > 0
          ? allMayaGoals
          : ['Systematyczne powtórki i utrwalanie wiedzy'],
      voiceId: 'female-01',
      aboutUser: aboutUserForMaya,
      configured: true
    };

    try {
      // Płynna animacja od 0% do 85%
      for (let p = 1; p <= 85; p += 2) {
        setProgress(p);
        if (p === 25) setProgressText('Konfiguracja bazy wiedzy i preferencji dydaktycznych...');
        if (p === 55) setProgressText('Strojenie głosu i parametrów mowy ElevenLabs / TTS...');
        if (p === 75) setProgressText('Kalibracja modelu konwersacyjnego Tutora Maya...');
        await new Promise((r) => setTimeout(r, 22));
      }

      // Bezpieczny zapis profilu i synchronizacja zainteresowań oraz trwałego ID
      const current = propProfile || profileService.getProfile();
      const updatedInterests = Array.from(
        new Set([...(current?.interests || []), ...tutorLeadingSubjects])
      );
      const updatedSubjects = Array.from(
        new Set([...(current?.subjects || []), ...tutorProgramSubjects])
      );
      const updatedProgramSubjects = Array.from(
        new Set([...(current?.programSubjects || []), ...tutorProgramSubjects])
      );
      const updatedInterestedSubjects = Array.from(
        new Set([...(current?.interestedSubjects || []), ...tutorLeadingSubjects])
      );
      const updatedGoals = Array.from(
        new Set([...(current?.goals || []), ...allMayaGoals])
      );

      const updatedProfileData: UserProfile = {
        ...current,
        programSubjects: tutorProgramSubjects.length > 0 ? tutorProgramSubjects : updatedProgramSubjects,
        interestedSubjects: tutorLeadingSubjects.length > 0 ? tutorLeadingSubjects : updatedInterestedSubjects,
        mainSubject: tutorProgramSubjects[0] || current?.mainSubject || tutorLeadingSubjects[0] || '',
        interests: updatedInterests,
        subjects: updatedSubjects,
        leadingSubjects: tutorLeadingSubjects.length > 0 ? tutorLeadingSubjects : (current?.leadingSubjects || []),
        goals: updatedGoals,
        tutorSettings: tutorSettingsConfig,
        mayaConfigured: true,
        isPersonalized: true
      };

      await profileService.saveProfile(updatedProfileData);
      if (onUpdateProfile) {
        onUpdateProfile(updatedProfileData);
      }

      // Płynne dokończenie od 85% do 100% po pomyślnym potwierdzeniu zapisu
      for (let p = 86; p <= 100; p += 2) {
        setProgress(p);
        await new Promise((r) => setTimeout(r, 25));
      }

      setProgress(100);
      setProgressText('Środowisko Tutora Maya jest gotowe!');
      soundEffects.play('generationComplete');

      await new Promise((r) => setTimeout(r, 700));
      setIsLoading(false);
      onComplete();
    } catch (err: any) {
      console.error('Błąd konfiguracji Maya:', err);
      setError('Wystąpił problem podczas zapisywania profilu Tutora. Spróbuj ponownie.');
      setIsLoading(false);
    }
  };

  // Ekran ładowania (inicjalizacji)
  if (isLoading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/50 backdrop-blur-[20px] animate-fadeIn">
        <div className="relative w-full max-w-lg rounded-3xl bg-slate-900/50 border border-indigo-500/30 shadow-2xl p-6 sm:p-8 space-y-6 text-center backdrop-blur-[20px]">
          <div className="relative h-32 flex items-center justify-center">
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <Settings
                className={`w-28 h-28 text-indigo-500/20 ${progress >= 100 ? 'text-emerald-500/20' : 'animate-spin'}`}
                style={{ animationDuration: '9s' }}
              />
            </div>

            <div className="relative w-20 h-20 rounded-2xl bg-indigo-600/30 border border-indigo-400/40 flex items-center justify-center shadow-2xl shadow-indigo-600/30 backdrop-blur-[20px] z-10">
              <BookOpen className={`w-9 h-9 ${progress >= 100 ? 'text-emerald-400' : 'text-indigo-300 animate-pulse'}`} />
              {progress >= 100 && (
                <div className="absolute -bottom-2 -right-2 p-1.5 rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-500/40 animate-bounce">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              )}
            </div>

            <div className="absolute -top-1 -right-2 p-2 rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 shadow-md animate-bounce" style={{ animationDuration: '2.5s' }}>
              <GraduationCap className="w-4 h-4" />
            </div>
            <div className="absolute -top-2 -left-1 p-1.5 rounded-lg bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 shadow-sm animate-pulse">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
          </div>

          <div className="space-y-2 max-w-sm mx-auto">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400 animate-pulse" />
              <span>{progress >= 100 ? 'Tutor Maya jest gotowa!' : 'Kalibracja persony dydaktycznej'}</span>
            </div>
            <h3 className="text-xl font-bold text-white tracking-tight">Personalizacja Tutora Maya</h3>
            <p className="text-xs text-slate-300 leading-relaxed font-medium min-h-[1.5rem]">{progressText}</p>
          </div>

          <div className="w-full max-w-sm mx-auto space-y-2">
            <div className="flex justify-between items-center text-xs">
              <span className="text-slate-400 font-medium">Postęp inicjalizacji</span>
              <span className={`font-bold font-mono ${progress >= 100 ? 'text-emerald-400' : 'text-indigo-400'}`}>
                {progress}%
              </span>
            </div>

            <div className="w-full bg-slate-950/50 rounded-full h-3 p-0.5 border border-white/10 overflow-hidden shadow-inner backdrop-blur-[20px]">
              <div
                className="h-full bg-indigo-500 rounded-full transition-all duration-75 shadow-lg shadow-indigo-500/50"
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="h-5 flex items-center justify-center text-xs font-mono font-bold">
              {progress >= 100 ? (
                <span className="text-emerald-400 animate-fadeIn">100% — Środowisko Tutora Maya jest w pełni gotowe!</span>
              ) : (
                <span className="text-purple-300/80 text-[11px] animate-pulse">Trwa zapisywanie i kalibracja Tutora...</span>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/50 backdrop-blur-[20px] animate-fadeIn">
      {/* Kontener całości z układem pływających kapsułek i odstępami */}
      <div className="relative w-full max-w-2xl max-h-[96dvh] flex flex-col items-center gap-3">
        {/* ========================================================================= */}
        {/* 1. ODDZIELNA PŁYWAJĄCA KAPSUŁKA NAGŁÓWKA ORAZ PŁYWAJĄCY PRZYCISK 'X' */}
        {/* ========================================================================= */}
        <div className="w-full flex items-center justify-between gap-2.5 shrink-0">
          <div className="flex-1 flex items-center justify-between px-4 sm:px-6 py-2.5 sm:py-3 rounded-2xl sm:rounded-full bg-slate-900/50 border border-white/10 shadow-xl backdrop-blur-[20px]">
            <div className="flex items-center space-x-3">
              <div className="w-8 h-8 rounded-xl sm:rounded-full bg-indigo-600/30 border border-indigo-400/30 flex items-center justify-center shadow-md shadow-indigo-600/20 text-indigo-300 shrink-0">
                <Sparkles className="w-4 h-4 animate-pulse" />
              </div>
              <div className="flex items-center gap-2">
                <h2 className="text-xs sm:text-sm font-bold text-white tracking-tight">
                  Konfiguracja Tutora Maya
                </h2>
                <span className="hidden sm:inline-block px-2 py-0.5 rounded-full text-[9px] font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                  Persona AI
                </span>
              </div>
            </div>
          </div>

          {/* Pływający swobodnie przycisk 'X' w kółku z efektem translucyt obok nagłówka */}
          {onClose && (
            <button
              type="button"
              onClick={() => {
                soundEffects.play('popupClose');
                onClose();
              }}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-900/50 hover:bg-slate-800/70 border border-white/15 text-slate-300 hover:text-white shadow-xl backdrop-blur-[20px] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title="Zamknij konfigurację"
              aria-label="Zamknij konfigurację"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* ========================================================================= */}
        {/* 2. ODDZIELNA PŁYWAJĄCA KAPSUŁKA STEPPERA: NUMERKI W KÓŁKACH I PROCENTY OBOK ÓSEMKI */}
        {/* ========================================================================= */}
        <div className="w-full px-4 sm:px-6 py-2.5 sm:py-3 rounded-2xl sm:rounded-full bg-slate-900/50 border border-white/10 shadow-xl backdrop-blur-[20px] shrink-0">
          <div className="relative flex items-center justify-between w-full">
            <div
              className="absolute h-1 -translate-y-1/2 top-1/2 z-0 pointer-events-none"
              style={{ left: '12px', right: '48px' }}
            >
              <div className="w-full h-full bg-slate-800 rounded-full" />
              <div
                className="absolute top-0 left-0 h-full bg-emerald-500 rounded-full transition-all duration-500 ease-out shadow-sm shadow-emerald-500/50"
                style={{ width: `${((step - 1) / 5) * 100}%` }}
              />
            </div>

            <div className="flex-1 flex items-center justify-between mr-2">
              {[1, 2, 3, 4, 5, 6].map((s) => {
                const isCompleted = s < step;
                const isCurrent = s === step;
                return (
                  <div key={s} className="relative z-10 flex flex-col items-center">
                    <div
                      className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center font-bold text-[11px] sm:text-xs transition-all duration-300 ${
                        isCompleted
                          ? 'bg-emerald-500 text-white shadow-md shadow-emerald-500/30'
                          : isCurrent
                          ? 'bg-purple-600 text-white ring-4 ring-purple-500/30 scale-110 shadow-lg shadow-purple-600/40'
                          : 'bg-slate-900 border border-slate-700 text-slate-500'
                      }`}
                    >
                      {isCompleted ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : s}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Procenty przeniesione obok szóstki */}
            <span className="font-mono text-emerald-400 font-bold text-xs sm:text-sm pl-1.5 shrink-0 select-none">
              {Math.round(((step - 1) / 5) * 100)}%
            </span>
          </div>
        </div>

        {/* Komunikat o błędzie */}
        {error && (
          <div className="w-full p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center space-x-2 shrink-0">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* ========================================================================= */}
        {/* 3. GŁÓWNA PŁYWAJĄCA KAPSUŁKA CONTENTU (PRZEWIJANA WEWNĄTRZ) */}
        {/* ========================================================================= */}
        <div className="w-full flex-1 min-h-0 rounded-3xl bg-slate-900/50 border border-white/10 shadow-2xl backdrop-blur-[20px] p-5 sm:p-6 overflow-y-auto no-scrollbar">
          {/* Krok 1: Czego chcesz się uczyć z Mayą / Co chcesz rozwijać */}
          {step === 1 && (
            <div className="space-y-4 animate-fadeIn">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                  <Layers className="w-4 h-4 text-purple-400" />
                  <span>Czego chcesz się uczyć z Mayą i co chcesz rozwijać?</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  {isAdultOrSelfLearner
                    ? 'Jako dorosły samouk lub student wskaż tematy, kompetencje i zagadnienia, na których Maya ma się bezpośrednio skupiać.'
                    : 'Wskaż konkretne tematy, umiejętności i wyzwania, na których Maya ma koncentrować wspólne lekcje.'}
                </p>
              </div>

              {/* Sugestie z Twoich przedmiotów w Kerykio Learn */}
              {userSubjectSuggestions.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-indigo-300 uppercase tracking-wider block">
                    Twoje przedmioty z Kerykio Learn (kliknij, aby rozwijać z Mayą):
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {userSubjectSuggestions.map((subj) => {
                      const isSelected = tutorFocusSubjects.includes(subj);
                      return (
                        <button
                          key={subj}
                          type="button"
                          onClick={() => toggleFocusSubject(subj)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-purple-600 text-white border-purple-500 shadow-md font-semibold'
                              : 'bg-indigo-950/40 text-indigo-200 border-indigo-800/60 hover:bg-indigo-900/50'
                          }`}
                        >
                          {subj}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {popularFocusAreas.map((area) => {
                  const isSelected = tutorFocusSubjects.includes(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => toggleFocusSubject(area)}
                      className={`px-3 py-2 rounded-xl text-xs font-medium border transition-all text-left cursor-pointer ${
                        isSelected
                          ? 'bg-purple-600 text-white border-purple-500 shadow-md font-semibold'
                          : 'bg-slate-900/40 text-slate-300 border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      {area}
                    </button>
                  );
                })}
              </div>

              {/* Dodawanie własnego obszaru skupienia */}
              <div className="space-y-2 pt-1">
                <label className="text-xs font-semibold text-slate-300 block">
                  Wpisz własny temat lub umiejętność, którą chcesz rozwijać z Mayą:
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customFocusSubjectInput}
                    onChange={(e) => setCustomFocusSubjectInput(e.target.value)}
                    onKeyDown={(e) =>
                      e.key === 'Enter' &&
                      (e.preventDefault(), handleAddCustomFocusSubject())
                    }
                    placeholder="np. Przygotowanie do rozmowy rekrutacyjnej, Projekt z Machine Learning..."
                    className="flex-1 px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomFocusSubject}
                    disabled={!customFocusSubjectInput.trim()}
                    className="px-4 py-2 bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer transition-all"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Dodaj</span>
                  </button>
                </div>
              </div>

              {/* Wybrane tagi skupienia */}
              {tutorFocusSubjects.length > 0 && (
                <div className="p-3 rounded-2xl bg-purple-950/20 border border-purple-500/20 space-y-1.5">
                  <span className="text-[11px] font-semibold text-purple-300 uppercase tracking-wider block">
                    Wybrane obszary skupienia i rozwoju z Mayą ({tutorFocusSubjects.length}):
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {tutorFocusSubjects.map((item) => (
                      <span
                        key={item}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-500/20 border border-purple-400/30 text-purple-200 text-xs font-medium"
                      >
                        <span>{item}</span>
                        <button
                          type="button"
                          onClick={() => toggleFocusSubject(item)}
                          className="hover:text-rose-400 transition-colors ml-0.5 cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Krok 2: Twój cel nauki z Mayą */}
          {step === 2 && (
            <div className="space-y-4 animate-fadeIn">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                    <Target className="w-4 h-4 text-purple-400" />
                    <span>Twój cel nauki z Mayą</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Wybierz jeden lub kilka celów. Maya skalibruje swój rygor dydaktyczny, dociekliwość pytań i podejście motywacyjne.
                  </p>
                </div>
                {selectedMayaGoals.length > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-purple-500/20 text-purple-300 border border-purple-400/30">
                    Wybrane: {selectedMayaGoals.length}
                  </span>
                )}
              </div>

              <div className="space-y-2">
                {popularMayaGoals.map((g) => {
                  const isSelected = selectedMayaGoals.includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => toggleMayaGoal(g)}
                      className={`w-full p-3.5 rounded-2xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-purple-600/30 text-white border-purple-500 font-semibold ring-1 ring-purple-500/50'
                          : 'bg-slate-900/40 text-slate-300 border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      <span className="text-xs">{g}</span>
                      {isSelected && <Check className="w-4 h-4 text-emerald-400 shrink-0 ml-2" />}
                    </button>
                  );
                })}

                {/* Własne cele Maya */}
                {customMayaGoals.map((g) => {
                  const isSelected = selectedMayaGoals.includes(g);
                  return (
                    <div
                      key={g}
                      className={`w-full p-3.5 rounded-2xl border flex items-center justify-between transition-all ${
                        isSelected
                          ? 'bg-purple-600/30 text-white border-purple-500 font-semibold ring-1 ring-purple-500/50'
                          : 'bg-slate-900/40 text-slate-300 border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleMayaGoal(g)}
                        className="flex-1 text-left flex items-center justify-between pr-2 cursor-pointer"
                      >
                        <span className="text-xs">{g}</span>
                        {isSelected && <Check className="w-4 h-4 text-emerald-400 shrink-0 ml-2" />}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCustomMayaGoals((prev) => prev.filter((item) => item !== g));
                          setSelectedMayaGoals((prev) => prev.filter((item) => item !== g));
                        }}
                        className="p-1 hover:text-rose-400 text-slate-500 hover:bg-rose-500/10 rounded-lg transition-colors ml-2 cursor-pointer"
                        title="Usuń"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}

                {/* Pole wpisywania własnego celu */}
                <div className="pt-2 space-y-2.5">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customMayaGoalInput}
                      onChange={(e) => setCustomMayaGoalInput(e.target.value)}
                      onKeyDown={(e) =>
                        e.key === 'Enter' &&
                        (e.preventDefault(), handleAddCustomMayaGoal())
                      }
                      placeholder="Wpisz własny cel nauki z Mayą..."
                      className="flex-1 px-3.5 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomMayaGoal}
                      disabled={!customMayaGoalInput.trim()}
                      className="px-4 py-2 bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white rounded-xl text-xs font-semibold flex items-center space-x-1 cursor-pointer transition-all"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Dodaj</span>
                    </button>
                  </div>

                  {/* Małe kapsułki z proponowanymi celami do szybkiego wyboru - jednolite kolory ikonek */}
                  <div className="space-y-1.5 pt-1">
                    <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider flex items-center gap-1.5">
                      <Lightbulb className="w-3 h-3 text-amber-400" />
                      <span>Szybkie propozycje celów (kliknij, aby wybrać):</span>
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {quickGoalSuggestions.map((suggestion) => {
                        const cleanText = suggestion.replace(/^[^\w\s\u00C0-\u017F]+\s*/, '');
                        const isSelected = selectedMayaGoals.includes(cleanText);
                        return (
                          <button
                            key={suggestion}
                            type="button"
                            onClick={() => handleSelectQuickGoal(suggestion)}
                            className={`px-3 py-1.5 rounded-full text-[11px] font-medium border transition-all cursor-pointer flex items-center gap-1.5 ${
                              isSelected
                                ? 'bg-purple-600/40 text-white border-purple-400 shadow-sm font-semibold ring-1 ring-purple-400/40'
                                : 'bg-slate-900/60 text-slate-300 border-white/10 hover:border-purple-400/40 hover:text-white hover:bg-slate-800/80'
                            }`}
                          >
                            <span className="w-3.5 h-3.5 rounded-full bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-purple-300 flex-shrink-0">
                              <Target className="w-2.5 h-2.5 text-purple-400" />
                            </span>
                            <span>{cleanText}</span>
                            {isSelected && <Check className="w-3 h-3 text-emerald-400 shrink-0 ml-0.5" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Krok 3: Styl pedagogiczny Tutora Maya */}
          {step === 3 && (
            <div className="space-y-4 animate-fadeIn">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                  <GraduationCap className="w-4 h-4 text-purple-400" />
                  <span>Styl pedagogiczny Tutora Maya</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Wybierz preferowany styl prowadzenia dialogu dydaktycznego przez Mayę.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {[
                  {
                    id: 'auto',
                    label: 'Automatyczny (Domyślny)',
                    desc: 'Maya dynamicznie dopasowuje styl do tematu i Twoich postępów'
                  },
                  {
                    id: 'mentor',
                    label: 'Mentorski i motywujący',
                    desc: 'Ciepłe wsparcie, budowanie wiary w siebie i cierpliwe prowadzenie'
                  },
                  {
                    id: 'peer',
                    label: 'Partnerski i koleżeński',
                    desc: 'Równy z równym, luźniejszy język, partnerska wymiana myśli'
                  },
                  {
                    id: 'exam',
                    label: 'Egzaminacyjny i rygorystyczny',
                    desc: 'Konkret, nacisk na kryteria egzaminacyjne i precyzję słownictwa'
                  },
                  {
                    id: 'discovery',
                    label: 'Sokratejski i odkrywczy',
                    desc: 'Zadawanie pytań naprowadzających, motywowanie do samodzielnego myślenia'
                  }
                ].map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setPedagogicalStyle(st.id as any)}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      pedagogicalStyle === st.id
                        ? 'bg-purple-600/30 text-white border-purple-500 ring-2 ring-purple-500/40 font-semibold'
                        : 'bg-slate-900/40 text-slate-300 border-slate-800 hover:bg-slate-800'
                    }`}
                  >
                    <div className="text-xs font-bold text-white flex items-center justify-between">
                      <span>{st.label}</span>
                      {st.id === 'auto' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-400/30">
                          Domyślny
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 leading-snug">{st.desc}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Krok 4: Sposób korygowania błędów */}
          {step === 4 && (
            <div className="space-y-4 animate-fadeIn">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                  <Shield className="w-4 h-4 text-purple-400" />
                  <span>Sposób korygowania błędów</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Wybierz, jak Maya powinna reagować, gdy popełnisz błąd w rozumowaniu.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {[
                  {
                    id: 'auto',
                    label: 'Automatyczny (Domyślny)',
                    desc: 'Maya sama dobiera metodę korekty do wagi i charakteru błędu'
                  },
                  {
                    id: 'gentle',
                    label: 'Delikatna wskazówka',
                    desc: 'Sugerowanie miejsca do ponownego sprawdzenia bez wytykania pomyłki'
                  },
                  {
                    id: 'rule',
                    label: 'Konkretna reguła',
                    desc: 'Bezpośrednie wskazanie błędu wraz z regułą teoretyczną i definicją'
                  },
                  {
                    id: 'discovery',
                    label: 'Samodzielne odkrycie',
                    desc: 'Zadanie pytania pomocniczego, które pozwoli Ci samemu dostrzec usterkę'
                  }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setErrorCorrection(opt.id as any)}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      errorCorrection === opt.id
                        ? 'bg-purple-600/30 text-white border-purple-500 ring-2 ring-purple-500/40 font-semibold'
                        : 'bg-slate-900/40 text-slate-300 border-slate-800 hover:bg-slate-800'
                    }`}
                  >
                    <div className="text-xs font-bold text-white flex items-center justify-between">
                      <span>{opt.label}</span>
                      {opt.id === 'auto' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-400/30">
                          Domyślny
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 leading-snug">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Krok 5: Tempo nauki i poziom trudności (POŁĄCZONE W JEDEN KROK) */}
          {step === 5 && (
            <div className="space-y-6 animate-fadeIn">
              {/* Podsekcja A: Tempo nauki */}
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                    <Zap className="w-4 h-4 text-purple-400" />
                    <span>Tempo nauki Tutora Maya</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Reguluje dynamikę przechodzenia do kolejnych zagadnień i objaśnień.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    {
                      id: 'auto',
                      label: 'Automatyczne (Domyślne)',
                      desc: 'Maya stale adaptuje tempo do stopnia zrozumienia materiału'
                    },
                    {
                      id: 'calm',
                      label: 'Spokojne',
                      desc: 'Bez pośpiechu, z dokładnym tłumaczeniem każdego kroku'
                    },
                    {
                      id: 'standard',
                      label: 'Standardowe',
                      desc: 'Zrównoważone tempo z optymalną dynamiką lekcji'
                    },
                    {
                      id: 'intensive',
                      label: 'Intensywne',
                      desc: 'Szybkie tempo, duża dawka wiedzy i wysoka dynamika'
                    }
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTutorPace(opt.id as any)}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                        tutorPace === opt.id
                          ? 'bg-purple-600/30 text-white border-purple-500 ring-2 ring-purple-500/40 font-semibold'
                          : 'bg-slate-900/40 text-slate-300 border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      <div className="text-xs font-bold text-white flex items-center justify-between">
                        <span>{opt.label}</span>
                        {opt.id === 'auto' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-400/30">
                            Domyślne
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Podsekcja B: Poziom trudności */}
              <div className="space-y-3 pt-3 border-t border-white/10">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                    <Gauge className="w-4 h-4 text-emerald-400" />
                    <span>Poziom trudności zadań i pytań</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Maya dopasowuje wyjściowy poziom zadań i stopień złożoności pytań.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      id: 'adaptive',
                      label: 'Adaptacyjny (Domyślny)',
                      desc: 'Reaguje na trafność odpowiedzi i stopień opanowania wiedzy'
                    },
                    {
                      id: 'intermediate',
                      label: 'Średniozaawansowany',
                      desc: 'Solidna podstawa z umiarkowanym poziomem wyzwania'
                    },
                    {
                      id: 'advanced',
                      label: 'Zaawansowany',
                      desc: 'Rozszerzony materiał, ambitne problemy i niuanse'
                    }
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDifficultyLevel(opt.id as any)}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                        difficultyLevel === opt.id
                          ? 'bg-emerald-600/30 text-white border-emerald-500 ring-2 ring-emerald-500/40 font-semibold'
                          : 'bg-slate-900/40 text-slate-300 border-slate-800 hover:bg-slate-800'
                      }`}
                    >
                      <div className="text-xs font-bold text-white flex items-center justify-between">
                        <span>{opt.label}</span>
                        {opt.id === 'adaptive' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                            Domyślny
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Krok 6: Co jeszcze Maya powinna o Tobie wiedzieć (Opcjonalne) */}
          {step === 6 && (
            <div className="space-y-4 animate-fadeIn">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                  <User className="w-4 h-4 text-purple-400" />
                  <span>Co jeszcze Maya powinna o Tobie wiedzieć? (Opcjonalnie)</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Napisz o swoich nawykach nauki, specyficznych trudnościach, stylu myślenia lub celach.
                </p>
              </div>

              <textarea
                value={aboutUserForMaya}
                onChange={(e) => setAboutUserForMaya(e.target.value)}
                placeholder="np. Najlepiej uczę się na praktycznych przykładach z życia codziennego. Czasami potrzebuję więcej czasu na zrozumienie pojęć abstrakcyjnych..."
                rows={4}
                className="w-full px-4 py-3 bg-slate-950/70 border border-slate-700/80 rounded-2xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
              />

              <p className="text-[11px] text-slate-400">
                Te informacje zostaną bezpiecznie zapisane w pamięci długoterminowej Maya i wykorzystane podczas wspólnych lekcji.
              </p>
            </div>
          )}
        </div>

        {/* ========================================================================= */}
        {/* 4. PŁYWAJĄCE PRZYCISKI NAWIGACJI (BEZ TŁA KAPSUŁKI, 50% TRANSLUCENT) */}
        {/* ========================================================================= */}
        <div className="w-full flex items-center justify-between px-1 pt-1 shrink-0 bg-transparent">
          {step > 1 ? (
            <button
              type="button"
              onClick={handlePrev}
              className="flex items-center space-x-2 px-5 py-2.5 rounded-full text-xs font-semibold text-slate-300 hover:text-white bg-slate-900/50 hover:bg-slate-800/70 border border-white/15 backdrop-blur-[20px] shadow-xl transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Wstecz</span>
            </button>
          ) : (
            <div />
          )}

          {step < 6 ? (
            <div className="flex flex-col items-end gap-1 ml-auto">
              <button
                type="button"
                onClick={handleNext}
                disabled={!canGoNext()}
                className="flex items-center space-x-2 px-7 py-2.5 rounded-full text-white text-xs font-bold bg-indigo-600/50 hover:bg-indigo-600/70 border border-indigo-400/40 disabled:opacity-40 disabled:cursor-not-allowed backdrop-blur-[20px] shadow-2xl transition-colors cursor-pointer"
              >
                <span>Dalej</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              {!canGoNext() && (
                <span className="text-[10px] text-amber-300 font-medium">
                  {step === 1 ? 'Wybierz co najmniej 1 obszar do rozwoju' :
                   'Wybierz lub wpisz co najmniej 1 cel nauki'}
                </span>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="flex items-center space-x-2 px-7 py-2.5 rounded-full text-white text-xs font-bold bg-emerald-600/50 hover:bg-emerald-600/70 border border-emerald-400/40 backdrop-blur-[20px] shadow-2xl transition-colors cursor-pointer ml-auto"
            >
              <Sparkles className="w-4 h-4 text-emerald-400" />
              <span>Zakończ konfigurację Tutora Maya</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
