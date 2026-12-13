import { randomUUID } from 'crypto';
import { sql } from '../db/client';
import { recordPaymentOrderExperiments } from './experiment';
import type { CheckoutAttribution, CheckoutEnvironment, ConversionUploadStatus } from '../services/attribution';
import { parsePaymentProviderId, type PaymentProviderId } from '../services/payments/types';
import { classifyPaidAmount } from '../services/stripeCheckout';
import { sessionUnenrollDelayMs } from '../../shared/sessionAccess';
import type { PaymentMarketingContext } from '../services/metaConsent';

export type PaymentOrderStatus = 'Pending' | 'Paid' | 'Failed' | 'Cancelled' | 'Refunded';

export interface PaymentOrder {
  marketingConsent?: boolean | null;
  id: number;
  paymentOptionId: number | null;
  courseId: number | null;
  coursePriceId: number | null;
  customerId: number | null;
  zenlerCourseId: string;
  accessZenlerCourseIds: string[];
  /** Upsell courses ticked on checkout C. Enrolled with the course that was purchased. */
  upsellZenlerCourseIds?: string[];
  /** Books ticked on checkout C, bought with the course. */
  bookIds?: number[];
  /** Price picked for each combo paper, by Zenler course id. Empty for older orders and single courses. */
  comboPaperPriceIds?: Record<string, number>;
  /** Site page the checkout started from, e.g. /courses/acca-courses-combo-pack. */
  checkoutPagePath?: string | null;
  courseTitle: string;
  /** interactive_workbook when the buyer purchased a workbook, not the notes course behind it. */
  productKind?: string | null;
  productPath?: string | null;
  optionType: string | null;
  studentName: string | null;
  studentEmail: string | null;
  studentPhone: string | null;
  countryCode: string | null;
  amount: number;
  currency: string;
  /** Local price the student saw. Null when they paid the dollar price. */
  presentmentAmount: number | null;
  presentmentCurrency: string | null;
  durationDays: number | null;
  /** Exam sitting. Null for a fixed-length plan. */
  sessionMonth: number | null;
  sessionYear: number | null;
  discountPercent: number | null;
  status: PaymentOrderStatus;
  provider: PaymentProviderId;
  providerCheckoutId: string | null;
  providerPaymentId: string | null;
  providerRefundId: string | null;
  providerCustomerEmail: string | null;
  stripeCheckoutSessionId: string | null;
  stripePaymentIntentId: string | null;
  stripeRefundId: string | null;
  stripeCustomerEmail: string | null;
  zenlerUserId: string | null;
  zenlerEnrollmentStatus: string | null;
  zenlerUserCreated: boolean;
  confirmationEmailSentAt: Date | null;
  adminEmailSentAt: Date | null;
  createdAt: Date;
  paidAt: Date | null;
  refundedAt: Date | null;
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
  checkoutEnvironment: CheckoutEnvironment;
  attrUserAgent: string | null;
  attrClientIp: string | null;
  attrCapturedAt: Date | null;
  conversionUploadStatus: ConversionUploadStatus;
  conversionUploadedAt: Date | null;
  conversionUploadError: string | null;
  conversionUploadRequestId: string | null;
}

interface DbRow {
  marketing_consent?: boolean | null;
  id: number;
  payment_option_id: number | null;
  course_id: number | null;
  course_price_id: number | null;
  customer_id: number | null;
  zenler_course_id: string;
  access_zenler_course_ids: string[] | null;
  upsell_zenler_course_ids?: string[] | null;
  book_ids?: number[] | null;
  combo_paper_price_ids?: unknown;
  checkout_page_path?: string | null;
  course_title: string;
  product_kind?: string | null;
  product_path?: string | null;
  option_type: string | null;
  student_name: string | null;
  student_email: string | null;
  student_phone: string | null;
  country_code: string | null;
  customer_phone: string | null;
  amount: string;
  currency: string;
  presentment_amount?: string | null;
  presentment_currency?: string | null;
  duration_days: number | null;
  session_month?: number | null;
  session_year?: number | null;
  discount_percent: string | null;
  status: PaymentOrderStatus;
  provider?: string | null;
  provider_checkout_id?: string | null;
  provider_payment_id?: string | null;
  provider_refund_id?: string | null;
  provider_customer_email?: string | null;
  stripe_checkout_session_id: string | null;
  stripe_payment_intent_id: string | null;
  stripe_refund_id: string | null;
  stripe_customer_email: string | null;
  zenler_user_id: string | null;
  zenler_enrollment_status: string | null;
  zenler_user_created: boolean;
  confirmation_email_sent_at: Date | null;
  admin_email_sent_at: Date | null;
  created_at: Date;
  paid_at: Date | null;
  refunded_at: Date | null;
  gclid: string | null;
  gbraid: string | null;
  wbraid: string | null;
  fbclid: string | null;
  fbp: string | null;
  fbc: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  gad_source: string | null;
  gad_campaign_id: string | null;
  landing_page: string | null;
  checkout_environment: CheckoutEnvironment | null;
  attr_user_agent: string | null;
  attr_client_ip: string | null;
  attr_captured_at: Date | null;
  conversion_upload_status: ConversionUploadStatus | null;
  conversion_uploaded_at: Date | null;
  conversion_upload_error: string | null;
  conversion_upload_request_id: string | null;
  customer_country_code?: string | null;
}

function rowToOrder(row: DbRow): PaymentOrder {
  return {
    id: row.id,
    paymentOptionId: row.payment_option_id,
    courseId: row.course_id ?? null,
    coursePriceId: row.course_price_id ?? null,
    customerId: row.customer_id ?? null,
    zenlerCourseId: row.zenler_course_id,
    accessZenlerCourseIds: row.access_zenler_course_ids ?? [],
    upsellZenlerCourseIds: row.upsell_zenler_course_ids ?? [],
    bookIds: bookIdList(row.book_ids),
    comboPaperPriceIds: comboPaperPriceIdMap(row.combo_paper_price_ids),
    checkoutPagePath: row.checkout_page_path ?? null,
    courseTitle: row.course_title,
    productKind: row.product_kind ?? null,
    productPath: row.product_path ?? null,
    optionType: row.option_type,
    studentName: row.student_name,
    studentEmail: row.student_email,
    studentPhone: row.student_phone ?? row.customer_phone ?? null,
    countryCode: row.country_code ?? null,
    amount: Number(row.amount),
    currency: row.currency,
    presentmentAmount: row.presentment_amount != null ? Number(row.presentment_amount) : null,
    presentmentCurrency: row.presentment_currency ?? null,
    durationDays: row.duration_days ?? null,
    sessionMonth: row.session_month ?? null,
    sessionYear: row.session_year ?? null,
    discountPercent: row.discount_percent != null ? Number(row.discount_percent) : null,
    status: row.status,
    provider: parsePaymentProviderId(row.provider),
    providerCheckoutId: row.provider_checkout_id ?? row.stripe_checkout_session_id ?? null,
    providerPaymentId: row.provider_payment_id ?? row.stripe_payment_intent_id ?? null,
    providerRefundId: row.provider_refund_id ?? row.stripe_refund_id ?? null,
    providerCustomerEmail: row.provider_customer_email ?? row.stripe_customer_email ?? null,
    stripeCheckoutSessionId: row.stripe_checkout_session_id,
    stripePaymentIntentId: row.stripe_payment_intent_id,
    stripeRefundId: row.stripe_refund_id ?? null,
    stripeCustomerEmail: row.stripe_customer_email,
    zenlerUserId: row.zenler_user_id ?? null,
    zenlerEnrollmentStatus: row.zenler_enrollment_status ?? null,
    zenlerUserCreated: row.zenler_user_created ?? false,
    confirmationEmailSentAt: row.confirmation_email_sent_at,
    adminEmailSentAt: row.admin_email_sent_at,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    refundedAt: row.refunded_at ?? null,
    gclid: row.gclid ?? null,
    gbraid: row.gbraid ?? null,
    wbraid: row.wbraid ?? null,
    fbclid: row.fbclid ?? null,
    marketingConsent: row.marketing_consent ?? null,
    fbp: row.fbp ?? null,
    fbc: row.fbc ?? null,
    utmSource: row.utm_source ?? null,
    utmMedium: row.utm_medium ?? null,
    utmCampaign: row.utm_campaign ?? null,
    utmContent: row.utm_content ?? null,
    utmTerm: row.utm_term ?? null,
    gadSource: row.gad_source ?? null,
    gadCampaignId: row.gad_campaign_id ?? null,
    landingPage: row.landing_page ?? null,
    checkoutEnvironment: row.checkout_environment === 'production' ? 'production' : 'staging',
    attrUserAgent: row.attr_user_agent ?? null,
    attrClientIp: row.attr_client_ip ?? null,
    attrCapturedAt: row.attr_captured_at ?? null,
    conversionUploadStatus: row.conversion_upload_status ?? 'pending_upload',
    conversionUploadedAt: row.conversion_uploaded_at ?? null,
    conversionUploadError: row.conversion_upload_error ?? null,
    conversionUploadRequestId: row.conversion_upload_request_id ?? null,
  };
}

export async function createPaymentOrder(data: {
  marketingConsent?: boolean | null;
  paymentOptionId?: number | null;
  courseId?: number | null;
  coursePriceId?: number | null;
  customerId?: number | null;
  zenlerCourseId: string;
  accessZenlerCourseIds?: string[] | null;
  courseTitle: string;
  productKind?: string | null;
  productPath?: string | null;
  optionType: string | null;
  studentName: string | null;
  studentEmail: string | null;
  studentPhone?: string | null;
  countryCode?: string | null;
  amount: number;
  currency: string;
  durationDays?: number | null;
  sessionMonth?: number | null;
  sessionYear?: number | null;
  discountPercent?: number | null;
  attribution?: CheckoutAttribution | null;
  environment?: CheckoutEnvironment | null;
  provider?: PaymentProviderId | null;
}): Promise<PaymentOrder> {
  await ensurePaymentOrderWorkbookProduct();
  const attr = data.attribution;
  const environment = data.environment
    ?? attr?.environment
    ?? 'staging';
  const provider = parsePaymentProviderId(data.provider);
  const rows = await sql`
    INSERT INTO payment_orders
      (payment_option_id, course_id, course_price_id, customer_id, zenler_course_id, access_zenler_course_ids, course_title,
       product_kind, product_path,
       option_type, student_name, student_email, student_phone, country_code, amount, currency, duration_days,
       session_month, session_year, discount_percent,
       provider,
       gclid, gbraid, wbraid, fbclid, fbp, fbc,
       utm_source, utm_medium, utm_campaign, utm_content, utm_term,
       gad_source, gad_campaign_id,
       landing_page, checkout_environment, attr_user_agent, attr_client_ip, attr_captured_at, marketing_consent)
    VALUES
      (${data.paymentOptionId ?? null}, ${data.courseId ?? null}, ${data.coursePriceId ?? null},
       ${data.customerId ?? null}, ${data.zenlerCourseId}, ${data.accessZenlerCourseIds ?? null}, ${data.courseTitle},
       ${data.productKind ?? null}, ${data.productPath ?? null}, ${data.optionType},
       ${data.studentName}, ${data.studentEmail}, ${data.studentPhone ?? null}, ${data.countryCode ?? null},
       ${data.amount}, ${data.currency}, ${data.durationDays ?? null},
       ${data.sessionMonth ?? null}, ${data.sessionYear ?? null}, ${data.discountPercent ?? null},
       ${provider},
       ${attr?.gclid ?? null}, ${attr?.gbraid ?? null}, ${attr?.wbraid ?? null},
       ${attr?.fbclid ?? null}, ${attr?.fbp ?? null}, ${attr?.fbc ?? null},
       ${attr?.utmSource ?? null}, ${attr?.utmMedium ?? null}, ${attr?.utmCampaign ?? null},
       ${attr?.utmContent ?? null}, ${attr?.utmTerm ?? null},
       ${attr?.gadSource ?? null}, ${attr?.gadCampaignId ?? null},
       ${attr?.landingPage ?? null}, ${environment}, ${attr?.userAgent ?? null}, ${attr?.clientIp ?? null},
       ${attr?.capturedAt ?? null}, ${data.marketingConsent ?? attr?.marketingConsent ?? null})
    RETURNING *
  `;
  const order = rowToOrder(rows[0] as DbRow);
  if (attr?.experiments?.length) {
    await recordPaymentOrderExperiments(order.id, attr.experiments);
  }
  return order;
}

/** Keeps only numeric Zenler ids mapped to positive price ids. */
export function comboPaperPriceIdMap(value: unknown): Record<string, number> {
  let raw = value;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const map: Record<string, number> = {};
  for (const [key, priceId] of Object.entries(raw as Record<string, unknown>)) {
    const zenlerCourseId = key.trim();
    const id = Number(priceId);
    if (/^\d+$/.test(zenlerCourseId) && Number.isInteger(id) && id > 0) map[zenlerCourseId] = id;
  }
  return map;
}

/** Where the checkout started and which price each combo paper was sold on. */
export async function savePaymentOrderCheckoutSource(orderId: number, data: {
  checkoutPagePath: string | null;
  comboPaperPriceIds: Record<string, number> | null;
}): Promise<void> {
  const path = data.checkoutPagePath?.trim() || null;
  const prices = comboPaperPriceIdMap(data.comboPaperPriceIds);
  const pricesJson = Object.keys(prices).length ? JSON.stringify(prices) : null;
  if (!path && !pricesJson) return;
  await sql`
    UPDATE payment_orders
    SET checkout_page_path = ${path},
        combo_paper_price_ids = ${pricesJson}::jsonb
    WHERE id = ${orderId}
  `;
}

/** Courses ticked on checkout C. Fulfilment enrols these with the purchased course. */
export async function savePaymentOrderUpsells(orderId: number, zenlerCourseIds: string[]): Promise<void> {
  const ids = Array.from(new Set(zenlerCourseIds.map((id) => id.trim()).filter((id) => /^\d+$/.test(id))));
  if (!ids.length) return;
  await sql`
    UPDATE payment_orders
    SET upsell_zenler_course_ids = ${ids}
    WHERE id = ${orderId}
  `;
}

function bookIdList(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map(Number).filter((id) => Number.isInteger(id) && id > 0);
}

let paymentOrderWorkbookReady: Promise<void> | null = null;

/** Columns that keep a workbook purchase distinct from the notes course it enrols. */
export function ensurePaymentOrderWorkbookProduct(): Promise<void> {
  paymentOrderWorkbookReady ??= (async () => {
    try {
      await sql`ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS product_kind TEXT`;
      await sql`ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS product_path TEXT`;
    } catch (err) {
      paymentOrderWorkbookReady = null;
      throw err;
    }
  })();
  return paymentOrderWorkbookReady;
}

let paymentOrderBookIdsReady: Promise<void> | null = null;

/** Adds the checkout C book list so a sale can show that a book was bought with the course. */
export function ensurePaymentOrderBookIds(): Promise<void> {
  paymentOrderBookIdsReady ??= (async () => {
    try {
      await sql`ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS book_ids INTEGER[]`;
    } catch (err) {
      paymentOrderBookIdsReady = null;
      throw err;
    }
  })();
  return paymentOrderBookIdsReady;
}

/** Books ticked on checkout C. The sales list reads this with the purchased course. */
export async function savePaymentOrderBooks(orderId: number, bookIds: number[]): Promise<void> {
  const ids = bookIdList(bookIds);
  if (!ids.length) return;
  await ensurePaymentOrderBookIds();
  await sql`
    UPDATE payment_orders
    SET book_ids = ${ids}::int[]
    WHERE id = ${orderId}
  `;
}

export type PaymentCheckoutLine = {
  kind: 'course' | 'book' | 'upsell';
  name: string;
  amount: number;
};

let paymentOrderCheckoutLinesReady: Promise<void> | null = null;

/** Adds the course and add-on prices so the sales list can split the amount paid. */
export function ensurePaymentOrderCheckoutLines(): Promise<void> {
  paymentOrderCheckoutLinesReady ??= (async () => {
    try {
      await sql`ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS checkout_lines JSONB`;
    } catch (err) {
      paymentOrderCheckoutLinesReady = null;
      throw err;
    }
  })();
  return paymentOrderCheckoutLinesReady;
}

/** Course price and add-on prices charged together. Saved only when the payment has an extra. */
export async function savePaymentOrderCheckoutLines(orderId: number, lines: PaymentCheckoutLine[]): Promise<void> {
  const clean = lines.flatMap((line) => {
    const name = line.name.trim();
    const amount = Math.round(line.amount * 100) / 100;
    if (!name || !Number.isFinite(amount)) return [];
    if (line.kind !== 'course' && line.kind !== 'book' && line.kind !== 'upsell') return [];
    return [{ kind: line.kind, name, amount }];
  });
  if (!clean.some(line => line.kind !== 'course')) return;
  await ensurePaymentOrderCheckoutLines();
  await sql`
    UPDATE payment_orders
    SET checkout_lines = ${JSON.stringify(clean)}::jsonb
    WHERE id = ${orderId}
  `;
}

export async function attachCheckoutSession(
  orderId: number,
  data: { provider: PaymentProviderId; checkoutId: string },
): Promise<void> {
  const stripeSessionId = data.provider === 'stripe' ? data.checkoutId : null;
  await sql`
    UPDATE payment_orders
    SET provider = ${data.provider},
        provider_checkout_id = ${data.checkoutId},
        stripe_checkout_session_id = COALESCE(${stripeSessionId}, stripe_checkout_session_id)
    WHERE id = ${orderId}
  `;
}

export async function attachStripeCheckoutSession(orderId: number, sessionId: string): Promise<void> {
  await attachCheckoutSession(orderId, { provider: 'stripe', checkoutId: sessionId });
}

export async function attachCustomerToPaymentOrder(
  orderId: number,
  customerId: number,
  studentEmail?: string | null,
): Promise<PaymentOrder> {
  const rows = await sql`
    UPDATE payment_orders
    SET customer_id = ${customerId},
        student_email = COALESCE(student_email, ${studentEmail ?? null}),
        stripe_customer_email = COALESCE(stripe_customer_email, ${studentEmail ?? null}),
        provider_customer_email = COALESCE(provider_customer_email, ${studentEmail ?? null})
    WHERE id = ${orderId}
    RETURNING *
  `;
  if (!rows[0]) throw new Error('Payment order not found');
  return rowToOrder(rows[0] as DbRow);
}

/** Keep a checkout name when the order was created before the buyer typed one. */
export async function rememberPaymentOrderStudentName(
  orderId: number,
  studentName: string,
): Promise<PaymentOrder> {
  const name = studentName.trim();
  const current = await getPaymentOrder(orderId);
  if (!current) throw new Error('Payment order not found');
  if (!name || current.studentName?.trim()) return current;

  const rows = await sql`
    UPDATE payment_orders
    SET student_name = ${name}
    WHERE id = ${orderId}
      AND (student_name IS NULL OR btrim(student_name) = '')
    RETURNING *
  `;
  return rows[0] ? rowToOrder(rows[0] as DbRow) : current;
}

export async function getPaymentOrder(id: number): Promise<PaymentOrder | null> {
  const rows = await sql`SELECT * FROM payment_orders WHERE id = ${id}`;
  return rows[0] ? rowToOrder(rows[0] as DbRow) : null;
}

/** A link reopened by the buyer may supply a new choice; missing values preserve prior context. */
export async function rememberPaymentMarketingContext(id: number, context: PaymentMarketingContext): Promise<void> {
  await sql`
    UPDATE payment_orders
    SET marketing_consent = COALESCE(${context.marketingConsent ?? null}::boolean, marketing_consent),
        country_code = COALESCE(${context.countryCode ?? null}::text, country_code)
    WHERE id = ${id} AND status = 'Pending'
  `;
}

export async function getPaymentOrderByCheckoutId(
  checkoutId: string,
  provider?: PaymentProviderId | null,
): Promise<PaymentOrder | null> {
  const rows = provider
    ? await sql`
        SELECT * FROM payment_orders
        WHERE (provider_checkout_id = ${checkoutId} OR stripe_checkout_session_id = ${checkoutId})
          AND provider = ${provider}
        ORDER BY id DESC
        LIMIT 1
      `
    : await sql`
        SELECT * FROM payment_orders
        WHERE provider_checkout_id = ${checkoutId}
           OR stripe_checkout_session_id = ${checkoutId}
        ORDER BY id DESC
        LIMIT 1
      `;
  return rows[0] ? rowToOrder(rows[0] as DbRow) : null;
}

export async function getPaymentOrderByCheckoutSession(sessionId: string): Promise<PaymentOrder | null> {
  return getPaymentOrderByCheckoutId(sessionId);
}

export async function getPaymentOrderByPaymentId(
  paymentId: string,
  provider?: PaymentProviderId | null,
): Promise<PaymentOrder | null> {
  const rows = provider
    ? await sql`
        SELECT * FROM payment_orders
        WHERE (provider_payment_id = ${paymentId} OR stripe_payment_intent_id = ${paymentId})
          AND provider = ${provider}
        ORDER BY id DESC
        LIMIT 1
      `
    : await sql`
        SELECT * FROM payment_orders
        WHERE provider_payment_id = ${paymentId}
           OR stripe_payment_intent_id = ${paymentId}
        ORDER BY id DESC
        LIMIT 1
      `;
  return rows[0] ? rowToOrder(rows[0] as DbRow) : null;
}

export async function getPaymentOrderByPaymentIntent(paymentIntentId: string): Promise<PaymentOrder | null> {
  return getPaymentOrderByPaymentId(paymentIntentId, 'stripe');
}

export async function markPaymentOrderPaid(data: {
  orderId: number;
  provider?: PaymentProviderId | null;
  checkoutId?: string | null;
  paymentId?: string | null;
  customerEmail?: string | null;
  amountMinor?: number | null;
  currency?: string | null;
  stripeCheckoutSessionId?: string | null;
  stripePaymentIntentId?: string | null;
  stripeCustomerEmail?: string | null;
  amountTotal?: number | null;
}): Promise<{ order: PaymentOrder; wasAlreadyPaid: boolean }> {
  const existing = await getPaymentOrder(data.orderId);
  if (!existing) throw new Error('Payment order not found');
  if (existing.status === 'Paid' || existing.status === 'Refunded') {
    return { order: existing, wasAlreadyPaid: true };
  }

  const provider = parsePaymentProviderId(data.provider ?? existing.provider);
  const checkoutId = data.checkoutId ?? data.stripeCheckoutSessionId ?? existing.providerCheckoutId;
  const paymentId = data.paymentId ?? data.stripePaymentIntentId ?? existing.providerPaymentId;
  const customerEmail = data.customerEmail ?? data.stripeCustomerEmail ?? existing.providerCustomerEmail;
  const amountMinor = data.amountMinor ?? data.amountTotal ?? null;
  let amount = amountMinor != null ? amountMinor / 100 : existing.amount;
  let currency = data.currency?.toUpperCase() ?? existing.currency;
  const stripeCheckoutId = provider === 'stripe' ? checkoutId : existing.stripeCheckoutSessionId;
  const stripePaymentId = provider === 'stripe' ? paymentId : existing.stripePaymentIntentId;
  const stripeCustomerEmail = provider === 'stripe' ? customerEmail : existing.stripeCustomerEmail;

  let paidDecision: 'order' | 'presentment' | 'mismatch' | 'unchecked' = 'unchecked';
  if (amountMinor != null) {
    paidDecision = classifyPaidAmount({
      orderAmount: existing.amount,
      orderCurrency: existing.currency,
      presentmentAmount: existing.presentmentAmount,
      presentmentCurrency: existing.presentmentCurrency,
      paidAmountMinor: amountMinor,
      paidCurrency: (data.currency ?? existing.currency).toUpperCase(),
    });
    if (paidDecision === 'mismatch') {
      throw new Error(
        `Payment amount mismatch: expected ${existing.currency} ${existing.amount}, got ${data.currency ?? existing.currency} ${amountMinor}`,
      );
    }
    if (paidDecision === 'presentment') {
      amount = existing.amount;
      currency = existing.currency;
    }
  } else if (data.currency && data.currency.toUpperCase() !== existing.currency.toUpperCase()) {
    throw new Error(
      `Payment currency mismatch: expected ${existing.currency}, got ${data.currency}`,
    );
  }

  // Claim Pending → Paid in one statement. A concurrent webhook and /status
  // both see Pending on the read above; only the update that matches wins.
  const rows = await sql`
    WITH paid AS (
    UPDATE payment_orders
    SET status = 'Paid',
        provider = ${provider},
        provider_checkout_id = ${checkoutId},
        provider_payment_id = ${paymentId},
        provider_customer_email = ${customerEmail},
        stripe_checkout_session_id = ${stripeCheckoutId},
        stripe_payment_intent_id = ${stripePaymentId},
        stripe_customer_email = ${stripeCustomerEmail},
        amount = ${amount},
        currency = ${currency},
        paid_at = COALESCE(paid_at, NOW())
    WHERE id = ${data.orderId}
      AND status = 'Pending'
    RETURNING *
    ), queued AS (
      INSERT INTO meta_purchase_deliveries (order_id, event_id, event_time, status, last_error)
      SELECT id, 'po-' || id, paid_at,
        CASE WHEN marketing_consent IS FALSE THEN 'skipped' ELSE 'pending' END,
        CASE WHEN marketing_consent IS FALSE THEN 'Marketing consent rejected' ELSE NULL END
      FROM paid
      WHERE checkout_environment = 'production' AND amount > 0
      ON CONFLICT (order_id) DO NOTHING
    ) SELECT * FROM paid
  `;
  const paid = rows[0] as DbRow | undefined;
  if (!paid) {
    const current = await getPaymentOrder(data.orderId);
    if (!current) throw new Error('Payment order not found');
    if (current.status === 'Paid' || current.status === 'Refunded') {
      return { order: current, wasAlreadyPaid: true };
    }
    throw new Error(`Cannot mark payment order paid in status ${current.status}`);
  }
  return { order: rowToOrder(paid), wasAlreadyPaid: false };
}

/** Stop retrying an unenroll after this many Zenler failures. */
export const SESSION_UNENROLL_ATTEMPT_LIMIT = 8;

/** Paid session enrolments whose 15th has ended and who are still in Zenler. Fresh expiries go first. */
export async function listSessionOrdersDueForExpiry(
  limit = 10,
  includeBackfill = false,
): Promise<PaymentOrder[]> {
  const rows = await sql`
    SELECT po.*
    FROM payment_orders po
    JOIN sales s ON s.payment_order_id = po.id
    WHERE po.status = 'Paid'
      AND s.session_month BETWEEN 1 AND 12
      AND s.session_year BETWEEN 2000 AND 2100
      AND s.expiry_date <= NOW()
      AND (
        COALESCE(s.session_from_checkout, false) = true
        OR ${includeBackfill} = true
      )
      AND COALESCE(po.session_unenroll_attempts, 0) < ${SESSION_UNENROLL_ATTEMPT_LIMIT}
      AND (
        po.zenler_enrollment_status ILIKE 'enrolled%'
        OR (
          po.zenler_enrollment_status = 'unenroll_failed'
          AND (po.session_unenroll_after IS NULL OR po.session_unenroll_after <= NOW())
        )
        OR (
          po.zenler_enrollment_status = 'expire_deferred'
          AND (po.session_access_hold_until IS NULL OR po.session_access_hold_until <= NOW())
        )
      )
    ORDER BY
      CASE
        WHEN po.zenler_enrollment_status ILIKE 'enrolled%' THEN 0
        WHEN po.zenler_enrollment_status = 'expire_deferred' THEN 1
        ELSE 2
      END,
      s.expiry_date ASC
    LIMIT ${limit}
  `;
  return (rows as DbRow[]).map(rowToOrder);
}

/** Hold date for an order with no end date. Removal waits until then, so in practice never. */
const UNLIMITED_ACCESS_UNTIL = '9999-12-31T23:59:59Z';

/**
 * Latest time another paid order still covers each Zenler course.
 * One course can be on several orders; access lasts until the latest of those.
 * A course sale with no expiry, or a paid order with no sale and no length, has no end date.
 */
export async function latestCoveringAccessByCourse(input: {
  orderId: number;
  customerId: number | null;
  email: string | null;
  zenlerCourseIds: string[];
}): Promise<Map<string, Date>> {
  const email = input.email?.trim().toLowerCase() || null;
  const courseIds = input.zenlerCourseIds.map(id => id.trim()).filter(id => id.length > 0);
  if ((!email && input.customerId == null) || courseIds.length === 0) return new Map();
  const rows = await sql`
    SELECT matched.course_id, MAX(covered.covered_until) AS covered_until
    FROM payment_orders po
    JOIN LATERAL (
      SELECT CASE
        WHEN EXISTS (
          SELECT 1
          FROM sales s
          WHERE s.payment_order_id = po.id
            AND s.course_id IS NOT NULL
            AND s.expiry_date IS NULL
        ) THEN ${UNLIMITED_ACCESS_UNTIL}::timestamptz
        WHEN NOT EXISTS (SELECT 1 FROM sales s WHERE s.payment_order_id = po.id)
          AND po.paid_at IS NOT NULL
          AND po.duration_days IS NULL
        THEN ${UNLIMITED_ACCESS_UNTIL}::timestamptz
        ELSE COALESCE(
          (
            SELECT MAX(s.expiry_date)
            FROM sales s
            WHERE s.payment_order_id = po.id
              AND s.expiry_date > NOW()
          ),
          CASE
            WHEN NOT EXISTS (SELECT 1 FROM sales s WHERE s.payment_order_id = po.id)
              AND po.paid_at IS NOT NULL
              AND po.duration_days IS NOT NULL
              AND po.paid_at + (po.duration_days * INTERVAL '1 day') > NOW()
            THEN po.paid_at + (po.duration_days * INTERVAL '1 day')
            ELSE NULL
          END
        )
      END AS covered_until
    ) covered ON covered.covered_until IS NOT NULL
    JOIN LATERAL (
      SELECT course_id
      FROM (
        SELECT po.zenler_course_id AS course_id
        UNION ALL
        SELECT unnest(COALESCE(po.access_zenler_course_ids, ARRAY[]::text[]))
      ) ids
      WHERE course_id = ANY(${courseIds}::text[])
    ) matched ON true
    WHERE po.id <> ${input.orderId}
      AND po.status = 'Paid'
      AND (
        (${input.customerId}::int IS NOT NULL AND po.customer_id = ${input.customerId})
        OR (${email}::text IS NOT NULL AND LOWER(po.student_email) = ${email})
        OR (${email}::text IS NOT NULL AND LOWER(po.stripe_customer_email) = ${email})
      )
    GROUP BY matched.course_id
  `;
  const covered = new Map<string, Date>();
  for (const row of rows as Array<{ course_id?: string | null; covered_until?: Date | string | null }>) {
    if (!row.course_id || !row.covered_until) continue;
    const date = row.covered_until instanceof Date ? row.covered_until : new Date(row.covered_until);
    if (!Number.isNaN(date.getTime())) covered.set(String(row.course_id), date);
  }
  return covered;
}

/** Count a Zenler unenroll failure. A database error must not call this. */
export async function recordSessionUnenrollFailure(
  orderId: number,
  zenlerUserId: string | null,
): Promise<'unenroll_failed' | 'unenroll_gave_up'> {
  const current = await sql`
    SELECT session_unenroll_attempts
    FROM payment_orders
    WHERE id = ${orderId}
    LIMIT 1
  `;
  const attempt = Number((current[0] as { session_unenroll_attempts?: number } | undefined)?.session_unenroll_attempts ?? 0) + 1;
  const gaveUp = attempt >= SESSION_UNENROLL_ATTEMPT_LIMIT;
  const status = gaveUp ? 'unenroll_gave_up' : 'unenroll_failed';
  const retryAt = gaveUp ? null : new Date(Date.now() + sessionUnenrollDelayMs(attempt));
  const rows = await sql`
    UPDATE payment_orders
    SET session_unenroll_attempts = ${attempt},
        zenler_user_id = ${zenlerUserId},
        zenler_enrollment_status = ${status},
        session_unenroll_after = ${retryAt}
    WHERE id = ${orderId}
      AND session_unenroll_attempts = ${attempt - 1}
    RETURNING zenler_enrollment_status
  `;
  const saved = String((rows[0] as { zenler_enrollment_status?: string } | undefined)?.zenler_enrollment_status ?? '');
  return saved === 'unenroll_gave_up' ? 'unenroll_gave_up' : 'unenroll_failed';
}

/** Leave access in place until the other order's cover ends, then try again. */
export async function deferSessionAccessRemoval(
  orderId: number,
  zenlerUserId: string | null,
  holdUntil: Date,
): Promise<void> {
  await sql`
    UPDATE payment_orders
    SET zenler_user_id = ${zenlerUserId},
        zenler_enrollment_status = 'expire_deferred',
        session_access_hold_until = ${holdUntil}
    WHERE id = ${orderId}
  `;
}

let presentmentColumnsReady: Promise<void> | null = null;

/** Adds the local-price columns if this process has not added them yet. */
export function ensurePaymentPresentmentColumns(): Promise<void> {
  presentmentColumnsReady ??= (async () => {
    await sql`ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS presentment_amount NUMERIC(10, 2)`;
    await sql`ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS presentment_currency TEXT`;
    await sql`ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS settlement_currency TEXT`;
    await sql`ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS settlement_synced_at TIMESTAMPTZ`;
  })();
  return presentmentColumnsReady;
}

/** Local amount offered on the Stripe page, stored before the student pays. */
export async function saveOfferedPresentment(
  orderId: number,
  amount: number,
  currency: string,
): Promise<void> {
  await ensurePaymentPresentmentColumns();
  await sql`
    UPDATE payment_orders
    SET presentment_amount = ${amount},
        presentment_currency = ${currency.toUpperCase()}
    WHERE id = ${orderId}
      AND status = 'Pending'
  `;
}

/** The local price the student saw. The dollar amount on the order is left as Stripe charged it. */
export async function rememberPresentedCharge(
  orderId: number,
  amount: number,
  currency: string,
): Promise<PaymentOrder> {
  await ensurePaymentPresentmentColumns();
  const rows = await sql`
    UPDATE payment_orders
    SET presentment_amount = ${amount},
        presentment_currency = ${currency.toUpperCase()}
    WHERE id = ${orderId}
      AND status = 'Paid'
    RETURNING *
  `;
  const updated = rows[0] as DbRow | undefined;
  if (updated) return rowToOrder(updated);
  const current = await getPaymentOrder(orderId);
  if (!current) throw new Error('Payment order not found');
  return current;
}

/** Pending → Failed or Cancelled. Paid and refunded orders are left unchanged. */
export async function closePendingPaymentOrder(data: {
  orderId: number;
  status: 'Failed' | 'Cancelled';
  /** Email typed on the payment page; kept so the abandoned checkout can be followed up. */
  customerEmail?: string | null;
}): Promise<PaymentOrder> {
  const customerEmail = data.customerEmail ?? null;
  const rows = await sql`
    UPDATE payment_orders
    SET status = ${data.status},
        provider_customer_email = COALESCE(provider_customer_email, ${customerEmail}),
        stripe_customer_email = CASE
          WHEN COALESCE(provider, 'stripe') = 'stripe'
            THEN COALESCE(stripe_customer_email, ${customerEmail})
          ELSE stripe_customer_email
        END
    WHERE id = ${data.orderId}
      AND status = 'Pending'
    RETURNING *
  `;
  const closed = rows[0] as DbRow | undefined;
  if (closed) return rowToOrder(closed);

  const current = await getPaymentOrder(data.orderId);
  if (!current) throw new Error('Payment order not found');
  return current;
}

export async function markPaymentOrderRefunded(data: {
  orderId: number;
  provider?: PaymentProviderId | null;
  refundId?: string | null;
  paymentId?: string | null;
  stripeRefundId?: string | null;
  stripePaymentIntentId?: string | null;
}): Promise<{ order: PaymentOrder; wasAlreadyRefunded: boolean }> {
  const existing = await getPaymentOrder(data.orderId);
  if (!existing) throw new Error('Payment order not found');
  if (existing.status === 'Refunded') {
    return { order: existing, wasAlreadyRefunded: true };
  }
  if (existing.status !== 'Paid') {
    throw new Error(`Cannot refund payment order in status ${existing.status}`);
  }

  const provider = parsePaymentProviderId(data.provider ?? existing.provider);
  const refundId = data.refundId ?? data.stripeRefundId ?? existing.providerRefundId;
  const paymentId = data.paymentId ?? data.stripePaymentIntentId ?? existing.providerPaymentId;
  const stripeRefundId = provider === 'stripe' ? refundId : existing.stripeRefundId;
  const stripePaymentId = provider === 'stripe' ? paymentId : existing.stripePaymentIntentId;

  // Claim Paid → Refunded in one statement so concurrent refund calls
  // cannot both send the confirmation email.
  const rows = await sql`
    UPDATE payment_orders
    SET status = 'Refunded',
        provider = ${provider},
        provider_refund_id = COALESCE(${refundId}, provider_refund_id),
        provider_payment_id = COALESCE(${paymentId}, provider_payment_id),
        stripe_refund_id = COALESCE(${stripeRefundId}, stripe_refund_id),
        stripe_payment_intent_id = COALESCE(${stripePaymentId}, stripe_payment_intent_id),
        refunded_at = COALESCE(refunded_at, NOW())
    WHERE id = ${data.orderId}
      AND status = 'Paid'
    RETURNING *
  `;
  const refunded = rows[0] as DbRow | undefined;
  if (!refunded) {
    const current = await getPaymentOrder(data.orderId);
    if (!current) throw new Error('Payment order not found');
    if (current.status === 'Refunded') {
      return { order: current, wasAlreadyRefunded: true };
    }
    throw new Error(`Cannot refund payment order in status ${current.status}`);
  }
  return { order: rowToOrder(refunded), wasAlreadyRefunded: false };
}

export async function updateZenlerEnrollment(
  orderId: number,
  data: {
    zenlerUserId: string | null;
    zenlerEnrollmentStatus: string;
    zenlerUserCreated?: boolean;
  },
): Promise<void> {
  try {
    await sql`
      UPDATE payment_orders
      SET zenler_user_id = ${data.zenlerUserId},
          zenler_enrollment_status = ${data.zenlerEnrollmentStatus},
          zenler_user_created = CASE
            WHEN ${data.zenlerUserCreated === true} THEN true
            ELSE zenler_user_created
          END
      WHERE id = ${orderId}
    `;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!/zenler_user_created/i.test(message)) throw err;

    await sql`
      UPDATE payment_orders
      SET zenler_user_id = ${data.zenlerUserId},
          zenler_enrollment_status = ${data.zenlerEnrollmentStatus}
      WHERE id = ${orderId}
    `;
  }
}

export async function getPaymentOrderForConversion(id: number): Promise<PaymentOrder | null> {
  const rows = await sql`
    SELECT po.*, cu.phone AS customer_phone
    FROM payment_orders po
    LEFT JOIN customers cu ON cu.id = po.customer_id
    WHERE po.id = ${id}
    LIMIT 1
  `;
  return rows[0] ? rowToOrder(rows[0] as DbRow) : null;
}

export async function listPaidConversionOrders(input: {
  search?: string;
  uploadStatus?: ConversionUploadStatus | 'all';
  environment?: CheckoutEnvironment | 'all';
  page?: number;
  pageSize?: number;
}): Promise<{ items: PaymentOrder[]; total: number; page: number; pageSize: number }> {
  const search = input.search?.trim().toLowerCase() || null;
  const uploadStatus = input.uploadStatus && input.uploadStatus !== 'all' ? input.uploadStatus : 'all';
  const environment = input.environment && input.environment !== 'all' ? input.environment : 'all';
  const page = Math.max(1, Math.trunc(input.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(input.pageSize ?? 50)));
  const offset = (page - 1) * pageSize;

  const rows = await sql`
    SELECT po.*, cu.phone AS customer_phone, cu.country_code AS customer_country_code,
           COUNT(*) OVER()::int AS total_count
    FROM payment_orders po
    LEFT JOIN customers cu ON cu.id = po.customer_id
    WHERE po.status = 'Paid'
      AND (
        ${search}::text IS NULL
        OR po.id::text = ${search}
        OR LOWER(COALESCE(po.student_email, '')) LIKE '%' || ${search} || '%'
        OR LOWER(COALESCE(po.stripe_customer_email, '')) LIKE '%' || ${search} || '%'
        OR LOWER(COALESCE(po.provider_customer_email, '')) LIKE '%' || ${search} || '%'
        OR LOWER(COALESCE(po.student_name, '')) LIKE '%' || ${search} || '%'
        OR LOWER(COALESCE(po.course_title, '')) LIKE '%' || ${search} || '%'
        OR LOWER(COALESCE(po.gclid, '')) LIKE '%' || ${search} || '%'
      )
      AND (
        ${uploadStatus}::text = 'all'
        OR COALESCE(po.conversion_upload_status, 'pending_upload') = ${uploadStatus}
      )
      AND (
        ${environment}::text = 'all'
        OR COALESCE(po.checkout_environment, 'staging') = ${environment}
      )
    ORDER BY po.paid_at DESC NULLS LAST, po.id DESC
    LIMIT ${pageSize} OFFSET ${offset}
  `;

  const total = Number((rows[0] as { total_count?: number } | undefined)?.total_count ?? 0);
  return {
    items: (rows as DbRow[]).map((row) => {
      const order = rowToOrder(row);
      if (!order.countryCode) {
        const fallback = row.customer_country_code?.trim().toUpperCase() ?? '';
        if (/^[A-Z]{2}$/.test(fallback)) order.countryCode = fallback;
      }
      return order;
    }),
    total,
    page,
    pageSize,
  };
}

/**
 * Paid orders whose Zenler enrolment or confirmation emails did not finish.
 * Limited to a recent paid_at window so historical rows with null send
 * timestamps are not emailed again. Never-attempted rows come first, then
 * the least recently attempted, so persistent failures rotate out of the batch.
 */
export async function listPaidOrdersNeedingReconciliation(input: {
  limit: number;
  minAgeMinutes: number;
  lookbackDays: number;
  includeAdminEmail: boolean;
}): Promise<PaymentOrder[]> {
  const limit = Math.min(Math.max(Math.trunc(input.limit), 1), 50);
  const minAgeMinutes = Math.max(Math.trunc(input.minAgeMinutes), 0);
  const lookbackDays = Math.max(Math.trunc(input.lookbackDays), 1);
  const includeAdminEmail = input.includeAdminEmail;

  const rows = await sql`
    SELECT po.*
    FROM payment_orders po
    WHERE po.status = 'Paid'
      AND po.paid_at IS NOT NULL
      AND po.paid_at <= NOW() - make_interval(mins => ${minAgeMinutes})
      AND po.paid_at >= NOW() - make_interval(days => ${lookbackDays})
      AND (
        (
          po.confirmation_email_sent_at IS NULL
          AND length(btrim(COALESCE(po.student_email, po.provider_customer_email, po.stripe_customer_email, ''))) > 0
        )
        OR (
          ${includeAdminEmail}::boolean
          AND po.admin_email_sent_at IS NULL
        )
        OR (
          (
            po.zenler_enrollment_status IS NULL
            OR po.zenler_enrollment_status IN ('pending', 'failed', 'skipped', '')
          )
          AND length(btrim(COALESCE(po.student_email, po.stripe_customer_email, ''))) > 0
          AND (
            EXISTS (
              SELECT 1
              FROM unnest(COALESCE(po.access_zenler_course_ids, ARRAY[]::text[])) AS cid
              WHERE btrim(cid) ~ '^[0-9]+$'
            )
            OR (
              COALESCE(cardinality(po.access_zenler_course_ids), 0) = 0
              AND btrim(COALESCE(po.zenler_course_id, '')) ~ '^[0-9]+$'
            )
          )
        )
      )
    ORDER BY po.fulfillment_attempted_at ASC NULLS FIRST, po.paid_at ASC
    LIMIT ${limit}
  `;
  return (rows as DbRow[]).map(rowToOrder);
}

export async function listPurchaseConversionsDueForUpload(input: {
  limit: number;
  delayHours: number;
}): Promise<PaymentOrder[]> {
  const limit = Math.min(Math.max(Math.trunc(input.limit), 1), 200);
  const delayHours = Math.max(input.delayHours, 0);
  const rows = await sql`
    SELECT po.*, cu.phone AS customer_phone
    FROM payment_orders po
    LEFT JOIN customers cu ON cu.id = po.customer_id
    WHERE po.status = 'Paid'
      AND po.paid_at IS NOT NULL
      AND po.paid_at <= NOW() - make_interval(hours => ${delayHours})
      AND COALESCE(po.checkout_environment, 'staging') = 'production'
      AND COALESCE(po.conversion_upload_status, 'pending_upload') IN ('pending_upload', 'pending')
    ORDER BY po.paid_at ASC
    LIMIT ${limit}
  `;
  return (rows as DbRow[]).map(rowToOrder);
}

export async function markConversionUploadResult(input: {
  orderId: number;
  status: ConversionUploadStatus;
  error?: string | null;
  requestId?: string | null;
}): Promise<void> {
  await sql`
    UPDATE payment_orders
    SET conversion_upload_status = ${input.status},
        conversion_uploaded_at = CASE
          WHEN ${input.status} IN ('uploaded', 'extended_upload') THEN NOW()
          ELSE conversion_uploaded_at
        END,
        conversion_upload_error = ${input.error ?? null},
        conversion_upload_request_id = COALESCE(${input.requestId ?? null}, conversion_upload_request_id)
    WHERE id = ${input.orderId}
  `;
}

export function paymentOrderPayerEmail(order: PaymentOrder): string | null {
  return order.studentEmail ?? order.providerCustomerEmail ?? order.stripeCustomerEmail ?? null;
}

export function paymentOrderCheckoutId(order: PaymentOrder): string | null {
  return order.providerCheckoutId ?? order.stripeCheckoutSessionId ?? null;
}

export function paymentOrderPaymentId(order: PaymentOrder): string | null {
  return order.providerPaymentId ?? order.stripePaymentIntentId ?? null;
}

export function paymentOrderRefundId(order: PaymentOrder): string | null {
  return order.providerRefundId ?? order.stripeRefundId ?? null;
}

/** Long enough to cover a live send, short enough that a crashed claim is retried. */
const EMAIL_CLAIM_MINUTES = 2;

/**
 * Take an expiring claim. The sent timestamp stays null until delivery succeeds.
 * A crashed process leaves the claim to expire so a later attempt can send.
 * Returns the claim token, or null when another live claim already owns the send.
 */
export async function claimOrderEmailSend(orderId: number, kind: 'student' | 'admin'): Promise<string | null> {
  const claimMinutes = EMAIL_CLAIM_MINUTES;
  const token = randomUUID();
  const rows = kind === 'student'
    ? await sql`
        UPDATE payment_orders
        SET confirmation_email_claim_until = NOW() + make_interval(mins => ${claimMinutes}),
            confirmation_email_claim_token = ${token}
        WHERE id = ${orderId}
          AND confirmation_email_sent_at IS NULL
          AND (
            confirmation_email_claim_until IS NULL
            OR confirmation_email_claim_until < NOW()
          )
        RETURNING id
      `
    : await sql`
        UPDATE payment_orders
        SET admin_email_claim_until = NOW() + make_interval(mins => ${claimMinutes}),
            admin_email_claim_token = ${token}
        WHERE id = ${orderId}
          AND admin_email_sent_at IS NULL
          AND (
            admin_email_claim_until IS NULL
            OR admin_email_claim_until < NOW()
          )
        RETURNING id
      `;
  return rows.length > 0 ? token : null;
}

export async function markOrderEmailSent(
  orderId: number,
  kind: 'student' | 'admin',
  claimToken: string,
): Promise<void> {
  if (kind === 'student') {
    await sql`
      UPDATE payment_orders
      SET confirmation_email_sent_at = NOW(),
          confirmation_email_claim_until = NULL,
          confirmation_email_claim_token = NULL
      WHERE id = ${orderId}
        AND confirmation_email_sent_at IS NULL
        AND confirmation_email_claim_token = ${claimToken}
    `;
    return;
  }
  await sql`
    UPDATE payment_orders
    SET admin_email_sent_at = NOW(),
        admin_email_claim_until = NULL,
        admin_email_claim_token = NULL
    WHERE id = ${orderId}
      AND admin_email_sent_at IS NULL
      AND admin_email_claim_token = ${claimToken}
  `;
}

export async function releaseOrderEmailSend(
  orderId: number,
  kind: 'student' | 'admin',
  claimToken: string,
): Promise<void> {
  if (kind === 'student') {
    await sql`
      UPDATE payment_orders
      SET confirmation_email_claim_until = NULL,
          confirmation_email_claim_token = NULL
      WHERE id = ${orderId}
        AND confirmation_email_sent_at IS NULL
        AND confirmation_email_claim_token = ${claimToken}
    `;
    return;
  }
  await sql`
    UPDATE payment_orders
    SET admin_email_claim_until = NULL,
        admin_email_claim_token = NULL
    WHERE id = ${orderId}
      AND admin_email_sent_at IS NULL
      AND admin_email_claim_token = ${claimToken}
  `;
}

export async function savePaymentOrderSettlement(orderId: number, data: {
  processorFee: number;
  netAmount: number | null;
  settlementCurrency: string;
  paymentMethod: string | null;
}): Promise<void> {
  await ensurePaymentPresentmentColumns();
  await sql`
    UPDATE payment_orders
    SET
      processor_fee = ${data.processorFee},
      net_amount = ${data.netAmount},
      settlement_currency = ${data.settlementCurrency},
      settlement_synced_at = NOW(),
      payment_method_label = COALESCE(${data.paymentMethod}, payment_method_label)
    WHERE id = ${orderId}
      AND (
        processor_fee IS NULL
        OR settlement_currency IS NULL
        OR (
          settlement_synced_at IS NULL
          AND UPPER(settlement_currency) <> 'USD'
        )
      )
  `;
}

/** Leave an existing fee alone, and stop selecting this order on later syncs. */
export async function markSettlementChecked(orderId: number): Promise<void> {
  await ensurePaymentPresentmentColumns();
  await sql`
    UPDATE payment_orders
    SET settlement_synced_at = NOW()
    WHERE id = ${orderId}
      AND settlement_synced_at IS NULL
  `;
}

/** Move this order behind others that have not been attempted yet. */
export async function markFulfillmentAttempted(orderId: number): Promise<void> {
  await sql`
    UPDATE payment_orders
    SET fulfillment_attempted_at = NOW()
    WHERE id = ${orderId}
  `;
}
