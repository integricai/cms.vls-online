import { Router, type Response } from 'express';
import { authGuard, requireRole } from '../middleware/authGuard';
import { listTutors } from '../models/tutor';
import {
  cancelWebinar,
  createWebinar,
  deleteRegistration,
  deleteWebinar,
  getWebinarById,
  listRegistrations,
  listWebinars,
  parseWebinarInput,
  slugTaken,
  summariseWebinars,
  updateWebinar,
  type RegistrationFilter,
} from '../models/webinar';
import {
  emailAllRegistrants,
  parseRegistrationRequest,
  registerForWebinar,
  resendConfirmation,
  WebinarRegistrationError,
} from '../services/webinarService';
import type { WebinarStoredStatus } from '../../shared/types';

const router = Router();

// Registrant lists hold personal details, so only admins, assistants and tutors see this area.
router.use(authGuard, requireRole('admin', 'assistant', 'tutor'));

function parseId(value: unknown): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function fail(res: Response, err: unknown, fallback: string) {
  if (err instanceof WebinarRegistrationError) {
    return res.status(err.status).json({ ok: false, error: err.message });
  }
  const message = err instanceof Error ? err.message : fallback;
  return res.status(400).json({ ok: false, error: message });
}

function csvEscape(value: string | number | boolean | null | undefined): string {
  const text = value == null ? '' : String(value);
  // A leading = + - @ would run as a formula in Excel.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 'publish' publishes, 'draft' keeps or moves it to draft, 'save' leaves the status alone. */
function statusFor(action: unknown): WebinarStoredStatus | null {
  if (action === 'publish') return 'published';
  if (action === 'draft') return 'draft';
  return null;
}

router.get('/', async (_req, res, next) => {
  try {
    const webinars = await listWebinars();
    res.json({ ok: true, data: { webinars, summary: summariseWebinars(webinars) } });
  } catch (err) {
    next(err);
  }
});

router.get('/hosts', async (_req, res, next) => {
  try {
    const tutors = await listTutors();
    res.json({
      ok: true,
      data: tutors
        .filter(t => t.isActive)
        .map(t => ({ id: t.id, name: t.name, photoUrl: t.photoUrl, hasBio: Boolean(t.bio) })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ ok: false, error: 'Invalid webinar id' });
    const webinar = await getWebinarById(id);
    if (!webinar) return res.status(404).json({ ok: false, error: 'Webinar not found' });
    return res.json({ ok: true, data: webinar });
  } catch (err) {
    return next(err);
  }
});

router.post('/', async (req, res) => {
  try {
    const input = parseWebinarInput(req.body?.webinar);
    if (await slugTaken(input.slug, null)) throw new Error('Another webinar already uses this page URL');
    const webinar = await createWebinar(input, statusFor(req.body?.action) === 'published' ? 'published' : 'draft');
    return res.status(201).json({ ok: true, data: webinar });
  } catch (err) {
    return fail(res, err, 'Unable to create the webinar');
  }
});

router.put('/:id', async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ ok: false, error: 'Invalid webinar id' });
    const input = parseWebinarInput(req.body?.webinar);
    if (await slugTaken(input.slug, id)) throw new Error('Another webinar already uses this page URL');
    const webinar = await updateWebinar(id, input, statusFor(req.body?.action));
    if (!webinar) return res.status(404).json({ ok: false, error: 'Webinar not found' });
    return res.json({ ok: true, data: webinar });
  } catch (err) {
    return fail(res, err, 'Unable to save the webinar');
  }
});

router.post('/:id/cancel', async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ ok: false, error: 'Invalid webinar id' });
    const webinar = await cancelWebinar(id);
    if (!webinar) return res.status(404).json({ ok: false, error: 'Webinar not found' });
    return res.json({ ok: true, data: webinar });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ ok: false, error: 'Invalid webinar id' });
    const deleted = await deleteWebinar(id);
    if (!deleted) return res.status(409).json({ ok: false, error: 'Only drafts can be deleted. Cancel a published webinar instead.' });
    return res.json({ ok: true, data: { deleted: true } });
  } catch (err) {
    return next(err);
  }
});

// ── Registrations ───────────────────────────────────────────────────────────

function filterParam(value: unknown): RegistrationFilter {
  return value === 'new' || value === 'students' ? value : 'all';
}

router.get('/:id/registrations', async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ ok: false, error: 'Invalid webinar id' });
    const page = await listRegistrations(id, {
      search: String(req.query.search ?? ''),
      filter: filterParam(req.query.filter),
      page: Number(req.query.page ?? 1) || 1,
      pageSize: Number(req.query.pageSize ?? 50) || 50,
    });
    return res.json({ ok: true, data: page });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/registrations.csv', async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ ok: false, error: 'Invalid webinar id' });
    const webinar = await getWebinarById(id);
    if (!webinar) return res.status(404).json({ ok: false, error: 'Webinar not found' });
    const page = await listRegistrations(id, {
      search: String(req.query.search ?? ''),
      filter: filterParam(req.query.filter),
      pageSize: null,
    });
    const header = ['first_name', 'last_name', 'email', 'stage', 'student', 'marketing_opt_in', 'source', 'registered_at'];
    const rows = page.items.map(r => [
      r.firstName, r.lastName, r.email, r.stage, r.isStudent ? 'yes' : 'no', r.marketingOptIn ? 'yes' : 'no', r.source, r.createdAt,
    ].map(csvEscape).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="webinar-${webinar.slug}-registrations.csv"`);
    return res.send([header.join(','), ...rows].join('\n'));
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/registrations', async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ ok: false, error: 'Invalid webinar id' });
    const webinar = await getWebinarById(id);
    if (!webinar) return res.status(404).json({ ok: false, error: 'Webinar not found' });
    const input = parseRegistrationRequest(req.body);
    // The team can add someone even when the session is full or closed.
    const result = await registerForWebinar(webinar, input, { source: 'vault', force: true });
    return res.status(result.alreadyRegistered ? 200 : 201).json({ ok: true, data: result });
  } catch (err) {
    return fail(res, err, 'Unable to add the registrant');
  }
});

router.delete('/:id/registrations/:registrationId', async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const registrationId = parseId(req.params.registrationId);
    if (!id || !registrationId) return res.status(400).json({ ok: false, error: 'Invalid id' });
    const deleted = await deleteRegistration(id, registrationId);
    if (!deleted) return res.status(404).json({ ok: false, error: 'Registration not found' });
    return res.json({ ok: true, data: { deleted: true } });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/registrations/:registrationId/resend', async (req, res) => {
  try {
    const id = parseId(req.params.id);
    const registrationId = parseId(req.params.registrationId);
    if (!id || !registrationId) return res.status(400).json({ ok: false, error: 'Invalid id' });
    const webinar = await getWebinarById(id);
    if (!webinar) return res.status(404).json({ ok: false, error: 'Webinar not found' });
    const page = await listRegistrations(id, { pageSize: null });
    const reg = page.items.find(r => r.id === registrationId);
    if (!reg) return res.status(404).json({ ok: false, error: 'Registration not found' });
    await resendConfirmation(webinar, { id: reg.id, email: reg.email, firstName: reg.firstName, timeZone: reg.timeZone });
    return res.json({ ok: true, data: { sent: true } });
  } catch (err) {
    return fail(res, err, 'Unable to send the email');
  }
});

router.post('/:id/email', async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ ok: false, error: 'Invalid webinar id' });
    const webinar = await getWebinarById(id);
    if (!webinar) return res.status(404).json({ ok: false, error: 'Webinar not found' });
    const subject = String(req.body?.subject ?? '').trim().slice(0, 200);
    const message = String(req.body?.message ?? '').trim().slice(0, 10_000);
    if (!subject) throw new Error('Subject is required');
    if (!message) throw new Error('Message is required');
    // The joining link is added from the webinar record unless the team turns it off.
    const includeJoinLink = req.body?.includeJoinLink !== false;
    const result = await emailAllRegistrants(webinar, subject, message, { includeJoinLink });
    return res.json({ ok: true, data: result });
  } catch (err) {
    return fail(res, err, 'Unable to send the emails');
  }
});

export default router;
