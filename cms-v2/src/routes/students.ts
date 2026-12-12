import { Router } from 'express';
import { authGuard, requireRole } from '../middleware/authGuard';
import { getStudentDetail, listStudents } from '../models/customer';
import {
  previewExamResultToken,
  sendExamResultEmailForStudent,
  sendExamResultEmailsForCourse,
  submitExamResultFromToken,
  updateExamStatusManual,
} from '../services/examResultService';
import { setStudentNewsletterSubscription } from '../services/newsletterService';
import {
  getZenlerStudentSyncStatus,
  stopZenlerStudentSync,
  syncZenlerStudentsBatch,
} from '../services/zenlerStudentBackfill';
import {
  getZenlerEnrollmentSyncStatus,
  stopZenlerEnrollmentSync,
  syncZenlerEnrollmentsBatch,
} from '../services/zenlerEnrollmentBackfill';
import { listZenlerRoster } from '../models/zenlerRoster';
import {
  buildActiveStudentsWorkbook,
  saveManualAccessDuration,
  syncZenlerRosterCourse,
  unenrollRosterCourse,
} from '../services/zenlerRosterSync';
import type { StudentPurchaseFilter } from '../../shared/types';

const router = Router();

function parseId(value: unknown): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function csvEscape(value: string | number | boolean | null | undefined): string {
  const text = value == null ? '' : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

// ── Public exam-result link endpoints (no auth) ─────────────────────────────

router.get('/exam-result', async (req, res) => {
  try {
    const token = String(req.query.token ?? '').trim();
    if (!token) return res.status(400).json({ ok: false, error: 'token is required' });
    const preview = await previewExamResultToken(token);
    return res.json({ ok: true, data: preview });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid exam result link';
    return res.status(400).json({ ok: false, error: message });
  }
});

router.post('/exam-result', async (req, res) => {
  try {
    const token = String(req.body?.token ?? '').trim();
    const status = req.body?.status;
    if (!token) return res.status(400).json({ ok: false, error: 'token is required' });

    const result = await submitExamResultFromToken({ token, status });
    return res.json({ ok: true, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to save exam result';
    return res.status(400).json({ ok: false, error: message });
  }
});

router.use(authGuard);

router.get('/', requireRole('admin'), async (req, res, next) => {
  try {
    const search = String(req.query.search ?? '').trim() || undefined;
    const courseId = req.query.courseId != null ? parseId(req.query.courseId) : null;
    if (req.query.courseId != null && !courseId) {
      return res.status(400).json({ ok: false, error: 'Invalid courseId' });
    }

    const newsletterRaw = String(req.query.newsletter ?? 'all');
    const newsletter = (
      ['all', 'subscribed', 'unsubscribed'].includes(newsletterRaw)
        ? newsletterRaw
        : 'all'
    ) as 'all' | 'subscribed' | 'unsubscribed';

    const webinarAlertsRaw = String(req.query.webinarAlerts ?? 'all');
    const webinarAlerts = (
      ['all', 'subscribed', 'unsubscribed'].includes(webinarAlertsRaw)
        ? webinarAlertsRaw
        : 'all'
    ) as 'all' | 'subscribed' | 'unsubscribed';

    const purchaseRaw = String(req.query.hasPurchased ?? 'yes');
    const hasPurchased = (
      ['all', 'yes', 'no', 'cms'].includes(purchaseRaw) ? purchaseRaw : 'yes'
    ) as StudentPurchaseFilter;

    const hasRefund = String(req.query.hasRefund ?? '') === 'true';
    const examStatus = String(req.query.examStatus ?? '').trim() || undefined;
    const page = Number(req.query.page ?? 1);
    const pageSize = Number(req.query.pageSize ?? 100);

    const students = await listStudents({
      search,
      courseId: courseId ?? undefined,
      newsletter,
      webinarAlerts,
      hasPurchased,
      hasRefund: hasRefund || undefined,
      examStatus,
      page,
      pageSize,
    });
    return res.json({ ok: true, data: students });
  } catch (err) {
    next(err);
  }
});

router.get('/export', requireRole('admin'), async (req, res, next) => {
  try {
    const search = String(req.query.search ?? '').trim() || undefined;
    const purchaseRaw = String(req.query.hasPurchased ?? 'all');
    const hasPurchased = (
      ['all', 'yes', 'no', 'cms'].includes(purchaseRaw) ? purchaseRaw : 'all'
    ) as StudentPurchaseFilter;
    const page = await listStudents({ search, hasPurchased, unbounded: true });

    const header = [
      'id',
      'email',
      'first_name',
      'last_name',
      'phone',
      'country_code',
      'zenler_user_id',
      'newsletter_subscribed',
      'webinar_alerts_subscribed',
      'source',
      'purchase_count',
      'refund_count',
      'courses',
      'created_at',
      'updated_at',
    ];

    const lines = [
      header.join(','),
      ...page.items.map((s) => [
        s.id,
        s.email,
        s.firstName,
        s.lastName,
        s.phone,
        s.countryCode,
        s.zenlerUserId,
        s.newsletterSubscribed,
        s.webinarAlertsSubscribed,
        s.source,
        s.purchaseCount,
        s.refundCount,
        s.courseNames.join('; '),
        s.createdAt instanceof Date ? s.createdAt.toISOString() : s.createdAt,
        s.updatedAt instanceof Date ? s.updatedAt.toISOString() : s.updatedAt,
      ].map(csvEscape).join(',')),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="students.csv"');
    return res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
});

router.get('/sync-zenler/status', requireRole('admin'), async (_req, res, next) => {
  try {
    return res.json({ ok: true, data: await getZenlerStudentSyncStatus() });
  } catch (err) {
    next(err);
  }
});

router.post('/sync-zenler/stop', requireRole('admin'), async (_req, res, next) => {
  try {
    return res.json({ ok: true, data: await stopZenlerStudentSync() });
  } catch (err) {
    next(err);
  }
});

router.post('/sync-zenler', requireRole('admin'), async (req, res, next) => {
  try {
    const action = String(req.body?.action ?? 'continue') === 'restart' ? 'restart' : 'continue';
    const pageSize = Number(req.body?.pageSize ?? 50);
    const result = await syncZenlerStudentsBatch({ action, pageSize });
    return res.json({ ok: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.get('/sync-enrollments/status', requireRole('admin'), async (_req, res, next) => {
  try {
    return res.json({ ok: true, data: await getZenlerEnrollmentSyncStatus() });
  } catch (err) {
    next(err);
  }
});

router.post('/sync-enrollments/stop', requireRole('admin'), async (_req, res, next) => {
  try {
    return res.json({ ok: true, data: await stopZenlerEnrollmentSync() });
  } catch (err) {
    next(err);
  }
});

router.post('/sync-enrollments', requireRole('admin'), async (req, res, next) => {
  try {
    const action = String(req.body?.action ?? 'continue') === 'restart' ? 'restart' : 'continue';
    const pageSize = Number(req.body?.pageSize ?? 100);
    const result = await syncZenlerEnrollmentsBatch({ action, pageSize });
    return res.json({ ok: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.post('/send-exam-emails', requireRole('admin'), async (req, res, next) => {
  try {
    const courseId = parseId(req.body?.courseId);
    if (!courseId) return res.status(400).json({ ok: false, error: 'courseId is required' });
    const result = await sendExamResultEmailsForCourse(courseId);
    return res.json({ ok: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.get('/active', requireRole('admin'), async (req, res, next) => {
  try {
    const search = String(req.query.search ?? '').trim() || undefined;
    const page = await listZenlerRoster({
      search,
      page: Number(req.query.page ?? 1),
      pageSize: Number(req.query.pageSize ?? 100),
    });
    return res.json({ ok: true, data: page });
  } catch (err) {
    next(err);
  }
});

router.get('/active/export', requireRole('admin'), async (req, res, next) => {
  try {
    const search = String(req.query.search ?? '').trim() || undefined;
    const buffer = await buildActiveStudentsWorkbook(search);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="active-students.xlsx"');
    return res.send(buffer);
  } catch (err) {
    next(err);
  }
});

router.post('/active/sync', requireRole('admin'), async (req, res) => {
  try {
    const courseIndex = Number(req.body?.courseIndex ?? 0);
    const result = await syncZenlerRosterCourse(Number.isFinite(courseIndex) ? courseIndex : 0);
    return res.json({ ok: true, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not sync Zenler enrolments';
    return res.status(400).json({ ok: false, error: message });
  }
});

router.post('/active/duration', requireRole('admin'), async (req, res) => {
  try {
    const zenlerCourseId = String(req.body?.zenlerCourseId ?? '').trim();
    const zenlerUserId = String(req.body?.zenlerUserId ?? '').trim();
    const durationDays = Number(req.body?.durationDays);
    if (!zenlerCourseId || !zenlerUserId || !Number.isInteger(durationDays)) {
      return res.status(400).json({ ok: false, error: 'Course, student, and duration are required' });
    }
    const result = await saveManualAccessDuration({ zenlerCourseId, zenlerUserId, durationDays });
    return res.json({ ok: true, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not save the validity date';
    return res.status(400).json({ ok: false, error: message });
  }
});

router.post('/active/unenroll', requireRole('admin'), async (req, res) => {
  try {
    const zenlerCourseId = String(req.body?.zenlerCourseId ?? '').trim();
    const zenlerUserId = String(req.body?.zenlerUserId ?? '').trim();
    const email = String(req.body?.email ?? '').trim();
    const saleId = parseId(req.body?.saleId);
    if (!zenlerCourseId || !zenlerUserId) {
      return res.status(400).json({ ok: false, error: 'zenlerCourseId and zenlerUserId are required' });
    }
    const result = await unenrollRosterCourse({
      zenlerCourseId,
      zenlerUserId,
      email,
      saleId,
    });
    return res.json({ ok: true, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not unenrol this course';
    return res.status(400).json({ ok: false, error: message });
  }
});

router.get('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ ok: false, error: 'Invalid student id' });

    const student = await getStudentDetail(id);
    if (!student) return res.status(404).json({ ok: false, error: 'Student not found' });
    return res.json({ ok: true, data: student });
  } catch (err) {
    next(err);
  }
});

router.put('/:id/newsletter', requireRole('admin'), async (req, res) => {
  try {
    const customerId = parseId(req.params.id);
    if (!customerId) return res.status(400).json({ ok: false, error: 'Invalid student id' });

    const subscribed = Boolean(req.body?.subscribed);
    await setStudentNewsletterSubscription({ customerId, subscribed });
    const student = await getStudentDetail(customerId);
    return res.json({ ok: true, data: student });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update newsletter status';
    return res.status(400).json({ ok: false, error: message });
  }
});

router.put('/:id/courses/:courseId/exam-status', requireRole('admin'), async (req, res, next) => {
  try {
    const customerId = parseId(req.params.id);
    const courseId = parseId(req.params.courseId);
    if (!customerId || !courseId) {
      return res.status(400).json({ ok: false, error: 'Invalid student or course id' });
    }

    await updateExamStatusManual({
      customerId,
      courseId,
      examStatus: req.body?.examStatus,
    });
    const student = await getStudentDetail(customerId);
    return res.json({ ok: true, data: student });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update exam status';
    return res.status(400).json({ ok: false, error: message });
  }
});

router.post('/:id/courses/:courseId/send-exam-email', requireRole('admin'), async (req, res, next) => {
  try {
    const customerId = parseId(req.params.id);
    const courseId = parseId(req.params.courseId);
    if (!customerId || !courseId) {
      return res.status(400).json({ ok: false, error: 'Invalid student or course id' });
    }

    const result = await sendExamResultEmailForStudent({ customerId, courseId });
    if (!result.sent) {
      return res.status(400).json({ ok: false, error: result.error || 'Failed to send email', data: result });
    }
    return res.json({ ok: true, data: result });
  } catch (err) {
    next(err);
  }
});

export default router;
