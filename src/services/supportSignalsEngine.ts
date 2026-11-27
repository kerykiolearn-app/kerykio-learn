import {
  ERROR_LIBRARY_CATEGORIES,
  ERROR_LIBRARY_ENTRIES,
  buildCuratedCommonProblemsResponse,
  classifyQueryToSafeTaxonomy
} from '../constants/techSupportLibrary.ts';
import type { CommonProblemItem, CommonProblemsResponse } from '../types/index.ts';

export { buildCuratedCommonProblemsResponse };

export type SignalKind = 'search' | 'select' | 'diagnose';

export interface DailyBucketRecord {
  total: number;
  daily: Record<string, number>;
  lastSeenAt: string;
}

export interface SignalsStoreState {
  version: number;
  updatedAt: string;
  byTopic: Record<string, DailyBucketRecord>;
  byCategory: Record<string, DailyBucketRecord>;
}

export interface SignalsPersistenceAdapter {
  load: () => SignalsStoreState | null;
  save: (state: SignalsStoreState) => void;
}

const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minut (odświeżanie okresowe bez zbędnych przeskakiwań UI)
const RETENTION_DAYS = 30;

function toUtcDayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function getPreviousDayKeys(baseDate: Date, count: number): string[] {
  const keys: string[] = [];
  for (let i = 1; i <= count; i++) {
    const d = new Date(baseDate.getTime() - i * 86_400_000);
    keys.push(toUtcDayKey(d));
  }
  return keys;
}

function pruneOldDailyBuckets(daily: Record<string, number>, now: Date): Record<string, number> {
  const cutoffMs = now.getTime() - RETENTION_DAYS * 86_400_000;
  const pruned: Record<string, number> = {};
  for (const [dayKey, count] of Object.entries(daily)) {
    const ms = Date.parse(`${dayKey}T00:00:00.000Z`);
    if (!Number.isNaN(ms) && ms >= cutoffMs && count > 0) {
      pruned[dayKey] = count;
    }
  }
  return pruned;
}

function createEmptyStoreState(): SignalsStoreState {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    byTopic: {},
    byCategory: {}
  };
}

/**
 * Silnik agregacji i buforowania anonimowych sygnałów problemów technicznych.
 * Przechowuje WYŁĄCZNIE liczniki dzienne przypisane do zanonimizowanych identyfikatorów taksonomii
 * (nigdy nie zapisuje prywatnych treści zgłoszeń, nazw użytkowników ani załączników).
 */
export class SupportSignalsEngine {
  private readonly persistence?: SignalsPersistenceAdapter;
  private readonly cacheTtlMs: number;
  private state: SignalsStoreState;
  private cachedResponse: CommonProblemsResponse | null = null;
  private cachedAtMs = 0;
  private isDirty = false;
  private backgroundTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options?: { persistence?: SignalsPersistenceAdapter; cacheTtlMs?: number }) {
    this.persistence = options?.persistence;
    this.cacheTtlMs = options?.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.state = this.loadState();
  }

  private loadState(): SignalsStoreState {
    if (!this.persistence) {
      return createEmptyStoreState();
    }
    try {
      const loaded = this.persistence.load();
      if (loaded && typeof loaded === 'object') {
        return {
          version: 1,
          updatedAt: loaded.updatedAt || new Date().toISOString(),
          byTopic: loaded.byTopic && typeof loaded.byTopic === 'object' ? loaded.byTopic : {},
          byCategory: loaded.byCategory && typeof loaded.byCategory === 'object' ? loaded.byCategory : {}
        };
      }
    } catch {}
    return createEmptyStoreState();
  }

  private saveState(): void {
    if (!this.persistence) return;
    try {
      this.persistence.save(this.state);
    } catch (err) {
      console.warn('[SupportSignalsEngine] Nie udało się zapisać sygnałów:', err);
    }
  }

  private incrementBucket(map: Record<string, DailyBucketRecord>, key: string, weight: number, now: Date): void {
    const dayKey = toUtcDayKey(now);
    const existing = map[key] || { total: 0, daily: {}, lastSeenAt: now.toISOString() };
    const cleanedDaily = pruneOldDailyBuckets(existing.daily, now);
    cleanedDaily[dayKey] = (cleanedDaily[dayKey] || 0) + weight;
    map[key] = {
      total: existing.total + weight,
      daily: cleanedDaily,
      lastSeenAt: now.toISOString()
    };
  }

  private scheduleBackgroundRecompute(): void {
    this.isDirty = true;
    if (this.backgroundTimer) return;
    this.backgroundTimer = setTimeout(() => {
      this.backgroundTimer = null;
      if (this.isDirty) {
        this.computeAndCache(new Date());
      }
    }, 1500);
    if (typeof (this.backgroundTimer as { unref?: () => void })?.unref === 'function') {
      (this.backgroundTimer as { unref?: () => void }).unref?.();
    }
  }

  /**
   * Rejestruje zanonimizowany sygnał bez przechowywania surowego tekstu użytkownika.
   */
  public recordSignal(input: {
    topicId?: string;
    categoryId?: string;
    queryText?: string;
    kind?: SignalKind;
    now?: Date;
  }): { recorded: boolean; topicId?: string; categoryId: string } {
    const now = input.now || new Date();
    const kind: SignalKind = input.kind || 'select';
    const weight = kind === 'diagnose' ? 2 : 1;

    let resolvedTopicId: string | undefined;
    let resolvedCategoryId = 'other_practical';

    if (input.topicId) {
      const matchedEntry = ERROR_LIBRARY_ENTRIES.find((e) => e.id === input.topicId);
      if (matchedEntry) {
        resolvedTopicId = matchedEntry.id;
        resolvedCategoryId = matchedEntry.category;
      }
    }

    if (!resolvedTopicId && input.queryText) {
      const classified = classifyQueryToSafeTaxonomy(input.queryText);
      resolvedTopicId = classified.topicId;
      resolvedCategoryId = classified.categoryId;
    }

    if (input.categoryId && ERROR_LIBRARY_CATEGORIES.some((c) => c.id === input.categoryId)) {
      resolvedCategoryId = input.categoryId;
    }

    if (resolvedTopicId) {
      this.incrementBucket(this.state.byTopic, resolvedTopicId, weight, now);
    }
    this.incrementBucket(this.state.byCategory, resolvedCategoryId, weight, now);

    this.state.updatedAt = now.toISOString();
    this.saveState();
    this.scheduleBackgroundRecompute();

    return {
      recorded: true,
      topicId: resolvedTopicId,
      categoryId: resolvedCategoryId
    };
  }

  private computeAndCache(now: Date): CommonProblemsResponse {
    const todayKey = toUtcDayKey(now);
    const prior6Days = getPreviousDayKeys(now, 6);

    let totalTopicSignals = 0;
    const scoredItems: Array<CommonProblemItem & { _rankScore: number; _curatedOrder: number }> = [];

    for (const entry of ERROR_LIBRARY_ENTRIES) {
      const rec = this.state.byTopic[entry.id];
      const signalCount = rec?.total || 0;
      const recentCount = rec?.daily?.[todayKey] || 0;

      let priorSum = 0;
      let priorActiveDays = 0;
      for (const dk of prior6Days) {
        const val = rec?.daily?.[dk] || 0;
        if (val > 0) {
          priorSum += val;
          priorActiveDays++;
        }
      }
      const priorDailyAvg = priorActiveDays > 0 ? priorSum / priorActiveDays : 0;

      let trendStatus: CommonProblemItem['trendStatus'] = 'none';
      if (signalCount > 0) {
        if (recentCount >= 2 && (priorActiveDays === 0 ? recentCount >= 3 : recentCount > priorDailyAvg * 1.25)) {
          trendStatus = 'rising';
        } else {
          trendStatus = 'steady';
        }
      }

      if (signalCount > 0) {
        totalTopicSignals += signalCount;
      }

      const sourceType: CommonProblemItem['sourceType'] = signalCount > 0 ? 'aggregated' : 'curated';
      const rankScore = signalCount > 0 ? recentCount * 3 + signalCount : 0;

      if (signalCount > 0 || entry.isCuratedCommon) {
        scoredItems.push({
          id: entry.id,
          category: entry.category,
          categoryLabel: entry.categoryLabel,
          title: entry.title,
          shortExplanation: entry.shortExplanation,
          symptoms: entry.symptoms,
          whereItOccurs: entry.whereItOccurs,
          errorCode: entry.errorCode,
          suggestedQuery: entry.suggestedQuery,
          iconName: entry.iconName,
          sourceType,
          signalCount,
          recentCount,
          trendStatus,
          _rankScore: rankScore,
          _curatedOrder: entry.curatedOrder ?? 999
        });
      }
    }

    scoredItems.sort((a, b) => {
      if (a.sourceType !== b.sourceType) {
        return a.sourceType === 'aggregated' ? -1 : 1;
      }
      if (a.sourceType === 'aggregated' && b._rankScore !== a._rankScore) {
        return b._rankScore - a._rankScore;
      }
      return a._curatedOrder - b._curatedOrder;
    });

    const items: CommonProblemItem[] = scoredItems.slice(0, 12).map(({ _rankScore, _curatedOrder, ...item }) => item);

    const topCategories = Object.entries(this.state.byCategory)
      .filter(([, rec]) => rec && rec.total > 0)
      .map(([catId, rec]) => {
        const catMeta = ERROR_LIBRARY_CATEGORIES.find((c) => c.id === catId);
        return {
          categoryId: catId,
          label: catMeta?.shortLabel || catMeta?.label || catId,
          count: rec.total
        };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const totalCategorySignals = Object.values(this.state.byCategory).reduce((acc, r) => acc + (r?.total || 0), 0);
    const totalSignalsAnalyzed = Math.max(totalTopicSignals, totalCategorySignals);
    const aggregatedItemsCount = items.filter((i) => i.sourceType === 'aggregated').length;

    let aggregationMode: CommonProblemsResponse['aggregationMode'] = 'curated_baseline';
    if (aggregatedItemsCount >= 4) {
      aggregationMode = 'live_signals';
    } else if (aggregatedItemsCount > 0 || totalSignalsAnalyzed > 0) {
      aggregationMode = 'hybrid';
    }

    const response: CommonProblemsResponse = {
      aggregationMode,
      totalSignalsAnalyzed,
      lastAggregatedAt: now.toISOString(),
      cacheTtlSeconds: Math.round(this.cacheTtlMs / 1000),
      topCategories,
      items
    };

    this.cachedResponse = response;
    this.cachedAtMs = now.getTime();
    this.isDirty = false;
    return response;
  }

  /**
   * Zwraca zagregowaną listę najczęstszych problemów korzystając z bufora (TTL 5 min)
   * lub wymusza przeliczenie gdy `forceRefresh === true`.
   */
  public getCommonProblems(options?: { forceRefresh?: boolean; now?: Date }): CommonProblemsResponse {
    const now = options?.now || new Date();
    const isExpired = now.getTime() - this.cachedAtMs >= this.cacheTtlMs;

    if (!this.cachedResponse || options?.forceRefresh || isExpired) {
      return this.computeAndCache(now);
    }

    if (this.isDirty) {
      this.scheduleBackgroundRecompute();
    }

    return this.cachedResponse;
  }
}
