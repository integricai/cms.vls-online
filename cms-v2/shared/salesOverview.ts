/** Sales dashboard figures: periods, totals, chart buckets and the notes at the top. Shared by the API and its test. */

import { addIsoDays, amountInUsd, londonToday, monthStart, percentChange, shiftMonth } from './salesFormat';

export type OverviewRange =
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'last_30_days'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'custom';

export const OVERVIEW_RANGES: Array<{ id: OverviewRange; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'last_7_days', label: 'Last 7 days' },
  { id: 'last_30_days', label: 'Last 30 days' },
  { id: 'this_month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
  { id: 'this_year', label: 'This year' },
  { id: 'custom', label: 'Custom' },
];

export function isOverviewRange(value: string): value is OverviewRange {
  return OVERVIEW_RANGES.some(range => range.id === value);
}

export interface Period {
  start: string;
  end: string;
}

/** Whole days from start to end, counting both. */
export function periodDays(period: Period): number {
  const [ys, ms, ds] = period.start.split('-').map(Number);
  const [ye, me, de] = period.end.split('-').map(Number);
  return Math.round((Date.UTC(ye, me - 1, de) - Date.UTC(ys, ms - 1, ds)) / 86400000) + 1;
}

export function overviewPeriod(range: OverviewRange, today = londonToday(), custom?: Period | null): Period {
  if (range === 'today') return { start: today, end: today };
  if (range === 'yesterday') {
    const day = addIsoDays(today, -1);
    return { start: day, end: day };
  }
  if (range === 'last_7_days') return { start: addIsoDays(today, -6), end: today };
  if (range === 'last_30_days') return { start: addIsoDays(today, -29), end: today };
  if (range === 'last_month') {
    const end = addIsoDays(monthStart(today), -1);
    return { start: monthStart(end), end };
  }
  if (range === 'this_year') return { start: `${today.slice(0, 4)}-01-01`, end: today };
  if (range === 'custom' && custom && custom.start <= custom.end) return custom;
  return { start: monthStart(today), end: today };
}

/** The period the change figures compare with, and how to say it. */
export function previousPeriod(range: OverviewRange, current: Period): Period & { label: string } {
  if (range === 'this_month') {
    return { start: shiftMonth(current.start, -1), end: shiftMonth(current.end, -1), label: 'the same days last month' };
  }
  if (range === 'last_month') {
    const end = addIsoDays(current.start, -1);
    return { start: monthStart(end), end, label: 'the month before' };
  }
  if (range === 'this_year') {
    return { start: shiftMonth(current.start, -12), end: shiftMonth(current.end, -12), label: 'the same days last year' };
  }
  const days = periodDays(current);
  const end = addIsoDays(current.start, -1);
  const label = range === 'today' ? 'yesterday' : days === 1 ? 'the day before' : `the ${days} days before`;
  return { start: addIsoDays(end, -(days - 1)), end, label };
}

export interface Bucket extends Period {
  label: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayLabel(isoDate: string): string {
  return `${Number(isoDate.slice(8, 10))} ${MONTHS[Number(isoDate.slice(5, 7)) - 1]}`;
}

/** Days for up to a month, weeks for up to four months, calendar months beyond that. */
export function periodBuckets(period: Period): Bucket[] {
  const days = periodDays(period);
  const buckets: Bucket[] = [];
  if (days <= 31) {
    for (let cursor = period.start; cursor <= period.end; cursor = addIsoDays(cursor, 1)) {
      buckets.push({ start: cursor, end: cursor, label: dayLabel(cursor) });
    }
    return buckets;
  }
  if (days <= 120) {
    for (let cursor = period.start; cursor <= period.end; cursor = addIsoDays(cursor, 7)) {
      const end = addIsoDays(cursor, 6);
      buckets.push({ start: cursor, end: end < period.end ? end : period.end, label: dayLabel(cursor) });
    }
    return buckets;
  }
  let cursor = period.start;
  while (cursor <= period.end && buckets.length < 60) {
    const nextMonth = shiftMonth(monthStart(cursor), 1);
    const end = addIsoDays(nextMonth, -1);
    buckets.push({ start: cursor, end: end < period.end ? end : period.end, label: MONTHS[Number(cursor.slice(5, 7)) - 1] });
    cursor = nextMonth;
  }
  return buckets;
}

/** The fields of a sale the dashboard reads. SaleListItem has all of them. */
export interface OverviewSale {
  id: number;
  soldAt: Date | string;
  amount: number;
  currency: string;
  netAmount: number | null;
  settlementCurrency: string | null;
  paymentStatus: string | null;
  countryCode: string | null;
  category: string;
  courseName: string | null;
  paymentReason?: string | null;
}

export function saleDay(sale: Pick<OverviewSale, 'soldAt'>): string {
  const date = sale.soldAt instanceof Date ? sale.soldAt : new Date(sale.soldAt);
  return londonToday(date);
}

export function overviewProductName(sale: Pick<OverviewSale, 'courseName' | 'category' | 'paymentReason'>): string {
  const name = sale.courseName?.trim();
  if (name && name !== 'Payment Order') return name;
  return sale.category === 'Discount Order' ? 'Discount orders' : 'Payment orders';
}

interface SaleMoney {
  gross: number;
  refund: number;
  net: number;
}

/**
 * Dollar figures for one sale. A refunded sale counts in gross and refunds and adds nothing to net.
 * Net is Stripe's amount after fees when it has been read, otherwise the amount paid.
 */
function saleMoney(sale: OverviewSale, rates: Record<string, number> | null): SaleMoney | null {
  const gross = amountInUsd(Number(sale.amount), sale.currency, rates);
  if (gross == null) return null;
  if (sale.paymentStatus === 'Refunded') return { gross, refund: gross, net: 0 };
  let net = gross;
  if (sale.netAmount != null && sale.settlementCurrency) {
    const settled = amountInUsd(Number(sale.netAmount), sale.settlementCurrency, rates);
    if (settled != null) net = settled;
  }
  return { gross, refund: 0, net };
}

export interface PeriodTotals {
  gross: number;
  refunds: number;
  net: number;
  orders: number;
  refundCount: number;
}

function emptyTotals(): PeriodTotals {
  return { gross: 0, refunds: 0, net: 0, orders: 0, refundCount: 0 };
}

function addSale(totals: PeriodTotals, money: SaleMoney) {
  totals.gross += money.gross;
  totals.refunds += money.refund;
  totals.net += money.net;
  if (money.refund > 0) totals.refundCount += 1;
  else totals.orders += 1;
}

function round(amount: number): number {
  return Math.round(amount * 100) / 100;
}

function roundTotals(totals: PeriodTotals): PeriodTotals {
  return { ...totals, gross: round(totals.gross), refunds: round(totals.refunds), net: round(totals.net) };
}

function bucketIndex(buckets: Bucket[], day: string): number {
  for (let index = 0; index < buckets.length; index += 1) {
    if (day >= buckets[index].start && day <= buckets[index].end) return index;
  }
  return -1;
}

function summarise(sales: OverviewSale[], period: Period, buckets: Bucket[], rates: Record<string, number> | null) {
  const totals = emptyTotals();
  const perBucket = buckets.map(() => emptyTotals());
  const products = new Map<string, { revenue: number; orders: number }>();
  const countries = new Map<string, number>();
  const categories = new Map<string, { revenue: number; orders: number }>();
  const missing = new Set<string>();

  for (const sale of sales) {
    const day = saleDay(sale);
    if (day < period.start || day > period.end) continue;
    const money = saleMoney(sale, rates);
    if (!money) {
      missing.add((sale.currency || 'USD').toUpperCase());
      continue;
    }
    addSale(totals, money);
    const index = bucketIndex(buckets, day);
    if (index >= 0) addSale(perBucket[index], money);
    if (money.refund > 0) continue;

    const product = overviewProductName(sale);
    const productRow = products.get(product) ?? { revenue: 0, orders: 0 };
    productRow.revenue += money.gross;
    productRow.orders += 1;
    products.set(product, productRow);

    const country = sale.countryCode?.trim().toUpperCase() || 'Unknown';
    countries.set(country, (countries.get(country) ?? 0) + money.gross);

    const categoryRow = categories.get(sale.category) ?? { revenue: 0, orders: 0 };
    categoryRow.revenue += money.gross;
    categoryRow.orders += 1;
    categories.set(sale.category, categoryRow);
  }

  return { totals: roundTotals(totals), perBucket: perBucket.map(roundTotals), products, countries, categories, missing };
}

export type KpiId = 'gross' | 'net' | 'orders' | 'average' | 'refunds' | 'new_students';

export interface OverviewKpi {
  id: KpiId;
  label: string;
  value: number;
  previous: number;
  kind: 'money' | 'count';
  /** Refunds going up is bad news; everything else going up is good. */
  upIsGood: boolean;
  changePercent: number | null;
  spark: number[];
}

export interface OverviewAlert {
  tone: 'down' | 'up' | 'warn' | 'info';
  title: string;
  body: string;
  link?: { label: string; href: string };
}

export interface AbandonedFunnel {
  started: number;
  notPaid: number;
  reminded: number;
  recovered: number;
}

export interface OverviewWaterfall {
  gross: number;
  refunds: number;
  fees: number;
  net: number;
}

function waterfallOf(totals: PeriodTotals): OverviewWaterfall {
  return {
    gross: totals.gross,
    refunds: totals.refunds,
    // Stripe fees plus any currency conversion, so the four lines always add up.
    fees: round(Math.max(0, totals.gross - totals.refunds - totals.net)),
    net: totals.net,
  };
}

export interface SalesOverviewFigures {
  range: OverviewRange;
  rangeLabel: string;
  period: Period;
  previous: Period & { label: string };
  kpis: OverviewKpi[];
  chart: Array<{ label: string; start: string; end: string; gross: number; previousGross: number }>;
  waterfall: OverviewWaterfall & { previous: OverviewWaterfall };
  /** previousRevenue and previousOrders are the same row in the comparison period (0 when it had none). */
  products: Array<{ name: string; revenue: number; orders: number; previousRevenue: number; previousOrders: number }>;
  countries: Array<{ code: string; revenue: number; share: number; previousRevenue: number }>;
  categories: Array<{ category: string; revenue: number; orders: number; previousRevenue: number; previousOrders: number }>;
  abandoned: AbandonedFunnel | null;
  alerts: OverviewAlert[];
  missingCurrencies: string[];
}

export interface OverviewInput {
  range: OverviewRange;
  period: Period;
  previous: Period & { label: string };
  /** Live sales from previous.start to period.end, refunded ones included. */
  sales: OverviewSale[];
  rates: Record<string, number> | null;
  /** London day → students whose first live purchase was that day. */
  newStudentsByDay: Record<string, number>;
  abandoned: AbandonedFunnel | null;
}

function sumDays(byDay: Record<string, number>, period: Period): number {
  let total = 0;
  for (const [day, count] of Object.entries(byDay)) {
    if (day >= period.start && day <= period.end) total += count;
  }
  return total;
}

function kpi(
  id: KpiId,
  label: string,
  value: number,
  previous: number,
  kind: OverviewKpi['kind'],
  spark: number[],
  upIsGood = true,
): OverviewKpi {
  return { id, label, value, previous, kind, upIsGood, changePercent: percentChange(value, previous), spark };
}

function rangeLabel(range: OverviewRange): string {
  return OVERVIEW_RANGES.find(option => option.id === range)?.label ?? 'This period';
}

function topMover(
  current: Map<string, { revenue: number; orders: number }>,
  previous: Map<string, { revenue: number; orders: number }>,
  direction: 1 | -1,
): { name: string; change: number } | null {
  let best: { name: string; change: number } | null = null;
  for (const name of new Set([...current.keys(), ...previous.keys()])) {
    const change = (current.get(name)?.revenue ?? 0) - (previous.get(name)?.revenue ?? 0);
    if (change * direction <= 0) continue;
    if (!best || change * direction > best.change * direction) best = { name, change };
  }
  return best;
}

function formatDollars(amount: number): string {
  return `$${Math.round(amount).toLocaleString('en-US')}`;
}

export function buildSalesOverview(input: OverviewInput): SalesOverviewFigures {
  const buckets = periodBuckets(input.period);
  const previousBuckets = periodBuckets(input.previous);
  const current = summarise(input.sales, input.period, buckets, input.rates);
  const before = summarise(input.sales, input.previous, previousBuckets, input.rates);

  const newStudents = sumDays(input.newStudentsByDay, input.period);
  const newStudentsBefore = sumDays(input.newStudentsByDay, input.previous);
  const average = (totals: PeriodTotals) => (totals.orders > 0 ? round((totals.gross - totals.refunds) / totals.orders) : 0);

  const kpis: OverviewKpi[] = [
    kpi('gross', 'Gross sales', current.totals.gross, before.totals.gross, 'money', current.perBucket.map(b => b.gross)),
    kpi('net', 'Net earnings', current.totals.net, before.totals.net, 'money', current.perBucket.map(b => b.net)),
    kpi('orders', 'Orders', current.totals.orders, before.totals.orders, 'count', current.perBucket.map(b => b.orders)),
    kpi('average', 'Average order', average(current.totals), average(before.totals), 'money', current.perBucket.map(average)),
    kpi('refunds', 'Refunds', current.totals.refunds, before.totals.refunds, 'money', current.perBucket.map(b => b.refunds), false),
    kpi(
      'new_students',
      'New students',
      newStudents,
      newStudentsBefore,
      'count',
      buckets.map(bucket => sumDays(input.newStudentsByDay, bucket)),
    ),
  ];

  const chart = buckets.map((bucket, index) => ({
    label: bucket.label,
    start: bucket.start,
    end: bucket.end,
    gross: current.perBucket[index].gross,
    previousGross: before.perBucket[index]?.gross ?? 0,
  }));

  const keptGross = current.totals.gross - current.totals.refunds;
  const waterfall = { ...waterfallOf(current.totals), previous: waterfallOf(before.totals) };

  const products = [...current.products.entries()]
    .map(([name, row]) => ({
      name,
      revenue: round(row.revenue),
      orders: row.orders,
      previousRevenue: round(before.products.get(name)?.revenue ?? 0),
      previousOrders: before.products.get(name)?.orders ?? 0,
    }))
    .sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));

  const countryTotal = [...current.countries.values()].reduce((sum, value) => sum + value, 0);
  const countries = [...current.countries.entries()]
    .map(([code, revenue]) => ({
      code,
      revenue: round(revenue),
      share: countryTotal > 0 ? Math.round((revenue / countryTotal) * 1000) / 10 : 0,
      previousRevenue: round(before.countries.get(code) ?? 0),
    }))
    .sort((a, b) => b.revenue - a.revenue || a.code.localeCompare(b.code));

  const categories = [...current.categories.entries()]
    .map(([category, row]) => ({
      category,
      revenue: round(row.revenue),
      orders: row.orders,
      previousRevenue: round(before.categories.get(category)?.revenue ?? 0),
      previousOrders: before.categories.get(category)?.orders ?? 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const alerts: OverviewAlert[] = [];
  const label = rangeLabel(input.range);
  const keptBefore = before.totals.gross - before.totals.refunds;
  const change = percentChange(keptGross, keptBefore);
  if (change != null && keptBefore > 0 && Math.abs(change) >= 10) {
    const down = change < 0;
    const mover = topMover(current.products, before.products, down ? -1 : 1);
    const totalShift = Math.abs(keptGross - keptBefore);
    const moverNote = mover && Math.abs(mover.change) >= totalShift * 0.3
      ? ` Mostly ${down ? 'fewer' : 'more'} ${mover.name} sales.`
      : '';
    alerts.push({
      tone: down ? 'down' : 'up',
      title: `${label} ${down ? 'down' : 'up'} ${Math.abs(Math.round(change))}%`,
      body: `on ${input.previous.label} (${formatDollars(keptGross)} against ${formatDollars(keptBefore)}).${moverNote}`,
    });
  }
  if (input.abandoned && input.abandoned.notPaid > 0) {
    const { notPaid, recovered } = input.abandoned;
    alerts.push({
      tone: 'warn',
      title: `${notPaid} checkout${notPaid === 1 ? '' : 's'} not paid`,
      body: recovered > 0 ? `in this period. ${recovered} came back and paid after a reminder.` : 'in this period, none recovered yet.',
      link: { label: 'Review', href: '/tracking?tab=failed-payments' },
    });
  }
  const top = products[0];
  if (top && keptGross > 0 && top.orders >= 3) {
    const share = Math.round((top.revenue / keptGross) * 100);
    if (share >= 30) {
      alerts.push({ tone: 'info', title: top.name, body: `brought in ${share}% of revenue in this period (${top.orders} orders).` });
    }
  }

  return {
    range: input.range,
    rangeLabel: label,
    period: input.period,
    previous: input.previous,
    kpis,
    chart,
    waterfall,
    products,
    countries,
    categories,
    abandoned: input.abandoned,
    alerts,
    missingCurrencies: [...new Set([...current.missing, ...before.missing])].sort(),
  };
}

/** What GET /sales/overview returns. */
export interface SalesOverview extends SalesOverviewFigures {
  /** Latest live sales in the period, newest first. */
  recentOrders: import('./types').SaleListItem[];
}

/** Dollar totals for a list of sales, worked out the same way as the dashboard. */
export function salesTotals(
  sales: OverviewSale[],
  rates: Record<string, number> | null,
): { gross: number; refunds: number; fees: number; net: number; orders: number; refundCount: number; missingCurrencies: string[] } {
  const totals = emptyTotals();
  const missing = new Set<string>();
  for (const sale of sales) {
    const money = saleMoney(sale, rates);
    if (!money) {
      missing.add((sale.currency || 'USD').toUpperCase());
      continue;
    }
    addSale(totals, money);
  }
  const rounded = roundTotals(totals);
  return {
    ...rounded,
    fees: round(Math.max(0, rounded.gross - rounded.refunds - rounded.net)),
    missingCurrencies: [...missing].sort(),
  };
}
