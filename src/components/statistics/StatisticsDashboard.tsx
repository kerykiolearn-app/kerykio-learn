import React, { useState, useEffect, useMemo, useCallback, memo, Suspense, startTransition, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { retryableLazy } from '../../utils/lazyWithRetry';
import {
  BarChart2,
  Calendar,
  Sparkles,
  Award,
  Layers,
  Target,
  HelpCircle,
  Clock,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  MessageSquare,
  AlertCircle,
  AlertTriangle,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Play,
  Pause,
  List,
  X
} from 'lucide-react';
import { statisticsService } from '../../services/statisticsService';
import { ecosystemService } from '../../services/ecosystemService';
import { memoryService } from '../../services/memoryService';
import { learningPlanService } from '../../services/learningPlanService';
import { userCloudSyncService, BackendVerificationStatus } from '../../services/userCloudSyncService';
import { authService } from '../../services/authService';
import { registerNonPersonalizedResetHandler } from '../../services/modeIsolation';
import {
  studyTimerService,
  formatStopwatchSeconds,
  ActiveStudySessionSnapshot
} from '../../services/studyTimerService';
import type {
  FlashcardCategory,
  FlashcardDeck,
  QuizItem,
  StoredLearningPlan,
  TrackedFlashcardItem,
  UserMistakeItem
} from '../../types';
import {
  DATE_RANGE_PRESETS,
  DateRangePreset,
  CustomDateRange,
  ActivityLogEntry,
  FlashcardTimelineEntry,
  HourlyDaySeries,
  ModuleStudyTimeBreakdown,
  SelectedDayDetails,
  StudyPlanTimeComparisonSummary,
  buildActivityLogEntries,
  buildFlashcardTimelineEntries,
  buildHourlyDaySeries,
  buildSelectedDayDetails,
  buildStudyPlanTimeComparison,
  buildStudyTimeBreakdown,
  formatLocalDateKey,
  formatShortDatePl,
  getDateRangeBounds,
  getUserTimeZone,
  hasDayRecordedActivity,
  isTimestampInDateRange,
  parseLocalDateKey,
  shiftLocalDateKey
} from '../../utils/statisticsRange';
import {
  FallingCardsIcon,
  AnimatedTargetCheckIcon,
  AnimatedStatsBarsIcon,
  AnimatedQuizIcon,
  AnimatedClockIcon,
  AnimatedTutorMayaIcon
} from '../common/AnimatedNavIcons';

const loadCustomDateRangeModal = () =>
  import('./CustomDateRangeModal').then((m) => ({ default: m.CustomDateRangeModal }));
const loadHourlyActivityLineChart = () =>
  import('./HourlyActivityLineChart').then((m) => ({ default: m.HourlyActivityLineChart }));
const CustomDateRangeModal = retryableLazy(loadCustomDateRangeModal);
const HourlyActivityLineChart = retryableLazy(loadHourlyActivityLineChart);

const formatTime = (minutes: number) => statisticsService.formatDuration({ minutes });

type StatsSubTab =
  | 'overview'
  | 'flashcards'
  | 'reviews'
  | 'quizzes'
  | 'tutorials'
  | 'study_time'
  | 'habits'
  | 'tutor'
  | 'learning';

type NormalizedStatsSubTab =
  | 'overview'
  | 'flashcards'
  | 'reviews'
  | 'quizzes'
  | 'tutorials'
  | 'study_time'
  | 'habits';

function normalizeStatsSubTab(tab: StatsSubTab): NormalizedStatsSubTab {
  if (tab === 'tutor') return 'tutorials';
  if (tab === 'learning') return 'study_time';
  return tab;
}

const LARGE_HISTORY_WARNING_THRESHOLD = 100;
const MAX_SUBSECTION_CACHE_ENTRIES = 64;

let statsSessionCacheOwner: string | null = null;
let statsSessionViewState: {
  statsSubTab: StatsSubTab;
  dateRangePreset: DateRangePreset;
  customDateRange: CustomDateRange | null;
} | null = null;
const statsSubsectionCache = new Map<string, unknown>();
let statsAuthResetHooksRegistered = false;

function resolveStatsUserScope(): string {
  try {
    const acc = authService.getCurrentAccount();
    if (acc && !acc.isGuest && acc.id) return `user:${acc.id}`;
  } catch {}
  return 'guest';
}

function clearStatsSessionCache(): void {
  statsSessionViewState = null;
  statsSubsectionCache.clear();
}

function ensureStatsSessionCacheOwner(): string {
  if (!statsAuthResetHooksRegistered) {
    statsAuthResetHooksRegistered = true;
    try {
      authService.subscribe(() => {
        const nextOwner = resolveStatsUserScope();
        if (statsSessionCacheOwner !== null && statsSessionCacheOwner !== nextOwner) {
          clearStatsSessionCache();
        }
        statsSessionCacheOwner = nextOwner;
      });
      authService.registerResetHandler(() => {
        clearStatsSessionCache();
        statsSessionCacheOwner = null;
      });
      registerNonPersonalizedResetHandler(() => {
        clearStatsSessionCache();
        statsSessionCacheOwner = null;
      });
    } catch {}
  }
  const owner = resolveStatsUserScope();
  if (statsSessionCacheOwner !== owner) {
    clearStatsSessionCache();
    statsSessionCacheOwner = owner;
  }
  return owner;
}

function setBoundedSubsectionCache<T>(key: string, value: T): T {
  if (statsSubsectionCache.size >= MAX_SUBSECTION_CACHE_ENTRIES) {
    statsSubsectionCache.clear();
  }
  statsSubsectionCache.set(key, value);
  return value;
}

const EMPTY_BREAKDOWN: ModuleStudyTimeBreakdown = {
  tutorSeconds: 0,
  quizSeconds: 0,
  flashcardsSeconds: 0,
  chatSeconds: 0,
  otherSeconds: 0,
  totalSeconds: 0,
  longestSessionSeconds: 0,
  authenticSessionsCount: 0
};

const EMPTY_STUDY_PLAN_COMPARISON: StudyPlanTimeComparisonSummary = {
  plans: [],
  totalPlansCount: 0,
  activePlansCount: 0,
  completedPlansCount: 0,
  totalStepsCount: 0,
  completedStepsCount: 0,
  totalPlannedMinutes: 0,
  completedPlannedMinutes: 0,
  totalActualPlanSeconds: 0
};

interface TimelineStickyHeaderProps {
  placement: 'inline-profile' | 'below-nav';
  icon: React.ReactNode;
  title: string;
  count: number;
  countClassName?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionClassName?: string;
}

/** Dwie oddzielne, przyczepiane kapsułki Liquid Glass nad przezroczystą osią czasu lub listą historii. */
const TimelineStickyHeader: React.FC<TimelineStickyHeaderProps> = ({
  placement,
  icon,
  title,
  count,
  countClassName = 'text-indigo-200',
  actionLabel,
  onAction,
  actionClassName = 'bg-indigo-500/20 hover:bg-indigo-500/35 border-indigo-300/35 hover:border-indigo-200/55 text-indigo-100'
}) => (
  <div
    className={`sticky ${
      placement === 'inline-profile'
        ? 'top-[56px] lg:top-1 z-[35]'
        : 'top-[64px] sm:top-[68px] z-20'
    } flex flex-wrap items-center justify-between gap-2.5 pointer-events-none`}
  >
    <div className="pointer-events-auto inline-flex items-center gap-2 px-3.5 py-2 rounded-full smoked-liquid-glass backdrop-blur-xl bg-slate-900/60 border border-white/15 shadow-[inset_0_1px_1px_rgba(255,255,255,0.18),0_10px_28px_rgba(0,0,0,0.32)]">
      {icon}
      <h3 className="text-xs font-bold text-white whitespace-nowrap">{title}</h3>
      <span
        className={`px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/12 text-[11px] font-bold font-mono ${countClassName}`}
      >
        {count}
      </span>
    </div>

    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className={`pointer-events-auto px-3.5 py-2 rounded-full smoked-liquid-glass backdrop-blur-xl border text-xs hover:text-white font-semibold shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_10px_28px_rgba(0,0,0,0.32)] transition-all duration-200 active:scale-95 cursor-pointer whitespace-nowrap ${actionClassName}`}
      >
        {actionLabel}
      </button>
    )}
  </div>
);

interface TimelineItemRowProps {
  isFirst?: boolean;
  isLast: boolean;
  dotClassName: string;
  lineClassName: string;
  children: React.ReactNode;
}

/** Wiersz osi czasu: każda kropka jest wyśrodkowana w pionie względem swojej kapsułki, a linia łączy środki kropek od pierwszej do ostatniej. */
const TimelineItemRow: React.FC<TimelineItemRowProps> = memo(({
  isFirst = false,
  isLast,
  dotClassName,
  lineClassName,
  children
}) => (
  <div className="relative flex items-stretch gap-2.5 [contain:layout_style] timeline-row-virtualized">
    <div className="relative w-3.5 shrink-0 flex items-center justify-center">
      {!(isFirst && isLast) && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 w-[2px] ${
            isFirst
              ? 'top-1/2 bottom-0 rounded-t-full'
              : isLast
              ? 'top-0 bottom-1/2 rounded-b-full'
              : 'top-0 bottom-0'
          } ${lineClassName}`}
        />
      )}
      <span
        aria-hidden="true"
        className={`relative z-10 w-2.5 h-2.5 rounded-full border ${dotClassName}`}
      />
    </div>
    <div className="flex-1 min-w-0 py-1">
      {children}
    </div>
  </div>
));

const TIMELINE_PAGE_SIZE = 10;

interface TimelineLoadMoreButtonProps {
  visibleCount: number;
  totalCount: number;
  step?: number;
  onShowMore: () => void;
  onShowAll?: () => void;
  onCollapse: () => void;
}

/** Kontrolki Liquid Glass odsłaniające po 10 ukrytych wpisów, opcjonalne „Pokaż wszystko” oraz przycisk "Zwiń". */
const TimelineLoadMoreButton: React.FC<TimelineLoadMoreButtonProps> = memo(({
  visibleCount,
  totalCount,
  step = TIMELINE_PAGE_SIZE,
  onShowMore,
  onShowAll,
  onCollapse
}) => {
  if (totalCount <= step) return null;

  const canShowMore = visibleCount < totalCount;
  const canCollapse = visibleCount > step;
  const remaining = Math.max(0, totalCount - visibleCount);
  const nextBatch = Math.min(step, remaining);

  return (
    <div className="pt-3 flex flex-wrap items-center justify-center gap-2.5">
      {canShowMore && (
        <button
          type="button"
          onClick={onShowMore}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full smoked-liquid-glass bg-white/[0.06] hover:bg-indigo-500/25 border border-white/15 hover:border-indigo-300/45 text-xs font-semibold text-indigo-100 hover:text-white transition-colors duration-150 cursor-pointer active:scale-95"
        >
          <ChevronDown className="w-3.5 h-3.5 text-indigo-300" />
          <span>Pokaż więcej</span>
          <span className="px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-[10px] font-mono text-indigo-200">
            +{nextBatch} z {remaining} ukrytych
          </span>
        </button>
      )}
      {canShowMore && onShowAll && (
        <button
          type="button"
          onClick={onShowAll}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full smoked-liquid-glass bg-white/[0.06] hover:bg-cyan-500/20 border border-white/15 hover:border-cyan-300/45 text-xs font-semibold text-cyan-100 hover:text-white transition-colors duration-150 cursor-pointer active:scale-95"
        >
          <List className="w-3.5 h-3.5 text-cyan-300" />
          <span>Pokaż wszystko</span>
          <span className="px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-[10px] font-mono text-cyan-200">
            {totalCount}
          </span>
        </button>
      )}
      {canCollapse && (
        <button
          type="button"
          onClick={onCollapse}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full smoked-liquid-glass bg-white/[0.05] hover:bg-slate-700/60 border border-white/15 hover:border-white/30 text-xs font-semibold text-slate-200 hover:text-white transition-colors duration-150 cursor-pointer active:scale-95"
        >
          <ChevronUp className="w-3.5 h-3.5 text-slate-300" />
          <span>Zwiń</span>
          <span className="px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-[10px] font-mono text-slate-300">
            do {step}
          </span>
        </button>
      )}
    </div>
  );
});

const LiveStudySessionBanner: React.FC = memo(() => {
  const [liveStudySession, setLiveStudySession] = useState<ActiveStudySessionSnapshot | null>(() =>
    studyTimerService.getSnapshot()
  );

  useEffect(() => {
    const unsubTimer = studyTimerService.subscribe(setLiveStudySession);
    return () => {
      unsubTimer();
    };
  }, []);

  if (!liveStudySession || liveStudySession.activeSeconds <= 0) {
    return null;
  }

  return (
    <div className="px-4 py-2.5 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-emerald-400/25 bg-emerald-500/[0.06] flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 text-xs text-slate-200 min-w-0">
        <span
          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
            liveStudySession.isPaused ? 'bg-amber-400' : 'bg-emerald-400 animate-pulse'
          }`}
        />
        <span className="font-semibold text-white truncate">
          {liveStudySession.isPaused
            ? liveStudySession.pauseReason === 'tab_hidden'
              ? 'Stoper wstrzymany (karta w tle)'
              : liveStudySession.pauseReason === 'inactivity'
              ? 'Stoper wstrzymany (bezczynność)'
              : 'Stoper wstrzymany'
            : 'Aktywna sesja nauki na żywo'}
        </span>
        <span className="text-[11px] text-slate-400 truncate">
          • {liveStudySession.topic || liveStudySession.subject || liveStudySession.module}
        </span>
      </div>
      <div className="flex items-center gap-2.5">
        <span className="font-mono text-xs font-bold text-emerald-300 px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10">
          {formatStopwatchSeconds(liveStudySession.activeSeconds)}
        </span>
        <button
          type="button"
          onClick={() =>
            liveStudySession.isPaused ? studyTimerService.resume() : studyTimerService.pause('manual')
          }
          className="px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-[11px] font-semibold text-white inline-flex items-center gap-1 transition-all cursor-pointer"
        >
          {liveStudySession.isPaused ? (
            <>
              <Play className="w-3 h-3 text-emerald-300" />
              <span>Wznów</span>
            </>
          ) : (
            <>
              <Pause className="w-3 h-3 text-amber-300" />
              <span>Pauza</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
});

const STATS_NAV_TABS: ReadonlyArray<{
  id: NormalizedStatsSubTab;
  label: string;
  renderIcon: (isActive: boolean, isHovered: boolean) => React.ReactNode;
}> = [
  {
    id: 'overview',
    label: 'Przegląd',
    renderIcon: (isActive: boolean, isHovered: boolean) => (
      <AnimatedStatsBarsIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5 shrink-0" />
    )
  },
  {
    id: 'flashcards',
    label: 'Fiszki',
    renderIcon: (isActive: boolean, isHovered: boolean) => (
      <FallingCardsIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5 shrink-0" />
    )
  },
  {
    id: 'reviews',
    label: 'Powtórki',
    renderIcon: (isActive: boolean, isHovered: boolean) => (
      <AnimatedTargetCheckIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5 shrink-0" />
    )
  },
  {
    id: 'quizzes',
    label: 'Quizy',
    renderIcon: (isActive: boolean, isHovered: boolean) => (
      <AnimatedQuizIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5 shrink-0" />
    )
  },
  {
    id: 'tutorials',
    label: 'Tutor Maya',
    renderIcon: (isActive: boolean, isHovered: boolean) => (
      <AnimatedTutorMayaIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5 shrink-0" />
    )
  },
  {
    id: 'study_time',
    label: 'Czas nauki',
    renderIcon: (isActive: boolean, isHovered: boolean) => (
      <AnimatedClockIcon isActive={isActive} isHovered={isHovered} className="w-3.5 h-3.5 shrink-0" />
    )
  },
  {
    id: 'habits',
    label: 'Nawyki',
    renderIcon: (isActive: boolean, isHovered: boolean) => (
      <motion.div animate={isHovered && !isActive ? { scale: 1.2, rotate: [-8, 8, 0] } : { scale: 1, rotate: 0 }}>
        <Calendar className="w-3.5 h-3.5 shrink-0" />
      </motion.div>
    )
  }
];

const StatsSubTabNav: React.FC<{
  activeSubTab: StatsSubTab;
  onSelectTab: (tab: NormalizedStatsSubTab) => void;
}> = memo(({ activeSubTab, onSelectTab }) => {
  const [hoveredTab, setHoveredTab] = useState<string | null>(null);

  return (
    <div className="max-w-full overflow-x-auto no-scrollbar py-1 px-0.5 flex justify-start sm:justify-center lg:justify-start">
      <div className="inline-flex items-center gap-1 p-1.5 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.38),inset_0_1px_1px_rgba(255,255,255,0.18)] min-w-max flex-shrink-0">
        {STATS_NAV_TABS.map((tab) => {
          const isActive =
            activeSubTab === tab.id ||
            (tab.id === 'tutorials' && activeSubTab === 'tutor') ||
            (tab.id === 'study_time' && activeSubTab === 'learning');
          const isHovered = hoveredTab === tab.id;

          return (
            <motion.button
              key={tab.id}
              onClick={() => onSelectTab(tab.id)}
              onMouseEnter={() => setHoveredTab(tab.id)}
              onMouseLeave={() => setHoveredTab(null)}
              transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
              type="button"
              title={tab.label}
              aria-label={tab.label}
              className={`relative flex items-center justify-center space-x-1.5 h-9 rounded-full text-xs font-medium transition-all cursor-pointer whitespace-nowrap select-none ${
                isActive
                  ? 'px-4 text-white font-semibold'
                  : 'px-3 text-slate-300/80 hover:text-white hover:bg-white/[0.07]'
              }`}
            >
              {isActive && (
                <motion.div
                  layoutId="stats-capsule-active-pill"
                  className="absolute inset-0 rounded-full bg-white/[0.15] border border-white/25 shadow-[inset_0_1px_1px_rgba(255,255,255,0.32),0_4px_14px_rgba(0,0,0,0.3)] backdrop-blur-xl"
                  transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                />
              )}
              <span className="relative z-10 flex items-center space-x-1.5">
                {tab.renderIcon(isActive, isHovered)}
                <AnimatePresence initial={false}>
                  {isActive && (
                    <motion.span
                      initial={{ opacity: 0, width: 0 }}
                      animate={{ opacity: 1, width: 'auto' }}
                      exit={{ opacity: 0, width: 0 }}
                      transition={{ duration: 0.18 }}
                      className="overflow-hidden whitespace-nowrap text-xs font-semibold"
                    >
                      {tab.label}
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
});

interface ActivityLogCapsuleRowProps {
  entry: ActivityLogEntry;
  isFirst: boolean;
  isLast: boolean;
  onNavigate: (entry: ActivityLogEntry) => void;
}

/** Kompaktowa, zoptymalizowana kapsułka zdarzenia wyśrodkowana względem kropki na osi czasu. */
const ActivityLogCapsuleRow: React.FC<ActivityLogCapsuleRowProps> = memo(({
  entry,
  isFirst,
  isLast,
  onNavigate
}) => (
  <TimelineItemRow
    isFirst={isFirst}
    isLast={isLast}
    dotClassName={
      entry.type === 'quiz'
        ? 'bg-cyan-400 border-cyan-200/80 shadow-[0_0_8px_rgba(34,211,238,0.45)]'
        : entry.type === 'flashcard'
        ? 'bg-purple-400 border-purple-200/80 shadow-[0_0_8px_rgba(192,132,252,0.45)]'
        : entry.type === 'tutor'
        ? 'bg-amber-400 border-amber-200/80 shadow-[0_0_8px_rgba(251,191,36,0.45)]'
        : 'bg-emerald-400 border-emerald-200/80 shadow-[0_0_8px_rgba(52,211,153,0.45)]'
    }
    lineClassName="bg-gradient-to-b from-indigo-400/75 via-cyan-400/75 to-indigo-400/75"
  >
    <div className="px-3.5 py-2 rounded-[20px] lg:rounded-full timeline-event-capsule flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 border ${
            entry.type === 'quiz'
              ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/25'
              : entry.type === 'flashcard'
              ? 'bg-purple-500/20 text-purple-300 border-purple-400/25'
              : entry.type === 'tutor'
              ? 'bg-amber-500/20 text-amber-300 border-amber-400/25'
              : 'bg-emerald-500/20 text-emerald-300 border-emerald-400/25'
          }`}
        >
          {entry.type === 'quiz' ? (
            <HelpCircle className="w-3.5 h-3.5" />
          ) : entry.type === 'flashcard' ? (
            <Layers className="w-3.5 h-3.5" />
          ) : entry.type === 'tutor' ? (
            <Sparkles className="w-3.5 h-3.5" />
          ) : entry.type === 'chat' ? (
            <MessageSquare className="w-3.5 h-3.5" />
          ) : (
            <Clock className="w-3.5 h-3.5" />
          )}
        </div>

        <div className="min-w-0 space-y-0.5 leading-snug">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/15 text-[10px] font-bold text-white">
              {entry.whatLabel}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-400/25 text-[10px] font-medium text-indigo-200">
              Kategoria: {entry.categoryLabel}
            </span>
            <span className="font-semibold text-white truncate max-w-[260px] sm:max-w-sm">
              {entry.topicLabel}
            </span>
          </div>

          <div className="text-[10.5px] text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="text-slate-300">{entry.historyDetail}</span>
            <span>•</span>
            <span className="font-mono text-slate-300">Kiedy: {entry.whenLabel}</span>
            <span>•</span>
            <span>Gdzie: <span className="text-cyan-200/90">{entry.whereLabel}</span></span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0 justify-end">
        <span className="px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/15 font-mono text-[11px] text-slate-100 font-semibold">
          {statisticsService.formatDuration({
            seconds: entry.durationSeconds
          })}
        </span>
        <button
          type="button"
          onClick={() => onNavigate(entry)}
          className="px-3 py-1 rounded-full bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-400/35 hover:border-indigo-200/55 text-[11px] font-semibold text-indigo-100 hover:text-white transition-colors duration-150 cursor-pointer active:scale-95"
        >
          {entry.actionLabel}
        </button>
      </div>
    </div>
  </TimelineItemRow>
));

export interface StatisticsDashboardProps {
  onNavigateToTab?: (
    tab: 'chat' | 'tutor' | 'learning' | 'settings' | 'profile',
    options?: { conversationId?: string; topicHint?: string; timestamp?: string }
  ) => void;
  onNavigateToSection?: (
    section: 'nauka' | 'fiszki' | 'quizy' | 'statystyki' | 'cele' | 'postepy',
    options?: { deckId?: string; cardId?: string; deckTitle?: string; quizId?: string; planId?: string }
  ) => void;
  stickyHeaderPlacement?: 'inline-profile' | 'below-nav';
}

export const StatisticsDashboard: React.FC<StatisticsDashboardProps> = ({
  onNavigateToTab,
  onNavigateToSection,
  stickyHeaderPlacement = 'below-nav'
}) => {
  const userScope = ensureStatsSessionCacheOwner();

  const [statsVersion, setStatsVersion] = useState(0);
  const [dateRangePreset, setDateRangePreset] = useState<DateRangePreset>(
    () => statsSessionViewState?.dateRangePreset ?? '30d'
  );
  const [customDateRange, setCustomDateRange] = useState<CustomDateRange | null>(
    () => statsSessionViewState?.customDateRange ?? null
  );
  const [isCustomRangeModalOpen, setIsCustomRangeModalOpen] = useState(false);

  const [calendarMonth, setCalendarMonth] = useState<Date>(() => new Date());
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string>(
    () => formatLocalDateKey(new Date())
  );
  const [habitsSelectedDate, setHabitsSelectedDate] = useState<string>(
    () => formatLocalDateKey(new Date())
  );
  const [statsSubTab, setStatsSubTab] = useState<StatsSubTab>(
    () => statsSessionViewState?.statsSubTab ?? 'overview'
  );
  const activeSubTab = normalizeStatsSubTab(statsSubTab);
  const [visibleTimelineCounts, setVisibleTimelineCounts] = useState<Record<string, number>>({});
  const [showAllConfirmCount, setShowAllConfirmCount] = useState<number | null>(null);

  // Leniwe ładowanie szczegółowych kolekcji dopiero po wejściu do konkretnej podsekcji
  const [dailySummaries, setDailySummaries] = useState<Record<string, any> | null>(() =>
    activeSubTab === 'overview' ? statisticsService.getDailySummaries() : null
  );
  const [allCards, setAllCards] = useState<TrackedFlashcardItem[] | null>(() =>
    activeSubTab === 'overview' || activeSubTab === 'reviews' ? ecosystemService.getAllCards() : null
  );
  const [allDecks, setAllDecks] = useState<FlashcardDeck[] | null>(() =>
    activeSubTab === 'flashcards' || activeSubTab === 'study_time' ? ecosystemService.getDecks() : null
  );
  const [allCategories, setAllCategories] = useState<FlashcardCategory[] | null>(() =>
    activeSubTab === 'flashcards' || activeSubTab === 'study_time' ? ecosystemService.getCategories() : null
  );
  const [completedQuizzes, setCompletedQuizzes] = useState<QuizItem[] | null>(() =>
    activeSubTab === 'overview' ? ecosystemService.getCompletedQuizzes() : null
  );
  const [mistakes, setMistakes] = useState<UserMistakeItem[] | null>(() =>
    activeSubTab === 'overview' || activeSubTab === 'reviews' ? memoryService.getMistakes() : null
  );
  const [plans, setPlans] = useState<StoredLearningPlan[] | null>(() =>
    activeSubTab === 'study_time' ? learningPlanService.getPlans() : null
  );
  const [syncStatus, setSyncStatus] = useState<BackendVerificationStatus>(() =>
    activeSubTab === 'study_time' ? userCloudSyncService.getStatus() : {
      isAuthenticated: false,
      syncState: 'idle',
      pendingCount: 0,
      verifiedEventsCount: 0,
      lastSyncedAt: null
    } as BackendVerificationStatus
  );

  const loadedSlicesRef = useRef({
    dailySummaries: activeSubTab === 'overview',
    cards: activeSubTab === 'overview' || activeSubTab === 'reviews',
    decksAndCategories: activeSubTab === 'flashcards' || activeSubTab === 'study_time',
    completedQuizzes: activeSubTab === 'overview',
    mistakes: activeSubTab === 'overview' || activeSubTab === 'reviews',
    plans: activeSubTab === 'study_time',
    syncStatus: activeSubTab === 'study_time'
  });

  // Zapewnienie załadowania tylko tych zbiorów danych, których wymaga aktualnie otwarta podsekcja
  useEffect(() => {
    if (activeSubTab === 'overview') {
      if (!loadedSlicesRef.current.dailySummaries) {
        loadedSlicesRef.current.dailySummaries = true;
        setDailySummaries(statisticsService.getDailySummaries());
      }
      if (!loadedSlicesRef.current.cards) {
        loadedSlicesRef.current.cards = true;
        setAllCards(ecosystemService.getAllCards());
      }
      if (!loadedSlicesRef.current.completedQuizzes) {
        loadedSlicesRef.current.completedQuizzes = true;
        setCompletedQuizzes(ecosystemService.getCompletedQuizzes());
      }
      if (!loadedSlicesRef.current.mistakes) {
        loadedSlicesRef.current.mistakes = true;
        setMistakes(memoryService.getMistakes());
      }
    } else if (activeSubTab === 'flashcards') {
      if (!loadedSlicesRef.current.decksAndCategories) {
        loadedSlicesRef.current.decksAndCategories = true;
        setAllDecks(ecosystemService.getDecks());
        setAllCategories(ecosystemService.getCategories());
      }
    } else if (activeSubTab === 'reviews') {
      if (!loadedSlicesRef.current.cards) {
        loadedSlicesRef.current.cards = true;
        setAllCards(ecosystemService.getAllCards());
      }
      if (!loadedSlicesRef.current.mistakes) {
        loadedSlicesRef.current.mistakes = true;
        setMistakes(memoryService.getMistakes());
      }
    } else if (activeSubTab === 'study_time') {
      if (!loadedSlicesRef.current.decksAndCategories) {
        loadedSlicesRef.current.decksAndCategories = true;
        setAllDecks(ecosystemService.getDecks());
        setAllCategories(ecosystemService.getCategories());
      }
      if (!loadedSlicesRef.current.plans) {
        loadedSlicesRef.current.plans = true;
        setPlans(learningPlanService.getPlans());
      }
      if (!loadedSlicesRef.current.syncStatus) {
        loadedSlicesRef.current.syncStatus = true;
        setSyncStatus(userCloudSyncService.getStatus());
      }
    }
  }, [activeSubTab]);

  // Zachowanie aktualnej zakładki i zakresu dat w pamięci sesji (bez utrzymywania rozwiniętej pełnej listy po wyjściu)
  useEffect(() => {
    statsSessionViewState = {
      statsSubTab,
      dateRangePreset,
      customDateRange
    };
  }, [statsSubTab, dateRangePreset, customDateRange]);

  const getVisibleTimelineCount = (key: string): number =>
    visibleTimelineCounts[key] ?? TIMELINE_PAGE_SIZE;

  const handleShowMoreTimeline = useCallback((key: string) => {
    setVisibleTimelineCounts((prev) => ({
      ...prev,
      [key]: (prev[key] ?? TIMELINE_PAGE_SIZE) + TIMELINE_PAGE_SIZE
    }));
  }, []);

  const handleCollapseTimeline = useCallback((key: string) => {
    setVisibleTimelineCounts((prev) => ({
      ...prev,
      [key]: TIMELINE_PAGE_SIZE
    }));
  }, []);

  // Reaktywne subskrypcje aktualizujące wyłącznie załadowane podsekcje; czyszczone po opuszczeniu Statystyk
  useEffect(() => {
    const bump = () => {
      statsSubsectionCache.clear();
      if (loadedSlicesRef.current.dailySummaries) {
        setDailySummaries(statisticsService.getDailySummaries());
      }
      setStatsVersion((v) => v + 1);
    };
    const unsubStats = statisticsService.subscribe(bump);
    const unsubEco = ecosystemService.subscribe(() => {
      statsSubsectionCache.clear();
      if (loadedSlicesRef.current.cards) {
        setAllCards(ecosystemService.getAllCards());
      }
      if (loadedSlicesRef.current.decksAndCategories) {
        setAllDecks(ecosystemService.getDecks());
        setAllCategories(ecosystemService.getCategories());
      }
      if (loadedSlicesRef.current.completedQuizzes) {
        setCompletedQuizzes(ecosystemService.getCompletedQuizzes());
      }
      setStatsVersion((v) => v + 1);
    });
    const unsubMemory = memoryService.subscribe(() => {
      statsSubsectionCache.clear();
      if (loadedSlicesRef.current.mistakes) {
        setMistakes(memoryService.getMistakes());
      }
    });
    const unsubPlans = learningPlanService.subscribe(() => {
      statsSubsectionCache.clear();
      if (loadedSlicesRef.current.plans) {
        setPlans(learningPlanService.getPlans());
      }
      setStatsVersion((v) => v + 1);
    });
    const unsubSync = userCloudSyncService.subscribe((nextSync) => {
      if (loadedSlicesRef.current.syncStatus) {
        setSyncStatus(nextSync);
      }
    });

    return () => {
      unsubStats();
      unsubEco();
      unsubMemory();
      unsubPlans();
      unsubSync();
      // Odłączenie ciężkich odnośników w widoku po jego opuszczeniu
      setShowAllConfirmCount(null);
    };
  }, []);

  useEffect(() => {
    if (showAllConfirmCount === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowAllConfirmCount(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showAllConfirmCount]);

  const resolvedRange = useMemo(
    () => getDateRangeBounds(dateRangePreset, customDateRange),
    [dateRangePreset, customDateRange]
  );

  useEffect(() => {
    setVisibleTimelineCounts({});
    setShowAllConfirmCount(null);
  }, [resolvedRange.startDate, resolvedRange.endDate]);

  const statistics = useMemo(
    () =>
      statisticsService.getStatisticsForRange({
        startDate: resolvedRange.startDate,
        endDate: resolvedRange.endDate
      }),
    [resolvedRange.startDate, resolvedRange.endDate, statsVersion]
  );

  const needsRangeEvents =
    activeSubTab === 'flashcards' ||
    activeSubTab === 'quizzes' ||
    activeSubTab === 'tutorials' ||
    activeSubTab === 'study_time';

  const rangeEvents = useMemo(
    () =>
      needsRangeEvents
        ? statisticsService.getEventsForRange({
            startDate: resolvedRange.startDate,
            endDate: resolvedRange.endDate
          })
        : [],
    [needsRangeEvents, resolvedRange.startDate, resolvedRange.endDate, statsVersion]
  );

  const userTz = getUserTimeZone();
  const baseStatsFingerprint = `${userScope}|${resolvedRange.startDate}|${resolvedRange.endDate}|${statistics.totalStudySeconds}|${statistics.flashcardsReviewedCount}|${statistics.completedQuizzesCount}|${statistics.tutorSessionsCount}|${statistics.totalSessionsCount}|${statsVersion}|${userTz}`;

  const needsBreakdown =
    activeSubTab === 'study_time' ||
    (activeSubTab === 'habits' && statistics.educationalChatSeconds === undefined);

  const studyTimeBreakdown = useMemo(() => {
    if (!needsBreakdown) return EMPTY_BREAKDOWN;
    const cacheKey = `breakdown|${baseStatsFingerprint}`;
    const cached = statsSubsectionCache.get(cacheKey) as ModuleStudyTimeBreakdown | undefined;
    if (cached) return cached;
    return setBoundedSubsectionCache(cacheKey, buildStudyTimeBreakdown(rangeEvents));
  }, [needsBreakdown, baseStatsFingerprint, rangeEvents]);

  const studyPlanComparison = useMemo(() => {
    if (activeSubTab !== 'study_time' || !plans) return EMPTY_STUDY_PLAN_COMPARISON;
    const plansSig = `${plans.length}:${plans.reduce((acc, p) => acc + (p.completedSteps?.length || 0), 0)}`;
    const cacheKey = `plans|${baseStatsFingerprint}|${plansSig}`;
    const cached = statsSubsectionCache.get(cacheKey) as StudyPlanTimeComparisonSummary | undefined;
    if (cached) return cached;
    return setBoundedSubsectionCache(
      cacheKey,
      buildStudyPlanTimeComparison(plans, statisticsService.getEvents())
    );
  }, [activeSubTab, baseStatsFingerprint, plans]);

  const activityLogEntries = useMemo(() => {
    if (activeSubTab !== 'study_time' || !allDecks || !allCategories || !plans) return [];
    const metaSig = `${allDecks.length}:${allCategories.length}:${plans.length}`;
    const cacheKey = `activityLog|${baseStatsFingerprint}|${metaSig}`;
    const cached = statsSubsectionCache.get(cacheKey) as ActivityLogEntry[] | undefined;
    if (cached) return cached;
    return setBoundedSubsectionCache(
      cacheKey,
      buildActivityLogEntries(rangeEvents, {
        decks: allDecks,
        categories: allCategories,
        plans
      })
    );
  }, [activeSubTab, baseStatsFingerprint, rangeEvents, allDecks, allCategories, plans]);

  const flashcardTimelineEntries = useMemo(() => {
    if (activeSubTab !== 'flashcards' || !allDecks || !allCategories) return [];
    const cacheKey = `flashcards|${baseStatsFingerprint}|${allDecks.length}:${allCategories.length}`;
    const cached = statsSubsectionCache.get(cacheKey) as FlashcardTimelineEntry[] | undefined;
    if (cached) return cached;
    return setBoundedSubsectionCache(
      cacheKey,
      buildFlashcardTimelineEntries(rangeEvents, allDecks, allCategories)
    );
  }, [activeSubTab, baseStatsFingerprint, rangeEvents, allDecks, allCategories]);

  const qEvents = useMemo(() => {
    if (activeSubTab !== 'quizzes') return [];
    const cacheKey = `quizzes|${baseStatsFingerprint}`;
    const cached = statsSubsectionCache.get(cacheKey) as typeof rangeEvents | undefined;
    if (cached) return cached;
    const computed = rangeEvents
      .filter((e) => e.type === 'quiz')
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    return setBoundedSubsectionCache(cacheKey, computed);
  }, [activeSubTab, baseStatsFingerprint, rangeEvents]);

  const tutorEvs = useMemo(() => {
    if (activeSubTab !== 'tutorials') return [];
    const cacheKey = `tutor|${baseStatsFingerprint}`;
    const cached = statsSubsectionCache.get(cacheKey) as typeof rangeEvents | undefined;
    if (cached) return cached;
    const computed = rangeEvents
      .filter((e) => e.type === 'tutor')
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    return setBoundedSubsectionCache(cacheKey, computed);
  }, [activeSubTab, baseStatsFingerprint, rangeEvents]);

  const todayDateKey = formatLocalDateKey(new Date());
  const resolvedHabitsDate = habitsSelectedDate > todayDateKey ? todayDateKey : habitsSelectedDate;
  const hourlyDaySeries = useMemo<HourlyDaySeries | null>(() => {
    if (activeSubTab !== 'habits') return null;
    const cacheKey = `habits|${userScope}|${resolvedHabitsDate}|${statistics.totalStudySeconds}|${statsVersion}|${userTz}`;
    const cached = statsSubsectionCache.get(cacheKey) as HourlyDaySeries | undefined;
    if (cached) return cached;
    return setBoundedSubsectionCache(
      cacheKey,
      buildHourlyDaySeries(statisticsService.getEvents(), resolvedHabitsDate)
    );
  }, [activeSubTab, userScope, resolvedHabitsDate, statistics.totalStudySeconds, statsVersion, userTz]);

  const rangeCards = useMemo(() => {
    if (activeSubTab !== 'reviews' || !allCards) return [];
    return allCards.filter((card) =>
      card.lastReviewed
        ? isTimestampInDateRange(card.lastReviewed, resolvedRange.startDate, resolvedRange.endDate)
        : false
    );
  }, [activeSubTab, allCards, resolvedRange.startDate, resolvedRange.endDate]);

  const sortedMistakes = useMemo(() => {
    if (activeSubTab !== 'reviews' || !mistakes) return [];
    const resolvedCount = mistakes.reduce((acc, m) => acc + (m.resolved ? 1 : 0), 0);
    const cacheKey = `reviews|${userScope}|${resolvedRange.startDate}|${resolvedRange.endDate}|${mistakes.length}:${resolvedCount}|${userTz}`;
    const cached = statsSubsectionCache.get(cacheKey) as UserMistakeItem[] | undefined;
    if (cached) return cached;
    const filtered = mistakes
      .filter((m) => isTimestampInDateRange(m.lastOccurred, resolvedRange.startDate, resolvedRange.endDate))
      .sort((a, b) => new Date(b.lastOccurred).getTime() - new Date(a.lastOccurred).getTime());
    return setBoundedSubsectionCache(cacheKey, filtered);
  }, [activeSubTab, userScope, mistakes, resolvedRange.startDate, resolvedRange.endDate, userTz]);

  const todayKey = formatLocalDateKey(new Date());

  const calendarDays = useMemo(() => {
    if (activeSubTab !== 'overview') return [];
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();

    let startingDayOfWeek = firstDay.getDay();
    if (startingDayOfWeek === 0) startingDayOfWeek = 7;

    const days: { dateStr: string; dayNum: number; isCurrentMonth: boolean }[] = [];

    for (let i = 1; i < startingDayOfWeek; i++) {
      const prevDate = new Date(year, month, 1 - (startingDayOfWeek - i), 12, 0, 0, 0);
      days.push({
        dateStr: formatLocalDateKey(prevDate),
        dayNum: prevDate.getDate(),
        isCurrentMonth: false
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({
        dateStr: dStr,
        dayNum: d,
        isCurrentMonth: true
      });
    }

    const trailingCount = (7 - (days.length % 7)) % 7;
    for (let t = 1; t <= trailingCount; t++) {
      const nextDate = new Date(year, month + 1, t, 12, 0, 0, 0);
      days.push({
        dateStr: formatLocalDateKey(nextDate),
        dayNum: nextDate.getDate(),
        isCurrentMonth: false
      });
    }

    return days;
  }, [activeSubTab, calendarMonth]);

  const selectedDayDetails = useMemo<SelectedDayDetails | null>(() => {
    if (activeSubTab !== 'overview') return null;
    return buildSelectedDayDetails(
      dailySummaries?.[selectedCalendarDate],
      selectedCalendarDate,
      {
        quizzes: completedQuizzes || [],
        cards: allCards || [],
        mistakes: mistakes || [],
        allEvents: statisticsService.getEvents()
      }
    );
  }, [activeSubTab, dailySummaries, selectedCalendarDate, completedQuizzes, allCards, mistakes, statsVersion]);

  const handleSelectSubTab = useCallback((nextTab: NormalizedStatsSubTab) => {
    startTransition(() => {
      setStatsSubTab(nextTab);
    });
  }, []);

  const handleRequestShowAllStudyTime = useCallback(() => {
    const total = activityLogEntries.length;
    if (total <= TIMELINE_PAGE_SIZE) return;
    if (total < LARGE_HISTORY_WARNING_THRESHOLD) {
      startTransition(() => {
        setVisibleTimelineCounts((prev) => ({
          ...prev,
          study_time: total
        }));
      });
      return;
    }
    setShowAllConfirmCount(total);
  }, [activityLogEntries.length]);

  const handleConfirmShowAllStudyTime = useCallback(() => {
    const total = activityLogEntries.length;
    setShowAllConfirmCount(null);
    startTransition(() => {
      setVisibleTimelineCounts((prev) => ({
        ...prev,
        study_time: total
      }));
    });
  }, [activityLogEntries.length]);

  const handleOpenSection = useCallback((
    section: 'fiszki' | 'quizy' | 'postepy' | 'nauka',
    options?: { deckId?: string; cardId?: string; deckTitle?: string; quizId?: string; planId?: string }
  ) => {
    if (onNavigateToSection) {
      onNavigateToSection(section, options);
    } else if (onNavigateToTab) {
      onNavigateToTab('learning');
    }
  }, [onNavigateToSection, onNavigateToTab]);

  const handleNavigateActivityEntry = useCallback((entry: ActivityLogEntry) => {
    if (entry.navTarget.kind === 'tab') {
      onNavigateToTab?.(entry.navTarget.tab, {
        conversationId: entry.navTarget.conversationId,
        topicHint: entry.navTarget.topicHint,
        timestamp: entry.navTarget.timestamp
      });
    } else {
      handleOpenSection(entry.navTarget.section, {
        deckId: entry.navTarget.deckId,
        cardId: entry.navTarget.cardId,
        deckTitle: entry.navTarget.deckTitle,
        quizId: entry.navTarget.quizId,
        planId: entry.navTarget.planId
      });
    }
  }, [onNavigateToTab, handleOpenSection]);

  return (
    <MotionConfig reducedMotion="user">
    <div className="space-y-6 animate-fadeIn pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center space-x-2">
            <BarChart2 className="w-5 h-5 text-indigo-400" />
            <span>Statystyki i Analiza Nauki</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Prawdziwe metryki aktywności, rozkład czasu, interaktywny kalendarz i szczegółowe raporty modułów.
          </p>
        </div>
      </div>

      {/* Nawigacja 7 zakładek analitycznych + globalny selektor zakresu dat w stylu Apple Liquid Glass */}
      <div className="w-full max-w-full flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4 my-2">
        <StatsSubTabNav activeSubTab={statsSubTab} onSelectTab={handleSelectSubTab} />

        {/* Globalny selektor zakresu dat w stylu Liquid Glass */}
        <div className="max-w-full overflow-x-auto no-scrollbar py-1 px-0.5 flex justify-start sm:justify-center lg:justify-end">
          <div
            role="group"
            aria-label="Globalny zakres dat statystyk"
            className="inline-flex items-center gap-1 p-1.5 rounded-full smoked-liquid-glass liquid-glass-grounded border border-white/15 backdrop-blur-2xl shadow-[0_8px_32px_rgba(0,0,0,0.32),inset_0_1px_1px_rgba(255,255,255,0.16)] min-w-max flex-shrink-0"
          >
            {DATE_RANGE_PRESETS.map((preset) => {
              const isSelected = dateRangePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={isSelected}
                  title={preset.label}
                  onClick={() => setDateRangePreset(preset.id)}
                  className={`h-8 px-2.5 sm:px-3 rounded-full text-[11px] font-semibold transition-all duration-200 cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-white/[0.16] border border-white/25 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.3)]'
                      : 'border border-transparent text-slate-300/80 hover:text-white hover:bg-white/[0.07]'
                  }`}
                >
                  {preset.shortLabel}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={dateRangePreset === 'custom'}
              aria-label="Zakres własny"
              title="Wybierz własny zakres dat"
              onClick={() => setIsCustomRangeModalOpen(true)}
              className={`h-8 px-3 rounded-full text-[11px] font-semibold transition-all duration-200 cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                dateRangePreset === 'custom'
                  ? 'bg-indigo-500/35 border border-indigo-400/55 text-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.28)]'
                  : 'border border-transparent text-slate-300/85 hover:text-white hover:bg-white/[0.07]'
              }`}
            >
              <Calendar className="w-3 h-3 text-indigo-300 shrink-0" />
              <span>
                {dateRangePreset === 'custom' && customDateRange
                  ? `${formatShortDatePl(customDateRange.startDate)}–${formatShortDatePl(customDateRange.endDate)}`
                  : 'Własny'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {isCustomRangeModalOpen && (
        <Suspense fallback={null}>
          <CustomDateRangeModal
            isOpen={isCustomRangeModalOpen}
            initialRange={
              customDateRange || {
                startDate: resolvedRange.startDate,
                endDate: resolvedRange.endDate
              }
            }
            onCancel={() => setIsCustomRangeModalOpen(false)}
            onConfirm={(nextRange) => {
              setCustomDateRange(nextRange);
              setDateRangePreset('custom');
              setIsCustomRangeModalOpen(false);
            }}
          />
        </Suspense>
      )}

      <LiveStudySessionBanner />

      {/* Natychmiastowe przełączanie między podsekcjami bez blokującej animacji exit i bez renderowania ukrytych zakładek */}
      <div key={activeSubTab} className="space-y-6">
          {/* ========================================================
              ZAKŁADKA 1: PRZEGLĄD OGÓLNY (OVERVIEW)
             ======================================================== */}
          {statsSubTab === 'overview' && (
            <div className="space-y-6 animate-fadeIn">
              {/* KAFLE PODSUMOWANIA (STAGE 4) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {/* 1. Łączny czas nauki + Trend aktywności */}
                <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-colors duration-200 hover:border-white/25 hover:bg-white/[0.04] flex flex-col justify-between space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                    <span className="font-semibold flex items-center space-x-1.5 whitespace-nowrap">
                      <Clock className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Łączny czas nauki</span>
                    </span>
                    <span className="text-[10px] font-bold text-indigo-200 px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-400/25 whitespace-nowrap">{resolvedRange.label}</span>
                  </div>
                  <div className="text-2xl font-black text-white">
                    {statisticsService.formatDuration({
                      minutes: statistics.totalStudyMinutes,
                      seconds: statistics.totalStudySeconds
                    })}
                  </div>
                  <div className="space-y-1.5 pt-1 text-[10px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Trend aktywności:</span>
                      {statistics.activityTrendPercent !== null && statistics.activityTrendPercent !== undefined ? (
                        <span
                          className={`font-bold px-2 py-0.5 rounded-full border ${
                            statistics.activityTrendPercent >= 0
                              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-400/25'
                              : 'bg-rose-500/10 text-rose-300 border-rose-400/25'
                          }`}
                        >
                          {statistics.activityTrendPercent >= 0 ? `+${statistics.activityTrendPercent}%` : `${statistics.activityTrendPercent}%`}
                        </span>
                      ) : (
                        <span className="font-medium text-slate-500">Brak danych poprz. okresu</span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-1 pt-1 border-t border-white/10">
                      <div>
                        <span className="text-slate-500 block">Dziś</span>
                        <span className="font-bold text-slate-200">{statistics.todayMinutes}m</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Tydzień</span>
                        <span className="font-bold text-slate-200">{statistics.thisWeekMinutes}m</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Miesiąc</span>
                        <span className="font-bold text-slate-200">{statistics.thisMonthMinutes}m</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Liczba sesji nauki + Średni czas sesji */}
                <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-colors duration-200 hover:border-white/25 hover:bg-white/[0.04] flex flex-col justify-between space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-semibold flex items-center space-x-1.5">
                      <BarChart2 className="w-3.5 h-3.5 text-sky-400" />
                      <span>Liczba sesji nauki</span>
                    </span>
                    <span className="text-[10px] uppercase font-bold text-sky-400">Sesje</span>
                  </div>
                  <div className="text-2xl font-black text-white flex items-baseline space-x-2">
                    <span>{statistics.totalSessionsCount ?? 0}</span>
                    <span className="text-xs font-normal text-slate-400">zarejestrowanych sesji</span>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-white/10 text-[11px]">
                    <span className="text-slate-400">Średni czas sesji:</span>
                    <span className="font-bold text-sky-300 text-xs">
                      {statisticsService.formatDuration({
                        seconds: statistics.averageSessionDurationSeconds,
                        minutes: statistics.averageSessionDurationMinutes
                      })}
                    </span>
                  </div>
                </div>

                {/* 3. Quizy */}
                <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-colors duration-200 hover:border-white/25 hover:bg-white/[0.04] flex flex-col justify-between space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-semibold flex items-center space-x-1.5">
                      <HelpCircle className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Podejścia do quizów</span>
                    </span>
                    <span className="text-[10px] uppercase font-bold text-cyan-400">Quizy</span>
                  </div>
                  <div className="text-2xl font-black text-white flex items-baseline space-x-2">
                    <span>{statistics.quizAttemptsCount ?? statistics.totalQuizzesTaken}</span>
                    <span className="text-xs font-normal text-slate-400">
                      ({statistics.completedQuizzesCount} ukończ.)
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10 text-[10px]">
                    <div>
                      <span className="text-slate-400 block">Ukończenie quizów</span>
                      <span className="font-bold text-cyan-200 text-xs">
                        {statistics.quizCompletionRate !== undefined ? `${statistics.quizCompletionRate}%` : 'Brak danych'}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-400 block">Średni wynik quizów</span>
                      <span
                        className={`font-bold text-xs ${
                          statistics.completedQuizzesCount > 0 && statistics.quizzesAverageScore >= 70
                            ? 'text-emerald-400'
                            : 'text-cyan-300'
                        }`}
                      >
                        {statistics.completedQuizzesCount > 0 ? `${statistics.quizzesAverageScore}%` : 'Brak danych'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 4. Fiszki i Powtórki */}
                <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-colors duration-200 hover:border-white/25 hover:bg-white/[0.04] flex flex-col justify-between space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-semibold flex items-center space-x-1.5">
                      <Layers className="w-3.5 h-3.5 text-purple-400" />
                      <span>Przejrzane fiszki</span>
                    </span>
                    <span className="text-[10px] uppercase font-bold text-purple-400">Fiszki</span>
                  </div>
                  <div className="text-2xl font-black text-white flex items-baseline space-x-2">
                    <span>{statistics.flashcardsReviewedCount}</span>
                    <span className="text-xs font-normal text-slate-400">
                      kart ({statistics.flashcardsMasteredCount} opanow.)
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-white/10 text-[11px]">
                    <span className="text-slate-400">Czas powtórek fiszek:</span>
                    <span className="font-bold text-purple-300 text-xs">
                      {statisticsService.formatDuration({
                        seconds: statistics.flashcardsTotalSeconds,
                        minutes: statistics.flashcardsTotalMinutes
                      })}
                    </span>
                  </div>
                </div>

                {/* 5. Tutor AI */}
                <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-colors duration-200 hover:border-white/25 hover:bg-white/[0.04] flex flex-col justify-between space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-semibold flex items-center space-x-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                      <span>Sesje z Tutorem AI</span>
                    </span>
                    <span className="text-[10px] uppercase font-bold text-amber-400">Tutor AI</span>
                  </div>
                  <div className="text-2xl font-black text-white flex items-baseline space-x-2">
                    <span>{statistics.tutorSessionsCount}</span>
                    <span className="text-xs font-normal text-slate-400">sesji głosowych/live</span>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-white/10 text-[11px]">
                    <span className="text-slate-400">Czas nauki z Tutorem:</span>
                    <span className="font-bold text-amber-300 text-xs">
                      {statisticsService.formatDuration({
                        seconds: statistics.tutorTotalSeconds,
                        minutes: statistics.tutorTotalMinutes
                      })}
                    </span>
                  </div>
                </div>

                {/* 6. Systematyczność tygodniowa */}
                <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-colors duration-200 hover:border-white/25 hover:bg-white/[0.04] flex flex-col justify-between space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-semibold flex items-center space-x-1.5">
                      <Target className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Systematyczność tygodniowa</span>
                    </span>
                    <span className="text-[10px] uppercase font-bold text-emerald-400">Tydzień</span>
                  </div>
                  <div className="text-2xl font-black text-white flex items-baseline space-x-2">
                    <span>{statistics.weeklyConsistencyPercent ?? 0}%</span>
                    <span className="text-xs font-normal text-slate-400">
                      ({statistics.weeklyConsistencyDays ?? 0}/{statistics.weeklyConsistencyTargetDays ?? 7} dni)
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-white/10 text-[11px]">
                    <span className="text-slate-400">Aktywne dni w zakresie:</span>
                    <span className="font-bold text-emerald-300 text-xs">
                      {statistics.activeDaysCount} dni
                    </span>
                  </div>
                </div>
              </div>

              {/* KALENDARZ I SZCZEGÓŁY DNIA */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                {/* Kalendarz aktywności Liquid Glass */}
                <div className="xl:col-span-7 p-5 rounded-3xl smoked-liquid-glass liquid-glass-grounded border border-white/15 shadow-[inset_0_1px_1px_rgba(255,255,255,0.16),0_12px_32px_rgba(0,0,0,0.3)] backdrop-blur-2xl transition-colors duration-300 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <Calendar className="w-4 h-4 text-indigo-400" />
                      <h3 className="text-sm font-bold text-white capitalize">
                        {calendarMonth.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })}
                      </h3>
                    </div>

                    <div className="flex items-center space-x-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1))
                        }
                        className="w-7 h-7 rounded-full smoked-liquid-glass border border-white/12 hover:border-white/30 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer transition-all active:scale-95"
                        title="Poprzedni miesiąc"
                        aria-label="Poprzedni miesiąc"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nowDate = new Date();
                          setCalendarMonth(nowDate);
                          setSelectedCalendarDate(formatLocalDateKey(nowDate));
                        }}
                        className="px-3 py-1 rounded-full smoked-liquid-glass border border-white/12 hover:border-white/30 text-[10px] font-semibold text-slate-200 hover:text-white cursor-pointer transition-all active:scale-95"
                      >
                        Dziś
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1))
                        }
                        className="w-7 h-7 rounded-full smoked-liquid-glass border border-white/12 hover:border-white/30 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer transition-all active:scale-95"
                        title="Następny miesiąc"
                        aria-label="Następny miesiąc"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Dni tygodnia */}
                  <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    <span>Pn</span>
                    <span>Wt</span>
                    <span>Śr</span>
                    <span>Cz</span>
                    <span>Pt</span>
                    <span>So</span>
                    <span>Nd</span>
                  </div>

                  {/* Siatka dni */}
                  <div className="grid grid-cols-7 gap-1.5">
                    {calendarDays.map((day) => {
                      const summary = dailySummaries?.[day.dateStr];
                      const hasActivity = hasDayRecordedActivity(summary);
                      const daySecs =
                        summary?.totalSeconds !== undefined
                          ? summary.totalSeconds
                          : (summary?.totalMinutes || 0) * 60;
                      const dayMins = summary?.totalMinutes || Math.round(daySecs / 60);
                      const isSelected = selectedCalendarDate === day.dateStr;
                      const isToday = todayKey === day.dateStr;

                      let heatBg =
                        'bg-white/[0.025] border-white/10 text-slate-300 hover:bg-white/[0.08] hover:border-white/25';
                      if (hasActivity) {
                        if (dayMins >= 45) {
                          heatBg =
                            'bg-indigo-500/45 border-indigo-400/70 text-white font-bold shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_14px_rgba(99,102,241,0.25)]';
                        } else if (dayMins >= 20) {
                          heatBg =
                            'bg-indigo-500/30 border-indigo-400/50 text-white font-semibold shadow-[inset_0_1px_1px_rgba(255,255,255,0.16)]';
                        } else {
                          heatBg =
                            'bg-indigo-500/18 border-indigo-400/35 text-indigo-100';
                        }
                      } else if (!day.isCurrentMonth) {
                        heatBg = 'bg-white/[0.015] border-white/5 text-slate-500 hover:border-white/15';
                      }

                      return (
                        <button
                          key={day.dateStr}
                          type="button"
                          onClick={() => setSelectedCalendarDate(day.dateStr)}
                          aria-pressed={isSelected}
                          aria-label={day.dateStr}
                          className={`relative p-2 rounded-2xl text-center text-xs transition-all duration-200 border flex flex-col items-center justify-between min-h-[54px] cursor-pointer backdrop-blur-xl ${heatBg} ${
                            isSelected
                              ? 'ring-2 ring-cyan-400 border-cyan-300/70 shadow-[0_0_16px_rgba(34,211,238,0.25)] z-10'
                              : ''
                          } ${isToday && !isSelected ? 'ring-1 ring-amber-400/70' : ''}`}
                        >
                          <div className="w-full flex items-center justify-between">
                            <span className={`text-[11px] leading-none ${!day.isCurrentMonth ? 'opacity-40' : ''}`}>
                              {day.dayNum}
                            </span>
                            {hasActivity && (
                              <span
                                className="w-1.5 h-1.5 rounded-full bg-cyan-300 shadow-[0_0_6px_rgba(103,232,249,0.8)]"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          {hasActivity ? (
                            <span className="text-[9px] font-mono leading-none mt-1 text-indigo-100/95">
                              {dayMins > 0 ? `${dayMins}m` : `${daySecs}s`}
                            </span>
                          ) : (
                            <span className="h-[10px]" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Szczegóły wybranego dnia (kompaktowe kapsułki Liquid Glass — wszystkie metryki zawsze widoczne) */}
                <div className="xl:col-span-5 p-5 rounded-3xl smoked-liquid-glass liquid-glass-grounded border border-white/15 shadow-[inset_0_1px_1px_rgba(255,255,255,0.16),0_12px_32px_rgba(0,0,0,0.3)] backdrop-blur-2xl space-y-3 flex flex-col justify-between">
                  {selectedDayDetails && (() => {
                    const dayDetails = selectedDayDetails;
                    const flashcardTimeLabel = dayDetails.hasFlashcardTime
                      ? statisticsService.formatDuration({ seconds: dayDetails.flashcardTimeSeconds })
                      : dayDetails.flashcardsCount > 0
                        ? 'Brak danych'
                        : '0 min';

                    const dayMetricCapsules: Array<{
                      id: string;
                      label: string;
                      value: string | number;
                      icon: React.ReactNode;
                      accentClass: string;
                      fullWidth?: boolean;
                    }> = [
                      {
                        id: 'total-time',
                        label: 'Łączny czas nauki w dniu',
                        value: statisticsService.formatDuration({ seconds: dayDetails.totalSeconds }),
                        icon: <Clock className="w-3.5 h-3.5 text-indigo-300 shrink-0" />,
                        accentClass: 'border-indigo-400/35 bg-indigo-500/10',
                        fullWidth: true
                      },
                      {
                        id: 'tutor-sessions',
                        label: 'Sesje z Tutorem',
                        value: dayDetails.tutorSessionsCount,
                        icon: <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />,
                        accentClass: 'border-amber-400/25'
                      },
                      {
                        id: 'tutor-time',
                        label: 'Czas nauki z Tutorem',
                        value: statisticsService.formatDuration({ seconds: dayDetails.tutorTimeSeconds }),
                        icon: <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />,
                        accentClass: 'border-amber-400/25'
                      },
                      {
                        id: 'quizzes',
                        label: 'Ukończone quizy',
                        value: dayDetails.quizzesCount,
                        icon: <HelpCircle className="w-3.5 h-3.5 text-cyan-300 shrink-0" />,
                        accentClass: 'border-cyan-400/25'
                      },
                      {
                        id: 'repeated-quizzes',
                        label: 'Powtórzone quizy',
                        value: dayDetails.repeatedQuizzesCount,
                        icon: <RotateCcw className="w-3.5 h-3.5 text-cyan-300 shrink-0" />,
                        accentClass: 'border-cyan-400/25'
                      },
                      {
                        id: 'quiz-time',
                        label: 'Czas ukończenia quizów',
                        value: statisticsService.formatDuration({ seconds: dayDetails.quizTimeSeconds }),
                        icon: <Clock className="w-3.5 h-3.5 text-cyan-300 shrink-0" />,
                        accentClass: 'border-cyan-400/25'
                      },
                      {
                        id: 'quiz-mistakes',
                        label: 'Błędy w quizach',
                        value: dayDetails.quizMistakesCount,
                        icon: <AlertCircle className="w-3.5 h-3.5 text-rose-300 shrink-0" />,
                        accentClass: 'border-rose-400/25'
                      },
                      {
                        id: 'quiz-avg-score',
                        label: 'Średni wynik',
                        value: dayDetails.quizAverageScore !== null ? `${dayDetails.quizAverageScore}%` : 'Brak danych',
                        icon: <Award className="w-3.5 h-3.5 text-emerald-300 shrink-0" />,
                        accentClass: 'border-emerald-400/25'
                      },
                      {
                        id: 'quiz-pass-rate',
                        label: 'Średnia zdawalność quizów',
                        value: dayDetails.quizPassRate !== null ? `${dayDetails.quizPassRate}%` : 'Brak danych',
                        icon: <Target className="w-3.5 h-3.5 text-emerald-300 shrink-0" />,
                        accentClass: 'border-emerald-400/25'
                      },
                      {
                        id: 'flashcards-count',
                        label: 'Powtórzone fiszki',
                        value: dayDetails.flashcardsCount,
                        icon: <Layers className="w-3.5 h-3.5 text-purple-300 shrink-0" />,
                        accentClass: 'border-purple-400/25'
                      },
                      {
                        id: 'flashcards-time',
                        label: 'Czas powtórzeń',
                        value: flashcardTimeLabel,
                        icon: <Clock className="w-3.5 h-3.5 text-purple-300 shrink-0" />,
                        accentClass: 'border-purple-400/25'
                      },
                      {
                        id: 'flashcard-mistakes',
                        label: 'Błędy w fiszkach do opanowania',
                        value: dayDetails.flashcardMistakesToMasterCount,
                        icon: <AlertCircle className="w-3.5 h-3.5 text-amber-300 shrink-0" />,
                        accentClass: 'border-amber-400/25'
                      },
                      {
                        id: 'other-activity',
                        label: 'Inne aktywności',
                        value: dayDetails.otherActivityLabel,
                        icon: <MessageSquare className="w-3.5 h-3.5 text-sky-300 shrink-0" />,
                        accentClass: 'border-sky-400/25'
                      },
                      {
                        id: 'total-mistakes',
                        label: 'Błędy ogółem',
                        value: dayDetails.totalMistakesCount,
                        icon: <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />,
                        accentClass: 'border-rose-400/30'
                      },
                      {
                        id: 'resolved-mistakes',
                        label: 'Poprawione błędy',
                        value: dayDetails.resolvedMistakesCount,
                        icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />,
                        accentClass: 'border-emerald-400/30'
                      }
                    ];

                    return (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2 pb-1">
                          <span className="text-xs font-semibold text-slate-300">Wybrany dzień</span>
                          <span className="px-2.5 py-1 rounded-full smoked-liquid-glass border border-cyan-400/30 text-[11px] font-mono text-cyan-200 capitalize whitespace-nowrap">
                            {parseLocalDateKey(selectedCalendarDate).toLocaleDateString('pl-PL', {
                              weekday: 'short',
                              day: 'numeric',
                              month: 'long'
                            })}
                          </span>
                        </div>

                        {!dayDetails.hasActivity && (
                          <div className="px-3.5 py-2 rounded-full smoked-liquid-glass border border-white/12 bg-white/[0.03] flex items-center gap-2 text-xs text-slate-300">
                            <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>Brak aktywności w tym dniu</span>
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {dayMetricCapsules.map((item) => (
                            <div
                              key={item.id}
                              title={`${item.label}: ${item.value}`}
                              className={`px-3 py-2 rounded-full smoked-liquid-glass bg-white/[0.035] hover:bg-white/[0.06] border ${item.accentClass} ${
                                item.fullWidth ? 'sm:col-span-2 px-3.5' : ''
                              } flex items-center justify-between gap-2 text-[11px] transition-colors duration-200 min-w-0`}
                            >
                              <span className="flex items-center gap-1.5 text-slate-200 min-w-0">
                                {item.icon}
                                <span className="truncate">{item.label}</span>
                              </span>
                              <span className="font-bold text-white shrink-0 font-mono text-[11px]">
                                {item.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* ========================================================
              ZAKŁADKA 2: FISZKI I POWTÓRKI (FLASHCARDS DRILLDOWN — STAGE 5)
             ======================================================== */}
          {statsSubTab === 'flashcards' && (() => {
            const tutorFlashcardsCount = flashcardTimelineEntries.filter((e) => e.isTutorLive).length;

            return (
              <div className="space-y-6 animate-fadeIn">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Przejrzane fiszki</span>
                    <div className="text-2xl font-black text-purple-300">{statistics.flashcardsReviewedCount}</div>
                    <span className="text-[11px] text-slate-500">Rzeczywiste przejścia kart</span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Opanowane pojęcia</span>
                    <div className="text-2xl font-black text-emerald-400">{statistics.flashcardsMasteredCount}</div>
                    <span className="text-[11px] text-slate-500">
                      Skuteczność:{' '}
                      {statistics.flashcardsReviewedCount > 0
                        ? `${Math.min(100, Math.round((statistics.flashcardsMasteredCount / statistics.flashcardsReviewedCount) * 100))}%`
                        : 'Brak danych'}
                    </span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Czas powtórek fiszek</span>
                    <div className="text-2xl font-black text-cyan-300">
                      {statisticsService.formatDuration({
                        seconds: statistics.flashcardsTotalSeconds,
                        minutes: statistics.flashcardsTotalMinutes
                      })}
                    </div>
                    <span className="text-[11px] text-slate-500">Czas sesji fiszek w zakresie</span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Powtórki z Tutorem</span>
                    <div className="text-2xl font-black text-amber-300">{tutorFlashcardsCount}</div>
                    <span className="text-[11px] text-slate-500">Fiszki w trakcie sesji Tutora</span>
                  </div>
                </div>

                {/* Przezroczysta oś czasu powtórek fiszek bez wewnętrznego scrollbara i zagnieżdżonych marginesów */}
                <div className="space-y-4">
                  <TimelineStickyHeader
                    placement={stickyHeaderPlacement}
                    icon={<Layers className="w-3.5 h-3.5 text-purple-400 shrink-0" />}
                    title="Oś czasu powtórek fiszek"
                    count={flashcardTimelineEntries.length}
                    countClassName="text-purple-200"
                    actionLabel="Otwórz fiszki →"
                    onAction={() => handleOpenSection('fiszki')}
                    actionClassName="bg-purple-500/20 hover:bg-purple-500/35 border-purple-300/35 hover:border-purple-200/55 text-purple-100"
                  />

                  {flashcardTimelineEntries.length === 0 ? (
                    <div className="py-10 text-center space-y-3">
                      <Layers className="w-10 h-10 text-slate-600 mx-auto" />
                      <p className="text-sm text-slate-300 font-medium">Brak zarejestrowanych powtórek fiszek w tym zakresie</p>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        Przejdź do sekcji Fiszki i rozpocznij powtórkę dowolnej talii, aby zobaczyć historię dat, czasu sesji i typu powtórki.
                      </p>
                      <button
                        type="button"
                        onClick={() => handleOpenSection('fiszki')}
                        className="px-5 py-2.5 rounded-full smoked-liquid-glass bg-purple-500/20 hover:bg-purple-500/35 text-purple-100 text-xs font-semibold shadow-lg shadow-purple-950/40 border border-purple-400/35 transition-all duration-300 hover:border-white/25 active:scale-95 cursor-pointer"
                      >
                        Rozpocznij powtórkę fiszek
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="relative">
                        {flashcardTimelineEntries
                          .slice(0, getVisibleTimelineCount('flashcards'))
                          .map((entry, idx, arr) => (
                        <TimelineItemRow
                          key={entry.id}
                          isFirst={idx === 0}
                          isLast={idx === arr.length - 1}
                          dotClassName={
                            entry.isSessionSummary
                              ? 'bg-purple-400 border-purple-200/80 shadow-[0_0_8px_rgba(192,132,252,0.55)]'
                              : entry.isMastered
                              ? 'bg-emerald-400 border-emerald-200/70'
                              : 'bg-indigo-400 border-indigo-200/70'
                          }
                          lineClassName="bg-gradient-to-b from-purple-400/75 via-indigo-400/70 to-purple-400/75"
                        >
                          <div className="px-3.5 py-1.5 sm:py-2 rounded-[20px] sm:rounded-full timeline-event-capsule flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-7 h-7 rounded-full bg-purple-500/15 text-purple-300 flex items-center justify-center shrink-0 border border-purple-400/20">
                                <Layers className="w-3.5 h-3.5" />
                              </div>
                              <div className="min-w-0 space-y-0.5">
                                <div className="font-semibold text-white flex flex-wrap items-center gap-1.5">
                                  <span className="truncate">{entry.deckLabel}</span>
                                  <span className="text-[10px] font-medium text-purple-200/85 px-2 py-0.5 rounded-full bg-purple-500/10 border border-purple-400/20">
                                    {entry.subjectLabel}
                                  </span>
                                  {entry.isTutorLive && (
                                    <span className="text-[10px] font-medium text-amber-200 px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-400/25">
                                      Sesja Tutora Live
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span className="font-mono text-slate-300">{entry.dateLabel}</span>
                                  <span>•</span>
                                  <span className="font-mono text-slate-300">{entry.timeLabel}</span>
                                  <span>•</span>
                                  <span>
                                    Czas sesji:{' '}
                                    <strong className="text-slate-200 font-semibold">
                                      {entry.hasDuration
                                        ? statisticsService.formatDuration({ seconds: entry.durationSeconds })
                                        : 'Karta pojedyncza'}
                                    </strong>
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0 justify-end">
                              <span
                                className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                                  entry.isSessionSummary
                                    ? 'bg-purple-500/15 text-purple-200 border-purple-400/30'
                                    : entry.isMastered
                                    ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                                    : 'bg-indigo-500/10 text-indigo-300 border-indigo-500/25'
                                }`}
                              >
                                {entry.reviewTypeLabel}
                              </span>

                              {(entry.deckId || entry.cardId || entry.deckTitle) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenSection('fiszki', {
                                      deckId: entry.deckId,
                                      cardId: entry.cardId,
                                      deckTitle: entry.deckTitle
                                    })
                                  }
                                  className="px-2.5 py-1 rounded-full backdrop-blur-md bg-white/[0.06] hover:bg-purple-500/25 border border-white/15 hover:border-purple-300/40 text-[10px] font-semibold text-purple-200 hover:text-white transition-all duration-200 cursor-pointer"
                                >
                                  Otwórz talię →
                                </button>
                              )}
                            </div>
                          </div>
                        </TimelineItemRow>
                        ))}
                      </div>
                      <TimelineLoadMoreButton
                        visibleCount={getVisibleTimelineCount('flashcards')}
                        totalCount={flashcardTimelineEntries.length}
                        onShowMore={() => handleShowMoreTimeline('flashcards')}
                        onCollapse={() => handleCollapseTimeline('flashcards')}
                      />
                    </>
                  )}
                </div>
              </div>
            );
          })()}

          {/* ========================================================
              ZAKŁADKA 3: POWTÓRKI I BŁĘDY (REVIEWS DRILLDOWN — STAGE 6)
             ======================================================== */}
          {statsSubTab === 'reviews' && (() => {
            return (
              <div className="space-y-6 animate-fadeIn">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Karty do powtórzenia</span>
                    <div className="text-2xl font-black text-amber-300">
                      {rangeCards.filter((c) => c.status !== 'mastered').length}
                    </div>
                    <span className="text-[11px] text-slate-500">Wymaga odświeżenia</span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Zarejestrowane błędy</span>
                    <div className="text-2xl font-black text-rose-400">{sortedMistakes.length}</div>
                    <span className="text-[11px] text-slate-500">Do przepracowania</span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Skuteczność powtórek</span>
                    <div className="text-2xl font-black text-emerald-400">
                      {statistics.flashcardsReviewedCount > 0
                        ? `${Math.min(100, Math.round((statistics.flashcardsMasteredCount / statistics.flashcardsReviewedCount) * 100))}%`
                        : 'Brak danych'}
                    </div>
                    <span className="text-[11px] text-slate-500">Wskaźnik przyswojenia</span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Nawracające błędy</span>
                    <div className="text-2xl font-black text-purple-300">
                      {sortedMistakes.filter((m) => (m.frequency || 1) > 1).length}
                    </div>
                    <span className="text-[11px] text-slate-500">Wielokrotnie błędne</span>
                  </div>
                </div>

                {/* Przezroczysta historia powtórek i błędów bez wewnętrznego scrollbara i zagnieżdżonych marginesów */}
                <div className="space-y-4">
                  <TimelineStickyHeader
                    placement={stickyHeaderPlacement}
                    icon={<Target className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                    title="Analiza powtórek i zagadnień do utrwalenia"
                    count={sortedMistakes.length}
                    countClassName="text-amber-200"
                    actionLabel="Przejdź do Postępów i Błędów →"
                    onAction={() => handleOpenSection('postepy')}
                    actionClassName="bg-amber-500/20 hover:bg-amber-500/35 border-amber-300/35 hover:border-amber-200/55 text-amber-100"
                  />

                  {sortedMistakes.length === 0 ? (
                    <div className="py-10 text-center space-y-3">
                      <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
                      <p className="text-sm text-slate-300 font-medium">Brak trudnych zagadnień do powtórki</p>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        Wszystkie Twoje odpowiedzi w quizach i fiszkach w wybranym okresie były poprawne. Świetna robota!
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="relative">
                        {sortedMistakes
                          .slice(0, getVisibleTimelineCount('reviews'))
                          .map((m, idx, arr) => (
                        <TimelineItemRow
                          key={m.id}
                          isFirst={idx === 0}
                          isLast={idx === arr.length - 1}
                          dotClassName={
                            m.resolved
                              ? 'bg-emerald-400 border-emerald-200/75'
                              : 'bg-rose-400 border-rose-200/75 shadow-[0_0_8px_rgba(251,113,133,0.45)]'
                          }
                          lineClassName="bg-gradient-to-b from-amber-400/75 via-rose-400/70 to-amber-400/75"
                        >
                          <div className="px-3.5 py-1.5 sm:py-2 rounded-[20px] sm:rounded-full timeline-event-capsule flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                            <div className="min-w-0 space-y-0.5">
                              <div className="font-semibold text-white truncate">
                                {m.mistakeDescription || m.topic}
                              </div>
                              <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span>
                                  Przedmiot: <span className="text-indigo-300 font-medium">{m.subject}</span>
                                </span>
                                <span>•</span>
                                <span>
                                  Temat: <span className="text-cyan-300">{m.topic}</span>
                                </span>
                                {m.lastOccurred && (
                                  <>
                                    <span>•</span>
                                    <span className="font-mono text-slate-300">
                                      {new Date(m.lastOccurred).toLocaleString('pl-PL', {
                                        timeZone: userTz,
                                        day: '2-digit',
                                        month: 'short',
                                        hour: '2-digit',
                                        minute: '2-digit'
                                      })}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 shrink-0 justify-end">
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-500/10 border border-rose-500/30 text-rose-300">
                                Błędów: {m.frequency || 1}
                              </span>
                              <span
                                className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                                  m.resolved
                                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                    : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                                }`}
                              >
                                {m.resolved ? 'Poprawiony' : 'Do utrwalenia'}
                              </span>
                            </div>
                          </div>
                        </TimelineItemRow>
                        ))}
                      </div>
                      <TimelineLoadMoreButton
                        visibleCount={getVisibleTimelineCount('reviews')}
                        totalCount={sortedMistakes.length}
                        onShowMore={() => handleShowMoreTimeline('reviews')}
                        onCollapse={() => handleCollapseTimeline('reviews')}
                      />
                    </>
                  )}
                </div>
              </div>
            );
          })()}

          {/* ========================================================
              ZAKŁADKA 4: QUIZY I WYNIKI (QUIZZES DRILLDOWN — STAGE 6)
             ======================================================== */}
          {statsSubTab === 'quizzes' && (() => {
            return (
              <div className="space-y-6 animate-fadeIn">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Ukończone quizy</span>
                    <div className="text-2xl font-black text-cyan-300">{statistics.completedQuizzesCount}</div>
                    <span className="text-[11px] text-slate-500">
                      Podejścia: {statistics.quizAttemptsCount ?? statistics.totalQuizzesTaken}
                      {statistics.quizCompletionRate !== undefined ? ` (${statistics.quizCompletionRate}%)` : ''}
                    </span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Średni wynik</span>
                    <div
                      className={`text-2xl font-black ${
                        statistics.quizzesAverageScore >= 70 ? 'text-emerald-400' : 'text-cyan-300'
                      }`}
                    >
                      {statistics.completedQuizzesCount > 0 ? `${statistics.quizzesAverageScore}%` : 'Brak danych'}
                    </div>
                    <span className="text-[11px] text-slate-500">Średnia ze wszystkich podejść</span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Zaliczone quizy (≥70%)</span>
                    <div className="text-2xl font-black text-emerald-400">
                      {qEvents.filter((e) => typeof e.score === 'number' && e.score >= 70).length}
                    </div>
                    <span className="text-[11px] text-slate-500">Próg zaliczenia osiągnięty</span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Quizy w sesji Tutora</span>
                    <div className="text-2xl font-black text-amber-300">
                      {qEvents.filter((e) => e.linkedTutorSessionId).length}
                    </div>
                    <span className="text-[11px] text-slate-500">Wygenerowane z rozmowy</span>
                  </div>
                </div>

                {/* Przezroczysta historia quizów bez wewnętrznego scrollbara i zagnieżdżonych marginesów */}
                <div className="space-y-4">
                  <TimelineStickyHeader
                    placement={stickyHeaderPlacement}
                    icon={<HelpCircle className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                    title="Historia rozwiązanych quizów"
                    count={qEvents.length}
                    countClassName="text-cyan-200"
                    actionLabel="Otwórz Quizy →"
                    onAction={() => handleOpenSection('quizy')}
                    actionClassName="bg-cyan-500/20 hover:bg-cyan-500/35 border-cyan-300/35 hover:border-cyan-200/55 text-cyan-100"
                  />

                  {qEvents.length === 0 ? (
                    <div className="py-10 text-center space-y-3">
                      <HelpCircle className="w-10 h-10 text-slate-600 mx-auto" />
                      <p className="text-sm text-slate-300 font-medium">Brak rozwiązanych quizów w tym zakresie</p>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        Rozwiąż quiz z dowolnego tematu lub poproś Tutora AI o quiz w trakcie sesji.
                      </p>
                      <button
                        type="button"
                        onClick={() => handleOpenSection('quizy')}
                        className="px-5 py-2.5 rounded-full smoked-liquid-glass bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-100 text-xs font-semibold shadow-lg shadow-cyan-950/40 border border-cyan-400/35 transition-all duration-300 hover:border-white/25 active:scale-95 cursor-pointer"
                      >
                        Rozwiąż swój pierwszy quiz
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="relative">
                        {qEvents
                          .slice(0, getVisibleTimelineCount('quizzes'))
                          .map((ev, idx, arr) => {
                        const quizDurationLabel = statisticsService.formatDuration({
                          seconds: ev.durationSeconds,
                          minutes: ev.durationMinutes
                        });
                        const passed = (ev.score || 0) >= 70;
                        return (
                          <TimelineItemRow
                            key={ev.id}
                            isFirst={idx === 0}
                            isLast={idx === arr.length - 1}
                            dotClassName={
                              passed
                                ? 'bg-emerald-400 border-emerald-200/80 shadow-[0_0_8px_rgba(52,211,153,0.45)]'
                                : 'bg-cyan-400 border-cyan-200/80'
                            }
                            lineClassName="bg-gradient-to-b from-cyan-400/75 via-emerald-400/70 to-cyan-400/75"
                          >
                            <div className="px-3.5 py-1.5 sm:py-2 rounded-[20px] sm:rounded-full timeline-event-capsule flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                  className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-[11px] shrink-0 border ${
                                    passed
                                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25'
                                      : 'bg-cyan-500/15 text-cyan-300 border-cyan-400/25'
                                  }`}
                                >
                                  {ev.score !== undefined ? `${ev.score}%` : '—'}
                                </div>
                                <div className="min-w-0 space-y-0.5">
                                  <div className="font-semibold text-white flex flex-wrap items-center gap-1.5">
                                    <span className="truncate">{ev.topic || ev.subject || 'Quiz sprawdzający'}</span>
                                    {ev.subject && ev.topic && (
                                      <span className="text-[10px] font-medium text-cyan-200/85 px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-400/20">
                                        {ev.subject}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <span className="font-mono text-slate-300">
                                      {new Date(ev.timestamp).toLocaleString('pl-PL', {
                                        timeZone: userTz,
                                        day: '2-digit',
                                        month: 'short',
                                        year: 'numeric',
                                        hour: '2-digit',
                                        minute: '2-digit'
                                      })}
                                    </span>
                                    <span>•</span>
                                    <span>{ev.linkedTutorSessionId ? 'Tutor Maya' : 'Moduł Quizy'}</span>
                                    {(ev.durationSeconds || ev.durationMinutes) ? (
                                      <>
                                        <span>•</span>
                                        <span>
                                          Czas: <strong className="text-slate-200 font-semibold">{quizDurationLabel}</strong>
                                        </span>
                                      </>
                                    ) : null}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0 justify-end">
                                <span
                                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                                    passed
                                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                      : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                                  }`}
                                >
                                  {passed ? 'Zaliczony' : 'Do powtórzenia'}
                                </span>
                                {ev.details?.quizId && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenSection('quizy', { quizId: ev.details?.quizId })}
                                    className="px-2.5 py-1 rounded-full backdrop-blur-md bg-white/[0.06] hover:bg-cyan-500/25 border border-white/15 hover:border-cyan-300/40 text-[10px] font-semibold text-cyan-200 hover:text-white transition-all duration-200 cursor-pointer"
                                  >
                                    Otwórz quiz →
                                  </button>
                                )}
                              </div>
                            </div>
                          </TimelineItemRow>
                        );
                        })}
                      </div>
                      <TimelineLoadMoreButton
                        visibleCount={getVisibleTimelineCount('quizzes')}
                        totalCount={qEvents.length}
                        onShowMore={() => handleShowMoreTimeline('quizzes')}
                        onCollapse={() => handleCollapseTimeline('quizzes')}
                      />
                    </>
                  )}
                </div>
              </div>
            );
          })()}

          {/* ========================================================
              ZAKŁADKA 5: TUTOR AI LIVE (TUTOR DRILLDOWN — STAGE 6)
             ======================================================== */}
          {(statsSubTab === 'tutor' || statsSubTab === 'tutorials') && (() => {
            return (
              <div className="space-y-6 animate-fadeIn">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Ukończone sesje Tutora</span>
                    <div className="text-2xl font-black text-amber-300">{statistics.tutorSessionsCount}</div>
                    <span className="text-[11px] text-slate-500">Sesje edukacyjne na żywo</span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Łączny czas z Tutorem</span>
                    <div className="text-2xl font-black text-indigo-300">
                      {statisticsService.formatDuration({
                        seconds: statistics.tutorTotalSeconds,
                        minutes: statistics.tutorTotalMinutes
                      })}
                    </div>
                    <span className="text-[11px] text-slate-500">Czas rzeczywistych rozmów</span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Średni czas sesji</span>
                    <div className="text-2xl font-black text-cyan-300">
                      {statisticsService.formatDuration({
                        seconds: statistics.averageSessionDurationSeconds,
                        minutes: statistics.averageSessionDurationMinutes
                      })}
                    </div>
                    <span className="text-[11px] text-slate-500">Przeciętny czas pojedynczej sesji</span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] backdrop-blur-2xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Quizy z kontekstu rozmowy</span>
                    <div className="text-2xl font-black text-emerald-400">
                      {rangeEvents.filter((e) => e.type === 'quiz' && e.linkedTutorSessionId).length}
                    </div>
                    <span className="text-[11px] text-slate-500">Quizy uruchomione w Tutorze</span>
                  </div>
                </div>

                {/* Przezroczysta historia sesji Tutora bez wewnętrznego scrollbara i zagnieżdżonych marginesów */}
                <div className="space-y-4">
                  <TimelineStickyHeader
                    placement={stickyHeaderPlacement}
                    icon={<Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                    title="Historia sesji z Tutorem AI"
                    count={tutorEvs.length}
                    countClassName="text-amber-200"
                    actionLabel="Przejdź do Tutora →"
                    onAction={() => onNavigateToTab?.('tutor')}
                    actionClassName="bg-amber-500/20 hover:bg-amber-500/35 border-amber-300/35 hover:border-amber-200/55 text-amber-100"
                  />

                  {tutorEvs.length === 0 ? (
                    <div className="py-10 text-center space-y-3">
                      <Sparkles className="w-10 h-10 text-slate-600 mx-auto" />
                      <p className="text-sm text-slate-300 font-medium">Brak historii sesji z Tutorem w tym zakresie</p>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        Porozmawiaj z Tutorem na dowolny temat edukacyjny. Po zakończeniu sesji statystyki pojawią się tutaj.
                      </p>
                      <button
                        type="button"
                        onClick={() => onNavigateToTab?.('tutor')}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full smoked-liquid-glass bg-amber-500/20 hover:bg-amber-500/35 text-amber-100 text-xs font-semibold shadow-lg shadow-amber-950/40 border border-amber-400/35 transition-all duration-300 hover:border-white/25 active:scale-95 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                        <span>Uruchom Tutor Maya</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="relative">
                        {tutorEvs
                          .slice(0, getVisibleTimelineCount('tutor'))
                          .map((ev, idx, arr) => {
                        const tutorDurLabel = statisticsService.formatDuration({
                          seconds: ev.durationSeconds,
                          minutes: ev.durationMinutes
                        });
                        return (
                          <TimelineItemRow
                            key={ev.id}
                            isFirst={idx === 0}
                            isLast={idx === arr.length - 1}
                            dotClassName="bg-amber-400 border-amber-200/80 shadow-[0_0_8px_rgba(251,191,36,0.45)]"
                            lineClassName="bg-gradient-to-b from-amber-400/75 via-indigo-400/70 to-amber-400/75"
                          >
                            <div className="px-3.5 py-1.5 sm:py-2 rounded-[20px] sm:rounded-full timeline-event-capsule flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-7 h-7 rounded-full bg-amber-500/15 text-amber-300 flex items-center justify-center shrink-0 border border-amber-400/20">
                                  <Sparkles className="w-3.5 h-3.5" />
                                </div>
                                <div className="min-w-0 space-y-0.5">
                                  <div className="font-semibold text-white truncate">
                                    {ev.topic || ev.subject || 'Sesja z Tutorem'}
                                  </div>
                                  <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <span className="font-mono text-slate-300">
                                      {new Date(ev.timestamp).toLocaleString('pl-PL', {
                                        timeZone: userTz,
                                        day: '2-digit',
                                        month: 'short',
                                        year: 'numeric',
                                        hour: '2-digit',
                                        minute: '2-digit'
                                      })}
                                    </span>
                                    {ev.subject && (
                                      <>
                                        <span>•</span>
                                        <span>Przedmiot: <span className="text-amber-200/90">{ev.subject}</span></span>
                                      </>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0 justify-end">
                                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/10 border border-amber-500/30 text-amber-300 font-mono">
                                  {tutorDurLabel}
                                </span>
                                {(ev.linkedTutorSessionId || ev.details?.sessionId) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onNavigateToTab?.('tutor', {
                                        conversationId: ev.linkedTutorSessionId || ev.details?.sessionId,
                                        topicHint: ev.topic || ev.subject,
                                        timestamp: ev.timestamp
                                      })
                                    }
                                    className="px-2.5 py-1 rounded-full backdrop-blur-md bg-white/[0.06] hover:bg-amber-500/25 border border-white/15 hover:border-amber-300/40 text-[10px] font-semibold text-amber-200 hover:text-white transition-all duration-200 cursor-pointer"
                                  >
                                    Otwórz sesję →
                                  </button>
                                )}
                              </div>
                            </div>
                          </TimelineItemRow>
                        );
                        })}
                      </div>
                      <TimelineLoadMoreButton
                        visibleCount={getVisibleTimelineCount('tutor')}
                        totalCount={tutorEvs.length}
                        onShowMore={() => handleShowMoreTimeline('tutor')}
                        onCollapse={() => handleCollapseTimeline('tutor')}
                      />
                    </>
                  )}
                </div>
              </div>
            );
          })()}

          {/* ========================================================
              ZAKŁADKA 6: CZAS NAUKI (STUDY TIME DRILLDOWN — STAGE 7)
             ======================================================== */}
          {(statsSubTab === 'learning' || statsSubTab === 'study_time') && (() => {
            const moduleRows = [
              {
                key: 'tutor',
                label: 'Tutor Maya AI',
                seconds: studyTimeBreakdown.tutorSeconds,
                barClass: 'from-amber-400 to-orange-400',
                badgeClass: 'text-amber-300'
              },
              {
                key: 'quiz',
                label: 'Quizy',
                seconds: studyTimeBreakdown.quizSeconds,
                barClass: 'from-cyan-400 to-sky-500',
                badgeClass: 'text-cyan-300'
              },
              {
                key: 'flashcards',
                label: 'Fiszki i powtórki',
                seconds: studyTimeBreakdown.flashcardsSeconds,
                barClass: 'from-purple-400 to-fuchsia-500',
                badgeClass: 'text-purple-300'
              },
              {
                key: 'chat',
                label: 'Czat edukacyjny',
                seconds: studyTimeBreakdown.chatSeconds,
                barClass: 'from-indigo-400 to-blue-500',
                badgeClass: 'text-indigo-300'
              },
              {
                key: 'other',
                label: 'Ćwiczenia i inne',
                seconds: studyTimeBreakdown.otherSeconds,
                barClass: 'from-emerald-400 to-teal-500',
                badgeClass: 'text-emerald-300'
              }
            ];

            return (
              <div className="space-y-6 animate-fadeIn">
                {/* Główne metryki czasu nauki */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Łączny czas nauki</span>
                    <div className="text-2xl font-black text-indigo-300">
                      {statisticsService.formatDuration({
                        minutes: statistics.totalStudyMinutes,
                        seconds: statistics.totalStudySeconds
                      })}
                    </div>
                    <span className="text-[11px] text-slate-500">
                      W wybranym zakresie • {statistics.totalSessionsCount || 0} sesji
                    </span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Bieżący tydzień (Pon–dziś)</span>
                    <div className="text-2xl font-black text-cyan-300">
                      {statisticsService.formatDuration({
                        seconds: statistics.thisWeekSeconds,
                        minutes: statistics.thisWeekMinutes
                      })}
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Od poniedziałku • {statistics.weeklyConsistencyDays ?? 0}/7 aktywnych dni
                    </span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Bieżący miesiąc</span>
                    <div className="text-2xl font-black text-purple-300">
                      {statisticsService.formatDuration({
                        seconds: statistics.thisMonthSeconds,
                        minutes: statistics.thisMonthMinutes
                      })}
                    </div>
                    <span className="text-[11px] text-slate-500">Suma od 1. dnia miesiąca</span>
                  </div>

                  <div className="p-4 rounded-2xl smoked-liquid-glass border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                    <span className="text-xs text-slate-400 font-medium">Średni czas sesji</span>
                    <div className="text-2xl font-black text-emerald-300">
                      {statisticsService.formatDuration({
                        seconds: statistics.averageSessionDurationSeconds,
                        minutes: statistics.averageSessionDurationMinutes
                      })}
                    </div>
                    <span className="text-[11px] text-slate-500">Wyłącznie rzeczywiste sesje (&gt;0s)</span>
                  </div>
                </div>

                {/* Dodatkowe wspierane metryki na bazie realnych rekordów */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="px-4 py-3 rounded-2xl smoked-liquid-glass border border-white/10 space-y-0.5">
                    <span className="text-[11px] text-slate-400 font-medium">Czas nauki dziś</span>
                    <div className="text-lg font-bold text-white font-mono">
                      {statisticsService.formatDuration({
                        seconds: statistics.todaySeconds,
                        minutes: statistics.todayMinutes
                      })}
                    </div>
                  </div>

                  <div className="px-4 py-3 rounded-2xl smoked-liquid-glass border border-white/10 space-y-0.5">
                    <span className="text-[11px] text-slate-400 font-medium">Średnio w aktywny dzień</span>
                    <div className="text-lg font-bold text-cyan-200 font-mono">
                      {statisticsService.formatDuration({
                        seconds: statistics.averageDailyStudySeconds || 0
                      })}
                    </div>
                  </div>

                  <div className="px-4 py-3 rounded-2xl smoked-liquid-glass border border-white/10 space-y-0.5">
                    <span className="text-[11px] text-slate-400 font-medium">Najdłuższa sesja</span>
                    <div className="text-lg font-bold text-amber-200 font-mono">
                      {(statistics.longestSessionSeconds || 0) > 0
                        ? statisticsService.formatDuration({ seconds: statistics.longestSessionSeconds })
                        : 'Brak sesji'}
                    </div>
                  </div>

                  <div className="px-4 py-3 rounded-2xl smoked-liquid-glass border border-white/10 space-y-0.5">
                    <span className="text-[11px] text-slate-400 font-medium">Plany nauki</span>
                    <div className="text-lg font-bold text-emerald-300">
                      {studyPlanComparison.completedPlansCount} ukończ. • {studyPlanComparison.activePlansCount} aktyw.
                    </div>
                  </div>
                </div>

                {/* Rozkład czasu według modułów */}
                <div className="p-5 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Clock className="w-4 h-4 text-cyan-400" />
                      <span>Rozkład czasu nauki według modułów</span>
                    </h3>
                    <span className="text-[11px] text-slate-400 font-mono">
                      Łącznie: {statisticsService.formatDuration({ seconds: studyTimeBreakdown.totalSeconds })}
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {moduleRows.map((row) => {
                      const pct =
                        studyTimeBreakdown.totalSeconds > 0
                          ? Math.round((row.seconds / studyTimeBreakdown.totalSeconds) * 100)
                          : 0;
                      return (
                        <div key={row.key} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-200 font-medium">{row.label}</span>
                            <span className={`font-mono font-semibold ${row.badgeClass}`}>
                              {statisticsService.formatDuration({ seconds: row.seconds })} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden border border-white/10">
                            <div
                              className={`h-full rounded-full bg-gradient-to-r ${row.barClass} transition-all duration-500`}
                              style={{ width: `${Math.max(row.seconds > 0 ? 3 : 0, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Porównanie planowanego i rzeczywistego czasu planu nauki w kapsułkach Liquid Glass */}
                <div className="p-5 rounded-3xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-white flex items-center gap-2">
                        <Target className="w-4 h-4 text-emerald-400" />
                        <span>Porównanie planowanego i rzeczywistego czasu planu nauki</span>
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        Zestawienie szacowanego czasu etapów planu z rzeczywistymi sesjami powiązanymi z planem.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-3 py-1.5 rounded-full smoked-liquid-glass bg-white/[0.04] border border-white/12 text-[11px] text-slate-300 flex items-center gap-1.5">
                        {!syncStatus.isAuthenticated ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>{`Zweryfikowano lokalnie (${rangeEvents.length} zdarzeń)`}</span>
                          </>
                        ) : syncStatus.syncState === 'synced' && syncStatus.lastSyncedAt && syncStatus.pendingCount === 0 ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>{`Zweryfikowano z serwerem (${syncStatus.verifiedEventsCount} zdarzeń)`}</span>
                          </>
                        ) : syncStatus.syncState === 'offline' ? (
                          <>
                            <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" aria-hidden="true" />
                            <span>
                              {syncStatus.pendingCount > 0
                                ? `Offline — oczekujące zmiany lokalne (${syncStatus.pendingCount})`
                                : 'Offline — dane z pamięci podręcznej'}
                            </span>
                          </>
                        ) : syncStatus.syncState === 'revoked' ? (
                          <>
                            <span className="w-2 h-2 rounded-full bg-rose-400 shrink-0" aria-hidden="true" />
                            <span>Sesja urządzenia wygasła lub została cofnięta</span>
                          </>
                        ) : syncStatus.syncState === 'error' ? (
                          <>
                            <span className="w-2 h-2 rounded-full bg-rose-400 shrink-0" aria-hidden="true" />
                            <span>
                              {syncStatus.pendingCount > 0
                                ? `Błąd synchronizacji (${syncStatus.pendingCount} oczekujących)`
                                : 'Błąd połączenia z serwerem'}
                            </span>
                          </>
                        ) : syncStatus.pendingCount > 0 || syncStatus.syncState === 'pending' || syncStatus.syncState === 'syncing' ? (
                          <>
                            <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse shrink-0" aria-hidden="true" />
                            <span>
                              {syncStatus.syncState === 'syncing'
                                ? `Synchronizowanie z serwerem${syncStatus.pendingCount > 0 ? ` (${syncStatus.pendingCount})` : '...'}`
                                : `Oczekiwanie na potwierdzenie serwera (${syncStatus.pendingCount})`}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" aria-hidden="true" />
                            <span>Łączenie z synchronizacją konta...</span>
                          </>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleOpenSection('nauka')}
                        className="px-3.5 py-1.5 rounded-full smoked-liquid-glass bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/35 text-xs font-semibold text-emerald-100 hover:text-white transition-all cursor-pointer active:scale-95"
                      >
                        Otwórz Plany nauki →
                      </button>
                    </div>
                  </div>

                  {studyPlanComparison.totalPlansCount === 0 ? (
                    <div className="py-6 text-center space-y-2 border border-dashed border-white/10 rounded-2xl bg-white/[0.02]">
                      <p className="text-xs font-medium text-slate-300">Brak utworzonych planów nauki</p>
                      <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                        Utwórz plan nauki w module Nauka, aby porównywać zaplanowany czas etapów z rzeczywistym czasem nauki.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="px-3.5 py-2 rounded-full smoked-liquid-glass bg-white/[0.04] border border-white/15 inline-flex items-center gap-2 text-xs">
                          <span className="text-slate-400">Plan łączny:</span>
                          <span className="font-bold text-white font-mono">
                            {statisticsService.formatDuration({ minutes: studyPlanComparison.totalPlannedMinutes })}
                          </span>
                        </div>
                        <div className="px-3.5 py-2 rounded-full smoked-liquid-glass bg-indigo-500/10 border border-indigo-400/25 inline-flex items-center gap-2 text-xs">
                          <span className="text-slate-300">Ukończone etapy (plan):</span>
                          <span className="font-bold text-indigo-200 font-mono">
                            {statisticsService.formatDuration({ minutes: studyPlanComparison.completedPlannedMinutes })}
                          </span>
                        </div>
                        <div className="px-3.5 py-2 rounded-full smoked-liquid-glass bg-emerald-500/10 border border-emerald-400/25 inline-flex items-center gap-2 text-xs">
                          <span className="text-slate-300">Zmierzony czas:</span>
                          <span className="font-bold text-emerald-200 font-mono">
                            {statisticsService.formatDuration({ seconds: studyPlanComparison.totalActualPlanSeconds })}
                          </span>
                        </div>
                        <div className="px-3.5 py-2 rounded-full smoked-liquid-glass bg-cyan-500/10 border border-cyan-400/25 inline-flex items-center gap-2 text-xs">
                          <span className="text-slate-300">Etapy:</span>
                          <span className="font-bold text-cyan-200 font-mono">
                            {studyPlanComparison.completedStepsCount} / {studyPlanComparison.totalStepsCount}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-3">
                        {studyPlanComparison.plans.map((plan) => (
                          <div
                            key={plan.id}
                            className="p-4 rounded-[28px] timeline-event-capsule space-y-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2.5">
                              <div className="min-w-0 flex flex-wrap items-center gap-2">
                                <span className="font-bold text-white truncate max-w-full">{plan.title}</span>
                                <span className="px-2.5 py-0.5 rounded-full smoked-liquid-glass bg-indigo-500/15 border border-indigo-400/25 text-[11px] font-medium text-indigo-200">
                                  {plan.subject}
                                </span>
                                <span className="px-2.5 py-0.5 rounded-full smoked-liquid-glass bg-white/[0.05] border border-white/12 text-[11px] text-slate-300 font-mono">
                                  Etapy: {plan.completedStepsCount}/{plan.totalStepsCount} ({plan.stepProgressPercent}%)
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <span
                                  className={`px-3 py-1 rounded-full smoked-liquid-glass text-[11px] font-bold border ${
                                    plan.status === 'completed'
                                      ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                                      : 'bg-cyan-500/20 border-cyan-400/40 text-cyan-100'
                                  }`}
                                >
                                  {plan.status === 'completed' ? 'Ukończone' : 'W trakcie'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleOpenSection('nauka', { planId: plan.id })}
                                  className="px-3 py-1 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-emerald-500/30 border border-white/20 hover:border-emerald-300/45 text-[11px] font-semibold text-white transition-all duration-200 cursor-pointer active:scale-95"
                                >
                                  Otwórz plan →
                                </button>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <div className="px-3 py-1.5 rounded-full smoked-liquid-glass bg-white/[0.04] border border-white/12 inline-flex items-center gap-1.5">
                                <span className="text-slate-400">Plan łączny:</span>
                                <span className="font-mono font-bold text-slate-100">
                                  {statisticsService.formatDuration({ minutes: plan.plannedTotalMinutes })}
                                </span>
                              </div>
                              <div className="px-3 py-1.5 rounded-full smoked-liquid-glass bg-indigo-500/10 border border-indigo-400/25 inline-flex items-center gap-1.5">
                                <span className="text-slate-300">Ukończone etapy (plan):</span>
                                <span className="font-mono font-bold text-indigo-200">
                                  {statisticsService.formatDuration({ minutes: plan.completedPlannedMinutes })}
                                </span>
                              </div>
                              <div className="px-3 py-1.5 rounded-full smoked-liquid-glass bg-emerald-500/10 border border-emerald-400/25 inline-flex items-center gap-1.5">
                                <span className="text-slate-300">Zmierzony czas:</span>
                                <span className="font-mono font-bold text-emerald-200">
                                  {plan.actualSeconds > 0
                                    ? `${statisticsService.formatDuration({ seconds: plan.actualSeconds })}${
                                        plan.timeAdherencePercent !== null ? ` (${plan.timeAdherencePercent}%)` : ''
                                      }`
                                    : '0 min (brak sesji)'}
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {/* Pełny, przezroczysty Dziennik zdarzeń i aktywności bez wewnętrznego scrollbara */}
                <div className="space-y-4">
                  <TimelineStickyHeader
                    placement={stickyHeaderPlacement}
                    icon={<Clock className="w-3.5 h-3.5 text-indigo-400 shrink-0" />}
                    title="Dziennik zdarzeń i aktywności"
                    count={activityLogEntries.length}
                    countClassName="text-indigo-200"
                  />

                  {activityLogEntries.length === 0 ? (
                    <div className="py-10 text-center space-y-3">
                      <Clock className="w-10 h-10 text-slate-600 mx-auto" />
                      <p className="text-sm text-slate-300 font-medium">Brak zarejestrowanych aktywności</p>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        Wszystkie Twoje działania w aplikacji (quizy, fiszki, Tutor, czat, plany nauki) pojawią się tutaj na żywo.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="relative">
                        {activityLogEntries
                          .slice(0, getVisibleTimelineCount('study_time'))
                          .map((entry, idx, arr) => (
                            <ActivityLogCapsuleRow
                              key={entry.id}
                              entry={entry}
                              isFirst={idx === 0}
                              isLast={idx === arr.length - 1}
                              onNavigate={handleNavigateActivityEntry}
                            />
                          ))}
                      </div>
                      <TimelineLoadMoreButton
                        visibleCount={getVisibleTimelineCount('study_time')}
                        totalCount={activityLogEntries.length}
                        onShowMore={() => handleShowMoreTimeline('study_time')}
                        onShowAll={handleRequestShowAllStudyTime}
                        onCollapse={() => handleCollapseTimeline('study_time')}
                      />
                    </>
                  )}
                </div>
              </div>
            );
          })()}

          {/* ========================================================
              ZAKŁADKA 7: NAWYKI I CIĄGŁOŚĆ (HABITS DRILLDOWN — STAGE 8)
             ======================================================== */}
          {statsSubTab === 'habits' && (() => {
            const hasHabitsData =
              statistics.activeDaysCount > 0 ||
              statistics.totalStudySeconds !== undefined && statistics.totalStudySeconds > 0 ||
              statistics.completedQuizzesCount > 0 ||
              statistics.tutorSessionsCount > 0 ||
              statistics.flashcardsReviewedCount > 0 ||
              (statistics.educationalChatSessionsCount || 0) > 0;
            const tutorAvgSeconds =
              statistics.tutorSessionsCount > 0
                ? Math.round(
                    (statistics.tutorTotalSeconds ?? statistics.tutorTotalMinutes * 60) /
                      statistics.tutorSessionsCount
                  )
                : 0;
            const bestCalLabel = statistics.bestCalendarDate
              ? parseLocalDateKey(statistics.bestCalendarDate).toLocaleDateString('pl-PL', {
                  day: 'numeric',
                  month: 'short'
                })
              : null;

            return (
              <div className="space-y-6 animate-fadeIn">
                {!hasHabitsData ? (
                  <div className="p-8 rounded-3xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 mx-auto">
                      <Clock className="w-6 h-6" />
                    </div>
                    <h3 className="text-base font-bold text-white">Zbieramy dane o Twoich nawykach</h3>
                    <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                      Ukończ co najmniej kilka sesji nauki, quizów lub powtórek z Tutorem, abyśmy mogli wyznaczyć Twoje optymalne pory i rytm nauki na podstawie rzeczywistych zdarzeń.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                      <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                        <span className="text-xs text-slate-400 font-medium">Optymalna pora nauki</span>
                        <div className="text-xl font-black text-amber-300 truncate">
                          {statistics.peakStudyHourRange || 'Brak danych'}
                        </div>
                        <span className="text-[11px] text-slate-500">Najczęstsza pora skupienia</span>
                      </div>

                      <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                        <span className="text-xs text-slate-400 font-medium">Liczba i czas sesji</span>
                        <div className="text-xl font-black text-cyan-300">
                          {statistics.totalSessionsCount || 0} sesji
                        </div>
                        <span className="text-[11px] text-slate-500">
                          Łącznie:{' '}
                          {statisticsService.formatDuration({
                            minutes: statistics.totalStudyMinutes,
                            seconds: statistics.totalStudySeconds
                          })}
                        </span>
                      </div>

                      <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                        <span className="text-xs text-slate-400 font-medium">Średnia sesja Tutora</span>
                        <div className="text-xl font-black text-purple-300">
                          {statisticsService.formatDuration({ seconds: tutorAvgSeconds })}
                        </div>
                        <span className="text-[11px] text-slate-500">
                          {statistics.tutorSessionsCount} sesji z Tutorem
                        </span>
                      </div>

                      <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] hover:border-white/25 hover:bg-white/[0.04] space-y-1">
                        <span className="text-xs text-slate-400 font-medium">Regularność tygodniowa</span>
                        <div className="text-xl font-black text-emerald-400">
                          {statistics.weeklyConsistencyDays ?? 0}/7 dni
                        </div>
                        <span className="text-[11px] text-slate-500">
                          {statistics.weeklyConsistencyPercent ?? 0}% od poniedziałku ({statistics.weeklyConsistencyDays ?? 0}/{statistics.weeklyConsistencyTargetDays ?? 1} dni)
                        </span>
                      </div>
                    </div>

                    {/* Szczegółowe metryki nawyków: Najlepszy dzień + Częstotliwość modułów */}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
                      <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] hover:border-white/25 hover:bg-white/[0.04] space-y-2">
                        <div className="flex items-center space-x-2 text-xs font-bold text-amber-400">
                          <Award className="w-4 h-4" />
                          <span>Najlepszy dzień</span>
                        </div>
                        <div className="space-y-1">
                          <div className="text-lg font-bold text-white">
                            {statistics.peakStudyDay && (statistics.bestStudyDaySeconds || 0) > 0
                              ? statistics.peakStudyDay
                              : 'Brak danych'}
                          </div>
                          <p className="text-[11px] text-slate-400">
                            {(statistics.bestStudyDaySeconds || 0) > 0
                              ? `${statisticsService.formatDuration({ seconds: statistics.bestStudyDaySeconds })} łącznie${
                                  bestCalLabel && (statistics.bestCalendarDateSeconds || 0) > 0
                                    ? ` • Rekord: ${bestCalLabel} (${statisticsService.formatDuration({
                                        seconds: statistics.bestCalendarDateSeconds
                                      })})`
                                    : ''
                                }`
                              : 'Brak zapisanych sesji w tym zakresie'}
                          </p>
                        </div>
                      </div>

                      <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] hover:border-white/25 hover:bg-white/[0.04] space-y-2">
                        <div className="flex items-center space-x-2 text-xs font-bold text-sky-400">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Częstotliwość quizów</span>
                        </div>
                        <div className="space-y-1">
                          <div className="text-lg font-bold text-white">
                            {statistics.quizFrequencyPerWeek ?? 0} / tydz.
                          </div>
                          <p className="text-[11px] text-slate-400">
                            {statistics.completedQuizzesCount} ukończonych • zaliczonych: {statistics.passedQuizzesCount ?? 0} • śr. {statistics.quizzesAverageScore}%
                          </p>
                        </div>
                      </div>

                      <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] hover:border-white/25 hover:bg-white/[0.04] space-y-2">
                        <div className="flex items-center space-x-2 text-xs font-bold text-purple-400">
                          <Layers className="w-4 h-4" />
                          <span>Częstotliwość fiszek</span>
                        </div>
                        <div className="space-y-1">
                          <div className="text-lg font-bold text-white">
                            {statistics.flashcardsFrequencyPerWeek ?? 0} kart / tydz.
                          </div>
                          <p className="text-[11px] text-slate-400">
                            {statistics.flashcardsReviewedCount} przejrzanych ({statistics.flashcardSessionsCount ?? 0} sesji) • opanowanych: {statistics.flashcardsMasteredCount}
                          </p>
                        </div>
                      </div>

                      <div className="p-4 rounded-2xl smoked-liquid-glass liquid-glass-grounded border border-white/12 shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_8px_24px_rgba(0,0,0,0.28)] hover:border-white/25 hover:bg-white/[0.04] space-y-2">
                        <div className="flex items-center space-x-2 text-xs font-bold text-indigo-400">
                          <MessageSquare className="w-4 h-4" />
                          <span>Czat edukacyjny</span>
                        </div>
                        <div className="space-y-1">
                          <div className="text-lg font-bold text-white">
                            {statisticsService.formatDuration({
                              seconds: statistics.educationalChatSeconds ?? studyTimeBreakdown.chatSeconds,
                              minutes: statistics.educationalChatMinutes || 0
                            })}
                          </div>
                          <p className="text-[11px] text-slate-400">
                            {statistics.educationalChatSessionsCount || 0} przeprowadzonych rozmów
                          </p>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {/* 24-godzinny interaktywny wykres liniowy wybranego dnia (Etap 8) */}
                {hourlyDaySeries && (
                  <Suspense
                    fallback={
                      <div className="p-6 rounded-3xl smoked-liquid-glass liquid-glass-grounded border border-white/12 flex items-center justify-center gap-2 text-xs text-slate-400">
                        <div className="w-4 h-4 rounded-full border-2 border-indigo-400/25 border-t-indigo-400 animate-spin" />
                        <span>Ładowanie wykresu aktywności…</span>
                      </div>
                    }
                  >
                    <HourlyActivityLineChart
                      series={hourlyDaySeries}
                      selectedDate={resolvedHabitsDate}
                      todayKey={todayDateKey}
                      onPrevDay={() => setHabitsSelectedDate(shiftLocalDateKey(resolvedHabitsDate, -1))}
                      onNextDay={() => {
                        const nextKey = shiftLocalDateKey(resolvedHabitsDate, 1);
                        if (nextKey <= todayDateKey) {
                          setHabitsSelectedDate(nextKey);
                        }
                      }}
                      onSelectToday={() => setHabitsSelectedDate(todayDateKey)}
                      bestStudyDay={statistics.peakStudyDay}
                      bestStudyDaySeconds={statistics.bestStudyDaySeconds}
                      bestCalendarDate={statistics.bestCalendarDate}
                      bestCalendarDateSeconds={statistics.bestCalendarDateSeconds}
                    />
                  </Suspense>
                )}
              </div>
            );
          })()}
      </div>

      {/* Ostrzeżenie przed wyświetleniem bardzo dużej liczby rekordów w Czasie nauki */}
      {typeof document !== 'undefined' &&
        showAllConfirmCount !== null &&
        createPortal(
          <div
            className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-md"
            onClick={() => setShowAllConfirmCount(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="stats-show-all-warning-title"
              aria-describedby="stats-show-all-warning-desc"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl smoked-liquid-glass liquid-glass-grounded bg-slate-900/85 border border-amber-400/35 p-6 shadow-2xl space-y-4 text-left"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 id="stats-show-all-warning-title" className="text-sm sm:text-base font-bold text-white">
                    Wyświetlić całą historię ({showAllConfirmCount} rekordów)?
                  </h3>
                  <p id="stats-show-all-warning-desc" className="text-xs text-slate-300 leading-relaxed">
                    Wyświetlenie całej historii może spowolnić przewijanie i działanie aplikacji, szczególnie na słabszych urządzeniach. Czy na pewno chcesz wyświetlić wszystkie rekordy?
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAllConfirmCount(null)}
                  aria-label="Zamknij ostrzeżenie"
                  className="p-1.5 rounded-full smoked-liquid-glass border border-white/15 text-slate-300 hover:text-white transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setShowAllConfirmCount(null)}
                  className="px-4 py-2 rounded-full smoked-liquid-glass bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-xs font-semibold text-slate-200 hover:text-white transition-colors cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="button"
                  onClick={handleConfirmShowAllStudyTime}
                  className="px-4 py-2 rounded-full smoked-liquid-glass bg-amber-500/25 hover:bg-amber-500/40 border border-amber-400/50 text-xs font-bold text-amber-100 hover:text-white transition-colors cursor-pointer"
                >
                  Wyświetl wszystko
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
    </MotionConfig>
  );
};
