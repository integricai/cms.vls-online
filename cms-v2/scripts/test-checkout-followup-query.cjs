// Read-only PostgreSQL regression checks. EXPLAIN does not execute the UPDATE.
// Run with DATABASE_URL set: node scripts/test-checkout-followup-query.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { neon } = require('@neondatabase/serverless');

async function main() {
  assert.ok(process.env.DATABASE_URL, 'Set DATABASE_URL to a database with the CMS schema');
  const sql = neon(process.env.DATABASE_URL);
  const source = fs.readFileSync(path.join(__dirname, '../src/models/checkoutFollowup.ts'), 'utf8');
  const body = source.split('export async function claimDueFollowups(')[1].split('export async function releaseFollowupClaim(')[0];
  const query = body.match(/const rows = await sql`([\s\S]*?)`;/)[1].replace('${limit}', '25');
  const brokenQuery = query.replace('c.id = picked.course_id', 'c.id = f.course_id')
    .replace('po.id = picked.last_order_id', 'po.id = f.last_order_id');
  await assert.rejects(sql(`EXPLAIN ${brokenQuery}`), error => error.code === '42P01');
  console.log('PASS: reproduces the production FROM-clause failure');
  await sql(`EXPLAIN ${query}`);
  console.log('PASS: PostgreSQL plans the actual reminder UPDATE without executing it');

  const now = Date.now();
  const hoursAgo = hours => new Date(now - hours * 3600000).toISOString();
  const row = (id, age, extra = {}) => ({
    id, email: `test-${id}@example.invalid`, course_id: 1, last_order_id: 1,
    abandoned_at: hoursAgo(age), stopped_at: null,
    followup_1_sent_at: null, followup_2_sent_at: null, followup_3_sent_at: null,
    ...extra,
  });
  const fixtures = [
    row(1, 0.5),
    row(2, 2),
    row(3, 25, { followup_1_sent_at: hoursAgo(24) }),
    row(4, 73, { followup_1_sent_at: hoursAgo(72), followup_2_sent_at: hoursAgo(49) }),
    row(5, 30, { followup_1_sent_at: hoursAgo(1) }), // recent manual send
    row(6, 80, { stopped_at: hoursAgo(1) }), // purchased/unsubscribed
    row(7, 80, { followup_2_sent_at: hoursAgo(13) }), // third must wait 24h
    row(8, 169), // expired
    row(9, 30), // missed first window: only second is due
    row(10, 80, { followup_3_sent_at: hoursAgo(25) }), // no repeat
    row(11, 2, { email: 'same@example.invalid' }),
    row(12, 3, { email: 'same@example.invalid' }), // one selection per address
    row(13, 2, { email: 'manual@example.invalid' }),
    row(14, 30, { email: 'manual@example.invalid', followup_1_sent_at: hoursAgo(1) }),
  ];
  const selection = query.slice(query.indexOf('WITH due AS (') + 5, query.indexOf('UPDATE checkout_followups f'));
  const selected = await sql(`WITH checkout_followups AS (
    SELECT * FROM jsonb_to_recordset($1::jsonb) AS f(
      id integer, email text, course_id integer, last_order_id integer,
      abandoned_at timestamptz, stopped_at timestamptz,
      followup_1_sent_at timestamptz, followup_2_sent_at timestamptz, followup_3_sent_at timestamptz
    )
  ), ${selection} SELECT id, step FROM picked ORDER BY id`, [JSON.stringify(fixtures)]);
  assert.deepEqual(selected, [{ id: 2, step: 1 }, { id: 3, step: 2 }, { id: 4, step: 3 }, { id: 9, step: 2 }, { id: 11, step: 1 }]);
  console.log('PASS: 1h/24h/72h selection, manual-send spacing, stopped sequences, expiry and per-address deduplication');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
