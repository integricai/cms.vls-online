import assert from 'assert';
import {
  dayLabel,
  groupSalesForReport,
  monthLabel,
  previousGroupKey,
  reportBoundsLabel,
  reportPreviousBounds,
  type GroupableSale,
} from '../../shared/salesReportGroups';

function sale(overrides: Partial<GroupableSale>): GroupableSale {
  return {
    id: 1,
    soldAt: '2026-12-24T10:00:00Z',
    courseId: 10,
    courseName: 'ACCA FM',
    paymentReason: null,
    amount: 100,
    currency: 'USD',
    processorFee: 3,
    netAmount: 97,
    settlementCurrency: 'USD',
    paymentStatus: 'Paid',
    ...overrides,
  };
}

const rows: GroupableSale[] = [
  sale({ id: 1 }),
  sale({ id: 2, soldAt: '2026-12-24T23:30:00Z' }), // 23:30 UTC is still 24 Dec in London in winter
  sale({ id: 3, soldAt: '2026-11-03T09:00:00Z', courseId: 20, courseName: 'CIMA E1', amount: 50, processorFee: null, netAmount: null, settlementCurrency: null }),
  sale({ id: 4, paymentStatus: 'Refunded' }),
  sale({ id: 5, courseId: null, courseName: null, amount: 200, currency: 'GBP', processorFee: 5, netAmount: 195, settlementCurrency: 'GBP' }),
];
const rates = { GBP: 0.8 };

// Day: newest first, refunds left out, London days
const byDay = groupSalesForReport(rows, 'day', rates);
assert.deepStrictEqual(byDay.map(g => [g.key, g.count]), [['2026-12-24', 3], ['2026-11-03', 1]]);
assert.strictEqual(byDay[0].label, '24 Dec 2026');
assert.strictEqual(byDay[0].grossUsd, 450); // 100 + 100 + 200 GBP / 0.8
assert.strictEqual(byDay[0].feeUsd, 12.25);
assert.strictEqual(byDay[0].netUsd, 437.75);
assert.deepStrictEqual(byDay[0].sales.map(s => s.id), [1, 2, 5]);

// Month
const byMonth = groupSalesForReport(rows, 'month', rates);
assert.deepStrictEqual(byMonth.map(g => [g.label, g.count]), [['December 2026', 3], ['November 2026', 1]]);

// Course: highest gross first, payment orders grouped together
const byCourse = groupSalesForReport(rows, 'course', rates);
assert.deepStrictEqual(byCourse.map(g => [g.key, g.label, g.count]), [
  ['none', 'Payment orders (no course)', 1],
  ['10', 'ACCA FM', 2],
  ['20', 'CIMA E1', 1],
]);
assert.strictEqual(byCourse[2].feeUsd, 0);

// Missing dollar rate is reported, not guessed
const noRate = groupSalesForReport([sale({ currency: 'ZAR', settlementCurrency: 'USD' })], 'day', {});
assert.deepStrictEqual(noRate[0].missingCurrencies, ['ZAR']);
assert.strictEqual(noRate[0].grossUsd, 0);

assert.strictEqual(dayLabel('2026-01-05'), '5 Jan 2026');
assert.strictEqual(monthLabel('2026-09'), 'September 2026');

console.log('salesReportGroups tests passed');

// Month split by course: one row per course in each month, picked courses with no sales show as 0
const split = groupSalesForReport(rows, 'month', rates, {
  splitByCourse: true,
  includeCourses: [{ key: '10', label: 'ACCA FM' }, { key: '20', label: 'CIMA E1' }, { key: '30', label: 'ACCA SBR' }],
});
assert.deepStrictEqual(split.map(g => [g.periodLabel, g.courseLabel, g.count]), [
  ['December 2026', 'Payment orders (no course)', 1],
  ['December 2026', 'ACCA FM', 2],
  ['December 2026', 'ACCA SBR', 0],
  ['December 2026', 'CIMA E1', 0],
  ['November 2026', 'CIMA E1', 1],
  ['November 2026', 'ACCA FM', 0],
  ['November 2026', 'ACCA SBR', 0],
]);
assert.strictEqual(split[1].key, '2026-12|10');
assert.strictEqual(split[1].label, 'December 2026 · ACCA FM');
assert.deepStrictEqual(split[1].sales.map(s => s.id), [1, 2]);

// Course grouping lists every picked course, even with no sales
const picked = groupSalesForReport(rows, 'course', rates, { includeCourses: [{ key: '30', label: 'ACCA SBR' }] });
assert.deepStrictEqual(picked.map(g => [g.label, g.count])[picked.length - 1], ['ACCA SBR', 0]);

// Without splitByCourse, months stay one row each
assert.strictEqual(groupSalesForReport(rows, 'month', rates).length, 2);

// Comparison period
assert.deepStrictEqual(reportPreviousBounds('2026-12-01', '2026-12-29'), { start: '2026-11-01', end: '2026-11-29' });
assert.deepStrictEqual(reportPreviousBounds('2026-12-01', '2026-12-31'), { start: '2026-11-01', end: '2026-11-30' });
assert.deepStrictEqual(reportPreviousBounds('2026-12-29', '2026-12-29'), { start: '2026-12-28', end: '2026-12-28' });
assert.deepStrictEqual(reportPreviousBounds('2026-12-28', '2026-12-29'), { start: '2026-12-21', end: '2026-12-22' });
assert.deepStrictEqual(reportPreviousBounds('2026-01-01', '2026-12-29'), { start: '2025-01-01', end: '2025-12-29' });
assert.deepStrictEqual(reportPreviousBounds('2026-10-01', '2026-12-29'), { start: '2026-07-03', end: '2026-09-30' });
assert.strictEqual(reportPreviousBounds('', ''), null, 'All time has no comparison');
assert.strictEqual(reportBoundsLabel({ start: '2026-11-01', end: '2026-11-29' }), '1 Nov 2026 – 29 Nov 2026');

// Matching rows
const dec = { start: '2026-12-01', end: '2026-12-31' };
const nov = { start: '2026-11-01', end: '2026-11-30' };
assert.strictEqual(previousGroupKey('30', 'course', dec, nov), '30');
assert.strictEqual(previousGroupKey('2026-12-05', 'day', dec, nov), '2026-11-05');
assert.strictEqual(previousGroupKey('2026-12-31', 'day', dec, nov), null, 'no 31 Nov');
assert.strictEqual(previousGroupKey('2026-12-05|30', 'day', dec, nov), '2026-11-05|30');
assert.strictEqual(previousGroupKey('2026-12', 'month', dec, nov), '2026-11');
assert.strictEqual(previousGroupKey('2026-01|none', 'month', { start: '2026-01-01', end: '2026-03-31' }, { start: '2025-10-01', end: '2025-12-31' }), '2025-10|none');

console.log('salesReportGroups comparison tests passed');
