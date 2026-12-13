import type { ComboChargeLine } from './comboBundlePrice';

/**
 * The site page a checkout started from, as site_urls stores it: no query, hash or trailing slash.
 * Null when the site sent no same-site path.
 */
export function conversionPagePath(cancelPath: unknown): string | null {
  if (typeof cancelPath !== 'string') return null;
  const raw = cancelPath.trim();
  if (
    !raw.startsWith('/')
    || raw.startsWith('//')
    || raw.includes('://')
    || raw.includes('\\')
    || raw.length > 500
  ) {
    return null;
  }
  const path = raw.split(/[?#]/, 1)[0] ?? '';
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return trimmed || '/';
}

/** The price each combo paper was charged on, by Zenler course id. Null for a single course. */
export function comboPaperPriceIds(lines: ComboChargeLine[] | null | undefined): Record<string, number> | null {
  if (!lines?.length) return null;
  const map: Record<string, number> = {};
  for (const line of lines) {
    const zenlerCourseId = line.zenlerCourseId?.trim() ?? '';
    const priceId = line.coursePriceId;
    if (!/^\d+$/.test(zenlerCourseId) || priceId == null || !Number.isInteger(priceId) || priceId <= 0) continue;
    map[zenlerCourseId] = priceId;
  }
  return Object.keys(map).length ? map : null;
}

/** A one-paper combo is sold as that paper: its name replaces the combo pack's. */
export function comboCheckoutTitle(lines: ComboChargeLine[] | null | undefined): string | null {
  if (lines?.length !== 1) return null;
  return lines[0].courseName?.trim() || null;
}

/**
 * The plan to show when a combo has no exam session: the papers' own plan, e.g. "Four Months Access".
 * Papers on different plans list each one once. Null keeps the caller's label.
 */
export function comboPlanLabel(lines: ComboChargeLine[] | null | undefined): string | null {
  const titles: string[] = [];
  for (const line of lines ?? []) {
    const title = line.planTitle?.trim();
    if (title && !titles.includes(title)) titles.push(title);
  }
  return titles.length ? titles.join(' / ') : null;
}
