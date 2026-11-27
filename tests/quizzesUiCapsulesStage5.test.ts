import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

test('Stage 5.1: LearningView quiz cards remove raw q.summary dump and use compact source badge', () => {
  const src = readSource('src/components/learning/LearningView.tsx');

  // Ensure raw summary paragraphs are not rendered in quiz cards
  assert.equal(src.includes('{q.summary &&'), false);
  assert.equal(src.includes('{q.summary}'), false);

  // Ensure compact source badge helper exists and maps sources cleanly
  assert.match(src, /const getQuizSourceLabel = \(source\?: QuizSettings\['source'\]\): string \| null/);
  assert.match(src, /case 'conversation':\s*return 'Z rozmowy z AI';/);
  assert.match(src, /case 'tutor':\s*return 'Z sesji Tutora';/);
  assert.match(src, /case 'flashcards':\s*return 'Z fiszek';/);
  assert.match(src, /case 'mistakes':\s*return 'Powtórka błędów';/);
  assert.match(src, /case 'materials':\s*return 'Z materiałów';/);
});

test('Stage 5.2: LearningView quiz hierarchy includes Liquid Glass category capsules and header capsules', () => {
  const src = readSource('src/components/learning/LearningView.tsx');

  assert.match(src, /role="group" aria-label="Wybór kategorii quizów"/);
  assert.match(src, /aria-pressed=\{!currentQuizCategory\}/);
  assert.match(src, /data-selected=\{!currentQuizCategory\}/);
  assert.match(src, /option-glass-selected text-white/);
  assert.match(src, /smoked-liquid-glass bg-white\/\[0\.06\]/);
  assert.match(src, /Kategoria &gt; Tematy/);
  assert.match(src, /\{currentQuizCategory\} &gt; Temat/);
});

test('Stage 5.3: QuizConfigModal avoids raw contextSummary fallback and uses rounded-full capsules', () => {
  const src = readSource('src/components/quiz/QuizConfigModal.tsx');

  assert.equal(src.includes('contextSummary.slice(0, 160)'), false);
  assert.match(src, /const effectiveSummary = aiSummary \|\| undefined;/);

  // Difficulty and questionType selector buttons must use rounded-full
  assert.match(src, /setDifficulty\(lvl\.id as QuizSettings\['difficulty'\]\)[\s\S]{0,120}rounded-full/);
  assert.match(src, /setQuestionType\(t\.id as QuizSettings\['questionType'\]\)[\s\S]{0,120}rounded-full/);
});

test('Stage 5.4: InteractiveQuizPlayer and ChatView use rounded-full capsule styling for quiz options', () => {
  const playerSrc = readSource('src/components/quiz/InteractiveQuizPlayer.tsx');
  const chatSrc = readSource('src/components/chat/ChatView.tsx');

  // Subtopic badge & answer options & letter badges in InteractiveQuizPlayer
  assert.match(playerSrc, /\{currentQ\.subtopic\}/);
  assert.match(playerSrc, /px-3 py-0\.5 rounded-full mb-2 border border-indigo-400\/25/);
  assert.match(playerSrc, /px-4 sm:px-5 py-3 sm:py-3\.5 rounded-full border/);
  assert.match(playerSrc, /w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-slate-900\/60 flex items-center justify-center/);

  // Inline quiz options in ChatView
  assert.match(chatSrc, /w-full text-left px-4 py-2\.5 rounded-full border text-xs/);
});
