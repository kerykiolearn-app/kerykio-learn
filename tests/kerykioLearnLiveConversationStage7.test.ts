import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { voiceService } from '../src/services/voiceService.ts';
import {
  buildKerykioLearnLiveConversationRules,
  deduplicateConversationHistory,
} from '../viteKerykioPlugin.ts';

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

describe('STAGE 7 — Natural KerykioLearn Live Conversation, Turn Control & Cancellation', () => {
  it('7.1 deduplicateConversationHistory removes duplicate turns and trailing current user utterance', () => {
    const raw = [
      { sender: 'tutor', text: 'Cześć Piotr! W czym mogę Ci pomóc?' },
      { sender: 'user', text: 'Co to jest grawitacja?' },
      { sender: 'user', text: 'Co to jest grawitacja?' },
      { sender: 'tutor', text: 'Grawitacja to wzajemne przyciąganie mas.' },
      { sender: 'tutor', text: 'Grawitacja to wzajemne przyciąganie mas.' },
      { sender: 'user', text: 'Podaj przykład z życia' },
    ];

    const cleaned = deduplicateConversationHistory(raw, 'Podaj przykład z życia', 10);
    assert.deepEqual(cleaned, [
      { role: 'assistant', text: 'Cześć Piotr! W czym mogę Ci pomóc?' },
      { role: 'user', text: 'Co to jest grawitacja?' },
      { role: 'assistant', text: 'Grawitacja to wzajemne przyciąganie mas.' },
    ]);
  });

  it('7.2 VoiceService flushes stabilized consecutive utterances instead of stalling on stale interim text', () => {
    const flushed: string[] = [];
    const unsub = voiceService.subscribeUtteranceCompleted((text) => {
      flushed.push(text);
    });

    try {
      voiceService.clearTranscriptionBuffer();
      (voiceService as any).isSpeaking = false;
      (voiceService as any).isProcessingQueue = false;
      (voiceService as any).speechQueue = [];
      (voiceService as any).accumulatedSpeech = 'Wyjaśnij mi';
      (voiceService as any).currentInterimSpeech = 'równanie kwadratowe';
      (voiceService as any).lastInterimUpdatedAt = Date.now() - 1500;

      (voiceService as any).evaluateAndFlushUtterance();

      assert.deepEqual(flushed, ['Wyjaśnij mi równanie kwadratowe']);
      assert.equal(voiceService.getFullTranscript(), '');
    } finally {
      unsub();
      voiceService.clearTranscriptionBuffer();
    }
  });

  it('7.3 VoiceService does not fire queue-drained callback prematurely when final chunk normalizes empty during playback', () => {
    voiceService.clearQueue();
    let drainedCount = 0;

    try {
      (voiceService as any).isSpeaking = true;
      (voiceService as any).isProcessingQueue = true;

      voiceService.enqueueSentence('**  **', () => {
        drainedCount++;
      });

      assert.equal(drainedCount, 0, 'Empty-after-strip trailing punctuation must wait for queue drain');
      assert.equal(typeof (voiceService as any).onQueueDrained, 'function');
    } finally {
      (voiceService as any).isSpeaking = false;
      (voiceService as any).isProcessingQueue = false;
      voiceService.clearQueue();
    }
  });

  it('7.4 MayaLiveService, TutorView, and backend enforce streaming caption sync, cancellation, and anti-repetition', () => {
    const mayaLiveSrc = readSource('src/services/mayaLiveService.ts');
    const tutorViewSrc = readSource('src/components/tutor/TutorView.tsx');
    const pluginSrc = readSource('viteKerykioPlugin.ts');

    assert.match(mayaLiveSrc, /subscribeSpeechProgress\(\(info\) =>/);
    assert.match(mayaLiveSrc, /if \(!hasStartedSpeaking && \(cleanFull \|\| cleanChunk\.trim\(\)\)\)/);
    assert.match(mayaLiveSrc, /!lastEntry \|\| lastEntry\.sender !== 'assistant' \|\| lastEntry\.text !== cleanFinal/);

    assert.match(tutorViewSrc, /if \(activeAgentModeRef\.current === 'STANDARD_MAYA' && selectedEngine === 'kerykio'\)/);

    const rules = buildKerykioLearnLiveConversationRules({ greetingAlreadyDisplayed: true });
    assert.match(rules, /BRAK POWTÓRZEŃ I MONOTONII/);
    assert.match(pluginSrc, /const streamAbortController = new AbortController\(\);/);
    assert.match(pluginSrc, /req\.on\('close',/);
  });
});
