import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMathForSpeech } from '../src/services/mathSpeechNormalizer.ts';
import { normalizeTextForSpeech } from '../src/services/speechTextNormalizer.ts';
import { goalProgressEngine } from '../src/services/goalProgressEngine.ts';
import { goalService } from '../src/services/goalService.ts';
import { speechService } from '../src/services/speechService.ts';

test('Math Speech Normalizer: Translates mathematical formulas into natural spoken Polish', () => {
  // Potęgi
  const p1 = normalizeMathForSpeech('x^2 + y^2 = z^2');
  assert.ok(p1.includes('do potęgi drugiej') || p1.includes('do kwadratu'), `Expected square spoken form, got: ${p1}`);

  const p2 = normalizeMathForSpeech('x³');
  assert.ok(p2.includes('do potęgi trzeciej') || p2.includes('do sześcianu'), `Expected cube spoken form, got: ${p2}`);

  // Ułamki LaTeX
  const f1 = normalizeMathForSpeech(String.raw`\frac{1}{2}`);
  assert.ok(f1.includes('jedna druga') || f1.includes('ułamek'), `Expected fraction spoken form, got: ${f1}`);

  // Pierwiastki
  const r1 = normalizeMathForSpeech(String.raw`\sqrt{16}`);
  assert.ok(r1.includes('pierwiastek z 16') || r1.includes('pierwiastek'), `Expected square root spoken form, got: ${r1}`);

  // Symbole greckie
  const g1 = normalizeMathForSpeech(String.raw`\alpha + \beta = \pi`);
  assert.ok(g1.includes('alfa') && g1.includes('beta') && g1.includes('pi'), `Expected greek letters spoken form, got: ${g1}`);
});

test('Speech Text Normalizer: Strips markdown and suppresses verbalizing punctuation marks', () => {
  const input = '**Uwaga:** Rozwiąż równanie: *x* + 5 = 10.';
  const output = normalizeTextForSpeech(input);

  // Markdown symbols stripped
  assert.ok(!output.includes('**'), 'Markdown bold stars should be stripped');
  assert.ok(!output.includes('*x*'), 'Markdown italics stars should be stripped');

  // Words like "kropka", "dwukropek" must NOT be spoken out loud
  assert.ok(!output.toLowerCase().includes('kropka'), 'Punctuation mark word "kropka" should not be spoken');
  assert.ok(!output.toLowerCase().includes('dwukropek'), 'Punctuation mark word "dwukropek" should not be spoken');
});

test('Goal Progress Engine: Gradually increases progress with evidence without fake jumps', () => {
  // Mock localStorage in globalThis
  const store: Record<string, string> = {};
  (globalThis as any).localStorage = {
    getItem: (k: string) => store[k] || null,
    setItem: (k: string, v: string) => { store[k] = v; },
    removeItem: (k: string) => { delete store[k]; }
  };

  const goal = goalService.createGoal({
    title: 'Twierdzenie Pitagorasa',
    subject: 'Matematyka'
  });

  const initial = goalProgressEngine.getGoalProgress(goal.id);
  assert.equal(initial, 0, 'Initial progress should be 0');

  // Record chat activity
  const rec1 = goalProgressEngine.recordGoalActivity(goal.id, 'chat', 'Dyskusja o twierdzeniu Pitagorasa', 5);
  assert.ok(rec1, 'Record should be created');
  assert.equal(rec1.source, 'chat');
  assert.equal(rec1.newProgress, 5);

  // Record quiz completed
  const rec2 = goalProgressEngine.recordGoalActivity(goal.id, 'quiz', 'Ukończenie testu wiedzy', 25);
  assert.ok(rec2, 'Record should be created');
  assert.equal(rec2.newProgress, 30);

  const history = goalProgressEngine.getGoalAuditLog(goal.id);
  assert.equal(history.length, 2, 'Audit log should record exactly 2 entries');
  assert.equal(history[0].evidence, 'Ukończenie testu wiedzy');
  assert.equal(history[1].evidence, 'Dyskusja o twierdzeniu Pitagorasa');
});


test('SpeechService: Deterministic natural chunks and background preloading during streaming', () => {
  // Test determinism of Chunk 0 between partial streaming and finished text
  const streamingPartial = 'Fotosynteza to proces biologiczny, w którym rośliny wykorzystują energię słoneczną.';
  const fullText = 'Fotosynteza to proces biologiczny, w którym rośliny wykorzystują energię słoneczną. Do jej przebiegu niezbędna jest woda pobierana z gleby oraz dwutlenek węgla z powietrza.';

  const partialChunks = speechService.splitIntoNaturalChunks(streamingPartial);
  const fullChunks = speechService.splitIntoNaturalChunks(fullText);

  assert.ok(partialChunks.length > 0, 'Partial text should have at least 1 chunk');
  assert.ok(fullChunks.length > 1, 'Full text should have multiple chunks');
  assert.equal(partialChunks[0], fullChunks[0], 'Chunk 0 during streaming must match Chunk 0 of full text for instant cache hit');

  // Verify preload methods exist and run safely without throwing
  assert.doesNotThrow(() => {
    speechService.preloadStreamingTurn(streamingPartial);
    speechService.preloadMessage(fullText);
  });
});
