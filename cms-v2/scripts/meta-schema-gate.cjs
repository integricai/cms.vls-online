// Run from the linked CMS project: vercel env run -e production -- node cms-v2/scripts/meta-schema-gate.cjs [--apply]
// Default is read-only. --apply installs ONLY migration 100 in one transaction.
const fs = require('node:fs');
const path = require('node:path');
const { neon } = require('@neondatabase/serverless');
const migration = '100_meta_purchase_delivery.sql';

async function main() {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--apply')) throw new Error('Only --apply is supported');
  const connection = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connection) throw new Error('Database connection is unavailable');
  const sql = neon(connection);
  const [history] = await sql`SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present`;
  if (!history.present) throw new Error('Migration history is missing; refusing to bootstrap or mark other migrations');
  if (args.includes('--apply')) {
    const ddl = fs.readFileSync(path.join(__dirname, '../src/db/migrations', migration), 'utf8');
    const statements = ddl.split(';').map(s => s.trim()).filter(s => s.replace(/--[^\n]*/g, '').trim());
    await sql.transaction([
      sql`SET LOCAL lock_timeout = '5s'`,
      sql`SET LOCAL statement_timeout = '30s'`,
      ...statements.map(statement => sql(statement)),
      sql`INSERT INTO schema_migrations (filename) VALUES (${migration}) ON CONFLICT (filename) DO NOTHING`,
    ]);
  }
  const [state] = await sql`
    SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='payment_orders'
      AND column_name='marketing_consent' AND data_type='boolean') AS consent_column,
      (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='meta_purchase_deliveries'
        AND column_name IN ('order_id','event_id','event_time','status','attempts','next_attempt_at','claim_token',
          'claimed_until','sent_at','last_error','created_at')) = 11 AS delivery_columns,
      to_regclass('public.meta_purchase_deliveries_due_idx') IS NOT NULL AS due_index,
      EXISTS (SELECT 1 FROM schema_migrations WHERE filename=${migration}) AS migration_recorded
  `;
  console.log(JSON.stringify({ migration, ...state, applied: args.includes('--apply') }));
  if (!Object.values(state).every(value => value === true)) throw new Error('BLOCK MERGE: Meta schema is not ready');
}
main().catch(error => {
  // Do not emit DB URLs or query parameters in diagnostics.
  console.error(error.code ? `Meta schema gate failed (${error.code})` : error.message);
  process.exitCode = 1;
});
