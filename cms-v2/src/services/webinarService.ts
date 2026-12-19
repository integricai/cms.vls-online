import type { WebinarAdmin } from '../../shared/types';
import { upsertCustomer } from '../models/customer';
import {
  addRegistration,
  allRegistrationEmails,
  countRegistrations,
  countWithoutZoom,
  findRegistrationId,
  getWebinarById,
  markRegistrationEmailed,
  registrationsWithoutZoom,
  saveZoomError,
  saveZoomRegistration,
  registrationClosesAt,
  registrationsDueEmail,
  type RegistrationEmailColumn,
  type RegistrationToEmail,
  webinarEndsAt,
} from '../models/webinar';
import { cleanTimeZone } from '../../shared/webinarTimes';
import { subscribeToWebinarAlerts } from './newsletterService';
import { addZoomRegistrant, zoomConfigured } from './zoom';
import {
  confirmationMessage,
  customMessage,
  recordingMessage,
  reminderMessage,
  sendWebinarEmail,
} from './webinarEmails';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Registers one person on the webinar's Zoom meeting and saves their own link.
 * Returns the link, or null when the webinar has no Zoom meeting, Zoom isn't
 * connected, or Zoom failed. A failure is saved on the registration (the Vault
 * shows it) and never stops the sign-up: emails then use the shared link.
 */
export async function ensureZoomLink(
  webinar: Pick<WebinarAdmin, 'zoomMeetingId'>,
  reg: { id: number; email: string; firstName: string | null; lastName?: string | null; zoomJoinUrl?: string | null },
): Promise<string | null> {
  if (reg.zoomJoinUrl) return reg.zoomJoinUrl;
  if (!webinar.zoomMeetingId || !zoomConfigured()) return null;
  try {
    const { registrantId, joinUrl } = await addZoomRegistrant(webinar.zoomMeetingId, {
      email: reg.email,
      firstName: reg.firstName,
      lastName: reg.lastName ?? null,
    });
    await saveZoomRegistration(reg.id, registrantId, joinUrl);
    return joinUrl;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Zoom registration failed';
    console.error('[webinars] zoom registration failed', reg.id, message);
    try {
      await saveZoomError(reg.id, message);
    } catch (saveErr) {
      console.error('[webinars] could not save zoom error', reg.id, saveErr);
    }
    return null;
  }
}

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

  // A repeat sign-up whose earlier Zoom attempt failed gets another try.
  const zoomJoinUrl = registration.zoomStatus === 'registered'
    ? null
    : await ensureZoomLink(webinar, { id: registration.id, email: input.email, firstName: input.firstName, lastName: input.lastName || null });

  if (!alreadyRegistered && webinar.sendConfirmation) {
    try {
      await sendWebinarEmail(input.email, confirmationMessage(webinar, input.firstName, input.timeZone ?? registration.timeZone, zoomJoinUrl));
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
      // Anyone the sign-up couldn't register on Zoom gets another try before a reminder.
      const joinUrl = job.kind === 'recording' ? null : await ensureZoomLink(w, reg);
      const message = job.kind === 'recording'
        ? recordingMessage(w, reg.firstName)
        : reminderMessage(w, reg.firstName, job.kind === 'reminder_24h' ? '24h' : '1h', reg.timeZone, joinUrl);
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
      const personalJoinUrl = options.includeJoinLink === false ? null : await ensureZoomLink(webinar, reg);
      await sendWebinarEmail(reg.email, customMessage(webinar, reg.firstName, subject, body, reg.timeZone, { ...options, personalJoinUrl }));
      sent += 1;
    } catch (err) {
      failed += 1;
      console.error('[webinars] custom email failed', reg.id, err);
    }
  });
  return { sent, failed };
}

export async function resendConfirmation(webinar: WebinarAdmin, registration: RegistrationToEmail): Promise<void> {
  const joinUrl = await ensureZoomLink(webinar, registration);
  await sendWebinarEmail(registration.email, confirmationMessage(webinar, registration.firstName, registration.timeZone, joinUrl));
  await markRegistrationEmailed(registration.id, 'confirmation_sent_at');
}

/**
 * "Register everyone on Zoom" in the Vault, for people who signed up before the
 * meeting ID was added or whose first attempt failed. Works in batches so one
 * request stays well inside the time limit; the screen calls it until
 * `remaining` is 0 or a batch makes no progress. Sends no emails.
 */
export async function syncZoomRegistrations(webinar: WebinarAdmin, batch = 40): Promise<{
  registered: number;
  failed: number;
  remaining: number;
}> {
  if (!webinar.zoomMeetingId) throw new WebinarRegistrationError('Add the Zoom meeting ID to this webinar first', 400);
  if (!zoomConfigured()) throw new WebinarRegistrationError('Zoom is not connected on the server (ZOOM_* settings missing)', 503);
  const people = await registrationsWithoutZoom(webinar.id, batch);
  let registered = 0;
  let failed = 0;
  // Zoom limits how fast registrants can be added, so go a few at a time.
  const pool = async (items: RegistrationToEmail[]) => {
    let next = 0;
    const run = async () => {
      while (next < items.length) {
        const reg = items[next++];
        if (await ensureZoomLink(webinar, reg)) registered += 1;
        else failed += 1;
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, items.length) }, run));
  };
  await pool(people);
  return { registered, failed, remaining: await countWithoutZoom(webinar.id) };
}
