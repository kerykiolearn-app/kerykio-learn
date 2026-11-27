import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  NavigationHistoryCoordinator,
  type NavigationHistoryAdapter,
  type NavigationRouteSnapshot,
  buildNavigationHash,
  parseNavigationHash,
  snapshotsEquivalent,
  isSpecialShareUrl,
  NAV_MARKER
} from '../src/services/navigationHistory.ts';

function createMemoryHistoryEnv(initialHash = '') {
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

  return {
    coordinator,
    entries,
    getIndex: () => index,
    getLength: () => entries.length
  };
}

test('Stage 1 (1/4): parseNavigationHash i buildNavigationHash obsługują trasy główne, zagnieżdżone i nieprawidłowe', () => {
  assert.deepEqual(parseNavigationHash('#learning/fiszki/cat/mat'), {
    tab: 'learning',
    subRoute: 'fiszki/cat/mat',
    valid: true
  });
  assert.deepEqual(parseNavigationHash('#settings/security'), {
    tab: 'settings',
    subRoute: 'security',
    valid: true
  });
  assert.deepEqual(parseNavigationHash('#nonexistent/foo'), {
    tab: 'chat',
    subRoute: null,
    valid: false
  });
  assert.equal(buildNavigationHash({ tab: 'help', subRoute: 'guide/g-1' }), '#help/guide/g-1');
  assert.equal(buildNavigationHash({ tab: 'chat', subRoute: null }), '#chat');
  assert.equal(isSpecialShareUrl('?shared-chat=abc', ''), true);
  assert.equal(isSpecialShareUrl('', '#help/history'), false);
});

test('Stage 1 (2/4): Sekwencyjna historia Current -> Previous -> Before without duplicates & Forward restore', () => {
  const env = createMemoryHistoryEnv('#chat');
  const { coordinator } = env;

  const initSnap = coordinator.initFromLocation({ fallbackTab: 'chat' });
  assert.equal(initSnap.tab, 'chat');
  assert.equal(initSnap.hasAppParent, false);
  assert.equal(initSnap.appMarker, NAV_MARKER);

  // Przejście Chat -> Tutor -> Nauka -> Fiszki (subRoute) -> Pomoc
  coordinator.pushView({ tab: 'tutor' });
  coordinator.pushView({ tab: 'learning' });
  coordinator.pushView({ tab: 'learning', subRoute: 'fiszki', nestedState: { flashcardTab: 'hierarchy' } });
  coordinator.pushView({ tab: 'help', subRoute: 'history' });

  // Zduplikowane kliknięcie tej samej ścieżki nie dokłada duplikatu w historii
  const lenBeforeDup = env.getLength();
  coordinator.pushView({ tab: 'help', subRoute: 'history' });
  assert.equal(env.getLength(), lenBeforeDup);
  assert.equal(lenBeforeDup, 5);

  // Cofanie krok po kroku w odwrotnej kolejności (Current -> Previous -> Before)
  env.coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'learning');
  assert.equal(coordinator.getCurrentSnapshot().subRoute, 'fiszki');

  env.coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'learning');
  assert.equal(coordinator.getCurrentSnapshot().subRoute, null);

  env.coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'tutor');

  // Przywrócenie Forward
  coordinator.navigateForward();
  assert.equal(coordinator.getCurrentSnapshot().tab, 'learning');
  coordinator.navigateForward();
  assert.equal(coordinator.getCurrentSnapshot().subRoute, 'fiszki');
});

test('Stage 1 (3/4): Nakładki (overlay) zamykają się przez pop bez pozostawiania duplikatu wpisu na stosie', () => {
  const env = createMemoryHistoryEnv('#learning');
  const { coordinator } = env;

  coordinator.initFromLocation({ fallbackTab: 'learning' });
  coordinator.pushView({ tab: 'settings', subRoute: 'security' });
  assert.equal(env.getLength(), 2);

  // Otwarcie nakładki -> dodaje wpis (#settings/security z overlay='onboarding')
  coordinator.openOverlay('onboarding');
  assert.equal(env.getLength(), 3);
  assert.equal(coordinator.getCurrentSnapshot().overlay, 'onboarding');

  // Zamknięcie przyciskiem X w UI cofa krok historii zamiast dopisywać duplikat
  const poppedViaBack = coordinator.closeOverlay('onboarding');
  assert.equal(poppedViaBack, true);
  assert.equal(env.getIndex(), 1);
  assert.equal(coordinator.getCurrentSnapshot().tab, 'settings');
  assert.equal(coordinator.getCurrentSnapshot().subRoute, 'security');
  assert.equal(coordinator.getCurrentSnapshot().overlay, null);

  // Kolejne cofnięcie wraca od razu do #learning (bez zduplikowanego wpisu)
  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'learning');
});

test('Stage 1 (4/4): Kontrakt App.tsx integruje wspólny navigationHistory bez bezpośrednich nadpisań location.hash = "#chat"', () => {
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes("from './services/navigationHistory'"));
  assert.ok(appSrc.includes('navigationHistory.initFromLocation'));
  assert.ok(appSrc.includes('navigationHistory.pushView'));
  assert.ok(appSrc.includes('navigationHistory.handlePopState'));
  assert.ok(appSrc.includes('navigationHistory.closeOverlay'));
  assert.ok(appSrc.includes('navigationHistory.navigateBackOrFallback'));
  assert.ok(!appSrc.includes("window.location.hash = '#chat'"));

  assert.equal(
    snapshotsEquivalent(
      { tab: 'learning', subRoute: 'fiszki', conversationId: null, overlay: null, nestedState: { a: 1, b: 2 } },
      { tab: 'learning', subRoute: 'fiszki', conversationId: null, overlay: null, nestedState: { b: 2, a: 1 } }
    ),
    true
  );
});
