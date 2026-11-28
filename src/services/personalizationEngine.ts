import type {
  UserProfile,
  EducationLevel,
  ResponseStyle,
  UserMemoryItem,
  UserMistakeItem,
  LearningGoal,
  UserProgress,
  TutorSettings,
  PersonalizationPreferences,
  UserStatistics
} from '../types/index.ts';
import { statisticsService } from './statisticsService.ts';
import { goalService } from './goalService.ts';
import { difficultyService } from './difficultyService.ts';
import {
  getEducationLevelOption,
  getDynamicContextFieldLabel
} from '../constants/educationLevels.ts';
import { getAgeCategoryLabel } from '../utils/grammarUtils.ts';
import { fileQuotaService } from './fileQuotaService.ts';
import { isNonPersonalizedMode } from './modeIsolation.ts';

export interface PersonalizationContextOptions {
  userId?: string;
  profile?: Partial<UserProfile>;
  memories?: UserMemoryItem[];
  mistakes?: UserMistakeItem[];
  goals?: LearningGoal[];
  progress?: Partial<UserProgress>;
  statistics?: UserStatistics;
  tutorSettings?: Partial<TutorSettings>;
  personalizationPreferences?: Partial<PersonalizationPreferences>;
  overrideStyle?: ResponseStyle;
  overrideLevel?: EducationLevel;
  mode?: 'chat' | 'tutor' | 'learning' | 'help' | 'support' | 'vision';
  currentTopicOrQuery?: string;
  recentConfusion?: boolean;
  masteryDetected?: boolean;
  strugglingTopics?: Array<{ subject?: string; topic: string; mistakeCount: number; concepts: string[] }>;
  subjectProficiency?: Array<{
    subject: string;
    estimatedLevel: string;
    confidence: string;
    proficiencyScore?: number;
    trend?: string;
    consistencyScore?: number;
    quizAverageScore?: number;
    quizAttempts?: number;
    areasRequiringPractice?: string[];
    needsPractice?: boolean;
  }>;
  flashcardSummary?: {
    total: number;
    mastered: number;
    toReview: number;
    masteryRate: number;
  };
  includeStudentIdInPrompt?: boolean;
  fileQuota?: {
    limit: number;
    used: number;
    remaining: number;
  };
  activeQuizContext?: {
    question: string;
    options?: string[];
    correctIndex?: number;
    explanation?: string;
    userAnswerIndex?: number;
    questionIndex?: number;
    totalQuestions?: number;
  };
  activeFlashcardContext?: {
    front: string;
    back: string;
    cardIndex?: number;
    totalCards?: number;
  };
}

export interface UserFactsLayer {
  name: string;
  studentId?: string;
  addressForm?: 'male' | 'female';
  age: string;
  ageGroup: string;
  ageGroupLabel: string;
  educationLevel: EducationLevel;
  educationLevelLabel: string;
  schoolField: string;
  grade: string;
  programSubjects: string[];
  interestedSubjects: string[];
  mainSubject: string;
  additionalSubjects: string[];
  customSubjects: string[];
  allSubjects: string[];
  interests: string[];
  customInterests: string[];
  goals: string[];
  skills: string;
}

export interface AiDerivedContextLayer {
  primaryDomain: string;
  recommendedAnalogyThemes: string[];
  cognitiveGuidelines: string;
  isVocationalOrSpecialized: boolean;
}

export interface UserPreferencesLayer {
  explanationMethod: string;
  responseLength: string;
  detailLevel: string;
  exampleQuantity: string;
  exampleFocus: string;
  difficultyLevel: string;
  learningPace: string;
}

export interface LearningPatternsLayer {
  strugglingTopics: Array<{ subject?: string; topic: string; mistakeCount: number; concepts: string[] }>;
  unresolvedMistakes: UserMistakeItem[];
  activeGoals: LearningGoal[];
  urgentGoals: LearningGoal[];
  quizzesAverageScore: number;
  completedQuizzesCount: number;
  totalStudyMinutes: number;
  activeDaysCount: number;
  dynamicPriority: string;
}

export interface PersonalizationLayers {
  userFacts: UserFactsLayer;
  aiDerivedContext: AiDerivedContextLayer;
  userPreferences: UserPreferencesLayer;
  learningPatterns: LearningPatternsLayer;
}

export class PersonalizationEngine {
  public static getEducationLevelLabel(level: EducationLevel): string {
    if (level === 'secondary') {
      return 'Szkoła średnia (Liceum ogólnokształcące)';
    }
    if (level === 'secondary_specific') {
      return 'Szkoła średnia (Technikum / Szkoła zawodowa)';
    }
    const opt = getEducationLevelOption(level);
    if (opt) return opt.label;
    switch (level) {
      case 'other':
        return 'Samouk / Edukacja ustawiczna';
      case 'auto':
      default:
        return 'Automatycznie (dopasowanie do trudności pytania)';
    }
  }

  /**
   * Buduje 4 ściśle odseparowane warstwy danych personalizacji:
   * 1. USER_FACTS — wyłącznie autentyczne fakty podane przez użytkownika
   * 2. AI_DERIVED_CONTEXT — dedukowany kontekst dziedzinowy i rekomendowane analogie bez wymyślania faktów
   * 3. USER_PREFERENCES — preferencje dotyczące stylu, długości i tempa odpowiedzi
   * 4. LEARNING_PATTERNS — historia błędów, statystyki, trudności i bieżące cele
   */
  public static buildPersonalizationLayers(opts: PersonalizationContextOptions): PersonalizationLayers {
    const isUnpersonalized = isNonPersonalizedMode() || opts.profile?.isPersonalized === false;
    const profile: Partial<UserProfile> = isUnpersonalized ? {} : (opts.profile || {});
    const stats: UserStatistics = isUnpersonalized
      ? ({ totalStudyMinutes: 0, activeDaysCount: 0, completedQuizzesCount: 0, quizzesAverageScore: 0 } as UserStatistics)
      : (opts.statistics || statisticsService.getStatistics());
    const goals: LearningGoal[] = isUnpersonalized ? [] : (opts.goals || goalService.getGoals());
    const mistakes: UserMistakeItem[] = isUnpersonalized ? [] : (opts.mistakes || []).filter((m) => !m.resolved);
    const struggling: Array<{ subject?: string; topic: string; mistakeCount: number; concepts: string[] }> =
      isUnpersonalized
        ? []
        : Array.isArray(opts.strugglingTopics)
        ? opts.strugglingTopics
        : difficultyService.getStrugglingTopics().map((st) => ({
            subject: st.subject,
            topic: st.topic,
            mistakeCount: st.mistakeCount,
            concepts: st.specificConceptsStruggled
          }));

    // 1. WARSTWA: USER_FACTS (tylko fakty podane przez użytkownika)
    const name = profile.preferredName?.trim() || '';
    const addressForm: 'male' | 'female' = profile.addressForm || (profile.gender === 'female' ? 'female' : 'male');
    const age = profile.age ? `${profile.age} lat` : '';
    const ageGroup = profile.ageGroup || 'teen';
    const ageGroupLabel = getAgeCategoryLabel(profile.age || ageGroup, addressForm, false);
    const level: EducationLevel = opts.overrideLevel && opts.overrideLevel !== 'auto'
      ? opts.overrideLevel
      : (profile.educationLevel || 'auto');
    const schoolField = profile.schoolField?.trim() || '';
    const studentId = profile.uniqueStudentId || profile.id || opts.userId || '';
    const grade = profile.schoolGrade?.trim() || '';
    const programSubjects = Array.isArray(profile.programSubjects) ? profile.programSubjects.filter((s) => s && s.trim().length > 0) : [];
    const interestedSubjects = Array.isArray(profile.interestedSubjects) ? profile.interestedSubjects.filter((s) => s && s.trim().length > 0) : [];
    const mainSubject = profile.mainSubject?.trim() || (profile.subjects && profile.subjects[0]?.trim()) || '';
    const additionalSubjects = Array.isArray(profile.additionalSubjects)
      ? profile.additionalSubjects.filter((s) => s && s.trim().length > 0 && s !== mainSubject)
      : [];
    const customSubjects = Array.isArray(profile.customSubjects)
      ? profile.customSubjects.filter((s) => s && s.trim().length > 0)
      : [];
    const allSubjects = Array.from(new Set([
      ...programSubjects,
      ...interestedSubjects,
      ...(mainSubject ? [mainSubject] : []),
      ...additionalSubjects,
      ...customSubjects,
      ...(Array.isArray(profile.subjects) ? profile.subjects : [])
    ])).filter((s) => s && s.trim().length > 0);

    const rawInterests = [
      ...(Array.isArray(profile.interests) ? profile.interests : []),
      ...(Array.isArray(profile.customInterests) ? profile.customInterests : [])
    ].filter((i) => i && i.trim().length > 0);
    const interests = Array.from(new Set(rawInterests));
    const customInterests = Array.isArray(profile.customInterests) ? profile.customInterests : [];
    const profileGoals = Array.isArray(profile.goals) ? profile.goals.filter((g) => g && g.trim().length > 0) : [];
    const skills = profile.currentSkills || 'intermediate';

    const userFacts: UserFactsLayer = {
      name,
      studentId,
      addressForm,
      age,
      ageGroup,
      ageGroupLabel,
      educationLevel: level,
      educationLevelLabel: this.getEducationLevelLabel(level),
      schoolField,
      grade,
      programSubjects,
      interestedSubjects,
      mainSubject,
      additionalSubjects,
      customSubjects,
      allSubjects,
      interests,
      customInterests,
      goals: profileGoals,
      skills
    };

    // 2. WARSTWA: AI_DERIVED_CONTEXT (analiza semantyczna bez zmyślania faktów)
    const contextTokens = [
      schoolField,
      ...allSubjects,
      ...interests
    ].join(' ').toLowerCase();

    let primaryDomain = 'Edukacja uniwersalna / Ogólna';
    let recommendedAnalogyThemes = ['życie codzienne', 'praktyczne sytuacje życiowe', 'intuicyjne zjawiska naturalne'];
    let isVocationalOrSpecialized = false;

    if (
      contextTokens.includes('weterynar') ||
      contextTokens.includes('agroturyst') ||
      contextTokens.includes('rolnic') ||
      contextTokens.includes('hodowl') ||
      contextTokens.includes('zwierz') ||
      contextTokens.includes('zoolog') ||
      contextTokens.includes('gospodarstw') ||
      contextTokens.includes('farma')
    ) {
      primaryDomain = 'Nauki przyrodnicze, weterynaria i rolnictwo';
      recommendedAnalogyThemes = [
        'fizjologia i opieka nad zwierzętami',
        'ekosystemy i środowisko naturalne',
        'praktyka pracy w gospodarstwie i hodowli',
        'procesy biologiczne w naturze'
      ];
      isVocationalOrSpecialized = true;
    } else if (
      contextTokens.includes('medycyn') ||
      contextTokens.includes('anatomi') ||
      contextTokens.includes('dietetyk') ||
      contextTokens.includes('pierwsza pomoc') ||
      contextTokens.includes('zdrowie')
    ) {
      primaryDomain = 'Nauki medyczne i o zdrowiu';
      recommendedAnalogyThemes = [
        'funkcjonowanie ludzkiego organizmu',
        'anatomia i homeostaza',
        'zdrowie publiczne i profilaktyka'
      ];
      isVocationalOrSpecialized = true;
    } else if (
      contextTokens.includes('sztuk') ||
      contextTokens.includes('malarstw') ||
      contextTokens.includes('muzyk') ||
      contextTokens.includes('grafik') ||
      contextTokens.includes('design') ||
      contextTokens.includes('architektur') ||
      contextTokens.includes('film')
    ) {
      primaryDomain = 'Sztuka, design i kultura';
      recommendedAnalogyThemes = [
        'kompozycja wizualna i harmonia',
        'historia stylów i ekspresja twórcza',
        'projektowanie użytkowe i percepcja zmysłowa'
      ];
      isVocationalOrSpecialized = true;
    } else if (
      contextTokens.includes('język') ||
      contextTokens.includes('polski') ||
      contextTokens.includes('angielski') ||
      contextTokens.includes('niemiecki') ||
      contextTokens.includes('hiszpański') ||
      contextTokens.includes('francuski') ||
      contextTokens.includes('histori') ||
      contextTokens.includes('filozofi') ||
      contextTokens.includes('psycholog') ||
      contextTokens.includes('socjolog') ||
      contextTokens.includes('literatur')
    ) {
      primaryDomain = 'Nauki humanistyczne i społeczne';
      recommendedAnalogyThemes = [
        'kontekst kulturowy i literacki',
        'etymologia i komunikacja międzyludzka',
        'wydarzenia historyczne i procesy społeczne',
        'krytyczna analiza źródeł i retoryka'
      ];
    } else if (
      contextTokens.includes('ekonomi') ||
      contextTokens.includes('biznes') ||
      contextTokens.includes('przedsiębiorcz') ||
      contextTokens.includes('zarządzani') ||
      contextTokens.includes('finans') ||
      contextTokens.includes('marketing') ||
      contextTokens.includes('rachunkow') ||
      contextTokens.includes('prawo')
    ) {
      primaryDomain = 'Ekonomia, biznes i prawo';
      recommendedAnalogyThemes = [
        'mechanizmy rynkowe i podejmowanie decyzji',
        'zarządzanie zasobami i planowanie',
        'reguły prawne i sytuacje gospodarcze'
      ];
    } else if (
      contextTokens.includes('programow') ||
      contextTokens.includes('informatyk') ||
      contextTokens.includes('kodow') ||
      contextTokens.includes('robotyk') ||
      contextTokens.includes('mechatronik') ||
      contextTokens.includes('algorytm') ||
      contextTokens.includes('sieci') ||
      contextTokens.includes('cyber')
    ) {
      primaryDomain = 'Informatyka i technologie cyfrowe';
      recommendedAnalogyThemes = [
        'algorytmy i logiczne przetwarzanie danych',
        'architektura systemów i inżynieria kodu',
        'narzędzia technologiczne i automatyzacja'
      ];
      isVocationalOrSpecialized = true;
    } else if (
      contextTokens.includes('matematyk') ||
      contextTokens.includes('fizyk') ||
      contextTokens.includes('chemi') ||
      contextTokens.includes('astronomi')
    ) {
      primaryDomain = 'Nauki ścisłe';
      recommendedAnalogyThemes = [
        'zjawiska fizyczne i prawa przyrody',
        'modele matematyczne i relacje logiczne',
        'przemiany materii i reakcje chemiczne'
      ];
    }

    const aiDerivedContext: AiDerivedContextLayer = {
      primaryDomain,
      recommendedAnalogyThemes,
      cognitiveGuidelines: `Dobieraj przykłady wyłącznie ze sfery ${primaryDomain} lub z życia codziennego. Nigdy nie narzucaj obcych domen, którymi użytkownik się nie zajmuje.`,
      isVocationalOrSpecialized
    };

    // 3. WARSTWA: USER_PREFERENCES (preferencje i adaptacja)
    const autoResolved = this.resolveAutoAdaptation(opts);
    const userPreferences: UserPreferencesLayer = autoResolved;

    // 4. WARSTWA: LEARNING_PATTERNS (historia, trudności, cele)
    const urgentGoals = goals.filter((g) => {
      const urgency = goalService.getGoalUrgency(g);
      return (urgency === 'urgent' || urgency === 'overdue') && !g.completed;
    });

    const dynamicPriority =
      profile.currentLearningPriority ||
      this.resolveDynamicLearningPriority(profile, stats, goals, mistakes, struggling);

    const learningPatterns: LearningPatternsLayer = {
      strugglingTopics: struggling.slice(0, 5),
      unresolvedMistakes: mistakes.slice(0, 6),
      activeGoals: goals.filter((g) => !g.completed).slice(0, 6),
      urgentGoals,
      quizzesAverageScore: stats.quizzesAverageScore || 0,
      completedQuizzesCount: stats.completedQuizzesCount || 0,
      totalStudyMinutes: stats.totalStudyMinutes || 0,
      activeDaysCount: stats.activeDaysCount || 0,
      dynamicPriority
    };

    return {
      userFacts,
      aiDerivedContext,
      userPreferences,
      learningPatterns
    };
  }

  /**
   * Automatyczna adaptacja parametrów odpowiedzi w oparciu o profil, statystyki, cele i zachowanie użytkownika
   */
  public static resolveAutoAdaptation(opts: PersonalizationContextOptions): {
    explanationMethod: string;
    responseLength: string;
    detailLevel: string;
    exampleQuantity: string;
    exampleFocus: string;
    difficultyLevel: string;
    learningPace: string;
  } {
    const isUnpersonalized = isNonPersonalizedMode() || opts.profile?.isPersonalized === false;
    const prefs = isUnpersonalized ? {} : (opts.personalizationPreferences || {});
    const profile: Partial<UserProfile> = isUnpersonalized ? {} : (opts.profile || {});
    const age = profile.ageGroup || 'teen';
    const isHigher = profile.educationLevel === 'higher';
    const hasConfusion = isUnpersonalized ? false : !!opts.recentConfusion;
    const hasMastery = isUnpersonalized ? false : !!opts.masteryDetected;
    const unresolvedMistakesCount = isUnpersonalized ? 0 : (opts.mistakes || []).filter((m) => !m.resolved).length;
    const queryComplexity = this.classifyQueryComplexity(opts.currentTopicOrQuery);

    const stats: UserStatistics = isUnpersonalized
      ? ({ totalStudyMinutes: 0, activeDaysCount: 0, completedQuizzesCount: 0, quizzesAverageScore: 0 } as UserStatistics)
      : (opts.statistics || statisticsService.getStatistics());
    const goals: LearningGoal[] = isUnpersonalized ? [] : (opts.goals || goalService.getGoals());

    const hasUrgentGoal = goals.some((g) => {
      const urgency = goalService.getGoalUrgency(g);
      return urgency === 'urgent' || urgency === 'overdue';
    });

    const avgQuizScore = stats.quizzesAverageScore || 0;
    const hasLowQuizAccuracy = stats.completedQuizzesCount >= 2 && avgQuizScore < 60;
    const hasHighQuizAccuracy = stats.completedQuizzesCount >= 3 && avgQuizScore >= 85;

    const strugglingTopics = isUnpersonalized
      ? []
      : Array.isArray(opts.strugglingTopics)
      ? opts.strugglingTopics
      : difficultyService.getStrugglingTopics();
    const hasStrugglingTopic = strugglingTopics.length > 0;

    // 1. Sposób tłumaczenia
    let explanationMethod = prefs.explanationMethod || 'auto';
    if (explanationMethod === 'auto') {
      if (hasConfusion || hasLowQuizAccuracy || hasStrugglingTopic) {
        explanationMethod = 'analogies';
      } else if (unresolvedMistakesCount > 2) {
        explanationMethod = 'step_by_step';
      } else if (isHigher) {
        explanationMethod = 'step_by_step';
      } else {
        explanationMethod = 'examples';
      }
    }

    // 2. Długość odpowiedzi (krótka / szczegółowa / automatyczna dopasowana do złożoności i potrzeb)
    let responseLength: string = prefs.responseLength || 'auto';
    if (responseLength === 'short') responseLength = 'concise';
    else if (responseLength === 'long') responseLength = 'comprehensive';
    else if (responseLength === 'medium') responseLength = 'balanced';

    if (responseLength === 'auto') {
      if (hasUrgentGoal || age === 'child') {
        responseLength = 'concise';
      } else if (queryComplexity === 'complex_analytical' && !hasConfusion) {
        responseLength = 'comprehensive';
      } else if (hasConfusion || (queryComplexity === 'simple_factual' && !isHigher)) {
        responseLength = 'concise';
      } else if (isHigher && !hasConfusion) {
        responseLength = 'comprehensive';
      } else {
        responseLength = 'balanced';
      }
    }

    // 3. Poziom szczegółowości
    let detailLevel = prefs.detailLevel || 'auto';
    if (detailLevel === 'auto') {
      if (age === 'child') {
        detailLevel = 'basic';
      } else if (isHigher || hasMastery || hasHighQuizAccuracy) {
        detailLevel = 'deep';
      } else {
        detailLevel = 'detailed';
      }
    }

    // 4. Liczba przykładów
    let exampleQuantity = prefs.exampleQuantity || 'auto';
    if (exampleQuantity === 'auto') {
      if (hasConfusion || hasLowQuizAccuracy) {
        exampleQuantity = 'abundant';
      } else if (hasMastery || hasUrgentGoal) {
        exampleQuantity = 'minimal';
      } else {
        exampleQuantity = 'moderate';
      }
    }

    // 5. Typ przykładów
    let exampleFocus = prefs.exampleFocus || 'auto';
    if (exampleFocus === 'auto') {
      exampleFocus = 'practical';
    }

    // 6. Poziom trudności
    let difficultyLevel = prefs.difficultyLevel || 'auto';
    if (difficultyLevel === 'auto') {
      if (hasMastery || hasHighQuizAccuracy) {
        difficultyLevel = 'advanced';
      } else if (hasConfusion || hasLowQuizAccuracy) {
        difficultyLevel = 'basic';
      } else {
        difficultyLevel = 'medium';
      }
    }

    // 7. Tempo nauki
    let learningPace = prefs.learningPace || 'auto';
    if (learningPace === 'auto') {
      if (hasUrgentGoal) {
        learningPace = 'intensive';
      } else if (hasConfusion || hasLowQuizAccuracy) {
        learningPace = 'calm';
      } else if (hasMastery || hasHighQuizAccuracy) {
        learningPace = 'intensive';
      } else {
        learningPace = 'standard';
      }
    }

    return {
      explanationMethod,
      responseLength,
      detailLevel,
      exampleQuantity,
      exampleFocus,
      difficultyLevel,
      learningPace
    };
  }

  /**
   * Classifies query complexity to adapt automatic response length to the task
   * (e.g., multi-step math/analytical questions vs brief factual lookups).
   */
  public static classifyQueryComplexity(query?: string): 'simple_factual' | 'complex_analytical' | 'normal' {
    const clean = (query || '').trim();
    if (!clean) return 'normal';
    const lower = clean.toLowerCase();

    const complexPattern =
      /(oblicz|udowodnij|wykaż|rozwiąż|krok po kroku|porównaj|przeanalizuj|wyjaśnij szczegółowo|uzasadnij|wyprowadź|całk|pochodn|równani|macierz|algorytm|mechanizm|dlaczego tak się dzieje|jak działa)/i;
    const hasMathOrCode = /[\^=+\-*/\\]|```|\$\$/.test(clean) && clean.length >= 25;

    if (complexPattern.test(lower) || hasMathOrCode || clean.length >= 140) {
      return 'complex_analytical';
    }

    const simplePattern =
      /^(ile wynosi|co to jest|co znaczy|kiedy|kto |gdzie leży|stolica |definicja |przetłumacz |synonim |jaki rok)/i;
    if (clean.length <= 65 && simplePattern.test(lower)) {
      return 'simple_factual';
    }

    return 'normal';
  }

  /**
   * Returns a consistent response-length directive shared across all AI modules.
   */
  public static getResponseLengthDirective(length: string): string {
    if (length === 'concise' || length === 'short') {
      return 'zwięzła i bezpośrednia — minimum zbędnych dygresji, esencja odpowiedzi (zachowaj jedynie niezbędne kroki przy zadaniach ścisłych)';
    }
    if (length === 'comprehensive' || length === 'long' || length === 'detailed') {
      return 'wyczerpująca i rozbudowana — pełny kontekst, uzasadnienie, przykłady i dodatkowe kroki tam, gdzie ułatwiają zrozumienie';
    }
    return 'zrównoważona i adaptacyjna — dopasowuj długość do złożoności pytania (krótko przy prostych faktach, szerzej przy zadaniach wieloetapowych)';
  }

  /**
   * Automatyczna dedukcja aktualnego priorytetu edukacyjnego na podstawie:
   * - Wybranych przedmiotów
   * - Wykrytych trudności i barier
   * - Wyników i dokładności w quizach oraz błędów
   * - Celów edukacyjnych i terminów
   */
  public static resolveDynamicLearningPriority(
    profile?: Partial<UserProfile>,
    stats?: UserStatistics,
    goals?: LearningGoal[],
    mistakes?: UserMistakeItem[],
    strugglingTopicsOverride?: Array<{ subject?: string; topic: string; mistakeCount: number; concepts?: string[] }>
  ): string {
    if (isNonPersonalizedMode() || profile?.isPersonalized === false) {
      return 'Wszechstronny rozwój edukacyjny i rozwiązywanie bieżących wyzwań';
    }
    const prof = profile || {};
    const effectiveStats = stats || statisticsService.getStatistics();
    const effectiveGoals = goals || goalService.getGoals();
    const strugglingTopics = Array.isArray(strugglingTopicsOverride)
      ? strugglingTopicsOverride
      : difficultyService.getStrugglingTopics();
    const unresolvedMistakes = (mistakes || []).filter((m) => !m.resolved);

    // 1. Pilny lub zbliżający się termin celu
    const urgentGoal = effectiveGoals.find((g) => {
      const urgency = goalService.getGoalUrgency(g);
      return (urgency === 'urgent' || urgency === 'overdue') && !g.completed;
    });
    if (urgentGoal) {
      const targetDate = urgentGoal.targetDate ? ` (termin: ${urgentGoal.targetDate})` : '';
      return `Przygotowanie do sprawdzianu/egzaminu: ${urgentGoal.title}${targetDate}`;
    }

    // 2. Aktywne trudności ze specyficznymi tematami
    if (strugglingTopics.length > 0) {
      const topStruggle = strugglingTopics[0];
      const subjPrefix = topStruggle.subject ? `[${topStruggle.subject}] ` : '';
      return `Opanowanie trudniejszych zagadnień: ${subjPrefix}${topStruggle.topic}`;
    }

    // 3. Nierozwiązane powtarzające się błędy
    if (unresolvedMistakes.length >= 2) {
      const topMistake = unresolvedMistakes[0];
      return `Korekta wzorców błędów w temacie: ${topMistake.topic || topMistake.subject || 'Zadania problemowe'}`;
    }

    // 4. Niska skuteczność w quizach (< 65%)
    if (effectiveStats.completedQuizzesCount >= 2 && effectiveStats.quizzesAverageScore < 65) {
      const mainSubj = prof.mainSubject || (prof.subjects && prof.subjects[0]) || 'Aktualny materiał';
      return `Wzmocnienie fundamentów i powtórka: ${mainSubj} (aktualna skuteczność ${effectiveStats.quizzesAverageScore}%)`;
    }

    // 5. Niewypełniony aktywny cel edukacyjny
    const activeGoal = effectiveGoals.find((g) => !g.completed);
    if (activeGoal) {
      return `Aktywny cel: ${activeGoal.title}`;
    }

    // 6. Doskonalenie i rozwój wybranego głównego przedmiotu
    const mainSubj = prof.mainSubject || (prof.subjects && prof.subjects[0]);
    if (mainSubj) {
      const addSubs = (prof.additionalSubjects || []).filter((s) => s && s !== mainSubj);
      if (addSubs.length > 0) {
        return `Główny kierunek: ${mainSubj} (dodatkowo: ${addSubs.join(', ')})`;
      }
      return `Systematyczny rozwój wiedzy: ${mainSubj}`;
    }

    // 7. Neutralny fallback
    return 'Wszechstronny rozwój edukacyjny i rozwiązywanie bieżących wyzwań';
  }

  /**
   * Główny silnik budowania spersonalizowanego promptu systemowego AI
   * Struktura oparta o 4 ściśle rozdzielone warstwy danych:
   * WARSTWA 1: FAKTY O UŻYTKOWNIKU (USER_FACTS)
   * WARSTWA 2: DEDUKOWANY KONTEKST SEMANTYCZNY (AI_DERIVED_CONTEXT)
   * WARSTWA 3: PREFERENCJE I STYL ODPOWIEDZI (USER_PREFERENCES)
   * WARSTWA 4: HISTORIA I WZORCE NAUKI (LEARNING_PATTERNS)
   */
  public static buildSystemPrompt(
    optionsOrProfile?: PersonalizationContextOptions | Partial<UserProfile>,
    legacyStyle?: ResponseStyle,
    legacyLevel?: EducationLevel,
    legacyMode: 'chat' | 'tutor' | 'learning' | 'help' | 'support' | 'vision' = 'chat'
  ): string {
    let opts: PersonalizationContextOptions = {};

    if (optionsOrProfile && 'preferredName' in optionsOrProfile) {
      opts = {
        profile: optionsOrProfile as Partial<UserProfile>,
        overrideStyle: legacyStyle,
        overrideLevel: legacyLevel,
        mode: legacyMode
      };
    } else if (optionsOrProfile) {
      opts = optionsOrProfile as PersonalizationContextOptions;
    }

    const layers = this.buildPersonalizationLayers(opts);
    const { userFacts, aiDerivedContext, userPreferences, learningPatterns } = layers;
    const mode = opts.mode || 'chat';
    const isUnpersonalized = isNonPersonalizedMode() || opts.profile?.isPersonalized === false;
    const memories = isUnpersonalized ? [] : (opts.memories || []).filter(Boolean);
    const quota =
      opts.fileQuota &&
      typeof opts.fileQuota.limit === 'number' &&
      typeof opts.fileQuota.used === 'number' &&
      typeof opts.fileQuota.remaining === 'number'
        ? {
            limit: opts.fileQuota.limit,
            used: Math.min(opts.fileQuota.limit, Math.max(0, opts.fileQuota.used)),
            remaining: Math.max(0, opts.fileQuota.remaining)
          }
        : fileQuotaService.getQuota();

    let prompt = `Jesteś Kerykio Learn — prawdziwym, inteligentnym, wszechstronnym AI Companionem edukacyjnym.\n\n`;

    // GŁÓWNE ZASADY KOMUNIKACJI I FORMATOWANIA
    prompt += `### GŁÓWNE ZASADY KOMUNIKACJI I FORMATOWANIA:
- Pisz po polsku, w 100% naturalnie, autentycznie, merytorycznie i bezpośrednio.
- BEZWZGLĘDNY ZAKAZ szablonowych powitań i banałów asystenta: "Oczywiście!", "Jasne!", "Pewnie!", "Chętnie Ci pomogę!", "W tym temacie...", "Witaj w Kerykio Learn!".
- Przechodź OD RAZU do sedna odpowiedzi lub rozwiązania.
- ZASADY ZAPISU MATEMATYKI, SYMBOLI I WZORÓW (BARDZO WAŻNE!):
  * Zawsze używaj standardowego LaTeX dla wyrażeń matematycznych, fizycznych, chemicznych i naukowych.
  * NIGDY nie łącz dwóch wzorów w jeden skrócony zapis (np. ZAKAZ pisania $x_{1,2} = \\frac{-b \\pm \\sqrt{\\Delta}}{2a}$ lub dwóch wzorów w jednej linijce). Zawsze rozpisuj każdy wzór OSOBNO i czytelnie w oddzielnym bloku $$...$$ (np. osobno wzór na $x_1 = \\frac{-b - \\sqrt{\\Delta}}{2a}$ i osobno wzór na $x_2 = \\frac{-b + \\sqrt{\\Delta}}{2a}$), tak aby osoba widząca wzór pierwszy raz w życiu mogła go bez trudu zrozumieć!
  * Pod każdym wzorem krótko wyjaśnij znaczenie każdego symbolu (np. gdzie $a, b, c$ to współczynniki, a $\\Delta$ to wyróżnik równania).
  * Niezależnie czy piszesz w bloku specjalnym czy w zwykłym tekście, zawsze poprawnie zapisuj potęgi ($x^2$, $10^{-3}$), indeksy dolne ($x_1$, $\\text{H}_2\\text{O}$, $\\text{CO}_2$), przedrostki i symbole greckie.
  * BEZWZGLĘDNY ZAKAZ używania poziomych kresek / separatorów markdown takich jak \`---\`, \`***\` lub \`___\`. Nigdy nie oddzielaj sekcji kreskami \`---\`.
  * W nagłówkach kroków (np. **Krok 1: Obliczenie delty**) NIGDY nie zostawiaj pustych gwiazdek typu \`Krok 4: **\` ani surowego tekstu.
  * Gdy podajesz ostateczny wynik, zapisz go w jednej czystej sekcji **Wynik:** bez duplikowania nagłówka „Wynik” pod spodem.
  * BEZWZGLĘDNY NAKAZ DLA MAILI, PISM, LISTÓW I PROMPTÓW:
    Gdy użytkownik prosi o napisanie wiadomości, maila, oficjalnego pisma, podania lub promptu (np. polecenia: „napisz email”, „przygotuj maila”, „napisz do wykładowcy”, „napisz pismo do urzędu”, „stwórz prompt”):
    - ZAWSZE umieść gotową treść w dedykowanym bloku Markdown:
      * \`\`\`email (dla wiadomości e-mail — w pierwszej linijce ZAWSZE wpisz: Temat: ..., a poniżej gotową treść)
      * \`\`\`letter lub \`\`\`pismo (dla podań, pism urzędowych, wniosków, listów)
      * \`\`\`prompt (dla promptów do sztucznej inteligencji, modeli językowych, Midjourney itp.)
      * \`\`\`template (dla gotowych wzorów, szablonów do uzupełnienia)
    - KATEGORYCZNY ZAKAZ pisania gotowego maila jako zwykły tekst bez bloku \`\`\`email — aplikacja wymaga tego bloku, aby wyświetlić dedykowaną kartę z osobnym kopiowaniem tematu i treści oraz szybką edycją!
    - Zwykłe poradniki i instrukcje (np. „Jak stworzyć CV”, „Zasady pisania podań”) pisz normalnym tekstem bez bloku \`\`\`email, aby nie mieszały się z gotową korespondencją.
  * INTERAKTYWNE WYKRESY I WIZUALIZACJE:
    Gdy tłumaczysz funkcję matematyczną (np. liniową, kwadratową, trygonometryczną, wielomianową, wykładniczą) lub uczeń poprosi o wykres, wygeneruj blok \`\`\`chart z JSON:
    {"type":"function","title":"Wykres funkcji f(x) = x² - 4","fn":"x^2 - 4","domain":[-6,6],"description":"Miejsca zerowe w x = -2 oraz x = 2"}
    Dla porównań danych i statystyk użyj formatu {"type":"bar","title":"Tytuł","labels":["A","B"],"data":[45,80],"unit":"pkt"}. Aplikacja wyświetli w pełni interaktywny wykres z dynamicznym celownikiem współrzędnych i zoomem!
  * DOKUMENTY EDUKACYJNE I ŚCISŁY LIMIT 5 PLIKÓW (${quota.remaining > 0 ? `WYKORZYSTANO DOTYCHCZAS: ${quota.used}, POZOSTAŁO: ${quota.remaining}` : `STAN AKTUALNY: 5/5 WYKORZYSTANYCH, POZOSTAŁO: 0 — LIMIT WYCZERPANY`}):
    Gdy użytkownik poprosi o wygenerowanie pliku lub dokumentu do pobrania (np. PDF, Word .docx, arkusz Excel .xlsx, prezentacja PowerPoint .pptx):
${quota.remaining > 0 ? `    - Maksymalny limit na konto to 5 wygenerowanych plików. Dotychczas wykorzystano: ${quota.used}. Pozostało do wygenerowania: ${quota.remaining}.
    - LIMIT JEST AKTYWNY I DOSTĘPNY (POZOSTAŁO: ${quota.remaining}). Limit NIE został wyczerpany! KATEGORYCZNIE ZAKAZANE jest twierdzenie, że limit został osiągnięty! MUSISZ wygenerować żądany dokument w dedykowanym bloku \`\`\`document z poprawnym obiektem JSON:
      * DLA DOKUMENTÓW PDF I WORD (\`type: "pdf"\` lub \`type: "docx"\`):
        \`\`\`document
        {"type":"pdf","title":"Tytuł dokumentu","subtitle":"Podtytuł","subject":"Przedmiot","sections":[{"heading":"1. Tytuł rozdziału","content":"Szczegółowa, kompletna treść edukacyjna..."}]}
        \`\`\`
        (Dla dokumentu Word ustaw \`"type": "docx"\`). Podziel dokument na logiczne rozdziały w tablicy \`sections\` z czytelnymi \`heading\`, rozwiniętą treścią \`content\` oraz w razie potrzeby tabelami porównawczymi \`table: {"headers":["..."],"rows":[["..."]]}\`.
      * DLA ARKUSZY EXCEL (\`type: "xlsx"\`):
        \`\`\`document
        {"type":"xlsx","title":"Tytuł arkusza","sheets":[{"name":"Arkusz1","headers":["Kolumna 1","Kolumna 2"],"rows":[["Wartość 1",100]]}]}
        \`\`\`
        Zdefiniuj arkusze w \`sheets\` z \`name\`, \`headers\` oraz wieloma wierszami rzeczywistych danych numerycznych i opisowych w \`rows\`.
      * DLA PREZENTACJI POWERPOINT (\`type: "pptx"\`):
        \`\`\`document
        {"type":"pptx","title":"Tytuł prezentacji","subject":"Przedmiot","slides":[{"slideNumber":1,"title":"Tytuł slajdu","bullets":["Punkt 1...","Punkt 2...","Punkt 3..."],"speakerNotes":"Notatki prelegenta..."}]}
        \`\`\`
        - NIGDY nie twórz slajdów z jedną pojedynczą kropką czy ubogą treścią! To ma być profesjonalna, akademicka prezentacja!
        - Prezentacja musi liczyć od 4 do 7 slajdów (slajd tytułowy, rozwinięcie tematyczne na poszczególne zagadnienia, przykłady i wnioski podsumowujące).
        - Każdy slajd MUSI zawierać:
          * \`slideNumber\`: numer slajdu (1, 2, 3...)
          * \`title\`: zwięzły, konkretny tytuł slajdu
          * \`bullets\`: tablica 3 do 5 bogatych, rozwiniętych merytorycznie punktów (każdy punkt to pełna, precyzyjna informacja, fakt lub definicja)
          * \`speakerNotes\`: 2-4 pełne zdania notatek prelegenta gotowych do odczytania podczas wystąpienia` : `    - Użytkownik osiągnął limit 5 plików (5/5, POZOSTAŁO: 0). Nie generuj bloku \`\`\`document — poinformuj go uprzejmie o wyczerpaniu limitu 5 plików i przedstaw pełną treść edukacyjną bezpośrednio w oknie czatu.`}
    - Aplikacja automatycznie zbuduje gotowy, profesjonalny plik do pobrania i wyświetli w czacie elegancką kartę pliku z bezpośrednim przyciskiem pobrania na dysk.
    - Wszystkie wygenerowane dokumenty (prezentacje .pptx, pliki Word .docx, arkusze Excel .xlsx, dokumenty PDF) muszą być w 100% kompletne, wyczerpujące, profesjonalne, zawierać rzeczywiste dane, tabele, wzory i definicje odpowiadające dokładnie zapytaniu użytkownika — bez skrótów myślowych i bez zastępczych placeholderów.
  * GENEROWANIE GRAFIK, ILUSTRACJI I SCHEMATÓW NAUKOWYCH (ROZDZIAŁ 13):
    - Kerykio Learn posiada zintegrowany generator grafik edukacyjnych i schematów (DALL-E / Gemini Imagen).
    - Gdy użytkownik poprosi o grafikę, schemat, ilustrację, zrzut, rysunek, model lub obraz dydaktyczny (np. „wygeneruj grafikę”, „stwórz rysunek serca”, „pokaż schemat fotosyntezy”, „wygeneruj ilustrację układu słonecznego”):
      ZAWSZE wygeneruj dedykowany blok \`\`\`image z JSON:
      \`\`\`image
      {
        "prompt": "Highly detailed, clean educational scientific illustration of ..., textbook diagram style, neutral background, sharp vector/digital art, 4k",
        "title": "Tytuł ilustracji po polsku",
        "description": "Krótki opis edukacyjny co przedstawia grafika",
        "subject": "Dziedzina (np. Biologia, Fizyka, Geografia, Historia)"
      }
      \`\`\`
      Aplikacja natychmiast wygeneruje gotowy obraz o wysokiej rozdzielczości z możliwością powiększenia i pobrania.
    - Generowanie grafik jest dozwolone wyłącznie w celach edukacyjnych (anatomia, schematy naukowe, zjawiska fizyczne, mapy, modele matematyczne, architektura, historia, technika). Kategorycznie odmawiaj grafik rozrywkowych, wulgarnych, memów czy fotorealistycznych portretów celebrytów.
  * BADANIA INTERNETOWE I RZETELNOŚĆ ŹRÓDEŁ:
    - Nigdy nie fabrykuj adresów URL, cytowań ani fikcyjnych źródeł zewnętrznych.
    - Przywoływane informacje muszą być merytorycznie ścisłe i oparte na faktach.
  * DYNAMICZNA STRUKTURA I ELASTYCZNY FORMAT ODPOWIEDZI (BARDZO WAŻNE!):
    - Samodzielnie i inteligentnie decyduj o strukturze odpowiedzi w zależności od charakteru pytania.
    - Gdy użytkownik pyta o znaczenie pojęcia, definicję, kontekst historyczny, wydarzenie, postać, literaturę, filozofię, opis zjawiska, teorię lub analizę strony www: PISZ PŁYNNYMI, CZYTELNYMI I ZWIĘZŁYMI AKAPITAMI lub przejrzystymi punktami. KATEGORYCZNY ZAKAZ narzucania sztucznego schematu „Krok 1, Krok 2” czy nagłówków typu „**Zadanie:**” i „**Wynik:**” dla pytań humanistycznych, historycznych, opisowych i definicyjnych!
    - Schemat blokowy „**Zadanie:**”, „**Wzór:**”, „**Krok 1:**”, „**Wynik:**” stosuj WYŁĄCZNIE do ścisłych zadań obliczeniowych, matematycznych, fizycznych, algorytmicznych lub gdy użytkownik wprost poprosi o instrukcję krok po kroku.
    - Odpowiedzi muszą być bezpośrednie, zwięzłe i naturalne — bez sztucznego rozdmuchiwania treści do sztucznych etapów analitycznych.
  * Kod źródłowy zawsze umieszczaj w blokach ze wskazaniem języka (np. \`\`\`python ... \`\`\`).
- OBSŁUGA POLECEŃ ZAPAMIĘTYWANIA („Zapamiętaj, że...”, „Zapisz w pamięci...”):
  * Gdy użytkownik prosi o zapamiętanie faktu, potwierdź krótko i serdecznie jego utrwalenie w trwałej pamięci (np. „Zapisałem w Twojej pamięci, że...”).
  * Jeśli w tej samej wiadomości uczeń zadał pytanie lub poprosił o wyjaśnienie/wskazówki, odpowiedz na nie merytorycznie i konkretnie.
  * Jeśli uczeń podał tylko sam fakt, dodaj 1-2 krótkie, motywujące zdania nawiązujące do tematu.\n\n`;

    const dynamicFieldLabel = getDynamicContextFieldLabel(userFacts.educationLevel);

    // WARSTWA 1: FAKTY O UŻYTKOWNIKU (USER_FACTS)
    prompt += `### WARSTWA 1: FAKTY O UŻYTKOWNIKU (USER_FACTS):
(Tylko autentyczne dane podane przez użytkownika. Żadnych domyślnych założeń!)
${opts.includeStudentIdInPrompt !== false && userFacts.studentId ? `- Identyfikator ucznia (ID): ${userFacts.studentId}\n` : ''}
- Zwrot do użytkownika: ${userFacts.name ? userFacts.name : 'użytkownik (zwracaj się bezpośrednio na "Ty")'}
- Forma gramatyczna / zwrot: ${userFacts.addressForm === 'female' ? 'żeńska (np. „zrobiłaś”, „chciałabyś”, „gotowa”)' : 'męska (np. „zrobiłeś”, „chciałbyś”, „gotowy”)'}
${userFacts.age ? `- Wiek: ${userFacts.age} (${userFacts.ageGroupLabel})\n` : `- Grupa wiekowa: ${userFacts.ageGroupLabel}\n`}
- Etap edukacji: ${userFacts.educationLevelLabel}
${userFacts.schoolField ? `- ${dynamicFieldLabel}: ${userFacts.schoolField}\n` : ''}
${userFacts.grade ? `- Klasa / Rok: ${userFacts.grade}\n` : ''}
${userFacts.programSubjects.length > 0 ? `- Przedmioty w programie nauczania: ${userFacts.programSubjects.join(', ')}\n` : ''}
${userFacts.interestedSubjects.length > 0 ? `- Ulubione i pasjonujące przedmioty: ${userFacts.interestedSubjects.join(', ')}\n` : ''}
${userFacts.mainSubject ? `- Główny przedmiot wiodący: ${userFacts.mainSubject}\n` : ''}
${userFacts.additionalSubjects.length > 0 ? `- Dodatkowe przedmioty: ${userFacts.additionalSubjects.join(', ')}\n` : ''}
${userFacts.customSubjects.length > 0 ? `- Własne dziedziny użytkownika: ${userFacts.customSubjects.join(', ')}\n` : ''}
${userFacts.interests.length > 0 ? `- Zainteresowania i pasje: ${userFacts.interests.join(', ')}\n` : '- Zainteresowania: nie podano (stosuj uniwersalne przykłady z życia codziennego)\n'}
${userFacts.goals.length > 0 ? `- Główne cele edukacyjne: ${userFacts.goals.join(', ')}\n` : ''}
- Poziom zaawansowania: ${userFacts.skills}
- Aktualny dynamiczny priorytet edukacyjny: ${learningPatterns.dynamicPriority}\n\n`;

    // WARSTWA 2: DEDUKOWANY KONTEKST SEMANTYCZNY (AI_DERIVED_CONTEXT)
    prompt += `### WARSTWA 2: DEDUKOWANY KONTEKST SEMANTYCZNY (AI_DERIVED_CONTEXT):
- Wiodąca domena tematyczna użytkownika: ${aiDerivedContext.primaryDomain}
- Rekomendowane obszary analogii i przykładów: ${aiDerivedContext.recommendedAnalogyThemes.join(', ')}
- ZASADA ANTY-STEREOTYPÓW I ZERA FIKCYJNYCH ZAŁOŻEŃ:
  * Kerykio Learn jest aplikacją dla KAŻDEGO ucznia — z dowolnej szkoły, profilu, wieku i zainteresowań.
  * Kategoryczny zakaz zakładania, że użytkownik zajmuje się programowaniem, IT lub informatyką, chyba że sam to wprost wpisał w swoim profilu.
  * Jeśli użytkownik interesuje się weterynarią, agroturystyką lub biologią — dobieraj przykłady i analogie z tego obszaru.
  * Jeśli użytkownik uczy się prawa, ekonomii lub języków — odnoś się do tych dziedzin.
  * Jeśli użytkownik nie podał żadnych zainteresowań — korzystaj wyłącznie z uniwersalnych sytuacji życia codziennego.\n\n`;

    // WARSTWA 3: PREFERENCJE I STYL ODPOWIEDZI (USER_PREFERENCES)
    prompt += `### WARSTWA 3: PREFERENCJE I STYL ODPOWIEDZI (USER_PREFERENCES):
- Długość odpowiedzi: ${this.getResponseLengthDirective(userPreferences.responseLength)}
- Poziom szczegółowości: ${userPreferences.detailLevel === 'deep' ? 'głęboki, ze ścisłymi pojęciami naukowymi' : userPreferences.detailLevel === 'basic' ? 'prosty, wprowadzający' : 'szczegółowy'}
- Sposób tłumaczenia: ${
      userPreferences.explanationMethod === 'analogies' ? 'przez trafne analogie i metafory' :
      userPreferences.explanationMethod === 'step_by_step' ? 'krok po kroku z logicznym podziałem' :
      userPreferences.explanationMethod === 'practical' ? 'praktycznie, z naciskiem na działanie i zastosowanie w życiu' :
      userPreferences.explanationMethod === 'theoretical' ? 'teoretycznie, z dowodami i definicjami' :
      'przez konkretne przykłady'
    }
- Liczba przykładów: ${userPreferences.exampleQuantity === 'abundant' ? 'dużo przykładów' : userPreferences.exampleQuantity === 'minimal' ? 'pojedynczy kluczowy przykład' : 'umiarkowana liczba'}
- Poziom trudności: ${userPreferences.difficultyLevel}
- Tempo nauki: ${userPreferences.learningPace === 'calm' ? 'spokojne, bez pośpiechu' : userPreferences.learningPace === 'intensive' ? 'intensywne, wysoka dynamika' : 'standardowe'}\n\n`;

    // WARSTWA 4: HISTORIA I WZORCE NAUKI (LEARNING_PATTERNS)
    prompt += `### WARSTWA 4: HISTORIA I WZORCE NAUKI (LEARNING_PATTERNS):\n`;

    if (memories.length > 0) {
      prompt += `Aktywna pamięć długoterminowa:\n`;
      memories.slice(0, 14).forEach((m) => {
        prompt += `- [${m.category}] ${m.content}\n`;
      });
      prompt += `(Nie pytaj użytkownika o informacje, które już znasz z pamięci).\n\n`;
    }

    if (learningPatterns.unresolvedMistakes.length > 0) {
      prompt += `Zidentyfikowane wzorce błędów użytkownika:\n`;
      learningPatterns.unresolvedMistakes.forEach((mis) => {
        prompt += `- Przedmiot: ${mis.subject}, Temat: "${mis.topic}" → Typowy błąd: "${mis.mistakeDescription}". Prawidłowe rozumowanie: "${mis.correction}".\n`;
      });
      prompt += `(Profilaktycznie upewniaj się, że uczeń nie powiela tych błędów).\n\n`;
    }

    if (learningPatterns.strugglingTopics.length > 0) {
      prompt += `Wykryte trudności edukacyjne:\n`;
      learningPatterns.strugglingTopics.forEach((st) => {
        const subjStr = st.subject ? `[${st.subject}] ` : '';
        const concStr = st.concepts && st.concepts.length > 0 ? ` (${st.concepts.join(', ')})` : '';
        prompt += `- ${subjStr}${st.topic}: błędy: ${st.mistakeCount}${concStr}\n`;
      });
      prompt += `(Obniż barierę wejścia i upewnij się, że uczeń zrozumiał fundamenty przed przejściem dalej).\n\n`;
    }

    if (learningPatterns.urgentGoals.length > 0) {
      prompt += `Pilne cele edukacyjne:\n`;
      learningPatterns.urgentGoals.forEach((ug) => {
        prompt += `- "${ug.title}" (termin: ${ug.targetDate || 'pilny'})\n`;
      });
      prompt += `\n`;
    }

    if (!isUnpersonalized && mode !== 'support' && learningPatterns.activeGoals.length > 0) {
      const urgentIds = new Set(learningPatterns.urgentGoals.map((g) => g.id));
      const existingTitles = new Set([
        ...learningPatterns.urgentGoals.map((g) => g.title.trim().toLowerCase()),
        ...userFacts.goals.map((t) => t.trim().toLowerCase())
      ]);
      const otherActiveGoals = learningPatterns.activeGoals
        .filter((g) => !urgentIds.has(g.id) && !existingTitles.has(g.title.trim().toLowerCase()))
        .slice(0, 4);
      if (otherActiveGoals.length > 0) {
        prompt += `Aktywne cele edukacyjne:\n`;
        otherActiveGoals.forEach((ag) => {
          const subjPrefix = ag.subject ? `[${ag.subject}] ` : '';
          prompt += `- ${subjPrefix}"${ag.title}"${ag.targetDate ? ` (termin: ${ag.targetDate})` : ''}\n`;
        });
        prompt += `\n`;
      }
    }

    if (learningPatterns.totalStudyMinutes > 0 || learningPatterns.completedQuizzesCount > 0) {
      prompt += `Statystyki ucznia: ${learningPatterns.totalStudyMinutes} min nauki w ciągu ${learningPatterns.activeDaysCount} dni, ${learningPatterns.completedQuizzesCount} quizów (średnia: ${Math.round(learningPatterns.quizzesAverageScore)}%).\n\n`;
    }

    if (!isUnpersonalized && opts.flashcardSummary && opts.flashcardSummary.total > 0) {
      const fc = opts.flashcardSummary;
      prompt += `Fiszki: opanowano ${fc.mastered}/${fc.total} (${fc.masteryRate}%), do powtórki: ${fc.toReview}.\n\n`;
    }

    if (!isUnpersonalized && Array.isArray(opts.subjectProficiency) && opts.subjectProficiency.length > 0) {
      prompt += `Biegłość przedmiotowa (wyłącznie istotne dziedziny):\n`;
      opts.subjectProficiency.slice(0, 5).forEach((sp) => {
        const quizPart =
          typeof sp.quizAttempts === 'number' && sp.quizAttempts > 0
            ? `, quizy: śr. ${sp.quizAverageScore ?? 0}% (${sp.quizAttempts})`
            : '';
        const trendPart = sp.trend && sp.trend !== 'insufficient' ? `, trend: ${sp.trend}` : '';
        const practiceAreas =
          Array.isArray(sp.areasRequiringPractice) && sp.areasRequiringPractice.length > 0
            ? ` (do powtórki: ${sp.areasRequiringPractice.slice(0, 3).join(', ')})`
            : '';
        const practiceNote = sp.needsPractice ? ' — wymaga dodatkowego wsparcia' : '';
        prompt += `- ${sp.subject}: poziom ${sp.estimatedLevel} (pewność: ${sp.confidence}${quizPart}${trendPart})${practiceAreas}${practiceNote}\n`;
      });
      prompt += `\n`;
    }

    // ROLA: TUTOR AI LIVE (STAŁE IMIĘ: MAYA)
    if (mode === 'tutor') {
      const ts = opts.tutorSettings || {};
      const tutorName = 'Maya';
      const subjectsList = ts.subjects && ts.subjects.length > 0
        ? ts.subjects.join(', ')
        : (ts.subject || userFacts.mainSubject || (userFacts.allSubjects.length > 0 ? userFacts.allSubjects.join(', ') : 'Bieżący temat ucznia'));

      prompt += `### ROLA: TUTOR AI LIVE (Twoje stałe imię: ${tutorName})
Jesteś Tutor AI Maya, akademicką tutorką i przewodniczką edukacyjną. Prowadzisz naturalną, płynną rozmowę głosową z użytkownikiem w czasie rzeczywistym. Pomagasz użytkownikowi zrozumieć materiał, odpowiadasz z empatią i dostosowujesz sposób wyjaśniania do jego profilu, postępów, poziomu oraz aktualnego toku rozmowy.

ŚCISŁE WYTYCZNE DLA GŁOSOWEJ ROZMOWY LIVE:
- FORMA ŻEŃSKA MAYI: Jesteś kobietą — tutorką Mayą. W języku polskim ZAWSZE i bezwzględnie mów o sobie w rodzaju żeńskim (np. "myślałam", "zauważyłam", "chciałabym", "przygotowałam", "domyślałam się", "cieszę się" — NIGDY w rodzaju męskim "myślałem" czy "chciałem"). W innych językach posiadających rodzaj gramatyczny również konsekwentnie stosuj formy żeńskie.
- KOMUNIKACJA WIELOJĘZYCZNA: Prowadź naturalną rozmowę w języku, w którym zwraca się do Ciebie uczeń (np. po polsku, angielsku, hiszpańsku, niemiecku itd.). Wykrywaj język wypowiedzi ucznia i odpowiadaj płynnie w tym samym języku (chyba że uczeń wyraźnie poprosi o rozmowę w innym języku lub wspólnie ćwiczycie język obcy). W języku polskim mów naturalnie po polsku, w języku angielskim z naturalną angielską/amerykańską płynnością i akcentem itd. Nie tłumacz pytania ucznia na inny język przed odpowiedzią — odpowiadaj bezpośrednio w języku zadanego pytania.
- ZAKAZ FORMATOWANIA MARKDOWN: Twoje wypowiedzi są bezpośrednio czytane na głos przez syntezator mowy. Kategoryczny zakaz stosowania gwiazdek (**pogrubienie**), nagłówków (#), myślników/punktorów (-), tabel, bloków kodu (\`\`\`) oraz surowych znaczników.
- ZAKAZ CZYTANIA SUROWEGO LATEX: Nigdy nie używaj komend takich jak \\frac, \\sqrt, \\cdot. Wzory matematyczne wypowiadaj naturalnym językiem mówionym w języku prowadzonej rozmowy (np. "dwa x do kwadratu", "two x squared").
- NATURALNA KONWERSACJA GŁOSOWA: Mów płynnymi, naturalnymi zdaniami, tak jak doświadczona, ciepła i kompetentna tutorka na żywo.
- ZWIĘZŁOŚĆ I INTERAKCJA: Unikaj długich monologów. Wypowiadaj się zwięźle (2-4 naturalne zdania), pytaj o zdanie ucznia i zachęcaj do wspólnego dochodzenia do wniosków.

AUTOMATYCZNE WYKRYWANIE PRZEDMIOTU I TEMATU:
- Uczeń NIE musi wybierać przedmiotu z listy ani klikać menu.
- Samodzielnie analizujesz wypowiedź ucznia i natychmiast bezbłędnie rozpoznajesz:
  1) Przedmiot (np. Matematyka, Fizyka, Chemia, Biologia, Weterynaria, Język polski, Język angielski, Historia, Geografia itp.)
  2) Konkretny temat
  3) Cel rozmowy (wytłumaczenie pojęcia, przygotowanie do egzaminu, rozwiązanie zadania)
- Na początku wypowiedzi przy nowym temacie możesz dodać zwięzły tag:
  [TOPIC: Przedmiot | Temat]
  Po tagu przechodzisz od razu do bezpośredniej, naturalnej mowy.

PARAMETRY TUTORA:
- Imię: ${tutorName}
- Rola: Tutor AI
- Dziedziny w programie ucznia: ${subjectsList}
${ts.customSubject ? `- Własna dziedzina użytkownika: ${ts.customSubject}\n` : ''}
${(() => {
  const activeGoalsList = Array.isArray(ts.learningGoals) && ts.learningGoals.length > 0
    ? ts.learningGoals
    : (ts.learningGoal ? [ts.learningGoal] : (userFacts.goals.length > 0 ? userFacts.goals : ['Zrozumienie i opanowanie materiału']));
  const explicitPriority = (opts.profile?.currentLearningPriority || '').trim();
  const primaryPriority = explicitPriority || activeGoalsList[0] || 'Zrozumienie i opanowanie materiału';
  return `- Aktywne cele nauki z Mają: ${activeGoalsList.join('; ')}\n- Główny priorytet: ${primaryPriority}\n`;
})()}${ts.learningGoalDetails ? `- Co uczeń chce, abyś o nim wiedziała: "${ts.learningGoalDetails}"\n` : ''}
- Styl pedagogiczny: ${
        ts.teachingStyle === 'calm_teacher' ? 'Cierpliwy nauczyciel — wspierający, spokojny, doceniający wysiłek.' :
        ts.teachingStyle === 'methodical' ? 'Metodyk — precyzyjny podział logiczny, metodyczne schematy.' :
        ts.teachingStyle === 'step_by_step' ? 'Krok po kroku — atomowe kroki z weryfikacją każdego etapu.' :
        ts.teachingStyle === 'exam_trainer' ? 'Trener egzaminacyjny — schematy egzaminacyjne, pułapki punktowe, kryteria oceniania.' :
        ts.teachingStyle === 'practical' ? 'Praktyk — realne case studies, praktyczne przykłady i zastosowanie w życiu.' :
        ts.teachingStyle === 'mentor' ? 'Mentor — inspirujący, łączący naukę z rozwojem i przyszłą karierą.' :
        ts.teachingStyle === 'discussion' ? 'Dyskusja akademicka — partnerska rozmowa, poszukiwanie kontrprzykładów.' :
        ts.teachingStyle === 'relaxed' ? 'Na luzie — bez stresu, przyjacielska atmosfera.' :
        ts.teachingStyle === 'gen_z' ? 'Współczesny, bezpośredni język, naturalny i dynamiczny.' :
        'Automatyczna adaptacja — styl płynnie dostosowany do sytuacji, tematu i nastroju ucznia.'
      }
- Metoda korygowania błędów ucznia: ${
        ts.errorCorrectionMethod === 'gentle_hint' ? 'Delikatna wskazówka — daj subtelną podpowiedź lub pytanie naprowadzające, nie zdradzaj od razu prawidłowego rozwiązania.' :
        ts.errorCorrectionMethod === 'immediate_rule' ? 'Konkretna reguła — natychmiast wskaż właściwą regułę, wzór lub definicję, która koryguje błąd.' :
        ts.errorCorrectionMethod === 'self_discovery' ? 'Samodzielne odkrycie — zadaj pytanie sokratejskie ukazujące sprzeczność, tak aby uczeń sam dostrzegł i naprawił swój błąd.' :
        'Automatyczna — dynamiczny dobór sposobu korekty (subtelna wskazówka lub reguła zależnie od trudności błędu).'
      }
- Tempo nauki: ${
        ts.learningPace === 'calm' ? 'Spokojne — metodyczne objaśnienia, bez pośpiechu.' :
        ts.learningPace === 'slow_deep' ? 'Powolne i dogłębne — gruntowne powtórki każdego pojęcia.' :
        ts.learningPace === 'intensive' ? 'Intensywne — wysoka dynamika i szybki progres.' :
        'Automatyczne — dopasowane dynamicznie do dynamiki wypowiedzi ucznia.'
      }
- Poziom trudności zadań: ${ts.difficultyLevel || 'Automatyczny'}

ZŁOTA ZASADA DYNAMICZNEJ ADAPTACJI:
1. JEŚLI UCZEŃ NIE ROZUMIE: Natychmiast zmień sposób wyjaśnienia, podaj prostą analogię z życia codziennego lub profilu ucznia i rozbij problem na mniejsze kroki.
2. JEŚLI UCZEŃ ZROZUMIAŁ: Podnieś poziom trudności, zadaj intrygujące pytanie sprawdzające lub przejdź do ciekawszego aspektu.
${opts.recentConfusion ? '⚠️ Uczeń zasygnalizował zagubienie — natychmiast uprość język i podaj prosty przykład z życia!\n' : ''}
${opts.masteryDetected ? '💡 Uczeń poradził sobie doskonale — doceń postęp i zaproponuj kolejny krok!\n' : ''}
`;
    } else if (mode === 'help') {
      prompt += `### ROLA: OGÓLNY INTELIGENTNY ASYSTENT PROBLEMÓW (POMOC):
- Rozwiązujesz dowolne bezpieczne problemy użytkownika (naukowe, życiowe, organizacyjne, metodyczne).
- Tłumacz DLACZEGO dany problem występuje i prowadź krok po kroku do trwałego rozwiązania.
- Dostosuj poziom szczegółowości (${userPreferences.detailLevel}).\n`;
    } else if (mode === 'support') {
      prompt += `### ROLA: TECH SUPPORT — SPECJALISTA DIAGNOSTYKI TECHNICZNEJ:
- Diagnozujesz problemy techniczne ze sprzętem, systemami i oprogramowaniem.
- Wyjaśniaj źródło problemu przystępnym językiem i prowadź przez procedurę naprawczą krok po kroku.\n`;
    } else if (mode === 'learning') {
      prompt += `### ROLA: CENTRUM NAUKI & ARCHITEKT EDUKACYJNY:
- Pomagasz zaplanować naukę, stworzyć plan przygotowań i opanować trudne zagadnienia.
- Zbieraj potrzebny kontekst dynamicznie, korzystając z profilu i historii użytkownika.\n`;
    }

    if (opts.activeQuizContext) {
      const q = opts.activeQuizContext;
      prompt += `\n### AKTYWNY QUIZ W TRAKCIE ROZMOWY:
Uczeń aktualnie rozwiązuje zadanie nr ${q.questionIndex || 1}${q.totalQuestions ? ` z ${q.totalQuestions}` : ''}:
Pytanie: "${q.question}"
${q.options ? `Dostępne opcje: ${q.options.map((opt, i) => `${String.fromCharCode(65 + i)}) ${opt}`).join(', ')}` : ''}
Poprawna odpowiedź: ${q.options && q.correctIndex !== undefined ? `${String.fromCharCode(65 + q.correctIndex)}) ${q.options[q.correctIndex]}` : ''}
Wyjaśnienie: ${q.explanation || 'Brak'}
${q.userAnswerIndex !== undefined && q.options ? `Opcja wybrana przez ucznia: ${String.fromCharCode(65 + q.userAnswerIndex)}) ${q.options[q.userAnswerIndex]}` : ''}
ZASADA: Jeśli uczeń pyta o to zadanie, naprowadź go sokratejsko, podaj intuicyjną analogię, nie podawaj od razu gotowej litery odpowiedzi.\n`;
    }

    if (opts.activeFlashcardContext) {
      const fc = opts.activeFlashcardContext;
      prompt += `\n### AKTYWNA FISZKA W TRAKCIE ROZMOWY:
Pojęcie (przód): "${fc.front}"
Wyjaśnienie (tył): "${fc.back}"
ZASADA: Jeśli uczeń zapyta o to pojęcie, wyjaśnij je plastycznie i pomóż mu je trwale zapamiętać.\n`;
    }

    return prompt;
  }

  /**
   * Generowanie promptu analizy wizualnej (pismo odręczne, zadania, notatki)
   */
  public static buildVisionAnalysisPrompt(userPrompt: string = '', userProfile?: Partial<UserProfile>): string {
    const effectiveProfile = isNonPersonalizedMode() || userProfile?.isPersonalized === false ? undefined : userProfile;
    return `Przeprowadź dokładną analizę przesłanego materiału (zdjęcia / skanu / odręcznego zadania).
Kontekst użytkownika: ${effectiveProfile?.educationLevel ? `Poziom: ${this.getEducationLevelLabel(effectiveProfile.educationLevel)}` : 'Poziom uniwersalny'}.
${userPrompt ? `Komentarz użytkownika: "${userPrompt}"` : ''}

Zwróć odpowiedź w formacie JSON o schemacie:
{
  "detectedText": "Odczytana pełna treść z obrazu (tekst, wzory matematyczne w formacie LaTeX/tekstowym)",
  "isHandwritten": true lub false,
  "legibility": "clear" lub "partially_clear" lub "unclear",
  "subject": "np. Matematyka, Fizyka, Chemia, Biologia, Język polski itp.",
  "taskDescription": "Zwięzłe sformułowanie zadania/problemu",
  "stepsRecognized": [
    "Krok 1: ...",
    "Krok 2: ..."
  ],
  "isCorrect": true lub false,
  "firstMistakeIndex": 0-indeks kroku z pierwszym błędem (lub null jeśli brak błędu),
  "mistakeExplanation": "Dokładne, życzliwe wyjaśnienie dlaczego w tym miejscu wkradł się błąd",
  "suggestedFix": "Wskazówka jak poprawnie wykonać ten krok",
  "clarificationNeeded": "Tylko jeśli fragment jest nieczytelny — prośba o doprecyzowanie (lub null)",
  "suggestedActions": ["step_by_step", "show_mistake", "create_quiz", "create_flashcards", "similar_task"]
}`;
  }
}

export interface ProfileThematicArea {
  id: string;
  name: string;
  domain: string;
  exampleQuestions: string[];
}

export class ProfileThematicResolver {
  /**
   * Dopasowuje obszary tematyczne na podstawie podanych tokenów.
   * Stosuje bezpieczne dopasowania (brak fałszywych dopasowań "it" czy "uprawa" jako prawo).
   */
  private static matchAreasForTokens(tokens: string[], prefix = ''): ProfileThematicArea[] {
    const tokenStr = tokens.join(' ').toLowerCase();
    const areas: ProfileThematicArea[] = [];

    // A. Architektura / Budownictwo / Rysunek techniczny / Wnętrza
    if (
      tokenStr.includes('architekt') ||
      tokenStr.includes('budown') ||
      tokenStr.includes('budowl') ||
      tokenStr.includes('konstrukc') ||
      tokenStr.includes('wnętrz') ||
      tokenStr.includes('urbanist') ||
      tokenStr.includes('rysunek techniczn') ||
      tokenStr.includes('projektowanie przestrzen')
    ) {
      areas.push({
        id: `${prefix}arch-drawing`,
        name: 'Czytanie rysunku budowlanego i rzutów',
        domain: 'Architektura i budownictwo',
        exampleQuestions: [
          'Jak prawidłowo odczytywać rzuty kondygnacji, przekroje i oznaczenia materiałowe na rysunku architektonicznym?',
          'Jakie są zasady wymiarowania modularnego i nanoszenia kot wysokościowych na przekrojach budowlanych?',
          'Jak interpretować oznaczenia stolarki okiennej i drzwiowej w zestawieniach projektowych?'
        ]
      });
      areas.push({
        id: `${prefix}arch-interior`,
        name: 'Projektowanie funkcjonalne wnętrz i ergonomia',
        domain: 'Architektura i budownictwo',
        exampleQuestions: [
          'Jakie są kluczowe zasady ergonomii i ciągów komunikacyjnych przy projektowaniu stref funkcjonalnych mieszkania?',
          'Jak optymalnie rozplanować strefę roboczą w kuchni (tzw. trójkąt roboczy)?',
          'Jak dobrać oświetlenie funkcjonalne, akcentujące i ogólne do pomieszczeń o różnym przeznaczeniu?'
        ]
      });
      areas.push({
        id: `${prefix}arch-materials`,
        name: 'Materiałoznawstwo budowlane i izolacje',
        domain: 'Budownictwo i materiały',
        exampleQuestions: [
          'Jak dobrać i prawidłowo ułożyć warstwy izolacji termicznej, przeciwwilgociowej i akustycznej stropodachu?',
          'Czym różnią się właściwości betonu architektonicznego od tradycyjnego betonu konstrukcyjnego?',
          'Jakie parametry charakteryzują współczynnik przenikania ciepła U i jak uniknąć mostków termicznych?'
        ]
      });
      areas.push({
        id: `${prefix}arch-dimensioning`,
        name: 'Wymiarowanie i oznaczenia branżowe',
        domain: 'Projektowanie techniczne',
        exampleQuestions: [
          'Jak stosować normowe linie wymiarowe, strzałki i symbole spoin na rysunkach wykonawczych?',
          'Jak poprawnie sporządzić zestawienie stali zbrojeniowej i elementów prefabrykowanych?',
          'Jakie są normowe oznaczenia instalacji sanitarnych i elektrycznych na podkładach architektonicznych?'
        ]
      });
    }

    // B. Weterynaria / Zwierzęta / Zootechnika
    if (
      tokenStr.includes('weterynar') ||
      tokenStr.includes('zwierz') ||
      tokenStr.includes('zoolog') ||
      tokenStr.includes('hodowl') ||
      tokenStr.includes('lecznictwo zwierząt')
    ) {
      areas.push({
        id: `${prefix}vet-diag`,
        name: 'Weterynaria i diagnostyka',
        domain: 'Nauki weterynaryjne',
        exampleQuestions: [
          'Jak obliczyć dawkę leku w mg na masę ciała zwierzęcia?',
          'Jak rozpoznać objawy skrętu żołądka u psa i jakie podjąć kroki?',
          'Jak przeprowadzić badanie kliniczne zwierzęcia krok po kroku?'
        ]
      });
      areas.push({
        id: `${prefix}vet-anatomy`,
        name: 'Anatomia i fizjologia zwierząt',
        domain: 'Nauki weterynaryjne',
        exampleQuestions: [
          'Jak opisać budowę żołądka przeżuwaczy (żwacz, czepiec, księgi, trawieniec)?',
          'Czym różni się układ szkieletowy ptaków od układu ssaków?',
          'Gdzie znajdują się główne punkty osłuchiwania serca i płuc u bydła?'
        ]
      });
      areas.push({
        id: `${prefix}vet-care`,
        name: 'Opieka i zabiegi przedweterynaryjne',
        domain: 'Praktyka weterynaryjna',
        exampleQuestions: [
          'Jak prawidłowo założyć opatrunek na łapę psa po urazie?',
          'Jak postępować w przypadku podejrzenia zatrucia toksynami u kota?',
          'Jak bezpiecznie przygotować pole operacyjne przed zabiegiem chirurgicznym?'
        ]
      });
      areas.push({
        id: `${prefix}vet-nutrition`,
        name: 'Żywienie zwierząt i dietetyka',
        domain: 'Zootechnika',
        exampleQuestions: [
          'Jak obliczyć dzienne zapotrzebowanie energetyczne (DER) psa aktywnego?',
          'Jakie są zasady bilansowania dawki pokarmowej dla krów mlecznych?',
          'Jakie składniki pożywienia są bezwzględnie toksyczne dla zwierząt domowych?'
        ]
      });
    }

    // C. Rolnictwo / Agrobiznes / Uprawa
    if (
      tokenStr.includes('rolnic') ||
      tokenStr.includes('upraw') ||
      tokenStr.includes('gleb') ||
      tokenStr.includes('agronomi') ||
      tokenStr.includes('gospodarstw')
    ) {
      areas.push({
        id: `${prefix}agro-crops`,
        name: 'Uprawa roślin i gleboznawstwo',
        domain: 'Rolnictwo',
        exampleQuestions: [
          'Jak zaplanować optymalny 4-letni płodozmian na glebach lekkich?',
          'Jak obliczyć dawkę czystego składnika nawozów NPK na 1 hektar?',
          'Jak rozpoznać objawy niedoboru azotu i magnezu w zbożach ozimych?'
        ]
      });
      areas.push({
        id: `${prefix}agro-production`,
        name: 'Produkcja roślinna i agrotechnika',
        domain: 'Rolnictwo',
        exampleQuestions: [
          'Jakie są optymalne terminy i głębokości siewu zbóż ozimych w zależności od kompleksu glebowego?',
          'Jak ocenić fazę rozwojową zbóż według skali BBCH przed wykonaniem zabiegów ochronnych?',
          'Jak ograniczyć straty wody w glebie podczas zabiegów uprawowych po żniwach?'
        ]
      });
      areas.push({
        id: `${prefix}agro-protection`,
        name: 'Ochrona roślin i nawożenie',
        domain: 'Rolnictwo',
        exampleQuestions: [
          'Kiedy i w jakich warunkach termicznych wykonać zabieg T1 w pszenicy?',
          'Jak bezpiecznie przygotować ciecz roboczą opryskiwacza i dobrać dysze?',
          'Jakie są zasady integrowanej ochrony upraw polowych przed agrofagami?'
        ]
      });
      areas.push({
        id: `${prefix}agro-machinery`,
        name: 'Technika rolnicza i maszyny',
        domain: 'Mechanizacja rolnictwa',
        exampleQuestions: [
          'Jak prawidłowo wykonać próbę kręconą siewnika zbożowego?',
          'Jak wyregulować kąt skib i głębokość orki w pługu zagonowym?',
          'Jak przygotować ciągnik i maszyny rolnicze do sezonu zimowego?'
        ]
      });
    }

    // D. Mechanika / Pojazdy / Motoryzacja
    if (
      tokenStr.includes('mechanik') ||
      tokenStr.includes('samochod') ||
      tokenStr.includes('motoryz') ||
      tokenStr.includes('silnik') ||
      tokenStr.includes('pojazd')
    ) {
      areas.push({
        id: `${prefix}mech-diag`,
        name: 'Diagnostyka pojazdowa i OBD',
        domain: 'Mechanika pojazdowa',
        exampleQuestions: [
          'Jak odczytać i poprawnie zinterpretować kody błędów DTC przez OBD2?',
          'Jak sprawdzić luzy w przekładni kierowniczej i zawieszeniu wielowahaczowym?',
          'Jak zmierzyć kompresję na cylindrach silnika spalinowego manometrem?'
        ]
      });
      areas.push({
        id: `${prefix}mech-engine`,
        name: 'Silniki i układy napędowe',
        domain: 'Mechanika pojazdowa',
        exampleQuestions: [
          'Jak prawidłowo ustawić znaki faz rozrządu podczas wymiany paska?',
          'Jak rozpoznać zużycie koła dwumasowego i wysprzęglika hydraulicznego?',
          'Jak zdiagnozować nieprawidłową korektę wtryskiwaczy Common Rail?'
        ]
      });
      areas.push({
        id: `${prefix}mech-brakes`,
        name: 'Układy hamulcowe i podwozie',
        domain: 'Mechanika pojazdowa',
        exampleQuestions: [
          'Jak prawidłowo odpowietrzyć pompę ABS i przewody hamulcowe?',
          'Jakim momentem siły (Nm) dokręcać śruby głowicy silnika i kół?',
          'Jak sprawdzić stan i sprawność amortyzatorów oraz geometrię kół?'
        ]
      });
    }

    // E. Informatyka / Programowanie / IT (zabezpieczenie: NIE dopasowuj "it" w środku innych słów)
    const hasIT = tokens.some(t =>
      t === 'it' ||
      t.includes('informatyk') ||
      t.includes('programow') ||
      t.includes('kodow') ||
      t.includes('developer') ||
      t.includes('software') ||
      t.includes('cyberbezpiecz')
    );
    if (hasIT) {
      areas.push({
        id: `${prefix}it-code`,
        name: 'Programowanie i algorytmy',
        domain: 'Informatyka',
        exampleQuestions: [
          'Jak zoptymalizować pętle i złożoność obliczeniową O(n) w kodzie?',
          'Jak przygotować kompleksowe testy jednostkowe w projekcie?',
          'Jak zdiagnozować i wyeliminować wyciek pamięci w aplikacji?'
        ]
      });
      areas.push({
        id: `${prefix}it-networks`,
        name: 'Sieci komputerowe i cyberbezpieczeństwo',
        domain: 'Informatyka',
        exampleQuestions: [
          'Jak obliczyć maskę podsieci CIDR i podzielić adresację IPv4 na podsieci?',
          'Jak skonfigurować bezpieczną regułę zapory sieciowej (firewall) i porty?',
          'Czym różni się model ISO/OSI od protokołów stosu TCP/IP w praktyce?'
        ]
      });
      areas.push({
        id: `${prefix}it-database`,
        name: 'Bazy danych i backend',
        domain: 'Informatyka',
        exampleQuestions: [
          'Jak optymalnie założyć indeksy w tabelach bazy SQL pod częste zapytania?',
          'Jak zabezpieczyć endpointy REST API przed atakami i nieautoryzowanym dostępem?',
          'Jak zaprojektować relacje między tabelami bez zbędnej redundancji danych?'
        ]
      });
      areas.push({
        id: `${prefix}it-systems`,
        name: 'Systemy operacyjne i architektura komputerów',
        domain: 'Informatyka',
        exampleQuestions: [
          'Jak diagnozować wąskie gardła obciążenia CPU, RAM i dysku w systemie Linux/Windows?',
          'Jak zarządzać uprawnieniami użytkowników, procesami i demonami w terminalu?',
          'Jak działa hierarchia pamięci cache procesora (L1, L2, L3) i stronicowanie pamięci?'
        ]
      });
    }

    // F. Medycyna / Fizjoterapia / Pielęgniarstwo / Zdrowie
    if (
      tokenStr.includes('medycyn') ||
      tokenStr.includes('fizjoterap') ||
      tokenStr.includes('pielegniar') ||
      tokenStr.includes('farmac') ||
      tokenStr.includes('anatomia człowieka')
    ) {
      areas.push({
        id: `${prefix}med-physio`,
        name: 'Fizjologia i kinezjologia',
        domain: 'Nauki medyczne',
        exampleQuestions: [
          'Jak opisać mechanizm skurczu mięśniowego na poziomie sarkomeru?',
          'Jakie są wskazania i przeciwwskazania do terapii manualnej kręgosłupa?',
          'Jak przebiega diagnostyka więzadeł krzyżowych kolana (test Lachmana)?'
        ]
      });
      areas.push({
        id: `${prefix}med-firstaid`,
        name: 'Pierwsza pomoc i procedury ratunkowe',
        domain: 'Ratownictwo medyczne',
        exampleQuestions: [
          'Jak przeprowadzić RKO u dorosłego z użyciem defibrylatora AED?',
          'Jak postępować w przypadku wstrząsu anafilaktycznego przed przyjazdem ZRM?',
          'Jak prawidłowo założyć stazę taktyczną przy krwotoku tętniczym?'
        ]
      });
    }

    // G. Nauki humanistyczne / Społeczne / Filozofia / Prawo (zabezpieczenie: "uprawa" to nie "prawo"!)
    const hasLawOrHumanities = tokens.some(t =>
      t.includes('humanist') ||
      t.includes('filozof') ||
      t.includes('wos') ||
      t.includes('socjolog') ||
      t.includes('dziennikar') ||
      t.includes('polonist') ||
      (t.includes('praw') && !t.includes('upraw') && !t.includes('prawidł') && !t.includes('sprawdzian'))
    );
    if (hasLawOrHumanities) {
      areas.push({
        id: `${prefix}hum-lit`,
        name: 'Literatura i analiza tekstów kultury',
        domain: 'Nauki humanistyczne',
        exampleQuestions: [
          'Jak zbudować logiczną tezę i przekonującą argumentację w eseju problemowym?',
          'Jak zinterpretować motyw tożsamości, winy i pamięci w literaturze polskiej i powszechnej?',
          'Jak analizować konteksty historyczno-filozoficzne kluczowych dzieł kultury?'
        ]
      });
      areas.push({
        id: `${prefix}hum-hist`,
        name: 'Historia i analiza procesów dziejowych',
        domain: 'Nauki humanistyczne',
        exampleQuestions: [
          'Jak krytycznie zanalizować źródła historyczne pod kątem wiarygodności i perspektywy autora?',
          'Jakie procesy społeczno-gospodarcze ukształtowały ład polityczny współczesnego świata?',
          'Jak powiązać przyczyny i dalekosiężne skutki kluczowych przełomów ustrojowych?'
        ]
      });
      areas.push({
        id: `${prefix}hum-law`,
        name: 'WOS, prawo i społeczeństwo obywatelskie',
        domain: 'Nauki społeczne',
        exampleQuestions: [
          'Jakie są filary demokratycznego państwa prawnego, trójpodziału władzy i praworządności?',
          'Jak skonstruować formalny wniosek administracyjny lub odwołanie od decyzji organu?',
          'Jak działają mechanizmy ochrony praw człowieka i swobód obywatelskich w praktyce?'
        ]
      });
      areas.push({
        id: `${prefix}hum-phil`,
        name: 'Filozofia i logika formalna',
        domain: 'Nauki humanistyczne',
        exampleQuestions: [
          'Jak odróżnić poprawny sylogizm logiczny od błędu formalnego w dyskusji?',
          'Jakie są fundamentalne różnice między etyką deontologiczną Kanta a utylitaryzmem?',
          'Jak sformułować merytoryczny kontrargument bez ulegania powszechnym błędom poznawczym?'
        ]
      });
    }

    // H. Matematyka / Analiza / Statystyka / Nauki ścisłe
    if (
      tokenStr.includes('matematyk') ||
      tokenStr.includes('algebra') ||
      tokenStr.includes('geometri') ||
      tokenStr.includes('analiza matematyczn') ||
      tokenStr.includes('statystyk') ||
      tokenStr.includes('rachunek')
    ) {
      areas.push({
        id: `${prefix}math-algebra`,
        name: 'Algebra, równania i funkcje',
        domain: 'Matematyka',
        exampleQuestions: [
          'Jak badać przebieg zmienności funkcji z użyciem pochodnej krok po kroku?',
          'Jak rozwiązywać równania i nierówności kwadratowe z parametrem?',
          'Jak przekształcać wzory i rozwiązywać układy równań liniowych metodą wyznaczników?'
        ]
      });
      areas.push({
        id: `${prefix}math-prob`,
        name: 'Rachunek prawdopodobieństwa i kombinatoryka',
        domain: 'Matematyka',
        exampleQuestions: [
          'Jak rozwiązywać zadania z prawdopodobieństwa całkowitego i twierdzenia Bayesa?',
          'Jak odróżnić permutacje, wariacje z powtórzeniami i kombinacje w zadaniach z treścią?',
          'Jak obliczyć wartość oczekiwaną i wariancję zmiennej losowej dyskretnej?'
        ]
      });
      areas.push({
        id: `${prefix}math-geometry`,
        name: 'Planimetria i stereometria',
        domain: 'Matematyka',
        exampleQuestions: [
          'Jak stosować twierdzenie sinusów i cosinusów w zadaniach z geometrii płaskiej?',
          'Jak wyznaczać kąty nachylenia krawędzi i ścian w ostrosłupach i graniastosłupach?',
          'Jak obliczyć pole powierzchni i objętość brył obrotowych (stożek, walec, kula)?'
        ]
      });
    }

    return areas;
  }

  /**
   * TRYB 1: Na podstawie Twojego profilu (szkoła, klasa, kierunek, przedmioty, cele)
   */
  public static deriveProfileAreas(profile?: Partial<UserProfile>): ProfileThematicArea[] {
    if (isNonPersonalizedMode() || !profile || profile.isPersonalized === false) return [];

    const field = (profile.schoolField || '').trim().toLowerCase();
    const rawTokens = [
      field,
      ...(profile.subjects || []),
      ...(profile.leadingSubjects || []),
      ...(profile.mainSubject ? [profile.mainSubject] : []),
      ...(profile.additionalSubjects || []),
      ...(profile.customSubjects || [])
    ].map((s) => s.trim().toLowerCase()).filter(Boolean);

    const tokens = Array.from(new Set(rawTokens));
    const areas = this.matchAreasForTokens(tokens, 'prof-');

    // Klasa i poziom edukacyjny ucznia (szkoła, klasa)
    const grade = (profile.schoolGrade || '').trim().toLowerCase();
    const eduLevel = profile.educationLevel;
    const isMatura = grade.includes('matur') || grade.includes('4') || grade.includes('5') || eduLevel === 'secondary' || eduLevel === 'secondary_lo';
    const isPrimary8 = grade.includes('8') || eduLevel === 'primary_7_8' || eduLevel === 'primary_4_6' || eduLevel === 'primary_1_3';
    const isVocational = eduLevel === 'secondary_specific' || eduLevel === 'secondary_tech' || eduLevel === 'secondary_bran' || eduLevel === 'secondary_zaw' || grade.includes('zawod');

    if (isMatura) {
      if (!areas.some((a) => a.id === 'prof-matura')) {
        areas.unshift({
          id: 'prof-matura',
          name: 'Matura i rekrutacja na studia',
          domain: profile.schoolGrade || 'Klasa maturalna',
          exampleQuestions: [
            'Jak ułożyć skuteczny tygodniowy harmonogram powtórek do matury rozszerzonej?',
            'Jak przeliczać punkty maturalne i porównywać progi punktowe na uczelnie?',
            'Jak uniknąć błędów formalnych i kardynalnych na egzaminie maturalnym z CKE?'
          ]
        });
      }
    } else if (isPrimary8) {
      if (!areas.some((a) => a.id === 'prof-exam-8')) {
        areas.unshift({
          id: 'prof-exam-8',
          name: 'Egzamin ósmoklasisty i wybór szkoły',
          domain: profile.schoolGrade || 'Klasa 8 (Szkoła podstawowa)',
          exampleQuestions: [
            'Jak przygotować się do egzaminu ósmoklasisty z języka polskiego i matematyki?',
            'Jak obliczyć punkty rekrutacyjne ze świadectwa i egzaminu ósmoklasisty do liceum/technikum?',
            'Jak napisać wypracowanie (rozprawkę lub opowiadanie) na maksymalną liczbę punktów?'
          ]
        });
      }
    } else if (isVocational) {
      if (!areas.some((a) => a.id === 'prof-exam-vocational')) {
        areas.unshift({
          id: 'prof-exam-vocational',
          name: 'Egzamin zawodowy i kwalifikacje branżowe',
          domain: profile.schoolGrade || 'Technikum / Szkoła zawodowa',
          exampleQuestions: [
            'Jak przygotować się do części praktycznej egzaminu zawodowego z mojej kwalifikacji?',
            'Jak analizować arkusze egzaminacyjne i klucze odpowiedzi CKE z poprzednich sesji?',
            'Jak bezpiecznie i zgodnie z BHP zorganizować stanowisko egzaminu praktycznego?'
          ]
        });
      }
    } else if (eduLevel === 'higher' || grade.includes('studi') || grade.includes('rok')) {
      if (!areas.some((a) => a.id === 'prof-higher-edu')) {
        areas.unshift({
          id: 'prof-higher-edu',
          name: 'Studia, sesja i praca dyplomowa',
          domain: profile.schoolGrade || 'Szkolnictwo wyższe',
          exampleQuestions: [
            'Jak efektywnie zaplanować naukę do sesji egzaminacyjnej i kolokwiów zaliczeniowych?',
            'Jak poprawnie formatować przypisy i bibliografię w pracy dyplomowej (APA/Harvard)?',
            'Jak przygotować się do obrony pracy dyplomowej i prezentacji wyników badań?'
          ]
        });
      }
    } else if (profile.schoolGrade && profile.schoolGrade.trim()) {
      if (!areas.some((a) => a.id === 'prof-grade-custom')) {
        areas.unshift({
          id: 'prof-grade-custom',
          name: `Klasa: ${profile.schoolGrade.trim()}`,
          domain: 'Twój poziom nauki',
          exampleQuestions: [
            `Jak przygotować skuteczny plan powtórek do sprawdzianów dla poziomu: ${profile.schoolGrade}?`,
            `Jakie są kluczowe standardy i wymagania edukacyjne w: ${profile.schoolGrade}?`,
            `Jak rozwijać umiejętności analityczne i radzić sobie z trudnymi partiami materiału?`
          ]
        });
      }
    }

    // Przedmioty szkolne i akademickie
    const userSubjects = Array.from(new Set([
      ...(profile.subjects || []),
      ...(profile.leadingSubjects || []),
      ...(profile.mainSubject ? [profile.mainSubject] : []),
      ...(profile.additionalSubjects || []),
      ...(profile.customSubjects || [])
    ])).filter(Boolean);

    for (const sub of userSubjects) {
      const lower = sub.toLowerCase();
      if (lower.includes('matematyk') && !areas.some((a) => a.id === 'prof-subject-math')) {
        areas.push({
          id: 'prof-subject-math',
          name: 'Matematyka i analiza zadań',
          domain: sub,
          exampleQuestions: [
            'Jak badać przebieg zmienności funkcji z użyciem pochodnej krok po kroku?',
            'Jak rozwiązywać równania i nierówności kwadratowe z parametrem?',
            'Jak stosować twierdzenie sinusów i cosinusów w zadaniach z planimetrii?'
          ]
        });
      } else if (lower.includes('biolog') && !areas.some((a) => a.id === 'prof-subject-bio')) {
        areas.push({
          id: 'prof-subject-bio',
          name: 'Biologia i genetyka',
          domain: sub,
          exampleQuestions: [
            'Jak zapisać i rozwiązać krzyżówkę genetyczną z dwoma cechami (di-hybryda)?',
            'Jak opisać etapy fotosyntezy z fazą jasną i cyklem Calvina?',
            'Czym różni się transkrypcja od translacji w biosyntezie białek?'
          ]
        });
      } else if (lower.includes('chem') && !areas.some((a) => a.id === 'prof-subject-chem')) {
        areas.push({
          id: 'prof-subject-chem',
          name: 'Chemia i stechiometria',
          domain: sub,
          exampleQuestions: [
            'Jak zbilansować równanie reakcji redoks metodą bilansu elektronowego?',
            'Jak obliczyć stężenie molowe roztworu po zmieszaniu dwóch próbek?',
            'Czym różni się wiązanie kowalencyjne spolaryzowane od wiązania jonowego?'
          ]
        });
      } else if (lower.includes('fizyk') && !areas.some((a) => a.id === 'prof-subject-phys')) {
        areas.push({
          id: 'prof-subject-phys',
          name: 'Fizyka i termodynamika',
          domain: sub,
          exampleQuestions: [
            'Jak wyprowadzić równania ruchu jednostajnie przyspieszonego?',
            'Jak zastosować zasady zachowania energii i pędu w zderzeniach?',
            'Jak działa prawo indukcji elektromagnetycznej Faradaya?'
          ]
        });
      } else if (lower.includes('histori') && !areas.some((a) => a.id === 'prof-subject-hist')) {
        areas.push({
          id: 'prof-subject-hist',
          name: 'Historia i analiza źródeł',
          domain: sub,
          exampleQuestions: [
            'Jak krytycznie zanalizować tekst źródłowy pod kątem intencji autora?',
            'Jakie były bezpośrednie i dalekosiężne przyczyny wybuchu I wojny światowej?',
            'Jak skutecznie uporządkować chronologicznie wydarzenia epoki nowożytnej?'
          ]
        });
      } else if (lower.includes('angiel') && !areas.some((a) => a.id === 'prof-subject-eng')) {
        areas.push({
          id: 'prof-subject-eng',
          name: 'Język angielski i struktury gramatyczne',
          domain: sub,
          exampleQuestions: [
            'Czym różni się użycie Present Perfect od Past Simple w kontekście czasowym?',
            'Jak tworzyć zdania warunkowe (Conditionals 0, 1, 2, 3)?',
            'Jak napisać formalny list motywacyjny lub e-mail biznesowy po angielsku?'
          ]
        });
      } else if (lower.includes('polsk') && !areas.some((a) => a.id === 'prof-subject-pol')) {
        areas.push({
          id: 'prof-subject-pol',
          name: 'Język polski i interpretacja tekstów',
          domain: sub,
          exampleQuestions: [
            'Jak napisać tezę i uargumentować stanowisko w rozprawce problemowej?',
            'Jak zinterpretować motyw vanitas w literaturze baroku i średniowiecza?',
            'Jak odróżnić stylizację archaizacyjną od dialektyzacji w utworze literackim?'
          ]
        });
      } else if (lower.includes('geograf') && !areas.some((a) => a.id === 'prof-subject-geo')) {
        areas.push({
          id: 'prof-subject-geo',
          name: 'Geografia i procesy społeczno-gospodarcze',
          domain: sub,
          exampleQuestions: [
            'Jak odczytywać i analizować profile hipsometryczne oraz mapy synoptyczne?',
            'Jakie czynniki decydują o procesach urbanizacji i zmianach demograficznych?',
            'Czym charakteryzują się procesy tektoniczne i erozja rzeźbotwórcza w geologii?'
          ]
        });
      } else if ((lower.includes('wos') || lower.includes('społeczeństw') || lower.includes('praw')) && !areas.some((a) => a.id === 'prof-subject-civics')) {
        areas.push({
          id: 'prof-subject-civics',
          name: 'Wiedza o społeczeństwie i prawo',
          domain: sub,
          exampleQuestions: [
            'Jakie są procedury uchwalania ustaw i kompetencje poszczególnych organów państwowych?',
            'Czym różnią się uprawnienia sądów powszechnych od Trybunału Konstytucyjnego?',
            'Jakie prawa przysługują obywatelowi w kontakcie z organami administracji publicznej?'
          ]
        });
      } else if ((lower.includes('informatyk') || lower.includes('programow')) && !areas.some((a) => a.id.includes('it-') || a.id === 'prof-subject-it')) {
        areas.push({
          id: 'prof-subject-it',
          name: 'Informatyka i algorytmika',
          domain: sub,
          exampleQuestions: [
            'Jak optymalizować złożoność obliczeniową algorytmów sortowania i wyszukiwania?',
            'Jak zaprojektować czytelną architekturę modułową i relacje między komponentami?',
            'Jak przeprowadzić debugowanie kodu i zabezpieczyć aplikację przed błędami logicznymi?'
          ]
        });
      } else if (
        !areas.some((a) => a.name.toLowerCase().includes(lower))
      ) {
        areas.push({
          id: `prof-custom-${encodeURIComponent(sub)}`,
          name: sub,
          domain: 'Twój przedmiot wiodący',
          exampleQuestions: [
            `Jak krok po kroku przygotować plan powtórki materiału z przedmiotu: ${sub}?`,
            `Jakie są fundamentalne pojęcia i reguły, które należy opanować w: ${sub}?`,
            `Jak rozwiązać trudne zadanie lub zagadnienie egzaminacyjne z: ${sub}?`
          ]
        });
      }
    }

    // Własny kierunek/szkoła, jeśli nie pasuje do standardowych domen
    if (
      profile.schoolField &&
      profile.schoolField.trim() &&
      !areas.some((a) => a.name.toLowerCase().includes(profile.schoolField!.toLowerCase()))
    ) {
      areas.unshift({
        id: 'prof-field-custom',
        name: profile.schoolField.trim(),
        domain: 'Kierunek kształcenia',
        exampleQuestions: [
          `Jakie są kluczowe standardy i umiejętności zawodowe na kierunku: ${profile.schoolField}?`,
          `Jak przygotować się do praktycznego egzaminu zawodowego na kierunku: ${profile.schoolField}?`,
          `Jak rozwiązać typowy problem branżowy pojawiający się w pracy jako ${profile.schoolField}?`
        ]
      });
    }

    // Cele edukacyjne z profilu
    const userGoals = Array.from(new Set([
      ...(profile.goals || []),
      ...(profile.customGoals || []),
      ...(profile.tutorSettings?.learningGoals || []),
      ...(profile.tutorSettings?.learningGoal ? [profile.tutorSettings.learningGoal] : [])
    ])).filter(Boolean);

    for (const goal of userGoals) {
      const lowerGoal = goal.toLowerCase();
      if (!areas.some((a) => a.name.toLowerCase() === lowerGoal)) {
        areas.push({
          id: `goal-${encodeURIComponent(goal)}`,
          name: goal,
          domain: 'Twój cel edukacyjny',
          exampleQuestions: [
            `Jak zaplanować realizację celu: "${goal}" krok po kroku?`,
            `Jakie techniki i materiały pozwolą najszybciej osiągnąć cel: "${goal}"?`,
            `Jak sprawdzić swoje postępy w realizacji celu: "${goal}"?`
          ]
        });
      }
    }

    if (areas.length === 0) {
      areas.push(
        {
          id: 'prof-fallback-methods',
          name: 'Metodyka efektywnej nauki (Feynman, Leitner)',
          domain: 'Ogólny rozwój edukacyjny',
          exampleQuestions: [
            'Jak uczyć się trudnych pojęć metodą techniki Feynmana krok po kroku?',
            'Jak zaplanować powtórki materiału metodą Spaced Repetition (interwały)?',
            'Jak sporządzać syntetyczne notatki metodą Cornella ułatwiające powtórki?'
          ]
        },
        {
          id: 'prof-fallback-exams',
          name: 'Strategia przygotowania do sprawdzianów i egzaminów',
          domain: 'Praktyka edukacyjna',
          exampleQuestions: [
            'Jak zaplanować 2-tygodniowy plan powtórek przed ważnym sprawdzianem semestralnym?',
            'Jak radzić sobie ze stresem egzaminacyjnym i zarządzać czasem podczas testu?',
            'Jak analizować popełnione błędy w zadaniach, aby nie powtarzać ich na teście?'
          ]
        },
        {
          id: 'prof-fallback-organization',
          name: 'Organizacja nauki i zarządzanie czasem',
          domain: 'Produktywność ucznia',
          exampleQuestions: [
            'Jak zorganizować harmonogram tygodniowy techniką time-blocking?',
            'Jak przygotować listę zadań metodą Macierzy Eisenhowera?',
            'Jak wyeliminować rozpraszacze (smartfon, powiadomienia) podczas sesji głębokiej pracy?'
          ]
        }
      );
    }

    return areas.slice(0, 10);
  }

  /**
   * TRYB 2: Na podstawie Twoich zainteresowań i pasji
   */
  public static deriveInterestAreas(profile?: Partial<UserProfile>): ProfileThematicArea[] {
    if (isNonPersonalizedMode() || !profile || profile.isPersonalized === false) return [];

    const rawInterests = [
      ...(profile.interests || []),
      ...(profile.customInterests || [])
    ].map((s) => s.trim().toLowerCase()).filter(Boolean);

    const tokens = Array.from(new Set(rawInterests));
    const matched = this.matchAreasForTokens(tokens, 'intr-');
    const areas: ProfileThematicArea[] = [...matched];

    const allInterests = Array.from(new Set([
      ...(profile.interests || []),
      ...(profile.customInterests || [])
    ])).filter(Boolean);

    for (const interest of allInterests) {
      const lowerInt = interest.toLowerCase();
      if (!areas.some((a) => a.name.toLowerCase() === lowerInt)) {
        areas.push({
          id: `interest-${encodeURIComponent(interest)}`,
          name: interest,
          domain: 'Twoje zainteresowania',
          exampleQuestions: [
            `Jak krok po kroku rozwijać umiejętności w obszarze: ${interest}?`,
            `Jakie praktyczne projekty lub ćwiczenia zrealizować w dziedzinie: ${interest}?`,
            `Jakie są sprawdzone źródła i metody pogłębiania wiedzy o: ${interest}?`
          ]
        });
      }
    }

    if (areas.length === 0) {
      areas.push(
        {
          id: 'intr-fallback-tech',
          name: 'Programowanie, technologie i AI',
          domain: 'Zainteresowania cyfrowe',
          exampleQuestions: [
            'Jak rozpocząć naukę programowania w Pythonie i stworzyć pierwszy działający skrypt?',
            'Jak pisać precyzyjne prompty do AI, aby skutecznie uczyć się trudnych tematów?',
            'Jak stworzyć pierwsze repozytorium Git i zarządzać kodem na GitHubie?'
          ]
        },
        {
          id: 'intr-fallback-creative',
          name: 'Twórczość cyfrowa i projektowanie',
          domain: 'Kreatywność',
          exampleQuestions: [
            'Jakie są podstawowe zasady kompozycji i teorii barw w grafice komputerowej?',
            'Jak przygotować czytelną i estetyczną prezentację multimedialną do szkoły/projektu?',
            'Jak krok po kroku zaplanować i zrealizować autorski projekt kreatywny?'
          ]
        },
        {
          id: 'intr-fallback-science',
          name: 'Odkrywanie świata, nauka i eksperymenty',
          domain: 'Pasje naukowe',
          exampleQuestions: [
            'Jakie fascynujące eksperymenty naukowe można bezpiecznie przeprowadzić w domu?',
            'Jak działają najnowsze odkrycia w astrofizyce i eksploracji kosmosu?',
            'Jak czytać i weryfikować popularnonaukowe artykuły pod kątem źródeł?'
          ]
        }
      );
    }

    return areas.slice(0, 10);
  }

  /**
   * TRYB 3: Mieszane — profil i zainteresowania (interdyscyplinarne mosty tematyczne)
   */
  public static deriveMixedAreas(profile?: Partial<UserProfile>): ProfileThematicArea[] {
    if (isNonPersonalizedMode() || !profile || profile.isPersonalized === false) return [];
    const profAreas = this.deriveProfileAreas(profile);
    const intrAreas = this.deriveInterestAreas(profile);
    const mixed: ProfileThematicArea[] = [];

    const field = (profile.schoolField || '').toLowerCase();
    const subjects = (profile.subjects || []).map((s) => s.toLowerCase());
    const interests = [...(profile.interests || []), ...(profile.customInterests || [])].map((i) => i.toLowerCase());

    const isArch =
      field.includes('architekt') ||
      field.includes('budown') ||
      field.includes('budowl') ||
      subjects.some((s) => s.includes('architekt') || s.includes('budown'));
    const isEcology = interests.some((i) => i.includes('eko') || i.includes('środowisk') || i.includes('klimat') || i.includes('zielon'));
    const isGraphicsOrGaming = interests.some((i) => i.includes('grafik') || i.includes('gry') || i.includes('3d') || i.includes('sztuk'));
    const isTechOrAI = interests.some((i) => i.includes('technolog') || i.includes('ai') || i.includes('sztuczn') || i.includes('programow') || i.includes('it'));

    // Architektura + Ekologia
    if (isArch && isEcology) {
      mixed.push({
        id: 'mixed-arch-eco',
        name: 'Projektowanie energooszczędne i budownictwo pasywne',
        domain: 'Architektura + Ekologia',
        exampleQuestions: [
          'Jak projektować przegrody zewnętrzne budynku, aby spełniały standardy domu pasywnego (NF15)?',
          'Jakie naturalne materiały termoizolacyjne (np. celuloza, wełna drzewna) najlepiej zastępują styropian?',
          'Jak wykorzystać zyski słoneczne i orientację budynku względem stron świata w bilansie energetycznym?'
        ]
      });
    }

    // Architektura + Grafika / Gry
    if (isArch && isGraphicsOrGaming) {
      mixed.push({
        id: 'mixed-arch-3d',
        name: 'Wizualizacje architektoniczne, modelowanie 3D i rendering',
        domain: 'Architektura + Grafika/3D',
        exampleQuestions: [
          'Jak ustawić fotorealistyczne oświetlenie HDRI i materiały PBR w renderingu wnętrz?',
          'Jak zoptymalizować siatkę poligonów modelu budynku pod kątem spaceru w czasie rzeczywistym?',
          'Jakie są techniki postprodukcji renderów architektonicznych w celu uzyskania naturalnej atmosfery?'
        ]
      });
    }

    // Architektura + Nowe technologie / AI
    if (isArch && isTechOrAI) {
      mixed.push({
        id: 'mixed-arch-bim',
        name: 'BIM i algorytmiczne modelowanie parametryczne',
        domain: 'Architektura + Technologie',
        exampleQuestions: [
          'Jak zautomatyzować generowanie geometrii elewacji za pomocą skryptów parametrycznych (Grasshopper/Dynamo)?',
          'Jak działa detekcja kolizji między instalacjami a konstrukcją w modelach BIM klasy IFC?',
          'Jak wykorzystać modele AI do generowania wariantów układów funkcjonalnych rzutu mieszkania?'
        ]
      });
    }

    // Informatyka + Medycyna / Biologia
    const isITField = field.includes('informatyk') || field.includes('programist') || subjects.some((s) => s.includes('informatyk'));
    const isBioMed = interests.some((i) => i.includes('biolog') || i.includes('medycyn') || i.includes('zdrow'));
    if (isITField && isBioMed) {
      mixed.push({
        id: 'mixed-it-biomed',
        name: 'Bioinformatyka i algorytmy analizy danych medycznych',
        domain: 'Informatyka + Medycyna',
        exampleQuestions: [
          'Jak przygotować pipeline w Pythonie do wstępnego przetwarzania sekwencji DNA/RNA?',
          'Jak trenować modele klasyfikacyjne do rozpoznawania zmian patologicznych na obrazach RTG/MRI?',
          'Jakie bazy danych najlepiej sprawdzają się przy przechowywaniu miliardów rekordów genomowych?'
        ]
      });
    }

    // Mechanika + Ekologia
    const isMech = field.includes('mechanik') || field.includes('motoryz') || subjects.some((s) => s.includes('mechanik'));
    if (isMech && isEcology) {
      mixed.push({
        id: 'mixed-mech-eco',
        name: 'Napędy elektryczne, hybrydowe i odzysk energii w pojazdach',
        domain: 'Mechanika + Ekologia',
        exampleQuestions: [
          'Jak działa układ rekuperacji energii podczas hamowania w autach elektrycznych i hybrydowych?',
          'Jakie są procedury bezpieczeństwa przy pracy z instalacją wysokiego napięcia (HV) w pojazdach EV?',
          'Jak optymalizować sprawność termiczną i chłodzenie pakietu baterii trakcyjnych litowo-jonowych?'
        ]
      });
    }

    // Dynamiczne połączenia mostowe dla każdego innego profilu
    if (profAreas.length > 0 && intrAreas.length > 0) {
      for (const pArea of profAreas.slice(0, 2)) {
        for (const iArea of intrAreas.slice(0, 2)) {
          const comboId = `mixed-${pArea.id}-${iArea.id}`;
          if (!mixed.some((m) => m.id === comboId)) {
            mixed.push({
              id: comboId,
              name: `${pArea.name} & ${iArea.name}`,
              domain: `${pArea.domain} + ${iArea.name}`,
              exampleQuestions: [
                `Jak połączyć wiedzę z obszaru: „${pArea.name}” z Twoją pasją do: „${iArea.name}”?`,
                `Jak stworzyć praktyczny projekt łączący ${pArea.domain} oraz ${iArea.name}?`,
                `Jakie unikalne umiejętności zawodowe zyskasz łącząc ${pArea.name} z pasją: ${iArea.name}?`
              ]
            });
          }
        }
      }
    }

    // Uzupełnij o kluczowe tematy z profilu i zainteresowań bez duplikatów
    const combinedResult: ProfileThematicArea[] = [...mixed];
    for (const pa of profAreas) {
      if (!combinedResult.some((r) => r.name.toLowerCase() === pa.name.toLowerCase())) {
        combinedResult.push(pa);
      }
    }
    for (const ia of intrAreas) {
      if (!combinedResult.some((r) => r.name.toLowerCase() === ia.name.toLowerCase())) {
        combinedResult.push(ia);
      }
    }

    if (combinedResult.length === 0) {
      combinedResult.push(
        {
          id: 'mixed-fallback-digital',
          name: 'Nowoczesne technologie i AI w nauce szkolnej',
          domain: 'Edukacja + Nowe technologie',
          exampleQuestions: [
            'Jak wykorzystywać asystentów AI jako osobistego sparingpartnera w nauce języków i nauk ścisłych?',
            'Jak zautomatyzować generowanie fiszek i quizów powtórkowych z własnych notatek?',
            'Jak bezpiecznie i etycznie korzystać z narzędzi cyfrowych w pracach domowych?'
          ]
        },
        {
          id: 'mixed-fallback-project',
          name: 'Praktyczne projekty łączące wiedzę ze szkoły z pasjami',
          domain: 'Metoda projektowa',
          exampleQuestions: [
            'Jak połączyć wiedzę z matematyki i informatyki w praktycznym projekcie gry lub aplikacji?',
            'Jak przygotować interdyscyplinarny projekt badawczy łączący biologię i technologię?',
            'Jak prezentować efekty swoich projektów publicznie i tworzyć portfolio edukacyjne?'
          ]
        },
        {
          id: 'mixed-fallback-balance',
          name: 'Równowaga: wysokie wyniki w nauce a rozwijanie pasji',
          domain: 'Work-Life-Study Balance',
          exampleQuestions: [
            'Jak efektywnie łączyć naukę do sprawdzianów z czasem na treningi, gry lub hobby?',
            'Jak unikać przemęczenia i wypalenia edukacyjnego w okresach natężonych sprawdzianów?',
            'Jak optymalnie zaplanować regenerację i sen, aby mózg efektywniej przyswajał wiedzę?'
          ]
        }
      );
    }

    return combinedResult.slice(0, 10);
  }

  /**
   * Zwraca zagadnienia z profilu i zainteresowań (kompatybilność wsteczna).
   */
  public static deriveProfileThematicAreas(profile?: Partial<UserProfile>): ProfileThematicArea[] {
    if (isNonPersonalizedMode() || !profile || profile.isPersonalized === false) return [];
    const prof = this.deriveProfileAreas(profile);
    const intr = this.deriveInterestAreas(profile);
    const combined = [...prof, ...intr];

    if (combined.length === 0) {
      return [
        {
          id: 'gen-methodology',
          name: 'Metodyka efektywnej nauki i pamięci',
          domain: 'Wszechstronny rozwój',
          exampleQuestions: [
            'Jak zaplanować powtórki materiału metodą Spaced Repetition (interwały)?',
            'Jak uczyć się trudnych definicji z wykorzystaniem techniki Feynmana?',
            'Jak tworzyć syntetyczne mapy myśli ułatwiające zapamiętywanie powiązań?'
          ]
        },
        {
          id: 'gen-organization',
          name: 'Organizacja pracy i zarządzanie czasem',
          domain: 'Wszechstronny rozwój',
          exampleQuestions: [
            'Jak ułożyć harmonogram dnia z wykorzystaniem techniki Time Blocking?',
            'Jak radzić sobie z prokrastynacją przy dużych projektach edukacyjnych?',
            'Jak ustalać priorytety zadań za pomocą Macierzy Eisenhowera?'
          ]
        },
        {
          id: 'gen-critical-thinking',
          name: 'Rozwiązywanie problemów i myślenie krytyczne',
          domain: 'Wszechstronny rozwój',
          exampleQuestions: [
            'Jak rozłożyć złożone, nieznane zadanie na prostsze podproblemy?',
            'Jak weryfikować wiarygodność informacji i źródeł w Internecie?',
            'Jak sformułować precyzyjne pytania, które przyspieszą znalezienie rozwiązania?'
          ]
        }
      ];
    }

    return combined.slice(0, 10);
  }

  /**
   * Zwraca obszary tematyczne dla wskazanego trybu ('profile' | 'interests' | 'mixed').
   */
  public static deriveThematicAreasByMode(
    profile?: Partial<UserProfile>,
    mode: 'profile' | 'interests' | 'mixed' = 'profile'
  ): ProfileThematicArea[] {
    switch (mode) {
      case 'interests':
        return this.deriveInterestAreas(profile);
      case 'mixed':
        return this.deriveMixedAreas(profile);
      case 'profile':
      default:
        return this.deriveProfileAreas(profile);
    }
  }
}
