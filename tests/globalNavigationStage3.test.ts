import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  NavigationHistoryCoordinator,
  type NavigationHistoryAdapter,
  type NavigationRouteSnapshot
} from '../src/services/navigationHistory.ts';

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
  return { coordinator, entries, getIndex: () => index, getLength: () => entries.length };
}

test('Stage 3 (1/3): Usunięto konfliktujący własny edge-swipe z window i zachowano natywne gesty przeglądarki', () => {
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');

  assert.ok(!appSrc.includes('isEdgeTouch'));
  assert.ok(!appSrc.includes("window.addEventListener('touchstart', handleTouchStart"));
  assert.ok(!appSrc.includes("window.addEventListener('touchend', handleTouchEnd"));
  assert.ok(appSrc.includes("window.addEventListener('popstate', handlePopState)"));
  assert.ok(cssSrc.includes('overscroll-behavior-y: contain;'));
  assert.ok(!cssSrc.includes('overscroll-behavior: contain;'));
});

test('Stage 3 (2/3): Szuflada mobilna (mobile_sidebar) zamyka się przyciskiem Wstecz Androida bez opuszczania widoku', () => {
  const env = createMemoryHistoryEnv('#learning');
  const { coordinator } = env;
  coordinator.initFromLocation({ fallbackTab: 'learning' });
  coordinator.syncModuleRoute('learning', { subRoute: 'fiszki' });
  assert.equal(env.getLength(), 2);

  // Otwarcie szuflady mobilnej na Androidzie
  coordinator.openOverlay('mobile_sidebar');
  assert.equal(env.getLength(), 3);
  assert.equal(coordinator.getCurrentSnapshot().overlay, 'mobile_sidebar');
  assert.equal(coordinator.getCurrentSnapshot().tab, 'learning');

  // Naciśnięcie systemowego Back na Androidzie (popstate) zamyka wyłącznie szufladę
  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().overlay, null);
  assert.equal(coordinator.getCurrentSnapshot().tab, 'learning');
  assert.equal(coordinator.getCurrentSnapshot().subRoute, 'fiszki');

  // Ponowne otwarcie szuflady i wybór innego modułu zastępuje stan szuflady docelowym modułem bez wyścigu
  coordinator.openOverlay('mobile_sidebar');
  assert.equal(env.getLength(), 3);
  coordinator.replaceView({ tab: 'help', subRoute: null, overlay: null, nestedState: null });
  assert.equal(env.getLength(), 3);
  assert.equal(coordinator.getCurrentSnapshot().tab, 'help');
  assert.equal(coordinator.getCurrentSnapshot().overlay, null);

  // Back po wyborze Pomocy z szuflady wraca bezpośrednio do Fiszki (nie do pustej szuflady)
  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'learning');
  assert.equal(coordinator.getCurrentSnapshot().subRoute, 'fiszki');
});

test('Stage 3 (3/3): App.tsx podpina handleOpenMobileSidebar pod wszystkie widoki podrzędne', () => {
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const matches = appSrc.match(/onOpenSidebar=\{handleOpenMobileSidebar\}/g) || [];
  assert.ok(matches.length >= 7, `Expected handleOpenMobileSidebar in all views, found ${matches.length}`);
});
