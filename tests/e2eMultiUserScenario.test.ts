import test from 'node:test';
import assert from 'node:assert/strict';

(globalThis as any).window = {
  addEventListener: () => {},
  removeEventListener: () => {},
  navigator: { onLine: true }
};

// Isolated Mock Storage Factory for multi-device/multi-user simulation
function createBrowserEnvironment() {
  const store: Record<string, string> = {};
  let cookieJar = '';

  const mockStorage = {
    get length() { return Object.keys(store).length; },
    key: (i: number) => Object.keys(store)[i] ?? null,
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { store[k] = String(v); },
    removeItem: (k: string) => { delete store[k]; },
    clear: () => {
      Object.keys(store).forEach((k) => delete store[k]);
    }
  };

  const mockDocument = {
    get cookie() { return cookieJar; },
    set cookie(val: string) {
      if (val.includes('max-age=0') || val.includes('Expires=Thu, 01 Jan 1970')) {
        cookieJar = '';
      } else {
        const match = val.match(/^([^;]+)/);
        if (match) {
          cookieJar = match[1];
        }
      }
    }
  };

  return { store, mockStorage, mockDocument };
}

test('15-Step Multi-User Isolation & Account Lifecycle Verification', async () => {
  // Mock backend database
  const serverUsers: any[] = [];
  const serverUserData: Record<string, any> = {};
  const serverSessions: Record<string, { userId: string }> = {};

  // Setup global fetch mock to simulate viteKerykioPlugin endpoints accurately
  const originalFetch = globalThis.fetch;
  (globalThis as any).fetch = async (url: string, opts: any = {}) => {
    const method = opts.method || 'GET';
    const authHeader = opts.headers?.Authorization || opts.headers?.authorization || '';
    let token = '';
    if (authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    }
    const currentUserId = serverSessions[token]?.userId || null;

    if (url === '/api/auth/register' && method === 'POST') {
      const body = JSON.parse(opts.body);
      if (serverUsers.some((u) => u.email === body.email)) {
        return { ok: false, status: 400, json: async () => ({ error: 'Użytkownik już istnieje' }) };
      }
      const userId = `usr_test_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const newUser = { id: userId, name: body.name, email: body.email };
      serverUsers.push(newUser);
      const sessionToken = `cst_test_${Math.random().toString(36).substring(2, 10)}`;
      serverSessions[sessionToken] = { userId };
      serverUserData[userId] = {
        profile: {
          preferredName: body.name,
          interests: ['Technologia'],
          customInterests: [],
          responseLengthMode: 'automatic',
          responseLengthValue: 'balanced'
        }
      };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          token: sessionToken,
          user: newUser,
          profile: serverUserData[userId].profile
        })
      };
    }

    if (url === '/api/auth/login' && method === 'POST') {
      const body = JSON.parse(opts.body);
      const user = serverUsers.find((u) => u.email === body.email);
      if (!user) {
        return { ok: false, status: 401, json: async () => ({ error: 'Błędny email lub hasło' }) };
      }
      const sessionToken = `cst_test_${Math.random().toString(36).substring(2, 10)}`;
      serverSessions[sessionToken] = { userId: user.id };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          token: sessionToken,
          user
        })
      };
    }

    if (url === '/api/auth/me' && method === 'GET') {
      if (!currentUserId) {
        return { ok: false, status: 401, json: async () => ({ error: 'Brak sesji' }) };
      }
      const user = serverUsers.find((u) => u.id === currentUserId);
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, user })
      };
    }

    if (url === '/api/auth/logout' && method === 'POST') {
      if (token) delete serverSessions[token];
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    }

    if (url === '/api/auth/account' && method === 'DELETE') {
      if (!currentUserId) {
        return { ok: false, status: 401, json: async () => ({ error: 'Brak autoryzacji' }) };
      }
      delete serverUserData[currentUserId];
      const uIndex = serverUsers.findIndex((u) => u.id === currentUserId);
      if (uIndex !== -1) serverUsers.splice(uIndex, 1);
      Object.keys(serverSessions).forEach((t) => {
        if (serverSessions[t]?.userId === currentUserId) delete serverSessions[t];
      });
      return { ok: true, status: 200, json: async () => ({ success: true }) };
    }

    if (url === '/api/profile' && method === 'GET') {
      if (!currentUserId) {
        // Gość NIGDY nie otrzymuje danych z serwera!
        return { ok: true, status: 200, json: async () => ({ success: true, profile: null, isGuest: true }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          profile: serverUserData[currentUserId]?.profile || null,
          isGuest: false
        })
      };
    }

    if (url === '/api/profile' && method === 'POST') {
      const body = JSON.parse(opts.body);
      if (!currentUserId) {
        return { ok: true, status: 200, json: async () => ({ success: true, profile: body.profile || body, isGuest: true }) };
      }
      serverUserData[currentUserId].profile = { ...serverUserData[currentUserId].profile, ...(body.profile || body) };
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, profile: serverUserData[currentUserId].profile, isGuest: false })
      };
    }

    return { ok: true, status: 200, json: async () => ({}) };
  };

  try {
    // -------------------------------------------------------------
    // Device A (User A: Piotr Polnik)
    // -------------------------------------------------------------
    const deviceA = createBrowserEnvironment();
    (globalThis as any).localStorage = deviceA.mockStorage;
    (globalThis as any).document = deviceA.mockDocument;

    const { authService } = await import('../src/services/authService.ts');
    const { profileService } = await import('../src/services/profileService.ts');
    const { preferencesService } = await import('../src/services/preferencesService.ts');

    // KROK 1: Użytkownik A wchodzi jako Gość
    (authService as any).init();
    const guestA = authService.getCurrentAccount();
    assert.equal(guestA.isGuest, true, 'Krok 1: Użytkownik A powinien zaczynać jako Gość');
    assert.equal(profileService.getStorageKey(), 'kerykio_guest_profile_v4', 'Krok 1: Klucz profilu gościa');

    // KROK 2: Rejestracja Użytkownika A (Piotr Polnik)
    const userA = await authService.register('Piotr Polnik', 'piotr@test.com', 'password123');
    assert.equal(userA.name, 'Piotr Polnik', 'Krok 2: Prawidłowe imię po rejestracji');
    assert.equal(userA.isGuest, false, 'Krok 2: Konto nie jest już gościem');
    assert.ok(userA.id.startsWith('usr_test_'), 'Krok 2: Przypisano unikalny user_id');

    // KROK 3: Sesja i token Użytkownika A
    assert.ok(authService.getToken(), 'Krok 3: Posiada aktywny token');
    assert.equal(authService.isAuthenticated(), true, 'Krok 3: Stan uwierzytelniony');
    assert.equal(deviceA.mockDocument.cookie.includes('kerykio_token='), true, 'Krok 3: Ciasteczko kerykio_token zapisane');

    // KROK 4: Użytkownik A ustawia własne zainteresowania i tryb manualny odpowiedzi
    preferencesService.updatePreferences({
      responseLengthMode: 'manual',
      responseLength: 'concise',
      responseLengthValue: 'concise',
      examplesCountMode: 'automatic'
    });
    const saveRes = await profileService.saveProfile({
      ...profileService.getProfile(),
      preferredName: 'Piotr Polnik',
      interests: ['Robotyka', 'Programowanie'],
      customInterests: ['Robotyka']
    });
    assert.equal(saveRes.success, true, 'saveProfile failed: ' + (saveRes.error || 'unknown error'));

    // KROK 5: Weryfikacja izolacji danych Użytkownika A
    const profA = profileService.getProfile();
    assert.equal(profA.preferredName, 'Piotr Polnik', 'Krok 5: Imię Piotra w profilu');
    assert.ok(profA.customInterests.includes('Robotyka'), 'Krok 5: Robotyka w profilu A');
    assert.equal(profileService.getStorageKey(), `kerykio_user_${userA.id}_profile_v4`, 'Krok 5: Klucz pamięci z user_id A');

    // -------------------------------------------------------------
    // Device B (User B: Czysta, nowa przeglądarka na innym urządzeniu)
    // -------------------------------------------------------------
    const deviceB = createBrowserEnvironment();
    (globalThis as any).localStorage = deviceB.mockStorage;
    (globalThis as any).document = deviceB.mockDocument;

    // KROK 6: Inicjalizacja środowiska Użytkownika B
    (authService as any).init();
    (profileService as any).initFromStorage();
    preferencesService.reset();

    // KROK 7: Użytkownik B jest czystym Gościem - ZERO WYCIEKU DANYCH PIOTRA POLNIKA!
    const guestB = authService.getCurrentAccount();
    assert.equal(guestB.isGuest, true, 'Krok 7: Użytkownik B musi być czystym Gościem');
    assert.notEqual(guestB.id, userA.id, 'Krok 7: ID Gościa B nie może być równe ID Użytkownika A');

    const profB = profileService.getProfile();
    assert.notEqual(profB.preferredName, 'Piotr Polnik', 'Krok 7: Profil B NIE MOŻE zawierać imienia Piotra Polnika!');
    assert.equal(profB.preferredName, '', 'Krok 7: Domyślny profil gościa ma puste imię');
    assert.equal(profB.customInterests.length, 0, 'Krok 7: Brak cudzych zainteresowań Robotyka');

    // KROK 8: Rejestracja Użytkownika B (Anna Nowak)
    const userB = await authService.register('Anna Nowak', 'anna@test.com', 'password456');
    assert.equal(userB.name, 'Anna Nowak', 'Krok 8: Rejestracja Anny Nowak powiodła się');
    assert.notEqual(userB.id, userA.id, 'Krok 8: User B posiada unikalny identyfikator różny od User A');

    // KROK 9: Własne zainteresowania Użytkownika B
    await profileService.saveProfile({
      ...profileService.getProfile(),
      preferredName: 'Anna Nowak',
      interests: ['Biologia', 'Genetyka'],
      customInterests: ['Genetyka']
    });
    assert.ok(profileService.getProfile().customInterests.includes('Genetyka'));
    assert.equal(profileService.getProfile().customInterests.includes('Robotyka'), false);

    // KROK 10: Użytkownik B wylogowuje się
    await authService.logout();
    const afterLogoutB = authService.getCurrentAccount();
    assert.equal(afterLogoutB.isGuest, true, 'Krok 10: Po wylogowaniu B staje się Gościem');
    assert.equal(authService.getToken(), null, 'Krok 10: Token B został usunięty');

    // -------------------------------------------------------------
    // Powrót do Device A: Ponowne logowanie Piotra Polnika
    // -------------------------------------------------------------
    (globalThis as any).localStorage = deviceA.mockStorage;
    (globalThis as any).document = deviceA.mockDocument;

    // KROK 11: Zalogowanie z powrotem na konto Piotra
    const reloggedA = await authService.login('piotr@test.com', 'password123');
    assert.equal(reloggedA.id, userA.id, 'Krok 11: Zalogowano z powrotem do tego samego ID');
    assert.equal(reloggedA.name, 'Piotr Polnik', 'Krok 11: Prawidłowe konto Piotra');

    // KROK 12: Dane Piotra są nienaruszone
    profileService.reloadForUser(userA.id);
    const reloadedProfA = profileService.getProfile();
    assert.equal(reloadedProfA.preferredName, 'Piotr Polnik', 'Krok 12: Profil Piotra zachowany');
    assert.ok(reloadedProfA.customInterests.includes('Robotyka'), 'Krok 12: Robotyka zachowana');

    // KROK 13: Usunięcie konta Piotra Polnika (deleteAccount)
    await authService.deleteAccount();
    assert.equal(authService.isAuthenticated(), false, 'Krok 13: Brak autoryzacji po usunięciu konta');
    const guestAfterDelete = authService.getCurrentAccount();
    assert.equal(guestAfterDelete.isGuest, true, 'Krok 13: Przywrócono stan Gościa');
    assert.equal(serverUsers.some((u) => u.id === userA.id), false, 'Krok 13: Konto usunięte z bazy danych');
    assert.equal(serverUserData[userA.id], undefined, 'Krok 13: Dane usunięte z bazy danych');

    // KROK 14: Próba ponownego logowania usuniętym kontem kończy się błędem
    await assert.rejects(
      async () => {
        await authService.login('piotr@test.com', 'password123');
      },
      /Błędny email/
    );

    // KROK 15: Odświeżenie przeglądarki po usunięciu ciasteczek -> Czysty gość, brak wycieku
    deviceA.mockDocument.cookie = '';
    (authService as any).init();
    const finalAccount = authService.getCurrentAccount();
    assert.equal(finalAccount.isGuest, true, 'Krok 15: Czysty gość');
    assert.notEqual(finalAccount.id, userA.id, 'Krok 15: Całkowity brak pozostałości po usuniętym profilu');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
