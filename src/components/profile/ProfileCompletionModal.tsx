import React from 'react';
import { UserProfile } from '../../types';
import {
  Sparkles,
  Calendar,
  GraduationCap,
  BookOpen,
  ArrowRight,
  X,
  CheckCircle2,
  Sliders,
  Heart,
  Target,
  Bot,
  Zap
} from 'lucide-react';

interface ProfileCompletionModalProps {
  isOpen: boolean;
  profile: UserProfile;
  onClose: () => void;
  onNavigateToProfile: (tabOrSection?: string) => void;
}

interface MissingItem {
  id: string;
  targetTab: string;
  title: string;
  description: string;
  icon: React.ReactNode;
  accentColor: string;
}

export const ProfileCompletionModal: React.FC<ProfileCompletionModalProps> = ({
  isOpen,
  profile,
  onClose,
  onNavigateToProfile
}) => {
  if (!isOpen) return null;

  // Analiza brakujących elementów konfiguracji profilu
  const missingItems: MissingItem[] = [];
  const totalTrackedItems = 8;
  let completedCount = 0;

  // 1. Imię / pseudonim
  if (profile.preferredName && profile.preferredName.trim().length >= 2) {
    completedCount++;
  }

  // 2. Wiek
  if (profile.age && Number(profile.age) > 0) {
    completedCount++;
  } else {
    missingItems.push({
      id: 'age',
      targetTab: 'profile',
      title: 'Wiek i dojrzałość wypowiedzi',
      description: 'Pozwala AI precyzyjnie dobrać ton, słownictwo i uniknąć infantylizmu lub zbytniego formalizmu.',
      icon: <Calendar className="w-4 h-4 text-amber-400" />,
      accentColor: 'border-amber-500/30 bg-amber-500/10'
    });
  }

  // 3. Klasa lub rok nauki
  if (profile.schoolGrade && profile.schoolGrade.trim().length > 0) {
    completedCount++;
  } else {
    missingItems.push({
      id: 'schoolGrade',
      targetTab: 'education',
      title: 'Klasa lub rok nauki',
      description: 'Umożliwia ścisłe dopasowanie do wymogów podstawy programowej i poziomu trudności.',
      icon: <GraduationCap className="w-4 h-4 text-indigo-400" />,
      accentColor: 'border-indigo-500/30 bg-indigo-500/10'
    });
  }

  // 4. Profil klasy lub kierunek studiów
  if (profile.schoolField && profile.schoolField.trim().length > 0) {
    completedCount++;
  } else {
    missingItems.push({
      id: 'schoolField',
      targetTab: 'education',
      title: 'Profil klasy lub kierunek',
      description: 'Wskaż swój profil (np. mat-fiz, biol-chem, technikum, informatyka), by AI znało kontekst kształcenia.',
      icon: <Sliders className="w-4 h-4 text-purple-400" />,
      accentColor: 'border-purple-500/30 bg-purple-500/10'
    });
  }

  // 5. Przedmioty w Twoim programie oraz przedmioty, które lubisz
  const hasLeadingSubjects =
    (Array.isArray(profile.programSubjects) && profile.programSubjects.length > 0) ||
    (Array.isArray(profile.interestedSubjects) && profile.interestedSubjects.length > 0) ||
    !!profile.mainSubject ||
    (Array.isArray(profile.subjects) && profile.subjects.length > 0);
  if (hasLeadingSubjects) {
    completedCount++;
  } else {
    missingItems.push({
      id: 'subjects',
      targetTab: 'education',
      title: 'Przedmioty w programie i ulubione',
      description: 'Wskaż przedmioty ze swojego planu lekcji oraz te, które lubisz i chcesz zgłębiać.',
      icon: <BookOpen className="w-4 h-4 text-emerald-400" />,
      accentColor: 'border-emerald-500/30 bg-emerald-500/10'
    });
  }

  // 6. Zainteresowania i pasje
  const hasInterests = Array.isArray(profile.interests) && profile.interests.length > 0;
  if (hasInterests) {
    completedCount++;
  } else {
    missingItems.push({
      id: 'interests',
      targetTab: 'interests_goals',
      title: 'Zainteresowania i pasje',
      description: 'AI tworzy spersonalizowane analogie i przykłady oparte na tym, czym naprawdę się pasjonujesz.',
      icon: <Heart className="w-4 h-4 text-rose-400" />,
      accentColor: 'border-rose-500/30 bg-rose-500/10'
    });
  }

  // 7. Cele edukacyjne
  const hasGoals = Array.isArray(profile.goals) && profile.goals.length > 0;
  if (hasGoals) {
    completedCount++;
  } else {
    missingItems.push({
      id: 'goals',
      targetTab: 'interests_goals',
      title: 'Cele edukacyjne',
      description: 'Zdefiniuj swoje priorytety (np. matura, poprawa ocen, rozwój), by aplikacja proponowała trafne ćwiczenia.',
      icon: <Target className="w-4 h-4 text-cyan-400" />,
      accentColor: 'border-cyan-500/30 bg-cyan-500/10'
    });
  }

  // 8. Styl wyjaśnień AI
  if (profile.explanationPreference) {
    completedCount++;
  } else {
    missingItems.push({
      id: 'ai_style',
      targetTab: 'settings',
      title: 'Domyślny styl wyjaśnień AI',
      description: 'Dostosuj preferowany styl wyjaśnień, stopień szczegółowości i tempo w Ustawieniach aplikacji.',
      icon: <Sparkles className="w-4 h-4 text-violet-400" />,
      accentColor: 'border-violet-500/30 bg-violet-500/10'
    });
  }

  // Opcjonalnie: Konfiguracja Tutora Maya (dodatkowy punkt)
  if (!profile.mayaConfigured) {
    missingItems.push({
      id: 'maya',
      targetTab: 'tutor',
      title: 'Pierwsza konfiguracja Tutora Maya',
      description: 'Skonfiguruj głos ElevenLabs/TTS, tempo oraz styl pedagogiczny Twojego osobistego Tutora AI.',
      icon: <Bot className="w-4 h-4 text-fuchsia-400" />,
      accentColor: 'border-fuchsia-500/30 bg-fuchsia-500/10'
    });
  }

  const completionPercent = Math.min(100, Math.round((completedCount / totalTrackedItems) * 100));

  // Jeśli profil jest już w 100% kompletny
  if (missingItems.length === 0) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/50 backdrop-blur-[20px] animate-fadeIn">
        <div className="relative w-full max-w-lg bg-slate-900/50 border border-emerald-500/40 rounded-3xl p-6 sm:p-8 backdrop-blur-[20px] shadow-2xl text-center space-y-5">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shadow-lg shadow-emerald-950/40">
            <CheckCircle2 className="w-9 h-9" />
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold mb-2">
              <Zap className="w-3.5 h-3.5 text-emerald-400" />
              <span>100% Personalizacji</span>
            </div>
            <h3 className="text-xl font-bold text-white tracking-tight">Twój profil jest w pełni kompletny!</h3>
            <p className="text-xs text-slate-300 mt-2 max-w-sm mx-auto leading-relaxed">
              Wszystkie kluczowe moduły personalizacji i preferencji zostały skonfigurowane. AI i Tutor Maya mają pełny kontekst Twojej edukacji.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 px-5 bg-emerald-600/50 hover:bg-emerald-600/70 border border-emerald-400/40 backdrop-blur-[20px] text-white rounded-2xl text-xs font-bold transition-colors shadow-lg shadow-emerald-950/50 cursor-pointer"
          >
            Przejdź do aplikacji
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/50 backdrop-blur-[20px] animate-fadeIn">
      <div className="relative w-full max-w-2xl sm:max-w-3xl bg-slate-900/50 border border-indigo-500/30 rounded-3xl p-5 sm:p-7 md:p-8 backdrop-blur-[20px] shadow-2xl space-y-6 max-h-[92dvh] overflow-y-auto scrollbar-thin">
        {/* Dekoracyjne rozmycie tła */}
        <div className="absolute -top-24 -right-24 w-52 h-52 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-52 h-52 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Nagłówek i status ukończenia */}
        <div className="flex items-start justify-between relative gap-4">
          <div className="space-y-1.5 flex-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-[11px] font-semibold">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              <span>Centrum Personalizacji</span>
            </div>
            <h3 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Dokończ konfigurację swojego profilu
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Twój profil jest już aktywny! Uzupełnij poniższe obszary, aby Tutor Maya i AI idealnie dostosowywały poziom, język oraz przykłady do Twoich celów.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-2xl bg-slate-800/50 text-slate-400 hover:text-white hover:bg-slate-700/60 border border-slate-700/50 backdrop-blur-[20px] transition-colors shrink-0 cursor-pointer"
            title="Zamknij"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Pasek postępu ukończenia */}
        <div className="p-4 rounded-2xl bg-slate-950/50 border border-slate-800/80 backdrop-blur-[20px] space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-slate-300">Stopień dopasowania profilu:</span>
            <span className="text-indigo-400 font-bold">{completionPercent}%</span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-indigo-500 transition-all duration-700 rounded-full shadow-sm shadow-indigo-500/50"
              style={{ width: `${completionPercent}%` }}
            />
          </div>
        </div>

        {/* Czysta lista brakujących obszarów bez sztucznego wewnętrznego scrollbara */}
        <div className="space-y-3">
          {missingItems.map((item) => (
            <div
              key={item.id}
              data-fluid-tier="card"
              className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-2xl bg-slate-950/50 border border-slate-800/80 hover:border-indigo-500/40 backdrop-blur-[20px] transition-colors gap-3.5"
            >
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <div className={`p-2.5 rounded-2xl border shrink-0 mt-0.5 ${item.accentColor}`}>
                  {item.icon}
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-semibold text-white truncate">{item.title}</h4>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">{item.description}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onNavigateToProfile(item.targetTab);
                  onClose();
                }}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600/50 border border-indigo-400/40 hover:bg-indigo-600/70 text-white text-xs font-semibold backdrop-blur-[20px] transition-colors group cursor-pointer shadow-sm"
              >
                <span>Uzupełnij</span>
                <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
              </button>
            </div>
          ))}
        </div>

        {/* Przyciski dolne */}
        <div className="flex items-center justify-between pt-3 border-t border-slate-800/80 gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800/50 border border-slate-700/50 backdrop-blur-[20px] transition-colors cursor-pointer"
          >
            Zrobię to później
          </button>

          <button
            type="button"
            onClick={() => {
              onNavigateToProfile('profile');
              onClose();
            }}
            className="px-5 py-2.5 rounded-xl bg-indigo-600/50 hover:bg-indigo-600/70 text-white text-xs font-bold border border-indigo-400/40 backdrop-blur-[20px] shadow-lg shadow-indigo-600/30 transition-colors flex items-center gap-2 cursor-pointer"
          >
            <span>Przejdź do edycji profilu</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
