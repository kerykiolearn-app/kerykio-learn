import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';

// Isolate DATA_DIR to a temporary directory before importing viteKerykioPlugin.ts
const origCwd = process.cwd();
const isolatedPluginRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-tutor-stage1-'));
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

const FORBIDDEN_TOPIC_FALLBACK =
  'Chcę odpowiedzieć precyzyjnie, ale nie mam pewności, którego dokładnie tematu lub pojęcia dotyczy Twoje pytanie';

describe('Stage 1 — Repair Standard Kerykio Learn AI Live Engine Regression Verification', () => {
  const { invoke } = createPluginHarness();

  async function callTutorStream(payload: Record<string, any>): Promise<string> {
    const resp = await invoke({
      method: 'POST',
      url: '/api/tutor/stream',
      headers: {
        'Content-Type': 'application/json',
        'X-Kerykio-Agent-Mode': 'STANDARD_MAYA'
      },
      body: payload
    });
    assert.equal(resp.statusCode, 200);
    return resp.raw.replace(/\s+/g, ' ').trim();
  }

  it('1. Answers "What is 4 × 4?" directly with 16 without saying it cannot identify the topic', async () => {
    const reply = await callTutorStream({
      message: 'What is 4 × 4?'
    });
    assert.ok(!reply.includes(FORBIDDEN_TOPIC_FALLBACK), `Unexpected fallback in reply: ${reply}`);
    assert.match(reply, /\b16\b/);
  });

  it('2. Answers "Explain why 4 × 4 equals 16." with a clear multiplication / repeated-addition explanation', async () => {
    const reply = await callTutorStream({
      message: 'Explain why 4 × 4 equals 16.'
    });
    assert.ok(!reply.includes(FORBIDDEN_TOPIC_FALLBACK), `Unexpected fallback in reply: ${reply}`);
    assert.match(reply, /\b16\b/);
    assert.match(reply.toLowerCase(), /addition|4 \+ 4 \+ 4 \+ 4|groups|rows/);
  });

  it('3. Answers "What is artificial intelligence?" accurately without requiring a pre-classified topic', async () => {
    const reply = await callTutorStream({
      message: 'What is artificial intelligence?'
    });
    assert.ok(!reply.includes(FORBIDDEN_TOPIC_FALLBACK), `Unexpected fallback in reply: ${reply}`);
    assert.match(reply.toLowerCase(), /artificial intelligence|computer science|learning|data/);
  });

  it('4. Answers "What is the capital of France?" accurately with Paris', async () => {
    const reply = await callTutorStream({
      message: 'What is the capital of France?'
    });
    assert.ok(!reply.includes(FORBIDDEN_TOPIC_FALLBACK), `Unexpected fallback in reply: ${reply}`);
    assert.match(reply, /Paris|Paryż/i);
  });

  it('5. Handles follow-up question referring to the previous message in conversation history', async () => {
    const firstTurn = await callTutorStream({
      message: 'What is 4 × 4?'
    });
    assert.match(firstTurn, /\b16\b/);

    const followUp = await callTutorStream({
      message: 'Explain why',
      history: [
        { role: 'user', text: 'What is 4 × 4?' },
        { role: 'assistant', text: firstTurn }
      ]
    });
    assert.ok(!followUp.includes(FORBIDDEN_TOPIC_FALLBACK), `Unexpected fallback in reply: ${followUp}`);
    assert.match(followUp, /\b16\b/);
    assert.match(followUp.toLowerCase(), /4 \+ 4 \+ 4 \+ 4|addition|dodawania/);
  });

  it('6. Answers a question unrelated to the user’s selected school subjects (e.g. biology student asking geography)', async () => {
    const reply = await callTutorStream({
      message: 'What is the capital of France?',
      userProfile: {
        preferredName: 'Kamil',
        educationLevel: 'Liceum',
        subjects: ['Biologia', 'Chemia']
      }
    });
    assert.ok(!reply.includes(FORBIDDEN_TOPIC_FALLBACK), `Unexpected fallback in reply: ${reply}`);
    assert.match(reply, /Paris|Paryż/i);
  });

  it('7. Answers a question when no educational topic or subject is specified in the payload', async () => {
    const reply = await callTutorStream({
      message: 'Ile to 7 * 8?',
      subject: '',
      activeTopic: ''
    });
    assert.ok(!reply.includes(FORBIDDEN_TOPIC_FALLBACK), `Unexpected fallback in reply: ${reply}`);
    assert.match(reply, /\b56\b/);
  });

  it('8. Adapts personalized educational question response using user profile (preferredName, educationLevel, responseLength)', async () => {
    const shortReply = await callTutorStream({
      message: 'What is artificial intelligence?',
      userProfile: {
        preferredName: 'Zosia',
        educationLevel: 'Szkoła podstawowa'
      },
      personalizationPreferences: {
        responseLength: 'short'
      }
    });
    const detailedReply = await callTutorStream({
      message: 'What is artificial intelligence?',
      userProfile: {
        preferredName: 'Zosia',
        educationLevel: 'Szkoła podstawowa'
      },
      personalizationPreferences: {
        responseLength: 'detailed'
      }
    });

    assert.ok(!shortReply.includes(FORBIDDEN_TOPIC_FALLBACK));
    assert.ok(!detailedReply.includes(FORBIDDEN_TOPIC_FALLBACK));
    assert.ok(
      detailedReply.length > shortReply.length,
      `Expected detailedReply (${detailedReply.length}) > shortReply (${shortReply.length})`
    );

    const personalizedMath = await callTutorStream({
      message: 'What is 4 × 4?',
      userProfile: {
        preferredName: 'Zosia',
        educationLevel: 'Szkoła podstawowa'
      }
    });
    assert.ok(personalizedMath.includes('Zosia'), `Expected preferredName Zosia in: ${personalizedMath}`);
    assert.match(personalizedMath, /\b16\b/);
  });
});
