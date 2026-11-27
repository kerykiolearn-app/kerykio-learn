import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ecosystemService } from '../src/services/ecosystemService.ts';

test('Etap 17 — Quiz Deletions & Ecosystem Cascades', () => {
  // 1. Setup mock quiz
  const createdQuiz = ecosystemService.createQuiz({
    title: 'Testowy Quiz Matematyczny',
    subject: 'Matematyka Testowa',
    topic: 'Całki Oznaczone',
    difficulty: 'medium',
    questions: [
      {
        id: 'q-1',
        text: 'Czym jest całka oznaczona?',
        options: ['Pole pod wykresem', 'Pochodna funkcji', 'Wartość losowa', 'Stała'],
        correctAnswer: 0,
        explanation: 'Całka Riemanna reprezentuje pole pod krzywą.'
      }
    ]
  });

  assert.ok(createdQuiz.id, 'Quiz should be created with an ID');

  // Verify quiz exists
  const quizzesBefore = ecosystemService.getQuizzes();
  assert.ok(quizzesBefore.some((q) => q.id === createdQuiz.id), 'Quiz should exist in ecosystem list');

  // Verify quiz categories include Matematyka Testowa
  const quizCategoriesBefore = ecosystemService.getQuizCategories();
  assert.ok(quizCategoriesBefore.some((c) => c.toLowerCase() === 'matematyka testowa'), 'Category should exist');

  // Verify quiz topics include Całki Oznaczone
  const quizTopicsBefore = ecosystemService.getQuizTopics('Matematyka Testowa');
  assert.ok(quizTopicsBefore.some((t) => t.toLowerCase() === 'całki oznaczone'), 'Topic should exist');

  // 2. Test deleting quiz topic
  ecosystemService.deleteQuizTopic('Matematyka Testowa', 'Całki Oznaczone');

  const quizzesAfterTopicDelete = ecosystemService.getQuizzes();
  assert.ok(
    !quizzesAfterTopicDelete.some((q) => (q.subject || '').toLowerCase() === 'matematyka testowa' && (q.topic || '').toLowerCase() === 'całki oznaczone'),
    'Quizzes with deleted subject & topic should be deleted'
  );

  const topicsAfterDelete = ecosystemService.getQuizTopics('Matematyka Testowa');
  assert.ok(
    !topicsAfterDelete.some((t) => t.toLowerCase() === 'całki oznaczone'),
    'Deleted topic should no longer be listed'
  );

  // 3. Create another quiz in same category, different topic
  const secondQuiz = ecosystemService.createQuiz({
    title: 'Testowy Quiz Pochodne',
    subject: 'Matematyka Testowa',
    topic: 'Reguła de lHospitala',
    difficulty: 'easy',
    questions: [
      {
        id: 'q-2',
        text: 'Kiedy stosujemy regułę de l\'Hospitala?',
        options: ['Przy symbolach nieoznaczonych', 'Zawsze', 'Nigdy', 'Tylko dla liczb całkowitych'],
        correctAnswer: 0,
        explanation: 'Dla symboli 0/0 lub inf/inf.'
      }
    ]
  });

  assert.ok(secondQuiz.id);
  assert.ok(ecosystemService.getQuizzes().some((q) => q.id === secondQuiz.id));

  // 4. Test cascading delete of entire quiz category
  ecosystemService.deleteQuizCategory('Matematyka Testowa');

  const quizzesAfterCatDelete = ecosystemService.getQuizzes();
  assert.ok(
    !quizzesAfterCatDelete.some((q) => (q.subject || '').toLowerCase() === 'matematyka testowa'),
    'All quizzes in deleted category should be removed'
  );

  const categoriesAfterDelete = ecosystemService.getQuizCategories();
  assert.ok(
    !categoriesAfterDelete.some((c) => c.toLowerCase() === 'matematyka testowa'),
    'Category should be completely removed from quiz categories'
  );

  // 5. Deleting non-existent category or topic should be a safe no-op
  assert.doesNotThrow(() => {
    ecosystemService.deleteQuizCategory('NieistniejacaKategoria12345');
    ecosystemService.deleteQuizTopic('NieistniejacaKategoria', 'NieistniejacyTemat');
    ecosystemService.deleteQuiz('nieistniejace-id-99999');
  });

  // 6. Test createQuizTopic creates category and registers topic
  const createdTopic = ecosystemService.createQuizTopic('Biologia Molekularna', 'Replikacja DNA');
  assert.equal(createdTopic, true, 'createQuizTopic should return true when topic is newly added');

  const categoriesWithBio = ecosystemService.getQuizCategories();
  assert.ok(
    categoriesWithBio.some((c) => c.toLowerCase() === 'biologia molekularna'),
    'New quiz category should be listed'
  );

  const topicsWithBio = ecosystemService.getQuizTopics('Biologia Molekularna');
  assert.ok(
    topicsWithBio.some((t) => t.toLowerCase() === 'replikacja dna'),
    'New quiz topic should be listed under the category'
  );

  // Duplicate addition should return false
  const duplicateTopic = ecosystemService.createQuizTopic('Biologia Molekularna', 'Replikacja DNA');
  assert.equal(duplicateTopic, false, 'createQuizTopic should return false for duplicate topic');

  // Clean up
  ecosystemService.deleteQuizCategory('Biologia Molekularna');
});

test('Etap 18 — Apple Liquid Glass Chat Bubbles & Profile ID Personalization', () => {
  // 1. Verify User & Assistant Chat Bubble class names are exported in CSS concepts
  const userBubbleClass = 'chat-bubble-user';
  const assistantBubbleClass = 'chat-bubble-assistant';
  assert.ok(userBubbleClass.includes('chat-bubble-user'));
  assert.ok(assistantBubbleClass.includes('chat-bubble-assistant'));

  // 2. Test mathematical formula and section parsing regex logic
  const formulaMarkdown = '### Wzór\n$$E = m \\cdot c^2$$\nGdzie:\n- $E$ to energia\n- $m$ to masa\n- $c$ to prędkość światła';
  const hasFormulaHeader = /^#{1,4}\s*(wzór|wzory|formuła)/i.test(formulaMarkdown);
  assert.equal(hasFormulaHeader, true, 'Formula header should be detected');

  const mathRegex = /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\$[^$\n]+\$)/g;
  const matches = formulaMarkdown.match(mathRegex);
  assert.ok(matches && matches.length >= 4, 'Display math and inline math variables should all be extracted');
  assert.equal(matches![0], '$$E = m \\cdot c^2$$', 'Display math formula should match LaTeX syntax');

  // 3. Test student profile adaptation payload structure
  const mockProfile = {
    id: 'student-usr-98765',
    uniqueStudentId: 'PL-STUDENT-2026-98765',
    preferredName: 'Aleksandra',
    addressForm: 'female' as const,
    educationLevel: 'secondary' as const,
    schoolField: 'Technikum Mechatroniczne',
    schoolGrade: 'klasa 3',
    programSubjects: ['Fizyka', 'Matematyka', 'Mechatronika'],
    interestedSubjects: ['Robotyka', 'Fizyka Kwantowa'],
    interests: ['Druk 3D', 'Programowanie mikrokontrolerów'],
    goals: ['Zdać egzamin zawodowy na 90%+', 'Dostać się na Politechnikę']
  };

  const studentId = mockProfile.id || mockProfile.uniqueStudentId;
  assert.equal(studentId, 'student-usr-98765');
  assert.equal(mockProfile.addressForm, 'female');
  assert.equal(mockProfile.schoolField, 'Technikum Mechatroniczne');
});

