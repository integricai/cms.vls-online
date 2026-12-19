/**
 * Zoom API (Server-to-Server OAuth app "VLS Vault Webinars").
 * Needs ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID and ZOOM_CLIENT_SECRET. Without them,
 * zoomConfigured() is false and webinars fall back to the shared joining link.
 */

const TOKEN_URL = 'https://zoom.us/oauth/token';
const API_URL = 'https://api.zoom.us/v2';
const TIMEOUT_MS = 8000;

export class ZoomError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: number) {
    super(message);
  }
}

function credentials() {
  const accountId = process.env.ZOOM_ACCOUNT_ID?.trim();
  const clientId = process.env.ZOOM_CLIENT_ID?.trim();
  const clientSecret = process.env.ZOOM_CLIENT_SECRET?.trim();
  return accountId && clientId && clientSecret ? { accountId, clientId, clientSecret } : null;
}

export function zoomConfigured(): boolean {
  return credentials() !== null;
}

/** "845 7872 7027", "845-7872-7027" or a zoom.us/j/… link → "84578727027". Null if it isn't a meeting ID. */
export function cleanZoomMeetingId(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const fromLink = raw.match(/zoom\.us\/(?:j|w|s|meeting\/register)\/(\d{9,12})/i);
  const digits = fromLink ? fromLink[1] : raw.replace(/[\s-]/g, '');
  return /^\d{9,12}$/.test(digits) ? digits : null;
}

let cachedToken: { value: string; expiresAt: number } | null = null;

async function zoomFetch(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    throw new ZoomError(aborted ? 'Zoom did not answer in time' : 'Could not reach Zoom', 0);
  } finally {
    clearTimeout(timer);
  }
}

async function accessToken(force = false): Promise<string> {
  const creds = credentials();
  if (!creds) throw new ZoomError('Zoom is not connected (ZOOM_* settings missing)', 0);
  if (!force && cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
  const res = await zoomFetch(
    `${TOKEN_URL}?grant_type=account_credentials&account_id=${encodeURIComponent(creds.accountId)}`,
    { method: 'POST', headers: { Authorization: `Basic ${basic}` } },
  );
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; reason?: string; error?: string };
  if (!res.ok || !body.access_token) {
    throw new ZoomError(`Zoom sign-in failed: ${body.reason || body.error || res.status}`, res.status);
  }
  cachedToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return cachedToken.value;
}

async function zoomApi<T>(method: string, path: string, body?: unknown): Promise<T> {
  const send = async (token: string) => zoomFetch(`${API_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let res = await send(await accessToken());
  // A token can be revoked early (e.g. the app was re-activated). Get a fresh one once.
  if (res.status === 401) res = await send(await accessToken(true));
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => ({}))) as T & { message?: string; code?: number };
  if (!res.ok) throw new ZoomError(json.message || `Zoom error ${res.status}`, res.status, json.code);
  return json;
}

export interface ZoomMeeting {
  id: number;
  topic: string;
  start_time?: string;
  timezone?: string;
  settings?: {
    approval_type?: number;
    registrants_confirmation_email?: boolean;
  };
}

export async function getZoomMeeting(meetingId: string): Promise<ZoomMeeting> {
  return zoomApi<ZoomMeeting>('GET', `/meetings/${meetingId}`);
}

/**
 * Turns on registration with automatic approval (so Zoom returns each person's
 * link straight away) and switches off Zoom's own confirmation email, so
 * students get only the VLS email.
 */
export async function prepareZoomMeeting(meetingId: string): Promise<void> {
  await zoomApi('PATCH', `/meetings/${meetingId}`, {
    settings: { approval_type: 0, registrants_confirmation_email: false },
  });
}

/**
 * Adds a person to the meeting. Zoom returns the same registrant and link if
 * the email is already registered, so calling this twice is safe.
 */
export async function addZoomRegistrant(
  meetingId: string,
  person: { email: string; firstName: string | null; lastName: string | null },
): Promise<{ registrantId: string; joinUrl: string }> {
  const res = await zoomApi<{ registrant_id?: string; join_url?: string }>('POST', `/meetings/${meetingId}/registrants`, {
    email: person.email,
    first_name: (person.firstName || person.email.split('@')[0]).slice(0, 64),
    last_name: (person.lastName || '').slice(0, 64) || undefined,
  });
  if (!res.registrant_id || !res.join_url) {
    throw new ZoomError('Zoom did not return a joining link (is approval set to automatic?)', 200);
  }
  return { registrantId: res.registrant_id, joinUrl: res.join_url };
}
