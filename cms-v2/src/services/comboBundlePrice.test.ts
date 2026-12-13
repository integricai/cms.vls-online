import assert from 'assert';
import {
  comboDiscountedAmount,
  comboQuoteItems,
  ComboBundlePriceError,
  paperListAmounts,
  quoteComboCharge,
  resolveComboDiscountPercent,
  workbookBundleDiscountPercent,
  sharedComboSessions,
  type ComboPlanAmount,
} from './comboBundlePrice';

function plan(partial: Partial<ComboPlanAmount> & Pick<ComboPlanAmount, 'amount'>): ComboPlanAmount {
  return {
    sessionMonth: null,
    sessionYear: null,
    sessionTitle: 'Full access',
    isDefault: true,
    ...partial,
  };
}

function run(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

console.log('comboBundlePrice tests');

run('workbook bundle discounts each vault selling price', () => {
  assert.strictEqual(workbookBundleDiscountPercent(null, 1), 0);
  assert.strictEqual(workbookBundleDiscountPercent({}, 2), 10);
  assert.strictEqual(workbookBundleDiscountPercent({}, 4), 15);
  assert.strictEqual(workbookBundleDiscountPercent({}, 8), 22);
  assert.strictEqual(workbookBundleDiscountPercent({}, 9), 30);
  assert.strictEqual(workbookBundleDiscountPercent({
    tiers: [{ min_books: '2', discount_percent: '12' }],
  }, 3), 12);
  const paper = plan({
    amount: 40,
    effectiveAmount: 25,
    displayAmount: 20,
    displayCurrency: 'GBP',
  });
  const quote = quoteComboCharge([[paper], [paper]], null, 10, 1, { workbookBundle: true });
  assert.strictEqual(quote.listAmountUsd, 50);
  assert.strictEqual(quote.chargeAmountUsd, 45);
  assert.strictEqual(quote.discountPercent, 10);
  assert.strictEqual(quote.presentmentAmount, 36);
  assert.strictEqual(quote.presentmentCurrency, 'GBP');
  assert.strictEqual(quote.lines.length, 2);
  assert.strictEqual(quote.lines[0]?.listAmountUsd, 25);
  assert.strictEqual(quote.lines.reduce((sum, line) => sum + line.listAmountUsd, 0), quote.listAmountUsd);
});

run('35% off a summed total rounds to cents', () => {
  assert.strictEqual(comboDiscountedAmount(180), 117);
  assert.strictEqual(comboDiscountedAmount(99.98), 64.99);
});

run('custom discount percent applies to the list total', () => {
  assert.strictEqual(comboDiscountedAmount(200, 20), 160);
  const quote = quoteComboCharge([[plan({ amount: 100 })], [plan({ amount: 100 })]], null, 20);
  assert.strictEqual(quote.discountPercent, 20);
  assert.strictEqual(quote.chargeAmountUsd, 160);
});

run('a Storyblok discount of 0 charges the full list total', () => {
  assert.strictEqual(resolveComboDiscountPercent(0), 0);
  assert.strictEqual(resolveComboDiscountPercent('0'), 0);
  assert.strictEqual(resolveComboDiscountPercent(''), 35);
  assert.strictEqual(comboDiscountedAmount(180, 0), 180);
  const quote = quoteComboCharge([[plan({ amount: 15 })], [plan({ amount: 15 })]], null, 0);
  assert.strictEqual(quote.discountPercent, 0);
  assert.strictEqual(quote.listAmountUsd, 30);
  assert.strictEqual(quote.chargeAmountUsd, 30);
});

run('Evendeals is ignored and 35% comes off the catalogue price', () => {
  const paper = plan({
    amount: 130,
    effectiveAmount: 91,
    displayAmount: 68.84,
    displayCurrency: 'GBP',
    fxApplied: true,
  });
  const quote = quoteComboCharge([[paper], [{ ...paper }]], null);
  assert.strictEqual(quote.listAmountUsd, 260);
  assert.strictEqual(quote.chargeAmountUsd, 169);
  assert.strictEqual(quote.listAmount, 260);
  assert.strictEqual(quote.chargeAmount, 169);
  assert.strictEqual(quote.chargeCurrency, 'USD');
  assert.strictEqual(quote.presentmentAmount, 127.84);
  assert.strictEqual(quote.presentmentCurrency, 'GBP');
});

run('courses without sessions sum their default prices', () => {
  const quote = quoteComboCharge([
    [plan({ amount: 100, isDefault: true }), plan({ amount: 140, isDefault: false, sessionTitle: 'Annual' })],
    [plan({ amount: 80 })],
  ], { month: 12, year: 2026 });
  assert.strictEqual(quote.listAmountUsd, 180);
  assert.strictEqual(quote.chargeAmountUsd, 117);
  assert.strictEqual(quote.discountPercent, 35);
  assert.strictEqual(quote.sessionTitle, null);
});

run('session prices are summed for the sitting the student picks', () => {
  const december = plan({
    amount: 100,
    sessionMonth: 12,
    sessionYear: 2026,
    sessionTitle: 'December 2026 session',
    isDefault: true,
  });
  const march = plan({
    amount: 80,
    sessionMonth: 3,
    sessionYear: 2027,
    sessionTitle: 'March 2027 session',
    isDefault: false,
  });
  const open = plan({ amount: 50, sessionTitle: 'On demand' });
  const quote = quoteComboCharge([[december, march], [open]], { month: 3, year: 2027 });
  assert.strictEqual(quote.listAmountUsd, 130);
  assert.strictEqual(quote.chargeAmountUsd, 84.5);
  assert.strictEqual(quote.sessionTitle, 'March 2027 session');
  assert.deepStrictEqual(
    sharedComboSessions([[december, march], [open]]).map(item => item.month),
    [12, 3],
  );
});

run('session titles without month/year still count as sittings', () => {
  const quote = quoteComboCharge([
    [
      plan({ amount: 220, sessionTitle: 'December 2026 session' }),
      plan({ amount: 250, sessionTitle: 'March 2027 session' }),
    ],
    [
      plan({ amount: 220, sessionTitle: 'December 2026 session' }),
      plan({ amount: 260, sessionTitle: 'March 2027 session' }),
    ],
  ], { month: 3, year: 2027 });
  assert.strictEqual(quote.listAmountUsd, 510);
  assert.strictEqual(quote.chargeAmountUsd, 331.5);
});

run('only sittings shared by every session course are offered', () => {
  const sessions = sharedComboSessions([
    [
      plan({ amount: 1, sessionMonth: 12, sessionYear: 2026, sessionTitle: 'December 2026 session' }),
      plan({ amount: 1, sessionMonth: 3, sessionYear: 2027, sessionTitle: 'March 2027 session' }),
    ],
    [
      plan({ amount: 1, sessionMonth: 3, sessionYear: 2027, sessionTitle: 'March 2027 session' }),
    ],
  ]);
  assert.deepStrictEqual(sessions.map(item => `${item.month}-${item.year}`), ['3-2027']);
});

run('an unknown sitting falls back to the earliest shared session', () => {
  const quote = quoteComboCharge([
    [plan({ amount: 40, sessionMonth: 12, sessionYear: 2026, sessionTitle: 'December 2026 session' })],
    [plan({ amount: 40, sessionMonth: 12, sessionYear: 2026, sessionTitle: 'December 2026 session' })],
  ], { month: 6, year: 2027 });
  assert.strictEqual(quote.sessionTitle, 'December 2026 session');
  assert.strictEqual(quote.chargeAmountUsd, 52);
});

run('missing sitting picks the earliest shared session automatically', () => {
  const quote = quoteComboCharge([
    [
      plan({ amount: 100, sessionMonth: 12, sessionYear: 2026, sessionTitle: 'December 2026 session', isDefault: true }),
      plan({ amount: 80, sessionMonth: 3, sessionYear: 2027, sessionTitle: 'March 2027 session' }),
    ],
    [plan({ amount: 50 })],
  ], null);
  assert.strictEqual(quote.sessionTitle, 'December 2026 session');
  assert.strictEqual(quote.listAmountUsd, 150);
});

run('fewer than two courses is rejected', () => {
  assert.throws(
    () => quoteComboCharge([[plan({ amount: 40 })]], null),
    (err: unknown) => err instanceof ComboBundlePriceError,
  );
});

run('a notes pack prices one paper at the published amount', () => {
  const quote = quoteComboCharge([[plan({ amount: 40 })]], null, 0, 1);
  assert.strictEqual(quote.listAmountUsd, 40);
  assert.strictEqual(quote.chargeAmountUsd, 40);
  assert.strictEqual(quote.discountPercent, 0);
});

run('an ACCA course combo discounts the Evendeals total by how many courses are selected', () => {
  const paper = plan({
    amount: 130,
    effectiveAmount: 100,
    displayAmount: 80,
    displayCurrency: 'GBP',
    fxApplied: true,
  });
  const one = quoteComboCharge([[paper]], null, 35, 1, { evendealsBase: true });
  assert.strictEqual(one.listAmountUsd, 100);
  assert.strictEqual(one.chargeAmountUsd, 100);
  assert.strictEqual(one.discountPercent, 0);
  assert.strictEqual(one.presentmentAmount, 80);

  const two = quoteComboCharge([[paper], [paper]], null, 35, 1, { evendealsBase: true });
  assert.strictEqual(two.listAmountUsd, 200);
  assert.strictEqual(two.chargeAmountUsd, 180);
  assert.strictEqual(two.discountPercent, 10);
  assert.strictEqual(two.presentmentAmount, 144);
  assert.strictEqual(two.presentmentCurrency, 'GBP');
  assert.strictEqual(two.lines.length, 2);
  assert.deepStrictEqual(two.lines.map((line) => line.listAmountUsd), [100, 100]);
  const lineTotal = two.lines.reduce((sum, line) => sum + line.listAmountUsd, 0);
  assert.ok(Math.abs(lineTotal - two.listAmountUsd) < 0.001);

  const three = quoteComboCharge([[paper], [paper], [paper]], null, 35, 1, { evendealsBase: true });
  assert.strictEqual(three.chargeAmountUsd, 255);
  assert.strictEqual(three.discountPercent, 15);

  const four = quoteComboCharge([[paper], [paper], [paper], [paper]], null, 35, 1, { evendealsBase: true });
  assert.strictEqual(four.listAmountUsd, 400);
  assert.strictEqual(four.chargeAmountUsd, 340);
  assert.strictEqual(four.discountPercent, 15);
});

run('a notes pack charges each paper offer and keeps the catalogue as the list', () => {
  const quote = quoteComboCharge([
    [plan({ amount: 12, effectiveAmount: 9.6 })],
    [plan({ amount: 12, effectiveAmount: 9.6 })],
  ], null, 0, 1, { chargeSellingPrice: true });
  assert.strictEqual(quote.listAmountUsd, 24);
  assert.strictEqual(quote.chargeAmountUsd, 19.2);
  assert.strictEqual(quote.discountPercent, 20);
  assert.deepStrictEqual(quote.lines.map((line) => line.listAmountUsd), [12, 12]);
  assert.strictEqual(quote.lines.reduce((sum, line) => sum + line.listAmountUsd, 0), 24);
});

run('paper list amounts add up to the quoted list total', () => {
  assert.deepStrictEqual(paperListAmounts([10.004, 10.004, 10.004], 30.01), [10, 10, 10.01]);
  const items = comboQuoteItems(
    [
      { zenlerCourseId: '12918', title: 'ACCA BT' },
      { zenlerCourseId: '12919', title: 'ACCA MA' },
    ],
    [
      { planName: 'March 2027 session', listAmount: 100 },
      { planName: 'March 2027 session', listAmount: 100 },
    ],
  );
  assert.strictEqual(items.reduce((sum, item) => sum + item.listAmount, 0), 200);
  assert.deepStrictEqual(items.map((item) => item.zenlerCourseId), ['12918', '12919']);
});

run('each selected course is listed at the price that went into the total', () => {
  const quote = quoteComboCharge([
    [
      plan({ amount: 149, sessionTitle: 'Six Months Access', coursePriceId: 11, zenlerCourseId: '157180', courseName: ' CIMA BA2 ', isDefault: true }),
      plan({ amount: 200, sessionTitle: '1 Year Access', zenlerCourseId: '157180', courseName: ' CIMA BA2 ', isDefault: false }),
    ],
    // Evendeals lowers effectiveAmount. The line still shows the catalogue price.
    [plan({ amount: 149, effectiveAmount: 75, sessionTitle: 'Six Months Access', zenlerCourseId: '137233', courseName: 'CIMA BA3' })],
  ], null);
  assert.deepStrictEqual(quote.lines, [
    { zenlerCourseId: '157180', courseName: 'CIMA BA2', planTitle: 'Six Months Access', listAmountUsd: 149, coursePriceId: 11 },
    { zenlerCourseId: '137233', courseName: 'CIMA BA3', planTitle: 'Six Months Access', listAmountUsd: 149, coursePriceId: null },
  ]);
  assert.strictEqual(quote.lines.reduce((sum, line) => sum + line.listAmountUsd, 0), quote.listAmountUsd);
  assert.strictEqual(quote.chargeAmountUsd, 193.7);
});

run('a line without a course name is still listed with its price', () => {
  const quote = quoteComboCharge([[plan({ amount: 40 })], [plan({ amount: 60 })]], null);
  assert.deepStrictEqual(quote.lines.map(line => [line.courseName, line.listAmountUsd]), [[null, 40], [null, 60]]);
});

console.log('comboBundlePrice tests passed');
