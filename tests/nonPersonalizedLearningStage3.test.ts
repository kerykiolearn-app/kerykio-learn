import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setSessionMode, isNonPersonalizedMode } from '../src/services/modeIsolation.ts';
import { ecosystemService } from '../src/services/ecosystemService.ts';
import { learningPlanService } from '../src/services/learningPlanService.ts';
import { goalService } from '../src/services/goalService.ts';
import { activityService } from '../src/services/activityService.ts';

test('Stage 3: Learning Module Restrictions & Ephemeral Quiz/Flashcards Flow', async (t) => {
  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
  const learningSrc = fs.readFileSync(path.join(root, 'src', 'components', 'learning', 'LearningView.tsx'), 'utf8');
  const quizModalSrc = fs.readFileSync(path.join(root, 'src', 'components', 'quiz', 'QuizConfigModal.tsx'), 'utf8');
  const quizPlayerSrc = fs.readFileSync(path.join(root, 'src', 'components', 'quiz', 'InteractiveQuizPlayer.tsx'), 'utf8');
  const fcModalSrc = fs.readFileSync(path.join(root, 'src', 'components', 'flashcards', 'FlashcardConfigModal.tsx'), 'utf8');
  const fcPlayerSrc = fs.readFileSync(path.join(root, 'src', 'components', 'flashcards', 'InteractiveFlashcardPlayer.tsx'), 'utf8');

  await t.test('1. App.tsx wires isPersonalized={isPersonalizedSession} to LearningView & LearningView computes isLockedByMode', () => {
    const idx = appSrc.indexOf('<LearningView');
    assert.ok(idx !== -1, 'App.tsx must render LearningView');
    const snippet = appSrc.slice(idx, idx + 400);
    assert.ok(snippet.includes('isPersonalized={isPersonalizedSession}'), 'App.tsx must pass isPersonalizedSession to LearningView');

    assert.ok(
      learningSrc.includes('isPersonalized === false || !isProfilePersonalized(profile) || isNonPersonalizedMode()'),
      'LearningView must compute isLockedByMode centrally'
    );
  });

  await t.test('2. Nauka: Kreator planu remains transient in RAM, Aktywne/Zakończone subtabs lock with PersonalizationLockCard and suppress badges', () => {
    assert.ok(
      learningSrc.includes("badge: !isLockedByMode && activePlans.length > 0 ? activePlans.length : undefined") &&
        learningSrc.includes("badge: !isLockedByMode && completedPlans.length > 0 ? completedPlans.length : undefined"),
      'Nauka nav must hide activePlans and completedPlans badge counts when locked'
    );
    assert.ok(
      learningSrc.includes('title="Aktywne plany nauki wymagają personalizacji"') &&
        learningSrc.includes('title="Zakończone plany nauki wymagają personalizacji"'),
      'Nauka active and completed tabs must render PersonalizationLockCard in Non-Personalized Mode'
    );
    assert.ok(
      learningSrc.includes("setActivePlanId(isLockedByMode ? null : saved.id);") &&
        learningSrc.includes('if (!isLockedByMode) {\n        onAddXP(30);\n      }'),
      'Transient generated plan must not assign persistent activePlanId or award XP'
    );
  });

  await t.test('3. Fiszki: saved decks/categories/create actions are locked; only ephemeral Nowy zestaw AI works without persistence', () => {
    assert.ok(
      learningSrc.includes('title="Baza fiszek i postępy wymagają personalizacji"') &&
        learningSrc.includes('<span>Nowy zestaw AI</span>'),
      'Fiszki must lock saved decks/categories while offering ephemeral Nowy zestaw AI'
    );
    assert.ok(
      learningSrc.includes('ephemeral={true}') &&
        learningSrc.includes('initialCards={activeStudyCards}'),
      'Unpersonalized flashcards player must launch in ephemeral initialCards mode without deckId'
    );
    assert.ok(
      learningSrc.includes('setActiveStudyDeckId(isLockedByMode ? null : deck.id);'),
      'LearningView must never set activeStudyDeckId in Non-Personalized Mode'
    );
    assert.ok(
      learningSrc.includes('<span>Dodaj fiszkę</span>') &&
        learningSrc.includes('<span>Nowa kategoria</span>'),
      'Personalized Fiszki management UI must remain preserved for personalized users'
    );
  });

  await t.test('4. Quizy: saved quizzes/categories/tabs are locked; only ephemeral Generuj quiz z AI works without persistence', () => {
    assert.ok(
      learningSrc.includes('title="Biblioteka quizów i wyniki wymagają personalizacji"') &&
        learningSrc.includes('<span>Generuj quiz z AI</span>'),
      'Quizy must lock saved quizzes/tabs while offering ephemeral Generuj quiz z AI'
    );
    assert.ok(
      learningSrc.includes('initialQuiz={ephemeralQuiz}') &&
        learningSrc.includes('quizId={ephemeralQuiz.id}'),
      'Unpersonalized quiz player must play in-RAM ephemeralQuiz without ecosystem persistence'
    );
    assert.ok(
      learningSrc.includes('if (isLockedByMode) {\n            setActivePlayingQuizId(null);\n            setEphemeralQuiz(quiz);'),
      'OnQuizCreated must route Non-Personalized quizzes purely to ephemeralQuiz state'
    );
    assert.ok(
      learningSrc.includes('<span>Aktywne</span>') || learningSrc.includes("label: 'Aktywne'"),
      'Personalized Quizy tabs must remain intact for personalized users'
    );
  });

  await t.test('5. Postępy, Cele i Statystyki lock cleanly with PersonalizationLockCard and zero DOM data leakage', () => {
    assert.ok(
      learningSrc.includes('title="Postępy, błędy i powtórki wymagają personalizacji"'),
      'Postępy must render PersonalizationLockCard when locked'
    );
    assert.ok(
      learningSrc.includes('title="Cele edukacyjne wymagają personalizacji"'),
      'Cele must render PersonalizationLockCard directly without leaking blurred goals DOM'
    );
    assert.ok(
      learningSrc.includes('title="Statystyki i analityka nauki wymagają personalizacji"'),
      'Statystyki must render PersonalizationLockCard directly without mounting StatisticsDashboard'
    );
    assert.ok(
      !learningSrc.includes("!profile?.isPersonalized ? 'filter blur-[5px]"),
      'Legacy weak blur overlays hiding leaked underlying Cele/StatisticsDashboard DOM must be removed'
    );
  });

  await t.test('6. Modals & Players support transient isEphemeralMode / isTransient without touching persistent services', () => {
    assert.ok(
      quizModalSrc.includes('const isEphemeralMode = Boolean(ephemeral || isNonPersonalizedMode());') &&
        quizModalSrc.includes('id: `ephemeral-quiz-'),
      'QuizConfigModal must construct an in-RAM ephemeralQuiz when unpersonalized instead of ecosystemService.createQuiz'
    );
    assert.ok(
      quizPlayerSrc.includes('const isTransient = Boolean(ephemeral || initialQuiz || isNonPersonalizedMode());') &&
        quizPlayerSrc.includes('if (isTransient || !quiz || quiz.status === \'completed\') return;') &&
        quizPlayerSrc.includes('if (isTransient) {\n      const isCorrect = currentQ.correctIndex === idx;'),
      'InteractiveQuizPlayer must keep answers/timer/scoring purely in local React state when transient'
    );
    assert.ok(
      fcModalSrc.includes('const isEphemeralMode = Boolean(ephemeral || isNonPersonalizedMode());') &&
        fcModalSrc.includes('const deckId = `ephemeral-deck-'),
      'FlashcardConfigModal must construct an in-RAM transientDeck when unpersonalized instead of ecosystemService.createDeck'
    );
    assert.ok(
      fcPlayerSrc.includes('const isTransient = Boolean(ephemeral || !deckId || isNonPersonalizedMode());') ||
        fcPlayerSrc.includes('const isTransient = Boolean(ephemeral || isNonPersonalizedMode());'),
      'InteractiveFlashcardPlayer must isolate reviews from ecosystemService/progressService/activityService/studyTimerService when transient'
    );
    assert.ok(
      (fcPlayerSrc.includes('if (!isTransient) {\n        ecosystemService.updateCardReview(cardId, mastered);') ||
        (fcPlayerSrc.includes('if (!isTransient) {\n        ecosystemService.updateCardReview(cardId, true);') &&
          fcPlayerSrc.includes('if (!isTransient) {\n        ecosystemService.updateCardReview(cardId, false);'))),
      'InteractiveFlashcardPlayer must guard card review persistence on !isTransient'
    );
  });

  await t.test('7. Runtime isolation: Non-Personalized learning plans, goals & activities do not leak into Personalized Mode', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() { return store.size; }
    };
    const prevWindow = (globalThis as any).window;
    const prevLocalStorage = (globalThis as any).localStorage;
    (globalThis as any).localStorage = mockStorage;
    (globalThis as any).window = {
      ...(prevWindow || {}),
      localStorage: mockStorage
    };

    try {
      setSessionMode('non_personalized');
      assert.equal(isNonPersonalizedMode(), true);

      const tempPlan = learningPlanService.savePlan({
        subject: 'Fizyka',
        topic: 'Kinematyka (tymczasowy)',
        diagnosticSummary: 'Test tymczasowy',
        estimatedTotalMinutes: 30,
        targetTimeline: 'Za 1 tydzień',
        milestones: [
          {
            stepNumber: 1,
            title: 'Ruch jednostajny',
            description: 'Podstawy ruchu',
            estimatedMinutes: 30
          }
        ],
        recommendations: []
      });
      assert.ok(tempPlan.id.startsWith('plan-'), 'Kreator planu should produce a transient plan object in memory');
      assert.equal(learningPlanService.getPlans().length, 0, 'learningPlanService must return 0 saved plans in Non-Personalized Mode');

      const goalBefore = goalService.getGoals().length;
      const recordedAct = activityService.recordActivity({
        type: 'QUIZ_QUESTION_ANSWERED',
        subject: 'Fizyka',
        topic: 'Kinematyka'
      });
      assert.ok(recordedAct?.id?.startsWith('temp-act-'), 'activityService should only emit non-persisted temp activity metadata');
      assert.equal(activityService.getEvents().length, 0, 'activityService must keep 0 stored activities in Non-Personalized Mode');
      assert.equal(goalService.getGoals().length, goalBefore);
      assert.equal(ecosystemService.getQuizzes().length, 0);

      // Przejście do trybu spersonalizowanego — brak śladów sesji tymczasowej
      setSessionMode('personalized');
      assert.equal(isNonPersonalizedMode(), false);
      assert.equal(activityService.getEvents().length, 0, 'Clean Personalized account must not inherit temporary activity');
      assert.equal(learningPlanService.getPlans().length, 0, 'Clean Personalized account must not inherit temporary plans');
      assert.equal(ecosystemService.getQuizzes().length, 0, 'Clean Personalized account must not inherit temporary quizzes');
      assert.equal(store.size, 0, 'localStorage must contain zero writes from Non-Personalized Stage 3 actions');
    } finally {
      setSessionMode(null);
      if (prevWindow === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = prevWindow;
      if (prevLocalStorage === undefined) delete (globalThis as any).localStorage;
      else (globalThis as any).localStorage = prevLocalStorage;
    }
  });

  await t.test('8. Visited Learning subsections stay remembered in RAM across tab switches in Non-Personalized Mode without sessionStorage writes', () => {
    assert.ok(
      learningSrc.includes('const ephemeralVisitedLearningSections = new Set<string>();') &&
        learningSrc.includes('registerNonPersonalizedResetHandler(() => {\n  ephemeralVisitedLearningSections.clear();\n});') &&
        learningSrc.includes('return new Set(ephemeralVisitedLearningSections);') &&
        learningSrc.includes('ephemeralVisitedLearningSections.add(sec);') &&
        learningSrc.includes('visitedSectionsRef.current.add(initialSubSection);'),
      'LearningView must track visited sections in ephemeral RAM in Non-Personalized Mode so SectionLoadingScreen runs only once per session and never duplicates'
    );
  });
});
