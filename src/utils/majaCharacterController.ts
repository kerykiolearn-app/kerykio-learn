import type { TutorState } from '../types/index.ts';
import {
  MajaBehaviorController,
  type ArmPoseTargets,
  type MajaBehaviorState,
} from './majaBehaviorController.ts';
import {
  MajaFullBodyBrain,
  type LegPoseTargets,
  type SpeechIntent,
} from './majaFullBodyBrain.ts';
import { MajaHeadOnlyController } from './majaHeadOnlyProfile.ts';
import { MajaEmotionEngine } from './majaEmotionEngine.ts';
import {
  MajaEyeAndMicroExpressionEngine,
  type MajaEyeLidFollowTargets,
} from './majaEyeAndMicroExpressionEngine.ts';

export type { MajaBehaviorState, ArmPoseTargets, LegPoseTargets, SpeechIntent, MajaEyeLidFollowTargets };

export type MajaPresentationMode = 'silhouette1' | 'silhouette2' | 'headOnly';

export type MajaEmotionCategory =
  | 'neutral'
  | 'warm'
  | 'happy'
  | 'curious'
  | 'surprised'
  | 'serious'
  | 'thinking'
  | 'uncertain';

export interface MajaFacialExpressionTargets {
  mouthSmile: number;
  mouthFrown: number;
  mouthDimple: number;
  browInnerUp: number;
  browOuterUp: number;
  browDown: number;
  eyeSquint: number;
  eyeWide: number;
  cheekSquint: number;
  noseSneer: number;
}

export interface MajaCharacterInput {
  tutorState: TutorState;
  hasAudibleSpeech: boolean;
  audioEnergy: number;
  speechText?: string;
  isUserDragging: boolean;
  isReturningFromDrag: boolean;
  motionScale: number;
}

export interface MajaFullBodyTransform {
  stageX: number;
  stageZ: number;
  bodyYaw: number;
  hipX: number;
  hipY: number;
  hipZ: number;
  hipPitch: number;
  hipYaw: number;
  hipRoll: number;
  leftLeg: LegPoseTargets;
  rightLeg: LegPoseTargets;
}

export interface MajaCharacterPoseFrame {
  state: MajaBehaviorState;
  previousState: MajaBehaviorState;
  stateBlend: number;
  presentationMode: MajaPresentationMode;
  emotion: MajaEmotionCategory;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;
  leftEyePitch: number;
  leftEyeYaw: number;
  rightEyePitch: number;
  rightEyeYaw: number;
  blink: number;
  eyeLidFollow?: MajaEyeLidFollowTargets;
  browOuterUpLeft?: number;
  browOuterUpRight?: number;
  breathChest: number;
  breathShoulder: number;
  expression: MajaFacialExpressionTargets;
  leftArm?: ArmPoseTargets;
  rightArm?: ArmPoseTargets;
  fullBody?: MajaFullBodyTransform;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const damp = (cur: number, target: number, lambda: number, dt: number): number =>
  lerp(cur, target, 1 - Math.exp(-lambda * dt));
const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

const createNeutralExpression = (): MajaFacialExpressionTargets => ({
  mouthSmile: 0,
  mouthFrown: 0,
  mouthDimple: 0,
  browInnerUp: 0.03,
  browOuterUp: 0,
  browDown: 0,
  eyeSquint: 0,
  eyeWide: 0,
  cheekSquint: 0,
  noseSneer: 0,
});

/**
 * Jednolita funkcja wyznaczania aktywnego stanu zachowania postaci we wszystkich 3 trybach prezentacji.
 */
export function resolveCharacterState(
  input: MajaCharacterInput,
  inReturningHold: boolean
): MajaBehaviorState {
  if (input.isUserDragging) return 'UserInteraction';
  if (input.isReturningFromDrag || inReturningHold) return 'ReturningToNeutral';
  if (input.hasAudibleSpeech || input.tutorState === 'speaking') return 'Speaking';
  if (
    input.tutorState === 'happy' ||
    input.tutorState === 'confused' ||
    input.tutorState === 'interrupted'
  ) {
    return 'Reacting';
  }
  if (input.tutorState === 'thinking' || input.tutorState === 'processing') return 'Thinking';
  if (input.tutorState === 'listening' || input.tutorState === 'connected') return 'Listening';
  return 'Idle';
}

/**
 * Scentralizowany kontroler zachowania 3D dla Mayi.
 * Koordynuje stan konwersacyjny, płynne przejścia między stanami, głowę, oczy, mimikę,
 * ramiona i postawę ciała we wszystkich 3 trybach prezentacji (Sylwetka 1, Sylwetka 2, Sama głowa),
 * pozostawiając lip-sync w Priorytecie 1 niezależnym i nienaruszonym.
 */
export class MajaCharacterController {
  private readonly presentationMode: MajaPresentationMode;
  private readonly portraitDelegate: MajaBehaviorController | null;
  private readonly fullBodyDelegate: MajaFullBodyBrain | null;
  private readonly headOnlyDelegate: MajaHeadOnlyController | null;
  private readonly emotionEngine = new MajaEmotionEngine();
  private readonly eyeAndMicroEngine = new MajaEyeAndMicroExpressionEngine();

  private state: MajaBehaviorState = 'Idle';
  private previousState: MajaBehaviorState = 'Idle';
  private stateBlend = 1;
  private paused = false;
  private elapsed = 0;
  private returningToNeutralUntil = 0;

  private frame: MajaCharacterPoseFrame = {
    state: 'Idle',
    previousState: 'Idle',
    stateBlend: 1,
    presentationMode: 'silhouette1',
    emotion: 'neutral',
    headPitch: 0,
    headYaw: 0,
    headRoll: 0,
    spinePitch: 0,
    spineYaw: 0,
    spineRoll: 0,
    leftEyePitch: 0,
    leftEyeYaw: 0,
    rightEyePitch: 0,
    rightEyeYaw: 0,
    blink: 0,
    breathChest: 0,
    breathShoulder: 0,
    expression: createNeutralExpression(),
  };

  constructor(presentationMode: MajaPresentationMode = 'silhouette1') {
    this.presentationMode = presentationMode;
    this.frame.presentationMode = presentationMode;

    if (presentationMode === 'silhouette2') {
      this.fullBodyDelegate = new MajaFullBodyBrain();
      this.portraitDelegate = null;
      this.headOnlyDelegate = null;
    } else if (presentationMode === 'headOnly') {
      this.headOnlyDelegate = new MajaHeadOnlyController();
      this.portraitDelegate = null;
      this.fullBodyDelegate = null;
    } else {
      this.portraitDelegate = new MajaBehaviorController();
      this.fullBodyDelegate = null;
      this.headOnlyDelegate = null;
    }
  }

  public getPresentationMode(): MajaPresentationMode {
    return this.presentationMode;
  }

  public getState(): MajaBehaviorState {
    return this.state;
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public pause(): void {
    this.paused = true;
    this.portraitDelegate?.pause();
    this.fullBodyDelegate?.pause();
    this.headOnlyDelegate?.pause();
  }

  public resume(): void {
    this.paused = false;
    this.portraitDelegate?.resume();
    this.fullBodyDelegate?.resume();
    this.headOnlyDelegate?.resume();
  }

  public dispose(): void {
    this.paused = true;
    this.portraitDelegate?.dispose();
    this.fullBodyDelegate?.dispose();
    this.headOnlyDelegate?.dispose();
  }

  public update(dtRaw: number, input: MajaCharacterInput): MajaCharacterPoseFrame {
    const dt = clamp(dtRaw, 0.001, 0.05);
    if (this.paused) {
      return this.frame;
    }

    this.elapsed += dt;
    const ms = clamp(input.motionScale, 0, 1);

    if (this.state === 'UserInteraction' && !input.isUserDragging) {
      this.returningToNeutralUntil = this.elapsed + 0.55;
    }

    const inReturningHold =
      this.elapsed < this.returningToNeutralUntil &&
      !input.hasAudibleSpeech &&
      input.tutorState !== 'speaking';
    const nextState = resolveCharacterState(input, inReturningHold);

    if (nextState !== this.state) {
      this.previousState = this.state;
      this.state = nextState;
      this.stateBlend = 0;
    }

    if (this.stateBlend < 1) {
      // Łagodne wygładzanie wejścia w nowy stan (brak skokowych przejść)
      this.stateBlend = Math.min(1, this.stateBlend + dt / 0.42);
    }

    const blendAlpha = easeInOutCubic(this.stateBlend);
    const activeBlend = lerp(0.75, 1.0, blendAlpha);

    let rawHeadPitch = 0;
    let rawHeadYaw = 0;
    let rawHeadRoll = 0;
    let rawSpinePitch = 0;
    let rawSpineYaw = 0;
    let rawSpineRoll = 0;
    let rawEyeLPitch = 0;
    let rawEyeLYaw = 0;
    let rawEyeRPitch = 0;
    let rawEyeRYaw = 0;
    let rawBreathChest = 0;
    let rawBreathShoulder = 0;
    let headOnlyExpr: MajaFacialExpressionTargets | null = null;

    const emotionOut = this.emotionEngine.update(
      dt,
      {
        state: this.state,
        tutorState: input.tutorState,
        speechText: input.speechText,
        hasAudibleSpeech: input.hasAudibleSpeech,
        audioEnergy: input.audioEnergy,
      },
      ms
    );
    const modulatedEnergy = clamp(input.audioEnergy * emotionOut.gestureScale, 0, 1);

    if (this.fullBodyDelegate) {
      const fb = this.fullBodyDelegate.update(dt, {
        tutorState: input.tutorState,
        hasAudibleSpeech: input.hasAudibleSpeech,
        audioEnergy: modulatedEnergy,
        speechText: input.speechText,
        isUserDragging: input.isUserDragging,
        isReturningFromDrag: input.isReturningFromDrag || this.state === 'ReturningToNeutral',
        motionScale: input.motionScale,
      });

      rawHeadPitch = fb.headPitch;
      rawHeadYaw = fb.headYaw;
      rawHeadRoll = fb.headRoll;
      rawSpinePitch = fb.spinePitch;
      rawSpineYaw = fb.spineYaw;
      rawSpineRoll = fb.spineRoll;
      rawEyeLPitch = fb.leftEyePitch;
      rawEyeLYaw = fb.leftEyeYaw;
      rawEyeRPitch = fb.rightEyePitch;
      rawEyeRYaw = fb.rightEyeYaw;
      rawBreathChest = fb.breathChest;
      rawBreathShoulder = fb.breathShoulder;

      this.frame.leftArm = fb.leftArm;
      this.frame.rightArm = fb.rightArm;
      this.frame.fullBody = {
        stageX: fb.stageX,
        stageZ: fb.stageZ,
        bodyYaw: fb.bodyYaw,
        hipX: fb.hipX,
        hipY: fb.hipY,
        hipZ: fb.hipZ,
        hipPitch: fb.hipPitch,
        hipYaw: fb.hipYaw,
        hipRoll: fb.hipRoll,
        leftLeg: fb.leftLeg,
        rightLeg: fb.rightLeg,
      };
    } else if (this.headOnlyDelegate) {
      const ho = this.headOnlyDelegate.update(dt, this.state, {
        ...input,
        audioEnergy: modulatedEnergy,
      });
      rawHeadPitch = ho.headPitch;
      rawHeadYaw = ho.headYaw;
      rawHeadRoll = ho.headRoll;
      rawSpinePitch = ho.spinePitch;
      rawSpineYaw = ho.spineYaw;
      rawSpineRoll = ho.spineRoll;
      rawEyeLPitch = ho.leftEyePitch;
      rawEyeLYaw = ho.leftEyeYaw;
      rawEyeRPitch = ho.rightEyePitch;
      rawEyeRYaw = ho.rightEyeYaw;
      rawBreathChest = ho.breathChest;
      rawBreathShoulder = ho.breathShoulder;
      headOnlyExpr = ho.expression;

      this.frame.leftArm = undefined;
      this.frame.rightArm = undefined;
      this.frame.fullBody = undefined;
    } else if (this.portraitDelegate) {
      const portrait = this.portraitDelegate.update(dt, {
        tutorState: input.tutorState,
        hasAudibleSpeech: input.hasAudibleSpeech,
        audioEnergy: modulatedEnergy,
        speechText: input.speechText,
        isUserDragging: input.isUserDragging,
        isReturningFromDrag: input.isReturningFromDrag || this.state === 'ReturningToNeutral',
        motionScale: input.motionScale,
      });

      rawHeadPitch = portrait.headPitch;
      rawHeadYaw = portrait.headYaw;
      rawHeadRoll = portrait.headRoll;
      rawSpinePitch = portrait.spinePitch;
      rawSpineYaw = portrait.spineYaw;
      rawSpineRoll = portrait.spineRoll;
      rawEyeLPitch = portrait.leftEyePitch;
      rawEyeLYaw = portrait.leftEyeYaw;
      rawEyeRPitch = portrait.rightEyePitch;
      rawEyeRYaw = portrait.rightEyeYaw;
      rawBreathChest = portrait.breathChest;
      rawBreathShoulder = portrait.breathShoulder;

      this.frame.leftArm = portrait.leftArm;
      this.frame.rightArm = portrait.rightArm;
      this.frame.fullBody = undefined;
    }

    // Wpływ kontekstowych emocji na postawę głowy i kierunek spojrzenia
    rawHeadPitch += emotionOut.headPitchOffset;
    rawHeadRoll += emotionOut.headRollOffset;
    rawEyeLPitch += emotionOut.eyePitchOffset;
    rawEyeLYaw += emotionOut.eyeYawOffset;
    rawEyeRPitch += emotionOut.eyePitchOffset;
    rawEyeRYaw += emotionOut.eyeYawOffset;

    // Spójne wygładzanie przejść głowy i tułowia w kontrolerze nadrzędnym
    const rotLambda = this.state === 'ReturningToNeutral' ? 5.2 : 10.5;
    this.frame.state = this.state;
    this.frame.previousState = this.previousState;
    this.frame.stateBlend = this.stateBlend;
    this.frame.emotion = emotionOut.emotion;
    this.frame.headPitch = damp(this.frame.headPitch, rawHeadPitch * activeBlend, rotLambda, dt);
    this.frame.headYaw = damp(this.frame.headYaw, rawHeadYaw * activeBlend, rotLambda, dt);
    this.frame.headRoll = damp(this.frame.headRoll, rawHeadRoll * activeBlend, rotLambda, dt);
    this.frame.spinePitch = damp(this.frame.spinePitch, rawSpinePitch * activeBlend, rotLambda, dt);
    this.frame.spineYaw = damp(this.frame.spineYaw, rawSpineYaw * activeBlend, rotLambda, dt);
    this.frame.spineRoll = damp(this.frame.spineRoll, rawSpineRoll * activeBlend, rotLambda, dt);
    this.frame.breathChest = rawBreathChest;
    this.frame.breathShoulder = rawBreathShoulder;

    // Warstwa bazowa wyrazu z silnika emocji
    const emoExp = emotionOut.expression;
    const inNeutralHeadWait = Boolean(headOnlyExpr) && emotionOut.emotion === 'neutral' && this.state === 'Idle';
    const mergedBaseExpr: MajaFacialExpressionTargets = {
      browInnerUp: inNeutralHeadWait && headOnlyExpr
        ? Math.max(emoExp.browInnerUp, headOnlyExpr.browInnerUp)
        : emoExp.browInnerUp,
      browOuterUp: inNeutralHeadWait && headOnlyExpr
        ? Math.max(emoExp.browOuterUp, headOnlyExpr.browOuterUp)
        : emoExp.browOuterUp,
      browDown: emoExp.browDown,
      mouthSmile: emoExp.mouthSmile,
      mouthFrown: emoExp.mouthFrown,
      mouthDimple: inNeutralHeadWait && headOnlyExpr
        ? Math.max(emoExp.mouthDimple, headOnlyExpr.mouthDimple)
        : emoExp.mouthDimple,
      eyeSquint: inNeutralHeadWait && headOnlyExpr
        ? Math.max(emoExp.eyeSquint, headOnlyExpr.eyeSquint)
        : emoExp.eyeSquint,
      eyeWide: emoExp.eyeWide,
      cheekSquint: emoExp.cheekSquint,
      noseSneer: emoExp.noseSneer,
    };

    // Scentralizowana warstwa oczu, zmiennego mrugania i mikro-ekspresji (Stage 7)
    const eyeMicro = this.eyeAndMicroEngine.update(dt, {
      state: this.state,
      emotion: emotionOut.emotion,
      rawLeftEyePitch: rawEyeLPitch,
      rawLeftEyeYaw: rawEyeLYaw,
      rawRightEyePitch: rawEyeRPitch,
      rawRightEyeYaw: rawEyeRYaw,
      headPitch: this.frame.headPitch,
      headYaw: this.frame.headYaw,
      audioEnergy: input.audioEnergy,
      hasAudibleSpeech: input.hasAudibleSpeech,
      motionScale: ms,
      baseExpression: mergedBaseExpr,
    });

    this.frame.leftEyePitch = eyeMicro.leftEyePitch;
    this.frame.leftEyeYaw = eyeMicro.leftEyeYaw;
    this.frame.rightEyePitch = eyeMicro.rightEyePitch;
    this.frame.rightEyeYaw = eyeMicro.rightEyeYaw;
    this.frame.blink = eyeMicro.blink;
    this.frame.eyeLidFollow = eyeMicro.eyeLidFollow;
    this.frame.browOuterUpLeft = eyeMicro.browOuterUpLeft;
    this.frame.browOuterUpRight = eyeMicro.browOuterUpRight;

    const exp = this.frame.expression;
    exp.browInnerUp = eyeMicro.expression.browInnerUp;
    exp.browOuterUp = eyeMicro.expression.browOuterUp;
    exp.browDown = eyeMicro.expression.browDown;
    exp.mouthSmile = eyeMicro.expression.mouthSmile;
    exp.mouthFrown = eyeMicro.expression.mouthFrown;
    exp.mouthDimple = eyeMicro.expression.mouthDimple;
    exp.eyeSquint = eyeMicro.expression.eyeSquint;
    exp.eyeWide = eyeMicro.expression.eyeWide;
    exp.cheekSquint = eyeMicro.expression.cheekSquint;
    exp.noseSneer = eyeMicro.expression.noseSneer;

    return this.frame;
  }
}
