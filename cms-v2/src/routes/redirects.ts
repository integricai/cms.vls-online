import { Router, type Request, type Response, type NextFunction } from 'express';
import { authGuard, requireRole } from '../middleware/authGuard';
import { createActivityLog } from '../models/activityLog';
import {
  createRedirect,
  deleteRedirect,
  getRedirect,
  getRedirectBySource,
  getRedirectsByIds,
  importRedirects,
  listRedirects,
  markLive,
  setEnabled,
  setLastError,
  updateRedirect,
  upsertRedirects,
} from '../models/siteRedirect';
import {
  CloudflareRedirectError,
  listRedirectEnvironments,
  readRedirects,
  redirectHosts,
  syncRedirects,
} from '../services/cloudflareBulkRedirects';
import {
  normalizeRedirectInput,
  RedirectInputError,
  type RedirectEnvironment,
  type RedirectInput,
  type RedirectPublishTarget,
  type SiteRedirect,
} from '../../shared/redirects';

// Same people as Settings → Cache.
const router = Router();
router.use(authGuard);
router.use(requireRole('admin'));

const MAX_BULK_ROWS = 2000;

function who(req: Request): string {
  return req.user?.email || req.user?.username || 'unknown';
}

async function log(req: Request, action: string, summary: string, after?: unknown): Promise<void> {
  try {
    await createActivityLog({
      userId: req.user?.userId ?? null,
      userEmail: req.user?.email ?? null,
      username: req.user?.username ?? null,
      userRole: req.user?.role ?? null,
      action,
      componentKey: 'site-redirects',
      componentName: 'Redirects',
      summary,
      changedPaths: [],
      afterJson: after,
      ipAddress: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
    });
  } catch {
    // The activity log must never block a redirect change.
  }
}

function parseIds(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(Number).filter(id => Number.isInteger(id) && id > 0))];
}

function parseEnvironment(value: unknown): RedirectEnvironment | null {
  return value === 'staging' || value === 'production' ? value : null;
}

function parsePublishTarget(value: unknown): RedirectPublishTarget {
  return value === 'staging' || value === 'production' ? value : 'none';
}

function handleError(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof RedirectInputError) return res.status(400).json({ ok: false, error: err.message });
  if (err instanceof CloudflareRedirectError) return res.status(err.status).json({ ok: false, error: err.message });
  if ((err as { code?: string })?.code === '23505') {
    return res.status(409).json({ ok: false, error: 'A redirect for that old URL already exists.' });
  }
  return next(err);
}

/** Publishing to production also publishes to staging, so the two never disagree. */
function environmentsFor(target: RedirectEnvironment): RedirectEnvironment[] {
  return target === 'production' ? ['staging', 'production'] : ['staging'];
}

/**
 * Push rows to Cloudflare and record which environments they are live on.
 * Stops at the first failing environment and stores the error on the rows.
 */
async function publish(rows: SiteRedirect[], target: RedirectEnvironment, by: string): Promise<void> {
  const ids = rows.map(row => row.id);
  for (const environment of environmentsFor(target)) {
    try {
      await syncRedirects(environment, { upsert: rows, removePaths: [] });
    } catch (err) {
      await setLastError(ids, err instanceof Error ? err.message : 'Cloudflare update failed');
      throw err;
    }
    await markLive(ids, environment, true, by);
  }
}

async function unpublish(rows: SiteRedirect[], environments: RedirectEnvironment[], by: string): Promise<void> {
  for (const environment of environments) {
    const live = rows.filter(row => (environment === 'production' ? row.productionLive : row.stagingLive));
    if (!live.length) continue;
    try {
      await syncRedirects(environment, { upsert: [], removePaths: live.map(row => row.sourcePath) });
    } catch (err) {
      await setLastError(live.map(row => row.id), err instanceof Error ? err.message : 'Cloudflare update failed');
      throw err;
    }
    await markLive(live.map(row => row.id), environment, false, by);
  }
}

/** After an edit, bring every environment the row is live on up to date. */
async function republish(row: SiteRedirect, oldSourcePath: string | null, by: string): Promise<void> {
  const live: RedirectEnvironment[] = [];
  if (row.stagingLive) live.push('staging');
  if (row.productionLive) live.push('production');
  for (const environment of live) {
    try {
      await syncRedirects(environment, {
        upsert: [row],
        removePaths: oldSourcePath && oldSourcePath !== row.sourcePath ? [oldSourcePath] : [],
      });
    } catch (err) {
      await setLastError([row.id], err instanceof Error ? err.message : 'Cloudflare update failed');
      throw err;
    }
    await markLive([row.id], environment, true, by);
  }
}

router.get('/', async (_req, res, next) => {
  try {
    const redirects = await listRedirects();
    return res.json({ ok: true, data: { environments: listRedirectEnvironments(), redirects } });
  } catch (err) {
    return handleError(err, res, next);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const input = normalizeRedirectInput(req.body ?? {}, redirectHosts());
    const publishTo = parsePublishTarget(req.body?.publish);
    if (await getRedirectBySource(input.sourcePath)) {
      return res.status(409).json({ ok: false, error: `A redirect for ${input.sourcePath} already exists. Edit that row instead.` });
    }
    const created = await createRedirect(input, who(req));
    await log(req, 'redirect.create', `Added redirect ${input.sourcePath} → ${input.targetUrl}`, input);
    if (publishTo !== 'none') {
      try {
        await publish([created], publishTo, who(req));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Cloudflare update failed';
        return res.status(502).json({ ok: false, error: `Saved, but not published: ${message}` });
      }
    }
    return res.status(201).json({ ok: true, data: await getRedirect(created.id) });
  } catch (err) {
    return handleError(err, res, next);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await getRedirect(id);
    if (!existing) return res.status(404).json({ ok: false, error: 'Redirect not found' });
    const input = normalizeRedirectInput(req.body ?? {}, redirectHosts());
    if (input.sourcePath !== existing.sourcePath && await getRedirectBySource(input.sourcePath)) {
      return res.status(409).json({ ok: false, error: `A redirect for ${input.sourcePath} already exists.` });
    }
    const updated = await updateRedirect(id, input, who(req));
    if (!updated) return res.status(404).json({ ok: false, error: 'Redirect not found' });
    await log(req, 'redirect.update', `Edited redirect ${existing.sourcePath} → ${input.sourcePath} → ${input.targetUrl}`, input);
    try {
      await republish(updated, existing.sourcePath, who(req));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Cloudflare update failed';
      return res.status(502).json({ ok: false, error: `Saved, but Cloudflare was not updated: ${message}` });
    }
    return res.json({ ok: true, data: await getRedirect(id) });
  } catch (err) {
    return handleError(err, res, next);
  }
});

/** body: { ids, environment: 'staging' | 'production' } */
router.post('/publish', async (req, res, next) => {
  try {
    const ids = parseIds(req.body?.ids);
    const environment = parseEnvironment(req.body?.environment);
    if (!ids.length || !environment) {
      return res.status(400).json({ ok: false, error: 'Choose redirects and staging or production.' });
    }
    const rows = await getRedirectsByIds(ids);
    await publish(rows, environment, who(req));
    await log(req, 'redirect.publish', `Published ${rows.length} redirect(s) to ${environment}`, { ids, environment });
    return res.json({ ok: true, data: { redirects: await getRedirectsByIds(ids) } });
  } catch (err) {
    return handleError(err, res, next);
  }
});

/**
 * body: { ids, action: 'unpublish-production' | 'disable' | 'enable' }
 * unpublish-production keeps staging live (amber). disable takes the redirect
 * off both and marks it disabled (red).
 */
router.post('/status', async (req, res, next) => {
  try {
    const ids = parseIds(req.body?.ids);
    const action = String(req.body?.action ?? '');
    if (!ids.length) return res.status(400).json({ ok: false, error: 'Choose at least one redirect.' });
    const rows = await getRedirectsByIds(ids);

    if (action === 'unpublish-production') {
      await unpublish(rows, ['production'], who(req));
    } else if (action === 'disable') {
      await unpublish(rows, ['production', 'staging'], who(req));
      await setEnabled(ids, false, who(req));
    } else if (action === 'enable') {
      await setEnabled(ids, true, who(req));
    } else {
      return res.status(400).json({ ok: false, error: 'Unknown action' });
    }
    await log(req, `redirect.${action}`, `${action} on ${rows.length} redirect(s)`, { ids });
    return res.json({ ok: true, data: { redirects: await getRedirectsByIds(ids) } });
  } catch (err) {
    return handleError(err, res, next);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await getRedirect(id);
    if (!existing) return res.status(404).json({ ok: false, error: 'Redirect not found' });
    await unpublish([existing], ['production', 'staging'], who(req));
    await deleteRedirect(id);
    await log(req, 'redirect.delete', `Deleted redirect ${existing.sourcePath}`, existing);
    return res.json({ ok: true, data: { id } });
  } catch (err) {
    return handleError(err, res, next);
  }
});

/**
 * Bulk upload. body: { rows: [{ sourcePath, targetUrl, statusCode, preserveQuery }], publish }
 * Rows with the same old URL as an existing redirect replace it.
 */
router.post('/bulk', async (req, res, next) => {
  try {
    const raw: unknown[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!raw.length) return res.status(400).json({ ok: false, error: 'The file has no redirects.' });
    if (raw.length > MAX_BULK_ROWS) {
      return res.status(400).json({ ok: false, error: `Upload at most ${MAX_BULK_ROWS} redirects at a time.` });
    }
    const hosts = redirectHosts();
    const errors: Array<{ row: number; error: string }> = [];
    const bySource = new Map<string, RedirectInput>();
    raw.forEach((item, index) => {
      try {
        const input = normalizeRedirectInput((item ?? {}) as Record<string, unknown>, hosts);
        bySource.set(input.sourcePath, input);
      } catch (err) {
        errors.push({ row: index + 1, error: err instanceof Error ? err.message : 'Invalid row' });
      }
    });
    if (errors.length) {
      return res.status(400).json({ ok: false, error: `${errors.length} row(s) need fixing before upload.`, data: { errors } });
    }

    const publishTo = parsePublishTarget(req.body?.publish);
    const written = await upsertRedirects([...bySource.values()], who(req));
    const created = written.filter(item => item.created).length;
    await log(req, 'redirect.bulk', `Uploaded ${written.length} redirect(s) (${created} new)`, { publish: publishTo });

    try {
      // Live rows whose target changed must change in Cloudflare too.
      for (const environment of ['staging', 'production'] as RedirectEnvironment[]) {
        const stale = written
          .filter(item => item.changed)
          .map(item => item.redirect)
          .filter(row => (environment === 'production' ? row.productionLive : row.stagingLive));
        if (stale.length) {
          await syncRedirects(environment, { upsert: stale, removePaths: [] });
          await markLive(stale.map(row => row.id), environment, true, who(req));
        }
      }
      if (publishTo !== 'none') await publish(written.map(item => item.redirect), publishTo, who(req));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Cloudflare update failed';
      return res.status(502).json({ ok: false, error: `Saved ${written.length} redirect(s), but Cloudflare was not fully updated: ${message}` });
    }

    return res.json({
      ok: true,
      data: { saved: written.length, created, updated: written.length - created, published: publishTo },
    });
  } catch (err) {
    return handleError(err, res, next);
  }
});

/** Copy what is already in the Cloudflare lists into the Vault table. */
router.post('/import', async (req, res, next) => {
  try {
    const result: Record<string, { created: number; updated: number; skipped: number; lists: Record<string, number> }> = {};
    for (const environment of ['production', 'staging'] as RedirectEnvironment[]) {
      const { items, skipped } = await readRedirects(environment);
      const counts = await importRedirects(environment, items, who(req));
      const lists: Record<string, number> = {};
      const main = listRedirectEnvironments().find(item => item.id === environment)?.listName ?? 'main';
      for (const item of items) {
        const name = item.productionList ?? main;
        lists[name] = (lists[name] ?? 0) + 1;
      }
      result[environment] = { ...counts, skipped, lists };
    }
    await log(req, 'redirect.import', 'Imported redirects from Cloudflare', result);
    return res.json({ ok: true, data: result });
  } catch (err) {
    return handleError(err, res, next);
  }
});

export default router;
