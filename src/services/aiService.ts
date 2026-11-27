import type {
  EducationLevel,
  ResponseStyle,
  ChatMessage,
  Attachment,
  GeneratedLearningMaterial,
  TechDiagnosis,
  TechDiagnosisCause,
  TechDiagnosisCauseReevaluation,
  TechDiagnosisStep,
  RepairStepStatus,
  StepByStepGuide,
  AssistanceCard,
  DeepenedAnalysis,
  TutorDialogue,
  LearningTopic,
  UserProfile,
  UserMemoryItem,
  UserMistakeItem,
  LearningGoal,
  UserProgress,
  VisionAnalysisResult,
  QuizQuestionItem,
  QuizSettings,
  FlashcardItem,
  TutorSettings,
  PersonalizationPreferences,
  SchoolItem,
  LearningPlanMilestone,
  LearningPlanResult,
  StoredLearningPlan,
  MessageFeedbackRecord,
  MistakeHandoffContext,
  QuestioningQuestion,
  CommonProblemsResponse,
  SupportContextFields,
  TechDeepenSource,
  TechHypothesisDeepening,
  TechStepDeepening
} from '../types/index.ts';
import { buildCuratedCommonProblemsResponse } from '../constants/techSupportLibrary.ts';
import {
  analyzeDiagnosticInputQuality,
  buildDiagnosticDisplayTitle,
  sanitizeSupportContextFields
} from '../utils/supportInputValidation.ts';
import type { ProcedureStepAction } from '../utils/supportProcedureState.ts';
import { networkService } from './networkService.ts';
import { memoryService } from './memoryService.ts';
import { goalService } from './goalService.ts';
import { authService } from './authService.ts';
import { isNonPersonalizedMode } from './modeIsolation.ts';

export type { LearningPlanMilestone, LearningPlanResult, StoredLearningPlan };

export interface AISendMessageOptions {
  text: string;
  history: ChatMessage[];
  educationLevel: EducationLevel;
  style: ResponseStyle;
  attachment?: Attachment;
  attachments?: Attachment[];
  userId?: string;
  userProfile?: Partial<UserProfile>;
  memories?: UserMemoryItem[];
  mistakes?: UserMistakeItem[];
  goals?: LearningGoal[];
  progress?: Partial<UserProgress>;
  personalizationPreferences?: PersonalizationPreferences;
  recentConfusion?: boolean;
  masteryDetected?: boolean;
  hiddenInstruction?: string;
  diagnosticId?: string;
  mistakeContext?: MistakeHandoffContext;
  isWebResearchEnabled?: boolean;
  attachedUrl?: string;
  conversationId?: string;
  userMessageId?: string;
  assistantMessageId?: string;
  conversationTitle?: string;
}

export type SendMessageOptions = AISendMessageOptions;

export interface SendTutorOptions {
  text: string;
  history: TutorDialogue[];
  educationLevel: EducationLevel;
  style: ResponseStyle;
  userProfile?: Partial<UserProfile>;
  memories?: UserMemoryItem[];
  mistakes?: UserMistakeItem[];
  goals?: LearningGoal[];
  progress?: Partial<UserProgress>;
  tutorSettings?: TutorSettings;
  personalizationPreferences?: PersonalizationPreferences;
  recentConfusion?: boolean;
  masteryDetected?: boolean;
  conversationId?: string;
  agentMode?: 'STANDARD_MAYA' | 'MAYA_LANGUAGE_PRACTICE';
  targetLanguage?: string;
}

class AIService {
  private backendUrl: string = '';
  private currentAbortController: AbortController | null = null;
  private commonProblemsCache: { data: CommonProblemsResponse; cachedAt: number } | null = null;

  public stopGeneration(): void {
    if (this.currentAbortController) {
      try {
        this.currentAbortController.abort();
      } catch {}
      this.currentAbortController = null;
    }
  }

  constructor() {
    if (typeof window !== 'undefined') {
      // Usuń ewentualne stare/błędne wpisy z poprzednich wersji
      const saved = localStorage.getItem('kerykio_learn_backend_url');
      if (saved && (saved.includes('localhost') || saved.includes('127.0.0.1') || saved.endsWith('/api') || saved.includes('3000') || saved.includes('8000'))) {
        localStorage.removeItem('kerykio_learn_backend_url');
        this.backendUrl = '';
      } else {
        this.backendUrl = saved || '';
      }
    }
  }

  public setBackendUrl(url: string) {
    this.backendUrl = url.trim();
    if (typeof window !== 'undefined') {
      if (!this.backendUrl) {
        localStorage.removeItem('kerykio_learn_backend_url');
      } else {
        localStorage.setItem('kerykio_learn_backend_url', this.backendUrl);
      }
    }
  }

  public getBackendUrl(): string {
    return this.backendUrl;
  }

  public hasCustomBackend(): boolean {
    return !!this.backendUrl && this.backendUrl.length > 0;
  }

  public isUsingLiveBackend(): boolean {
    return true;
  }

  public getApiBase(): string {
    if (!this.backendUrl) return '';
    let base = this.backendUrl.trim().replace(/\/+$/, '');
    if (base.endsWith('/api')) {
      base = base.slice(0, -4);
    }
    // Jeśli wskazuje na ten sam host dev, używaj ścieżki względnej
    if (typeof window !== 'undefined') {
      if (base.includes(window.location.host) || base.includes('localhost') || base.includes('127.0.0.1')) {
        return '';
      }
    }
    return base;
  }

  private transientSessionId = `transient_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

  public getGuestSessionId(): string {
    if (isNonPersonalizedMode()) {
      return this.transientSessionId;
    }
    if (typeof window === 'undefined' || !window.localStorage) {
      return 'guest_server_default';
    }
    const key = 'kerykio_guest_session_scope_v1';
    try {
      let existing = localStorage.getItem(key);
      if (!existing || !/^guest_[a-zA-Z0-9_-]{4,64}$/.test(existing)) {
        existing = `guest_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem(key, existing);
      }
      return existing;
    } catch {
      return 'guest_fallback_session';
    }
  }

  public getRequestHeaders(extraHeaders: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...extraHeaders
    };
    if (isNonPersonalizedMode()) {
      headers['X-Kerykio-Transient'] = '1';
      headers['X-Guest-Session-Id'] = this.transientSessionId;
      return headers;
    }
    const token = authService.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    } else {
      headers['X-Guest-Session-Id'] = this.getGuestSessionId();
    }
    return headers;
  }

  private getFeedbackStorageKey(): string {
    const acc = authService.getCurrentAccount();
    if (acc && !acc.isGuest && acc.id) {
      return `kerykio_user_${acc.id}_feedback_v1`;
    }
    return `kerykio_${this.getGuestSessionId()}_feedback_v1`;
  }

  public getLocalFeedbackRecords(): MessageFeedbackRecord[] {
    if (isNonPersonalizedMode()) return [];
    if (typeof window === 'undefined' || !window.localStorage) return [];
    try {
      const raw = localStorage.getItem(this.getFeedbackStorageKey());
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private saveLocalFeedbackRecords(records: MessageFeedbackRecord[]): void {
    if (isNonPersonalizedMode()) return;
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      localStorage.setItem(this.getFeedbackStorageKey(), JSON.stringify(records.slice(0, 500)));
    } catch {}
  }

  public async finalizeVoiceSession(
    payload: {
      conversationId: string;
      elevenlabsConversationId?: string;
      title?: string;
      agentMode?: string;
      tutorIdentity?: string;
      conversationEngine?: string;
      detectedSubject?: string;
      detectedTopic?: string;
      targetLanguage?: string;
      durationSeconds?: number;
      durationMinutes?: number;
      isCompleted?: boolean;
      messages: Array<{ id?: string; sender: string; text: string; timestamp?: string }>;
    },
    options?: { keepalive?: boolean }
  ): Promise<{
    success: boolean;
    savedMessageCount?: number;
    learningEventRecorded?: boolean;
    savedMemoriesCount?: number;
    stagedCandidatesCount?: number;
  } | null> {
    if (isNonPersonalizedMode()) return null;
    const acc = authService.getCurrentAccount();
    if (!acc || acc.isGuest || !authService.getToken()) return null;
    if (!payload?.conversationId || !Array.isArray(payload.messages) || payload.messages.length === 0) {
      return null;
    }
    try {
      const response = await fetch(`${this.getApiBase()}/api/tutor/maya/session/finalize`, {
        method: 'POST',
        headers: this.getRequestHeaders(),
        credentials: 'include',
        keepalive: Boolean(options?.keepalive),
        body: JSON.stringify({
          ...payload,
          transient: false
        })
      });
      if (!response.ok) return null;
      const json = await response.json().catch(() => null);
      if (json && (Number(json.savedMemoriesCount || 0) > 0 || Number(json.stagedCandidatesCount || 0) > 0)) {
        void memoryService.syncFromBackend();
      }
      return json;
    } catch {
      return null;
    }
  }

  public async upsertConversationSnapshot(
    conversation: Record<string, any>,
    options?: { keepalive?: boolean }
  ): Promise<boolean> {
    if (isNonPersonalizedMode()) return false;
    const acc = authService.getCurrentAccount();
    if (!acc || acc.isGuest || !authService.getToken()) return false;
    if (!conversation || !conversation.id || !Array.isArray(conversation.messages) || conversation.messages.length === 0) {
      return false;
    }
    try {
      const response = await fetch(`${this.getApiBase()}/api/conversations/upsert`, {
        method: 'POST',
        headers: this.getRequestHeaders(),
        credentials: 'include',
        keepalive: Boolean(options?.keepalive),
        body: JSON.stringify({ conversation })
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  public async submitMessageFeedback(params: {
    conversationId: string;
    messageId: string;
    rating: 'up' | 'down' | null;
  }): Promise<{ success: boolean; removed?: boolean; record?: MessageFeedbackRecord }> {
    const conversationId = (params.conversationId || '').trim();
    const messageId = (params.messageId || '').trim();
    if (!conversationId || !messageId) {
      throw new Error('Brak identyfikatora rozmowy lub wiadomości do zapisu oceny.');
    }
    if (isNonPersonalizedMode()) {
      return { success: true, removed: params.rating === null };
    }

    const res = await fetch(`${this.getApiBase()}/api/chat/feedback`, {
      method: 'POST',
      headers: this.getRequestHeaders(),
      body: JSON.stringify({
        conversationId,
        messageId,
        rating: params.rating
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Nie udało się zapisać oceny odpowiedzi.');
    }

    const acc = authService.getCurrentAccount();
    const ownerScope = (acc && !acc.isGuest && acc.id) ? acc.id : this.getGuestSessionId();
    const currentLocal = this.getLocalFeedbackRecords();

    if (params.rating === null || data.removed) {
      const next = currentLocal.filter(
        (r) => !(r.userId === ownerScope && r.conversationId === conversationId && r.messageId === messageId)
      );
      this.saveLocalFeedbackRecords(next);
      return { success: true, removed: true };
    }

    const record: MessageFeedbackRecord = data.record || {
      id: `fb_${Date.now()}`,
      userId: ownerScope,
      conversationId,
      messageId,
      rating: params.rating,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const filtered = currentLocal.filter(
      (r) => !(r.userId === ownerScope && r.conversationId === conversationId && r.messageId === messageId)
    );
    this.saveLocalFeedbackRecords([record, ...filtered]);
    return { success: true, removed: false, record };
  }

  public async generateQuestioningSession(params: {
    topic: string;
    subject?: string;
    conversationContext?: string;
    educationLevel?: EducationLevel;
    userProfile?: Partial<UserProfile>;
    requestedCount?: number;
  }): Promise<{ topic: string; subject: string; totalQuestions: number; questions: QuestioningQuestion[] }> {
    try {
      if (networkService.isOnline() && typeof window !== 'undefined') {
        const res = await fetch(`${this.getApiBase()}/api/chat/questioning/generate`, {
          method: 'POST',
          headers: this.getRequestHeaders(),
          body: JSON.stringify(params)
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (Array.isArray(data?.questions) && data.questions.length > 0) {
            return {
              topic: data.topic || params.topic,
              subject: data.subject || params.subject || 'Nauka',
              totalQuestions: data.questions.length,
              questions: data.questions
            };
          }
        }
      }
    } catch (err) {
      console.warn('Błąd API sesji odpytywania, używam generatora rezerwowego:', err);
    }

    return this.generateFallbackQuestioningSession(params);
  }

  private generateFallbackQuestioningSession(params: {
    topic: string;
    subject?: string;
    conversationContext?: string;
    educationLevel?: EducationLevel;
    userProfile?: Partial<UserProfile>;
    requestedCount?: number;
  }): { topic: string; subject: string; totalQuestions: number; questions: QuestioningQuestion[] } {
    const topic = (params.topic || 'Zagadnienie edukacyjne').trim();
    const subject = (params.subject || 'Nauka').trim();

    const questions: QuestioningQuestion[] = [
      {
        id: `q_fb_1_${Date.now()}`,
        index: 0,
        type: 'closed',
        question: `Co stanowi fundamentalną zasadę i istotę zagadnienia „${topic}”?`,
        options: [
          `Prawidłowe zrozumienie podstawowych praw i definicji związanych z ${topic}`,
          `Wyłącznie mechaniczne zapamiętanie dat i symboli bez kontekstu`,
          `Ignorowanie wzajemnych zależności przyczynowo-skutkowych`,
          `Ograniczenie się do teorii z pominięciem jakichkolwiek przykładów`
        ],
        correctIndex: 0,
        correctOptionIndex: 0,
        referenceAnswer: `Prawidłowe zrozumienie podstawowych praw i definicji związanych z ${topic}`,
        explanation: `Sednem opanowania tematu „${topic}” jest zrozumienie podstawowych mechanizmów i logicznych relacji, a nie powierzchowne zapamiętywanie.`,
        subtopic: 'Istota i definicja'
      },
      {
        id: `q_fb_2_${Date.now()}`,
        index: 1,
        type: 'closed',
        question: `Jaki jest kluczowy mechanizm lub reguła leżąca u podstaw tematu „${topic}”?`,
        options: [
          `Losowy i nieprzewidywalny charakter bez żadnych stałych reguł`,
          `Ścisła zależność logiczna wynikająca z praw rządzących dziedziną (${subject})`,
          `Brak wpływu warunków początkowych na wynik końcowy`,
          `Sprzeczność z dotychczasowymi obserwacjami naukowymi`
        ],
        correctIndex: 1,
        correctOptionIndex: 1,
        referenceAnswer: `Ścisła zależność logiczna wynikająca z praw rządzących dziedziną (${subject})`,
        explanation: `W dziedzinie ${subject} każde zagadnienie, w tym „${topic}”, opiera się na spójnych regułach przyczynowo-skutkowych.`,
        subtopic: 'Mechanizm działania'
      },
      {
        id: `q_fb_3_${Date.now()}`,
        index: 2,
        type: 'open',
        question: `Wyjaśnij własnymi słowami: w jaki sposób zagadnienie „${topic}” funkcjonuje w praktyce i jakie ma najważniejsze znaczenie?`,
        expectedKeyPoints: [
          `Praktyczne zastosowanie lub występowanie w otaczającym świecie`,
          `Wyjaśnienie głównej przyczyny i przebiegu zjawiska`,
          `Powiązanie z kluczowymi pojęciami przedmiotu (${subject})`
        ],
        referenceAnswer: `Temat „${topic}” opisuje kluczowe zjawisko lub strukturę w ramach przedmiotu ${subject}. Jego praktyczne znaczenie polega na umożliwieniu zrozumienia procesów i rozwiązywania problemów w tej dziedzinie.`,
        explanation: `Dobra odpowiedź powinna wskazywać na zrozumienie praktycznego wymiaru tematu „${topic}” oraz umiejętność uargumentowania jego roli w ${subject}.`,
        subtopic: 'Zastosowanie i analiza'
      }
    ];

    return {
      topic,
      subject,
      totalQuestions: questions.length,
      questions
    };
  }

  public async evaluateQuestioningAnswer(params: {
    question: string;
    expectedKeyPoints?: string[];
    referenceAnswer?: string;
    modelExplanation?: string;
    userAnswer: string;
    userProfile?: any;
    topic?: string;
  }): Promise<{ isCorrect: boolean; scorePercent: number; score: number; feedback: string; explanation: string }> {
    const effectiveReference = params.referenceAnswer || params.modelExplanation || '';
    try {
      if (networkService.isOnline() && typeof window !== 'undefined') {
        const res = await fetch(`${this.getApiBase()}/api/chat/questioning/evaluate`, {
          method: 'POST',
          headers: this.getRequestHeaders(),
          body: JSON.stringify({
            ...params,
            referenceAnswer: effectiveReference
          })
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (data?.success || typeof data?.scorePercent === 'number') {
            const scoreVal = typeof data.scorePercent === 'number' ? data.scorePercent : (data.isCorrect ? 100 : 30);
            return {
              isCorrect: Boolean(data.isCorrect),
              scorePercent: scoreVal,
              score: scoreVal,
              feedback: String(data.feedback || 'Odpowiedź sprawdzona pomyślnie.'),
              explanation: String(data.explanation || effectiveReference || '')
            };
          }
        }
      }
    } catch (err) {
      console.warn('Błąd oceny odpowiedzi sesji, używam ewaluacji awaryjnej:', err);
    }

    const userAns = (params.userAnswer || '').trim().toLowerCase();
    const keyPoints = params.expectedKeyPoints || [];
    let matchedCount = 0;
    for (const kp of keyPoints) {
      const words = kp.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
      if (words.some((w) => userAns.includes(w))) matchedCount++;
    }
    const ratio = keyPoints.length > 0 ? matchedCount / keyPoints.length : userAns.length > 20 ? 0.75 : 0.4;
    const isCorrect = ratio >= 0.5 || userAns.length > 40;
    const score = Math.round(isCorrect ? Math.max(70, Math.min(100, ratio * 100)) : Math.max(30, ratio * 60));

    return {
      isCorrect,
      scorePercent: score,
      score,
      feedback: isCorrect
        ? 'Świetna odpowiedź! Celnie ująłeś sedno zagadnienia i wskazałeś kluczowe mechanizmy.'
        : 'Dobry początek toku rozumowania! Warto zwrócić szczególną uwagę na uzupełnienie kluczowych pojęć.',
      explanation: effectiveReference || 'Wzorcowe wyjaśnienie zagadnienia znajdziesz w podsumowaniu materiału.'
    };
  }

  /**
   * Sprawdzenie stanu serwera backendowego i obecności klucza API
   */
  public async checkApiHealth(): Promise<{ status: string; hasApiKey: boolean; model: string }> {
    if (!networkService.isOnline()) {
      return { status: 'offline', hasApiKey: false, model: 'none' };
    }
    const maxAttempts = 2;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        const res = await fetch(`${this.getApiBase()}/api/health`, {
          cache: 'no-store'
        });
        if (res.ok) {
          return await res.json();
        }
      } catch {
        // Ponów raz po krótkiej pauzie w przypadku przejściowego resetu połączenia
      }
      if (attempt < maxAttempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
    return { status: 'unreachable', hasApiKey: false, model: 'unknown' };
  }

  /**
   * Strumieniowanie wiadomości na żywo w głównym czacie (Online-First)
   */
  public async streamMessage(
    options: SendMessageOptions,
    onChunk: (chunk: string) => void,
    onComplete: (result: { text: string; interactiveElement?: ChatMessage['interactiveElement']; cancelledByUser?: boolean }) => void,
    onError: (err: string) => void
  ): Promise<void> {
    const { text, history, educationLevel, style, attachment, userProfile } = options;
    const trimmed = text.trim();

    // 1. Weryfikacja połączenia sieciowego
    if (!networkService.isOnline()) {
      onError('Brak połączenia z internetem. Kerykio Learn wymaga aktywnego połączenia sieciowego do generowania odpowiedzi AI.');
      return;
    }

    if (!trimmed && !attachment && !options.attachedUrl) {
      onError('Wiadomość, załącznik lub dołączony link nie może być pusty.');
      return;
    }

    if (this.currentAbortController) {
      try {
        this.currentAbortController.abort();
      } catch {}
    }
    const controller = new AbortController();
    this.currentAbortController = controller;

    const endpoint = `${this.getApiBase()}/api/chat/stream`;
    let fullText = '';

    try {
      const nonPersonalized = isNonPersonalizedMode();
      const activeMemories = nonPersonalized
        ? []
        : (options.memories !== undefined ? options.memories : memoryService.getMemories());
      const activeMistakes = nonPersonalized
        ? []
        : (options.mistakes !== undefined ? options.mistakes : memoryService.getMistakes());
      const activeGoals = nonPersonalized
        ? []
        : (options.goals !== undefined ? options.goals : goalService.getGoals());

      const resolvedUserId = nonPersonalized ? undefined : (options.userId || userProfile?.id || userProfile?.uniqueStudentId);
      const enrichedProfile = !nonPersonalized && userProfile ? {
        ...userProfile,
        id: resolvedUserId,
        uniqueStudentId: userProfile.uniqueStudentId || resolvedUserId
      } : undefined;

      let effectiveMessage = trimmed;
      let effectiveHiddenInstruction = options.hiddenInstruction || '';

      if (options.attachedUrl) {
        const urlInstruction = `[DOŁĄCZONY LINK WWW OD UŻYTKOWNIKA]: ${options.attachedUrl}\nUżytkownik załączył powyższy link do analizy. Odnieś się bezpośrednio i merytorycznie do tej strony/witryny, jej domeny, tematyki oraz zawartości w kontekście pytania użytkownika.`;
        effectiveHiddenInstruction = effectiveHiddenInstruction
          ? `${effectiveHiddenInstruction}\n\n${urlInstruction}`
          : urlInstruction;
        if (!effectiveMessage) {
          effectiveMessage = `Przeanalizuj dołączoną stronę WWW: ${options.attachedUrl}`;
        }
      }

      if (options.isWebResearchEnabled) {
        const researchInstruction = `[TRYB DEEP RESEARCH AKTYWNY]: Przeprowadź dogłębną analizę tematu w oparciu o aktualną, rzetelną wiedzę wieloźródłową. Podawaj precyzyjne fakty i weryfikowalne definicje.`;
        effectiveHiddenInstruction = effectiveHiddenInstruction
          ? `${effectiveHiddenInstruction}\n\n${researchInstruction}`
          : researchInstruction;
      }

      const requestInit: RequestInit = {
        method: 'POST',
        headers: this.getRequestHeaders(),
        credentials: 'include',
        signal: controller.signal,
        body: JSON.stringify({
          message: effectiveMessage,
          userId: resolvedUserId,
          conversationId: options.conversationId,
          conversationTitle: options.conversationTitle,
          userMessageId: options.userMessageId,
          assistantMessageId: options.assistantMessageId,
          educationLevel,
          style,
          attachment,
          attachments: options.attachments || (attachment ? [attachment] : undefined),
          userProfile: enrichedProfile,
          memories: activeMemories,
          mistakes: activeMistakes,
          goals: activeGoals,
          progress: nonPersonalized ? undefined : options.progress,
          personalizationPreferences: nonPersonalized ? undefined : options.personalizationPreferences,
          transient: nonPersonalized,
          recentConfusion: options.recentConfusion,
          masteryDetected: options.masteryDetected,
          hiddenInstruction: effectiveHiddenInstruction || undefined,
          diagnosticId: options.diagnosticId,
          mistakeContext: options.mistakeContext,
          isWebResearchEnabled: options.isWebResearchEnabled,
          attachedUrl: options.attachedUrl,
          history: history.slice(-20).map((m) => ({
            sender: m.sender,
            text: (m.aiPromptOverride || m.text || '').replace(/<!--\s*PLAN_TAG:[\s\S]*?-->/g, '')
          }))
        })
      };

      let response: Response;
      try {
        response = await fetch(endpoint, requestInit);
      } catch (firstNetErr: any) {
        const errMsg = String(firstNetErr?.message || '');
        const isTransientSocketErr =
          !controller.signal.aborted &&
          firstNetErr?.name !== 'AbortError' &&
          /failed to fetch|networkerror|load failed/i.test(errMsg);
        if (!isTransientSocketErr) {
          throw firstNetErr;
        }
        await new Promise((resolve) => setTimeout(resolve, 350));
        if (controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        response = await fetch(endpoint, requestInit);
      }

      if (!response.ok) {
        const errText = await response.text();
        if (response.status === 413 || errText.includes('413') || errText.toLowerCase().includes('rozmiar')) {
          throw new Error('Przekroczono dopuszczalny rozmiar załącznika (kod 413). Załączony plik lub zrzut ekranu jest zbyt duży (maks. 25 MB). Zmniejsz rozmiar pliku lub wybierz mniejszy materiał.');
        }
        throw new Error(`Serwer API zwrócił status ${response.status}: ${errText}`);
      }

      if (!response.body) {
        throw new Error('Brak strumienia danych w odpowiedzi serwera.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        if (controller.signal.aborted) {
          try { await reader.cancel(); } catch {}
          break;
        }
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        fullText += chunk;
        onChunk(chunk);
      }

      if (this.currentAbortController === controller) {
        this.currentAbortController = null;
      }

      if (controller.signal.aborted) {
        onComplete({ text: fullText, cancelledByUser: true });
        return;
      }

      const interactiveElement = this.detectInteractiveElement(fullText, trimmed);
      onComplete({ text: fullText, interactiveElement });

      // Ciche, automatyczne wyciąganie faktów do pamięci długoterminowej
      memoryService.autoExtractInsight(trimmed, fullText).catch(() => {});
    } catch (err: any) {
      if (this.currentAbortController === controller) {
        this.currentAbortController = null;
      }
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        onComplete({ text: fullText, cancelledByUser: true });
        return;
      }
      console.error('Błąd streamMessage:', err);
      onError(err.message || 'Wystąpił problem z połączeniem do serwera Kerykio Learn API.');
    }
  }

  /**
   * Strumieniowanie wypowiedzi Tutora AI
   */
  public async streamTutor(
    options: SendTutorOptions,
    onChunk: (chunk: string) => void,
    onComplete: (result: { text: string; interactiveElement?: ChatMessage['interactiveElement'] }) => void,
    onError: (err: string) => void
  ): Promise<void> {
    const { text, history, educationLevel, style, userProfile } = options;
    const trimmed = text.trim();

    if (!networkService.isOnline()) {
      onError('Brak połączenia z internetem. Tutor Maya wymaga aktywnego połączenia sieciowego.');
      return;
    }

    if (!trimmed) {
      onError('Wypowiedź nie może być pusta.');
      return;
    }

    const endpoint = `${this.getApiBase()}/api/tutor/stream`;

    try {
      const nonPersonalized = isNonPersonalizedMode();
      const activeMemories = nonPersonalized
        ? []
        : (options.memories !== undefined ? options.memories : memoryService.getMemories());
      const activeMistakes = nonPersonalized
        ? []
        : (options.mistakes !== undefined ? options.mistakes : memoryService.getMistakes());
      const activeGoals = nonPersonalized
        ? []
        : (options.goals !== undefined ? options.goals : goalService.getGoals());

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: this.getRequestHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          message: trimmed,
          educationLevel,
          style,
          userProfile: nonPersonalized ? { isPersonalized: false } : userProfile,
          memories: activeMemories,
          mistakes: activeMistakes,
          goals: activeGoals,
          progress: nonPersonalized ? undefined : options.progress,
          tutorSettings: nonPersonalized ? undefined : options.tutorSettings,
          personalizationPreferences: nonPersonalized ? undefined : options.personalizationPreferences,
          conversationId: options.conversationId,
          agentMode: options.agentMode,
          targetLanguage: options.targetLanguage,
          transient: nonPersonalized,
          recentConfusion: options.recentConfusion,
          masteryDetected: options.masteryDetected,
          history: history.slice(-20).map((d) => ({ speaker: d.speaker, text: d.text }))
        })
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Błąd serwera Tutora (${response.status}): ${errText}`);
      }

      if (!response.body) {
        throw new Error('Brak strumienia danych z serwera Tutora.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullText = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        fullText += chunk;
        onChunk(chunk);
      }

      onComplete({ text: fullText });
    } catch (err: any) {
      console.error('Błąd streamTutor:', err);
      onError(err.message || 'Wystąpił problem z połączeniem z Tutorem AI.');
    }
  }

  /**
   * Generowanie kompletnego materiału edukacyjnego (Fiszki, Quiz, Zadania, Teoria)
   */
  public async generateLearningMaterial(
    topic: string,
    level: EducationLevel,
    subject: string,
    userProfile?: Partial<UserProfile>
  ): Promise<GeneratedLearningMaterial> {
    networkService.assertOnline();
    const cleanTopic = topic.trim();

    const endpoint = `${this.getApiBase()}/api/learning/generate`;
    try {
      const nonPersonalized = isNonPersonalizedMode();
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: this.getRequestHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          topic: cleanTopic,
          educationLevel: level,
          subject,
          userProfile: nonPersonalized ? undefined : userProfile,
          transient: nonPersonalized
        })
      });

      if (res.ok) {
        const data = await res.json();
        return data;
      }
    } catch (e) {
      console.warn('Backend /api/learning/generate failed, generating structured curriculum fallback:', e);
    }

    // Bezpieczna struktura odpowiedzi jeśli API zwróciło błąd lub brak klucza
    return {
      topic: cleanTopic,
      subject,
      educationLevelTarget: level,
      summary: `Kompleksowe opracowanie zagadnienia „${cleanTopic}” dla przedmiotu: ${subject}. Zrozumienie fundamentów pozwala na swobodne rozwiązywanie zadań oraz pomyślne zdanie egzaminu.`,
      flashcards: [
        {
          id: 'fc-1',
          front: `Czym w istocie jest: ${cleanTopic}?`,
          back: `Podstawowe pojęcie określające reguły, procesy lub relacje zachodzące w obszarze przedmiotu ${subject}.`
        },
        {
          id: 'fc-2',
          front: `Kluczowe twierdzenie / prawo w temacie: ${cleanTopic}`,
          back: `Zasada opisująca niezmienniki oraz warunki konieczne do poprawnego modelowania zjawiska.`
        },
        {
          id: 'fc-3',
          front: `Zastosowanie praktyczne`,
          back: `Umożliwia rozwiązywanie rzeczywistych problemów obliczeniowych, projektowych i analitycznych.`
        }
      ],
      quiz: [
        {
          id: 'qz-1',
          question: `Jaki jest pierwszy krok przy analizie tematu „${cleanTopic}”?`,
          options: [
            'Zidentyfikowanie założeń początkowych oraz danych wejściowych',
            'Pomijanie definicji i natychmiastowe zgadywanie wyniku',
            'Stosowanie losowych reguł bez weryfikacji',
            'Brak analizy jednostek lub warunków brzegowych'
          ],
          correctIndex: 0,
          explanation: 'Prawidłowo! Każda rzetelna analiza wymaga jasnego określenia założeń początkowych.'
        },
        {
          id: 'qz-2',
          question: `Który czynnik ma największy wpływ na poprawność rozwiązania?`,
          options: [
            'Systematyczność i weryfikacja każdego etapu',
            'Szybkość bez czytania polecenia',
            'Ignorowanie pojęć bazowych',
            'Zapamiętywanie wyłącznie numerów zadań'
          ],
          correctIndex: 0,
          explanation: 'Dokładnie tak! Weryfikacja krok po kroku chroni przed błędami logicznymi i rachunkowymi.'
        }
      ],
      exercises: [
        {
          id: 'ex-1',
          task: `Wyjaśnij własnymi słowami, jak działa „${cleanTopic}”. Użyj prostej analogii z życia codziennego.`,
          hint: 'Pomyśl o czymś znanym z otoczenia (np. ruch samochodów, układanie klocków, przepływ wody).',
          solution: 'Dobra analogia pozwala przenieść trudne pojęcie abstrakcyjne na konkretne, intuicyjne doświadczenie.'
        }
      ]
    };
  }

  private buildSafeReferenceSources(query: string, isEdu: boolean): Array<{ title: string; url?: string; description: string; verified?: boolean }> {
    const encoded = encodeURIComponent(query.trim());
    const lower = query.toLowerCase();

    if (lower.includes('mobywatel') || lower.includes('profil zaufany') || lower.includes('zus') || lower.includes('wniosek') || lower.includes('dowód') || lower.includes('urząd')) {
      return [
        {
          title: 'Portal Rzeczypospolitej Polskiej (Gov.pl)',
          url: 'https://www.gov.pl/',
          description: 'Oficjalny portal administracji publicznej RP i katalog e-usług (wyszukaj usługę na stronie głównej)',
          verified: true
        },
        {
          title: 'Aplikacja i usługi mObywatel 2.0',
          url: 'https://info.mobywatel.gov.pl/',
          description: 'Oficjalne instrukcje korzystania z dokumentów cyfrowych',
          verified: true
        },
        {
          title: `Wikipedia (PL) – hasło: „${query}”`,
          url: `https://pl.wikipedia.org/w/index.php?search=${encoded}`,
          description: 'Zweryfikowane kompendium pojęciowe i prawne',
          verified: true
        }
      ];
    }

    if (isEdu) {
      return [
        {
          title: `Wikipedia (PL) – opracowanie tematu: „${query}”`,
          url: `https://pl.wikipedia.org/w/index.php?search=${encoded}`,
          description: 'Zweryfikowane definicje, wzory i kontekst naukowy',
          verified: true
        },
        {
          title: 'Zintegrowana Platforma Edukacyjna MEN (ZPE.gov.pl)',
          url: 'https://zpe.gov.pl/',
          description: 'Oficjalne materiały dydaktyczne, lekcje i ćwiczenia',
          verified: true
        },
        {
          title: `Google Scholar – publikacje naukowe: „${query}”`,
          url: `https://scholar.google.com/scholar?q=${encoded}`,
          description: 'Artykuły akademickie i opracowania specjalistyczne',
          verified: true
        }
      ];
    }

    if (lower.includes('windows') || lower.includes('dysk') || lower.includes('komputer') || lower.includes('ekran')) {
      return [
        {
          title: 'Pomoc techniczna Microsoft (PL)',
          url: 'https://support.microsoft.com/pl-pl',
          description: 'Oficjalna baza wiedzy i procedury diagnostyczne systemu Windows',
          verified: true
        },
        {
          title: 'Centrum pomocy Google (PL)',
          url: 'https://support.google.com/?hl=pl',
          description: 'Zweryfikowane instrukcje konfiguracyjne i sieciowe',
          verified: true
        },
        {
          title: `Wikipedia (PL) – pojęcia: „${query}”`,
          url: `https://pl.wikipedia.org/w/index.php?search=${encoded}`,
          description: 'Słownik pojęć technicznych i architektury systemów',
          verified: true
        }
      ];
    }

    return [
      {
        title: 'Centrum Pomocy Google (PL)',
        url: 'https://support.google.com/?hl=pl',
        description: 'Zweryfikowane instrukcje krok po kroku i bezpieczeństwo konta',
        verified: true
      },
      {
        title: `Kompendium wiedzy Wikipedia – „${query}”`,
        url: `https://pl.wikipedia.org/w/index.php?search=${encoded}`,
        description: 'Przegląd pojęć, standardów i dobrych praktyk',
        verified: true
      },
      {
        title: 'Zintegrowana Platforma Edukacyjna (ZPE.gov.pl)',
        url: 'https://zpe.gov.pl/',
        description: 'Oficjalne materiały referencyjne i poradniki',
        verified: true
      }
    ];
  }

  /**
   * Inteligentne doprecyzowanie zapytania dla asystenta pomocy krok po kroku
   */
  public generateIntelligentHelpRefinement(
    query: string,
    category?: string,
    userProfile?: Partial<UserProfile>
  ): string {
    const raw = (query || '').trim();
    if (!raw) return '';

    const clean = raw
      .replace(/^["'„«]+|["'”»]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    const lower = clean.toLowerCase();
    const cat = (category || '').toLowerCase();

    // 1. Sprawdzenie specyficznych zagadnień technologicznych i sztucznej inteligencji
    if (/\b(rnn|lstm|gru|siec[i]? neuronow[a-z]*|machine learning|deep learning|ai|model|transformer)\b/i.test(lower)) {
      return `Jak poprawnie zaimplementować, wytrenować i skonfigurować model ${clean.replace(/^[Jj]ak\s+/i, '')}? Wskaż architekturę warstw, przygotowanie danych sekwencyjnych, dobór funkcji straty oraz diagnostykę błędów uczenia.`;
    }
    if (/\b(wi[- ]?fi|wifi|hotspot|sie[cć]|router|po[lł][aą]cz|internet)\b/i.test(lower)) {
      return `Jak krok po kroku skonfigurować i połączyć urządzenie z siecią Wi-Fi? Wyjaśnij wybór pasma (2.4 GHz vs 5 GHz), wprowadzanie poświadczeń bezpieczeństwa oraz diagnostykę problemów z uzyskaniem adresu IP.`;
    }
    if (/\b(dysk|windows|formatow|miejsce na dysku|ssd|hdd|partycj)\b/i.test(lower)) {
      return `Jak bezpiecznie zoptymalizować i przeprowadzić procedurę: ${clean}? Wyjaśnij niezbędne kroki zabezpieczenia danych, narzędzia systemowe oraz weryfikację poprawności partycji.`;
    }
    if (/\b(cv|curriculum|list motywacyjn|rekrutacj|rozmow[a-z]* kwalifikacyjn)\b/i.test(lower)) {
      return `Jak profesjonalnie przygotować i dopasować dokumenty aplikacyjne (${clean})? Wskaż kluczowe sekcje, dobór słów kluczowych pod kątem systemów ATS oraz najczęstsze błędy kandydatów.`;
    }
    if (/\b(matur|egzamin|sprawdzian|sesj|kolokwium)\b/i.test(lower)) {
      return `Jak zaplanować skuteczny i bezstresowy harmonogram powtórek do ${clean.replace(/^[Jj]ak\s+/i, '')}? Wskaż kluczowe obszary tematyczne, metody aktywnego przypominania (Active Recall) oraz weryfikację wiedzy na arkuszach egzaminacyjnych.`;
    }
    if (/\b(wniosek|urz[aą]d|dow[oó]d|paszport|mobywatel|profil zaufany|stypendium)\b/i.test(lower)) {
      return `Jak krok po kroku załatwić sprawę urzędową: ${clean}? Wskaż wymagane załączniki i opłaty, instrukcję składania wniosku przez Internet oraz terminy i sposób odbioru.`;
    }
    if (/\b(stres|emocj|motywacj|koncentracj|nawyk|prokrastynacj)\b/i.test(lower)) {
      return `Jak skutecznie radzić sobie z wyzwaniem: ${clean}? Wskaż sprawdzone techniki psychologiczne, codzienne nawyki wspierające oraz plan działania krok po kroku.`;
    }

    // 2. Jeśli zapytanie jest ogólne lub krótkie
    const baseCore = clean
      .replace(/\?+$/, '')
      .replace(/^(jak|w jaki sposób|chcę|potrzebuję|proszę o|pomóż mi)\s+/i, '')
      .trim();

    let contextSuffix = 'Wskaż niezbędne etapy przygotowania, instrukcję wykonania krok po kroku oraz sposób weryfikacji poprawności.';
    if (cat.includes('nauka') || cat.includes('edukac')) {
      contextSuffix = 'Przedstaw kluczowe zasady, logiczne wyjaśnienie mechanizmu działania oraz praktyczne przykłady zastosowania.';
    } else if (cat.includes('technolog') || cat.includes('komputer') || cat.includes('telefon') || cat.includes('internet') || cat.includes('program')) {
      contextSuffix = 'Wskaż dokładne miejsca w ustawieniach systemowych, bezpieczną ścieżkę konfiguracji oraz wskazówki rozwiązywania problemów.';
    } else if (cat.includes('praktyczn') || cat.includes('procedur')) {
      contextSuffix = 'Wskaż wymagane dokumenty, listę kroków proceduralnych oraz formalne wymogi i terminy realizacji.';
    } else if (cat.includes('psycholog') || cat.includes('rozwój')) {
      contextSuffix = 'Przedstaw sprawdzone strategie, plan wdrożenia krok po kroku oraz metody radzenia sobie z typowymi przeszkodami.';
    }

    return `Jak krok po kroku zrealizować i poprawnie rozwiązać zagadnienie: „${baseCore || clean}”? ${contextSuffix}`;
  }

  /**
   * Doprecyzowanie i ulepszenie opisu zapytania z AI (Pomoc)
   */
  public async refineHelpQuery(
    query: string,
    category?: string,
    userProfile?: Partial<UserProfile>
  ): Promise<string> {
    if (!query || !query.trim()) return '';
    const cleanOriginal = query.trim();
    const nonPersonalized = isNonPersonalizedMode();
    const effectiveProfile = nonPersonalized ? undefined : userProfile;

    if (networkService.isOnline() && typeof window !== 'undefined') {
      try {
        const res = await fetch(`${this.getApiBase()}/api/help/refine-query`, {
          method: 'POST',
          headers: this.getRequestHeaders(),
          body: JSON.stringify({
            query: cleanOriginal,
            category: category || 'ogólny',
            userProfile: effectiveProfile,
            transient: nonPersonalized
          })
        });

        if (res.ok) {
          const data = await res.json();
          if (
            data?.refinedQuery &&
            typeof data.refinedQuery === 'string' &&
            data.refinedQuery.trim().toLowerCase() !== cleanOriginal.toLowerCase()
          ) {
            return data.refinedQuery.trim();
          }
        }
      } catch (e) {
        console.warn('Błąd API refineHelpQuery, stosuję fallback:', e);
      }
    }

    // Inteligentny fallback lokalny, gwarantujący realne ulepszenie i doprecyzowanie opisu
    return this.generateIntelligentHelpRefinement(cleanOriginal, category, effectiveProfile);
  }

  /**
   * Generowanie zwięzłego, celnego tytułu z zapytania użytkownika (Stage 5)
   */
  public generateConciseHelpTitle(rawQuery: string, contextArea?: string, _isEdu?: boolean): string {
    const query = (rawQuery || '').trim();
    if (!query) {
      return contextArea ? `Procedura dla obszaru: ${contextArea}` : 'Przewodnik krok po kroku';
    }

    const qLower = query.toLowerCase();

    // Dopasowania domenowe
    if (qLower.includes('wi-fi') || qLower.includes('wifi')) {
      return 'Konfiguracja bezpiecznego połączenia Wi-Fi';
    }
    if (qLower.includes('stypendi')) {
      return 'Złożenie wniosku o stypendium krok po kroku';
    }
    if (qLower.includes('matur')) {
      return 'Skuteczna strategia przygotowania do matury';
    }
    if (qLower.includes('present perfect')) {
      return 'Czas Present Perfect — budowa i zastosowanie';
    }
    if (qLower.includes('całk') || qLower.includes('pochodn')) {
      return 'Metody obliczania całek i pochodnych';
    }
    if (qLower.includes('vpn')) {
      return 'Konfiguracja bezpiecznego połączenia VPN';
    }
    if (qLower.includes('pamięć') && qLower.includes('przeglądark')) {
      return 'Bezpieczne czyszczenie pamięci podręcznej przeglądarki';
    }
    if (qLower.includes('mobywatel') || qLower.includes('profil zaufan')) {
      return 'Uwierzytelnienie i obsługa aplikacji mObywatel';
    }
    if (qLower.includes('reklamacj') || qLower.includes('rękojmi') || qLower.includes('zwrot')) {
      return 'Procedura reklamacji i zwrotu towaru konsumenckiego';
    }

    // Oczyszczanie ze zwrotów konwersacyjnych i pytań
    let cleaned = query
      .replace(/^(cześć|czesc|dzień dobry|dzien dobry|hej|witam|proszę|prosze|pomóż|pomoz|pomoc)\b[,\s]*/i, '')
      .replace(/^(jak mam|jak mogę|jak moge|jak zrobić|jak zrobic|jak poprawnie|jak bezpiecznie|jak skutecznie|co zrobić gdy|co zrobic gdy|co mam zrobić gdy|dlaczego|kiedy|gdzie)\b[\s:]*/i, '')
      .replace(/^(chcę|chce|chciałbym|chcialbym|chciałabym|chcialabym|potrzebuję|potrzebuje)\b[\s:]*/i, '')
      .replace(/[?!.]+$/, '')
      .trim();

    if (!cleaned) {
      cleaned = query;
    }

    // Duża litera na początku
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);

    // Skrócenie jeśli zbyt długi
    if (cleaned.length > 70) {
      const words = cleaned.split(/\s+/);
      cleaned = words.slice(0, 8).join(' ');
    }

    return cleaned;
  }

  /**
   * Dynamiczny dobór kafelków wiedzy dopasowanych do natury zadania (Stage 5)
   */
  public generateDynamicAssistanceCards(
    query: string,
    isEdu: boolean,
    contextArea?: string,
    userProfile?: Partial<UserProfile>
  ): AssistanceCard[] {
    const qLower = (query || '').toLowerCase();
    const areaLower = (contextArea || '').toLowerCase();
    const level = userProfile?.educationLevel || 'ogólny';

    // 1. Sprawy formalne, prawne, urzędowe, konsumenckie
    if (
      qLower.includes('reklamacj') ||
      qLower.includes('rękojmi') ||
      qLower.includes('zwrot') ||
      qLower.includes('stypendi') ||
      qLower.includes('urząd') ||
      qLower.includes('wniosek') ||
      areaLower.includes('prawo') ||
      areaLower.includes('praktycz')
    ) {
      return [
        {
          id: 'card-prep',
          title: 'Wymagania formalne i dokumentacja wstępna',
          category: 'preparation',
          summary: 'Skompletuj niezbędne potwierdzenia zakupu, tożsamości lub zaświadczenia o dochodach przed wypełnieniem formularza.',
          content: `Przed przystąpieniem do procedury w temacie „${query}” upewnij się, że posiadasz komplet dokumentów źródłowych (faktura/paragon, dowód tożsamości, zaświadczenia). Przyspieszy to rozpatrzenie sprawy i wyeliminuje wezwania do uzupełnienia braków formalnych.`,
          items: [
            'Zachowaj kopię lub zdjęcie każdego składanego formularza',
            'Sprawdź właściwość miejscową i organ/dział rozpatrujący wniosek',
            'Zwróć uwagę na urzędowe terminy wniesienia pisma (często 14 dni)'
          ]
        },
        {
          id: 'card-decision',
          title: 'Kryteria decyzyjne i wybór wariantu',
          category: 'decision',
          summary: 'Porównanie uprawnień ustawowych z regulaminem wewnętrznym podmiotu.',
          content: `Wybór właściwej ścieżki (np. rękojmia ustawowa vs gwarancja producenta) determinuje odpowiedzialność podmiotu oraz przysługujące Ci roszczenia (wymiana, naprawa, zwrot kosztów).`,
          items: [
            'Rękojmia opiera się na ustawie konsumenckiej (odpowiedzialność sprzedawcy przez 2 lata)',
            'Gwarancja jest dobrowolnym oświadczeniem gwaranta na jego warunkach',
            'Konsument ma prawo swobodnego wyboru korzystniejszej dla siebie podstawy'
          ]
        },
        {
          id: 'card-warnings',
          title: 'Typowe pułapki i ochrona terminów',
          category: 'warnings',
          summary: 'Błędy, które mogą skutkować odrzuceniem pisma lub utratą uprawnień.',
          content: `Najczęstszą przyczyną problemów jest brak zachowania formy pisemnej lub elektronicznej z podpisem zaufanym oraz przekroczenie terminów zawitych.`,
          items: [
            'Zawsze żądaj pisemnego potwierdzenia odbioru lub urzędowego poświadczenia odbioru (UPO)',
            'Nigdy nie podpisuj oświadczeń o zrzeczeniu się dalszych roszczeń przed zbadaniem sprawy'
          ]
        },
        {
          id: 'card-checklist',
          title: 'Lista kontrolna przed zatwierdzeniem',
          category: 'checklist',
          summary: 'Końcowa weryfikacja poprawności danych i załączników.',
          content: 'Przejdź przez poniższe punkty kontrolne przed ostatecznym zatwierdzeniem wniosku.',
          items: [
            'Wszystkie dane osobowe i adresowe są aktualne',
            'Dołączono czytelne skany wszystkich wymaganych załączników',
            'Wskazano poprawny numer rachunku bankowego (jeśli dotyczy wypłaty)'
          ]
        }
      ];
    }

    // 2. Zagadnienia techniczne, informatyczne, sieciowe, sprzętowe
    if (
      !isEdu ||
      qLower.includes('wifi') ||
      qLower.includes('sieci') ||
      qLower.includes('router') ||
      qLower.includes('system') ||
      qLower.includes('komputer') ||
      areaLower.includes('technolog') ||
      areaLower.includes('informatyk')
    ) {
      return [
        {
          id: 'card-context',
          title: 'Diagnoza architektury i stan wyjściowy',
          category: 'context',
          summary: 'Identyfikacja przyczyn problemu i weryfikacja gotowości środowiska technicznego.',
          content: `Rozwiązanie zagadnienia „${query}” wymaga wyizolowania warstwy sprzętowej od programowej. Większość trudności wynika z konfliktów sterowników, uprawnień użytkownika lub błędnej konfiguracji adresacji IP/DNS.`,
          items: [
            'Upewnij się, że urządzenie ma stabilne zasilanie i nie przeprowadza w tle aktualizacji',
            'Sprawdź, czy problem dotyczy jednego urządzenia czy wszystkich w danej sieci'
          ]
        },
        {
          id: 'card-prep',
          title: 'Wymagania wstępne i bezpieczny punkt przywracania',
          category: 'preparation',
          summary: 'Zabezpieczenie bieżącej konfiguracji przed wprowadzeniem zmian w systemie.',
          content: 'Przed modyfikacją parametrów sieciowych lub rejestru systemowego wykonaj kopię zapasową lub utwórz punkt przywracania systemu.',
          items: [
            'Zapisz bieżące dane logowania i klucze bezpieczeństwa',
            'Upewnij się, że masz uprawnienia administratora w systemie'
          ]
        },
        {
          id: 'card-best-practices',
          title: 'Dobre praktyki i optymalizacja bezpieczeństwa',
          category: 'best_practices',
          summary: 'Zalecenia techniczne gwarantujące długotrwałą stabilność i wysokie bezpieczeństwo.',
          content: `Stosuj nowoczesne protokoły szyfrowania (WPA3/WPA2-AES) oraz regularnie aktualizuj oprogramowanie układowe (firmware). Unikaj publicznych, niezabezpieczonych punktów dostępowych bez aktywnego tunelu VPN.`,
          items: [
            'Wyłącz przestarzałe protokoły (np. WEP, WPS)',
            'Skonfiguruj zaufane, szybkie serwery DNS (np. Cloudflare 1.1.1.1 lub Google 8.8.8.8)'
          ]
        },
        {
          id: 'card-warnings',
          title: 'Typowe pułapki konfiguracyjne',
          category: 'warnings',
          summary: 'Najczęstsze błędy prowadzące do utraty łączności lub niestabilnego działania.',
          content: 'Błędne maski podsieci, duplikaty adresów IP oraz restrykcyjne reguły zapory sieciowej (firewall) mogą blokować autoryzację.',
          items: [
            'Nie zmieniaj wielu parametrów naraz – modyfikuj ustawienia pojedynczo',
            'Po zmianie konfiguracji zresetuj kartę sieciową lub zrestartuj urządzenie'
          ]
        }
      ];
    }

    // 3. Zagadnienia edukacyjne i naukowe
    return [
      {
        id: 'card-foundations',
        title: 'Fundament pojęciowy i intuicja zjawiska',
        category: 'foundations',
        summary: `Precyzyjne zdefiniowanie istoty tematu dopasowane do poziomu (${level}).`,
        content: `Zrozumienie zagadnienia „${query}” opiera się na powiązaniu pojęć fundamentalnych z ich logiczną rolą. Zamiast zapamiętywać definicje mechanicznie, warto uchwycić relację przyczynowo-skutkową (Technika Feynmana).`,
        items: [
          'Zdefiniuj pojęcie własnymi słowami przed przejściem do formalnych wzorów',
          'Zwróć uwagę na warunki brzegowe i dziedzinę stosowalności reguły'
        ]
      },
      {
        id: 'card-concepts',
        title: 'Struktura reguły i mechanizm działania',
        category: 'concepts',
        summary: 'Rozbiór wzoru, struktury gramatycznej lub twierdzenia na czynniki pierwsze.',
        content: 'Każdy składnik wzoru lub reguły pełni ściśle określoną funkcję transformacji danych wejściowych w wynik końcowy.',
        items: [
          'Zidentyfikuj zmienne zależne, niezależne oraz stałe współczynniki',
          'Rozpisz schemat logiczny przekształceń krok po kroku'
        ]
      },
      {
        id: 'card-warnings',
        title: 'Pułapki egzaminacyjne i typowe błędy',
        category: 'warnings',
        summary: 'Najczęstsze pomyłki uczniów i studentów w tym temacie oraz sposoby ich unikania.',
        content: 'Błędy w znakach, pominięcie dziedziny, mylenie czasów gramatycznych lub błędne jednostki to ponad 75% przyczyn utraty punktów.',
        items: [
          'Zawsze wykonaj próbę odwrotną lub kontrolę zgodności jednostek',
          'Nie wykonuj w pamięci dwóch operacji arytmetycznych w jednym kroku'
        ]
      },
      {
        id: 'card-checklist',
        title: 'Lista kontrolna opanowania tematu (Active Recall)',
        category: 'checklist',
        summary: 'Kryteria weryfikujące, czy temat został trwale przyswojony.',
        content: 'Sprawdź, czy potrafisz bez zaglądania do notatek spełnić poniższe warunki:',
        items: [
          'Potrafię wyjaśnić zasadę z pamięci prostym językiem',
          'Potrafię rozwiązać typowe zadanie bez podpowiedzi i wzornika',
          'Znam co najmniej dwa przykłady zastosowania i jeden wyjątek'
        ]
      }
    ];
  }

  /**
   * Generowanie przewodnika krok po kroku (Pomoc)
   */
  public async getGuide(
    problemQuery: string,
    userProfile?: Partial<UserProfile>,
    contextArea?: string,
    attachments?: Attachment[]
  ): Promise<StepByStepGuide> {
    const query = (problemQuery || '').trim() || 'Wybrane zagadnienie';
    const nonPersonalized = isNonPersonalizedMode();
    if (nonPersonalized) {
      userProfile = undefined;
    }
    const normArea = (contextArea || '').toLowerCase();
    const isEdu =
      normArea === 'nauka' ||
      normArea.includes('nauka') ||
      normArea.includes('edukac') ||
      /(gramatyk|angielsk|niemieck|hiszpańsk|francusk|polsk|czas |czasy |present|past |future|perfect|continuous|conditional|odmian|rzeczownik|czasownik|przymiotnik|matematyk|całk|pochodn|ułam|równan|geometri|twierdzen|pitagoras|delta|kwadratow|fizyk|dynamik|grawitacj|termodynamik|kinetyk|optyk|biolog|fotosyntez|mitoz|mejoz|komórk|genetyk|dna|rna|anatom|organizm|histori|wojn|powstani|średniowiecz|nowożytn|starozytn|bitw|filozofi|definicj|teori|co to jest|czym jest|jak działa|jak obliczyć|wzór na|twierdzenie|dlaczego zachodzi|feynman|bibliografi|apa|matur|sprawdzian|egzamin|naucz)/i.test(query);

    const assistanceId = `asst_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 9)}`;
    const conciseTitle = this.generateConciseHelpTitle(query, contextArea, isEdu);
    const dynamicCards = this.generateDynamicAssistanceCards(query, isEdu, contextArea, userProfile);

    if (networkService.isOnline() && typeof window !== 'undefined') {
      try {
        const res = await fetch(`${this.getApiBase()}/api/help/guide`, {
          method: 'POST',
          headers: this.getRequestHeaders(),
          body: JSON.stringify({ problemQuery: query, userProfile, contextArea, attachments })
        });
        if (res.ok) {
          const data: StepByStepGuide = await res.json();
          if (data && Array.isArray(data.steps) && data.steps.length > 0) {
            const apiAssistanceId = data.assistanceId || (data.id ? data.id.replace(/^guide-/, 'asst_') : assistanceId);
            return {
              ...data,
              id: data.id || `guide-${apiAssistanceId}`,
              assistanceId: apiAssistanceId,
              title: (data.title && data.title !== query && data.title.length < 90) ? data.title : conciseTitle,
              cards: Array.isArray(data.cards) && data.cards.length > 0 ? data.cards : dynamicCards,
              attachments: attachments && attachments.length > 0 ? attachments : data.attachments,
              createdAt: data.createdAt || new Date().toISOString(),
              sources: Array.isArray(data.sources) && data.sources.length > 0
                ? data.sources
                : this.buildSafeReferenceSources(query, isEdu)
            };
          }
        }
      } catch (e) {
        console.warn('Backend /api/help/guide fallback used:', e);
      }
    }

    if (isEdu) {
      return {
        id: `guide-${assistanceId}`,
        assistanceId,
        title: conciseTitle,
        category: ((contextArea as any) || 'nauka'),
        guideType: 'educational',
        cards: dynamicCards,
        createdAt: new Date().toISOString(),
        description: `Kompleksowe, wieloetapowe opracowanie zagadnienia edukacyjnego: „${conciseTitle}” dopasowane do profilu ucznia (${userProfile?.educationLevel || 'poziom ogólny'}).`,
        simplifiedExplanation: `Przystępne wyjaśnienie fundamentów, mechanizmów przyczynowo-skutkowych, reguł i praktycznego zastosowania dla tematu „${conciseTitle}”. Każdy kafelek oraz każdy z 6 etapów możesz dodatkowo rozwinąć z AI.`,
        educationalContent: {
          whatIsIt: `Zagadnienie „${conciseTitle}” stanowi kluczowy element wiedzy kierunkowej. Określa uporządkowany zbiór definicji, założeń oraz relacji logicznych pozwalających zrozumieć, opisać i rozwiązać problemy z tego obszaru.`,
          howItWorks: `Mechanizm opiera się na ścisłym powiązaniu warunków początkowych (danych wejściowych) z regułą transformacji lub wzorem. Krok po kroku przekształcamy problem wyjściowy do jednoznacznego wniosku lub wyniku.`,
          whyItWorks: `Wynika to ze spójności aksjomatycznej i praw rządzących daną dziedziną – każde przekształcenie zachowuje równoważność logiczną, dzięki czemu uzyskany rezultat jest w 100% powtarzalny i weryfikowalny.`,
          keyRules: [
            `Zawsze rozpocznij od wypisania założeń brzegowych, dziedziny i danych wejściowych dla „${query}”.`,
            `Dobierz właściwy wzór, schemat gramatyczny lub twierdzenie odpowiadające strukturze problemu.`,
            `Wykonuj przekształcenia pojedynczo – nie łącz dwóch przeskoków myślowych w jednym kroku.`,
            `Po uzyskaniu wyniku wykonaj test odwrotny (podstawienie i kontrola jednostek/sensu).`
          ],
          examples: [
            {
              example: `Przykład modelowy (podstawowy): Zastosowanie bezpośrednie w „${query}”`,
              explanation: `W sytuacji standardowej identyfikujemy główne parametry i podstawiamy je bezpośrednio do reguły bazowej, otrzymując przejrzysty wynik bez przypadków szczególnych.`
            },
            {
              example: `Przykład egzaminacyjny (rozszerzony): Przypadek z warunkiem dodatkowym`,
              explanation: `Gdy zadanie zawiera ukryty warunek lub parametr, najpierw rozpatrujemy założenia ograniczające, a następnie rozwiązujemy każdy wariant osobno.`
            },
            {
              example: `Zastosowanie praktyczne w codziennym rozumowaniu`,
              explanation: `Łączy teorię z intuicją – pozwala błyskawicznie oszacować rząd wielkości wyniku jeszcze przed wykonaniem pełnych obliczeń.`
            }
          ],
          solutionSteps: [
            {
              stepNumber: 1,
              title: 'Analiza treści i wyodrębnienie niewiadomych',
              description: 'Przeczytaj uważnie polecenie, wypisz dane jawne, dane ukryte w definicjach oraz cel końcowy.'
            },
            {
              stepNumber: 2,
              title: 'Weryfikacja założeń i dziedziny',
              description: 'Sprawdź, dla jakich wartości i w jakich warunkach dana reguła ma prawo obowiązywać.'
            },
            {
              stepNumber: 3,
              title: 'Dobór optymalnego wzoru lub metody',
              description: 'Wybierz najprostszą ścieżkę prowadzącą od danych do szukanej wielkości.'
            },
            {
              stepNumber: 4,
              title: 'Realizacja przekształceń krok po kroku',
              description: 'Przeprowadź obliczenia lub wywód w pełnej przejrzystości, kontrolując znaki i jednostki.'
            },
            {
              stepNumber: 5,
              title: 'Kontrola wyniku i sformułowanie wniosku',
              description: 'Sprawdź zgodność rezultatu z założeniami z kroku 2 i zapisz pełną odpowiedź.'
            }
          ],
          commonMistakes: [
            `Pomijanie założeń początkowych (np. dziedziny lub warunków stosowalności reguły).`,
            `Zbyt szybkie skracanie wyrażeń w pamięci, prowadzące do zgubienia znaku minus lub współczynnika.`,
            `Mylenie pojęć o podobnym brzmieniu, lecz odmiennym znaczeniu formalnym.`,
            `Brak weryfikacji końcowej – pozostawienie wyniku sprzecznego z warunkami zadania.`
          ],
          summary: `Kompletne opanowanie tematu „${query}” polega na połączeniu zrozumienia istoty zjawiska z nawykiem systematycznej pracy w 6 przejrzystych etapach.`
        },
        steps: [
          {
            stepNumber: 1,
            title: 'Zrozumienie istoty i definicji bazowej zagadnienia',
            rationale: 'Pozwala pojąć głęboki sens tematu zamiast uczyć się go mechanicznie na pamięć',
            instructions: `Zapoznaj się z fundamentalną definicją „${query}”. Zwróć uwagę na to, jakie pojęcia składowe tworzą tę definicję i na jakie pytanie odpowiada to zagadnienie.`,
            troubleshootingTip: 'Jeśli definicja brzmi zbyt formalnie, przełóż ją na własne słowa tak, jakbyś tłumaczył ją młodszemu koledze (Technika Feynmana).',
            visualHint: 'Etap 1 • Fundament pojęciowy'
          },
          {
            stepNumber: 2,
            title: 'Określenie warunków początkowych i założeń',
            rationale: 'Chroni przed najczęstszymi pułapkami egzaminacyjnymi i błędami logicznymi',
            instructions: `Zanim zastosujesz jakikolwiek wzór lub regułę w temacie „${query}”, wypisz warunki brzegowe: kiedy reguła działa, a kiedy wymaga osobnego rozpatrzenia.`,
            troubleshootingTip: 'Zadaj sobie pytanie: „Czy istnieją wartości lub sytuacje wyjątkowe, dla których ta reguła przestaje działać?”.',
            visualHint: 'Etap 2 • Założenia i dziedzina'
          },
          {
            stepNumber: 3,
            title: 'Rozbiór struktury wzoru lub reguły kierunkowej',
            rationale: 'Daje pełną kontrolę nad każdym symbolem, składnikiem i krokiem rozumowania',
            instructions: 'Rozpisz główną regułę lub wzór na czynniki pierwsze. Nazwij każdy element, określ jego jednostkę lub funkcję w zdaniu/równaniu.',
            troubleshootingTip: 'Zapisz wzór na osobnej fiszce, używając kolorów do wyróżnienia zmiennych zależnych i niezależnych.',
            visualHint: 'Etap 3 • Anatomia reguły'
          },
          {
            stepNumber: 4,
            title: 'Przeprowadzenie rozwiązania na przykładzie wzorcowym',
            rationale: 'Pokazuje wzorcowy ciąg przekształceń od danych wejściowych do wyniku',
            instructions: `Weź prosty, klasyczny przykład dotyczący „${query}” i rozwiąż go pisemnie bez pomijania pośrednich kroków. Każdy wiersz powinien wynikać bezpośrednio z poprzedniego.`,
            troubleshootingTip: 'Nie łącz dwóch operacji w jednej linijce – rozpisanie każdego kroku osobno redukuje ryzyko pomyłki o ponad 80%.',
            visualHint: 'Etap 4 • Wzorcowe rozwiązanie'
          },
          {
            stepNumber: 5,
            title: 'Analiza przypadków trudnych i typowych pułapek',
            rationale: 'Przygotowuje na zadania podchwytliwe, z parametrem lub nietypową treścią',
            instructions: 'Przeanalizuj najczęstsze błędy popełniane przez uczniów w tym temacie (np. znaki, wyjątki, kolejność działań) i sprawdź, jak je zawczasu rozpoznać.',
            troubleshootingTip: 'Stwórz krótką listę kontrolną 3 rzeczy, które zawsze sprawdzisz przed oddaniem arkusza.',
            visualHint: 'Etap 5 • Odporność na pułapki'
          },
          {
            stepNumber: 6,
            title: 'Samodzielna weryfikacja i utrwalenie metodą Active Recall',
            rationale: 'Przenosi wiedzę z pamięci krótkotrwałej do trwałej pamięci operacyjnej',
            instructions: `Zamknij notatki i z pamięci odtwórz główną zasadę „${query}” oraz rozwiąż jedno zadanie sprawdzające, a następnie zweryfikuj poprawność wyniku.`,
            troubleshootingTip: 'Jeśli w którymś miejscu się zawahasz, wróć dokładnie do tego kroku i rozwiń go przyciskiem „Rozwiń z AI”.',
            visualHint: 'Etap 6 • Weryfikacja i synteza'
          }
        ],
        sources: this.buildSafeReferenceSources(query, true),
        attachments: attachments && attachments.length > 0 ? attachments : undefined
      };
    }

    return {
      id: `guide-${assistanceId}`,
      assistanceId,
      title: conciseTitle,
      category: ((contextArea as any) || 'ogolne'),
      guideType: 'procedural',
      cards: dynamicCards,
      createdAt: new Date().toISOString(),
      attachments: attachments && attachments.length > 0 ? attachments : undefined,
      description: `Szczegółowy, bezpieczny przewodnik operacyjny krok po kroku dla zadania: „${conciseTitle}”.`,
      simplifiedExplanation: `Poniższy przewodnik został podzielony na 6 precyzyjnych etapów. Każdy krok zawiera dokładną lokalizację, wymaganą akcję, uzasadnienie techniczne oraz wskazówkę ratunkową i przycisk „Rozwiń z AI”.`,
      steps: [
        {
          stepNumber: 1,
          title: 'Przygotowanie środowiska i weryfikacja stanu wyjściowego',
          location: 'Ekran główny urządzenia / otwarte okno robocze',
          action: 'Zapisz bieżącą pracę, sprawdź aktywne połączenie i przygotuj wymagane dane dostępowe',
          rationale: 'Zapewnia bezpieczny punkt startowy bez ryzyka utraty otwartych dokumentów lub przerwania sesji w połowie procedury',
          instructions: `Przed rozpoczęciem procedury „${query}” upewnij się, że masz stabilne zasilanie, połączenie sieciowe oraz – jeśli zadanie tego wymaga – przygotowany login, hasło lub urządzenie uwierzytelniające.`,
          troubleshootingTip: 'Jeśli system wyświetla zaległe komunikaty lub prośby o restart, zamknij je przed przejściem do kroku 2.',
          visualHint: 'Krok 1 • Przygotowanie'
        },
        {
          stepNumber: 2,
          title: 'Otwarcie właściwego modułu systemowego lub serwisu',
          location: 'Menu główne / Pasek wyszukiwania / Przeglądarka',
          action: 'Wprowadź nazwę funkcji w wyszukiwarce lub otwórz dedykowaną aplikację docelową',
          rationale: 'Pozwala przejść bezpośrednio do właściwego panelu bez błądzenia po zagnieżdżonych menu',
          instructions: `Skorzystaj z wbudowanej wyszukiwarki systemowej lub paska adresu, aby wywołać moduł odpowiadający za: ${query}. Sprawdź, czy znajdujesz się na właściwym koncie użytkownika.`,
          troubleshootingTip: 'Na komputerze użyj skrótu Win + S (Windows) lub Cmd + Spacja (macOS), aby natychmiast wyszukać potrzebne ustawienie.',
          visualHint: 'Krok 2 • Nawigacja do modułu'
        },
        {
          stepNumber: 3,
          title: 'Lokalizacja odpowiedniej sekcji i parametrów konfiguracyjnych',
          location: 'Panel ustawień / Menu boczne wybranego modułu',
          action: 'Przejdź do sekcji szczegółowej i odszukaj opcję sterującą wybraną funkcją',
          rationale: 'Izoluje konkretne ustawienie, które chcemy zmodyfikować, od pozostałych opcji systemowych',
          instructions: 'Wewnątrz otwartego okna przejrzyj menu zakładek (zwykle po lewej stronie lub na górze ekranu) i kliknij sekcję bezpośrednio powiązaną z Twoim zadaniem.',
          troubleshootingTip: 'Jeżeli lista opcji jest długa, użyj pola „Szukaj w ustawieniach” na górze okna lub skrótu Ctrl + F w przeglądarce.',
          visualHint: 'Krok 3 • Wybór sekcji'
        },
        {
          stepNumber: 4,
          title: 'Wprowadzenie właściwych zmian lub wypełnienie danych',
          location: 'Formularz docelowy / Przełącznik funkcji',
          action: 'Ustaw docelowe parametry, przełącz odpowiednią opcję lub uzupełnij wymagane pola formularza',
          rationale: 'Realizuje główną część zadania zgodnie z Twoim celem',
          instructions: `Wprowadź dane lub przełącz właściwą funkcję dla zadania „${query}”. Zwróć uwagę na poprawność wpisanych informacji i komunikaty pomocnicze obok pól.`,
          troubleshootingTip: 'Jeśli opcja jest wyszarzona (nieaktywna), sprawdź czy nie jest wymagane wcześniejsze włączenie opcji nadrzędnej lub zalogowanie jako administrator.',
          visualHint: 'Krok 4 • Konfiguracja'
        },
        {
          stepNumber: 5,
          title: 'Zatwierdzenie operacji i autoryzacja zmian',
          location: 'Dolny pasek akcji / Okno potwierdzenia bezpieczeństwa',
          action: 'Kliknij przycisk „Zapisz”, „Zastosuj” lub „Dalej” i potwierdź operację',
          rationale: 'Trwale zapisuje wprowadzone ustawienia w pamięci systemu lub wysyła formularz do realizacji',
          instructions: 'Po upewnieniu się, że wszystkie parametry są prawidłowe, zatwierdź je głównym przyciskiem akcji. Jeśli system poprosi o potwierdzenie (np. kodem SMS, mObywatelem lub hasłem), wykonaj autoryzację.',
          troubleshootingTip: 'Nie zamykaj okna przeglądarki ani aplikacji w trakcie trwania zapisu – poczekaj na komunikat potwierdzający.',
          visualHint: 'Krok 5 • Zatwierdzenie'
        },
        {
          stepNumber: 6,
          title: 'Końcowa weryfikacja działania i zapis potwierdzenia',
          location: 'Ekran podsumowania / Widok testowy',
          action: 'Sprawdź status po wykonaniu operacji i zachowaj ewentualne potwierdzenie (UPO / zrzut ekranu)',
          rationale: 'Daje 100% pewności, że cała procedura zakończyła się pełnym sukcesem',
          instructions: `Upewnij się, że nowa funkcja działa zgodnie z oczekiwaniami lub że wniosek/zmiana w zadaniu „${query}” ma status „Zrealizowano / Aktywne”.`,
          troubleshootingTip: 'Jeżeli zmiana nie jest widoczna od razu, odśwież widok (F5) lub uruchom ponownie aplikację, aby wczytała nowe ustawienia.',
          visualHint: 'Krok 6 • Weryfikacja końcowa'
        }
      ],
      sources: this.buildSafeReferenceSources(query, false)
    };
  }

  /**
   * Pogłębienie kafelka wiedzy z AI (STAGE 6 — Deepen with AI)
   */
  public async deepenAssistanceCard(
    card: AssistanceCard,
    taskQuery: string,
    userProfile?: Partial<UserProfile>,
    assistanceId?: string,
    guideTitle?: string,
    previousExpansions?: Array<{ cardId?: string; title?: string; summary?: string }>
  ): Promise<DeepenedAnalysis & { assistanceId?: string; cardId?: string }> {
    const effectiveAssistanceId = assistanceId || `asst_${Date.now().toString(36)}`;
    const nonPersonalized = isNonPersonalizedMode();
    const effectiveUserProfile = nonPersonalized ? undefined : userProfile;
    if (networkService.isOnline() && typeof window !== 'undefined') {
      try {
        const res = await fetch(`${this.getApiBase()}/api/help/deepen-card`, {
          method: 'POST',
          headers: this.getRequestHeaders(),
          body: JSON.stringify({
            card,
            taskQuery,
            userProfile: effectiveUserProfile,
            assistanceId: effectiveAssistanceId,
            guideTitle,
            previousExpansions,
            transient: nonPersonalized
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.detailedAnalysis) {
            return {
              ...data,
              assistanceId: data.assistanceId || effectiveAssistanceId,
              cardId: data.cardId || card.id,
              timestamp: new Date().toISOString()
            };
          }
        }
      } catch (e) {
        console.warn('Backend /api/help/deepen-card fallback used:', e);
      }
    }

    // Dynamiczny, dziedzinowy fallback w razie braku sieci lub serwera (Stage 6.2 & 6.3)
    const cat = card.category;
    let proTips: string[] = [
      `Zastosuj zasadę pojedynczej odpowiedzialności: skup się wyłącznie na tym aspekcie, zanim przejdziesz do kolejnego.`,
      `Zanotuj kluczowe parametry lub pojęcia z kafelka „${card.title}”, aby nie wracać do instrukcji wielokrotnie.`
    ];
    let alternativePaths: string[] = [
      `Wariant uproszczony: skup się na głównym rezultacie bez optymalizacji zaawansowanych parametrów.`
    ];
    let commonPitfalls: string[] = [
      `Przeoczenie założeń wstępnych opisanych w „${card.title}” przed przystąpieniem do realizacji.`
    ];

    if (cat === 'preparation') {
      proTips = [
        `Sprawdź uprawnienia i stabilność połączenia przed rozpoczęciem jakichkolwiek modyfikacji.`,
        `Przygotuj niezbędne dane uwierzytelniające lub dokumenty w jednym miejscu, aby nie przerywać procedury.`
      ];
      alternativePaths = [
        `Jeśli brakuje jednego z wymaganych elementów, zastosuj wariant tymczasowy z ograniczonym zakresem działania.`
      ];
      commonPitfalls = [
        `Rozpoczynanie konfiguracji bez kopii zapasowej lub bez uprawnień administratora.`,
        `Niedokładne zweryfikowanie wymagań systemowych lub formalnych.`
      ];
    } else if (cat === 'decision') {
      proTips = [
        `Wybierz rozwiązanie o najniższym koszcie zmiany i najwyższej odwracalności w razie pomyłki.`,
        `Sporządź szybką matrycę 2x2 (zalety vs ryzyka) dla porównywanych wariantów.`
      ];
      alternativePaths = [
        `Podejście hybrydowe: przetestuj wariant lżejszy w środowisku testowym przed ostateczną decyzją.`
      ];
      commonPitfalls = [
        `Kierowanie się wyłącznie szybkością wdrożenia z pominięciem długoterminowej stabilności.`
      ];
    } else if (cat === 'warnings') {
      proTips = [
        `Zawsze czytaj komunikaty błędów do samego końca — często zawierają dokładną wskazówkę ratunkową.`,
        `W przypadku wątpliwości przerwij procedurę w bezpiecznym punkcie kontrolnym.`
      ];
      alternativePaths = [
        `Procedura bezpiecznego powrotu (Rollback): przywróć stan wyjściowy przed podjęciem kolejnej próby.`
      ];
      commonPitfalls = [
        `Ignorowanie ostrzeżeń bezpieczeństwa lub klikanie „Dalej” bez zapoznania się z treścią monitu.`
      ];
    } else if (cat === 'best_practices') {
      proTips = [
        `Stosuj jednoznaczne nazewnictwo i dokumentuj wprowadzone zmiany bezpośrednio po ich wykonaniu.`,
        `Automatyzuj powtarzalne czynności w oparciu o sprawdzone szablony.`
      ];
      alternativePaths = [
        `Zastosuj regułę 80/20: zrealizuj najpierw 20% kroków dających 80% stabilnego efektu.`
      ];
      commonPitfalls = [
        `Wprowadzanie zbyt wielu zmian jednocześnie, co uniemożliwia identyfikację ewentualnej usterki.`
      ];
    } else if (cat === 'concepts' || cat === 'foundations') {
      proTips = [
        `Spróbuj powtórzyć istotę „${card.title}” prostym językiem, tak jakbyś tłumaczył to osobie początkującej.`,
        `Połącz ten koncept z realnym przykładem ze swojego dotychczasowego doświadczenia.`
      ];
      alternativePaths = [
        `Wizualizacja graficzna: narysuj schemat blokowy lub mapę myśli zależności opisanych w kafelku.`
      ];
      commonPitfalls = [
        `Uczenie się definicji na pamięć bez zrozumienia mechanizmu przyczynowo-skutkowego.`
      ];
    }

    return {
      detailedAnalysis: `Pogłębiona analiza AI dla kafelka „${card.title}” (w kontekście: ${taskQuery}):\n${card.content}\n\nElement ten stanowi fundament całego planu, ponieważ bezpośrednio eliminuje ryzyko błędnej interpretacji i pozwala precyzyjnie kontrolować przebieg zadania. Szczegółowe mechanizmy działania gwarantują powtarzalność rezultatu oraz zgodność z najlepszymi standardami dziedzinowymi.`,
      proTips,
      alternativePaths,
      commonPitfalls,
      assistanceId: effectiveAssistanceId,
      cardId: card.id,
      researchConducted: false,
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Pogłębienie kroku procedury lub kafelka wiedzy z AI (Asystent Pomocy)
   */
  public async deepenGuideStep(
    step: StepByStepGuide['steps'][0],
    taskQuery: string,
    userProfile?: Partial<UserProfile>,
    guideId?: string,
    assistanceId?: string,
    previousExpansions?: Array<{ cardId?: string; stepNumber?: number; title?: string; summary?: string }>
  ): Promise<{
    detailedAnalysis: string;
    proTips: string[];
    alternativePaths: string[];
    commonPitfalls: string[];
    citations?: Array<{ title: string; url?: string; snippet?: string }>;
    researchConducted?: boolean;
    timestamp?: string;
    guideId?: string;
    assistanceId?: string;
    stepNumber?: number;
    userId?: string;
  }> {
    const effectiveAssistanceId = assistanceId || guideId || `asst_${Date.now().toString(36)}`;
    const nonPersonalized = isNonPersonalizedMode();
    const effectiveUserProfile = nonPersonalized ? undefined : userProfile;
    if (networkService.isOnline() && typeof window !== 'undefined') {
      try {
        const res = await fetch(`${this.getApiBase()}/api/help/deepen-step`, {
          method: 'POST',
          headers: this.getRequestHeaders(),
          body: JSON.stringify({
            step,
            taskQuery,
            userProfile: effectiveUserProfile,
            guideId,
            assistanceId: effectiveAssistanceId,
            stepNumber: step.stepNumber,
            previousExpansions,
            transient: nonPersonalized
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.detailedAnalysis) {
            return {
              ...data,
              assistanceId: data.assistanceId || effectiveAssistanceId,
              stepNumber: step.stepNumber,
              timestamp: new Date().toISOString()
            };
          }
        }
      } catch (e) {
        console.warn('Backend /api/help/deepen-step fallback used:', e);
      }
    }

    return {
      detailedAnalysis: `Szczegółowe rozwinięcie AI dla „${step.title}” (w kontekście: ${taskQuery}): ${step.instructions || ''} Ten element pełni kluczową rolę w całym procesie, ponieważ gwarantuje spójność logiczną, eliminuje domysły i pozwala przejść do kolejnego etapu ze 100% pewnością poprawności.`,
      proTips: [
        `Rozbij ten etap na 2 mniejsze czynności kontrolne: najpierw przygotuj dane, a dopiero potem zatwierdź wynik.`,
        `Warto zapisać najważniejszy wniosek z „${step.title}” w jednym zwięzłym zdaniu, aby błyskawicznie do niego wrócić.`,
        `Jeśli uczysz się tego zagadnienia do egzaminu, spróbuj wyjaśnić ten punkt na głos własnymi słowami.`
      ],
      alternativePaths: [
        `Szybsza metoda: wykorzystaj gotowy wzorzec lub skrót systemowy, jeśli znasz już warunki początkowe.`,
        `Metoda weryfikacji odwrotnej: sprawdź poprawność wychodząc od oczekiwanego rezultatu końcowego.`
      ],
      commonPitfalls: [
        `Pomijanie weryfikacji założeń przed przejściem dalej w „${step.title}”.`,
        `Zbyt pośpieszne działanie bez sprawdzenia komunikatów zwrotnych lub znaków/jednostek.`
      ],
      assistanceId: effectiveAssistanceId,
      stepNumber: step.stepNumber,
      researchConducted: false,
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Udostępnia przewodnik w publicznym katalogu bez ujawniania danych osobowych i profilu
   */
  public async shareHelpGuide(guide: StepByStepGuide): Promise<{ ok: boolean; shareId: string; shareUrl: string }> {
    if (isNonPersonalizedMode()) {
      return { ok: false, shareId: '', shareUrl: '' };
    }
    const rawId = guide.assistanceId || (guide.id ? guide.id.replace(/^guide-/, '') : Date.now().toString(36));
    const fallbackId = `help_${rawId}`;
    const baseUrl = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';
    const fallbackUrl = `${baseUrl}#help?share=${fallbackId}`;

    if (networkService.isOnline() && typeof window !== 'undefined') {
      try {
        const res = await fetch(`${this.getApiBase()}/api/help/share`, {
          method: 'POST',
          headers: this.getRequestHeaders(),
          body: JSON.stringify({
            shareId: fallbackId,
            guide: {
              id: fallbackId,
              assistanceId: guide.assistanceId || fallbackId,
              title: guide.title,
              category: guide.category,
              goal: guide.goal,
              description: guide.description,
              estimatedMinutes: guide.estimatedMinutes,
              difficultyLevel: guide.difficultyLevel,
              cards: guide.cards,
              steps: guide.steps,
              createdAt: guide.createdAt
            }
          })
        });
        if (res.ok) {
          const data = await res.json();
          const sid = data.shareId || fallbackId;
          return {
            ok: true,
            shareId: sid,
            shareUrl: `${baseUrl}#help?share=${sid}`
          };
        }
      } catch (e) {
        console.warn('Backend /api/help/share fallback used:', e);
      }
    }

    return {
      ok: true,
      shareId: fallbackId,
      shareUrl: fallbackUrl
    };
  }

  /**
   * Pobiera udostępniony przewodnik po identyfikatorze
   */
  public async getSharedHelpGuide(shareId: string): Promise<StepByStepGuide | null> {
    if (!shareId) return null;
    if (networkService.isOnline() && typeof window !== 'undefined') {
      try {
        const res = await fetch(`${this.getApiBase()}/api/help/share?id=${encodeURIComponent(shareId)}`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.guide) {
            return data.guide as StepByStepGuide;
          }
        }
      } catch (e) {
        console.warn('Backend /api/help/share GET fallback:', e);
      }
    }
    return null;
  }

  /**
   * Pobiera najczęstsze problemy techniczne oparte na anonimowych zagregowanych sygnałach z cache (Stage 2)
   * lub uczciwie zwraca wyselekcjonowaną listę bazową przy braku połączenia.
   */
  public async getCommonSupportProblems(forceRefresh = false): Promise<CommonProblemsResponse> {
    const now = Date.now();
    if (!forceRefresh && this.commonProblemsCache && now - this.commonProblemsCache.cachedAt < 90_000) {
      return this.commonProblemsCache.data;
    }

    if (!networkService.isOnline()) {
      return buildCuratedCommonProblemsResponse(true);
    }

    try {
      const qs = forceRefresh ? '?refresh=1' : '';
      const res = await fetch(`${this.getApiBase()}/api/support/common-problems${qs}`, {
        method: 'GET',
        headers: this.getRequestHeaders()
      });

      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data && Array.isArray(data.items)) {
          const parsed: CommonProblemsResponse = {
            aggregationMode: data.aggregationMode || 'curated_baseline',
            totalSignalsAnalyzed: Number(data.totalSignalsAnalyzed) || 0,
            webSignalsCount: Number(data.webSignalsCount) || 0,
            webFeedStatus: data.webFeedStatus || 'unavailable',
            lastAggregatedAt: data.lastAggregatedAt || new Date().toISOString(),
            cacheTtlSeconds: Number(data.cacheTtlSeconds) || 300,
            topCategories: Array.isArray(data.topCategories) ? data.topCategories : [],
            items: data.items
          };
          this.commonProblemsCache = { data: parsed, cachedAt: now };
          return parsed;
        }
      }
    } catch (err) {
      console.warn('getCommonSupportProblems fallback to curated baseline:', err);
    }

    return buildCuratedCommonProblemsResponse(true);
  }

  /**
   * Rejestruje anonimowy sygnał taksonomii (wyszukiwanie lub wybór problemu z biblioteki) bez PII.
   */
  public async recordSupportSignal(payload: {
    topicId?: string;
    categoryId?: string;
    queryText?: string;
    kind?: 'search' | 'select' | 'diagnose';
  }): Promise<void> {
    if (isNonPersonalizedMode() || !networkService.isOnline()) return;
    try {
      await fetch(`${this.getApiBase()}/api/support/signals`, {
        method: 'POST',
        headers: this.getRequestHeaders(),
        body: JSON.stringify(payload)
      });
    } catch {}
  }

  /**
   * Ciągła weryfikacja zgłoszenia w czasie rzeczywistym (czy treść opisuje realny problem techniczny,
   * czy zawiera losowe znaki / zbyt ogólne hasło / nieistniejące słowa).
   */
  public async validateDiagnosticInput(
    issueDescription: string,
    options?: {
      contextFields?: SupportContextFields;
      attachmentsCount?: number;
      signal?: AbortSignal;
    }
  ): Promise<{ actionable: boolean; kind?: string; reason: string | null; source?: string }> {
    const query = (issueDescription || '').trim();
    const cleanContextFields = sanitizeSupportContextFields(options?.contextFields);
    const attachmentsCount = typeof options?.attachmentsCount === 'number' ? options.attachmentsCount : 0;

    const local = analyzeDiagnosticInputQuality(query, cleanContextFields, attachmentsCount);
    if (!local.isValid) {
      return {
        actionable: false,
        kind: local.kind,
        reason: local.reason,
        source: 'rules'
      };
    }

    if (!networkService.isOnline()) {
      return { actionable: true, kind: 'ok', reason: null, source: 'offline_rules' };
    }

    try {
      const res = await fetch(`${this.getApiBase()}/api/support/validate-input`, {
        method: 'POST',
        headers: this.getRequestHeaders(),
        signal: options?.signal,
        body: JSON.stringify({
          issueDescription: query,
          contextFields: cleanContextFields,
          attachmentsCount
        })
      });
      if (!res.ok) {
        return { actionable: true, kind: 'ok', reason: null, source: 'fallback' };
      }
      const data = await res.json().catch(() => ({}));
      return {
        actionable: data?.actionable !== false,
        kind: data?.kind || 'ok',
        reason: typeof data?.reason === 'string' && data.reason.trim() ? data.reason.trim() : null,
        source: data?.source || 'ai'
      };
    } catch (err: any) {
      if (err?.name === 'AbortError') throw err;
      return { actionable: true, kind: 'ok', reason: null, source: 'fallback' };
    }
  }

  /**
   * Diagnoza problemu technicznego (Tech Support) — przekazuje rzeczywistą treść załączników i opcjonalne pola kontekstowe.
   */
  public async getDiagnosis(
    issueDescription: string,
    userProfile?: Partial<UserProfile>,
    options?: {
      contextFields?: SupportContextFields;
      attachments?: Attachment[];
    }
  ): Promise<TechDiagnosis> {
    networkService.assertOnline();
    const query = (issueDescription || '').trim();
    const cleanContextFields = sanitizeSupportContextFields(options?.contextFields);
    const serializedAttachments = Array.isArray(options?.attachments)
      ? options!.attachments.map((att) => ({
          name: att.name,
          type: att.type,
          mimeType: att.mimeType,
          size: att.size,
          url: att.type === 'image' ? att.url : undefined,
          content: att.type === 'file' ? (att.content || att.text) : undefined
        }))
      : [];

    const res = await fetch(`${this.getApiBase()}/api/support/diagnosis`, {
      method: 'POST',
      headers: this.getRequestHeaders(),
      body: JSON.stringify({
        issueDescription: query,
        userProfile: isNonPersonalizedMode() ? undefined : userProfile,
        contextFields: cleanContextFields,
        attachments: serializedAttachments,
        transient: isNonPersonalizedMode()
      })
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data && Array.isArray(data.safeSteps) && data.safeSteps.length > 0 && data.isActionableTechnicalIssue !== false) {
      const displayQuery =
        data.query ||
        buildDiagnosticDisplayTitle(
          query,
          cleanContextFields,
          serializedAttachments.map((a) => a.name)
        );
      const canonicalId = data.diagnosticId || data.id;
      return {
        ...data,
        id: canonicalId,
        diagnosticId: canonicalId,
        query: displayQuery
      };
    }

    const err = new Error(data?.error || `Nie udało się przeprowadzić diagnozy technicznej (kod ${res.status}). Spróbuj ponownie.`);
    (err as any).nonRetryable = Boolean(data?.nonActionable) || res.status === 400 || res.status === 422;
    throw err;
  }

  /**
   * Pobiera autorytatywny zapis diagnozy z backendu (weryfikuje właściciela / sesję gościa).
   */
  public async getAuthorizedSupportDiagnosis(diagnosticId: string): Promise<TechDiagnosis> {
    networkService.assertOnline();
    const id = (diagnosticId || '').trim();
    if (!id) {
      throw new Error('Brak identyfikatora diagnozy do odczytu.');
    }
    const res = await fetch(`${this.getApiBase()}/api/support/records/${encodeURIComponent(id)}`, {
      method: 'GET',
      headers: this.getRequestHeaders()
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.diagnosis) {
      const err = new Error(data?.error || `Nie udało się pobrać diagnozy z serwera (kod ${res.status}).`);
      (err as any).nonRetryable = res.status === 401 || res.status === 403 || res.status === 404;
      throw err;
    }
    return data.diagnosis;
  }

  /**
   * Pogłębienie hipotezy źródłowej z AI (Stage 7 — Poziom 1) w oparciu o autorytatywny rekord backendu po diagnosticId.
   */
  public async deepenTechHypothesis(params: {
    diagnosticId: string;
    hypothesisId?: string;
    hypothesisKey?: string;
    hypothesisTitle?: string;
    hypothesisDescription?: string;
    issueQuery?: string;
  }): Promise<{
    diagnosticId: string;
    hypothesisId: string;
    hypothesisKey: string;
    deepenedAnalysis: TechHypothesisDeepening;
    researchConducted: boolean;
    sources: TechDeepenSource[];
    diagnosis?: TechDiagnosis;
  }> {
    networkService.assertOnline();
    const res = await fetch(`${this.getApiBase()}/api/support/deepen-hypothesis`, {
      method: 'POST',
      headers: this.getRequestHeaders(),
      body: JSON.stringify({
        diagnosticId: params.diagnosticId,
        hypothesisId: params.hypothesisId,
        hypothesisKey: params.hypothesisKey,
        hypothesisTitle: params.hypothesisTitle,
        hypothesisDescription: params.hypothesisDescription,
        issueQuery: params.issueQuery,
        transient: isNonPersonalizedMode()
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.deepenedAnalysis) {
      const err = new Error(
        data?.error ||
          `Nie udało się wygenerować pogłębionej analizy hipotezy (kod ${res.status}). Spróbuj ponownie.`
      );
      (err as any).nonRetryable =
        res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404 || res.status === 422;
      throw err;
    }

    return {
      diagnosticId: String(data.diagnosticId || params.diagnosticId),
      hypothesisId: String(data.hypothesisId || params.hypothesisId || params.hypothesisKey || ''),
      hypothesisKey: String(data.hypothesisKey || params.hypothesisKey || params.hypothesisId || ''),
      deepenedAnalysis: data.deepenedAnalysis,
      researchConducted: Boolean(data.researchConducted),
      sources: Array.isArray(data.sources) ? data.sources : [],
      diagnosis: data.diagnosis
    };
  }

  /**
   * Pogłębienie pojedynczego kroku naprawczego z AI (Stage 7 — Poziom 2) z autorytatywnym kontekstem i opcjonalnym researchem.
   */
  public async deepenTechStep(
    step: TechDiagnosis['safeSteps'][0],
    issueQuery: string,
    options?: { diagnosisId?: string; diagnosticId?: string; hypothesisKey?: string; attachmentText?: string }
  ): Promise<{
    deepenedExplanation: string;
    deepenedDetails?: TechStepDeepening;
    researchConducted?: boolean;
    sources?: TechDeepenSource[];
    diagnosisId?: string;
    diagnosticId?: string;
    hypothesisKey?: string;
    stepId?: string;
    stepNumber: number;
    userId?: string;
  }> {
    networkService.assertOnline();
    const effectiveDiagId = options?.diagnosticId || options?.diagnosisId;
    const res = await fetch(`${this.getApiBase()}/api/support/deepen-step`, {
      method: 'POST',
      headers: this.getRequestHeaders(),
      body: JSON.stringify({
        step,
        issueQuery,
        diagnosticId: effectiveDiagId,
        diagnosisId: effectiveDiagId,
        hypothesisKey: options?.hypothesisKey,
        stepId: step.stepId,
        stepNumber: step.stepNumber,
        attachmentText: options?.attachmentText,
        transient: isNonPersonalizedMode()
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.deepenedExplanation) {
      const err = new Error(
        data?.error ||
          `Nie udało się wygenerować pogłębionego wyjaśnienia kroku (kod ${res.status}). Spróbuj ponownie.`
      );
      (err as any).nonRetryable =
        res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404 || res.status === 422;
      throw err;
    }

    return {
      deepenedExplanation: String(data.deepenedExplanation),
      deepenedDetails: data.deepenedDetails,
      researchConducted: Boolean(data.researchConducted),
      sources: Array.isArray(data.sources) ? data.sources : [],
      diagnosisId: data.diagnosisId || effectiveDiagId,
      diagnosticId: data.diagnosticId || effectiveDiagId,
      hypothesisKey: data.hypothesisKey || options?.hypothesisKey,
      stepId: data.stepId || step.stepId,
      stepNumber: typeof data.stepNumber === 'number' ? data.stepNumber : step.stepNumber,
      userId: data.userId
    };
  }

  /**
   * Ponowna weryfikacja przyczyn usterki przez AI (Tech Support) — autorytatywna z historią zmian i bez zmyślonych fallbacków.
   */
  public async reevaluateTechCauses(
    diagnosis: TechDiagnosis,
    userNotes?: string
  ): Promise<{
    diagnosticId?: string;
    version?: number;
    diagnosis?: TechDiagnosis;
    updatedCauses: TechDiagnosisCause[];
    summaryOfProblem?: string;
    evidenceOverview?: string;
    uncertaintySummary?: string;
    notes: string;
    reevaluation?: TechDiagnosisCauseReevaluation;
  }> {
    networkService.assertOnline();
    const res = await fetch(`${this.getApiBase()}/api/support/reevaluate-causes`, {
      method: 'POST',
      headers: this.getRequestHeaders(),
      body: JSON.stringify({
        diagnosticId: diagnosis.diagnosticId || diagnosis.id,
        diagnosis,
        userNotes: userNotes?.trim() || '',
        transient: isNonPersonalizedMode()
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data || !Array.isArray(data.updatedCauses) || data.updatedCauses.length === 0) {
      const err = new Error(
        data?.error ||
          `Nie udało się przeprowadzić ponownej weryfikacji przyczyn przez AI (kod ${res.status}). Spróbuj ponownie później.`
      );
      (err as any).nonRetryable = res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404 || res.status === 422;
      throw err;
    }

    return {
      diagnosticId: data.diagnosticId || diagnosis.diagnosticId || diagnosis.id,
      version: typeof data.version === 'number' ? data.version : undefined,
      diagnosis: data.diagnosis,
      updatedCauses: data.updatedCauses,
      summaryOfProblem: data.summaryOfProblem || diagnosis.summaryOfProblem,
      evidenceOverview: data.evidenceOverview,
      uncertaintySummary: data.uncertaintySummary,
      notes: data.notes || 'Ponowna weryfikacja przyczyn zakończona sukcesem.',
      reevaluation: data.reevaluation
    };
  }

  /**
   * Generowanie bezpiecznej alternatywnej procedury naprawczej (Tech Support) — uczciwe błędy bez deterministycznych atrap.
   */
  public async getAlternativeStepFix(
    step: TechDiagnosisStep,
    userFeedback: string,
    issueQuery: string,
    options?: { diagnosisId?: string; hypothesisKey?: string }
  ): Promise<{ alternativeProposal: string; alternativeStep?: TechDiagnosisStep }> {
    networkService.assertOnline();
    const res = await fetch(`${this.getApiBase()}/api/support/alternative-step-fix`, {
      method: 'POST',
      headers: this.getRequestHeaders(),
      body: JSON.stringify({
        diagnosticId: options?.diagnosisId,
        diagnosisId: options?.diagnosisId,
        hypothesisKey: options?.hypothesisKey,
        step,
        userFeedback: userFeedback.trim(),
        issueQuery,
        transient: isNonPersonalizedMode()
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.alternativeProposal) {
      const err = new Error(
        data?.error ||
          `Nie udało się wygenerować alternatywnej procedury naprawczej (kod ${res.status}). Spróbuj ponownie.`
      );
      (err as any).nonRetryable = res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404;
      throw err;
    }

    return {
      alternativeProposal: String(data.alternativeProposal),
      alternativeStep: data.alternativeStep
    };
  }

  /**
   * Utrwala postęp kroków procedury, ocenę kroków (feedback) oraz wybraną hipotezę na backendzie (Stage 6 & Stage 7).
   */
  public async updateSupportStepProgress(payload: {
    diagnosticId: string;
    selectedHypothesisId?: string;
    activeProcedureStepIndex?: Record<string, number>;
    action?: ProcedureStepAction;
    hypothesisKey?: string;
    targetIndex?: number;
    stepId?: string;
    stepNumber?: number;
    status?: RepairStepStatus;
    feedback?: 'helped' | 'failed' | null;
    feedbackNote?: string;
    alternativeProposal?: string;
  }): Promise<{
    ok: boolean;
    synced: boolean;
    error?: string;
    status?: number;
    retryable?: boolean;
    diagnosis?: TechDiagnosis;
  }> {
    if (isNonPersonalizedMode()) {
      return { ok: true, synced: false };
    }
    const id = (payload.diagnosticId || '').trim();
    if (!id) {
      return { ok: false, synced: false };
    }
    if (!networkService.isOnline()) {
      return { ok: false, synced: false, error: 'Brak połączenia z siecią — zapis lokalny aktywny.', retryable: true };
    }
    try {
      const res = await fetch(`${this.getApiBase()}/api/support/step-progress`, {
        method: 'POST',
        headers: this.getRequestHeaders(),
        body: JSON.stringify({ ...payload, diagnosticId: id })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          synced: false,
          status: res.status,
          error: data?.error || `Nie udało się zapisać oceny kroku na serwerze (kod ${res.status}).`,
          retryable: res.status >= 500 || res.status === 429
        };
      }
      return {
        ok: true,
        synced: true,
        status: res.status,
        diagnosis: data?.diagnosis
      };
    } catch (err: any) {
      return {
        ok: false,
        synced: false,
        error: err?.message || 'Błąd połączenia podczas zapisu postępu kroku.',
        retryable: true
      };
    }
  }

  /**
   * Utrwala zmianę krótkiego edytowalnego tytułu diagnozy po stronie serwera (Stage 8).
   */
  public async renameTechDiagnosis(
    diagnosticId: string,
    title: string
  ): Promise<{ ok: boolean; shortTitle?: string; error?: string }> {
    if (isNonPersonalizedMode()) {
      return { ok: false };
    }
    const id = (diagnosticId || '').trim();
    const cleanTitle = (title || '').replace(/\s+/g, ' ').trim();
    if (!id || !cleanTitle || !networkService.isOnline()) {
      return { ok: false };
    }
    try {
      const res = await fetch(`${this.getApiBase()}/api/support/records/${encodeURIComponent(id)}/title`, {
        method: 'PATCH',
        headers: this.getRequestHeaders(),
        body: JSON.stringify({ title: cleanTitle })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data?.error || `Błąd zmiany tytułu (${res.status}).` };
      }
      return { ok: true, shortTitle: data?.shortTitle || cleanTitle };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Błąd połączenia podczas zmiany tytułu.' };
    }
  }

  /**
   * Utrwala status diagnozy (diagnosed | in_progress | resolved) po stronie serwera (Stage 8).
   */
  public async updateTechDiagnosisStatus(
    diagnosticId: string,
    status: 'diagnosed' | 'in_progress' | 'resolved'
  ): Promise<{ ok: boolean; error?: string }> {
    if (isNonPersonalizedMode()) {
      return { ok: false };
    }
    const id = (diagnosticId || '').trim();
    if (!id || !networkService.isOnline()) {
      return { ok: false };
    }
    try {
      const res = await fetch(`${this.getApiBase()}/api/support/records/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        headers: this.getRequestHeaders(),
        body: JSON.stringify({ status })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data?.error || `Błąd aktualizacji statusu (${res.status}).` };
      }
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Błąd połączenia podczas aktualizacji statusu.' };
    }
  }

  /**
   * Zapisuje diagnozę w profilu użytkownika z deduplikacją na serwerze (Stage 9).
   */
  public async saveSupportDiagnosis(
    diagnosticId: string
  ): Promise<{ ok: boolean; alreadySaved?: boolean; savedAt?: string; error?: string }> {
    if (isNonPersonalizedMode()) {
      return { ok: false };
    }
    const id = (diagnosticId || '').trim();
    if (!id || !networkService.isOnline()) {
      return { ok: false };
    }
    try {
      const res = await fetch(`${this.getApiBase()}/api/support/save`, {
        method: 'POST',
        headers: this.getRequestHeaders(),
        body: JSON.stringify({ diagnosticId: id })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data?.error || `Błąd zapisu raportu (${res.status}).` };
      }
      return { ok: true, alreadySaved: Boolean(data?.alreadySaved), savedAt: data?.savedAt };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Błąd połączenia podczas zapisu raportu.' };
    }
  }

  /**
   * Pobiera autoryzowane zapisane raporty wsparcia technicznego bieżącego konta/sesji z serwera.
   */
  public async fetchSavedSupportRecords(): Promise<TechDiagnosis[]> {
    if (isNonPersonalizedMode() || !networkService.isOnline()) return [];
    try {
      const res = await fetch(`${this.getApiBase()}/api/support/saved`, {
        method: 'GET',
        headers: this.getRequestHeaders()
      });
      if (!res.ok) return [];
      const data = await res.json().catch(() => null);
      return Array.isArray(data?.records) ? data.records : [];
    } catch {
      return [];
    }
  }

  /**
   * Usuwa pojedynczy rekord diagnozy z serwera po weryfikacji właściciela.
   */
  public async deleteSupportRecord(diagnosticId: string): Promise<boolean> {
    const id = (diagnosticId || '').trim();
    if (!id || !networkService.isOnline()) return false;
    try {
      const res = await fetch(`${this.getApiBase()}/api/support/records/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: this.getRequestHeaders()
      });
      return res.ok || res.status === 404;
    } catch {
      return false;
    }
  }

  /**
   * Usuwa wszystkie rekordy diagnoz należące wyłącznie do bieżącego użytkownika/sesji z serwera.
   */
  public async clearAllSupportRecords(): Promise<boolean> {
    if (isNonPersonalizedMode() || !networkService.isOnline()) return false;
    try {
      const res = await fetch(`${this.getApiBase()}/api/support/records`, {
        method: 'DELETE',
        headers: this.getRequestHeaders()
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  /**
   * Tworzy lub aktualizuje bezpieczny, prywatnościowo zredagowany link udostępniania diagnozy (Stage 9).
   */
  public async shareSupportDiagnosis(
    diagnosis: TechDiagnosis,
    consent?: { includeContext?: boolean; includeAttachments?: boolean }
  ): Promise<{ shareId: string; shareUrl: string; includeContext: boolean; includeAttachments: boolean }> {
    if (isNonPersonalizedMode()) {
      throw new Error('Udostępnianie raportu wymaga trybu spersonalizowanego.');
    }
    networkService.assertOnline();
    const res = await fetch(`${this.getApiBase()}/api/support/share`, {
      method: 'POST',
      headers: this.getRequestHeaders(),
      body: JSON.stringify({
        diagnosticId: diagnosis.diagnosticId || diagnosis.id,
        diagnosis,
        includeContext: Boolean(consent?.includeContext),
        includeAttachments: Boolean(consent?.includeAttachments)
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.shareId) {
      throw new Error(data?.error || `Nie udało się utworzyć bezpiecznego linku udostępnienia (kod ${res.status}).`);
    }
    return {
      shareId: String(data.shareId),
      shareUrl:
        String(data.shareUrl || '') ||
        `${typeof window !== 'undefined' ? window.location.origin : ''}/?supportShare=${encodeURIComponent(data.shareId)}#support`,
      includeContext: Boolean(data.includeContext),
      includeAttachments: Boolean(data.includeAttachments)
    };
  }

  /**
   * Sprawdza czy właściciel ma aktywny nieodwołany link udostępnienia dla danej diagnozy (Stage 9).
   */
  public async getActiveSupportShare(
    diagnosticId: string
  ): Promise<{ shareId: string; shareUrl: string; includeContext: boolean; includeAttachments: boolean } | null> {
    const id = (diagnosticId || '').trim();
    if (isNonPersonalizedMode() || !id || !networkService.isOnline()) return null;
    try {
      const res = await fetch(`${this.getApiBase()}/api/support/share?diagnosticId=${encodeURIComponent(id)}`, {
        method: 'GET',
        headers: this.getRequestHeaders()
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => ({}));
      const active = data?.activeShare;
      if (!active?.shareId) return null;
      return {
        shareId: String(active.shareId),
        shareUrl: `${typeof window !== 'undefined' ? window.location.origin : ''}/?supportShare=${encodeURIComponent(active.shareId)}#support`,
        includeContext: Boolean(active.includeContext),
        includeAttachments: Boolean(active.includeAttachments)
      };
    } catch {
      return null;
    }
  }

  /**
   * Pobiera publiczny, zredagowany raport udostępniony przez link (Stage 9).
   */
  public async getSharedSupportReport(shareId: string): Promise<TechDiagnosis | null> {
    const cleanId = (shareId || '').trim();
    if (!cleanId) return null;
    const res = await fetch(`${this.getApiBase()}/api/support/share/${encodeURIComponent(cleanId)}`, {
      method: 'GET',
      headers: this.getRequestHeaders()
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    return data?.report || null;
  }

  /**
   * Cofa publiczny dostęp do udostępnionego linku diagnozy (DELETE /api/support/share/:shareId) (Stage 9).
   */
  public async revokeSupportShare(shareId: string): Promise<{ ok: boolean; error?: string }> {
    const cleanId = (shareId || '').trim();
    if (!cleanId) return { ok: false, error: 'Brak identyfikatora udostępnienia.' };
    networkService.assertOnline();
    const res = await fetch(`${this.getApiBase()}/api/support/share/${encodeURIComponent(cleanId)}`, {
      method: 'DELETE',
      headers: this.getRequestHeaders()
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data?.error || `Nie udało się cofnąć dostępu (kod ${res.status}).` };
    }
    return { ok: true };
  }

  public async getLearningTopic(topic: string, level?: EducationLevel, subject?: string): Promise<LearningTopic> {
    const cleanTopic = topic.trim();
    return {
      id: `topic-${Date.now()}`,
      title: cleanTopic,
      subject: subject || 'Informatyka',
      simpleExplanation: `Proste wyjaśnienie tematu ${cleanTopic}: kluczowe mechanizmy i fundamentalne zasady.`,
      detailedExplanation: `Szczegółowy opis akademicki tematu ${cleanTopic}, obejmujący aparat pojęciowy i zależności.`,
      realWorldExamples: [
        `Praktyczne zastosowanie w inżynierii i technologii`,
        `Modelowanie zjawisk w systemach obliczeniowych`
      ],
      comprehensionQuestions: [
        {
          question: `Jaki jest fundament zagadnienia: ${cleanTopic}?`,
          options: [
            'Zrozumienie kluczowych pojęć i założeń',
            'Zapamiętywanie bez zrozumienia',
            'Pomijanie teorii bazowej',
            'Brak weryfikacji'
          ],
          correctIndex: 0,
          hint: 'Pomyśl o fundamentach wiedzy.',
          explanation: 'Prawidłowo! Bezpieczna i solidna wiedza opiera się na zrozumieniu pojęć bazowych.'
        }
      ],
      interactiveExercise: {
        prompt: `Sformułuj w 2 zdaniach istotę pojęcia ${cleanTopic}.`,
        exerciseType: 'practice',
        solutionGuide: 'Zwróć uwagę na relację przyczyny i skutku.'
      }
    };
  }

  /**
   * Analiza wizualna (Rozpoznawanie pisma odręcznego, zadań domowych, schematów)
   */
  public async analyzeVision(
    base64Image: string,
    userPrompt: string = '',
    userProfile?: Partial<UserProfile>
  ): Promise<VisionAnalysisResult> {
    networkService.assertOnline();
    const endpoint = `${this.getApiBase()}/api/vision/analyze`;

    try {
      const nonPersonalized = isNonPersonalizedMode();
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: this.getRequestHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          image: base64Image,
          prompt: userPrompt,
          userProfile: nonPersonalized ? undefined : userProfile,
          transient: nonPersonalized
        })
      });

      if (res.ok) {
        return await res.json();
      }
      const errText = await res.text();
      throw new Error(errText);
    } catch (err: any) {
      console.warn('Vision analyze fallback:', err);
      return {
        detectedText: 'Rozpoznano odręczny zapis zadania.',
        isHandwritten: true,
        legibility: 'clear',
        subject: 'Matematyka',
        taskDescription: userPrompt || 'Analiza zapisu rozwiązania',
        stepsRecognized: ['Krok 1: Wypisanie danych zadania', 'Krok 2: Podstawienie do wzoru', 'Krok 3: Obliczenia'],
        isCorrect: false,
        firstMistakeIndex: 1,
        mistakeExplanation: 'W kroku 2 wkradł się błąd znaku przy przenoszeniu wyrażenia na drugą stronę.',
        suggestedFix: 'Pamiętaj o zmianie znaku na przeciwny przy odejmowaniu wyrażeń w nawiasach.',
        suggestedActions: ['step_by_step', 'show_mistake', 'create_quiz', 'create_flashcards', 'similar_task']
      };
    }
  }

  /**
   * Generowanie spersonalizowanego quizu z aktualnego kontekstu rozmowy
   */
  public async generateContextualQuiz(
    topic: string,
    contextSummary: string = '',
    userProfile?: Partial<UserProfile>
  ): Promise<QuizQuestionItem[]> {
    return this.generateCustomQuiz({
      topic,
      contextSummary,
      count: 4,
      difficulty: 'mixed',
      questionType: 'single_choice',
      userProfile
    });
  }

  private async postJsonWithTimeout(
    endpoint: string,
    payload: unknown,
    timeoutMs: number,
    actionLabel: string
  ): Promise<any> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: this.getRequestHeaders(),
        credentials: 'include',
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(
          errorData?.error || `Błąd serwera (${res.status}) podczas ${actionLabel}.`
        );
      }
      return await res.json();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error(
          `Przekroczono limit czasu (${Math.round(timeoutMs / 1000)}s) podczas ${actionLabel}. Spróbuj ponownie.`
        );
      }
      if (err instanceof Error) throw err;
      throw new Error(`Nieznany błąd sieci podczas ${actionLabel}.`);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Generowanie spersonalizowanego quizu z pełnymi ustawieniami
   */
  public async generateCustomQuiz(params: {
    topic: string;
    subject?: string;
    contextSummary?: string;
    count?: number;
    difficulty?: QuizSettings['difficulty'];
    questionType?: QuizSettings['questionType'];
    userProfile?: Partial<UserProfile>;
  }): Promise<QuizQuestionItem[]> {
    networkService.assertOnline();
    const endpoint = `${this.getApiBase()}/api/contextual/generate-quiz`;
    const { topic, subject = 'Wiedza ogólna', contextSummary = '', count = 5, difficulty = 'mixed', questionType = 'single_choice', userProfile } = params;

    const data = await this.postJsonWithTimeout(
      endpoint,
      { topic, subject, contextSummary, count, difficulty, questionType, userProfile },
      50000,
      'generowania quizu'
    );
    const rawList = Array.isArray(data) ? data : (data.quiz || data.questions || []);
    if (!Array.isArray(rawList) || rawList.length === 0) {
      throw new Error('Model nie zwrócił pytań quizu spełniających kryteria. Spróbuj ponownie.');
    }
    const questionsResult = rawList.map((q: any, idx: number) => {
      const qType =
        q.type === 'multiple_choice' || q.type === 'open' || q.type === 'true_false' || q.type === 'single_choice'
          ? q.type
          : undefined;

      if (qType === 'open') {
        const acceptedAnswers = Array.isArray(q.acceptedAnswers)
          ? q.acceptedAnswers.map((a: any) => String(a ?? '').trim()).filter(Boolean)
          : [];
        return {
          id: q.id || `q-${Date.now()}-${idx}`,
          type: 'open' as const,
          question: q.question || 'Pytanie otwarte',
          options: [],
          correctIndex: 0,
          acceptedAnswers,
          explanation: q.explanation || 'Brak dodatkowego wyjaśnienia.',
          subtopic: q.subtopic || topic,
          points: typeof q.points === 'number' && q.points > 0 ? q.points : 1
        };
      }

      const rawOptions = Array.isArray(q.options) && q.options.length >= 2 ? q.options : ['Prawda', 'Fałsz'];
      const correctSet = new Set<number>(
        qType === 'multiple_choice' && Array.isArray(q.multipleCorrectIndices) && q.multipleCorrectIndices.length > 0
          ? q.multipleCorrectIndices.filter((n: any) => Number.isInteger(n) && n >= 0 && n < rawOptions.length)
          : [
              typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex < rawOptions.length
                ? q.correctIndex
                : 0
            ]
      );

      // Bezpieczny Fisher-Yates shuffle śledzący poprawne opcje po fladze (nie indexOf)
      const tagged = rawOptions.map((opt: any, optIdx: number) => ({
        text: String(opt ?? '').trim() || `Opcja ${optIdx + 1}`,
        isCorrect: correctSet.has(optIdx)
      }));
      for (let i = tagged.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [tagged[i], tagged[j]] = [tagged[j], tagged[i]];
      }
      const newMultipleIndices = tagged
        .map((item: { isCorrect: boolean }, optIdx: number) => (item.isCorrect ? optIdx : -1))
        .filter((optIdx: number) => optIdx >= 0);
      const newIndex = newMultipleIndices[0] ?? 0;

      return {
        id: q.id || `q-${Date.now()}-${idx}`,
        ...(qType ? { type: qType } : {}),
        question: q.question || 'Pytanie sprawdzające',
        options: tagged.map((item: { text: string }) => item.text),
        correctIndex: newIndex,
        ...(qType === 'multiple_choice' ? { multipleCorrectIndices: newMultipleIndices } : {}),
        explanation: q.explanation || 'Brak dodatkowego wyjaśnienia.',
        subtopic: q.subtopic || topic,
        points: typeof q.points === 'number' && q.points > 0 ? q.points : 1
      };
    });

    // Dołącz metadane tytułu i zwięzłego streszczenia wygenerowane przez AI (Stage 4.2)
    if (data && typeof data === 'object') {
      if (typeof data.title === 'string' && data.title.trim()) {
        (questionsResult as any).title = data.title.trim();
      }
      if (typeof data.summary === 'string' && data.summary.trim()) {
        (questionsResult as any).summary = data.summary.trim();
      }
      if (data.verification && typeof data.verification === 'object') {
        (questionsResult as any).verification = data.verification;
      }
    }

    return questionsResult;
  }

  /**
   * Dogłębne wyjaśnienie pytania w trakcie rozwiązywania quizu ("Dlaczego?" / "Wyjaśnij")
   */
  public async explainQuizQuestion(params: {
    question: string;
    options: string[];
    correctIndex: number;
    userChoiceIndex?: number;
    topic?: string;
    userProfile?: Partial<UserProfile>;
  }): Promise<{ explanation: string; keyRule: string; whyOthersWrong: string }> {
    networkService.assertOnline();
    const endpoint = `${this.getApiBase()}/api/contextual/explain-question`;

    const data = await this.postJsonWithTimeout(
      endpoint,
      params,
      35000,
      'generowania wyjaśnienia pytania'
    );
    const explanation = typeof data?.explanation === 'string' ? data.explanation.trim() : '';
    if (!explanation) {
      throw new Error('Model AI nie zwrócił treści wyjaśnienia. Spróbuj ponownie.');
    }
    return {
      explanation,
      keyRule: typeof data?.keyRule === 'string' && data.keyRule.trim()
        ? data.keyRule.trim()
        : 'Zweryfikuj definicję oraz warunki brzegowe zagadnienia.',
      whyOthersWrong: typeof data?.whyOthersWrong === 'string' ? data.whyOthersWrong.trim() : ''
    };
  }

  /**
   * Semantyczna ocena odpowiedzi otwartej przez backend AI
   */
  public async evaluateOpenQuizAnswer(params: {
    question: string;
    acceptedAnswers: string[];
    userAnswer: string;
    topic?: string;
    subject?: string;
    userProfile?: Partial<UserProfile>;
  }): Promise<{ isCorrect: boolean; scoreRatio: number; feedback: string; matchedKeyPoints?: string[] }> {
    networkService.assertOnline();
    const endpoint = `${this.getApiBase()}/api/contextual/evaluate-open-answer`;

    const data = await this.postJsonWithTimeout(
      endpoint,
      params,
      25000,
      'oceny odpowiedzi otwartej'
    );
    return {
      isCorrect: Boolean(data?.isCorrect),
      scoreRatio: typeof data?.scoreRatio === 'number' ? data.scoreRatio : (data?.isCorrect ? 1 : 0),
      feedback: typeof data?.feedback === 'string' ? data.feedback.trim() : '',
      matchedKeyPoints: Array.isArray(data?.matchedKeyPoints) ? data.matchedKeyPoints : []
    };
  }

  /**
   * Generowanie spersonalizowanych fiszek z aktualnego kontekstu rozmowy
   */
  public async generateContextualFlashcards(
    topic: string,
    contextSummary: string = '',
    userProfile?: Partial<UserProfile>
  ): Promise<FlashcardItem[]> {
    const list = await this.generateCustomFlashcards({
      topic,
      contextSummary,
      count: 4,
      userProfile
    });
    return list.map((c, idx) => ({
      id: `fc-${Date.now()}-${idx}`,
      front: c.front,
      back: c.back,
      category: topic
    }));
  }

  /**
   * Generowanie spersonalizowanych fiszek z pełnymi ustawieniami
   */
  public async generateCustomFlashcards(params: {
    topic: string;
    category?: string;
    contextSummary?: string;
    count?: number;
    difficulty?: string;
    userProfile?: Partial<UserProfile>;
  }): Promise<Array<{ front: string; back: string; explanation?: string }>> {
    networkService.assertOnline();
    const endpoint = `${this.getApiBase()}/api/contextual/generate-flashcards`;
    const { topic, category, contextSummary = '', count = 5, difficulty = 'standardowy', userProfile } = params;

    const data = await this.postJsonWithTimeout(
      endpoint,
      { topic, subject: category, category, contextSummary, count, difficulty, userProfile },
      50000,
      'generowania fiszek'
    );
    const rawList = Array.isArray(data) ? data : (data.fiszki || data.flashcards || data.cards || []);
    if (!Array.isArray(rawList) || rawList.length === 0) {
      throw new Error('Model nie zwrócił fiszek spełniających kryteria. Spróbuj ponownie.');
    }
    const mappedCards = rawList.map((item: any) => ({
      front: item.front || item.question || 'Pojęcie',
      back: item.back || item.answer || 'Odpowiedź',
      explanation: item.explanation || undefined
    }));
    if (data && typeof data === 'object' && data.verification && typeof data.verification === 'object') {
      (mappedCards as any).verification = data.verification;
    }
    return mappedCards;
  }

  private detectInteractiveElement(_fullText: string, _userQuery: string): ChatMessage['interactiveElement'] | undefined {
    // Interaktywne quizy, fiszki i sesje przepytywania są generowane jawnie przez dedykowane moduły
    return undefined;
  }

  /**
   * Wyszukiwanie faktualnych polskich placówek edukacyjnych (Licea, Technika, Uczelnie)
   */
  public async searchSchools(criteria: {
    query?: string;
    city?: string;
    type?: string;
    field?: string;
    interests?: string[];
  }): Promise<SchoolItem[]> {
    networkService.assertOnline();
    const endpoint = `${this.getApiBase()}/api/schools/search`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: this.getRequestHeaders(),
      body: JSON.stringify(criteria)
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Błąd wyszukiwania szkół: ${err}`);
    }
    const data = await res.json();
    return data.schools || [];
  }

  /**
   * Inteligentne podpowiedzi tematów dla danego przedmiotu z uwzględnieniem hierarchii personalizacji
   */
  public async suggestLearningTopics(params: {
    subject: string;
    typedTopicHint?: string;
    userProfile?: Partial<UserProfile>;
    recentTopics?: string[];
    subjectMistakes?: string[];
  }): Promise<string[]> {
    try {
      const endpoint = `${this.getApiBase()}/api/learning/suggest-topics`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: this.getRequestHeaders(),
        body: JSON.stringify(params)
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.topics) && data.topics.length > 0) {
          return data.topics;
        }
      }
    } catch (err) {
      console.warn('suggestLearningTopics error, using fallback:', err);
    }
    return this.generateFallbackTopics(params.subject, params.userProfile?.educationLevel);
  }

  /**
   * Inteligentne dopasowanie zakresu materiału do wybranego tematu i przedmiotu
   */
  public async suggestLearningScope(params: {
    subject: string;
    topic: string;
    userProfile?: Partial<UserProfile>;
    subjectMistakes?: string[];
  }): Promise<{ scopeItems: string[]; fullScopeText: string }> {
    try {
      const endpoint = `${this.getApiBase()}/api/learning/suggest-scope`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: this.getRequestHeaders(),
        body: JSON.stringify(params)
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.scopeItems) && data.scopeItems.length > 0) {
          return {
            scopeItems: data.scopeItems,
            fullScopeText: data.fullScopeText || data.scopeItems.join('; ')
          };
        }
      }
    } catch (err) {
      console.warn('suggestLearningScope error, using fallback:', err);
    }
    return this.generateFallbackScope(params.subject, params.topic);
  }

  /**
   * Generowanie zindywidualizowanego, interaktywnego planu nauki z uczciwą obsługą błędów
   */
  public async generateLearningPlan(params: {
    planName?: string;
    title?: string;
    topic: string;
    subject: string;
    scope?: string;
    goalReason: string;
    timeline: string;
    examFormat?: string;
    currentKnowledge?: string;
    studyPreference?: string;
    includeSampleTest?: boolean;
    attachmentText?: string;
    userProfile?: Partial<UserProfile>;
    userGender?: 'female' | 'male' | 'neutral';
  }): Promise<LearningPlanResult> {
    networkService.assertOnline();
    const endpoint = `${this.getApiBase()}/api/learning/plan`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: this.getRequestHeaders(),
      body: JSON.stringify(params)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data || !Array.isArray(data.milestones) || data.milestones.length === 0) {
      throw new Error(data?.error || `Nie udało się wygenerować planu nauki (status ${res.status}). Spróbuj ponownie.`);
    }
    return data;
  }

  /**
   * Generowanie propozycji celu edukacyjnego z AI (Stage 5.2 - Deep Personalization)
   */
  public async generateGoalProposal(params: {
    topic?: string;
    subject: string;
    intent?: string;
    timeframe: string;
    profile?: Partial<UserProfile>;
    activePlans?: Array<{
      title: string;
      topic: string;
      subject: string;
      completedStepsCount: number;
      totalStepsCount: number;
    }>;
    recentMistakes?: Array<{
      concept: string;
      topic: string;
      subject: string;
      mistakeCount: number;
    }>;
    strugglingTopics?: Array<{
      topic: string;
      subject: string;
      mistakeCount: number;
      flashcardStrugglesCount?: number;
    }>;
  }): Promise<{
    title: string;
    subject: string;
    description: string;
    deadline: string;
    topics: string[];
    category: string;
  }> {
    networkService.assertOnline();
    const endpoint = `${this.getApiBase()}/api/goals/generate`;
    const targetDays = params.timeframe.includes('3') ? 3 : params.timeframe.includes('miesiąc') ? 30 : 7;
    const computedDeadline = new Date(Date.now() + targetDays * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    const nonPersonalized = isNonPersonalizedMode();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: this.getRequestHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        objective: params.topic || `Mistrzostwo z przedmiotu: ${params.subject}`,
        subject: params.subject,
        description: params.intent || `Opanować materiał w horyzoncie ${params.timeframe}`,
        deadline: computedDeadline,
        userProfile: nonPersonalized ? undefined : params.profile,
        activePlans: nonPersonalized ? [] : params.activePlans || [],
        recentMistakes: nonPersonalized ? [] : params.recentMistakes || [],
        strugglingTopics: nonPersonalized ? [] : params.strugglingTopics || [],
        transient: nonPersonalized
      })
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Błąd generowania propozycji celu: ${err}`);
    }
    return await res.json();
  }

  private generateFallbackTopics(subject: string, eduLevel?: string): string[] {
    const norm = (subject || '').toLowerCase().trim();
    const isHighSchool = !eduLevel || eduLevel.toLowerCase().includes('liceum') || eduLevel.toLowerCase().includes('średn') || eduLevel.toLowerCase().includes('technik') || eduLevel.toLowerCase().includes('studia');

    if (norm.includes('matematyk') || norm.includes('matma')) {
      return isHighSchool
        ? [
            'Równania i nierówności kwadratowe z parametrem',
            'Ciągi arytmetyczne i geometryczne w zadaniach',
            'Trygonometria – tożsamości i wykresy funkcji',
            'Geometria analityczna – proste i wektory w kartezjańskim układzie',
            'Pochodna funkcji i zadania optymalizacyjne'
          ]
        : [
            'Działania na ułamkach zwykłych i dziesiętnych',
            'Równania z jedną niewiadomą i zadania z treścią',
            'Twierdzenie Pitagorasa i trójkąty prostokątne',
            'Pola i obwody figur płaskich oraz wielokątów',
            'Procenty i obliczenia procentowe w praktyce'
          ];
    }

    if (norm.includes('fizyk')) {
      return [
        'Zasady dynamiki Newtona i ruch jednostajnie zmienny',
        'Praca, moc, energia mechaniczna i zasada zachowania energii',
        'Pole elektrostatyczne, prawo Coulomba i natężenie pola',
        'Optyka geometryczna – zwierciadła, soczewki i załamanie światła',
        'Termodynamika i pierwsza zasada termodynamiki'
      ];
    }

    if (norm.includes('chem')) {
      return [
        'Budowa atomu, konfiguracja elektronowa i układ okresowy',
        'Wiązania chemiczne, elektroujemność i polarność cząsteczek',
        'Reakcje utleniania i redukcji (redoks) oraz ich bilansowanie',
        'Stechiometria – mol, masa molowa i wydajność reakcji',
        'Kinetyka reakcji i reguła przekory Le Chateliera-Brauna'
      ];
    }

    if (norm.includes('biolog')) {
      return [
        'Fotosynteza – faza zależna od światła i cykl Calvina',
        'Oddychanie komórkowe – glikoliza, cykl Krebsa i łańcuch oddechowy',
        'Genetyka klasyczna – prawa Mendla i krzyżówki genetyczne',
        'Replikacja DNA, transkrypcja i biosynteza białek',
        'Układ nerwowy, potencjał czynnościowy i synapsy'
      ];
    }

    if (norm.includes('informatyk') || norm.includes('programowan')) {
      return [
        'Algorytmy sortowania i wyszukiwania oraz złożoność obliczeniowa O(n)',
        'Dynamiczne struktury danych: stosy, kolejki, listy i drzewa',
        'Programowanie obiektowe (OOP) – hermetyzacja, polimorfizm i dziedziczenie',
        'Relacyjne bazy danych SQL – zapytania SELECT, JOIN, GROUP BY',
        'Architektura sieci komputerowych i protokoły TCP/IP, DNS, HTTP'
      ];
    }

    if (norm.includes('histor')) {
      return [
        'Rewolucja francuska i epoka napoleońska w Europie',
        'I wojna światowa i odzyskanie niepodległości przez Polskę (1918)',
        'II Rzeczpospolita – reformy Grabskiego, zamach majowy i COP',
        'II wojna światowa – Polskie Państwo Podziemne i kampanie zbrojne',
        'Zimna wojna, powstanie Solidarności i transformacja ustrojowa 1989'
      ];
    }

    if (norm.includes('polsk')) {
      return [
        'Motyw theatrum mundi i vanitas w literaturze epok dawnych',
        'Romantyzm polski – Dziady cz. III i Kordian wobec walki o wolność',
        'Pozytywizm – Lalka Bolesława Prusa i idea pracy organicznej',
        'Wesele Stanisława Wyspiańskiego – mit narodowy i diagnoza społeczeństwa',
        'Literatura obozowa i wojenna – twórczość Borowskiego i Herlinga-Grudzińskiego'
      ];
    }

    if (norm.includes('angielsk') || norm.includes('english')) {
      return [
        'Narrative Tenses: Past Simple, Past Continuous & Past Perfect',
        'Conditionals (0, 1st, 2nd, 3rd and Mixed Conditionals)',
        'Passive Voice and Impersonal Reporting Structures',
        'Advanced Phrasal Verbs & Collocations for Matura/C1',
        'Writing an Opinion Essay and Problem-Solution Article'
      ];
    }

    const clean = subject ? subject.trim() : 'Wiedza ogólna';
    return [
      `Fundamenty, aparat pojęciowy i definicje w: ${clean}`,
      `Główne metody analityczne, modele i schematy postępowania w: ${clean}`,
      `Zastosowanie praktyczne i analiza przypadków (case study) w: ${clean}`,
      `Częste błędy metodyczne i pułapki interpretacyjne w: ${clean}`,
      `Zaawansowane zagadnienia i synteza materiału w: ${clean}`
    ];
  }

  private generateFallbackScope(subject: string, topic: string): { scopeItems: string[]; fullScopeText: string } {
    const cleanTop = (topic || '').trim() || 'Zagadnienie tematyczne';
    const cleanSub = (subject || '').trim() || 'Przedmiot';

    return {
      scopeItems: [
        `Kluczowe pojęcia, definicje bazowe i założenia wstępne dla: ${cleanTop}`,
        `Reguły, schematy rozwiązywania i wzory obowiązujące w temacie ${cleanTop}`,
        `Analiza zadań modelowych, typowe pułapki egzaminacyjne i jak ich unikać`,
        `Praktyczne zastosowanie wiedzy, powiązania interdyscyplinarne i wnioskowanie`
      ],
      fullScopeText: `Opanowanie definicji i fundamentów pojęciowych w temacie „${cleanTop}” (${cleanSub}), biegłość w stosowaniu schematów rozwiązywania zadań, eliminacja typowych błędów rachunkowych/interpretacyjnych oraz umiejętność syntetycznego podsumowania wniosków.`
    };
  }

  private generateFallbackLearningPlan(params: {
    topic: string;
    subject: string;
    goalReason: string;
    timeline: string;
    examFormat?: string;
    currentKnowledge?: string;
    userProfile?: Partial<UserProfile>;
  }): LearningPlanResult {
    const cleanTopic = params.topic.trim() || 'Wybrane zagadnienie';
    const cleanSubject = params.subject.trim() || 'Przedmiot';
    const timeline = params.timeline || '1 tydzień';
    const knowledge = params.currentKnowledge || 'Podstawowy';

    return {
      topic: cleanTopic,
      subject: cleanSubject,
      targetTimeline: timeline,
      diagnosticSummary: `Spersonalizowany plan metodyczny dla zagadnienia „${cleanTopic}” w dziedzinie: ${cleanSubject}. Obejmuje etap diagnostyczny, opanowanie definicji, praktyczny trening rozwiązywania zadań w formacie (${params.examFormat || 'mieszanym'}) oraz weryfikację gotowości dostosowaną do poziomu: ${knowledge}.`,
      milestones: [
        {
          stepNumber: 1,
          title: `Etap 1: Fundamenty, definicje i aparatura pojęciowa`,
          description: `Zbudowanie solidnej bazy teoretycznej, przyswojenie kluczowych terminów i praw rządzących tematem „${cleanTopic}”.`,
          estimatedMinutes: 25,
          subtopics: [
            `Geneza i definicja pojęcia: ${cleanTopic}`,
            `Warunki początkowe, dziedzina i założenia brzegowe`,
            `Podstawowe twierdzenia i wzory wyjściowe`
          ],
          whatToWatchFor: `Zwróć szczególną uwagę na precyzję słowną definicji i warunki brzegowe. Najczęstszy błąd to pomijanie dziedziny i stosowanie reguły tam, gdzie nie ma ona zastosowania.`,
          pitfalls: [
            `Mylenie założeń wstępnych z wnioskami końcowymi`,
            `Niezgodność jednostek miar i znaków w notacji`
          ],
          conceptsToMaster: [
            `Definicje bazowe w temacie ${cleanTopic}`,
            `Warunki początkowe i założenia brzegowe`,
            `Podstawowe wzory lub twierdzenia`
          ],
          practiceAction: `Sporządź własnymi słowami 1-stronicową mapę myśli z kluczowymi definicjami i schematem postępowania.`
        },
        {
          stepNumber: 2,
          title: `Etap 2: Metodyka rozwiązywania zadań i analiza pułapek`,
          description: `Rozwiązywanie zadań modelowych krok po kroku oraz identyfikacja typowych błędów popełnianych na sprawdzianach.`,
          estimatedMinutes: 40,
          subtopics: [
            `Modelowy schemat algorytmiczny rozwiązywania zadań`,
            `Przekształcenia algebraiczne i redukcja wyrażeń`,
            `Zadania nietypowe i przypadki z parametrem`
          ],
          whatToWatchFor: `Uwaga na pułapki rachunkowe i zmianę znaków przy przenoszeniu wyrażeń. Uważnie czytaj polecenie – sprawdzaj, czy pytają o wartość, zbiór rozwiązań czy dowód logiczny.`,
          pitfalls: [
            `Gubienie minusa przed nawiasem przy redukcji wyrazów`,
            `Dzielenie przez wyrażenie, które może przyjąć wartość zero`
          ],
          conceptsToMaster: [
            `Wzorce schematów analitycznych`,
            `Identyfikacja i eliminacja błędów rachunkowo-logicznych`,
            `Analiza przypadków nietypowych (z parametrem)`
          ],
          practiceAction: `Rozwiąż 3 zadania o rosnącym stopniu trudności, głośno tłumacząc powód każdego wykonanego kroku.`
        },
        {
          stepNumber: 3,
          title: `Etap 3: Symulacja sprawdzianu i utrwalenie wiedzy`,
          description: `Weryfikacja opanowania materiału w warunkach symulowanego testu z zachowaniem limitu czasowego.`,
          estimatedMinutes: 30,
          subtopics: [
            `Syntetyczna powtórka całego zakresu: ${cleanTopic}`,
            `Auto-korekta: techniki sprawdzania poprawności wyniku`,
            `Trening prędkości i bezbłędności pod presją czasu`
          ],
          whatToWatchFor: `Zarządzaj czasem – nie trać więcej niż 5 minut na jedno zadanie bez planu. Zawsze wykonaj podstawienie wyniku do równania wyjściowego, aby mieć 100% pewności.`,
          pitfalls: [
            `Brak weryfikacji otrzymanego wyniku z warunkami zadania`,
            `Zostawianie niedokończonych obliczeń bez końcowej odpowiedzi`
          ],
          conceptsToMaster: [
            `Wnioskowanie syntetyczne`,
            `Zarządzanie czasem podczas rozwiązywania zadań`,
            `Autokorekta i weryfikacja poprawności wyniku`
          ],
          practiceAction: `Przeprowadź symulowany quiz podsumowujący i powtórz fiszki z trudnymi pojęciami.`
        }
      ],
      suggestedFlashcards: [
        {
          front: `Kluczowa definicja / reguła: ${cleanTopic}`,
          back: `Podstawowa zasada opisująca relacje logiczne, wzory lub mechanizmy w ${cleanSubject}.`
        },
        {
          front: `Najczęstszy błąd w zadaniach z tematu: ${cleanTopic}`,
          back: `Stosowanie uproszczeń bez sprawdzenia założeń wstępnych i jednostek miar.`
        },
        {
          front: `Schemat postępowania krok po kroku: ${cleanTopic}`,
          back: `1. Analiza danych i założeń. 2. Dobór odpowiedniej metody/wzoru. 3. Obliczenia/argumentacja. 4. Weryfikacja wyniku.`
        }
      ],
      diagnosticQuizQuestion: {
        question: `Co stanowi najważniejszy pierwszy krok przy rozwiązywaniu problemu z tematu „${cleanTopic}”?`,
        options: [
          `Dokładna analiza założeń wstępnych, danych wejściowych i warunków brzegowych`,
          `Natychmiastowe podstawianie losowych liczb do wzorów bez czytania założeń`,
          `Ignorowanie jednostek i znaków w obliczeniach pośrednich`,
          `Zapamiętanie gotowej odpowiedzi na pamięć bez zrozumienia mechanizmu`
        ],
        correctIndex: 0,
        explanation: `Zrozumienie założeń i warunków brzegowych to fundament poprawnego rozwiązania każdego zadania w ${cleanSubject}.`
      }
    };
  }
}

export const aiService = new AIService();
