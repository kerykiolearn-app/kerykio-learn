import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import {
  CanonicalAccountStore,
  CONVERSATION_PERSISTENCE_POLICY
} from '../src/server/canonicalAccountStore.ts';
import {
  deduplicateAndMergeMessages,
  mergeConversations,
  mergeTutorSession
} from '../src/utils/accountSyncMerge.ts';

// Isolate dynamic kerykioApiPlugin() DATA_DIR to a temporary directory before importing viteKerykioPlugin.ts
const origCwd = process.cwd();
const isolatedPluginRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage6-http-'));
process.chdir(isolatedPluginRoot);
const { kerykioApiPlugin } = await import('../viteKerykioPlugin.ts');
process.chdir(origCwd);

after(() => {
  try {
    fs.rmSync(isolatedPluginRoot, { recursive: true, force: true });
  } catch {}
});

function createTempStoreEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage6-store-'));
  const authDir = path.join(root, 'auth');
  const usersDir = path.join(root, 'users');
  const identityStore = new AccountIdentityStore({ authDir, usersDir });
  const accountStore = new CanonicalAccountStore({ identityStore });
  return { root, identityStore, accountStore };
}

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
    abortAfterChunks?: number;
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
      req.destroy = () => {
        req.emit('close');
      };

      const rawBody =
        params.body === undefined
          ? ''
          : typeof params.body === 'string'
          ? params.body
          : JSON.stringify(params.body);

      const resHeaders: Record<string, any> = {};
      let rawOut = '';
      let chunkCount = 0;
      let abortedEarly = false;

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
          const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
          rawOut += text;
          chunkCount++;
          if (
            typeof params.abortAfterChunks === 'number' &&
            chunkCount >= params.abortAfterChunks &&
            !abortedEarly
          ) {
            abortedEarly = true;
            setImmediate(() => {
              req.emit('close');
            });
          }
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

describe('STAGE 6 — Automatic Conversation Saving, Deduplication, Interruption Recovery & Retention Policy', () => {
  it('6.1 Canonical store auto-saves Chat, Standard Tutor Maya & Language Practice conversations with User ID isolation, chronology & custom title protection', () => {
    const { root, identityStore, accountStore } = createTempStoreEnv();
    try {
      const userA = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Ania',
        deviceId: 'dev_stage6_a11111111'
      }).user!;
      const userB = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Marek',
        deviceId: 'dev_stage6_b22222222'
      }).user!;

      const t1 = '2026-11-19T10:00:00.000Z';
      const t2 = '2026-11-19T10:00:05.000Z';
      const t3 = '2026-11-19T10:01:00.000Z';
      const t4 = '2026-11-19T10:01:08.000Z';

      // Chat AI conversation
      const chatRes1 = accountStore.upsertConversationExchange(userA.id, {
        conversationId: 'conv-chat-1',
        type: 'chat',
        title: 'Własny tytuł matematyka',
        detectedSubject: 'Matematyka',
        detectedTopic: 'Funkcja kwadratowa',
        userMessage: { id: 'u1', text: 'Wyjaśnij deltę krok po kroku.', timestamp: t1 },
        assistantMessage: { id: 'a1', text: 'Delta to b^2 - 4ac.', timestamp: t2 }
      });
      assert.equal(chatRes1.saved, true);
      assert.equal(chatRes1.messageCount, 2);

      // Next turn with generic title must preserve user custom title
      const chatRes2 = accountStore.upsertConversationExchange(userA.id, {
        conversationId: 'conv-chat-1',
        type: 'chat',
        title: 'Nowa rozmowa',
        userMessage: { id: 'u2', text: 'Podaj przykład dla x^2 - 5x + 6 = 0.', timestamp: t3 },
        assistantMessage: { id: 'a2', text: 'Delta wynosi 25 - 24 = 1.', timestamp: t4 }
      });
      assert.equal(chatRes2.messageCount, 4);

      // Maya Language Practice Tutor conversation
      accountStore.upsertConversationExchange(userA.id, {
        conversationId: 'el-lp-1',
        type: 'tutor',
        agentMode: 'MAYA_LANGUAGE_PRACTICE',
        tutorIdentity: 'Maya Language Practice Tutor',
        conversationEngine: 'elevenlabs',
        elevenlabsConversationId: 'el-lp-1',
        detectedSubject: 'Język angielski',
        detectedTopic: 'At the airport',
        userMessage: { id: 'lp-u1', text: 'I would like to check in.', timestamp: '2026-11-19T10:05:00.000Z' },
        assistantMessage: { id: 'lp-a1', text: 'Sure, may I see your passport?', timestamp: '2026-11-19T10:05:04.000Z' }
      });

      const accAData = accountStore.loadAccountData(userA.id);
      const accBData = accountStore.loadAccountData(userB.id);

      assert.equal(accBData.conversations.length, 0, 'User B must stay isolated from User A conversations');
      assert.equal(accAData.conversations.length, 2);

      const chatConv = accAData.conversations.find((c: any) => c.id === 'conv-chat-1');
      assert.equal(chatConv.title, 'Własny tytuł matematyka');
      assert.deepEqual(
        chatConv.messages.map((m: any) => m.id),
        ['u1', 'a1', 'u2', 'a2']
      );

      const lpConv = accAData.conversations.find((c: any) => c.id === 'el-lp-1');
      assert.equal(lpConv.type, 'tutor');
      assert.equal(lpConv.metadata.agentMode, 'MAYA_LANGUAGE_PRACTICE');
      assert.equal(lpConv.metadata.tutorIdentity, 'Maya Language Practice Tutor');
      assert.equal(lpConv.metadata.conversationEngine, 'elevenlabs');
      assert.equal(lpConv.metadata.elevenlabsConversationId, 'el-lp-1');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('6.2 Message merge deduplicates server auto-save vs client IDs, replaces interrupted prefix with completion, and keeps tutorSession messages without losing turns', () => {
    const baseTime = Date.parse('2026-11-19T11:00:00.000Z');
    const serverMsgs = [
      {
        id: 'srv-c1-u-1',
        sender: 'user',
        text: 'Jak działa fotosynteza?',
        timestamp: new Date(baseTime).toISOString()
      },
      {
        id: 'srv-c1-a-1',
        sender: 'assistant',
        text: 'Fotosynteza zachodzi w chloroplastach z udziałem',
        timestamp: new Date(baseTime + 2000).toISOString(),
        interrupted: true
      },
      {
        id: 'srv-c1-u-2',
        sender: 'user',
        text: 'tak',
        timestamp: new Date(baseTime + 20_000).toISOString()
      }
    ];

    const clientMsgs = [
      {
        id: 'client-u-1',
        sender: 'user',
        text: 'Jak   działa fotosynteza?',
        timestamp: new Date(baseTime + 500).toISOString()
      },
      {
        id: 'client-a-1',
        sender: 'assistant',
        text: 'Fotosynteza zachodzi w chloroplastach z udziałem chlorofilu i światła.',
        timestamp: new Date(baseTime + 3500).toISOString(),
        interrupted: false
      },
      {
        id: 'client-u-2',
        sender: 'user',
        text: 'tak',
        timestamp: new Date(baseTime + 20_500).toISOString()
      },
      {
        id: 'client-u-3',
        sender: 'user',
        text: 'tak',
        // Separate later turn (> 5 minutes later) must NOT be collapsed!
        timestamp: new Date(baseTime + 8 * 60_000).toISOString()
      }
    ];

    const merged = deduplicateAndMergeMessages(serverMsgs, clientMsgs);
    assert.equal(merged.length, 4, 'Expected 1 user Q + 1 completed assistant A + 2 separated "tak" replies');
    assert.equal(
      merged[1].text,
      'Fotosynteza zachodzi w chloroplastach z udziałem chlorofilu i światła.'
    );

    // mergeTutorSession must keep messages even if an older payload omitted explicit message.id
    const mergedSession = mergeTutorSession(
      {
        sessionId: 'tutor-sess-1',
        messages: [
          { speaker: 'user', text: 'Powtórzmy czasy angielskie', timestamp: '2026-11-19T12:00:00.000Z' },
          { id: 't-2', speaker: 'tutor', text: 'Jasne, zacznijmy od Present Simple.', timestamp: '2026-11-19T12:00:05.000Z' }
        ]
      },
      {
        sessionId: 'tutor-sess-1',
        messages: [
          { id: 't-1', speaker: 'user', text: 'Powtórzmy czasy angielskie', timestamp: '2026-11-19T12:00:00.000Z' }
        ]
      }
    );
    assert.ok(mergedSession);
    assert.equal(mergedSession.messages.length, 2);

    // mergeConversations must preserve module metadata and deduplicate tutor-msg turns
    const convMerged = mergeConversations(
      [
        {
          id: 'tutor-sess-1',
          type: 'tutor',
          updatedAt: '2026-11-19T12:01:00.000Z',
          metadata: { agentMode: 'STANDARD_MAYA' },
          messages: [
            { id: 'tutor-msg-0-111', sender: 'user', text: 'Cześć Maya', timestamp: '2026-11-19T12:00:00.000Z' },
            { id: 'tutor-msg-1-111', sender: 'assistant', text: 'Hej! O czym rozmawiamy?', timestamp: '2026-11-19T12:00:02.000Z' }
          ]
        }
      ],
      [
        {
          id: 'tutor-sess-1',
          type: 'tutor',
          updatedAt: '2026-11-19T12:00:30.000Z',
          metadata: { rollingSummary: { summaryText: 'Poprzedni skrót' } },
          messages: [
            { id: 'tutor-msg-0-999', sender: 'user', text: 'Cześć Maya', timestamp: '2026-11-19T12:00:00.000Z' }
          ]
        }
      ]
    );
    assert.equal(convMerged.length, 1);
    assert.equal(convMerged[0].messages.length, 2);
    assert.equal(convMerged[0].metadata.agentMode, 'STANDARD_MAYA');
    assert.equal(convMerged[0].metadata.rollingSummary.summaryText, 'Poprzedni skrót');
  });

  it('6.3 HTTP /api/tutor/stream auto-saves user + streamed/interrupted response, /api/conversations/upsert syncs ElevenLabs across devices, and /api/conversations/persistence-policy states zero audio storage', async () => {
    const { invoke } = createPluginHarness();

    // 1. Register user (device 1)
    const regRes = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: {
        username: 'zosia_stage6',
        name: 'ZosiaStage6',
        password: 'Password1234!',
        educationLevel: 'Liceum'
      }
    });
    assert.equal(regRes.statusCode, 200);
    const authToken = regRes.json?.token;
    assert.ok(authToken, 'Expected bearer auth token on register');
    const authHeaders = {
      authorization: `Bearer ${authToken}`
    };

    // 2. Call /api/tutor/stream (uses local Kerykio Live greeting/fallback when no external key needed, or streams smoothly)
    const tutorStreamRes = await invoke({
      method: 'POST',
      url: '/api/tutor/stream',
      headers: authHeaders,
      body: {
        conversationId: 'tutor-live-auto-1',
        message: 'Cześć Maya',
        agentMode: 'STANDARD_MAYA',
        subject: 'Fizyka',
        activeTopic: 'Ruch prostoliniowy'
      }
    });
    assert.equal(tutorStreamRes.statusCode, 200);
    assert.ok(tutorStreamRes.raw.trim().length > 0, 'Expected streamed tutor output');

    // Verify conversation context was automatically persisted on backend immediately
    const ctxRes = await invoke({
      method: 'GET',
      url: '/api/conversations/tutor-live-auto-1/context?module=tutor',
      headers: authHeaders
    });
    assert.equal(ctxRes.statusCode, 200);
    assert.ok(ctxRes.json.allMessages.length >= 2, 'Expected both user turn and streamed assistant turn auto-saved');
    assert.equal(ctxRes.json.persistencePolicy.audioRecordings.storedOnBackend, false);

    // 3. Interrupted stream (abort mid-stream) must still persist partial streamed response & user prompt
    const interruptedRes = await invoke({
      method: 'POST',
      url: '/api/tutor/stream',
      headers: authHeaders,
      abortAfterChunks: 2,
      body: {
        conversationId: 'tutor-live-interrupted-1',
        message: 'Co to jest fotosynteza?',
        agentMode: 'STANDARD_MAYA'
      }
    });
    assert.equal(interruptedRes.statusCode, 200);

    // Give microtasks/lock a moment to finish persisting the abort outcome
    await new Promise((r) => setTimeout(r, 80));

    const interruptedCtx = await invoke({
      method: 'GET',
      url: '/api/conversations/tutor-live-interrupted-1/context?module=tutor',
      headers: authHeaders
    });
    assert.equal(interruptedCtx.statusCode, 200);
    assert.ok(
      interruptedCtx.json.allMessages.some(
        (m: any) => (m.role === 'user' || m.sender === 'user') && String(m.text).includes('fotosynteza')
      ),
      'User turn must survive aborted stream'
    );
    assert.ok(
      interruptedCtx.json.allMessages.some(
        (m: any) => (m.role === 'assistant' || m.sender === 'assistant') && String(m.text).trim().length > 0
      ),
      'Partial streamed assistant content must survive aborted stream'
    );

    // 4. Upsert long ElevenLabs Language Practice snapshot -> verify rolling summary & multi-device retrieval via /api/user/sync
    const lpMessages = Array.from({ length: 14 }, (_, idx) => ({
      id: `lp-m-${idx}`,
      sender: idx % 2 === 0 ? 'user' : 'assistant',
      text:
        idx % 2 === 0
          ? `Can we practice ordering coffee in English turn ${idx}?`
          : `Of course! Let us practice barista phrases step ${idx}. Remember to say "I would like a latte".`,
      timestamp: new Date(Date.parse('2026-11-19T13:00:00.000Z') + idx * 5000).toISOString()
    }));

    const upsertRes = await invoke({
      method: 'POST',
      url: '/api/conversations/upsert',
      headers: authHeaders,
      body: {
        conversation: {
          id: 'el-lp-sync-1',
          title: 'English Coffee Practice',
          type: 'tutor',
          detectedSubject: 'Język angielski',
          detectedTopic: 'Ordering coffee',
          messages: lpMessages,
          metadata: {
            agentMode: 'MAYA_LANGUAGE_PRACTICE',
            tutorIdentity: 'Maya Language Practice Tutor',
            conversationEngine: 'elevenlabs',
            elevenlabsConversationId: 'el-lp-sync-1'
          }
        }
      }
    });
    assert.equal(upsertRes.statusCode, 200);
    assert.equal(upsertRes.json.messageCount, 14);

    // Device 2 pulls account state
    const syncGetRes = await invoke({
      method: 'GET',
      url: '/api/user/sync?full=1',
      headers: authHeaders
    });
    assert.equal(syncGetRes.statusCode, 200);
    const syncedLp = syncGetRes.json.data.conversations.find((c: any) => c.id === 'el-lp-sync-1');
    assert.ok(syncedLp, 'Second device must receive auto-saved Language Practice conversation');
    assert.equal(syncedLp.messages.length, 14);
    assert.ok(syncedLp.metadata?.rollingSummary?.summaryText, 'Long synced conversation should retain summary');

    // Persistence policy endpoint confirms transcripts/metadata/summaries vs zero audio storage
    const policyRes = await invoke({
      method: 'GET',
      url: '/api/conversations/persistence-policy',
      headers: authHeaders
    });
    assert.equal(policyRes.statusCode, 200);
    assert.equal(policyRes.json.policy.transcripts.storedOnBackend, true);
    assert.equal(policyRes.json.policy.metadata.storedOnBackend, true);
    assert.equal(policyRes.json.policy.summaries.storedOnBackend, true);
    assert.equal(policyRes.json.policy.audioRecordings.storedOnBackend, false);
    assert.equal(policyRes.json.policy.audioRecordings.storedInClientHistory, false);
    assert.equal(CONVERSATION_PERSISTENCE_POLICY.audioRecordings.storedOnBackend, false);
  });

  it('6.4 Transient (non-personalized) requests are blocked from server conversation auto-saving and upsert', async () => {
    const { invoke } = createPluginHarness();

    const regRes = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'tomek_transient6', name: 'TomekTransientStage6', password: 'Password1234!' }
    });
    const authToken = regRes.json?.token;
    assert.ok(authToken);

    const transientUpsert = await invoke({
      method: 'POST',
      url: '/api/conversations/upsert',
      headers: { authorization: `Bearer ${authToken}`, 'x-kerykio-transient': '1' },
      body: {
        conversation: {
          id: 'transient-conv-1',
          type: 'chat',
          messages: [{ id: 'm1', sender: 'user', text: 'Sekret', timestamp: new Date().toISOString() }]
        }
      }
    });
    assert.equal(transientUpsert.statusCode, 403);

    await invoke({
      method: 'POST',
      url: '/api/tutor/stream',
      headers: { authorization: `Bearer ${authToken}`, 'x-kerykio-transient': '1' },
      body: {
        conversationId: 'transient-tutor-1',
        message: 'Cześć Maya',
        transient: true
      }
    });

    const syncAfter = await invoke({
      method: 'GET',
      url: '/api/user/sync?full=1',
      headers: { authorization: `Bearer ${authToken}` }
    });
    assert.equal(syncAfter.json.data.conversations.length, 0, 'Transient streams must never save to canonical account');
  });

  it('6.5 Client TutorView, MayaLiveService, TutorService & App.tsx wire deterministic message IDs, ElevenLabs disconnect/unmount checkpointing & partial interruption preservation', () => {
    const tutorViewSrc = fs.readFileSync(path.join(origCwd, 'src/components/tutor/TutorView.tsx'), 'utf8');
    const tutorServiceSrc = fs.readFileSync(path.join(origCwd, 'src/services/tutorService.ts'), 'utf8');
    const mayaLiveSrc = fs.readFileSync(path.join(origCwd, 'src/services/mayaLiveService.ts'), 'utf8');
    const appSrc = fs.readFileSync(path.join(origCwd, 'src/App.tsx'), 'utf8');

    assert.ok(!tutorViewSrc.includes('tutor-msg-${idx}-${Date.now()}'), 'TutorView should use deterministic message IDs');
    assert.ok(!tutorServiceSrc.includes('tutor-msg-${idx}-${Date.now()}'), 'tutorService archive should use deterministic message IDs');
    assert.ok(tutorViewSrc.includes('upsertConversationSnapshot'), 'TutorView should push completed/disconnected snapshots to backend');
    assert.ok(
      tutorViewSrc.includes('allowSingleUserTurn: true'),
      'TutorView disconnect/error/unmount should persist even single-user-turn interrupted sessions'
    );
    assert.ok(mayaLiveSrc.includes('commitPartialIfPresent'), 'mayaLiveService should preserve partial streamed output on abort/interrupt');
    assert.ok(appSrc.includes('partialPreserved'), 'App.tsx should preserve partial streamed text on connection error');
    assert.ok(appSrc.includes('customDetail?.immediate'), 'App.tsx should support immediate conversation cloud sync flush');
  });
});
