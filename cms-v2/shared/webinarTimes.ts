/**
 * Webinar times for people in different places. A registrant's own zone comes
 * from their browser when they sign up; everyone also sees the four places
 * most of our students are in.
 */

export const UK_ZONE = 'Europe/London';

export const AUDIENCE_ZONES: ReadonlyArray<{ label: string; zone: string }> = [
  { label: 'UK', zone: 'Europe/London' },
  { label: 'UAE', zone: 'Asia/Dubai' },
  { label: 'Pakistan', zone: 'Asia/Karachi' },
  { label: 'India', zone: 'Asia/Kolkata' },
];

/** Zones that are the same clock as one of the four places, so they use its short name. */
const SAME_AS: Record<string, string> = {
  'Europe/Belfast': 'UK',
  'Europe/Jersey': 'UK',
  'Europe/Guernsey': 'UK',
  'Europe/Isle_of_Man': 'UK',
  'Asia/Muscat': 'UAE',
  'Asia/Calcutta': 'India',
};

/** An IANA zone the runtime knows, e.g. "Asia/Dubai"; anything else → null. */
export function cleanTimeZone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const zone = value.trim().slice(0, 64);
  if (!/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(zone)) return null;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
}

/** "UAE time", "UK time", or the zone's own name, e.g. "Arabian Standard Time". */
export function zoneLabel(zone: string, at: Date = new Date()): string {
  const known = AUDIENCE_ZONES.find(z => z.zone === zone)?.label ?? SAME_AS[zone];
  if (known) return `${known} time`;
  try {
    const name = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'long' })
      .formatToParts(at)
      .find(part => part.type === 'timeZoneName')?.value;
    if (name && !/^GMT[+-]/.test(name)) return name;
  } catch {
    // fall through
  }
  const city = zone.split('/').pop()?.replace(/_/g, ' ');
  return city ? `${city} time` : 'local time';
}

/** "8:00 pm" in a zone. */
export function timeIn(at: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, hour: 'numeric', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at);
  const hour = Number(parts.find(p => p.type === 'hour')?.value ?? 0);
  const minute = parts.find(p => p.type === 'minute')?.value ?? '00';
  return `${hour % 12 === 0 ? 12 : hour % 12}:${minute} ${hour >= 12 ? 'pm' : 'am'}`;
}

/** "Friday, 18 December 2026" in a zone. */
export function dateIn(at: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).formatToParts(at);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return `${get('weekday')}, ${get('day')} ${get('month')} ${get('year')}`;
}

function dayKey(at: Date, zone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

function shortWeekday(at: Date, zone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short' }).format(at);
}

/**
 * "Friday, 18 December 2026, 8:00 pm UAE time" in the registrant's zone,
 * or UK time when we don't know where they are.
 */
export function webinarWhen(startsAt: string | Date, zone?: string | null): string {
  const at = new Date(startsAt);
  const z = cleanTimeZone(zone) ?? UK_ZONE;
  return `${dateIn(at, z)}, ${timeIn(at, z)} ${zoneLabel(z, at)}`;
}

/**
 * "UK 4:00 pm · UAE 8:00 pm · Pakistan 9:00 pm · India 9:30 pm".
 * A place whose date differs from the main zone's gets its weekday, e.g. "India 1:30 am (Sat)".
 */
export function webinarAudienceTimes(startsAt: string | Date, zone?: string | null): string {
  const at = new Date(startsAt);
  const main = dayKey(at, cleanTimeZone(zone) ?? UK_ZONE);
  return AUDIENCE_ZONES.map(({ label, zone: z }) => {
    const other = dayKey(at, z) !== main ? ` (${shortWeekday(at, z)})` : '';
    return `${label} ${timeIn(at, z)}${other}`;
  }).join(' · ');
}
