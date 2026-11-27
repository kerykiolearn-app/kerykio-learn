import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import {
  isNonPublicIpAddress,
  safeFetchWebpageHtml,
  validateAndResolvePublicUrl
} from '../src/server/ssrfProtection.ts';
import { isAllowedRequestOrigin, isPrivateOrLocalHostname, resolveTrustedClientIp } from '../src/server/securityHardening.ts';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { renderSafeKatexMath } from '../src/utils/safeKatexRenderer.ts';

// Isolate plugin DATA_DIR & .env lookup to a temporary directory before dynamic import
const origCwd = process.cwd();
const isolatedPluginRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-sec-audit-'));
const origEnv = {
  KERYKIO_DATA_DIR: process.env.KERYKIO_DATA_DIR,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  ELEVENLABS_API_KEY: process.env.ELEVENLABS_API_KEY,
  KERYKIO_PRESENTATION_MODE_ENABLED: process.env.KERYKIO_PRESENTATION_MODE_ENABLED,
  KERYKIO_TRUST_PROXY: process.env.KERYKIO_TRUST_PROXY
};

process.env.KERYKIO_DATA_DIR = path.join(isolatedPluginRoot, 'data');
process.env.OPENAI_API_KEY = '';
process.env.GEMINI_API_KEY = '';
process.env.ELEVENLABS_API_KEY = '';
process.chdir(isolatedPluginRoot);

const {
  kerykioApiPlugin,
  AI_RATE_LIMIT_POLICIES,
  resolveRateLimitPolicyForRoute,
  resetApiRateLimitsForTesting
} = await import('../viteKerykioPlugin.ts');

const origFetch = globalThis.fetch;
// Keep cwd in isolatedPluginRoot throughout tests so loadApiConfig() never reads real `.env` keys
globalThis.fetch = (async () => {
  return new Response(JSON.stringify({ ok: false, error: 'MOCK_OFFLINE_IN_TEST' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' }
  });
}) as typeof fetch;

after(() => {
  globalThis.fetch = origFetch;
  process.chdir(origCwd);
  resetApiRateLimitsForTesting();
  if (origEnv.KERYKIO_DATA_DIR === undefined) delete process.env.KERYKIO_DATA_DIR;
  else process.env.KERYKIO_DATA_DIR = origEnv.KERYKIO_DATA_DIR;
  if (origEnv.OPENAI_API_KEY === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = origEnv.OPENAI_API_KEY;
  if (origEnv.GEMINI_API_KEY === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = origEnv.GEMINI_API_KEY;
  if (origEnv.ELEVENLABS_API_KEY === undefined) delete process.env.ELEVENLABS_API_KEY;
  else process.env.ELEVENLABS_API_KEY = origEnv.ELEVENLABS_API_KEY;
  if (origEnv.KERYKIO_PRESENTATION_MODE_ENABLED === undefined) delete process.env.KERYKIO_PRESENTATION_MODE_ENABLED;
  else process.env.KERYKIO_PRESENTATION_MODE_ENABLED = origEnv.KERYKIO_PRESENTATION_MODE_ENABLED;
  if (origEnv.KERYKIO_TRUST_PROXY === undefined) delete process.env.KERYKIO_TRUST_PROXY;
  else process.env.KERYKIO_TRUST_PROXY = origEnv.KERYKIO_TRUST_PROXY;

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
    remoteAddress?: string;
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
      req.socket = { remoteAddress: params.remoteAddress || '127.0.0.1' };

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
          if (hdrs) {
            for (const [k, v] of Object.entries(hdrs)) {
              res.setHeader(k, v);
            }
          }
          res.headersSent = true;
        },
        write(chunk: any) {
          rawOut += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
          return true;
        },
        end(chunk?: any) {
          if (chunk) {
            rawOut += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
          }
          res.writableEnded = true;
          let parsed: any = null;
          try {
            parsed = rawOut ? JSON.parse(rawOut) : null;
          } catch {}
          resolve({ statusCode: res.statusCode, headers: resHeaders, raw: rawOut, json: parsed });
        }
      };

      assert.ok(middlewareFn, 'Middleware must be registered');
      middlewareFn!(req, res, () => {
        resolve({ statusCode: 404, headers: resHeaders, raw: '', json: null });
      });

      queueMicrotask(() => {
        if (rawBody) {
          req.emit('data', Buffer.from(rawBody, 'utf8'));
        }
        req.emit('end');
      });
    });

  return { invoke };
}

describe('Security Remediation Audit — HIGH-01 & MED-05 Rate Limiting & Share Hardening', () => {
  beforeEach(() => {
    resetApiRateLimitsForTesting();
  });

  it('registers rate-limit policies for every AI-generating and share endpoint', () => {
    const requiredRoutes = [
      '/api/chat/stream',
      '/api/chat/generate-image',
      '/api/tutor/maya/session',
      '/api/voice/tts',
      '/api/vision/analyze',
      '/api/chat/research',
      '/api/chat/questioning/generate',
      '/api/chat/questioning/evaluate',
      '/api/tutor/stream',
      '/api/contextual/generate-quiz',
      '/api/contextual/evaluate-open-answer',
      '/api/contextual/explain-question',
      '/api/contextual/generate-flashcards',
      '/api/learning/generate-material',
      '/api/learning/plan',
      '/api/learning/send-plan-email',
      '/api/schools/search',
      '/api/goals/generate',
      '/api/help/refine-query',
      '/api/help/guide',
      '/api/help/deepen-step',
      '/api/help/deepen-card',
      '/api/support/validate-input',
      '/api/support/diagnosis',
      '/api/support/deepen-hypothesis',
      '/api/support/deepen',
      '/api/support/deepen-step',
      '/api/support/reevaluate-causes',
      '/api/support/alternative-step-fix',
      '/api/chat/share',
      '/api/help/share',
      '/api/support/share'
    ];

    for (const route of requiredRoutes) {
      assert.ok(AI_RATE_LIMIT_POLICIES[route], `Missing policy for ${route}`);
      assert.ok(resolveRateLimitPolicyForRoute(route, 'POST'), `POST ${route} must resolve policy`);
    }
    assert.equal(resolveRateLimitPolicyForRoute('/api/chat/stream', 'GET'), null);
  });

  it('enforces 429 RATE_LIMITED for guests, authenticated users, and Judge Accounts without bypass across mode switching', async () => {
    const { invoke } = createPluginHarness();
    const policy = AI_RATE_LIMIT_POLICIES['/api/chat/generate-image'];

    // 1. Guest requests hit actorLimit -> 429 with Retry-After and clean JSON error
    for (let i = 0; i < policy.actorLimit; i += 1) {
      const res = await invoke({
        method: 'POST',
        url: '/api/chat/generate-image',
        remoteAddress: '198.51.100.10',
        headers: { 'X-Guest-Session-Id': 'guest-rate-test-1' },
        body: { prompt: 'atom' }
      });
      assert.notEqual(res.statusCode, 429, `Request ${i + 1} should be within actorLimit`);
    }

    const blockedGuest = await invoke({
      method: 'POST',
      url: '/api/chat/generate-image',
      remoteAddress: '198.51.100.10',
      headers: { 'X-Guest-Session-Id': 'guest-rate-test-1' },
      body: { prompt: 'atom' }
    });
    assert.equal(blockedGuest.statusCode, 429);
    assert.equal(blockedGuest.json?.code, 'RATE_LIMITED');
    assert.ok(Number(blockedGuest.headers['retry-after']) >= 1);
    assert.ok(!/stack|OPENAI|GEMINI|ELEVENLABS/i.test(blockedGuest.raw));

    // 2. Switching to Judge Account on the SAME IP still hits the shared ipLimit ceiling (cannot bypass by creating new accounts/guest IDs)
    const judgeRes = await invoke({
      method: 'POST',
      url: '/api/auth/judge-demo',
      remoteAddress: '198.51.100.10',
      body: { requestId: `rl-judge-${Date.now()}` }
    });
    assert.equal(judgeRes.statusCode, 200);
    const judgeToken = judgeRes.json?.token;
    assert.ok(judgeToken);

    let sawIpRateLimit = false;
    for (let i = 0; i <= policy.ipLimit; i += 1) {
      const res = await invoke({
        method: 'POST',
        url: '/api/chat/generate-image',
        remoteAddress: '198.51.100.10',
        headers: { Authorization: `Bearer ${judgeToken}` },
        body: { prompt: 'atom' }
      });
      if (res.statusCode === 429) {
        sawIpRateLimit = true;
        break;
      }
    }
    assert.equal(sawIpRateLimit, true, 'Switching from guest to Judge Account on same IP must hit shared IP ceiling');

    // 3. Another user on a DIFFERENT IP retains an isolated quota
    const otherIpRes = await invoke({
      method: 'POST',
      url: '/api/chat/generate-image',
      remoteAddress: '203.0.113.77',
      headers: { 'X-Guest-Session-Id': 'guest-other-ip' },
      body: { prompt: 'cell' }
    });
    assert.notEqual(otherIpRes.statusCode, 429, 'Different user on separate IP must have isolated quota');
  });

  it('enforces rate limits across AI endpoints (/api/tutor/maya/session, /api/voice/tts, /api/chat/stream, /api/contextual/generate-quiz)', async () => {
    const { invoke } = createPluginHarness();

    const targets = [
      { url: '/api/tutor/maya/session', body: { agentMode: 'STANDARD_MAYA' } },
      { url: '/api/voice/tts', body: { text: 'Test syntezy' } },
      { url: '/api/chat/stream', body: { message: 'Hej' } },
      { url: '/api/contextual/generate-quiz', body: { topic: 'Fizyka', count: 3 } }
    ];

    for (const [idx, t] of targets.entries()) {
      const policy = AI_RATE_LIMIT_POLICIES[t.url];
      const ip = `198.51.100.${50 + idx}`;
      const guestId = `guest-ep-${idx}`;
      for (let i = 0; i < policy.actorLimit; i += 1) {
        const okRes = await invoke({
          method: 'POST',
          url: t.url,
          remoteAddress: ip,
          headers: { 'X-Guest-Session-Id': guestId },
          body: t.body
        });
        assert.notEqual(okRes.statusCode, 429, `${t.url} call ${i + 1} should not 429`);
      }
      const blocked = await invoke({
        method: 'POST',
        url: t.url,
        remoteAddress: ip,
        headers: { 'X-Guest-Session-Id': guestId },
        body: t.body
      });
      assert.equal(blocked.statusCode, 429, `${t.url} must return 429 after actorLimit`);
    }
  });

  it('recovers normally after the rate-limit window elapses', async () => {
    const tmpStoreDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-rl-window-'));
    try {
      const store = new AccountIdentityStore({
        authDir: path.join(tmpStoreDir, 'auth'),
        usersDir: path.join(tmpStoreDir, 'users')
      });
      assert.equal(store.checkRateLimitDetailed('rl_test:bucket', 2, 60).allowed, true);
      assert.equal(store.checkRateLimitDetailed('rl_test:bucket', 2, 60).allowed, true);
      const blocked = store.checkRateLimitDetailed('rl_test:bucket', 2, 60);
      assert.equal(blocked.allowed, false);
      assert.ok(blocked.retryAfterSeconds >= 1);

      await new Promise((r) => setTimeout(r, 85));
      const recovered = store.checkRateLimitDetailed('rl_test:bucket', 2, 60);
      assert.equal(recovered.allowed, true);
    } finally {
      fs.rmSync(tmpStoreDir, { recursive: true, force: true });
    }
  });

  it('hardens /api/chat/share against anonymous writes (401), oversized payloads > 512KB (413), and cross-owner overwrites (403)', async () => {
    const { invoke } = createPluginHarness();

    const anonRes = await invoke({
      method: 'POST',
      url: '/api/chat/share',
      body: { title: 'Anon', messages: [{ sender: 'user', text: 'Hi' }] }
    });
    assert.equal(anonRes.statusCode, 401);

    const largeText = 'A'.repeat(600 * 1024);
    const largeRes = await invoke({
      method: 'POST',
      url: '/api/chat/share',
      headers: { 'X-Guest-Session-Id': 'share-size-tester' },
      body: { title: 'Big', messages: [{ sender: 'user', text: largeText }] }
    });
    assert.equal(largeRes.statusCode, 413);

    const shareId = `share_owner_check_${Date.now()}`;
    const createRes = await invoke({
      method: 'POST',
      url: '/api/chat/share',
      headers: { 'X-Guest-Session-Id': 'share-owner-1' },
      body: { shareId, title: 'Mine', messages: [{ sender: 'user', text: 'Original' }] }
    });
    assert.equal(createRes.statusCode, 200);

    const overwriteRes = await invoke({
      method: 'POST',
      url: '/api/chat/share',
      headers: { 'X-Guest-Session-Id': 'share-owner-2' },
      body: { shareId, title: 'Hijacked', messages: [{ sender: 'user', text: 'Hijacked' }] }
    });
    assert.equal(overwriteRes.statusCode, 403);
  });
});

describe('Security Remediation Audit — HIGH-02 SSRF Protection', () => {
  it('blocks loopback, private IPv4, private/mapped IPv6, cloud metadata, alternative IP encodings, and invalid protocols', async () => {
    const blockedUrls = [
      'http://localhost:8080/admin',
      'http://sub.localhost/secret',
      'http://printer.local/',
      'http://internal-service.internal/',
      'http://127.0.0.1/',
      'http://127.0.1.1:3000/',
      'http://0.0.0.0/',
      'http://[::1]/',
      'http://[::]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:169.254.169.254]/latest/meta-data/',
      'http://[fe80::1]/',
      'http://[fc00::1]/',
      'http://[fd12:3456:789a::1]/',
      'http://10.0.0.1/',
      'http://172.16.0.1/',
      'http://172.31.255.254/',
      'http://192.168.1.1/',
      'http://100.64.0.1/',
      'http://169.254.169.254/latest/meta-data/',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://2130706433/',
      'http://0x7f000001/',
      'http://0177.0.0.1/',
      'http://127.1/',
      'file:///etc/passwd',
      'ftp://example.com/resource',
      'gopher://127.0.0.1:70/',
      'javascript:alert(1)',
      'https://admin:secret@example.com/'
    ];

    for (const u of blockedUrls) {
      const res = await validateAndResolvePublicUrl(u, {
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }]
      });
      assert.equal(res.ok, false, `URL should be blocked: ${u}`);
    }

    assert.equal(isNonPublicIpAddress('127.0.0.1'), true);
    assert.equal(isNonPublicIpAddress('169.254.169.254'), true);
    assert.equal(isNonPublicIpAddress('::ffff:192.168.0.1'), true);
    assert.equal(isNonPublicIpAddress('93.184.216.34'), false);
  });

  it('blocks DNS resolution to private IPs, redirects to metadata/private IPs, redirect loops, and oversized responses while allowing valid public HTTPS', async () => {
    // 1. DNS resolves to private IP (anti-rebinding)
    const dnsPrivate = await safeFetchWebpageHtml('https://rebind.example.com/', {
      dnsLookup: async () => [
        { address: '93.184.216.34', family: 4 },
        { address: '10.0.0.5', family: 4 }
      ]
    });
    assert.equal(dnsPrivate.success, false);
    assert.equal(dnsPrivate.blocked, true);

    // 2. Redirect to AWS/GCP cloud metadata endpoint
    const redirectBlocked = await safeFetchWebpageHtml('https://public.example.com/start', {
      dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
      transportRequest: async () => ({
        statusCode: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data/' }
      })
    });
    assert.equal(redirectBlocked.success, false);
    assert.equal(redirectBlocked.blocked, true);
    assert.equal(redirectBlocked.code, 'PRIVATE_OR_LOCAL_TARGET');

    // 3. Redirect loop detection
    const loopBlocked = await safeFetchWebpageHtml('https://loop.example.com/a', {
      dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
      transportRequest: async ({ url }) => ({
        statusCode: 302,
        headers: {
          location: url.pathname === '/a' ? 'https://loop.example.com/b' : 'https://loop.example.com/a'
        }
      })
    });
    assert.equal(loopBlocked.success, false);
    assert.equal(loopBlocked.code, 'REDIRECT_LOOP');

    // 4. Oversized response (> 1 MB)
    const hugeBlocked = await safeFetchWebpageHtml('https://huge.example.com/', {
      dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
      maxBytes: 1024,
      transportRequest: async () => ({
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: 'X'.repeat(2048)
      })
    });
    assert.equal(hugeBlocked.success, false);
    assert.equal(hugeBlocked.code, 'RESPONSE_TOO_LARGE');

    // 5. Valid public HTTPS webpage succeeds
    const validRes = await safeFetchWebpageHtml('https://docs.example.com/math', {
      dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
      transportRequest: async () => ({
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: '<html><head><title>Matematyka</title></head><body><h1>Pochodna</h1></body></html>'
      })
    });
    assert.equal(validRes.success, true);
    assert.ok(validRes.html?.includes('Matematyka'));
  });
});

describe('Security Remediation Audit — HIGH-03 KaTeX trust: false', () => {
  it('renders legitimate mathematical notation normally', () => {
    const samples = [
      '\\frac{a^2 + b^2}{c}',
      '\\int_0^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}',
      '\\begin{pmatrix} 1 & 0 \\\\ 0 & 1 \\end{pmatrix}',
      '\\alpha_{i,j} \\cdot \\beta^2 = \\Delta'
    ];
    for (const tex of samples) {
      const rendered = renderSafeKatexMath(tex, true);
      assert.ok(rendered.includes('katex'), `Expected valid KaTeX output for ${tex}`);
      assert.ok(!rendered.includes('katex-error'), `Did not expect error for valid math: ${tex}`);
    }
  });

  it('neutralizes dangerous \\href, \\url, and \\html* KaTeX macros plus malformed LaTeX', () => {
    const attacks = [
      '\\href{javascript:alert(1)}{Kliknij}',
      '\\url{javascript:alert(1)}',
      '\\htmlData{pwn=1}{x}',
      '\\htmlStyle{position:fixed}{x}',
      '\\htmlId{evilId}{x}',
      '\\htmlClass{evilClass}{x}'
    ];
    for (const payload of attacks) {
      const rendered = renderSafeKatexMath(payload, false);
      assert.ok(!/href\s*=\s*["']?javascript:/i.test(rendered), `javascript: link leaked for ${payload}`);
      assert.ok(!/javascript:/i.test(rendered), `javascript: scheme present for ${payload}`);
      assert.ok(
        !/\sdata-pwn=|\sid=["']evilId["']|\sclass=["'][^"']*evilClass|\sstyle=["'][^"']*position:fixed/i.test(rendered),
        `HTML macro attribute injected for ${payload}: ${rendered}`
      );
    }

    const malformed = renderSafeKatexMath('\\frac{1}{', false);
    assert.equal(typeof malformed, 'string');
  });
});

describe('Security Remediation Audit — MED-03 Trusted Proxy & MED-04 Presentation Mode', () => {
  it('only trusts X-Forwarded-For under Render/trusted proxy from a local proxy peer and resists left-side spoofing', () => {
    // 1. Local untrusted dev: ignore spoofed X-Forwarded-For
    const localSpoof = resolveTrustedClientIp(
      {
        socket: { remoteAddress: '198.51.100.5' },
        headers: { 'x-forwarded-for': '203.0.113.99' }
      },
      {} as any
    );
    assert.equal(localSpoof, '198.51.100.5');

    // 2. Render trusted proxy: extract rightmost non-private client IP
    const renderIp = resolveTrustedClientIp(
      {
        socket: { remoteAddress: '::ffff:127.0.0.1' },
        headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.88, 10.0.12.4' }
      },
      { RENDER: 'true' } as any
    );
    assert.equal(renderIp, '203.0.113.88');

    // 3. Malformed X-Forwarded-For falls back safely to socket IP
    const malformedXff = resolveTrustedClientIp(
      {
        socket: { remoteAddress: '127.0.0.1' },
        headers: { 'x-forwarded-for': 'bad-value, <script>' }
      },
      { RENDER: 'true' } as any
    );
    assert.equal(malformedXff, '127.0.0.1');
  });

  it('rejects Presentation Mode status and session activation when KERYKIO_PRESENTATION_MODE_ENABLED=false', async () => {
    process.env.KERYKIO_PRESENTATION_MODE_ENABLED = 'false';
    const { invoke } = createPluginHarness();

    const judgeRes = await invoke({
      method: 'POST',
      url: '/api/auth/judge-demo',
      remoteAddress: '203.0.113.200',
      body: { requestId: `pres-check-${Date.now()}` }
    });
    const token = judgeRes.json?.token;

    const statusRes = await invoke({
      method: 'GET',
      url: '/api/presentation/status',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(statusRes.statusCode, 200);
    assert.equal(statusRes.json?.enabled, false);
    assert.equal(statusRes.json?.permitted, false);

    const sessionRes = await invoke({
      method: 'POST',
      url: '/api/presentation/session',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(sessionRes.statusCode, 403);
    assert.equal(sessionRes.json?.code, 'PRESENTATION_MODE_DISABLED');
  });

  it('allows bracketed IPv6 loopback and local dev/preview origins while blocking external untrusted origins', () => {
    assert.equal(isPrivateOrLocalHostname('[::1]'), true);
    assert.equal(isPrivateOrLocalHostname('::1'), true);
    assert.equal(isAllowedRequestOrigin('http://[::1]:4174', '[::1]:4174'), true);
    assert.equal(isAllowedRequestOrigin('https://[::1]:5173', 'localhost:5173'), true);
    assert.equal(isAllowedRequestOrigin('https://localhost:5173', 'localhost:5173'), true);
    assert.equal(isAllowedRequestOrigin('http://localhost:4174', 'localhost:4174'), true);
    assert.equal(isAllowedRequestOrigin('https://evil.example.com', 'localhost:4174'), false);
    assert.equal(isAllowedRequestOrigin('null', 'localhost:4174'), false);
  });
});
