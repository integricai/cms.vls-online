import type { WebinarAdmin } from '../../shared/types';
import { upsertCustomer } from '../models/customer';
import {
  addRegistration,
  allRegistrationEmails,
  countRegistrations,
  findRegistrationId,
  getWebinarById,
  markRegistrationEmailed,
  registrationClosesAt,
  registrationsDueEmail,
  type RegistrationEmailColumn,
  webinarEndsAt,
} from '../models/webinar';
import { cleanTimeZone } from '../../shared/webinarTimes';
import { subscribeToWebinarAlerts } from './newsletterService';
import {
  confirmationMessage,
  customMessage,
  recordingMessage,
  reminderMessage,
  sendWebinarEmail,
} from './webinarEmails';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class WebinarRegistrationError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export interface RegistrationRequest {
  firstName: string;
  lastName: string;
  email: string;
  stage: string | null;
  marketingOptIn: boolean;
  /** The registrant's IANA time zone from their browser, e.g. Asia/Karachi. */
  timeZone: string | null;
}

export function parseRegistrationRequest(body: unknown): RegistrationRequest {
  const b = (body ?? {}) as Record<string, unknown>;
  const firstName = String(b.firstName ?? '').trim().slice(0, 80);
  const lastName = String(b.lastName ?? '').trim().slice(0, 80);
  const email = String(b.email ?? '').trim().toLowerCase().slice(0, 254);
  const stage = String(b.stage ?? '').trim().slice(0, 120) || null;
  if (!firstName) throw new WebinarRegistrationError('First name is required', 400);
  if (!EMAIL_PATTERN.test(email)) throw new WebinarRegistrationError('A valid email address is required', 400);
  return { firstName, lastName, email, stage, marketingOptIn: b.marketingOptIn === true, timeZone: cleanTimeZone(b.timeZone) };
}

/**
 * Saves a seat. `force` is for the Vault's "Add registrant", which may add people
 * after registration closes or past the seat limit.
 */
export async function registerForWebinar(
  webinar: WebinarAdmin,
  input: RegistrationRequest,
  options: { source: 'website' | 'vault'; force?: boolean; now?: Date } = { source: 'website' },
): Promise<{ alreadyRegistered: boolean; registrationId: number }> {
  const now = options.now ?? new Date();
  if (!options.force) {
    if (webinar.status !== 'published') throw new WebinarRegistrationError('This webinar is not open for registration', 409);
    const startsAt = new Date(webinar.startsAt);
    if (webinarEndsAt(startsAt, webinar.durationMinutes) <= now
      || registrationClosesAt(startsAt, webinar.registrationCloses) <= now) {
      throw new WebinarRegistrationError('Registration for this webinar has closed', 409);
    }
  }

  const customer = await upsertCustomer({
    email: input.email,
    firstName: input.firstName,
    lastName: input.lastName || null,
    source: 'webinar',
  });

  if (!options.force) {
    // A repeat sign-up is fine even when the session is full, so check the list before the count.
    const count = await countRegistrations(webinar.id);
    if (count >= webinar.seatLimit) {
      const existingId = await findRegistrationId(webinar.id, input.email);
      if (existingId) return { alreadyRegistered: true, registrationId: existingId };
      throw new WebinarRegistrationError('This webinar is full', 409);
    }
  }

  const { registration, alreadyRegistered } = await addRegistration({
    webinarId: webinar.id,
    customerId: customer.id,
    email: input.email,
    firstName: input.firstName,
    lastName: input.lastName || null,
    stage: input.stage,
    marketingOptIn: input.marketingOptIn,
    source: options.source,
    timeZone: input.timeZone,
  });

  if (input.marketingOptIn) {
    try {
      await subscribeToWebinarAlerts({ email: input.email, firstName: input.firstName, lastName: input.lastName || null });
    } catch (err) {
      console.error('[webinars] marketing opt-in failed', err);
    }
  }

  if (!alreadyRegistered && webinar.sendConfirmation) {
    try {
      await sendWebinarEmail(input.email, confirmationMessage(webinar, input.firstName, input.timeZone ?? registration.timeZone));
      await markRegistrationEmailed(registration.id, 'confirmation_sent_at');
    } catch (err) {
      // The seat is saved either way. The team can resend from the Vault.
      console.error('[webinars] confirmation email failed', err);
    }
  }

  return { alreadyRegistered, registrationId: registration.id };
}

// ── Automatic emails (run by the cron every 15 minutes) ─────────────────────

const BATCH = 120;
const CONCURRENCY = 5;

async function inPool<T>(items: T[], worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const item = items[next++];
      await worker(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, run));
}

export interface WebinarEmailRunResult {
  reminder24h: number;
  reminder1h: number;
  recording: number;
  failed: number;
}

export async function runWebinarEmails(): Promise<WebinarEmailRunResult> {
  const result: WebinarEmailRunResult = { reminder24h: 0, reminder1h: 0, recording: 0, failed: 0 };
  const cache = new Map<number, WebinarAdmin | null>();
  const webinar = async (id: number) => {
    if (!cache.has(id)) cache.set(id, await getWebinarById(id));
    return cache.get(id) ?? null;
  };

  const jobs: Array<{
    kind: 'reminder_24h' | 'reminder_1h' | 'recording';
    column: RegistrationEmailColumn;
    key: keyof Omit<WebinarEmailRunResult, 'failed'>;
  }> = [
    { kind: 'reminder_1h', column: 'reminder_1h_sent_at', key: 'reminder1h' },
    { kind: 'reminder_24h', column: 'reminder_24h_sent_at', key: 'reminder24h' },
    { kind: 'recording', column: 'recording_sent_at', key: 'recording' },
  ];

  for (const job of jobs) {
    const due = await registrationsDueEmail(job.kind, BATCH);
    await inPool(due, async (reg) => {
      const w = await webinar(reg.webinarId);
      if (!w) return;
      const message = job.kind === 'recording'
        ? recordingMessage(w, reg.firstName)
        : reminderMessage(w, reg.firstName, job.kind === 'reminder_24h' ? '24h' : '1h', reg.timeZone);
      try {
        await sendWebinarEmail(reg.email, message);
        await markRegistrationEmailed(reg.id, job.column);
        result[job.key] += 1;
      } catch (err) {
        result.failed += 1;
        console.error(`[webinars] ${job.kind} email failed`, reg.id, err);
      }
    });
  }
  return result;
}

/** "Email everyone…" in the Vault. Sends one email per registrant. */
export async function emailAllRegistrants(
  webinar: WebinarAdmin,
  subject: string,
  body: string,
  options: { includeJoinLink?: boolean } = {},
): Promise<{ sent: number; failed: number }> {
  const people = await allRegistrationEmails(webinar.id);
  let sent = 0;
  let failed = 0;
  await inPool(people, async (reg) => {
    try {
      await sendWebinarEmail(reg.email, customMessage(webinar, reg.firstName, subject, body, reg.timeZone, options));
      sent += 1;
    } catch (err) {
      failed += 1;
      console.error('[webinars] custom email failed', reg.id, err);
    }
  });
  return { sent, failed };
}

export async function resendConfirmation(webinar: WebinarAdmin, registration: { id: number; email: string; firstName: string | null; timeZone?: string | null }): Promise<void> {
  await sendWebinarEmail(registration.email, confirmationMessage(webinar, registration.firstName, registration.timeZone));
  await markRegistrationEmailed(registration.id, 'confirmation_sent_at');
}
