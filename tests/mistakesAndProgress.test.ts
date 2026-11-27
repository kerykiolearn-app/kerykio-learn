import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryService } from '../src/services/memoryService.ts';
import { progressService } from '../src/services/progressService.ts';
import type { QuizItem, TrackedFlashcardItem } from '../src/types/index.ts';

test('Rejestr błędów - kategoryzacja źródeł, auto-opanowywanie i kolejka powtórek', async (t) => {
  // Wyczyść przed testami
  memoryService.reset();

  await t.test('1. recordMistake zapisuje źródło (chat, quiz, tutor, flashcards, manual)', () => {
    const mChat = memoryService.recordMistake(
      'Matematyka',
      'Wzory skróconego mnożenia',
      'Błędny znak w (a-b)^2',
      '(a-b)^2 = a^2 - 2ab + b^2',
      'chat'
    );
    assert.equal(mChat.source, 'chat');
    assert.equal(mChat.resolved, false);
    assert.equal(mChat.frequency, 1);

    const mQuiz = memoryService.recordMistake(
      'Fizyka',
      'Druga zasada dynamiki',
      'Błąd w pytaniu o zależność siły i przyspieszenia',
      'F = m * a',
      'quiz'
    );
    assert.equal(mQuiz.source, 'quiz');
    assert.equal(mQuiz.resolved, false);

    const mTutor = memoryService.recordMistake(
      'Chemia',
      'Stopnie utlenienia',
      'Zły stopień utlenienia tlenu w nadtlenkach',
      'W nadtlenkach tlen ma stopień -I',
      'tutor'
    );
    assert.equal(mTutor.source, 'tutor');

    const mFlash = memoryService.recordMistake(
      'Biologia',
      'Fotosynteza',
      'Mylenie fazy jasnej z ciemną',
      'Faza jasna zachodzi w tylakoidach',
      'flashcards'
    );
    assert.equal(mFlash.source, 'flashcards');

    const all = memoryService.getMistakes();
    assert.equal(all.length, 4);
  });

  await t.test('2. autoResolveMatchingMistake automatycznie opanowuje pasujący błąd na podstawie słów kluczowych', () => {
    // Sprawdź czy błąd z matematyki o wzorach skróconego mnożenia jest nierozwiązany
    const before = memoryService.getMistakes().find((m) => m.topic.includes('Wzory skróconego mnożenia'));
    assert.ok(before);
    assert.equal(before.resolved, false);

    // Wywołaj autoResolve gdy uczeń poprawnie rozwiązał to w czacie/quizie
    const resolved = memoryService.autoResolveMatchingMistake(
      'Matematyka',
      'Wyjaśniłem poprawnie wzory skróconego mnożenia (a-b)^2 = a^2 - 2ab + b^2',
      'Poprawna odpowiedź w czacie'
    );

    assert.ok(resolved);
    assert.equal(resolved.id, before.id);
    assert.equal(resolved.resolved, true);
    assert.ok(resolved.resolvedAt);
    assert.equal(resolved.resolvedReason, 'Poprawna odpowiedź w czacie');

    // Upewnij się, że w bazie jest oznaczony jako opanowany
    const updated = memoryService.getMistakes().find((m) => m.id === before.id);
    assert.ok(updated);
    assert.equal(updated.resolved, true);
  });

  await t.test('3. setMistakeInReviewQueue oraz reopenMistake i deleteMistake', () => {
    const mistakes = memoryService.getMistakes();
    const phys = mistakes.find((m) => m.subject === 'Fizyka');
    assert.ok(phys);

    // Dodaj do kolejki powtórek
    memoryService.setMistakeInReviewQueue(phys.id, true);
    let check = memoryService.getMistakes().find((m) => m.id === phys.id);
    assert.equal(check?.reviewedInReviewQueue, true);

    // Opanuj błąd
    memoryService.resolveMistake(phys.id, 'Opanowane w teście');
    check = memoryService.getMistakes().find((m) => m.id === phys.id);
    assert.equal(check?.resolved, true);

    // Przywróć do nauki
    memoryService.reopenMistake(phys.id);
    check = memoryService.getMistakes().find((m) => m.id === phys.id);
    assert.equal(check?.resolved, false);
    assert.equal(check?.resolvedAt, undefined);

    // Usuń błąd
    memoryService.deleteMistake(phys.id);
    const afterDel = memoryService.getMistakes().find((m) => m.id === phys.id);
    assert.equal(afterDel, undefined);
  });

  await t.test('4. Integracja progressService: quiz i fiszki automatycznie rejestrują i opanowują błędy', () => {
    const mockQuiz: QuizItem = {
      id: 'quiz-test-1',
      title: 'Quiz z dynamiki Newtona',
      subject: 'Fizyka',
      topic: 'Zasady dynamiki Newtona',
      score: 50,
      status: 'completed',
      source: 'quiz',
      questions: [
        {
          id: 'q1',
          question: 'Jaka jest jednostka siły w układzie SI?',
          options: ['Niuton', 'Dżul', 'Wat', 'Paskal'],
          correctAnswer: 0,
          userAnswer: 1,
          isCorrect: false,
          explanation: 'Jednostką siły w układzie SI jest Niuton (N).'
        },
        {
          id: 'q2',
          question: 'Wzór na przyspieszenie a = F/m',
          options: ['a = F / m', 'a = m / F', 'a = F * m', 'a = F + m'],
          correctAnswer: 0,
          userAnswer: 0,
          isCorrect: true,
          explanation: 'a = F/m zgodnie z II zasadą dynamiki.'
        }
      ]
    };

    progressService.handleQuizCompleted(mockQuiz);

    // Pytanie q1 było błędne -> błąd zarejestrowany z source='quiz'
    const newMistake = memoryService.getMistakes().find((m) => m.mistakeDescription.includes('Jaka jest jednostka siły w układzie SI?'));
    assert.ok(newMistake);
    assert.equal(newMistake.source, 'quiz');
    assert.equal(newMistake.resolved, false);

    // Teraz użytkownik ponownie rozwiązuje quiz i odpowiada poprawnie na to samo pytanie!
    const retakeQuiz: QuizItem = {
      ...mockQuiz,
      id: 'quiz-test-2',
      score: 100,
      questions: [
        {
          ...mockQuiz.questions[0],
          userAnswer: 0,
          isCorrect: true
        }
      ]
    };

    progressService.handleQuizCompleted(retakeQuiz);

    // Powinno automatycznie opanować błąd
    const autoResolvedMistake = memoryService.getMistakes().find((m) => m.id === newMistake.id);
    assert.ok(autoResolvedMistake);
    assert.equal(autoResolvedMistake.resolved, true);
    assert.ok(autoResolvedMistake.resolvedReason?.includes('Prawidłowa odpowiedź w quizie'));
  });

  await t.test('5. Integracja fiszek: handleFlashcardReviewed rejestruje trudność i opanowuje po zaliczeniu', () => {
    const card: TrackedFlashcardItem = {
      id: 'card-1',
      front: 'Mitochondrium',
      back: 'Centrum energetyczne komórki',
      categoryId: 'Biologia',
      topic: 'Budowa komórki',
      status: 'learning',
      wrongCount: 1,
      correctCount: 0
    };

    // Niezaliczona fiszka -> zapis błędu
    progressService.handleFlashcardReviewed(card, false);
    const mBio = memoryService.getMistakes().find((m) => m.mistakeDescription.includes('Mitochondrium'));
    assert.ok(mBio);
    assert.equal(mBio.source, 'flashcards');
    assert.equal(mBio.resolved, false);

    // Następnie uczeń opanowuje fiszkę
    progressService.handleFlashcardReviewed(card, true);
    const mBioUpdated = memoryService.getMistakes().find((m) => m.id === mBio.id);
    assert.ok(mBioUpdated);
    assert.equal(mBioUpdated.resolved, true);
    assert.ok(mBioUpdated.resolvedReason?.includes('Opanowano pojęcie w fiszkach'));
  });

  await t.test('6. formatLearningDuration: bez kropki, format h/min/s, brak sekund przy dniach', async () => {
    const { formatLearningDuration } = await import('../src/utils/learningFormatters.ts');

    // 0 sekund
    assert.equal(formatLearningDuration(0, 0), '0 s');

    // Sekundy (np. 45 s)
    assert.equal(formatLearningDuration(0, 45), '45 s');

    // Minuty i sekundy bez kropki (np. 2 min 15 s)
    assert.equal(formatLearningDuration(2, 135), '2 min 15 s');

    // Dokładnie 1 godzina lub więcej (np. 1 h 12 min 30 s)
    assert.equal(formatLearningDuration(72, 4350), '1 h 12 min 30 s');

    // Dni: sekundy całkowicie znikają!
    const oneDayFourHours = 86400 + 4 * 3600 + 15 * 60 + 45; // 1 dzień, 4 h, 15 min, 45 s
    assert.equal(formatLearningDuration(0, oneDayFourHours), '1 dzień 4 h 15 min');

    const twoDaysThreeHours = 2 * 86400 + 3 * 3600; // 2 dni, 3 h
    assert.equal(formatLearningDuration(0, twoDaysThreeHours), '2 dni 3 h');

    // Sprawdź brak jakiejkolwiek kropki w zwracanym tekście
    assert.ok(!formatLearningDuration(72, 4350).includes('.'));
    assert.ok(!formatLearningDuration(2, 135).includes('.'));
    assert.ok(!formatLearningDuration(0, oneDayFourHours).includes('.'));
  });

  await t.test('7. cleanTopicTitle: czyszczenie zakresu materiału i zabezpieczenie przed przepełnieniem', async () => {
    const { cleanTopicTitle } = await import('../src/utils/learningFormatters.ts');

    const longTopicWithScope =
      'Budowa i funkcje komórek roślinnych i zwierzęcych (Zakres: • Definicje i pojęcia kluczowe dotyczące budowy komórek roślinnych i zwierzęcych, w tym różnice i podobieństwa między nimi. • Wzory i struktury komórkowe, takie jak błona komórkowa, jądro, mitochondria, chloroplasty oraz ich funkcje w procesach życiowych. • Zadania modelowe dotyczące analizy i porównania komórek roślinnych i zwierzęcych, a także typowe pułapki w rozumieniu ich funkcji. • Zastosowanie praktyczne wiedzy o komórkach w kontekście biologii, ekologii oraz biotechnologii, w tym ich rola w organizmach i środowisku.) - Wprowadzenie do budowy komórek';

    const cleaned = cleanTopicTitle(longTopicWithScope, 38);
    // Nie może zawierać słowa "Zakres:" ani punktorów
    assert.ok(!cleaned.includes('Zakres:'));
    assert.ok(!cleaned.includes('Definicje'));
    assert.ok(!cleaned.includes('•'));
    // Długość nie przekracza 38 znaków
    assert.ok(cleaned.length <= 38);
    // Kończy się elipsą jeśli ucięty lub jest czystym zwięzłym tytułem
    assert.ok(cleaned.length > 0);

    // Krótki temat nie jest modyfikowany
    assert.equal(cleanTopicTitle('Genetyka klasyczna'), 'Genetyka klasyczna');
  });
});

