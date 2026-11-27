import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadApiConfig, resolveMayaAgentConfig } from '../viteKerykioPlugin.ts';

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

describe('STAGE 4 — Maya Language Practice Tutor Behavior & Native ElevenLabs Config', () => {
  it('4.1 Backend resolves Maya Language Practice Tutor to its dedicated agent without overrides or greeting injection', () => {
    const config = loadApiConfig();
    const resolved = resolveMayaAgentConfig('MAYA_LANGUAGE_PRACTICE', config);
    assert.equal(resolved.ok, true);
    if (resolved.ok) {
      assert.equal(resolved.agentMode, 'MAYA_LANGUAGE_PRACTICE');
      assert.equal(resolved.displayName, 'Maya Language Practice Tutor');
      assert.notEqual(resolved.agentId, config.elevenlabsAgentId);
    }

    const pluginSrc = readSource('viteKerykioPlugin.ts');
    assert.match(pluginSrc, /const overrides = isLanguagePracticeAgent[\s\S]{0,60}\? undefined/);
    assert.match(pluginSrc, /greetingText: isLanguagePracticeAgent \? undefined : greetingText/);
    assert.match(
      pluginSrc,
      /dynamicVariables: isLanguagePracticeAgent \? \{ user_name: userName \} : dynamicVariables/
    );
  });

  it('4.2 Frontend preserves native ElevenLabs agent greeting and never injects Standard Maya greeting or overrides into Language Practice', () => {
    const tutorViewSrc = readSource('src/components/tutor/TutorView.tsx');

    // Never forward overrides for MAYA_LANGUAGE_PRACTICE
    assert.match(
      tutorViewSrc,
      /const isLanguagePractice = expectedMode === 'MAYA_LANGUAGE_PRACTICE';/
    );
    assert.match(
      tutorViewSrc,
      /\.\.\.\(!isLanguagePractice && sessionData\.overrides \? \{ overrides: sessionData\.overrides \} : \{\}\)/
    );

    // Language Practice switch clears Standard Maya greeting state without calling triggerNewSessionGreetingAndAutoConnect
    const switchBlockStart = tutorViewSrc.indexOf('const handleToggleLanguagePracticeMode');
    const switchBlockEnd = tutorViewSrc.indexOf('// Przełączanie sesji Live z Mayą');
    assert.ok(switchBlockStart > 0 && switchBlockEnd > switchBlockStart);
    const switchBlock = tutorViewSrc.slice(switchBlockStart, switchBlockEnd);

    assert.equal(switchBlock.includes('triggerNewSessionGreetingAndAutoConnect'), false);
    assert.equal(switchBlock.includes('voiceService.speak('), false);
    assert.match(switchBlock, /tutorService\.endLiveSession\(\)/);
    assert.match(switchBlock, /setLastTutorExplanation\(''\)/);
  });

  it('4.3 Frontend status captions and mode pill do not hardcode languages or claim unconfigured language/CEFR levels', () => {
    const tutorViewSrc = readSource('src/components/tutor/TutorView.tsx');

    // Should not claim a language was already selected before the agent asks
    assert.equal(
      tutorViewSrc.includes('Połączono z Maya Language Practice Tutor. Mów w wybranym języku'),
      false
    );
    assert.match(tutorViewSrc, /'Połączono z Maya Language Practice Tutor\.\.\.'/);
    assert.match(tutorViewSrc, /'Łączenie z Maya Language Practice Tutor\.\.\.'/);

    // Mode pill shows agent name without fabricating CEFR level (A1-C2) or fixed language list
    const indicatorMatch = tutorViewSrc.match(
      /data-testid="language-practice-indicator"[\s\S]{0,800}<\/div>/
    );
    assert.ok(indicatorMatch, 'Expected language-practice-indicator element');
    assert.equal(/\b(A1|A2|B1|B2|C1|C2)\b/.test(indicatorMatch[0]), false);
    assert.equal(/angielski|niemiecki|hiszpański|francuski/i.test(indicatorMatch[0]), false);
  });
});
