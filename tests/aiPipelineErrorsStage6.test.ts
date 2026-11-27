import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { aiService } from '../src/services/aiService.ts';

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

describe('STAGE 6 — AI Generation Pipeline, Timeouts & Explicit Error Handling (No Fake Fallbacks)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('6.1 aiService removes hardcoded fallback quiz & flashcard generators', () => {
    const src = readSource('src/services/aiService.ts');
    assert.equal(src.includes('generateFallbackQuizQuestions'), false);
    assert.equal(src.includes('generateFallbackFlashcards'), false);
    assert.match(src, /private async postJsonWithTimeout\(/);
    assert.match(src, /AbortController/);
  });

  it('6.2 generateCustomQuiz throws explicit error on API HTTP failure instead of returning fake fallback', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'Przekroczono limit zapytań API AI (429).' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' }
      })) as typeof fetch;

    await assert.rejects(
      () =>
        aiService.generateCustomQuiz({
          topic: 'Twierdzenie Pitagorasa',
          subject: 'Matematyka',
          count: 3
        }),
      (err: Error) => {
        assert.match(err.message, /429|limit/i);
        return true;
      }
    );
  });

  it('6.3 generateCustomFlashcards throws explicit error on API HTTP failure instead of returning fake fallback', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'Błąd połączenia z modelem AI.' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' }
      })) as typeof fetch;

    await assert.rejects(
      () =>
        aiService.generateCustomFlashcards({
          topic: 'Fotosynteza',
          count: 4
        }),
      (err: Error) => {
        assert.match(err.message, /Błąd połączenia z modelem AI/i);
        return true;
      }
    );
  });

  it('6.4 generateCustomQuiz translates AbortError into clear timeout message', async () => {
    globalThis.fetch = (async () => {
      const abortErr = new Error('The operation was aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }) as typeof fetch;

    await assert.rejects(
      () => aiService.generateCustomQuiz({ topic: 'Optyka', count: 2 }),
      (err: Error) => {
        assert.match(err.message, /Przekroczono limit czasu/i);
        return true;
      }
    );
  });

  it('6.5 Backend plugin enforces OpenAI timeout, safe option shuffle & mapped HTTP errors', () => {
    const pluginSrc = readSource('viteKerykioPlugin.ts');

    assert.match(pluginSrc, /function mapAiErrorStatusAndMessage\(/);
    assert.match(pluginSrc, /timeoutMs = 45000/);
    assert.match(pluginSrc, /const controller = new AbortController\(\);/);
    assert.match(pluginSrc, /isCorrect:\s*(?:i === rawCorrectIdx|correctSet\.has\(i\))/);
    assert.equal(pluginSrc.includes('shuffled.indexOf(correctVal)'), false);
    assert.match(pluginSrc, /Model AI nie zwrócił poprawnych pytań quizu/);
    assert.match(pluginSrc, /Model AI nie zwrócił poprawnych fiszek/);
  });

  it('6.6 InteractiveFlashcardPlayer defers persistence until animation finishes for zero-lag diagonal swipe', () => {
    const playerSrc = readSource('src/components/flashcards/InteractiveFlashcardPlayer.tsx');
    assert.match(playerSrc, /pendingPersistTasksRef/);
    assert.match(playerSrc, /flushPendingPersistTasks/);
    assert.match(playerSrc, /x: dir === 'right' \? '72%' : dir === 'left' \? '-72%' : 0/);
    assert.match(playerSrc, /layout=\{false\}/);
  });
});
