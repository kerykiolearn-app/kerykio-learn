import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import {
  DevicePairingStore,
  MAX_ACTIVE_PAIRINGS_PER_USER,
  extractPairingToken
} from '../src/server/devicePairingStore.ts';

function withTempPairingEnv<T>(
  fn: (ctx: {
    dir: string;
    authDir: string;
    identity: AccountIdentityStore;
    pairing: DevicePairingStore;
  }) => Promise<T> | T,
  ttlMs?: number
): Promise<T> | T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage7-qr-'));
  const authDir = path.join(dir, 'auth');
  const usersDir = path.join(dir, 'users');
  fs.mkdirSync(authDir, { recursive: true });
  fs.mkdirSync(usersDir, { recursive: true });
  const identity = new AccountIdentityStore({ authDir, usersDir });
  const pairing = new DevicePairingStore({ authDir, identityStore: identity, ttlMs });

  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    const res = fn({ dir, authDir, identity, pairing });
    if (res && typeof (res as Promise<T>).then === 'function') {
      return (res as Promise<T>).finally(cleanup);
    }
    cleanup();
    return res;
  } catch (err) {
    cleanup();
    throw err;
  }
}

test('Stage 7: Pełny bezpieczny cykl parowania QR — brak wycieku surowych tokenów i User ID na dysku oraz jedno konto po parowaniu', async () => {
  await withTempPairingEnv(async ({ authDir, identity, pairing }) => {
    const createdAccount = identity.activateOrLinkUserId({
      authenticatedUserId: null,
      preferredName: 'Marek',
      deviceType: 'desktop'
    });
    assert.equal(createdAccount.success, true);
    const ownerUid = createdAccount.user!.id;

    // 1. Urządzenie A tworzy krótkotrwałą sesję QR
    const session = pairing.createPairingSession({
      authenticatedUserId: ownerUid,
      initiatorDeviceId: createdAccount.deviceId!,
      initiatorDeviceName: 'Chrome • Windows'
    });
    assert.equal(session.status, 201);
    assert.ok(session.pairingToken?.startsWith('kqp_'));
    assert.ok(session.pairingId?.startsWith('qrp_'));
    assert.ok(!session.pairingToken!.includes(ownerUid), 'Token QR nie może zawierać User ID');

    // Token nie może być zapisany w plaintext na dysku
    const diskRaw = fs.readFileSync(path.join(authDir, 'pairing-sessions.json'), 'utf-8');
    assert.ok(!diskRaw.includes(session.pairingToken!), 'Surowy pairingToken nie może być zapisany na dysku');

    // Ekstrakcja tokenu z URL QR
    const qrUrl = `https://localhost:5173/?pair=${session.pairingToken}`;
    assert.equal(extractPairingToken(qrUrl), session.pairingToken);
    assert.equal(extractPairingToken(`https://localhost:5173/#pair=${session.pairingToken}`), session.pairingToken);

    // 2. Urządzenie B skanuje QR — przejście do awaiting_approval bez przedwczesnego wydania sesji
    const claim = pairing.claimPairingToken({
      pairingToken: qrUrl,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
    });
    assert.equal(claim.status, 200);
    assert.equal(claim.pairingId, session.pairingId);
    assert.equal(claim.pairingStatus, 'awaiting_approval');
    assert.ok(claim.claimSecret?.startsWith('kqc_'));
    assert.ok(claim.candidateDeviceName?.includes('iPhone'));

    const diskAfterClaim = fs.readFileSync(path.join(authDir, 'pairing-sessions.json'), 'utf-8');
    assert.ok(!diskAfterClaim.includes(claim.claimSecret!), 'Surowy claimSecret nie może być zapisany na dysku');

    // Przed zatwierdzeniem przez Urządzenie A nie wolno wydać tokenu sesji (zwraca 202)
    const prematureExchange = pairing.exchangeApprovedPairing({
      pairingId: claim.pairingId!,
      claimSecret: claim.claimSecret!
    });
    assert.equal(prematureExchange.status, 202);
    assert.equal(prematureExchange.token, undefined);

    // 3. Urządzenie A sprawdza status i zatwierdza nowe urządzenie
    const ownerStatus = pairing.getPairingStatusForOwner({
      authenticatedUserId: ownerUid,
      pairingId: session.pairingId!
    });
    assert.equal(ownerStatus.status, 200);
    assert.equal(ownerStatus.pairing?.status, 'awaiting_approval');

    const approved = pairing.approvePairingSession({
      authenticatedUserId: ownerUid,
      pairingId: session.pairingId!
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.pairing?.status, 'approved');

    // 4. Urządzenie B odbiera token sesji dokładnie tego samego konta (nowe deviceId, identyczny User ID)
    const exchanged = pairing.exchangeApprovedPairing({
      pairingId: claim.pairingId!,
      claimSecret: claim.claimSecret!,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1'
    });
    assert.equal(exchanged.status, 200);
    assert.equal(exchanged.pairingStatus, 'consumed');
    assert.ok(exchanged.token?.startsWith('kst_'));
    assert.equal(exchanged.user?.id, ownerUid);
    assert.notEqual(exchanged.deviceId, createdAccount.deviceId);

    const devices = identity.listActiveSessionsForUser(ownerUid, exchanged.token);
    assert.equal(devices.length, 2);
  });
});

test('Stage 7: Ochrona jednorazowości, równoległych duplikatów skanów oraz powtórnego użycia claimSecret', async () => {
  await withTempPairingEnv(async ({ identity, pairing }) => {
    const owner = identity.activateOrLinkUserId({ authenticatedUserId: null, preferredName: 'Ala' });
    const ownerUid = owner.user!.id;

    const created = pairing.createPairingSession({
      authenticatedUserId: ownerUid,
      initiatorDeviceId: owner.deviceId!
    });

    // Równoczesne podwójne skanowanie tego samego tokenu QR przez dwa wątki/urządzenia
    const [r1, r2] = await Promise.all([
      pairing.runExclusive(() => pairing.claimPairingToken({ pairingToken: created.pairingToken! })),
      pairing.runExclusive(() => pairing.claimPairingToken({ pairingToken: created.pairingToken! }))
    ]);

    const successes = [r1, r2].filter((r) => r.success);
    const conflicts = [r1, r2].filter((r) => !r.success);
    assert.equal(successes.length, 1);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].status, 409);
    assert.equal(conflicts[0].code, 'PAIRING_ALREADY_USED');

    const winner = successes[0];
    pairing.approvePairingSession({ authenticatedUserId: ownerUid, pairingId: winner.pairingId! });

    const firstExchange = pairing.exchangeApprovedPairing({
      pairingId: winner.pairingId!,
      claimSecret: winner.claimSecret!
    });
    assert.equal(firstExchange.status, 200);

    // Próba ponownego odbioru sesji (replay attack) -> 409 PAIRING_ALREADY_USED
    const replayExchange = pairing.exchangeApprovedPairing({
      pairingId: winner.pairingId!,
      claimSecret: winner.claimSecret!
    });
    assert.equal(replayExchange.status, 409);
    assert.equal(replayExchange.code, 'PAIRING_ALREADY_USED');
    assert.equal(replayExchange.token, undefined);

    // Próba ponownego skanu zużytego tokenu QR -> 409 PAIRING_ALREADY_USED
    const rescan = pairing.claimPairingToken({ pairingToken: created.pairingToken! });
    assert.equal(rescan.status, 409);
    assert.equal(rescan.code, 'PAIRING_ALREADY_USED');
  });
});

test('Stage 7: Wygaśnięcie, odrzucenie, anulowanie oraz izolacja między kontami i ochrona claimSecret', async () => {
  await withTempPairingEnv(async ({ identity, pairing }) => {
    const ownerA = identity.activateOrLinkUserId({ authenticatedUserId: null, preferredName: 'UserA' });
    const ownerB = identity.activateOrLinkUserId({ authenticatedUserId: null, preferredName: 'UserB' });

    // Krótki TTL (25 ms) — weryfikacja wygaśnięcia
    const expiring = pairing.createPairingSession({
      authenticatedUserId: ownerA.user!.id,
      initiatorDeviceId: ownerA.deviceId!,
      ttlMs: 25
    });
    await new Promise((r) => setTimeout(r, 45));
    const claimExpired = pairing.claimPairingToken({ pairingToken: expiring.pairingToken! });
    assert.equal(claimExpired.status, 410);
    assert.equal(claimExpired.code, 'PAIRING_EXPIRED');

    // Nowa sesja — test izolacji i odrzucenia
    const active = pairing.createPairingSession({
      authenticatedUserId: ownerA.user!.id,
      initiatorDeviceId: ownerA.deviceId!
    });
    const claim = pairing.claimPairingToken({ pairingToken: active.pairingToken! });
    assert.equal(claim.status, 200);

    // User B nie może odpytać ani zatwierdzić sesji Usera A
    const foreignStatus = pairing.getPairingStatusForOwner({
      authenticatedUserId: ownerB.user!.id,
      pairingId: active.pairingId!
    });
    assert.equal(foreignStatus.status, 404);
    const foreignApprove = pairing.approvePairingSession({
      authenticatedUserId: ownerB.user!.id,
      pairingId: active.pairingId!
    });
    assert.equal(foreignApprove.status, 404);

    // User A odrzuca żądanie
    const rejected = pairing.rejectPairingSession({
      authenticatedUserId: ownerA.user!.id,
      pairingId: active.pairingId!
    });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.pairing?.status, 'rejected');

    // Atakujący ze złym claimSecret nie może nawet poznać statusu odrzucenia (401)
    const attackerPoll = pairing.exchangeApprovedPairing({
      pairingId: active.pairingId!,
      claimSecret: 'kqc_000000000000000000000000000000000000000000000000'
    });
    assert.equal(attackerPoll.status, 401);

    // Uprawnione urządzenie z prawidłowym claimSecret dostaje 403 PAIRING_REJECTED
    const claimerPoll = pairing.exchangeApprovedPairing({
      pairingId: active.pairingId!,
      claimSecret: claim.claimSecret!
    });
    assert.equal(claimerPoll.status, 403);
    assert.equal(claimerPoll.code, 'PAIRING_REJECTED');

    // Test limitu aktywnych sesji + anulowania przez urządzenie zgłaszające
    const batch: string[] = [];
    for (let i = 0; i <= MAX_ACTIVE_PAIRINGS_PER_USER; i++) {
      const s = pairing.createPairingSession({
        authenticatedUserId: ownerA.user!.id,
        initiatorDeviceId: ownerA.deviceId!
      });
      batch.push(s.pairingToken!);
    }
    const oldestClaim = pairing.claimPairingToken({ pairingToken: batch[0] });
    assert.equal(oldestClaim.status, 410);
    assert.equal(oldestClaim.code, 'PAIRING_CANCELLED');

    const latestClaim = pairing.claimPairingToken({ pairingToken: batch[batch.length - 1] });
    assert.equal(latestClaim.status, 200);
    const cancelledByClaimer = pairing.cancelPairingSession({
      pairingId: latestClaim.pairingId!,
      claimSecret: latestClaim.claimSecret!
    });
    assert.equal(cancelledByClaimer.status, 200);
    assert.equal(cancelledByClaimer.pairingStatus, 'cancelled');
  });
});

test('Stage 7: Kontrakt endpointów HTTP parowania QR i rate-limitingu w viteKerykioPlugin.ts i authService.ts', () => {
  const pluginSrc = readFileSync(resolve('viteKerykioPlugin.ts'), 'utf-8');
  const authSrc = readFileSync(resolve('src/services/authService.ts'), 'utf-8');

  for (const endpoint of [
    '/api/auth/pairing/create',
    '/api/auth/pairing/claim',
    '/api/auth/pairing/exchange',
    '\\\/auth\\\/pairing\\\/(qrp_[a-f0-9]+)\\\/(status|approve|reject|cancel)'
  ]) {
    assert.ok(pluginSrc.includes(endpoint), `Brak endpointu ${endpoint} w viteKerykioPlugin.ts`);
  }

  assert.ok(pluginSrc.includes('pairing_create:'));
  assert.ok(pluginSrc.includes('pairing_claim:'));
  assert.ok(pluginSrc.includes('pairing_exchange:'));
  assert.ok(pluginSrc.includes('pairing_approve:'));
  assert.ok(pluginSrc.includes('devicePairingStore.runExclusive'));
  assert.ok(pluginSrc.includes('setSessionCookies(res, result.token)'));

  for (const method of [
    'createQrPairingSession',
    'getQrPairingStatus',
    'approveQrPairingSession',
    'rejectQrPairingSession',
    'cancelQrPairingSession',
    'claimQrPairing',
    'exchangeQrPairing'
  ]) {
    assert.ok(authSrc.includes(method), `Brak metody ${method} w authService.ts`);
  }
});
