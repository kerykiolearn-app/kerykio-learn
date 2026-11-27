import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getUserTimeZone } from '../src/utils/statisticsRange.ts';
import { statisticsService } from '../src/services/statisticsService.ts';

const ROOT = process.cwd();
const dashboardSource = fs.readFileSync(
  path.join(ROOT, 'src/components/statistics/StatisticsDashboard.tsx'),
  'utf8',
);
const profileSource = fs.readFileSync(
  path.join(ROOT, 'src/components/profile/ProfileView.tsx'),
  'utf8',
);
const appSource = fs.readFileSync(
  path.join(ROOT, 'src/App.tsx'),
  'utf8',
);

const extractSection = (source: string, startMarker: string, endMarker: string): string => {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Missing start marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `Missing end marker: ${endMarker}`);
  return source.slice(start, end);
};

describe('Profile Statistics Stage 6 — Quizzes, Review History & Tutor AI History', () => {
  it('uses shared TimelineStickyHeader without boxed smoked-liquid-glass wrappers or internal scrollbars in tabs 3, 4, and 5', () => {
    assert.ok(dashboardSource.includes('const TimelineStickyHeader:'), 'TimelineStickyHeader helper should exist');
    assert.ok(dashboardSource.includes("placement === 'inline-profile'"), 'TimelineStickyHeader should support inline-profile alignment');

    const reviewsSection = extractSection(
      dashboardSource,
      "{statsSubTab === 'reviews' && (() => {",
      "{statsSubTab === 'quizzes' && (() => {",
    );
    const quizzesSection = extractSection(
      dashboardSource,
      "{statsSubTab === 'quizzes' && (() => {",
      "{(statsSubTab === 'tutor' || statsSubTab === 'tutorials') && (() => {",
    );
    const tutorSection = extractSection(
      dashboardSource,
      "{(statsSubTab === 'tutor' || statsSubTab === 'tutorials') && (() => {",
      "{(statsSubTab === 'learning' || statsSubTab === 'study_time') && (",
    );

    for (const [label, section] of [
      ['reviews', reviewsSection],
      ['quizzes', quizzesSection],
      ['tutor', tutorSection],
    ] as const) {
      assert.equal(
        section.includes('overflow-y-auto'),
        false,
        `${label} tab must not contain internal overflow-y-auto scrollbars`,
      );
      assert.equal(
        section.includes('p-5 rounded-2xl smoked-liquid-glass'),
        false,
        `${label} tab must not wrap timeline in p-5 rounded-2xl smoked-liquid-glass card`,
      );
      assert.ok(
        section.includes('<TimelineStickyHeader'),
        `${label} tab should render TimelineStickyHeader`,
      );
      assert.ok(
        section.includes('<TimelineItemRow'),
        `${label} tab should render TimelineItemRow components`,
      );
      assert.equal(
        section.includes('before:to-transparent'),
        false,
        `${label} tab must not fade timeline line with to-transparent`,
      );
      assert.equal(
        section.includes('before:top-2'),
        false,
        `${label} tab must not protrude timeline line above first dot`,
      );
    }
    assert.ok(
      dashboardSource.includes('const TimelineItemRow:'),
      'StatisticsDashboard should define shared TimelineItemRow component',
    );
  });

  it('Tab 3 (reviews) avoids fabricated 100% fallback, formats dates in userTz, and navigates to postepy', () => {
    const reviewsSection = extractSection(
      dashboardSource,
      "{statsSubTab === 'reviews' && (() => {",
      "{statsSubTab === 'quizzes' && (() => {",
    );

    assert.equal(
      reviewsSection.includes("'100%'"),
      false,
      'Reviews tab must not fabricate 100% when flashcardsReviewedCount === 0',
    );
    assert.ok(
      reviewsSection.includes("'Brak danych'"),
      'Reviews tab should show Brak danych when flashcardsReviewedCount === 0',
    );
    assert.ok(
      reviewsSection.includes('timeZone: userTz'),
      'Reviews tab should format dates using userTz',
    );
    assert.ok(
      reviewsSection.includes('Przejdź do Postępów i Błędów →'),
      'Reviews tab sticky action should label Przejdź do Postępów i Błędów →',
    );
    assert.ok(
      reviewsSection.includes("handleOpenSection('postepy')"),
      'Reviews tab sticky action should navigate to postepy section',
    );
  });

  it('Tab 4 (quizzes) formats durations via statisticsService.formatDuration, uses userTz, and navigates to quizy', () => {
    const quizzesSection = extractSection(
      dashboardSource,
      "{statsSubTab === 'quizzes' && (() => {",
      "{(statsSubTab === 'tutor' || statsSubTab === 'tutorials') && (() => {",
    );

    assert.ok(
      quizzesSection.includes('statisticsService.formatDuration'),
      'Quizzes tab should format duration via statisticsService.formatDuration',
    );
    assert.ok(
      quizzesSection.includes("'Brak danych'"),
      'Quizzes tab should render Brak danych when 0 completed quizzes',
    );
    assert.ok(
      quizzesSection.includes('timeZone: userTz'),
      'Quizzes tab should format dates in userTz',
    );
    assert.ok(
      quizzesSection.includes('Otwórz Quizy →'),
      'Quizzes tab sticky action should label Otwórz Quizy →',
    );
    assert.ok(
      quizzesSection.includes("handleOpenSection('quizy')"),
      'Quizzes tab sticky action should navigate to quizy section',
    );
  });

  it('Tab 5 (tutor) formats durations via statisticsService.formatDuration without || 1 min fallback and always renders Tutor navigation', () => {
    const tutorSection = extractSection(
      dashboardSource,
      "{(statsSubTab === 'tutor' || statsSubTab === 'tutorials') && (() => {",
      "{(statsSubTab === 'learning' || statsSubTab === 'study_time') && (",
    );

    assert.equal(
      tutorSection.includes('|| 1'),
      false,
      'Tutor tab must not use hardcoded || 1 min duration fallback',
    );
    assert.equal(
      tutorSection.includes('{onNavigateToTab &&'),
      false,
      'Tutor navigation buttons must not be hidden behind onNavigateToTab conditional',
    );
    assert.ok(
      tutorSection.includes('statisticsService.formatDuration'),
      'Tutor tab should format session and total duration with statisticsService.formatDuration',
    );
    assert.ok(
      tutorSection.includes('timeZone: userTz'),
      'Tutor tab should format dates in userTz',
    );
    assert.ok(
      tutorSection.includes('Przejdź do Tutora →'),
      'Tutor tab should render Przejdź do Tutora → button',
    );
    assert.ok(
      tutorSection.includes("onNavigateToTab?.('tutor')"),
      "Tutor tab buttons should call onNavigateToTab?.('tutor')",
    );
  });

  it('ProfileView and App wire navigation props to StatisticsDashboard for postepy, quizy, fiszki, and tutor', () => {
    assert.ok(
      profileSource.includes('onNavigateToTab={onNavigateToTab}'),
      'ProfileView must pass onNavigateToTab to StatisticsDashboard',
    );
    assert.ok(
      profileSource.includes('onNavigateToSection='),
      'ProfileView must pass onNavigateToSection to StatisticsDashboard',
    );
    assert.ok(
      profileSource.includes('onNavigateToLearning'),
      'ProfileView must receive and use onNavigateToLearning',
    );
    assert.ok(
      appSource.includes('onNavigateToLearning={handleNavigateToLearning}'),
      'App must pass onNavigateToLearning={handleNavigateToLearning} to ProfileView',
    );
    assert.ok(
      appSource.includes('onNavigateToTab={handleNavigateToTab}') ||
        appSource.includes('onNavigateToTab={(tab) => setActiveTab(tab as any)}'),
      'App must pass onNavigateToTab to ProfileView',
    );
  });

  it('statisticsService.formatDuration and getUserTimeZone handle exact sub-minute and multi-minute durations accurately', () => {
    const tz = getUserTimeZone();
    assert.equal(typeof tz, 'string');
    assert.ok(tz.length > 0);
    assert.equal(statisticsService.formatDuration({ seconds: 45 }), '45s');
    assert.equal(statisticsService.formatDuration({ seconds: 125 }), '2m 5s');
    assert.equal(statisticsService.formatDuration({ minutes: 0, seconds: 0 }), '0 min');
  });
});
