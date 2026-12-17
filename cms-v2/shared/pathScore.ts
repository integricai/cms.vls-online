import { trackingLookupPath } from './pageTracking';

export const SESSION_PAGE_LIMIT = 30;
export const PATH_SESSION_PAGE_SIZES = [20, 50, 100, 200] as const;
export const PATH_SESSION_PAGE_SIZE = 20;
/** Most pages the report returns. The Vault filters and pages through them in the browser. */
export const PATH_SCORE_LIMIT = 1000;
export const PATH_SCORE_PAGE_SIZE = 20;

export type PathSessionPageSize = (typeof PATH_SESSION_PAGE_SIZES)[number];

export function pathSessionPageSize(value: unknown): PathSessionPageSize {
  const parsed = Number(value);
  return (PATH_SESSION_PAGE_SIZES as readonly number[]).includes(parsed)
    ? parsed as PathSessionPageSize
    : PATH_SESSION_PAGE_SIZE;
}

/** A stored page path, or null when the query is not one page. */
export function cleanPathFilter(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.length > 180) return null;
  if (/[<>"'`]/.test(trimmed)) return null;
  return trimmed;
}

/** Seconds the page stayed open, measured until the next page. The last page has no end. */
export function dwellSeconds(openedAt: string, nextOpenedAt: string | null): number | null {
  if (!nextOpenedAt) return null;
  const start = Date.parse(openedAt);
  const end = Date.parse(nextOpenedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.round((end - start) / 1000);
}

export function formatDwell(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remain = seconds % 60;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  return remain > 0 ? `${minutes}m ${remain}s` : `${minutes}m`;
}

export type PathOutcome = 'all' | 'paid' | 'dropped';

export function isPathOutcome(value: string): value is PathOutcome {
  return value === 'all' || value === 'paid' || value === 'dropped';
}

/** Payment success is the conversion. Locale prefixes are ignored. */
export function isPaymentSuccessPath(path: string): boolean {
  return trackingLookupPath(path) === '/payment-success';
}

export function pageScore(sessions: number, dropoffs: number): number {
  if (sessions <= 0) return 0;
  const kept = Math.max(0, sessions - dropoffs);
  return Math.round((kept / sessions) * 100);
}

export type PageScoreDraft = {
  path: string;
  sessions: number;
  dropoffs: number;
  conversions: number;
  score: number;
};

/**
 * One row per page. A drop-off is a session that ended on that page
 * without opening payment success. Seeing the page and later paying counts as a conversion.
 */
export function scoreSessionPages(sessions: string[][]): PageScoreDraft[] {
  const stats = new Map<string, { sessions: number; dropoffs: number; conversions: number }>();
  for (const pages of sessions) {
    const converted = pages.some(isPaymentSuccessPath);
    const exitPath = pages.length > 0 && !converted ? pages[pages.length - 1] : null;
    const seen = new Set<string>();
    for (const path of pages) {
      if (!path || isPaymentSuccessPath(path) || seen.has(path)) continue;
      seen.add(path);
      const row = stats.get(path) ?? { sessions: 0, dropoffs: 0, conversions: 0 };
      row.sessions += 1;
      if (exitPath === path) row.dropoffs += 1;
      if (converted) row.conversions += 1;
      stats.set(path, row);
    }
  }
  return [...stats.entries()]
    .map(([path, row]) => ({
      path,
      sessions: row.sessions,
      dropoffs: row.dropoffs,
      conversions: row.conversions,
      score: pageScore(row.sessions, row.dropoffs),
    }))
    .sort((left, right) => right.dropoffs - left.dropoffs || right.sessions - left.sessions || left.path.localeCompare(right.path));
}

export type PathSessionPage = { path: string; label: string; viewedAt: string };

export type PathSessionRow = {
  id: string;
  startedAt: string;
  channel: string;
  country: string | null;
  device: string;
  locale: string;
  pages: PathSessionPage[];
  converted: boolean;
  exitPath: string | null;
  exitLabel: string | null;
};

export type PathPageScore = PageScoreDraft & { label: string };

export const SINGLE_PAGES_SECTION = 'single';

/** '/courses/acca-tx' is in 'courses'. A top-level page such as '/about-acca' has no section. */
export function pathSection(path: string): string {
  const parts = (trackingLookupPath(path) || path).split('/').filter(Boolean);
  return parts.length > 1 ? parts[0] : SINGLE_PAGES_SECTION;
}

export type PathScoreBand = 'all' | 'low' | 'medium' | 'high';
export type PathSalesFilter = 'all' | 'paid' | 'unpaid';

export function scoreBand(score: number): Exclude<PathScoreBand, 'all'> {
  if (score >= 80) return 'high';
  if (score >= 50) return 'medium';
  return 'low';
}

export type PathScoreFilters = {
  text: string;
  section: string;
  band: PathScoreBand;
  sales: PathSalesFilter;
};

export const NO_SCORE_FILTERS: PathScoreFilters = { text: '', section: 'all', band: 'all', sales: 'all' };

/** Every typed word has to appear in the page name or the URL. A pasted full URL is matched on its path. */
export function filterPageScores(rows: PathPageScore[], filters: PathScoreFilters): PathPageScore[] {
  const words = filters.text
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/[^/\s]+/, '')
    .replace(/[?#]\S*/, '')
    .split(/\s+/)
    .map(word => word.replace(/\/+$/, ''))
    .filter(Boolean);
  return rows.filter(row => {
    if (filters.section !== 'all' && pathSection(row.path) !== filters.section) return false;
    if (filters.band !== 'all' && scoreBand(row.score) !== filters.band) return false;
    if (filters.sales === 'paid' && row.conversions === 0) return false;
    if (filters.sales === 'unpaid' && row.conversions > 0) return false;
    const haystack = `${row.label} ${row.path}`.toLowerCase();
    return words.every(word => haystack.includes(word));
  });
}

export type PathReport = {
  range: string;
  start: string;
  end: string;
  sessions: number;
  paid: number;
  dropped: number;
  scores: PathPageScore[];
  rows: PathSessionRow[];
  page: number;
  pageSize: number;
  total: number;
};
