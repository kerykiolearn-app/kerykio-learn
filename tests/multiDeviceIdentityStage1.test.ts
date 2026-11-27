import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  generateRecoveryKey,
  generateUniqueStudentId,
  isValidCanonicalAccountId,
  isValidStudentUserId,
  normalizeRecoveryKey,
  normalizeUserId
} from '../src/utils/userIdentity.ts';
import {
  AccountIdentityStore,
  LEGACY_COOKIE_NAMES,
  SESSION_COOKIE_NAME,
  hashSessionToken,
  sanitizeUserAgentToDevice,
  verifyRecoverySecret
} from '../src/server/accountIdentityStore.ts';

function createTempStoreDirs() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage1-'));
  const authDir = path.join(root, 'auth');
  const usersDir = path.join(root, 'users');
  fs.mkdirSync(authDir, { recursive: true });
  fs.mkdirSync(usersDir, { recursive: true });
  return { root, authDir, usersDir };
}

test('STAGE 1 — Multi-Device User ID Unification & Identity Security', async (t) => {
  await t.test('CSPRNG User ID & Recovery Key generation preserves format and uniqueness', () => {
    const generated = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const uid = generateUniqueStudentId();
      assert.match(uid, /^KL-UID-[0-9A-HJ-NP-Z]{4}-[0-9A-HJ-NP-Z]{4}$/);
      assert.ok(isValidStudentUserId(uid));
      assert.ok(isValidCanonicalAccountId(uid));
      generated.add(uid);
    }
    assert.equal(generated.size, 40);

    const rk = generateRecoveryKey();
    assert.match(rk, /^KREC-[0-9A-HJ-NP-Z]{4}-[0-9A-HJ-NP-Z]{4}-[0-9A-HJ-NP-Z]{4}-[0-9A-HJ-NP-Z]{4}$/);
    assert.equal(normalizeRecoveryKey(rk.toLowerCase().replace(/-/g, '')), rk);
  });

  await t.test('Validator preserves legacy KL-UID-XXXXXX & usr_* while rejecting traversal & placeholders', () => {
    assert.ok(isValidStudentUserId('KL-UID-AB12CD'));
    assert.ok(isValidCanonicalAccountId('KL-UID-AB12CD'));
    assert.ok(isValidCanonicalAccountId('usr_1790535516422_eff66f50'));
    assert.equal(normalizeUserId(' kl-uid-ab12cd '), 'KL-UID-AB12CD');
    assert.equal(normalizeUserId(' usr_1790535516422_eff66f50 '), 'usr_1790535516422_eff66f50');

    assert.equal(isValidStudentUserId('KL-UID-ONLINE'), false);
    assert.equal(isValidCanonicalAccountId('guest-123456'), false);
    assert.equal(isValidCanonicalAccountId('../auth'), false);
    assert.equal(isValidCanonicalAccountId('KL-UID-1234/../etc'), false);
  });

  await t.test('Passwordless User ID activation creates hashed session & hashed recovery key without plaintext secret storage', () => {
    const { root, authDir, usersDir } = createTempStoreDirs();
    try {
      const store = new AccountIdentityStore({ authDir, usersDir });
      const legacyLocalId = 'KL-UID-7G9K2P';

      let provisionedUserDir = '';
      const activation = store.activateOrLinkUserId({
        authenticatedUserId: null,
        requestedStudentId: legacyLocalId,
        preferredName: 'Zofia',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36',
        onProvisionUserStorage: (uid) => {
          const dir = store.resolveSafeUserDir(uid)!;
          fs.mkdirSync(dir, { recursive: true });
          provisionedUserDir = dir;
        }
      });

      assert.equal(activation.status, 200);
      assert.equal(activation.success, true);
      assert.equal(activation.isNewAccount, true);
      assert.equal(activation.user?.id, legacyLocalId);
      assert.equal(activation.user?.uniqueStudentId, legacyLocalId);
      assert.ok(activation.token && activation.token.startsWith('kst_'));
      assert.ok(activation.deviceId && activation.deviceId.startsWith('dev_'));
      assert.ok(activation.recoveryKey && activation.recoveryKey.startsWith('KREC-'));
      assert.equal(provisionedUserDir, path.resolve(usersDir, legacyLocalId));

      // Verify sessions.json stores ONLY SHA-256 hash of session token, NEVER plaintext
      const rawSessionsText = fs.readFileSync(store.getSessionsFilePath(), 'utf-8');
      assert.equal(rawSessionsText.includes(activation.token!), false, 'Raw session token must not be written to disk');
      assert.ok(rawSessionsText.includes(`sha256:${hashSessionToken(activation.token!)}`));

      // Verify users.json stores ONLY salted PBKDF2 recovery hash, NEVER plaintext recovery key
      const rawUsersText = fs.readFileSync(store.getUsersFilePath(), 'utf-8');
      assert.equal(rawUsersText.includes(activation.recoveryKey!), false, 'Plaintext recovery key must never be stored');
      assert.ok(verifyRecoverySecret(activation.recoveryKey!, activation.user!.recoveryKeyHash!, activation.user!.recoveryKeySalt!));

      // Verify session resolution
      const resolved = store.resolveSession(activation.token!);
      assert.ok(resolved);
      assert.equal(resolved?.userId, legacyLocalId);
      assert.equal(resolved?.session.deviceName, 'Chrome • Windows');
      assert.equal(resolved?.session.deviceType, 'desktop');

      // SECURITY: Unauthenticated hijack attempt against already-existing KL-UID must fail with 409 Conflict
      const hijackAttempt = store.activateOrLinkUserId({
        authenticatedUserId: null,
        requestedStudentId: legacyLocalId,
        preferredName: 'Attacker'
      });
      assert.equal(hijackAttempt.status, 409);
      assert.equal(hijackAttempt.success, false);
      assert.equal(hijackAttempt.code, 'ACCOUNT_ALREADY_EXISTS');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await t.test('Recovery Key restores existing account onto a second device with independent session & supports rotation', () => {
    const { root, authDir, usersDir } = createTempStoreDirs();
    try {
      const store = new AccountIdentityStore({ authDir, usersDir });
      const created = store.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Marek',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0) Firefox/131.0'
      });
      assert.equal(created.success, true);
      const uid = created.user!.id;
      const recoveryKey = created.recoveryKey!;

      // Wrong key must fail
      const badRestore = store.restoreAccountWithRecoveryKey({
        userId: uid,
        recoveryKey: 'KREC-0000-0000-0000-0000'
      });
      assert.equal(badRestore.status, 401);
      assert.equal(badRestore.success, false);

      // Correct User ID + Recovery Key mints distinct device session for Device B
      const phoneRestore = store.restoreAccountWithRecoveryKey({
        userId: uid.toLowerCase(),
        recoveryKey: recoveryKey.toLowerCase().replace(/-/g, ' '),
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
      });
      assert.equal(phoneRestore.status, 200);
      assert.equal(phoneRestore.success, true);
      assert.equal(phoneRestore.user?.id, uid);
      assert.notEqual(phoneRestore.token, created.token);
      assert.notEqual(phoneRestore.deviceId, created.deviceId);
      const phoneResolved = store.resolveSession(phoneRestore.token!);
      assert.equal(phoneResolved?.session.deviceType, 'mobile');
      assert.equal(phoneResolved?.session.deviceName, 'Safari • iPhone');

      // Rotate recovery key invalidates old key
      const rotated = store.rotateRecoveryKey(uid);
      assert.equal(rotated.success, true);
      assert.ok(rotated.recoveryKey && rotated.recoveryKey !== recoveryKey);
      const oldKeyAfterRotate = store.restoreAccountWithRecoveryKey({
        userId: uid,
        recoveryKey
      });
      assert.equal(oldKeyAfterRotate.status, 401);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await t.test('Legacy usr_* account preserves canonical ID when linking Student User ID & backwards-compatible tokens', () => {
    const { root, authDir, usersDir } = createTempStoreDirs();
    try {
      const store = new AccountIdentityStore({ authDir, usersDir });
      const legacyUserId = 'usr_1790535516422_eff66f50';
      store.saveUsers([
        {
          id: legacyUserId,
          name: 'Anna',
          username: '#anna_99',
          authType: 'legacy_password',
          isEmailVerified: true,
          createdAt: '2026-10-01T10:00:00.000Z'
        }
      ]);

      // Simulate legacy plaintext session still present in sessions.json
      const legacyPlainToken = 'cst_1790535516422_legacy';
      fs.writeFileSync(
        store.getSessionsFilePath(),
        JSON.stringify({
          [legacyPlainToken]: {
            userId: legacyUserId,
            deviceId: 'dev_legacy',
            createdAt: '2026-10-01T10:00:00.000Z',
            lastSeenAt: '2026-10-01T10:00:00.000Z',
            expiresAt: Date.now() + 86_400_000
          }
        }),
        'utf-8'
      );

      const legacyResolved = store.resolveSession(legacyPlainToken);
      assert.equal(legacyResolved?.userId, legacyUserId);

      // Linking KL-UID onto authenticated legacy user MUST preserve legacyUserId
      const studentUid = generateUniqueStudentId();
      const linked = store.activateOrLinkUserId({
        authenticatedUserId: legacyUserId,
        requestedStudentId: studentUid,
        preferredName: 'Anna'
      });
      assert.equal(linked.status, 200);
      assert.equal(linked.user?.id, legacyUserId);
      assert.equal(linked.user?.uniqueStudentId, studentUid);
      assert.ok(linked.recoveryKey?.startsWith('KREC-'));

      // Re-linking a different KL-UID later must NOT overwrite the preserved uniqueStudentId
      const secondAttempt = store.activateOrLinkUserId({
        authenticatedUserId: legacyUserId,
        requestedStudentId: generateUniqueStudentId()
      });
      assert.equal(secondAttempt.user?.uniqueStudentId, studentUid);

      // Lookup by either KL-UID or usr_* resolves to the same user
      assert.equal(store.findUserByAnyIdentifier(studentUid)?.id, legacyUserId);
      assert.equal(store.findUserByAnyIdentifier(legacyUserId)?.id, legacyUserId);

      // Cookie extraction honors Bearer -> kerykio_session -> legacy cogni_token/kerykio_token
      assert.equal(
        store.extractTokenFromHeaders({ authorization: 'Bearer abc123' }, { [SESSION_COOKIE_NAME]: 'cookie_tok' }),
        'abc123'
      );
      assert.equal(
        store.extractTokenFromHeaders({}, { [SESSION_COOKIE_NAME]: 'cookie_tok', [LEGACY_COOKIE_NAMES[0]]: 'old_tok' }),
        'cookie_tok'
      );
      assert.equal(
        store.extractTokenFromHeaders({}, { [LEGACY_COOKIE_NAMES[0]]: 'old_tok' }),
        'old_tok'
      );

      // Path traversal safety check
      assert.equal(store.resolveSafeUserDir('../../etc'), null);
      assert.ok(store.resolveSafeUserDir(legacyUserId));

      // Device agent sanitization sanity
      assert.equal(sanitizeUserAgentToDevice('Edge/120 Windows').deviceType, 'desktop');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
