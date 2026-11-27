import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EventEmitter } from 'node:events';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { AccountSyncBroker } from '../src/server/accountSyncBroker.ts';
import {
  applySecurityAndCorsHeaders,
  constantTimeStringEqual,
  isAllowedRequestOrigin,
  isPrivateOrLocalHostname,
  isRequestHttps,
  redactSensitiveData,
  resolveSafeCallerScope,
  sanitizeTextForLog
} from '../src/server/securityHardening.ts';

function createMockRes() {
  const headers: Record<string, string | string[]> = {};
  const res: any = new EventEmitter();
  res.statusCode = 200;
  res.writableEnded = false;
  res.destroyed = false;
  res.setHeader = (k: string, v: string | string[]) => {
    headers[k.toLowerCase()] = v;
  };
  res.getHeader = (k: string) => headers[k.toLowerCase()];
  res.write = () => true;
  res.end = () => {
    res.writableEnded = true;
  };
  return { res, headers };
}

test('Stage 11: Ścisła walidacja Origin (CORS bez wildcard *) i ochrona przed zewnętrznym CSRF', () => {
  assert.equal(isPrivateOrLocalHostname('localhost'), true);
  assert.equal(isPrivateOrLocalHostname('127.0.0.1'), true);
  assert.equal(isPrivateOrLocalHostname('192.168.0.69'), true);
  assert.equal(isPrivateOrLocalHostname('10.24.1.5'), true);
  assert.equal(isPrivateOrLocalHostname('172.16.0.10'), true);
  assert.equal(isPrivateOrLocalHostname('172.32.0.1'), false);
  assert.equal(isPrivateOrLocalHostname('8.8.8.8'), false);

  assert.equal(isAllowedRequestOrigin('https://localhost:5173', 'localhost:5173'), true);
  assert.equal(isAllowedRequestOrigin('https://192.168.0.69:5173', 'localhost:5173'), true);
  assert.equal(isAllowedRequestOrigin('https://evil.example', 'localhost:5173'), false);
  assert.equal(isAllowedRequestOrigin('null', 'localhost:5173'), false);
  assert.equal(isAllowedRequestOrigin('javascript:alert(1)', 'localhost:5173'), false);

  // Dozwolony Origin z LAN + HTTPS -> odbija dokładny Origin + Allow-Credentials + no-store + security headers
  const lanReq: any = {
    method: 'POST',
    headers: { origin: 'https://192.168.0.69:5173', host: '192.168.0.69:5173' },
    socket: { encrypted: true }
  };
  const lan = createMockRes();
  const lanCtx = applySecurityAndCorsHeaders(lanReq, lan.res, '/api/auth/devices');
  assert.equal(lanCtx.originAllowed, true);
  assert.equal(lanCtx.isHttps, true);
  assert.equal(lan.headers['access-control-allow-origin'], 'https://192.168.0.69:5173');
  assert.notEqual(lan.headers['access-control-allow-origin'], '*');
  assert.equal(lan.headers['access-control-allow-credentials'], 'true');
  assert.equal(lan.headers['x-content-type-options'], 'nosniff');
  assert.equal(lan.headers['x-frame-options'], 'SAMEORIGIN');
  assert.equal(lan.headers['referrer-policy'], 'no-referrer');
  assert.ok(String(lan.headers['cache-control']).includes('no-store'));

  // Zewnętrzny Origin -> zablokowany, brak Access-Control-Allow-Origin
  const evilReq: any = {
    method: 'POST',
    headers: { origin: 'https://attacker.example', host: 'localhost:5173' },
    socket: { encrypted: false }
  };
  const evil = createMockRes();
  const evilCtx = applySecurityAndCorsHeaders(evilReq, evil.res, '/api/user/sync');
  assert.equal(evilCtx.originPresent, true);
  assert.equal(evilCtx.originAllowed, false);
  assert.equal(evil.headers['access-control-allow-origin'], undefined);
  assert.equal(isRequestHttps({ headers: { 'x-forwarded-proto': 'https' } }), true);
});

test('Stage 11: Brak wycieku tokenów Bearer/gościa w callerScope, logach oraz bezpieczne porównanie stałoczasowe', () => {
  const rawBearer = 'Bearer kl_super_secret_token_value_123456';
  const rawGuest = 'guest_secret_session_xyz_987';

  // Dla uwierzytelnionego użytkownika scope używa wyłącznie kanonicznego userId
  const authScope = resolveSafeCallerScope('KL-UID-ABCD-EFGH', {
    headers: { authorization: rawBearer, 'x-guest-session-id': rawGuest }
  });
  assert.equal(authScope, 'user:KL-UID-ABCD-EFGH');
  assert.ok(!authScope.includes('super_secret'));

  // Dla gościa/niezalogowanego klucz jest zawsze skrótem SHA-256 — nigdy surowym tokenem/kluczem
  const guestScope = resolveSafeCallerScope(null, {
    headers: { 'x-guest-session-id': rawGuest }
  });
  assert.ok(guestScope.startsWith('guest_'));
  assert.ok(!guestScope.includes(rawGuest));

  const bearerFallbackScope = resolveSafeCallerScope(null, {
    headers: { authorization: rawBearer }
  });
  assert.ok(bearerFallbackScope.startsWith('token_'));
  assert.ok(!bearerFallbackScope.includes('super_secret'));

  // Redakcja logów i obiektów
  const cleanedUrl = sanitizeTextForLog('GET /?pair=kqp_abcdef1234567890&ok=1 Header Bearer tok_1234567890abcd');
  assert.ok(!cleanedUrl.includes('kqp_abcdef'));
  assert.ok(!cleanedUrl.includes('tok_1234567890'));

  const redacted = redactSensitiveData({
    userId: 'KL-UID-1111-2222',
    recoveryKey: 'KREC-AAAA-BBBB-CCCC-DDDD',
    claimSecret: 'kqc_secret999',
    nested: { authorization: 'Bearer abcdef', note: 'Bezpieczna notatka' }
  });
  assert.equal(redacted.userId, 'KL-UID-1111-2222');
  assert.equal(redacted.recoveryKey, '[REDACTED]');
  assert.equal(redacted.claimSecret, '[REDACTED]');
  assert.equal(redacted.nested.authorization, '[REDACTED]');
  assert.equal(redacted.nested.note, 'Bezpieczna notatka');

  assert.equal(constantTimeStringEqual('482910', '482910'), true);
  assert.equal(constantTimeStringEqual('482910', '482911'), false);
  assert.equal(constantTimeStringEqual('short', 'much_longer_value'), false);
});

test('Stage 11: Ograniczenie pamięci Rate Limitera, limit połączeń SSE per konto i sanityzacja nazwy urządzenia', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage11-sec-'));
  try {
    const authDir = path.join(dir, 'auth');
    const usersDir = path.join(dir, 'users');
    fs.mkdirSync(authDir, { recursive: true });
    fs.mkdirSync(usersDir, { recursive: true });
    const store = new AccountIdentityStore({ authDir, usersDir });

    // Flood 4500 syntetycznych kluczy do checkRateLimit nie może doprowadzić do niekontrolowanego rozrostu mapy
    for (let i = 0; i < 4500; i++) {
      store.checkRateLimit(`ip_flood_${i}`, 5, 60_000);
    }
    const mapSize = ((store as any).rateLimits as Map<string, unknown>).size;
    assert.ok(mapSize <= 4096, `Expected bounded rateLimits size <= 4096, got ${mapSize}`);

    // Sanityzacja potencjalnych znaczników HTML/control chars przy zmianie nazwy urządzenia
    const activated = store.activateOrLinkUserId({ preferredName: 'Kuba' });
    assert.equal(activated.success, true);
    const renameRes = store.renameDeviceSessionForUser(
      activated.user!.id,
      activated.deviceId!,
      'Telefon <script>alert(1)</script>\n\tKuba'
    );
    assert.equal(renameRes.success, true);
    assert.ok(!renameRes.deviceName!.includes('<'));
    assert.ok(!renameRes.deviceName!.includes('>'));
    assert.ok(!renameRes.deviceName!.includes('\n'));

    // Limit subskrybentów SSE per konto (MAX = 12) nie pozwala wyczerpać deskryptorów
    const broker = new AccountSyncBroker();
    const cleanups: Array<() => void> = [];
    for (let i = 0; i < 16; i++) {
      const req: any = new EventEmitter();
      const { res } = createMockRes();
      cleanups.push(
        broker.subscribe(req, res, {
          accountId: activated.user!.id,
          deviceId: `dev_${i}`,
          currentRevision: 1,
          currentUpdatedAt: new Date().toISOString()
        })
      );
    }
    assert.equal(broker.getActiveSubscriberCount(activated.user!.id), 12);
    cleanups.forEach((fn) => fn());
    assert.equal(broker.getActiveSubscriberCount(activated.user!.id), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Stage 11: Kontrakty zabezpieczeń w viteKerykioPlugin.ts (brak Access-Control-Allow-Origin: *, brak wycieku logów i pełne limity zapytań)', () => {
  const pluginSrc = readFileSync(resolve('viteKerykioPlugin.ts'), 'utf-8');

  assert.equal(pluginSrc.includes("'Access-Control-Allow-Origin', '*'"), false);
  assert.ok(pluginSrc.includes('applySecurityAndCorsHeaders('));
  assert.ok(pluginSrc.includes('ORIGIN_NOT_ALLOWED'));
  assert.ok(pluginSrc.includes('URL_SECRET_FORBIDDEN'));
  assert.ok(pluginSrc.includes('resolveSafeCallerScope('));
  assert.ok(pluginSrc.includes('; Secure'));

  // Brak surowego zapisu req.headers['authorization'] jako klucza callerScope i brak logowania kodu resetu / body.slice
  assert.equal(pluginSrc.includes("req.headers['authorization'] || req.headers['x-guest-session-id']"), false);
  assert.equal(pluginSrc.includes('body.slice(0, 200)'), false);
  assert.equal(pluginSrc.includes('KOD: >> ${code} <<'), false);

  // Pełne rate-limiting na pozostałych endpointach auth i sync
  assert.ok(pluginSrc.includes('login:'));
  assert.ok(pluginSrc.includes('register:'));
  assert.ok(pluginSrc.includes('verify:'));
  assert.ok(pluginSrc.includes('forgot_pw:'));
  assert.ok(pluginSrc.includes('reset_pw:'));
  assert.ok(pluginSrc.includes('devices_revoke:'));
  assert.ok(pluginSrc.includes('devices_revoke_others:'));
  assert.ok(pluginSrc.includes('devices_rename:'));
  assert.ok(pluginSrc.includes('user_sync_'));
  assert.ok(pluginSrc.includes('sync_stream:'));
});
