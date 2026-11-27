import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import { DevicePairingStore } from '../src/server/devicePairingStore.ts';
import { AccountSyncBroker } from '../src/server/accountSyncBroker.ts';
import {
  applySecurityAndCorsHeaders,
  redactSensitiveData,
  resolveSafeCallerScope
} from '../src/server/securityHardening.ts';
import { mergeUserCloudSyncPayload } from '../src/utils/statisticsRange.ts';
import { stripDeviceLocalSettings } from '../src/utils/accountSyncMerge.ts';
import { generateQrCodeMatrix } from '../src/utils/qrCodeGenerator.ts';

function withE2EBackend<T>(
  fn: (ctx: {
    dir: string;
    identityStore: AccountIdentityStore;
    canonicalStore: CanonicalAccountStore;
    pairingStore: DevicePairingStore;
    broker: AccountSyncBroker;
    capturedEvents: Array<{ type: string; data: unknown }>;
  }) => Promise<T> | T
): Promise<T> | T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage12-e2e-'));
  const authDir = path.join(dir, 'auth');
  const usersDir = path.join(dir, 'users');
  fs.mkdirSync(authDir, { recursive: true });
  fs.mkdirSync(usersDir, { recursive: true });

  const capturedEvents: Array<{ type: string; data: unknown }> = [];
  const broker = new AccountSyncBroker();
  const identityStore = new AccountIdentityStore({ authDir, usersDir });
  const canonicalStore = new CanonicalAccountStore({
    identityStore,
    onAccountCommit: (event) => {
      capturedEvents.push({ type: 'commit', data: event });
      broker.publishAccountChange(event);
    }
  });
  const pairingStore = new DevicePairingStore({
    authDir,
    identityStore
  });

  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    const out = fn({ dir, identityStore, canonicalStore, pairingStore, broker, capturedEvents });
    if (out && typeof (out as Promise<T>).then === 'function') {
      return (out as Promise<T>).finally(cleanup);
    }
    cleanup();
    return out;
  } catch (err) {
    cleanup();
    throw err;
  }
}

test('Stage 12 E2E (1/3): Cykl życia wielourządzeniowy — tworzenie konta na PC, Recovery Key na Telefonie #1, parowanie QR na Telefonie #2 i synchronizacja z ochroną konfliktów', async () => {
  await withE2EBackend(async ({ identityStore, canonicalStore, pairingStore, broker }) => {
    const desktopUa =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    const androidFrozenUa =
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
    const devAId = 'dev_aaaa000011112222';
    const devBId = 'dev_bbbb000011112222';
    const devCId = 'dev_cccc000011112222';

    // 1. Urządzenie A (PC): aktywacja spersonalizowanego konta z datą utworzenia z przeszłości
    const historicalCreatedAt = '2026-11-10T09:15:00.000Z';
    const desktopAuth = identityStore.activateOrLinkUserId({
      preferredName: 'Zosia',
      createdAt: historicalCreatedAt,
      deviceId: devAId,
      userAgent: desktopUa,
      deviceName: 'Chrome • Windows',
      deviceType: 'desktop',
      onProvisionUserStorage: (uid, name, createdAt) => {
        canonicalStore.saveAccountData(
          uid,
          {
            createdAt,
            profile: {
              id: uid,
              uniqueStudentId: uid,
              preferredName: name,
              createdAt,
              updatedAt: createdAt,
              isPersonalized: true,
              theme: 'dark',
              highContrast: false,
              fontSize: 'standard'
            }
          },
          { deviceId: devAId, touchedCollections: ['profile'] }
        );
      }
    });
    assert.equal(desktopAuth.success, true);
    const accountId = desktopAuth.user!.id;
    const initialRecoveryKey = desktopAuth.recoveryKey!;
    assert.ok(accountId.startsWith('KL-UID-'));
    assert.ok(initialRecoveryKey.startsWith('KREC-'));

    // Urządzenie A zapisuje dane we wszystkich głównych kolekcjach + lokalny motyw (który NIE może wyciec do innych urządzeń)
    const afterDesktopSave = await canonicalStore.runExclusive(accountId, () => {
      const serverData = canonicalStore.loadAccountData(accountId);
      const merged = mergeUserCloudSyncPayload(
        accountId,
        serverData,
        {
          profile: {
            ...serverData.profile,
            theme: 'light',
            contrast: 'high',
            fontSize: 'large',
            schoolField: 'Biologia molekularna'
          },
          conversations: [
            { id: 'conv_1', title: 'Fotosynteza', updatedAt: '2026-11-14T10:00:00.000Z', messages: [{ role: 'user', content: 'Cześć' }] }
          ],
          flashcardCategories: [{ id: 'cat_bio', name: 'Biologia', createdAt: '2026-11-14T10:00:00.000Z' }],
          flashcards: [
            { id: 'fc_1', categoryId: 'cat_bio', front: 'ATP', back: 'Adenozynotrójfosforan', updatedAt: '2026-11-14T10:00:00.000Z' },
            { id: 'fc_2', categoryId: 'cat_bio', front: 'DNA', back: 'Kwas deoksyrybonukleinowy', updatedAt: '2026-11-14T10:00:00.000Z' }
          ],
          quizzes: [{ id: 'quiz_1', title: 'Quiz ATP', score: 90, completedAt: '2026-11-14T11:00:00.000Z' }],
          goals: [{ id: 'goal_1', title: 'Powtórzyć genetykę', progress: 50, updatedAt: '2026-11-14T11:00:00.000Z' }],
          learningPlans: [{ id: 'plan_1', title: 'Matura Bio', steps: [{ id: 's1', title: 'Komórka', completed: true }] }],
          memories: [{ id: 'mem_1', content: 'Lubi schematy', category: 'preferences', createdAt: '2026-11-14T11:00:00.000Z' }],
          activity: [{ id: 'act_1', type: 'quiz', durationSeconds: 180, timestamp: '2026-11-14T11:00:00.000Z' }],
          statisticsEvents: [{ id: 'evt_1', module: 'quiz', durationSeconds: 180, date: '2026-11-14' }]
        },
        '2026-11-14T12:00:00.000Z',
        { deviceId: devAId, nextRevision: (serverData.revision || 0) + 1 }
      );
      return canonicalStore.saveAccountData(accountId, merged, {
        deviceId: devAId,
        mutationId: 'mut_desktop_init'
      });
    });
    assert.equal(afterDesktopSave.revision >= 2, true);

    // Weryfikacja izolacji Stage 10: preferencje lokalne nie trafiają na serwer
    const sanitizedProfile = stripDeviceLocalSettings(afterDesktopSave.profile);
    assert.equal(sanitizedProfile.theme, undefined);
    assert.equal(sanitizedProfile.contrast, undefined);
    assert.equal(sanitizedProfile.fontSize, undefined);
    assert.equal(afterDesktopSave.profile.createdAt, historicalCreatedAt);

    // 2. Próba nieautoryzowanego dostępu bez klucza lub z błędnym kluczem musi być odrzucona (401 / 409)
    const takeAttempt = identityStore.activateOrLinkUserId({
      requestedStudentId: accountId,
      preferredName: 'Intruz'
    });
    assert.equal(takeAttempt.success, false);
    assert.equal(takeAttempt.status, 409);

    const wrongKeyRestore = identityStore.restoreAccountWithRecoveryKey({
      userId: accountId,
      recoveryKey: 'KREC-WRONG-0000-1111-2222'
    });
    assert.equal(wrongKeyRestore.success, false);
    assert.equal(wrongKeyRestore.status, 401);

    // 3. Urządzenie B (Telefon #1): połączenie User ID + Recovery Key z wykrytym modelem Samsung SM-S918B
    const phone1Restore = identityStore.restoreAccountWithRecoveryKey({
      userId: accountId,
      recoveryKey: initialRecoveryKey,
      deviceId: devBId,
      userAgent: androidFrozenUa,
      deviceName: 'Chrome • Android (Samsung SM-S918B)',
      deviceType: 'mobile'
    });
    assert.equal(phone1Restore.success, true);
    assert.equal(phone1Restore.user?.id, accountId);

    // Urządzenie B odczytuje kanoniczne dane konta i widzi pełny stan bez utraty daty utworzenia konta
    const phone1Snapshot = canonicalStore.loadAccountData(accountId);
    assert.equal(phone1Snapshot.profile.createdAt, historicalCreatedAt);
    assert.equal(phone1Snapshot.profile.schoolField, 'Biologia molekularna');
    assert.equal(phone1Snapshot.flashcards.length, 2);
    assert.equal(phone1Snapshot.learningPlans.length, 1);
    assert.equal(phone1Snapshot.memories.length, 1);

    // 4. Urządzenie C (Telefon #2): parowanie jednorazowym kodem QR wygenerowanym na Urządzeniu A
    const qrSession = await pairingStore.runExclusive(() =>
      pairingStore.createPairingSession({
        authenticatedUserId: accountId,
        initiatorDeviceId: devAId,
        initiatorDeviceName: 'Chrome • Windows',
        userAgent: desktopUa
      })
    );
    assert.equal(qrSession.success, true);
    const qrMatrix = generateQrCodeMatrix(`https://192.168.0.69:5173/?pair=${qrSession.pairingToken}`);
    assert.ok(qrMatrix.size >= 21);

    const claimPhone2 = await pairingStore.runExclusive(() =>
      pairingStore.claimPairingToken({
        pairingToken: qrSession.pairingToken!,
        requestedDeviceId: devCId,
        userAgent: androidFrozenUa,
        deviceName: 'Chrome • Android (Pixel 8)',
        deviceType: 'mobile'
      })
    );
    assert.equal(claimPhone2.success, true);

    // Przed zatwierdzeniem przez Urządzenie A -> 202 awaiting_approval
    const beforeApprove = await pairingStore.runExclusive(() =>
      pairingStore.exchangeApprovedPairing({
        pairingId: claimPhone2.pairingId!,
        claimSecret: claimPhone2.claimSecret!
      })
    );
    assert.equal(beforeApprove.status, 202);

    // Urządzenie A zatwierdza i Urządzenie C odbiera sesję
    const approveRes = await pairingStore.runExclusive(() =>
      pairingStore.approvePairingSession({
        authenticatedUserId: accountId,
        pairingId: claimPhone2.pairingId!
      })
    );
    assert.equal(approveRes.success, true);

    const phone2Exchange = await pairingStore.runExclusive(() =>
      pairingStore.exchangeApprovedPairing({
        pairingId: claimPhone2.pairingId!,
        claimSecret: claimPhone2.claimSecret!,
        requestedDeviceId: devCId,
        userAgent: androidFrozenUa,
        deviceName: 'Chrome • Android (Pixel 8)',
        deviceType: 'mobile'
      })
    );
    assert.equal(phone2Exchange.success, true);
    assert.equal(phone2Exchange.status, 200);
    assert.equal(phone2Exchange.user?.id, accountId);

    // Ponowne użycie tego samego QR musi zostać zablokowane (409)
    const replayQr = await pairingStore.runExclusive(() =>
      pairingStore.exchangeApprovedPairing({
        pairingId: claimPhone2.pairingId!,
        claimSecret: claimPhone2.claimSecret!
      })
    );
    assert.equal(replayQr.success, false);

    // 5. Usunięcie fiszki fc_2 na PC + powiadomienie SSE + odporność na offline "wskrzeszenie" z Telefonu #1
    const sseFrames: string[] = [];
    const reqB: any = new EventEmitter();
    const resB: any = new EventEmitter();
    resB.writableEnded = false;
    resB.destroyed = false;
    resB.setHeader = () => {};
    resB.write = (chunk: string) => {
      sseFrames.push(String(chunk));
      return true;
    };
    resB.end = () => {
      resB.writableEnded = true;
    };
    const unsubB = broker.subscribe(reqB, resB, {
      accountId,
      deviceId: devBId,
      currentRevision: phone1Snapshot.revision,
      currentUpdatedAt: phone1Snapshot.updatedAt
    });

    const afterDeleteCommit = await canonicalStore.runExclusive(accountId, () => {
      const current = canonicalStore.loadAccountData(accountId);
      const merged = mergeUserCloudSyncPayload(
        accountId,
        current,
        {
          baseRevision: afterDesktopSave.revision,
          flashcards: [{ id: 'fc_1', categoryId: 'cat_bio', front: 'ATP', back: 'ATP — energia', updatedAt: '2026-11-15T12:00:00.000Z' }],
          deletions: { flashcards: ['fc_2'] }
        },
        '2026-11-15T12:00:01.000Z',
        { deviceId: devAId, nextRevision: current.revision + 1 }
      );
      return canonicalStore.saveAccountData(accountId, merged, {
        deviceId: devAId,
        mutationId: 'mut_delete_fc2'
      });
    });
    assert.equal(afterDeleteCommit.flashcards.length, 1);
    assert.ok(sseFrames.some((frame) => frame.includes('event: account_sync')));

    // Stary payload z offline Telefonu #1 zawierający skasowaną fiszkę fc_2 NIE może jej wskrzesić
    const afterStaleOfflineFlush = await canonicalStore.runExclusive(accountId, () => {
      const current = canonicalStore.loadAccountData(accountId);
      const merged = mergeUserCloudSyncPayload(
        accountId,
        current,
        {
          baseRevision: phone1Snapshot.revision,
          flashcards: [
            { id: 'fc_1', categoryId: 'cat_bio', front: 'ATP', back: 'ATP — stara kopia', updatedAt: '2026-11-14T08:00:00.000Z' },
            { id: 'fc_2', categoryId: 'cat_bio', front: 'DNA', back: 'Kwas deoksyrybonukleinowy', updatedAt: '2026-11-14T10:00:00.000Z' }
          ]
        },
        '2026-11-15T12:05:00.000Z',
        { deviceId: devBId, nextRevision: current.revision + 1 }
      );
      return canonicalStore.saveAccountData(accountId, merged, {
        deviceId: devBId,
        mutationId: 'mut_stale_phone1'
      });
    });
    assert.equal(afterStaleOfflineFlush.flashcards.some((f) => f.id === 'fc_2'), false);
    unsubB();
  });
});

test('Stage 12 E2E (2/3): Zarządzanie 3 urządzeniami, własna nazwa, rotacja Klucza Odzyskiwania i odłączenie konkretnego urządzenia przez SSE', async () => {
  await withE2EBackend(({ identityStore, broker }) => {
    const devAId = 'dev_1111222233334444';
    const devBId = 'dev_2222333344445555';
    const devCId = 'dev_3333444455556666';

    const devA = identityStore.activateOrLinkUserId({
      preferredName: 'Zosia',
      deviceId: devAId,
      deviceName: 'Chrome • Windows',
      deviceType: 'desktop'
    });
    const accountId = devA.user!.id;
    const key1 = devA.recoveryKey!;

    const devB = identityStore.restoreAccountWithRecoveryKey({
      userId: accountId,
      recoveryKey: key1,
      deviceId: devBId,
      deviceName: 'Chrome • Android (Samsung SM-S918B)',
      deviceType: 'mobile'
    });
    const devC = identityStore.restoreAccountWithRecoveryKey({
      userId: accountId,
      recoveryKey: key1,
      deviceId: devCId,
      deviceName: 'Chrome • Android (Pixel 8)',
      deviceType: 'mobile'
    });
    assert.equal(devB.success, true);
    assert.equal(devC.success, true);

    // 1. Wszystkie 3 urządzenia są rozróżnialne na liście sesji
    const devicesBeforeRename = identityStore.listActiveSessionsForUser(accountId, devA.token!);
    assert.equal(devicesBeforeRename.length, 3);
    assert.ok(devicesBeforeRename.some((d) => d.deviceName.includes('Samsung SM-S918B')));
    assert.ok(devicesBeforeRename.some((d) => d.deviceName.includes('Pixel 8')));

    // 2. Własna nazwa Telefonu #1 zostaje zachowana przy ponownym połączeniu
    const renameResult = identityStore.renameDeviceSessionForUser(accountId, devBId, 'Telefon Zosi (S23)');
    assert.equal(renameResult.success, true);
    const relinkB = identityStore.createDeviceSession(accountId, {
      deviceId: devBId,
      deviceName: 'Chrome • Android'
    });
    const listAfterRelink = identityStore.listActiveSessionsForUser(accountId, relinkB.token);
    const bEntry = listAfterRelink.find((d) => d.deviceId === devBId);
    assert.equal(bEntry?.deviceName, 'Telefon Zosi (S23)');
    assert.equal(bEntry?.customName, true);

    // 3. Rotacja Klucza Odzyskiwania unieważnia stary klucz bez przerywania aktywnych sesji
    const rotated = identityStore.rotateRecoveryKey(accountId);
    assert.equal(rotated.success, true);
    assert.notEqual(rotated.recoveryKey, key1);
    const oldKeyAttempt = identityStore.restoreAccountWithRecoveryKey({
      userId: accountId,
      recoveryKey: key1
    });
    assert.equal(oldKeyAttempt.success, false);
    assert.equal(oldKeyAttempt.status, 401);
    assert.equal(identityStore.inspectSession(devA.token!).valid, true);
    assert.equal(identityStore.inspectSession(relinkB.token).valid, true);

    // 4. Odłączenie Telefonu #2 (Pixel 8) z natychmiastowym powiadomieniem SSE wyłącznie dla niego
    const framesA: string[] = [];
    const framesC: string[] = [];
    const reqA: any = new EventEmitter();
    const resA: any = new EventEmitter();
    resA.writableEnded = false;
    resA.destroyed = false;
    resA.setHeader = () => {};
    resA.write = (c: string) => {
      framesA.push(String(c));
      return true;
    };
    resA.end = () => {
      resA.writableEnded = true;
    };

    const reqC: any = new EventEmitter();
    const resC: any = new EventEmitter();
    resC.writableEnded = false;
    resC.destroyed = false;
    resC.setHeader = () => {};
    resC.write = (c: string) => {
      framesC.push(String(c));
      return true;
    };
    resC.end = () => {
      resC.writableEnded = true;
    };

    const unsubA = broker.subscribe(reqA, resA, {
      accountId,
      deviceId: devAId,
      currentRevision: 1,
      currentUpdatedAt: new Date().toISOString()
    });
    broker.subscribe(reqC, resC, {
      accountId,
      deviceId: devCId,
      currentRevision: 1,
      currentUpdatedAt: new Date().toISOString()
    });

    const revokedCount = identityStore.revokeDeviceSessionForUser(accountId, devCId, 'revoked_by_user');
    assert.equal(revokedCount, 1);
    broker.publishSessionRevoked({ accountId, targetDeviceId: devCId, reason: 'revoked_by_user' });

    assert.equal(identityStore.inspectSession(devC.token!).reason, 'revoked');
    assert.equal(identityStore.inspectSession(devA.token!).valid, true);
    assert.ok(framesC.some((f) => f.includes('event: session_revoked')));
    assert.equal(framesA.some((f) => f.includes('event: session_revoked')), false);
    unsubA();
  });
});

test('Stage 12 E2E (3/3): Granice bezpieczeństwa (CORS/CSRF, no-store, brak wycieku sekretów) oraz spójność integracji z repozytorium', () => {
  const headers: Record<string, string | string[]> = {};
  const res: any = {
    setHeader: (k: string, v: string | string[]) => {
      headers[k.toLowerCase()] = v;
    }
  };
  const lanCtx = applySecurityAndCorsHeaders(
    {
      method: 'POST',
      headers: { origin: 'https://192.168.0.69:5173', host: '192.168.0.69:5173' },
      socket: { encrypted: true }
    },
    res,
    '/api/auth/pairing/create'
  );
  assert.equal(lanCtx.originAllowed, true);
  assert.equal(headers['access-control-allow-origin'], 'https://192.168.0.69:5173');
  assert.equal(headers['referrer-policy'], 'no-referrer');
  assert.ok(String(headers['cache-control']).includes('no-store'));

  const scope = resolveSafeCallerScope(null, {
    headers: { authorization: 'Bearer raw_secret_jwt_like_token' }
  });
  assert.ok(!scope.includes('raw_secret'));
  const sanitized = redactSensitiveData({
    pairingUrl: 'https://192.168.0.69:5173/?pair=kqp_abcdef1234567890',
    token: 'secret_session_tok'
  });
  assert.equal(sanitized.pairingUrl, '[REDACTED]');
  assert.equal(sanitized.token, '[REDACTED]');

  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf-8');
  const authSrc = fs.readFileSync(path.resolve('src/services/authService.ts'), 'utf-8');
  const syncSrc = fs.readFileSync(path.resolve('src/services/userCloudSyncService.ts'), 'utf-8');
  const pluginSrc = fs.readFileSync(path.resolve('viteKerykioPlugin.ts'), 'utf-8');

  assert.ok(appSrc.includes('session-revoked-banner'));
  assert.ok(authSrc.includes('renameDeviceSession('));
  assert.ok(authSrc.includes('resolveClientDeviceIdentity'));
  assert.ok(syncSrc.includes('/api/user/sync/stream'));
  assert.ok(pluginSrc.includes('applySecurityAndCorsHeaders'));
});
