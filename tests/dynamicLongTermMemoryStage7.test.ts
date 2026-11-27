import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import {
  detectMemoryCandidates,
  detectSensitiveMemoryContent,
  parseExplicitMemoryIntent,
  reconcileMemoryUpsert,
  searchMemories
} from '../src/utils/longTermMemoryEngine.ts';
import { containsSensitiveMemoryData } from '../src/server/personalizationBrain.ts';

// Isolate kerykioApiPlugin() DATA_DIR to os.tmpdir() before importing viteKerykioPlugin.ts
const origCwd = process.cwd();
const isolatedPluginRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage7-http-'));
process.chdir(isolatedPluginRoot);
const { kerykioApiPlugin } = await import('../viteKerykioPlugin.ts');
process.chdir(origCwd);

after(() => {
  try {
    fs.rmSync(isolatedPluginRoot, { recursive: true, force: true });
  } catch {}
});

function createTempStoreEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage7-store-'));
  const authDir = path.join(root, 'auth');
  const usersDir = path.join(root, 'users');
  const identityStore = new AccountIdentityStore({ authDir, usersDir });
  const accountStore = new CanonicalAccountStore({ identityStore });
  return { root, authDir, usersDir, identityStore, accountStore };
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

describe('STAGE 7 — Dynamic Long-Term AI Memory (Detection, Quality, Reconciliation, PII Guard & Single-Source CRUD)', () => {
  it('7.1 Recognizes natural-language remember expressions (PL/EN), durable signals, rejects temporary/hypothetical/passing remarks & PII, and stages ambiguous candidates', () => {
    // Natural-language explicit requests (without "remember this")
    const enNatural = parseExplicitMemoryIntent('It would be useful if you remembered that I prefer short explanations.');
    assert.ok(enNatural);
    assert.equal(enNatural.cleanedFact, 'I prefer short explanations');
    assert.equal(enNatural.category, 'communication');

    const plNatural = parseExplicitMemoryIntent('Byłoby przydatne, gdybyś zapamiętał, że wolę krótkie wyjaśnienia.');
    assert.ok(plNatural);
    assert.equal(plNatural.cleanedFact, 'wolę krótkie wyjaśnienia');
    assert.equal(plNatural.category, 'communication');

    // Durable natural-language statements
    const [prefCand] = detectMemoryCandidates('I usually learn better with practical examples.');
    assert.equal(prefCand.disposition, 'auto_save');
    assert.equal(prefCand.category, 'learning_style');

    const [goalCand] = detectMemoryCandidates('I am preparing for an English examination.');
    assert.equal(goalCand.disposition, 'auto_save');
    assert.equal(goalCand.category, 'goals');

    const [diffCand] = detectMemoryCandidates('I keep having difficulty with this particular grammar structure.');
    assert.equal(diffCand.disposition, 'auto_save');
    assert.equal(diffCand.category, 'difficulty');

    const [projCand] = detectMemoryCandidates('Pracuję nad projektem z biologii komórkowej.');
    assert.ok(projCand);
    assert.equal(projCand.disposition, 'auto_save');

    // Non-durable rejection: temporary, hypothetical, passing remark / bare question
    const [tempCand] = detectMemoryCandidates('Dzisiaj jestem zmęczony, daj krótką odpowiedź tylko w tym zadaniu.');
    assert.equal(tempCand.disposition, 'rejected');
    assert.equal(tempCand.rejectedReason, 'temporary_statement');

    const [hypCand] = detectMemoryCandidates('Gdybym kiedyś studiował medycynę, jakich przedmiotów bym potrzebował?');
    assert.equal(hypCand.disposition, 'rejected');
    assert.equal(hypCand.rejectedReason, 'hypothetical');

    const [questionCand] = detectMemoryCandidates('Co to jest fotosynteza?');
    assert.equal(questionCand.disposition, 'rejected');

    const [smallTalkCand] = detectMemoryCandidates('Cześć, jak się masz?');
    assert.equal(smallTalkCand.disposition, 'rejected');

    // Ambiguous statements require user confirmation
    const [ambigCand] = detectMemoryCandidates('Chyba wolę fiszki zamiast quizów.');
    assert.equal(ambigCand.disposition, 'needs_confirmation');
    assert.equal(ambigCand.requiresConfirmation, true);

    // Sensitive PII & traits rejected everywhere
    const sensitiveSamples = [
      'Zapamiętaj moje hasło: SuperSecretPassword123',
      'Mój klucz sk-proj-abcdefghijklmnopqrstuvwxyz12345',
      'Mój PESEL to 90010112345',
      'Kontakt email: jan.kowalski@example.com',
      'Choruję na cukrzycę typu 1',
      'Moje poglądy polityczne są konserwatywne'
    ];
    for (const sample of sensitiveSamples) {
      assert.equal(detectSensitiveMemoryContent(sample).sensitive, true, `Expected sensitive block on: ${sample}`);
      assert.equal(containsSensitiveMemoryData(sample), true);
      assert.equal(parseExplicitMemoryIntent(sample), null);
    }

    // Study topic mention must NOT false-positive sensitive medical block
    assert.equal(detectSensitiveMemoryContent('Powtarzam do sprawdzianu z biologii temat cukrzycy.').sensitive, false);
  });

  it('7.2 Prevents duplicates, updates equivalent & outdated slot memories in place, and stages profile-contradicting memories for confirmation', () => {
    const { root, identityStore, accountStore } = createTempStoreEnv();
    try {
      const user = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Zuzanna',
        deviceId: 'dev_stage7_reconcile_1'
      }).user!;

      // Set verified manual concise preference + university level
      accountStore.mutateAccountData(
        user.id,
        (acc) => ({
          ...acc,
          profile: {
            ...(acc.profile || {}),
            preferredName: 'Zuzanna',
            educationLevel: 'university',
            responseLength: 'concise',
            responseLengthMode: 'manual'
          },
          learningPreferences: {
            responseLength: 'concise',
            responseLengthMode: 'manual'
          }
        }),
        { touchedCollections: ['profile', 'learningPreferences'] }
      );

      // 1. Add initial fact
      const first = accountStore.upsertMemory(user.id, {
        content: 'Uczę się na przykładach praktycznych z matematyki',
        category: 'learning_style',
        source: 'user_specified',
        importance: 'medium',
        origin: 'chat'
      });
      assert.equal(first.action, 'created');
      const originalId = first.item!.id;
      const originalCreatedAt = first.item!.createdAt;

      // 2. Semantic equivalent fact updates in place without duplicate
      const second = accountStore.upsertMemory(user.id, {
        content: 'Uczę się na przykładach praktycznych z matematyki i zadań',
        category: 'learning_style',
        source: 'user_specified',
        importance: 'high',
        origin: 'chat'
      });
      assert.equal(second.action, 'updated');
      assert.equal(second.memories.length, 1);
      assert.equal(second.item!.id, originalId);
      assert.equal(second.item!.createdAt, originalCreatedAt);
      assert.ok(second.item!.updatedAt);
      assert.equal(second.item!.importance, 'high');

      // 3. Auto-extracted memory contradicting verified profile must stage pending confirmation instead of overwriting
      const evalOutcome = accountStore.evaluateConversationTurnForMemory(
        user.id,
        'Zazwyczaj wolę długie i szczegółowe wyjaśnienia.',
        { origin: 'chat', module: 'chat' }
      );
      assert.equal(evalOutcome.savedItems.length, 0);
      assert.equal(evalOutcome.stagedCandidates.length, 1);
      assert.ok(evalOutcome.stagedCandidates[0].contradictsProfile);
      assert.equal(evalOutcome.stagedCandidates[0].contradictsProfile!.field, 'responseLength');

      // Confirm staged candidate explicitly
      const confirmed = accountStore.resolvePendingMemoryCandidate(
        user.id,
        evalOutcome.stagedCandidates[0].id,
        'confirm'
      );
      assert.equal(confirmed.resolved, true);
      assert.equal(confirmed.candidates.length, 0);
      assert.ok(confirmed.item?.reconciliationNote);

      // 4. Outdated slot replacement: explicit new short-explanation preference replaces old long-explanation preference in place
      const slotReplaced = reconcileMemoryUpsert(
        confirmed.memories,
        {
          id: 'mem-new-short',
          category: 'communication',
          content: 'Wolę krótkie wyjaśnienia',
          createdAt: new Date().toISOString(),
          source: 'user_specified',
          importance: 'high',
          origin: 'chat'
        },
        { allowSlotUpdate: true }
      );
      assert.equal(slotReplaced.action, 'updated');
      assert.equal(slotReplaced.memories.length, confirmed.memories.length);
      assert.equal(slotReplaced.item.content, 'Wolę krótkie wyjaśnienia');
      assert.ok(slotReplaced.item.reconciliationNote?.includes('Zastąpiono poprzednią preferencję'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('7.3 Full HTTP /api/memory CRUD, edit, backend tombstone deletion, search, toggles, auto-eval on stream, multi-user isolation & transient guard', async () => {
    const { invoke } = createPluginHarness();

    const regA = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'anka_mem7', name: 'Anka', password: 'Password1234!' }
    });
    assert.equal(regA.statusCode, 200);
    const tokenA = regA.json.token;
    const uidA = regA.json.user.id;
    const hdrA = { authorization: `Bearer ${tokenA}` };

    const regB = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'kamil_mem7', name: 'Kamil', password: 'Password1234!' }
    });
    assert.equal(regB.statusCode, 200);
    const hdrB = { authorization: `Bearer ${regB.json.token}` };

    // 1. Sensitive PII rejected with 422
    const sensPost = await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: hdrA,
      body: { content: 'Mój PESEL to 92051212345', category: 'basic_info' }
    });
    assert.equal(sensPost.statusCode, 422);

    // 2. Valid POST /api/memory creates item across both memory.json and user_data.json
    const addRes = await invoke({
      method: 'POST',
      url: '/api/memory',
      headers: hdrA,
      body: { content: 'Przygotowuję się do matury z chemii organicznej', category: 'goals', importance: 'high' }
    });
    assert.equal(addRes.statusCode, 200);
    assert.equal(addRes.json.action, 'created');
    const createdId = addRes.json.item.id;

    // 3. Search GET /api/memory?q=chemii (diacritic-insensitive search: ?q=przygotowuje)
    const searchRes = await invoke({
      method: 'GET',
      url: '/api/memory?q=przygotowuje',
      headers: hdrA
    });
    assert.equal(searchRes.statusCode, 200);
    assert.equal(searchRes.json.memories.length, 1);
    assert.equal(searchRes.json.memories[0].id, createdId);

    // User B cannot see or edit or delete User A's memory
    const bGet = await invoke({ method: 'GET', url: '/api/memory', headers: hdrB });
    assert.equal(bGet.json.memories.length, 0);
    const bPut = await invoke({
      method: 'PUT',
      url: `/api/memory/${encodeURIComponent(createdId)}`,
      headers: hdrB,
      body: { content: 'Próba modyfikacji obcej pamięci' }
    });
    assert.equal(bPut.statusCode, 404);

    // 4. PUT /api/memory/:id persists edits in BOTH memory.json and user_data.json
    const editRes = await invoke({
      method: 'PUT',
      url: `/api/memory/${encodeURIComponent(createdId)}`,
      headers: hdrA,
      body: { content: 'Zdaję maturę rozszerzoną z chemii w maju', category: 'goals' }
    });
    assert.equal(editRes.statusCode, 200);
    assert.equal(editRes.json.item.content, 'Zdaję maturę rozszerzoną z chemii w maju');
    assert.ok(editRes.json.item.updatedAt);

    const diskMem = JSON.parse(
      fs.readFileSync(path.join(isolatedPluginRoot, 'backend_data', 'users', uidA, 'memory.json'), 'utf8')
    );
    const diskUserData = JSON.parse(
      fs.readFileSync(path.join(isolatedPluginRoot, 'backend_data', 'users', uidA, 'user_data.json'), 'utf8')
    );
    assert.equal(diskMem.memories[0].content, 'Zdaję maturę rozszerzoną z chemii w maju');
    assert.equal(diskUserData.memories[0].content, 'Zdaję maturę rozszerzoną z chemii w maju');

    // 5. Auto-evaluation on /api/tutor/stream saves durable preference & skips temporary utterance
    await invoke({
      method: 'POST',
      url: '/api/tutor/stream',
      headers: hdrA,
      body: {
        conversationId: 'tutor-mem-eval-1',
        message: 'I usually learn better with practical examples.'
      }
    });
    await invoke({
      method: 'POST',
      url: '/api/tutor/stream',
      headers: hdrA,
      body: {
        conversationId: 'tutor-mem-eval-1',
        message: 'Dzisiaj jestem zmęczony, daj krótką odpowiedź tylko w tym zadaniu.'
      }
    });

    const afterStreamMem = await invoke({ method: 'GET', url: '/api/memory', headers: hdrA });
    assert.equal(afterStreamMem.json.memories.length, 2);
    assert.ok(
      afterStreamMem.json.memories.some((m: any) => String(m.content).includes('practical examples')),
      'Expected durable learning preference extracted automatically from stream turn'
    );
    assert.ok(
      !afterStreamMem.json.memories.some((m: any) => String(m.content).includes('zmęczony')),
      'Temporary statement must never be persisted as long-term memory'
    );

    // 6. Toggle autoSaveEnabled persists via /api/memory/toggle
    const toggleRes = await invoke({
      method: 'POST',
      url: '/api/memory/toggle',
      headers: hdrA,
      body: { autoSaveEnabled: false }
    });
    assert.equal(toggleRes.statusCode, 200);
    assert.equal(toggleRes.json.enabled, true);
    assert.equal(toggleRes.json.autoSaveEnabled, false);

    // Candidate endpoint stages ambiguous preference when autoSaveEnabled is true
    await invoke({
      method: 'POST',
      url: '/api/memory/toggle',
      headers: hdrA,
      body: { autoSaveEnabled: true }
    });
    const evalAmbig = await invoke({
      method: 'POST',
      url: '/api/memory/candidates/evaluate',
      headers: hdrA,
      body: { text: 'Chyba wolę fiszki zamiast długich quizów.' }
    });
    assert.equal(evalAmbig.statusCode, 200);
    assert.equal(evalAmbig.json.stagedCandidates.length, 1);
    const candId = evalAmbig.json.stagedCandidates[0].id;

    const confirmRes = await invoke({
      method: 'POST',
      url: `/api/memory/candidates/${encodeURIComponent(candId)}/confirm`,
      headers: hdrA
    });
    assert.equal(confirmRes.statusCode, 200);
    assert.equal(confirmRes.json.candidates.length, 0);
    assert.equal(confirmRes.json.memories.length, 3);

    // 7. DELETE /api/memory/:id deletes from BOTH files AND adds tombstone blocking stale /api/user/sync resurrection
    const delRes = await invoke({
      method: 'DELETE',
      url: `/api/memory/${encodeURIComponent(createdId)}`,
      headers: hdrA
    });
    assert.equal(delRes.statusCode, 200);
    assert.equal(delRes.json.deleted, true);

    const staleDeviceSync = await invoke({
      method: 'POST',
      url: '/api/user/sync',
      headers: hdrA,
      body: {
        baseRevision: 1,
        memories: [
          {
            id: createdId,
            content: 'Zdaję maturę rozszerzoną z chemii w maju',
            category: 'goals',
            source: 'user_specified',
            importance: 'high',
            createdAt: '2026-11-19T10:00:00.000Z'
          }
        ]
      }
    });
    assert.equal(staleDeviceSync.statusCode, 200);
    assert.ok(
      !staleDeviceSync.json.data.memories.some((m: any) => m.id === createdId),
      'Deleted memory must remain deleted across stale multi-device sync via backend tombstone'
    );

    // 8. Transient mode strictly blocked on all memory endpoints
    const trGet = await invoke({
      method: 'GET',
      url: '/api/memory',
      headers: { ...hdrA, 'x-kerykio-transient': '1' }
    });
    assert.equal(trGet.json.memories.length, 0);
    assert.equal(trGet.json.transient, true);

    for (const [method, url] of [
      ['POST', '/api/memory'],
      ['PUT', `/api/memory/${encodeURIComponent(createdId)}`],
      ['DELETE', `/api/memory/${encodeURIComponent(createdId)}`],
      ['POST', '/api/memory/clear'],
      ['POST', '/api/memory/toggle']
    ]) {
      const trRes = await invoke({
        method,
        url,
        headers: { ...hdrA, 'x-kerykio-transient': '1' },
        body: { content: 'Should fail', enabled: false }
      });
      assert.equal(trRes.statusCode, 403, `Expected 403 in transient mode for ${method} ${url}`);
    }

    // 9. Clear all memories wipes disk records cleanly
    const clearRes = await invoke({ method: 'POST', url: '/api/memory/clear', headers: hdrA });
    assert.equal(clearRes.statusCode, 200);
    const getAfterClear = await invoke({ method: 'GET', url: '/api/memory', headers: hdrA });
    assert.equal(getAfterClear.json.memories.length, 0);
  });

  it('7.4 Diacritic-insensitive search, client memoryService & SettingsView invariants stay aligned', () => {
    const sampleMemories: any[] = [
      {
        id: 'm1',
        category: 'learning_style',
        content: 'Uczę się na schematach wzrokowych',
        createdAt: '2026-11-19T10:00:00.000Z',
        source: 'user_specified',
        importance: 'high'
      },
      {
        id: 'm2',
        category: 'goals',
        fact: 'Zdać egzamin B2 z niemieckiego',
        createdAt: '2026-11-19T11:00:00.000Z',
        source: 'auto_extracted',
        importance: 'medium'
      }
    ];

    assert.equal(searchMemories(sampleMemories, 'ucze').length, 1);
    assert.equal(searchMemories(sampleMemories, 'niemieckiego').length, 1);
    assert.equal(searchMemories(sampleMemories, 'cele').length, 1);

    const memSvcSrc = fs.readFileSync(path.join(origCwd, 'src/services/memoryService.ts'), 'utf8');
    const settingsSrc = fs.readFileSync(path.join(origCwd, 'src/components/settings/SettingsView.tsx'), 'utf8');

    assert.ok(memSvcSrc.includes("credentials: 'include'"));
    assert.ok(memSvcSrc.includes('reconcileMemoryUpsert'));
    assert.ok(memSvcSrc.includes('detectSensitiveMemoryContent'));
    assert.ok(memSvcSrc.includes('/api/memory/candidates/'));

    assert.ok(settingsSrc.includes('Propozycje do zapamiętania'));
    assert.ok(settingsSrc.includes('memoryService.confirmCandidate'));
    assert.ok(settingsSrc.includes('memoryService.dismissCandidate'));
    assert.ok(settingsSrc.includes('Zaktualizowano:'));
  });
});
