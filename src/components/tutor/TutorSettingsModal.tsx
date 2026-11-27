import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  UserSettings,
  TutorSettings,
  VoiceSettings,
  UserProfile,
  TutorConversationEngine
} from '../../types';
import { voiceService, OFFICIAL_VOICE_PRESETS } from '../../services/voiceService';
import { profileService } from '../../services/profileService';
import { aiService } from '../../services/aiService';
import { soundEffects } from '../../utils/soundEffects';
import {
  dedupeNormalizedList,
  resolveCanonicalTutorLists,
  syncProfileTutorSettings
} from '../../utils/profileTutorSync';
import { KerykioLogo } from '../common/KerykioLogo';
import {
  Cpu,
  Target,
  Sparkles,
  Play,
  Square,
  Check,
  CheckCircle2,
  X,
  Plus,
  Star,
  GraduationCap,
  Save,
  Loader2,
  BookOpen,
  User,
  Compass,
  Zap,
  Gauge,
  Lock
} from 'lucide-react';

/**
 * Ikona ludzika mówiącego z trzema półłukami dźwiękowymi od ust do brzegu.
 */
export const SpeakingPersonIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M8.5 19v-3.5l1.8.2c1.2.1 2.2-.9 2.2-2.1V8.5A4.5 4.5 0 0 0 3.5 8.5c0 2.4.6 2.8.9 4.2.3 1.1.2 2.2-.1 3.3L3.5 19" />
    <path d="M14.5 10.2a2 2 0 0 1 0 2.8" />
    <path d="M17.2 8.3a4.8 4.8 0 0 1 0 6.6" />
    <path d="M20 6.5a7.8 7.8 0 0 1 0 10.2" />
  </svg>
);

export type TutorModalType = 'engine' | 'voice' | 'personalization' | 'pedagogy';

interface TutorSettingsModalProps {
  isOpen: boolean;
  modalType?: TutorModalType | null;
  onClose: () => void;
  settings: UserSettings;
  onUpdateSettings?: (newSettings: Partial<UserSettings>) => void;
  profile?: UserProfile;
  onUpdateProfile?: (newProfile: UserProfile) => void;
  onSaved?: (message: string) => void;
  isLanguagePracticeActive?: boolean;
}

const LANGUAGE_PRACTICE_ENGINE_LOCK_MESSAGE =
  'Language Practice Tutor korzysta z własnego dedykowanego agenta ElevenLabs. Wyłącz tryb Language Practice (ikona flagi), aby zmienić silnik AI.';

export const TutorSettingsModal: React.FC<TutorSettingsModalProps> = ({
  isOpen,
  modalType = 'engine',
  onClose,
  settings,
  onUpdateSettings,
  profile: initialProfile,
  onUpdateProfile,
  onSaved,
  isLanguagePracticeActive = false
}) => {
  const activeType: TutorModalType = modalType || 'engine';
  const isEngineLocked = Boolean(isLanguagePracticeActive);

  // Stan bieżący Tutora
  const currentTutor = settings.tutorSettings || {
    tutorName: 'Maya',
    subject: '',
    subjects: [],
    conversationEngine: 'kerykio',
    teachingStyle: 'auto',
    errorCorrectionMethod: 'auto',
    learningPace: 'auto',
    difficultyLevel: 'auto',
    learningGoals: []
  };

  const currentVoice: VoiceSettings = settings.voiceSettings || {
    voiceId: 'female-01',
    presetId: 'female-01',
    provider: 'kerykio' as any,
    gender: 'female',
    language: 'pl',
    speed: 1.0,
    rate: 1.0,
    pitch: 1.0,
    volume: 1.0,
    autoPlay: true,
    stability: 0.5,
    similarityBoost: 0.75
  };

  // Stan formularza
  const [engine, setEngine] = useState<TutorConversationEngine>(
    currentTutor.conversationEngine || 'kerykio'
  );
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    currentVoice.presetId || currentVoice.voiceId || 'female-01'
  );
  const [speakRate, setSpeakRate] = useState<number>(settings.speakRate || currentVoice.rate || 1.0);
  const [voiceStability, setVoiceStability] = useState<number>(currentVoice.stability ?? 0.5);

  const [teachingStyle, setTeachingStyle] = useState<string>(currentTutor.teachingStyle || 'auto');
  const [errorCorrection, setErrorCorrection] = useState<string>(
    currentTutor.errorCorrectionMethod || 'auto'
  );
  const [learningPace, setLearningPace] = useState<string>(currentTutor.learningPace || 'auto');
  const [difficultyLevel, setDifficultyLevel] = useState<string>(
    currentTutor.difficultyLevel || 'auto'
  );

  // Przedmioty i cele
  const [focusSubjects, setFocusSubjects] = useState<string[]>([]);
  const [newSubjectInput, setNewSubjectInput] = useState('');
  const [programSubjects, setProgramSubjects] = useState<string[]>([]);
  const [newProgramSubjectInput, setNewProgramSubjectInput] = useState('');
  const [focusAreas, setFocusAreas] = useState<string[]>([]);
  const [newFocusAreaInput, setNewFocusAreaInput] = useState('');
  const [tutorGoals, setTutorGoals] = useState<string[]>([]);
  const [newGoalInput, setNewGoalInput] = useState('');
  const [aboutUser, setAboutUser] = useState<string>('');

  // Próbki głosu & zapisywanie
  const [playingPresetId, setPlayingPresetId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Inicjalizacja stanu
  useEffect(() => {
    if (isOpen) {
      voiceService.markUiInteraction();
      const tut = settings.tutorSettings || ({} as TutorSettings);
      const voi = settings.voiceSettings || ({} as VoiceSettings);
      const prof = initialProfile || profileService.getProfile();

      setEngine(tut.conversationEngine || 'kerykio');
      setSelectedPresetId(voi.presetId || voi.voiceId || 'female-01');
      setSpeakRate(settings.speakRate || voi.rate || 1.0);
      setVoiceStability(voi.stability ?? 0.5);
      setTeachingStyle(tut.pedagogicalStyle || tut.teachingStyle || 'auto');
      setErrorCorrection(tut.correctionStyle || tut.errorCorrectionMethod || 'auto');
      setLearningPace(tut.pace || tut.learningPace || 'auto');
      const rawDiff = tut.difficultyLevel || 'adaptive';
      setDifficultyLevel(rawDiff === 'auto' ? 'adaptive' : rawDiff === 'medium' ? 'intermediate' : rawDiff);

      const canonical = resolveCanonicalTutorLists(prof, tut);
      setFocusSubjects(canonical.interestedSubjects);
      setProgramSubjects(canonical.programSubjects);

      const initialAreas = tut.focusAreas && tut.focusAreas.length > 0
        ? tut.focusAreas
        : tut.developmentAreas || [];
      setFocusAreas(initialAreas);

      setTutorGoals(canonical.goals);

      setAboutUser(tut.aboutUser || '');
    } else {
      voiceService.stopSample();
      setPlayingPresetId(null);
    }
  }, [isOpen, settings, initialProfile]);

  const handleClose = () => {
    voiceService.markUiInteraction();
    soundEffects.play('popupClose');
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const unsub = voiceService.subscribeSample((activeId) => {
      setPlayingPresetId(activeId);
    });
    return () => unsub();
  }, [isOpen, activeType]);

  const handlePlaySample = (presetId: string) => {
    voiceService.markUiInteraction();
    if (voiceService.getActiveSampleId() === presetId || playingPresetId === presetId) {
      voiceService.stopSample();
    } else {
      voiceService.playSample(presetId);
    }
  };

  const handleToggleFocusSubject = (subj: string) => {
    soundEffects.play('click');
    setFocusSubjects((prev) =>
      prev.includes(subj) ? prev.filter((s) => s !== subj) : [...prev, subj]
    );
  };

  const handleAddFocusSubject = () => {
    const clean = newSubjectInput.trim();
    if (!clean) return;
    soundEffects.play('click');
    if (!focusSubjects.some((s) => s.trim().toLowerCase() === clean.toLowerCase())) {
      setFocusSubjects((prev) => [...prev, clean]);
    }
    setNewSubjectInput('');
  };

  const handleToggleProgramSubject = (subj: string) => {
    soundEffects.play('click');
    setProgramSubjects((prev) =>
      prev.includes(subj) ? prev.filter((s) => s !== subj) : [...prev, subj]
    );
  };

  const handleAddProgramSubject = () => {
    const clean = newProgramSubjectInput.trim();
    if (!clean) return;
    soundEffects.play('click');
    if (!programSubjects.some((s) => s.trim().toLowerCase() === clean.toLowerCase())) {
      setProgramSubjects((prev) => [...prev, clean]);
    }
    setNewProgramSubjectInput('');
  };

  const handleToggleGoal = (goal: string) => {
    soundEffects.play('click');
    setTutorGoals((prev) =>
      prev.includes(goal) ? prev.filter((g) => g !== goal) : [...prev, goal]
    );
  };

  const handleAddGoal = () => {
    const clean = newGoalInput.trim();
    if (!clean) return;
    soundEffects.play('click');
    if (!tutorGoals.some((g) => g.trim().toLowerCase() === clean.toLowerCase())) {
      setTutorGoals((prev) => [...prev, clean]);
    }
    setNewGoalInput('');
  };

  const handleSaveAndApply = async () => {
    if (isEngineLocked && activeType === 'engine') {
      return;
    }

    setIsSaving(true);
    soundEffects.play('pop');

    try {
      const effectiveEngine: TutorConversationEngine = isEngineLocked
        ? currentTutor.conversationEngine || 'kerykio'
        : engine;

      if (activeType === 'engine' && !isEngineLocked) {
        const engineCheckResp = await fetch('/api/tutor/engine', {
          method: 'POST',
          headers: aiService.getRequestHeaders(),
          credentials: 'include',
          body: JSON.stringify({
            conversationEngine: effectiveEngine,
            agentMode: isLanguagePracticeActive ? 'MAYA_LANGUAGE_PRACTICE' : 'STANDARD_MAYA'
          })
        });
        const engineCheckData = await engineCheckResp.json().catch(() => ({}));
        if (!engineCheckResp.ok || engineCheckData?.success === false) {
          const errMessage =
            engineCheckData?.message ||
            `Nie udało się aktywować silnika (${engineCheckResp.status}). Zachowano poprzedni silnik.`;
          if (onSaved) {
            onSaved(errMessage);
          }
          return;
        }
      }

      const voiceId = 'iCzRDxXsrROcDYzWimM9';
      const cleanFocusSubjects = dedupeNormalizedList(focusSubjects);
      const cleanProgramSubjects = dedupeNormalizedList(programSubjects);
      const cleanGoals = dedupeNormalizedList(tutorGoals);
      const cleanLeading =
        cleanFocusSubjects.length > 0 ? cleanFocusSubjects : cleanProgramSubjects.slice(0, 2);

      const updatedTutorSettings: TutorSettings = {
        ...currentTutor,
        tutorName: 'Maya',
        conversationEngine: effectiveEngine,
        voiceId,
        subject: cleanFocusSubjects[0] || cleanProgramSubjects[0] || '',
        subjects: cleanProgramSubjects,
        tutorProgramSubjects: cleanProgramSubjects,
        tutorInterestedSubjects: cleanFocusSubjects,
        leadingSubjects: cleanLeading,
        focusAreas: dedupeNormalizedList(focusAreas),
        developmentAreas: dedupeNormalizedList(focusAreas),
        customSubject: cleanFocusSubjects.slice(1).join(', '),
        learningGoals: cleanGoals,
        learningGoal: cleanGoals[0] || '',
        pedagogicalStyle: teachingStyle as any,
        teachingStyle: teachingStyle as any,
        correctionStyle: errorCorrection as any,
        errorCorrectionMethod: errorCorrection as any,
        pace: learningPace as any,
        learningPace: learningPace as any,
        difficultyLevel: difficultyLevel as any,
        aboutUser,
        configured: true
      };

      const updatedVoiceSettings: VoiceSettings = {
        ...currentVoice,
        voiceId,
        presetId: voiceId,
        provider: (effectiveEngine === 'elevenlabs' ? 'elevenlabs' : 'kerykio') as any,
        gender: 'female',
        rate: speakRate,
        speed: speakRate,
        stability: voiceStability
      };

      const currentProf = initialProfile || profileService.getProfile();
      const syncedProf = syncProfileTutorSettings(
        {
          ...currentProf,
          programSubjects: cleanProgramSubjects,
          interestedSubjects: cleanFocusSubjects,
          goals: cleanGoals,
          tutorSettings: updatedTutorSettings,
          mayaConfigured: true,
          isPersonalized: true
        },
        updatedTutorSettings
      );

      const saveRes = await profileService.saveProfile(syncedProf);
      if (saveRes && saveRes.success === false && saveRes.error) {
        if (onSaved) {
          onSaved(saveRes.error);
        }
        return;
      }
      const savedOrSynced = saveRes.data || syncedProf;
      if (onUpdateSettings) {
        onUpdateSettings({
          speakRate,
          tutorSettings: (savedOrSynced.tutorSettings || syncedProf.tutorSettings) as TutorSettings,
          voiceSettings: updatedVoiceSettings
        });
      }
      if (onUpdateProfile) {
        onUpdateProfile(savedOrSynced);
      }

      let successMsg = 'Zaktualizowano ustawienia Tutor Maya';
      if (activeType === 'engine') {
        successMsg = `Zaktualizowano silnik: ${engine === 'elevenlabs' ? 'ElevenLabs Conversational AI' : 'Kerykio Learn Live'}`;
      } else if (activeType === 'voice') {
        successMsg = 'Zaktualizowano parametry mowy Mayi';
      } else if (activeType === 'personalization') {
        successMsg = 'Zaktualizowano przedmioty i cele';
      } else if (activeType === 'pedagogy') {
        successMsg = 'Zaktualizowano styl dydaktyczny i tempo';
      }

      if (onSaved) {
        onSaved(successMsg);
      }

      onClose();
    } catch {
      if (onSaved) {
        onSaved('Wystąpił błąd podczas zapisywania');
      }
    } finally {
      setIsSaving(false);
    }
  };

  // Konfiguracja nagłówka danego okienka
  const headerMeta = {
    engine: {
      title: 'Wybór silnika Tutor Maya',
      badge: 'Live Engine',
      icon: <Cpu className="w-4 h-4 text-indigo-400" />,
      accentBg: 'bg-indigo-500/20 border-indigo-400/40',
      accentBadge: 'bg-indigo-500/20 text-indigo-300 border-indigo-400/30',
      saveLabel: 'Zapisz silnik',
      saveBtnClass: 'smoked-liquid-glass bg-indigo-500/25 hover:bg-indigo-500/35 text-indigo-100 hover:text-white border border-indigo-400/40 hover:border-indigo-300/60 shadow-[0_8px_24px_rgba(99,102,241,0.28),inset_0_1px_1.5px_rgba(255,255,255,0.32)]'
    },
    voice: {
      title: 'Głos i parametry mowy Mayi',
      badge: '11 głosów neuronowych',
      icon: <SpeakingPersonIcon className="w-4 h-4 text-purple-400" />,
      accentBg: 'bg-purple-500/20 border-purple-400/40',
      accentBadge: 'bg-purple-500/20 text-purple-300 border-purple-400/30',
      saveLabel: 'Zapisz głos',
      saveBtnClass: 'smoked-liquid-glass bg-purple-500/25 hover:bg-purple-500/35 text-purple-100 hover:text-white border border-purple-400/40 hover:border-purple-300/60 shadow-[0_8px_24px_rgba(168,85,247,0.28),inset_0_1px_1.5px_rgba(255,255,255,0.32)]'
    },
    personalization: {
      title: 'Przedmioty i cele Tutora Maya',
      badge: 'Synchronizacja',
      icon: <Target className="w-4 h-4 text-emerald-400" />,
      accentBg: 'bg-emerald-500/20 border-emerald-400/40',
      accentBadge: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30',
      saveLabel: 'Zapisz przedmioty i cele',
      saveBtnClass: 'smoked-liquid-glass bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-100 hover:text-white border border-emerald-400/40 hover:border-emerald-300/60 shadow-[0_8px_24px_rgba(16,185,129,0.28),inset_0_1px_1.5px_rgba(255,255,255,0.32)]'
    },
    pedagogy: {
      title: 'Styl dydaktyczny i tempo Mayi',
      badge: 'Dydaktyka',
      icon: <GraduationCap className="w-4 h-4 text-amber-400" />,
      accentBg: 'bg-amber-500/20 border-amber-400/40',
      accentBadge: 'bg-amber-500/20 text-amber-300 border-amber-400/30',
      saveLabel: 'Zapisz styl i tempo',
      saveBtnClass: 'smoked-liquid-glass bg-amber-500/25 hover:bg-amber-500/35 text-amber-100 hover:text-white border border-amber-400/40 hover:border-amber-300/60 shadow-[0_8px_24px_rgba(245,158,11,0.28),inset_0_1px_1.5px_rgba(255,255,255,0.32)]'
    }
  }[activeType];

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 select-none">
          {/* Tło z płynnym rozmyciem */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={handleClose}
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-[20px]"
          />

          {/* GŁÓWNY KONTENER UKŁADU PŁYWAJĄCEGO (BEZ ŻADNYCH BOKSÓW ZE SZTYWNYM TŁEM CZY LINIAMI WOKÓŁ) */}
          <motion.div
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              e.stopPropagation();
              voiceService.markUiInteraction();
            }}
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 12 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="dialog-floating-container relative z-10 w-full max-w-xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col items-center gap-3 my-auto !bg-transparent !border-0 !shadow-none !backdrop-filter-none"
            style={{ background: 'transparent', border: 'none', boxShadow: 'none' }}
          >
            {/* ========================================================================= */}
            {/* 1. GÓRNA BELKA: PŁYWAJĄCY NAGŁÓWEK ORAZ PŁYWAJĄCY PRZYCISK X W ODSTĘPIE */}
            {/* ========================================================================= */}
            <motion.div
              initial={{ opacity: 0, y: -12, filter: 'blur(6px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              className="w-full flex items-center justify-between gap-2.5 shrink-0 bg-transparent"
            >
              <div className="flex-1 flex items-center space-x-3 px-4 sm:px-5 py-2.5 rounded-full smoked-liquid-glass bg-white/[0.07] border border-white/15 shadow-[0_12px_32px_rgba(0,0,0,0.38),inset_0_1px_1px_rgba(255,255,255,0.25)] backdrop-blur-2xl min-w-0">
                <div className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 bg-white/[0.1] border border-white/20 shadow-[inset_0_1px_1px_rgba(255,255,255,0.25)]">
                  {headerMeta.icon}
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-xs sm:text-sm font-bold text-white tracking-tight truncate">
                    {headerMeta.title}
                  </h2>
                  <span className="hidden sm:inline-block px-2.5 py-0.5 rounded-full text-[9px] font-semibold bg-white/[0.08] text-slate-200 border border-white/15">
                    {headerMeta.badge}
                  </span>
                </div>
              </div>

              {/* Pływający swobodnie przycisk X w odstępie, niezależny od sekcji */}
              <button
                type="button"
                onClick={handleClose}
                className="w-10 h-10 rounded-full smoked-liquid-glass bg-white/[0.07] hover:bg-white/[0.15] border border-white/15 hover:border-white/30 text-slate-300 hover:text-white shadow-[0_12px_32px_rgba(0,0,0,0.38),inset_0_1px_1px_rgba(255,255,255,0.25)] backdrop-blur-2xl flex items-center justify-center transition-colors duration-300 cursor-pointer shrink-0"
                title="Zamknij"
                aria-label="Zamknij"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>

            {/* ========================================================================= */}
            {/* 2. PŁYWAJĄCE PRZYCISKI I KARTY (PŁYNNIE JEDNO POD DRUGIM, STYL LIQUID GLASS) */}
            {/* ========================================================================= */}
            <div className="w-full flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-3 px-2 py-2 bg-transparent">
              {/* ================================================================= */}
              {/* OKIENKO: SILNIK TUTORA */}
              {/* ================================================================= */}
              {activeType === 'engine' && (
                <div className="space-y-3">
                  {isEngineLocked && (
                    <div
                      id="language-practice-engine-lock-desc"
                      data-testid="language-practice-engine-lock-notice"
                      role="status"
                      aria-live="polite"
                      className="p-3.5 rounded-3xl border border-amber-400/40 bg-amber-500/[0.12] backdrop-blur-2xl smoked-liquid-glass flex items-start gap-3 shadow-[0_8px_24px_rgba(245,158,11,0.18)]"
                    >
                      <div aria-hidden="true" className="w-8 h-8 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0 mt-0.5 text-amber-300">
                        <Lock className="w-4 h-4" />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-amber-100">
                            Wybór silnika AI zablokowany
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-semibold bg-amber-500/20 text-amber-200 border border-amber-400/35">
                            Maya Language Practice Tutor
                          </span>
                        </div>
                        <p className="text-[11px] text-amber-100/90 leading-relaxed">
                          {LANGUAGE_PRACTICE_ENGINE_LOCK_MESSAGE}
                        </p>
                        <p className="text-[10px] text-amber-200/75 leading-relaxed">
                          Twoja poprzednia preferencja silnika zostaje bezpiecznie zachowana i zostanie przywrócona po wyłączeniu tego trybu.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Kerykio Learn Live */}
                  <motion.button
                    type="button"
                    data-testid="engine-option-kerykio"
                    disabled={isEngineLocked}
                    aria-disabled={isEngineLocked}
                    aria-describedby={isEngineLocked ? 'language-practice-engine-lock-desc' : undefined}
                    initial={{ opacity: 0, y: -14, filter: 'blur(6px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ duration: 0.3, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
                    onClick={() => {
                      if (isEngineLocked) return;
                      soundEffects.play('click');
                      setEngine('kerykio');
                    }}
                    className={`w-full text-left p-4 rounded-3xl border transition-colors duration-200 flex flex-col justify-between backdrop-blur-2xl smoked-liquid-glass focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/80 ${
                      isEngineLocked
                        ? 'opacity-65 cursor-not-allowed border-white/10 bg-white/[0.04] text-slate-300'
                        : engine === 'kerykio'
                        ? 'cursor-pointer bg-indigo-500/[0.14] border-indigo-400/45 text-white shadow-[0_12px_34px_rgba(79,70,229,0.25),inset_0_1px_2px_rgba(255,255,255,0.35)] ring-1 ring-indigo-400/35'
                        : 'cursor-pointer bg-white/[0.06] border-white/15 text-slate-300 hover:border-white/30 hover:bg-white/[0.10] shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.18)]'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <div className="flex items-center space-x-2.5">
                        <KerykioLogo size={22} />
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs sm:text-sm font-bold text-white">Kerykio Learn Live</span>
                          <span className="px-2.5 py-0.5 rounded-full text-[9px] font-semibold bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
                            Natywny
                          </span>
                          {isEngineLocked && engine === 'kerykio' && (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-medium bg-white/10 text-slate-300 border border-white/15">
                              Zapisany domyślny
                            </span>
                          )}
                        </div>
                      </div>
                      <div className={`w-5 h-5 rounded-full flex items-center justify-center transition-all ${
                        isEngineLocked
                          ? 'bg-white/10 border border-white/20 text-amber-300/80'
                          : engine === 'kerykio'
                          ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-300'
                          : 'bg-white/5 border border-white/15 text-transparent'
                      }`}>
                        {isEngineLocked ? <Lock className="w-3 h-3" /> : <Check className="w-3 h-3" />}
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-300/90 mt-2.5 leading-relaxed">
                      Automatyczne łączenie w tle na start nowej sesji, odczyt powitania, płynny polski głos neuronowy, pełne wsparcie quizów i nieograniczony czas rozmów.
                    </p>
                  </motion.button>

                  {/* ElevenLabs Conversational AI */}
                  <motion.button
                    type="button"
                    data-testid="engine-option-elevenlabs"
                    disabled={isEngineLocked}
                    aria-disabled={isEngineLocked}
                    aria-describedby={isEngineLocked ? 'language-practice-engine-lock-desc' : undefined}
                    initial={{ opacity: 0, y: -14, filter: 'blur(6px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ duration: 0.3, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
                    onClick={() => {
                      if (isEngineLocked) return;
                      soundEffects.play('click');
                      setEngine('elevenlabs');
                    }}
                    className={`w-full text-left p-4 rounded-3xl border transition-colors duration-200 flex flex-col justify-between backdrop-blur-2xl smoked-liquid-glass focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400/80 ${
                      isEngineLocked
                        ? 'opacity-65 cursor-not-allowed border-white/10 bg-white/[0.04] text-slate-300'
                        : engine === 'elevenlabs'
                        ? 'cursor-pointer bg-purple-500/[0.14] border-purple-400/45 text-white shadow-[0_12px_34px_rgba(168,85,247,0.25),inset_0_1px_2px_rgba(255,255,255,0.35)] ring-1 ring-purple-400/35'
                        : 'cursor-pointer bg-white/[0.06] border-white/15 text-slate-300 hover:border-white/30 hover:bg-white/[0.10] shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.18)]'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <div className="flex items-center space-x-2.5">
                        <div className="w-6 h-6 rounded-full bg-white/[0.1] border border-white/20 flex items-center justify-center text-purple-300">
                          <Sparkles className="w-3.5 h-3.5" />
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs sm:text-sm font-bold text-white">ElevenLabs Conversational AI</span>
                          <span className="px-2.5 py-0.5 rounded-full text-[9px] font-semibold bg-purple-500/20 text-purple-200 border border-purple-400/30">
                            Naturalny głos
                          </span>
                          {isEngineLocked && engine === 'elevenlabs' && (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-medium bg-white/10 text-slate-300 border border-white/15">
                              Zapisany domyślny
                            </span>
                          )}
                        </div>
                      </div>
                      <div className={`w-5 h-5 rounded-full flex items-center justify-center transition-all ${
                        isEngineLocked
                          ? 'bg-white/10 border border-white/20 text-amber-300/80'
                          : engine === 'elevenlabs'
                          ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-300'
                          : 'bg-white/5 border border-white/15 text-transparent'
                      }`}>
                        {isEngineLocked ? <Lock className="w-3 h-3" /> : <Check className="w-3 h-3" />}
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-300/90 mt-2.5 leading-relaxed">
                      Zaawansowany dwukierunkowy agent audio (WebRTC) z płynnym przerywaniem mowy (Barge-in) i naturalnymi pauzami konwersacyjnymi.
                    </p>
                  </motion.button>
                </div>
              )}

              {/* ================================================================= */}
              {/* OKIENKO: PARAMETRY MOWY (POJEDYNCZY SPÓJNY GŁOS MAYI) */}
              {/* ================================================================= */}
              {activeType === 'voice' && (
                <div className="space-y-3">
                  {/* Pływające suwaki parametrów mowy bez publicznego selektora głosu */}
                  <motion.div
                    initial={{ opacity: 0, y: -10, filter: 'blur(4px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ duration: 0.28, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
                    className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1"
                  >
                    <div className="p-3.5 rounded-2xl smoked-liquid-glass bg-white/[0.06] border border-white/15 backdrop-blur-2xl shadow-lg space-y-1.5">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-semibold text-slate-200">Tempo mowy:</span>
                        <span className="font-mono text-white font-bold text-[11px]">{speakRate.toFixed(2)}x</span>
                      </div>
                      <input
                        type="range"
                        min="0.75"
                        max="1.25"
                        step="0.05"
                        value={speakRate}
                        onChange={(e) => {
                          voiceService.markUiInteraction();
                          const val = parseFloat(e.target.value);
                          setSpeakRate(val);
                          voiceService.setSpeed(val);
                        }}
                        className="w-full accent-indigo-400 cursor-pointer block"
                      />
                      <div className="flex justify-between text-[9px] text-slate-400">
                        <span>Spokojniej (0.75x)</span>
                        <span>Standard (1.0x)</span>
                        <span>Szybciej (1.25x)</span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-2xl smoked-liquid-glass bg-white/[0.06] border border-white/15 backdrop-blur-2xl shadow-lg space-y-1.5">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-semibold text-slate-200">Stabilność głosu:</span>
                        <span className="font-mono text-white font-bold text-[11px]">{voiceStability.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.25"
                        max="0.75"
                        step="0.05"
                        value={voiceStability}
                        onChange={(e) => {
                          voiceService.markUiInteraction();
                          setVoiceStability(parseFloat(e.target.value));
                        }}
                        className="w-full accent-indigo-400 cursor-pointer block"
                      />
                      <div className="flex justify-between text-[9px] text-slate-400">
                        <span>Ekspresyjny (0.25)</span>
                        <span>Zrównoważony (0.50)</span>
                        <span>Stabilny (0.75)</span>
                      </div>
                    </div>
                  </motion.div>
                </div>
              )}

              {/* ================================================================= */}
              {/* OKIENKO: PRZEDMIOTY I CELE (SWOBODNIE PŁYWAJĄCE ELEMENTY BEZ SEKCJI POD SPODEM) */}
              {/* ================================================================= */}
              {activeType === 'personalization' && (
                <div className="space-y-4">
                  {/* 1. Przedmioty, które lubisz i pasje */}
                  <motion.div
                    initial={{ opacity: 0, y: -12, filter: 'blur(4px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ duration: 0.26, delay: 0.03, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-2"
                  >
                    <div className="flex items-center justify-between px-1">
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass bg-white/[0.06] border border-white/15 backdrop-blur-2xl shadow-md text-xs font-bold text-slate-200">
                        <Compass className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Przedmioty, które lubisz i pasje:</span>
                      </div>
                      <span className="text-[10px] text-slate-200 font-mono font-semibold px-2.5 py-0.5 rounded-full smoked-liquid-glass bg-white/[0.06] border border-white/15 backdrop-blur-2xl">
                        {focusSubjects.length} wybrano
                      </span>
                    </div>

                    {/* Aktywne pigułki */}
                    {focusSubjects.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 px-1">
                        {focusSubjects.map((sub) => (
                          <span
                            key={sub}
                            className="px-3 py-1 rounded-full text-xs font-semibold smoked-liquid-glass bg-emerald-500/25 border border-emerald-400/40 text-emerald-100 flex items-center gap-1.5 shadow-[0_4px_14px_rgba(16,185,129,0.2)] backdrop-blur-2xl"
                          >
                            <span>{sub}</span>
                            <button
                              type="button"
                              onClick={() => handleToggleFocusSubject(sub)}
                              className="hover:text-rose-400 transition-colors p-0.5 ml-0.5 text-emerald-200 cursor-pointer"
                              title="Usuń"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Szybki wybór */}
                    <div className="flex flex-wrap gap-1.5 px-1">
                      {['Matematyka', 'Fizyka', 'Informatyka i AI', 'Język angielski', 'Biologia', 'Chemia', 'Historia', 'Psychologia'].map((item) => {
                        const isSel = focusSubjects.includes(item);
                        return (
                          <button
                            key={item}
                            type="button"
                            onClick={() => handleToggleFocusSubject(item)}
                            className={`px-3 py-1 rounded-full text-[11px] font-medium border transition-colors duration-200 cursor-pointer backdrop-blur-2xl smoked-liquid-glass shadow-sm ${
                              isSel
                                ? 'bg-emerald-500/30 text-emerald-100 border-emerald-400/50 shadow-[0_4px_14px_rgba(16,185,129,0.22)] ring-1 ring-emerald-400/30 font-semibold'
                                : 'bg-white/[0.06] text-slate-300 border-white/15 hover:text-white hover:bg-white/[0.12] hover:border-white/25'
                            }`}
                          >
                            {isSel ? `✓ ${item}` : `+ ${item}`}
                          </button>
                        );
                      })}
                    </div>

                    {/* Dodawanie własnego */}
                    <div className="flex gap-2 px-1">
                      <input
                        type="text"
                        value={newSubjectInput}
                        onChange={(e) => setNewSubjectInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddFocusSubject())}
                        placeholder="Dodaj inny przedmiot lub pasję..."
                        className="flex-1 smoked-liquid-glass bg-white/[0.06] border border-white/15 rounded-full px-4 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-white/35 backdrop-blur-2xl shadow-md"
                      />
                      <button
                        type="button"
                        onClick={handleAddFocusSubject}
                        disabled={!newSubjectInput.trim()}
                        className="px-4 py-2 smoked-liquid-glass bg-white/[0.1] hover:bg-white/[0.18] disabled:opacity-40 text-white border border-white/20 hover:border-white/35 rounded-full text-xs font-semibold flex items-center gap-1 cursor-pointer backdrop-blur-2xl shadow-md transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Dodaj</span>
                      </button>
                    </div>
                  </motion.div>

                  {/* 2. Przedmioty w programie nauczania */}
                  <motion.div
                    initial={{ opacity: 0, y: -12, filter: 'blur(4px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ duration: 0.26, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-2 pt-1"
                  >
                    <div className="flex items-center justify-between px-1">
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass bg-white/[0.06] border border-white/15 backdrop-blur-2xl shadow-md text-xs font-bold text-slate-200">
                        <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Przedmioty w Twoim programie nauczania:</span>
                      </div>
                      <span className="text-[10px] text-slate-200 font-mono font-semibold px-2.5 py-0.5 rounded-full smoked-liquid-glass bg-white/[0.06] border border-white/15 backdrop-blur-2xl">
                        {programSubjects.length} wybrano
                      </span>
                    </div>

                    {programSubjects.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 px-1">
                        {programSubjects.map((sub) => (
                          <span
                            key={sub}
                            className="px-3 py-1 rounded-full text-xs font-semibold smoked-liquid-glass bg-emerald-500/25 border border-emerald-400/40 text-emerald-100 flex items-center gap-1.5 shadow-[0_4px_14px_rgba(16,185,129,0.2)] backdrop-blur-2xl"
                          >
                            <span>{sub}</span>
                            <button
                              type="button"
                              onClick={() => handleToggleProgramSubject(sub)}
                              className="hover:text-rose-400 transition-colors p-0.5 ml-0.5 text-emerald-200 cursor-pointer"
                              title="Usuń"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5 px-1">
                      {['Język polski', 'Matematyka', 'Język angielski', 'Fizyka', 'Chemia', 'Geografia', 'WOS'].map((item) => {
                        const isSel = programSubjects.includes(item);
                        return (
                          <button
                            key={item}
                            type="button"
                            onClick={() => handleToggleProgramSubject(item)}
                            className={`px-3 py-1 rounded-full text-[11px] font-medium border transition-colors duration-200 cursor-pointer backdrop-blur-2xl smoked-liquid-glass shadow-sm ${
                              isSel
                                ? 'bg-emerald-500/30 text-emerald-100 border-emerald-400/50 shadow-[0_4px_14px_rgba(16,185,129,0.22)] ring-1 ring-emerald-400/30 font-semibold'
                                : 'bg-white/[0.06] text-slate-300 border-white/15 hover:text-white hover:bg-white/[0.12] hover:border-white/25'
                            }`}
                          >
                            {isSel ? `✓ ${item}` : `+ ${item}`}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex gap-2 px-1">
                      <input
                        type="text"
                        value={newProgramSubjectInput}
                        onChange={(e) => setNewProgramSubjectInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddProgramSubject())}
                        placeholder="Dodaj przedmiot w programie..."
                        className="flex-1 smoked-liquid-glass bg-white/[0.06] border border-white/15 rounded-full px-4 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-white/35 backdrop-blur-2xl shadow-md"
                      />
                      <button
                        type="button"
                        onClick={handleAddProgramSubject}
                        disabled={!newProgramSubjectInput.trim()}
                        className="px-4 py-2 smoked-liquid-glass bg-white/[0.1] hover:bg-white/[0.18] disabled:opacity-40 text-white border border-white/20 hover:border-white/35 rounded-full text-xs font-semibold flex items-center gap-1 cursor-pointer backdrop-blur-2xl shadow-md transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Dodaj</span>
                      </button>
                    </div>
                  </motion.div>

                  {/* 3. Cele nauki z Mayą */}
                  <motion.div
                    initial={{ opacity: 0, y: -12, filter: 'blur(4px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ duration: 0.26, delay: 0.13, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-2 pt-1"
                  >
                    <div className="flex items-center justify-between px-1">
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass bg-white/[0.06] border border-white/15 backdrop-blur-2xl shadow-md text-xs font-bold text-slate-200">
                        <Target className="w-3.5 h-3.5 text-purple-400" />
                        <span>Cele nauki z Mayą:</span>
                      </div>
                      <span className="text-[10px] text-slate-200 font-mono font-semibold px-2.5 py-0.5 rounded-full smoked-liquid-glass bg-white/[0.06] border border-white/15 backdrop-blur-2xl">
                        {tutorGoals.length} wybrano
                      </span>
                    </div>

                    {tutorGoals.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 px-1">
                        {tutorGoals.map((g) => (
                          <span
                            key={g}
                            className="px-3 py-1 rounded-full text-xs font-semibold smoked-liquid-glass bg-purple-500/25 border border-purple-400/40 text-purple-100 flex items-center gap-1.5 shadow-[0_4px_14px_rgba(168,85,247,0.2)] backdrop-blur-2xl"
                          >
                            <span>{g}</span>
                            <button
                              type="button"
                              onClick={() => handleToggleGoal(g)}
                              className="hover:text-rose-400 transition-colors p-0.5 ml-0.5 text-purple-200 cursor-pointer"
                              title="Usuń"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5 px-1">
                      {[
                        'Zrozumienie trudnych tematów',
                        'Przygotowanie do matury / egzaminu',
                        'Rozwiązywanie zadań krok po kroku',
                        'Szybka powtórka przed lekcją'
                      ].map((pop) => {
                        const isSel = tutorGoals.includes(pop);
                        return (
                          <button
                            key={pop}
                            type="button"
                            onClick={() => handleToggleGoal(pop)}
                            className={`px-3 py-1 rounded-full text-[11px] font-medium border transition-colors duration-200 cursor-pointer backdrop-blur-2xl smoked-liquid-glass shadow-sm ${
                              isSel
                                ? 'bg-purple-500/30 text-purple-100 border-purple-400/50 shadow-[0_4px_14px_rgba(168,85,247,0.22)] ring-1 ring-purple-400/30 font-semibold'
                                : 'bg-white/[0.06] text-slate-300 border-white/15 hover:text-white hover:bg-white/[0.12] hover:border-white/25'
                            }`}
                          >
                            {isSel ? `✓ ${pop}` : `+ ${pop}`}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex gap-2 px-1">
                      <input
                        type="text"
                        value={newGoalInput}
                        onChange={(e) => setNewGoalInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddGoal())}
                        placeholder="Wpisz własny cel dla Mayi..."
                        className="flex-1 smoked-liquid-glass bg-white/[0.06] border border-white/15 rounded-full px-4 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-white/35 backdrop-blur-2xl shadow-md"
                      />
                      <button
                        type="button"
                        onClick={handleAddGoal}
                        disabled={!newGoalInput.trim()}
                        className="px-4 py-2 smoked-liquid-glass bg-white/[0.1] hover:bg-white/[0.18] disabled:opacity-40 text-white border border-white/20 hover:border-white/35 rounded-full text-xs font-semibold flex items-center gap-1 cursor-pointer backdrop-blur-2xl shadow-md transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Dodaj</span>
                      </button>
                    </div>
                  </motion.div>

                  {/* 4. O Tobie dla Mayi */}
                  <motion.div
                    initial={{ opacity: 0, y: -12, filter: 'blur(4px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ duration: 0.26, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-2 pt-1 px-1"
                  >
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass bg-white/[0.06] border border-white/15 backdrop-blur-2xl shadow-md text-xs font-bold text-slate-200">
                      <User className="w-3.5 h-3.5 text-amber-400" />
                      <span>Co jeszcze Maya powinna o Tobie wiedzieć (opcjonalnie):</span>
                    </div>
                    <textarea
                      value={aboutUser}
                      onChange={(e) => setAboutUser(e.target.value)}
                      rows={2}
                      placeholder="np. Wolę analogie z życia, mam dysleksję, przygotowuję się do studiów..."
                      className="w-full smoked-liquid-glass bg-white/[0.06] border border-white/15 rounded-2xl p-3.5 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-white/35 resize-none leading-relaxed backdrop-blur-2xl shadow-lg"
                    />
                  </motion.div>
                </div>
              )}

              {/* ================================================================= */}
              {/* OKIENKO: STYL DYDAKTYCZNY I TEMPO NAUKI (SWOBODNIE PŁYWAJĄCE KARTY) */}
              {/* ================================================================= */}
              {activeType === 'pedagogy' && (
                <div className="space-y-4">
                  {/* Styl pedagogiczny */}
                  <motion.div
                    initial={{ opacity: 0, y: -12, filter: 'blur(4px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ duration: 0.26, delay: 0.03, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-2"
                  >
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass bg-white/[0.06] border border-white/15 backdrop-blur-2xl shadow-md text-xs font-bold text-slate-200">
                      <GraduationCap className="w-3.5 h-3.5 text-amber-400" />
                      <span>Styl pedagogiczny Tutora:</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {[
                        { id: 'auto', label: 'Automatyczny', desc: 'Dopasowanie dynamiczne' },
                        { id: 'mentor', label: 'Mentor', desc: 'Życiowe przykłady' },
                        { id: 'peer', label: 'Przyjaciel', desc: 'Partnerski i ciepły' },
                        { id: 'exam', label: 'Egzaminator', desc: 'Ścisły i precyzyjny' },
                        { id: 'discovery', label: 'Odkrywca', desc: 'Metoda sokratejska' }
                      ].map((style) => (
                        <button
                          key={style.id}
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            setTeachingStyle(style.id);
                          }}
                          className={`p-3 rounded-2xl border text-left transition-colors duration-200 cursor-pointer backdrop-blur-2xl smoked-liquid-glass shadow-md ${
                            teachingStyle === style.id
                              ? 'bg-amber-500/20 border-amber-400/50 text-white ring-1 ring-amber-400/35 shadow-[0_6px_20px_rgba(245,158,11,0.22)]'
                              : 'bg-white/[0.06] border-white/15 text-slate-300 hover:text-white hover:bg-white/[0.11] hover:border-white/25'
                          }`}
                        >
                          <div className={`text-xs font-bold ${teachingStyle === style.id ? 'text-amber-200' : 'text-white'}`}>{style.label}</div>
                          <div className={`text-[10px] mt-0.5 ${teachingStyle === style.id ? 'text-amber-100/75' : 'text-slate-400'}`}>{style.desc}</div>
                        </button>
                      ))}
                    </div>
                  </motion.div>

                  {/* Korygowanie błędów */}
                  <motion.div
                    initial={{ opacity: 0, y: -12, filter: 'blur(4px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ duration: 0.26, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-2"
                  >
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass bg-white/[0.06] border border-white/15 backdrop-blur-2xl shadow-md text-xs font-bold text-slate-200">
                      <Zap className="w-3.5 h-3.5 text-amber-400" />
                      <span>Sposób korygowania błędów:</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { id: 'auto', label: 'Automatyczny', desc: 'AI dobiera elastycznie' },
                        { id: 'gentle', label: 'Łagodny', desc: 'Pochwała i delikatna korekta' },
                        { id: 'rule', label: 'Zasada i reguła', desc: 'Od razu definicja błędu' },
                        { id: 'discovery', label: 'Naprowadzanie', desc: 'Pytania pomocnicze' }
                      ].map((cor) => (
                        <button
                          key={cor.id}
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            setErrorCorrection(cor.id);
                          }}
                          className={`p-3 rounded-2xl border text-left transition-colors duration-200 cursor-pointer backdrop-blur-2xl smoked-liquid-glass shadow-md ${
                            errorCorrection === cor.id
                              ? 'bg-amber-500/20 border-amber-400/50 text-white ring-1 ring-amber-400/35 shadow-[0_6px_20px_rgba(245,158,11,0.22)]'
                              : 'bg-white/[0.06] border-white/15 text-slate-300 hover:text-white hover:bg-white/[0.11] hover:border-white/25'
                          }`}
                        >
                          <div className={`text-xs font-bold ${errorCorrection === cor.id ? 'text-amber-200' : 'text-white'}`}>{cor.label}</div>
                          <div className={`text-[10px] mt-0.5 ${errorCorrection === cor.id ? 'text-amber-100/75' : 'text-slate-400'}`}>{cor.desc}</div>
                        </button>
                      ))}
                    </div>
                  </motion.div>

                  {/* Tempo nauki i poziom trudności */}
                  <motion.div
                    initial={{ opacity: 0, y: -12, filter: 'blur(4px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ duration: 0.26, delay: 0.13, ease: [0.16, 1, 0.3, 1] }}
                    className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                  >
                    {/* Tempo */}
                    <div className="space-y-2">
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass bg-white/[0.06] border border-white/15 backdrop-blur-2xl shadow-md text-xs font-bold text-slate-200">
                        <Gauge className="w-3.5 h-3.5 text-amber-400" />
                        <span>Tempo dialogu:</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {[
                          { id: 'auto', label: 'Auto' },
                          { id: 'calm', label: 'Spokojne' },
                          { id: 'standard', label: 'Standard' },
                          { id: 'intensive', label: 'Intensywne' }
                        ].map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              soundEffects.play('click');
                              setLearningPace(p.id);
                            }}
                            className={`px-2.5 py-2 rounded-full border text-center text-xs font-medium transition-colors duration-200 cursor-pointer backdrop-blur-2xl smoked-liquid-glass shadow-sm ${
                              learningPace === p.id
                                ? 'bg-amber-500/25 border-amber-400/50 text-amber-100 font-bold ring-1 ring-amber-400/35 shadow-sm'
                                : 'bg-white/[0.06] border-white/15 text-slate-300 hover:text-white hover:bg-white/[0.11] hover:border-white/25'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Poziom trudności */}
                    <div className="space-y-2">
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full smoked-liquid-glass bg-white/[0.06] border border-white/15 backdrop-blur-2xl shadow-md text-xs font-bold text-slate-200">
                        <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                        <span>Poziom trudności:</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { id: 'adaptive', label: 'Adaptacyjny' },
                          { id: 'intermediate', label: 'Średni' },
                          { id: 'advanced', label: 'Zaawansowany' }
                        ].map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => {
                              soundEffects.play('click');
                              setDifficultyLevel(d.id);
                            }}
                            title={d.label}
                            className={`px-1.5 sm:px-2 py-2 rounded-full border text-center transition-colors duration-200 cursor-pointer backdrop-blur-2xl smoked-liquid-glass shadow-sm flex items-center justify-center min-w-0 ${
                              difficultyLevel === d.id
                                ? 'bg-amber-500/25 border-amber-400/50 text-amber-100 font-bold ring-1 ring-amber-400/35 shadow-sm'
                                : 'bg-white/[0.06] border-white/15 text-slate-300 hover:text-white hover:bg-white/[0.11] hover:border-white/25'
                            }`}
                          >
                            <span className="text-[10px] sm:text-[11px] truncate tracking-tight">{d.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </motion.div>
                </div>
              )}
            </div>

            {/* ========================================================================= */}
            {/* 3. DOLNA BELKA: PŁYWAJĄCY PRZYCISK ZAPISZ I ANULUJ W ODSTĘPIE */}
            {/* ========================================================================= */}
            <motion.div
              initial={{ opacity: 0, y: 12, filter: 'blur(4px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{ duration: 0.28, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
              className="flex items-center justify-center sm:justify-end gap-2.5 w-full shrink-0 bg-transparent"
            >
              <button
                type="button"
                onClick={handleClose}
                className="px-5 py-2.5 rounded-full text-xs font-semibold text-slate-300 hover:text-white smoked-liquid-glass bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 hover:border-white/30 shadow-xl backdrop-blur-2xl transition-colors duration-300 cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="button"
                data-testid="tutor-settings-save-button"
                onClick={handleSaveAndApply}
                disabled={isSaving || (activeType === 'engine' && isEngineLocked)}
                title={
                  activeType === 'engine' && isEngineLocked
                    ? LANGUAGE_PRACTICE_ENGINE_LOCK_MESSAGE
                    : undefined
                }
                className={`px-6 py-2.5 rounded-full ${headerMeta.saveBtnClass} font-semibold text-xs backdrop-blur-2xl flex items-center gap-1.5 transition-colors duration-300 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed`}
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Zapisywanie…</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>{headerMeta.saveLabel}</span>
                  </>
                )}
              </button>
            </motion.div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
