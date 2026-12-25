import { londonToday, sumAmountsInUsd } from './salesFormat';

export type ReportGroupBy = 'course' | 'day' | 'month';

export const REPORT_GROUP_OPTIONS: Array<{ id: ReportGroupBy; label: string }> = [
  { id: 'course', label: 'Course' },
  { id: 'day', label: 'Day' },
  { id: 'month', label: 'Month' },
];

/** The fields of a sale the grouped report reads. */
export type GroupableSale = {
  id: number;
  soldAt: Date | string;
  courseId: number | null;
  courseName: string | null;
  paymentReason?: string | null;
  amount: number | null;
  currency: string | null;
  processorFee: number | null;
  netAmount: number | null;
  settlementCurrency: string | null;
  paymentStatus: string | null;
};

export type ReportGroup<T extends GroupableSale> = {
  key: string;
  label: string;
  sales: T[];
  count: number;
  grossUsd: number;
  feeUsd: number;
  netUsd: number;
  missingCurrencies: string[];
};

/** Course filter value for sales with no course, such as payment orders. */
export const NO_COURSE_KEY = 'none';

export function isReportGroupBy(value: string): value is ReportGroupBy {
  return value === 'course' || value === 'day' || value === 'month';
}

export function saleCourseKey(sale: Pick<GroupableSale, 'courseId'>): string {
  return sale.courseId == null ? NO_COURSE_KEY : String(sale.courseId);
}

export function saleCourseLabel(sale: Pick<GroupableSale, 'courseId' | 'courseName' | 'paymentReason'>): string {
  if (sale.courseId == null) return 'Payment orders (no course)';
  return sale.courseName || `Course #${sale.courseId}`;
}

/** London calendar day of the sale, YYYY-MM-DD. Empty when the date cannot be read. */
export function saleLondonDay(sale: Pick<GroupableSale, 'soldAt'>): string {
  const sold = sale.soldAt instanceof Date ? sale.soldAt : new Date(sale.soldAt);
  return Number.isNaN(sold.getTime()) ? '' : londonToday(sold);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** 2026-12-24 → "24 Dec 2026". */
export function dayLabel(isoDay: string): string {
  const [y, m, d] = isoDay.split('-').map(Number);
  if (!y || !m || !d) return isoDay || 'Unknown date';
  return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
}

/** 2026-12 → "December 2026". */
export function monthLabel(isoMonth: string): string {
  const [y, m] = isoMonth.split('-').map(Number);
  if (!y || !m) return isoMonth || 'Unknown month';
  return `${MONTHS[m - 1]} ${y}`;
}

function groupKey(sale: GroupableSale, groupBy: ReportGroupBy): { key: string; label: string } {
  if (groupBy === 'course') return { key: saleCourseKey(sale), label: saleCourseLabel(sale) };
  const day = saleLondonDay(sale);
  if (groupBy === 'day') return { key: day, label: dayLabel(day) };
  const month = day.slice(0, 7);
  return { key: month, label: monthLabel(month) };
}

/**
 * Groups paid sales by course, London day or month, with dollar totals.
 * Refunded sales are left out, as in the report totals.
 * Days and months run newest first; courses run by gross sales, highest first.
 */
export function groupSalesForReport<T extends GroupableSale>(
  rows: T[],
  groupBy: ReportGroupBy,
  localPerUsd: Record<string, number> | null | undefined,
): ReportGroup<T>[] {
  const buckets = new Map<string, { label: string; sales: T[] }>();
  for (const sale of rows) {
    if (sale.paymentStatus === 'Refunded') continue;
    const { key, label } = groupKey(sale, groupBy);
    const bucket = buckets.get(key);
    if (bucket) bucket.sales.push(sale);
    else buckets.set(key, { label, sales: [sale] });
  }

  const groups: ReportGroup<T>[] = [...buckets.entries()].map(([key, bucket]) => {
    const gross = sumAmountsInUsd(bucket.sales.map(sale => ({ amount: sale.amount, currency: sale.currency })), localPerUsd);
    const settled = bucket.sales.filter(sale => sale.settlementCurrency);
    const fee = sumAmountsInUsd(settled.map(sale => ({ amount: sale.processorFee, currency: sale.settlementCurrency })), localPerUsd);
    const net = sumAmountsInUsd(settled.map(sale => ({ amount: sale.netAmount, currency: sale.settlementCurrency })), localPerUsd);
    return {
      key,
      label: bucket.label,
      sales: bucket.sales,
      count: bucket.sales.length,
      grossUsd: gross.usd,
      feeUsd: fee.usd,
      netUsd: net.usd,
      missingCurrencies: [...new Set([...gross.missingCurrencies, ...fee.missingCurrencies, ...net.missingCurrencies])].sort(),
    };
  });

  if (groupBy === 'course') {
    groups.sort((a, b) => b.grossUsd - a.grossUsd || a.label.localeCompare(b.label));
  } else {
    groups.sort((a, b) => b.key.localeCompare(a.key));
  }
  return groups;
}
