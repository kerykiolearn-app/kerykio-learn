import type { MajaBehaviorState } from './majaBehaviorController.ts';
import type {
  MajaEmotionCategory,
  MajaFacialExpressionTargets,
} from './majaCharacterController.ts';

export interface MajaEyeLidFollowTargets {
  lookUpLeft: number;
  lookUpRight: number;
  lookDownLeft: number;
  lookDownRight: number;
  lookInLeft: number;
  lookOutLeft: number;
  lookInRight: number;
  lookOutRight: number;
}

export interface MajaEyeAndMicroInput {
  state: MajaBehaviorState;
  emotion: MajaEmotionCategory;
  rawLeftEyePitch: number;
  rawLeftEyeYaw: number;
  rawRightEyePitch: number;
  rawRightEyeYaw: number;
  headPitch: number;
  headYaw: number;
  audioEnergy: number;
  hasAudibleSpeech: boolean;
  motionScale: number;
  baseExpression: MajaFacialExpressionTargets;
}

export interface MajaEyeAndMicroOutput {
  leftEyePitch: number;
  leftEyeYaw: number;
  rightEyePitch: number;
  rightEyeYaw: number;
  blink: number;
  eyeLidFollow: MajaEyeLidFollowTargets;
  expression: MajaFacialExpressionTargets;
  browOuterUpLeft: number;
  browOuterUpRight: number;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const damp = (cur: number, target: number, lambda: number, dt: number): number =>
  lerp(cur, target, 1 - Math.exp(-lambda * dt));

function asymmetricBlinkCurve(progress: number): number {
  const u = clamp(progress, 0, 1);
  const closeEnd = 0.36;
  if (u <= closeEnd) {
    const t = u / closeEnd;
    return Math.pow(Math.sin(t * (Math.PI / 2)), 0.85);
  }
  const t = (u - closeEnd) / (1 - closeEnd);
  return Math.pow(Math.cos(t * (Math.PI / 2)), 1.15);
}

/**
 * Scentralizowany silnik realistycznych oczu, zmiennego mrugania i mikro-ekspresji twarzy (Stage 7).
 * - Zapewnia nieregularne, biologiczne interwały mrugania (w tym okazjonalne podwójne mrugnięcia
 *   i łagodne mrugnięcia towarzyszące większym zmianom kierunku spojrzenia).
 * - Wygładza ruchy gałek ocznych, dodaje subtelny dryf fiksacyjny (brak martwego, nieruchomego wzroku)
 *   oraz napędza delikatne śledzenie powiek ARKit (`eyeLook*`).
 * - Generuje powściągliwe mikro-ekspresje brwi i okolic oczu bez przerysowania ani deformacji geometrii.
 */
export class MajaEyeAndMicroExpressionEngine {
  private elapsed = 0;
  private seed = 9187;

  // Variable natural blinking
  private nextBlinkAt = 1.45;
  private blinkProgress = -1;
  private blinkDuration = 0.15;
  private blinkDepth = 1.0;
  private pendingDoubleBlink = false;
  private lastBlinkCooldownUntil = 0;

  // Smooth gaze & transition tracking
  private smoothEyeLPitch = 0;
  private smoothEyeLYaw = 0;
  private smoothEyeRPitch = 0;
  private smoothEyeRYaw = 0;
  private prevRawYaw = 0;
  private prevState: MajaBehaviorState = 'Idle';
  private contactTransitionUntil = 0;

  // Subtle organic micro-expression nuances
  private nextMicroCueAt = 1.6;
  private microBrowInner = 0.015;
  private microBrowOuterL = 0.01;
  private microBrowOuterR = 0.008;
  private microSquint = 0.01;
  private microDimple = 0.01;

  private output: MajaEyeAndMicroOutput = {
    leftEyePitch: 0,
    leftEyeYaw: 0,
    rightEyePitch: 0,
    rightEyeYaw: 0,
    blink: 0,
    eyeLidFollow: {
      lookUpLeft: 0,
      lookUpRight: 0,
      lookDownLeft: 0,
      lookDownRight: 0,
      lookInLeft: 0,
      lookOutLeft: 0,
      lookInRight: 0,
      lookOutRight: 0,
    },
    expression: {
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
    },
    browOuterUpLeft: 0,
    browOuterUpRight: 0,
  };

  private nextRand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 0xffffffff;
  }

  private randRange(min: number, max: number): number {
    return min + this.nextRand() * (max - min);
  }

  private sampleNonPeriodicBlinkInterval(state: MajaBehaviorState): number {
    // Mix of skewed short/medium/long pauses so blinks never fall into a metronomic period
    const u1 = this.nextRand();
    const u2 = this.nextRand();
    const base = state === 'Listening' ? 2.1 : state === 'Speaking' ? 1.85 : 2.35;
    const spread = state === 'Idle' ? 4.1 : 3.4;
    return base + Math.pow(u1, 1.45) * spread + u2 * 0.55;
  }

  public update(dtRaw: number, input: MajaEyeAndMicroInput): MajaEyeAndMicroOutput {
    const dt = clamp(dtRaw, 0.001, 0.05);
    const ms = clamp(input.motionScale, 0, 1);
    this.elapsed += dt;

    // Detect transition into user-focused state for smooth eye-contact convergence
    if (
      this.prevState !== input.state &&
      (input.state === 'Listening' ||
        input.state === 'ReturningToNeutral' ||
        (input.state === 'Speaking' && this.prevState === 'Idle'))
    ) {
      this.contactTransitionUntil = this.elapsed + 0.55;
    }
    this.prevState = input.state;

    // 1. Variable biological blinking (including occasional gaze-shift & double blinks)
    const rawYawJump = Math.abs(input.rawLeftEyeYaw - this.prevRawYaw);
    this.prevRawYaw = input.rawLeftEyeYaw;
    const saccadeBlinkTrigger =
      rawYawJump > 0.065 &&
      this.elapsed >= this.lastBlinkCooldownUntil &&
      this.blinkProgress < 0 &&
      this.nextRand() < 0.35;

    let blinkVal = 0;
    if (ms > 0) {
      if ((this.elapsed >= this.nextBlinkAt || saccadeBlinkTrigger) && this.blinkProgress < 0) {
        this.blinkProgress = 0;
        this.blinkDuration = this.pendingDoubleBlink
          ? this.randRange(0.115, 0.14)
          : this.randRange(0.135, 0.185);
        this.blinkDepth = this.pendingDoubleBlink
          ? this.randRange(0.84, 0.96)
          : input.state === 'Listening' && this.nextRand() < 0.2
          ? this.randRange(0.68, 0.85)
          : 1.0;

        if (!this.pendingDoubleBlink && this.nextRand() < 0.16) {
          this.pendingDoubleBlink = true;
          this.nextBlinkAt = this.elapsed + this.blinkDuration + this.randRange(0.14, 0.24);
        } else {
          this.pendingDoubleBlink = false;
          this.nextBlinkAt = this.elapsed + this.sampleNonPeriodicBlinkInterval(input.state);
        }
        this.lastBlinkCooldownUntil = this.elapsed + 0.45;
      }

      if (this.blinkProgress >= 0) {
        this.blinkProgress += dt / Math.max(0.08, this.blinkDuration);
        if (this.blinkProgress >= 1) {
          this.blinkProgress = -1;
          blinkVal = 0;
        } else {
          blinkVal = asymmetricBlinkCurve(this.blinkProgress) * this.blinkDepth * ms;
        }
      }
    } else {
      this.blinkProgress = -1;
      blinkVal = 0;
    }
    this.output.blink = clamp(blinkVal, 0, 1);

    // 2. Coordinated smooth eye movements + subtle fixation life (never dead/motionless)
    const fixationDriftYaw =
      (Math.sin(this.elapsed * 1.13) * 0.0055 + Math.sin(this.elapsed * 2.41 + 0.8) * 0.004) * ms;
    const fixationDriftPitch =
      (Math.cos(this.elapsed * 0.97) * 0.004 + Math.sin(this.elapsed * 1.89 + 0.3) * 0.003) * ms;

    const transitioningContact = this.elapsed < this.contactTransitionUntil;
    const contactWeight = transitioningContact ? 0.55 : 1.0;

    // Gentle vestibulo-ocular coordination: if head yaws gently away during conversation,
    // eyes subtly favor staying aligned toward the listener unless intentionally glancing aside.
    const vorYawAssist =
      input.state === 'Listening' || input.state === 'Speaking'
        ? clamp(-input.headYaw * 0.14, -0.025, 0.025)
        : 0;

    const tgtLPitch = clamp(
      input.rawLeftEyePitch * contactWeight + fixationDriftPitch,
      -0.13,
      0.13
    );
    const tgtRPitch = clamp(
      input.rawRightEyePitch * contactWeight + fixationDriftPitch,
      -0.13,
      0.13
    );
    const tgtLYaw = clamp(
      (input.rawLeftEyeYaw + vorYawAssist) * contactWeight + fixationDriftYaw + 0.002 * ms,
      -0.17,
      0.17
    );
    const tgtRYaw = clamp(
      (input.rawRightEyeYaw + vorYawAssist) * contactWeight + fixationDriftYaw - 0.002 * ms,
      -0.17,
      0.17
    );

    const gazeLambda = transitioningContact ? 6.8 : 9.4;
    this.smoothEyeLPitch = damp(this.smoothEyeLPitch, tgtLPitch, gazeLambda, dt);
    this.smoothEyeLYaw = damp(this.smoothEyeLYaw, tgtLYaw, gazeLambda, dt);
    this.smoothEyeRPitch = damp(this.smoothEyeRPitch, tgtRPitch, gazeLambda, dt);
    this.smoothEyeRYaw = damp(this.smoothEyeRYaw, tgtRYaw, gazeLambda, dt);

    this.output.leftEyePitch = this.smoothEyeLPitch;
    this.output.leftEyeYaw = this.smoothEyeLYaw;
    this.output.rightEyePitch = this.smoothEyeRPitch;
    this.output.rightEyeYaw = this.smoothEyeRYaw;

    // 3. Subtle eyelid gaze-follow targets for existing ARKit `eyeLook*` blend shapes
    const lidFollowMask = (1 - this.output.blink * 0.85) * ms;
    const avgPitch = (this.smoothEyeLPitch + this.smoothEyeRPitch) * 0.5;
    const lookDownAmt = clamp(Math.max(0, avgPitch) * 1.45 * lidFollowMask, 0, 0.24);
    const lookUpAmt = clamp(Math.max(0, -avgPitch) * 1.45 * lidFollowMask, 0, 0.24);
    // In glTF character space: yaw > 0 looks toward character's left (LeftEye abducts Out, RightEye adducts In)
    const lOut = clamp(Math.max(0, this.smoothEyeLYaw) * 1.15 * lidFollowMask, 0, 0.2);
    const lIn = clamp(Math.max(0, -this.smoothEyeLYaw) * 1.15 * lidFollowMask, 0, 0.2);
    const rIn = clamp(Math.max(0, this.smoothEyeRYaw) * 1.15 * lidFollowMask, 0, 0.2);
    const rOut = clamp(Math.max(0, -this.smoothEyeRYaw) * 1.15 * lidFollowMask, 0, 0.2);

    this.output.eyeLidFollow.lookDownLeft = lookDownAmt;
    this.output.eyeLidFollow.lookDownRight = lookDownAmt;
    this.output.eyeLidFollow.lookUpLeft = lookUpAmt;
    this.output.eyeLidFollow.lookUpRight = lookUpAmt;
    this.output.eyeLidFollow.lookOutLeft = lOut;
    this.output.eyeLidFollow.lookInLeft = lIn;
    this.output.eyeLidFollow.lookInRight = rIn;
    this.output.eyeLidFollow.lookOutRight = rOut;

    // 4. Subtle eyebrow & facial micro-expressions coordinated with speech/emotion
    if (this.elapsed >= this.nextMicroCueAt) {
      const conversational = input.state === 'Speaking' || input.state === 'Listening';
      const innerSpan = input.emotion === 'serious' ? 0.025 : conversational ? 0.055 : 0.04;
      this.microBrowInner = this.randRange(0.005, innerSpan);
      const asymBias = this.randRange(-0.014, 0.018);
      const baseOuter = conversational ? this.randRange(0.005, 0.045) : this.randRange(0, 0.025);
      this.microBrowOuterL = clamp(baseOuter + asymBias, 0, 0.065);
      this.microBrowOuterR = clamp(baseOuter - asymBias * 0.65, 0, 0.065);
      this.microSquint = this.randRange(0.008, conversational ? 0.04 : 0.025);
      this.microDimple = input.emotion === 'serious' ? 0 : this.randRange(0, 0.025);
      this.nextMicroCueAt = this.elapsed + this.randRange(1.7, 4.1);
    }

    const base = input.baseExpression;
    const speechAccent =
      input.hasAudibleSpeech && input.audioEnergy > 0.14
        ? clamp((input.audioEnergy - 0.14) * 0.12, 0, 0.08)
        : 0;

    const tgtBrowInner = clamp(base.browInnerUp + (this.microBrowInner + speechAccent) * ms, 0, 0.36);
    const tgtBrowOuterL = clamp(base.browOuterUp + (this.microBrowOuterL + speechAccent * 0.6) * ms, 0, 0.28);
    const tgtBrowOuterR = clamp(base.browOuterUp + (this.microBrowOuterR + speechAccent * 0.6) * ms, 0, 0.28);
    const tgtSquint = clamp(base.eyeSquint + (this.microSquint + this.output.blink * 0.06) * ms, 0, 0.24);
    const tgtCheek = clamp(base.cheekSquint + this.output.blink * 0.03 * ms, 0, 0.22);
    const tgtDimple = clamp(base.mouthDimple + this.microDimple * ms, 0, 0.2);

    const exp = this.output.expression;
    exp.mouthSmile = base.mouthSmile;
    exp.mouthFrown = base.mouthFrown;
    exp.mouthDimple = damp(exp.mouthDimple, tgtDimple, 6.2, dt);
    exp.browInnerUp = damp(exp.browInnerUp, tgtBrowInner, 6.0, dt);
    exp.browOuterUp = damp(exp.browOuterUp, (tgtBrowOuterL + tgtBrowOuterR) * 0.5, 6.0, dt);
    exp.browDown = base.browDown;
    exp.eyeSquint = damp(exp.eyeSquint, tgtSquint, 7.5, dt);
    exp.eyeWide = base.eyeWide;
    exp.cheekSquint = damp(exp.cheekSquint, tgtCheek, 7.5, dt);
    exp.noseSneer = base.noseSneer;

    this.output.browOuterUpLeft = damp(this.output.browOuterUpLeft, tgtBrowOuterL, 6.0, dt);
    this.output.browOuterUpRight = damp(this.output.browOuterUpRight, tgtBrowOuterR, 6.0, dt);

    return this.output;
  }
}
