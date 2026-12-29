import type { CheckoutEnvironment } from '../../shared/types';
import { sql } from '../db/client';
import { ensurePaymentPresentmentColumns, markSettlementChecked, savePaymentOrderSettlement } from '../models/paymentOrder';
import { fetchWithTimeout } from '../utils/fetchWithTimeout';
import { stripeSecretKeyForEnvironment } from './stripeCheckout';
import { isValidIsoCountryCode } from '../utils/isoCountryCodes';
import { parseStripeCountry, parseStripeSettlement, type StoredCharge } from './stripeSettlementParse';

const FEE_BATCH = 40;

interface MissingFeeRow {
  id: number;
  payment_order_id: number;
  payment_id: string | null;
  checkout_environment: string | null;
  amount: string;
  currency: string;
  presentment_amount: string | null;
  presentment_currency: string | null;
  processor_fee: string | null;
  settlement_currency: string | null;
}

function otherEnvironment(environment: CheckoutEnvironment): CheckoutEnvironment {
  return environment === 'production' ? 'staging' : 'production';
}

async function stripeGet(secretKey: string, path: string): Promise<unknown> {
  const response = await fetchWithTimeout(`https://api.stripe.com/v1${path}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${secretKey}` },
    timeoutMs: 20_000,
  });
  const body = await response.json() as { error?: { message?: string } };
  if (!response.ok) {
    const message = body.error?.message ?? `Stripe request failed (${response.status})`;
    const error = new Error(message) as Error & { missing?: boolean };
    if (response.status === 404 || /no such/i.test(message)) error.missing = true;
    throw error;
  }
  return body;
}

async function lookupOnce(
  paymentIntentId: string,
  environment: CheckoutEnvironment,
  storedCharge: StoredCharge | null,
) {
  const secretKey = stripeSecretKeyForEnvironment(environment);
  const body = await stripeGet(
    secretKey,
    `/payment_intents/${encodeURIComponent(paymentIntentId)}?expand[]=latest_charge.balance_transaction`,
  );
  return parseStripeSettlement(body, storedCharge);
}

/**
 * Stripe fees are not on the payment webhook. Read the balance transaction once
 * and store it. A live payment recorded against the test key is tried once on the other key.
 */
export async function lookupStripeSettlement(
  paymentIntentId: string,
  environment: CheckoutEnvironment,
  storedCharge: StoredCharge | null = null,
) {
  try {
    return await lookupOnce(paymentIntentId, environment, storedCharge);
  } catch (err) {
    const missing = Boolean((err as { missing?: boolean }).missing);
    if (!missing) throw err;
    return lookupOnce(paymentIntentId, otherEnvironment(environment), storedCharge);
  }
}

async function missingFeeRows(fromDate: string, toDate: string): Promise<MissingFeeRow[]> {
  await ensurePaymentPresentmentColumns();
  const rows = await sql`
    SELECT
      s.id,
      s.payment_order_id,
      po.amount,
      po.currency,
      po.presentment_amount,
      po.presentment_currency,
      po.processor_fee,
      po.settlement_currency,
      COALESCE(po.stripe_payment_intent_id, po.provider_payment_id) AS payment_id,
      po.checkout_environment
    FROM sales s
    JOIN payment_orders po ON po.id = s.payment_order_id
    WHERE (
        po.processor_fee IS NULL
        OR po.settlement_currency IS NULL
        OR (
          po.settlement_synced_at IS NULL
          AND UPPER(po.settlement_currency) <> 'USD'
          AND UPPER(po.currency) = 'USD'
          AND po.presentment_amount IS NOT NULL
          AND po.presentment_currency IS NOT NULL
        )
      )
      AND COALESCE(po.provider, 'stripe') <> 'paypal'
      AND COALESCE(po.stripe_payment_intent_id, po.provider_payment_id) IS NOT NULL
      AND (s.sold_at AT TIME ZONE 'Europe/London')::date >= CAST(${fromDate} AS date)
      AND (s.sold_at AT TIME ZONE 'Europe/London')::date <= CAST(${toDate} AS date)
    ORDER BY s.sold_at DESC, s.id DESC
    LIMIT ${FEE_BATCH}
  `;
  return rows as MissingFeeRow[];
}

export async function countMissingStripeFees(fromDate: string, toDate: string): Promise<number> {
  await ensurePaymentPresentmentColumns();
  const rows = await sql`
    SELECT COUNT(*)::int AS remaining
    FROM sales s
    JOIN payment_orders po ON po.id = s.payment_order_id
    WHERE (
        po.processor_fee IS NULL
        OR po.settlement_currency IS NULL
        OR (
          po.settlement_synced_at IS NULL
          AND UPPER(po.settlement_currency) <> 'USD'
          AND UPPER(po.currency) = 'USD'
          AND po.presentment_amount IS NOT NULL
          AND po.presentment_currency IS NOT NULL
        )
      )
      AND COALESCE(po.provider, 'stripe') <> 'paypal'
      AND COALESCE(po.stripe_payment_intent_id, po.provider_payment_id) IS NOT NULL
      AND (s.sold_at AT TIME ZONE 'Europe/London')::date >= CAST(${fromDate} AS date)
      AND (s.sold_at AT TIME ZONE 'Europe/London')::date <= CAST(${toDate} AS date)
  `;
  return Number((rows[0] as { remaining: number } | undefined)?.remaining ?? 0);
}

/** Fills up to one batch. PayPal-only sales are left blank. */
export async function syncStripeFees(fromDate: string, toDate: string): Promise<number> {
  const rows = await missingFeeRows(fromDate, toDate);
  let updated = 0;
  const queue = [...rows];
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (queue.length > 0) {
      const row = queue.shift();
      if (!row?.payment_id) continue;
      const environment: CheckoutEnvironment = row.checkout_environment === 'production' ? 'production' : 'staging';
      try {
        const lookedUp = await lookupStripeSettlement(row.payment_id, environment, {
          amount: Number(row.amount),
          currency: row.currency,
          presentmentAmount: row.presentment_amount != null ? Number(row.presentment_amount) : null,
          presentmentCurrency: row.presentment_currency,
        });
        if (!lookedUp) continue;
        const alreadyRecorded = row.processor_fee != null && row.settlement_currency != null;
        if (lookedUp.currency !== 'USD' && alreadyRecorded) {
          await markSettlementChecked(row.payment_order_id);
          updated += 1;
          continue;
        }
        await savePaymentOrderSettlement(row.payment_order_id, {
          processorFee: lookedUp.fee,
          netAmount: lookedUp.net,
          settlementCurrency: lookedUp.currency,
          paymentMethod: lookedUp.paymentMethod,
        });
        updated += 1;
      } catch (err) {
        console.error('[sales] stripe fee lookup failed', row.payment_order_id, err instanceof Error ? err.message : err);
      }
    }
  });
  await Promise.all(workers);
  return updated;
}

async function lookupStripeCountry(paymentIntentId: string, environment: CheckoutEnvironment): Promise<string | null> {
  const path = `/payment_intents/${encodeURIComponent(paymentIntentId)}?expand[]=latest_charge`;
  try {
    return parseStripeCountry(await stripeGet(stripeSecretKeyForEnvironment(environment), path));
  } catch (err) {
    if (!(err as { missing?: boolean }).missing) throw err;
    return parseStripeCountry(await stripeGet(stripeSecretKeyForEnvironment(otherEnvironment(environment)), path));
  }
}

/**
 * Book and payment-order checkouts before 13 Dec 2026 saved no country, so those sales
 * showed as "Unknown". Fill the sale's country from its Stripe payment. Returns how many changed.
 */
export async function syncStripeCountries(fromDate: string, toDate: string): Promise<number> {
  const rows = await sql`
    SELECT
      s.id,
      COALESCE(po.stripe_payment_intent_id, po.provider_payment_id) AS payment_id,
      po.checkout_environment
    FROM sales s
    JOIN payment_orders po ON po.id = s.payment_order_id
    WHERE (s.country_code IS NULL OR TRIM(s.country_code) = '')
      AND COALESCE(po.provider, 'stripe') <> 'paypal'
      AND COALESCE(po.stripe_payment_intent_id, po.provider_payment_id) IS NOT NULL
      AND (s.sold_at AT TIME ZONE 'Europe/London')::date >= CAST(${fromDate} AS date)
      AND (s.sold_at AT TIME ZONE 'Europe/London')::date <= CAST(${toDate} AS date)
    ORDER BY s.sold_at DESC, s.id DESC
    LIMIT ${FEE_BATCH}
  ` as Array<{ id: number; payment_id: string; checkout_environment: string | null }>;
  let updated = 0;
  const queue = [...rows];
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (queue.length > 0) {
      const row = queue.shift();
      if (!row) continue;
      const environment: CheckoutEnvironment = row.checkout_environment === 'production' ? 'production' : 'staging';
      try {
        const country = await lookupStripeCountry(row.payment_id, environment);
        if (!country || !isValidIsoCountryCode(country)) continue;
        await sql`
          UPDATE sales SET country_code = ${country}
          WHERE id = ${row.id} AND (country_code IS NULL OR TRIM(country_code) = '')
        `;
        updated += 1;
      } catch (err) {
        console.error('[sales] stripe country lookup failed', row.id, err instanceof Error ? err.message : err);
      }
    }
  });
  await Promise.all(workers);
  return updated;
}
