import {
  ERROR_LIBRARY_CATEGORIES,
  classifyQueryToSafeTaxonomy
} from '../constants/techSupportLibrary.ts';
import type { CommonProblemItem } from '../types/index.ts';

export interface RawStackExchangeQuestion {
  question_id: number;
  title: string;
  link?: string;
  tags?: string[];
  view_count?: number;
  answer_count?: number;
  score?: number;
  is_answered?: boolean;
}

export interface WebFeedResult {
  items: CommonProblemItem[];
  status: 'live' | 'cached' | 'unavailable';
  fetchedAt: string;
}

const DEFAULT_WEB_CACHE_TTL_MS = 2 * 60 * 1000; // 2 minuty — automatyczne odświeżanie w tle

const ICON_BY_CATEGORY: Record<string, string> = {
  hardware: 'Cpu',
  windows_os: 'Monitor',
  mobile: 'Smartphone',
  apps: 'AppWindow',
  browsers: 'Globe',
  internet: 'Globe',
  wifi_network: 'Wifi',
  accounts_auth: 'Lock',
  cloud_sync: 'Cloud',
  storage_perf: 'HardDrive',
  printers_peripherals: 'Printer',
  error_codes: 'AlertTriangle',
  programming: 'Code2',
  other_practical: 'Wrench'
};

export function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function extractKnownErrorCode(title: string): string | undefined {
  const match = title.match(/\b(0x[0-9a-f]{4,8}|ERR_[A-Z0-9_]+|HTTP\s*[45]\d{2}|BSOD|EADDRINUSE|NXDOMAIN)\b/i);
  return match ? match[1].toUpperCase() : undefined;
}

export function mapStackExchangeItemsToCommonProblems(
  questions: RawStackExchangeQuestion[],
  sourceSite: 'superuser' | 'android' = 'superuser'
): CommonProblemItem[] {
  const sourceName = sourceSite === 'android' ? 'Android Enthusiasts' : 'SuperUser';
  const mapped: CommonProblemItem[] = [];

  for (const q of questions) {
    if (!q || typeof q.question_id !== 'number' || !q.title) continue;
    const cleanTitle = decodeHtmlEntities(q.title);
    if (!cleanTitle) continue;

    const tags = Array.isArray(q.tags)
      ? q.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 4)
      : [];
    const combinedText = `${cleanTitle} ${tags.join(' ')}`;
    const taxonomy = classifyQueryToSafeTaxonomy(combinedText);
    const catMeta = ERROR_LIBRARY_CATEGORIES.find((c) => c.id === taxonomy.categoryId);
    const categoryLabel = catMeta?.label || 'Inne problemy praktyczne';
    const shortCat = catMeta?.shortLabel || categoryLabel;
    const iconName = ICON_BY_CATEGORY[taxonomy.categoryId] || 'Globe';
    const errorCode = extractKnownErrorCode(cleanTitle);
    const views = typeof q.view_count === 'number' && Number.isFinite(q.view_count) ? q.view_count : 0;

    const tagsSummary = tags.length > 0 ? ` (${tags.slice(0, 3).join(', ')})` : '';
    const shortExplanation = `${shortCat}${tagsSummary} • Wątek z ${sourceName}. Kliknij, aby wstawić opis do diagnozy AI.`;
    const suggestedQuery = [
      `Problem zgłoszony w sieci (${sourceName}): „${cleanTitle}”.`,
      `Obszar: ${categoryLabel}${tags.length ? ` (tagi: ${tags.join(', ')})` : ''}${errorCode ? `, wykryty kod: ${errorCode}` : ''}.`,
      `Wyjaśnij po polsku najbardziej prawdopodobne przyczyny źródłowe oraz bezpieczne kroki naprawy krok po kroku.`
    ].join('\n');

    mapped.push({
      id: `web-se-${sourceSite}-${q.question_id}`,
      category: taxonomy.categoryId,
      categoryLabel,
      title: cleanTitle,
      shortExplanation,
      symptoms: [],
      whereItOccurs: `Sieć • ${sourceName}`,
      errorCode,
      suggestedQuery,
      iconName,
      sourceType: 'web',
      signalCount: views,
      recentCount: 0,
      trendStatus: 'none',
      sourceName,
      sourceUrl: typeof q.link === 'string' && q.link.startsWith('https://') ? q.link : undefined,
      webViews: views
    });
  }

  return mapped;
}

async function fetchStackExchangeSite(
  site: 'superuser' | 'android',
  sort: 'hot' | 'activity',
  pageSize: number
): Promise<RawStackExchangeQuestion[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const url = `https://api.stackexchange.com/2.3/questions?order=desc&sort=${sort}&pagesize=${pageSize}&site=${site}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => null)) as { items?: RawStackExchangeQuestion[] } | null;
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export class SupportWebFeedCache {
  private readonly ttlMs: number;
  private cachedItems: CommonProblemItem[] = [];
  private cachedAtMs = 0;

  constructor(ttlMs = DEFAULT_WEB_CACHE_TTL_MS) {
    this.ttlMs = ttlMs;
  }

  public async getWebProblems(forceRefresh = false): Promise<WebFeedResult> {
    const now = Date.now();
    if (!forceRefresh && this.cachedItems.length > 0 && now - this.cachedAtMs < this.ttlMs) {
      return {
        items: this.cachedItems,
        status: 'cached',
        fetchedAt: new Date(this.cachedAtMs).toISOString()
      };
    }

    const [superUserActive, superUserHot, androidHot] = await Promise.all([
      fetchStackExchangeSite('superuser', 'activity', 8),
      fetchStackExchangeSite('superuser', 'hot', 8),
      fetchStackExchangeSite('android', 'hot', 4)
    ]);

    const seenIds = new Set<string>();
    const combined: CommonProblemItem[] = [];
    for (const item of [
      ...mapStackExchangeItemsToCommonProblems(superUserHot, 'superuser'),
      ...mapStackExchangeItemsToCommonProblems(androidHot, 'android'),
      ...mapStackExchangeItemsToCommonProblems(superUserActive, 'superuser')
    ]) {
      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      combined.push(item);
      if (combined.length >= 12) break;
    }

    if (combined.length > 0) {
      this.cachedItems = combined;
      this.cachedAtMs = now;
      return {
        items: combined,
        status: 'live',
        fetchedAt: new Date(now).toISOString()
      };
    }

    if (this.cachedItems.length > 0) {
      return {
        items: this.cachedItems,
        status: 'cached',
        fetchedAt: new Date(this.cachedAtMs).toISOString()
      };
    }

    return {
      items: [],
      status: 'unavailable',
      fetchedAt: new Date(now).toISOString()
    };
  }
}
