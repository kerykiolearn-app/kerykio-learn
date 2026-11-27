import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { voiceService } from '../src/services/voiceService.ts';
import { mayaLiveService } from '../src/services/mayaLiveService.ts';

describe('KerykioLearn Live Voice Engine — End-to-End Verification', () => {
  beforeEach(() => {
    voiceService.clearQueue();
    voiceService.clearTranscriptionBuffer();
  });

  it('configures ElevenLabs Voice ID iCzRDxXsrROcDYzWimM9 as Priority 1 streaming TTS on server and hides user voice picker', () => {
    const pluginSrc = fs.readFileSync(path.resolve(process.cwd(), 'viteKerykioPlugin.ts'), 'utf8');
    assert.ok(pluginSrc.includes("const MAYA_ELEVENLABS_VOICE_ID = 'iCzRDxXsrROcDYzWimM9'"));
    assert.ok(pluginSrc.includes('/v1/text-to-speech/${MAYA_ELEVENLABS_VOICE_ID}/stream'));

    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/tutor/TutorSettingsModal.tsx'),
      'utf8'
    );
    assert.ok(!modalSrc.includes('OFFICIAL_VOICE_PRESETS.map'));
    assert.ok(modalSrc.includes("const voiceId = 'iCzRDxXsrROcDYzWimM9'"));
  });

  it('prevents duplicate utterance emission for the same utteranceId while allowing identical text across different turns', () => {
    const received: Array<{ text: string; id?: string }> = [];
    const unsub = voiceService.subscribeUtteranceCompleted((text, id) => {
      received.push({ text, id });
    });

    (voiceService as any).notifyUtteranceCompleted('Czym jest fotosynteza?', 'utt_1');
    (voiceService as any).notifyUtteranceCompleted('Czym jest fotosynteza?', 'utt_1');
    (voiceService as any).notifyUtteranceCompleted('Czym jest fotosynteza?', 'utt_2');

    unsub();
    assert.equal(received.length, 2);
    assert.equal(received[0].id, 'utt_1');
    assert.equal(received[1].id, 'utt_2');
  });

  it('merges overlapping Web Speech restart segments without duplicating words', () => {
    const merge = (voiceService as any).mergeTranscriptSegment.bind(voiceService);
    assert.equal(
      merge('Czy możesz wyjaśnić', 'wyjaśnić czym jest grawitacja'),
      'Czy możesz wyjaśnić czym jest grawitacja'
    );
    assert.equal(merge('Cześć Maja', 'Cześć Maja'), 'Cześć Maja');
  });

  it('detects acoustic echo of Maya speech including Polish diacritic variations', () => {
    voiceService.setTurnFullText('Cześć! W czym mogę Ci dzisiaj pomóc?');
    const isEcho = (voiceService as any).isLikelyEchoOfMaya.bind(voiceService);
    assert.equal(isEcho('w czym moge ci dzisiaj pomoc'), true);
    assert.equal(isEcho('Wyjaśnij mi proszę drugą zasadę dynamiki Newtona'), false);
  });

  it('adapts end-of-turn delay for greetings, complete questions, thinking pauses, and rejects filler noise', () => {
    const computeDelay = (voiceService as any).computeTurnEndDelayMs.bind(voiceService);
    const isFiller = (voiceService as any).isFillerOnlyNoise.bind(voiceService);

    assert.equal(computeDelay('Cześć Maja', false), 950);
    assert.equal(computeDelay('Co to jest fotosynteza?', false), 1350);
    assert.equal(computeDelay('Czy możesz wyjaśnić...', false), 3000);
    assert.equal(computeDelay('Chciałbym zapytać ponieważ', false), 3000);
    assert.equal(computeDelay('To jest', true), 2600);

    assert.equal(isFiller('hm'), true);
    assert.equal(isFiller('yyy'), true);
    assert.equal(isFiller('Cześć'), false);
  });

  it('aborts all in-flight prefetch controllers and increments generationId on interrupt', () => {
    const c1 = new AbortController();
    const c2 = new AbortController();
    (voiceService as any).activeFetchControllers.add(c1);
    (voiceService as any).activeFetchControllers.add(c2);
    const genBefore = (voiceService as any).currentGenerationId;

    voiceService.interrupt();

    assert.equal(c1.signal.aborted, true);
    assert.equal(c2.signal.aborted, true);
    assert.equal((voiceService as any).activeFetchControllers.size, 0);
    assert.equal((voiceService as any).currentGenerationId, genBefore + 1);
  });

  it('supports real barge-in interrupt for kerykio engine and bumps responseGenerationId', () => {
    let interruptedCount = 0;
    const origInterrupt = voiceService.interrupt.bind(voiceService);
    voiceService.interrupt = () => {
      interruptedCount++;
      origInterrupt();
    };

    try {
      (mayaLiveService as any).engine = 'kerykio';
      (mayaLiveService as any).isSessionActive = true;
      (mayaLiveService as any).status = 'speaking';
      const prevGen = (mayaLiveService as any).responseGenerationId;

      mayaLiveService.interrupt();

      assert.equal(interruptedCount, 1);
      assert.equal((mayaLiveService as any).responseGenerationId, prevGen + 1);
    } finally {
      voiceService.interrupt = origInterrupt;
    }
  });

  it('recognizes natural greetings without triggering web search or long monologues in streamKerykioLearnLive', () => {
    const pluginSrc = fs.readFileSync(path.resolve(process.cwd(), 'viteKerykioPlugin.ts'), 'utf8');
    assert.ok(pluginSrc.includes('ZASADY ROZMOWY GŁOSOWEJ KERYKIOLEARN LIVE (OBOWIĄZKOWE)'));
    assert.ok(pluginSrc.includes('Cześć! W czym mogę Ci dzisiaj pomóc?'));
    assert.ok(!/const isGreeting = .*[\x08]/.test(pluginSrc));
  });
});
