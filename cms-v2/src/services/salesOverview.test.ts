import assert from 'assert';
import {
  buildSalesOverview,
  overviewPeriod,
  periodBuckets,
  periodDays,
  previousPeriod,
  type OverviewSale,
} from '../../shared/salesOverview';

// Periods
assert.deepStrictEqual(overviewPeriod('this_month', '2026-12-24'), { start: '2026-12-01', end: '2026-12-24' });
assert.deepStrictEqual(overviewPeriod('last_month', '2026-12-24'), { start: '2026-11-01', end: '2026-11-30' });
assert.deepStrictEqual(overviewPeriod('last_7_days', '2026-12-24'), { start: '2026-12-18', end: '2026-12-24' });
assert.deepStrictEqual(overviewPeriod('this_year', '2026-12-24'), { start: '2026-01-01', end: '2026-12-24' });
assert.deepStrictEqual(overviewPeriod('custom', '2026-12-24', { start: '2026-10-05', end: '2026-10-09' }), { start: '2026-10-05', end: '2026-10-09' });
assert.deepStrictEqual(overviewPeriod('custom', '2026-12-24', { start: '2026-10-09', end: '2026-10-05' }), { start: '2026-12-01', end: '2026-12-24' });

assert.deepStrictEqual(previousPeriod('this_month', { start: '2026-12-01', end: '2026-12-24' }), {
  start: '2026-11-01', end: '2026-11-24', label: 'the same days last month',
});
assert.deepStrictEqual(previousPeriod('last_month', { start: '2026-11-01', end: '2026-11-30' }), {
  start: '2026-10-01', end: '2026-10-31', label: 'the month before',
});
assert.deepStrictEqual(previousPeriod('last_7_days', { start: '2026-12-18', end: '2026-12-24' }), {
  start: '2026-12-11', end: '2026-12-17', label: 'the 7 days before',
});
assert.deepStrictEqual(previousPeriod('today', { start: '2026-12-24', end: '2026-12-24' }), {
  start: '2026-12-23', end: '2026-12-23', label: 'yesterday',
});
assert.deepStrictEqual(overviewPeriod('yesterday', '2026-12-01'), { start: '2026-11-30', end: '2026-11-30' });
assert.deepStrictEqual(previousPeriod('yesterday', { start: '2026-11-30', end: '2026-11-30' }), {
  start: '2026-11-29', end: '2026-11-29', label: 'the day before',
});

// Buckets: days up to a month, weeks up to four months, months beyond.
assert.strictEqual(periodDays({ start: '2026-12-01', end: '2026-12-24' }), 24);
assert.strictEqual(periodBuckets({ start: '2026-12-01', end: '2026-12-24' }).length, 24);
const weeks = periodBuckets({ start: '2026-10-01', end: '2026-11-15' });
assert.strictEqual(weeks.length, 7);
assert.deepStrictEqual(weeks[6], { start: '2026-11-12', end: '2026-11-15', label: '12 Nov' });
const months = periodBuckets({ start: '2026-01-01', end: '2026-12-24' });
assert.strictEqual(months.length, 12);
assert.deepStrictEqual(months[11], { start: '2026-12-01', end: '2026-12-24', label: 'Dec' });

// Figures
function sale(id: number, soldAt: string, amount: number, extra: Partial<OverviewSale> = {}): OverviewSale {
  return {
    id,
    soldAt,
    amount,
    currency: 'USD',
    netAmount: null,
    settlementCurrency: null,
    paymentStatus: 'Paid',
    countryCode: 'PK',
    category: 'Course',
    courseName: 'ACCA Course Bundle',
    ...extra,
  };
}

const period = { start: '2026-12-01', end: '2026-12-24' };
const previous = previousPeriod('this_month', period);
const overview = buildSalesOverview({
  range: 'this_month',
  period,
  previous,
  rates: { GBP: 0.8 },
  newStudentsByDay: { '2026-12-02': 2, '2026-11-05': 1, '2026-11-30': 9 },
  abandoned: { started: 20, notPaid: 8, reminded: 6, recovered: 2 },
  sales: [
    sale(1, '2026-12-02T10:00:00Z', 300, { netAmount: 290, settlementCurrency: 'USD' }),
    sale(2, '2026-12-03T10:00:00Z', 80, { currency: 'GBP', countryCode: 'GB', courseName: 'CIMA Courses Combo Pack' }),
    sale(3, '2026-12-04T10:00:00Z', 200, { paymentStatus: 'Refunded', netAmount: 190, settlementCurrency: 'USD' }),
    sale(4, '2026-12-05T10:00:00Z', 50, { currency: 'ZAR' }),
    sale(5, '2026-12-06T10:00:00Z', 100, { courseName: 'Payment Order', category: 'Payment Order' }),
    sale(6, '2026-11-02T10:00:00Z', 1000),
    // Same days last month ends on 24 Nov, so this one is in neither period.
    sale(7, '2026-11-28T10:00:00Z', 5000),
    // London date: 23:30 UTC on 30 Nov is still 30 Nov in London (GMT), outside December.
    sale(8, '2026-11-30T23:30:00Z', 777),
  ],
});

const byId = Object.fromEntries(overview.kpis.map(item => [item.id, item]));
assert.strictEqual(byId.gross.value, 700, 'gross counts refunded sales, converts GBP and skips currencies with no rate');
assert.strictEqual(byId.refunds.value, 200);
assert.strictEqual(byId.net.value, 290 + 100 + 100, 'net uses the Stripe net when known and the amount paid otherwise');
assert.strictEqual(byId.orders.value, 3);
assert.strictEqual(byId.average.value, Math.round(((700 - 200) / 3) * 100) / 100);
assert.strictEqual(byId.gross.previous, 1000);
assert.strictEqual(byId.gross.changePercent, -30);
assert.strictEqual(byId.new_students.value, 2);
assert.strictEqual(byId.new_students.previous, 1);
assert.strictEqual(byId.refunds.upIsGood, false);
assert.deepStrictEqual(overview.missingCurrencies, ['ZAR']);

assert.deepStrictEqual(overview.waterfall, {
  gross: 700, refunds: 200, fees: 10, net: 490,
  previous: { gross: 1000, refunds: 0, fees: 0, net: 1000 },
});
assert.strictEqual(overview.chart.length, 24);
assert.strictEqual(overview.chart[1].gross, 300);
assert.strictEqual(overview.chart[1].previousGross, 1000, '2 Nov lines up with 2 Dec');

assert.deepStrictEqual(overview.products.map(item => item.name), ['ACCA Course Bundle', 'CIMA Courses Combo Pack', 'Payment orders']);
assert.deepStrictEqual(overview.countries.map(item => [item.code, item.share]), [['PK', 80], ['GB', 20]]);
assert.deepStrictEqual(
  overview.products.map(item => [item.previousRevenue, item.previousOrders]),
  [[1000, 1], [0, 0], [0, 0]],
  'each product carries its figures from the comparison period',
);
assert.deepStrictEqual(overview.countries.map(item => item.previousRevenue), [1000, 0]);
assert.deepStrictEqual(overview.categories.map(item => [item.category, item.previousRevenue, item.previousOrders]), [
  ['Course', 1000, 1],
  ['Payment Order', 0, 0],
]);

assert.strictEqual(overview.alerts[0].tone, 'down');
assert.strictEqual(overview.alerts[0].title, 'This month down 50%');
assert.ok(overview.alerts[0].body.startsWith('on the same days last month ($500 against $1,000).'));
assert.ok(overview.alerts[0].body.includes('Mostly fewer ACCA Course Bundle sales.'));
assert.strictEqual(overview.alerts[1].tone, 'warn');
assert.strictEqual(overview.alerts[1].title, '8 checkouts not paid');
assert.strictEqual(overview.alerts.length, 2, 'top product note needs at least 3 orders');

console.log('salesOverview tests passed');
