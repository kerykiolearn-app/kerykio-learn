import type { MajaBehaviorState } from './majaBehaviorController.ts';
import type {
  MajaCharacterInput,
  MajaFacialExpressionTargets,
} from './majaCharacterController.ts';

export interface HeadOnlyPoseOutput {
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
  expression: MajaFacialExpressionTargets;
  waitingBehaviorActive: boolean;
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
  eyeSquint: 0.015,
  eyeWide: 0,
  cheekSquint: 0,
  noseSneer: 0,
});

function speechCueKind(text?: string): 'question' | 'warm' | 'emphasis' | 'neutral' {
  const s = (text || '').trim().toLowerCase();
  if (!s) return 'neutral';
  if (s.includes('?') || /\b(dlaczego|jak|czy |co |kiedy|why|how|what)\b/.test(s)) {
    return 'question';
  }
  if (/\b(cześć|witaj|świetn|brawo|super|dobrze|miło|hello|great|welcome)\b/.test(s)) {
    return 'warm';
  }
  if (/\b(ważne|uwaga|zobacz|spójrz|pamiętaj|krok|key|important|notice)\b/.test(s)) {
    return 'emphasis';
  }
  return 'neutral';
}

/**
 * Dedykowany profil zachowania dla trybu samej głowy (`framing === 'head'`).
 * Nie dziedziczy animacji rąk ani ciężkich ruchów tułowia z trybów sylwetki:
 * - W oczekiwaniu: naturalne mruganie, drobne zmiany spojrzenia, sporadyczne małe ruchy głowy i mikro-ekspresje.
 * - Po starcie rozmowy: płynne wygaszenie zachowań oczekiwania, skupienie wzroku na użytkowniku,
 *   naturalny kontakt wzrokowy z okazjonalnym krótkim zerknięciem w bok i subtelnymi przechyłami głowy.
 * - Podczas mowy: powściągliwe ruchy głowy dopasowane konwersacyjnie i koordynacja mimiki bez ingerencji w lip-sync.
 */
export class MajaHeadOnlyController {
  private paused = false;
  private elapsed = 0;
  private seed = 7919;
  private wasInConversation = false;
  private waitingBehaviorActive = true;

  // Head cue interpolation (occasional small cues — never continuous rotation)
  private headStart = { pitch: 0, yaw: 0, roll: 0 };
  private headTarget = { pitch: 0, yaw: 0, roll: 0 };
  private headCueProgress = 1;
  private headCueDuration = 1.4;
  private nextHeadCueAt = 1.1;

  // Eye gaze & brief look-away return scheduling
  private eyeTargetL = { pitch: 0.005, yaw: 0.003 };
  private eyeTargetR = { pitch: 0.005, yaw: -0.003 };
  private eyeHold = { pitch: 0.005, yaw: 0 };
  private isBriefGlanceAway = false;
  private nextEyeCueAt = 0.85;

  // Variable natural blinking
  private nextBlinkAt = 1.6;
  private blinkProgress = -1;

  // Subtle waiting / conversational facial micro-expression pulse
  private microExpTarget = { browInner: 0.03, browOuter: 0, eyeSquint: 0.015, dimple: 0.015 };
  private nextMicroExpAt = 1.9;

  // Smooth conversational head accent pulse during speech
  private speechAccentStart = 0;
  private speechAccentDuration = 0.9;
  private speechAccentUntil = -1;
  private speechAccentPitch = 0;
  private speechAccentRoll = 0;
  private nextSpeechAccentAt = 0.6;

  private output: HeadOnlyPoseOutput = {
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
    waitingBehaviorActive: true,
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

  public isWaitingBehaviorActive(): boolean {
    return this.waitingBehaviorActive;
  }

  public update(
    dtRaw: number,
    state: MajaBehaviorState,
    input: MajaCharacterInput
  ): HeadOnlyPoseOutput {
    if (this.paused) {
      return this.output;
    }

    const dt = clamp(dtRaw, 0.001, 0.05);
    const ms = clamp(input.motionScale, 0, 1);
    this.elapsed += dt;

    const inConversation =
      state === 'Listening' ||
      state === 'Speaking' ||
      state === 'Thinking' ||
      state === 'Reacting';
    const isSpeaking = state === 'Speaking' || input.hasAudibleSpeech;
    const isThinking = state === 'Thinking' || input.tutorState === 'thinking';

    // Stop waiting behavior smoothly as soon as conversation begins & orient gaze toward user
    if (inConversation && !this.wasInConversation) {
      this.waitingBehaviorActive = false;
      this.headStart = {
        pitch: this.output.headPitch,
        yaw: this.output.headYaw,
        roll: this.output.headRoll,
      };
      this.headTarget = {
        pitch: 0.015,
        yaw: 0,
        roll: this.randRange(-0.025, 0.025),
      };
      this.headCueDuration = 0.58;
      this.headCueProgress = 0;
      this.nextHeadCueAt = this.elapsed + this.randRange(1.8, 3.0);

      this.isBriefGlanceAway = false;
      this.eyeHold = { pitch: 0.006, yaw: 0 };
      this.eyeTargetL = { pitch: 0.006, yaw: 0.003 };
      this.eyeTargetR = { pitch: 0.006, yaw: -0.003 };
      this.nextEyeCueAt = this.elapsed + this.randRange(1.6, 2.8);
    } else if (!inConversation && state === 'Idle') {
      this.waitingBehaviorActive = true;
    } else if (inConversation) {
      this.waitingBehaviorActive = false;
    }
    this.wasInConversation = inConversation;

    // 1. Variable natural blinking
    let blinkVal = 0;
    if (ms > 0) {
      if (this.elapsed >= this.nextBlinkAt && this.blinkProgress < 0) {
        this.blinkProgress = 0;
        const isDouble = this.nextRand() < 0.17;
        this.nextBlinkAt = this.elapsed + (isDouble ? 0.27 : this.randRange(2.2, 5.5));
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
    this.output.blink = blinkVal;

    // Very light breath coupling (no heavy torso or shoulder motion)
    const breathWave = Math.sin(this.elapsed * 1.22);
    this.output.breathChest = breathWave * 0.0055 * ms;
    this.output.breathShoulder = Math.sin(this.elapsed * 1.22 - 0.5) * 0.0035 * ms;

    // 2. Eye gaze scheduling: waiting subtle curiosity vs focused conversational contact + brief glances
    if (this.elapsed >= this.nextEyeCueAt) {
      if (isThinking) {
        this.isBriefGlanceAway = true;
        const glanceSide = this.nextRand() < 0.5 ? 1 : -1;
        this.eyeHold = {
          pitch: this.randRange(0.035, 0.075),
          yaw: glanceSide * this.randRange(0.055, 0.105),
        };
        this.nextEyeCueAt = this.elapsed + this.randRange(1.1, 2.1);
      } else if (inConversation) {
        if (this.isBriefGlanceAway) {
          // Always return attention smoothly back to user after brief glance away
          this.isBriefGlanceAway = false;
          this.eyeHold = {
            pitch: this.randRange(-0.012, 0.014),
            yaw: this.randRange(-0.02, 0.02),
          };
          this.nextEyeCueAt = this.elapsed + this.randRange(2.0, 3.8);
        } else if (this.nextRand() < 0.24) {
          // Occasional brief glance away
          this.isBriefGlanceAway = true;
          const side = this.nextRand() < 0.5 ? 1 : -1;
          this.eyeHold = {
            pitch: this.randRange(-0.035, 0.035),
            yaw: side * this.randRange(0.055, 0.095),
          };
          this.nextEyeCueAt = this.elapsed + this.randRange(0.5, 0.95);
        } else {
          // Gentle natural eye-contact micro-adjustment
          this.eyeHold = {
            pitch: this.randRange(-0.014, 0.014),
            yaw: this.randRange(-0.022, 0.022),
          };
          this.nextEyeCueAt = this.elapsed + this.randRange(1.4, 2.7);
        }
      } else {
        // Waiting behavior: subtle gaze changes without fixed stare
        const centerBias = this.nextRand() < 0.45;
        this.isBriefGlanceAway = !centerBias;
        this.eyeHold = centerBias
          ? { pitch: this.randRange(-0.016, 0.016), yaw: this.randRange(-0.024, 0.024) }
          : {
              pitch: this.randRange(-0.048, 0.042),
              yaw: (this.nextRand() < 0.5 ? 1 : -1) * this.randRange(0.045, 0.095),
            };
        this.nextEyeCueAt = this.elapsed + this.randRange(1.1, 2.5);
      }

      this.eyeTargetL = { pitch: this.eyeHold.pitch, yaw: this.eyeHold.yaw + 0.003 };
      this.eyeTargetR = { pitch: this.eyeHold.pitch, yaw: this.eyeHold.yaw - 0.003 };
    }

    // 3. Occasional subtle head poses (bounded tightly to avoid continuous rotation)
    if (this.elapsed >= this.nextHeadCueAt) {
      this.headStart = { ...this.headTarget };
      if (state === 'UserInteraction' || state === 'ReturningToNeutral') {
        this.headTarget = { pitch: 0.01, yaw: 0, roll: 0 };
        this.headCueDuration = 0.7;
        this.nextHeadCueAt = this.elapsed + 1.4;
      } else if (isThinking) {
        this.headTarget = {
          pitch: this.randRange(-0.055, -0.02),
          yaw: (this.nextRand() < 0.5 ? 1 : -1) * this.randRange(0.06, 0.11),
          roll: this.randRange(-0.05, 0.05),
        };
        this.headCueDuration = this.randRange(1.1, 1.6);
        this.nextHeadCueAt = this.elapsed + this.headCueDuration + this.randRange(2.0, 3.6);
      } else if (inConversation) {
        // Stay facing user with occasional subtle head tilt & tiny natural shift
        const holdNeutral = this.nextRand() < 0.36;
        this.headTarget = holdNeutral
          ? { pitch: 0.012, yaw: this.randRange(-0.02, 0.02), roll: this.randRange(-0.02, 0.02) }
          : {
              pitch: this.randRange(-0.032, 0.038),
              yaw: this.randRange(-0.068, 0.068),
              roll: this.randRange(-0.058, 0.058),
            };
        this.headCueDuration = this.randRange(0.95, 1.55);
        this.nextHeadCueAt = this.elapsed + this.headCueDuration + this.randRange(1.8, 3.5);
      } else {
        // Waiting behavior: occasional small head adjustments separated by calm pauses
        const settleCenter = this.nextRand() < 0.35;
        this.headTarget = settleCenter
          ? { pitch: 0.006, yaw: this.randRange(-0.018, 0.018), roll: 0 }
          : {
              pitch: this.randRange(-0.038, 0.034),
              yaw: this.randRange(-0.08, 0.08),
              roll: this.randRange(-0.04, 0.04),
            };
        this.headCueDuration = this.randRange(1.15, 1.85);
        this.nextHeadCueAt = this.elapsed + this.headCueDuration + this.randRange(2.4, 4.6);
      }
      this.headCueProgress = 0;
    }

    if (this.headCueProgress < 1) {
      this.headCueProgress = Math.min(1, this.headCueProgress + dt / this.headCueDuration);
    }
    const easedHead = easeInOutCubic(this.headCueProgress);
    let tgtHeadPitch = lerp(this.headStart.pitch, this.headTarget.pitch, easedHead);
    let tgtHeadYaw = lerp(this.headStart.yaw, this.headTarget.yaw, easedHead);
    let tgtHeadRoll = lerp(this.headStart.roll, this.headTarget.roll, easedHead);

    // Subtle conversational emphasis envelope during active vocal peaks (never looping sine bounce)
    if (isSpeaking && input.hasAudibleSpeech && input.audioEnergy > 0.14 && this.elapsed >= this.nextSpeechAccentAt) {
      this.speechAccentDuration = this.randRange(0.75, 1.35);
      this.speechAccentStart = this.elapsed;
      this.speechAccentUntil = this.elapsed + this.speechAccentDuration;
      this.speechAccentPitch = this.randRange(0.014, 0.032) * (0.55 + input.audioEnergy * 0.65);
      this.speechAccentRoll = this.randRange(-0.022, 0.022);
      this.nextSpeechAccentAt = this.speechAccentUntil + this.randRange(0.85, 2.0);
    }
    if (this.elapsed <= this.speechAccentUntil) {
      const p = clamp(
        (this.elapsed - this.speechAccentStart) / Math.max(0.25, this.speechAccentDuration),
        0,
        1
      );
      const env = Math.sin(p * Math.PI);
      tgtHeadPitch += this.speechAccentPitch * env;
      tgtHeadRoll += this.speechAccentRoll * env;
    }

    if (state === 'Listening') {
      tgtHeadPitch += 0.018;
      tgtHeadRoll += 0.025;
    } else if (state === 'Reacting' && input.tutorState === 'confused') {
      tgtHeadRoll += 0.068;
      tgtHeadYaw -= 0.045;
    }

    // 4. Waiting & Conversational Facial Micro-Expressions (coordinated without lip-sync conflict)
    if (this.elapsed >= this.nextMicroExpAt) {
      if (inConversation) {
        this.microExpTarget = {
          browInner: this.randRange(0.025, 0.075),
          browOuter: this.randRange(0, 0.045),
          eyeSquint: this.randRange(0.015, 0.045),
          dimple: this.randRange(0.01, 0.045),
        };
        this.nextMicroExpAt = this.elapsed + this.randRange(1.6, 3.2);
      } else {
        // Subtle alive micro-expressions while waiting quietly
        this.microExpTarget = {
          browInner: this.randRange(0.02, 0.07),
          browOuter: this.randRange(0, 0.035),
          eyeSquint: this.randRange(0.01, 0.04),
          dimple: this.randRange(0.005, 0.035),
        };
        this.nextMicroExpAt = this.elapsed + this.randRange(2.1, 4.2);
      }
    }

    const cueKind = speechCueKind(input.speechText);
    const exp = this.output.expression;
    const isWarmReaction = state === 'Reacting' && input.tutorState === 'happy';
    const isConfusedReaction = state === 'Reacting' && input.tutorState === 'confused';

    const tgtSmile = clamp(
      (isWarmReaction ? 0.24 : isSpeaking && cueKind === 'warm' ? 0.14 : state === 'Listening' ? 0.04 : 0),
      0,
      0.3
    );
    const tgtBrowInner = clamp(
      (isThinking
        ? 0.22
        : isSpeaking && cueKind === 'question'
        ? 0.14
        : isSpeaking && cueKind === 'emphasis'
        ? 0.11 + Math.max(0, input.audioEnergy - 0.16) * 0.2
        : this.microExpTarget.browInner + (isSpeaking ? Math.max(0, input.audioEnergy - 0.18) * 0.18 : 0)),
      0,
      0.34
    );
    const tgtBrowOuter = clamp(
      (isSpeaking && cueKind === 'question' ? 0.11 : this.microExpTarget.browOuter),
      0,
      0.18
    );
    const tgtBrowDown = isConfusedReaction ? 0.22 : 0;
    const tgtEyeSquint = clamp(
      this.microExpTarget.eyeSquint + tgtSmile * 0.35 + (isThinking ? 0.04 : 0),
      0,
      0.22
    );
    const tgtEyeWide = isSpeaking && cueKind === 'question' ? 0.06 : 0;
    const tgtCheekSquint = clamp(tgtSmile * 0.42, 0, 0.2);
    const tgtDimple = clamp(this.microExpTarget.dimple + tgtSmile * 0.28, 0, 0.14);

    exp.mouthSmile = damp(exp.mouthSmile, tgtSmile * ms, 6.5, dt);
    exp.mouthFrown = damp(exp.mouthFrown, 0, 6.5, dt);
    exp.mouthDimple = damp(exp.mouthDimple, tgtDimple * ms, 6.0, dt);
    exp.browInnerUp = damp(exp.browInnerUp, tgtBrowInner * ms, 5.5, dt);
    exp.browOuterUp = damp(exp.browOuterUp, tgtBrowOuter * ms, 5.5, dt);
    exp.browDown = damp(exp.browDown, tgtBrowDown * ms, 6.0, dt);
    exp.eyeSquint = damp(exp.eyeSquint, tgtEyeSquint * ms, 6.5, dt);
    exp.eyeWide = damp(exp.eyeWide, tgtEyeWide * ms, 6.0, dt);
    exp.cheekSquint = damp(exp.cheekSquint, tgtCheekSquint * ms, 6.5, dt);
    exp.noseSneer = damp(exp.noseSneer, 0, 7.0, dt);

    // Smooth head & minimal neutral neck follow-through (no inherited torso/body sway)
    const rotLambda = state === 'ReturningToNeutral' ? 5.2 : 5.6;
    this.output.headPitch = damp(this.output.headPitch, tgtHeadPitch * ms, rotLambda, dt);
    this.output.headYaw = damp(this.output.headYaw, tgtHeadYaw * ms, rotLambda, dt);
    this.output.headRoll = damp(this.output.headRoll, tgtHeadRoll * ms, rotLambda, dt);

    this.output.spinePitch = this.output.breathChest * 0.35 + this.output.headPitch * 0.05;
    this.output.spineYaw = this.output.headYaw * 0.06;
    this.output.spineRoll = this.output.headRoll * 0.04;

    const microDriftYaw = Math.sin(this.elapsed * 1.45) * 0.008;
    const microDriftPitch = Math.cos(this.elapsed * 1.85) * 0.005;
    this.output.leftEyePitch = damp(this.output.leftEyePitch, (this.eyeTargetL.pitch + microDriftPitch) * ms, 10.5, dt);
    this.output.leftEyeYaw = damp(this.output.leftEyeYaw, (this.eyeTargetL.yaw + microDriftYaw) * ms, 10.5, dt);
    this.output.rightEyePitch = damp(this.output.rightEyePitch, (this.eyeTargetR.pitch + microDriftPitch) * ms, 10.5, dt);
    this.output.rightEyeYaw = damp(this.output.rightEyeYaw, (this.eyeTargetR.yaw + microDriftYaw) * ms, 10.5, dt);
    this.output.waitingBehaviorActive = this.waitingBehaviorActive;

    return this.output;
  }
}
