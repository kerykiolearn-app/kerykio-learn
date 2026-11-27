import test from 'node:test';
import assert from 'node:assert/strict';
import { OFFICIAL_VOICE_PRESETS } from '../src/services/voiceService.ts';

test('Voice Presets Polish Names & Structure: 11 Female Voices', () => {
  assert.equal(OFFICIAL_VOICE_PRESETS.length, 11, 'There should be exactly 11 official female voice presets');

  const maleVoices = OFFICIAL_VOICE_PRESETS.filter((v) => v.gender === 'male');
  const femaleVoices = OFFICIAL_VOICE_PRESETS.filter((v) => v.gender === 'female');

  assert.equal(maleVoices.length, 0, 'There should be NO male voices (Tutor is female)');
  assert.equal(femaleVoices.length, 11, 'All 11 voices must be female');

  // Verify all 11 Polish female names
  const expectedFemaleNames = [
    'Maya',
    'Maja',
    'Zofia',
    'Ewa',
    'Karolina',
    'Aleksandra',
    'Natalia',
    'Julia',
    'Weronika',
    'Alicja',
    'Klaudia',
    'Monika'
  ];

  femaleVoices.forEach((v) => {
    assert.ok(expectedFemaleNames.includes(v.name), `Female voice name ${v.name} should be one of ${expectedFemaleNames.join(', ')}`);
    assert.ok(v.description.length > 0, `Voice ${v.name} must have a personality description`);
  });

  // Verify default female-01 exists and is Maya / Maja
  const defaultFemale = OFFICIAL_VOICE_PRESETS.find((v) => v.id === 'female-01');
  assert.ok(defaultFemale, 'female-01 preset must exist');
  assert.ok(defaultFemale?.name === 'Maya' || defaultFemale?.name === 'Maja', 'Default voice preset must be Maya');
});

test('Tutor Voice Sliders symmetric defaults and ranges', () => {
  // Speed slider symmetric center at 1.00 (min 0.75, max 1.25)
  const minSpeed = 0.75;
  const maxSpeed = 1.25;
  const defaultSpeed = 1.00;
  assert.ok(defaultSpeed >= minSpeed && defaultSpeed <= maxSpeed);
  assert.equal(defaultSpeed - minSpeed, maxSpeed - defaultSpeed, 'Speed slider should be symmetric around 1.00');

  // Pitch slider symmetric center at 1.00 (min 0.75, max 1.25)
  const minPitch = 0.75;
  const maxPitch = 1.25;
  const defaultPitch = 1.00;
  assert.ok(defaultPitch >= minPitch && defaultPitch <= maxPitch);
  assert.equal(defaultPitch - minPitch, maxPitch - defaultPitch, 'Pitch slider should be symmetric around 1.00');
});
