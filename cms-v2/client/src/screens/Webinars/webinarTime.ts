export const UK_ZONE = 'Europe/London';

export const TIMEZONES = ['Europe/London', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata'];

/** The places shown under "Students will see". */
export const AUDIENCE_ZONES: Array<{ label: string; zone: string }> = [
  { label: 'UK', zone: 'Europe/London' },
  { label: 'UAE', zone: 'Asia/Dubai' },
  { label: 'Pakistan', zone: 'Asia/Karachi' },
  { label: 'India', zone: 'Asia/Kolkata' },
];

function zoneOffsetMs(instant: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value ?? 0);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - instant;
}

/** The moment a wall-clock date and time happen in a timezone. */
export function zonedInstant(date: string, time: string, zone: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const guess = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  try {
    let instant = guess - zoneOffsetMs(guess, zone);
    instant = guess - zoneOffsetMs(instant, zone);
    return new Date(instant);
  } catch {
    return null;
  }
}

function dayKey(instant: Date, zone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}

/** "7:00 pm" */
export function clockText(instant: Date, zone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: true })
    .format(instant)
    .replace(/\s?([ap])\.?m\.?/i, ' $1m')
    .toLowerCase();
}

/** Time in another zone, marked "(+1 day)" when the date moves on from the UK date. */
export function audienceTime(instant: Date, zone: string): string {
  const uk = dayKey(instant, UK_ZONE);
  const there = dayKey(instant, zone);
  const shift = there > uk ? ' (+1 day)' : there < uk ? ' (−1 day)' : '';
  return clockText(instant, zone) + shift;
}

/** "Wed 14 Jan 2027" */
export function ukDateText(instant: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: UK_ZONE, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    .format(instant)
    .replace(',', '');
}

/** "Wed 14 Jan" */
export function ukShortDate(instant: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: UK_ZONE, weekday: 'short', day: 'numeric', month: 'short' })
    .format(instant)
    .replace(',', '');
}

export function ukMonthDay(instant: Date): { month: string; day: string } {
  return {
    month: new Intl.DateTimeFormat('en-GB', { timeZone: UK_ZONE, month: 'short' }).format(instant),
    day: new Intl.DateTimeFormat('en-GB', { timeZone: UK_ZONE, day: 'numeric' }).format(instant),
  };
}

/** "13 Jan, 7 pm" for the reminders card. */
export function ukReminderText(instant: Date): string {
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: UK_ZONE, day: 'numeric', month: 'short' }).format(instant);
  const time = clockText(instant, UK_ZONE).replace(':00', '');
  return `${day}, ${time}`;
}

/** "10 Dec, 14:02" */
export function ukStampText(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: UK_ZONE, day: 'numeric', month: 'short' }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: UK_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  return `${day}, ${time}`;
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

export function publicSiteUrl(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  return (env?.VITE_PUBLIC_SITE_URL || 'https://vls-online.com').replace(/\/+$/, '');
}
