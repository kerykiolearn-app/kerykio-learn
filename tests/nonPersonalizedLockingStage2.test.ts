import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Stage 2: Profile & History Locking + Blurred Sidebar Fix', async (t) => {
  const root = process.cwd();
  const sidebarSrc = fs.readFileSync(path.join(root, 'src', 'components', 'layout', 'Sidebar.tsx'), 'utf8');
  const fullHistorySrc = fs.readFileSync(path.join(root, 'src', 'components', 'history', 'FullHistoryView.tsx'), 'utf8');
  const profileViewSrc = fs.readFileSync(path.join(root, 'src', 'components', 'profile', 'ProfileView.tsx'), 'utf8');
  const lockCardSrc = fs.readFileSync(path.join(root, 'src', 'components', 'common', 'PersonalizationLockCard.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');

  await t.test('1. Shared PersonalizationLockCard provides clear Liquid Glass lock UI and CTA', () => {
    assert.ok(lockCardSrc.includes('export const PersonalizationLockCard'), 'PersonalizationLockCard must be exported');
    assert.ok(lockCardSrc.includes('smoked-liquid-glass'), 'Must preserve Liquid Glass styling');
    assert.ok(lockCardSrc.includes('onOpenPersonalization'), 'Must wire CTA to open Personalization');
    assert.ok(lockCardSrc.includes('Spersonalizuj profil'), 'Must show clear personalization CTA label');
  });

  await t.test('2. Sidebar fixes blurred profile capsule across desktop, collapsed & mobile and locks Sidebar history', () => {
    assert.ok(
      sidebarSrc.includes("import { isProfilePersonalized } from '../../services/modeIsolation'"),
      'Sidebar must check mode via isProfilePersonalized'
    );
    assert.ok(
      sidebarSrc.includes('const isUnpersonalized = Boolean(profile && !isProfilePersonalized(profile))'),
      'Sidebar must compute isUnpersonalized safely'
    );
    assert.ok(
      sidebarSrc.includes('const visibleConversations = isUnpersonalized ? [] : conversations'),
      'Sidebar must never display temporary conversations when unpersonalized'
    );
    // Sprawdzenie mocnego rozmycia i wygaszenia treści pod nakładką (brak przebijania ostrego tekstu)
    assert.ok(
      sidebarSrc.includes('SidebarProfileLockOverlay'),
      'Sidebar must extract shared SidebarProfileLockOverlay helper'
    );
    assert.ok(
      sidebarSrc.includes('bg-slate-950/85 backdrop-blur-xl'),
      'Profile lock overlay must use strong frosted backdrop-blur-xl instead of weak 4px blur'
    );
    assert.ok(
      sidebarSrc.includes("isUnpersonalized ? 'blur-[6px] opacity-20 select-none pointer-events-none'"),
      'Underlying avatar and profile text must be blurred and dimmed underneath lock overlay'
    );
    // Sprawdzenie jasnego komunikatu blokady historii zamiast wprowadzającego w błąd opisu
    assert.ok(
      sidebarSrc.includes('SidebarEmptyHistoryCard') && sidebarSrc.includes('Historia zablokowana'),
      'Sidebar empty history card must clearly indicate History is locked in Non-Personalized Mode'
    );
    assert.ok(
      sidebarSrc.includes('canClearAll={!isUnpersonalized && Boolean(onClearAllConversations)}'),
      'Delete-all history button must be disabled in Sidebar when unpersonalized'
    );
  });

  await t.test('3. FullHistoryView locks UI, blocks background/server history fetches, and exposes Personalization CTA', () => {
    assert.ok(
      fullHistorySrc.includes('isPersonalized?: boolean;') &&
        fullHistorySrc.includes('onOpenPersonalization?: () => void;'),
      'FullHistoryViewProps must accept isPersonalized and onOpenPersonalization'
    );
    assert.ok(
      fullHistorySrc.includes('const isLockedByMode = isPersonalized === false || isNonPersonalizedMode();'),
      'FullHistoryView must compute isLockedByMode safely'
    );
    assert.ok(
      fullHistorySrc.includes('if (isLockedByMode) {\n      setSavedServerDiagnoses([]);\n      return;\n    }'),
      'FullHistoryView must skip aiService.fetchSavedSupportRecords when locked'
    );
    assert.ok(
      fullHistorySrc.includes('<PersonalizationLockCard') &&
        fullHistorySrc.includes('title="Historia wymaga personalizacji"'),
      'FullHistoryView must render PersonalizationLockCard explaining temporary mode isolation'
    );
  });

  await t.test('4. ProfileView locks profile & statistics when unpersonalized while preserving Personalized Mode', () => {
    assert.ok(
      profileViewSrc.includes('isPersonalized?: boolean;') &&
        profileViewSrc.includes('onOpenPersonalization?: () => void;'),
      'ProfileViewProps must accept isPersonalized and onOpenPersonalization'
    );
    assert.ok(
      profileViewSrc.includes('const isLockedByMode = isPersonalized === false || !isProfilePersonalized(profile) || isNonPersonalizedMode();'),
      'ProfileView must compute isLockedByMode safely'
    );
    assert.ok(
      profileViewSrc.includes('<PersonalizationLockCard') &&
        profileViewSrc.includes('title="Profil i Statystyki wymagają personalizacji"'),
      'ProfileView must render PersonalizationLockCard when accessed in Non-Personalized Mode'
    );
    // Existing Personalized Mode tabs and content remain intact
    assert.ok(
      profileViewSrc.includes('Łączny czas nauki') && profileViewSrc.includes('<StatisticsDashboard'),
      'Personalized ProfileView must remain completely intact'
    );
  });

  await t.test('5. App.tsx wires isPersonalized={isPersonalizedSession} and onOpenPersonalization to ProfileView and FullHistoryView', () => {
    const profileIdx = appSrc.indexOf('<ProfileView');
    const historyIdx = appSrc.indexOf('<FullHistoryView');
    assert.ok(profileIdx !== -1 && historyIdx !== -1);
    const profileSnippet = appSrc.slice(profileIdx, profileIdx + 450);
    const historySnippet = appSrc.slice(historyIdx, historyIdx + 450);

    assert.ok(profileSnippet.includes('isPersonalized={isPersonalizedSession}'));
    assert.ok(profileSnippet.includes('onOpenPersonalization={handleOpenPersonalization}'));
    assert.ok(historySnippet.includes('isPersonalized={isPersonalizedSession}'));
    assert.ok(historySnippet.includes('onOpenPersonalization={handleOpenPersonalization}'));
  });
});
