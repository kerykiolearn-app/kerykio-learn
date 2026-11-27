import type { TutorState } from '../types/index.ts';
import type { ArmPoseTargets, FingerCurlState } from './majaBehaviorController.ts';

export type SpeechIntent =
  | 'greeting'
  | 'explaining'
  | 'question'
  | 'encouraging'
  | 'thinking'
  | 'casual';

export type FullBodyActivity =
  | 'weightShiftStance'
  | 'walkWaypoint'
  | 'turnAndSurvey'
  | 'upperBodyStretch'
  | 'legStepStretch'
  | 'torsoTwistReset'
  | 'speakingWalk'
  | 'speakingGesture'
  | 'listening'
  | 'thinking';

export interface LegPoseTargets {
  thighPitch: number;
  thighOut: number;
  thighYaw: number;
  kneeBend: number;
  anklePitch: number;
  ankleRoll: number;
  toePitch: number;
}

export interface FullBodyPoseFrame {
  currentBehavior: FullBodyActivity;
  currentSpeechIntent: SpeechIntent;
  stageX: number;
  stageZ: number;
  bodyYaw: number;
  hipX: number;
  hipY: number;
  hipZ: number;
  hipPitch: number;
  hipYaw: number;
  hipRoll: number;
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  leftEyePitch: number;
  leftEyeYaw: number;
  rightEyePitch: number;
  rightEyeYaw: number;
  blink: number;
  breathChest: number;
  breathShoulder: number;
  smileBoost: number;
  leftArm: ArmPoseTargets;
  rightArm: ArmPoseTargets;
  leftLeg: LegPoseTargets;
  rightLeg: LegPoseTargets;
}

export interface FullBodyBrainInput {
  tutorState: TutorState;
  hasAudibleSpeech: boolean;
  audioEnergy: number;
  speechText?: string;
  isUserDragging: boolean;
  isReturningFromDrag: boolean;
  motionScale: number;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const damp = (cur: number, target: number, lambda: number, dt: number): number =>
  lerp(cur, target, 1 - Math.exp(-lambda * dt));
const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

function dampAngle(cur: number, target: number, lambda: number, dt: number): number {
  let diff = ((target - cur + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return cur + diff * (1 - Math.exp(-lambda * dt));
}

function gestureBellEnvelope(progress: number): number {
  const u = clamp(progress, 0, 1);
  if (u <= 0 || u >= 1) return 0;
  return Math.pow(Math.sin(Math.PI * Math.pow(u, 0.82)), 1.08);
}

const RELAXED_FINGERS: FingerCurlState = {
  thumb: 0.18,
  index: 0.22,
  middle: 0.28,
  ring: 0.34,
  pinky: 0.4,
};

const OPEN_PALM_FINGERS: FingerCurlState = {
  thumb: 0.08,
  index: 0.09,
  middle: 0.12,
  ring: 0.16,
  pinky: 0.2,
};

const createHangingArm = (): ArmPoseTargets => ({
  shoulderLift: 0,
  armForward: 0,
  armOut: 0.015,
  foreArmBend: 0.06,
  foreArmInward: 0,
  foreArmTwist: 0,
  wristPitch: -0.02,
  wristYaw: 0,
  wristRoll: 0,
  fingers: { ...RELAXED_FINGERS },
});

const createNeutralLeg = (): LegPoseTargets => ({
  thighPitch: 0,
  thighOut: 0.02,
  thighYaw: 0.025,
  kneeBend: 0.03,
  anklePitch: 0,
  ankleRoll: 0,
  toePitch: 0,
});

function dampArm(cur: ArmPoseTargets, tgt: ArmPoseTargets, lambda: number, dt: number): void {
  cur.shoulderLift = damp(cur.shoulderLift, tgt.shoulderLift, lambda, dt);
  cur.armForward = damp(cur.armForward, tgt.armForward, lambda, dt);
  cur.armOut = damp(cur.armOut, tgt.armOut, lambda, dt);
  cur.foreArmBend = damp(cur.foreArmBend, tgt.foreArmBend, lambda * 1.1, dt);
  cur.foreArmInward = damp(cur.foreArmInward, tgt.foreArmInward, lambda, dt);
  cur.foreArmTwist = damp(cur.foreArmTwist, tgt.foreArmTwist, lambda, dt);
  cur.wristPitch = damp(cur.wristPitch, tgt.wristPitch, lambda * 0.9, dt);
  cur.wristYaw = damp(cur.wristYaw, tgt.wristYaw, lambda * 0.9, dt);
  cur.wristRoll = damp(cur.wristRoll, tgt.wristRoll, lambda * 0.9, dt);
  cur.fingers.thumb = damp(cur.fingers.thumb, tgt.fingers.thumb, lambda * 1.15, dt);
  cur.fingers.index = damp(cur.fingers.index, tgt.fingers.index, lambda * 1.15, dt);
  cur.fingers.middle = damp(cur.fingers.middle, tgt.fingers.middle, lambda * 1.15, dt);
  cur.fingers.ring = damp(cur.fingers.ring, tgt.fingers.ring, lambda * 1.15, dt);
  cur.fingers.pinky = damp(cur.fingers.pinky, tgt.fingers.pinky, lambda * 1.15, dt);
}

function dampLeg(cur: LegPoseTargets, tgt: LegPoseTargets, lambda: number, dt: number): void {
  cur.thighPitch = damp(cur.thighPitch, tgt.thighPitch, lambda, dt);
  cur.thighOut = damp(cur.thighOut, tgt.thighOut, lambda, dt);
  cur.thighYaw = damp(cur.thighYaw, tgt.thighYaw, lambda, dt);
  cur.kneeBend = damp(cur.kneeBend, tgt.kneeBend, lambda * 1.1, dt);
  cur.anklePitch = damp(cur.anklePitch, tgt.anklePitch, lambda * 1.1, dt);
  cur.ankleRoll = damp(cur.ankleRoll, tgt.ankleRoll, lambda, dt);
  cur.toePitch = damp(cur.toePitch, tgt.toePitch, lambda * 1.15, dt);
}

export function classifySpeechIntent(text: string | undefined, tutorState: TutorState): SpeechIntent {
  if (tutorState === 'thinking') return 'thinking';
  if (tutorState === 'happy') return 'encouraging';
  if (tutorState === 'confused') return 'question';

  const normalized = (text || '').trim().toLowerCase();
  if (!normalized) return 'casual';

  if (/\b(cześć|czesc|hej|witaj|dzień dobry|dzien dobry|miło|hello|hi|welcome)\b/.test(normalized)) {
    return 'greeting';
  }
  if (/\b(brawo|świetnie|swietnie|super|doskonale|idealnie|gratulacje|dobra robota|awesome|great)\b/.test(normalized)) {
    return 'encouraging';
  }
  if (
    normalized.includes('?') ||
    /\b(jak myślisz|czy |dlaczego|co sądzisz|pamiętasz|zgadzasz)\b/.test(normalized)
  ) {
    return 'question';
  }
  if (
    /\b(po pierwsze|po drugie|krok|przykład|zobacz|wyobraź|dlatego|ponieważ|oznacza|wzór|zasada|pamiętaj|spójrz)\b/.test(
      normalized
    )
  ) {
    return 'explaining';
  }
  if (/\b(hmm|zastanówmy|sprawdźmy|pomyślmy|chwila|zaraz)\b/.test(normalized)) {
    return 'thinking';
  }
  return 'casual';
}

/**
 * Grounded Standing Full-Body Controller for Silhouette 2 (`maya-tutor-full.glb`).
 * - Stands naturally in one place (zero stage walking, zero marching in place, zero floor sliding).
 * - Occasional, relaxed weight shifts between legs held for natural intervals (5–9.5 s).
 * - Balanced pelvis/hip/torso counter-compensation so shoulders stay calm and believable.
 * - Occasional subtle knee/ankle release on the unloaded leg while keeping feet planted.
 * - Conversational, non-looping upper-body gestures aligned with speech cadence.
 */
export class MajaFullBodyBrain {
  private time = 0;
  private seed = 4242;
  private paused = false;
  private activity: FullBodyActivity = 'weightShiftStance';
  private wasInConversation = false;

  // Standing weight distribution (-1 left leg loaded, 0 balanced, +1 right leg loaded)
  private weightCurrent = 0.25;
  private weightStart = 0.25;
  private weightTarget = 0.25;
  private weightShiftProgress = 1;
  private weightShiftDuration = 1.9;
  private nextWeightShiftAt = 3.2;

  // Occasional subtle foot/knee ease on unloaded leg (never repetitive alternating marching)
  private footReleaseStartedAt = -1;
  private footReleaseDuration = 2.6;
  private footReleaseUntil = -1;
  private footReleaseSide: 1 | -1 = 1;
  private nextFootReleaseAt = 8.5;

  // Occasional small upper-body posture settle/correction
  private postureAdjustStartedAt = -1;
  private postureAdjustDuration = 2.2;
  private postureAdjustUntil = -1;
  private postureAdjustKind = 0;
  private nextPostureAdjustAt = 5.4;

  // Gentle body yaw orientation toward user with subtle posture variation
  private targetBodyYaw = 0;
  private nextBodyYawAt = 6.5;

  // Non-looping speaking gesture scheduler
  private activeSpeakingGestureId = 0;
  private speakingGestureStartedAt = -1;
  private speakingGestureDuration = 2.4;
  private speakingGestureUntil = -1;
  private nextSpeakingGestureAt = 0.45;
  private speakingGestureIntensity = 1.0;

  // Eye gaze & blinking
  private blinkTimer = 2.1;
  private blinkProgress = 0;
  private isBlinking = false;
  private eyeSaccadeTimer = 1.3;
  private eyeTargetPitch = 0;
  private eyeTargetYaw = 0;

  // Loose wrist & forearm velocity follow-through
  private prevArmLFwd = 0;
  private prevArmRFwd = 0;
  private prevArmLOut = 0;
  private prevArmROut = 0;
  private wristLagLPitch = 0;
  private wristLagRPitch = 0;
  private wristLagLRoll = 0;
  private wristLagRRoll = 0;

  private pose: FullBodyPoseFrame = {
    currentBehavior: 'weightShiftStance',
    currentSpeechIntent: 'casual',
    stageX: 0,
    stageZ: 0,
    bodyYaw: 0,
    hipX: 0,
    hipY: 0,
    hipZ: 0,
    hipPitch: 0,
    hipYaw: 0,
    hipRoll: 0,
    spinePitch: 0,
    spineYaw: 0,
    spineRoll: 0,
    headPitch: 0,
    headYaw: 0,
    headRoll: 0,
    leftEyePitch: 0,
    leftEyeYaw: 0,
    rightEyePitch: 0,
    rightEyeYaw: 0,
    blink: 0,
    breathChest: 0,
    breathShoulder: 0,
    smileBoost: 0,
    leftArm: createHangingArm(),
    rightArm: createHangingArm(),
    leftLeg: createNeutralLeg(),
    rightLeg: createNeutralLeg(),
  };

  private nextRand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 0xffffffff;
  }

  private randRange(min: number, max: number): number {
    return min + this.nextRand() * (max - min);
  }

  public pause(): void {
    this.paused = true;
  }

  public resume(): void {
    this.paused = false;
  }

  public dispose(): void {
    this.paused = true;
  }

  public update(dtRaw: number, input: FullBodyBrainInput): FullBodyPoseFrame {
    if (this.paused) {
      return this.pose;
    }

    const dt = clamp(dtRaw, 0.001, 0.05);
    const ms = clamp(input.motionScale, 0, 1);
    this.time += dt;

    const intent = classifySpeechIntent(input.speechText, input.tutorState);
    const isSpeaking = input.tutorState === 'speaking' || input.hasAudibleSpeech;
    const isListening = input.tutorState === 'listening' || input.tutorState === 'connected';
    const isThinking = input.tutorState === 'thinking' || input.tutorState === 'processing';
    const inConversation = isSpeaking || isListening || isThinking || input.tutorState === 'happy' || input.tutorState === 'confused';

    if (isSpeaking) {
      this.activity = 'speakingGesture';
    } else if (isListening) {
      this.activity = 'listening';
    } else if (isThinking) {
      this.activity = 'thinking';
    } else {
      this.activity = 'weightShiftStance';
    }

    if (inConversation && !this.wasInConversation) {
      // Smoothly square torso and gaze toward user when dialogue begins
      this.targetBodyYaw = this.randRange(-0.045, 0.045);
      this.nextBodyYawAt = this.time + this.randRange(4.5, 8.0);
      this.eyeTargetPitch = 0.008;
      this.eyeTargetYaw = 0;
      this.eyeSaccadeTimer = this.randRange(1.2, 2.1);
    }
    this.wasInConversation = inConversation;

    // 1. Stationary stage lock (zero locomotion / floor sliding)
    this.pose.stageX = 0;
    this.pose.stageZ = 0;

    // Subtle, restrained torso angle updates (stays facing the user)
    if (this.time >= this.nextBodyYawAt) {
      const yawBound = inConversation ? 0.075 : 0.12;
      this.targetBodyYaw = this.randRange(-yawBound, yawBound);
      this.nextBodyYawAt = this.time + this.randRange(5.5, 10.5);
    }

    // 2. Occasional standing weight transfer (held for seconds, never oscillating like a march)
    if (this.time >= this.nextWeightShiftAt) {
      this.weightStart = this.weightCurrent;
      const options = [-0.78, -0.45, 0, 0.45, 0.78].filter(
        (w) => Math.abs(w - this.weightTarget) >= 0.35
      );
      this.weightTarget = options[Math.floor(this.nextRand() * options.length)] ?? 0;
      this.weightShiftDuration = this.randRange(1.5, 2.5);
      this.weightShiftProgress = 0;
      this.nextWeightShiftAt = this.time + this.weightShiftDuration + this.randRange(4.8, 9.2);
    }
    if (this.weightShiftProgress < 1) {
      this.weightShiftProgress = Math.min(1, this.weightShiftProgress + dt / this.weightShiftDuration);
      this.weightCurrent = lerp(
        this.weightStart,
        this.weightTarget,
        easeInOutCubic(this.weightShiftProgress)
      );
    } else {
      this.weightCurrent = this.weightTarget;
    }

    // 3. Occasional subtle knee/ankle/heel ease on the unloaded leg (non-alternating, grounded)
    if (this.time >= this.nextFootReleaseAt && this.weightShiftProgress >= 0.95) {
      // Unload whichever side has less weight (if centered, pick once cleanly)
      this.footReleaseSide = this.weightCurrent >= 0 ? -1 : 1; // -1 = left unloaded, +1 = right unloaded
      this.footReleaseDuration = this.randRange(2.1, 3.2);
      this.footReleaseStartedAt = this.time;
      this.footReleaseUntil = this.time + this.footReleaseDuration;
      this.nextFootReleaseAt = this.footReleaseUntil + this.randRange(10.5, 18.0);
    }
    const footReleaseEnv =
      this.time <= this.footReleaseUntil
        ? gestureBellEnvelope(
            (this.time - this.footReleaseStartedAt) / Math.max(0.4, this.footReleaseDuration)
          )
        : 0;

    // 4. Occasional small standing posture correction (shoulders / ribcage settle)
    if (this.time >= this.nextPostureAdjustAt && !isSpeaking) {
      this.postureAdjustKind = Math.floor(this.nextRand() * 3);
      this.postureAdjustDuration = this.randRange(1.9, 3.0);
      this.postureAdjustStartedAt = this.time;
      this.postureAdjustUntil = this.time + this.postureAdjustDuration;
      this.nextPostureAdjustAt = this.postureAdjustUntil + this.randRange(6.5, 12.5);
    }
    const postureEnv =
      this.time <= this.postureAdjustUntil
        ? gestureBellEnvelope(
            (this.time - this.postureAdjustStartedAt) / Math.max(0.4, this.postureAdjustDuration)
          )
        : 0;

    // 5. Blinking & eye contact with natural subtle glances
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0 && !this.isBlinking) {
      this.isBlinking = true;
      this.blinkProgress = 0;
      const isDouble = this.nextRand() < 0.16;
      this.blinkTimer = isDouble ? 0.28 : this.randRange(2.3, 5.4);
    }
    let blinkVal = 0;
    if (this.isBlinking) {
      this.blinkProgress += dt / 0.14;
      if (this.blinkProgress >= 1) {
        this.isBlinking = false;
        blinkVal = 0;
      } else {
        blinkVal = Math.sin(this.blinkProgress * Math.PI);
      }
    }

    this.eyeSaccadeTimer -= dt;
    if (this.eyeSaccadeTimer <= 0) {
      if (isThinking) {
        this.eyeTargetPitch = this.randRange(0.05, 0.09);
        this.eyeTargetYaw = (this.nextRand() < 0.5 ? 1 : -1) * this.randRange(0.07, 0.13);
        this.eyeSaccadeTimer = this.randRange(0.9, 1.8);
      } else {
        const holdUserContact = this.nextRand() < (inConversation ? 0.72 : 0.5);
        if (holdUserContact) {
          this.eyeTargetPitch = this.randRange(-0.015, 0.015);
          this.eyeTargetYaw = this.randRange(-0.025, 0.025);
          this.eyeSaccadeTimer = this.randRange(1.2, 2.3);
        } else {
          this.eyeTargetPitch = this.randRange(-0.055, 0.045);
          this.eyeTargetYaw = (this.nextRand() < 0.5 ? 1 : -1) * this.randRange(0.05, 0.11);
          this.eyeSaccadeTimer = this.randRange(0.55, 1.15);
        }
      }
    }

    // 6. Breathing & quiet organic micro-drift
    const breathPhase = this.time * 1.28;
    const breathChest = Math.sin(breathPhase) * 0.01 * ms;
    const breathShoulder = Math.sin(breathPhase - 0.5) * 0.007 * ms;
    const quietDriftA = Math.sin(this.time * 0.43) * 0.55 + Math.sin(this.time * 0.79) * 0.45;
    const quietDriftB = Math.cos(this.time * 0.37) * 0.55 + Math.sin(this.time * 0.67) * 0.45;

    // 7. Grounded Standing Mechanics: Pelvis, Spine, Knees, Ankles & Feet
    // weightCurrent > 0 => weight over right leg, < 0 => weight over left leg
    const w = this.weightCurrent;
    const unloadL = clamp((w + 0.12) * 0.55, 0, 1); // higher when weight shifts onto right leg
    const unloadR = clamp((-w + 0.12) * 0.55, 0, 1); // higher when weight shifts onto left leg
    const extraEaseL = this.footReleaseSide < 0 ? footReleaseEnv * 0.075 : 0;
    const extraEaseR = this.footReleaseSide > 0 ? footReleaseEnv * 0.075 : 0;

    // Subtle lateral shift of hips over supporting leg + gentle pelvic drop & opposite torso counter-balance
    let tgtHipX = w * 0.026 * ms;
    let tgtHipY = (-0.006 - Math.abs(w) * 0.007 - footReleaseEnv * 0.005) * ms;
    const tgtHipZ = quietDriftB * 0.004 * ms;
    let tgtHipPitch = 0.008 * ms;
    let tgtHipYaw = w * 0.022 * ms;
    let tgtHipRoll = -w * 0.026 * ms;

    let tgtSpinePitch = breathChest + (postureEnv * (this.postureAdjustKind === 0 ? -0.024 : 0.01)) * ms;
    let tgtSpineYaw = (-w * 0.016 + quietDriftA * 0.022) * ms;
    let tgtSpineRoll = (w * 0.02 + quietDriftB * 0.012) * ms;

    let tgtHeadPitch = (-0.008 + quietDriftB * 0.022) * ms;
    let tgtHeadYaw = (quietDriftA * 0.055) * ms;
    let tgtHeadRoll = (quietDriftB * 0.032) * ms;
    let tgtSmileBoost = 0;

    const tgtArmL = createHangingArm();
    const tgtArmR = createHangingArm();
    const tgtLegL = createNeutralLeg();
    const tgtLegR = createNeutralLeg();

    // Soft grounded knee unlock + subtle ankle/toe compensation on both legs (no walking, no floor slide)
    const kneeFlexL = (0.026 + unloadL * 0.075 + extraEaseL) * ms;
    const kneeFlexR = (0.026 + unloadR * 0.075 + extraEaseR) * ms;

    tgtLegL.kneeBend = kneeFlexL;
    tgtLegL.thighPitch = -(kneeFlexL * 0.45);
    tgtLegL.thighOut = (0.022 + unloadL * 0.014) * ms;
    tgtLegL.thighYaw = (0.024 + w * 0.01) * ms;
    tgtLegL.anklePitch = (kneeFlexL * 0.5 + extraEaseL * 0.35) * ms;
    tgtLegL.ankleRoll = -w * 0.015 * ms;
    tgtLegL.toePitch = -(extraEaseL * 0.55) * ms;

    tgtLegR.kneeBend = kneeFlexR;
    tgtLegR.thighPitch = -(kneeFlexR * 0.45);
    tgtLegR.thighOut = (0.022 + unloadR * 0.014) * ms;
    tgtLegR.thighYaw = (0.024 - w * 0.01) * ms;
    tgtLegR.anklePitch = (kneeFlexR * 0.5 + extraEaseR * 0.35) * ms;
    tgtLegR.ankleRoll = w * 0.015 * ms;
    tgtLegR.toePitch = -(extraEaseR * 0.55) * ms;

    // 8. State & Conversational Upper-Body Coordination (resting cleanly vs speaking)
    if (this.activity === 'speakingGesture') {
      const energy = clamp(input.audioEnergy, 0, 1);
      if (this.time >= this.nextSpeakingGestureAt && input.hasAudibleSpeech) {
        const candidates =
          intent === 'greeting'
            ? [0, 4]
            : intent === 'encouraging'
            ? [0, 3, 4]
            : intent === 'question'
            ? [2, 0, 5]
            : intent === 'thinking'
            ? [2, 5, 1]
            : [1, 2, 3, 0, 5];
        const filtered = candidates.filter((id) => id !== this.activeSpeakingGestureId);
        const pool = filtered.length > 0 ? filtered : candidates;
        this.activeSpeakingGestureId = pool[Math.floor(this.nextRand() * pool.length)];
        this.speakingGestureDuration = this.randRange(1.85, 3.25);
        this.speakingGestureStartedAt = this.time;
        this.speakingGestureUntil = this.time + this.speakingGestureDuration;
        this.speakingGestureIntensity = this.randRange(0.75, 1.15);
        this.nextSpeakingGestureAt = this.speakingGestureUntil + this.randRange(0.75, 2.1);
      }

      const gEnv =
        this.time <= this.speakingGestureUntil
          ? gestureBellEnvelope(
              (this.time - this.speakingGestureStartedAt) / Math.max(0.4, this.speakingGestureDuration)
            )
          : 0;
      const gScale = clamp((0.62 + energy * 0.48) * this.speakingGestureIntensity, 0.5, 1.15) * gEnv * ms;

      // Subtle conversational nod synced calmly to vocal emphasis rather than rhythmic bobbing
      tgtHeadPitch += (Math.sin(this.time * 1.95) * 0.5 + Math.sin(this.time * 3.1) * 0.5) * (0.015 + energy * 0.035) * ms;
      tgtSpinePitch += 0.012 * ms;

      switch (this.activeSpeakingGestureId) {
        case 0: {
          // Open balanced welcoming/supportive palms
          tgtSmileBoost = intent === 'greeting' || intent === 'encouraging' ? 0.24 : 0.08;
          tgtArmR.shoulderLift = 0.025 * gScale;
          tgtArmR.armForward = 0.26 * gScale;
          tgtArmR.armOut = 0.1 * gScale + 0.02;
          tgtArmR.foreArmBend = 0.56 * gScale + 0.08;
          tgtArmR.foreArmTwist = 0.24 * gScale;
          tgtArmR.wristPitch = 0.08 * gScale;
          tgtArmR.fingers = { ...OPEN_PALM_FINGERS };

          tgtArmL.shoulderLift = 0.018 * gScale;
          tgtArmL.armForward = 0.2 * gScale;
          tgtArmL.armOut = 0.08 * gScale + 0.02;
          tgtArmL.foreArmBend = 0.46 * gScale + 0.08;
          tgtArmL.foreArmTwist = 0.2 * gScale;
          tgtArmL.fingers = { ...OPEN_PALM_FINGERS };
          break;
        }
        case 1: {
          // Right-hand calm explanatory presentation; left hand hangs softly
          tgtArmR.shoulderLift = 0.022 * gScale;
          tgtArmR.armForward = 0.3 * gScale;
          tgtArmR.armOut = 0.09 * gScale + 0.02;
          tgtArmR.foreArmBend = 0.64 * gScale + 0.08;
          tgtArmR.foreArmInward = 0.14 * gScale;
          tgtArmR.foreArmTwist = 0.26 * gScale;
          tgtArmR.wristPitch = 0.1 * gScale;
          tgtArmR.fingers = { ...OPEN_PALM_FINGERS };

          tgtArmL.armForward = 0.06 * gScale;
          tgtArmL.foreArmBend = 0.16 * gScale + 0.06;
          break;
        }
        case 2: {
          // Left-hand clarifying emphasis; right hand resting gently
          tgtHeadRoll += 0.04 * gScale;
          tgtArmL.shoulderLift = 0.02 * gScale;
          tgtArmL.armForward = 0.28 * gScale;
          tgtArmL.armOut = 0.08 * gScale + 0.02;
          tgtArmL.foreArmBend = 0.6 * gScale + 0.08;
          tgtArmL.foreArmInward = 0.12 * gScale;
          tgtArmL.foreArmTwist = 0.22 * gScale;
          tgtArmL.fingers = { ...OPEN_PALM_FINGERS };

          tgtArmR.armForward = 0.05 * gScale;
          tgtArmR.foreArmBend = 0.14 * gScale + 0.06;
          break;
        }
        case 3: {
          // Subtle asymmetric weighing between both hands
          tgtArmR.armForward = 0.24 * gScale;
          tgtArmR.armOut = 0.09 * gScale + 0.02;
          tgtArmR.foreArmBend = 0.54 * gScale + 0.08;
          tgtArmR.foreArmTwist = 0.2 * gScale;
          tgtArmR.fingers = { ...OPEN_PALM_FINGERS };

          tgtArmL.armForward = 0.16 * gScale;
          tgtArmL.armOut = 0.07 * gScale + 0.02;
          tgtArmL.foreArmBend = 0.38 * gScale + 0.08;
          tgtArmL.foreArmTwist = 0.14 * gScale;
          tgtArmL.fingers = { ...OPEN_PALM_FINGERS };
          break;
        }
        case 4: {
          // Warm friendly slight raise of right forearm
          tgtSmileBoost = 0.22;
          tgtHeadRoll += 0.045 * gScale;
          tgtArmR.shoulderLift = 0.025 * gScale;
          tgtArmR.armForward = 0.28 * gScale;
          tgtArmR.armOut = 0.16 * gScale + 0.02;
          tgtArmR.foreArmBend = 0.78 * gScale + 0.08;
          tgtArmR.wristRoll = 0.14 * gScale;
          tgtArmR.fingers = { ...OPEN_PALM_FINGERS };
          break;
        }
        case 5:
        default: {
          // Restrained conversational pause poise
          tgtArmR.armForward = 0.1 * gScale;
          tgtArmR.foreArmBend = 0.22 * gScale + 0.06;
          tgtArmL.armForward = 0.06 * gScale;
          tgtArmL.foreArmBend = 0.14 * gScale + 0.06;
          break;
        }
      }
    } else if (this.activity === 'listening') {
      // Attentive standing posture leaning faintly forward toward the student
      tgtHipPitch += 0.008 * ms;
      tgtSpinePitch += 0.02 * ms;
      tgtHeadPitch += 0.024 * ms;
      tgtHeadRoll += 0.036 * ms;
      tgtArmL.armOut = 0.022 * ms;
      tgtArmR.armOut = 0.022 * ms;
      tgtArmL.foreArmBend = (0.08 + quietDriftA * 0.02) * ms;
      tgtArmR.foreArmBend = (0.1 + quietDriftB * 0.02) * ms;
    } else if (this.activity === 'thinking') {
      tgtHeadPitch -= 0.035 * ms;
      tgtHeadYaw += 0.09 * ms;
      tgtHeadRoll -= 0.04 * ms;
      tgtArmR.armForward = 0.28 * ms;
      tgtArmR.foreArmBend = 0.92 * ms;
      tgtArmR.foreArmInward = 0.22 * ms;
      tgtArmR.wristPitch = 0.1 * ms;
      tgtArmR.fingers = { thumb: 0.2, index: 0.28, middle: 0.36, ring: 0.42, pinky: 0.48 };
    } else {
      // Quiet standing Idle with occasional small posture/shoulder/arm corrections
      if (postureEnv > 0.01) {
        if (this.postureAdjustKind === 0) {
          // Gentle shoulder settle + chest open
          tgtArmL.shoulderLift = -0.008 * postureEnv * ms;
          tgtArmR.shoulderLift = -0.008 * postureEnv * ms;
          tgtArmL.armOut = 0.028 * ms;
          tgtArmR.armOut = 0.028 * ms;
        } else if (this.postureAdjustKind === 1) {
          // Subtle right forearm/wrist relax
          tgtArmR.armForward = 0.05 * postureEnv * ms;
          tgtArmR.foreArmBend = (0.06 + 0.09 * postureEnv) * ms;
          tgtArmR.wristPitch = 0.04 * postureEnv * ms;
        } else {
          // Subtle left forearm/wrist relax
          tgtArmL.armForward = 0.045 * postureEnv * ms;
          tgtArmL.foreArmBend = (0.06 + 0.08 * postureEnv) * ms;
          tgtArmL.wristRoll = 0.045 * postureEnv * ms;
        }
      }
      tgtArmL.armForward += quietDriftA * 0.018 * ms;
      tgtArmR.armForward -= quietDriftA * 0.018 * ms;
    }

    // 9. Loose wrist velocity follow-through (organic finger/hand settling)
    const velArmLFwd = clamp((tgtArmL.armForward - this.prevArmLFwd) / dt, -2.0, 2.0);
    const velArmRFwd = clamp((tgtArmR.armForward - this.prevArmRFwd) / dt, -2.0, 2.0);
    const velArmLOut = clamp((tgtArmL.armOut - this.prevArmLOut) / dt, -2.0, 2.0);
    const velArmROut = clamp((tgtArmR.armOut - this.prevArmROut) / dt, -2.0, 2.0);
    this.prevArmLFwd = tgtArmL.armForward;
    this.prevArmRFwd = tgtArmR.armForward;
    this.prevArmLOut = tgtArmL.armOut;
    this.prevArmROut = tgtArmR.armOut;

    this.wristLagLPitch = damp(this.wristLagLPitch, -velArmLFwd * 0.12, 9, dt);
    this.wristLagRPitch = damp(this.wristLagRPitch, -velArmRFwd * 0.12, 9, dt);
    this.wristLagLRoll = damp(this.wristLagLRoll, -velArmLOut * 0.12, 9, dt);
    this.wristLagRRoll = damp(this.wristLagRRoll, -velArmROut * 0.12, 9, dt);

    tgtArmL.wristPitch += this.wristLagLPitch;
    tgtArmR.wristPitch += this.wristLagRPitch;
    tgtArmL.wristRoll += this.wristLagLRoll;
    tgtArmR.wristRoll += this.wristLagRRoll;

    // 10. Smooth exponential damping toward grounded standing targets
    const poseLambda = 4.6;
    this.pose.currentBehavior = this.activity;
    this.pose.currentSpeechIntent = intent;
    this.pose.bodyYaw = dampAngle(this.pose.bodyYaw, this.targetBodyYaw, 2.4, dt);

    this.pose.hipX = damp(this.pose.hipX, tgtHipX, poseLambda, dt);
    this.pose.hipY = damp(this.pose.hipY, tgtHipY, poseLambda, dt);
    this.pose.hipZ = damp(this.pose.hipZ, tgtHipZ, poseLambda, dt);
    this.pose.hipPitch = damp(this.pose.hipPitch, tgtHipPitch, poseLambda, dt);
    this.pose.hipYaw = damp(this.pose.hipYaw, tgtHipYaw, poseLambda, dt);
    this.pose.hipRoll = damp(this.pose.hipRoll, tgtHipRoll, poseLambda, dt);

    this.pose.spinePitch = damp(this.pose.spinePitch, tgtSpinePitch, poseLambda, dt);
    this.pose.spineYaw = damp(this.pose.spineYaw, tgtSpineYaw, poseLambda, dt);
    this.pose.spineRoll = damp(this.pose.spineRoll, tgtSpineRoll, poseLambda, dt);

    this.pose.headPitch = damp(this.pose.headPitch, tgtHeadPitch, 5.2, dt);
    this.pose.headYaw = damp(this.pose.headYaw, tgtHeadYaw, 5.2, dt);
    this.pose.headRoll = damp(this.pose.headRoll, tgtHeadRoll, 5.2, dt);

    this.pose.leftEyePitch = damp(this.pose.leftEyePitch, this.eyeTargetPitch, 12, dt);
    this.pose.leftEyeYaw = damp(this.pose.leftEyeYaw, this.eyeTargetYaw, 12, dt);
    this.pose.rightEyePitch = this.pose.leftEyePitch;
    this.pose.rightEyeYaw = this.pose.leftEyeYaw;

    this.pose.blink = blinkVal;
    this.pose.breathChest = breathChest;
    this.pose.breathShoulder = breathShoulder;
    this.pose.smileBoost = damp(this.pose.smileBoost, tgtSmileBoost, 4.5, dt);

    dampArm(this.pose.leftArm, tgtArmL, isSpeaking ? 5.2 : 4.2, dt);
    dampArm(this.pose.rightArm, tgtArmR, isSpeaking ? 5.2 : 4.2, dt);
    dampLeg(this.pose.leftLeg, tgtLegL, 4.2, dt);
    dampLeg(this.pose.rightLeg, tgtLegR, 4.2, dt);

    return this.pose;
  }
}
