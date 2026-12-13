import assert from 'assert';
import { metaMarketingAllowed, paymentMarketingContext } from './metaConsent';

for (const countryCode of ['GB', 'gb', 'UK', null, undefined, '', 'ZZ', 'T1', 'unknown']) {
  assert.equal(metaMarketingAllowed({ countryCode, marketingConsent: null }), false);
  assert.equal(metaMarketingAllowed({ countryCode, marketingConsent: true }), true);
}
for (const countryCode of ['US', 'DE', 'PK', 'AE', ' in ']) {
  assert.equal(metaMarketingAllowed({ countryCode }), true);
  assert.equal(metaMarketingAllowed({ countryCode, marketingConsent: null }), true);
  assert.equal(metaMarketingAllowed({ countryCode, marketingConsent: false }), false);
}
assert.deepEqual(paymentMarketingContext({ countryCode: 'US', marketingConsent: false }), { countryCode: 'US', marketingConsent: false });
assert.deepEqual(paymentMarketingContext({ countryCode: 'US', marketingConsent: false }, { countryCode: 'GB', marketingConsent: null }), { countryCode: 'GB', marketingConsent: false });
assert.deepEqual(paymentMarketingContext({ countryCode: 'US', marketingConsent: false }, { countryCode: 'GB', marketingConsent: true }), { countryCode: 'GB', marketingConsent: true });
console.log('metaConsent.test.ts ok');
