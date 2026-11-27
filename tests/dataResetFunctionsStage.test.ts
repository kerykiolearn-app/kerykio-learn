import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';

// Izoluj katalog DATA_DIR pluginu do katalogu tymczasowego, aby testy nigdy nie dotykały danych produkcyjnych
const origCwd = process.cwd();
const isolatedRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-reset-functions-'));
process.chdir(isolatedRoot);
const { kerykioApiPlugin } = await import('../viteKerykioPlugin.ts');
process.chdir(origCwd);

after(() => {
  try {
    fs.rmSync(isolatedRoot, { recursive: true, force: true });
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

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
    removeItem(key: string) {
      map.delete(key);
    },
    clear() {
      map.clear();
    }
  };
}

describe('Funkcja 3 & Funkcja 4: Reset danych edukacyjnych i całkowite usunięcie konta', () => {
  it('Funkcja 3: POST /api/user/data/clear czyści dane edukacyjne na serwerze, zachowuje konto i logowanie oraz nie narusza innych kont', async () => {
    const { invoke } = createPluginHarness();

    // 1. Brak autoryzacji -> 401 (brak fałszywego sukcesu)
    const unauthRes = await invoke({ method: 'POST', url: '/api/user/data/clear' });
    assert.equal(unauthRes.statusCode, 401);
    assert.equal(unauthRes.json?.success, false);

    // Tryb tymczasowy -> 403
    const transientRes = await invoke({
      method: 'POST',
      url: '/api/user/data/clear',
      headers: { 'x-kerykio-transient': '1' }
    });
    assert.equal(transientRes.statusCode, 403);

    // 2. Utwórz dwa izolowane konta testowe: User A i User B
    const userARes = await invoke({
      method: 'POST',
      url: '/api/auth/activate-uid',
      body: { preferredName: 'TestowyUczenA' }
    });
    assert.equal(userARes.statusCode, 200);
    const uidA = userARes.json.user.id;
    const studentIdA = userARes.json.user.uniqueStudentId;
    const recoveryKeyA = userARes.json.recoveryKey;
    const hdrA = {
      authorization: `Bearer ${userARes.json.token}`,
      'x-kerykio-device-id': userARes.json.deviceId
    };

    const userBRes = await invoke({
      method: 'POST',
      url: '/api/auth/activate-uid',
      body: { preferredName: 'TestowyUczenB' }
    });
    assert.equal(userBRes.statusCode, 200);
    const uidB = userBRes.json.user.id;
    const hdrB = {
      authorization: `Bearer ${userBRes.json.token}`,
      'x-kerykio-device-id': userBRes.json.deviceId
    };

    const samplePayload = (suffix: string) => ({
      profile: {
        preferredName: `Uczen_${suffix}`,
        schoolField: 'Biol-Chem',
        subjects: ['Biologia', 'Chemia'],
        goals: ['Matura'],
        interests: ['Genetyka']
      },
      conversations: [
        {
          id: `conv-${suffix}-1`,
          title: `Rozmowa ${suffix}`,
          type: 'chat',
          createdAt: '2026-11-20T10:00:00.000Z',
          updatedAt: '2026-11-20T10:05:00.000Z',
          messages: [{ id: `m-${suffix}`, sender: 'user', text: 'Pytanie', timestamp: '10:00' }]
        }
      ],
      flashcardCategories: [{ id: `cat-${suffix}-1`, name: 'Biologia', isDefault: false, topics: ['DNA'] }],
      flashcards: [
        {
          id: `deck-${suffix}-1`,
          categoryId: `cat-${suffix}-1`,
          subject: 'Biologia',
          topic: 'DNA',
          title: 'Replikacja',
          cards: [{ id: `card-${suffix}-1`, front: 'DNA', back: 'Kwas', mastered: true }],
          createdAt: '2026-11-20T10:00:00.000Z'
        }
      ],
      quizzes: [
        {
          id: `quiz-${suffix}-1`,
          title: 'Quiz DNA',
          subject: 'Biologia',
          status: 'completed',
          scorePercent: 85,
          createdAt: '2026-11-20T10:00:00.000Z',
          questions: []
        }
      ],
      learningPlans: [
        {
          id: `plan-${suffix}-1`,
          title: 'Plan Biologia',
          subject: 'Biologia',
          createdAt: '2026-11-20T10:00:00.000Z',
          steps: []
        }
      ],
      goals: [{ id: `goal-${suffix}-1`, title: 'Powtórzyć genetykę', targetCount: 5, currentCount: 2 }],
      mistakes: [{ id: `mistake-${suffix}-1`, subject: 'Biologia', topic: 'Mitoza', note: 'Mylone fazy' }],
      memories: [{ id: `mem-${suffix}-1`, category: 'goal', content: `Cel ${suffix}`, createdAt: '2026-11-20T10:00:00.000Z' }],
      statisticsEvents: [{ id: `stat-${suffix}-1`, type: 'quiz_completed', subject: 'Biologia', durationSeconds: 180 }],
      activity: [{ id: `act-${suffix}-1`, type: 'QUIZ_COMPLETED', subject: 'Biologia', durationSeconds: 180 }],
      customSubjects: ['Biotechnologia'],
      helpHistory: [{ id: `help-${suffix}-1`, query: 'Pomoc', createdAt: '2026-11-20T10:00:00.000Z' }],
      supportRecords: [{ id: `sup-${suffix}-1`, query: 'Problem', createdAt: '2026-11-20T10:00:00.000Z' }],
      notifications: [{ id: `notif-${suffix}-1`, title: 'Info', body: 'Test', timestamp: '2026-11-20T10:00:00.000Z' }]
    });

    const syncARes = await invoke({ method: 'POST', url: '/api/user/sync', headers: hdrA, body: samplePayload('A') });
    assert.equal(syncARes.statusCode, 200);
    const syncBRes = await invoke({ method: 'POST', url: '/api/user/sync', headers: hdrB, body: samplePayload('B') });
    assert.equal(syncBRes.statusCode, 200);

    // 3. Wywołaj reset danych edukacyjnych User A
    const clearRes = await invoke({ method: 'POST', url: '/api/user/data/clear', headers: hdrA });
    assert.equal(clearRes.statusCode, 200);
    assert.equal(clearRes.json.success, true);
    assert.ok(clearRes.json.revision > syncARes.json.revision);

    // 4. Sprawdź stan User A na serwerze (wszystkie kolekcje puste, ale konto i tożsamość zachowane)
    const afterClearSyncA = await invoke({ method: 'GET', url: '/api/user/sync?full=1', headers: hdrA });
    assert.equal(afterClearSyncA.statusCode, 200);
    const dataA = afterClearSyncA.json.data;
    assert.equal(dataA.conversations.length, 0);
    assert.equal(dataA.flashcardCategories.length, 0);
    assert.equal(dataA.flashcards.length, 0);
    assert.equal(dataA.quizzes.length, 0);
    assert.equal(dataA.learningPlans.length, 0);
    assert.equal(dataA.goals.length, 0);
    assert.equal(dataA.mistakes.length, 0);
    assert.equal(dataA.memories.length, 0);
    assert.equal(dataA.statisticsEvents.length, 0);
    assert.equal(dataA.activity.length, 0);
    assert.equal(dataA.customSubjects.length, 0);
    assert.equal(dataA.helpHistory.length, 0);
    assert.equal(dataA.supportRecords.length, 0);
    assert.equal(dataA.notifications.length, 0);
    assert.equal(dataA.statistics, null);
    assert.equal(dataA.progress, null);
    assert.equal(dataA.profile.isPersonalized, true);
    assert.equal(dataA.profile.onboardingCompleted, true);
    assert.equal(dataA.profile.uniqueStudentId, studentIdA);
    assert.deepEqual(dataA.profile.subjects, []);
    assert.deepEqual(dataA.profile.goals, []);
    assert.ok(dataA.tombstones?.conversations?.some((t: any) => t.id === 'conv-A-1'));
    assert.ok(dataA.tombstones?.flashcards?.some((t: any) => t.id === 'deck-A-1'));
    assert.ok(dataA.tombstones?.memories?.some((t: any) => t.id === 'mem-A-1'));

    const memAfterA = await invoke({ method: 'GET', url: '/api/memory', headers: hdrA });
    assert.equal(memAfterA.statusCode, 200);
    assert.equal(memAfterA.json.memories.length, 0);

    // Symulacja opóźnionego drugiego urządzenia próbującego wypchnąć stare dane sprzed resetu -> tombstones muszą zablokować zmartwychwstanie
    const staleSyncRes = await invoke({
      method: 'POST',
      url: '/api/user/sync',
      headers: hdrA,
      body: {
        baseRevision: syncARes.json.revision,
        conversations: samplePayload('A').conversations,
        flashcards: samplePayload('A').flashcards,
        memories: samplePayload('A').memories
      }
    });
    assert.equal(staleSyncRes.statusCode, 200);
    assert.equal(staleSyncRes.json.data.conversations.length, 0);
    assert.equal(staleSyncRes.json.data.flashcards.length, 0);
    assert.equal(staleSyncRes.json.data.memories.length, 0);

    // Endpoint zapisanych diagnoz wsparcia User A zwraca pustą listę
    const savedSupportA = await invoke({ method: 'GET', url: '/api/support/saved', headers: hdrA });
    assert.equal(savedSupportA.statusCode, 200);
    assert.equal(Array.isArray(savedSupportA.json.records) ? savedSupportA.json.records.length : 0, 0);

    // 5. Konto User A nadal istnieje i pozwala na ponowne logowanie po wylogowaniu
    const identityStore = new AccountIdentityStore({
      authDir: path.join(isolatedRoot, 'backend_data', 'auth'),
      usersDir: path.join(isolatedRoot, 'backend_data', 'users')
    });
    assert.ok(identityStore.findUserByAnyIdentifier(uidA));

    const logoutRes = await invoke({ method: 'POST', url: '/api/auth/logout', headers: hdrA });
    assert.equal(logoutRes.statusCode, 200);

    const reloginRes = await invoke({
      method: 'POST',
      url: '/api/auth/restore-uid',
      body: { userId: studentIdA, recoveryKey: recoveryKeyA }
    });
    assert.equal(reloginRes.statusCode, 200);
    assert.ok(reloginRes.json.token);

    // 6. Dane User B pozostały 100% nienaruszone
    const checkB = await invoke({ method: 'GET', url: '/api/user/sync?full=1', headers: hdrB });
    assert.equal(checkB.statusCode, 200);
    assert.equal(checkB.json.data.conversations.length, 1);
    assert.equal(checkB.json.data.flashcards.length, 1);
    assert.equal(checkB.json.data.quizzes.length, 1);
    assert.equal(checkB.json.data.learningPlans.length, 1);
    assert.equal(checkB.json.data.goals.length, 1);
    assert.equal(checkB.json.data.memories.length, 1);
    assert.ok(checkB.json.data.profile.subjects.includes('Biologia'));
    assert.ok(checkB.json.data.profile.subjects.includes('Chemia'));
  });

  it('Funkcja 4: DELETE /api/auth/account + authService.deleteAccount usuwa konto, dane chmurowe, dane lokalne, sesje i blokuje ponowne logowanie', async () => {
    const { invoke } = createPluginHarness();

    // 1. Niezalogowany -> 401
    const unauthDel = await invoke({ method: 'DELETE', url: '/api/auth/account' });
    assert.equal(unauthDel.statusCode, 401);

    // 2. Utwórz dwa konta testowe: User A i User B
    const userARes = await invoke({
      method: 'POST',
      url: '/api/auth/activate-uid',
      body: { preferredName: 'KontoDoUsunieciaA' }
    });
    const uidA = userARes.json.user.id;
    const studentIdA = userARes.json.user.uniqueStudentId;
    const recoveryKeyA = userARes.json.recoveryKey;
    const tokenA = userARes.json.token;
    const devIdA = userARes.json.deviceId;

    const userBRes = await invoke({
      method: 'POST',
      url: '/api/auth/activate-uid',
      body: { preferredName: 'KontoNienaruszoneB' }
    });
    const uidB = userBRes.json.user.id;
    const hdrB = {
      authorization: `Bearer ${userBRes.json.token}`,
      'x-kerykio-device-id': userBRes.json.deviceId
    };

    await invoke({
      method: 'POST',
      url: '/api/user/sync',
      headers: { authorization: `Bearer ${tokenA}`, 'x-kerykio-device-id': devIdA },
      body: {
        profile: { preferredName: 'UserA', subjects: ['Fizyka'] },
        conversations: [{ id: 'del-conv-a', title: 'Czat A', type: 'chat', messages: [] }],
        memories: [{ id: 'del-mem-a', content: 'Fakt A', category: 'goal' }]
      }
    });
    await invoke({
      method: 'POST',
      url: '/api/user/sync',
      headers: hdrB,
      body: {
        profile: { preferredName: 'UserB', subjects: ['Matematyka'] },
        conversations: [{ id: 'keep-conv-b', title: 'Czat B', type: 'chat', messages: [] }]
      }
    });

    // 3. Próba podszycia się pod User B przez przekazanie targetUserId w żądaniu DELETE -> 403
    const spoofDel = await invoke({
      method: 'DELETE',
      url: '/api/auth/account',
      headers: { authorization: `Bearer ${tokenA}`, 'x-kerykio-device-id': devIdA },
      body: { targetUserId: uidB }
    });
    assert.equal(spoofDel.statusCode, 403);
    assert.equal(spoofDel.json?.code, 'FORBIDDEN_ACCOUNT_SCOPE');

    // 4. Przygotuj środowisko klienta (localStorage, sessionStorage, Cache Storage) dla testu authService.deleteAccount()
    const origLocalStorage = (globalThis as any).localStorage;
    const origSessionStorage = (globalThis as any).sessionStorage;
    const origCaches = (globalThis as any).caches;
    const origFetch = (globalThis as any).fetch;

    const memLocal = createMemoryStorage();
    const memSession = createMemoryStorage();
    const deletedCaches: string[] = [];
    const mockCaches = {
      keys: async () => ['kerykio-runtime-v1'],
      delete: async (name: string) => {
        deletedCaches.push(name);
        return true;
      }
    };

    (globalThis as any).localStorage = memLocal;
    (globalThis as any).sessionStorage = memSession;
    (globalThis as any).caches = mockCaches;

    memLocal.setItem('kerykio_learn_auth_token_v3', tokenA);
    memLocal.setItem('kerykio_learn_device_id_v1', devIdA);
    memLocal.setItem('kerykio_learn_account_v3', JSON.stringify({ id: uidA, uniqueStudentId: studentIdA, isGuest: false, name: 'UserA' }));
    memLocal.setItem('kerykio_learn_skipped_onboarding', '1');
    memLocal.setItem(`kerykio_user_${uidA}_profile_v4`, JSON.stringify({ preferredName: 'UserA' }));
    memLocal.setItem(`kerykio_user_${uidA}_conversations_v4`, JSON.stringify([{ id: 'del-conv-a' }]));
    memLocal.setItem(`kerykio_user_${uidA}_settings_v4`, JSON.stringify({ theme: 'dark' }));
    memLocal.setItem(`kerykio_user_${uidB}_profile_v4`, JSON.stringify({ preferredName: 'UserB' }));
    memSession.setItem('temp_session_flag', '1');

    // Załaduj świeżą instancję authService lub zrekonfiguruj obecną pod nasz storage
    const { authService } = await import('../src/services/authService.ts');
    (authService as any).token = tokenA;
    (authService as any).deviceId = devIdA;
    (authService as any).currentAccount = { id: uidA, uniqueStudentId: studentIdA, isGuest: false, name: 'UserA', createdAt: new Date().toISOString() };
    (authService as any).authState = 'AUTHENTICATED';

    try {
      // 4A. Najpierw zasymuluj błąd 500 backendu -> operacja nie może udawać sukcesu ani wylogować użytkownika
      (globalThis as any).fetch = async () => ({
        ok: false,
        status: 500,
        text: async () => JSON.stringify({ success: false, error: 'Symulowany błąd serwera' })
      });
      await assert.rejects(() => authService.deleteAccount(), /Symulowany błąd serwera/);
      assert.equal(authService.getCurrentAccount().id, uidA, 'Błąd serwera nie może wyczyścić konta bez potwierdzenia');
      assert.equal(memLocal.getItem('kerykio_learn_auth_token_v3'), tokenA);

      // 4B. Podłącz prawdziwy plugin backendu przez fetch
      (globalThis as any).fetch = async (url: string, init: any = {}) => {
        const hdrs: Record<string, string> = {};
        if (init.headers && typeof init.headers === 'object') {
          for (const [k, v] of Object.entries(init.headers)) {
            hdrs[k.toLowerCase()] = String(v);
          }
        }
        const res = await invoke({
          method: init.method || 'GET',
          url,
          headers: hdrs,
          body: init.body
        });
        return {
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode,
          text: async () => res.raw,
          json: async () => res.json
        };
      };

      let resetHandlerCalled = false;
      const unsubReset = authService.registerResetHandler(() => {
        resetHandlerCalled = true;
      });

      await authService.deleteAccount();
      unsubReset();

      assert.equal(resetHandlerCalled, true);
      assert.equal(authService.getCurrentAccount().isGuest, true);
      assert.equal(authService.getAuthState(), 'UNAUTHENTICATED');
      assert.equal(authService.getToken(), null);

      // Sprawdź usunięcie kluczy User A i sesji z urządzenia, przy zachowaniu kluczy User B
      assert.equal(memLocal.getItem('kerykio_learn_auth_token_v3'), null);
      assert.equal(memLocal.getItem('kerykio_learn_account_v3'), null);
      assert.equal(memLocal.getItem('kerykio_learn_device_id_v1'), null);
      assert.equal(memLocal.getItem('kerykio_learn_skipped_onboarding'), null);
      assert.equal(memLocal.getItem(`kerykio_user_${uidA}_profile_v4`), null);
      assert.equal(memLocal.getItem(`kerykio_user_${uidA}_conversations_v4`), null);
      assert.equal(memLocal.getItem(`kerykio_user_${uidA}_settings_v4`), null);
      assert.ok(memLocal.getItem(`kerykio_user_${uidB}_profile_v4`)?.includes('UserB'), 'Dane innego konta B na tym samym urządzeniu muszą zostać nienaruszone');
      assert.equal(memSession.length, 0);
      assert.deepEqual(deletedCaches, ['kerykio-runtime-v1']);

      // Sprawdź trwałe usunięcie po stronie serwera
      const userDirA = path.join(isolatedRoot, 'backend_data', 'users', uidA);
      assert.equal(fs.existsSync(userDirA), false, 'Katalog użytkownika A musi zniknąć z dysku');

      const identityStore = new AccountIdentityStore({
        authDir: path.join(isolatedRoot, 'backend_data', 'auth'),
        usersDir: path.join(isolatedRoot, 'backend_data', 'users')
      });
      assert.equal(identityStore.findUserByAnyIdentifier(uidA), undefined);
      assert.equal(identityStore.findUserByAnyIdentifier(studentIdA), undefined);

      // Stary token musi zostać unieważniony (401)
      const tokenCheck = await invoke({
        method: 'GET',
        url: '/api/user/sync',
        headers: { authorization: `Bearer ${tokenA}`, 'x-kerykio-device-id': devIdA }
      });
      assert.equal(tokenCheck.statusCode, 401);

      // Próba ponownego zalogowania na usunięte konto przez recoveryKey musi się nie powieść
      const restoreDeleted = await invoke({
        method: 'POST',
        url: '/api/auth/restore-uid',
        body: { userId: studentIdA, recoveryKey: recoveryKeyA }
      });
      assert.notEqual(restoreDeleted.statusCode, 200);
      assert.ok(restoreDeleted.statusCode === 404 || restoreDeleted.statusCode === 401);

      // Konto i dane User B w 100% nienaruszone
      const checkB = await invoke({ method: 'GET', url: '/api/user/sync?full=1', headers: hdrB });
      assert.equal(checkB.statusCode, 200);
      assert.equal(checkB.json.data.conversations.length, 1);
      assert.equal(checkB.json.data.conversations[0].id, 'keep-conv-b');
      assert.equal(checkB.json.data.profile.preferredName, 'KontoNienaruszoneB');
    } finally {
      (globalThis as any).localStorage = origLocalStorage;
      (globalThis as any).sessionStorage = origSessionStorage;
      (globalThis as any).caches = origCaches;
      (globalThis as any).fetch = origFetch;
    }
  });

  it('Funkcja 3 & 4 (klient + 2 urządzenia + odporność na błędy i równoczesne żądania)', async () => {
    const { invoke } = createPluginHarness();

    const createAcc = await invoke({
      method: 'POST',
      url: '/api/auth/activate-uid',
      body: { preferredName: 'MultiDevUser' }
    });
    assert.equal(createAcc.statusCode, 200);
    const uid = createAcc.json.user.id;
    const studentId = createAcc.json.user.uniqueStudentId;
    const token = createAcc.json.token;
    const dev1 = createAcc.json.deviceId;
    const dev2 = 'dev_second_998877665544';
    const hdr1 = { authorization: `Bearer ${token}`, 'x-kerykio-device-id': dev1 };

    // Dodaj dane edukacyjne, parowanie QR i limit plików
    await invoke({
      method: 'POST',
      url: '/api/user/sync',
      headers: hdr1,
      body: {
        profile: { preferredName: 'MultiDevUser', subjects: ['Matematyka'] },
        conversations: [{ id: 'c-md-1', title: 'Czat 1', type: 'chat', messages: [] }],
        flashcards: [{ id: 'f-md-1', title: 'Talia 1', cards: [{ id: 'card-md-1', front: 'A', back: 'B' }] }],
        memories: [{ id: 'm-md-1', content: 'Lubię geometrię', category: 'goal' }]
      }
    });
    const pairingRes = await invoke({ method: 'POST', url: '/api/auth/pairing/create', headers: hdr1, body: {} });
    assert.ok(pairingRes.statusCode === 200 || pairingRes.statusCode === 201);
    const quotaRes = await invoke({
      method: 'POST',
      url: '/api/files/record-generation',
      headers: hdr1,
      body: { fileId: 'file_md_1', type: 'pdf', title: 'Notatka PDF' }
    });
    assert.equal(quotaRes.statusCode, 200);

    const origLocalStorage = (globalThis as any).localStorage;
    const origSessionStorage = (globalThis as any).sessionStorage;
    const origCaches = (globalThis as any).caches;
    const origFetch = (globalThis as any).fetch;
    const memLocal = createMemoryStorage();
    const memSession = createMemoryStorage();
    (globalThis as any).localStorage = memLocal;
    (globalThis as any).sessionStorage = memSession;
    (globalThis as any).caches = {
      keys: async () => ['kerykio-test-cache'],
      delete: async () => true
    };

    try {
      const { authService } = await import('../src/services/authService.ts');
      const { userCloudSyncService } = await import('../src/services/userCloudSyncService.ts');

      (authService as any).token = token;
      (authService as any).deviceId = dev1;
      (authService as any).currentAccount = {
        id: uid,
        uniqueStudentId: studentId,
        isGuest: false,
        name: 'MultiDevUser',
        createdAt: new Date().toISOString()
      };
      (authService as any).authState = 'AUTHENTICATED';

      memLocal.setItem('external_unrelated_app_key', 'keep_me_intact');
      memLocal.setItem(`kerykio_user_${uid}_conversations_v4`, JSON.stringify([{ id: 'c-md-1' }]));
      memLocal.setItem(`kerykio_user_${uid}_decks_v5`, JSON.stringify([{ id: 'f-md-1' }]));
      memLocal.setItem(`kerykio_user_${uid}_memories_v3`, JSON.stringify([{ id: 'm-md-1' }]));

      // Symulacja błędu sieciowego przy Funkcji 3 -> nie czyści danych lokalnych i rzuca błąd
      (globalThis as any).fetch = async () => {
        throw new TypeError('Failed to fetch');
      };
      await assert.rejects(() => userCloudSyncService.resetAccountEducationalData(), /Failed to fetch/);
      assert.ok(memLocal.getItem(`kerykio_user_${uid}_conversations_v4`), 'Błąd sieciowy nie może wyczyścić lokalnego stanu bez potwierdzenia');

      // Podłącz prawdziwy plugin backendu
      (globalThis as any).fetch = async (url: string, init: any = {}) => {
        const hdrs: Record<string, string> = {};
        if (init.headers && typeof init.headers === 'object') {
          for (const [k, v] of Object.entries(init.headers)) {
            hdrs[k.toLowerCase()] = String(v);
          }
        }
        const res = await invoke({ method: init.method || 'GET', url, headers: hdrs, body: init.body });
        return {
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode,
          text: async () => res.raw,
          json: async () => res.json
        };
      };

      // Wykonaj Funkcję 3 przez klienta
      const clearResult = await userCloudSyncService.resetAccountEducationalData();
      assert.ok(clearResult.revision > 1);
      assert.equal(memLocal.getItem(`kerykio_user_${uid}_conversations_v4`), null);
      assert.equal(memLocal.getItem(`kerykio_user_${uid}_decks_v5`), null);
      assert.equal(memLocal.getItem(`kerykio_user_${uid}_memories_v3`), null);
      assert.equal(authService.getCurrentAccount().id, uid, 'Funkcja 3 zachowuje sesję konta');
      assert.equal(memLocal.getItem('external_unrelated_app_key'), 'keep_me_intact');

      // Symulacja 2. urządzenia posiadającego stare dane w localStorage sprzed resetu
      (authService as any).deviceId = dev2;
      memLocal.setItem(`kerykio_user_${uid}_conversations_v4`, JSON.stringify([{ id: 'c-md-1' }]));
      (userCloudSyncService as any).lastClearedRevHandled = 0;
      (userCloudSyncService as any).lastConfirmedRevision = 1;
      await userCloudSyncService.hydrateFromBackend(uid, { force: true });
      assert.equal(
        memLocal.getItem(`kerykio_user_${uid}_conversations_v4`),
        null,
        'Drugie urządzenie musi automatycznie wyczyścić stare dane po otrzymaniu nowej rewizji z resetem'
      );

      // Równoczesne wywołania clear + sprawdzenie, że po równoległym deleteAccount i sync katalog konta nie wraca
      const [clearCon1, clearCon2] = await Promise.all([
        invoke({ method: 'POST', url: '/api/user/data/clear', headers: hdr1 }),
        invoke({ method: 'POST', url: '/api/user/data/clear', headers: hdr1 })
      ]);
      assert.equal(clearCon1.statusCode, 200);
      assert.equal(clearCon2.statusCode, 200);

      const [delRace, syncRace] = await Promise.all([
        invoke({ method: 'DELETE', url: '/api/auth/account', headers: hdr1 }),
        invoke({
          method: 'POST',
          url: '/api/user/sync',
          headers: hdr1,
          body: { conversations: [{ id: 'zombie-conv', title: 'Zombie', type: 'chat', messages: [] }] }
        })
      ]);
      assert.equal(delRace.statusCode, 200);
      assert.ok(syncRace.statusCode === 200 || syncRace.statusCode === 401);

      const userDir = path.join(isolatedRoot, 'backend_data', 'users', uid);
      assert.equal(fs.existsSync(userDir), false, 'Katalog usuniętego konta nie może zostać odtworzony na dysku');

      // Sprawdź usunięcie parowań QR oraz limitów plików na dysku
      const { DevicePairingStore } = await import('../src/server/devicePairingStore.ts');
      const { AccountIdentityStore: IdStore } = await import('../src/server/accountIdentityStore.ts');
      const pairingCheckStore = new DevicePairingStore({
        authDir: path.join(isolatedRoot, 'backend_data', 'auth'),
        identityStore: new IdStore({
          authDir: path.join(isolatedRoot, 'backend_data', 'auth'),
          usersDir: path.join(isolatedRoot, 'backend_data', 'users')
        })
      });
      assert.equal(pairingCheckStore.purgeAccountPairings(uid), 0);

      const quotasFile = path.join(isolatedRoot, 'backend_data', 'file_quotas.json');
      if (fs.existsSync(quotasFile)) {
        const quotas = JSON.parse(fs.readFileSync(quotasFile, 'utf8'));
        assert.equal(quotas[uid], undefined);
        assert.equal(quotas[`user:${uid}`], undefined);
      }
      assert.equal(memLocal.getItem('external_unrelated_app_key'), 'keep_me_intact');
    } finally {
      (globalThis as any).localStorage = origLocalStorage;
      (globalThis as any).sessionStorage = origSessionStorage;
      (globalThis as any).caches = origCaches;
      (globalThis as any).fetch = origFetch;
    }
  });
});
