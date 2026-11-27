import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import { UserPersonalizationBrain } from '../src/server/personalizationBrain.ts';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';
import { SecurityAuditStore } from '../src/server/cloudPersistencePolicy.ts';

// Isolate dynamic kerykioApiPlugin() DATA_DIR to a temporary directory before importing viteKerykioPlugin.ts
const origCwd = process.cwd();
const isolatedPluginRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage11-security-'));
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

describe('STAGE 11 — Security, Privacy and Data Governance', () => {
  it('11.1 Rejects frontend User ID spoofing via headers or body across unauthenticated and cross-user requests (403 CROSS_USER_ACCESS_DENIED)', async () => {
    const { invoke } = createPluginHarness();

    const regA = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'victim_a11', name: 'Alicja', password: 'Password1234!' }
    });
    const uidA = regA.json.user.id;
    const hdrA = { authorization: `Bearer ${regA.json.token}` };
    const linkA = await invoke({
      method: 'POST',
      url: '/api/auth/activate-uid',
      headers: hdrA,
      body: { preferredName: 'Alicja' }
    });
    const studentIdA = linkA.json.user.uniqueStudentId;
    assert.ok(studentIdA);

    const regB = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'attacker_b11', name: 'Bartek', password: 'Password1234!' }
    });
    const hdrB = { authorization: `Bearer ${regB.json.token}` };

    await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: hdrA,
      body: { content: 'Sekret edukacyjny Alicji z biologii' }
    });

    // 1. Unauthenticated request trying to use X-Kerykio-User-Id header as proof of identity -> 403
    const unauthHeaderSpoof = await invoke({
      method: 'GET',
      url: '/api/memory',
      headers: { 'x-kerykio-user-id': uidA }
    });
    assert.equal(unauthHeaderSpoof.statusCode, 403);
    assert.equal(unauthHeaderSpoof.json.code, 'CROSS_USER_ACCESS_DENIED');

    // 2. Authenticated User B trying to spoof User A via X-Kerykio-User-Id or X-Account-Id header -> 403
    const crossHeaderSpoof = await invoke({
      method: 'GET',
      url: '/api/user/sync?full=1',
      headers: { ...hdrB, 'x-kerykio-user-id': uidA }
    });
    assert.equal(crossHeaderSpoof.statusCode, 403);
    assert.equal(crossHeaderSpoof.json.code, 'CROSS_USER_ACCESS_DENIED');

    const crossStudentIdHeaderSpoof = await invoke({
      method: 'GET',
      url: '/api/account/backup',
      headers: { ...hdrB, 'x-account-id': studentIdA }
    });
    assert.equal(crossStudentIdHeaderSpoof.statusCode, 403);
    assert.equal(crossStudentIdHeaderSpoof.json.code, 'CROSS_USER_ACCESS_DENIED');

    // 3. Authenticated User B trying to overwrite User A's profile/preferences/memories via body.userId or body.accountId -> 403
    for (const [url, payload] of [
      ['/api/profile', { userId: uidA, preferredName: 'Zhakowana' }],
      ['/api/preferences', { accountId: uidA, preferences: { responseLength: 'short' } }],
      ['/api/memory', { ownerUserId: uidA, content: 'Wstrzyknięty fakt' }],
      ['/api/activity/events', { userId: studentIdA, event: { type: 'explicit_memory_requested', fact: 'Wstrzyknięte' } }],
      ['/api/user/sync', { accountId: uidA, quizzes: [{ id: 'fake-q' }] }]
    ] as const) {
      const res = await invoke({
        method: 'POST',
        url,
        headers: hdrB,
        body: payload
      });
      assert.equal(res.statusCode, 403, `Expected 403 on ${url} when User B spoofs User A in body`);
      assert.equal(res.json.code, 'CROSS_USER_ACCESS_DENIED');
    }

    // Verify User A's data remained untouched and audit log recorded blocked attempts
    const memA = await invoke({ method: 'GET', url: '/api/memory', headers: hdrA });
    assert.equal(memA.json.memories.length, 1);
    assert.equal(memA.json.memories[0].content, 'Sekret edukacyjny Alicji z biologii');

    const auditStore = new SecurityAuditStore({ authDir: path.join(isolatedPluginRoot, 'backend_data', 'auth') });
    assert.ok(auditStore.listRecent(20).some((e) => e.action === 'cross_user_spoof_blocked' && e.status === 'blocked'));
  });

  it('11.2 Protects avatar, conversation and memory endpoints against unauthorized or cross-user read, rename and delete', async () => {
    const { invoke } = createPluginHarness();

    const regA = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'anna_iso11', name: 'Anna', password: 'Password1234!' }
    });
    const uidA = regA.json.user.id;
    const hdrA = { authorization: `Bearer ${regA.json.token}` };

    const regB = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'cezar_iso11', name: 'Cezar', password: 'Password1234!' }
    });
    const hdrB = { authorization: `Bearer ${regB.json.token}` };

    // User A uploads a 1x1 PNG avatar
    const onePxPngBase64 =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const uploadRes = await invoke({
      method: 'POST',
      url: '/api/user/avatar',
      headers: hdrA,
      body: { dataUrl: onePxPngBase64 }
    });
    assert.equal(uploadRes.statusCode, 200);

    // Unauthenticated guest -> 401; User B -> 403; Transient mode -> 403; Owner User A -> 200 private cache
    assert.equal((await invoke({ method: 'GET', url: `/api/user/avatar/${uidA}` })).statusCode, 401);
    const crossAvatar = await invoke({ method: 'GET', url: `/api/user/avatar/${uidA}`, headers: hdrB });
    assert.equal(crossAvatar.statusCode, 403);
    assert.equal(crossAvatar.json.code, 'CROSS_USER_ACCESS_DENIED');
    assert.equal(
      (await invoke({ method: 'GET', url: `/api/user/avatar/${uidA}`, headers: { ...hdrA, 'x-kerykio-transient': '1' } }))
        .statusCode,
      403
    );
    const ownerAvatar = await invoke({ method: 'GET', url: `/api/user/avatar/${uidA}`, headers: hdrA });
    assert.equal(ownerAvatar.statusCode, 200);
    assert.ok(String(ownerAvatar.headers['cache-control'] || '').includes('private'));

    // User A creates a conversation
    await invoke({
      method: 'POST',
      url: '/api/conversations/upsert',
      headers: hdrA,
      body: {
        conversationId: 'conv-private-a11',
        type: 'chat',
        title: 'Notatki Anny z fizyki',
        userMessage: { id: 'u-1', text: 'Zasada zachowania pędu' },
        assistantMessage: { id: 'a-1', text: 'Całkowity pęd układu izolowanego jest stały.' }
      }
    });

    // User B cannot read context, rename, or delete User A's conversation
    const bCtx = await invoke({
      method: 'GET',
      url: '/api/conversations/conv-private-a11/context?module=chat',
      headers: hdrB
    });
    assert.equal(bCtx.statusCode, 404, 'User B nie może odczytać rozmowy należącej do User A (404)');

    const bRename = await invoke({
      method: 'POST',
      url: '/api/conversations/rename',
      headers: hdrB,
      body: { conversationId: 'conv-private-a11', newTitle: 'Przejęta rozmowa' }
    });
    assert.equal(bRename.statusCode, 404);

    const bDeleteConv = await invoke({
      method: 'DELETE',
      url: '/api/conversations/conv-private-a11',
      headers: hdrB
    });
    assert.equal(bDeleteConv.statusCode, 404);

    // Owner User A can rename and then delete their own conversation (recording a deletion tombstone)
    const aRename = await invoke({
      method: 'POST',
      url: '/api/conversations/rename',
      headers: hdrA,
      body: { conversationId: 'conv-private-a11', newTitle: 'Fizyka: Pęd i zderzenia' }
    });
    assert.equal(aRename.statusCode, 200);
    assert.equal(aRename.json.title, 'Fizyka: Pęd i zderzenia');

    const aDeleteConv = await invoke({
      method: 'DELETE',
      url: '/api/conversations/conv-private-a11',
      headers: hdrA
    });
    assert.equal(aDeleteConv.statusCode, 200);
    assert.equal(aDeleteConv.json.deleted, true);

    const syncA = await invoke({ method: 'GET', url: '/api/user/sync?full=1', headers: hdrA });
    assert.equal(syncA.json.data.conversations.length, 0);
    assert.ok(syncA.json.data.tombstones?.conversations?.some((t: any) => t.id === 'conv-private-a11'));
  });

  it('11.3 Blocks sensitive PII on profile/conversation inputs, strips internal auth fields, and never exposes API keys', async () => {
    const { invoke } = createPluginHarness();

    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'maja_pii11', name: 'Maja', password: 'Password1234!' }
    });
    const hdr = { authorization: `Bearer ${reg.json.token}` };
    const canonicalStudentId = reg.json.user.uniqueStudentId;

    // 1. Sensitive PII in profile fields MUST be rejected with 422
    for (const badProfile of [
      { preferredName: 'Maja 99010112345' }, // PESEL
      { preferredName: 'Maja', interests: ['Moje hasło to Tajne1234!'] }, // Password
      { preferredName: 'Maja', learningGoalDetails: 'Mój klucz sk-proj-1234567890abcdefghijklmnop' }, // API key
      { preferredName: 'Maja', schoolField: 'Kontakt: maja.test@szkola.edu.pl' } // Email PII
    ]) {
      const piiRes = await invoke({
        method: 'POST',
        url: '/api/profile',
        headers: hdr,
        body: { profile: badProfile }
      });
      assert.equal(piiRes.statusCode, 422);
      assert.equal(piiRes.json.code, 'SENSITIVE_PROFILE_DATA_REJECTED');
    }

    // 2. Valid profile strips forbidden internal auth keys and preserves canonical uniqueStudentId
    const validProfileRes = await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdr,
      body: {
        profile: {
          preferredName: 'Maja',
          age: 15,
          ageGroup: 'teen',
          educationLevel: 'secondary_lo',
          interests: ['Astronomia', 'Matematyka'],
          passwordHash: 'injected_hash',
          recoveryKeyHash: 'injected_rk',
          role: 'admin',
          isAdmin: true
        }
      }
    });
    assert.equal(validProfileRes.statusCode, 200);
    assert.equal(validProfileRes.json.profile.preferredName, 'Maja');
    assert.equal(validProfileRes.json.profile.uniqueStudentId, canonicalStudentId);
    assert.equal(validProfileRes.json.profile.passwordHash, undefined);
    assert.equal(validProfileRes.json.profile.recoveryKeyHash, undefined);
    assert.equal(validProfileRes.json.profile.role, undefined);
    assert.equal(validProfileRes.json.profile.isAdmin, undefined);

    // 3. No status/governance endpoint leaks raw API keys
    const prevKey = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'sk-secret-stage11-never-leak-key-999999';
    try {
      for (const url of [
        '/api/health',
        '/api/ai/status',
        '/api/privacy/retention-policy',
        '/api/privacy/data-governance',
        '/api/tutor/maya/capabilities'
      ]) {
        const res = await invoke({ method: 'GET', url, headers: hdr });
        assert.equal(res.statusCode, 200);
        assert.equal(
          res.raw.includes('sk-secret-stage11-never-leak-key-999999'),
          false,
          `Endpoint ${url} must never expose raw OPENAI_API_KEY`
        );
      }
    } finally {
      if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevKey;
    }
  });

  it('11.4 Enforces context minimization & subject-domain filtering before sending memories/mistakes to external AI providers', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-brain-min11-'));
    try {
      const identityStore = new AccountIdentityStore({
        authDir: path.join(tmpRoot, 'auth'),
        usersDir: path.join(tmpRoot, 'users')
      });
      const accountStore = new CanonicalAccountStore({ identityStore });
      const brain = new UserPersonalizationBrain({ accountStore });

      const user = identityStore.activateOrLinkUserId({ preferredName: 'Klara' }).user!;
      accountStore.mutateAccountData(user.id, (acc) => ({
        ...acc,
        profile: {
          preferredName: 'Klara',
          ageGroup: 'teen',
          educationLevel: 'secondary_lo',
          isPersonalized: true,
          onboardingCompleted: true
        },
        mistakes: [
          {
            id: 'mis-math-1',
            subject: 'Matematyka',
            topic: 'Logarytmy',
            mistakeDescription: 'Błąd we wzorze na logarytm iloczynu',
            correction: 'log(a*b) = log(a) + log(b)',
            frequency: 2,
            lastOccurred: '2026-11-19T10:00:00Z',
            resolved: false
          },
          {
            id: 'mis-bio-1',
            subject: 'Biologia',
            topic: 'Fotosynteza',
            mistakeDescription: 'Pomylenie tylakoidów ze stromą w biologii',
            correction: 'Faza jasna w tylakoidach',
            frequency: 3,
            lastOccurred: '2026-11-19T10:00:00Z',
            resolved: false
          }
        ]
      }));

      accountStore.saveUserMemory(user.id, {
        enabled: true,
        memories: [
          {
            id: 'm-style',
            category: 'learning_style',
            content: 'Wolę krótkie wyjaśnienia krok po kroku z jednym przykładem',
            importance: 'high',
            source: 'user_specified',
            createdAt: '2026-11-19T10:00:00Z'
          },
          {
            id: 'm-math',
            category: 'difficulty',
            content: 'Mylę zmianę podstawy logarytmu w matematyce',
            importance: 'high',
            source: 'user_specified',
            createdAt: '2026-11-19T10:00:00Z'
          },
          {
            id: 'm-bio',
            category: 'difficulty',
            content: 'Mam trudność z cyklem Calvina i fotosyntezą w biologii',
            importance: 'high',
            source: 'user_specified',
            createdAt: '2026-11-19T10:00:00Z'
          },
          {
            id: 'm-chem',
            category: 'difficulty',
            content: 'Trudność z bilansowaniem reakcji redoks w chemii',
            importance: 'high',
            source: 'user_specified',
            createdAt: '2026-11-19T10:00:00Z'
          },
          {
            id: 'm-eng',
            category: 'goals',
            content: 'Chcę opanować czasy Present Perfect w języku angielskim',
            importance: 'high',
            source: 'user_specified',
            createdAt: '2026-11-19T10:00:00Z'
          }
        ]
      });

      // 1. Mathematics request -> keeps general learning_style + math memory & math mistake; EXCLUDES bio, chem, english
      const mathCtx = brain.assembleContextForRequest({
        authenticatedUserId: user.id,
        module: 'quiz',
        subject: 'Matematyka',
        topic: 'Logarytmy',
        query: 'Wygeneruj quiz z własności logarytmów'
      });
      const mathMemIds = mathCtx.relevantMemories.map((m) => m.id);
      assert.ok(mathMemIds.includes('m-math'), 'Powinno uwzględnić pamięć z matematyki');
      assert.ok(mathMemIds.includes('m-style'), 'Powinno uwzględnić ogólną preferencję stylu nauki');
      assert.equal(mathMemIds.includes('m-bio'), false, 'Nie wolno wysyłać pamięci z biologii do zapytania z matematyki');
      assert.equal(mathMemIds.includes('m-chem'), false, 'Nie wolno wysyłać pamięci z chemii do zapytania z matematyki');
      assert.equal(mathMemIds.includes('m-eng'), false, 'Nie wolno wysyłać pamięci z angielskiego do zapytania z matematyki');
      assert.equal(mathCtx.relevantMistakes.length, 1);
      assert.equal(mathCtx.relevantMistakes[0].id, 'mis-math-1');

      // System prompt built for external LLM must never contain uniqueStudentId or unrelated Biology/Chemistry facts
      const mathPrompt = PersonalizationEngine.buildSystemPrompt(mathCtx.engineOptions);
      assert.equal(mathPrompt.includes(user.uniqueStudentId || 'KL-UID'), false);
      assert.equal(mathPrompt.includes('fotosyntezą'), false);
      assert.equal(mathPrompt.includes('redoks'), false);

      // 2. English Language Practice request -> keeps English memory + general style; EXCLUDES math, bio, chem
      const langCtx = brain.assembleContextForRequest({
        authenticatedUserId: user.id,
        module: 'language_practice',
        subject: 'English',
        query: 'Let us practice conversation in English'
      });
      const langMemIds = langCtx.relevantMemories.map((m) => m.id);
      assert.ok(langMemIds.includes('m-eng'));
      assert.ok(langMemIds.includes('m-style'));
      assert.equal(langMemIds.includes('m-math'), false);
      assert.equal(langMemIds.includes('m-bio'), false);
      assert.equal(langMemIds.includes('m-chem'), false);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('11.5 Exposes GET /api/privacy/data-governance with younger-user safeguards, user rights catalog & authenticated account inventory', async () => {
    const { invoke } = createPluginHarness();

    const publicGov = await invoke({ method: 'GET', url: '/api/privacy/data-governance' });
    assert.equal(publicGov.statusCode, 200);
    assert.equal(publicGov.json.success, true);
    assert.equal(publicGov.json.governance.identityAndAuthorization.frontendUserIdTrustedAsProof, false);
    assert.equal(publicGov.json.governance.youngerUsersSafeguards.noBehavioralAdvertising, true);
    assert.ok(publicGov.json.governance.userRights.access.length >= 4);
    assert.ok(publicGov.json.governance.userRights.correction.length >= 4);
    assert.ok(publicGov.json.governance.userRights.deletion.length >= 5);
    assert.equal(publicGov.json.accountInventory, undefined);

    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'pawel_gov11', name: 'Paweł', password: 'Password1234!' }
    });
    const hdr = { authorization: `Bearer ${reg.json.token}` };

    await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: hdr,
      body: { content: 'Lubię uczyć się na wykresach' }
    });

    const authGov = await invoke({ method: 'GET', url: '/api/privacy/data-governance', headers: hdr });
    assert.equal(authGov.statusCode, 200);
    assert.equal(authGov.json.accountInventory?.accountId, reg.json.user.id);
    assert.equal(authGov.json.accountInventory?.memoriesCount, 1);
    assert.ok(authGov.json.accountInventory?.activeDeviceSessionsCount >= 1);
  });
});
