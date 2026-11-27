import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isExplanationConsistentWithAnswerKey } from '../src/services/contentVerification.ts';
import { aiService } from '../src/services/aiService.ts';

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

describe('STAGE 8 — Independent Explanations Consistent With Verified Answer Key', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('8.1 Detects empty explanations, true_false contradictions, and wrong option-letter claims', () => {
    const emptyRes = isExplanationConsistentWithAnswerKey({
      options: ['A', 'B', 'C', 'D'],
      correctIndex: 0,
      explanation: 'Krótko.'
    });
    assert.equal(emptyRes.consistent, false);

    const tfContradiction = isExplanationConsistentWithAnswerKey({
      options: ['Prawda', 'Fałsz'],
      correctIndex: 0,
      explanation: 'Fałsz. Zjawisko zachodzi wyłącznie w próżni.'
    });
    assert.equal(tfContradiction.consistent, false);

    const letterMismatch = isExplanationConsistentWithAnswerKey({
      options: ['Mitochondrium', 'Rybosom', 'Wodniczka', 'Aparat Golgiego'],
      correctIndex: 0,
      explanation: 'Poprawna odpowiedź to C, ponieważ wytwarza ATP.'
    });
    assert.equal(letterMismatch.consistent, false);

    const validRes = isExplanationConsistentWithAnswerKey({
      options: ['Mitochondrium', 'Rybosom', 'Wodniczka', 'Aparat Golgiego'],
      correctIndex: 0,
      explanation: 'Mitochondrium odpowiada za oddychanie komórkowe i produkcję ATP, w przeciwieństwie do rybosomu.'
    });
    assert.equal(validRes.consistent, true);
  });

  it('8.2 aiService.explainQuizQuestion throws explicit error on backend failure instead of returning canned fallback', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'Limit API wyczerpany (429).' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' }
      })) as typeof fetch;

    await assert.rejects(
      () =>
        aiService.explainQuizQuestion({
          question: 'Jaki gaz dominuje w atmosferze Ziemi?',
          options: ['Azot', 'Tlen', 'Argon', 'Dwutlenek węgla'],
          correctIndex: 0
        }),
      (err: Error) => {
        assert.match(err.message, /429|Limit API/i);
        return true;
      }
    );
  });

  it('8.3 Backend plugin syncs explanations after option shuffle and validates /explain-question', () => {
    const pluginSrc = readSource('viteKerykioPlugin.ts');
    assert.match(pluginSrc, /async function ensureConsistentQuizExplanations/);
    assert.match(pluginSrc, /await ensureConsistentQuizExplanations\(shuffledQuestions, subject, topic\)/);
    assert.match(pluginSrc, /Brak pełnych danych pytania lub poprawnego klucza odpowiedzi\./);
  });

  it('8.4 InteractiveQuizPlayer displays inline explainError when explanation request fails', () => {
    const playerSrc = readSource('src/components/quiz/InteractiveQuizPlayer.tsx');
    assert.match(playerSrc, /const \[explainError, setExplainError\]/);
    assert.match(playerSrc, /\{explainError && \(/);
  });
});
