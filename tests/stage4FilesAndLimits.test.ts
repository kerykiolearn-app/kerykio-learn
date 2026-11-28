import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileQuotaService } from '../src/services/fileQuotaService.ts';
import {
  fileGenerationService,
  computeStableDocumentFileId,
  type EducationalDocument
} from '../src/services/fileGenerationService.ts';
import { buildZip } from '../src/utils/zipBuilder.ts';
import { PersonalizationEngine } from '../src/services/personalizationEngine.ts';
import { resolveSafeCallerScope } from '../src/server/securityHardening.ts';
import { kerykioApiPlugin } from '../viteKerykioPlugin.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(String(k), String(v));
    },
    removeItem(k: string) {
      map.delete(String(k));
    },
    clear() {
      map.clear();
    }
  };
}

function createApiInvoker() {
  let middleware: any = null;
  const plugin = kerykioApiPlugin() as any;
  plugin.configureServer({
    middlewares: {
      use(fn: any) {
        middleware = fn;
      }
    }
  });

  return async function invoke(opts: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: any;
  }): Promise<{ statusCode: number; headers: Record<string, string>; text: string; json: any }> {
    const rawBody =
      opts.body === undefined
        ? ''
        : typeof opts.body === 'string'
        ? opts.body
        : JSON.stringify(opts.body);

    const reqStream = Readable.from(rawBody ? [Buffer.from(rawBody, 'utf8')] : []) as any;
    reqStream.method = opts.method;
    reqStream.url = opts.url;
    reqStream.headers = {
      host: 'localhost:5173',
      origin: 'http://localhost:5173',
      ...(opts.headers || {})
    };
    reqStream.socket = { remoteAddress: '127.0.0.1', encrypted: false };

    return new Promise((resolve, reject) => {
      const resHeaders: Record<string, string> = {};
      const chunks: Buffer[] = [];
      const res: any = {
        statusCode: 200,
        headersSent: false,
        writableEnded: false,
        setHeader(k: string, v: string) {
          resHeaders[k.toLowerCase()] = String(v);
        },
        getHeader(k: string) {
          return resHeaders[k.toLowerCase()];
        },
        writeHead(code: number, hdrs?: Record<string, string>) {
          res.statusCode = code;
          res.headersSent = true;
          if (hdrs) {
            for (const [hk, hv] of Object.entries(hdrs)) {
              resHeaders[hk.toLowerCase()] = String(hv);
            }
          }
        },
        write(chunk: any) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
          return true;
        },
        end(chunk?: any) {
          if (chunk !== undefined) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
          }
          res.writableEnded = true;
          const text = Buffer.concat(chunks).toString('utf8');
          let json: any = null;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({ statusCode: res.statusCode, headers: resHeaders, text, json });
        }
      };

      Promise.resolve(
        middleware(reqStream, res, () => {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'Not found' }));
        })
      ).catch(reject);
    });
  };
}

test('Stage 4 — Rozdział 11: File Quota Lifecycle & Cumulative 5-File Limit', async () => {
  fileQuotaService.resetForTesting();

  // 1. Initial State: New user / Guest has 5 available, 0 used
  const initial = fileQuotaService.getQuota();
  assert.strictEqual(initial.limit, 5, 'Limit must be 5 files');
  assert.strictEqual(initial.used, 0, 'Used count must initially be 0');
  assert.strictEqual(initial.remaining, 5, 'Remaining count must initially be 5');
  assert.strictEqual(fileQuotaService.canGenerate(), true, 'Should allow generation when remaining > 0');

  // 2. Successful generation 1 (PDF)
  const res1 = await fileQuotaService.recordSuccessfulGeneration({
    fileId: 'file_pdf_1',
    type: 'pdf',
    title: 'Sprawdzian z matematyki'
  });
  assert.strictEqual(res1.success, true);
  assert.strictEqual(res1.quota.used, 1);
  assert.strictEqual(res1.quota.remaining, 4);

  // 3. Duplicate download of the same file must NOT consume an additional quota slot
  const resDuplicate = await fileQuotaService.recordSuccessfulGeneration({
    fileId: 'file_pdf_1',
    type: 'pdf',
    title: 'Sprawdzian z matematyki'
  });
  assert.strictEqual(resDuplicate.success, true);
  assert.strictEqual(resDuplicate.quota.used, 1, 'Duplicate must not increment used count');
  assert.strictEqual(resDuplicate.quota.remaining, 4);

  // 4. Generate 4 more files to reach exact limit 5
  await fileQuotaService.recordSuccessfulGeneration({ fileId: 'file_docx_2', type: 'docx', title: 'Notatka z biologii' });
  await fileQuotaService.recordSuccessfulGeneration({ fileId: 'file_xlsx_3', type: 'xlsx', title: 'Budżet projektu' });
  await fileQuotaService.recordSuccessfulGeneration({ fileId: 'file_pptx_4', type: 'pptx', title: 'Prezentacja z historii' });
  const res5 = await fileQuotaService.recordSuccessfulGeneration({ fileId: 'file_pdf_5', type: 'pdf', title: 'Zadania fizyka' });

  assert.strictEqual(res5.success, true);
  assert.strictEqual(res5.quota.used, 5, 'Used count must be 5');
  assert.strictEqual(res5.quota.remaining, 0, 'Remaining count must be 0');
  assert.strictEqual(fileQuotaService.canGenerate(), false, 'canGenerate must return false at limit');

  // 5. 6th file must be strictly rejected
  const res6 = await fileQuotaService.recordSuccessfulGeneration({
    fileId: 'file_pdf_6',
    type: 'pdf',
    title: 'Dodatkowy plik po limicie'
  });
  assert.strictEqual(res6.success, false, 'Must reject 6th generation attempt');
  assert.strictEqual(res6.quota.used, 5, 'Used count must remain capped at 5');
  assert.strictEqual(res6.quota.remaining, 0);
  assert.ok(res6.error?.includes('limit 5'), 'Must return polite limit error message');

  // Cleanup
  fileQuotaService.resetForTesting();
});

test('Stage 4 — Rozdział 10: ZipBuilder & OpenXML File Packaging', () => {
  const testFiles = [
    { name: '[Content_Types].xml', content: '<?xml version="1.0"?><Types/>' },
    { name: 'word/document.xml', content: '<w:document><w:body><w:p/></w:body></w:document>' }
  ];

  const zipBuffer = buildZip(testFiles);
  assert.ok(zipBuffer instanceof Uint8Array, 'Output must be Uint8Array');
  assert.ok(zipBuffer.length > 50, 'ZIP buffer must not be empty');

  assert.strictEqual(zipBuffer[0], 0x50);
  assert.strictEqual(zipBuffer[1], 0x4b);
  assert.strictEqual(zipBuffer[2], 0x03);
  assert.strictEqual(zipBuffer[3], 0x04);

  assert.strictEqual(typeof fileGenerationService.downloadPdf, 'function');
  assert.strictEqual(typeof fileGenerationService.downloadDocx, 'function');
  assert.strictEqual(typeof fileGenerationService.downloadXlsx, 'function');
  assert.strictEqual(typeof fileGenerationService.downloadPptx, 'function');
});

test('Stage 4 — Rozdział 11 & 13: Personalization Engine Prompt Quota (0/5..4/5 vs 5/5) & Image Restrictions', () => {
  fileQuotaService.resetForTesting();

  // Check states 0/5, 1/5, 2/5, 3/5, 4/5: all must allow generation and NEVER contain the ambiguous "5 z 5" phrase
  for (const used of [0, 1, 2, 3, 4]) {
    const remaining = 5 - used;
    const promptActive = PersonalizationEngine.buildSystemPrompt({
      profile: {
        preferredName: 'Michał',
        educationLevel: 'high_school'
      },
      fileQuota: { limit: 5, used, remaining }
    });

    assert.ok(
      promptActive.includes('DOKUMENTY EDUKACYJNE I ŚCISŁY LIMIT 5 PLIKÓW'),
      `Prompt (${used}/5) must contain Educational Documents section`
    );
    assert.ok(
      promptActive.includes(`WYKORZYSTANO DOTYCHCZAS: ${used}, POZOSTAŁO: ${remaining}`),
      `Prompt (${used}/5) must report exact used=${used} and remaining=${remaining}`
    );
    assert.ok(
      promptActive.includes('KATEGORYCZNIE ZAKAZANE jest twierdzenie, że limit został osiągnięty'),
      `Prompt (${used}/5) must prevent false "limit reached" hallucination`
    );
    assert.ok(
      !promptActive.includes('ma obecnie 5 z 5'),
      `Prompt (${used}/5) must NOT contain the ambiguous "ma obecnie 5 z 5" phrase`
    );
    // Must include JSON instructions for all 4 formats
    assert.ok(promptActive.includes('"type":"pdf"'), 'Prompt must document PDF format');
    assert.ok(promptActive.includes('"type": "docx"'), 'Prompt must document DOCX format');
    assert.ok(promptActive.includes('"type":"xlsx"'), 'Prompt must document XLSX format');
    assert.ok(promptActive.includes('"type":"pptx"'), 'Prompt must document PPTX format');
  }

  // State 5/5: generation must be blocked
  const promptExhausted = PersonalizationEngine.buildSystemPrompt({
    profile: { preferredName: 'Michał', educationLevel: 'high_school' },
    fileQuota: { limit: 5, used: 5, remaining: 0 }
  });
  assert.ok(
    promptExhausted.includes('STAN AKTUALNY: 5/5 WYKORZYSTANYCH, POZOSTAŁO: 0 — LIMIT WYCZERPANY'),
    'Prompt (5/5) must explicitly declare limit exhausted'
  );
  assert.ok(
    promptExhausted.includes('Nie generuj bloku ```document'),
    'Prompt (5/5) must forbid generating ```document block'
  );

  // Educational image generation policy (Rozdział 13)
  assert.ok(
    promptExhausted.includes('GENEROWANIE GRAFIK, ILUSTRACJI I SCHEMATÓW NAUKOWYCH (ROZDZIAŁ 13)'),
    'Prompt must enforce educational image generator section'
  );
  assert.ok(
    promptExhausted.includes('Kategorycznie odmawiaj grafik rozrywkowych'),
    'Prompt must forbid memes and entertainment portraits'
  );

  fileQuotaService.resetForTesting();
});

test('Stage 4 — Stable Document FileId, Duplicate vs Same-Title Distinction, All 4 Formats & Failed Generation Guard', async () => {
  fileQuotaService.resetForTesting();

  // 1. Same content produces identical stable fileId; different content with same title produces DIFFERENT fileId
  const docPdfA: EducationalDocument = {
    type: 'pdf',
    title: 'Notatka z biologii',
    sections: [{ heading: '1. Komórka', content: 'Opis błony komórkowej.' }]
  };
  const docPdfAClone: EducationalDocument = {
    type: 'pdf',
    title: 'Notatka z biologii',
    sections: [{ heading: '1. Komórka', content: 'Opis błony komórkowej.' }]
  };
  const docPdfB_SameTitleDifferentContent: EducationalDocument = {
    type: 'pdf',
    title: 'Notatka z biologii',
    sections: [{ heading: '1. Fotosynteza', content: 'Zupełnie inna treść o chloroplastach.' }]
  };

  const idA1 = computeStableDocumentFileId(docPdfA);
  const idA2 = computeStableDocumentFileId(docPdfAClone);
  const idB = computeStableDocumentFileId(docPdfB_SameTitleDifferentContent);

  assert.strictEqual(idA1, idA2, 'Identical document content must yield identical stable fileId');
  assert.notStrictEqual(idA1, idB, 'Different documents sharing the same title must have distinct fileIds');

  // 2. Failed generation (invalid empty document) must NOT consume quota
  await assert.rejects(
    () => fileGenerationService.downloadPdf({ type: 'pdf', title: '' }),
    /Dokument nie zawiera prawidłowego tytułu ani treści/
  );
  assert.strictEqual(fileQuotaService.getQuota().used, 0, 'Failed generation must leave used=0');

  // 3. Generate all 4 formats (PDF, DOCX, XLSX, PPTX) + re-download first PDF + generate 5th PDF (same title, different content)
  await fileGenerationService.downloadPdf(docPdfA); // 1/5
  assert.strictEqual(fileQuotaService.getQuota().used, 1);

  // Re-downloading the exact same PDF must NOT increment quota
  await fileGenerationService.downloadPdf(docPdfAClone); // still 1/5
  assert.strictEqual(fileQuotaService.getQuota().used, 1, 'Re-downloading same PDF must not increment quota');

  await fileGenerationService.downloadDocx({
    type: 'docx',
    title: 'Wypracowanie z historii',
    sections: [{ heading: 'Wstęp', content: 'Treść dokumentu Word.' }]
  }); // 2/5
  assert.strictEqual(fileQuotaService.getQuota().used, 2);

  await fileGenerationService.downloadXlsx({
    type: 'xlsx',
    title: 'Pomiary fizyczne',
    sheets: [{ name: 'Dane', headers: ['Czas', 'Droga'], rows: [[1, 5], [2, 20]] }]
  }); // 3/5
  assert.strictEqual(fileQuotaService.getQuota().used, 3);

  await fileGenerationService.downloadPptx({
    type: 'pptx',
    title: 'Układ Słoneczny',
    slides: [{ slideNumber: 1, title: 'Planety', bullets: ['Merkury', 'Wenus', 'Ziemia'], speakerNotes: 'Notatki.' }]
  }); // 4/5
  assert.strictEqual(fileQuotaService.getQuota().used, 4);

  // 5th document: same title as docPdfA ("Notatka z biologii"), but different content -> counts as 5/5!
  await fileGenerationService.downloadPdf(docPdfB_SameTitleDifferentContent); // 5/5
  assert.strictEqual(fileQuotaService.getQuota().used, 5);
  assert.strictEqual(fileQuotaService.getQuota().remaining, 0);

  // 6th new document must be rejected BEFORE download
  await assert.rejects(
    () =>
      fileGenerationService.downloadDocx({
        type: 'docx',
        title: 'Szósty dokument po limicie',
        sections: [{ heading: 'Sekcja', content: 'Nie powinien zostać pobrany.' }]
      }),
    /limit 5/i
  );
  assert.strictEqual(fileQuotaService.getQuota().used, 5);

  fileQuotaService.resetForTesting();
});

test('Stage 4 — Backend Authoritative Quota, Judge Demo, Guest Isolation, Parallel Requests & Account Switching', async () => {
  const invoke = createApiInvoker();

  // 1. Judge Demo account starts at 0/5 on backend
  const judgeRes = await invoke({
    method: 'POST',
    url: '/api/auth/judge-demo',
    body: { deviceName: 'Judge Test Browser' }
  });
  assert.strictEqual(judgeRes.statusCode, 200);
  const judgeToken = judgeRes.json.token;
  const judgeHeaders = { authorization: `Bearer ${judgeToken}` };

  const judgeQuotaInit = await invoke({
    method: 'GET',
    url: '/api/files/quota',
    headers: judgeHeaders
  });
  assert.strictEqual(judgeQuotaInit.statusCode, 200);
  assert.strictEqual(judgeQuotaInit.json.used, 0, 'Judge Demo account must start at 0/5');
  assert.strictEqual(judgeQuotaInit.json.remaining, 5, 'Judge Demo account must have 5 remaining');

  // 2. Two distinct guest sessions (via X-Guest-Session-Id and X-Kerykio-Device-Id) must have isolated scopes
  const scopeGuestA = resolveSafeCallerScope(null, { headers: { 'x-guest-session-id': 'guest_sess_alpha' } });
  const scopeGuestB = resolveSafeCallerScope(null, { headers: { 'x-guest-session-id': 'guest_sess_beta' } });
  const scopeDeviceC = resolveSafeCallerScope(null, { headers: { 'x-kerykio-device-id': 'dev_gamma_123' } });
  assert.notStrictEqual(scopeGuestA, 'anonymous');
  assert.notStrictEqual(scopeGuestA, scopeGuestB, 'Different guest sessions must not share quota scope');
  assert.notStrictEqual(scopeGuestA, scopeDeviceC);

  // 3. New registered account starts at 0/5, parallel requests cannot exceed 5/5, and other accounts remain at 0/5
  const newAcc = await invoke({
    method: 'POST',
    url: '/api/auth/activate-uid',
    body: { preferredName: 'QuotaTestUser' }
  });
  assert.strictEqual(newAcc.statusCode, 200);
  const userToken = newAcc.json.token;
  const userId = newAcc.json.user.id;
  const userHeaders = { authorization: `Bearer ${userToken}` };

  const userQuota0 = await invoke({ method: 'GET', url: '/api/files/quota', headers: userHeaders });
  assert.strictEqual(userQuota0.json.used, 0, 'New user account must start at 0/5');
  assert.strictEqual(userQuota0.json.remaining, 5);

  // Fire 8 parallel generation recording requests with distinct fileIds -> strictly 5 succeed (200) and 3 fail (403 LIMIT_REACHED)
  const parallelResults = await Promise.all(
    Array.from({ length: 8 }, (_, idx) =>
      invoke({
        method: 'POST',
        url: '/api/files/record-generation',
        headers: userHeaders,
        body: {
          fileId: `parallel_doc_${idx + 1}`,
          type: idx % 2 === 0 ? 'pdf' : 'docx',
          title: `Dokument równoległy ${idx + 1}`
        }
      })
    )
  );

  const accepted = parallelResults.filter((r) => r.statusCode === 200);
  const rejected = parallelResults.filter((r) => r.statusCode === 403);
  assert.strictEqual(accepted.length, 5, 'Exactly 5 parallel requests must be approved');
  assert.strictEqual(rejected.length, 3, 'Remaining 3 parallel requests must be rejected with 403 LIMIT_REACHED');
  assert.strictEqual(rejected[0].json.error, 'LIMIT_REACHED');

  // Verify Judge Demo account was completely unaffected by QuotaTestUser reaching 5/5
  const judgeQuotaAfter = await invoke({ method: 'GET', url: '/api/files/quota', headers: judgeHeaders });
  assert.strictEqual(judgeQuotaAfter.json.used, 0, 'Judge Demo quota must remain 0/5 (isolated from other user)');

  // 4. Frontend <-> Backend synchronization across page reload, account switch, and logout
  const origLocalStorage = (globalThis as any).localStorage;
  const origFetch = (globalThis as any).fetch;
  const memLocal = createMemoryStorage();
  (globalThis as any).localStorage = memLocal;

  try {
    const { authService } = await import('../src/services/authService.ts');

    // Connect fetch to real backend middleware
    (globalThis as any).fetch = async (url: string, init: any = {}) => {
      const hdrs: Record<string, string> = {};
      if (init.headers && typeof init.headers === 'object') {
        for (const [k, v] of Object.entries(init.headers)) {
          hdrs[k.toLowerCase()] = String(v);
        }
      }
      const resp = await invoke({
        method: init.method || 'GET',
        url,
        headers: hdrs,
        body: init.body ? JSON.parse(init.body) : undefined
      });
      return {
        ok: resp.statusCode >= 200 && resp.statusCode < 300,
        status: resp.statusCode,
        json: async () => resp.json,
        text: async () => resp.text
      };
    };

    // Log in as QuotaTestUser (who has 5/5 on server)
    (authService as any).token = userToken;
    (authService as any).currentAccount = {
      id: userId,
      isGuest: false,
      name: 'QuotaTestUser',
      createdAt: new Date().toISOString()
    };
    (authService as any).authState = 'AUTHENTICATED';
    (authService as any).notify();

    // Sync from server (simulates page refresh / login)
    const syncedUserQuota = await fileQuotaService.fetchQuota();
    assert.strictEqual(syncedUserQuota.used, 5, 'Frontend must sync 5/5 state from backend');
    assert.strictEqual(syncedUserQuota.remaining, 0);

    // Client attempt to record a 6th file against backend must receive 403 and return success: false
    const sixthClientAttempt = await fileQuotaService.recordSuccessfulGeneration({
      fileId: 'doc_pdf_sixth',
      type: 'pdf',
      title: 'Szósty dokument'
    });
    assert.strictEqual(sixthClientAttempt.success, false, 'Client must honor backend 403 rejection');
    assert.strictEqual(sixthClientAttempt.quota.used, 5);

    // Switch account to Judge Demo (who has 0/5 on server) -> local quota must switch to 0/5!
    (authService as any).token = judgeToken;
    (authService as any).currentAccount = {
      id: judgeRes.json.user.id,
      isGuest: false,
      name: 'Natalia',
      createdAt: new Date().toISOString()
    };
    (authService as any).notify();

    const syncedJudgeQuota = await fileQuotaService.fetchQuota();
    assert.strictEqual(syncedJudgeQuota.used, 0, 'Switching to Judge Demo account must show 0/5');
    assert.strictEqual(syncedJudgeQuota.remaining, 5);

    // Clearing local cache must NOT delete server state of QuotaTestUser
    fileQuotaService.clearLocalQuotaCache();
    (authService as any).token = userToken;
    (authService as any).currentAccount = {
      id: userId,
      isGuest: false,
      name: 'QuotaTestUser',
      createdAt: new Date().toISOString()
    };
    (authService as any).notify();
    const reSyncedUserQuota = await fileQuotaService.fetchQuota();
    assert.strictEqual(reSyncedUserQuota.used, 5, 'Server quota must persist after local cache clear / re-login');

    // Clean up test user on server via educational data clear
    await invoke({
      method: 'POST',
      url: '/api/user/data/clear',
      headers: userHeaders,
      body: {}
    });
    await invoke({
      method: 'DELETE',
      url: '/api/auth/account',
      headers: userHeaders,
      body: {}
    });
    await invoke({
      method: 'DELETE',
      url: '/api/auth/account',
      headers: judgeHeaders,
      body: {}
    });
  } finally {
    (globalThis as any).localStorage = origLocalStorage;
    (globalThis as any).fetch = origFetch;
    fileQuotaService.resetForTesting();
  }
});

test('Stage 4 — Rozdział 10 & 13: Educational Image & In-Chat Office Studio Audit', () => {
  const imageBlockPath = path.resolve('src/components/chat/EducationalImageBlock.tsx');
  assert.ok(fs.existsSync(imageBlockPath), 'EducationalImageBlock.tsx must exist');
  const imageBlockContent = fs.readFileSync(imageBlockPath, 'utf8');
  assert.ok(imageBlockContent.includes('/api/chat/generate-image'), 'Must connect to generate-image endpoint');
  assert.ok(imageBlockContent.includes('Generowanie ilustracji naukowej'), 'Must display honest progress text');
  assert.ok(imageBlockContent.includes('Powiększ'), 'Must offer zoom/full-size action');
  assert.ok(imageBlockContent.includes('Pobierz'), 'Must offer image download action');

  const blockPath = path.resolve('src/components/chat/EducationalFileBlock.tsx');
  const blockContent = fs.readFileSync(blockPath, 'utf8');
  assert.ok(blockContent.includes('Wygenerowano plik, jest gotowy do pobrania'), 'Must show clean ready-to-download notification');
  assert.ok(blockContent.includes('rounded-full'), 'Must use capsule shape');
  assert.ok(blockContent.includes('liquid-water-glass'), 'Must use liquid glass effect');
  assert.ok(blockContent.includes('filename'), 'Must render clean file name with extension');
  assert.ok(blockContent.includes('handleDownload'), 'Must execute physical download upon click');

  const rendererPath = path.resolve('src/components/chat/AiMessageRenderer.tsx');
  const rendererContent = fs.readFileSync(rendererPath, 'utf8');
  assert.ok(rendererContent.includes('EducationalImageBlock'), 'Must import EducationalImageBlock');
  assert.ok(rendererContent.includes('educational_image'), 'Must support educational_image block type');
});

test('Stage 4 — Source Code Audit: EducationalFileBlock & AiMessageRenderer', () => {
  const rendererPath = path.resolve('src/components/chat/AiMessageRenderer.tsx');
  const rendererContent = fs.readFileSync(rendererPath, 'utf8');

  assert.ok(rendererContent.includes('EducationalFileBlock'), 'Must import EducationalFileBlock');
  assert.ok(rendererContent.includes('educational_file'), 'Must define educational_file block type');

  const blockPath = path.resolve('src/components/chat/EducationalFileBlock.tsx');
  assert.ok(fs.existsSync(blockPath), 'EducationalFileBlock.tsx must exist');
  const blockContent = fs.readFileSync(blockPath, 'utf8');

  assert.ok(blockContent.includes('Dokument PDF'), 'Must render PDF badge');
  assert.ok(blockContent.includes('Dokument Word (.docx)'), 'Must render Word badge');
  assert.ok(blockContent.includes('Arkusz Excel (.xlsx)'), 'Must render Excel badge');
  assert.ok(blockContent.includes('Prezentacja PowerPoint (.pptx)'), 'Must render PowerPoint badge');
  assert.ok(blockContent.includes('Pozostało'), 'Must render remaining files counter');
  assert.ok(blockContent.includes('Pobierz'), 'Must render download action button');
});
