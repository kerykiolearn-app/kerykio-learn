import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { mergeTutorialStates } from '../src/services/tutorialService.ts';

test('AccountIdentityStore persists monotonic tutorial completion on account record', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-tut-test-'));
  try {
    const authDir = path.join(tmpDir, 'auth');
    const usersDir = path.join(tmpDir, 'users');
    fs.mkdirSync(authDir, { recursive: true });
    fs.mkdirSync(usersDir, { recursive: true });
    const store = new AccountIdentityStore({ authDir, usersDir });
    const created = store.activateOrLinkUserId({
      preferredName: 'Tester',
      deviceId: 'dev_abcdef123456',
      userAgent: 'Mozilla/5.0'
    });
    assert.equal(created.success, true);
    assert.ok(created.user?.id);

    const uid = created.user!.id;
    assert.equal(store.getProductTutorialState(uid).status, 'not_started');

    const started = store.updateProductTutorialState(uid, {
      status: 'in_progress',
      currentStepId: 'settings-memory'
    });
    assert.equal(started?.status, 'in_progress');
    assert.equal(started?.currentStepId, 'settings-memory');

    const completed = store.updateProductTutorialState(uid, {
      status: 'completed'
    });
    assert.equal(completed?.status, 'completed');
    assert.equal(completed?.currentStepId, undefined);
    assert.ok(completed?.completedAt);

    // Ensure status cannot regress back to not_started or in_progress
    const attemptedRegression = store.updateProductTutorialState(uid, {
      status: 'in_progress',
      currentStepId: 'menu-learning'
    });
    assert.equal(attemptedRegression?.status, 'completed');

    // Re-instantiate store from disk to verify persistence across restarts/logins
    const freshStore = new AccountIdentityStore({ authDir, usersDir });
    const loadedUser = freshStore.findUserByAnyIdentifier(uid);
    assert.ok(loadedUser);
    assert.equal(freshStore.toPublicUserPayload(loadedUser!).productTutorial?.status, 'completed');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('mergeTutorialStates keeps completed monotonic across mode/device merges', () => {
  const merged = mergeTutorialStates(
    { status: 'in_progress', currentStepId: 'menu-chat', updatedAt: '2026-11-23T12:00:00.000Z', version: 1 },
    { status: 'completed', completedAt: '2026-11-23T11:00:00.000Z', updatedAt: '2026-11-23T11:00:00.000Z', version: 1 }
  );
  assert.equal(merged.status, 'completed');
  assert.equal(merged.currentStepId, undefined);
});
