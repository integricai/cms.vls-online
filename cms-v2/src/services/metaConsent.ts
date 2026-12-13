import { isValidIsoCountryCode, normalizeCountryCode } from '../utils/isoCountryCodes';

// Keep aligned with vls-web/lib/google-tags.ts: this is the site's policy, not a legal determination.
export const META_CONSENT_REQUIRED_REGIONS: readonly string[] = ['GB'];

export type PaymentMarketingContext = { marketingConsent?: boolean | null; countryCode?: string | null };

export function paymentMarketingContext(previous: PaymentMarketingContext, incoming: PaymentMarketingContext = {}): PaymentMarketingContext {
  return {
    marketingConsent: incoming.marketingConsent ?? previous.marketingConsent ?? null,
    countryCode: incoming.countryCode ?? previous.countryCode ?? null,
  };
}

export function metaMarketingAllowed(input: { marketingConsent?: boolean | null; countryCode?: string | null }): boolean {
  if (typeof input.marketingConsent === 'boolean') return input.marketingConsent;
  const country = normalizeCountryCode(input.countryCode);
  return country !== null && isValidIsoCountryCode(country) && !META_CONSENT_REQUIRED_REGIONS.includes(country);
}
