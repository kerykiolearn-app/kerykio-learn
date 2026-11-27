import type { ActiveTab, SettingsSection, UserProfile } from '../types/index.ts';
import { ecosystemService } from './ecosystemService.ts';
import { fetchTutor3dModelBuffer } from './tutor3dModelLoader.ts';
import { TUTOR_3D_HEAD_MODEL_URL, TUTOR_3D_MODEL_URL } from '../utils/tutor3dModelConfig.ts';
import { soundEffects } from '../utils/soundEffects.ts';

export type PresentationSceneId =
  | 'chat'
  | 'learning'
  | 'help'
  | 'settings'
  | 'profile'
  | 'tutor';

export type PresentationSpeed = 'normal' | 'fast';

export const SHOWCASE_QUIZ_ANSWER_PLAN: readonly boolean[] = [true, false, true, true, true];

export interface PresentationSceneMeta {
  id: PresentationSceneId;
  number: number;
  title: string;
  shortLabel: string;
  subtitle: string;
  wowMoment?: string;
  targetDurationLabel: string;
}

export const SHOWCASE_SCENES: ReadonlyArray<PresentationSceneMeta> = [
  {
    id: 'chat',
    number: 1,
    title: 'Czat AI — Kontekstowa rozmowa, Ponów i zmiana tematów',
    shortLabel: 'Czat AI',
    subtitle: 'Pytanie, follow-up, zmiana tematu, wariant Ponów, ocena i nowy wątek',
    wowMoment: 'WOW 1: Kontekstowa inteligencja i personalizacja',
    targetDurationLabel: '~45–55 s'
  },
  {
    id: 'learning',
    number: 2,
    title: 'Nauka — Plan nauki, Fiszki i Quiz 5 pytań',
    shortLabel: 'Nauka',
    subtitle: 'Plan na poziomie zaawansowanym → Fiszki kierunkowe → Quiz 5 pytań',
    wowMoment: 'WOW 2 & 4: Zintegrowany cykl nauki i Liquid Glass',
    targetDurationLabel: '~75–90 s'
  },
  {
    id: 'help',
    number: 3,
    title: 'Pomoc — Ulepsz opis z AI i instrukcja krok po kroku',
    shortLabel: 'Pomoc',
    subtitle: 'Wybór obszaru, „Ulepsz opis z AI” i przewodnik krok po kroku',
    targetDurationLabel: '~25–30 s'
  },
  {
    id: 'settings',
    number: 4,
    title: 'Ustawienia — Pamięć AI i Bezpieczeństwo',
    shortLabel: 'Ustawienia',
    subtitle: 'Zapis nowej preferencji w Pamięci AI oraz widok Bezpieczeństwa QR',
    wowMoment: 'WOW 1: Trwała Pamięć AI konta',
    targetDurationLabel: '~20–25 s'
  },
  {
    id: 'profile',
    number: 5,
    title: 'Profil i Statystyki — Edycja danych i analityka',
    shortLabel: 'Profil',
    subtitle: 'Realna aktualizacja profilu oraz płynny przegląd statystyk',
    targetDurationLabel: '~20–25 s'
  },
  {
    id: 'tutor',
    number: 6,
    title: 'Tutor Maya 3D i Historia sesji',
    shortLabel: 'Tutor Maya',
    subtitle: 'Prezentacja modelu 3D oraz otwarcie zapisanej sesji bez mikrofonu',
    wowMoment: 'WOW 3: Tutor AI Maya 3D',
    targetDurationLabel: '~25–30 s'
  }
];

export interface VirtualCursorState {
  visible: boolean;
  x: number;
  y: number;
  clicking: boolean;
  clickPulseId?: number;
  label?: string;
}

export interface StageTitleCardState {
  id: string;
  kind: 'opening' | 'chapter' | 'closing';
  eyebrow: string;
  title: string;
  subtitle: string;
  badge?: string;
}

export interface ChoreographerVisualState {
  cursor: VirtualCursorState;
  stageCard: StageTitleCardState | null;
  activeSceneId: PresentationSceneId | null;
  activeSceneNumber: number;
  totalScenes: number;
  stepDescription: string;
  error: string | null;
}

export interface PresentationUiCallbacks {
  navigateTab: (tab: ActiveTab) => void;
  startNewChat: () => void;
  setSidebarOpen: (open: boolean) => void;
  requestSettingsSection: (section: SettingsSection) => void;
  requestProfileTab: (tab: 'profile' | 'education' | 'interests_goals' | 'statistics') => void;
  ensureTutor3dMode: () => void;
  getProfile: () => UserProfile;
}

export class PresentationAbortError extends Error {
  constructor(message = 'Presentation stopped') {
    super(message);
    this.name = 'PresentationAbortError';
  }
}

export interface PlaybackControlContext {
  signal: AbortSignal;
  isPaused: () => boolean;
  waitWhilePaused: () => Promise<void>;
  getSpeed: () => PresentationSpeed;
  updateVisual: (patch: Partial<ChoreographerVisualState>) => void;
  callbacks: PresentationUiCallbacks;
}

let stageCardCounter = 0;
function nextStageCardId(prefix: string): string {
  stageCardCounter += 1;
  return `${prefix}-${stageCardCounter}`;
}

let clickPulseCounter = 0;

function isElementVisible(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function queryAllVisible<T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T[] {
  return Array.from(root.querySelectorAll<T>(selector)).filter((el) => isElementVisible(el));
}

function findVisibleButtonByText(
  pattern: RegExp | string,
  root: ParentNode = document
): HTMLButtonElement | null {
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).filter((el) =>
    isElementVisible(el)
  );
  for (const btn of buttons) {
    const txt = (btn.innerText || btn.textContent || '').replace(/\s+/g, ' ').trim();
    const matched =
      typeof pattern === 'string'
        ? txt.toLowerCase().includes(pattern.toLowerCase())
        : pattern.test(txt);
    if (matched) return btn;
  }
  return null;
}

function findNearestScrollableContainer(el: HTMLElement | null): HTMLElement | null {
  let curr: HTMLElement | null = el?.parentElement || null;
  while (curr && curr !== document.body && curr !== document.documentElement) {
    const style = window.getComputedStyle(curr);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      curr.scrollHeight > curr.clientHeight + 8 &&
      isElementVisible(curr)
    ) {
      return curr;
    }
    curr = curr.parentElement;
  }
  return getMainScrollContainer();
}

function getMainScrollContainer(): HTMLElement | null {
  const mains = Array.from(document.querySelectorAll<HTMLElement>('main')).filter((el) => isElementVisible(el));
  for (const m of mains) {
    const nested = queryAllVisible<HTMLElement>('.overflow-y-auto', m).find(
      (c) => c.scrollHeight > c.clientHeight + 16
    );
    if (nested) return nested;
    if (m.scrollHeight > m.clientHeight + 16) return m;
  }
  const overflowContainers = queryAllVisible<HTMLElement>('.overflow-y-auto');
  return overflowContainers.find((c) => c.scrollHeight > c.clientHeight + 16) || overflowContainers[0] || null;
}

function getChatScrollContainer(): HTMLElement | null {
  const mains = queryAllVisible<HTMLElement>('main');
  for (const m of mains) {
    const candidates = queryAllVisible<HTMLElement>('.overflow-y-auto', m).filter(
      (c) =>
        !c.closest('footer') &&
        (Boolean(c.querySelector('.chat-bubble-assistant')) || c.classList.contains('flex-col'))
    );
    if (candidates.length > 0) {
      const scrollable = candidates.find((c) => c.scrollHeight > c.clientHeight + 8);
      return scrollable || candidates[candidates.length - 1];
    }
  }
  return getMainScrollContainer();
}

function setNativeInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor && descriptor.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function buildPersonaShowcaseContent(profile: UserProfile) {
  const field = `${profile.schoolField || ''} ${(profile.subjects || []).join(' ')}`.toLowerCase();

  if (field.includes('biol') || field.includes('chem') || field.includes('med')) {
    return {
      chatQuestion1: 'Wyjaśnij w 3 krótkich punktach, dlaczego niebo jest niebieskie, a zachód słońca czerwony.',
      chatFollowUp: 'A jak to zjawisko wpływa na kolor nieba na Marsie? Odpowiedz krótko w 2 zdaniach.',
      chatTopicSwitch1:
        'Zmieńmy temat na biologię: wyjaśnij krótko różnicę między fazą jasną a cyklem Calvina w fotosyntezie.',
      chatTopicSwitchFinal:
        'Na koniec zmieńmy temat na historię: podaj w 3 krótkich punktach skutki wynalezienia druku przez Gutenberga.',
      planSubject: 'Biologia',
      planTopic: 'Fotosynteza i oddychanie komórkowe',
      quizTopic: 'Fotosynteza i chloroplasty',
      quizSubject: 'Biologia',
      helpQuestion:
        'Mam problem z zapamiętaniem kolejności etapów oddychania tlenowego i bilansu ATP w komórce.',
      memoryEntry: 'Najlepiej przyswajam zagadnienia dzięki zwięzłym punktom i prostym schematom.'
    };
  }

  return {
    chatQuestion1: 'Wyjaśnij w 3 krótkich punktach, dlaczego niebo jest niebieskie, a zachód słońca czerwony.',
    chatFollowUp: 'A jak to zjawisko wpływa na kolor nieba na Marsie? Odpowiedz krótko w 2 zdaniach.',
    chatTopicSwitch1:
      'Zmieńmy temat na historię: podaj w 3 krótkich punktach główne skutki wynalezienia druku przez Gutenberga.',
    chatTopicSwitchFinal:
      'Na koniec zmieńmy temat na biologię: w 2 zdaniach wyjaśnij, jak sen utrwala pamięć długotrwałą.',
    planSubject: 'Biologia',
    planTopic: 'Fotosynteza i oddychanie komórkowe',
    quizTopic: 'Fotosynteza i chloroplasty',
    quizSubject: 'Biologia',
    helpQuestion:
      'Laptop z Windows 11 po aktualizacji wolno uruchamia przeglądarkę, a wentylator głośno pracuje.',
    memoryEntry: 'Najlepiej przyswajam zagadnienia przez krótkie etapy i konkretne przykłady.'
  };
}

class ChoreographerPrimitives {
  private cursorX = typeof window !== 'undefined' ? window.innerWidth * 0.5 : 640;
  private cursorY = typeof window !== 'undefined' ? window.innerHeight * 0.45 : 360;
  private shownChapterIds = new Set<string>();

  constructor(public readonly ctx: PlaybackControlContext) {}

  public checkAborted(): void {
    if (this.ctx.signal.aborted) {
      throw new PresentationAbortError();
    }
  }

  public scaleMs(baseMs: number): number {
    return this.ctx.getSpeed() === 'fast' ? Math.max(70, Math.round(baseMs * 0.58)) : baseMs;
  }

  public async sleep(ms: number, scaled = true): Promise<void> {
    const targetMs = scaled ? this.scaleMs(ms) : ms;
    const stepMs = 50;
    let elapsed = 0;

    while (elapsed < targetMs) {
      this.checkAborted();
      if (this.ctx.isPaused()) {
        await this.ctx.waitWhilePaused();
        this.checkAborted();
        continue;
      }
      const chunk = Math.min(stepMs, targetMs - elapsed);
      await new Promise((resolve) => window.setTimeout(resolve, chunk));
      elapsed += chunk;
    }
    this.checkAborted();
  }

  public async nextFrame(): Promise<void> {
    this.checkAborted();
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    this.checkAborted();
  }

  public async waitForCondition<T>(
    check: () => T | null | false | undefined,
    timeoutMs: number,
    errorMessage: string,
    pollMs = 110
  ): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      this.checkAborted();
      if (this.ctx.isPaused()) {
        await this.ctx.waitWhilePaused();
        this.checkAborted();
      }
      const res = check();
      if (res) return res;
      if (Date.now() >= deadline) {
        throw new Error(errorMessage);
      }
      await new Promise((resolve) => window.setTimeout(resolve, pollMs));
    }
  }

  public async waitForElement<T extends HTMLElement = HTMLElement>(
    finder: () => T | null,
    timeoutMs = 12000,
    errorMessage = 'Oczekiwany element interfejsu nie pojawił się na czas.'
  ): Promise<T> {
    return this.waitForCondition(finder, timeoutMs, errorMessage, 90);
  }

  public async waitForRectStable(el: HTMLElement, maxWaitMs = 950): Promise<DOMRect> {
    const deadline = Date.now() + maxWaitMs;
    let prev = el.getBoundingClientRect();
    let stableFrames = 0;

    while (Date.now() < deadline) {
      await this.nextFrame();
      const curr = el.getBoundingClientRect();
      if (
        curr.width > 0 &&
        curr.height > 0 &&
        Math.abs(curr.left - prev.left) < 1.5 &&
        Math.abs(curr.top - prev.top) < 1.5 &&
        Math.abs(curr.width - prev.width) < 1.5 &&
        Math.abs(curr.height - prev.height) < 1.5
      ) {
        stableFrames += 1;
        if (stableFrames >= 2) {
          return curr;
        }
      } else {
        stableFrames = 0;
      }
      prev = curr;
    }
    return el.getBoundingClientRect();
  }

  public async ensureElementVisibleInContainer(
    el: HTMLElement,
    padTop = 76,
    padBottom = 96
  ): Promise<void> {
    const container = findNearestScrollableContainer(el);
    const rect = el.getBoundingClientRect();

    const inViewport =
      rect.width > 0 &&
      rect.height > 0 &&
      rect.top >= padTop &&
      rect.bottom <= window.innerHeight - padBottom;

    let inContainer = true;
    if (container && container !== document.documentElement) {
      const cRect = container.getBoundingClientRect();
      inContainer = rect.top >= cRect.top + 18 && rect.bottom <= cRect.bottom - 18;
    }

    if (inViewport && inContainer) {
      return;
    }

    if (container && container !== document.documentElement) {
      const cRect = container.getBoundingClientRect();
      const relTop = rect.top - cRect.top;
      const desiredTop =
        rect.height > cRect.height * 0.6
          ? container.scrollTop + relTop - 28
          : container.scrollTop + relTop - (cRect.height - rect.height) * 0.45;
      const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
      const clampedTop = Math.max(0, Math.min(maxTop, desiredTop));
      container.scrollTo({ top: clampedTop, behavior: 'smooth' });
    } else {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }

    await this.sleep(240, false);
    await this.waitForRectStable(el, 900);
  }

  public async scrollChatContainerToBottom(): Promise<void> {
    const chatContainer = getChatScrollContainer();
    if (!chatContainer) return;

    const maxTop = Math.max(0, chatContainer.scrollHeight - chatContainer.clientHeight);
    if (maxTop - chatContainer.scrollTop > 4) {
      chatContainer.scrollTo({ top: chatContainer.scrollHeight, behavior: 'smooth' });
      const deadline = Date.now() + 850;
      let prevTop = chatContainer.scrollTop;
      let settled = 0;
      while (Date.now() < deadline) {
        await this.nextFrame();
        const currTop = chatContainer.scrollTop;
        if (Math.abs(currTop - prevTop) < 1.5 && chatContainer.scrollHeight - currTop - chatContainer.clientHeight <= 8) {
          settled += 1;
          if (settled >= 2) break;
        } else {
          settled = 0;
        }
        prevTop = currTop;
      }
      // Guarantee exact anchor if smooth scroll stopped 1-2px early
      if (Math.abs(chatContainer.scrollHeight - chatContainer.clientHeight - chatContainer.scrollTop) > 4) {
        chatContainer.scrollTop = chatContainer.scrollHeight;
        await this.nextFrame();
      }
    }
  }

  public async moveCursorToElement(
    el: HTMLElement,
    label?: string,
    opts?: { skipScroll?: boolean }
  ): Promise<void> {
    this.checkAborted();
    if (this.ctx.isPaused()) await this.ctx.waitWhilePaused();

    if (!opts?.skipScroll) {
      await this.ensureElementVisibleInContainer(el);
    }

    const rect = await this.waitForRectStable(el, 850);
    const x = Math.max(18, Math.min(window.innerWidth - 18, rect.left + rect.width * 0.5));
    const y = Math.max(18, Math.min(window.innerHeight - 18, rect.top + rect.height * 0.5));
    const dist = Math.hypot(x - this.cursorX, y - this.cursorY);
    this.cursorX = x;
    this.cursorY = y;

    this.ctx.updateVisual({
      cursor: {
        visible: true,
        x,
        y,
        clicking: false,
        label
      }
    });

    const travelMs = Math.max(140, Math.min(260, Math.round(110 + dist * 0.16)));
    await this.sleep(travelMs);
  }

  public async clickElement(
    el: HTMLElement,
    label?: string,
    opts?: { skipScroll?: boolean }
  ): Promise<void> {
    await this.moveCursorToElement(el, label, opts);

    // Re-verify fresh rect immediately before click so virtual cursor never clicks drifted coordinates
    const liveRect = el.getBoundingClientRect();
    if (liveRect.width > 0 && liveRect.height > 0) {
      const fx = Math.max(18, Math.min(window.innerWidth - 18, liveRect.left + liveRect.width * 0.5));
      const fy = Math.max(18, Math.min(window.innerHeight - 18, liveRect.top + liveRect.height * 0.5));
      if (Math.abs(fx - this.cursorX) > 4 || Math.abs(fy - this.cursorY) > 4) {
        this.cursorX = fx;
        this.cursorY = fy;
        this.ctx.updateVisual({
          cursor: { visible: true, x: fx, y: fy, clicking: false, label }
        });
        await this.nextFrame();
      }
    }

    clickPulseCounter += 1;
    this.ctx.updateVisual({
      cursor: {
        visible: true,
        x: this.cursorX,
        y: this.cursorY,
        clicking: true,
        clickPulseId: clickPulseCounter,
        label
      }
    });
    await this.sleep(85);
    this.checkAborted();
    el.click();
    await this.sleep(95);
    this.ctx.updateVisual({
      cursor: {
        visible: true,
        x: this.cursorX,
        y: this.cursorY,
        clicking: false,
        label: undefined
      }
    });
  }

  public async typeTextNaturally(
    el: HTMLInputElement | HTMLTextAreaElement,
    text: string
  ): Promise<void> {
    await this.clickElement(el);
    el.focus();
    setNativeInputValue(el, '');

    let current = '';
    for (let i = 0; i < text.length; i++) {
      this.checkAborted();
      if (this.ctx.isPaused()) {
        await this.ctx.waitWhilePaused();
        this.checkAborted();
      }
      current += text[i];
      setNativeInputValue(el, current);
      const isFast = this.ctx.getSpeed() === 'fast';
      const delay = isFast ? 7 : 10 + (i % 2) * 3;
      await new Promise((resolve) => window.setTimeout(resolve, delay));
    }
    if (el.value !== text) {
      setNativeInputValue(el, text);
    }
    await this.sleep(100);
  }

  public async smoothScrollContainer(
    container: HTMLElement | null,
    deltaY: number,
    durationMs = 850
  ): Promise<void> {
    const targetEl = container || getMainScrollContainer();
    if (!targetEl) return;

    const scaledDuration = this.scaleMs(durationMs);
    const startTop = targetEl.scrollTop;
    const maxTop = Math.max(0, targetEl.scrollHeight - targetEl.clientHeight);
    const destTop = Math.max(0, Math.min(maxTop, startTop + deltaY));
    if (Math.abs(destTop - startTop) < 4) return;

    const startTime = performance.now();
    await new Promise<void>((resolve, reject) => {
      const step = (now: number) => {
        if (this.ctx.signal.aborted) {
          reject(new PresentationAbortError());
          return;
        }
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / scaledDuration);
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        targetEl.scrollTop = startTop + (destTop - startTop) * eased;
        if (t < 1) {
          window.requestAnimationFrame(step);
        } else {
          resolve();
        }
      };
      window.requestAnimationFrame(step);
    });
  }

  public async selectLiquidGlassOption(
    ariaLabel: string,
    optionMatcher: RegExp | string,
    verifyMatcher?: RegExp
  ): Promise<string> {
    const trigger = await this.waitForElement(
      () => queryAllVisible<HTMLButtonElement>(`button[aria-label="${ariaLabel}"]`)[0] || null,
      8000,
      `Nie znaleziono listy wyboru „${ariaLabel}”.`
    );
    await this.clickElement(trigger);
    await this.sleep(240);

    const opt = await this.waitForElement(() => {
      const options = queryAllVisible<HTMLElement>('[role="listbox"] [role="option"]');
      for (const candidate of options) {
        const txt = (candidate.innerText || candidate.textContent || '').trim();
        const match =
          typeof optionMatcher === 'string'
            ? txt.toLowerCase().includes(optionMatcher.toLowerCase())
            : optionMatcher.test(txt);
        if (match) return candidate;
      }
      return null;
    }, 5000, `Brak dopasowania opcji w liście „${ariaLabel}”.`);

    await this.clickElement(opt);
    await this.sleep(180);

    const updatedText = (trigger.innerText || trigger.textContent || '').trim();
    if (verifyMatcher && !verifyMatcher.test(updatedText)) {
      throw new Error(
        `Wybrana opcja w „${ariaLabel}” nie utrwaliła się w interfejsie (aktualnie: „${updatedText}”).`
      );
    }
    return updatedText;
  }

  public async showChapterBanner(
    sceneKey: string,
    eyebrow: string,
    title: string,
    subtitle: string,
    badge?: string,
    durationMs = 1350
  ): Promise<void> {
    // Hard deduplication guard: never display a chapter title card twice in the same run
    if (this.shownChapterIds.has(sceneKey)) {
      return;
    }
    this.shownChapterIds.add(sceneKey);

    try {
      if (soundEffects.isEnabled()) soundEffects.play('nav');
    } catch {}

    this.ctx.updateVisual({
      cursor: { visible: false, x: this.cursorX, y: this.cursorY, clicking: false },
      stageCard: {
        id: nextStageCardId(`chapter-${sceneKey}`),
        kind: 'chapter',
        eyebrow,
        title,
        subtitle,
        badge
      }
    });
    await this.sleep(durationMs);
    this.ctx.updateVisual({ stageCard: null });
    await this.sleep(320, false);
  }

  public async dismissWelcomeTutorialIfOpen(): Promise<void> {
    const closeWelcomeBtn = queryAllVisible<HTMLButtonElement>(
      'button[aria-label="Zamknij samouczek na później"]'
    )[0];
    if (closeWelcomeBtn) {
      closeWelcomeBtn.click();
      await this.sleep(220, false);
    }
    const pauseTourBtn = queryAllVisible<HTMLButtonElement>(
      'button[title*="Wstrzymaj samouczek"]'
    )[0];
    if (pauseTourBtn) {
      pauseTourBtn.click();
      await this.sleep(200, false);
    }
  }
}

function getVisibleAssistantBubbles(): HTMLElement[] {
  return queryAllVisible<HTMLElement>('.chat-bubble-assistant');
}

function getVisibleQuizOptionButtons(): HTMLButtonElement[] {
  return queryAllVisible<HTMLButtonElement>('button')
    .filter((b) => !b.disabled)
    .filter((b) => {
      const gridParent = b.closest('.grid');
      if (!gridParent || !gridParent.className.includes('grid-cols-1')) return false;
      const badge = b.querySelector('span');
      const letter = (badge?.textContent || '').trim();
      return /^[A-Z]$/.test(letter);
    });
}

export function detectChatErrorText(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('wystąpił błąd podczas') ||
    lower.includes('brak skonfigurowanego klucza api') ||
    lower.includes('limit zapytań') ||
    lower.includes('nie udało się połączyć z serwerem ai') ||
    lower.includes('błąd połączenia:') ||
    lower.includes('openai error') ||
    lower.includes('credit_balance_exhausted') ||
    lower.includes('insufficient_quota') ||
    lower.includes('status 429') ||
    lower.includes('error (429)') ||
    lower.includes('error (401)') ||
    lower.includes('błąd serwera ai')
  );
}

async function waitForChatResponse(
  p: ChoreographerPrimitives,
  prevAssistantCount: number,
  prevLastText: string,
  timeoutMs = 55000
): Promise<HTMLElement> {
  await p.sleep(400, false);

  const latestBubble = await p.waitForCondition(
    () => {
      const stopBtn = queryAllVisible('button[aria-label="Zatrzymaj odpowiedź"]')[0];
      const bubbles = getVisibleAssistantBubbles();
      if (stopBtn) return null;
      if (bubbles.length === 0) return null;
      const last = bubbles[bubbles.length - 1];
      const txt = (last.innerText || last.textContent || '').trim();
      if (!txt) return null;
      if (bubbles.length > prevAssistantCount) return last;
      if (prevLastText && txt !== prevLastText) return last;
      if (!prevLastText && bubbles.length > 0) return last;
      return null;
    },
    timeoutMs,
    'Asystent Chat AI nie zwrócił pełnej odpowiedzi w oczekiwanym czasie.'
  );

  const text = (latestBubble.innerText || latestBubble.textContent || '').trim();
  if (detectChatErrorText(text)) {
    throw new Error(`Chat AI zwrócił błąd operacji: „${text.slice(0, 140)}”`);
  }

  return latestBubble;
}

export async function runOpeningSequence(p: ChoreographerPrimitives): Promise<void> {
  await p.dismissWelcomeTutorialIfOpen();
  p.ctx.callbacks.setSidebarOpen(window.innerWidth >= 768);
  p.ctx.callbacks.navigateTab('chat');

  try {
    if (soundEffects.isEnabled()) soundEffects.play('nav');
  } catch {}

  p.ctx.updateVisual({
    activeSceneId: null,
    activeSceneNumber: 0,
    cursor: { visible: false, x: window.innerWidth * 0.5, y: window.innerHeight * 0.5, clicking: false },
    stepDescription: 'Cinematic Opening: Kerykio Learn',
    stageCard: {
      id: nextStageCardId('opening'),
      kind: 'opening',
      eyebrow: 'Inteligentna platforma edukacyjna',
      title: 'Kerykio Learn',
      subtitle:
        'Spersonalizowana nauka z AI — Czat kontekstowy, Plany nauki, Fiszki, Quizy i Tutor Maya 3D w jednym środowisku.',
      badge: 'Prezentacja działającej aplikacji'
    }
  });
  await p.sleep(2450, false);

  p.ctx.updateVisual({ stageCard: null });
  // Allow AnimatePresence fade-out to settle directly onto the live Chat AI workspace
  await p.sleep(420, false);
}

export async function runClosingSequence(p: ChoreographerPrimitives): Promise<void> {
  try {
    if (soundEffects.isEnabled()) soundEffects.play('nav');
  } catch {}

  p.ctx.updateVisual({
    activeSceneId: null,
    cursor: { visible: false, x: window.innerWidth * 0.5, y: window.innerHeight * 0.5, clicking: false },
    stepDescription: 'Finał prezentacji marki Kerykio Learn',
    stageCard: {
      id: nextStageCardId('closing'),
      kind: 'closing',
      eyebrow: 'Kerykio Learn',
      title: 'Jedna platforma. Pełny rytm nauki.',
      subtitle:
        'Czat AI • Plany nauki • Fiszki Spaced Repetition • Quizy • Pamięć AI • Tutor Maya 3D',
      badge: 'Prezentacja na żywo zakończona'
    }
  });
  await p.sleep(2500, false);
  p.ctx.updateVisual({ stageCard: null });
  await p.sleep(360, false);
}

async function sendChatPrompt(p: ChoreographerPrimitives, promptText: string, label: string): Promise<HTMLElement> {
  const textarea = await p.waitForElement(
    () => queryAllVisible<HTMLTextAreaElement>('footer form textarea')[0] || null,
    8000,
    'Nie znaleziono pola wiadomości w module Czat AI.'
  );
  const prevBubbles = getVisibleAssistantBubbles();
  const prevCount = prevBubbles.length;
  const prevLastText =
    prevCount > 0 ? (prevBubbles[prevCount - 1].innerText || prevBubbles[prevCount - 1].textContent || '').trim() : '';

  await p.typeTextNaturally(textarea, promptText);
  const sendBtn = await p.waitForElement(
    () => queryAllVisible<HTMLButtonElement>('footer form button[aria-label="Wyślij wiadomość"]')[0] || null,
    5000,
    'Przycisk wysyłania w Czacie AI jest niedostępny.'
  );
  await p.clickElement(sendBtn, label);
  const reply = await waitForChatResponse(p, prevCount, prevLastText);
  await p.scrollChatContainerToBottom();
  return reply;
}

async function triggerNewChatTopic(p: ChoreographerPrimitives, label: string): Promise<void> {
  const newChatBtn = queryAllVisible<HTMLButtonElement>('button[aria-label="Nowy czat"]')[0];
  if (newChatBtn) {
    await p.clickElement(newChatBtn, label);
  } else {
    p.ctx.callbacks.startNewChat();
  }
  await p.waitForCondition(
    () => getVisibleAssistantBubbles().length === 0 && Boolean(queryAllVisible('footer form textarea')[0]),
    6000,
    'Nowy wątek w Czacie AI nie zresetował widoku.'
  );
  await p.sleep(240);
}

async function runScene1Chat(p: ChoreographerPrimitives, showBanner: boolean): Promise<void> {
  await p.dismissWelcomeTutorialIfOpen();

  p.ctx.callbacks.setSidebarOpen(window.innerWidth >= 768);
  p.ctx.callbacks.navigateTab('chat');
  p.ctx.updateVisual({
    activeSceneId: 'chat',
    activeSceneNumber: 1,
    stepDescription: 'Scena 1: Czat AI — kontekstowa rozmowa, Ponów i zmiana tematów'
  });

  if (showBanner) {
    await p.showChapterBanner(
      'chat',
      '01 • INTELIGENTNY CZAT AI',
      'Kontekstowa rozmowa i adaptacja odpowiedzi',
      'Realne pytania, płynny follow-up, zmiana tematu, Ponów i ocena odpowiedzi.',
      'WOW 1: Kontekst i szybkość AI',
      1350
    );
  }

  if (getVisibleAssistantBubbles().length > 0) {
    p.ctx.callbacks.startNewChat();
    await p.waitForCondition(() => getVisibleAssistantBubbles().length === 0, 5000, 'Czat nie wyczyścił poprzedniej rozmowy.');
  }

  const content = buildPersonaShowcaseContent(p.ctx.callbacks.getProfile());

  // 1. Varied initial question
  p.ctx.updateVisual({ stepDescription: 'Scena 1: Pytanie otwierające w Czacie AI' });
  await sendChatPrompt(p, content.chatQuestion1, 'Wyślij pytanie');
  await p.sleep(550);

  // 2. Natural follow-up in same thread
  p.ctx.updateVisual({ stepDescription: 'Scena 1: Pytanie follow-up w tym samym wątku' });
  await sendChatPrompt(p, content.chatFollowUp, 'Follow-up');
  await p.sleep(550);

  // 3. Deliberate topic change 1 + new real AI response
  p.ctx.updateVisual({ stepDescription: 'Scena 1: Zmiana tematu na nową dziedzinę' });
  await triggerNewChatTopic(p, 'Nowy temat');
  const topicReply1 = await sendChatPrompt(p, content.chatTopicSwitch1, 'Wyślij nowy temat');
  const prevTopicReplyText = (topicReply1.innerText || topicReply1.textContent || '').trim();
  const prevCountTopic1 = getVisibleAssistantBubbles().length;
  await p.sleep(480);

  // 4. Ponów -> choose real variant ("Prościej" / fallback "Krócej"), anchored to bottom with zero vertical jump
  p.ctx.updateVisual({ stepDescription: 'Scena 1: Menu Ponów i regeneracja odpowiedzi w innym stylu' });
  await p.scrollChatContainerToBottom();

  const findEnabledPonow = (): HTMLButtonElement | null => {
    const btns = queryAllVisible<HTMLButtonElement>('button[title*="Ponów"]').filter(
      (b) => !b.disabled && b.isConnected
    );
    return btns[btns.length - 1] || null;
  };

  const findOpenVariantBtn = (): HTMLButtonElement | null => {
    const popovers = queryAllVisible<HTMLElement>('.popover-liquid-glass-strong');
    for (const pop of popovers) {
      const btn =
        findVisibleButtonByText(/^Prościej\b/i, pop) ||
        findVisibleButtonByText(/^Krócej\b/i, pop) ||
        findVisibleButtonByText(/Z prostą analogią/i, pop);
      if (btn) return btn;
    }
    return null;
  };

  const lastPonowBtn = await p.waitForElement(
    findEnabledPonow,
    6000,
    'Przycisk „Ponów” nie jest widoczny przy odpowiedzi Chat AI.'
  );

  await p.waitForRectStable(lastPonowBtn, 700);
  await p.clickElement(lastPonowBtn, 'Ponów odpowiedź', { skipScroll: true });

  let variantBtn = await p
    .waitForCondition(findOpenVariantBtn, 1400, 'Oczekiwanie na otwarcie menu Ponów', 80)
    .catch(() => null);

  if (!variantBtn) {
    const freshPonow = findEnabledPonow();
    if (freshPonow) {
      await p.scrollChatContainerToBottom();
      await p.clickElement(freshPonow, 'Ponów odpowiedź', { skipScroll: true });
    }
    variantBtn = await p.waitForElement(
      findOpenVariantBtn,
      4500,
      'Menu wariantów „Ponów” nie otworzyło się.'
    );
  }

  await p.waitForRectStable(variantBtn, 600);
  await p.clickElement(variantBtn, 'Wariant: Prościej', { skipScroll: true });

  p.ctx.updateVisual({ stepDescription: 'Scena 1: Oczekiwanie na zaktualizowaną odpowiedź AI...' });
  await waitForChatResponse(p, prevCountTopic1 - 1, prevTopicReplyText);
  await p.scrollChatContainerToBottom();
  await p.sleep(550);

  // 5. Positive feedback (thumbs-up)
  p.ctx.updateVisual({ stepDescription: 'Scena 1: Pozytywna ocena odpowiedzi (👍)' });
  await p.scrollChatContainerToBottom();
  const targetThumb = await p.waitForElement(() => {
    const btns = queryAllVisible<HTMLButtonElement>(
      'button[title="Pomocna odpowiedź"], button[aria-label*="Oceń odpowiedź pozytywnie"]'
    );
    return btns[btns.length - 1] || null;
  }, 5000, 'Przycisk pozytywnej oceny 👍 nie jest widoczny.');

  await p.waitForRectStable(targetThumb, 600);
  await p.clickElement(targetThumb, 'Pomocna odpowiedź', { skipScroll: true });
  await p.waitForCondition(
    () => queryAllVisible('button[title="Usuń pozytywną ocenę"]').length > 0,
    3000,
    'Kliknięcie oceny pozytywnej 👍 nie zapisało stanu w interfejsie.'
  );
  await p.sleep(420);

  // 6. Final topic change + real AI response
  p.ctx.updateVisual({ stepDescription: 'Scena 1: Finałowa zmiana tematu w Czacie AI' });
  await triggerNewChatTopic(p, 'Kolejny temat');
  await sendChatPrompt(p, content.chatTopicSwitchFinal, 'Wyślij temat');
  await p.sleep(650);
}

async function runScene2Learning(p: ChoreographerPrimitives, showBanner: boolean): Promise<void> {
  await p.dismissWelcomeTutorialIfOpen();

  const content = buildPersonaShowcaseContent(p.ctx.callbacks.getProfile());
  p.ctx.callbacks.navigateTab('learning');
  p.ctx.updateVisual({
    activeSceneId: 'learning',
    activeSceneNumber: 2,
    stepDescription: 'Scena 2: Nauka — Plan nauki, Fiszki i Quiz 5 pytań'
  });

  if (showBanner) {
    await p.showChapterBanner(
      'learning',
      '02 • MODUŁ NAUKI',
      'Plan Nauki → Fiszki → Quiz AI',
      'Plan bez wolnej diagnostyki, płynne Fiszki oraz 5-pytaniowy quiz na najwyższym poziomie.',
      'WOW 2 & WOW 4',
      1350
    );
  }

  const naukaTab = await p.waitForElement(
    () => document.getElementById('capsule-tab-nauka'),
    10000,
    'Nie załadowano modułu Nauka.'
  );
  await p.clickElement(naukaTab, 'Plan nauki');
  await p.sleep(220);

  const generatorTab = document.getElementById('capsule-tab-generator');
  if (generatorTab && isElementVisible(generatorTab)) {
    await p.clickElement(generatorTab);
    await p.sleep(200);
  }

  const resetPlanBtn = queryAllVisible<HTMLButtonElement>('button[title="Stwórz nowy plan nauki"]')[0];
  if (resetPlanBtn) {
    await p.clickElement(resetPlanBtn, 'Nowy plan');
    await p.sleep(240);
  }

  // 3A. Faster Learning Plan — necessary fields + highest knowledge level (NEVER Automatic)
  p.ctx.updateVisual({ stepDescription: 'Scena 2A: Konfiguracja Planu Nauki (poziom Zaawansowany)' });
  const comboArrow = await p.waitForElement(
    () => queryAllVisible<HTMLButtonElement>('button[aria-label="Rozwiń listę przedmiotów"]')[0] || null,
    8000,
    'Formularz Kreatora Planu Nauki nie jest gotowy.'
  );
  await p.clickElement(comboArrow, 'Lista przedmiotów');
  await p.sleep(260);

  const subjectOpt = await p.waitForElement(() => {
    const opts = queryAllVisible<HTMLElement>('[role="listbox"] [role="option"]');
    return (
      opts.find((o) => (o.innerText || '').toLowerCase().includes(content.planSubject.toLowerCase())) ||
      opts.find((o) => !(o.innerText || '').toLowerCase().includes('inny przedmiot')) ||
      opts[0] ||
      null
    );
  }, 5000);
  await p.clickElement(subjectOpt, content.planSubject);

  const topicInput = await p.waitForElement(
    () => queryAllVisible<HTMLInputElement>('input[placeholder*="Równania kwadratowe"]')[0] || null,
    5000
  );
  await p.typeTextNaturally(topicInput, content.planTopic);

  await p.selectLiquidGlassOption('Do czego się przygotowujesz', /Matura/i);

  // Explicit selection of HIGHEST level in Step 6 (skipping 10-question diagnostic)
  await p.selectLiquidGlassOption(
    'Aktualna wiedza',
    /Zaawansowany\s*\(81-100%\)/i,
    /Zaawansowany/i
  );

  p.ctx.updateVisual({ stepDescription: 'Scena 2A: Generowanie Planu Nauki z AI...' });
  const submitPlanBtn = await p.waitForElement(
    () => findVisibleButtonByText(/Opracuj mój plan nauki/i),
    6000,
    'Nie znaleziono przycisku „Opracuj mój plan nauki”.'
  );
  await p.clickElement(submitPlanBtn, 'Opracuj mój plan nauki');

  const planReady = await p.waitForCondition(
    () => {
      const errorBtn = findVisibleButtonByText(/Spróbuj ponownie/i);
      if (errorBtn) return { error: true as const };
      const milestoneBadge = Array.from(document.querySelectorAll('span')).find(
        (s) => isElementVisible(s) && /\d+\s+z\s+\d+\s+ukończone/i.test(s.innerText || '')
      );
      if (milestoneBadge) return { error: false as const, badge: milestoneBadge };
      return null;
    },
    65000,
    'Generowanie Planu Nauki AI przekroczyło limit czasu.'
  );
  if (planReady.error) {
    throw new Error('Generowanie Planu Nauki zakończyło się błędem backendu AI.');
  }

  await p.sleep(500);
  await p.smoothScrollContainer(null, 340, 650);
  await p.sleep(750);
  await p.smoothScrollContainer(null, -340, 480);

  // 3B. Flashcards — directional actions with zero double-clicks
  p.ctx.updateVisual({ stepDescription: 'Scena 2B: Fiszki — płynna nauka i ocena kart' });
  const fiszkiTab = await p.waitForElement(() => document.getElementById('capsule-tab-fiszki'), 6000);
  await p.clickElement(fiszkiTab, 'Fiszki');
  await p.sleep(360);

  const existingPlayerClose = queryAllVisible<HTMLButtonElement>(
    '[data-flashcard-player="active"] button'
  ).find((b) => b.querySelector('.lucide-x'));
  if (existingPlayerClose) {
    await p.clickElement(existingPlayerClose);
    await p.sleep(200);
  }

  const allDecksTab = document.getElementById('capsule-tab-all');
  if (allDecksTab && isElementVisible(allDecksTab)) {
    await p.clickElement(allDecksTab, 'Wszystkie Talie');
    await p.sleep(220);
  }

  const startStudyBtn = await p.waitForElement(
    () => findVisibleButtonByText(/Rozpocznij naukę/i),
    8000,
    'Brak dostępnej talii fiszek do rozpoczęcia nauki.'
  );
  await p.clickElement(startStudyBtn, 'Rozpocznij naukę');

  await p.waitForElement(
    () => queryAllVisible<HTMLElement>('[data-flashcard-player="active"]')[0] || null,
    8000,
    'Odtwarzacz fiszek nie otworzył się.'
  );
  await p.sleep(360);

  const getFlashcardSig = (player: HTMLElement): string => {
    const badge = player.querySelector('span')?.textContent?.trim() || '';
    const frontText = player.querySelector('.cursor-pointer.rounded-3xl p')?.textContent?.trim() || '';
    return `${badge}::${frontText}`;
  };

  const cardActions: Array<'right' | 'left'> = ['right', 'left', 'right', 'right'];
  for (let i = 0; i < cardActions.length; i++) {
    const activePlayer = queryAllVisible<HTMLElement>('[data-flashcard-player="active"]')[0];
    if (!activePlayer) break;

    const beforeSig = getFlashcardSig(activePlayer);
    p.ctx.updateVisual({
      stepDescription: `Scena 2B: Fiszka ${i + 1}/${cardActions.length} (${cardActions[i] === 'right' ? 'Opanowano' : 'Do powtórki'})`
    });

    const cardSurface = activePlayer.querySelector<HTMLElement>('.cursor-pointer.rounded-3xl');
    if (cardSurface && isElementVisible(cardSurface)) {
      await p.clickElement(cardSurface, 'Odwróć fiszkę');
      await p.waitForCondition(
        () => /ODPOWIEDŹ\s*\/\s*DEFINICJA/i.test(activePlayer.innerText || ''),
        2500,
        'Fiszka nie obróciła się po kliknięciu.'
      ).catch(() => {});
      await p.sleep(280);
    }

    const actionBtn =
      cardActions[i] === 'left'
        ? findVisibleButtonByText(/Do powtórki/i, activePlayer)
        : findVisibleButtonByText(/Opanowano/i, activePlayer);

    if (!actionBtn) break;
    await p.clickElement(actionBtn, cardActions[i] === 'left' ? 'Do powtórki' : 'Opanowano');

    // Wait strictly for next card (or session finish) to prevent double-clicking one card
    await p.waitForCondition(
      () => {
        const curr = queryAllVisible<HTMLElement>('[data-flashcard-player="active"]')[0];
        if (!curr) return true;
        return getFlashcardSig(curr) !== beforeSig;
      },
      3000,
      'Przejście do kolejnej fiszki nie zakończyło się na czas.'
    ).catch(() => {});
    await p.sleep(240);
  }

  const playerStillOpen = queryAllVisible<HTMLElement>('[data-flashcard-player="active"]')[0];
  const closePlayerBtn = playerStillOpen?.querySelector<HTMLButtonElement>('button .lucide-x')?.closest('button');
  if (closePlayerBtn && isElementVisible(closePlayerBtn)) {
    await p.clickElement(closePlayerBtn);
    await p.sleep(300);
  }

  // 3C. Real 5-question quiz on HIGHEST difficulty + exact answer sequence (Q1✅ Q2❌ Q3✅ Q4✅ Q5✅) + completion screen
  p.ctx.updateVisual({ stepDescription: 'Scena 2C: Konfiguracja Quizu 5 pytań (poziom Trudny)' });
  const quizyTab = await p.waitForElement(() => document.getElementById('capsule-tab-quizy'), 6000);
  await p.clickElement(quizyTab, 'Quizy');
  await p.sleep(350);

  const returnToListBtn = findVisibleButtonByText(/Powrót do listy quizów/i);
  if (returnToListBtn) {
    await p.clickElement(returnToListBtn);
    await p.sleep(250);
  }

  const genQuizTrigger = await p.waitForElement(
    () => findVisibleButtonByText(/Generuj quiz z AI/i) || findVisibleButtonByText(/Rozwiąż nowy quiz/i),
    6000,
    'Nie znaleziono przycisku „Generuj quiz z AI”.'
  );
  await p.clickElement(genQuizTrigger, 'Generuj quiz z AI');

  const quizModalRoot = await p.waitForElement(() => {
    const h2 = Array.from(document.querySelectorAll('h2')).find(
      (el) => isElementVisible(el) && /Konfiguracja quizu/i.test(el.innerText || '')
    );
    return (h2?.closest('.fixed.inset-0') as HTMLElement) || null;
  }, 5000, 'Okno konfiguracji quizu nie otworzyło się.');

  const qTopicInput = await p.waitForElement(
    () => queryAllVisible<HTMLInputElement>('input[placeholder*="Funkcja kwadratowa"]', quizModalRoot)[0] || null,
    4000
  );
  await p.typeTextNaturally(qTopicInput, content.quizTopic);

  const qSubjectInput = queryAllVisible<HTMLInputElement>('input[placeholder*="Matematyka"]', quizModalRoot)[0];
  if (qSubjectInput) {
    await p.typeTextNaturally(qSubjectInput, content.quizSubject);
  }

  const count5Btn = findVisibleButtonByText(/^5$/, quizModalRoot);
  if (count5Btn) {
    await p.clickElement(count5Btn, '5 pytań');
  }

  // Explicitly select HIGHEST fixed difficulty ("Trudny") — verify selected
  const hardBtn = await p.waitForElement(
    () => findVisibleButtonByText(/^Trudny$/i, quizModalRoot),
    4000,
    'Brak opcji najwyższego poziomu trudności „Trudny” w konfiguratorze quizu.'
  );
  await p.clickElement(hardBtn, 'Poziom: Trudny');
  await p.waitForCondition(
    () => hardBtn.getAttribute('data-active') === 'true',
    2500,
    'Poziom trudności „Trudny” nie został aktywowany.'
  );

  const singleChoiceBtn = findVisibleButtonByText(/^Jednokrotny wybór$/i, quizModalRoot);
  if (singleChoiceBtn) {
    await p.clickElement(singleChoiceBtn, 'Jednokrotny wybór');
  }

  const existingQuizIds = new Set(ecosystemService.getQuizzes().map((q) => q.id));

  const submitQuizBtn = await p.waitForElement(
    () => findVisibleButtonByText(/Wygeneruj quiz/i, quizModalRoot),
    4000,
    'Brak przycisku „Wygeneruj quiz (5 pytań)”.'
  );
  await p.clickElement(submitQuizBtn, 'Wygeneruj quiz');

  p.ctx.updateVisual({ stepDescription: 'Scena 2C: Generowanie realnego Quizu 5 pytań (poziom Trudny)...' });
  await p.waitForCondition(
    () => {
      const hasQuestion1 = /Pytanie\s+1\s+z\s+5/i.test(document.body.innerText || '');
      return hasQuestion1 && getVisibleQuizOptionButtons().length >= 2;
    },
    65000,
    'Wygenerowany quiz 5 pytań nie uruchomił się w oczekiwanym czasie.'
  );

  const createdQuiz =
    ecosystemService.getQuizzes().find((q) => !existingQuizIds.has(q.id) && q.status === 'active') ||
    ecosystemService.getQuizzes().find((q) => q.status === 'active' && q.questions.length === 5);

  if (!createdQuiz || createdQuiz.questions.length < 5) {
    throw new Error('Wygenerowany quiz nie zawiera oczekiwanych 5 pytań w serwisie ekosystemu.');
  }

  const totalQuestions = SHOWCASE_QUIZ_ANSWER_PLAN.length;
  for (let qIdx = 0; qIdx < totalQuestions; qIdx++) {
    const expectCorrect = SHOWCASE_QUIZ_ANSWER_PLAN[qIdx];
    p.ctx.updateVisual({
      stepDescription: `Scena 2C: Quiz ${qIdx + 1}/${totalQuestions} (${expectCorrect ? 'odpowiedź poprawna' : 'celowy błąd demonstracyjny'})`
    });

    await p.waitForCondition(
      () => new RegExp(`Pytanie\\s+${qIdx + 1}\\s+z\\s+${totalQuestions}`, 'i').test(document.body.innerText || ''),
      8000,
      `Pytanie ${qIdx + 1} quizu nie wyświetliło się.`
    );

    const optButtons = await p.waitForCondition(
      () => {
        const btns = getVisibleQuizOptionButtons();
        return btns.length >= 2 ? btns : null;
      },
      6000,
      `Opcje odpowiedzi dla pytania ${qIdx + 1} nie pojawiły się.`
    );

    const liveQuiz = ecosystemService.getQuiz(createdQuiz.id) || createdQuiz;
    const questionData = liveQuiz.questions[qIdx];
    const correctIdx =
      typeof questionData?.correctIndex === 'number' &&
      questionData.correctIndex >= 0 &&
      questionData.correctIndex < optButtons.length
        ? questionData.correctIndex
        : 0;

    const targetOptIdx = expectCorrect
      ? correctIdx
      : (correctIdx + 1) % optButtons.length;

    const targetBtn = optButtons[targetOptIdx];
    const letter = String.fromCharCode(65 + targetOptIdx);
    await p.clickElement(
      targetBtn,
      expectCorrect ? `Opcja ${letter}` : `Celowy błąd: ${letter}`
    );

    await p.waitForElement(
      () => findVisibleButtonByText(/^(Następne pytanie|Zobacz wyniki)$/i),
      5000,
      'Po wyborze odpowiedzi w quizie nie pojawił się przycisk przejścia dalej.'
    );

    // Hold briefly so correct green or intentional wrong red/green feedback is clear on video
    await p.sleep(expectCorrect ? 320 : 620);

    const advanceBtnLabel = qIdx + 1 < totalQuestions ? 'Następne pytanie' : 'Zobacz wyniki';
    const freshNextBtn = await p.waitForElement(
      () => findVisibleButtonByText(/^(Następne pytanie|Zobacz wyniki)$/i),
      4000,
      'Przycisk przejścia do kolejnego pytania quizu zniknął przed kliknięciem.'
    );
    await p.clickElement(freshNextBtn, advanceBtnLabel);

    const expectedNextPattern =
      qIdx + 1 < totalQuestions
        ? new RegExp(`Pytanie\\s+${qIdx + 2}\\s+z\\s+${totalQuestions}`, 'i')
        : /Podsumowanie quizu/i;

    const advanced = await p
      .waitForCondition(
        () => expectedNextPattern.test(document.body.innerText || ''),
        2200,
        'Oczekiwanie na przejście pytania quizu'
      )
      .catch(() => false);

    if (!advanced) {
      const retryNextBtn = findVisibleButtonByText(/^(Następne pytanie|Zobacz wyniki)$/i);
      if (retryNextBtn) {
        await p.clickElement(retryNextBtn, advanceBtnLabel);
      }
      await p.waitForCondition(
        () => expectedNextPattern.test(document.body.innerText || ''),
        7000,
        qIdx + 1 < totalQuestions
          ? `Pytanie ${qIdx + 2} quizu nie wyświetliło się.`
          : 'Ekran podsumowania quizu nie wyświetlił się po ostatnim pytaniu.'
      );
    }
  }

  p.ctx.updateVisual({ stepDescription: 'Scena 2C: Ekran końcowy i podsumowanie wyniku 4/5 (80%)' });
  const summaryHeading = await p.waitForElement(
    () =>
      Array.from(document.querySelectorAll('h2')).find(
        (h) => isElementVisible(h) && /Podsumowanie quizu/i.test(h.innerText || '')
      ) || null,
    8000,
    'Ekran podsumowania quizu nie wyświetlił się po ostatnim pytaniu.'
  );
  await p.ensureElementVisibleInContainer(summaryHeading);
  await p.sleep(1400);
}

async function runScene3Help(p: ChoreographerPrimitives, showBanner: boolean): Promise<void> {
  await p.dismissWelcomeTutorialIfOpen();

  const content = buildPersonaShowcaseContent(p.ctx.callbacks.getProfile());
  p.ctx.callbacks.navigateTab('help');
  p.ctx.updateVisual({
    activeSceneId: 'help',
    activeSceneNumber: 3,
    stepDescription: 'Scena 3: Pomoc — Ulepsz opis z AI i instrukcja krok po kroku'
  });

  if (showBanner) {
    await p.showChapterBanner(
      'help',
      '03 • MODUŁ POMOC',
      'Diagnostyka z AI i instrukcja krok po kroku',
      'Wybór obszaru tematycznego, dopracowanie opisu z AI oraz czytelny przewodnik.',
      'Asystent Pomocy',
      1300
    );
  }

  const newGuideBtn = findVisibleButtonByText(/Nowe pytanie|Wróć do wyboru|Zamknij instrukcję/i);
  if (newGuideBtn) {
    await p.clickElement(newGuideBtn);
    await p.sleep(240);
  }

  const areaBtn = await p.waitForElement(
    () =>
      findVisibleButtonByText(/Technologia|Komputery/i) ||
      findVisibleButtonByText(/Nauka i edukacja/i) ||
      findVisibleButtonByText(/Matematyka i nauki ścisłe/i) ||
      findVisibleButtonByText(/Dowolny temat/i),
    10000,
    'Nie znaleziono obszarów tematycznych w module Pomoc.'
  );
  await p.clickElement(areaBtn, 'Obszar tematyczny');
  await p.sleep(280);

  const problemTextarea = await p.waitForElement(
    () => document.getElementById('problemInput') as HTMLTextAreaElement | null,
    8000,
    'Pole opisu problemu w module Pomoc nie pojawiło się.'
  );
  await p.ensureElementVisibleInContainer(problemTextarea);
  await p.typeTextNaturally(problemTextarea, content.helpQuestion);

  const beforeRefineText = problemTextarea.value;
  p.ctx.updateVisual({ stepDescription: 'Scena 3: Ulepszanie opisu z AI' });
  const refineBtn = await p.waitForElement(
    () => queryAllVisible<HTMLButtonElement>('button[title*="Popraw i ulepsz opis"]')[0] || null,
    5000,
    'Przycisk „Ulepsz opis z AI” jest niedostępny.'
  );
  await p.clickElement(refineBtn, 'Ulepsz opis z AI');

  const refinedOutcome = await p.waitForCondition(
    () => {
      const errorAlert = queryAllVisible<HTMLElement>('[role="alert"], .bg-rose-500\\/15, .bg-rose-500\\/20').find(
        (el) => /(błąd|429|quota|credit|nie udało się)/i.test(el.innerText || el.textContent || '')
      );
      if (errorAlert) {
        return { error: (errorAlert.innerText || errorAlert.textContent || '').trim() };
      }
      const busy = findVisibleButtonByText(/Ulepszam opis z AI/i);
      if (busy) return null;
      if (problemTextarea.value.trim().length > 0 && problemTextarea.value !== beforeRefineText) {
        return { error: null as string | null };
      }
      return null;
    },
    35000,
    'Operacja „Ulepsz opis z AI” nie zakończyła się pomyślnie.'
  );
  if (refinedOutcome.error) {
    throw new Error(`Pomoc „Ulepsz opis z AI” zwróciła błąd backendu: ${refinedOutcome.error.slice(0, 140)}`);
  }
  await p.sleep(950);

  p.ctx.updateVisual({ stepDescription: 'Scena 3: Generowanie instrukcji krok po kroku' });
  const generateBtn = await p.waitForElement(
    () => findVisibleButtonByText(/Generuj instrukcję krok po kroku/i),
    5000
  );
  await p.clickElement(generateBtn, 'Generuj instrukcję');

  const guideOutcome = await p.waitForCondition(
    () => {
      const errorAlert = queryAllVisible<HTMLElement>('[role="alert"], .bg-rose-500\\/15, .bg-rose-500\\/20').find(
        (el) => /(błąd|429|quota|credit|nie udało się)/i.test(el.innerText || el.textContent || '')
      );
      if (errorAlert) {
        return { error: (errorAlert.innerText || errorAlert.textContent || '').trim() };
      }
      const stillLoading = findVisibleButtonByText(/Przygotowuję instrukcję krok po kroku/i);
      if (stillLoading) return null;
      const inputStillVisible = document.getElementById('problemInput');
      if (!inputStillVisible || Boolean(findVisibleButtonByText(/Następny krok|Zalicz krok|Podsumowanie/i))) {
        return { error: null as string | null };
      }
      return null;
    },
    65000,
    'Generowanie instrukcji krok po kroku przekroczyło limit czasu.'
  );
  if (guideOutcome.error) {
    throw new Error(`Generowanie instrukcji Pomoc zwróciło błąd backendu: ${guideOutcome.error.slice(0, 140)}`);
  }

  await p.sleep(900);
  await p.smoothScrollContainer(null, 240, 850);
  await p.sleep(1300);
}

async function runScene4Settings(p: ChoreographerPrimitives, showBanner: boolean): Promise<void> {
  await p.dismissWelcomeTutorialIfOpen();

  const content = buildPersonaShowcaseContent(p.ctx.callbacks.getProfile());
  p.ctx.callbacks.navigateTab('settings');
  p.ctx.callbacks.requestSettingsSection('memory');
  p.ctx.updateVisual({
    activeSceneId: 'settings',
    activeSceneNumber: 4,
    stepDescription: 'Scena 4: Ustawienia — Pamięć AI i Bezpieczeństwo'
  });

  if (showBanner) {
    await p.showChapterBanner(
      'settings',
      '04 • PAMIĘĆ AI I BEZPIECZEŃSTWO',
      'Kontrola kontekstu i parowanie urządzeń',
      'Zapis realnej informacji w Pamięci AI oraz przegląd sekcji Bezpieczeństwo.',
      'WOW 1: Pamięć długotrwała AI',
      1300
    );
  }

  const memoryInput = await p.waitForElement(
    () => queryAllVisible<HTMLInputElement>('input[placeholder*="Lepiej rozumiem fizykę"]')[0] || null,
    10000,
    'Sekcja Pamięci AI w Ustawieniach nie załadowała się.'
  );

  // Append a concise differentiating suffix only if the exact phrase already exists
  const alreadyPresent = (document.body.innerText || '').includes(content.memoryEntry.slice(0, 32));
  const entryToSave = alreadyPresent
    ? `${content.memoryEntry} [styl prezentacji]`
    : content.memoryEntry;

  await p.typeTextNaturally(memoryInput, entryToSave);

  const memoryForm = memoryInput.closest('form');
  const saveMemoryBtn = memoryForm
    ? findVisibleButtonByText(/^Zapisz$/i, memoryForm)
    : findVisibleButtonByText(/^Zapisz$/i);
  if (!saveMemoryBtn) {
    throw new Error('Przycisk zapisu nowego wpisu Pamięci AI nie jest widoczny.');
  }
  await p.clickElement(saveMemoryBtn, 'Zapisz w pamięci AI');

  await p.waitForCondition(
    () => (document.body.innerText || '').includes(entryToSave.slice(0, 36)),
    10000,
    'Nowy wpis Pamięci AI nie zapisał się w widoku.'
  );
  await p.smoothScrollContainer(null, 180, 650);
  await p.sleep(1150);

  p.ctx.updateVisual({ stepDescription: 'Scena 4B: Bezpieczeństwo i parowanie QR' });
  p.ctx.callbacks.requestSettingsSection('security');
  const securityTabBtn = document.getElementById('capsule-tab-security');
  if (securityTabBtn && isElementVisible(securityTabBtn)) {
    await p.clickElement(securityTabBtn, 'Bezpieczeństwo');
  }

  await p.waitForCondition(
    () =>
      Boolean(
        Array.from(document.querySelectorAll('h1')).find(
          (h) => isElementVisible(h) && /Bezpieczeństwo i Prywatność/i.test(h.innerText || '')
        )
      ),
    8000,
    'Sekcja Bezpieczeństwo i Prywatność nie otworzyła się.'
  );
  await p.sleep(850);
  await p.smoothScrollContainer(null, 300, 900);
  await p.sleep(1350);
}

async function runScene5Profile(p: ChoreographerPrimitives, showBanner: boolean): Promise<void> {
  await p.dismissWelcomeTutorialIfOpen();

  p.ctx.callbacks.navigateTab('profile');
  p.ctx.callbacks.requestProfileTab('profile');
  p.ctx.updateVisual({
    activeSceneId: 'profile',
    activeSceneNumber: 5,
    stepDescription: 'Scena 5: Profil i Statystyki — realna aktualizacja i wykresy'
  });

  if (showBanner) {
    await p.showChapterBanner(
      'profile',
      '05 • PROFIL I STATYSTYKI',
      'Personalizacja konta i realne statystyki',
      'Aktualizacja profilu ucznia i przegląd czytelnych metryk nauki.',
      'Realne dane użytkownika',
      1300
    );
  }

  const ageInput = await p.waitForElement(
    () => (document.getElementById('profile-age-input') as HTMLInputElement | null),
    10000,
    'Pole wieku w Profilu nie załadowało się.'
  );
  const currentAge = parseInt(ageInput.value || '18', 10) || 18;
  const shouldDecrement = currentAge >= 90;
  const ageStepBtn = await p.waitForElement(
    () =>
      queryAllVisible<HTMLButtonElement>(
        shouldDecrement ? 'button[aria-label="Zmniejsz wiek"]' : 'button[aria-label="Zwiększ wiek"]'
      )[0] || null,
    5000
  );
  await p.clickElement(ageStepBtn, 'Aktualizacja wieku');
  const updatedAge = parseInt(ageInput.value || String(currentAge), 10);

  const saveProfileBtn = await p.waitForElement(
    () => findVisibleButtonByText(/Zapisz profil/i),
    6000,
    'Przycisk „Zapisz profil” jest niedostępny.'
  );
  await p.clickElement(saveProfileBtn, 'Zapisz profil');

  await p.waitForCondition(
    () => {
      const freshAge = parseInt((document.getElementById('profile-age-input') as HTMLInputElement)?.value || '', 10);
      return freshAge === updatedAge;
    },
    5000,
    'Zmiana wieku w Profilu nie zapisała się poprawnie.'
  );
  await p.sleep(750);

  p.ctx.updateVisual({ stepDescription: 'Scena 5: Przegląd wykresów w Statystykach' });
  const statsTabBtn = await p.waitForElement(
    () => document.getElementById('capsule-tab-statistics'),
    6000,
    'Zakładka Statystyki w Profilu nie jest widoczna.'
  );
  await p.clickElement(statsTabBtn, 'Statystyki');
  p.ctx.callbacks.requestProfileTab('statistics');

  const statsSection = await p.waitForElement(
    () => queryAllVisible<HTMLElement>('[data-tutorial-target="profile-statistics-section"]')[0] || null,
    8000,
    'Sekcja Statystyki w Profilu nie otworzyła się.'
  );
  await p.sleep(700);
  const statsContainer = findNearestScrollableContainer(statsSection);
  await p.smoothScrollContainer(statsContainer, 360, 1000);
  await p.sleep(1300);
  await p.smoothScrollContainer(statsContainer, -200, 700);
  await p.sleep(700);
}

async function runScene6Tutor(p: ChoreographerPrimitives, showBanner: boolean): Promise<void> {
  await p.dismissWelcomeTutorialIfOpen();

  p.ctx.updateVisual({
    activeSceneId: 'tutor',
    activeSceneNumber: 6,
    stepDescription: 'Scena 6: Tutor Maya 3D oraz historia zapisanych sesji'
  });

  // Pre-buffer the real 3D GLB model BEFORE mounting TutorAvatar3D so StrictMode never aborts inflight download
  const preloadModel = Promise.all([
    fetchTutor3dModelBuffer(undefined, undefined, TUTOR_3D_HEAD_MODEL_URL).catch(() => null),
    fetchTutor3dModelBuffer(undefined, undefined, TUTOR_3D_MODEL_URL).catch(() => null)
  ]);
  await Promise.all([
    preloadModel,
    showBanner
      ? p.showChapterBanner(
          'tutor',
          '06 • TUTOR MAYA 3D',
          'Interaktywny awatar 3D i Historia sesji',
          'Prezentacja realnego modelu 3D Maya i archiwum rozmów — bez wywoływania mikrofonu.',
          'WOW 3: Tutor AI Maya',
          1300
        )
      : Promise.resolve()
  ]);

  p.ctx.callbacks.navigateTab('tutor');

  await p.waitForCondition(
    () => queryAllVisible<HTMLButtonElement>('button[aria-label="Historia"]').length > 0,
    12000,
    'Moduł Tutor Maya nie otworzył się.'
  );

  const switchTo3dBtn = queryAllVisible<HTMLButtonElement>(
    'button[aria-label="Przełącz wygląd awatara na 3D"]'
  )[0];
  if (switchTo3dBtn) {
    await p.clickElement(switchTo3dBtn, 'Tryb 3D Maya');
  } else {
    p.ctx.callbacks.ensureTutor3dMode();
  }

  // Wait explicitly until both downloading/loading indicators disappear AND 3D canvas has painted
  p.ctx.updateVisual({ stepDescription: 'Scena 6: Ładowanie i prezentacja awatara 3D Maya' });
  await p.sleep(900, false);
  await p.waitForCondition(
    () => {
      const loading3d = Array.from(document.querySelectorAll('span, div, p')).some(
        (el) =>
          isElementVisible(el) &&
          /Pobieranie modelu 3D|Ładowanie modelu|Ładowanie 3D/i.test(el.innerText || '')
      );
      if (loading3d) return false;
      const canvasReady = queryAllVisible<HTMLCanvasElement>('canvas').some((c) => {
        const r = c.getBoundingClientRect();
        return r.width >= 100 && r.height >= 100;
      });
      return canvasReady;
    },
    22000,
    'Model 3D Maya nie zakończył ładowania lub scena 3D nie wyrenderowała się.'
  );

  await p.sleep(2300, false);

  // Open Tutor session history (no live call, no microphone request)
  p.ctx.updateVisual({ stepDescription: 'Scena 6: Otwieranie zapisanej historii sesji z Mayą' });
  const historyBtn = await p.waitForElement(
    () => queryAllVisible<HTMLButtonElement>('button[aria-label="Historia"]')[0] || null,
    6000,
    'Przycisk Historia w module Tutor Maya jest niedostępny.'
  );
  await p.clickElement(historyBtn, 'Historia sesji Mayi');

  await p.waitForCondition(
    () =>
      Boolean(
        document.querySelector('[id^="session-"]') ||
          findVisibleButtonByText(/Rozmowa Live/i) ||
          (document.body.innerText || '').includes('Sesja')
      ),
    8000,
    'Widok historii sesji Tutora nie otworzył się.'
  );
  await p.sleep(1000);
  await p.smoothScrollContainer(null, 240, 850);
  await p.sleep(1350);
}

async function runSceneInternal(
  sceneId: PresentationSceneId,
  p: ChoreographerPrimitives,
  showBanner: boolean
): Promise<void> {
  switch (sceneId) {
    case 'chat':
      return runScene1Chat(p, showBanner);
    case 'learning':
      return runScene2Learning(p, showBanner);
    case 'help':
      return runScene3Help(p, showBanner);
    case 'settings':
      return runScene4Settings(p, showBanner);
    case 'profile':
      return runScene5Profile(p, showBanner);
    case 'tutor':
      return runScene6Tutor(p, showBanner);
  }
}

export async function runShowcaseScene(
  sceneId: PresentationSceneId,
  ctx: PlaybackControlContext,
  options: { showChapterBanner: boolean }
): Promise<void> {
  const p = new ChoreographerPrimitives(ctx);
  return runSceneInternal(sceneId, p, options.showChapterBanner);
}

export async function runFullCommercialShowcase(ctx: PlaybackControlContext): Promise<void> {
  const p = new ChoreographerPrimitives(ctx);
  await runOpeningSequence(p);
  for (const scene of SHOWCASE_SCENES) {
    p.checkAborted();
    if (scene.id === 'profile') {
      void fetchTutor3dModelBuffer(undefined, undefined, TUTOR_3D_MODEL_URL).catch(() => {});
    }
    await runSceneInternal(scene.id, p, true);
    await p.sleep(320, false);
  }
  await runClosingSequence(p);
}
