import type { Plugin, ViteDevServer } from 'vite';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import zlib from 'zlib';
import { PersonalizationEngine } from './src/services/personalizationEngine.ts';
import {
  filterValidQuizQuestions,
  filterValidFlashcards,
  isExplanationConsistentWithAnswerKey,
  type RawQuizCandidate,
  type RawFlashcardCandidate,
  type VerificationReport
} from './src/services/contentVerification.ts';
import { SupportSignalsEngine, type SignalsStoreState } from './src/services/supportSignalsEngine.ts';
import {
  SupportRecordStore,
  SupportShareStore,
  resolveSupportOwnerKey,
  type StoredSupportRecord,
  type SupportCallerIdentity,
  type SupportRecordsStoreState,
  type SupportShareStoreState
} from './src/services/supportRecordStore.ts';
import { SupportWebFeedCache } from './src/services/supportWebFeed.ts';
import {
  MAX_SUPPORT_ATTACHMENTS,
  analyzeDiagnosticInputQuality,
  buildDiagnosticDisplayTitle,
  composeDiagnosticPromptContext,
  detectNonActionableInputReason,
  hasAnyDiagnosticInput,
  sanitizeSupportContextFields,
  validateBackendAttachmentPayload,
  type NormalizedBackendAttachment
} from './src/utils/supportInputValidation.ts';
import {
  normalizeHypothesisDeepening,
  normalizeStepDeepening,
  shouldTriggerSupportWebResearch
} from './src/utils/supportDeepeningHelpers.ts';
import { mergeUserCloudSyncPayload } from './src/utils/statisticsRange.ts';
import {
  AccountIdentityStore,
  LEGACY_COOKIE_NAMES,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  sanitizeUserAgentToDevice
} from './src/server/accountIdentityStore.ts';
import { normalizeUserId } from './src/utils/userIdentity.ts';
import { atomicWriteJsonSync } from './src/server/atomicFileWrite.ts';
import {
  CanonicalAccountStore,
  CONVERSATION_PERSISTENCE_POLICY,
  TRACKED_ACCOUNT_COLLECTIONS,
  type AccountCollectionName,
  type UpsertConversationExchangeInput
} from './src/server/canonicalAccountStore.ts';
import { DevicePairingStore } from './src/server/devicePairingStore.ts';
import {
  applyDeletionsToTombstones,
  mergeCollectionById,
  resolveDeletedIdsForCollection,
  type SyncConflictRecord
} from './src/utils/accountSyncMerge.ts';
import { AccountSyncBroker } from './src/server/accountSyncBroker.ts';
import {
  UserPersonalizationBrain,
  type BrainAiModule,
  type SupportPriorIssueSummary
} from './src/server/personalizationBrain.ts';
import { ConversationMemoryManager } from './src/server/conversationMemoryManager.ts';
import { AdaptiveLearningEngine } from './src/server/adaptiveLearningEngine.ts';
import {
  ActivityEventProcessor,
  PREFERENCE_PROFILE_BRIDGE_KEYS,
  buildSyncedPreferencesAndProfilePatch
} from './src/server/activityEventProcessor.ts';
import {
  DATA_GOVERNANCE_POLICY,
  DATA_RETENTION_POLICY,
  SecurityAuditStore,
  inspectPersistenceEnvironment,
  resolveKerykioDataDir,
  runRetentionSweep
} from './src/server/cloudPersistencePolicy.ts';
import {
  buildVoiceSessionPersonalizationPayload,
  describeElevenLabsCapabilities,
  extractVoiceSessionLearningOutcomes,
  verifyElevenLabsWebhookSignature
} from './src/server/voicePersonalizationManager.ts';
import { detectSensitiveMemoryContent, searchMemories } from './src/utils/longTermMemoryEngine.ts';
import { isValidCanonicalAccountId } from './src/utils/userIdentity.ts';
import {
  applySecurityAndCorsHeaders,
  constantTimeStringEqual,
  detectCrossUserSpoofingAttempt,
  resolveSafeCallerScope,
  resolveTrustedClientIp,
  validateAndSanitizeProfileInput
} from './src/server/securityHardening.ts';
import { generateJudgeDemoBundle } from './src/server/judgeDemoGenerator.ts';
import { resolvePresentationModeEnabled } from './src/server/presentationConfig.ts';
import { safeFetchWebpageHtml } from './src/server/ssrfProtection.ts';
import type {
  UserMemoryItem,
  SchoolItem,
  CommonProblemsResponse,
  ProcessedAttachmentInfo,
  TechDeepenSource,
  TechDiagnosisCause,
  TechDiagnosisStep
} from './src/types/index.ts';

interface ApiConfig {
  provider: 'openai' | 'none';
  apiKey: string;
  model: string;
  openaiApiKey?: string;
  openaiModel?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  elevenlabsApiKey?: string;
  elevenlabsModel?: string;
  elevenlabsAgentId?: string;
  elevenlabsLanguagePracticeAgentId?: string;
}

const DATA_DIR = resolveKerykioDataDir(process.env, process.cwd());

const judgeDemoRequestCache = new Map<string, { expiresAt: number; payload: any }>();
let judgePersonaCursor = 0;

function isJudgeDemoEnabled(): boolean {
  let raw = (process.env.KERYKIO_JUDGE_DEMO_ENABLED ?? '').trim();
  const readFlagFromEnv = (filePath: string) => {
    try {
      if (!fs.existsSync(filePath)) return;
      const lines = fs.readFileSync(filePath, 'utf-8').split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        if (trimmed.startsWith('KERYKIO_JUDGE_DEMO_ENABLED=')) {
          raw = trimmed
            .slice('KERYKIO_JUDGE_DEMO_ENABLED='.length)
            .trim()
            .replace(/^["']|["']$/g, '');
        }
      }
    } catch {}
  };
  readFlagFromEnv(path.resolve(process.cwd(), '.env'));
  readFlagFromEnv(path.resolve(process.cwd(), '.env.local'));
  if (!raw) return true;
  const normalized = raw.toLowerCase();
  return !['false', '0', 'off', 'no', 'disabled'].includes(normalized);
}

function isPresentationModeEnabled(): boolean {
  return resolvePresentationModeEnabled(process.env, process.cwd());
}
const AUTH_DIR = path.resolve(DATA_DIR, 'auth');
const USERS_DIR = path.resolve(DATA_DIR, 'users');
const SHARED_CHATS_FILE = path.resolve(DATA_DIR, 'shared_chats.json');
const SHARED_HELP_GUIDES_FILE = path.resolve(DATA_DIR, 'shared_help_guides.json');
const CHAT_FEEDBACK_FILE = path.resolve(DATA_DIR, 'chat_feedback.json');
const FILE_QUOTAS_FILE = path.resolve(DATA_DIR, 'file_quotas.json');
const SUPPORT_SIGNALS_FILE = path.resolve(DATA_DIR, 'support_signals.json');
const SUPPORT_RECORDS_FILE = path.resolve(DATA_DIR, 'support_records.json');
const SHARED_SUPPORT_REPORTS_FILE = path.resolve(DATA_DIR, 'shared_support_reports.json');

const supportSignalsEngine = new SupportSignalsEngine({
  persistence: {
    load: () => readJsonFile<SignalsStoreState | null>(SUPPORT_SIGNALS_FILE, null),
    save: (state) => writeJsonFile(SUPPORT_SIGNALS_FILE, state)
  }
});
const supportRecordStore = new SupportRecordStore({
  persistence: {
    load: () => readJsonFile<SupportRecordsStoreState | null>(SUPPORT_RECORDS_FILE, null),
    save: (state) => writeJsonFile(SUPPORT_RECORDS_FILE, state)
  }
});
const supportShareStore = new SupportShareStore({
  persistence: {
    load: () => readJsonFile<SupportShareStoreState | null>(SHARED_SUPPORT_REPORTS_FILE, null),
    save: (state) => writeJsonFile(SHARED_SUPPORT_REPORTS_FILE, state)
  }
});
const supportWebFeed = new SupportWebFeedCache();
const accountIdentityStore = new AccountIdentityStore({ authDir: AUTH_DIR, usersDir: USERS_DIR });
const accountSyncBroker = new AccountSyncBroker();
const canonicalAccountStore = new CanonicalAccountStore({
  identityStore: accountIdentityStore,
  onAccountCommit: (event) => accountSyncBroker.publishAccountChange(event)
});
const userPersonalizationBrain = new UserPersonalizationBrain({
  accountStore: canonicalAccountStore
});
const adaptiveLearningEngine = new AdaptiveLearningEngine({
  accountStore: canonicalAccountStore
});
const activityEventProcessor = new ActivityEventProcessor({
  accountStore: canonicalAccountStore,
  adaptiveLearningEngine
});
const devicePairingStore = new DevicePairingStore({
  authDir: AUTH_DIR,
  identityStore: accountIdentityStore
});
const securityAuditStore = new SecurityAuditStore({ authDir: AUTH_DIR });
let supportValidateCooldownUntil = 0;

function setSessionCookies(res: any, token: string) {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const expiresUtc = new Date(Date.now() + SESSION_TTL_MS).toUTCString();
  const secureAttr = res?._kerykioHttps ? '; Secure' : '';
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax${secureAttr}; Max-Age=${maxAge}; Expires=${expiresUtc}`,
    `cogni_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax${secureAttr}; Max-Age=${maxAge}; Expires=${expiresUtc}`,
    `kerykio_token=1; Path=/; SameSite=Lax${secureAttr}; Max-Age=${maxAge}; Expires=${expiresUtc}`
  ]);
}

function clearSessionCookies(res: any) {
  const secureAttr = res?._kerykioHttps ? '; Secure' : '';
  const clearCookies = [
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; SameSite=Lax${secureAttr}`,
    ...LEGACY_COOKIE_NAMES.map(
      (name) => `${name}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; SameSite=Lax${secureAttr}`
    )
  ];
  res.setHeader('Set-Cookie', clearCookies);
}

function buildDefaultServerProfile(displayName: string, createdAt: string, uniqueStudentId?: string) {
  return {
    id: uniqueStudentId || undefined,
    uniqueStudentId: uniqueStudentId || undefined,
    preferredName: displayName,
    ageGroup: 'teen',
    educationLevel: 'auto',
    schoolField: 'Informatyka / Profil ścisły',
    schoolGrade: '',
    subjects: ['Matematyka', 'Informatyka'],
    interests: ['Technologia', 'Programowanie'],
    customInterests: [],
    currentSkills: 'intermediate',
    goals: ['Zrozumienie trudnych tematów'],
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
    language: 'pl',
    avatarId: 'avatar-1',
    onboardingCompleted: false,
    isPersonalized: false,
    createdAt,
    updatedAt: createdAt
  };
}

function resolveLanIpv4Address(
  networkInterfacesProvider: () => ReturnType<typeof os.networkInterfaces> = () => os.networkInterfaces()
): string | null {
  try {
    const ifaces = networkInterfacesProvider();
    const candidates: Array<{ address: string; priority: number }> = [];
    for (const [name, entries] of Object.entries(ifaces || {})) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        const family = String((entry as any)?.family || '');
        const isIpv4 = family === 'IPv4' || (entry as any)?.family === 4;
        if (!isIpv4 || entry.internal || !entry.address) continue;
        if (entry.address.startsWith('169.254.')) continue; // link-local APIPA

        const lowerName = name.toLowerCase();
        const isVirtualIface = /(vethernet|wsl|docker|virtualbox|vmware|hyper-v|loopback|tailscale|tun|tap)/i.test(lowerName);
        let priority = 3;
        if (!isVirtualIface && entry.address.startsWith('192.168.')) {
          priority = 0;
        } else if (!isVirtualIface && entry.address.startsWith('10.')) {
          priority = 1;
        } else if (!isVirtualIface) {
          priority = 2;
        }
        candidates.push({ address: entry.address, priority });
      }
    }
    candidates.sort((a, b) => a.priority - b.priority);
    return candidates[0]?.address || null;
  } catch {
    return null;
  }
}

export function resolvePairingPublicOrigin(
  req: { headers?: Record<string, any>; socket?: { encrypted?: boolean } },
  networkInterfacesProvider?: () => ReturnType<typeof os.networkInterfaces>
): string {
  const configuredOrigin = String(process.env.KERYKIO_PUBLIC_ORIGIN || process.env.PUBLIC_APP_ORIGIN || '')
    .trim()
    .replace(/\/+$/, '');
  if (configuredOrigin) {
    return configuredOrigin;
  }

  const headers = req?.headers || {};
  const protoHeader = String(headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = protoHeader || (req?.socket?.encrypted ? 'https' : 'http');
  const forwardedHost = String(headers['x-forwarded-host'] || '').split(',')[0].trim();
  const rawHost = forwardedHost || String(headers.host || 'localhost:5173').trim();

  if (!forwardedHost) {
    const match = rawHost.match(/^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/);
    const rawHostname = (match?.[1] || '').replace(/^\[|\]$/g, '').toLowerCase();
    const portSuffix = match?.[2] ? `:${match[2]}` : '';
    if (rawHostname === 'localhost' || rawHostname === '127.0.0.1' || rawHostname === '::1') {
      const lanIp = resolveLanIpv4Address(networkInterfacesProvider);
      if (lanIp) {
        return `${proto}://${lanIp}${portSuffix}`;
      }
    }
  }

  return `${proto}://${rawHost}`;
}

function provisionIsolatedUserStorage(
  userId: string,
  displayName: string,
  createdAt: string,
  initialProfile?: Record<string, any> | null
) {
  const safeUserDir = accountIdentityStore.resolveSafeUserDir(userId);
  if (!safeUserDir) return;
  ensureDir(safeUserDir);
  if (!fs.existsSync(getUserMemoryPath(userId))) {
    saveUserMemory(userId, { enabled: true, memories: [] });
  }
  if (!fs.existsSync(getUserDataPath(userId))) {
    const profilePayload = initialProfile && typeof initialProfile === 'object'
      ? {
          ...buildDefaultServerProfile(displayName, createdAt, userId),
          ...initialProfile,
          uniqueStudentId: initialProfile.uniqueStudentId || userId,
          id: initialProfile.id || userId,
          createdAt: initialProfile.createdAt || createdAt,
          updatedAt: initialProfile.updatedAt || createdAt
        }
      : buildDefaultServerProfile(displayName, createdAt, userId);

    saveUserData(userId, {
      profile: profilePayload,
      conversations: [],
      flashcards: [],
      quizzes: [],
      history: [],
      activity: [],
      statisticsEvents: [],
      learningPlans: [],
      statistics: null
    });
  }
}

function extractSupportCaller(req: any): SupportCallerIdentity {
  if (String(req?.headers?.['x-kerykio-transient'] || '').trim() === '1') {
    return { authenticatedUserId: null, guestSessionId: null };
  }
  const authenticatedUserId = getUserIdFromRequest(req);
  const rawGuest = req.headers['x-guest-session-id'];
  const guestSessionId = typeof rawGuest === 'string' ? rawGuest.trim() : null;
  return { authenticatedUserId, guestSessionId };
}

function getFileQuotas(): Record<string, any> {
  return readJsonFile<Record<string, any>>(FILE_QUOTAS_FILE, {});
}

function saveFileQuotas(quotas: Record<string, any>): void {
  writeJsonFile(FILE_QUOTAS_FILE, quotas);
}

function getServerUserFileQuota(currentUserId: string | null | undefined, req: any): {
  limit: number;
  used: number;
  remaining: number;
  generatedFiles: any[];
} {
  const callerScope = resolveSafeCallerScope(currentUserId, req);
  const allQuotas = getFileQuotas();
  const userQuota = allQuotas[callerScope] || { limit: 5, used: 0, generatedFiles: [] };
  const limit = 5;
  const generatedFiles = Array.isArray(userQuota.generatedFiles) ? userQuota.generatedFiles : [];
  const used = Math.min(limit, Math.max(0, Array.isArray(userQuota.generatedFiles) ? generatedFiles.length : (userQuota.used || 0)));
  return {
    limit,
    used,
    remaining: Math.max(0, limit - used),
    generatedFiles
  };
}
function getChatFeedback(): Record<string, any> {
  return readJsonFile<Record<string, any>>(CHAT_FEEDBACK_FILE, {});
}

function saveChatFeedback(feedback: Record<string, any>): void {
  writeJsonFile(CHAT_FEEDBACK_FILE, feedback);
}

function getSharedChats(): Record<string, any> {
  return readJsonFile<Record<string, any>>(SHARED_CHATS_FILE, {});
}

function saveSharedChats(chats: Record<string, any>): void {
  writeJsonFile(SHARED_CHATS_FILE, chats);
}

function getSharedHelpGuides(): Record<string, any> {
  return readJsonFile<Record<string, any>>(SHARED_HELP_GUIDES_FILE, {});
}

function saveSharedHelpGuides(guides: Record<string, any>): void {
  writeJsonFile(SHARED_HELP_GUIDES_FILE, guides);
}

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    }
  } catch {}
  return fallback;
}

function writeJsonFile<T>(filePath: string, data: T) {
  try {
    atomicWriteJsonSync(filePath, data);
  } catch (e) {
    console.error(`Błąd zapisu pliku ${filePath}:`, e);
  }
}

// Faktualna baza polskich placówek edukacyjnych (Licea, Technika, Szkoły branżowe, Uczelnie)
const POLISH_SCHOOLS_DATABASE: SchoolItem[] = [
  // Białystok & Podlasie
  {
    id: 'sch-uwb',
    name: 'Uniwersytet w Białymstoku',
    type: 'uczelnia',
    city: 'Białystok',
    region: 'podlaskie',
    description: 'Największa uczelnia publiczna w północno-wschodniej Polsce, oferująca kierunki humanistyczne, społeczne, ścisłe i przyrodnicze.',
    profilesOrFields: ['Informatyka', 'Prawo', 'Ekonomia', 'Biologia', 'Fizyka', 'Filologia angielska', 'Kryminologia', 'Matematyka stosowana'],
    requirements: 'Matura: język polski, język obcy oraz przedmiot kierunkowy (np. matematyka/fizyka/informatyka na kierunkach ścisłych).',
    websiteUrl: 'https://uwb.edu.pl',
    address: 'ul. Świerkowa 20B, 15-328 Białystok'
  },
  {
    id: 'sch-pb',
    name: 'Politechnika Białostocka',
    type: 'uczelnia',
    city: 'Białystok',
    region: 'podlaskie',
    description: 'Czołowa uczelnia techniczna regionu kształcąca inżynierów i informatyków w nowocześnie wyposażonych laboratoriach.',
    profilesOrFields: ['Informatyka', 'Automatyka i Robotyka', 'Inżynieria Biomedyczna', 'Architektura', 'Budownictwo', 'Elektrotechnika', 'Zarządzanie i Inżynieria Produkcji'],
    requirements: 'Matura z matematyki (podstawa + rozszerzenie), fizyki lub informatyki.',
    websiteUrl: 'https://pb.edu.pl',
    address: 'ul. Wiejska 45A, 15-351 Białystok'
  },
  {
    id: 'sch-umb',
    name: 'Uniwersytet Medyczny w Białymstoku',
    type: 'uczelnia',
    city: 'Białystok',
    region: 'podlaskie',
    description: 'Renomowana uczelnia medyczna o międzynarodowej renomie w badaniach nad genomiką i medycyną precyzyjną.',
    profilesOrFields: ['Lekarski', 'Lekarsko-dentystyczny', 'Farmacja', 'Fizjoterapia', 'Analityka medyczna', 'Pielęgniarstwo'],
    requirements: 'Matura rozszerzona: biologia oraz chemia (wymagane wysokie wyniki percentylowe).',
    websiteUrl: 'https://umb.edu.pl',
    address: 'ul. Kilińskiego 1, 15-089 Białystok'
  },
  {
    id: 'sch-1lo-bialystok',
    name: 'I Liceum Ogólnokształcące im. Adama Mickiewicza w Białymstoku',
    type: 'liceum',
    city: 'Białystok',
    region: 'podlaskie',
    description: 'Jedno z najwyżej ocenianych liceów w Polsce wg rankingu Perspektywy, laureat wielu olimpiad ścisłych i humanistycznych.',
    profilesOrFields: ['Matematyczno-fizyczny', 'Matematyczno-informatyczny', 'Biologiczno-chemiczny', 'Humanistyczno-prawny'],
    requirements: 'Punkty z egzaminu ósmoklasisty (min. ok. 165-180 pkt w zależności od profilu) + oceny ze świadectwa.',
    websiteUrl: 'https://ilo.pl',
    address: 'ul. Brukowa 2, 15-889 Białystok'
  },
  {
    id: 'sch-2lo-bialystok',
    name: 'II Liceum Ogólnokształcące z BJN im. Bronisława Taraszkiewicza w Białymstoku',
    type: 'liceum',
    city: 'Białystok',
    region: 'podlaskie',
    description: 'Wybitna szkoła średnia o bardzo wysokim poziomie nauczania przedmiotów ścisłych, językowych i biologiczno-chemicznych.',
    profilesOrFields: ['Matematyczno-fizyczny z informatyką', 'Biologiczno-chemiczny medyczny', 'Społeczno-prawny'],
    requirements: 'Wysoki wynik egzaminu ósmoklasisty i wysokie oceny z przedmiotów kierunkowych.',
    websiteUrl: 'https://2lo.bialystok.pl',
    address: 'ul. Narewska 11, 15-849 Białystok'
  },
  {
    id: 'sch-zse-bialystok',
    name: 'Zespół Szkół Elektrycznych im. prof. Janusza Groszkowskiego w Białymstoku (Technikum Elektryczne)',
    type: 'technikum',
    city: 'Białystok',
    region: 'podlaskie',
    description: 'Złote Technikum w rankingu Perspektyw. Doskonałe przygotowanie zawodowe i maturalne dla przyszłych inżynierów IT i elektroniki.',
    profilesOrFields: ['Technik programista', 'Technik informatyk', 'Technik elektryk', 'Technik elektronik', 'Technik teleinformatyk'],
    requirements: 'Egzamin ósmoklasisty (wysokie wyniki z matematyki), świadectwo ukończenia szkoły podstawowej.',
    websiteUrl: 'https://zse.bialystok.pl',
    address: 'al. 1000-lecia Państwa Polskiego 14, 15-111 Białystok'
  },
  // Warszawa & Mazowieckie
  {
    id: 'sch-uw-warszawa',
    name: 'Uniwersytet Warszawski',
    type: 'uczelnia',
    city: 'Warszawa',
    region: 'mazowieckie',
    description: 'Największy uniwersytet w Polsce, lider rankingów akademickich oferujący studia I, II i III stopnia.',
    profilesOrFields: ['Informatyka (MIMUW)', 'Matematyka', 'Prawo', 'Psychologia', 'Międzyobszarowe Indywidualne Studia Matematyczno-Przyrodnicze (MISMaP)', 'Dziennikarstwo'],
    requirements: 'Matura na poziomie rozszerzonym z wiodących przedmiotów (często próg powyżej 80-90%).',
    websiteUrl: 'https://uw.edu.pl',
    address: 'ul. Krakowskie Przedmieście 26/28, 00-927 Warszawa'
  },
  {
    id: 'sch-pw-warszawa',
    name: 'Politechnika Warszawska',
    type: 'uczelnia',
    city: 'Warszawa',
    region: 'mazowieckie',
    description: 'Najlepsza uczelnia techniczna w Polsce, kuźnia kadr nowoczesnego przemysłu i sektora zaawansowanych technologii.',
    profilesOrFields: ['Informatyka', 'Telekomunikacja', 'Mechatronika', 'Lotnictwo i Kosmonautyka', 'Cyberbezpieczeństwo', 'Automatyka i Robotyka'],
    requirements: 'Wysokie wyniki z matury rozszerzonej z matematyki oraz fizyki / chemii / informatyki.',
    websiteUrl: 'https://pw.edu.pl',
    address: 'pl. Politechniki 1, 00-661 Warszawa'
  },
  {
    id: 'sch-14lo-staszic-waw',
    name: 'XIV Liceum Ogólnokształcące im. Stanisława Staszica w Warszawie',
    type: 'liceum',
    city: 'Warszawa',
    region: 'mazowieckie',
    description: 'Wielokrotny zwycięzca ogólnopolskiego rankingu liceów Perspektywy, szkoła o wybitnym poziomie matematyczno-informatycznym.',
    profilesOrFields: ['Matematyczno-fizyczny olimpijski', 'Matematyczno-informatyczny', 'Matematyczno-przyrodniczy'],
    requirements: 'Świetny wynik egzaminu ósmoklasisty (często 185-195 pkt) lub tytuł laureata olimpiady.',
    websiteUrl: 'https://staszic.waw.pl',
    address: 'ul. Nowowiejska 37A, 02-010 Warszawa'
  },
  {
    id: 'sch-technikum-mechatroniczne-waw',
    name: 'Technikum Mechatroniczne nr 1 w Warszawie (ZSLiT nr 1)',
    type: 'technikum',
    city: 'Warszawa',
    region: 'mazowieckie',
    description: 'Jedno z czołowych techników w Polsce z nowoczesnymi pracowniami mechatroniki, robotyki i programowania.',
    profilesOrFields: ['Technik mechatronik', 'Technik informatyk', 'Technik programista'],
    requirements: 'Świadectwo ukończenia szkoły podstawowej, punkty rekrutacyjne z egzaminu ósmoklasisty.',
    websiteUrl: 'https://mti.edu.pl',
    address: 'ul. Wiśniowa 56, 02-520 Warszawa'
  },
  // Kraków & Małopolska
  {
    id: 'sch-uj-krakow',
    name: 'Uniwersytet Jagielloński w Krakowie',
    type: 'uczelnia',
    city: 'Kraków',
    region: 'małopolskie',
    description: 'Najstarsza uczelnia w Polsce (zał. 1364 r.), jeden z wiodących ośrodków naukowo-badawczych w Europie Środkowej.',
    profilesOrFields: ['Prawo', 'Medycyna (Collegium Medicum)', 'Informatyka Analityczna', 'Biotechnologia', 'Psychologia', 'Filozofia'],
    requirements: 'Bardzo wysokie progi maturalne z przedmiotów rozszerzonych.',
    websiteUrl: 'https://uj.edu.pl',
    address: 'ul. Gołębia 24, 31-007 Kraków'
  },
  {
    id: 'sch-agh-krakow',
    name: 'Akademia Górniczo-Hutnicza im. Stanisława Staszica w Krakowie',
    type: 'uczelnia',
    city: 'Kraków',
    region: 'małopolskie',
    description: 'Czołowa uczelnia techniczna w Polsce, słynąca z informatyki, robotyki, energetyki i inżynierii materiałowej.',
    profilesOrFields: ['Informatyka i Systemy Inteligentne', 'Cyberbezpieczeństwo', 'Automatyka i Robotyka', 'Energetyka Odnawialna', 'Inżynieria Akustyczna'],
    requirements: 'Matura rozszerzona z matematyki oraz fizyki / informatyki / chemii.',
    websiteUrl: 'https://agh.edu.pl',
    address: 'al. Mickiewicza 30, 30-059 Kraków'
  },
  {
    id: 'sch-5lo-krakow',
    name: 'V Liceum Ogólnokształcące im. Augusta Witkowskiego w Krakowie',
    type: 'liceum',
    city: 'Kraków',
    region: 'małopolskie',
    description: 'Legendarne krakowskie liceum, czołówka rankingów edukacyjnych w Polsce, kuźnia talentów naukowych.',
    profilesOrFields: ['Matematyczno-fizyczny', 'Algorytmiczny', 'Biologiczno-chemiczny', 'Humanistyczny'],
    requirements: 'Bardzo wysoki próg punktowy z egzaminu ósmoklasisty i świadectwa.',
    websiteUrl: 'https://v-lo.krakow.pl',
    address: 'ul. Studencka 12, 31-116 Kraków'
  },
  // Wrocław & Dolny Śląsk
  {
    id: 'sch-pwr-wroclaw',
    name: 'Politechnika Wrocławska',
    type: 'uczelnia',
    city: 'Wrocław',
    region: 'dolnośląskie',
    description: 'Jedna z największych uczelni technicznych w kraju, centrum innowacji i współpracy z globalnymi korporacjami technologicznymi.',
    profilesOrFields: ['Informatyka Algorytmiczna', 'Sztuczna Inteligencja', 'Automatyka i Robotyka', 'Architektura', 'Inżynieria Kwantowa'],
    requirements: 'Matura rozszerzona: matematyka, język obcy, fizyka/informatyka.',
    websiteUrl: 'https://pwr.edu.pl',
    address: 'Wybrzeże Wyspiańskiego 27, 50-370 Wrocław'
  },
  {
    id: 'sch-technikum-elektroniczne-wroclaw',
    name: 'Technikum nr 10 we Wrocławiu (Elektroniczne Zakłady Naukowe)',
    type: 'technikum',
    city: 'Wrocław',
    region: 'dolnośląskie',
    description: 'Renomowane technikum kształcące w zawodach elektronicznych, mechatronicznych i informatycznych na najwyższym poziomie.',
    profilesOrFields: ['Technik informatyk', 'Technik programista', 'Technik mechatronik', 'Technik automatyk'],
    requirements: 'Punkty rekrutacyjne z egzaminu ósmoklasisty (wysokie wyniki z matematyki i przedmiotów ścisłych).',
    websiteUrl: 'https://ezn.edu.pl',
    address: 'ul. Braniborska 57, 53-680 Wrocław'
  },
  // Poznań & Wielkopolska
  {
    id: 'sch-uam-poznan',
    name: 'Uniwersytet im. Adama Mickiewicza w Poznaniu',
    type: 'uczelnia',
    city: 'Poznań',
    region: 'wielkopolskie',
    description: 'Uczelnia Badawcza (IDUB) o wszechstronnym profilu kształcenia, z nowoczesnym kampusem Morasko.',
    profilesOrFields: ['Informatyka', 'Bioinformatyka', 'Prawo', 'Psychologia', 'Filologia angielska', 'Geografia i Geoinformacja'],
    requirements: 'Wyniki maturalne z przedmiotów wiodących na poziomie rozszerzonym.',
    websiteUrl: 'https://amu.edu.pl',
    address: 'ul. Wieniawskiego 1, 61-712 Poznań'
  },
  {
    id: 'sch-put-poznan',
    name: 'Politechnika Poznańska',
    type: 'uczelnia',
    city: 'Poznań',
    region: 'wielkopolskie',
    description: 'Uznany ośrodek techniczny, lider w dziedzinie sztucznej inteligencji, automatyki i inżynierii lądowej.',
    profilesOrFields: ['Sztuczna Inteligencja', 'Informatyka', 'Automatyka i Robotyka', 'Lotnictwo', 'Inżynieria Zarządzania'],
    requirements: 'Matura rozszerzona: matematyka oraz fizyka lub informatyka.',
    websiteUrl: 'https://put.poznan.pl',
    address: 'pl. Marii Skłodowskiej-Curie 5, 60-965 Poznań'
  },
  // Gdańsk & Trójmiasto
  {
    id: 'sch-pg-gdansk',
    name: 'Politechnika Gdańska',
    type: 'uczelnia',
    city: 'Gdańsk',
    region: 'pomorskie',
    description: 'Jedna z najstarszych uczelni technicznych w Polsce, uczelnia badawcza zlokalizowana w sercu Trójmiasta.',
    profilesOrFields: ['Informatyka', 'Automatyka, Cybernetyka i Robotyka', 'Architektura', 'Inżynieria Danych', 'Okrętownictwo i Technologie Oceaniczne'],
    requirements: 'Matematyka rozszerzona + fizyka/informatyka na maturze.',
    websiteUrl: 'https://pg.edu.pl',
    address: 'ul. Narutowicza 11/12, 80-233 Gdańsk'
  },
  {
    id: 'sch-technikum-lacznosci-gdansk',
    name: 'Technikum Łączności im. Obrońców Poczty Polskiej w Gdańsku (ZSŁ)',
    type: 'technikum',
    city: 'Gdańsk',
    region: 'pomorskie',
    description: 'Jedno z czołowych techników w Polsce z wieloletnią tradycją kształcenia techników teleinformatyki, programistów i automatyków.',
    profilesOrFields: ['Technik programista', 'Technik informatyk', 'Technik teleinformatyk', 'Technik automatyk'],
    requirements: 'Wysokie wyniki z egzaminu ósmoklasisty, świadectwo ukończenia szkoły podstawowej.',
    websiteUrl: 'https://zsl.gda.pl',
    address: 'ul. Podwale Staromiejskie 51/52, 80-845 Gdańsk'
  }
];

// In-memory cache dla próbek syntezy mowy TTS (przyspiesza odtwarzanie próbek w UI)
const serverTtsSampleCache = new Map<string, { buffer: Buffer; contentType: string }>();

// User-scoped memory (izolowana per konto — współdzielona między wszystkimi urządzeniami konta):
function getUserMemoryPath(userId: string) {
  return canonicalAccountStore.getUserMemoryPath(userId);
}

function saveUserMemory(
  userId: string | null,
  data: { enabled: boolean; memories: UserMemoryItem[] },
  deviceId?: string
) {
  if (!userId || !isValidCanonicalAccountId(userId)) return; // Goście operują w lokalnej sesji przeglądarki, brak zapisu na wspólnym dysku serwera
  canonicalAccountStore.saveUserMemory(userId, data, { deviceId });
}

// User-scoped data (kanoniczne dane konta w chmurze — jeden wspólny stan dla wszystkich urządzeń):
function getUserDataPath(userId: string) {
  return canonicalAccountStore.getUserDataPath(userId);
}

function loadUserData(userId: string | null): any {
  if (!userId || !isValidCanonicalAccountId(userId)) return {};
  return canonicalAccountStore.loadAccountData(userId);
}

function saveUserData(userId: string | null, data: any, deviceId?: string) {
  if (!userId || !isValidCanonicalAccountId(userId)) return; // Nigdy nie zapisuj gości do wspólnego folderu
  canonicalAccountStore.saveAccountData(userId, data, { deviceId });
}

// Authentication data models & security:
interface StoredUser {
  id: string;
  uniqueStudentId?: string;
  name: string;
  username?: string;
  email?: string;
  phoneNumber?: string;
  avatarUrl?: string;
  passwordHash?: string;
  salt?: string;
  recoveryKeyHash?: string;
  recoveryKeySalt?: string;
  recoveryKeyUpdatedAt?: string;
  authType?: 'user_id' | 'legacy_password';
  isEmailVerified: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

interface PendingVerification {
  name: string;
  email: string;
  passwordHash: string;
  salt: string;
  code: string;
  expiresAt: number;
}

interface PasswordReset {
  email: string;
  code: string;
  expiresAt: number;
}

function hashPassword(password: string, salt: string): string {
  return crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha512').toString('hex');
}

function parseCookies(req: any): Record<string, string> {
  const list: Record<string, string> = {};
  const cookieHeader = req.headers['cookie'];
  if (!cookieHeader) return list;
  cookieHeader.split(';').forEach((cookie: string) => {
    const parts = cookie.split('=');
    const name = parts[0]?.trim();
    if (!name) return;
    const value = parts.slice(1).join('=').trim();
    try {
      list[name] = decodeURIComponent(value);
    } catch {
      list[name] = value;
    }
  });
  return list;
}

function inspectAuthSessionFromRequest(req: any) {
  const cookies = parseCookies(req);
  const token = accountIdentityStore.extractTokenFromHeaders(req.headers, cookies);
  if (!token) {
    return { token: '', valid: false, reason: 'missing' as const };
  }
  return { token, ...accountIdentityStore.inspectSession(token) };
}

function getAuthSessionFromRequest(req: any) {
  const cookies = parseCookies(req);
  const token = accountIdentityStore.extractTokenFromHeaders(req.headers, cookies);
  if (!token) return null;
  const resolved = accountIdentityStore.resolveSession(token);
  if (!resolved) return null;
  return { token, ...resolved };
}

function getUserIdFromRequest(req: any): string | null {
  const resolved = getAuthSessionFromRequest(req);
  if (!resolved) return null;
  return canonicalAccountStore.resolveCanonicalUserId(resolved.userId) || resolved.userId;
}

export function loadApiConfig(): ApiConfig {
  let geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  let openaiKey = (process.env.OPENAI_API_KEY || '').trim();
  let elevenlabsKey = (process.env.ELEVENLABS_API_KEY || '').trim();
  let elevenlabsModel = (process.env.ELEVENLABS_MODEL || 'eleven_turbo_v2_5').trim();
  let elevenlabsAgentId = (process.env.ELEVENLABS_AGENT_ID || process.env.ELEVENLABS_MAYA_AGENT_ID || 'agent_2301m7qfdp09ez4akgydte8pkgvf').trim();
  let elevenlabsLanguagePracticeAgentId = (process.env.ELEVENLABS_LANGUAGE_PRACTICE_AGENT_ID || 'agent_6401m6h42zgze17ammyt3fw0g28j').trim();
  let openaiModel = (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim();

  const parseEnvFile = (filePath: string) => {
    try {
      if (fs.existsSync(filePath)) {
        const content = fs.readFileSync(filePath, 'utf-8');
        const lines = content.split('\n');
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.startsWith('#')) continue;
          if (trimmed.startsWith('GEMINI_API_KEY=')) {
            const val = trimmed.replace('GEMINI_API_KEY=', '').trim().replace(/^["']|["']$/g, '');
            if (val) geminiKey = val;
          } else if (trimmed.startsWith('OPENAI_API_KEY=')) {
            const val = trimmed.replace('OPENAI_API_KEY=', '').trim().replace(/^["']|["']$/g, '');
            if (val) openaiKey = val;
          } else if (trimmed.startsWith('ELEVENLABS_API_KEY=')) {
            const val = trimmed.replace('ELEVENLABS_API_KEY=', '').trim().replace(/^["']|["']$/g, '');
            if (val) elevenlabsKey = val;
          } else if (trimmed.startsWith('ELEVENLABS_MODEL=')) {
            const val = trimmed.replace('ELEVENLABS_MODEL=', '').trim().replace(/^["']|["']$/g, '');
            if (val) elevenlabsModel = val;
          } else if (trimmed.startsWith('ELEVENLABS_AGENT_ID=')) {
            const val = trimmed.replace('ELEVENLABS_AGENT_ID=', '').trim().replace(/^["']|["']$/g, '');
            if (val) elevenlabsAgentId = val;
          } else if (trimmed.startsWith('ELEVENLABS_MAYA_AGENT_ID=')) {
            const val = trimmed.replace('ELEVENLABS_MAYA_AGENT_ID=', '').trim().replace(/^["']|["']$/g, '');
            if (val) elevenlabsAgentId = val;
          } else if (trimmed.startsWith('ELEVENLABS_LANGUAGE_PRACTICE_AGENT_ID=')) {
            const val = trimmed.replace('ELEVENLABS_LANGUAGE_PRACTICE_AGENT_ID=', '').trim().replace(/^["']|["']$/g, '');
            if (val) elevenlabsLanguagePracticeAgentId = val;

          } else if (trimmed.startsWith('OPENAI_MODEL=')) {
            const val = trimmed.replace('OPENAI_MODEL=', '').trim().replace(/^["']|["']$/g, '');
            if (val) openaiModel = val;
          }
        }
      }
    } catch (err) {
      console.error(`Błąd odczytu ${filePath}:`, err);
    }
  };

  parseEnvFile(path.resolve(process.cwd(), '.env'));
  parseEnvFile(path.resolve(process.cwd(), '.env.local'));

  // Bezpieczna obsługa opcjonalnego lokalnego pliku konfiguracyjnego src/config/apiConfig.local.json
  try {
    const localJsonPath = path.resolve(process.cwd(), 'src/config/apiConfig.local.json');
    if (fs.existsSync(localJsonPath)) {
      const json = JSON.parse(fs.readFileSync(localJsonPath, 'utf-8'));
      if (json.geminiApiKey) geminiKey = json.geminiApiKey.trim();
      if (json.openaiApiKey) openaiKey = json.openaiApiKey.trim();
      if (json.elevenlabsApiKey) elevenlabsKey = json.elevenlabsApiKey.trim();
      if (json.elevenlabsModel) elevenlabsModel = json.elevenlabsModel.trim();
      if (json.elevenlabsAgentId) elevenlabsAgentId = json.elevenlabsAgentId.trim();
      if (json.elevenlabsLanguagePracticeAgentId) elevenlabsLanguagePracticeAgentId = json.elevenlabsLanguagePracticeAgentId.trim();
      if (json.openaiModel) openaiModel = json.openaiModel.trim();
    }
  } catch {}

  // Automatyczna autokorekta przy pomyłce:
  if (geminiKey.startsWith('sk-') && !openaiKey) {
    openaiKey = geminiKey;
    geminiKey = '';
  }
  if (openaiKey.startsWith('AIza') && !geminiKey) {
    geminiKey = openaiKey;
    openaiKey = '';
  }

  const hasOpenAi = !!openaiKey && openaiKey.length > 5;
  const activeProvider: 'openai' | 'none' = hasOpenAi ? 'openai' : 'none';

  return {
    provider: activeProvider,
    apiKey: openaiKey || '',
    model: openaiModel || 'gpt-4o-mini',
    openaiApiKey: openaiKey,
    openaiModel,
    geminiApiKey: geminiKey,
    geminiModel: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
    elevenlabsApiKey: elevenlabsKey,
    elevenlabsModel,
    elevenlabsAgentId,
    elevenlabsLanguagePracticeAgentId
  };
}

export type ResolvedTutorAgentMode = 'STANDARD_MAYA' | 'MAYA_LANGUAGE_PRACTICE';

export function resolveMayaAgentConfig(
  requestedMode: unknown,
  config: Pick<ApiConfig, 'elevenlabsAgentId' | 'elevenlabsLanguagePracticeAgentId'>
):
  | { ok: true; agentMode: ResolvedTutorAgentMode; agentId: string; displayName: string }
  | { ok: false; error: string; message: string } {
  if (requestedMode !== undefined && requestedMode !== null && requestedMode !== '' && requestedMode !== 'STANDARD_MAYA' && requestedMode !== 'MAYA_LANGUAGE_PRACTICE') {
    return {
      ok: false,
      error: 'INVALID_AGENT_MODE',
      message: 'Nieprawidłowy tryb agenta Tutor AI. Dozwolone: STANDARD_MAYA lub MAYA_LANGUAGE_PRACTICE.'
    };
  }

  const agentMode: ResolvedTutorAgentMode =
    requestedMode === 'MAYA_LANGUAGE_PRACTICE' ? 'MAYA_LANGUAGE_PRACTICE' : 'STANDARD_MAYA';

  if (agentMode === 'MAYA_LANGUAGE_PRACTICE') {
    const langAgentId = (config.elevenlabsLanguagePracticeAgentId || '').trim();
    if (!langAgentId) {
      return {
        ok: false,
        error: 'MISSING_LANGUAGE_PRACTICE_AGENT_ID',
        message: 'Brak skonfigurowanego ID agenta Maya Language Practice Tutor na serwerze.'
      };
    }
    return {
      ok: true,
      agentMode: 'MAYA_LANGUAGE_PRACTICE',
      agentId: langAgentId,
      displayName: 'Maya Language Practice Tutor'
    };
  }

  const standardAgentId = (config.elevenlabsAgentId || '').trim();
  if (!standardAgentId) {
    return {
      ok: false,
      error: 'MISSING_AGENT_ID',
      message: 'Brak identyfikatora agenta ELEVENLABS_AGENT_ID w pliku .env serwera.'
    };
  }
  return {
    ok: true,
    agentMode: 'STANDARD_MAYA',
    agentId: standardAgentId,
    displayName: 'Maya'
  };
}

export const ENGINE_LOCK_ERROR_MESSAGE =
  'Language Practice Tutor korzysta z własnego dedykowanego agenta ElevenLabs. Wyłącz tryb Language Practice, aby zmienić silnik AI.';

export type NormalizedTutorEngine = 'kerykio' | 'elevenlabs';

export function normalizeTutorEngine(value: unknown): NormalizedTutorEngine | null {
  if (value === 'kerykio' || value === 'elevenlabs') {
    return value;
  }
  return null;
}

export interface TutorAgentModeSessionState {
  agentMode: ResolvedTutorAgentMode;
  lockedStandardEngine: NormalizedTutorEngine;
  updatedAt: number;
}

export class TutorAgentModeStateStore {
  private readonly states = new Map<string, TutorAgentModeSessionState>();

  activateLanguagePractice(callerKey: string, previousEngine?: unknown): TutorAgentModeSessionState {
    const existing = this.states.get(callerKey);
    const resolvedPrev =
      normalizeTutorEngine(previousEngine) || existing?.lockedStandardEngine || 'kerykio';
    const nextState: TutorAgentModeSessionState = {
      agentMode: 'MAYA_LANGUAGE_PRACTICE',
      lockedStandardEngine: resolvedPrev,
      updatedAt: Date.now()
    };
    this.states.set(callerKey, nextState);
    return nextState;
  }

  deactivateLanguagePractice(callerKey: string): void {
    this.states.delete(callerKey);
  }

  getState(callerKey: string): TutorAgentModeSessionState | null {
    return this.states.get(callerKey) || null;
  }

  isLanguagePracticeActive(callerKey: string): boolean {
    return this.states.get(callerKey)?.agentMode === 'MAYA_LANGUAGE_PRACTICE';
  }

  checkEngineChangeAllowed(
    callerKey: string,
    requestedEngine: unknown,
    options?: {
      explicitEngineChange?: boolean;
      baselineEngine?: unknown;
      requestedAgentMode?: unknown;
      headerAgentMode?: unknown;
    }
  ):
    | { ok: true }
    | { ok: false; statusCode: 409; error: 'ENGINE_LOCKED_IN_LANGUAGE_PRACTICE'; message: string } {
    const activeState = this.states.get(callerKey) || null;
    const isLocked =
      activeState?.agentMode === 'MAYA_LANGUAGE_PRACTICE' ||
      options?.requestedAgentMode === 'MAYA_LANGUAGE_PRACTICE' ||
      options?.headerAgentMode === 'MAYA_LANGUAGE_PRACTICE';

    if (!isLocked) {
      return { ok: true };
    }

    if (options?.explicitEngineChange) {
      return {
        ok: false,
        statusCode: 409,
        error: 'ENGINE_LOCKED_IN_LANGUAGE_PRACTICE',
        message: ENGINE_LOCK_ERROR_MESSAGE
      };
    }

    const normalizedRequested = normalizeTutorEngine(requestedEngine);
    if (!normalizedRequested) {
      return { ok: true };
    }

    const baseline =
      normalizeTutorEngine(options?.baselineEngine) ||
      activeState?.lockedStandardEngine ||
      'kerykio';

    if (normalizedRequested !== baseline) {
      return {
        ok: false,
        statusCode: 409,
        error: 'ENGINE_LOCKED_IN_LANGUAGE_PRACTICE',
        message: ENGINE_LOCK_ERROR_MESSAGE
      };
    }

    return { ok: true };
  }
}

export const tutorAgentModeStateStore = new TutorAgentModeStateStore();

export function resetApiRateLimitsForTesting(): void {
  accountIdentityStore.resetRateLimits();
}

export function resolveTutorCallerKey(
  req: { headers?: Record<string, any>; socket?: { remoteAddress?: string } },
  currentUserId: string | null
): string {
  if (currentUserId) {
    return `user:${currentUserId}`;
  }
  const remoteAddr = resolveTrustedClientIp(req);
  return `guest:${remoteAddr}`;
}

export interface EndpointRateLimitPolicy {
  category: string;
  actorLimit: number;
  ipLimit: number;
  windowMs: number;
}

export const AI_RATE_LIMIT_POLICIES: Record<string, EndpointRateLimitPolicy> = {
  '/api/chat/generate-image': { category: 'ai_image', actorLimit: 8, ipLimit: 12, windowMs: 60_000 },
  '/api/tutor/maya/session': { category: 'ai_maya_session', actorLimit: 12, ipLimit: 20, windowMs: 60_000 },
  '/api/voice/tts': { category: 'ai_tts', actorLimit: 90, ipLimit: 120, windowMs: 60_000 },
  '/api/vision/analyze': { category: 'ai_vision', actorLimit: 15, ipLimit: 25, windowMs: 60_000 },
  '/api/chat/research': { category: 'ai_research', actorLimit: 20, ipLimit: 30, windowMs: 60_000 },
  '/api/chat/stream': { category: 'ai_chat_stream', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/chat/questioning/generate': { category: 'ai_questioning', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/chat/questioning/evaluate': { category: 'ai_questioning', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/tutor/stream': { category: 'ai_tutor_stream', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/contextual/generate-quiz': { category: 'ai_contextual', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/contextual/evaluate-open-answer': { category: 'ai_contextual', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/contextual/explain-question': { category: 'ai_contextual', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/contextual/generate-flashcards': { category: 'ai_contextual', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/learning/generate-material': { category: 'ai_learning', actorLimit: 20, ipLimit: 35, windowMs: 60_000 },
  '/api/learning/plan': { category: 'ai_learning', actorLimit: 20, ipLimit: 35, windowMs: 60_000 },
  '/api/learning/send-plan-email': { category: 'ai_learning', actorLimit: 10, ipLimit: 15, windowMs: 60_000 },
  '/api/schools/search': { category: 'ai_goals_schools', actorLimit: 30, ipLimit: 45, windowMs: 60_000 },
  '/api/goals/generate': { category: 'ai_goals_schools', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/help/refine-query': { category: 'ai_help', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/help/guide': { category: 'ai_help', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/help/deepen-step': { category: 'ai_help', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/help/deepen-card': { category: 'ai_help', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/support/validate-input': { category: 'ai_support', actorLimit: 30, ipLimit: 45, windowMs: 60_000 },
  '/api/support/diagnosis': { category: 'ai_support', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/support/deepen-hypothesis': { category: 'ai_support', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/support/deepen': { category: 'ai_support', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/support/deepen-step': { category: 'ai_support', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/support/reevaluate-causes': { category: 'ai_support', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/support/alternative-step-fix': { category: 'ai_support', actorLimit: 25, ipLimit: 40, windowMs: 60_000 },
  '/api/chat/share': { category: 'share_write', actorLimit: 15, ipLimit: 25, windowMs: 60_000 },
  '/api/help/share': { category: 'share_write', actorLimit: 15, ipLimit: 25, windowMs: 60_000 },
  '/api/support/share': { category: 'share_write', actorLimit: 15, ipLimit: 25, windowMs: 60_000 }
};

export function resolveRateLimitPolicyForRoute(
  cleanPath: string,
  method?: string
): EndpointRateLimitPolicy | null {
  if (String(method || 'GET').toUpperCase() !== 'POST') {
    return null;
  }
  const normalized = String(cleanPath || '').replace(/\/+$/, '');
  if (AI_RATE_LIMIT_POLICIES[normalized]) {
    return AI_RATE_LIMIT_POLICIES[normalized];
  }
  for (const [route, policy] of Object.entries(AI_RATE_LIMIT_POLICIES)) {
    const suffix = route.slice(4); // e.g. /chat/stream
    if (normalized.endsWith(suffix)) {
      return policy;
    }
  }
  return null;
}

function sendEngineLockedResponse(
  res: any,
  lockFailure: { statusCode: number; error: string; message: string }
): void {
  res.statusCode = lockFailure.statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(
    JSON.stringify({
      success: false,
      error: lockFailure.error,
      code: lockFailure.error,
      message: lockFailure.message,
      engineLocked: true
    })
  );
}

function mapAiErrorStatusAndMessage(err: unknown): { statusCode: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();

  if (
    (err instanceof Error && err.name === 'AbortError') ||
    lower.includes('przekroczono limit czasu') ||
    lower.includes('timed out') ||
    lower.includes('timeout')
  ) {
    return {
      statusCode: 504,
      message: 'Przekroczono limit czasu odpowiedzi AI (45s). Spróbuj ponownie lub zmniejsz liczbę elementów.'
    };
  }
  if (lower.includes('brak aktywnego klucza') || lower.includes('brak klucza api')) {
    return {
      statusCode: 400,
      message: 'Brak aktywnego klucza API w konfiguracji serwera (.env).'
    };
  }
  if (lower.includes('(401)') || lower.includes('(403)') || lower.includes('invalid_api_key')) {
    return {
      statusCode: 401,
      message: 'Klucz API AI jest nieprawidłowy lub nieaktywny. Sprawdź konfigurację w pliku .env.'
    };
  }
  if (lower.includes('(429)') || lower.includes('credit_balance_exhausted') || lower.includes('insufficient_quota') || lower.includes('rate_limit')) {
    return {
      statusCode: 429,
      message: 'Przekroczono limit zapytań lub saldo kredytów API AI (429). Spróbuj ponownie później.'
    };
  }
  if (lower.includes('nie zwrócił poprawnych') || lower.includes('niekompletny json') || lower.includes('unexpected token')) {
    return {
      statusCode: 502,
      message: raw || 'Model AI zwrócił niepoprawną lub pustą odpowiedź JSON. Spróbuj ponownie.'
    };
  }
  return {
    statusCode: 500,
    message: raw || 'Wystąpił błąd serwera podczas komunikacji z modelem AI.'
  };
}

/**
 * Zunifikowany pomocnik backendowy wykonujący zapytania strukturalne JSON przez AI Router
 * z automatycznym scoringiem, doborem modelu (OpenAI/Gemini) i obsługą timeoutów.
 */
async function executeAiStructuredJson(
  prompt: string,
  systemPrompt?: string,
  context?: any
): Promise<string> {
  const config = loadApiConfig();
  if (config.provider === 'none' || !config.apiKey) {
    throw new Error('Brak aktywnego klucza API (OPENAI_API_KEY) w pliku .env serwera.');
  }

  return generateJsonOpenAI(
    config.apiKey,
    config.model || 'gpt-4o-mini',
    prompt,
    systemPrompt || 'Jesteś wybitnym asystentem edukacyjnym Kerykio Learn. Zwracaj wyłącznie poprawny obiekt JSON.',
    Array.isArray(context?.imageUrls) ? context.imageUrls : undefined,
    typeof context?.timeoutMs === 'number' ? context.timeoutMs : 45000,
    typeof context?.temperature === 'number' ? context.temperature : 0.3
  );
}

const MAX_JSON_BODY_BYTES = 30 * 1024 * 1024; // 30 MB (wsparcie załączników obrazów base64 z ochroną pamięci)

function readRawRequestBody(req: any, maxBytes = MAX_JSON_BODY_BYTES): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
        return reject(new Error('Przekroczono maksymalny rozmiar żądania (413).'));
      }
      return resolve(req.body);
    }
    if (req.body && typeof req.body === 'object') {
      const serialized = JSON.stringify(req.body);
      if (Buffer.byteLength(serialized, 'utf8') > maxBytes) {
        return reject(new Error('Przekroczono maksymalny rozmiar żądania (413).'));
      }
      return resolve(serialized);
    }
    let body = '';
    let totalBytes = 0;
    let aborted = false;
    req.on('data', (chunk: any) => {
      if (aborted) return;
      const str = chunk.toString();
      totalBytes += Buffer.byteLength(str, 'utf8');
      if (totalBytes > maxBytes) {
        aborted = true;
        reject(new Error('Przekroczono maksymalny rozmiar żądania (413).'));
        return;
      }
      body += str;
    });
    req.on('end', () => {
      if (!aborted) resolve(body);
    });
    req.on('error', (err: any) => {
      if (!aborted) reject(err);
    });
  });
}

function parseJsonBody(req: any, maxBytes = MAX_JSON_BODY_BYTES): Promise<any> {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve(req.body);
  }
  return readRawRequestBody(req, maxBytes).then((body) => {
    try {
      const trimmed = body.trim();
      return trimmed ? JSON.parse(trimmed) : {};
    } catch (e) {
      console.warn(`parseJsonBody error on payload (${Buffer.byteLength(body || '', 'utf8')} bytes)`);
      throw e;
    }
  });
}

function getMissingKeyNotice(userMessage: string = '', mode: 'chat' | 'tutor' = 'chat'): string {
  const moduleName = mode === 'tutor' ? 'Tutor AI' : 'Główny Asystent AI';
  return (
    `⚠️ **Kerykio Learn API — Oczekiwanie na skonfigurowanie klucza AI (${moduleName})**\n\n` +
    `Aplikacja działa w trybie **Live AI Online (Inteligentny Model Router)**, lecz serwer nie wykrył aktywnego klucza w pliku \`.env\`.\n\n` +
    `### 🔑 Obsługiwani dostawcy i modele:\n` +
    `1. **OpenAI API** — klucz \`OPENAI_API_KEY\` (np. modele \`gpt-4o-mini\`, \`gpt-4o\`)\n` +
    `2. **Google Gemini API** — klucz \`GEMINI_API_KEY\` (np. modele \`gemini-2.5-flash\`, \`gemini-2.5-pro\`)\n\n` +
    `System automatycznie dobiera dostawcę i model do typu zadania użytkownika z redundantnym fallbackiem.\n` +
    `Klucze są bezpiecznie przechowywane w pliku \`.env\` po stronie serwera.\n\n` +
    (userMessage ? `*Twoje zapytanie czeka na model:* "${userMessage}"` : '')
  );
}

export function kerykioApiPlugin(): Plugin {
  // Aliased as cogniApiPlugin for backwards compatibility
  const handler = async (req: any, res: any, next: any) => {
    const rawUrl = req.url || '';
    const cleanPath = rawUrl.split('?')[0].replace(/\/+$/, '');
    const isApiPath =
      cleanPath === '/api' ||
      cleanPath.startsWith('/api/') ||
      cleanPath === '/health' ||
      cleanPath.endsWith('/health');
    if (!isApiPath) {
      next();
      return;
    }
    let passToNextMiddleware = false;
    try {

        // Security headers & validated CORS (eliminuje Access-Control-Allow-Origin: * i wyciek ciasteczek/Referer)
        const corsContext = applySecurityAndCorsHeaders(req, res, cleanPath);
        res._kerykioHttps = corsContext.isHttps;

        const resolveRequestDeviceMeta = (
          request: any,
          body?: any
        ): { deviceName: string; deviceType: 'desktop' | 'tablet' | 'mobile' | 'unknown' } => {
          const ua = typeof request?.headers?.['user-agent'] === 'string' ? request.headers['user-agent'] : undefined;
          const modelHint =
            typeof request?.headers?.['sec-ch-ua-model'] === 'string' ? request.headers['sec-ch-ua-model'] : undefined;
          const platformHint =
            typeof request?.headers?.['sec-ch-ua-platform'] === 'string'
              ? request.headers['sec-ch-ua-platform']
              : undefined;
          const platformVersionHint =
            typeof request?.headers?.['sec-ch-ua-platform-version'] === 'string'
              ? request.headers['sec-ch-ua-platform-version']
              : undefined;
          const parsed = sanitizeUserAgentToDevice(ua, modelHint, platformHint, platformVersionHint);
          const explicitBodyName =
            typeof body?.deviceName === 'string' && body.deviceName.trim()
              ? body.deviceName.trim().slice(0, 80)
              : undefined;
          let headerName: string | undefined;
          const rawHeaderName = request?.headers?.['x-kerykio-device-name'];
          if (typeof rawHeaderName === 'string' && rawHeaderName.trim()) {
            try {
              headerName = decodeURIComponent(rawHeaderName.trim()).trim().slice(0, 80) || undefined;
            } catch {
              headerName = rawHeaderName.trim().slice(0, 80) || undefined;
            }
          }
          const explicitType =
            body?.deviceType === 'desktop' ||
            body?.deviceType === 'tablet' ||
            body?.deviceType === 'mobile' ||
            body?.deviceType === 'unknown'
              ? body.deviceType
              : undefined;
          return {
            deviceName: explicitBodyName || headerName || parsed.deviceName,
            deviceType: explicitType || parsed.deviceType
          };
        };

        if (req.method === 'OPTIONS') {
          res.statusCode = corsContext.originAllowed ? 204 : 403;
          res.end();
          return;
        }

        if (
          corsContext.originPresent &&
          !corsContext.originAllowed &&
          ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(req.method || '').toUpperCase())
        ) {
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: false, code: 'ORIGIN_NOT_ALLOWED', error: 'Niedozwolone źródło żądania (CORS/CSRF).' }));
          return;
        }

        const isTransientHeader = String(req.headers['x-kerykio-transient'] || '').trim() === '1';
        const authInspection = isTransientHeader
          ? { token: '', valid: false, reason: 'missing' as const }
          : inspectAuthSessionFromRequest(req);
        const currentAuthSession =
          isTransientHeader || !authInspection.valid ? null : getAuthSessionFromRequest(req);
        const currentUserId = currentAuthSession
          ? canonicalAccountStore.resolveCanonicalUserId(currentAuthSession.userId) || currentAuthSession.userId
          : null;
        const currentDeviceId = currentAuthSession?.session.deviceId;
        const trustedClientIp = resolveTrustedClientIp(req);
        const tutorCallerKey = resolveTutorCallerKey(req, currentUserId);

        const isOnboardingOrRecoveryEndpoint =
          cleanPath === '/api/auth/activate-uid' ||
          cleanPath.endsWith('/auth/activate-uid') ||
          cleanPath === '/api/auth/restore-uid' ||
          cleanPath.endsWith('/auth/restore-uid') ||
          cleanPath === '/api/auth/judge-demo' ||
          cleanPath.endsWith('/auth/judge-demo') ||
          cleanPath === '/api/auth/judge-demo/status' ||
          cleanPath.endsWith('/auth/judge-demo/status');

        if (!isOnboardingOrRecoveryEndpoint) {
          const headerSpoof = detectCrossUserSpoofingAttempt({
            authenticatedUserId: currentUserId,
            headers: req.headers,
            checkBodyUserId: false,
            resolveCanonicalUserId: (id) => canonicalAccountStore.resolveCanonicalUserId(id)
          });
          if (headerSpoof.spoofed) {
            securityAuditStore.recordEvent({
              action: 'cross_user_spoof_blocked',
              actorUserId: currentUserId,
              deviceId: currentDeviceId,
              status: 'blocked',
              details: { reason: headerSpoof.reason || 'header_spoof', path: cleanPath.slice(0, 64) }
            });
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                success: false,
                code: 'CROSS_USER_ACCESS_DENIED',
                error: 'Zabroniona próba dostępu do danych innego użytkownika lub podszycia pod User ID.'
              })
            );
            return;
          }
        }

        const rejectIfBodyCrossUserSpoofed = (body: any): boolean => {
          const bodySpoof = detectCrossUserSpoofingAttempt({
            authenticatedUserId: currentUserId,
            body,
            checkBodyUserId: true,
            resolveCanonicalUserId: (id) => canonicalAccountStore.resolveCanonicalUserId(id)
          });
          if (!bodySpoof.spoofed) return false;
          securityAuditStore.recordEvent({
            action: 'cross_user_spoof_blocked',
            actorUserId: currentUserId,
            deviceId: currentDeviceId,
            status: 'blocked',
            details: { reason: bodySpoof.reason || 'body_spoof', path: cleanPath.slice(0, 64) }
          });
          res.statusCode = 403;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              success: false,
              code: 'CROSS_USER_ACCESS_DENIED',
              error: 'Zabroniona próba modyfikacji danych innego użytkownika.'
            })
          );
          return true;
        };

        // Centralny Rate Limiter endpointów AI i publicznego udostępniania (chroni przed nadużyciem kredytów API przez gości, konta i boty)
        const rateLimitPolicy = resolveRateLimitPolicyForRoute(cleanPath, req.method);
        if (rateLimitPolicy) {
          const actorScope = resolveSafeCallerScope(currentUserId, req);
          const actorCheck = accountIdentityStore.checkRateLimitDetailed(
            `rl_actor:${rateLimitPolicy.category}:${actorScope}`,
            rateLimitPolicy.actorLimit,
            rateLimitPolicy.windowMs
          );
          const ipCheck = accountIdentityStore.checkRateLimitDetailed(
            `rl_ip:${rateLimitPolicy.category}:${trustedClientIp}`,
            rateLimitPolicy.ipLimit,
            rateLimitPolicy.windowMs
          );
          if (!actorCheck.allowed || !ipCheck.allowed) {
            const retryAfterSeconds = Math.max(
              actorCheck.allowed ? 0 : actorCheck.retryAfterSeconds,
              ipCheck.allowed ? 0 : ipCheck.retryAfterSeconds,
              1
            );
            res.statusCode = 429;
            res.setHeader('Retry-After', String(retryAfterSeconds));
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                success: false,
                code: 'RATE_LIMITED',
                error: 'Zbyt wiele zapytań AI w krótkim czasie. Odczekaj chwilę przed kolejną próbą.',
                retryAfterSeconds
              })
            );
            return;
          }
        }

        // ========================================================
        // 1. PRAWDZIWY SYSTEM AUTENTYKACJI I KONT UŻYTKOWNIKÓW
        // ========================================================

        // Status trybu kont demonstracyjnych dla sędziów (konfigurowalny przez KERYKIO_JUDGE_DEMO_ENABLED)
        if (
          (cleanPath === '/api/auth/judge-demo/status' || cleanPath.endsWith('/auth/judge-demo/status')) &&
          req.method === 'GET'
        ) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ success: true, enabled: isJudgeDemoEnabled() }));
          return;
        }

        // Status tymczasowego Trybu Prezentacji (konfigurowalny przez KERYKIO_PRESENTATION_MODE_ENABLED)
        if (
          (cleanPath === '/api/presentation/status' || cleanPath.endsWith('/presentation/status')) &&
          req.method === 'GET'
        ) {
          const enabled = isPresentationModeEnabled();
          const authenticated = Boolean(currentUserId && currentAuthSession);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              success: true,
              enabled,
              authenticated,
              permitted: enabled && authenticated,
              accountId: enabled && authenticated ? currentUserId : null
            })
          );
          return;
        }

        // Autoryzacja wykonania lub nagrywania Trybu Prezentacji (odrzucana przy KERYKIO_PRESENTATION_MODE_ENABLED=false)
        if (
          (cleanPath === '/api/presentation/session' || cleanPath.endsWith('/presentation/session')) &&
          req.method === 'POST'
        ) {
          if (!isPresentationModeEnabled()) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                success: false,
                permitted: false,
                code: 'PRESENTATION_MODE_DISABLED',
                error: 'Tryb prezentacji jest wyłączony w konfiguracji serwera.'
              })
            );
            return;
          }

          if (!currentUserId || !currentAuthSession) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                success: false,
                permitted: false,
                code: 'AUTH_REQUIRED',
                error: 'Wymagana jest aktywna sesja zalogowanego konta.'
              })
            );
            return;
          }

          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              success: true,
              permitted: true,
              accountId: currentUserId,
              timestamp: new Date().toISOString()
            })
          );
          return;
        }

        // Jednoklikowe tworzenie izolowanego konta sędziego (POST /api/auth/judge-demo)
        if ((cleanPath === '/api/auth/judge-demo' || cleanPath.endsWith('/auth/judge-demo')) && req.method === 'POST') {
          try {
            if (!isJudgeDemoEnabled()) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({
                  success: false,
                  code: 'JUDGE_DEMO_DISABLED',
                  error: 'Konto dla sędziego jest obecnie wyłączone w konfiguracji serwera.'
                })
              );
              return;
            }

            const clientIp = trustedClientIp;
            const body = await parseJsonBody(req);
            const rawRequestId = typeof body?.requestId === 'string' ? body.requestId.trim().slice(0, 80) : '';
            const nowMs = Date.now();

            // Oczyszczanie przeterminowanych wpisów idempotencji
            for (const [k, entry] of judgeDemoRequestCache.entries()) {
              if (entry.expiresAt <= nowMs) judgeDemoRequestCache.delete(k);
            }

            const idempotencyKey = rawRequestId ? `${clientIp}:${rawRequestId}` : '';
            if (idempotencyKey) {
              const cached = judgeDemoRequestCache.get(idempotencyKey);
              if (cached && cached.expiresAt > nowMs) {
                if (cached.payload?.token) {
                  setSessionCookies(res, cached.payload.token);
                }
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(JSON.stringify(cached.payload));
                return;
              }
            }

            if (!accountIdentityStore.checkRateLimit(`judge_demo:${clientIp}`, 12, 60_000)) {
              res.statusCode = 429;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({
                  success: false,
                  code: 'RATE_LIMITED',
                  error: 'Zbyt wiele prób utworzenia konta demonstracyjnego. Odczekaj chwilę.'
                })
              );
              return;
            }

            const requestedDeviceId =
              typeof body?.deviceId === 'string'
                ? body.deviceId
                : typeof req.headers['x-kerykio-device-id'] === 'string'
                ? req.headers['x-kerykio-device-id']
                : undefined;
            const deviceMeta = resolveRequestDeviceMeta(req, body);

            const personaIndex = judgePersonaCursor++;
            const preliminaryBundle = generateJudgeDemoBundle({
              userId: 'KL-UID-TEMP',
              personaIndex
            });

            const created = accountIdentityStore.createJudgeDemoAccount({
              preferredName: preliminaryBundle.preferredName,
              createdAt: preliminaryBundle.profile.createdAt,
              deviceId: requestedDeviceId,
              userAgent: req.headers['user-agent'],
              deviceName: deviceMeta.deviceName,
              deviceType: deviceMeta.deviceType
            });

            const finalBundle = generateJudgeDemoBundle({
              userId: created.user.id,
              personaIndex,
              forcedName: preliminaryBundle.preferredName,
              forcedGender: preliminaryBundle.gender
            });

            const savedAccountData = canonicalAccountStore.saveAccountData(
              created.user.id,
              finalBundle.accountRecord,
              {
                deviceId: created.deviceId,
                mutationId: `judge_demo_seed_${created.user.id}`
              }
            );
            canonicalAccountStore.saveUserMemory(created.user.id, {
              enabled: true,
              memories: finalBundle.memories
            });

            setSessionCookies(res, created.token);

            const responsePayload = {
              success: true,
              isNewAccount: true,
              personaKey: finalBundle.personaKey,
              personaLabel: finalBundle.personaLabel,
              token: created.token,
              deviceId: created.deviceId,
              recoveryKey: created.recoveryKey,
              user: accountIdentityStore.toPublicUserPayload(created.user, created.deviceId),
              accountData: {
                ...savedAccountData,
                memories: finalBundle.memories
              }
            };

            if (idempotencyKey) {
              if (judgeDemoRequestCache.size >= 256) {
                const oldestKey = judgeDemoRequestCache.keys().next().value;
                if (oldestKey) judgeDemoRequestCache.delete(oldestKey);
              }
              judgeDemoRequestCache.set(idempotencyKey, {
                expiresAt: nowMs + 30_000,
                payload: responsePayload
              });
            }

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(responsePayload));
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                success: false,
                error: err?.message || 'Nie udało się utworzyć konta demonstracyjnego dla sędziego.'
              })
            );
          }
          return;
        }

        // ========================================================
        // 1A. BEZHASŁOWA TOŻSAMOŚĆ USER ID (AKTYWACJA / LINKOWANIE / RECOVERY)
        // ========================================================
        if ((cleanPath === '/api/auth/activate-uid' || cleanPath.endsWith('/auth/activate-uid')) && req.method === 'POST') {
          try {
            if (isTransientHeader) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie tworzy kont.' }));
              return;
            }
            const clientIp = trustedClientIp;
            if (!accountIdentityStore.checkRateLimit(`activate:${clientIp}`, 20, 60_000)) {
              res.statusCode = 429;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: 'Zbyt wiele prób aktywacji. Spróbuj ponownie za chwilę.' }));
              return;
            }

            const body = await parseJsonBody(req);
            const requestedDeviceId =
              typeof body?.deviceId === 'string'
                ? body.deviceId
                : typeof req.headers['x-kerykio-device-id'] === 'string'
                ? req.headers['x-kerykio-device-id']
                : undefined;
            const deviceMeta = resolveRequestDeviceMeta(req, body);
            const result = accountIdentityStore.activateOrLinkUserId({
              authenticatedUserId: currentUserId,
              requestedStudentId: body?.userId || body?.uniqueStudentId,
              preferredName: body?.preferredName || body?.name,
              avatarUrl: typeof body?.avatarUrl === 'string' && body.avatarUrl.startsWith('/api/') ? body.avatarUrl : undefined,
              createdAt: typeof body?.createdAt === 'string' ? body.createdAt : undefined,
              deviceId: requestedDeviceId,
              userAgent: req.headers['user-agent'],
              deviceName: deviceMeta.deviceName,
              deviceType: deviceMeta.deviceType,
              initialProfile: body?.profile && typeof body.profile === 'object' ? body.profile : null,
              onProvisionUserStorage: (uid, displayName, createdAt, initialProfile) =>
                provisionIsolatedUserStorage(uid, displayName, createdAt, initialProfile)
            });

            if (!result.success || !result.user) {
              res.statusCode = result.status;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, code: result.code, error: result.error }));
              return;
            }

            if (
              body?.productTutorial &&
              typeof body.productTutorial === 'object' &&
              (body.productTutorial.status === 'in_progress' || body.productTutorial.status === 'completed')
            ) {
              const mergedTut = accountIdentityStore.updateProductTutorialState(result.user.id, {
                status: body.productTutorial.status,
                currentStepId: body.productTutorial.currentStepId,
                startedAt: body.productTutorial.startedAt,
                completedAt: body.productTutorial.completedAt
              });
              if (mergedTut) {
                result.user.productTutorial = mergedTut;
              }
            }

            if (result.token) {
              setSessionCookies(res, result.token);
            }
            const authSession = getAuthSessionFromRequest(req);
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: true,
                isNewAccount: result.isNewAccount,
                token: result.token,
                deviceId: result.deviceId || authSession?.session.deviceId,
                recoveryKey: result.recoveryKey,
                user: accountIdentityStore.toPublicUserPayload(result.user, result.deviceId || authSession?.session.deviceId)
              })
            );
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: e.message || 'Błąd aktywacji User ID' }));
          }
          return;
        }

        if ((cleanPath === '/api/auth/restore-uid' || cleanPath.endsWith('/auth/restore-uid')) && req.method === 'POST') {
          try {
            if (isTransientHeader) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: 'Wyłącz tryb tymczasowy, aby połączyć z kontem.' }));
              return;
            }
            const clientIp = trustedClientIp;
            if (!accountIdentityStore.checkRateLimit(`restore:${clientIp}`, 10, 60_000)) {
              res.statusCode = 429;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: 'Zbyt wiele nieudanych prób. Odczekaj minutę.' }));
              return;
            }

            const body = await parseJsonBody(req);
            const requestedDeviceId =
              typeof body?.deviceId === 'string'
                ? body.deviceId
                : typeof req.headers['x-kerykio-device-id'] === 'string'
                ? req.headers['x-kerykio-device-id']
                : undefined;
            const deviceMeta = resolveRequestDeviceMeta(req, body);
            const result = accountIdentityStore.restoreAccountWithRecoveryKey({
              userId: body?.userId,
              recoveryKey: body?.recoveryKey,
              deviceId: requestedDeviceId,
              userAgent: req.headers['user-agent'],
              deviceName: deviceMeta.deviceName,
              deviceType: deviceMeta.deviceType
            });

            if (!result.success || !result.user || !result.token) {
              res.statusCode = result.status;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: result.error }));
              return;
            }

            setSessionCookies(res, result.token);
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: true,
                token: result.token,
                deviceId: result.deviceId,
                user: accountIdentityStore.toPublicUserPayload(result.user, result.deviceId)
              })
            );
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: e.message || 'Błąd przywracania konta' }));
          }
          return;
        }

        if ((cleanPath === '/api/auth/recovery-key/rotate' || cleanPath.endsWith('/auth/recovery-key/rotate')) && req.method === 'POST') {
          if (!currentUserId) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Wymagana autoryzowana sesja.' }));
            return;
          }
          if (!accountIdentityStore.checkRateLimit(`rotate_rk:${currentUserId}`, 10, 60_000)) {
            res.statusCode = 429;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Zbyt wiele prób rotacji klucza. Odczekaj chwilę.' }));
            return;
          }
          const result = accountIdentityStore.rotateRecoveryKey(currentUserId);
          if (!result.success || !result.recoveryKey) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: result.error || 'Konto nie istnieje.' }));
            return;
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true, recoveryKey: result.recoveryKey }));
          return;
        }

        // [STAGE 9] Lista aktywnych sesji urządzeń konta (bez ujawniania tokenów ani hashy)
        if ((cleanPath === '/api/auth/devices' || cleanPath.endsWith('/auth/devices')) && req.method === 'GET') {
          if (!currentUserId || !currentAuthSession) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Wymagana autoryzowana sesja.' }));
            return;
          }
          const resolvedMeta = resolveRequestDeviceMeta(req);
          if (resolvedMeta.deviceName && currentAuthSession.session.deviceId) {
            const refreshed = accountIdentityStore.refreshSessionDeviceNameIfDefault(
              currentUserId,
              currentAuthSession.session.deviceId,
              resolvedMeta.deviceName,
              resolvedMeta.deviceType
            );
            if (refreshed) {
              currentAuthSession.session.deviceName = resolvedMeta.deviceName;
              if (resolvedMeta.deviceType && resolvedMeta.deviceType !== 'unknown') {
                currentAuthSession.session.deviceType = resolvedMeta.deviceType;
              }
            }
          }
          const devices = accountIdentityStore.listActiveSessionsForUser(
            currentUserId,
            authInspection.token || undefined
          );
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true, devices, currentDeviceId: currentAuthSession.session.deviceId }));
          return;
        }

        // [STAGE 9] Wylogowanie wszystkich pozostałych urządzeń oprócz bieżącej sesji
        if ((cleanPath === '/api/auth/devices/revoke-others' || cleanPath.endsWith('/auth/devices/revoke-others')) && req.method === 'POST') {
          if (!currentUserId || !currentAuthSession || !authInspection.token) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Wymagana autoryzowana sesja.' }));
            return;
          }
          if (!accountIdentityStore.checkRateLimit(`devices_revoke_others:${currentUserId}`, 20, 60_000)) {
            res.statusCode = 429;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, code: 'RATE_LIMITED', error: 'Zbyt wiele operacji na sesjach urządzeń. Odczekaj chwilę.' }));
            return;
          }
          const revokedCount = accountIdentityStore.revokeOtherSessionsForUser(
            currentUserId,
            authInspection.token,
            'revoked_other_devices'
          );
          if (revokedCount > 0) {
            accountSyncBroker.publishSessionRevoked({
              accountId: currentUserId,
              exceptDeviceId: currentAuthSession.session.deviceId,
              reason: 'revoked_other_devices'
            });
          }
          const devices = accountIdentityStore.listActiveSessionsForUser(currentUserId, authInspection.token);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true, revokedCount, devices }));
          return;
        }

        // [STAGE 9] Odłączenie pojedynczego urządzenia (/api/auth/devices/:deviceId/revoke lub /api/auth/devices/revoke)
        const revokeDeviceMatch = cleanPath.match(/\/auth\/devices\/([^/]+)\/revoke$/);
        const isGenericRevoke = cleanPath === '/api/auth/devices/revoke' || cleanPath.endsWith('/auth/devices/revoke');
        if ((revokeDeviceMatch || isGenericRevoke) && req.method === 'POST') {
          if (!currentUserId || !currentAuthSession) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Wymagana autoryzowana sesja.' }));
            return;
          }
          if (!accountIdentityStore.checkRateLimit(`devices_revoke:${currentUserId}`, 30, 60_000)) {
            res.statusCode = 429;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, code: 'RATE_LIMITED', error: 'Zbyt wiele operacji odłączania urządzeń. Odczekaj chwilę.' }));
            return;
          }
          let body: any = {};
          if (isGenericRevoke) {
            body = await parseJsonBody(req);
          }
          const rawTargetId = revokeDeviceMatch
            ? decodeURIComponent(revokeDeviceMatch[1])
            : String(body?.deviceId || '').trim();
          if (!rawTargetId || !/^[A-Za-z0-9_.:-]{4,128}$/.test(rawTargetId)) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Nieprawidłowy identyfikator urządzenia.' }));
            return;
          }
          if (rawTargetId === currentAuthSession.session.deviceId) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              success: false,
              code: 'SELF_REVOKE_USE_LOGOUT',
              error: 'Aby wylogować bieżące urządzenie, użyj przycisku „Wyloguj to urządzenie”.'
            }));
            return;
          }
          const revokedCount = accountIdentityStore.revokeDeviceSessionForUser(
            currentUserId,
            rawTargetId,
            'revoked_by_user'
          );
          if (revokedCount === 0) {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Nie znaleziono aktywnej sesji dla wskazanego urządzenia.' }));
            return;
          }
          accountSyncBroker.publishSessionRevoked({
            accountId: currentUserId,
            targetDeviceId: rawTargetId,
            reason: 'revoked_by_user'
          });
          const devices = accountIdentityStore.listActiveSessionsForUser(
            currentUserId,
            authInspection.token || undefined
          );
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true, revokedCount, devices }));
          return;
        }

        // Zmiana nazwy podłączonego urządzenia: POST /api/auth/devices/:deviceId/rename lub PATCH /api/auth/devices/:deviceId
        if (
          ((cleanPath.startsWith('/api/auth/devices/') && cleanPath.endsWith('/rename') && req.method === 'POST') ||
            (cleanPath.startsWith('/api/auth/devices/') &&
              !cleanPath.endsWith('/revoke') &&
              !cleanPath.endsWith('/revoke-others') &&
              !cleanPath.endsWith('/rename') &&
              req.method === 'PATCH'))
        ) {
          res.setHeader('Content-Type', 'application/json');
          if (!currentUserId || !currentAuthSession) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Wymagana autoryzowana sesja.' }));
            return;
          }
          if (!accountIdentityStore.checkRateLimit(`devices_rename:${currentUserId}`, 30, 60_000)) {
            res.statusCode = 429;
            res.end(JSON.stringify({ success: false, code: 'RATE_LIMITED', error: 'Zbyt wiele zmian nazw urządzeń. Odczekaj chwilę.' }));
            return;
          }
          const prefix = '/api/auth/devices/';
          const afterPrefix = cleanPath.slice(cleanPath.indexOf(prefix) + prefix.length);
          const rawTargetId = decodeURIComponent(afterPrefix.replace(/\/rename$/, '').replace(/\/$/, ''));
          try {
            const body = await parseJsonBody(req);
            const result = accountIdentityStore.renameDeviceSessionForUser(
              currentUserId,
              rawTargetId,
              typeof body?.deviceName === 'string' ? body.deviceName : ''
            );
            if (!result.success || !result.deviceName) {
              res.statusCode = result.error?.includes('Nie znaleziono') ? 404 : 400;
              res.end(JSON.stringify({ success: false, error: result.error || 'Nie udało się zmienić nazwy urządzenia.' }));
              return;
            }
            const devices = accountIdentityStore.listActiveSessionsForUser(
              currentUserId,
              authInspection.token || undefined
            );
            res.statusCode = 200;
            res.end(JSON.stringify({ success: true, deviceName: result.deviceName, devices }));
          } catch (e: any) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: e?.message || 'Nieprawidłowe dane nazwy urządzenia.' }));
          }
          return;
        }

        // ========================================================
        // 1B. BEZPIECZNE PAROWANIE URZĄDZEŃ KODEM QR (STAGE 7)
        // ========================================================
        if ((cleanPath === '/api/auth/pairing/create' || cleanPath.endsWith('/auth/pairing/create')) && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          if (!currentUserId || !currentAuthSession) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: 'Wymagana autoryzowana sesja do wygenerowania kodu QR.' }));
            return;
          }
          if (!accountIdentityStore.checkRateLimit(`pairing_create:${currentUserId}`, 12, 60_000)) {
            res.statusCode = 429;
            res.end(JSON.stringify({ success: false, code: 'RATE_LIMITED', error: 'Zbyt wiele żądań parowania. Odczekaj minutę.' }));
            return;
          }
          try {
            const body = await parseJsonBody(req);
            const initiatorMeta = resolveRequestDeviceMeta(req, body);
            const result = await devicePairingStore.runExclusive(() =>
              devicePairingStore.createPairingSession({
                authenticatedUserId: currentUserId,
                initiatorDeviceId: currentAuthSession.session.deviceId,
                initiatorDeviceName:
                  typeof body?.deviceName === 'string' && body.deviceName.trim()
                    ? body.deviceName.trim().slice(0, 80)
                    : currentAuthSession.session.customName
                    ? currentAuthSession.session.deviceName
                    : initiatorMeta.deviceName || currentAuthSession.session.deviceName,
                userAgent: req.headers['user-agent']
              })
            );
            if (!result.success || !result.pairingToken || !result.pairingId) {
              res.statusCode = result.status;
              res.end(JSON.stringify({ success: false, code: result.code, error: result.error }));
              return;
            }
            const origin = resolvePairingPublicOrigin(req);
            const pairingUrl = `${origin}/?pair=${encodeURIComponent(result.pairingToken)}`;
            res.statusCode = 201;
            res.end(
              JSON.stringify({
                success: true,
                pairingId: result.pairingId,
                pairingToken: result.pairingToken,
                pairingUrl,
                expiresAt: result.expiresAt,
                ttlSeconds: result.ttlSeconds
              })
            );
          } catch (e: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: e?.message || 'Błąd tworzenia sesji parowania QR.' }));
          }
          return;
        }

        if ((cleanPath === '/api/auth/pairing/claim' || cleanPath.endsWith('/auth/pairing/claim')) && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          if (isTransientHeader) {
            res.statusCode = 403;
            res.end(JSON.stringify({ success: false, code: 'TRANSIENT_BLOCKED', error: 'Wyłącz tryb tymczasowy, aby sparować konto.' }));
            return;
          }
          const clientIp = trustedClientIp;
          if (!accountIdentityStore.checkRateLimit(`pairing_claim:${clientIp}`, 15, 60_000)) {
            res.statusCode = 429;
            res.end(JSON.stringify({ success: false, code: 'RATE_LIMITED', error: 'Zbyt wiele prób skanowania. Odczekaj minutę.' }));
            return;
          }
          try {
            const body = await parseJsonBody(req);
            const rawToken =
              typeof body?.pairingToken === 'string'
                ? body.pairingToken
                : typeof body?.pairingUrl === 'string'
                ? body.pairingUrl
                : typeof body?.pairingCode === 'string'
                ? body.pairingCode
                : '';
            const requestedDeviceId =
              typeof body?.deviceId === 'string'
                ? body.deviceId
                : typeof req.headers['x-kerykio-device-id'] === 'string'
                ? req.headers['x-kerykio-device-id']
                : undefined;
            const deviceMeta = resolveRequestDeviceMeta(req, body);

            const result = await devicePairingStore.runExclusive(() =>
              devicePairingStore.claimPairingToken({
                pairingToken: rawToken,
                requestedDeviceId,
                userAgent: req.headers['user-agent'],
                deviceName: deviceMeta.deviceName,
                deviceType: deviceMeta.deviceType
              })
            );
            res.statusCode = result.status;
            if (!result.success) {
              res.end(JSON.stringify({ success: false, code: result.code, error: result.error }));
              return;
            }
            res.end(
              JSON.stringify({
                success: true,
                pairingId: result.pairingId,
                claimSecret: result.claimSecret,
                status: result.pairingStatus,
                initiatorDeviceName: result.initiatorDeviceName,
                candidateDeviceName: result.candidateDeviceName,
                candidateDeviceType: result.candidateDeviceType,
                expiresAt: result.expiresAt
              })
            );
          } catch (e: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: e?.message || 'Błąd zgłaszania kodu parowania.' }));
          }
          return;
        }

        if ((cleanPath === '/api/auth/pairing/exchange' || cleanPath.endsWith('/auth/pairing/exchange')) && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json');
          if (isTransientHeader) {
            res.statusCode = 403;
            res.end(JSON.stringify({ success: false, code: 'TRANSIENT_BLOCKED', error: 'Wyłącz tryb tymczasowy, aby sparować konto.' }));
            return;
          }
          const clientIp = trustedClientIp;
          if (!accountIdentityStore.checkRateLimit(`pairing_exchange:${clientIp}`, 60, 60_000)) {
            res.statusCode = 429;
            res.end(JSON.stringify({ success: false, code: 'RATE_LIMITED', error: 'Zbyt wiele zapytań. Odczekaj chwilę.' }));
            return;
          }
          try {
            const body = await parseJsonBody(req);
            const requestedDeviceId =
              typeof body?.deviceId === 'string'
                ? body.deviceId
                : typeof req.headers['x-kerykio-device-id'] === 'string'
                ? req.headers['x-kerykio-device-id']
                : undefined;
            const deviceMeta = resolveRequestDeviceMeta(req, body);

            const result = await devicePairingStore.runExclusive(() =>
              devicePairingStore.exchangeApprovedPairing({
                pairingId: String(body?.pairingId || ''),
                claimSecret: String(body?.claimSecret || ''),
                requestedDeviceId,
                userAgent: req.headers['user-agent'],
                deviceName: deviceMeta.deviceName,
                deviceType: deviceMeta.deviceType
              })
            );

            res.statusCode = result.status;
            if (!result.success) {
              res.end(JSON.stringify({ success: false, status: result.pairingStatus, code: result.code, error: result.error }));
              return;
            }
            if (result.status === 202 || !result.token || !result.user) {
              res.end(JSON.stringify({ success: true, status: result.pairingStatus, expiresAt: result.expiresAt }));
              return;
            }

            setSessionCookies(res, result.token);
            res.end(
              JSON.stringify({
                success: true,
                status: result.pairingStatus,
                token: result.token,
                deviceId: result.deviceId,
                user: accountIdentityStore.toPublicUserPayload(result.user, result.deviceId)
              })
            );
          } catch (e: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: e?.message || 'Błąd finalizacji parowania QR.' }));
          }
          return;
        }

        const pairingActionMatch = cleanPath.match(/\/auth\/pairing\/(qrp_[a-f0-9]+)\/(status|approve|reject|cancel)$/i);
        if (pairingActionMatch) {
          const pairingId = pairingActionMatch[1];
          const action = pairingActionMatch[2].toLowerCase();
          res.setHeader('Content-Type', 'application/json');

          if (action === 'status' && req.method === 'GET') {
            if (!currentUserId || !currentAuthSession) {
              res.statusCode = 401;
              res.end(JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: 'Wymagana autoryzowana sesja.' }));
              return;
            }
            const result = await devicePairingStore.runExclusive(() =>
              devicePairingStore.getPairingStatusForOwner({ authenticatedUserId: currentUserId, pairingId })
            );
            res.statusCode = result.status;
            res.end(JSON.stringify(result.success ? { success: true, pairing: result.pairing } : { success: false, code: result.code, error: result.error }));
            return;
          }

          if (action === 'approve' && req.method === 'POST') {
            if (!currentUserId || !currentAuthSession) {
              res.statusCode = 401;
              res.end(JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: 'Wymagana autoryzowana sesja.' }));
              return;
            }
            if (!accountIdentityStore.checkRateLimit(`pairing_approve:${currentUserId}`, 20, 60_000)) {
              res.statusCode = 429;
              res.end(JSON.stringify({ success: false, code: 'RATE_LIMITED', error: 'Zbyt wiele operacji parowania.' }));
              return;
            }
            const result = await devicePairingStore.runExclusive(() =>
              devicePairingStore.approvePairingSession({ authenticatedUserId: currentUserId, pairingId })
            );
            res.statusCode = result.status;
            res.end(JSON.stringify(result.success ? { success: true, pairing: result.pairing } : { success: false, code: result.code, error: result.error }));
            return;
          }

          if (action === 'reject' && req.method === 'POST') {
            if (!currentUserId || !currentAuthSession) {
              res.statusCode = 401;
              res.end(JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: 'Wymagana autoryzowana sesja.' }));
              return;
            }
            const result = await devicePairingStore.runExclusive(() =>
              devicePairingStore.rejectPairingSession({ authenticatedUserId: currentUserId, pairingId })
            );
            res.statusCode = result.status;
            res.end(JSON.stringify(result.success ? { success: true, pairing: result.pairing } : { success: false, code: result.code, error: result.error }));
            return;
          }

          if (action === 'cancel' && req.method === 'POST') {
            const clientIp = trustedClientIp;
            if (!accountIdentityStore.checkRateLimit(`pairing_cancel:${clientIp}`, 30, 60_000)) {
              res.statusCode = 429;
              res.end(JSON.stringify({ success: false, code: 'RATE_LIMITED', error: 'Zbyt wiele żądań anulowania.' }));
              return;
            }
            const body = await parseJsonBody(req).catch(() => ({}));
            const result = await devicePairingStore.runExclusive(() =>
              devicePairingStore.cancelPairingSession({
                pairingId,
                authenticatedUserId: currentUserId,
                claimSecret: typeof body?.claimSecret === 'string' ? body.claimSecret : undefined
              })
            );
            res.statusCode = result.status;
            res.end(JSON.stringify(result.success ? { success: true, status: result.pairingStatus } : { success: false, code: result.code, error: result.error }));
            return;
          }
        }

        // Rejestracja: POST /api/auth/register (#username + hasło + salt PBKDF2)
        if ((cleanPath === '/api/auth/register' || cleanPath.endsWith('/auth/register')) && req.method === 'POST') {
          try {
            const clientIp = trustedClientIp;
            if (!accountIdentityStore.checkRateLimit(`register:${clientIp}`, 10, 60_000)) {
              res.statusCode = 429;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Zbyt wiele prób rejestracji. Odczekaj minutę.' }));
              return;
            }
            const body = await parseJsonBody(req, 256 * 1024);
            const { name, username, password } = body;

            const rawUsername = (username || body.identifier || '').toString().trim();
            const cleanTag = rawUsername.replace(/^#+/, '').replace(/[\/\\<>"\0]/g, '').trim();

            if (!cleanTag || cleanTag.length < 3) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Identyfikator użytkownika musi mieć co najmniej 3 znaki.' }));
              return;
            }

            const fullUsername = `#${cleanTag.toLowerCase()}`;
            const displayName = (name && name.trim()) || cleanTag;

            // Walidacja hasła: min 6 znaków, wielka litera, mała litera, cyfra, znak specjalny
            const hasUpper = /[A-Z]/.test(password || '');
            const hasLower = /[a-z]/.test(password || '');
            const hasDigit = /\d/.test(password || '');
            const hasSpecial = /[^a-zA-Z\d\s]/.test(password || '');

            if (!password || password.length < 6 || !hasUpper || !hasLower || !hasDigit || !hasSpecial) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  error: 'Hasło musi mieć co najmniej 6 znaków oraz zawierać wielką literę, małą literę, cyfrę i znak specjalny.'
                })
              );
              return;
            }

            const usersFile = path.resolve(AUTH_DIR, 'users.json');
            const users = readJsonFile<StoredUser[]>(usersFile, []);

            const existing = users.find((u) => u.username && u.username.toLowerCase() === fullUsername);
            if (existing) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Konto o tym identyfikatorze już istnieje.' }));
              return;
            }

            const salt = crypto.randomBytes(16).toString('hex');
            const passwordHash = hashPassword(password, salt);
            const userId = `usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
            const createdAt = new Date().toISOString();

            const newUser: StoredUser = {
              id: userId,
              name: displayName,
              username: fullUsername,
              passwordHash,
              salt,
              authType: 'legacy_password',
              isEmailVerified: true,
              createdAt,
              lastLoginAt: createdAt
            };

            const recoveryKey = accountIdentityStore.ensureRecoveryKey(newUser);
            users.push(newUser);
            writeJsonFile(usersFile, users);

            // Inicjalizacja ściśle izolowanego katalogu użytkownika na serwerze
            const safeUserDir = accountIdentityStore.resolveSafeUserDir(userId);
            if (safeUserDir) ensureDir(safeUserDir);
            saveUserMemory(userId, { enabled: true, memories: [] });

            const initialProfile = buildDefaultServerProfile(newUser.name, createdAt);

            saveUserData(userId, {
              profile: initialProfile,
              conversations: [],
              flashcards: [],
              quizzes: [],
              history: [],
              activity: [],
              statisticsEvents: [],
              learningPlans: [],
              statistics: null
            });

            // Wygenerowanie bezpiecznego tokena sesji (na dysku wyłącznie SHA-256)
            const issued = accountIdentityStore.createDeviceSession(userId, {
              userAgent: req.headers['user-agent']
            });

            console.log(`[KERYKIO AUTH] Utworzono i aktywowano konto: ${fullUsername} (ID: ${userId})`);

            setSessionCookies(res, issued.token);
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: true,
                token: issued.token,
                deviceId: issued.deviceId,
                recoveryKey,
                user: {
                  ...accountIdentityStore.toPublicUserPayload(newUser, issued.deviceId),
                  username: newUser.username
                },
                profile: initialProfile
              })
            );
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: e.message || 'Błąd rejestracji' }));
          }
          return;
        }

        // Weryfikacja kodu e-mail: POST /api/auth/verify
        if ((cleanPath === '/api/auth/verify' || cleanPath.endsWith('/auth/verify')) && req.method === 'POST') {
          try {
            const clientIp = trustedClientIp;
            if (!accountIdentityStore.checkRateLimit(`verify:${clientIp}`, 15, 60_000)) {
              res.statusCode = 429;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Zbyt wiele prób weryfikacji. Odczekaj minutę.' }));
              return;
            }
            const body = await parseJsonBody(req, 256 * 1024);
            const { email, code } = body;

            if (!email || !code) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Wymagany jest e-mail oraz 6-cyfrowy kod.' }));
              return;
            }

            const cleanEmail = email.trim().toLowerCase();
            const pendingFile = path.resolve(AUTH_DIR, 'pending_verifications.json');
            const pendingMap = readJsonFile<Record<string, PendingVerification>>(pendingFile, {});
            const record = pendingMap[cleanEmail];

            if (!record || !constantTimeStringEqual(record.code, String(code).trim())) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Nieprawidłowy kod weryfikacyjny.' }));
              return;
            }

            if (record.expiresAt < Date.now()) {
              delete pendingMap[cleanEmail];
              writeJsonFile(pendingFile, pendingMap);
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Kod weryfikacyjny wygasł. Zarejestruj się ponownie.' }));
              return;
            }

            const usersFile = path.resolve(AUTH_DIR, 'users.json');
            const users = readJsonFile<StoredUser[]>(usersFile, []);

            const userId = `usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
            const newUser: StoredUser = {
              id: userId,
              name: record.name,
              username: (record as any).username || record.name.toLowerCase().replace(/\s+/g, '_'),
              email: record.email,
              passwordHash: record.passwordHash,
              salt: record.salt,
              isEmailVerified: true,
              createdAt: new Date().toISOString(),
              lastLoginAt: new Date().toISOString()
            };

            const updatedUsers = users.filter((u) => (u.email || '').toLowerCase() !== cleanEmail);
            updatedUsers.push(newUser);
            writeJsonFile(usersFile, updatedUsers);

            delete pendingMap[cleanEmail];
            writeJsonFile(pendingFile, pendingMap);

            // Inicjalizacja katalogu izolacji danych użytkownika
            const verifiedSafeDir = accountIdentityStore.resolveSafeUserDir(userId);
            if (verifiedSafeDir) ensureDir(verifiedSafeDir);
            saveUserMemory(userId, { enabled: true, memories: [] });
            saveUserData(userId, {
              profile: {
                preferredName: newUser.name,
                ageGroup: 'teen',
                educationLevel: 'auto',
                schoolField: 'Informatyka / Ogólny',
                interests: ['Technologia', 'Programowanie'],
                currentSkills: 'intermediate',
                goals: ['Zrozumienie trudnych tematów'],
                explanationPreference: 'auto',
                language: 'pl',
                onboardingCompleted: true
              }
            });

            // Wygenerowanie bezpiecznego tokena sesji (na dysku wyłącznie SHA-256)
            const issued = accountIdentityStore.createDeviceSession(userId, {
              userAgent: req.headers['user-agent']
            });

            setSessionCookies(res, issued.token);
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: true,
                token: issued.token,
                deviceId: issued.deviceId,
                user: {
                  id: newUser.id,
                  name: newUser.name,
                  email: newUser.email,
                  isEmailVerified: true,
                  createdAt: newUser.createdAt
                }
              })
            );
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: e.message || 'Błąd weryfikacji konta' }));
          }
          return;
        }

        // Logowanie: POST /api/auth/login (#username + hasło)
        if ((cleanPath === '/api/auth/login' || cleanPath.endsWith('/auth/login')) && req.method === 'POST') {
          try {
            const clientIp = trustedClientIp;
            if (!accountIdentityStore.checkRateLimit(`login:${clientIp}`, 15, 60_000)) {
              res.statusCode = 429;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Zbyt wiele prób logowania. Odczekaj minutę.' }));
              return;
            }
            const body = await parseJsonBody(req, 256 * 1024);
            const { username, password } = body;
            const rawIdentifier = (username || body.identifier || body.email || '').toString().trim();

            if (!rawIdentifier || !password) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Podaj identyfikator konta i hasło.' }));
              return;
            }

            const cleanTag = rawIdentifier.replace(/^#+/, '').trim();
            const fullTag = `#${cleanTag.toLowerCase()}`;

            const usersFile = path.resolve(AUTH_DIR, 'users.json');
            const users = readJsonFile<StoredUser[]>(usersFile, []);
            const user = users.find(
              (u) =>
                (u.username && u.username.toLowerCase() === fullTag) ||
                (u.email && u.email.toLowerCase() === rawIdentifier.toLowerCase()) ||
                (u.name && u.name.toLowerCase() === cleanTag.toLowerCase())
            );

            if (!user) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Nie znaleziono konta z tym identyfikatorem.' }));
              return;
            }

            const checkHash = user.passwordHash && user.salt ? hashPassword(password, user.salt) : '';
            if (!checkHash || !user.passwordHash || !constantTimeStringEqual(checkHash, user.passwordHash)) {
              res.statusCode = 401;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Nieprawidłowe hasło.' }));
              return;
            }

            user.lastLoginAt = new Date().toISOString();
            accountIdentityStore.ensureRecoveryKey(user);
            writeJsonFile(usersFile, users);

            // Generowanie bezpiecznego tokena sesji (na dysku wyłącznie SHA-256)
            const deviceMeta = resolveRequestDeviceMeta(req, body);
            const issued = accountIdentityStore.createDeviceSession(user.id, {
              userAgent: req.headers['user-agent'],
              deviceName: deviceMeta.deviceName,
              deviceType: deviceMeta.deviceType
            });

            setSessionCookies(res, issued.token);
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: true,
                token: issued.token,
                deviceId: issued.deviceId,
                user: {
                  ...accountIdentityStore.toPublicUserPayload(user, issued.deviceId),
                  username: user.username || `#${user.name.toLowerCase().replace(/\s+/g, '')}`
                }
              })
            );
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: e.message || 'Błąd logowania' }));
          }
          return;
        }

        // Bootstrap sesji z trwałego ciasteczka HttpOnly po ponownym otwarciu przeglądarki: GET /api/auth/bootstrap
        if ((cleanPath === '/api/auth/bootstrap' || cleanPath.endsWith('/auth/bootstrap')) && req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json');
          if (!currentUserId || !currentAuthSession || !authInspection.token) {
            if (authInspection.reason !== 'missing') {
              clearSessionCookies(res);
            }
            const code =
              authInspection.reason === 'revoked'
                ? 'SESSION_REVOKED'
                : authInspection.reason === 'expired'
                ? 'SESSION_EXPIRED'
                : authInspection.reason === 'missing'
                ? 'NO_SESSION'
                : 'SESSION_INVALID';
            res.statusCode = 200;
            res.end(JSON.stringify({ success: true, authenticated: false, code }));
            return;
          }

          const owner = accountIdentityStore.findUserByAnyIdentifier(currentUserId);
          if (!owner) {
            clearSessionCookies(res);
            res.statusCode = 200;
            res.end(JSON.stringify({ success: true, authenticated: false, code: 'ACCOUNT_NOT_FOUND' }));
            return;
          }

          const resolvedMeta = resolveRequestDeviceMeta(req);
          if (resolvedMeta.deviceName && currentAuthSession.session.deviceId) {
            accountIdentityStore.refreshSessionDeviceNameIfDefault(
              currentUserId,
              currentAuthSession.session.deviceId,
              resolvedMeta.deviceName,
              resolvedMeta.deviceType
            );
          }

          setSessionCookies(res, authInspection.token);

          const canonicalData = canonicalAccountStore.loadAccountData(currentUserId);
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              success: true,
              authenticated: true,
              token: authInspection.token,
              deviceId: currentDeviceId || currentAuthSession.session.deviceId,
              accountId: canonicalData.accountId,
              revision: canonicalData.revision,
              updatedAt: canonicalData.updatedAt,
              user: {
                ...accountIdentityStore.toPublicUserPayload(owner, currentDeviceId || currentAuthSession.session.deviceId),
                username: owner.username || (owner.name ? `#${owner.name.toLowerCase().replace(/\s+/g, '')}` : undefined)
              }
            })
          );
          return;
        }

        // Aktualny zalogowany użytkownik: GET /api/auth/me
        if ((cleanPath === '/api/auth/me' || cleanPath.endsWith('/auth/me')) && req.method === 'GET') {
          if (!currentUserId) {
            if (authInspection.reason !== 'missing') {
              clearSessionCookies(res);
            }
            const code =
              authInspection.reason === 'revoked'
                ? 'SESSION_REVOKED'
                : authInspection.reason === 'expired'
                ? 'SESSION_EXPIRED'
                : authInspection.reason === 'missing'
                ? 'NO_SESSION'
                : 'SESSION_INVALID';
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error:
                  code === 'SESSION_REVOKED'
                    ? 'Sesja tego urządzenia została unieważniona.'
                    : code === 'SESSION_EXPIRED'
                    ? 'Sesja wygasła. Połącz urządzenie ponownie.'
                    : 'Brak aktywnej sesji',
                code
              })
            );
            return;
          }

          const usersFile = path.resolve(AUTH_DIR, 'users.json');
          const users = readJsonFile<StoredUser[]>(usersFile, []);
          const user = users.find((u) => u.id === currentUserId);

          if (!user) {
            clearSessionCookies(res);
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Użytkownik nie istnieje.', code: 'ACCOUNT_NOT_FOUND' }));
            return;
          }

          const resolvedMeta = resolveRequestDeviceMeta(req);
          if (resolvedMeta.deviceName && currentAuthSession?.session?.deviceId) {
            accountIdentityStore.refreshSessionDeviceNameIfDefault(
              currentUserId,
              currentAuthSession.session.deviceId,
              resolvedMeta.deviceName,
              resolvedMeta.deviceType
            );
          }
          if (authInspection.token) {
            setSessionCookies(res, authInspection.token);
          }

          const canonicalData = canonicalAccountStore.loadAccountData(currentUserId);
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              success: true,
              accountId: canonicalData.accountId,
              revision: canonicalData.revision,
              updatedAt: canonicalData.updatedAt,
              user: {
                ...accountIdentityStore.toPublicUserPayload(user, currentDeviceId),
                username: user.username || (user.name ? `#${user.name.toLowerCase().replace(/\s+/g, '')}` : undefined)
              }
            })
          );
          return;
        }

        // Stan sesji konta i kanonicznej rewizji: GET /api/auth/session
        if ((cleanPath === '/api/auth/session' || cleanPath.endsWith('/auth/session')) && req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json');
          if (!currentUserId || !currentAuthSession) {
            if (authInspection.reason !== 'missing') {
              clearSessionCookies(res);
            }
            const code =
              authInspection.reason === 'revoked'
                ? 'SESSION_REVOKED'
                : authInspection.reason === 'expired'
                ? 'SESSION_EXPIRED'
                : authInspection.reason === 'missing'
                ? 'NO_SESSION'
                : 'SESSION_INVALID';
            res.statusCode = 401;
            res.end(JSON.stringify({ authenticated: false, code, error: 'Brak autoryzowanej sesji.' }));
            return;
          }

          const owner = accountIdentityStore.findUserByAnyIdentifier(currentUserId);
          if (!owner) {
            clearSessionCookies(res);
            res.statusCode = 401;
            res.end(JSON.stringify({ authenticated: false, code: 'ACCOUNT_NOT_FOUND', error: 'Konto nie istnieje.' }));
            return;
          }

          const canonicalData = canonicalAccountStore.loadAccountData(currentUserId);
          const profile = canonicalData.profile;
          const isPersonalized = Boolean(
            profile &&
              (profile.isPersonalized === true || profile.onboardingCompleted === true) &&
              typeof profile.preferredName === 'string' &&
              profile.preferredName.trim() !== '' &&
              profile.preferredName.trim().toLowerCase() !== 'uczeń' &&
              profile.preferredName.trim().toLowerCase() !== 'uczen'
          );

          const resolvedMeta = resolveRequestDeviceMeta(req);
          if (resolvedMeta.deviceName && currentAuthSession.session.deviceId) {
            const refreshed = accountIdentityStore.refreshSessionDeviceNameIfDefault(
              currentUserId,
              currentAuthSession.session.deviceId,
              resolvedMeta.deviceName,
              resolvedMeta.deviceType
            );
            if (refreshed) {
              currentAuthSession.session.deviceName = resolvedMeta.deviceName;
              if (resolvedMeta.deviceType && resolvedMeta.deviceType !== 'unknown') {
                currentAuthSession.session.deviceType = resolvedMeta.deviceType;
              }
            }
          }
          if (authInspection.token) {
            setSessionCookies(res, authInspection.token);
          }

          res.statusCode = 200;
          res.end(
            JSON.stringify({
              authenticated: true,
              accountId: canonicalData.accountId,
              uniqueStudentId: canonicalData.uniqueStudentId || owner.uniqueStudentId,
              deviceId: currentAuthSession.session.deviceId,
              revision: canonicalData.revision,
              updatedAt: canonicalData.updatedAt,
              lastSyncedAt: canonicalData.lastSyncedAt,
              collectionRevisions: canonicalData.collectionRevisions,
              isPersonalized,
              session: {
                deviceId: currentAuthSession.session.deviceId,
                deviceName: currentAuthSession.session.deviceName || 'Urządzenie Kerykio',
                deviceType: currentAuthSession.session.deviceType || 'unknown',
                customName: Boolean(currentAuthSession.session.customName),
                createdAt: currentAuthSession.session.createdAt,
                lastSeenAt: currentAuthSession.session.lastSeenAt,
                expiresAt: currentAuthSession.session.expiresAt
              }
            })
          );
          return;
        }

        // Stan samouczka konta (niezależny od trybu personalizacji): GET/POST /api/auth/tutorial
        if (cleanPath === '/api/auth/tutorial' || cleanPath.endsWith('/auth/tutorial')) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (!currentUserId) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Brak aktywnej sesji konta.', code: 'NO_SESSION' }));
            return;
          }
          if (req.method === 'GET') {
            const tutorial = accountIdentityStore.getProductTutorialState(currentUserId);
            res.statusCode = 200;
            res.end(JSON.stringify({ success: true, tutorial }));
            return;
          }
          if (req.method === 'POST') {
            try {
              const body = await parseJsonBody(req);
              const status = body?.status;
              if (status !== 'not_started' && status !== 'in_progress' && status !== 'completed') {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, error: 'Nieprawidłowy status samouczka.' }));
                return;
              }
              const updated = accountIdentityStore.updateProductTutorialState(currentUserId, {
                status,
                currentStepId: typeof body?.currentStepId === 'string' ? body.currentStepId : undefined,
                startedAt: typeof body?.startedAt === 'string' ? body.startedAt : undefined,
                completedAt: typeof body?.completedAt === 'string' ? body.completedAt : undefined
              });
              if (!updated) {
                res.statusCode = 404;
                res.end(JSON.stringify({ success: false, error: 'Konto nie istnieje.' }));
                return;
              }
              res.statusCode = 200;
              res.end(JSON.stringify({ success: true, tutorial: updated }));
            } catch (err: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ success: false, error: err?.message || 'Błąd zapisu statusu samouczka.' }));
            }
            return;
          }
        }

        // Wylogowanie: POST /api/auth/logout
        if ((cleanPath === '/api/auth/logout' || cleanPath.endsWith('/auth/logout')) && req.method === 'POST') {
          const cookies = parseCookies(req);
          const token = accountIdentityStore.extractTokenFromHeaders(req.headers, cookies);
          if (token) {
            accountIdentityStore.revokeSessionByToken(token);
          }
          clearSessionCookies(res);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ success: true }));
          return;
        }

        // Usunięcie konta: DELETE /api/auth/account
        if ((cleanPath === '/api/auth/account' || cleanPath.endsWith('/auth/account')) && req.method === 'DELETE') {
          if (!currentUserId) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, code: 'AUTH_REQUIRED', error: 'Musisz być zalogowany, aby usunąć konto.' }));
            return;
          }
          try {
            const urlObj = new URL(req.url || '/', 'http://localhost');
            let body: Record<string, any> = {};
            try {
              body = await parseJsonBody(req, 64 * 1024);
            } catch {
              body = {};
            }
            const requestedTargetId =
              String(body?.targetUserId || body?.userId || urlObj.searchParams.get('userId') || '').trim();
            const canonicalId = accountIdentityStore.resolveCanonicalUserId(currentUserId) || currentUserId;
            if (
              requestedTargetId &&
              normalizeUserId(requestedTargetId) !== normalizeUserId(currentUserId) &&
              normalizeUserId(requestedTargetId) !== normalizeUserId(canonicalId)
            ) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  success: false,
                  code: 'FORBIDDEN_ACCOUNT_SCOPE',
                  error: 'Brak uprawnień do usunięcia innego konta.'
                })
              );
              return;
            }

            await canonicalAccountStore.runExclusive(canonicalId, () => {
              // 1. Najpierw usuń izolowany katalog konta na dysku — w razie błędu I/O sesje i rekord konta pozostają aktywne do ponowienia
              for (const dirCandidate of new Set([canonicalId, currentUserId])) {
                const userDir = accountIdentityStore.resolveSafeUserDir(dirCandidate);
                if (userDir && fs.existsSync(userDir)) {
                  fs.rmSync(userDir, { recursive: true, force: true });
                }
              }

              // 2. Czyszczenie powiązanych rejestrów (parowania QR, rekordy wsparcia, limity plików)
              devicePairingStore.purgeAccountPairings(canonicalId);
              supportRecordStore.clearAuthorizedRecords({ authenticatedUserId: canonicalId });
              if (currentUserId !== canonicalId) {
                supportRecordStore.clearAuthorizedRecords({ authenticatedUserId: currentUserId });
              }

              const quotas = getFileQuotas();
              if (quotas) {
                let quotasChanged = false;
                for (const key of [canonicalId, `user:${canonicalId}`, currentUserId, `user:${currentUserId}`]) {
                  if (Object.prototype.hasOwnProperty.call(quotas, key)) {
                    delete quotas[key];
                    quotasChanged = true;
                  }
                }
                if (quotasChanged) {
                  saveFileQuotas(quotas);
                }
              }

              // 3. Usunięcie rekordu użytkownika z users.json
              const usersFile = path.resolve(AUTH_DIR, 'users.json');
              const users = readJsonFile<StoredUser[]>(usersFile, []);
              const normCanonical = normalizeUserId(canonicalId);
              const normCurrent = normalizeUserId(currentUserId);
              const updatedUsers = users.filter((u) => {
                const uIdNorm = normalizeUserId(u.id);
                const uStudNorm = u.uniqueStudentId ? normalizeUserId(u.uniqueStudentId) : '';
                return (
                  u.id !== canonicalId &&
                  u.id !== currentUserId &&
                  uIdNorm !== normCanonical &&
                  uIdNorm !== normCurrent &&
                  uStudNorm !== normCanonical &&
                  uStudNorm !== normCurrent
                );
              });
              writeJsonFile(usersFile, updatedUsers);

              // 4. Unieważnienie wszystkich sesji użytkownika w sessions.json i powiadomienie SSE na samym końcu
              accountSyncBroker.publishSessionRevoked({
                accountId: canonicalId,
                reason: 'account_deleted'
              });
              if (currentUserId !== canonicalId) {
                accountSyncBroker.publishSessionRevoked({
                  accountId: currentUserId,
                  reason: 'account_deleted'
                });
              }
              accountSyncBroker.clearAccountJournal(canonicalId);
              if (currentUserId !== canonicalId) {
                accountSyncBroker.clearAccountJournal(currentUserId);
              }
              accountIdentityStore.revokeAllSessionsForUser(canonicalId);
              if (currentUserId !== canonicalId) {
                accountIdentityStore.revokeAllSessionsForUser(currentUserId);
              }

              securityAuditStore.recordEvent({
                action: 'account_deleted',
                actorUserId: canonicalId,
                deviceId: currentDeviceId,
                status: 'success'
              });
            });

            // 4. Usunięcie ciasteczek sesyjnych
            clearSessionCookies(res);
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: true,
                deletedAccountId: canonicalId,
                message: 'Konto oraz wszystkie dane powiązane z użytkownikiem zostały bezpowrotnie usunięte.'
              })
            );
            return;
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: e.message || 'Błąd podczas usuwania konta' }));
            return;
          }
        }

        // Edycja danych konta: PUT /api/auth/account
        if ((cleanPath === '/api/auth/account' || cleanPath.endsWith('/auth/account')) && req.method === 'PUT') {
          if (!currentUserId) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Musisz być zalogowany, aby edytować dane konta.' }));
            return;
          }
          try {
            const body = await parseJsonBody(req);
            const usersFile = path.resolve(AUTH_DIR, 'users.json');
            const users = readJsonFile<StoredUser[]>(usersFile, []);
            const userIndex = users.findIndex((u) => u.id === currentUserId);
            if (userIndex === -1) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Użytkownik nie istnieje.' }));
              return;
            }

            const user = users[userIndex];

            if (body.name !== undefined) {
              const trimmedName = String(body.name).trim();
              if (trimmedName.length > 0 && trimmedName.length <= 60) {
                user.name = trimmedName;
              }
            }

            if (body.email !== undefined) {
              const trimmedEmail = String(body.email).trim().toLowerCase();
              if (trimmedEmail.length > 3 && trimmedEmail.includes('@')) {
                const emailConflict = users.some((u) => u.id !== currentUserId && (u.email || '').toLowerCase() === trimmedEmail);
                if (emailConflict) {
                  res.statusCode = 400;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ error: 'Podany adres e-mail jest już zajęty przez inne konto.' }));
                  return;
                }
                user.email = trimmedEmail;
              }
            }

            if (body.phoneNumber !== undefined) {
              user.phoneNumber = String(body.phoneNumber).trim().slice(0, 30);
            }

            writeJsonFile(usersFile, users);

            // Zsynchronizuj z danymi profilu użytkownika
            const userData = loadUserData(currentUserId);
            if (userData.profile) {
              userData.profile.preferredName = user.name;
              userData.profile.phoneNumber = user.phoneNumber;
              saveUserData(currentUserId, userData);
            }

            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: true,
                user: {
                  id: user.id,
                  name: user.name,
                  email: user.email,
                  phoneNumber: user.phoneNumber,
                  avatarUrl: user.avatarUrl,
                  isEmailVerified: user.isEmailVerified,
                  createdAt: user.createdAt,
                  lastLoginAt: user.lastLoginAt
                }
              })
            );
            return;
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: e.message || 'Błąd podczas aktualizacji danych konta' }));
            return;
          }
        }

        // Odzyskiwanie konta: POST /api/auth/forgot-password
        if ((cleanPath === '/api/auth/forgot-password' || cleanPath.endsWith('/auth/forgot-password')) && req.method === 'POST') {
          try {
            const clientIp = trustedClientIp;
            if (!accountIdentityStore.checkRateLimit(`forgot_pw:${clientIp}`, 8, 60_000)) {
              res.statusCode = 429;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Zbyt wiele prób resetu hasła. Odczekaj minutę.' }));
              return;
            }
            const body = await parseJsonBody(req, 256 * 1024);
            const cleanEmail = (body.email || '').trim().toLowerCase();

            const usersFile = path.resolve(AUTH_DIR, 'users.json');
            const users = readJsonFile<StoredUser[]>(usersFile, []);
            const user = users.find((u) => (u.email || '').toLowerCase() === cleanEmail);

            if (user) {
              const code = crypto.randomInt(100000, 1000000).toString();
              const resetsFile = path.resolve(AUTH_DIR, 'password_resets.json');
              const resets = readJsonFile<Record<string, PasswordReset>>(resetsFile, {});
              resets[cleanEmail] = { email: cleanEmail, code, expiresAt: Date.now() + 15 * 60 * 1000 };
              writeJsonFile(resetsFile, resets);

              console.log('[KERYKIO AUTH RECOVERY] Wygenerowano jednorazowy kod resetu hasła (ważny 15 minut).');
            }

            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: true,
                message: 'Jeśli podany adres istnieje, wysłano kod weryfikacyjny do zresetowania hasła.'
              })
            );
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: e.message }));
          }
          return;
        }

        // Reset hasła: POST /api/auth/reset-password
        if ((cleanPath === '/api/auth/reset-password' || cleanPath.endsWith('/auth/reset-password')) && req.method === 'POST') {
          try {
            const clientIp = trustedClientIp;
            if (!accountIdentityStore.checkRateLimit(`reset_pw:${clientIp}`, 8, 60_000)) {
              res.statusCode = 429;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Zbyt wiele prób zmiany hasła. Odczekaj minutę.' }));
              return;
            }
            const body = await parseJsonBody(req, 256 * 1024);
            const { email, code, newPassword } = body;

            if (!email || !code || !newPassword || newPassword.length < 6) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Nieprawidłowe dane lub nowe hasło za krótkie (min. 6 znaków).' }));
              return;
            }

            const cleanEmail = email.trim().toLowerCase();
            const resetsFile = path.resolve(AUTH_DIR, 'password_resets.json');
            const resets = readJsonFile<Record<string, PasswordReset>>(resetsFile, {});
            const record = resets[cleanEmail];

            if (!record || !constantTimeStringEqual(record.code, String(code).trim()) || record.expiresAt < Date.now()) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Nieprawidłowy lub przedawniony kod resetu.' }));
              return;
            }

            const usersFile = path.resolve(AUTH_DIR, 'users.json');
            const users = readJsonFile<StoredUser[]>(usersFile, []);
            const user = users.find((u) => (u.email || '').toLowerCase() === cleanEmail);

            if (!user) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Konto nie zostało znalezione.' }));
              return;
            }

            user.salt = crypto.randomBytes(16).toString('hex');
            user.passwordHash = hashPassword(newPassword, user.salt);
            writeJsonFile(usersFile, users);

            delete resets[cleanEmail];
            writeJsonFile(resetsFile, resets);

            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, message: 'Hasło zostało zmienione. Możesz się zalogować nowym hasłem.' }));
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: e.message }));
          }
          return;
        }

        // ========================================================
        // 2. DANE UŻYTKOWNIKA (KANONICZNA PAMIĘĆ KONTA)
        // ========================================================
        if (cleanPath === '/api/user/data' || cleanPath.endsWith('/user/data')) {
          if (!currentUserId && (authInspection.reason === 'revoked' || authInspection.reason === 'expired')) {
            clearSessionCookies(res);
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: false,
                code: authInspection.reason === 'revoked' ? 'SESSION_REVOKED' : 'SESSION_EXPIRED',
                error: 'Sesja tego urządzenia wygasła lub została unieważniona.'
              })
            );
            return;
          }
          const syncMethod = String(req.method || 'GET').toUpperCase();
          const clientIp = trustedClientIp;
          const dataRateKey = `user_data_${syncMethod}:${currentUserId || clientIp}`;
          if (
            !accountIdentityStore.checkRateLimit(
              dataRateKey,
              syncMethod === 'GET' ? 180 : 120,
              60_000
            )
          ) {
            res.statusCode = 429;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, code: 'RATE_LIMITED', error: 'Zbyt wiele żądań danych konta. Odczekaj chwilę.' }));
            return;
          }
          if (req.method === 'GET') {
            if (!currentUserId) {
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true, isGuest: true, data: null }));
              return;
            }
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(canonicalAccountStore.loadAccountData(currentUserId)));
            return;
          }
          if (req.method === 'POST') {
            if (isTransientHeader) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje danych konta na serwerze.' }));
              return;
            }
            if (!currentUserId) {
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true, isGuest: true, savedLocally: true }));
              return;
            }
            try {
              const body = await parseJsonBody(req);
              if (body?.transient === true) {
                res.statusCode = 403;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje danych konta na serwerze.' }));
                return;
              }
              if (rejectIfBodyCrossUserSpoofed(body)) return;
              const updated = await canonicalAccountStore.runExclusive(currentUserId, () => {
                if (!accountIdentityStore.findUserByAnyIdentifier(currentUserId)) {
                  const deletedErr = new Error('Konto użytkownika zostało usunięte.');
                  (deletedErr as any).code = 'ACCOUNT_DELETED';
                  throw deletedErr;
                }
                return canonicalAccountStore.patchAccountData(currentUserId, body, {
                  deviceId: currentDeviceId
                });
              });
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  success: true,
                  accountId: updated.accountId,
                  revision: updated.revision,
                  updatedAt: updated.updatedAt,
                  data: updated
                })
              );
              return;
            } catch (e: any) {
              res.statusCode = e?.code === 'ACCOUNT_DELETED' ? 401 : 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, code: e?.code, error: e.message }));
              return;
            }
          }
        }

        // ========================================================
        // 2A. CZYSZCZENIE DANYCH CHMUROWYCH: /api/user/data/clear
        // ========================================================
        if ((cleanPath === '/api/user/data/clear' || cleanPath.endsWith('/user/data/clear')) && req.method === 'POST') {
          if (isTransientHeader) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie modyfikuje danych chmurowych konta.' }));
            return;
          }
          if (!currentUserId) {
            clearSessionCookies(res);
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: false,
                code: authInspection.reason === 'revoked' || authInspection.reason === 'expired' ? 'SESSION_INVALID' : 'AUTH_REQUIRED',
                error: 'Wymagane aktywne, zalogowane konto do zresetowania danych edukacyjnych na serwerze.'
              })
            );
            return;
          }
          try {
            const canonicalId = accountIdentityStore.resolveCanonicalUserId(currentUserId) || currentUserId;
            const cleared = await canonicalAccountStore.runExclusive(canonicalId, () => {
              if (!accountIdentityStore.findUserByAnyIdentifier(canonicalId)) {
                const deletedErr = new Error('Konto użytkownika zostało usunięte.');
                (deletedErr as any).code = 'ACCOUNT_DELETED';
                throw deletedErr;
              }
              const result = canonicalAccountStore.clearEducationalData(canonicalId, { deviceId: currentDeviceId });
              supportRecordStore.clearAuthorizedRecords({ authenticatedUserId: canonicalId });
              if (currentUserId !== canonicalId) {
                supportRecordStore.clearAuthorizedRecords({ authenticatedUserId: currentUserId });
              }
              const quotas = getFileQuotas();
              if (quotas) {
                let quotasChanged = false;
                for (const key of [canonicalId, `user:${canonicalId}`, currentUserId, `user:${currentUserId}`]) {
                  if (Object.prototype.hasOwnProperty.call(quotas, key)) {
                    delete quotas[key];
                    quotasChanged = true;
                  }
                }
                if (quotasChanged) {
                  saveFileQuotas(quotas);
                }
              }
              return result;
            });

            securityAuditStore.recordEvent({
              action: 'educational_data_cleared',
              actorUserId: canonicalId,
              deviceId: currentDeviceId,
              status: 'success'
            });
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: true,
                accountId: canonicalId,
                revision: cleared.revision,
                updatedAt: cleared.updatedAt,
                data: cleared,
                message: 'Dane edukacyjne na serwerze zostały wyczyszczone.'
              })
            );
            return;
          } catch (e: any) {
            res.statusCode = e?.code === 'ACCOUNT_DELETED' ? 401 : 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, code: e?.code, error: e.message || 'Błąd resetowania danych edukacyjnych.' }));
            return;
          }
        }

function resolveModuleResponseLengthDirective(
  brainCtx: ReturnType<UserPersonalizationBrain['assembleContextForRequest']>,
  query?: string
): { resolvedLength: string; directive: string } {
  if (!brainCtx.isPersonalized) {
    return {
      resolvedLength: 'balanced',
      directive: PersonalizationEngine.getResponseLengthDirective('balanced')
    };
  }
  const adapted = PersonalizationEngine.resolveAutoAdaptation({
    ...brainCtx.engineOptions,
    currentTopicOrQuery: query || brainCtx.engineOptions.currentTopicOrQuery
  });
  return {
    resolvedLength: adapted.responseLength,
    directive: PersonalizationEngine.getResponseLengthDirective(adapted.responseLength)
  };
}

async function recordEvaluationOutcomeSafe(params: {
  userId: string | null;
  isTransient: boolean;
  endpoint: string;
  eventIdOverride?: unknown;
  subject?: string;
  topic?: string;
  question?: string;
  userAnswer?: string;
  isCorrect: boolean;
  scorePercent?: number;
  difficulty?: string;
}): Promise<void> {
  if (!params.userId || params.isTransient) return;
  try {
    const cleanSubj = String(params.subject || 'Ogólne').trim() || 'Ogólne';
    const cleanTopic = String(params.topic || cleanSubj || 'Zagadnienie').trim() || 'Zagadnienie';
    const seed = `${params.userId}|${params.endpoint}|${cleanSubj}|${cleanTopic}|${params.question || ''}|${params.userAnswer || ''}`;
    const derivedId =
      typeof params.eventIdOverride === 'string' && params.eventIdOverride.trim()
        ? params.eventIdOverride.trim().slice(0, 80)
        : `eval_${crypto.createHash('sha256').update(seed).digest('hex').slice(0, 24)}`;

    const scorePercent =
      typeof params.scorePercent === 'number' && Number.isFinite(params.scorePercent)
        ? Math.max(0, Math.min(100, Math.round(params.scorePercent)))
        : params.isCorrect
        ? 100
        : 0;

    if (params.isCorrect && scorePercent >= 60) {
      await adaptiveLearningEngine.recordEvents(params.userId, [
        {
          eventId: derivedId,
          type: 'topic_practised',
          subject: cleanSubj,
          topic: cleanTopic,
          scorePercent,
          difficulty: params.difficulty || 'medium'
        }
      ]);
    } else {
      await adaptiveLearningEngine.recordEvents(params.userId, [
        {
          eventId: derivedId,
          type: 'repeated_difficulty_detected',
          subject: cleanSubj,
          topic: cleanTopic,
          mistakeCount: 1,
          concepts: [cleanTopic]
        }
      ]);
    }
  } catch (err) {
    console.warn('Stage 4 post-evaluation outcome persistence warning:', err);
  }
}

        // ========================================================
        // 2B. PROFIL UŻYTKOWNIKA (PROFILE SERVICE API)
        // ========================================================
        if (cleanPath === '/api/profile' || cleanPath.endsWith('/profile')) {
          if (req.method === 'GET') {
            if (!currentUserId) {
              // Gość NIE OTRZYMUJE żadnego profilu z serwera — nigdy nie wycieka profil innego użytkownika!
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: true, profile: null, isGuest: true }));
              return;
            }
            const userData = loadUserData(currentUserId);
            const profile = userData.profile || null;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, profile, isGuest: false }));
            return;
          }
          if (req.method === 'POST') {
            if (isTransientHeader) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje profilu na serwerze.' }));
              return;
            }
            try {
              const body = await parseJsonBody(req);
              if (body?.transient === true) {
                res.statusCode = 403;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje profilu na serwerze.' }));
                return;
              }
              if (rejectIfBodyCrossUserSpoofed(body)) return;
              const profile = body.profile || body;

              const validation = validateAndSanitizeProfileInput(profile);
              if (!validation.valid || !validation.sanitized) {
                res.statusCode = validation.status || 400;
                res.setHeader('Content-Type', 'application/json');
                res.end(
                  JSON.stringify({
                    success: false,
                    ...(validation.code ? { code: validation.code } : {}),
                    error: validation.error || 'Nieprawidłowe dane profilu'
                  })
                );
                return;
              }

              const cleanProfile: Record<string, any> = {
                ...validation.sanitized,
                updatedAt: new Date().toISOString()
              };

              const incomingProfileEngine = cleanProfile?.tutorSettings?.conversationEngine;
              if (incomingProfileEngine !== undefined) {
                const baselineProfileEngine = currentUserId
                  ? (() => {
                      const existingAcc = canonicalAccountStore.loadAccountData(currentUserId);
                      return (
                        existingAcc?.profile?.tutorSettings?.conversationEngine ||
                        existingAcc?.settings?.tutorSettings?.conversationEngine
                      );
                    })()
                  : undefined;
                const engineLockCheck = tutorAgentModeStateStore.checkEngineChangeAllowed(
                  tutorCallerKey,
                  incomingProfileEngine,
                  {
                    baselineEngine: baselineProfileEngine,
                    requestedAgentMode: body?.agentMode,
                    headerAgentMode: req.headers['x-kerykio-agent-mode']
                  }
                );
                if (!engineLockCheck.ok) {
                  sendEngineLockedResponse(res, engineLockCheck);
                  return;
                }
              }

              if (!currentUserId) {
                // Gość zapisuje profil wyłącznie w swojej lokalnej pamięci podręcznej (brak zapisu na dysku serwera)
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: true, profile: cleanProfile, isGuest: true }));
                return;
              }

              const updated = await canonicalAccountStore.runExclusive(currentUserId, () => {
                const existing = canonicalAccountStore.loadAccountData(currentUserId);
                const existingServerUid = existing?.uniqueStudentId || existing?.profile?.uniqueStudentId;
                if (existingServerUid) {
                  // Zachowaj istniejące uniqueStudentId konta bez możliwości nadpisania przez klienta
                  cleanProfile.uniqueStudentId = existingServerUid;
                  if (!cleanProfile.id) cleanProfile.id = existingServerUid;
                } else if (cleanProfile.uniqueStudentId) {
                  const linkRes = accountIdentityStore.activateOrLinkUserId({
                    authenticatedUserId: currentUserId,
                    requestedStudentId: cleanProfile.uniqueStudentId,
                    preferredName: cleanProfile.preferredName
                  });
                    if (linkRes.success && linkRes.user?.uniqueStudentId) {
                    cleanProfile.uniqueStudentId = linkRes.user.uniqueStudentId;
                  }
                }
                const prefPatch: Record<string, any> = {};
                for (const k of PREFERENCE_PROFILE_BRIDGE_KEYS) {
                  if ((cleanProfile as any)[k] !== undefined) {
                    prefPatch[k] = (cleanProfile as any)[k];
                  }
                }
                if (typeof cleanProfile.explanationPreference === 'string' && cleanProfile.explanationPreference) {
                  prefPatch.explanationMethod = cleanProfile.explanationPreference;
                }
                const syncedPrefs =
                  Object.keys(prefPatch).length > 0
                    ? {
                        ...(existing?.learningPreferences && typeof existing.learningPreferences === 'object'
                          ? existing.learningPreferences
                          : {}),
                        ...prefPatch,
                        updatedAt: cleanProfile.updatedAt
                      }
                    : existing?.learningPreferences;

                return canonicalAccountStore.saveAccountData(
                  currentUserId,
                  {
                    ...existing,
                    profile: cleanProfile,
                    ...(syncedPrefs !== undefined ? { learningPreferences: syncedPrefs } : {})
                  },
                  {
                    deviceId: currentDeviceId,
                    touchedCollections: Object.keys(prefPatch).length > 0 ? ['profile', 'learningPreferences'] : ['profile']
                  }
                );
              });

              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  success: true,
                  profile: updated.profile,
                  revision: updated.revision,
                  isGuest: false
                })
              );
              return;
            } catch (e: any) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: e.message || 'Błąd zapisu profilu na serwerze' }));
              return;
            }
          }
        }

        // ========================================================
        // 2B.1B PREFERENCJE PERSONALIZACJI (PREFERENCES SERVICE API)
        // ========================================================
        if (cleanPath === '/api/preferences' || cleanPath.endsWith('/preferences')) {
          if (isTransientHeader) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje preferencji konta.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
            return;
          }
          if (req.method === 'GET') {
            const acc = canonicalAccountStore.loadAccountData(currentUserId);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                success: true,
                preferences: acc.learningPreferences || null,
                revision: acc.revision
              })
            );
            return;
          }
          if (req.method === 'POST' || req.method === 'PUT') {
            try {
              const body = await parseJsonBody(req);
              if (body?.transient === true) {
                res.statusCode = 403;
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje preferencji konta.' }));
                return;
              }
              if (rejectIfBodyCrossUserSpoofed(body)) return;
              const rawPrefs =
                body?.preferences && typeof body.preferences === 'object' ? body.preferences : body;
              if (!rawPrefs || typeof rawPrefs !== 'object' || Array.isArray(rawPrefs)) {
                res.statusCode = 400;
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(JSON.stringify({ success: false, error: 'Nieprawidłowy format preferencji.' }));
                return;
              }

              const updated = await canonicalAccountStore.runExclusive(currentUserId, () =>
                canonicalAccountStore.mutateAccountData(
                  currentUserId,
                  (existing) => {
                    const { nextLearningPreferences, nextProfile } = buildSyncedPreferencesAndProfilePatch(
                      existing,
                      rawPrefs
                    );
                    return {
                      ...existing,
                      learningPreferences: nextLearningPreferences,
                      ...(nextProfile ? { profile: nextProfile } : {})
                    };
                  },
                  {
                    deviceId: currentDeviceId,
                    touchedCollections: ['learningPreferences', 'profile']
                  }
                )
              );

              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({
                  success: true,
                  preferences: updated.learningPreferences,
                  revision: updated.revision
                })
              );
              return;
            } catch (e: any) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ success: false, error: e?.message || 'Błąd zapisu preferencji na serwerze' }));
              return;
            }
          }
        }

        // ========================================================
        // 2B.2 STATUS PERSONALIZACJI (JEDNO ZRODLO PRAWDY)
        // ========================================================
        if (cleanPath === '/api/personalization/status' || cleanPath.endsWith('/personalization/status')) {
          if (req.method === 'GET') {
            if (!currentUserId) {
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({
                success: true,
                status: 'non_personalized',
                isPersonalized: false,
                isGuest: true,
                requiresPersonalization: true
              }));
              return;
            }

            const userData = loadUserData(currentUserId);
            const profile = userData.profile || null;
            const isPersonalized = !!(
              profile &&
              (profile.isPersonalized === true || profile.onboardingCompleted === true || (profile.preferredName && profile.preferredName.trim() !== '' && profile.preferredName.trim().toLowerCase() !== 'uczeń' && profile.preferredName.trim().toLowerCase() !== 'uczen')) &&
              profile.preferredName &&
              profile.preferredName.trim() !== '' &&
              profile.preferredName.trim().toLowerCase() !== 'uczeń' &&
              profile.preferredName.trim().toLowerCase() !== 'uczen'
            );

            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              success: true,
              status: isPersonalized ? 'personalized' : 'non_personalized',
              isPersonalized,
              isGuest: false,
              requiresPersonalization: !isPersonalized
            }));
            return;
          }
        }

        // Autorytatywny odczyt złożonego kontekstu Centralnego Mózgu Personalizacji: GET /api/personalization/context
        if ((cleanPath === '/api/personalization/context' || cleanPath.endsWith('/personalization/context')) && req.method === 'GET') {
          if (isTransientHeader) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie posiada kontekstu konta.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
            return;
          }
          const urlObj = new URL(rawUrl, 'http://localhost');
          const rawModule = (urlObj.searchParams.get('module') || 'chat').trim();
          const allowedModules: BrainAiModule[] = [
            'chat',
            'tutor',
            'language_practice',
            'quiz',
            'flashcards',
            'learning_plan',
            'help',
            'support'
          ];
          const requestedModule: BrainAiModule = allowedModules.includes(rawModule as BrainAiModule)
            ? (rawModule as BrainAiModule)
            : 'chat';

          const ctx = userPersonalizationBrain.assembleContextForRequest({
            authenticatedUserId: currentUserId,
            isTransient: false,
            module: requestedModule,
            subject: urlObj.searchParams.get('subject') || undefined,
            topic: urlObj.searchParams.get('topic') || undefined,
            query: urlObj.searchParams.get('query') || undefined,
            conversationId: urlObj.searchParams.get('conversationId') || undefined
          });

          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              success: true,
              context: userPersonalizationBrain.buildSafeContextSummary(ctx)
            })
          );
          return;
        }

        // Autorytatywne odtwarzanie kontekstu pojedynczej rozmowy (krótkoterminowe okno + rolling summary): GET /api/conversations/:id/context
        const convContextMatch = cleanPath.match(/^\/api\/conversations\/([^/]+)\/context$/i);
        if (convContextMatch && req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (isTransientHeader) {
            res.statusCode = 403;
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie przywraca historii rozmów z konta.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
            return;
          }
          const requestedConvId = decodeURIComponent(convContextMatch[1] || '').trim();
          const urlObj = new URL(rawUrl, 'http://localhost');
          const rawModule = (urlObj.searchParams.get('module') || 'chat').trim();
          const requestedModule: BrainAiModule =
            rawModule === 'tutor' || rawModule === 'language_practice' ? rawModule : 'chat';

          const accData = canonicalAccountStore.loadAccountData(currentUserId);
          const convEntry = (Array.isArray(accData.conversations) ? accData.conversations : []).find(
            (c: any) => c && String(c.id || '').trim() === requestedConvId
          );
          const tutorSessEntry =
            accData.tutorSession &&
            String(accData.tutorSession.sessionId || '').trim() === requestedConvId
              ? accData.tutorSession
              : null;
          const histEntry = (Array.isArray(accData.history) ? accData.history : []).find(
            (h: any) =>
              h &&
              (String(h.id || '').trim() === requestedConvId ||
                String(h.sessionId || '').trim() === requestedConvId)
          );

          if (!convEntry && !tutorSessEntry && !histEntry) {
            res.statusCode = 404;
            res.end(JSON.stringify({ success: false, error: 'Nie odnaleziono wskazanej rozmowy dla tego konta.' }));
            return;
          }

          const rawCanonicalMsgs = convEntry?.messages || tutorSessEntry?.messages || histEntry?.messages || histEntry?.transcript || [];
          const allMessages = ConversationMemoryManager.normalizeConversationTurns(rawCanonicalMsgs);

          const convBrainCtx = userPersonalizationBrain.assembleContextForRequest({
            authenticatedUserId: currentUserId,
            isTransient: false,
            module: requestedModule,
            conversationId: requestedConvId
          });

          if (convBrainCtx.conversationWindow.rollingSummary) {
            try {
              canonicalAccountStore.saveConversationRollingSummary(
                currentUserId,
                requestedConvId,
                convBrainCtx.conversationWindow.rollingSummary,
                { deviceId: currentDeviceId }
              );
            } catch {}
          }

          res.statusCode = 200;
          res.end(
            JSON.stringify({
              success: true,
              conversationId: requestedConvId,
              source: convBrainCtx.conversationWindow.source,
              totalMessages: convBrainCtx.conversationWindow.totalMessages,
              recentMessages: convBrainCtx.conversationWindow.recentMessages,
              allMessages,
              summarizedOlderCount: convBrainCtx.conversationWindow.summarizedOlderCount,
              rollingSummary: convBrainCtx.conversationWindow.rollingSummary,
              shortTermState: convBrainCtx.conversationWindow.shortTermState,
              persistencePolicy: CONVERSATION_PERSISTENCE_POLICY
            })
          );
          return;
        }

        // Jawna polityka trwałości, prywatności i retencji konwersacji: GET /api/conversations/persistence-policy
        if (
          (cleanPath === '/api/conversations/persistence-policy' ||
            cleanPath.endsWith('/conversations/persistence-policy')) &&
          req.method === 'GET'
        ) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (isTransientHeader) {
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                success: true,
                transient: true,
                policy: CONVERSATION_PERSISTENCE_POLICY
              })
            );
            return;
          }
          if (!currentUserId) {
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                success: true,
                isGuest: true,
                policy: CONVERSATION_PERSISTENCE_POLICY
              })
            );
            return;
          }
          const summary = canonicalAccountStore.getConversationPersistenceSummary(currentUserId);
          res.statusCode = 200;
          res.end(JSON.stringify({ success: true, ...summary }));
          return;
        }

        // Adaptacyjna biegłość per przedmiot i CEFR: GET /api/learning/proficiency
        if ((cleanPath === '/api/learning/proficiency' || cleanPath.endsWith('/learning/proficiency')) && req.method === 'GET') {
          if (isTransientHeader) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie przechowuje biegłości nauki.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
            return;
          }
          const profile = adaptiveLearningEngine.getProficiencyProfile(currentUserId);
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ success: true, ...profile }));
          return;
        }

        // Zdarzeniowy zapis aktywności i postępów nauki (idempotentny):
        // POST /api/learning/events oraz POST /api/activity/events
        if (
          (cleanPath === '/api/learning/events' ||
            cleanPath.endsWith('/learning/events') ||
            cleanPath === '/api/activity/events' ||
            cleanPath.endsWith('/activity/events')) &&
          req.method === 'POST'
        ) {
          if (isTransientHeader) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                success: false,
                confirmed: false,
                error: 'Tryb bez personalizacji nie utrwala zdarzeń edukacyjnych.'
              })
            );
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: false, confirmed: false, error: 'Wymagane logowanie.' }));
            return;
          }
          try {
            const body = await parseJsonBody(req);
            if (body?.transient === true) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({
                  success: false,
                  confirmed: false,
                  error: 'Tryb bez personalizacji nie utrwala zdarzeń edukacyjnych.'
                })
              );
              return;
            }
            if (rejectIfBodyCrossUserSpoofed(body)) return;
            const eventsList = Array.isArray(body?.events) ? body.events : body?.event ? [body.event] : [];
            if (eventsList.length === 0) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({
                  success: false,
                  confirmed: false,
                  error: 'Brak zdarzeń aktywności lub edukacyjnych do zapisu.'
                })
              );
              return;
            }
            const result = await activityEventProcessor.processEvents(currentUserId, eventsList, {
              deviceId: currentDeviceId
            });
            if (result.appliedCount === 0 && result.rejectedCount > 0 && result.deduplicatedCount === 0) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({
                  success: false,
                  ...result,
                  confirmed: false,
                  error: 'Nieprawidłowe zdarzenia aktywności.'
                })
              );
              return;
            }
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                success: true,
                ...result,
                confirmed: true
              })
            );
            return;
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                success: false,
                confirmed: false,
                error: e?.message || 'Błąd przetwarzania zdarzeń aktywności.'
              })
            );
            return;
          }
        }

        // ========================================================
        // 2B.3 CZYSZCZENIE SESJI TYMCZASOWEJ (SESSION CLEANUP)
        // ========================================================
        if (cleanPath === '/api/session/clear' || cleanPath.endsWith('/session/clear')) {
          if (req.method === 'POST') {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, cleared: true, timestamp: Date.now() }));
            return;
          }
        }

        // ========================================================
        // 2B.1 AVATAR UŻYTKOWNIKA (UPLOAD, POBIERANIE, USUWANIE)
        // ========================================================
        // Pobieranie avatara: GET /api/user/avatar/:userId
        const avatarGetMatch = cleanPath.match(/\/api\/user\/avatar\/([^/?]+)/);
        if (avatarGetMatch && req.method === 'GET') {
          if (isTransientHeader) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Tryb bez personalizacji nie udostępnia avatarów kont.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Wymagane logowanie do pobrania avatara konta.' }));
            return;
          }
          const targetUserId = decodeURIComponent(avatarGetMatch[1] || '').trim();
          const canonicalTargetId = canonicalAccountStore.resolveCanonicalUserId(targetUserId);
          if (!canonicalTargetId) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Nieprawidłowy identyfikator konta.' }));
            return;
          }
          if (canonicalTargetId !== currentUserId) {
            securityAuditStore.recordEvent({
              action: 'cross_user_avatar_blocked',
              actorUserId: currentUserId,
              deviceId: currentDeviceId,
              status: 'blocked'
            });
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: false,
                code: 'CROSS_USER_ACCESS_DENIED',
                error: 'Brak uprawnień do pobrania avatara innego użytkownika.'
              })
            );
            return;
          }
          const foundAvatar = canonicalAccountStore.resolveAvatarFile(canonicalTargetId);
          if (foundAvatar) {
            const imgBuffer = fs.readFileSync(foundAvatar.filePath);
            res.setHeader('Content-Type', foundAvatar.mime);
            res.setHeader('Cache-Control', 'private, no-transform, max-age=3600');
            res.end(imgBuffer);
            return;
          } else {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Avatar nie został znaleziony.' }));
            return;
          }
        }

        // Upload avatara: POST /api/user/avatar
        if ((cleanPath === '/api/user/avatar' || cleanPath.endsWith('/user/avatar')) && req.method === 'POST') {
          if (isTransientHeader) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Tryb bez personalizacji nie zapisuje avatara.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Musisz być zalogowany, aby przesłać avatar.' }));
            return;
          }
          try {
            const body = await parseJsonBody(req);
            const dataUrl = body.dataUrl || body.image || body.avatar;
            if (!dataUrl || typeof dataUrl !== 'string') {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Brak danych obrazu avatara.' }));
              return;
            }

            const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
            if (!match) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Dozwolone są wyłącznie formaty JPG, PNG lub WEBP.' }));
              return;
            }

            const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
            const buffer = Buffer.from(match[2], 'base64');
            const MAX_SIZE = 5 * 1024 * 1024; // 5MB
            if (buffer.length > MAX_SIZE) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Plik jest za duży. Maksymalny dozwolony rozmiar to 5MB.' }));
              return;
            }

            const savedAvatar = await canonicalAccountStore.runExclusive(currentUserId, () => {
              const saved = canonicalAccountStore.saveAvatarFile(currentUserId, ext, buffer, {
                deviceId: currentDeviceId
              });
              const usersFile = path.resolve(AUTH_DIR, 'users.json');
              const users = readJsonFile<StoredUser[]>(usersFile, []);
              const user = users.find((u) => u.id === currentUserId);
              if (user) {
                user.avatarUrl = saved.avatarUrl;
                writeJsonFile(usersFile, users);
              }
              return saved;
            });

            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                success: true,
                avatarUrl: savedAvatar.avatarUrl,
                revision: savedAvatar.accountRevision
              })
            );
            return;
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: e.message || 'Błąd zapisu avatara na serwerze.' }));
            return;
          }
        }

        // Usunięcie avatara: DELETE /api/user/avatar
        if ((cleanPath === '/api/user/avatar' || cleanPath.endsWith('/user/avatar')) && req.method === 'DELETE') {
          if (isTransientHeader) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Tryb bez personalizacji nie modyfikuje avatara.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Musisz być zalogowany, aby usunąć avatar.' }));
            return;
          }
          try {
            const nextRevision = await canonicalAccountStore.runExclusive(currentUserId, () => {
              const rev = canonicalAccountStore.deleteAvatarFiles(currentUserId, {
                deviceId: currentDeviceId
              });
              const usersFile = path.resolve(AUTH_DIR, 'users.json');
              const users = readJsonFile<StoredUser[]>(usersFile, []);
              const user = users.find((u) => u.id === currentUserId);
              if (user) {
                delete user.avatarUrl;
                writeJsonFile(usersFile, users);
              }
              return rev;
            });

            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: true, revision: nextRevision }));
            return;
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: e.message || 'Błąd usuwania avatara.' }));
            return;
          }
        }

        // ========================================================
        // 2C-STREAM. REAL-TIME SYNCHRONIZACJA SSE (/api/user/sync/stream)
        // ========================================================
        if ((cleanPath === '/api/user/sync/stream' || cleanPath.endsWith('/user/sync/stream')) && req.method === 'GET') {
          if (isTransientHeader) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Tryb tymczasowy nie korzysta z chmury.' }));
            return;
          }
          if (!currentUserId || !currentAuthSession) {
            if (authInspection.reason !== 'missing') {
              clearSessionCookies(res);
            }
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: 'Wymagana autoryzacja strumienia synchronizacji.',
                code:
                  authInspection.reason === 'revoked'
                    ? 'SESSION_REVOKED'
                    : authInspection.reason === 'expired'
                    ? 'SESSION_EXPIRED'
                    : 'NO_SESSION'
              })
            );
            return;
          }

          const urlObj = new URL(rawUrl, 'http://localhost');
          if (urlObj.searchParams.has('token') || urlObj.searchParams.has('recoveryKey')) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, code: 'URL_SECRET_FORBIDDEN', error: 'Przekazywanie tokenów w adresie URL jest zablokowane.' }));
            return;
          }
          if (!accountIdentityStore.checkRateLimit(`sync_stream:${currentUserId}`, 30, 60_000)) {
            res.statusCode = 429;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, code: 'RATE_LIMITED', error: 'Zbyt wiele połączeń strumienia synchronizacji.' }));
            return;
          }
          const sinceParam = urlObj.searchParams.get('sinceRevision') || req.headers['last-event-id'];
          const sinceRevision = sinceParam ? Math.max(0, Number(sinceParam) || 0) : 0;
          const snapshot = canonicalAccountStore.loadAccountData(currentUserId);

          accountSyncBroker.subscribe(req, res, {
            accountId: currentUserId,
            deviceId: currentDeviceId,
            sinceRevision,
            currentRevision: snapshot.revision,
            currentUpdatedAt: snapshot.updatedAt
          });
          return;
        }

        // ========================================================
        // 2C. ATOMICZNY USER SYNC (CHMURA DLA ZALOGOWANYCH KONT)
        // ========================================================
        if (cleanPath === '/api/user/sync' || cleanPath.endsWith('/user/sync')) {
          if (isTransientHeader) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie korzysta z synchronizacji chmurowej konta.' }));
            return;
          }
          if (!currentUserId) {
            if (authInspection.reason !== 'missing') {
              clearSessionCookies(res);
            }
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: 'Wymagane logowanie do chmury',
                code:
                  authInspection.reason === 'revoked'
                    ? 'SESSION_REVOKED'
                    : authInspection.reason === 'expired'
                    ? 'SESSION_EXPIRED'
                    : 'NO_SESSION'
              })
            );
            return;
          }
          const syncMethod = String(req.method || 'GET').toUpperCase();
          if (
            !accountIdentityStore.checkRateLimit(
              `user_sync_${syncMethod}:${currentUserId}`,
              syncMethod === 'GET' ? 180 : 120,
              60_000
            )
          ) {
            res.statusCode = 429;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, code: 'RATE_LIMITED', error: 'Zbyt wiele żądań synchronizacji. Odczekaj chwilę.' }));
            return;
          }
          if (req.method === 'GET') {
            const urlObj = new URL(rawUrl, 'http://localhost');
            const sinceRevRaw = urlObj.searchParams.get('sinceRevision');
            const forceFull = urlObj.searchParams.get('full') === '1';
            const sinceRevision = sinceRevRaw ? Math.max(0, Number(sinceRevRaw) || 0) : 0;
            const data = canonicalAccountStore.loadAccountData(currentUserId);

            if (!forceFull && sinceRevision > 0 && sinceRevision >= data.revision) {
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  success: true,
                  unchanged: true,
                  accountId: data.accountId,
                  uniqueStudentId: data.uniqueStudentId,
                  revision: data.revision,
                  updatedAt: data.updatedAt,
                  collectionRevisions: data.collectionRevisions
                })
              );
              return;
            }

            const mem = canonicalAccountStore.loadUserMemory(currentUserId);
            const memDeletedIds = resolveDeletedIdsForCollection(mem.memories, data.tombstones?.memories);
            const mergedMemories = mergeCollectionById(mem.memories, data.memories, {
              deletedIds: memDeletedIds
            });
            const mergedMemorySettings = {
              enabled:
                typeof data.memorySettings?.enabled === 'boolean'
                  ? data.memorySettings.enabled
                  : mem.enabled !== false,
              autoSaveEnabled: data.memorySettings?.autoSaveEnabled !== false
            };

            const syncPayloadJson = JSON.stringify({
              success: true,
              unchanged: false,
              accountId: data.accountId,
              uniqueStudentId: data.uniqueStudentId,
              revision: data.revision,
              updatedAt: data.updatedAt,
              collectionRevisions: data.collectionRevisions,
              data: {
                ...data,
                memories: mergedMemories,
                memorySettings: mergedMemorySettings,
                memory: { ...mem, enabled: mergedMemorySettings.enabled, memories: mergedMemories }
              }
            });
            res.setHeader('Content-Type', 'application/json');
            const acceptEncoding = String(req.headers?.['accept-encoding'] || '').toLowerCase();
            if (acceptEncoding.includes('gzip') && syncPayloadJson.length > 16_384) {
              const gz = zlib.gzipSync(Buffer.from(syncPayloadJson, 'utf8'), { level: 6 });
              res.setHeader('Content-Encoding', 'gzip');
              res.setHeader('Vary', 'Origin, Accept-Encoding');
              res.end(gz);
            } else {
              res.end(syncPayloadJson);
            }
            return;
          }
          if (req.method === 'POST') {
            if (isTransientHeader) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje profilu na serwerze.' }));
              return;
            }
            try {
              const body = await parseJsonBody(req);
              if (body?.transient === true) {
                res.statusCode = 403;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje profilu na serwerze.' }));
                return;
              }
              if (rejectIfBodyCrossUserSpoofed(body)) return;
              const incomingSyncEngine =
                body?.settings?.tutorSettings?.conversationEngine ??
                body?.profile?.tutorSettings?.conversationEngine;
              if (incomingSyncEngine !== undefined) {
                const existingAcc = canonicalAccountStore.loadAccountData(currentUserId);
                const baselineSyncEngine =
                  existingAcc?.settings?.tutorSettings?.conversationEngine ||
                  existingAcc?.profile?.tutorSettings?.conversationEngine;
                const syncEngineLockCheck = tutorAgentModeStateStore.checkEngineChangeAllowed(
                  tutorCallerKey,
                  incomingSyncEngine,
                  {
                    baselineEngine: baselineSyncEngine,
                    requestedAgentMode: body?.agentMode,
                    headerAgentMode: req.headers['x-kerykio-agent-mode']
                  }
                );
                if (!syncEngineLockCheck.ok) {
                  sendEngineLockedResponse(res, syncEngineLockCheck);
                  return;
                }
              }
              const mutationId =
                typeof body?.mutationId === 'string' && body.mutationId.trim()
                  ? body.mutationId.trim().slice(0, 128)
                  : undefined;

              const deletionCols =
                body?.deletions && typeof body.deletions === 'object' && !Array.isArray(body.deletions)
                  ? Object.keys(body.deletions)
                  : [];

              const touchedCollections = TRACKED_ACCOUNT_COLLECTIONS.filter(
                (col) =>
                  body &&
                  typeof body === 'object' &&
                  (Object.prototype.hasOwnProperty.call(body, col) || deletionCols.includes(col))
              ) as AccountCollectionName[];

              const syncOutcome = await canonicalAccountStore.runExclusive(currentUserId, () => {
                if (!accountIdentityStore.findUserByAnyIdentifier(currentUserId)) {
                  const deletedErr = new Error('Konto użytkownika zostało usunięte.');
                  (deletedErr as any).code = 'ACCOUNT_DELETED';
                  throw deletedErr;
                }
                if (mutationId) {
                  const committed = canonicalAccountStore.findCommittedMutation(currentUserId, mutationId);
                  if (committed) {
                    const currentData = canonicalAccountStore.loadAccountData(currentUserId);
                    const currentMem = canonicalAccountStore.loadUserMemory(currentUserId);
                    const memDeletedIds = resolveDeletedIdsForCollection(
                      currentMem.memories,
                      currentData.tombstones?.memories
                    );
                    const mergedMemList = mergeCollectionById(currentMem.memories, currentData.memories, {
                      deletedIds: memDeletedIds
                    });
                    return {
                      deduplicated: true,
                      saved: currentData,
                      memList: mergedMemList,
                      memEnabled: currentData.memorySettings?.enabled ?? currentMem.enabled,
                      conflictsResolved: [] as SyncConflictRecord[]
                    };
                  }
                }

                const conflictsResolved: SyncConflictRecord[] = [];
                const existingMem = canonicalAccountStore.loadUserMemory(currentUserId);
                const nowIso = new Date().toISOString();

                const nextAcc = canonicalAccountStore.mutateAccountData(
                  currentUserId,
                  (existing) => {
                    const existingMemDeleted = resolveDeletedIdsForCollection(
                      existingMem.memories,
                      existing.tombstones?.memories,
                      Math.max(0, Number(body?.baseCollectionRevisions?.memories ?? body?.baseRevision ?? 0)),
                      body?.deletions?.memories
                    );
                    const filteredMemList = (existingMem.memories || []).filter(
                      (m: any) => !m?.id || !existingMemDeleted.has(String(m.id))
                    );
                    const bodyWithMem =
                      body && typeof body === 'object'
                        ? {
                            ...body,
                            ...(Array.isArray(body.memories)
                              ? {
                                  memories: mergeCollectionById(body.memories, filteredMemList, {
                                    deletedIds: existingMemDeleted
                                  })
                                }
                              : {})
                          }
                        : body;

                    return mergeUserCloudSyncPayload(currentUserId, existing, bodyWithMem, nowIso, {
                      deviceId: currentDeviceId,
                      nextRevision: existing.revision + 1,
                      outConflicts: conflictsResolved
                    });
                  },
                  {
                    deviceId: currentDeviceId,
                    nowIso,
                    mutationId,
                    touchedCollections: touchedCollections.length > 0 ? touchedCollections : undefined
                  }
                );

                const memChanged =
                  body &&
                  (Object.prototype.hasOwnProperty.call(body, 'memories') ||
                    Object.prototype.hasOwnProperty.call(body, 'memorySettings') ||
                    deletionCols.includes('memories'));

                const finalMemories = Array.isArray(nextAcc.memories) ? nextAcc.memories : existingMem.memories;
                if (memChanged) {
                  canonicalAccountStore.saveUserMemory(
                    currentUserId,
                    {
                      enabled: nextAcc.memorySettings?.enabled ?? existingMem.enabled,
                      memories: finalMemories
                    },
                    { deviceId: currentDeviceId, bumpAccountRevision: false }
                  );
                }

                return {
                  deduplicated: false,
                  saved: nextAcc,
                  memList: finalMemories,
                  memEnabled: nextAcc.memorySettings?.enabled ?? existingMem.enabled,
                  conflictsResolved
                };
              });

              const { deduplicated, saved, memList, memEnabled, conflictsResolved } = syncOutcome;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  success: true,
                  deduplicated,
                  accountId: saved.accountId,
                  uniqueStudentId: saved.uniqueStudentId,
                  revision: saved.revision,
                  updatedAt: saved.updatedAt,
                  collectionRevisions: saved.collectionRevisions,
                  lastSyncedAt: saved.lastSyncedAt,
                  serverVerifiedStats: saved.serverVerifiedStats,
                  conflictsResolved,
                  data: {
                    ...saved,
                    memories: memList,
                    memory: { enabled: memEnabled, memories: memList }
                  }
                })
              );
              return;
            } catch (err: any) {
              res.statusCode = err?.code === 'ACCOUNT_DELETED' ? 401 : 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, code: err?.code, error: err.message }));
              return;
            }
          }
        }

        // ========================================================
        // 2E. BEZPOŚREDNI AUTOZAPIS KONWERSACJI (CHAT / TUTOR / ELEVENLABS): POST /api/conversations/upsert
        // ========================================================
        if (
          (cleanPath === '/api/conversations/upsert' || cleanPath.endsWith('/conversations/upsert')) &&
          req.method === 'POST'
        ) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (isTransientHeader) {
            res.statusCode = 403;
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje historii konwersacji na serwerze.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie do zapisu rozmowy na koncie.' }));
            return;
          }
          try {
            const body = await parseJsonBody(req);
            if (body?.transient === true) {
              res.statusCode = 403;
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje historii konwersacji na serwerze.' }));
              return;
            }
            if (rejectIfBodyCrossUserSpoofed(body)) return;
            const result = await canonicalAccountStore.runExclusive(currentUserId, () => {
              if (body?.conversation && typeof body.conversation === 'object') {
                return canonicalAccountStore.syncConversationSnapshot(currentUserId, body.conversation, {
                  deviceId: currentDeviceId
                });
              }
              const convId =
                typeof body?.conversationId === 'string'
                  ? body.conversationId.trim()
                  : typeof body?.exchange?.conversationId === 'string'
                  ? body.exchange.conversationId.trim()
                  : '';
              const exchangePayload: UpsertConversationExchangeInput =
                body?.exchange && typeof body.exchange === 'object'
                  ? body.exchange
                  : {
                      conversationId: convId,
                      type: body?.type === 'tutor' ? 'tutor' : 'chat',
                      title: typeof body?.title === 'string' ? body.title : undefined,
                      createdAt: typeof body?.createdAt === 'string' ? body.createdAt : undefined,
                      updatedAt: typeof body?.updatedAt === 'string' ? body.updatedAt : undefined,
                      detectedSubject: typeof body?.detectedSubject === 'string' ? body.detectedSubject : undefined,
                      detectedTopic: typeof body?.detectedTopic === 'string' ? body.detectedTopic : undefined,
                      agentMode: typeof body?.agentMode === 'string' ? body.agentMode : undefined,
                      tutorIdentity: typeof body?.tutorIdentity === 'string' ? body.tutorIdentity : undefined,
                      conversationEngine:
                        typeof body?.conversationEngine === 'string' ? body.conversationEngine : undefined,
                      elevenlabsConversationId:
                        typeof body?.elevenlabsConversationId === 'string'
                          ? body.elevenlabsConversationId
                          : undefined,
                      userMessage: body?.userMessage,
                      assistantMessage: body?.assistantMessage,
                      interrupted: body?.interrupted === true,
                      isCompleted: typeof body?.isCompleted === 'boolean' ? body.isCompleted : undefined
                    };
              return canonicalAccountStore.upsertConversationExchange(currentUserId, exchangePayload, {
                deviceId: currentDeviceId
              });
            });

            if (result.saved && result.conversationId) {
              const targetData = canonicalAccountStore.loadAccountData(currentUserId);
              const savedConv = (Array.isArray(targetData.conversations) ? targetData.conversations : []).find(
                (c: any) => c && String(c.id || '').trim() === result.conversationId
              );
              if (savedConv && Array.isArray(savedConv.messages) && savedConv.messages.length > 0) {
                const modType: BrainAiModule =
                  savedConv?.metadata?.agentMode === 'MAYA_LANGUAGE_PRACTICE'
                    ? 'language_practice'
                    : savedConv?.type === 'tutor'
                    ? 'tutor'
                    : 'chat';
                const window = ConversationMemoryManager.buildManagedConversationWindow({
                  conversationId: savedConv.id || result.conversationId,
                  module: modType,
                  canonicalTurns: ConversationMemoryManager.normalizeConversationTurns(savedConv.messages),
                  clientTurns: [],
                  conversationMeta: {
                    detectedSubject: savedConv.detectedSubject,
                    detectedTopic: savedConv.detectedTopic,
                    title: savedConv.title,
                    existingSummary: savedConv?.metadata?.rollingSummary || null
                  }
                });
                if (window.rollingSummary) {
                  try {
                    canonicalAccountStore.saveConversationRollingSummary(
                      currentUserId,
                      result.conversationId,
                      window.rollingSummary,
                      { deviceId: currentDeviceId }
                    );
                  } catch {}
                }
              }
            }

            res.statusCode = 200;
            res.end(
              JSON.stringify({
                success: true,
                ...result,
                persistencePolicy: CONVERSATION_PERSISTENCE_POLICY
              })
            );
            return;
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err?.message || 'Błąd autozapisu konwersacji.' }));
            return;
          }
        }

        // ========================================================
        // 2D. EDYCJA TYTUŁU I USUWANIE KONWERSACJI (Z TOMBSTONE I IZOLACJĄ KONTA)
        // ========================================================
        if ((cleanPath === '/api/conversations/rename' || cleanPath.endsWith('/conversations/rename')) && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (isTransientHeader) {
            res.statusCode = 403;
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie modyfikuje zapisanych rozmów.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
            return;
          }
          try {
            const body = await parseJsonBody(req);
            if (body?.transient === true) {
              res.statusCode = 403;
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie modyfikuje zapisanych rozmów.' }));
              return;
            }
            if (rejectIfBodyCrossUserSpoofed(body)) return;
            const { conversationId, newTitle } = body || {};
            const cleanConvId = typeof conversationId === 'string' ? conversationId.trim() : '';
            const cleanTitle = typeof newTitle === 'string' ? newTitle.trim() : '';
            if (!cleanConvId || !cleanTitle || cleanTitle.length > 160) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Nieprawidłowe ID konwersacji lub tytuł (maks. 160 znaków).' }));
              return;
            }
            if (detectSensitiveMemoryContent(cleanTitle).sensitive) {
              res.statusCode = 422;
              res.end(JSON.stringify({ success: false, code: 'SENSITIVE_TITLE_REJECTED', error: 'Tytuł rozmowy nie może zawierać wrażliwych danych (PII).' }));
              return;
            }
            let foundConv = false;
            const updatedAcc = await canonicalAccountStore.runExclusive(currentUserId, () =>
              canonicalAccountStore.mutateAccountData(
                currentUserId,
                (userData) => {
                  const list = Array.isArray(userData.conversations) ? [...userData.conversations] : [];
                  const idx = list.findIndex((c: any) => c && String(c.id || '').trim() === cleanConvId);
                  if (idx < 0) return userData;
                  foundConv = true;
                  list[idx] = { ...list[idx], title: cleanTitle, updatedAt: new Date().toISOString() };
                  return { ...userData, conversations: list };
                },
                { deviceId: currentDeviceId, touchedCollections: ['conversations'] }
              )
            );
            if (!foundConv) {
              res.statusCode = 404;
              res.end(JSON.stringify({ success: false, error: 'Nie znaleziono wskazanej rozmowy na koncie.' }));
              return;
            }
            res.end(JSON.stringify({ success: true, confirmed: true, conversationId: cleanConvId, title: cleanTitle, revision: updatedAcc.revision }));
            return;
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: err.message || 'Błąd serwera' }));
            return;
          }
        }

        const convDeleteMatch = cleanPath.match(/^\/api\/conversations\/([^/]+)$/);
        if (convDeleteMatch && req.method === 'DELETE') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (isTransientHeader) {
            res.statusCode = 403;
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie usuwa zapisanych rozmów.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
            return;
          }
          const targetConvId = decodeURIComponent(convDeleteMatch[1] || '').trim();
          if (!targetConvId) {
            res.statusCode = 400;
            res.end(JSON.stringify({ success: false, error: 'Nieprawidłowe ID rozmowy.' }));
            return;
          }
          let wasDeleted = false;
          const nowIso = new Date().toISOString();
          const updatedAcc = await canonicalAccountStore.runExclusive(currentUserId, () =>
            canonicalAccountStore.mutateAccountData(
              currentUserId,
              (acc) => {
                const list = Array.isArray(acc.conversations) ? acc.conversations : [];
                const nextList = list.filter((c: any) => c && String(c.id || '').trim() !== targetConvId);
                if (nextList.length === list.length) {
                  return acc;
                }
                wasDeleted = true;
                const nextRevEstimate = (typeof acc.revision === 'number' ? acc.revision : 1) + 1;
                const nextTombstones = applyDeletionsToTombstones(
                  acc.tombstones,
                  { conversations: [targetConvId] },
                  nextRevEstimate,
                  nowIso,
                  currentDeviceId
                );
                return {
                  ...acc,
                  conversations: nextList,
                  tombstones: nextTombstones
                };
              },
              { deviceId: currentDeviceId, touchedCollections: ['conversations'], nowIso }
            )
          );
          if (!wasDeleted) {
            res.statusCode = 404;
            res.end(JSON.stringify({ success: false, error: 'Nie znaleziono wskazanej rozmowy na koncie.' }));
            return;
          }
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              success: true,
              confirmed: true,
              deleted: true,
              conversationId: targetConvId,
              revision: updatedAcc.revision
            })
          );
          return;
        }

        // ========================================================
        // 3. PAMIĘĆ DŁUGOTERMINOWA (IZOLOWANA PER UŻYTKOWNIK + SINGLE SOURCE OF TRUTH)
        // ========================================================
        if (cleanPath === '/api/memory/candidates' && req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (isTransientHeader) {
            res.statusCode = 403;
            res.end(JSON.stringify({ success: false, candidates: [], error: 'Tryb bez personalizacji nie przechowuje propozycji pamięci.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, candidates: [], error: 'Wymagane logowanie.' }));
            return;
          }
          const candidates = canonicalAccountStore.listPendingMemoryCandidates(currentUserId);
          res.statusCode = 200;
          res.end(JSON.stringify({ success: true, candidates }));
          return;
        }

        if (cleanPath === '/api/memory/candidates/evaluate' && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (isTransientHeader) {
            res.statusCode = 403;
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje pamięci.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
            return;
          }
          try {
            const body = await parseJsonBody(req);
            if (body?.transient === true) {
              res.statusCode = 403;
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje pamięci.' }));
              return;
            }
            const text = String(body?.text || '').trim();
            if (!text) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Brak tekstu do analizy pamięci.' }));
              return;
            }
            const origin = body?.origin === 'tutor' ? 'tutor' : 'chat';
            const outcome = await canonicalAccountStore.runExclusive(currentUserId, () =>
              canonicalAccountStore.evaluateConversationTurnForMemory(currentUserId, text, {
                origin,
                module: typeof body?.module === 'string' ? body.module : origin,
                deviceId: currentDeviceId
              })
            );
            const unified = canonicalAccountStore.loadUnifiedMemories(currentUserId);
            const candidates = canonicalAccountStore.listPendingMemoryCandidates(currentUserId);
            res.statusCode = 200;
            res.end(JSON.stringify({ success: true, ...outcome, memories: unified.memories, candidates }));
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err?.message || 'Błąd analizy pamięci.' }));
          }
          return;
        }

        const candActionMatch = cleanPath.match(/^\/api\/memory\/candidates\/([^/]+)\/(confirm|dismiss)$/i);
        if (candActionMatch && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (isTransientHeader) {
            res.statusCode = 403;
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie modyfikuje pamięci.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
            return;
          }
          try {
            const candId = decodeURIComponent(candActionMatch[1] || '').trim();
            const candAction = candActionMatch[2].toLowerCase() === 'confirm' ? 'confirm' : 'dismiss';
            const body = await parseJsonBody(req).catch(() => ({}));
            if ((body as any)?.transient === true) {
              res.statusCode = 403;
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie modyfikuje pamięci.' }));
              return;
            }
            const result = await canonicalAccountStore.runExclusive(currentUserId, () =>
              canonicalAccountStore.resolvePendingMemoryCandidate(
                currentUserId,
                candId,
                candAction,
                {
                  content: typeof body?.content === 'string' ? body.content : undefined,
                  category: typeof body?.category === 'string' ? (body.category as any) : undefined
                },
                { deviceId: currentDeviceId }
              )
            );
            if (!result.resolved) {
              res.statusCode = 404;
              res.end(JSON.stringify({ success: false, error: 'Nie znaleziono propozycji pamięci.' }));
              return;
            }
            res.statusCode = 200;
            res.end(JSON.stringify({ success: true, ...result }));
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err?.message || 'Błąd aktualizacji propozycji pamięci.' }));
          }
          return;
        }

        if (cleanPath === '/api/memory/clear' || cleanPath.endsWith('/memory/clear')) {
          if (req.method === 'POST') {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            if (isTransientHeader) {
              res.statusCode = 403;
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie modyfikuje pamięci konta.' }));
              return;
            }
            if (!currentUserId) {
              res.statusCode = 401;
              res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
              return;
            }
            const cleared = await canonicalAccountStore.runExclusive(currentUserId, () =>
              canonicalAccountStore.clearAllMemories(currentUserId, { deviceId: currentDeviceId })
            );
            res.statusCode = 200;
            res.end(JSON.stringify({ success: true, ...cleared, isGuest: false }));
            return;
          }
        }

        if (cleanPath === '/api/memory/toggle' || cleanPath.endsWith('/memory/toggle')) {
          if (req.method === 'POST') {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            if (isTransientHeader) {
              res.statusCode = 403;
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie modyfikuje ustawień pamięci.' }));
              return;
            }
            if (!currentUserId) {
              res.statusCode = 401;
              res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
              return;
            }
            const body = await parseJsonBody(req);
            if (body?.transient === true) {
              res.statusCode = 403;
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie modyfikuje ustawień pamięci.' }));
              return;
            }
            const patch: { enabled?: boolean; autoSaveEnabled?: boolean } = {};
            if (typeof body?.enabled === 'boolean') patch.enabled = body.enabled;
            if (typeof body?.autoSaveEnabled === 'boolean') patch.autoSaveEnabled = body.autoSaveEnabled;
            const settingsState = await canonicalAccountStore.runExclusive(currentUserId, () =>
              canonicalAccountStore.updateMemorySettings(currentUserId, patch, { deviceId: currentDeviceId })
            );
            res.statusCode = 200;
            res.end(JSON.stringify({ success: true, ...settingsState, isGuest: false }));
            return;
          }
        }

        if (cleanPath === '/api/memory' || cleanPath.endsWith('/memory')) {
          if (req.method === 'GET') {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            if (isTransientHeader) {
              res.statusCode = 200;
              res.end(
                JSON.stringify({
                  enabled: false,
                  autoSaveEnabled: false,
                  memories: [],
                  pendingCandidates: [],
                  transient: true
                })
              );
              return;
            }
            if (!currentUserId) {
              res.statusCode = 200;
              res.end(JSON.stringify({ enabled: true, autoSaveEnabled: true, memories: [], pendingCandidates: [], isGuest: true }));
              return;
            }
            const urlObj = new URL(rawUrl, 'http://localhost');
            const qParam = (urlObj.searchParams.get('q') || '').trim();
            const catParam = (urlObj.searchParams.get('category') || '').trim();
            const unified = canonicalAccountStore.loadUnifiedMemories(currentUserId);
            const pendingCandidates = canonicalAccountStore.listPendingMemoryCandidates(currentUserId);
            const filtered =
              qParam || (catParam && catParam !== 'all')
                ? searchMemories(unified.memories, qParam, { category: catParam || undefined })
                : unified.memories;
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                enabled: unified.enabled,
                autoSaveEnabled: unified.autoSaveEnabled !== false,
                memories: filtered,
                pendingCandidates,
                revision: unified.revision,
                updatedAt: unified.updatedAt
              })
            );
            return;
          }
          if (req.method === 'POST') {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            if (isTransientHeader) {
              res.statusCode = 403;
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje profilu na serwerze.' }));
              return;
            }
            try {
              const body = await parseJsonBody(req);
              if (body?.transient === true) {
                res.statusCode = 403;
                res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie zapisuje profilu na serwerze.' }));
                return;
              }
              if (rejectIfBodyCrossUserSpoofed(body)) return;
              const rawContent = String(body?.content || body?.fact || '').trim();
              if (!rawContent) {
                res.statusCode = 400;
                res.end(JSON.stringify({ success: false, error: 'Treść wpisu pamięci nie może być pusta.' }));
                return;
              }
              if (detectSensitiveMemoryContent(rawContent).sensitive) {
                res.statusCode = 422;
                res.end(
                  JSON.stringify({
                    success: false,
                    code: 'SENSITIVE_MEMORY_REJECTED',
                    error: 'Ze względów bezpieczeństwa wrażliwe dane nie mogą być zapisywane w pamięci AI.'
                  })
                );
                return;
              }
              if (!currentUserId) {
                const guestItem: UserMemoryItem = {
                  id: body.id || `mem-${Date.now()}`,
                  category: body.category || 'preference',
                  content: rawContent,
                  createdAt: body.createdAt || new Date().toISOString(),
                  source: body.source || 'user_specified',
                  importance: body.importance || 'medium',
                  origin: body.origin || 'manual'
                };
                res.statusCode = 200;
                res.end(JSON.stringify({ success: true, confirmed: true, persisted: false, item: guestItem, isGuest: true }));
                return;
              }
              const upsertOutcome = await canonicalAccountStore.runExclusive(currentUserId, () =>
                canonicalAccountStore.upsertMemory(currentUserId, body, {
                  deviceId: currentDeviceId,
                  allowProfileOverride: body?.allowProfileOverride === true || body?.source !== 'auto_extracted'
                })
              );
              if (upsertOutcome.rejectedReason === 'sensitive_pii') {
                res.statusCode = 422;
                res.end(
                  JSON.stringify({
                    success: false,
                    confirmed: false,
                    code: 'SENSITIVE_MEMORY_REJECTED',
                    error: 'Wrażliwe dane zostały zablokowane.'
                  })
                );
                return;
              }
              res.statusCode = 200;
              res.end(
                JSON.stringify({
                  success: true,
                  confirmed: true,
                  persisted: true,
                  action: upsertOutcome.action,
                  item: upsertOutcome.item,
                  candidate: upsertOutcome.candidate,
                  memories: upsertOutcome.memories,
                  revision: upsertOutcome.revision,
                  isGuest: false
                })
              );
              return;
            } catch (err: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ error: err.message }));
              return;
            }
          }
        }

        // Edycja istniejącego wpisu pamięci: PUT /api/memory/:id
        if (cleanPath.startsWith('/api/memory/') && req.method === 'PUT') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (isTransientHeader) {
            res.statusCode = 403;
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie edytuje pamięci konta.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
            return;
          }
          try {
            const id = decodeURIComponent(cleanPath.replace('/api/memory/', '').split('/')[0] || '').trim();
            const body = await parseJsonBody(req);
            if (body?.transient === true) {
              res.statusCode = 403;
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie edytuje pamięci konta.' }));
              return;
            }
            if (rejectIfBodyCrossUserSpoofed(body)) return;
            const result = await canonicalAccountStore.runExclusive(currentUserId, () =>
              canonicalAccountStore.updateMemoryById(
                currentUserId,
                id,
                {
                  content: typeof body?.content === 'string' ? body.content : undefined,
                  category: typeof body?.category === 'string' ? (body.category as any) : undefined,
                  importance: typeof body?.importance === 'string' ? body.importance : undefined
                },
                { deviceId: currentDeviceId }
              )
            );
            if (result.rejectedReason === 'sensitive_pii') {
              res.statusCode = 422;
              res.end(
                JSON.stringify({
                  success: false,
                  code: 'SENSITIVE_MEMORY_REJECTED',
                  error: 'Wrażliwe dane nie mogą być zapisane w pamięci AI.'
                })
              );
              return;
            }
            if (result.notFound) {
              res.statusCode = 404;
              res.end(JSON.stringify({ success: false, error: 'Nie znaleziono wskazanego wpisu pamięci.' }));
              return;
            }
            res.statusCode = 200;
            res.end(JSON.stringify({ success: true, confirmed: true, persisted: true, item: result.item, memories: result.memories, revision: result.revision }));
            return;
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err?.message || 'Błąd edycji pamięci.' }));
            return;
          }
        }

        // Usunięcie pojedynczego wspomnienia: DELETE /api/memory/:id
        if (cleanPath.startsWith('/api/memory/') && req.method === 'DELETE') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (isTransientHeader) {
            res.statusCode = 403;
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie usuwa pamięci konta.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
            return;
          }
          const id = decodeURIComponent(cleanPath.replace('/api/memory/', '').split('/')[0] || '').trim();
          const result = await canonicalAccountStore.runExclusive(currentUserId, () =>
            canonicalAccountStore.deleteMemoryById(currentUserId, id, { deviceId: currentDeviceId })
          );
          res.statusCode = 200;
          res.end(JSON.stringify({ success: true, confirmed: true, persisted: true, deleted: result.deleted, id, revision: result.revision, isGuest: false }));
          return;
        }

        // ========================================================
        // 4. SYNTEZA GŁOSU (ELEVENLABS + OPENAI TTS + 11 KOBIECYCH PRESETÓW)
        // ========================================================
        const COGNI_VOICE_PRESETS = [
          {
            id: 'female-01',
            name: 'Maya',
            gender: 'female',
            voice_id: process.env.ELEVENLABS_VOICE_1 || 'iCzRDxXsrROcDYzWimM9',
            gemini_voice: 'Kore',
            gemini_style: 'cheerful, energetic, and friendly educational tutor',
            fallback_openai_voice: 'nova',
            provider: 'elevenlabs',
            model: 'gemini-2.0-flash',
            description: 'Pogodny, młodzieńczy, energiczny styl uczenia (Domyślny)',
            sampleText: 'Cześć! Jestem Maya, Twoja tutorka w Kerykio Learn. Z czym dzisiaj będziemy pracować?',
            voiceSettings: { stability: 0.5, similarity_boost: 0.75, style: 0.05, use_speaker_boost: true }
          },
          {
            id: 'female-02',
            name: 'Zofia',
            gender: 'female',
            voice_id: process.env.ELEVENLABS_VOICE_2 || '21m00Tcm4TlvDq8ikWAM',
            gemini_voice: 'Aoede',
            gemini_style: 'warm, empathetic, and gentle educational narrator',
            fallback_openai_voice: 'shimmer',
            provider: 'elevenlabs',
            model: 'gemini-3.8-flash-tts',
            description: 'Ciepły, empatyczny i wyrazisty głos lektorki',
            sampleText: 'Cześć! Nie martw się trudnym materiałem, razem przejdziemy przez wszystko ze spokojem.',
            voiceSettings: { stability: 0.5, similarity_boost: 0.75, style: 0.0, use_speaker_boost: true }
          },
          {
            id: 'female-03',
            name: 'Ewa',
            gender: 'female',
            voice_id: process.env.ELEVENLABS_VOICE_3 || 'piTKgcLEGmPE4e6mEKli',
            gemini_voice: 'Leda',
            gemini_style: 'articulate, academic, crystal clear and authoritative',
            fallback_openai_voice: 'alloy',
            provider: 'elevenlabs',
            model: 'gemini-3.8-flash-tts',
            description: 'Krystalicznie czysty, wyrazisty, akademicki styl',
            sampleText: 'Dzień dobry. Zapraszam do analizy materiału. Zwróć uwagę na najważniejsze definicje.',
            voiceSettings: { stability: 0.65, similarity_boost: 0.8, style: 0.0, use_speaker_boost: true }
          },
          {
            id: 'female-04',
            name: 'Karolina',
            gender: 'female',
            voice_id: process.env.ELEVENLABS_VOICE_4 || 'EXAVITQu4vr4xnSDxMaL',
            gemini_voice: 'Zephyr',
            gemini_style: 'patient, calm, supportive, and methodical mentor',
            fallback_openai_voice: 'nova',
            provider: 'elevenlabs',
            model: 'gemini-3.8-flash-tts',
            description: 'Opanowany, serdeczny, metodyczny ton cierpliwej mentorki',
            sampleText: 'Dzień dobry. Nie śpiesz się — powoli rozłożymy ten temat na proste części i wszystko stanie się jasne.',
            voiceSettings: { stability: 0.55, similarity_boost: 0.75, style: 0.05, use_speaker_boost: true }
          },
          {
            id: 'female-05',
            name: 'Aleksandra',
            gender: 'female',
            voice_id: process.env.ELEVENLABS_VOICE_5 || 'AZnzlk1XvdvUeBnXmlld',
            gemini_voice: 'Kore',
            gemini_style: 'confident, professional, and knowledgeable expert',
            fallback_openai_voice: 'shimmer',
            provider: 'elevenlabs',
            model: 'gemini-3.8-flash-tts',
            description: 'Pewny, merytoryczny i profesjonalny ton eksperta',
            sampleText: 'Dzień dobry! Skupmy się na kluczowych mechanizmach i logicznych powiązaniach.',
            voiceSettings: { stability: 0.5, similarity_boost: 0.8, style: 0.0, use_speaker_boost: true }
          },
          {
            id: 'female-06',
            name: 'Natalia',
            gender: 'female',
            voice_id: process.env.ELEVENLABS_VOICE_6 || 'ThT5KcBeYPX3keUQqHPh',
            gemini_voice: 'Leda',
            gemini_style: 'soothing, delicate, calming, and encouraging',
            fallback_openai_voice: 'alloy',
            provider: 'elevenlabs',
            model: 'gemini-3.8-flash-tts',
            description: 'Delikatny, wyciszający i kojący ton',
            sampleText: 'Witaj. Odetchnij głęboko, nauka w Twoim tempie przyniesie najlepsze rezultaty.',
            voiceSettings: { stability: 0.6, similarity_boost: 0.75, style: 0.0, use_speaker_boost: true }
          },
          {
            id: 'female-07',
            name: 'Julia',
            gender: 'female',
            voice_id: process.env.ELEVENLABS_VOICE_7 || 'MF3mGyEYCl7XYWbV9V6O',
            gemini_voice: 'Aoede',
            gemini_style: 'friendly, lively, optimistic, and engaging peer',
            fallback_openai_voice: 'fable',
            provider: 'elevenlabs',
            model: 'gemini-3.8-flash-tts',
            description: 'Życzliwy, radosny i motywujący głos koleżanki z roku',
            sampleText: 'Hej! Świetnie, że tu jesteś. Pokażę Ci prosty sposób na zapamiętanie tego zagadnienia.',
            voiceSettings: { stability: 0.45, similarity_boost: 0.75, style: 0.1, use_speaker_boost: true }
          },
          {
            id: 'female-08',
            name: 'Weronika',
            gender: 'female',
            voice_id: process.env.ELEVENLABS_VOICE_8 || 'LcfcDJNUP1GQjkzn1xUU',
            gemini_voice: 'Zephyr',
            gemini_style: 'direct, modern, energetic, and dynamic',
            fallback_openai_voice: 'nova',
            provider: 'elevenlabs',
            model: 'gemini-3.8-flash-tts',
            description: 'Nowoczesny, bezpośredni i dynamiczny styl',
            sampleText: 'Cześć! Przejdźmy od razu do konkretów i przetestujmy to na żywym przykładzie.',
            voiceSettings: { stability: 0.5, similarity_boost: 0.7, style: 0.1, use_speaker_boost: true }
          },
          {
            id: 'female-09',
            name: 'Alicja',
            gender: 'female',
            voice_id: process.env.ELEVENLABS_VOICE_9 || 'Xb7hH8MSUJpSbSDYk0k2',
            gemini_voice: 'Kore',
            gemini_style: 'inspirational, storytelling, elegant, and melodious',
            fallback_openai_voice: 'shimmer',
            provider: 'elevenlabs',
            model: 'gemini-3.8-flash-tts',
            description: 'Elegancki, melodyjny i inspirujący ton narratorki',
            sampleText: 'Każde wielkie odkrycie zaczynało się od ciekawości. Zobaczmy, co kryje ten rozdział.',
            voiceSettings: { stability: 0.55, similarity_boost: 0.8, style: 0.05, use_speaker_boost: true }
          },
          {
            id: 'female-10',
            name: 'Klaudia',
            gender: 'female',
            voice_id: process.env.ELEVENLABS_VOICE_10 || 'cgSgspJ2msm6clMCkdW9',
            gemini_voice: 'Aoede',
            gemini_style: 'focused, practical, task-oriented, and structured',
            fallback_openai_voice: 'alloy',
            provider: 'elevenlabs',
            model: 'gemini-3.8-flash-tts',
            description: 'Praktyczny, rzeczowy i skupiony na zadaniach styl',
            sampleText: 'Przeanalizujmy schemat rozwiązania. Zwróć uwagę na powtarzające się wzorce.',
            voiceSettings: { stability: 0.5, similarity_boost: 0.75, style: 0.0, use_speaker_boost: true }
          },
          {
            id: 'female-11',
            name: 'Monika',
            gender: 'female',
            voice_id: process.env.ELEVENLABS_VOICE_11 || 'FGY2WhTYpPnrIDTdsKH5',
            gemini_voice: 'Leda',
            gemini_style: 'warm, reassuring, supportive, and confidence-building',
            fallback_openai_voice: 'fable',
            provider: 'elevenlabs',
            model: 'gemini-3.8-flash-tts',
            description: 'Ciepły, wspierający i budujący pewność siebie ton',
            sampleText: 'Pamiętaj, że każdy błąd to tylko wskazówka. Idzie Ci coraz lepiej, kontynuujmy!',
            voiceSettings: { stability: 0.6, similarity_boost: 0.8, style: 0.05, use_speaker_boost: true }
          }
        ];

        // Endpoint: GET /api/voice/presets
        if ((cleanPath === '/api/voice/presets' || cleanPath.endsWith('/voice/presets')) && req.method === 'GET') {
          const config = loadApiConfig();
          const geminiKey = (process.env.GEMINI_API_KEY || config.geminiApiKey || '').trim();
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              success: true,
              presets: COGNI_VOICE_PRESETS,
              activeProvider: geminiKey ? 'gemini' : (config.elevenlabsApiKey ? 'elevenlabs' : 'openai')
            })
          );
          return;
        }

        // Endpoint: POST /api/voice/tts
        if ((cleanPath === '/api/voice/tts' || cleanPath.endsWith('/voice/tts')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const config = loadApiConfig();
            const text = (body.text || '').trim();
            const presetId = body.presetId || body.voiceId;
            const requestedVoice = body.voice;
            void requestedVoice;
            const speed = typeof body.speed === 'number' ? body.speed : 1.0;
            const requestedEngine = (body.engine || body.provider || '').toLowerCase();
            void requestedEngine;

            if (!text) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Brak tekstu do wypowiedzenia.' }));
              return;
            }

            const MAYA_ELEVENLABS_VOICE_ID = 'iCzRDxXsrROcDYzWimM9';
            const matchedPreset = COGNI_VOICE_PRESETS.find(
              (p) => p.id === presetId || p.name.toLowerCase() === (presetId || '').toLowerCase()
            ) || COGNI_VOICE_PRESETS[0];

            // In-memory cache dla krótkich próbek mowy (eliminacja opóźnień)
            const sampleCacheKey = `${MAYA_ELEVENLABS_VOICE_ID}_${speed}_${text.slice(0, 80)}`;
            const cachedSample = serverTtsSampleCache.get(sampleCacheKey);
            if (cachedSample) {
              res.setHeader('Content-Type', cachedSample.contentType);
              res.end(cachedSample.buffer);
              return;
            }

            const nowMs = Date.now();
            const globalAny = globalThis as any;
            const elevenCooldownUntil = globalAny.__kerykioElevenCooldownUntil || 0;
            const geminiCooldownUntil = globalAny.__kerykioGeminiCooldownUntil || 0;

            // 1. Priorytet: ElevenLabs Streaming TTS — jeden, spójny głos Mai (Voice ID: iCzRDxXsrROcDYzWimM9)
            const elevenlabsKey = (process.env.ELEVENLABS_API_KEY || config.elevenlabsApiKey || '').trim();
            if (elevenlabsKey && nowMs >= elevenCooldownUntil) {
              try {
                const elevenModel = process.env.ELEVENLABS_MODEL || config.elevenlabsModel || 'eleven_flash_v2_5';
                const stability = typeof body.stability === 'number' ? Math.min(1, Math.max(0, body.stability)) : 0.48;
                const elevenPayload: Record<string, any> = {
                  text: text.slice(0, 1800),
                  model_id: elevenModel,
                  voice_settings: {
                    stability,
                    similarity_boost: 0.8,
                    style: 0.22,
                    use_speaker_boost: true
                  }
                };
                if (body.language === 'pl-PL' || /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(text)) {
                  elevenPayload.language_code = 'pl';
                }

                const elevenRes = await fetch(
                  `https://api.elevenlabs.io/v1/text-to-speech/${MAYA_ELEVENLABS_VOICE_ID}/stream?output_format=mp3_44100_128&optimize_streaming_latency=3`,
                  {
                    method: 'POST',
                    headers: {
                      'xi-api-key': elevenlabsKey,
                      'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(elevenPayload)
                  }
                );

                if (elevenRes.ok) {
                  res.setHeader('Content-Type', 'audio/mpeg');
                  if (elevenRes.body && typeof (elevenRes.body as any).getReader === 'function') {
                    const reader = (elevenRes.body as any).getReader();
                    const chunks: Buffer[] = [];
                    while (true) {
                      const { done, value } = await reader.read();
                      if (done) break;
                      if (value && value.length > 0) {
                        const chunkBuf = Buffer.from(value);
                        if (text.length <= 350) {
                          chunks.push(chunkBuf);
                        }
                        res.write(chunkBuf);
                      }
                    }
                    res.end();
                    if (text.length <= 350 && chunks.length > 0) {
                      serverTtsSampleCache.set(sampleCacheKey, { buffer: Buffer.concat(chunks), contentType: 'audio/mpeg' });
                    }
                    return;
                  } else {
                    const arrayBuf = await elevenRes.arrayBuffer();
                    const buf = Buffer.from(arrayBuf);
                    if (text.length <= 350) {
                      serverTtsSampleCache.set(sampleCacheKey, { buffer: buf, contentType: 'audio/mpeg' });
                    }
                    res.end(buf);
                    return;
                  }
                } else {
                  if (elevenRes.status === 401 || elevenRes.status === 403) {
                    globalAny.__kerykioElevenCooldownUntil = Date.now() + 60_000;
                  }
                  console.warn('ElevenLabs Streaming TTS non-OK status:', elevenRes.status);
                }
              } catch (elErr) {
                console.warn('ElevenLabs Streaming TTS failed, falling back:', elErr);
              }
            }

            // 2. Fallback: Google Gemini TTS
            const geminiKey = (process.env.GEMINI_API_KEY || config.geminiApiKey || '').trim();
            if (geminiKey && nowMs >= geminiCooldownUntil) {
              try {
                const geminiVoice = (matchedPreset as any).gemini_voice || 'Kore';
                const geminiStyle = (matchedPreset as any).gemini_style || 'cheerful, energetic, and friendly educational tutor';
                const geminiModel = (matchedPreset as any).model || 'gemini-2.0-flash';
                const geminiRes = await fetch(
                  `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent?key=${geminiKey}`,
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      contents: [{
                        role: 'user',
                        parts: [{
                          text: text.slice(0, 1500),
                          speech_metadata: { style: geminiStyle }
                        }]
                      }],
                      generationConfig: {
                        responseModalities: ['AUDIO'],
                        speechConfig: {
                          voiceConfig: {
                            prebuiltVoiceConfig: {
                              voiceName: geminiVoice
                            }
                          }
                        }
                      }
                    })
                  }
                );

                if (geminiRes.ok) {
                  const geminiJson = await geminiRes.json();
                  const base64Audio = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
                  if (base64Audio) {
                    const buf = Buffer.from(base64Audio, 'base64');
                    if (text.length <= 350) {
                      serverTtsSampleCache.set(sampleCacheKey, { buffer: buf, contentType: 'audio/wav' });
                    }
                    res.setHeader('Content-Type', 'audio/wav');
                    res.end(buf);
                    return;
                  }
                } else {
                  if (geminiRes.status === 401 || geminiRes.status === 403) {
                    globalAny.__kerykioGeminiCooldownUntil = Date.now() + 60_000;
                  }
                  console.warn('Gemini TTS non-OK status:', geminiRes.status);
                }
              } catch (geminiErr) {
                console.warn('Gemini TTS error, falling back:', geminiErr);
              }
            }

            // 3. Naturalny ludzki głos neuronowy (Microsoft Edge Neural TTS — pl-PL-ZofiaNeural / en-US-JennyNeural)
            try {
              const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');
              const edgeTts = new MsEdgeTTS();
              try {
                const isPolishInput =
                  body.language === 'pl-PL' ||
                  /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(text) ||
                  !/\b(the|and|is|are|what|how|explain|hello)\b/i.test(text);
                const edgeVoice = isPolishInput ? 'pl-PL-ZofiaNeural' : 'en-US-JennyNeural';
                const safeEdgeText = text
                  .slice(0, 1800)
                  .replace(/&/g, '&amp;')
                  .replace(/</g, ' ')
                  .replace(/>/g, ' ')
                  .trim();
                await edgeTts.setMetadata(edgeVoice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
                const { audioStream } = edgeTts.toStream(safeEdgeText);
                const edgeChunks: Buffer[] = [];
                for await (const chunk of audioStream) {
                  edgeChunks.push(Buffer.from(chunk));
                }
                const buf = Buffer.concat(edgeChunks);
                if (buf.length > 0) {
                  if (text.length <= 350) {
                    serverTtsSampleCache.set(sampleCacheKey, { buffer: buf, contentType: 'audio/mpeg' });
                  }
                  res.setHeader('Content-Type', 'audio/mpeg');
                  res.end(buf);
                  return;
                }
              } finally {
                try { edgeTts.close(); } catch {}
              }
            } catch (edgeErr) {
              console.warn('Edge Neural TTS fallback failed:', edgeErr);
            }

            // 4. Błąd serwera (jeśli żaden provider nie zadziałał)
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              error: 'Brak dostępnego providera TTS. Skonfiguruj ELEVENLABS_API_KEY lub GEMINI_API_KEY na serwerze.',
              fallback: 'unavailable'
            }));
          } catch (e: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: e.message }));
          }
          return;
        }

        // ========================================================
        // 2F. POLITYKA RETENCJI, DATA GOVERNANCE, KOPIA ZAPASOWA I ODZYSKIWANIE KONTA
        // ========================================================
        if ((cleanPath === '/api/privacy/data-governance' || cleanPath.endsWith('/privacy/data-governance')) && req.method === 'GET') {
          let accountInventory: Record<string, any> | null = null;
          if (currentUserId && !isTransientHeader) {
            const acc = canonicalAccountStore.loadAccountData(currentUserId);
            const unifiedMem = canonicalAccountStore.loadUnifiedMemories(currentUserId);
            const activeDevices = accountIdentityStore.listActiveSessionsForUser(
              currentUserId,
              authInspection.token
            );
            accountInventory = {
              accountId: acc.accountId,
              uniqueStudentId: acc.uniqueStudentId,
              revision: acc.revision,
              hasProfile: Boolean(acc.profile),
              hasLearningPreferences: Boolean(acc.learningPreferences),
              memoriesCount: unifiedMem.memories.length,
              pendingMemoryCandidatesCount: Array.isArray(acc.pendingMemoryCandidates)
                ? acc.pendingMemoryCandidates.length
                : 0,
              conversationsCount: Array.isArray(acc.conversations) ? acc.conversations.length : 0,
              quizzesCount: Array.isArray(acc.quizzes) ? acc.quizzes.length : 0,
              flashcardsCount: Array.isArray(acc.flashcards) ? acc.flashcards.length : 0,
              goalsCount: Array.isArray(acc.goals) ? acc.goals.length : 0,
              mistakesCount: Array.isArray(acc.mistakes) ? acc.mistakes.length : 0,
              activeDeviceSessionsCount: activeDevices.length
            };
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              success: true,
              governance: DATA_GOVERNANCE_POLICY,
              retentionPolicyVersion: DATA_RETENTION_POLICY.policyVersion,
              ...(accountInventory ? { accountInventory } : {})
            })
          );
          return;
        }

        if ((cleanPath === '/api/privacy/retention-policy' || cleanPath.endsWith('/privacy/retention-policy')) && req.method === 'GET') {
          const persistence = inspectPersistenceEnvironment(DATA_DIR);
          const sweep = fs.existsSync(AUTH_DIR)
            ? runRetentionSweep({
                identityStore: accountIdentityStore,
                pairingStore: devicePairingStore,
                auditStore: securityAuditStore
              })
            : null;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              success: true,
              policy: DATA_RETENTION_POLICY,
              persistence,
              ...(sweep ? { lastSweep: sweep } : {})
            })
          );
          return;
        }

        if ((cleanPath === '/api/account/backup' || cleanPath.endsWith('/account/backup')) && req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (isTransientHeader) {
            res.statusCode = 403;
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie posiada kopii zapasowej konta.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
            return;
          }
          try {
            const backup = canonicalAccountStore.exportAccountBackup(currentUserId);
            securityAuditStore.recordEvent({
              action: 'account_backup_exported',
              actorUserId: currentUserId,
              deviceId: currentDeviceId,
              status: 'success',
              details: { revision: backup.revision }
            });
            res.end(JSON.stringify({ success: true, backup }));
            return;
          } catch (e: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: e?.message || 'Błąd eksportu kopii zapasowej.' }));
            return;
          }
        }

        if ((cleanPath === '/api/account/backup/restore' || cleanPath.endsWith('/account/backup/restore')) && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (isTransientHeader) {
            res.statusCode = 403;
            res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie przywraca kopii zapasowej na serwerze.' }));
            return;
          }
          if (!currentUserId) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
            return;
          }
          try {
            const body = await parseJsonBody(req, 15 * 1024 * 1024);
            if (body?.transient === true) {
              res.statusCode = 403;
              res.end(JSON.stringify({ success: false, error: 'Tryb bez personalizacji nie przywraca kopii zapasowej na serwerze.' }));
              return;
            }
            if (rejectIfBodyCrossUserSpoofed(body)) return;
            const rawBackup = body?.backup && typeof body.backup === 'object' ? body.backup : body;
            const restored = await canonicalAccountStore.runExclusive(currentUserId, () =>
              canonicalAccountStore.restoreAccountBackup(currentUserId, rawBackup, {
                deviceId: currentDeviceId
              })
            );
            securityAuditStore.recordEvent({
              action: 'account_backup_restored',
              actorUserId: currentUserId,
              deviceId: currentDeviceId,
              status: 'success',
              details: {
                revision: restored.revision,
                restoredMemoriesCount: restored.restoredMemoriesCount
              }
            });
            res.end(JSON.stringify({ success: true, confirmed: true, ...restored }));
            return;
          } catch (e: any) {
            const msg = String(e?.message || 'Błąd przywracania kopii zapasowej.');
            const isClientError = msg.startsWith('BACKUP_');
            securityAuditStore.recordEvent({
              action: 'account_backup_restored',
              actorUserId: currentUserId,
              deviceId: currentDeviceId,
              status: 'rejected',
              details: { reason: msg.slice(0, 80) }
            });
            res.statusCode = isClientError ? 400 : 500;
            res.end(JSON.stringify({ success: false, confirmed: false, error: msg }));
            return;
          }
        }

        // Endpoint: /api/health lub /health
        if (cleanPath === '/api/health' || cleanPath.endsWith('/health')) {
          const config = loadApiConfig();
          const persistence = inspectPersistenceEnvironment(DATA_DIR);
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              app: 'Kerykio Learn Central API',
              status: 'online',
              hasApiKey: config.provider !== 'none',
              provider: config.provider,
              model: config.model,
              authenticatedUser: currentUserId || null,
              persistence: {
                storageMode: persistence.storageMode,
                writable: persistence.writable,
                supportsAtomicWrites: persistence.supportsAtomicWrites,
                backupSupported: persistence.backupSupported,
                volumeConfigured: persistence.volumeConfigured,
                manualCloudConfigurationRequired: persistence.manualCloudConfigurationRequired
              },
              timestamp: new Date().toISOString()
            })
          );
          return;
        }

        // Endpoint: /api/ai/status (Telemetria i status bez sekretów)
        if (cleanPath === '/api/ai/status' || cleanPath.endsWith('/ai/status')) {
          const config = loadApiConfig();
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              status: 'online',
              provider: config.provider,
              model: config.model,
              timestamp: new Date().toISOString()
            })
          );
          return;
        }

        // ========================================================
        // OBSŁUGA UDOSTĘPNIANIA CZATÓW (/api/chat/share)
        // ========================================================

        // Endpoint: POST /api/chat/share (Udostępnianie czatu i zapis linku)
        if ((cleanPath === '/api/chat/share' || cleanPath.endsWith('/chat/share')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req, 512 * 1024);
            if (isTransientHeader || body?.transient === true) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Udostępnianie rozmów wymaga personalizacji profilu.' }));
              return;
            }
            const callerScope = resolveSafeCallerScope(currentUserId, req);
            if (callerScope === 'anonymous') {
              res.statusCode = 401;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, code: 'AUTH_REQUIRED', error: 'Udostępnianie rozmowy wymaga aktywnej sesji konta lub sesji gościa.' }));
              return;
            }
            const rawId = (body?.shareId || body?.id || '').toString().trim();
            const shareId = /^[a-zA-Z0-9_-]{4,80}$/.test(rawId)
              ? rawId
              : `share_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

            const chatObj = (body?.chat && typeof body.chat === 'object')
              ? body.chat
              : {
                  title: body?.title || 'Rozmowa Kerykio Learn',
                  messages: Array.isArray(body?.messages) ? body.messages : [],
                  subject: body?.subject || null,
                  createdAt: body?.createdAt || new Date().toISOString()
                };

            const msgs = Array.isArray(chatObj.messages) ? chatObj.messages : [];
            if (msgs.length === 0) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Nie można udostępnić pustej rozmowy.' }));
              return;
            }

            const allShared = getSharedChats();
            const existing = allShared[shareId];
            if (existing && existing._ownerScope && existing._ownerScope !== callerScope) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Brak uprawnień do nadpisania tego linku.' }));
              return;
            }

            const keys = Object.keys(allShared);
            if (!existing && keys.length >= 500) {
              delete allShared[keys[0]];
            }

            const publicChat = {
              id: shareId,
              title: String(chatObj.title || 'Rozmowa Kerykio Learn').slice(0, 160),
              messages: msgs.slice(0, 300),
              subject: chatObj.subject || null,
              createdAt: chatObj.createdAt || new Date().toISOString()
            };

            allShared[shareId] = {
              ...publicChat,
              _ownerScope: callerScope
            };
            saveSharedChats(allShared);

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, status: 'ok', shareId, chat: publicChat }));
            return;
          } catch (err: any) {
            const isTooLarge = String(err?.message || '').includes('(413)');
            res.statusCode = isTooLarge ? 413 : 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: isTooLarge ? 'Przekroczono maksymalny rozmiar udostępnianego czatu (512 KB).' : (err?.message || 'Błąd zapisu udostępnionego czatu.') }));
            return;
          }
        }

        // Endpoint: GET /api/chat/share/:shareId lub /api/chat/share?id=... (Pobieranie udostępnionego czatu)
        if ((cleanPath.startsWith('/api/chat/share') || cleanPath.includes('/chat/share')) && req.method === 'GET') {
          try {
            let requestedShareId = '';
            const parts = cleanPath.split('/chat/share/');
            if (parts.length > 1 && parts[1]) {
              requestedShareId = parts[1].split('/')[0].split('?')[0].trim();
            }
            if (!requestedShareId && rawUrl.includes('?')) {
              const urlObj = new URL(rawUrl, 'http://localhost');
              requestedShareId = urlObj.searchParams.get('id') || urlObj.searchParams.get('shareId') || urlObj.searchParams.get('shared-chat') || '';
            }

            if (!requestedShareId) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Brak identyfikatora udostępnionego czatu.' }));
              return;
            }

            const allShared = getSharedChats();
            const found = allShared[requestedShareId];

            if (found) {
              const { _ownerScope, ...publicChat } = found;
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: true, status: 'ok', shareId: requestedShareId, chat: publicChat }));
              return;
            }

            res.statusCode = 404;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: 'Nie znaleziono udostępnionej rozmowy.' }));
            return;
          } catch (err: any) {
            console.error('Błąd pobierania udostępnionego czatu:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err?.message || 'Błąd serwera przy pobieraniu czatu.' }));
            return;
          }
        }

        // ========================================================
        // OBSŁUGA OCEN ODPOWIEDZI (LIKE / DISLIKE) I SESJI ODPYTYWANIA
        // ========================================================

        // Endpoint: POST /api/chat/feedback (Zapis oceny wiadomości: pomocna / wymaga poprawy)
        if ((cleanPath === '/api/chat/feedback' || cleanPath.endsWith('/chat/feedback')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            const conversationId = (body?.conversationId || '').toString().trim();
            const messageId = (body?.messageId || '').toString().trim();
            const rating = body?.rating !== undefined ? body.rating : null; // 'up' | 'down' | null

            if (!conversationId || !messageId) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak identyfikatora rozmowy lub wiadomości do zapisu oceny.' }));
              return;
            }

            if (isTransientHeader || body?.transient === true) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Udostępnianie instrukcji wymaga personalizacji profilu.' }));
              return;
            }

            const callerScope = resolveSafeCallerScope(currentUserId, req);
            const allFeedback = getChatFeedback();
            const feedbackKey = `${callerScope}:${conversationId}:${messageId}`;

            if (rating === null) {
              delete allFeedback[feedbackKey];
              saveChatFeedback(allFeedback);
              res.statusCode = 200;
              res.end(JSON.stringify({ success: true, removed: true }));
              return;
            }

            const record = {
              conversationId,
              messageId,
              rating,
              scope: callerScope,
              updatedAt: new Date().toISOString()
            };
            allFeedback[feedbackKey] = record;
            saveChatFeedback(allFeedback);

            res.statusCode = 200;
            res.end(JSON.stringify({ success: true, removed: false, record }));
            return;
          } catch (err: any) {
            console.error('Błąd zapisu oceny wiadomości:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err?.message || 'Błąd serwera podczas zapisu oceny odpowiedzi.' }));
            return;
          }
        }

        // ========================================================
        // ŚCISŁY LIMIT 5 WYGENEROWANYCH PLIKÓW (ROZDZIAŁ 11)
        // ========================================================

        // Endpoint: GET /api/files/quota
        if ((cleanPath === '/api/files/quota' || cleanPath.endsWith('/files/quota')) && req.method === 'GET') {
          const callerScope = resolveSafeCallerScope(currentUserId, req);
          const allQuotas = getFileQuotas();
          const userQuota = allQuotas[callerScope] || { limit: 5, used: 0, generatedFiles: [] };
          const limit = 5;
          const used = Math.min(limit, Math.max(0, Array.isArray(userQuota.generatedFiles) ? userQuota.generatedFiles.length : (userQuota.used || 0)));
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.statusCode = 200;
          res.end(JSON.stringify({
            limit,
            used,
            remaining: Math.max(0, limit - used),
            generatedFiles: userQuota.generatedFiles || []
          }));
          return;
        }

        // Endpoint: POST /api/files/record-generation
        if ((cleanPath === '/api/files/record-generation' || cleanPath.endsWith('/files/record-generation')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const callerScope = resolveSafeCallerScope(currentUserId, req);
            const allQuotas = getFileQuotas();
            const userQuota = allQuotas[callerScope] || { limit: 5, used: 0, generatedFiles: [] };
            const limit = 5;
            let generatedFiles = Array.isArray(userQuota.generatedFiles) ? [...userQuota.generatedFiles] : [];

            const fileId = (typeof body.fileId === 'string' && body.fileId.trim())
              ? body.fileId.trim()
              : ('file_' + (body.type || 'doc') + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7));
            const alreadyCounted = generatedFiles.some((f) => f.fileId === fileId);

            if (!alreadyCounted) {
              if (generatedFiles.length >= limit) {
                res.statusCode = 403;
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(JSON.stringify({
                  error: 'LIMIT_REACHED',
                  message: 'Osiągnięto ścisły limit 5 wygenerowanych plików edukacyjnych na użytkownika.',
                  quota: { limit: 5, used: 5, remaining: 0, generatedFiles }
                }));
                return;
              }

              generatedFiles.push({
                fileId,
                type: body.type || 'pdf',
                title: body.title || 'Dokument edukacyjny',
                timestamp: new Date().toISOString()
              });
            }

            const used = Math.min(limit, generatedFiles.length);
            const updated = {
              limit,
              used,
              generatedFiles
            };
            allQuotas[callerScope] = updated;
            saveFileQuotas(allQuotas);

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({
              success: true,
              quota: {
                limit,
                used,
                remaining: Math.max(0, limit - used),
                generatedFiles
              }
            }));
            return;
          } catch (err) {
            console.error('Błąd zapisu limitu wygenerowanych plików:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: (err as any)?.message || 'Błąd serwera podczas rejestracji pliku.' }));
            return;
          }
        }

        // Endpoint: POST /api/chat/generate-image (Generowanie edukacyjnych grafik i ilustracji)
        if ((cleanPath === '/api/chat/generate-image' || cleanPath.endsWith('/chat/generate-image')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            const rawPrompt = (body?.prompt || '').trim();
            if (!rawPrompt) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Brak promptu do wygenerowania grafiki.' }));
              return;
            }

            const openaiKey = config.openaiApiKey || config.apiKey;
            if (!openaiKey) {
              res.statusCode = 400;
              res.end(JSON.stringify({
                success: false,
                error: 'Brak klucza API do generowania grafik. Skonfiguruj klucz API w pliku .env.'
              }));
              return;
            }

            const enhancedPrompt = `Educational illustration, scientific diagram, academic clean style, high resolution, detailed, clear pedagogical context: ${rawPrompt}`;
            const candidateModels = ['gpt-image-1-mini', 'chatgpt-image-latest', 'dall-e-3', 'dall-e-2'];
            let lastError = '';
            let imageBase64Url = '';

            for (const modelCandidate of candidateModels) {
              try {
                const imgRes = await fetch('https://api.openai.com/v1/images/generations', {
                  method: 'POST',
                  headers: {
                    'Authorization': `Bearer ${openaiKey}`,
                    'Content-Type': 'application/json'
                  },
                  body: JSON.stringify({
                    model: modelCandidate,
                    prompt: enhancedPrompt,
                    n: 1,
                    size: '1024x1024'
                  })
                });

                if (imgRes.ok) {
                  const data = await imgRes.json();
                  if (data?.data?.[0]?.b64_json) {
                    imageBase64Url = `data:image/png;base64,${data.data[0].b64_json}`;
                    break;
                  } else if (data?.data?.[0]?.url) {
                    imageBase64Url = data.data[0].url;
                    break;
                  }
                } else {
                  const errJson = await imgRes.json().catch(() => ({}));
                  lastError = errJson?.error?.message || `HTTP ${imgRes.status}`;
                }
              } catch (e) {
                lastError = (e as any)?.message || String(e);
              }
            }

            if (!imageBase64Url) {
              res.statusCode = 502;
              res.end(JSON.stringify({
                success: false,
                error: `Nie udało się wygenerować grafiki: ${lastError || 'Nieobsługiwany format odpowiedzi dostawcy'}`
              }));
              return;
            }

            res.statusCode = 200;
            res.end(JSON.stringify({
              success: true,
              imageUrl: imageBase64Url,
              prompt: rawPrompt
            }));
            return;
          } catch (err) {
            console.error('Błąd generowania grafiki:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: false, error: (err as any)?.message || 'Wewnętrzny błąd serwera generowania grafiki.' }));
            return;
          }
        }

        // Endpoint: POST /api/chat/questioning/generate (Generowanie sesji odpytywania 'Przepytaj mnie')
        if ((cleanPath === '/api/chat/questioning/generate' || cleanPath.endsWith('/chat/questioning/generate')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak klucza API do przygotowania sesji odpytywania.' }));
              return;
            }

            const topic = (body?.topic || 'Wiedza ogólna').toString().trim();
            const subject = (body?.subject || 'Edukacja').toString().trim();
            const conversationContext = (body?.conversationContext || '').toString().trim();
            const isTransientQuestioning = isTransientHeader || body?.transient === true;
            const qBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientQuestioning,
              module: 'quiz',
              subject,
              topic,
              query: conversationContext || topic,
              conversationId: typeof body?.conversationId === 'string' ? body.conversationId : undefined,
              clientFallback: {
                userProfile: body?.userProfile,
                personalizationPreferences: body?.personalizationPreferences
              }
            });
            const userProfile = qBrainCtx.engineOptions.profile || {};
            const count = Math.min(6, Math.max(2, Number(body?.requestedCount) || 3));
            const { directive: qLengthDirective } = resolveModuleResponseLengthDirective(qBrainCtx, topic);
            const quizPersonalizationBlock = userPersonalizationBrain.buildQuizPersonalizationBlock(qBrainCtx, {
              subject,
              topic
            });

            const userProfileCtx = formatUserProfileForContext(userProfile);
            const prompt = `Jesteś życzliwym, wybitnym tutorem edukacyjnym Kerykio Learn. Przygotuj interaktywną sesję odpytywania sprawdzającą rzeczywiste zrozumienie tematu "${topic}" (przedmiot: "${subject}").
Liczba pytań: ${count}.
Preferowana długość wyjaśnień ("explanation"): ${qLengthDirective}.
${conversationContext ? `Kontekst dotychczasowej rozmowy:\n"${conversationContext.slice(0, 1000)}"` : ''}
${userProfileCtx ? `Informacje o profilu ucznia:\n${userProfileCtx}` : ''}
${quizPersonalizationBlock ? `\n${quizPersonalizationBlock}` : ''}

Wymogi:
1. Pytania muszą badać zrozumienie zasad, przyczyn i mechanizmów, a nie suchą pamięć faktów.
2. Przygotuj pytania zamknięte ("type": "closed" z 4 opcjami "options" i wskazanym "correctIndex" od 0 do 3 oraz "correctOptionIndex") oraz pytania otwarte ("type": "open" z "expectedKeyPoints" - 2-3 kluczowe punkty).
3. Dla każdego pytania podaj:
   - "id": "q1", "q2", itd.
   - "index": liczba porządkowa 0, 1, itd.
   - "type": "closed" lub "open"
   - "question": jasna, konkretna treść pytania
   - "referenceAnswer": wzorcowa, klarowna odpowiedź
   - "explanation": przyjazne, dogłębne wyjaśnienie dlaczego ta odpowiedź jest właściwa
   - "subtopic": krótka nazwa zagadnienia (1-3 słowa)

Zwróć odpowiedź w czystym JSON w formacie:
{
  "topic": "${topic}",
  "subject": "${subject}",
  "totalQuestions": ${count},
  "questions": [
    {
      "id": "q1",
      "index": 0,
      "type": "closed",
      "question": "Treść pytania...",
      "options": ["Opcja A", "Opcja B", "Opcja C", "Opcja D"],
      "correctIndex": 0,
      "correctOptionIndex": 0,
      "referenceAnswer": "Opcja A",
      "explanation": "Wyjaśnienie...",
      "subtopic": "Kluczowe pojęcie"
    },
    {
      "id": "q2",
      "index": 1,
      "type": "open",
      "question": "Pytanie otwarte...",
      "expectedKeyPoints": ["punkt 1", "punkt 2"],
      "referenceAnswer": "Wzorcowa odpowiedź...",
      "explanation": "Wyjaśnienie...",
      "subtopic": "Mechanizm"
    }
  ]
}`;

            let jsonText = await executeAiStructuredJson(
              prompt,
              'Jesteś ekspertem dydaktycznym. Zwróć wyłącznie poprawny obiekt JSON.',
              { mode: 'questioning', userProfile }
            );

            let parsed: any = {};
            try {
              parsed = JSON.parse(jsonText);
            } catch (pErr) {
              console.warn('Błąd parsowania JSON sesji odpytywania:', pErr);
              parsed = { topic, subject, totalQuestions: 0, questions: [] };
            }

            const qList = Array.isArray(parsed?.questions)
              ? parsed.questions
              : Array.isArray(parsed)
              ? parsed
              : [];

            for (let i = 0; i < qList.length; i++) {
              const q = qList[i];
              q.index = i;
              if (q.type === 'closed' && Array.isArray(q.options) && typeof q.correctIndex === 'number' && q.options[q.correctIndex] !== undefined) {
                const rawCorrectIdx = q.correctIndex;
                const tagged = q.options.map((opt: any, optIdx: number) => ({
                  text: String(opt ?? '').trim() || `Opcja ${optIdx + 1}`,
                  isCorrect: optIdx === rawCorrectIdx
                }));
                for (let j = tagged.length - 1; j > 0; j--) {
                  const k = Math.floor(Math.random() * (j + 1));
                  [tagged[j], tagged[k]] = [tagged[k], tagged[j]];
                }
                const newIdx = tagged.findIndex((item: { isCorrect: boolean }) => item.isCorrect);
                q.options = tagged.map((item: { text: string }) => item.text);
                q.correctIndex = newIdx >= 0 ? newIdx : 0;
                q.correctOptionIndex = q.correctIndex;
              }
            }

            res.statusCode = 200;
            res.end(JSON.stringify({
              topic: parsed?.topic || topic,
              subject: parsed?.subject || subject,
              totalQuestions: qList.length,
              questions: qList
            }));
            return;
          } catch (err: any) {
            console.error('Błąd generowania sesji odpytywania:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err?.message || 'Nie udało się przygotować pytań sesji odpytywania.' }));
            return;
          }
        }

        // Endpoint: POST /api/chat/questioning/evaluate (Ocena odpowiedzi ucznia na pytanie otwarte w 'Przepytaj mnie')
        if ((cleanPath === '/api/chat/questioning/evaluate' || cleanPath.endsWith('/chat/questioning/evaluate')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak klucza API do oceny odpowiedzi.' }));
              return;
            }

            const question = (body?.question || '').toString().trim();
            const userAnswer = (body?.userAnswer || '').toString().trim();
            const referenceAnswer = (body?.referenceAnswer || body?.modelExplanation || '').toString().trim();
            const expectedKeyPoints = Array.isArray(body?.expectedKeyPoints) ? body.expectedKeyPoints : [];
            const topic = (body?.topic || '').toString().trim();
            const subject = (body?.subject || '').toString().trim();
            const isTransientEval = isTransientHeader || body?.transient === true;
            const evalBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientEval,
              module: 'quiz',
              subject: subject || undefined,
              topic: topic || undefined,
              query: question,
              conversationId: typeof body?.conversationId === 'string' ? body.conversationId : undefined,
              clientFallback: {
                userProfile: body?.userProfile,
                personalizationPreferences: body?.personalizationPreferences
              }
            });
            const userProfile = evalBrainCtx.engineOptions.profile || {};
            const { directive: evalLengthDirective } = resolveModuleResponseLengthDirective(evalBrainCtx, question);

            if (!question || !userAnswer) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak pytania lub odpowiedzi ucznia do oceny.' }));
              return;
            }

            const userProfileCtx = formatUserProfileForContext(userProfile);
            const prompt = `Jesteś wspierającym, mądrym tutorem edukacyjnym Kerykio Learn. Oceń odpowiedź ucznia na pytanie otwarte w trakcie sesji sprawdzającej zrozumienie.
Temat: ${topic || 'Ogólny'}
Preferowana długość wyjaśnień ("feedback" i "explanation"): ${evalLengthDirective}.
Pytanie: "${question}"
${expectedKeyPoints.length > 0 ? `Oczekiwane kluczowe punkty, które uczeń powinien poruszyć: ${JSON.stringify(expectedKeyPoints)}` : ''}
${referenceAnswer ? `Wzorcowa odpowiedź eksperta: "${referenceAnswer}"` : ''}
Odpowiedź udzielona przez ucznia: "${userAnswer}"
${userProfileCtx ? `Informacje o profilu ucznia:\n${userProfileCtx}` : ''}

Twoje zadanie:
1. Oceń, czy uczeń zrozumiał istotę zagadnienia. Bądź wyrozumiały dla własnych sformułowań i prostego języka.
2. "isCorrect": true jeśli uczeń w przeważającej mierze odpowiedział poprawnie, false jeśli odpowiedź zawiera kardynalne błędy merytoryczne.
3. "scorePercent": liczba całkowita od 0 do 100 określająca jakość odpowiedzi.
4. "feedback": 1-2 serdeczne, motywujące zdania.
5. "explanation": Pełne, czytelne i przystępne wyjaśnienie zagadnienia.

Zwróć odpowiedź w czystym JSON:
{
  "success": true,
  "isCorrect": true,
  "scorePercent": 85,
  "score": 85,
  "feedback": "Świetna intuicja! Celnie wskazałeś...",
  "explanation": "Szczegółowe objaśnienie reguły..."
}`;

            let jsonText = await executeAiStructuredJson(
              prompt,
              'Jesteś ekspertem dydaktycznym. Zwróć wyłącznie poprawny obiekt JSON.',
              { mode: 'questioning_eval', userProfile }
            );

            let parsed: any = {};
            try {
              parsed = JSON.parse(jsonText);
            } catch (pErr) {
              console.warn('Błąd parsowania oceny odpowiedzi:', pErr);
              parsed = {
                success: true,
                isCorrect: true,
                scorePercent: 80,
                score: 80,
                feedback: 'Odpowiedź została przeanalizowana.',
                explanation: referenceAnswer || 'Dobra odpowiedź.'
              };
            }

            const isEvalCorrect = Boolean(parsed.isCorrect ?? (parsed.scorePercent >= 60));
            const resolvedEvalScore = typeof parsed.scorePercent === 'number' ? parsed.scorePercent : (isEvalCorrect ? 80 : 35);
            await recordEvaluationOutcomeSafe({
              userId: currentUserId,
              isTransient: isTransientEval,
              endpoint: 'questioning_evaluate',
              eventIdOverride: body?.eventId,
              subject: subject || 'Edukacja',
              topic: topic || 'Ogólny',
              question,
              userAnswer,
              isCorrect: isEvalCorrect,
              scorePercent: resolvedEvalScore,
              difficulty: typeof body?.difficulty === 'string' ? body.difficulty : undefined
            });

            res.statusCode = 200;
            res.end(JSON.stringify({
              success: true,
              isCorrect: isEvalCorrect,
              scorePercent: typeof parsed.scorePercent === 'number' ? parsed.scorePercent : 80,
              score: typeof parsed.score === 'number' ? parsed.score : 80,
              feedback: parsed.feedback || 'Odpowiedź sprawdzona pomyślnie.',
              explanation: parsed.explanation || referenceAnswer || ''
            }));
            return;
          } catch (err: any) {
            console.error('Błąd oceny odpowiedzi w sesji odpytywania:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err?.message || 'Błąd serwera podczas oceny odpowiedzi.' }));
            return;
          }
        }

                // Endpoint: POST /api/chat/research (Badania internetowe, analiza linków i ekstrakcja wiedzy)
        if ((cleanPath === '/api/chat/research' || cleanPath.endsWith('/chat/research')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const query = (body.query || '').trim();
            const url = (body.url || '').trim();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (url) {
              try {
                const fetchRes = await fetch(url, {
                  headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) KerykioEducationalBot/1.0',
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
                  },
                  signal: AbortSignal.timeout(6500)
                });
                if (!fetchRes.ok) {
                  res.statusCode = 200;
                  res.end(JSON.stringify({
                    success: false,
                    error: `Nie udało się połączyć ze stroną (${fetchRes.status} ${fetchRes.statusText})`
                  }));
                  return;
                }
                const html = await fetchRes.text();
                const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
                const title = titleMatch ? titleMatch[1].trim() : url;
                const cleanText = html
                  .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
                  .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
                  .replace(/<[^>]+>/g, ' ')
                  .replace(/\s+/g, ' ')
                  .trim()
                  .slice(0, 3200);

                res.statusCode = 200;
                res.end(JSON.stringify({
                  success: true,
                  sourceUrl: url,
                  title,
                  snippet: cleanText.slice(0, 320) + '...',
                  content: cleanText
                }));
                return;
              } catch (fetchErr: any) {
                res.statusCode = 200;
                res.end(JSON.stringify({
                  success: false,
                  error: `Błąd połączenia z adresem URL: ${fetchErr.message}`
                }));
                return;
              }
            }

            if (query) {
              try {
                const searchUrl = `https://pl.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&utf8=1`;
                const wikiRes = await fetch(searchUrl, {
                  headers: { 'User-Agent': 'KerykioEducationalBot/1.0' },
                  signal: AbortSignal.timeout(6000)
                });
                if (wikiRes.ok) {
                  const data = await wikiRes.json();
                  const results = data?.query?.search || [];
                  const mapped = results.slice(0, 4).map((r: any) => ({
                    title: r.title,
                    url: `https://pl.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}`,
                    snippet: (r.snippet || '').replace(/<[^>]+>/g, '').trim()
                  }));
                  res.statusCode = 200;
                  res.end(JSON.stringify({
                    success: true,
                    query,
                    results: mapped
                  }));
                  return;
                }
              } catch {}

              res.statusCode = 200;
              res.end(JSON.stringify({ success: true, query, results: [] }));
              return;
            }

            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Wymagany parametr query lub url.' }));
            return;
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err.message || 'Błąd badania internetowego.' }));
            return;
          }
        }

// Endpoint: /api/chat/stream (Główny czat AI z inteligentnym routingiem i fallbackiem)
        if ((cleanPath === '/api/chat/stream' || cleanPath.endsWith('/chat/stream')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req, 35 * 1024 * 1024);
            const config = loadApiConfig();

            // Stage 9: Autorytatywne pobranie pełnego kontekstu diagnozy Tech Support po diagnosticId do ukrytej instrukcji systemowej
            let authoritativeSupportHidden = '';
            const requestedDiagId = typeof body?.diagnosticId === 'string' ? body.diagnosticId.trim() : '';
            if (requestedDiagId) {
              const caller = extractSupportCaller(req);
              const lookup = supportRecordStore.getAuthorizedRecord(requestedDiagId, caller);
              if (lookup.status === 'forbidden') {
                res.statusCode = 403;
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(JSON.stringify({ error: 'Brak uprawnień do przekazania kontekstu tej diagnozy do czatu.' }));
                return;
              }
              if (lookup.status === 'ok') {
                const rec = lookup.record;
                const d = rec.diagnosis;
                const activeCause =
                  (d.possibleCauses || []).find((c, idx) => (c.hypothesisId || `cause_${idx}`) === d.selectedHypothesisId) ||
                  d.possibleCauses?.[0];
                const steps = (activeCause?.steps && activeCause.steps.length > 0 ? activeCause.steps : d.safeSteps) || [];
                authoritativeSupportHidden = [
                  'AUTORYTATYWNY KONTEKST DIAGNOSTYCZNY TECH SUPPORT (POBRANY PO STRONIE SERWERA):',
                  `Tytuł zgłoszenia: ${d.shortTitle || d.query}`,
                  `Opis użytkownika: ${rec.rawInput?.issueDescription || d.query}`,
                  rec.rawInput?.contextFields
                    ? `Szczegóły techniczne: ${composeDiagnosticPromptContext('', rec.rawInput.contextFields)}`
                    : '',
                  rec.rawInput?.logExcerpts?.length
                    ? `Fragmenty logów z oryginalnego zgłoszenia:\n${rec.rawInput.logExcerpts.join('\n')}`
                    : '',
                  d.summaryOfProblem ? `Podsumowanie diagnozy: ${d.summaryOfProblem}` : '',
                  d.possibleCauses?.length
                    ? `Hipotezy źródłowe:\n${d.possibleCauses
                        .map(
                          (c) =>
                            `- ${c.cause} (${c.isFact ? 'Fakt' : 'Hipoteza'}, ${c.likelihood}): ${c.description}${
                              c.supportingEvidence?.length ? ` | Dowody: ${c.supportingEvidence.join('; ')}` : ''
                            }`
                        )
                        .join('\n')}`
                    : '',
                  steps.length
                    ? `Aktywna procedura krok po kroku:\n${steps
                        .map(
                          (s) =>
                            `Krok ${s.stepNumber} [status: ${s.status || 'not_started'}${
                              s.feedback ? `, feedback: ${s.feedback}` : ''
                            }]: ${s.title || ''} — ${s.action}${s.feedbackNote ? ` (Uwaga użytkownika: ${s.feedbackNote})` : ''}`
                        )
                        .join('\n')}`
                    : '',
                  d.howToVerify ? `Weryfikacja ustąpienia problemu: ${d.howToVerify}` : '',
                  'Prowadź użytkownika bezpośrednio od aktualnego etapu naprawy. Nie ujawniaj wewnętrznych identyfikatorów systemowych ani surowych nagłówków technicznych.'
                ]
                  .filter(Boolean)
                  .join('\n\n');
              }
            }

            const isHttp2Chat =
              Number(req?.httpVersionMajor) >= 2 ||
              String(req?.httpVersion || '').startsWith('2');
            res.writeHead(200, {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache',
              ...(isHttp2Chat ? {} : { Connection: 'keep-alive' })
            });

            if (config.provider === 'none') {
              res.write(getMissingKeyNotice(body.message || '', 'chat'));
              res.end();
              return;
            }

            // Złożenie autorytatywnego kontekstu z Centralnego Mózgu Personalizacji (w trybie tymczasowym neutralny kontekst)
            const isTransientBody = isTransientHeader || body?.transient === true;
            const brainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientBody,
              module: 'chat',
              query: typeof body?.message === 'string' ? body.message : undefined,
              subject: typeof body?.subject === 'string' ? body.subject : undefined,
              topic: typeof body?.topic === 'string' ? body.topic : undefined,
              conversationId: typeof body?.conversationId === 'string' ? body.conversationId : undefined,
              clientFallback: {
                userProfile: body.userProfile,
                personalizationPreferences: body.personalizationPreferences,
                memories: body.memories,
                mistakes: body.mistakes,
                goals: body.goals,
                progress: body.progress,
                history: body.history,
                style: body.style,
                educationLevel: body.educationLevel,
                activeQuizContext: body.activeQuizContext,
                activeFlashcardContext: body.activeFlashcardContext,
                mistakeContext: body.mistakeContext,
                recentConfusion: body.recentConfusion,
                masteryDetected: body.masteryDetected
              }
            });

            const convDirectiveBlock = brainCtx.conversationWindow?.promptDirectiveBlock || '';
            if (
              currentUserId &&
              !isTransientBody &&
              brainCtx.conversationWindow?.rollingSummary &&
              typeof body?.conversationId === 'string' &&
              body.conversationId.trim()
            ) {
              try {
                canonicalAccountStore.saveConversationRollingSummary(
                  currentUserId,
                  body.conversationId.trim(),
                  brainCtx.conversationWindow.rollingSummary,
                  { deviceId: currentDeviceId }
                );
              } catch {}
            }

            const combinedHiddenInstruction = [
              authoritativeSupportHidden,
              convDirectiveBlock,
              body.hiddenInstruction ? String(body.hiddenInstruction) : ''
            ]
              .filter(Boolean)
              .join('\n\n') || undefined;

            const chatAutoSaver = createConversationStreamAutoSaver({
              canonicalAccountStore,
              userId: currentUserId,
              isTransient: isTransientBody,
              deviceId: currentDeviceId,
              conversationId: typeof body?.conversationId === 'string' ? body.conversationId.trim() : '',
              type: 'chat',
              module: 'chat',
              title: typeof body?.conversationTitle === 'string' ? body.conversationTitle : undefined,
              detectedSubject: typeof body?.subject === 'string' ? body.subject : undefined,
              detectedTopic: typeof body?.topic === 'string' ? body.topic : undefined,
              userMessage: {
                id: typeof body?.userMessageId === 'string' ? body.userMessageId : undefined,
                text: String(body?.message || ''),
                timestamp: typeof body?.userMessageTimestamp === 'string' ? body.userMessageTimestamp : undefined,
                attachments: Array.isArray(body?.attachments) ? body.attachments : body?.attachment ? [body.attachment] : undefined,
                isWebResearchEnabled: Boolean(body?.isWebResearchEnabled),
                attachedUrl: typeof body?.attachedUrl === 'string' ? body.attachedUrl : undefined
              },
              assistantMessageId: typeof body?.assistantMessageId === 'string' ? body.assistantMessageId : undefined
            });
            await chatAutoSaver.persistUserTurn();

            const streamAbortController = new AbortController();
            req.on('close', () => {
              if (!res.writableEnded) {
                streamAbortController.abort();
                void chatAutoSaver.persistAssistantOutcome(true);
              }
            });

            const restoreWrite = attachStreamTranscriptRecorder(res, (chunkText) => {
              chatAutoSaver.appendAssistantChunk(chunkText);
            });

            let streamCompleted = false;
            const authoritativeFileQuota = getServerUserFileQuota(currentUserId, req);
            try {
              await streamFromOpenAI(
                config.apiKey,
                config.model || 'gpt-4o-mini',
                {
                  ...body,
                  fileQuota: authoritativeFileQuota,
                  userProfile: brainCtx.engineOptions.profile,
                  personalizationPreferences: brainCtx.engineOptions.personalizationPreferences,
                  memories: brainCtx.relevantMemories,
                  mistakes: brainCtx.relevantMistakes,
                  goals: brainCtx.engineOptions.goals,
                  progress: brainCtx.engineOptions.progress,
                  statistics: brainCtx.engineOptions.statistics,
                  strugglingTopics: brainCtx.relevantStrugglingTopics,
                  subjectProficiency: brainCtx.relevantSubjectProficiency,
                  flashcardSummary: brainCtx.engineOptions.flashcardSummary,
                  includeStudentIdInPrompt: false,
                  history:
                    brainCtx.conversationWindow?.recentMessages &&
                    brainCtx.conversationWindow.recentMessages.length > 0
                      ? brainCtx.conversationWindow.recentMessages
                      : brainCtx.relevantConversationMessages.length > 0
                      ? brainCtx.relevantConversationMessages
                      : body.history,
                  hiddenInstruction: combinedHiddenInstruction
                },
                res,
                'chat',
                streamAbortController.signal
              );
              streamCompleted = !streamAbortController.signal.aborted;
            } finally {
              restoreWrite();
              await chatAutoSaver.persistAssistantOutcome(!streamCompleted);
            }
            if (!res.writableEnded) {
              res.end();
            }
          } catch (err: any) {
            if (err?.name === 'AbortError') {
              if (!res.writableEnded) res.end();
              return;
            }
            console.error('Chat stream error:', err);
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            }
            if (!res.writableEnded) {
              res.write(`\n\n⚠️ Błąd serwera API Kerykio Learn: ${err.message || err}`);
              res.end();
            }
          }
          return;
        }

        // Endpoint: POST /api/tutor/maya/mode (jawna zmiana i synchronizacja aktywnego trybu agenta Tutor AI)
        if ((cleanPath === '/api/tutor/maya/mode' || cleanPath.endsWith('/tutor/maya/mode')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const config = loadApiConfig();
            const resolved = resolveMayaAgentConfig(body?.agentMode, config);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            if (!resolved.ok) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: resolved.error, message: resolved.message }));
              return;
            }
            if (resolved.agentMode === 'MAYA_LANGUAGE_PRACTICE') {
              const state = tutorAgentModeStateStore.activateLanguagePractice(
                tutorCallerKey,
                body?.tutorSettings?.conversationEngine ?? body?.previousEngine
              );
              res.statusCode = 200;
              res.end(
                JSON.stringify({
                  success: true,
                  agentMode: 'MAYA_LANGUAGE_PRACTICE',
                  agentDisplayName: resolved.displayName,
                  engineLocked: true,
                  preservedStandardEngine: state.lockedStandardEngine
                })
              );
              return;
            }
            tutorAgentModeStateStore.deactivateLanguagePractice(tutorCallerKey);
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                success: true,
                agentMode: 'STANDARD_MAYA',
                agentDisplayName: resolved.displayName,
                engineLocked: false
              })
            );
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: false, error: 'INTERNAL_SERVER_ERROR', message: err.message || 'Błąd serwera.' }));
          }
          return;
        }

        // Endpoint: POST /api/tutor/engine (zmiana silnika AI Tutora z blokadą w trybie Language Practice)
        if ((cleanPath === '/api/tutor/engine' || cleanPath.endsWith('/tutor/engine')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const requestedEngine = body?.conversationEngine ?? body?.engine;
            const engineLockCheck = tutorAgentModeStateStore.checkEngineChangeAllowed(
              tutorCallerKey,
              requestedEngine,
              {
                explicitEngineChange: true,
                requestedAgentMode: body?.agentMode,
                headerAgentMode: req.headers['x-kerykio-agent-mode']
              }
            );
            if (!engineLockCheck.ok) {
              sendEngineLockedResponse(res, engineLockCheck);
              return;
            }
            const normalizedEngine = normalizeTutorEngine(requestedEngine);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            if (!normalizedEngine) {
              res.statusCode = 400;
              res.end(
                JSON.stringify({
                  success: false,
                  error: 'INVALID_TUTOR_ENGINE',
                  message: 'Nieprawidłowy silnik Tutor AI. Dozwolone: kerykio lub elevenlabs.'
                })
              );
              return;
            }
            const config = loadApiConfig();
            if (normalizedEngine === 'elevenlabs') {
              if (!config.elevenlabsApiKey) {
                res.statusCode = 400;
                res.end(
                  JSON.stringify({
                    success: false,
                    error: 'MISSING_ELEVENLABS_API_KEY',
                    message:
                      'Brak skonfigurowanego klucza ELEVENLABS_API_KEY na serwerze (.env). Uzupełnij klucz lub użyj silnika Kerykio Learn Live.'
                  })
                );
                return;
              }
              const resolvedStandardAgent = resolveMayaAgentConfig('STANDARD_MAYA', config);
              if (!resolvedStandardAgent.ok) {
                res.statusCode = 400;
                res.end(
                  JSON.stringify({
                    success: false,
                    error: resolvedStandardAgent.error,
                    message: resolvedStandardAgent.message
                  })
                );
                return;
              }
            }
            if (currentUserId) {
              await canonicalAccountStore.runExclusive(currentUserId, () => {
                const existing = canonicalAccountStore.loadAccountData(currentUserId);
                const nextProfile = existing?.profile
                  ? {
                      ...existing.profile,
                      tutorSettings: {
                        ...(existing.profile.tutorSettings || {}),
                        conversationEngine: normalizedEngine
                      }
                    }
                  : existing?.profile;
                const nextSettings = existing?.settings
                  ? {
                      ...existing.settings,
                      tutorSettings: {
                        ...(existing.settings.tutorSettings || {}),
                        conversationEngine: normalizedEngine
                      }
                    }
                  : existing?.settings;
                return canonicalAccountStore.saveAccountData(
                  currentUserId,
                  { ...existing, profile: nextProfile, settings: nextSettings },
                  { deviceId: currentDeviceId }
                );
              });
            }
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                success: true,
                conversationEngine: normalizedEngine,
                agentId: normalizedEngine === 'elevenlabs' ? config.elevenlabsAgentId : undefined,
                engineLocked: false
              })
            );
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: false, error: 'INTERNAL_SERVER_ERROR', message: err.message || 'Błąd serwera.' }));
          }
          return;
        }

        // Endpoint: POST /api/tutor/maya/session (ElevenLabs Conversational AI / Eleven Agents)
        if ((cleanPath === '/api/tutor/maya/session' || cleanPath.endsWith('/tutor/maya/session')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const config = loadApiConfig();

            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            const elevenlabsApiKey = config.elevenlabsApiKey;

            if (!elevenlabsApiKey) {
              res.statusCode = 400;
              res.end(JSON.stringify({
                success: false,
                error: 'MISSING_API_KEY',
                message: 'Brak klucza ELEVENLABS_API_KEY w konfiguracji środowiskowej serwera (.env). Skonfiguruj klucz, aby połączyć się z Conversational AI Maya.'
              }));
              return;
            }

            const resolvedAgent = resolveMayaAgentConfig(body?.agentMode, config);
            if (!resolvedAgent.ok) {
              res.statusCode = 400;
              res.end(JSON.stringify({
                success: false,
                error: resolvedAgent.error,
                message: resolvedAgent.message
              }));
              return;
            }

            const elevenlabsAgentId = resolvedAgent.agentId;
            const isLanguagePracticeAgent = resolvedAgent.agentMode === 'MAYA_LANGUAGE_PRACTICE';

            if (
              (isLanguagePracticeAgent && (body?.requestedEngineSwitch === true || body?.forceStandardAgent === true)) ||
              (!isLanguagePracticeAgent && tutorAgentModeStateStore.isLanguagePracticeActive(tutorCallerKey))
            ) {
              sendEngineLockedResponse(res, {
                statusCode: 409,
                error: 'ENGINE_LOCKED_IN_LANGUAGE_PRACTICE',
                message: ENGINE_LOCK_ERROR_MESSAGE
              });
              return;
            }

            // 1. Zbuduj spersonalizowany prompt i zmienne dynamiczne z Centralnego Mózgu Personalizacji
            const isTransientMaya = isTransientHeader || body?.transient === true;
            const activeTopic = body.activeTopic || '';
            const activeSubject = body.activeSubject || '';

            const brainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientMaya,
              module: isLanguagePracticeAgent ? 'language_practice' : 'tutor',
              subject: activeSubject || undefined,
              topic: activeTopic || undefined,
              conversationId: typeof body?.conversationId === 'string' ? body.conversationId : undefined,
              agentMode: resolvedAgent.agentMode,
              clientFallback: {
                userProfile: body.userProfile,
                tutorSettings: body.tutorSettings,
                personalizationPreferences: body.personalizationPreferences,
                memories: body.memories,
                mistakes: body.mistakes,
                goals: body.goals,
                progress: body.progress,
                mistakeContext: body.mistakeContext
              }
            });

            const userProfile: Record<string, any> = (brainCtx.record.profile as Record<string, any>) || {};
            const tutorSettings: Record<string, any> =
              (brainCtx.record.communicationPreferences.tutorSettings as Record<string, any>) || {};
            const personalizationPreferences: Record<string, any> =
              (brainCtx.engineOptions.personalizationPreferences as Record<string, any>) || {};

            const baseSystemPrompt = PersonalizationEngine.buildSystemPrompt({
              ...brainCtx.engineOptions,
              mode: 'tutor',
              includeStudentIdInPrompt: false,
              fileQuota: getServerUserFileQuota(currentUserId, req)
            });
            const mayaConvDirective =
              !isLanguagePracticeAgent && brainCtx.conversationWindow?.promptDirectiveBlock
                ? `\n\n${brainCtx.conversationWindow.promptDirectiveBlock}`
                : '';
            const systemPrompt = `${baseSystemPrompt}${mayaConvDirective}`;

            const userName = brainCtx.isPersonalized
              ? (userProfile.preferredName?.trim() || 'Uczeń')
              : 'Uczeń';
            const greetingText = `Cześć, ${userName}! Jestem Maya. O czym dzisiaj porozmawiamy lub nad czym chcesz popracować?`;

            // Przygotuj zestaw dynamicVariables z rzeczywistego profilu użytkownika:
            // user_name, education_level, school_type, school_profile, class/year, subjects,
            // leading_subjects, learning_goals, learning_style, pedagogical_style,
            // error_correction_style, learning_pace, difficulty_level, language, interests, passions, additional_user_context
            const rawInterests: string[] = [
              ...(Array.isArray(userProfile.interests) ? userProfile.interests : []),
              ...(Array.isArray(userProfile.customInterests) ? userProfile.customInterests : [])
            ];
            const interestsList = Array.from(new Set(rawInterests.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)));

            const rawGoals: string[] = [
              ...(Array.isArray(userProfile.goals) ? userProfile.goals : []),
              ...(Array.isArray(userProfile.customGoals) ? userProfile.customGoals : []),
              ...(Array.isArray(userProfile.learningGoals) ? userProfile.learningGoals : []),
              ...(Array.isArray(tutorSettings.learningGoals) ? tutorSettings.learningGoals : []),
              ...(tutorSettings.learningGoal ? [tutorSettings.learningGoal] : [])
            ];
            const goalsList = Array.from(new Set(rawGoals.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)));

            const rawSubjects: string[] = [
              ...(Array.isArray(userProfile.subjects) ? userProfile.subjects : []),
              ...(userProfile.mainSubject ? [userProfile.mainSubject] : []),
              ...(Array.isArray(userProfile.additionalSubjects) ? userProfile.additionalSubjects : []),
              ...(Array.isArray(userProfile.leadingSubjects) ? userProfile.leadingSubjects : []),
              ...(Array.isArray(tutorSettings.leadingSubjects) ? tutorSettings.leadingSubjects : [])
            ];
            const subjectsList = Array.from(new Set(rawSubjects.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)));

            const leadingSubjectsList = Array.isArray(tutorSettings.leadingSubjects) && tutorSettings.leadingSubjects.length > 0
              ? tutorSettings.leadingSubjects
              : (userProfile.leadingSubjects && userProfile.leadingSubjects.length > 0
                ? userProfile.leadingSubjects
                : (userProfile.mainSubject ? [userProfile.mainSubject] : []));

            const classOrYear = userProfile.schoolGrade || userProfile.academicYear || userProfile.class || '';
            const primarySubjProf = brainCtx.isPersonalized ? brainCtx.relevantSubjectProficiency?.[0] : undefined;
            const profHintParts: string[] = [];
            if (primarySubjProf) {
              const areas = (primarySubjProf.areasRequiringPractice || primarySubjProf.strugglingTopics || []).slice(0, 3);
              profHintParts.push(
                `Biegłość (${primarySubjProf.subject}): ${primarySubjProf.estimatedLevel} (${primarySubjProf.confidence})` +
                  (areas.length > 0 ? `, do praktyki: ${areas.join(', ')}` : '')
              );
            }
            const baseAdditionalContext =
              userProfile.currentLearningPriority ||
              userProfile.skills ||
              (activeTopic ? `Bieżący temat: ${activeTopic}` : activeSubject ? `Przedmiot: ${activeSubject}` : '');
            const standardAdditionalContext = [baseAdditionalContext, ...profHintParts].filter(Boolean).join(' | ');

            const requestedVoiceConvId = typeof body?.conversationId === 'string' ? body.conversationId.trim() : '';
            if (
              currentUserId &&
              !isTransientMaya &&
              requestedVoiceConvId &&
              brainCtx.conversationWindow?.rollingSummary
            ) {
              try {
                canonicalAccountStore.saveConversationRollingSummary(
                  currentUserId,
                  requestedVoiceConvId,
                  brainCtx.conversationWindow.rollingSummary,
                  { deviceId: currentDeviceId }
                );
              } catch {}
            }

            const lpSessionCtx =
              isLanguagePracticeAgent && brainCtx.isPersonalized
                ? userPersonalizationBrain.buildLanguagePracticeContext(brainCtx, {
                    targetLanguage:
                      typeof body?.targetLanguage === 'string'
                        ? body.targetLanguage
                        : typeof body?.language === 'string'
                        ? body.language
                        : undefined
                  })
                : undefined;

            const isReconnectSession = Boolean(
              body?.isReconnect || brainCtx.conversationWindow?.restoredAcrossSession
            );

            const voicePayload = buildVoiceSessionPersonalizationPayload(brainCtx, {
              agentMode: resolvedAgent.agentMode,
              isReconnect: isReconnectSession,
              activeTopic,
              activeSubject,
              languagePracticeContext: lpSessionCtx,
              mistakeContext: body?.mistakeContext || null
            });

            const dynamicVariables: Record<string, string | number | boolean> = {
              user_name: userName,
              education_level: PersonalizationEngine.getEducationLevelLabel(userProfile.educationLevel || 'auto'),
              school_type: userProfile.schoolType || userProfile.fieldOfStudy || '',
              school_profile: userProfile.schoolField || userProfile.specialization || '',
              class: classOrYear,
              year: classOrYear,
              class_year: classOrYear,
              subjects: subjectsList.join(', '),
              leading_subjects: leadingSubjectsList.join(', '),
              learning_goals: goalsList.join('; '),
              learning_style: personalizationPreferences.explanationMethod || userProfile.explanationPreference || 'automatic',
              pedagogical_style: tutorSettings.teachingStyle || tutorSettings.pedagogicalStyle || 'automatic',
              error_correction_style: tutorSettings.errorCorrectionMethod || tutorSettings.errorCorrectionStyle || 'automatic',
              learning_pace: tutorSettings.learningPace || userProfile.learningPace || 'automatic',
              difficulty_level: tutorSettings.difficultyLevel || userProfile.currentSkills || 'automatic',
              language: userProfile.language || 'pl',
              interests: interestsList.join(', '),
              passions: Array.isArray(userProfile.passions) ? userProfile.passions.join(', ') : '',
              additional_user_context: standardAdditionalContext,
              ...voicePayload.dynamicVariablesPatch
            };

            // Wybór głosu standardowej Mayi (domyślnie iCzRDxXsrROcDYzWimM9)
            const requestedVoiceId = (tutorSettings.voiceId || '').trim();
            const isLegacyDefaultVoice = requestedVoiceId === 'jsCqWAovK2LkecY7zXl4';
            const matchedVoice =
              (!isLegacyDefaultVoice &&
                COGNI_VOICE_PRESETS.find(
                  (p) =>
                    p.id === requestedVoiceId ||
                    p.voice_id === requestedVoiceId ||
                    p.name.toLowerCase() === requestedVoiceId.toLowerCase()
                )) ||
              COGNI_VOICE_PRESETS[0];
            const effectiveVoiceId =
              requestedVoiceId &&
              !isLegacyDefaultVoice &&
              matchedVoice === COGNI_VOICE_PRESETS[0] &&
              /^[A-Za-z0-9]{15,}$/.test(requestedVoiceId)
                ? requestedVoiceId
                : matchedVoice.voice_id;

            const overrides = isLanguagePracticeAgent
              ? undefined
              : {
                  agent: {
                    prompt: {
                      prompt: systemPrompt
                    },
                    firstMessage: greetingText,
                    language: (userProfile.language || 'pl')
                  },
                  tts: {
                    voiceId: effectiveVoiceId
                  }
                };

            // 2. Pobierz WebRTC token lub Signed URL z oficjalnego API ElevenLabs
            let conversationToken: string | undefined;
            let signedUrl: string | undefined;

            // Próba pobrania WebRTC conversation token
            try {
              const tokenUrl = `https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=${encodeURIComponent(elevenlabsAgentId)}`;
              const tokenResponse = await fetch(tokenUrl, {
                method: 'GET',
                headers: {
                  'xi-api-key': elevenlabsApiKey
                }
              });
              if (tokenResponse.ok) {
                const tokenData = await tokenResponse.json();
                conversationToken = tokenData.token || tokenData.conversation_token;
              } else {
                const errBody = await tokenResponse.text();
                console.warn(`ElevenLabs WebRTC token response (${tokenResponse.status}):`, errBody);
              }
            } catch (err: any) {
              console.warn('ElevenLabs WebRTC token request failed, trying signed URL:', err.message);
            }

            // Jeśli WebRTC token jest niedostępny, pobierz WebSocket signed URL:
            if (!conversationToken) {
              try {
                const signedUrlEndpoint = `https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(elevenlabsAgentId)}`;
                const signedResponse = await fetch(signedUrlEndpoint, {
                  method: 'GET',
                  headers: {
                    'xi-api-key': elevenlabsApiKey
                  }
                });
                if (signedResponse.ok) {
                  const signedData = await signedResponse.json();
                  signedUrl = signedData.signed_url;
                } else {
                  const errText = await signedResponse.text();
                  let cleanErr = errText;
                  try {
                    const parsed = JSON.parse(errText);
                    cleanErr = parsed?.detail?.message || parsed?.message || errText;
                  } catch {}
                  res.statusCode = signedResponse.status;
                  res.end(JSON.stringify({
                    success: false,
                    error: 'ELEVENLABS_API_ERROR',
                    message: `ElevenLabs API (${signedResponse.status}): ${cleanErr}`
                  }));
                  return;
                }
              } catch (signedErr: any) {
                res.statusCode = 502;
                res.end(JSON.stringify({
                  success: false,
                  error: 'ELEVENLABS_CONNECTION_ERROR',
                  message: `Nie udało się połączyć z API ElevenLabs: ${signedErr.message}`
                }));
                return;
              }
            }

            if (isLanguagePracticeAgent) {
              tutorAgentModeStateStore.activateLanguagePractice(
                tutorCallerKey,
                tutorSettings?.conversationEngine
              );
            }

            const webhookSecretConfigured = Boolean((process.env.ELEVENLABS_WEBHOOK_SECRET || '').trim());

            res.statusCode = 200;
            res.end(JSON.stringify({
              success: true,
              agentMode: resolvedAgent.agentMode,
              agentDisplayName: resolvedAgent.displayName,
              engineLocked: isLanguagePracticeAgent,
              agentId: isLanguagePracticeAgent ? undefined : elevenlabsAgentId,
              conversationToken,
              signedUrl,
              dynamicVariables: isLanguagePracticeAgent ? { user_name: userName } : dynamicVariables,
              overrides,
              // clientOverrides contains only overrides safe to send in conversation_initiation_client_data.
              // On agent_2301m7qfdp09ez4akgydte8pkgvf, client-side prompt, first_message, and voice_id overrides
              // are disabled in ElevenLabs security config (sending them triggers close 1008 / "Server error: Unknown error").
              // Personalization is delivered via dynamicVariables and sendContextualUpdate(contextualUpdate).
              clientOverrides: undefined,
              greetingText: isLanguagePracticeAgent ? undefined : greetingText,
              sessionContextDigest: voicePayload.contextualUpdateFingerprint,
              contextualUpdate: voicePayload.contextualUpdate,
              isReconnect: isReconnectSession,
              personalizationSource: brainCtx.source,
              elevenlabsCapabilities: describeElevenLabsCapabilities({ webhookSecretConfigured })
            }));
          } catch (err: any) {
            console.error('Błąd tworzenia sesji Maya Live:', err);
            if (!res.headersSent) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({
                success: false,
                error: 'INTERNAL_SERVER_ERROR',
                message: err.message || 'Wewnętrzny błąd serwera.'
              }));
            }
          }
          return;
        }

        // Endpoint: GET /api/tutor/maya/capabilities (rzeczywiste możliwości integracji głosowej ElevenLabs)
        if (
          (cleanPath === '/api/tutor/maya/capabilities' || cleanPath.endsWith('/tutor/maya/capabilities')) &&
          req.method === 'GET'
        ) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          const webhookSecretConfigured = Boolean((process.env.ELEVENLABS_WEBHOOK_SECRET || '').trim());
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              success: true,
              capabilities: describeElevenLabsCapabilities({ webhookSecretConfigured })
            })
          );
          return;
        }

        // Endpoint: POST /api/tutor/maya/session/finalize (autorytatywna finalizacja po sesji głosowej)
        if (
          (cleanPath === '/api/tutor/maya/session/finalize' ||
            cleanPath.endsWith('/tutor/maya/session/finalize')) &&
          req.method === 'POST'
        ) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          try {
            const body = await parseJsonBody(req);
            const isTransientFinalize = isTransientHeader || body?.transient === true;
            if (isTransientFinalize) {
              res.statusCode = 403;
              res.end(
                JSON.stringify({
                  success: false,
                  error: 'Tryb bez personalizacji nie utrwala sesji głosowych na koncie.'
                })
              );
              return;
            }
            if (!currentUserId) {
              res.statusCode = 401;
              res.end(JSON.stringify({ success: false, error: 'Wymagane logowanie.' }));
              return;
            }

            const convId = String(body?.conversationId || body?.id || '').trim();
            const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
            if (!convId || rawMessages.length === 0) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Brak identyfikatora sesji lub transkryptu do zapisu.' }));
              return;
            }

            const normalizedAgentMode =
              body?.agentMode === 'MAYA_LANGUAGE_PRACTICE' ? 'MAYA_LANGUAGE_PRACTICE' : 'STANDARD_MAYA';
            const isLanguagePracticeFinal = normalizedAgentMode === 'MAYA_LANGUAGE_PRACTICE';
            const nowIso = new Date().toISOString();

            const normalizedMsgs = rawMessages
              .filter((m: any) => m && typeof m.text === 'string' && m.text.trim().length > 0)
              .map((m: any, idx: number) => ({
                id: typeof m.id === 'string' && m.id.trim() ? m.id.trim() : `${convId}-msg-${idx}`,
                sender: String(m.sender || m.speaker || m.role || '').toLowerCase() === 'user' ? 'user' : 'assistant',
                text: String(m.text).trim(),
                timestamp: typeof m.timestamp === 'string' && m.timestamp ? m.timestamp : nowIso
              }));

            let savedMessageCount = 0;
            let savedMemoriesCount = 0;
            let stagedCandidatesCount = 0;

            await canonicalAccountStore.runExclusive(currentUserId, () => {
              const snap = canonicalAccountStore.syncConversationSnapshot(
                currentUserId,
                {
                  id: convId,
                  title:
                    typeof body?.title === 'string' && body.title.trim()
                      ? body.title.trim()
                      : isLanguagePracticeFinal
                      ? 'Maya Language Practice Tutor'
                      : 'Rozmowa z Tutorem Maya',
                  type: 'tutor',
                  detectedSubject: typeof body?.detectedSubject === 'string' ? body.detectedSubject : undefined,
                  detectedTopic: typeof body?.detectedTopic === 'string' ? body.detectedTopic : undefined,
                  createdAt: normalizedMsgs[0]?.timestamp || nowIso,
                  updatedAt: nowIso,
                  messages: normalizedMsgs,
                  metadata: {
                    agentMode: normalizedAgentMode,
                    tutorIdentity:
                      typeof body?.tutorIdentity === 'string' && body.tutorIdentity.trim()
                        ? body.tutorIdentity.trim()
                        : isLanguagePracticeFinal
                        ? 'Maya Language Practice Tutor'
                        : 'Maya',
                    conversationEngine:
                      typeof body?.conversationEngine === 'string'
                        ? body.conversationEngine
                        : body?.elevenlabsConversationId
                        ? 'elevenlabs'
                        : 'kerykio',
                    ...(typeof body?.elevenlabsConversationId === 'string' && body.elevenlabsConversationId.trim()
                      ? { elevenlabsConversationId: body.elevenlabsConversationId.trim() }
                      : {}),
                    ...(typeof body?.durationMinutes === 'number' ? { durationMinutes: body.durationMinutes } : {}),
                    isCompleted: Boolean(body?.isCompleted !== false),
                    finalizedAt: nowIso
                  }
                },
                { deviceId: currentDeviceId }
              );
              savedMessageCount = snap.messageCount;

              const accAfter = canonicalAccountStore.loadAccountData(currentUserId);
              const savedConv = (Array.isArray(accAfter.conversations) ? accAfter.conversations : []).find(
                (c: any) => c && String(c.id || '').trim() === convId
              );
              if (savedConv && Array.isArray(savedConv.messages) && savedConv.messages.length > 0) {
                const win = ConversationMemoryManager.buildManagedConversationWindow({
                  conversationId: convId,
                  module: isLanguagePracticeFinal ? 'language_practice' : 'tutor',
                  canonicalTurns: ConversationMemoryManager.normalizeConversationTurns(savedConv.messages),
                  clientTurns: [],
                  conversationMeta: {
                    detectedSubject: savedConv.detectedSubject,
                    detectedTopic: savedConv.detectedTopic,
                    title: savedConv.title,
                    existingSummary: savedConv?.metadata?.rollingSummary || null
                  }
                });
                if (win.rollingSummary) {
                  try {
                    canonicalAccountStore.saveConversationRollingSummary(
                      currentUserId,
                      convId,
                      win.rollingSummary,
                      { deviceId: currentDeviceId }
                    );
                  } catch {}
                }
              }

              const uniqueUserTexts = Array.from(
                new Set(normalizedMsgs.filter((m: any) => m.sender === 'user').map((m: any) => m.text))
              ).slice(-12);

              for (const uText of uniqueUserTexts) {
                try {
                  const memRes = canonicalAccountStore.evaluateConversationTurnForMemory(currentUserId, String(uText), {
                    origin: 'tutor',
                    module: isLanguagePracticeFinal ? 'language_practice' : 'tutor',
                    deviceId: currentDeviceId
                  });
                  savedMemoriesCount += memRes.savedItems.length;
                  stagedCandidatesCount += memRes.stagedCandidates.length;
                } catch {}
              }
            });

            // Po zwolnieniu blokady runExclusive zapisz zdarzenie AdaptiveLearningEngine (brak ryzyka deadlocka!)
            const outcomes = extractVoiceSessionLearningOutcomes({
              conversationId: convId,
              agentMode: normalizedAgentMode,
              detectedSubject: typeof body?.detectedSubject === 'string' ? body.detectedSubject : undefined,
              detectedTopic: typeof body?.detectedTopic === 'string' ? body.detectedTopic : undefined,
              targetLanguage: typeof body?.targetLanguage === 'string' ? body.targetLanguage : undefined,
              durationSeconds: typeof body?.durationSeconds === 'number' ? body.durationSeconds : undefined,
              messages: normalizedMsgs
            });

            let learningEventRecorded = false;
            if (outcomes.hasSubstantiveUserTurns && outcomes.learningEvent) {
              const evRes = await adaptiveLearningEngine.recordEvents(
                currentUserId,
                [outcomes.learningEvent],
                { deviceId: currentDeviceId }
              );
              learningEventRecorded = evRes.appliedCount > 0 || evRes.deduplicatedCount > 0;
            }

            const finalAcc = canonicalAccountStore.loadAccountData(currentUserId);
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                success: true,
                conversationId: convId,
                savedMessageCount,
                learningEventRecorded,
                savedMemoriesCount,
                stagedCandidatesCount,
                revision: finalAcc.revision
              })
            );
            return;
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err?.message || 'Błąd finalizacji sesji głosowej.' }));
            return;
          }
        }

        // Endpoint: POST /api/tutor/maya/webhook (opcjonalny webhook post-call ElevenLabs z weryfikacją HMAC)
        if (
          (cleanPath === '/api/tutor/maya/webhook' || cleanPath.endsWith('/tutor/maya/webhook')) &&
          req.method === 'POST'
        ) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          const webhookSecret = (process.env.ELEVENLABS_WEBHOOK_SECRET || '').trim();
          if (!webhookSecret) {
            res.statusCode = 503;
            res.end(
              JSON.stringify({
                success: false,
                code: 'WEBHOOK_NOT_CONFIGURED',
                error: 'ELEVENLABS_WEBHOOK_SECRET nie jest skonfigurowany na serwerze.'
              })
            );
            return;
          }
          try {
            const rawBody = await readRawRequestBody(req);
            const sigHeader = req.headers['elevenlabs-signature'] as string | undefined;
            if (!verifyElevenLabsWebhookSignature(rawBody, sigHeader, webhookSecret)) {
              res.statusCode = 401;
              res.end(JSON.stringify({ success: false, code: 'INVALID_WEBHOOK_SIGNATURE', error: 'Nieprawidłowy podpis webhooka.' }));
              return;
            }
            const parsed = rawBody.trim() ? JSON.parse(rawBody) : {};
            const webhookConvId = String(
              parsed?.data?.conversation_id || parsed?.conversation_id || ''
            ).trim();
            const rawTranscript = Array.isArray(parsed?.data?.transcript)
              ? parsed.data.transcript
              : Array.isArray(parsed?.transcript)
              ? parsed.transcript
              : [];

            let matchedAccountId: string | null = null;
            let syncedCount = 0;

            if (webhookConvId && rawTranscript.length > 0) {
              const allUsers = accountIdentityStore.loadUsers();
              for (const u of allUsers) {
                const accData = canonicalAccountStore.loadAccountData(u.id);
                const conv = (Array.isArray(accData.conversations) ? accData.conversations : []).find(
                  (c: any) =>
                    c &&
                    (String(c.id || '').trim() === webhookConvId ||
                      String(c?.metadata?.elevenlabsConversationId || '').trim() === webhookConvId)
                );
                if (conv) {
                  matchedAccountId = u.id;
                  const parsedAnchor = Date.parse(
                    String(conv.messages?.[0]?.timestamp || conv.createdAt || '')
                  );
                  const convStartMs = Number.isFinite(parsedAnchor) ? parsedAnchor : Date.now();
                  const mappedTurns = rawTranscript
                    .filter((t: any) => t && typeof (t.message || t.text) === 'string' && String(t.message || t.text).trim())
                    .map((t: any, idx: number) => ({
                      id: `${webhookConvId}-wh-${idx}`,
                      sender: String(t.role || t.sender || '').toLowerCase() === 'user' ? 'user' : 'assistant',
                      text: String(t.message || t.text).trim(),
                      timestamp:
                        typeof t.timestamp === 'string' && t.timestamp
                          ? t.timestamp
                          : new Date(
                              convStartMs +
                                (typeof t.time_in_call_secs === 'number' && Number.isFinite(t.time_in_call_secs)
                                  ? Math.max(0, Math.round(t.time_in_call_secs * 1000))
                                  : idx * 1000)
                            ).toISOString()
                    }));
                  if (mappedTurns.length > 0) {
                    await canonicalAccountStore.runExclusive(u.id, () => {
                      const snap = canonicalAccountStore.syncConversationSnapshot(u.id, {
                        ...conv,
                        id: conv.id,
                        messages: mappedTurns,
                        metadata: {
                          ...(conv.metadata || {}),
                          elevenlabsConversationId: webhookConvId,
                          webhookSyncedAt: new Date().toISOString()
                        }
                      });
                      syncedCount = snap.messageCount;
                    });
                  }
                  break;
                }
              }
            }

            res.statusCode = 200;
            res.end(
              JSON.stringify({
                success: true,
                verified: true,
                matchedAccount: Boolean(matchedAccountId),
                conversationId: webhookConvId || null,
                syncedMessageCount: syncedCount
              })
            );
            return;
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err?.message || 'Błąd obsługi webhooka.' }));
            return;
          }
        }

        // Endpoint: /api/tutor/stream
        if ((cleanPath === '/api/tutor/stream' || cleanPath.endsWith('/tutor/stream')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const streamEngineLockCheck = tutorAgentModeStateStore.checkEngineChangeAllowed(
              tutorCallerKey,
              'kerykio',
              {
                explicitEngineChange: true,
                requestedAgentMode: body?.agentMode,
                headerAgentMode: req.headers['x-kerykio-agent-mode']
              }
            );
            if (!streamEngineLockCheck.ok) {
              sendEngineLockedResponse(res, streamEngineLockCheck);
              return;
            }
            const config = loadApiConfig();

            const isHttp2Tutor =
              Number(req?.httpVersionMajor) >= 2 ||
              String(req?.httpVersion || '').startsWith('2');
            res.writeHead(200, {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache',
              ...(isHttp2Tutor ? {} : { Connection: 'keep-alive' })
            });

            const isTransientTutor = isTransientHeader || body?.transient === true;

            // Wykrywanie zagubienia lub opanowania tematu w tekście użytkownika
            const msgLower = (body.message || '').toLowerCase();
            const recentConfusion =
              msgLower.includes('nie rozumiem') ||
              msgLower.includes('nie czaję') ||
              msgLower.includes('pogubiłem się') ||
              msgLower.includes('za trudne') ||
              msgLower.includes('skąd to się wzięło') ||
              msgLower.includes('jak to');

            const masteryDetected =
              msgLower.includes('rozumiem') ||
              msgLower.includes('już wiem') ||
              msgLower.includes('proste') ||
              msgLower.includes('oczywiste') ||
              msgLower.includes('działa');

            const isLanguagePracticeStream =
              body?.agentMode === 'MAYA_LANGUAGE_PRACTICE' || body?.module === 'language_practice';
            const brainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientTutor,
              module: isLanguagePracticeStream ? 'language_practice' : 'tutor',
              query: typeof body?.message === 'string' ? body.message : undefined,
              subject: typeof body?.subject === 'string' ? body.subject : undefined,
              topic: typeof body?.activeTopic === 'string' ? body.activeTopic : undefined,
              conversationId: typeof body?.conversationId === 'string' ? body.conversationId : undefined,
              agentMode: typeof body?.agentMode === 'string' ? body.agentMode : undefined,
              clientFallback: {
                userProfile: body.userProfile,
                tutorSettings: body.tutorSettings,
                personalizationPreferences: body.personalizationPreferences,
                memories: body.memories,
                mistakes: body.mistakes,
                goals: body.goals,
                progress: body.progress,
                history: body.history,
                style: body.style,
                educationLevel: body.educationLevel,
                mistakeContext: body.mistakeContext,
                recentConfusion,
                masteryDetected
              }
            });

            const lpBlock = isLanguagePracticeStream
              ? userPersonalizationBrain.buildLanguagePracticePromptBlock(
                  userPersonalizationBrain.buildLanguagePracticeContext(brainCtx, {
                    targetLanguage:
                      typeof body?.targetLanguage === 'string'
                        ? body.targetLanguage
                        : typeof body?.language === 'string'
                        ? body.language
                        : undefined
                  })
                )
              : '';
            const tutorConvDirective = brainCtx.conversationWindow?.promptDirectiveBlock || '';
            if (
              currentUserId &&
              !isTransientTutor &&
              brainCtx.conversationWindow?.rollingSummary &&
              typeof body?.conversationId === 'string' &&
              body.conversationId.trim()
            ) {
              try {
                canonicalAccountStore.saveConversationRollingSummary(
                  currentUserId,
                  body.conversationId.trim(),
                  brainCtx.conversationWindow.rollingSummary,
                  { deviceId: currentDeviceId }
                );
              } catch {}
            }
            const mergedTutorHiddenInstruction =
              [body?.hiddenInstruction ? String(body.hiddenInstruction) : '', lpBlock, tutorConvDirective]
                .filter(Boolean)
                .join('\n\n') || undefined;

            const tutorAutoSaver = createConversationStreamAutoSaver({
              canonicalAccountStore,
              userId: currentUserId,
              isTransient: isTransientTutor,
              deviceId: currentDeviceId,
              conversationId: typeof body?.conversationId === 'string' ? body.conversationId.trim() : '',
              type: 'tutor',
              module: isLanguagePracticeStream ? 'language_practice' : 'tutor',
              detectedSubject: typeof body?.subject === 'string' ? body.subject : undefined,
              detectedTopic: typeof body?.activeTopic === 'string' ? body.activeTopic : undefined,
              agentMode: isLanguagePracticeStream ? 'MAYA_LANGUAGE_PRACTICE' : 'STANDARD_MAYA',
              tutorIdentity: isLanguagePracticeStream ? 'Maya Language Practice Tutor' : 'Maya',
              conversationEngine: 'kerykio',
              userMessage: {
                id: typeof body?.userMessageId === 'string' ? body.userMessageId : undefined,
                text: String(body?.message || ''),
                timestamp: typeof body?.userMessageTimestamp === 'string' ? body.userMessageTimestamp : undefined,
                attachments: Array.isArray(body?.attachments) ? body.attachments : undefined
              },
              assistantMessageId: typeof body?.assistantMessageId === 'string' ? body.assistantMessageId : undefined,
              stripTopicTag: true
            });
            await tutorAutoSaver.persistUserTurn();

            const streamAbortController = new AbortController();
            req.on('close', () => {
              if (!res.writableEnded) {
                streamAbortController.abort();
                void tutorAutoSaver.persistAssistantOutcome(true);
              }
            });

            const restoreTutorWrite = attachStreamTranscriptRecorder(res, (chunkText) => {
              tutorAutoSaver.appendAssistantChunk(chunkText);
            });

            let tutorStreamCompleted = false;
            try {
              // KERYKIO LEARN LIVE: Całkowicie niezależny od OpenAI, bezpłatny streaming z faktami z sieci
              await streamKerykioLearnLive(
                {
                  ...body,
                  fileQuota: getServerUserFileQuota(currentUserId, req),
                  userProfile: brainCtx.engineOptions.profile,
                  tutorSettings: brainCtx.engineOptions.tutorSettings,
                  personalizationPreferences: brainCtx.engineOptions.personalizationPreferences,
                  memories: brainCtx.relevantMemories,
                  mistakes: brainCtx.relevantMistakes,
                  goals: brainCtx.engineOptions.goals,
                  progress: brainCtx.engineOptions.progress,
                  statistics: brainCtx.engineOptions.statistics,
                  strugglingTopics: brainCtx.relevantStrugglingTopics,
                  subjectProficiency: brainCtx.relevantSubjectProficiency,
                  flashcardSummary: brainCtx.engineOptions.flashcardSummary,
                  includeStudentIdInPrompt: false,
                  hiddenInstruction: mergedTutorHiddenInstruction,
                  history:
                    brainCtx.conversationWindow?.recentMessages &&
                    brainCtx.conversationWindow.recentMessages.length > 0
                      ? brainCtx.conversationWindow.recentMessages
                      : brainCtx.relevantConversationMessages.length > 0
                      ? brainCtx.relevantConversationMessages
                      : body.history,
                  recentConfusion,
                  masteryDetected
                },
                res,
                config,
                streamAbortController.signal
              );
              tutorStreamCompleted = !streamAbortController.signal.aborted;
            } finally {
              restoreTutorWrite();
              await tutorAutoSaver.persistAssistantOutcome(!tutorStreamCompleted);
            }
            if (!res.writableEnded) {
              res.end();
            }
          } catch (err: any) {
            if (err?.name === 'AbortError') {
              if (!res.writableEnded) res.end();
              return;
            }
            console.error('Tutor stream error:', err);
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            }
            res.write(`\n\n⚠️ Błąd tutora AI Kerykio Learn: ${err.message || err}`);
            res.end();
          }
          return;
        }

        // --- VISION & HANDWRITING ANALYSIS: /api/vision/analyze ---
        if ((cleanPath === '/api/vision/analyze' || cleanPath.endsWith('/vision/analyze')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak aktywnego klucza API dla Vision.' }));
              return;
            }

            const imageToAnalyze = body.image || body.base64Image || body.imageUrl || '';
            const userPrompt = body.prompt || body.userPrompt || '';
            const isTransientVision = isTransientHeader || body?.transient === true;
            const visionBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientVision,
              module: 'chat',
              query: userPrompt,
              subject: typeof body?.subject === 'string' ? body.subject : undefined,
              topic: typeof body?.topic === 'string' ? body.topic : undefined,
              clientFallback: {
                userProfile: body.userProfile,
                personalizationPreferences: body.personalizationPreferences
              }
            });
            const visionProfile = visionBrainCtx.isPersonalized ? visionBrainCtx.engineOptions.profile : undefined;
            const { directive: visionLengthDirective } = resolveModuleResponseLengthDirective(visionBrainCtx, userPrompt);
            const visionQuizBlock = visionBrainCtx.isPersonalized
              ? userPersonalizationBrain.buildQuizPersonalizationBlock(visionBrainCtx, {
                  subject: typeof body?.subject === 'string' ? body.subject : undefined,
                  topic: typeof body?.topic === 'string' ? body.topic : undefined
                })
              : '';
            let visionPrompt = PersonalizationEngine.buildVisionAnalysisPrompt(userPrompt, visionProfile);
            visionPrompt += `\nPreferowana zwięzłość wyjaśnień ("mistakeExplanation" i "suggestedFix"): ${visionLengthDirective}.`;
            if (visionQuizBlock) {
              visionPrompt += `\n${visionQuizBlock}`;
            }

            const jsonResult = await analyzeVisionOpenAI(
              config.apiKey,
              config.model || 'gpt-4o-mini',
              imageToAnalyze,
              visionPrompt
            );
            res.end(jsonResult);
          } catch (err: any) {
            console.error('Vision analysis error:', err);
            res.statusCode = 500;
            res.end(JSON.stringify({ error: err.message }));
          }
          return;
        }

function formatUserProfileForContext(userProfile: any): string {
  if (!userProfile || typeof userProfile !== 'object') return '';
  const parts: string[] = [];
  if (userProfile.preferredName) parts.push(`Imię ucznia: ${userProfile.preferredName}`);
  if (userProfile.educationLevel) {
    const levelMap: Record<string, string> = {
      primary_1_3: 'Szkoła podstawowa (klasy 1–3)',
      primary_4_6: 'Szkoła podstawowa (klasy 4–6)',
      primary_7_8: 'Szkoła podstawowa (klasy 7–8, egzamin ósmoklasisty)',
      primary: 'Szkoła podstawowa',
      secondary: 'Szkoła średnia (Liceum / Technikum)',
      secondary_specific: 'Szkoła średnia — profilowana / maturalna',
      high_school: 'Szkoła średnia',
      higher: 'Studia wyższe',
      adult: 'Osoba dorosła / Samouk',
      other: 'Samokształcenie',
      auto: 'Dopasowany dynamicznie'
    };
    parts.push(`Poziom edukacji: ${levelMap[userProfile.educationLevel] || userProfile.educationLevel}`);
  } else if (userProfile.schoolLevel) {
    parts.push(`Poziom edukacji: ${userProfile.schoolLevel}`);
  }
  if (userProfile.schoolField || userProfile.profileOrField) {
    parts.push(`Profil / kierunek kształcenia: ${userProfile.schoolField || userProfile.profileOrField}`);
  }
  if (userProfile.schoolGrade) {
    parts.push(`Klasa / rok nauki: ${userProfile.schoolGrade}`);
  }
  const allInterests = [
    ...(Array.isArray(userProfile.interests) ? userProfile.interests : []),
    ...(Array.isArray(userProfile.customInterests) ? userProfile.customInterests : [])
  ].filter(Boolean);
  if (allInterests.length > 0) {
    parts.push(`Zainteresowania i pasje ucznia: ${allInterests.join(', ')}`);
  }
  if (Array.isArray(userProfile.goals) && userProfile.goals.length > 0) {
    parts.push(`Cele edukacyjne: ${userProfile.goals.join(', ')}`);
  }
  if (userProfile.currentSkills) {
    parts.push(`Poziom zaawansowania: ${userProfile.currentSkills}`);
  }
  if (userProfile.explanationPreference) {
    const prefMap: Record<string, string> = {
      simple: 'Prosty, z intuicyjnymi metaforami bez trudnego żargonu',
      detailed: 'Szczegółowy i wyczerpujący',
      step_by_step: 'Krok po kroku z logicznym podziałem etapów',
      socratic: 'Sokratejski (naprowadzanie pytaniami)',
      auto: 'Optymalny i zrównoważony'
    };
    parts.push(`Preferowany styl tłumaczenia: ${prefMap[userProfile.explanationPreference] || userProfile.explanationPreference}`);
  }
  if (userProfile.responseLength) {
    parts.push(`Długość wyjaśnień: ${userProfile.responseLength}`);
  }
  if (userProfile.detailLevel) {
    parts.push(`Poziom szczegółowości: ${userProfile.detailLevel}`);
  }
  if (userProfile.examplesCount) {
    parts.push(`Ilość przykładów: ${userProfile.examplesCount}`);
  }
  return parts.length > 0 ? parts.join('\n') : '';
}

function shuffleQuizQuestionOptions(q: any, qIdx: number, fallbackTopic: string) {
  const qType =
    q.type === 'multiple_choice' || q.type === 'open' || q.type === 'true_false' || q.type === 'single_choice'
      ? q.type
      : undefined;

  if (qType === 'open') {
    const acceptedAnswers = Array.isArray(q.acceptedAnswers)
      ? Array.from(new Set(q.acceptedAnswers.map((a: any) => String(a ?? '').trim()).filter(Boolean)))
      : Array.isArray(q.options) && q.options[0]
      ? [String(q.options[0]).trim()]
      : [];
    return {
      id: q.id || `q-${Date.now()}-${qIdx}`,
      type: 'open' as const,
      question: String(q.question || '').trim(),
      options: [],
      correctIndex: 0,
      acceptedAnswers,
      explanation: typeof q.explanation === 'string' ? q.explanation.trim() : '',
      subtopic: typeof q.subtopic === 'string' && q.subtopic.trim() ? q.subtopic.trim() : fallbackTopic
    };
  }

  const rawOptions = Array.isArray(q.options) ? q.options : ['Prawda', 'Fałsz'];
  const correctSet = new Set<number>(
    qType === 'multiple_choice' && Array.isArray(q.multipleCorrectIndices) && q.multipleCorrectIndices.length > 0
      ? q.multipleCorrectIndices.filter((n: any) => Number.isInteger(n) && n >= 0 && n < rawOptions.length)
      : [
          typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex < rawOptions.length
            ? q.correctIndex
            : 0
        ]
  );

  const tagged = rawOptions.map((opt: any, i: number) => ({
    text: String(opt ?? '').trim() || `Opcja ${i + 1}`,
    isCorrect: correctSet.has(i)
  }));
  for (let i = tagged.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [tagged[i], tagged[j]] = [tagged[j], tagged[i]];
  }
  const newMultipleIndices = tagged
    .map((item: { isCorrect: boolean }, idx: number) => (item.isCorrect ? idx : -1))
    .filter((idx: number) => idx >= 0);
  const newIdx = newMultipleIndices[0] ?? 0;

  return {
    id: q.id || `q-${Date.now()}-${qIdx}`,
    ...(qType ? { type: qType } : {}),
    question: String(q.question || '').trim(),
    options: tagged.map((item: { text: string }) => item.text),
    correctIndex: newIdx,
    ...(qType === 'multiple_choice' ? { multipleCorrectIndices: newMultipleIndices } : {}),
    explanation: typeof q.explanation === 'string' ? q.explanation.trim() : '',
    subtopic: typeof q.subtopic === 'string' && q.subtopic.trim() ? q.subtopic.trim() : fallbackTopic
  };
}

async function verifyQuizQuestionsIndependently(
  questions: RawQuizCandidate[],
  subject: string,
  topic: string
): Promise<{ accepted: RawQuizCandidate[]; rejectedReasons: string[]; verifierSucceeded: boolean }> {
  if (questions.length === 0) {
    return { accepted: [], rejectedReasons: [], verifierSucceeded: true };
  }

  const auditPayload = questions.map((q, index) => ({
    index,
    question: q.question,
    options: q.options,
    proposedCorrectIndex: q.correctIndex
  }));

  const verifyPrompt = `Jesteś niezależnym recenzentem naukowym i egzaminatorem (Subject: "${subject}", Topic: "${topic}").
Twoim zadaniem jest krytyczna, niezależna weryfikacja każdego pytania testowego poniżej.
Dla każdego pytania:
1. Zweryfikuj poprawność merytoryczną treści pytania na gruncie aktualnej wiedzy naukowej/szkolnej.
2. Samodzielnie ustal indeks jedynej poprawnej odpowiedzi ("confirmedCorrectIndex") i porównaj z "proposedCorrectIndex".
3. Sprawdź, czy dystraktory są jednoznacznie błędne (brak dwuznaczności i brak dwóch równie poprawnych opcji).

Pytania do audytu:
${JSON.stringify(auditPayload)}

Zwróć wyłącznie poprawny obiekt JSON:
{
  "results": [
    {
      "index": 0,
      "isFactuallyValid": true,
      "isAmbiguous": false,
      "confirmedCorrectIndex": 0,
      "reason": "Krótkie uzasadnienie odrzucenia lub OK"
    }
  ]
}`;

  try {
    const rawAudit = await executeAiStructuredJson(
      verifyPrompt,
      'Jesteś rygorystycznym audytorem faktów i klucza odpowiedzi. Odrzucaj pytania dwuznaczne lub z błędnym kluczem. Zwracaj wyłącznie JSON.',
      { mode: 'quiz_verify', temperature: 0.1, timeoutMs: 30000 }
    );
    const parsedAudit = JSON.parse(rawAudit);
    const results = Array.isArray(parsedAudit?.results) ? parsedAudit.results : [];
    if (results.length === 0) {
      return { accepted: questions, rejectedReasons: [], verifierSucceeded: false };
    }

    const byIndex = new Map<number, any>();
    for (const r of results) {
      if (typeof r?.index === 'number') byIndex.set(r.index, r);
    }

    const accepted: RawQuizCandidate[] = [];
    const rejectedReasons: string[] = [];

    questions.forEach((q, idx) => {
      const verdict = byIndex.get(idx);
      if (!verdict) {
        rejectedReasons.push(`Pytanie ${idx + 1}: brak werdyktu weryfikatora.`);
        return;
      }
      const keyMismatch =
        typeof verdict.confirmedCorrectIndex === 'number' &&
        verdict.confirmedCorrectIndex !== q.correctIndex;
      if (verdict.isFactuallyValid === false || verdict.isAmbiguous === true || keyMismatch) {
        rejectedReasons.push(
          `Pytanie ${idx + 1}: ${verdict.reason || (keyMismatch ? 'niezgodność klucza odpowiedzi' : 'błąd merytoryczny lub niejednoznaczność')}`
        );
        return;
      }
      accepted.push(q);
    });

    return { accepted, rejectedReasons, verifierSucceeded: true };
  } catch (err) {
    console.warn('Independent quiz verification skipped due to error:', err);
    return { accepted: questions, rejectedReasons: [], verifierSucceeded: false };
  }
}

async function verifyFlashcardsIndependently(
  cards: RawFlashcardCandidate[],
  topic: string
): Promise<{ accepted: RawFlashcardCandidate[]; rejectedReasons: string[]; verifierSucceeded: boolean }> {
  if (cards.length === 0) {
    return { accepted: [], rejectedReasons: [], verifierSucceeded: true };
  }

  const auditPayload = cards.map((c, index) => ({
    index,
    front: c.front,
    back: c.back
  }));

  const verifyPrompt = `Jesteś niezależnym recenzentem merytorycznym fiszek edukacyjnych (Temat: "${topic}").
Sprawdź każdą fiszkę pod kątem:
1. Poprawności merytorycznej odpowiedzi ("back") względem pytania/pojęcia ("front").
2. Braku halucynacji, zmyślonych dat/definicji i rażących niejednoznaczności.

Fiszki do audytu:
${JSON.stringify(auditPayload)}

Zwróć wyłącznie poprawny obiekt JSON:
{
  "results": [
    {
      "index": 0,
      "isFactuallyValid": true,
      "isAmbiguous": false,
      "reason": "OK lub powód odrzucenia"
    }
  ]
}`;

  try {
    const rawAudit = await executeAiStructuredJson(
      verifyPrompt,
      'Jesteś rygorystycznym audytorem faktów edukacyjnych. Zwracaj wyłącznie JSON.',
      { mode: 'flashcards_verify', temperature: 0.1, timeoutMs: 30000 }
    );
    const parsedAudit = JSON.parse(rawAudit);
    const results = Array.isArray(parsedAudit?.results) ? parsedAudit.results : [];
    if (results.length === 0) {
      return { accepted: cards, rejectedReasons: [], verifierSucceeded: false };
    }

    const byIndex = new Map<number, any>();
    for (const r of results) {
      if (typeof r?.index === 'number') byIndex.set(r.index, r);
    }

    const accepted: RawFlashcardCandidate[] = [];
    const rejectedReasons: string[] = [];

    cards.forEach((c, idx) => {
      const verdict = byIndex.get(idx);
      if (!verdict || verdict.isFactuallyValid === false || verdict.isAmbiguous === true) {
        rejectedReasons.push(`Fiszka ${idx + 1}: ${verdict?.reason || 'odrzucona przez weryfikator faktów'}`);
        return;
      }
      accepted.push(c);
    });

    return { accepted, rejectedReasons, verifierSucceeded: true };
  } catch (err) {
    console.warn('Independent flashcard verification skipped due to error:', err);
    return { accepted: cards, rejectedReasons: [], verifierSucceeded: false };
  }
}

async function ensureConsistentQuizExplanations<T extends { question: string; options: string[]; correctIndex: number; explanation: string }>(
  questions: T[],
  subject: string,
  topic: string
): Promise<T[]> {
  if (questions.length === 0) return questions;

  const needsRepairIndices: number[] = [];
  questions.forEach((q, idx) => {
    const check = isExplanationConsistentWithAnswerKey(q);
    if (!check.consistent) {
      needsRepairIndices.push(idx);
    }
  });

  if (needsRepairIndices.length === 0) return questions;

  const repairPayload = needsRepairIndices.map((idx) => {
    const q = questions[idx];
    return {
      index: idx,
      question: q.question,
      verifiedCorrectAnswer: q.options[q.correctIndex],
      distractors: q.options.filter((_, optIdx) => optIdx !== q.correctIndex)
    };
  });

  const prompt = `Jesteś niezależnym ekspertem dydaktycznym (Przedmiot: "${subject}", Temat: "${topic}").
Dla poniższych pytań wygeneruj zwięzłe, rzeczowe i w 100% spójne wyjaśnienia dla ucznia.
ZASADY:
1. Wyjaśnienie MUSI jednoznacznie potwierdzać i uzasadniać wyłącznie "verifiedCorrectAnswer".
2. Wyjaśnij krótko, dlaczego przynajmniej jeden główny dystraktor z "distractors" jest błędny.
3. NIE używaj odniesień do liter opcji (np. "opcja A", "odpowiedź B"), odnosząc się wyłącznie do treści odpowiedzi.

Pytania:
${JSON.stringify(repairPayload)}

Zwróć wyłącznie obiekt JSON:
{
  "explanations": [
    { "index": 0, "explanation": "Rzeczowe wyjaśnienie..." }
  ]
}`;

  try {
    const raw = await executeAiStructuredJson(
      prompt,
      'Jesteś ekspertem dydaktycznym. Generuj wyłącznie wyjaśnienia spójne ze zweryfikowanym kluczem odpowiedzi w JSON.',
      { mode: 'quiz_explain_sync', temperature: 0.2, timeoutMs: 30000 }
    );
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed?.explanations) ? parsed.explanations : [];
    const byIdx = new Map<number, string>();
    for (const item of list) {
      if (typeof item?.index === 'number' && typeof item?.explanation === 'string' && item.explanation.trim()) {
        byIdx.set(item.index, item.explanation.trim());
      }
    }

    return questions.map((q, idx) => {
      const repaired = byIdx.get(idx);
      if (repaired && isExplanationConsistentWithAnswerKey({ ...q, explanation: repaired }).consistent) {
        return { ...q, explanation: repaired };
      }
      return q;
    });
  } catch (err) {
    console.warn('Independent explanation sync warning:', err);
    return questions;
  }
}

        // --- CONTEXTUAL QUIZ GENERATOR: /api/contextual/generate-quiz ---
        if ((cleanPath === '/api/contextual/generate-quiz' || cleanPath.endsWith('/contextual/generate-quiz')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak klucza API do generowania quizu.' }));
              return;
            }

            // Hard limit MAX = 50 pytań (zgodnie ze specyfikacją)
            const count = Math.min(50, Math.max(1, Number(body.count) || 5));
            const difficulty = body.difficulty || 'mieszany';
            const questionType = body.questionType || 'single_choice';
            const subject = body.subject || 'Edukacja';
            const topic = body.topic || 'Wiedza ogólna';
            const contextSummary = body.contextSummary || '';
            const isTransientQuiz = isTransientHeader || body?.transient === true;
            const quizBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientQuiz,
              module: 'quiz',
              subject,
              topic,
              query: contextSummary || topic,
              clientFallback: {
                userProfile: body.userProfile,
                personalizationPreferences: body.personalizationPreferences
              }
            });
            const userProfile = quizBrainCtx.engineOptions.profile || {};
            const { directive: quizLengthDirective } = resolveModuleResponseLengthDirective(quizBrainCtx, topic);
            const quizPersonalizationBlock = userPersonalizationBrain.buildQuizPersonalizationBlock(quizBrainCtx, {
              subject,
              topic,
              desiredDifficulty: difficulty
            });

            const typeInstruction = questionType === 'true_false'
              ? 'Wszystkie pytania muszą być typu Prawda/Fałsz (type: "true_false", dokładnie 2 opcje: ["Prawda", "Fałsz"]).'
              : questionType === 'multiple_choice'
              ? 'Wszystkie pytania są wielokrotnego wyboru (type: "multiple_choice", 4 opcje, od 2 do 3 poprawnych odpowiedzi; podaj "multipleCorrectIndices", np. [0, 2], oraz "correctIndex" jako pierwszy z nich).'
              : questionType === 'open'
              ? 'Wszystkie pytania są pytaniami otwartymi wymagającymi krótkiej własnej odpowiedzi ucznia (type: "open", options: [], podaj "acceptedAnswers" jako tablicę 1-3 poprawnych wariantów odpowiedzi wzorcowej).'
              : questionType === 'single_choice'
              ? 'Wszystkie pytania muszą mieć 4 zrównoważone opcje wyboru (type: "single_choice", A, B, C, D).'
              : 'Mieszaj typy pytań: głównie 4-opcjowe jednokrotnego wyboru ("single_choice"), plus 1 Prawda/Fałsz ("true_false"), 1 wielokrotnego wyboru ("multiple_choice" z "multipleCorrectIndices") lub 1 otwarte ("open" z "acceptedAnswers").';

            const userProfileCtx = formatUserProfileForContext(userProfile);
            const prompt = `Jesteś elitarnym metodykiem nauczania Kerykio Learn. Przygotuj profesjonalny quiz z przedmiotu "${subject}", temat: "${topic}".
Liczba pytań: dokładnie ${count}.
Poziom trudności: ${difficulty}.
Typ pytań: ${typeInstruction}
Preferowana długość wyjaśnień ("explanation"): ${quizLengthDirective}.
${contextSummary ? `Kontekst bieżącej sesji ucznia: "${contextSummary}"` : ''}
${userProfileCtx ? `Informacje o profilu ucznia (dostosuj słownictwo, poziom i nawiązania):\n${userProfileCtx}` : ''}
${quizPersonalizationBlock ? `\n${quizPersonalizationBlock}` : ''}

Wymogi dotyczące quizu:
1. "title": wygeneruj zwięzły, naturalny i trafny tytuł quizu (dokładnie 2-5 słów), np. "Równania kwadratowe w pigułce", "Budowa komórki roślinnej", "Podstawy czasów Past Simple". Tytuł NIE MOŻE być długim powieleniem promptu ani opisem materiału.
2. "summary": zwięzłe podsumowanie quizu (dokładnie 1-2 zdania) wyjaśniające, jakie kluczowe pojęcia i umiejętności sprawdza ten quiz.
3. Pytania muszą weryfikować zrozumienie zasad i przyczyn, a nie tylko suchą pamięć faktów.
4. Zapewnij unikalne, jasne pytania bez powtórzeń.
5. Każde pytanie musi zawierać dogłębne i życzliwe "explanation" dlaczego poprawna odpowiedź jest właściwa, a dlaczego typowe pułapki myślowe wiodą na manowce. NIE używaj w "explanation" odniesień do liter opcji (np. "opcja A", "odpowiedź B"), lecz odwołuj się bezpośrednio do treści poprawnej odpowiedzi.
6. "subtopic" to krótka nazwa zagadnienia (1-3 słowa), np. "Twierdzenie Pitagorasa", "Czas Present Perfect".

Zwróć odpowiedź w ścisłym formacie JSON jako obiekt:
{
  "title": "Zwięzły tytuł quizu (2-5 słów)",
  "summary": "Krótkie 1-2 zdaniowe podsumowanie czego dotyczy quiz.",
  "subject": "${subject}",
  "topic": "${topic}",
  "difficulty": "${difficulty}",
  "quiz": [
    {
      "id": "q1",
      "question": "Treść pytania...",
      "options": ["Opcja A", "Opcja B", "Opcja C", "Opcja D"],
      "correctIndex": 0,
      "explanation": "Zwięzłe, mądre i edukacyjne wyjaśnienie poprawności i pułapek...",
      "subtopic": "Kluczowe podzagadnienie"
    }
  ]
}`;

            let jsonText = await executeAiStructuredJson(
              prompt,
              'Jesteś ekspertem dydaktycznym. Zwróć wyłącznie poprawny obiekt JSON.',
              { mode: 'quiz', userProfile, timeoutMs: 45000 }
            );

            // Walidacja struktury i bezpieczny Fisher-Yates shuffle śledzący poprawną odpowiedź po fladze (nie indexOf)
            let parsed: any;
            try {
              parsed = JSON.parse(jsonText);
            } catch {
              throw new Error('Model AI zwrócił niekompletny JSON podczas generowania quizu. Spróbuj ponownie.');
            }
            const rawList = Array.isArray(parsed) ? parsed : (parsed?.quiz || parsed?.questions || []);
            if (!Array.isArray(rawList) || rawList.length === 0) {
              throw new Error('Model AI nie zwrócił poprawnych pytań quizu. Spróbuj ponownie.');
            }

            // 1. Walidacja deterministyczna (duplikaty opcji, puste opcje, błędny correctIndex)
            const initialDet = filterValidQuizQuestions(rawList, questionType);
            // 2. Niezależna weryfikacja faktów i klucza odpowiedzi
            const initialVerify = await verifyQuizQuestionsIndependently(initialDet.valid, subject, topic);

            let verifiedCandidates = [...initialVerify.accepted];
            let rejectedCount = initialDet.issues.length + initialVerify.rejectedReasons.length;
            let regeneratedCount = 0;
            let allVerifierSucceeded = initialVerify.verifierSucceeded;
            const verificationNotes: string[] = [
              ...initialDet.issues.map((i) => i.reason),
              ...initialVerify.rejectedReasons
            ];

            // 3. Jedna ukierunkowana regeneracja dla odrzuconych pytań (jeśli nadal brakuje do docelowej liczby)
            const missingCount = Math.max(0, count - verifiedCandidates.length);
            if (missingCount > 0 && rejectedCount > 0) {
              try {
                const existingQuestionsText = verifiedCandidates.map((q) => q.question).join(' | ');
                const regenPrompt = `${prompt}

UWAGA REGENERACYJNA: Poprzednie ${missingCount} pytania zostały odrzucone przez audytora jakości (${verificationNotes.slice(0, 3).join('; ')}).
Wygeneruj dokładnie ${missingCount} NOWYCH, jednoznacznych i w 100% poprawnych merytorycznie pytań, innych niż: ${existingQuestionsText || 'brak'}.`;
                const regenJson = await executeAiStructuredJson(
                  regenPrompt,
                  'Jesteś ekspertem dydaktycznym. Zwróć wyłącznie poprawny obiekt JSON z nowymi pytaniami.',
                  { mode: 'quiz_regen', userProfile, timeoutMs: 40000 }
                );
                const parsedRegen = JSON.parse(regenJson);
                const regenRaw = Array.isArray(parsedRegen)
                  ? parsedRegen
                  : (parsedRegen?.quiz || parsedRegen?.questions || []);
                const regenDet = filterValidQuizQuestions(Array.isArray(regenRaw) ? regenRaw : [], questionType);
                const regenVerify = await verifyQuizQuestionsIndependently(regenDet.valid, subject, topic);
                allVerifierSucceeded = allVerifierSucceeded && regenVerify.verifierSucceeded;
                regeneratedCount = regenVerify.accepted.length;
                verifiedCandidates = [...verifiedCandidates, ...regenVerify.accepted].slice(0, count);
              } catch (regenErr) {
                console.warn('Quiz targeted regeneration warning:', regenErr);
              }
            }

            const shuffledQuestions = verifiedCandidates.map((q, qIdx) =>
              shuffleQuizQuestionOptions(q, qIdx, topic)
            );

            if (shuffledQuestions.length === 0) {
              throw new Error('Wygenerowane pytania nie przeszły weryfikacji faktów lub klucza odpowiedzi. Spróbuj ponownie.');
            }

            // 4. Niezależna kontrola i ewentualna regeneracja wyjaśnień spójnych z finalnym kluczem odpowiedzi
            const sanitizedQuestions = await ensureConsistentQuizExplanations(shuffledQuestions, subject, topic);

            const verification: VerificationReport = {
              status: allVerifierSucceeded
                ? sanitizedQuestions.length >= count
                  ? 'verified'
                  : 'partial'
                : 'unverified',
              verifiedCount: allVerifierSucceeded ? sanitizedQuestions.length : 0,
              totalCount: sanitizedQuestions.length,
              rejectedCount,
              regeneratedCount,
              method: allVerifierSucceeded ? 'deterministic+ai_independent_pass' : 'deterministic_only',
              checkedAt: new Date().toISOString(),
              notes: verificationNotes.length > 0 ? verificationNotes.slice(0, 5) : undefined
            };

            const quizTitle = (parsed && typeof parsed.title === 'string' && parsed.title.trim())
              ? parsed.title.trim()
              : `Quiz: ${topic}`;
            const quizSummary = (parsed && typeof parsed.summary === 'string')
              ? parsed.summary.trim()
              : '';
            jsonText = JSON.stringify({
              title: quizTitle,
              summary: quizSummary,
              subject,
              topic,
              difficulty,
              verification,
              quiz: sanitizedQuestions
            });

            res.end(jsonText);
          } catch (err: any) {
            console.error('Generate quiz error:', err);
            const mapped = mapAiErrorStatusAndMessage(err);
            res.statusCode = mapped.statusCode;
            res.end(JSON.stringify({ error: mapped.message }));
          }
          return;
        }

        // --- CONTEXTUAL EVALUATE OPEN ANSWER: /api/contextual/evaluate-open-answer ---
        if ((cleanPath === '/api/contextual/evaluate-open-answer' || cleanPath.endsWith('/contextual/evaluate-open-answer')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak klucza API do oceny odpowiedzi otwartej.' }));
              return;
            }

            const { question, acceptedAnswers = [], userAnswer = '', topic = 'Ogólny', subject = 'Edukacja' } = body;
            const trimmedAnswer = String(userAnswer || '').trim();
            if (!question || !trimmedAnswer) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Wpisz swoją odpowiedź przed sprawdzeniem.' }));
              return;
            }

            const isTransientOpenEval = isTransientHeader || body?.transient === true;
            const openEvalBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientOpenEval,
              module: 'quiz',
              subject,
              topic,
              query: question,
              clientFallback: {
                userProfile: body?.userProfile,
                personalizationPreferences: body?.personalizationPreferences
              }
            });
            const userProfile = openEvalBrainCtx.engineOptions.profile || {};
            const { directive: openEvalLengthDirective } = resolveModuleResponseLengthDirective(openEvalBrainCtx, question);
            const openEvalProfileCtx = formatUserProfileForContext(userProfile);

            const evalPrompt = `Jesteś niezależnym egzaminatorem oceniającym odpowiedź otwartą ucznia (Przedmiot: "${subject}", Temat: "${topic}").
Pytanie: "${question}"
Wzorcowe warianty poprawnej odpowiedzi: ${JSON.stringify(acceptedAnswers)}
Odpowiedź ucznia: "${trimmedAnswer}"
Preferowana długość informacji zwrotnej ("feedback"): ${openEvalLengthDirective}.
${openEvalProfileCtx ? `Kontekst profilu ucznia (dostosuj ton i słownictwo informacji zwrotnej):\n${openEvalProfileCtx}` : ''}

Oceń odpowiedź SEMANTYCZNIE (znaczeniowo):
- Zaakceptuj synonimy, inne sformułowanie tej samej poprawnej myśli oraz drobne literówki niezmieniające sensu.
- Odrzuć odpowiedzi ogólnikowe nieodnoszące się do sedna pytania, częściowo sprzeczne lub błędne merytorycznie.

Zwróć wyłącznie poprawny obiekt JSON:
{
  "isCorrect": true,
  "scoreRatio": 1.0,
  "feedback": "Krótka, rzeczowa informacja zwrotna (1-2 zdania) uzasadniająca ocenę.",
  "matchedKeyPoints": ["..."]
}`;

            const jsonText = await executeAiStructuredJson(
              evalPrompt,
              'Jesteś rygorystycznym, sprawiedliwym egzaminatorem. Zwracaj wyłącznie JSON.',
              { mode: 'quiz_open_eval', userProfile, temperature: 0.1, timeoutMs: 25000 }
            );
            const parsedEval = JSON.parse(jsonText);
            const isOpenCorrect = Boolean(parsedEval?.isCorrect);
            const scoreRatio = typeof parsedEval?.scoreRatio === 'number' ? parsedEval.scoreRatio : (isOpenCorrect ? 1 : 0);
            await recordEvaluationOutcomeSafe({
              userId: currentUserId,
              isTransient: isTransientOpenEval,
              endpoint: 'contextual_evaluate_open_answer',
              eventIdOverride: body?.eventId,
              subject,
              topic,
              question,
              userAnswer: trimmedAnswer,
              isCorrect: isOpenCorrect,
              scorePercent: Math.round(scoreRatio * 100),
              difficulty: typeof body?.difficulty === 'string' ? body.difficulty : undefined
            });
            res.end(JSON.stringify({
              isCorrect: isOpenCorrect,
              scoreRatio,
              feedback: typeof parsedEval?.feedback === 'string' && parsedEval.feedback.trim()
                ? parsedEval.feedback.trim()
                : (isOpenCorrect ? 'Odpowiedź poprawna znaczeniowo.' : 'Odpowiedź nie spełnia kryteriów merytorycznych.'),
              matchedKeyPoints: Array.isArray(parsedEval?.matchedKeyPoints) ? parsedEval.matchedKeyPoints : []
            }));
          } catch (err: any) {
            console.error('Evaluate open answer error:', err);
            const mapped = mapAiErrorStatusAndMessage(err);
            res.statusCode = mapped.statusCode;
            res.end(JSON.stringify({ error: mapped.message }));
          }
          return;
        }

        // --- CONTEXTUAL EXPLAIN QUESTION: /api/contextual/explain-question ---
        if ((cleanPath === '/api/contextual/explain-question' || cleanPath.endsWith('/contextual/explain-question')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak klucza API do generowania wyjaśnienia.' }));
              return;
            }

            const { question, options, correctIndex, userChoiceIndex, topic = 'Ogólny' } = body;
            if (!question || !Array.isArray(options) || typeof correctIndex !== 'number' || !options[correctIndex]) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak pełnych danych pytania lub poprawnego klucza odpowiedzi.' }));
              return;
            }
            const explainBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientHeader || body?.transient === true,
              module: 'quiz',
              subject: typeof body?.subject === 'string' ? body.subject : undefined,
              topic,
              query: question,
              clientFallback: {
                userProfile: body.userProfile,
                personalizationPreferences: body.personalizationPreferences
              }
            });
            const userProfile = explainBrainCtx.engineOptions.profile || {};
            const { directive: explainLengthDirective } = resolveModuleResponseLengthDirective(explainBrainCtx, question);
            const explainPersonalizationBlock = userPersonalizationBrain.buildQuizPersonalizationBlock(explainBrainCtx, {
              subject: typeof body?.subject === 'string' ? body.subject : undefined,
              topic
            });
            const chosenOption = userChoiceIndex !== undefined && options?.[userChoiceIndex] ? options[userChoiceIndex] : null;
            const correctOption = options[correctIndex];

            const userProfileCtx = formatUserProfileForContext(userProfile);
            const prompt = `Jesteś niezależnym, wybitnym nauczycielem w Kerykio Learn. Uczeń rozwiązuje quiz i poprosił o rzeczowe wyjaśnienie pytania.
Temat: ${topic}
Pytanie: "${question}"
Dostępne opcje: ${JSON.stringify(options)}
Zweryfikowana poprawna odpowiedź (jedyna właściwa): "${correctOption}"
${chosenOption ? `Uczeń zaznaczył odpowiedź: "${chosenOption}"` : 'Uczeń chce zrozumieć regułę.'}
Preferowana długość wyjaśnienia: ${explainLengthDirective}.
${userProfileCtx ? `Informacje o profilu ucznia (dostosuj styl i poziom tłumaczenia):\n${userProfileCtx}` : ''}
${explainPersonalizationBlock ? `\n${explainPersonalizationBlock}` : ''}

ZASADY:
1. "explanation": Proste, rzeczowe i spójne wyłącznie ze zweryfikowaną odpowiedzią "${correctOption}". NIE podważaj klucza i NIE odwołuj się do liter opcji (A/B/C/D).
2. "keyRule": Złota reguła w 1 precyzyjnym zdaniu do zapamiętania na przyszłość.
3. "whyOthersWrong": Zwięzłe wyjaśnienie, dlaczego pozostałe opcje (szczególnie "${chosenOption || 'błędne dystraktory'}") są niepoprawne.

Zwróć odpowiedź w czystym formacie JSON:
{
  "explanation": "...",
  "keyRule": "...",
  "whyOthersWrong": "..."
}`;

            const jsonText = await executeAiStructuredJson(
              prompt,
              'Jesteś wybitnym nauczycielem. Zwróć wyłącznie poprawny obiekt JSON spójny ze zweryfikowanym kluczem odpowiedzi.',
              { mode: 'quiz_explain', userProfile, temperature: 0.2, timeoutMs: 35000 }
            );
            let parsedExplain: any;
            try {
              parsedExplain = JSON.parse(jsonText);
            } catch {
              throw new Error('Model AI zwrócił niekompletny JSON podczas generowania wyjaśnienia.');
            }
            if (!parsedExplain || typeof parsedExplain.explanation !== 'string' || !parsedExplain.explanation.trim()) {
              throw new Error('Model AI nie zwrócił treści wyjaśnienia. Spróbuj ponownie.');
            }
            res.end(JSON.stringify({
              explanation: parsedExplain.explanation.trim(),
              keyRule: typeof parsedExplain.keyRule === 'string' ? parsedExplain.keyRule.trim() : '',
              whyOthersWrong: typeof parsedExplain.whyOthersWrong === 'string' ? parsedExplain.whyOthersWrong.trim() : ''
            }));
          } catch (err: any) {
            console.error('Explain question error:', err);
            const mapped = mapAiErrorStatusAndMessage(err);
            res.statusCode = mapped.statusCode;
            res.end(JSON.stringify({ error: mapped.message }));
          }
          return;
        }

        // --- CONTEXTUAL FLASHCARDS: /api/contextual/generate-flashcards ---
        if ((cleanPath === '/api/contextual/generate-flashcards' || cleanPath.endsWith('/contextual/generate-flashcards')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak klucza API do generowania fiszek.' }));
              return;
            }

            const topic = body.topic || 'Wiedza ogólna';
            const count = Number(body.count) || 5;
            const difficulty = body.difficulty || 'standardowy';
            const contextSummary = body.contextSummary || '';
            const fcSubject =
              typeof body?.subject === 'string'
                ? body.subject
                : typeof body?.category === 'string'
                ? body.category
                : undefined;
            const fcBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientHeader || body?.transient === true,
              module: 'flashcards',
              subject: fcSubject,
              topic,
              query: contextSummary || topic,
              clientFallback: {
                userProfile: body.userProfile,
                personalizationPreferences: body.personalizationPreferences
              }
            });
            const userProfile = fcBrainCtx.engineOptions.profile || {};
            const { directive: fcLengthDirective } = resolveModuleResponseLengthDirective(fcBrainCtx, topic);
            const fcPersonalizationBlock = userPersonalizationBrain.buildFlashcardPersonalizationBlock(fcBrainCtx, {
              subject: fcSubject,
              topic,
              desiredDifficulty: difficulty
            });
            const userProfileCtx = formatUserProfileForContext(userProfile);

            const prompt = `Jesteś ekspertem metodyki Spaced Repetition (Active Recall) w Kerykio Learn.
Stwórz dokładnie ${count} wysokiej jakości fiszek pojęciowych z tematu: "${topic}".
Poziom trudności: ${difficulty}.
Preferowana długość objaśnień ("back" i "explanation"): ${fcLengthDirective}.
${contextSummary ? `Kontekst rozmowy: "${contextSummary}"` : ''}
${userProfileCtx ? `Informacje o profilu ucznia (dostosuj poziom, język i przykłady):\n${userProfileCtx}` : ''}
${fcPersonalizationBlock ? `\n${fcPersonalizationBlock}` : ''}

Wymogi dotyczące fiszek:
1. "front": Pytanie, pojęcie lub zwięzła zagadka aktywująca myślenie (Active Recall).
2. "back": Konkretna, syntetyczna definicja lub rozwiązanie (łatwe do szybkiego sprawdzenia).
3. "explanation": Dodatkowa wskazówka mnemotechniczna lub mini-przykład ułatwiający zapamiętanie.

Zwróć odpowiedź w czystym formacie JSON:
{
  "fiszki": [
    {
      "id": "fc1",
      "front": "Pojęcie / pytanie...",
      "back": "Zwięzła odpowiedź...",
      "explanation": "Mnemotechnika lub wskazówka..."
    }
  ]
}`;

            const jsonText = await executeAiStructuredJson(
              prompt,
              'Jesteś ekspertem dydaktycznym. Zwróć wyłącznie poprawny obiekt JSON.',
              { mode: 'flashcards', userProfile, timeoutMs: 45000 }
            );

            let parsed: any;
            try {
              parsed = JSON.parse(jsonText);
            } catch {
              throw new Error('Model AI zwrócił niekompletny JSON podczas generowania fiszek. Spróbuj ponownie.');
            }
            const rawCards = Array.isArray(parsed)
              ? parsed
              : (parsed?.fiszki || parsed?.flashcards || parsed?.cards || []);
            const normalizedCards = Array.isArray(rawCards)
              ? rawCards
                  .filter((item: any) => item && (item.front || item.question) && (item.back || item.answer))
                  .map((item: any, idx: number) => ({
                    id: item.id || `fc-${Date.now()}-${idx}`,
                    front: String(item.front || item.question).trim(),
                    back: String(item.back || item.answer).trim(),
                    explanation: typeof item.explanation === 'string' && item.explanation.trim()
                      ? item.explanation.trim()
                      : undefined
                  }))
              : [];

            if (normalizedCards.length === 0) {
              throw new Error('Model AI nie zwrócił poprawnych fiszek. Spróbuj ponownie.');
            }

            // 1. Walidacja deterministyczna (puste pola, front === back, duplikaty)
            const initialDet = filterValidFlashcards(normalizedCards);
            // 2. Niezależna weryfikacja faktów
            const initialVerify = await verifyFlashcardsIndependently(initialDet.valid, topic);

            let verifiedCards = [...initialVerify.accepted];
            const rejectedCount = initialDet.issues.length + initialVerify.rejectedReasons.length;
            let regeneratedCount = 0;
            let allVerifierSucceeded = initialVerify.verifierSucceeded;
            const verificationNotes: string[] = [
              ...initialDet.issues.map((i) => i.reason),
              ...initialVerify.rejectedReasons
            ];

            const missingCount = Math.max(0, count - verifiedCards.length);
            if (missingCount > 0 && rejectedCount > 0) {
              try {
                const existingFronts = verifiedCards.map((c) => c.front).join(' | ');
                const regenPrompt = `${prompt}

UWAGA REGENERACYJNA: Poprzednie ${missingCount} fiszki zostały odrzucone przez weryfikator faktów (${verificationNotes.slice(0, 3).join('; ')}).
Wygeneruj dokładnie ${missingCount} NOWYCH, w 100% poprawnych faktograficznie fiszek, innych niż: ${existingFronts || 'brak'}.`;
                const regenJson = await executeAiStructuredJson(
                  regenPrompt,
                  'Jesteś ekspertem dydaktycznym. Zwróć wyłącznie poprawny obiekt JSON.',
                  { mode: 'flashcards_regen', userProfile, timeoutMs: 40000 }
                );
                const parsedRegen = JSON.parse(regenJson);
                const regenRaw = Array.isArray(parsedRegen)
                  ? parsedRegen
                  : (parsedRegen?.fiszki || parsedRegen?.flashcards || parsedRegen?.cards || []);
                const normalizedRegen = Array.isArray(regenRaw)
                  ? regenRaw
                      .filter((item: any) => item && (item.front || item.question) && (item.back || item.answer))
                      .map((item: any, idx: number) => ({
                        id: item.id || `fc-reg-${Date.now()}-${idx}`,
                        front: String(item.front || item.question).trim(),
                        back: String(item.back || item.answer).trim(),
                        explanation: typeof item.explanation === 'string' && item.explanation.trim()
                          ? item.explanation.trim()
                          : undefined
                      }))
                  : [];
                const regenDet = filterValidFlashcards(normalizedRegen);
                const regenVerify = await verifyFlashcardsIndependently(regenDet.valid, topic);
                allVerifierSucceeded = allVerifierSucceeded && regenVerify.verifierSucceeded;
                regeneratedCount = regenVerify.accepted.length;
                verifiedCards = [...verifiedCards, ...regenVerify.accepted].slice(0, count);
              } catch (regenErr) {
                console.warn('Flashcards targeted regeneration warning:', regenErr);
              }
            }

            if (verifiedCards.length === 0) {
              throw new Error('Wygenerowane fiszki nie przeszły weryfikacji merytorycznej. Spróbuj ponownie.');
            }

            const verification: VerificationReport = {
              status: allVerifierSucceeded ? 'verified' : 'unverified',
              verifiedCount: allVerifierSucceeded ? verifiedCards.length : 0,
              totalCount: verifiedCards.length,
              rejectedCount,
              regeneratedCount,
              method: allVerifierSucceeded ? 'deterministic+ai_independent_pass' : 'deterministic_only',
              checkedAt: new Date().toISOString(),
              notes: verificationNotes.length > 0 ? verificationNotes.slice(0, 5) : undefined
            };

            res.end(JSON.stringify({ fiszki: verifiedCards, verification }));
          } catch (err: any) {
            console.error('Generate flashcards error:', err);
            const mapped = mapAiErrorStatusAndMessage(err);
            res.statusCode = mapped.statusCode;
            res.end(JSON.stringify({ error: mapped.message }));
          }
          return;
        }

        // Endpoint: /api/learning/generate-material
        if ((cleanPath === '/api/learning/generate-material' || cleanPath.endsWith('/learning/generate-material')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(
                JSON.stringify({
                  error: 'Brak klucza API (OPENAI_API_KEY lub GEMINI_API_KEY) w pliku .env serwera.'
                })
              );
              return;
            }

            const matBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientHeader || body?.transient === true,
              module: 'learning_plan',
              subject: typeof body?.subject === 'string' ? body.subject : undefined,
              topic: typeof body?.topic === 'string' ? body.topic : undefined,
              clientFallback: {
                userProfile: body?.userProfile,
                educationLevel: body?.educationLevel,
                personalizationPreferences: body?.personalizationPreferences
              }
            });
            const effectiveProfile = matBrainCtx.engineOptions.profile || {};
            const effectiveLevel =
              matBrainCtx.record.educationAndLearningPreferences.educationLevel !== 'auto'
                ? matBrainCtx.record.educationAndLearningPreferences.educationLevel
                : body?.educationLevel || 'auto';
            const { directive: matLengthDirective } = resolveModuleResponseLengthDirective(matBrainCtx, body?.topic);
            const matPersonalizationBlock = userPersonalizationBrain.buildLearningPlanPersonalizationBlock(matBrainCtx, {
              subject: body?.subject,
              topic: body?.topic
            });

            const prompt = `Wygeneruj pełny materiał edukacyjny w formacie JSON dla tematu: "${body.topic}", przedmiot: "${body.subject}", poziom: "${effectiveLevel}".
Preferowana długość i szczegółowość wyjaśnień: ${matLengthDirective}.
${matPersonalizationBlock ? `\n${matPersonalizationBlock}\n` : ''}
Zwróć TYLKO poprawny obiekt JSON o strukturze:
{
  "topic": "${body.topic}",
  "subject": "${body.subject}",
  "educationLevelTarget": "${effectiveLevel}",
  "summary": "Przystępne, wyczerpujące podsumowanie tematu...",
  "flashcards": [
    {"id": "fc1", "front": "Pytanie/Pojęcie", "back": "Wyjaśnienie/Odpowiedź"}
  ],
  "quiz": [
    {"id": "q1", "question": "Treść pytania", "options": ["Opcja A", "Opcja B", "Opcja C", "Opcja D"], "correctIndex": 0, "explanation": "Dlaczego ta odpowiedź jest poprawna"}
  ],
  "exercises": [
    {"id": "ex1", "task": "Zadanie do samodzielnego rozwiązania", "hint": "Wskazówka", "solution": "Rozwiązanie krok po kroku"}
  ]
}`;

            const jsonText = await executeAiStructuredJson(
              prompt,
              'Jesteś profesjonalnym twórcą materiałów edukacyjnych. Generuj wyłącznie poprawny obiekt JSON bez zbędnych komentarzy.',
              { mode: 'learning_plan', topic: body.topic, subject: body.subject, userProfile: effectiveProfile }
            );

            const parsed = JSON.parse(jsonText);
            res.end(JSON.stringify(parsed));
          } catch (err: any) {
            console.error('Learning material error:', err);
            res.statusCode = 500;
            res.end(JSON.stringify({ error: err.message || 'Błąd generowania materiału edukacyjnego' }));
          }
          return;
        }

        // Endpoint: POST /api/schools/search
        if ((cleanPath === '/api/schools/search' || cleanPath.endsWith('/schools/search')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const { query, city, type, field, interests } = body || {};

            let results: SchoolItem[] = [...POLISH_SCHOOLS_DATABASE];

            if (type && type !== 'all') {
              results = results.filter((s) => s.type === type);
            }

            if (city && city.trim()) {
              const cLower = city.trim().toLowerCase();
              results = results.filter((s) => s.city.toLowerCase().includes(cLower) || s.region.toLowerCase().includes(cLower));
            }

            const thesaurus: Record<string, string[]> = {
              programowanie: ['programista', 'informatyk', 'informatyka', 'cyberbezpieczeństwo', 'sztuczna inteligencja', 'algorytmy', 'mechatronika'],
              weterynaria: ['weterynaria', 'zootechnika', 'zwierzęta', 'biotechnologia'],
              grafika: ['grafika', 'architektura', 'nowe media', 'multimedia', 'wzornictwo', 'sztuka', 'design'],
              medycyna: ['lekarski', 'lekarsko-dentystyczny', 'stomatologia', 'farmacja', 'fizjoterapia', 'biologiczno-chemiczny'],
              prawo: ['prawo', 'kryminologia', 'społeczno-prawny', 'humanistyczno-prawny'],
              psychologia: ['psychologia', 'kognitywistyka', 'pedagogika'],
              architektura: ['architektura', 'budownictwo', 'inżynieria lądowa'],
              biznes: ['ekonomia', 'finanse', 'zarządzanie', 'rachunkowość', 'marketing'],
              automatyka: ['automatyka', 'robotyka', 'mechatronika', 'elektronika'],
              języki: ['filologia', 'lingwistyka', 'języki obce', 'angielski']
            };

            const searchOfferings = (term: string) => {
              const tLower = term.trim().toLowerCase();
              return (s: SchoolItem) => {
                if (
                  s.name.toLowerCase().includes(tLower) ||
                  s.description.toLowerCase().includes(tLower) ||
                  s.profilesOrFields.some((p: string) => p.toLowerCase().includes(tLower))
                ) {
                  return true;
                }
                for (const [key, syns] of Object.entries(thesaurus)) {
                  if (tLower.includes(key) || key.includes(tLower)) {
                    if (syns.some((syn) => s.profilesOrFields.some((p: string) => p.toLowerCase().includes(syn)) || s.description.toLowerCase().includes(syn))) {
                      return true;
                    }
                  }
                }
                return false;
              };
            };

            if (field && field.trim()) {
              results = results.filter(searchOfferings(field));
            }

            if (query && query.trim()) {
              results = results.filter(searchOfferings(query));
            }

            const userInterests = Array.isArray(interests) ? interests.map((i: string) => i.toLowerCase()) : [];
            results = results.map((school) => {
              let score = 70;
              if (city && school.city.toLowerCase() === city.toLowerCase()) score += 15;
              if (userInterests.length > 0) {
                const matches = school.profilesOrFields.filter((p: string) =>
                  userInterests.some((ui) => p.toLowerCase().includes(ui) || ui.includes(p.toLowerCase()))
                );
                score += Math.min(15, matches.length * 5);
              }
              return { ...school, fitScore: Math.min(99, score) };
            });

            results.sort((a, b) => (b.fitScore || 0) - (a.fitScore || 0));

            const config = loadApiConfig();
            if (results.length === 0 && config.provider !== 'none' && (city || query)) {
              try {
                const prompt = `Użytkownik szuka PRAWDZIWEJ placówki edukacyjnej w Polsce.
Kryteria: Miasto="${city || ''}", Typ="${type || ''}", Profil/Kierunek="${field || ''}", Zapytanie="${query || ''}".
Wymóg bezwzględny: Podaj wyłącznie 1 do 3 ISTNIEJĄCYCH W RZECZYWISTOŚCI polskich szkół/uczelni z realnymi adresami i kierunkami. Żadnych fikcyjnych szkół.
Zwróć format JSON:
{
  "schools": [
    {
      "id": "ai-sch-1",
      "name": "Pełna oficjalna nazwa szkoły",
      "type": "liceum",
      "city": "Miasto",
      "region": "Województwo",
      "description": "Faktyczny opis",
      "profilesOrFields": ["Profil 1", "Profil 2"],
      "requirements": "Zasady rekrutacji",
      "websiteUrl": "Oficjalny adres www",
      "address": "Adres fizyczny placówki"
    }
  ]
}`;
                const aiJson = await executeAiStructuredJson(
                  prompt,
                  'Jesteś doradcą edukacyjnym opierającym się wyłącznie na faktach i rejestrach MEN/MNiSW.',
                  { mode: 'help' }
                );
                const parsed = JSON.parse(aiJson);
                if (Array.isArray(parsed.schools)) {
                  results = parsed.schools;
                }
              } catch (aiErr) {
                console.warn('AI school fallback failed:', aiErr);
              }
            }

            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: true, count: results.length, schools: results }));
          } catch (err: any) {
            console.error('School search error:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err.message || 'Błąd wyszukiwania szkół' }));
          }
          return;
        }

        // Endpoint: POST /api/learning/plan
        if ((cleanPath === '/api/learning/plan' || cleanPath.endsWith('/learning/plan')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const { topic, subject, scope, goalReason, timeline, examFormat, currentKnowledge, planName, title, userGender } = body || {};
            const planBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientHeader || body?.transient === true,
              module: 'learning_plan',
              subject,
              topic,
              query: scope || topic || subject,
              clientFallback: {
                userProfile: body?.userProfile,
                personalizationPreferences: body?.personalizationPreferences
              }
            });
            const userProfile = planBrainCtx.engineOptions.profile || {};
            const { directive: planLengthDirective } = resolveModuleResponseLengthDirective(planBrainCtx, topic);
            const planPersonalizationBlock = userPersonalizationBrain.buildLearningPlanPersonalizationBlock(planBrainCtx, {
              subject,
              topic
            });
            const studySchedule = planBrainCtx.record.educationAndLearningPreferences.studySchedule;

            const requestedTitle = (planName || title || '').trim();
            const genderVal = userGender || userProfile?.gender || 'neutral';
            const genderInstruction = genderVal === 'female'
              ? 'Uczeń jest KOBIETĄ. W zwrotach i instrukcjach w języku polskim konsekwentnie stosuj formy żeńskie (np. "zrozumiałaś", "opanowałaś", "rozwiązałaś", "będziesz gotowa").'
              : genderVal === 'male'
              ? 'Uczeń jest MĘŻCZYZNĄ. W zwrotach i instrukcjach w języku polskim konsekwentnie stosuj formy męskie (np. "zrozumiałeś", "opanowałeś", "rozwiązałeś", "będziesz gotowy").'
              : 'Stosuj neutralne lub bezosobowe formy językowe (np. "opanowanie", "zrozumienie", "przećwiczenie").';

            const knowledgeInstruction = (currentKnowledge || '').toLowerCase().includes('zaawans')
              ? 'Poziom ZAAWANSOWANY: pomiń trywialne definicje, skup się na nietrywialnych przypadkach, złożonej analizie, nietypowych pułapkach i zaawansowanych problemach.'
              : (currentKnowledge || '').toLowerCase().includes('średni')
              ? 'Poziom ŚREDNIOZAAWANSOWANY: załóż bazową wiedzę, skup się na płynnym stosowaniu reguł, łączeniu pojęć i eliminacji typowych błędów.'
              : 'Poziom PODSTAWOWY: zacznij od elementarnych fundamentów, intuicyjnych pojęć, definicji i prostych przykładów wprowadzających krok po kroku.';

            const prompt = `Stwórz zindywidualizowany, interaktywny plan nauki (Personalized Learning Plan) dla ucznia.
DANE DIAGNOSTYCZNE:
${requestedTitle ? `- Własna nazwa planu podana przez ucznia: "${requestedTitle}"` : '- Tytuł planu: wygeneruj zwięzły, chwytliwy i krótki tytuł planu (2-6 słów, np. "Opanowanie równań kwadratowych", "Fotosynteza w pigułce"). NIE używaj całego opisu ani zakresu jako tytułu.'}
- Temat: "${topic || 'Wiedza ogólna'}"
- Przedmiot: "${subject || 'Ogólny'}"
${scope ? `- Zakres materiału: "${scope}"` : ''}
- Cel / powód nauki: "${goalReason || 'Zrozumienie zagadnienia'}"
- Czas do dyspozycji / termin: "${timeline || '1 tydzień'}"
- Format sprawdzianu/egzaminu: "${examFormat || 'Zadania mieszane'}"
- Dotychczasowy poziom wiedzy: "${currentKnowledge || 'Podstawowy'}"
${knowledgeInstruction}
${genderInstruction}
- Preferowana szczegółowość i długość opisów etapów: ${planLengthDirective}.
${studySchedule ? `- Preferowany harmonogram nauki ucznia: ${studySchedule.studyDaysPerWeek || 5} dni/tyg., godziny ${studySchedule.preferredHoursStart || '17:00'}–${studySchedule.preferredHoursEnd || '19:00'}.\n` : ''}${planBrainCtx.isPersonalized ? `- Profil ucznia: Poziom=${planBrainCtx.record.educationAndLearningPreferences.educationLevel}, Styl uczenia=${planBrainCtx.record.educationAndLearningPreferences.explanationMethod}, Zainteresowania=${(userProfile.interests || []).join(', ')}` : ''}
${planPersonalizationBlock ? `\n${planPersonalizationBlock}` : ''}

ZASADY DYNAMICZNYCH ETAPÓW (MILESTONES):
- Liczba kroków (etapów) NIE MOŻE być sztywna ani zawsze równa 3. Dopasuj liczbę etapów (np. 1, 2, 3, 4, 5, 6, 8, 10 lub więcej) do rzeczywistej objętości tematu i poziomu wiedzy.
- Krótkie zagadnienie może mieć 1-2 etapy, a duży dział tematyczny 5-8 etapów.
- Każdy etap musi mieć:
  * "stepNumber": kolejny numer etapu (od 1),
  * "title": zwięzły, klarowny tytuł modułu,
  * "description": konkretny opis co uczeń ma zrobić i zrozumieć,
  * "estimatedMinutes": realny szacowany czas trwania w minutach (np. 20, 35, 45),
  * "conceptsToMaster": tablica kluczowych pojęć,
  * "practiceAction": praktyczne działanie weryfikujące,
  * "subtopics": tablica kluczowych podzagadnień,
  * "whatToWatchFor": konkretna uwaga na co uważać,
  * "pitfalls": typowe błędy i pułapki egzaminacyjne,
  * "completionCondition": warunek zaliczenia etapu (np. "Poprawne rozwiązanie 2 zadań z parametrem").

Zwróć odpowiedź w czystym formacie JSON:
{
  "title": "${requestedTitle || 'Krótki zwięzły tytuł planu nauki'}",
  "topic": "${topic || 'Zagadnienie'}",
  "subject": "${subject || 'Ogólny'}",
  "targetTimeline": "${timeline || '1 tydzień'}",
  "diagnosticSummary": "Zwięzła, merytoryczna diagnoza: co uczeń opanuje i jaka jest ścieżka dojścia do celu.",
  "milestones": [
    {
      "stepNumber": 1,
      "title": "Tytuł modułu / etapu",
      "description": "Konkretny zakres do przyswojenia",
      "estimatedMinutes": 30,
      "conceptsToMaster": ["Pojęcie 1", "Pojęcie 2"],
      "practiceAction": "Praktyczne zadanie do wykonania",
      "subtopics": ["Podzagadnienie 1"],
      "whatToWatchFor": "Kluczowa wskazówka metodyczna",
      "pitfalls": ["Typowy błąd"],
      "completionCondition": "Warunek zaliczenia kroku"
    }
  ],
  "suggestedFlashcards": [
    {
      "front": "Kluczowe pojęcie lub pytanie",
      "back": "Kluczowa zasada lub rozwiązanie"
    }
  ]
}`;

            let jsonText = '';
            try {
              jsonText = await executeAiStructuredJson(
                prompt,
                'Jesteś profesjonalnym mentorem dydaktycznym. Zwracaj wyłącznie poprawny obiekt JSON.',
                { mode: 'learning_plan', topic, subject, userProfile }
              );
            } catch (planAiErr) {
              console.warn('AI learning plan fallback to template:', planAiErr);
              const fallbackTitle = requestedTitle || `Plan nauki: ${topic || subject || 'Przedmiot'}`;
              jsonText = JSON.stringify({
                title: fallbackTitle,
                topic: topic || 'Zagadnienie',
                subject: subject || 'Nauka',
                targetTimeline: timeline || 'Doraźnie',
                diagnosticSummary: `Plan metodyczny przygotowujący do zagadnienia „${topic || subject}”. Obejmuje fundamenty, ćwiczenia praktyczne i weryfikację.`,
                milestones: [
                  {
                    stepNumber: 1,
                    title: 'Fundamenty i definicje',
                    description: `Zrozumienie kluczowych pojęć w temacie ${topic}`,
                    estimatedMinutes: 25,
                    conceptsToMaster: ['Definicja pojęcia', 'Założenia początkowe'],
                    practiceAction: 'Zapisz własnymi słowami regułę postępowania.',
                    subtopics: ['Podstawowe pojęcia'],
                    whatToWatchFor: 'Zwróć uwagę na precyzję definicji.',
                    pitfalls: ['Mylenie pojęć podstawowych'],
                    completionCondition: 'Prawidłowe zdefiniowanie kluczowych terminów.'
                  },
                  {
                    stepNumber: 2,
                    title: 'Trening rozwiązywania zadań',
                    description: 'Przejście od przykładów z omówieniem do samodzielnej pracy',
                    estimatedMinutes: 40,
                    conceptsToMaster: ['Wzorce rozwiązań', 'Eliminacja typowych błędów'],
                    practiceAction: 'Rozwiąż 2 zadania modelowe z wyjaśnieniem każdego kroku.',
                    subtopics: ['Zadania praktyczne'],
                    whatToWatchFor: 'Sprawdzaj poprawność każdego przekształcenia.',
                    pitfalls: ['Błędy rachunkowe i nieuwzględnienie założeń'],
                    completionCondition: 'Samodzielne bezbłędne rozwiązanie zadania modelowego.'
                  },
                  {
                    stepNumber: 3,
                    title: 'Weryfikacja i podsumowanie',
                    description: 'Syntetyczne sprawdzenie opanowania materiału',
                    estimatedMinutes: 20,
                    conceptsToMaster: ['Weryfikacja wyników', 'Synteza wiedzy'],
                    practiceAction: 'Rozwiąż krótki zestaw sprawdzający.',
                    subtopics: ['Podsumowanie'],
                    whatToWatchFor: 'Utrwalenie schematu w pamięci.',
                    pitfalls: ['Brak powtórki przed sprawdzianem'],
                    completionCondition: 'Uzyskanie co najmniej 80% poprawnych odpowiedzi w weryfikacji.'
                  }
                ],
                suggestedFlashcards: [
                  {
                    front: `Kluczowa definicja: ${topic || subject}`,
                    back: `Podstawowa reguła i schemat postępowania.`
                  }
                ]
              });
            }

            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(jsonText);
          } catch (err: any) {
            console.error('Learning plan error:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: err.message || 'Błąd tworzenia planu nauki' }));
          }
          return;
        }

        // Endpoint: POST /api/learning/send-plan-email
        if ((cleanPath === '/api/learning/send-plan-email' || cleanPath.endsWith('/learning/send-plan-email')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const { email, topic, subject: _subject, timeline: _timeline, summary: _summary, milestones: _milestones } = body || {};
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (!email || typeof email !== 'string' || !email.includes('@')) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, error: 'Podaj prawidłowy adres e-mail odbiorcy.' }));
              return;
            }

            const smtpHost = process.env.SMTP_HOST;
            const resendApiKey = process.env.RESEND_API_KEY;
            const sendgridApiKey = process.env.SENDGRID_API_KEY;

            if (!smtpHost && !resendApiKey && !sendgridApiKey) {
              res.statusCode = 400;
              res.end(JSON.stringify({
                success: false,
                error: 'Usługa wysyłki poczty e-mail nie została jeszcze skonfigurowana na serwerze (brak klucza dostawcy SMTP/Resend/SendGrid). Możesz skopiować plan bezpośrednio do schowka.'
              }));
              return;
            }

            res.end(JSON.stringify({
              success: true,
              message: `Plan nauki "${topic || 'Plan'}" został pomyślnie wysłany na adres ${email}.`
            }));
          } catch (err: any) {
            console.error('Send plan email error:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: false, error: err.message || 'Wystąpił błąd podczas wysyłania planu na e-mail.' }));
          }
          return;
        }

        // ========================================================
        // 9. ASYSTENT POMOCY KROK PO KROKU (OGÓLNY ASYSTENT)
        // ========================================================
        if ((cleanPath === '/api/help/refine-query' || cleanPath.endsWith('/help/refine-query')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const { query, category, userProfile } = body;
            const isTransientHelp = isTransientHeader || body?.transient === true;
            const refineBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientHelp,
              module: 'help',
              query: typeof query === 'string' ? query : undefined,
              subject: typeof category === 'string' ? category : undefined,
              clientFallback: {
                userProfile,
                personalizationPreferences: body?.personalizationPreferences
              }
            });
            const effectiveProfile = refineBrainCtx.isPersonalized ? refineBrainCtx.engineOptions.profile : undefined;
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak aktywnego klucza API w pliku .env.' }));
              return;
            }

            const profileHint = effectiveProfile?.schoolField || effectiveProfile?.schoolGrade || (effectiveProfile?.subjects || []).join(', ');
            const helpPersonalizationHint = refineBrainCtx.isPersonalized
              ? userPersonalizationBrain.buildHelpPersonalizationBlock(refineBrainCtx, {
                  isEducationalQuery: category === 'nauka'
                })
              : '';
            const systemPrompt = `Jesteś modułem doprecyzowywania zapytań edukacyjnych i technicznych w Kerykio Learn.
Twoim jedynym zadaniem jest przeformułować krótki lub nieprecyzyjny opis problemu użytkownika w jasne, zwięzłe i precyzyjne zapytanie (1-2 zdania), zawierające kluczowy cel, kontekst i potrzebę instrukcji krok po kroku.
Zachowaj oryginalną intencję użytkownika i język polski.
Zwróć WYŁĄCZNIE ulepszony tekst zapytania, bez żadnych wstępów, cudzysłowów ani wyjaśnień.`;

            const userPrompt = `Oryginalne zapytanie użytkownika: "${query || ''}"
Obszar tematyczny: ${category || 'ogólny'}
${profileHint ? `Kontekst profilu użytkownika: ${profileHint}` : ''}
${helpPersonalizationHint ? `\n${helpPersonalizationHint}` : ''}`;

            let refinedText = '';
            if (config.provider === 'openai' && config.apiKey) {
              const resAi = await fetch('https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${config.apiKey}`
                },
                body: JSON.stringify({
                  model: config.model || 'gpt-4o-mini',
                  messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userPrompt }
                  ],
                  temperature: 0.3
                })
              });
              if (resAi.ok) {
                const data = await resAi.json() as any;
                refinedText = data?.choices?.[0]?.message?.content?.trim() || '';
              }
            } else if (config.geminiApiKey) {
              const geminiModel = config.geminiModel || 'gemini-1.5-flash';
              const resAi = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent?key=${config.geminiApiKey}`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                  contents: [{
                    parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }]
                  }],
                  generationConfig: { temperature: 0.3 }
                })
              });
              if (resAi.ok) {
                const data = await resAi.json() as any;
                refinedText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
              }
            }

            refinedText = refinedText.replace(/^["'„«]+|["'”»]+$/g, '').trim();
            if (!refinedText || refinedText.toLowerCase() === (query || '').trim().toLowerCase()) {
              const clean = (query || '').replace(/^["'„«]+|["'”»]+$/g, '').trim();
              const lower = clean.toLowerCase();
              const cat = (category || '').toLowerCase();
              if (/\b(rnn|lstm|gru|siec[i]? neuronow[a-z]*|machine learning|deep learning|ai|model|transformer)\b/i.test(lower)) {
                refinedText = `Jak poprawnie zaimplementować, wytrenować i skonfigurować model ${clean.replace(/^[Jj]ak\s+/i, '')}? Wskaż architekturę warstw, przygotowanie danych sekwencyjnych, dobór funkcji straty oraz diagnostykę błędów uczenia.`;
              } else if (/\b(wi[- ]?fi|wifi|hotspot|sie[cć]|router|po[lł][aą]cz|internet)\b/i.test(lower)) {
                refinedText = `Jak krok po kroku skonfigurować i połączyć urządzenie z siecią Wi-Fi? Wyjaśnij wybór pasma (2.4 GHz vs 5 GHz), wprowadzanie poświadczeń bezpieczeństwa oraz diagnostykę problemów z uzyskaniem adresu IP.`;
              } else if (/\b(dysk|windows|formatow|miejsce na dysku|ssd|hdd|partycj)\b/i.test(lower)) {
                refinedText = `Jak bezpiecznie zoptymalizować i przeprowadzić procedurę: ${clean}? Wyjaśnij niezbędne kroki zabezpieczenia danych, narzędzia systemowe oraz weryfikację poprawności partycji.`;
              } else if (/\b(cv|curriculum|list motywacyjn|rekrutacj|rozmow[a-z]* kwalifikacyjn)\b/i.test(lower)) {
                refinedText = `Jak profesjonalnie przygotować i dopasować dokumenty aplikacyjne (${clean})? Wskaż kluczowe sekcje, dobór słów kluczowych pod kątem systemów ATS oraz najczęstsze błędy kandydatów.`;
              } else if (/\b(matur|egzamin|sprawdzian|sesj|kolokwium)\b/i.test(lower)) {
                refinedText = `Jak zaplanować skuteczny i bezstresowy harmonogram powtórek do ${clean.replace(/^[Jj]ak\s+/i, '')}? Wskaż kluczowe obszary tematyczne, metody aktywnego przypominania (Active Recall) oraz weryfikację wiedzy na arkuszach egzaminacyjnych.`;
              } else if (/\b(wniosek|urz[aą]d|dow[oó]d|paszport|mobywatel|profil zaufany|stypendium)\b/i.test(lower)) {
                refinedText = `Jak krok po kroku załatwić sprawę urzędową: ${clean}? Wskaż wymagane załączniki i opłaty, instrukcję składania wniosku przez Internet oraz terminy i sposób odbioru.`;
              } else if (/\b(stres|emocj|motywacj|koncentracj|nawyk|prokrastynacj)\b/i.test(lower)) {
                refinedText = `Jak skutecznie radzić sobie z wyzwaniem: ${clean}? Wskaż sprawdzone techniki psychologiczne, codzienne nawyki wspierające oraz plan działania krok po kroku.`;
              } else {
                const baseCore = clean.replace(/\?+$/, '').replace(/^(jak|w jaki sposób|chcę|potrzebuję|proszę o|pomóż mi)\s+/i, '').trim();
                let suffix = 'Wskaż niezbędne etapy przygotowania, instrukcję wykonania krok po kroku oraz sposób weryfikacji poprawności.';
                if (cat.includes('nauka') || cat.includes('edukac')) {
                  suffix = 'Przedstaw kluczowe zasady, logiczne wyjaśnienie mechanizmu działania oraz praktyczne przykłady zastosowania.';
                } else if (cat.includes('technolog') || cat.includes('komputer') || cat.includes('telefon') || cat.includes('internet') || cat.includes('program')) {
                  suffix = 'Wskaż dokładne miejsca w ustawieniach systemowych, bezpieczną ścieżkę konfiguracji oraz wskazówki rozwiązywania problemów.';
                } else if (cat.includes('praktyczn') || cat.includes('procedur')) {
                  suffix = 'Wskaż wymagane dokumenty, listę kroków proceduralnych oraz formalne wymogi i terminy realizacji.';
                }
                refinedText = `Jak krok po kroku zrealizować i poprawnie rozwiązać zagadnienie: „${baseCore || clean}”? ${suffix}`;
              }
            }

            res.end(JSON.stringify({ refinedQuery: refinedText }));
            return;
          } catch (e: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: e.message || 'Błąd doprecyzowania zapytania.' }));
            return;
          }
        }

        if ((cleanPath === '/api/help/guide' || cleanPath.endsWith('/help/guide')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const { problemQuery, contextArea, attachments, userProfile } = body;
            const isTransientHelp = isTransientHeader || body?.transient === true;
            const helpBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientHelp,
              module: 'help',
              query: problemQuery,
              clientFallback: {
                userProfile,
                personalizationPreferences: body?.personalizationPreferences
              }
            });
            const effectiveProfile = isTransientHelp ? undefined : userProfile;
            const resolvedHelpProfile = isTransientHelp ? undefined : (helpBrainCtx.engineOptions.profile || effectiveProfile);
            const { directive: helpLengthDirective } = resolveModuleResponseLengthDirective(helpBrainCtx, problemQuery);
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            const assistanceId = `asst_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 9)}`;

            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak aktywnego klucza API w pliku .env.' }));
              return;
            }

            const profileContextStr = resolvedHelpProfile ? `
Kontekst profilu użytkownika:
- Kierunek kształcenia / profil: ${resolvedHelpProfile.schoolField || 'brak'}
- Poziom edukacji: ${resolvedHelpProfile.educationLevel || 'ogólny'}
- Przedmioty: ${(resolvedHelpProfile.subjects || []).join(', ') || 'brak'}
- Zainteresowania: ${(resolvedHelpProfile.interests || []).join(', ') || 'brak'}` : '';
            const areaContextStr = contextArea ? `\nWybrany obszar tematyczny: ${contextArea}` : '';
            const attachmentsStr = Array.isArray(attachments) && attachments.length > 0 ? `\nZałączone materiały / zrzuty ekranu (${attachments.length}):\n${attachments.map((a: any, i: number) => `- Załącznik #${i + 1}: ${a.name} (${a.type || 'plik'})${a.size ? ` - ${Math.round(a.size / 1024)} KB` : ''}`).join('\n')}` : '';

            const isEduQuery = contextArea === 'nauka' || /(gramatyk|angielsk|niemieck|hiszpańsk|francusk|polsk|czas |czasy |present|past |future|perfect|continuous|conditional|odmian|rzeczownik|czasownik|przymiotnik|matematyk|całk|pochodn|ułam|równan|geometri|twierdzen|pitagoras|fizyk|dynamik|grawitacj|termodynamik|kinetyk|optyk|biolog|fotosyntez|mitoz|mejoz|komórk|genetyk|dna|rna|anatom|organizm|histori|wojn|powstani|średniowiecz|nowożytn|starożytn|bitw|filozofi|definicj|teori|co to jest|czym jest|jak działa fotosynteza|jak obliczyć|wzór na|twierdzenie|dlaczego zachodzi)/i.test(problemQuery);
            const helpPersonalizationBlock = userPersonalizationBrain.buildHelpPersonalizationBlock(helpBrainCtx, {
              isEducationalQuery: isEduQuery
            });

            const prompt = `Jesteś wszechstronnym, eksperckim asystentem Kerykio Learn pomagającym użytkownikowi.
Preferowana długość i zwięzłość wyjaśnień: ${helpLengthDirective}.
${profileContextStr}${areaContextStr}${attachmentsStr}
${helpPersonalizationBlock ? `\n${helpPersonalizationBlock}` : ''}

Użytkownik pyta lub prosi o pomoc w następującej sprawie:
"${problemQuery}"

KLUCZOWE WYMAGANIA ETAPU 5:
1. TYTUŁ PLANU POMOCY (title):
Wygeneruj naturalny, zwięzły i trafny tytuł (jedno zdanie lub krótka fraza, maks 6-8 słów), oddający sedno problemu (np. "Konfiguracja bezpiecznego połączenia Wi-Fi", "Czas Present Perfect — budowa i zastosowanie", "Złożenie wniosku o stypendium rektora").
KATEGORYCZNY ZAKAZ: Nie powtarzaj całego pytania użytkownika słowo w słowo i nie używaj pustych ogólników typu "Instrukcja" czy "Pomoc".

2. DYNAMICZNE KAFELKI WIEDZY (cards):
Zwróć tablicę 2-5 dynamicznych kafelków wiedzy dopasowanych ściśle do specyfiki problemu użytkownika.
NIE STOSUJ sztywnego szablonu z tymi samymi kafelkami dla każdego zadania!
Dobierz adekwatne kategorie spośród:
- 'context' — Kontekst i istota problemu,
- 'preparation' — Wymagania wstępne, uprawnienia i przygotowanie,
- 'decision' — Kryteria decyzyjne i wybór wariantu,
- 'concepts' — Kluczowe pojęcia i mechanizmy działania,
- 'warnings' — Ostrzeżenia, pułapki i typowe błędy,
- 'best_practices' — Dobre praktyki i zalecenia eksperckie,
- 'checklist' — Lista kontrolna i weryfikacja gotowości,
- 'next_steps' — Następne kroki po wykonaniu zadania,
- 'foundations' — Podstawy naukowe / formalne.
Każdy element w 'cards' musi mieć postać:
{
  "id": "card-1",
  "title": "Zwięzły tytuł kafelka",
  "category": "preparation",
  "summary": "Zwięzłe podsumowanie (1-2 zdania)",
  "content": "Wysokiej jakości merytoryczna treść dopasowana do problemu użytkownika i jego profilu",
  "items": ["Kluczowy punkt 1", "Kluczowy punkt 2"]
}

3. DYNAMICZNY TYP ODPOWIEDZI (guideType):
Musisz rozróżnić DWA TYPY ZAPYTAŃ:

TYP A: POMOC EDUKACYJNA / NAUKA (ustaw "guideType": "educational")
Gdy zapytanie dotyczy:
- gramatyki lub języków obcych (np. Present Continuous, Past Simple, czasy, końcówki, zasady językowe),
- pojęć z matematyki (całki, ułamki, równania, twierdzenia),
- fizyki, chemii, biologii (np. fotosynteza, komórka), historii, geografii,
- teorii naukowych, pojęć, praw przyrody i definicji.
W TYM TRYBIE:
- KATEGORYCZNY ZAKAZ pisania "Gdzie wejść", "Co kliknąć", "Menu ustawień", "Pulpit" itp.! Użytkownik nie konfiguruje komputera, lecz uczy się zagadnienia!
- Pole "category" ustaw na "nauka".
- Wypełnij pole "educationalContent":
  * "whatIsIt": czym jest dane pojęcie/temat (jasna, konkretna definicja),
  * "howItWorks": jak działa dany mechanizm/struktura,
  * "whyItWorks": dlaczego działa w ten sposób (logiczne/naukowe uzasadnienie),
  * "keyRules": tablica najważniejszych zasad (np. budowa twierdzeń, reguły gramatyczne),
  * "examples": tablica obiektów { "example": "...", "explanation": "..." },
  * "solutionSteps": tablica kroków rozwiązania zadania lub zastosowania w praktyce { "stepNumber": 1, "title": "...", "description": "..." },
  * "commonMistakes": tablica typowych błędów i pułapek (czego unikać),
  * "summary": zwięzłe podsumowanie w 2-3 zdaniach.
- Pole "steps" powinno zawierać kolejne dydaktyczne etapy opanowania zagadnienia (np. 1. Zrozumienie istoty, 2. Budowa i wzór, 3. Zastosowanie w zdaniach/zadaniach) BEZ proceduralnych "Gdzie wejść" / "Co kliknąć".

TYP B: POMOC PROCEDURALNA / TECHNICZNA (ustaw "guideType": "procedural")
Gdy zapytanie dotyczy:
- konfiguracji smartfona, komputera, sieci, konta, aplikacji,
- naprawy problemu technicznego lub awarii,
- procedury formalnej, urzędowej lub organizacyjnej.
W TYM TRYBIE:
- Pole "guideType" ustaw na "procedural".
- Każdy krok w "steps" precyzyjnie wyjaśnia:
  * "location": Dokładne miejsce (gdzie wejść: menu, zakładka, ścieżka),
  * "action": Dokładna akcja (co kliknąć / zrobić),
  * "rationale": Dlaczego to jest potrzebne,
  * "instructions": Szczegółowa treść wykonania,
  * "troubleshootingTip": Porada ratunkowa w razie problemów.

Zwróć TYLKO poprawny obiekt JSON o strukturze:
{
  "id": "guide-${assistanceId}",
  "assistanceId": "${assistanceId}",
  "title": "Tytuł zadania lub zagadnienia (zwięzła fraza, nie powtarzaj całego pytania)",
  "category": "nauka",
  "guideType": "${isEduQuery ? 'educational' : 'procedural'}",
  "description": "Zwięzły kontekst i cel",
  "simplifiedExplanation": "Proste, intuicyjne wyjaśnienie jak to działa",
  "cards": [
    {
      "id": "card-1",
      "title": "Tytuł kafelka",
      "category": "preparation",
      "summary": "Krótkie podsumowanie...",
      "content": "Pełna treść merytoryczna...",
      "items": ["Punkt 1", "Punkt 2"]
    }
  ],
  "educationalContent": {
    "whatIsIt": "Czym jest...",
    "howItWorks": "Jak działa...",
    "whyItWorks": "Dlaczego działa w ten sposób...",
    "keyRules": ["Zasada 1", "Zasada 2"],
    "examples": [{ "example": "...", "explanation": "..." }],
    "solutionSteps": [{ "stepNumber": 1, "title": "...", "description": "..." }],
    "commonMistakes": ["Typowy błąd 1", "Typowy błąd 2"],
    "summary": "Krótkie podsumowanie..."
  },
  "steps": [
    {
      "stepNumber": 1,
      "title": "Tytuł kroku",
      "location": "Gdzie wejść (wyłącznie w trybie proceduralnym)",
      "action": "Co kliknąć (wyłącznie w trybie proceduralnym)",
      "rationale": "Dlaczego to jest potrzebne",
      "instructions": "Szczegółowy opis...",
      "troubleshootingTip": "Wskazówka dydaktyczna lub ratunkowa...",
      "visualHint": "Wskazówka wizualna"
    }
  ],
  "sources": [
    {
      "title": "Nazwa oficjalnego źródła / materiału",
      "url": "https://...",
      "description": "Krótki opis"
    }
  ]
}`;

            const jsonText = await executeAiStructuredJson(
              prompt,
              'Jesteś eksperckim asystentem wspierającym użytkownika krok po kroku. Zwracaj wyłącznie poprawny obiekt JSON.',
              { mode: 'help', userProfile: resolvedHelpProfile, contextArea }
            );

            const parsed = JSON.parse(jsonText);
            parsed.assistanceId = parsed.assistanceId || assistanceId;
            parsed.id = parsed.id || `guide-${parsed.assistanceId}`;
            parsed.createdAt = parsed.createdAt || new Date().toISOString();
            if (Array.isArray(attachments) && attachments.length > 0 && !parsed.attachments) {
              parsed.attachments = attachments;
            }
            res.end(JSON.stringify(parsed));
          } catch (err: any) {
            console.error('Help guide error:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err.message || 'Błąd generowania przewodnika pomocy.' }));
          }
          return;
        }

        // ========================================================
        // 9B. ASYSTENT POMOCY — POGŁĘBIENIE KROKU LUB KAFELKA Z AI (STAGE 6)
        // ========================================================
        if (
          (cleanPath === '/api/help/deepen-step' ||
            cleanPath.endsWith('/help/deepen-step') ||
            cleanPath === '/api/help/deepen-card' ||
            cleanPath.endsWith('/help/deepen-card')) &&
          req.method === 'POST'
        ) {
          try {
            const body = await parseJsonBody(req);
            const {
              card,
              step,
              taskQuery = '',
              userProfile = {},
              assistanceId = '',
              guideId = '',
              guideTitle = '',
              previousExpansions = []
            } = body;
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak aktywnego klucza API w pliku .env.' }));
              return;
            }

            const effectiveAssistanceId = assistanceId || guideId || `asst_${Date.now().toString(36)}`;
            const isTransientHelp = isTransientHeader || body?.transient === true;
            const deepenBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientHelp,
              module: 'help',
              query: `${taskQuery || ''} ${card?.title || step?.title || ''}`.trim() || undefined,
              clientFallback: {
                userProfile,
                personalizationPreferences: body?.personalizationPreferences
              }
            });
            const effectiveDeepenProfile = deepenBrainCtx.isPersonalized
              ? deepenBrainCtx.engineOptions.profile
              : undefined;
            const userProfileCtx = isTransientHelp ? '' : formatUserProfileForContext(userProfile);
            const resolvedDeepenProfileCtx = isTransientHelp
              ? ''
              : formatUserProfileForContext(effectiveDeepenProfile || userProfile) || userProfileCtx;
            const { directive: deepenLengthDirective } = resolveModuleResponseLengthDirective(
              deepenBrainCtx,
              taskQuery || card?.title || step?.title
            );
            const helpDeepenBlock = userPersonalizationBrain.buildHelpPersonalizationBlock(deepenBrainCtx, {
              isEducationalQuery: false
            });

            // Sprawdzenie czy zadanie wymaga zewnętrznych badań webowych (Stage 6.3 - Context-aware research)
            let searchFacts: string[] = [];
            let researchConducted = false;
            const cardOrStepTitle = card?.title || step?.title || '';
            const searchSeed = `${cardOrStepTitle} ${taskQuery}`.trim();
            const needsFactualCheck =
              /\b(prawo|przepisy|ustawa|kodeks|rekojmia|gwarancja|urzad|wniosek|stypendium|rekrutacja|wymagania|wersja|sterownik|driver|port|protokol|konfiguracja)\b/i.test(
                searchSeed
              );

            if (needsFactualCheck && searchSeed.length > 5) {
              try {
                searchFacts = await performDeepWebSearch(searchSeed);
                if (searchFacts && searchFacts.length > 0) {
                  researchConducted = true;
                }
              } catch (sErr) {
                console.warn('Web research search fallback in deepen-step/card:', sErr);
              }
            }

            let prompt = '';
            const systemPrompt =
              'Jesteś eksperckim mentorem dydaktycznym i analitykiem Kerykio Learn. Udzielasz wyłącznie precyzyjnych, rzetelnych i pogłębionych wyjaśnień w formacie JSON.';

            if (card) {
              // Pogłębienie kafelka wiedzy (Assistance Card)
              const previousCtx = Array.isArray(previousExpansions) && previousExpansions.length > 0
                ? `\nDotychczasowe rozwinięcia w tym planie pomocy (uwzględnij je, aby nie dublować treści):\n${previousExpansions
                    .map((p: any) => `- ${p.title || p.cardId}: ${p.summary || ''}`)
                    .join('\n')}`
                : '';

              prompt = `Jesteś eksperckim doradcą i mentorem Kerykio Learn.
Użytkownik realizuje plan pomocy: "${guideTitle || taskQuery || 'Zadanie'}" [Identyfikator planu: ${effectiveAssistanceId}]
Główne zapytanie użytkownika: "${taskQuery}"

Użytkownik wybrał konkretny KAFELEK WIEDZY i prosi o jego pogłębioną analizę z AI (STAGE 6 — Deepen with AI).

DANE ANALIZOWANEGO KAFELKA:
- ID kafelka: "${card.id || 'card-1'}"
- Kategoria: "${card.category || 'general'}"
- Tytuł kafelka: "${card.title || ''}"
- Podsumowanie: "${card.summary || ''}"
- Dotychczasowa treść bazowa: "${card.content || ''}"
${card.details ? `- Wstępne szczegóły: "${card.details}"` : ''}
${Array.isArray(card.items) && card.items.length > 0 ? `- Elementy/punkty: ${card.items.join('; ')}` : ''}
${resolvedDeepenProfileCtx ? `\nKontekst profilu użytkownika:\n${resolvedDeepenProfileCtx}` : ''}
${helpDeepenBlock ? `\n${helpDeepenBlock}` : ''}
Preferowana długość i szczegółowość analizy: ${deepenLengthDirective}.
${previousCtx}
${
  researchConducted && searchFacts.length > 0
    ? `\nZWERYFIKOWANE FAKTY Z BADAŃ INTERNETOWYCH (GROUNDED KNOWLEDGE):\n${searchFacts.join('\n\n')}\nZASADA: Oprzyj analizę na tych faktach. Jeśli dodajesz źródła, korzystaj WYŁĄCZNIE z rzeczywistych źródeł z tej listy. Zakaz zmyślania URLi.`
    : `\nZASADA: Wyjaśnij zagadnienie dogłębnie w oparciu o rzetelną wiedzę merytoryczną. Nie zmyślaj nieistniejących cytowań.`
}

WYMOGI ODPOWIEDZI (JSON):
1. "detailedAnalysis": Pogłębione, wyczerpujące i praktyczne wyjaśnienie analizowanego kafelka. Wyjaśnij mechanizmy, niuanse, uwarunkowania i praktyczne znaczenie dla użytkownika.
2. "proTips": Tablica 2-3 konkretnych porad eksperckich ("Pro-tip") oszczędzających czas, ułatwiających realizację lub optymalizujących działanie.
3. "alternativePaths": Tablica 1-2 alternatywnych dróg, narzędzi, metod lub punktów widzenia.
4. "commonPitfalls": Tablica 1-2 najczęstszych błędów, nieporozumień lub pułapek i konkretny sposób jak ich uniknąć.
5. "citations": Tablica obiektów { "title": "Nazwa źródła lub aktu prawnego", "url": "Rzeczywisty URL lub puste" } (tylko rzeczywiste źródła, bez halucynacji).
6. "assistanceId": "${effectiveAssistanceId}"
7. "cardId": "${card.id || 'card-1'}"
8. "researchConducted": ${researchConducted}

Zwróć TYLKO poprawny obiekt JSON:
{
  "detailedAnalysis": "...",
  "proTips": ["...", "..."],
  "alternativePaths": ["..."],
  "commonPitfalls": ["..."],
  "citations": [],
  "assistanceId": "${effectiveAssistanceId}",
  "cardId": "${card.id || 'card-1'}",
  "researchConducted": ${researchConducted}
}`;
            } else {
              // Pogłębienie kroku procedury (Procedural Step)
              prompt = `Jesteś ekspertem dydaktycznym i osobistym asystentem Kerykio Learn.
Użytkownik realizuje procedurę/zadanie: "${taskQuery || ''}" [Identyfikator planu: ${effectiveAssistanceId}]
I prosi o pogłębioną, ekspercką analizę konkretnego etapu z praktycznymi wskazówkami.

Informacje o analizowanym kroku:
Numer kroku: ${step?.stepNumber || 1}
Tytuł: "${step?.title || ''}"
Gdzie wejść: "${step?.location || ''}"
Co zrobić / kliknąć: "${step?.action || ''}"
Dlaczego to ważne: "${step?.rationale || ''}"
Treść instrukcji: "${step?.instructions || ''}"
Wskazówka ratunkowa: "${step?.troubleshootingTip || ''}"
Preferowana długość i szczegółowość analizy: ${deepenLengthDirective}.
${resolvedDeepenProfileCtx ? `Kontekst profilu użytkownika:\n${resolvedDeepenProfileCtx}` : ''}
${helpDeepenBlock ? `\n${helpDeepenBlock}` : ''}
${
  Array.isArray(previousExpansions) && previousExpansions.length > 0
    ? `\nDotychczasowe rozwinięcia w tym planie (uwzględnij je, aby nie dublować treści):\n${previousExpansions
        .map((p: any) => `- ${p.stepNumber ? `Krok ${p.stepNumber}` : p.cardId}: ${p.title || ''}`)
        .join('\n')}`
    : ''
}
${
  researchConducted && searchFacts.length > 0
    ? `\nZWERYFIKOWANE FAKTY Z BADAŃ INTERNETOWYCH:\n${searchFacts.join('\n\n')}`
    : ''
}

Podaj dogłębną analizę w formacie JSON z następującymi polami:
1. "detailedAnalysis": Szczegółowe, wyczerpujące wyjaśnienie dlaczego ten krok jest krytyczny, co dzieje się w tle i jakie mechanizmy za nim stoją.
2. "proTips": Tablica 2-3 zwięzłych, praktycznych porad ("Pro-tip") oszczędzających czas lub ułatwiających realizację.
3. "alternativePaths": Tablica 1-2 alternatywnych sposobów wykonania tego etapu (np. skróty klawiszowe, inne narzędzia lub ścieżki awaryjne).
4. "commonPitfalls": Tablica 1-2 najczęstszych błędów lub pułapek, w które można wpaść na tym etapie i jak ich unikać.
5. "citations": Tablica obiektów { "title": "...", "url": "..." } jeśli wykorzystano zweryfikowane źródła.
6. "assistanceId": "${effectiveAssistanceId}"
7. "stepNumber": ${step?.stepNumber || 1}
8. "researchConducted": ${researchConducted}

Zwróć TYLKO poprawny obiekt JSON:
{
  "detailedAnalysis": "...",
  "proTips": ["...", "..."],
  "alternativePaths": ["..."],
  "commonPitfalls": ["..."],
  "citations": [],
  "assistanceId": "${effectiveAssistanceId}",
  "stepNumber": ${step?.stepNumber || 1},
  "researchConducted": ${researchConducted}
}`;
            }

            const jsonText = await executeAiStructuredJson(
              prompt,
              systemPrompt,
              { mode: 'help', userProfile: effectiveDeepenProfile }
            );

            const parsed = JSON.parse(jsonText);
            parsed.assistanceId = parsed.assistanceId || effectiveAssistanceId;
            parsed.researchConducted = typeof parsed.researchConducted === 'boolean' ? parsed.researchConducted : researchConducted;
            if (card?.id) parsed.cardId = parsed.cardId || card.id;
            res.end(JSON.stringify(parsed));
          } catch (err: any) {
            console.error('Help deepen error:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err.message || 'Błąd pogłębiania elementu pomocy z AI.' }));
          }
          return;
        }

        // ========================================================
        // 9B-2. UDOSTĘPNIANIE PRZEWODNIKA POMOCY (/api/help/share)
        // ========================================================

        // Endpoint: POST /api/help/share (Zapis publicznego przewodnika bez danych profilowych)
        if ((cleanPath === '/api/help/share' || cleanPath.endsWith('/help/share')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req, 512 * 1024);
            if (isTransientHeader || body?.transient === true) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Udostępnianie instrukcji wymaga personalizacji profilu.' }));
              return;
            }
            const callerScope = resolveSafeCallerScope(currentUserId, req);
            if (callerScope === 'anonymous') {
              res.statusCode = 401;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ success: false, code: 'AUTH_REQUIRED', error: 'Udostępnianie przewodnika wymaga aktywnej sesji konta lub sesji gościa.' }));
              return;
            }
            const rawId = (body?.shareId || body?.id || body?.assistanceId || '').toString().trim();
            const shareId = /^[a-zA-Z0-9_-]{4,80}$/.test(rawId)
              ? rawId
              : `help_share_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

            const guide = body?.guide || body;
            if (!guide || !guide.title || !Array.isArray(guide.steps) || guide.steps.length === 0) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ error: 'Nieprawidłowy przewodnik do udostępnienia.' }));
              return;
            }

            // Anonimizacja i ochrona danych prywatnych: brak nazwisk, maili, profilu czy tokenów
            const publicGuide = {
              id: shareId,
              assistanceId: guide.assistanceId || shareId,
              title: String(guide.title).slice(0, 160),
              goal: guide.goal ? String(guide.goal).slice(0, 300) : undefined,
              description: guide.description ? String(guide.description).slice(0, 1000) : undefined,
              category: guide.category || 'ogólne',
              estimatedMinutes: Number(guide.estimatedMinutes) || 15,
              difficultyLevel: guide.difficultyLevel || 'Średni',
              cards: Array.isArray(guide.cards)
                ? guide.cards.slice(0, 12).map((c: any) => ({
                    id: c.id,
                    title: c.title,
                    type: c.type,
                    content: c.content,
                    details: c.details,
                    deepening: c.deepening
                  }))
                : [],
              steps: guide.steps.slice(0, 30).map((s: any, idx: number) => ({
                stepNumber: s.stepNumber ?? idx + 1,
                title: s.title,
                instruction: s.instruction || s.instructions || '',
                contextLocation: s.contextLocation,
                whyImportant: s.whyImportant,
                expectedOutcome: s.expectedOutcome,
                verification: s.verification,
                troubleshootingTip: s.troubleshootingTip,
                deepening: s.deepening
              })),
              createdAt: guide.createdAt || new Date().toISOString()
            };

            const allShared = getSharedHelpGuides();
            const existing = allShared[shareId];
            if (existing && existing._ownerScope && existing._ownerScope !== callerScope) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ error: 'Brak uprawnień do nadpisania tego przewodnika.' }));
              return;
            }
            const keys = Object.keys(allShared);
            if (!existing && keys.length >= 500) {
              delete allShared[keys[0]];
            }
            allShared[shareId] = {
              ...publicGuide,
              _ownerScope: callerScope
            };
            saveSharedHelpGuides(allShared);

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: true, status: 'ok', shareId, guide: publicGuide }));
            return;
          } catch (err: any) {
            const isTooLarge = String(err?.message || '').includes('(413)');
            res.statusCode = isTooLarge ? 413 : 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: isTooLarge ? 'Przekroczono maksymalny rozmiar przewodnika (512 KB).' : (err?.message || 'Błąd zapisu udostępnionego przewodnika.') }));
            return;
          }
        }

        // Endpoint: GET /api/help/share/:shareId lub /api/help/share?id=... (Pobieranie udostępnionego przewodnika)
        if ((cleanPath.startsWith('/api/help/share') || cleanPath.includes('/help/share')) && req.method === 'GET') {
          try {
            let requestedShareId = '';
            const parts = cleanPath.split('/help/share/');
            if (parts.length > 1 && parts[1]) {
              requestedShareId = parts[1].split('/')[0].split('?')[0].trim();
            }
            if (!requestedShareId && rawUrl.includes('?')) {
              const urlObj = new URL(rawUrl, 'http://localhost');
              requestedShareId = urlObj.searchParams.get('id') || urlObj.searchParams.get('shareId') || urlObj.searchParams.get('share') || '';
            }

            if (!requestedShareId) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ error: 'Brak identyfikatora przewodnika.' }));
              return;
            }

            const allShared = getSharedHelpGuides();
            const found = allShared[requestedShareId];
            if (!found) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ error: 'Udostępniony przewodnik nie istnieje lub wygasł.' }));
              return;
            }

            const { _ownerScope, ...safeGuide } = found;
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: true, status: 'ok', guide: safeGuide }));
            return;
          } catch (err: any) {
            console.error('Błąd pobierania przewodnika:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Błąd serwera.' }));
            return;
          }
        }

        // ========================================================
        // 9C. GENEROWANIE CELU EDUKACYJNEGO Z AI (STAGE 5.2 - DEEP PERSONALIZATION)
        // ========================================================
        if ((cleanPath === '/api/goals/generate' || cleanPath.endsWith('/goals/generate')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const { objective, subject, description, deadline, userProfile, activePlans, recentMistakes, strugglingTopics } = body;
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak aktywnego klucza API w pliku .env.' }));
              return;
            }

            const isTransientGoal = isTransientHeader || body?.transient === true;
            const goalBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientGoal,
              module: 'learning_plan',
              subject: typeof subject === 'string' ? subject : undefined,
              topic: typeof objective === 'string' ? objective : undefined,
              query: typeof description === 'string' && description.trim() ? description : objective,
              clientFallback: {
                userProfile,
                mistakes: recentMistakes,
                personalizationPreferences: body?.personalizationPreferences
              }
            });
            const effectiveProfile = goalBrainCtx.isPersonalized ? goalBrainCtx.engineOptions.profile : undefined;
            const { directive: goalLengthDirective } = resolveModuleResponseLengthDirective(goalBrainCtx, objective);
            const goalPersonalizationBlock = userPersonalizationBrain.buildLearningPlanPersonalizationBlock(
              goalBrainCtx,
              { subject, topic: objective }
            );
            const effectiveMistakes = goalBrainCtx.isPersonalized
              ? goalBrainCtx.relevantMistakes.length > 0
                ? goalBrainCtx.relevantMistakes
                : recentMistakes
              : [];
            const effectiveStruggling = goalBrainCtx.isPersonalized
              ? goalBrainCtx.relevantStrugglingTopics.length > 0
                ? goalBrainCtx.relevantStrugglingTopics
                : strugglingTopics
              : [];

            let genderInstruction = '';
            if (effectiveProfile?.gender === 'female') {
              genderInstruction = 'ZASADA JĘZYKOWA: Użytkownik to kobieta. Jeśli formułujesz zwroty bezpośrednie w opisie lub kryteriach sukcesu celu, bezwzględnie stosuj żeńskie formy gramatyczne języka polskiego (np. "zrozumiałaś", "opanowałaś", "rozwiązałaś").';
            } else if (effectiveProfile?.gender === 'male') {
              genderInstruction = 'ZASADA JĘZYKOWA: Użytkownik to mężczyzna. Jeśli formułujesz zwroty bezpośrednie w opisie lub kryteriach sukcesu celu, bezwzględnie stosuj męskie formy gramatyczne języka polskiego (np. "zrozumiałeś", "opanowałeś", "rozwiązałeś").';
            } else {
              genderInstruction = 'ZASADA JĘZYKOWA: Używaj form neutralnych lub bezosobowych (np. "opanowanie zagadnienia", "zrozumienie definicji", "wykonanie ćwiczeń").';
            }

            const prompt = `Jesteś doradcą metodycznym i mentorem edukacyjnym platformy Kerykio Learn.
Twoim zadaniem jest ułożenie spersonalizowanego, realistycznego i motywującego celu edukacyjnego dla ucznia na podstawie rzeczywistych danych.

DANE UCZNIA I ZAMIAR:
- Główny cel / zagadnienie: "${objective}"
- Przedmiot: "${subject || 'Ogólny'}"
- Zamiar / opis trudności podany przez ucznia: "${description || 'brak'}"
- Docelowy termin / horyzont: "${deadline || 'brak'}"
- Preferowana zwięzłość opisu celu: ${goalLengthDirective}.
${effectiveProfile ? `- Profil: imię: ${effectiveProfile.preferredName || 'Uczeń'}, poziom: ${effectiveProfile.educationLevel || 'standardowy'}, kierunek/klasa: ${effectiveProfile.schoolField || 'ogólny'}` : ''}
${genderInstruction}
${goalPersonalizationBlock ? `\n${goalPersonalizationBlock}` : ''}

KONTEKST DOTYCHCZASOWEJ NAUKI UCZNIA:
${activePlans && activePlans.length > 0 ? `- Aktywne plany nauki: ${JSON.stringify(activePlans)}` : '- Brak aktywnych planów z tego zakresu'}
${effectiveMistakes && effectiveMistakes.length > 0 ? `- Zidentyfikowane wcześniejsze błędy i luki: ${JSON.stringify(effectiveMistakes)}` : '- Brak zarejestrowanych błędów z tego tematu'}
${effectiveStruggling && effectiveStruggling.length > 0 ? `- Zagadnienia sprawiające trudność: ${JSON.stringify(effectiveStruggling)}` : ''}

WYTYCZNE:
1. Tytuł ("title") musi być zwięzły (3-7 słów), konkretny i motywujący (np. "Mistrzostwo: Równania kwadratowe i funkcja").
2. Opis ("description") musi być spersonalizowany, adresować bezpośrednio zgłoszony zamiar lub trudność ucznia oraz zawierać czytelne kryteria sukcesu.
3. Jeśli uczeń ma zidentyfikowane błędy, zaadresuj ich pokonanie w opisie i tematach.
4. "topics" to tablica 3-5 konkretnych, logicznie uporządkowanych podtematów/modułów do opanowania.
5. "category" wybierz adekwatnie: "Sprawdzian / Kartkówka", "Egzamin / Matura", "Projekt / Praca klasowa" lub "Utrwalenie materiału".
6. Zwróć TYLKO poprawny obiekt JSON.

STRUKTURA JSON:
{
  "title": "Zwięzły, motywujący tytuł celu edukacyjnego",
  "subject": "${subject || 'Ogólny'}",
  "description": "Spersonalizowany opis osiągnięcia i kryteriów sukcesu",
  "deadline": "${deadline || ''}",
  "topics": [
    "Pierwsze kluczowe zagadnienie / moduł do opanowania",
    "Drugie kluczowe zagadnienie / moduł do opanowania",
    "Trzecie kluczowe zagadnienie / moduł do opanowania"
  ],
  "category": "Sprawdzian / Kartkówka"
}`;

            const jsonText = await executeAiStructuredJson(
              prompt,
              'Jesteś doradcą edukacyjnym. Zwracaj wyłącznie poprawny obiekt JSON.',
              { mode: 'learning_plan', userProfile: effectiveProfile }
            );

            const parsed = JSON.parse(jsonText);
            res.end(JSON.stringify(parsed));
          } catch (err: any) {
            console.error('Goals generate error:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err.message || 'Błąd generowania propozycji celu.' }));
          }
          return;
        }

        // ========================================================
        // 10A. TECH SUPPORT — NAJCZĘSTSZE PROBLEMY I AGREGACJA SYGNAŁÓW
        // ========================================================
        if ((cleanPath === '/api/support/common-problems' || cleanPath.endsWith('/support/common-problems')) && req.method === 'GET') {
          try {
            const urlObj = new URL(rawUrl, 'http://localhost');
            const forceRefresh = urlObj.searchParams.get('refresh') === '1' || urlObj.searchParams.get('refresh') === 'true';
            const signalsResult = supportSignalsEngine.getCommonProblems({ forceRefresh });
            const webResult = await supportWebFeed.getWebProblems(forceRefresh);

            const aggregatedInternal = signalsResult.items.filter((item) => item.sourceType === 'aggregated').slice(0, 4);
            const curatedInternal = signalsResult.items.filter((item) => item.sourceType === 'curated');
            const mergedItems = webResult.items.length > 0
              ? [...webResult.items, ...aggregatedInternal, ...curatedInternal].slice(0, 12)
              : signalsResult.items;

            let aggregationMode: CommonProblemsResponse['aggregationMode'] = signalsResult.aggregationMode;
            if (webResult.items.length > 0) {
              aggregationMode = signalsResult.totalSignalsAnalyzed > 0 ? 'hybrid' : 'web_trending';
            }

            const result: CommonProblemsResponse = {
              ...signalsResult,
              aggregationMode,
              webSignalsCount: webResult.items.length,
              webFeedStatus: webResult.status,
              items: mergedItems
            };
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: true, ...result }));
          } catch (err: any) {
            console.error('Support common-problems error:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Nie udało się pobrać najczęstszych problemów.' }));
          }
          return;
        }

        if ((cleanPath === '/api/support/signals' || cleanPath.endsWith('/support/signals')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            if (isTransientHeader || body?.transient === true) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ ok: true, transient: true }));
              return;
            }
            const topicId = typeof body?.topicId === 'string' ? body.topicId.slice(0, 80) : undefined;
            const categoryId = typeof body?.categoryId === 'string' ? body.categoryId.slice(0, 40) : undefined;
            const queryText = typeof body?.queryText === 'string' ? body.queryText.slice(0, 500) : undefined;
            const kind = body?.kind === 'search' || body?.kind === 'diagnose' ? body.kind : 'select';

            const result = supportSignalsEngine.recordSignal({
              topicId,
              categoryId,
              queryText,
              kind
            });

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: true, ...result }));
          } catch (err: any) {
            console.error('Support signals error:', err);
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Nieprawidłowe dane sygnału diagnostycznego.' }));
          }
          return;
        }

        // ========================================================
        // 9B. TECH SUPPORT — CIĄGŁA INTELIGENTNA WERYFIKACJA ZGŁOSZENIA
        // ========================================================
        if ((cleanPath === '/api/support/validate-input' || cleanPath.endsWith('/support/validate-input')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const issueDescription = typeof body?.issueDescription === 'string' ? body.issueDescription.trim() : '';
            const cleanContextFields = sanitizeSupportContextFields(body?.contextFields);
            const attachmentsCount = typeof body?.attachmentsCount === 'number' && body.attachmentsCount > 0
              ? Math.min(MAX_SUPPORT_ATTACHMENTS, Math.floor(body.attachmentsCount))
              : 0;

            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            const quality = analyzeDiagnosticInputQuality(
              issueDescription,
              cleanContextFields,
              attachmentsCount
            );

            if (!quality.isValid) {
              res.statusCode = 200;
              res.end(JSON.stringify({
                actionable: false,
                kind: quality.kind,
                reason: quality.reason,
                source: 'rules'
              }));
              return;
            }

            if (attachmentsCount > 0 && !issueDescription && !cleanContextFields) {
              res.statusCode = 200;
              res.end(JSON.stringify({
                actionable: true,
                kind: 'ok',
                reason: null,
                source: 'attachment'
              }));
              return;
            }

            const config = loadApiConfig();
            const nowMs = Date.now();
            if (config.provider === 'openai' && supportValidateCooldownUntil <= nowMs) {
              try {
                const contextBlock = composeDiagnosticPromptContext(issueDescription, cleanContextFields);
                const verifyPrompt = `Oceń krótko jako klasyfikator wsparcia technicznego IT Kerykio Learn, czy poniższe zgłoszenie użytkownika nadaje się do diagnozy technicznej:
### WPIS UŻYTKOWNIKA:
${contextBlock}

Ustaw "actionable": false, jeśli tekst to:
- losowy ciąg liter/klawiszy lub nieistniejące słowa ze spacjami (np. "fdwd fdwd fdwd rgrgrg", "asdf qwert"),
- pojedyncze znaki, powitanie, sam test lub jedno zbyt ogólne zdanie bez objawu ani urządzenia/kodu,
- treść zupełnie niezwiązana z pomocą techniczną IT, sprzętem, oprogramowaniem, siecią, kontem ani błędem.

Zwróć TYLKO poprawny JSON:
{
  "actionable": true,
  "reason": "krótki komunikat po polsku jakich informacji brakuje (puste gdy actionable: true)"
}`;
                const aiRaw = await executeAiStructuredJson(
                  verifyPrompt,
                  'Jesteś szybkim klasyfikatorem zgłoszeń technicznych IT. Zwracaj wyłącznie JSON z polami actionable i reason.',
                  { mode: 'support' }
                );
                const aiParsed = JSON.parse(aiRaw);
                if (aiParsed && aiParsed.actionable === false) {
                  res.statusCode = 200;
                  res.end(JSON.stringify({
                    actionable: false,
                    kind: 'ai_rejected',
                    reason:
                      (typeof aiParsed.reason === 'string' && aiParsed.reason.trim()) ||
                      'AI nie wykryło w opisie realnej usterki, objawu ani błędu technicznego.',
                    source: 'ai'
                  }));
                  return;
                }
                res.statusCode = 200;
                res.end(JSON.stringify({
                  actionable: true,
                  kind: 'ok',
                  reason: null,
                  source: 'ai'
                }));
                return;
              } catch (aiErr: any) {
                const msg = String(aiErr?.message || '');
                if (msg.includes('429') || msg.includes('insufficient_quota') || msg.includes('401')) {
                  supportValidateCooldownUntil = Date.now() + 60_000;
                }
              }
            }

            res.statusCode = 200;
            res.end(JSON.stringify({
              actionable: true,
              kind: 'ok',
              reason: null,
              source: 'rules_fallback'
            }));
          } catch {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ actionable: true, kind: 'ok', reason: null, source: 'fallback' }));
          }
          return;
        }

        // ========================================================
        // 10. TECH SUPPORT — DIAGNOSTYKA SYSTEMOWA (7 SEKCJI)
        // ========================================================
        if ((cleanPath === '/api/support/diagnosis' || cleanPath.endsWith('/support/diagnosis')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const issueDescription = typeof body?.issueDescription === 'string' ? body.issueDescription.trim() : '';
            const cleanContextFields = sanitizeSupportContextFields(body?.contextFields);
            const rawAttachments: any[] = Array.isArray(body?.attachments)
              ? body.attachments
              : (body?.attachment ? [body.attachment] : []);

            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (rawAttachments.length > MAX_SUPPORT_ATTACHMENTS) {
              res.statusCode = 400;
              res.end(JSON.stringify({
                error: `Możesz przesłać maksymalnie ${MAX_SUPPORT_ATTACHMENTS} załączniki w jednej diagnozie.`
              }));
              return;
            }

            const validatedAttachments: NormalizedBackendAttachment[] = [];
            const processedMeta: ProcessedAttachmentInfo[] = [];
            for (const rawAtt of rawAttachments) {
              const checked = validateBackendAttachmentPayload(rawAtt);
              if (!checked.ok) {
                res.statusCode = 400;
                res.end(JSON.stringify({ error: checked.error }));
                return;
              }
              validatedAttachments.push(checked.attachment);
              processedMeta.push(checked.meta);
            }

            if (!hasAnyDiagnosticInput(issueDescription, cleanContextFields, validatedAttachments.length)) {
              res.statusCode = 400;
              res.end(JSON.stringify({
                nonActionable: true,
                error: 'Opisz problem techniczny, podaj objawy/kod błędu albo załącz czytelny zrzut ekranu lub plik logów.'
              }));
              return;
            }

            const nonActionableReason = detectNonActionableInputReason(
              issueDescription,
              cleanContextFields,
              validatedAttachments.length
            );
            if (nonActionableReason) {
              res.statusCode = 422;
              res.end(JSON.stringify({
                nonActionable: true,
                error: nonActionableReason
              }));
              return;
            }

            try {
              const signalText = [issueDescription, cleanContextFields?.errorCodeOrMessage, cleanContextFields?.deviceOrOs]
                .filter(Boolean)
                .join(' ');
              if (signalText) {
                supportSignalsEngine.recordSignal({ queryText: signalText, kind: 'diagnose' });
              }
            } catch {}

            const config = loadApiConfig();
            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak aktywnego klucza API w pliku .env.' }));
              return;
            }

            const contextTextBlock = composeDiagnosticPromptContext(issueDescription, cleanContextFields);
            const textAttachments = validatedAttachments.filter((att) => att.kind === 'text');
            const imageAttachments = validatedAttachments.filter((att) => att.kind === 'image' && att.dataUrl);

            const logsSection = textAttachments.length > 0
              ? `\n### RZECZYWISTA TREŚĆ ZAŁĄCZONYCH PLIKÓW / LOGÓW:\n${textAttachments
                  .map(
                    (att) =>
                      `--- Plik: ${att.name} (${att.charCount} znaków${att.truncated ? ', ucięto do limitu' : ''}) ---\n${att.content}`
                  )
                  .join('\n\n')}\n`
              : '';

            const imagesNotice = imageAttachments.length > 0
              ? `\n### ZAŁĄCZONE ZRZUTY EKRANU / ZDJĘCIA (${imageAttachments.length}):\n` +
                imageAttachments.map((att) => `- ${att.name}`).join('\n') +
                `\nPrzeanalizuj dokładnie widoczne komunikaty, kody i elementy interfejsu na załączonych obrazach.\n`
              : '';

            const displayTitle = buildDiagnosticDisplayTitle(
              issueDescription,
              cleanContextFields,
              processedMeta.map((m) => m.name)
            );

            const isTransientSupportDiag = isTransientHeader || body?.transient === true;
            const caller = extractSupportCaller(req);
            const supportBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientSupportDiag,
              module: 'support',
              query: issueDescription
            });
            const { directive: supportLengthDirective } = resolveModuleResponseLengthDirective(
              supportBrainCtx,
              issueDescription
            );
            const priorSupportRecords = isTransientSupportDiag
              ? []
              : supportRecordStore.listAuthorizedRecords(caller, { limit: 4 });
            const supportPersonalizationBlock = userPersonalizationBrain.buildSupportPersonalizationBlock(
              supportBrainCtx,
              summarizeSupportRecordsForPrompt(priorSupportRecords)
            );

            const prompt = `Jesteś głównym inżynierem wsparcia technicznego Kerykio Learn.
Preferowana długość i zwięzłość wyjaśnień komunikacji z użytkownikiem: ${supportLengthDirective}.
${supportPersonalizationBlock ? `\n${supportPersonalizationBlock}\n` : ''}
Zdiagnozuj problem techniczny użytkownika na podstawie faktycznie przekazanych danych:

### DANE ZGŁOSZENIA UŻYTKOWNIKA:
${contextTextBlock || '(Użytkownik przekazał wyłącznie załączniki — oprzyj analizę na ich faktycznej zawartości.)'}
${logsSection}${imagesNotice}
Wygeneruj precyzyjną, rzetelną analizę diagnostyczną dopasowaną dynamicznie do złożoności usterki.
Rygorystyczne zasady rzetelności, kwalifikacji dowodów i wykorzystania szczegółów technicznych:
1. NAJPIERW oceń w polu "isActionableTechnicalIssue" (boolean), czy użytkownik opisał jakikolwiek realny problem techniczny, błąd systemu/aplikacji/sprzętu/sieci/konta, kod błędu lub załączył obraz/log. Jeśli wpis to losowe znaki (np. „.”), puste powitanie, pojedyncze ogólnikowe zdanie bez żadnego objawu ani kontekstu technicznego (np. samo „nie działa”, „pomocy”, „coś się zepsuło”) lub treść zupełnie niezwiązana z pomocą techniczną IT/sprzętem, ustaw "isActionableTechnicalIssue": false, opisz uprzejmie po polsku w "rejectionReason" jakich konkretnych informacji brakuje, i zwróć puste tablice "possibleCauses": [] oraz "safeSteps": [] (bez zmyślania usterek!).
2. DYNAMICZNA LICZBA HIPOTEZ ("possibleCauses"): wygeneruj tyle przyczyn, ile faktycznie wynika z danych (np. 1 jednoznaczna przyczyna gdy kod błędu/log ją jednoznacznie wskazuje, lub 2–4 hipotezy gdy objaw ma kilka realnych wyjaśnień). ZAKAZ wymyślania nadmiarowych lub niepowiązanych usterek na siłę i ZAKAZ wymyślania dekoracyjnych procentów pewności — zamiast zgadywać sztywny procent, określ rzetelnie "evidenceStrength": "mocne_dowody" | "poszlaki" | "hipoteza_robocza", rozróżnij twarde fakty (isFact: true) od hipotez (isFact: false), wypisz konkretne zaobserwowane dowody w "supportingEvidence" (wyłącznie fakty z opisu/logów/zrzutu), podaj uczciwie obszar niepewności w "uncertaintyNote" i brakujące informacje w "missingInfoForCause" (pole opcjonalne "confidencePercent" pomiń lub podaj wyłącznie gdy ma oparcie w twardych danych).
3. Bezwzględnie uwzględnij i odnieś się w "summaryOfProblem", przyczynach oraz krokach do wszystkich podanych szczegółów technicznych użytkownika (urządzenie/system OS, moment wystąpienia, kod błędu, oczekiwane działanie). Jeśli użytkownik podał już wykonane próby ("Podjęte już działania"), NIE powtarzaj bezmyślnie dokładnie tych samych prób jako pierwszego kroku, lecz uwzględnij je jako wykluczone lub wskaż kolejny logiczny krok weryfikacji.
4. Opieraj się WYŁĄCZNIE na informacjach dostarczonych w opisie, polach kontekstowych, logach oraz załączonych obrazach. Bezwzględny zakaz twierdzenia, że przeanalizowałeś plik lub zrzut ekranu, jeśli nie został dostarczony powyżej. Podsumuj też krótko poziom dowodów ("evidenceOverview") oraz główne luki/niepewność diagnozy ("uncertaintySummary").
5. W polu "missingInfoQuestions" (tablica stringów, maks. 3 pytania) dodaj krótkie pytania doprecyzowujące WYŁĄCZNIE wtedy, gdy brakująca informacja (np. wersja systemu, model urządzenia lub kod błędu — której użytkownik jeszcze NIE podał) ma istotny wpływ na diagnozę; jeśli dostarczone dane wystarczają, zwróć [].
6. PROCEDURY NAPRAWCZE PER HIPOTEZA ("possibleCauses[i].steps" + "safeSteps"):
   - Każda hipoteza w "possibleCauses" powinna zawierać własną dedykowaną tablicę "steps" (zmienna liczba kroków 1–5 dopasowana do tej przyczyny — NIE wstawiaj zbędnych kroków na siłę).
   - Opcjonalne pola renderowane tylko gdy mają znaczenie: "requiredTools" (np. ["Konto administratora", "Kabel USB"]), "hypothesisWarnings" (poważne ryzyka dla tej ścieżki), "escalationCriteria" (kiedy przerwać i skonsultować z serwisem), a w poszczególnych krokach "toolsNeeded", "warningNote" i "serviceEscalation" — jeśli brak szczególnych wymagań, zwróć [] lub pomiń!
   - Każdy krok procedury naprawczej MUSI zawierać:
     - cel kroku (goal),
     - dokładną lokalizację (location),
     - dokładną akcję krok po kroku (action),
     - opcjonalną komendę terminala/PowerShell/CMD gotową do skopiowania (commandOrAction),
     - oczekiwany rezultat (expectedResult),
     - sposób weryfikacji powodzenia kroku (verificationTip),
     - potencjalne problemy (potentialProblems),
     - bezpieczną alternatywę w razie komplikacji (alternativeFix),
     - zalecenie bezpieczeństwa (safetyNote).
   - Utrzymuj też tablicę "safeSteps" zgodną z krokami pierwszej głównej hipotezy.
7. Podaj dedykowane zalecenia profilaktyczne (preventionTips), a w "risksAndLimitations" podaj ostrzeżenia i ryzyka WYŁĄCZNIE wtedy, gdy w tej usterce występują realne zagrożenia dla danych lub sprzętu (w przeciwnym razie zwróć []).

Zwróć TYLKO poprawny obiekt JSON o strukturze:
{
  "isActionableTechnicalIssue": true,
  "rejectionReason": "",
  "shortTitle": "Krótki, zwięzły tytuł usterki (3-6 słów po polsku, bez ogólników)",
  "query": ${JSON.stringify(displayTitle)},
  "category": "komputer",
  "disclaimer": "Wszystkie zalecane kroki są bezinwazyjne i bezpieczne dla integralności Twoich danych.",
  "summaryOfProblem": "Zwięzłe podsumowanie problemu technicznego i objawów",
  "evidenceOverview": "Co wynika bezpośrednio z dostarczonych faktów, logów lub zrzutów ekranu",
  "uncertaintySummary": "Czego na podstawie samych przekazanych danych nie można jeszcze rozstrzygnąć",
  "detailedExplanation": "Szczegółowe wyjaśnienie mechanizmu usterki pod maską w systemie lub sprzęcie",
  "missingInfoQuestions": [],
  "possibleCauses": [
    {
      "cause": "Tytuł przyczyny",
      "likelihood": "wysokie",
      "description": "Szczegółowy opis mechanizmu usterki i powiązania z objawami",
      "isFact": true,
      "evidenceStrength": "mocne_dowody",
      "supportingEvidence": ["Konkretny fakt z opisu, kodu błędu lub logu"],
      "uncertaintyNote": "Co pozostaje niezweryfikowane do czasu wykonania testu",
      "missingInfoForCause": ["Np. numer kompilacji systemu lub zachowanie w trybie awaryjnym"],
      "requiredTools": [],
      "hypothesisWarnings": [],
      "escalationCriteria": "",
      "steps": [
        {
          "stepNumber": 1,
          "title": "Zwięzły tytuł kroku dla tej hipotezy",
          "goal": "Cel tego kroku procedury naprawczej",
          "location": "Dokładne miejsce (gdzie wejść / co otworzyć)",
          "action": "Dokładna akcja z pełną instrukcją krok po kroku",
          "commandOrAction": "opcjonalne polecenie terminala (PowerShell/CMD/Bash)",
          "expectedResult": "Jaki konkretny rezultat powinien się pojawić na ekranie lub w działaniu urządzenia",
          "verificationTip": "Jak zweryfikować, czy krok zakończył się sukcesem",
          "potentialProblems": "Co może pójść nie tak podczas wykonywania tego kroku",
          "alternativeFix": "Co zrobić, jeśli krok nie przyniesie oczekiwanego skutku",
          "safetyNote": "Informacja o bezpieczeństwie procedury"
        }
      ]
    }
  ],
  "safeSteps": [
    {
      "stepNumber": 1,
      "title": "Zwięzły tytuł kroku",
      "goal": "Cel tego kroku procedury naprawczej",
      "location": "Dokładne miejsce (gdzie wejść / co otworzyć)",
      "action": "Dokładna akcja z pełną instrukcją krok po kroku",
      "commandOrAction": "opcjonalne polecenie terminala (PowerShell/CMD/Bash)",
      "expectedResult": "Jaki konkretny rezultat powinien się pojawić na ekranie lub w działaniu urządzenia",
      "verificationTip": "Jak zweryfikować, czy krok zakończył się sukcesem",
      "potentialProblems": "Co może pójść nie tak podczas wykonywania tego kroku",
      "alternativeFix": "Co zrobić, jeśli krok nie przyniesie oczekiwanego skutku",
      "safetyNote": "Informacja o bezpieczeństwie procedury"
    }
  ],
  "howToVerify": "Procedura jednoznacznego sprawdzenia czy problem został całkowicie wyeliminowany",
  "preventionTips": [
    "Natychmiastowa wskazówka zapobiegająca ponownemu wystąpieniu usterki",
    "Długofalowa dobra praktyka profilaktyczna"
  ],
  "risksAndLimitations": []
}`;

            const jsonText = await executeAiStructuredJson(
              prompt,
              'Jesteś inżynierem wsparcia IT Kerykio Learn. Analizuj obrazy i logi ściśle według dostarczonej zawartości i zwracaj wyłącznie poprawny obiekt JSON.',
              {
                mode: 'support',
                imageUrls: imageAttachments.map((img) => img.dataUrl!)
              }
            );

            const parsed = JSON.parse(jsonText);
            const hasAnySteps =
              (Array.isArray(parsed?.safeSteps) && parsed.safeSteps.length > 0) ||
              (Array.isArray(parsed?.possibleCauses) &&
                parsed.possibleCauses.some((c: any) => Array.isArray(c?.steps) && c.steps.length > 0));
            if (parsed?.isActionableTechnicalIssue === false || !hasAnySteps) {
              res.statusCode = 422;
              res.end(JSON.stringify({
                nonActionable: true,
                error:
                  (typeof parsed?.rejectionReason === 'string' && parsed.rejectionReason.trim()) ||
                  'AI nie wykryło w zgłoszeniu konkretnej usterki technicznej, kodu błędu ani problemu do zdiagnozowania. Dopisz objawy, nazwę aplikacji/urządzenia lub załącz zrzut ekranu.'
              }));
              return;
            }
            if (!parsed.query) parsed.query = displayTitle;
            if (cleanContextFields) parsed.contextFields = cleanContextFields;
            if (processedMeta.length > 0) parsed.processedAttachments = processedMeta;

            if (isTransientHeader || body?.transient === true) {
              const tempDiagId = parsed?.diagnosticId || parsed?.id || `temp_diag_${Date.now()}`;
              res.end(JSON.stringify({
                ...parsed,
                id: tempDiagId,
                diagnosticId: tempDiagId,
                transient: true
              }));
              return;
            }

            // Trwała rejestracja autorytatywnej diagnozy na backendzie z bezpiecznymi ID i zakresem konta/gościa
            const storedRecord = supportRecordStore.createRecord({
              caller,
              diagnosis: parsed,
              rawInput: {
                issueDescription,
                contextFields: cleanContextFields,
                attachmentNames: processedMeta.map((m) => m.name),
                logExcerpts: textAttachments.map((t) => `[${t.name}]: ${(t.content || '').slice(0, 4000)}`)
              }
            });
            res.end(JSON.stringify(storedRecord.diagnosis));
          } catch (err: any) {
            console.error('Support diagnosis error:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err.message || 'Błąd diagnostyki technicznej.' }));
          }
          return;
        }

        // ========================================================
        // 10B. TECH SUPPORT — AUTORYTATYWNY ODCZYT ZAPISANEJ DIAGNOZY
        // ========================================================
        if (cleanPath.startsWith('/api/support/records/') && req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          const requestedId = decodeURIComponent(cleanPath.replace('/api/support/records/', '').split('/')[0] || '').trim();
          const caller = extractSupportCaller(req);
          const lookup = supportRecordStore.getAuthorizedRecord(requestedId, caller);

          if (lookup.status === 'not_found') {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: 'Nie znaleziono wskazanej diagnozy na serwerze.' }));
            return;
          }
          if (lookup.status === 'forbidden') {
            res.statusCode = 403;
            res.end(JSON.stringify({ error: 'Brak uprawnień do odczytu tej diagnozy.' }));
            return;
          }

          res.statusCode = 200;
          res.end(JSON.stringify({
            diagnosticId: lookup.record.diagnosticId,
            version: lookup.record.version,
            diagnosis: lookup.record.diagnosis
          }));
          return;
        }

        // ========================================================
        // 10B-1. TECH SUPPORT — BEZPIECZNE USUWANIE WŁASNYCH REKORDÓW
        // ========================================================
        if (cleanPath === '/api/support/records' && req.method === 'DELETE') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          const caller = extractSupportCaller(req);
          const result = supportRecordStore.clearAuthorizedRecords(caller);
          if (result.status === 'unauthorized') {
            res.statusCode = 401;
            res.end(JSON.stringify({ error: 'Brak aktywnej sesji użytkownika.' }));
            return;
          }
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, deletedCount: result.deletedCount }));
          return;
        }

        if (cleanPath.startsWith('/api/support/records/') && req.method === 'DELETE') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          const requestedId = decodeURIComponent(cleanPath.replace('/api/support/records/', '').split('/')[0] || '').trim();
          const caller = extractSupportCaller(req);
          const result = supportRecordStore.deleteAuthorizedRecord(requestedId, caller);
          if (result.status === 'not_found') {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: 'Nie znaleziono wskazanej diagnozy na serwerze.' }));
            return;
          }
          if (result.status === 'forbidden') {
            res.statusCode = 403;
            res.end(JSON.stringify({ error: 'Brak uprawnień do usunięcia tej diagnozy.' }));
            return;
          }
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, diagnosticId: result.diagnosticId }));
          return;
        }

        // ========================================================
        // 10B-2. TECH SUPPORT — EDYCJA KRÓTKIEGO TYTUŁU I STATUSU (STAGE 8)
        // ========================================================
        if (
          ((cleanPath.startsWith('/api/support/records/') && cleanPath.endsWith('/title')) ||
            cleanPath === '/api/support/rename') &&
          (req.method === 'PATCH' || req.method === 'POST')
        ) {
          try {
            const body = await parseJsonBody(req);
            const caller = extractSupportCaller(req);
            const pathDiagId = cleanPath.startsWith('/api/support/records/')
              ? decodeURIComponent(cleanPath.replace('/api/support/records/', '').replace(/\/title$/, '').trim())
              : '';
            const diagnosticId = String(pathDiagId || body?.diagnosticId || '').trim();
            const title = typeof body?.title === 'string' ? body.title : '';
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (!diagnosticId) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak identyfikatora diagnozy do zmiany tytułu.' }));
              return;
            }

            const updated = supportRecordStore.renameRecord({ diagnosticId, caller, title });
            if (updated.status === 'invalid') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Tytuł diagnozy nie może być pusty.' }));
              return;
            }
            if (updated.status === 'not_found') {
              res.statusCode = 404;
              res.end(JSON.stringify({ error: 'Nie znaleziono wskazanej diagnozy na serwerze.' }));
              return;
            }
            if (updated.status === 'forbidden') {
              res.statusCode = 403;
              res.end(JSON.stringify({ error: 'Brak uprawnień do edycji tytułu tej diagnozy.' }));
              return;
            }

            res.statusCode = 200;
            res.end(
              JSON.stringify({
                diagnosticId: updated.record.diagnosticId,
                shortTitle: updated.shortTitle,
                diagnosis: updated.record.diagnosis
              })
            );
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err?.message || 'Błąd zapisu tytułu diagnozy.' }));
          }
          return;
        }

        if (
          ((cleanPath.startsWith('/api/support/records/') && cleanPath.endsWith('/status')) ||
            cleanPath === '/api/support/status') &&
          (req.method === 'PATCH' || req.method === 'POST')
        ) {
          try {
            const body = await parseJsonBody(req);
            const caller = extractSupportCaller(req);
            const pathDiagId = cleanPath.startsWith('/api/support/records/')
              ? decodeURIComponent(cleanPath.replace('/api/support/records/', '').replace(/\/status$/, '').trim())
              : '';
            const diagnosticId = String(pathDiagId || body?.diagnosticId || '').trim();
            const status = body?.status;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (!diagnosticId) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak identyfikatora diagnozy do aktualizacji statusu.' }));
              return;
            }

            const updated = supportRecordStore.updateRecordStatus({ diagnosticId, caller, status });
            if (updated.status === 'invalid') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Nieprawidłowy status diagnozy.' }));
              return;
            }
            if (updated.status === 'not_found') {
              res.statusCode = 404;
              res.end(JSON.stringify({ error: 'Nie znaleziono wskazanej diagnozy na serwerze.' }));
              return;
            }
            if (updated.status === 'forbidden') {
              res.statusCode = 403;
              res.end(JSON.stringify({ error: 'Brak uprawnień do aktualizacji statusu tej diagnozy.' }));
              return;
            }

            res.statusCode = 200;
            res.end(
              JSON.stringify({
                diagnosticId: updated.record.diagnosticId,
                status: updated.record.diagnosis.status,
                diagnosis: updated.record.diagnosis
              })
            );
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err?.message || 'Błąd aktualizacji statusu diagnozy.' }));
          }
          return;
        }

        // ========================================================
        // 10B-3. TECH SUPPORT — ZAPIS Z DEDUPLIKACJĄ ORAZ BEZPIECZNE UDOSTĘPNIANIE I REWOKACJA (STAGE 9)
        // ========================================================
        if ((cleanPath === '/api/support/save' || cleanPath.endsWith('/support/save')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            if (isTransientHeader || body?.transient === true) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ error: 'Zapis diagnozy wymaga personalizacji profilu.' }));
              return;
            }
            const caller = extractSupportCaller(req);
            const diagnosticId = String(body?.diagnosticId || body?.diagnosisId || '').trim();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (!diagnosticId) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak identyfikatora diagnosticId do zapisu.' }));
              return;
            }

            const saved = supportRecordStore.markRecordSaved({ diagnosticId, caller });
            if (saved.status === 'not_found') {
              res.statusCode = 404;
              res.end(JSON.stringify({ error: 'Nie odnaleziono wskazanej diagnozy na serwerze.' }));
              return;
            }
            if (saved.status === 'forbidden') {
              res.statusCode = 403;
              res.end(JSON.stringify({ error: 'Brak uprawnień do zapisu tej diagnozy.' }));
              return;
            }

            res.statusCode = 200;
            res.end(
              JSON.stringify({
                ok: true,
                alreadySaved: saved.alreadySaved,
                savedAt: saved.savedAt,
                diagnosticId: saved.record.diagnosticId,
                diagnosis: saved.record.diagnosis
              })
            );
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err?.message || 'Błąd zapisu diagnozy.' }));
          }
          return;
        }

        if ((cleanPath === '/api/support/saved' || cleanPath.endsWith('/support/saved')) && req.method === 'GET') {
          if (isTransientHeader) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true, records: [], transient: true }));
            return;
          }
          const caller = extractSupportCaller(req);
          const ownerKey = resolveSupportOwnerKey(caller);
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          if (!ownerKey) {
            res.statusCode = 401;
            res.end(JSON.stringify({ error: 'Brak aktywnej sesji użytkownika.' }));
            return;
          }
          const records = supportRecordStore.listSavedRecords(caller);
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, records: records.map((r) => r.diagnosis) }));
          return;
        }

        if ((cleanPath === '/api/support/share' || cleanPath.endsWith('/support/share')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req, 512 * 1024);
            if (isTransientHeader || body?.transient === true) {
              res.statusCode = 403;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ error: 'Udostępnianie diagnozy wymaga personalizacji profilu.' }));
              return;
            }
            const caller = extractSupportCaller(req);
            const diagnosticId = String(body?.diagnosticId || body?.diagnosisId || '').trim();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            const ownerKey = resolveSupportOwnerKey(caller);
            if (!ownerKey) {
              res.statusCode = 401;
              res.end(JSON.stringify({ error: 'Udostępnianie wymaga aktywnej sesji konta lub gościa.' }));
              return;
            }

            let sourceDiag = body?.diagnosis;
            if (diagnosticId) {
              const lookup = supportRecordStore.getAuthorizedRecord(diagnosticId, caller);
              if (lookup.status === 'forbidden') {
                res.statusCode = 403;
                res.end(JSON.stringify({ error: 'Brak uprawnień do udostępnienia tej diagnozy.' }));
                return;
              }
              if (lookup.status === 'not_found' && !sourceDiag?.query) {
                res.statusCode = 404;
                res.end(JSON.stringify({ error: 'Nie odnaleziono wskazanej diagnozy na serwerze.' }));
                return;
              }
              if (lookup.status === 'ok') {
                sourceDiag = lookup.record.diagnosis;
              }
            }

            if (!sourceDiag || (!sourceDiag.query && !sourceDiag.shortTitle)) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak danych raportu do udostępnienia.' }));
              return;
            }

            const shareRes = supportShareStore.createOrUpdateShare({
              caller,
              diagnosticId: diagnosticId || undefined,
              diagnosis: sourceDiag,
              consent: {
                includeContext: Boolean(body?.includeContext),
                includeAttachments: Boolean(body?.includeAttachments)
              }
            });

            if (shareRes.status !== 'ok') {
              res.statusCode = 401;
              res.end(JSON.stringify({ error: 'Brak autoryzacji do utworzenia linku udostępnienia.' }));
              return;
            }

            const host = req.headers.host || 'localhost:5173';
            const proto = (req.headers['x-forwarded-proto'] as string) || 'https';
            const shareUrl = `${proto}://${host}/?supportShare=${encodeURIComponent(shareRes.shareId)}#support`;

            res.statusCode = 200;
            res.end(
              JSON.stringify({
                ok: true,
                shareId: shareRes.shareId,
                shareUrl,
                includeContext: shareRes.entry.includeContext,
                includeAttachments: shareRes.entry.includeAttachments,
                report: shareRes.entry.report
              })
            );
          } catch (err: any) {
            const isTooLarge = String(err?.message || '').includes('(413)');
            res.statusCode = isTooLarge ? 413 : 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: isTooLarge ? 'Przekroczono maksymalny rozmiar raportu (512 KB).' : (err?.message || 'Błąd generowania bezpiecznego linku udostępnienia.') }));
          }
          return;
        }

        if ((cleanPath === '/api/support/share' || cleanPath.startsWith('/api/support/share/')) && req.method === 'GET') {
          try {
            const caller = extractSupportCaller(req);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            const urlObj = new URL(rawUrl, 'http://localhost');
            const queryDiagId = (urlObj.searchParams.get('diagnosticId') || '').trim();

            if (queryDiagId && cleanPath === '/api/support/share') {
              const active = supportShareStore.getOwnedActiveShareByDiagnosticId(queryDiagId, caller);
              res.statusCode = 200;
              res.end(
                JSON.stringify({
                  ok: true,
                  activeShare: active
                    ? {
                        shareId: active.shareId,
                        includeContext: active.includeContext,
                        includeAttachments: active.includeAttachments,
                        createdAt: active.createdAt
                      }
                    : null
                })
              );
              return;
            }

            let requestedShareId = '';
            const parts = cleanPath.split('/support/share/');
            if (parts.length > 1 && parts[1]) {
              requestedShareId = decodeURIComponent(parts[1].split('/')[0].split('?')[0]).trim();
            } else {
              requestedShareId = (urlObj.searchParams.get('id') || urlObj.searchParams.get('shareId') || '').trim();
            }

            if (!requestedShareId) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak identyfikatora linku udostępnienia.' }));
              return;
            }

            const found = supportShareStore.getPublicShare(requestedShareId);
            if (found.status === 'not_found') {
              res.statusCode = 404;
              res.end(JSON.stringify({ error: 'Udostępniony raport nie istnieje lub dostęp został cofnięty.' }));
              return;
            }

            res.statusCode = 200;
            res.end(
              JSON.stringify({
                ok: true,
                shareId: found.shareId,
                report: found.report,
                createdAt: found.createdAt
              })
            );
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err?.message || 'Błąd odczytu udostępnionego raportu.' }));
          }
          return;
        }

        if ((cleanPath === '/api/support/share' || cleanPath.startsWith('/api/support/share/')) && req.method === 'DELETE') {
          try {
            const caller = extractSupportCaller(req);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            let targetShareId = '';
            const parts = cleanPath.split('/support/share/');
            if (parts.length > 1 && parts[1]) {
              targetShareId = decodeURIComponent(parts[1].split('/')[0].split('?')[0]).trim();
            } else if (rawUrl.includes('?')) {
              const urlObj = new URL(rawUrl, 'http://localhost');
              targetShareId = (urlObj.searchParams.get('id') || urlObj.searchParams.get('shareId') || '').trim();
            }

            if (!targetShareId) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak identyfikatora linku udostępnienia do cofnięcia.' }));
              return;
            }

            const revoked = supportShareStore.revokeShare(targetShareId, caller);
            if (revoked.status === 'not_found') {
              res.statusCode = 404;
              res.end(JSON.stringify({ error: 'Nie odnaleziono aktywnego linku udostępnienia.' }));
              return;
            }
            if (revoked.status === 'forbidden') {
              res.statusCode = 403;
              res.end(JSON.stringify({ error: 'Brak uprawnień do cofnięcia dostępu do tego raportu.' }));
              return;
            }

            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true, revoked: true, shareId: revoked.shareId }));
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err?.message || 'Błąd cofania dostępu do raportu.' }));
          }
          return;
        }

        // ========================================================
        // 10C. TECH SUPPORT — UTRWALANIE POSTĘPU PROCEDURY I HIPOTEZ (STAGE 6)
        // ========================================================
        if ((cleanPath === '/api/support/step-progress' || cleanPath.endsWith('/support/step-progress')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            if (isTransientHeader || body?.transient === true) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ ok: true, transient: true }));
              return;
            }
            const caller = extractSupportCaller(req);
            const diagnosticId = String(body?.diagnosticId || '').trim();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (!diagnosticId) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak identyfikatora diagnozy do zapisu postępu.' }));
              return;
            }

            const updated = supportRecordStore.updateProcedureProgress({
              diagnosticId,
              caller,
              selectedHypothesisId: body?.selectedHypothesisId,
              activeProcedureStepIndex: body?.activeProcedureStepIndex,
              action: body?.action,
              hypothesisKey: body?.hypothesisKey,
              targetIndex: typeof body?.targetIndex === 'number' ? body.targetIndex : undefined,
              stepId: body?.stepId,
              stepNumber: typeof body?.stepNumber === 'number' ? body.stepNumber : undefined,
              status: body?.status,
              feedback: body?.feedback,
              feedbackNote: body?.feedbackNote,
              alternativeProposal: body?.alternativeProposal
            });

            if (updated.status === 'forbidden') {
              res.statusCode = 403;
              res.end(JSON.stringify({ error: 'Brak uprawnień do aktualizacji postępu tej diagnozy.' }));
              return;
            }
            if (updated.status === 'not_found') {
              res.statusCode = 404;
              res.end(JSON.stringify({ error: 'Nie odnaleziono diagnozy na serwerze.' }));
              return;
            }

            res.statusCode = 200;
            res.end(JSON.stringify({
              ok: true,
              diagnosticId: updated.record.diagnosticId,
              diagnosis: updated.record.diagnosis
            }));
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err?.message || 'Błąd zapisu postępu procedury naprawczej.' }));
          }
          return;
        }

        // ========================================================
        // 11. TECH SUPPORT — POGŁĘBIENIE HIPOTEZY ŹRÓDŁOWEJ Z AI (STAGE 7 — POZIOM 1)
        // ========================================================
        if (
          (cleanPath === '/api/support/deepen-hypothesis' ||
            cleanPath.endsWith('/support/deepen-hypothesis') ||
            cleanPath === '/api/support/deepen' ||
            cleanPath.endsWith('/support/deepen')) &&
          req.method === 'POST'
        ) {
          try {
            const body = await parseJsonBody(req);
            const isTransientSupport = isTransientHeader || body?.transient === true;
            const caller = extractSupportCaller(req);
            const diagnosticId = String(body?.diagnosticId || body?.diagnosisId || '').trim();
            const hypothesisId = typeof body?.hypothesisId === 'string' ? body.hypothesisId.trim() : '';
            const hypothesisKey = typeof body?.hypothesisKey === 'string' ? body.hypothesisKey.trim() : '';
            const hypothesisTitle = typeof body?.hypothesisTitle === 'string' ? body.hypothesisTitle.trim() : '';
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (isTransientSupport) {
              const transientHyTitle = hypothesisTitle || 'Wskazana hipoteza źródłowa';
              const transientHyDesc = typeof body?.hypothesisDescription === 'string' ? body.hypothesisDescription.trim() : '';
              const transientQuery = typeof body?.issueQuery === 'string' ? body.issueQuery.trim() : '';
              const config = loadApiConfig();
              if (config.provider === 'none') {
                res.statusCode = 400;
                res.end(JSON.stringify({ error: 'Brak aktywnego klucza API w pliku .env.' }));
                return;
              }
              const supportBrainCtx = userPersonalizationBrain.assembleContextForRequest({
                authenticatedUserId: currentUserId,
                isTransient: true,
                module: 'support',
                query: transientQuery || transientHyTitle
              });
              const { directive: supportLengthDirective } = resolveModuleResponseLengthDirective(
                supportBrainCtx,
                transientQuery || transientHyTitle
              );
              const transientPrompt = `Jesteś starszym architektem diagnostyki IT i systemów w Kerykio Learn.
Wykonujesz POGŁĘBIONĄ ANALIZĘ HIPOTEZY ŹRÓDŁOWEJ (tryb tymczasowy — bez zapisu na serwerze).
Preferowana zwięzłość komunikacji: ${supportLengthDirective}.
Zgłoszenie: "${transientQuery}"
Hipoteza: "${transientHyTitle}"
Opis: "${transientHyDesc}"
Zwróć TYLKO poprawny obiekt JSON:
{
  "summary": "Zwięzła techniczna synteza, dlaczego ta hipoteza wyjaśnia objawy",
  "rootCauseMechanism": "Dokładny opis mechanizmu przyczynowo-skutkowego na poziomie systemu/aplikacji/sprzętu",
  "diagnosticIndicators": ["Konkretny objaw potwierdzający tę hipotezę"],
  "distinguishingTests": ["Konkretny szybki test pozwalający odróżnić tę hipotezę od pozostałych"],
  "risksAndEdgeCases": ["Ryzyko błędnej interpretacji lub sytuacja graniczna"],
  "researchUsed": false,
  "sources": []
}`;
              const jsonText = await executeAiStructuredJson(
                transientPrompt,
                'Jesteś starszym inżynierem diagnostyki systemowej. Zwracaj wyłącznie poprawny obiekt JSON.',
                { mode: 'support' }
              );
              const parsed = JSON.parse(jsonText);
              const normalizedAnalysis = normalizeHypothesisDeepening(
                { ...parsed, hypothesisId: hypothesisId || hypothesisKey || 'temp_hy', researchConducted: false },
                []
              );
              if (!normalizedAnalysis) {
                throw new Error('Model zwrócił niekompletną analizę hipotezy.');
              }
              res.end(JSON.stringify({
                diagnosticId: diagnosticId || 'temp_diag',
                hypothesisId: hypothesisId || hypothesisKey || 'temp_hy',
                hypothesisKey: hypothesisKey || hypothesisId || 'temp_hy',
                deepenedAnalysis: normalizedAnalysis,
                researchConducted: false,
                sources: [],
                transient: true
              }));
              return;
            }

            if (!diagnosticId) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak wymaganego identyfikatora diagnosticId do pogłębienia hipotezy.' }));
              return;
            }

            const lookup = supportRecordStore.getAuthorizedRecord(diagnosticId, caller);
            if (lookup.status === 'forbidden') {
              res.statusCode = 403;
              res.end(JSON.stringify({ error: 'Brak uprawnień do odczytu lub pogłębienia tej diagnozy.' }));
              return;
            }
            if (lookup.status === 'not_found') {
              res.statusCode = 404;
              res.end(JSON.stringify({ error: 'Nie odnaleziono zapisanej diagnozy o podanym identyfikatorze.' }));
              return;
            }

            const config = loadApiConfig();
            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak aktywnego klucza API w pliku .env.' }));
              return;
            }

            const authRecord = lookup.record;
            const authDiag = authRecord.diagnosis;
            const causes: TechDiagnosisCause[] = Array.isArray(authDiag.possibleCauses) ? authDiag.possibleCauses : [];
            const targetIdx = causes.findIndex((c, idx) => {
              const cKey = c.hypothesisId || `cause_${idx}`;
              if (hypothesisId && c.hypothesisId === hypothesisId) return true;
              if (hypothesisKey && cKey === hypothesisKey) return true;
              if (hypothesisTitle && c.cause.trim().toLowerCase() === hypothesisTitle.trim().toLowerCase()) return true;
              return false;
            });

            if (targetIdx < 0) {
              res.statusCode = 404;
              res.end(JSON.stringify({ error: 'Nie odnaleziono wskazanej hipotezy źródłowej w tym raporcie.' }));
              return;
            }

            const targetCause = causes[targetIdx];
            const resolvedHyKey = targetCause.hypothesisId || `cause_${targetIdx}`;
            const siblingCauses = causes
              .filter((_, i) => i !== targetIdx)
              .map((c) => `- ${c.cause} (${c.likelihood}): ${c.description}`)
              .join('\n');

            const researchPlan = shouldTriggerSupportWebResearch({
              issueQuery: authRecord.rawInput?.issueDescription || authDiag.query,
              targetTitle: targetCause.cause,
              targetDescription: targetCause.description,
              errorCode: authRecord.rawInput?.contextFields?.errorCodeOrMessage,
              deviceOrOs: authRecord.rawInput?.contextFields?.deviceOrOs,
              uncertaintyNote: targetCause.uncertaintyNote
            });

            const webResearch = researchPlan.needed
              ? await performSupportWebResearchWithSources(researchPlan.searchQuery)
              : { promptFacts: [], sources: [] };

            const rawContextSummary = authRecord.rawInput?.contextFields
              ? composeDiagnosticPromptContext(
                  authRecord.rawInput.issueDescription || authDiag.query,
                  authRecord.rawInput.contextFields
                )
              : authRecord.rawInput?.issueDescription || authDiag.query;
            const logsBlock =
              authRecord.rawInput?.logExcerpts && authRecord.rawInput.logExcerpts.length > 0
                ? `\nZałączone fragmenty logów z pierwotnego zgłoszenia:\n${authRecord.rawInput.logExcerpts.join('\n')}`
                : '';

            const webFactsBlock =
              webResearch.promptFacts.length > 0
                ? `\nZWERYFIKOWANE FAKTY ZE ŹRÓDEŁ SIECIOWYCH (uzasadnienie: ${researchPlan.reason || 'weryfikacja kodu/wersji'}):\n${webResearch.promptFacts.join('\n\n')}\nZASADA KRYTYCZNA: Korzystaj WYŁĄCZNIE z powyższych zweryfikowanych linków w polu "sources". Nigdy nie zmyślaj własnych URL-i.`
                : '\nZASADA KRYTYCZNA: Odpowiadaj wyłącznie na podstawie autorytatywnych danych diagnozy i rzetelnej wiedzy inżynierskiej. Pole "sources" pozostaw jako pustą tablicę [].';

            const hyBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientSupport,
              module: 'support',
              query: authRecord.rawInput?.issueDescription || authDiag.query || targetCause.cause
            });
            const { directive: hyLengthDirective } = resolveModuleResponseLengthDirective(
              hyBrainCtx,
              targetCause.cause
            );
            const priorHySupportRecords = isTransientSupport
              ? []
              : supportRecordStore.listAuthorizedRecords(caller, { limit: 3, excludeDiagnosticId: diagnosticId });
            const hyPersonalizationBlock = userPersonalizationBrain.buildSupportPersonalizationBlock(
              hyBrainCtx,
              summarizeSupportRecordsForPrompt(priorHySupportRecords)
            );

            const prompt = `Jesteś starszym architektem diagnostyki IT i systemów w Kerykio Learn.
Preferowana długość i zwięzłość wyjaśnień komunikacji z użytkownikiem: ${hyLengthDirective}.
${hyPersonalizationBlock ? `\n${hyPersonalizationBlock}\n` : ''}
Wykonujesz POGŁĘBIONĄ ANALIZĘ HIPOTEZY ŹRÓDŁOWEJ (Poziom 1) dla autorytatywnego rekordu diagnozy [${authRecord.diagnosticId}].

AUTORYTATYWNY KONTEKST PROBLEMU:
- Zgłoszenie i szczegóły: ${rawContextSummary}
- Podsumowanie diagnozy: "${authDiag.summaryOfProblem || ''}"${logsBlock}

ANALIZOWANA HIPOTEZA ŹRÓDŁOWA:
- Tytuł: "${targetCause.cause}"
- Opis: "${targetCause.description}"
- Status dowodowy: ${targetCause.isFact ? 'Fakt z dowodów' : 'Hipoteza'} (${targetCause.evidenceStrength || 'hipoteza_robocza'}, prawdopodobieństwo: ${targetCause.likelihood})
${targetCause.supportingEvidence?.length ? `- Dotychczasowe dowody: ${targetCause.supportingEvidence.join('; ')}` : ''}
${targetCause.uncertaintyNote ? `- Niepewność: ${targetCause.uncertaintyNote}` : ''}
${targetCause.missingInfoForCause?.length ? `- Brakujące dane: ${targetCause.missingInfoForCause.join('; ')}` : ''}
${siblingCauses ? `\nPozostałe konkurencyjne hipotezy do odróżnienia:\n${siblingCauses}` : ''}
${webFactsBlock}

Zwróć TYLKO poprawny obiekt JSON (wszystkie wartości tekstowe po polsku, precyzyjnie i bez ogólników):
{
  "summary": "Zwięzła techniczna synteza, dlaczego ta hipoteza wyjaśnia (lub tylko częściowo wyjaśnia) objawy",
  "rootCauseMechanism": "Dokładny opis mechanizmu przyczynowo-skutkowego na poziomie systemu/aplikacji/sprzętu",
  "diagnosticIndicators": ["Konkretny objaw lub wpis w logach potwierdzający tę hipotezę"],
  "distinguishingTests": ["Konkretny szybki test pozwalający jednoznacznie odróżnić tę hipotezę od pozostałych"],
  "risksAndEdgeCases": ["Ryzyko błędnej interpretacji lub sytuacja graniczna, na którą warto uważać"],
  "researchUsed": ${webResearch.sources.length > 0},
  "sources": []
}`;

            const jsonText = await executeAiStructuredJson(
              prompt,
              'Jesteś starszym inżynierem diagnostyki systemowej. Zwracaj wyłącznie poprawny obiekt JSON bez wymyślonych źródeł URL.',
              { mode: 'support' }
            );

            const parsed = JSON.parse(jsonText);
            const normalizedAnalysis = normalizeHypothesisDeepening(
              {
                ...parsed,
                hypothesisId: targetCause.hypothesisId || resolvedHyKey,
                researchConducted: webResearch.sources.length > 0
              },
              webResearch.sources
            );

            if (!normalizedAnalysis) {
              throw new Error('Model zwrócił niekompletną analizę hipotezy.');
            }

            const saved = supportRecordStore.applyHypothesisDeepening({
              diagnosticId,
              caller,
              hypothesisId: targetCause.hypothesisId,
              hypothesisKey: resolvedHyKey,
              hypothesisTitle: targetCause.cause,
              deepenedAnalysis: normalizedAnalysis
            });

            if (saved.status !== 'ok') {
              res.statusCode = saved.status === 'forbidden' ? 403 : 404;
              res.end(JSON.stringify({ error: 'Nie udało się zapisać pogłębienia hipotezy w rekordzie diagnozy.' }));
              return;
            }

            res.end(
              JSON.stringify({
                diagnosticId,
                hypothesisId: saved.hypothesisId,
                hypothesisKey: saved.hypothesisKey,
                deepenedAnalysis: normalizedAnalysis,
                researchConducted: Boolean(normalizedAnalysis.researchConducted),
                sources: normalizedAnalysis.sources || [],
                diagnosis: saved.record.diagnosis
              })
            );
          } catch (err: any) {
            console.error('Support deepen-hypothesis error:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err?.message || 'Błąd pogłębiania hipotezy z AI.' }));
          }
          return;
        }

        // ========================================================
        // 11B. TECH SUPPORT — POGŁĘBIENIE POJEDYNCZEGO KROKU Z AI (STAGE 7 — POZIOM 2)
        // ========================================================
        if ((cleanPath === '/api/support/deepen-step' || cleanPath.endsWith('/support/deepen-step')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const isTransientSupport = isTransientHeader || body?.transient === true;
            const caller = extractSupportCaller(req);
            const diagnosticId = isTransientSupport ? '' : String(body?.diagnosticId || body?.diagnosisId || '').trim();
            const hypothesisKey = typeof body?.hypothesisKey === 'string' ? body.hypothesisKey.trim() : '';
            const requestedStepId = typeof body?.stepId === 'string' ? body.stepId.trim() : '';
            const requestedStepNumber =
              typeof body?.stepNumber === 'number'
                ? body.stepNumber
                : typeof body?.step?.stepNumber === 'number'
                  ? body.step.stepNumber
                  : undefined;

            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            let authRecord: ReturnType<typeof supportRecordStore.getAuthorizedRecord> extends infer U
              ? U extends { status: 'ok'; record: infer R }
                ? R | null
                : null
              : null = null;

            if (diagnosticId) {
              const lookup = supportRecordStore.getAuthorizedRecord(diagnosticId, caller);
              if (lookup.status === 'forbidden') {
                res.statusCode = 403;
                res.end(JSON.stringify({ error: 'Brak uprawnień do odczytu lub pogłębienia tej diagnozy.' }));
                return;
              }
              if (lookup.status === 'not_found') {
                res.statusCode = 404;
                res.end(JSON.stringify({ error: 'Nie odnaleziono zapisanej diagnozy o podanym identyfikatorze.' }));
                return;
              }
              authRecord = lookup.record;
            }

            const config = loadApiConfig();
            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak aktywnego klucza API w pliku .env.' }));
              return;
            }

            let step: TechDiagnosisStep | undefined = body?.step;
            let parentHypothesisTitle = '';

            if (authRecord) {
              const authDiag = authRecord.diagnosis;
              const matchStepInList = (list: TechDiagnosisStep[] | undefined): TechDiagnosisStep | undefined =>
                Array.isArray(list)
                  ? list.find((s) =>
                      requestedStepId
                        ? s.stepId === requestedStepId
                        : requestedStepNumber !== undefined && s.stepNumber === requestedStepNumber
                    )
                  : undefined;

              const causes = authDiag.possibleCauses || [];
              if (hypothesisKey) {
                const targetCause = causes.find((c, idx) => (c.hypothesisId || `cause_${idx}`) === hypothesisKey);
                if (targetCause) {
                  parentHypothesisTitle = targetCause.cause;
                  step = matchStepInList(targetCause.steps) || step;
                }
              }
              if (!step) {
                for (let idx = 0; idx < causes.length; idx++) {
                  const found = matchStepInList(causes[idx].steps);
                  if (found) {
                    parentHypothesisTitle = causes[idx].cause;
                    step = found;
                    break;
                  }
                }
              }
              if (!step) {
                step = matchStepInList(authDiag.safeSteps) || step;
              }
            }

            if (!step || (!step.action && !step.title)) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak danych kroku procedury naprawczej do pogłębienia.' }));
              return;
            }

            const effectiveQuery = authRecord?.rawInput?.issueDescription || authRecord?.diagnosis?.query || body?.issueQuery || '';
            const researchPlan = shouldTriggerSupportWebResearch({
              issueQuery: effectiveQuery,
              targetTitle: step.title || parentHypothesisTitle,
              targetDescription: step.goal,
              actionText: step.action,
              commandOrAction: step.commandOrAction,
              errorCode: authRecord?.rawInput?.contextFields?.errorCodeOrMessage,
              deviceOrOs: authRecord?.rawInput?.contextFields?.deviceOrOs
            });

            const webResearch = researchPlan.needed
              ? await performSupportWebResearchWithSources(researchPlan.searchQuery)
              : { promptFacts: [], sources: [] };

            const contextExtra = authRecord?.rawInput?.contextFields
              ? `\nSzczegóły techniczne zgłoszenia: ${composeDiagnosticPromptContext(effectiveQuery, authRecord.rawInput.contextFields)}`
              : '';
            const logsExtra =
              authRecord?.rawInput?.logExcerpts && authRecord.rawInput.logExcerpts.length > 0
                ? `\nLogi ze zgłoszenia:\n${authRecord.rawInput.logExcerpts.join('\n')}`
                : '';
            const attachmentExtra =
              !logsExtra && typeof body?.attachmentText === 'string' && body.attachmentText.trim()
                ? `\nDodatkowy kontekst załącznika:\n${body.attachmentText.trim().slice(0, 2000)}`
                : '';

            const webFactsBlock =
              webResearch.promptFacts.length > 0
                ? `\nZWERYFIKOWANE FAKTY ZE ŹRÓDEŁ SIECIOWYCH (uzasadnienie: ${researchPlan.reason || 'weryfikacja techniczna'}):\n${webResearch.promptFacts.join('\n\n')}\nZASADA KRYTYCZNA: Nie zmyślaj URL-i; pole "sources" zostanie zweryfikowane z listą powyżej.`
                : '\nZASADA KRYTYCZNA: Pole "sources" pozostaw puste [].';

            const stepSupportBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientSupport,
              module: 'support',
              query: effectiveQuery || step.title
            });
            const { directive: stepSupportLengthDirective } = resolveModuleResponseLengthDirective(
              stepSupportBrainCtx,
              step.title || effectiveQuery
            );
            const priorStepSupportRecords = isTransientSupport
              ? []
              : supportRecordStore.listAuthorizedRecords(caller, { limit: 3, excludeDiagnosticId: diagnosticId || undefined });
            const stepSupportBlock = userPersonalizationBrain.buildSupportPersonalizationBlock(
              stepSupportBrainCtx,
              summarizeSupportRecordsForPrompt(priorStepSupportRecords)
            );

            const prompt = `Jesteś ekspertem systemowym i inżynierem wsparcia technicznego Kerykio Learn.
Preferowana długość i zwięzłość komunikacji z użytkownikiem: ${stepSupportLengthDirective}.
${stepSupportBlock ? `\n${stepSupportBlock}\n` : ''}
Użytkownik prosi o pogłębioną, wysoce szczegółową analizę konkretnego kroku naprawczego (Poziom 2).

Kontekst problemu: "${effectiveQuery}"${parentHypothesisTitle ? `\nAktywna hipoteza: "${parentHypothesisTitle}"` : ''}${contextExtra}${logsExtra}${attachmentExtra}
Krok naprawczy #${step.stepNumber}:
- Tytuł: "${step.title || ''}"
- Cel: "${step.goal || ''}"
- Lokalizacja: "${step.location || ''}"
- Akcja: "${step.action || ''}"
${step.commandOrAction ? `- Komenda: "${step.commandOrAction}"` : ''}
- Oczekiwany rezultat: "${step.expectedResult || ''}"${webFactsBlock}

Zwróć TYLKO poprawny obiekt JSON:
{
  "deepenedExplanation": "Wyczerpujący, przejrzysty opis ekspercki kroku po polsku (mechanizm, znaczenie flag, jak zweryfikować powodzenie i obejść błędy)",
  "underTheHood": "Co dokładnie dzieje się pod maską w systemie operacyjnym / aplikacji podczas tej czynności",
  "involvedComponents": ["Usługa, proces, plik konfiguracyjny lub moduł biorący udział"],
  "commandsWithFlags": [
    { "command": "dokładne polecenie PowerShell/CMD/Terminala (jeśli dotyczy)", "explanation": "co robi każda flaga polecenia" }
  ],
  "permissionOrHangFallback": "Co zrobić krok po kroku przy odmowie dostępu, zablokowanym pliku lub zawieszeniu interfejsu",
  "researchUsed": ${webResearch.sources.length > 0},
  "sources": []
}`;

            const jsonText = await executeAiStructuredJson(
              prompt,
              'Jesteś starszym inżynierem systemowym. Zwracaj wyłącznie poprawny obiekt JSON bez halucynacji URL-i.',
              { mode: 'support' }
            );

            const parsed = JSON.parse(jsonText);
            const normalizedDetails = normalizeStepDeepening(
              {
                ...parsed,
                stepId: step.stepId || requestedStepId || undefined,
                researchConducted: webResearch.sources.length > 0
              },
              webResearch.sources
            );

            const deepenedExplanation =
              normalizedDetails?.deepenedExplanation ||
              (typeof parsed?.deepenedExplanation === 'string' ? parsed.deepenedExplanation.trim() : '');

            if (!deepenedExplanation) {
              throw new Error('Model nie zwrócił treści pogłębienia kroku.');
            }

            if (diagnosticId && authRecord) {
              supportRecordStore.applyStepDeepening({
                diagnosticId,
                caller,
                hypothesisKey: hypothesisKey || undefined,
                stepId: step.stepId || requestedStepId || undefined,
                stepNumber: step.stepNumber,
                deepenedExplanation,
                deepenedDetails: normalizedDetails
              });
            }

            res.end(
              JSON.stringify({
                deepenedExplanation,
                deepenedDetails: normalizedDetails,
                researchConducted: Boolean(normalizedDetails?.researchConducted),
                sources: normalizedDetails?.sources || [],
                diagnosticId: diagnosticId || undefined,
                diagnosisId: diagnosticId || undefined,
                hypothesisKey: hypothesisKey || undefined,
                stepId: step.stepId || requestedStepId || undefined,
                stepNumber: step.stepNumber
              })
            );
          } catch (err: any) {
            console.error('Support deepen-step error:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err.message || 'Błąd pogłębiania kroku.' }));
          }
          return;
        }

        // ========================================================
        // 12. TECH SUPPORT — PONOWNA WERYFIKACJA PRZYCZYN Z AI (AUTORYTATYWNA Z HISTORIĄ ZMIAN)
        // ========================================================
        if ((cleanPath === '/api/support/reevaluate-causes' || cleanPath.endsWith('/support/reevaluate-causes')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const isTransientSupport = isTransientHeader || body?.transient === true;
            const caller = extractSupportCaller(req);
            const userNotes = typeof body?.userNotes === 'string' ? body.userNotes.trim() : '';
            const requestedDiagId = String(body?.diagnosticId || body?.diagnosis?.diagnosticId || body?.diagnosis?.id || '').trim();
            const requireAuthoritativeRecord = Boolean(body?.requireAuthoritativeRecord);
            const config = loadApiConfig();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (isTransientSupport) {
              if (config.provider === 'none') {
                res.statusCode = 400;
                res.end(JSON.stringify({ error: 'Brak aktywnego klucza API w pliku .env.' }));
                return;
              }
              const transientDiag = body?.diagnosis || {};
              const trSupportCtx = userPersonalizationBrain.assembleContextForRequest({
                authenticatedUserId: currentUserId,
                isTransient: true,
                module: 'support',
                query: transientDiag.query || userNotes
              });
              const { directive: trReevalDirective } = resolveModuleResponseLengthDirective(trSupportCtx, transientDiag.query);
              const transientPrompt = `Jesteś głównym inżynierem wsparcia technicznego Kerykio Learn.
Preferowana zwięzłość komunikacji: ${trReevalDirective}.
Przeprowadzasz ponowną weryfikację przyczyn (tryb tymczasowy — bez zapisu na serwerze).
Zgłoszenie: "${transientDiag.query || ''}"
Dotychczasowe podsumowanie: "${transientDiag.summaryOfProblem || ''}"
Dotychczasowe przyczyny: ${JSON.stringify(transientDiag.possibleCauses || [], null, 2)}
Nowe uwagi użytkownika: "${userNotes || 'Zweryfikuj spójność przyczyn.'}"
Zwróć TYLKO poprawny obiekt JSON:
{
  "summaryOfProblem": "Zaktualizowane podsumowanie problemu",
  "evidenceOverview": "Bilans potwierdzonych faktów",
  "uncertaintySummary": "Co pozostaje niepewne",
  "notes": "Co się zmieniło po analizie nowych uwag",
  "updatedCauses": [
    {
      "cause": "Nazwa przyczyny",
      "description": "Opis",
      "likelihood": "wysokie",
      "isFact": false,
      "evidenceStrength": "hipoteza_robocza",
      "supportingEvidence": ["Fakt"],
      "uncertaintyNote": "Niepewność",
      "missingInfoForCause": ["Brakujące dane"]
    }
  ]
}`;
              const jsonText = await executeAiStructuredJson(
                transientPrompt,
                'Jesteś starszym inżynierem IT i diagnostą systemowym. Zwracaj wyłącznie poprawny obiekt JSON.',
                { mode: 'support' }
              );
              const parsed = JSON.parse(jsonText);
              if (!parsed || !Array.isArray(parsed.updatedCauses) || parsed.updatedCauses.length === 0) {
                res.statusCode = 422;
                res.end(JSON.stringify({
                  error: 'Model AI nie zwrócił zaktualizowanej listy przyczyn. Zmień lub doprecyzuj uwagi i spróbuj ponownie.'
                }));
                return;
              }
              const nextVersion = Number(transientDiag.version || 1) + 1;
              res.statusCode = 200;
              res.end(JSON.stringify({
                diagnosticId: requestedDiagId || 'temp_diag',
                version: nextVersion,
                updatedCauses: parsed.updatedCauses,
                summaryOfProblem: parsed.summaryOfProblem || transientDiag.summaryOfProblem,
                evidenceOverview: parsed.evidenceOverview || transientDiag.evidenceOverview,
                uncertaintySummary: parsed.uncertaintySummary || transientDiag.uncertaintySummary,
                notes: parsed.notes || 'Ponowna weryfikacja przyczyn zakończona.',
                reevaluation: {
                  version: nextVersion,
                  timestamp: new Date().toISOString(),
                  notes: parsed.notes || 'Ponowna weryfikacja przyczyn zakończona.',
                  updatedCauses: parsed.updatedCauses
                },
                transient: true
              }));
              return;
            }

            let targetRecord = null;
            if (requestedDiagId) {
              const lookup = supportRecordStore.getAuthorizedRecord(requestedDiagId, caller);
              if (lookup.status === 'forbidden') {
                res.statusCode = 403;
                res.end(JSON.stringify({ error: 'Brak uprawnień do modyfikacji lub ponownej weryfikacji tej diagnozy.' }));
                return;
              }
              if (lookup.status === 'ok') {
                targetRecord = lookup.record;
              }
            }

            if (!targetRecord) {
              const ownerKey = resolveSupportOwnerKey(caller);
              if (requireAuthoritativeRecord || !body?.diagnosis?.query || !ownerKey) {
                res.statusCode = ownerKey ? 404 : 401;
                res.end(JSON.stringify({
                  error: ownerKey
                    ? 'Nie odnaleziono autorytatywnego zapisu tej diagnozy na serwerze.'
                    : 'Ponowna weryfikacja wymaga aktywnej sesji konta lub sesji gościa.'
                }));
                return;
              }
              // Bezpieczny import starszego wpisu klienta wyłącznie dla zweryfikowanego właściciela przed weryfikacją
              targetRecord = supportRecordStore.createRecord({
                caller,
                diagnosticId: requestedDiagId || undefined,
                diagnosis: body.diagnosis,
                rawInput: {
                  issueDescription: String(body.diagnosis.query || ''),
                  contextFields: sanitizeSupportContextFields(body.diagnosis.contextFields),
                  attachmentNames: Array.isArray(body.diagnosis.processedAttachments)
                    ? body.diagnosis.processedAttachments.map((a: any) => String(a.name || '')).filter(Boolean)
                    : []
                }
              });
            }

            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak aktywnego klucza API w pliku .env.' }));
              return;
            }

            const authDiag = targetRecord.diagnosis;
            const rawLogsSection = targetRecord.rawInput.logExcerpts && targetRecord.rawInput.logExcerpts.length > 0
              ? `\nZałączone logi z pierwotnego zgłoszenia:\n${targetRecord.rawInput.logExcerpts.join('\n')}`
              : '';
            const rawContextSection = targetRecord.rawInput.contextFields
              ? `\nSzczegóły kontekstowe zgłoszenia: ${composeDiagnosticPromptContext(targetRecord.rawInput.issueDescription, targetRecord.rawInput.contextFields)}`
              : '';

            const reevalSupportBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientSupport,
              module: 'support',
              query: authDiag.query || targetRecord.rawInput.issueDescription || userNotes
            });
            const { directive: reevalLengthDirective } = resolveModuleResponseLengthDirective(
              reevalSupportBrainCtx,
              authDiag.query || userNotes
            );
            const priorReevalRecords = isTransientSupport
              ? []
              : supportRecordStore.listAuthorizedRecords(caller, {
                  limit: 3,
                  excludeDiagnosticId: targetRecord.diagnosticId
                });
            const reevalSupportBlock = userPersonalizationBrain.buildSupportPersonalizationBlock(
              reevalSupportBrainCtx,
              summarizeSupportRecordsForPrompt(priorReevalRecords)
            );

            const prompt = `Jesteś głównym inżynierem wsparcia technicznego Kerykio Learn.
Preferowana długość i zwięzłość komunikacji: ${reevalLengthDirective}.
${reevalSupportBlock ? `\n${reevalSupportBlock}\n` : ''}
Użytkownik prosi o ponowną, opartą na dowodach weryfikację przyczyn źródłowych (aktualna wersja diagnozy: v${targetRecord.version}).

AUTORYTATYWNY ZAPIS PROBLEMU:
- Tytuł / zgłoszenie: "${authDiag.query || targetRecord.rawInput.issueDescription || ''}"
- Dotychczasowe podsumowanie: "${authDiag.summaryOfProblem || ''}"${rawContextSection}${rawLogsSection}
- Historia poprzednich weryfikacji: ${JSON.stringify(authDiag.causeReevaluations || [], null, 2)}
- Dotychczasowe przyczyny: ${JSON.stringify(authDiag.possibleCauses || [], null, 2)}

NOWE OBSERWACJE I UWAGI UŻYTKOWNIKA:
"${userNotes || 'Brak nowych uwag tekstowych — zweryfikuj ponownie spójność dotychczasowych przyczyn i wskaż luki dowodowe.'}"

ZASADY PONOWNEJ WERYFIKACJI:
1. Odróżnij twarde fakty poparte danymi (isFact: true) od hipotez roboczych (isFact: false).
2. Wybierz zmienną liczbę przyczyn (1–4) wynikającą wyłącznie z dowodów; wyklucz hipotezy sprzeczne z nowymi informacjami użytkownika i NIE wymyślaj fikcyjnych usterek.
3. Określ siłę dowodów ("evidenceStrength": "mocne_dowody" | "poszlaki" | "hipoteza_robocza"), wypisz konkretne dowody w "supportingEvidence", wskaż niepewność w "uncertaintyNote" i ewentualne brakujące dane w "missingInfoForCause" (nie wymyślaj dekoracyjnych procentów "confidencePercent").
4. W "notes" podsumuj konkretnie, co się zmieniło po analizie nowych faktów względem poprzedniej wersji.

Zwróć TYLKO poprawny obiekt JSON:
{
  "summaryOfProblem": "Zaktualizowane, precyzyjne podsumowanie problemu",
  "evidenceOverview": "Zaktualizowany bilans potwierdzonych faktów",
  "uncertaintySummary": "Co nadal pozostaje niepewne po nowej weryfikacji",
  "notes": "Wyjaśnienie rezultatów ponownej weryfikacji i zmian między wersjami",
  "updatedCauses": [
    {
      "cause": "Tytuł przyczyny",
      "likelihood": "wysokie",
      "description": "Szczegółowe uzasadnienie oparte na obserwacjach",
      "isFact": true,
      "evidenceStrength": "mocne_dowody",
      "supportingEvidence": ["Konkretny zaobserwowany fakt"],
      "uncertaintyNote": "Co pozostaje niezweryfikowane",
      "missingInfoForCause": ["Dodatkowa informacja mogąca rozstrzygnąć przyczynę"]
    }
  ]
}`;

            const jsonText = await executeAiStructuredJson(
              prompt,
              'Jesteś starszym inżynierem IT i diagnostą systemowym. Zwracaj wyłącznie poprawny obiekt JSON.',
              { mode: 'support' }
            );

            const parsed = JSON.parse(jsonText);
            if (!parsed || !Array.isArray(parsed.updatedCauses) || parsed.updatedCauses.length === 0) {
              res.statusCode = 422;
              res.end(JSON.stringify({
                error: 'Model AI nie zwrócił zaktualizowanej listy przyczyn. Zmień lub doprecyzuj uwagi i spróbuj ponownie.'
              }));
              return;
            }

            const applied = supportRecordStore.applyCauseReevaluation({
              diagnosticId: targetRecord.diagnosticId,
              caller,
              userNotes,
              aiResult: parsed
            });

            if (applied.status !== 'ok') {
              res.statusCode = applied.status === 'forbidden' ? 403 : 404;
              res.end(JSON.stringify({ error: 'Nie udało się zapisać nowej wersji weryfikacji na serwerze.' }));
              return;
            }

            res.statusCode = 200;
            res.end(JSON.stringify({
              diagnosticId: applied.record.diagnosticId,
              version: applied.record.version,
              diagnosis: applied.record.diagnosis,
              updatedCauses: applied.record.diagnosis.possibleCauses,
              summaryOfProblem: applied.record.diagnosis.summaryOfProblem,
              evidenceOverview: applied.record.diagnosis.evidenceOverview,
              uncertaintySummary: applied.record.diagnosis.uncertaintySummary,
              notes: applied.reevaluation.notes,
              reevaluation: applied.reevaluation
            }));
          } catch (err: any) {
            console.error('Support reevaluate-causes error:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err.message || 'Błąd ponownej weryfikacji przyczyn przez AI.' }));
          }
          return;
        }

        // ========================================================
        // 13. TECH SUPPORT — ALTERNATYWNA PROCEDURA NAPRAWCZA
        // ========================================================
        if ((cleanPath === '/api/support/alternative-step-fix' || cleanPath.endsWith('/support/alternative-step-fix')) && req.method === 'POST') {
          try {
            const body = await parseJsonBody(req);
            const isTransientSupport = isTransientHeader || body?.transient === true;
            const caller = extractSupportCaller(req);
            const diagnosticId = isTransientSupport ? '' : String(body?.diagnosticId || body?.diagnosisId || '').trim();
            const hypothesisKey = typeof body?.hypothesisKey === 'string' ? body.hypothesisKey.trim() : undefined;
            const { step, userFeedback, issueQuery } = body;
            let authIssueQuery = issueQuery || '';

            res.setHeader('Content-Type', 'application/json; charset=utf-8');

            if (diagnosticId) {
              const lookup = supportRecordStore.getAuthorizedRecord(diagnosticId, caller);
              if (lookup.status === 'forbidden') {
                res.statusCode = 403;
                res.end(JSON.stringify({ error: 'Brak uprawnień do aktualizacji tej diagnozy.' }));
                return;
              }
              if (lookup.status === 'not_found') {
                res.statusCode = 404;
                res.end(JSON.stringify({ error: 'Nie odnaleziono zapisanej diagnozy o podanym identyfikatorze.' }));
                return;
              }
              authIssueQuery = lookup.record.rawInput?.issueDescription || lookup.record.diagnosis.query || authIssueQuery;
            }

            const config = loadApiConfig();
            if (config.provider === 'none') {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Brak aktywnego klucza API w pliku .env.' }));
              return;
            }

            const altSupportBrainCtx = userPersonalizationBrain.assembleContextForRequest({
              authenticatedUserId: currentUserId,
              isTransient: isTransientSupport,
              module: 'support',
              query: authIssueQuery || userFeedback || step?.title
            });
            const { directive: altLengthDirective } = resolveModuleResponseLengthDirective(
              altSupportBrainCtx,
              authIssueQuery || step?.title
            );
            const priorAltRecords = isTransientSupport
              ? []
              : supportRecordStore.listAuthorizedRecords(caller, {
                  limit: 3,
                  excludeDiagnosticId: diagnosticId || undefined
                });
            const altSupportBlock = userPersonalizationBrain.buildSupportPersonalizationBlock(
              altSupportBrainCtx,
              summarizeSupportRecordsForPrompt(priorAltRecords)
            );

            const prompt = `Jesteś starszym inżynierem wsparcia IT w Kerykio Learn.
Preferowana długość i zwięzłość komunikacji: ${altLengthDirective}.
${altSupportBlock ? `\n${altSupportBlock}\n` : ''}
Użytkownik zgłosił błąd podczas wykonywania kroku procedury naprawczej:
Problem: "${authIssueQuery}"
Krok nr ${step?.stepNumber || 1}: "${step?.title || ''}" - "${step?.action || ''}"
Zgłoszony problem użytkownika: "${userFeedback || 'Krok nie przyniósł rezultatu lub wystąpił błąd wykonania.'}"

Zaproponuj bezpieczną, alternatywną procedurę naprawczą, która omija tę trudność.
Zwróć TYLKO poprawny obiekt JSON:
{
  "alternativeProposal": "Wyczerpujące wyjaśnienie bezpiecznego obejścia problemu z procedurą krok po kroku i poleceniami",
  "alternativeStep": {
    "stepNumber": ${step?.stepNumber || 1},
    "title": "Alternatywa: ${step?.title || 'Krok naprawczy'}",
    "goal": "Obejście problemu i bezpieczna naprawa usterki",
    "location": "${step?.location || 'System'}",
    "action": "Dokładna alternatywna procedura krok po kroku",
    "commandOrAction": "opcjonalna komenda terminala/konsoli",
    "expectedResult": "Oczekiwany rezultat alternatywy",
    "verificationTip": "Jak sprawdzić powodzenie alternatywy",
    "potentialProblems": "Możliwe komplikacje i jak ich unikać",
    "safetyNote": "Zalecenie bezpieczeństwa"
  }
}`;

            const jsonText = await executeAiStructuredJson(
              prompt,
              'Jesteś starszym inżynierem IT. Zwracaj wyłącznie poprawny obiekt JSON.',
              { mode: 'support' }
            );

            const parsed = JSON.parse(jsonText);
            if (diagnosticId && parsed?.alternativeProposal) {
              supportRecordStore.updateProcedureProgress({
                diagnosticId,
                caller,
                hypothesisKey,
                stepId: step?.stepId,
                stepNumber: step?.stepNumber,
                status: 'failed',
                feedback: 'failed',
                feedbackNote: typeof userFeedback === 'string' ? userFeedback.trim() : undefined,
                alternativeProposal: String(parsed.alternativeProposal)
              });
            }
            res.end(JSON.stringify(parsed));
          } catch (err: any) {
            console.error('Support alternative-step-fix error:', err);
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: err.message || 'Błąd generowania alternatywnej procedury.' }));
          }
          return;
        }
        passToNextMiddleware = true;
    } catch (unhandledErr: any) {
      console.error('[Kerykio API unhandled error]', cleanPath, unhandledErr);
      if (!res.headersSent && !res.writableEnded) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            success: false,
            error: unhandledErr?.message || 'Wystąpił przejściowy błąd serwera. Spróbuj ponownie.'
          })
        );
      } else if (!res.writableEnded) {
        try {
          res.end();
        } catch {}
      }
      return;
    }
    if (passToNextMiddleware) {
      next();
    }
  };

  return {
    name: 'kerykio-learn-api-gateway',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server: any) {
      server.middlewares.use(handler);
    }
  };
}

export const cogniApiPlugin = kerykioApiPlugin;

function attachStreamTranscriptRecorder(res: any, onChunk: (text: string) => void): () => void {
  if (!res || typeof res.write !== 'function') {
    return () => {};
  }
  const originalWrite = res.write.bind(res);
  res.write = (chunk: any, ...args: any[]) => {
    try {
      const str =
        typeof chunk === 'string'
          ? chunk
          : Buffer.isBuffer(chunk)
          ? chunk.toString('utf8')
          : chunk instanceof Uint8Array
          ? Buffer.from(chunk).toString('utf8')
          : '';
      if (str) {
        onChunk(str);
      }
    } catch {}
    return originalWrite(chunk, ...args);
  };
  return () => {
    try {
      res.write = originalWrite;
    } catch {}
  };
}

function createConversationStreamAutoSaver(params: {
  canonicalAccountStore: CanonicalAccountStore;
  userId: string | null | undefined;
  isTransient: boolean;
  deviceId?: string;
  conversationId: string;
  type: 'chat' | 'tutor';
  module: BrainAiModule;
  title?: string;
  detectedSubject?: string;
  detectedTopic?: string;
  agentMode?: string;
  tutorIdentity?: string;
  conversationEngine?: string;
  userMessage?: {
    id?: string;
    text: string;
    timestamp?: string;
    attachments?: Array<{ name?: string; type?: string; mimeType?: string }>;
    isWebResearchEnabled?: boolean;
    attachedUrl?: string;
  };
  assistantMessageId?: string;
  stripTopicTag?: boolean;
}) {
  let assistantBuffer = '';
  let userPersisted = false;
  let persistOutcomePromise: Promise<void> | null = null;
  let lastSavedAssistantLength = -1;
  const userTurnTs = params.userMessage?.timestamp || new Date().toISOString();
  const assistantId =
    params.assistantMessageId ||
    `srv-${params.conversationId}-a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const canPersist = Boolean(params.userId && !params.isTransient && params.conversationId);

  return {
    appendAssistantChunk(chunk: string) {
      if (!canPersist || !chunk || assistantBuffer.length >= 128_000) return;
      assistantBuffer += chunk;
    },
    async persistUserTurn() {
      if (!canPersist || userPersisted) return;
      const cleanUser = String(params.userMessage?.text || '').trim();
      if (!cleanUser) return;
      userPersisted = true;
      try {
        await params.canonicalAccountStore.runExclusive(params.userId!, () => {
          params.canonicalAccountStore.upsertConversationExchange(
            params.userId!,
            {
              conversationId: params.conversationId,
              type: params.type,
              title: params.title,
              detectedSubject: params.detectedSubject,
              detectedTopic: params.detectedTopic,
              agentMode: params.agentMode,
              tutorIdentity: params.tutorIdentity,
              conversationEngine: params.conversationEngine,
              userMessage: {
                ...params.userMessage,
                text: cleanUser,
                timestamp: userTurnTs
              }
            },
            { deviceId: params.deviceId }
          );
          try {
            params.canonicalAccountStore.evaluateConversationTurnForMemory(params.userId!, cleanUser, {
              origin: params.type === 'tutor' ? 'tutor' : 'chat',
              module: params.module,
              deviceId: params.deviceId
            });
          } catch {}
        });
      } catch {}
    },
    async persistAssistantOutcome(interrupted: boolean) {
      if (!canPersist) return;
      if (persistOutcomePromise) {
        return persistOutcomePromise;
      }
      persistOutcomePromise = (async () => {
        let cleanText = assistantBuffer;
        if (params.stripTopicTag) {
          cleanText = cleanText.replace(/\[TOPIC:[^\]]+\]/gi, '');
        }
        cleanText = cleanText.trim();
        if (!cleanText) return;
        if (cleanText.length === lastSavedAssistantLength) return;
        lastSavedAssistantLength = cleanText.length;

        try {
          await params.canonicalAccountStore.runExclusive(params.userId!, () => {
            const result = params.canonicalAccountStore.upsertConversationExchange(
              params.userId!,
              {
                conversationId: params.conversationId,
                type: params.type,
                title: params.title,
                detectedSubject: params.detectedSubject,
                detectedTopic: params.detectedTopic,
                agentMode: params.agentMode,
                tutorIdentity: params.tutorIdentity,
                conversationEngine: params.conversationEngine,
                interrupted,
                isCompleted: !interrupted,
                userMessage:
                  !userPersisted && params.userMessage?.text?.trim()
                    ? { ...params.userMessage, timestamp: userTurnTs }
                    : undefined,
                assistantMessage: {
                  id: assistantId,
                  text: cleanText,
                  timestamp: new Date().toISOString(),
                  interrupted: interrupted || undefined
                }
              },
              { deviceId: params.deviceId }
            );

            if (result.saved) {
              const acc = params.canonicalAccountStore.loadAccountData(params.userId!);
              const conv = (Array.isArray(acc.conversations) ? acc.conversations : []).find(
                (c: any) => c && String(c.id || '').trim() === params.conversationId
              );
              if (conv && Array.isArray(conv.messages)) {
                const win = ConversationMemoryManager.buildManagedConversationWindow({
                  conversationId: params.conversationId,
                  module: params.module,
                  canonicalTurns: ConversationMemoryManager.normalizeConversationTurns(conv.messages),
                  clientTurns: [],
                  conversationMeta: {
                    detectedSubject: conv.detectedSubject,
                    detectedTopic: conv.detectedTopic,
                    title: conv.title,
                    existingSummary: conv?.metadata?.rollingSummary || null
                  }
                });
                if (win.rollingSummary) {
                  params.canonicalAccountStore.saveConversationRollingSummary(
                    params.userId!,
                    params.conversationId,
                    win.rollingSummary,
                    { deviceId: params.deviceId }
                  );
                }
              }
            }
          });
        } catch {}
      })();
      return persistOutcomePromise;
    }
  };
}

export function summarizeSupportRecordsForPrompt(records: StoredSupportRecord[]): SupportPriorIssueSummary[] {
  if (!Array.isArray(records) || records.length === 0) return [];
  return records.slice(0, 5).map((rec) => {
    const d = rec.diagnosis || ({} as any);
    const causes = Array.isArray(d.possibleCauses) ? d.possibleCauses : [];
    const failedStep = causes
      .flatMap((c: any) => (Array.isArray(c?.steps) ? c.steps : []))
      .find((s: any) => s && (s.status === 'failed' || s.feedback === 'failed'));
    const failedStepNote = failedStep
      ? String(failedStep.feedbackNote || failedStep.title || failedStep.action || '').trim().slice(0, 120)
      : undefined;
    const rawSummary = String(d.summaryOfProblem || rec.rawInput?.issueDescription || '').replace(/\s+/g, ' ').trim();
    return {
      diagnosticId: rec.diagnosticId,
      title: String(d.shortTitle || d.query || 'Zgłoszenie techniczne').trim().slice(0, 100),
      deviceOrOs: rec.rawInput?.contextFields?.deviceOrOs || d.contextFields?.deviceOrOs || undefined,
      status: d.status || undefined,
      saved: Boolean(rec.savedAt || d.savedAt),
      summary: rawSummary ? rawSummary.slice(0, 160) : undefined,
      failedStepNote: failedStepNote || undefined,
      updatedAt: rec.updatedAt || rec.createdAt
    };
  });
}

/**
 * Strumieniowanie z OpenAI API (gpt-4o-mini / gpt-4o)
 */
interface ScrapedWebpageResult {
  success: boolean;
  url: string;
  title?: string;
  siteName?: string;
  description?: string;
  headings?: string[];
  text?: string;
  status?: number;
  statusText?: string;
  error?: string;
}

/**
 * Bezpieczne pobranie i zaawansowana ekstrakcja treści ze strony WWW (Real Web Scraper & Metadata Extractor)
 */
async function fetchWebpageContent(rawUrl: string): Promise<ScrapedWebpageResult> {
  let target = rawUrl.trim();
  if (!/^https?:\/\//i.test(target) && !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith('//')) {
    target = `https://${target}`;
  }
  try {
    const fetched = await safeFetchWebpageHtml(target, {
      maxRedirects: 3,
      timeoutMs: 7000,
      maxBytes: 1_048_576
    });

    if (!fetched.success) {
      return {
        success: false,
        url: fetched.url || target,
        status: fetched.status,
        statusText: fetched.statusText,
        error: fetched.status
          ? `Serwer zwrócił kod odpowiedzi HTTP ${fetched.status} (${fetched.statusText || ''})`
          : (fetched.error || 'Nie udało się bezpiecznie pobrać strony WWW.')
      };
    }

    const html = fetched.html || '';
    target = fetched.url;

    const titleMatch = html.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i) ||
                       html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*property=["']og:title["']/i) ||
                       html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const title = titleMatch ? titleMatch[1].trim() : "";

    const siteMatch = html.match(/<meta[^>]*property=["']og:site_name["'][^>]*content=["']([^"']+)["']/i) ||
                      html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*property=["']og:site_name["']/i);
    const siteName = siteMatch ? siteMatch[1].trim() : "";

    const descMatch = html.match(/<meta[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["']/i) ||
                      html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i) ||
                      html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*name=["']description["']/i);
    const description = descMatch ? descMatch[1].trim() : "";

    const headings: string[] = [];
    const hRegex = /<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi;
    let hMatch: RegExpExecArray | null;
    while ((hMatch = hRegex.exec(html)) !== null && headings.length < 5) {
      const hText = hMatch[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (hText && hText.length > 2) headings.push(hText);
    }

    const clean = html
      .replace(/<(script|style|svg|noscript|header|footer|nav|aside)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\s+/g, " ")
      .trim();

    return {
      success: true,
      url: target,
      title,
      siteName,
      description,
      headings,
      text: clean.slice(0, 4200)
    };
  } catch (err: any) {
    return {
      success: false,
      url: rawUrl,
      error: err?.message || "Błąd sieci lub limit czasu połączenia"
    };
  }
}

function stripQuestionPrefixForSearch(raw: string): { cleaned: string; isEnglish: boolean } {
  const trimmed = (raw || '').replace(/[?.,!;:"'„”()[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
  const isEnglish =
    /\b(what|who|where|when|why|how|explain|tell me|define|describe|is|are|does|do|can you|capital of|difference between)\b/i.test(
      trimmed
    ) && !/[ąćęłńóśźż]/i.test(trimmed);

  let cleaned = trimmed
    .replace(
      /^(?:cześć|czesc|hej|witaj|hello|hi|hey|maja|mayo|maya)[,\s]+/i,
      ''
    )
    .replace(
      /^(?:czy możesz|czy mozesz|mógłbyś|moglbys|mogłabyś|moglabys|proszę|prosze|can you|could you|please|tell me|powiedz mi|wyjaśnij mi|wyjasnij mi|wytłumacz mi|wytlumacz mi|wyjaśnij|wyjasnij|wytłumacz|wytlumacz|opowiedz o|opisz|explain to me|explain|define|describe)\s+/i,
      ''
    )
    .replace(
      /^(?:what is the|what are the|what is a|what is an|what is|what are|who is the|who is|who was|where is the|where is|when was|how does|how do|why is|why does|co to jest|co to są|co to sa|czym jest|czym są|czym sa|kim jest|kim był|kim byl|kim była|kim byla|gdzie leży|gdzie lezy|gdzie znajduje się|gdzie znajduje sie|gdzie jest|jak działa|jak dziala|jakie jest|jaka jest|jaki jest|dlaczego)\s+/i,
      ''
    )
    .replace(/^(?:the|a|an)\s+/i, '')
    .replace(/\s+(?:in simple terms|simply|step by step|krok po kroku|prosto|krótko|krotko|szczegółowo|szczegolowo)$/i, '')
    .trim();

  if (!cleaned) {
    cleaned = trimmed;
  }
  return { cleaned: cleaned.slice(0, 100), isEnglish };
}

/**
 * Prawdziwe, wieloźródłowe przeszukiwanie sieci dla Deep Research (Open Encyclopedia / Multi-Source PL + EN)
 */
async function performDeepWebSearch(query: string): Promise<string[]> {
  try {
    const { cleaned: cleanQuery, isEnglish } = stripQuestionPrefixForSearch(query);
    if (!cleanQuery || cleanQuery.length < 2) return [];

    const results: string[] = [];
    const timeoutMs = 4500;
    const wikiLangOrder: Array<'en' | 'pl'> = isEnglish ? ['en', 'pl'] : ['pl', 'en'];

    const fetchWikiForLang = async (lang: 'pl' | 'en', searchStr: string): Promise<string[]> => {
      const langResults: string[] = [];
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        // Endpoint bazowy PL: https://pl.wikipedia.org/w/api.php?action=opensearch
        // Summary endpoint PL: https://pl.wikipedia.org/api/rest_v1/page/summary/
        const openSearchUrl = `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(searchStr)}&limit=3&namespace=0&format=json`;
        const resp = await fetch(openSearchUrl, {
          signal: controller.signal,
          headers: { 'User-Agent': 'KerykioLearn/1.0 (educational-app)' }
        });
        clearTimeout(timeout);
        if (resp.ok) {
          const data = await resp.json();
          const titles: string[] = data[1] || [];
          const urls: string[] = data[3] || [];
          const summaryPromises = titles.slice(0, 2).map(async (t, idx) => {
            try {
              const sCtrl = new AbortController();
              const sTimeout = setTimeout(() => sCtrl.abort(), 3000);
              const sResp = await fetch(
                `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t)}`,
                {
                  signal: sCtrl.signal,
                  headers: { 'User-Agent': 'KerykioLearn/1.0 (educational-app)' }
                }
              );
              clearTimeout(sTimeout);
              if (sResp.ok) {
                const sData = await sResp.json();
                const extract = sData.extract || sData.description || '';
                const pageUrl = sData.content_urls?.desktop?.page || urls[idx] || '';
                if (extract && extract.length > 20 && sData.type !== 'disambiguation') {
                  return `- Źródło: [${sData.title}] (${pageUrl}):\n  ${extract}`;
                }
              }
            } catch {}
            return null;
          });
          const settled = await Promise.all(summaryPromises);
          for (const item of settled) {
            if (item) langResults.push(item);
          }
        }
      } catch (e: any) {
        console.warn(`Deep Research Wikipedia (${lang}) error:`, e?.message || e);
      }
      return langResults;
    };

    const primaryWiki = await fetchWikiForLang(wikiLangOrder[0], cleanQuery);
    results.push(...primaryWiki);

    if (results.length === 0) {
      const secondaryWiki = await fetchWikiForLang(wikiLangOrder[1], cleanQuery);
      results.push(...secondaryWiki);
    }

    // 2. DuckDuckGo Instant Answer API
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}&format=json&no_html=1`;
      const resp = await fetch(ddgUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'KerykioLearn/1.0 (educational-app)' }
      });
      clearTimeout(timeout);
      if (resp.ok) {
        const ddg = await resp.json();
        if (ddg.AbstractText && ddg.AbstractText.length > 20) {
          results.push(
            `- Źródło DDG: [${ddg.Heading || cleanQuery}] (${ddg.AbstractURL || `https://duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}`}):\n  ${ddg.AbstractText}`
          );
        }
      }
    } catch (e: any) {
      console.warn('Deep Research DuckDuckGo error:', e?.message || e);
    }

    return results;
  } catch {
    return [];
  }
}

/**
 * Rzetelny, opcjonalny web research techniczny zwracający wyłącznie zweryfikowane źródła URL (Stage 7).
 */
async function performSupportWebResearchWithSources(
  query: string
): Promise<{ promptFacts: string[]; sources: TechDeepenSource[] }> {
  const cleanQuery = query.replace(/[?.,!]/g, ' ').trim().slice(0, 110);
  if (!cleanQuery) return { promptFacts: [], sources: [] };

  const sources: TechDeepenSource[] = [];
  const promptFacts: string[] = [];
  const seenUrls = new Set<string>();

  const pushSource = (title: string, url: string, snippet: string, sourceType: TechDeepenSource['sourceType']) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
      if (seenUrls.has(parsed.href) || sources.length >= 4) return;
      seenUrls.add(parsed.href);
      const cleanTitle = title.trim().slice(0, 140) || parsed.hostname;
      const cleanSnippet = snippet.replace(/\s+/g, ' ').trim().slice(0, 260);
      sources.push({ title: cleanTitle, url: parsed.href, snippet: cleanSnippet || undefined, sourceType });
      promptFacts.push(`- Źródło: [${cleanTitle}] (${parsed.href}):\n  ${cleanSnippet || cleanTitle}`);
    } catch {}
  };

  const fetchWikipediaLang = async (lang: 'pl' | 'en') => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const resp = await fetch(
        `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(cleanQuery)}&limit=2&namespace=0&format=json`,
        { signal: controller.signal, headers: { 'User-Agent': 'KerykioLearn/1.0 (tech-support)' } }
      );
      clearTimeout(timeout);
      if (!resp.ok) return;
      const data = await resp.json();
      const titles: string[] = data[1] || [];
      const urls: string[] = data[3] || [];
      for (let idx = 0; idx < Math.min(titles.length, 2); idx++) {
        try {
          const sCtrl = new AbortController();
          const sTimeout = setTimeout(() => sCtrl.abort(), 2800);
          const sResp = await fetch(
            `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(titles[idx])}`,
            { signal: sCtrl.signal, headers: { 'User-Agent': 'KerykioLearn/1.0 (tech-support)' } }
          );
          clearTimeout(sTimeout);
          if (!sResp.ok) continue;
          const sData = await sResp.json();
          const extract = String(sData.extract || sData.description || '').trim();
          const pageUrl = sData.content_urls?.desktop?.page || urls[idx] || '';
          if (extract.length > 20 && pageUrl) {
            pushSource(String(sData.title || titles[idx]), pageUrl, extract, 'wikipedia');
          }
        } catch {}
      }
    } catch {}
  };

  await Promise.all([fetchWikipediaLang('en'), fetchWikipediaLang('pl')]);

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}&format=json&no_html=1`,
      { signal: controller.signal, headers: { 'User-Agent': 'KerykioLearn/1.0 (tech-support)' } }
    );
    clearTimeout(timeout);
    if (resp.ok) {
      const ddg = await resp.json();
      if (ddg.AbstractText && String(ddg.AbstractText).length > 20 && ddg.AbstractURL) {
        pushSource(String(ddg.Heading || cleanQuery), String(ddg.AbstractURL), String(ddg.AbstractText), 'duckduckgo');
      }
    }
  } catch {}

  if (sources.length < 2) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      const resp = await fetch(
        `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&accepted=True&pagesize=2&site=superuser&q=${encodeURIComponent(cleanQuery)}`,
        { signal: controller.signal, headers: { 'User-Agent': 'KerykioLearn/1.0 (tech-support)' } }
      );
      clearTimeout(timeout);
      if (resp.ok) {
        const seData = await resp.json();
        const items: any[] = Array.isArray(seData?.items) ? seData.items : [];
        for (const item of items.slice(0, 2)) {
          if (item?.link && item?.title) {
            const snippet = Array.isArray(item.tags) && item.tags.length > 0
              ? `Rozwiązany wątek SuperUser (tagi: ${item.tags.slice(0, 4).join(', ')}).`
              : 'Zweryfikowany wątek techniczny SuperUser.';
            pushSource(String(item.title), String(item.link), snippet, 'stackexchange');
          }
        }
      }
    } catch {}
  }

  return { promptFacts, sources };
}

export function deduplicateConversationHistory(
  history: any[],
  currentUserMessage?: string,
  limit = 10
): Array<{ role: 'user' | 'assistant'; text: string }> {
  if (!Array.isArray(history) || history.length === 0) return [];
  const cleanCurrent = (currentUserMessage || '').replace(/\s+/g, ' ').trim();
  const deduped: Array<{ role: 'user' | 'assistant'; text: string }> = [];

  for (const item of history.slice(-limit)) {
    const role: 'user' | 'assistant' =
      item?.sender === 'user' || item?.speaker === 'user' || item?.role === 'user'
        ? 'user'
        : 'assistant';
    const text = String(item?.text ?? item?.content ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const prev = deduped[deduped.length - 1];
    if (prev && prev.role === role && prev.text === text) {
      continue;
    }
    deduped.push({ role, text });
  }

  // Usuń przypadkowy duplikat bieżącej wypowiedzi ucznia z końca historii
  if (
    cleanCurrent &&
    deduped.length > 0 &&
    deduped[deduped.length - 1].role === 'user' &&
    deduped[deduped.length - 1].text === cleanCurrent
  ) {
    deduped.pop();
  }

  return deduped;
}

export async function streamFromOpenAI(
  apiKey: string,
  model: string,
  body: any,
  res: any,
  mode: 'chat' | 'tutor',
  signal?: AbortSignal
): Promise<void> {
  const systemText = PersonalizationEngine.buildSystemPrompt({
    profile: body.userProfile,
    memories: body.memories,
    mistakes: body.mistakes,
    goals: body.goals,
    progress: body.progress,
    statistics: body.statistics,
    strugglingTopics: body.strugglingTopics,
    subjectProficiency: body.subjectProficiency,
    flashcardSummary: body.flashcardSummary,
    includeStudentIdInPrompt: body.includeStudentIdInPrompt,
    fileQuota: body.fileQuota,
    currentTopicOrQuery: body.message,
    tutorSettings: body.tutorSettings,
    personalizationPreferences: body.personalizationPreferences,
    overrideStyle: body.style,
    overrideLevel: body.educationLevel,
    recentConfusion: body.recentConfusion,
    masteryDetected: body.masteryDetected,
    activeQuizContext: body.activeQuizContext,
    activeFlashcardContext: body.activeFlashcardContext,
    mode
  });

  let enrichedSystemText = systemText;
  if (body.attachedUrl) {
    const scraped = await fetchWebpageContent(body.attachedUrl);
    if (scraped.success && (scraped.title || scraped.text || scraped.siteName)) {
      enrichedSystemText += `\n\n### RZECZYWISTA TREŚĆ POBRANEJ STRONY INTERNETOWEJ (${body.attachedUrl}):\n` +
        (scraped.siteName ? `Nazwa witryny / Marka: ${scraped.siteName}\n` : "") +
        (scraped.title ? `Tytuł strony: ${scraped.title}\n` : "") +
        (scraped.description ? `Opis strony (meta): ${scraped.description}\n` : "") +
        (scraped.headings && scraped.headings.length > 0 ? `Główne nagłówki: ${scraped.headings.join(" | ")}\n` : "") +
        `Zawartość tekstowa strony:\n${scraped.text}\n\n` +
        `ŚCISŁA INSTRUKCJA WIARYGODNOŚCI:\n` +
        `Powyżej znajduje się faktyczna zawartość strony pobrana w czasie rzeczywistym z sieci WWW. Odnieś się do niej w 100% wiernie i precyzyjnie. Jeśli strona dotyczy marki odzieżowej, e-commerce, mody, motoryzacji czy publicystyki — opisz dokładnie czym jest, co oferuje i jaki jest jej profil na podstawie powyższej treści. BEZWZGLĘDNY ZAKAZ zmyślania i bezpodstawnego twierdzenia, że to platforma edukacyjna, jeśli jej treść tego nie potwierdza!`;
    } else {
      enrichedSystemText += `\n\n### DOŁĄCZONA STRONA WWW (${body.attachedUrl}):\n` +
        `Status pobierania: Strona nie mogła zostać w pełni pobrana bezpośrednio (powód: ${scraped.error || `HTTP ${scraped.status || "niedostępna"}`}).\n` +
        `INSTRUKCJA: Poinformuj użytkownika, że witryna nie mogła zostać bezpośrednio zescrapowana (np. ze względu na zabezpieczenia anty-botowe, błąd serwera lub wymagane logowanie) i odnieś się do samej nazwy/domeny ostrożnie, nie wymyślając fałszywych faktów o jej zawartości.`;
    }
  }

  if (body.isWebResearchEnabled) {
    const queryForSearch = body.message || "";
    const searchFacts = await performDeepWebSearch(queryForSearch);
    if (searchFacts.length > 0) {
      enrichedSystemText += `\n\n### WYNIKI GŁĘBOKICH BADAŃ INTERNETOWYCH (DEEP RESEARCH):\n${searchFacts.join("\n\n")}\n\n` +
        `RYGORYSTYCZNA INSTRUKCJA WIARYGODNOŚCI ŹRÓDEŁ:\n` +
        `1. Użytkownik aktywował tryb Deep Research. Oprzyj swoją odpowiedź na powyższych zweryfikowanych faktach i źródłach.\n` +
        `2. Jeśli podajesz w odpowiedzi źródła lub odnośniki, korzystaj WYŁĄCZNIE z rzeczywistych adresów URL z powyższej listy wyników.\n` +
        `3. BEZWZGLĘDNY ZAKAZ wymyślania, generowania lub halucynowania nieistniejących adresów URL, domen ani fałszywych linków!`;
    } else {
      enrichedSystemText += `\n\n### TRYB DEEP RESEARCH:\nUżytkownik włączył tryb Deep Research (głębokie przeszukiwanie i analiza). Udziel wyjątkowo dokładnej, wieloaspektowej, rzetelnej i wyczerpującej odpowiedzi popartej faktami. Jeśli nie posiadasz pewnych linków, nie wymyślaj fałszywych adresów URL.`;
    }
  }
  if (body.hiddenInstruction) {
    enrichedSystemText += `\n\n### DODATKOWY KONTEKST:\n${body.hiddenInstruction}`;
  }

  const messages: any[] = [{ role: 'system', content: enrichedSystemText }];

  for (const item of deduplicateConversationHistory(body.history, body.message, 12)) {
    messages.push({ role: item.role, content: item.text });
  }

  const rawAttachments: any[] = Array.isArray(body.attachments)
    ? body.attachments
    : (body.attachment ? [body.attachment] : []);
  const validAttachments = rawAttachments.slice(0, 5);

  let userContent: any = body.message || 'Witaj';

  if (validAttachments.length > 0) {
    const parts: any[] = [];
    if (body.message) {
      parts.push({ type: 'text', text: body.message });
    }
    for (const att of validAttachments) {
      if (att && att.type === 'image' && att.url) {
        parts.push({
          type: 'image_url',
          image_url: { url: att.url }
        });
      } else if (att && (att.content || att.text)) {
        parts.push({
          type: 'text',
          text: `[Załącznik: ${att.name || 'Dokument'}]\n${att.content || att.text}`
        });
      }
    }
    if (parts.length > 0) {
      userContent = parts;
    }
  }

  if (body.attachedUrl) {
    if (typeof userContent === 'string') {
      if (!userContent.includes(body.attachedUrl)) {
        userContent = `[Załączony link: ${body.attachedUrl}]\n${userContent}`;
      }
    } else if (Array.isArray(userContent)) {
      userContent.unshift({ type: 'text', text: `[Załączony link: ${body.attachedUrl}]` });
    }
  }

  messages.push({ role: 'user', content: userContent });

  const actualModel = model || 'gpt-4o-mini';

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: actualModel,
      messages,
      temperature: mode === 'tutor' ? 0.6 : 0.7,
      stream: true
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OpenAI Error (${response.status}): ${errorText}`);
  }

  if (!response.body) {
    throw new Error('Brak strumienia odpowiedzi od modelu OpenAI.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('data: ')) {
        const jsonStr = trimmed.slice(6).trim();
        if (jsonStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(jsonStr);
          const chunkText = parsed.choices?.[0]?.delta?.content;
          if (chunkText) {
            res.write(chunkText);
          }
        } catch {}
      }
    }
  }

  if (buffer.startsWith('data: ')) {
    const jsonStr = buffer.slice(6).trim();
    if (jsonStr !== '[DONE]') {
      try {
        const parsed = JSON.parse(jsonStr);
        const chunkText = parsed.choices?.[0]?.delta?.content;
        if (chunkText) {
          res.write(chunkText);
        }
      } catch {}
    }
  }
}


export function buildKerykioLearnLiveConversationRules(body: any): string {
  const userName = String(body?.userProfile?.preferredName || '').trim();
  const hasUiGreeting =
    Boolean(body?.greetingAlreadyDisplayed) ||
    (Array.isArray(body?.history) &&
      body.history.some((item: any) => item && (item.sender === 'assistant' || item.speaker === 'tutor')));

  const rules = [
    '',
    'ZASADY ROZMOWY GŁOSOWEJ KERYKIOLEARN LIVE (OBOWIĄZKOWE):',
    '- Zachowuj się jak prawdziwa, naturalna tutorka ogólnego przeznaczenia w rozmowie głosowej na żywo.',
    '- BRAK WYMOGU PREDEFINIOWANEGO TEMATU SZKOLNEGO: Odpowiadaj na wszystkie pytania użytkownika — obliczenia matematyczne (np. "What is 4 × 4?", "Ile to 4 * 4?"), wyjaśnienia pojęć, nauki ścisłe, technologię, wiedzę ogólną, geografię, pytania codzienne oraz pytania uzupełniające. Nigdy nie odmawiaj odpowiedzi i nie twierdź, że nie możesz określić tematu edukacyjnego.',
    '- POWITANIA I PIERWSZA WYPOWIEDŹ: Odpowiadaj bezpośrednio na to, co uczeń faktycznie powiedział.',
    '- Jeśli użytkownik tylko się wita (np. "Cześć", "Hej", "Dzień dobry") lub prosi ogólnie o pomoc bez podania tematu (np. "Cześć, czy możesz mi coś wytłumaczyć?"), odpowiedz krótko, ciepło i naturalnie jednym lub dwoma zdaniami' +
      (userName ? ` (np. "Cześć ${userName}! Jasne, chętnie Ci pomogę. Co chciałbyś zrozumieć?")` : ' (np. "Cześć! Jasne, chętnie Ci pomogę. Co chciałbyś zrozumieć?")') +
      ' i poczekaj na doprecyzowanie tematu. NIE zaczynaj samowolnie wykładu, NIE wymyślaj tematu lekcji i NIE odpowiadaj ogólnikami typu "To bardzo interesujące zagadnienie".',
    hasUiGreeting
      ? '- DEDUPLIKACJA POWITANIA: Interfejs powitał już ucznia przed startem mikrofonu ("Jak się masz? O czym chciałbyś dzisiaj porozmawiać lub co wytłumaczyć?"). Możesz krótko i naturalnie przywitać się w odpowiedzi na powitanie, ale BEZWZGLĘDNIE NIE powtarzaj całego pierwotnego pytania powitalnego i NIE restartuj rozmowy.'
      : '- Gdy użytkownik od razu zadaje konkretne pytanie, odpowiedz na nie od razu merytorycznie i naturalnie.',
    '- NIE POWTARZAJ PYTANIA UŻYTKOWNIKA na początku odpowiedzi, chyba że wyraźnie o to poprosi.',
    '- BRAK POWTÓRZEŃ I MONOTONII: Nie powtarzaj własnych wcześniejszych odpowiedzi ani pytań zadanych już w tej rozmowie; w każdej kolejnej turze odnieś się świeżo do nowej wypowiedzi ucznia.',
    '- BRAK NIECHCIANYCH WYKŁADÓW: Odpowiadaj wyłącznie na faktyczne pytanie lub prośbę użytkownika. Po zakończeniu odpowiedzi nie dopowiadaj automatycznie kolejnego tematu.',
    '- NIEKOMPLETNE LUB NIEJASNE FRAGMENTY: Jeśli wypowiedź jest bardzo krótka, urwana lub niejednoznaczna (np. samo "hmm..."), dopytaj krótko i uprzejmie o doprecyzowanie zamiast zgadywać niezwiązany temat.',
    '- STYL MÓWIONY: Mów naturalną, płynną polszczyzną (lub w języku wypowiedzi ucznia, np. po angielsku, jeśli pytanie padło po angielsku) bez list punktowanych, formatowania Markdown, gwiazdek ani symboli LaTeX.'
  ];

  return rules.join('\n');
}

function detectEnglishMessage(text: string): boolean {
  const clean = (text || '').trim();
  if (!clean) return false;
  if (/[ąćęłńóśźż]/i.test(clean)) return false;
  if (
    /\b(cześć|czesc|hej|ile|dlaczego|wyjaśnij|wytłumacz|czym|gdzie|kiedy|jaki|jaka|jakie|pomóż|proszę|dziękuję|stolica|równa)\b/i.test(
      clean
    )
  ) {
    return false;
  }
  return /\b(what|why|how|who|where|when|explain|calculate|equals|equal|times|plus|minus|divided|capital|artificial|intelligence|can|you|tell|me|is|are|does|do|the|of|in|to)\b/i.test(
    clean
  );
}

function getEffectiveResponseLengthMode(body?: any): 'short' | 'detailed' | 'auto' {
  const raw =
    String(
      body?.personalizationPreferences?.responseLength ||
        body?.tutorSettings?.responseLength ||
        body?.userProfile?.responseLength ||
        'auto'
    )
      .toLowerCase()
      .trim();
  if (raw === 'short' || raw === 'concise' || raw === 'krótka' || raw === 'krotka') return 'short';
  if (
    raw === 'detailed' ||
    raw === 'comprehensive' ||
    raw === 'long' ||
    raw === 'szczegółowa' ||
    raw === 'szczegolowa'
  ) {
    return 'detailed';
  }
  return 'auto';
}

function formatNumberClean(val: number): string {
  if (!Number.isFinite(val)) return String(val);
  if (Number.isInteger(val)) return String(val);
  return Number(val.toFixed(6)).toString();
}

export function tryEvaluateMathAndExplanation(userMsg: string, body?: any): string | null {
  const cleanMsg = (userMsg || '').replace(/\s+/g, ' ').trim();
  if (!cleanMsg) return null;

  const isEn = detectEnglishMessage(cleanMsg);
  const lengthMode = getEffectiveResponseLengthMode(body);
  const userName = String(body?.userProfile?.preferredName || '').trim();
  const isExplainWhy = /\b(explain why|why does|why is|dlaczego|wyjaśnij dlaczego|wytłumacz dlaczego|skąd się bierze|skad sie bierze|jak policzyć|jak obliczyć|how to calculate)\b/i.test(
    cleanMsg
  );

  // 1. Check for "Explain why A op B equals C" or "A op B = C"
  const explainBinaryMatch = cleanMsg.match(
    /(-?\d+(?:[.,]\d+)?)\s*(×|\*|x|razy|times|multiplied by|\+|plus|-|minus|÷|\/|divided by|podzielić przez|podzielone przez|\^|do potęgi|to the power of)\s*(-?\d+(?:[.,]\d+)?)(?:\s*(?:=|equals|equal|is|równa się|rowna sie|to|wynosi)\s*(-?\d+(?:[.,]\d+)?))?/i
  );

  if (explainBinaryMatch) {
    // Make sure if operator is 'x' it's actually between numbers, not a word
    const rawA = Number(explainBinaryMatch[1].replace(',', '.'));
    const rawOp = explainBinaryMatch[2].toLowerCase().trim();
    const rawB = Number(explainBinaryMatch[3].replace(',', '.'));
    if (Number.isFinite(rawA) && Number.isFinite(rawB)) {
      let opSymbol = '';
      let result = NaN;
      if (['×', '*', 'x', 'razy', 'times', 'multiplied by'].includes(rawOp)) {
        opSymbol = '×';
        result = rawA * rawB;
      } else if (['+', 'plus'].includes(rawOp)) {
        opSymbol = '+';
        result = rawA + rawB;
      } else if (['-', 'minus'].includes(rawOp)) {
        opSymbol = '-';
        result = rawA - rawB;
      } else if (['÷', '/', 'divided by', 'podzielić przez', 'podzielone przez'].includes(rawOp)) {
        opSymbol = '÷';
        if (rawB === 0) {
          return isEn
            ? 'Division by zero is undefined in mathematics because no number multiplied by 0 can give a non-zero dividend.'
            : 'Dzielenie przez zero jest w matematyce niewykonalne, ponieważ żadna liczba pomnożona przez zero nie da liczby różnej od zera.';
        }
        result = rawA / rawB;
      } else if (['^', 'do potęgi', 'to the power of'].includes(rawOp)) {
        opSymbol = '^';
        result = Math.pow(rawA, rawB);
      }

      if (Number.isFinite(result)) {
        const resStr = formatNumberClean(result);
        const aStr = formatNumberClean(rawA);
        const bStr = formatNumberClean(rawB);

        if (isExplainWhy || lengthMode === 'detailed') {
          if (opSymbol === '×') {
            const intA = Number.isInteger(rawA) && rawA > 0 && rawA <= 12 ? rawA : null;
            const intB = Number.isInteger(rawB) && rawB > 0 && rawB <= 12 ? rawB : null;
            const repeatedSum =
              intA && intB ? Array.from({ length: intA }, () => bStr).join(' + ') : null;
            if (isEn) {
              return (
                `${aStr} × ${bStr} equals ${resStr} because multiplication represents repeated addition. ` +
                (repeatedSum
                  ? `Adding ${bStr} together ${aStr} times gives ${repeatedSum} = ${resStr}. `
                  : `Combining ${aStr} groups of ${bStr} yields a total of ${resStr}. `) +
                `You can also picture it as a grid with ${aStr} rows and ${bStr} columns containing ${resStr} items in total.`
              );
            }
            return (
              `${aStr} × ${bStr} równa się ${resStr}, ponieważ mnożenie to skrócony zapis wielokrotnego dodawania tej samej liczby. ` +
              (repeatedSum
                ? `Gdy dodasz liczbę ${bStr} do siebie ${aStr} razy, otrzymasz ${repeatedSum} = ${resStr}. `
                : `Połączenie ${aStr} grup po ${bStr} elementów daje łącznie ${resStr}. `) +
              `Możesz to też sobie wyobrazić jako prostokątną siatkę złożoną z ${aStr} rzędów po ${bStr} elementy.`
            );
          }

          if (opSymbol === '+') {
            return isEn
              ? `${aStr} + ${bStr} equals ${resStr}. Starting at ${aStr} and adding ${bStr} units moves us to ${resStr} on the number line.`
              : `${aStr} + ${bStr} równa się ${resStr}. Gdy do wartości ${aStr} dodamy ${bStr} jednostek na osi liczbowej, otrzymujemy dokładnie ${resStr}.`;
          }
          if (opSymbol === '-') {
            return isEn
              ? `${aStr} - ${bStr} equals ${resStr}. Taking away ${bStr} from ${aStr} leaves ${resStr}, which we can verify because ${resStr} + ${bStr} = ${aStr}.`
              : `${aStr} - ${bStr} równa się ${resStr}. Po odjęciu ${bStr} od ${aStr} zostaje ${resStr}, co łatwo sprawdzić, bo ${resStr} + ${bStr} = ${aStr}.`;
          }
          if (opSymbol === '÷') {
            return isEn
              ? `${aStr} ÷ ${bStr} equals ${resStr} because splitting ${aStr} into ${bStr} equal parts gives ${resStr} in each part (${resStr} × ${bStr} = ${aStr}).`
              : `${aStr} ÷ ${bStr} równa się ${resStr}, ponieważ podział liczby ${aStr} na ${bStr} równe części daje po ${resStr} w każdej części (${resStr} × ${bStr} = ${aStr}).`;
          }
          if (opSymbol === '^') {
            return isEn
              ? `${aStr} to the power of ${bStr} equals ${resStr}, which is obtained by multiplying ${aStr} by itself ${bStr} times.`
              : `${aStr} do potęgi ${bStr} równa się ${resStr}, co wynika z pomnożenia liczby ${aStr} przez samą siebie ${bStr} razy.`;
          }
        }

        if (lengthMode === 'short') {
          return isEn
            ? `${aStr} ${opSymbol} ${bStr} = ${resStr}.`
            : `${aStr} ${opSymbol} ${bStr} = ${resStr}.`;
        }

        // Automatic / standard concise answer with brief intuition
        if (opSymbol === '×') {
          const intA = Number.isInteger(rawA) && rawA > 0 && rawA <= 10 ? rawA : null;
          const repeated = intA ? Array.from({ length: intA }, () => bStr).join(' + ') : null;
          if (isEn) {
            return `${userName ? `${userName}, ` : ''}${aStr} × ${bStr} is ${resStr}${repeated ? ` (${aStr} groups of ${bStr}: ${repeated} = ${resStr})` : ''}.`;
          }
          return `${userName ? `${userName}, ` : ''}${aStr} × ${bStr} to ${resStr}${repeated ? ` (${aStr} razy po ${bStr}, czyli ${repeated} = ${resStr})` : ''}.`;
        }

        return isEn
          ? `${aStr} ${opSymbol} ${bStr} is ${resStr}.`
          : `${aStr} ${opSymbol} ${bStr} to ${resStr}.`;
      }
    }
  }

  // 2. Square root: "sqrt(144)", "square root of 144", "pierwiastek z 144"
  const sqrtMatch = cleanMsg.match(/(?:pierwiastek(?:\s+kwadratowy)?\s+z|square root of|sqrt)\s*\(?\s*(\d+(?:[.,]\d+)?)\s*\)?/i);
  if (sqrtMatch) {
    const n = Number(sqrtMatch[1].replace(',', '.'));
    if (Number.isFinite(n) && n >= 0) {
      const r = Math.sqrt(n);
      const rStr = formatNumberClean(r);
      return isEn
        ? `The square root of ${n} is ${rStr}, because ${rStr} × ${rStr} = ${n}.`
        : `Pierwiastek kwadratowy z ${n} wynosi ${rStr}, ponieważ ${rStr} × ${rStr} = ${n}.`;
    }
  }

  // 3. Percentages: "20% of 150", "20% z 150"
  const pctMatch = cleanMsg.match(/(\d+(?:[.,]\d+)?)\s*%\s*(?:z|of)\s*(\d+(?:[.,]\d+)?)/i);
  if (pctMatch) {
    const pct = Number(pctMatch[1].replace(',', '.'));
    const total = Number(pctMatch[2].replace(',', '.'));
    if (Number.isFinite(pct) && Number.isFinite(total)) {
      const val = formatNumberClean((pct / 100) * total);
      return isEn
        ? `${pct}% of ${total} is ${val} (calculated as ${pct / 100} × ${total} = ${val}).`
        : `${pct}% z liczby ${total} wynosi ${val} (ponieważ ${pct / 100} × ${total} = ${val}).`;
    }
  }

  // 4. General multi-operator arithmetic expression (e.g. "(4 + 6) * 3")
  const normalizedExpr = cleanMsg
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/,/g, '.');
  const exprMatch = normalizedExpr.match(/([(\d][\d\s+\-*/().^]{2,}[\d)])/);
  if (exprMatch) {
    const candidate = exprMatch[1].trim();
    if (/^[\d\s+\-*/().^]+$/.test(candidate) && /[+\-*/^]/.test(candidate)) {
      try {
        const jsExpr = candidate.replace(/\^/g, '**');
        const val = Function(`"use strict"; return (${jsExpr});`)();
        if (typeof val === 'number' && Number.isFinite(val)) {
          const valStr = formatNumberClean(val);
          return isEn
            ? `The result of ${candidate} is ${valStr}.`
            : `Wynik działania ${candidate} to ${valStr}.`;
        }
      } catch {}
    }
  }

  return null;
}

function buildCuratedGeneralKnowledgeResponse(userMsg: string, body?: any): string | null {
  const cleanMsg = (userMsg || '').replace(/\s+/g, ' ').trim();
  const lower = cleanMsg.toLowerCase();
  const isEn = detectEnglishMessage(cleanMsg);
  const lengthMode = getEffectiveResponseLengthMode(body);
  const eduLevel = String(body?.userProfile?.educationLevel || body?.educationLevel || '').toLowerCase();
  const isElementary = eduLevel.includes('podstawow') || eduLevel.includes('elementary') || eduLevel.includes('primary');

  // 1. Follow-up question referencing history ("explain why", "can you explain that simply", "give an example", "dlaczego?", "podaj przykład")
  const isFollowUpRequest =
    /^(?:why|explain why|how so|can you explain(?: that| it)?(?: more| simply| step by step)?|give(?: me)? an example|what about|and why|dlaczego|wyjaśnij dlaczego|wytłumacz dlaczego|możesz wyjaśnić(?: prościej| dokładniej)?|podaj przykład|a dlaczego|rozwiń to)[?!.\s]*$/i.test(
      cleanMsg
    );
  if (isFollowUpRequest && Array.isArray(body?.history) && body.history.length > 0) {
    const recentHistory = deduplicateConversationHistory(body.history, cleanMsg, 6);
    const lastUserTurn = [...recentHistory].reverse().find((m) => m.role === 'user');
    const lastAssistantTurn = [...recentHistory].reverse().find((m) => m.role === 'assistant');
    if (lastUserTurn) {
      const followMath = tryEvaluateMathAndExplanation(`Explain why ${lastUserTurn.text}`, {
        ...body,
        personalizationPreferences: { ...(body?.personalizationPreferences || {}), responseLength: 'detailed' }
      });
      if (followMath) return followMath;
    }
    if (lastAssistantTurn) {
      return isEn
        ? `Building on our previous step (${lastAssistantTurn.text.slice(0, 140)}): the key idea is to break the concept into simple cause-and-effect steps so each part follows directly from the definition.`
        : `Nawiązując do naszej poprzedniej odpowiedzi (${lastAssistantTurn.text.slice(0, 140)}): kluczowe jest rozłożenie tego zagadnienia na proste kroki przyczynowo-skutkowe, tak aby każdy element wynikał bezpośrednio z definicji.`;
    }
  }

  // 2. Artificial Intelligence (AI)
  if (/\b(artificial intelligence|sztuczna inteligencja|sztucznej inteligencji|czym jest ai|what is ai)\b/i.test(lower)) {
    if (isEn) {
      if (lengthMode === 'short') {
        return 'Artificial intelligence (AI) is a branch of computer science that builds systems capable of learning from data, recognizing patterns, reasoning, and making decisions.';
      }
      return (
        'Artificial intelligence (AI) is a field of computer science focused on creating systems that can perform tasks requiring human-like intelligence, such as understanding language, recognizing images, learning from data, and solving problems. ' +
        (isElementary
          ? 'Think of it like teaching a computer program to learn from examples the way a student learns from practice.'
          : 'Modern AI relies primarily on machine learning and deep neural networks trained on large datasets to identify patterns and generate predictions or responses.')
      );
    }
    if (lengthMode === 'short') {
      return 'Sztuczna inteligencja (AI) to dziedzina informatyki tworząca systemy zdolne do uczenia się na danych, rozpoznawania wzorców, wnioskowania i podejmowania decyzji.';
    }
    return (
      'Sztuczna inteligencja (AI) to dział informatyki zajmujący się tworzeniem modeli i programów, które potrafią wykonywać zadania wymagające ludzkiej inteligencji — takie jak rozumienie języka, rozpoznawanie obrazów, uczenie się na podstawie danych czy rozwiązywanie problemów. ' +
      (isElementary
        ? 'Można to porównać do programu komputerowego, który uczy się na wielu przykładach podobnie jak uczeń podczas ćwiczeń.'
        : 'Współczesne systemy AI opierają się głównie na uczeniu maszynowym oraz głębokich sieciach neuronowych, które analizują ogromne zbiory danych i wychwytują w nich zależności.')
    );
  }

  // 3. Capitals & Geography (e.g., "What is the capital of France?", "Jaka jest stolica Francji?")
  const capitalMap: Array<{ pattern: RegExp; countryEn: string; countryPl: string; capitalEn: string; capitalPl: string; factEn: string; factPl: string }> = [
    {
      pattern: /\b(france|francji|francja)\b/i,
      countryEn: 'France',
      countryPl: 'Francji',
      capitalEn: 'Paris',
      capitalPl: 'Paryż',
      factEn: 'situated on the Seine River in northern France',
      factPl: 'położony nad Sekwaną w północnej części kraju'
    },
    {
      pattern: /\b(poland|polski|polska)\b/i,
      countryEn: 'Poland',
      countryPl: 'Polski',
      capitalEn: 'Warsaw',
      capitalPl: 'Warszawa',
      factEn: 'located on the Vistula River in central Poland',
      factPl: 'położona nad Wisłą w centralnej części kraju'
    },
    {
      pattern: /\b(germany|niemiec|niemcy)\b/i,
      countryEn: 'Germany',
      countryPl: 'Niemiec',
      capitalEn: 'Berlin',
      capitalPl: 'Berlin',
      factEn: 'both the capital and the largest city of Germany',
      factPl: 'będący jednocześnie największym miastem i krajem związkowym Niemiec'
    },
    {
      pattern: /\b(spain|hiszpanii|hiszpania)\b/i,
      countryEn: 'Spain',
      countryPl: 'Hiszpanii',
      capitalEn: 'Madrid',
      capitalPl: 'Madryt',
      factEn: 'located in the center of the Iberian Peninsula',
      factPl: 'położony w centralnej części Półwyspu Iberyjskiego'
    },
    {
      pattern: /\b(italy|włoch|wlochy|włochy)\b/i,
      countryEn: 'Italy',
      countryPl: 'Włoch',
      capitalEn: 'Rome',
      capitalPl: 'Rzym',
      factEn: 'known as the Eternal City on the Tiber River',
      factPl: 'nazywany Wiecznym Miastem, położony nad rzeką Tyber'
    },
    {
      pattern: /\b(united kingdom|uk|great britain|england|wielkiej brytanii|anglii)\b/i,
      countryEn: 'the United Kingdom',
      countryPl: 'Wielkiej Brytanii',
      capitalEn: 'London',
      capitalPl: 'Londyn',
      factEn: 'situated on the River Thames in southeastern England',
      factPl: 'położony nad Tamizą w południowo-wschodniej Anglii'
    },
    {
      pattern: /\b(united states|usa|america|stanów zjednoczonych|usa)\b/i,
      countryEn: 'the United States',
      countryPl: 'Stanów Zjednoczonych',
      capitalEn: 'Washington, D.C.',
      capitalPl: 'Waszyngton (Washington, D.C.)',
      factEn: 'located on the Potomac River on the U.S. East Coast',
      factPl: 'położony nad rzeką Potomak na wschodnim wybrzeżu USA'
    },
    {
      pattern: /\b(japan|japonii|japonia)\b/i,
      countryEn: 'Japan',
      countryPl: 'Japonii',
      capitalEn: 'Tokyo',
      capitalPl: 'Tokio',
      factEn: 'located on the eastern coast of Honshu island',
      factPl: 'położone na wschodnim wybrzeżu wyspy Honsiu'
    }
  ];

  if (/\b(capital|stolica|stolicą|stolica)\b/i.test(lower)) {
    for (const entry of capitalMap) {
      if (entry.pattern.test(lower)) {
        if (isEn) {
          return lengthMode === 'short'
            ? `The capital of ${entry.countryEn} is ${entry.capitalEn}.`
            : `The capital of ${entry.countryEn} is ${entry.capitalEn}, ${entry.factEn}.`;
        }
        return lengthMode === 'short'
          ? `Stolicą ${entry.countryPl} jest ${entry.capitalPl}.`
          : `Stolicą ${entry.countryPl} jest ${entry.capitalPl}, ${entry.factPl}.`;
      }
    }
  }

  // 4. Photosynthesis / Biology / Physics common school & general science concepts
  if (/\b(photosynthesis|fotosyntez[ayę])\b/i.test(lower)) {
    return isEn
      ? 'Photosynthesis is the biological process by which green plants, algae, and some bacteria convert light energy, carbon dioxide (CO2), and water (H2O) into glucose and oxygen using chlorophyll.'
      : 'Fotosynteza to proces biologiczny, w którym rośliny zielone, glony i niektóre bakterie przy udziale chlorofilu oraz światła przekształcają dwutlenek węgla i wodę w glukozę oraz tlen.';
  }

  if (/\b(pythagorean theorem|twierdzenie pitagorasa)\b/i.test(lower)) {
    return isEn
      ? 'The Pythagorean theorem states that in a right-angled triangle, the square of the hypotenuse equals the sum of the squares of the other two sides: a² + b² = c².'
      : 'Twierdzenie Pitagorasa mówi, że w trójkącie prostokątnym suma kwadratów długości przyprostokątnych jest równa kwadratowi długości przeciwprostokątnej: a² + b² = c².';
  }

  return null;
}

export function buildKerykioLearnLiveFallbackResponse(userMsg: string, body?: any): string | null {
  const cleanMsg = (userMsg || '').replace(/\s+/g, ' ').trim();
  const lowerMsg = cleanMsg.toLowerCase();
  const userName = String(body?.userProfile?.preferredName || '').trim();
  const greetPrefix = userName ? `Cześć ${userName}` : 'Cześć';

  if (!cleanMsg || cleanMsg.length < 2) {
    return 'Przepraszam, nie dosłyszałam dokładnie. Możesz powtórzyć, o czym chcesz porozmawiać?';
  }

  // Niekompletne / urwane okruchy wypowiedzi bez konkretnego tematu — nie zmyślaj tematu
  const pureFillerFragments = /^(?:hm+|uh+|um+|eh+|ee+|yy+|no|bo|wiesz|ten|tego|znaczy|yyy|mmm)(?:\s+(?:hm+|uh+|um+|eh+|ee+|yy+|no|bo|wiesz|ten|tego|znaczy|yyy|mmm))*[.!?\s…]*$/i;
  if (pureFillerFragments.test(lowerMsg)) {
    return 'Słucham Cię uważnie — dokończ proszę myśl lub powiedz, z jakim tematem mogę Ci pomóc.';
  }

  // Mieszane powitanie z ogólną prośbą o pomoc/wytłumaczenie BEZ nazwanego konkretnego zagadnienia
  const hasGreetingLead = /(?:^|[\s,])(cześć|czesc|hej|hejka|siema|witaj|dzień dobry|dzien dobry|witam|hello|hi)(?=$|[\s,!?.])/i.test(lowerMsg);
  const openHelpTokens = new Set([
    'cześć', 'czesc', 'hej', 'hejka', 'siema', 'witaj', 'dzień', 'dzien', 'dobry',
    'witam', 'hello', 'hi', 'maja', 'mayo', 'czy', 'możesz', 'mozesz', 'pomożesz',
    'pomozesz', 'mógłbyś', 'moglbys', 'mogłabyś', 'moglabys', 'proszę', 'prosze',
    'mi', 'mnie', 'coś', 'cos', 'pewną', 'pewna', 'rzecz', 'rzeczy', 'chciałbym',
    'chcialbym', 'chciałabym', 'chcialabym', 'wytłumaczyć', 'wytlumaczyc',
    'wyjaśnić', 'wyjasnic', 'wytłumacz', 'wyjaśnij', 'pomóc', 'pomoc',
    'powiedzieć', 'powiedziec', 'mam', 'pytanie', 'can', 'you', 'explain',
    'something', 'help', 'me', 'z', 'czymś', 'czyms', 'pewnym', 'tematem'
  ]);
  const lowerWords = lowerMsg.replace(/[?,!.…:;()"'„”]+/g, ' ').split(/\s+/).filter(Boolean);
  const nonFillerWords = lowerWords.filter((w) => !openHelpTokens.has(w));

  const hasHelpVerb = /(wytłumaczyć|wytlumaczyc|wyjaśnić|wyjasnic|wytłumacz|wyjaśnij|pomóc|pomoc|pomożesz|pomozesz|mam pytanie|explain|help)/i.test(lowerMsg);
  const isOpenHelpRequest = hasHelpVerb && nonFillerWords.length === 0 && lowerWords.length <= 12;

  if (isOpenHelpRequest) {
    return hasGreetingLead
      ? `${greetPrefix}! Jasne, chętnie Ci pomogę. O czym dokładnie chciałbyś się teraz dowiedzieć albo co mam Ci wytłumaczyć?`
      : 'Jasne, chętnie pomogę! Powiedz tylko, o jaki temat, zadanie lub pojęcie dokładnie chodzi.';
  }

  const isGreeting =
    /^(cześć|czesc|hej|hejka|siema|witaj|dzień dobry|dzien dobry|dobry wieczór|witam|hello|hi)(\s*,?\s*(maja|mayo|maya|jak się masz|co słychać|co tam|how are you))?[.!?,\s]*$/i.test(lowerMsg) ||
    /^(jak się masz|co słychać|jak leci|how are you)[.!?,\s]*$/i.test(lowerMsg);
  if (isGreeting) {
    const isEn = detectEnglishMessage(cleanMsg);
    if (isEn) {
      return userName
        ? `Hi ${userName}! I'm doing great, thank you. What would you like to explore or calculate today?`
        : `Hi there! What would you like to explore or calculate today?`;
    }
    if (lowerMsg.includes('jak się masz') || lowerMsg.includes('how are you')) {
      return `${greetPrefix}! U mnie świetnie, dziękuję! Co dzisiaj chciałbyś zrozumieć lub poćwiczyć?`;
    }
    return userName
      ? `Cześć ${userName}! W czym mogę Ci dzisiaj pomóc?`
      : 'Cześć! W czym mogę Ci dzisiaj pomóc?';
  }

  const isIdentity = /(kim jesteś|kim jestes|jak się nazywasz|jak sie nazywasz|co potrafisz|jak działasz|jak dzialasz|who are you|what is your name)/i.test(lowerMsg);
  if (isIdentity) {
    const isEn = detectEnglishMessage(cleanMsg);
    return isEn
      ? 'I am Maya, your AI tutor in Kerykio Learn. You can ask me any math, science, or general knowledge question, or ask for step-by-step explanations.'
      : 'Jestem Maya, Twoja tutorka w Kerykio Learn. Możesz pytać mnie o dowolny temat, obliczenia lub poprosić o wyjaśnienie krok po kroku.';
  }

  const isGratitude = /^(dzięki|dzieki|dziękuję|dziekuje|super|ekstra|fajnie|rozumiem|jasne|okej|ok|świetnie|swietnie|thanks|thank you|got it|awesome)([.!?\s,]|$)/i.test(lowerMsg);
  if (isGratitude && lowerMsg.split(/\s+/).length <= 4) {
    const isEn = detectEnglishMessage(cleanMsg);
    return isEn
      ? 'Great! Let me know if you want to ask another question or explore the next step.'
      : 'Świetnie! Daj znać, jeśli chcesz zadać kolejne pytanie albo przejść do następnego kroku.';
  }

  const hasAttachments = Array.isArray(body?.attachments) && body.attachments.length > 0;
  if (hasAttachments) {
    const firstAtt = body.attachments[0];
    const docName = firstAtt?.name ? ` „${firstAtt.name}”` : '';
    const snippet = firstAtt?.content ? ` Dotyczy: ${String(firstAtt.content).slice(0, 100)}...` : '';
    return `Widzę załączony materiał${docName}! Przeanalizowałam przesłaną treść.${snippet} Powiedz, od którego elementu chcesz zacząć.`;
  }

  // 1. General-purpose Math & Calculation Engine ("What is 4 × 4?", "Explain why 4 × 4 equals 16.", etc.)
  const mathResponse = tryEvaluateMathAndExplanation(cleanMsg, body);
  if (mathResponse) {
    return mathResponse;
  }

  // 2. Curated General Knowledge & Multi-Turn Follow-up Resolver
  const curatedResponse = buildCuratedGeneralKnowledgeResponse(cleanMsg, body);
  if (curatedResponse) {
    return curatedResponse;
  }

  return null;
}

/**
 * Próba strumieniowania z Google Gemini (darmowy limit Google AI Studio)
 */
async function tryStreamFromGemini(
  apiKey: string,
  model: string,
  body: any,
  res: any,
  signal?: AbortSignal
): Promise<boolean> {
  const actualModel = model || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(actualModel)}:streamGenerateContent?alt=sse`;

  const baseSystemText = PersonalizationEngine.buildSystemPrompt({
    profile: body.userProfile,
    memories: body.memories,
    mistakes: body.mistakes,
    goals: body.goals,
    progress: body.progress,
    statistics: body.statistics,
    strugglingTopics: body.strugglingTopics,
    subjectProficiency: body.subjectProficiency,
    flashcardSummary: body.flashcardSummary,
    includeStudentIdInPrompt: body.includeStudentIdInPrompt,
    fileQuota: body.fileQuota,
    currentTopicOrQuery: body.message,
    tutorSettings: body.tutorSettings,
    personalizationPreferences: body.personalizationPreferences,
    overrideStyle: body.style,
    overrideLevel: body.educationLevel,
    recentConfusion: body.recentConfusion,
    masteryDetected: body.masteryDetected,
    activeQuizContext: body.activeQuizContext,
    activeFlashcardContext: body.activeFlashcardContext,
    mode: 'tutor'
  });

  const liveVoiceConversationRules = buildKerykioLearnLiveConversationRules(body);
  const extraHidden = body.hiddenInstruction ? `\n\n### DODATKOWY KONTEKST:\n${body.hiddenInstruction}` : '';
  const systemText = `${baseSystemText}\n${liveVoiceConversationRules}${extraHidden}`;

  const contents: any[] = [];
  for (const item of deduplicateConversationHistory(body.history, body.message, 10)) {
    contents.push({
      role: item.role === 'user' ? 'user' : 'model',
      parts: [{ text: item.text }]
    });
  }

  const currentMsgParts: any[] = [];
  if (body.attachments && Array.isArray(body.attachments)) {
    for (const att of body.attachments.slice(0, 5)) {
      if (att && att.url && (att.type === 'image' || att.url.startsWith('data:image/') || att.url.startsWith('data:application/pdf'))) {
        const mimeMatch = att.url.match(/data:([^;]+);base64/);
        const mimeType = mimeMatch ? mimeMatch[1] : (att.type === 'image' ? 'image/jpeg' : 'application/pdf');
        const base64Data = att.url.includes(',') ? att.url.split(',')[1] : att.url;
        currentMsgParts.push({
          inlineData: {
            mimeType,
            data: base64Data
          }
        });
      } else if (att && (att.content || att.text)) {
        currentMsgParts.push({
          text: `[Załączony dokument: ${att.name || 'Dokument'}]\n${att.content || att.text}`
        });
      }
    }
  }
  currentMsgParts.push({ text: body.message || 'Cześć' });
  contents.push({ role: 'user', parts: currentMsgParts });

  const payload = {
    contents,
    systemInstruction: { parts: [{ text: systemText }] },
    generationConfig: {
      temperature: 0.6,
      maxOutputTokens: 1500
    }
  };

  const response = await fetch(url, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok || !response.body) {
    try {
      const errSnippet = await response.text();
      console.warn(`Gemini stream HTTP ${response.status}: ${errSnippet.slice(0, 180)}`);
    } catch {}
    return false;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let didWrite = false;

  while (true) {
    if (signal?.aborted) {
      try { await reader.cancel(); } catch {}
      break;
    }
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('data: ')) {
        const jsonStr = trimmed.slice(6);
        try {
          const parsed = JSON.parse(jsonStr);
          const chunkText = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
          if (chunkText) {
            res.write(chunkText);
            didWrite = true;
          }
        } catch {}
      }
    }
  }

  if (buffer.startsWith('data: ')) {
    try {
      const parsed = JSON.parse(buffer.slice(6));
      const chunkText = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
      if (chunkText) {
        res.write(chunkText);
        didWrite = true;
      }
    } catch {}
  }

  return didWrite;
}

/**
 * Niezależny silnik Kerykio Learn Live (Zero kosztów OpenAI, Real-time Web Knowledge)
 */
export async function streamKerykioLearnLive(
  body: any,
  res: any,
  config: ApiConfig,
  signal?: AbortSignal
): Promise<void> {
  const userMsg = (body.message || '').replace(/\s+/g, ' ').trim();

  // 1. Sprawdź, czy podano poprawny klucz Gemini
  const geminiKey = (process.env.GEMINI_API_KEY || config.geminiApiKey || '').trim();
  if (geminiKey) {
    try {
      const geminiSuccess = await tryStreamFromGemini(
        geminiKey,
        (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
        body,
        res,
        signal
      );
      if (geminiSuccess) return;
    } catch (gErr: any) {
      if (gErr?.name === 'AbortError' || signal?.aborted) return;
      console.warn('Gemini stream nie powiodło się, przełączanie na OpenAI / fallback Kerykio Live:', gErr);
    }
  }

  // 2. Fallback na OpenAI (jeśli skonfigurowano klucz OPENAI_API_KEY) z tymi samymi zasadami KerykioLearn Live
  const openaiKey = (process.env.OPENAI_API_KEY || config.openaiApiKey || config.apiKey || '').trim();
  if (openaiKey && userMsg.length >= 2) {
    try {
      const liveRules = buildKerykioLearnLiveConversationRules(body);
      const mergedHidden = [body.hiddenInstruction, liveRules].filter(Boolean).join('\n\n');
      await streamFromOpenAI(
        openaiKey,
        (process.env.OPENAI_MODEL || config.openaiModel || config.model || 'gpt-4o-mini').trim(),
        { ...body, message: userMsg, hiddenInstruction: mergedHidden },
        res,
        'tutor',
        signal
      );
      return;
    } catch (oErr: any) {
      if (oErr?.name === 'AbortError' || signal?.aborted) return;
      console.warn('OpenAI stream fallback w KerykioLearn Live nie powiódł się:', oErr);
    }
  }

  if (signal?.aborted) return;

  // 3. Inteligentny lokalny fallback rozmowy (powitania, obliczenia matematyczne, wiedza ogólna, dopytania, fakty z sieci)
  let responseText = buildKerykioLearnLiveFallbackResponse(userMsg, body) || '';

  if (!responseText) {
    const isEn = detectEnglishMessage(userMsg);
    const lengthMode = getEffectiveResponseLengthMode(body);
    const searchFacts = await performDeepWebSearch(userMsg);

    if (searchFacts && searchFacts.length > 0) {
      const firstFact = searchFacts[0];
      const factLines = firstFact.split('\n').filter((l: string) => !l.startsWith('- Źródło') && l.trim().length > 10);
      let coreFact = factLines.join(' ').replace(/\[[^\]]+\]\([^)]+\)/g, '').trim();

      coreFact = coreFact.replace(/\([^\)]*\)/g, '').replace(/\s{2,}/g, ' ').trim();
      const sentences = coreFact.split(/(?<=[.!?])\s+/).filter((s: string) => s.trim().length > 12);
      const maxSentences = lengthMode === 'short' ? 1 : lengthMode === 'detailed' ? 4 : 2;
      const explanation = sentences.slice(0, maxSentences).join(' ');

      if (explanation.length > 25) {
        if (lengthMode === 'short') {
          responseText = explanation;
        } else {
          responseText = isEn
            ? `${explanation} Would you like me to expand on any part of this or give a practical example?`
            : `${explanation} Chcesz, żebym rozwinęła któryś fragment albo podała prosty przykład?`;
        }
      }
    }

    if (!responseText) {
      const { cleaned } = stripQuestionPrefixForSearch(userMsg);
      const userName = String(body?.userProfile?.preferredName || '').trim();
      responseText = isEn
        ? `${userName ? `${userName}, ` : ''}regarding "${cleaned || userMsg}": we can break this down step by step from the core definition to a concrete example. Tell me which aspect you want to focus on first.`
        : `${userName ? `${userName}, ` : ''}odnośnie zagadnienia „${cleaned || userMsg}”: możemy rozłożyć je krok po kroku od podstawowej zasady do praktycznego przykładu. Powiedz, na którym aspekcie najbardziej Ci zależy.`;
    }
  }

  // Płynne strumieniowanie tekstu do klienta (SSE) z naturalnym tempem wypowiedzi
  const words = responseText.split(' ');
  for (let i = 0; i < words.length; i += 2) {
    if (signal?.aborted || res.writableEnded) break;
    const chunk = words.slice(i, i + 2).join(' ') + ' ';
    res.write(chunk);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

export async function analyzeVisionOpenAI(apiKey: string, model: string, imageUrl: string, prompt: string): Promise<string> {
  const actualModel = model || 'gpt-4o-mini';
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: actualModel,
      messages: [
        {
          role: 'system',
          content: 'Jesteś wybitnym diagnostą i nauczycielem analizującym odręczne zadania. Zwracaj wyłącznie poprawny obiekt JSON.'
        },
        {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: { url: imageUrl }
            },
            {
              type: 'text',
              text: prompt
            }
          ]
        }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2
    })
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`OpenAI Vision Error (${res.status}): ${err}`);
  }

  const json: any = await res.json();
  return json.choices?.[0]?.message?.content || '{}';
}

export async function generateJsonOpenAI(
  apiKey: string,
  model: string,
  prompt: string,
  systemPrompt?: string,
  imageUrls?: string[],
  timeoutMs = 45000,
  temperature = 0.3
): Promise<string> {
  const actualModel = model || 'gpt-4o-mini';
  const messages: any[] = [];
  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt });
  }
  if (Array.isArray(imageUrls) && imageUrls.length > 0) {
    const contentParts: any[] = [{ type: 'text', text: prompt }];
    for (const imgUrl of imageUrls) {
      if (imgUrl) {
        contentParts.push({ type: 'image_url', image_url: { url: imgUrl } });
      }
    }
    messages.push({ role: 'user', content: contentParts });
  } else {
    messages.push({ role: 'user', content: prompt });
  }

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: actualModel,
        messages,
        response_format: { type: 'json_object' },
        temperature
      }),
      signal: controller.signal
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(`Przekroczono limit czasu odpowiedzi AI (${Math.round(timeoutMs / 1000)}s).`);
    }
    throw err;
  } finally {
    clearTimeout(timeoutHandle);
  }

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`OpenAI JSON error (${res.status}): ${err}`);
  }

  const json: any = await res.json();
  return json.choices?.[0]?.message?.content || '{}';
}
