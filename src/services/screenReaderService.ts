// ============================================================================
// Kerykio Learn - Screen Reader Service (WCAG 2.2 AA/AAA Accessible Announcements)
// Provides live ARIA polite & assertive speech region announcements + optional Web Speech voice reader
// ============================================================================

const INTERACTIVE_CONTROL_SELECTOR = [
  'button',
  'a[href]',
  'input:not([type="hidden"])',
  'textarea',
  'select',
  '[role="button"]',
  '[role="tab"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="combobox"]',
  '[role="option"]',
  '[role="menuitem"]',
  '[role="slider"]',
  'label'
].join(', ');

type AnnouncementListener = (payload: { message: string; priority: 'polite' | 'assertive'; timestamp: number }) => void;

class ScreenReaderService {
  private politeContainer: HTMLElement | null = null;
  private assertiveContainer: HTMLElement | null = null;
  private announcementsEnabled = true;
  private speechEnabled = false;
  private listeners = new Set<AnnouncementListener>();
  private lastAnnouncement = '';
  private lastElement: HTMLElement | null = null;
  private lastElementMessage = '';
  private lastElementTimestamp = 0;

  public init() {
    if (typeof document === 'undefined') return;
    this.politeContainer = document.getElementById('sr-announcements-polite');
    this.assertiveContainer = document.getElementById('sr-announcements-assertive');
  }

  public setEnabled(enabled: boolean) {
    this.announcementsEnabled = enabled;
    if (!enabled) {
      this.stopSpeaking();
    }
  }

  public isEnabled(): boolean {
    return this.announcementsEnabled;
  }

  public setSpeechEnabled(enabled: boolean) {
    this.speechEnabled = enabled;
    if (!enabled) {
      this.stopSpeaking();
    }
  }

  public isSpeechEnabled(): boolean {
    return this.speechEnabled;
  }

  public getLastAnnouncement(): string {
    return this.lastAnnouncement;
  }

  public subscribe(listener: AnnouncementListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public stopSpeaking() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignoruj błędy braku wsparcia syntezy mowy w środowisku testowym
      }
    }
  }

  public speak(message: string, interrupt = true) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      return;
    }
    const clean = message.trim();
    if (!clean) return;

    try {
      if (interrupt) {
        window.speechSynthesis.cancel();
      }
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.lang = 'pl-PL';
      utterance.rate = 1.05;
      utterance.pitch = 1.0;

      const voices = window.speechSynthesis.getVoices?.() || [];
      const polishVoice = voices.find((v) => v.lang?.toLowerCase().startsWith('pl'));
      if (polishVoice) {
        utterance.voice = polishVoice;
      }

      window.speechSynthesis.speak(utterance);
    } catch {
      // Bezpieczny fallback gdy przeglądarka blokuje autoplay audio przed interakcją
    }
  }

  public announce(
    message: string,
    priority: 'polite' | 'assertive' = 'polite',
    options?: { speak?: boolean; liveRegion?: boolean }
  ) {
    if (!this.announcementsEnabled && !options?.speak) return;

    this.lastAnnouncement = message;

    if (options?.liveRegion !== false && typeof document !== 'undefined') {
      if (!this.politeContainer || !this.assertiveContainer) {
        this.init();
      }

      const container = priority === 'assertive' ? this.assertiveContainer : this.politeContainer;
      if (container) {
        // Wyczyszczenie i ponowne wstawienie tekstu gwarantuje odczytanie przez NVDA/JAWS/VoiceOver nawet identycznych komunikatów z rzędu
        container.textContent = '';
        setTimeout(() => {
          container.textContent = message;
        }, 60);
      }
    }

    const payload = { message, priority, timestamp: Date.now() };
    this.listeners.forEach((listener) => {
      try {
        listener(payload);
      } catch {
        // Ignoruj błędy listenerów
      }
    });

    if (options?.speak === true || (this.announcementsEnabled && this.speechEnabled && options?.speak !== false)) {
      this.speak(message, priority === 'assertive');
    }
  }

  public resolveInteractiveElement(target: EventTarget | null): HTMLElement | null {
    if (!target || typeof HTMLElement === 'undefined') return null;

    let startEl: HTMLElement | null = null;
    if (target instanceof HTMLElement) {
      startEl = target;
    } else if (typeof (target as Node).parentElement !== 'undefined') {
      startEl = (target as Node).parentElement;
    }
    if (!startEl) return null;

    if (startEl.closest('#sr-announcements-polite, #sr-announcements-assertive')) {
      return null;
    }

    const matched = startEl.closest(INTERACTIVE_CONTROL_SELECTOR) as HTMLElement | null;
    if (!matched) return null;

    let interactive: HTMLElement | null = matched;
    if (matched.tagName === 'LABEL') {
      const labelEl = matched as HTMLLabelElement;
      const innerControl =
        (labelEl.control as HTMLElement | null) ||
        matched.querySelector<HTMLElement>(
          'input:not([type="hidden"]), select, textarea, button, [role="switch"], [role="checkbox"], [role="radio"], [role="slider"]'
        );
      if (innerControl) {
        interactive = innerControl;
      } else {
        interactive = (matched.parentElement?.closest(INTERACTIVE_CONTROL_SELECTOR) as HTMLElement | null) ?? null;
        if (interactive?.tagName === 'LABEL') {
          interactive = null;
        }
      }
    }

    if (!interactive) return null;
    if (
      interactive.closest('#sr-announcements-polite, #sr-announcements-assertive') ||
      interactive.closest('[aria-hidden="true"]')
    ) {
      return null;
    }

    return interactive;
  }

  public captureElementState(el: HTMLElement | null): string {
    if (!el) return '';
    const attrs = [
      el.getAttribute('aria-checked') ?? '',
      el.getAttribute('aria-expanded') ?? '',
      el.getAttribute('aria-pressed') ?? '',
      el.getAttribute('aria-selected') ?? '',
      el.getAttribute('aria-current') ?? '',
      el.getAttribute('aria-valuetext') ?? '',
      el.getAttribute('aria-valuenow') ?? '',
      el.getAttribute('aria-disabled') ?? ''
    ];

    const tag = (el.tagName || '').toLowerCase();
    const inputType = (el.getAttribute('type') || (el as HTMLInputElement).type || '').toLowerCase();
    if (tag === 'input' && (inputType === 'checkbox' || inputType === 'radio')) {
      attrs.push(String(Boolean((el as HTMLInputElement).checked)));
    } else if ((tag === 'input' && inputType === 'range') || tag === 'select') {
      attrs.push(String((el as HTMLInputElement).value ?? ''));
    }

    return attrs.join('|');
  }

  private resolveAccessibleName(el: HTMLElement): string {
    const labelledBy = el.getAttribute('aria-labelledby')?.trim();
    if (labelledBy && typeof document !== 'undefined') {
      const parts = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent?.replace(/\s+/g, ' ').trim() || '')
        .filter(Boolean);
      if (parts.length > 0) {
        return parts.join(' ').slice(0, 140);
      }
    }

    const ariaLabel = el.getAttribute('aria-label')?.trim();
    if (ariaLabel) return ariaLabel;

    const tag = (el.tagName || '').toLowerCase();
    if (typeof document !== 'undefined' && (tag === 'input' || tag === 'textarea' || tag === 'select')) {
      let labelEl: HTMLElement | null = null;
      if (el.id) {
        const escapedId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(el.id) : el.id;
        labelEl = document.querySelector<HTMLElement>(`label[for="${escapedId}"]`);
      }
      if (!labelEl && typeof el.closest === 'function') {
        labelEl = el.closest('label');
      }
      const labelText = labelEl?.textContent?.replace(/\s+/g, ' ').trim();
      if (labelText) {
        return labelText.length > 140 ? `${labelText.slice(0, 139)}…` : labelText;
      }
    }

    const title = el.getAttribute('title')?.trim();
    if (title) return title;

    const rawText = el.textContent?.replace(/\s+/g, ' ').trim();
    if (rawText) {
      return rawText.length > 140 ? `${rawText.slice(0, 139)}…` : rawText;
    }

    const placeholder = el.getAttribute('placeholder')?.trim();
    if (placeholder) return placeholder;

    return '';
  }

  public describeFocusedElement(el: HTMLElement | null): string {
    if (!el || el.id === 'sr-announcements-polite' || el.id === 'sr-announcements-assertive') return '';

    const label = this.resolveAccessibleName(el);
    if (!label) return '';

    const explicitRole = el.getAttribute('role')?.toLowerCase().trim() || '';
    const tag = (el.tagName || '').toLowerCase();
    const inputType = (el.getAttribute('type') || (el as HTMLInputElement).type || '').toLowerCase();
    const role = explicitRole || tag;

    let roleLabel = '';
    if (role === 'tab') roleLabel = 'Zakładka';
    else if (role === 'switch') roleLabel = 'Przełącznik';
    else if (role === 'checkbox') roleLabel = 'Pole wyboru';
    else if (role === 'radio') roleLabel = 'Opcja';
    else if (role === 'combobox' || role === 'select') roleLabel = 'Lista rozwijana';
    else if (role === 'option') roleLabel = 'Element listy';
    else if (role === 'menuitem') roleLabel = 'Pozycja menu';
    else if (role === 'slider') roleLabel = 'Suwak';
    else if (role === 'button') roleLabel = 'Przycisk';
    else if (role === 'dialog') roleLabel = 'Okno dialogowe';
    else if (role === 'a' || role === 'link') roleLabel = 'Link';
    else if (role === 'textarea') roleLabel = 'Pole tekstowe';
    else if (role === 'input') {
      if (inputType === 'checkbox') roleLabel = 'Pole wyboru';
      else if (inputType === 'radio') roleLabel = 'Opcja';
      else if (inputType === 'range') roleLabel = 'Suwak';
      else roleLabel = 'Pole tekstowe';
    }

    if (roleLabel && label.toLowerCase().startsWith(roleLabel.toLowerCase())) {
      roleLabel = '';
    }

    const states: string[] = [];

    const ariaChecked = el.getAttribute('aria-checked');
    const isBoolInput = tag === 'input' && (inputType === 'checkbox' || inputType === 'radio');
    const boolProp =
      typeof (el as HTMLInputElement).checked === 'boolean' &&
      (isBoolInput || role === 'switch' || role === 'checkbox' || role === 'radio')
        ? String((el as HTMLInputElement).checked)
        : null;
    const effectiveChecked = ariaChecked ?? boolProp;

    if (effectiveChecked === 'true') {
      states.push(role === 'switch' ? 'włączone' : 'zaznaczone');
    } else if (effectiveChecked === 'false') {
      states.push(role === 'switch' ? 'wyłączone' : 'niezaznaczone');
    } else if (effectiveChecked === 'mixed') {
      states.push(role === 'switch' ? 'częściowo włączone' : 'częściowo zaznaczone');
    }

    const ariaSelected = el.getAttribute('aria-selected');
    if (ariaSelected === 'true') {
      states.push('wybrane');
    }

    const ariaPressed = el.getAttribute('aria-pressed');
    if (ariaPressed === 'true' && !states.includes('włączone')) {
      states.push('włączone');
    } else if (ariaPressed === 'false' && !states.includes('wyłączone')) {
      states.push('wyłączone');
    }

    const ariaExpanded = el.getAttribute('aria-expanded');
    if (ariaExpanded === 'true') {
      states.push('rozwinięte');
    } else if (ariaExpanded === 'false') {
      states.push('zwinięte');
    }

    if (el.getAttribute('aria-current') === 'page') {
      states.push('bieżący widok');
    }

    if (role === 'slider' || (tag === 'input' && inputType === 'range')) {
      const valueText =
        el.getAttribute('aria-valuetext')?.trim() ||
        el.getAttribute('aria-valuenow')?.trim() ||
        ((el as HTMLInputElement).value !== undefined ? String((el as HTMLInputElement).value).trim() : '');
      if (valueText) {
        states.push(valueText);
      }
    }

    if (el.getAttribute('aria-disabled') === 'true' || Boolean((el as HTMLButtonElement).disabled)) {
      states.push('nieaktywne');
    }

    return [roleLabel, label, ...states].filter(Boolean).join(', ');
  }

  public announceElement(el: HTMLElement | null, source: 'focus' | 'hover' | 'change'): string {
    const description = this.describeFocusedElement(el);
    if (!description) return '';

    const now = Date.now();
    if (source !== 'change') {
      if (el === this.lastElement && description === this.lastElementMessage && now - this.lastElementTimestamp < 600) {
        return '';
      }
      this.lastElement = el;
      this.lastElementMessage = description;
      this.lastElementTimestamp = now;

      if (this.announcementsEnabled && this.speechEnabled) {
        this.announce(description, 'polite', { speak: true, liveRegion: false });
      }
      return description;
    }

    this.lastElement = el;
    this.lastElementMessage = description;
    this.lastElementTimestamp = now;
    this.announce(description, 'polite', { liveRegion: true });
    return description;
  }

  public announceViewChange(viewName: string) {
    this.announce(`Załadowano widok: ${viewName}`, 'polite');
  }

  public announceModalOpen(modalName: string) {
    this.announce(`Otwarto okno dialogowe: ${modalName}`, 'assertive');
  }

  public announceModalClose(modalName?: string) {
    this.announce(modalName ? `Zamknięto okno: ${modalName}` : 'Zamknięto okno dialogowe', 'polite');
  }
}

export const screenReader = new ScreenReaderService();
