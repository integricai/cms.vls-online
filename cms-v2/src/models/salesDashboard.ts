import { addCrossCurrencyEarnings } from '../../shared/salesFormat';
import { sql } from '../db/client';
import { ensurePaymentPresentmentColumns } from './paymentOrder';

export interface SalesDayTotal {
  date: string;
  currency: string;
  count: number;
  gross: number;
  earnings: number;
}

export interface SalesActivityRow {
  id: number;
  soldAt: Date;
  courseName: string | null;
  firstName: string | null;
  lastName: string | null;
  amount: number;
  currency: string;
  presentmentAmount: number | null;
  presentmentCurrency: string | null;
  refunded: boolean;
  sessionMonth: number | null;
  sessionYear: number | null;
}

function dayKey(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? '').slice(0, 10);
}

export async function listSalesDayTotals(startDate: string, endDate: string): Promise<SalesDayTotal[]> {
  await ensurePaymentPresentmentColumns();
  const [grossRows, settledRows] = await Promise.all([
    sql`
      SELECT
        (s.sold_at AT TIME ZONE 'Europe/London')::date AS sold_on,
        s.currency,
        COUNT(*)::int AS sale_count,
        COALESCE(SUM(s.amount), 0) AS gross_amount,
        COALESCE(SUM(
          CASE
            WHEN po.settlement_currency IS NOT NULL
              AND po.net_amount IS NOT NULL
              AND UPPER(po.settlement_currency) = UPPER(s.currency)
              THEN po.net_amount
            WHEN po.settlement_currency IS NOT NULL
              AND po.net_amount IS NOT NULL
              AND UPPER(po.settlement_currency) <> UPPER(s.currency)
              THEN 0
            WHEN po.net_amount IS NOT NULL AND po.net_amount >= 0
              THEN po.net_amount
            ELSE s.amount
          END
        ), 0) AS earnings_amount
      FROM sales s
      LEFT JOIN payment_orders po ON po.id = s.payment_order_id
      WHERE COALESCE(po.status, 'Paid') <> 'Refunded'
        AND po.checkout_environment = 'production'
        AND (s.sold_at AT TIME ZONE 'Europe/London')::date >= CAST(${startDate} AS date)
        AND (s.sold_at AT TIME ZONE 'Europe/London')::date <= CAST(${endDate} AS date)
      GROUP BY 1, 2
      ORDER BY 1
    `,
    sql`
      SELECT
        (s.sold_at AT TIME ZONE 'Europe/London')::date AS sold_on,
        po.settlement_currency AS currency,
        COALESCE(SUM(po.net_amount), 0) AS earnings_amount
      FROM sales s
      JOIN payment_orders po ON po.id = s.payment_order_id
      WHERE COALESCE(po.status, 'Paid') <> 'Refunded'
        AND po.checkout_environment = 'production'
        AND (s.sold_at AT TIME ZONE 'Europe/London')::date >= CAST(${startDate} AS date)
        AND (s.sold_at AT TIME ZONE 'Europe/London')::date <= CAST(${endDate} AS date)
        AND po.settlement_currency IS NOT NULL
        AND po.net_amount IS NOT NULL
        AND UPPER(po.settlement_currency) <> UPPER(s.currency)
      GROUP BY 1, 2
    `,
  ]);

  const days = (grossRows as Array<{
    sold_on: unknown;
    currency: string;
    sale_count: number;
    gross_amount: string;
    earnings_amount: string;
  }>).map(row => ({
    date: dayKey(row.sold_on),
    currency: row.currency || 'USD',
    count: Number(row.sale_count),
    gross: Number(row.gross_amount),
    earnings: Number(row.earnings_amount),
  }));

  const settled = (settledRows as Array<{
    sold_on: unknown;
    currency: string;
    earnings_amount: string;
  }>).map(row => ({
    date: dayKey(row.sold_on),
    currency: row.currency || 'USD',
    earnings: Number(row.earnings_amount),
  }));

  return addCrossCurrencyEarnings(days, settled);
}

export async function listRecentSalesActivity(limit: number, includeRefunded: boolean): Promise<SalesActivityRow[]> {
  await ensurePaymentPresentmentColumns();
  const rows = includeRefunded
    ? await sql`
      SELECT
        s.id,
        s.sold_at,
        s.amount,
        s.currency,
        po.presentment_amount,
        po.presentment_currency,
        CASE
          WHEN po.option_type = 'BPP Book' THEN COALESCE(po.course_title, 'BPP Book')
          WHEN s.course_id IS NULL THEN 'Payment Order'
          ELSE c.name
        END AS course_name,
        cu.first_name,
        cu.last_name,
        s.session_month,
        s.session_year,
        COALESCE(po.status, 'Paid') = 'Refunded' AS refunded
      FROM sales s
      LEFT JOIN courses c ON c.id = s.course_id
      LEFT JOIN customers cu ON cu.id = s.customer_id
      LEFT JOIN payment_orders po ON po.id = s.payment_order_id
      WHERE po.checkout_environment = 'production'
      ORDER BY s.sold_at DESC, s.id DESC
      LIMIT ${limit}
    `
    : await sql`
      SELECT
        s.id,
        s.sold_at,
        s.amount,
        s.currency,
        po.presentment_amount,
        po.presentment_currency,
        CASE
          WHEN po.option_type = 'BPP Book' THEN COALESCE(po.course_title, 'BPP Book')
          WHEN s.course_id IS NULL THEN 'Payment Order'
          ELSE c.name
        END AS course_name,
        cu.first_name,
        cu.last_name,
        s.session_month,
        s.session_year,
        FALSE AS refunded
      FROM sales s
      LEFT JOIN courses c ON c.id = s.course_id
      LEFT JOIN customers cu ON cu.id = s.customer_id
      LEFT JOIN payment_orders po ON po.id = s.payment_order_id
      WHERE COALESCE(po.status, 'Paid') <> 'Refunded'
        AND po.checkout_environment = 'production'
      ORDER BY s.sold_at DESC, s.id DESC
      LIMIT ${limit}
    `;

  return (rows as Array<{
    id: number;
    sold_at: Date;
    amount: string;
    currency: string;
    presentment_amount: string | null;
    presentment_currency: string | null;
    course_name: string | null;
    first_name: string | null;
    last_name: string | null;
    session_month: number | null;
    session_year: number | null;
    refunded: boolean;
  }>).map(row => ({
    id: row.id,
    soldAt: row.sold_at,
    courseName: row.course_name,
    firstName: row.first_name,
    lastName: row.last_name,
    amount: Number(row.amount),
    currency: row.currency || 'USD',
    presentmentAmount: row.presentment_amount != null ? Number(row.presentment_amount) : null,
    presentmentCurrency: row.presentment_currency ?? null,
    refunded: Boolean(row.refunded),
    sessionMonth: row.session_month ?? null,
    sessionYear: row.session_year ?? null,
  }));
}

/** London day → live customers whose first paid, unrefunded sale was that day. */
export async function listNewStudentDays(startDate: string, endDate: string): Promise<Record<string, number>> {
  const rows = await sql`
    WITH firsts AS (
      SELECT s.customer_id, MIN(s.sold_at) AS first_sold_at
      FROM sales s
      JOIN payment_orders po ON po.id = s.payment_order_id
      WHERE po.checkout_environment = 'production'
        AND COALESCE(po.status, 'Paid') <> 'Refunded'
      GROUP BY s.customer_id
    )
    SELECT (first_sold_at AT TIME ZONE 'Europe/London')::date AS first_on, COUNT(*)::int AS student_count
    FROM firsts
    WHERE (first_sold_at AT TIME ZONE 'Europe/London')::date >= CAST(${startDate} AS date)
      AND (first_sold_at AT TIME ZONE 'Europe/London')::date <= CAST(${endDate} AS date)
    GROUP BY 1
  `;
  const days: Record<string, number> = {};
  for (const row of rows as Array<{ first_on: unknown; student_count: number }>) {
    days[dayKey(row.first_on)] = Number(row.student_count);
  }
  return days;
}

export interface AbandonedCheckoutCounts {
  started: number;
  notPaid: number;
  reminded: number;
  recovered: number;
}

/**
 * Live course checkouts opened in the period (one per email and course), the unpaid ones
 * the follow-up emails picked up, how many were sent a reminder, and how many then paid.
 */
export async function countAbandonedCheckouts(startDate: string, endDate: string): Promise<AbandonedCheckoutCounts> {
  const [startedRows, followupRows] = await Promise.all([
    sql`
      SELECT COUNT(DISTINCT COALESCE(
        lower(trim(COALESCE(po.provider_customer_email, po.stripe_customer_email, po.student_email))) || ':' || po.course_id,
        'order:' || po.id
      ))::int AS started
      FROM payment_orders po
      WHERE po.checkout_environment = 'production'
        AND po.course_id IS NOT NULL
        AND (po.created_at AT TIME ZONE 'Europe/London')::date >= CAST(${startDate} AS date)
        AND (po.created_at AT TIME ZONE 'Europe/London')::date <= CAST(${endDate} AS date)
    `,
    sql`
      SELECT
        COUNT(*)::int AS not_paid,
        COUNT(*) FILTER (WHERE f.followup_1_sent_at IS NOT NULL)::int AS reminded,
        COUNT(*) FILTER (WHERE f.stop_reason = 'purchased')::int AS recovered
      FROM checkout_followups f
      WHERE (f.abandoned_at AT TIME ZONE 'Europe/London')::date >= CAST(${startDate} AS date)
        AND (f.abandoned_at AT TIME ZONE 'Europe/London')::date <= CAST(${endDate} AS date)
    `,
  ]);
  const started = (startedRows as Array<{ started: number }>)[0];
  const followups = (followupRows as Array<{ not_paid: number; reminded: number; recovered: number }>)[0];
  return {
    started: Number(started?.started ?? 0),
    notPaid: Number(followups?.not_paid ?? 0),
    reminded: Number(followups?.reminded ?? 0),
    recovered: Number(followups?.recovered ?? 0),
  };
}
