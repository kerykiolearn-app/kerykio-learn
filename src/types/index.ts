export type ActiveTab = 'chat' | 'tutor' | 'tutor_history' | 'learning' | 'help' | 'support' | 'settings' | 'profile' | 'history';

export type TutorState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'listening'
  | 'processing'
  | 'thinking'
  | 'speaking'
  | 'interrupted'
  | 'paused'
  | 'disconnected'
  | 'error'
  | 'surprised'
  | 'confused'
  | 'happy';

export interface TutorAppearance {
  avatarMode?: '2d' | '3d';
  avatar3dFraming?: 'body' | 'head';
  avatar3dBodyVariant?: 1 | 2;
  gender: 'female' | 'male';
  faceShape?: 'oval' | 'round' | 'square' | 'heart' | 'sharp';
  skinTone?: 'fair' | 'warm' | 'olive' | 'deep' | 'peach';
  eyeShape?: 'classic' | 'almond' | 'round' | 'narrow' | 'focused' | 'expressive';
  eyeColor?: 'blue' | 'brown' | 'green' | 'amber' | 'emerald' | 'dark';
  eyebrowStyle?: 'natural' | 'thin' | 'straight' | 'defined' | 'arched';
  mouthShape?: 'natural' | 'full' | 'subtle' | 'smile' | 'defined' | 'soft';
  mouthStyle?: 'natural' | 'full' | 'subtle' | 'smile' | 'defined' | 'soft';
  hairstyle?: string;
  hairStyle?: string;
  hairColor?: 'dark' | 'blonde' | 'brown' | 'auburn';
  clothing?: 'hoodie' | 'shirt' | 'jacket' | 'tshirt';
  clothingColor?: 'indigo' | 'charcoal' | 'emerald' | 'warm_beige' | 'burgundy';
  glasses?: 'none' | 'classic' | 'round' | 'smart' | 'smart_frames';

  // Wsteczna kompatybilność
  archetype?: 'human_stylized' | 'academic' | 'coach' | 'hologram' | 'emoticon' | 'minimalist';
  headShape?: 'oval' | 'round' | 'sharp' | 'square' | 'heart';
  face?: 'oval' | 'round' | 'sharp' | 'square' | 'heart';
  eyes?: string;
  eyebrows?: string;
  mouth?: string;
  outfitColor?: string;
  accentColor?: string;
  headset?: 'none' | 'headset';
  accessory?: string;
  accessories?: string[];
  expressionStyle?: 'warm' | 'focused' | 'analytical';
}

export interface VoicePreset {
  id:
    | 'female-01'
    | 'female-02'
    | 'female-03'
    | 'female-04'
    | 'female-05'
    | 'female-06'
    | 'female-07'
    | 'female-08'
    | 'female-09'
    | 'female-10'
    | 'female-11'
    | string;
  name: string;
  gender: 'male' | 'female';
  voice_id: string;
  gemini_voice?: string;
  gemini_style?: string;
  fallback_openai_voice: string;
  provider: 'elevenlabs' | 'openai' | 'web_speech' | 'gemini';
  model: string;
  description: string;
  sampleText: string;
  voiceSettings: {
    stability: number;
    similarity_boost: number;
    style: number;
    use_speaker_boost: boolean;
  };
}

export interface VoiceSettings {
  provider: 'web_speech' | 'openai' | 'elevenlabs';
  voiceId: string;
  presetId?:
    | 'female-01'
    | 'female-02'
    | 'female-03'
    | 'female-04'
    | 'female-05'
    | 'female-06'
    | 'female-07'
    | 'female-08'
    | 'female-09'
    | 'female-10'
    | 'female-11'
    | string;
  gender: 'male' | 'female' | 'auto';
  language: string;
  speed: number;
  pitch: number;
  volume: number;
  autoPlay: boolean;
  stability?: number;
  similarityBoost?: number;
  rate?: number;
}

export interface TutorSettings {
  configured?: boolean;
  tutorName: string;
  subject: string;
  subjects: string[];
  leadingSubjects?: string[];
  tutorProgramSubjects?: string[];
  tutorInterestedSubjects?: string[];
  focusAreas?: string[];
  developmentAreas?: string[];
  customSubject?: string;
  subjectPriority?: Record<string, number>;
  learningGoal?: string;
  learningGoals?: string[];
  learningGoalDetails?: string;
  knowledgeLevel?: EducationLevel;
  teachingStyle?:
    | 'auto'
    | 'calm_teacher'
    | 'methodical'
    | 'step_by_step'
    | 'exam_trainer'
    | 'practical'
    | 'demanding_engineer'
    | 'mentor'
    | 'discussion'
    | 'relaxed'
    | 'gen_z';
  errorCategorization?: 'auto' | 'manual';
  learningPace?: 'auto' | 'calm' | 'slow_deep' | 'moderate' | 'intensive';
  difficultyLevel?: 'auto' | 'easy' | 'medium' | 'advanced' | 'hard' | 'mixed' | 'olympiad';
  questioningMethod?: 'guiding_socratic' | 'open_ended' | 'quiz_check' | 'provocative';
  examplesCount?: 'minimal' | 'moderate' | 'abundant';
  errorCorrectionMethod?: 'auto' | 'gentle_hint' | 'immediate_rule' | 'self_discovery';
  interactiveMode?: 'always_question' | 'explanation_and_exercise' | 'free_dialogue';
  conversationEngine?: TutorConversationEngine;
  voiceId?: string;
  autoAdaptation?: boolean;
  pedagogicalStyle?: string;
  correctionStyle?: string;
  pace?: string;
  activeTone?: string;
  aboutUser?: string;
}

export type TutorConversationEngine = 'kerykio' | 'elevenlabs';

export type TutorAgentMode = 'STANDARD_MAYA' | 'MAYA_LANGUAGE_PRACTICE';

export type PreferenceMode = 'automatic' | 'manual';

export interface PreferenceConfig<T> {
  mode: PreferenceMode;
  value: T;
}

export type ResponseLengthValue = 'concise' | 'balanced' | 'comprehensive';
export type DetailLevelValue = 'basic' | 'detailed' | 'deep';
export type ExamplesCountValue = 'minimal' | 'moderate' | 'abundant';
export type LearningPaceValue = 'calm' | 'standard' | 'intensive';

export interface UserLearningPreferences {
  responseLength: PreferenceConfig<ResponseLengthValue>;
  analysisDepth: PreferenceConfig<DetailLevelValue>;
  exampleCount: PreferenceConfig<ExamplesCountValue>;
  learningPace: PreferenceConfig<LearningPaceValue>;
}

export interface PersonalizationPreferences {
  preferredName: string;
  addressForm?: 'male' | 'female';
  gender?: 'male' | 'female';
  language: 'pl' | 'en';
  educationLevel: EducationLevel;
  interests: string[];
  subjects: string[];
  goals: string[];
  explanationMethod:
    | 'auto'
    | 'step_by_step'
    | 'examples'
    | 'practical'
    | 'theoretical'
    | 'analogies'
    | 'simple'
    | 'detailed'
    | 'socratic';
  responseLength: 'auto' | 'concise' | 'balanced' | 'comprehensive';
  responseLengthMode?: PreferenceMode;
  responseLengthValue?: ResponseLengthValue;
  detailLevel: 'auto' | 'basic' | 'detailed' | 'deep' | 'high_level' | 'balanced' | 'deep_technical';
  detailLevelMode?: PreferenceMode;
  analysisDepthMode?: PreferenceMode;
  detailLevelValue?: DetailLevelValue;
  exampleQuantity: 'auto' | 'minimal' | 'moderate' | 'abundant';
  exampleQuantityMode?: PreferenceMode;
  exampleCountMode?: PreferenceMode;
  exampleQuantityValue?: ExamplesCountValue;
  exampleFocus: 'auto' | 'practical' | 'theoretical' | 'mixed';
  difficultyLevel: 'auto' | 'basic' | 'medium' | 'advanced' | 'mixed' | 'easy';
  learningPace: 'auto' | 'calm' | 'standard' | 'intensive';
  learningPaceMode?: PreferenceMode;
  learningPaceValue?: LearningPaceValue;
  learningPreferences?: UserLearningPreferences;
  stepByStepPreference: boolean;
  checkQuestionFrequency: 'never' | 'occasional' | 'frequent' | 'every_turn';
  autoAdaptation: boolean;
}

export interface NotificationSettings {
  enabled: boolean;
  learningReminders: boolean;
  dailyStudy: boolean;
  reviewsReminders: boolean;
  goalReminders: boolean;
  goalDeadlineApproaching: boolean;
  soundEffects: boolean;
  preferredHoursStart: string;
  preferredHoursEnd: string;
  studyDaysPerWeek: number;
  streakReminders?: boolean;
  reminderTime?: string;
}

export type ResponseLengthPreference = 'auto' | 'short' | 'medium' | 'long' | 'concise' | 'balanced' | 'comprehensive';
export type DetailLevelPreference = 'auto' | 'basic' | 'detailed' | 'very_detailed' | 'deep' | 'high_level' | 'balanced' | 'deep_technical';
export type ExamplesCountPreference = 'auto' | 'few' | 'moderate' | 'many' | 'minimal' | 'abundant';
export type LearningPacePreference = 'auto' | 'calm' | 'standard' | 'intensive';

export interface UserPreferences {
  responseLength: ResponseLengthPreference;
  responseLengthMode?: PreferenceMode;
  responseLengthValue?: ResponseLengthValue;
  detailLevel: DetailLevelPreference;
  detailLevelMode?: PreferenceMode;
  analysisDepthMode?: PreferenceMode;
  detailLevelValue?: DetailLevelValue;
  examplesCount: ExamplesCountPreference;
  examplesCountMode?: PreferenceMode;
  exampleCountMode?: PreferenceMode;
  examplesCountValue?: ExamplesCountValue;
  learningPace: LearningPacePreference;
  learningPaceMode?: PreferenceMode;
  learningPaceValue?: LearningPaceValue;
  learningPreferences?: UserLearningPreferences;
  notifications: NotificationSettings;
}

export type SettingsSection =
  | 'personalization'
  | 'tutor'
  | 'voice'
  | 'memory'
  | 'account'
  | 'security'
  | 'notifications'
  | 'appearance'
  | 'accessibility';

export interface TutorDialogue {
  id: string;
  speaker: 'tutor' | 'user';
  text: string;
  timestamp: string;
  isStreaming?: boolean;
  interactiveElement?: ChatMessage['interactiveElement'];
}

export interface NetworkStatus {
  isOnline: boolean;
  lastChecked: string;
}

export type EducationLevel =
  | 'primary_1_3'
  | 'primary_4_6'
  | 'primary_7_8'
  | 'secondary_lo'
  | 'secondary_tech'
  | 'secondary_bran'
  | 'secondary_zaw'
  | 'higher'
  | 'self_taught'
  | 'self_paced'
  | 'adult_learner'
  // Wsteczna kompatybilność
  | 'secondary'
  | 'secondary_specific'
  | 'other'
  | 'auto';

export type ResponseStyle = 'auto' | 'prosto' | 'standardowo' | 'szczegolowo' | 'nauka';

export type FontSize = 'small' | 'standard' | 'large';

export type ThemeMode = 'dark' | 'light' | 'auto';

export type ContrastMode = 'standard' | 'high';

export interface SubjectItem {
  id: string;
  name: string;
  category: string;
  icon?: string;
  description?: string;
  isCustom?: boolean;
}

export interface SubjectCategory {
  id: string;
  name: string;
  iconName: string;
}

export interface UserProfile {
  id?: string;
  uniqueStudentId?: string;
  preferredName: string;
  addressForm?: 'male' | 'female';
  gender?: 'male' | 'female';
  ageGroup: 'child' | 'teen' | 'student' | 'adult' | 'senior';
  age?: number;
  educationLevel: EducationLevel;
  schoolField: string;
  schoolGrade?: string;
  grade?: string;
  programSubjects?: string[];
  interestedSubjects?: string[];
  mainSubject?: string;
  additionalSubjects?: string[];
  customSubjects?: string[];
  subjects?: string[];
  leadingSubjects?: string[];
  currentLearningPriority?: string;
  avatarUrl?: string;
  phoneNumber?: string;
  interests: string[];
  customInterests?: string[];
  learningStyles?: string[];
  currentSkills: 'beginner' | 'intermediate' | 'advanced';
  goals: string[];
  customGoals?: string[];
  explanationPreference: 'simple' | 'detailed' | 'step_by_step' | 'socratic' | 'auto';
  responseLength?: 'concise' | 'balanced' | 'comprehensive' | 'auto';
  responseLengthMode?: PreferenceMode;
  responseLengthValue?: ResponseLengthValue;
  examplesCount?: 'minimal' | 'moderate' | 'abundant' | 'auto';
  examplesCountMode?: PreferenceMode;
  exampleCountMode?: PreferenceMode;
  examplesCountValue?: ExamplesCountValue;
  detailLevel?: 'basic' | 'detailed' | 'deep' | 'auto';
  detailLevelMode?: PreferenceMode;
  analysisDepthMode?: PreferenceMode;
  detailLevelValue?: DetailLevelValue;
  learningPace?: 'calm' | 'standard' | 'intensive' | 'auto';
  learningPaceMode?: PreferenceMode;
  learningPaceValue?: LearningPaceValue;
  learningPreferences?: UserLearningPreferences;
  voicePresetId?: string;
  tutorSettings?: Partial<TutorSettings>;
  language: 'pl';
  avatarId: string;
  onboardingCompleted: boolean;
  isPersonalized?: boolean;
  mayaConfigured?: boolean;
  isGuest?: boolean;
}

export type ProductTutorialStatus = 'not_started' | 'in_progress' | 'completed';

export interface ProductTutorialState {
  status: ProductTutorialStatus;
  currentStepId?: string;
  startedAt?: string;
  completedAt?: string;
  updatedAt: string;
  version: number;
}

export interface UserAccount {
  id: string;
  uniqueStudentId?: string;
  deviceId?: string;
  hasRecoveryKey?: boolean;
  isGuest: boolean;
  name: string;
  username?: string;
  email?: string;
  phoneNumber?: string;
  avatarUrl?: string;
  isEmailVerified?: boolean;
  createdAt: string;
  lastLoginAt?: string;
  accountRole?: 'standard' | 'judge';
  isJudgeDemo?: boolean;
  productTutorial?: ProductTutorialState;
}

export interface TrophyItem {
  id: string;
  title: string;
  description: string;
  category: 'learning' | 'streak' | 'tech' | 'tutor' | 'quiz' | 'mastery';
  requiredLevel: number;
  requiredXp: number;
  isUnlocked: boolean;
  isClaimed: boolean;
  rewardXp: number;
  iconName: string;
}

export interface UserSettings {
  educationLevel: EducationLevel;
  responseStyle: ResponseStyle;
  fontSize: FontSize;
  theme: ThemeMode;
  contrast: ContrastMode;
  backendUrl: string;
  autoSpeak: boolean;
  speakRate: number;
  reducedMotion?: boolean;
  deletedMotion?: boolean;
  screenReaderAnnouncements?: boolean;
  screenReaderSpeech?: boolean;
  keyboardNavigation?: boolean;
  tutorSettings?: TutorSettings;
  tutorAppearance?: TutorAppearance;
  voiceSettings?: VoiceSettings;
  personalizationPreferences?: PersonalizationPreferences;
  notificationSettings?: NotificationSettings;
}

export interface Attachment {
  id?: string;
  name: string;
  url: string;
  type: 'image' | 'file';
  size?: number;
  mimeType?: string;
  content?: string;
  text?: string;
}

export interface SupportContextFields {
  expectedBehavior?: string;
  startedWhen?: string;
  deviceOrOs?: string;
  errorCodeOrMessage?: string;
  attemptedActions?: string;
}

export interface ProcessedAttachmentInfo {
  name: string;
  kind: 'image' | 'text';
  status: 'analyzed' | 'rejected';
  byteSize?: number;
  charCount?: number;
}

export interface MessageFeedbackRecord {
  id: string;
  userId: string;
  conversationId: string;
  messageId: string;
  rating: 'up' | 'down';
  createdAt: string;
  updatedAt: string;
}

export interface MistakeHandoffContext {
  mistakeId: string;
  subject: string;
  topic: string;
  mistakeDescription: string;
  correction?: string;
  frequency?: number;
  source?: string;
  previousAnalysis?: string;
  priorAnalysis?: string | {
    whatHappened?: string;
    whereHappened?: string;
    howToAvoid?: string;
    practicalTip?: string;
  };
  questionOrContext?: string;
  userAnswer?: string;
  correctAnswerOrRule?: string;
  timestamp?: string | number;
  userId?: string;
}

export interface QuestioningQuestion {
  id: string;
  index: number;
  type: 'closed' | 'open';
  question: string;
  options?: string[];
  correctOptionIndex?: number;
  correctIndex?: number;
  expectedKeyPoints?: string[];
  referenceAnswer: string;
  explanation: string;
  subtopic?: string;
}

export interface QuestioningAnswerRecord {
  questionId: string;
  userAnswer?: string;
  userTextAnswer?: string;
  selectedOptionIndex?: number;
  isCorrect: boolean;
  score?: number;
  scorePercent?: number;
  feedback: string;
  explanation?: string;
  answeredAt: string;
}

export interface InteractiveQuestioningSession {
  sessionId: string;
  topic: string;
  subject?: string;
  totalQuestions: number;
  totalCount?: number;
  currentQuestionIndex?: number;
  currentIndex?: number;
  scorePercent?: number;
  status: 'in_progress' | 'paused' | 'completed';
  questions: QuestioningQuestion[];
  answers: Record<string, QuestioningAnswerRecord>;
  reviewTopics?: string[];
  completedAt?: string;
}

export interface SendMessageOptions {
  hiddenInstruction?: string;
  diagnosticId?: string;
  contextOrigin?: {
    type: 'post_response_action' | 'mistake' | 'help_guide' | 'support_diagnosis' | 'learning_plan';
    sourceId?: string;
    label?: string;
  } | string;
  mistakeContext?: MistakeHandoffContext;
  forceNewConversation?: boolean;
  conversationTitleHint?: string;
  isWebResearchEnabled?: boolean;
  attachedUrl?: string;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  attachment?: Attachment;
  attachments?: Attachment[];
  attachedUrl?: string;
  isWebResearchEnabled?: boolean;
  suggestedFollowUps?: string[];
  interactiveElement?: {
    type: 'flashcards' | 'quiz' | 'exercises' | 'timeline' | 'summary' | 'questioning';
    title: string;
    data: any;
  };
  attachedGoalId?: string;
  memoryStatus?: 'saving' | 'saved' | 'deleting' | 'deleted';
  memoryFact?: string;
  memorySaved?: {
    fact: string;
    category?: string;
    savedAt?: string;
  };
  memoryDeleted?: {
    fact: string;
    category?: string;
    deletedAt?: string;
    deletedCount?: number;
    blockedNonChatCount?: number;
  };
  goalStatus?: 'deleting' | 'deleted';
  goalTitle?: string;
  feedback?: 'up' | 'down' | 'like' | 'dislike' | null;
  feedbackTimestamp?: string | null;
  aiPromptOverride?: string;
  contextOrigin?: {
    type: 'post_response_action' | 'mistake' | 'help_guide' | 'support_diagnosis' | 'learning_plan';
    sourceId?: string;
    label?: string;
  } | string;
  cancelledByUser?: boolean;
  regenerateStyle?: string;
  versions?: Array<{
    text: string;
    timestamp: string;
    styleLabel?: string;
    interactiveElement?: ChatMessage['interactiveElement'];
    feedback?: 'up' | 'down' | 'like' | 'dislike' | null;
  }>;
  currentVersionIndex?: number;
  editBranches?: Array<{
    text: string;
    timestamp: string;
    followingMessages?: ChatMessage[];
    subsequentMessages?: ChatMessage[];
  }>;
  currentBranchIndex?: number;
  goalDeleted?: {
    goalTitle: string;
    deletedAt?: string;
    deletedCount?: number;
    blockedNonChatCount?: number;
  };
}

export interface Conversation {
  id: string;
  userId?: string;
  type?: 'chat' | 'tutor';
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  detectedSubject?: string;
  detectedTopic?: string;
  learningContext?: string;
  metadata?: Record<string, any>;
}

export interface UserProgress {
  xp: number;
  level: number;
  streakDays: number;
  lastActiveDate: string;
  completedSessions: number;
  quizzesTaken?: number;
  quizzesCorrectAnswers?: number;
  flashcardsReviewed?: number;
  knownMistakesCount?: number;
}

export type UserMemoryCategory =
  | 'basic_info'
  | 'education'
  | 'learning_style'
  | 'interests'
  | 'goals'
  | 'knowledge'
  | 'communication'
  | 'preference'
  | 'difficulty'
  | 'strength'
  | 'learning_pace'
  | 'mistake_pattern';

export type MemoryCandidateDisposition =
  | 'explicit_save'
  | 'auto_save'
  | 'needs_confirmation'
  | 'rejected';

export type MemoryCandidateKind =
  | 'explicit_remember'
  | 'learning_preference'
  | 'long_term_goal'
  | 'explanation_method'
  | 'ongoing_project'
  | 'recurring_difficulty'
  | 'language_approach'
  | 'personal_fact';

export interface MemoryProfileContradiction {
  field: 'responseLength' | 'educationLevel' | 'explanationMethod' | 'preferredLanguage';
  profileValue: string;
  suggestion: string;
}

export interface MemoryCandidate {
  id: string;
  content: string;
  category: UserMemoryCategory;
  kind: MemoryCandidateKind;
  disposition: MemoryCandidateDisposition;
  source: 'auto_extracted' | 'user_specified';
  importance: 'high' | 'medium' | 'low';
  origin: 'chat' | 'tutor' | 'manual';
  confidence: number;
  requiresConfirmation: boolean;
  rejectedReason?: 'temporary_statement' | 'hypothetical' | 'passing_remark' | 'sensitive_pii' | 'too_short_or_question';
  contradictsProfile?: MemoryProfileContradiction | null;
  createdAt: string;
}

// Pamięć długoterminowa AI (Cloud / Backend storage)
export interface UserMemoryItem {
  id: string;
  category: UserMemoryCategory;
  content: string;
  createdAt: string;
  updatedAt?: string;
  source: 'auto_extracted' | 'user_specified';
  importance: 'high' | 'medium' | 'low';
  origin?: 'chat' | 'tutor' | 'manual' | 'profile' | 'system';
  confidence?: number;
  status?: 'active' | 'pending_confirmation' | 'reconciled';
  reconciliationNote?: string;
  supersedesId?: string;
  lastConfirmedAt?: string;
  confirmedByBackend?: boolean;
}

// Rejestr trudności i błędów użytkownika (dla adaptacyjnego AI)
export interface UserMistakeItem {
  id: string;
  subject: string;
  topic: string;
  mistakeDescription: string;
  correction: string;
  frequency: number;
  lastOccurred: string;
  resolved: boolean;
  source?: 'chat' | 'quiz' | 'tutor' | 'flashcards' | 'manual';
  resolvedAt?: string;
  resolvedReason?: string;
  reviewedInReviewQueue?: boolean;
  conversationId?: string;
  messageId?: string;
  quizId?: string;
  flashcardId?: string;
  aiDeepAnalysis?: {
    whyErrorHappened?: string;
    correctThinkingStepByStep?: string;
    practicalExercise?: string;
    mnemonicTip?: string;
  };
  metadata?: {
    conversationId?: string;
    messageId?: string;
    quizId?: string;
    flashcardId?: string;
  };
}

// Cele edukacyjne użytkownika (ze strukturą i automatycznym postępem)
export interface LearningGoal {
  id: string;
  title: string;
  targetDate?: string;
  category: string;
  subject?: string;
  description?: string;
  topics?: string[];
  progressPercent: number;
  completed: boolean;
  createdAt: string;
  updatedAt?: string;
  source?: 'chat' | 'manual' | 'plan' | 'auto';
  notes?: string;
  attachments?: Attachment[];
  savedInNotebook?: boolean;
  priority?: 'low' | 'medium' | 'high';
  colorAccent?: 'indigo' | 'emerald' | 'purple' | 'amber' | 'cyan' | 'rose';
}

// Zdarzenia aktywności edukacyjnej (do prawdziwych statystyk i kalendarza)
export interface LearningActivityEvent {
  id: string;
  type: 'quiz' | 'flashcard' | 'tutor' | 'exercise' | 'plan' | 'chat';
  timestamp: string;
  durationMinutes: number;
  durationSeconds?: number;
  subject?: string;
  topic?: string;
  score?: number;
  source?: string;
  linkedTutorSessionId?: string;
  details?: Record<string, any>;
}

export interface DayActivitySummary {
  date: string; // Format: YYYY-MM-DD
  totalMinutes: number;
  totalSeconds?: number;
  quizzesCount: number;
  flashcardsCount: number;
  tutorSessionsCount: number;
  exercisesCount: number;
  chatCount?: number;
  events: LearningActivityEvent[];
}

export interface UserStatistics {
  totalStudyMinutes: number;
  totalStudySeconds?: number;
  todayMinutes: number;
  todaySeconds?: number;
  thisWeekMinutes: number;
  thisWeekSeconds?: number;
  thisMonthMinutes: number;
  thisMonthSeconds?: number;
  completedQuizzesCount: number;
  totalQuizzesTaken: number;
  quizzesAverageScore: number;
  flashcardsReviewedCount: number;
  flashcardsMasteredCount: number;
  flashcardsAccuracy?: number;
  tutorSessionsCount: number;
  tutorTotalMinutes: number;
  completedExercisesCount: number;
  activeDaysCount: number;
  currentStreak?: number;
  longestStreak?: number;
  educationalChatMinutes?: number;
  educationalChatSessionsCount?: number;
  dayOfWeekDistribution: Record<number, number>; // 1 (Pon) do 7 (Ndz)
  hourlyDistribution: Record<number, number>; // 0 - 23
  peakStudyDay?: string;
  peakStudyHourRange?: string;
  averageSessionDurationMinutes: number;
  averageSessionDurationSeconds?: number;
  totalSessionsCount?: number;
  flashcardsTotalMinutes?: number;
  flashcardsTotalSeconds?: number;
  tutorTotalSeconds?: number;
  quizAttemptsCount?: number;
  quizCompletionRate?: number;
  weeklyConsistencyDays?: number;
  weeklyConsistencyTargetDays?: number;
  weeklyConsistencyPercent?: number;
  activityTrendPercent?: number | null;
  previousPeriodStudySeconds?: number;
  completedPlansCount?: number;
  completedPlanStepsCount?: number;
  activePlansCount?: number;
  longestSessionSeconds?: number;
  averageDailyStudySeconds?: number;
  studyTimeByModuleSeconds?: {
    tutor: number;
    quiz: number;
    flashcards: number;
    chat: number;
    other: number;
  };
  plannedStudyMinutesTotal?: number;
  completedStepsPlannedMinutesTotal?: number;
  actualPlanStudySecondsTotal?: number;
  bestStudyDaySeconds?: number;
  bestCalendarDate?: string;
  bestCalendarDateSeconds?: number;
  passedQuizzesCount?: number;
  quizFrequencyPerWeek?: number;
  flashcardSessionsCount?: number;
  flashcardsFrequencyPerWeek?: number;
  educationalChatSeconds?: number;
}

export type AuthState = 'UNAUTHENTICATED' | 'AUTHENTICATING' | 'AUTHENTICATED' | 'AUTH_ERROR';

// Interaktywne elementy nauki
export interface VerificationReport {
  status: 'verified' | 'partial' | 'unverified';
  verifiedCount: number;
  totalCount: number;
  rejectedCount: number;
  regeneratedCount: number;
  method: 'deterministic+ai_independent_pass' | 'deterministic_only';
  checkedAt: string;
  notes?: string[];
}

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  category?: string;
  deckId?: string;
  categoryId?: string;
  topicId?: string;
  topic?: string;
  explanation?: string;
  source?: string;
}

export interface FlashcardTopic {
  id: string;
  name: string;
  categoryId: string;
}

export interface FlashcardCategory {
  id: string;
  name: string;
  topics: string[];
}

export interface TrackedFlashcardItem extends FlashcardItem {
  deckId?: string;
  categoryId?: string;
  topicId?: string;
  topic?: string;
  explanation?: string;
  source?: string;
  status: 'new' | 'learning' | 'mastered';
  reviewCount: number;
  wrongCount: number;
  lastReviewed?: string;
}

export interface FlashcardDeck {
  id: string;
  userId?: string;
  title: string;
  categoryId: string;
  topicId?: string;
  goalId?: string;
  source?: string;
  linkedTutorSessionId?: string;
  cards: TrackedFlashcardItem[];
  verification?: VerificationReport;
  createdAt: string;
  updatedAt: string;
}

export interface SavedFlashcardSession {
  sessionId: string;
  deckId?: string;
  categoryId?: string;
  topicName?: string;
  title: string;
  totalCardsCount: number;
  remainingCardIds: string[];
  masteredIds: string[];
  repeatIds: string[];
  currentIndex: number;
  isCompleted: boolean;
  savedAt: string;
}

export type LearningSubSection = 'nauka' | 'fiszki' | 'quizy' | 'statystyki' | 'cele' | 'postepy';

export interface SchoolItem {
  id: string;
  name: string;
  type: 'liceum' | 'technikum' | 'branzowa' | 'uczelnia' | 'kierunek';
  city: string;
  region: string;
  description: string;
  profilesOrFields: string[];
  requirements?: string;
  strengths?: string[];
  challenges?: string[];
  websiteUrl?: string;
  address?: string;
  distanceKm?: number;
  fitScore?: number;
}

// Wynik analizy Vision (np. pismo ręczne / zadanie domowe)
export interface VisionAnalysisResult {
  detectedText: string;
  isHandwritten: boolean;
  legibility: 'clear' | 'partially_clear' | 'unclear';
  subject: string;
  taskDescription: string;
  stepsRecognized: string[];
  isCorrect: boolean;
  firstMistakeIndex?: number;
  mistakeExplanation?: string;
  suggestedFix?: string;
  clarificationNeeded?: string;
  suggestedActions: Array<'step_by_step' | 'show_mistake' | 'create_quiz' | 'create_flashcards' | 'similar_task'>;
}

export interface QuizSettings {
  questionCount: number;
  difficulty: 'easy' | 'medium' | 'hard' | 'mixed' | 'adaptive';
  questionType: 'single_choice' | 'multiple_choice' | 'true_false' | 'open' | 'mixed';
  timeLimitSeconds: number; // 0 = bez limitu, 15, 30, 60, 120
  source: 'conversation' | 'topic' | 'flashcards' | 'materials' | 'mistakes' | 'exam' | 'tutor';
  goalId?: string;
  linkedPlanStep?: { planId: string; stepNumber: number };
}

export interface QuizQuestionItem {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  userAnswerIndex?: number;
  isCorrect?: boolean;
  subtopic?: string;
  points?: number;
  type?: 'single_choice' | 'multiple_choice' | 'true_false' | 'open';
  multipleCorrectIndices?: number[];
  acceptedAnswers?: string[];
  userMultipleAnswers?: number[];
  userOpenAnswer?: string;
  openEvaluationFeedback?: string;
  aiExplanation?: string;
}

export interface QuizItem {
  id: string;
  userId?: string;
  title: string;
  summary?: string;
  subject: string;
  topic: string;
  source: QuizSettings['source'];
  settings: QuizSettings;
  questions: QuizQuestionItem[];
  difficulty: QuizSettings['difficulty'];
  timeLimit: number;
  currentQuestionIndex: number;
  answers: Record<string, number>;
  score: number;
  earnedPoints?: number;
  maxPoints?: number;
  scorePercentage?: number;
  status: 'draft' | 'active' | 'paused' | 'completed';
  timeRemaining?: number;
  createdAt: string;
  completedAt?: string;
  reviewMistakesOnly?: boolean;
  weakConcepts?: string[];
  strongConcepts?: string[];
  linkedTutorSessionId?: string;
  goalId?: string;
  linkedPlanStep?: { planId: string; stepNumber: number };
  verification?: VerificationReport;
}

export interface ExerciseItem {
  id: string;
  task: string;
  hint: string;
  solution: string;
}

export interface GeneratedLearningMaterial {
  topic: string;
  subject: string;
  educationLevelTarget: string;
  summary: string;
  flashcards?: FlashcardItem[];
  quiz?: QuizQuestionItem[];
  exercises?: ExerciseItem[];
  keyTerms?: Array<{ term: string; definition: string }>;
}

// Help & Support structures
export type AssistanceCardCategory =
  | 'context'
  | 'preparation'
  | 'decision'
  | 'concepts'
  | 'warnings'
  | 'best_practices'
  | 'checklist'
  | 'references'
  | 'next_steps'
  | 'foundations'
  | 'general';

export interface DeepenedAnalysis {
  detailedAnalysis: string;
  proTips?: string[];
  alternativePaths?: string[];
  commonPitfalls?: string[];
  citations?: Array<{ title: string; url?: string; snippet?: string }>;
  researchConducted?: boolean;
  timestamp?: string;
  assistanceId?: string;
  cardId?: string;
}

export interface AssistanceCard {
  id: string;
  title: string;
  category: AssistanceCardCategory | string;
  type?: string;
  summary: string;
  content: string;
  details?: string;
  items?: string[];
  iconType?: string;
  deepenedAnalysis?: DeepenedAnalysis | string;
  deepening?: DeepenedAnalysis;
}

export interface StepByStepGuide {
  id: string;
  assistanceId?: string; // Unikalny, bezpieczny identyfikator pomocy (Stage 5)
  title: string;
  goal?: string;
  category: 'telefon' | 'komputer' | 'internet' | 'bezpieczenstwo' | 'nauka' | 'technologia' | 'organizacja' | 'procedury' | 'zdrowie' | 'ogolne' | 'inne' | string;
  description: string;
  simplifiedExplanation: string;
  guideType?: 'educational' | 'procedural';
  estimatedMinutes?: number;
  difficultyLevel?: string;
  cards?: AssistanceCard[]; // Dynamiczne kafelki wiedzy dopasowane do natury zadania (Stage 5)
  educationalContent?: {
    whatIsIt: string;
    howItWorks: string;
    whyItWorks: string;
    keyRules: string[];
    examples: Array<{ example: string; explanation: string }>;
    solutionSteps: Array<{ stepNumber: number; title: string; description: string }>;
    commonMistakes: string[];
    summary: string;
  };
  steps: Array<{
    stepNumber: number;
    title: string;
    goal?: string;
    location?: string;
    contextLocation?: string;
    action?: string;
    rationale?: string;
    whyImportant?: string;
    instructions: string;
    instruction?: string;
    expectedResult?: string;
    expectedOutcome?: string;
    verificationCheck?: string;
    verification?: string;
    troubleshootingTip?: string;
    visualHint?: string;
    deepenedExplanation?: string;
    deepenedAnalysis?: DeepenedAnalysis | string;
    deepening?: DeepenedAnalysis;
    isCompleted?: boolean;
    isSkipped?: boolean;
  }>;
  completedSteps?: number[]; // Jawnie ukończone kroki (Stage 7)
  skippedSteps?: number[]; // Pominięte kroki (Stage 7)
  sources?: Array<{
    title: string;
    url?: string;
    description?: string;
    verified?: boolean;
  }>;
  userId?: string;
  attachments?: Attachment[];
  createdAt?: string;
}

export type EvidenceStrengthLevel = 'mocne_dowody' | 'poszlaki' | 'hipoteza_robocza';

export type RepairStepStatus = 'not_started' | 'current' | 'completed' | 'skipped' | 'failed';

export interface TechDeepenSource {
  title: string;
  url: string;
  snippet?: string;
  sourceType?: 'wikipedia' | 'duckduckgo' | 'stackexchange' | 'web';
}

export interface TechHypothesisDeepening {
  hypothesisId?: string;
  summary: string;
  rootCauseMechanism: string;
  diagnosticIndicators?: string[];
  distinguishingTests?: string[];
  risksAndEdgeCases?: string[];
  researchConducted?: boolean;
  sources?: TechDeepenSource[];
  updatedAt?: string;
}

export interface TechStepDeepening {
  stepId?: string;
  deepenedExplanation: string;
  underTheHood?: string;
  involvedComponents?: string[];
  commandsWithFlags?: Array<{ command: string; explanation: string }>;
  permissionOrHangFallback?: string;
  researchConducted?: boolean;
  sources?: TechDeepenSource[];
  updatedAt?: string;
}

export interface TechDiagnosisCause {
  hypothesisId?: string;
  cause: string;
  likelihood: 'wysokie' | 'srednie' | 'niskie';
  description: string;
  isFact?: boolean;
  evidenceStrength?: EvidenceStrengthLevel;
  supportingEvidence?: string[];
  uncertaintyNote?: string;
  missingInfoForCause?: string[];
  confidencePercent?: number;
  /** Dedykowana procedura naprawcza przypisana niezależnie do tej hipotezy (Stage 6) */
  steps?: TechDiagnosisStep[];
  requiredTools?: string[];
  hypothesisWarnings?: string[];
  escalationCriteria?: string;
  /** Pogłębiona analiza hipotezy z AI (Stage 7 - Poziom 1) */
  deepenedAnalysis?: TechHypothesisDeepening;
}

export interface TechDiagnosisCauseReevaluation {
  version?: number;
  timestamp: string;
  notes: string;
  summaryOfChanges?: string;
  changedItems?: string[];
  updatedCauses: TechDiagnosisCause[];
}

export interface TechDiagnosisStep {
  stepId?: string;
  hypothesisId?: string;
  stepNumber: number;
  status?: RepairStepStatus;
  title?: string;
  goal?: string;
  location?: string;
  action: string;
  commandOrAction?: string;
  expectedResult?: string;
  potentialProblems?: string;
  alternativeFix?: string;
  safetyNote: string;
  verificationTip?: string;
  toolsNeeded?: string[];
  warningNote?: string;
  serviceEscalation?: string;
  deepenedExplanation?: string;
  deepenedDetails?: TechStepDeepening;
  feedback?: 'helped' | 'failed' | null;
  feedbackNote?: string;
  alternativeProposal?: string;
}

export interface TechDiagnosis {
  id: string;
  diagnosticId?: string;
  userId?: string;
  version?: number;
  createdAt?: string;
  updatedAt?: string;
  shortTitle?: string;
  status?: 'diagnosed' | 'in_progress' | 'resolved';
  query: string;
  category: 'komputer' | 'telefon' | 'internet' | 'aplikacja' | 'sprzet' | string;
  disclaimer: string;
  summaryOfProblem?: string;
  evidenceOverview?: string;
  uncertaintySummary?: string;
  detailedExplanation?: string;
  possibleCauses: TechDiagnosisCause[];
  causeReevaluations?: TechDiagnosisCauseReevaluation[];
  safeSteps: TechDiagnosisStep[];
  selectedHypothesisId?: string;
  activeProcedureStepIndex?: Record<string, number>;
  howToVerify: string;
  preventionTips: string[];
  risksAndLimitations?: string[];
  riskyStepsToAvoid?: string[];
  escalationGuidance?: string;
  sources?: TechDeepenSource[];
  contextFields?: SupportContextFields;
  processedAttachments?: ProcessedAttachmentInfo[];
  missingInfoQuestions?: string[];
  savedAt?: string;
  activeShareId?: string;
}

export interface CommonProblemItem {
  id: string;
  category: string;
  categoryLabel: string;
  title: string;
  shortExplanation: string;
  symptoms: string[];
  whereItOccurs: string;
  errorCode?: string;
  suggestedQuery: string;
  iconName: string;
  sourceType: 'aggregated' | 'curated' | 'web';
  signalCount: number;
  recentCount: number;
  trendStatus: 'rising' | 'steady' | 'none';
  sourceName?: string;
  sourceUrl?: string;
  webViews?: number;
}

export interface CommonProblemsResponse {
  aggregationMode: 'live_signals' | 'web_trending' | 'hybrid' | 'curated_baseline';
  totalSignalsAnalyzed: number;
  webSignalsCount?: number;
  webFeedStatus?: 'live' | 'cached' | 'unavailable';
  lastAggregatedAt: string;
  cacheTtlSeconds: number;
  topCategories: Array<{ categoryId: string; label: string; count: number }>;
  items: CommonProblemItem[];
  isFallbackOffline?: boolean;
}

// Legacy compatibility types
export type ModuleType = ActiveTab | 'dashboard';
export type FontSizePreference = FontSize;
export interface AccessibilitySettings {
  fontSize: FontSizePreference;
  highContrast: boolean;
  reducedMotion: boolean;
  deletedMotion?: boolean;
  responseStyle: ResponseStyle;
}
export type SubjectType = 'informatyka' | 'matematyka' | 'fizyka' | 'biologia' | 'historia';

export interface LearningTopic {
  id: string;
  title: string;
  subject: string;
  simpleExplanation: string;
  detailedExplanation: string;
  realWorldExamples: string[];
  comprehensionQuestions: Array<{
    question: string;
    options: string[];
    correctIndex: number;
    hint: string;
    explanation: string;
  }>;
  interactiveExercise: {
    prompt: string;
    exerciseType: 'reflection' | 'practice';
    solutionGuide: string;
  };
}

export interface RecentActivity {
  id: string;
  module: ModuleType;
  title: string;
  timestamp: string;
  preview: string;
}

export interface Message {
  id: string;
  sender: 'user' | 'tutor' | 'system';
  text: string;
  timestamp: string;
  hints?: string[];
  encouragement?: string;
  conceptCovered?: string;
}

export interface GraphNode {
  id: string;
  label: string;
  category: 'core' | 'concept' | 'application' | 'prerequisite';
  description: string;
  details?: string;
  flashcard?: {
    question: string;
    answer: string;
  };
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
}

export interface GraphLink {
  source: string;
  target: string;
  relation: string;
}

export interface KnowledgeGraphData {
  topic: string;
  subject: string;
  nodes: GraphNode[];
  links: GraphLink[];
}

export interface QuizQuestion {
  id: string;
  subject: SubjectType;
  difficulty: 'easy' | 'medium' | 'hard' | 'olympiad';
  topic: string;
  question: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
  socraticHint: string;
}

export interface NoteAnalysisResult {
  title: string;
  detectedSubject: string;
  transcription: string;
  summary: string;
  verification: 'correct' | 'partially_correct' | 'contains_errors';
  errorsFound: Array<{
    lineOrStep: string;
    description: string;
    correction: string;
    learningTip: string;
  }>;
  keyConcepts: string[];
  recommendedFollowUp: string;
}

export interface FactCheckResult {
  statement: string;
  reliabilityScore: number;
  verdict: 'verified_true' | 'mostly_true' | 'misleading' | 'hallucination_false';
  analysis: string;
  argumentsFor: string[];
  argumentsAgainst: string[];
  reliableSources: string[];
  criticalThinkingPrompt: string;
}

export interface UserStats {
  socraticQuestionsAsked: number;
  conceptsMastered: number;
  quizzesCompleted: number;
  accuracyRate: number;
  streakDays: number;
  xpPoints: number;
}

export interface LearningPlanMilestone {
  stepNumber: number;
  title: string;
  description: string;
  estimatedMinutes: number;
  conceptsToMaster: string[];
  practiceAction: string;
  subtopics?: string[];
  whatToWatchFor?: string;
  pitfalls?: string[];
  completionCondition?: string;
}

export interface LearningPlanResult {
  id?: string;
  title?: string;
  topic: string;
  subject: string;
  scope?: string;
  studyPreference?: string;
  includeSampleTest?: boolean;
  linkedQuizId?: string;
  targetTimeline: string;
  diagnosticSummary: string;
  milestones: LearningPlanMilestone[];
  suggestedFlashcards?: Array<{ front: string; back: string; explanation?: string }>;
  diagnosticQuizQuestion?: {
    question: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  };
  sampleTestQuestions?: Array<{
    id?: string;
    question: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }>;
  level?: string;
  deadlineDate?: string;
  totalEstimatedMinutes?: number;
}

export interface StoredLearningPlan extends LearningPlanResult {
  id: string;
  userId?: string;
  createdAt: string;
  deadlineDate: string;
  status: 'active' | 'completed';
  completedSteps: number[];
  progressPercent: number;
  level: string;
  completedQuizzesCount?: number;
  chatInteractionsCount?: number;
  lastStudiedAt?: string;
  updatedAt?: string;
}

export type UnifiedHistoryModule = 'chat' | 'tutor' | 'help' | 'support';

export interface UnifiedHistoryItem {
  /** Unikalny identyfikator zagregowany zapobiegający kolizjom między modułami: `${module}:${recordId}` */
  uid: string;
  /** Oryginalny moduł źródłowy bez powielania rekordu bazowego */
  module: UnifiedHistoryModule;
  /** Oryginalny identyfikator rekordu w module źródłowym */
  recordId: string;
  /** Dodatkowy kanoniczny identyfikator (np. assistanceId lub diagnosticId) */
  canonicalId?: string;
  /** Zakres konta właściciela rekordu */
  ownerId?: string;
  /** Tytuł wyświetlany na karcie historii */
  title: string;
  /** Oryginalne zapytanie, opis problemu lub pierwsza wypowiedź */
  queryOrPreview: string;
  /** Etykieta daty utworzenia / aktywności */
  dateLabel: string;
  /** Surowy timestamp ISO lub tekstowy dla sortowania chronologicznego */
  timestampRaw?: string;
  /** Numeryczny czas sortowania (ms od epoki) */
  sortTimestampMs: number;
  /** Czy tytuł może być edytowany z poziomu ujednoliconej historii */
  canRename: boolean;
  /** Znormalizowane metadane specyficzne dla modułu */
  metadata: {
    // Chat AI & Tutor AI
    messageCount?: number;
    lastMessagePreview?: string;
    hasAttachments?: boolean;
    subject?: string;
    topic?: string;
    durationMinutes?: number;
    engineLabel?: string;
    agentMode?: TutorAgentMode;
    tutorIdentity?: string;
    // Help
    helpCategory?: string;
    helpCompletedSteps?: number;
    helpTotalSteps?: number;
    helpSkippedSteps?: number;
    helpProgressPercent?: number;
    helpStatusLabel?: string;
    isCompleted?: boolean;
    // Tech Support
    supportCategory?: string;
    supportDeviceOrOs?: string;
    supportStatus?: 'diagnosed' | 'in_progress' | 'resolved';
    supportStatusLabel?: string;
    supportHypothesesCount?: number;
    supportHighLikelihoodCount?: number;
    supportConfirmedFactsCount?: number;
    supportHypothesesSummary?: string;
  };
  /** Znormalizowany tekst indeksowany w wyszukiwarce ujednoliconej */
  searchableText: string;
}
