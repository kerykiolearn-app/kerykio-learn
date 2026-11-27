import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import { AccountSyncBroker } from '../src/server/accountSyncBroker.ts';
import { generateUniqueStudentId } from '../src/utils/userIdentity.ts';

class MockSseResponse extends EventEmitter {
  public statusCode = 0;
  public headers: Record<string, string | string[]> = {};
  public chunks: string[] = [];
  public ended = false;
  public writableEnded = false;

  public setHeader(name: string, value: string | string[]) {
    this.headers[name.toLowerCase()] = value;
  }

  public writeHead(status: number, headers?: Record<string, string>) {
    this.statusCode = status;
    if (headers) {
      for (const [k, v] of Object.entries(headers)) {
        this.headers[k.toLowerCase()] = v;
      }
    }
  }

  public write(chunk: string | Buffer): boolean {
    this.chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
    return true;
  }

  public end(chunk?: string | Buffer) {
    if (chunk) this.write(chunk);
    this.ended = true;
    this.writableEnded = true;
    this.emit('close');
  }
}

class MockIncomingMessage extends EventEmitter {
  public socket = { setTimeout: () => {} };
}

function createTempServerEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage3-'));
  const authDir = path.join(root, 'auth');
  const usersDir = path.join(root, 'users');
  const identityStore = new AccountIdentityStore({ authDir, usersDir });
  const broker = new AccountSyncBroker();
  const accountStore = new CanonicalAccountStore({
    identityStore,
    onAccountCommit: (event) => broker.publishAccountChange(event)
  });
  return { root, identityStore, accountStore, broker };
}

test('Stage 3 Server — AccountSyncBroker + CanonicalAccountStore SSE journal & revocation', async (t) => {
  await t.test('Commits emit account_sync frames, record bounded journal catch-up, and enforce targeted session_revoked', () => {
    const { root, identityStore, accountStore, broker } = createTempServerEnv();
    try {
      const uid = generateUniqueStudentId();
      const created = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        userId: uid,
        preferredName: 'Marek',
        deviceId: 'dev_laptop_111111111111'
      });
      assert.equal(created.success, true);
      const accountId = created.user!.id;

      // Seed rev 1 before Device B connects
      const r1 = accountStore.patchAccountData(
        accountId,
        { flashcards: [{ id: 'fc-1', title: 'Elektromagnetyzm' }] },
        { deviceId: 'dev_laptop_111111111111' }
      );
      assert.equal(r1.revision, 1);

      // Device B subscribes after rev 1 and rev 2 were already committed on rev 1 -> catch-up after rev 1
      const r2pre = accountStore.patchAccountData(
        accountId,
        { flashcards: [{ id: 'fc-1', title: 'Elektromagnetyzm' }, { id: 'fc-2', title: 'Optyka' }] },
        { deviceId: 'dev_laptop_111111111111' }
      );
      assert.equal(r2pre.revision, 2);

      // Device B subscribes claiming it last saw revision 1 while current is 2 -> needsCatchup: true
      const reqB = new MockIncomingMessage();
      const resB = new MockSseResponse();
      broker.subscribe(reqB as any, resB as any, {
        accountId,
        deviceId: 'dev_phone_222222222222',
        sinceRevision: 1,
        currentRevision: r2pre.revision,
        currentUpdatedAt: r2pre.updatedAt
      });

      assert.equal(resB.statusCode, 200);
      assert.equal(resB.headers['content-type'], 'text/event-stream; charset=utf-8');
      assert.equal(broker.getActiveSubscriberCount(accountId), 1);

      const initialText = resB.chunks.join('');
      assert.ok(initialText.includes('event: connected'));
      assert.ok(initialText.includes('"needsCatchup":true'));
      assert.ok(initialText.includes('"revision":2'));

      // Device A saves rev 3 -> broker broadcasts account_sync to Device B
      resB.chunks.length = 0;
      const r3 = accountStore.patchAccountData(
        accountId,
        { learningPlans: [{ id: 'plan-1', title: 'Fizyka rozszerzona' }] },
        { deviceId: 'dev_laptop_111111111111' }
      );
      assert.equal(r3.revision, 3);

      const syncFrame = resB.chunks.join('');
      assert.ok(syncFrame.includes('id: 3'));
      assert.ok(syncFrame.includes('event: account_sync'));
      assert.ok(syncFrame.includes('"originDeviceId":"dev_laptop_111111111111"'));
      assert.ok(syncFrame.includes('"learningPlans"'));

      // Journal lookup after rev 2 returns rev 3 commit summary
      const missed = broker.getJournalSince(accountId, 2);
      assert.equal(missed.hasUpdates, true);
      assert.equal(missed.latestRevision, 3);
      assert.deepEqual(missed.changedCollections, ['learningPlans']);
      assert.equal(missed.events.length, 1);
      assert.equal(missed.events[0].revision, 3);
      assert.deepEqual(missed.events[0].collections, ['learningPlans']);

      // Device A connects too so we verify targeted device revocation
      const reqA = new MockIncomingMessage();
      const resA = new MockSseResponse();
      broker.subscribe(reqA as any, resA as any, {
        accountId,
        deviceId: 'dev_laptop_111111111111',
        sinceRevision: 3,
        currentRevision: 3,
        currentUpdatedAt: r3.updatedAt
      });
      assert.equal(broker.getActiveSubscriberCount(accountId), 2);

      // Revoke ONLY Device B
      broker.publishSessionRevoked({
        accountId,
        targetDeviceId: 'dev_phone_222222222222',
        reason: 'device_revoked'
      });

      assert.equal(resB.ended, true);
      assert.ok(resB.chunks.join('').includes('event: session_revoked'));
      assert.equal(resA.ended, false);
      assert.equal(broker.getActiveSubscriberCount(accountId), 1);

      // Simulate client disconnect of Device A -> active subscribers drop to 0
      reqA.emit('close');
      assert.equal(broker.getActiveSubscriberCount(accountId), 0);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

// Minimal browser environment shim installed BEFORE dynamically importing client singletons
function installBrowserTestShims() {
  const store = new Map<string, string>();
  const windowListeners = new Map<string, Set<Function>>();
  const docListeners = new Map<string, Set<Function>>();
  let cookieJar = '';

  const localStorageShim = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(String(k), String(v));
    },
    removeItem: (k: string) => {
      store.delete(String(k));
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    }
  };

  const windowShim = {
    location: { origin: 'http://localhost:5173', href: 'http://localhost:5173/' },
    addEventListener: (type: string, fn: Function) => {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: Function) => {
      windowListeners.get(type)?.delete(fn);
    },
    dispatchEvent: (ev: { type: string }) => {
      for (const fn of Array.from(windowListeners.get(ev.type) || [])) {
        fn(ev);
      }
      return true;
    },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis)
  };

  const documentShim = {
    visibilityState: 'visible',
    get cookie() {
      return cookieJar;
    },
    set cookie(val: string) {
      if (val.includes('max-age=0')) {
        const name = val.split('=')[0].trim();
        cookieJar = cookieJar
          .split(';')
          .map((s) => s.trim())
          .filter((s) => s && !s.startsWith(`${name}=`))
          .join('; ');
      } else {
        const kv = val.split(';')[0].trim();
        const name = kv.split('=')[0].trim();
        const kept = cookieJar
          .split(';')
          .map((s) => s.trim())
          .filter((s) => s && !s.startsWith(`${name}=`));
        kept.push(kv);
        cookieJar = kept.join('; ');
      }
    },
    addEventListener: (type: string, fn: Function) => {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: Function) => {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent: (ev: { type: string }) => {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) {
        fn(ev);
      }
      return true;
    }
  };

  const navigatorState = { onLine: true };

  class MockEventSource {
    public static instances: MockEventSource[] = [];
    public url: string;
    public withCredentials: boolean;
    public readyState = 0; // CONNECTING
    public closed = false;
    private listeners = new Map<string, Set<Function>>();
    public onerror: ((ev?: any) => void) | null = null;
    public onopen: ((ev?: any) => void) | null = null;

    constructor(url: string, init?: { withCredentials?: boolean }) {
      this.url = url;
      this.withCredentials = Boolean(init?.withCredentials);
      MockEventSource.instances.push(this);
    }

    public addEventListener(type: string, fn: Function) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)!.add(fn);
    }

    public removeEventListener(type: string, fn: Function) {
      this.listeners.get(type)?.delete(fn);
    }

    public close() {
      this.readyState = 2;
      this.closed = true;
    }

    public emitEvent(type: string, payload: unknown) {
      if (this.closed) return;
      this.readyState = 1;
      const ev = { data: JSON.stringify(payload) };
      for (const fn of Array.from(this.listeners.get(type) || [])) {
        fn(ev);
      }
    }

    public emitError() {
      if (this.closed) return;
      if (this.onerror) this.onerror({});
    }
  }

  Object.defineProperty(globalThis, 'localStorage', { value: localStorageShim, configurable: true });
  Object.defineProperty(globalThis, 'window', { value: windowShim, configurable: true });
  Object.defineProperty(globalThis, 'document', { value: documentShim, configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: navigatorState, configurable: true });
  Object.defineProperty(globalThis, 'EventSource', { value: MockEventSource, configurable: true });

  return {
    store,
    windowShim,
    navigatorState,
    MockEventSource
  };
}

test('Stage 3 Client — UserCloudSyncService continuous bidirectional sync, honest pending/offline status & isolation', async (t) => {
  const shims = installBrowserTestShims();

  let serverRevision = 1;
  let postDelayResolver: (() => void) | null = null;
  let holdNextPost = false;
  let failNextPost = false;
  let fetchCalls: Array<{ url: string; method: string; body?: any }> = [];
  let serverFlashcards: any[] = [{ id: 'fc-init', title: 'Początkowe fiszki' }];

  (globalThis as any).fetch = async (input: string, init?: RequestInit) => {
    const url = String(input);
    const method = String(init?.method || 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    fetchCalls.push({ url, method, body });

    if (url.startsWith('/api/auth/activate-uid')) {
      return new Response(
        JSON.stringify({
          success: true,
          isNewAccount: true,
          token: 'tok_stage3_test',
          deviceId: 'dev_desktop_stage3',
          recoveryKey: 'AAAA-BBBB-CCCC',
          user: {
            id: 'usr_stage3_account',
            uniqueStudentId: 'KL-UID-STG3-0001',
            deviceId: 'dev_desktop_stage3',
            hasRecoveryKey: true,
            name: 'Kasia',
            createdAt: '2026-11-15T10:00:00.000Z'
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('/api/auth/logout')) {
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }

    if (url.startsWith('/api/user/sync') && method === 'GET') {
      const parsed = new URL(url, 'http://localhost:5173');
      const since = Number(parsed.searchParams.get('sinceRevision') || 'NaN');
      if (!Number.isNaN(since) && since >= serverRevision && parsed.searchParams.get('full') !== '1') {
        return new Response(
          JSON.stringify({
            success: true,
            unchanged: true,
            accountId: 'usr_stage3_account',
            revision: serverRevision,
            updatedAt: new Date().toISOString()
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            accountId: 'usr_stage3_account',
            uniqueStudentId: 'KL-UID-STG3-0001',
            revision: serverRevision,
            updatedAt: new Date().toISOString(),
            flashcards: serverFlashcards,
            studyPlans: [],
            events: []
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('/api/user/sync') && method === 'POST') {
      if (holdNextPost) {
        holdNextPost = false;
        await new Promise<void>((resolve) => {
          postDelayResolver = resolve;
        });
      }
      if (failNextPost) {
        failNextPost = false;
        return new Response(JSON.stringify({ success: false, error: 'Simulated transient 500' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      serverRevision += 1;
      if (Array.isArray(body?.flashcards)) {
        serverFlashcards = body.flashcards;
      }
      return new Response(
        JSON.stringify({
          success: true,
          revision: serverRevision,
          updatedAt: new Date().toISOString()
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ success: true }), { status: 200 });
  };

  const { authService } = await import('../src/services/authService.ts');
  const { UserCloudSyncService } = await import('../src/services/userCloudSyncService.ts');

  await t.test('Guest mode stays completely isolated (no SSE or /api/user/sync traffic)', async () => {
    const sync = new UserCloudSyncService();
    try {
      fetchCalls = [];
      shims.MockEventSource.instances = [];
      sync.init();
      sync.markDirty('flashcards', { immediate: true });
      await new Promise((r) => setTimeout(r, 20));

      assert.equal(shims.MockEventSource.instances.length, 0);
      assert.equal(fetchCalls.filter((c) => c.url.includes('/api/user/sync')).length, 0);
      assert.equal(sync.getStatus().isAuthenticated, false);
    } finally {
      sync.destroy();
    }
  });

  await t.test('Authenticated account opens SSE, preserves pending during mid-flight edits, handles offline->online, prevents own-device loops, applies remote updates & stops on logout', async () => {
    const sync = new UserCloudSyncService();
    let localFlashcards = [{ id: 'fc-local-1', title: 'Lokalna fiszka' }];
    const appliedRemotePayloads: any[] = [];

    const unregister = sync.registerSyncAdapter({
      key: 'flashcards',
      collectLocal: () => localFlashcards,
      applyRemote: (data) => {
        appliedRemotePayloads.push(data);
        if (Array.isArray(data?.flashcards)) {
          localFlashcards = data.flashcards;
        }
      }
    });

    try {
      shims.MockEventSource.instances = [];
      fetchCalls = [];
      sync.init();

      // Activate account -> switches out of guest mode
      const act = await authService.activateUserIdSession({
        preferredName: 'Kasia'
      });
      assert.equal(act.success, true);

      // Wait briefly for initial SSE + initial hydrate
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(shims.MockEventSource.instances.length, 1);
      const sse = shims.MockEventSource.instances[0];
      assert.ok(sse.url.includes('/api/user/sync/stream'));

      // Acknowledge SSE connected at serverRevision=1
      sse.emitEvent('connected', {
        accountId: 'usr_stage3_account',
        revision: serverRevision,
        needsCatchup: false
      });

      // 1) Honest status during in-flight upload + concurrent edit
      holdNextPost = true;
      localFlashcards = [{ id: 'fc-local-1', title: 'Edycja 1' }];
      sync.markDirty('flashcards', { immediate: true });
      await new Promise((r) => setTimeout(r, 15));

      const midStatus = sync.getStatus();
      assert.notEqual(midStatus.syncState, 'synced');

      // User performs another edit WHILE the first POST is still in-flight
      localFlashcards = [{ id: 'fc-local-2', title: 'Edycja 2 podczas wysyłki' }];
      sync.markDirty('flashcards');

      // Finish the first POST
      assert.ok(postDelayResolver);
      postDelayResolver!();
      postDelayResolver = null;
      await new Promise((r) => setTimeout(r, 20));

      // Because dirtySeq > snapshotSeq, status MUST still show pending rather than falsely 'synced'
      const afterFirstCommit = sync.getStatus();
      assert.equal(afterFirstCommit.syncState, 'pending');
      assert.ok(afterFirstCommit.pendingCount >= 1);

      // Force flush of the remaining second edit -> now confirmed synced
      await sync.forceSyncNow();
      const confirmedStatus = sync.getStatus();
      assert.equal(confirmedStatus.syncState, 'synced');
      assert.equal(confirmedStatus.pendingCount, 0);
      assert.ok(confirmedStatus.lastSyncedAt);

      // 2) Loop prevention: own-device SSE echo for current serverRevision does NOT trigger GET /api/user/sync
      const getsBeforeEcho = fetchCalls.filter((c) => c.url.startsWith('/api/user/sync') && !c.url.includes('/stream') && c.method === 'GET').length;
      sse.emitEvent('account_sync', {
        accountId: 'usr_stage3_account',
        revision: serverRevision,
        originDeviceId: 'dev_desktop_stage3',
        collections: ['flashcards']
      });
      await new Promise((r) => setTimeout(r, 20));
      const getsAfterEcho = fetchCalls.filter((c) => c.url.startsWith('/api/user/sync') && !c.url.includes('/stream') && c.method === 'GET').length;
      assert.equal(getsAfterEcho, getsBeforeEcho, 'Own-device echo must not trigger pull loop');

      // 3) Cross-device push: SSE account_sync from phone MUST pull newer data and invoke adapter.applyRemote
      serverRevision += 1;
      serverFlashcards = [{ id: 'fc-from-phone', title: 'Fiszka z telefonu' }];
      sse.emitEvent('account_sync', {
        accountId: 'usr_stage3_account',
        revision: serverRevision,
        originDeviceId: 'dev_phone_remote',
        collections: ['flashcards']
      });
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(localFlashcards[0]?.id, 'fc-from-phone');
      assert.ok(appliedRemotePayloads.length >= 1);

      // 4) Offline buffering & automatic recovery when returning online
      shims.navigatorState.onLine = false;
      shims.windowShim.dispatchEvent({ type: 'offline' });
      localFlashcards = [{ id: 'fc-offline', title: 'Stworzone offline' }];
      sync.markDirty('flashcards', { immediate: true });
      await new Promise((r) => setTimeout(r, 20));

      const offlineStatus = sync.getStatus();
      assert.equal(offlineStatus.syncState, 'offline');
      assert.equal(offlineStatus.pendingCount, 1);

      // Return online -> auto flush confirms commit on server
      shims.navigatorState.onLine = true;
      shims.windowShim.dispatchEvent({ type: 'online' });
      await new Promise((r) => setTimeout(r, 40));

      const recoveredStatus = sync.getStatus();
      assert.equal(recoveredStatus.syncState, 'synced');
      assert.equal(recoveredStatus.pendingCount, 0);
      assert.equal(serverFlashcards[0]?.id, 'fc-offline');

      // 5) Retry safety on transient server 500 error preserves pending queue
      failNextPost = true;
      localFlashcards = [{ id: 'fc-retry', title: 'Próba ponowna' }];
      sync.markDirty('flashcards', { immediate: true });
      await new Promise((r) => setTimeout(r, 30));

      const errStatus = sync.getStatus();
      assert.equal(errStatus.syncState, 'error');
      assert.ok(errStatus.pendingCount >= 1);

      await sync.forceSyncNow();
      assert.equal(sync.getStatus().syncState, 'synced');
      assert.equal(serverFlashcards[0]?.id, 'fc-retry');

      // 6) Logout closes SSE stream and clears pending queue
      await authService.logout();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(sse.closed, true);
      assert.equal(sync.getStatus().isAuthenticated, false);
      assert.equal(sync.getStatus().pendingCount, 0);
    } finally {
      unregister();
      sync.destroy();
    }
  });
});
