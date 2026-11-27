import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolvePresentationModeEnabled } from '../src/server/presentationConfig.ts';
import {
  PresentationTabRecorder,
  buildPresentationFilename,
  detectSupportedRecordingFormat,
  resolveExtensionForMime
} from '../src/services/presentationRecorder.ts';
import {
  SHOWCASE_QUIZ_ANSWER_PLAN,
  SHOWCASE_SCENES,
  detectChatErrorText
} from '../src/services/presentationChoreographer.ts';

test('resolvePresentationModeEnabled defaults to false when variable is missing', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-pres-missing-'));
  try {
    fs.writeFileSync(path.join(tmpDir, '.env'), 'KERYKIO_JUDGE_DEMO_ENABLED=true\n', 'utf-8');
    assert.equal(resolvePresentationModeEnabled({}, tmpDir), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resolvePresentationModeEnabled respects .env true and false deactivation', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-pres-flag-'));
  try {
    fs.writeFileSync(path.join(tmpDir, '.env'), 'KERYKIO_PRESENTATION_MODE_ENABLED=true\n', 'utf-8');
    assert.equal(resolvePresentationModeEnabled({}, tmpDir), true);

    fs.writeFileSync(path.join(tmpDir, '.env'), 'KERYKIO_PRESENTATION_MODE_ENABLED=false\n', 'utf-8');
    assert.equal(resolvePresentationModeEnabled({}, tmpDir), false);

    // process.env overrides .env when explicitly supplied
    assert.equal(
      resolvePresentationModeEnabled({ KERYKIO_PRESENTATION_MODE_ENABLED: 'false' }, tmpDir),
      false
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('.env.example documents KERYKIO_PRESENTATION_MODE_ENABLED with safe default false', () => {
  const raw = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf-8');
  assert.match(raw, /^KERYKIO_PRESENTATION_MODE_ENABLED=false/m);
});

test('detectSupportedRecordingFormat chooses MP4 only when supported and never mislabels WebM as MP4', () => {
  const mp4First = detectSupportedRecordingFormat((mime) => mime.includes('mp4;codecs=avc1'));
  assert.ok(mp4First);
  assert.equal(mp4First.extension, 'mp4');
  assert.match(mp4First.mimeType, /^video\/mp4/);

  const webmFallback = detectSupportedRecordingFormat((mime) => mime === 'video/webm;codecs=vp9');
  assert.ok(webmFallback);
  assert.equal(webmFallback.extension, 'webm');
  assert.equal(webmFallback.mimeType, 'video/webm;codecs=vp9');

  const unsupported = detectSupportedRecordingFormat(() => false);
  assert.equal(unsupported, null);
});

test('buildPresentationFilename and resolveExtensionForMime produce matching filenames', () => {
  const fixedDate = new Date(2026, 10, 23, 21, 15, 9);
  assert.equal(
    buildPresentationFilename('mp4', fixedDate),
    'kerykio-learn-presentation-2026-11-23-21-15-09.mp4'
  );
  assert.equal(
    buildPresentationFilename('webm', fixedDate),
    'kerykio-learn-presentation-2026-11-23-21-15-09.webm'
  );
  assert.equal(resolveExtensionForMime('video/mp4;codecs=avc1.42E01E'), 'mp4');
  assert.equal(resolveExtensionForMime('video/webm;codecs=vp9'), 'webm');
});

test('SHOWCASE_SCENES defines all 6 modular scenes in intended order', () => {
  assert.deepEqual(
    SHOWCASE_SCENES.map((s) => s.id),
    ['chat', 'learning', 'help', 'settings', 'profile', 'tutor']
  );
});

test('detectChatErrorText detects real AI quota/connection errors and ignores valid answers', () => {
  assert.equal(
    detectChatErrorText('Błąd połączenia: OpenAI Error (429): credit_balance_exhausted'),
    true
  );
  assert.equal(
    detectChatErrorText('Przepraszamy, brak skonfigurowanego klucza API po stronie serwera.'),
    true
  );
  assert.equal(
    detectChatErrorText('Zasada zachowania pędu mówi, że całkowity pęd układu izolowanego jest stały.'),
    false
  );
});

test('SHOWCASE_QUIZ_ANSWER_PLAN enforces 5 questions with Q2 intentional miss (4/5)', () => {
  assert.deepEqual([...SHOWCASE_QUIZ_ANSWER_PLAN], [true, false, true, true, true]);
  assert.equal(SHOWCASE_QUIZ_ANSWER_PLAN.length, 5);
  assert.equal(SHOWCASE_QUIZ_ANSWER_PLAN[1], false);
});

test('PresentationTabRecorder exposes staged prepareTabCapture / beginRecording lifecycle', () => {
  const recorder = new PresentationTabRecorder();
  assert.equal(typeof recorder.prepareTabCapture, 'function');
  assert.equal(typeof recorder.beginRecording, 'function');
  assert.equal(recorder.isPrepared(), false);
  assert.equal(recorder.isActive(), false);
  assert.throws(() => recorder.beginRecording(), /nie został jeszcze przygotowany/i);
});
