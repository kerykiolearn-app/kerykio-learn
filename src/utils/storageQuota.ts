const ACCOUNT_STORAGE_KEY = 'kerykio_learn_account_v3';
const GUEST_SCOPE_KEY = 'kerykio_guest_session_scope_v1';

/**
 * Zwraca aktywne ID zalogowanego użytkownika (o ile sesja nie jest trybem gościa).
 */
export function getActiveAuthenticatedUserId(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(ACCOUNT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && !parsed.isGuest && typeof parsed.id === 'string' && parsed.id.trim()) {
      return parsed.id.trim();
    }
  } catch {}
  return null;
}

/**
 * Bezpiecznie zwraca wszystkie klucze z `localStorage` zgodnie z API `Storage.key(i)`.
 */
export function listLocalStorageKeys(): string[] {
  if (typeof localStorage === 'undefined') return [];
  const keys: string[] = [];
  try {
    if (typeof localStorage.key === 'function' && typeof localStorage.length === 'number') {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k !== null) keys.push(k);
      }
      return keys;
    }
    return Object.keys(localStorage);
  } catch {
    return keys;
  }
}

/**
 * Zwalnia jeden największy zbędny klucz z przestrzeni `kerykio_guest_*`
 * (najpierw już zmigrowane duplikaty, opcjonalnie pozostałe cienie gościa przy zapisie `kerykio_user_*`).
 */
export function freeRedundantGuestStorageSpace(
  activeUserId: string | null,
  options?: { purgeAnyGuestShadow?: boolean; excludeKey?: string }
): boolean {
  if (typeof localStorage === 'undefined') return false;
  const excludeKey = options?.excludeKey || '';

  const keys = listLocalStorageKeys();
  if (keys.length === 0) return false;

  const candidates: Array<{ key: string; size: number; isDuplicate: boolean }> = [];
  for (const key of keys) {
    if (!key.startsWith('kerykio_guest_') || key === GUEST_SCOPE_KEY || key === excludeKey) {
      continue;
    }
    const suffix = key.slice('kerykio_guest_'.length);
    if (!suffix) continue;
    let size = 0;
    try {
      size = (localStorage.getItem(key) || '').length;
    } catch {
      size = 0;
    }
    let isDuplicate = false;
    if (activeUserId) {
      try {
        isDuplicate = localStorage.getItem(`kerykio_user_${activeUserId}_${suffix}`) !== null;
      } catch {
        isDuplicate = false;
      }
    }
    if (isDuplicate || (options?.purgeAnyGuestShadow && activeUserId)) {
      candidates.push({ key, size, isDuplicate });
    }
  }

  if (candidates.length === 0) return false;

  // Usuwaj najpierw już skopiowane duplikaty, od największych (np. 2 MB cele z obrazkami)
  candidates.sort((a, b) => {
    if (a.isDuplicate !== b.isDuplicate) return a.isDuplicate ? -1 : 1;
    return b.size - a.size;
  });

  try {
    localStorage.removeItem(candidates[0].key);
    return true;
  } catch {
    return false;
  }
}

/**
 * Zwalnia miejsce w ciężkich kluczach bieżącego użytkownika w `localStorage` przy QuotaExceededError
 * (wyłącznie lokalny cache `localStorage` — dane w pamięci i na backendzie pozostają nietknięte):
 * 1) usuwa ciężkie inline załączniki (> 60 KB) z lokalnego cache celów i rozmów;
 * 2) dla krytycznych kluczy (profil, ustawienia, rozmowy, postęp) przycina najstarsze wpisy w lokalnym cache zdarzeń statystyk/aktywności.
 */
function compactOversizedUserCacheStep(userId: string, excludeKey: string): boolean {
  if (typeof localStorage === 'undefined' || !userId) return false;

  const stripAttachment = (att: any) => {
    if (!att || typeof att !== 'object') return att;
    const url = typeof att.url === 'string' ? att.url : '';
    const content = typeof att.content === 'string' ? att.content : '';
    if (url.length > 60000 || content.length > 15000) {
      return {
        ...att,
        url: url.length > 60000 ? (att.type === 'image' ? '' : url.slice(0, 500)) : att.url,
        content: content.length > 15000 ? content.slice(0, 15000) : att.content
      };
    }
    return att;
  };

  const goalsKey = `kerykio_user_${userId}_goals_v4`;
  if (goalsKey !== excludeKey) {
    try {
      const rawGoals = localStorage.getItem(goalsKey);
      if (rawGoals && rawGoals.length > 120000) {
        const parsedGoals = JSON.parse(rawGoals);
        if (Array.isArray(parsedGoals)) {
          const compacted = parsedGoals.map((g: any) =>
            g && Array.isArray(g.attachments)
              ? { ...g, attachments: g.attachments.map(stripAttachment) }
              : g
          );
          const nextRaw = JSON.stringify(compacted);
          if (nextRaw.length < rawGoals.length) {
            localStorage.setItem(goalsKey, nextRaw);
            return true;
          }
        }
      }
    } catch {}
  }

  const convKey = `kerykio_user_${userId}_conversations_v4`;
  if (convKey !== excludeKey) {
    try {
      const rawConv = localStorage.getItem(convKey);
      if (rawConv && rawConv.length > 180000) {
        const parsedConv = JSON.parse(rawConv);
        if (Array.isArray(parsedConv)) {
          const compacted = parsedConv.map((c: any) => ({
            ...c,
            messages: Array.isArray(c?.messages)
              ? c.messages.map((m: any) => ({
                  ...m,
                  attachment: m?.attachment ? stripAttachment(m.attachment) : m?.attachment,
                  attachments: Array.isArray(m?.attachments)
                    ? m.attachments.map(stripAttachment)
                    : m?.attachments
                }))
              : c?.messages
          }));
          const nextRaw = JSON.stringify(compacted);
          if (nextRaw.length < rawConv.length) {
            localStorage.setItem(convKey, nextRaw);
            return true;
          }
        }
      }
    } catch {}
  }

  const isCriticalKey =
    excludeKey === ACCOUNT_STORAGE_KEY ||
    excludeKey.endsWith('_profile_v4') ||
    excludeKey.endsWith('_settings_v4') ||
    excludeKey.endsWith('_conversations_v4') ||
    excludeKey.endsWith('_progress_v4');

  if (isCriticalKey) {
    const trimmableKeys = [
      `kerykio_user_${userId}_statistics_events_v4`,
      `kerykio_user_${userId}_activity_v4`,
      `kerykio_user_${userId}_help_history_v4`,
      `kerykio_user_${userId}_support_history_v4`
    ];
    for (const trimKey of trimmableKeys) {
      if (trimKey === excludeKey) continue;
      try {
        const raw = localStorage.getItem(trimKey);
        if (raw && raw.length > 100000) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 25) {
            const trimmed = JSON.stringify(parsed.slice(-25));
            if (trimmed.length < raw.length) {
              localStorage.setItem(trimKey, trimmed);
              return true;
            }
          }
        }
      } catch {}
    }
  }

  return false;
}

/**
 * Bezpieczny zapis do `localStorage`, który przy `QuotaExceededError` zwalnia
 * zduplikowane klucze `kerykio_guest_*` po zalogowaniu oraz kompresuje ciężki cache załączników i ponawia zapis.
 */
export function safeSetLocalStorageItem(
  key: string,
  value: string,
  explicitUserId?: string | null
): boolean {
  if (typeof localStorage === 'undefined') return false;

  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    const resolvedUserId = explicitUserId !== undefined ? explicitUserId : getActiveAuthenticatedUserId();
    if (!resolvedUserId) return false;

    const purgeAnyGuestShadow = key.startsWith(`kerykio_user_${resolvedUserId}_`);
    const maxAttempts = Math.max(4, localStorage.length);
    for (let i = 0; i < maxAttempts; i++) {
      const freed = freeRedundantGuestStorageSpace(resolvedUserId, {
        purgeAnyGuestShadow,
        excludeKey: key
      });
      if (!freed) break;
      try {
        localStorage.setItem(key, value);
        return true;
      } catch {
        // Kontynuuj zwalnianie kolejnego największego zbędnego klucza gościa
      }
    }

    // Drugi poziom odzyskiwania miejsca: kompresja ciężkich załączników / cache konta (chroni przed limitem 5 MB na telefonie)
    for (let i = 0; i < 6; i++) {
      const compacted = compactOversizedUserCacheStep(resolvedUserId, key);
      if (!compacted) break;
      try {
        localStorage.setItem(key, value);
        return true;
      } catch {
        // Kontynuuj przycinanie kolejnego dużego klucza cache
      }
    }
    return false;
  }
}
