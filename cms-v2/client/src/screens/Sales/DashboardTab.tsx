import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import type { SaleListItem, SalesFeeSyncResult } from '../../../../shared/types';
import { formatDisplayDate, formatVaultPrice, londonToday, monthStart, saleListSessionLabel, shiftMonth } from '../../../../shared/salesFormat';
import {
  OVERVIEW_RANGES,
  type OverviewAlert,
  type OverviewKpi,
  type OverviewRange,
  type SalesOverview,
} from '../../../../shared/salesOverview';
import { countryLabel, courseTitle, customerName, downloadSales, formatMoney } from './saleHelpers';

const BRAND = '#204280';

function kpiValue(item: OverviewKpi): string {
  if (item.kind === 'count') return item.value.toLocaleString('en-GB');
  return formatMoney(item.value, 'USD', item.value >= 1000 || item.id === 'average');
}

/** Green when the change is good news, red when it is bad, grey when flat or unknown. */
function changeTone(item: OverviewKpi): 'good' | 'bad' | 'flat' {
  if (item.changePercent == null || item.changePercent === 0) return 'flat';
  const up = item.changePercent > 0;
  return up === item.upIsGood ? 'good' : 'bad';
}

function changeText(item: OverviewKpi): string {
  if (item.changePercent == null) return item.value > 0 ? 'New' : '—';
  if (item.changePercent === 0) return 'No change';
  const arrow = item.changePercent > 0 ? '▲' : '▼';
  return `${arrow} ${Math.abs(Math.round(item.changePercent))}%`;
}

/**
 * "▲ 12%" in green or "▼ 8%" in red against the comparison period, "New" when it had none.
 * Pass upIsGood={false} for figures where a rise is bad news (refunds, fees).
 */
function RowChange({ now, before, label, money = true, upIsGood = true }: {
  now: number;
  before: number;
  label: string;
  money?: boolean;
  upIsGood?: boolean;
}) {
  const earlier = money ? formatMoney(before, 'USD', before >= 1000) : before.toLocaleString('en-GB');
  const title = `${label}: ${earlier}`;
  if (before === 0) {
    return now === 0
      ? <span className="text-xs text-slate-300" title={title}>–</span>
      : <span className={`text-xs font-semibold ${upIsGood ? 'text-green-700' : 'text-red-700'}`} title={title}>New</span>;
  }
  const percent = Math.round(((now - before) / before) * 100);
  if (percent === 0) return <span className="text-xs font-semibold text-slate-400" title={title}>0%</span>;
  const good = (percent > 0) === upIsGood;
  return (
    <span className={`whitespace-nowrap text-xs font-semibold ${good ? 'text-green-700' : 'text-red-700'}`} title={title}>
      {percent > 0 ? '▲' : '▼'} {Math.abs(percent).toLocaleString('en-GB')}%
    </span>
  );
}

function sparkPoints(values: number[]): string {
  if (values.length === 0) return '';
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const step = values.length > 1 ? 68 / (values.length - 1) : 0;
  return values
    .map((value, index) => {
      const x = values.length === 1 ? 36 : 2 + index * step;
      const y = max === min ? 12 : 21 - ((value - min) / span) * 18;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function KpiTile({ item, compare }: { item: OverviewKpi; compare: boolean }) {
  const tone = changeTone(item);
  const pill = tone === 'good'
    ? 'bg-green-100 text-green-800'
    : tone === 'bad'
      ? 'bg-red-100 text-red-800'
      : 'bg-slate-100 text-slate-600';
  const stroke = tone === 'good' ? '#16A34A' : tone === 'bad' ? '#DC2626' : '#94A3B8';
  const previous = item.kind === 'count' ? item.previous.toLocaleString('en-GB') : formatMoney(item.previous, 'USD', item.previous >= 1000);
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 pb-3 pt-3.5">
      <p className="mb-1.5 text-[12.5px] font-medium text-slate-600">{item.label}</p>
      <p className="mb-1.5 text-[22px] font-bold tracking-[-0.01em]">{kpiValue(item)}</p>
      <div className="flex items-center justify-between gap-2">
        {compare ? (
          <span className={`rounded-full px-[7px] py-0.5 text-xs font-semibold ${pill}`} title={`Before: ${previous}`}>
            {changeText(item)}
          </span>
        ) : <span />}
        <svg width="72" height="24" viewBox="0 0 72 24" aria-hidden="true">
          <polyline points={sparkPoints(item.spark)} fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  );
}

const ALERT_STYLES: Record<OverviewAlert['tone'], { box: string; icon: string; link: string }> = {
  down: { box: 'border-red-200 bg-red-50 text-red-900', icon: '#B91C1C', link: 'text-red-800' },
  warn: { box: 'border-amber-200 bg-amber-50 text-amber-900', icon: '#B45309', link: 'text-amber-800' },
  info: { box: 'border-blue-200 bg-blue-50 text-blue-900', icon: '#1D4ED8', link: 'text-blue-800' },
  up: { box: 'border-green-200 bg-green-50 text-green-900', icon: '#15803D', link: 'text-green-800' },
};

function AlertIcon({ tone }: { tone: OverviewAlert['tone'] }) {
  const stroke = ALERT_STYLES[tone].icon;
  const common = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke, strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, className: 'mt-0.5 shrink-0' };
  if (tone === 'down') return <svg {...common}><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>;
  if (tone === 'warn') return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 8v4l3 2" /></svg>;
  if (tone === 'up') return <svg {...common}><path d="M4 16l6-6 4 4 6-6M14 8h6v6" /></svg>;
  return <svg {...common}><path d="M20 12H4M12 4v16" /></svg>;
}

function Card({ title, action, children, className = '' }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-xl border border-slate-200 bg-white px-5 py-[18px] ${className}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
        <h2 className="m-0 text-[15px] font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function niceMax(value: number): number {
  if (value <= 0) return 100;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const steps = [1, 1.5, 2, 3, 4, 5, 6, 8, 10];
  for (const step of steps) {
    if (step * magnitude >= value) return step * magnitude;
  }
  return 10 * magnitude;
}

function axisMoney(amount: number): string {
  if (amount >= 1000) {
    const scaled = amount / 1000;
    return `$${Number.isInteger(scaled) ? scaled : scaled.toFixed(1)}k`;
  }
  return `$${Math.round(amount)}`;
}

function RevenueChart({ overview, compare }: { overview: SalesOverview; compare: boolean }) {
  const points = overview.chart;
  const width = 640;
  const left = 44;
  const right = 630;
  const top = 20;
  const bottom = 170;
  const peak = Math.max(...points.map(point => point.gross), ...(compare ? points.map(point => point.previousGross) : [0]), 0);
  const max = niceMax(peak);
  const slot = (right - left) / Math.max(points.length, 1);
  const barWidth = Math.max(2, Math.min(44, slot * 0.6));
  const y = (amount: number) => bottom - (amount / max) * (bottom - top);
  const labelEvery = Math.max(1, Math.ceil(points.length / 8));
  const previousLine = points
    .map((point, index) => `${(left + slot * index + slot / 2).toFixed(1)},${y(point.previousGross).toFixed(1)}`)
    .join(' ');

  return (
    <svg viewBox={`0 0 ${width} 200`} width="100%" role="img" aria-label="Revenue this period compared with the period before" className="block">
      <g stroke="#E2E8F0" strokeWidth="1">
        {[0, 1, 2, 3].map(step => <line key={step} x1={left} x2={right} y1={top + step * 50} y2={top + step * 50} />)}
      </g>
      <g fill="#64748B" fontSize="11" textAnchor="end">
        {[0, 1, 2, 3].map(step => (
          <text key={step} x={left - 8} y={top + step * 50 + 4}>{axisMoney(max - (max / 3) * step)}</text>
        ))}
      </g>
      <g fill={BRAND}>
        {points.map((point, index) => {
          const height = Math.max(point.gross > 0 ? 2 : 0, bottom - y(point.gross));
          return (
            <rect key={point.start} x={left + slot * index + (slot - barWidth) / 2} y={bottom - height} width={barWidth} height={height} rx={Math.min(4, barWidth / 2)}>
              <title>{`${point.label}: ${formatMoney(point.gross)}${compare ? ` (before: ${formatMoney(point.previousGross)})` : ''}`}</title>
            </rect>
          );
        })}
      </g>
      {compare && points.length > 1 ? (
        <polyline points={previousLine} fill="none" stroke="#94A3B8" strokeWidth="2" strokeDasharray="5 4" />
      ) : null}
      <g fill="#64748B" fontSize="11" textAnchor="middle">
        {points.map((point, index) => (
          index % labelEvery === 0 ? <text key={point.start} x={left + slot * index + slot / 2} y={192}>{point.label}</text> : null
        ))}
      </g>
    </svg>
  );
}

function chartTitle(overview: SalesOverview): string {
  const first = overview.chart[0];
  if (!first || first.start === first.end) return 'Revenue by day';
  return overview.chart.length > 0 && overview.chart[0].label.length <= 3 ? 'Revenue by month' : 'Revenue by week';
}

function WaterfallRow({ label, amount, percent, colour, negative = false, strong = false, previous, compareLabel }: {
  label: string;
  amount: number;
  percent: number;
  colour: string;
  negative?: boolean;
  strong?: boolean;
  /** The same line in the comparison period; leave out to hide the change. */
  previous?: number;
  compareLabel?: string;
}) {
  return (
    <div>
      <div className="mb-1 flex justify-between gap-3">
        {strong ? <strong>{label}</strong> : <span>{label}</span>}
        <span className="flex items-baseline gap-2">
          {previous !== undefined ? (
            <RowChange now={amount} before={previous} label={`Before (${compareLabel})`} upIsGood={!negative} />
          ) : null}
          {negative ? <span className="text-red-700">−{formatMoney(amount, 'USD', true)}</span> : (
            <strong className={strong ? 'text-green-800' : ''}>{formatMoney(amount, 'USD', true)}</strong>
          )}
        </span>
      </div>
      <div className="h-2 rounded-full bg-slate-100">
        <div className="h-2 rounded-full" style={{ width: `${Math.max(0, Math.min(100, percent))}%`, background: colour }} />
      </div>
    </div>
  );
}

function ShareBar({ percent, colour = BRAND }: { percent: number; colour?: string }) {
  return (
    <div className="h-1.5 flex-grow rounded-full bg-slate-100">
      <div className="h-1.5 rounded-full" style={{ width: `${Math.max(0, Math.min(100, percent))}%`, background: colour }} />
    </div>
  );
}

const ROWS_PER_PAGE = 5;

/** "6–10 of 23" with Previous / Next under a list; hidden when everything fits on one page. */
function CardPager({ page, pages, total, noun, onPage }: {
  page: number;
  pages: number;
  total: number;
  noun: string;
  onPage: (page: number) => void;
}) {
  if (pages <= 1) return null;
  const from = page * ROWS_PER_PAGE + 1;
  const to = Math.min(total, (page + 1) * ROWS_PER_PAGE);
  const button = 'h-7 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 disabled:opacity-40';
  return (
    <div className="mt-1 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
      <span>{from}–{to} of {total} {noun}</span>
      <span className="flex gap-1.5">
        <button type="button" className={button} disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</button>
        <button type="button" className={button} disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>Next</button>
      </span>
    </div>
  );
}

const FUNNEL_COLOURS = ['#CBD5E1', '#94A3B8', '#64748B', BRAND];

export default function DashboardTab() {
  const [range, setRange] = useState<OverviewRange>('this_month');
  const [customFrom, setCustomFrom] = useState(() => monthStart(londonToday()));
  const [customTo, setCustomTo] = useState(() => londonToday());
  const [compare, setCompare] = useState(true);
  const [overview, setOverview] = useState<SalesOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [productPage, setProductPage] = useState(0);
  const [countryPage, setCountryPage] = useState(0);

  // A new period brings new rows: start both lists from their first page.
  useEffect(() => {
    setProductPage(0);
    setCountryPage(0);
  }, [range, customFrom, customTo]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ range });
    if (range === 'custom') {
      if (!customFrom || !customTo || customFrom > customTo) return undefined;
      params.set('from', customFrom);
      params.set('to', customTo);
    }
    setLoading(true);
    setError('');
    api.get<SalesOverview>(`/sales/overview?${params.toString()}`)
      .then(data => {
        if (!cancelled) setOverview(data);
      })
      .catch(err => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load the dashboard');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [range, customFrom, customTo, refreshKey]);

  // Stripe fees arrive after the sale; read any missing ones for this month and last, then refresh.
  useEffect(() => {
    const today = londonToday();
    const from = monthStart(shiftMonth(monthStart(today), -1));
    let cancelled = false;
    (async () => {
      let remaining = 1;
      let changed = false;
      for (let attempt = 0; attempt < 8 && remaining > 0; attempt += 1) {
        const result = await api.post<SalesFeeSyncResult>('/sales/sync-fees', { from, to: today });
        if (cancelled) return;
        if (result.updated > 0) changed = true;
        remaining = result.updated > 0 ? (result.remaining ?? 0) : 0;
      }
      if (!cancelled && changed) setRefreshKey(key => key + 1);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  async function exportCsv() {
    if (!overview) return;
    setExporting(true);
    setError('');
    try {
      const { start, end } = overview.period;
      const rows = await api.get<SaleListItem[]>(`/sales?from=${start}&to=${end}&environment=production`);
      downloadSales(rows ?? [], start, end);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export the sales');
    } finally {
      setExporting(false);
    }
  }

  const waterfall = overview?.waterfall;
  const grossBase = waterfall && waterfall.gross > 0 ? waterfall.gross : 1;
  const allProducts = overview?.products ?? [];
  const productPages = Math.max(1, Math.ceil(allProducts.length / ROWS_PER_PAGE));
  const productPageNow = Math.min(productPage, productPages - 1);
  const topProducts = allProducts.slice(productPageNow * ROWS_PER_PAGE, (productPageNow + 1) * ROWS_PER_PAGE);
  const topRevenue = allProducts[0]?.revenue || 1;
  const allCountries = overview?.countries ?? [];
  const countryPages = Math.max(1, Math.ceil(allCountries.length / ROWS_PER_PAGE));
  const countryPageNow = Math.min(countryPage, countryPages - 1);
  const countries = allCountries.slice(countryPageNow * ROWS_PER_PAGE, (countryPageNow + 1) * ROWS_PER_PAGE);
  const maxShare = Math.max(...allCountries.map(row => row.share), 1);
  const funnel = overview?.abandoned;
  const earlier = compare && overview ? overview.waterfall.previous : undefined;
  const compareLabel = overview ? `Before (${overview.previous.label})` : 'Before';

  return (
    <div className={`flex flex-col gap-[18px] ${loading && overview ? 'opacity-70 transition-opacity' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Date range" className="flex flex-wrap gap-1">
            {OVERVIEW_RANGES.map(option => {
              const on = option.id === range;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setRange(option.id)}
                  className={`h-[34px] rounded-lg border px-3 text-[13px] font-semibold transition ${
                    on ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {option.id === 'custom' ? 'Custom…' : option.label}
                </button>
              );
            })}
          </div>
          {range === 'custom' ? (
            <div className="flex items-center gap-1.5 text-[13px] text-slate-600">
              <input type="date" aria-label="Start date" className="h-[34px] rounded-lg border border-slate-300 px-2" value={customFrom} max={customTo || undefined} onChange={event => event.target.value && setCustomFrom(event.target.value)} />
              <span>to</span>
              <input type="date" aria-label="End date" className="h-[34px] rounded-lg border border-slate-300 px-2" value={customTo} min={customFrom || undefined} onChange={event => event.target.value && setCustomTo(event.target.value)} />
            </div>
          ) : null}
          <label className="flex cursor-pointer items-center gap-1.5 pl-2 text-[13px] text-slate-700">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={compare} onChange={event => setCompare(event.target.checked)} />
            Compare with {overview ? overview.previous.label : 'the period before'}
          </label>
        </div>
        <button
          type="button"
          className="h-[38px] rounded-lg border border-slate-300 bg-white px-3.5 text-[13.5px] font-semibold hover:bg-slate-50 disabled:opacity-50"
          disabled={!overview || exporting}
          onClick={() => void exportCsv()}
        >
          {exporting ? 'Exporting…' : 'Export CSV'}
        </button>
      </div>

      {error ? <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div> : null}
      {loading && !overview ? <p className="text-sm text-slate-500">Loading dashboard…</p> : null}

      {overview ? (
        <>
          {overview.alerts.length > 0 ? (
            <section aria-label="Things to look at" className="flex flex-wrap gap-2.5">
              {overview.alerts.map(alert => (
                <div key={alert.title} className={`flex flex-[1_1_260px] items-start gap-2.5 rounded-[10px] border px-3.5 py-3 text-[13px] leading-normal ${ALERT_STYLES[alert.tone].box}`}>
                  <AlertIcon tone={alert.tone} />
                  <span>
                    <strong>{alert.title}</strong> {alert.body}
                    {alert.link ? <> <Link to={alert.link.href} className={`font-semibold ${ALERT_STYLES[alert.tone].link}`}>{alert.link.label}</Link></> : null}
                  </span>
                </div>
              ))}
            </section>
          ) : null}

          <section aria-label="Key figures" className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
            {overview.kpis.map(item => <KpiTile key={item.id} item={item} compare={compare} />)}
          </section>

          {overview.missingCurrencies.length > 0 ? (
            <p className="-mt-2 text-xs text-amber-700">
              No dollar rate for {overview.missingCurrencies.join(', ')}, so those sales are left out of these figures.
            </p>
          ) : null}

          <div className="flex flex-wrap gap-4">
            <Card
              title={chartTitle(overview)}
              className="flex-[2_1_520px]"
              action={(
                <div className="flex gap-3.5 text-[12.5px] text-slate-600">
                  <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-brand" />This period</span>
                  {compare ? <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="w-3.5 border-t-2 border-dashed border-slate-400" />Period before</span> : null}
                </div>
              )}
            >
              <RevenueChart overview={overview} compare={compare} />
            </Card>

            <section className="min-w-0 flex-[1_1_300px] rounded-xl border border-slate-200 bg-white px-5 py-[18px]">
              <h2 className="m-0 mb-1 text-[15px] font-bold">From gross to net</h2>
              <p className="m-0 mb-3.5 text-[12.5px] text-slate-600">Where this period's money went</p>
              {waterfall ? (
                <div className="flex flex-col gap-2.5 text-[13.5px]">
                  <WaterfallRow label="Gross sales" amount={waterfall.gross} percent={100} colour={BRAND} previous={earlier?.gross} compareLabel={overview.previous.label} />
                  <WaterfallRow label="Refunds" amount={waterfall.refunds} percent={(waterfall.refunds / grossBase) * 100} colour="#F59E0B" negative previous={earlier?.refunds} compareLabel={overview.previous.label} />
                  <WaterfallRow label="Stripe and PayPal fees, currency conversion" amount={waterfall.fees} percent={(waterfall.fees / grossBase) * 100} colour="#F59E0B" negative previous={earlier?.fees} compareLabel={overview.previous.label} />
                  <div className="border-t border-slate-200 pt-2.5">
                    <WaterfallRow label="Net earnings" amount={waterfall.net} percent={(waterfall.net / grossBase) * 100} colour="#16A34A" strong previous={earlier?.net} compareLabel={overview.previous.label} />
                  </div>
                </div>
              ) : null}
            </section>
          </div>

          <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(300px,1fr))]">
            <Card title="Top products">
              <div className="flex flex-col gap-3">
                {topProducts.length === 0 ? <p className="text-sm text-slate-500">No sales in this period.</p> : topProducts.map(product => (
                  <div key={product.name}>
                    <div className="mb-1 flex justify-between gap-2.5 text-[13.5px]">
                      <span className="min-w-0 truncate" title={product.name}>{product.name}</span>
                      <span className="flex items-baseline gap-2">
                        {compare ? <RowChange now={product.revenue} before={product.previousRevenue} label={compareLabel} /> : null}
                        <strong className="whitespace-nowrap">{formatMoney(product.revenue, 'USD', true)}</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <ShareBar percent={(product.revenue / topRevenue) * 100} />
                      <span
                        className="whitespace-nowrap text-xs text-slate-500"
                        title={compare ? `${compareLabel}: ${product.previousOrders} order${product.previousOrders === 1 ? '' : 's'}` : undefined}
                      >
                        {product.orders} order{product.orders === 1 ? '' : 's'}
                        {compare ? ` (was ${product.previousOrders})` : ''}
                      </span>
                    </div>
                  </div>
                ))}
                <CardPager
                  page={productPageNow}
                  pages={productPages}
                  total={allProducts.length}
                  noun="products"
                  onPage={setProductPage}
                />
              </div>
            </Card>

            <Card title="Sales by country">
              <div className="flex flex-col gap-3">
                {countries.length === 0 ? <p className="text-sm text-slate-500">No sales in this period.</p> : null}
                {countries.map(row => (
                  <div key={row.code}>
                    <div className="mb-1 flex justify-between text-[13.5px]">
                      <span title={formatMoney(row.revenue)}>{countryLabel(row.code)}</span>
                      <span className="flex items-baseline gap-2">
                        {compare ? <RowChange now={row.revenue} before={row.previousRevenue} label={compareLabel} /> : null}
                        <strong>{row.share}%</strong>
                      </span>
                    </div>
                    <ShareBar percent={(row.share / maxShare) * 100} colour="#3B6FD6" />
                  </div>
                ))}
                <CardPager
                  page={countryPageNow}
                  pages={countryPages}
                  total={allCountries.length}
                  noun="countries"
                  onPage={setCountryPage}
                />
              </div>
            </Card>

            <Card title="By category">
              <table className="w-full border-collapse text-[13.5px]">
                <thead>
                  <tr className="text-left text-xs text-slate-500">
                    <th scope="col" className="pb-2 font-semibold">Category</th>
                    <th scope="col" className="pb-2 text-right font-semibold">Orders</th>
                    <th scope="col" className="pb-2 text-right font-semibold">Revenue</th>
                    {compare ? <th scope="col" className="pb-2 pl-3 text-right font-semibold">Change</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {overview.categories.length === 0 ? (
                    <tr className="border-t border-slate-100"><td colSpan={compare ? 4 : 3} className="py-2.5 text-slate-500">No sales in this period.</td></tr>
                  ) : overview.categories.map(row => (
                    <tr key={row.category} className="border-t border-slate-100">
                      <td className="py-[9px]"><span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[12.5px] font-semibold text-indigo-800">{row.category}</span></td>
                      <td className="text-right" title={compare ? `${compareLabel}: ${row.previousOrders}` : undefined}>{row.orders}</td>
                      <td className="text-right font-semibold">{formatMoney(row.revenue, 'USD', true)}</td>
                      {compare ? (
                        <td className="pl-3 text-right"><RowChange now={row.revenue} before={row.previousRevenue} label={compareLabel} /></td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>

          <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(340px,1fr))]">
            <Card title="Latest orders" action={<Link to="/sales?tab=transactions" className="text-[13px] font-semibold text-brand no-underline">All transactions →</Link>}>
              {overview.recentOrders.length === 0 ? <p className="text-sm text-slate-500">No orders in this period.</p> : (
                <ul className="flex flex-col">
                  {overview.recentOrders.map(order => (
                    <li key={order.id} className="flex items-start justify-between gap-3 border-t border-slate-100 py-2 text-[13.5px] first:border-t-0 first:pt-0">
                      <div className="min-w-0">
                        <p className="truncate font-semibold" title={courseTitle(order)}>{courseTitle(order)}</p>
                        <p className="text-xs text-slate-500">
                          {customerName(order)} · {formatDisplayDate(order.soldAt)}
                          {order.paymentReason || order.sessionMonth || order.durationDays ? ` · ${saleListSessionLabel(order.durationDays, order.expiryDate, order.paymentReason, order.sessionMonth, order.sessionYear)}` : ''}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="whitespace-nowrap font-semibold">{formatVaultPrice(order)}</p>
                        {order.paymentStatus === 'Refunded' ? <p className="text-xs text-slate-500">Refunded</p> : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Abandoned checkouts" action={<Link to="/tracking?tab=failed-payments" className="text-[13px] font-semibold text-brand no-underline">See who →</Link>}>
              {funnel ? (
                <>
                  <div className="grid grid-cols-4 items-end gap-1.5">
                    {[
                      { label: 'Started', value: funnel.started },
                      { label: 'Not paid', value: funnel.notPaid },
                      { label: 'Reminded', value: funnel.reminded },
                      { label: 'Recovered', value: funnel.recovered },
                    ].map((step, index) => (
                      <div key={step.label}>
                        <div
                          className="rounded-t-md"
                          style={{ height: `${Math.max(4, Math.round((step.value / Math.max(funnel.started, 1)) * 70))}px`, background: FUNNEL_COLOURS[index] }}
                        />
                        <p className="mt-1.5 text-xs text-slate-600">{step.label}</p>
                        <p className="text-base font-bold">
                          {step.value}
                          {step.label === 'Recovered' && funnel.notPaid > 0 ? (
                            <span className="ml-1 text-xs font-medium text-green-800">{Math.round((funnel.recovered / funnel.notPaid) * 100)}%</span>
                          ) : null}
                        </p>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-slate-500">
                    Live course checkouts, one per student and course. Reminder emails started on 19 Nov 2026, so nothing earlier is counted.
                  </p>
                </>
              ) : <p className="text-sm text-slate-500">Checkout reminders started on 19 Nov 2026, so there is nothing to show for this period.</p>}
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
