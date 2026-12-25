import assert from 'assert';
import {
  addCrossCurrencyEarnings,
  addIsoDays,
  dashboardRangeBounds,
  percentChange,
  foldTotalsToUsd,
  amountInUsd,
  formatDisplayDateTime,
  formatLocalPrice,
  formatPlainAmount,
  formatUsdPlainAmount,
  matchesSaleReportQuery,
  formatVaultPrice,
  sumAmountsInUsd,
  pickDashboardCurrency,
  saleAddonLabels,
  saleAmountExportLabel,
  saleAmountParts,
  saleCourseExportLabel,
  saleListSessionLabel,
  saleSessionLabel,
  salesPresetBounds,
  shiftMonth,
} from '../../shared/salesFormat';
import {
  cataloguePlanReachesSessionEnd,
  parseSessionLabel,
  sessionAccessDayCount,
  sessionAccessEndsAt,
  sessionSaleLabel,
  sessionUnenrollDelayMs,
} from '../../shared/sessionAccess';

function run(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

console.log('salesFormat tests');

run('adds days across a month boundary', () => {
  assert.strictEqual(addIsoDays('2026-10-30', 3), '2026-11-02');
});

run('clamps the same day last month to the shorter month', () => {
  assert.strictEqual(shiftMonth('2026-03-31', -1), '2026-02-28');
});

run('this month runs from the first through today', () => {
  assert.deepStrictEqual(dashboardRangeBounds('this_month', '2026-10-25'), {
    start: '2026-10-01',
    end: '2026-10-25',
  });
});

run('last month is the full previous month', () => {
  assert.deepStrictEqual(dashboardRangeBounds('last_month', '2026-10-25'), {
    start: '2026-09-01',
    end: '2026-09-30',
  });
});

run('percent change is null when the earlier period was empty', () => {
  assert.strictEqual(percentChange(10, 0), null);
  assert.strictEqual(percentChange(0, 0), 0);
  assert.strictEqual(percentChange(110, 100), 10);
});

run('adds a foreign settlement onto the currency Stripe actually paid', () => {
  const rows = addCrossCurrencyEarnings(
    [
      { date: '2026-10-28', currency: 'usd', count: 2, gross: 157.5, earnings: 151.93 },
      { date: '2026-10-28', currency: 'SAR', count: 1, gross: 335.25, earnings: 0 },
    ],
    [{ date: '2026-10-28', currency: 'usd', earnings: 84.44 }],
  );
  const dollars = rows.find(row => row.currency === 'USD' && row.date === '2026-10-28');
  const riyals = rows.find(row => row.currency === 'SAR');
  assert.strictEqual(dollars?.earnings, 236.37);
  assert.strictEqual(dollars?.gross, 157.5);
  assert.strictEqual(riyals?.earnings, 0);
  assert.strictEqual(riyals?.count, 1);
});

run('keeps earnings for a settlement currency that had no sale of its own', () => {
  const rows = addCrossCurrencyEarnings(
    [{ date: '2026-10-28', currency: 'EUR', count: 1, gross: 62.82, earnings: 0 }],
    [{ date: '2026-10-28', currency: 'USD', earnings: 66.45 }],
  );
  const dollars = rows.find(row => row.currency === 'USD');
  assert.deepStrictEqual(dollars, {
    date: '2026-10-28',
    currency: 'USD',
    count: 0,
    gross: 0,
    earnings: 66.45,
  });
});

run('picks the currency with the most sales, not the largest nominal total', () => {
  const rows = [
    { currency: 'TRY', count: 2, date: '2026-10-20' },
    { currency: 'USD', count: 19, date: '2026-10-20' },
  ];
  assert.strictEqual(pickDashboardCurrency(rows, '2026-10-01', '2026-10-25'), 'USD');
});

run('sales presets use Monday weeks and inclusive recent months', () => {
  assert.deepStrictEqual(salesPresetBounds('today', '2026-10-31'), {
    start: '2026-10-31',
    end: '2026-10-31',
  });
  assert.deepStrictEqual(salesPresetBounds('yesterday', '2026-10-31'), {
    start: '2026-10-30',
    end: '2026-10-30',
  });
  assert.deepStrictEqual(salesPresetBounds('this_week', '2026-10-31'), {
    start: '2026-10-26',
    end: '2026-10-31',
  });
  assert.deepStrictEqual(salesPresetBounds('last_week', '2026-10-31'), {
    start: '2026-10-19',
    end: '2026-10-25',
  });
  assert.deepStrictEqual(salesPresetBounds('this_month', '2026-10-31'), {
    start: '2026-10-01',
    end: '2026-10-31',
  });
  assert.deepStrictEqual(salesPresetBounds('last_month', '2026-10-31'), {
    start: '2026-09-01',
    end: '2026-09-30',
  });
  assert.deepStrictEqual(salesPresetBounds('last_3_months', '2026-10-31'), {
    start: '2026-08-01',
    end: '2026-10-31',
  });
  assert.deepStrictEqual(salesPresetBounds('last_6_months', '2026-10-31'), {
    start: '2026-05-01',
    end: '2026-10-31',
  });
  assert.deepStrictEqual(salesPresetBounds('last_year', '2026-10-31'), {
    start: '2025-01-01',
    end: '2025-12-31',
  });
  assert.deepStrictEqual(salesPresetBounds('this_year', '2026-10-31'), {
    start: '2026-01-01',
    end: '2026-10-31',
  });
  assert.strictEqual(salesPresetBounds('all_time', '2026-10-31'), null);
});

run('a Monday starts a new week and a Sunday closes the current one', () => {
  assert.deepStrictEqual(salesPresetBounds('this_week', '2026-11-02'), {
    start: '2026-11-02',
    end: '2026-11-02',
  });
  assert.deepStrictEqual(salesPresetBounds('last_week', '2026-11-02'), {
    start: '2026-10-26',
    end: '2026-11-01',
  });
  assert.deepStrictEqual(salesPresetBounds('this_week', '2026-11-01'), {
    start: '2026-10-26',
    end: '2026-11-01',
  });
});

run('foreign gross amounts convert into the dollar total', () => {
  assert.strictEqual(amountInUsd(375, 'SAR', { SAR: 3.75 }), 100);
  assert.strictEqual(amountInUsd(80, 'EUR', { EUR: 0.8 }), 100);
  assert.deepStrictEqual(sumAmountsInUsd([
    { amount: 50, currency: 'USD' },
    { amount: 375, currency: 'SAR' },
    { amount: 80, currency: 'EUR' },
  ], { SAR: 3.75, EUR: 0.8 }), {
    usd: 250,
    missingCurrencies: [],
  });
});

run('a currency with no rate is named and left out of the dollar total', () => {
  assert.strictEqual(amountInUsd(10, 'SAR', null), null);
  assert.deepStrictEqual(sumAmountsInUsd([
    { amount: 20, currency: 'USD' },
    { amount: 10, currency: 'SAR' },
  ], null), {
    usd: 20,
    missingCurrencies: ['SAR'],
  });
});

run('a report query matches email, course, country, or session', () => {
  const fields = ['student@gmail.com', 'ACCA FR', 'Oman', 'OM', '6 months · valid to 28 Apr 2027'];
  assert.strictEqual(matchesSaleReportQuery('', fields), true);
  assert.strictEqual(matchesSaleReportQuery('  GMAIL ', fields), true);
  assert.strictEqual(matchesSaleReportQuery('acca', fields), true);
  assert.strictEqual(matchesSaleReportQuery('oman', fields), true);
  assert.strictEqual(matchesSaleReportQuery('om', fields), true);
  assert.strictEqual(matchesSaleReportQuery('apr 2027', fields), true);
  assert.strictEqual(matchesSaleReportQuery('belgium', fields), false);
});

run('sold at shows the London date and time', () => {
  assert.strictEqual(formatDisplayDateTime('2026-11-22T14:32:00.000Z'), '22 Nov 2026, 14:32');
  assert.strictEqual(formatDisplayDateTime(null), '—');
  assert.strictEqual(formatDisplayDateTime('not-a-date'), '—');
});

run('plain export amounts keep two decimals and drop the currency sign', () => {
  assert.strictEqual(formatPlainAmount(243.7), '243.70');
  assert.strictEqual(formatPlainAmount(0), '0.00');
  assert.strictEqual(formatPlainAmount(null), '');
});

run('folds a pound day into the dollar total', () => {
  const rows = foldTotalsToUsd(
    [
      { date: '2026-10-28', currency: 'USD', count: 2, gross: 200, earnings: 190 },
      { date: '2026-10-28', currency: 'GBP', count: 1, gross: 80, earnings: 76 },
    ],
    { GBP: 0.8 },
  );
  assert.deepStrictEqual(rows, [{
    date: '2026-10-28',
    currency: 'USD',
    count: 3,
    gross: 300,
    earnings: 285,
  }]);
});

run('shows the local price and the dollar charge together', () => {
  assert.strictEqual(formatVaultPrice({
    amount: 61,
    currency: 'USD',
    presentmentAmount: 48.82,
    presentmentCurrency: 'GBP',
  }), '£48.82 (US$61.00)');
  assert.strictEqual(formatVaultPrice({ amount: 61, currency: 'USD' }), 'US$61.00');
});

run('sales export keeps the local symbol and a plain dollar amount', () => {
  const gbp = {
    amount: 61,
    currency: 'USD',
    presentmentAmount: 48.82,
    presentmentCurrency: 'GBP',
  };
  assert.strictEqual(formatLocalPrice(gbp), '£48.82');
  assert.strictEqual(formatUsdPlainAmount(gbp.amount, gbp.currency), '61.00');
  assert.strictEqual(formatLocalPrice({ amount: 61, currency: 'USD' }), 'US$61.00');
  assert.strictEqual(formatUsdPlainAmount(1.85, 'usd'), '1.85');
  assert.strictEqual(formatUsdPlainAmount(1.85, 'EUR'), '');
  assert.strictEqual(formatUsdPlainAmount(null, 'USD'), '');
});

run('a payment order session is the reason the form was created', () => {
  assert.strictEqual(
    saleListSessionLabel(null, null, 'Student failed exams and requested a resit'),
    'Student failed exams and requested a resit',
  );
  assert.strictEqual(saleListSessionLabel(null, null, '  '), '—');
  assert.strictEqual(
    saleListSessionLabel(180, '2027-04-25T12:00:00.000Z', null),
    '6 months',
  );
  assert.strictEqual(saleListSessionLabel(null, null, null, 6, 2027), 'June 27');
});

run('a subscription sale shows only its access length', () => {
  assert.strictEqual(saleSessionLabel(180, '2027-04-25T12:00:00.000Z'), '6 months');
  assert.strictEqual(saleSessionLabel(120, '2027-02-25T12:00:00.000Z'), '4 months');
  assert.strictEqual(saleSessionLabel(30, null), '1 month');
  assert.strictEqual(saleSessionLabel(220, null), '7 months');
  assert.strictEqual(saleSessionLabel(365, null), '1 year');
  assert.strictEqual(saleSessionLabel(730, null), '2 years');
  assert.strictEqual(saleSessionLabel(1825, null), '5 years');
});

run('a course sale names a book and the upsell course by name', () => {
  assert.deepStrictEqual(saleAddonLabels({ category: 'Course' }), []);
  assert.deepStrictEqual(saleAddonLabels({ category: 'Course', boughtBook: true }), ['Book']);
  assert.deepStrictEqual(
    saleAddonLabels({ category: 'Course', upsellCourseNames: ['MS Excel for Finance Professionals'] }),
    ['MS Excel for Finance Professionals'],
  );
  assert.deepStrictEqual(
    saleAddonLabels({
      category: 'Notes',
      boughtBook: true,
      upsellCourseNames: ['MS Excel for Finance Professionals', '  ', 'MS Excel for Finance Professionals'],
    }),
    ['Book', 'MS Excel for Finance Professionals'],
  );
  assert.deepStrictEqual(saleAddonLabels({ category: 'BPP Book', boughtBook: true }), []);
  assert.strictEqual(saleCourseExportLabel('MA2', { category: 'Course' }), 'MA2');
  assert.strictEqual(
    saleCourseExportLabel('MA2', {
      category: 'Course',
      boughtBook: true,
      upsellCourseNames: ['MS Excel for Finance Professionals'],
    }),
    'MA2 (Book, MS Excel for Finance Professionals)',
  );
  assert.deepStrictEqual(
    saleAddonLabels({
      category: 'Course',
      bookNames: ['FA2 Course Book'],
      upsellCourseNames: ['Financial Modelling in MS Excel'],
    }),
    ['FA2 Course Book', 'Financial Modelling in MS Excel'],
  );
});

run('amount paid splits the course and the add-ons', () => {
  assert.deepStrictEqual(saleAmountParts([]), []);
  assert.deepStrictEqual(saleAmountParts([{ kind: 'course', name: 'MA2', amount: 80 }]), []);
  assert.deepStrictEqual(
    saleAmountParts([
      { kind: 'course', name: 'DipIFR', amount: 59.6 },
      { kind: 'upsell', name: 'Financial Modelling in MS Excel', amount: 16 },
    ]),
    [
      { label: 'Course', amount: 59.6 },
      { label: 'Financial Modelling in MS Excel', amount: 16 },
    ],
  );
  assert.strictEqual(
    saleAmountExportLabel('75.60', [
      { kind: 'course', name: 'DipIFR', amount: 59.6 },
      { kind: 'upsell', name: 'Financial Modelling in MS Excel', amount: 16 },
    ]),
    '75.60 (Course 59.60, Financial Modelling in MS Excel 16.00)',
  );
});

run('exam sitting label is the month and year', () => {
  assert.strictEqual(sessionSaleLabel(12, 2026), 'Dec 2026');
  assert.strictEqual(sessionSaleLabel(3, 2027), 'March 2027');
  assert.strictEqual(
    saleSessionLabel(90, '2026-12-15T23:59:59.999Z', 12, 2026),
    'December 26',
  );
  assert.strictEqual(saleSessionLabel(120, null, 3, 2027), 'March 27');
  assert.strictEqual(saleSessionLabel(120, null, 6, 2027), 'June 27');
});

run('a stored plan name can name the sitting', () => {
  assert.deepStrictEqual(parseSessionLabel('December 2026 session'), { month: 12, year: 2026 });
  assert.deepStrictEqual(parseSessionLabel('Dec 2026'), { month: 12, year: 2026 });
  assert.deepStrictEqual(parseSessionLabel('March 2027'), { month: 3, year: 2027 });
  assert.strictEqual(parseSessionLabel('Three months'), null);
  assert.strictEqual(parseSessionLabel('12 months access – launch offer May 2025'), null);
});

run('access runs from the purchase date to the 15th', () => {
  const sold = new Date('2026-10-30T12:00:00.000Z');
  assert.strictEqual(sessionAccessDayCount(sold, 12, 2026), 46);
  assert.strictEqual(sessionAccessEndsAt(12, 2026).toISOString(), '2026-12-15T23:59:59.999Z');
  assert.strictEqual(sessionAccessEndsAt(3, 2027).toISOString(), '2027-03-15T23:59:59.999Z');
  assert.strictEqual(sessionAccessEndsAt(9, 2026).toISOString(), '2026-09-15T22:59:59.999Z');
  const onTheFifteenth = new Date('2026-12-15T12:00:00.000Z');
  assert.strictEqual(sessionAccessDayCount(onTheFifteenth, 12, 2026), 0);
  assert.ok(sessionAccessEndsAt(12, 2026).getTime() > onTheFifteenth.getTime());
});

run('a catalogue plan is sent only when it lasts through the 15th', () => {
  const bought = new Date('2026-10-30T12:00:00.000Z');
  assert.strictEqual(cataloguePlanReachesSessionEnd(180, bought, 12, 2026), true);
  assert.strictEqual(cataloguePlanReachesSessionEnd(30, bought, 12, 2026), false);
  assert.strictEqual(cataloguePlanReachesSessionEnd(90, new Date('2026-12-15T12:00:00.000Z'), 12, 2026), true);
});

run('unenroll retries wait out a short Zenler outage', () => {
  assert.strictEqual(sessionUnenrollDelayMs(1), 60 * 60 * 1000);
  assert.strictEqual(sessionUnenrollDelayMs(2), 4 * 60 * 60 * 1000);
  assert.strictEqual(sessionUnenrollDelayMs(3), 24 * 60 * 60 * 1000);
});
