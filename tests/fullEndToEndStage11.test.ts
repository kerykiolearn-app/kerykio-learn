import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  kerykioApiPlugin,
  loadApiConfig,
  resolveMayaAgentConfig,
} from '../viteKerykioPlugin.ts';
import {
  MajaCharacterController,
  type MajaPresentationMode,
} from '../src/utils/majaCharacterController.ts';
import {
  computeLipSyncMorphTargets,
  coordinateLipSyncWithExpression,
  createLipSyncState,
} from '../src/utils/tutor3dLipSync.ts';

const STANDARD_AGENT_ID = 'agent_2301m7qfdp09ez4akgydte8pkgvf';
const STANDARD_VOICE_ID = 'iCzRDxXsrROcDYzWimM9';
const LANGUAGE_PRACTICE_AGENT_ID = 'agent_6401m6h42zgze17ammyt3fw0g28j';

async function startTestServer(): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const plugin: any = kerykioApiPlugin();
  const middlewares: Array<(req: any, res: any, next: () => void) => void> = [];
  plugin.configureServer({
    middlewares: {
      use: (fn: (req: any, res: any, next: () => void) => void) => {
        middlewares.push(fn);
      },
    },
  });

  const server = http.createServer((req, res) => {
    let idx = 0;
    const next = () => {
      const mw = middlewares[idx++];
      if (mw) {
        mw(req, res, next);
      } else if (!res.writableEnded) {
        res.statusCode = 404;
        res.end('Not found');
      }
    };
    next();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Invalid address');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('STAGE 11 — End-to-End Standard Maya, Voice ID, 3D Character Modes & Regression', () => {
  it('11.1 Full conversational lifecycle & lip-sync coordination work seamlessly across Silhouette 1, Silhouette 2, and Head-Only', () => {
    const modes: MajaPresentationMode[] = ['silhouette1', 'silhouette2', 'headOnly'];

    for (const mode of modes) {
      const controller = new MajaCharacterController(mode);
      const lipState = createLipSyncState();

      // 1. Waiting Idle (subtle living motion, no continuous smile)
      for (let i = 0; i < 60; i += 1) {
        const f = controller.update(1 / 30, {
          tutorState: 'idle',
          hasAudibleSpeech: false,
          audioEnergy: 0,
          speechText: '',
          isUserDragging: false,
          isReturningFromDrag: false,
          motionScale: 1,
        });
        assert.equal(f.state, 'Idle');
        assert.ok(f.expression.mouthSmile <= 0.02);
      }

      // 2. Listening -> Thinking -> Encouraging Speaking -> Serious Speaking -> UserInteraction -> ReturningToNeutral
      const stages: Array<{
        state: 'listening' | 'thinking' | 'speaking' | 'happy' | 'idle';
        speech: string;
        drag?: boolean;
        returning?: boolean;
      }> = [
        { state: 'listening', speech: '' },
        { state: 'thinking', speech: '' },
        { state: 'speaking', speech: 'Brawo! Świetnie rozwiązałeś ten krok.' },
        { state: 'speaking', speech: 'Uwaga: w tym wzorze jest poważny błąd.' },
        { state: 'idle', speech: '', drag: true },
        { state: 'idle', speech: '', returning: true },
      ];

      for (const st of stages) {
        for (let step = 0; step < 20; step += 1) {
          const speaking = st.state === 'speaking';
          const lip = computeLipSyncMorphTargets(
            {
              dt: 1 / 30,
              nowMs: step * 33,
              speakingActive: speaking,
              tutorState: st.state,
              rawVol: speaking ? 0.55 : 0,
              bands: speaking
                ? { rms: 0.55, low: 0.42, mid: 0.58, high: 0.25 }
                : { rms: 0, low: 0, mid: 0, high: 0 },
              spokenPhrase: st.speech,
              phraseUpdatedAtMs: 0,
              playbackProgress: speaking ? step / 19 : undefined,
            },
            lipState
          );

          const pose = controller.update(1 / 30, {
            tutorState: st.state,
            hasAudibleSpeech: lip.hasAudibleSpeech,
            audioEnergy: speaking ? 0.55 : 0,
            speechText: st.speech,
            isUserDragging: Boolean(st.drag),
            isReturningFromDrag: Boolean(st.returning),
            motionScale: 1,
          });
          const coord = coordinateLipSyncWithExpression(
            lip,
            pose.expression,
            pose.emotion,
            speaking ? 0.55 : 0
          );

          if (mode === 'headOnly') {
            assert.equal(pose.leftArm, undefined);
            assert.equal(pose.rightArm, undefined);
            assert.equal(pose.fullBody, undefined);
          } else if (mode === 'silhouette1') {
            assert.ok(pose.leftArm && pose.rightArm);
            assert.equal(pose.fullBody, undefined);
          } else {
            assert.ok(pose.leftArm && pose.rightArm);
            assert.ok(pose.fullBody);
            assert.equal(pose.fullBody.stageX, 0);
            assert.equal(pose.fullBody.stageZ, 0);
          }

          if (st.speech.includes('poważny błąd')) {
            assert.equal(coord.mouthSmile, 0, `${mode}: serious explanation must not smile`);
          }
        }
      }

      controller.dispose();
    }
  });

  it('11.2 Backend Standard Maya session uses new Agent ID + Voice ID iCzRDxXsrROcDYzWimM9 with zero impact on Language Practice', async () => {
    const cfg = loadApiConfig();
    assert.equal(cfg.elevenlabsAgentId, STANDARD_AGENT_ID);
    assert.equal(cfg.elevenlabsLanguagePracticeAgentId, LANGUAGE_PRACTICE_AGENT_ID);

    const stdCfg = resolveMayaAgentConfig('STANDARD_MAYA', cfg);
    assert.equal(stdCfg.ok, true);
    if (stdCfg.ok) assert.equal(stdCfg.agentId, STANDARD_AGENT_ID);

    const lpCfg = resolveMayaAgentConfig('MAYA_LANGUAGE_PRACTICE', cfg);
    assert.equal(lpCfg.ok, true);
    if (lpCfg.ok) assert.equal(lpCfg.agentId, LANGUAGE_PRACTICE_AGENT_ID);

    const srv = await startTestServer();
    const origFetch = globalThis.fetch;
    const headers = { 'Content-Type': 'application/json', 'x-guest-session-id': 'guest_stage11_e2e_user' };

    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.startsWith('https://api.elevenlabs.io/v1/convai/conversation/token')) {
        return new Response(JSON.stringify({ token: 'stage11-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    try {
      const sRes = await origFetch(`${srv.baseUrl}/api/tutor/maya/session`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          agentMode: 'STANDARD_MAYA',
          tutorSettings: { conversationEngine: 'elevenlabs', voiceId: STANDARD_VOICE_ID },
          userProfile: { preferredName: 'Ewa', language: 'pl' },
        }),
      });
      assert.equal(sRes.status, 200);
      const sJson = await sRes.json();
      assert.equal(sJson.agentId, STANDARD_AGENT_ID);
      assert.equal(sJson.overrides?.tts?.voiceId, STANDARD_VOICE_ID);

      const lpRes = await origFetch(`${srv.baseUrl}/api/tutor/maya/session`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          agentMode: 'MAYA_LANGUAGE_PRACTICE',
          userProfile: { preferredName: 'Ewa', language: 'pl' },
        }),
      });
      assert.equal(lpRes.status, 200);
      const lpJson = await lpRes.json();
      assert.equal(lpJson.agentMode, 'MAYA_LANGUAGE_PRACTICE');
      assert.equal(lpJson.overrides, undefined);

      await origFetch(`${srv.baseUrl}/api/tutor/maya/mode`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ agentMode: 'STANDARD_MAYA' }),
      });
    } finally {
      globalThis.fetch = origFetch;
      await srv.close();
    }
  });
});
