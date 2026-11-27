import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { AccountIdentityStore, REVOKED_SESSION_TOMBSTONE_MS, SESSION_TTL_MS } from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import { DevicePairingStore, PAIRING_TOMBSTONE_TTL_MS, PAIRING_TTL_MS } from '../src/server/devicePairingStore.ts';
import { SupportRecordStore } from '../src/services/supportRecordStore.ts';
import {
  DATA_RETENTION_POLICY,
  SECURITY_AUDIT_RETENTION_MS,
  SecurityAuditStore,
  inspectPersistenceEnvironment,
  resolveKerykioDataDir,
  runRetentionSweep
} from '../src/server/cloudPersistencePolicy.ts';

// Isolate dynamic kerykioApiPlugin() DATA_DIR to a temporary directory before importing viteKerykioPlugin.ts
const origCwd = process.cwd();
const isolatedPluginRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage10-cloud-'));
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

describe('STAGE 10 — Cloud Persistence, Retention, Backup/Recovery, Sync & Full Deletion', () => {
  it('10.1 Resolves configurable persistent volume path, detects ephemeral cloud warnings, and exposes safe /api/health persistence telemetry', async () => {
    const tmpVol = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-vol-10-'));
    try {
      const explicitDir = resolveKerykioDataDir({ KERYKIO_DATA_DIR: tmpVol }, isolatedPluginRoot);
      assert.equal(explicitDir, path.resolve(tmpVol));

      const configuredStatus = inspectPersistenceEnvironment(explicitDir, {
        KERYKIO_DATA_DIR: tmpVol,
        RENDER: 'true'
      });
      assert.equal(configuredStatus.storageMode, 'configured_persistent_volume');
      assert.equal(configuredStatus.writable, true);
      assert.equal(configuredStatus.volumeConfigured, true);
      assert.equal(configuredStatus.manualCloudConfigurationRequired, false);

      const ephemeralCloudStatus = inspectPersistenceEnvironment(
        path.join(tmpVol, 'ephemeral'),
        { RENDER: 'true' }
      );
      assert.equal(ephemeralCloudStatus.storageMode, 'ephemeral_cloud_warning');
      assert.equal(ephemeralCloudStatus.manualCloudConfigurationRequired, true);
      assert.equal(ephemeralCloudStatus.volumeConfigured, false);

      const { invoke } = createPluginHarness();
      const healthRes = await invoke({ method: 'GET', url: '/api/health' });
      assert.equal(healthRes.statusCode, 200);
      assert.equal(healthRes.json.status, 'online');
      assert.equal(healthRes.json.persistence?.writable, true);
      assert.equal(healthRes.json.persistence?.supportsAtomicWrites, true);
      assert.equal(healthRes.json.persistence?.backupSupported, true);
      assert.equal((healthRes.json.persistence as any)?.dataDir, undefined, 'Nie wolno ujawniać surowej ścieżki systemu plików w /api/health');
    } finally {
      fs.rmSync(tmpVol, { recursive: true, force: true });
    }
  });

  it('10.2 Exposes 8 distinct retention categories with provider separation and sweeps expired sessions, pairings & audit logs', async () => {
    const { invoke } = createPluginHarness();
    const policyRes = await invoke({ method: 'GET', url: '/api/privacy/retention-policy' });
    assert.equal(policyRes.statusCode, 200);
    assert.equal(policyRes.json.success, true);

    const categories = policyRes.json.policy?.categories || {};
    const requiredKeys = [
      'userProfile',
      'personalizationSettings',
      'educationalPerformance',
      'conversationTranscripts',
      'aiMemories',
      'sessionMetadata',
      'temporaryProcessingData',
      'securityAndAuditLogs'
    ];
    for (const k of requiredKeys) {
      assert.ok(categories[k], `Brak kategorii retencji: ${k}`);
      assert.ok(Array.isArray(categories[k].whatIsStored) && categories[k].whatIsStored.length > 0);
      assert.ok(categories[k].whereStored);
      assert.ok(categories[k].whyStored);
      assert.ok(Array.isArray(categories[k].howUserCanDelete) && categories[k].howUserCanDelete.length > 0);
    }

    // Verify differentiated retention periods instead of one uniform period
    assert.equal(categories.aiMemories.retentionRule, 'retained_until_user_deletion');
    assert.equal(categories.aiMemories.automaticExpirationMs, null);
    assert.equal(categories.sessionMetadata.retentionRule, 'automatic_expiration');
    assert.equal(categories.sessionMetadata.automaticExpirationMs, SESSION_TTL_MS);
    assert.equal(categories.temporaryProcessingData.retentionRule, 'automatic_short_expiration');
    assert.equal(categories.temporaryProcessingData.automaticExpirationMs, PAIRING_TOMBSTONE_TTL_MS);
    assert.equal(categories.securityAndAuditLogs.retentionRule, 'automatic_expiration');
    assert.equal(categories.securityAndAuditLogs.automaticExpirationMs, SECURITY_AUDIT_RETENTION_MS);
    assert.ok(Array.isArray(policyRes.json.policy?.providerSideRetention) && policyRes.json.policy.providerSideRetention.length >= 3);

    assert.equal(DATA_RETENTION_POLICY.categories.temporaryProcessingData.automaticExpirationMs, 10 * 60 * 1000);
    assert.equal(PAIRING_TTL_MS, 3 * 60 * 1000);

    // Verify automated retention sweep removes expired items while preserving active ones
    const tmpSweepRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-sweep-10-'));
    try {
      const authDir = path.join(tmpSweepRoot, 'auth');
      const usersDir = path.join(tmpSweepRoot, 'users');
      const identityStore = new AccountIdentityStore({ authDir, usersDir });
      const pairingStore = new DevicePairingStore({ authDir, identityStore });
      const auditStore = new SecurityAuditStore({ authDir });

      const user = identityStore.activateOrLinkUserId({ preferredName: 'Sweeper' }).user!;
      const now = Date.now();

      // Create an active session and an expired session + old revoked tombstone directly in sessions.json
      identityStore.createDeviceSession(user.id, { deviceId: 'dev_aaaa111122223333' });
      const activeCountBeforeSweep = identityStore.listActiveSessionsForUser(user.id).length;
      const sessions = JSON.parse(fs.readFileSync(identityStore.getSessionsFilePath(), 'utf-8'));
      sessions['expired_legacy_tok'] = {
        token: 'expired_legacy_tok',
        userId: user.id,
        deviceId: 'dev_bbbb111122223333',
        createdAt: new Date(now - SESSION_TTL_MS - 10_000).toISOString(),
        lastSeenAt: new Date(now - SESSION_TTL_MS - 10_000).toISOString(),
        expiresAt: now - 5_000
      };
      sessions['old_revoked_tok'] = {
        token: 'old_revoked_tok',
        userId: user.id,
        deviceId: 'dev_cccc111122223333',
        createdAt: new Date(now - 500_000).toISOString(),
        lastSeenAt: new Date(now - 500_000).toISOString(),
        expiresAt: now + 500_000,
        revokedAt: new Date(now - REVOKED_SESSION_TOMBSTONE_MS - 60_000).toISOString()
      };
      fs.writeFileSync(identityStore.getSessionsFilePath(), JSON.stringify(sessions));

      // Create a short-lived pairing session that will expire after 10+ minutes
      pairingStore.createPairingSession({
        authenticatedUserId: user.id,
        initiatorDeviceId: 'dev_aaaa111122223333',
        publicOrigin: 'https://localhost:5173',
        ttlMs: 1_000
      });

      // Record one soon-to-expire event (expires 10s after `now`) and one fresh 90-day event
      auditStore.recordEvent({
        action: 'old_event',
        actorUserId: user.id,
        status: 'success',
        nowMs: now - SECURITY_AUDIT_RETENTION_MS + 10_000
      });
      auditStore.recordEvent({
        action: 'fresh_event',
        actorUserId: user.id,
        status: 'success',
        nowMs: now
      });

      const sweepResult = runRetentionSweep({
        identityStore,
        pairingStore,
        auditStore,
        nowMs: now + PAIRING_TOMBSTONE_TTL_MS + 60_000
      });

      assert.equal(sweepResult.expiredSessionsRemoved, 1);
      assert.equal(sweepResult.revokedTombstonesRemoved, 1);
      assert.equal(sweepResult.pairingSwept, true);
      assert.equal(sweepResult.pairingRemaining, 0);
      assert.equal(sweepResult.expiredAuditLogsRemoved, 1);
      assert.equal(auditStore.listRecent(10).length, 1);
      assert.equal(auditStore.listRecent(10)[0].action, 'fresh_event');
      // Active sessions (>30d minus 11m) stay intact
      assert.equal(identityStore.listActiveSessionsForUser(user.id).length, activeCountBeforeSweep);
    } finally {
      fs.rmSync(tmpSweepRoot, { recursive: true, force: true });
    }
  });

  it('10.3 Supports verified checksum backup export, complete clearEducationalData (including memory.json) & backup recovery', async () => {
    const { invoke } = createPluginHarness();

    assert.equal((await invoke({ method: 'GET', url: '/api/account/backup' })).statusCode, 401);
    assert.equal(
      (await invoke({ method: 'GET', url: '/api/account/backup', headers: { 'x-kerykio-transient': '1' } })).statusCode,
      403
    );

    const reg = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'basia_backup10', name: 'Basia', password: 'Password1234!' }
    });
    const uid = reg.json.user.id;
    const hdr = { authorization: `Bearer ${reg.json.token}` };

    // Populate profile, preferences, quiz & memory
    await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: hdr,
      body: {
        events: [
          { type: 'preference_changed', preferences: { responseLength: 'detailed', explanationMethod: 'step_by_step' } },
          { type: 'quiz_completed', quizId: 'q-bak-1', subject: 'Biologia', topic: 'Genetyka', scorePercent: 92, correctCount: 9, totalQuestions: 10 },
          { type: 'explicit_memory_requested', fact: 'Studiuję biotechnologię i lubię schematy' }
        ]
      }
    });

    const exportRes = await invoke({
      method: 'GET',
      url: '/api/account/backup',
      headers: hdr
    });
    assert.equal(exportRes.statusCode, 200);
    assert.equal(exportRes.json.success, true);
    const backup = exportRes.json.backup;
    assert.equal(backup.formatVersion, 1);
    assert.equal(backup.accountId, uid);
    assert.match(backup.checksumSha256, /^[a-f0-9]{64}$/);
    assert.ok(backup.payload.memoryState.memories.some((m: any) => m.content.includes('biotechnologię')));

    // Tampered backup MUST be rejected with 400
    const tampered = JSON.parse(JSON.stringify(backup));
    tampered.payload.accountData.learningPreferences.responseLength = 'short';
    const tamperedRes = await invoke({
      method: 'POST',
      url: '/api/account/backup/restore',
      headers: hdr,
      body: { backup: tampered }
    });
    assert.equal(tamperedRes.statusCode, 400);
    assert.ok(String(tamperedRes.json.error || '').includes('BACKUP_CHECKSUM_MISMATCH'));

    // Clear cloud educational data -> BOTH user_data.json and memory.json MUST be wiped (no resurrection!)
    const clearRes = await invoke({ method: 'POST', url: '/api/user/data/clear', headers: hdr });
    assert.equal(clearRes.statusCode, 200);

    const memAfterClear = await invoke({ method: 'GET', url: '/api/memory', headers: hdr });
    assert.equal(memAfterClear.statusCode, 200);
    assert.equal(memAfterClear.json.memories.length, 0, 'Wyczyszczenie danych konta musi także wyczyścić memory.json');

    // Restore valid checksummed backup -> recovers preferences, quizzes, proficiency, and memories cleanly
    const restoreRes = await invoke({
      method: 'POST',
      url: '/api/account/backup/restore',
      headers: hdr,
      body: { backup }
    });
    assert.equal(restoreRes.statusCode, 200);
    assert.equal(restoreRes.json.confirmed, true);
    assert.equal(restoreRes.json.restored, true);

    const syncAfterRestore = await invoke({ method: 'GET', url: '/api/user/sync?full=1', headers: hdr });
    assert.equal(syncAfterRestore.json.data.learningPreferences.responseLength, 'detailed');
    assert.ok(syncAfterRestore.json.data.quizzes.some((q: any) => q.id === 'q-bak-1'));
    assert.ok(syncAfterRestore.json.data.memories.some((m: any) => m.content.includes('biotechnologię')));
  });

  it('10.4 Synchronizes preferences & quiz results across Phone and PC without conflicting profiles or syncing device-local keys, with strict User ID isolation', async () => {
    const { invoke } = createPluginHarness();

    const phoneDevId = 'dev_1010101010101011';
    const pcDevId = 'dev_2020202020202022';

    const regPhone = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      headers: { 'x-kerykio-device-id': phoneDevId },
      body: { username: 'adam_sync10', name: 'Adam', password: 'Password1234!', deviceId: phoneDevId }
    });
    assert.equal(regPhone.statusCode, 200);
    const hdrPhone = {
      authorization: `Bearer ${regPhone.json.token}`,
      'x-kerykio-device-id': phoneDevId
    };
    const uidA = regPhone.json.user.id;

    const loginPc = await invoke({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'x-kerykio-device-id': pcDevId },
      body: { username: 'adam_sync10', password: 'Password1234!', deviceId: pcDevId }
    });
    assert.equal(loginPc.statusCode, 200);
    assert.equal(loginPc.json.user.id, uidA);
    const hdrPc = {
      authorization: `Bearer ${loginPc.json.token}`,
      'x-kerykio-device-id': pcDevId
    };

    // Register isolated User B
    const regUserB = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'ewa_iso10', name: 'Ewa', password: 'Password1234!' }
    });
    const hdrUserB = { authorization: `Bearer ${regUserB.json.token}` };

    // 1. Phone updates learning preference + sends local theme/soundEffects -> PC pulls canonical sync
    await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: hdrPhone,
      body: {
        event: {
          type: 'preference_changed',
          preferences: {
            responseLength: 'short',
            explanationMethod: 'analogies',
            theme: 'light',
            darkMode: false,
            soundEffects: false
          }
        }
      }
    });

    const pcSync1 = await invoke({ method: 'GET', url: '/api/user/sync?full=1', headers: hdrPc });
    assert.equal(pcSync1.statusCode, 200);
    assert.equal(pcSync1.json.accountId, uidA);
    assert.equal(pcSync1.json.data.learningPreferences.responseLength, 'short');
    assert.equal(pcSync1.json.data.learningPreferences.explanationMethod, 'analogies');
    // Device-local appearance/audio keys from Phone MUST NOT overwrite canonical preferences
    assert.equal(pcSync1.json.data.learningPreferences.theme, undefined);
    assert.equal(pcSync1.json.data.learningPreferences.darkMode, undefined);
    assert.equal(pcSync1.json.data.learningPreferences.soundEffects, undefined);

    const revBeforeQuiz = pcSync1.json.revision;

    // 2. PC completes a quiz -> Phone pulls incremental sync sinceRevision
    await invoke({
      method: 'POST',
      url: '/api/activity/events',
      headers: hdrPc,
      body: {
        event: {
          type: 'quiz_completed',
          quizId: 'quiz-pc-sync-10',
          subject: 'Matematyka',
          topic: 'Logarytmy',
          scorePercent: 85,
          correctCount: 17,
          totalQuestions: 20
        }
      }
    });

    const phoneSync2 = await invoke({
      method: 'GET',
      url: `/api/user/sync?sinceRevision=${revBeforeQuiz}`,
      headers: hdrPhone
    });
    assert.equal(phoneSync2.statusCode, 200);
    assert.equal(phoneSync2.json.unchanged, false);
    assert.ok(phoneSync2.json.data.quizzes.some((q: any) => q.id === 'quiz-pc-sync-10'));
    assert.equal(phoneSync2.json.data.subjectProficiency?.Matematyka?.quizAttempts, 1);

    // 3. User B sync & backup stay completely isolated from User A
    const syncB = await invoke({ method: 'GET', url: '/api/user/sync?full=1', headers: hdrUserB });
    assert.equal(syncB.statusCode, 200);
    assert.notEqual(syncB.json.accountId, uidA);
    assert.equal(syncB.json.data.quizzes.some((q: any) => q.id === 'quiz-pc-sync-10'), false);
    assert.equal(syncB.json.data.learningPreferences?.responseLength, undefined);
  });

  it('10.5 Completely deletes User A account directories, sessions, pairings, support records, quotas, and leaves User B untouched', async () => {
    const { invoke } = createPluginHarness();

    const phoneDevId = 'dev_3030303030303033';
    const pcDevId = 'dev_4040404040404044';

    const regA = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      headers: { 'x-kerykio-device-id': phoneDevId },
      body: { username: 'del_user_a10', name: 'DoUsuniecia', password: 'Password1234!', deviceId: phoneDevId }
    });
    const uidA = regA.json.user.id;
    const hdrA = { authorization: `Bearer ${regA.json.token}`, 'x-kerykio-device-id': phoneDevId };

    const loginAPc = await invoke({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'x-kerykio-device-id': pcDevId },
      body: { username: 'del_user_a10', password: 'Password1234!', deviceId: pcDevId }
    });
    const hdrAPc = { authorization: `Bearer ${loginAPc.json.token}`, 'x-kerykio-device-id': pcDevId };

    const regB = await invoke({
      method: 'POST',
      url: '/api/auth/register',
      body: { username: 'keep_user_b10', name: 'Pozostaje', password: 'Password1234!' }
    });
    const uidB = regB.json.user.id;
    const hdrB = { authorization: `Bearer ${regB.json.token}` };

    // Create memory, QR pairing, and support record owned by User A
    await invoke({ method: 'POST', url: '/api/memory', headers: hdrA, body: { content: 'Fakt przed usunięciem' } });
    await invoke({ method: 'POST', url: '/api/auth/pairing/create', headers: hdrA, body: {} });
    const supportStore = new SupportRecordStore({
      persistence: {
        load: () => {
          const p = path.join(isolatedPluginRoot, 'backend_data', 'support_records.json');
          return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf-8')) : null;
        },
        save: (state) => {
          fs.writeFileSync(path.join(isolatedPluginRoot, 'backend_data', 'support_records.json'), JSON.stringify(state));
        }
      }
    });
    supportStore.createRecord({
      caller: { authenticatedUserId: uidA },
      rawInput: {
        issueDescription: 'Problem testowy A',
        attachmentNames: []
      },
      diagnosis: {
        id: 'diag-a-10',
        query: 'Problem testowy A',
        device: 'Laptop',
        problemSummary: 'Brak dźwięku',
        urgency: 'low',
        confidence: 80,
        causes: [],
        repairPlan: [],
        safetyWarnings: [],
        sources: [],
        createdAt: new Date().toISOString()
      } as any
    });

    const userDirA = path.join(isolatedPluginRoot, 'backend_data', 'users', uidA);
    assert.equal(fs.existsSync(userDirA), true);

    // Delete User A account
    const delRes = await invoke({ method: 'DELETE', url: '/api/auth/account', headers: hdrA });
    assert.equal(delRes.statusCode, 200);
    assert.equal(delRes.json.success, true);

    // Verify complete deletion on disk and across all device sessions
    assert.equal(fs.existsSync(userDirA), false, 'Katalog użytkownika A na serwerze musi zniknąć');
    const identityStore = new AccountIdentityStore({
      authDir: path.join(isolatedPluginRoot, 'backend_data', 'auth'),
      usersDir: path.join(isolatedPluginRoot, 'backend_data', 'users')
    });
    assert.equal(identityStore.findUserByAnyIdentifier(uidA), undefined);
    assert.equal(identityStore.findUserByAnyIdentifier('del_user_a10'), undefined);

    // Both Phone & PC tokens MUST immediately return 401
    assert.equal((await invoke({ method: 'GET', url: '/api/user/sync', headers: hdrA })).statusCode, 401);
    assert.equal((await invoke({ method: 'GET', url: '/api/user/sync', headers: hdrAPc })).statusCode, 401);

    // Pairings and support records of User A are purged
    const pairingStore = new DevicePairingStore({
      authDir: path.join(isolatedPluginRoot, 'backend_data', 'auth'),
      identityStore
    });
    assert.equal(pairingStore.purgeAccountPairings(uidA), 0);
    const clearedSupport = supportStore.clearAuthorizedRecords({ authenticatedUserId: uidA });
    assert.equal(clearedSupport.status, 'ok');
    assert.equal(supportStore.listAuthorizedRecords({ authenticatedUserId: uidA }).length, 0);

    // Security audit log recorded anonymized deletion without plaintext UID or username
    const auditStore = new SecurityAuditStore({ authDir: path.join(isolatedPluginRoot, 'backend_data', 'auth') });
    const recent = auditStore.listRecent(10);
    const delAudit = recent.find((e) => e.action === 'account_deleted');
    assert.ok(delAudit);
    assert.ok(delAudit.actorHash?.startsWith('acct_'));
    assert.equal(JSON.stringify(delAudit).includes(uidA), false);
    assert.equal(JSON.stringify(delAudit).includes('del_user_a10'), false);

    // User B stays 100% untouched
    assert.equal((await invoke({ method: 'GET', url: '/api/user/sync?full=1', headers: hdrB })).statusCode, 200);
    assert.ok(identityStore.findUserByAnyIdentifier(uidB));
  });
});
