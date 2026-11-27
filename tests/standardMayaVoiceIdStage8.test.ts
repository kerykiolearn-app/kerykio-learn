import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  kerykioApiPlugin,
} from '../viteKerykioPlugin.ts';
import { OFFICIAL_VOICE_PRESETS } from '../src/services/voiceService.ts';

const INTENDED_MAYA_VOICE_ID = 'iCzRDxXsrROcDYzWimM9';
const STANDARD_MAYA_AGENT_ID = 'agent_2301m7qfdp09ez4akgydte8pkgvf';
const LANGUAGE_PRACTICE_AGENT_ID = 'agent_6401m6h42zgze17ammyt3fw0g28j';

async function startTestServer(): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const plugin: any = kerykioApiPlugin();
  const middlewares: Array<(req: any, res: any, next: () => void) => void> = [];
  const fakeServer = {
    middlewares: {
      use: (fn: (req: any, res: any, next: () => void) => void) => {
        middlewares.push(fn);
      },
    },
  };
  plugin.configureServer(fakeServer);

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
  if (!addr || typeof addr === 'string') throw new Error('Invalid server address');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('STAGE 8 — Standard Maya ElevenLabs Voice ID (iCzRDxXsrROcDYzWimM9) Verification', () => {
  it('8.1 Frontend OFFICIAL_VOICE_PRESETS[0] and TutorSettingsModal align on Voice ID iCzRDxXsrROcDYzWimM9', () => {
    const defaultPreset = OFFICIAL_VOICE_PRESETS.find((v) => v.id === 'female-01');
    assert.ok(defaultPreset, 'female-01 preset must exist');
    assert.equal(defaultPreset.name, 'Maya');
    assert.equal(defaultPreset.voice_id, INTENDED_MAYA_VOICE_ID);

    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/tutor/TutorSettingsModal.tsx'),
      'utf8'
    );
    assert.ok(modalSrc.includes(`const voiceId = '${INTENDED_MAYA_VOICE_ID}'`));
  });

  it('8.2 POST /api/tutor/maya/session passes overrides.tts.voiceId = iCzRDxXsrROcDYzWimM9 for STANDARD_MAYA and leaves MAYA_LANGUAGE_PRACTICE untouched', async () => {
    const srv = await startTestServer();
    const origFetch = globalThis.fetch;
    const userHeader = { 'Content-Type': 'application/json', 'x-guest-session-id': 'guest_stage8_voice_tester' };
    const capturedUrls: string[] = [];

    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.startsWith('https://api.elevenlabs.io/')) {
        capturedUrls.push(url);
        return new Response(JSON.stringify({ token: 'mock-convai-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    try {
      const variants = [
        INTENDED_MAYA_VOICE_ID,
        'female-01',
        undefined,
        'jsCqWAovK2LkecY7zXl4', // legacy migrated preset
      ];

      for (const requestedVoiceId of variants) {
        const res = await origFetch(`${srv.baseUrl}/api/tutor/maya/session`, {
          method: 'POST',
          headers: userHeader,
          body: JSON.stringify({
            agentMode: 'STANDARD_MAYA',
            tutorSettings: {
              conversationEngine: 'elevenlabs',
              ...(requestedVoiceId ? { voiceId: requestedVoiceId } : {}),
            },
            userProfile: { preferredName: 'Ala', language: 'pl' },
          }),
        });
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.success, true);
        assert.equal(json.agentId, STANDARD_MAYA_AGENT_ID);
        assert.equal(
          json.overrides?.tts?.voiceId,
          INTENDED_MAYA_VOICE_ID,
          `Expected voiceId ${INTENDED_MAYA_VOICE_ID} for input=${String(requestedVoiceId)}, got ${json.overrides?.tts?.voiceId}`
        );
      }

      // Language Practice Tutor must keep overrides undefined and its own agentId
      const lpRes = await origFetch(`${srv.baseUrl}/api/tutor/maya/session`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({
          agentMode: 'MAYA_LANGUAGE_PRACTICE',
          userProfile: { preferredName: 'Ala', language: 'pl' },
        }),
      });
      assert.equal(lpRes.status, 200);
      const lpJson = await lpRes.json();
      assert.equal(lpJson.agentMode, 'MAYA_LANGUAGE_PRACTICE');
      assert.equal(lpJson.overrides, undefined);
      assert.ok(
        capturedUrls.some((u) => u.includes(LANGUAGE_PRACTICE_AGENT_ID)),
        'Language Practice Agent ID must remain intact'
      );

      await origFetch(`${srv.baseUrl}/api/tutor/maya/mode`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({ agentMode: 'STANDARD_MAYA' }),
      });
    } finally {
      globalThis.fetch = origFetch;
      await srv.close();
    }
  });

  it('8.3 POST /api/voice/tts routes standalone speech requests to ElevenLabs Voice ID iCzRDxXsrROcDYzWimM9', async () => {
    const srv = await startTestServer();
    const origFetch = globalThis.fetch;
    const origKey = process.env.ELEVENLABS_API_KEY;
    process.env.ELEVENLABS_API_KEY = origKey || 'test-eleven-key';
    (globalThis as any).__kerykioElevenCooldownUntil = 0;

    const capturedTtsUrls: string[] = [];
    const fakeMp3 = Uint8Array.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00]);

    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.startsWith('https://api.elevenlabs.io/v1/text-to-speech/')) {
        capturedTtsUrls.push(url);
        return new Response(fakeMp3, {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' },
        });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    try {
      const ttsRes = await origFetch(`${srv.baseUrl}/api/voice/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'Cześć, sprawdźmy wspólnie to równanie.',
          voiceId: 'female-01',
          presetId: 'female-01',
          language: 'pl-PL',
        }),
      });
      assert.equal(ttsRes.status, 200);
      assert.equal(ttsRes.headers.get('content-type'), 'audio/mpeg');
      const audioBytes = new Uint8Array(await ttsRes.arrayBuffer());
      assert.ok(audioBytes.length > 0);
      assert.ok(
        capturedTtsUrls.some((u) => u.includes(`/v1/text-to-speech/${INTENDED_MAYA_VOICE_ID}/stream`)),
        `Expected /v1/text-to-speech/${INTENDED_MAYA_VOICE_ID}/stream call, got: ${capturedTtsUrls.join(', ')}`
      );
    } finally {
      globalThis.fetch = origFetch;
      if (origKey === undefined) delete process.env.ELEVENLABS_API_KEY;
      else process.env.ELEVENLABS_API_KEY = origKey;
      await srv.close();
    }
  });
});
