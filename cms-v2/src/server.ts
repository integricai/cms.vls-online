import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

import express from 'express';
import cors from 'cors';
import { authGuard, requireRole } from './middleware/authGuard';
import authRouter from './routes/auth';
import snippetsRouter from './routes/snippets';
import contentRouter from './routes/content';
import usersRouter from './routes/users';
import publicRouter from './routes/public';
import blogRouter from './routes/blog';
import coursesRouter from './routes/courses';
import booksRouter from './routes/books';
import bookDiscountCodesRouter from './routes/bookDiscountCodes';
import adminPaymentsRouter from './routes/adminPayments';
import paymentOptionsRouter from './routes/paymentOptions';
import paymentsRouter, { paypalWebhookHandler, stripeWebhookHandler } from './routes/payments';
import { autoseoWebhookHandler } from './routes/autoseoWebhook';
import { freeEnrolHandler } from './routes/freeEnrol';
import coursePricingRouter from './routes/coursePricing';
import tutorsRouter from './routes/tutors';
import salesRouter from './routes/sales';
import studentsRouter from './routes/students';
import webinarsRouter from './routes/webinars';
import customPaymentOffersRouter from './routes/customPaymentOffers';
import retakeDiscountCodesRouter from './routes/retakeDiscountCodes';
import activityRouter from './routes/activity';
import trustpilotRouter from './routes/trustpilot';
import tableRouter from './routes/table';
import migrationRouter from './routes/migration';
import sitemapRouter from './routes/sitemap';
import cronRouter from './routes/cron';
import googleConversionsRouter from './routes/googleConversions';
import siteCacheRouter from './routes/siteCache';
import redirectsRouter from './routes/redirects';
import healthCheckRouter from './routes/healthCheck';
import systemLogsRouter from './routes/systemLogs';
import contactRouter from './routes/contact';
import analyticsRouter from './routes/analytics';
import experimentsRouter from './routes/experiments';
import { sendErrorAlert } from './utils/errorAlert';
import { createServerTiming } from './utils/serverTiming';
import { freeEnrolEmailRateLimit, freeEnrolIpRateLimit } from './middleware/rateLimit';
import { getContent, upsertContent } from './models/content';
import { listBlogPosts } from './models/blog';
import { getBlogAsset } from './models/blogAsset';
import { blogTopicSlug, renderBlogArticle, renderBlogLanding } from './services/blogRender';
import { listActiveCourses } from './models/course';
import { listCoursePrices } from './models/coursePrice';
import { listActiveGeoPricesByZenlerCourseId } from './models/courseGeoPrice';
import { buildCourseDisplayPricing } from './services/courseDisplayPricing';
import { detectClientIpFromRequest, detectCountryFromRequest } from './services/geoDetection';
import { isParityDealsTestRequest, parityDealsRuntimeStatus } from './services/parityDealsTest';
import { refreshGeoPricingCache } from './services/geoPricing';
import pricingRegionsRouter from './routes/pricingRegions';
import qualificationOfferRulesRouter from './routes/qualificationOfferRules';
import { listPublicBooks } from './models/book';
import { getBppBookDiscountPercent } from './services/bppBookDiscount';
import { createBookCheckoutUrl } from './services/bookCheckout';
import { parseCheckoutAttribution, type CheckoutAttribution } from './services/attribution';
import { resolveCheckoutReturnUrl } from './services/checkoutSiteUrl';
import { proxySecretMatches } from './services/proxySecret';
import { mapActiveCoursesForFinder } from './services/courseFinderPublish';

const app = express();
const PORT = Number(process.env.PORT ?? 3001);

function isAllowedVaultOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  const configured = (process.env.CORS_ORIGIN ?? '*').trim();
  if (configured === '*') return true;
  const allowed = configured.split(',').map(item => item.trim()).filter(Boolean);
  return allowed.includes(origin);
}

// ── Middleware ────────────────────────────────────────────────────

app.use(cors({
  origin(origin, callback) {
    callback(null, isAllowedVaultOrigin(origin));
  },
  credentials: true,
}));

app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), stripeWebhookHandler);
app.post('/api/payments/webhook/stripe', express.raw({ type: 'application/json' }), stripeWebhookHandler);
app.post('/api/payments/webhook/paypal', express.raw({ type: 'application/json' }), paypalWebhookHandler);
app.post('/api/autoseo/webhook', express.raw({ type: () => true, limit: '5mb' }), autoseoWebhookHandler);

app.use(express.json({
  limit: '10mb',
  verify: (req, _res, buf) => {
    (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
  },
}));

// ── Routes ────────────────────────────────────────────────────────

// The API host has nothing for search engines; crawling it only creates junk checkouts.
app.get('/robots.txt', (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.type('text/plain').send('User-agent: *\nDisallow: /\n');
});

app.get('/health', (_req, res) => {
  res.json({ ok: true, data: { status: 'ok', ts: new Date().toISOString() } });
});

// Public — no auth, must allow any origin (fetched from Zenler/external pages)
app.options('/api/publish-banner', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

app.get('/api/publish-banner', async (_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const row = await getContent('vls-banners');
    const data = row?.data && typeof row.data === 'object' ? row.data as { banners?: unknown[] } : {};
    return res.json({ banners: Array.isArray(data.banners) ? data.banners : [] });
  } catch (err) {
    next(err);
  }
});

app.options('/api/publish-header', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.status(204).end();
});

app.get('/api/publish-header', async (_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const row = await getContent('vls-header-config');
    const data = row?.data && typeof row.data === 'object' ? row.data as { config?: unknown } : {};
    return res.json({ config: data.config ?? null });
  } catch (err) {
    next(err);
  }
});

app.post('/api/publish-header', authGuard, requireRole('admin', 'assistant'), async (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const config = req.body?.config ?? null;
    const row = await upsertContent('vls-header-config', { config }, req.user!.userId);
    return res.json({ ok: true, data: row, config });
  } catch (err) {
    next(err);
  }
});

app.options('/api/publish-header-v2', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.status(204).end();
});

app.get('/api/publish-header-v2', async (_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const row = await getContent('vls-header-v2-config');
    const data = row?.data && typeof row.data === 'object' ? row.data as { config?: unknown } : {};
    return res.json({ config: data.config ?? null });
  } catch (err) {
    next(err);
  }
});

app.post('/api/publish-header-v2', authGuard, requireRole('admin', 'assistant'), async (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const config = req.body?.config ?? null;
    const row = await upsertContent('vls-header-v2-config', { config }, req.user!.userId);
    return res.json({ ok: true, data: row, config });
  } catch (err) {
    next(err);
  }
});

app.options('/api/publish-course-finder-banner', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

app.get('/api/publish-course-finder-banner', async (_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const [courses, configRow] = await Promise.all([
      listActiveCourses(),
      getContent('vls-course-finder-banner-config'),
    ]);
    const config = configRow?.data && typeof configRow.data === 'object' ? configRow.data : null;
    return res.json({
      courses: mapActiveCoursesForFinder(courses),
      config,
    });
  } catch (err) {
    next(err);
  }
});

app.options('/api/publish-course-prices', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

app.get('/api/publish-course-prices', async (_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  try {
    return res.json({ prices: await listCoursePrices() });
  } catch (err) {
    next(err);
  }
});

app.options('/api/publish-course-pricing/:zenlerCourseId', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

app.get('/api/publish-course-pricing/:zenlerCourseId', async (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Expose-Headers', 'Server-Timing');
  // Country/IP-specific — never share across visitors at the CDN edge.
  res.setHeader('Cache-Control', 'private, no-store');
  const timing = createServerTiming();
  try {
    const zenlerCourseId = String(req.params.zenlerCourseId ?? '').trim();
    if (!zenlerCourseId) {
      return res.status(400).json({ ok: false, error: 'zenlerCourseId is required' });
    }

    const courseStartedAt = performance.now();
    const course = await listActiveGeoPricesByZenlerCourseId(zenlerCourseId);
    timing.add('db', courseStartedAt, 'course prices DB');
    if (!course) {
      return res.status(404).json({ ok: false, error: 'No active prices found for this course' });
    }

    const geo = detectCountryFromRequest(req);
    const clientIp = detectClientIpFromRequest(req);
    const parityStatus = parityDealsRuntimeStatus(req);
    const parityTest = isParityDealsTestRequest(req);

    const pricing = await buildCourseDisplayPricing({
      zenlerCourseId: course.zenlerCourseId,
      courseSlug: course.courseSlug,
      courseName: course.courseName,
      courseId: course.courseId,
      qualification: course.qualification,
      prices: course.prices,
      countryCode: geo.countryCode,
      ipAddress: clientIp,
      ignoreVpnBlock: parityTest,
      timing,
    });

    if (!pricing) {
      return res.status(404).json({ ok: false, error: 'No active prices found for this course' });
    }

    const slug = pricing.courseSlug ?? 'course';
    const plans = pricing.plans.map(plan => ({
      ...plan,
      checkoutPath: `/courses/${slug}/buy/plan/${plan.coursePriceId}`,
    }));

    res.setHeader('Server-Timing', timing.header());

    return res.json({
      ok: true,
      data: {
        courseId: course.courseId,
        countryCode: geo.countryCode,
        geoSource: geo.source,
        parityDealsTestMode: parityTest,
        evenDealsTestMode: parityTest,
        parityDeals: parityStatus,
        evenDeals: parityStatus,
        ...pricing,
        plans,
        checkoutPath: `/courses/${slug}/buy`,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.options('/api/publish-bpp-books', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

app.get('/api/publish-bpp-books', async (_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  try {
    return res.json({
      books: await listPublicBooks(),
      discountPercent: await getBppBookDiscountPercent(),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * Book checkouts are started only by the website (it sends the proxy secret).
 * Anyone else opening the link, such as a crawler, goes back to the books page
 * and no order or Stripe session is created.
 */
async function startBookCheckout(
  req: express.Request,
  res: express.Response,
  input: { returnTo: string; marketingConsent: boolean | null; attribution: CheckoutAttribution | null },
) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).type('text/plain').send('Invalid book');
  }
  try {
    const url = await createBookCheckoutUrl(id, {
      returnTo: input.returnTo,
      origin: req.get('origin'),
      referer: req.get('referer'),
      countryCode: detectCountryFromRequest(req).countryCode,
      marketingConsent: input.marketingConsent,
      attribution: input.attribution,
    });
    if (!url) return res.status(404).type('text/plain').send('This book is not available to buy.');
    return res.redirect(url);
  } catch (err) {
    console.error('[bpp-books-checkout]', err);
    return res.status(502).type('text/plain').send('Checkout could not be started. Please try again.');
  }
}

function parseConsentValue(value: unknown): boolean | null {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return null;
}

/** Browser IDs for Meta matching; dropped when the buyer declined marketing. */
function bookCheckoutAttribution(req: express.Request, body: Record<string, unknown>, consent: boolean | null) {
  const attribution = parseCheckoutAttribution(body, { clientIp: detectClientIpFromRequest(req) });
  if (consent === false) {
    attribution.fbp = null;
    attribution.fbc = null;
    attribution.fbclid = null;
  }
  return attribution;
}

app.get('/api/bpp-books/:id/checkout', async (req, res) => {
  const returnTo = typeof req.query.return === 'string' ? req.query.return : '';
  if (!proxySecretMatches(req.get('x-vls-proxy-secret'))) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return res.redirect(303, resolveCheckoutReturnUrl(returnTo));
  }
  // Older website builds call this with GET; kept until they are gone.
  return startBookCheckout(req, res, {
    returnTo,
    marketingConsent: parseConsentValue(req.get('x-vls-marketing-consent')),
    attribution: null,
  });
});

app.post('/api/bpp-books/:id/checkout', async (req, res) => {
  if (!proxySecretMatches(req.get('x-vls-proxy-secret'))) {
    return res.status(403).type('text/plain').send('Forbidden');
  }
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body as Record<string, unknown>
    : {};
  const marketingConsent = parseConsentValue(body.marketingConsent);
  return startBookCheckout(req, res, {
    returnTo: typeof body.returnTo === 'string' ? body.returnTo : '',
    marketingConsent,
    attribution: bookCheckoutAttribution(req, body, marketingConsent),
  });
});

app.options('/api/publish-testimonials-components', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.status(204).end();
});

app.get('/api/publish-testimonials-components', async (_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const row = await getContent('vls-testimonials-components');
    const data = row?.data && typeof row.data === 'object' ? row.data as { components?: unknown[] } : {};
    return res.json({ components: Array.isArray(data.components) ? data.components : [] });
  } catch (err) {
    next(err);
  }
});

app.get('/api/turnstile-site-key', (_req, res) => {
  const siteKey = process.env.TURNSTILE_SITE_KEY;
  if (!siteKey) {
    return res.status(500).json({ ok: false, error: 'Turnstile is not configured' });
  }

  res.setHeader('Cache-Control', 'no-store');
  return res.json({ ok: true, siteKey });
});

app.use('/api/submit-form', contactRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/experiments', experimentsRouter);
app.use('/api/auth', authRouter);
app.use('/api/snippets', snippetsRouter);
app.use('/api/content', contentRouter);
app.use('/api/users', usersRouter);
app.use('/api/blog', blogRouter);
app.use('/api/courses', coursesRouter);
app.use('/api/books', booksRouter);
app.use('/api/book-discount-codes', bookDiscountCodesRouter);
app.use('/api/admin', adminPaymentsRouter);
app.use('/api/payment-options', paymentOptionsRouter);
app.post(
  '/api/payments/enrol-free',
  freeEnrolIpRateLimit,
  freeEnrolEmailRateLimit,
  freeEnrolHandler,
);
app.use('/api/payments', paymentsRouter);
app.use('/api/system-logs', systemLogsRouter);
app.use('/api/pricing-regions', pricingRegionsRouter);
app.use('/api/qualification-offer-rules', qualificationOfferRulesRouter);
app.use('/api/course-pricing', coursePricingRouter);
app.use('/api/tutors', tutorsRouter);
app.use('/api/sales', salesRouter);
app.use('/api/students', studentsRouter);
app.use('/api/webinars', webinarsRouter);
app.use('/api/custom-payment-offers', customPaymentOffersRouter);
app.use('/api/retake-discount-codes', retakeDiscountCodesRouter);
app.use('/api/activity', activityRouter);
app.use('/api/trustpilot', trustpilotRouter);
app.use('/api/table', tableRouter);
app.use('/api/migration', migrationRouter);
app.use('/api/sitemap', sitemapRouter);
app.use('/api/public', publicRouter);
app.use('/api/cron', cronRouter);
app.use('/api/google-conversions', googleConversionsRouter);
app.use('/api/site-cache', siteCacheRouter);
app.use('/api/redirects', redirectsRouter);
app.use('/api/health-check', healthCheckRouter);

app.get('/blog', async (_req, res, next) => {
  try {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(renderBlogLanding(await listBlogPosts()));
  } catch (err) {
    next(err);
  }
});

app.get('/blog/:topic/:slug', async (req, res, next) => {
  try {
    const posts = await listBlogPosts();
    const post = posts.find(item =>
      item.status === 'published'
      && item.slug === req.params.slug
      && blogTopicSlug(item.topic) === req.params.topic
    );
    if (!post) return res.status(404).send('Blog post not found');
    const settingsRow = await getContent('vls-blog-settings');
    const settings = settingsRow?.data && typeof settingsRow.data === 'object' ? settingsRow.data : {};
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(renderBlogArticle(post, settings, posts));
  } catch (err) {
    next(err);
  }
});

app.get('/blog/:slug', async (req, res, next) => {
  try {
    const posts = await listBlogPosts();
    const post = posts.find(item => item.status === 'published' && item.slug === req.params.slug);
    if (!post) return res.status(404).send('Blog post not found');
    const settingsRow = await getContent('vls-blog-settings');
    const settings = settingsRow?.data && typeof settingsRow.data === 'object' ? settingsRow.data : {};
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(renderBlogArticle(post, settings, posts));
  } catch (err) {
    next(err);
  }
});

app.get('/blog-assets/:id/:filename', async (req, res, next) => {
  try {
    const asset = await getBlogAsset(req.params.id);
    if (!asset) return res.status(404).send('Image not found');
    res.setHeader('Content-Type', asset.contentType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Content-Length', String(asset.data.length));
    return res.send(asset.data);
  } catch (err) {
    next(err);
  }
});

// ── 404 catch-all ─────────────────────────────────────────────────

app.use((_req, res) => {
  res.status(404).json({ ok: false, error: 'Not found' });
});

// ── Global error handler ──────────────────────────────────────────

app.use((err: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[error]', err);
  sendErrorAlert({
    area: 'CMS API request failure',
    explanation: `Request failed while handling ${req.method} ${req.originalUrl}. This may indicate a database, email, or route-level exception.`,
    error: err,
    req,
  }).catch(alertErr => {
    console.error('[alert] failed to send CMS API error alert', alertErr);
  });
  const isCheckout = req.originalUrl.includes('/api/payments/create-checkout-session');
  const message = isCheckout && err.message?.trim()
    ? err.message
    : 'Internal server error';
  res.status(500).json({ ok: false, error: message });
});

function fatalProcessError(area: string, explanation: string, error: unknown): void {
  console.error(`[${area}]`, error);
  const alert = sendErrorAlert({ area, explanation, error }).catch(alertErr => {
    console.error('[alert] failed to send fatal process alert', alertErr);
  });
  const timeout = setTimeout(() => process.exit(1), 4000);
  alert.finally(() => {
    clearTimeout(timeout);
    process.exit(1);
  });
}

process.on('unhandledRejection', reason => {
  fatalProcessError(
    'CMS API unhandled rejection',
    'A promise rejected without being handled. The API will exit so Vercel can start a clean process.',
    reason,
  );
});

process.on('uncaughtException', err => {
  fatalProcessError(
    'CMS API uncaught exception',
    'An uncaught exception reached the process boundary. The API will exit so Vercel can start a clean process.',
    err,
  );
});

// ── Start ─────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`cms-v2 running on http://localhost:${PORT}`);
  refreshGeoPricingCache().catch(err => {
    console.error('[geo-pricing] initial cache load failed', err);
  });
});

export default app;
