import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let quotaLimitChars = 5000;
const mockStorage: Record<string, string> = {};

function totalStoredChars(candidateMap: Record<string, string>): number {
  return Object.values(candidateMap).reduce((sum, val) => sum + val.length, 0);
}

(globalThis as any).window = {
  addEventListener: () => {},
  removeEventListener: () => {},
  navigator: { onLine: true }
};

(globalThis as any).localStorage = {
  get length() {
    return Object.keys(mockStorage).length;
  },
  key: (i: number) => Object.keys(mockStorage)[i] ?? null,
  getItem: (k: string) => (k in mockStorage ? mockStorage[k] : null),
  setItem: (k: string, v: string) => {
    const nextVal = String(v);
    const nextTotal = totalStoredChars(mockStorage) - (mockStorage[k]?.length || 0) + nextVal.length;
    if (nextTotal > quotaLimitChars) {
      const err: any = new Error('QuotaExceededError: Storage limit exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    mockStorage[k] = nextVal;
  },
  removeItem: (k: string) => {
    delete mockStorage[k];
  },
  clear: () => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);
  }
};

const { safeSetLocalStorageItem } = await import('../src/utils/storageQuota.ts');
const { migrateGuestScopedStorageToUser } = await import('../src/services/authService.ts');
const { memoryService } = await import('../src/services/memoryService.ts');
const { mergeAccountProfiles } = await import('../src/utils/accountSyncMerge.ts');
const { AccountIdentityStore } = await import('../src/server/accountIdentityStore.ts');
const { resolvePairingPublicOrigin } = await import('../viteKerykioPlugin.ts');

test('Regresja migracji: QuotaExceededError nie gubi rozmów, fiszek, quizów ani wspomnień', () => {
  localStorage.clear();
  quotaLimitChars = 5000;

  const targetUserId = 'KL-UID-QUOTA1';
  // Duży cel ~2600 znaków + rozmowy 1100 + fiszki 600 + wspomnienia 150 = 4450 (< 5000 limitu).
  // Próba bez zwalniania duplikatów gościa wymagałaby 8900 znaków i rzuciła QuotaExceededError.
  const goalsPayload = JSON.stringify([{ id: 'g1', img: 'x'.repeat(2550) }]);
  const convsPayload = JSON.stringify([{ id: 'c1', text: 'y'.repeat(1050) }]);
  const decksPayload = JSON.stringify([{ id: 'd1', title: 'z'.repeat(550) }]);
  const memPayload = JSON.stringify([{ id: 'm1', fact: 'Mam na imię Piotr', category: 'personal' }]);
  const progPayload = JSON.stringify({ xp: 3155, level: 32, streakDays: 4 });

  localStorage.setItem('kerykio_guest_goals_v4', goalsPayload);
  localStorage.setItem('kerykio_guest_conversations_v4', convsPayload);
  localStorage.setItem('kerykio_guest_decks_v5', decksPayload);
  localStorage.setItem('kerykio_guest_memories_v3', memPayload);
  localStorage.setItem('kerykio_guest_progress_v4', progPayload);

  migrateGuestScopedStorageToUser(targetUserId);

  assert.equal(localStorage.getItem(`kerykio_user_${targetUserId}_memories_v3`), memPayload);
  assert.equal(localStorage.getItem(`kerykio_user_${targetUserId}_progress_v4`), progPayload);
  assert.equal(localStorage.getItem(`kerykio_user_${targetUserId}_decks_v5`), decksPayload);
  assert.equal(localStorage.getItem(`kerykio_user_${targetUserId}_conversations_v4`), convsPayload);
  assert.equal(localStorage.getItem(`kerykio_user_${targetUserId}_goals_v4`), goalsPayload);

  // Dodatkowo safeSetLocalStorageItem zwalnia zbędny duplikat gościa przy aktualizacji konta użytkownika
  const updatedGoals = JSON.stringify([{ id: 'g1', img: 'w'.repeat(2560) }]);
  const ok = safeSetLocalStorageItem(`kerykio_user_${targetUserId}_goals_v4`, updatedGoals, targetUserId);
  assert.equal(ok, true);
  assert.equal(localStorage.getItem(`kerykio_user_${targetUserId}_goals_v4`), updatedGoals);
});

test('Regresja MemoryService: puste /api/memory na nowym koncie nie kasuje lokalnych wspomnień', async () => {
  localStorage.clear();
  quotaLimitChars = 500_000;

  localStorage.setItem(
    'kerykio_guest_profile_v4',
    JSON.stringify({ preferredName: 'Piotr', isPersonalized: true, onboardingCompleted: true })
  );
  localStorage.setItem(
    'kerykio_guest_memories_v3',
    JSON.stringify([
      {
        id: 'mem-keep-1',
        fact: 'Uczy się do matury z matematyki',
        category: 'goal',
        createdAt: '2026-11-14T10:00:00.000Z',
        importance: 5
      },
      {
        id: 'mem-keep-2',
        fact: 'Preferuje krótkie przykłady',
        category: 'style',
        createdAt: '2026-11-14T11:00:00.000Z',
        importance: 4
      }
    ])
  );

  memoryService.reloadLocalForUser();
  assert.equal(memoryService.getMemories().length, 2);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    ({
      ok: true,
      json: async () => ({ success: true, enabled: true, memories: [] })
    }) as any) as typeof fetch;

  try {
    await memoryService.syncFromBackend();
  } finally {
    globalThis.fetch = originalFetch;
  }

  const remainingIds = memoryService.getMemories().map((m) => m.id).sort();
  assert.deepEqual(remainingIds, ['mem-keep-1', 'mem-keep-2']);
});

test('Regresja daty utworzenia: activateOrLinkUserId i mergeAccountProfiles zachowują starszy createdAt', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kerykio-created-at-'));
  try {
    const store = new AccountIdentityStore({
      authDir: path.join(tmpRoot, 'auth'),
      usersDir: path.join(tmpRoot, 'users')
    });
    const historicalCreatedAt = '2026-11-14T14:59:21.112Z';
    const activated = store.activateOrLinkUserId({
      authenticatedUserId: null,
      requestedStudentId: 'KL-UID-HIST14',
      preferredName: 'Piotr',
      createdAt: historicalCreatedAt,
      initialProfile: {
        preferredName: 'Piotr',
        createdAt: historicalCreatedAt,
        updatedAt: '2026-11-15T10:00:00.000Z'
      }
    });

    assert.equal(activated.success, true);
    assert.equal(activated.user?.createdAt, historicalCreatedAt);

    const merged = mergeAccountProfiles(
      { preferredName: 'Piotr', createdAt: '2026-11-15T19:30:00.000Z', updatedAt: '2026-11-15T19:30:00.000Z' },
      { preferredName: 'Piotr', createdAt: historicalCreatedAt, updatedAt: historicalCreatedAt },
      { preferIncoming: true }
    );
    assert.equal(merged?.createdAt, historicalCreatedAt);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Regresja QR LAN: resolvePairingPublicOrigin zamienia localhost na adres Wi-Fi LAN i respektuje proxy host', () => {
  const mockedInterfaces = () =>
    ({
      'vEthernet (WSL)': [{ family: 'IPv4', internal: false, address: '172.25.0.1' }],
      Loopback: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }],
      'Wi-Fi': [{ family: 'IPv4', internal: false, address: '192.168.0.69' }]
    }) as any;

  const lanOrigin = resolvePairingPublicOrigin(
    { headers: { host: 'localhost:5173' }, socket: { encrypted: true } },
    mockedInterfaces
  );
  assert.equal(lanOrigin, 'https://192.168.0.69:5173');

  const proxyOrigin = resolvePairingPublicOrigin(
    {
      headers: { host: 'localhost:5173', 'x-forwarded-host': 'learn.example.com', 'x-forwarded-proto': 'https' },
      socket: { encrypted: false }
    },
    mockedInterfaces
  );
  assert.equal(proxyOrigin, 'https://learn.example.com');
});
