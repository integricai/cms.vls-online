import assert from 'assert';
import { comboCheckoutTitle, comboPaperPriceIds, comboPlanLabel, conversionPagePath } from './checkoutSource';
import type { ComboChargeLine } from './comboBundlePrice';

function run(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

console.log('checkout source');

run('keeps the page path the checkout started from', () => {
  assert.strictEqual(conversionPagePath('/courses/acca-courses-combo-pack'), '/courses/acca-courses-combo-pack');
  assert.strictEqual(conversionPagePath('/courses/acca-courses-combo-pack/?utm=x#top'), '/courses/acca-courses-combo-pack');
  assert.strictEqual(conversionPagePath('/'), '/');
});

run('drops anything that is not a path on the site', () => {
  assert.strictEqual(conversionPagePath('https://evil.example/courses'), null);
  assert.strictEqual(conversionPagePath('//evil.example/courses'), null);
  assert.strictEqual(conversionPagePath(''), null);
  assert.strictEqual(conversionPagePath(undefined), null);
  assert.strictEqual(conversionPagePath(42), null);
});

run('maps each combo paper to the price the student picked', () => {
  const lines = [
    { zenlerCourseId: '12926', coursePriceId: 32 },
    { zenlerCourseId: '12935', coursePriceId: null },
  ] as unknown as ComboChargeLine[];
  assert.deepStrictEqual(comboPaperPriceIds(lines), { '12926': 32 });
  assert.strictEqual(comboPaperPriceIds([]), null);
  assert.strictEqual(comboPaperPriceIds(null), null);
});

run('a one-paper combo is sold under the paper name', () => {
  const one = [{ courseName: ' Recording Financial Transactions ', planTitle: 'Four Months Access' }] as unknown as ComboChargeLine[];
  assert.strictEqual(comboCheckoutTitle(one), 'Recording Financial Transactions');
  const two = [
    { courseName: 'FA1', planTitle: 'Four Months Access' },
    { courseName: 'MA1', planTitle: 'Four Months Access' },
  ] as unknown as ComboChargeLine[];
  assert.strictEqual(comboCheckoutTitle(two), null);
  assert.strictEqual(comboCheckoutTitle(null), null);
});

run('a combo without a sitting shows the papers plans, not the combo price name', () => {
  const lines = [
    { courseName: 'FA1', planTitle: 'Four Months Access' },
    { courseName: 'MA1', planTitle: ' Four Months Access ' },
    { courseName: 'FA2', planTitle: 'Six Months Access' },
  ] as unknown as ComboChargeLine[];
  assert.strictEqual(comboPlanLabel(lines.slice(0, 2)), 'Four Months Access');
  assert.strictEqual(comboPlanLabel(lines), 'Four Months Access / Six Months Access');
  assert.strictEqual(comboPlanLabel([{ planTitle: null }] as unknown as ComboChargeLine[]), null);
});
