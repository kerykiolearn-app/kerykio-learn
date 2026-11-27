import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyPhonemeAtCursor,
  computeLipSyncMorphTargets,
  createLipSyncState,
} from '../src/utils/tutor3dLipSync.ts';
import { computeAudioBandLevelsFromSpectrum } from '../src/services/voiceService.ts';

const root = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(root, relPath), 'utf8');

describe('STAGE 5 — Realistic 3D Mouth Animation & Multilingual Lip-Sync', () => {
  it('5.1 Classifies Polish, English, and multilingual phonemes into anatomical visemes', () => {
    assert.equal(classifyPhonemeAtCursor('mama', 0), 'BILABIAL');
    assert.equal(classifyPhonemeAtCursor('papa', 0), 'BILABIAL');
    assert.equal(classifyPhonemeAtCursor('baba', 0), 'BILABIAL');
    assert.equal(classifyPhonemeAtCursor('woda', 0), 'LABIODENTAL');
    assert.equal(classifyPhonemeAtCursor('photo', 0), 'LABIODENTAL');
    assert.equal(classifyPhonemeAtCursor('szkoła', 0), 'SIBILANT_DENTAL');
    assert.equal(classifyPhonemeAtCursor('think', 0), 'SIBILANT_DENTAL');
    assert.equal(classifyPhonemeAtCursor('okno', 0), 'ROUNDED_VOWEL');
    assert.equal(classifyPhonemeAtCursor('book', 1), 'ROUNDED_VOWEL');
    assert.equal(classifyPhonemeAtCursor('tata', 1), 'OPEN_VOWEL');
    assert.equal(classifyPhonemeAtCursor('tata', 0), 'CONSONANT_CLOSED');
    assert.equal(classifyPhonemeAtCursor('Cześć.', 5), 'REST');
  });

  it('5.2 Seals lips completely on bilabials (m/b/p) and releases open-mouth morphs on pauses', () => {
    const state = createLipSyncState();

    // First frame on open vowel 'a' opens jaw cleanly
    for (let i = 0; i < 6; i++) {
      computeLipSyncMorphTargets(
        {
          dt: 0.016,
          nowMs: i * 16,
          speakingActive: true,
          tutorState: 'speaking',
          rawVol: 0.72,
          bands: { rms: 0.72, low: 0.55, mid: 0.78, high: 0.25 },
          spokenPhrase: 'a',
          phraseUpdatedAtMs: 0,
          playbackProgress: 0.5,
        },
        state
      );
    }
    assert.ok(state.smoothJaw > 0.22, 'Open vowel must open the jaw');

    // Transition to bilabial 'm' MUST drive jaw toward 0, engage strong mouthClose/mouthPress, and zero lower/upper pull
    let lastRes = computeLipSyncMorphTargets(
      {
        dt: 0.016,
        nowMs: 120,
        speakingActive: true,
        tutorState: 'speaking',
        rawVol: 0.5,
        bands: { rms: 0.5, low: 0.45, mid: 0.2, high: 0.08 },
        spokenPhrase: 'mama',
        phraseUpdatedAtMs: 0,
        playbackProgress: 0.0,
      },
      state
    );
    for (let i = 1; i < 14; i++) {
      lastRes = computeLipSyncMorphTargets(
        {
          dt: 0.016,
          nowMs: 120 + i * 16,
          speakingActive: true,
          tutorState: 'speaking',
          rawVol: 0.5,
          bands: { rms: 0.5, low: 0.45, mid: 0.2, high: 0.08 },
          spokenPhrase: 'mama',
          phraseUpdatedAtMs: 0,
          playbackProgress: 0.0,
        },
        state
      );
    }

    assert.equal(lastRes.viseme, 'BILABIAL');
    assert.ok(lastRes.targets.jawOpen < 0.06, `Expected near-zero jawOpen on bilabial, got ${lastRes.targets.jawOpen}`);
    // Anti-overlap invariant: mouthClose stays coupled to smoothJaw and NEVER pushes lower lip over upper lip once jaw is closed
    assert.ok(
      lastRes.targets.mouthClose <= lastRes.targets.jawOpen * 1.05 + 0.08,
      `mouthClose (${lastRes.targets.mouthClose}) must never over-drive lower lip past upper lip when jawOpen=${lastRes.targets.jawOpen}`
    );
    assert.ok(lastRes.targets.mouthPress >= 0.1 && lastRes.targets.mouthPress <= 0.22, `Expected gentle lip press on bilabial, got ${lastRes.targets.mouthPress}`);
    assert.equal(lastRes.targets.mouthShrugLower, 0);
    assert.equal(lastRes.targets.mouthLowerDown, 0);
    assert.equal(lastRes.targets.mouthUpperUp, 0);
    assert.ok(lastRes.targets.mouthSmile <= 0.06, 'Smile must attenuate during bilabial closure');

    // Pause / silence MUST close mouth smoothly with zero lower-lip overlap
    for (let i = 0; i < 16; i++) {
      lastRes = computeLipSyncMorphTargets(
        {
          dt: 0.016,
          nowMs: 400 + i * 16,
          speakingActive: false,
          tutorState: 'idle',
          rawVol: 0,
          bands: { rms: 0, low: 0, mid: 0, high: 0 },
          spokenPhrase: '',
          phraseUpdatedAtMs: 0,
        },
        state
      );
    }
    assert.equal(lastRes.hasAudibleSpeech, false);
    assert.ok(lastRes.targets.jawOpen < 0.01);
    assert.ok(lastRes.targets.mouthClose <= 0.06, 'Resting mouthClose must stay subtle (<=0.06) to avoid lip clipping');
    assert.equal(lastRes.targets.mouthLowerDown, 0);
    assert.equal(lastRes.targets.mouthUpperUp, 0);
  });

  it('5.3 Simulates multi-frame Polish and English sentences with smooth non-overlapping closure and relaxed vowel opening', () => {
    const samples = [
      { lang: 'Polish', text: 'Mama mówi pięknie po polsku.' },
      { lang: 'English', text: 'Maybe Peter builds better apps.' },
      { lang: 'Multilingual', text: 'Hola mi amigo, bonjour.' },
    ];

    for (const sample of samples) {
      const state = createLipSyncState();
      let minJaw = 1;
      let maxJaw = 0;
      let maxOverlapViolation = 0;

      const totalFrames = 60;
      for (let f = 0; f < totalFrames; f++) {
        const progress = f / (totalFrames - 1);
        const char = classifyPhonemeAtCursor(sample.text, Math.floor(progress * (sample.text.length - 1)));
        const energy = char === 'REST' ? 0.06 : char === 'BILABIAL' ? 0.45 : 0.68;
        const bands =
          char === 'REST'
            ? { rms: 0.02, low: 0.02, mid: 0.02, high: 0.02 }
            : char === 'SIBILANT_DENTAL'
            ? { rms: 0.5, low: 0.15, mid: 0.25, high: 0.68 }
            : char === 'ROUNDED_VOWEL'
            ? { rms: 0.65, low: 0.65, mid: 0.55, high: 0.15 }
            : { rms: energy, low: 0.45, mid: 0.68, high: 0.22 };

        const frame = computeLipSyncMorphTargets(
          {
            dt: 0.03,
            nowMs: f * 30,
            speakingActive: true,
            tutorState: 'speaking',
            rawVol: bands.rms,
            bands,
            spokenPhrase: sample.text,
            phraseUpdatedAtMs: 0,
            playbackProgress: progress,
          },
          state
        );
        minJaw = Math.min(minJaw, frame.targets.jawOpen);
        maxJaw = Math.max(maxJaw, frame.targets.jawOpen);
        // Verified GLB displacement: mouthClose (+28.1mm) vs jawOpen (-35.6mm)
        const netLowerLipRiseMm = frame.targets.mouthClose * 28.1 - frame.targets.jawOpen * 35.6;
        maxOverlapViolation = Math.max(maxOverlapViolation, netLowerLipRiseMm);
      }

      assert.ok(minJaw < 0.06, `${sample.lang}: mouth must achieve near-zero jaw closure during speech (minJaw=${minJaw})`);
      assert.ok(maxOverlapViolation <= 1.5, `${sample.lang}: lower lip must never climb over upper lip (netRiseMm=${maxOverlapViolation.toFixed(2)})`);
      assert.ok(maxJaw > 0.18 && maxJaw <= 0.38, `${sample.lang}: vowels must open gently without yawning or bouncing (maxJaw=${maxJaw})`);
    }
  });

  it('5.4 computeAudioBandLevelsFromSpectrum separates silence, vowel formants, and sibilants', () => {
    const silent = computeAudioBandLevelsFromSpectrum(new Uint8Array(128).fill(0), 0);
    assert.deepEqual(silent, { rms: 0, low: 0, mid: 0, high: 0 });

    const vowelBins = new Uint8Array(128).fill(10);
    for (let i = 10; i < 50; i++) vowelBins[i] = 135;
    const vowelBands = computeAudioBandLevelsFromSpectrum(vowelBins, 0.6);
    assert.ok(vowelBands.mid > vowelBands.high, 'Vowel FFT energy should peak in mid band');

    const sibilantBins = new Uint8Array(128).fill(8);
    for (let i = 64; i < 115; i++) sibilantBins[i] = 140;
    const sibilantBands = computeAudioBandLevelsFromSpectrum(sibilantBins, 0.5);
    assert.ok(sibilantBands.high > sibilantBands.mid, 'Fricative FFT energy should peak in high band');
  });

  it('5.5 TutorView forwards ElevenLabs output FFT data and TutorAvatar3D preserves rig, blinks, and 2D avatar', () => {
    const tutorViewSrc = readSource('src/components/tutor/TutorView.tsx');
    const avatar3dSrc = readSource('src/components/tutor/TutorAvatar3D.tsx');

    assert.match(tutorViewSrc, /getOutputByteFrequencyData/);
    assert.match(tutorViewSrc, /computeAudioBandLevelsFromSpectrum\(freqData,\s*outVol\)/);
    assert.match(tutorViewSrc, /voiceService\.notifyAudioBands\(bands\)/);
    assert.match(avatar3dSrc, /computeLipSyncMorphTargets/);
    assert.match(avatar3dSrc, /subscribeSpeechProgress/);
    assert.match(avatar3dSrc, /mouthRollUpper/);
    assert.match(avatar3dSrc, /eyeBlinkLeft/);
  });
});
