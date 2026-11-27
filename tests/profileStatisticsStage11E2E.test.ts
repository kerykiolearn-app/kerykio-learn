import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function readText(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// --- In-memory Browser Environment Mocks for E2E Integration ---
const storageMap: Record<string, string> = {};
const mockStorage = {
  getItem: (key: string) => (key in storageMap ? storageMap[key] : null),
  setItem: (key: string, val: string) => {
    storageMap[key] = String(val);
  },
  removeItem: (key: string) => {
    delete storageMap[key];
  },
  clear: () => {
    for (const k of Object.keys(storageMap)) delete storageMap[k];
  },
  key: (i: number) => Object.keys(storageMap)[i] ?? null,
  get length() {
    return Object.keys(storageMap).length;
  }
};

type Listener = (...args: any[]) => void;
const docListeners: Record<string, Set<Listener>> = {};
const winListeners: Record<string, Set<Listener>> = {};
let cookieJar = '';

const mockDocument: any = {
  visibilityState: 'visible',
  get cookie() {
    return cookieJar;
  },
  set cookie(val: string) {
    cookieJar = String(val);
  },
  addEventListener: (ev: string, fn: Listener) => {
    if (!docListeners[ev]) docListeners[ev] = new Set();
    docListeners[ev].add(fn);
  },
  removeEventListener: (ev: string, fn: Listener) => {
    docListeners[ev]?.delete(fn);
  },
  dispatchVisibility: (state: 'visible' | 'hidden') => {
    mockDocument.visibilityState = state;
    docListeners.visibilitychange?.forEach((fn) => fn());
  }
};

(globalThis as any).localStorage = mockStorage;
(globalThis as any).sessionStorage = mockStorage;
(globalThis as any).window = globalThis;
(globalThis as any).document = mockDocument;
(globalThis as any).CustomEvent = class CustomEvent {
  type: string;
  detail: any;
  constructor(type: string, opts?: any) {
    this.type = type;
    this.detail = opts?.detail;
  }
};
(globalThis as any).dispatchEvent = () => true;
(globalThis as any).addEventListener = (ev: string, fn: Listener) => {
  if (!winListeners[ev]) winListeners[ev] = new Set();
  winListeners[ev].add(fn);
};
(globalThis as any).removeEventListener = (ev: string, fn: Listener) => {
  winListeners[ev]?.delete(fn);
};

const originalFetch = globalThis.fetch;

const { AVATAR_CROP_VIEWPORT_SIZE, computeAvatarCropGeometry } = await import('../src/utils/avatarCrop.ts');
const { syncProfileTutorSettings, applyProfileToUserSettings } = await import('../src/utils/profileTutorSync.ts');
const {
  getDateRangeBounds,
  isValidCustomDateRange,
  hasDayRecordedActivity,
  buildSelectedDayDetails,
  buildFlashcardTimelineEntries,
  buildActivityLogEntries,
  buildHourlyDaySeries,
  mergeVerifiedActivityEvents,
  mergeUserCloudSyncPayload,
  formatLocalDateKey,
  shiftLocalDateKey
} = await import('../src/utils/statisticsRange.ts');
const { authService } = await import('../src/services/authService.ts');
const { profileService } = await import('../src/services/profileService.ts');
const { statisticsService } = await import('../src/services/statisticsService.ts');
const { activityService } = await import('../src/services/activityService.ts');
const { studyTimerService } = await import('../src/services/studyTimerService.ts');

describe('Stage 11 — End-to-End Validation, Integration & Regression Suite', () => {
  beforeEach(() => {
    mockStorage.clear();
    cookieJar = '';
    mockDocument.visibilityState = 'visible';
    studyTimerService.reset();
    statisticsService.reset();
    activityService.reset();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    studyTimerService.stopSession(false);
  });

  it('11.1 Avatar Crop Geometry handles square, portrait and landscape ratios without distortion or empty corners, and persists cropped image across reload', async () => {
    const cases = [
      { label: 'square', w: 800, h: 800, zoom: 1.5, offset: { x: 400, y: -300 } },
      { label: 'portrait', w: 600, h: 1200, zoom: 1.0, offset: { x: 250, y: 250 } },
      { label: 'landscape', w: 1600, h: 900, zoom: 2.2, offset: { x: -999, y: 999 } }
    ];

    for (const c of cases) {
      const geo = computeAvatarCropGeometry(c.w, c.h, AVATAR_CROP_VIEWPORT_SIZE, c.zoom, c.offset);
      const naturalAspect = c.w / c.h;
      const scaledAspect = geo.scaledWidth / geo.scaledHeight;
      assert.ok(
        Math.abs(naturalAspect - scaledAspect) < 1e-6,
        `${c.label}: aspect ratio must be preserved (${naturalAspect} vs ${scaledAspect})`
      );
      assert.ok(geo.viewportLeft <= 0.001, `${c.label}: left edge must cover viewport`);
      assert.ok(
        geo.viewportLeft + geo.scaledWidth >= AVATAR_CROP_VIEWPORT_SIZE - 0.001,
        `${c.label}: right edge must cover viewport`
      );
      assert.ok(geo.viewportTop <= 0.001, `${c.label}: top edge must cover viewport`);
      assert.ok(
        geo.viewportTop + geo.scaledHeight >= AVATAR_CROP_VIEWPORT_SIZE - 0.001,
        `${c.label}: bottom edge must cover viewport`
      );
      assert.ok(geo.sourceCropX >= 0 && geo.sourceCropY >= 0, `${c.label}: source origin >= 0`);
      assert.ok(
        geo.sourceCropX + geo.sourceCropWidth <= c.w + 0.01 &&
          geo.sourceCropY + geo.sourceCropHeight <= c.h + 0.01,
        `${c.label}: source crop must stay inside natural image bounds`
      );
    }

    const croppedPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const uploadRes = await profileService.uploadAvatarDataUrl(croppedPng, 'image/png');
    assert.equal(uploadRes.success, true);
    assert.equal(uploadRes.avatarUrl, croppedPng);
    assert.equal(profileService.getProfile().avatarUrl, croppedPng);

    const savedKey = Object.keys(storageMap).find((k) => k.includes('profile'));
    assert.ok(savedKey, 'Profile storage key should exist after avatar save');
    const reloadedProfile = JSON.parse(storageMap[savedKey]);
    assert.equal(reloadedProfile.avatarUrl, croppedPng);
  });

  it('11.2 Account Registration preserves createdAt, unique User ID, scoped telemetry and cloud merge isolation', async () => {
    const serverCreatedAt = '2026-10-01T08:30:00.000Z';
    globalThis.fetch = (async (url: string) => {
      if (String(url).includes('/api/auth/register')) {
        return new Response(
          JSON.stringify({
            success: true,
            token: 'jwt-stage11-token',
            user: {
              id: 'usr-stage11-001',
              name: 'Alicja',
              username: '#alicja11',
              email: 'alicja@example.com',
              createdAt: serverCreatedAt
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }) as any;

    const account = await authService.register('#alicja11', 'StrongPass123!', 'Alicja');
    assert.equal(account.id, 'usr-stage11-001');
    assert.equal(account.isGuest, false);
    assert.equal(account.createdAt, serverCreatedAt);

    // Server-side cloud merge cannot overwrite canonical User ID and safely combines local + cloud telemetry
    const merged = mergeUserCloudSyncPayload(
      'usr-stage11-001',
      {
        statisticsEvents: [
          {
            id: 'ev-cloud-2',
            type: 'tutor',
            timestamp: '2026-11-14T11:00:00.000Z',
            durationSeconds: 300
          }
        ]
      },
      {
        userId: 'spoofed-id-attempt',
        statisticsEvents: [
          {
            id: 'ev-local-1',
            type: 'quiz',
            timestamp: '2026-11-14T10:00:00.000Z',
            durationSeconds: 180
          }
        ]
      }
    );

    assert.equal(merged.userId, 'usr-stage11-001', 'Cloud sync must preserve canonical userId');
    const mergedIds = (merged.statisticsEvents ?? []).map((e: any) => e.id).sort();
    assert.deepEqual(mergedIds, ['ev-cloud-2', 'ev-local-1']);
    assert.equal(merged.serverVerifiedStats.verifiedEventsCount, 2);
    assert.equal(merged.serverVerifiedStats.totalVerifiedSeconds, 480);
  });

  it('11.3 Education <-> Tutor synchronization updates Tutor context while preserving Interests, Goals and Personalization', () => {
    const initialSettings: any = {
      theme: 'liquid-dark',
      educationLevel: 'Szkoła średnia',
      learning: { pace: 'normal', difficulty: 'medium' },
      personalization: {
        mode: 'custom',
        tone: 'socratic',
        depth: 'deep',
        examplesCount: 4
      },
      tutorSettings: {
        tutorName: 'Maya',
        subject: 'Fizyka',
        subjects: ['Fizyka'],
        tutorProgramSubjects: ['Fizyka'],
        tutorInterestedSubjects: ['Astronomia'],
        leadingSubjects: ['Astronomia'],
        learningGoals: ['Olimpiada Fizyczna'],
        learningGoal: 'Olimpiada Fizyczna'
      }
    };

    const updatedProfile: any = {
      name: 'Kacper',
      educationLevel: 'Studia',
      fieldOfStudy: 'Informatyka',
      classOrYear: '2 rok',
      programSubjects: ['Algorytmy', 'Matematyka Dyskretna'],
      interestedSubjects: ['Sztuczna Inteligencja', 'Fizyka Kwantowa'],
      goals: ['Projekt inżynierski', 'Olimpiada Fizyczna'],
      currentEducationalPriority: 'Algorytmy grafowe',
      educationalPriorityMode: 'manual'
    };

    const syncedProfile = syncProfileTutorSettings(updatedProfile, initialSettings.tutorSettings);
    assert.deepEqual(syncedProfile.tutorSettings?.tutorProgramSubjects, ['Algorytmy', 'Matematyka Dyskretna']);
    assert.deepEqual(syncedProfile.tutorSettings?.tutorInterestedSubjects, [
      'Sztuczna Inteligencja',
      'Fizyka Kwantowa'
    ]);
    assert.deepEqual(syncedProfile.tutorSettings?.learningGoals, ['Projekt inżynierski', 'Olimpiada Fizyczna']);

    const nextSettings = applyProfileToUserSettings(initialSettings, syncedProfile);
    assert.equal(nextSettings.educationLevel, 'Studia');
    assert.equal(nextSettings.personalization.mode, 'custom');
    assert.equal(nextSettings.personalization.tone, 'socratic');
    assert.equal(nextSettings.personalization.examplesCount, 4);
    assert.deepEqual(nextSettings.learning, initialSettings.learning);
  });

  it('11.4 Date ranges (presets + custom), Calendar 0-states, Flashcards/Quizzes/Tutor timelines & 24h Hourly series work E2E', () => {
    const tz = 'Europe/Warsaw';
    const now = new Date();
    const todayKey = formatLocalDateKey(now, tz);
    const yesterdayKey = shiftLocalDateKey(todayKey, -1);

    assert.equal(isValidCustomDateRange(yesterdayKey, todayKey), true);
    assert.equal(isValidCustomDateRange(todayKey, yesterdayKey), false);

    const bounds7 = getDateRangeBounds('7d', undefined, now, tz);
    const boundsCustom = getDateRangeBounds('custom', { startDate: yesterdayKey, endDate: todayKey }, now, tz);
    assert.equal(bounds7.daysCount, 7);
    assert.equal(boundsCustom.daysCount, 2);
    assert.equal(boundsCustom.startDate, yesterdayKey);
    assert.equal(boundsCustom.endDate, todayKey);

    // Empty calendar day has no activity dot, yet builds complete 0-value metric tiles
    assert.equal(hasDayRecordedActivity(undefined), false);
    const zeroDayDetails = buildSelectedDayDetails(undefined, todayKey, { timeZone: tz });
    assert.equal(zeroDayDetails.dateKey, todayKey);
    assert.equal(zeroDayDetails.totalSeconds, 0);
    assert.equal(zeroDayDetails.quizzesCount, 0);
    assert.equal(zeroDayDetails.flashcardsCount, 0);

    // Real LearningActivityEvent items -> timelines + activity log + 24h hourly series
    const nowIso = now.toISOString();
    const events: any[] = [
      {
        id: 'fc-1',
        type: 'flashcard',
        timestamp: nowIso,
        durationSeconds: 95,
        subject: 'Historia',
        topic: 'Historia Polski XX w.',
        details: {
          isSessionSummary: true,
          reviewedCount: 12,
          knownCount: 10,
          deckId: 'deck-pl-1',
          deckTitle: 'Historia Polski XX w.'
        }
      },
      {
        id: 'qz-1',
        type: 'quiz',
        timestamp: nowIso,
        durationSeconds: 210,
        subject: 'Biologia',
        topic: 'Genetyka',
        score: 85,
        details: { totalQuestions: 10 }
      },
      {
        id: 'tu-1',
        type: 'tutor',
        timestamp: nowIso,
        durationSeconds: 320,
        subject: 'Matematyka',
        topic: 'Całki oznaczone',
        linkedTutorSessionId: 'tut-sess-1',
        details: { messageCount: 6 }
      }
    ];

    const mockDeck: any = {
      id: 'deck-pl-1',
      title: 'Historia Polski XX w.',
      categoryId: 'Historia',
      cards: []
    };
    const fcTimeline = buildFlashcardTimelineEntries(events, [mockDeck], [], tz);
    assert.equal(fcTimeline.length, 1);
    assert.equal(fcTimeline[0].deckId, 'deck-pl-1');
    assert.equal(fcTimeline[0].deckLabel, 'Historia Polski XX w.');
    assert.equal(fcTimeline[0].durationSeconds, 95);

    const logEntries = buildActivityLogEntries(events, { timeZone: tz });
    assert.equal(logEntries.length, 3);
    assert.ok(logEntries.every((e) => Boolean(e.whatLabel) && Boolean(e.whenLabel) && Boolean(e.whereLabel)));

    const hourly = buildHourlyDaySeries(events, todayKey, tz);
    assert.equal(hourly.buckets.length, 24);
    assert.equal(hourly.buckets[0].hour, 0);
    assert.equal(hourly.buckets[23].hour, 23);
    assert.ok(hourly.totalSeconds >= 625, 'Hourly day sum should include all 3 events (>= 625s)');

    const statsDashboardSrc = readText('src/components/statistics/StatisticsDashboard.tsx');
    assert.ok(statsDashboardSrc.includes("'Brak danych'"), '0 reviews should show Brak danych instead of 100%');
  });

  it('11.5 Stopwatch pause/resume, checkpoint deduplication & responsive desktop/mobile layout contracts hold', () => {
    const startId = studyTimerService.startSession({
      module: 'quiz',
      subject: 'Chemia',
      topic: 'Kwasy i zasady',
      quizId: 'qz-chem-1'
    });
    assert.ok(startId);
    assert.equal(studyTimerService.getSnapshot()?.isPaused, false);
    assert.equal(studyTimerService.getSnapshot()?.sessionId, startId);

    // Tab hidden -> auto-pause, visible -> auto-resume
    mockDocument.dispatchVisibility('hidden');
    assert.equal(studyTimerService.getSnapshot()?.isPaused, true);
    assert.equal(studyTimerService.getSnapshot()?.pauseReason, 'tab_hidden');
    mockDocument.dispatchVisibility('visible');
    assert.equal(studyTimerService.getSnapshot()?.isPaused, false);

    // Deduplicate checkpoint updates sharing details.liveSessionId
    const mergedEvents = mergeVerifiedActivityEvents(
      [
        {
          id: 'live-1',
          type: 'quiz',
          timestamp: '2026-11-14T18:00:00.000Z',
          durationSeconds: 30,
          details: { liveSessionId: 'sess-xyz' }
        }
      ],
      [
        {
          id: 'live-1-newer',
          type: 'quiz',
          timestamp: '2026-11-14T18:00:45.000Z',
          durationSeconds: 45,
          details: { liveSessionId: 'sess-xyz', isFinal: true }
        }
      ]
    );
    assert.equal(mergedEvents.length, 1);
    assert.equal(mergedEvents[0].durationSeconds, 45);

    // Responsive desktop/mobile verification across ProfileView & StatisticsDashboard
    const profileSrc = readText('src/components/profile/ProfileView.tsx');
    const statsSrc = readText('src/components/statistics/StatisticsDashboard.tsx');
    const modalSrc = readText('src/components/statistics/CustomDateRangeModal.tsx');

    assert.ok(profileSrc.includes('sm:grid-cols-') && profileSrc.includes('lg:grid-cols-5'));
    assert.ok(statsSrc.includes('overflow-x-auto no-scrollbar') && statsSrc.includes('xl:grid-cols-12'));
    assert.ok(statsSrc.includes('HourlyActivityLineChart'));
    assert.ok(modalSrc.includes('liquid-glass-grounded'));
  });
});
