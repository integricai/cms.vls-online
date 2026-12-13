import { createHash } from 'crypto';
import { parseExperimentAssignments, type ExperimentAssignment } from '../../shared/experiments';
import type { CheckoutEnvironment, ConversionUploadStatus } from '../../shared/types';

export type { CheckoutEnvironment, ConversionUploadStatus };

const MAX_FIELD_LENGTH = 255;

const CALLING_CODES: Record<string, string> = {
  GB: '44',
  UK: '44',
  US: '1',
  CA: '1',
  AE: '971',
  PK: '92',
  IN: '91',
  SA: '966',
  QA: '974',
  KW: '965',
  BH: '973',
  OM: '968',
  EG: '20',
  NG: '234',
  KE: '254',
  ZA: '27',
  AU: '61',
  NZ: '64',
  IE: '353',
  DE: '49',
  FR: '33',
  ES: '34',
  IT: '39',
  NL: '31',
  SE: '46',
  NO: '47',
  DK: '45',
  PL: '48',
  MY: '60',
  SG: '65',
  HK: '852',
  CN: '86',
};

export type CheckoutAttribution = {
  marketingConsent?: boolean | null;
  gclid: string | null;
  gbraid: string | null;
  wbraid: string | null;
  fbclid: string | null;
  fbp: string | null;
  fbc: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  gadSource: string | null;
  gadCampaignId: string | null;
  landingPage: string | null;
  capturedAt: Date | null;
  userAgent: string | null;
  clientIp: string | null;
  environment: CheckoutEnvironment;
  experiments: ExperimentAssignment[];
};

export function parseCheckoutEnvironment(value: unknown): CheckoutEnvironment | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return normalized === 'staging' || normalized === 'production' ? normalized : null;
}

function hostnameFromUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).hostname;
  } catch {
    return null;
  }
}

function normalizedDeploymentValue(value: string | undefined): string {
  return String(value ?? '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .toLowerCase();
}

/**
 * Live Vercel deploys always charge with live Stripe.
 * SITE_ENV=staging is also set on the pre-cutover production site to hide it
 * from search engines, so that flag must not let a visitor select test mode.
 */
export function isProductionCheckoutDeployment(): boolean {
  const named = normalizedDeploymentValue(process.env.CMS_ENV ?? process.env.SITE_ENV);
  if (named === 'production') return true;
  return normalizedDeploymentValue(process.env.VERCEL_ENV) === 'production';
}

export function environmentFromHostname(hostname: string | null | undefined): CheckoutEnvironment | null {
  const host = String(hostname ?? '').split(':')[0].trim().toLowerCase();
  if (!host) return null;
  if (
    host === 'vls-online.com'
    || host === 'www.vls-online.com'
    || host === 'prod.vls-online.com'
  ) {
    return 'production';
  }
  if (
    host === 'staging.vls-online.com'
    || host === 'preview.vls-online.com'
    || host === 'localhost'
    || host === '127.0.0.1'
    || host.endsWith('.vercel.app')
  ) {
    return 'staging';
  }
  return null;
}

/**
 * A known production host always uses live Stripe.
 * A known staging host uses the Stripe sandbox only when this CMS deploy is
 * not production, or when the website proxy has authenticated the request.
 * A production deploy ignores a bare environment flag, so a direct API call
 * cannot switch a live purchase into test mode.
 */
export function resolveCheckoutEnvironment(input: {
  explicit?: unknown;
  hostname?: string | null;
  origin?: string | null;
  referer?: string | null;
  trustedStagingHost?: boolean;
}): CheckoutEnvironment {
  const hosts = [
    input.hostname,
    hostnameFromUrl(input.origin),
    hostnameFromUrl(input.referer),
  ];
  for (const host of hosts) {
    const resolved = environmentFromHostname(host);
    if (resolved === 'production') return 'production';
    if (resolved === 'staging') {
      if (!isProductionCheckoutDeployment() || input.trustedStagingHost) return 'staging';
      return 'production';
    }
  }

  if (isProductionCheckoutDeployment()) return 'production';

  const fromExplicit = parseCheckoutEnvironment(input.explicit);
  if (fromExplicit) return fromExplicit;
  return 'staging';
}

export function sanitizeAttributionField(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, MAX_FIELD_LENGTH);
  if (!trimmed || /[<>"'`]/.test(trimmed)) return null;
  return trimmed;
}

function parseCapturedAt(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function parseCheckoutAttribution(
  body: Record<string, unknown>,
  extras?: { userAgent?: string | null; clientIp?: string | null; environment?: CheckoutEnvironment | null },
): CheckoutAttribution {
  const raw = body.attribution && typeof body.attribution === 'object' && !Array.isArray(body.attribution)
    ? body.attribution as Record<string, unknown>
    : body;
  const attributionRecord = raw as Record<string, unknown>;

  return {
    gclid: sanitizeAttributionField(raw.gclid),
    marketingConsent: typeof raw.marketingConsent === 'boolean' ? raw.marketingConsent : null,
    gbraid: sanitizeAttributionField(raw.gbraid),
    wbraid: sanitizeAttributionField(raw.wbraid),
    fbclid: sanitizeAttributionField(raw.fbclid),
    fbp: sanitizeAttributionField(raw.fbp),
    fbc: sanitizeAttributionField(raw.fbc),
    utmSource: sanitizeAttributionField(raw.utmSource ?? raw.utm_source),
    utmMedium: sanitizeAttributionField(raw.utmMedium ?? raw.utm_medium),
    utmCampaign: sanitizeAttributionField(raw.utmCampaign ?? raw.utm_campaign),
    utmContent: sanitizeAttributionField(raw.utmContent ?? raw.utm_content),
    utmTerm: sanitizeAttributionField(raw.utmTerm ?? raw.utm_term),
    gadSource: sanitizeAttributionField(raw.gadSource ?? raw.gad_source),
    gadCampaignId: sanitizeAttributionField(raw.gadCampaignId ?? raw.gad_campaignid ?? raw.gad_campaign_id),
    landingPage: sanitizeAttributionField(raw.landingPage ?? raw.landing_page),
    capturedAt: parseCapturedAt(raw.capturedAt ?? raw.captured_at),
    userAgent: sanitizeAttributionField(raw.userAgent ?? raw.user_agent ?? extras?.userAgent),
    clientIp: sanitizeAttributionField(raw.clientIp ?? raw.client_ip ?? extras?.clientIp),
    environment: resolveCheckoutEnvironment({
      explicit: extras?.environment ?? body.environment ?? attributionRecord.environment,
    }),
    experiments: parseExperimentAssignments(raw.experiments),
  };
}

/** Google Ads / Data Manager: trim, lowercase, SHA-256 hex. */
export function hashEmailForAds(email: string | null | undefined): string | null {
  if (!email) return null;
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) return null;
  return createHash('sha256').update(normalized).digest('hex');
}

const GAD_SOURCE_LABELS: Record<string, string> = {
  '1': 'Search',
  '2': 'Display',
  '3': 'YouTube',
  '4': 'Discovery',
  '5': 'Shopping',
};

/** Read one Google auto-tag param from a stored path + query landing page. */
export function gadParamFromLandingPage(landingPage: string | null | undefined, name: string): string | null {
  if (!landingPage) return null;
  const queryIndex = landingPage.indexOf('?');
  if (queryIndex < 0) return null;
  const query = landingPage.slice(queryIndex + 1).split('#')[0];
  if (!query) return null;
  return sanitizeAttributionField(new URLSearchParams(query).get(name));
}

/** Observed gad_source label. Google has not published this map. */
export function googleAdsNetworkLabel(gadSource: string | null | undefined): string | null {
  const source = sanitizeAttributionField(gadSource ?? null);
  if (!source) return null;
  return GAD_SOURCE_LABELS[source] ?? `Source ${source}`;
}

export function resolveGoogleAdsNetwork(input: {
  gadSource?: string | null;
  gadCampaignId?: string | null;
  landingPage?: string | null;
  utmSource?: string | null;
}): { gadSource: string | null; gadCampaignId: string | null; adNetwork: string | null } {
  const gadSource = sanitizeAttributionField(input.gadSource)
    ?? gadParamFromLandingPage(input.landingPage, 'gad_source');
  const gadCampaignId = sanitizeAttributionField(input.gadCampaignId)
    ?? gadParamFromLandingPage(input.landingPage, 'gad_campaignid');
  let adNetwork = googleAdsNetworkLabel(gadSource);
  if (!adNetwork) {
    const utm = (input.utmSource ?? '').trim().toLowerCase();
    if (utm === 'youtube' || utm === 'yt' || utm.includes('youtube')) adNetwork = 'YouTube';
  }
  return { gadSource, gadCampaignId, adNetwork };
}

export function hasGoogleClickId(attribution: Pick<CheckoutAttribution, 'gclid' | 'gbraid' | 'wbraid'>): boolean {
  return Boolean(attribution.gclid || attribution.gbraid || attribution.wbraid);
}

/** E.164 (+447...) before hashing, as required by Google Ads. */
export function normalizePhoneE164(
  phone: string | null | undefined,
  countryCode?: string | null,
): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (!trimmed) return null;

  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  if (trimmed.startsWith('00')) {
    digits = digits.replace(/^00/, '');
  } else if (!trimmed.startsWith('+')) {
    const callingCode = countryCode ? CALLING_CODES[countryCode.toUpperCase()] : null;
    if (callingCode) {
      if (digits.startsWith('0')) digits = `${callingCode}${digits.slice(1)}`;
      else if (!digits.startsWith(callingCode)) digits = `${callingCode}${digits}`;
    }
  }

  if (digits.length < 8 || digits.length > 15) return null;
  return `+${digits}`;
}

export function hashPhoneForAds(
  phone: string | null | undefined,
  countryCode?: string | null,
): string | null {
  const e164 = normalizePhoneE164(phone, countryCode);
  if (!e164) return null;
  return createHash('sha256').update(e164).digest('hex');
}

export function resolveConversionUploadAction(input: {
  gclid: string | null;
  gbraid?: string | null;
  wbraid?: string | null;
  email: string | null;
  phone: string | null;
  countryCode?: string | null;
}): { action: 'upload'; status: 'uploaded' | 'extended_upload' } | { action: 'fail'; status: 'failed'; reason: string } {
  if (hasGoogleClickId({
    gclid: input.gclid,
    gbraid: input.gbraid ?? null,
    wbraid: input.wbraid ?? null,
  })) {
    return { action: 'upload', status: 'uploaded' };
  }

  const hasEmail = Boolean(hashEmailForAds(input.email));
  const hasPhone = Boolean(hashPhoneForAds(input.phone, input.countryCode));
  if (hasEmail || hasPhone) {
    return { action: 'upload', status: 'extended_upload' };
  }

  return {
    action: 'fail',
    status: 'failed',
    reason: 'gclid missing and no phone or email to hash',
  };
}
