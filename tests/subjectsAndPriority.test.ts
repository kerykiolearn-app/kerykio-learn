import test from 'node:test';
import assert from 'node:assert/strict';
import { subjectService, SUBJECT_CATEGORIES } from '../src/services/subjectService.ts';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';
import type { UserStatistics, LearningGoal, UserMistakeItem } from '../src/types/index.ts';

test('Subject Catalog: categories and items count', () => {
  const categories = subjectService.getCategories();
  assert.equal(categories.length, 8, 'There should be 8 distinct subject categories');

  const allSubjects = subjectService.getAllCatalogSubjects();
  assert.ok(allSubjects.length >= 35, `Catalog should contain at least 35 subjects, found ${allSubjects.length}`);

  // Each category has at least 3 subjects
  categories.forEach((cat) => {
    const subs = subjectService.getSubjectsByCategory(cat.id);
    assert.ok(subs.length >= 3, `Category ${cat.name} should have at least 3 subjects, got ${subs.length}`);
  });
});

test('Subject Selection: supports flexible subjects selection without artificial limits', () => {
  // 1. Empty or missing main subject -> valid (flexible)
  const noMain = subjectService.validateSelection('', ['Fizyka']);
  assert.equal(noMain.valid, true);

  // 2. Exactly 1 main subject, 0 additional -> valid
  const mainOnly = subjectService.validateSelection('Matematyka', []);
  assert.equal(mainOnly.valid, true);

  // 3. Exactly 1 main subject, 1 additional -> valid
  const mainPlusOne = subjectService.validateSelection('Matematyka', ['Fizyka']);
  assert.equal(mainPlusOne.valid, true);

  // 4. Multiple subjects (curriculum + custom) -> valid
  const multiSubjects = subjectService.validateSelection('Matematyka', ['Fizyka', 'Informatyka', 'Chemia', 'Biologia']);
  assert.equal(multiSubjects.valid, true);
});

test('Subject Catalog: custom subject lifecycle', () => {
  const customName = 'Bioinformatyka Stosowana';
  
  // Add custom subject
  const added = subjectService.addCustomSubject(customName);
  assert.equal(added, true, 'Custom subject should be added');

  // Verify it exists in catalog
  const found = subjectService.getSubjectByName(customName);
  assert.ok(found, 'Added custom subject should be retrievable by name');
  assert.equal(found?.isCustom, true);

  // Cannot add duplicate
  const duplicate = subjectService.addCustomSubject(customName);
  assert.equal(duplicate, false, 'Duplicate custom subject should not be added');

  // Remove custom subject
  const removed = subjectService.removeCustomSubject(customName);
  assert.equal(removed, true, 'Custom subject should be removed');
  assert.equal(subjectService.getSubjectByName(customName), undefined);
});

test('Dynamic Learning Priority: deduces priority from context', () => {
  const baseStats: UserStatistics = {
    totalStudyMinutes: 60,
    dailyStudyMinutes: {},
    weeklyStudyMinutes: 60,
    monthlyStudyMinutes: 60,
    streakDays: 1,
    longestStreakDays: 1,
    lastActiveDate: '2026-10-04',
    tutorSessionsCount: 5,
    chatMessagesSent: 15,
    completedExercisesCount: 3,
    flashcardsReviewedCount: 20,
    flashcardsMasteredCount: 15,
    completedQuizzesCount: 4,
    quizzesAverageScore: 85,
    topicAccuracy: {},
    subjectDistribution: {}
  };

  // 1. Deduces from urgent goal
  const urgentGoals: LearningGoal[] = [
    {
      id: 'g-1',
      title: 'Matura rozszerzona z fizyki',
      category: 'Egzamin',
      targetDate: '2026-10-05',
      completed: false,
      createdAt: '2026-10-01'
    }
  ];
  const urgentPriority = PersonalizationEngine.resolveDynamicLearningPriority(
    { mainSubject: 'Fizyka' },
    baseStats,
    urgentGoals
  );
  assert.ok(urgentPriority.includes('Matura rozszerzona z fizyki'), 'Should deduce priority from urgent goal');

  // 2. Deduces from low quiz score (< 65%)
  const lowScoreStats: UserStatistics = {
    ...baseStats,
    completedQuizzesCount: 3,
    quizzesAverageScore: 55
  };
  const lowScorePriority = PersonalizationEngine.resolveDynamicLearningPriority(
    { mainSubject: 'Chemia' },
    lowScoreStats,
    []
  );
  assert.ok(lowScorePriority.includes('Wzmocnienie fundamentów'), 'Should deduce priority from low quiz accuracy');
  assert.ok(lowScorePriority.includes('Chemia'));

  // 3. Fallback with main subject and extensions
  const normalPriority = PersonalizationEngine.resolveDynamicLearningPriority(
    { mainSubject: 'Informatyka', additionalSubjects: ['Matematyka', 'Fizyka'] },
    baseStats,
    []
  );
  assert.ok(normalPriority.includes('Informatyka'));
  assert.ok(normalPriority.includes('Matematyka, Fizyka'));
});
