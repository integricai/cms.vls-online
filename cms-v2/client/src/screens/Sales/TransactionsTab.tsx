import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../../api/client';
import type { SaleCategory, SaleListItem, SalesFeeSyncResult, Tutor } from '../../../../shared/types';
import {
  formatDisplayDate,
  formatDisplayDateTime,
  formatLocalPrice,
  isSalesPreset,
  londonToday,
  matchesSaleReportQuery,
  monthStart,
  saleAddonLabels,
  saleAmountParts,
  saleListSessionLabel,
  salesPresetBounds,
  type SalesPreset,
} from '../../../../shared/salesFormat';
import { salesTotals } from '../../../../shared/salesOverview';
import {
  countryLabel,
  courseTitle,
  customerName,
  downloadSales,
  formatMoney,
  processorLabel,
  processorPaymentId,
  processorPaymentUrl,
  shortProcessorId,
} from './saleHelpers';

const CATEGORY_OPTIONS: Array<SaleCategory | 'All'> = ['All', 'Course', 'Notes', 'BPP Book', 'Payment Order', 'Discount Order'];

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

type StatusFilter = 'all' | 'Paid' | 'Refunded';
type GatewayFilter = 'all' | 'stripe' | 'paypal';
type EnvironmentFilter = 'production' | 'staging';

const PAGE_SIZES = [25, 50, 100];

const selectClass = 'h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-[13px] text-slate-800';

function StatusPill({ status }: { status: SaleListItem['paymentStatus'] }) {
  const label = status ?? 'Paid';
  const style = label === 'Refunded'
    ? 'bg-slate-100 text-slate-700'
    : label === 'Paid'
      ? 'bg-green-100 text-green-800'
      : 'bg-red-100 text-red-800';
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${style}`}>{label}</span>;
}

function netText(sale: SaleListItem): string {
  if (sale.paymentStatus === 'Refunded') return formatMoney(0, sale.settlementCurrency || sale.currency || 'USD');
  if (sale.netAmount == null) return '—';
  return formatMoney(sale.netAmount, sale.settlementCurrency || sale.currency || 'USD');
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-slate-500">{label}</dt>
      <dd className="m-0 min-w-0 break-words text-slate-800">{children}</dd>
    </>
  );
}

export default function TransactionsTab() {
  const [preset, setPreset] = useState<SalesPreset | ''>('this_month');
  const [from, setFrom] = useState(() => monthStart(londonToday()));
  const [to, setTo] = useState(() => londonToday());
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<SaleCategory | 'All'>('All');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [gateway, setGateway] = useState<GatewayFilter>('all');
  const [environment, setEnvironment] = useState<EnvironmentFilter>('production');
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(0);

  const [sales, setSales] = useState<SaleListItem[]>([]);
  const [sandboxSales, setSandboxSales] = useState<SaleListItem[]>([]);
  const [tutors, setTutors] = useState<Tutor[]>([]);
  const [usdRates, setUsdRates] = useState<Record<string, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncingFees, setSyncingFees] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedTutorId, setSelectedTutorId] = useState<Record<number, number>>({});
  const [assigningSaleId, setAssigningSaleId] = useState<number | null>(null);
  const [refundingSaleId, setRefundingSaleId] = useState<number | null>(null);
  const requestId = useRef(0);

  async function loadData(fromDate: string, toDate: string) {
    const id = requestId.current + 1;
    requestId.current = id;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      const live = new URLSearchParams(params);
      live.set('environment', 'production');
      const sandbox = new URLSearchParams(params);
      sandbox.set('environment', 'staging');
      const [saleData, sandboxData, tutorData, rates] = await Promise.all([
        api.get<SaleListItem[]>(`/sales?${live.toString()}`),
        api.get<SaleListItem[]>(`/sales?${sandbox.toString()}`),
        api.get<Tutor[]>('/tutors'),
        api.get<Record<string, number> | null>('/sales/fx-rates').catch(() => null),
      ]);
      if (requestId.current !== id) return;
      setSales(saleData ?? []);
      setSandboxSales(sandboxData ?? []);
      setTutors((tutorData ?? []).filter(tutor => tutor.isActive));
      setUsdRates(rates);
      setLoading(false);
      // Stripe fees arrive after the sale: read the missing ones, a batch at a time.
      setSyncingFees(true);
      const syncFrom = fromDate || '2000-01-01';
      const syncTo = toDate || londonToday();
      let remaining = 1;
      for (let attempt = 0; attempt < 8 && remaining > 0; attempt += 1) {
        const result = await api.post<SalesFeeSyncResult>('/sales/sync-fees', { from: syncFrom, to: syncTo });
        if (requestId.current !== id) return;
        setSales(result.sales ?? []);
        setSandboxSales(result.sandboxSales ?? []);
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
    if (from && to && from > to) return;
    void loadData(from, to);
  }, [from, to]);

  useEffect(() => {
    setPage(0);
  }, [from, to, query, category, status, gateway, environment, pageSize]);

  useEffect(() => {
    if (selectedId == null) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId]);

  const source = environment === 'production' ? sales : sandboxSales;
  const rows = useMemo(() => source.filter(sale => {
    if (category !== 'All' && sale.category !== category) return false;
    if (status !== 'all' && (sale.paymentStatus ?? 'Paid') !== status) return false;
    if (gateway !== 'all' && (sale.provider === 'paypal' ? 'paypal' : 'stripe') !== gateway) return false;
    if (query.trim()) {
      return matchesSaleReportQuery(query, [
        customerName(sale),
        sale.customerEmail,
        courseTitle(sale),
        sale.paymentReason,
        countryLabel(sale.countryCode),
        sale.countryCode,
        processorPaymentId(sale),
        String(sale.id),
        String(sale.paymentOrderId),
      ]);
    }
    return true;
  }), [source, category, status, gateway, query]);

  const totals = useMemo(() => salesTotals(rows, usdRates), [rows, usdRates]);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = rows.slice(currentPage * pageSize, currentPage * pageSize + pageSize);
  const selected = selectedId == null ? null : [...sales, ...sandboxSales].find(sale => sale.id === selectedId) ?? null;

  async function assignTutor(saleId: number) {
    const tutorId = selectedTutorId[saleId];
    if (!tutorId) {
      setError('Pick a tutor before assigning');
      return;
    }
    setAssigningSaleId(saleId);
    setError('');
    setMessage('');
    try {
      await api.post(`/sales/${saleId}/assign`, { tutorId });
      setMessage('Tutor assigned');
      await loadData(from, to);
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
        ? `Refund ${formatMoney(sale.amount, sale.currency)} for ${sale.courseName || 'this payment'}?\n\nThis will create a full refund in ${processorLabel(sale)}.`
        : `Refund ${formatMoney(sale.amount, sale.currency)} for ${sale.courseName || `course #${sale.courseId}`}?\n\nThis will create a full refund in ${processorLabel(sale)} and revoke the student's access to this course.`,
    );
    if (!confirmed) return;
    setRefundingSaleId(sale.id);
    setError('');
    setMessage('');
    try {
      await api.post(`/sales/${sale.id}/refund`, {});
      setMessage(sale.courseId == null
        ? `Refund processed in ${processorLabel(sale)} and sale marked refunded`
        : `Refund processed in ${processorLabel(sale)}, sale marked refunded, and course access revoked`);
      await loadData(from, to);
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

  function choosePreset(value: string) {
    if (!isSalesPreset(value)) {
      setPreset('');
      return;
    }
    const bounds = salesPresetBounds(value);
    setPreset(value);
    setFrom(bounds?.start ?? '');
    setTo(bounds?.end ?? '');
  }

  const totalItems: Array<{ label: string; value: string; tone?: string }> = [
    { label: 'Orders', value: totals.orders.toLocaleString('en-GB') },
    { label: 'Gross', value: formatMoney(totals.gross) },
    { label: 'Fees', value: `−${formatMoney(totals.fees)}` },
    { label: 'Refunds', value: `−${formatMoney(totals.refunds)}` },
    { label: 'Net', value: formatMoney(totals.net), tone: 'text-green-800' },
  ];

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3.5">
        <div className="relative min-w-[220px] flex-[1_1_260px]">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#64748B" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2">
            <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            aria-label="Search transactions"
            placeholder="Search name, email, course or payment ID"
            className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 text-[13px]"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        </div>
        <select aria-label="Date range" className={selectClass} value={preset} onChange={event => choosePreset(event.target.value)}>
          <option value="">Custom dates</option>
          {RANGE_PRESETS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
        {preset === '' ? (
          <div className="flex items-center gap-1.5 text-[13px] text-slate-600">
            <input type="date" aria-label="Start date" className={selectClass} value={from} max={to || undefined} onChange={event => setFrom(event.target.value)} />
            <span>to</span>
            <input type="date" aria-label="End date" className={selectClass} value={to} min={from || undefined} onChange={event => setTo(event.target.value)} />
          </div>
        ) : null}
        <select aria-label="Category" className={selectClass} value={category} onChange={event => setCategory(event.target.value as SaleCategory | 'All')}>
          {CATEGORY_OPTIONS.map(option => <option key={option} value={option}>{option === 'All' ? 'All categories' : option}</option>)}
        </select>
        <select aria-label="Status" className={selectClass} value={status} onChange={event => setStatus(event.target.value as StatusFilter)}>
          <option value="all">Any status</option>
          <option value="Paid">Paid</option>
          <option value="Refunded">Refunded</option>
        </select>
        <select aria-label="Gateway" className={selectClass} value={gateway} onChange={event => setGateway(event.target.value as GatewayFilter)}>
          <option value="all">Stripe and PayPal</option>
          <option value="stripe">Stripe</option>
          <option value="paypal">PayPal</option>
        </select>
        <select aria-label="Environment" className={selectClass} value={environment} onChange={event => { setEnvironment(event.target.value as EnvironmentFilter); setSelectedId(null); }}>
          <option value="production">Live sales</option>
          <option value="staging">Sandbox and tests ({sandboxSales.length})</option>
        </select>
        <button
          type="button"
          className="ml-auto h-9 rounded-lg border border-slate-300 bg-white px-3.5 text-[13px] font-semibold hover:bg-slate-50 disabled:opacity-50"
          disabled={rows.length === 0}
          onClick={() => downloadSales(rows, from, to)}
        >
          Export CSV
        </button>
      </div>

      {environment === 'staging' ? (
        <p className="-mt-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          Sandbox and test checkouts from the staging site. They are not counted on the dashboard.
        </p>
      ) : null}
      {error ? <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div> : null}
      {message ? <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">{message}</div> : null}

      <section aria-label="Totals for these transactions" className="flex flex-wrap items-center gap-x-7 gap-y-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-[13.5px]">
        {totalItems.map(item => (
          <div key={item.label} className="flex items-baseline gap-2">
            <span className="text-slate-500">{item.label}</span>
            <strong className={`text-[15px] ${item.tone ?? ''}`}>{item.value}</strong>
          </div>
        ))}
        <span className="ml-auto text-xs text-slate-500">
          {loading ? 'Loading…' : syncingFees ? 'Reading Stripe fees…' : `In dollars. ${totals.refundCount} refunded.`}
        </span>
      </section>
      {totals.missingCurrencies.length > 0 ? (
        <p className="-mt-2 text-xs text-amber-700">No dollar rate for {totals.missingCurrencies.join(', ')}, so those sales are left out of the totals.</p>
      ) : null}

      <div className="flex items-start gap-4">
        <section className="min-w-0 flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13.5px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
                  <th scope="col" className="px-4 py-2.5 font-semibold">Date</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Customer</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Product</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Paid</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Net</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Discount</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {loading && source.length === 0 ? (
                  <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">Loading transactions…</td></tr>
                ) : pageRows.length === 0 ? (
                  <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">No transactions match these filters.</td></tr>
                ) : pageRows.map(sale => {
                  const isSelected = sale.id === selectedId;
                  return (
                    <tr
                      key={sale.id}
                      tabIndex={0}
                      aria-selected={isSelected}
                      onClick={() => setSelectedId(isSelected ? null : sale.id)}
                      onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setSelectedId(isSelected ? null : sale.id);
                        }
                      }}
                      className={`cursor-pointer border-b border-slate-100 outline-none last:border-b-0 focus-visible:bg-blue-50 ${isSelected ? 'bg-blue-50' : 'hover:bg-slate-50'}`}
                    >
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{formatDisplayDate(sale.soldAt)}</td>
                      <td className="max-w-[200px] px-3 py-2.5">
                        <div className="truncate font-semibold" title={sale.customerEmail ?? undefined}>{customerName(sale)}</div>
                        <div className="text-xs text-slate-500">{countryLabel(sale.countryCode)}</div>
                      </td>
                      <td className="max-w-[300px] px-3 py-2.5">
                        <div className="truncate" title={courseTitle(sale)}>{courseTitle(sale)}</div>
                        <div className="truncate text-xs text-slate-500">
                          {[sale.category, ...saleAddonLabels(sale)].join(' · ')}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">{formatLocalPrice(sale)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right text-slate-600">{netText(sale)}</td>
                      <td className="px-3 py-2.5 text-slate-600">{sale.discountPercent ? `${sale.discountPercent}%` : '—'}</td>
                      <td className="px-4 py-2.5"><StatusPill status={sale.paymentStatus} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-2.5 text-[13px] text-slate-600">
            <span>
              {rows.length === 0 ? 'No transactions' : `${currentPage * pageSize + 1}–${Math.min(rows.length, (currentPage + 1) * pageSize)} of ${rows.length}`}
            </span>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5">
                Rows
                <select className="h-8 rounded-md border border-slate-300 bg-white px-1.5" value={pageSize} onChange={event => setPageSize(Number(event.target.value))}>
                  {PAGE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
                </select>
              </label>
              <button type="button" className="h-8 rounded-md border border-slate-300 bg-white px-2.5 disabled:opacity-40" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
              <span>Page {currentPage + 1} of {pageCount}</span>
              <button type="button" className="h-8 rounded-md border border-slate-300 bg-white px-2.5 disabled:opacity-40" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}>Next</button>
            </div>
          </div>
        </section>

        {selected ? (
          <OrderPanel
            sale={selected}
            tutors={tutorsForSale(selected)}
            selectedTutorId={selectedTutorId[selected.id]}
            onPickTutor={tutorId => setSelectedTutorId(prev => ({ ...prev, [selected.id]: tutorId }))}
            assigning={assigningSaleId === selected.id}
            refunding={refundingSaleId === selected.id}
            onAssign={() => void assignTutor(selected.id)}
            onRefund={() => void refundSale(selected)}
            onClose={() => setSelectedId(null)}
          />
        ) : null}
      </div>
    </div>
  );
}

function OrderPanel({ sale, tutors, selectedTutorId, onPickTutor, assigning, refunding, onAssign, onRefund, onClose }: {
  sale: SaleListItem;
  tutors: Tutor[];
  selectedTutorId: number | undefined;
  onPickTutor: (tutorId: number) => void;
  assigning: boolean;
  refunding: boolean;
  onAssign: () => void;
  onRefund: () => void;
  onClose: () => void;
}) {
  const paymentId = processorPaymentId(sale);
  const paymentUrl = processorPaymentUrl(sale);
  const parts = saleAmountParts(sale.checkoutLines);
  const refunded = sale.paymentStatus === 'Refunded';
  const settlement = sale.settlementCurrency || sale.currency || 'USD';
  const canAssign = (sale.category === 'Course' || sale.category === 'Notes') && !refunded && !sale.tutorId;
  const canRefund = sale.paymentStatus === 'Paid';
  const session = saleListSessionLabel(sale.durationDays, sale.expiryDate, sale.paymentReason, sale.sessionMonth, sale.sessionYear);

  return (
    <aside aria-label="Order details" className="sticky top-4 w-[380px] shrink-0 rounded-xl border border-slate-200 bg-white">
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div className="min-w-0">
          <p className="text-xs text-slate-500">Order #{sale.paymentOrderId} · {formatDisplayDateTime(sale.soldAt)}</p>
          <h2 className="mt-0.5 text-[15px] font-bold">{customerName(sale)}</h2>
          <p className="truncate text-[13px] text-slate-600">{sale.customerEmail ?? '—'}</p>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill status={sale.paymentStatus} />
          <button type="button" aria-label="Close order details" className="rounded-md p-1 text-slate-500 hover:bg-slate-100" onClick={onClose}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-4 px-5 py-4 text-[13.5px]">
        <div>
          <p className="mb-2 font-semibold">{courseTitle(sale)}</p>
          <div className="flex flex-col gap-1.5">
            {parts.length > 0 ? parts.map(part => (
              <div key={`${part.label}-${part.amount}`} className="flex justify-between gap-3">
                <span className="text-slate-600">{part.label}</span>
                <span>{formatMoney(part.amount, sale.currency)}</span>
              </div>
            )) : null}
            {sale.discountPercent ? (
              <div className="flex justify-between gap-3">
                <span className="text-slate-600">Discount</span>
                <span>{sale.discountPercent}%</span>
              </div>
            ) : null}
            <div className="flex justify-between gap-3 border-t border-slate-200 pt-1.5 font-semibold">
              <span>Amount charged</span>
              <span>{formatLocalPrice(sale)}</span>
            </div>
            {formatLocalPrice(sale) !== formatMoney(sale.amount, sale.currency) ? (
              <div className="flex justify-between gap-3 text-xs text-slate-500">
                <span>Charged in {sale.currency}</span>
                <span>{formatMoney(sale.amount, sale.currency)}</span>
              </div>
            ) : null}
            <div className="flex justify-between gap-3">
              <span className="text-slate-600">{processorLabel(sale)} fee</span>
              <span className="text-red-700">{sale.processorFee == null ? '—' : `−${formatMoney(sale.processorFee, settlement)}`}</span>
            </div>
            <div className="flex justify-between gap-3 rounded-lg bg-green-50 px-2.5 py-2 font-semibold text-green-900">
              <span>Net earnings</span>
              <span>{netText(sale)}</span>
            </div>
            {refunded ? (
              <p className="text-xs text-slate-500">Refunded {formatDisplayDate(sale.refundedAt)}, so this sale earns nothing.</p>
            ) : sale.netAmount == null ? (
              <p className="text-xs text-slate-500">The fee has not been read from {processorLabel(sale)} yet.</p>
            ) : null}
          </div>
        </div>

        <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 text-[13px]">
          <DetailRow label="Category">{sale.category}</DetailRow>
          <DetailRow label="Session">{session}</DetailRow>
          <DetailRow label="Country">{countryLabel(sale.countryCode)}</DetailRow>
          <DetailRow label="Paid with">{[processorLabel(sale), sale.paymentMethod].filter(Boolean).join(' · ')}</DetailRow>
          <DetailRow label="Started on">{sale.conversionPage ?? '—'}</DetailRow>
          <DetailRow label="Tutor">{sale.tutorName ?? '—'}</DetailRow>
          <DetailRow label="Payment ID">
            {paymentId ? <span className="font-mono text-xs" title={paymentId}>{shortProcessorId(paymentId)}</span> : '—'}
          </DetailRow>
        </dl>

        {canAssign ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`tutor-${sale.id}`} className="text-xs font-semibold text-slate-600">Assign tutor</label>
            <div className="flex gap-2">
              <select
                id={`tutor-${sale.id}`}
                className={`${selectClass} min-w-0 flex-1`}
                value={selectedTutorId ?? ''}
                onChange={event => onPickTutor(Number(event.target.value))}
              >
                <option value="">Pick a tutor…</option>
                {tutors.map(tutor => <option key={tutor.id} value={tutor.id}>{tutor.name} ({tutor.commissionPercent}%)</option>)}
              </select>
              <button type="button" className="btn-primary" disabled={assigning || !selectedTutorId} onClick={onAssign}>
                {assigning ? 'Assigning…' : 'Assign'}
              </button>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3.5">
          {paymentUrl ? (
            <a href={paymentUrl} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-semibold text-slate-800 no-underline hover:bg-slate-50">
              Open in {processorLabel(sale)} ↗
            </a>
          ) : null}
          {canRefund ? (
            <button
              type="button"
              className="h-9 rounded-lg border border-red-200 bg-white px-3 text-[13px] font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
              disabled={refunding || !paymentId}
              title={paymentId ? `Full refund in ${processorLabel(sale)}` : 'No processor payment ID on this sale'}
              onClick={onRefund}
            >
              {refunding ? 'Refunding…' : 'Refund…'}
            </button>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
