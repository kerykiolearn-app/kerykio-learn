import { test, describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { voiceService, OFFICIAL_VOICE_PRESETS } from '../src/services/voiceService.ts';

describe('Stage 4: Profile Personalization, Voice Settings & Instant Voice Previews', () => {
  beforeEach(() => {
    voiceService.stop();
    voiceService.stopSample();
  });

  it('1. OFFICIAL_VOICE_PRESETS contains 11 distinct female neural voices', () => {
    assert.equal(OFFICIAL_VOICE_PRESETS.length, 11);
    const ids = new Set(OFFICIAL_VOICE_PRESETS.map((p) => p.id));
    assert.equal(ids.size, 11);
    OFFICIAL_VOICE_PRESETS.forEach((preset) => {
      assert.ok(preset.name, `Preset ${preset.id} missing name`);
      assert.ok(preset.sampleText, `Preset ${preset.id} missing sampleText`);
      assert.equal(preset.gender, 'female');
    });
  });

  it('2. voiceService.setSpeed adjusts tempo within safe range (0.75x - 1.5x)', () => {
    voiceService.setSpeed(1.25);
    assert.equal(voiceService.getSettings().speed, 1.25);

    // Below min clamp
    voiceService.setSpeed(0.5);
    assert.equal(voiceService.getSettings().speed, 0.75);

    // Above max clamp
    voiceService.setSpeed(2.0);
    assert.equal(voiceService.getSettings().speed, 1.5);

    // Normal reset
    voiceService.setSpeed(1.0);
    assert.equal(voiceService.getSettings().speed, 1.0);
  });

  it('3. Single-instance preview lifecycle: stopSample clears active preview preset', () => {
    voiceService.stopSample();
    assert.equal(voiceService.getActiveSampleId(), null);
  });

  it('4. Voice preview listener receives accurate state transitions', (t, done) => {
    let notifiedState: string | null = 'INITIAL';
    const unsub = voiceService.subscribeSample((activeId) => {
      notifiedState = activeId;
    });

    voiceService.stopSample();
    assert.equal(notifiedState, null);
    unsub();
    done();
  });

  it('5. voiceService.clearPausedSpeech clears paused state and queue', () => {
    voiceService.suspendForBackground();
    voiceService.clearPausedSpeech();
    assert.equal(voiceService.getIsPaused(), false);
    assert.equal(voiceService.hasPausedSpeech(), false);
  });

  it('6. UI interaction immunity: isRecentlyInteractingUi protects against false barge-in', () => {
    voiceService.markUiInteraction();
    assert.equal(voiceService.isRecentlyInteractingUi(5000), true);
    voiceService.markVolumeAdjusting();
    assert.equal(voiceService.isRecentlyAdjustingVolume(5000), true);
  });
});
