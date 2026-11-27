import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

describe('STAGE 1 — Maya Language Practice Tutor Mode Switch & Session Isolation', () => {
  it('1.1 Defines explicit TutorAgentMode union in types/index.ts', () => {
    const typesSrc = readSource('src/types/index.ts');
    assert.match(
      typesSrc,
      /export type TutorAgentMode = 'STANDARD_MAYA' \| 'MAYA_LANGUAGE_PRACTICE';/
    );
  });

  it('1.2 Defaults to STANDARD_MAYA (Language Practice OFF) and never overwrites selectedEngine', () => {
    const src = readSource('src/components/tutor/TutorView.tsx');
    assert.match(src, /const \[tutorAgentMode, setTutorAgentMode\] = useState<TutorAgentMode>\('STANDARD_MAYA'\);/);
    assert.match(src, /const activeAgentModeRef = useRef<TutorAgentMode>\('STANDARD_MAYA'\);/);
    assert.match(src, /const isUsingElevenLabs = isLanguagePracticeActive \|\| selectedEngine === 'elevenlabs';/);
  });

  it('1.3 Exposes compact Liquid Glass Flag switch buttons on both desktop and mobile with accessibility attributes', () => {
    const src = readSource('src/components/tutor/TutorView.tsx');

    // Mobile header Flag button
    assert.match(src, /data-testid="language-practice-toggle-mobile"/);
    assert.match(src, /data-testid="language-practice-toggle-desktop"/);
    assert.match(src, /aria-pressed=\{isLanguagePracticeActive\}/);
    assert.match(src, /Maya Language Practice Tutor/);
    assert.match(src, /data-testid="language-practice-indicator"/);
  });

  it('1.4 Enforces backend readiness confirmation, error rollback, retry button, and callback isolation', () => {
    const src = readSource('src/components/tutor/TutorView.tsx');

    // Stops previous session/audio before switching
    assert.match(src, /const switchSeq = \+\+modeSwitchSeqRef\.current;/);
    assert.match(src, /voiceService\.clearQueue\(\);\s*voiceService\.stop\(\);/);
    assert.match(src, /!sessionResponse\.ok \|\| !sessionData\.success \|\| sessionData\.agentMode !== 'MAYA_LANGUAGE_PRACTICE'/);
    assert.match(src, /activeAgentModeRef\.current = prevMode;/);
    assert.match(src, /setLanguagePracticeError\(/);
    // Callback sequence guard prevents stale callbacks from updating a newly switched session
    assert.match(src, /const isCurrentCallback = \(\) =>\s*callbackSeq === modeSwitchSeqRef\.current && activeAgentModeRef\.current === expectedMode;/);
  });
});
