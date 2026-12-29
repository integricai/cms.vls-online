import { useEffect, useRef, useState } from 'react';
import { api } from '../../api/client';
import type { Course, SaleListItem, SalesFeeSyncResult, Tutor } from '../../../../shared/types';
import {
  NO_COURSE_KEY,
  REPORT_GROUP_OPTIONS,
  groupSalesForReport,
  isReportGroupBy,
  previousGroupKey,
  reportBoundsLabel,
  reportPreviousBounds,
  saleCourseKey,
  saleCourseLabel,
  type ReportGroup,
  type ReportGroupBy,
} from '../../../../shared/salesReportGroups';
import CourseMultiSelect, { type CourseOption } from './CourseMultiSelect';
import {
  formatDisplayDate,
  formatPlainAmount,
  formatVaultPrice,
  isSalesPreset,
  londonToday,
  matchesSaleReportQuery,
  monthStart,
  salesPresetBounds,
  saleListSessionLabel,
  sumAmountsInUsd,
  type SalesPreset,
} from '../../../../shared/salesFormat';

const RANGE_PRESETS: Array<{ id: SalesPreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'this_week', label: 'This week' },
  { id: 'last_week', label: 'Last week' },
  { id: 'this_month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
  { id: 'last_3_months', label: 'Last 3 months' },
  { id: 'last_6_months', label: 'Last 6 months' },
  { id: 'this_year', label: 'This year' },
  { id: 'last_year', label: 'Last year' },
  { id: 'all_time', label: 'All time' },
];

function formatMoney(amount: number | null | undefined, currency: string): string {
  if (amount == null || Number.isNaN(amount)) return '—';
  try {
    return new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: currency || 'USD',
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

function customerName(sale: SaleListItem): string {
  const name = [sale.customerFirstName, sale.customerLastName].filter(Boolean).join(' ').trim();
  return name || '—';
}

const countryNames = typeof Intl.DisplayNames === 'function'
  ? new Intl.DisplayNames(['en'], { type: 'region' })
  : null;

function countryLabel(code: string | null | undefined): string {
  const normalized = code?.trim().toUpperCase();
  if (!normalized) return '—';
  try {
    const name = countryNames?.of(normalized);
    if (!name || name.toUpperCase() === normalized) return normalized;
    return name;
  } catch {
    return normalized;
  }
}

function shortProcessorId(id: string | null | undefined): string {
  if (!id) return '—';
  if (id.length <= 22) return id;
  return `${id.slice(0, 12)}…${id.slice(-4)}`;
}

function processorLabel(sale: SaleListItem): string {
  return sale.provider === 'paypal' ? 'PayPal' : 'Stripe';
}

function processorPaymentUrl(sale: SaleListItem): string | null {
  const paymentId = sale.providerPaymentId ?? sale.stripePaymentIntentId;
  if (!paymentId) return null;
  if (sale.provider === 'paypal') return `https://www.paypal.com/activity/payment/${paymentId}`;
  return `https://dashboard.stripe.com/payments/${paymentId}`;
}

/** "▲ 12%" in green or "▼ 8%" in red against the comparison period, "New" when it had nothing. */
function ReportChange({ now, before, title }: { now: number; before: number | null | undefined; title: string }) {
  if (before == null) return <span className="text-slate-300">–</span>;
  if (before === 0) {
    return now === 0
      ? <span className="text-slate-300" title={title}>–</span>
      : <span className="font-semibold text-emerald-700" title={title}>New</span>;
  }
  const percent = Math.round(((now - before) / before) * 100);
  if (percent === 0) return <span className="font-semibold text-slate-400" title={title}>0%</span>;
  return (
    <span className={`whitespace-nowrap font-semibold ${percent > 0 ? 'text-emerald-700' : 'text-red-700'}`} title={title}>
      {percent > 0 ? '▲' : '▼'} {Math.abs(percent).toLocaleString('en-GB')}%
    </span>
  );
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function dollarTotals(
  rows: SaleListItem[],
  rates: Record<string, number> | null,
): { gross: number; net: number; missingCurrencies: string[] } {
  const grossEntries: Array<{ amount: number | null; currency: string }> = [];
  const netEntries: Array<{ amount: number | null; currency: string }> = [];
  for (const sale of rows) {
    if (sale.paymentStatus === 'Refunded') continue;
    grossEntries.push({ amount: sale.amount, currency: sale.currency || 'USD' });
    if (sale.netAmount != null && sale.settlementCurrency) {
      netEntries.push({ amount: sale.netAmount, currency: sale.settlementCurrency });
    }
  }
  const gross = sumAmountsInUsd(grossEntries, rates);
  const net = sumAmountsInUsd(netEntries, rates);
  const missingCurrencies = [...new Set([...gross.missingCurrencies, ...net.missingCurrencies])].sort();
  return { gross: gross.usd, net: net.usd, missingCurrencies };
}

/** London calendar day of the sale as YYYY-MM-DD, which Excel and Google Sheets read as a date. */
function saleDate(sale: SaleListItem): string {
  const sold = sale.soldAt instanceof Date ? sale.soldAt : new Date(sale.soldAt);
  return Number.isNaN(sold.getTime()) ? '' : londonToday(sold);
}

function reportFields(sale: SaleListItem): string[] {
  return [
    sale.customerEmail ?? '',
    sale.courseName || `Course #${sale.courseId}`,
    countryLabel(sale.countryCode),
    sale.countryCode ?? '',
    saleListSessionLabel(sale.durationDays, sale.expiryDate, sale.paymentReason, sale.sessionMonth, sale.sessionYear),
  ];
}

function reportFileStem(from: string, to: string): string {
  return from && to ? `${from}-to-${to}` : 'all-time';
}

function saveCsv(content: string, fileName: string) {
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

const GROUP_HEADINGS: Record<ReportGroupBy, string> = { course: 'Course', day: 'Date', month: 'Month' };

function groupTotals(groups: Array<ReportGroup<SaleListItem>>) {
  return groups.reduce(
    (sum, group) => ({ count: sum.count + group.count, gross: sum.gross + group.grossUsd, fee: sum.fee + group.feeUsd, net: sum.net + group.netUsd }),
    { count: 0, gross: 0, fee: 0, net: 0 },
  );
}

/** The grouped summary as a spreadsheet. Days are YYYY-MM-DD and months YYYY-MM, so Excel sorts them. */
function downloadSummary(
  groups: Array<ReportGroup<SaleListItem>>,
  groupBy: ReportGroupBy,
  splitByCourse: boolean,
  from: string,
  to: string,
) {
  const header = [GROUP_HEADINGS[groupBy], ...(splitByCourse ? ['Course'] : []), 'No of sales', 'Total sales $', 'Stripe/PayPal fees $', 'Net $'];
  const lines = groups.map(group => [
    groupBy === 'course' ? group.label : group.key.split('|')[0],
    ...(splitByCourse ? [group.courseLabel ?? ''] : []),
    String(group.count),
    group.grossUsd.toFixed(2),
    group.feeUsd.toFixed(2),
    group.netUsd.toFixed(2),
  ].map(csvCell).join(','));
  const total = groupTotals(groups);
  lines.push(['Total', ...(splitByCourse ? [''] : []), String(total.count), total.gross.toFixed(2), total.fee.toFixed(2), total.net.toFixed(2)].map(csvCell).join(','));
  saveCsv(`${header.join(',')}\n${lines.join('\n')}`, `revenue-by-${groupBy}-${reportFileStem(from, to)}.csv`);
}

function downloadReport(rows: SaleListItem[], from: string, to: string, suffix = '') {
  const header = [
    'Date',
    'SaleId',
    'StripeId',
    'User Name',
    'User Email',
    'Course',
    'Session',
    'Country',
    'Payment Method',
    'Stripe/PayPal',
    'Amount paid',
    'Stripe charge',
    'Net Payment $',
  ];
  const lines = rows.map(sale => [
    saleDate(sale),
    String(sale.id),
    sale.providerPaymentId ?? sale.stripePaymentIntentId ?? '',
    customerName(sale),
    sale.customerEmail ?? '',
    sale.courseName || `Course #${sale.courseId}`,
    saleListSessionLabel(sale.durationDays, sale.expiryDate, sale.paymentReason, sale.sessionMonth, sale.sessionYear),
    countryLabel(sale.countryCode),
    sale.paymentMethod ?? '',
    processorLabel(sale),
    formatVaultPrice(sale),
    formatMoney(sale.processorFee, sale.settlementCurrency || sale.currency),
    formatPlainAmount(sale.netAmount),
  ].map(csvCell).join(','));
  saveCsv(`${header.join(',')}\n${lines.join('\n')}`, `report-${reportFileStem(from, to)}${suffix}.csv`);
}

function fileSafe(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

function openingRange(): { from: string; to: string } {
  const today = londonToday();
  return { from: monthStart(today), to: today };
}

export default function ReportsTab() {
  const opening = useState(openingRange)[0];
  const [draftPreset, setDraftPreset] = useState<SalesPreset | ''>('');
  const [draftFrom, setDraftFrom] = useState(opening.from);
  const [draftTo, setDraftTo] = useState(opening.to);
  const [draftQuery, setDraftQuery] = useState('');
  const [appliedFrom, setAppliedFrom] = useState(opening.from);
  const [appliedTo, setAppliedTo] = useState(opening.to);
  const [appliedQuery, setAppliedQuery] = useState('');
  const [draftCourses, setDraftCourses] = useState<string[]>([]);
  const [appliedCourses, setAppliedCourses] = useState<string[]>([]);
  const [draftGroupBy, setDraftGroupBy] = useState<ReportGroupBy>('day');
  const [appliedGroupBy, setAppliedGroupBy] = useState<ReportGroupBy>('day');
  const [drillKey, setDrillKey] = useState<string | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const detailsRef = useRef<HTMLDivElement>(null);
  const [usdRates, setUsdRates] = useState<Record<string, number> | null>(null);
  const [sales, setSales] = useState<SaleListItem[]>([]);
  const [showTotals, setShowTotals] = useState(false);
  const [compare, setCompare] = useState(true);
  const [previousSales, setPreviousSales] = useState<{ key: string; rows: SaleListItem[] } | null>(null);
  const [tutors, setTutors] = useState<Tutor[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingFees, setSyncingFees] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [assigningSaleId, setAssigningSaleId] = useState<number | null>(null);
  const [refundingSaleId, setRefundingSaleId] = useState<number | null>(null);
  const [selectedTutorId, setSelectedTutorId] = useState<Record<number, number>>({});
  const requestId = useRef(0);

  async function loadData(fromDate: string, toDate: string) {
    const id = requestId.current + 1;
    requestId.current = id;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ environment: 'production' });
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      const [saleData, tutorData, rates] = await Promise.all([
        api.get<SaleListItem[]>(`/sales?${params.toString()}`),
        api.get<Tutor[]>('/tutors'),
        api.get<Record<string, number> | null>('/sales/fx-rates').catch(() => null),
      ]);
      if (requestId.current !== id) return;
      setSales(saleData ?? []);
      setTutors((tutorData ?? []).filter(tutor => tutor.isActive));
      setUsdRates(rates);
      setLoading(false);
      setSyncingFees(true);
      const syncFrom = fromDate || '2000-01-01';
      const syncTo = toDate || londonToday();
      let remaining = 1;
      for (let attempt = 0; attempt < 8 && remaining > 0; attempt += 1) {
        const result = await api.post<SalesFeeSyncResult>('/sales/sync-fees', { from: syncFrom, to: syncTo });
        if (requestId.current !== id) return;
        setSales(result.sales ?? []);
        remaining = result.updated > 0 ? (result.remaining ?? 0) : 0;
      }
    } catch (err) {
      if (requestId.current !== id) return;
      setError(err instanceof Error ? err.message : 'Failed to load sales');
    } finally {
      if (requestId.current === id) {
        setLoading(false);
        setSyncingFees(false);
      }
    }
  }

  useEffect(() => {
    void loadData(appliedFrom, appliedTo);
  }, [appliedFrom, appliedTo]);

  const previousBounds = compare ? reportPreviousBounds(appliedFrom, appliedTo) : null;
  const previousKey = previousBounds ? `${previousBounds.start}|${previousBounds.end}` : '';

  // The comparison period's sales, read once per period. Its fees are not refreshed from Stripe here.
  useEffect(() => {
    if (!previousKey) return undefined;
    let cancelled = false;
    const [from, to] = previousKey.split('|');
    api.get<SaleListItem[]>(`/sales?${new URLSearchParams({ environment: 'production', from, to }).toString()}`)
      .then(rows => {
        if (!cancelled) setPreviousSales({ key: previousKey, rows: rows ?? [] });
      })
      .catch(() => {
        if (!cancelled) setPreviousSales({ key: previousKey, rows: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [previousKey]);

  useEffect(() => {
    api.get<Course[]>('/courses')
      .then(list => setCourses(list ?? []))
      .catch(() => setCourses([]));
  }, []);

  function runReport() {
    if (draftFrom !== appliedFrom || draftTo !== appliedTo) setLoading(true);
    setAppliedFrom(draftFrom);
    setAppliedTo(draftTo);
    setAppliedQuery(draftQuery);
    setAppliedCourses(draftCourses);
    setAppliedGroupBy(draftGroupBy);
    setDrillKey(null);
  }

  function openGroup(key: string) {
    setDrillKey(key);
    window.requestAnimationFrame(() => detailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  async function assignTutor(saleId: number) {
    const tutorId = selectedTutorId[saleId];
    if (!tutorId) {
      setError('Select a tutor before assigning');
      return;
    }
    setAssigningSaleId(saleId);
    setError('');
    setMessage('');
    try {
      await api.post(`/sales/${saleId}/assign`, { tutorId });
      setMessage('Tutor assigned');
      await loadData(appliedFrom, appliedTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign tutor');
    } finally {
      setAssigningSaleId(null);
    }
  }

  async function refundSale(sale: SaleListItem) {
    if (sale.paymentStatus === 'Refunded') return;
    const confirmed = window.confirm(
      sale.courseId == null
        ? `Refund ${formatMoney(sale.amount, sale.currency)} for this payment order?\n\nThis will create a full refund in ${processorLabel(sale)}.`
        : `Refund ${formatMoney(sale.amount, sale.currency)} for ${sale.courseName || `course #${sale.courseId}`}?\n\nThis will create a full refund in ${processorLabel(sale)} and revoke the student's access to this course.`,
    );
    if (!confirmed) return;

    setRefundingSaleId(sale.id);
    setError('');
    setMessage('');
    try {
      await api.post(`/sales/${sale.id}/refund`, {});
      setMessage(`Refund processed in ${processorLabel(sale)}, sale marked refunded, and course access revoked`);
      await loadData(appliedFrom, appliedTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refund sale');
    } finally {
      setRefundingSaleId(null);
    }
  }

  function tutorsForSale(sale: SaleListItem): Tutor[] {
    const courseId = sale.courseId;
    if (courseId == null) return [];
    const linked = tutors.filter(tutor => tutor.courseIds.includes(courseId));
    return linked.length > 0 ? linked : tutors;
  }

  const courseOptions = buildCourseOptions(courses, sales);
  const courseFilter = new Set(appliedCourses);
  const visibleSales = sales.filter(sale =>
    (courseFilter.size === 0 || courseFilter.has(saleCourseKey(sale)))
    && matchesSaleReportQuery(appliedQuery, reportFields(sale)));
  const totals = dollarTotals(visibleSales, usdRates);
  // Two or more courses picked: each day or month gets one row per course, and every picked course shows.
  const splitByCourse = appliedCourses.length >= 2 && appliedGroupBy !== 'course';
  const courseLabels = new Map(courseOptions.map(option => [option.key, option.label]));
  const includeCourses = appliedCourses.map(key => ({ key, label: courseLabels.get(key) ?? `Course #${key}` }));
  const groups = groupSalesForReport(visibleSales, appliedGroupBy, usdRates, { splitByCourse, includeCourses });
  const drillGroup = drillKey == null ? null : groups.find(group => group.key === drillKey) ?? null;
  const detailSales = drillGroup ? drillGroup.sales : visibleSales;
  const groupMissing = [...new Set(groups.flatMap(group => group.missingCurrencies))].sort();

  // Same course and search filters on the comparison period, grouped the same way.
  const earlierRows = previousBounds && previousSales?.key === previousKey ? previousSales.rows : null;
  const earlierVisible = earlierRows?.filter(sale =>
    (courseFilter.size === 0 || courseFilter.has(saleCourseKey(sale)))
    && matchesSaleReportQuery(appliedQuery, reportFields(sale))) ?? null;
  const earlierTotals = earlierVisible ? dollarTotals(earlierVisible, usdRates) : null;
  const earlierGroups = earlierVisible
    ? new Map(groupSalesForReport(earlierVisible, appliedGroupBy, usdRates, { splitByCourse }).map(group => [group.key, group]))
    : null;
  const earlierLabel = previousBounds ? reportBoundsLabel(previousBounds) : '';
  const appliedBounds = { start: appliedFrom, end: appliedTo };
  function earlierGroup(key: string): ReportGroup<SaleListItem> | null | undefined {
    if (!earlierGroups || !previousBounds) return undefined;
    const match = previousGroupKey(key, appliedGroupBy, appliedBounds, previousBounds);
    if (match == null) return undefined;
    return earlierGroups.get(match) ?? null;
  }
  const showChange = Boolean(previousBounds);
  const columnCount = 14;

  return (
    <div className="h-full overflow-auto">
      <div className="border-b border-slate-200 bg-white px-6 py-4">
        <h1 className="text-lg font-bold text-slate-800">Reports</h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Live course sales for the dates and search you run. Sandbox checkouts are not included.
        </p>
      </div>
      <div className="p-6">
        <form
          className="mb-4 flex flex-wrap items-end gap-3"
          onSubmit={event => {
            event.preventDefault();
            runReport();
          }}
        >
          <label className="flex flex-col text-xs font-semibold text-slate-600">
            Range
            <select
              className="input mt-1 w-auto"
              value={draftPreset}
              onChange={event => {
                const value = event.target.value;
                if (!isSalesPreset(value)) {
                  setDraftPreset('');
                  return;
                }
                const bounds = salesPresetBounds(value);
                setDraftPreset(value);
                setDraftFrom(bounds?.start ?? '');
                setDraftTo(bounds?.end ?? '');
              }}
            >
              <option value="">Custom range</option>
              {RANGE_PRESETS.map(option => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col text-xs font-semibold text-slate-600">
            Start date
            <input
              type="date"
              className="input mt-1"
              value={draftFrom}
              max={draftTo || undefined}
              onChange={event => {
                if (!event.target.value) return;
                setDraftPreset('');
                setDraftFrom(event.target.value);
              }}
            />
          </label>
          <label className="flex flex-col text-xs font-semibold text-slate-600">
            End date
            <input
              type="date"
              className="input mt-1"
              value={draftTo}
              min={draftFrom || undefined}
              onChange={event => {
                if (!event.target.value) return;
                setDraftPreset('');
                setDraftTo(event.target.value);
              }}
            />
          </label>
          <div className="min-w-[18rem] flex-[2] text-xs font-semibold text-slate-600">
            Course
            <CourseMultiSelect options={courseOptions} selected={draftCourses} onChange={setDraftCourses} />
          </div>
          <label className="flex flex-col text-xs font-semibold text-slate-600">
            Group by
            <select
              className="input mt-1 w-auto"
              value={draftGroupBy}
              onChange={event => {
                if (isReportGroupBy(event.target.value)) setDraftGroupBy(event.target.value);
              }}
            >
              {REPORT_GROUP_OPTIONS.map(option => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="min-w-[16rem] flex-1 text-xs font-semibold text-slate-600">
            Email, course, country, or session
            <input
              type="search"
              className="input mt-1"
              value={draftQuery}
              placeholder="Email, course, country, or session"
              onChange={event => setDraftQuery(event.target.value)}
            />
          </label>
          <button type="submit" className="btn-primary">
            Run report
          </button>
          <label className="flex cursor-pointer items-center gap-1.5 pb-2 text-xs font-semibold text-slate-600" title={appliedFrom ? undefined : 'All time has no earlier period'}>
            <input type="checkbox" className="h-4 w-4" checked={compare} onChange={event => setCompare(event.target.checked)} />
            Compare with the period before
          </label>
          {syncingFees ? <span className="pb-2 text-xs text-slate-500">Updating Stripe fees…</span> : null}
          <div className="ml-auto flex flex-wrap items-start justify-end gap-3">
            <button
              type="button"
              className="basis-full text-right text-xs font-semibold text-brand"
              aria-expanded={showTotals}
              aria-controls="report-totals"
              onClick={() => setShowTotals(open => !open)}
            >
              {showTotals ? 'Hide gross and net totals ▴' : 'Show gross and net totals ▾'}
            </button>
            {showTotals ? (
            <div id="report-totals" className="contents">
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Gross Payments $</p>
              <p className={`text-lg font-semibold ${loading ? 'text-slate-400' : 'text-slate-900'}`}>
                {loading ? '…' : formatMoney(totals.gross, 'USD')}
              </p>
              {!loading && showChange ? (
                <p className="text-[11px] text-slate-500">
                  {earlierTotals ? (
                    <>
                      <ReportChange now={totals.gross} before={earlierTotals.gross} title={`${earlierLabel}: ${formatMoney(earlierTotals.gross, 'USD')}`} />
                      {' '}vs {formatMoney(earlierTotals.gross, 'USD')}
                    </>
                  ) : 'Loading comparison…'}
                </p>
              ) : null}
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Net Payments $</p>
              <p className={`text-lg font-semibold ${loading ? 'text-slate-400' : 'text-slate-900'}`}>
                {loading ? '…' : formatMoney(totals.net, 'USD')}
              </p>
              {!loading && showChange ? (
                <p className="text-[11px] text-slate-500">
                  {earlierTotals ? (
                    <>
                      <ReportChange now={totals.net} before={earlierTotals.net} title={`${earlierLabel}: ${formatMoney(earlierTotals.net, 'USD')}`} />
                      {' '}vs {formatMoney(earlierTotals.net, 'USD')}
                    </>
                  ) : 'Loading comparison…'}
                </p>
              ) : null}
            </div>
            {!loading && earlierTotals ? (
              <p className="basis-full text-right text-[11px] text-slate-500">Compared with {earlierLabel}.</p>
            ) : null}
            {!loading && totals.missingCurrencies.length > 0 ? (
              <p className="basis-full text-right text-[11px] text-amber-700">
                No dollar rate for {totals.missingCurrencies.join(', ')}, so those amounts are not in the totals yet.
              </p>
            ) : null}
            </div>
            ) : null}
          </div>
        </form>

        {error ? <div className="mb-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div> : null}
        {message ? <div className="mb-4 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</div> : null}

        {renderGroupTable()}

        <div ref={detailsRef} className="mb-2 mt-6 flex scroll-mt-4 flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold text-slate-800">
            {drillGroup ? `Sales: ${drillGroup.label} (${drillGroup.count})` : 'All sales in this report'}
          </h2>
          {drillGroup ? (
            <button type="button" className="text-xs font-semibold text-blue-600 hover:underline" onClick={() => setDrillKey(null)}>
              Show all sales
            </button>
          ) : null}
          <button
            type="button"
            className="btn-primary ml-auto text-xs"
            disabled={loading || detailSales.length === 0}
            onClick={() => downloadReport(
              detailSales,
              appliedFrom,
              appliedTo,
              drillGroup ? `-${fileSafe(drillGroup.label)}` : '',
            )}
          >
            Export sales (CSV)
          </button>
        </div>
        {renderSalesTable(detailSales, drillGroup ? 'No sales in this group.' : 'No live sales match this report.')}
      </div>
    </div>
  );

  function renderGroupTable() {
    const total = groupTotals(groups);
    return (
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold text-slate-800">Revenue by {GROUP_HEADINGS[appliedGroupBy].toLowerCase()}{splitByCourse ? ' and course' : ''}</h2>
          <span className="text-[11px] text-slate-500">Click a number of sales to see those sales. Refunds are not counted.</span>
          <button
            type="button"
            className="btn-primary ml-auto text-xs"
            disabled={loading || groups.length === 0}
            onClick={() => downloadSummary(groups, appliedGroupBy, splitByCourse, appliedFrom, appliedTo)}
          >
            Export summary (CSV)
          </button>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-3 py-2">{GROUP_HEADINGS[appliedGroupBy]}</th>
                {splitByCourse ? <th className="px-3 py-2">Course</th> : null}
                <th className="px-3 py-2 text-right">No of sales</th>
                <th className="px-3 py-2 text-right">Total sales $</th>
                <th className="px-3 py-2 text-right">Stripe/PayPal fees $</th>
                <th className="px-3 py-2 text-right">Net $</th>
                {showChange ? <th className="px-3 py-2 text-right" title={`Total sales $ against ${earlierLabel}`}>Change</th> : null}
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr><td colSpan={(splitByCourse ? 6 : 5) + (showChange ? 1 : 0)} className="px-3 py-6 text-center text-slate-500">Loading…</td></tr>
              )}
              {!loading && groups.length === 0 && (
                <tr><td colSpan={(splitByCourse ? 6 : 5) + (showChange ? 1 : 0)} className="px-3 py-6 text-center text-slate-500">No paid sales match this report.</td></tr>
              )}
              {!loading && groups.map(group => (
                <tr key={group.key} className={`border-t border-slate-100 ${drillKey === group.key ? 'bg-blue-50' : ''}`}>
                  {splitByCourse ? (
                    <>
                      <td className="px-3 py-2 whitespace-nowrap text-slate-800">{group.periodLabel}</td>
                      <td className="px-3 py-2 text-slate-800">{group.courseLabel}</td>
                    </>
                  ) : (
                    <td className="px-3 py-2 text-slate-800">{group.label}</td>
                  )}
                  <td className="px-3 py-2 text-right">
                    {group.count === 0 ? <span className="text-slate-400">0</span> : <button
                      type="button"
                      className="font-semibold text-blue-600 hover:underline"
                      title={`See the ${group.count} sale${group.count === 1 ? '' : 's'} for ${group.label}`}
                      onClick={() => openGroup(group.key)}
                    >
                      {group.count}
                    </button>}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{formatMoney(group.grossUsd, 'USD')}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{formatMoney(group.feeUsd, 'USD')}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{formatMoney(group.netUsd, 'USD')}</td>
                  {showChange ? (
                    <td className="px-3 py-2 text-right">{changeCell(group.grossUsd, earlierGroup(group.key))}</td>
                  ) : null}
                </tr>
              ))}
            </tbody>
            {!loading && groups.length > 1 ? (
              <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-800">
                <tr>
                  <td className="px-3 py-2" colSpan={splitByCourse ? 2 : 1}>Total</td>
                  <td className="px-3 py-2 text-right">{total.count}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{formatMoney(total.gross, 'USD')}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{formatMoney(total.fee, 'USD')}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{formatMoney(total.net, 'USD')}</td>
                  {showChange ? (
                    <td className="px-3 py-2 text-right">
                      {earlierTotals ? (
                        <ReportChange now={total.gross} before={earlierTotals.gross} title={`${earlierLabel}: ${formatMoney(earlierTotals.gross, 'USD')}`} />
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
        {!loading && groupMissing.length > 0 ? (
          <p className="mt-1 text-[11px] text-amber-700">
            No dollar rate for {groupMissing.join(', ')}, so those amounts are not in the dollar figures yet.
          </p>
        ) : null}
        {!loading && syncingFees ? (
          <p className="mt-1 text-[11px] text-slate-500">Fees and net fill in as Stripe fees are read.</p>
        ) : null}
      </div>
    );
  }

  function changeCell(grossUsd: number, earlier: ReportGroup<SaleListItem> | null | undefined) {
    if (!earlierGroups) return <span className="text-slate-300">…</span>;
    if (earlier === undefined) return <span className="text-slate-300" title="No matching day in the earlier period">–</span>;
    const before = earlier?.grossUsd ?? 0;
    const count = earlier?.count ?? 0;
    const title = `${earlier?.label ?? earlierLabel}: ${count} sale${count === 1 ? '' : 's'}, ${formatMoney(before, 'USD')}`;
    return <ReportChange now={grossUsd} before={before} title={title} />;
  }

  function renderSalesTable(rows: SaleListItem[], emptyLabel: string) {
    return (
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[1480px] text-left text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">SaleId</th>
              <th className="px-3 py-2">StripeId</th>
              <th className="px-3 py-2">User name</th>
              <th className="px-3 py-2">User email</th>
              <th className="px-3 py-2">Course</th>
              <th className="px-3 py-2">Session</th>
              <th className="px-3 py-2">Country</th>
              <th className="px-3 py-2">Payment method</th>
              <th className="px-3 py-2">Stripe/PayPal</th>
              <th className="px-3 py-2">Amount paid</th>
              <th className="px-3 py-2">Stripe charge</th>
              <th className="px-3 py-2">Net payment</th>
              <th className="px-3 py-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={columnCount} className="px-3 py-8 text-center text-slate-500">Loading…</td></tr>
            )}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={columnCount} className="px-3 py-8 text-center text-slate-500">{emptyLabel}</td></tr>
            )}
            {!loading && rows.map(sale => {
              const paymentId = sale.providerPaymentId ?? sale.stripePaymentIntentId;
              const paymentUrl = processorPaymentUrl(sale);
              return (
                <tr key={sale.id} className="border-t border-slate-100 align-top">
                  <td className="px-3 py-2 whitespace-nowrap" title={saleDate(sale)}>{formatDisplayDate(sale.soldAt)}</td>
                  <td className="px-3 py-2 font-medium text-slate-800">{sale.id}</td>
                  <td className="px-3 py-2">
                    {paymentId && paymentUrl ? (
                      <a
                        href={paymentUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-[11px] text-blue-600 hover:underline"
                        title={paymentId}
                      >
                        {shortProcessorId(paymentId)}
                      </a>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2">{customerName(sale)}</td>
                  <td className="px-3 py-2">{sale.customerEmail || '—'}</td>
                  <td className="px-3 py-2">{sale.courseName || `Course #${sale.courseId}`}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {saleListSessionLabel(sale.durationDays, sale.expiryDate, sale.paymentReason, sale.sessionMonth, sale.sessionYear)}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap" title={sale.countryCode ?? undefined}>
                    {countryLabel(sale.countryCode)}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{sale.paymentMethod || '—'}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{processorLabel(sale)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatVaultPrice(sale)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatMoney(sale.processorFee, sale.settlementCurrency || sale.currency)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatMoney(sale.netAmount, sale.settlementCurrency || sale.currency)}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-col gap-1">
                      {sale.courseId != null && sale.paymentStatus !== 'Refunded' && !sale.tutorId ? (
                        <div className="flex flex-wrap items-center gap-1">
                          <select
                            className="input text-[11px]"
                            value={selectedTutorId[sale.id] ?? ''}
                            onChange={event => setSelectedTutorId(prev => ({
                              ...prev,
                              [sale.id]: Number(event.target.value),
                            }))}
                          >
                            <option value="">Assign tutor…</option>
                            {tutorsForSale(sale).map(tutor => (
                              <option key={tutor.id} value={tutor.id}>
                                {tutor.name} ({tutor.commissionPercent}%)
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn-primary text-[11px]"
                            disabled={assigningSaleId === sale.id}
                            onClick={() => void assignTutor(sale.id)}
                          >
                            {assigningSaleId === sale.id ? 'Assigning…' : 'Assign'}
                          </button>
                        </div>
                      ) : null}
                      {sale.paymentStatus === 'Refunded' ? (
                        <span className="text-[11px] text-slate-400">Refunded {formatDisplayDate(sale.refundedAt)}</span>
                      ) : sale.paymentStatus === 'Paid' ? (
                        <button
                          type="button"
                          className="btn-danger text-[11px]"
                          disabled={refundingSaleId === sale.id || !paymentId}
                          title={paymentId ? `Refund in ${processorLabel(sale)}` : 'Missing processor payment ID'}
                          onClick={() => void refundSale(sale)}
                        >
                          {refundingSaleId === sale.id ? 'Refunding…' : 'Refund'}
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }
}

/** Every course for the picker, plus payment orders and any sold course no longer in the list. */
function buildCourseOptions(courses: Course[], sales: SaleListItem[]): CourseOption[] {
  const byKey = new Map<string, string>();
  for (const course of courses) byKey.set(String(course.id), course.name || `Course #${course.id}`);
  for (const sale of sales) {
    const key = saleCourseKey(sale);
    if (key !== NO_COURSE_KEY && !byKey.has(key)) byKey.set(key, saleCourseLabel(sale));
  }
  const options = [...byKey.entries()]
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
  options.push({ key: NO_COURSE_KEY, label: saleCourseLabel({ courseId: null, courseName: null }) });
  return options;
}
