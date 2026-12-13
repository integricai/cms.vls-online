# Meta tracking repair

The Purchase webhook previously tried CAPI once after marking an order paid. Missing configuration was ignored, and a retry of an already-paid order did not resend. The new code writes a delivery record atomically with the paid transition, then sends through a leased worker. Failed or unconfigured requests retry with backoff. Invalid payloads remain blocked and visible. Sent events are not retried.

The event ID stays `po-{orderId}` and the original payment timestamp is retained. Automatic attempts stop after 47 hours to stay within the documented 48-hour browser/server deduplication window. Older deliveries require reconciliation, even though Meta accepts event timestamps up to seven days old. No historical events are automatically backfilled.

## Hard merge gate and deployment order

**CMS main deploys the shared live API. Do not merge or deploy CMS until migration 100 is verified on that database.** Without it, checkout inserts fail and payment webhook transactions roll back.

Migration 100 was applied to production on 13 December 2026 using the linked `cms-vls-online-q8ht` project. A separate read-only verification passed for the boolean consent column, all delivery-table columns, due index and migration-history record. No historical purchases were queued.

Repeat the read-only gate before merge: `vercel env run -e production -- node cms-v2/scripts/meta-schema-gate.cjs`. A failed gate blocks merge. For an environment still missing the migration, the same command with `--apply` installs only migration 100 transactionally with bounded lock/statement timeouts; it does not run unrelated migrations.

1. Apply only `cms-v2/src/db/migrations/100_meta_purchase_delivery.sql` to the intended database and record the migration through the normal migration process. Do not blindly run unrelated pending migrations. Both the new order creation and paid transition depend on this migration.
2. Release the companion website branch `fix/meta-tracking`. It refreshes browser attribution at checkout and passes the current marketing-consent decision.
3. Release CMS branch `fix/meta-purchase-delivery`. Keep the existing production token secret in Vercel. Confirm the `/api/cron/meta-purchases` schedule is registered and `CRON_SECRET` is available.
4. Verify one newly paid, consented order is acknowledged as sent. Test timeout recovery, duplicate notification handling, consent rejection and no browser return. Use Events Manager to validate browser/server deduplication. The sender accepts an explicitly provided `testEventCode`; the scheduled worker never enables test mode.
5. Monitor delivery states. The authenticated cron response includes counts. Alert on repeated worker failures and investigate blocked/expired rows. The change adds persistent diagnostic state and console failure logs, not a new email-alert service or dashboard.

Rollback: revert the application deployments and disable the new scheduled worker. Leave the additive table/column in place to preserve delivery evidence. Do not replay old events automatically after rollback/redeployment.

## Consent and coverage

The website sends an explicit choice or null while the choice/region is unresolved. An explicit false always prevents CAPI. With no choice, CAPI is allowed only for a known valid country outside the site's consent regions (currently GB). GB, missing and invalid countries require explicit consent. This mirrors the existing site policy; changes to that policy must update both repositories.

Course checkout, same-origin book checkout, retake links and custom-offer links propagate the buyer's choice and trusted country. Both custom-offer order creators retain country context; administrative creation uses the customer's country, never the administrator's IP. Reopening a link preserves a previous explicit choice when the new request has none. Older direct API/book links without a choice or usable country remain skipped.

Already-paid order reconciliation does not await Meta delivery; the minute cron handles retries. Blocked deliveries keep their original error and status beyond 47 hours. Expired retry rows retain their last error. The legacy paymentOptionId checkout now returns orderId, amount and currency for InitiateCheckout. The dated audit script was removed.

Current consent at checkout is persisted; this does not implement an account-wide consent-withdrawal registry. No customer data is emitted to diagnostic logs. Failed API responses retain only HTTP/API codes.

Names and a stable customer ID are normalized/hashed for server matching. Existing email, phone, browser IDs, IP and user-agent fields remain supported. No additional personal details are exposed by the public payment-status endpoint.

## Production evidence collected on 13 December

- Production project: `cms-vls-online-q8ht`, serving `api.cms.vls-online.com`.
- Vercel lists `META_CAPI_ACCESS_TOKEN`; its protected value was unavailable to the local environment-run diagnostic. Token validity remains unverified. Absence from a local export is not evidence that the deployed variable is missing.
- Read-only CMS queries show 15 positive-value paid production orders for 2–6 December: 2, 2, 5, 5, 1 by day. This excludes staging orders and does not independently reconcile Stripe balances or Meta reception.
- No matching entries appeared in the queried CMS system-log table. This does not establish that CAPI succeeded; the old sender swallowed failures/skips and may only have written runtime console logs.
- Meta account IDs `2604912569564543` and `1836850516499330` are not catalogue IDs. The user confirmed only regular ads linking to website pages are used. No catalogue integration is required for that scope; the reported DPA warning needs an account-side check for a stale or unintended catalogue association. Campaign settings and Events Manager verification remain external checks.

## Validation

- Clean locked CMS dependencies: `tsc --noEmit` passed.
- `test:meta-conversions`, `test:meta-delivery`, attribution and payment-provider tests passed.
- In-memory PostgreSQL integration checks passed for duplicate payment notifications, worker leases, stale acknowledgements, backoff, abandoned-lease recovery, expiry/error retention, explicit consent rejection, staging/free exclusions, and atomic rollback when queue insertion fails. Worker and payload tests cover null consent with non-GB, GB and unknown countries.
- Optional SQL test: install `@electric-sql/pglite` in an isolated directory, set `PGLITE_TEST_MODULE` to that package directory, and run `node scripts/test-meta-delivery-db.cjs` from `cms-v2`. No production connection is used.

References: https://developers.facebook.com/documentation/ads-commerce/conversions-api/parameters/server-event and https://vercel.com/docs/environment-variables/sensitive-environment-variables
