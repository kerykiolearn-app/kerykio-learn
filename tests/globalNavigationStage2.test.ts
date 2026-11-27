import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  NavigationHistoryCoordinator,
  type NavigationHistoryAdapter,
  type NavigationRouteSnapshot
} from '../src/services/navigationHistory.ts';
import {
  buildLearningSubRoute,
  parseLearningSubRoute,
  buildHelpSubRoute,
  parseHelpSubRoute,
  buildSupportSubRoute,
  parseSupportSubRoute,
  parseSettingsSubRoute,
  parseProfileSubRoute,
  buildHistorySubRoute,
  parseHistorySubRoute
} from '../src/utils/moduleRoutes.ts';

function createMemoryHistoryEnv(initialHash = '') {
  const entries: Array<{ state: NavigationRouteSnapshot | null; url: string }> = [
    { state: null, url: initialHash }
  ];
  let index = 0;

  const adapter: NavigationHistoryAdapter = {
    getState: () => entries[index]?.state ?? null,
    getHash: () => entries[index]?.url ?? '',
    getSearch: () => '',
    getPathname: () => '/',
    pushState: (state, url) => {
      entries.splice(index + 1);
      entries.push({ state: structuredClone(state), url });
      index = entries.length - 1;
    },
    replaceState: (state, url) => {
      entries[index] = { state: structuredClone(state), url };
    },
    back: () => {
      if (index > 0) {
        index -= 1;
        coordinator.handlePopState(entries[index].state);
      }
    },
    forward: () => {
      if (index < entries.length - 1) {
        index += 1;
        coordinator.handlePopState(entries[index].state);
      }
    }
  };

  const coordinator = new NavigationHistoryCoordinator(adapter);
  return { coordinator, entries, getIndex: () => index, getLength: () => entries.length };
}

test('Stage 2 (1/4): Example 1 — Nauka -> Fiszki (Kategorie) -> Kategoria -> Temat cofanie i Forward w poprawnej kolejności', () => {
  const env = createMemoryHistoryEnv('#tutor');
  const { coordinator } = env;
  coordinator.initFromLocation({ fallbackTab: 'tutor' });

  // Użytkownik odwiedził wcześniej Tutora, następnie przeszedł do Nauka -> Fiszki -> Kategoria -> Temat
  coordinator.pushView({ tab: 'learning', subRoute: 'nauka' });

  const sub1 = buildLearningSubRoute({
    subSection: 'fiszki',
    planSubTab: 'generator',
    activePlanId: null,
    hasUnsavedPlan: false,
    flashcardTab: 'hierarchy',
    currentNavCategoryId: null,
    currentNavTopicName: null,
    activeStudyDeckId: null,
    hasEphemeralStudy: false,
    quizSubTab: 'hierarchy',
    currentQuizCategory: null,
    currentQuizTopic: null,
    activePlayingQuizId: null,
    hasEphemeralQuiz: false,
    postepySubTab: 'postepy'
  });
  assert.equal(sub1, 'fiszki');
  coordinator.syncModuleRoute('learning', { subRoute: sub1 });

  const sub2 = buildLearningSubRoute({
    subSection: 'fiszki',
    planSubTab: 'generator',
    activePlanId: null,
    hasUnsavedPlan: false,
    flashcardTab: 'hierarchy',
    currentNavCategoryId: 'cat_mat',
    currentNavTopicName: null,
    activeStudyDeckId: null,
    hasEphemeralStudy: false,
    quizSubTab: 'hierarchy',
    currentQuizCategory: null,
    currentQuizTopic: null,
    activePlayingQuizId: null,
    hasEphemeralQuiz: false,
    postepySubTab: 'postepy'
  });
  assert.equal(sub2, 'fiszki/cat/cat_mat');
  coordinator.syncModuleRoute('learning', { subRoute: sub2 });

  const sub3 = buildLearningSubRoute({
    subSection: 'fiszki',
    planSubTab: 'generator',
    activePlanId: null,
    hasUnsavedPlan: false,
    flashcardTab: 'hierarchy',
    currentNavCategoryId: 'cat_mat',
    currentNavTopicName: 'Pochodne i granice',
    activeStudyDeckId: null,
    hasEphemeralStudy: false,
    quizSubTab: 'hierarchy',
    currentQuizCategory: null,
    currentQuizTopic: null,
    activePlayingQuizId: null,
    hasEphemeralQuiz: false,
    postepySubTab: 'postepy'
  });
  assert.equal(sub3, 'fiszki/cat/cat_mat/topic/Pochodne%20i%20granice');
  coordinator.syncModuleRoute('learning', { subRoute: sub3 });

  // Sekwencja Back: Temat -> Kategoria -> Fiszki (Kategorie) -> Nauka (NIE przeskakuje nagle do Tutor!)
  coordinator.navigateBackOrFallback(() => {});
  let parsed = parseLearningSubRoute(coordinator.getCurrentSnapshot().subRoute);
  assert.equal(coordinator.getCurrentSnapshot().tab, 'learning');
  assert.equal(parsed.currentNavCategoryId, 'cat_mat');
  assert.equal(parsed.currentNavTopicName, null);

  coordinator.navigateBackOrFallback(() => {});
  parsed = parseLearningSubRoute(coordinator.getCurrentSnapshot().subRoute);
  assert.equal(parsed.subSection, 'fiszki');
  assert.equal(parsed.currentNavCategoryId, null);

  coordinator.navigateBackOrFallback(() => {});
  parsed = parseLearningSubRoute(coordinator.getCurrentSnapshot().subRoute);
  assert.equal(parsed.subSection, 'nauka');

  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'tutor');

  // Forward przywraca kolejne zagnieżdżone kroki
  coordinator.navigateForward();
  coordinator.navigateForward();
  coordinator.navigateForward();
  parsed = parseLearningSubRoute(coordinator.getCurrentSnapshot().subRoute);
  assert.equal(parsed.currentNavCategoryId, 'cat_mat');
  coordinator.navigateForward();
  parsed = parseLearningSubRoute(coordinator.getCurrentSnapshot().subRoute);
  assert.equal(parsed.currentNavTopicName, 'Pochodne i granice');
});

test('Stage 2 (2/4): Example 2 & 3 — Help (Nauka -> Help -> Historia -> Szczegóły oraz Wszystkie obszary -> Edukacja)', () => {
  const env = createMemoryHistoryEnv('#learning');
  const { coordinator } = env;
  coordinator.initFromLocation({ fallbackTab: 'learning' });

  coordinator.pushView({ tab: 'help' });
  coordinator.syncModuleRoute('help', {
    subRoute: buildHelpSubRoute({
      helpTab: 'history',
      activeGuideId: null,
      selectedCategoryGroup: 'all',
      selectedCategory: 'wszystko',
      selectedProfileAreaId: null
    })
  });
  coordinator.syncModuleRoute('help', {
    subRoute: buildHelpSubRoute({
      helpTab: 'new',
      activeGuideId: 'guide_123',
      selectedCategoryGroup: 'all',
      selectedCategory: 'wszystko',
      selectedProfileAreaId: null
    })
  });

  // Back: Szczegóły -> Historia -> Help -> Nauka
  coordinator.navigateBackOrFallback(() => {});
  assert.equal(parseHelpSubRoute(coordinator.getCurrentSnapshot().subRoute).helpTab, 'history');

  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'help');
  assert.equal(parseHelpSubRoute(coordinator.getCurrentSnapshot().subRoute).helpTab, 'new');
  assert.equal(parseHelpSubRoute(coordinator.getCurrentSnapshot().subRoute).selectedCategoryGroup, 'all');

  // Wybór grupy "Edukacja i studia" z widoku "Wszystkie obszary"
  coordinator.syncModuleRoute('help', {
    subRoute: buildHelpSubRoute({
      helpTab: 'new',
      activeGuideId: null,
      selectedCategoryGroup: 'edukacja',
      selectedCategory: 'wszystko',
      selectedProfileAreaId: null
    })
  });
  assert.equal(env.entries[env.getIndex()].url, '#help/group/edukacja');

  coordinator.navigateBackOrFallback(() => {});
  assert.equal(parseHelpSubRoute(coordinator.getCurrentSnapshot().subRoute).selectedCategoryGroup, 'all');

  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'learning');
});

test('Stage 2 (3/4): Example 4 — Settings -> Personalization -> Profile details -> Edit (Education/Goals) oraz Support & History', () => {
  const env = createMemoryHistoryEnv('#chat');
  const { coordinator } = env;
  coordinator.initFromLocation({ fallbackTab: 'chat' });

  coordinator.pushView({ tab: 'settings', subRoute: 'security' });
  coordinator.syncModuleRoute('settings', { subRoute: 'personalization' });
  coordinator.pushView({ tab: 'profile', subRoute: null });
  coordinator.syncModuleRoute('profile', { subRoute: 'education' });

  // Back: Profile/education -> Profile -> Settings/personalization -> Settings/security
  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'profile');
  assert.equal(parseProfileSubRoute(coordinator.getCurrentSnapshot().subRoute), 'profile');

  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'settings');
  assert.equal(parseSettingsSubRoute(coordinator.getCurrentSnapshot().subRoute), 'personalization');

  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'settings');
  assert.equal(parseSettingsSubRoute(coordinator.getCurrentSnapshot().subRoute), 'security');

  // Sprawdzenie Support i FullHistory codec
  const supRoute = buildSupportSubRoute({
    supportTab: 'diagnose',
    diagnosisId: 'diag_77',
    selectedLibraryTopicId: null,
    expandedDiscoverySection: null
  });
  assert.equal(parseSupportSubRoute(supRoute).diagnosisId, 'diag_77');
  assert.equal(buildHistorySubRoute('support', 'sup:12'), 'item/sup%3A12/support');
  assert.deepEqual(parseHistorySubRoute('item/sup%3A12/support'), {
    filterType: 'support',
    expandedItemId: 'sup:12'
  });
});

test('Stage 2 (4/4): Wszystkie moduły korzystają wyłącznie z navigationHistory i usuwają stary konfliktowy popstate', () => {
  const learningSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/learning/LearningView.tsx'), 'utf8');
  const helpSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/help/HelpView.tsx'), 'utf8');
  const supportSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/support/SupportView.tsx'), 'utf8');
  const settingsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/settings/SettingsView.tsx'), 'utf8');
  const profileSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/profile/ProfileView.tsx'), 'utf8');
  const historySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/history/FullHistoryView.tsx'), 'utf8');

  assert.ok(!learningSrc.includes("window.addEventListener('popstate'"));
  assert.ok(learningSrc.includes('navigationHistory.syncModuleRoute'));
  assert.ok(helpSrc.includes('navigationHistory.syncModuleRoute'));
  assert.ok(supportSrc.includes('navigationHistory.syncModuleRoute'));
  assert.ok(settingsSrc.includes('navigationHistory.syncModuleRoute'));
  assert.ok(profileSrc.includes('navigationHistory.syncModuleRoute'));
  assert.ok(historySrc.includes('navigationHistory.syncModuleRoute'));
});
