import assert from 'assert';
import type { PaymentOrder } from '../models/paymentOrder';
// Importing models constructs a client, but all worker dependencies are fake.
process.env.DATABASE_URL = 'postgresql://test:test@localhost/test';
const { deliverMetaPurchase } = require('./metaPurchaseDelivery') as typeof import('./metaPurchaseDelivery');
import { MetaDeliveryError, META_AUTOMATIC_DELIVERY_WINDOW_MS, metaRetryDelayMs } from './metaDeliveryPolicy';

async function main() {
  const now = Date.now();
  const claim = { orderId: 41, token: 'lease', attempts: 1, eventTime: new Date(now - 60000) };
  const outcomes: Array<{ status: string; error?: string }> = [];
  let sends = 0;
  const order = { id: 41, status: 'Paid', marketingConsent: true, checkoutEnvironment: 'production', amount: 10 } as PaymentOrder;
  const deps = {
    claim: async () => claim,
    finish: async (_claim: unknown, result: { status: string; error?: string }) => { outcomes.push(result); },
    getOrder: async () => order,
    send: async (sentOrder: PaymentOrder) => {
      assert.equal(sentOrder.paidAt?.getTime(), claim.eventTime.getTime());
      sends++;
      return { sent: true };
    },
    now: () => now,
  };
  assert.equal(await deliverMetaPurchase(41, deps), 'sent');
  assert.equal(outcomes.pop()?.status, 'sent');
  assert.equal(await deliverMetaPurchase(41, { ...deps, claim: async () => null }), 'idle');
  assert.equal(sends, 1, 'a concurrent worker without a lease must not send');

  assert.equal(await deliverMetaPurchase(41, { ...deps, send: async () => { throw new Error('secret URL and email'); } }), 'failed');
  assert.deepEqual(outcomes.pop(), { status: 'retry', error: 'Meta delivery or acknowledgement failed', delayMs: 60000 });
  assert.equal(await deliverMetaPurchase(41, deps), 'sent', 'transient errors can recover');
  outcomes.pop();
  assert.equal(await deliverMetaPurchase(41, { ...deps, getOrder: async () => ({ ...order, marketingConsent: null, countryCode: 'US' }) }), 'sent');
  outcomes.pop();
  await deliverMetaPurchase(41, { ...deps, send: async () => ({ sent: false, reason: 'Meta Conversions API is not configured' }) });
  assert.equal(outcomes.pop()?.status, 'retry', 'configuration skips remain retryable');
  await deliverMetaPurchase(41, { ...deps, send: async () => { throw new MetaDeliveryError('Meta CAPI HTTP 400, code 100', false); } });
  assert.equal(outcomes.pop()?.status, 'blocked', 'invalid payload must be visible for repair');
  for (const change of [{ status: 'Refunded' }, { marketingConsent: false }, { marketingConsent: null }]) {
    await deliverMetaPurchase(41, { ...deps, getOrder: async () => ({ ...order, ...change } as PaymentOrder) });
    assert.equal(outcomes.pop()?.status, 'skipped');
  }
  await deliverMetaPurchase(41, { ...deps, now: () => claim.eventTime.getTime() + META_AUTOMATIC_DELIVERY_WINDOW_MS });
  assert.equal(outcomes.pop()?.status, 'expired');
  assert.equal(metaRetryDelayMs(2), 120000);
  assert.equal(metaRetryDelayMs(100), 3600000);
  console.log('metaPurchaseDelivery.test.ts ok');
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
