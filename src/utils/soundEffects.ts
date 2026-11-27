// ============================================================================
// Kerykio Learn - Sound Effects Utility (Web Audio API)
// Provides subtle, premium synthesized audio cues for key UI interactions.
// Configurable and easily toggled off by the user.
// ============================================================================

const STORAGE_KEY = 'kerykio_sound_fx_enabled';
const STORAGE_VOLUME_KEY = 'kerykio_sound_fx_volume';

type SoundFxListener = (enabled?: boolean, volume?: number) => void;

export type SoundEffectType =
  | 'click'
  | 'cardFlip'
  | 'menuOpen'
  | 'menuClose'
  | 'generationComplete'
  | 'goalCreated'
  | 'quizCompleted'
  | 'sessionCompleted'
  | 'messageSent'
  | 'newChat'
  | 'popupOpen'
  | 'popupClose'
  | 'processStart'
  | 'notification'
  | 'notificationSwish'
  | 'quizCorrect'
  | 'quizIncorrect'
  | 'flashcardMastered'
  | 'tutorListening'
  | 'nav'
  | 'pop'
  | 'stageComplete'
  | 'stageProgress';

const CANONICAL_COOLDOWN_KEY: Partial<Record<SoundEffectType, SoundEffectType>> = {
  stageComplete: 'generationComplete',
  stageProgress: 'click',
  notificationSwish: 'notification',
};

const COOLDOWN_MS: Partial<Record<SoundEffectType, number>> = {
  flashcardMastered: 650,
  sessionCompleted: 650,
  quizCompleted: 500,
  generationComplete: 420,
  goalCreated: 380,
  notification: 85,
  cardFlip: 75,
  nav: 65,
  pop: 65,
  click: 55,
};

interface SoftToneSpec {
  startFreq: number;
  endFreq?: number;
  subStartFreq?: number;
  subEndFreq?: number;
  filterFreq?: number;
  peakGain?: number;
  attackSec?: number;
  freqDurationSec?: number;
  decaySec?: number;
  delaySec?: number;
}

class SoundEffectsService {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private mixBus: GainNode | null = null;
  private enabled: boolean = true;
  private volume: number = 1.0;
  private listeners: Set<SoundFxListener> = new Set();
  private lastPlayedAt: Partial<Record<SoundEffectType, number>> = {};
  private dispatchingFromPlay: boolean = false;

  private shouldThrottle(sound: SoundEffectType): boolean {
    const key = CANONICAL_COOLDOWN_KEY[sound] ?? sound;
    const minInterval = COOLDOWN_MS[key] ?? 45;
    const now = typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
    const prev = this.lastPlayedAt[key];
    if (prev !== undefined && now - prev < minInterval) {
      return true;
    }
    this.lastPlayedAt[key] = now;
    return false;
  }

  private guardDirectCall(sound: SoundEffectType): boolean {
    if (!this.enabled || this.volume <= 0) return false;
    if (this.dispatchingFromPlay) return true;
    return !this.shouldThrottle(sound);
  }

  public resetCooldownsForTest(): void {
    this.lastPlayedAt = {};
  }

  constructor() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored !== null) {
        this.enabled = stored === 'true';
      }
      const storedVol = localStorage.getItem(STORAGE_VOLUME_KEY);
      if (storedVol !== null) {
        const v = parseFloat(storedVol);
        if (!isNaN(v) && v >= 0 && v <= 1) {
          this.volume = v;
        } else {
          this.volume = 1.0;
        }
      } else {
        this.volume = 1.0;
      }
    } catch {
      this.enabled = true;
      this.volume = 1.0;
    }
  }

  public subscribe(listener: SoundFxListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((l) => {
      try { l(this.enabled, this.volume); } catch {}
    });
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    try {
      localStorage.setItem(STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage errors
    }
    this.notify();
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1, vol));
    this.volume = clamped;
    if (this.ctx && this.masterGain) {
      try {
        const param = this.masterGain.gain;
        if (typeof param.setTargetAtTime === 'function') {
          param.setTargetAtTime(clamped, this.ctx.currentTime, 0.015);
        } else {
          param.setValueAtTime(clamped, this.ctx.currentTime);
        }
      } catch {}
    }
    try {
      localStorage.setItem(STORAGE_VOLUME_KEY, String(clamped));
    } catch {}
    this.notify();
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {}
  }

  private getContext(): AudioContext | null {
    if (!this.enabled || this.volume <= 0 || typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.ctx) {
        this.getMasterDestination(this.ctx);
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private getMasterDestination(ctx: AudioContext): AudioNode {
    if (!this.masterGain || this.masterGain.context !== ctx) {
      this.masterGain = ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.volume, ctx.currentTime);
      this.masterGain.connect(ctx.destination);

      this.mixBus = null;

      if (typeof ctx.createDynamicsCompressor === 'function') {
        try {
          const limiter = ctx.createDynamicsCompressor();
          limiter.threshold.setValueAtTime(-4, ctx.currentTime);
          limiter.knee.setValueAtTime(10, ctx.currentTime);
          limiter.ratio.setValueAtTime(3, ctx.currentTime);
          limiter.attack.setValueAtTime(0.004, ctx.currentTime);
          limiter.release.setValueAtTime(0.08, ctx.currentTime);
          limiter.connect(this.masterGain);

          const bus = ctx.createGain();
          bus.gain.setValueAtTime(1.0, ctx.currentTime);
          bus.connect(limiter);

          this.mixBus = bus;
        } catch {
          this.mixBus = null;
        }
      }
    }
    return this.mixBus ?? this.masterGain;
  }

  /**
   * Planuje pojedynczy, miękki ton Web Audio API z bezpieczną obwiednią 0 -> peak -> 0
   * bez skoków DC/trzasków i z automatycznym odpinaniem węzłów po zakończeniu.
   */
  private scheduleSoftTone(ctx: AudioContext, spec: SoftToneSpec): void {
    const dest = this.getMasterDestination(ctx);
    const lookahead = ctx.state === 'suspended' ? 0.008 : 0.003;
    const t0 = ctx.currentTime + lookahead + (spec.delaySec ?? 0);
    const attack = Math.max(0.01, spec.attackSec ?? 0.016);
    const decay = Math.max(attack + 0.03, spec.decaySec ?? 0.09);
    const tailZero = decay + 0.014;
    const freqDur = Math.max(0.02, spec.freqDurationSec ?? Math.max(0.04, decay * 0.78));
    const peak = spec.peakGain ?? 0.08;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    let subOsc: OscillatorNode | null = null;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(spec.startFreq, t0);
    if (spec.endFreq && spec.endFreq !== spec.startFreq) {
      osc.frequency.exponentialRampToValueAtTime(spec.endFreq, t0 + freqDur);
    }

    if (spec.subStartFreq) {
      subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(spec.subStartFreq, t0);
      if (spec.subEndFreq && spec.subEndFreq !== spec.subStartFreq) {
        subOsc.frequency.exponentialRampToValueAtTime(spec.subEndFreq, t0 + freqDur);
      }
    }

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(spec.filterFreq ?? 760, t0);
    if (filter.Q && typeof filter.Q.setValueAtTime === 'function') {
      filter.Q.setValueAtTime(0.65, t0);
    }

    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(0.0001, t0 + 0.002);
    gain.gain.linearRampToValueAtTime(peak, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0005, t0 + decay);
    gain.gain.linearRampToValueAtTime(0, t0 + tailZero);

    osc.connect(filter);
    if (subOsc) subOsc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    osc.onended = () => {
      try {
        osc.disconnect();
        subOsc?.disconnect();
        filter.disconnect();
        gain.disconnect();
      } catch {}
    };

    const stopAt = t0 + tailZero + 0.005;
    osc.start(t0);
    osc.stop(stopAt);
    if (subOsc) {
      subOsc.start(t0);
      subOsc.stop(stopAt);
    }
  }

  private scheduleSoftChord(
    ctx: AudioContext,
    notes: number[],
    opts: {
      stepSec: number;
      filterFreq: number;
      peakGain: number;
      attackSec: number;
      decaySec: number;
    }
  ): void {
    notes.forEach((freq, idx) => {
      this.scheduleSoftTone(ctx, {
        startFreq: freq,
        filterFreq: opts.filterFreq,
        peakGain: opts.peakGain,
        attackSec: opts.attackSec,
        decaySec: opts.decaySec,
        delaySec: idx * opts.stepSec,
      });
    });
  }

  public play(sound: SoundEffectType): void {
    if (!this.enabled || this.volume <= 0) return;
    if (this.shouldThrottle(sound)) return;
    this.dispatchingFromPlay = true;
    try {
      switch (sound) {
        case 'click': this.playClick(); break;
        case 'cardFlip': this.playCardFlip(); break;
        case 'menuOpen': this.playMenuOpen(); break;
        case 'menuClose': this.playMenuClose(); break;
        case 'generationComplete': this.playGenerationComplete(); break;
        case 'goalCreated': this.playGoalCreated(); break;
        case 'quizCompleted': this.playQuizCompleted(); break;
        case 'sessionCompleted': this.playSessionCompleted(); break;
        case 'messageSent': this.playMessageSent(); break;
        case 'newChat': this.playNewChat(); break;
        case 'popupOpen': this.playPopupOpen(); break;
        case 'popupClose': this.playPopupClose(); break;
        case 'processStart': this.playProcessStart(); break;
        case 'notification': this.playNotificationSwoosh(); break;
        case 'notificationSwish': this.playNotificationSwish(); break;
        case 'quizCorrect': this.playQuizCorrect(); break;
        case 'quizIncorrect': this.playQuizIncorrect(); break;
        case 'flashcardMastered': this.playFlashcardMastered(); break;
        case 'tutorListening': this.playTutorListening(); break;
        case 'nav': this.playNav(); break;
        case 'pop': this.playPop(); break;
        case 'stageComplete': this.playStageComplete(); break;
        case 'stageProgress': this.playStageProgress(); break;
      }
    } finally {
      this.dispatchingFromPlay = false;
    }
  }

  // Soft, warm, fluid click for buttons (velvety sine fundamental, zero harsh transient)
  public playClick(): void {
    if (!this.guardDirectCall('click')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 330,
        endFreq: 215,
        subStartFreq: 165,
        subEndFreq: 108,
        filterFreq: 720,
        peakGain: 0.088,
        attackSec: 0.013,
        freqDurationSec: 0.055,
        decaySec: 0.068,
      });
    } catch {
      // Audio error catch
    }
  }

  // Smooth, airy navigation switch cue
  public playNav(): void {
    if (!this.guardDirectCall('nav')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 315,
        endFreq: 415,
        filterFreq: 760,
        peakGain: 0.078,
        attackSec: 0.016,
        freqDurationSec: 0.07,
        decaySec: 0.088,
      });
    } catch {}
  }

  // Warm droplet pop for toggles and switches
  public playPop(): void {
    if (!this.guardDirectCall('pop')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 275,
        endFreq: 350,
        subStartFreq: 138,
        subEndFreq: 175,
        filterFreq: 680,
        peakGain: 0.085,
        attackSec: 0.014,
        freqDurationSec: 0.06,
        decaySec: 0.082,
      });
    } catch {}
  }

  // Silky tactile air-flip sound for flashcards and interactive cards
  public playCardFlip(): void {
    if (!this.guardDirectCall('cardFlip')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 240,
        endFreq: 370,
        filterFreq: 640,
        peakGain: 0.07,
        attackSec: 0.018,
        freqDurationSec: 0.08,
        decaySec: 0.095,
      });
    } catch {}
  }

  // Warm upward gentle glass chime when opening menus/modals
  public playMenuOpen(): void {
    if (!this.guardDirectCall('menuOpen')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 315,
        endFreq: 470,
        filterFreq: 740,
        peakGain: 0.078,
        attackSec: 0.022,
        freqDurationSec: 0.115,
        decaySec: 0.14,
      });
    } catch {}
  }

  // Gentle downward glass chime when closing menus/modals
  public playMenuClose(): void {
    if (!this.guardDirectCall('menuClose')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 450,
        endFreq: 295,
        filterFreq: 720,
        peakGain: 0.072,
        attackSec: 0.02,
        freqDurationSec: 0.1,
        decaySec: 0.125,
      });
    } catch {}
  }

  // Harmonic warm chime when generation finishes (C4 Major 7th)
  public playGenerationComplete(): void {
    if (!this.guardDirectCall('generationComplete')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftChord(ctx, [261.63, 329.63, 392.00, 493.88], {
        stepSec: 0.072,
        filterFreq: 860,
        peakGain: 0.078,
        attackSec: 0.026,
        decaySec: 0.4,
      });
    } catch {}
  }

  // Warm chord when a goal is created or marked
  public playGoalCreated(): void {
    if (!this.guardDirectCall('goalCreated')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftChord(ctx, [220, 277.18, 329.63, 440], {
        stepSec: 0.068,
        filterFreq: 820,
        peakGain: 0.078,
        attackSec: 0.024,
        decaySec: 0.35,
      });
    } catch {}
  }

  // Soft celebratory chord when completing a quiz
  public playQuizCompleted(): void {
    if (!this.guardDirectCall('quizCompleted')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftChord(ctx, [261.63, 329.63, 392.00, 523.25], {
        stepSec: 0.076,
        filterFreq: 900,
        peakGain: 0.084,
        attackSec: 0.026,
        decaySec: 0.42,
      });
    } catch {}
  }

  // Resolution chime when finishing a learning/tutor session
  public playSessionCompleted(): void {
    if (!this.guardDirectCall('sessionCompleted')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftChord(ctx, [220, 277.18, 329.63, 440], {
        stepSec: 0.082,
        filterFreq: 840,
        peakGain: 0.082,
        attackSec: 0.026,
        decaySec: 0.44,
      });
    } catch {}
  }

  // Success bell
  public playSuccess(): void {
    if (!this.guardDirectCall('generationComplete')) return;
    const prev = this.dispatchingFromPlay;
    this.dispatchingFromPlay = true;
    try {
      this.playGenerationComplete();
    } finally {
      this.dispatchingFromPlay = prev;
    }
  }

  // Level up chime
  public playLevelUp(): void {
    if (!this.guardDirectCall('quizCompleted')) return;
    const prev = this.dispatchingFromPlay;
    this.dispatchingFromPlay = true;
    try {
      this.playQuizCompleted();
    } finally {
      this.dispatchingFromPlay = prev;
    }
  }

  // Error gentle warm low tone (no harsh sawtooth)
  public playError(): void {
    if (!this.guardDirectCall('quizIncorrect')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 215,
        endFreq: 160,
        filterFreq: 480,
        peakGain: 0.078,
        attackSec: 0.022,
        freqDurationSec: 0.16,
        decaySec: 0.18,
      });
    } catch {}
  }

  // Silky ascending send tone
  public playMessageSent(): void {
    if (!this.guardDirectCall('messageSent')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 280,
        endFreq: 465,
        filterFreq: 760,
        peakGain: 0.078,
        attackSec: 0.018,
        freqDurationSec: 0.1,
        decaySec: 0.12,
      });
    } catch {}
  }

  // Fresh warm double-chime for New Chat
  public playNewChat(): void {
    if (!this.guardDirectCall('newChat')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftChord(ctx, [392.00, 587.33], {
        stepSec: 0.068,
        filterFreq: 860,
        peakGain: 0.076,
        attackSec: 0.018,
        decaySec: 0.18,
      });
    } catch {}
  }

  // Soft ascending tactile slide for popup opening
  public playPopupOpen(): void {
    if (!this.guardDirectCall('popupOpen')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 300,
        endFreq: 455,
        filterFreq: 740,
        peakGain: 0.076,
        attackSec: 0.018,
        freqDurationSec: 0.09,
        decaySec: 0.12,
      });
    } catch {}
  }

  // Gentle descending chime for popup closing
  public playPopupClose(): void {
    if (!this.guardDirectCall('popupClose')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 435,
        endFreq: 280,
        filterFreq: 720,
        peakGain: 0.072,
        attackSec: 0.016,
        freqDurationSec: 0.08,
        decaySec: 0.11,
      });
    } catch {}
  }

  // Warm gentle tone when starting a generation process
  public playProcessStart(): void {
    if (!this.guardDirectCall('processStart')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 260,
        endFreq: 395,
        filterFreq: 680,
        peakGain: 0.076,
        attackSec: 0.022,
        freqDurationSec: 0.1,
        decaySec: 0.155,
      });
    } catch {}
  }

  // Smooth swoosh notification tone
  public playNotificationSwoosh(): void {
    if (!this.guardDirectCall('notification')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 320,
        endFreq: 510,
        filterFreq: 780,
        peakGain: 0.078,
        attackSec: 0.022,
        freqDurationSec: 0.1,
        decaySec: 0.14,
      });
    } catch {}
  }

  // Subtle soft velvety swish notification sound (Hann-windowed noise whisper, zero harsh snap)
  public playNotificationSwish(): void {
    if (!this.guardDirectCall('notification')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      const lookahead = ctx.state === 'suspended' ? 0.008 : 0.003;
      const now = ctx.currentTime + lookahead;
      const bufferSize = Math.max(2, Math.floor(ctx.sampleRate * 0.12));
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        const hann = Math.sin((Math.PI * i) / (bufferSize - 1));
        data[i] = (Math.random() * 2 - 1) * hann;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(560, now);
      filter.frequency.exponentialRampToValueAtTime(310, now + 0.11);
      filter.Q.setValueAtTime(1.8, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.08, now + 0.028);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.11);
      gain.gain.linearRampToValueAtTime(0, now + 0.12);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.getMasterDestination(ctx));

      noise.onended = () => {
        try {
          noise.disconnect();
          filter.disconnect();
          gain.disconnect();
        } catch {}
      };

      noise.start(now);
      noise.stop(now + 0.125);
    } catch (e) {
      console.warn('Error in playNotificationSwish:', e);
    }
  }

  // Quiz: correct answer warm gentle chime
  public playQuizCorrect(): void {
    if (!this.guardDirectCall('quizCorrect')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftChord(ctx, [329.63, 440.00, 554.37], {
        stepSec: 0.068,
        filterFreq: 900,
        peakGain: 0.078,
        attackSec: 0.022,
        decaySec: 0.26,
      });
    } catch {}
  }

  // Quiz: incorrect answer gentle warm low cue
  public playQuizIncorrect(): void {
    if (!this.guardDirectCall('quizIncorrect')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 215,
        endFreq: 168,
        filterFreq: 520,
        peakGain: 0.076,
        attackSec: 0.022,
        freqDurationSec: 0.16,
        decaySec: 0.18,
      });
    } catch {}
  }

  // Flashcards: mastered card delicate warm sparkle
  public playFlashcardMastered(bypassThrottle = false): void {
    if (!bypassThrottle && !this.guardDirectCall('flashcardMastered')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftChord(ctx, [392.00, 493.88, 659.25], {
        stepSec: 0.062,
        filterFreq: 920,
        peakGain: 0.078,
        attackSec: 0.022,
        decaySec: 0.28,
      });
    } catch {}
  }

  // Tutor: gentle organic listening cue
  public playTutorListening(): void {
    if (!this.guardDirectCall('tutorListening')) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      this.scheduleSoftTone(ctx, {
        startFreq: 315,
        endFreq: 415,
        filterFreq: 730,
        peakGain: 0.07,
        attackSec: 0.022,
        freqDurationSec: 0.12,
        decaySec: 0.16,
      });
    } catch {}
  }

  // Triumphant chime when a major onboarding or learning stage is complete
  public playStageComplete(): void {
    if (!this.guardDirectCall('generationComplete')) return;
    const prev = this.dispatchingFromPlay;
    this.dispatchingFromPlay = true;
    try {
      this.playGenerationComplete();
    } finally {
      this.dispatchingFromPlay = prev;
    }
  }

  // Quick crisp click for progress increments
  public playStageProgress(): void {
    if (!this.guardDirectCall('click')) return;
    const prev = this.dispatchingFromPlay;
    this.dispatchingFromPlay = true;
    try {
      this.playClick();
    } finally {
      this.dispatchingFromPlay = prev;
    }
  }
}

export const soundEffects = new SoundEffectsService();
