import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { screenReader } from '../src/services/screenReaderService.ts';

interface MockElementInit {
  tagName: string;
  attrs?: Record<string, string>;
  textContent?: string;
  checked?: boolean;
  disabled?: boolean;
  value?: string;
  id?: string;
}

function createMockElement(init: MockElementInit): HTMLElement {
  const attrs = new Map<string, string>(Object.entries(init.attrs ?? {}));
  return {
    id: init.id ?? '',
    tagName: init.tagName.toUpperCase(),
    textContent: init.textContent ?? '',
    checked: init.checked,
    disabled: Boolean(init.disabled),
    value: init.value,
    getAttribute(name: string) {
      return attrs.get(name) ?? null;
    },
  } as unknown as HTMLElement;
}

test('Stage 6: describeFocusedElement formats Polish role and ARIA/DOM states accurately', () => {
  const switchOn = createMockElement({
    tagName: 'input',
    attrs: { type: 'checkbox', role: 'switch', 'aria-label': 'Włącz redukcję ruchu', 'aria-checked': 'true' },
  });
  assert.equal(screenReader.describeFocusedElement(switchOn), 'Przełącznik, Włącz redukcję ruchu, włączone');

  const switchOff = createMockElement({
    tagName: 'input',
    attrs: { type: 'checkbox', role: 'switch', 'aria-label': 'Włącz redukcję ruchu', 'aria-checked': 'false' },
  });
  assert.equal(screenReader.describeFocusedElement(switchOff), 'Przełącznik, Włącz redukcję ruchu, wyłączone');

  const switchFallbackChecked = createMockElement({
    tagName: 'input',
    attrs: { type: 'checkbox', role: 'switch', 'aria-label': 'Dynamiczna adaptacja do trudności' },
    checked: true,
  });
  assert.equal(
    screenReader.describeFocusedElement(switchFallbackChecked),
    'Przełącznik, Dynamiczna adaptacja do trudności, włączone'
  );

  const expandBtnOpen = createMockElement({
    tagName: 'button',
    attrs: { 'aria-label': 'Menu narzędzi czatu', 'aria-expanded': 'true' },
  });
  assert.equal(screenReader.describeFocusedElement(expandBtnOpen), 'Przycisk, Menu narzędzi czatu, rozwinięte');

  const expandBtnClosed = createMockElement({
    tagName: 'button',
    attrs: { 'aria-label': 'Menu narzędzi czatu', 'aria-expanded': 'false' },
  });
  assert.equal(screenReader.describeFocusedElement(expandBtnClosed), 'Przycisk, Menu narzędzi czatu, zwinięte');

  const micPressedBtn = createMockElement({
    tagName: 'button',
    attrs: { 'aria-label': 'Zatrzymaj dyktowanie i transkrybuj', 'aria-pressed': 'true' },
  });
  assert.equal(
    screenReader.describeFocusedElement(micPressedBtn),
    'Przycisk, Zatrzymaj dyktowanie i transkrybuj, włączone'
  );

  const selectedTab = createMockElement({
    tagName: 'button',
    attrs: { role: 'tab', 'aria-label': 'Dostępność', 'aria-selected': 'true' },
  });
  assert.equal(screenReader.describeFocusedElement(selectedTab), 'Zakładka, Dostępność, wybrane');

  const volumeSlider = createMockElement({
    tagName: 'input',
    attrs: { type: 'range', 'aria-label': 'Głośność efektów dźwiękowych', 'aria-valuetext': '75%' },
  });
  assert.equal(screenReader.describeFocusedElement(volumeSlider), 'Suwak, Głośność efektów dźwiękowych, 75%');

  const disabledBtn = createMockElement({
    tagName: 'button',
    attrs: { 'aria-label': 'Dodaj i przeanalizuj adres URL' },
    disabled: true,
  });
  assert.equal(screenReader.describeFocusedElement(disabledBtn), 'Przycisk, Dodaj i przeanalizuj adres URL, nieaktywne');
});

test('Stage 6: announceElement deduplicates hover->focus within 600ms and always announces state changes', () => {
  screenReader.setEnabled(true);
  screenReader.setSpeechEnabled(true);

  const received: string[] = [];
  const unsubscribe = screenReader.subscribe((payload) => {
    received.push(payload.message);
  });

  try {
    const toggleEl = createMockElement({
      tagName: 'input',
      attrs: { type: 'checkbox', role: 'switch', 'aria-label': 'Nawigacja klawiaturą', 'aria-checked': 'true' },
    });

    const first = screenReader.announceElement(toggleEl, 'hover');
    assert.equal(first, 'Przełącznik, Nawigacja klawiaturą, włączone');

    // Immediate focus on the same element in unchanged state must be deduplicated
    const duplicateFocus = screenReader.announceElement(toggleEl, 'focus');
    assert.equal(duplicateFocus, '');

    // Subsequent state change must announce immediately
    const toggledEl = createMockElement({
      tagName: 'input',
      attrs: { type: 'checkbox', role: 'switch', 'aria-label': 'Nawigacja klawiaturą', 'aria-checked': 'false' },
    });
    const changed = screenReader.announceElement(toggledEl, 'change');
    assert.equal(changed, 'Przełącznik, Nawigacja klawiaturą, wyłączone');

    assert.deepEqual(received, [
      'Przełącznik, Nawigacja klawiaturą, włączone',
      'Przełącznik, Nawigacja klawiaturą, wyłączone',
    ]);
  } finally {
    unsubscribe();
    screenReader.setSpeechEnabled(false);
  }
});

test('Stage 6: announce({ liveRegion: false }) notifies subscribers without touching live regions or speaking when speech is off', () => {
  screenReader.setEnabled(true);
  screenReader.setSpeechEnabled(false);

  let speakCount = 0;
  let containerTouches = 0;
  const origWindow = (globalThis as Record<string, unknown>).window;
  const origDoc = (globalThis as Record<string, unknown>).document;

  const mockLiveContainer = {
    set textContent(_v: string) {
      containerTouches += 1;
    },
  };

  (globalThis as Record<string, unknown>).window = {
    speechSynthesis: {
      cancel() {},
      getVoices() {
        return [];
      },
      speak() {
        speakCount += 1;
      },
    },
  };
  (globalThis as Record<string, unknown>).document = {
    getElementById(id: string) {
      if (id === 'sr-announcements-polite' || id === 'sr-announcements-assertive') {
        return mockLiveContainer;
      }
      return null;
    },
  };

  const subscriberMessages: string[] = [];
  const unsubscribe = screenReader.subscribe((p) => subscriberMessages.push(p.message));

  try {
    screenReader.init();
    screenReader.announce('Przycisk, Nowy czat', 'polite', { liveRegion: false });

    assert.equal(screenReader.getLastAnnouncement(), 'Przycisk, Nowy czat');
    assert.deepEqual(subscriberMessages, ['Przycisk, Nowy czat']);
    assert.equal(containerTouches, 0, 'liveRegion: false should not write into ARIA live region DOM nodes');
    assert.equal(speakCount, 0, 'Should not call speechSynthesis.speak when speechEnabled is false');
  } finally {
    unsubscribe();
    (globalThis as Record<string, unknown>).window = origWindow;
    (globalThis as Record<string, unknown>).document = origDoc;
  }
});

test('Stage 6: Global App listeners and Polish ARIA attributes are wired across components', () => {
  const rootDir = process.cwd();
  const appSource = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
  const settingsSource = fs.readFileSync(path.join(rootDir, 'src/components/settings/SettingsView.tsx'), 'utf8');
  const chatSource = fs.readFileSync(path.join(rootDir, 'src/components/chat/ChatView.tsx'), 'utf8');
  const glassHelpSource = fs.readFileSync(path.join(rootDir, 'src/components/common/GlassHelpOverlay.tsx'), 'utf8');
  const sidebarSource = fs.readFileSync(path.join(rootDir, 'src/components/layout/Sidebar.tsx'), 'utf8');
  const selectSource = fs.readFileSync(path.join(rootDir, 'src/components/common/LiquidGlassSelect.tsx'), 'utf8');

  assert.ok(appSource.includes("addEventListener('focusin'"), 'App.tsx must listen to focusin');
  assert.ok(appSource.includes("addEventListener('pointerover'") && appSource.includes("e.pointerType === 'touch'"), 'App.tsx must listen to pointerover and skip touch');
  assert.ok(appSource.includes('180'), 'App.tsx hover dwell debounce should be 180ms');
  assert.ok(appSource.includes("addEventListener('change'") && appSource.includes('captureElementState'), 'App.tsx must announce change and click state transitions');

  assert.ok(settingsSource.includes('aria-label="Dynamiczna adaptacja do trudności"') && settingsSource.includes('aria-checked={Boolean(currentPersonalization.autoAdaptation)}'));
  assert.ok(settingsSource.includes('aria-label="Pamięć aktywna"') && settingsSource.includes('aria-checked={Boolean(memoryEnabled)}'));
  assert.ok(settingsSource.includes('aria-label="Auto-zapis z rozmów"') && settingsSource.includes('aria-checked={Boolean(autoSaveEnabled)}'));
  assert.ok(settingsSource.includes('aria-valuemin={0}') && settingsSource.includes('aria-valuetext={`${Math.round(soundFxVolume * 100)}%`}'));
  assert.ok(settingsSource.includes('aria-haspopup="dialog"'));

  assert.ok(
    chatSource.includes('ariaLabel="Przewodnik: Jak działa Czat AI?"') &&
    glassHelpSource.includes('role="dialog"') &&
    glassHelpSource.includes('aria-label={ariaLabel}')
  );
  assert.ok(chatSource.includes('aria-label="Deep Research — wieloźródłowa analiza WWW"') && chatSource.includes('aria-checked={isWebResearchEnabled}'));
  assert.ok(chatSource.includes('aria-haspopup="menu"') && chatSource.includes('aria-label="Pole wiadomości czatu AI"'));
  assert.ok(chatSource.includes('aria-pressed={isListening}'));

  assert.ok(sidebarSource.includes('aria-expanded={isOpen}'));
  assert.ok(sidebarSource.includes('Profil użytkownika:'));

  assert.ok(selectSource.includes("screenReader.announce(`Wybrano: ${opt.label}`, 'polite')"));
  assert.ok(selectSource.includes("screenReader.announce(`Wybrano: ${opt}`, 'polite')"));
});
