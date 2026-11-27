import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  validateQuizQuestionStructure,
  filterValidQuizQuestions,
  validateFlashcardStructure,
  filterValidFlashcards
} from '../src/services/contentVerification.ts';

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

describe('STAGE 7 — Independent Factual Verification & Answer-Key Validation', () => {
  it('7.1 Rejects quiz questions with duplicate/near-duplicate options or placeholder text', () => {
    const dupRes = validateQuizQuestionStructure({
      question: 'Jakie miasto jest stolicą Polski?',
      options: ['Warszawa', 'Kraków', 'warszawa!', 'Gdańsk'],
      correctIndex: 0
    });
    assert.equal(dupRes.valid, false);
    assert.match(dupRes.reason || '', /zduplikowane/i);

    const placeholderRes = validateQuizQuestionStructure({
      question: 'Co oznacza skrót CPU?',
      options: ['Central Processing Unit', 'Opcja B', 'Graphics Unit', 'Memory Unit'],
      correctIndex: 0
    });
    assert.equal(placeholderRes.valid, false);
    assert.match(placeholderRes.reason || '', /zastępczą/i);
  });

  it('7.2 Rejects out-of-range correctIndex, invalid true_false arity, and duplicate batch questions', () => {
    const badIdx = validateQuizQuestionStructure({
      question: 'Ile wynosi 2 + 2 * 2?',
      options: ['4', '6', '8', '10'],
      correctIndex: 5
    });
    assert.equal(badIdx.valid, false);

    const badTf = validateQuizQuestionStructure(
      {
        question: 'Czy woda wrze w 100°C pod ciśnieniem 1 atm?',
        options: ['Prawda', 'Fałsz', 'Nie wiadomo'],
        correctIndex: 0
      },
      'true_false'
    );
    assert.equal(badTf.valid, false);

    const batch = filterValidQuizQuestions([
      {
        question: 'Jak nazywa się najbliższa Ziemi gwiazda?',
        options: ['Słońce', 'Syriusz', 'Betelgeza', 'Proxima Centauri'],
        correctIndex: 0
      },
      {
        question: 'Jak nazywa sie najblizsza Ziemi gwiazda?!',
        options: ['Słońce', 'Syriusz', 'Wega', 'Polaris'],
        correctIndex: 0
      }
    ]);
    assert.equal(batch.valid.length, 1);
    assert.equal(batch.issues.length, 1);
  });

  it('7.3 Validates flashcard structure and rejects identical front/back or duplicate concepts', () => {
    const sameRes = validateFlashcardStructure({
      front: 'Fotosynteza',
      back: 'fotosynteza!'
    });
    assert.equal(sameRes.valid, false);

    const cardsBatch = filterValidFlashcards([
      { front: 'Mitoza', back: 'Podział jądra komórkowego z zachowaniem liczby chromosomów.' },
      { front: 'mitoza', back: 'Inny opis tego samego pojęcia' },
      { front: 'Mejoza', back: 'Podział redukcyjny prowadzący do powstania gamet.' }
    ]);
    assert.equal(cardsBatch.valid.length, 2);
    assert.equal(cardsBatch.issues.length, 1);
  });

  it('7.4 Backend plugin performs independent AI verification pass, targeted regeneration & honest reporting', () => {
    const pluginSrc = readSource('viteKerykioPlugin.ts');

    assert.match(pluginSrc, /async function verifyQuizQuestionsIndependently\(/);
    assert.match(pluginSrc, /async function verifyFlashcardsIndependently\(/);
    assert.match(pluginSrc, /confirmedCorrectIndex !== q\.correctIndex/);
    assert.match(pluginSrc, /verdict\.isFactuallyValid === false \|\| verdict\.isAmbiguous === true/);
    assert.match(pluginSrc, /temperature: 0\.1/);
    assert.match(pluginSrc, /if \(missingCount > 0 && rejectedCount > 0\)/);
    assert.match(pluginSrc, /method: allVerifierSucceeded \? 'deterministic\+ai_independent_pass' : 'deterministic_only'/);
  });

  it('7.5 aiService preserves backend verification metadata for quizzes and flashcards', () => {
    const aiSrc = readSource('src/services/aiService.ts');
    assert.match(aiSrc, /\(questionsResult as any\)\.verification = data\.verification;/);
    assert.match(aiSrc, /\(mappedCards as any\)\.verification = data\.verification;/);
  });
});
