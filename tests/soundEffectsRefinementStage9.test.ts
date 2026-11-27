import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { soundEffects, type SoundEffectType } from '../src/utils/soundEffects.ts';

interface RecordedParamOp {
  op: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime' | 'setTargetAtTime';
  value: number;
  time: number;
}

function createMockAudioEnv() {
  const oscs: any[] = [];
  const gains: any[] = [];
  const filters: any[] = [];
  const buffers: Float32Array[] = [];
  const bufferSources: any[] = [];
  const compressors: any[] = [];

  const makeParam = (initial = 0) => {
    const ops: RecordedParamOp[] = [];
    return {
      value: initial,
      ops,
      setValueAtTime(v: number, t: number) {
        this.value = v;
        ops.push({ op: 'setValueAtTime', value: v, time: t });
      },
      linearRampToValueAtTime(v: number, t: number) {
        this.value = v;
        ops.push({ op: 'linearRampToValueAtTime', value: v, time: t });
      },
      exponentialRampToValueAtTime(v: number, t: number) {
        this.value = v;
        ops.push({ op: 'exponentialRampToValueAtTime', value: v, time: t });
      },
      setTargetAtTime(v: number, t: number) {
        this.value = v;
        ops.push({ op: 'setTargetAtTime', value: v, time: t });
      },
    };
  };

  class MockAudioContext {
    currentTime = 10;
    sampleRate = 48000;
    state: AudioContextState = 'running';
    destination = { id: 'dest' };
    resume() {
      return Promise.resolve();
    }
    createGain() {
      const node = {
        context: this,
        gain: makeParam(1),
        connectedTo: null as any,
        disconnected: false,
        connect(target: any) {
          this.connectedTo = target;
        },
        disconnect() {
          this.disconnected = true;
        },
      };
      gains.push(node);
      return node;
    }
    createBiquadFilter() {
      const node = {
        context: this,
        type: 'lowpass',
        frequency: makeParam(350),
        Q: makeParam(1),
        connectedTo: null as any,
        disconnected: false,
        connect(target: any) {
          this.connectedTo = target;
        },
        disconnect() {
          this.disconnected = true;
        },
      };
      filters.push(node);
      return node;
    }
    createOscillator() {
      const node = {
        context: this,
        type: 'sine',
        frequency: makeParam(440),
        startedAt: null as number | null,
        stoppedAt: null as number | null,
        onended: null as null | (() => void),
        connectedTo: null as any,
        disconnected: false,
        connect(target: any) {
          this.connectedTo = target;
        },
        disconnect() {
          this.disconnected = true;
        },
        start(t = 0) {
          this.startedAt = t;
        },
        stop(t = 0) {
          this.stoppedAt = t;
        },
      };
      oscs.push(node);
      return node;
    }
    createDynamicsCompressor() {
      const node = {
        context: this,
        threshold: makeParam(-24),
        knee: makeParam(30),
        ratio: makeParam(12),
        attack: makeParam(0.003),
        release: makeParam(0.25),
        connectedTo: null as any,
        connect(target: any) {
          this.connectedTo = target;
        },
      };
      compressors.push(node);
      return node;
    }
    createBuffer(_channels: number, length: number) {
      const data = new Float32Array(length);
      buffers.push(data);
      return {
        length,
        getChannelData: () => data,
      };
    }
    createBufferSource() {
      const node = {
        buffer: null as any,
        startedAt: null as number | null,
        stoppedAt: null as number | null,
        onended: null as null | (() => void),
        connectedTo: null as any,
        disconnected: false,
        connect(target: any) {
          this.connectedTo = target;
        },
        disconnect() {
          this.disconnected = true;
        },
        start(t = 0) {
          this.startedAt = t;
        },
        stop(t = 0) {
          this.stoppedAt = t;
        },
      };
      bufferSources.push(node);
      return node;
    }
  }

  return {
    MockAudioContext,
    oscs,
    gains,
    filters,
    buffers,
    bufferSources,
    compressors,
  };
}

describe('Stage 9 — Global UI Sound Effects Softening, Envelopes & Deduplication', () => {
  beforeEach(() => {
    soundEffects.resetCooldownsForTest();
    soundEffects.setEnabled(true);
    soundEffects.setVolume(1.0);
  });

  it('1. Preserves 100% default volume and uses click-free setTargetAtTime volume smoothing', () => {
    const prevWin = (globalThis as any).window;
    const env = createMockAudioEnv();
    (globalThis as any).window = { AudioContext: env.MockAudioContext };
    (soundEffects as any).ctx = null;
    (soundEffects as any).masterGain = null;

    try {
      assert.equal(soundEffects.getVolume(), 1.0, 'Default UI sound volume must remain 100% (1.0)');
      soundEffects.playClick();

      assert.equal(env.compressors.length, 1, 'Master bus should wire soft dynamics compressor headroom limiter');
      const masterGainNode = env.gains[0];
      assert.equal(masterGainNode.gain.value, 1.0, 'Master gain must preserve exact 1.0 volume');

      soundEffects.setVolume(0.75);
      const lastOp = masterGainNode.gain.ops[masterGainNode.gain.ops.length - 1];
      assert.equal(lastOp.op, 'setTargetAtTime', 'Volume adjustments must de-zipper smoothly instead of hard step jumps');
      assert.equal(lastOp.value, 0.75);
    } finally {
      soundEffects.setVolume(1.0);
      (soundEffects as any).ctx = null;
      (soundEffects as any).masterGain = null;
      (globalThis as any).window = prevWin;
    }
  });

  it('2. Schedules smooth 0 -> peak -> 0 envelopes without DC clicks, applies Hann window on swish noise, and disconnects finished nodes', () => {
    const prevWin = (globalThis as any).window;
    const env = createMockAudioEnv();
    (globalThis as any).window = { AudioContext: env.MockAudioContext };
    (soundEffects as any).ctx = null;
    (soundEffects as any).masterGain = null;

    try {
      soundEffects.playNav();
      soundEffects.playNotificationSwish();

      // Nav tone gain is after masterGain + mixBus
      const navGain = env.gains[2];
      assert.ok(navGain, 'Nav tone should allocate GainNode');
      const ops = navGain.gain.ops as RecordedParamOp[];
      assert.equal(ops[0].op, 'setValueAtTime');
      assert.equal(ops[0].value, 0, 'Tone envelope must start cleanly at 0');
      assert.equal(ops[ops.length - 1].op, 'linearRampToValueAtTime');
      assert.equal(ops[ops.length - 1].value, 0, 'Tone envelope must ramp smoothly back to 0 before stop()');
      assert.ok(env.oscs[0].stoppedAt! > ops[ops.length - 1].time, 'Oscillator stop must occur after reaching 0 amplitude');

      // Disconnect cleanup onended
      assert.equal(typeof env.oscs[0].onended, 'function');
      env.oscs[0].onended();
      assert.equal(env.oscs[0].disconnected, true);
      assert.equal(navGain.disconnected, true);

      // Notification swish noise buffer must be Hann-tapered at endpoints
      assert.equal(env.buffers.length, 1);
      const swishBuf = env.buffers[0];
      assert.ok(Math.abs(swishBuf[0]) < 1e-6, 'Hann window must silence noise buffer start sample');
      assert.ok(Math.abs(swishBuf[swishBuf.length - 1]) < 1e-6, 'Hann window must silence noise buffer end sample');
      env.bufferSources[0].onended();
      assert.equal(env.bufferSources[0].disconnected, true);
    } finally {
      (soundEffects as any).ctx = null;
      (soundEffects as any).masterGain = null;
      (globalThis as any).window = prevWin;
    }
  });

  it('3. Deduplicates both direct method bursts and alias overlaps without breaking cooldown resets', () => {
    const prevWin = (globalThis as any).window;
    const env = createMockAudioEnv();
    (globalThis as any).window = { AudioContext: env.MockAudioContext };
    (soundEffects as any).ctx = null;
    (soundEffects as any).masterGain = null;

    try {
      // Rapid direct playClick() bursts should trigger only once (main + sub = 2 oscs)
      soundEffects.playClick();
      soundEffects.playClick();
      soundEffects.playClick();
      assert.equal(env.oscs.length, 2, 'Rapid direct playClick() duplicates must be throttled cleanly');

      // Canonical alias protection: stageComplete + generationComplete within cooldown -> 1 chord (4 notes)
      soundEffects.play('stageComplete');
      const countAfterStage = env.oscs.length;
      assert.equal(countAfterStage, 6);
      soundEffects.playGenerationComplete();
      soundEffects.playSuccess();
      assert.equal(env.oscs.length, 6, 'Overlapping stageComplete/generationComplete/success calls must deduplicate');

      // Resetting cooldown allows playback again
      soundEffects.resetCooldownsForTest();
      soundEffects.playClick();
      assert.equal(env.oscs.length, 8);
    } finally {
      (soundEffects as any).ctx = null;
      (soundEffects as any).masterGain = null;
      (globalThis as any).window = prevWin;
    }
  });

  it('4. Safely handles all 23 SoundEffectType cues in headless Node environments without AudioContext', () => {
    const allTypes: SoundEffectType[] = [
      'click',
      'cardFlip',
      'menuOpen',
      'menuClose',
      'generationComplete',
      'goalCreated',
      'quizCompleted',
      'sessionCompleted',
      'messageSent',
      'newChat',
      'popupOpen',
      'popupClose',
      'processStart',
      'notification',
      'notificationSwish',
      'quizCorrect',
      'quizIncorrect',
      'flashcardMastered',
      'tutorListening',
      'nav',
      'pop',
      'stageComplete',
      'stageProgress',
    ];
    for (const type of allTypes) {
      soundEffects.resetCooldownsForTest();
      assert.doesNotThrow(() => soundEffects.play(type));
    }
  });
});
