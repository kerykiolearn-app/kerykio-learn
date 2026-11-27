import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    }
  };
}

const memStorage = createMemoryStorage();
(globalThis as any).localStorage = memStorage;
(globalThis as any).sessionStorage = createMemoryStorage();
const mockNavigator = { onLine: true, userAgent: 'Stage5ConflictTest/1.0' };
Object.defineProperty(globalThis, 'navigator', {
  value: mockNavigator,
  configurable: true,
  writable: true
});
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = {
    location: { origin: 'http://localhost:5173', hostname: 'localhost', pathname: '/', search: '' },
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true
  };
}

import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import { mergeUserCloudSyncPayload, mergeLearningPlans } from '../src/utils/statisticsRange.ts';
import {
  mergeAccountProfiles,
  mergeFlashcardDecks,
  resolveDeletedIdsForCollection
} from '../src/utils/accountSyncMerge.ts';
import { generateUniqueStudentId } from '../src/utils/userIdentity.ts';

function createTempStores() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage5-'));
  const authDir = path.join(root, 'auth');
  const usersDir = path.join(root, 'users');
  const identityStore = new AccountIdentityStore({ authDir, usersDir });
  const accountStore = new CanonicalAccountStore({ identityStore });
  return { root, identityStore, accountStore };
}

test('Stage 5: Backend idempotent retry, tombstones, non-clock-skew conflicts & durable client outbox', async (t) => {
  await t.test('1. Idempotent retry with mutationId returns committed revision without double commit', () => {
    const { root, identityStore, accountStore } = createTempStores();
    try {
      const uid = generateUniqueStudentId('Stage5');
      identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        requestedStudentId: uid,
        preferredName: 'Kasia'
      });

      const firstBody = {
        flashcards: [
          {
            id: 'deck-1',
            title: 'Biologia',
            cards: [{ id: 'c1', front: 'ATP', back: 'Energia' }],
            updatedAt: '2026-11-15T10:00:00Z'
          }
        ]
      };
      const existing0 = accountStore.loadAccountData(uid);
      const merged1 = mergeUserCloudSyncPayload(uid, existing0, firstBody, '2026-11-15T10:00:01Z', {
        deviceId: 'dev_a',
        nextRevision: (existing0.revision || 0) + 1
      });
      const rec1 = accountStore.saveAccountData(uid, merged1, {
        deviceId: 'dev_a',
        mutationId: 'mut_retry_001',
        touchedCollections: ['flashcards']
      });
      assert.equal(rec1.revision, 1);

      const duplicateHit = accountStore.findCommittedMutation(uid, 'mut_retry_001');
      assert.ok(duplicateHit, 'Committed mutation must be recorded for idempotency');
      assert.equal(duplicateHit.mutationId, 'mut_retry_001');
      assert.equal(duplicateHit.revision, 1);
      assert.equal(accountStore.loadAccountData(uid).revision, 1, 'Retry deduplication must not bump revision again');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await t.test('2. Concurrent conflict resolution protects committed server scalars despite skewed device clock and merges additive progress', () => {
    const { root, identityStore, accountStore } = createTempStores();
    try {
      const uid = generateUniqueStudentId('Conflict');
      identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        requestedStudentId: uid,
        preferredName: 'Michal'
      });

      const base = mergeUserCloudSyncPayload(
        uid,
        accountStore.loadAccountData(uid),
        {
          profile: { name: 'Michal', schoolLevel: 'Liceum', updatedAt: '2026-11-15T10:00:00Z' },
          learningPlans: [
            {
              id: 'plan-1',
              subject: 'Matematyka',
              topic: 'Funkcje',
              steps: ['s1', 's2', 's3'],
              completedSteps: [0],
              createdAt: '2026-11-15T10:00:00Z',
              updatedAt: '2026-11-15T10:00:00Z'
            }
          ],
          flashcards: [
            {
              id: 'deck-1',
              title: 'Wzory',
              cards: [{ id: 'c1', front: 'a^2-b^2', back: '(a-b)(a+b)', mastered: false }],
              updatedAt: '2026-11-15T10:00:00Z'
            }
          ]
        },
        '2026-11-15T10:00:00Z',
        { deviceId: 'dev_a', nextRevision: 1 }
      );
      accountStore.saveAccountData(uid, base, {
        deviceId: 'dev_a',
        touchedCollections: ['profile', 'learningPlans', 'flashcards']
      });

      const rev2Data = mergeUserCloudSyncPayload(
        uid,
        accountStore.loadAccountData(uid),
        {
          baseRevision: 1,
          baseCollectionRevisions: base.collectionRevisions,
          profile: { name: 'Michal K.', schoolLevel: 'Studia', updatedAt: '2026-11-15T10:05:00Z' },
          learningPlans: [
            {
              id: 'plan-1',
              subject: 'Matematyka',
              topic: 'Funkcje',
              steps: ['s1', 's2', 's3'],
              completedSteps: [0, 1],
              createdAt: '2026-11-15T10:00:00Z',
              updatedAt: '2026-11-15T10:05:00Z'
            }
          ]
        },
        '2026-11-15T10:05:00Z',
        { deviceId: 'dev_a', nextRevision: 2 }
      );
      accountStore.saveAccountData(uid, rev2Data, {
        deviceId: 'dev_a',
        touchedCollections: ['profile', 'learningPlans']
      });

      // Device B offline since rev 1 with clock skewed +1h ahead pushes stale conflicting profile + step 2
      const conflicts: any[] = [];
      const rev3Data = mergeUserCloudSyncPayload(
        uid,
        accountStore.loadAccountData(uid),
        {
          baseRevision: 1,
          baseCollectionRevisions: { ...base.collectionRevisions },
          profile: { name: 'Stary Lokalny', schoolLevel: 'Podstawowa', updatedAt: '2026-11-15T11:30:00Z' },
          learningPlans: [
            {
              id: 'plan-1',
              subject: 'Matematyka',
              topic: 'Funkcje',
              steps: ['s1', 's2', 's3'],
              completedSteps: [0, 2],
              createdAt: '2026-11-15T10:00:00Z',
              updatedAt: '2026-11-15T11:30:00Z'
            }
          ]
        },
        '2026-11-15T10:06:00Z',
        { deviceId: 'dev_b', nextRevision: 3, outConflicts: conflicts }
      );

      assert.equal(rev3Data.profile.name, 'Michal K.');
      assert.equal(rev3Data.profile.schoolLevel, 'Studia');
      assert.deepEqual(rev3Data.learningPlans[0].completedSteps, [0, 1, 2]);
      assert.ok(conflicts.some((c) => c.collection === 'profile' && c.strategy === 'server_revision_reconciled'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await t.test('3. Deletion tombstones prevent stale/offline devices from resurrecting deleted items', () => {
    const { root, identityStore, accountStore } = createTempStores();
    try {
      const uid = generateUniqueStudentId('Tombstone');
      identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        requestedStudentId: uid,
        preferredName: 'Zosia'
      });

      const r1 = mergeUserCloudSyncPayload(
        uid,
        accountStore.loadAccountData(uid),
        {
          flashcards: [
            { id: 'deck-keep', title: 'Keep', cards: [], updatedAt: '2026-11-15T09:00:00Z' },
            { id: 'deck-del', title: 'DeleteMe', cards: [], updatedAt: '2026-11-15T09:00:00Z' }
          ],
          customSubjects: ['Biologia', 'Astronomia']
        },
        '2026-11-15T09:00:00Z',
        { deviceId: 'dev_a', nextRevision: 1 }
      );
      accountStore.saveAccountData(uid, r1, {
        deviceId: 'dev_a',
        touchedCollections: ['flashcards', 'customSubjects']
      });

      const r2 = mergeUserCloudSyncPayload(
        uid,
        accountStore.loadAccountData(uid),
        {
          baseRevision: 1,
          baseCollectionRevisions: r1.collectionRevisions,
          flashcards: [{ id: 'deck-keep', title: 'Keep', cards: [], updatedAt: '2026-11-15T09:00:00Z' }],
          customSubjects: ['Biologia'],
          deletions: {
            flashcards: ['deck-del'],
            customSubjects: ['Astronomia']
          }
        },
        '2026-11-15T09:05:00Z',
        { deviceId: 'dev_a', nextRevision: 2 }
      );
      const savedR2 = accountStore.saveAccountData(uid, r2, {
        deviceId: 'dev_a',
        touchedCollections: ['flashcards', 'customSubjects']
      });

      assert.equal(r2.flashcards.length, 1);
      assert.ok(r2.tombstones?.flashcards?.some((e: any) => e.id === 'deck-del'));
      assert.ok(r2.tombstones?.customSubjects?.some((e: any) => e.id === 'astronomia'));

      const conflicts: any[] = [];
      const r3 = mergeUserCloudSyncPayload(
        uid,
        accountStore.loadAccountData(uid),
        {
          baseRevision: 1,
          baseCollectionRevisions: { ...r1.collectionRevisions },
          flashcards: [
            { id: 'deck-keep', title: 'Keep', cards: [], updatedAt: '2026-11-15T09:00:00Z' },
            { id: 'deck-del', title: 'DeleteMe', cards: [], updatedAt: '2026-11-15T09:02:00Z' },
            { id: 'deck-new', title: 'AddedOffline', cards: [], updatedAt: '2026-11-15T09:06:00Z' }
          ],
          customSubjects: ['Biologia', 'Astronomia', 'Robotyka']
        },
        '2026-11-15T09:10:00Z',
        { deviceId: 'dev_b', nextRevision: 3, outConflicts: conflicts }
      );

      const idsAfter = r3.flashcards.map((d: any) => d.id);
      assert.ok(idsAfter.includes('deck-keep'));
      assert.ok(idsAfter.includes('deck-new'));
      assert.ok(!idsAfter.includes('deck-del'), 'Stale device must NOT resurrect tombstoned deck');
      assert.ok(r3.customSubjects.includes('Robotyka'));
      assert.ok(!r3.customSubjects.some((s: string) => s.toLowerCase() === 'astronomia'));
      assert.ok(conflicts.some((c) => c.collection === 'flashcards' && c.strategy === 'server_revision_reconciled'));

      const pullDeleted = resolveDeletedIdsForCollection(
        undefined,
        savedR2.tombstones?.flashcards,
        r1.collectionRevisions.flashcards
      );
      assert.ok(pullDeleted.has('deck-del'));
      const nonStaleReAdd = resolveDeletedIdsForCollection(
        [{ id: 'deck-del', updatedAt: '2026-11-15T09:06:00Z' }],
        savedR2.tombstones?.flashcards,
        savedR2.collectionRevisions?.flashcards || 2,
        undefined,
        (d) => d.id,
        (d) => Date.parse(d.updatedAt)
      );
      assert.ok(!nonStaleReAdd.has('deck-del'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await t.test('4. Client outbox survives simulated reload offline, prevents pre-flush deletion resurrection, tracks per-key mid-flight dirty edits, deduplicates retries, and isolates Non-Personalized Mode', async () => {
    memStorage.clear();

    const { authService } = await import('../src/services/authService.ts');
    const { isExplicitlyNonPersonalized, setSessionMode } = await import('../src/services/modeIsolation.ts');
    const { profileService } = await import('../src/services/profileService.ts');
    const { ecosystemService } = await import('../src/services/ecosystemService.ts');
    const { goalService } = await import('../src/services/goalService.ts');
    const { ensureAccountSyncAdaptersRegistered } = await import('../src/services/accountSyncAdapters.ts');
    const { userCloudSyncService } = await import('../src/services/userCloudSyncService.ts');

    const uid = 'KL-UID-STG5-0001';
    const { root, identityStore, accountStore } = createTempStores();
    identityStore.activateOrLinkUserId({
      authenticatedUserId: null,
      requestedStudentId: uid,
      preferredName: 'Ewa Stage5'
    });

    const seenMutationIds: string[] = [];
    let simulateOfflineNetwork = false;
    let simulateServer500Once = false;
    let holdPostCallback: (() => void) | null = null;
    let holdNextPost = false;

    const originalFetch = globalThis.fetch;
    (globalThis as any).fetch = async (url: string, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.startsWith('/api/auth/activate-uid') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            success: true,
            ok: true,
            user: { id: uid, name: 'Ewa Stage5', role: 'student', isGuest: false },
            account: { id: uid, name: 'Ewa Stage5', role: 'student', isGuest: false },
            token: 'tok_stg5_001',
            device: { deviceId: 'dev_ewa_1', label: 'Chrome Desktop' }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (urlStr.startsWith('/api/auth/session') || urlStr.startsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            authenticated: true,
            user: { id: uid, name: 'Ewa Stage5', role: 'student', isGuest: false },
            account: { id: uid, name: 'Ewa Stage5', role: 'student', isGuest: false }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (simulateOfflineNetwork) {
        throw new TypeError('Failed to fetch (offline)');
      }
      if (urlStr.startsWith('/api/profile') && init?.method === 'POST') {
        const body = init.body ? JSON.parse(String(init.body)) : {};
        return new Response(
          JSON.stringify({
            success: true,
            profile: body.profile || {}
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (urlStr.startsWith('/api/user/sync') && (!init?.method || init.method === 'GET')) {
        const rec = accountStore.loadAccountData(uid);
        return new Response(
          JSON.stringify({
            ok: true,
            revision: rec.revision || 0,
            collectionRevisions: rec.collectionRevisions || {},
            data: rec
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (urlStr.startsWith('/api/user/sync') && init?.method === 'POST') {
        if (holdNextPost) {
          holdNextPost = false;
          await new Promise<void>((resolve) => {
            holdPostCallback = resolve;
          });
        }
        const body = init.body ? JSON.parse(String(init.body)) : {};
        if (typeof body.mutationId === 'string') {
          seenMutationIds.push(body.mutationId);
        }
        if (simulateServer500Once) {
          simulateServer500Once = false;
          return new Response(JSON.stringify({ ok: false }), { status: 500 });
        }
        const existingHit = accountStore.findCommittedMutation(uid, body.mutationId);
        if (existingHit) {
          const rec = accountStore.loadAccountData(uid);
          return new Response(
            JSON.stringify({
              ok: true,
              deduplicated: true,
              revision: rec.revision,
              collectionRevisions: rec.collectionRevisions || {},
              lastSyncedAt: rec.lastSyncedAt,
              data: rec
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        const existing = accountStore.loadAccountData(uid);
        const conflicts: any[] = [];
        const nextRev = (existing.revision || 0) + 1;
        const merged = mergeUserCloudSyncPayload(uid, existing, body, new Date().toISOString(), {
          deviceId: 'dev_ewa_1',
          nextRevision: nextRev,
          outConflicts: conflicts
        });
        const touched = Object.keys(body).filter(
          (k) => !['mutationId', 'baseRevision', 'baseCollectionRevisions', 'deletions'].includes(k)
        );
        if (body.deletions && typeof body.deletions === 'object') {
          for (const k of Object.keys(body.deletions)) {
            if (!touched.includes(k)) touched.push(k);
          }
        }
        const saved = accountStore.saveAccountData(uid, merged, {
          deviceId: 'dev_ewa_1',
          mutationId: body.mutationId,
          touchedCollections: touched as any
        });
        return new Response(
          JSON.stringify({
            ok: true,
            revision: saved.revision,
            collectionRevisions: merged.collectionRevisions || {},
            lastSyncedAt: merged.lastSyncedAt,
            conflictsResolved: conflicts,
            data: saved
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    setSessionMode('personalized');
    const activated = await authService.activateUserIdSession({ userId: uid, preferredName: 'Ewa Stage5' });
    assert.equal(activated.success, true);

    // Seed server with Rev 1 having deck-keep and deck-delete-offline
    const seed = mergeUserCloudSyncPayload(
      uid,
      accountStore.loadAccountData(uid),
      {
        profile: {
          name: 'Ewa Stage5',
          preferredName: 'Ewa Stage5',
          isPersonalized: true,
          onboardingCompleted: true,
          updatedAt: '2026-11-15T10:00:00Z'
        },
        flashcards: [
          { id: 'deck-keep', title: 'Chemia', cards: [], updatedAt: '2026-11-15T10:00:00Z' },
          { id: 'deck-delete-offline', title: 'UsunMnie', cards: [], updatedAt: '2026-11-15T10:00:00Z' }
        ],
        goals: [{ id: 'goal-1', title: 'Cel 1', progress: 20, target: 100, updatedAt: '2026-11-15T10:00:00Z' }]
      },
      '2026-11-15T10:00:00Z',
      { deviceId: 'dev_phone', nextRevision: 1 }
    );
    accountStore.saveAccountData(uid, seed, {
      deviceId: 'dev_phone',
      touchedCollections: ['profile', 'flashcards', 'goals']
    });

    const unregisterAdapters = ensureAccountSyncAdaptersRegistered();
    userCloudSyncService.destroy();
    try {
      userCloudSyncService.init();
      await userCloudSyncService.hydrateFromBackend(uid, { force: true });
      assert.equal(ecosystemService.getDecks().length, 2, `status=${JSON.stringify(userCloudSyncService.getStatus())}`);

      // Go offline!
      mockNavigator.onLine = false;
      (userCloudSyncService as any).status.isOnline = false;
      (userCloudSyncService as any).status.syncState = 'offline';
      simulateOfflineNetwork = true;

      ecosystemService.deleteDeck('deck-delete-offline');
      goalService.createGoal({ title: 'Cel Offline', category: 'study' });
      await new Promise((r) => setTimeout(r, 20));

      const offlineStatus = userCloudSyncService.getStatus();
      assert.equal(offlineStatus.syncState, 'offline');
      assert.ok(offlineStatus.pendingCollections.includes('flashcards'));
      assert.ok(offlineStatus.pendingCollections.includes('goals'));
      assert.ok((offlineStatus.pendingDeletionsCount || 0) >= 1);

      const outboxRaw = memStorage.getItem(`kerykio_user_${uid}_sync_outbox_v1`);
      assert.ok(outboxRaw, 'Durable outbox must be persisted to localStorage');
      const outboxParsed = JSON.parse(outboxRaw!);
      assert.ok(outboxParsed.pendingDeletions.flashcards.includes('deck-delete-offline'));

      // Simulate browser reload while still offline -> destroy + re-init reads persisted outbox
      userCloudSyncService.destroy();
      userCloudSyncService.init();
      await new Promise((r) => setTimeout(r, 30));
      const restoredStatus = userCloudSyncService.getStatus();
      assert.equal(restoredStatus.syncState, 'offline');
      assert.ok(restoredStatus.pendingCollections.includes('flashcards'));
      assert.ok((restoredStatus.pendingDeletionsCount || 0) >= 1);

      // Pre-flush pull on reconnect must NOT resurrect deleted deck
      simulateOfflineNetwork = false;
      mockNavigator.onLine = true;
      (userCloudSyncService as any).status.isOnline = true;
      await userCloudSyncService.hydrateFromBackend(uid, { force: true });
      assert.ok(
        !ecosystemService.getDecks().some((d) => d.id === 'deck-delete-offline'),
        'Pre-flush pull after offline deletion must NEVER resurrect deleted deck'
      );

      // Failed flush (500) preserves exact mutationId on subsequent retry
      simulateServer500Once = true;
      const failOk = await userCloudSyncService.flushSync();
      assert.equal(failOk, false);
      assert.equal(userCloudSyncService.getStatus().syncState, 'error');

      holdNextPost = true;
      const flushPromise = userCloudSyncService.flushSync();
      await new Promise((r) => setTimeout(r, 15));
      await profileService.updateProfile({ schoolField: 'Medycyna' });
      holdPostCallback?.();
      const flushOk = await flushPromise;
      assert.equal(flushOk, true);

      assert.equal(seenMutationIds.length >= 2, true);
      assert.equal(
        seenMutationIds[0],
        seenMutationIds[1],
        'Retry after failed flush must reuse identical mutationId'
      );

      // Direct idempotent replay check on backend returns deduplicated=true without revision bump
      const revBeforeReplay = accountStore.loadAccountData(uid).revision;
      const replayHttp = await fetch('/api/user/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mutationId: seenMutationIds[1], flashcards: [] })
      });
      const replayJson = await replayHttp.json();
      assert.equal(replayJson.deduplicated, true);
      assert.equal(accountStore.loadAccountData(uid).revision, revBeforeReplay);

      // Per-collection dirtyKeySeq check: confirmed collections clear while mid-flight profile stays dirty
      const postFlushStatus = userCloudSyncService.getStatus();
      assert.ok(!postFlushStatus.pendingCollections.includes('flashcards'));
      assert.ok(!postFlushStatus.pendingCollections.includes('goals'));
      assert.ok(postFlushStatus.pendingCollections.includes('profile'));
      assert.equal(postFlushStatus.syncState, 'pending');

      const finalOk = await userCloudSyncService.flushSync();
      assert.equal(finalOk, true);
      assert.equal(userCloudSyncService.getStatus().syncState, 'synced');
      assert.equal(userCloudSyncService.getStatus().pendingCount, 0);

      const serverRecord = accountStore.loadAccountData(uid);
      assert.ok(!serverRecord.flashcards.some((d: any) => d.id === 'deck-delete-offline'));
      assert.ok(serverRecord.tombstones?.flashcards?.some((e: any) => e.id === 'deck-delete-offline'));
      assert.equal(serverRecord.profile.schoolField, 'Medycyna');

      // Merge helper sanity for plans
      const mergedPlans = mergeLearningPlans(
        [{ id: 'p-old', subject: 'Fizyka', topic: 'Optyka', steps: ['1'], completedSteps: [], createdAt: '2026-11-15T09:00:00Z' } as any],
        [],
        { deletedIds: new Set(['p-old']) }
      );
      assert.equal(mergedPlans.length, 0);

      // Non-Personalized Mode isolation check
      setSessionMode('non_personalized');
      assert.equal(isExplicitlyNonPersonalized(), true);
      memStorage.removeItem(`kerykio_user_${uid}_sync_outbox_v1`);
      userCloudSyncService.markDirty('flashcards');
      userCloudSyncService.recordDeletion('flashcards', ['deck-keep']);
      assert.equal(
        memStorage.getItem(`kerykio_user_${uid}_sync_outbox_v1`),
        null,
        'Non-Personalized Mode must never write sync outbox'
      );
    } finally {
      userCloudSyncService.destroy();
      setSessionMode('personalized');
      unregisterAdapters();
      (globalThis as any).fetch = originalFetch;
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

test('Stage 5: mergeAccountProfiles and mergeFlashcardDecks respect server/incoming conflict flags & deletedIds', () => {
  // Server direction (mergeUserCloudSyncPayload): existing = server, incoming = stale client with future clock
  const serverWins = mergeAccountProfiles(
    { name: 'Klient', schoolLevel: 'Liceum', updatedAt: '2026-11-15T12:00:00Z' },
    { name: 'Serwer', schoolLevel: 'Studia', updatedAt: '2026-11-15T10:00:00Z' },
    { preferServerOnConflict: true }
  );
  assert.equal(serverWins?.name, 'Serwer');
  assert.equal(serverWins?.schoolLevel, 'Studia');

  // Client pull direction (mergeRemoteProfile): incoming = server, existing = clean client with skewed future clock
  const clientAcceptsServer = mergeAccountProfiles(
    { name: 'Serwer', schoolLevel: 'Studia', updatedAt: '2026-11-15T10:00:00Z' },
    { name: 'Klient', schoolLevel: 'Liceum', updatedAt: '2026-11-15T12:00:00Z' },
    { preferIncoming: true }
  );
  assert.equal(clientAcceptsServer?.name, 'Serwer');
  assert.equal(clientAcceptsServer?.schoolLevel, 'Studia');

  const mergedDecks = mergeFlashcardDecks(
    [
      {
        id: 'd1',
        title: 'A',
        cards: [{ id: 'c1', front: 'Q', back: 'A', reps: 4, mastered: true }],
        updatedAt: '2026-11-15T10:00:00Z'
      }
    ],
    [
      {
        id: 'd1',
        title: 'A',
        cards: [
          { id: 'c1', front: 'Q', back: 'A', reps: 1, mastered: false },
          { id: 'c2', front: 'Q2', back: 'A2' }
        ],
        updatedAt: '2026-11-15T10:01:00Z'
      },
      { id: 'd-deleted', title: 'Del', cards: [], updatedAt: '2026-11-15T10:01:00Z' }
    ],
    { deletedIds: new Set(['d-deleted']) }
  );
  assert.equal(mergedDecks.length, 1);
  assert.equal(mergedDecks[0].cards.length, 2);
  assert.equal(mergedDecks[0].cards[0].reps, 4, 'Higher SRS progress must be preserved');
});
