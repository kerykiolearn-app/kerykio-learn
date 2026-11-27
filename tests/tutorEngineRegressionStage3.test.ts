import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';

// Isolate DATA_DIR to a temporary directory before importing viteKerykioPlugin.ts
const origCwd = process.cwd();
const isolatedPluginRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-tutor-stage3-'));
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

describe('Stage 3 — Personalization Regression Tests (9 Mandatory Criteria)', () => {
  const { invoke } = createPluginHarness();

  it('Criteria 1, 2, 3, 4: User ID resolution, User profile personalization, Preferred response length (Short, Detailed, Automatic), and Grammatical gender / preferred name usage', async () => {
    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      headers: { 'x-kerykio-device-id': 'stage3-dev-1' },
      body: { username: 'stage3_alicja', name: 'Alicja', password: 'Password1234!' }
    });
    assert.equal(reg.statusCode, 200);
    const userId = reg.json.user.id;
    const hdr = {
      authorization: `Bearer ${reg.json.token}`,
      'x-kerykio-device-id': 'stage3-dev-1',
      'content-type': 'application/json'
    };

    // Save personalized profile with female grammatical gender and preferredName Alicja
    await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdr,
      body: {
        preferredName: 'Alicja',
        gender: 'female',
        addressForm: 'female',
        educationLevel: 'high_school',
        schoolGrade: 'Klasa 2',
        mainSubject: 'Matematyka',
        subjects: ['Matematyka', 'Fizyka'],
        isPersonalized: true,
        onboardingCompleted: true,
        responseLength: 'short'
      }
    });

    // Criterion 1 & 2 & 4: Context assembly resolves userId, profile, preferredName, and female grammatical gender
    const ctxShort = await invoke({
      method: 'GET',
      url: '/api/personalization/context?module=tutor&subject=Matematyka&query=What%20is%204%20*%204',
      headers: hdr
    });
    assert.equal(ctxShort.statusCode, 200);
    assert.ok(ctxShort.json.context);
    assert.equal(ctxShort.json.context.isPersonalized, true);
    assert.equal(ctxShort.json.context.communicationPreferences.preferredName, 'Alicja');
    assert.equal(ctxShort.json.context.communicationPreferences.addressForm, 'female');
    assert.ok(
      ['short', 'concise'].includes(ctxShort.json.context.educationAndLearningPreferences.responseLength)
    );

    // Criterion 3: Response length modes (Short, Detailed, Automatic) in Tutor stream
    const streamShort = await invoke({
      method: 'POST',
      url: '/api/tutor/stream',
      headers: hdr,
      body: {
        message: 'What is artificial intelligence?'
      }
    });

    await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdr,
      body: {
        preferredName: 'Alicja',
        gender: 'female',
        addressForm: 'female',
        educationLevel: 'high_school',
        schoolGrade: 'Klasa 2',
        mainSubject: 'Matematyka',
        subjects: ['Matematyka', 'Fizyka'],
        isPersonalized: true,
        onboardingCompleted: true,
        responseLength: 'detailed'
      }
    });

    const streamDetailed = await invoke({
      method: 'POST',
      url: '/api/tutor/stream',
      headers: hdr,
      body: {
        message: 'What is artificial intelligence?'
      }
    });

    await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdr,
      body: {
        preferredName: 'Alicja',
        gender: 'female',
        addressForm: 'female',
        educationLevel: 'high_school',
        schoolGrade: 'Klasa 2',
        mainSubject: 'Matematyka',
        subjects: ['Matematyka', 'Fizyka'],
        isPersonalized: true,
        onboardingCompleted: true,
        responseLength: 'auto'
      }
    });

    const streamAuto = await invoke({
      method: 'POST',
      url: '/api/tutor/stream',
      headers: hdr,
      body: {
        message: 'What is 4 × 4?'
      }
    });

    assert.equal(streamShort.statusCode, 200);
    assert.equal(streamDetailed.statusCode, 200);
    assert.equal(streamAuto.statusCode, 200);
    assert.ok(
      streamDetailed.raw.trim().length > streamShort.raw.trim().length,
      `Expected detailed (${streamDetailed.raw.trim().length}) > short (${streamShort.raw.trim().length})`
    );
    assert.ok(streamAuto.raw.includes('Alicja'));
    assert.match(streamAuto.raw, /\b16\b/);
  });

  it('Criteria 5, 6, 7, 8, 9: Conversation history continuity, Long-term memory usage, Quiz & Flashcard performance signals, Non-Personalized Mode isolation, and Cross-user isolation', async () => {
    // Register User 1 (Michał) and User 2 (Weronika)
    const reg1 = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      headers: { 'x-kerykio-device-id': 'stage3-dev-u1' },
      body: { username: 'stage3_michal', name: 'Michał', password: 'Password1234!' }
    });
    const hdr1 = {
      authorization: `Bearer ${reg1.json.token}`,
      'x-kerykio-device-id': 'stage3-dev-u1',
      'content-type': 'application/json'
    };

    const reg2 = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      headers: { 'x-kerykio-device-id': 'stage3-dev-u2' },
      body: { username: 'stage3_weronika', name: 'Weronika', password: 'Password1234!' }
    });
    const hdr2 = {
      authorization: `Bearer ${reg2.json.token}`,
      'x-kerykio-device-id': 'stage3-dev-u2',
      'content-type': 'application/json'
    };

    await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdr1,
      body: {
        preferredName: 'Michał',
        gender: 'male',
        addressForm: 'male',
        educationLevel: 'higher',
        mainSubject: 'Fizyka',
        subjects: ['Fizyka', 'Matematyka'],
        isPersonalized: true,
        onboardingCompleted: true
      }
    });

    await invoke({
      method: 'POST',
      url: '/api/profile',
      headers: hdr2,
      body: {
        preferredName: 'Weronika',
        gender: 'female',
        addressForm: 'female',
        educationLevel: 'high_school',
        mainSubject: 'Historia',
        subjects: ['Historia'],
        isPersonalized: true,
        onboardingCompleted: true
      }
    });

    // Criterion 6: Add long-term memory for User 1
    const memRes = await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: hdr1,
      body: {
        category: 'preference',
        content: 'Uwielbiam analogie z astrofizyki i lotów kosmicznych podczas nauki fizyki.',
        source: 'user_specified',
        importance: 'high'
      }
    });
    assert.equal(memRes.statusCode, 200);

    // Criterion 7: Record quiz and flashcard performance signals for User 1
    const actRes = await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: hdr1,
      body: {
        events: [
          {
            eventId: 's3-quiz-1',
            type: 'quiz_completed',
            quizId: 'q-phys-1',
            title: 'Zasady dynamiki Newtona',
            subject: 'Fizyka',
            topic: 'Dynamika',
            difficulty: 'medium',
            scorePercent: 45,
            correctCount: 9,
            totalQuestions: 20,
            durationSeconds: 180
          },
          {
            eventId: 's3-fc-1',
            type: 'flashcard_mastered',
            deckId: 'd-phys-1',
            cardId: 'c-phys-1',
            subject: 'Fizyka',
            topic: 'Kinematyka'
          }
        ]
      }
    });
    assert.equal(actRes.statusCode, 200);

    // Criterion 5: Conversation history continuity via Tutor stream auto-save
    const convId = 'conv-stage3-continuity-1';
    const turn1 = await invoke({
      method: 'POST',
      url: '/api/tutor/stream',
      headers: hdr1,
      body: {
        conversationId: convId,
        message: 'What is 4 × 4?',
        subject: 'Matematyka'
      }
    });
    assert.equal(turn1.statusCode, 200);
    assert.match(turn1.raw, /\b16\b/);

    const turn2 = await invoke({
      method: 'POST',
      url: '/api/tutor/stream',
      headers: hdr1,
      body: {
        conversationId: convId,
        message: 'Explain why',
        history: [
          { role: 'user', text: 'What is 4 × 4?' },
          { role: 'assistant', text: turn1.raw.trim() }
        ]
      }
    });
    assert.equal(turn2.statusCode, 200);
    assert.match(turn2.raw, /\b16\b/);

    // Verify User 1 context includes memory, quiz/flashcard performance signals, and conversation history
    const ctx1 = await invoke({
      method: 'GET',
      url: `/api/personalization/context?module=tutor&subject=Fizyka&query=astrofizyka%20dynamika&conversationId=${convId}`,
      headers: hdr1
    });
    assert.equal(ctx1.statusCode, 200);
    assert.ok(ctx1.json.context.memoryStatus.selectedRelevantCount >= 1);
    assert.equal(ctx1.json.context.learningPerformance.completedQuizzesCount, 1);

    const profRes1 = await invoke({
      method: 'GET',
      url: '/api/learning/proficiency',
      headers: hdr1
    });
    assert.equal(profRes1.statusCode, 200);
    const physProf = Object.values(profRes1.json.subjectProficiency as Record<string, any>).find(
      (p: any) => p.subject.toLowerCase() === 'fizyka'
    );
    assert.ok(physProf, 'Expected Fizyka subject proficiency signal');

    // Criterion 8: Non-Personalized Mode isolation (X-Kerykio-Transient: 1 blocks canonical writes and omits personal context in Tutor stream)
    const transientWriteAttempt = await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: {
        ...hdr1,
        'x-kerykio-transient': '1'
      },
      body: {
        events: [
          {
            eventId: 'evt-transient-s3',
            type: 'quiz_completed',
            quizId: 'q-transient-s3',
            subject: 'Geografia',
            scorePercent: 10
          }
        ]
      }
    });
    assert.equal(transientWriteAttempt.statusCode, 403);

    const transientTutorStream = await invoke({
      method: 'POST',
      url: '/api/tutor/stream',
      headers: {
        ...hdr1,
        'x-kerykio-transient': '1'
      },
      body: {
        transient: true,
        message: 'What is 4 × 4?'
      }
    });
    assert.equal(transientTutorStream.statusCode, 200);
    assert.match(transientTutorStream.raw, /\b16\b/);
    assert.ok(!transientTutorStream.raw.includes('Michał'), 'Transient non-personalized stream must not leak User 1 preferredName');

    // Criterion 9: Cross-user isolation (User 2 never sees User 1's memories, profile, or quiz signals)
    const ctx2 = await invoke({
      method: 'GET',
      url: '/api/personalization/context?module=tutor&subject=Fizyka&query=astrofizyka',
      headers: hdr2
    });
    assert.equal(ctx2.statusCode, 200);
    assert.equal(ctx2.json.context.communicationPreferences.preferredName, 'Weronika');
    assert.equal(ctx2.json.context.memoryStatus.selectedRelevantCount, 0);
    assert.equal(ctx2.json.context.learningPerformance.completedQuizzesCount, 0);
  });
});
