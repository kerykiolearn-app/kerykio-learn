import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { atomicWriteJsonSync } from './atomicFileWrite.ts';
import type { AccountIdentityStore } from './accountIdentityStore.ts';
import {
  applyDeletionsToTombstones,
  deduplicateAndMergeMessages,
  mergeCollectionById,
  mergeConversations,
  resolveDeletedIdsForCollection,
  toEpochMs,
  type AccountTombstoneEntry
} from '../utils/accountSyncMerge.ts';
import { isValidStudentUserId } from '../utils/userIdentity.ts';
import type { MemoryCandidate, UserMemoryCategory, UserMemoryItem } from '../types/index.ts';
import {
  checkMemoryProfileContradiction,
  detectMemoryCandidates,
  detectSensitiveMemoryContent,
  getMemoryDisplayContent,
  normalizeMemoryTextForMatch,
  reconcileMemoryUpsert
} from '../utils/longTermMemoryEngine.ts';

export const ACCOUNT_SCHEMA_VERSION = 4;

export const TRACKED_ACCOUNT_COLLECTIONS = [
  'profile',
  'conversations',
  'flashcardCategories',
  'flashcards',
  'quizzes',
  'history',
  'activity',
  'statisticsEvents',
  'learningPlans',
  'statistics',
  'goals',
  'progress',
  'mistakes',
  'memories',
  'memorySettings',
  'learningPreferences',
  'customSubjects',
  'difficulty',
  'tutorSession',
  'helpHistory',
  'supportRecords',
  'notifications',
  'memory'
] as const;

export type AccountCollectionName = (typeof TRACKED_ACCOUNT_COLLECTIONS)[number];

export interface AccountMemoryState {
  enabled: boolean;
  autoSaveEnabled?: boolean;
  memories: any[];
  revision?: number;
  updatedAt?: string;
}

export interface CanonicalAccountRecord {
  schemaVersion: number;
  accountId: string;
  userId: string;
  uniqueStudentId?: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  lastSyncedAt: string | null;
  lastModifiedByDeviceId?: string;
  collectionRevisions: Record<string, number>;
  profile: Record<string, any> | null;
  conversations: any[];
  flashcardCategories: any[];
  flashcards: any[];
  quizzes: any[];
  history: any[];
  activity: any[];
  statisticsEvents: any[];
  learningPlans: any[];
  statistics: Record<string, any> | null;
  goals: any[];
  progress: Record<string, any> | null;
  mistakes: any[];
  memories: any[];
  memorySettings: { enabled: boolean; autoSaveEnabled: boolean };
  pendingMemoryCandidates?: MemoryCandidate[];
  learningPreferences: Record<string, any> | null;
  customSubjects: string[];
  difficulty: Record<string, any>;
  subjectProficiency?: Record<string, any>;
  languageProficiency?: Record<string, any>;
  learningEvents?: any[];
  processedEventIds?: string[];
  tutorSession: Record<string, any> | null;
  helpHistory: any[];
  supportRecords: any[];
  notifications: any[];
  tombstones?: Record<string, AccountTombstoneEntry[]>;
  appliedMutations?: AppliedAccountMutation[];
  serverVerifiedStats?: {
    verifiedEventsCount: number;
    totalVerifiedSeconds: number;
    plansCount: number;
    verifiedAt: string;
  };
  [key: string]: any;
}

export interface AppliedAccountMutation {
  mutationId: string;
  revision: number;
  updatedAt: string;
  deviceId?: string;
  touchedCollections: string[];
}

export interface AccountMutationMeta {
  deviceId?: string;
  touchedCollections?: AccountCollectionName[];
  nowIso?: string;
  mutationId?: string;
}

export type AccountCommitListener = (event: {
  accountId: string;
  revision: number;
  updatedAt: string;
  deviceId?: string;
  touchedCollections: string[];
}) => void;

/**
 * Centralized per-account backend storage manager.
 *
 * Guarantees:
 * 1. Every user alias (`usr_*` or `KL-UID-*`) maps to ONE canonical directory (`users/{canonicalUserId}`).
 * 2. Every mutation executes atomically via temp-file + rename and increments monotonic `revision`.
 * 3. Server-owned identity fields (`accountId`, `userId`, `uniqueStudentId`, `createdAt`) cannot be spoofed.
 * 4. Async operations on the same account can serialize via `runExclusive`.
 */
export const CONVERSATION_PERSISTENCE_POLICY = {
  transcripts: {
    storedOnBackend: true,
    storageLocation: 'canonicalAccountStore (backend_data/<accountId>/user_data.json)',
    survivesRefresh: true,
    survivesLogoutLogin: true,
    survivesDeviceChange: true,
    retentionPolicy: 'retained_until_user_delete_or_account_clear',
    excludedInTransientMode: true
  },
  metadata: {
    storedOnBackend: true,
    fields: [
      'id',
      'title',
      'type',
      'createdAt',
      'updatedAt',
      'detectedSubject',
      'detectedTopic',
      'metadata.agentMode',
      'metadata.tutorIdentity',
      'metadata.conversationEngine',
      'metadata.elevenlabsConversationId',
      'metadata.interrupted'
    ],
    retentionPolicy: 'retained_with_parent_conversation'
  },
  summaries: {
    storedOnBackend: true,
    field: 'metadata.rollingSummary',
    retentionPolicy: 'retained_with_parent_conversation_and_updated_idempotently'
  },
  audioRecordings: {
    storedOnBackend: false,
    storedInClientHistory: false,
    retentionPolicy: 'none_ephemeral_only',
    note: 'Live microphone audio is streamed/transcribed in memory only; Kerykio Learn stores transcripts, metadata, and summaries, never raw audio recordings.'
  }
} as const;

export interface ConversationExchangeTurnMessage {
  id?: string;
  text: string;
  timestamp?: string;
  attachments?: Array<{ name?: string; type?: string; mimeType?: string }>;
  interrupted?: boolean;
  cancelledByUser?: boolean;
  isWebResearchEnabled?: boolean;
  attachedUrl?: string;
}

export interface UpsertConversationExchangeInput {
  conversationId: string;
  type: 'chat' | 'tutor';
  title?: string;
  createdAt?: string;
  updatedAt?: string;
  detectedSubject?: string;
  detectedTopic?: string;
  agentMode?: string;
  tutorIdentity?: string;
  conversationEngine?: string;
  elevenlabsConversationId?: string;
  userMessage?: ConversationExchangeTurnMessage;
  assistantMessage?: ConversationExchangeTurnMessage;
  interrupted?: boolean;
  isCompleted?: boolean;
}

function isGenericConversationTitle(title: unknown): boolean {
  const clean = String(title || '').trim().toLowerCase();
  if (!clean) return true;
  return (
    clean === 'nowa rozmowa' ||
    clean === 'nowy czat' ||
    clean === 'rozmowa z tutorem maya' ||
    clean.startsWith('rozmowa z tutorem') ||
    clean.startsWith('maya language practice tutor')
  );
}

export class CanonicalAccountStore {
  private readonly identityStore: AccountIdentityStore;
  private readonly locks = new Map<string, Promise<void>>();
  private onAccountCommit?: AccountCommitListener;

  constructor(options: { identityStore: AccountIdentityStore; onAccountCommit?: AccountCommitListener }) {
    this.identityStore = options.identityStore;
    this.onAccountCommit = options.onAccountCommit;
  }

  public setCommitListener(listener?: AccountCommitListener): void {
    this.onAccountCommit = listener;
  }

  private ensureDir(dir: string): void {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  private readJson<T>(filePath: string, fallback: T): T {
    try {
      if (fs.existsSync(filePath)) {
        return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
      }
    } catch {}
    return fallback;
  }

  private writeJsonAtomic(filePath: string, data: unknown): void {
    atomicWriteJsonSync(filePath, data);
  }

  /**
   * Serializes concurrent async handlers targeting the same canonical account ID.
   */
  public async runExclusive<T>(userIdOrAlias: string, task: () => Promise<T> | T): Promise<T> {
    const canonicalId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const previous = this.locks.get(canonicalId) || Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => current, () => current);
    this.locks.set(canonicalId, tail);

    await previous.catch(() => {});
    try {
      return await task();
    } finally {
      release();
      if (this.locks.get(canonicalId) === tail) {
        this.locks.delete(canonicalId);
      }
    }
  }

  public resolveCanonicalUserId(identifier?: string | null): string | null {
    return this.identityStore.resolveCanonicalUserId(identifier);
  }

  public resolveCanonicalUserIdOrThrow(identifier?: string | null): string {
    const canonicalId = this.resolveCanonicalUserId(identifier);
    if (!canonicalId) {
      throw new Error('Nieprawidłowy kanoniczny identyfikator konta.');
    }
    return canonicalId;
  }

  public resolveSafeUserDir(identifier?: string | null): string | null {
    const canonicalId = this.resolveCanonicalUserId(identifier);
    if (!canonicalId) return null;
    return this.identityStore.resolveSafeUserDir(canonicalId);
  }

  public getUserDataPath(userIdOrAlias: string): string {
    const safeDir = this.resolveSafeUserDir(userIdOrAlias);
    if (!safeDir) {
      throw new Error('Nieprawidłowy kanoniczny identyfikator konta.');
    }
    return path.resolve(safeDir, 'user_data.json');
  }

  public getUserMemoryPath(userIdOrAlias: string): string {
    const safeDir = this.resolveSafeUserDir(userIdOrAlias);
    if (!safeDir) {
      throw new Error('Nieprawidłowy kanoniczny identyfikator konta.');
    }
    return path.resolve(safeDir, 'memory.json');
  }

  private normalizeEnvelope(
    canonicalUserId: string,
    raw: Record<string, any> | null | undefined,
    existingRevision?: number
  ): CanonicalAccountRecord {
    const safeRaw = raw && typeof raw === 'object' ? { ...raw } : {};
    const owner = this.identityStore.findUserByAnyIdentifier(canonicalUserId);
    const serverStudentUid =
      owner?.uniqueStudentId ||
      (isValidStudentUserId(canonicalUserId) ? canonicalUserId : safeRaw.profile?.uniqueStudentId);

    const createdAt =
      typeof safeRaw.createdAt === 'string' && safeRaw.createdAt
        ? safeRaw.createdAt
        : owner?.createdAt || new Date().toISOString();

    const updatedAt =
      typeof safeRaw.updatedAt === 'string' && safeRaw.updatedAt
        ? safeRaw.updatedAt
        : safeRaw.lastSyncedAt || createdAt;

    const baseRev =
      typeof existingRevision === 'number' && existingRevision > 0
        ? existingRevision
        : typeof safeRaw.revision === 'number' && Number.isFinite(safeRaw.revision) && safeRaw.revision > 0
        ? Math.floor(safeRaw.revision)
        : 1;

    const existingColRevs =
      safeRaw.collectionRevisions && typeof safeRaw.collectionRevisions === 'object'
        ? { ...safeRaw.collectionRevisions }
        : {};

    let profile = safeRaw.profile && typeof safeRaw.profile === 'object' ? { ...safeRaw.profile } : null;
    if (profile && serverStudentUid) {
      profile.uniqueStudentId = serverStudentUid;
    }

    return {
      ...safeRaw,
      schemaVersion: ACCOUNT_SCHEMA_VERSION,
      accountId: canonicalUserId,
      userId: canonicalUserId,
      uniqueStudentId: serverStudentUid,
      revision: baseRev,
      createdAt,
      updatedAt,
      lastSyncedAt: typeof safeRaw.lastSyncedAt === 'string' ? safeRaw.lastSyncedAt : null,
      collectionRevisions: existingColRevs,
      profile,
      conversations: Array.isArray(safeRaw.conversations) ? safeRaw.conversations : [],
      flashcardCategories: Array.isArray(safeRaw.flashcardCategories) ? safeRaw.flashcardCategories : [],
      flashcards: Array.isArray(safeRaw.flashcards) ? safeRaw.flashcards : [],
      quizzes: Array.isArray(safeRaw.quizzes) ? safeRaw.quizzes : [],
      history: Array.isArray(safeRaw.history) ? safeRaw.history : [],
      activity: Array.isArray(safeRaw.activity) ? safeRaw.activity : [],
      statisticsEvents: Array.isArray(safeRaw.statisticsEvents) ? safeRaw.statisticsEvents : [],
      learningPlans: Array.isArray(safeRaw.learningPlans) ? safeRaw.learningPlans : [],
      statistics: safeRaw.statistics && typeof safeRaw.statistics === 'object' ? safeRaw.statistics : null,
      goals: Array.isArray(safeRaw.goals) ? safeRaw.goals : [],
      progress: safeRaw.progress && typeof safeRaw.progress === 'object' ? safeRaw.progress : null,
      mistakes: Array.isArray(safeRaw.mistakes) ? safeRaw.mistakes : [],
      memories: Array.isArray(safeRaw.memories) ? safeRaw.memories : [],
      memorySettings:
        safeRaw.memorySettings && typeof safeRaw.memorySettings === 'object'
          ? {
              enabled: safeRaw.memorySettings.enabled !== false,
              autoSaveEnabled: safeRaw.memorySettings.autoSaveEnabled !== false
            }
          : { enabled: true, autoSaveEnabled: true },
      pendingMemoryCandidates: Array.isArray(safeRaw.pendingMemoryCandidates)
        ? safeRaw.pendingMemoryCandidates.slice(0, 20)
        : [],
      learningPreferences:
        safeRaw.learningPreferences && typeof safeRaw.learningPreferences === 'object'
          ? safeRaw.learningPreferences
          : null,
      customSubjects: Array.isArray(safeRaw.customSubjects)
        ? safeRaw.customSubjects.filter((s: any) => typeof s === 'string' && s.trim().length > 0)
        : [],
      difficulty:
        safeRaw.difficulty && typeof safeRaw.difficulty === 'object' && !Array.isArray(safeRaw.difficulty)
          ? safeRaw.difficulty
          : {},
      ...(safeRaw.subjectProficiency &&
      typeof safeRaw.subjectProficiency === 'object' &&
      !Array.isArray(safeRaw.subjectProficiency)
        ? { subjectProficiency: safeRaw.subjectProficiency }
        : {}),
      ...(safeRaw.languageProficiency &&
      typeof safeRaw.languageProficiency === 'object' &&
      !Array.isArray(safeRaw.languageProficiency)
        ? { languageProficiency: safeRaw.languageProficiency }
        : {}),
      ...(Array.isArray(safeRaw.learningEvents)
        ? { learningEvents: safeRaw.learningEvents.slice(-200) }
        : {}),
      processedEventIds: Array.isArray(safeRaw.processedEventIds)
        ? Array.from(
            new Set(
              safeRaw.processedEventIds
                .map((id: any) => (typeof id === 'string' ? id.trim() : ''))
                .filter(Boolean)
            )
          ).slice(-2000)
        : [],
      tutorSession:
        safeRaw.tutorSession && typeof safeRaw.tutorSession === 'object' ? safeRaw.tutorSession : null,
      helpHistory: Array.isArray(safeRaw.helpHistory) ? safeRaw.helpHistory : [],
      supportRecords: Array.isArray(safeRaw.supportRecords) ? safeRaw.supportRecords : [],
      notifications: Array.isArray(safeRaw.notifications) ? safeRaw.notifications : [],
      tombstones:
        safeRaw.tombstones && typeof safeRaw.tombstones === 'object' && !Array.isArray(safeRaw.tombstones)
          ? safeRaw.tombstones
          : {},
      appliedMutations: Array.isArray(safeRaw.appliedMutations) ? safeRaw.appliedMutations.slice(-100) : []
    };
  }

  public findCommittedMutation(
    userIdOrAlias: string,
    mutationId?: string | null
  ): AppliedAccountMutation | null {
    const cleanId = typeof mutationId === 'string' ? mutationId.trim() : '';
    if (!cleanId) return null;
    const current = this.loadAccountData(userIdOrAlias);
    const list = Array.isArray(current.appliedMutations) ? current.appliedMutations : [];
    return list.find((m) => m && m.mutationId === cleanId) || null;
  }

  public loadAccountData(userIdOrAlias: string): CanonicalAccountRecord {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const dataPath = this.getUserDataPath(canonicalUserId);
    const raw = this.readJson<Record<string, any>>(dataPath, {});
    return this.normalizeEnvelope(canonicalUserId, raw);
  }

  public saveAccountData(
    userIdOrAlias: string,
    nextData: Record<string, any>,
    meta?: AccountMutationMeta
  ): CanonicalAccountRecord {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const dataPath = this.getUserDataPath(canonicalUserId);
    const currentRaw = this.readJson<Record<string, any> | null>(dataPath, null);
    const nowIso = meta?.nowIso || new Date().toISOString();

    const prevRev =
      currentRaw && typeof currentRaw.revision === 'number' && Number.isFinite(currentRaw.revision)
        ? Math.floor(currentRaw.revision)
        : currentRaw
        ? 1
        : 0;
    const nextRev = prevRev + 1;

    const sanitizedPayload = { ...(nextData || {}) };
    delete sanitizedPayload.id;
    delete sanitizedPayload.accountId;
    delete sanitizedPayload.userId;
    delete sanitizedPayload.schemaVersion;
    delete sanitizedPayload.revision;
    delete sanitizedPayload.role;

    const baseCreatedAt =
      (currentRaw && typeof currentRaw.createdAt === 'string' && currentRaw.createdAt) ||
      (typeof nextData?.createdAt === 'string' && nextData.createdAt) ||
      undefined;

    const mergedCollectionRevs: Record<string, number> = {
      ...(currentRaw?.collectionRevisions && typeof currentRaw.collectionRevisions === 'object'
        ? currentRaw.collectionRevisions
        : {}),
      ...(sanitizedPayload.collectionRevisions && typeof sanitizedPayload.collectionRevisions === 'object'
        ? sanitizedPayload.collectionRevisions
        : {})
    };

    const touched = new Set<string>(meta?.touchedCollections || []);
    if (touched.size === 0) {
      for (const col of TRACKED_ACCOUNT_COLLECTIONS) {
        if (col in sanitizedPayload && col !== 'memory') {
          touched.add(col);
        }
      }
    }
    for (const col of touched) {
      mergedCollectionRevs[col] = nextRev;
    }

    const existingMutations: AppliedAccountMutation[] = Array.isArray(currentRaw?.appliedMutations)
      ? currentRaw.appliedMutations
      : Array.isArray(sanitizedPayload.appliedMutations)
      ? sanitizedPayload.appliedMutations
      : [];
    const nextMutations = [...existingMutations];
    const cleanMutationId = typeof meta?.mutationId === 'string' ? meta.mutationId.trim().slice(0, 128) : '';
    if (cleanMutationId && !nextMutations.some((m) => m?.mutationId === cleanMutationId)) {
      nextMutations.push({
        mutationId: cleanMutationId,
        revision: nextRev,
        updatedAt: nowIso,
        ...(meta?.deviceId ? { deviceId: meta.deviceId } : {}),
        touchedCollections: Array.from(touched)
      });
    }

    const mergedProcessedEventIds = Array.isArray(sanitizedPayload.processedEventIds)
      ? sanitizedPayload.processedEventIds
      : Array.isArray(currentRaw?.processedEventIds)
      ? currentRaw.processedEventIds
      : [];

    const normalized = this.normalizeEnvelope(
      canonicalUserId,
      {
        ...sanitizedPayload,
        createdAt: baseCreatedAt,
        updatedAt: nowIso,
        lastModifiedByDeviceId: meta?.deviceId || currentRaw?.lastModifiedByDeviceId,
        collectionRevisions: mergedCollectionRevs,
        appliedMutations: nextMutations.slice(-100),
        processedEventIds: mergedProcessedEventIds
      },
      nextRev
    );

    this.writeJsonAtomic(dataPath, normalized);
    if (this.onAccountCommit) {
      try {
        this.onAccountCommit({
          accountId: canonicalUserId,
          revision: normalized.revision,
          updatedAt: normalized.updatedAt,
          deviceId: meta?.deviceId,
          touchedCollections: Array.from(touched)
        });
      } catch {}
    }
    return normalized;
  }

  public mutateAccountData(
    userIdOrAlias: string,
    mutator: (current: CanonicalAccountRecord) => Record<string, any>,
    meta?: AccountMutationMeta
  ): CanonicalAccountRecord {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const current = this.loadAccountData(canonicalUserId);
    const nextState = mutator(current);
    return this.saveAccountData(canonicalUserId, nextState, meta);
  }

  public patchAccountData(
    userIdOrAlias: string,
    patch: Record<string, any>,
    meta?: AccountMutationMeta
  ): CanonicalAccountRecord {
    const safePatch = patch && typeof patch === 'object' ? { ...patch } : {};
    const touched: AccountCollectionName[] = [...(meta?.touchedCollections || [])];

    for (const col of TRACKED_ACCOUNT_COLLECTIONS) {
      if (col in safePatch && !touched.includes(col)) {
        touched.push(col);
      }
    }

    return this.mutateAccountData(
      userIdOrAlias,
      (current) => {
        const cleaned = { ...safePatch };
        delete cleaned.id;
        delete cleaned.accountId;
        delete cleaned.userId;
        delete cleaned.uniqueStudentId;
        delete cleaned.createdAt;
        delete cleaned.schemaVersion;
        delete cleaned.revision;
        delete cleaned.role;

        let nextProfile = current.profile;
        if ('profile' in cleaned) {
          if (cleaned.profile === null) {
            nextProfile = null;
          } else if (cleaned.profile && typeof cleaned.profile === 'object') {
            const mergedProfile: Record<string, any> = {
              ...(current.profile || {}),
              ...cleaned.profile
            };
            if (current.uniqueStudentId) {
              mergedProfile.uniqueStudentId = current.uniqueStudentId;
            }
            nextProfile = mergedProfile;
          }
          delete cleaned.profile;
        }

        return {
          ...current,
          ...cleaned,
          profile: nextProfile
        };
      },
      { ...meta, touchedCollections: touched }
    );
  }

  public clearEducationalData(userIdOrAlias: string, meta?: AccountMutationMeta): CanonicalAccountRecord {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const nowIso = meta?.nowIso || new Date().toISOString();
    const owner = this.identityStore.findUserByAnyIdentifier(canonicalUserId);

    // Usuń fizyczne pliki avatara użytkownika z katalogu konta (bez dodatkowej mutacji rewizji)
    const safeDir = this.resolveSafeUserDir(canonicalUserId);
    if (safeDir) {
      for (const oldFile of ['avatar.png', 'avatar.jpg', 'avatar.jpeg', 'avatar.webp']) {
        const oldPath = path.resolve(safeDir, oldFile);
        try {
          if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        } catch {}
      }
    }

    const memPath = this.getUserMemoryPath(canonicalUserId);
    const prevMem = this.readJson<AccountMemoryState>(memPath, { enabled: true, memories: [], revision: 0 });

    const extractIds = (col: string, items: unknown): string[] => {
      if (!Array.isArray(items)) return [];
      const ids: string[] = [];
      for (const item of items) {
        if (col === 'customSubjects') {
          const val = typeof item === 'string' ? item.trim().toLowerCase() : '';
          if (val) ids.push(val);
        } else if (item && typeof item === 'object') {
          const id = String((item as any).id || (item as any).diagnosticId || (item as any).assistanceId || '').trim();
          if (id) ids.push(id);
        }
      }
      return ids;
    };

    const cleared = this.mutateAccountData(
      canonicalUserId,
      (current) => {
        const nextRevEstimate = (typeof current.revision === 'number' ? current.revision : 1) + 1;
        const deletionsMap: Record<string, string[]> = {};
        const deletableCollections = [
          'conversations',
          'flashcardCategories',
          'flashcards',
          'quizzes',
          'learningPlans',
          'goals',
          'mistakes',
          'memories',
          'customSubjects',
          'helpHistory',
          'supportRecords',
          'notifications',
          'statisticsEvents',
          'activity'
        ] as const;

        for (const col of deletableCollections) {
          const ids = extractIds(col, current[col]);
          if (col === 'memories' && Array.isArray(prevMem?.memories)) {
            for (const mId of extractIds('memories', prevMem.memories)) {
              if (!ids.includes(mId)) ids.push(mId);
            }
          }
          if (ids.length > 0) {
            deletionsMap[col] = ids;
          }
        }

        const nextTombstones = applyDeletionsToTombstones(
          current.tombstones,
          Object.keys(deletionsMap).length > 0 ? deletionsMap : null,
          nextRevEstimate,
          nowIso,
          meta?.deviceId
        );

        const resolvedStudentId =
          owner?.uniqueStudentId ||
          current.uniqueStudentId ||
          (isValidStudentUserId(canonicalUserId) ? canonicalUserId : canonicalUserId);
        const preservedName =
          (typeof current.profile?.preferredName === 'string' && current.profile.preferredName.trim()) ||
          (typeof owner?.name === 'string' && owner.name.trim()) ||
          'Uczeń';

        const resetProfile = {
          id: resolvedStudentId,
          uniqueStudentId: resolvedStudentId,
          preferredName: preservedName,
          age: '',
          ageGroup: 'teen',
          educationLevel: 'auto',
          schoolType: undefined,
          schoolField: '',
          schoolGrade: '',
          programSubjects: [],
          interestedSubjects: [],
          mainSubject: '',
          additionalSubjects: [],
          customSubjects: [],
          leadingSubjects: [],
          subjects: [],
          currentLearningPriority: '',
          avatarUrl: undefined,
          phoneNumber: typeof current.profile?.phoneNumber === 'string' ? current.profile.phoneNumber : '',
          interests: [],
          customInterests: [],
          currentSkills: 'intermediate',
          goals: [],
          customGoals: [],
          learningStyle: 'mixed',
          explanationPreference: 'auto',
          responseLength: 'auto',
          responseLengthMode: 'automatic',
          responseLengthValue: 'balanced',
          examplesCount: 'auto',
          examplesCountMode: 'automatic',
          exampleCountMode: 'automatic',
          examplesCountValue: 'moderate',
          detailLevel: 'auto',
          detailLevelMode: 'automatic',
          analysisDepthMode: 'automatic',
          detailLevelValue: 'detailed',
          learningPace: 'auto',
          learningPaceMode: 'automatic',
          learningPaceValue: 'standard',
          learningPreferences: {
            responseLength: { mode: 'automatic', value: 'balanced' },
            analysisDepth: { mode: 'automatic', value: 'detailed' },
            exampleCount: { mode: 'automatic', value: 'moderate' },
            learningPace: { mode: 'automatic', value: 'standard' }
          },
          voicePresetId: current.profile?.voicePresetId || 'female-01',
          language: current.profile?.language || 'pl',
          avatarId: current.profile?.avatarId || 'avatar-1',
          onboardingCompleted: true,
          isPersonalized: true,
          isGuest: false,
          mayaConfigured: false
        };

        return {
          ...current,
          profile: resetProfile,
          conversations: [],
          flashcardCategories: [],
          flashcards: [],
          quizzes: [],
          history: [],
          activity: [],
          statisticsEvents: [],
          learningPlans: [],
          statistics: null,
          goals: [],
          progress: null,
          mistakes: [],
          memories: [],
          memorySettings: { enabled: true, autoSaveEnabled: true },
          pendingMemoryCandidates: [],
          learningPreferences: null,
          customSubjects: [],
          difficulty: {},
          subjectProficiency: undefined,
          languageProficiency: undefined,
          learningEvents: [],
          processedEventIds: [],
          tutorSession: null,
          helpHistory: [],
          supportRecords: [],
          notifications: [],
          tombstones: nextTombstones,
          educationalDataClearedAt: nowIso,
          educationalDataClearedRev: nextRevEstimate,
          serverVerifiedStats: undefined
        };
      },
      {
        ...meta,
        nowIso,
        touchedCollections: [
          'profile',
          'conversations',
          'flashcardCategories',
          'flashcards',
          'quizzes',
          'history',
          'activity',
          'statisticsEvents',
          'learningPlans',
          'statistics',
          'goals',
          'progress',
          'mistakes',
          'memories',
          'memorySettings',
          'learningPreferences',
          'customSubjects',
          'difficulty',
          'tutorSession',
          'helpHistory',
          'supportRecords',
          'notifications'
        ]
      }
    );

    this.writeJsonAtomic(memPath, {
      enabled: true,
      autoSaveEnabled: true,
      memories: [],
      revision: (typeof prevMem?.revision === 'number' ? prevMem.revision : 0) + 1,
      updatedAt: nowIso
    });

    return cleared;
  }

  public loadUserMemory(userIdOrAlias: string): AccountMemoryState {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const data = this.readJson<AccountMemoryState>(this.getUserMemoryPath(canonicalUserId), {
      enabled: true,
      memories: []
    });
    return {
      enabled: data?.enabled !== false,
      memories: Array.isArray(data?.memories) ? data.memories : [],
      revision: typeof data?.revision === 'number' ? data.revision : undefined,
      updatedAt: data?.updatedAt
    };
  }

  public loadUnifiedMemories(userIdOrAlias: string): AccountMemoryState {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const acc = this.loadAccountData(canonicalUserId);
    const mem = this.loadUserMemory(canonicalUserId);
    const deletedIds = resolveDeletedIdsForCollection(mem.memories, acc.tombstones?.memories);
    const mergedMemories = mergeCollectionById(mem.memories, acc.memories, {
      deletedIds
    });

    const memTs = toEpochMs(mem.updatedAt);
    const accTs = toEpochMs(acc.updatedAt);
    const hasAccSetting = typeof acc.memorySettings?.enabled === 'boolean';
    const enabled =
      mem.revision !== undefined && memTs >= accTs
        ? mem.enabled !== false
        : hasAccSetting
        ? acc.memorySettings.enabled !== false
        : mem.enabled !== false;

    return {
      enabled,
      autoSaveEnabled: acc.memorySettings?.autoSaveEnabled !== false,
      memories: mergedMemories,
      revision: typeof mem.revision === 'number' ? mem.revision : acc.revision,
      updatedAt: mem.updatedAt || acc.updatedAt
    };
  }

  public listPendingMemoryCandidates(userIdOrAlias: string): MemoryCandidate[] {
    const acc = this.loadAccountData(userIdOrAlias);
    return Array.isArray(acc.pendingMemoryCandidates) ? acc.pendingMemoryCandidates : [];
  }

  public addPendingMemoryCandidate(
    userIdOrAlias: string,
    candidate: MemoryCandidate,
    meta?: { deviceId?: string }
  ): { added: boolean; candidates: MemoryCandidate[] } {
    if (!candidate || !candidate.content?.trim()) {
      return { added: false, candidates: this.listPendingMemoryCandidates(userIdOrAlias) };
    }
    if (detectSensitiveMemoryContent(candidate.content).sensitive) {
      return { added: false, candidates: this.listPendingMemoryCandidates(userIdOrAlias) };
    }

    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const unified = this.loadUnifiedMemories(canonicalUserId);
    const normCand = normalizeMemoryTextForMatch(candidate.content);
    const alreadySaved = unified.memories.some(
      (m: any) => normalizeMemoryTextForMatch(getMemoryDisplayContent(m)) === normCand
    );
    if (alreadySaved) {
      return { added: false, candidates: this.listPendingMemoryCandidates(canonicalUserId) };
    }

    let added = false;
    const updated = this.mutateAccountData(
      canonicalUserId,
      (acc) => {
        const list = Array.isArray(acc.pendingMemoryCandidates) ? [...acc.pendingMemoryCandidates] : [];
        const dupIdx = list.findIndex((c) => normalizeMemoryTextForMatch(c.content) === normCand);
        if (dupIdx >= 0) {
          list[dupIdx] = { ...list[dupIdx], ...candidate, id: list[dupIdx].id };
          return { ...acc, pendingMemoryCandidates: list };
        }
        added = true;
        return {
          ...acc,
          pendingMemoryCandidates: [candidate, ...list].slice(0, 20)
        };
      },
      { deviceId: meta?.deviceId, touchedCollections: ['memorySettings'] }
    );

    return {
      added,
      candidates: updated.pendingMemoryCandidates || []
    };
  }

  public upsertMemory(
    userIdOrAlias: string,
    incoming: Partial<UserMemoryItem> & { content?: string; fact?: string },
    meta?: { deviceId?: string; allowProfileOverride?: boolean }
  ): {
    saved: boolean;
    action: 'created' | 'updated' | 'unchanged' | 'rejected' | 'pending_confirmation';
    item?: UserMemoryItem;
    candidate?: MemoryCandidate;
    rejectedReason?: string;
    memories: UserMemoryItem[];
    revision: number;
  } {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const rawContent = String(incoming?.content || incoming?.fact || '').trim();
    const unified = this.loadUnifiedMemories(canonicalUserId);

    if (!rawContent) {
      return {
        saved: false,
        action: 'rejected',
        rejectedReason: 'empty_content',
        memories: unified.memories,
        revision: unified.revision || 1
      };
    }

    const sens = detectSensitiveMemoryContent(rawContent);
    if (sens.sensitive) {
      return {
        saved: false,
        action: 'rejected',
        rejectedReason: 'sensitive_pii',
        memories: unified.memories,
        revision: unified.revision || 1
      };
    }

    const acc = this.loadAccountData(canonicalUserId);
    const category = (incoming.category || 'preference') as UserMemoryCategory;
    const source = incoming.source === 'auto_extracted' ? 'auto_extracted' : 'user_specified';
    const importance = incoming.importance || (source === 'user_specified' ? 'high' : 'medium');
    const nowIso = new Date().toISOString();

    const contradiction = checkMemoryProfileContradiction(
      rawContent,
      category,
      acc.profile,
      acc.learningPreferences
    );

    if (contradiction && source === 'auto_extracted' && !meta?.allowProfileOverride) {
      const stagedCandidate: MemoryCandidate = {
        id: `cand-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        content: rawContent,
        category,
        kind: 'learning_preference',
        disposition: 'needs_confirmation',
        source,
        importance,
        origin: incoming.origin === 'tutor' ? 'tutor' : incoming.origin === 'manual' ? 'manual' : 'chat',
        confidence: typeof incoming.confidence === 'number' ? incoming.confidence : 0.72,
        requiresConfirmation: true,
        contradictsProfile: contradiction,
        createdAt: nowIso
      };
      this.addPendingMemoryCandidate(canonicalUserId, stagedCandidate, { deviceId: meta?.deviceId });
      return {
        saved: false,
        action: 'pending_confirmation',
        candidate: stagedCandidate,
        memories: unified.memories,
        revision: acc.revision
      };
    }

    const itemToReconcile: UserMemoryItem = {
      id:
        typeof incoming.id === 'string' && incoming.id.trim()
          ? incoming.id.trim()
          : `mem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      category,
      content: rawContent,
      createdAt:
        typeof incoming.createdAt === 'string' && incoming.createdAt.trim() ? incoming.createdAt : nowIso,
      updatedAt: incoming.updatedAt,
      source,
      importance,
      origin: incoming.origin || 'manual',
      ...(typeof incoming.confidence === 'number' ? { confidence: incoming.confidence } : {}),
      ...(contradiction
        ? {
            status: 'reconciled',
            reconciliationNote: contradiction.suggestion
          }
        : incoming.status
        ? { status: incoming.status }
        : {})
    };

    const reconciled = reconcileMemoryUpsert(unified.memories, itemToReconcile, {
      allowSlotUpdate: source === 'user_specified' || Boolean(meta?.allowProfileOverride)
    });

    if (reconciled.action === 'unchanged') {
      return {
        saved: false,
        action: 'unchanged',
        item: reconciled.item,
        memories: reconciled.memories,
        revision: unified.revision || acc.revision
      };
    }

    const savedState = this.saveUserMemory(
      canonicalUserId,
      {
        enabled: unified.enabled,
        memories: reconciled.memories
      },
      { deviceId: meta?.deviceId, bumpAccountRevision: true }
    );

    const updatedAcc = this.loadAccountData(canonicalUserId);
    return {
      saved: true,
      action: reconciled.action,
      item: reconciled.item,
      memories: savedState.memories,
      revision: updatedAcc.revision
    };
  }

  public updateMemoryById(
    userIdOrAlias: string,
    id: string,
    patch: { content?: string; category?: UserMemoryCategory; importance?: UserMemoryItem['importance'] },
    meta?: { deviceId?: string }
  ): {
    updated: boolean;
    notFound?: boolean;
    rejectedReason?: string;
    item?: UserMemoryItem;
    memories: UserMemoryItem[];
    revision: number;
  } {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const cleanId = String(id || '').trim();
    const unified = this.loadUnifiedMemories(canonicalUserId);
    const idx = unified.memories.findIndex((m: any) => m && String(m.id || '').trim() === cleanId);
    if (!cleanId || idx < 0) {
      return {
        updated: false,
        notFound: true,
        memories: unified.memories,
        revision: unified.revision || 1
      };
    }

    const nextContent =
      typeof patch.content === 'string' && patch.content.trim()
        ? patch.content.trim()
        : getMemoryDisplayContent(unified.memories[idx]);

    if (detectSensitiveMemoryContent(nextContent).sensitive) {
      return {
        updated: false,
        rejectedReason: 'sensitive_pii',
        memories: unified.memories,
        revision: unified.revision || 1
      };
    }

    const updatedItem: UserMemoryItem = {
      ...unified.memories[idx],
      content: nextContent,
      category: patch.category || unified.memories[idx].category,
      importance: patch.importance || unified.memories[idx].importance || 'medium',
      updatedAt: new Date().toISOString()
    };

    const nextList = [...unified.memories];
    nextList[idx] = updatedItem;

    this.saveUserMemory(
      canonicalUserId,
      {
        enabled: unified.enabled,
        memories: nextList
      },
      { deviceId: meta?.deviceId, bumpAccountRevision: true }
    );

    const updatedAcc = this.loadAccountData(canonicalUserId);
    return {
      updated: true,
      item: updatedItem,
      memories: nextList,
      revision: updatedAcc.revision
    };
  }

  public deleteMemoryById(
    userIdOrAlias: string,
    id: string,
    meta?: { deviceId?: string }
  ): { deleted: boolean; memories: UserMemoryItem[]; revision: number } {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const cleanId = String(id || '').trim();
    const unified = this.loadUnifiedMemories(canonicalUserId);
    const nextList = unified.memories.filter((m: any) => m && String(m.id || '').trim() !== cleanId);
    const wasRemoved = nextList.length !== unified.memories.length;

    if (!wasRemoved) {
      // Ensure tombstone is recorded even if only existed as an alias/stale item
      return {
        deleted: false,
        memories: unified.memories,
        revision: this.loadAccountData(canonicalUserId).revision
      };
    }

    this.saveUserMemory(
      canonicalUserId,
      {
        enabled: unified.enabled,
        memories: nextList
      },
      { deviceId: meta?.deviceId, bumpAccountRevision: true }
    );

    const updatedAcc = this.loadAccountData(canonicalUserId);
    return {
      deleted: true,
      memories: nextList,
      revision: updatedAcc.revision
    };
  }

  public clearAllMemories(
    userIdOrAlias: string,
    meta?: { deviceId?: string }
  ): { cleared: boolean; revision: number } {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const unified = this.loadUnifiedMemories(canonicalUserId);

    this.saveUserMemory(
      canonicalUserId,
      {
        enabled: unified.enabled,
        memories: []
      },
      { deviceId: meta?.deviceId, bumpAccountRevision: true }
    );

    const updated = this.mutateAccountData(
      canonicalUserId,
      (acc) => ({
        ...acc,
        pendingMemoryCandidates: []
      }),
      { deviceId: meta?.deviceId, touchedCollections: ['memories', 'memorySettings'] }
    );

    return {
      cleared: true,
      revision: updated.revision
    };
  }

  public updateMemorySettings(
    userIdOrAlias: string,
    patch: { enabled?: boolean; autoSaveEnabled?: boolean },
    meta?: { deviceId?: string }
  ): { enabled: boolean; autoSaveEnabled: boolean; revision: number } {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const unified = this.loadUnifiedMemories(canonicalUserId);
    const nextEnabled = typeof patch.enabled === 'boolean' ? patch.enabled : unified.enabled;
    const nextAutoSave =
      typeof patch.autoSaveEnabled === 'boolean'
        ? patch.autoSaveEnabled
        : unified.autoSaveEnabled !== false;

    this.saveUserMemory(
      canonicalUserId,
      {
        enabled: nextEnabled,
        memories: unified.memories
      },
      { deviceId: meta?.deviceId, bumpAccountRevision: false }
    );

    const updated = this.mutateAccountData(
      canonicalUserId,
      (acc) => ({
        ...acc,
        memorySettings: {
          enabled: nextEnabled,
          autoSaveEnabled: nextAutoSave
        }
      }),
      { deviceId: meta?.deviceId, touchedCollections: ['memorySettings', 'memory'] }
    );

    return {
      enabled: nextEnabled,
      autoSaveEnabled: nextAutoSave,
      revision: updated.revision
    };
  }

  public resolvePendingMemoryCandidate(
    userIdOrAlias: string,
    candidateId: string,
    action: 'confirm' | 'dismiss',
    override?: { content?: string; category?: UserMemoryCategory },
    meta?: { deviceId?: string }
  ): {
    resolved: boolean;
    action: 'confirm' | 'dismiss';
    item?: UserMemoryItem;
    candidates: MemoryCandidate[];
    memories: UserMemoryItem[];
  } {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const cleanId = String(candidateId || '').trim();
    const candidates = this.listPendingMemoryCandidates(canonicalUserId);
    const target = candidates.find((c) => c.id === cleanId);
    const unifiedBefore = this.loadUnifiedMemories(canonicalUserId);

    if (!target) {
      return {
        resolved: false,
        action,
        candidates,
        memories: unifiedBefore.memories
      };
    }

    let createdOrUpdated: UserMemoryItem | undefined;
    if (action === 'confirm') {
      const upserted = this.upsertMemory(
        canonicalUserId,
        {
          content: override?.content?.trim() || target.content,
          category: override?.category || target.category,
          source: 'user_specified',
          importance: target.importance,
          origin: target.origin,
          confidence: 1
        },
        { deviceId: meta?.deviceId, allowProfileOverride: true }
      );
      if (upserted.item) {
        createdOrUpdated = { ...upserted.item, lastConfirmedAt: new Date().toISOString() };
      }
    }

    const updatedAcc = this.mutateAccountData(
      canonicalUserId,
      (acc) => ({
        ...acc,
        pendingMemoryCandidates: (Array.isArray(acc.pendingMemoryCandidates)
          ? acc.pendingMemoryCandidates
          : []
        ).filter((c) => c.id !== cleanId)
      }),
      { deviceId: meta?.deviceId, touchedCollections: ['memorySettings'] }
    );

    const unifiedAfter = this.loadUnifiedMemories(canonicalUserId);
    return {
      resolved: true,
      action,
      item: createdOrUpdated,
      candidates: updatedAcc.pendingMemoryCandidates || [],
      memories: unifiedAfter.memories
    };
  }

  public evaluateConversationTurnForMemory(
    userIdOrAlias: string,
    text: string,
    options: { origin: 'chat' | 'tutor'; module?: string; deviceId?: string }
  ): {
    savedItems: UserMemoryItem[];
    stagedCandidates: MemoryCandidate[];
    rejectedReasons: string[];
  } {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const unified = this.loadUnifiedMemories(canonicalUserId);
    if (!unified.enabled) {
      return { savedItems: [], stagedCandidates: [], rejectedReasons: ['memory_disabled'] };
    }

    const acc = this.loadAccountData(canonicalUserId);
    const detected = detectMemoryCandidates(text, {
      profile: acc.profile,
      learningPreferences: acc.learningPreferences,
      origin: options.origin
    });

    const savedItems: UserMemoryItem[] = [];
    const stagedCandidates: MemoryCandidate[] = [];
    const rejectedReasons: string[] = [];
    const autoSaveAllowed = unified.autoSaveEnabled !== false;

    for (const cand of detected) {
      if (cand.disposition === 'rejected') {
        if (cand.rejectedReason) rejectedReasons.push(cand.rejectedReason);
        continue;
      }

      if (cand.disposition === 'explicit_save') {
        const res = this.upsertMemory(
          canonicalUserId,
          {
            content: cand.content,
            category: cand.category,
            source: 'user_specified',
            importance: cand.importance,
            origin: cand.origin,
            confidence: cand.confidence
          },
          { deviceId: options.deviceId, allowProfileOverride: true }
        );
        if (res.item && (res.action === 'created' || res.action === 'updated')) {
          savedItems.push(res.item);
        }
        continue;
      }

      if (!autoSaveAllowed) continue;

      if (cand.disposition === 'auto_save') {
        const res = this.upsertMemory(
          canonicalUserId,
          {
            content: cand.content,
            category: cand.category,
            source: 'auto_extracted',
            importance: cand.importance,
            origin: cand.origin,
            confidence: cand.confidence
          },
          { deviceId: options.deviceId, allowProfileOverride: false }
        );
        if (res.action === 'pending_confirmation' && res.candidate) {
          stagedCandidates.push(res.candidate);
        } else if (res.item && (res.action === 'created' || res.action === 'updated')) {
          savedItems.push(res.item);
        }
      } else if (cand.disposition === 'needs_confirmation') {
        const staged = this.addPendingMemoryCandidate(canonicalUserId, cand, {
          deviceId: options.deviceId
        });
        if (staged.added) {
          stagedCandidates.push(cand);
        }
      }
    }

    return { savedItems, stagedCandidates, rejectedReasons };
  }

  public saveUserMemory(
    userIdOrAlias: string,
    data: { enabled: boolean; memories: any[] },
    meta?: { deviceId?: string; bumpAccountRevision?: boolean }
  ): AccountMemoryState {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const memPath = this.getUserMemoryPath(canonicalUserId);
    const current = this.readJson<AccountMemoryState>(memPath, { enabled: true, memories: [] });
    const nowIso = new Date().toISOString();
    const nextMemories = Array.isArray(data?.memories) ? data.memories : [];
    const nextState: AccountMemoryState = {
      enabled: data?.enabled !== false,
      memories: nextMemories,
      revision: (typeof current?.revision === 'number' ? current.revision : 0) + 1,
      updatedAt: nowIso
    };
    this.writeJsonAtomic(memPath, nextState);

    if (meta?.bumpAccountRevision !== false && fs.existsSync(this.getUserDataPath(canonicalUserId))) {
      const prevMemIds = new Set<string>(
        (Array.isArray(current?.memories) ? current.memories : [])
          .map((m: any) => String(m?.id || '').trim())
          .filter(Boolean)
      );
      const nextIds = new Set<string>(
        nextMemories.map((m: any) => String(m?.id || '').trim()).filter(Boolean)
      );

      this.mutateAccountData(
        canonicalUserId,
        (acc) => {
          const accMemIds = (Array.isArray(acc.memories) ? acc.memories : [])
            .map((m: any) => String(m?.id || '').trim())
            .filter(Boolean);
          const removedIds = Array.from(new Set([...Array.from(prevMemIds), ...accMemIds])).filter(
            (id) => !nextIds.has(id)
          );

          const nextRevEstimate = (typeof acc.revision === 'number' ? acc.revision : 1) + 1;
          const nextTombstones = applyDeletionsToTombstones(
            acc.tombstones,
            removedIds.length > 0 ? { memories: removedIds } : null,
            nextRevEstimate,
            nowIso,
            meta?.deviceId
          );

          if (Array.isArray(nextTombstones.memories) && nextIds.size > 0) {
            nextTombstones.memories = nextTombstones.memories.filter(
              (entry) => !nextIds.has(String(entry.id || '').trim())
            );
          }

          return {
            ...acc,
            memories: nextMemories,
            memorySettings: {
              ...(acc.memorySettings || { enabled: true, autoSaveEnabled: true }),
              enabled: nextState.enabled
            },
            tombstones: nextTombstones
          };
        },
        {
          deviceId: meta?.deviceId,
          touchedCollections: ['memory', 'memories', 'memorySettings'],
          nowIso
        }
      );
    }

    return nextState;
  }

  public resolveAvatarFile(userIdOrAlias: string): { filePath: string; mime: string } | null {
    const safeDir = this.resolveSafeUserDir(userIdOrAlias);
    if (!safeDir) return null;

    const candidates: Array<{ file: string; mime: string }> = [
      { file: 'avatar.png', mime: 'image/png' },
      { file: 'avatar.jpg', mime: 'image/jpeg' },
      { file: 'avatar.jpeg', mime: 'image/jpeg' },
      { file: 'avatar.webp', mime: 'image/webp' }
    ];

    for (const candidate of candidates) {
      const fullPath = path.resolve(safeDir, candidate.file);
      if (fs.existsSync(fullPath)) {
        return { filePath: fullPath, mime: candidate.mime };
      }
    }
    return null;
  }

  public saveAvatarFile(
    userIdOrAlias: string,
    ext: string,
    buffer: Buffer,
    meta?: { deviceId?: string }
  ): { avatarUrl: string; accountRevision: number } {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const safeDir = this.resolveSafeUserDir(canonicalUserId);
    if (!safeDir) {
      throw new Error('Nieprawidłowy katalog użytkownika.');
    }
    this.ensureDir(safeDir);

    const allowedExt = ['png', 'jpg', 'webp'].includes(ext) ? ext : 'png';
    for (const old of ['avatar.png', 'avatar.jpg', 'avatar.jpeg', 'avatar.webp']) {
      const oldP = path.resolve(safeDir, old);
      if (fs.existsSync(oldP)) fs.unlinkSync(oldP);
    }

    const targetPath = path.resolve(safeDir, `avatar.${allowedExt}`);
    fs.writeFileSync(targetPath, buffer);

    const avatarUrl = `/api/user/avatar/${canonicalUserId}?v=${Date.now()}`;
    const updated = this.mutateAccountData(
      canonicalUserId,
      (acc) => ({
        ...acc,
        profile: {
          ...(acc.profile || {}),
          avatarUrl
        }
      }),
      { deviceId: meta?.deviceId, touchedCollections: ['profile'] }
    );

    return { avatarUrl, accountRevision: updated.revision };
  }

  public deleteAvatarFiles(userIdOrAlias: string, meta?: { deviceId?: string }): number {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const safeDir = this.resolveSafeUserDir(canonicalUserId);
    if (!safeDir) {
      throw new Error('Nieprawidłowy katalog użytkownika.');
    }
    for (const old of ['avatar.png', 'avatar.jpg', 'avatar.jpeg', 'avatar.webp']) {
      const oldP = path.resolve(safeDir, old);
      if (fs.existsSync(oldP)) fs.unlinkSync(oldP);
    }

    const updated = this.mutateAccountData(
      canonicalUserId,
      (acc) => {
        if (!acc.profile) return acc;
        const nextProfile = { ...acc.profile };
        delete nextProfile.avatarUrl;
        return { ...acc, profile: nextProfile };
      },
      { deviceId: meta?.deviceId, touchedCollections: ['profile'] }
    );
    return updated.revision;
  }

  /**
   * Idempotently persists a conversation's rolling summary metadata on an existing
   * canonical conversation or active tutor session. Performs zero writes if unchanged.
   */
  public saveConversationRollingSummary(
    userIdOrAlias: string,
    conversationId: string,
    summary: Record<string, any>,
    meta?: { deviceId?: string }
  ): { updated: boolean; revision: number } {
    const cleanId = typeof conversationId === 'string' ? conversationId.trim() : '';
    if (!cleanId || !summary || typeof summary !== 'object') {
      return { updated: false, revision: 0 };
    }

    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const current = this.loadAccountData(canonicalUserId);

    const convs = Array.isArray(current.conversations) ? current.conversations : [];
    const convIdx = convs.findIndex((c: any) => c && String(c.id || '').trim() === cleanId);

    if (convIdx >= 0) {
      const existingSummary = convs[convIdx]?.metadata?.rollingSummary;
      if (
        existingSummary &&
        Number(existingSummary.summarizedCount) === Number(summary.summarizedCount) &&
        String(existingSummary.summaryText || '') === String(summary.summaryText || '')
      ) {
        return { updated: false, revision: current.revision };
      }

      const updated = this.mutateAccountData(
        canonicalUserId,
        (acc) => {
          const list = Array.isArray(acc.conversations) ? [...acc.conversations] : [];
          const idx = list.findIndex((c: any) => c && String(c.id || '').trim() === cleanId);
          if (idx < 0) return acc;
          const target = list[idx];
          list[idx] = {
            ...target,
            metadata: {
              ...(target.metadata && typeof target.metadata === 'object' ? target.metadata : {}),
              rollingSummary: summary
            }
          };
          return { ...acc, conversations: list };
        },
        { deviceId: meta?.deviceId, touchedCollections: ['conversations'] }
      );
      return { updated: true, revision: updated.revision };
    }

    if (
      current.tutorSession &&
      typeof current.tutorSession === 'object' &&
      String(current.tutorSession.sessionId || '').trim() === cleanId
    ) {
      const existingSummary = current.tutorSession.metadata?.rollingSummary;
      if (
        existingSummary &&
        Number(existingSummary.summarizedCount) === Number(summary.summarizedCount) &&
        String(existingSummary.summaryText || '') === String(summary.summaryText || '')
      ) {
        return { updated: false, revision: current.revision };
      }

      const updated = this.mutateAccountData(
        canonicalUserId,
        (acc) => {
          if (!acc.tutorSession || String(acc.tutorSession.sessionId || '').trim() !== cleanId) {
            return acc;
          }
          return {
            ...acc,
            tutorSession: {
              ...acc.tutorSession,
              metadata: {
                ...(acc.tutorSession.metadata && typeof acc.tutorSession.metadata === 'object'
                  ? acc.tutorSession.metadata
                  : {}),
                rollingSummary: summary
              }
            }
          };
        },
        { deviceId: meta?.deviceId, touchedCollections: ['tutorSession'] }
      );
      return { updated: true, revision: updated.revision };
    }

    return { updated: false, revision: current.revision };
  }

  /**
   * Automatically persists a conversation exchange (user prompt + completed or interrupted assistant response)
   * on the canonical backend record for this authenticated user, preserving chronology, module metadata,
   * and message deduplication without overwriting custom titles or rolling summaries.
   */
  public upsertConversationExchange(
    userIdOrAlias: string,
    input: UpsertConversationExchangeInput,
    meta?: { deviceId?: string }
  ): { saved: boolean; revision: number; conversationId: string; messageCount: number } {
    const convId = typeof input?.conversationId === 'string' ? input.conversationId.trim() : '';
    if (!convId) {
      return { saved: false, revision: 0, conversationId: '', messageCount: 0 };
    }

    const userText = String(input.userMessage?.text || '').trim();
    const assistantText = String(input.assistantMessage?.text || '').trim();
    if (!userText && !assistantText) {
      const current = this.loadAccountData(userIdOrAlias);
      return { saved: false, revision: current.revision, conversationId: convId, messageCount: 0 };
    }

    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const nowIso = new Date().toISOString();
    const userTs = input.userMessage?.timestamp || nowIso;
    const assistantTs =
      input.assistantMessage?.timestamp ||
      (userText && assistantText ? new Date(Math.max(toEpochMs(userTs) + 1, Date.now())).toISOString() : nowIso);

    const incomingMessages: any[] = [];
    if (userText) {
      const safeAttachments = Array.isArray(input.userMessage?.attachments)
        ? input.userMessage!.attachments
            .filter((a) => a && (a.name || a.type))
            .slice(0, 5)
            .map((a) => ({
              name: typeof a.name === 'string' ? a.name.slice(0, 120) : 'Załącznik',
              type: typeof a.type === 'string' ? a.type : 'file',
              ...(typeof a.mimeType === 'string' ? { mimeType: a.mimeType } : {})
            }))
        : undefined;
      incomingMessages.push({
        id:
          typeof input.userMessage?.id === 'string' && input.userMessage.id.trim()
            ? input.userMessage.id.trim()
            : `srv-${convId}-u-${toEpochMs(userTs) || Date.now()}`,
        sender: 'user',
        text: userText,
        timestamp: userTs,
        ...(safeAttachments && safeAttachments.length > 0 ? { attachments: safeAttachments } : {}),
        ...(input.userMessage?.isWebResearchEnabled ? { isWebResearchEnabled: true } : {}),
        ...(input.userMessage?.attachedUrl ? { attachedUrl: input.userMessage.attachedUrl } : {})
      });
    }

    if (assistantText) {
      incomingMessages.push({
        id:
          typeof input.assistantMessage?.id === 'string' && input.assistantMessage.id.trim()
            ? input.assistantMessage.id.trim()
            : `srv-${convId}-a-${toEpochMs(assistantTs) || Date.now()}`,
        sender: 'assistant',
        text: assistantText,
        timestamp: assistantTs,
        ...(input.assistantMessage?.interrupted || input.interrupted ? { interrupted: true } : {}),
        ...(input.assistantMessage?.cancelledByUser ? { cancelledByUser: true } : {})
      });
    }

    let finalMessageCount = incomingMessages.length;

    const updated = this.mutateAccountData(
      canonicalUserId,
      (acc) => {
        const list = Array.isArray(acc.conversations) ? [...acc.conversations] : [];
        const existingIdx = list.findIndex((c: any) => c && String(c.id || '').trim() === convId);
        const existingConv = existingIdx >= 0 ? list[existingIdx] : null;

        const mergedMessages = deduplicateAndMergeMessages(existingConv?.messages || [], incomingMessages);
        finalMessageCount = mergedMessages.length;

        const existingMeta =
          existingConv?.metadata && typeof existingConv.metadata === 'object' ? existingConv.metadata : {};

        const fallbackTitle =
          input.type === 'tutor'
            ? input.detectedTopic
              ? `${input.detectedSubject ? `${input.detectedSubject}: ` : ''}${input.detectedTopic}`
              : input.agentMode === 'MAYA_LANGUAGE_PRACTICE'
              ? 'Maya Language Practice Tutor'
              : 'Rozmowa z Tutorem Maya'
            : (userText || assistantText).slice(0, 60) || 'Nowa rozmowa';

        const resolvedTitle =
          existingConv?.title && !isGenericConversationTitle(existingConv.title)
            ? existingConv.title
            : input.title && !isGenericConversationTitle(input.title)
            ? input.title.trim()
            : existingConv?.title || fallbackTitle;

        const nextConv = {
          ...(existingConv && typeof existingConv === 'object' ? existingConv : {}),
          id: convId,
          type: existingConv?.type || input.type,
          title: resolvedTitle,
          createdAt: existingConv?.createdAt || input.createdAt || userTs || nowIso,
          updatedAt: input.updatedAt || assistantTs || nowIso,
          ...(input.detectedSubject ? { detectedSubject: input.detectedSubject } : {}),
          ...(input.detectedTopic ? { detectedTopic: input.detectedTopic } : {}),
          messages: mergedMessages,
          metadata: {
            ...existingMeta,
            ...(input.agentMode ? { agentMode: input.agentMode } : {}),
            ...(input.tutorIdentity ? { tutorIdentity: input.tutorIdentity } : {}),
            ...(input.conversationEngine ? { conversationEngine: input.conversationEngine } : {}),
            ...(input.elevenlabsConversationId
              ? { elevenlabsConversationId: input.elevenlabsConversationId }
              : {}),
            ...(input.interrupted !== undefined ? { interrupted: Boolean(input.interrupted) } : {}),
            ...(input.isCompleted !== undefined ? { isCompleted: Boolean(input.isCompleted) } : {}),
            lastAutoSavedAt: nowIso
          }
        };

        if (existingIdx >= 0) {
          list[existingIdx] = nextConv;
        } else {
          list.unshift(nextConv);
        }

        list.sort(
          (a: any, b: any) =>
            Math.max(toEpochMs(b?.updatedAt), toEpochMs(b?.createdAt)) -
            Math.max(toEpochMs(a?.updatedAt), toEpochMs(a?.createdAt))
        );

        return {
          ...acc,
          conversations: list
        };
      },
      { deviceId: meta?.deviceId, touchedCollections: ['conversations'] }
    );

    return {
      saved: true,
      revision: updated.revision,
      conversationId: convId,
      messageCount: finalMessageCount
    };
  }

  /**
   * Synchronizes a full client conversation snapshot (e.g., ElevenLabs Tutor transcript or interrupted turn)
   * atomically into the canonical backend store using message-level deduplication.
   */
  public syncConversationSnapshot(
    userIdOrAlias: string,
    conversation: Record<string, any>,
    meta?: { deviceId?: string }
  ): { saved: boolean; revision: number; conversationId: string; messageCount: number } {
    const convId = typeof conversation?.id === 'string' ? conversation.id.trim() : '';
    if (!convId || !Array.isArray(conversation.messages) || conversation.messages.length === 0) {
      const current = this.loadAccountData(userIdOrAlias);
      return { saved: false, revision: current.revision, conversationId: convId, messageCount: 0 };
    }

    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const nowIso = new Date().toISOString();
    let finalCount = conversation.messages.length;

    const updated = this.mutateAccountData(
      canonicalUserId,
      (acc) => {
        const sanitizedIncoming = {
          ...conversation,
          id: convId,
          updatedAt: conversation.updatedAt || nowIso,
          createdAt: conversation.createdAt || nowIso,
          metadata: {
            ...(conversation.metadata && typeof conversation.metadata === 'object' ? conversation.metadata : {}),
            lastAutoSavedAt: nowIso
          }
        };
        const mergedList = mergeConversations([sanitizedIncoming], acc.conversations || [], {
          preferIncoming: true
        });
        const target = mergedList.find((c: any) => c && String(c.id || '').trim() === convId);
        if (target && Array.isArray(target.messages)) {
          finalCount = target.messages.length;
        }
        return {
          ...acc,
          conversations: mergedList
        };
      },
      { deviceId: meta?.deviceId, touchedCollections: ['conversations'] }
    );

    return {
      saved: true,
      revision: updated.revision,
      conversationId: convId,
      messageCount: finalCount
    };
  }

  public getConversationPersistenceSummary(userIdOrAlias: string): {
    accountId: string;
    totalConversations: number;
    chatConversations: number;
    tutorConversations: number;
    languagePracticeConversations: number;
    summarizedConversations: number;
    policy: typeof CONVERSATION_PERSISTENCE_POLICY;
  } {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const data = this.loadAccountData(canonicalUserId);
    const convs = Array.isArray(data.conversations) ? data.conversations : [];
    const tutorConvs = convs.filter((c: any) => c?.type === 'tutor' || String(c?.id || '').startsWith('tutor-'));
    const lpConvs = tutorConvs.filter(
      (c: any) => c?.metadata?.agentMode === 'MAYA_LANGUAGE_PRACTICE' || c?.tutorMetadata?.agentMode === 'MAYA_LANGUAGE_PRACTICE'
    );
    const summarizedConvs = convs.filter((c: any) => Boolean(c?.metadata?.rollingSummary?.summaryText));
    return {
      accountId: data.accountId,
      totalConversations: convs.length,
      chatConversations: convs.length - tutorConvs.length,
      tutorConversations: tutorConvs.length,
      languagePracticeConversations: lpConvs.length,
      summarizedConversations: summarizedConvs.length,
      policy: CONVERSATION_PERSISTENCE_POLICY
    };
  }

  private stableSerialize(value: unknown): string {
    if (value === null || typeof value !== 'object') {
      return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
      return `[${value.map((v) => this.stableSerialize(v === undefined ? null : v)).join(',')}]`;
    }
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${this.stableSerialize(v)}`).join(',')}}`;
  }

  private computeBackupChecksum(payload: unknown): string {
    return crypto.createHash('sha256').update(this.stableSerialize(payload)).digest('hex');
  }

  /**
   * Exports an integrity-checked, account-scoped backup snapshot of all canonical
   * user personalization, learning progress, conversations, and unified AI memories.
   */
  public exportAccountBackup(userIdOrAlias: string): {
    formatVersion: 1;
    exportedAt: string;
    accountId: string;
    uniqueStudentId?: string;
    revision: number;
    checksumSha256: string;
    payload: {
      accountData: Record<string, any>;
      memoryState: AccountMemoryState;
    };
  } {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    const acc = this.loadAccountData(canonicalUserId);
    const unified = this.loadUnifiedMemories(canonicalUserId);

    const safeAccountData = {
      ...acc,
      memories: unified.memories,
      memorySettings: {
        enabled: unified.enabled,
        autoSaveEnabled: unified.autoSaveEnabled !== false
      }
    };
    const memoryState: AccountMemoryState = {
      enabled: unified.enabled,
      autoSaveEnabled: unified.autoSaveEnabled !== false,
      memories: unified.memories,
      revision: unified.revision,
      updatedAt: unified.updatedAt
    };

    const payload = {
      accountData: safeAccountData,
      memoryState
    };

    return {
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      accountId: canonicalUserId,
      uniqueStudentId: acc.uniqueStudentId,
      revision: acc.revision,
      checksumSha256: this.computeBackupChecksum(payload),
      payload
    };
  }

  /**
   * Restores a previously exported backup package strictly into the authenticated
   * caller's canonical account after verifying format and SHA-256 checksum integrity.
   */
  public restoreAccountBackup(
    userIdOrAlias: string,
    backup: any,
    meta?: { deviceId?: string }
  ): { restored: boolean; accountId: string; revision: number; restoredMemoriesCount: number } {
    const canonicalUserId = this.resolveCanonicalUserIdOrThrow(userIdOrAlias);
    if (!backup || typeof backup !== 'object' || backup.formatVersion !== 1 || !backup.payload) {
      throw new Error('BACKUP_INVALID_FORMAT: Nieprawidłowy format kopii zapasowej.');
    }
    const expectedChecksum = typeof backup.checksumSha256 === 'string' ? backup.checksumSha256.trim().toLowerCase() : '';
    if (!/^[a-f0-9]{64}$/.test(expectedChecksum)) {
      throw new Error('BACKUP_MISSING_CHECKSUM: Brak poprawnej sumy kontrolnej SHA-256 kopii zapasowej.');
    }
    const actualChecksum = this.computeBackupChecksum(backup.payload);
    if (actualChecksum !== expectedChecksum) {
      throw new Error('BACKUP_CHECKSUM_MISMATCH: Suma kontrolna kopii zapasowej nie zgadza się (plik uszkodzony lub zmodyfikowany).');
    }

    const rawAccountData =
      backup.payload.accountData && typeof backup.payload.accountData === 'object'
        ? { ...backup.payload.accountData }
        : null;
    if (!rawAccountData) {
      throw new Error('BACKUP_EMPTY_DATA: Brak danych konta w kopii zapasowej.');
    }

    const rawMemoryState =
      backup.payload.memoryState && typeof backup.payload.memoryState === 'object'
        ? backup.payload.memoryState
        : null;
    const restoredMemories = Array.isArray(rawMemoryState?.memories)
      ? rawMemoryState.memories
      : Array.isArray(rawAccountData.memories)
      ? rawAccountData.memories
      : [];
    const memoryEnabled =
      typeof rawMemoryState?.enabled === 'boolean'
        ? rawMemoryState.enabled
        : rawAccountData.memorySettings?.enabled !== false;
    const autoSaveEnabled =
      typeof rawMemoryState?.autoSaveEnabled === 'boolean'
        ? rawMemoryState.autoSaveEnabled
        : rawAccountData.memorySettings?.autoSaveEnabled !== false;

    const nowIso = new Date().toISOString();
    const saved = this.saveAccountData(
      canonicalUserId,
      {
        ...rawAccountData,
        memories: restoredMemories,
        memorySettings: {
          enabled: memoryEnabled,
          autoSaveEnabled
        },
        lastSyncedAt: nowIso
      },
      {
        deviceId: meta?.deviceId,
        nowIso,
        touchedCollections: [...TRACKED_ACCOUNT_COLLECTIONS]
      }
    );

    const memPath = this.getUserMemoryPath(canonicalUserId);
    const prevMem = this.readJson<AccountMemoryState>(memPath, { enabled: true, memories: [], revision: 0 });
    this.writeJsonAtomic(memPath, {
      enabled: memoryEnabled,
      autoSaveEnabled,
      memories: restoredMemories,
      revision: (typeof prevMem?.revision === 'number' ? prevMem.revision : 0) + 1,
      updatedAt: nowIso
    });

    return {
      restored: true,
      accountId: canonicalUserId,
      revision: saved.revision,
      restoredMemoriesCount: restoredMemories.length
    };
  }
}
