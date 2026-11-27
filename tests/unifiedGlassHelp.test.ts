import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const readSource = (relPath: string) =>
  fs.readFileSync(path.resolve(relPath), 'utf8');

test('Unified Glass Help — all 5 views use GlassHelpOverlay & CleanQuestionMarkBtn with matched circular sizes', () => {
  const specs = [
    { file: 'src/components/chat/ChatView.tsx', expectedSize: 'size="lg"' },
    { file: 'src/components/tutor/TutorView.tsx', expectedSize: 'size="sm"' },
    { file: 'src/components/learning/LearningView.tsx', expectedSize: 'size="fixed-9"' },
    { file: 'src/components/help/HelpView.tsx', expectedSize: 'size="sm"' },
    { file: 'src/components/support/SupportView.tsx', expectedSize: 'size="sm"' }
  ];

  for (const spec of specs) {
    const src = readSource(spec.file);
    assert.ok(src.includes('<GlassHelpOverlay'), `${spec.file} must render GlassHelpOverlay`);
    assert.ok(src.includes('<CleanQuestionMarkBtn'), `${spec.file} must render CleanQuestionMarkBtn`);
    assert.ok(src.includes(spec.expectedSize), `${spec.file} must configure ${spec.expectedSize} on CleanQuestionMarkBtn`);
    assert.ok(!src.includes('Rozumiem, wracam'), `${spec.file} must not contain removed Rozumiem return button`);
    assert.ok(!src.includes('Rozumiem, wróć'), `${spec.file} must not contain removed Rozumiem return button`);
    assert.ok(!src.includes('aria-label="Zamknij pomoc"'), `${spec.file} must not contain X close button for Help overlay`);
    assert.ok(!src.includes('aria-label="Zamknij przewodnik"'), `${spec.file} must not contain X close button for Help overlay`);
  }
});

test('Unified Glass Help — GlassHelpOverlay architecture, accessibility & reduced motion guarantees', () => {
  const overlaySrc = readSource('src/components/common/GlassHelpOverlay.tsx');
  const cssSrc = readSource('src/index.css');
  const iconSrc = readSource('src/components/common/AnimatedNavIcons.tsx');

  assert.ok(overlaySrc.includes('glass-help-shell'));
  assert.ok(overlaySrc.includes('glass-help-header'));
  assert.ok(overlaySrc.includes('glass-help-tile'));
  assert.ok(overlaySrc.includes('sm:absolute sm:left-auto sm:right-0 sm:top-full'));
  assert.ok(overlaySrc.includes('desktopDropdownWidth'));
  assert.ok(overlaySrc.includes('useOverlayHistorySync'));
  assert.ok(overlaySrc.includes('ResizeObserver'));
  assert.ok(overlaySrc.includes('useReducedMotion'));
  assert.ok(overlaySrc.includes('useMotionPreferences'));
  assert.ok(overlaySrc.includes('aria-modal="true"'));
  assert.ok(overlaySrc.includes("e.key === 'Escape'"));
  assert.ok(!overlaySrc.includes('Rozumiem'));
  assert.ok(!overlaySrc.includes('<X '));

  assert.ok(cssSrc.includes('.glass-help-header'));
  assert.ok(cssSrc.includes('.glass-help-tile'));
  assert.ok(cssSrc.includes('.theme-light:not(.theme-high-contrast) .glass-help-header'));
  assert.ok(cssSrc.includes('prefers-reduced-motion: reduce'));

  assert.ok(iconSrc.includes("'fixed-9'"));
  assert.ok(iconSrc.includes("w-9 h-9"));
  assert.ok(iconSrc.includes('aria-haspopup="dialog"'));
});

test('Unified Glass Help — module Help content reflects current real functionality', () => {
  const chatSrc = readSource('src/components/chat/ChatView.tsx');
  assert.ok(chatSrc.includes('Stwórz quiz'));
  assert.ok(chatSrc.includes('Stwórz fiszki'));
  assert.ok(!chatSrc.includes('Utwórz Quiz'));
  assert.ok(!chatSrc.includes('Utwórz Fiszki'));

  const tutorSrc = readSource('src/components/tutor/TutorView.tsx');
  assert.ok(tutorSrc.includes('przełącznik 3D / 2D'));
  assert.ok(tutorSrc.includes('Language Practice'));
  assert.ok(tutorSrc.includes('3 kapsułki ustawień pod ikoną zębatki'));
  assert.ok(!tutorSrc.includes('4 kapsułki ustawień'));
  assert.ok(!tutorSrc.includes('wybór spośród 11 głosów'));

  const learningSrc = readSource('src/components/learning/LearningView.tsx');
  assert.ok(learningSrc.includes('Przewodnik po module Nauka'));
  assert.ok(learningSrc.includes('Siedem zakładek analitycznych'));
  assert.ok(learningSrc.includes('Nowy plan'));

  const helpSrc = readSource('src/components/help/HelpView.tsx');
  assert.ok(helpSrc.includes('maks. 10 MB na plik'));
  assert.ok(!helpSrc.includes('do 15 MB'));

  const supportSrc = readSource('src/components/support/SupportView.tsx');
  assert.ok(supportSrc.includes('Problemy z sieci'));
  assert.ok(supportSrc.includes('Biblioteka błędów'));
  assert.ok(supportSrc.includes('Krok pomógł'));
});
