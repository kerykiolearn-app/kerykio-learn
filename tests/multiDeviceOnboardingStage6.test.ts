import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AccountIdentityStore } from '../src/server/accountIdentityStore.ts';
import { CanonicalAccountStore } from '../src/server/canonicalAccountStore.ts';
import {
  connectExistingAccountWithRecoveryKey,
  validateExistingAccountRecoveryInput
} from '../src/services/existingAccountConnect.ts';
import type { UserAccount, UserProfile } from '../src/types/index.ts';

function withTempStore<T>(fn: (ctx: { identity: AccountIdentityStore; canonical: CanonicalAccountStore }) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-stage6-'));
  try {
    const authDir = path.join(dir, 'auth');
    const usersDir = path.join(dir, 'users');
    fs.mkdirSync(authDir, { recursive: true });
    fs.mkdirSync(usersDir, { recursive: true });
    const identity = new AccountIdentityStore({ authDir, usersDir });
    const canonical = new CanonicalAccountStore({ identityStore: identity });
    return fn({ identity, canonical });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('Stage 6: OnboardingModal zawiera subtelny przycisk "Mam już konto" pod przyciskami wyboru oraz pełny widok połączenia', () => {
  const modalSrc = readFileSync(
    resolve('src/components/profile/OnboardingModal.tsx'),
    'utf-8'
  );
  const appSrc = readFileSync(resolve('src/App.tsx'), 'utf-8');

  // Kolejność w widoku choice: oba przyciski decyzyjne, a pod nimi subtelny tekstowy przycisk "Mam już konto"
  const choiceIdx = modalSrc.indexOf("if (viewMode === 'choice')");
  const existingIdx = modalSrc.indexOf("if (viewMode === 'existing_account')");
  assert.ok(choiceIdx >= 0 && existingIdx > choiceIdx);

  const choiceSlice = modalSrc.slice(choiceIdx, existingIdx);
  const personalIdx = choiceSlice.indexOf('Kontynuuj z personalizacją');
  const nonPersonalIdx = choiceSlice.indexOf('Kontynuuj bez personalizacji');
  const alreadyHaveIdx = choiceSlice.indexOf('Mam już konto');

  assert.ok(personalIdx > 0 && nonPersonalIdx > personalIdx);
  assert.ok(alreadyHaveIdx > nonPersonalIdx, 'Przycisk "Mam już konto" musi znajdować się pod przyciskami wyboru');

  // Przycisk tekstowy bez ciężkiego tła/ramki karty
  const buttonIdx = choiceSlice.indexOf('onClick={handleOpenExistingAccount}');
  assert.ok(buttonIdx > 0, 'Powinien istnieć dedykowany przycisk onClick={handleOpenExistingAccount}');
  const buttonStart = choiceSlice.lastIndexOf('<button', buttonIdx);
  const buttonEnd = choiceSlice.indexOf('</button>', buttonIdx);
  const existingButtonSlice = choiceSlice.slice(buttonStart, buttonEnd + 9);
  assert.ok(!existingButtonSlice.includes('liquid-glass-button'), 'Opcja "Mam już konto" powinna być subtelna, bez ciężkiego przycisku karty');

  // Widok existing_account zawiera oba tryby, stany błędów/wygasania/anulowania oraz etykiety dostępności
  assert.ok(modalSrc.includes('htmlFor="existing-user-id"'));
  assert.ok(modalSrc.includes('htmlFor="existing-recovery-key"'));
  assert.ok(modalSrc.includes('handleCancelExistingConnect'));
  assert.ok(modalSrc.includes("connectStatus === 'expired'"));
  assert.ok(modalSrc.includes("connectStatus === 'cancelled'"));
  assert.ok(modalSrc.includes('Kod QR z urządzenia'));

  // App.tsx w handleOnboardingComplete pobiera aktualne konto z authService zamiast przestarzałego closure
  const completeFnIdx = appSrc.indexOf('const handleOnboardingComplete =');
  const completeFnSlice = appSrc.slice(completeFnIdx, completeFnIdx + 850);
  assert.ok(completeFnSlice.includes('const activeAccount = authService.getCurrentAccount()'));
  assert.ok(completeFnSlice.includes('setAccount(activeAccount)'));
});

test('Stage 6: Samo podanie User ID bez Klucza Odzyskiwania nigdy nie autoryzuje dostępu', async () => {
  const onlyUidCheck = validateExistingAccountRecoveryInput('KL-UID-ABCD-1234', '');
  assert.equal(onlyUidCheck.valid, false);
  assert.ok(onlyUidCheck.error?.includes('Klucz Odzyskiwania'));

  const invalidUidCheck = validateExistingAccountRecoveryInput('not-a-uid', 'KREC-1111-2222-3333-4444');
  assert.equal(invalidUidCheck.valid, false);

  let backendCalled = false;
  await assert.rejects(
    () =>
      connectExistingAccountWithRecoveryKey(
        { userId: 'KL-UID-ABCD-1234', recoveryKey: '   ' },
        {
          restoreWithRecoveryKey: async () => {
            backendCalled = true;
            throw new Error('should not be called');
          },
          loadProfile: async () => ({} as UserProfile),
          hydrateFromBackend: async () => {},
          resetGuestData: () => {},
          activatePersonalizedMode: () => {},
          clearSkippedOnboardingFlag: () => {}
        }
      ),
    (err: any) => err?.status === 400
  );
  assert.equal(backendCalled, false);
});

test('Stage 6: Backend chroni przed enumeracją User ID i zachowuje oryginalne ID oraz dane serwera przy łączeniu', () => {
  withTempStore(({ identity, canonical }) => {
    const created = identity.activateOrLinkUserId({
      authenticatedUserId: null,
      preferredName: 'Zofia',
      deviceId: 'dev_desktop_1',
      deviceType: 'desktop',
      onProvisionUserStorage: (uid) => {
        canonical.patchAccountData(
          uid,
          {
            profile: {
              preferredName: 'Zofia',
              educationLevel: 'higher',
              schoolField: 'Informatyka',
              goals: ['Algorytmy'],
              subjects: ['Matematyka', 'Algorytmy'],
              onboardingCompleted: true,
              isPersonalized: true,
              isGuest: false
            }
          },
          { touchedCollections: ['profile'] }
        );
      }
    });

    assert.equal(created.success, true);
    assert.ok(created.user?.id.startsWith('KL-UID-'));
    assert.ok(created.recoveryKey?.startsWith('KREC-'));

    // Próba połączenia nieistniejącego User ID vs złego klucza -> identyczny kod 401 i neutralny komunikat
    const unknownRes = identity.restoreAccountWithRecoveryKey({
      userId: 'KL-UID-9999-ZZZZ',
      recoveryKey: created.recoveryKey!,
      deviceType: 'mobile'
    });
    const wrongKeyRes = identity.restoreAccountWithRecoveryKey({
      userId: created.user!.id,
      recoveryKey: 'KREC-WRONG-0000-1111-2222',
      deviceType: 'mobile'
    });

    assert.equal(unknownRes.status, 401);
    assert.equal(wrongKeyRes.status, 401);
    assert.equal(unknownRes.error, wrongKeyRes.error);

    // Poprawne połączenie drugiego urządzenia zachowuje dokładnie ten sam User ID i dane kanoniczne
    const restored = identity.restoreAccountWithRecoveryKey({
      userId: created.user!.id.toLowerCase(),
      recoveryKey: created.recoveryKey!,
      deviceId: 'dev_phone_2',
      deviceType: 'mobile'
    });

    assert.equal(restored.success, true);
    assert.equal(restored.user?.id, created.user!.id);
    assert.ok(restored.deviceId && restored.deviceId.startsWith('dev_'));
    assert.notEqual(restored.deviceId, created.deviceId);

    const storedProfile = canonical.loadAccountData(created.user!.id).profile;
    assert.equal(storedProfile?.preferredName, 'Zofia');
    assert.equal(storedProfile?.schoolField, 'Informatyka');
    assert.deepEqual(storedProfile?.subjects, ['Matematyka', 'Algorytmy']);
  });
});

test('Stage 6: Połączenie istniejącego konta czyści tryb bez personalizacji i pobiera dane bez nadpisywania serwera', async () => {
  const calls: string[] = [];
  const restoredAcc: UserAccount = {
    id: 'KL-UID-7788-KERY',
    uniqueStudentId: 'KL-UID-7788-KERY',
    deviceId: 'dev_tablet_3',
    hasRecoveryKey: true,
    isGuest: false,
    name: 'Karolina',
    createdAt: '2026-10-01T10:00:00.000Z'
  };

  const serverProfile = {
    preferredName: 'Karolina',
    educationLevel: 'secondary_lo',
    schoolField: 'Biol-Chem',
    programSubjects: ['Biologia', 'Chemia'],
    interestedSubjects: ['Chemia'],
    goals: ['Matura 2027'],
    onboardingCompleted: true,
    isPersonalized: true,
    isGuest: false
  } as unknown as UserProfile;

  const result = await connectExistingAccountWithRecoveryKey(
    {
      userId: 'kl-uid-7788-kery',
      recoveryKey: 'krec-abcd-1234-efgh-5678'
    },
    {
      restoreWithRecoveryKey: async (uid, key) => {
        calls.push(`restore:${uid}:${key}`);
        return restoredAcc;
      },
      loadProfile: async () => {
        calls.push('loadProfile');
        return serverProfile;
      },
      hydrateFromBackend: async (uid, opts) => {
        calls.push(`hydrate:${uid}:${Boolean(opts?.force)}`);
      },
      resetGuestData: () => {
        calls.push('resetGuestData');
      },
      activatePersonalizedMode: () => {
        calls.push('activatePersonalizedMode');
      },
      clearSkippedOnboardingFlag: () => {
        calls.push('clearSkippedOnboardingFlag');
      }
    }
  );

  assert.equal(result.account.id, 'KL-UID-7788-KERY');
  assert.equal(result.profile.uniqueStudentId, 'KL-UID-7788-KERY');
  assert.equal(result.profile.preferredName, 'Karolina');
  assert.equal(result.profile.schoolField, 'Biol-Chem');
  assert.equal(result.profile.isPersonalized, true);
  assert.equal(result.profile.isGuest, false);

  // Kolejność: najpierw weryfikacja backendowa, potem wyczyszczenie trybu gościa i hydracja z serwera
  assert.equal(calls[0], 'restore:KL-UID-7788-KERY:KREC-ABCD-1234-EFGH-5678');
  assert.ok(calls.indexOf('resetGuestData') > calls.indexOf('restore:KL-UID-7788-KERY:KREC-ABCD-1234-EFGH-5678'));
  assert.ok(calls.indexOf('loadProfile') > calls.indexOf('activatePersonalizedMode'));
  assert.ok(calls.includes('hydrate:KL-UID-7788-KERY:true'));
});

test('Stage 6: Anulowanie lub błąd autoryzacji nie przełącza z trybu bez personalizacji', async () => {
  let switchedToPersonalized = false;
  let clearedGuest = false;

  await assert.rejects(
    () =>
      connectExistingAccountWithRecoveryKey(
        {
          userId: 'KL-UID-7788-KERY',
          recoveryKey: 'KREC-BAD0-0000-0000-0000'
        },
        {
          restoreWithRecoveryKey: async () => {
            const err: any = new Error('The user aborted a request.');
            err.name = 'AbortError';
            throw err;
          },
          loadProfile: async () => ({} as UserProfile),
          hydrateFromBackend: async () => {},
          resetGuestData: () => {
            clearedGuest = true;
          },
          activatePersonalizedMode: () => {
            switchedToPersonalized = true;
          },
          clearSkippedOnboardingFlag: () => {
            clearedGuest = true;
          }
        }
      ),
    (err: any) => err?.name === 'AbortError'
  );

  assert.equal(switchedToPersonalized, false);
  assert.equal(clearedGuest, false);
});
