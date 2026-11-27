import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

describe('Kerykio Learn — History Pagination, Procedure Capsules, Profile Layout & Statistics Performance', () => {
  it('1. History pagination: Sidebar & FullHistoryView show 20 initially and load +10; Tutor, Help, Support show 10 initially and load +10', () => {
    const sidebarSrc = readSrc('src/components/layout/Sidebar.tsx');
    const fullHistSrc = readSrc('src/components/history/FullHistoryView.tsx');
    const tutorHistSrc = readSrc('src/components/tutor/TutorHistoryView.tsx');
    const tutorViewSrc = readSrc('src/components/tutor/TutorView.tsx');
    const helpSrc = readSrc('src/components/help/HelpView.tsx');
    const supportSrc = readSrc('src/components/support/SupportView.tsx');

    // Sidebar: 20 initial + 10 step, resets on userScopeKey, hidden when no more
    assert.ok(sidebarSrc.includes('const SIDEBAR_INITIAL_VISIBLE_CONVERSATIONS = 20;'));
    assert.ok(sidebarSrc.includes('const SIDEBAR_LOAD_MORE_STEP = 10;'));
    assert.ok(sidebarSrc.includes('paginatedConversations.map'));
    assert.ok(sidebarSrc.includes('remainingSidebarConversations > 0'));
    assert.ok(sidebarSrc.includes('setVisibleConvCount(SIDEBAR_INITIAL_VISIBLE_CONVERSATIONS);'));
    assert.ok(sidebarSrc.includes('Pokaż więcej'));

    // FullHistoryView: 20 initial + 10 step, resets on user/filter/search, hidden when no more
    assert.ok(fullHistSrc.includes('const FULL_HISTORY_INITIAL_COUNT = 20;'));
    assert.ok(fullHistSrc.includes('const FULL_HISTORY_LOAD_MORE_STEP = 10;'));
    assert.ok(fullHistSrc.includes('visibleItems.map'));
    assert.ok(fullHistSrc.includes('remainingCount > 0'));
    assert.ok(fullHistSrc.includes('[currentOwnerId, isLockedByMode, filterType, searchQuery]'));

    // TutorHistoryView: 10 initial + 10 step, receives profile, resets on ownerScope, hidden when no more
    assert.ok(tutorViewSrc.includes('profile={profile}'));
    assert.ok(tutorHistSrc.includes('const TUTOR_HISTORY_INITIAL_COUNT = 10;'));
    assert.ok(tutorHistSrc.includes('const TUTOR_HISTORY_LOAD_MORE_STEP = 10;'));
    assert.ok(tutorHistSrc.includes('visibleTutorSessions.map'));
    assert.ok(tutorHistSrc.includes('remainingTutorSessions > 0'));
    assert.ok(tutorHistSrc.includes('[ownerScope]'));

    // HelpView: 10 initial + 10 step, resets on effectiveUserScope, preserves helpHistory.map test marker
    assert.ok(helpSrc.includes('const HELP_HISTORY_INITIAL_COUNT = 10;'));
    assert.ok(helpSrc.includes('const HELP_HISTORY_LOAD_MORE_STEP = 10;'));
    assert.ok(helpSrc.includes('visible_helpHistory.map((item)'));
    assert.ok(helpSrc.includes('remainingHelpHistory > 0'));
    assert.ok(helpSrc.includes('setVisibleHelpHistoryCount(HELP_HISTORY_INITIAL_COUNT);'));

    // SupportView: 10 initial + 10 step, resets on effectiveUserScope, hidden when no more
    assert.ok(supportSrc.includes('const SUPPORT_HISTORY_INITIAL_COUNT = 10;'));
    assert.ok(supportSrc.includes('const SUPPORT_HISTORY_LOAD_MORE_STEP = 10;'));
    assert.ok(supportSrc.includes('visibleSupportHistory.map'));
    assert.ok(supportSrc.includes('remainingSupportHistory > 0'));
    assert.ok(supportSrc.includes('setVisibleSupportHistoryCount(SUPPORT_HISTORY_INITIAL_COUNT);'));
  });

  it('2. Procedure history tiles in Help and Tech Support use cohesive Liquid Glass capsule styling without losing actions', () => {
    const helpSrc = readSrc('src/components/help/HelpView.tsx');
    const supportSrc = readSrc('src/components/support/SupportView.tsx');

    const helpLoopIdx = helpSrc.indexOf('visible_helpHistory.map((item)');
    assert.ok(helpLoopIdx > 0);
    const helpSlice = helpSrc.slice(helpLoopIdx, helpLoopIdx + 7000);
    assert.ok(helpSlice.includes('rounded-[28px] sm:rounded-full smoked-liquid-glass liquid-glass-grounded'));
    assert.ok(helpSlice.includes('handleLoadHistoryGuide'));
    assert.ok(helpSlice.includes('handleSaveHistoryItemToNotebook'));

    const supportLoopIdx = supportSrc.indexOf('visibleSupportHistory.map((item)');
    assert.ok(supportLoopIdx > 0);
    const supportArticleEnd = supportSrc.indexOf('</article>', supportLoopIdx);
    assert.ok(supportArticleEnd > supportLoopIdx);
    const supportSlice = supportSrc.slice(supportLoopIdx, supportArticleEnd + 16);
    assert.ok(supportSlice.includes('rounded-[28px] lg:rounded-full smoked-liquid-glass liquid-glass-grounded'));
    assert.ok(supportSlice.includes('Czytaj raport'));
    assert.ok(supportSlice.includes('handleToggleResolvedStatus'));
  });

  it('3. ProfileView removes the redundant outer card while preserving sticky nav and inner section cards', () => {
    const profileSrc = readSrc('src/components/profile/ProfileView.tsx');
    assert.equal(
      profileSrc.includes('rounded-3xl liquid-glass border border-subtle overflow-y-auto'),
      false,
      'ProfileView <main> must NOT wrap content in an outer liquid-glass rounded-3xl card'
    );
    assert.ok(profileSrc.includes('<main ref={mainScrollRef} className="flex-1 w-full h-full min-h-0 overflow-y-auto'));
    assert.ok(profileSrc.includes('sticky top-0 z-30') && profileSrc.includes('pointer-events-none'));
    assert.ok(profileSrc.includes('<section data-tutorial-target="profile-identity-card"'));
    assert.ok(profileSrc.includes('max-w-4xl'));
  });

  it('4. StatisticsService lazy loading, listener short-circuiting, range cache & user isolation hold at runtime', async () => {
    const storageMap: Record<string, string> = {};
    const origWindow = (globalThis as any).window;
    const origLocalStorage = (globalThis as any).localStorage;
    const mockStorage = {
      getItem: (k: string) => (k in storageMap ? storageMap[k] : null),
      setItem: (k: string, v: string) => {
        storageMap[k] = String(v);
      },
      removeItem: (k: string) => {
        delete storageMap[k];
      },
      clear: () => {
        Object.keys(storageMap).forEach((k) => delete storageMap[k]);
      }
    };
    (globalThis as any).window = {
      localStorage: mockStorage,
      navigator: { onLine: true },
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    (globalThis as any).localStorage = mockStorage;

    try {
      const { statisticsService } = await import('../src/services/statisticsService.ts');
      statisticsService.reset();

      // With 0 listeners, notifyListeners() must not throw or require eager compute
      let calls = 0;
      statisticsService.notifyListeners();
      const unsub = statisticsService.subscribe(() => {
        calls += 1;
      });
      statisticsService.recordEvent({
        type: 'quiz',
        durationSeconds: 120,
        subject: 'Matematyka',
        topic: 'Logarytmy',
        score: 85
      });
      assert.equal(calls, 1, 'Subscribed listener must be notified on recordEvent');

      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');
      const key = `${yyyy}-${mm}-${dd}`;
      const r1 = statisticsService.getStatisticsForRange({ startDate: key, endDate: key });
      const r2 = statisticsService.getStatisticsForRange({ startDate: key, endDate: key });
      assert.equal(r1, r2, 'Same range query must hit cached UserStatistics reference');

      // New event invalidates cache
      statisticsService.recordEvent({
        type: 'quiz',
        durationSeconds: 60,
        subject: 'Fizyka',
        topic: 'Kinematyka',
        score: 90
      });
      const r3 = statisticsService.getStatisticsForRange({ startDate: key, endDate: key });
      assert.notEqual(r1, r3, 'Range cache must invalidate when a new event is recorded');
      assert.equal(r3.totalStudySeconds, 180);

      // User reload isolates user A from user B
      statisticsService.reloadForUser('user-test-b');
      assert.equal(statisticsService.getEvents().length, 0, 'User B must not see User A/guest events');
      unsub();
    } finally {
      if (origWindow === undefined) delete (globalThis as any).window;
      else (globalThis as any).window = origWindow;
      if (origLocalStorage === undefined) delete (globalThis as any).localStorage;
      else (globalThis as any).localStorage = origLocalStorage;
    }
  });

  it('5. StatisticsDashboard uses lazy subsection computation, session cache, isolated timer banner, and fast non-blocking tab switch', () => {
    const statsSrc = readSrc('src/components/statistics/StatisticsDashboard.tsx');
    const profileSrc = readSrc('src/components/profile/ProfileView.tsx');
    const learningSrc = readSrc('src/components/learning/LearningView.tsx');

    // Lazy component splitting in ProfileView, LearningView & StatisticsDashboard
    assert.ok(profileSrc.includes("retryableLazy(() =>\n  import('../statistics/StatisticsDashboard')") || profileSrc.includes("import('../statistics/StatisticsDashboard')"));
    assert.ok(learningSrc.includes("import('../statistics/StatisticsDashboard')"));
    assert.ok(!learningSrc.includes('liveStatsInterval'), 'LearningView must not run a 10s polling interval');
    assert.ok(statsSrc.includes("import('./HourlyActivityLineChart')"));
    assert.ok(statsSrc.includes("import('./CustomDateRangeModal')"));

    // Isolated timer banner & nav
    assert.ok(statsSrc.includes('const LiveStudySessionBanner:'));
    assert.ok(statsSrc.includes('const StatsSubTabNav:'));
    assert.ok(statsSrc.includes('clearStatsSessionCache'));
    assert.ok(statsSrc.includes('loadedSlicesRef'));
    assert.ok(statsSrc.includes("if (activeSubTab !== 'study_time'"));
    assert.ok(statsSrc.includes("if (activeSubTab !== 'flashcards'"));
    assert.ok(statsSrc.includes("if (activeSubTab !== 'reviews'"));

    // Fast non-blocking tab switch (no AnimatePresence mode="wait" around tabs)
    assert.equal(statsSrc.includes('<AnimatePresence mode="wait">'), false);
  });

  it('6. Study Time "Pokaż wszystko", LARGE_HISTORY_WARNING_THRESHOLD, Cancel/Confirm dialog & content-visibility CSS', () => {
    const statsSrc = readSrc('src/components/statistics/StatisticsDashboard.tsx');
    const cssSrc = readSrc('src/index.css');

    assert.ok(statsSrc.includes('const LARGE_HISTORY_WARNING_THRESHOLD = 100;'));
    assert.ok(statsSrc.includes('Pokaż wszystko'));
    assert.ok(statsSrc.includes('handleRequestShowAllStudyTime'));
    assert.ok(statsSrc.includes('handleConfirmShowAllStudyTime'));
    assert.ok(
      statsSrc.includes('Wyświetlenie całej historii może spowolnić przewijanie i działanie aplikacji, szczególnie na słabszych urządzeniach. Czy na pewno chcesz wyświetlić wszystkie rekordy?')
    );
    assert.ok(statsSrc.includes('Anuluj'));
    assert.ok(statsSrc.includes('Wyświetl wszystko'));
    assert.ok(statsSrc.includes('timeline-row-virtualized'));
    assert.ok(cssSrc.includes('.timeline-row-virtualized') && cssSrc.includes('content-visibility: auto'));
  });
});
