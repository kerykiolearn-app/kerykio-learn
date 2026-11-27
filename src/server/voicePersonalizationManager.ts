import crypto from 'crypto';
import type { LearningEventInput } from './adaptiveLearningEngine.ts';
import {
  containsSensitiveMemoryData,
  type AssembledAiContext,
  type LanguagePracticeContextPayload
} from './personalizationBrain.ts';
import type { TutorAgentMode } from '../types/index.ts';

export interface ElevenLabsIntegrationCapabilities {
  authoritativeBackend: 'kerykio_learn_backend';
  providerRole: 'real_time_voice_agent_transport';
  sessionAuthModes: Array<'webrtc_conversation_token' | 'websocket_signed_url'>;
  dynamicVariablesSupported: {
    standardMaya: boolean;
    languagePractice: boolean;
    languagePracticeInitKeys: string[];
  };
  overridesSupported: {
    standardMaya: boolean;
    languagePractice: boolean;
  };
  midSessionContextUpdates: {
    supported: boolean;
    method: 'sendContextualUpdate';
    deduplicatedByFingerprint: boolean;
  };
  conversationIdExposedVia: Array<'onConnect' | 'getId'>;
  transcriptRetrieval: 'client_sdk_onMessage_stream_and_kerykio_backend_persistence';
  webhooks: {
    endpoint: string;
    configured: boolean;
    requiresPublicUrlAndSecret: boolean;
    hmacVerification: 'elevenlabs-signature';
  };
  audioStorageOnBackend: false;
  kerykioBackendResponsibilities: string[];
}

export function describeElevenLabsCapabilities(options: {
  webhookSecretConfigured: boolean;
}): ElevenLabsIntegrationCapabilities {
  return {
    authoritativeBackend: 'kerykio_learn_backend',
    providerRole: 'real_time_voice_agent_transport',
    sessionAuthModes: ['webrtc_conversation_token', 'websocket_signed_url'],
    dynamicVariablesSupported: {
      standardMaya: true,
      languagePractice: true,
      languagePracticeInitKeys: ['user_name']
    },
    overridesSupported: {
      standardMaya: true,
      languagePractice: false
    },
    midSessionContextUpdates: {
      supported: true,
      method: 'sendContextualUpdate',
      deduplicatedByFingerprint: true
    },
    conversationIdExposedVia: ['onConnect', 'getId'],
    transcriptRetrieval: 'client_sdk_onMessage_stream_and_kerykio_backend_persistence',
    webhooks: {
      endpoint: '/api/tutor/maya/webhook',
      configured: options.webhookSecretConfigured,
      requiresPublicUrlAndSecret: true,
      hmacVerification: 'elevenlabs-signature'
    },
    audioStorageOnBackend: false,
    kerykioBackendResponsibilities: [
      'user_identity_resolution',
      'personalization_brain_assembly',
      'adaptive_learning_updates',
      'long_term_memory_and_candidates',
      'conversation_persistence_and_summaries',
      'transient_isolation'
    ]
  };
}

function clampSingleLine(text: string, maxChars: number): string {
  const cleaned = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxChars - 1)).trim()}…`;
}

export interface VoiceSessionPersonalizationPayload {
  dynamicVariablesPatch: {
    response_length: string;
    relevant_memories: string;
    learning_progress: string;
    conversation_continuity: string;
  };
  contextualUpdate?: string;
  contextualUpdateFingerprint?: string;
}

export function buildVoiceSessionPersonalizationPayload(
  brainCtx: AssembledAiContext,
  options: {
    agentMode: TutorAgentMode;
    isReconnect?: boolean;
    activeTopic?: string;
    activeSubject?: string;
    languagePracticeContext?: LanguagePracticeContextPayload;
    mistakeContext?: { subject?: string; topic?: string; mistakeDescription?: string } | null;
  }
): VoiceSessionPersonalizationPayload {
  if (!brainCtx.isPersonalized) {
    return {
      dynamicVariablesPatch: {
        response_length: 'automatic',
        relevant_memories: '',
        learning_progress: '',
        conversation_continuity: ''
      },
      contextualUpdate: undefined,
      contextualUpdateFingerprint: undefined
    };
  }

  const prefs = brainCtx.record.educationAndLearningPreferences;
  const responseLengthLabel =
    prefs.responseLengthMode === 'manual'
      ? prefs.responseLength === 'concise'
        ? 'short'
        : prefs.responseLength === 'comprehensive'
        ? 'detailed'
        : prefs.responseLength || 'automatic'
      : 'automatic';

  const sanitizedMemories = (brainCtx.relevantMemories || [])
    .filter((m) => m && typeof m.content === 'string' && !containsSensitiveMemoryData(m.content))
    .slice(0, 4)
    .map((m) => clampSingleLine(m.content, 72));
  const relevantMemoriesText = clampSingleLine(sanitizedMemories.join(' | '), 320);

  const progressParts: string[] = [];
  const topProf = brainCtx.relevantSubjectProficiency?.[0];
  if (topProf) {
    const struggleList = (topProf.areasRequiringPractice || topProf.strugglingTopics || []).slice(0, 2);
    progressParts.push(
      `${topProf.subject}: ${topProf.estimatedLevel} (${topProf.confidence})` +
        (struggleList.length > 0 ? `, ćwiczyć: ${struggleList.join(', ')}` : '')
    );
  }
  const topGoal = brainCtx.record.learningPerformance?.activeGoals?.[0];
  if (topGoal?.title) {
    progressParts.push(`Cel: ${topGoal.title}`);
  }
  const learningProgressText = clampSingleLine(progressParts.join(' | '), 320);

  const win = brainCtx.conversationWindow;
  const hasContinuity =
    Boolean(options.isReconnect) ||
    Boolean(win?.restoredAcrossSession) ||
    (Array.isArray(win?.recentMessages) && win.recentMessages.length >= 2) ||
    Boolean(win?.rollingSummary?.summaryText);

  let continuityText = '';
  if (hasContinuity && win) {
    const parts: string[] = [];
    if (win.rollingSummary?.summaryText) {
      parts.push(`Skrót wcześniejszej rozmowy: ${win.rollingSummary.summaryText}`);
    }
    const tail = (win.recentMessages || [])
      .slice(-2)
      .map((m) => `${m.role === 'user' ? 'Uczeń' : 'Maya'}: ${clampSingleLine(m.text, 90)}`);
    if (tail.length > 0) {
      parts.push(`Ostatnie tury: ${tail.join(' / ')}`);
    }
    continuityText = clampSingleLine(parts.join(' | '), 450);
  }

  let contextualUpdate: string | undefined;

  if (options.agentMode === 'MAYA_LANGUAGE_PRACTICE') {
    const lp = options.languagePracticeContext;
    if (lp) {
      const hasVerifiedLanguageData =
        lp.knownCefrLevel !== 'unknown' ||
        Boolean(lp.targetLanguage) ||
        lp.languageGoals.length > 0 ||
        lp.vocabularyIntroduced.length > 0 ||
        lp.recurringMistakes.length > 0 ||
        lp.relevantMemories.length > 0;

      if (hasVerifiedLanguageData) {
        const lines: string[] = ['KERYKIO PERSONALIZATION CONTEXT (silent background context):'];
        if (lp.targetLanguage) {
          lines.push(`Target language: ${lp.targetLanguage}.`);
        }
        if (lp.knownCefrLevel !== 'unknown') {
          lines.push(`Verified CEFR level: ${lp.knownCefrLevel} (${lp.confidence}).`);
        } else {
          lines.push('CEFR level not verified yet — assess naturally if needed.');
        }
        lines.push(`Correction preference: ${lp.preferredCorrectionStyle}; response length: ${responseLengthLabel}.`);
        if (lp.languageGoals.length > 0) {
          lines.push(`Goals: ${lp.languageGoals.slice(0, 2).join('; ')}.`);
        }
        if (lp.recurringMistakes.length > 0) {
          lines.push(`Recurring mistakes to reinforce gently: ${lp.recurringMistakes.slice(0, 2).join('; ')}.`);
        }
        if (lp.vocabularyIntroduced.length > 0) {
          lines.push(`Recent vocabulary: ${lp.vocabularyIntroduced.slice(-6).join(', ')}.`);
        }
        if (continuityText) {
          lines.push(`Previous session continuity: ${continuityText}`);
        }
        contextualUpdate = clampSingleLine(lines.join(' '), 550);
      }
    }
  } else {
    const ctxLines: string[] = ['KERYKIO PERSONALIZATION CONTEXT (silent background context):'];
    const profileRec: Record<string, any> = (brainCtx.record.profile as Record<string, any>) || {};
    const studentName = String(profileRec.preferredName || '').trim();
    const eduLevel = String(profileRec.educationLevel || '').trim();
    const subjectsList: string[] = Array.isArray(profileRec.subjects)
      ? profileRec.subjects.filter((s: unknown) => typeof s === 'string' && s.trim())
      : [];

    if (studentName) {
      ctxLines.push(`Uczeń: ${studentName}.`);
    }
    if (eduLevel && eduLevel !== 'auto') {
      ctxLines.push(`Poziom edukacji: ${eduLevel}.`);
    }
    if (subjectsList.length > 0) {
      ctxLines.push(`Przedmioty: ${subjectsList.slice(0, 4).join(', ')}.`);
    }
    if (continuityText) {
      ctxLines.push(`Kontynuacja aktywnej rozmowy: ${continuityText}`);
    }
    if (options.mistakeContext?.mistakeDescription) {
      ctxLines.push(
        `Omawiany błąd (${options.mistakeContext.subject || 'ogólne'} — ${options.mistakeContext.topic || 'temat'}): ${clampSingleLine(options.mistakeContext.mistakeDescription, 120)}`
      );
    } else if (options.activeTopic || options.activeSubject) {
      ctxLines.push(
        `Aktywny temat sesji: ${[options.activeSubject, options.activeTopic].filter(Boolean).join(' — ')}`
      );
    }
    if (relevantMemoriesText) {
      ctxLines.push(`Pamięć o uczniu: ${relevantMemoriesText}`);
    }
    if (learningProgressText) {
      ctxLines.push(`Postępy: ${learningProgressText}`);
    }
    ctxLines.push(`Preferowana długość wyjaśnień: ${responseLengthLabel}.`);
    contextualUpdate = clampSingleLine(ctxLines.join(' | '), 550);
  }

  const contextualUpdateFingerprint = contextualUpdate
    ? crypto.createHash('sha256').update(contextualUpdate).digest('hex').slice(0, 16)
    : undefined;

  return {
    dynamicVariablesPatch: {
      response_length: responseLengthLabel,
      relevant_memories: relevantMemoriesText,
      learning_progress: learningProgressText,
      conversation_continuity: continuityText
    },
    contextualUpdate,
    contextualUpdateFingerprint
  };
}

export interface VoiceTranscriptMessageInput {
  id?: string;
  sender?: string;
  speaker?: string;
  role?: string;
  text: string;
  timestamp?: string;
}

const UNDERSTANDING_SIGNALS =
  /\b(?:rozumiem|juz\s+wiem|teraz\s+jasne|wszystko\s+jasne|zalapalem|zalapalam|got\s+it|makes\s+sense|i\s+understand)\b/i;
const DIFFICULTY_SIGNALS =
  /\b(?:nie\s+rozumiem|pogubilem\s+sie|pogubilam\s+sie|myle\s+sie|trudne|za\s+trudne|struggle|confused|hard\s+for\s+me)\b/i;

function normalizeAsciiForSignals(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/ą/g, 'a')
    .replace(/ć/g, 'c')
    .replace(/ę/g, 'e')
    .replace(/ł/g, 'l')
    .replace(/ń/g, 'n')
    .replace(/ó/g, 'o')
    .replace(/ś/g, 's')
    .replace(/[źż]/g, 'z');
}

export function extractVoiceSessionLearningOutcomes(params: {
  conversationId: string;
  agentMode?: string;
  detectedSubject?: string;
  detectedTopic?: string;
  targetLanguage?: string;
  durationSeconds?: number;
  messages: VoiceTranscriptMessageInput[];
}): {
  hasSubstantiveUserTurns: boolean;
  userTurnsCount: number;
  learningEvent: LearningEventInput | null;
} {
  const userTurns = (Array.isArray(params.messages) ? params.messages : []).filter((m) => {
    const role = String(m?.sender || m?.speaker || m?.role || '').toLowerCase();
    return role === 'user' && typeof m?.text === 'string' && m.text.trim().length > 0;
  });

  if (userTurns.length === 0) {
    return {
      hasSubstantiveUserTurns: false,
      userTurnsCount: 0,
      learningEvent: null
    };
  }

  let positiveHits = 0;
  let difficultyHits = 0;
  for (const turn of userTurns) {
    const norm = normalizeAsciiForSignals(turn.text);
    if (UNDERSTANDING_SIGNALS.test(norm)) positiveHits += 1;
    if (DIFFICULTY_SIGNALS.test(norm)) difficultyHits += 1;
  }

  const demonstratedUnderstanding =
    userTurns.length >= 2 && (positiveHits > difficultyHits || (positiveHits >= 1 && difficultyHits === 0));
  const durationMinutes =
    typeof params.durationSeconds === 'number' && Number.isFinite(params.durationSeconds)
      ? Math.max(0, Number((params.durationSeconds / 60).toFixed(2)))
      : undefined;

  const isLanguagePractice = params.agentMode === 'MAYA_LANGUAGE_PRACTICE';
  const cleanIdSeed = `${params.conversationId}:${userTurns.length}:${isLanguagePractice ? 'lp' : 'tutor'}`;
  const eventId = `voice_${crypto.createHash('sha256').update(cleanIdSeed).digest('hex').slice(0, 20)}`;

  if (isLanguagePractice) {
    const langName = params.targetLanguage || params.detectedSubject || 'Język obcy';
    return {
      hasSubstantiveUserTurns: true,
      userTurnsCount: userTurns.length,
      learningEvent: {
        eventId,
        type: 'language_practice_completed',
        sessionId: params.conversationId,
        language: langName,
        subject: langName,
        topic: params.detectedTopic || 'Rozmowa językowa',
        durationMinutes,
        demonstratedUnderstanding,
        ...(difficultyHits > 0 && params.detectedTopic
          ? { recurringMistakes: [params.detectedTopic] }
          : {})
      }
    };
  }

  const cleanSubject = String(params.detectedSubject || 'Wiedza ogólna').trim() || 'Wiedza ogólna';
  const cleanTopic = String(params.detectedTopic || 'Rozmowa z Tutorem').trim() || 'Rozmowa z Tutorem';
  return {
    hasSubstantiveUserTurns: true,
    userTurnsCount: userTurns.length,
    learningEvent: {
      eventId,
      type: 'tutor_session_completed',
      sessionId: params.conversationId,
      subject: cleanSubject,
      topic: cleanTopic,
      durationMinutes,
      demonstratedUnderstanding,
      ...(difficultyHits > 0 && cleanTopic ? { concepts: [cleanTopic] } : {})
    }
  };
}

/**
 * Verifies an incoming ElevenLabs post-call webhook HMAC signature:
 * header format: "t=<unix_timestamp>,v0=<hmac_sha256_hex>" over `${t}.${rawBody}`.
 */
export function verifyElevenLabsWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  secret: string,
  toleranceSeconds = 300
): boolean {
  if (!secret || typeof signatureHeader !== 'string' || !signatureHeader.trim()) {
    return false;
  }

  const parts = signatureHeader.split(',').map((p) => p.trim());
  let timestampStr = '';
  let providedHex = '';
  for (const part of parts) {
    if (part.startsWith('t=')) {
      timestampStr = part.slice(2).trim();
    } else if (part.startsWith('v0=')) {
      providedHex = part.slice(3).trim();
    }
  }

  if (!timestampStr || !providedHex || !/^\d+$/.test(timestampStr) || !/^[a-f0-9]+$/i.test(providedHex)) {
    return false;
  }

  const tsNum = Number(timestampStr);
  const tsMs = tsNum > 1e12 ? tsNum : tsNum * 1000;
  if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > toleranceSeconds * 1000) {
    return false;
  }

  const signedPayload = `${timestampStr}.${rawBody}`;
  const expectedHex = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');

  const a = Buffer.from(providedHex.toLowerCase(), 'utf8');
  const b = Buffer.from(expectedHex.toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
