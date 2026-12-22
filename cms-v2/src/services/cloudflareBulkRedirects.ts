/**
 * Cloudflare Bulk Redirects for Vault → Settings → Redirects.
 *
 * Each environment has its own redirect list. Source URLs carry the
 * environment's host (staging.vls-online.com/old-page or vls-online.com/old-page),
 * so one Cloudflare account and zone can serve both. Items are added and removed
 * one by one, by source URL: anything added to a list by hand in Cloudflare is
 * left alone.
 *
 * Production has more than one list: new redirects go to the main list, and
 * the older storyblok_legacy_redirects list is read and updated too. A row
 * remembers its list (site_redirects.production_list). Publishing a path
 * clears that path from the environment's other lists, so one old URL is
 * never in two lists. A www.<host> copy of an item is kept in step with it.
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
  /** Comma-separated extra lists the Vault also reads and updates. */
  extraListsEnv: string;
  defaultExtraLists: string[];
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
    extraListsEnv: 'CLOUDFLARE_STAGING_EXTRA_REDIRECT_LISTS',
    defaultExtraLists: [],
    prefix: 'CLOUDFLARE_STAGING_',
  },
  production: {
    label: 'Production',
    hostEnv: 'PRODUCTION_REDIRECT_HOST',
    defaultHost: 'vls-online.com',
    listEnv: 'CLOUDFLARE_PRODUCTION_REDIRECT_LIST',
    // The list the old-URL redirects were imported into in Nov 2026.
    defaultList: 'vertex_learning_solutions_redirects',
    extraListsEnv: 'CLOUDFLARE_PRODUCTION_EXTRA_REDIRECT_LISTS',
    // Redirects from the Storyblok migration, with www. copies. Its rule runs after the main list's.
    defaultExtraLists: ['storyblok_legacy_redirects'],
    prefix: 'CLOUDFLARE_PRODUCTION_',
  },
};

export type CloudflareEnvConfig = {
  environment: RedirectEnvironment;
  label: string;
  token: string;
  accountId: string;
  host: string;
  /** Main list: new redirects are published here. */
  listName: string;
  /** Main list first, then the extra lists. */
  lists: string[];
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

function listNames(environment: RedirectEnvironment): { main: string; extra: string[] } {
  const settings = ENVIRONMENTS[environment];
  const main = env(settings.listEnv) || settings.defaultList;
  const configured = process.env[settings.extraListsEnv];
  const extra = (configured === undefined ? settings.defaultExtraLists : configured.split(','))
    .map(name => name.trim())
    .filter(name => name && name !== main);
  return { main, extra: [...new Set(extra)] };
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
    listName: listNames(environment).main,
    lists: [listNames(environment).main, ...listNames(environment).extra],
  };
}

export function listRedirectEnvironments(): RedirectEnvironmentInfo[] {
  return (Object.keys(ENVIRONMENTS) as RedirectEnvironment[]).map(id => {
    const config = resolveCloudflareEnv(id);
    return {
      id,
      label: ENVIRONMENTS[id].label,
      host: redirectHost(id),
      listName: listNames(id).main,
      extraLists: listNames(id).extra,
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

async function fetchLists(config: CloudflareEnvConfig): Promise<Map<string, RedirectList>> {
  const data = await cf<RedirectList[]>(config, 'GET', `/accounts/${config.accountId}/rules/lists`);
  const found = new Map<string, RedirectList>();
  for (const list of data.result ?? []) {
    if (!config.lists.includes(list.name)) continue;
    if (list.kind !== 'redirect') {
      throw new CloudflareRedirectError(`${config.label} Cloudflare list ${list.name} is not a redirect list.`, 409);
    }
    found.set(list.name, list);
  }
  return found;
}

async function createList(config: CloudflareEnvConfig, name: string): Promise<string> {
  const created = await cf<RedirectList>(config, 'POST', `/accounts/${config.accountId}/rules/lists`, {
    name,
    kind: 'redirect',
    description: `Vault redirects (${config.label.toLowerCase()})`,
  });
  if (!created.result?.id) throw new CloudflareRedirectError(`${config.label} Cloudflare did not return a list id.`);
  return created.result.id;
}

/** A Bulk Redirect rule must point at the list, or the list does nothing. */
async function ensureRule(config: CloudflareEnvConfig, listName: string): Promise<void> {
  const entrypoint = `/accounts/${config.accountId}/rulesets/phases/${REDIRECT_PHASE}/entrypoint`;
  const rule: Rule = {
    action: 'redirect',
    enabled: true,
    description: `Vault redirects (${config.label.toLowerCase()})`,
    expression: `http.request.full_uri in $${listName}`,
    action_parameters: { from_list: { name: listName, key: 'http.request.full_uri' } },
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
  const existing = (ruleset.rules ?? []).find(item => item.action_parameters?.from_list?.name === listName);
  if (!existing) {
    await cf(config, 'POST', `/accounts/${config.accountId}/rulesets/${ruleset.id}/rules`, rule);
    return;
  }
  if (existing.enabled === false) {
    throw new CloudflareRedirectError(
      `${config.label} Cloudflare: the Bulk Redirect rule for ${listName} is turned off. Turn it on in Cloudflare → Bulk Redirects.`,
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

function wwwHost(host: string): string {
  return host.startsWith('www.') ? host : `www.${host}`;
}

/** host and path of a source URL, lower-cased host, scheme dropped. */
function splitSource(value: string | undefined): { host: string; path: string } {
  const source = (value ?? '').replace(/^https?:\/\//i, '');
  const slash = source.indexOf('/');
  return {
    host: (slash === -1 ? source : source.slice(0, slash)).toLowerCase(),
    path: slash === -1 ? '/' : source.slice(slash),
  };
}

type Redirectable = Pick<SiteRedirect, 'sourcePath' | 'targetUrl' | 'statusCode' | 'preserveQuery' | 'subpathMatching' | 'preservePathSuffix'>;

export function buildListItem(config: Pick<CloudflareEnvConfig, 'host'>, redirect: Redirectable): ListItemBody {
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
    && splitSource(current!.source_url).host === splitSource(wanted.source_url).host
    && current!.target_url === wanted.target_url
    && current!.status_code === wanted.status_code
    && Boolean(current!.preserve_query_string) === wanted.preserve_query_string
    && Boolean(current!.subpath_matching) === wanted.subpath_matching
    && Boolean(current!.preserve_path_suffix) === wanted.preserve_path_suffix
    && !current!.include_subdomains;
}

type LoadedList = { name: string; id: string; items: ListItem[] };

/**
 * Work out the list changes for one sync, without calling Cloudflare.
 * `lists` are the environment's lists that exist, main list first.
 * Exported for the tests.
 */
export function planSync(
  config: Pick<CloudflareEnvConfig, 'host' | 'listName'>,
  lists: LoadedList[],
  change: { upsert: Array<Redirectable & { productionList?: string | null }>; removePaths: string[] },
): { deletes: Map<string, Set<string>>; adds: Map<string, ListItemBody[]> } {
  const hosts = new Set([config.host, wwwHost(config.host)]);
  const deletes = new Map<string, Set<string>>();
  const adds = new Map<string, ListItemBody[]>();
  const names = new Set(lists.map(list => list.name));

  const itemsFor = (path: string) => lists.flatMap(list => list.items
    .filter(item => {
      const source = splitSource(item.redirect?.source_url);
      return hosts.has(source.host) && source.path.toLowerCase() === path.toLowerCase();
    })
    .map(item => ({ list: list.name, item })));
  const drop = (list: string, id: string) => {
    if (!deletes.has(list)) deletes.set(list, new Set());
    deletes.get(list)!.add(id);
  };

  const upsertPaths = new Set(change.upsert.map(row => row.sourcePath.toLowerCase()));
  for (const path of change.removePaths) {
    if (upsertPaths.has(path.toLowerCase())) continue;
    for (const found of itemsFor(path)) drop(found.list, found.item.id);
  }

  for (const row of change.upsert) {
    // A list that has gone from Cloudflare falls back to the main list.
    const target = row.productionList && names.has(row.productionList) ? row.productionList : config.listName;
    const current = itemsFor(row.sourcePath);
    const wanted = [buildListItem(config, row)];
    // Keep the www. copy that the older lists carry for each URL.
    if (config.host !== wwwHost(config.host)
      && current.some(found => splitSource(found.item.redirect?.source_url).host === wwwHost(config.host))) {
      wanted.push(buildListItem({ host: wwwHost(config.host) }, row));
    }
    const unchanged = current.length === wanted.length
      && current.every(found => found.list === target)
      && wanted.every(body => current.some(found => itemMatches(found.item, body)));
    if (unchanged) continue;
    for (const found of current) drop(found.list, found.item.id);
    if (!adds.has(target)) adds.set(target, []);
    adds.get(target)!.push(...wanted);
  }
  return { deletes, adds };
}

/**
 * Make the environment's lists match: `upsert` rows are added or replaced in
 * their list, `removePaths` are taken out of every managed list. Other items
 * are not touched.
 */
export async function syncRedirects(
  environment: RedirectEnvironment,
  change: { upsert: SiteRedirect[]; removePaths: string[] },
): Promise<{ added: number; removed: number }> {
  if (!change.upsert.length && !change.removePaths.length) return { added: 0, removed: 0 };
  const config = requireConfig(environment);
  const existing = await fetchLists(config);
  if (!existing.has(config.listName) && change.upsert.length) {
    const id = await createList(config, config.listName);
    existing.set(config.listName, { id, name: config.listName, kind: 'redirect' });
  }

  const lists: LoadedList[] = [];
  for (const name of config.lists) {
    const list = existing.get(name);
    if (list) lists.push({ name, id: list.id, items: await listItems(config, list.id) });
  }
  const { deletes, adds } = planSync(config, lists, {
    upsert: environment === 'production' ? change.upsert : change.upsert.map(row => ({ ...row, productionList: null })),
    removePaths: change.removePaths,
  });

  let added = 0;
  let removed = 0;
  for (const list of lists) {
    const ids = deletes.get(list.name);
    if (ids?.size) {
      const data = await cf<{ operation_id?: string }>(
        config,
        'DELETE',
        `/accounts/${config.accountId}/rules/lists/${list.id}/items`,
        { items: [...ids].map(id => ({ id })) },
      );
      await waitForOperation(config, data.result?.operation_id);
      removed += ids.size;
    }
  }
  for (const list of lists) {
    const items = adds.get(list.name);
    if (!items?.length) continue;
    await ensureRule(config, list.name);
    const data = await cf<{ operation_id?: string }>(
      config,
      'POST',
      `/accounts/${config.accountId}/rules/lists/${list.id}/items`,
      items,
    );
    await waitForOperation(config, data.result?.operation_id);
    added += items.length;
  }
  return { added, removed };
}

export type ImportedRedirect = RedirectInput & {
  subpathMatching: boolean;
  preservePathSuffix: boolean;
  /** null = the main list. */
  productionList: string | null;
};

/**
 * Read the environment's lists so the Vault can show what is already live.
 * Lists are read in rule order (main list first); when a path is in more than
 * one list, the first wins, as it does for visitors. Items on www.<host> are
 * read as the same redirect. A target on the same host is stored as a path,
 * so it stays on the right site if published elsewhere.
 */
export async function readRedirects(environment: RedirectEnvironment): Promise<{ items: ImportedRedirect[]; skipped: number }> {
  const config = requireConfig(environment);
  const existing = await fetchLists(config);
  const www = wwwHost(config.host);

  const byPath = new Map<string, ImportedRedirect & { fromWww: boolean }>();
  let skipped = 0;
  for (const name of config.lists) {
    const list = existing.get(name);
    if (!list) continue;
    const seenHere = new Set<string>();
    for (const item of await listItems(config, list.id)) {
      const redirect = item.redirect;
      const { host, path } = splitSource(redirect?.source_url);
      if (!redirect?.target_url || (host !== config.host && host !== www) || path === '/' || redirect.include_subdomains) {
        skipped += 1;
        continue;
      }
      let target = redirect.target_url;
      try {
        const url = new URL(target);
        const targetHost = url.hostname.toLowerCase();
        if (targetHost === config.host || (host === www && targetHost === www)) {
          target = `${url.pathname}${url.search}${url.hash}`;
        }
      } catch {
        skipped += 1;
        continue;
      }
      const key = path.toLowerCase();
      const current = byPath.get(key);
      // First list wins; inside a list the apex item beats its www. copy.
      if (current && !(seenHere.has(key) && current.fromWww && host === config.host)) continue;
      seenHere.add(key);
      byPath.set(key, {
        sourcePath: path,
        targetUrl: target,
        statusCode: (redirect.status_code === 302 || redirect.status_code === 307 ? 302 : 301) as RedirectStatusCode,
        preserveQuery: redirect.preserve_query_string !== false,
        subpathMatching: Boolean(redirect.subpath_matching),
        preservePathSuffix: Boolean(redirect.preserve_path_suffix),
        productionList: name === config.listName ? null : name,
        fromWww: host === www,
      });
    }
  }
  const items = [...byPath.values()].map(({ fromWww: _fromWww, ...item }) => item);
  return { items, skipped };
}
