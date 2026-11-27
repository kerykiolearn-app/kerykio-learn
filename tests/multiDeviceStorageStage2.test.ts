import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AccountIdentityStore,
  LEGACY_COOKIE_NAMES,
  SESSION_COOKIE_NAME
} from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import { generateUniqueStudentId } from '../src/utils/userIdentity.ts';

function createTempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage2-'));
  const authDir = path.join(root, 'auth');
  const usersDir = path.join(root, 'users');
  const identityStore = new AccountIdentityStore({ authDir, usersDir });
  const accountStore = new CanonicalAccountStore({ identityStore });
  return { root, authDir, usersDir, identityStore, accountStore };
}

test('Stage 2 — Canonical Account Storage: alias unification, monotonic revisions, anti-spoofing & concurrency', async (t) => {
  await t.test('Legacy usr_* and linked KL-UID-* resolve to ONE canonical directory and never split storage', () => {
    const { root, usersDir, identityStore, accountStore } = createTempEnv();
    try {
      const legacyId = 'usr_1790535516422_eff66f50';
      const studentUid = generateUniqueStudentId();
      identityStore.saveUsers([
        {
          id: legacyId,
          uniqueStudentId: studentUid,
          name: 'Zofia',
          isEmailVerified: true,
          createdAt: '2026-10-01T10:00:00.000Z'
        }
      ]);

      // Write via legacy usr_* ID
      const firstSave = accountStore.saveAccountData(
        legacyId,
        {
          profile: { preferredName: 'Zofia', schoolGrade: 'Klasa 3' },
          flashcards: [{ id: 'fc-1', title: 'Optyka' }]
        },
        { deviceId: 'dev_desktop_111111111111' }
      );
      assert.equal(firstSave.accountId, legacyId);
      assert.equal(firstSave.uniqueStudentId, studentUid);
      assert.equal(firstSave.revision, 1);
      assert.equal(firstSave.collectionRevisions.flashcards, 1);

      // Patch via KL-UID-* alias -> MUST hit the exact same canonical usr_* directory and bump revision to 2
      const patchViaAlias = accountStore.patchAccountData(
        studentUid,
        {
          quizzes: [{ id: 'qz-1', score: 90 }],
          // Spoofing attempts MUST be dropped by backend store
          accountId: 'usr_attacker',
          userId: 'KL-UID-ATTACK-0000',
          revision: 999,
          role: 'admin'
        },
        { deviceId: 'dev_phone_222222222222' }
      );

      assert.equal(patchViaAlias.accountId, legacyId);
      assert.equal(patchViaAlias.userId, legacyId);
      assert.equal(patchViaAlias.uniqueStudentId, studentUid);
      assert.equal(patchViaAlias.revision, 2);
      assert.equal(patchViaAlias.lastModifiedByDeviceId, 'dev_phone_222222222222');
      assert.equal(patchViaAlias.flashcards.length, 1, 'Omitted flashcards must be preserved across partial patch');
      assert.equal(patchViaAlias.quizzes.length, 1);
      assert.equal(patchViaAlias.profile?.preferredName, 'Zofia');
      assert.equal(patchViaAlias.role, undefined);

      // Verify ONLY one folder exists on disk under usersDir
      const folders = fs.readdirSync(usersDir);
      assert.deepEqual(folders, [legacyId]);

      // Verify path traversal rejection
      assert.equal(accountStore.resolveSafeUserDir('../../etc'), null);
      assert.equal(accountStore.resolveAvatarFile('../users'), null);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await t.test('Avatar and Memory persistence map cleanly to canonical directory and increment account revision', async () => {
    const { root, identityStore, accountStore } = createTempEnv();
    try {
      const created = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Adam',
        deviceId: 'dev_a1b2c3d4e5f6a1b2',
        userAgent: 'Chrome/130 Windows'
      });
      assert.equal(created.success, true);
      const uid = created.user!.id;

      accountStore.saveAccountData(uid, { profile: { preferredName: 'Adam' } }, { deviceId: created.deviceId });
      const memState = accountStore.saveUserMemory(
        uid,
        { enabled: true, memories: [{ id: 'm1', content: 'Lubi algebrę' }] },
        { deviceId: created.deviceId }
      );
      assert.equal(memState.revision, 1);

      const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
      const avatarSaved = accountStore.saveAvatarFile(uid, 'png', pngHeader, { deviceId: created.deviceId });
      assert.ok(avatarSaved.avatarUrl.startsWith(`/api/user/avatar/${uid}`));
      assert.equal(avatarSaved.accountRevision, 3);

      const resolvedAvatar = accountStore.resolveAvatarFile(uid);
      assert.ok(resolvedAvatar);
      assert.equal(resolvedAvatar?.mime, 'image/png');

      const revAfterDelete = accountStore.deleteAvatarFiles(uid, { deviceId: created.deviceId });
      assert.equal(revAfterDelete, 4);
      assert.equal(accountStore.resolveAvatarFile(uid), null);

      // Concurrent runExclusive mutations preserve all writes without lost increments
      const beforeConcurrent = accountStore.loadAccountData(uid).revision;
      await Promise.all([
        accountStore.runExclusive(uid, () =>
          accountStore.patchAccountData(uid, { flashcards: [{ id: 'c1' }] })
        ),
        accountStore.runExclusive(uid, () =>
          accountStore.patchAccountData(uid, { goals: [{ id: 'g1' }] })
        )
      ]);
      const afterConcurrent = accountStore.loadAccountData(uid);
      assert.equal(afterConcurrent.revision, beforeConcurrent + 2);
      assert.equal(afterConcurrent.flashcards.length, 1);
      assert.equal((afterConcurrent.goals || []).length, 1);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  await t.test('Multi-device session architecture: device reuse, inspection, listing, and selective revocation', () => {
    const { root, identityStore } = createTempEnv();
    try {
      const stableDesktopId = 'dev_aaaa1111bbbb2222';
      const first = identityStore.activateOrLinkUserId({
        authenticatedUserId: null,
        preferredName: 'Ewa',
        deviceId: stableDesktopId,
        userAgent: 'Firefox/132 Windows'
      });
      assert.equal(first.success, true);
      assert.equal(first.deviceId, stableDesktopId);
      const uid = first.user!.id;
      const recoveryKey = first.recoveryKey!;

      // Re-authenticating from the SAME deviceId supersedes old token without creating duplicate device row
      const desktopReload = identityStore.restoreAccountWithRecoveryKey({
        userId: uid,
        recoveryKey,
        deviceId: stableDesktopId,
        userAgent: 'Firefox/132 Windows'
      });
      assert.equal(desktopReload.success, true);
      assert.equal(desktopReload.deviceId, stableDesktopId);
      assert.equal(identityStore.resolveSession(first.token!), null);
      assert.ok(identityStore.resolveSession(desktopReload.token!));

      // Pair second device (tablet) & third device (phone)
      const tablet = identityStore.restoreAccountWithRecoveryKey({
        userId: uid,
        recoveryKey,
        userAgent: 'iPad Safari/604.1'
      });
      const phone = identityStore.restoreAccountWithRecoveryKey({
        userId: uid,
        recoveryKey,
        userAgent: 'Android Chrome Mobile/15'
      });
      assert.equal(tablet.success, true);
      assert.equal(phone.success, true);

      const listFromDesktop = identityStore.listActiveSessionsForUser(uid, desktopReload.token!);
      assert.equal(listFromDesktop.length, 3);
      assert.equal(listFromDesktop[0].deviceId, stableDesktopId);
      assert.equal(listFromDesktop[0].isCurrent, true);

      // Revoke phone only
      const revokedCount = identityStore.revokeDeviceSessionForUser(uid, phone.deviceId!);
      assert.equal(revokedCount, 1);
      assert.equal(identityStore.resolveSession(phone.token!), null);
      const phoneInspect = identityStore.inspectSession(phone.token!);
      assert.equal(phoneInspect.valid, false);
      assert.equal(phoneInspect.reason, 'revoked');

      // Desktop & Tablet still valid
      assert.ok(identityStore.resolveSession(desktopReload.token!));
      assert.ok(identityStore.resolveSession(tablet.token!));

      // Revoke other sessions from Desktop
      const otherRevoked = identityStore.revokeOtherSessionsForUser(uid, desktopReload.token!);
      assert.equal(otherRevoked, 1);
      assert.equal(identityStore.inspectSession(tablet.token!).reason, 'revoked');
      assert.ok(identityStore.resolveSession(desktopReload.token!));

      // Presence marker '1' in kerykio_token cookie must NOT be treated as a bearer/session secret
      assert.equal(
        identityStore.extractTokenFromHeaders({}, { [LEGACY_COOKIE_NAMES[1]]: '1' }),
        ''
      );
      assert.equal(
        identityStore.extractTokenFromHeaders({}, { [SESSION_COOKIE_NAME]: 'kst_real', [LEGACY_COOKIE_NAMES[1]]: '1' }),
        'kst_real'
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
