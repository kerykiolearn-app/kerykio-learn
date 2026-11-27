import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  kerykioApiPlugin,
  loadApiConfig,
  resolveMayaAgentConfig
} from '../viteKerykioPlugin.ts';

const NEW_STANDARD_AGENT_ID = 'agent_2301m7qfdp09ez4akgydte8pkgvf';
const LEGACY_STANDARD_AGENT_ID = 'agent_7401m48vfnyhf08a3bj1jgxb7712';
const LANGUAGE_PRACTICE_AGENT_ID = 'agent_6401m6h42zgze17ammyt3fw0g28j';

async function startPluginHttpServer(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  let middleware: ((req: any, res: any, next: () => void) => void) | null = null;
  const plugin = kerykioApiPlugin();
  (plugin as any).configureServer({
    middlewares: {
      use: (fn: any) => {
        middleware = fn;
      }
    }
  });
  assert.ok(middleware);

  const server = http.createServer((req, res) => {
    middleware!(req, res, () => {
      res.statusCode = 404;
      res.end('Not found');
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
  };
}

test('NEW STAGE 1 — Standard Maya ElevenLabs Agent ID Update & Isolation', async (t) => {
  await t.test('1.1 loadApiConfig, viteKerykioPlugin.ts i .env używają dokładnie agent_2301m7qfdp09ez4akgydte8pkgvf bez naruszania Language Practice', () => {
    const prevAgentEnv = process.env.ELEVENLABS_AGENT_ID;
    const prevMayaEnv = process.env.ELEVENLABS_MAYA_AGENT_ID;
    delete process.env.ELEVENLABS_AGENT_ID;
    delete process.env.ELEVENLABS_MAYA_AGENT_ID;

    try {
      const cfg = loadApiConfig();
      assert.strictEqual(cfg.elevenlabsAgentId, NEW_STANDARD_AGENT_ID);
      assert.strictEqual(cfg.elevenlabsLanguagePracticeAgentId, LANGUAGE_PRACTICE_AGENT_ID);

      const resolvedStd = resolveMayaAgentConfig('STANDARD_MAYA', cfg);
      assert.strictEqual(resolvedStd.ok, true);
      if (resolvedStd.ok) {
        assert.strictEqual(resolvedStd.agentId, NEW_STANDARD_AGENT_ID);
        assert.strictEqual(resolvedStd.displayName, 'Maya');
      }

      const resolvedDefault = resolveMayaAgentConfig(undefined, cfg);
      assert.strictEqual(resolvedDefault.ok, true);
      if (resolvedDefault.ok) {
        assert.strictEqual(resolvedDefault.agentId, NEW_STANDARD_AGENT_ID);
      }

      const resolvedLp = resolveMayaAgentConfig('MAYA_LANGUAGE_PRACTICE', cfg);
      assert.strictEqual(resolvedLp.ok, true);
      if (resolvedLp.ok) {
        assert.strictEqual(resolvedLp.agentId, LANGUAGE_PRACTICE_AGENT_ID);
        assert.strictEqual(resolvedLp.displayName, 'Maya Language Practice Tutor');
      }

      const envContent = fs.readFileSync(path.join(process.cwd(), '.env'), 'utf8');
      assert.ok(envContent.includes(`ELEVENLABS_AGENT_ID=${NEW_STANDARD_AGENT_ID}`));
      assert.strictEqual(envContent.includes(LEGACY_STANDARD_AGENT_ID), false);

      const pluginSrc = fs.readFileSync(path.join(process.cwd(), 'viteKerykioPlugin.ts'), 'utf8');
      assert.strictEqual(pluginSrc.includes(LEGACY_STANDARD_AGENT_ID), false);
    } finally {
      if (prevAgentEnv !== undefined) process.env.ELEVENLABS_AGENT_ID = prevAgentEnv;
      if (prevMayaEnv !== undefined) process.env.ELEVENLABS_MAYA_AGENT_ID = prevMayaEnv;
    }
  });

  await t.test('1.2 POST /api/tutor/maya/session wysyła żądanie do ElevenLabs z nowym Agent ID oraz zachowuje go po zmianie silnika w ustawieniach', async () => {
    const srv = await startPluginHttpServer();
    const userHeader = {
      'Content-Type': 'application/json',
      'x-guest-session-id': 'guest_stage1_agent_id_tester'
    };

    const capturedElevenUrls: string[] = [];
    const origFetch = globalThis.fetch;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://api.elevenlabs.io/')) {
        capturedElevenUrls.push(url);
        return new Response(JSON.stringify({ token: 'mock-webrtc-token-ok' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return origFetch(input as any, init);
    }) as typeof fetch;

    try {
      // 1. Zmiana silnika w ustawieniach kerykio -> elevenlabs
      const engKerykio = await origFetch(`${srv.baseUrl}/api/tutor/engine`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({ engine: 'kerykio', explicitEngineChange: true })
      });
      assert.strictEqual(engKerykio.status, 200);

      const engEleven = await origFetch(`${srv.baseUrl}/api/tutor/engine`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({ engine: 'elevenlabs', explicitEngineChange: true })
      });
      assert.strictEqual(engEleven.status, 200);

      // 2. Start sesji standardowej Mayi musi użyć agent_2301m7qfdp09ez4akgydte8pkgvf
      const stdRes = await origFetch(`${srv.baseUrl}/api/tutor/maya/session`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({
          agentMode: 'STANDARD_MAYA',
          tutorSettings: { conversationEngine: 'elevenlabs', voiceId: 'iCzRDxXsrROcDYzWimM9' },
          userProfile: { preferredName: 'Tester', language: 'pl' }
        })
      });
      assert.strictEqual(stdRes.status, 200);
      const stdJson = await stdRes.json();
      assert.strictEqual(stdJson.success, true);
      assert.strictEqual(stdJson.agentMode, 'STANDARD_MAYA');
      assert.strictEqual(stdJson.agentId, NEW_STANDARD_AGENT_ID);
      assert.strictEqual(stdJson.conversationToken, 'mock-webrtc-token-ok');
      assert.ok(
        capturedElevenUrls.some((u) =>
          u.includes(`agent_id=${encodeURIComponent(NEW_STANDARD_AGENT_ID)}`)
        ),
        `Żądanie do ElevenLabs musi zawierać nowy Agent ID, otrzymano: ${capturedElevenUrls.join(', ')}`
      );

      // 3. Language Practice Tutor nadal używa swojego nienaruszonego Agent ID
      capturedElevenUrls.length = 0;
      const lpRes = await origFetch(`${srv.baseUrl}/api/tutor/maya/session`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({
          agentMode: 'MAYA_LANGUAGE_PRACTICE',
          userProfile: { preferredName: 'Tester', language: 'pl' }
        })
      });
      assert.strictEqual(lpRes.status, 200);
      const lpJson = await lpRes.json();
      assert.strictEqual(lpJson.agentMode, 'MAYA_LANGUAGE_PRACTICE');
      assert.strictEqual(lpJson.agentId, undefined);
      assert.ok(
        capturedElevenUrls.some((u) =>
          u.includes(`agent_id=${encodeURIComponent(LANGUAGE_PRACTICE_AGENT_ID)}`)
        ),
        'Language Practice Agent ID musiał pozostać nienaruszony'
      );

      // Czysty powrót do STANDARD_MAYA po teście
      await origFetch(`${srv.baseUrl}/api/tutor/maya/mode`, {
        method: 'POST',
        headers: userHeader,
        body: JSON.stringify({ agentMode: 'STANDARD_MAYA' })
      });
    } finally {
      globalThis.fetch = origFetch;
      await srv.close();
    }
  });
});
