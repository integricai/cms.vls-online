import assert from 'assert';
import { compareTrackingTables, trackingPreviousBounds, type TrackingTables } from '../../shared/siteTracking';
import { classifyTrackingVisit, cleanSessionId, parseTrackingVisit, trackingAllowed, TRACKING_CONSENT_REGIONS, type TrackingVisitInput } from './siteTracking';

function visit(overrides: Partial<TrackingVisitInput> = {}): TrackingVisitInput {
  return {
    consent: 'granted',
    landingPath: '/acca',
    sessionId: null,
    source: null,
    medium: null,
    campaign: null,
    content: null,
    term: null,
    googleCampaignId: null,
    hasGoogleClick: false,
    hasMetaClick: false,
    referrerHost: null,
    device: 'desktop',
    ...overrides,
  };
}

function run(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ok ${name}`);
  } catch (err) {
    console.error(`  fail ${name}`);
    throw err;
  }
}

console.log('siteTracking tests');

run('google click becomes Google Ads and keeps the campaign id', () => {
  const row = classifyTrackingVisit(visit({ hasGoogleClick: true, googleCampaignId: '123456789' }));
  assert.strictEqual(row.channel, 'Google Ads');
  assert.strictEqual(row.campaign, '123456789');
});

run('meta click becomes Meta', () => {
  assert.strictEqual(classifyTrackingVisit(visit({ hasMetaClick: true })).channel, 'Meta');
});

run('email campaign stays a campaign', () => {
  const row = classifyTrackingVisit(visit({
    source: 'newsletter',
    medium: 'email',
    campaign: 'March offer',
  }));
  assert.strictEqual(row.channel, 'Other campaign');
  assert.strictEqual(row.campaign, 'March offer');
  assert.strictEqual(row.medium, 'email');
});

run('search referrer is organic and direct stays direct', () => {
  assert.strictEqual(classifyTrackingVisit(visit({ referrerHost: 'www.google.co.uk' })).channel, 'Organic search');
  assert.strictEqual(classifyTrackingVisit(visit({ referrerHost: 'www.vls-online.com' })).channel, 'Direct');
  assert.strictEqual(classifyTrackingVisit(visit({ referrerHost: 'partner.example' })).channel, 'Referral');
});

run('arabic path sets the language', () => {
  assert.strictEqual(classifyTrackingVisit(visit({ landingPath: '/ar/cima' })).locale, 'ar');
  assert.strictEqual(classifyTrackingVisit(visit({ landingPath: '/cima' })).locale, 'en');
});

run('parser drops click ids and unsafe text', () => {
  const parsed = parseTrackingVisit({
    consent: 'unknown',
    landingPath: '/acca?gclid=secret',
    source: '<script>',
    googleCampaignId: 'not-a-campaign',
    hasGoogleClick: true,
    referrerHost: 'News.Example.com.',
    device: 'phone',
  });
  assert.strictEqual(parsed.landingPath, '/acca');
  assert.strictEqual(parsed.source, null);
  assert.strictEqual(parsed.googleCampaignId, null);
  assert.strictEqual(parsed.hasGoogleClick, true);
  assert.strictEqual(parsed.referrerHost, 'news.example.com');
  assert.strictEqual(parsed.device, 'desktop');
});

run('session id is a version-4 uuid', () => {
  assert.strictEqual(cleanSessionId(' 550E8400-E29B-41D4-A716-446655440000 '), '550e8400-e29b-41d4-a716-446655440000');
  assert.strictEqual(cleanSessionId('550e8400-e29b-11d4-a716-446655440000'), null);
  assert.strictEqual(cleanSessionId('not-a-session'), null);
  assert.strictEqual(parseTrackingVisit({ sessionId: '550e8400-e29b-41d4-a716-446655440000' }).sessionId, '550e8400-e29b-41d4-a716-446655440000');
});

run('only the uk waits for accept', () => {
  assert.deepStrictEqual([...TRACKING_CONSENT_REGIONS], ['GB']);
  assert.strictEqual(trackingAllowed('unknown', 'GB', TRACKING_CONSENT_REGIONS), false);
  assert.strictEqual(trackingAllowed('unknown', 'DE', TRACKING_CONSENT_REGIONS), true);
  assert.strictEqual(trackingAllowed('unknown', 'IN', TRACKING_CONSENT_REGIONS), true);
  assert.strictEqual(trackingAllowed('unknown', null, TRACKING_CONSENT_REGIONS), false);
  assert.strictEqual(trackingAllowed('granted', 'GB', TRACKING_CONSENT_REGIONS), true);
  assert.strictEqual(trackingAllowed('denied', 'DE', TRACKING_CONSENT_REGIONS), false);
});

run('compares Visits with the right earlier period', () => {
  const prev = (start: string, end: string, range: Parameters<typeof trackingPreviousBounds>[1]) => trackingPreviousBounds({ start, end }, range);
  assert.deepStrictEqual(prev('2026-12-01', '2026-12-03', 'this_month'), { start: '2026-11-01', end: '2026-11-03' });
  assert.deepStrictEqual(prev('2026-12-01', '2026-12-29', 'this_month'), { start: '2026-11-01', end: '2026-11-29' });
  assert.deepStrictEqual(prev('2026-03-01', '2026-03-31', 'last_month'), { start: '2026-02-01', end: '2026-02-28' });
  assert.deepStrictEqual(prev('2026-01-01', '2026-01-31', 'last_month'), { start: '2025-12-01', end: '2025-12-31' });
  assert.deepStrictEqual(prev('2026-12-28', '2026-12-29', 'this_week'), { start: '2026-12-21', end: '2026-12-22' });
  assert.deepStrictEqual(prev('2026-12-01', '2026-12-01', 'today'), { start: '2026-11-30', end: '2026-11-30' });
  assert.deepStrictEqual(prev('2026-12-10', '2026-12-24', 'custom'), { start: '2026-11-25', end: '2026-12-09' });
});

run('puts the earlier period on every row', () => {
  const empty: TrackingTables = { visitors: 0, uniqueVisits: 0, returningVisits: 0, channels: [], campaigns: [], landingPages: [], countries: [], devices: [], locales: [], sources: [] };
  const now: TrackingTables = { ...empty, visitors: 5, countries: [{ label: 'IN', visitors: 3 }, { label: 'US', visitors: 2 }], sources: [{ source: 'google', medium: 'organic', visitors: 5 }] };
  const before: TrackingTables = { ...empty, visitors: 4, countries: [{ label: 'IN', visitors: 4 }], sources: [{ source: 'google', medium: 'organic', visitors: 1 }] };
  const compared = compareTrackingTables(now, before, { start: '2026-11-01', end: '2026-11-29' });
  assert.deepStrictEqual(compared.countries.map(row => row.previous), [4, 0]);
  assert.strictEqual(compared.sources[0].previous, 1);
  assert.deepStrictEqual(compared.previous, { start: '2026-11-01', end: '2026-11-29', visitors: 4, uniqueVisits: 0, returningVisits: 0 });
});

console.log('siteTracking.test.ts ok');
