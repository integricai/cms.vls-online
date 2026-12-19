import { sql } from '../db/client';
import { cleanZoomMeetingId } from '../services/zoom';
import type {
  WebinarAdmin,
  WebinarAgendaItem,
  WebinarDisplayStatus,
  WebinarInput,
  WebinarListSummary,
  WebinarRegistrationCloses,
  WebinarRegistrationPage,
  WebinarRegistrationRow,
  WebinarStoredStatus,
} from '../../shared/types';

interface WebinarRow {
  id: number;
  slug: string;
  title: string;
  qualification: string;
  topic: string | null;
  summary: string;
  webinar_date: string | Date;
  start_time: string;
  duration_minutes: number;
  timezone: string;
  starts_at: Date | string;
  tutor_id: number | null;
  host_name: string | null;
  tutor_name?: string | null;
  tutor_bio?: string | null;
  tutor_photo_url?: string | null;
  platform: string;
  joining_url: string | null;
  zoom_meeting_id?: string | null;
  recording_url: string | null;
  course_name: string | null;
  course_url: string | null;
  seat_limit: number;
  registration_closes: string;
  send_confirmation: boolean;
  reminder_24h: boolean;
  reminder_1h: boolean;
  email_recording: boolean;
  learning_points: unknown;
  agenda: unknown;
  featured: boolean;
  hidden: boolean;
  status: string;
  published_at: Date | string | null;
  cancelled_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
  registration_count?: number | string | null;
}

export const WEBINAR_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CLOSES: WebinarRegistrationCloses[] = ['start', '1h', '24h'];

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Neon returns DATE columns as Date objects at local midnight or as strings. */
function dateOnly(value: string | Date): string {
  if (typeof value === 'string') return value.slice(0, 10);
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, '0');
  const d = String(value.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(v => String(v ?? '').trim()).filter(Boolean);
}

function agendaList(value: unknown): WebinarAgendaItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(v => {
      const row = (v ?? {}) as Record<string, unknown>;
      return { time: String(row.time ?? '').trim(), item: String(row.item ?? '').trim() };
    })
    .filter(row => row.item);
}

export function webinarEndsAt(startsAt: Date, durationMinutes: number): Date {
  return new Date(startsAt.getTime() + durationMinutes * 60_000);
}

export function registrationClosesAt(startsAt: Date, closes: string): Date {
  const hours = closes === '24h' ? 24 : closes === '1h' ? 1 : 0;
  return new Date(startsAt.getTime() - hours * 3_600_000);
}

export function displayStatus(input: {
  status: string;
  startsAt: Date;
  durationMinutes: number;
  seatLimit: number;
  registrationCount: number;
}, now: Date = new Date()): WebinarDisplayStatus {
  if (input.status === 'draft') return 'Draft';
  if (input.status === 'cancelled') return 'Cancelled';
  if (webinarEndsAt(input.startsAt, input.durationMinutes).getTime() <= now.getTime()) return 'Completed';
  if (input.seatLimit > 0 && input.registrationCount >= input.seatLimit) return 'Full';
  return 'Published';
}

function rowToWebinar(row: WebinarRow): WebinarAdmin {
  const startsAt = new Date(row.starts_at);
  const registrationCount = Number(row.registration_count ?? 0);
  const status = (['draft', 'published', 'cancelled'].includes(row.status) ? row.status : 'draft') as WebinarStoredStatus;
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    qualification: row.qualification,
    topic: row.topic,
    summary: row.summary,
    date: dateOnly(row.webinar_date),
    startTime: row.start_time,
    durationMinutes: row.duration_minutes,
    timezone: row.timezone,
    tutorId: row.tutor_id,
    hostName: row.host_name,
    platform: row.platform,
    joiningUrl: row.joining_url,
    zoomMeetingId: row.zoom_meeting_id ?? null,
    recordingUrl: row.recording_url,
    courseName: row.course_name,
    courseUrl: row.course_url,
    seatLimit: row.seat_limit,
    registrationCloses: (CLOSES.includes(row.registration_closes as WebinarRegistrationCloses)
      ? row.registration_closes
      : 'start') as WebinarRegistrationCloses,
    sendConfirmation: row.send_confirmation,
    reminder24h: row.reminder_24h,
    reminder1h: row.reminder_1h,
    emailRecording: row.email_recording,
    learningPoints: stringList(row.learning_points),
    agenda: agendaList(row.agenda),
    featured: row.featured,
    hidden: row.hidden,
    status,
    displayStatus: displayStatus({
      status,
      startsAt,
      durationMinutes: row.duration_minutes,
      seatLimit: row.seat_limit,
      registrationCount,
    }),
    startsAt: startsAt.toISOString(),
    registrationCount,
    publishedAt: iso(row.published_at),
    cancelledAt: iso(row.cancelled_at),
    createdAt: iso(row.created_at) ?? '',
    updatedAt: iso(row.updated_at) ?? '',
  };
}

// ── Input checks ────────────────────────────────────────────────────────────

function text(value: unknown, max = 500): string {
  return String(value ?? '').trim().slice(0, max);
}

function textOrNull(value: unknown, max = 500): string | null {
  return text(value, max) || null;
}

function urlOrNull(value: unknown, field: string): string | null {
  const v = text(value, 1000);
  if (!v) return null;
  if (!/^https?:\/\//i.test(v)) throw new Error(`${field} must start with https://`);
  return v;
}

function siteLinkOrNull(value: unknown, field: string): string | null {
  const v = text(value, 1000);
  if (!v) return null;
  if (!v.startsWith('/') && !/^https?:\/\//i.test(v)) {
    throw new Error(`${field} must be a site path such as /acca or a full https:// link`);
  }
  return v;
}

function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Checks and tidies what the edit screen sends. Throws a message the screen can show. */
export function parseWebinarInput(body: unknown): WebinarInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const title = text(b.title, 200);
  if (!title) throw new Error('Title is required');
  const slug = text(b.slug, 120).toLowerCase();
  if (!WEBINAR_SLUG_PATTERN.test(slug)) {
    throw new Error('Page URL can use only lower-case letters, numbers and single hyphens');
  }
  const date = text(b.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date is required');
  const startTime = text(b.startTime, 5);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)) throw new Error('Start time is required');
  const durationMinutes = Math.round(Number(b.durationMinutes));
  if (!Number.isFinite(durationMinutes) || durationMinutes < 15 || durationMinutes > 480) {
    throw new Error('Duration must be between 15 and 480 minutes');
  }
  const timezone = text(b.timezone, 60) || 'Europe/London';
  if (!isValidTimeZone(timezone)) throw new Error('Timezone is not recognised');
  const seatLimit = Math.round(Number(b.seatLimit));
  if (!Number.isFinite(seatLimit) || seatLimit < 1 || seatLimit > 100_000) {
    throw new Error('Seat limit must be a number of at least 1');
  }
  const closes = text(b.registrationCloses, 10) as WebinarRegistrationCloses;
  const tutorId = Number(b.tutorId);
  const zoomRaw = text(b.zoomMeetingId, 300);
  const zoomMeetingId = cleanZoomMeetingId(zoomRaw);
  if (zoomRaw && !zoomMeetingId) throw new Error('Zoom meeting ID should be the 9 to 12 digit number, e.g. 845 7872 7027');
  return {
    slug,
    title,
    qualification: text(b.qualification, 40) || 'ACCA',
    topic: textOrNull(b.topic, 120),
    summary: text(b.summary, 2000),
    date,
    startTime,
    durationMinutes,
    timezone,
    tutorId: Number.isInteger(tutorId) && tutorId > 0 ? tutorId : null,
    hostName: textOrNull(b.hostName, 120),
    platform: text(b.platform, 40) || 'Zoom',
    joiningUrl: urlOrNull(b.joiningUrl, 'Joining link'),
    zoomMeetingId,
    recordingUrl: urlOrNull(b.recordingUrl, 'Recording link'),
    courseName: textOrNull(b.courseName, 160),
    courseUrl: siteLinkOrNull(b.courseUrl, 'Course link'),
    seatLimit,
    registrationCloses: CLOSES.includes(closes) ? closes : 'start',
    sendConfirmation: b.sendConfirmation !== false,
    reminder24h: b.reminder24h !== false,
    reminder1h: b.reminder1h !== false,
    emailRecording: b.emailRecording !== false,
    learningPoints: stringList(b.learningPoints).map(v => v.slice(0, 300)).slice(0, 20),
    agenda: agendaList(b.agenda).map(a => ({ time: a.time.slice(0, 20), item: a.item.slice(0, 300) })).slice(0, 30),
    featured: b.featured === true,
    hidden: b.hidden === true,
  };
}

// ── Queries ─────────────────────────────────────────────────────────────────

const SELECT_WEBINAR = `
  SELECT w.*,
         t.name AS tutor_name, t.bio AS tutor_bio, t.photo_url AS tutor_photo_url,
         (SELECT COUNT(*)::int FROM webinar_registrations r WHERE r.webinar_id = w.id) AS registration_count
  FROM webinars w
  LEFT JOIN tutors t ON t.id = w.tutor_id
`;

export async function listWebinars(): Promise<WebinarAdmin[]> {
  const rows = await sql(`${SELECT_WEBINAR} ORDER BY w.starts_at DESC`) as WebinarRow[];
  return rows.map(rowToWebinar);
}

export function summariseWebinars(webinars: WebinarAdmin[], now: Date = new Date()): WebinarListSummary {
  const upcoming = webinars.filter(w => w.status !== 'draft' && w.status !== 'cancelled'
    && webinarEndsAt(new Date(w.startsAt), w.durationMinutes).getTime() > now.getTime());
  return {
    upcoming: upcoming.length,
    drafts: webinars.filter(w => w.status === 'draft').length,
    upcomingRegistrations: upcoming.reduce((sum, w) => sum + w.registrationCount, 0),
    recordingsPublished: webinars.filter(w => w.status !== 'draft' && w.status !== 'cancelled' && w.recordingUrl).length,
  };
}

async function getRowById(id: number): Promise<WebinarRow | null> {
  const rows = await sql(`${SELECT_WEBINAR} WHERE w.id = $1`, [id]) as WebinarRow[];
  return rows[0] ?? null;
}

async function getRowBySlug(slug: string): Promise<WebinarRow | null> {
  const rows = await sql(`${SELECT_WEBINAR} WHERE w.slug = $1`, [slug]) as WebinarRow[];
  return rows[0] ?? null;
}

export async function getWebinarById(id: number): Promise<WebinarAdmin | null> {
  const row = await getRowById(id);
  return row ? rowToWebinar(row) : null;
}

export async function getWebinarBySlug(slug: string): Promise<WebinarAdmin | null> {
  const row = await getRowBySlug(slug);
  return row ? rowToWebinar(row) : null;
}

export async function slugTaken(slug: string, exceptId: number | null): Promise<boolean> {
  const rows = await sql`SELECT 1 FROM webinars WHERE slug = ${slug} AND id <> ${exceptId ?? 0} LIMIT 1`;
  return rows.length > 0;
}

export async function createWebinar(input: WebinarInput, status: WebinarStoredStatus): Promise<WebinarAdmin> {
  const rows = await sql`
    INSERT INTO webinars (
      slug, title, qualification, topic, summary, webinar_date, start_time, duration_minutes, timezone,
      starts_at, tutor_id, host_name, platform, joining_url, zoom_meeting_id, recording_url, course_name, course_url,
      seat_limit, registration_closes, send_confirmation, reminder_24h, reminder_1h, email_recording,
      learning_points, agenda, featured, hidden, status, published_at
    ) VALUES (
      ${input.slug}, ${input.title}, ${input.qualification}, ${input.topic}, ${input.summary},
      ${input.date}::date, ${input.startTime}, ${input.durationMinutes}, ${input.timezone},
      ((${input.date}::date + ${input.startTime}::time) AT TIME ZONE ${input.timezone}),
      ${input.tutorId}, ${input.hostName}, ${input.platform}, ${input.joiningUrl}, ${input.zoomMeetingId}, ${input.recordingUrl},
      ${input.courseName}, ${input.courseUrl}, ${input.seatLimit}, ${input.registrationCloses},
      ${input.sendConfirmation}, ${input.reminder24h}, ${input.reminder1h}, ${input.emailRecording},
      ${JSON.stringify(input.learningPoints)}::jsonb, ${JSON.stringify(input.agenda)}::jsonb,
      ${input.featured}, ${input.hidden}, ${status},
      ${status === 'published' ? new Date().toISOString() : null}::timestamptz
    )
    RETURNING id
  `;
  const id = (rows[0] as { id: number }).id;
  if (input.featured) await clearOtherFeatured(id);
  return (await getWebinarById(id))!;
}

export async function updateWebinar(
  id: number,
  input: WebinarInput,
  status: WebinarStoredStatus | null,
): Promise<WebinarAdmin | null> {
  const rows = await sql`
    UPDATE webinars SET
      slug = ${input.slug}, title = ${input.title}, qualification = ${input.qualification},
      topic = ${input.topic}, summary = ${input.summary}, webinar_date = ${input.date}::date,
      start_time = ${input.startTime}, duration_minutes = ${input.durationMinutes}, timezone = ${input.timezone},
      starts_at = ((${input.date}::date + ${input.startTime}::time) AT TIME ZONE ${input.timezone}),
      tutor_id = ${input.tutorId}, host_name = ${input.hostName}, platform = ${input.platform},
      joining_url = ${input.joiningUrl}, zoom_meeting_id = ${input.zoomMeetingId}, recording_url = ${input.recordingUrl},
      course_name = ${input.courseName}, course_url = ${input.courseUrl}, seat_limit = ${input.seatLimit},
      registration_closes = ${input.registrationCloses}, send_confirmation = ${input.sendConfirmation},
      reminder_24h = ${input.reminder24h}, reminder_1h = ${input.reminder1h},
      email_recording = ${input.emailRecording},
      learning_points = ${JSON.stringify(input.learningPoints)}::jsonb,
      agenda = ${JSON.stringify(input.agenda)}::jsonb,
      featured = ${input.featured}, hidden = ${input.hidden},
      status = COALESCE(${status}, status),
      published_at = CASE WHEN ${status} = 'published' THEN COALESCE(published_at, NOW()) ELSE published_at END,
      cancelled_at = CASE WHEN ${status} = 'published' THEN NULL ELSE cancelled_at END,
      updated_at = NOW()
    WHERE id = ${id}
    RETURNING id
  `;
  if (!rows.length) return null;
  if (input.featured) await clearOtherFeatured(id);
  return getWebinarById(id);
}

/** Only one webinar is the hub's "Next live session". */
async function clearOtherFeatured(id: number): Promise<void> {
  await sql`UPDATE webinars SET featured = FALSE, updated_at = NOW() WHERE featured AND id <> ${id}`;
}

export async function cancelWebinar(id: number): Promise<WebinarAdmin | null> {
  const rows = await sql`
    UPDATE webinars SET status = 'cancelled', cancelled_at = NOW(), featured = FALSE, updated_at = NOW()
    WHERE id = ${id}
    RETURNING id
  `;
  return rows.length ? getWebinarById(id) : null;
}

export async function deleteWebinar(id: number): Promise<boolean> {
  const rows = await sql`DELETE FROM webinars WHERE id = ${id} AND status = 'draft' RETURNING id`;
  return rows.length > 0;
}

// ── Public shape (what vls-online.com reads) ────────────────────────────────

export type PublicWebinarStatus = 'published' | 'full' | 'completed' | 'cancelled';

export interface PublicWebinar {
  slug: string;
  title: string;
  qualification: string;
  topic: string | null;
  summary: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  timezone: string;
  hostName: string | null;
  hostBio: string | null;
  hostPhotoUrl: string | null;
  learningPoints: string[];
  agenda: WebinarAgendaItem[];
  status: PublicWebinarStatus;
  registrationOpen: boolean;
  recordingUrl: string | null;
  courseName: string | null;
  courseUrl: string | null;
  featured: boolean;
}

export function toPublicWebinar(row: WebinarRow, now: Date = new Date()): PublicWebinar {
  const w = rowToWebinar(row);
  const startsAt = new Date(w.startsAt);
  const status: PublicWebinarStatus = w.displayStatus === 'Cancelled'
    ? 'cancelled'
    : w.displayStatus === 'Completed'
      ? 'completed'
      : w.displayStatus === 'Full'
        ? 'full'
        : 'published';
  return {
    slug: w.slug,
    title: w.title,
    qualification: w.qualification,
    topic: w.topic,
    summary: w.summary,
    date: w.date,
    startTime: w.startTime,
    durationMinutes: w.durationMinutes,
    timezone: w.timezone,
    hostName: w.hostName || row.tutor_name || null,
    hostBio: row.tutor_bio || null,
    hostPhotoUrl: row.tutor_photo_url || null,
    learningPoints: w.learningPoints,
    agenda: w.agenda,
    status,
    registrationOpen: status === 'published'
      && registrationClosesAt(startsAt, w.registrationCloses).getTime() > now.getTime(),
    recordingUrl: w.recordingUrl,
    courseName: w.courseName,
    courseUrl: w.courseUrl,
    featured: w.featured,
  };
}

/** A published or cancelled webinar by its page address. Drafts are not public. */
export async function getPublicWebinarRow(slug: string): Promise<WebinarRow | null> {
  const row = await getRowBySlug(slug);
  if (!row || row.status === 'draft') return null;
  return row;
}

/** Upcoming sessions and past ones with a recording, for the webinars hub. Hidden ones are left out. */
export async function listPublicWebinars(now: Date = new Date()): Promise<PublicWebinar[]> {
  const rows = await sql(
    `${SELECT_WEBINAR}
     WHERE w.status = 'published' AND NOT w.hidden
       AND (w.starts_at + (w.duration_minutes || ' minutes')::interval > NOW() OR w.recording_url IS NOT NULL)
     ORDER BY w.starts_at ASC`,
  ) as WebinarRow[];
  return rows.map(row => toPublicWebinar(row, now));
}

// ── Registrations ───────────────────────────────────────────────────────────

interface RegistrationRow {
  id: number;
  webinar_id: number;
  customer_id: number | null;
  email: string;
  first_name: string | null;
  last_name: string | null;
  stage: string | null;
  marketing_opt_in: boolean;
  source: string;
  is_student: boolean | null;
  time_zone?: string | null;
  zoom_join_url?: string | null;
  zoom_error?: string | null;
  created_at: Date | string;
  total_count?: number | string;
}

function rowToRegistration(row: RegistrationRow): WebinarRegistrationRow {
  return {
    id: row.id,
    webinarId: row.webinar_id,
    customerId: row.customer_id,
    email: row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    stage: row.stage,
    marketingOptIn: row.marketing_opt_in,
    source: row.source === 'vault' ? 'vault' : 'website',
    isStudent: Boolean(row.is_student),
    timeZone: row.time_zone ?? null,
    zoomStatus: row.zoom_join_url ? 'registered' : row.zoom_error ? 'failed' : 'none',
    zoomError: row.zoom_join_url ? null : row.zoom_error ?? null,
    createdAt: iso(row.created_at) ?? '',
  };
}

/**
 * A registrant counts as a current student when their email is already in the
 * Students table (customers) as a real student: synced from Zenler, a Stripe
 * buyer or added by hand. People whose only record came from a webinar or
 * newsletter sign-up are new leads, unless they have since bought or enrolled.
 */
const IS_STUDENT_SQL = `(
  EXISTS (
    SELECT 1 FROM customers c
    WHERE LOWER(c.email) = LOWER(r.email)
      AND (
        COALESCE(c.source, '') NOT IN ('webinar', 'newsletter')
        OR EXISTS (
          SELECT 1 FROM sales s JOIN payment_orders po ON po.id = s.payment_order_id
          WHERE s.customer_id = c.id AND po.status = 'Paid'
        )
        OR EXISTS (SELECT 1 FROM customer_course_status ccs WHERE ccs.customer_id = c.id)
      )
  )
)`;

export type RegistrationFilter = 'all' | 'new' | 'students';

export async function listRegistrations(webinarId: number, options: {
  search?: string | null;
  filter?: RegistrationFilter;
  page?: number;
  pageSize?: number | null;
}): Promise<WebinarRegistrationPage> {
  const search = options.search?.trim().toLowerCase() || null;
  const filter = options.filter ?? 'all';
  const pageSize = options.pageSize === null ? null : Math.min(500, Math.max(1, options.pageSize ?? 50));
  const page = Math.max(1, options.page ?? 1);

  const base = `
    FROM webinar_registrations r
    WHERE r.webinar_id = $1
  `;
  const rows = await sql(
    `SELECT * FROM (
       SELECT r.*, ${IS_STUDENT_SQL} AS is_student ${base}
     ) x
     WHERE ($2::text IS NULL
            OR LOWER(x.email) LIKE '%' || $2 || '%'
            OR LOWER(COALESCE(x.first_name, '') || ' ' || COALESCE(x.last_name, '')) LIKE '%' || $2 || '%')
       AND ($3::text = 'all' OR ($3 = 'students' AND x.is_student) OR ($3 = 'new' AND NOT x.is_student))
     ORDER BY x.created_at DESC
     ${pageSize ? `LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}` : ''}`,
    [webinarId, search, filter],
  ) as RegistrationRow[];

  const countRows = await sql(
    `SELECT
       COUNT(*)::int AS registered,
       COUNT(*) FILTER (WHERE x.is_student)::int AS students,
       COUNT(*) FILTER (WHERE x.marketing_opt_in)::int AS marketing,
       COUNT(*) FILTER (WHERE
         ($2::text IS NULL
          OR LOWER(x.email) LIKE '%' || $2 || '%'
          OR LOWER(COALESCE(x.first_name, '') || ' ' || COALESCE(x.last_name, '')) LIKE '%' || $2 || '%')
         AND ($3::text = 'all' OR ($3 = 'students' AND x.is_student) OR ($3 = 'new' AND NOT x.is_student))
       )::int AS matching
     FROM (SELECT r.*, ${IS_STUDENT_SQL} AS is_student ${base}) x`,
    [webinarId, search, filter],
  ) as Array<{ registered: number; students: number; marketing: number; matching: number }>;
  const counts = countRows[0] ?? { registered: 0, students: 0, marketing: 0, matching: 0 };
  const size = pageSize ?? Math.max(1, counts.matching);

  return {
    items: rows.map(rowToRegistration),
    total: counts.matching,
    page,
    pageSize: size,
    totalPages: Math.max(1, Math.ceil(counts.matching / size)),
    stats: { registered: counts.registered, students: counts.students, marketing: counts.marketing },
  };
}

export async function countRegistrations(webinarId: number): Promise<number> {
  const rows = await sql`SELECT COUNT(*)::int AS n FROM webinar_registrations WHERE webinar_id = ${webinarId}`;
  return Number((rows[0] as { n: number }).n ?? 0);
}

/** Adds a sign-up. If the email is already on the list, keeps the first one and says so. */
export async function addRegistration(input: {
  webinarId: number;
  customerId: number | null;
  email: string;
  firstName: string | null;
  lastName: string | null;
  stage: string | null;
  marketingOptIn: boolean;
  source: 'website' | 'vault';
  /** The registrant's browser time zone; null when unknown (e.g. added in the Vault). */
  timeZone?: string | null;
}): Promise<{ registration: WebinarRegistrationRow; alreadyRegistered: boolean }> {
  const inserted = await sql`
    INSERT INTO webinar_registrations (
      webinar_id, customer_id, email, first_name, last_name, stage, marketing_opt_in, source, time_zone
    ) VALUES (
      ${input.webinarId}, ${input.customerId}, ${input.email}, ${input.firstName}, ${input.lastName},
      ${input.stage}, ${input.marketingOptIn}, ${input.source}, ${input.timeZone ?? null}
    )
    ON CONFLICT (webinar_id, email) DO NOTHING
    RETURNING *, FALSE AS is_student
  ` as RegistrationRow[];
  if (inserted[0]) return { registration: rowToRegistration(inserted[0]), alreadyRegistered: false };

  // Second sign-up with the same email: keep the record, but take a newer opt-in.
  const existing = await sql`
    UPDATE webinar_registrations
    SET marketing_opt_in = marketing_opt_in OR ${input.marketingOptIn},
        stage = COALESCE(stage, ${input.stage}),
        time_zone = COALESCE(${input.timeZone ?? null}, time_zone)
    WHERE webinar_id = ${input.webinarId} AND email = ${input.email}
    RETURNING *, FALSE AS is_student
  ` as RegistrationRow[];
  return { registration: rowToRegistration(existing[0]), alreadyRegistered: true };
}

export async function deleteRegistration(webinarId: number, registrationId: number): Promise<boolean> {
  const rows = await sql`
    DELETE FROM webinar_registrations WHERE id = ${registrationId} AND webinar_id = ${webinarId} RETURNING id
  `;
  return rows.length > 0;
}

export type RegistrationEmailColumn =
  | 'confirmation_sent_at'
  | 'reminder_24h_sent_at'
  | 'reminder_1h_sent_at'
  | 'recording_sent_at';

export async function markRegistrationEmailed(id: number, column: RegistrationEmailColumn): Promise<void> {
  // The column name comes from the fixed list above, never from a request.
  await sql(`UPDATE webinar_registrations SET ${column} = NOW() WHERE id = $1`, [id]);
}

export interface RegistrationToEmail {
  id: number;
  email: string;
  firstName: string | null;
  webinarId: number;
  timeZone: string | null;
  lastName?: string | null;
  /** This person's own Zoom link, when they have been registered on Zoom. */
  zoomJoinUrl: string | null;
}

type EmailRow = {
  id: number; email: string; first_name: string | null; last_name: string | null;
  webinar_id: number; time_zone: string | null; zoom_join_url: string | null;
};

function toEmailRow(r: EmailRow): RegistrationToEmail {
  return {
    id: r.id, email: r.email, firstName: r.first_name, lastName: r.last_name,
    webinarId: r.webinar_id, timeZone: r.time_zone, zoomJoinUrl: r.zoom_join_url,
  };
}

/** Sign-ups that are due one automatic email, oldest webinars first. */
export async function registrationsDueEmail(kind: 'reminder_24h' | 'reminder_1h' | 'recording', limit: number): Promise<RegistrationToEmail[]> {
  let rows: EmailRow[];
  if (kind === 'reminder_24h') {
    // Within 24 hours of the start, and only for people who signed up before that window opened.
    rows = await sql`
      SELECT r.id, r.email, r.first_name, r.last_name, r.webinar_id, r.time_zone, r.zoom_join_url
      FROM webinar_registrations r JOIN webinars w ON w.id = r.webinar_id
      WHERE w.status = 'published' AND w.reminder_24h AND r.reminder_24h_sent_at IS NULL
        AND w.starts_at > NOW() + INTERVAL '1 hour'
        AND w.starts_at <= NOW() + INTERVAL '24 hours'
        AND r.created_at < w.starts_at - INTERVAL '24 hours'
      ORDER BY w.starts_at, r.id
      LIMIT ${limit}
    ` as typeof rows;
  } else if (kind === 'reminder_1h') {
    rows = await sql`
      SELECT r.id, r.email, r.first_name, r.last_name, r.webinar_id, r.time_zone, r.zoom_join_url
      FROM webinar_registrations r JOIN webinars w ON w.id = r.webinar_id
      WHERE w.status = 'published' AND w.reminder_1h AND r.reminder_1h_sent_at IS NULL
        AND w.starts_at > NOW()
        AND w.starts_at <= NOW() + INTERVAL '1 hour'
        AND r.created_at < w.starts_at - INTERVAL '1 hour'
      ORDER BY w.starts_at, r.id
      LIMIT ${limit}
    ` as typeof rows;
  } else {
    // After the session ends and a recording link is set. Stops after 30 days so old sessions stay quiet.
    rows = await sql`
      SELECT r.id, r.email, r.first_name, r.last_name, r.webinar_id, r.time_zone, r.zoom_join_url
      FROM webinar_registrations r JOIN webinars w ON w.id = r.webinar_id
      WHERE w.status = 'published' AND w.email_recording AND w.recording_url IS NOT NULL
        AND r.recording_sent_at IS NULL
        AND w.starts_at + (w.duration_minutes || ' minutes')::interval <= NOW()
        AND w.starts_at > NOW() - INTERVAL '30 days'
      ORDER BY w.starts_at, r.id
      LIMIT ${limit}
    ` as typeof rows;
  }
  return rows.map(toEmailRow);
}

export async function allRegistrationEmails(webinarId: number): Promise<RegistrationToEmail[]> {
  const rows = await sql`
    SELECT id, email, first_name, last_name, webinar_id, time_zone, zoom_join_url
    FROM webinar_registrations WHERE webinar_id = ${webinarId} ORDER BY id
  ` as EmailRow[];
  return rows.map(toEmailRow);
}

// ── Zoom links per registration ─────────────────────────────────────────────

export async function getRegistrationForEmail(webinarId: number, registrationId: number): Promise<RegistrationToEmail | null> {
  const rows = await sql`
    SELECT id, email, first_name, last_name, webinar_id, time_zone, zoom_join_url
    FROM webinar_registrations WHERE id = ${registrationId} AND webinar_id = ${webinarId}
  ` as EmailRow[];
  return rows[0] ? toEmailRow(rows[0]) : null;
}

export async function saveZoomRegistration(id: number, registrantId: string, joinUrl: string): Promise<void> {
  await sql`
    UPDATE webinar_registrations
    SET zoom_registrant_id = ${registrantId}, zoom_join_url = ${joinUrl}, zoom_registered_at = NOW(), zoom_error = NULL
    WHERE id = ${id}
  `;
}

export async function saveZoomError(id: number, message: string): Promise<void> {
  await sql`UPDATE webinar_registrations SET zoom_error = ${message.slice(0, 500)} WHERE id = ${id}`;
}

/** Old links belong to the old meeting, so a new meeting ID clears them. */
export async function clearZoomRegistrations(webinarId: number): Promise<void> {
  await sql`
    UPDATE webinar_registrations
    SET zoom_registrant_id = NULL, zoom_join_url = NULL, zoom_registered_at = NULL, zoom_error = NULL
    WHERE webinar_id = ${webinarId}
  `;
}

/** Registrants of this webinar who don't have a Zoom link yet. */
export async function registrationsWithoutZoom(webinarId: number, limit: number): Promise<RegistrationToEmail[]> {
  const rows = await sql`
    SELECT id, email, first_name, last_name, webinar_id, time_zone, zoom_join_url
    FROM webinar_registrations
    WHERE webinar_id = ${webinarId} AND zoom_join_url IS NULL
    ORDER BY id
    LIMIT ${limit}
  ` as EmailRow[];
  return rows.map(toEmailRow);
}

export async function countWithoutZoom(webinarId: number): Promise<number> {
  const rows = await sql`
    SELECT COUNT(*)::int AS n FROM webinar_registrations WHERE webinar_id = ${webinarId} AND zoom_join_url IS NULL
  `;
  return Number((rows[0] as { n: number }).n ?? 0);
}

export type { WebinarRow };

export async function findRegistrationId(webinarId: number, email: string): Promise<number | null> {
  const rows = await sql`SELECT id FROM webinar_registrations WHERE webinar_id = ${webinarId} AND email = ${email} LIMIT 1`;
  return (rows[0] as { id: number } | undefined)?.id ?? null;
}
