import type { TutorState } from '../types/index.ts';

export type MajaBehaviorState =
  | 'Idle'
  | 'Listening'
  | 'Thinking'
  | 'Speaking'
  | 'Reacting'
  | 'ReturningToNeutral'
  | 'UserInteraction';

export interface FingerCurlState {
  thumb: number;
  index: number;
  middle: number;
  ring: number;
  pinky: number;
}

export interface ArmPoseTargets {
  shoulderLift: number;
  armForward: number;
  armOut: number;
  foreArmBend: number;
  foreArmInward: number;
  foreArmTwist: number;
  wristPitch: number;
  wristYaw: number;
  wristRoll: number;
  fingers: FingerCurlState;
}

export interface MajaPoseFrame {
  state: MajaBehaviorState;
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
  breathChest: number;
  breathShoulder: number;
  leftArm: ArmPoseTargets;
  rightArm: ArmPoseTargets;
}

export interface MajaBehaviorInput {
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

const RELAXED_FINGERS: FingerCurlState = {
  thumb: 0.22,
  index: 0.26,
  middle: 0.34,
  ring: 0.42,
  pinky: 0.48,
};

const OPEN_PALM_FINGERS: FingerCurlState = {
  thumb: 0.1,
  index: 0.1,
  middle: 0.13,
  ring: 0.17,
  pinky: 0.21,
};

const createNeutralArm = (): ArmPoseTargets => ({
  shoulderLift: 0,
  armForward: 0,
  armOut: 0,
  foreArmBend: 0,
  foreArmInward: 0,
  foreArmTwist: 0,
  wristPitch: 0,
  wristYaw: 0,
  wristRoll: 0,
  fingers: { ...RELAXED_FINGERS },
});

const IDLE_POSE_COUNT = 7;
const ATTENTIVE_IDLE_POSES = [0, 3, 4, 5, 6] as const;

type UpperBodyGestureContext = 'enumerate' | 'contrast' | 'encourage' | 'question' | 'explain';

function classifyUpperBodyGestureContext(speechText?: string): UpperBodyGestureContext {
  const txt = (speechText || '').toLowerCase();
  if (!txt) return 'explain';
  if (/\b(pierwsz|drug|trzec|krok|punkt|kolej|najpierw|potem|first|second|step|listed)\b|\b[1-5][.)]/.test(txt)) {
    return 'enumerate';
  }
  if (/\b(ale|jednak|natomiast|różnic|porówna|albo|z jednej|z drugiej|however|contrast|either|compare)\b/.test(txt)) {
    return 'contrast';
  }
  if (/\b(świetn|brawo|super|dobrze|witaj|cześć|razem|pomog|spokojnie|great|welcome|hello|together|good job)\b/.test(txt)) {
    return 'encourage';
  }
  if (txt.includes('?') || /\b(dlaczego|jak|kiedy|gdzie|któr|why|how|what|when|where)\b/.test(txt)) {
    return 'question';
  }
  return 'explain';
}

function gestureBellEnvelope(progress: number): number {
  const u = clamp(progress, 0, 1);
  if (u <= 0 || u >= 1) return 0;
  // Asymmetric attack-and-settle bell (smooth onset, unhurried release, zero loop bounce)
  return Math.pow(Math.sin(Math.PI * Math.pow(u, 0.82)), 1.08);
}

function applyIdleBasePose(id: number, tgtL: ArmPoseTargets, tgtR: ArmPoseTargets, ms: number): void {
  if (ms <= 0) return;
  switch (id) {
    case 0: {
      // Arms hanging naturally along the sides (relaxed stance)
      tgtL.armForward = -0.04 * ms;
      tgtL.armOut = 0.045 * ms;
      tgtL.foreArmBend = -0.72 * ms;
      tgtL.foreArmInward = -0.06 * ms;
      tgtL.wristPitch = -0.1 * ms;
      tgtL.fingers = { thumb: 0.18, index: 0.24, middle: 0.3, ring: 0.36, pinky: 0.42 };

      tgtR.armForward = -0.02 * ms;
      tgtR.armOut = 0.045 * ms;
      tgtR.foreArmBend = -0.68 * ms;
      tgtR.foreArmInward = -0.06 * ms;
      tgtR.wristPitch = -0.08 * ms;
      tgtR.fingers = { thumb: 0.17, index: 0.22, middle: 0.28, ring: 0.34, pinky: 0.4 };
      break;
    }
    case 1: {
      // Arms folded on chest (left forearm over right)
      tgtL.shoulderLift = 0.018 * ms;
      tgtL.armForward = 0.22 * ms;
      tgtL.armOut = -0.04 * ms;
      tgtL.foreArmBend = 0.42 * ms;
      tgtL.foreArmInward = 0.56 * ms;
      tgtL.foreArmTwist = -0.14 * ms;
      tgtL.wristYaw = -0.16 * ms;
      tgtL.fingers = { thumb: 0.24, index: 0.34, middle: 0.4, ring: 0.46, pinky: 0.52 };

      tgtR.shoulderLift = 0.012 * ms;
      tgtR.armForward = 0.14 * ms;
      tgtR.armOut = -0.04 * ms;
      tgtR.foreArmBend = 0.28 * ms;
      tgtR.foreArmInward = 0.52 * ms;
      tgtR.foreArmTwist = -0.18 * ms;
      tgtR.wristYaw = -0.14 * ms;
      tgtR.fingers = { thumb: 0.26, index: 0.36, middle: 0.42, ring: 0.48, pinky: 0.54 };
      break;
    }
    case 2: {
      // Arms folded on chest (right forearm over left)
      tgtR.shoulderLift = 0.018 * ms;
      tgtR.armForward = 0.22 * ms;
      tgtR.armOut = -0.04 * ms;
      tgtR.foreArmBend = 0.42 * ms;
      tgtR.foreArmInward = 0.56 * ms;
      tgtR.foreArmTwist = -0.14 * ms;
      tgtR.wristYaw = -0.16 * ms;
      tgtR.fingers = { thumb: 0.24, index: 0.34, middle: 0.4, ring: 0.46, pinky: 0.52 };

      tgtL.shoulderLift = 0.012 * ms;
      tgtL.armForward = 0.14 * ms;
      tgtL.armOut = -0.04 * ms;
      tgtL.foreArmBend = 0.28 * ms;
      tgtL.foreArmInward = 0.52 * ms;
      tgtL.foreArmTwist = -0.18 * ms;
      tgtL.wristYaw = -0.14 * ms;
      tgtL.fingers = { thumb: 0.26, index: 0.36, middle: 0.42, ring: 0.48, pinky: 0.54 };
      break;
    }
    case 3: {
      // Hands resting gently one over another in front of waist/lower chest
      tgtL.armForward = 0.1 * ms;
      tgtL.armOut = -0.04 * ms;
      tgtL.foreArmBend = 0.06 * ms;
      tgtL.foreArmInward = 0.32 * ms;
      tgtL.foreArmTwist = -0.22 * ms;
      tgtL.wristPitch = -0.06 * ms;
      tgtL.fingers = { thumb: 0.2, index: 0.28, middle: 0.34, ring: 0.4, pinky: 0.46 };

      tgtR.armForward = 0.13 * ms;
      tgtR.armOut = -0.04 * ms;
      tgtR.foreArmBend = 0.12 * ms;
      tgtR.foreArmInward = 0.34 * ms;
      tgtR.foreArmTwist = -0.26 * ms;
      tgtR.wristPitch = -0.08 * ms;
      tgtR.fingers = { thumb: 0.22, index: 0.32, middle: 0.38, ring: 0.44, pinky: 0.5 };
      break;
    }
    case 4: {
      // Asymmetrical tutor stance: right arm softly raised, left arm relaxed along side
      tgtL.armForward = -0.03 * ms;
      tgtL.armOut = 0.045 * ms;
      tgtL.foreArmBend = -0.7 * ms;
      tgtL.foreArmInward = -0.05 * ms;
      tgtL.wristPitch = -0.08 * ms;
      tgtL.fingers = { thumb: 0.18, index: 0.24, middle: 0.3, ring: 0.36, pinky: 0.42 };

      tgtR.shoulderLift = 0.015 * ms;
      tgtR.armForward = 0.14 * ms;
      tgtR.foreArmBend = 0.34 * ms;
      tgtR.foreArmInward = 0.22 * ms;
      tgtR.foreArmTwist = 0.16 * ms;
      tgtR.wristPitch = 0.06 * ms;
      tgtR.fingers = { thumb: 0.15, index: 0.18, middle: 0.24, ring: 0.31, pinky: 0.38 };
      break;
    }
    case 5: {
      // Asymmetrical tutor stance: left arm softly raised, right arm relaxed along side
      tgtR.armForward = -0.03 * ms;
      tgtR.armOut = 0.045 * ms;
      tgtR.foreArmBend = -0.7 * ms;
      tgtR.foreArmInward = -0.05 * ms;
      tgtR.wristPitch = -0.08 * ms;
      tgtR.fingers = { thumb: 0.18, index: 0.24, middle: 0.3, ring: 0.36, pinky: 0.42 };

      tgtL.shoulderLift = 0.015 * ms;
      tgtL.armForward = 0.14 * ms;
      tgtL.foreArmBend = 0.34 * ms;
      tgtL.foreArmInward = 0.22 * ms;
      tgtL.foreArmTwist = 0.16 * ms;
      tgtL.wristPitch = 0.06 * ms;
      tgtL.fingers = { thumb: 0.15, index: 0.18, middle: 0.24, ring: 0.31, pinky: 0.38 };
      break;
    }
    default: {
      // Soft open relaxed waist posture with subtle natural asymmetry
      tgtL.armForward = 0.03 * ms;
      tgtL.armOut = 0.02 * ms;
      tgtL.foreArmBend = -0.14 * ms;
      tgtL.foreArmInward = 0.08 * ms;
      tgtL.foreArmTwist = 0.06 * ms;
      tgtL.fingers = { thumb: 0.16, index: 0.21, middle: 0.28, ring: 0.35, pinky: 0.41 };

      tgtR.armForward = 0.06 * ms;
      tgtR.armOut = 0.02 * ms;
      tgtR.foreArmBend = -0.04 * ms;
      tgtR.foreArmInward = 0.14 * ms;
      tgtR.foreArmTwist = 0.1 * ms;
      tgtR.fingers = { thumb: 0.18, index: 0.24, middle: 0.31, ring: 0.38, pinky: 0.44 };
      break;
    }
  }
}

/**
 * Dedicated autonomous animation brain for Maja 3D Tutor.
 * Coordinates behavioral states, priority arbitration, cooldowns,
 * eye-leads-head anticipation, natural blinking, breathing, and arm/wrist/finger articulation.
 */
export class MajaBehaviorController {
  private state: MajaBehaviorState = 'Idle';
  private paused = false;
  private elapsed = 0;
  private seed = 1337;

  // Head & Eye cue scheduling (eye-leads-head anticipation)
  private headStart = { pitch: 0, yaw: 0, roll: 0 };
  private headTarget = { pitch: 0, yaw: 0, roll: 0 };
  private headCueProgress = 1;
  private headCueDuration = 1.4;
  private nextHeadCueAt = 0.35;
  private headCooldownUntil = 0;

  private eyeTargetL = { pitch: 0, yaw: 0 };
  private eyeTargetR = { pitch: 0, yaw: 0 };
  private nextEyeCueAt = 0.25;

  // Blinking
  private nextBlinkAt = 1.4;
  private blinkProgress = -1;

  // Conversation engagement & subtle posture life
  private wasInConversation = false;
  private activeIdlePoseId = 6;
  private nextIdlePoseAt = 11.0;
  private speechHangoverUntil = 0;
  private activeGestureId = 0;
  private nextGestureAt = 1.4;
  private gestureCooldownUntil = 0;
  private gestureStartedAt = 0;
  private gestureDuration = 2.4;
  private gestureHoldUntil = 0;
  private gestureIntensity = 1.0;
  private gestureLateralBias = 1;

  // Current smoothed output frame
  private current: MajaPoseFrame = {
    state: 'Idle',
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
    leftArm: createNeutralArm(),
    rightArm: createNeutralArm(),
  };

  private nextRand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 0xffffffff;
  }

  private randRange(min: number, max: number): number {
    return min + this.nextRand() * (max - min);
  }

  public getState(): MajaBehaviorState {
    return this.state;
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

  private resolveState(input: MajaBehaviorInput): MajaBehaviorState {
    if (input.isUserDragging) return 'UserInteraction';
    if (input.isReturningFromDrag) return 'ReturningToNeutral';
    if (input.hasAudibleSpeech || input.tutorState === 'speaking') return 'Speaking';
    if (input.tutorState === 'thinking' || input.tutorState === 'processing') return 'Thinking';
    if (input.tutorState === 'listening' || input.tutorState === 'connected') return 'Listening';
    if (input.tutorState === 'happy' || input.tutorState === 'confused' || input.tutorState === 'interrupted') {
      return 'Reacting';
    }
    return 'Idle';
  }

  public update(dtRaw: number, input: MajaBehaviorInput): MajaPoseFrame {
    const dt = clamp(dtRaw, 0.001, 0.05);
    const prevState = this.state;
    this.state = this.resolveState(input);
    this.current.state = this.state;

    if (this.paused) {
      return this.current;
    }

    this.elapsed += dt;
    const ms = clamp(input.motionScale, 0, 1);

    // Track speech continuity so brief pauses between words do not snap arms back to idle
    if (input.hasAudibleSpeech || this.state === 'Speaking') {
      this.speechHangoverUntil = this.elapsed + 0.9;
    }
    const inSpeechFlow = this.state === 'Speaking' || this.elapsed < this.speechHangoverUntil;
    const inConversation =
      this.state === 'Listening' ||
      this.state === 'Speaking' ||
      this.state === 'Thinking' ||
      this.state === 'Reacting';

    // When a conversation begins (Idle -> engaged state), orient head & gaze smoothly toward the user
    if (inConversation && !this.wasInConversation) {
      this.headStart = { ...this.headTarget };
      this.headTarget = {
        pitch: 0.022,
        yaw: this.randRange(-0.02, 0.02),
        roll: this.randRange(-0.038, 0.038),
      };
      this.headCueDuration = 0.56;
      this.headCueProgress = 0;
      this.nextHeadCueAt = this.elapsed + this.randRange(1.4, 2.3);

      this.eyeTargetL = { pitch: 0.008, yaw: 0.004 };
      this.eyeTargetR = { pitch: 0.008, yaw: -0.004 };
      this.nextEyeCueAt = this.elapsed + this.randRange(1.25, 2.2);

      // Avoid closed-off folded arms once conversation starts
      if (this.activeIdlePoseId === 1 || this.activeIdlePoseId === 2) {
        this.activeIdlePoseId = 6;
      }
      if (this.state === 'Speaking') {
        this.nextGestureAt = Math.min(this.nextGestureAt, this.elapsed + 0.35);
      }
    } else if (prevState !== this.state && this.state === 'Speaking') {
      this.nextGestureAt = Math.min(this.nextGestureAt, this.elapsed + 0.42);
    }
    this.wasInConversation = inConversation;

    // -------------------------------------------------------------------------
    // 1. PRIORITY 1: Blinking & Subtle Breathing (always active unless motion=0)
    // -------------------------------------------------------------------------
    let blinkVal = 0;
    if (ms > 0) {
      if (this.elapsed >= this.nextBlinkAt && this.blinkProgress < 0) {
        this.blinkProgress = 0;
        const isDouble = this.nextRand() < 0.18;
        this.nextBlinkAt = this.elapsed + (isDouble ? 0.28 : this.randRange(2.2, 5.6));
      }
      if (this.blinkProgress >= 0) {
        this.blinkProgress += dt / 0.14;
        if (this.blinkProgress >= 1) {
          this.blinkProgress = -1;
          blinkVal = 0;
        } else {
          blinkVal = Math.sin(this.blinkProgress * Math.PI);
        }
      }
    }
    this.current.blink = blinkVal;

    const breathWave = Math.sin(this.elapsed * 1.25);
    const breathWave2 = Math.sin(this.elapsed * 1.25 - 0.55);
    this.current.breathChest = breathWave * 0.011 * ms;
    this.current.breathShoulder = breathWave2 * 0.008 * ms;

    // -------------------------------------------------------------------------
    // 2. PRIORITY 3 & 4: Head, Neck & Independent Eye Gaze (eye-leads-head)
    // -------------------------------------------------------------------------
    if (this.elapsed >= this.nextEyeCueAt) {
      // Hold natural eye contact predominantly during active dialogue; allow brief thoughtful glances away
      const eyeContactBias = inConversation && this.state !== 'Thinking' ? 0.74 : 0.48;
      const returnToUser = this.nextRand() < eyeContactBias;
      if (returnToUser) {
        const microYaw = this.randRange(-0.028, 0.028);
        const microPitch = this.randRange(-0.018, 0.018);
        this.eyeTargetL = { pitch: microPitch, yaw: microYaw + 0.004 };
        this.eyeTargetR = { pitch: microPitch + this.randRange(-0.002, 0.002), yaw: microYaw - 0.004 };
        this.nextEyeCueAt = this.elapsed + this.randRange(1.15, 2.25);
      } else {
        const glanceSide = this.nextRand() < 0.5 ? 1 : -1;
        const baseYaw = glanceSide * this.randRange(0.065, 0.145);
        const basePitch = this.randRange(-0.075, 0.065);
        this.eyeTargetL = { pitch: basePitch, yaw: baseYaw + 0.005 };
        this.eyeTargetR = { pitch: basePitch + this.randRange(-0.003, 0.003), yaw: baseYaw - 0.005 };
        this.nextEyeCueAt = this.elapsed + this.randRange(0.55, 1.15);
      }
    }

    if (this.elapsed >= this.nextHeadCueAt && this.elapsed >= this.headCooldownUntil) {
      this.headStart = { ...this.headTarget };
      const returnNeutral = this.nextRand() < (inConversation ? 0.34 : 0.24);
      if (returnNeutral || this.state === 'UserInteraction' || this.state === 'ReturningToNeutral') {
        this.headTarget = { pitch: 0.01, yaw: 0, roll: this.randRange(-0.025, 0.025) };
      } else if (this.state === 'Thinking') {
        this.headTarget = {
          pitch: this.randRange(-0.085, -0.03),
          yaw: this.randRange(0.09, 0.18) * (this.nextRand() < 0.5 ? 1 : -1),
          roll: this.randRange(-0.08, 0.08),
        };
      } else if (this.state === 'Listening') {
        // Attentive slight head tilt toward speaker with minimal yaw drift
        this.headTarget = {
          pitch: this.randRange(0.01, 0.045),
          yaw: this.randRange(-0.065, 0.065),
          roll: this.randRange(-0.065, 0.065),
        };
      } else {
        const isSpeaking = this.state === 'Speaking' || inSpeechFlow;
        const moderateTurn = this.nextRand() < (isSpeaking ? 0.32 : 0.28);
        const yawMax = isSpeaking ? (moderateTurn ? 0.2 : 0.12) : moderateTurn ? 0.18 : 0.11;
        const pitchMax = isSpeaking ? 0.095 : 0.075;
        const rollMax = isSpeaking ? 0.095 : 0.075;
        const nextYaw = this.randRange(-yawMax, yawMax);
        const nextPitch = this.randRange(-pitchMax, pitchMax);
        const nextRoll = this.randRange(-rollMax, rollMax);
        this.headTarget = { pitch: nextPitch, yaw: nextYaw, roll: nextRoll };
        // Eye-leads-head: eyes anticipate upcoming turn while staying calm
        this.eyeTargetL = { pitch: nextPitch * 0.4, yaw: nextYaw * 0.45 + 0.003 };
        this.eyeTargetR = { pitch: nextPitch * 0.4, yaw: nextYaw * 0.45 - 0.003 };
      }
      this.headCueDuration = this.randRange(0.95, 1.75);
      this.headCueProgress = 0;
      const interval =
        this.state === 'Speaking' || inSpeechFlow
          ? this.randRange(0.85, 1.85)
          : this.randRange(1.6, 3.2);
      this.nextHeadCueAt = this.elapsed + this.headCueDuration + interval;
    }

    if (this.headCueProgress < 1) {
      this.headCueProgress = Math.min(1, this.headCueProgress + dt / this.headCueDuration);
    }
    const easedHead = easeInOutCubic(this.headCueProgress);
    let tgtHeadPitch = lerp(this.headStart.pitch, this.headTarget.pitch, easedHead);
    let tgtHeadYaw = lerp(this.headStart.yaw, this.headTarget.yaw, easedHead);
    let tgtHeadRoll = lerp(this.headStart.roll, this.headTarget.roll, easedHead);

    if (this.state === 'Listening') {
      tgtHeadPitch += 0.025;
      tgtHeadRoll += 0.032;
    } else if (this.state === 'Reacting' && input.tutorState === 'confused') {
      tgtHeadRoll += 0.085;
      tgtHeadYaw -= 0.055;
    } else if ((this.state === 'Speaking' || inSpeechFlow) && input.hasAudibleSpeech) {
      // Subtle aperiodic vocal cadence micro-nod instead of fixed-frequency sine oscillation
      const phrasePulse = Math.sin(this.elapsed * 2.1) * 0.55 + Math.sin(this.elapsed * 3.37) * 0.45;
      tgtHeadPitch += phrasePulse * (0.012 + input.audioEnergy * 0.048);
      tgtHeadRoll += Math.sin(this.elapsed * 1.13 + 0.7) * (0.008 + input.audioEnergy * 0.026);
    }

    // -------------------------------------------------------------------------
    // 3. PRIORITY 2: Non-Looping Contextual Speaking Gestures & Waiting Life
    // -------------------------------------------------------------------------
    if (this.elapsed >= this.nextGestureAt && this.elapsed >= this.gestureCooldownUntil) {
      if (inSpeechFlow && input.hasAudibleSpeech) {
        const ctx = classifyUpperBodyGestureContext(input.speechText);
        const candidates =
          ctx === 'enumerate'
            ? [1, 4, 3, 2]
            : ctx === 'contrast'
            ? [3, 0, 2, 1]
            : ctx === 'encourage'
            ? [0, 5, 1, 6]
            : ctx === 'question'
            ? [2, 0, 4, 6]
            : [0, 1, 2, 3, 4, 5, 6];
        const filtered = candidates.filter((id) => id !== this.activeGestureId);
        const pool = filtered.length > 0 ? filtered : candidates;
        this.activeGestureId = pool[Math.floor(this.nextRand() * pool.length)];

        const dur = this.randRange(1.85, 3.45);
        this.gestureStartedAt = this.elapsed;
        this.gestureDuration = dur;
        this.gestureHoldUntil = this.elapsed + dur;
        this.gestureIntensity = this.randRange(0.76, 1.16);
        this.gestureLateralBias = this.nextRand() < 0.5 ? 1 : -1;
        this.nextGestureAt = this.gestureHoldUntil + this.randRange(0.85, 2.55);
      } else if (!inSpeechFlow && (this.state === 'Idle' || this.state === 'Listening' || this.state === 'Thinking')) {
        const headMovingStrongly = Math.abs(this.headTarget.yaw) > 0.14 && this.headCueProgress < 0.7;
        if (!headMovingStrongly) {
          const idlePool =
            this.state === 'Listening'
              ? [10, 11, 13]
              : [10, 11, 12, 13];
          const nonRepeat = idlePool.filter((id) => id !== this.activeGestureId);
          const pick = nonRepeat.length > 0 ? nonRepeat : idlePool;
          this.activeGestureId = pick[Math.floor(this.nextRand() * pick.length)];
          const dur = this.randRange(2.2, 3.8);
          this.gestureStartedAt = this.elapsed;
          this.gestureDuration = dur;
          this.gestureHoldUntil = this.elapsed + dur;
          this.gestureIntensity = this.randRange(0.75, 1.1);
          this.headCooldownUntil = this.elapsed + 0.45;
        }
        this.nextGestureAt = this.elapsed + this.randRange(4.8, 9.2);
      } else {
        this.activeGestureId = 6;
        this.gestureStartedAt = this.elapsed;
        this.gestureDuration = 1.6;
        this.gestureHoldUntil = this.elapsed;
        this.nextGestureAt = this.elapsed + 1.8;
      }
    }

    const tgtL = createNeutralArm();
    const tgtR = createNeutralArm();

    // Rotate resting postures smoothly every 10–18s when waiting
    if (
      !inSpeechFlow &&
      (this.state === 'Idle' || this.state === 'Listening' || this.state === 'Thinking') &&
      this.elapsed >= this.nextIdlePoseAt
    ) {
      if (this.state === 'Listening') {
        const openOptions = ATTENTIVE_IDLE_POSES.filter((p) => p !== this.activeIdlePoseId);
        this.activeIdlePoseId = openOptions[Math.floor(this.nextRand() * openOptions.length)] ?? 0;
      } else {
        const offset = 1 + Math.floor(this.nextRand() * (IDLE_POSE_COUNT - 1));
        this.activeIdlePoseId = (this.activeIdlePoseId + offset) % IDLE_POSE_COUNT;
      }
      this.nextIdlePoseAt = this.elapsed + this.randRange(10.0, 18.0);
    }

    if (!inSpeechFlow) {
      applyIdleBasePose(this.activeIdlePoseId, tgtL, tgtR, ms);
    } else {
      // Conversational poised ready-base while speaking so hands settle softly between phrases
      tgtL.armForward = 0.035 * ms;
      tgtL.armOut = 0.025 * ms;
      tgtL.foreArmBend = -0.18 * ms;
      tgtL.foreArmInward = 0.1 * ms;
      tgtL.foreArmTwist = 0.06 * ms;
      tgtL.fingers = { ...RELAXED_FINGERS };

      tgtR.armForward = 0.045 * ms;
      tgtR.armOut = 0.025 * ms;
      tgtR.foreArmBend = -0.1 * ms;
      tgtR.foreArmInward = 0.12 * ms;
      tgtR.foreArmTwist = 0.08 * ms;
      tgtR.fingers = { ...RELAXED_FINGERS };
    }

    const gEnv =
      this.elapsed <= this.gestureHoldUntil
        ? gestureBellEnvelope((this.elapsed - this.gestureStartedAt) / Math.max(0.25, this.gestureDuration))
        : 0;
    const speechAmp = clamp((0.18 + input.audioEnergy * 0.24) * this.gestureIntensity, 0.14, 0.42) * ms;
    const gAmp = inSpeechFlow ? speechAmp * (0.28 + 0.72 * gEnv) : ms * gEnv * this.gestureIntensity;
    let dominantSide = 0; // -1 left, +1 right, 0 balanced

    if (gEnv > 0.005 && ms > 0) {
      if (this.activeGestureId === 0) {
        // Warm inclusive open-palm explanation (restrained, asymmetric timing)
        tgtL.shoulderLift = 0.016 * gAmp;
        tgtL.armForward = 0.075 * gAmp;
        tgtL.armOut = 0.045 * gAmp;
        tgtL.foreArmBend = (0.14 + 0.06 * gEnv) * gAmp;
        tgtL.foreArmTwist = 0.14 * gAmp;
        tgtL.wristPitch = 0.07 * gAmp;
        tgtL.wristRoll = 0.09 * gAmp;
        tgtL.fingers = { thumb: 0.11, index: 0.12, middle: 0.16, ring: 0.21, pinky: 0.26 };

        tgtR.shoulderLift = 0.02 * gAmp;
        tgtR.armForward = 0.09 * gAmp;
        tgtR.armOut = 0.05 * gAmp;
        tgtR.foreArmBend = (0.17 + 0.07 * gEnv) * gAmp;
        tgtR.foreArmTwist = 0.16 * gAmp;
        tgtR.wristPitch = 0.08 * gAmp;
        tgtR.wristRoll = 0.1 * gAmp;
        tgtR.fingers = { ...OPEN_PALM_FINGERS };
        dominantSide = 0.25;
      } else if (this.activeGestureId === 1) {
        // Right-hand enumerative point / structured step emphasis
        tgtR.shoulderLift = 0.022 * gAmp;
        tgtR.armForward = 0.11 * gAmp;
        tgtR.armOut = 0.055 * gAmp;
        tgtR.foreArmBend = (0.21 + 0.08 * gEnv) * gAmp;
        tgtR.foreArmInward = 0.16 * gAmp;
        tgtR.foreArmTwist = 0.18 * gAmp;
        tgtR.wristPitch = 0.09 * gAmp;
        tgtR.wristYaw = 0.06 * gAmp;
        tgtR.fingers = { thumb: 0.28, index: 0.08, middle: 0.44, ring: 0.56, pinky: 0.62 };
        dominantSide = 0.85;
      } else if (this.activeGestureId === 2) {
        // Left-hand calm reflective emphasis
        tgtL.shoulderLift = 0.02 * gAmp;
        tgtL.armForward = 0.1 * gAmp;
        tgtL.armOut = 0.05 * gAmp;
        tgtL.foreArmBend = (0.19 + 0.07 * gEnv) * gAmp;
        tgtL.foreArmInward = 0.14 * gAmp;
        tgtL.foreArmTwist = 0.16 * gAmp;
        tgtL.wristPitch = 0.08 * gAmp;
        tgtL.wristYaw = 0.05 * gAmp;
        tgtL.fingers = { ...OPEN_PALM_FINGERS };
        dominantSide = -0.85;
      } else if (this.activeGestureId === 3) {
        // Weighing/contrasting palms (one rises gently as the other settles)
        const waveShift = clamp(Math.sin((this.elapsed - this.gestureStartedAt) * 1.45), -1, 1) * this.gestureLateralBias;
        const leftBoost = 0.65 + 0.35 * waveShift;
        const rightBoost = 0.65 - 0.35 * waveShift;
        tgtL.shoulderLift = 0.015 * gAmp * leftBoost;
        tgtL.armForward = 0.085 * gAmp * leftBoost;
        tgtL.armOut = 0.04 * gAmp;
        tgtL.foreArmBend = 0.18 * gAmp * leftBoost;
        tgtL.foreArmTwist = 0.14 * gAmp;
        tgtL.wristRoll = 0.08 * gAmp;
        tgtL.fingers = { ...OPEN_PALM_FINGERS };

        tgtR.shoulderLift = 0.015 * gAmp * rightBoost;
        tgtR.armForward = 0.085 * gAmp * rightBoost;
        tgtR.armOut = 0.04 * gAmp;
        tgtR.foreArmBend = 0.18 * gAmp * rightBoost;
        tgtR.foreArmTwist = 0.14 * gAmp;
        tgtR.wristRoll = 0.08 * gAmp;
        tgtR.fingers = { ...OPEN_PALM_FINGERS };
        dominantSide = -waveShift * 0.5;
      } else if (this.activeGestureId === 4) {
        // Measured precision (soft thumb-index pinch-poise for subtle detail explanation)
        const useRight = this.gestureLateralBias >= 0;
        const activeArm = useRight ? tgtR : tgtL;
        activeArm.shoulderLift = 0.018 * gAmp;
        activeArm.armForward = 0.095 * gAmp;
        activeArm.armOut = 0.04 * gAmp;
        activeArm.foreArmBend = (0.2 + 0.05 * gEnv) * gAmp;
        activeArm.foreArmInward = 0.2 * gAmp;
        activeArm.foreArmTwist = 0.12 * gAmp;
        activeArm.wristPitch = 0.07 * gAmp;
        activeArm.wristYaw = -0.05 * gAmp;
        activeArm.fingers = { thumb: 0.42, index: 0.38, middle: 0.28, ring: 0.34, pinky: 0.42 };
        dominantSide = useRight ? 0.75 : -0.75;
      } else if (this.activeGestureId === 5) {
        // Warm reassuring palm forward-settle
        tgtR.shoulderLift = 0.014 * gAmp;
        tgtR.armForward = 0.085 * gAmp;
        tgtR.foreArmBend = 0.16 * gAmp;
        tgtR.foreArmInward = 0.22 * gAmp;
        tgtR.wristPitch = 0.05 * gAmp;
        tgtR.fingers = { thumb: 0.14, index: 0.16, middle: 0.22, ring: 0.29, pinky: 0.35 };
        tgtL.armForward = 0.045 * gAmp;
        tgtL.foreArmBend = 0.04 * gAmp;
        tgtL.fingers = { ...RELAXED_FINGERS };
        dominantSide = 0.45;
      } else if (this.activeGestureId === 6) {
        // Conversational rest poise between phrases (minimal drift)
        tgtL.wristPitch += 0.02 * gEnv * ms;
        tgtR.wristPitch += 0.025 * gEnv * ms;
      } else if (this.activeGestureId === 10) {
        // Idle waiting micro-adjust: right shoulder settle + subtle wrist/finger uncurl
        tgtR.shoulderLift += 0.01 * gEnv * ms;
        tgtR.wristPitch += 0.042 * gEnv * ms;
        tgtR.foreArmBend += 0.032 * gEnv * ms;
        tgtR.fingers = {
          thumb: clamp(tgtR.fingers.thumb - 0.04 * gEnv, 0.08, 0.6),
          index: clamp(tgtR.fingers.index - 0.055 * gEnv, 0.08, 0.6),
          middle: clamp(tgtR.fingers.middle - 0.04 * gEnv, 0.1, 0.65),
          ring: clamp(tgtR.fingers.ring - 0.03 * gEnv, 0.12, 0.7),
          pinky: clamp(tgtR.fingers.pinky - 0.03 * gEnv, 0.15, 0.75),
        };
      } else if (this.activeGestureId === 11) {
        // Idle waiting micro-adjust: left forearm relax & wrist roll
        tgtL.shoulderLift += 0.008 * gEnv * ms;
        tgtL.wristRoll += 0.048 * gEnv * ms;
        tgtL.foreArmBend += 0.03 * gEnv * ms;
        tgtL.fingers = {
          thumb: clamp(tgtL.fingers.thumb - 0.04 * gEnv, 0.08, 0.6),
          index: clamp(tgtL.fingers.index - 0.05 * gEnv, 0.08, 0.6),
          middle: clamp(tgtL.fingers.middle - 0.04 * gEnv, 0.1, 0.65),
          ring: clamp(tgtL.fingers.ring - 0.03 * gEnv, 0.12, 0.7),
          pinky: clamp(tgtL.fingers.pinky - 0.03 * gEnv, 0.15, 0.75),
        };
      } else if (this.activeGestureId === 12) {
        // Idle waiting micro-adjust: subtle symmetrical breathing-coupled finger & wrist relax
        tgtL.wristPitch += 0.025 * gEnv * ms;
        tgtR.wristPitch += 0.025 * gEnv * ms;
        tgtL.foreArmTwist += 0.03 * gEnv * ms;
        tgtR.foreArmTwist += 0.03 * gEnv * ms;
      } else if (this.activeGestureId === 13) {
        // Listening readiness poise: slight attentive forearm shift and open fingers
        tgtR.foreArmBend += 0.045 * gEnv * ms;
        tgtR.wristYaw += 0.03 * gEnv * ms;
        tgtR.fingers = {
          thumb: clamp(tgtR.fingers.thumb - 0.045 * gEnv, 0.09, 0.55),
          index: clamp(tgtR.fingers.index - 0.06 * gEnv, 0.09, 0.55),
          middle: clamp(tgtR.fingers.middle - 0.05 * gEnv, 0.11, 0.6),
          ring: clamp(tgtR.fingers.ring - 0.035 * gEnv, 0.14, 0.65),
          pinky: clamp(tgtR.fingers.pinky - 0.035 * gEnv, 0.18, 0.7),
        };
      }
    }

    // Smooth upper-body posture follow-through coupled to dominant gesturing arm
    const postureShift = dominantSide * gEnv * 0.018 * ms;
    const attentiveLean = this.state === 'Listening' ? 0.012 * ms : 0;

    this.current.headPitch = damp(this.current.headPitch, tgtHeadPitch * ms, 4.8, dt);
    this.current.headYaw = damp(this.current.headYaw, tgtHeadYaw * ms, 4.6, dt);
    this.current.headRoll = damp(this.current.headRoll, tgtHeadRoll * ms, 4.6, dt);
    this.current.spinePitch = this.current.breathChest + this.current.headPitch * 0.14 + attentiveLean;
    this.current.spineYaw = this.current.headYaw * 0.18 + postureShift;
    this.current.spineRoll = this.current.headRoll * 0.14 - postureShift * 0.5;

    const eyeMicroDriftYaw = Math.sin(this.elapsed * 1.65) * 0.012;
    const eyeMicroDriftPitch = Math.cos(this.elapsed * 2.05) * 0.008;
    this.current.leftEyePitch = damp(this.current.leftEyePitch, (this.eyeTargetL.pitch + eyeMicroDriftPitch) * ms, 10.5, dt);
    this.current.leftEyeYaw = damp(this.current.leftEyeYaw, (this.eyeTargetL.yaw + eyeMicroDriftYaw) * ms, 10.5, dt);
    this.current.rightEyePitch = damp(this.current.rightEyePitch, (this.eyeTargetR.pitch + eyeMicroDriftPitch) * ms, 10.5, dt);
    this.current.rightEyeYaw = damp(this.current.rightEyeYaw, (this.eyeTargetR.yaw + eyeMicroDriftYaw) * ms, 10.5, dt);

    const armSmoothLambda = inSpeechFlow && input.hasAudibleSpeech ? 1.55 : 0.95;
    this.dampArm(this.current.leftArm, tgtL, dt, armSmoothLambda);
    this.dampArm(this.current.rightArm, tgtR, dt, armSmoothLambda);

    return this.current;
  }

  private dampArm(cur: ArmPoseTargets, tgt: ArmPoseTargets, dt: number, lambda: number): void {
    cur.shoulderLift = damp(cur.shoulderLift, tgt.shoulderLift, lambda, dt);
    cur.armForward = damp(cur.armForward, tgt.armForward, lambda, dt);
    cur.armOut = damp(cur.armOut, tgt.armOut, lambda, dt);
    cur.foreArmBend = damp(cur.foreArmBend, tgt.foreArmBend, lambda * 1.1, dt);
    cur.foreArmInward = damp(cur.foreArmInward, tgt.foreArmInward, lambda * 1.1, dt);
    cur.foreArmTwist = damp(cur.foreArmTwist, tgt.foreArmTwist, lambda * 1.1, dt);
    cur.wristPitch = damp(cur.wristPitch, tgt.wristPitch, lambda * 1.2, dt);
    cur.wristYaw = damp(cur.wristYaw, tgt.wristYaw, lambda * 1.2, dt);
    cur.wristRoll = damp(cur.wristRoll, tgt.wristRoll, lambda * 1.2, dt);
    cur.fingers.thumb = damp(cur.fingers.thumb, tgt.fingers.thumb, lambda * 1.3, dt);
    cur.fingers.index = damp(cur.fingers.index, tgt.fingers.index, lambda * 1.3, dt);
    cur.fingers.middle = damp(cur.fingers.middle, tgt.fingers.middle, lambda * 1.3, dt);
    cur.fingers.ring = damp(cur.fingers.ring, tgt.fingers.ring, lambda * 1.3, dt);
    cur.fingers.pinky = damp(cur.fingers.pinky, tgt.fingers.pinky, lambda * 1.3, dt);
  }
}
