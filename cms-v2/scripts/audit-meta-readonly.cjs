// Run with `vercel env run -e production -- node cms-v2/scripts/audit-meta-readonly.cjs`.
// Read-only: no event uploads, payment writes, or raw customer/credential output.
const { neon } = require('@neondatabase/serverless');

async function main() {
  const pixelId = process.env.META_PIXEL_ID || '1187799681576907';
  if (!/^\d{10,20}$/.test(pixelId)) throw new Error('Invalid configured pixel ID');
  const token = process.env.META_CAPI_ACCESS_TOKEN?.trim();
  if (token) {
    const response = await fetch(`https://graph.facebook.com/v21.0/${pixelId}?fields=id,name`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000),
    });
    const data = await response.json();
    console.log(JSON.stringify({ check: 'meta_pixel_read', status: response.status,
      datasetId: data.id ?? null, datasetName: data.name ?? null,
      errorCode: data.error?.code ?? null, errorSubcode: data.error?.error_subcode ?? null,
      tokenExpired: /expired/i.test(data.error?.message ?? ''),
      tokenInvalid: /invalid.*token|validating access token/i.test(data.error?.message ?? ''),
    }));
  } else console.log(JSON.stringify({ check: 'meta_pixel_read', tokenPresent: false }));
  if (!process.env.DATABASE_URL) return;
  const sql = neon(process.env.DATABASE_URL);
  const orders = await sql`
    SELECT paid_at::date::text AS day, checkout_environment,
      COUNT(*)::integer AS paid_orders,
      COUNT(*) FILTER (WHERE COALESCE(student_email, provider_customer_email, stripe_customer_email, '') <> '')::integer AS with_email,
      COUNT(*) FILTER (WHERE COALESCE(fbp, '') <> '')::integer AS with_fbp,
      COUNT(*) FILTER (WHERE COALESCE(fbc, '') <> '')::integer AS with_fbc,
      COUNT(*) FILTER (WHERE COALESCE(attr_user_agent, '') <> '')::integer AS with_user_agent
    FROM payment_orders
    WHERE status = 'Paid' AND amount > 0 AND paid_at >= '2026-12-02'::date AND paid_at < '2026-12-14'::date
    GROUP BY paid_at::date, checkout_environment ORDER BY paid_at::date, checkout_environment
  `;
  console.log(JSON.stringify({ check: 'paid_order_aggregates', orders }));
  const logs = await sql`
    SELECT created_at::date::text AS day, area, COUNT(*)::integer AS errors,
      COUNT(*) FILTER (WHERE COALESCE(error_message, '') ILIKE '%token%')::integer AS token_errors,
      COUNT(*) FILTER (WHERE COALESCE(error_message, '') ILIKE '%expired%')::integer AS expiry_errors
    FROM cms_system_logs
    WHERE created_at >= '2026-12-02'::date
      AND (area ILIKE '%meta%' OR explanation ILIKE '%[meta]%' OR error_message ILIKE '%[meta]%')
    GROUP BY created_at::date, area ORDER BY created_at::date
  `;
  console.log(JSON.stringify({ check: 'meta_error_aggregates', logs }));
}
main().catch(error => { console.error(JSON.stringify({ check: 'audit_failed', name: error.name, code: error.code ?? null })); process.exitCode = 1; });
