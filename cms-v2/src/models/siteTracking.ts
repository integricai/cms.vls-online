import { sql } from '../db/client';
import { assembleTrackingDays, summarizeEnrolments, type TrackingRange, type TrackingReport, type TrackingTables } from '../../shared/siteTracking';
import { siteVisitorKey } from './siteAnalytics';
import type { ClassifiedTrackingVisit } from '../services/siteTracking';

type CountRow = { label: string | null; visitors: number };
type SourceRow = { source: string | null; medium: string | null; visitors: number };
type ChannelDayRow = { date: string | Date; label: string | null; visitors: number };
type AudienceRow = { unique_visits: number; returning_visits: number };
type EnrolmentRow = {
  campaign: string | null;
  source: string | null;
  medium: string | null;
  currency: string | null;
  amount: string | number | null;
  meta_click: boolean;
  google_click: boolean;
  from_gad: boolean;
};
type CampaignCountRow = { label: string | null; visitors: number; meta_click: boolean; google_click: boolean };

function isoDay(value: string | Date): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function counts(rows: CountRow[], emptyLabel: string): TrackingReport['channels'] {
  return rows.map(row => ({
    label: row.label?.trim() || emptyLabel,
    visitors: Number(row.visitors) || 0,
  }));
}

export async function recordTrackingVisit(
  ip: string,
  userAgent: string,
  visit: ClassifiedTrackingVisit,
  country: string | null,
  now = new Date(),
): Promise<void> {
  const visitedOn = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const visitorKey = siteVisitorKey(ip, userAgent);
  await sql`
    INSERT INTO site_tracking_visits (
      visited_on, visitor_key, channel, source, medium, campaign, content, term,
      landing_path, country, device, locale
    ) VALUES (
      CAST(${visitedOn} AS date),
      ${visitorKey},
      ${visit.channel},
      ${visit.source},
      ${visit.medium},
      ${visit.campaign},
      ${visit.content},
      ${visit.term},
      ${visit.landingPath},
      ${country},
      ${visit.device},
      ${visit.locale}
    )
    ON CONFLICT (visited_on, visitor_key) DO NOTHING
  `;
}

export type TrackingBreakdown = TrackingTables;

// The tables under the Visits chart. channels: null counts every visit; a list counts only visits from those channels.
export async function buildTrackingBreakdown(
  bounds: { start: string; end: string },
  channels: string[] | null,
): Promise<TrackingBreakdown> {
  const all = channels === null;
  const only = channels ?? [];
  const [channelRows, campaignRows, landingRows, countryRows, sourceRows, deviceRows, localeRows, audienceRows] = await Promise.all([
    sql`
      SELECT channel AS label, COUNT(*)::int AS visitors
      FROM site_tracking_visits
      WHERE visited_on >= CAST(${bounds.start} AS date)
        AND visited_on <= CAST(${bounds.end} AS date)
        AND (${all}::boolean OR COALESCE(channel, 'Direct') = ANY(${only}::text[]))
      GROUP BY channel
      ORDER BY visitors DESC, channel
    `,
    sql`
      SELECT
        campaign AS label,
        COUNT(*)::int AS visitors,
        BOOL_OR(channel = 'Meta') AS meta_click,
        BOOL_OR(channel = 'Google Ads') AS google_click
      FROM site_tracking_visits
      WHERE visited_on >= CAST(${bounds.start} AS date)
        AND visited_on <= CAST(${bounds.end} AS date)
        AND (${all}::boolean OR COALESCE(channel, 'Direct') = ANY(${only}::text[]))
        AND campaign IS NOT NULL
      GROUP BY campaign
      ORDER BY visitors DESC, campaign
    `,
    sql`
      SELECT landing_path AS label, COUNT(*)::int AS visitors
      FROM site_tracking_visits
      WHERE visited_on >= CAST(${bounds.start} AS date)
        AND visited_on <= CAST(${bounds.end} AS date)
        AND (${all}::boolean OR COALESCE(channel, 'Direct') = ANY(${only}::text[]))
      GROUP BY landing_path
      ORDER BY visitors DESC, landing_path
    `,
    sql`
      SELECT country AS label, COUNT(*)::int AS visitors
      FROM site_tracking_visits
      WHERE visited_on >= CAST(${bounds.start} AS date)
        AND visited_on <= CAST(${bounds.end} AS date)
        AND (${all}::boolean OR COALESCE(channel, 'Direct') = ANY(${only}::text[]))
      GROUP BY country
      ORDER BY visitors DESC, country
    `,
    sql`
      SELECT source, medium, COUNT(*)::int AS visitors
      FROM site_tracking_visits
      WHERE visited_on >= CAST(${bounds.start} AS date)
        AND visited_on <= CAST(${bounds.end} AS date)
        AND (${all}::boolean OR COALESCE(channel, 'Direct') = ANY(${only}::text[]))
        AND (source IS NOT NULL OR medium IS NOT NULL)
      GROUP BY source, medium
      ORDER BY visitors DESC, source, medium
    `,
    sql`
      SELECT device AS label, COUNT(*)::int AS visitors
      FROM site_tracking_visits
      WHERE visited_on >= CAST(${bounds.start} AS date)
        AND visited_on <= CAST(${bounds.end} AS date)
        AND (${all}::boolean OR COALESCE(channel, 'Direct') = ANY(${only}::text[]))
      GROUP BY device
      ORDER BY visitors DESC, device
    `,
    sql`
      SELECT locale AS label, COUNT(*)::int AS visitors
      FROM site_tracking_visits
      WHERE visited_on >= CAST(${bounds.start} AS date)
        AND visited_on <= CAST(${bounds.end} AS date)
        AND (${all}::boolean OR COALESCE(channel, 'Direct') = ANY(${only}::text[]))
      GROUP BY locale
      ORDER BY visitors DESC, locale
    `,
    sql`
      SELECT
        COUNT(*)::int AS unique_visits,
        COUNT(*) FILTER (WHERE day_count > 1 OR has_earlier)::int AS returning_visits
      FROM (
        SELECT
          visits.visitor_key,
          COUNT(*)::int AS day_count,
          EXISTS (
            SELECT 1
            FROM site_tracking_visits earlier
            WHERE earlier.visitor_key = visits.visitor_key
              AND earlier.visited_on < CAST(${bounds.start} AS date)
          ) AS has_earlier
        FROM site_tracking_visits visits
        WHERE visits.visited_on >= CAST(${bounds.start} AS date)
          AND visits.visited_on <= CAST(${bounds.end} AS date)
          AND (${all}::boolean OR COALESCE(visits.channel, 'Direct') = ANY(${only}::text[]))
        GROUP BY visits.visitor_key
      ) people
    `,
  ]);

  const channelList = counts(channelRows as CountRow[], 'Direct');
  const audience = (audienceRows as AudienceRow[])[0];
  return {
    // Returning counts a person seen on an earlier day through any channel.
    visitors: channelList.reduce((sum, row) => sum + row.visitors, 0),
    uniqueVisits: Number(audience?.unique_visits) || 0,
    returningVisits: Number(audience?.returning_visits) || 0,
    channels: channelList,
    campaigns: (campaignRows as CampaignCountRow[]).map(row => ({
      label: row.label?.trim() || 'No campaign',
      visitors: Number(row.visitors) || 0,
      meta: row.meta_click === true,
      google: row.google_click === true,
    })),
    landingPages: counts(landingRows as CountRow[], '/'),
    countries: counts(countryRows as CountRow[], 'Unknown'),
    devices: counts(deviceRows as CountRow[], 'desktop'),
    locales: counts(localeRows as CountRow[], 'en'),
    sources: (sourceRows as SourceRow[]).map(row => ({
      source: row.source?.trim() || 'Not set',
      medium: row.medium?.trim() || 'Not set',
      visitors: Number(row.visitors) || 0,
    })),
  };
}

/** Paid production orders in the period, grouped by where the buyer came from. */
export async function loadEnrolmentSummary(bounds: { start: string; end: string }): Promise<ReturnType<typeof summarizeEnrolments>> {
  const enrolmentRows = await sql`
      SELECT
        COALESCE(NULLIF(BTRIM(utm_campaign), ''), NULLIF(BTRIM(gad_campaign_id), '')) AS campaign,
        NULLIF(BTRIM(utm_source), '') AS source,
        NULLIF(BTRIM(utm_medium), '') AS medium,
        currency,
        amount,
        (
          NULLIF(BTRIM(fbclid), '') IS NOT NULL
          OR NULLIF(BTRIM(fbc), '') IS NOT NULL
          OR LOWER(BTRIM(COALESCE(utm_source, ''))) IN ('facebook', 'fb', 'instagram', 'ig', 'meta', 'an')
        ) AS meta_click,
        (
          NULLIF(BTRIM(gclid), '') IS NOT NULL
          OR NULLIF(BTRIM(gbraid), '') IS NOT NULL
          OR NULLIF(BTRIM(wbraid), '') IS NOT NULL
          OR NULLIF(BTRIM(gad_source), '') IS NOT NULL
          OR NULLIF(BTRIM(gad_campaign_id), '') IS NOT NULL
          OR LOWER(BTRIM(COALESCE(utm_source, ''))) IN ('google', 'googleads', 'adwords', 'youtube')
        ) AS google_click,
        (
          NULLIF(BTRIM(utm_campaign), '') IS NULL
          AND NULLIF(BTRIM(gad_campaign_id), '') IS NOT NULL
        ) AS from_gad
      FROM payment_orders
      WHERE paid_at IS NOT NULL
        AND checkout_environment = 'production'
        AND COALESCE(status, 'Paid') <> 'Refunded'
        AND (paid_at AT TIME ZONE 'Europe/London')::date >= CAST(${bounds.start} AS date)
        AND (paid_at AT TIME ZONE 'Europe/London')::date <= CAST(${bounds.end} AS date)
  `;

  return summarizeEnrolments((enrolmentRows as EnrolmentRow[]).map(row => ({
    campaign: row.campaign,
    source: row.source,
    medium: row.medium,
    currency: row.currency,
    amount: Number(row.amount) || 0,
    metaClick: row.meta_click === true,
    googleClick: row.google_click === true,
    fromGoogleId: row.from_gad === true,
  })));
}

/** previousBounds: also count paid enrolments in the comparison period. */
export async function buildTrackingReport(
  range: TrackingRange,
  bounds: { start: string; end: string },
  previousBounds?: { start: string; end: string },
): Promise<TrackingReport> {
  const [channelDayRows, breakdown, enrolmentSummary, previousEnrolments] = await Promise.all([
    sql`
      SELECT visited_on::text AS date, channel AS label, COUNT(*)::int AS visitors
      FROM site_tracking_visits
      WHERE visited_on >= CAST(${bounds.start} AS date)
        AND visited_on <= CAST(${bounds.end} AS date)
      GROUP BY visited_on, channel
      ORDER BY visited_on
    `,
    buildTrackingBreakdown(bounds, null),
    loadEnrolmentSummary(bounds),
    previousBounds ? loadEnrolmentSummary(previousBounds) : Promise.resolve(null),
  ]);

  const channelList = breakdown.channels;
  const days = assembleTrackingDays(
    bounds.start,
    bounds.end,
    (channelDayRows as ChannelDayRow[]).map(row => ({
      date: isoDay(row.date),
      channel: row.label?.trim() || 'Direct',
      visitors: Number(row.visitors) || 0,
    })),
    channelList.map(row => row.label),
  );

  return {
    range,
    start: bounds.start,
    end: bounds.end,
    days,
    ...breakdown,
    enrolments: enrolmentSummary.enrolments,
    enrolmentChannels: enrolmentSummary.channels,
    ...(previousEnrolments ? {
      previousEnrolments: previousEnrolments.enrolments,
      previousEnrolmentChannels: previousEnrolments.channels,
    } : {}),
  };
}
