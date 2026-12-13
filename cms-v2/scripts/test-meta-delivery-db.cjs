// Optional integration check: PGLITE_TEST_MODULE may point at an isolated PGlite install.
// Uses an in-memory database only; the real DB client is replaced before models load.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('ts-node/register/transpile-only');
const { PGlite } = require(process.env.PGLITE_TEST_MODULE || '@electric-sql/pglite');

async function main() {
  const db = new PGlite();
  const clientPath = require.resolve('../src/db/client.ts');
  require.cache[clientPath] = { id: clientPath, filename: clientPath, loaded: true, exports: {
    sql: async (parts, ...values) => {
      const query = parts.reduce((text, part, index) => text + (index ? `$${index}` : '') + part, '');
      return (await db.query(query, values)).rows;
    },
  }};
  const { markPaymentOrderPaid } = require('../src/models/paymentOrder.ts');
  const { claimMetaDelivery, finishMetaDelivery, metaDeliveryCounts } = require('../src/models/metaPurchaseDelivery.ts');
  await db.exec(`CREATE TABLE payment_orders (
    id SERIAL PRIMARY KEY, status TEXT DEFAULT 'Pending', amount NUMERIC DEFAULT 10,
    currency TEXT DEFAULT 'USD', checkout_environment TEXT DEFAULT 'production',
    provider TEXT DEFAULT 'stripe', provider_checkout_id TEXT, provider_payment_id TEXT,
    provider_customer_email TEXT, stripe_checkout_session_id TEXT, stripe_payment_intent_id TEXT,
    stripe_customer_email TEXT, paid_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT NOW()
  )`);
  const ddl = fs.readFileSync(path.join(__dirname, '../src/db/migrations/100_meta_purchase_delivery.sql'), 'utf8');
  await db.exec(ddl);
  await db.exec(ddl); // Migration remains idempotent.
  await db.exec(`INSERT INTO payment_orders (id, marketing_consent) VALUES (1, true), (2, false), (3, NULL), (4, true), (5, true)`);
  await db.exec(`UPDATE payment_orders SET amount = 0 WHERE id = 4; UPDATE payment_orders SET checkout_environment = 'staging' WHERE id = 5`);
  await Promise.all([markPaymentOrderPaid({ orderId: 1 }), markPaymentOrderPaid({ orderId: 1 })]);
  assert.equal((await db.query('SELECT * FROM meta_purchase_deliveries WHERE order_id=1')).rows.length, 1);
  for (const id of [2, 3, 4, 5]) await markPaymentOrderPaid({ orderId: id });
  assert.deepEqual(await metaDeliveryCounts(), { pending: 2, skipped: 1 });
  const [first, second] = await Promise.all([claimMetaDelivery(1), claimMetaDelivery(1)]);
  assert.equal([first, second].filter(Boolean).length, 1, 'only one worker obtains the lease');
  const lease = first || second;
  assert.equal(lease.attempts, 1);
  await finishMetaDelivery({ ...lease, token: 'stale' }, { status: 'sent' });
  assert.equal((await metaDeliveryCounts()).sending, 1, 'stale worker cannot acknowledge another lease');
  await finishMetaDelivery(lease, { status: 'retry', delayMs: 60000, error: 'retry' });
  assert.equal(await claimMetaDelivery(1), null, 'backoff is respected');
  await db.exec(`UPDATE meta_purchase_deliveries SET next_attempt_at = NOW() - INTERVAL '1 second' WHERE order_id=1`);
  const retry = await claimMetaDelivery(1);
  assert.equal(retry.attempts, 2);
  assert.equal(retry.eventTime.getTime(), lease.eventTime.getTime(), 'payment timestamp is stable');
  await db.exec(`UPDATE meta_purchase_deliveries SET claimed_until = NOW() - INTERVAL '1 second' WHERE order_id=1`);
  const recovered = await claimMetaDelivery(1);
  assert.equal(recovered.attempts, 3, 'abandoned lease recovers');
  await finishMetaDelivery(recovered, { status: 'sent' });
  assert.equal(await claimMetaDelivery(1), null, 'acknowledged event cannot be claimed again');
  await db.exec(`INSERT INTO payment_orders (id, marketing_consent) VALUES (6, true)`);
  await markPaymentOrderPaid({ orderId: 6 });
  await db.exec(`UPDATE meta_purchase_deliveries SET event_time = NOW() - INTERVAL '48 hours' WHERE order_id=6`);
  assert.equal(await claimMetaDelivery(6), null);
  assert.equal((await metaDeliveryCounts()).expired, 1);
  await db.exec(`INSERT INTO payment_orders (id, marketing_consent) VALUES (8, true), (9, true)`);
  await markPaymentOrderPaid({ orderId: 8 });
  await markPaymentOrderPaid({ orderId: 9 });
  await db.exec(`UPDATE meta_purchase_deliveries SET event_time=NOW()-INTERVAL '48 hours', status='blocked', last_error='Meta CAPI HTTP 400, code 100' WHERE order_id=8`);
  await db.exec(`UPDATE meta_purchase_deliveries SET event_time=NOW()-INTERVAL '48 hours', status='retry', last_error='Meta CAPI HTTP 429, code 4' WHERE order_id=9`);
  assert.equal(await claimMetaDelivery(8), null);
  const blocked = (await db.query('SELECT status, last_error FROM meta_purchase_deliveries WHERE order_id=8')).rows[0];
  assert.deepEqual(blocked, { status: 'blocked', last_error: 'Meta CAPI HTTP 400, code 100' });
  const expired = (await db.query('SELECT status, last_error FROM meta_purchase_deliveries WHERE order_id=9')).rows[0];
  assert.deepEqual(expired, { status: 'expired', last_error: 'Meta CAPI HTTP 429, code 4' });
  await db.exec(`INSERT INTO payment_orders (id, marketing_consent) VALUES (7, true)`);
  // Prove queue insertion failure rolls the Paid transition back atomically.
  await db.exec(`ALTER TABLE meta_purchase_deliveries ADD CONSTRAINT test_queue_failure CHECK (order_id <> 7)`);
  await assert.rejects(markPaymentOrderPaid({ orderId: 7 }));
  assert.equal((await db.query('SELECT status FROM payment_orders WHERE id=7')).rows[0].status, 'Pending');
  await db.close();
  console.log('Meta delivery PostgreSQL integration checks passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
