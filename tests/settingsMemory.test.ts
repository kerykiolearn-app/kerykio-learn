import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const settingsViewPath = path.join(rootDir, 'src', 'components', 'settings', 'SettingsView.tsx');
const settingsViewSource = fs.readFileSync(settingsViewPath, 'utf8');

test('Settings Memory (Stage 4): 1. Transparent Memory guide explains storage and omits unsupported encryption claim', () => {
  assert.ok(
    !settingsViewSource.includes('Wszystkie fakty są szyfrowane'),
    'Unsupported encryption claim should be removed from Memory header'
  );
  assert.ok(
    settingsViewSource.includes('Jak działa Pamięć AI?'),
    'Rewritten Memory guide title should be present'
  );
  assert.ok(
    settingsViewSource.includes('zapisywane lokalnie w przeglądarce') &&
      settingsViewSource.includes('synchronizowane z backendem aplikacji'),
    'Memory guide should transparently explain local and backend storage'
  );
});

test('Settings Memory (Stage 4): 2. In-place edit has right-aligned Anuluj then Zapisz and expandable basic info underneath', () => {
  const memorySectionStart = settingsViewSource.indexOf("activeSection === 'memory'");
  const accountSectionStart = settingsViewSource.indexOf("activeSection === 'account'");
  assert.ok(memorySectionStart !== -1 && accountSectionStart > memorySectionStart);
  const memorySection = settingsViewSource.slice(memorySectionStart, accountSectionStart);

  // Basic information directly underneath with smooth grid-rows transition
  assert.ok(
    memorySection.includes('expandedMemoryId === m.id') &&
      memorySection.includes('grid-rows-[1fr]') &&
      memorySection.includes('grid-rows-[0fr]'),
    'Basic information should expand/collapse smoothly underneath the memory entry'
  );

  // Edit interaction preserves original content and puts Anuluj before Zapisz in justify-end
  assert.ok(
    memorySection.includes('Oryginał:'),
    'Edit mode should preserve/display the original content while editing'
  );
  const buttonsIdx = memorySection.indexOf('flex items-center justify-end space-x-2');
  assert.ok(buttonsIdx !== -1, 'Edit buttons container should be right-aligned (justify-end)');
  const buttonsBlock = memorySection.slice(buttonsIdx, buttonsIdx + 1600);
  const cancelIdx = buttonsBlock.indexOf('Anuluj');
  const saveIdx = buttonsBlock.indexOf('Zapisz');
  assert.ok(
    cancelIdx !== -1 && saveIdx !== -1 && cancelIdx < saveIdx,
    'Anuluj must appear immediately to the left of Zapisz (closer to outer right edge)'
  );
});

test('Settings Memory (Stage 4): 3. Circular animated trash button, expanding search, and unclipped floating capsule filters', () => {
  assert.ok(
    settingsViewSource.includes('const AnimatedTrashIcon'),
    'AnimatedTrashIcon with lid hover animation should be defined'
  );
  assert.ok(
    settingsViewSource.includes('group-hover/trash:-translate-y-0.5 group-hover/trash:-rotate-12'),
    'Trash lid should animate subtly on hover'
  );

  const memorySectionStart = settingsViewSource.indexOf("activeSection === 'memory'");
  const accountSectionStart = settingsViewSource.indexOf("activeSection === 'account'");
  const memorySection = settingsViewSource.slice(memorySectionStart, accountSectionStart);

  // Icon-only circular clear-memory button
  assert.ok(
    memorySection.includes('onClick={handleClearAllMemories}') &&
      memorySection.includes('aria-label="Wyczyść pamięć konwersacyjną"') &&
      memorySection.includes('<AnimatedTrashIcon'),
    'Clear memory button should be icon-only circular with AnimatedTrashIcon and confirmation handler'
  );

  // Expanding search
  assert.ok(
    memorySection.includes('isMemorySearchOpen') &&
      memorySection.includes('aria-expanded={isMemorySearchOpen || Boolean(memorySearchQuery)}'),
    'Search control should expand smoothly'
  );

  // Filters are independent floating capsules without overflow-x-auto clipping or hover:-translate-y-0.5
  assert.ok(
    memorySection.includes('role="group" aria-label="Filtry kategorii pamięci"') &&
      !memorySection.includes('overflow-x-auto'),
    'Category filters must not be clipped by overflow-x-auto'
  );
  assert.ok(
    !memorySection.includes('hover:-translate-y-0.5'),
    'Memory filter capsules must not use hover:-translate-y-0.5'
  );

  assert.ok(
    !memorySection.includes('onClick={() => handleDeleteMemory(m.id)}') &&
      memorySection.includes("title: 'Usunąć wpis z pamięci AI?'") &&
      memorySection.includes('await handleDeleteMemory(m.id);'),
    'Deleting an individual memory item must prompt for confirmation via setSettingsActionConfirm'
  );
});
