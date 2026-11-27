import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { voiceService } from '../src/services/voiceService.ts';

const ROOT = process.cwd();

test('Fix: TutorView uses ElevenLabs convInput.setMuted for microphone mute and prevents stale sync override', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/tutor/TutorView.tsx'), 'utf8');

  // Must invoke convInput.setMuted (convControls does not have setMicMuted in @elevenlabs/react)
  assert.ok(src.includes('convInput?.setMuted'), 'handleToggleMicMute must call convInput.setMuted(nextMuted)');
  assert.ok(src.includes('prevConvInputMutedRef'), 'Must guard SDK mute sync against reverting user toggle');
  assert.ok(src.includes('isMicMutedRef.current ? 0 : rawInVol'), 'Mic visualizer must zero out when muted');

  const vsSrc = fs.readFileSync(path.join(ROOT, 'src/services/voiceService.ts'), 'utf8');
  assert.ok(vsSrc.includes('track.enabled = !this.isMicMuted'), 'Newly attached micStream must enforce isMicMuted');

  voiceService.setMicMuted(true);
  assert.equal(voiceService.getIsMicMuted(), true);
  voiceService.setMicMuted(false);
  assert.equal(voiceService.getIsMicMuted(), false);
});

test('Fix: Live subtitles advance character progress during speaking so teleprompter scrolls across all engines', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/components/tutor/TutorView.tsx'), 'utf8');

  assert.ok(src.includes('liveSpokenChars'), 'TutorView must track live spoken char offset when speechProgress is 0 (ElevenLabs)');
  assert.ok(src.includes('effectiveSpokenChars'), 'activeLineIndex must derive from effectiveSpokenChars');
  assert.ok(src.includes('const isSpeakingNow ='), 'Subtitle active highlight & ticker must follow both tutorState and convMode.isSpeaking');
  assert.ok(src.includes('h-[6.75rem]'), 'Subtitle container height must cleanly fit all 4 lines without bottom clipping');
  assert.ok(src.includes('transition-transform duration-300 ease-out'), 'Teleprompter scroll must use valid Tailwind duration-300 transition');
});
