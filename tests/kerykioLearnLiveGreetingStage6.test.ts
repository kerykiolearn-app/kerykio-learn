import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isTranscriptEchoOfMaya } from '../src/services/voiceService.ts';
import {
  buildKerykioLearnLiveConversationRules,
  buildKerykioLearnLiveFallbackResponse,
} from '../viteKerykioPlugin.ts';

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

describe('STAGE 6 — KerykioLearn Live Greeting & First-Utterance Repair', () => {
  const uiGreeting =
    'Cześć, Piotr! Jak się masz? O czym chciałbyś dzisiaj porozmawiać lub co wytłumaczyć?';

  it('6.1 Filters speaker echo of the UI greeting while preserving genuine user greetings and mixed requests', () => {
    assert.equal(
      isTranscriptEchoOfMaya('O czym chciałbyś dzisiaj porozmawiać', [uiGreeting]),
      true
    );
    assert.equal(
      isTranscriptEchoOfMaya('Cześć Piotr jak się masz', [uiGreeting]),
      true
    );

    // Real user greetings or opening questions MUST NOT be dropped as echo
    assert.equal(isTranscriptEchoOfMaya('Cześć', [uiGreeting]), false);
    assert.equal(isTranscriptEchoOfMaya('Hej', [uiGreeting]), false);
    assert.equal(
      isTranscriptEchoOfMaya('Cześć, czy możesz mi coś wytłumaczyć?', [uiGreeting]),
      false
    );
    assert.equal(
      isTranscriptEchoOfMaya('Wyjaśnij mi proszę równanie kwadratowe', [uiGreeting]),
      false
    );
  });

  it('6.2 Responds naturally to mixed greeting + help requests and never falls back to generic unrelated responses', () => {
    const body = { userProfile: { preferredName: 'Piotr' }, greetingAlreadyDisplayed: true };

    const mixedReply = buildKerykioLearnLiveFallbackResponse(
      'Cześć, czy możesz mi coś wytłumaczyć?',
      body
    );
    assert.ok(mixedReply, 'Mixed greeting+help request should receive direct natural response');
    assert.match(mixedReply, /Cześć Piotr/i);
    assert.match(mixedReply, /chętnie|pomogę|wytłumaczyć/i);
    assert.equal(mixedReply.includes('interesujące zagadnienie'), false);
    assert.equal(mixedReply.includes('Jak się masz? O czym chciałbyś dzisiaj porozmawiać'), false);

    const shortHello = buildKerykioLearnLiveFallbackResponse('Cześć', body);
    assert.ok(shortHello);
    assert.match(shortHello, /Cześć Piotr/i);
    assert.equal(shortHello.includes('Jak się masz? O czym chciałbyś dzisiaj porozmawiać'), false);

    const vagueFragment = buildKerykioLearnLiveFallbackResponse('no bo wiesz', body);
    assert.ok(vagueFragment);
    assert.match(vagueFragment, /dokończ|pomóc/i);

    const realTopic = buildKerykioLearnLiveFallbackResponse('Wyjaśnij mi czym jest fotosynteza', body);
    assert.equal(realTopic, null, 'Concrete topic queries should proceed to LLM / search');
  });

  it('6.3 Conversation rules enforce greeting deduplication and OpenAI fallback is wired in streamKerykioLearnLive', () => {
    const rulesWithGreeting = buildKerykioLearnLiveConversationRules({
      userProfile: { preferredName: 'Piotr' },
      greetingAlreadyDisplayed: true,
    });
    assert.match(rulesWithGreeting, /DEDUPLIKACJA POWITANIA/);
    assert.match(rulesWithGreeting, /Cześć, czy możesz mi coś wytłumaczyć\?/);

    const pluginSrc = readSource('viteKerykioPlugin.ts');
    assert.match(pluginSrc, /await streamFromOpenAI\(/);
    assert.equal(
      pluginSrc.includes('To bardzo interesujące zagadnienie! W nauce najważniejsze'),
      false
    );
  });

  it('6.4 VoiceService, MayaLiveService, and TutorView keep clean buffer boundaries and avoid duplicate first turns', () => {
    const voiceSrc = readSource('src/services/voiceService.ts');
    const mayaLiveSrc = readSource('src/services/mayaLiveService.ts');
    const tutorViewSrc = readSource('src/components/tutor/TutorView.tsx');

    assert.match(voiceSrc, /registerInterfaceGreeting\(greetingText: string\)/);
    assert.match(voiceSrc, /this\.clearTranscriptionBuffer\(\);\s*this\.listeningStartedAt = Date\.now\(\);/);
    assert.match(tutorViewSrc, /voiceService\.registerInterfaceGreeting\(greetingText\)/);

    assert.match(mayaLiveSrc, /this\.transcript\.slice\(0, -1\)\.slice\(-6\)/);
    assert.match(mayaLiveSrc, /greetingAlreadyDisplayed: Boolean\(tutorSession\.greetingSpoken\)/);
    assert.match(mayaLiveSrc, /this\.activeTutorSessionId !== activeSess\.sessionId/);
  });
});
