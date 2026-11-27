import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectBrowserAndOsLabel, resolveOsLabelWithVersion } from '../src/utils/deviceIdentityClient.ts';
import { AccountIdentityStore, sanitizeUserAgentToDevice } from '../src/server/accountIdentityStore.ts';
import { atomicWriteJsonSync } from '../src/server/atomicFileWrite.ts';
import { authService, CURRENT_ACCOUNT_KEY, DEVICE_ID_KEY, TOKEN_KEY } from '../src/services/authService.ts';

function createTempStore() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage13-'));
  const authDir = path.join(root, 'auth');
  const usersDir = path.join(root, 'users');
  fs.mkdirSync(authDir, { recursive: true });
  fs.mkdirSync(usersDir, { recursive: true });
  const store = new AccountIdentityStore({ authDir, usersDir });
  return {
    store,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true })
  };
}

test('OS version detection: Windows 11/10/8.1/7, macOS, Android, iOS & backwards compatibility', () => {
  const winChromeUa =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
  const winEdgeUa =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36 Edg/134.0.0.0';

  // Zamrożony UA bez Client Hints zachowuje bazową nazwę (zgodność ze Stage 1)
  assert.equal(detectBrowserAndOsLabel(winChromeUa).deviceName, 'Chrome • Windows');

  // Client Hints Windows 11 (platformVersion >= 13) i Windows 10 (1..12)
  assert.equal(
    sanitizeUserAgentToDevice(winChromeUa, undefined, '"Windows"', '"15.0.0"').deviceName,
    'Chrome • Windows 11'
  );
  assert.equal(
    sanitizeUserAgentToDevice(winEdgeUa, undefined, '"Windows"', '"10.0.0"').deviceName,
    'Edge • Windows 10'
  );
  assert.equal(resolveOsLabelWithVersion(winChromeUa, { platform: 'Windows', platformVersion: '0.3.0' }), 'Windows 8.1');
  assert.equal(resolveOsLabelWithVersion(winChromeUa, { platform: 'Windows', platformVersion: '0.1.0' }), 'Windows 7');

  // Starsze UA bez UA-CH
  assert.equal(
    detectBrowserAndOsLabel('Mozilla/5.0 (Windows NT 6.1; Win64; x64) Chrome/109.0.0.0 Safari/537.36').deviceName,
    'Chrome • Windows 7'
  );
  assert.equal(
    detectBrowserAndOsLabel('Mozilla/5.0 (Windows NT 6.3; Win64; x64) Chrome/109.0.0.0 Safari/537.36').deviceName,
    'Chrome • Windows 8.1'
  );

  // macOS, Android, iOS
  assert.equal(
    sanitizeUserAgentToDevice(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/134.0.0.0 Safari/537.36',
      undefined,
      '"macOS"',
      '"15.2.0"'
    ).deviceName,
    'Chrome • macOS 15'
  );
  assert.equal(
    sanitizeUserAgentToDevice(
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
      '"SM-S936B"',
      '"Android"',
      '"15.0.0"'
    ).deviceName,
    'Samsung Internet • Android 15 (Samsung SM-S936B)'
  );
  assert.equal(
    detectBrowserAndOsLabel(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
      undefined,
      { platform: 'iOS', platformVersion: '18.2' }
    ).deviceName,
    'Safari • iPhone (iOS 18)'
  );
});

test('Session device upgrade: Chrome • Windows automatycznie aktualizuje się do Chrome • Windows 11 bez nadpisywania własnych nazw', () => {
  const { store, cleanup } = createTempStore();
  try {
    const activated = store.activateOrLinkUserId({
      preferredName: 'TesterOS',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0 Safari/537.36'
    });
    assert.equal(activated.success, true);
    const uid = activated.user!.id;
    const devId = activated.deviceId!;

    // Początkowa nazwa bez Client Hints
    let sessions = store.listActiveSessionsForUser(uid, activated.token!);
    assert.equal(sessions[0].deviceName, 'Chrome • Windows');

    // Aktualizacja po wykryciu Windows 11 z Sec-CH-UA-Platform-Version / client navigator.userAgentData
    const upgradedPc = store.refreshSessionDeviceNameIfDefault(uid, devId, 'Chrome • Windows 11', 'desktop');
    assert.equal(upgradedPc, true);
    sessions = store.listActiveSessionsForUser(uid, activated.token!);
    assert.equal(sessions[0].deviceName, 'Chrome • Windows 11');

    // Starsze zapytanie bez Client Hints NIE cofa nazwy z powrotem do 'Chrome • Windows'
    const downgradeAttempt = store.refreshSessionDeviceNameIfDefault(uid, devId, 'Chrome • Windows', 'desktop');
    assert.equal(downgradeAttempt, false);
    sessions = store.listActiveSessionsForUser(uid, activated.token!);
    assert.equal(sessions[0].deviceName, 'Chrome • Windows 11');

    // Ręczna nazwa własna pozostaje chroniona
    store.renameDeviceSessionForUser(uid, devId, 'Komputer domowy');
    const overwriteCustom = store.refreshSessionDeviceNameIfDefault(uid, devId, 'Edge • Windows 11', 'desktop');
    assert.equal(overwriteCustom, false);
    sessions = store.listActiveSessionsForUser(uid, activated.token!);
    assert.equal(sessions[0].deviceName, 'Komputer domowy');
  } finally {
    cleanup();
  }
});

test('Session persistence: tryRestoreServerCookieSession odtwarza sesję z /api/auth/bootstrap po restarcie przeglądarki mobilnej', async () => {
  const origWindow = (globalThis as any).window;
  const origDocument = (globalThis as any).document;
  const origFetch = globalThis.fetch;
  const origStorage = (globalThis as any).localStorage;

  const storeMap = new Map<string, string>();
  const fakeStorage: any = {
    get length() {
      return storeMap.size;
    },
    key: (i: number) => Array.from(storeMap.keys())[i] ?? null,
    getItem: (k: string) => storeMap.get(k) ?? null,
    setItem: (k: string, v: string) => {
      storeMap.set(k, String(v));
    },
    removeItem: (k: string) => {
      storeMap.delete(k);
    },
    clear: () => {
      storeMap.clear();
    }
  };

  let cookieJar = '';
  const fakeDoc: any = {
    get cookie() {
      return cookieJar;
    },
    set cookie(val: string) {
      cookieJar = val;
    }
  };

  try {
    (globalThis as any).localStorage = fakeStorage;
    (globalThis as any).document = fakeDoc;
    (globalThis as any).window = { location: { protocol: 'https:', href: 'https://192.168.0.69:5173/' } };

    // Przypadek 1: brak sesji na serwerze (Gość)
    globalThis.fetch = (async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({ success: true, authenticated: false, code: 'NO_SESSION' })
      }) as any);

    (authService as any).init();
    const none = await authService.tryRestoreServerCookieSession();
    assert.equal(none, null);
    assert.equal(authService.getCurrentAccount().isGuest, true);
    assert.equal(authService.isAuthenticated(), false);

    // Przypadek 2: przeglądarka zamknięta -> localStorage i JS marker puste, ale HttpOnly kerykio_session ważne na serwerze
    fakeStorage.clear();
    cookieJar = '';
    globalThis.fetch = (async (url: any) => {
      assert.equal(String(url), '/api/auth/bootstrap');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          authenticated: true,
          token: 'restored-session-token-mobile-123',
          deviceId: 'dev_mobile_samsung_01',
          user: {
            id: 'KL-UID-MOB-TEST1',
            uniqueStudentId: 'KL-UID-MOB-TEST1',
            deviceId: 'dev_mobile_samsung_01',
            hasRecoveryKey: true,
            name: 'Paweł',
            username: '#pawel',
            isEmailVerified: true,
            createdAt: '2026-11-15T10:00:00.000Z'
          }
        })
      } as any;
    });

    const restored = await authService.tryRestoreServerCookieSession();
    assert.ok(restored);
    assert.equal(restored?.id, 'KL-UID-MOB-TEST1');
    assert.equal(restored?.isGuest, false);
    assert.equal(authService.isAuthenticated(), true);
    assert.equal(authService.getToken(), 'restored-session-token-mobile-123');
    assert.equal(fakeStorage.getItem(TOKEN_KEY), 'restored-session-token-mobile-123');
    assert.equal(fakeStorage.getItem(DEVICE_ID_KEY), 'dev_mobile_samsung_01');
    assert.ok(fakeStorage.getItem(CURRENT_ACCOUNT_KEY)?.includes('KL-UID-MOB-TEST1'));
    assert.match(cookieJar, /kerykio_token=1/);
    assert.match(cookieJar, /max-age=2592000/i);
    assert.match(cookieJar, /expires=/i);
    assert.match(cookieJar, /Secure/i);
  } finally {
    globalThis.fetch = origFetch;
    (globalThis as any).document = origDocument;
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origStorage;
    (authService as any).token = null;
    (authService as any).deviceId = null;
    (authService as any).currentAccount = null;
    (authService as any).authState = 'UNAUTHENTICATED';
  }
});

test('Backend & Proxy cookie config: setSessionCookies zawiera Expires + Secure + kerykio_token i endpoint /api/auth/bootstrap istnieje', () => {
  const pluginSrc = fs.readFileSync(path.resolve(process.cwd(), 'viteKerykioPlugin.ts'), 'utf8');
  assert.match(pluginSrc, /\/api\/auth\/bootstrap/);
  assert.match(pluginSrc, /kerykio_token=1; Path=\/; SameSite=Lax/);
  assert.match(pluginSrc, /Expires=\$\{expiresUtc\}/);
  assert.match(pluginSrc, /sec-ch-ua-platform-version/);

  const securitySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/server/securityHardening.ts'), 'utf8');
  assert.match(securitySrc, /Sec-CH-UA-Platform-Version/);
  assert.match(pluginSrc, /\[Kerykio API unhandled error\]/);
});

test('Resilient persistence & lazy view recovery: atomicWriteJsonSync i ViewErrorBoundary retry contracts', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-atomic-'));
  try {
    const nestedFile = path.join(root, 'nested', 'dir', 'state.json');
    atomicWriteJsonSync(nestedFile, { ok: true, count: 1 });
    atomicWriteJsonSync(nestedFile, { ok: true, count: 2 });
    const parsed = JSON.parse(fs.readFileSync(nestedFile, 'utf8'));
    assert.deepEqual(parsed, { ok: true, count: 2 });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }

  const boundarySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/common/ViewErrorBoundary.tsx'), 'utf8');
  assert.match(boundarySrc, /isChunkLoadError/);
  assert.match(boundarySrc, /window\.location\.reload\(\)/);
  assert.match(boundarySrc, /retryNonce/);

  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /retryableLazy\(loadTutorView\)/);
  assert.match(appSrc, /retryableLazy\(loadProfileView\)/);
  assert.match(appSrc, /<ViewErrorBoundary viewName="Profil"/);
  assert.match(appSrc, /<ViewErrorBoundary viewName="Ustawienia"/);
});
