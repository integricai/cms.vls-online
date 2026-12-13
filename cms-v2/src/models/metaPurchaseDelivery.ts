import { randomUUID } from 'crypto';
import { sql } from '../db/client';

export type MetaDeliveryClaim = { orderId: number; token: string; attempts: number; eventTime: Date };

export async function claimMetaDelivery(orderId?: number): Promise<MetaDeliveryClaim | null> {
  const token = randomUUID();
  // Blocked rows retain their actionable API error. Retry expiry retains its last failure too.
  await sql`
    UPDATE meta_purchase_deliveries
    SET status = 'expired', last_error = COALESCE(last_error, 'Automatic delivery window elapsed; reconcile before replay'),
        claim_token = NULL, claimed_until = NULL
    WHERE status IN ('pending', 'retry', 'sending')
      AND event_time <= NOW() - INTERVAL '47 hours'
      AND (claimed_until IS NULL OR claimed_until < NOW())
  `;
  const rows = await sql`
    WITH due AS (
      SELECT order_id FROM meta_purchase_deliveries
      WHERE status IN ('pending', 'retry', 'sending')
        AND next_attempt_at <= NOW()
        AND (claimed_until IS NULL OR claimed_until < NOW())
        AND event_time > NOW() - INTERVAL '47 hours'
        AND (${orderId ?? null}::integer IS NULL OR order_id = ${orderId ?? null})
      ORDER BY next_attempt_at, order_id
      LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE meta_purchase_deliveries d
    SET status = 'sending', claim_token = ${token}, claimed_until = NOW() + INTERVAL '2 minutes',
        attempts = attempts + 1
    FROM due WHERE d.order_id = due.order_id
    RETURNING d.order_id, d.attempts, d.event_time
  `;
  if (!rows.length) return null;
  return { orderId: Number(rows[0].order_id), token, attempts: Number(rows[0].attempts), eventTime: new Date(rows[0].event_time) };
}

export async function finishMetaDelivery(
  claim: MetaDeliveryClaim,
  result: { status: 'sent' | 'retry' | 'blocked' | 'skipped' | 'expired'; error?: string; delayMs?: number },
): Promise<void> {
  await sql`
    UPDATE meta_purchase_deliveries
    SET status = ${result.status}, last_error = ${result.error ?? null},
        sent_at = CASE WHEN ${result.status} = 'sent' THEN NOW() ELSE sent_at END,
        next_attempt_at = NOW() + ${result.delayMs ?? 0} * INTERVAL '1 millisecond',
        claim_token = NULL, claimed_until = NULL
    WHERE order_id = ${claim.orderId} AND claim_token = ${claim.token}
  `;
}

export async function metaDeliveryCounts(): Promise<Record<string, number>> {
  const rows = await sql`SELECT status, COUNT(*)::integer AS count FROM meta_purchase_deliveries GROUP BY status`;
  return Object.fromEntries(rows.map(row => [String(row.status), Number(row.count)]));
}
