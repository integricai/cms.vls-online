import { sql } from '../db/client';
import type {
  RedirectEnvironment,
  RedirectInput,
  RedirectStatusCode,
  SiteRedirect,
} from '../../shared/redirects';

interface DbRow {
  id: number;
  source_path: string;
  target_url: string;
  status_code: number;
  preserve_query: boolean;
  production_list: string | null;
  subpath_matching: boolean;
  preserve_path_suffix: boolean;
  enabled: boolean;
  staging_live: boolean;
  production_live: boolean;
  staging_published_at: Date | null;
  production_published_at: Date | null;
  last_error: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date;
}

const iso = (value: Date | null) => (value ? new Date(value).toISOString() : null);

function toRedirect(row: DbRow): SiteRedirect {
  return {
    id: row.id,
    sourcePath: row.source_path,
    targetUrl: row.target_url,
    statusCode: row.status_code as RedirectStatusCode,
    preserveQuery: row.preserve_query,
    productionList: row.production_list,
    subpathMatching: row.subpath_matching,
    preservePathSuffix: row.preserve_path_suffix,
    enabled: row.enabled,
    stagingLive: row.staging_live,
    productionLive: row.production_live,
    stagingPublishedAt: iso(row.staging_published_at),
    productionPublishedAt: iso(row.production_published_at),
    lastError: row.last_error,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listRedirects(): Promise<SiteRedirect[]> {
  const rows = await sql`SELECT * FROM site_redirects ORDER BY updated_at DESC, id DESC` as DbRow[];
  return rows.map(toRedirect);
}

export async function getRedirect(id: number): Promise<SiteRedirect | null> {
  const rows = await sql`SELECT * FROM site_redirects WHERE id = ${id}` as DbRow[];
  return rows[0] ? toRedirect(rows[0]) : null;
}

export async function getRedirectsByIds(ids: number[]): Promise<SiteRedirect[]> {
  if (!ids.length) return [];
  const rows = await sql`SELECT * FROM site_redirects WHERE id = ANY(${ids}::int[]) ORDER BY id` as DbRow[];
  return rows.map(toRedirect);
}

export async function getRedirectBySource(sourcePath: string): Promise<SiteRedirect | null> {
  const rows = await sql`SELECT * FROM site_redirects WHERE source_path = ${sourcePath}` as DbRow[];
  return rows[0] ? toRedirect(rows[0]) : null;
}

export async function createRedirect(input: RedirectInput, by: string): Promise<SiteRedirect> {
  const rows = await sql`
    INSERT INTO site_redirects (source_path, target_url, status_code, preserve_query, created_by, updated_by)
    VALUES (${input.sourcePath}, ${input.targetUrl}, ${input.statusCode}, ${input.preserveQuery}, ${by}, ${by})
    RETURNING *
  ` as DbRow[];
  return toRedirect(rows[0]);
}

export async function updateRedirect(id: number, input: RedirectInput, by: string): Promise<SiteRedirect | null> {
  const rows = await sql`
    UPDATE site_redirects
    SET source_path = ${input.sourcePath},
        target_url = ${input.targetUrl},
        status_code = ${input.statusCode},
        preserve_query = ${input.preserveQuery},
        updated_by = ${by},
        updated_at = NOW()
    WHERE id = ${id}
    RETURNING *
  ` as DbRow[];
  return rows[0] ? toRedirect(rows[0]) : null;
}

/**
 * Insert or update many redirects by old path. Live flags stay as they are,
 * so the caller can re-publish the ones that changed while live.
 * Returns the rows written, with `changed` true when target or options moved.
 */
export async function upsertRedirects(
  inputs: RedirectInput[],
  by: string,
): Promise<Array<{ redirect: SiteRedirect; created: boolean; changed: boolean }>> {
  if (!inputs.length) return [];
  const before = new Map(
    (await sql`
      SELECT * FROM site_redirects WHERE source_path = ANY(${inputs.map(item => item.sourcePath)}::text[])
    ` as DbRow[]).map(row => [row.source_path, row]),
  );
  const rows = await sql`
    INSERT INTO site_redirects (source_path, target_url, status_code, preserve_query, created_by, updated_by)
    SELECT s, t, c, q, ${by}, ${by}
    FROM unnest(
      ${inputs.map(item => item.sourcePath)}::text[],
      ${inputs.map(item => item.targetUrl)}::text[],
      ${inputs.map(item => item.statusCode)}::int[],
      ${inputs.map(item => item.preserveQuery)}::boolean[]
    ) AS u(s, t, c, q)
    ON CONFLICT (source_path) DO UPDATE
      SET target_url = EXCLUDED.target_url,
          status_code = EXCLUDED.status_code,
          preserve_query = EXCLUDED.preserve_query,
          updated_by = EXCLUDED.updated_by,
          updated_at = NOW()
    RETURNING *
  ` as DbRow[];
  return rows.map(row => {
    const old = before.get(row.source_path);
    return {
      redirect: toRedirect(row),
      created: !old,
      changed: Boolean(old) && (
        old!.target_url !== row.target_url
        || old!.status_code !== row.status_code
        || old!.preserve_query !== row.preserve_query
      ),
    };
  });
}

/** Rows read back from Cloudflare. Existing rows get the live flag for that environment. */
export async function importRedirects(
  environment: RedirectEnvironment,
  items: Array<RedirectInput & { subpathMatching: boolean; preservePathSuffix: boolean; productionList: string | null }>,
  by: string,
): Promise<{ created: number; updated: number }> {
  // The first item for a path wins, as the first list does on Cloudflare.
  const firstByPath = new Map<string, (typeof items)[number]>();
  for (const item of items) if (!firstByPath.has(item.sourcePath)) firstByPath.set(item.sourcePath, item);
  items = [...firstByPath.values()];
  if (!items.length) return { created: 0, updated: 0 };
  const isProduction = environment === 'production';
  const rows = await sql`
    INSERT INTO site_redirects (
      source_path, target_url, status_code, preserve_query, subpath_matching, preserve_path_suffix, production_list,
      staging_live, production_live, staging_published_at, production_published_at, created_by, updated_by
    )
    SELECT s, t, c, q, sm, ps, CASE WHEN ${isProduction} THEN NULLIF(pl, '') END,
           ${!isProduction}, ${isProduction},
           CASE WHEN ${!isProduction} THEN NOW() END,
           CASE WHEN ${isProduction} THEN NOW() END,
           ${by}, ${by}
    FROM unnest(
      ${items.map(item => item.sourcePath)}::text[],
      ${items.map(item => item.targetUrl)}::text[],
      ${items.map(item => item.statusCode)}::int[],
      ${items.map(item => item.preserveQuery)}::boolean[],
      ${items.map(item => item.subpathMatching)}::boolean[],
      ${items.map(item => item.preservePathSuffix)}::boolean[],
      ${items.map(item => item.productionList ?? '')}::text[]
    ) AS u(s, t, c, q, sm, ps, pl)
    ON CONFLICT (source_path) DO UPDATE
      -- Cloudflare is what visitors get, so its values win, except that a
      -- staging import never overwrites a row that is live on production.
      SET target_url = CASE WHEN ${isProduction} OR NOT site_redirects.production_live
                            THEN EXCLUDED.target_url ELSE site_redirects.target_url END,
          status_code = CASE WHEN ${isProduction} OR NOT site_redirects.production_live
                             THEN EXCLUDED.status_code ELSE site_redirects.status_code END,
          preserve_query = CASE WHEN ${isProduction} OR NOT site_redirects.production_live
                                THEN EXCLUDED.preserve_query ELSE site_redirects.preserve_query END,
          subpath_matching = CASE WHEN ${isProduction} OR NOT site_redirects.production_live
                                  THEN EXCLUDED.subpath_matching ELSE site_redirects.subpath_matching END,
          preserve_path_suffix = CASE WHEN ${isProduction} OR NOT site_redirects.production_live
                                      THEN EXCLUDED.preserve_path_suffix ELSE site_redirects.preserve_path_suffix END,
          production_list = CASE WHEN ${isProduction} THEN EXCLUDED.production_list ELSE site_redirects.production_list END,
          staging_live = site_redirects.staging_live OR EXCLUDED.staging_live,
          production_live = site_redirects.production_live OR EXCLUDED.production_live,
          staging_published_at = COALESCE(site_redirects.staging_published_at, EXCLUDED.staging_published_at),
          production_published_at = COALESCE(site_redirects.production_published_at, EXCLUDED.production_published_at),
          enabled = TRUE,
          updated_at = NOW()
    RETURNING (xmax = 0) AS inserted
  ` as Array<{ inserted: boolean }>;
  const created = rows.filter(row => row.inserted).length;
  return { created, updated: rows.length - created };
}

export async function markLive(
  ids: number[],
  environment: RedirectEnvironment,
  live: boolean,
  by: string,
): Promise<void> {
  if (!ids.length) return;
  if (environment === 'production') {
    await sql`
      UPDATE site_redirects
      SET production_live = ${live},
          production_published_at = CASE WHEN ${live} THEN NOW() ELSE production_published_at END,
          enabled = CASE WHEN ${live} THEN TRUE ELSE enabled END,
          last_error = NULL, updated_by = ${by}, updated_at = NOW()
      WHERE id = ANY(${ids}::int[])
    `;
  } else {
    await sql`
      UPDATE site_redirects
      SET staging_live = ${live},
          staging_published_at = CASE WHEN ${live} THEN NOW() ELSE staging_published_at END,
          enabled = CASE WHEN ${live} THEN TRUE ELSE enabled END,
          last_error = NULL, updated_by = ${by}, updated_at = NOW()
      WHERE id = ANY(${ids}::int[])
    `;
  }
}

export async function setEnabled(ids: number[], enabled: boolean, by: string): Promise<void> {
  if (!ids.length) return;
  await sql`
    UPDATE site_redirects
    SET enabled = ${enabled}, updated_by = ${by}, updated_at = NOW()
    WHERE id = ANY(${ids}::int[])
  `;
}

export async function setLastError(ids: number[], message: string | null): Promise<void> {
  if (!ids.length) return;
  await sql`UPDATE site_redirects SET last_error = ${message} WHERE id = ANY(${ids}::int[])`;
}

export async function deleteRedirect(id: number): Promise<void> {
  await sql`DELETE FROM site_redirects WHERE id = ${id}`;
}
