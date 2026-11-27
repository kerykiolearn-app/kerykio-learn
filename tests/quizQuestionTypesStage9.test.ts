import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateQuizQuestionStructure } from '../src/services/contentVerification.ts';
import { ecosystemService, getQuizScoreStats } from '../src/services/ecosystemService.ts';
import { aiService } from '../src/services/aiService.ts';

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

describe('STAGE 9 — Multiple-Select & Open-Ended Semantic Quiz Support', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('9.1 Validates multiple_choice and open question structures', () => {
    const validMulti = validateQuizQuestionStructure(
      {
        type: 'multiple_choice',
        question: 'Które z poniższych liczb są liczbami pierwszymi?',
        options: ['2', '4', '5', '9'],
        multipleCorrectIndices: [0, 2]
      },
      'multiple_choice'
    );
    assert.equal(validMulti.valid, true);

    const invalidMulti = validateQuizQuestionStructure(
      {
        type: 'multiple_choice',
        question: 'Które z poniższych są liczbami pierwszymi?',
        options: ['2', '4'],
        multipleCorrectIndices: []
      },
      'multiple_choice'
    );
    assert.equal(invalidMulti.valid, false);

    const validOpen = validateQuizQuestionStructure(
      {
        type: 'open',
        question: 'Wyjaśnij krótko rolę mitochondrium w komórce eukariotycznej.',
        options: [],
        acceptedAnswers: ['Produkcja energii w postaci ATP poprzez oddychanie komórkowe']
      },
      'open'
    );
    assert.equal(validOpen.valid, true);
  });

  it('9.2 ecosystemService grades multiple_choice sets and open answers accurately', () => {
    const quiz = ecosystemService.createQuiz({
      title: 'Test Stage 9',
      subject: 'Biologia',
      topic: 'Komórka',
      questions: [
        {
          id: 'q-multi',
          type: 'multiple_choice',
          question: 'Zaznacz organelle półautonomiczne.',
          options: ['Mitochondrium', 'Rybosom', 'Chloroplast', 'Wodniczka'],
          correctIndex: 0,
          multipleCorrectIndices: [0, 2],
          explanation: 'Mitochondria i chloroplasty mają własne DNA.',
          points: 2
        },
        {
          id: 'q-open',
          type: 'open',
          question: 'Jaki cukier powstaje w fotosyntezie?',
          options: [],
          correctIndex: 0,
          acceptedAnswers: ['Glukoza'],
          explanation: 'Podstawowym produktem fotosyntezy jest glukoza.',
          points: 1
        }
      ]
    });

    // Wrong partial selection
    const partialRes = ecosystemService.submitMultipleChoiceAnswer(quiz.id, 0, [0]);
    assert.equal(partialRes.isCorrect, false);

    // Exact match in reverse order
    const exactRes = ecosystemService.submitMultipleChoiceAnswer(quiz.id, 0, [2, 0]);
    assert.equal(exactRes.isCorrect, true);

    // Open answer semantic persistence
    const openRes = ecosystemService.submitOpenAnswer(quiz.id, 1, 'glukoza (cukier prosty)', true, 'Poprawnie.');
    assert.equal(openRes.isCorrect, true);

    const updated = ecosystemService.getQuiz(quiz.id)!;
    const stats = getQuizScoreStats(updated);
    assert.equal(stats.answeredCount, 2);
    assert.equal(stats.correctCount, 2);
    assert.equal(stats.earnedPoints, 3);

    // Reset clears both
    ecosystemService.resetQuestionAnswer(quiz.id, 0);
    ecosystemService.resetQuestionAnswer(quiz.id, 1);
    const resetQuiz = ecosystemService.getQuiz(quiz.id)!;
    assert.equal(resetQuiz.questions[0].userMultipleAnswers, undefined);
    assert.equal(resetQuiz.questions[1].userOpenAnswer, undefined);
  });

  it('9.3 aiService.evaluateOpenQuizAnswer sends payload and propagates errors', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          isCorrect: true,
          scoreRatio: 1,
          feedback: 'Odpowiedź poprawna znaczeniowo.'
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const ok = await aiService.evaluateOpenQuizAnswer({
      question: 'Co to jest osmoza?',
      acceptedAnswers: ['Dyfuzja wody przez błonę półprzepuszczalną'],
      userAnswer: 'Przenikanie rozpuszczalnika przez błonę półprzepuszczalną'
    });
    assert.equal(ok.isCorrect, true);
    assert.match(ok.feedback, /poprawna/i);

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'Timeout serwera' }), {
        status: 504,
        headers: { 'Content-Type': 'application/json' }
      })) as typeof fetch;

    await assert.rejects(
      () =>
        aiService.evaluateOpenQuizAnswer({
          question: 'Co to jest osmoza?',
          acceptedAnswers: ['Dyfuzja wody'],
          userAnswer: 'Dyfuzja'
        }),
      /Timeout serwera/
    );
  });

  it('9.4 UI and backend expose multiple_choice and open question types', () => {
    const configSrc = readSource('src/components/quiz/QuizConfigModal.tsx');
    const playerSrc = readSource('src/components/quiz/InteractiveQuizPlayer.tsx');
    const pluginSrc = readSource('viteKerykioPlugin.ts');

    assert.match(configSrc, /id: 'multiple_choice', label: 'Wielokrotny wybór'/);
    assert.match(configSrc, /id: 'open', label: 'Pytania otwarte'/);
    assert.match(playerSrc, /handleToggleMultipleOption/);
    assert.match(playerSrc, /handleSubmitOpenAnswer/);
    assert.match(pluginSrc, /\/api\/contextual\/evaluate-open-answer/);
  });
});
