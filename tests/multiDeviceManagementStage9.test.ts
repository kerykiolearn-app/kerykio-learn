import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AccountIdentityStore, sanitizeUserAgentToDevice } from '../src/server/accountIdentityStore.ts';
import { AccountSyncBroker } from '../src/server/accountSyncBroker.ts';
import {
  detectBrowserAndOsLabel,
  extractModelFromUserAgentString,
  formatFriendlyDeviceModel
} from '../src/utils/deviceIdentityClient.ts';

function withTempStore<T>(
  fn: (ctx: { dir: string; authDir: string; store: AccountIdentityStore }) => Promise<T> | T
): Promise<T> | T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage9-mgmt-'));
  const authDir = path.join(dir, 'auth');
  const usersDir = path.join(dir, 'users');
  fs.mkdirSync(authDir, { recursive: true });
  fs.mkdirSync(usersDir, { recursive: true });
  const store = new AccountIdentityStore({ authDir, usersDir });
  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    const res = fn({ dir, authDir, store });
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

test('Stage 9: Lista aktywnych urządzeń, odłączenie wybranego urządzenia i wylogowanie pozostałych sesji', async () => {
  await withTempStore(({ store }) => {
    const created = store.activateOrLinkUserId({
      authenticatedUserId: null,
      preferredName: 'Alicja',
      deviceType: 'desktop',
      deviceName: 'Chrome • Windows'
    });
    assert.equal(created.success, true);
    const userId = created.user!.id;
    const tokenDesktop = created.token!;
    const deviceDesktop = created.deviceId!;
    const rk1 = created.recoveryKey!;

    const mobile = store.restoreAccountWithRecoveryKey({
      userId,
      recoveryKey: rk1,
      deviceType: 'mobile',
      deviceName: 'Safari • iPhone'
    });
    assert.equal(mobile.success, true);
    const tokenMobile = mobile.token!;
    const deviceMobile = mobile.deviceId!;

    const tablet = store.restoreAccountWithRecoveryKey({
      userId,
      recoveryKey: rk1,
      deviceType: 'tablet',
      deviceName: 'Firefox • iPad'
    });
    assert.equal(tablet.success, true);
    const tokenTablet = tablet.token!;
    const deviceTablet = tablet.deviceId!;

    // Lista widziana z desktopa nie zawiera hashy ani tokenów
    const activeFromDesktop = store.listActiveSessionsForUser(userId, tokenDesktop);
    assert.equal(activeFromDesktop.length, 3);
    for (const dev of activeFromDesktop) {
      assert.ok(!('tokenHash' in dev), 'Sesja publiczna nie może zawierać tokenHash');
      assert.ok(!('token' in dev), 'Sesja publiczna nie może zawierać surowego tokenu');
    }
    assert.equal(activeFromDesktop.find((d) => d.deviceId === deviceDesktop)?.isCurrent, true);
    assert.equal(activeFromDesktop.find((d) => d.deviceId === deviceMobile)?.isCurrent, false);

    // Odłączenie samego tabletu
    const revokedSingle = store.revokeDeviceSessionForUser(userId, deviceTablet, 'revoked_by_user');
    assert.equal(revokedSingle, 1);

    const authTabletAfter = store.inspectSession(tokenTablet);
    assert.equal(authTabletAfter.valid, false);
    assert.equal(authTabletAfter.reason, 'revoked');

    const authMobileStillActive = store.inspectSession(tokenMobile);
    assert.equal(authMobileStillActive.valid, true);

    // Wylogowanie wszystkich innych urządzeń z perspektywy desktopa
    const revokedOthers = store.revokeOtherSessionsForUser(userId, tokenDesktop, 'revoked_other_devices');
    assert.equal(revokedOthers, 1);

    assert.equal(store.inspectSession(tokenMobile).valid, false);
    assert.equal(store.inspectSession(tokenMobile).reason, 'revoked');
    assert.equal(store.inspectSession(tokenDesktop).valid, true);

    const remaining = store.listActiveSessionsForUser(userId, tokenDesktop);
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].deviceId, deviceDesktop);
  });
});

test('Stage 9: Rotacja Klucza Odzyskiwania unieważnia stary klucz i nie zamyka aktywnych sesji', async () => {
  await withTempStore(({ store }) => {
    const created = store.activateOrLinkUserId({
      authenticatedUserId: null,
      preferredName: 'Piotr',
      deviceType: 'desktop'
    });
    assert.equal(created.success, true);
    const userId = created.user!.id;
    const activeToken = created.token!;
    const oldKey = created.recoveryKey!;

    const rotated = store.rotateRecoveryKey(userId);
    assert.equal(rotated.success, true);
    assert.ok(rotated.recoveryKey && rotated.recoveryKey.startsWith('KREC-'));
    assert.notEqual(rotated.recoveryKey, oldKey);

    // Aktywna sesja działa nadal
    assert.equal(store.inspectSession(activeToken).valid, true);

    // Stary klucz zostaje odrzucony
    const restoreOld = store.restoreAccountWithRecoveryKey({
      userId,
      recoveryKey: oldKey,
      deviceType: 'mobile'
    });
    assert.equal(restoreOld.success, false);

    // Nowy klucz działa
    const restoreNew = store.restoreAccountWithRecoveryKey({
      userId,
      recoveryKey: rotated.recoveryKey!,
      deviceType: 'mobile'
    });
    assert.equal(restoreNew.success, true);
    assert.equal(restoreNew.user?.id, userId);
  });
});

test('Stage 9: Broker SSE selektywnie rozgłasza session_revoked (targetDeviceId oraz exceptDeviceId)', () => {
  const broker = new AccountSyncBroker();
  const makeMockReq = () => ({ on: () => {} });
  const makeMockRes = () => {
    const frames: string[] = [];
    const handlers: Record<string, () => void> = {};
    let ended = false;
    return {
      statusCode: 0,
      frames,
      isEnded: () => ended,
      setHeader: () => {},
      write: (chunk: string) => {
        frames.push(String(chunk));
        return true;
      },
      flushHeaders: () => {},
      end: () => {
        ended = true;
      },
      on: (ev: string, fn: () => void) => {
        handlers[ev] = fn;
      }
    };
  };

  const resDesktop = makeMockRes();
  const resPhone = makeMockRes();
  const resTablet = makeMockRes();

  const unsubDesktop = broker.subscribe(makeMockReq() as any, resDesktop as any, {
    accountId: 'KL-UID-ACC1',
    deviceId: 'dev_desktop',
    currentRevision: 10,
    currentUpdatedAt: new Date().toISOString()
  });
  const unsubPhone = broker.subscribe(makeMockReq() as any, resPhone as any, {
    accountId: 'KL-UID-ACC1',
    deviceId: 'dev_phone',
    currentRevision: 10,
    currentUpdatedAt: new Date().toISOString()
  });
  const unsubTablet = broker.subscribe(makeMockReq() as any, resTablet as any, {
    accountId: 'KL-UID-ACC1',
    deviceId: 'dev_tablet',
    currentRevision: 10,
    currentUpdatedAt: new Date().toISOString()
  });

  // Odwołanie pojedynczego urządzenia: tylko tablet dostaje session_revoked
  broker.publishSessionRevoked({
    accountId: 'KL-UID-ACC1',
    targetDeviceId: 'dev_tablet',
    reason: 'revoked_by_user'
  });
  assert.equal(resTablet.isEnded(), true);
  assert.ok(resTablet.frames.some((f) => f.includes('event: session_revoked')));
  assert.equal(resPhone.isEnded(), false);
  assert.equal(resDesktop.isEnded(), false);

  // Wylogowanie pozostałych oprócz desktopa: phone odpada, desktop zostaje podłączony
  broker.publishSessionRevoked({
    accountId: 'KL-UID-ACC1',
    exceptDeviceId: 'dev_desktop',
    reason: 'revoked_other_devices'
  });
  assert.equal(resPhone.isEnded(), true);
  assert.ok(resPhone.frames.some((f) => f.includes('event: session_revoked')));
  assert.equal(resDesktop.isEnded(), false);
  assert.ok(!resDesktop.frames.some((f) => f.includes('event: session_revoked')));

  unsubDesktop();
  unsubPhone();
  unsubTablet();
});

test('Stage 9: Endpointy backendu, authService i UI spełniają kontrakty bezpieczeństwa oraz izolacji trybu', () => {
  const pluginSrc = readFileSync(resolve('viteKerykioPlugin.ts'), 'utf-8');
  const authSrc = readFileSync(resolve('src/services/authService.ts'), 'utf-8');
  const panelSrc = readFileSync(resolve('src/components/profile/ConnectedDevicesPanel.tsx'), 'utf-8');
  const profileSrc = readFileSync(resolve('src/components/profile/ProfileView.tsx'), 'utf-8');
  const settingsSrc = readFileSync(resolve('src/components/settings/SettingsView.tsx'), 'utf-8');
  const appSrc = readFileSync(resolve('src/App.tsx'), 'utf-8');

  // Backend endpoints + guardy
  assert.ok(pluginSrc.includes("'/api/auth/devices'"));
  assert.ok(pluginSrc.includes("'/api/auth/devices/revoke-others'"));
  assert.ok(pluginSrc.includes('SELF_REVOKE_USE_LOGOUT'));
  assert.ok(pluginSrc.includes('publishSessionRevoked'));
  assert.ok(pluginSrc.includes('rotate_rk:'));

  // AuthService
  assert.ok(authSrc.includes('export interface ConnectedDeviceSession'));
  assert.ok(authSrc.includes('listConnectedDevices('));
  assert.ok(authSrc.includes('revokeDeviceSession('));
  assert.ok(authSrc.includes('revokeOtherDeviceSessions('));
  assert.ok(authSrc.includes('preserveSessionError'));

  // UI & Non-Personalized Lock + brak zapisu recoveryKey w localStorage
  assert.ok(panelSrc.includes('if (!isPersonalized)'));
  assert.ok(!panelSrc.includes('localStorage.setItem'));
  assert.ok(panelSrc.includes('Wyloguj to urządzenie'));
  assert.ok(panelSrc.includes('Wyloguj wszystkie inne urządzenia'));
  assert.ok(panelSrc.includes('Odnów Klucz Odzyskiwania'));

  // Montowanie w ProfileView i SettingsView oraz baner w App.tsx
  assert.ok(profileSrc.includes('<ConnectedDevicesPanel'));
  assert.ok(settingsSrc.includes('<ConnectedDevicesPanel'));
  assert.ok(appSrc.includes('data-testid="session-revoked-banner"'));
  assert.ok(appSrc.includes('Połącz ponownie'));

  // Rozpoznawanie modelu urządzenia i własne nazwy urządzeń
  const securitySrc = readFileSync(resolve('src/server/securityHardening.ts'), 'utf-8');
  assert.ok(pluginSrc.toLowerCase().includes('x-kerykio-device-name'));
  assert.ok(securitySrc.includes('X-Kerykio-Device-Name'));
  assert.ok(pluginSrc.includes("'/api/auth/devices/'") && pluginSrc.includes('/rename'));
  assert.ok(authSrc.includes('renameDeviceSession('));
  assert.ok(panelSrc.includes('<Pencil'));
});

test('Stage 9+: Rozpoznawanie modelu Android (UA + Client Hints), ignorowanie zamrożonego "K" oraz własna nazwa urządzenia', async () => {
  const frozenAndroidUa =
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  const legacySamsungUa =
    'Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

  // Zamrożony token "K" musi być ignorowany, chyba że przyjdzie Sec-CH-UA-Model z high-entropy Client Hints
  assert.equal(extractModelFromUserAgentString(frozenAndroidUa), '');
  assert.equal(extractModelFromUserAgentString(legacySamsungUa), 'Samsung SM-A546B');
  assert.equal(formatFriendlyDeviceModel('SM-S918B'), 'Samsung SM-S918B');

  const frozenFallback = sanitizeUserAgentToDevice(frozenAndroidUa);
  assert.equal(frozenFallback.deviceName, 'Chrome • Android');
  assert.equal(frozenFallback.deviceType, 'mobile');

  const withClientHint = sanitizeUserAgentToDevice(frozenAndroidUa, '"SM-S918B"');
  assert.equal(withClientHint.deviceName, 'Chrome • Android (Samsung SM-S918B)');
  assert.equal(withClientHint.deviceType, 'mobile');

  const fromLegacyUa = detectBrowserAndOsLabel(legacySamsungUa);
  assert.equal(fromLegacyUa.deviceName, 'Chrome • Android (Samsung SM-A546B)');
  assert.equal(fromLegacyUa.deviceType, 'mobile');

  await withTempStore(({ store }) => {
    const activated = store.activateOrLinkUserId({
      preferredName: 'Piotr',
      deviceId: 'dev_test_phone_001',
      userAgent: frozenAndroidUa
    });
    assert.equal(activated.success, true);
    const userId = activated.user!.id;
    const phoneDeviceId = activated.deviceId!;

    // 1. Automatyczna aktualizacja domyślnej nazwy "Chrome • Android" po wykryciu dokładnego modelu z klienta
    const upgraded = store.refreshSessionDeviceNameIfDefault(
      userId,
      phoneDeviceId,
      'Chrome • Android (Samsung SM-S918B)',
      'mobile'
    );
    assert.equal(upgraded, true);
    let currentList = store.listActiveSessionsForUser(userId, activated.token!);
    assert.equal(currentList[0].deviceName, 'Chrome • Android (Samsung SM-S918B)');
    assert.equal(Boolean(currentList[0].customName), false);

    // 2. Ręczna zmiana nazwy na własną + zachowanie przy kolejnym odświeżeniu i ponownym połączeniu
    const renamed = store.renameDeviceSessionForUser(userId, phoneDeviceId, 'Telefon Piotra (S23 Ultra)');
    assert.equal(renamed.success, true);
    assert.equal(renamed.deviceName, 'Telefon Piotra (S23 Ultra)');

    const afterRefresh = store.refreshSessionDeviceNameIfDefault(
      userId,
      phoneDeviceId,
      'Chrome • Android (Pixel 8)',
      'mobile'
    );
    assert.equal(afterRefresh, false);
    currentList = store.listActiveSessionsForUser(userId, activated.token!);
    assert.equal(currentList[0].deviceName, 'Telefon Piotra (S23 Ultra)');
    assert.equal(currentList[0].customName, true);

    const relinked = store.createDeviceSession(userId, {
      deviceId: phoneDeviceId,
      userAgent: frozenAndroidUa,
      deviceName: 'Chrome • Android'
    });
    const list = store.listActiveSessionsForUser(userId, relinked.token);
    assert.equal(list.length, 1);
    assert.equal(list[0].deviceName, 'Telefon Piotra (S23 Ultra)');
    assert.equal(list[0].customName, true);
  });
});
