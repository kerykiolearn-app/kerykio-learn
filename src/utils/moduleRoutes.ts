import type { LearningSubSection, SettingsSection } from '../types/index.ts';

export type FlashcardTabId = 'hierarchy' | 'all' | 'goals';
export type QuizSubTabId = 'hierarchy' | 'aktywne' | 'ukonczone' | 'cele' | 'historia';
export type PostepySubTabId = 'postepy' | 'bledy' | 'powtorki' | 'opanowane';
export type PlanSubTabId = 'generator' | 'active' | 'completed';
export type ProfileTabId = 'profile' | 'education' | 'interests_goals' | 'statistics';
export type HistoryFilterTypeId = 'all' | 'chat' | 'tutor' | 'help' | 'support';

export const VALID_LEARNING_SUBSECTIONS: readonly LearningSubSection[] = [
  'nauka',
  'fiszki',
  'quizy',
  'statystyki',
  'cele',
  'postepy'
];

export const VALID_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  'personalization',
  'tutor',
  'voice',
  'memory',
  'account',
  'security',
  'notifications',
  'appearance',
  'accessibility'
];

export const VALID_PROFILE_TABS: readonly ProfileTabId[] = [
  'profile',
  'education',
  'interests_goals',
  'statistics'
];

function safeDecode(raw?: string | null): string {
  if (!raw) return '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

// ============================================================================
// 1. NAUKA (Fiszki, Quizy, Plany nauki, Postępy)
// ============================================================================

export interface LearningRouteState {
  subSection: LearningSubSection;
  planSubTab: PlanSubTabId;
  activePlanId: string | null;
  hasUnsavedPlan: boolean;
  flashcardTab: FlashcardTabId;
  currentNavCategoryId: string | null;
  currentNavTopicName: string | null;
  activeStudyDeckId: string | null;
  hasEphemeralStudy: boolean;
  quizSubTab: QuizSubTabId;
  currentQuizCategory: string | null;
  currentQuizTopic: string | null;
  activePlayingQuizId: string | null;
  hasEphemeralQuiz: boolean;
  postepySubTab: PostepySubTabId;
}

export function buildLearningSubRoute(state: LearningRouteState): string {
  if (state.subSection === 'nauka') {
    if (state.activePlanId) {
      return `nauka/plan/${encodeURIComponent(state.activePlanId)}`;
    }
    if (state.hasUnsavedPlan) {
      return 'nauka/plan/temp';
    }
    if (state.planSubTab === 'active' || state.planSubTab === 'completed') {
      return `nauka/${state.planSubTab}`;
    }
    return 'nauka';
  }

  if (state.subSection === 'fiszki') {
    if (state.activeStudyDeckId) {
      return `fiszki/deck/${encodeURIComponent(state.activeStudyDeckId)}`;
    }
    if (state.hasEphemeralStudy) {
      return 'fiszki/study';
    }
    if (state.flashcardTab === 'all' || state.flashcardTab === 'goals') {
      return `fiszki/${state.flashcardTab}`;
    }
    if (state.currentNavCategoryId && state.currentNavTopicName) {
      return `fiszki/cat/${encodeURIComponent(state.currentNavCategoryId)}/topic/${encodeURIComponent(
        state.currentNavTopicName
      )}`;
    }
    if (state.currentNavCategoryId) {
      return `fiszki/cat/${encodeURIComponent(state.currentNavCategoryId)}`;
    }
    return 'fiszki';
  }

  if (state.subSection === 'quizy') {
    if (state.activePlayingQuizId) {
      return `quizy/play/${encodeURIComponent(state.activePlayingQuizId)}`;
    }
    if (state.hasEphemeralQuiz) {
      return 'quizy/play/temp';
    }
    if (state.quizSubTab !== 'hierarchy') {
      return `quizy/${state.quizSubTab}`;
    }
    if (state.currentQuizCategory && state.currentQuizTopic) {
      return `quizy/cat/${encodeURIComponent(state.currentQuizCategory)}/topic/${encodeURIComponent(
        state.currentQuizTopic
      )}`;
    }
    if (state.currentQuizCategory) {
      return `quizy/cat/${encodeURIComponent(state.currentQuizCategory)}`;
    }
    return 'quizy';
  }

  if (state.subSection === 'postepy') {
    return state.postepySubTab === 'postepy' ? 'postepy' : `postepy/${state.postepySubTab}`;
  }

  return VALID_LEARNING_SUBSECTIONS.includes(state.subSection) ? state.subSection : 'nauka';
}

export function parseLearningSubRoute(
  subRoute?: string | null,
  nestedState?: Record<string, unknown> | null
): Partial<LearningRouteState> {
  const clean = String(subRoute || '').replace(/^\/+|\/+$/g, '');
  if (!clean) {
    return { subSection: 'nauka' };
  }

  const segments = clean.split('/');
  const head = segments[0] as LearningSubSection;
  if (!VALID_LEARNING_SUBSECTIONS.includes(head)) {
    return { subSection: 'nauka' };
  }

  if (head === 'nauka') {
    if (segments[1] === 'plan' && segments[2]) {
      const planId = safeDecode(segments[2]);
      return {
        subSection: 'nauka',
        planSubTab: 'generator',
        activePlanId: planId === 'temp' ? null : planId,
        hasUnsavedPlan: planId === 'temp'
      };
    }
    const planTab: PlanSubTabId =
      segments[1] === 'active' || segments[1] === 'completed' ? segments[1] : 'generator';
    return {
      subSection: 'nauka',
      planSubTab: planTab,
      activePlanId: null,
      hasUnsavedPlan: false
    };
  }

  if (head === 'fiszki') {
    const baseCategoryId =
      typeof nestedState?.categoryId === 'string' ? nestedState.categoryId : null;
    const baseTopicName =
      typeof nestedState?.topicName === 'string' ? nestedState.topicName : null;

    if (segments[1] === 'deck' && segments[2]) {
      return {
        subSection: 'fiszki',
        flashcardTab: 'hierarchy',
        currentNavCategoryId: baseCategoryId,
        currentNavTopicName: baseTopicName,
        activeStudyDeckId: safeDecode(segments[2]),
        hasEphemeralStudy: false
      };
    }
    if (segments[1] === 'study') {
      return {
        subSection: 'fiszki',
        flashcardTab: 'hierarchy',
        activeStudyDeckId: null,
        hasEphemeralStudy: true
      };
    }
    if (segments[1] === 'all' || segments[1] === 'goals') {
      return {
        subSection: 'fiszki',
        flashcardTab: segments[1],
        currentNavCategoryId: null,
        currentNavTopicName: null,
        activeStudyDeckId: null,
        hasEphemeralStudy: false
      };
    }
    if (segments[1] === 'cat' && segments[2]) {
      const catId = safeDecode(segments[2]);
      const topicName = segments[3] === 'topic' && segments[4] ? safeDecode(segments[4]) : null;
      return {
        subSection: 'fiszki',
        flashcardTab: 'hierarchy',
        currentNavCategoryId: catId,
        currentNavTopicName: topicName,
        activeStudyDeckId: null,
        hasEphemeralStudy: false
      };
    }
    return {
      subSection: 'fiszki',
      flashcardTab: 'hierarchy',
      currentNavCategoryId: null,
      currentNavTopicName: null,
      activeStudyDeckId: null,
      hasEphemeralStudy: false
    };
  }

  if (head === 'quizy') {
    const baseQuizCat =
      typeof nestedState?.quizCategory === 'string' ? nestedState.quizCategory : null;
    const baseQuizTopic =
      typeof nestedState?.quizTopic === 'string' ? nestedState.quizTopic : null;

    if (segments[1] === 'play' && segments[2]) {
      const qId = safeDecode(segments[2]);
      return {
        subSection: 'quizy',
        quizSubTab: 'hierarchy',
        currentQuizCategory: baseQuizCat,
        currentQuizTopic: baseQuizTopic,
        activePlayingQuizId: qId === 'temp' ? null : qId,
        hasEphemeralQuiz: qId === 'temp'
      };
    }
    if (
      segments[1] === 'aktywne' ||
      segments[1] === 'ukonczone' ||
      segments[1] === 'cele' ||
      segments[1] === 'historia'
    ) {
      return {
        subSection: 'quizy',
        quizSubTab: segments[1],
        currentQuizCategory: null,
        currentQuizTopic: null,
        activePlayingQuizId: null,
        hasEphemeralQuiz: false
      };
    }
    if (segments[1] === 'cat' && segments[2]) {
      const cat = safeDecode(segments[2]);
      const topic = segments[3] === 'topic' && segments[4] ? safeDecode(segments[4]) : null;
      return {
        subSection: 'quizy',
        quizSubTab: 'hierarchy',
        currentQuizCategory: cat,
        currentQuizTopic: topic,
        activePlayingQuizId: null,
        hasEphemeralQuiz: false
      };
    }
    return {
      subSection: 'quizy',
      quizSubTab: 'hierarchy',
      currentQuizCategory: null,
      currentQuizTopic: null,
      activePlayingQuizId: null,
      hasEphemeralQuiz: false
    };
  }

  if (head === 'postepy') {
    const pTab: PostepySubTabId =
      segments[1] === 'bledy' || segments[1] === 'powtorki' || segments[1] === 'opanowane'
        ? segments[1]
        : 'postepy';
    return {
      subSection: 'postepy',
      postepySubTab: pTab
    };
  }

  return { subSection: head };
}

// ============================================================================
// 2. POMOC (HelpView)
// ============================================================================

export interface HelpRouteState {
  helpTab: 'new' | 'history';
  activeGuideId: string | null;
  selectedCategoryGroup: string;
  selectedCategory: string;
  selectedProfileAreaId: string | null;
}

export function buildHelpSubRoute(state: HelpRouteState): string | null {
  if (state.activeGuideId) {
    return `guide/${encodeURIComponent(state.activeGuideId)}`;
  }
  if (state.helpTab === 'history') {
    return 'history';
  }
  if (state.selectedProfileAreaId) {
    return `area/${encodeURIComponent(state.selectedProfileAreaId)}`;
  }
  const grp = state.selectedCategoryGroup || 'all';
  const cat = state.selectedCategory || 'wszystko';
  if (cat && cat !== 'wszystko') {
    return `group/${encodeURIComponent(grp)}/cat/${encodeURIComponent(cat)}`;
  }
  if (grp !== 'all') {
    return `group/${encodeURIComponent(grp)}`;
  }
  return null;
}

export function parseHelpSubRoute(
  subRoute?: string | null,
  nestedState?: Record<string, unknown> | null
): HelpRouteState {
  const clean = String(subRoute || '').replace(/^\/+|\/+$/g, '');
  const base: HelpRouteState = {
    helpTab: nestedState?.helpTab === 'history' ? 'history' : 'new',
    activeGuideId: null,
    selectedCategoryGroup:
      typeof nestedState?.selectedCategoryGroup === 'string' ? nestedState.selectedCategoryGroup : 'all',
    selectedCategory:
      typeof nestedState?.selectedCategory === 'string' ? nestedState.selectedCategory : 'wszystko',
    selectedProfileAreaId:
      typeof nestedState?.selectedProfileAreaId === 'string' ? nestedState.selectedProfileAreaId : null
  };
  if (!clean) {
    return {
      helpTab: 'new',
      activeGuideId: null,
      selectedCategoryGroup: 'all',
      selectedCategory: 'wszystko',
      selectedProfileAreaId: null
    };
  }

  const segs = clean.split('/');
  if (segs[0] === 'guide' && segs[1]) {
    return {
      ...base,
      helpTab: 'new',
      activeGuideId: safeDecode(segs[1])
    };
  }
  if (segs[0] === 'history') {
    return {
      ...base,
      helpTab: 'history',
      activeGuideId: null
    };
  }
  if (segs[0] === 'area' && segs[1]) {
    return {
      helpTab: 'new',
      activeGuideId: null,
      selectedCategoryGroup: 'all',
      selectedCategory: '',
      selectedProfileAreaId: safeDecode(segs[1])
    };
  }
  if (segs[0] === 'group' && segs[1]) {
    const grp = safeDecode(segs[1]) || 'all';
    const cat = segs[2] === 'cat' && segs[3] ? safeDecode(segs[3]) : 'wszystko';
    return {
      helpTab: 'new',
      activeGuideId: null,
      selectedCategoryGroup: grp,
      selectedCategory: cat,
      selectedProfileAreaId: null
    };
  }

  return {
    helpTab: 'new',
    activeGuideId: null,
    selectedCategoryGroup: 'all',
    selectedCategory: 'wszystko',
    selectedProfileAreaId: null
  };
}

// ============================================================================
// 3. WSPARCIE TECHNICZNE (SupportView)
// ============================================================================

export interface SupportRouteState {
  supportTab: 'diagnose' | 'history';
  diagnosisId: string | null;
  selectedLibraryTopicId: string | null;
  expandedDiscoverySection: 'web' | 'library' | null;
}

export function buildSupportSubRoute(state: SupportRouteState): string | null {
  if (state.diagnosisId) {
    return `diagnosis/${encodeURIComponent(state.diagnosisId)}`;
  }
  if (state.selectedLibraryTopicId) {
    return `library/${encodeURIComponent(state.selectedLibraryTopicId)}`;
  }
  if (state.supportTab === 'history') {
    return 'history';
  }
  if (state.expandedDiscoverySection) {
    return `discover/${state.expandedDiscoverySection}`;
  }
  return null;
}

export function parseSupportSubRoute(subRoute?: string | null): SupportRouteState {
  const clean = String(subRoute || '').replace(/^\/+|\/+$/g, '');
  if (!clean) {
    return {
      supportTab: 'diagnose',
      diagnosisId: null,
      selectedLibraryTopicId: null,
      expandedDiscoverySection: null
    };
  }
  const segs = clean.split('/');
  if (segs[0] === 'diagnosis' && segs[1]) {
    return {
      supportTab: 'diagnose',
      diagnosisId: safeDecode(segs[1]),
      selectedLibraryTopicId: null,
      expandedDiscoverySection: null
    };
  }
  if (segs[0] === 'library' && segs[1]) {
    return {
      supportTab: 'diagnose',
      diagnosisId: null,
      selectedLibraryTopicId: safeDecode(segs[1]),
      expandedDiscoverySection: 'library'
    };
  }
  if (segs[0] === 'history') {
    return {
      supportTab: 'history',
      diagnosisId: null,
      selectedLibraryTopicId: null,
      expandedDiscoverySection: null
    };
  }
  if (segs[0] === 'discover' && (segs[1] === 'web' || segs[1] === 'library')) {
    return {
      supportTab: 'diagnose',
      diagnosisId: null,
      selectedLibraryTopicId: null,
      expandedDiscoverySection: segs[1]
    };
  }
  return {
    supportTab: 'diagnose',
    diagnosisId: null,
    selectedLibraryTopicId: null,
    expandedDiscoverySection: null
  };
}

// ============================================================================
// 4. USTAWIENIA, PROFIL, PEŁNA HISTORIA
// ============================================================================

export function parseSettingsSubRoute(
  subRoute?: string | null,
  fallback: SettingsSection = 'personalization'
): SettingsSection {
  const clean = String(subRoute || '').replace(/^\/+|\/+$/g, '').split('/')[0] as SettingsSection;
  if (VALID_SETTINGS_SECTIONS.includes(clean)) {
    return clean === 'voice' ? 'tutor' : clean;
  }
  return fallback;
}

export function parseProfileSubRoute(
  subRoute?: string | null,
  fallback: ProfileTabId = 'profile'
): ProfileTabId {
  const raw = String(subRoute || '').replace(/^\/+|\/+$/g, '').split('/')[0];
  if (raw === 'ai_style') return 'profile';
  if (VALID_PROFILE_TABS.includes(raw as ProfileTabId)) {
    return raw as ProfileTabId;
  }
  return fallback;
}

export function buildHistorySubRoute(filterType: HistoryFilterTypeId, expandedItemId: string | null): string | null {
  if (expandedItemId) {
    return filterType !== 'all'
      ? `item/${encodeURIComponent(expandedItemId)}/${filterType}`
      : `item/${encodeURIComponent(expandedItemId)}`;
  }
  return filterType !== 'all' ? filterType : null;
}

export function parseHistorySubRoute(subRoute?: string | null): {
  filterType: HistoryFilterTypeId;
  expandedItemId: string | null;
} {
  const clean = String(subRoute || '').replace(/^\/+|\/+$/g, '');
  const validFilters: readonly HistoryFilterTypeId[] = ['all', 'chat', 'tutor', 'help', 'support'];
  if (!clean) {
    return { filterType: 'all', expandedItemId: null };
  }
  const segs = clean.split('/');
  if (segs[0] === 'item' && segs[1]) {
    const f = validFilters.includes(segs[2] as HistoryFilterTypeId)
      ? (segs[2] as HistoryFilterTypeId)
      : 'all';
    return { filterType: f, expandedItemId: safeDecode(segs[1]) };
  }
  const f = validFilters.includes(segs[0] as HistoryFilterTypeId)
    ? (segs[0] as HistoryFilterTypeId)
    : 'all';
  return { filterType: f, expandedItemId: null };
}
