import type { TutorState } from '../types/index.ts';
import type { MajaBehaviorState } from './majaBehaviorController.ts';
import type {
  MajaEmotionCategory,
  MajaFacialExpressionTargets,
} from './majaCharacterController.ts';

export type EmotionInferenceSource = 'none' | 'tutor_state' | 'contextual_text';

export interface MajaEmotionInput {
  state: MajaBehaviorState;
  tutorState: TutorState;
  speechText?: string;
  hasAudibleSpeech: boolean;
  audioEnergy: number;
}

export interface MajaEmotionOutput {
  emotion: MajaEmotionCategory;
  source: EmotionInferenceSource;
  /** Prawdziwy sygnał konwersacyjny: ElevenLabs React SDK nie udostępnia natywnych metadanych emocji. */
  providerEmotionMetadataAvailable: false;
  reactionStrength: number;
  gestureScale: number;
  headPitchOffset: number;
  headRollOffset: number;
  eyePitchOffset: number;
  eyeYawOffset: number;
  expression: MajaFacialExpressionTargets;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const damp = (cur: number, target: number, lambda: number, dt: number): number =>
  lerp(cur, target, 1 - Math.exp(-lambda * dt));

const createEmptyExpression = (): MajaFacialExpressionTargets => ({
  mouthSmile: 0,
  mouthFrown: 0,
  mouthDimple: 0,
  browInnerUp: 0.025,
  browOuterUp: 0,
  browDown: 0,
  eyeSquint: 0.01,
  eyeWide: 0,
  cheekSquint: 0,
  noseSneer: 0,
});

/**
 * Konserwatywny klasyfikator kontekstu konwersacyjnego.
 * Nie fabrykuje metadanych dostawcy — wnioskuje wyłącznie z jawnego stanu sesji (`TutorState`)
 * oraz tekstu aktywnej wypowiedzi (`speechText`), z priorytetem powagi dla wyjaśnień poważnych
 * oraz wygaszaniem chwilowych reakcji (brak permanentnego uśmiechu).
 */
export function inferContextualEmotion(
  speechText: string | undefined,
  tutorState: TutorState,
  state: MajaBehaviorState
): { emotion: MajaEmotionCategory; source: EmotionInferenceSource } {
  // 1. Jawne stany sesji i przerwania mają najwyższy priorytet
  if (tutorState === 'happy') return { emotion: 'happy', source: 'tutor_state' };
  if (tutorState === 'confused') return { emotion: 'uncertain', source: 'tutor_state' };
  if (tutorState === 'thinking' || tutorState === 'processing' || state === 'Thinking') {
    return { emotion: 'thinking', source: 'tutor_state' };
  }
  if (tutorState === 'interrupted') {
    return { emotion: 'surprised', source: 'tutor_state' };
  }

  const raw = (speechText || '').trim();
  const txt = raw.toLowerCase();
  if (!txt) {
    return { emotion: 'neutral', source: 'none' };
  }

  // 2. Wyjaśnienia poważne / analityczne / korygujące błąd nigdy nie wywołują przesadnego uśmiechu
  const isSeriousContext =
    /\b(uwaga|ważne|poważn|błąd|błęd|pomyłk|niestety|problem|trudn|ostrzeż|uważaj|twierdzeni|definicj|dowód|wzór|reguła|konsekwencj|egzamin|matur|nie wolno|musisz pamiętać|critical|serious|warning|mistake|error|proof|definition|important)\b/.test(
      txt
    );
  if (isSeriousContext) {
    return { emotion: 'serious', source: 'contextual_text' };
  }

  // 3. Zaskoczenie / zdumienie (wyraźne znaczniki, krótkotrwała reakcja)
  const isSurprised =
    /!\?|\?!/.test(raw) ||
    /\b(wow|jejku|naprawdę\?|serio\?|niesamowit|zdumiewając|nie może być|o rany|zaskakując|whoa|really\?|incredible|unbelievable)\b/.test(
      txt
    );
  if (isSurprised) {
    return { emotion: 'surprised', source: 'contextual_text' };
  }

  // 4. Autentycznie żartobliwy / radosny kontekst (szczery uśmiech lub lekki śmiech)
  const isHumorousOrJoyful =
    /\b(haha|hehe|hihi|żart|śmieszn|zabawn|uśmiał|hurra|rewelacj|fenomenaln|genialn)\b|[😂😄😆]/u.test(
      txt
    );
  if (isHumorousOrJoyful) {
    return { emotion: 'happy', source: 'contextual_text' };
  }

  // 5. Niepewność / wahanie w tekście
  const isUncertain =
    /\b(hmm|trudno powiedzieć|nie jestem pewn|chyba|może|zobaczmy czy|zastanówmy się|uncertain|not sure|perhaps)\b/.test(
      txt
    );
  if (isUncertain) {
    return { emotion: 'uncertain', source: 'contextual_text' };
  }

  // 6. Ciekawość / pytanie otwierające dyskusję
  if (
    raw.includes('?') ||
    /\b(dlaczego|jak myślisz|co sądzisz|ciekawe|zgadzasz|wyobraź|why|how|curious|wonder)\b/.test(txt)
  ) {
    return { emotion: 'curious', source: 'contextual_text' };
  }

  // 7. Ciepłe wsparcie i zachęta dla ucznia
  const isEncouraging =
    /\b(brawo|świetnie|świetny|bardzo dobrze|super robota|dasz radę|jesteś na dobrej drodze|gratulacje|witaj|cześć|miło|spokojnie|pomogę|great job|well done|you got this|welcome|glad)\b/.test(
      txt
    );
  if (isEncouraging) {
    return { emotion: 'warm', source: 'contextual_text' };
  }

  return { emotion: 'neutral', source: 'contextual_text' };
}

/**
 * Scentralizowany silnik ekspresji opartej na emocjach i kontekście rozmowy.
 * Zapewnia konserwatywną mimikę, naturalne wygaszanie uśmiechu i zaskoczenia,
 * brak ciągłego uśmiechu w spoczynku/poważnych tematach oraz koordynację postawy, oczu i gestów.
 */
export class MajaEmotionEngine {
  private elapsed = 0;
  private activeEmotion: MajaEmotionCategory = 'neutral';
  private lastSignalKey = '';
  private reactionHoldUntil = 0;
  private reactionStartedAt = 0;
  private reactionStrength = 0;

  private output: MajaEmotionOutput = {
    emotion: 'neutral',
    source: 'none',
    providerEmotionMetadataAvailable: false,
    reactionStrength: 0,
    gestureScale: 1,
    headPitchOffset: 0,
    headRollOffset: 0,
    eyePitchOffset: 0,
    eyeYawOffset: 0,
    expression: createEmptyExpression(),
  };

  public update(dtRaw: number, input: MajaEmotionInput, motionScale = 1): MajaEmotionOutput {
    const dt = clamp(dtRaw, 0.001, 0.05);
    const ms = clamp(motionScale, 0, 1);
    this.elapsed += dt;

    const inConversation =
      input.state === 'Listening' ||
      input.state === 'Speaking' ||
      input.state === 'Thinking' ||
      input.state === 'Reacting';

    const resolved = inConversation
      ? inferContextualEmotion(input.speechText, input.tutorState, input.state)
      : { emotion: 'neutral' as MajaEmotionCategory, source: 'none' as EmotionInferenceSource };

    const signalKey = `${resolved.emotion}:${(input.speechText || '').slice(0, 48)}:${input.tutorState}`;
    if (signalKey !== this.lastSignalKey) {
      this.lastSignalKey = signalKey;
      if (
        resolved.emotion === 'surprised' ||
        resolved.emotion === 'happy' ||
        resolved.emotion === 'warm'
      ) {
        this.reactionStartedAt = this.elapsed;
        this.reactionHoldUntil =
          this.elapsed +
          (resolved.emotion === 'surprised'
            ? 1.7
            : resolved.emotion === 'happy'
            ? 2.8
            : 2.3);
      }
    }

    // Czasowe wygaszanie silniejszych stanów emocjonalnych (szczególnie uśmiechu i zaskoczenia),
    // aby postać nie zastygała w ciągłym uśmiechu ani szoku.
    let finalEmotion = resolved.emotion;
    let smileDecayFactor = 1;
    let reactionPulse = 0;

    if (finalEmotion === 'surprised' || finalEmotion === 'happy' || finalEmotion === 'warm') {
      if (this.elapsed <= this.reactionHoldUntil) {
        const dur = Math.max(0.5, this.reactionHoldUntil - this.reactionStartedAt);
        const u = clamp((this.elapsed - this.reactionStartedAt) / dur, 0, 1);
        reactionPulse = Math.sin(Math.PI * Math.pow(u, 0.72));
        smileDecayFactor = u < 0.7 ? 1 : lerp(1, 0.15, (u - 0.7) / 0.3);
      } else {
        // Po wygaśnięciu impulsu emocjonalnego wracamy łagodnie do stanu neutralnego (brak ciągłego uśmiechu)
        if (finalEmotion === 'surprised') {
          finalEmotion = input.hasAudibleSpeech ? 'curious' : 'neutral';
        } else if (finalEmotion === 'happy' && !input.hasAudibleSpeech && input.tutorState !== 'happy') {
          finalEmotion = 'neutral';
        }
        smileDecayFactor = input.hasAudibleSpeech ? 0.25 : 0;
        reactionPulse = 0;
      }
    }

    if (finalEmotion !== this.activeEmotion) {
      this.activeEmotion = finalEmotion;
    }
    this.reactionStrength = damp(this.reactionStrength, reactionPulse, 7.5, dt);

    // Docelowe, powściągliwe wartości ekspresji, postawy, oczu i skali gestów
    let tgtSmile = 0;
    let tgtFrown = 0;
    let tgtDimple = 0;
    let tgtBrowInner = 0.025;
    let tgtBrowOuter = 0;
    let tgtBrowDown = 0;
    let tgtEyeSquint = 0.01;
    let tgtEyeWide = 0;
    let tgtCheekSquint = 0;
    const tgtNoseSneer = 0;

    let tgtGestureScale = 1.0;
    let tgtHeadPitchOff = 0;
    let tgtHeadRollOff = 0;
    let tgtEyePitchOff = 0;
    let tgtEyeYawOff = 0;

    const speechEnergyBoost = input.hasAudibleSpeech ? Math.max(0, input.audioEnergy - 0.14) * 0.22 : 0;

    switch (finalEmotion) {
      case 'happy': {
        tgtSmile = (input.hasAudibleSpeech ? 0.24 : 0.28) * smileDecayFactor;
        tgtDimple = 0.11 * smileDecayFactor;
        tgtCheekSquint = 0.14 * smileDecayFactor;
        tgtEyeSquint = 0.11 * smileDecayFactor;
        tgtBrowInner = 0.06 + speechEnergyBoost * 0.5;
        tgtBrowOuter = 0.04;
        tgtGestureScale = 1.15;
        tgtHeadRollOff = 0.025 * smileDecayFactor;
        break;
      }
      case 'warm': {
        tgtSmile = (input.hasAudibleSpeech ? 0.14 : 0.16) * smileDecayFactor;
        tgtDimple = 0.07 * smileDecayFactor;
        tgtCheekSquint = 0.07 * smileDecayFactor;
        tgtEyeSquint = 0.05 * smileDecayFactor;
        tgtBrowInner = 0.055 + speechEnergyBoost * 0.4;
        tgtGestureScale = 1.05;
        tgtHeadRollOff = 0.022 * smileDecayFactor;
        tgtHeadPitchOff = 0.01;
        break;
      }
      case 'surprised': {
        const p = Math.max(0.35, reactionPulse);
        tgtBrowInner = 0.22 * p;
        tgtBrowOuter = 0.2 * p;
        tgtEyeWide = 0.17 * p;
        tgtHeadPitchOff = -0.024 * p;
        tgtGestureScale = 1.1;
        break;
      }
      case 'curious': {
        tgtBrowInner = 0.11 + speechEnergyBoost * 0.45;
        tgtBrowOuter = 0.09;
        tgtEyeWide = 0.05;
        tgtHeadRollOff = 0.036;
        tgtHeadPitchOff = 0.012;
        tgtGestureScale = 1.02;
        break;
      }
      case 'serious': {
        // Koncentracja i powaga — wyraźny zakaz uśmiechu
        tgtSmile = 0;
        tgtDimple = 0;
        tgtCheekSquint = 0;
        tgtBrowInner = 0.035 + speechEnergyBoost * 0.35;
        tgtBrowDown = 0.055;
        tgtEyeSquint = 0.03;
        tgtGestureScale = 0.88;
        break;
      }
      case 'thinking': {
        tgtBrowInner = 0.22;
        tgtEyeSquint = 0.045;
        tgtHeadPitchOff = -0.02;
        tgtHeadRollOff = -0.022;
        tgtEyePitchOff = 0.045;
        tgtEyeYawOff = 0.04;
        tgtGestureScale = 0.82;
        break;
      }
      case 'uncertain': {
        tgtBrowInner = 0.12;
        tgtBrowDown = 0.16;
        tgtFrown = 0.045;
        tgtEyeSquint = 0.04;
        tgtHeadRollOff = 0.048;
        tgtEyeYawOff = -0.03;
        tgtGestureScale = 0.85;
        break;
      }
      case 'neutral':
      default: {
        tgtSmile = 0;
        tgtBrowInner = 0.025 + speechEnergyBoost;
        tgtEyeSquint = 0.015;
        tgtGestureScale = 1.0;
        break;
      }
    }

    const exp = this.output.expression;
    exp.mouthSmile = damp(exp.mouthSmile, tgtSmile * ms, 6.2, dt);
    exp.mouthFrown = damp(exp.mouthFrown, tgtFrown * ms, 6.2, dt);
    exp.mouthDimple = damp(exp.mouthDimple, tgtDimple * ms, 6.2, dt);
    exp.browInnerUp = damp(exp.browInnerUp, clamp(tgtBrowInner, 0, 0.36) * ms, 6.0, dt);
    exp.browOuterUp = damp(exp.browOuterUp, clamp(tgtBrowOuter, 0, 0.28) * ms, 6.0, dt);
    exp.browDown = damp(exp.browDown, clamp(tgtBrowDown, 0, 0.28) * ms, 6.0, dt);
    exp.eyeSquint = damp(exp.eyeSquint, clamp(tgtEyeSquint, 0, 0.24) * ms, 6.5, dt);
    exp.eyeWide = damp(exp.eyeWide, clamp(tgtEyeWide, 0, 0.26) * ms, 7.0, dt);
    exp.cheekSquint = damp(exp.cheekSquint, clamp(tgtCheekSquint, 0, 0.22) * ms, 6.2, dt);
    exp.noseSneer = damp(exp.noseSneer, tgtNoseSneer * ms, 7.0, dt);

    this.output.emotion = this.activeEmotion;
    this.output.source = resolved.source;
    this.output.reactionStrength = this.reactionStrength;
    this.output.gestureScale = damp(this.output.gestureScale, tgtGestureScale, 4.5, dt);
    this.output.headPitchOffset = damp(this.output.headPitchOffset, tgtHeadPitchOff * ms, 5.2, dt);
    this.output.headRollOffset = damp(this.output.headRollOffset, tgtHeadRollOff * ms, 5.2, dt);
    this.output.eyePitchOffset = damp(this.output.eyePitchOffset, tgtEyePitchOff * ms, 7.0, dt);
    this.output.eyeYawOffset = damp(this.output.eyeYawOffset, tgtEyeYawOff * ms, 7.0, dt);

    return this.output;
  }
}
