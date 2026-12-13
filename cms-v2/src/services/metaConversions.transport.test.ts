import assert from 'assert';
import type { PaymentOrder } from '../models/paymentOrder';
import { sendMetaPurchaseConversion } from './metaConversions';
import { MetaDeliveryError } from './metaDeliveryPolicy';

async function main() {
  const originalFetch = global.fetch;
  const originalToken = process.env.META_CAPI_ACCESS_TOKEN;
  process.env.META_CAPI_ACCESS_TOKEN = 'test-token';
  const order = {
    id: 41, status: 'Paid', marketingConsent: true, checkoutEnvironment: 'production',
    amount: 149, currency: 'USD', paidAt: new Date(), createdAt: new Date(),
    studentEmail: 'student@example.test', fbp: null, fbc: null, attrClientIp: null,
  } as PaymentOrder;
  try {
    global.fetch = async (_url, init) => {
      const payload = JSON.parse(String(init?.body));
      assert.equal(payload.data[0].event_id, 'po-41');
      assert.equal(payload.test_event_code, 'TEST123');
      assert.equal(payload.access_token, 'test-token');
      return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
    };
    assert.deepEqual(await sendMetaPurchaseConversion(order, { testEventCode: 'TEST123' }), { sent: true });
    for (const [status, code, retryable] of [[429, 4, true], [400, 190, true], [400, 100, false]] as const) {
      global.fetch = async () => new Response(JSON.stringify({ error: { code, message: 'private detail must not escape' } }), { status });
      await assert.rejects(sendMetaPurchaseConversion(order), error => {
        assert(error instanceof MetaDeliveryError);
        assert.equal(error.retryable, retryable);
        assert(!error.message.includes('private'));
        return true;
      });
    }
    global.fetch = async () => new Response(JSON.stringify({ events_received: 0 }), { status: 200 });
    await assert.rejects(sendMetaPurchaseConversion(order), MetaDeliveryError);
    delete process.env.META_CAPI_ACCESS_TOKEN;
    global.fetch = async () => { throw new Error('Missing configuration must not issue an HTTP request'); };
    assert.equal((await sendMetaPurchaseConversion(order)).sent, false);
  } finally {
    global.fetch = originalFetch;
    if (originalToken === undefined) delete process.env.META_CAPI_ACCESS_TOKEN;
    else process.env.META_CAPI_ACCESS_TOKEN = originalToken;
  }
  console.log('metaConversions.transport.test.ts ok');
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
