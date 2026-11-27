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
  buildHelpSubRoute,
  buildLearningSubRoute,
  buildSupportSubRoute,
  parseHelpSubRoute,
  parseLearningSubRoute,
  parseSupportSubRoute
} from '../src/utils/moduleRoutes.ts';

function createMemoryHistoryEnv(initialHash = '#chat') {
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

test('Stage 4 (1/5): Warstwowe nakładki (onboarding -> qr_camera) cofają się kolejno bez utraty widoku bazowego', () => {
  const env = createMemoryHistoryEnv('#learning');
  const { coordinator } = env;
  coordinator.initFromLocation({ fallbackTab: 'learning' });

  coordinator.syncModuleRoute('learning', {
    subRoute: buildLearningSubRoute({
      subSection: 'fiszki',
      planSubTab: 'generator',
      activePlanId: null,
      hasUnsavedPlan: false,
      flashcardTab: 'hierarchy',
      currentNavCategoryId: 'cat_fiz',
      currentNavTopicName: null,
      activeStudyDeckId: null,
      hasEphemeralStudy: false,
      quizSubTab: 'hierarchy',
      currentQuizCategory: null,
      currentQuizTopic: null,
      activePlayingQuizId: null,
      hasEphemeralQuiz: false,
      postepySubTab: 'postepy'
    })
  });

  // Otwórz modal onboardingu, a na nim skaner aparatu QR
  coordinator.openOverlay('onboarding');
  assert.equal(coordinator.getCurrentSnapshot().overlay, 'onboarding');
  assert.equal(coordinator.getCurrentSnapshot().subRoute, 'fiszki/cat/cat_fiz');

  coordinator.openOverlay('qr_camera');
  assert.equal(coordinator.getCurrentSnapshot().overlay, 'qr_camera');
  assert.equal(coordinator.getCurrentSnapshot().subRoute, 'fiszki/cat/cat_fiz');

  // Pierwsze Wstecz zamyka wyłącznie qr_camera, Onboarding pozostaje otwarty
  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().overlay, 'onboarding');
  assert.equal(coordinator.getCurrentSnapshot().subRoute, 'fiszki/cat/cat_fiz');

  // Drugie Wstecz zamyka onboarding, zachowując kategorię fiszek pod spodem
  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().overlay, null);
  assert.equal(coordinator.getCurrentSnapshot().tab, 'learning');
  assert.equal(coordinator.getCurrentSnapshot().subRoute, 'fiszki/cat/cat_fiz');
});

test('Stage 4 (2/5): Zamknięcie nakładki w UI przez closeOverlay nie zostawia duplikatu wpisu w stosie historii', () => {
  const env = createMemoryHistoryEnv('#chat');
  const { coordinator } = env;
  coordinator.initFromLocation({ fallbackTab: 'chat' });

  coordinator.pushView({ tab: 'help' });
  coordinator.pushView({ tab: 'chat', conversationId: 'conv_42' });
  const beforeOverlayIdx = env.getIndex();

  coordinator.openOverlay('chat_share');
  assert.equal(env.getIndex(), beforeOverlayIdx + 1);
  assert.equal(coordinator.getCurrentSnapshot().overlay, 'chat_share');

  // Użytkownik zamyka modal w UI (X / anuluj)
  const usedBack = coordinator.closeOverlay('chat_share');
  assert.equal(usedBack, true);
  assert.equal(env.getIndex(), beforeOverlayIdx);
  assert.equal(coordinator.getCurrentSnapshot().overlay, null);
  assert.equal(coordinator.getCurrentSnapshot().conversationId, 'conv_42');

  // Kolejne naciśnięcie Wstecz cofa bezpośrednio do Help (nie otwiera zamkniętego modala ponownie)
  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'help');
});

test('Stage 4 (3/5): Przejście z modala kreatora do nowo utworzonego quizu zastępuje nakładkę docelową trasą bez wyścigu', () => {
  const env = createMemoryHistoryEnv('#learning');
  const { coordinator } = env;
  coordinator.initFromLocation({ fallbackTab: 'learning' });

  const baseLength = env.getLength();
  coordinator.openOverlay('learning_quiz_config');
  assert.equal(coordinator.getCurrentSnapshot().overlay, 'learning_quiz_config');

  // Po kliknięciu "Stwórz quiz": czyścimy overlay i zastępujemy wpis trasą odtwarzacza quizu
  coordinator.replaceView({ overlay: null });
  coordinator.syncModuleRoute(
    'learning',
    {
      subRoute: 'quizy/play/quiz_nowy',
      nestedState: { subSection: 'quizy' }
    },
    'replace'
  );

  assert.equal(env.getLength(), baseLength + 1);
  assert.equal(coordinator.getCurrentSnapshot().overlay, null);
  assert.equal(coordinator.getCurrentSnapshot().subRoute, 'quizy/play/quiz_nowy');

  // Back z aktywnego quizu wraca bezpośrednio do Nauki (pomija zamknięty formularz kreatora)
  coordinator.navigateBackOrFallback(() => {});
  const parsed = parseLearningSubRoute(coordinator.getCurrentSnapshot().subRoute, coordinator.getCurrentSnapshot().nestedState);
  assert.equal(coordinator.getCurrentSnapshot().tab, 'learning');
  assert.equal(parsed.subSection, 'nauka');
  assert.equal(coordinator.getCurrentSnapshot().overlay, null);
});

test('Stage 4 (4/5): Filtry i wyszukiwarki w Help oraz Support są zachowywane po Wstecz bez tworzenia wpisu za każdy znak', () => {
  const env = createMemoryHistoryEnv('#help');
  const { coordinator } = env;
  coordinator.initFromLocation({ fallbackTab: 'help' });

  const helpInitialLen = env.getLength();

  // Wpisanie frazy wyszukiwania aktualizuje bieżący wpis przez 'replace' (zero nowych wpisów w stosie)
  coordinator.syncModuleRoute(
    'help',
    {
      subRoute: buildHelpSubRoute({
        helpTab: 'new',
        activeGuideId: null,
        selectedCategoryGroup: 'all',
        selectedCategory: 'wszystko',
        selectedProfileAreaId: null
      }),
      nestedState: {
        helpTab: 'new',
        selectedCategoryGroup: 'all',
        selectedCategory: 'wszystko',
        categorySearch: 'mat'
      }
    },
    'replace'
  );
  assert.equal(env.getLength(), helpInitialLen);

  // Przejście do kategorii tworzy 1 wpis historii
  coordinator.syncModuleRoute(
    'help',
    {
      subRoute: buildHelpSubRoute({
        helpTab: 'new',
        activeGuideId: null,
        selectedCategoryGroup: 'edukacja',
        selectedCategory: 'matematyka',
        selectedProfileAreaId: null
      }),
      nestedState: {
        helpTab: 'new',
        selectedCategoryGroup: 'edukacja',
        selectedCategory: 'matematyka'
      }
    },
    'push'
  );

  // Powrót przywraca poprzedni filtr wyszukiwarki kategorii
  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().nestedState?.categorySearch, 'mat');

  // Przejście do Wsparcia Technicznego -> rozwinięta Biblioteka z filtrem kategorii i wyszukiwaniem
  coordinator.pushView({ tab: 'support' });
  const supportLibSub = buildSupportSubRoute({
    supportTab: 'diagnose',
    diagnosisId: null,
    selectedLibraryTopicId: null,
    expandedDiscoverySection: 'library'
  });
  coordinator.syncModuleRoute('support', {
    subRoute: supportLibSub,
    nestedState: {
      supportTab: 'diagnose',
      expandedDiscoverySection: 'library'
    }
  });
  const lenBeforeFilter = env.getLength();

  // Zmiana filtra kategorii i zapytania używa 'replace' -> długość historii nie rośnie
  coordinator.syncModuleRoute(
    'support',
    {
      subRoute: supportLibSub,
      nestedState: {
        supportTab: 'diagnose',
        expandedDiscoverySection: 'library',
        libraryCategoryFilter: 'network',
        librarySearchQuery: 'dns'
      }
    },
    'replace'
  );
  assert.equal(env.getLength(), lenBeforeFilter);

  // Wejście w szczegóły błędu -> 'push', a następnie Back przywraca filtr biblioteki
  coordinator.syncModuleRoute('support', {
    subRoute: buildSupportSubRoute({
      supportTab: 'diagnose',
      diagnosisId: null,
      selectedLibraryTopicId: 'err_dns',
      expandedDiscoverySection: 'library'
    })
  });
  coordinator.navigateBackOrFallback(() => {});

  const backSupportSnap = coordinator.getCurrentSnapshot();
  const parsedSupport = parseSupportSubRoute(backSupportSnap.subRoute);
  assert.equal(parsedSupport.expandedDiscoverySection, 'library');
  assert.equal(parsedSupport.selectedLibraryTopicId, null);
  assert.equal(backSupportSnap.nestedState?.libraryCategoryFilter, 'network');
  assert.equal(backSupportSnap.nestedState?.librarySearchQuery, 'dns');

  // Weryfikacja braku regresji dla parseHelpSubRoute z categorySearch w nestedState
  const parsedHelp = parseHelpSubRoute(null, { categorySearch: 'fizyka' });
  assert.equal(parsedHelp.helpTab, 'new');
});

test('Stage 4 (5/5): Kontrakty integracji nakładek useOverlayHistorySync w modułach UI', () => {
  const onboardingSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/profile/OnboardingModal.tsx'),
    'utf8'
  );
  const chatSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/chat/ChatView.tsx'), 'utf8');
  const tutorSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/tutor/TutorView.tsx'), 'utf8');
  const learningSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/learning/LearningView.tsx'),
    'utf8'
  );
  const profileSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/profile/ProfileView.tsx'),
    'utf8'
  );
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');

  assert.ok(appSrc.includes("snapshot.overlay === 'onboarding' || snapshot.overlay === 'qr_camera'"));
  assert.ok(onboardingSrc.includes("useOverlayHistorySync('qr_camera'"));
  assert.ok(chatSrc.includes("useOverlayHistorySync('chat_image_preview'"));
  assert.ok(chatSrc.includes("useOverlayHistorySync('chat_share'"));
  assert.ok(tutorSrc.includes("useOverlayHistorySync('tutor_setup'"));
  assert.ok(tutorSrc.includes("useOverlayHistorySync('tutor_settings_modal'"));
  assert.ok(learningSrc.includes("useOverlayHistorySync('learning_help'"));
  assert.ok(learningSrc.includes("useOverlayHistorySync('send_email'"));
  assert.ok(learningSrc.includes("useOverlayHistorySync('learning_start_modal'"));
  assert.ok(learningSrc.includes("useOverlayHistorySync('learning_flashcard_config'"));
  assert.ok(learningSrc.includes("useOverlayHistorySync('learning_quiz_config'"));
  assert.ok(profileSrc.includes("useOverlayHistorySync('profile_avatar_crop'"));
});
