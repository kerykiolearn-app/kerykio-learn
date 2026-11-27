import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildQrSvgPath, generateQrCodeMatrix } from '../src/utils/qrCodeGenerator.ts';
import {
  connectExistingAccountWithQrPairing,
  extractClientPairingToken
} from '../src/services/existingAccountConnect.ts';
import type { QrPairingClaimResult } from '../src/services/authService.ts';
import type { UserAccount, UserProfile } from '../src/types/index.ts';

test('Stage 8: Lokalny generator QR tworzy poprawną macierz ISO 18004 bez zewnętrznych zapytań', () => {
  const sampleUrl = 'https://localhost:5173/?pair=kqp_0123456789abcdef0123456789abcdef0123456789abcdef';
  const qr = generateQrCodeMatrix(sampleUrl);

  assert.equal(qr.size, 4 * qr.version + 17);
  assert.equal(qr.modules.length, qr.size);
  assert.equal(qr.modules[0].length, qr.size);

  // Sprawdzenie wzorca Finder w trzech rogach (zewnętrzny pierścień 7x7 i środek 3x3 ciemne)
  const checkFinderAt = (top: number, left: number) => {
    for (let dy = 0; dy < 7; dy++) {
      for (let dx = 0; dx < 7; dx++) {
        const expectedDark =
          dy === 0 || dy === 6 || dx === 0 || dx === 6 || (dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4);
        assert.equal(qr.modules[top + dy][left + dx], expectedDark, `Finder mismatch at (${top + dy},${left + dx})`);
      }
    }
  };
  checkFinderAt(0, 0);
  checkFinderAt(0, qr.size - 7);
  checkFinderAt(qr.size - 7, 0);

  // Stały ciemny moduł
  assert.equal(qr.modules[4 * qr.version + 9][8], true);

  // Pasy synchronizacji naprzemienne
  for (let i = 8; i < qr.size - 8; i++) {
    assert.equal(qr.modules[6][i], i % 2 === 0);
    assert.equal(qr.modules[i][6], i % 2 === 0);
  }

  const svgPath = buildQrSvgPath(qr);
  const darkCount = qr.modules.flat().filter(Boolean).length;
  const cmdCount = (svgPath.match(/h1v1h-1z/g) || []).length;
  assert.equal(cmdCount, darkCount);

  // Brak zewnętrznych generatorów QR
  const panelSrc = readFileSync(resolve('src/components/profile/QrPairingPanel.tsx'), 'utf-8');
  const genSrc = readFileSync(resolve('src/utils/qrCodeGenerator.ts'), 'utf-8');
  assert.ok(!/qrserver|chart\.googleapis|quickchart/i.test(panelSrc + genSrc));
});

test('Stage 8: extractClientPairingToken obsługuje URL, hash i surowy token parowania', () => {
  const token = 'kqp_abcdef0123456789abcdef0123456789abcdef0123456789';
  assert.equal(extractClientPairingToken(token), token);
  assert.equal(extractClientPairingToken(`https://192.168.1.10:5173/?pair=${token}`), token);
  assert.equal(extractClientPairingToken(`https://kerykio.local/#pair=${token}`), token);
  assert.equal(extractClientPairingToken('not-a-valid-token'), '');
});

test('Stage 8: Orkiestracja parowania QR oczekuje na zatwierdzenie i dopiero potem czyści tryb gościa oraz pobiera dane', async () => {
  const events: string[] = [];
  let pollAttempt = 0;

  const account: UserAccount = {
    id: 'KL-UID-4455-QR88',
    uniqueStudentId: 'KL-UID-4455-QR88',
    deviceId: 'dev_mobile_new',
    hasRecoveryKey: true,
    isGuest: false,
    name: 'Ola',
    createdAt: '2026-11-15T10:00:00.000Z'
  };

  const serverProfile = {
    preferredName: 'Ola',
    schoolField: 'Mat-Fiz',
    onboardingCompleted: true,
    isPersonalized: true,
    isGuest: false
  } as unknown as UserProfile;

  const claim: QrPairingClaimResult = {
    pairingId: 'qrp_0123456789abcdef0123456789abcdef',
    claimSecret: 'kqc_0123456789abcdef0123456789abcdef0123456789abcdef',
    status: 'awaiting_approval',
    initiatorDeviceName: 'Chrome • Windows',
    expiresAt: Date.now() + 120_000
  };

  const result = await connectExistingAccountWithQrPairing(
    {
      pairingTokenOrUrl: 'https://localhost:5173/?pair=kqp_abcdef0123456789abcdef0123456789abcdef0123456789',
      onAwaitingApproval: (info) => {
        events.push(`awaiting:${info.initiatorDeviceName}`);
      }
    },
    {
      claimQrPairing: async () => {
        events.push('claim');
        return claim;
      },
      exchangeQrPairing: async () => {
        pollAttempt += 1;
        events.push(`exchange:${pollAttempt}`);
        if (pollAttempt === 1) {
          return { approved: false, status: 'awaiting_approval', expiresAt: claim.expiresAt };
        }
        return { approved: true, status: 'consumed', account };
      },
      cancelQrPairingSession: async () => {
        events.push('cancel');
      },
      resetGuestData: () => {
        events.push('resetGuestData');
      },
      clearSkippedOnboardingFlag: () => {
        events.push('clearSkipped');
      },
      activatePersonalizedMode: () => {
        events.push('activatePersonalized');
      },
      loadProfile: async () => {
        events.push('loadProfile');
        return serverProfile;
      },
      hydrateFromBackend: async (uid) => {
        events.push(`hydrate:${uid}`);
      },
      pollIntervalMs: 5
    }
  );

  assert.equal(result.account.id, 'KL-UID-4455-QR88');
  assert.equal(result.profile.preferredName, 'Ola');
  assert.deepEqual(events, [
    'claim',
    'awaiting:Chrome • Windows',
    'exchange:1',
    'exchange:2',
    'resetGuestData',
    'clearSkipped',
    'activatePersonalized',
    'loadProfile',
    'hydrate:KL-UID-4455-QR88'
  ]);
});

test('Stage 8: Anulowanie w trakcie oczekiwania wysyła cancelQrPairingSession na backend i nie zmienia trybu', async () => {
  const controller = new AbortController();
  let cancelledOnServer = false;
  let guestTouched = false;

  await assert.rejects(
    () =>
      connectExistingAccountWithQrPairing(
        {
          pairingTokenOrUrl: 'kqp_abcdef0123456789abcdef0123456789abcdef0123456789',
          signal: controller.signal,
          onAwaitingApproval: () => {
            setTimeout(() => controller.abort(), 5);
          }
        },
        {
          claimQrPairing: async () => ({
            pairingId: 'qrp_11112222333344445555666677778888',
            claimSecret: 'kqc_111122223333444455556666777788889999aaaabbbbcccc',
            status: 'awaiting_approval',
            initiatorDeviceName: 'Edge • Windows',
            expiresAt: Date.now() + 60_000
          }),
          exchangeQrPairing: async () => ({
            approved: false,
            status: 'awaiting_approval',
            expiresAt: Date.now() + 60_000
          }),
          cancelQrPairingSession: async (id, secret) => {
            if (id.startsWith('qrp_') && secret?.startsWith('kqc_')) {
              cancelledOnServer = true;
            }
          },
          resetGuestData: () => {
            guestTouched = true;
          },
          clearSkippedOnboardingFlag: () => {
            guestTouched = true;
          },
          activatePersonalizedMode: () => {
            guestTouched = true;
          },
          loadProfile: async () => ({} as UserProfile),
          hydrateFromBackend: async () => {},
          pollIntervalMs: 30
        }
      ),
    (err: any) => err?.name === 'AbortError'
  );

  assert.equal(cancelledOnServer, true);
  assert.equal(guestTouched, false);
});

test('Stage 8: Integracja UI w ProfileView, QrPairingPanel, OnboardingModal i App.tsx', () => {
  const profileSrc = readFileSync(resolve('src/components/profile/ProfileView.tsx'), 'utf-8');
  const panelSrc = readFileSync(resolve('src/components/profile/QrPairingPanel.tsx'), 'utf-8');
  const onboardingSrc = readFileSync(resolve('src/components/profile/OnboardingModal.tsx'), 'utf-8');
  const appSrc = readFileSync(resolve('src/App.tsx'), 'utf-8');

  assert.ok(profileSrc.includes('<QrPairingPanel'));
  assert.ok(profileSrc.includes('isPersonalized={!isLockedByMode}'));

  assert.ok(panelSrc.includes('generateQrCodeMatrix'));
  assert.ok(panelSrc.includes('buildQrSvgPath'));
  assert.ok(panelSrc.includes('Zatwierdź urządzenie'));
  assert.ok(panelSrc.includes('Odrzuć'));
  assert.ok(panelSrc.includes('Generuj kod QR'));

  assert.ok(onboardingSrc.includes('initialQrPairingToken'));
  assert.ok(onboardingSrc.includes('connectExistingAccountWithQrPairing'));
  assert.ok(onboardingSrc.includes('htmlFor="existing-qr-token"'));
  assert.ok(onboardingSrc.includes("connectStatus === 'awaiting_approval'"));

  assert.ok(appSrc.includes('pendingQrPairToken'));
  assert.ok(appSrc.includes('extractClientPairingToken(window.location.href)'));
  assert.ok(appSrc.includes('initialQrPairingToken={pendingQrPairToken}'));
  assert.ok(appSrc.includes('handleOpenExistingAccountModal'));
  assert.ok(appSrc.includes('ensureBackendSession'));

  const settingsSrc = readFileSync(resolve('src/components/settings/SettingsView.tsx'), 'utf-8');
  assert.ok(settingsSrc.includes('onOpenExistingAccount'));
  assert.ok(panelSrc.includes('ensureBackendSession'));
  assert.ok(panelSrc.includes('onOpenExistingAccount'));
  assert.ok(onboardingSrc.includes('initialViewMode'));
  assert.ok(onboardingSrc.includes('initialExistingTab'));

  const profileSvcSrc = readFileSync(resolve('src/services/profileService.ts'), 'utf-8');
  const authSvcSrc = readFileSync(resolve('src/services/authService.ts'), 'utf-8');
  assert.ok(profileSvcSrc.includes('public async ensureBackendSession('));
  assert.ok(profileSvcSrc.includes('migrateGuestData'));
  assert.ok(authSvcSrc.includes('migrateGuestScopedStorageToUser'));
});
