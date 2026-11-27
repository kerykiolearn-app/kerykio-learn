/**
 * Współdzielone, deterministyczne funkcje scalania kolekcji konta dla klienta i backendu.
 * Zapobiegają cichemu nadpisywaniu lub utracie danych przy równoległej pracy wielu urządzeń
 * oraz separują lokalne ustawienia wyglądu urządzenia od danych konta.
 */

export const DEVICE_LOCAL_PREFERENCE_KEYS = new Set([
  // Wygląd i układ interfejsu (specyficzne dla konkretnego ekranu / urządzenia)
  'theme',
  'darkMode',
  'contrast',
  'fontSize',
  'reducedMotion',
  'deletedMotion',
  // Dostępność sprzętowa i czytnik ekranu
  'screenReaderAnnouncements',
  'screenReaderSpeech',
  'keyboardNavigation',
  // Audio, głos, mikrofon i lokalne efekty dźwiękowe
  'voiceSettings',
  'autoSpeak',
  'speakRate',
  'micDeviceId',
  'microphoneDeviceId',
  'speakerDeviceId',
  'audioInputDeviceId',
  'audioOutputDeviceId',
  'microphoneEnabled',
  'microphoneSensitivity',
  'soundEffects',
  'soundEffectsVolume',
  'soundFxEnabled',
  'soundFxVolume',
  // Konfiguracja połączenia lokalnego urządzenia
  'backendUrl'
]);

const DEVICE_LOCAL_APPEARANCE_KEYS = DEVICE_LOCAL_PREFERENCE_KEYS;

export interface AccountTombstoneEntry {
  id: string;
  deletedAt: string;
  deletedRev: number;
  deviceId?: string;
}

export interface SyncConflictRecord {
  collection: string;
  strategy: string;
  serverCollectionRev: number;
  clientBaseColRev: number;
}

export interface CollectionMergeOptions<T> {
  getId?: (item: T) => string;
  getTimestamp?: (item: T) => number;
  mergeSameItem?: (inc: T, ext: T, preferExisting?: boolean, preferIncoming?: boolean) => T;
  maxItems?: number;
  deletedIds?: Iterable<string>;
  preferServerOnConflict?: boolean;
  preferIncoming?: boolean;
}

const MAX_TOMBSTONES_PER_COLLECTION = 400;

export function toEpochMs(value?: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

/**
 * Zwraca zbiór identyfikatorów usuniętych przez serwer lub oczekujących usunięć lokalnych,
 * które powinny zostać usunięte z danej kolekcji.
 * Zapobiega zmartwychwstaniu rekordów usuniętych na innym urządzeniu przy nieaktualnej rewizji bazowej.
 */
export function resolveDeletedIdsForCollection(
  items: any[] | undefined | null,
  tombstones: AccountTombstoneEntry[] | undefined | null,
  clientBaseColRev: number = 0,
  extraDeletedIds?: Iterable<string>,
  getId?: (item: any) => string,
  getTs?: (item: any) => number
): Set<string> {
  const deleted = new Set<string>();
  if (extraDeletedIds) {
    for (const id of extraDeletedIds) {
      if (id) deleted.add(String(id));
    }
  }
  if (!Array.isArray(tombstones) || tombstones.length === 0) {
    return deleted;
  }

  const tombstoneMap = new Map<string, AccountTombstoneEntry>();
  for (const t of tombstones) {
    if (!t || !t.id) continue;
    tombstoneMap.set(String(t.id), t);
  }

  if (!Array.isArray(items) || items.length === 0) {
    for (const t of tombstoneMap.values()) {
      deleted.add(String(t.id));
    }
    return deleted;
  }

  const resolveId =
    getId || ((item: any) => String(item?.id || item?.diagnosticId || item?.assistanceId || ''));
  const resolveTs =
    getTs ||
    ((item: any) =>
      Math.max(
        toEpochMs(item?.updatedAt),
        toEpochMs(item?.resolvedAt),
        toEpochMs(item?.completedAt),
        toEpochMs(item?.lastReviewed),
        toEpochMs(item?.savedAt),
        toEpochMs(item?.timestamp),
        toEpochMs(item?.createdAt)
      ));

  for (const [tid, entry] of tombstoneMap.entries()) {
    const matchingItem = items.find((it) => it && typeof it === 'object' && resolveId(it) === tid);
    if (!matchingItem) {
      deleted.add(tid);
      continue;
    }
    // Jeśli urządzenie nie widziało rewizji zawierającej usunięcie, grobowiec bezwzględnie wygrywa (brak zależności od zegara urządzenia)
    if (clientBaseColRev < entry.deletedRev) {
      deleted.add(tid);
      continue;
    }
    const itemTs = resolveTs(matchingItem);
    const delTs = toEpochMs(entry.deletedAt);
    if (itemTs <= delTs) {
      deleted.add(tid);
    }
  }

  return deleted;
}

export function applyDeletionsToTombstones(
  existingTombstones: Record<string, AccountTombstoneEntry[]> | undefined | null,
  deletionsPatch: Record<string, string[]> | undefined | null,
  serverRev: number,
  nowIso: string,
  deviceId?: string
): Record<string, AccountTombstoneEntry[]> {
  const next: Record<string, AccountTombstoneEntry[]> = {};
  if (existingTombstones && typeof existingTombstones === 'object') {
    for (const [col, list] of Object.entries(existingTombstones)) {
      if (Array.isArray(list)) {
        next[col] = list
          .filter((e) => e && typeof e.id === 'string' && e.id.length > 0)
          .slice(-MAX_TOMBSTONES_PER_COLLECTION);
      }
    }
  }

  if (!deletionsPatch || typeof deletionsPatch !== 'object') {
    return next;
  }

  for (const [col, ids] of Object.entries(deletionsPatch)) {
    if (!Array.isArray(ids) || ids.length === 0) continue;
    const byId = new Map<string, AccountTombstoneEntry>();
    for (const entry of next[col] || []) {
      byId.set(entry.id, entry);
    }
    for (const rawId of ids) {
      const trimmed = typeof rawId === 'string' ? rawId.trim() : '';
      const id = col === 'customSubjects' ? trimmed.toLowerCase() : trimmed;
      if (!id) continue;
      byId.set(id, {
        id,
        deletedAt: nowIso,
        deletedRev: serverRev,
        ...(deviceId ? { deviceId } : {})
      });
    }
    next[col] = Array.from(byId.values()).slice(-MAX_TOMBSTONES_PER_COLLECTION);
  }

  return next;
}

export function extractDeviceLocalPreferences<T extends Record<string, any> | null | undefined>(
  raw: T
): Record<string, any> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const extracted: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (DEVICE_LOCAL_PREFERENCE_KEYS.has(k) && v !== undefined) {
      extracted[k] = v;
    }
  }
  return extracted;
}

export function stripDeviceLocalSettings<T extends Record<string, any> | null | undefined>(
  raw: T
): Record<string, any> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const cleaned: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (DEVICE_LOCAL_APPEARANCE_KEYS.has(k) || v === undefined) continue;
    if (k === 'notifications' && v && typeof v === 'object' && !Array.isArray(v)) {
      const { soundEffects: _localSoundFx, ...syncableNotif } = v as Record<string, any>;
      cleaned[k] = syncableNotif;
      continue;
    }
    if (k === 'tutorSettings' && v && typeof v === 'object' && !Array.isArray(v)) {
      const cleanTutor: Record<string, any> = {};
      for (const [tk, tv] of Object.entries(v as Record<string, any>)) {
        if (!DEVICE_LOCAL_APPEARANCE_KEYS.has(tk) && tv !== undefined) {
          cleanTutor[tk] = tv;
        }
      }
      cleaned[k] = cleanTutor;
      continue;
    }
    cleaned[k] = v;
  }
  return cleaned;
}

export function mergeUniqueStrings(
  incoming?: unknown,
  existing?: unknown,
  deletedNames?: Iterable<string>
): string[] {
  const deletedLower = new Set<string>();
  if (deletedNames) {
    for (const d of deletedNames) {
      if (typeof d === 'string' && d.trim()) {
        deletedLower.add(d.trim().toLowerCase());
      }
    }
  }
  const seen = new Map<string, string>();
  const pushList = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const raw of list) {
      if (typeof raw !== 'string') continue;
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      if (deletedLower.has(lower)) continue;
      if (!seen.has(lower)) {
        seen.set(lower, trimmed);
      }
    }
  };
  pushList(existing);
  pushList(incoming);
  return Array.from(seen.values());
}

export function mergeCollectionById<T extends Record<string, any>>(
  incoming: T[] | undefined | null,
  existing: T[] | undefined | null,
  options?: CollectionMergeOptions<T>
): T[] {
  const safeExisting = Array.isArray(existing) ? existing : [];
  const safeIncoming = Array.isArray(incoming) ? incoming : [];
  const deletedSet = new Set<string>();
  if (options?.deletedIds) {
    for (const id of options.deletedIds) {
      if (id) deletedSet.add(String(id));
    }
  }
  const preferExisting = Boolean(options?.preferServerOnConflict);
  const preferIncoming = Boolean(options?.preferIncoming);

  const getId =
    options?.getId ||
    ((item: T) => String(item?.id || item?.diagnosticId || item?.assistanceId || ''));
  const getTimestamp =
    options?.getTimestamp ||
    ((item: T) =>
      Math.max(
        toEpochMs(item?.updatedAt),
        toEpochMs(item?.resolvedAt),
        toEpochMs(item?.completedAt),
        toEpochMs(item?.lastReviewed),
        toEpochMs(item?.savedAt),
        toEpochMs(item?.timestamp),
        toEpochMs(item?.createdAt)
      ));

  const byId = new Map<string, T>();
  const noIdItems: T[] = [];

  for (const ext of safeExisting) {
    if (!ext || typeof ext !== 'object') continue;
    const id = getId(ext);
    if (!id) {
      noIdItems.push(ext);
      continue;
    }
    if (deletedSet.has(id)) continue;
    byId.set(id, ext);
  }

  for (const inc of safeIncoming) {
    if (!inc || typeof inc !== 'object') continue;
    const id = getId(inc);
    if (!id) {
      noIdItems.push(inc);
      continue;
    }
    if (deletedSet.has(id)) continue;
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, inc);
      continue;
    }
    if (options?.mergeSameItem) {
      byId.set(id, options.mergeSameItem(inc, prev, preferExisting, preferIncoming));
    } else if (preferIncoming) {
      byId.set(id, { ...prev, ...inc });
    } else if (preferExisting) {
      // Przy konflikcie rewizji (starsza baza klienta) zachowaj zatwierdzone pola serwera niezależnie od zegara klienta
      byId.set(id, { ...inc, ...prev });
    } else {
      const incTs = getTimestamp(inc);
      const prevTs = getTimestamp(prev);
      byId.set(id, incTs >= prevTs ? { ...prev, ...inc } : { ...inc, ...prev });
    }
  }

  const merged = [...Array.from(byId.values()), ...noIdItems];
  merged.sort((a, b) => getTimestamp(b) - getTimestamp(a));
  return typeof options?.maxItems === 'number' && options.maxItems > 0
    ? merged.slice(0, options.maxItems)
    : merged;
}

function normalizeMergedMessageRole(msg: any): 'user' | 'assistant' {
  const raw = String(msg?.sender || msg?.speaker || msg?.role || '').toLowerCase();
  return raw === 'user' ? 'user' : 'assistant';
}

function normalizeMergedMessageText(text: unknown): string {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function mergeTwoMessages(base: any, incoming: any, preferBaseOnTextTie = false): any {
  const baseText = String(base?.text || '').trim();
  const incText = String(incoming?.text || '').trim();
  const baseInterrupted = Boolean(base?.interrupted || base?.cancelledByUser);
  const incInterrupted = Boolean(incoming?.interrupted || incoming?.cancelledByUser);

  let chosenText = baseText;
  if (!baseText && incText) {
    chosenText = incText;
  } else if (incText && baseText) {
    if (baseInterrupted && !incInterrupted && incText.length >= baseText.length) {
      chosenText = incText;
    } else if (!preferBaseOnTextTie && incText.length > baseText.length && incText.startsWith(baseText.slice(0, 24))) {
      chosenText = incText;
    } else if (!preferBaseOnTextTie && incoming?.updatedAt && toEpochMs(incoming.updatedAt) >= toEpochMs(base?.updatedAt || base?.timestamp)) {
      chosenText = incText;
    } else if (!baseInterrupted && incInterrupted && baseText.length >= incText.length) {
      chosenText = baseText;
    }
  }

  const mergedText = chosenText || incoming?.text || base?.text || '';
  const hasFinalText = Boolean(String(mergedText || '').trim());
  const mergedMemorySaved = incoming?.memorySaved || base?.memorySaved;
  const mergedMemoryDeleted = incoming?.memoryDeleted || base?.memoryDeleted;
  const mergedGoalDeleted = incoming?.goalDeleted || base?.goalDeleted;

  let mergedMemoryStatus = incoming?.memoryStatus ?? base?.memoryStatus;
  if (mergedMemorySaved || base?.memoryStatus === 'saved' || incoming?.memoryStatus === 'saved') {
    mergedMemoryStatus = 'saved';
  } else if (mergedMemoryDeleted || base?.memoryStatus === 'deleted' || incoming?.memoryStatus === 'deleted') {
    mergedMemoryStatus = 'deleted';
  } else if (hasFinalText && (mergedMemoryStatus === 'saving' || mergedMemoryStatus === 'deleting')) {
    mergedMemoryStatus = undefined;
  }

  let mergedGoalStatus = incoming?.goalStatus ?? base?.goalStatus;
  if (mergedGoalDeleted || base?.goalStatus === 'deleted' || incoming?.goalStatus === 'deleted') {
    mergedGoalStatus = 'deleted';
  } else if (hasFinalText && mergedGoalStatus === 'deleting') {
    mergedGoalStatus = undefined;
  }

  return {
    ...base,
    ...incoming,
    id: base?.id || incoming?.id,
    text: mergedText,
    timestamp: base?.timestamp || incoming?.timestamp,
    memoryStatus: mergedMemoryStatus,
    memorySaved: mergedMemorySaved,
    memoryDeleted: mergedMemoryDeleted,
    goalStatus: mergedGoalStatus,
    goalDeleted: mergedGoalDeleted,
    interrupted: baseInterrupted && incInterrupted ? true : Boolean(incoming?.interrupted && baseInterrupted),
    cancelledByUser: Boolean(base?.cancelledByUser || incoming?.cancelledByUser) || undefined
  };
}

/**
 * Deterministically merges two message lists from client/server or multi-device sync:
 * preserves chronological order, keeps explicit IDs & timestamps intact, and
 * prevents duplicate turns when backend stream auto-save and client sync assign different IDs.
 */
export function deduplicateAndMergeMessages(
  existingMsgs?: unknown,
  incomingMsgs?: unknown,
  options?: { preferExisting?: boolean }
): any[] {
  const items: Array<{ msg: any; order: number }> = [];
  const byId = new Map<string, number>();

  const pushMsg = (raw: any, fromIncoming: boolean) => {
    if (!raw || typeof raw !== 'object') return;
    const role = normalizeMergedMessageRole(raw);
    const normText = normalizeMergedMessageText(raw.text);
    const explicitId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : '';
    const msgTs = toEpochMs(raw.timestamp);

    if (explicitId && byId.has(explicitId)) {
      const idx = byId.get(explicitId)!;
      items[idx].msg = mergeTwoMessages(items[idx].msg, raw, Boolean(options?.preferExisting && fromIncoming));
      return;
    }

    // Check semantic match to avoid duplicating auto-saved server turns vs client-generated IDs
    const MATCH_WINDOW_MS = 5 * 60 * 1000;
    const PREFIX_WINDOW_MS = 2 * 60 * 1000;
    let semanticIdx = -1;
    if (normText) {
      for (let i = items.length - 1; i >= 0; i--) {
        const candidate = items[i].msg;
        if (normalizeMergedMessageRole(candidate) !== role) continue;
        const candNorm = normalizeMergedMessageText(candidate.text);
        if (!candNorm) continue;
        const candTs = toEpochMs(candidate.timestamp);
        const withinTimestamp = !msgTs || !candTs || Math.abs(msgTs - candTs) <= MATCH_WINDOW_MS;

        if (candNorm === normText && withinTimestamp) {
          semanticIdx = i;
          break;
        }

        // Collapse an interrupted prefix against its completed turn within close proximity
        const oneInterrupted =
          Boolean(candidate.interrupted || candidate.cancelledByUser) !==
          Boolean(raw.interrupted || raw.cancelledByUser);
        const withinPrefixWindow = !msgTs || !candTs || Math.abs(msgTs - candTs) <= PREFIX_WINDOW_MS;
        if (
          oneInterrupted &&
          withinPrefixWindow &&
          (candNorm.startsWith(normText.slice(0, 32)) || normText.startsWith(candNorm.slice(0, 32))) &&
          Math.min(candNorm.length, normText.length) >= 12
        ) {
          semanticIdx = i;
          break;
        }
      }
    }

    if (semanticIdx >= 0) {
      items[semanticIdx].msg = mergeTwoMessages(
        items[semanticIdx].msg,
        raw,
        Boolean(options?.preferExisting && fromIncoming)
      );
      if (explicitId && !byId.has(explicitId)) {
        byId.set(explicitId, semanticIdx);
      }
      return;
    }

    const order = items.length;
    items.push({ msg: { ...raw }, order });
    if (explicitId) {
      byId.set(explicitId, order);
    }
  };

  if (Array.isArray(existingMsgs)) {
    for (const m of existingMsgs) pushMsg(m, false);
  }
  if (Array.isArray(incomingMsgs)) {
    for (const m of incomingMsgs) pushMsg(m, true);
  }

  return items
    .map((entry) => ({
      ...entry,
      ts: toEpochMs(entry.msg?.timestamp)
    }))
    .sort((a, b) => {
      if (a.ts > 0 && b.ts > 0 && a.ts !== b.ts) {
        return a.ts - b.ts;
      }
      return a.order - b.order;
    })
    .map((entry) => entry.msg);
}

export function mergeConversations(
  incoming?: any[] | null,
  existing?: any[] | null,
  options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean; preferIncoming?: boolean }
): any[] {
  return mergeCollectionById(incoming, existing, {
    deletedIds: options?.deletedIds,
    preferServerOnConflict: options?.preferServerOnConflict,
    preferIncoming: options?.preferIncoming,
    mergeSameItem: (inc, ext, preferExisting, preferIncoming) => {
      const incTs = Math.max(toEpochMs(inc.updatedAt), toEpochMs(inc.createdAt));
      const extTs = Math.max(toEpochMs(ext.updatedAt), toEpochMs(ext.createdAt));
      const pickExt = preferIncoming ? false : preferExisting || extTs > incTs;
      const newer = pickExt ? ext : inc;
      const older = pickExt ? inc : ext;

      const messages = deduplicateAndMergeMessages(older.messages, newer.messages, {
        preferExisting: Boolean(preferExisting && !preferIncoming && pickExt)
      });

      const mergedMetadata =
        older.metadata || newer.metadata
          ? {
              ...(older.metadata && typeof older.metadata === 'object' ? older.metadata : {}),
              ...(newer.metadata && typeof newer.metadata === 'object' ? newer.metadata : {})
            }
          : undefined;

      return {
        ...older,
        ...newer,
        ...(mergedMetadata ? { metadata: mergedMetadata } : {}),
        messages
      };
    }
  });
}

export function mergeFlashcardCategories(
  incoming?: any[] | null,
  existing?: any[] | null,
  options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean; preferIncoming?: boolean }
): any[] {
  return mergeCollectionById(incoming, existing, {
    deletedIds: options?.deletedIds,
    preferServerOnConflict: options?.preferServerOnConflict,
    preferIncoming: options?.preferIncoming,
    mergeSameItem: (inc, ext, preferExisting, preferIncoming) => {
      const pickExt = !preferIncoming && Boolean(preferExisting);
      return {
        ...(pickExt ? inc : ext),
        ...(pickExt ? ext : inc),
        topics: mergeUniqueStrings(inc.topics, ext.topics)
      };
    }
  });
}

export function mergeFlashcardDecks(
  incoming?: any[] | null,
  existing?: any[] | null,
  options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean; preferIncoming?: boolean }
): any[] {
  return mergeCollectionById(incoming, existing, {
    deletedIds: options?.deletedIds,
    preferServerOnConflict: options?.preferServerOnConflict,
    preferIncoming: options?.preferIncoming,
    mergeSameItem: (inc, ext, preferExisting, preferIncoming) => {
      const mergedCards = mergeCollectionById(inc.cards, ext.cards, {
        getId: (c) => String(c?.id || `${c?.front || ''}::${c?.back || ''}`),
        preferServerOnConflict: preferExisting,
        preferIncoming,
        mergeSameItem: (ic, ec) => {
          const icRev = Math.max(toEpochMs(ic.lastReviewed), toEpochMs(ic.updatedAt));
          const ecRev = Math.max(toEpochMs(ec.lastReviewed), toEpochMs(ec.updatedAt));
          const icReps = Number(ic.reps || 0);
          const ecReps = Number(ec.reps || 0);
          if (preferIncoming) {
            const pickInc = icReps >= ecReps || (icReps === ecReps && icRev >= ecRev);
            return pickInc ? { ...ec, ...ic } : { ...ic, ...ec };
          }
          if (preferExisting) {
            // Przy starszej rewizji zachowaj postęp SRS o wyższej liczbie powtórzeń lub stan serwera
            const pickExt = ecReps > icReps || (ecReps === icReps && ecRev >= icRev);
            return pickExt ? { ...ic, ...ec } : { ...ec, ...ic };
          }
          const pickIncoming = icRev > ecRev || (icRev === ecRev && icReps >= ecReps);
          return pickIncoming ? { ...ec, ...ic } : { ...ic, ...ec };
        }
      });

      const incTs = Math.max(toEpochMs(inc.updatedAt), toEpochMs(inc.createdAt));
      const extTs = Math.max(toEpochMs(ext.updatedAt), toEpochMs(ext.createdAt));
      const pickExt = !preferIncoming && (Boolean(preferExisting) || extTs > incTs);
      const base = pickExt ? { ...inc, ...ext } : { ...ext, ...inc };
      return {
        ...base,
        cards: mergedCards
      };
    }
  });
}

export function mergeQuizzes(
  incoming?: any[] | null,
  existing?: any[] | null,
  options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean; preferIncoming?: boolean }
): any[] {
  return mergeCollectionById(incoming, existing, {
    deletedIds: options?.deletedIds,
    preferServerOnConflict: options?.preferServerOnConflict,
    preferIncoming: options?.preferIncoming,
    mergeSameItem: (inc, ext, preferExisting, preferIncoming) => {
      const incDone = inc.status === 'completed';
      const extDone = ext.status === 'completed';
      if (incDone && !extDone) return { ...ext, ...inc };
      if (extDone && !incDone) return { ...inc, ...ext };

      if (preferIncoming) return { ...ext, ...inc };
      if (preferExisting) return { ...inc, ...ext };
      const incAns = inc.answers && typeof inc.answers === 'object' ? Object.keys(inc.answers).length : 0;
      const extAns = ext.answers && typeof ext.answers === 'object' ? Object.keys(ext.answers).length : 0;
      const incTs = Math.max(toEpochMs(inc.completedAt), toEpochMs(inc.updatedAt), toEpochMs(inc.createdAt));
      const extTs = Math.max(toEpochMs(ext.completedAt), toEpochMs(ext.updatedAt), toEpochMs(ext.createdAt));

      const preferInc = incTs > extTs || (incTs === extTs && incAns >= extAns);
      return preferInc ? { ...ext, ...inc } : { ...inc, ...ext };
    }
  });
}

export function mergeAccountProfiles(
  incoming?: Record<string, any> | null,
  existing?: Record<string, any> | null,
  options?: { preferServerOnConflict?: boolean; preferIncoming?: boolean }
): Record<string, any> | null {
  if (!incoming && !existing) return null;
  if (!incoming) return existing ? { ...existing } : null;
  if (!existing) return { ...incoming };

  const incTs = toEpochMs(incoming.updatedAt);
  const extTs = toEpochMs(existing.updatedAt);
  const useExistingAsPrimary = options?.preferIncoming
    ? false
    : options?.preferServerOnConflict
    ? true
    : extTs > incTs;
  const primary = useExistingAsPrimary ? existing : incoming;
  const secondary = useExistingAsPrimary ? incoming : existing;

  const merged: Record<string, any> = {
    ...secondary,
    ...primary
  };
  for (const localKey of DEVICE_LOCAL_PREFERENCE_KEYS) {
    delete merged[localKey];
  }

  for (const arrayField of [
    'interests',
    'goals',
    'customGoals',
    'subjects',
    'customSubjects',
    'programSubjects',
    'interestedSubjects',
    'additionalSubjects',
    'leadingSubjects'
  ]) {
    if (Array.isArray(primary[arrayField]) || Array.isArray(secondary[arrayField])) {
      merged[arrayField] = mergeUniqueStrings(primary[arrayField], secondary[arrayField]);
    }
  }

  // Nigdy nie nadpisuj istniejącego uniqueStudentId pustą wartością
  if (existing.uniqueStudentId) {
    merged.uniqueStudentId = existing.uniqueStudentId;
  } else if (incoming.uniqueStudentId) {
    merged.uniqueStudentId = incoming.uniqueStudentId;
  }

  // Zawsze zachowuj najwcześniejszą poprawną datę utworzenia konta
  const extCreatedMs = toEpochMs(existing.createdAt);
  const incCreatedMs = toEpochMs(incoming.createdAt);
  if (extCreatedMs > 0 && incCreatedMs > 0) {
    merged.createdAt = extCreatedMs <= incCreatedMs ? existing.createdAt : incoming.createdAt;
  } else if (extCreatedMs > 0) {
    merged.createdAt = existing.createdAt;
  } else if (incCreatedMs > 0) {
    merged.createdAt = incoming.createdAt;
  }

  if (existing.isPersonalized === true || incoming.isPersonalized === true) {
    merged.isPersonalized = true;
  }
  if (existing.onboardingCompleted === true || incoming.onboardingCompleted === true) {
    merged.onboardingCompleted = true;
  }

  return merged;
}

export function mergeAccountProgress(
  incoming?: Record<string, any> | null,
  existing?: Record<string, any> | null
): Record<string, any> | null {
  if (!incoming && !existing) return null;
  if (!incoming) return existing ? { ...existing } : null;
  if (!existing) return { ...incoming };

  const extDate = typeof existing.lastActiveDate === 'string' ? existing.lastActiveDate : '';
  const incDate = typeof incoming.lastActiveDate === 'string' ? incoming.lastActiveDate : '';
  const latestDate = incDate >= extDate ? incDate : extDate;

  return {
    ...existing,
    ...incoming,
    xp: Math.max(Number(existing.xp || 0), Number(incoming.xp || 0)),
    level: Math.max(Number(existing.level || 1), Number(incoming.level || 1)),
    streakDays: Math.max(Number(existing.streakDays || 0), Number(incoming.streakDays || 0)),
    completedSessions: Math.max(
      Number(existing.completedSessions || 0),
      Number(incoming.completedSessions || 0)
    ),
    lastActiveDate: latestDate || new Date().toISOString().split('T')[0]
  };
}

export function mergeMistakes(
  incoming?: any[] | null,
  existing?: any[] | null,
  options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean; preferIncoming?: boolean }
): any[] {
  return mergeCollectionById(incoming, existing, {
    deletedIds: options?.deletedIds,
    preferServerOnConflict: options?.preferServerOnConflict,
    preferIncoming: options?.preferIncoming,
    mergeSameItem: (inc, ext, preferExisting, preferIncoming) => {
      if (ext.resolved && !inc.resolved) return { ...inc, ...ext };
      if (inc.resolved && !ext.resolved) return { ...ext, ...inc };
      if (preferIncoming) return { ...ext, ...inc };
      if (preferExisting) return { ...inc, ...ext };
      const incTs = Math.max(toEpochMs(inc.resolvedAt), toEpochMs(inc.createdAt));
      const extTs = Math.max(toEpochMs(ext.resolvedAt), toEpochMs(ext.createdAt));
      const pickInc = incTs >= extTs;
      return pickInc ? { ...ext, ...inc } : { ...inc, ...ext };
    }
  });
}

export function mergeHelpHistory(
  incoming?: any[] | null,
  existing?: any[] | null,
  options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean; preferIncoming?: boolean }
): any[] {
  return mergeCollectionById(incoming, existing, {
    deletedIds: options?.deletedIds,
    preferServerOnConflict: options?.preferServerOnConflict,
    preferIncoming: options?.preferIncoming,
    getId: (item) => String(item?.id || item?.assistanceId || item?.guide?.id || ''),
    maxItems: 35,
    mergeSameItem: (inc, ext, preferExisting, preferIncoming) => {
      const completed = Boolean(inc.completed || ext.completed);
      const pickExt = preferIncoming
        ? false
        : Boolean(preferExisting) || toEpochMs(ext.guide?.createdAt) > toEpochMs(inc.guide?.createdAt);
      const base = pickExt ? { ...inc, ...ext } : { ...ext, ...inc };
      return { ...base, completed };
    }
  });
}

export function mergeSupportHistory(
  incoming?: any[] | null,
  existing?: any[] | null,
  options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean; preferIncoming?: boolean }
): any[] {
  return mergeCollectionById(incoming, existing, {
    deletedIds: options?.deletedIds,
    preferServerOnConflict: options?.preferServerOnConflict,
    preferIncoming: options?.preferIncoming,
    getId: (item) => String(item?.id || item?.diagnosis?.id || item?.diagnosticId || ''),
    maxItems: 30
  });
}

export function mergeNotifications(
  incoming?: any[] | null,
  existing?: any[] | null,
  options?: { deletedIds?: Iterable<string>; preferServerOnConflict?: boolean; preferIncoming?: boolean }
): any[] {
  return mergeCollectionById(incoming, existing, {
    deletedIds: options?.deletedIds,
    preferServerOnConflict: options?.preferServerOnConflict,
    preferIncoming: options?.preferIncoming,
    maxItems: 50,
    mergeSameItem: (inc, ext, preferExisting, preferIncoming) => {
      const pickExt = !preferIncoming && Boolean(preferExisting);
      return {
        ...(pickExt ? inc : ext),
        ...(pickExt ? ext : inc),
        read: Boolean(inc.read || ext.read)
      };
    }
  });
}

export function mergeDifficultyRecords(
  incoming?: Record<string, any> | null,
  existing?: Record<string, any> | null
): Record<string, any> {
  const safeExt = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};
  const safeInc = incoming && typeof incoming === 'object' && !Array.isArray(incoming) ? incoming : {};
  const merged: Record<string, any> = { ...safeExt };

  for (const [key, incRec] of Object.entries(safeInc)) {
    if (!incRec || typeof incRec !== 'object') continue;
    const extRec = merged[key];
    if (!extRec) {
      merged[key] = incRec;
      continue;
    }
    const incTs = toEpochMs(incRec.lastActivityDate);
    const extTs = toEpochMs(extRec.lastActivityDate);
    const incAttempts = Number(incRec.quizAttemptsCount || 0) + Number(incRec.mistakeCount || 0);
    const extAttempts = Number(extRec.quizAttemptsCount || 0) + Number(extRec.mistakeCount || 0);
    const pickInc = incTs > extTs || (incTs === extTs && incAttempts >= extAttempts);
    merged[key] = {
      ...(pickInc ? extRec : incRec),
      ...(pickInc ? incRec : extRec),
      specificConceptsStruggled: mergeUniqueStrings(
        incRec.specificConceptsStruggled,
        extRec.specificConceptsStruggled
      )
    };
  }
  return merged;
}

export function mergeTutorSession(
  incoming?: Record<string, any> | null,
  existing?: Record<string, any> | null,
  options?: { preferServerOnConflict?: boolean; preferIncoming?: boolean }
): Record<string, any> | null {
  if (!incoming && !existing) return null;
  if (!incoming) return existing ? { ...existing } : null;
  if (!existing) return { ...incoming };

  const getLastActivity = (sess: Record<string, any>): number => {
    const msgs = Array.isArray(sess.messages) ? sess.messages : [];
    const lastMsgTs = msgs.length > 0 ? toEpochMs(msgs[msgs.length - 1]?.timestamp) : 0;
    return Math.max(lastMsgTs, toEpochMs(sess.pausedAt), toEpochMs(sess.startTime));
  };

  if (incoming.sessionId && incoming.sessionId === existing.sessionId) {
    const pickExt = options?.preferIncoming
      ? false
      : Boolean(options?.preferServerOnConflict) || getLastActivity(existing) > getLastActivity(incoming);
    const primary = pickExt ? existing : incoming;
    const secondary = pickExt ? incoming : existing;
    const messages = deduplicateAndMergeMessages(secondary.messages, primary.messages, {
      preferExisting: Boolean(options?.preferServerOnConflict && !options?.preferIncoming)
    });
    const mergedMetadata =
      secondary.metadata || primary.metadata
        ? {
            ...(secondary.metadata && typeof secondary.metadata === 'object' ? secondary.metadata : {}),
            ...(primary.metadata && typeof primary.metadata === 'object' ? primary.metadata : {})
          }
        : undefined;
    return {
      ...secondary,
      ...primary,
      ...(mergedMetadata ? { metadata: mergedMetadata } : {}),
      messages
    };
  }

  if (options?.preferIncoming) {
    return { ...incoming };
  }
  if (options?.preferServerOnConflict) {
    return { ...existing };
  }
  return getLastActivity(incoming) >= getLastActivity(existing) ? { ...incoming } : { ...existing };
}

export function mergeLearningPreferences(
  incoming?: Record<string, any> | null,
  existing?: Record<string, any> | null,
  options?: { preferServerOnConflict?: boolean; preferIncoming?: boolean }
): Record<string, any> | null {
  const cleanInc = stripDeviceLocalSettings(incoming);
  const cleanExt = stripDeviceLocalSettings(existing);
  if (!cleanInc && !cleanExt) return null;
  if (!cleanInc) return cleanExt;
  if (!cleanExt) return cleanInc;

  const pickExt = !options?.preferIncoming && Boolean(options?.preferServerOnConflict);
  const primary = pickExt ? cleanExt : cleanInc;
  const secondary = pickExt ? cleanInc : cleanExt;

  return {
    ...secondary,
    ...primary,
    learningPreferences:
      primary.learningPreferences || secondary.learningPreferences
        ? {
            ...(secondary.learningPreferences || {}),
            ...(primary.learningPreferences || {})
          }
        : undefined,
    notifications:
      primary.notifications || secondary.notifications
        ? {
            ...(secondary.notifications || {}),
            ...(primary.notifications || {})
          }
        : undefined
  };
}
