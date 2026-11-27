/**
 * Realistic 3D Lip-Sync & Viseme Articulation Engine for ARKit-rigged Maya 3D Avatar.
 *
 * Drives full-range articulation across Polish, English, and multilingual speech:
 * - Complete lip seal on bilabials (p, b, m) and speech pauses (high mouthClose + mouthPress, zero jawOpen)
 * - Labiodental articulation (f, v, w) via mouthRollLower + slight upper lip reveal
 * - Sibilant/dental narrowing (s, z, sz, cz, rz, sh, ch, th) without gaping teeth
 * - Vowel shaping (open a/ą, rounded o/ó/u/oo, spread i/y/e/ee) balanced by live FFT bands
 * - Prevents permanent mouth opening by gating mouthLowerDown/mouthUpperUp/mouthSmile cleanly on closure
 */

export interface LipSyncBandLevels {
  rms: number;
  low: number;
  mid: number;
  high: number;
}

export type LipViseme =
  | 'REST'
  | 'BILABIAL'
  | 'LABIODENTAL'
  | 'SIBILANT_DENTAL'
  | 'CONSONANT_CLOSED'
  | 'ROUNDED_VOWEL'
  | 'WIDE_VOWEL'
  | 'OPEN_VOWEL';

export interface LipSyncMorphTargets {
  jawOpen: number;
  mouthClose: number;
  mouthFunnel: number;
  mouthPucker: number;
  mouthStretch: number;
  mouthPress: number;
  mouthRollLower: number;
  mouthRollUpper: number;
  mouthShrugLower: number;
  mouthLowerDown: number;
  mouthUpperUp: number;
  mouthSmile: number;
}

export interface LipSyncState {
  smoothJaw: number;
  envelopePeak: number;
  lastSpeechAtMs: number;
}

export interface LipSyncInput {
  dt: number;
  nowMs: number;
  speakingActive: boolean;
  tutorState: string;
  rawVol: number;
  bands: LipSyncBandLevels;
  spokenPhrase: string;
  phraseUpdatedAtMs: number;
  playbackProgress?: number | null;
  smileBoost?: number;
}

export interface LipSyncFrameResult {
  hasAudibleSpeech: boolean;
  viseme: LipViseme;
  targets: LipSyncMorphTargets;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

const damp = (current: number, target: number, lambda: number, dt: number): number =>
  current + (target - current) * (1 - Math.exp(-lambda * dt));

export function createLipSyncState(): LipSyncState {
  return {
    smoothJaw: 0,
    envelopePeak: 0.25,
    lastSpeechAtMs: 0,
  };
}

/**
 * Classifies an orthographic character (with 2-3 char Polish/English digraph awareness)
 * into an anatomical ARKit viseme group.
 */
export function classifyPhonemeAtCursor(text: string, charIdx: number): LipViseme {
  if (!text || charIdx < 0 || charIdx >= text.length) return 'REST';

  const chRaw = text[charIdx].toLowerCase();
  if (!chRaw || /[\s.,!?;:…'"()[\]{}\-–—/\\0-9]/.test(chRaw)) {
    return 'REST';
  }

  const nextRaw = charIdx + 1 < text.length ? text[charIdx + 1].toLowerCase() : '';
  const trigraph = charIdx + 2 < text.length ? (chRaw + nextRaw + text[charIdx + 2].toLowerCase()) : '';
  const digraph = chRaw + nextRaw;

  // Digraphs & trigraphs (Polish + English)
  if (digraph === 'ph') return 'LABIODENTAL';
  if (
    digraph === 'sz' ||
    digraph === 'cz' ||
    digraph === 'rz' ||
    digraph === 'dz' ||
    digraph === 'dż' ||
    digraph === 'dź' ||
    digraph === 'sh' ||
    digraph === 'ch' ||
    digraph === 'zh' ||
    digraph === 'th' ||
    trigraph === 'dź '
  ) {
    return 'SIBILANT_DENTAL';
  }
  if (digraph === 'oo' || digraph === 'ou' || digraph === 'oa' || digraph === 'au') {
    return 'ROUNDED_VOWEL';
  }
  if (digraph === 'ee' || digraph === 'ea' || digraph === 'ai' || digraph === 'ei' || digraph === 'ie') {
    return 'WIDE_VOWEL';
  }
  if (digraph === 'ng') {
    return 'CONSONANT_CLOSED';
  }

  // Bilabial stops/nasals — require complete lip contact/closure
  if ('pbm'.includes(chRaw)) {
    return 'BILABIAL';
  }

  // Labiodental fricatives / approximants
  if ('fv'.includes(chRaw) || chRaw === 'w') {
    return 'LABIODENTAL';
  }

  // Sibilants & affricates
  if ('szcśźżćç'.includes(chRaw)) {
    return 'SIBILANT_DENTAL';
  }

  // Rounded vowels (Polish + accents)
  if ('oóuöüôûùò'.includes(chRaw)) {
    return 'ROUNDED_VOWEL';
  }

  // Open vowels
  if ('aąäàáâãå'.includes(chRaw)) {
    return 'OPEN_VOWEL';
  }

  // Mid/front & spread vowels
  if ('eęiyéèêëíìîïý'.includes(chRaw)) {
    return chRaw === 'e' || chRaw === 'ę' || chRaw === 'é' || chRaw === 'è' || chRaw === 'ê'
      ? 'WIDE_VOWEL'
      : 'WIDE_VOWEL';
  }

  // Alveolar, velar, palatal stops/liquids/nasals: compact small closure/release (never wide open)
  if ('tdnńkglłrqxhj'.includes(chRaw)) {
    return 'CONSONANT_CLOSED';
  }

  return 'CONSONANT_CLOSED';
}

/**
 * Resolves spectral FFT dominance to override or refine viseme choice when audio timing
 * differs from text cursor or text is absent/exhausted.
 */
function inferAcousticViseme(
  rawEnergy: number,
  relEnergy: number,
  bands: LipSyncBandLevels,
  hasSpectrum: boolean,
  nowMs: number
): LipViseme {
  if (rawEnergy < 0.045 || relEnergy < 0.24) {
    return 'REST';
  }
  if (!hasSpectrum) {
    // Gentle natural conversational rhythm when only scalar volume is provided
    const syllableWave = Math.sin(nowMs * 0.012);
    if (syllableWave < -0.58) return 'CONSONANT_CLOSED';
    if (rawEnergy > 0.62) return 'OPEN_VOWEL';
    return 'WIDE_VOWEL';
  }

  // Strong high-frequency sibilance/frication with suppressed low vowel core -> s/z/sh/f
  if (bands.high > bands.mid * 1.18 && bands.mid < 0.44) {
    return 'SIBILANT_DENTAL';
  }

  // Low-frequency nasal/bilabial murmur with suppressed F1/F2 vocalic mid -> closed lips / m / n
  if (bands.low > 0.18 && bands.mid < bands.low * 0.58 && bands.high < 0.2) {
    return 'BILABIAL';
  }

  // Strong mid formant -> vowel articulation shaped by low vs high spectral tilt
  if (bands.mid >= 0.36 && bands.low >= 0.28 && bands.high < bands.mid * 0.85) {
    return 'OPEN_VOWEL';
  }
  if (bands.low > bands.high * 1.25 && bands.low >= 0.24) {
    return 'ROUNDED_VOWEL';
  }
  if (bands.mid >= 0.18) {
    return 'WIDE_VOWEL';
  }

  return 'CONSONANT_CLOSED';
}

/**
 * Computes safe ARKit `mouthClose` that closes a partially-open jaw without EVER
 * over-driving the lower lip upward above/over the upper lip when jawOpen is already near 0.
 * (Measured on maya-tutor.glb: jawOpen maxY=-0.0356m, mouthClose maxY=+0.0281m.)
 */
function computeSafeJawCompensatingClose(currentSmoothJaw: number, contactSeal: number): number {
  const jawCompensation = Math.min(0.36, Math.max(0, currentSmoothJaw) * 0.78);
  return clamp01(jawCompensation + contactSeal);
}

export function computeLipSyncMorphTargets(
  input: LipSyncInput,
  state: LipSyncState
): LipSyncFrameResult {
  const dt = Math.min(0.05, Math.max(0.001, input.dt || 0.016));
  const rawEnergy = input.speakingActive ? clamp01(Math.max(input.rawVol, input.bands.rms)) : 0;

  // Track rolling vocalic peak so natural inter-syllable & inter-word dips close cleanly
  const peakTarget = input.speakingActive ? Math.max(rawEnergy, 0.16) : 0.22;
  const peakLambda = rawEnergy > state.envelopePeak ? 16 : input.speakingActive ? 1.8 : 4.5;
  state.envelopePeak = damp(state.envelopePeak, peakTarget, peakLambda, dt);

  const relEnergy = rawEnergy / Math.max(0.18, state.envelopePeak);
  const hasSpectrum = input.bands.low + input.bands.mid + input.bands.high > 0.025;
  const silentSpectrum =
    hasSpectrum && input.bands.mid < 0.06 && input.bands.low < 0.07 && input.bands.high < 0.07;

  const hasAudibleSpeech =
    Boolean(input.speakingActive) && rawEnergy >= 0.045 && relEnergy >= 0.22 && !silentSpectrum;

  if (hasAudibleSpeech) {
    state.lastSpeechAtMs = input.nowMs;
  }

  const smileIdleBase = input.tutorState === 'happy' ? 0.24 : 0;
  const smileBoost = Math.max(0, input.smileBoost || 0);

  if (!hasAudibleSpeech) {
    // Genuine closed resting pose (or brief inter-word/inter-phrase lip closure) without upper-lip overlap
    const inActiveTurnPause = Boolean(input.speakingActive) && input.nowMs - state.lastSpeechAtMs < 650;
    state.smoothJaw = damp(state.smoothJaw, 0, 20, dt);
    const gentleRestSeal = inActiveTurnPause ? 0.045 : 0.03;

    return {
      hasAudibleSpeech: false,
      viseme: 'REST',
      targets: {
        jawOpen: clamp01(state.smoothJaw < 0.005 ? 0 : state.smoothJaw),
        mouthClose: computeSafeJawCompensatingClose(state.smoothJaw, gentleRestSeal),
        mouthFunnel: 0,
        mouthPucker: 0,
        mouthStretch: 0,
        mouthPress: inActiveTurnPause ? 0.04 : 0,
        mouthRollLower: 0,
        mouthRollUpper: 0,
        mouthShrugLower: 0,
        mouthLowerDown: 0,
        mouthUpperUp: 0,
        mouthSmile: clamp01(smileIdleBase + smileBoost),
      },
    };
  }

  // Determine viseme from spoken text when timing aligns, otherwise lean on live acoustic spectrum
  const phrase = (input.spokenPhrase || '').trim();
  const phraseAgeSec = Math.max(0, (input.nowMs - (input.phraseUpdatedAtMs || input.nowMs)) / 1000);

  let textViseme: LipViseme | null = null;
  if (phrase.length > 0) {
    if (
      typeof input.playbackProgress === 'number' &&
      Number.isFinite(input.playbackProgress) &&
      input.playbackProgress >= 0 &&
      input.playbackProgress <= 1
    ) {
      const idx = Math.min(phrase.length - 1, Math.floor(input.playbackProgress * phrase.length));
      textViseme = classifyPhonemeAtCursor(phrase, idx);
    } else {
      const estIdx = Math.floor(phraseAgeSec * 14.5);
      // Do NOT clamp and freeze onto the final punctuation mark when audio runs longer than the text estimate
      if (estIdx < phrase.length) {
        textViseme = classifyPhonemeAtCursor(phrase, estIdx);
      }
    }
  }

  const acousticViseme = inferAcousticViseme(rawEnergy, relEnergy, input.bands, hasSpectrum, input.nowMs);

  let viseme: LipViseme = textViseme ?? acousticViseme;
  if (textViseme === 'BILABIAL' || textViseme === 'LABIODENTAL') {
    viseme = textViseme;
  } else if (textViseme === 'REST') {
    viseme = relEnergy > 0.72 ? acousticViseme : 'REST';
  } else if (acousticViseme === 'SIBILANT_DENTAL' && textViseme !== 'OPEN_VOWEL' && textViseme !== 'ROUNDED_VOWEL') {
    viseme = 'SIBILANT_DENTAL';
  } else if (relEnergy < 0.44 && (viseme === 'OPEN_VOWEL' || viseme === 'ROUNDED_VOWEL' || viseme === 'WIDE_VOWEL')) {
    viseme = 'CONSONANT_CLOSED';
  }

  const lowWeight = hasSpectrum ? input.bands.low : rawEnergy * 0.7;
  const midWeight = hasSpectrum ? input.bands.mid : rawEnergy * 0.8;
  const highWeight = hasSpectrum ? input.bands.high : rawEnergy * 0.5;
  const drive = clamp01(rawEnergy * 0.6 + midWeight * 0.4);

  let targetJaw = 0;
  let mouthClose = 0.03;
  let mouthFunnel = 0;
  let mouthPucker = 0;
  let mouthStretch = 0;
  let mouthPress = 0;
  let mouthRollLower = 0;
  let mouthRollUpper = 0;
  const mouthShrugLower = 0;
  let mouthLowerDown = 0;
  let mouthUpperUp = 0;
  let mouthSmile = (input.tutorState === 'happy' ? 0.24 : 0.01) + smileBoost;

  switch (viseme) {
    case 'REST': {
      targetJaw = 0;
      mouthClose = computeSafeJawCompensatingClose(state.smoothJaw, 0.045);
      mouthPress = 0.04;
      mouthSmile = (input.tutorState === 'happy' ? 0.22 : 0) + smileBoost;
      break;
    }
    case 'BILABIAL': {
      // Gentle full lip contact (m, b, p): jaw shuts smoothly and mouthClose stays coupled to smoothJaw so lips meet cleanly without overlapping upper lip
      targetJaw = 0;
      mouthClose = computeSafeJawCompensatingClose(state.smoothJaw, 0.06);
      mouthPress = clamp01(0.11 + rawEnergy * 0.08);
      mouthRollUpper = 0.03;
      mouthSmile = Math.min(0.03, smileIdleBase);
      break;
    }
    case 'LABIODENTAL': {
      // f, w, v: subtle lower-lip tuck without colliding into upper lip
      targetJaw = clamp01(0.03 + drive * 0.04);
      mouthClose = 0.04;
      mouthRollLower = clamp01(0.15 + drive * 0.10);
      mouthUpperUp = clamp01(0.03 + highWeight * 0.04);
      mouthSmile = Math.min(0.04, smileIdleBase + 0.01);
      break;
    }
    case 'SIBILANT_DENTAL': {
      // s, z, sz, cz, sh, ch, th: narrow close jaw + mild horizontal articulation
      targetJaw = clamp01(0.04 + drive * 0.06);
      mouthClose = 0.03;
      mouthStretch = clamp01(0.14 + (highWeight * 0.6 + drive * 0.4) * 0.16);
      mouthUpperUp = clamp01(0.02 + highWeight * 0.03);
      mouthSmile = Math.min(0.05, smileIdleBase + 0.02) + smileBoost * 0.4;
      break;
    }
    case 'CONSONANT_CLOSED': {
      // t, d, n, k, g, l, r: natural compact transitional opening
      targetJaw = clamp01(0.03 + drive * 0.09);
      mouthClose = 0.03;
      mouthStretch = clamp01(0.05 + highWeight * 0.08);
      mouthPress = relEnergy < 0.45 ? 0.05 : 0;
      mouthSmile = Math.min(0.05, smileIdleBase + 0.015) + smileBoost * 0.4;
      break;
    }
    case 'ROUNDED_VOWEL': {
      // o, ó, u, oo: smooth rounded aperture
      targetJaw = clamp01(0.10 + drive * 0.19);
      mouthClose = 0;
      mouthFunnel = clamp01(0.14 + (lowWeight * 0.55 + drive * 0.45) * 0.18);
      mouthPucker = clamp01(0.12 + lowWeight * 0.16);
      mouthLowerDown = clamp01(targetJaw * 0.09);
      mouthSmile = Math.min(0.02, smileIdleBase);
      break;
    }
    case 'WIDE_VOWEL': {
      // e, ę, i, y, ee: natural moderate opening + crisp spread
      targetJaw = clamp01(0.09 + drive * 0.18);
      mouthClose = 0;
      mouthStretch = clamp01(0.14 + (highWeight * 0.5 + midWeight * 0.5) * 0.16);
      mouthLowerDown = clamp01(targetJaw * 0.10);
      mouthUpperUp = clamp01(0.02 + highWeight * 0.04);
      mouthSmile = clamp01((input.tutorState === 'happy' ? 0.24 : 0.04) + smileBoost);
      break;
    }
    case 'OPEN_VOWEL': {
      // a, ą, ah: relaxed conversational jaw drop (capped cleanly <= 0.36 so lower chin/lip never bounces violently)
      targetJaw = clamp01(0.14 + drive * 0.22);
      mouthClose = 0;
      mouthFunnel = clamp01(lowWeight * 0.08);
      mouthLowerDown = clamp01(targetJaw * 0.14);
      mouthUpperUp = clamp01(0.02 + midWeight * 0.04);
      mouthSmile = clamp01((input.tutorState === 'happy' ? 0.22 : 0.03) + smileBoost);
      break;
    }
  }

  // Smooth natural conversational kinematics (15–19 rad/s) — eliminates vertical lip bouncing while keeping crisp closure
  const jawLambda = targetJaw < state.smoothJaw ? 19 : 15;
  state.smoothJaw = damp(state.smoothJaw, targetJaw, jawLambda, dt);

  // Re-bind closing morphs against the CURRENT frame's damped jawOpen so lower lip never overshoots above upper lip
  if (viseme === 'BILABIAL') {
    mouthClose = computeSafeJawCompensatingClose(state.smoothJaw, 0.045);
  } else if (viseme === 'REST') {
    mouthClose = computeSafeJawCompensatingClose(state.smoothJaw, 0.035);
  }

  return {
    hasAudibleSpeech: true,
    viseme,
    targets: {
      jawOpen: clamp01(state.smoothJaw),
      mouthClose: clamp01(mouthClose),
      mouthFunnel: clamp01(mouthFunnel),
      mouthPucker: clamp01(mouthPucker),
      mouthStretch: clamp01(mouthStretch),
      mouthPress: clamp01(mouthPress),
      mouthRollLower: clamp01(mouthRollLower),
      mouthRollUpper: clamp01(mouthRollUpper),
      mouthShrugLower: clamp01(mouthShrugLower),
      mouthLowerDown: clamp01(mouthLowerDown),
      mouthUpperUp: clamp01(mouthUpperUp),
      mouthSmile: clamp01(Math.min(0.5, mouthSmile)),
    },
  };
}

export interface CoordinatedExpressionLipTargets {
  mouthSmile: number;
  mouthDimple: number;
  mouthFrown: number;
  cheekSquint: number;
  browInnerUp: number;
}

/**
 * Stage 9: Coordinates Priority 1 speech visemes with emotional facial expression across all
 * 3 presentation modes without altering jaw/viseme closure, pulling rounded vowels sideways,
 * or adding accidental smiles during serious explanations.
 */
export function coordinateLipSyncWithExpression(
  lipFrame: LipSyncFrameResult,
  expression: {
    mouthSmile: number;
    mouthDimple: number;
    mouthFrown: number;
    cheekSquint: number;
    browInnerUp: number;
  },
  emotion: string,
  audioEnergy: number
): CoordinatedExpressionLipTargets {
  const mt = lipFrame.targets;
  const speaking = lipFrame.hasAudibleSpeech;
  const lipSealOrRounding =
    lipFrame.viseme === 'BILABIAL' ||
    lipFrame.viseme === 'LABIODENTAL' ||
    lipFrame.viseme === 'ROUNDED_VOWEL' ||
    mt.mouthClose > 0.14 ||
    mt.mouthPucker > 0.1 ||
    mt.mouthRollLower > 0.08;

  if (emotion === 'serious') {
    return {
      mouthSmile: 0,
      mouthDimple: 0,
      mouthFrown: speaking && lipSealOrRounding ? 0 : expression.mouthFrown,
      cheekSquint: Math.min(0.04, expression.cheekSquint),
      browInnerUp: Math.min(0.42, expression.browInnerUp),
    };
  }

  const smileMask = lipSealOrRounding ? 0.12 : speaking ? 0.42 : 1.0;
  const baseLipSmile = speaking && emotion === 'neutral' ? Math.min(0.02, mt.mouthSmile) : mt.mouthSmile;
  const mouthSmile = clamp01(
    Math.min(lipSealOrRounding ? 0.08 : 0.44, baseLipSmile + expression.mouthSmile * smileMask)
  );
  const mouthDimple = lipSealOrRounding
    ? 0
    : clamp01(expression.mouthDimple * (speaking ? 0.42 : 1.0));
  const mouthFrown = speaking && (lipSealOrRounding || mt.jawOpen > 0.1) ? 0 : expression.mouthFrown;
  const cheekSquint = clamp01(
    Math.min(0.2, expression.cheekSquint * (lipSealOrRounding ? 0.45 : 1.0))
  );
  const speechBrowBoost = speaking ? Math.max(0, audioEnergy - 0.16) * 0.22 : 0;

  return {
    mouthSmile,
    mouthDimple,
    mouthFrown,
    cheekSquint,
    browInnerUp: Math.min(0.45, expression.browInnerUp + speechBrowBoost),
  };
}
