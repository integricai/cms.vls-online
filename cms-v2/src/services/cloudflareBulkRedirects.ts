/**
 * Cloudflare Bulk Redirects for Vault → Settings → Redirects.
 *
 * Each environment has its own redirect list. Source URLs carry the
 * environment's host (staging.vls-online.com/old-page or vls-online.com/old-page),
 * so one Cloudflare account and zone can serve both. Items are added and removed
 * one by one, by source URL: anything added to a list by hand in Cloudflare is
 * left alone.
 *
 * Token permissions: Account → Account Filter Lists: Edit, and
 * Account → Account Rulesets: Edit (to create the list's Bulk Redirect rule once).
 */
import {
  resolveTargetUrl,
  type RedirectEnvironment,
  type RedirectEnvironmentInfo,
  type RedirectInput,
  type RedirectStatusCode,
  type SiteRedirect,
} from '../../shared/redirects';

const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4';
const REDIRECT_PHASE = 'http_request_redirect';

type EnvSettings = {
  label: string;
  hostEnv: string;
  defaultHost: string;
  listEnv: string;
  defaultList: string;
  /** Optional overrides, e.g. CLOUDFLARE_STAGING_API_TOKEN. Fall back to CLOUDFLARE_API_TOKEN. */
  prefix: string;
};

const ENVIRONMENTS: Record<RedirectEnvironment, EnvSettings> = {
  staging: {
    label: 'Staging',
    hostEnv: 'STAGING_REDIRECT_HOST',
    defaultHost: 'staging.vls-online.com',
    listEnv: 'CLOUDFLARE_STAGING_REDIRECT_LIST',
    defaultList: 'vault_redirects_staging',
    prefix: 'CLOUDFLARE_STAGING_',
  },
  production: {
    label: 'Production',
    hostEnv: 'PRODUCTION_REDIRECT_HOST',
    defaultHost: 'vls-online.com',
    listEnv: 'CLOUDFLARE_PRODUCTION_REDIRECT_LIST',
    // The list the old-URL redirects were imported into in Nov 2026.
    defaultList: 'vertex_learning_solutions_redirects',
    prefix: 'CLOUDFLARE_PRODUCTION_',
  },
};

export type CloudflareEnvConfig = {
  environment: RedirectEnvironment;
  label: string;
  token: string;
  accountId: string;
  host: string;
  listName: string;
};

export class CloudflareRedirectError extends Error {
  status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = 'CloudflareRedirectError';
    this.status = status;
  }
}

type CloudflareResponse<T> = {
  success?: boolean;
  errors?: Array<{ message?: string; code?: number }>;
  result?: T;
  result_info?: { cursors?: { after?: string } };
};

type RedirectList = { id: string; name: string; kind: string };
type ListItem = {
  id: string;
  redirect?: {
    source_url?: string;
    target_url?: string;
    status_code?: number;
    preserve_query_string?: boolean;
    include_subdomains?: boolean;
    subpath_matching?: boolean;
    preserve_path_suffix?: boolean;
  };
};
type ListItemBody = { redirect: Required<NonNullable<ListItem['redirect']>> };
type Rule = {
  id?: string;
  enabled?: boolean;
  action?: string;
  expression?: string;
  description?: string;
  action_parameters?: { from_list?: { name?: string; key?: string } };
};
type Ruleset = { id: string; rules?: Rule[] };

function env(name: string): string {
  return process.env[name]?.trim() || '';
}

function cleanHost(value: string): string {
  return value.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
}

export function redirectHost(environment: RedirectEnvironment): string {
  const settings = ENVIRONMENTS[environment];
  return cleanHost(env(settings.hostEnv) || settings.defaultHost);
}

export function redirectHosts(): string[] {
  return [redirectHost('staging'), redirectHost('production')];
}

export function resolveCloudflareEnv(environment: RedirectEnvironment): CloudflareEnvConfig | null {
  const settings = ENVIRONMENTS[environment];
  const token = env(`${settings.prefix}API_TOKEN`) || env('CLOUDFLARE_API_TOKEN');
  const accountId = env(`${settings.prefix}ACCOUNT_ID`) || env('CLOUDFLARE_ACCOUNT_ID');
  if (!token || !accountId) return null;
  return {
    environment,
    label: settings.label,
    token,
    accountId,
    host: redirectHost(environment),
    listName: env(settings.listEnv) || settings.defaultList,
  };
}

export function listRedirectEnvironments(): RedirectEnvironmentInfo[] {
  return (Object.keys(ENVIRONMENTS) as RedirectEnvironment[]).map(id => {
    const config = resolveCloudflareEnv(id);
    return {
      id,
      label: ENVIRONMENTS[id].label,
      host: redirectHost(id),
      listName: env(ENVIRONMENTS[id].listEnv) || ENVIRONMENTS[id].defaultList,
      configured: Boolean(config),
    };
  });
}

function requireConfig(environment: RedirectEnvironment): CloudflareEnvConfig {
  const config = resolveCloudflareEnv(environment);
  if (!config) {
    throw new CloudflareRedirectError(
      `${ENVIRONMENTS[environment].label} Cloudflare is not set up on the Vault. Add CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, then redeploy.`,
      503,
    );
  }
  return config;
}

async function cf<T>(config: CloudflareEnvConfig, method: string, path: string, body?: unknown): Promise<CloudflareResponse<T>> {
  const response = await fetch(`${CLOUDFLARE_API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null) as CloudflareResponse<T> | null;
  if (!response.ok || payload?.success === false) {
    const message = payload?.errors?.map(error => error.message).filter(Boolean).join('; ');
    throw new CloudflareRedirectError(
      `${config.label} Cloudflare: ${message || `HTTP ${response.status}`}`,
      response.status === 404 ? 404 : 502,
    );
  }
  return payload ?? { success: true };
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function waitForOperation(config: CloudflareEnvConfig, operationId: string | undefined): Promise<void> {
  if (!operationId) return;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const data = await cf<{ status?: string; error?: string }>(
      config,
      'GET',
      `/accounts/${config.accountId}/rules/lists/bulk_operations/${operationId}`,
    );
    const status = data.result?.status;
    if (status === 'completed') return;
    if (status === 'failed') {
      throw new CloudflareRedirectError(`${config.label} Cloudflare: ${data.result?.error || 'list update failed'}`);
    }
    await sleep(attempt < 5 ? 500 : 1000);
  }
  throw new CloudflareRedirectError(`${config.label} Cloudflare: the list update is still running. Refresh in a minute.`);
}

async function findList(config: CloudflareEnvConfig): Promise<RedirectList | null> {
  const data = await cf<RedirectList[]>(config, 'GET', `/accounts/${config.accountId}/rules/lists`);
  const list = (data.result ?? []).find(item => item.name === config.listName) ?? null;
  if (list && list.kind !== 'redirect') {
    throw new CloudflareRedirectError(`${config.label} Cloudflare list ${config.listName} is not a redirect list.`, 409);
  }
  return list;
}

async function ensureList(config: CloudflareEnvConfig): Promise<string> {
  const existing = await findList(config);
  if (existing) return existing.id;
  const created = await cf<RedirectList>(config, 'POST', `/accounts/${config.accountId}/rules/lists`, {
    name: config.listName,
    kind: 'redirect',
    description: `Vault redirects (${config.label.toLowerCase()})`,
  });
  if (!created.result?.id) throw new CloudflareRedirectError(`${config.label} Cloudflare did not return a list id.`);
  return created.result.id;
}

/** A Bulk Redirect rule must point at the list, or the list does nothing. */
async function ensureRule(config: CloudflareEnvConfig): Promise<void> {
  const entrypoint = `/accounts/${config.accountId}/rulesets/phases/${REDIRECT_PHASE}/entrypoint`;
  const rule: Rule = {
    action: 'redirect',
    enabled: true,
    description: `Vault redirects (${config.label.toLowerCase()})`,
    expression: `http.request.full_uri in $${config.listName}`,
    action_parameters: { from_list: { name: config.listName, key: 'http.request.full_uri' } },
  };

  let ruleset: Ruleset | null = null;
  try {
    ruleset = (await cf<Ruleset>(config, 'GET', entrypoint)).result ?? null;
  } catch (err) {
    if (!(err instanceof CloudflareRedirectError && err.status === 404)) throw err;
  }

  if (!ruleset) {
    await cf(config, 'PUT', entrypoint, { rules: [rule] });
    return;
  }
  const existing = (ruleset.rules ?? []).find(item => item.action_parameters?.from_list?.name === config.listName);
  if (!existing) {
    await cf(config, 'POST', `/accounts/${config.accountId}/rulesets/${ruleset.id}/rules`, rule);
    return;
  }
  if (existing.enabled === false) {
    throw new CloudflareRedirectError(
      `${config.label} Cloudflare: the Bulk Redirect rule for ${config.listName} is turned off. Turn it on in Cloudflare → Bulk Redirects.`,
      409,
    );
  }
}

async function listItems(config: CloudflareEnvConfig, listId: string): Promise<ListItem[]> {
  const items: ListItem[] = [];
  let cursor = '';
  do {
    const query = new URLSearchParams({ per_page: '500' });
    if (cursor) query.set('cursor', cursor);
    const data = await cf<ListItem[]>(config, 'GET', `/accounts/${config.accountId}/rules/lists/${listId}/items?${query}`);
    items.push(...(data.result ?? []));
    cursor = data.result_info?.cursors?.after ?? '';
  } while (cursor);
  return items;
}

function sourceUrl(config: CloudflareEnvConfig, path: string): string {
  return `${config.host}${path}`;
}

function sameSource(a: string | undefined, b: string): boolean {
  if (!a) return false;
  const strip = (value: string) => value.replace(/^https?:\/\//i, '').toLowerCase();
  return strip(a) === strip(b);
}

export function buildListItem(
  config: Pick<CloudflareEnvConfig, 'host'>,
  redirect: Pick<SiteRedirect, 'sourcePath' | 'targetUrl' | 'statusCode' | 'preserveQuery' | 'subpathMatching' | 'preservePathSuffix'>,
): ListItemBody {
  return {
    redirect: {
      source_url: `${config.host}${redirect.sourcePath}`,
      target_url: resolveTargetUrl(redirect.targetUrl, config.host),
      status_code: redirect.statusCode,
      preserve_query_string: redirect.preserveQuery,
      include_subdomains: false,
      subpath_matching: redirect.subpathMatching,
      preserve_path_suffix: redirect.preservePathSuffix,
    },
  };
}

function itemMatches(item: ListItem, body: ListItemBody): boolean {
  const current = item.redirect;
  const wanted = body.redirect;
  return Boolean(current)
    && current!.target_url === wanted.target_url
    && current!.status_code === wanted.status_code
    && Boolean(current!.preserve_query_string) === wanted.preserve_query_string
    && Boolean(current!.subpath_matching) === wanted.subpath_matching
    && Boolean(current!.preserve_path_suffix) === wanted.preserve_path_suffix
    && !current!.include_subdomains;
}

/**
 * Make the environment's list match: `upsert` rows are added or replaced,
 * `removePaths` are taken out. Other items in the list are not touched.
 */
export async function syncRedirects(
  environment: RedirectEnvironment,
  change: { upsert: SiteRedirect[]; removePaths: string[] },
): Promise<{ added: number; removed: number }> {
  if (!change.upsert.length && !change.removePaths.length) return { added: 0, removed: 0 };
  const config = requireConfig(environment);
  const listId = await ensureList(config);
  if (change.upsert.length) await ensureRule(config);

  const items = await listItems(config, listId);
  const findItems = (path: string) => items.filter(item => sameSource(item.redirect?.source_url, sourceUrl(config, path)));

  const deleteIds = new Set<string>();
  const add: ListItemBody[] = [];
  const upsertPaths = new Set(change.upsert.map(row => row.sourcePath));

  for (const path of change.removePaths) {
    if (upsertPaths.has(path)) continue;
    for (const item of findItems(path)) deleteIds.add(item.id);
  }
  for (const row of change.upsert) {
    const body = buildListItem(config, row);
    const current = findItems(row.sourcePath);
    if (current.length === 1 && itemMatches(current[0], body)) continue;
    for (const item of current) deleteIds.add(item.id);
    add.push(body);
  }

  if (deleteIds.size) {
    const data = await cf<{ operation_id?: string }>(
      config,
      'DELETE',
      `/accounts/${config.accountId}/rules/lists/${listId}/items`,
      { items: [...deleteIds].map(id => ({ id })) },
    );
    await waitForOperation(config, data.result?.operation_id);
  }
  if (add.length) {
    const data = await cf<{ operation_id?: string }>(
      config,
      'POST',
      `/accounts/${config.accountId}/rules/lists/${listId}/items`,
      add,
    );
    await waitForOperation(config, data.result?.operation_id);
  }
  return { added: add.length, removed: deleteIds.size };
}

export type ImportedRedirect = RedirectInput & { subpathMatching: boolean; preservePathSuffix: boolean };

/**
 * Read the environment's list so the Vault can show what is already live.
 * Only items on this environment's host are read; a target on the same host
 * is stored as a path, so it stays on the right site if published elsewhere.
 */
export async function readRedirects(environment: RedirectEnvironment): Promise<{ items: ImportedRedirect[]; skipped: number }> {
  const config = requireConfig(environment);
  const list = await findList(config);
  if (!list) return { items: [], skipped: 0 };

  const items: ImportedRedirect[] = [];
  let skipped = 0;
  for (const item of await listItems(config, list.id)) {
    const redirect = item.redirect;
    const source = redirect?.source_url?.replace(/^https?:\/\//i, '') ?? '';
    const slash = source.indexOf('/');
    const host = (slash === -1 ? source : source.slice(0, slash)).toLowerCase();
    const path = slash === -1 ? '/' : source.slice(slash);
    if (!redirect?.target_url || host !== config.host || path === '/' || redirect.include_subdomains) {
      skipped += 1;
      continue;
    }
    let target = redirect.target_url;
    try {
      const url = new URL(target);
      if (url.hostname.toLowerCase() === config.host) target = `${url.pathname}${url.search}${url.hash}`;
    } catch {
      skipped += 1;
      continue;
    }
    items.push({
      sourcePath: path,
      targetUrl: target,
      statusCode: (redirect.status_code === 302 || redirect.status_code === 307 ? 302 : 301) as RedirectStatusCode,
      preserveQuery: redirect.preserve_query_string !== false,
      subpathMatching: Boolean(redirect.subpath_matching),
      preservePathSuffix: Boolean(redirect.preserve_path_suffix),
    });
  }
  return { items, skipped };
}
