import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';

// Isolate DATA_DIR to a temporary directory before importing viteKerykioPlugin.ts
const origCwd = process.cwd();
const isolatedPluginRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-tutor-stage2-'));
// Copy .env so real ElevenLabs key/agent config is available for the live handshake test
try {
  const realEnvPath = path.join(origCwd, '.env');
  if (fs.existsSync(realEnvPath)) {
    fs.copyFileSync(realEnvPath, path.join(isolatedPluginRoot, '.env'));
  }
} catch {}
process.chdir(isolatedPluginRoot);
const { kerykioApiPlugin } = await import('../viteKerykioPlugin.ts');
process.chdir(origCwd);

after(() => {
  try {
    fs.rmSync(isolatedPluginRoot, { recursive: true, force: true });
  } catch {}
});

function createPluginHarness() {
  const plugin = kerykioApiPlugin() as any;
  let middlewareFn: ((req: any, res: any, next: () => void) => void) | null = null;
  plugin.configureServer({
    middlewares: {
      use(fn: any) {
        middlewareFn = fn;
      }
    }
  });

  const invoke = (params: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: any;
  }) =>
    new Promise<{ statusCode: number; headers: Record<string, any>; raw: string; json: any }>((resolve) => {
      const normalizedHeaders: Record<string, any> = { host: 'localhost:5173' };
      for (const [k, v] of Object.entries(params.headers || {})) {
        normalizedHeaders[k.toLowerCase()] = v;
      }
      const req: any = new EventEmitter();
      req.method = params.method;
      req.url = params.url;
      req.headers = normalizedHeaders;
      req.socket = { remoteAddress: '127.0.0.1' };

      const rawBody =
        params.body === undefined
          ? ''
          : typeof params.body === 'string'
          ? params.body
          : JSON.stringify(params.body);

      const resHeaders: Record<string, any> = {};
      let rawOut = '';

      const res: any = {
        statusCode: 200,
        headersSent: false,
        writableEnded: false,
        setHeader(k: string, v: any) {
          resHeaders[String(k).toLowerCase()] = v;
        },
        getHeader(k: string) {
          return resHeaders[String(k).toLowerCase()];
        },
        writeHead(code: number, hdrs?: Record<string, any>) {
          res.statusCode = code;
          res.headersSent = true;
          if (hdrs) {
            for (const [k, v] of Object.entries(hdrs)) {
              resHeaders[String(k).toLowerCase()] = v;
            }
          }
        },
        write(chunk: any) {
          rawOut += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
          return true;
        },
        end(chunk?: any) {
          if (res.writableEnded) return;
          if (chunk !== undefined) {
            rawOut += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
          }
          res.writableEnded = true;
          let parsed: any = null;
          try {
            parsed = rawOut ? JSON.parse(rawOut) : null;
          } catch {}
          resolve({ statusCode: res.statusCode, headers: resHeaders, raw: rawOut, json: parsed });
        }
      };

      middlewareFn!(req, res, () => {
        resolve({ statusCode: 404, headers: resHeaders, raw: '', json: null });
      });

      setImmediate(() => {
        if (rawBody) {
          req.emit('data', Buffer.from(rawBody, 'utf8'));
        }
        req.emit('end');
      });
    });

  return { invoke };
}

describe('Stage 2 — Repair ElevenLabs Engine Selection & Session Handshake Verification', () => {
  const { invoke } = createPluginHarness();

  it('1–4. Selects ElevenLabs Conversational AI via POST /api/tutor/engine, persists selection per user, and returns agent_2301m7qfdp09ez4akgydte8pkgvf without Server error: Unknown error', async () => {
    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      headers: { 'x-kerykio-device-id': 'stage2-dev-1' },
      body: { username: 'stage2_eleven_user', name: 'Marek', password: 'Password1234!' }
    });
    assert.equal(reg.statusCode, 200);
    const hdr = {
      authorization: `Bearer ${reg.json.token}`,
      'x-kerykio-device-id': 'stage2-dev-1',
      'content-type': 'application/json'
    };

    await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdr,
      body: {
        preferredName: 'Marek',
        educationLevel: 'Liceum',
        subjects: ['Matematyka', 'Fizyka'],
        isPersonalized: true,
        onboardingCompleted: true,
        tutorSettings: {
          tutorName: 'Maya',
          conversationEngine: 'kerykio'
        }
      }
    });

    // Select ElevenLabs Conversational AI
    const selectRes = await invoke({
      method: 'POST',
      url: '/api/tutor/engine',
      headers: hdr,
      body: {
        conversationEngine: 'elevenlabs',
        agentMode: 'STANDARD_MAYA'
      }
    });
    assert.equal(selectRes.statusCode, 200);
    assert.equal(selectRes.json.success, true);
    assert.equal(selectRes.json.conversationEngine, 'elevenlabs');
    assert.equal(selectRes.json.agentId, 'agent_2301m7qfdp09ez4akgydte8pkgvf');

    // Refresh / fetch profile to verify persistence
    const profRes = await invoke({
      method: 'GET',
      url: '/api/profile',
      headers: hdr
    });
    assert.equal(profRes.statusCode, 200);
    assert.equal(profRes.json.profile.tutorSettings.conversationEngine, 'elevenlabs');
  });

  it('5–6. Initializes Standard Maya ElevenLabs session (agent_2301m7qfdp09ez4akgydte8pkgvf), omits disallowed clientOverrides that triggered Server error: Unknown error, and delivers personalization via dynamicVariables + contextualUpdate', async () => {
    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      headers: { 'x-kerykio-device-id': 'stage2-dev-2' },
      body: { username: 'stage2_maya_session', name: 'Karolina', password: 'Password1234!' }
    });
    const hdr = {
      authorization: `Bearer ${reg.json.token}`,
      'x-kerykio-device-id': 'stage2-dev-2',
      'content-type': 'application/json'
    };

    await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdr,
      body: {
        preferredName: 'Karolina',
        educationLevel: 'Liceum',
        subjects: ['Biologia', 'Chemia'],
        isPersonalized: true,
        onboardingCompleted: true,
        responseLength: 'short'
      }
    });

    const sessionRes = await invoke({
      method: 'POST',
      url: '/api/tutor/maya/session',
      headers: hdr,
      body: {
        agentMode: 'STANDARD_MAYA'
      }
    });
    assert.equal(sessionRes.statusCode, 200);
    assert.equal(sessionRes.json.success, true);
    assert.equal(sessionRes.json.agentMode, 'STANDARD_MAYA');
    assert.equal(sessionRes.json.agentId, 'agent_2301m7qfdp09ez4akgydte8pkgvf');
    assert.equal(sessionRes.json.clientOverrides, undefined);
    assert.equal(sessionRes.json.dynamicVariables.user_name, 'Karolina');
    assert.ok(
      typeof sessionRes.json.contextualUpdate === 'string' &&
        sessionRes.json.contextualUpdate.includes('Karolina'),
      `Expected contextualUpdate to include Karolina even without activeTopic: ${sessionRes.json.contextualUpdate}`
    );
    assert.ok(sessionRes.json.conversationToken || sessionRes.json.signedUrl);
  });

  it('7–8. Preserves Maya Language Practice Tutor (agent_6401m6h42zgze17ammyt3fw0g28j) and clean switching back to Standard Kerykio Learn AI Live', async () => {
    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      headers: { 'x-kerykio-device-id': 'stage2-dev-3' },
      body: { username: 'stage2_lp_preserve', name: 'Piotr', password: 'Password1234!' }
    });
    const hdr = {
      authorization: `Bearer ${reg.json.token}`,
      'x-kerykio-device-id': 'stage2-dev-3',
      'content-type': 'application/json'
    };

    // Language Practice session remains separate and intact
    const lpRes = await invoke({
      method: 'POST',
      url: '/api/tutor/maya/session',
      headers: hdr,
      body: {
        agentMode: 'MAYA_LANGUAGE_PRACTICE',
        targetLanguage: 'English'
      }
    });
    assert.equal(lpRes.statusCode, 200);
    assert.equal(lpRes.json.success, true);
    assert.equal(lpRes.json.agentMode, 'MAYA_LANGUAGE_PRACTICE');
    assert.equal(lpRes.json.engineLocked, true);
    assert.equal(lpRes.json.overrides, undefined);

    // Exit Language Practice mode and switch back to Standard Kerykio Learn AI Live
    const exitLpRes = await invoke({
      method: 'POST',
      url: '/api/tutor/maya/mode',
      headers: hdr,
      body: {
        agentMode: 'STANDARD_MAYA'
      }
    });
    assert.equal(exitLpRes.statusCode, 200);
    assert.equal(exitLpRes.json.engineLocked, false);

    const switchBackRes = await invoke({
      method: 'POST',
      url: '/api/tutor/engine',
      headers: hdr,
      body: {
        conversationEngine: 'kerykio',
        agentMode: 'STANDARD_MAYA'
      }
    });
    assert.equal(switchBackRes.statusCode, 200);
    assert.equal(switchBackRes.json.success, true);
    assert.equal(switchBackRes.json.conversationEngine, 'kerykio');
  });

  it('9. Frontend TutorView.tsx, mayaLiveService.ts, and TutorSettingsModal.tsx use clientOverrides and POST /api/tutor/engine validation', () => {
    const tutorViewSrc = fs.readFileSync(
      path.join(origCwd, 'src/components/tutor/TutorView.tsx'),
      'utf8'
    );
    const mayaLiveSrc = fs.readFileSync(
      path.join(origCwd, 'src/services/mayaLiveService.ts'),
      'utf8'
    );
    const modalSrc = fs.readFileSync(
      path.join(origCwd, 'src/components/tutor/TutorSettingsModal.tsx'),
      'utf8'
    );

    assert.ok(
      tutorViewSrc.includes('sessionData.clientOverrides'),
      'Expected TutorView.tsx to use sessionData.clientOverrides instead of disallowed sessionData.overrides'
    );
    assert.ok(
      mayaLiveSrc.includes('sessionData.clientOverrides'),
      'Expected mayaLiveService.ts to use sessionData.clientOverrides instead of disallowed sessionData.overrides'
    );
    assert.ok(
      modalSrc.includes("fetch('/api/tutor/engine'"),
      'Expected TutorSettingsModal.tsx to validate engine selection via POST /api/tutor/engine'
    );
  });
});
