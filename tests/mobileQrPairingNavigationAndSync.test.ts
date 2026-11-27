import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  connectExistingAccountWithQrPairing,
  isAccountConnectionInProgress
} from '../src/services/existingAccountConnect.ts';
import { sanitizeGoalsForLocalStorage } from '../src/services/goalService.ts';
import { safeSetLocalStorageItem } from '../src/utils/storageQuota.ts';
import { profileService } from '../src/services/profileService.ts';
import {
  getSessionMode,
  isNonPersonalizedMode,
  isProfilePersonalized,
  setSessionMode
} from '../src/services/modeIsolation.ts';
import { NavigationHistoryCoordinator } from '../src/services/navigationHistory.ts';
import type { QrPairingClaimResult } from '../src/services/authService.ts';
import type { LearningGoal, UserAccount, UserProfile } from '../src/types/index.ts';

function createQuotaMockStorage(maxTotalChars: number) {
  const store = new Map<string, string>();
  const getTotalChars = () => {
    let total = 0;
    for (const [k, v] of store.entries()) {
      total += k.length + v.length;
    }
    return total;
  };
  return {
    store,
    storage: {
      get length() {
        return store.size;
      },
      key(index: number) {
        return Array.from(store.keys())[index] ?? null;
      },
      getItem(key: string) {
        return store.has(key) ? store.get(key)! : null;
      },
      setItem(key: string, value: string) {
        const prev = store.get(key) ?? '';
        const nextTotal = getTotalChars() - (store.has(key) ? key.length + prev.length : 0) + key.length + value.length;
        if (nextTotal > maxTotalChars) {
          const err: any = new Error('QuotaExceededError');
          err.name = 'QuotaExceededError';
          throw err;
        }
        store.set(key, String(value));
      },
      removeItem(key: string) {
        store.delete(key);
      },
      clear() {
        store.clear();
      }
    }
  };
}

test('Mobile QR Sync: safeSetLocalStorageItem i sanitizeGoalsForLocalStorage chronią zapis konta przed 2 MB załącznikiem w goals', () => {
  const originalLs = (globalThis as any).localStorage;
  const uid = 'KL-UID-JBA0V1';
  const mock = createQuotaMockStorage(300_000);
  (globalThis as any).localStorage = mock.storage;

  try {
    mock.storage.setItem(
      'kerykio_learn_account_v3',
      JSON.stringify({ id: uid, uniqueStudentId: uid, isGuest: false, name: 'Piotr' })
    );

    const hugeGoals: LearningGoal[] = [
      {
        id: 'goal-huge-1',
        title: 'Matura rozszerzona',
        category: 'Egzamin',
        progress: 25,
        status: 'active',
        createdAt: '2026-11-20T10:00:00.000Z',
        attachments: [
          {
            id: 'att-huge',
            name: 'arkusz.png',
            type: 'image',
            size: 2061410,
            url: 'data:image/png;base64,' + 'A'.repeat(240_000)
          }
        ]
      } as LearningGoal
    ];

    // 1. Kopia do localStorage musi zredukować ciężki Base64 powyżej 60 KB bez utraty metadanych
    const sanitized = sanitizeGoalsForLocalStorage(hugeGoals);
    assert.equal(sanitized[0].attachments?.[0].url, '');
    assert.equal(sanitized[0].attachments?.[0].name, 'arkusz.png');
    // Oryginał w pamięci pozostaje nietknięty
    assert.ok((hugeGoals[0].attachments?.[0].url || '').length > 200_000);

    // 2. Jeśli inny klucz goals/cache zajął niemal cały limit 300 KB, zapis conversations_v4 i profile_v4
    //    automatycznie zwalnia miejsce i nie rzuca QuotaExceededError
    mock.storage.setItem(
      `kerykio_user_${uid}_goals_v4`,
      JSON.stringify([
        {
          id: 'goal-heavy',
          title: 'Heavy',
          attachments: [{ id: 'a1', name: 'big.png', type: 'image', url: 'data:image/png;base64,' + 'B'.repeat(220_000) }]
        }
      ])
    );

    const convPayload = JSON.stringify(
      Array.from({ length: 40 }, (_, i) => ({
        id: `conv-${i}`,
        title: `Rozmowa ${i}`,
        createdAt: '2026-11-20T12:00:00.000Z',
        messages: [{ id: `m-${i}`, sender: 'user', text: 'Pytanie testowe z komputera' }]
      }))
    );

    const okConv = safeSetLocalStorageItem(`kerykio_user_${uid}_conversations_v4`, convPayload, uid);
    assert.equal(okConv, true);

    const okProfile = safeSetLocalStorageItem(
      `kerykio_user_${uid}_profile_v4`,
      JSON.stringify({ id: uid, preferredName: 'Piotr', isPersonalized: true, onboardingCompleted: true }),
      uid
    );
    assert.equal(okProfile, true);
  } finally {
    (globalThis as any).localStorage = originalLs;
  }
});

test('Mobile QR Sync: connectExistingAccountWithQrPairing utrzymuje flagę postępu i aktywuje personalizację przed hydracją', async () => {
  assert.equal(isAccountConnectionInProgress(), false);

  const stages: string[] = [];
  const account: UserAccount = {
    id: 'KL-UID-JBA0V1',
    uniqueStudentId: 'KL-UID-JBA0V1',
    deviceId: 'dev_mobile_rmx5210',
    hasRecoveryKey: true,
    isGuest: false,
    name: 'Piotr',
    createdAt: '2026-11-20T09:00:00.000Z'
  };
  const claim: QrPairingClaimResult = {
    pairingId: 'qrp_test_mobile_1234',
    claimSecret: 'kqc_test_mobile_secret',
    status: 'awaiting_approval',
    initiatorDeviceName: 'Chrome • Windows 11',
    expiresAt: Date.now() + 60_000
  };
  const remoteProfile: UserProfile = {
    id: 'KL-UID-JBA0V1',
    uniqueStudentId: 'KL-UID-JBA0V1',
    preferredName: 'Piotr',
    onboardingCompleted: true,
    isPersonalized: true,
    isGuest: false,
    language: 'pl'
  } as UserProfile;

  let stagedBeforeHydrate = false;

  const result = await connectExistingAccountWithQrPairing(
    {
      pairingTokenOrUrl: 'https://192.168.0.68:5173/?pair=kqp_abcdef0123456789abcdef0123456789abcdef0123456789',
      onAwaitingApproval: () => {
        assert.equal(isAccountConnectionInProgress(), true);
        stages.push('awaiting');
      }
    },
    {
      pollIntervalMs: 5,
      claimQrPairing: async () => {
        assert.equal(isAccountConnectionInProgress(), true);
        stages.push('claim');
        return claim;
      },
      exchangeQrPairing: async () => {
        assert.equal(isAccountConnectionInProgress(), true);
        stages.push('exchange');
        return { approved: true, account };
      },
      cancelQrPairingSession: async () => {},
      resetGuestData: () => stages.push('resetGuest'),
      clearSkippedOnboardingFlag: () => stages.push('clearSkip'),
      activatePersonalizedMode: () => stages.push('activatePersonalized'),
      setLocalProfile: (p) => {
        stages.push(`setLocal:${p.isPersonalized ? '1' : '0'}`);
      },
      loadProfile: async () => remoteProfile,
      hydrateFromBackend: async () => {
        stagedBeforeHydrate = stages.includes('activatePersonalized') && stages.some((s) => s === 'setLocal:1');
        stages.push('hydrate');
      }
    }
  );

  assert.equal(isAccountConnectionInProgress(), false);
  assert.equal(stagedBeforeHydrate, true);
  assert.equal(result.profile.isPersonalized, true);
  assert.equal(result.profile.onboardingCompleted, true);
});

test('Mobile QR Sync: reloadForUser na świeżym telefonie bez profile_v4 w localStorage nie degraduje konta do non_personalized', () => {
  const originalWindow = (globalThis as any).window;
  const originalLs = (globalThis as any).localStorage;
  const mock = createQuotaMockStorage(500_000);
  (globalThis as any).localStorage = mock.storage;
  (globalThis as any).window = globalThis;

  try {
    setSessionMode('non_personalized');
    profileService.reloadForUser('KL-UID-JBA0V1');
    const p = profileService.getProfile();
    assert.equal(isProfilePersonalized(p), true);
    assert.equal(p.onboardingCompleted, true);
    assert.equal(getSessionMode(), 'personalized');
    assert.equal(isNonPersonalizedMode(), false);
  } finally {
    setSessionMode('personalized');
    (globalThis as any).window = originalWindow;
    (globalThis as any).localStorage = originalLs;
  }
});

test('Mobile QR Nav: szuflada mobilna, zsynchronizowane rozmowy i przełączanie zakładek nie blokują overlayu onboarding ani mobile_sidebar', () => {
  let historyState: any = null;
  let currentHash = '';
  let backCalls = 0;

  const nav = new NavigationHistoryCoordinator({
    getSearch: () => '?pair=kqp_sample_token',
    getHash: () => currentHash,
    getPathname: () => '/',
    getState: () => historyState,
    replaceState: (state, hash) => {
      historyState = state;
      currentHash = hash;
    },
    pushState: (state, hash) => {
      historyState = state;
      currentHash = hash;
    },
    back: () => {
      backCalls += 1;
    },
    forward: () => {}
  });

  // 1. Start po zeskanowaniu QR na telefonie
  nav.initFromLocation({
    fallbackTab: 'chat',
    conversationId: null,
    initialOverlay: 'onboarding'
  });
  assert.equal(nav.getCurrentSnapshot().overlay, 'onboarding');

  // 2. Zakończenie parowania czyści overlay bez pozostawiania 'onboarding'
  nav.replaceView({ overlay: null });
  assert.equal(nav.getCurrentSnapshot().overlay, null);

  // 3. Otwarcie mobilnej szuflady i wejście kolejno w Naukę, Tech Support, Profil, Ustawienia oraz zsynchronizowaną rozmowę
  for (const target of [
    { tab: 'learning' as const, conversationId: null },
    { tab: 'support' as const, conversationId: null },
    { tab: 'profile' as const, conversationId: null },
    { tab: 'settings' as const, conversationId: null },
    { tab: 'chat' as const, conversationId: 'conv-from-desktop-1' }
  ]) {
    nav.openOverlay('mobile_sidebar');
    assert.equal(nav.getCurrentSnapshot().overlay, 'mobile_sidebar');

    // W App.tsx nawigacja z otwartej szuflady wywołuje replaceView(..., overlay: null)
    nav.replaceView({
      tab: target.tab,
      conversationId: target.conversationId,
      subRoute: null,
      nestedState: null,
      overlay: null
    });

    const snap = nav.getCurrentSnapshot();
    assert.equal(snap.tab, target.tab);
    assert.equal(snap.conversationId, target.conversationId);
    assert.equal(snap.overlay, null);
  }
  assert.equal(backCalls, 0);
});

test('Kontrakt regresyjny App.tsx / OnboardingModal.tsx / Sidebar.tsx dla parowania QR i mobilnej nawigacji', () => {
  const appSrc = readFileSync(resolve('src/App.tsx'), 'utf-8');
  const modalSrc = readFileSync(resolve('src/components/profile/OnboardingModal.tsx'), 'utf-8');
  const sidebarSrc = readFileSync(resolve('src/components/layout/Sidebar.tsx'), 'utf-8');

  // App.tsx nie przerywa parowania QR przedwcześnie
  assert.ok(appSrc.includes('!isAccountConnectionInProgress()'));
  // App.tsx czyści overlay 'onboarding' / 'qr_camera' zarówno przy auto-zamknięciu jak i po ukończeniu
  assert.ok(appSrc.includes("if (currentOverlay === 'onboarding' || currentOverlay === 'qr_camera')"));
  // App.tsx scala rozmowy przy zakończeniu onboardingu zamiast nadpisywać pustą tablicą
  assert.ok(appSrc.includes('mergeConversations(parsedFromStorage, prev)'));
  // handleToggleSidebarWithHistory wywołuje logikę nawigacji poza funkcją aktualizującą setIsSidebarOpen
  assert.ok(appSrc.includes('const shouldSkipPop = skipSidebarPopRef.current;'));
  // Sidebar.tsx odblokowuje profil oraz historię dla zalogowanego konta nie-gościa
  assert.ok(sidebarSrc.includes('!(account && !account.isGuest)'));
  // Sidebar.tsx przy kliknięciu rozmowy nie nadpisuje aktywnego ID wywołaniem onSelectTab('chat')
  const clickFnMatch = sidebarSrc.match(/const handleConversationClick = [\s\S]*?\n  \};/);
  assert.ok(clickFnMatch && !clickFnMatch[0].includes("onSelectTab("));
  // OnboardingModal nie czyści tokenu QR przed zakończeniem połączenia
  const qrEffectMatch = modalSrc.match(/useEffect\(\(\) => \{\s*if \(!isOpen \|\| !initialQrPairingToken\)[\s\S]*?startQrPairingConnect\(initialQrPairingToken\);/);
  assert.ok(qrEffectMatch && !qrEffectMatch[0].includes('onClearInitialQrToken'));
});
