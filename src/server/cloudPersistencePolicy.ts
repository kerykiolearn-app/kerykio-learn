import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { atomicWriteJsonSync } from './atomicFileWrite.ts';
import {
  AccountIdentityStore,
  REVOKED_SESSION_TOMBSTONE_MS,
  SESSION_TTL_MS
} from './accountIdentityStore.ts';
import {
  DevicePairingStore,
  PAIRING_TOMBSTONE_TTL_MS,
  PAIRING_TTL_MS
} from './devicePairingStore.ts';

export const SECURITY_AUDIT_RETENTION_DAYS = 90;
export const SECURITY_AUDIT_RETENTION_MS = SECURITY_AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const MAX_SECURITY_AUDIT_RECORDS = 2000;

export type PersistenceStorageMode =
  | 'configured_persistent_volume'
  | 'ephemeral_cloud_warning'
  | 'local_host_filesystem';

export interface PersistenceEnvironmentStatus {
  storageMode: PersistenceStorageMode;
  writable: boolean;
  supportsAtomicWrites: boolean;
  backupSupported: boolean;
  volumeConfigured: boolean;
  manualCloudConfigurationRequired: boolean;
  notes: string[];
}

export interface DataRetentionCategorySpec {
  id:
    | 'userProfile'
    | 'personalizationSettings'
    | 'educationalPerformance'
    | 'conversationTranscripts'
    | 'aiMemories'
    | 'sessionMetadata'
    | 'temporaryProcessingData'
    | 'securityAndAuditLogs';
  label: string;
  whatIsStored: string[];
  whereStored: string;
  whyStored: string;
  retentionRule: 'retained_until_user_deletion' | 'automatic_expiration' | 'automatic_short_expiration';
  automaticExpirationMs: number | null;
  automaticExpirationLabel: string;
  howUserCanDelete: string[];
}

export interface ProviderSideRetentionNote {
  provider: string;
  purpose: string;
  retentionDistinction: string;
}

export interface CompleteDataRetentionPolicy {
  policyVersion: number;
  updatedAt: string;
  categories: Record<DataRetentionCategorySpec['id'], DataRetentionCategorySpec>;
  providerSideRetention: ProviderSideRetentionNote[];
}

export interface SecurityAuditRecord {
  id: string;
  timestamp: string;
  action: string;
  actorHash?: string;
  deviceId?: string;
  status: 'success' | 'rejected' | 'blocked';
  details?: Record<string, string | number | boolean>;
  expiresAt: string;
}

/**
 * Resolves the canonical backend data directory.
 * Prefers explicit persistent-volume env vars (`KERYKIO_DATA_DIR`, `DATA_DIR`, `RENDER_DISK_PATH`)
 * and defaults to `<cwd>/backend_data` so isolated tests and local hosts stay cleanly scoped.
 */
export function resolveKerykioDataDir(
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd()
): string {
  const configured =
    String(env.KERYKIO_DATA_DIR || '').trim() ||
    String(env.DATA_DIR || '').trim() ||
    String(env.RENDER_DISK_PATH || '').trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(cwd, 'backend_data');
}

/**
 * Safely probes directory writeability and classifies persistence durability
 * without leaking sensitive host directory paths to unauthenticated callers.
 */
export function inspectPersistenceEnvironment(
  dataDir: string,
  env: Record<string, string | undefined> = process.env
): PersistenceEnvironmentStatus {
  const volumeConfigured = Boolean(
    String(env.KERYKIO_DATA_DIR || '').trim() ||
      String(env.DATA_DIR || '').trim() ||
      String(env.RENDER_DISK_PATH || '').trim()
  );
  const isHostedCloudRuntime = Boolean(
    String(env.RENDER || '').trim() ||
      String(env.FLY_APP_NAME || '').trim() ||
      String(env.RAILWAY_ENVIRONMENT || '').trim() ||
      String(env.K_SERVICE || '').trim()
  );

  let writable = false;
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const probeFile = path.resolve(
      dataDir,
      `.probe_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.tmp`
    );
    fs.writeFileSync(probeFile, 'ok', 'utf-8');
    fs.unlinkSync(probeFile);
    writable = true;
  } catch {
    writable = false;
  }

  let storageMode: PersistenceStorageMode = 'local_host_filesystem';
  const notes: string[] = [];

  if (volumeConfigured) {
    storageMode = 'configured_persistent_volume';
    notes.push('Skonfigurowano jawny wolumen danych (KERYKIO_DATA_DIR / DATA_DIR / RENDER_DISK_PATH).');
  } else if (isHostedCloudRuntime) {
    storageMode = 'ephemeral_cloud_warning';
    notes.push(
      'Wykryto środowisko chmurowe bez podpiętego dysku trwałego. Podłącz Persistent Disk i ustaw KERYKIO_DATA_DIR, aby dane nie znikały po restarcie kontenera.'
    );
  } else {
    notes.push('Dane zapisywane atomowo na lokalnym systemie plików serwera (dev/preview).');
  }

  return {
    storageMode,
    writable,
    supportsAtomicWrites: true,
    backupSupported: true,
    volumeConfigured,
    manualCloudConfigurationRequired: storageMode === 'ephemeral_cloud_warning',
    notes
  };
}

export const DATA_RETENTION_POLICY: CompleteDataRetentionPolicy = {
  policyVersion: 1,
  updatedAt: '2026-11-19',
  categories: {
    userProfile: {
      id: 'userProfile',
      label: 'Profil użytkownika',
      whatIsStored: ['preferredName', 'ageGroup', 'educationLevel', 'schoolField', 'subjects', 'interests', 'uniqueStudentId', 'avatarUrl'],
      whereStored: 'Katalog konta użytkownika na backendzie (user_data.json + opcjonalny plik avatara)',
      whyStored: 'Dostosowanie poziomu nauczania, wieku oraz tożsamości ucznia pomiędzy sesjami i urządzeniami.',
      retentionRule: 'retained_until_user_deletion',
      automaticExpirationMs: null,
      automaticExpirationLabel: 'Przechowywane do momentu usunięcia przez użytkownika (lub usunięcia konta)',
      howUserCanDelete: [
        'Ustawienia → Czyszczenie danych edukacyjnych (POST /api/user/data/clear)',
        'Ustawienia → Trwałe usunięcie konta (DELETE /api/auth/account)'
      ]
    },
    personalizationSettings: {
      id: 'personalizationSettings',
      label: 'Ustawienia personalizacji',
      whatIsStored: [
        'responseLength',
        'detailLevel',
        'examplesCount',
        'learningPace',
        'explanationMethod',
        'learningPreferences (z wyłączeniem ustawień lokalnych urządzenia takich jak motyw/dźwięki/dostępność)'
      ],
      whereStored: 'Konto na backendzie (user_data.json → learningPreferences); ustawienia lokalne wyglądu i dźwięku wyłącznie lokalnie w przeglądarce',
      whyStored: 'Spójne dopasowanie stylu wyjaśnień AI na telefonie i komputerze bez nadpisywania lokalnego motywu urządzenia.',
      retentionRule: 'retained_until_user_deletion',
      automaticExpirationMs: null,
      automaticExpirationLabel: 'Przechowywane do momentu zmiany lub usunięcia przez użytkownika',
      howUserCanDelete: [
        'Reset preferencji w Ustawieniach',
        'POST /api/user/data/clear lub DELETE /api/auth/account'
      ]
    },
    educationalPerformance: {
      id: 'educationalPerformance',
      label: 'Postępy i wyniki edukacyjne',
      whatIsStored: [
        'quizzes',
        'flashcards',
        'mistakes',
        'goals',
        'learningPlans',
        'subjectProficiency',
        'languageProficiency (CEFR)',
        'rolling bufor ostatnich 200 learningEvents oraz 2000 processedEventIds do idempotentności'
      ],
      whereStored: 'Konto na backendzie (user_data.json)',
      whyStored: 'Adaptacyjny dobór trudności, śledzenie opanowania tematów i synchronizacja postępów między urządzeniami.',
      retentionRule: 'retained_until_user_deletion',
      automaticExpirationMs: null,
      automaticExpirationLabel: 'Przechowywane do usunięcia przez użytkownika; bufor surowych zdarzeń ograniczony krocząco (200 / 2000 wpisów)',
      howUserCanDelete: [
        'Ustawienia → Wyczyść dane chmurowe (POST /api/user/data/clear)',
        'DELETE /api/auth/account'
      ]
    },
    conversationTranscripts: {
      id: 'conversationTranscripts',
      label: 'Transkrypcje i metadane konwersacji',
      whatIsStored: [
        'historia wiadomości tekstowych (Czat, Tutor Maya, Ćwiczenia Językowe)',
        'metadane sesji (wykryty przedmiot/temat, tryb agenta)',
        'kroczące podsumowania rozmów (rollingSummary)',
        'Nagrania surowego audio mikrofonu NIE są zapisywane'
      ],
      whereStored: 'Konto na backendzie (user_data.json → conversations)',
      whyStored: 'Zachowanie ciągłości nauki po odświeżeniu, na innym urządzeniu oraz utrzymanie kontekstu rozmów z Tutorem.',
      retentionRule: 'retained_until_user_deletion',
      automaticExpirationMs: null,
      automaticExpirationLabel: 'Transkrypcje przechowywane do usunięcia przez użytkownika; surowe audio mikrofonu: 0 ms (niezapisywane)',
      howUserCanDelete: [
        'Usunięcie konkretnej konwersacji lub sesji',
        'POST /api/user/data/clear lub DELETE /api/auth/account'
      ]
    },
    aiMemories: {
      id: 'aiMemories',
      label: 'Pamięć długoterminowa AI',
      whatIsStored: ['memories', 'pendingMemoryCandidates', 'memorySettings', 'tombstones usuniętych wpisów'],
      whereStored: 'Konto na backendzie (memory.json + user_data.json)',
      whyStored: 'Zapamiętywanie trwałych celów, trudności i stylu nauki z pominięciem wrażliwych danych (PII).',
      retentionRule: 'retained_until_user_deletion',
      automaticExpirationMs: null,
      automaticExpirationLabel: 'Przechowywane do momentu edycji, usunięcia wpisu lub wyczyszczenia pamięci przez użytkownika',
      howUserCanDelete: [
        'Ustawienia → Pamięć → usuń pojedynczy wpis (DELETE /api/memory/:id) lub Wyczyść wszystko (POST /api/memory/clear)',
        'DELETE /api/auth/account'
      ]
    },
    sessionMetadata: {
      id: 'sessionMetadata',
      label: 'Metadane sesji i autoryzowanych urządzeń',
      whatIsStored: ['zahaszowane tokeny sesji (SHA-256)', 'deviceId', 'nazwa i typ urządzenia', 'lastSeenAt', 'expiresAt'],
      whereStored: 'Rejestr sesji backendu (auth/sessions.json)',
      whyStored: 'Bezpieczne uwierzytelnianie wielu urządzeń oraz natychmiastowe zdalne wylogowanie wybranego urządzenia.',
      retentionRule: 'automatic_expiration',
      automaticExpirationMs: SESSION_TTL_MS,
      automaticExpirationLabel: `Automatyczne wygaśnięcie po ${Math.round(SESSION_TTL_MS / (24 * 60 * 60 * 1000))} dniach aktywnej sesji; ślad unieważnienia wygasa po ${Math.round(REVOKED_SESSION_TOMBSTONE_MS / (60 * 60 * 1000))} godzinach`,
      howUserCanDelete: [
        'Wylogowanie (POST /api/auth/logout)',
        'Ustawienia → Urządzenia → odłącz urządzenie lub wyloguj pozostałe urządzenia',
        'DELETE /api/auth/account'
      ]
    },
    temporaryProcessingData: {
      id: 'temporaryProcessingData',
      label: 'Tymczasowe dane przetwarzania',
      whatIsStored: [
        'sesje parowania QR (wyłącznie hashe SHA-256)',
        'bufor mikrofonu w locie i tymczasowe dane Trybu bez personalizacji',
        'dziennik zmian SSE w pamięci RAM i liczniki rate-limit'
      ],
      whereStored: 'auth/pairing_sessions.json (parowanie QR) oraz pamięć ulotna RAM serwera',
      whyStored: 'Jednorazowe parowanie urządzeń QR, strumieniowanie odpowiedzi AI oraz ochrona przed nadużyciami.',
      retentionRule: 'automatic_short_expiration',
      automaticExpirationMs: PAIRING_TOMBSTONE_TTL_MS,
      automaticExpirationLabel: `Parowanie QR: ${Math.round(PAIRING_TTL_MS / 60_000)} min TTL (${Math.round(PAIRING_TOMBSTONE_TTL_MS / 60_000)} min ślad anty-replay); bufory audio i tryb bez personalizacji: 0 ms trwałego zapisu (RAM)`,
      howUserCanDelete: [
        'Wygasa automatycznie po kilku minutach lub po zakończeniu żądania/restartu serwera',
        'Anulowanie parowania QR lub wyłączenie trybu tymczasowego'
      ]
    },
    securityAndAuditLogs: {
      id: 'securityAndAuditLogs',
      label: 'Logi bezpieczeństwa i audytu',
      whatIsStored: ['znacznik czasu', 'typ zdarzenia bezpieczeństwa (np. backup, eksport, usunięcie konta)', 'anonimowy skrót konta SHA-256', 'deviceId'],
      whereStored: 'Rejestr audytu na backendzie (auth/security_audit.json) bez haseł, tokenów ani treści edukacyjnych',
      whyStored: 'Rozliczalność operacji krytycznych (kopia zapasowa, odzyskiwanie, usunięcie konta) oraz wykrywanie incydentów.',
      retentionRule: 'automatic_expiration',
      automaticExpirationMs: SECURITY_AUDIT_RETENTION_MS,
      automaticExpirationLabel: `Automatyczne usunięcie po ${SECURITY_AUDIT_RETENTION_DAYS} dniach (maks. ${MAX_SECURITY_AUDIT_RECORDS} zanonimizowanych wpisów)`,
      howUserCanDelete: [
        'Automatyczne wygaszanie po 90 dniach; wpisy używają nieodwracalnego skrótu ID konta (PII zminimalizowane)'
      ]
    }
  },
  providerSideRetention: [
    {
      provider: 'OpenAI API',
      purpose: 'Generowanie odpowiedzi tekstowych, planów nauki, quizów i diagnostyki technicznej',
      retentionDistinction:
        'Retencja po stronie dostawcy API OpenAI jest odrębna od bazy Kerykio Learn: Kerykio wysyła zminimalizowany kontekst bez sekretów i haseł, a dostawca API może tymczasowo utrzymywać logi nadużyć zgodnie z własną polityką API.'
    },
    {
      provider: 'Google Gemini API',
      purpose: 'Alternatywny / uzupełniający model generatywny w trybach AI i analizie materiałów',
      retentionDistinction:
        'Przetwarzanie po stronie API Google jest niezależne od retencji konta w Kerykio Learn i podlega warunkom komercyjnego API Google.'
    },
    {
      provider: 'ElevenLabs Conversational AI & TTS',
      purpose: 'Synteza głosu oraz rozmowy głosowe w czasie rzeczywistym (Standard Maya i Language Practice)',
      retentionDistinction:
        'Kerykio przekazuje zwięzłe zmienne sesji zamiast surowej bazy faktów i NIE archiwizuje nagrań audio na własnym backendzie. Ewentualne logi sesji w panelu ElevenLabs podlegają osobnej polityce retencji konta ElevenLabs.'
    }
  ]
};

export const DATA_GOVERNANCE_POLICY = {
  governanceVersion: 1,
  updatedAt: '2026-11-19',
  youngerUsersSafeguards: {
    ageAdaptivePedagogy: true,
    supportedAgeGroups: ['child', 'teen', 'adult'],
    noBehavioralAdvertising: true,
    noThirdPartyAnalyticsTracking: true,
    sensitivePiiBlockedAtIngress: [
      'national_id_pesel',
      'payment_card_numbers',
      'iban_bank_accounts',
      'passwords_and_recovery_keys',
      'api_keys_and_bearer_tokens',
      'phone_numbers',
      'street_addresses',
      'email_addresses_in_memories_and_profiles',
      'medical_conditions',
      'sensitive_personal_traits'
    ]
  },
  identityAndAuthorization: {
    serverSideSessionAuthority: true,
    frontendUserIdTrustedAsProof: false,
    crossUserSpoofingBlockedWith403: true,
    canonicalDirectoryIsolationPerAccount: true,
    sessionTokenStorageOnDisk: 'sha256_hashed_only'
  },
  contextMinimizationForExternalAi: {
    stripUniqueStudentIdFromPrompts: true,
    filterSensitiveMemoriesBeforeAiCall: true,
    filterUnrelatedSubjectDomainMemories: true,
    excludeSchoolAndEducationalContextFromTechSupport: true,
    boundedSlidingConversationWindow: true
  },
  credentialsSecurity: {
    apiKeysStoredOnlyOnBackend: true,
    neverExposedToFrontend: ['OPENAI_API_KEY', 'GEMINI_API_KEY', 'ELEVENLABS_API_KEY', 'JWT_SECRET'],
    passwordStorage: 'scrypt_or_pbkdf2_salted_hash',
    recoveryKeyStorage: 'salted_sha256_hash'
  },
  userRights: {
    access: [
      { endpoint: 'GET /api/user/data', description: 'Pełny odczyt kanonicznych danych konta' },
      { endpoint: 'GET /api/memory', description: 'Odczyt i wyszukiwanie pamięci długoterminowej AI oraz oczekujących propozycji' },
      { endpoint: 'GET /api/account/backup', description: 'Eksport pełnej kopii zapasowej konta z sumą kontrolną SHA-256' },
      { endpoint: 'GET /api/privacy/retention-policy', description: 'Odczyt polityki retencji wszystkich 8 kategorii danych' },
      { endpoint: 'GET /api/privacy/data-governance', description: 'Odczyt zasad zarządzania danymi i inwentarza konta' }
    ],
    correction: [
      { endpoint: 'POST /api/profile', description: 'Aktualizacja profilu edukacyjnego ucznia' },
      { endpoint: 'POST /api/preferences', description: 'Aktualizacja preferencji długości i stylu wyjaśnień AI' },
      { endpoint: 'PUT /api/memory/:id', description: 'Edycja treści lub kategorii pojedynczego wpisu pamięci AI' },
      { endpoint: 'POST /api/conversations/rename', description: 'Zmiana tytułu zapisanej rozmowy' }
    ],
    deletion: [
      { endpoint: 'DELETE /api/memory/:id', description: 'Trwałe usunięcie pojedynczego wpisu pamięci AI (z tombstone)' },
      { endpoint: 'POST /api/memory/clear', description: 'Wyczyszczenie całej pamięci długoterminowej AI oraz propozycji' },
      { endpoint: 'DELETE /api/conversations/:id', description: 'Trwałe usunięcie wybranej rozmowy z historii konta (z tombstone)' },
      { endpoint: 'POST /api/user/data/clear', description: 'Wyczyszczenie wszystkich danych edukacyjnych i pamięci chmurowej konta' },
      { endpoint: 'DELETE /api/auth/account', description: 'Bezpowrotne usunięcie całego konta, katalogu danych, sesji urządzeń, parowań QR i rekordów wsparcia' }
    ]
  },
  externalProviders: DATA_RETENTION_POLICY.providerSideRetention
} as const;

function anonymizeActorId(userId?: string | null): string | undefined {
  const clean = typeof userId === 'string' ? userId.trim() : '';
  if (!clean) return undefined;
  const hash = crypto.createHash('sha256').update(clean).digest('hex').slice(0, 16);
  return `acct_${hash}`;
}

/**
 * Persists anonymized security/governance events with strict 90-day retention.
 */
export class SecurityAuditStore {
  private readonly auditPath: string;
  private readonly retentionMs: number;

  constructor(options: { authDir: string; retentionMs?: number }) {
    this.auditPath = path.resolve(options.authDir, 'security_audit.json');
    this.retentionMs =
      typeof options.retentionMs === 'number' && options.retentionMs > 0
        ? options.retentionMs
        : SECURITY_AUDIT_RETENTION_MS;
  }

  public getAuditFilePath(): string {
    return this.auditPath;
  }

  private readAll(): SecurityAuditRecord[] {
    try {
      if (fs.existsSync(this.auditPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.auditPath, 'utf-8'));
        return Array.isArray(parsed) ? parsed : [];
      }
    } catch {}
    return [];
  }

  private writeAll(records: SecurityAuditRecord[]): void {
    atomicWriteJsonSync(this.auditPath, records);
  }

  public recordEvent(params: {
    action: string;
    actorUserId?: string | null;
    deviceId?: string | null;
    status: SecurityAuditRecord['status'];
    details?: Record<string, string | number | boolean>;
    nowMs?: number;
  }): SecurityAuditRecord {
    const nowMs = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + this.retentionMs).toISOString();

    const record: SecurityAuditRecord = {
      id: `aud_${nowMs.toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      timestamp: nowIso,
      action: String(params.action || 'unknown').slice(0, 80),
      ...(params.actorUserId ? { actorHash: anonymizeActorId(params.actorUserId) } : {}),
      ...(params.deviceId ? { deviceId: String(params.deviceId).slice(0, 64) } : {}),
      status: params.status,
      ...(params.details ? { details: params.details } : {}),
      expiresAt: expiresIso
    };

    const existing = this.readAll().filter((entry) => {
      const exp = Date.parse(entry?.expiresAt || '');
      return !Number.isFinite(exp) || exp > nowMs;
    });
    existing.push(record);
    this.writeAll(existing.slice(-MAX_SECURITY_AUDIT_RECORDS));
    return record;
  }

  public pruneExpired(nowMs: number = Date.now()): { removedCount: number; remainingCount: number } {
    const existing = this.readAll();
    const kept = existing.filter((entry) => {
      const exp = Date.parse(entry?.expiresAt || '');
      return !Number.isFinite(exp) || exp > nowMs;
    });
    const removedCount = existing.length - kept.length;
    if (removedCount > 0) {
      this.writeAll(kept);
    }
    return { removedCount, remainingCount: kept.length };
  }

  public listRecent(limit: number = 50): SecurityAuditRecord[] {
    const items = this.readAll();
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit || 50)));
    return items.slice(-safeLimit).reverse();
  }
}

export function runRetentionSweep(params: {
  identityStore?: AccountIdentityStore;
  pairingStore?: DevicePairingStore;
  auditStore?: SecurityAuditStore;
  nowMs?: number;
}): {
  expiredSessionsRemoved: number;
  revokedTombstonesRemoved: number;
  pairingSwept: boolean;
  pairingRemaining: number;
  expiredAuditLogsRemoved: number;
} {
  const nowMs = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
  const sessionSweep = params.identityStore
    ? params.identityStore.sweepExpiredSessions(nowMs)
    : { removedExpired: 0, removedRevokedTombstones: 0 };
  const pairingSweep = params.pairingStore
    ? params.pairingStore.sweepExpiredNow(nowMs)
    : { swept: false, remainingCount: 0 };
  const auditSweep = params.auditStore
    ? params.auditStore.pruneExpired(nowMs)
    : { removedCount: 0, remainingCount: 0 };

  return {
    expiredSessionsRemoved: sessionSweep.removedExpired,
    revokedTombstonesRemoved: sessionSweep.removedRevokedTombstones,
    pairingSwept: pairingSweep.swept,
    pairingRemaining: pairingSweep.remainingCount,
    expiredAuditLogsRemoved: auditSweep.removedCount
  };
}
