import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const WORKSPACE_ROOT = process.cwd();

function readWorkspaceFile(relativePath: string): string {
  return fs.readFileSync(path.join(WORKSPACE_ROOT, relativePath), 'utf8');
}

test('STAGE 10 — Responsive UI, Accessibility (a11y) & Performance', async (t) => {
  await t.test('1. Wspólny przełącznik flagi w TutorView wspiera desktop + mobile, a11y, focus i touch', () => {
    const tutorViewSrc = readWorkspaceFile('src/components/tutor/TutorView.tsx');

    // Wspólny helper konfiguruje warianty desktop i mobile bez duplikacji JSX i zachowuje data-testid
    assert.match(tutorViewSrc, /getLanguagePracticeButtonConfig\s*=\s*\(variant:\s*'desktop'\s*\|\s*'mobile'\)/);
    assert.match(tutorViewSrc, /data-testid="language-practice-toggle-mobile"/);
    assert.match(tutorViewSrc, /data-testid="language-practice-toggle-desktop"/);

    // Rozmiary responsywne i touch-manipulation (w-9 h-9 mobile, w-11 h-11 desktop)
    assert.match(tutorViewSrc, /w-11 h-11/);
    assert.match(tutorViewSrc, /w-9 h-9/);
    assert.match(tutorViewSrc, /touch-manipulation/);

    // Atrybuty a11y i widoczny fokus klawiaturowy
    assert.match(tutorViewSrc, /aria-pressed=\{isLanguagePracticeActive\}/);
    assert.match(tutorViewSrc, /'aria-busy':\s*isSwitchingAgentMode/);
    assert.match(tutorViewSrc, /'aria-label':\s*labelText/);
    assert.match(tutorViewSrc, /<Flag[\s\S]*?aria-hidden="true"/);
    assert.match(tutorViewSrc, /focus-visible:ring-2 focus-visible:ring-cyan-400/);

    // Wskaźnik trybu i błędy przełączenia wspierają role/aria-live oraz zawijanie na wąskim ekranie
    assert.match(tutorViewSrc, /data-testid="language-practice-indicator"[\s\S]*?role="status"[\s\S]*?aria-live="polite"/);
    assert.match(tutorViewSrc, /role="alert"[\s\S]*?aria-live="assertive"[\s\S]*?max-w-\[calc\(100vw-1\.5rem\)\]/);
  });

  await t.test('2. Pętla 60fps audio w TutorView nie wywołuje nadmiarowych re-renderów Reacta podczas ciszy', () => {
    const tutorViewSrc = readWorkspaceFile('src/components/tutor/TutorView.tsx');

    // Usunięto wywołanie setAudioVolume(bands.rms) wewnątrz pętli poll 60fps
    const pollMatch = tutorViewSrc.match(/const poll\s*=\s*\(\)\s*=>\s*\{[\s\S]*?cancelAnimationFrame\(animId\)/);
    assert.ok(pollMatch, 'Pętla poll ElevenLabs powinna istnieć w TutorView.tsx');
    const pollBody = pollMatch[0];
    assert.ok(
      !pollBody.includes('setAudioVolume(bands.rms)'),
      'Pętla 60fps nie może wywoływać zbędnego setAudioVolume co klatkę (awatar 3D używa subskrypcji ref)'
    );
    assert.match(pollBody, /voiceService\.notifyAudioBands\(bands\)/);
    assert.match(pollBody, /lastUiMicVol/);
    assert.match(pollBody, /lastSpeakingFlag/);
  });

  await t.test('3. TutorSettingsModal zapewnia dostępność WCAG (aria-describedby, focus-visible i kontrast blokady)', () => {
    const modalSrc = readWorkspaceFile('src/components/tutor/TutorSettingsModal.tsx');

    assert.match(modalSrc, /id="language-practice-engine-lock-desc"/);
    assert.match(modalSrc, /aria-live="polite"/);
    assert.match(
      modalSrc,
      /data-testid="engine-option-kerykio"[\s\S]*?aria-describedby=\{isEngineLocked \? 'language-practice-engine-lock-desc' : undefined\}/
    );
    assert.match(
      modalSrc,
      /data-testid="engine-option-elevenlabs"[\s\S]*?aria-describedby=\{isEngineLocked \? 'language-practice-engine-lock-desc' : undefined\}/
    );
    assert.match(modalSrc, /focus-visible:outline-none focus-visible:ring-2/);
  });

  await t.test('4. TutorHistoryView umożliwia obsługę klawiaturą (Enter/Space) na kartach sesji i fokus widoczny', () => {
    const historySrc = readWorkspaceFile('src/components/tutor/TutorHistoryView.tsx');

    assert.match(historySrc, /role="button"/);
    assert.match(historySrc, /tabIndex=\{0\}/);
    assert.match(historySrc, /aria-expanded=\{isExpanded\}/);
    assert.match(historySrc, /e\.key === 'Enter' \|\| e\.key === ' '/);
    assert.match(historySrc, /focus-visible:ring-2 focus-visible:ring-purple-400/);
  });
});
