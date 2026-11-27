import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const readSrc = (...segments: string[]) => fs.readFileSync(path.join(root, ...segments), 'utf8');

describe('Non-Personalized Mode — Stage 7: Visual Polish, Lock States & UX Consistency', () => {
  const lockCardSrc = readSrc('src', 'components', 'common', 'PersonalizationLockCard.tsx');
  const indexCssSrc = readSrc('src', 'index.css');
  const sidebarSrc = readSrc('src', 'components', 'layout', 'Sidebar.tsx');
  const historySrc = readSrc('src', 'components', 'history', 'FullHistoryView.tsx');
  const profileSrc = readSrc('src', 'components', 'profile', 'ProfileView.tsx');
  const learningSrc = readSrc('src', 'components', 'learning', 'LearningView.tsx');
  const tutorSrc = readSrc('src', 'components', 'tutor', 'TutorView.tsx');
  const helpSrc = readSrc('src', 'components', 'help', 'HelpView.tsx');
  const supportSrc = readSrc('src', 'components', 'support', 'SupportView.tsx');
  const settingsSrc = readSrc('src', 'components', 'settings', 'SettingsView.tsx');

  it('1. PersonalizationLockCard maintains Liquid Glass aesthetics, accessibility semantics and grounded buttons', () => {
    assert.ok(lockCardSrc.includes('smoked-liquid-glass liquid-glass-grounded'));
    assert.ok(lockCardSrc.includes('border border-indigo-400/25'));
    assert.ok(lockCardSrc.includes('liquid-glass-button-primary'));
    assert.ok(lockCardSrc.includes('role="region"') && lockCardSrc.includes('aria-label={title}'));
    assert.ok(lockCardSrc.includes("ctaLabel = 'Spersonalizuj profil'"));
    assert.ok(lockCardSrc.includes("backLabel = 'Wróć do Czatu AI'"));
  });

  it('2. Sidebar uses deduplicated Liquid Glass unpersonalized banner and theme-aware profile lock overlay', () => {
    assert.ok(
      sidebarSrc.includes('const SidebarUnpersonalizedBanner:'),
      'Sidebar must share SidebarUnpersonalizedBanner across mobile and desktop drawers'
    );
    const bannerUsages = sidebarSrc.match(/<SidebarUnpersonalizedBanner/g) ?? [];
    assert.equal(bannerUsages.length, 2, 'Sidebar must mount SidebarUnpersonalizedBanner in both drawers');
    assert.ok(sidebarSrc.includes('border border-indigo-400/30'));
    assert.ok(sidebarSrc.includes('sidebar-profile-lock-overlay'));
    assert.ok(!sidebarSrc.includes('border-indigo-500/25 text-xs flex items-center justify-between'));

    assert.ok(indexCssSrc.includes('.sidebar-profile-lock-overlay'));
    assert.ok(indexCssSrc.includes('.theme-light:not(.theme-high-contrast) .sidebar-profile-lock-overlay'));
    assert.ok(indexCssSrc.includes('.theme-high-contrast:not(.theme-light) .sidebar-profile-lock-overlay'));
    assert.ok(indexCssSrc.includes('.theme-light.theme-high-contrast .sidebar-profile-lock-overlay'));
  });

  it('3. All locked views use consistent Liquid Glass centering and remove legacy amber modal drift', () => {
    assert.ok(
      historySrc.includes('min-h-[calc(100vh-12rem)] flex items-center justify-center py-6') &&
        historySrc.includes('<PersonalizationLockCard')
    );
    assert.ok(
      profileSrc.includes('flex-1 flex items-center justify-center py-8 px-2') &&
        profileSrc.includes('<PersonalizationLockCard')
    );
    assert.ok(
      tutorSrc.includes('min-h-full flex items-center justify-center p-4 sm:p-6') &&
        tutorSrc.includes('<PersonalizationLockCard')
    );
    assert.ok(
      !tutorSrc.includes('border-amber-500/30') && !tutorSrc.includes('Wymagana personalizacja Kerykio Learn'),
      'Legacy amber Tutor lock card must be replaced with unified PersonalizationLockCard'
    );
    assert.ok(
      helpSrc.includes('min-h-[400px] flex items-center justify-center py-6') &&
        helpSrc.includes('<PersonalizationLockCard') &&
        helpSrc.includes('Dostępne dopiero po spersonalizowaniu')
    );
    assert.ok(
      supportSrc.includes('min-h-[400px] flex items-center justify-center py-6') &&
        supportSrc.includes('<PersonalizationLockCard')
    );
    assert.ok(
      settingsSrc.includes('min-h-[calc(100vh-11rem)] flex items-center justify-center py-6') &&
        settingsSrc.includes('<PersonalizationLockCard')
    );
  });

  it('4. LearningView centers locked subsections cleanly and wires onOpenPersonalization across all 7 lock cards', () => {
    const learningCards = learningSrc.match(/<PersonalizationLockCard/g) ?? [];
    assert.equal(learningCards.length, 7, 'LearningView must render PersonalizationLockCard in all 7 locked areas');

    const centeredWrappers = learningSrc.match(/flex items-center justify-center py-6/g) ?? [];
    assert.equal(
      centeredWrappers.length,
      5,
      'LearningView plany (active/completed), postepy, cele, and statystyki locks must be centered'
    );

    const ctaBindings = learningSrc.match(/onOpenPersonalization=\{onOpenPersonalization\}/g) ?? [];
    assert.equal(ctaBindings.length, 7, 'Every PersonalizationLockCard in LearningView must wire onOpenPersonalization');
  });

  it('5. Every locked screen wires an actionable personalization CTA handler', () => {
    assert.ok(sidebarSrc.includes('onOpenPersonalization'));
    assert.ok(historySrc.includes('onOpenPersonalization={onOpenPersonalization}'));
    assert.ok(profileSrc.includes('onOpenPersonalization={onOpenPersonalization}'));
    assert.ok(tutorSrc.includes('onOpenPersonalization={props.onOpenPersonalization}'));
    assert.ok(helpSrc.includes('onOpenPersonalization={onOpenPersonalization}'));
    assert.ok(supportSrc.includes('onOpenPersonalization={onOpenPersonalization}'));
    assert.ok(settingsSrc.includes('onOpenPersonalization={onOpenPersonalization}'));
  });
});
