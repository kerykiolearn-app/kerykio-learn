import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { verifyElevenLabsWebhookSignature } from '../src/server/voicePersonalizationManager.ts';

// Isolate dynamic kerykioApiPlugin() DATA_DIR to a temporary directory before importing viteKerykioPlugin.ts
const origCwd = process.cwd();
const isolatedPluginRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage8-voice-'));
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

describe('STAGE 8 — Real-Time Voice Personalization (Standard Maya, Language Practice, Kerykio Live & ElevenLabs)', () => {
  it('8.1 Initializes Standard Maya & Language Practice from central Personalization Brain with enriched dynamicVariables, silent contextualUpdate, preserved Agent/Voice IDs & transient guard', async () => {
    const { invoke } = createPluginHarness();
    const prevKey = process.env.ELEVENLABS_API_KEY;
    const prevSecret = process.env.ELEVENLABS_WEBHOOK_SECRET;
    if (!process.env.ELEVENLABS_API_KEY) {
      process.env.ELEVENLABS_API_KEY = 'xi-stage8-mock-key';
    }
    delete process.env.ELEVENLABS_WEBHOOK_SECRET;

    const origFetch = globalThis.fetch;
    const elevenCalls: string[] = [];
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.startsWith('https://api.elevenlabs.io/')) {
        elevenCalls.push(url);
        return new Response(JSON.stringify({ token: 'stage8-webrtc-mock-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    try {
      const regA = await invoke({
        method: 'POST',
        url: '/api/auth/register',
        body: { username: 'marta_voice8', name: 'Marta', password: 'Password1234!' }
      });
      assert.equal(regA.statusCode, 200);
      const hdrA = { authorization: `Bearer ${regA.json.token}` };
      const uidA = regA.json.user.id;

      const regB = await invoke({
        method: 'POST',
        url: '/api/auth/register',
        body: { username: 'piotr_voice8', name: 'Piotr', password: 'Password1234!' }
      });
      const hdrB = { authorization: `Bearer ${regB.json.token}` };

      // Populate User B secret memory to guarantee strict zero leakage
      await invoke({
        method: 'POST',
        url: '/api/memory',
        headers: hdrB,
        body: { content: 'SEKRET_PIOTRA_GEOGRAFIA', category: 'goals' }
      });

      // Populate User A profile, preferences, memory, subject/language proficiency & previous conversation
      const identityStore = new AccountIdentityStore({
        authDir: path.join(isolatedPluginRoot, 'backend_data', 'auth'),
        usersDir: path.join(isolatedPluginRoot, 'backend_data', 'users')
      });
      const accountStore = new CanonicalAccountStore({ identityStore });
      accountStore.mutateAccountData(
        uidA,
        (acc) => ({
          ...acc,
          profile: {
            ...(acc.profile || {}),
            preferredName: 'Marta',
            educationLevel: 'secondary_lo',
            responseLength: 'concise',
            responseLengthMode: 'manual',
            language: 'pl',
            isPersonalized: true,
            onboardingCompleted: true
          },
          learningPreferences: {
            responseLength: 'concise',
            responseLengthMode: 'manual',
            explanationMethod: 'examples'
          },
          subjectProficiency: {
            Matematyka: {
              subject: 'Matematyka',
              estimatedLevel: 'developing',
              confidence: 'estimated',
              areasRequiringPractice: ['Funkcja kwadratowa']
            }
          },
          languageProficiency: {
            English: {
              language: 'English',
              cefrLevel: 'B1',
              confidence: 'estimated',
              sessionsCompleted: 2,
              recentFluencyScores: [72, 76],
              vocabularyIntroduced: ['itinerary', 'boarding pass'],
              recurringMistakes: ['Present Perfect vs Past Simple'],
              correctionStyle: 'gentle_hint'
            }
          },
          goals: [
            {
              id: 'g-marta-1',
              title: 'Matura z matematyki i B2 English',
              category: 'Egzaminy',
              progressPercent: 40,
              completed: false
            }
          ]
        }),
        { touchedCollections: ['profile', 'learningPreferences', 'goals'] }
      );
      await invoke({
        method: 'POST',
        url: '/api/memory',
        headers: hdrA,
        body: { content: 'Wolę krótkie wyjaśnienia na przykładach z matematyki', category: 'learning_style' }
      });
      accountStore.upsertConversationExchange(uidA, {
        conversationId: 'std-reconnect-1',
        type: 'tutor',
        detectedSubject: 'Matematyka',
        detectedTopic: 'Równania kwadratowe',
        userMessage: { id: 'r-u1', text: 'Kiedy delta jest równa zero?' },
        assistantMessage: { id: 'r-a1', text: 'Gdy delta = 0, równanie ma dokładnie jedno rozwiązanie x0 = -b / 2a.' }
      });

      // 1. Standard Maya with reconnect continuity
      const stdRes = await invoke({
        method: 'POST',
        url: '/api/tutor/maya/session',
        headers: hdrA,
        body: {
          agentMode: 'STANDARD_MAYA',
          conversationId: 'std-reconnect-1',
          activeSubject: 'Matematyka',
          activeTopic: 'Równania kwadratowe',
          isReconnect: true
        }
      });
      assert.equal(stdRes.statusCode, 200);
      assert.equal(stdRes.json.agentId, 'agent_2301m7qfdp09ez4akgydte8pkgvf');
      assert.equal(stdRes.json.overrides.tts.voiceId, 'iCzRDxXsrROcDYzWimM9');
      assert.equal(stdRes.json.dynamicVariables.user_name, 'Marta');
      assert.equal(stdRes.json.dynamicVariables.response_length, 'short');
      assert.ok(String(stdRes.json.dynamicVariables.relevant_memories).includes('przykładach'));
      assert.ok(String(stdRes.json.dynamicVariables.learning_progress).includes('Matematyka'));
      assert.ok(String(stdRes.json.dynamicVariables.conversation_continuity).includes('delta'));
      assert.equal(String(stdRes.json.dynamicVariables.relevant_memories).includes('SEKRET_PIOTRA'), false);
      assert.equal(stdRes.json.personalizationSource, 'canonical_account');
      assert.ok(stdRes.json.contextualUpdate);
      assert.ok(stdRes.json.sessionContextDigest);
      assert.equal(stdRes.json.elevenlabsCapabilities.authoritativeBackend, 'kerykio_learn_backend');
      assert.equal(stdRes.json.elevenlabsCapabilities.midSessionContextUpdates.method, 'sendContextualUpdate');
      assert.equal(stdRes.json.elevenlabsCapabilities.webhooks.configured, false);
      assert.ok(elevenCalls.some((u) => u.includes('agent_2301m7qfdp09ez4akgydte8pkgvf')));

      // 2. Maya Language Practice preserves native greeting/overrides/dynamicVariables while supplying verified contextualUpdate
      const lpRes = await invoke({
        method: 'POST',
        url: '/api/tutor/maya/session',
        headers: hdrA,
        body: {
          agentMode: 'MAYA_LANGUAGE_PRACTICE',
          conversationId: 'lp-sess-1',
          targetLanguage: 'English'
        }
      });
      assert.equal(lpRes.statusCode, 200);
      assert.equal(lpRes.json.agentMode, 'MAYA_LANGUAGE_PRACTICE');
      assert.equal(lpRes.json.overrides, undefined);
      assert.equal(lpRes.json.greetingText, undefined);
      assert.deepEqual(lpRes.json.dynamicVariables, { user_name: 'Marta' });
      assert.ok(String(lpRes.json.contextualUpdate || '').includes('B1'));
      assert.ok(String(lpRes.json.contextualUpdate || '').includes('boarding pass'));
      assert.ok(elevenCalls.some((u) => u.includes('agent_6401m6h42zgze17ammyt3fw0g28j')));

      // 3. Transient mode sends neutral payload & zero contextualUpdate
      const trRes = await invoke({
        method: 'POST',
        url: '/api/tutor/maya/session',
        headers: { ...hdrA, 'x-kerykio-transient': '1' },
        body: {
          agentMode: 'STANDARD_MAYA',
          conversationId: 'std-reconnect-1',
          transient: true
        }
      });
      assert.equal(trRes.statusCode, 200);
      assert.equal(trRes.json.dynamicVariables.user_name, 'Uczeń');
      assert.equal(trRes.json.dynamicVariables.relevant_memories, '');
      assert.equal(trRes.json.contextualUpdate, undefined);
      assert.equal(trRes.json.personalizationSource, 'non_personalized');

      // Release Language Practice lock cleanly via mode switch
      await invoke({
        method: 'POST',
        url: '/api/tutor/maya/mode',
        headers: hdrA,
        body: { agentMode: 'STANDARD_MAYA' }
      });

      const capRes = await invoke({ method: 'GET', url: '/api/tutor/maya/capabilities' });
      assert.equal(capRes.statusCode, 200);
      assert.equal(capRes.json.capabilities.audioStorageOnBackend, false);
    } finally {
      globalThis.fetch = origFetch;
      if (prevKey === undefined) delete process.env.ELEVENLABS_API_KEY;
      else process.env.ELEVENLABS_API_KEY = prevKey;
      if (prevSecret === undefined) delete process.env.ELEVENLABS_WEBHOOK_SECRET;
      else process.env.ELEVENLABS_WEBHOOK_SECRET = prevSecret;
    }
  });

  it('8.2 Finalizes voice sessions on backend: saves transcript, updates AdaptiveLearningEngine idempotently & extracts memories with PII guard', async () => {
    const { invoke } = createPluginHarness();
    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'oliwia_finalize8', name: 'Oliwia', password: 'Password1234!' }
    });
    assert.equal(reg.statusCode, 200);
    const hdr = { authorization: `Bearer ${reg.json.token}` };

    const finalizePayload = {
      conversationId: 'el-conv-stage8-1',
      elevenlabsConversationId: 'el-conv-stage8-1',
      title: 'Angielski — Rozmowa na lotnisku',
      agentMode: 'MAYA_LANGUAGE_PRACTICE',
      conversationEngine: 'elevenlabs',
      detectedSubject: 'English',
      detectedTopic: 'Airport Check-in',
      targetLanguage: 'English',
      durationSeconds: 185,
      isCompleted: true,
      messages: [
        {
          id: 'v1',
          sender: 'assistant',
          text: 'Hello Oliwia! Ready to practice English?',
          timestamp: '2026-11-19T14:00:00.000Z'
        },
        {
          id: 'v2',
          sender: 'user',
          text: 'I am preparing for an English examination.',
          timestamp: '2026-11-19T14:00:10.000Z'
        },
        {
          id: 'v3',
          sender: 'user',
          text: 'Chyba wolę ćwiczyć dialogi niż gramatykę.',
          timestamp: '2026-11-19T14:00:25.000Z'
        },
        {
          id: 'v4',
          sender: 'user',
          text: 'Dzisiaj jestem zmęczony, daj krótką odpowiedź tylko w tym zadaniu.',
          timestamp: '2026-11-19T14:00:40.000Z'
        },
        {
          id: 'v5',
          sender: 'user',
          text: 'Mój PESEL to 92051212345.',
          timestamp: '2026-11-19T14:00:55.000Z'
        },
        {
          id: 'v6',
          sender: 'assistant',
          text: 'Got it, now I understand everything much better! Great job!',
          timestamp: '2026-11-19T14:01:05.000Z'
        }
      ]
    };

    const fin1 = await invoke({
      method: 'POST',
      url: '/api/tutor/maya/session/finalize',
      headers: hdr,
      body: finalizePayload
    });
    assert.equal(fin1.statusCode, 200);
    assert.equal(fin1.json.savedMessageCount, 6);
    assert.equal(fin1.json.learningEventRecorded, true);
    assert.ok(fin1.json.savedMemoriesCount >= 1);
    assert.equal(fin1.json.stagedCandidatesCount, 1);

    // Repeat identical finalize call -> learning event must deduplicate, no duplicate messages!
    const fin2 = await invoke({
      method: 'POST',
      url: '/api/tutor/maya/session/finalize',
      headers: hdr,
      body: finalizePayload
    });
    assert.equal(fin2.statusCode, 200);
    assert.equal(fin2.json.savedMessageCount, 6);

    const profRes = await invoke({ method: 'GET', url: '/api/learning/proficiency', headers: hdr });
    assert.equal(profRes.statusCode, 200);
    assert.equal(profRes.json.languageProficiency.English.sessionsCompleted, 1);

    const memRes = await invoke({ method: 'GET', url: '/api/memory', headers: hdr });
    assert.ok(memRes.json.memories.some((m: any) => String(m.content).includes('English examination')));
    assert.ok(!memRes.json.memories.some((m: any) => String(m.content).includes('92051212345')));
    assert.ok(!memRes.json.memories.some((m: any) => String(m.content).includes('zmęczony')));
    assert.equal(memRes.json.pendingCandidates.length, 1);

    // Transient finalize must return 403
    const trFin = await invoke({
      method: 'POST',
      url: '/api/tutor/maya/session/finalize',
      headers: { ...hdr, 'x-kerykio-transient': '1' },
      body: finalizePayload
    });
    assert.equal(trFin.statusCode, 403);
  });

  it('8.3 Verifies optional ElevenLabs HMAC webhook signature and merges missing transcript entries safely', async () => {
    const { invoke } = createPluginHarness();
    const prevSecret = process.env.ELEVENLABS_WEBHOOK_SECRET;

    try {
      delete process.env.ELEVENLABS_WEBHOOK_SECRET;
      const unconfigured = await invoke({
        method: 'POST',
        url: '/api/tutor/maya/webhook',
        body: { data: { conversation_id: 'c1', transcript: [] } }
      });
      assert.equal(unconfigured.statusCode, 503);

      const testSecret = 'stage8-test-webhook-secret';
      process.env.ELEVENLABS_WEBHOOK_SECRET = testSecret;

      const reg = await invoke({
        method: 'POST',
        url: '/api/auth/register',
        body: { username: 'bartek_wh8', name: 'Bartek', password: 'Password1234!' }
      });
      const hdr = { authorization: `Bearer ${reg.json.token}` };

      await invoke({
        method: 'POST',
        url: '/api/tutor/maya/session/finalize',
        headers: hdr,
        body: {
          conversationId: 'el-wh-99',
          elevenlabsConversationId: 'el-wh-99',
          agentMode: 'STANDARD_MAYA',
          conversationEngine: 'elevenlabs',
          messages: [
            { id: 'w-u1', sender: 'user', text: 'Wyjaśnij prawo Ohma', timestamp: '2026-11-19T15:00:00.000Z' }
          ]
        }
      });

      const payloadObj = {
        type: 'post_call_transcription',
        data: {
          conversation_id: 'el-wh-99',
          transcript: [
            { role: 'user', message: 'Wyjaśnij prawo Ohma' },
            { role: 'agent', message: 'Natężenie prądu jest wprost proporcjonalne do napięcia.' }
          ]
        }
      };
      const rawBody = JSON.stringify(payloadObj);

      // Invalid signature rejected 401
      const badSig = await invoke({
        method: 'POST',
        url: '/api/tutor/maya/webhook',
        headers: { 'elevenlabs-signature': `t=${Math.floor(Date.now() / 1000)},v0=0000` },
        body: rawBody
      });
      assert.equal(badSig.statusCode, 401);

      // Valid HMAC signature merges missing agent message
      const ts = Math.floor(Date.now() / 1000).toString();
      const hexSig = crypto.createHmac('sha256', testSecret).update(`${ts}.${rawBody}`).digest('hex');
      assert.equal(verifyElevenLabsWebhookSignature(rawBody, `t=${ts},v0=${hexSig}`, testSecret), true);

      const goodSig = await invoke({
        method: 'POST',
        url: '/api/tutor/maya/webhook',
        headers: { 'elevenlabs-signature': `t=${ts},v0=${hexSig}` },
        body: rawBody
      });
      assert.equal(goodSig.statusCode, 200);
      assert.equal(goodSig.json.matchedAccount, true);
      assert.equal(goodSig.json.syncedMessageCount, 2);
    } finally {
      if (prevSecret === undefined) delete process.env.ELEVENLABS_WEBHOOK_SECRET;
      else process.env.ELEVENLABS_WEBHOOK_SECRET = prevSecret;
    }
  });

  it('8.4 Frontend TutorView, mayaLiveService & aiService wire credentials, transient isolation, deduplicated sendContextualUpdate & finalizeVoiceSession', () => {
    const tutorViewSrc = fs.readFileSync(path.join(origCwd, 'src/components/tutor/TutorView.tsx'), 'utf8');
    const mayaLiveSrc = fs.readFileSync(path.join(origCwd, 'src/services/mayaLiveService.ts'), 'utf8');
    const aiSvcSrc = fs.readFileSync(path.join(origCwd, 'src/services/aiService.ts'), 'utf8');

    assert.ok(aiSvcSrc.includes('/api/tutor/maya/session/finalize'));
    assert.ok(tutorViewSrc.includes('sendContextualUpdate'));
    assert.ok(tutorViewSrc.includes('lastSentContextDigestRef'));
    assert.ok(tutorViewSrc.includes('finalizeVoiceSession'));
    assert.ok(mayaLiveSrc.includes('sendContextualUpdate'));
    assert.ok(mayaLiveSrc.includes('finalizeTranscriptToBackend'));
    assert.ok(mayaLiveSrc.includes("credentials: 'include'"));
  });
});
