import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  NavigationHistoryCoordinator,
  type NavigationHistoryAdapter,
  type NavigationRouteSnapshot
} from '../src/services/navigationHistory.ts';
import { parseLearningSubRoute } from '../src/utils/moduleRoutes.ts';

function createMemoryHistoryEnv(initialHash = '#chat', initialSearch = '') {
  const entries: Array<{ state: NavigationRouteSnapshot | null; url: string }> = [
    { state: null, url: initialHash }
  ];
  let index = 0;
  let search = initialSearch;

  const adapter: NavigationHistoryAdapter = {
    getState: () => entries[index]?.state ?? null,
    getHash: () => entries[index]?.url ?? '',
    getSearch: () => search,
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

  let coordinator = new NavigationHistoryCoordinator(adapter);
  return {
    get coordinator() {
      return coordinator;
    },
    adapter,
    entries,
    getIndex: () => index,
    getLength: () => entries.length,
    setHashDirectly: (newHash: string) => {
      entries.push({ state: null, url: newHash });
      index = entries.length - 1;
    },
    setSearch: (newSearch: string) => {
      search = newSearch;
    },
    simulatePageReload: () => {
      // Symulacja F5: zachowuje history.state i URL, ale tworzy świeżą instancję koordynatora
      coordinator = new NavigationHistoryCoordinator(adapter);
      return coordinator;
    }
  };
}

test('Stage 6 (1/4): Pusta historia / bezpośredni głęboki link bez rodzica w aplikacji i opuszczanie aplikacji', () => {
  const env = createMemoryHistoryEnv('#learning/fiszki/cat/cat_bio/topic/Genetyka');
  const { coordinator } = env;

  // Przed initFromLocation peekCurrentOrLocationSnapshot bezinwazyjnie widzi docelową trasę (zero migotania)
  const peeked = coordinator.peekCurrentOrLocationSnapshot('chat');
  assert.equal(peeked.tab, 'learning');
  assert.equal(peeked.subRoute, 'fiszki/cat/cat_bio/topic/Genetyka');
  assert.equal(peeked.hasAppParent, false);
  assert.equal(coordinator.isInitialized(), false);

  // Przedwczesny syncModuleRoute przed initFromLocation nie może nadpisać stanu
  coordinator.syncModuleRoute('learning', { subRoute: 'nauka' });
  assert.equal(coordinator.isInitialized(), false);

  // initFromLocation na głębokim linku NIE tworzy sztucznego wpisu rodzica (długość nadal 1 -> Back opuszcza aplikację)
  const initSnap = coordinator.initFromLocation({ fallbackTab: 'chat' });
  assert.equal(env.getLength(), 1);
  assert.equal(initSnap.tab, 'learning');
  assert.equal(initSnap.subRoute, 'fiszki/cat/cat_bio/topic/Genetyka');
  assert.equal(initSnap.hasAppParent, false);

  // Przycisk zamknięcia wewnątrz UI przy pustej historii używa bezpiecznego fallbacku
  let fallbackTriggered = false;
  coordinator.navigateBackOrFallback(() => {
    fallbackTriggered = true;
  });
  assert.equal(fallbackTriggered, true);

  // Po nawigacji dalej w aplikacji kolejne Wstecz wraca dokładnie do głębokiego linku
  coordinator.pushView({ tab: 'settings', subRoute: 'appearance' });
  assert.equal(coordinator.getCurrentSnapshot().hasAppParent, true);
  coordinator.navigateBackOrFallback(() => {
    assert.fail('Nie powinien uruchomić fallbacku, gdy hasAppParent === true');
  });
  assert.equal(coordinator.getCurrentSnapshot().tab, 'learning');
  assert.equal(coordinator.getCurrentSnapshot().subRoute, 'fiszki/cat/cat_bio/topic/Genetyka');
});

test('Stage 6 (2/4): Odświeżenie zagnieżdżonej trasy (F5) zachowuje stos cofania wstecz', () => {
  const env = createMemoryHistoryEnv('#chat');
  let coordinator = env.coordinator;
  coordinator.initFromLocation({ fallbackTab: 'chat' });

  coordinator.pushView({ tab: 'learning' });
  coordinator.syncModuleRoute('learning', {
    subRoute: 'fiszki/cat/cat_mat/topic/Granice',
    nestedState: { subSection: 'fiszki', categoryId: 'cat_mat', topicName: 'Granice' }
  });

  // Symulacja F5 na #learning/fiszki/cat/cat_mat/topic/Granice
  coordinator = env.simulatePageReload();
  const preRender = coordinator.peekCurrentOrLocationSnapshot('chat');
  assert.equal(preRender.tab, 'learning');
  assert.equal(preRender.subRoute, 'fiszki/cat/cat_mat/topic/Granice');
  assert.equal(preRender.hasAppParent, true);

  const restored = coordinator.initFromLocation({ fallbackTab: 'chat' });
  const parsed = parseLearningSubRoute(restored.subRoute, restored.nestedState);
  assert.equal(parsed.subSection, 'fiszki');
  assert.equal(parsed.currentNavCategoryId, 'cat_mat');
  assert.equal(parsed.currentNavTopicName, 'Granice');

  // Po odświeżeniu Browser Back nadal cofa przez Learning -> Chat
  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'learning');
  assert.equal(coordinator.getCurrentSnapshot().subRoute, null);

  coordinator.navigateBackOrFallback(() => {});
  assert.equal(coordinator.getCurrentSnapshot().tab, 'chat');
});

test('Stage 6 (3/4): Nieprawidłowe hashe, linki specjalne (shared-chat / pair) i ochrona przed pętlami', () => {
  // 1) Nieznany hash na starcie naprawiany przez replaceState bez tworzenia dodatkowego wpisu
  const invalidEnv = createMemoryHistoryEnv('#nieistniejacy_modul/cos/dalej');
  const invalidInit = invalidEnv.coordinator.initFromLocation({ fallbackTab: 'chat' });
  assert.equal(invalidEnv.getLength(), 1);
  assert.equal(invalidInit.tab, 'chat');
  assert.equal(invalidInit.subRoute, null);
  assert.equal(invalidEnv.entries[0]?.url, '#chat');

  // 2) Ręczna zmiana hasha na nieprawidłowy przez użytkownika
  invalidEnv.setHashDirectly('#zla_trasa/123');
  const hashSnap = invalidEnv.coordinator.handleHashChange();
  assert.equal(hashSnap?.tab, 'chat');
  assert.equal(hashSnap?.subRoute, null);
  // Idempotentność: ponowne handleHashChange na tym samym znormalizowanym hashu nie robi pętli
  assert.equal(invalidEnv.coordinator.handleHashChange(), null);

  // 3) Specjalny URL parowania/udostępniania nie jest nadpisywany przy initFromLocation ani hashchange
  const shareEnv = createMemoryHistoryEnv('#overview', '?shared-chat=abc_123');
  shareEnv.coordinator.initFromLocation({ fallbackTab: 'chat', preserveUrlIfSpecialShare: true });
  assert.equal(shareEnv.entries[0]?.url, '#overview');
  assert.equal(shareEnv.coordinator.handleHashChange(), null);

  // 4) Ochrona przed rekurencyjną pętlą powiadomień (notifyDepth >= 8)
  const loopEnv = createMemoryHistoryEnv('#chat');
  const { coordinator } = loopEnv;
  coordinator.initFromLocation({ fallbackTab: 'chat' });
  let listenerCalls = 0;
  let stepCounter = 0;
  const unsub = coordinator.subscribe((_snap, meta) => {
    listenerCalls += 1;
    if (meta.source === 'push' && listenerCalls < 50) {
      stepCounter += 1;
      coordinator.pushView({ tab: stepCounter % 2 === 0 ? 'learning' : 'help' });
    }
  });
  coordinator.pushView({ tab: 'learning' });
  unsub();
  // Przerwano pętlę na bezpiecznym limicie głębi powiadomień zamiast nieskończonej rekurencji
  assert.ok(listenerCalls <= 12, `Oczekiwano przerwania pętli powiadomień, otrzymano ${listenerCalls}`);
});

test('Stage 6 (4/4): Kontrakty kodu dla bezpiecznego odświeżania i naprawy brakujących celów', () => {
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const learningSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/learning/LearningView.tsx'),
    'utf8'
  );
  const supportSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/support/SupportView.tsx'),
    'utf8'
  );
  const helpSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/help/HelpView.tsx'),
    'utf8'
  );
  const settingsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/settings/SettingsView.tsx'),
    'utf8'
  );
  const profileSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/profile/ProfileView.tsx'),
    'utf8'
  );
  const historySrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/history/FullHistoryView.tsx'),
    'utf8'
  );

  for (const [name, src] of [
    ['App.tsx', appSrc],
    ['LearningView.tsx', learningSrc],
    ['SupportView.tsx', supportSrc],
    ['HelpView.tsx', helpSrc],
    ['SettingsView.tsx', settingsSrc],
    ['ProfileView.tsx', profileSrc],
    ['FullHistoryView.tsx', historySrc]
  ]) {
    assert.ok(src.includes('peekCurrentOrLocationSnapshot('), `Brak peekCurrentOrLocationSnapshot w ${name}`);
  }

  assert.ok(learningSrc.includes('prevInitialSubSectionPropRef'));
  assert.ok(supportSrc.includes("const repairedSubRoute = parsed.selectedLibraryTopicId"));
  assert.ok(supportSrc.includes("'discover/library'"));
});
