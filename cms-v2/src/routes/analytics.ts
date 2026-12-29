import { Router } from 'express';
import { authGuard, requireRole } from '../middleware/authGuard';
import { trackPageRateLimit, visitIpRateLimit } from '../middleware/rateLimit';
import {
  compareTrackingTables,
  isTrackingPreset,
  trackingCustomBounds,
  trackingPresetBounds,
  trackingPreviousBounds,
  type TrackingRange,
  type TrackingTables,
} from '../../shared/siteTracking';
import { buildTrackingBreakdown, buildTrackingReport, recordTrackingVisit } from '../models/siteTracking';
import { buildPathReport, recordSessionPage } from '../models/sitePath';
import { listTrackingNames } from '../models/siteUrl';
import { applyPageTrackingNames, trackingLookupPath } from '../../shared/pageTracking';
import { cleanPathFilter, isPathOutcome, pathSessionPageSize, type PathOutcome, type PathReport } from '../../shared/pathScore';
import { loadTrackingSales } from '../models/trackingSales';
import type { TrackingSales } from '../../shared/ga4Report';
import { loadGa4Traffic } from '../services/ga4Report';
import { CheckoutFollowupResendError, listFailedPaymentsForVault, resendFailedPaymentEmail } from '../services/checkoutFollowups';
import { recordSiteVisitor } from '../models/siteAnalytics';
import { detectClientIpFromRequest, detectCountryFromRequest } from '../services/geoDetection';
import { proxySecretMatches } from '../services/proxySecret';
import {
  TRACKING_CHANNELS,
  TRACKING_CONSENT_REGIONS,
  classifyTrackingVisit,
  parseTrackingVisit,
  trackingAllowed,
} from '../services/siteTracking';

const router = Router();
const EMPTY_SALES: TrackingSales = { orders: 0, totals: [], products: [], channels: [] };

function withoutSalesFigures<T extends { enrolments: unknown[]; enrolmentChannels: unknown[]; previousEnrolments?: unknown[]; previousEnrolmentChannels?: unknown[] }>(
  role: string | undefined,
  report: T,
): T {
  if (role === 'admin') return report;
  return { ...report, enrolments: [], enrolmentChannels: [], previousEnrolments: [], previousEnrolmentChannels: [] };
}

function allowVisitCors(res: { setHeader: (name: string, value: string) => void }): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
}

router.options('/visit', (_req, res) => {
  allowVisitCors(res);
  res.status(204).end();
});

router.post('/visit', visitIpRateLimit, async (req, res) => {
  allowVisitCors(res);
  res.setHeader('Cache-Control', 'no-store');
  const ip = detectClientIpFromRequest(req);
  if (!ip) {
    res.status(204).end();
    return;
  }
  try {
    await recordSiteVisitor(ip, String(req.get('user-agent') ?? ''));
  } catch (err) {
    console.error('[analytics] visit record failed', err instanceof Error ? err.message : err);
  }
  res.status(204).end();
});

router.post('/track', trackPageRateLimit, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!proxySecretMatches(req.get('x-vls-proxy-secret'))) {
    res.status(200).json({ ok: true, recorded: false });
    return;
  }
  const ip = detectClientIpFromRequest(req);
  const country = detectCountryFromRequest(req).countryCode;
  const visit = parseTrackingVisit(req.body);
  if (!ip || !trackingAllowed(visit.consent, country, TRACKING_CONSENT_REGIONS)) {
    res.status(200).json({ ok: true, recorded: false });
    return;
  }
  try {
    const classified = classifyTrackingVisit(visit);
    const userAgent = String(req.get('user-agent') ?? '');
    await recordTrackingVisit(ip, userAgent, classified, country);
    await recordSessionPage(ip, userAgent, visit.sessionId, classified, country);
    res.status(200).json({ ok: true, recorded: true });
  } catch (err) {
    console.error('[analytics] track record failed', err instanceof Error ? err.message : err);
    res.status(200).json({ ok: true, recorded: false });
  }
});

router.get('/ga4', authGuard, requireRole('admin', 'analyst'), async (req, res, next) => {
  try {
    const requested = String(req.query.range ?? 'this_month');
    res.setHeader('Cache-Control', 'no-store');
    const bounds = requested === 'custom'
      ? trackingCustomBounds(String(req.query.start ?? ''), String(req.query.end ?? ''))
      : trackingPresetBounds(isTrackingPreset(requested) ? requested : 'this_month');
    if (!bounds) {
      res.status(400).json({ ok: false, error: 'Choose a start date and an end date within one year.' });
      return;
    }
    const range = requested === 'custom' ? 'custom' : (isTrackingPreset(requested) ? requested : 'this_month');
    const includeSales = req.user?.role === 'admin';
    const [traffic, sales] = await Promise.all([
      loadGa4Traffic(bounds.start, bounds.end),
      includeSales ? loadTrackingSales(bounds.start, bounds.end) : Promise.resolve(EMPTY_SALES),
    ]);
    res.json({ ok: true, data: { range, start: bounds.start, end: bounds.end, traffic, sales } });
  } catch (err) {
    next(err);
  }
});

async function namedLandingPages<T extends { landingPages: { label: string; visitors: number }[] }>(report: T): Promise<T> {
  try {
    const names = await listTrackingNames();
    if (Object.keys(names).length === 0) return report;
    const named = applyPageTrackingNames(
      report.landingPages.map(row => ({ label: row.label, value: row.visitors })),
      names,
    );
    return { ...report, landingPages: named.map(row => ({ label: row.label, visitors: row.value })) };
  } catch (err) {
    console.error('[tracking-names]', err instanceof Error ? err.message : err);
    return report;
  }
}

function pageLabel(path: string, names: Record<string, string>): string {
  const key = trackingLookupPath(path);
  return (key && names[key]) || path;
}

router.get('/paths', authGuard, requireRole('admin', 'analyst'), async (req, res, next) => {
  try {
    const requested = String(req.query.range ?? 'this_month');
    res.setHeader('Cache-Control', 'no-store');
    const bounds = requested === 'custom'
      ? trackingCustomBounds(String(req.query.start ?? ''), String(req.query.end ?? ''))
      : trackingPresetBounds(isTrackingPreset(requested) ? requested : 'this_month');
    if (!bounds) {
      res.status(400).json({ ok: false, error: 'Choose a start date and an end date within one year.' });
      return;
    }
    const range = requested === 'custom' ? 'custom' : (isTrackingPreset(requested) ? requested : 'this_month');
    const requestedOutcome = String(req.query.outcome ?? 'all');
    const outcome: PathOutcome = isPathOutcome(requestedOutcome) ? requestedOutcome : 'all';
    const requestedPage = Number(req.query.page);
    const page = Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 10000 ? requestedPage : 1;
    const pageSize = pathSessionPageSize(req.query.pageSize);
    const pathFilter = cleanPathFilter(req.query.path);
    const report = await buildPathReport(bounds, outcome, page, pageSize, pathFilter);
    let names: Record<string, string> = {};
    try {
      names = await listTrackingNames();
    } catch (err) {
      console.error('[tracking-names]', err instanceof Error ? err.message : err);
    }
    const data: PathReport = {
      range,
      start: bounds.start,
      end: bounds.end,
      sessions: report.sessions,
      paid: report.paid,
      dropped: report.dropped,
      scores: report.scores.map(row => ({ ...row, label: pageLabel(row.path, names) })),
      rows: report.rows.map(row => {
        const exitPage = row.converted ? null : (row.pages[row.pages.length - 1] ?? null);
        return {
          id: row.id,
          startedAt: row.startedAt,
          channel: row.channel,
          country: row.country,
          device: row.device,
          locale: row.locale,
          pages: row.pages.map(page => ({
            path: page.path,
            label: pageLabel(page.path, names),
            viewedAt: page.viewedAt,
          })),
          converted: row.converted,
          exitPath: exitPage?.path ?? null,
          exitLabel: exitPage ? pageLabel(exitPage.path, names) : null,
        };
      }),
      page: report.page,
      pageSize: report.pageSize,
      total: report.total,
    };
    res.json({ ok: true, data });
  } catch (err) {
    next(err);
  }
});

function trackingRangeFrom(query: { range?: unknown }): TrackingRange {
  const requested = String(query.range ?? 'this_month');
  return requested === 'custom' ? 'custom' : isTrackingPreset(requested) ? requested : 'this_month';
}

/** Counts the comparison period too and puts its figure on every row. */
async function withComparison<T extends TrackingTables>(
  current: Promise<T>,
  bounds: { start: string; end: string },
  range: TrackingRange,
  channels: string[] | null,
): Promise<T> {
  const previousBounds = trackingPreviousBounds(bounds, range);
  const [now, before] = await Promise.all([
    current.then(namedLandingPages),
    buildTrackingBreakdown(previousBounds, channels).then(namedLandingPages),
  ]);
  return compareTrackingTables(now, before, previousBounds);
}

router.get('/tracking', authGuard, requireRole('admin', 'analyst'), async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const bounds = failedPaymentBounds(req.query);
    if (!bounds) {
      res.status(400).json({ ok: false, error: 'Choose a start date and an end date within one year.' });
      return;
    }
    const range = trackingRangeFrom(req.query);
    const includeSales = req.user?.role === 'admin';
    const previousBounds = includeSales ? trackingPreviousBounds(bounds, range) : undefined;
    const report = await withComparison(buildTrackingReport(range, bounds, previousBounds), bounds, range, null);
    res.json({ ok: true, data: withoutSalesFigures(req.user?.role, report) });
  } catch (err) {
    next(err);
  }
});

// The headline figures and tables under the Visits chart, counted only for the channels ticked above it.
router.get('/tracking/breakdown', authGuard, requireRole('admin', 'analyst'), async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const bounds = failedPaymentBounds(req.query);
    if (!bounds) {
      res.status(400).json({ ok: false, error: 'Choose a start date and an end date within one year.' });
      return;
    }
    const known = new Set<string>(TRACKING_CHANNELS);
    const channels = String(req.query.channels ?? '')
      .split(',')
      .map(name => name.trim())
      .filter(name => known.has(name));
    res.json({ ok: true, data: await withComparison(buildTrackingBreakdown(bounds, channels), bounds, trackingRangeFrom(req.query), channels) });
  } catch (err) {
    next(err);
  }
});

function failedPaymentBounds(query: { range?: unknown; start?: unknown; end?: unknown }): { start: string; end: string } | null {
  const requested = String(query.range ?? 'this_month');
  if (requested === 'custom') {
    return trackingCustomBounds(String(query.start ?? ''), String(query.end ?? ''));
  }
  const range = isTrackingPreset(requested) ? requested : 'this_month';
  return trackingPresetBounds(range);
}

router.get('/failed-payments', authGuard, requireRole('admin'), async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const bounds = failedPaymentBounds(req.query);
    if (!bounds) {
      res.status(400).json({ ok: false, error: 'Choose a start date and an end date within one year.' });
      return;
    }
    const rows = await listFailedPaymentsForVault(bounds.start, bounds.end);
    res.json({ ok: true, data: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/failed-payments/:id/resend', authGuard, requireRole('admin'), async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ ok: false, error: 'That failed payment could not be found.' });
    return;
  }
  try {
    const row = await resendFailedPaymentEmail(id);
    res.json({ ok: true, data: row });
  } catch (err) {
    if (err instanceof CheckoutFollowupResendError) {
      res.status(err.status).json({ ok: false, error: err.message });
      return;
    }
    next(err);
  }
});

export default router;
