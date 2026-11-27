import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  NavigationHistoryCoordinator,
  type NavigationHistoryAdapter,
  type NavigationRouteSnapshot
} from '../src/services/navigationHistory.ts';
import { buildHistorySubRoute, parseHistorySubRoute } from '../src/utils/moduleRoutes.ts';

function createMemoryHistoryEnv(initialHash = '#learning') {
  const entries: Array<{ state: NavigationRouteSnapshot | null; url: string }> = [
    { state: null, url: initialHash }
  ];
  let index = 0;

  const adapter: NavigationHistoryAdapter = {
    getState: () => entries[index]?.state ?? null,
    getHash: () => entries[index]?.url ?? '',
    getSearch: () => '',
    getPathname: () => '/',
    pushState: (state, url) => {
      entries.splice(index + 1);
      entries.push({ state: structuredClone(state), url });
      index = entries.length - 1;
    },
    replaceState: (state, url) => {
      entries[index] = { state: structuredClone(state), url };
    },
    back: () => {
      if (index > 0) {
        index -= 1;
        coordinator.handlePopState(entries[index].state);
      }
    },
    forward: () => {
      if (index < entries.length - 1) {
        index += 1;
        coordinator.handlePopState(entries[index].state);
      }
    }
  };

  const coordinator = new NavigationHistoryCoordinator(adapter);
  return { coordinator, adapter, entries, getIndex: () => index, getLength: () => entries.length };
}

test('Stage 5 (1/4): Zapis i odtwarzanie pozycji scrolla powiązane z entryId podczas Back i Forward', () => {
  const env = createMemoryHistoryEnv('#help');
  const { coordinator } = env;
  const e1 = coordinator.initFromLocation({ fallbackTab: 'help' }).entryId;

  coordinator.saveCurrentScrollPosition(482.7);
  assert.equal(coordinator.getScrollPosition(e1), 483);

  // replaceView zachowuje entryId oraz jego pozycję przewijania
  const afterReplace = coordinator.replaceView({
    subRoute: 'group/edukacja',
    nestedState: { categorySearch: 'fiz' }
  });
  assert.equal(afterReplace.entryId, e1);
  assert.equal(coordinator.getScrollPosition(e1), 483);

  // Przejście forward do szczegółów przewodnika
  const e2 = coordinator.syncModuleRoute('help', { subRoute: 'guide/g_99' }, 'push').entryId;
  assert.notEqual(e2, e1);
  coordinator.saveScrollPosition(e2, 910);

  // Back przywraca entryId 1 wraz ze źródłem popstate i oryginalnym scrollem 483
  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getLastNavSource(), 'popstate');
  assert.equal(coordinator.getCurrentSnapshot().entryId, e1);
  assert.equal(coordinator.getScrollPosition(coordinator.getCurrentSnapshot().entryId), 483);

  // Forward przywraca entryId 2 ze scrollem 910
  coordinator.navigateForward();
  assert.equal(coordinator.getLastNavSource(), 'popstate');
  assert.equal(coordinator.getCurrentSnapshot().entryId, e2);
  assert.equal(coordinator.getScrollPosition(coordinator.getCurrentSnapshot().entryId), 910);
});

test('Stage 5 (2/4): Limit LRU (120 wpisów) i trwałość pozycji scrolla przez sessionStorage po odświeżeniu', () => {
  const storageMap = new Map<string, string>();
  const prevWindow = (globalThis as any).window;
  (globalThis as any).window = {
    sessionStorage: {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storageMap.set(k, v);
      }
    }
  };

  try {
    const env1 = createMemoryHistoryEnv('#settings');
    const c1 = env1.coordinator;
    const snap = c1.initFromLocation({ fallbackTab: 'settings' });
    c1.saveScrollPosition(snap.entryId, 340);

    // Wypełnij ponad 120 wpisów — najstarsze powinny zostać bezpiecznie usunięte
    c1.saveScrollPosition('oldest_entry', 100);
    for (let i = 0; i < 125; i += 1) {
      c1.saveScrollPosition(`bulk_${i}`, i * 10);
    }
    assert.equal(c1.getScrollPosition('oldest_entry'), null);
    assert.equal(c1.getScrollPosition('bulk_124'), 1240);

    // Symulacja nowej instancji koordynatora po odświeżeniu strony (hydracja z sessionStorage)
    c1.saveScrollPosition(snap.entryId, 777);
    const c2 = new NavigationHistoryCoordinator(env1.adapter);
    assert.equal(c2.getScrollPosition(snap.entryId), 777);
  } finally {
    (globalThis as any).window = prevWindow;
  }
});

test('Stage 5 (3/4): Pełna Historia zachowuje searchQuery oraz filtr i rozwiniecie po powrocie Wstecz', () => {
  const env = createMemoryHistoryEnv('#history');
  const { coordinator } = env;
  coordinator.initFromLocation({ fallbackTab: 'history' });

  const baseLen = env.getLength();
  // Ustawienie filtra + wpisanie wyszukiwania
  coordinator.syncModuleRoute(
    'history',
    {
      subRoute: buildHistorySubRoute('tutor', null),
      nestedState: { filterType: 'tutor', searchQuery: 'kwanty' }
    },
    'replace'
  );
  assert.equal(env.getLength(), baseLen);
  coordinator.saveCurrentScrollPosition(540);

  // Przejście do czatu z poziomu elementu historii -> push
  coordinator.pushView({ tab: 'chat', conversationId: 'conv_quantum' });
  assert.equal(coordinator.getCurrentSnapshot().tab, 'chat');

  // Powrót Wstecz do Pełnej Historii -> odtwarza filterType, searchQuery oraz scrollTop 540
  coordinator.navigateBackOrFallback(() => {});
  const backSnap = coordinator.getCurrentSnapshot();
  const parsed = parseHistorySubRoute(backSnap.subRoute);
  assert.equal(backSnap.tab, 'history');
  assert.equal(parsed.filterType, 'tutor');
  assert.equal(backSnap.nestedState?.searchQuery, 'kwanty');
  assert.equal(coordinator.getScrollPosition(backSnap.entryId), 540);
});

test('Stage 5 (4/4): Kontrakty integracji useScrollHistoryRestoration we wszystkich przewijanych modułach', () => {
  const viewFiles = [
    'src/components/learning/LearningView.tsx',
    'src/components/help/HelpView.tsx',
    'src/components/support/SupportView.tsx',
    'src/components/settings/SettingsView.tsx',
    'src/components/profile/ProfileView.tsx',
    'src/components/history/FullHistoryView.tsx',
    'src/components/chat/ChatView.tsx',
    'src/components/tutor/TutorHistoryView.tsx'
  ];

  for (const relPath of viewFiles) {
    const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.ok(src.includes('useScrollHistoryRestoration('), `Brak useScrollHistoryRestoration w ${relPath}`);
  }

  const learningSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/learning/LearningView.tsx'),
    'utf8'
  );
  // Przełączanie podsekcji nie może przedwcześnie zerować scrollTop przed pushView
  const subSecIdx = learningSrc.indexOf('const handleSubSectionChangeWithHistory');
  const subSecSlice = learningSrc.slice(subSecIdx, subSecIdx + 420);
  assert.ok(!subSecSlice.includes('scrollTo({ top: 0'));

  const hookSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/hooks/useScrollHistoryRestoration.ts'),
    'utf8'
  );
  assert.ok(hookSrc.includes('useLayoutEffect'));
  assert.ok(hookSrc.includes('snap.overlay !== null'));
  assert.ok(hookSrc.includes('requestAnimationFrame'));
});
