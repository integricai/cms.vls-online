/**
 * Site redirects managed from the Vault (Settings → Redirects).
 *
 * A redirect is saved in the Vault first, then published to Cloudflare Bulk
 * Redirects on staging, production, or both. These helpers are shared by the
 * API and the screen, so both check input the same way.
 */

export type RedirectEnvironment = 'staging' | 'production';
export type RedirectStatusCode = 301 | 302;
/** production = green, staging = amber, off = red (disabled or never published). */
export type RedirectState = 'production' | 'staging' | 'off';
export type RedirectPublishTarget = 'none' | RedirectEnvironment;

export interface SiteRedirect {
  id: number;
  sourcePath: string;
  targetUrl: string;
  statusCode: RedirectStatusCode;
  preserveQuery: boolean;
  /**
   * Production Cloudflare list the redirect lives in. null = the main list.
   * Set by imports from another managed list (e.g. storyblok_legacy_redirects).
   */
  productionList: string | null;
  /** Kept from Cloudflare imports; not editable in the Vault. */
  subpathMatching: boolean;
  preservePathSuffix: boolean;
  enabled: boolean;
  stagingLive: boolean;
  productionLive: boolean;
  stagingPublishedAt: string | null;
  productionPublishedAt: string | null;
  lastError: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RedirectInput {
  sourcePath: string;
  targetUrl: string;
  statusCode: RedirectStatusCode;
  preserveQuery: boolean;
}

export interface RedirectEnvironmentInfo {
  id: RedirectEnvironment;
  label: string;
  host: string;
  /** The list new redirects are published to. */
  listName: string;
  /** Other lists on this environment the Vault also reads and updates. */
  extraLists: string[];
  configured: boolean;
}

export class RedirectInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RedirectInputError';
  }
}

export function redirectState(row: Pick<SiteRedirect, 'enabled' | 'stagingLive' | 'productionLive'>): RedirectState {
  if (!row.enabled) return 'off';
  if (row.productionLive) return 'production';
  if (row.stagingLive) return 'staging';
  return 'off';
}

export function redirectStateLabel(row: Pick<SiteRedirect, 'enabled' | 'stagingLive' | 'productionLive'>): string {
  const state = redirectState(row);
  if (state === 'production') return 'Published';
  if (state === 'staging') return 'Staging';
  return row.enabled ? 'Not published' : 'Disabled';
}

/** storyblok_legacy_redirects → "Storyblok legacy". */
export function redirectListLabel(name: string): string {
  const words = name.replace(/_?redirects?_?/gi, ' ').replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : name;
}

const HOST_LIKE = /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/|$)/i;

/**
 * Turn what the user typed into a path such as /old-page.
 * Accepts a path, a full URL, or host/path. Query strings are refused
 * because Cloudflare matches the path only.
 */
export function normalizeSourcePath(raw: string): string {
  let value = String(raw ?? '').trim();
  if (!value) throw new RedirectInputError('Enter the old URL (the one to redirect from).');
  if (/\s/.test(value)) throw new RedirectInputError('The old URL cannot contain spaces.');

  if (/^https?:\/\//i.test(value) || HOST_LIKE.test(value)) {
    try {
      const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
      if (url.search) throw new RedirectInputError('The old URL cannot have a query string (?…). Cloudflare matches the path only.');
      value = url.pathname;
    } catch (err) {
      if (err instanceof RedirectInputError) throw err;
      throw new RedirectInputError(`"${raw}" is not a valid URL.`);
    }
  }

  if (value.includes('#')) throw new RedirectInputError('The old URL cannot contain #.');
  if (value.includes('?')) throw new RedirectInputError('The old URL cannot have a query string (?…). Cloudflare matches the path only.');
  if (!value.startsWith('/')) value = `/${value}`;
  value = value.replace(/\/{2,}/g, '/');
  if (value === '/') throw new RedirectInputError('The home page cannot be redirected from here.');
  return value;
}

/** A full http(s) URL, or a path on the same site (it then stays on staging or production). */
export function normalizeTargetUrl(raw: string): string {
  const value = String(raw ?? '').trim();
  if (!value) throw new RedirectInputError('Enter the redirect URL (where visitors should go).');
  if (/\s/.test(value)) throw new RedirectInputError('The redirect URL cannot contain spaces.');
  if (value.startsWith('/')) {
    if (value.startsWith('//')) throw new RedirectInputError('Start the redirect URL with https:// or a single /.');
    return value;
  }
  if (/^https?:\/\//i.test(value)) {
    try {
      new URL(value);
      return value;
    } catch {
      throw new RedirectInputError(`"${value}" is not a valid URL.`);
    }
  }
  if (HOST_LIKE.test(value)) return normalizeTargetUrl(`https://${value}`);
  return normalizeTargetUrl(`/${value}`);
}

export function parseStatusCode(raw: unknown, fallback: RedirectStatusCode = 301): RedirectStatusCode {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const code = Number(String(raw).trim());
  if (code === 301 || code === 302) return code;
  throw new RedirectInputError(`Redirect type must be 301 or 302 (got "${raw}").`);
}

export function parseBooleanCell(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === 'boolean') return raw;
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value) return fallback;
  if (['true', 'yes', 'y', '1'].includes(value)) return true;
  if (['false', 'no', 'n', '0'].includes(value)) return false;
  throw new RedirectInputError(`Pass query string must be yes or no (got "${raw}").`);
}

/** Full target for one environment: paths are put on that environment's host. */
export function resolveTargetUrl(target: string, host: string): string {
  return target.startsWith('/') ? `https://${host}${target}` : target;
}

/** Refuse a redirect that would send a page to itself. */
export function assertNotSelfRedirect(sourcePath: string, targetUrl: string, hosts: string[]): void {
  const trim = (path: string) => (path.length > 1 ? path.replace(/\/+$/, '') : path).toLowerCase();
  if (targetUrl.startsWith('/')) {
    if (trim(targetUrl.split(/[?#]/)[0]) === trim(sourcePath)) {
      throw new RedirectInputError('The redirect URL is the same as the old URL.');
    }
    return;
  }
  try {
    const url = new URL(targetUrl);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (hosts.some(item => item.replace(/^www\./, '').toLowerCase() === host) && trim(url.pathname) === trim(sourcePath)) {
      throw new RedirectInputError('The redirect URL is the same as the old URL.');
    }
  } catch (err) {
    if (err instanceof RedirectInputError) throw err;
  }
}

export function normalizeRedirectInput(raw: {
  sourcePath?: unknown;
  targetUrl?: unknown;
  statusCode?: unknown;
  preserveQuery?: unknown;
}, hosts: string[] = []): RedirectInput {
  const sourcePath = normalizeSourcePath(String(raw.sourcePath ?? ''));
  const targetUrl = normalizeTargetUrl(String(raw.targetUrl ?? ''));
  assertNotSelfRedirect(sourcePath, targetUrl, hosts);
  return {
    sourcePath,
    targetUrl,
    statusCode: parseStatusCode(raw.statusCode),
    preserveQuery: parseBooleanCell(raw.preserveQuery, true),
  };
}

// ── CSV template and bulk upload ────────────────────────────────────────────

export const REDIRECT_CSV_HEADER = ['old_url', 'redirect_url', 'redirect_type', 'pass_query_string'] as const;

export function redirectTemplateCsv(): string {
  return [
    REDIRECT_CSV_HEADER.join(','),
    '/old-page,/new-page,301,yes',
    'https://vls-online.com/courses/old-course,https://vls-online.com/courses/new-course,301,yes',
    '/summer-offer,/promotions,302,no',
  ].join('\r\n') + '\r\n';
}

/** Split CSV text into rows. Handles quoted cells, "" escapes and CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter(cells => cells.some(value => value.trim() !== ''));
}

export interface RedirectCsvRow {
  line: number;
  input?: RedirectInput;
  error?: string;
}

/**
 * Read the template (or a Cloudflare Bulk Redirects export, which has the
 * same first four columns and no header row).
 */
export function parseRedirectCsv(text: string, hosts: string[] = []): RedirectCsvRow[] {
  const rows = parseCsv(text);
  const hasHeader = rows.length > 0 && /old|source|from/i.test(rows[0][0] ?? '') && !/[/.]/.test(rows[0][0] ?? '');
  const seen = new Map<string, number>();
  return rows.slice(hasHeader ? 1 : 0).map((cells, index) => {
    const line = index + (hasHeader ? 2 : 1);
    try {
      const input = normalizeRedirectInput({
        sourcePath: cells[0],
        targetUrl: cells[1],
        statusCode: cells[2],
        preserveQuery: cells[3],
      }, hosts);
      const duplicate = seen.get(input.sourcePath);
      if (duplicate) return { line, error: `Same old URL as line ${duplicate}.` };
      seen.set(input.sourcePath, line);
      return { line, input };
    } catch (err) {
      return { line, error: err instanceof Error ? err.message : 'Invalid row' };
    }
  });
}
