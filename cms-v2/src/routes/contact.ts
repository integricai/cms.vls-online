import { Router, Request, Response, NextFunction } from 'express';
import { contactEmailRateLimit, contactIpRateLimit } from '../middleware/rateLimit';
import { sendErrorAlert } from '../utils/errorAlert';
import { verifyTurnstileToken } from '../utils/turnstile';
import { recordSiteLead } from '../models/siteAnalytics';
import { CONTACT_REPLY_TO, contactAdminEmail, contactConfirmationEmail } from '../services/contactEmails';

const router = Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MS_URL = 'https://api.mailersend.com/v1/email';

function allowContactCors(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  next();
}

function asText(value: unknown): string {
  return String(value ?? '').trim();
}

router.options('/', allowContactCors, (_req, res) => {
  res.status(204).end();
});

router.post(
  '/',
  allowContactCors,
  contactIpRateLimit,
  contactEmailRateLimit,
  async (req: Request, res: Response) => {
    const apiKey = process.env.MAILERSEND_API_KEY;
    if (!apiKey) {
      await sendErrorAlert({
        area: 'Contact form email configuration',
        explanation: 'Contact form submission could not send because MAILERSEND_API_KEY is missing.',
        error: new Error('MAILERSEND_API_KEY is not configured'),
        req,
      }).catch(alertErr => console.error('[alert] contact form config alert failed', alertErr));
      res.status(500).json({ ok: false, error: 'Email service not configured' });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
    const firstName = asText(body.firstName);
    const lastName = asText(body.lastName);
    const email = asText(body.email);
    const phone = asText(body.phone) || [asText(body.phoneCode), asText(body.phoneNumber)].filter(Boolean).join(' ');
    const enquiry = asText(body.enquiry);
    const comments = asText(body.comments) || asText(body.message);
    const qualification = asText(body.qualification);
    const howHeard = asText(body.howHeard);

    if (!firstName || !email) {
      res.status(400).json({ ok: false, error: 'First name and email are required' });
      return;
    }

    const captcha = await verifyTurnstileToken(body.turnstileToken, req);
    if (!captcha.ok) {
      await sendErrorAlert({
        area: 'Contact form captcha failed',
        explanation: 'Contact form submission was blocked because Turnstile verification failed.',
        error: new Error(captcha.error),
        req,
        extra: { submitter: email },
      }).catch(alertErr => console.error('[alert] contact form captcha alert failed', alertErr));
      res.status(400).json({ ok: false, error: captcha.error });
      return;
    }

    const fullName = [firstName, lastName].filter(Boolean).join(' ');
    const recipients = Array.isArray(body.recipients)
      ? body.recipients
        .filter((item): item is string => typeof item === 'string' && EMAIL_RE.test(item.trim()))
        .map(item => item.trim())
      : [];
    const adminTo = recipients.length ? recipients : ['office@vls-online.com', 'info@vls-online.com'];
    try {
      await recordSiteLead({ email, firstName, lastName });
    } catch (leadErr) {
      console.error('[contact] could not store the lead', leadErr instanceof Error ? leadErr.message : leadErr);
    }

    const submission = { firstName, lastName, email, phone, enquiry, qualification, comments, howHeard };
    const admin = contactAdminEmail(submission);
    const confirmation = contactConfirmationEmail(submission);

    const headers = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    };

    try {
      const [adminRes, thankYouRes] = await Promise.all([
        fetch(MS_URL, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            from: { email: 'noreply@vls-online.com', name: 'VLS Online Website' },
            to: adminTo.map(item => ({ email: item })),
            reply_to: { email, name: fullName },
            subject: admin.subject,
            html: admin.html,
          }),
        }),
        fetch(MS_URL, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            from: { email: 'noreply@vls-online.com', name: 'VLS Online' },
            to: [{ email, name: fullName }],
            reply_to: { email: CONTACT_REPLY_TO, name: 'VLS Online' },
            subject: confirmation.subject,
            html: confirmation.html,
            text: confirmation.text,
          }),
        }),
      ]);

      if (!adminRes.ok) {
        const errText = await adminRes.text().catch(() => '');
        console.error('MailerSend error', adminRes.status, errText);
        await sendErrorAlert({
          area: 'Contact form admin email failed',
          explanation: 'MailerSend rejected or failed the admin notification for a contact form submission.',
          error: new Error(`MailerSend ${adminRes.status}: ${errText}`),
          req,
          extra: { adminTo, submitter: email, enquiry },
        }).catch(alertErr => console.error('[alert] contact form admin alert failed', alertErr));
        res.status(500).json({ ok: false, error: `MailerSend ${adminRes.status}: ${errText}` });
        return;
      }

      if (!thankYouRes.ok) {
        const errText = await thankYouRes.text().catch(() => '');
        console.error('MailerSend thank-you error', thankYouRes.status, errText);
        await sendErrorAlert({
          area: 'Contact form user confirmation failed',
          explanation: 'The contact form admin notification was sent, but the submitter confirmation email failed.',
          error: new Error(`MailerSend ${thankYouRes.status}: ${errText}`),
          req,
          extra: { submitter: email, fullName },
        }).catch(alertErr => console.error('[alert] contact form thank-you alert failed', alertErr));
      }

      res.status(200).json({ ok: true });
    } catch (err) {
      console.error('[contact] exception', err);
      await sendErrorAlert({
        area: 'Contact form exception',
        explanation: 'An exception occurred while processing the contact form submission.',
        error: err,
        req,
        extra: { adminTo, submitter: email, enquiry },
      }).catch(alertErr => console.error('[alert] contact form exception alert failed', alertErr));
      res.status(500).json({ ok: false, error: 'Email service error. Please try again.' });
    }
  },
);

export default router;
